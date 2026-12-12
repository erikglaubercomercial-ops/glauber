/* Testes do service worker (avisos). Rodar:  node testes/consultores-sw.test.mjs
   Carrega consultores/sw.js num "self" de mentira. Sem rede, sem navegador. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const codigo = fs.readFileSync(path.join(aqui, "..", "consultores", "sw.js"), "utf8");

function carregar(janelas = []) {
  const ouvintes = {}, mostradas = [], abertas = [], mensagens = [], focos = [];
  const self_ = {
    location: { origin: "https://crm.exemplo.test" },
    addEventListener: (nome, fn) => { ouvintes[nome] = fn; },
    registration: { showNotification: async (titulo, op) => { mostradas.push({ titulo, op }); } },
    clients: {
      matchAll: async () => janelas.map((w) => ({ url: w.url, focused: !!w.focused, focus: async () => { focos.push(w.url); }, postMessage: (m) => mensagens.push({ para: w.url, m }) })),
      openWindow: async (u) => { abertas.push(u); }, claim: async () => {}
    },
    skipWaiting() {}
  };
  vm.runInNewContext(codigo, { self: self_, caches: { open: async () => ({}), keys: async () => [], delete: async () => {} }, fetch: async () => ({}), URL, Request, setTimeout, clearTimeout, console });
  const disparar = async (nome, ev) => { let p; ev.waitUntil = (x) => { p = x; }; ouvintes[nome](ev); if (p) await p; };
  return { disparar, mostradas, abertas, mensagens, focos, ouvintes };
}
const dado = (obj) => ({ data: { json: () => obj, text: () => JSON.stringify(obj) } });

test("push: mostra SEMPRE a notificação (iOS/Chrome exigem), com título, texto, tag e destino", async () => {
  const sw = carregar();
  await sw.disparar("push", dado({ title: "Ana Paula", body: "Oi! Quero saber da Irlanda", tag: "conv-1", url: "/consultores/?open=conv:abc", kind: "resposta" }));
  assert.equal(sw.mostradas.length, 1);
  const n = sw.mostradas[0];
  assert.equal(n.titulo, "Ana Paula"); assert.equal(n.op.body, "Oi! Quero saber da Irlanda"); assert.equal(n.op.tag, "conv-1"); assert.equal(n.op.renotify, true);
  assert.equal(n.op.data.url, "/consultores/?open=conv:abc"); assert.match(n.op.icon, /icon-192\.png\?v=2$/);
});
test("push: dado ruim não quebra (mostra aviso genérico) e destino fora do app é trocado pelo início do app", async () => {
  const sw = carregar();
  await sw.disparar("push", { data: { json: () => { throw new Error("x"); }, text: () => "texto solto" } });
  await sw.disparar("push", dado({ title: "T".repeat(300), body: "B".repeat(500), url: "https://malicioso.example/roubar" }));
  await sw.disparar("push", { data: null });
  assert.equal(sw.mostradas.length, 3);
  assert.equal(sw.mostradas[0].titulo, "Peregrinos"); assert.equal(sw.mostradas[0].op.body, "texto solto");
  assert.equal(sw.mostradas[1].titulo.length, 80); assert.equal(sw.mostradas[1].op.body.length, 140); assert.equal(sw.mostradas[1].op.data.url, "/consultores/");
  assert.equal(sw.mostradas[2].titulo, "Peregrinos");
});
test("clique: com o app aberto, foca a janela e manda o destino; fechado, abre uma janela nova no destino", async () => {
  const url = "/consultores/?open=hoje";
  const aberto = carregar([{ url: "https://crm.exemplo.test/outra" }, { url: "https://crm.exemplo.test/consultores/", focused: false }]);
  let fechou = false;
  await aberto.disparar("notificationclick", { notification: { close: () => { fechou = true; }, data: { url } } });
  assert.ok(fechou); assert.equal(JSON.stringify(aberto.focos), JSON.stringify(["https://crm.exemplo.test/consultores/"])); assert.equal(JSON.stringify(aberto.mensagens), JSON.stringify([{ para: "https://crm.exemplo.test/consultores/", m: { type: "open", url } }])); assert.equal(aberto.abertas.length, 0);
  const fechado = carregar([]);
  await fechado.disparar("notificationclick", { notification: { close() {}, data: { url } } });
  assert.equal(JSON.stringify(fechado.abertas), JSON.stringify([url]));
  const semDados = carregar([]);
  await semDados.disparar("notificationclick", { notification: { close() {}, data: null } });
  assert.equal(JSON.stringify(semDados.abertas), JSON.stringify(["/consultores/"]));
});
test("troca de assinatura: avisa o app para registrar de novo", async () => {
  const sw = carregar([{ url: "https://crm.exemplo.test/consultores/" }]);
  await sw.disparar("pushsubscriptionchange", {});
  assert.equal(JSON.stringify(sw.mensagens.map((x) => x.m)), JSON.stringify([{ type: "resubscribe" }]));
});
