/* Testes do Web Push (criptografia + VAPID) e da função push-send. Rodar:  node testes/push-send.test.mjs
   Sem rede: tudo simulado, chaves e aparelhos inventados. */
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const base = path.join(aqui, "..", "supabase", "functions", "push-send");
const W = await import(pathToFileURL(path.join(base, "webpush.js")).href);
const { createHandler, processarLote } = await import(pathToFileURL(path.join(base, "index.ts")).href);

/* aparelho de mentira: par de chaves P-256 + segredo de autenticação, e um decifrador INDEPENDENTE (módulo crypto do Node) */
function aparelho() {
  const ecdh = crypto.createECDH("prime256v1"); ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  return { ecdh, auth, p256dh: W.b64uEncode(ecdh.getPublicKey()), authB64: W.b64uEncode(auth) };
}
function decifrar(ap, corpo) {
  const salt = corpo.subarray(0, 16), rs = corpo.readUInt32BE(16), idlen = corpo[20];
  assert.equal(rs, 4096); assert.equal(idlen, 65);
  const asPub = corpo.subarray(21, 21 + idlen), cifra = corpo.subarray(21 + idlen);
  const segredo = ap.ecdh.computeSecret(asPub);
  const uaPub = ap.ecdh.getPublicKey();
  const ikm = Buffer.from(crypto.hkdfSync("sha256", segredo, ap.auth, Buffer.concat([Buffer.from("WebPush: info\0"), uaPub, asPub]), 32));
  const cek = Buffer.from(crypto.hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(crypto.hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const d = crypto.createDecipheriv("aes-128-gcm", cek, nonce);
  d.setAuthTag(cifra.subarray(cifra.length - 16));
  const claro = Buffer.concat([d.update(cifra.subarray(0, cifra.length - 16)), d.final()]);
  assert.equal(claro[claro.length - 1], 2, "delimitador de último bloco");
  return claro.subarray(0, claro.length - 1).toString("utf8");
}
function vapidChaves() {
  const ecdh = crypto.createECDH("prime256v1"); ecdh.generateKeys();
  return { publicKey: W.b64uEncode(ecdh.getPublicKey()), privateKey: W.b64uEncode(ecdh.getPrivateKey()) };
}

test("criptografia: o aparelho decifra exatamente o que foi enviado (acentos, emoji e texto longo)", async () => {
  const ap = aparelho();
  for (const txt of ["Olá, João! 🇮🇪 Cliente aguardando", "x".repeat(3000), "{\"title\":\"Ana\"}"]) {
    const corpo = await W.encryptPayload(txt, ap.p256dh, ap.authB64);
    assert.equal(decifrar(ap, Buffer.from(corpo)), txt);
  }
});
test("criptografia: cada envio usa sal e chave novos; chave de aparelho inválida e payload gigante são recusados", async () => {
  const ap = aparelho();
  const a = Buffer.from(await W.encryptPayload("oi", ap.p256dh, ap.authB64)), b = Buffer.from(await W.encryptPayload("oi", ap.p256dh, ap.authB64));
  assert.notDeepEqual(a.subarray(0, 16), b.subarray(0, 16));
  await assert.rejects(W.encryptPayload("oi", "AAAA", ap.authB64), /chave_do_aparelho_invalida/);
  await assert.rejects(W.encryptPayload("oi", ap.p256dh, "AAAA"), /auth_invalido/);
  await assert.rejects(W.encryptPayload("x".repeat(4000), ap.p256dh, ap.authB64), /payload_grande/);
});
test("VAPID: o JWT é ES256 válido, com a origem do serviço de push, validade de 12 h e a chave pública", async () => {
  const k = vapidChaves(), agora = 1800000000;
  const h = await W.vapidAuthorization("https://fcm.googleapis.com/fcm/send/abc", "mailto:teste@exemplo.com", k.publicKey, k.privateKey, agora);
  const m = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(h);
  assert.ok(m, h); assert.equal(m[4], k.publicKey);
  const head = JSON.parse(Buffer.from(m[1], "base64url")), body = JSON.parse(Buffer.from(m[2], "base64url"));
  assert.deepEqual(head, { typ: "JWT", alg: "ES256" });
  assert.equal(body.aud, "https://fcm.googleapis.com"); assert.equal(body.sub, "mailto:teste@exemplo.com"); assert.equal(body.exp, agora + 43200);
  const pub = crypto.createPublicKey({ key: { kty: "EC", crv: "P-256", x: W.b64uEncode(W.b64uDecode(k.publicKey).slice(1, 33)), y: W.b64uEncode(W.b64uDecode(k.publicKey).slice(33)) }, format: "jwk" });
  assert.ok(crypto.verify("sha256", Buffer.from(m[1] + "." + m[2]), { key: pub, dsaEncoding: "ieee-p1363" }, Buffer.from(m[3], "base64url")), "assinatura confere");
  await assert.rejects(W.vapidAuthorization("https://x.example/p", "mailto:a@b.c", "curta", k.privateKey), /chaves_vapid_invalidas/);
});
test("sendPush: monta cabeçalhos corretos, corpo decifrável e interpreta a resposta do serviço", async () => {
  const ap = aparelho(), k = vapidChaves(); let visto = null;
  const r = await W.sendPush({ endpoint: "https://push.exemplo.test/abc", p256dh: ap.p256dh, auth: ap.authB64 }, { title: "Ana", body: "Oi!", tag: "conv-1" },
    { subject: "mailto:t@e.co", publicKey: k.publicKey, privateKey: k.privateKey },
    async (url, o) => { visto = { url, o }; return { status: 201 }; }, { ttl: 600 });
  assert.deepEqual(r, { status: 201, ok: true, gone: false });
  assert.equal(visto.o.method, "POST"); assert.equal(visto.o.headers["Content-Encoding"], "aes128gcm"); assert.equal(visto.o.headers.TTL, "600");
  assert.match(visto.o.headers.Authorization, /^vapid t=/); assert.ok(visto.o.headers.Topic.length <= 32);
  assert.equal(JSON.parse(decifrar(ap, Buffer.from(visto.o.body))).title, "Ana");
  const gone = await W.sendPush({ endpoint: "https://push.exemplo.test/x", p256dh: ap.p256dh, auth: ap.authB64 }, { title: "t" }, { subject: "mailto:t@e.co", publicKey: k.publicKey, privateKey: k.privateKey }, async () => ({ status: 410 }));
  assert.deepEqual(gone, { status: 410, ok: false, gone: true });
});

const L = (q, s, extra = {}) => Object.assign({ queue_id: q, sub_id: s, endpoint: s ? "https://p/" + s : null, p256dh: "k", auth: "a", title: "T" + q, body: "B", url: "/consultores/", tag: "t", kind: "resposta" }, extra);
test("lote: entrega por aviso (basta um aparelho), remove aparelho morto, marca sem aparelho e registra falha para tentar de novo", async () => {
  const resp = { "https://p/s1": { ok: true, status: 201 }, "https://p/s2": { ok: false, gone: true, status: 410 }, "https://p/s3": { ok: false, status: 503 }, "https://p/s4": { ok: true, status: 201 } };
  const r = await processarLote([L(1, "s1"), L(1, "s2"), L(2, "s2"), L(3, null), L(4, "s3"), L(5, "s4")], { enviar: async (sub) => resp[sub.endpoint] });
  const por = Object.fromEntries(r.resultados.map((x) => [x.queue_id, x]));
  assert.equal(por[1].ok, true);                                              /* um aparelho entregou, outro morreu */
  assert.deepEqual(por[2], { queue_id: 2, ok: false, sem_aparelho: true, erro: "aparelho_removido" });
  assert.deepEqual(por[3], { queue_id: 3, ok: false, sem_aparelho: true, erro: "sem_aparelho" });
  assert.deepEqual(por[4], { queue_id: 4, ok: false, erro: "http_503" });
  assert.equal(por[5].ok, true);
  assert.deepEqual(r.mortos, ["s2"]);
});
test("lote: exceção ao enviar não derruba os outros avisos", async () => {
  const r = await processarLote([L(1, "s1"), L(2, "s2")], { enviar: async (sub) => { if (sub.endpoint.endsWith("s1")) throw new Error("rede"); return { ok: true, status: 201 }; } });
  assert.deepEqual(r.resultados.map((x) => [x.queue_id, x.ok]), [[1, false], [2, true]]);
});

const ENV = { SUPABASE_URL: "https://ficticio.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "svc-falsa", VAPID_PUBLIC_KEY: "PUB", VAPID_PRIVATE_KEY: "PRIV", VAPID_SUBJECT: "mailto:t@e.co" };
function req(method, q = "") { return new Request("https://f.test/push-send" + q, { method }); }
test("função: sem chaves VAPID não envia nada e diz configured:false; com chaves GET devolve só a pública", async () => {
  let rede = 0;
  const h0 = createHandler({ env: { SUPABASE_URL: ENV.SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: "x" }, fetch: async () => { rede++; return new Response("[]"); } });
  assert.deepEqual(await (await h0(req("GET"))).json(), { ok: true, configured: false });
  assert.deepEqual(await (await h0(req("POST"))).json(), { ok: true, configured: false, enviados: 0 });
  assert.equal(rede, 0, "sem chaves nem toca no banco");
  const h1 = createHandler({ env: ENV, fetch: async () => new Response("[]") });
  const k = await (await h1(req("GET"))).json();
  assert.deepEqual(k, { ok: true, configured: true, key: "PUB" });
  assert.ok(!JSON.stringify(k).includes("PRIV"));
});
test("função: POST reserva a fila, entrega, grava o resultado e remove aparelho morto — usando só a chave de serviço", async () => {
  const chamadas = [];
  const fetchFalso = async (url, o) => {
    const nome = String(url).split("/rpc/")[1]; const corpo = JSON.parse(o.body); chamadas.push({ nome, corpo, auth: o.headers.Authorization });
    if (nome === "push_claim") return new Response(JSON.stringify([L(1, "s1"), L(2, "s2")]), { status: 200 });
    return new Response("null", { status: 200 });
  };
  const h = createHandler({ env: ENV, fetch: fetchFalso, enviar: async (sub) => (sub.endpoint.endsWith("s1") ? { ok: true, status: 201 } : { ok: false, gone: true, status: 410 }) });
  const r = await h(req("POST")), j = await r.json();
  assert.equal(r.status, 200); assert.deepEqual(j, { ok: true, enviados: 1, falhas: 1, aparelhos_removidos: 1 });
  assert.deepEqual(chamadas.map((c) => c.nome), ["push_claim", "push_finish", "push_drop_subs"]);
  assert.ok(chamadas.every((c) => c.auth === "Bearer svc-falsa"));
  assert.deepEqual(chamadas[1].corpo.p_results.map((x) => x.queue_id), [1, 2]);
  assert.deepEqual(chamadas[2].corpo.p_ids, ["s2"]);
});
test("função: fila vazia responde 0; banco fora do ar responde 502 sem vazar detalhe; método estranho é recusado", async () => {
  const h = createHandler({ env: ENV, fetch: async () => new Response("[]", { status: 200 }) });
  assert.deepEqual(await (await h(req("POST"))).json(), { ok: true, enviados: 0 });
  const h2 = createHandler({ env: ENV, fetch: async () => new Response("boom", { status: 500 }) });
  const r2 = await h2(req("POST")); assert.equal(r2.status, 502); assert.deepEqual(await r2.json(), { ok: false, erro: "fila" });
  assert.equal((await h(req("DELETE"))).status, 405);
});

test("CORS vale para o CRM e para o endereço da Vercel do projeto; origem estranha recebe o do CRM", async () => {
  const h = createHandler({ env: {}, fetch: async () => new Response("{}") });
  const com = (o) => h(new Request("https://x.invalid/push-send", { method: "OPTIONS", headers: { origin: o } }));
  assert.equal((await com("https://peregrinosintercambio-pi.vercel.app")).headers.get("access-control-allow-origin"), "https://peregrinosintercambio-pi.vercel.app");
  assert.equal((await com("https://estranho.example")).headers.get("access-control-allow-origin"), "https://crm.peregrinosintercambio.com");
});
