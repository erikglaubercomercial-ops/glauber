/* Lê o corpo do webhook da API oficial do WhatsApp (Meta) e devolve as mensagens recebidas e as atualizações de entrega.
   Sem texto de mídia: guarda um rótulo ("[imagem]", "[áudio]"…) + legenda — baixar arquivos fica para uma etapa futura. */

const LABEL = { image: "[imagem]", audio: "[áudio]", voice: "[áudio]", video: "[vídeo]", document: "[documento]", sticker: "[figurinha]", location: "[localização]", contacts: "[contato]", reaction: "[reação]" };

export function messageBody(m) {
  const t = m.type;
  if (t === "text") return String((m.text && m.text.body) || "");
  if (t === "button") return String((m.button && (m.button.text || m.button.payload)) || "[botão]");
  if (t === "interactive") {
    const i = m.interactive || {};
    const r = i.button_reply || i.list_reply || {};
    return String(r.title || "[resposta interativa]");
  }
  if (t === "reaction") return `[reação ${(m.reaction && m.reaction.emoji) || ""}]`.trim();
  const cap = m[t] && m[t].caption ? ` ${m[t].caption}` : "";
  const fname = t === "document" && m.document && m.document.filename ? ` ${m.document.filename}` : "";
  return `${LABEL[t] || "[mensagem]"}${fname}${cap}`;
}

/* mídia recebida: a Meta manda só o id; o arquivo é baixado depois (webhook) e guardado no Storage */
const MIDIA = ["image", "audio", "voice", "video", "document", "sticker"];
const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "video/mp4": "mp4", "video/3gpp": "3gp", "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/aac": "aac", "audio/amr": "amr", "application/pdf": "pdf", "text/plain": "txt" };
export const MAX_MIDIA_BYTES = 20 * 1024 * 1024;
export function mediaPath(conversationId, waMessageId, filename, mime, type) {
  const m = String(mime || "").split(";")[0].trim().toLowerCase();
  let nome = String(filename || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/\.{2,}/g, ".").replace(/^[-.]+|-+$/g, "").slice(0, 80);
  if (!nome) nome = String(type || "arquivo") + "." + (EXT[m] || "bin");
  const id = String(waMessageId || "").replace(/[^A-Za-z0-9_-]+/g, "").slice(0, 80) || String(Date.now());
  return `${conversationId}/in/${id}-${nome}`;
}

/* motivo da falha que a Meta informa numa atualização de entrega: "131053 Media upload error - detalhe" (vazio se não houver) */
export function statusError(s) {
  const e = s && Array.isArray(s.errors) ? s.errors[0] : null;
  if (!e) return "";
  const det = e.error_data && e.error_data.details ? ` - ${e.error_data.details}` : "";
  return `${e.code != null ? e.code : ""} ${e.title || e.message || ""}${det}`.trim().replace(/\s+/g, " ").slice(0, 120);
}

/* → { messages: [{phone,name,wa_message_id,type,body,ts}], statuses: [{id,status,erro}] } */
export function parseWebhook(payload, expectedPhoneNumberId = "") {
  const messages = [], statuses = [];
  for (const entry of (payload && payload.entry) || []) {
    for (const ch of entry.changes || []) {
      const v = ch.value || {};
      if (expectedPhoneNumberId && v.metadata && String(v.metadata.phone_number_id) !== String(expectedPhoneNumberId)) continue;
      const names = {};
      for (const c of v.contacts || []) if (c.wa_id) names[c.wa_id] = (c.profile && c.profile.name) || "";
      for (const m of v.messages || []) {
        if (!m.from || !m.id) continue;
        const msg = {
          phone: String(m.from), name: names[m.from] || "", wa_message_id: String(m.id), type: String(m.type || "text"),
          body: messageBody(m), ts: m.timestamp ? new Date(Number(m.timestamp) * 1000).toISOString() : new Date().toISOString(),
        };
        const mo = m[msg.type];
        if (MIDIA.includes(msg.type) && mo && mo.id) {
          msg.media = { id: String(mo.id), mime: String(mo.mime_type || ""), filename: msg.type === "document" ? String(mo.filename || "") : "" };
        }
        /* chegou por anúncio (Click-to-WhatsApp): a Meta manda o id do anúncio e o código do clique (ctwa_clid) */
        const r = m.referral;
        if (r && (r.ctwa_clid || r.source_id)) {
          msg.referral = {
            source_id: r.source_id ? String(r.source_id) : "", ctwa_clid: r.ctwa_clid ? String(r.ctwa_clid) : "",
            source_type: r.source_type ? String(r.source_type) : "", source_url: r.source_url ? String(r.source_url) : "",
            headline: r.headline ? String(r.headline) : "",
          };
        }
        messages.push(msg);
      }
      for (const s of v.statuses || []) if (s.id && s.status) statuses.push({ id: String(s.id), status: String(s.status), erro: statusError(s) });
    }
  }
  return { messages, statuses };
}

/* confere o cabeçalho X-Hub-Signature-256 (HMAC-SHA256 do corpo bruto com o segredo do app da Meta) */
export async function validSignature(rawBody, header, appSecret) {
  const m = /^sha256=([0-9a-f]{64})$/i.exec(String(header || ""));
  if (!m || !appSecret) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody)));
  const given = new Uint8Array(m[1].match(/.{2}/g).map(h => parseInt(h, 16)));
  let diff = 0;
  for (let i = 0; i < sig.length; i++) diff |= sig[i] ^ given[i]; /* comparação sem atalho */
  return diff === 0;
}
