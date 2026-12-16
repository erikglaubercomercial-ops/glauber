/* Testes da função wa-send (envio pelo número oficial). Rodar:  node testes/wa-send.test.mjs
   A rede é simulada: não chama a Meta nem o Supabase de verdade. Dados INVENTADOS (token e telefone falsos).
   Opcionais: ficam fora da publicação (ver .vercelignore). */
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const { createHandler } = await import(pathToFileURL(path.join(aqui, "..", "supabase", "functions", "wa-send", "index.ts")).href);

const SUPA = "https://projeto-ficticio.supabase.co";
const TOKEN = "token-falso-do-teste-9f3a";
const PHONE_ID = "100000000000001";
const CHAVE_SERVICO = "chave-servico-falsa-7c2e";
const CONV = "11111111-2222-4333-8444-555555555555";
const MSG = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const LOGIN = "Bearer jwt.usuario.falso";
const ENV = { SUPABASE_URL: SUPA, SUPABASE_SERVICE_ROLE_KEY: CHAVE_SERVICO, SUPABASE_ANON_KEY: "anon-falsa", WHATSAPP_ACCESS_TOKEN: TOKEN, WHATSAPP_PHONE_NUMBER_ID: PHONE_ID };

function pedido(corpo, cabecalhos = {}) {
  return new Request("https://projeto-ficticio.functions.supabase.co/wa-send", {
    method: "POST",
    headers: Object.assign({ "content-type": "application/json", authorization: LOGIN, apikey: "anon-falsa" }, cabecalhos),
    body: JSON.stringify(corpo)
  });
}
function rede(roteiro) {
  const chamadas = [];
  async function fetchFalso(url, opts = {}) {
    chamadas.push({ url: String(url), opts });
    const r = roteiro(String(url), opts);
    if (r instanceof Error) throw r;
    return r;
  }
  return { fetch: fetchFalso, chamadas };
}
const resposta = (status, corpo) => new Response(corpo === undefined ? null : JSON.stringify(corpo), { status, headers: { "content-type": "application/json" } });
const rpcDe = (url) => url.split("/rest/v1/rpc/")[1] || "";
const nada = () => { throw new Error("não devia chamar a rede"); };
const corpoDe = (chamada) => JSON.parse(chamada.opts.body);

test("status sem segredos: configured false e nenhuma chamada", async () => {
  const net = rede(nada);
  const h = createHandler({ env: { SUPABASE_URL: SUPA }, fetch: net.fetch });
  const r = await h(pedido({ action: "status" }));
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true, configured: false });
  assert.equal(net.chamadas.length, 0);
});

test("status com os dois segredos: configured true", async () => {
  const h = createHandler({ env: ENV, fetch: rede(nada).fetch });
  const r = await h(pedido({ action: "status" }));
  assert.deepEqual(await r.json(), { ok: true, configured: true });
});

test("OPTIONS responde 204 com CORS só para o site do CRM", async () => {
  const h = createHandler({ env: ENV, fetch: rede(nada).fetch });
  const r = await h(new Request("https://projeto-ficticio.functions.supabase.co/wa-send", { method: "OPTIONS" }));
  assert.equal(r.status, 204);
  assert.equal(r.headers.get("access-control-allow-origin"), "https://crm.peregrinosintercambio.com");
});

test("CORS também vale para o endereço da Vercel do projeto; origem estranha recebe o do CRM", async () => {
  const h = createHandler({ env: ENV, fetch: rede(nada).fetch });
  const com = (o) => h(new Request("https://x.invalid/wa-send", { method: "OPTIONS", headers: { origin: o } }));
  assert.equal((await com("https://peregrinosintercambio-pi.vercel.app")).headers.get("access-control-allow-origin"), "https://peregrinosintercambio-pi.vercel.app");
  assert.equal((await com("https://crm.peregrinosintercambio.com")).headers.get("access-control-allow-origin"), "https://crm.peregrinosintercambio.com");
  assert.equal((await com("https://site-estranho.example")).headers.get("access-control-allow-origin"), "https://crm.peregrinosintercambio.com");
  const st = await h(new Request("https://x.invalid/wa-send", { method: "POST", headers: { origin: "https://peregrinosintercambio-pi.vercel.app", authorization: "Bearer t", "content-type": "application/json" }, body: JSON.stringify({ action: "status" }) }));
  assert.equal(st.headers.get("access-control-allow-origin"), "https://peregrinosintercambio-pi.vercel.app");
});

