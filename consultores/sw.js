/* Service worker do app dos consultores.
   Guarda só a "casca" do app (HTML, CSS, JS e ícones) para abrir rápido e para mostrar a tela de "sem conexão" quando a internet cai.
   NUNCA guarda conversas, leads ou qualquer dado do banco: pedidos ao Supabase e a outros domínios nem passam por aqui
   (só respondemos a pedidos do mesmo endereço do CRM, e só de uma lista fixa de arquivos).
   Estratégia: internet primeiro; se não houver internet (ou ela estiver muito lenta), usa a cópia guardada. */
"use strict";

const CACHE = "consultores-shell-v1";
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
