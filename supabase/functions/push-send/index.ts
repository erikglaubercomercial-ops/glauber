/* push-send — entrega os avisos do app dos consultores no celular (Web Push, RFC 8030/8291/8292).

   Quem decide O QUE avisar e PARA QUEM é o banco (migração 177: gatilhos + push_scan + fila push_queue).
   Esta função só: reserva os avisos da fila (push_claim), criptografa e entrega a cada aparelho cadastrado e grava o resultado
   (push_finish). Aparelho que o navegador diz que não existe mais (404/410) é removido.

   Segredos (Supabase › Edge Functions › Secrets) — NUNCA no código nem no chat:
     VAPID_PUBLIC_KEY    chave pública VAPID (65 bytes em base64url). O app a lê daqui (GET) para assinar o aparelho.
     VAPID_PRIVATE_KEY   chave privada VAPID (32 bytes em base64url).
     VAPID_SUBJECT       contato do remetente, ex.: mailto:comercial@peregrinosintercambio.com
   Sem as chaves: GET devolve configured:false e a fila fica parada (os avisos vencem em 10 minutos).

   verify_jwt DESLIGADO de propósito: quem chama é o banco (pg_net, a cada novo aviso e a cada minuto) e a função NÃO aceita dados
   de fora; só esvazia a fila que o próprio banco montou. Nenhum conteúdo de cliente vai para o log. */
import { sendPush } from "./webpush.js";

const SITE_ORIGIN = "https://crm.peregrinosintercambio.com";
const ORIGENS = [SITE_ORIGIN, "https://peregrinosintercambio-pi.vercel.app"];   /* CRM + endereço da Vercel do mesmo projeto */
const CORS = {
  "Access-Control-Allow-Origin": SITE_ORIGIN, "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Max-Age": "600", "Vary": "Origin"
};
function json(status, corpo) {
  return new Response(JSON.stringify(corpo), { status: status, headers: Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, CORS) });
}

/* Entrega um lote. `linhas` = saída de push_claim (um registro por aviso × aparelho). Devolve o resultado por aviso e os aparelhos mortos. */
export async function processarLote(linhas, deps) {
  const porAviso = new Map();
  for (const l of linhas || []) {
    if (!porAviso.has(l.queue_id)) porAviso.set(l.queue_id, { aviso: l, aparelhos: [] });
    if (l.sub_id) porAviso.get(l.queue_id).aparelhos.push(l);
  }
  const resultados = [], mortos = new Set();
  for (const item of porAviso.values()) {
    if (!item.aparelhos.length) { resultados.push({ queue_id: item.aviso.queue_id, ok: false, sem_aparelho: true, erro: "sem_aparelho" }); continue; }
    const msg = { title: item.aviso.title, body: item.aviso.body, url: item.aviso.url, tag: item.aviso.tag, kind: item.aviso.kind };
    let entregou = false, ultimoErro = "";
    for (const ap of item.aparelhos) {
      try {
        const r = await deps.enviar({ endpoint: ap.endpoint, p256dh: ap.p256dh, auth: ap.auth }, msg);
        if (r.ok) entregou = true;
        else if (r.gone) mortos.add(ap.sub_id);
        else ultimoErro = "http_" + r.status;
      } catch (e) { ultimoErro = "falha_envio"; }
    }
    if (entregou) resultados.push({ queue_id: item.aviso.queue_id, ok: true });
    else if (item.aparelhos.every((a) => mortos.has(a.sub_id))) resultados.push({ queue_id: item.aviso.queue_id, ok: false, sem_aparelho: true, erro: "aparelho_removido" });
    else resultados.push({ queue_id: item.aviso.queue_id, ok: false, erro: ultimoErro || "falha" });
  }
  return { resultados: resultados, mortos: Array.from(mortos) };
}

export function createHandler(deps) {
  const env = deps.env || {};
  const doFetch = deps.fetch;
  const pub = env.VAPID_PUBLIC_KEY || "", priv = env.VAPID_PRIVATE_KEY || "", subject = env.VAPID_SUBJECT || "";
  const configurado = !!(pub && priv && subject);
  const supaUrl = String(env.SUPABASE_URL || "").replace(/\/+$/, "");
  const chave = env.SUPABASE_SERVICE_ROLE_KEY || "";
  async function rpc(nome, args) {
    const res = await doFetch(supaUrl + "/rest/v1/rpc/" + nome, { method: "POST", headers: { "Content-Type": "application/json", apikey: chave, Authorization: "Bearer " + chave }, body: JSON.stringify(args) });
    let dados = null; try { dados = await res.json(); } catch (e) { dados = null; }
    return { ok: res.ok, status: res.status, dados: dados };
  }
  return async function handler(req) {
    const res = await atender(req);
    const origem = req.headers.get("origin") || "";
    if (ORIGENS.indexOf(origem) >= 0) res.headers.set("Access-Control-Allow-Origin", origem);
    return res;
  };
  async function atender(req) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    const url = new URL(req.url);
    if (req.method === "GET") {
      return json(200, configurado ? { ok: true, configured: true, key: pub } : { ok: true, configured: false });   /* a chave pública é pública: o app a usa para assinar o aparelho */
    }
    if (req.method !== "POST") return json(405, { ok: false, erro: "metodo" });
    if (!configurado) return json(200, { ok: true, configured: false, enviados: 0 });
    if (!supaUrl || !chave) return json(500, { ok: false, erro: "sem_banco" });
    const lote = await rpc("push_claim", { p_limit: 50 });
    if (!lote.ok || !Array.isArray(lote.dados)) { console.error("push-send: push_claim falhou (HTTP " + lote.status + ")"); return json(502, { ok: false, erro: "fila" }); }
    if (!lote.dados.length) return json(200, { ok: true, enviados: 0 });
    const enviar = deps.enviar || ((sub, msg) => sendPush(sub, msg, { subject: subject, publicKey: pub, privateKey: priv }, doFetch, { ttl: 3600, urgency: "high" }));
    const { resultados, mortos } = await processarLote(lote.dados, { enviar: enviar });
    const fim = await rpc("push_finish", { p_results: resultados });
    if (!fim.ok) console.error("push-send: push_finish falhou (HTTP " + fim.status + ")");
    if (mortos.length) await rpc("push_drop_subs", { p_ids: mortos });
    return json(200, { ok: true, enviados: resultados.filter((r) => r.ok).length, falhas: resultados.filter((r) => !r.ok).length, aparelhos_removidos: mortos.length });
  }
}

if (typeof Deno !== "undefined" && typeof Deno.serve === "function") {
  Deno.serve(createHandler({ env: Deno.env.toObject(), fetch: function (url, opts) { return fetch(url, opts); } }));
}