test("sem login (sem Bearer): 401 e nada é chamado", async () => {
  const net = rede(nada);
  const h = createHandler({ env: ENV, fetch: net.fetch });
  const r = await h(new Request("https://x.invalid/wa-send", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }));
  assert.equal(r.status, 401);
  assert.equal(net.chamadas.length, 0);
});

test("sem segredos: 503 nao_configurado e NADA é gravado nem enviado", async () => {
  const net = rede((url) => (url.includes("/rest/v1/wa_conversations") ? resposta(200, [{ is_test: false }]) : nada()));
  const h = createHandler({ env: { SUPABASE_URL: SUPA }, fetch: net.fetch });
  const r = await h(pedido({ conversation_id: CONV, body: "Oi" }));
  assert.equal(r.status, 503);
  assert.equal((await r.json()).code, "nao_configurado");
  assert.ok(net.chamadas.every((c) => c.opts.method === "GET"), "só consulta; nada gravado");
});

test("sem segredos, conversa de TESTE passa sem chamar a Meta", async () => {
  const net = rede((url) => {
    if (url.includes("/rest/v1/wa_conversations")) return resposta(200, [{ is_test: true }]);
    if (rpcDe(url) === "wa_enqueue_outbound") return resposta(200, [{ message_id: MSG, phone: "90000000011", is_test: true, lead_id: null }]);
    if (url.startsWith("https://graph.facebook.com/")) return nada();
    return new Response(null, { status: 204 });
  });
  const h = createHandler({ env: { SUPABASE_URL: SUPA, SUPABASE_SERVICE_ROLE_KEY: CHAVE_SERVICO }, fetch: net.fetch });
  const r = await h(pedido({ conversation_id: CONV, body: "Oi" }));
  assert.equal(r.status, 200);
  assert.equal((await r.json()).simulado, true);
});

test("pedido inválido (conversa que não é código, texto vazio, texto longo): nenhuma chamada", async () => {
  const net = rede(nada);
  const h = createHandler({ env: ENV, fetch: net.fetch });
  const casos = [
    [{ conversation_id: "nao-e-uuid", body: "Oi" }, "pedido_invalido"],
    [{ conversation_id: CONV, body: "   " }, "mensagem_vazia"],
    [{ conversation_id: CONV, body: "x".repeat(4001) }, "mensagem_longa"],
    [{ conversation_id: CONV }, "mensagem_vazia"]
  ];
  for (const [corpo, codigo] of casos) {
    const r = await h(pedido(corpo));
    assert.equal(r.status, 400, codigo);
    assert.equal((await r.json()).code, codigo);
  }
  assert.equal(net.chamadas.length, 0);
});

test("o banco recusa: sem_acesso → 403, fora_da_janela → 409, login inválido → 401; a Meta não é chamada", async () => {
  const casos = [
    [400, { message: "sem_acesso", code: "P0001" }, 403, "sem_acesso"],
    [400, { message: "fora_da_janela", code: "P0001" }, 409, "fora_da_janela"],
    [401, { message: "JWT expired" }, 401, "sem_login"],
    [500, { message: "outra coisa estranha" }, 500, "erro_interno"]
  ];
  for (const [status, corpo, esperado, codigo] of casos) {
    const net = rede((url) => (rpcDe(url) === "wa_enqueue_outbound" ? resposta(status, corpo) : nada()));
    const h = createHandler({ env: ENV, fetch: net.fetch });
    const r = await h(pedido({ conversation_id: CONV, body: "Oi" }));
    assert.equal(r.status, esperado, codigo);
    assert.equal((await r.json()).code, codigo);
    assert.equal(net.chamadas.length, 1, "só o banco foi chamado");
  }
});

