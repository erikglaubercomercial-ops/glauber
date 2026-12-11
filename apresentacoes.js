/* ============================================================
   APRESENTAÇÕES (menu MKT › Apresentações)
   Biblioteca de apresentações em PDF, para reuniões internas e como material de apoio nas reuniões com leads.
   • Cada apresentação = 1 PDF + 1 capa (JPG gerada aqui, na hora do envio) no bucket privado "apresentacoes"
     (pasta = id da apresentação). Tabela public.presentations (migração 166).
   • VER, APRESENTAR e BAIXAR: ADM, Gerente, MKT, Consultor e Sócio. Categoria "Gestão e financeiro": ADM, Gerente, Sócio, Financeiro
     e quem criou (o Financeiro só enxerga essa categoria; migração 168).
     CRIAR e EDITAR: ADM, Gerente e MKT. EXCLUIR: ADM ou quem criou. O banco confere tudo isso;
     a tela só espelha as regras para não mostrar botão que não funciona.
   • O apresentador (tela cheia) usa o PDF.js, carregado do jsDelivr só quando alguém abre uma apresentação
     ou envia um PDF. Teclas: setas, Espaço, PageUp/PageDown, Home/End, G (todos os slides), F (tela cheia), Esc (sai).
   Depende de script.js e auth.js: session, supabase, escapeHtml, agendaToast, isSocioSession.
   ============================================================ */

const APR_BUCKET = "apresentacoes";
const APR_MAX_BYTES = 50 * 1024 * 1024;
const APR_PDFJS_VERSION = "3.11.174";
const APR_PDFJS_BASE = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${APR_PDFJS_VERSION}`;
const APR_PDFJS_SRI = "sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e";
const APR_PDF_OPTS = { cMapUrl: `${APR_PDFJS_BASE}/cmaps/`, cMapPacked: true, standardFontDataUrl: `${APR_PDFJS_BASE}/standard_fonts/` };
const APR_CATS = {
  leads: { label: "Para leads", badge: "badge-cold", hint: "Material de apoio para reuniões com leads" },
  interna: { label: "Reunião interna", badge: "badge-neutral", hint: "Reuniões do time" },
  gestao: { label: "Gestão e financeiro", badge: "badge-warn", hint: "Só ADM, Gerente, Sócios e Financeiro veem (números da empresa, balanço...)" },
};

const apr = {
  list: [], loaded: false, filter: "all", q: "", covers: new Map(), coversAt: 0,
  editing: null, picked: null, saving: false,
  /* apresentador */
  deck: null, opener: null, pdf: null, page: 1, total: 0, renderedPage: 0, seq: 0, cache: new Map(), openToken: 0, idleTimer: null, thumbs: null, io: null, hintTimer: null, renderTask: null,
};
const $apr = id => document.getElementById(id);
const aprEsc = s => (typeof escapeHtml === "function" ? escapeHtml(s == null ? "" : String(s)) : String(s == null ? "" : s));
const aprToast = m => (typeof agendaToast === "function" ? agendaToast(m) : null);
const aprSize = n => (n >= 1048576 ? `${(n / 1048576).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const aprSafeName = n => String(n || "apresentacao.pdf").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9._-]+/g, "_").slice(-100);
const aprNorm = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const aprDate = iso => (iso ? new Date(iso).toLocaleDateString("pt-BR") : "");

/* ---- quem pode o quê (espelha as regras do banco) ---- */
const aprRole = () => (typeof session !== "undefined" && session ? session.role : "");
const aprCanManage = () => ["ADM", "Gerente", "MKT"].includes(aprRole());
const aprIsSocio = () => typeof isSocioSession === "function" && isSocioSession();
const aprCanSeeGestao = () => ["ADM", "Gerente", "Financeiro"].includes(aprRole()) || aprIsSocio();
/* "Para leads" e "Reunião interna": o Financeiro não vê (só a categoria de gestão) */
const aprCanSeeOthers = () => ["ADM", "Gerente", "MKT", "Consultor"].includes(aprRole()) || aprIsSocio();
const aprCanDelete = p => aprCanManage() && (aprRole() === "ADM" || (!!session && p.created_by === session.id));
/* o banco já só devolve o que a pessoa pode ver; este filtro repete a regra para o "Ver como" do ADM (que lê como ADM) e esconde
   o que ninguém além de quem gerencia consegue usar: envio que não terminou (sem arquivo) */
const aprVisible = p => (!!p.file_path || aprCanManage())
  && (p.categoria === "gestao" ? (aprCanSeeGestao() || (!!session && p.created_by === session.id)) : aprCanSeeOthers());

/* ---------- PDF.js (carregado só quando precisa) ---------- */
let aprPdfJsPromise = null;
function aprLoadPdfJs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  if (aprPdfJsPromise) return aprPdfJsPromise;
  aprPdfJsPromise = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = `${APR_PDFJS_BASE}/build/pdf.min.js`;
    s.integrity = APR_PDFJS_SRI;
    s.crossOrigin = "anonymous";
    s.onload = () => {
      try { window.pdfjsLib.GlobalWorkerOptions.workerSrc = `${APR_PDFJS_BASE}/build/pdf.worker.min.js`; resolve(window.pdfjsLib); }
      catch (e) { aprPdfJsPromise = null; reject(e); }
    };
    s.onerror = () => { aprPdfJsPromise = null; s.remove(); reject(new Error("pdfjs-indisponivel")); };
    document.head.appendChild(s);
  });
  return aprPdfJsPromise;
}
const aprPdfError = e => {
  const n = e && e.name;
  if (n === "PasswordException") return "Este PDF tem senha. Exporte de novo sem senha e tente outra vez.";
  if (n === "InvalidPDFException" || n === "FormatError" || n === "MissingPDFException") return "Não consegui ler este arquivo como PDF. Exporte de novo (Arquivo › Baixar › PDF) e tente outra vez.";
  if (e && e.message === "pdfjs-indisponivel") return "Não consegui carregar o leitor de PDF (precisa de internet). Confira a conexão e tente de novo.";
  return "Não consegui abrir este PDF. Tente exportar de novo.";
};

