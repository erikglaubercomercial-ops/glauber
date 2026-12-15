/* Testes do leitor do webhook (parse.js): mídia recebida e caminho no Storage. Rodar: node testes/whatsapp-parse.test.mjs */
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const aqui = path.dirname(fileURLToPath(import.meta.url));
const { parseWebhook, mediaPath } = await import(pathToFileURL(path.join(aqui, "..", "supabase", "functions", "whatsapp-webhook", "parse.js")).href);

const corpo = (msgs) => ({ entry: [{ changes: [{ value: { metadata: { phone_number_id: "1" }, contacts: [{ wa_id: "5599900000001", profile: { name: "Cliente Teste" } }], messages: msgs } }] }] });

test("imagem recebida: guarda id e tipo do arquivo, legenda no texto", () => {
  const { messages } = parseWebhook(corpo([{ from: "5599900000001", id: "wamid.A", type: "image", timestamp: "1700000000", image: { id: "MID1", mime_type: "image/jpeg", caption: "meu passaporte" } }]));
  assert.equal(messages.length, 1);
  assert.deepEqual(messages[0].media, { id: "MID1", mime: "image/jpeg", filename: "" });
  assert.equal(messages[0].body, "[imagem] meu passaporte");
});

test("documento recebido guarda o nome; texto simples não tem media", () => {
  const { messages } = parseWebhook(corpo([
    { from: "5599900000001", id: "wamid.B", type: "document", timestamp: "1700000000", document: { id: "MID2", mime_type: "application/pdf", filename: "Passaporte João.pdf" } },
    { from: "5599900000001", id: "wamid.C", type: "text", timestamp: "1700000001", text: { body: "oi" } }
  ]));
  assert.equal(messages[0].media.filename, "Passaporte João.pdf");
  assert.equal(messages[1].media, undefined);
});

test("áudio, vídeo e figurinha também trazem media; localização não", () => {
  const { messages } = parseWebhook(corpo([
    { from: "5599900000001", id: "wamid.D", type: "audio", audio: { id: "A1", mime_type: "audio/ogg; codecs=opus", voice: true } },
    { from: "5599900000001", id: "wamid.E", type: "video", video: { id: "V1", mime_type: "video/mp4" } },
    { from: "5599900000001", id: "wamid.F", type: "sticker", sticker: { id: "S1", mime_type: "image/webp" } },
    { from: "5599900000001", id: "wamid.G", type: "location", location: { latitude: 1, longitude: 2 } }
  ]));
  assert.deepEqual(messages.map(m => !!m.media), [true, true, true, false]);
});

test("caminho no Storage: pasta da conversa, /in/, nome limpo (sem acento nem barra) e extensão pelo tipo", () => {
  const conv = "11111111-2222-4333-8444-555555555555";
  assert.equal(mediaPath(conv, "wamid.HBgM+55/x", "Passaporte João ../x.pdf", "application/pdf", "document"), `${conv}/in/wamidHBgM55x-Passaporte-Joao-.-x.pdf`);
  assert.equal(mediaPath(conv, "w1", "", "image/jpeg; charset=x", "image"), `${conv}/in/w1-image.jpg`);
  assert.equal(mediaPath(conv, "w1", "", "application/x-qualquer", "document"), `${conv}/in/w1-document.bin`);
  assert.ok(!mediaPath(conv, "w1", "../../etc/passwd", "text/plain", "document").includes(".."));
});

test("atualização de entrega que falhou traz o motivo da Meta; entrega normal vem sem motivo", async () => {
  const { statusError } = await import(pathToFileURL(path.join(aqui, "..", "supabase", "functions", "whatsapp-webhook", "parse.js")).href);
  const v = (statuses) => ({ entry: [{ changes: [{ value: { metadata: { phone_number_id: "1" }, statuses } }] }] });
  const { statuses } = parseWebhook(v([
    { id: "wamid.F", status: "failed", errors: [{ code: 131053, title: "Media upload error", error_data: { details: "Unsupported audio codec" } }] },
    { id: "wamid.D", status: "delivered" },
  ]));
  assert.deepEqual(statuses.map((s) => [s.id, s.status, s.erro]), [["wamid.F", "failed", "131053 Media upload error - Unsupported audio codec"], ["wamid.D", "delivered", ""]]);
  assert.equal(statusError({ errors: [{ code: 131026, message: "Undeliverable" }] }), "131026 Undeliverable");
  assert.equal(statusError({ errors: [{ code: 1, title: "x".repeat(300) }] }).length, 120);
  assert.equal(statusError({}), "");
});