test("envio certo: grava na fila com o login de quem pediu, chama a Meta com o token e só dígitos, marca enviada com o id da Meta", async () => {
  const net = rede((url) => {
    if (rpcDe(url) === "wa_enqueue_outbound") return resposta(200, [{ message_id: MSG, phone: "5511900000001", is_test: false, lead_id: null }]);
    if (url.startsWith("https://graph.facebook.com/")) return resposta(200, { messages: [{ id: "wamid.ABC123" }] });
    if (rpcDe(url) === "wa_marcar_envio") return new Response(null, { status: 204 });
    return nada();
  });
  const h = createHandler({ env: ENV, fetch: net.fetch });
  const r = await h(pedido({ conversation_id: CONV, body: "  Oi, tudo bem?  " }));
  assert.equal(r.status, 200);
  const corpo = await r.json();
  assert.deepEqual(corpo, { ok: true, message_id: MSG, status: "sent" });
  assert.ok(!JSON.stringify(corpo).includes(TOKEN), "o token nunca volta na resposta");

  const [banco, meta, marca] = net.chamadas;
  assert.equal(rpcDe(banco.url), "wa_enqueue_outbound");
  assert.equal(banco.opts.headers.Authorization, LOGIN, "o banco recebe o login de quem pediu");
  assert.deepEqual(corpoDe(banco), { p_conv: CONV, p_body: "Oi, tudo bem?" });

  assert.equal(meta.url, "https://graph.facebook.com/v23.0/" + PHONE_ID + "/messages");
  assert.equal(meta.opts.headers.Authorization, "Bearer " + TOKEN);
  assert.deepEqual(corpoDe(meta), { messaging_product: "whatsapp", recipient_type: "individual", to: "5511900000001", type: "text", text: { preview_url: false, body: "Oi, tudo bem?" } });

  assert.equal(rpcDe(marca.url), "wa_marcar_envio");
  assert.equal(marca.opts.headers.Authorization, "Bearer " + CHAVE_SERVICO, "o resultado é gravado só com a chave de serviço");
  assert.deepEqual(corpoDe(marca), { p_message_id: MSG, p_status: "sent", p_wa_message_id: "wamid.ABC123", p_erro: null });
});

test("a Meta recusa (código 131047): marca falhou com o código e responde 502 sem o texto da Meta", async () => {
  const net = rede((url) => {
    if (rpcDe(url) === "wa_enqueue_outbound") return resposta(200, [{ message_id: MSG, phone: "5511900000001", is_test: false, lead_id: null }]);
    if (url.startsWith("https://graph.facebook.com/")) return resposta(400, { error: { code: 131047, message: "Mensagem recusada: texto de teste da Meta" } });
    return new Response(null, { status: 204 });
  });
  const h = createHandler({ env: ENV, fetch: net.fetch });
  const r = await h(pedido({ conversation_id: CONV, body: "Oi" }));
  assert.equal(r.status, 502);
  const corpo = await r.json();
  assert.equal(corpo.code, "envio_recusado");
  assert.ok(!JSON.stringify(corpo).includes("texto de teste da Meta"));
  const marca = corpoDe(net.chamadas[2]);
  assert.equal(marca.p_status, "failed");
  assert.equal(marca.p_erro, "131047");
  assert.equal(marca.p_wa_message_id, null);
});

test("resposta da Meta sem id da mensagem não conta como enviada", async () => {
  const net = rede((url) => {
    if (rpcDe(url) === "wa_enqueue_outbound") return resposta(200, [{ message_id: MSG, phone: "5511900000001", is_test: false, lead_id: null }]);
    if (url.startsWith("https://graph.facebook.com/")) return resposta(200, { messages: [] });
    return new Response(null, { status: 204 });
  });
  const h = createHandler({ env: ENV, fetch: net.fetch });
  const r = await h(pedido({ conversation_id: CONV, body: "Oi" }));
  assert.equal(r.status, 502);
  assert.equal(corpoDe(net.chamadas[2]).p_status, "failed");
});

test("a rede cai na hora de falar com a Meta: marca falhou (rede) e responde 502 rede", async () => {
  const net = rede((url) => {
    if (rpcDe(url) === "wa_enqueue_outbound") return resposta(200, [{ message_id: MSG, phone: "5511900000001", is_test: false, lead_id: null }]);
    if (url.startsWith("https://graph.facebook.com/")) return new Error("ECONNRESET falso");
    return new Response(null, { status: 204 });
  });
  const h = createHandler({ env: ENV, fetch: net.fetch });
  const r = await h(pedido({ conversation_id: CONV, body: "Oi" }));
  assert.equal(r.status, 502);
  assert.equal((await r.json()).code, "rede");
  assert.equal(corpoDe(net.chamadas[2]).p_erro, "rede");
});

