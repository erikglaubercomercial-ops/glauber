/* Service worker do app dos consultores.
   Guarda só a "casca" do app (HTML, CSS, JS e ícones) para abrir rápido e para mostrar a tela de "sem conexão" quando a internet cai.
   NUNCA guarda conversas, leads ou qualquer dado do banco: pedidos ao Supabase e a outros domínios nem passam por aqui
   (só respondemos a pedidos do mesmo endereço do CRM, e só de uma lista fixa de arquivos).
   Estratégia: internet primeiro; se não houver internet (ou ela estiver muito lenta), usa a cópia guardada. */
"use strict";

const CACHE = "consultores-shell-v20";
const SLOW_MS = 5000;

function isShellPath(path) {
  return path.indexOf("/consultores/") === 0 || path === "/config.js" || path === "/auth.js";
}

self.addEventListener("install", function (event) {
  event.waitUntil((async function () {
    try {
      const cache = await caches.open(CACHE);
      const res = await fetch("/consultores/", { cache: "reload" });
      if (!res.ok) return;
      await cache.put("/consultores/", res.clone());
      const html = await res.text();
      /* guarda tudo o que a página principal carrega (CSS, JS, ícones, manifesto), com o mesmo ?v= que ela pede */
      const urls = [];
      html.replace(/(?:src|href)="(\/[^"#]+)"/g, function (_, u) {
        const path = u.split("?")[0];
        if (isShellPath(path) && path !== "/consultores/" && path !== "/consultores/sw.js" && urls.indexOf(u) < 0) urls.push(u);
        return _;
      });
      await Promise.all(urls.map(function (u) { return cache.add(new Request(u, { cache: "reload" })).catch(function () { /* o próximo acesso guarda */ }); }));
    } catch (e) { /* sem internet agora: a próxima visita guarda a casca */ }
    self.skipWaiting();
  })());
});

self.addEventListener("activate", function (event) {
  event.waitUntil((async function () {
    const names = await caches.keys();
    await Promise.all(names.filter(function (n) { return n.indexOf("consultores-") === 0 && n !== CACHE; }).map(function (n) { return caches.delete(n); }));
    await self.clients.claim();
  })());
});

function withTimeout(promise, ms) {
  return new Promise(function (resolve, reject) {
    const t = setTimeout(function () { reject(new Error("lento")); }, ms);
    promise.then(function (v) { clearTimeout(t); resolve(v); }, function (e) { clearTimeout(t); reject(e); });
  });
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  try {
    const res = await (cached ? withTimeout(fetch(request), SLOW_MS) : fetch(request));
    if (res.ok && res.type === "basic") cache.put(request, res.clone()).catch(function () { /* cota cheia: segue sem guardar */ });
    return res;
  } catch (err) {
    if (cached) return cached;
    if (request.mode === "navigate") { const page = await cache.match("/consultores/"); if (page) return page; }
    throw err;
  }
}

self.addEventListener("fetch", function (event) {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === "/consultores/sw.js" || !isShellPath(url.pathname)) return;
  event.respondWith(networkFirst(request));
});

/* ---------------- avisos (Web Push) ----------------
   O texto chega criptografado de fim a fim (só este aparelho decifra). Mostramos SEMPRE uma notificação: iOS e Chrome cancelam
   o aviso do aparelho que recebe push sem mostrar nada. Nada é guardado aqui; o clique só leva ao destino. */
self.addEventListener("push", function (event) {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (e) { d = { body: event.data ? event.data.text() : "" }; }
  const url = typeof d.url === "string" && d.url.indexOf("/consultores/") === 0 ? d.url : "/consultores/";
  event.waitUntil(self.registration.showNotification(String(d.title || "Peregrinos").slice(0, 80), {
    body: String(d.body || "").slice(0, 140),
    tag: d.tag ? String(d.tag).slice(0, 60) : undefined,
    renotify: !!d.tag,
    icon: "/consultores/icons/icon-192.png?v=2",
    badge: "/consultores/icons/favicon-32.png?v=2",
    data: { url: url, kind: d.kind || "" }
  }));
});

self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/consultores/";
  event.waitUntil((async function () {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const mine = wins.filter(function (w) { return w.url.indexOf("/consultores/") >= 0; });
    if (mine.length) {
      const w = mine.find(function (x) { return x.focused; }) || mine[0];
      try { await w.focus(); } catch (e) { /* o navegador pode recusar */ }
      w.postMessage({ type: "open", url: url });
      return;
    }
    await self.clients.openWindow(url);
  })());
});

/* o navegador trocou a assinatura (chave expirou): o app registra de novo ao abrir */
self.addEventListener("pushsubscriptionchange", function (event) {
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (wins) {
    wins.forEach(function (w) { w.postMessage({ type: "resubscribe" }); });
  }));
});