/* ---------- dados ---------- */
async function aprLoad() {
  const { data, error } = await supabase.from("presentations").select("*").order("updated_at", { ascending: false });
  if (error) { console.error("Erro ao carregar apresentações:", error); return false; }
  apr.list = data || []; apr.loaded = true;
  return true;
}
async function aprLoadCovers() {
  const paths = apr.list.filter(p => p.cover_path && !apr.covers.has(p.cover_path)).map(p => p.cover_path);
  if (!paths.length) return;
  const { data, error } = await supabase.storage.from(APR_BUCKET).createSignedUrls(paths, 3600);
  if (error || !data) { console.error("Erro ao carregar capas:", error); return; }
  data.forEach(d => { if (d && d.signedUrl && !d.error) apr.covers.set(d.path, d.signedUrl); });
  apr.coversAt = Date.now();
}

/* ---------- tela da biblioteca ---------- */
function aprEnsureShell() {
  const root = $apr("apr-root");
  if (!root || root.dataset.ready) return;
  root.dataset.ready = "1";
  root.innerHTML = `
    <div class="panel">
      <div class="panel-header"><h2>Apresentações</h2><div class="apr-head-actions"><button type="button" class="btn btn-primary btn-sm" id="apr-new" hidden>+ Nova apresentação</button></div></div>
      <p class="q-card-sub">Apresentações em PDF para as reuniões do time e como material de apoio nas reuniões com leads. Clique na capa (ou em Apresentar) para abrir em tela cheia.</p>
      <div class="apr-tools">
        <div class="apr-chips" id="apr-chips"></div>
        <input type="search" id="apr-search" class="apr-search" placeholder="Buscar apresentação..." autocomplete="off">
      </div>
      <div id="apr-grid" class="apr-grid"></div>
      <p id="apr-empty" class="empty-hint" hidden></p>
    </div>`;
  root.addEventListener("click", e => {
    const t = e.target;
    const chip = t.closest("[data-apr-chip]"); if (chip) { apr.filter = chip.dataset.aprChip; aprRenderList(); return; }
    if (t.closest("#apr-new, #apr-empty-new")) { aprOpenModal(null); return; }
    const play = t.closest("[data-apr-play]"); if (play) { aprPlay(play.dataset.aprPlay); return; }
    const dl = t.closest("[data-apr-dl]"); if (dl) { const p = apr.list.find(x => x.id === dl.dataset.aprDl); if (p) aprDownload(p); return; }
    const ed = t.closest("[data-apr-edit]"); if (ed) { aprOpenModal(ed.dataset.aprEdit); return; }
  });
  $apr("apr-search").addEventListener("input", e => { apr.q = e.target.value; aprRenderList(); });
}

async function renderApresentacoes() {
  aprEnsureShell();
  const grid = $apr("apr-grid");
  if (!grid) return;
  $apr("apr-new").hidden = !aprCanManage();
  if (!apr.loaded) grid.innerHTML = `<p class="apr-note apr-loading-note">Carregando apresentações...</p>`;
  const ok = await aprLoad();
  if (!ok && !apr.loaded) { grid.innerHTML = `<p class="apr-note apr-loading-note">Não consegui carregar as apresentações. Recarregue a página e tente de novo.</p>`; return; }
  if (Date.now() - apr.coversAt > 50 * 60 * 1000) apr.covers.clear();
  await aprLoadCovers();
  aprRenderList();
}