test("conversa de teste (número fictício): não chama a Meta e marca enviada sem id", async () => {
  const net = rede((url) => {
    if (rpcDe(url) === "wa_enqueue_outbound") return resposta(200, [{ message_id: MSG, phone: "90000000011", is_test: true, lead_id: null }]);
    if (url.startsWith("https://graph.facebook.com/")) return nada();
    return new Response(null, { status: 204 });
  });
  const h = createHandler({ env: ENV, fetch: net.fetch });
  const r = await h(pedido({ conversation_id: CONV, body: "Oi" }));
  assert.equal(r.status, 200);
  assert.equal((await r.json()).simulado, true);
  assert.equal(net.chamadas.filter((c) => c.url.startsWith("https://graph.facebook.com/")).length, 0);
  assert.equal(corpoDe(net.chamadas[1]).p_status, "sent");
  assert.equal(corpoDe(net.chamadas[1]).p_wa_message_id, null);
});

test("telefone gravado de forma inválida: não chama a Meta, marca falhou e responde 422", async () => {
  const net = rede((url) => {
    if (rpcDe(url) === "wa_enqueue_outbound") return resposta(200, [{ message_id: MSG, phone: "abc-123", is_test: false, lead_id: null }]);
    if (url.startsWith("https://graph.facebook.com/")) return nada();
    return new Response(null, { status: 204 });
  });
  const h = createHandler({ env: ENV, fetch: net.fetch });
  const r = await h(pedido({ conversation_id: CONV, body: "Oi" }));
  assert.equal(r.status, 422);
  assert.equal((await r.json()).code, "telefone_invalido");
  assert.equal(corpoDe(net.chamadas[1]).p_erro, "telefone_invalido");
});

test("a versão da API pode ser trocada pelo segredo WHATSAPP_API_VERSION", async () => {
  const net = rede((url) => {
    if (rpcDe(url) === "wa_enqueue_outbound") return resposta(200, [{ message_id: MSG, phone: "5511900000001", is_test: false, lead_id: null }]);
    if (url.startsWith("https://graph.facebook.com/")) return resposta(200, { messages: [{ id: "wamid.X" }] });
    return new Response(null, { status: 204 });
  });
  const h = createHandler({ env: Object.assign({}, ENV, { WHATSAPP_API_VERSION: "v99.0" }), fetch: net.fetch });
  await h(pedido({ conversation_id: CONV, body: "Oi" }));
  assert.equal(net.chamadas[1].url, "https://graph.facebook.com/v99.0/" + PHONE_ID + "/messages");
});

/* ---------------- modelos (templates) ---------------- */
const LEAD = "99999999-aaaa-4bbb-8ccc-dddddddddddd";
const LINHA_MODELO = { msg_id: MSG, conv_id: CONV, to_phone: "5511900000001", conv_is_test: false, conv_lead_id: LEAD, tpl_language: "pt_BR", tpl_name: "primeiro_contato_lead_novo", tpl_params: ["Maria", "Ana"] };
const PEDIDO_MODELO = { action: "template", template: "primeiro_contato_lead_novo", params: ["Maria", "Ana"], lead_id: LEAD, phone: "5511900000001" };

