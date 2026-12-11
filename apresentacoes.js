/* ============================================================
   APRESENTAÇÕES (menu MKT › Apresentações)
   Biblioteca de apresentações em PDF ou PowerPoint, para reuniões internas e como material de apoio nas reuniões com leads.
   • Cada apresentação = 1 PDF + 1 capa (JPG gerada aqui, na hora do envio) no bucket privado "apresentacoes"
     (pasta = id da apresentação). Tabela public.presentations (migração 166).
   • VER, APRESENTAR e BAIXAR: ADM, Gerente, MKT, Consultor e Sócio. Categoria "Gestão e financeiro": ADM, Gerente, Sócio, Financeiro
     e quem criou (o Financeiro só enxerga essa categoria; migração 168).
     CRIAR e EDITAR: ADM, Gerente e MKT. EXCLUIR: ADM ou quem criou. O banco confere tudo isso;
     a tela só espelha as regras para não mostrar botão que não funciona.
   • O apresentador (tela cheia) usa o PDF.js, carregado do jsDelivr só quando alguém abre uma apresentação
     ou envia um PDF. Teclas: setas, Espaço, PageUp/PageDown, Home/End, G (todos os slides), F (tela cheia), Esc (sai).
   • Confirmação de leitura ("Li e concordo"): ADM, Gerente e MKT marcam a apresentação com "Pedir que o time confirme a leitura";
     quem a abre vê o botão no apresentador e a confirmação fica registrada por versão do arquivo (public.presentation_reads,
     migração 169). ADM, Gerente, Sócios e quem enviou veem "Quem já leu" (RPC get_leituras_apresentacao). Em "Ver como" nada é gravado.
   • Link direto: ?apresentacao=<id> abre a apresentação em tela cheia depois do login (script.js: linkDiretoAbrir → aprAbrirPorId).
     O botão "🔗 Link" do cartão copia esse endereço; quem não enxerga a apresentação recebe um aviso, não o arquivo.
   • PowerPoint (.pptx): só o ADM envia e edita. O CRM abre o arquivo no navegador (pptx.js: desenha os slides em HTML/SVG, sem
     enviar nada a terceiros além do JSZip e das fontes pelo jsDelivr). Edição de textos, imagens e slides: apresentacoes-editor.js.
     Banco: migração 170 (file_kind, versions). Quem não é ADM só apresenta e baixa.
   Depende de script.js e auth.js: session, supabase, escapeHtml, agendaToast, isSocioSession, crmCopiarLink, viewAs.
   ============================================================ */

