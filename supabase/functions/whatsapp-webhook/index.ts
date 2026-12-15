/* whatsapp-webhook — recebe as mensagens do número da empresa (API oficial do WhatsApp / Meta) e grava no CRM (wa_ingest_message).
   • GET  = verificação do webhook pela Meta (hub.verify_token).
   • POST = mensagens e status; só aceita se a assinatura X-Hub-Signature-256 bater com o segredo do app.
   Segredos (Supabase › Edge Functions › Secrets): WHATSAPP_VERIFY_TOKEN, WHATSAPP_APP_SECRET, WHATSAPP_PHONE_NUMBER_ID (opcional).
   Sem eles a função responde 503 e não grava nada. Nunca devolve dados do CRM. */
import { createClient } from "@supabase/supabase-js";
import { parseWebhook, validSignature, mediaPath, MAX_MIDIA_BYTES } from "./parse.js";

const text = (body: string, status = 200) => new Response(body, { status, headers: { "Content-Type": "text/plain" } });

/* baixa o arquivo recebido da Meta (token do usuário do sistema) e guarda no Storage privado; falhar aqui NÃO derruba o webhook */
async function baixarMidia(admin: any, m: any, conversationId: string) {
  const token = Deno.env.get("WHATSAPP_ACCESS_TOKEN") || "";
  if (!token || !m.media) return;
  const versao = Deno.env.get("WHATSAPP_API_VERSION") || "v23.0";
  const cab = { Authorization: "Bearer " + token };
  const meta = await fetch(`https://graph.facebook.com/${versao}/${encodeURIComponent(m.media.id)}`, { headers: cab });
  if (!meta.ok) throw new Error("meta_midia_" + meta.status);
  const info = await meta.json();
  if (!info || typeof info.url !== "string" || !info.url.startsWith("https://")) throw new Error("meta_midia_sem_url");
  if (Number(info.file_size) > MAX_MIDIA_BYTES) return;
  const arq = await fetch(info.url, { headers: cab });
  if (!arq.ok) throw new Error("meta_arquivo_" + arq.status);
  const bytes = new Uint8Array(await arq.arrayBuffer());
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_MIDIA_BYTES) return;
  const mime = String(info.mime_type || m.media.mime || "application/octet-stream").split(";")[0].trim().toLowerCase();
  const caminho = mediaPath(conversationId, m.wa_message_id, m.media.filename, mime, m.type);
  const up = await admin.storage.from("wa-media").upload(caminho, bytes, { contentType: mime, upsert: false });
  if (up.error) throw new Error("storage_" + up.error.message);
  const nome = caminho.split("/").pop()!.replace(/^[^-]*-/, "");
  await admin.rpc("wa_attach_media", { p_wa_message_id: m.wa_message_id, p_path: caminho, p_mime: mime, p_name: m.media.filename || nome, p_size: bytes.byteLength });
}

Deno.serve(async (req) => {
  const verifyToken = Deno.env.get("WHATSAPP_VERIFY_TOKEN") || "";
  const appSecret = Deno.env.get("WHATSAPP_APP_SECRET") || "";
  if (!verifyToken || !appSecret) return text("nao_configurado", 503);

  if (req.method === "GET") {
    const q = new URL(req.url).searchParams;
    if (q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === verifyToken && q.get("hub.challenge")) return text(q.get("hub.challenge")!);
    return text("proibido", 403);
  }
  if (req.method !== "POST") return text("metodo_nao_permitido", 405);

  const raw = await req.text();
  if (!(await validSignature(raw, req.headers.get("x-hub-signature-256"), appSecret))) return text("assinatura_invalida", 401);

  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { return text("json_invalido", 400); }
  const { messages, statuses } = parseWebhook(payload, Deno.env.get("WHATSAPP_PHONE_NUMBER_ID") || "");

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  for (const m of messages) {
    const { data, error } = await admin.rpc("wa_ingest_message", { p: m });
    if (error) { console.error("wa_ingest_message", error.message); return text("erro", 500); } /* 500 = a Meta tenta de novo; a gravação é idempotente */
    if (m.media && data && data.conversation_id && !data.duplicate) {
      try { await baixarMidia(admin, m, data.conversation_id); } catch (e) { console.error("baixarMidia", (e as Error).message); }
    }
  }
  for (const s of statuses) await admin.rpc("wa_ingest_status", { p_wa_message_id: s.id, p_status: s.status, p_erro: s.erro || null }); /* p_erro: por que a Meta recusou o envio (só quando falhou) */
  return text("ok");
});