test("modelo: o banco aprova, a Meta recebe o template com os dois dados e o resultado é gravado", async () => {
  const net = rede((url) => {
    if (rpcDe(url) === "wa_enqueue_template") return resposta(200, [LINHA_MODELO]);
    if (url.startsWith("https://graph.facebook.com/")) return resposta(200, { messages: [{ id: "wamid.MODELO" }] });
    return new Response(null, { status: 204 });
  });
  const h = createHandler({ env: ENV, fetch: net.fetch });
  const r = await h(pedido(PEDIDO_MODELO));
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.ok, true); assert.equal(j.conversation_id, CONV); assert.equal(j.status, "sent");
  const rpc1 = corpoDe(net.chamadas[0]);
  assert.deepEqual(rpc1, { p_conv: null, p_lead: LEAD, p_phone: "5511900000001", p_template: "primeiro_contato_lead_novo", p_params: ["Maria", "Ana"] });
  assert.equal(net.chamadas[0].opts.headers.Authorization, LOGIN, "o banco recebe o login de quem pediu");
  const meta = corpoDe(net.chamadas[1]);
  assert.equal(meta.type, "template"); assert.equal(meta.to, "5511900000001");
  assert.equal(meta.template.name, "primeiro_contato_lead_novo"); assert.equal(meta.template.language.code, "pt_BR");
  assert.deepEqual(meta.template.components[0].parameters, [{ type: "text", text: "Maria" }, { type: "text", text: "Ana" }]);
  assert.equal(net.chamadas[1].opts.headers.Authorization, "Bearer " + TOKEN);
  const grava = corpoDe(net.chamadas[2]);
  assert.equal(grava.p_status, "sent"); assert.equal(grava.p_wa_message_id, "wamid.MODELO");
});

test("modelo em conversa que já existe: manda conversation_id e não manda telefone", async () => {
  const net = rede((url) => {
    if (rpcDe(url) === "wa_enqueue_template") return resposta(200, [LINHA_MODELO]);
    if (url.startsWith("https://graph.facebook.com/")) return resposta(200, { messages: [{ id: "wamid.M2" }] });
    return new Response(null, { status: 204 });
  });
  const h = createHandler({ env: ENV, fetch: net.fetch });
  const r = await h(pedido({ action: "template", template: "retomada_contato", params: ["Maria", "Ana"], conversation_id: CONV }));
  assert.equal(r.status, 200);
  const rpc1 = corpoDe(net.chamadas[0]);
  assert.equal(rpc1.p_conv, CONV); assert.equal(rpc1.p_lead, null); assert.equal(rpc1.p_phone, null);
});

test("modelo recusado pelo banco devolve só o código curto e não chama a Meta", async () => {
  for (const [msg, status] of [["modelo_indisponivel", 409], ["modelo_recente", 409], ["parametros_invalidos", 400], ["sem_acesso", 403], ["telefone_invalido", 422]]) {
    const net = rede((url) => {
      if (rpcDe(url) === "wa_enqueue_template") return resposta(400, { message: msg, code: "P0001" });
      return nada();
    });
    const h = createHandler({ env: ENV, fetch: net.fetch });
    const r = await h(pedido(PEDIDO_MODELO));
    assert.equal(r.status, status, msg);
    assert.equal((await r.json()).code, msg);
    assert.equal(net.chamadas.length, 1);
  }
});

test("modelo: pedido malformado é recusado sem chamar nada", async () => {
  const ruins = [
    { action: "template", template: "Nome Inválido", params: ["a"], lead_id: LEAD, phone: "5511900000001" },
    { action: "template", template: "retomada_contato", params: "Maria", lead_id: LEAD, phone: "5511900000001" },
    { action: "template", template: "retomada_contato", params: [], lead_id: LEAD, phone: "5511900000001" },
    { action: "template", template: "retomada_contato", params: ["a", 2], lead_id: LEAD, phone: "5511900000001" },
    { action: "template", template: "retomada_contato", params: ["a"] },
    { action: "template", template: "retomada_contato", params: ["a"], lead_id: LEAD, conversation_id: CONV, phone: "5511900000001" },
    { action: "template", template: "retomada_contato", params: ["a"], lead_id: "nao-e-uuid", phone: "5511900000001" },
    { action: "template", template: "retomada_contato", params: ["a"], lead_id: LEAD, phone: "abc" }
  ];
  for (const corpo of ruins) {
    const net = rede(nada);
    const h = createHandler({ env: ENV, fetch: net.fetch });
    const r = await h(pedido(corpo));
    assert.equal(r.status, 400, JSON.stringify(corpo));
    assert.equal(net.chamadas.length, 0);
  }
});

test("modelo sem segredos: lead sem conversa dá 503 sem gravar nada; conversa real também", async () => {
  const net = rede((url) => (url.includes("/rest/v1/wa_conversations") ? resposta(200, [{ is_test: false }]) : nada()));
  const h = createHandler({ env: { SUPABASE_URL: SUPA }, fetch: net.fetch });
  let r = await h(pedido(PEDIDO_MODELO));
  assert.equal(r.status, 503); assert.equal((await r.json()).code, "nao_configurado");
  r = await h(pedido({ action: "template", template: "retomada_contato", params: ["a", "b"], conversation_id: CONV }));
  assert.equal(r.status, 503);
  assert.ok(net.chamadas.every((c) => c.opts.method === "GET"));
});

