/* Regras e guias — tela com os guias da empresa, separados por ASSUNTO (SECOES, mais abaixo):
   • Comissões e pagamentos: regras de comissão para consultores e influenciadores (regras-conteudo.js, gerado a partir dos guias em PDF).
     Cada papel vê só o seu guia (Consultor → consultores; Influencer → influenciadores). ADM, Gerente, Financeiro e Sócio veem os dois
     e uma aba "Quem já leu" com quem já marcou "Li e concordo" na versão atual.
   • Marca: Manifesto Peregrinos (regras-marca.js), de leitura para todos os colaboradores (o Influencer não vê). Sem "Li e concordo".
     O Manual da marca entra aqui quando for publicado.
   • O seletor de assunto só aparece quando a pessoa tem acesso a mais de um.
   • Números ao vivo: percentuais e mínimo do aluno vêm de get_regras_comissao() (commission_settings), para o
     guia nunca contradizer o que o CRM calcula. Os exemplos continuam fictícios.
   • Link direto: /?guia=<consultor|influenciador|manifesto> abre a tela já naquele guia (script.js: linkDiretoAbrir); o botão
     "🔗 Copiar link" do topo copia esse endereço.
   • Leitura: registrar_leitura_regras() grava por usuário, guia e versão (tabela regras_leituras). Ao subir a versão
     em regras-conteudo.js, o aviso no menu volta para todo mundo. Em "Ver como" nada é gravado.
   • Atalhos: qualquer elemento com data-rg-go="capitulo" (e, opcional, data-rg-guia="influenciador") abre o capítulo.
   • Modo público: guia-influenciadores.html define window.RG_PUBLICO (sem login, só o guia dos influenciadores, com os valores
     reais da parceria em RG_PUBLICO.inf). Nesse modo nada é lido nem gravado no banco. */
