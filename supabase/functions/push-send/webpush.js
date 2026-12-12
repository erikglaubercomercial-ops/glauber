/* Web Push sem dependências: criptografia aes128gcm (RFC 8291) e assinatura VAPID (RFC 8292).
   Só usa Web Crypto, então roda igual no Deno (Edge Function) e no Node (testes). */
var subtle = globalThis.crypto.subtle;
var enc = new TextEncoder();

export function b64uDecode(s) {
  s = String(s || "").replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  var bin; try { bin = atob(s); } catch (e) { return new Uint8Array(0); }   /* texto inválido vira vazio e cai nas conferências de tamanho */
  var out = new Uint8Array(bin.length);
  for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export function b64uEncode(bytes) {
  var s = "";
  for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function concat() {
  var n = 0, i; for (i = 0; i < arguments.length; i++) n += arguments[i].length;
  var out = new Uint8Array(n), o = 0;
  for (i = 0; i < arguments.length; i++) { out.set(arguments[i], o); o += arguments[i].length; }
  return out;
}
function hkdf(ikm, salt, info, bytes) {
  return subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]).then(function (k) {
    return subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: salt, info: info }, k, bytes * 8);
  }).then(function (b) { return new Uint8Array(b); });
}

/* Criptografa a mensagem para um aparelho. `opts.salt` e `opts.asKeys` existem só para os testes. */
export async function encryptPayload(payload, uaPublicB64u, authB64u, opts) {
  opts = opts || {};
  var data = typeof payload === "string" ? enc.encode(payload) : payload;
  if (data.length > 3800) throw new Error("payload_grande");
  var uaPub = b64uDecode(uaPublicB64u), auth = b64uDecode(authB64u);
  if (uaPub.length !== 65 || uaPub[0] !== 4) throw new Error("chave_do_aparelho_invalida");
  if (auth.length !== 16) throw new Error("auth_invalido");
  var salt = opts.salt || globalThis.crypto.getRandomValues(new Uint8Array(16));
  var asKeys = opts.asKeys || await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  var asPub = new Uint8Array(await subtle.exportKey("raw", asKeys.publicKey));
  var uaKey = await subtle.importKey("raw", uaPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  var secret = new Uint8Array(await subtle.deriveBits({ name: "ECDH", public: uaKey }, asKeys.privateKey, 256));
  var keyInfo = concat(enc.encode("WebPush: info\0"), uaPub, asPub);
  var ikm = await hkdf(secret, auth, keyInfo, 32);
  var cek = await hkdf(ikm, salt, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  var nonce = await hkdf(ikm, salt, enc.encode("Content-Encoding: nonce\0"), 12);
  var aes = await subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  var plain = concat(data, new Uint8Array([2]));   /* 0x02 = último (e único) bloco */
  var cipher = new Uint8Array(await subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, plain));
  var rs = new Uint8Array([0, 0, 16, 0]);          /* tamanho do bloco: 4096 */
  return concat(salt, rs, new Uint8Array([65]), asPub, cipher);
}

/* JWT ES256 do VAPID. Chave privada = 32 bytes em base64url; pública = 65 bytes em base64url. */
export async function vapidAuthorization(endpoint, subject, publicB64u, privateB64u, nowSec) {
  var pub = b64uDecode(publicB64u), d = b64uDecode(privateB64u);
  if (pub.length !== 65 || pub[0] !== 4 || d.length !== 32) throw new Error("chaves_vapid_invalidas");
  var key = await subtle.importKey("jwk", { kty: "EC", crv: "P-256", d: b64uEncode(d), x: b64uEncode(pub.slice(1, 33)), y: b64uEncode(pub.slice(33, 65)), ext: true }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  var aud = new URL(endpoint).origin, exp = (nowSec || Math.floor(Date.now() / 1000)) + 12 * 3600;
  var head = b64uEncode(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  var body = b64uEncode(enc.encode(JSON.stringify({ aud: aud, exp: exp, sub: subject })));
  var sig = new Uint8Array(await subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(head + "." + body)));
  return "vapid t=" + head + "." + body + "." + b64uEncode(sig) + ", k=" + publicB64u;
}

/* Monta e envia a requisição ao serviço de push do navegador (FCM, Apple, Mozilla). */
export async function sendPush(sub, message, vapid, fetchFn, o) {
  o = o || {};
  var body = await encryptPayload(JSON.stringify(message), sub.p256dh, sub.auth);
  var headers = {
    Authorization: await vapidAuthorization(sub.endpoint, vapid.subject, vapid.publicKey, vapid.privateKey),
    "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream",
    TTL: String(o.ttl || 3600), Urgency: o.urgency || "high"
  };
  if (message.tag) headers.Topic = b64uEncode(enc.encode(String(message.tag))).slice(0, 32);
  var res = await (fetchFn || fetch)(sub.endpoint, { method: "POST", headers: headers, body: body });
  return { status: res.status, ok: res.status >= 200 && res.status < 300, gone: res.status === 404 || res.status === 410 };
}