test("modelo em conversa de TESTE sem segredos: simulado, não chama a Meta", async () => {
  const net = rede((url) => {
    if (url.includes("/rest/v1/wa_conversations")) return resposta(200, [{ is_test: true }]);
    if (rpcDe(url) === "wa_enqueue_template") return resposta(200, [Object.assign({}, LINHA_MODELO, { conv_is_test: true })]);
    if (url.startsWith("https://graph.facebook.com/")) return nada();
    return new Response(null, { status: 204 });
  });
  const h = createHandler({ env: { SUPABASE_URL: SUPA, SUPABASE_SERVICE_ROLE_KEY: CHAVE_SERVICO }, fetch: net.fetch });
  const r = await h(pedido({ action: "template", template: "retomada_contato", params: ["a", "b"], conversation_id: CONV }));
  assert.equal(r.status, 200);
  assert.equal((await r.json()).simulado, true);
  assert.equal(net.chamadas.filter((c) => c.url.startsWith("https://graph.facebook.com/")).length, 0);
});

test("modelo recusado pela Meta: marca falhou com o código e responde envio_recusado sem vazar o texto da Meta", async () => {
  const net = rede((url) => {
    if (rpcDe(url) === "wa_enqueue_template") return resposta(200, [LINHA_MODELO]);
    if (url.startsWith("https://graph.facebook.com/")) return resposta(400, { error: { code: 132001, message: "Template name does not exist com dado secreto 5511900000001" } });
    return new Response(null, { status: 204 });
  });
  const h = createHandler({ env: ENV, fetch: net.fetch });
  const r = await h(pedido(PEDIDO_MODELO));
  assert.equal(r.status, 502);
  const texto = await r.text();
  assert.ok(texto.includes("envio_recusado")); assert.ok(!texto.includes("secreto")); assert.ok(!texto.includes(TOKEN));
  assert.equal(corpoDe(net.chamadas[2]).p_status, "failed"); assert.equal(corpoDe(net.chamadas[2]).p_erro, "132001");
});

test("modelo: falha de rede na Meta marca falhou (rede)", async () => {
  const net = rede((url) => {
    if (rpcDe(url) === "wa_enqueue_template") return resposta(200, [LINHA_MODELO]);
    if (url.startsWith("https://graph.facebook.com/")) return new Error("fora do ar");
    return new Response(null, { status: 204 });
  });
  const h = createHandler({ env: ENV, fetch: net.fetch });
  const r = await h(pedido(PEDIDO_MODELO));
  assert.equal(r.status, 502); assert.equal((await r.json()).code, "rede");
  assert.equal(corpoDe(net.chamadas[2]).p_erro, "rede");
});

/* ---------------- anexos (action "media") ---------------- */
const CAMINHO = CONV + "/out/1700000000-ab12-foto.jpg";
function roteiroMidia(extra = {}) {
  return (url, opts) => {
    if (url.includes("/rest/v1/rpc/wa_enqueue_media")) return resposta(200, [Object.assign({ message_id: MSG, phone: "5599900000001", is_test: false, lead_id: null, media_type: "image", media_path: CAMINHO, media_mime: "image/jpeg", media_name: "foto.jpg", caption: "olha só" }, extra)]);
    if (url.includes("/storage/v1/object/sign/wa-media/")) return resposta(200, { signedURL: "/object/sign/wa-media/" + CAMINHO + "?token=abc" });
    if (url.includes("graph.facebook.com")) return resposta(200, { messages: [{ id: "wamid.MIDIA" }] });
    if (url.includes("/rpc/wa_marcar_envio")) return resposta(204);
    throw new Error("chamada inesperada: " + url);
  };
}