(function () {
  "use strict";
  const C = () => window.RG_CONTEUDO || null;
  const $ = id => document.getElementById(id);
  const esc = s => (typeof escapeHtml === "function" ? escapeHtml(String(s == null ? "" : s)) : String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])));
  const norm = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const limpa = s => String(s || "").replace(/\s+/g, " ").trim();
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* sem armazenamento */ } },
  };
  const ICO_BUSCA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';

  const NUMS_PADRAO = { pct: 25, pctAcom: 40, min: 500 };
  const PUB = () => window.RG_PUBLICO || null;       // página pública do guia dos influenciadores (sem login)
  /* valores do influenciador nos exemplos do guia: no CRM são só exemplos; na página pública vêm de RG_PUBLICO.inf */
  const INF_PADRAO = {
    am: 140, pm: 100, partPago: 60,
    notaValor: "Os números abaixo são um exemplo. O valor combinado com você aparece na tela Minhas comissões.",
    nota1: "Exemplo ilustrativo, com valores inventados. O valor não muda se o curso do aluno for mais caro ou mais barato.",
    duvida: "<b>Ficou com dúvida sobre uma comissão específica?</b> Fale com o financeiro e informe o <b>nome do aluno</b>. Assim a resposta sai mais rápido.",
  };
  const est = {
    guia: null, cap: null, aba: "guia", busca: "", pendente: null,
    nums: { ...NUMS_PADRAO }, numsEm: 0,
    lidas: null,                       // { consultor: iso, influenciador: iso } da versão atual; null = ainda não carregado
    leituras: null, lFiltro: "", lQ: "", // aba Leituras (gestão)
    indice: {}, indiceChave: "",
  };

  /* ---------- quem vê o quê ---------- */
  const sess = () => (typeof session !== "undefined" ? session : null);
  const emVisaoComo = () => typeof viewAs !== "undefined" && !!viewAs.active;
  /* Guias com "Li e concordo" e aviso no menu (só os de comissão). Os guias da seção Marca são só de leitura. */
  const GUIAS_COM_LEITURA = ["consultor", "influenciador"];
  /* Assuntos da tela. Para criar um novo (ou acrescentar um guia a um assunto), basta listar aqui o id do guia
     (que precisa existir em RG_CONTEUDO.guias) e dizer quem pode abri-lo em guiasDoUsuario(). */
  const ICO_SEC = {
    comissoes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M14.8 9.2a3 3 0 0 0-2.8-1.7c-1.7 0-3 .9-3 2.2s1.3 1.9 3 2.3 3 1 3 2.3-1.3 2.2-3 2.2a3 3 0 0 1-2.8-1.7M12 6v1.5m0 9V18"/></svg>',
    marca: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m15.8 8.2-2.1 5.5-5.5 2.1 2.1-5.5z"/></svg>',
  };
  const SECOES = [
    { id: "comissoes", rotulo: "Comissões e pagamentos", guias: ["consultor", "influenciador"] },
    { id: "marca", rotulo: "Marca", guias: ["manifesto"] },
  ];
  /* quem enxerga os guias de comissão: Consultor, Influencer, ADM, Gerente, Financeiro e Sócio (as demais funções só veem a Marca) */
  const veComissoes = () => {
    const s = sess();
    if (!s) return false;
    if (["Consultor", "Influencer", "ADM", "Gerente"].includes(s.role)) return true;
    return (typeof hasModuleAccess === "function" && hasModuleAccess(s.role, "financeiro")) || (typeof isSocioSession === "function" && isSocioSession());
  };
  const ehGestor = () => { if (PUB()) return false; const s = sess(); return !!s && veComissoes() && s.role !== "Consultor" && s.role !== "Influencer"; };
  const precisaLer = () => { if (PUB()) return false; const s = sess(); return !!s && (s.role === "Consultor" || s.role === "Influencer") && !emVisaoComo(); };
  function guiasDoUsuario() {
    if (PUB()) return ["influenciador"];
    const s = sess();
    if (!s) return [];
    const out = [];
    if (s.role === "Consultor") out.push("consultor");
    else if (s.role === "Influencer") out.push("influenciador");
    else if (veComissoes()) out.push("consultor", "influenciador");
    /* o manifesto é de uso interno: todos os colaboradores leem; o influenciador (parceiro) não */
    if (s.role !== "Influencer" && C() && C().guias.manifesto) out.push("manifesto");
    return out.filter(g => C() && C().guias[g]);
  }
  /* assuntos que esta pessoa pode abrir, cada um só com os guias a que ela tem acesso */
  function secoesDoUsuario() {
    const meus = guiasDoUsuario();
    return SECOES.map(s => ({ ...s, guias: s.guias.filter(g => meus.includes(g)) })).filter(s => s.guias.length);
  }
  const capsDoGuia = () => (C() && C().guias[est.guia] ? C().guias[est.guia].caps : []);
  /* título do capítulo sem os marcadores [[destaque]] (usado na busca) e com o destaque em laranja (na tela) */
  const h1Texto = h => String(h || "").replace(/\[\[|\]\]/g, "");
  const h1Html = h => String(h || "").replace(/\[\[(.+?)\]\]/g, '<span class="mf-o">$1</span>');

  /* ---------- números ao vivo ---------- */
  const fmtPct = n => String(Math.round(n * 10) / 10).replace(".", ",");
  const eur0 = n => "€ " + Math.round(n).toLocaleString("pt-BR");
  const eur2 = n => (typeof currency === "function" ? currency(n) : "€ " + n.toFixed(2).replace(".", ","));
  function infVars(r1, cl) {
    const inf = { ...INF_PADRAO, ...((PUB() && PUB().inf) || {}) };
    const am = Number(inf.am), pm = Number(inf.pm), tot = 3 * am + 2 * pm;
    const wA = 664 * am / tot, wP = 664 * pm / tot;                          // 5 blocos proporcionais ao valor (3 manhã + 2 tarde)
    const xB = wA + 6, xC = wA + wP + 12, xD = 2 * wA + wP + 18, xE = 2 * wA + 2 * wP + 24;
    const partPago = Number(inf.partPago), partResta = pm - partPago;        // exemplo de pagamento em partes (aluno D, turno da tarde)
    const partW = cl(688 * partPago / pm, 60, 640);
    return {
      infAm: eur2(am), infPm: eur2(pm), infTotal: eur2(tot),
      infNotaValor: inf.notaValor, infNota1: inf.nota1, infDuvida: inf.duvida,
      wA: r1(wA), wP: r1(wP), xB: r1(xB), xC: r1(xC), xD: r1(xD), xE: r1(xE),
      cA: r1(wA / 2), cB: r1(xB + wP / 2), cC: r1(xC + wA / 2), cD: r1(xD + wP / 2), cE: r1(xE + wA / 2),
      partTotal: eur2(pm), partPago: eur2(partPago), partResta: eur2(partResta),
      partW: r1(partW), partWm18: r1(partW - 18), partWh: r1(partW / 2), partRestC: r1((partW + 688) / 2),
      mcLib: eur2(am + partResta), mcRet: eur2(pm + am), mcRec: eur2(partPago + am), mcTot: eur2(tot),   // cartões da tela de exemplo
    };
  }
  function vars() {
    const { pct, pctAcom, min } = est.nums;
    const baseEx = 800, cursoEx = 3000, lucroEx = 150;           // exemplos fictícios dos guias
    const exComN = Math.round(baseEx * pct) / 100;               // comissão do curso: pct% da base de cálculo do exemplo
    const exAcomN = Math.round(lucroEx * pctAcom) / 100;
    const ratio = exComN / cursoEx * 100;                        // % do valor do curso que a comissão representa
    const cl = (v, a, b) => Math.max(a, Math.min(b, v));
    const r1 = n => Math.round(n * 10) / 10;
    const sliceW = cl(688 * exComN / cursoEx, 40, 330);
    const acomW = cl(688 * pctAcom / 100, 60, 640);
    const minW = cl(688 * min / 3000, 40, 600);
    return {
      pct: fmtPct(pct), pctAcom: fmtPct(pctAcom), minE: eur0(min),
      pctCursoR: String(Math.round(ratio)), pctCursoF: fmtPct(ratio),
      exCom: eur2(exComN), exAcom: eur2(exAcomN), exAcomRest: eur2(lucroEx - exAcomN),
      sliceW: r1(sliceW), sliceWm16: r1(sliceW - 16), sliceWh: r1(sliceW / 2), sliceRestC: r1((sliceW + 688) / 2),
      acomW: r1(acomW), acomWm25: r1(acomW - 25), acomWh: r1(acomW / 2), acomRestC: r1((acomW + 688) / 2),
      minW: r1(minW), minWm15: r1(minW - 15), minWh: r1(minW / 2), minWp7: r1(minW + 7), minRestC: r1((minW + 688) / 2),
      ...infVars(r1, cl),
    };
  }
  const aplicar = (html, V) => String(html || "").replace(/\{\{(\w+)\}\}/g, (m, k) => (k in V ? V[k] : ""));

  async function carregarNumeros() {
    if (Date.now() - est.numsEm < 5 * 60 * 1000) return false;
    try {
      const { data, error } = await supabase.rpc("get_regras_comissao");
      est.numsEm = Date.now();
      if (error || !data) return false;
      const n = { pct: Number(data.pct_comissao), pctAcom: Number(data.pct_acomodacao), min: Number(data.min_pago) };
      Object.keys(n).forEach(k => { if (!(n[k] > 0)) n[k] = NUMS_PADRAO[k]; });
      const mudou = JSON.stringify(n) !== JSON.stringify(est.nums);
      est.nums = n;
      return mudou;
    } catch (e) { return false; }
  }

  /* ---------- leitura (Li e concordo) ---------- */
  async function carregarLidas() {
    if (!C() || !precisaLer()) { est.lidas = {}; return false; }
    try {
      const { data, error } = await supabase.from("regras_leituras").select("guia, lido_em").eq("versao", C().versao);
      if (error) return false;
      const m = {};
      (data || []).forEach(r => { m[r.guia] = r.lido_em; });
      const mudou = JSON.stringify(m) !== JSON.stringify(est.lidas || {});
      est.lidas = m;
      return mudou;
    } catch (e) { return false; }
  }
  function atualizarPonto() {
    const dot = $("rg-nav-dot");
    if (!dot) return;
    dot.hidden = !(precisaLer() && est.lidas && guiasDoUsuario().filter(g => GUIAS_COM_LEITURA.includes(g)).some(g => !est.lidas[g]));
  }
  /* chamado pelo script.js depois do login: acende o aviso no menu se ainda não leu a versão atual */
  window.regrasInitBadge = async function () {
    if (!C() || !precisaLer()) return;
    await carregarLidas();
    atualizarPonto();
  };
  async function marcarLido(guia) {
    if (emVisaoComo()) return;
    const btn = document.querySelector(`[data-rg-lido="${guia}"]`);
    if (btn) { btn.disabled = true; btn.textContent = "Registrando…"; }
    try {
      const { error } = await supabase.rpc("registrar_leitura_regras", { p_guia: guia, p_versao: C().versao });
      if (error) throw error;
      est.lidas = { ...(est.lidas || {}), [guia]: new Date().toISOString() };
      atualizarPonto();
      pintar();
    } catch (e) {
      console.error("Registrar leitura das regras:", e);
      alert("Não foi possível registrar agora. Tente de novo em instantes.");
      pintar();
    }
  }

  /* copia o endereço que abre o CRM já neste guia (o login continua obrigatório) */
  async function copiarLinkGuia() {
    const url = `${location.origin}${location.pathname.replace(/index\.html$/, "")}?guia=${encodeURIComponent(est.guia)}`;
    const ok = typeof crmCopiarLink === "function" ? await crmCopiarLink(url) : false;
    if (typeof agendaToast === "function") agendaToast(ok ? "Link copiado. Quem abrir entra no CRM e chega direto neste guia." : "Não consegui copiar o link.");
  }

  /* ---------- datas ---------- */
  const p2 = n => String(n).padStart(2, "0");
  const dmy = iso => { const d = new Date(iso); return `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}`; };
  const dmyHm = iso => { const d = new Date(iso); return `${dmy(iso)} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };

  /* ---------- blocos e busca ---------- */
  /* marca seções, perguntas e termos do glossário com um id estável; devolve o texto de cada um */
  function blocos(container) {
    const lista = [];
    let n = 0;
    container.querySelectorAll(".sec, .q, .gl dt").forEach(el => {
      const id = "b" + (++n);
      el.setAttribute("data-rg-id", id);
      let titulo = "", texto = "";
      if (el.matches(".sec")) {
        if (el.querySelector(".gl")) return;               // glossário: cada termo entra sozinho
        const h = el.querySelector("h2");
        titulo = h ? h.textContent : "";
        texto = el.textContent;
      } else if (el.matches(".q")) {
        const b = el.querySelector(":scope > b"), p = el.querySelector("p");
        titulo = b ? b.textContent : "";
        texto = p ? p.textContent : "";
      } else {
        titulo = el.textContent;
        const dd = el.nextElementSibling;
        texto = dd ? dd.textContent : "";
      }
      lista.push({ id, titulo: limpa(titulo), texto: limpa(texto) });
    });
    return lista;
  }
  function indiceDe(guia) {
    const chave = JSON.stringify(est.nums);
    if (est.indiceChave !== chave) { est.indice = {}; est.indiceChave = chave; }
    if (est.indice[guia]) return est.indice[guia];
    const V = vars(), out = [];
    C().guias[guia].caps.forEach(cap => {
      const tmp = document.createElement("div");
      /* espaço entre blocos para o texto indexado não colar palavras ("RetidaO aluno…") */
      const comEspaco = h => h.replace(/<(\/?)(div|p|td|th|tr|li|dt|dd|h[1-6]|text|section|table|tbody|thead|b|span)\b/g, " <$1$2");
      tmp.innerHTML = `<div class="rg-lead">${comEspaco(aplicar(cap.lead, V))}</div>${comEspaco(aplicar(cap.html, V))}`;
      const lead = limpa(tmp.querySelector(".rg-lead").textContent);
      out.push({ guia, cap: cap.id, capTitulo: cap.titulo, id: "", titulo: limpa(h1Texto(cap.h1)), texto: lead });
      blocos(tmp).forEach(b => out.push({ guia, cap: cap.id, capTitulo: cap.titulo, id: b.id, titulo: b.titulo || cap.titulo, texto: b.texto }));
    });
    out.forEach(e => { e.n = norm(e.titulo + " " + e.texto); e.nt = norm(e.titulo); });
    est.indice[guia] = out;
    return out;
  }
  const termosDe = q => norm(q).split(/\s+/).filter(t => t.length >= 2);
  function buscar(guia, q) {
    const termos = termosDe(q);
    if (!termos.length) return [];
    const res = [];
    indiceDe(guia).forEach(e => {
      if (!termos.every(t => e.n.includes(t))) return;
      let score = 0;
      termos.forEach(t => { score += e.nt.includes(t) ? 4 : 1; });
      if (e.id) score += 1;
      res.push({ e, score });
    });
    res.sort((a, b) => b.score - a.score);
    return res.slice(0, 30);
  }
  /* trecho do texto em volta do primeiro termo, com os termos em destaque */
  function trecho(texto, termos) {
    const nt = norm(texto);
    let pos = -1;
    termos.forEach(t => { const i = nt.indexOf(t); if (i >= 0 && (pos < 0 || i < pos)) pos = i; });
    if (nt.length !== texto.length) pos = -1;               // normalização mudou o tamanho: não alinha
    const ini = Math.max(0, pos < 0 ? 0 : pos - 50), fim = Math.min(texto.length, ini + 190);
    const seg = texto.slice(ini, fim), nseg = norm(seg);
    const marc = [];
    termos.forEach(t => { let i = nseg.indexOf(t); while (i >= 0) { marc.push([i, i + t.length]); i = nseg.indexOf(t, i + t.length); } });
    marc.sort((a, b) => a[0] - b[0]);
    let html = "", cur = 0;
    marc.forEach(([a, b]) => { if (a < cur) return; html += esc(seg.slice(cur, a)) + "<mark>" + esc(seg.slice(a, b)) + "</mark>"; cur = b; });
    html += esc(seg.slice(cur));
    return (ini > 0 ? "…" : "") + html + (fim < texto.length ? "…" : "");
  }

  /* ---------- telas ---------- */
  function lidoHtml(guia, ondeToc) {
    if (!precisaLer() || !GUIAS_COM_LEITURA.includes(guia)) return "";
    const lido = est.lidas && est.lidas[guia];
    if (ondeToc) return `<div class="rg-toc-lido ${lido ? "ok" : ""}">${lido ? "✓ Lido em " + dmy(lido) : "Ainda não marcado como lido"}</div>`;
    const rot = C().rotulo;
    if (lido) return `<div class="rg-lido ok"><b>✓ Você confirmou que leu e concorda, em ${dmy(lido)}.</b><span>Versão de ${esc(rot)}. Se as regras mudarem, o aviso no menu volta.</span></div>`;
    return `<div class="rg-lido"><div><b>Leu e concorda com as regras?</b><span>Marque abaixo. Isso registra para a gestão, com data e horário, que você leu e concorda com a versão de ${esc(rot)} deste guia.</span></div>
      <button type="button" class="btn btn-primary" data-rg-lido="${esc(guia)}">Li e concordo</button></div>`;
  }
  function docHtml() {
    const caps = capsDoGuia();
    const i = Math.max(0, caps.findIndex(c => c.id === est.cap));
    const cap = caps[i], V = vars();
    const toc = caps.map((c, k) => `<button type="button" class="rg-toc-i ${c.id === cap.id ? "on" : ""}" data-rg-cap="${esc(c.id)}"><span class="rg-toc-n">${esc(c.n != null ? c.n : k + 1)}</span><span>${esc(c.titulo)}</span></button>`).join("");
    const ant = caps[i - 1], prox = caps[i + 1];
    const ultimo = i === caps.length - 1;
    return `<div class="rg-layout">
      <nav class="rg-toc" aria-label="Capítulos"><div class="rg-toc-h">Capítulos</div>${toc}${lidoHtml(est.guia, true)}</nav>
      <div class="rg-col">
        <div class="rg-doc" id="rg-doc"><div class="rg-body" id="rg-body">
          <div class="kicker">${cap.kicker}</div><h1>${h1Html(cap.h1)}</h1><p class="lead">${aplicar(cap.lead, V)}</p>${aplicar(cap.html, V)}
        </div></div>
        <div class="rg-pager">
          ${ant ? `<button type="button" class="rg-pg" data-rg-cap="${esc(ant.id)}">‹ <span><small>Anterior</small>${esc(ant.titulo)}</span></button>` : "<span></span>"}
          ${prox ? `<button type="button" class="rg-pg next" data-rg-cap="${esc(prox.id)}"><span><small>Próximo</small>${esc(prox.titulo)}</span> ›</button>` : "<span></span>"}
        </div>
        ${ultimo ? lidoHtml(est.guia, false) : ""}
      </div>
    </div>`;
  }
  function resultadosHtml() {
    const termos = termosDe(est.busca);
    const res = buscar(est.guia, est.busca);
    const cab = `<div class="rg-res-h">${res.length ? `${res.length} resultado${res.length > 1 ? "s" : ""} para <b>“${esc(est.busca.trim())}”</b>` : `Nada encontrado para <b>“${esc(est.busca.trim())}”</b>. Tente outra palavra, por exemplo “retida”, “dia 15” ou “escola”.`}</div>`;
    return `<div class="rg-res">${cab}${res.map(({ e }) => `<button type="button" class="rg-res-i" data-rg-open="${esc(e.cap + "|" + e.id)}">
      <span class="rg-res-cap">${esc(e.capTitulo)}</span><b>${esc(e.titulo)}</b><span class="rg-res-tx">${trecho(e.texto, termos)}</span></button>`).join("")}</div>`;
  }
  function leiturasHtml() {
    const L = est.leituras;
    if (L == null) return '<div class="rg-empty">Carregando…</div>';
    if (L === "erro") return '<div class="rg-empty">Não foi possível carregar as leituras agora.</div>';
    const grupo = g => { const a = L.filter(x => x.guia === g); return { total: a.length, leram: a.filter(x => x.lido_em).length }; };
    const card = (rot, g) => { const s = grupo(g), pc = s.total ? Math.round(s.leram / s.total * 100) : 0;
      return `<div class="rg-lc"><div class="rg-lc-t">${rot}</div><div class="rg-lc-v"><b>${s.leram}</b> de ${s.total} leram</div><div class="rg-lc-bar"><i style="width:${pc}%"></i></div></div>`; };
    const leram = L.filter(x => x.lido_em).length;
    const chip = (v, r, n) => `<button type="button" class="rg-chip ${est.lFiltro === v ? "on" : ""}" data-rg-lfiltro="${v}">${r}<span>${n}</span></button>`;
    return `<div class="rg-leit">
      <p class="rg-leit-info">Versão de <b>${esc(C().rotulo)}</b>. Cada pessoa vê o guia do seu papel e marca “Li e concordo” no fim dele. Quando as regras mudarem, a versão sobe e todos precisam ler de novo.</p>
      <div class="rg-lcards">${card("Consultores", "consultor")}${card("Influenciadores", "influenciador")}</div>
      <div class="rg-ltools"><label class="rg-search rg-search-sm">${ICO_BUSCA}<input type="search" id="rg-lq" placeholder="Buscar pessoa…" value="${esc(est.lQ)}" autocomplete="off"></label>
        <div class="rg-chips">${chip("", "Todos", L.length)}${chip("lidos", "Já leram", leram)}${chip("faltam", "Faltam ler", L.length - leram)}</div></div>
      <div id="rg-ltab">${leiturasTabela()}</div></div>`;
  }
  function leiturasTabela() {
    const L = Array.isArray(est.leituras) ? est.leituras : [];
    const q = norm(est.lQ.trim());
    const lista = L.filter(x => (!q || norm(x.nome + " " + (x.email || "")).includes(q)) &&
      (!est.lFiltro || (est.lFiltro === "lidos" ? !!x.lido_em : !x.lido_em)))
      .sort((a, b) => (a.lido_em ? 1 : 0) - (b.lido_em ? 1 : 0) || String(a.papel).localeCompare(String(b.papel)) || String(a.nome).localeCompare(String(b.nome), "pt-BR"));
    if (!lista.length) return '<div class="rg-empty">Ninguém encontrado com esses filtros.</div>';
    return `<table class="rg-ltable"><thead><tr><th>Pessoa</th><th>Papel</th><th>Situação</th></tr></thead><tbody>${lista.map(x => `<tr>
      <td><b>${esc(x.nome || "—")}</b><div class="rg-mail">${esc(x.email || "")}</div></td>
      <td>${x.papel === "Influencer" ? "Influenciador" : esc(x.papel)}</td>
      <td>${x.lido_em ? `<span class="rg-st ok">✓ Leu em ${dmyHm(x.lido_em)}</span>` : '<span class="rg-st no">Ainda não leu</span>'}</td></tr>`).join("")}</tbody></table>`;
  }

  function esqueleto() {
    const c = C(), secoes = secoesDoUsuario();
    /* assunto aberto: o do guia atual (a aba "Quem já leu" também é de Comissões) */
    const sec = secoes.find(s => s.guias.includes(est.guia)) || secoes[0];
    const gestorComissoes = ehGestor() && sec.id === "comissoes";
    const tabs = [];
    if (sec.guias.length > 1 || gestorComissoes) {
      sec.guias.forEach(g => tabs.push(`<button type="button" class="rg-tab ${est.aba === "guia" && est.guia === g ? "on" : ""}" data-rg-guia="${g}">${esc(c.guias[g].curto)}</button>`));
      if (gestorComissoes) tabs.push(`<button type="button" class="rg-tab ${est.aba === "leituras" ? "on" : ""}" data-rg-aba="leituras">Quem já leu</button>`);
    }
    /* seletor de assunto: só aparece quando a pessoa tem mais de um (ex.: Comissões e Marca) */
    const pilulas = secoes.length > 1
      ? `<div class="rg-secoes" role="tablist" aria-label="Assunto">${secoes.map(s => `<button type="button" class="rg-secao ${s.id === sec.id ? "on" : ""}" role="tab" aria-selected="${s.id === sec.id}" data-rg-secao="${esc(s.id)}">${ICO_SEC[s.id] || ""}<span>${esc(s.rotulo)}</span></button>`).join("")}</div>`
      : "";
    const guia = c.guias[est.guia];
    const sub = est.aba === "leituras" ? "Acompanhamento de leitura dos guias" : esc(guia.titulo);
    const pub = PUB();
    const tituloTela = pub && pub.titulo ? esc(pub.titulo) : "Regras e guias";
    const subTela = pub && pub.subtitulo ? esc(pub.subtitulo) : `${sub} · versão de ${esc(guia.rotulo || c.rotulo)}`;
    return `<div class="rg-wrap">
      <div class="rg-top">
        <div><h2 class="rg-h">${tituloTela}</h2><p class="rg-sub">${subTela}</p>${!pub && est.aba === "guia" ? '<button type="button" class="rg-linkbtn" data-rg-link title="Copiar o link deste guia para o time abrir (precisa entrar no CRM)">🔗 Copiar link deste guia</button>' : ""}</div>
        ${est.aba === "guia" ? `<label class="rg-search">${ICO_BUSCA}<input type="search" id="rg-q" placeholder="${esc(guia.busca || "Buscar nas regras… (ex.: retida, dia 15, escola)")}" value="${esc(est.busca)}" autocomplete="off"></label>` : ""}
      </div>
      ${pilulas}
      ${tabs.length ? `<div class="rg-tabs">${tabs.join("")}</div>` : ""}
      <div id="rg-main"></div>
    </div>`;
  }

  /* ajusta o tamanho do guia (feito para 688 px de largura) à largura disponível; em tela estreita, empilha */
  function ajustarZoom() {
    const doc = $("rg-doc"), body = $("rg-body");
    if (!doc || !body) return;
    body.style.zoom = "";
    const cs = getComputedStyle(doc);
    const w = doc.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const estreito = w < 600;
    doc.classList.toggle("rg-narrow", estreito);
    if (!estreito) body.style.zoom = String(Math.max(0.88, Math.min(1.3, w / 688)));
  }
  function embrulharMocks() {
    document.querySelectorAll('#rg-body .mock, #rg-body svg[viewBox][width="100%"]').forEach(m => {
      if (m.parentElement.classList.contains("rg-xscroll")) return;
      const w = document.createElement("div");
      w.className = "rg-xscroll";
      m.parentNode.insertBefore(w, m);
      w.appendChild(m);
    });
  }
  const rolaTopo = () => { if (PUB()) { window.scrollTo(0, 0); return; } const v = $("view-regras"); if (v) v.scrollTop = 0; };

  function pintar() {
    const main = $("rg-main");
    if (!main) return;
    if (est.aba === "leituras") main.innerHTML = leiturasHtml();
    else if (termosDe(est.busca).length) main.innerHTML = resultadosHtml();
    else {
      main.innerHTML = docHtml();
      blocos($("rg-body"));
      embrulharMocks();
      ajustarZoom();
    }
  }
  function desenharTudo() {
    const root = $("rg-root");
    if (!root) return;
    root.innerHTML = esqueleto();
    pintar();
  }
  function irPara(capId, blocoId) {
    est.aba = "guia"; est.busca = "";
    const q = $("rg-q"); if (q) q.value = "";
    const caps = capsDoGuia();
    if (!caps.some(c => c.id === capId)) capId = caps[0].id;
    est.cap = capId;
    if (!PUB()) store.set("rg-cap-" + est.guia, capId);
    if (document.querySelector(".rg-tab.on[data-rg-aba]")) desenharTudo(); else pintar();
    const el = blocoId ? document.querySelector(`#rg-body [data-rg-id="${blocoId}"]`) : null;
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.add("rg-flash");
      setTimeout(() => el.classList.remove("rg-flash"), 1900);
    } else rolaTopo();
  }
  function trocarGuia(g) {
    est.guia = g; est.aba = "guia"; est.busca = "";
    const salvo = PUB() ? null : store.get("rg-cap-" + g), caps = capsDoGuia();
    est.cap = caps.some(c => c.id === salvo) ? salvo : caps[0].id;
    desenharTudo();
    rolaTopo();
  }
  /* troca de assunto (Comissões e pagamentos ↔ Marca): abre o primeiro guia dele que a pessoa pode ver */
  function trocarSecao(id) {
    const s = secoesDoUsuario().find(x => x.id === id);
    if (s) trocarGuia(s.guias[0]);
  }

  /* ---------- entrada da tela (chamada pelo switchView) ---------- */
  window.renderRegras = function () {
    const root = $("rg-root");
    if (!root) return;
    if (!C()) { root.innerHTML = '<div class="rg-empty">O conteúdo das regras não carregou. Atualize a página.</div>'; return; }
    const guias = guiasDoUsuario();
    if (!guias.length) { root.innerHTML = '<div class="rg-empty">Não há guia de regras para o seu perfil.</div>'; return; }
    const pend = est.pendente; est.pendente = null;
    if (!est.guia || !guias.includes(est.guia)) est.guia = guias[0];
    if (pend && pend.guia && guias.includes(pend.guia)) est.guia = pend.guia;
    /* atalho sem guia (ex.: "Como funciona" em Minhas comissões): se o guia aberto da última vez não tem esse capítulo
       (ex.: o Manifesto), vai para o guia que tem */
    if (pend && !pend.guia && !(C().guias[est.guia].caps || []).some(c => c.id === pend.cap)) {
      const alvo = guias.find(g => C().guias[g].caps.some(c => c.id === pend.cap));
      if (alvo) est.guia = alvo;
    }
    est.aba = "guia"; est.busca = "";
    const caps = capsDoGuia(), salvo = PUB() ? null : store.get("rg-cap-" + est.guia);
    est.cap = pend && caps.some(c => c.id === pend.cap) ? pend.cap : (caps.some(c => c.id === est.cap) ? est.cap : (caps.some(c => c.id === salvo) ? salvo : caps[0].id));
    desenharTudo();
    rolaTopo();
    if (PUB()) return;                       // página pública: sem login, sem banco
    /* em segundo plano: números ao vivo e estado de leitura; só redesenha se algo mudou */
    Promise.all([carregarNumeros(), carregarLidas()]).then(res => {
      atualizarPonto();
      if (typeof currentView !== "undefined" && currentView === "regras" && (res[0] || res[1]) && est.aba === "guia" && !termosDe(est.busca).length) {
        const v = $("view-regras"), y = v ? v.scrollTop : 0;
        pintar();
        if (v) v.scrollTop = y;
      }
    });
  };
  /* abre um capítulo de qualquer lugar do sistema */
  window.regrasIr = function (cap, guia) {
    est.pendente = { cap, guia };
    if (typeof switchView === "function") switchView("regras");
  };

  /* ---------- eventos ---------- */
  document.addEventListener("click", ev => {
    const go = ev.target.closest("[data-rg-go]");
    if (go) { ev.preventDefault(); window.regrasIr(go.getAttribute("data-rg-go"), go.getAttribute("data-rg-guia") || undefined); return; }
    const root = $("rg-root");
    if (!root || !root.contains(ev.target)) return;
    const t = ev.target.closest("[data-rg-secao],[data-rg-guia],[data-rg-aba],[data-rg-cap],[data-rg-open],[data-rg-lido],[data-rg-lfiltro],[data-rg-link]");
    if (!t) return;
    if (t.hasAttribute("data-rg-secao")) trocarSecao(t.getAttribute("data-rg-secao"));
    else if (t.hasAttribute("data-rg-guia")) trocarGuia(t.getAttribute("data-rg-guia"));
    else if (t.hasAttribute("data-rg-aba")) {
      est.aba = "leituras"; est.busca = ""; est.leituras = null; desenharTudo();
      supabase.rpc("get_leituras_regras", { p_versao: C().versao }).then(({ data, error }) => {
        est.leituras = error ? "erro" : (data || []);
        if (est.aba === "leituras") pintar();
      });
    }
    else if (t.hasAttribute("data-rg-cap")) irPara(t.getAttribute("data-rg-cap"), "");
    else if (t.hasAttribute("data-rg-open")) { const [c, b] = t.getAttribute("data-rg-open").split("|"); irPara(c, b); }
    else if (t.hasAttribute("data-rg-lido")) marcarLido(t.getAttribute("data-rg-lido"));
    else if (t.hasAttribute("data-rg-link")) copiarLinkGuia();
    else if (t.hasAttribute("data-rg-lfiltro")) { est.lFiltro = est.lFiltro === t.getAttribute("data-rg-lfiltro") ? "" : t.getAttribute("data-rg-lfiltro"); pintar(); }
  });
  let tBusca = null;
  document.addEventListener("input", ev => {
    if (ev.target.id === "rg-q") {
      est.busca = ev.target.value;
      clearTimeout(tBusca);
      tBusca = setTimeout(() => { pintar(); }, 140);
    } else if (ev.target.id === "rg-lq") {
      est.lQ = ev.target.value;
      const tab = $("rg-ltab");
      if (tab) tab.innerHTML = leiturasTabela();
    }
  });
  document.addEventListener("keydown", ev => {
    if (ev.key === "Escape" && ev.target.id === "rg-q" && est.busca) { est.busca = ""; ev.target.value = ""; pintar(); }
  });
  let tRes = null;
  window.addEventListener("resize", () => { clearTimeout(tRes); tRes = setTimeout(ajustarZoom, 120); });

  /* os ícones dos guias (símbolos SVG) entram uma vez no documento */
  function injetarIcones() {
    if (!C() || $("rg-icones")) return;
    const d = document.createElement("div");
    d.id = "rg-icones";
    d.style.cssText = "position:absolute;width:0;height:0;overflow:hidden";
    d.innerHTML = C().icones;
    document.body.appendChild(d);
  }
  injetarIcones();
})();