const APR_BUCKET = "apresentacoes";
const APR_MAX_BYTES = 50 * 1024 * 1024;
const APR_PDFJS_VERSION = "3.11.174";
const APR_PDFJS_BASE = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${APR_PDFJS_VERSION}`;
const APR_PDFJS_SRI = "sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e";
const APR_KEEP_VERSIONS = 5;   /* versões antigas de um PowerPoint que ficam guardadas (só o ADM abre) */
const APR_EDITOR = false;   /* liga o botão "✎ Slides" (apresentacoes-editor.js) */
const APR_MIME_PPTX = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
const APR_JSZIP_URL = "https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js";
const APR_JSZIP_SRI = "sha384-+mbV2IY1Zk/X1p/nWllGySJSUN8uMs+gUAN10Or95UBH0fpj6GfKgPmgC5EXieXG";
/* pptx.js e apresentacoes-editor.js saem da mesma pasta e herdam o ?v= deste arquivo (uma troca de versão no index.html vale para os três) */
const APR_SELF_V = (() => { try { const m = /[?&]v=([\w.-]+)/.exec(document.currentScript.src); return m ? m[1] : ""; } catch (e) { return ""; } })();
const aprAsset = name => `${name}${APR_SELF_V ? `?v=${APR_SELF_V}` : ""}`;
const APR_PDF_OPTS = { cMapUrl: `${APR_PDFJS_BASE}/cmaps/`, cMapPacked: true, standardFontDataUrl: `${APR_PDFJS_BASE}/standard_fonts/` };
const APR_CATS = {
  leads: { label: "Para leads", badge: "badge-cold", hint: "Material de apoio para reuniões com leads" },
  interna: { label: "Reunião interna", badge: "badge-neutral", hint: "Reuniões do time" },
  gestao: { label: "Gestão e financeiro", badge: "badge-warn", hint: "Só ADM, Gerente, Sócios e Financeiro veem (números da empresa, balanço...)" },
};

const apr = {
  list: [], loaded: false, filter: "all", q: "", covers: new Map(), coversAt: 0,
  editing: null, picked: null, saving: false,
  /* confirmação de leitura: as da própria pessoa ("<id>:<versão>" → data) e a lista aberta em "Quem já leu" */
  mine: new Map(), confirming: false, reads: null,
  /* apresentador */
  deck: null, px: null, pickedMeta: null, pickSeq: 0, pickBusy: false, opener: null, pdf: null, page: 1, total: 0, renderedPage: 0, seq: 0, cache: new Map(), openToken: 0, idleTimer: null, thumbs: null, io: null, hintTimer: null, renderTask: null,
};
const $apr = id => document.getElementById(id);
const aprEsc = s => (typeof escapeHtml === "function" ? escapeHtml(s == null ? "" : String(s)) : String(s == null ? "" : s));
const aprToast = m => (typeof agendaToast === "function" ? agendaToast(m) : null);
const aprSize = n => (n >= 1048576 ? `${(n / 1048576).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const aprSafeName = n => String(n || "apresentacao.pdf").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9._-]+/g, "_").slice(-100);
const aprNorm = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const aprDate = iso => (iso ? new Date(iso).toLocaleDateString("pt-BR") : "");
const aprDateTime = iso => { if (!iso) return ""; const d = new Date(iso), p2 = n => String(n).padStart(2, "0"); return `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };
const APR_ICO_BUSCA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';

/* ---- quem pode o quê (espelha as regras do banco) ---- */
const aprRole = () => (typeof session !== "undefined" && session ? session.role : "");
const aprCanManage = () => ["ADM", "Gerente", "MKT"].includes(aprRole());
const aprIsSocio = () => typeof isSocioSession === "function" && isSocioSession();
const aprCanSeeGestao = () => ["ADM", "Gerente", "Financeiro"].includes(aprRole()) || aprIsSocio();
/* "Para leads" e "Reunião interna": o Financeiro não vê (só a categoria de gestão) */
const aprCanSeeOthers = () => ["ADM", "Gerente", "MKT", "Consultor"].includes(aprRole()) || aprIsSocio();
const aprIsAdm = () => aprRole() === "ADM";
const aprIsPptx = p => !!p && p.file_kind === "pptx";
const aprVersions = p => (p && Array.isArray(p.versions) ? p.versions.filter(v => v && typeof v.path === "string") : []);
/* o carimbo (data/hora do envio) está no nome do arquivo: ${id}/${Date.now()}-nome */
const aprStampOf = (path, fallback) => { const m = /^[^/]+\/(\d{13})-/.exec(path || ""); return m ? new Date(Number(m[1])).toISOString() : fallback; };
/* PowerPoint: só o ADM mexe (enviar, trocar o arquivo, editar os dados e os slides); PDF segue com ADM, Gerente e MKT (as regras do banco: migração 170) */
const aprCanEditItem = p => aprIsAdm() || (aprCanManage() && !aprIsPptx(p));
const aprKindOf = f => (/\.pptx$/i.test(f.name) || f.type === APR_MIME_PPTX ? "pptx" : "pdf");
const aprCanDelete = p => aprCanManage() && (aprRole() === "ADM" || (!!session && p.created_by === session.id && !aprIsPptx(p)));
/* o banco já só devolve o que a pessoa pode ver; este filtro repete a regra para o "Ver como" do ADM (que lê como ADM) e esconde
   o que ninguém além de quem gerencia consegue usar: envio que não terminou (sem arquivo) */
const aprVisible = p => (!!p.file_path || aprCanManage())
  && (p.categoria === "gestao" ? (aprCanSeeGestao() || (!!session && p.created_by === session.id)) : aprCanSeeOthers());

/* ---- confirmação de leitura e link (espelham as regras da migração 169) ---- */
const aprInViewAs = () => typeof viewAs !== "undefined" && !!viewAs.active;
/* data em que a própria pessoa confirmou a versão atual (no "Ver como" ninguém confirma nada: a tela não finge que confirmou) */
const aprMeuLido = p => (aprInViewAs() ? null : apr.mine.get(`${p.id}:${p.leitura_versao || 1}`) || null);
/* deve confirmar: a apresentação pede, ainda não confirmou esta versão, não foi ela quem enviou e não está no "Ver como" */
const aprPrecisaConfirmar = p => !!p && !!p.pedir_leitura && !!p.file_path && !aprInViewAs() && !aprMeuLido(p) && !(!!session && p.created_by === session.id);
/* quem vê "Quem já leu": ADM, Gerente, Sócio e quem enviou */
const aprCanSeeReads = p => ["ADM", "Gerente"].includes(aprRole()) || aprIsSocio() || (!!session && p.created_by === session.id);
const aprCanShare = () => aprCanManage() || aprIsSocio();
const aprLinkFor = id => `${location.origin}${location.pathname.replace(/index\.html$/, "")}?apresentacao=${encodeURIComponent(id)}`;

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
function aprLoadScript(src, extra) {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src; if (extra) Object.assign(s, extra);
    s.onload = () => resolve();
    s.onerror = () => { s.remove(); reject(new Error("script-indisponivel")); };
    document.head.appendChild(s);
  });
}
let aprPptxPromise = null;
/* JSZip (com SRI) + pptx.js, só quando alguém abre ou envia um PowerPoint */
function aprLoadPptx() {
  if (window.PPTX && window.JSZip) return Promise.resolve(window.PPTX);
  if (aprPptxPromise) return aprPptxPromise;
  aprPptxPromise = (async () => {
    if (!window.JSZip) await aprLoadScript(APR_JSZIP_URL, { integrity: APR_JSZIP_SRI, crossOrigin: "anonymous" });
    if (!window.PPTX) await aprLoadScript(aprAsset("pptx.js"));
    if (!window.PPTX || !window.JSZip) throw new Error("pptx-indisponivel");
    return window.PPTX;
  })().catch(e => { aprPptxPromise = null; throw Object.assign(new Error("pptx-indisponivel"), { cause: e }); });
  return aprPptxPromise;
}
const aprPptxError = e => {
  const c = e && e.code, m = e && e.message;
  if (m === "pptx-indisponivel") return "Não consegui carregar o leitor de PowerPoint (precisa de internet). Confira a conexão e tente de novo.";
  if (c === "legacy") return "Este arquivo é um .ppt antigo ou está protegido por senha. No PowerPoint, use Arquivo › Salvar como › Apresentação do PowerPoint (.pptx), sem senha.";
  if (["zip", "notpptx", "xml", "noslides", "toobig"].includes(c)) return c === "toobig" ? "Este arquivo é grande demais depois de aberto. Reduza as imagens e salve de novo." : "Não consegui ler este arquivo como PowerPoint (.pptx). Abra no PowerPoint e salve de novo como .pptx.";
  return "Não consegui abrir este arquivo do PowerPoint. Salve de novo como .pptx e tente outra vez.";
};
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
  await aprLoadMine();
  return true;
}
/* as confirmações de leitura da própria pessoa (a política do banco só devolve as dela); só consulta se alguma apresentação pede leitura.
   Se falhar, a lista de apresentações continua funcionando: só some o aviso de "falta confirmar". */
async function aprLoadMine() {
  if (!apr.list.some(p => p.pedir_leitura)) { apr.mine = new Map(); return; }
  try {
    const { data, error } = await supabase.from("presentation_reads").select("presentation_id, versao, lido_em");
    if (error) { console.error("Erro ao carregar as confirmações de leitura:", error); return; }
    apr.mine = new Map((data || []).map(r => [`${r.presentation_id}:${r.versao}`, r.lido_em]));
  } catch (e) { console.error("Erro ao carregar as confirmações de leitura:", e); }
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
      <p class="q-card-sub">Apresentações em PDF ou PowerPoint para as reuniões do time e como material de apoio nas reuniões com leads. Clique na capa (ou em Apresentar) para abrir em tela cheia.</p>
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
    const ed2 = t.closest("[data-apr-editor]"); if (ed2) { aprOpenEditor(ed2.dataset.aprEditor); return; }
    const lk = t.closest("[data-apr-link]"); if (lk) { aprCopyLink(lk.dataset.aprLink); return; }
    const rd = t.closest("[data-apr-reads]"); if (rd) { aprOpenReads(rd.dataset.aprReads); return; }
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
  const lido = aprMeuLido(p);
  const leitura = !(ready && p.pedir_leitura) ? ""
    : lido ? ` <span class="badge badge-good" title="Você confirmou em ${aprEsc(aprDate(lido))}">✓ Leitura confirmada</span>`
    : aprPrecisaConfirmar(p) ? ` <span class="badge badge-warn" title="Abra a apresentação e use o botão “Li e concordo”">Falta confirmar a leitura</span>` : "";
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
        <div class="apr-meta"><span class="badge ${cat.badge}">${p.categoria === "gestao" ? "🔒 " : ""}${cat.label}</span>${aprIsPptx(p) ? ` <span class="badge badge-neutral" title="Arquivo do PowerPoint">PPTX</span>` : ""}${ready ? "" : ` <span class="badge badge-danger">Envio incompleto</span>`}${leitura}<small>${who}${aprDate(p.updated_at)}</small></div>
      </div>
      <div class="apr-actions">
        ${ready ? `<button type="button" class="btn btn-primary btn-sm" data-apr-play="${aprEsc(p.id)}">▶ Apresentar</button><button type="button" class="btn btn-ghost btn-sm" data-apr-dl="${aprEsc(p.id)}" title="${aprIsPptx(p) ? "Baixar o arquivo do PowerPoint" : "Baixar o PDF"}">${aprIsPptx(p) ? "⬇ PPTX" : "⬇ PDF"}</button>` : ""}
        ${ready && aprCanShare() ? `<button type="button" class="btn btn-ghost btn-sm" data-apr-link="${aprEsc(p.id)}" title="Copiar o link para o time abrir (precisa entrar no CRM)">🔗 Link</button>` : ""}
        ${ready && p.pedir_leitura && aprCanSeeReads(p) ? `<button type="button" class="btn btn-ghost btn-sm" data-apr-reads="${aprEsc(p.id)}" title="Ver quem já confirmou a leitura">Quem já leu</button>` : ""}
        ${APR_EDITOR && ready && aprIsPptx(p) && aprIsAdm() ? `<button type="button" class="btn btn-ghost btn-sm" data-apr-editor="${aprEsc(p.id)}" title="Editar textos, imagens e slides aqui no CRM">✎ Slides</button>` : ""}
        ${aprCanEditItem(p) ? `<button type="button" class="btn btn-ghost btn-sm" data-apr-edit="${aprEsc(p.id)}">${ready ? "Editar" : "Concluir ou excluir"}</button>` : ""}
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
      : (aprCanManage() ? `Nenhuma apresentação ainda. <button type="button" class="btn btn-primary btn-sm" id="apr-empty-new">Enviar a primeira${aprIsAdm() ? "" : " (PDF)"}</button>`
        : "Nenhuma apresentação disponível ainda. O time de marketing publica as apresentações por aqui.");
  }
}

async function aprDownload(p) {
  const { data, error } = await supabase.storage.from(APR_BUCKET).createSignedUrl(p.file_path, 300, { download: p.file_name || true });
  if (error || !data) { console.error("Erro ao gerar download:", error); aprToast("Não consegui gerar o download."); return; }
  const a = document.createElement("a");
  a.href = data.signedUrl; a.download = p.file_name || (aprIsPptx(p) ? "apresentacao.pptx" : "apresentacao.pdf"); a.rel = "noopener";
  document.body.appendChild(a); a.click(); a.remove();
}

/* ============================================================
   LINK DIRETO, CONFIRMAÇÃO DE LEITURA E "QUEM JÁ LEU"
   ============================================================ */
async function aprCopyLink(id) {
  const ok = await crmCopiarLink(aprLinkFor(id));
  aprToast(ok ? "Link copiado. Quem abrir entra no CRM e chega direto nesta apresentação." : "Não consegui copiar o link.");
}

/* chamado pelo link direto (script.js): abre a apresentação em tela cheia; sem acesso, só avisa */
async function aprAbrirPorId(id) {
  if (!apr.loaded) await aprLoad();
  const p = apr.list.find(x => x.id === id && aprVisible(x));
  if (!p || !p.file_path) { aprToast("Esta apresentação não está disponível para você (ou foi removida)."); return false; }
  aprPlay(p.id);
  return true;
}

/* o botão do apresentador: aparece para quem ainda deve confirmar a leitura desta versão; mais forte no último slide */
function aprUpdateAck() {
  const b = $apr("apr-ack"), stage = $apr("apr-stage");
  if (!b || !stage) return;
  if (b.classList.contains("done")) return;   /* mostrando o "Leitura confirmada": quem esconde é o tempo */
  const show = !!apr.deck && aprPrecisaConfirmar(apr.deck);
  b.hidden = !show;
  stage.classList.toggle("has-ack", show);
  b.classList.toggle("last", show && apr.page >= apr.total);
}
async function aprConfirm() {
  const p = apr.deck;
  if (!p || apr.confirming || !aprPrecisaConfirmar(p)) return;
  const b = $apr("apr-ack"), versao = p.leitura_versao || 1;
  apr.confirming = true; b.disabled = true; b.textContent = "Registrando...";
  let ok = false;
  try {
    const { error } = await supabase.from("presentation_reads").insert({ presentation_id: p.id, versao });
    /* 23505 = já estava confirmada (outra aba, toque duplo): para a pessoa o resultado é o mesmo */
    if (error && error.code !== "23505") throw error;
    apr.mine.set(`${p.id}:${versao}`, new Date().toISOString());
    ok = true;
  } catch (e) {
    console.error("Erro ao confirmar a leitura:", e);
  }
  apr.confirming = false; b.disabled = false;
  if (ok) {
    b.textContent = "✓ Leitura confirmada"; b.classList.add("done"); b.classList.remove("last");
    setTimeout(() => { b.classList.remove("done"); b.textContent = "✓ Li e concordo"; aprUpdateAck(); }, 2200);
    const grid = $apr("apr-grid"); if (grid) aprRenderList();
  } else {
    b.textContent = "Não consegui registrar. Tentar de novo";
    setTimeout(() => { if (!b.classList.contains("done")) b.textContent = "✓ Li e concordo"; }, 3500);
  }
}

function aprEnsureReadsModal() {
  if ($apr("apr-lr-backdrop")) return;
  const wrap = document.createElement("div");
  wrap.innerHTML = `
  <div class="modal-backdrop" id="apr-lr-backdrop"><div class="modal modal-lg">
    <div class="modal-header"><h2>Quem já leu</h2><button class="btn-icon" id="apr-lr-close" type="button" aria-label="Fechar">&times;</button></div>
    <div class="apr-lr-body" id="apr-lr-body"></div>
  </div></div>`;
  document.body.appendChild(wrap.firstElementChild);
  const bd = $apr("apr-lr-backdrop");
  const close = () => { bd.classList.remove("open"); apr.reads = null; };
  $apr("apr-lr-close").addEventListener("click", close);
  bd.addEventListener("click", e => {
    if (e.target === bd) { close(); return; }
    const chip = e.target.closest("[data-apr-lr-filtro]");
    if (chip && apr.reads) { const v = chip.dataset.aprLrFiltro; apr.reads.filtro = apr.reads.filtro === v ? "" : v; aprRenderReads(); }
  });
  bd.addEventListener("input", e => {
    if (e.target.id !== "apr-lr-q" || !apr.reads) return;
    apr.reads.q = e.target.value;
    const tab = $apr("apr-lr-tab"); if (tab) tab.innerHTML = aprReadsTable();
  });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && bd.classList.contains("open") && !(apr.deck)) close(); });
}
async function aprOpenReads(id) {
  const p = apr.list.find(x => x.id === id);
  if (!p || !aprCanSeeReads(p)) return;
  aprEnsureReadsModal();
  apr.reads = { id: p.id, titulo: p.titulo, data: null, filtro: "", q: "" };
  aprRenderReads();
  $apr("apr-lr-backdrop").classList.add("open");
  const { data, error } = await supabase.rpc("get_leituras_apresentacao", { p_id: p.id });
  if (!apr.reads || apr.reads.id !== p.id) return;   /* fechou (ou abriu outra) enquanto carregava */
  if (error) console.error("Erro ao carregar quem já leu:", error);
  apr.reads.data = error || !data ? "erro" : data;
  aprRenderReads();
}
function aprReadsTable() {
  const s = apr.reads, L = s && s.data && Array.isArray(s.data.pessoas) ? s.data.pessoas : [];
  const q = aprNorm(s.q.trim());
  const list = L.filter(x => (!q || aprNorm(`${x.nome || ""} ${x.email || ""}`).includes(q)) && (!s.filtro || (s.filtro === "lidos" ? !!x.lido_em : !x.lido_em)))
    .sort((a, b) => (a.lido_em ? 1 : 0) - (b.lido_em ? 1 : 0) || String(a.nome).localeCompare(String(b.nome), "pt-BR"));
  if (!list.length) return `<div class="rg-empty">Ninguém encontrado com esses filtros.</div>`;
  return `<table class="rg-ltable"><thead><tr><th>Pessoa</th><th>Função</th><th>Situação</th></tr></thead><tbody>${list.map(x => `<tr>
    <td><b>${aprEsc(x.nome || "—")}</b><div class="rg-mail">${aprEsc(x.email || "")}</div></td>
    <td>${aprEsc(x.papel === "Influencer" ? "Influenciador" : x.papel || "")}${x.socio ? " · Sócio" : ""}</td>
    <td>${x.lido_em ? `<span class="rg-st ok">✓ Leu em ${aprEsc(aprDateTime(x.lido_em))}</span>` : `<span class="rg-st no">Ainda não leu</span>`}</td></tr>`).join("")}</tbody></table>`;
}
function aprRenderReads() {
  const body = $apr("apr-lr-body"), s = apr.reads;
  if (!body || !s) return;
  const head = `<div class="apr-lr-doc">${aprEsc(s.titulo)}</div>`;
  if (s.data == null) { body.innerHTML = `${head}<div class="rg-empty">Carregando...</div>`; return; }
  if (s.data === "erro") { body.innerHTML = `${head}<div class="rg-empty">Não foi possível carregar a lista agora. Tente de novo em instantes.</div>`; return; }
  const L = Array.isArray(s.data.pessoas) ? s.data.pessoas : [];
  const leram = L.filter(x => x.lido_em).length, pc = L.length ? Math.round((leram / L.length) * 100) : 0;
  const chip = (v, r, n) => `<button type="button" class="rg-chip ${s.filtro === v ? "on" : ""}" data-apr-lr-filtro="${v}">${r}<span>${n}</span></button>`;
  body.innerHTML = `${head}
    <p class="apr-lr-info">Quem tem acesso a esta apresentação, menos quem a enviou. A confirmação vale para a versão atual do arquivo${s.data.versao > 1 ? ` (versão ${s.data.versao})` : ""}.</p>
    <div class="rg-lc"><div class="rg-lc-v"><b>${leram}</b> de ${L.length} leram</div><div class="rg-lc-bar"><i style="width:${pc}%"></i></div></div>
    <div class="rg-ltools"><label class="rg-search rg-search-sm">${APR_ICO_BUSCA}<input type="search" id="apr-lr-q" placeholder="Buscar pessoa…" value="${aprEsc(s.q)}" autocomplete="off"></label>
      <div class="rg-chips">${chip("", "Todos", L.length)}${chip("lidos", "Já leram", leram)}${chip("faltam", "Faltam ler", L.length - leram)}</div></div>
    <div id="apr-lr-tab" class="apr-lr-tab">${aprReadsTable()}</div>`;
}

/* ============================================================
   APRESENTADOR (tela cheia)
   ============================================================ */
function aprEnsureStage() {
  if ($apr("apr-stage")) return;
  const wrap = document.createElement("div");
  wrap.innerHTML = `
  <div class="apr-stage" id="apr-stage" hidden role="dialog" aria-modal="true" aria-label="Apresentação">
    <div class="apr-canvas-wrap" id="apr-canvas-wrap"><canvas id="apr-canvas"></canvas><div class="apr-px-host" id="apr-px-host" hidden></div></div>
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
    <button type="button" class="apr-ack" id="apr-ack" hidden title="Registra, com data e horário, que você leu e concorda">✓ Li e concordo</button>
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
  $apr("apr-ack").addEventListener("click", e => { e.stopPropagation(); aprConfirm(); });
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
  apr.deck = p; apr.pdf = null; apr.px = null; apr.page = 1; apr.renderedPage = 0; apr.total = Math.max(1, p.page_count || 1); apr.cache.clear(); apr.thumbs = null;
  $apr("apr-stage-title").textContent = p.titulo;
  { const lbl = aprIsPptx(p) ? "Baixar o PowerPoint (.pptx)" : "Baixar o PDF", b = $apr("apr-dl-btn"); b.title = lbl; b.setAttribute("aria-label", lbl); }
  { const host = $apr("apr-px-host"); host.hidden = true; host.replaceChildren(); const c = $apr("apr-canvas"); c.style.display = ""; }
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
    if (aprIsPptx(p)) { await aprPxOpen(p, my); return; }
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
    if (my === apr.openToken) aprSetStatus(e && e.message === "download" ? "Não consegui baixar o arquivo desta apresentação. Confira a conexão e tente de novo." : aprIsPptx(p) ? aprPptxError(e) : aprPdfError(e), true);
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
  if (apr.px) { try { apr.px.dk.dispose(); } catch (e) { /* já liberado */ } apr.px = null; }
  { const host = $apr("apr-px-host"); if (host) { host.replaceChildren(); host.hidden = true; } const c = $apr("apr-canvas"); if (c) c.style.display = ""; }
  const ack = $apr("apr-ack"); if (ack) { ack.classList.remove("done"); ack.textContent = "✓ Li e concordo"; ack.disabled = false; }
  aprUpdateAck();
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
  aprUpdateAck();
}
function aprGo(n) {
  if (!apr.pdf && !apr.px) return;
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
/* ---- PowerPoint: o slide é um elemento HTML no tamanho natural, escalado para caber na janela ---- */
async function aprPxOpen(p, my) {
  const PX = await aprLoadPptx();
  const { data: blob, error } = await supabase.storage.from(APR_BUCKET).download(p.file_path);
  if (error || !blob) throw new Error("download");
  if (my !== apr.openToken) return;
  const dk = await PX.Deck.open(blob);
  if (my !== apr.openToken) { dk.dispose(); return; }
  try { await dk.loadFonts(); } catch (e) { /* sem a fonte da apresentação o navegador usa uma parecida */ }
  if (my !== apr.openToken) { dk.dispose(); return; }
  apr.px = { dk, cache: new Map() };
  apr.total = dk.count;
  aprSetStatus("");
  aprUpdateCounter();
  await aprRenderMain();
}
async function aprPxRenderMain() {
  const px = apr.px; if (!px) return;
  const seq = ++apr.seq, n = apr.page;
  const wrap = $apr("apr-canvas-wrap"), host = $apr("apr-px-host"), cv = $apr("apr-canvas");
  const availW = Math.max(100, wrap.clientWidth - 32), availH = Math.max(100, wrap.clientHeight - 32);
  const { w, h } = px.dk.size, sc = Math.min(availW / w, availH / h);
  const get = async i => {
    let el = px.cache.get(i);
    if (!el) { el = await px.dk.render(i - 1); px.cache.set(i, el); if (px.cache.size > 6) px.cache.delete(px.cache.keys().next().value); }
    return el;
  };
  try {
    const el = await get(n);
    if (seq !== apr.seq || apr.px !== px) return;
    cv.style.display = "none"; host.hidden = false;
    host.style.width = `${Math.floor(w * sc)}px`; host.style.height = `${Math.floor(h * sc)}px`;
    el.style.transformOrigin = "0 0"; el.style.transform = `scale(${sc})`;
    host.replaceChildren(el);
    apr.renderedPage = n;
    for (const m of [n + 1, n - 1]) {   /* a página vizinha fica pronta, para a troca ser instantânea */
      if (m < 1 || m > apr.total || px.cache.has(m)) continue;
      if (seq !== apr.seq || apr.px !== px) return;
      try { await get(m); } catch (e) { /* pré-carregar é só um bônus */ }
    }
  } catch (e) {
    console.error("Erro ao desenhar o slide:", e);
    if (seq === apr.seq) aprSetStatus("Não consegui desenhar este slide.", true);
  }
}
async function aprRenderMain() {
  if (apr.px) return aprPxRenderMain();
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
  if (!apr.pdf && !apr.px) return;
  if (!open) { panel.hidden = true; $apr("apr-grid-btn").classList.remove("on"); aprPoke(); return; }
  panel.hidden = false; $apr("apr-grid-btn").classList.add("on");
  $apr("apr-stage").classList.remove("idle");
  if (!apr.thumbs) {
    apr.thumbs = true;
    panel.innerHTML = Array.from({ length: apr.total }, (_, i) => `<button type="button" class="apr-th" data-n="${i + 1}" aria-label="Slide ${i + 1}">${apr.px ? `<div class="apr-th-px"></div>` : `<canvas></canvas>`}<span>${i + 1}</span></button>`).join("");
    const pdf = apr.pdf, px = apr.px;
    const io = new IntersectionObserver(entries => {
      entries.forEach(async en => {
        if (!en.isIntersecting) return;
        const b = en.target; io.unobserve(b);
        try {
          if (px) {
            const holder = b.querySelector(".apr-th-px"), el = await px.dk.render(Number(b.dataset.n) - 1);
            if (apr.px !== px) return;
            const { w, h } = px.dk.size, sc = (holder.clientWidth || 200) / w;
            holder.style.height = `${Math.round(h * sc)}px`;
            el.style.transformOrigin = "0 0"; el.style.transform = `scale(${sc})`; el.style.pointerEvents = "none";
            holder.replaceChildren(el);
            return;
          }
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
      <label class="checkbox-label"><input type="checkbox" id="apr-f-pedir"><span>Pedir que o time confirme a leitura (botão “Li e concordo”)</span></label>
      <label class="checkbox-label" id="apr-f-reread-wrap" hidden><input type="checkbox" id="apr-f-reread" checked><span>O arquivo mudou: pedir de novo a quem já confirmou</span></label>
      <div class="apr-file-box">
        <span class="apr-file-title" id="apr-f-file-title">Arquivo PDF</span>
        <div class="apr-file-row">
          <input type="file" id="apr-f-file" accept="application/pdf,.pdf" hidden>
          <button type="button" class="btn btn-ghost btn-sm" id="apr-f-pick">Escolher PDF</button>
        </div>
        <span class="apr-file-status" id="apr-f-status"></span>
        <span class="apr-file-notes" id="apr-f-notes" hidden></span>
        <span class="apr-file-tip" id="apr-f-tip">No Google Slides, PowerPoint ou Canva: Arquivo › Baixar › PDF. Até 50 MB. A capa e o número de slides saem do próprio PDF.</span>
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
    const kind = aprKindOf(f), isPdf = f.type === "application/pdf" || /\.pdf$/i.test(f.name);
    if (kind === "pptx" && !aprIsAdm()) { aprFormError("Só o ADM envia arquivos do PowerPoint. Exporte como PDF (Arquivo › Baixar › PDF) ou peça ao ADM."); return; }
    if (kind !== "pptx" && !isPdf) {
      aprFormError(!aprIsAdm() ? "Escolha um arquivo PDF."
        : /\.(ppt|pps|ppsx|pot|potx)$/i.test(f.name) ? "Este formato do PowerPoint não é aceito. Salve como .pptx (Arquivo › Salvar como › Apresentação do PowerPoint) ou exporte como PDF."
        : "Escolha um arquivo PDF ou PowerPoint (.pptx).");
      return;
    }
    if (!(f.size > 0)) { aprFormError("O arquivo está vazio."); return; }
    if (f.size > APR_MAX_BYTES) { aprFormError(kind === "pptx" ? "O arquivo passa de 50 MB. No PowerPoint, use Formato da Imagem › Compactar Imagens e salve de novo." : "O arquivo passa de 50 MB. Exporte o PDF com imagens mais leves."); return; }
    aprFormError("");
    apr.picked = f; apr.pickedMeta = null; apr.pickSeq++;
    if (!$apr("apr-f-titulo").value.trim()) $apr("apr-f-titulo").value = f.name.replace(/\.(pdf|pptx)$/i, "").replace(/[_-]+/g, " ").trim().slice(0, 120);
    aprShowPicked();
    aprSyncReread();
    if (kind === "pptx") aprPickInspect(f);
  });
  $apr("apr-f-pedir").addEventListener("change", aprSyncReread);
  $apr("apr-form").addEventListener("submit", e => { e.preventDefault(); aprSave(); });
  $apr("apr-f-delete").addEventListener("click", () => aprDelete());
}
function aprFormError(msg) { const el = $apr("apr-f-error"); el.textContent = msg || ""; el.hidden = !msg; }
/* "pedir de novo a quem já confirmou" só faz sentido ao trocar o arquivo de uma apresentação que já pedia leitura */
function aprSyncReread() {
  const cur = apr.editing ? apr.list.find(x => x.id === apr.editing) : null;
  $apr("apr-f-reread-wrap").hidden = !(cur && cur.pedir_leitura && apr.picked && $apr("apr-f-pedir").checked);
}
function aprShowPicked() {
  const found = apr.editing ? apr.list.find(x => x.id === apr.editing) : null;
  const cur = found && found.file_path ? found : null;   /* envio incompleto não tem arquivo atual */
  const f = apr.picked, m = apr.pickedMeta, adm = aprIsAdm();
  const pages = m && m.pages ? `, ${m.pages} slide${m.pages === 1 ? "" : "s"}` : "";
  $apr("apr-f-status").textContent = f ? `${f.name} (${aprSize(f.size)}${pages}) — será enviado ao salvar`
    : cur ? `Arquivo atual: ${cur.file_name || (aprIsPptx(cur) ? "apresentação.pptx" : "apresentação.pdf")} (${aprSize(cur.file_size || 0)}${cur.page_count ? `, ${cur.page_count} slides` : ""}). Escolha outro ${adm ? "arquivo" : "PDF"} só se quiser trocar.`
    : "Nenhum arquivo escolhido.";
  const notes = $apr("apr-f-notes"), list = f && m && m.notes ? m.notes : [];
  notes.hidden = !list.length; notes.textContent = list.length ? `Atenção: ${list.join("; ")}.` : "";
  $apr("apr-f-pick").textContent = `${f || cur ? "Trocar" : "Escolher"} ${adm ? "arquivo" : "PDF"}`;
}
/* PowerPoint: lê o arquivo assim que é escolhido (confere se abre, conta os slides, gera a capa e avisa o que não aparece igual) */
async function aprPickInspect(f) {
  const seq = ++apr.pickSeq, btn = $apr("apr-f-save");
  apr.pickBusy = true; btn.disabled = true;
  $apr("apr-f-status").textContent = `${f.name} (${aprSize(f.size)}) — lendo o PowerPoint...`;
  try {
    const meta = await aprInspectPptx(f, $apr("apr-f-titulo").value.trim() || f.name);
    if (seq !== apr.pickSeq || apr.picked !== f) return;
    apr.pickedMeta = meta;
  } catch (e) {
    if (seq !== apr.pickSeq || apr.picked !== f) return;
    console.error("Erro ao ler o PowerPoint:", e);
    apr.picked = null; apr.pickedMeta = null;
    aprFormError(aprPptxError(e));
  } finally {
    if (seq === apr.pickSeq) { apr.pickBusy = false; btn.disabled = false; aprShowPicked(); aprSyncReread(); }
  }
}
function aprOpenModal(id) {
  if (!aprCanManage()) return;
  aprEnsureModal();
  const p = id ? apr.list.find(x => x.id === id) : null;
  if (id && !p) return;
  if (p && !aprCanEditItem(p)) { aprToast("Só o ADM edita apresentações em PowerPoint."); return; }
  apr.editing = p ? p.id : null; apr.picked = null; apr.pickedMeta = null; apr.pickSeq++; apr.pickBusy = false;
  { const adm = aprIsAdm();
    $apr("apr-f-file").accept = adm ? `application/pdf,.pdf,.pptx,${APR_MIME_PPTX}` : "application/pdf,.pdf";
    $apr("apr-f-file-title").textContent = adm ? "Arquivo (PDF ou PowerPoint)" : "Arquivo PDF";
    $apr("apr-f-tip").textContent = adm
      ? "PDF (Google Slides, PowerPoint ou Canva: Arquivo › Baixar › PDF) ou PowerPoint (.pptx), até 50 MB. No .pptx você edita textos, imagens e slides aqui no CRM; gráficos, animações e transições não aparecem. A capa e o número de slides saem do próprio arquivo."
      : "No Google Slides, PowerPoint ou Canva: Arquivo › Baixar › PDF. Até 50 MB. A capa e o número de slides saem do próprio PDF."; }
  $apr("apr-modal-title").textContent = p ? "Editar apresentação" : "Nova apresentação";
  $apr("apr-f-titulo").value = p ? p.titulo : "";
  $apr("apr-f-desc").value = p ? p.descricao : "";
  $apr("apr-f-cat").value = p ? p.categoria : "leads";
  $apr("apr-f-pedir").checked = !!(p && p.pedir_leitura);
  $apr("apr-f-reread").checked = true;
  /* "Só gestão" some da lista de quem não enxerga essa categoria: mudar a apresentação de outra pessoa para ela a faria sumir para quem edita (o banco recusa) */
  const gestaoOpt = $apr("apr-f-cat").querySelector('option[value="gestao"]');
  if (gestaoOpt) gestaoOpt.disabled = !(aprCanSeeGestao() || !p || (session && p.created_by === session.id));
  $apr("apr-f-delete").hidden = !(p && aprCanDelete(p));
  $apr("apr-f-save").disabled = false; $apr("apr-f-save").textContent = "Salvar";
  aprFormError(""); aprShowPicked(); aprSyncReread();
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
/* o que o arquivo tem e a tela não desenha igual (avisa quem envia) */
function aprPxNotes(feats) {
  const by = {};
  for (const f of feats) (by[f.kind] = by[f.kind] || new Set()).add(f.slide);
  const where = k => { const a = [...by[k]].sort((x, y) => x - y); return `${a.length === 1 ? "slide" : "slides"} ${a.length > 6 ? `${a.slice(0, 6).join(", ")}…` : a.join(", ")}`; };
  const out = [];
  if (by.chart) out.push(`gráficos (${where("chart")}) aparecem como um quadro de aviso`);
  if (by.diagram) out.push(`SmartArt (${where("diagram")}) pode ficar diferente`);
  if (by.media) out.push(`vídeo e áudio (${where("media")}) não tocam`);
  if (by.other) out.push(`objetos que o CRM não desenha (${where("other")})`);
  if (by.animation) out.push("animações e transições são ignoradas");
  return out;
}
/* só as regras .px-* (o slide é HTML; para virar imagem o CSS viaja dentro do SVG) */
function aprPxCssText() {
  let out = "";
  for (const sh of document.styleSheets) {
    let rules; try { rules = sh.cssRules; } catch (e) { continue; }
    for (const r of rules) if (r.cssText && /\.px-/.test(r.cssText)) out += `${r.cssText}\n`;
  }
  return out;
}
/* sem o desenho do slide (Safari não deixa ler o canvas): cartão com o título */
function aprTitleCover(titulo, W, H) {
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const ctx = c.getContext("2d");
  ctx.fillStyle = (getComputedStyle(document.documentElement).getPropertyValue("--primary-deep") || "").trim() || "#1f4670";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#fff"; ctx.font = "700 40px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  const lines = []; let line = "";
  for (const w of String(titulo || "").split(/\s+/).filter(Boolean)) {
    const t = line ? `${line} ${w}` : w;
    if (line && ctx.measureText(t).width > W - 80) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  const shown = lines.slice(0, 4), lh = 52, y0 = H / 2 - ((shown.length - 1) * lh) / 2;
  shown.forEach((l, i) => ctx.fillText(l, W / 2, y0 + i * lh));
  return new Promise(res => c.toBlob(res, "image/jpeg", 0.85));
}
/* capa = 1º slide: HTML → SVG (foreignObject) → canvas → JPG. As fontes da página não entram no SVG; para uma capa pequena a fonte parecida basta.
   O SVG vai por URL "data:" (por "blob:" o Chrome marca o canvas como contaminado e o toBlob falha). */
async function aprPxCover(dk, titulo) {
  const { w, h } = dk.size, W = 640, H = Math.max(1, Math.round((W * h) / w));
  try {
    const el = await dk.render(0, { inline: true });
    const xhtml = new XMLSerializer().serializeToString(el);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${w} ${h}"><foreignObject x="0" y="0" width="${w}" height="${h}"><div xmlns="http://www.w3.org/1999/xhtml"><style><![CDATA[${aprPxCssText()}]]></style>${xhtml}</div></foreignObject></svg>`;
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error("svg")); img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`; });
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, H);
    ctx.drawImage(img, 0, 0, W, H);
    const blob = await new Promise(res => c.toBlob(res, "image/jpeg", 0.82));   /* canvas "sujo": toBlob lança erro */
    if (blob && blob.size > 1500) return blob;
  } catch (e) { console.warn("Capa do PowerPoint: usando o cartão com o título.", e); }
  return aprTitleCover(titulo, W, H);
}
async function aprInspectPptx(file, titulo) {
  const PX = await aprLoadPptx();
  const dk = await PX.Deck.open(file);
  try { return { pages: dk.count, cover: await aprPxCover(dk, titulo), notes: aprPxNotes(dk.features()) }; }
  finally { dk.dispose(); }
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
  if (apr.saving || apr.pickBusy) return;
  const titulo = $apr("apr-f-titulo").value.trim();
  const descricao = $apr("apr-f-desc").value.trim();
  const categoria = $apr("apr-f-cat").value;
  const cur = apr.editing ? apr.list.find(x => x.id === apr.editing) : null;
  const file = apr.picked;
  const kind = file ? aprKindOf(file) : (cur && cur.file_kind) || "pdf";
  if (!titulo) { aprFormError("Informe o título da apresentação."); return; }
  if (!file && !(cur && cur.file_path)) { aprFormError(aprIsAdm() ? "Escolha o arquivo da apresentação (PDF ou PowerPoint)." : "Escolha o arquivo PDF da apresentação."); return; }
  if ((cur && !aprCanEditItem(cur)) || (kind === "pptx" && !aprIsAdm())) { aprFormError("Só o ADM envia e edita apresentações em PowerPoint."); return; }
  const btn = $apr("apr-f-save");
  apr.saving = true; btn.disabled = true; aprFormError("");
  const uploaded = [];   /* arquivos enviados nesta tentativa (para desfazer se algo falhar) */
  let insertedId = null;
  try {
    let meta = null;
    if (file && kind === "pptx") { if (apr.pickedMeta) meta = apr.pickedMeta; else { btn.textContent = "Lendo o PowerPoint..."; meta = await aprInspectPptx(file, titulo); } }
    else if (file) { btn.textContent = "Lendo o PDF..."; meta = await aprInspectPdf(file); }
    const now = new Date().toISOString();
    const pedir = $apr("apr-f-pedir").checked;
    const base = { titulo, descricao, categoria, pedir_leitura: pedir, updated_by_name: (session && session.name) || "", updated_at: now };
    const id = cur ? cur.id : crypto.randomUUID();
    if (!cur) {
      /* a linha nasce primeiro: o banco só aceita arquivo de uma apresentação que já existe */
      const { error } = await supabase.from("presentations").insert({ ...base, id, file_kind: kind, file_name: file.name, file_size: file.size, page_count: meta.pages, created_by: session.id, created_at: now });
      if (error) throw Object.assign(new Error("insert"), { cause: error });
      insertedId = id;
    }
    const patch = { ...base };
    let removeAfter = [];   /* arquivos antigos que saem depois que a linha é atualizada */
    if (file) {
      btn.textContent = "Enviando...";
      const stamp = Date.now();
      const filePath = `${id}/${stamp}-${aprSafeName(file.name)}`, coverPath = `${id}/capa-${stamp}.jpg`;
      const up = await supabase.storage.from(APR_BUCKET).upload(filePath, file, { contentType: kind === "pptx" ? APR_MIME_PPTX : "application/pdf", upsert: false });
      if (up.error) throw Object.assign(new Error("upload"), { cause: up.error });
      uploaded.push(filePath);
      patch.cover_path = null;
      if (meta.cover) {
        const upc = await supabase.storage.from(APR_BUCKET).upload(coverPath, meta.cover, { contentType: "image/jpeg", upsert: false });
        if (upc.error) console.error("Erro ao enviar a capa:", upc.error); else { uploaded.push(coverPath); patch.cover_path = coverPath; }
      }
      Object.assign(patch, { file_kind: kind, file_path: filePath, file_name: file.name, file_size: file.size, page_count: meta.pages });
      /* arquivo novo de uma apresentação que já pedia leitura: sobe a versão, e todos confirmam de novo (se a gestão deixou marcado) */
      if (cur && cur.pedir_leitura && pedir && $apr("apr-f-reread").checked) patch.leitura_versao = (cur.leitura_versao || 1) + 1;
      if (cur && cur.file_path) {
        if (aprIsPptx(cur) && kind === "pptx") {
          /* PowerPoint por cima de PowerPoint: o anterior vira "versão antiga" (ficam as últimas 5; só o ADM abre) */
          const old = { path: cur.file_path, name: cur.file_name || "", size: cur.file_size || 0, pages: cur.page_count || 0, at: aprStampOf(cur.file_path, cur.updated_at || now) };
          const all = [old, ...aprVersions(cur)];
          patch.versions = all.slice(0, APR_KEEP_VERSIONS);
          removeAfter = [cur.cover_path, ...all.slice(APR_KEEP_VERSIONS).map(v => v.path)];
        } else {
          removeAfter = [cur.file_path, cur.cover_path, ...aprVersions(cur).map(v => v.path)];
          if (aprVersions(cur).length) patch.versions = [];
        }
      }
    }
    btn.textContent = "Salvando...";
    const { data, error } = await supabase.from("presentations").update(patch).eq("id", id).select("id");
    if (error || !data || !data.length) throw Object.assign(new Error("update"), { cause: error });
    insertedId = null;
    /* trocou o arquivo: apaga o antigo (e a capa antiga) só depois de salvar */
    if (removeAfter.length) await aprRemoveFiles(removeAfter);
    $apr("apr-modal-backdrop").classList.remove("open");
    apr.saving = false;
    aprToast(cur ? "Apresentação atualizada" : "Apresentação enviada");
    await renderApresentacoes();
  } catch (e) {
    const viaVerComo = e && e.cause && e.cause.code === "VIEW_AS";   /* "Ver como" do ADM: nada é gravado, e isso não é um erro */
    if (!viaVerComo) console.error("Erro ao salvar apresentação:", e);
    await aprRemoveFiles(uploaded);
    if (insertedId) { try { await supabase.from("presentations").delete().eq("id", insertedId); } catch (e2) { /* sobra uma linha incompleta; aparece como "Envio incompleto" */ } }
    if (!viaVerComo) aprFormError(e && e.message === "upload" ? `Não consegui enviar o ${kind === "pptx" ? "arquivo" : "PDF"}. Confira a conexão e tente de novo.`
      : e && ["insert", "update"].includes(e.message) ? "Não consegui salvar. Confira sua permissão e tente de novo."
      : kind === "pptx" ? aprPptxError(e) : aprPdfError(e));
  } finally {
    apr.saving = false; btn.disabled = false; btn.textContent = "Salvar";
  }
}

async function aprDelete() {
  const p = apr.editing ? apr.list.find(x => x.id === apr.editing) : null;
  if (!p || !aprCanDelete(p) || apr.saving) return;
  if (!confirm(`Excluir a apresentação "${p.titulo}"?\n\n${aprIsPptx(p) ? "O arquivo do PowerPoint, as versões antigas e a capa são apagados" : "O PDF e a capa são apagados"} e ninguém mais consegue abrir. Esta ação não pode ser desfeita.`)) return;
  apr.saving = true;
  try {
    /* os arquivos saem primeiro: depois que a linha some, o banco deixa de reconhecer a pasta */
    const rm = await aprRemoveFiles([p.file_path, p.cover_path, ...aprVersions(p).map(v => v.path)]);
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