test("anexo (imagem com legenda): banco, link temporário, Meta e resultado gravado", async () => {
  const net = rede(roteiroMidia());
  const h = createHandler({ env: ENV, fetch: net.fetch });
  const r = await h(pedido({ action: "media", conversation_id: CONV, media_path: CAMINHO, name: "foto.jpg", caption: "olha só" }));
  assert.equal(r.status, 200);
  const enf = net.chamadas.find(c => rpcDe(c.url) === "wa_enqueue_media");
  assert.deepEqual(corpoDe(enf), { p_conv: CONV, p_path: CAMINHO, p_name: "foto.jpg", p_caption: "olha só" });
  assert.equal(enf.opts.headers.Authorization, LOGIN, "o banco recebe o login de quem pediu");
  const sign = net.chamadas.find(c => c.url.includes("/storage/v1/object/sign/wa-media/"));
  assert.equal(sign.opts.headers.Authorization, "Bearer " + CHAVE_SERVICO, "o link temporário usa a chave de serviço");
  const meta = net.chamadas.find(c => c.url.includes("graph.facebook.com"));
  const m = corpoDe(meta);
  assert.equal(m.type, "image"); assert.equal(m.to, "5599900000001");
  assert.equal(m.image.caption, "olha só");
  assert.ok(m.image.link.startsWith(SUPA + "/storage/v1/object/sign/wa-media/" + CONV + "/out/"), m.image.link);
  const fim = net.chamadas.find(c => rpcDe(c.url) === "wa_marcar_envio");
  assert.deepEqual(corpoDe(fim), { p_message_id: MSG, p_status: "sent", p_wa_message_id: "wamid.MIDIA", p_erro: null });
});

test("anexo documento leva filename; áudio nunca leva legenda", async () => {
  let net = rede(roteiroMidia({ media_type: "document", media_name: "Proposta.pdf", media_mime: "application/pdf" }));
  let h = createHandler({ env: ENV, fetch: net.fetch });
  await h(pedido({ action: "media", conversation_id: CONV, media_path: CAMINHO, name: "Proposta.pdf", caption: "olha só" }));
  let m = corpoDe(net.chamadas.find(c => c.url.includes("graph.facebook.com")));
  assert.equal(m.type, "document"); assert.equal(m.document.filename, "Proposta.pdf"); assert.equal(m.document.caption, "olha só");
  net = rede(roteiroMidia({ media_type: "audio", caption: "" }));
  h = createHandler({ env: ENV, fetch: net.fetch });
  await h(pedido({ action: "media", conversation_id: CONV, media_path: CAMINHO, name: "som.ogg" }));
  m = corpoDe(net.chamadas.find(c => c.url.includes("graph.facebook.com")));
  assert.equal(m.type, "audio"); assert.equal("caption" in m.audio, false); assert.equal("filename" in m.audio, false);
});

test("áudio OGG/Opus vai como nota de voz (voice: true); MP3 e outros seguem como áudio comum", async () => {
  async function envia(mime) {
    const net = rede(roteiroMidia({ media_type: "audio", media_mime: mime, caption: "" }));
    const h = createHandler({ env: ENV, fetch: net.fetch });
    const r = await h(pedido({ action: "media", conversation_id: CONV, media_path: CAMINHO, name: "som" }));
    assert.equal(r.status, 200);
    return corpoDe(net.chamadas.find(c => c.url.includes("graph.facebook.com")));
  }
  assert.equal((await envia("audio/ogg")).audio.voice, true);
  assert.equal((await envia("audio/ogg; codecs=opus")).audio.voice, true);
  assert.equal("voice" in (await envia("audio/mpeg")).audio, false);
  assert.equal("voice" in (await envia("audio/mp4")).audio, false);
  const img = rede(roteiroMidia({ media_mime: "image/jpeg" }));
  await createHandler({ env: ENV, fetch: img.fetch })(pedido({ action: "media", conversation_id: CONV, media_path: CAMINHO, name: "foto.jpg" }));
  assert.equal("voice" in corpoDe(img.chamadas.find(c => c.url.includes("graph.facebook.com"))).image, false);
});