function aprCard(p) {
  const cat = APR_CATS[p.categoria] || APR_CATS.leads;
  const cover = p.cover_path && apr.covers.get(p.cover_path);
  const ready = !!p.file_path;
  const who = p.updated_by_name ? `${aprEsc(p.updated_by_name)} · ` : "";
  return `
    <article class="apr-card" data-apr-id="${aprEsc(p.id)}">
      <button type="button" class="apr-cover" ${ready ? `data-apr-play="${aprEsc(p.id)}"` : "disabled"} aria-label="Apresentar: ${aprEsc(p.titulo)}">
        ${cover ? `<img src="${aprEsc(cover)}" alt="" loading="lazy" decoding="async">` : `<span class="apr-cover-ph"><svg viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h20"/><path d="M21 3v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V3"/><path d="m7 21 5-5 5 5"/></svg></span>`}
        ${ready ? `<span class="apr-play" aria-hidden="true">▶</span>` : ""}
        ${p.page_count > 0 ? `<span class="apr-pages">${p.page_count} ${p.page_count === 1 ? "slide" : "slides"}</span>` : ""}
      </button>
      <div class="apr-body">
        <div class="apr-title">${aprEsc(p.titulo)}</div>
        ${p.descricao ? `<div class="apr-desc">${aprEsc(p.descricao)}</div>` : ""}
        <div class="apr-meta"><span class="badge ${cat.badge}">${p.categoria === "gestao" ? "🔒 " : ""}${cat.label}</span>${ready ? "" : ` <span class="badge badge-danger">Envio incompleto</span>`}<small>${who}${aprDate(p.updated_at)}</small></div>
      </div>
      <div class="apr-actions">
        ${ready ? `<button type="button" class="btn btn-primary btn-sm" data-apr-play="${aprEsc(p.id)}">▶ Apresentar</button><button type="button" class="btn btn-ghost btn-sm" data-apr-dl="${aprEsc(p.id)}" title="Baixar o PDF">⬇ PDF</button>` : ""}
        ${aprCanManage() ? `<button type="button" class="btn btn-ghost btn-sm" data-apr-edit="${aprEsc(p.id)}">${ready ? "Editar" : "Concluir ou excluir"}</button>` : ""}
      </div>
    </article>`;
}

function aprRenderList() {
  const grid = $apr("apr-grid"), empty = $apr("apr-empty"), chips = $apr("apr-chips");
  if (!grid) return;
  const mine = apr.list.filter(aprVisible);
  const showGestao = aprCanSeeGestao() || mine.some(p => p.categoria === "gestao");
  const cats = ["all", ...(aprCanSeeOthers() ? ["leads", "interna"] : []), ...(showGestao ? ["gestao"] : [])];
  if (!cats.includes(apr.filter)) apr.filter = "all";
  chips.style.display = cats.length <= 2 ? "none" : "";   /* só uma categoria disponível (ex.: Financeiro): sem filtro para escolher */
  const count = c => mine.filter(p => c === "all" || p.categoria === c).length;
  chips.innerHTML = cats.map(c => `<button type="button" class="subtab${apr.filter === c ? " active" : ""}" data-apr-chip="${c}">${c === "all" ? "Todas" : APR_CATS[c].label} <small>${count(c)}</small></button>`).join("");
  const q = aprNorm(apr.q.trim());
  const list = mine.filter(p => (apr.filter === "all" || p.categoria === apr.filter) && (!q || aprNorm(`${p.titulo} ${p.descricao}`).includes(q)));
  grid.innerHTML = list.map(aprCard).join("");
  empty.hidden = list.length > 0;
  if (!list.length) {
    empty.innerHTML = mine.length
      ? "Nenhuma apresentação encontrada com esse filtro."
      : (aprCanManage() ? `Nenhuma apresentação ainda. <button type="button" class="btn btn-primary btn-sm" id="apr-empty-new">Enviar a primeira (PDF)</button>`
        : "Nenhuma apresentação disponível ainda. O time de marketing publica as apresentações por aqui.");
  }
}

async function aprDownload(p) {
  const { data, error } = await supabase.storage.from(APR_BUCKET).createSignedUrl(p.file_path, 300, { download: p.file_name || true });
  if (error || !data) { console.error("Erro ao gerar download:", error); aprToast("Não consegui gerar o download."); return; }
  const a = document.createElement("a");
  a.href = data.signedUrl; a.download = p.file_name || "apresentacao.pdf"; a.rel = "noopener";
  document.body.appendChild(a); a.click(); a.remove();
}

/* ============================================================
   APRESENTADOR (tela cheia)
   ============================================================ */
function aprEnsureStage() {
  if ($apr("apr-stage")) return;
  const wrap = document.createElement("div");
  wrap.innerHTML = `
  <div class="apr-stage" id="apr-stage" hidden role="dialog" aria-modal="true" aria-label="Apresentação">
    <div class="apr-canvas-wrap" id="apr-canvas-wrap"><canvas id="apr-canvas"></canvas></div>
    <div class="apr-status" id="apr-status" hidden></div>
    <div class="apr-topbar"><span class="apr-stage-title" id="apr-stage-title"></span><button type="button" class="apr-btn" id="apr-close" title="Sair (Esc)" aria-label="Sair da apresentação">✕</button></div>
    <button type="button" class="apr-nav apr-prev" id="apr-prev" title="Slide anterior (←)" aria-label="Slide anterior">‹</button>
    <button type="button" class="apr-nav apr-next" id="apr-next" title="Próximo slide (→)" aria-label="Próximo slide">›</button>
    <div class="apr-bar" id="apr-bar">
      <button type="button" class="apr-btn" id="apr-bar-prev" title="Anterior" aria-label="Anterior">◀</button>
      <span class="apr-counter-wrap"><button type="button" class="apr-counter" id="apr-counter" title="Ir para o slide...">1 / 1</button><input type="number" id="apr-jump" min="1" hidden aria-label="Ir para o slide"></span>
      <button type="button" class="apr-btn" id="apr-bar-next" title="Próximo" aria-label="Próximo">▶</button>
      <span class="apr-sep"></span>
      <button type="button" class="apr-btn" id="apr-grid-btn" title="Ver todos os slides (G)" aria-label="Ver todos os slides">▦</button>
      <button type="button" class="apr-btn" id="apr-full-btn" title="Tela cheia (F)" aria-label="Tela cheia">⛶</button>
      <button type="button" class="apr-btn" id="apr-dl-btn" title="Baixar o PDF" aria-label="Baixar o PDF">⬇</button>
    </div>
    <div class="apr-hint" id="apr-hint">← → para passar os slides · G mostra todos · F tela cheia · Esc sai</div>
    <div class="apr-progress"><i id="apr-progress-i"></i></div>
    <div class="apr-grid-panel" id="apr-grid-panel" hidden></div>
  </div>`;
  document.body.appendChild(wrap.firstElementChild);
  const stage = $apr("apr-stage");
  stage.tabIndex = -1;
  $apr("apr-close").addEventListener("click", aprClose);
  $apr("apr-prev").addEventListener("click", e => { e.stopPropagation(); aprGo(apr.page - 1); });
  $apr("apr-next").addEventListener("click", e => { e.stopPropagation(); aprGo(apr.page + 1); });
  $apr("apr-bar-prev").addEventListener("click", () => aprGo(apr.page - 1));
  $apr("apr-bar-next").addEventListener("click", () => aprGo(apr.page + 1));
  $apr("apr-grid-btn").addEventListener("click", () => aprToggleGrid());
  $apr("apr-full-btn").addEventListener("click", () => aprToggleFullscreen());
  $apr("apr-dl-btn").addEventListener("click", () => { if (apr.deck) aprDownload(apr.deck); });
  $apr("apr-grid-panel").addEventListener("click", e => {
    const b = e.target.closest(".apr-th");
    if (b) { aprToggleGrid(false); aprGo(Number(b.dataset.n)); return; }
    if (e.target === e.currentTarget) aprToggleGrid(false);
  });
  /* depois de clicar num botão com o mouse, o foco sai dele: assim Espaço/Enter sempre significam "próximo slide" */
  stage.addEventListener("click", e => { const b = e.target.closest("button"); if (b && e.detail > 0) b.blur(); });
  if (!document.documentElement.requestFullscreen) $apr("apr-full-btn").hidden = true;
  const jump = $apr("apr-jump"), counter = $apr("apr-counter");
  counter.addEventListener("click", () => { counter.hidden = true; jump.hidden = false; jump.max = apr.total; jump.value = apr.page; jump.focus(); jump.select(); });
  const endJump = go => { const n = parseInt(jump.value, 10); jump.hidden = true; counter.hidden = false; if (go && n >= 1) aprGo(n); };
  jump.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); endJump(true); } else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); endJump(false); } else e.stopPropagation(); });
  jump.addEventListener("blur", () => endJump(false));
  /* clique no slide: terço esquerdo volta, o resto avança (como no PowerPoint) */
  $apr("apr-canvas-wrap").addEventListener("click", e => {
    if (!$apr("apr-grid-panel").hidden) return;
    const r = e.currentTarget.getBoundingClientRect();
    aprGo(e.clientX - r.left < r.width / 3 ? apr.page - 1 : apr.page + 1);
  });
  /* deslizar o dedo (celular/tablet) */
  let tx = 0, ty = 0;
  stage.addEventListener("touchstart", e => { if (e.touches.length === 1) { tx = e.touches[0].clientX; ty = e.touches[0].clientY; } aprPoke(); }, { passive: true });
  stage.addEventListener("touchend", e => {
    if (!$apr("apr-grid-panel").hidden || !e.changedTouches.length) return;
    const dx = e.changedTouches[0].clientX - tx, dy = e.changedTouches[0].clientY - ty;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) { aprGo(apr.page + (dx < 0 ? 1 : -1)); if (e.cancelable) e.preventDefault(); }
  });
  stage.addEventListener("mousemove", aprPoke);
  window.addEventListener("resize", () => { if (!stage.hidden) { clearTimeout(aprEnsureStage.rt); aprEnsureStage.rt = setTimeout(() => { apr.cache.clear(); aprRenderMain(); }, 140); } });
  document.addEventListener("fullscreenchange", () => {
    if (stage.hidden) return;
    $apr("apr-full-btn").classList.toggle("on", !!document.fullscreenElement);
    apr.cache.clear(); aprRenderMain();
  });
}

function aprPoke() {
  const stage = $apr("apr-stage");
  if (!stage) return;
  stage.classList.remove("idle");
  clearTimeout(apr.idleTimer);
  apr.idleTimer = setTimeout(() => { if ($apr("apr-grid-panel").hidden && $apr("apr-jump").hidden) stage.classList.add("idle"); }, 2800);
}
function aprSetStatus(msg, withClose) {
  const el = $apr("apr-status");
  el.hidden = !msg;
  el.innerHTML = msg ? `<div>${aprEsc(msg)}</div>${withClose ? `<button type="button" class="btn btn-primary btn-sm" id="apr-status-close">Fechar</button>` : ""}` : "";
  const b = $apr("apr-status-close"); if (b) b.addEventListener("click", aprClose);
}

async function aprPlay(id) {
  const p = apr.list.find(x => x.id === id);
  if (!p || !p.file_path) return;
  aprEnsureStage();
  const stage = $apr("apr-stage");
  if (!stage.hidden) return;   /* já tem uma apresentação aberta */
  const my = ++apr.openToken;
  apr.deck = p; apr.pdf = null; apr.page = 1; apr.renderedPage = 0; apr.total = Math.max(1, p.page_count || 1); apr.cache.clear(); apr.thumbs = null;
  $apr("apr-stage-title").textContent = p.titulo;
  $apr("apr-grid-panel").hidden = true; $apr("apr-grid-panel").innerHTML = "";
  const cv = $apr("apr-canvas"); cv.width = cv.height = 0; cv.style.width = cv.style.height = "0px";
  aprUpdateCounter();
  aprSetStatus("Carregando a apresentação...");
  stage.hidden = false;
  document.documentElement.classList.add("apr-lock");
  apr.opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
  stage.focus({ preventScroll: true });
  window.addEventListener("keydown", aprOnKey, true);
  aprPoke();
  clearTimeout(apr.hintTimer);
  $apr("apr-hint").classList.add("show");
  apr.hintTimer = setTimeout(() => $apr("apr-hint").classList.remove("show"), 4500);
  try {
    const lib = await aprLoadPdfJs();
    const { data: blob, error } = await supabase.storage.from(APR_BUCKET).download(p.file_path);
    if (error || !blob) throw new Error("download");
    if (my !== apr.openToken) return;   /* fechou enquanto carregava */
    const buf = await blob.arrayBuffer();
    const pdf = await lib.getDocument({ data: new Uint8Array(buf), ...APR_PDF_OPTS }).promise;
    if (my !== apr.openToken) { pdf.destroy(); return; }
    apr.pdf = pdf; apr.total = pdf.numPages;
    aprSetStatus("");
    aprUpdateCounter();
    await aprRenderMain();
  } catch (e) {
    console.error("Erro ao abrir apresentação:", e);
    if (my === apr.openToken) aprSetStatus(e && e.message === "download" ? "Não consegui baixar o arquivo desta apresentação. Confira a conexão e tente de novo." : aprPdfError(e), true);
  }
}

function aprClose() {
  const stage = $apr("apr-stage");
  if (!stage || stage.hidden) return;
  if (document.fullscreenElement) { try { document.exitFullscreen(); } catch (e) { /* já saiu */ } }
  stage.hidden = true;
  window.removeEventListener("keydown", aprOnKey, true);
  document.documentElement.classList.remove("apr-lock");
  clearTimeout(apr.idleTimer); clearTimeout(apr.hintTimer);
  apr.openToken++; apr.seq++;
  if (apr.io) { apr.io.disconnect(); apr.io = null; }
  if (apr.renderTask) { try { apr.renderTask.cancel(); } catch (e) { /* nada a cancelar */ } apr.renderTask = null; }
  if (apr.pdf) { try { apr.pdf.destroy(); } catch (e) { /* já liberado */ } }
  apr.pdf = null; apr.deck = null; apr.cache.clear(); apr.thumbs = null;
  $apr("apr-grid-panel").innerHTML = "";
  const cv = $apr("apr-canvas"); cv.width = cv.height = 0;
  if (apr.opener && document.contains(apr.opener)) { try { apr.opener.focus({ preventScroll: true }); } catch (e) { /* sem foco para devolver */ } }
  apr.opener = null;
}

function aprUpdateCounter() {
  $apr("apr-counter").textContent = `${apr.page} / ${apr.total}`;
  $apr("apr-progress-i").style.width = `${apr.total > 1 ? ((apr.page - 1) / (apr.total - 1)) * 100 : 100}%`;
  $apr("apr-prev").disabled = $apr("apr-bar-prev").disabled = apr.page <= 1;
  $apr("apr-next").disabled = $apr("apr-bar-next").disabled = apr.page >= apr.total;
}
function aprGo(n) {
  if (!apr.pdf) return;
  n = Math.max(1, Math.min(apr.total, Math.round(Number(n) || 1)));
  aprPoke();
  if (n === apr.page) return;
  apr.page = n;
  aprUpdateCounter();
  aprRenderMain();
}

/* desenha a página n num canvas fora da tela, no tamanho certo para caber na janela */
async function aprRenderOffscreen(n, availW, availH) {
  const page = await apr.pdf.getPage(n);
  const vp1 = page.getViewport({ scale: 1 });
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const fit = Math.min(availW / vp1.width, availH / vp1.height);
  const vp = page.getViewport({ scale: fit * dpr });
  const off = document.createElement("canvas");
  off.width = Math.max(1, Math.floor(vp.width)); off.height = Math.max(1, Math.floor(vp.height));
  const task = page.render({ canvasContext: off.getContext("2d"), viewport: vp });
  return { off, task, cssW: Math.floor(vp.width / dpr), cssH: Math.floor(vp.height / dpr) };
}
async function aprRenderMain() {
  if (!apr.pdf) return;
  const seq = ++apr.seq;
  const n = apr.page, pdf = apr.pdf;
  const wrap = $apr("apr-canvas-wrap");
  const availW = Math.max(100, wrap.clientWidth - 32), availH = Math.max(100, wrap.clientHeight - 32);
  const key = `${n}@${availW}x${availH}`;
  const draw = r => {
    const cv = $apr("apr-canvas");
    cv.width = r.off.width; cv.height = r.off.height;
    cv.style.width = `${r.cssW}px`; cv.style.height = `${r.cssH}px`;
    cv.getContext("2d").drawImage(r.off, 0, 0);
  };
  try {
    let r = apr.cache.get(key);
    if (!r) {
      if (apr.renderTask) { try { apr.renderTask.cancel(); } catch (e) { /* nada a cancelar */ } }
      r = await aprRenderOffscreen(n, availW, availH);
      apr.renderTask = r.task;
      await r.task.promise;
      if (seq !== apr.seq || apr.pdf !== pdf) return;
      apr.cache.set(key, r);
      if (apr.cache.size > 4) apr.cache.delete(apr.cache.keys().next().value);
    }
    draw(r);
    apr.renderedPage = n;
    /* deixa a página vizinha pronta, para a troca ser instantânea */
    for (const m of [n + 1, n - 1]) {
      if (m < 1 || m > apr.total || apr.cache.has(`${m}@${availW}x${availH}`)) continue;
      if (seq !== apr.seq || apr.pdf !== pdf) return;
      try {
        const nr = await aprRenderOffscreen(m, availW, availH);
        await nr.task.promise;
        if (apr.pdf !== pdf) return;
        apr.cache.set(`${m}@${availW}x${availH}`, nr);
        if (apr.cache.size > 4) apr.cache.delete(apr.cache.keys().next().value);
      } catch (e) { /* pré-carregar é só um bônus */ }
    }
  } catch (e) {
    if (e && e.name === "RenderingCancelledException") return;
    console.error("Erro ao desenhar o slide:", e);
    if (seq === apr.seq) aprSetStatus("Não consegui desenhar este slide.", true);
  }
}

/* ---- visão geral (miniaturas) ---- */
async function aprToggleGrid(force) {
  const panel = $apr("apr-grid-panel");
  const open = typeof force === "boolean" ? force : panel.hidden;
  if (!apr.pdf) return;
  if (!open) { panel.hidden = true; $apr("apr-grid-btn").classList.remove("on"); aprPoke(); return; }
  panel.hidden = false; $apr("apr-grid-btn").classList.add("on");
  $apr("apr-stage").classList.remove("idle");
  if (!apr.thumbs) {
    apr.thumbs = true;
    panel.innerHTML = Array.from({ length: apr.total }, (_, i) => `<button type="button" class="apr-th" data-n="${i + 1}" aria-label="Slide ${i + 1}"><canvas></canvas><span>${i + 1}</span></button>`).join("");
    const pdf = apr.pdf;
    const io = new IntersectionObserver(entries => {
      entries.forEach(async en => {
        if (!en.isIntersecting) return;
        const b = en.target; io.unobserve(b);
        try {
          const page = await pdf.getPage(Number(b.dataset.n));
          const vp1 = page.getViewport({ scale: 1 });
          const vp = page.getViewport({ scale: (240 / vp1.width) * Math.min(window.devicePixelRatio || 1, 2) });
          const c = b.querySelector("canvas");
          c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
          await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
        } catch (e) { /* miniatura é só uma ajuda */ }
      });
    }, { root: panel, rootMargin: "300px" });
    apr.io = io;
    panel.querySelectorAll(".apr-th").forEach(b => io.observe(b));
  }
  panel.querySelectorAll(".apr-th").forEach(b => b.classList.toggle("current", Number(b.dataset.n) === apr.page));
  const cur = panel.querySelector(".apr-th.current"); if (cur) cur.scrollIntoView({ block: "center" });
}

async function aprToggleFullscreen() {
  const stage = $apr("apr-stage");
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (stage.requestFullscreen) await stage.requestFullscreen();
  } catch (e) { /* o navegador pode recusar; a apresentação continua na janela */ }
}

function aprOnKey(e) {
  const stage = $apr("apr-stage");
  if (!stage || stage.hidden) return;
  const k = e.key;
  if (e.target && e.target.id === "apr-jump") return;   /* digitando o número do slide */
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if ((k === "Enter" || k === " ") && e.target && e.target.closest && e.target.closest("#apr-stage button")) return;   /* quem navega pelo teclado usa o botão do apresentador em foco */
  const gridOpen = !$apr("apr-grid-panel").hidden;
  let handled = true;
  if (k === "Escape") { if (gridOpen) aprToggleGrid(false); else aprClose(); }
  else if (k === "g" || k === "G") aprToggleGrid();
  else if (k === "f" || k === "F") aprToggleFullscreen();
  else if (gridOpen) handled = false;
  else if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter", "n", "N"].includes(k)) aprGo(apr.page + 1);
  else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace", "p", "P"].includes(k)) aprGo(apr.page - 1);
  else if (k === "Home") aprGo(1);
  else if (k === "End") aprGo(apr.total);
  else handled = false;
  aprPoke();
  if (handled) { e.preventDefault(); e.stopPropagation(); }
}

/* ============================================================
   NOVA / EDITAR APRESENTAÇÃO (ADM, Gerente e MKT)
   ============================================================ */
function aprEnsureModal() {
  if ($apr("apr-modal-backdrop")) return;
  const wrap = document.createElement("div");
  wrap.innerHTML = `
  <div class="modal-backdrop" id="apr-modal-backdrop"><div class="modal">
    <div class="modal-header"><h2 id="apr-modal-title">Nova apresentação</h2><button class="btn-icon" id="apr-modal-close" type="button">&times;</button></div>
    <form id="apr-form">
      <label><span>Título</span><input type="text" id="apr-f-titulo" maxlength="120" required placeholder="Ex.: Apresentação da Peregrinos para leads"></label>
      <label><span>Descrição (opcional)</span><textarea id="apr-f-desc" rows="2" maxlength="300" placeholder="Quando usar esta apresentação"></textarea></label>
      <label><span>Para quê?</span><select id="apr-f-cat">${Object.entries(APR_CATS).map(([k, c]) => `<option value="${k}">${c.label} — ${c.hint}</option>`).join("")}</select></label>
      <div class="apr-file-box">
        <span class="apr-file-title" id="apr-f-file-title">Arquivo PDF</span>
        <div class="apr-file-row">
          <input type="file" id="apr-f-file" accept="application/pdf,.pdf" hidden>
          <button type="button" class="btn btn-ghost btn-sm" id="apr-f-pick">Escolher PDF</button>
        </div>
        <span class="apr-file-status" id="apr-f-status"></span>
        <span class="apr-file-tip">No Google Slides, PowerPoint ou Canva: Arquivo › Baixar › PDF. Até 50 MB. A capa e o número de slides saem do próprio PDF.</span>
      </div>
      <p class="apr-error" id="apr-f-error" hidden></p>
      <div class="modal-actions">
        <button type="button" class="btn btn-danger" id="apr-f-delete" hidden>Excluir</button>
        <div class="spacer"></div>
        <button type="button" class="btn btn-ghost" id="apr-f-cancel">Cancelar</button>
        <button type="submit" class="btn btn-primary" id="apr-f-save">Salvar</button>
      </div>
    </form></div></div>`;
  document.body.appendChild(wrap.firstElementChild);
  const close = () => { if (!apr.saving) $apr("apr-modal-backdrop").classList.remove("open"); };
  ["apr-modal-close", "apr-f-cancel"].forEach(i => $apr(i).addEventListener("click", close));
  $apr("apr-modal-backdrop").addEventListener("click", e => { if (e.target.id === "apr-modal-backdrop") close(); });
  $apr("apr-f-pick").addEventListener("click", () => $apr("apr-f-file").click());
  $apr("apr-f-file").addEventListener("change", e => {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    const isPdf = f.type === "application/pdf" || /\.pdf$/i.test(f.name);
    if (!isPdf) { aprFormError("Escolha um arquivo PDF."); return; }
    if (!(f.size > 0)) { aprFormError("O arquivo está vazio."); return; }
    if (f.size > APR_MAX_BYTES) { aprFormError("O arquivo passa de 50 MB. Exporte o PDF com imagens mais leves."); return; }
    aprFormError("");
    apr.picked = f;
    if (!$apr("apr-f-titulo").value.trim()) $apr("apr-f-titulo").value = f.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").trim().slice(0, 120);
    aprShowPicked();
  });
  $apr("apr-form").addEventListener("submit", e => { e.preventDefault(); aprSave(); });
  $apr("apr-f-delete").addEventListener("click", () => aprDelete());
}
function aprFormError(msg) { const el = $apr("apr-f-error"); el.textContent = msg || ""; el.hidden = !msg; }
function aprShowPicked() {
  const found = apr.editing ? apr.list.find(x => x.id === apr.editing) : null;
  const cur = found && found.file_path ? found : null;   /* envio incompleto não tem arquivo atual */
  const f = apr.picked;
  $apr("apr-f-status").textContent = f ? `${f.name} (${aprSize(f.size)}) — será enviado ao salvar`
    : cur ? `Arquivo atual: ${cur.file_name || "apresentação.pdf"} (${aprSize(cur.file_size || 0)}${cur.page_count ? `, ${cur.page_count} slides` : ""}). Escolha outro PDF só se quiser trocar.`
    : "Nenhum arquivo escolhido.";
  $apr("apr-f-pick").textContent = f || cur ? "Trocar PDF" : "Escolher PDF";
}
function aprOpenModal(id) {
  if (!aprCanManage()) return;
  aprEnsureModal();
  const p = id ? apr.list.find(x => x.id === id) : null;
  if (id && !p) return;
  apr.editing = p ? p.id : null; apr.picked = null;
  $apr("apr-modal-title").textContent = p ? "Editar apresentação" : "Nova apresentação";
  $apr("apr-f-titulo").value = p ? p.titulo : "";
  $apr("apr-f-desc").value = p ? p.descricao : "";
  $apr("apr-f-cat").value = p ? p.categoria : "leads";
  /* "Só gestão" some da lista de quem não enxerga essa categoria: mudar a apresentação de outra pessoa para ela a faria sumir para quem edita (o banco recusa) */
  const gestaoOpt = $apr("apr-f-cat").querySelector('option[value="gestao"]');
  if (gestaoOpt) gestaoOpt.disabled = !(aprCanSeeGestao() || !p || (session && p.created_by === session.id));
  $apr("apr-f-delete").hidden = !(p && aprCanDelete(p));
  $apr("apr-f-save").disabled = false; $apr("apr-f-save").textContent = "Salvar";
  aprFormError(""); aprShowPicked();
  $apr("apr-modal-backdrop").classList.add("open");
  $apr("apr-f-titulo").focus();
}

/* lê o PDF: conta as páginas e gera a capa (JPG da 1ª página) */
async function aprInspectPdf(file) {
  const lib = await aprLoadPdfJs();
  const buf = await file.arrayBuffer();
  const pdf = await lib.getDocument({ data: new Uint8Array(buf), ...APR_PDF_OPTS }).promise;
  try {
    const page = await pdf.getPage(1);
    const vp1 = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: 640 / vp1.width });
    const c = document.createElement("canvas");
    c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
    const cover = await new Promise(res => c.toBlob(res, "image/jpeg", 0.82));
    return { pages: pdf.numPages, cover };
  } finally { try { pdf.destroy(); } catch (e) { /* já liberado */ } }
}
async function aprRemoveFiles(paths) {
  const list = paths.filter(Boolean);
  if (!list.length) return { ok: true };
  try {
    const { error } = await supabase.storage.from(APR_BUCKET).remove(list);
    if (error) {
      if (error.code !== "VIEW_AS") console.error("Erro ao apagar arquivos da apresentação:", error);
      return { ok: false, viewAs: error.code === "VIEW_AS" };
    }
    return { ok: true };
  } catch (e) { console.error("Erro ao apagar arquivos da apresentação:", e); return { ok: false }; }
}

async function aprSave() {
  if (apr.saving) return;
  const titulo = $apr("apr-f-titulo").value.trim();
  const descricao = $apr("apr-f-desc").value.trim();
  const categoria = $apr("apr-f-cat").value;
  const cur = apr.editing ? apr.list.find(x => x.id === apr.editing) : null;
  const file = apr.picked;
  if (!titulo) { aprFormError("Informe o título da apresentação."); return; }
  if (!file && !(cur && cur.file_path)) { aprFormError("Escolha o arquivo PDF da apresentação."); return; }
  const btn = $apr("apr-f-save");
  apr.saving = true; btn.disabled = true; aprFormError("");
  const uploaded = [];   /* arquivos enviados nesta tentativa (para desfazer se algo falhar) */
  let insertedId = null;
  try {
    let meta = null;
    if (file) { btn.textContent = "Lendo o PDF..."; meta = await aprInspectPdf(file); }
    const now = new Date().toISOString();
    const base = { titulo, descricao, categoria, updated_by_name: (session && session.name) || "", updated_at: now };
    const id = cur ? cur.id : crypto.randomUUID();
    if (!cur) {
      /* a linha nasce primeiro: o banco só aceita arquivo de uma apresentação que já existe */
      const { error } = await supabase.from("presentations").insert({ ...base, id, file_name: file.name, file_size: file.size, page_count: meta.pages, created_by: session.id, created_at: now });
      if (error) throw Object.assign(new Error("insert"), { cause: error });
      insertedId = id;
    }
    const patch = { ...base };
    if (file) {
      btn.textContent = "Enviando...";
      const stamp = Date.now();
      const filePath = `${id}/${stamp}-${aprSafeName(file.name)}`, coverPath = `${id}/capa-${stamp}.jpg`;
      const up = await supabase.storage.from(APR_BUCKET).upload(filePath, file, { contentType: "application/pdf", upsert: false });
      if (up.error) throw Object.assign(new Error("upload"), { cause: up.error });
      uploaded.push(filePath);
      if (meta.cover) {
        const upc = await supabase.storage.from(APR_BUCKET).upload(coverPath, meta.cover, { contentType: "image/jpeg", upsert: false });
        if (upc.error) console.error("Erro ao enviar a capa:", upc.error); else { uploaded.push(coverPath); patch.cover_path = coverPath; }
      }
      Object.assign(patch, { file_path: filePath, file_name: file.name, file_size: file.size, page_count: meta.pages });
    }
    btn.textContent = "Salvando...";
    const { data, error } = await supabase.from("presentations").update(patch).eq("id", id).select("id");
    if (error || !data || !data.length) throw Object.assign(new Error("update"), { cause: error });
    insertedId = null;
    /* trocou o PDF: apaga o antigo (e a capa antiga) só depois de salvar */
    if (file && cur) await aprRemoveFiles([cur.file_path, cur.cover_path]);
    $apr("apr-modal-backdrop").classList.remove("open");
    apr.saving = false;
    aprToast(cur ? "Apresentação atualizada" : "Apresentação enviada");
    await renderApresentacoes();
  } catch (e) {
    const viaVerComo = e && e.cause && e.cause.code === "VIEW_AS";   /* "Ver como" do ADM: nada é gravado, e isso não é um erro */
    if (!viaVerComo) console.error("Erro ao salvar apresentação:", e);
    await aprRemoveFiles(uploaded);
    if (insertedId) { try { await supabase.from("presentations").delete().eq("id", insertedId); } catch (e2) { /* sobra uma linha incompleta; aparece como "Envio incompleto" */ } }
    if (!viaVerComo) aprFormError(e && e.message === "upload" ? "Não consegui enviar o PDF. Confira a conexão e tente de novo."
      : e && ["insert", "update"].includes(e.message) ? "Não consegui salvar. Confira sua permissão e tente de novo."
      : aprPdfError(e));
  } finally {
    apr.saving = false; btn.disabled = false; btn.textContent = "Salvar";
  }
}

async function aprDelete() {
  const p = apr.editing ? apr.list.find(x => x.id === apr.editing) : null;
  if (!p || !aprCanDelete(p) || apr.saving) return;
  if (!confirm(`Excluir a apresentação "${p.titulo}"?\n\nO PDF e a capa são apagados e ninguém mais consegue abrir. Esta ação não pode ser desfeita.`)) return;
  apr.saving = true;
  try {
    /* os arquivos saem primeiro: depois que a linha some, o banco deixa de reconhecer a pasta */
    const rm = await aprRemoveFiles([p.file_path, p.cover_path]);
    if (!rm.ok) { if (!rm.viewAs) aprFormError("Não consegui apagar os arquivos da apresentação. Confira a conexão e tente de novo."); return; }
    const { data, error } = await supabase.from("presentations").delete().eq("id", p.id).select("id");
    if (error || !data || !data.length) {
      if (error && error.code !== "VIEW_AS") console.error("Erro ao excluir apresentação:", error);
      if (!error || error.code !== "VIEW_AS") aprFormError("Não consegui excluir. Confira sua permissão e tente de novo.");
      return;
    }
    $apr("apr-modal-backdrop").classList.remove("open");
    apr.saving = false;
    aprToast("Apresentação excluída");
    await renderApresentacoes();
  } finally { apr.saving = false; }
}