test("contato bloqueado: o banco recusa e a função devolve 403 com o código, sem chamar a Meta", async () => {
  const net = rede((url) => {
    if (url.includes("/rest/v1/rpc/wa_enqueue_outbound")) return resposta(400, { message: "contato_bloqueado" });
    throw new Error("chamada inesperada: " + url);
  });
  const h = createHandler({ env: ENV, fetch: net.fetch });
  const r = await h(pedido({ conversation_id: CONV, body: "oi" }));
  assert.equal(r.status, 403);
  assert.equal((await r.json()).code, "contato_bloqueado");
  assert.equal(net.chamadas.some(c => c.url.includes("graph.facebook.com")), false);
});

test("anexo: caminho de outra conversa, com .. ou fora de /out/ é recusado sem tocar a rede", async () => {
  const net = rede(nada);
  const h = createHandler({ env: ENV, fetch: net.fetch });
  for (const caminho of ["22222222-2222-4333-8444-555555555555/out/a.jpg", CONV + "/in/a.jpg", CONV + "/out/../x.jpg", "", CONV + "/out/" + "a".repeat(400)]) {
    const r = await h(pedido({ action: "media", conversation_id: CONV, media_path: caminho, name: "a.jpg" }));
    assert.equal(r.status, 400, caminho);
    assert.equal((await r.json()).code, "pedido_invalido");
  }
  assert.equal(net.chamadas.length, 0);
});

test("anexo: erros do banco viram códigos (tipo, tamanho, janela, acesso)", async () => {
  for (const [msg, status] of [["tipo_nao_aceito", 415], ["arquivo_grande", 413], ["fora_da_janela", 409], ["sem_acesso", 403], ["arquivo_inexistente", 400], ["legenda_longa", 400]]) {
    const net = rede((url) => url.includes("wa_enqueue_media") ? resposta(400, { message: msg }) : nada());
    const h = createHandler({ env: ENV, fetch: net.fetch });
    const r = await h(pedido({ action: "media", conversation_id: CONV, media_path: CAMINHO, name: "a.jpg" }));
    assert.equal(r.status, status, msg);
    assert.equal((await r.json()).code, msg);
    assert.equal(net.chamadas.some(c => c.url.includes("graph.facebook.com")), false, "não chama a Meta quando o banco recusa");
  }
});

test("anexo sem segredos da Meta: só conversa de teste passa, e nada vai à Meta", async () => {
  let net = rede((url) => url.includes("wa_conversations") ? resposta(200, [{ is_test: false }]) : nada());
  let h = createHandler({ env: { SUPABASE_URL: SUPA, SUPABASE_SERVICE_ROLE_KEY: CHAVE_SERVICO }, fetch: net.fetch });
  let r = await h(pedido({ action: "media", conversation_id: CONV, media_path: CAMINHO, name: "a.jpg" }));
  assert.equal(r.status, 503);
  net = rede((url) => {
    if (url.includes("wa_conversations")) return resposta(200, [{ is_test: true }]);
    if (url.includes("wa_enqueue_media")) return resposta(200, [{ message_id: MSG, phone: "900000000001", is_test: true, media_type: "image" }]);
    if (url.includes("wa_marcar_envio")) return resposta(204);
    return nada();
  });
  h = createHandler({ env: { SUPABASE_URL: SUPA, SUPABASE_SERVICE_ROLE_KEY: CHAVE_SERVICO }, fetch: net.fetch });
  r = await h(pedido({ action: "media", conversation_id: CONV, media_path: CAMINHO, name: "a.jpg" }));
  assert.equal(r.status, 200); assert.equal((await r.json()).simulado, true);
  assert.equal(net.chamadas.some(c => c.url.includes("graph.facebook.com")), false);
});

test("anexo: Meta recusa → mensagem marcada como falha, resposta sem texto da Meta", async () => {
  const net = rede((url, opts) => {
    if (url.includes("graph.facebook.com")) return resposta(400, { error: { code: 131053, message: "texto secreto da Meta" } });
    return roteiroMidia()(url, opts);
  });
  const h = createHandler({ env: ENV, fetch: net.fetch });
  const r = await h(pedido({ action: "media", conversation_id: CONV, media_path: CAMINHO, name: "foto.jpg" }));
  assert.equal(r.status, 502);
  const txt = JSON.stringify(await r.json());
  assert.equal(txt.includes("secreto"), false);
  const fim = net.chamadas.find(c => rpcDe(c.url) === "wa_marcar_envio");
  assert.equal(corpoDe(fim).p_status, "failed");
});
