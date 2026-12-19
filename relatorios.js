/* ============================================================
   RELATÓRIOS — tela para montar consultas personalizadas.
   Fluxo: escolher o ASSUNTO (vendas, leads, comissões…) → marcar o PERÍODO, quantos FILTROS quiser e as COLUNAS
   que interessam → opcionalmente AGRUPAR e CALCULAR (soma, média, CAC…) → ver o resultado, exportar e SALVAR.
   • Os dados são os que o CRM já carregou (relatorios-dados.js); "Atualizar dados" busca de novo no banco.
   • As contas ficam em relatorios-motor.js (testável sem tela).
   • Relatórios salvos: tabela relatorios_salvos (migração 163), compartilhados por quem acessa o Financeiro.
   • Quem abre: ADM, Sócio e quem tem acesso ao módulo Financeiro (script.js › canAccessView).
   Depende de relatorios-motor.js, relatorios-dados.js e de script.js (session, supabase, loaders dos dados).
   ============================================================ */
(function () {
  "use strict";
  const RM = () => window.RelMotor, RD = () => window.RelDados;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* sem armazenamento: só não lembra */ } },
  };
  const LS_KEY = "rel-estado-v1";
  const sess = () => (typeof session !== "undefined" ? session : null);
  const podeSalvar = () => { const s = sess(); return !!s && typeof hasModuleAccess === "function" && hasModuleAccess(s.role, "financeiro"); };
  const copia = o => JSON.parse(JSON.stringify(o));

  /* ---------- modelos prontos ---------- */
  const MODELOS = [
    { id: "m1", titulo: "Comissões pagas (lista)", desc: "Todas as comissões de consultor já pagas no ano. Acrescente os filtros Consultor e Escola para fechar o que precisa.",
      cfg: { base: "com_consultor", periodo: { campo: "pago_em", preset: "este_ano" }, filtros: [{ campo: "status", op: "em", v: ["Pago"] }], colunas: ["consultor", "cliente", "escola", "tipo", "valor", "pago_em"] } },
    { id: "m2", titulo: "Comissões pagas por consultor", desc: "Quanto cada consultor recebeu de comissão no ano.",
      cfg: { base: "com_consultor", periodo: { campo: "pago_em", preset: "este_ano" }, filtros: [{ campo: "status", op: "em", v: ["Pago"] }], agrupar: [{ campo: "consultor" }], metricas: [{ campo: "*", agg: "contagem" }, { campo: "valor", agg: "soma" }] } },
    { id: "m3", titulo: "Comissões a pagar já liberadas", desc: "O que já pode ser pago hoje, por consultor.",
      cfg: { base: "com_consultor", filtros: [{ campo: "paga", op: "nao" }, { campo: "liberada", op: "sim" }], colunas: ["consultor", "cliente", "escola", "tipo", "valor", "data_venda"], ordenar: { col: "consultor", dir: "asc" } } },
    { id: "m4", titulo: "Funil por origem / influenciador", desc: "Para cada origem: quantos leads entraram, quantos fecharam, quanto venderam, lucro e comissões.",
      cfg: { base: "leads", periodo: { campo: "criado_em", preset: "tudo" }, agrupar: [{ campo: "origem" }],
        metricas: [{ campo: "*", agg: "contagem" }, { campo: "vendeu", agg: "verdadeiros" }, { derivada: "conversao" }, { campo: "valor_venda", agg: "soma" }, { campo: "lucro_peregrino", agg: "soma" }, { campo: "comissao_influenciador", agg: "soma" }, { campo: "comissao_consultor", agg: "soma" }] } },
    { id: "m5", titulo: "CAC por campanha e mês", desc: "Investido, leads, vendas e custo por venda (CAC) de cada campanha, mês a mês. Informe a campanha ao lançar o tráfego pago.",
      cfg: { base: "marketing", periodo: { campo: "mes", preset: "este_ano" }, agrupar: [{ campo: "origem" }, { campo: "mes", gran: "mes" }],
        metricas: [{ campo: "gasto", agg: "soma" }, { campo: "leads", agg: "soma" }, { campo: "vendas", agg: "soma" }, { derivada: "cac" }, { derivada: "cpl" }] } },
    { id: "m6", titulo: "CAC geral por mês", desc: "O custo de adquirir cada cliente, mês a mês (com e sem comissões).",
      cfg: { base: "marketing", periodo: { campo: "mes", preset: "este_ano" }, agrupar: [{ campo: "mes", gran: "mes" }],
        metricas: [{ campo: "gasto", agg: "soma" }, { campo: "vendas", agg: "soma" }, { derivada: "cac" }, { derivada: "cac_completo" }, { campo: "lucro", agg: "soma" }] } },
    { id: "m7", titulo: "Vendas por consultor", desc: "Quantidade, valor, ticket médio e lucro de cada consultor.",
      cfg: { base: "vendas", periodo: { campo: "fechado_em", preset: "este_ano" }, agrupar: [{ campo: "consultor" }],
        metricas: [{ campo: "*", agg: "contagem" }, { campo: "valor_negocio", agg: "soma" }, { derivada: "ticket" }, { campo: "lucro_peregrino", agg: "soma" }] } },
    { id: "m8", titulo: "Vendas por escola", desc: "Quanto cada escola trouxe de vendas e de lucro.",
      cfg: { base: "vendas", periodo: { campo: "fechado_em", preset: "este_ano" }, agrupar: [{ campo: "escola" }],
        metricas: [{ campo: "*", agg: "contagem" }, { campo: "valor_negocio", agg: "soma" }, { campo: "comissao_escola", agg: "soma" }, { campo: "lucro_peregrino", agg: "soma" }] } },
    { id: "m9", titulo: "Vendas e lucro por mês", desc: "Evolução mensal de vendas, valor e lucro.",
      cfg: { base: "vendas", periodo: { campo: "fechado_em", preset: "este_ano" }, agrupar: [{ campo: "fechado_em", gran: "mes" }],
        metricas: [{ campo: "*", agg: "contagem" }, { campo: "valor_negocio", agg: "soma" }, { campo: "lucro_peregrino", agg: "soma" }] } },
    { id: "m10", titulo: "Parcelas atrasadas", desc: "Quem está devendo, quanto e há quantos dias.",
      cfg: { base: "parcelas", filtros: [{ campo: "atrasada", op: "sim" }], colunas: ["cliente", "parcela", "valor", "vencimento", "dias_atraso", "consultor", "escola"], ordenar: { col: "dias_atraso", dir: "desc" } } },
    { id: "m11", titulo: "Recebimentos por mês", desc: "Quanto os clientes pagaram em cada mês.",
      cfg: { base: "parcelas", periodo: { campo: "pago_em", preset: "este_ano" }, filtros: [{ campo: "pago", op: "sim" }], agrupar: [{ campo: "pago_em", gran: "mes" }], metricas: [{ campo: "*", agg: "contagem" }, { campo: "valor", agg: "soma" }] } },
    { id: "m12", titulo: "Despesas por categoria", desc: "Para onde foi o dinheiro no ano (inclui comissões pagas).",
      cfg: { base: "despesas", periodo: { campo: "vencimento", preset: "este_ano" }, agrupar: [{ campo: "categoria" }], metricas: [{ campo: "*", agg: "contagem" }, { campo: "valor", agg: "soma" }] } },
    { id: "m13", titulo: "O que cada escola deve de comissão", desc: "Comissões das escolas ainda não recebidas.",
      cfg: { base: "com_escola", filtros: [{ campo: "recebida", op: "nao" }], agrupar: [{ campo: "escola" }], metricas: [{ campo: "*", agg: "contagem" }, { campo: "valor_a_receber", agg: "soma" }] } },
    { id: "m14", titulo: "Leads por consultor (30 dias)", desc: "Quantos leads cada consultor recebeu nos últimos 30 dias e quantos fecharam.",
      cfg: { base: "leads", periodo: { campo: "criado_em", preset: "30d" }, agrupar: [{ campo: "consultor" }], metricas: [{ campo: "*", agg: "contagem" }, { campo: "vendeu", agg: "verdadeiros" }, { derivada: "conversao" }] } },
  ];

  /* ---------- estado ---------- */
  const est = {
    cfg: null, nome: "", salvoId: null, salvos: null, limite: 200,
    colQ: "", abertos: new Set(), msQ: "", mCampo: "*", mAgg: "soma",
    atualizando: false, atualizadoEm: Date.now(), pronto: false, montou: false,
  };
  const ds = () => RD().assunto(est.cfg.base);
  const linhasBase = () => RD().linhas(est.cfg.base);

  function cfgPadrao(base) {
    const d = RD().assunto(base);
    return { v: 1, base, periodo: { campo: d.periodoPadrao, preset: "tudo", de: "", ate: "" }, filtros: [], colunas: d.colunasPadrao.slice(), agrupar: [], metricas: [], ordenar: null };
  }
  function normalizarCfg(c) {
    const base = c && RD().assunto(c.base) ? c.base : "vendas";
    const pad = cfgPadrao(base);
    const out = Object.assign(pad, c ? copia(c) : {});
    out.base = base; out.v = 1;
    ["filtros", "colunas", "agrupar", "metricas"].forEach(k => { if (!Array.isArray(out[k])) out[k] = pad[k]; });
    out.periodo = Object.assign({ campo: "", preset: "tudo", de: "", ate: "" }, out.periodo && typeof out.periodo === "object" ? out.periodo : {});
    const d = RD().assunto(base);
    if (!d.campoPorId[out.periodo.campo]) out.periodo.campo = d.periodoPadrao;
    if (!out.colunas.length) out.colunas = d.colunasPadrao.slice();
    if (c && !c.colunas) out.colunas = d.colunasPadrao.slice();
    return out;
  }
  function guardar() { store.set(LS_KEY, JSON.stringify({ cfg: est.cfg, nome: est.nome, salvoId: est.salvoId })); }
  function restaurar() {
    try {
      const o = JSON.parse(store.get(LS_KEY) || "null");
      if (o && o.cfg) { est.cfg = normalizarCfg(o.cfg); est.nome = o.nome || ""; est.salvoId = o.salvoId || null; return; }
    } catch (e) { /* estado antigo ilegível: começa do zero */ }
    est.cfg = cfgPadrao("vendas");
  }

  /* ---------- listas de campos ---------- */
  const visiveis = d => d.campos.filter(c => !c.oculto);
  const PODE_AGRUPAR = ["lista", "texto", "bool", "data"];
  function optgroups(campos, selecionado) {
    const grupos = [];
    campos.forEach(c => { let g = grupos.find(x => x.nome === c.grupo); if (!g) { g = { nome: c.grupo, itens: [] }; grupos.push(g); } g.itens.push(c); });
    return grupos.map(g => `<optgroup label="${esc(g.nome)}">${g.itens.map(c => `<option value="${esc(c.id)}"${c.id === selecionado ? " selected" : ""}>${esc(c.label)}</option>`).join("")}</optgroup>`).join("");
  }
  const rotuloAgg = a => (RM().AGREGACOES.find(x => x.id === a) || { rotulo: a }).rotulo;
  function aggsDoTipo(tipo) {
    if (tipo === "bool") return ["verdadeiros", "pct_verdadeiros"];
    if (tipo === "moeda" || tipo === "numero" || tipo === "percent") return ["soma", "media", "min", "max"];
    if (tipo === "data") return ["min", "max", "distintos"];
    return ["distintos"];
  }

  /* ---------- builder (coluna da esquerda) ---------- */
  function periodoHtml() {
    const d = ds(), per = est.cfg.periodo;
    const datas = visiveis(d).filter(c => c.tipo === "data");
    const { de, ate } = RM().resolverPeriodo(per);
    const dica = !de && !ate ? "Sem limite de datas: entram todos os registros." : de && ate ? `De ${RM().dmy(de)} até ${RM().dmy(ate)}.` : de ? `A partir de ${RM().dmy(de)}.` : `Até ${RM().dmy(ate)}.`;
    return `<label class="rel-lbl">Considerar a data de
        <select data-rel="per-campo">${optgroups(datas, per.campo)}</select></label>
      <div class="rel-chips">${RM().PERIODOS.map(p => `<button type="button" class="rel-chip${p.id === per.preset ? " on" : ""}" data-rel="per-preset" data-v="${p.id}">${esc(p.rotulo)}</button>`).join("")}</div>
      ${per.preset === "custom" ? `<div class="rel-row2"><label class="rel-lbl">De<input type="date" data-rel="per-de" value="${esc(per.de || "")}"></label><label class="rel-lbl">Até<input type="date" data-rel="per-ate" value="${esc(per.ate || "")}"></label></div>` : ""}
      <p class="rel-hint">${dica}</p>`;
  }
  function valorFiltroHtml(f, def, op, i) {
    if (op.n === 0) return "";
    if (op.n === "lista") {
      const n = (f.v || []).length;
      const txt = n === 0 ? "Escolher…" : n === 1 ? esc(f.v[0]) : `${n} selecionados`;
      return `<button type="button" class="rel-ms${n ? "" : " vazio"}" data-rel="f-ms" data-i="${i}">${txt}<span>▾</span></button>`;
    }
    const tipoIn = def.tipo === "data" ? "date" : def.tipo === "texto" ? "text" : "number";
    const step = def.tipo === "moeda" || def.tipo === "percent" ? "0.01" : "any";
    const um = k => `<input type="${tipoIn}" step="${step}" data-rel="f-val" data-i="${i}" data-k="${k}" value="${esc(f[k] == null ? "" : f[k])}" placeholder="${def.tipo === "texto" ? "digite…" : ""}">`;
    return `<div class="rel-vals">${op.n === 1 ? um("v") : `${um("v")}<span class="rel-e">e</span>${um("v2")}`}</div>`;
  }
  function filtroHtml(f, i) {
    const d = ds(), def = d.campoPorId[f.campo];
    if (!def) return `<div class="rel-f rel-f-inc"><div class="rel-f-h"><span class="rel-f-nome">Campo "${esc(f.campo)}" não existe neste assunto</span><button type="button" class="rel-x" data-rel="f-del" data-i="${i}" title="Remover filtro">✕</button></div></div>`;
    const ops = RM().operadoresDe(def.tipo);
    const op = RM().defOp(def.tipo, f.op) || ops[0];
    const ok = RM().filtroCompleto(Object.assign({}, f, { op: op.id }), def.tipo);
    return `<div class="rel-f${ok ? "" : " rel-f-inc"}">
      <div class="rel-f-h"><span class="rel-f-nome" title="${esc(def.ajuda || "")}">${esc(def.label)}</span><button type="button" class="rel-x" data-rel="f-del" data-i="${i}" title="Remover filtro">✕</button></div>
      <div class="rel-f-b"><select data-rel="f-op" data-i="${i}">${ops.map(o => `<option value="${o.id}"${o.id === op.id ? " selected" : ""}>${esc(o.rotulo)}</option>`).join("")}</select>${valorFiltroHtml(f, def, op, i)}</div>
      ${ok ? "" : '<p class="rel-hint rel-hint-warn">Falta o valor: este filtro ainda não está valendo.</p>'}
    </div>`;
  }
  /* atualiza só o aviso "falta o valor" de um filtro, sem refazer a tela (para não perder o foco ao digitar) */
  function marcarFiltro(i) {
    const f = est.cfg.filtros[i], def = f && ds().campoPorId[f.campo];
    const el = document.querySelectorAll("#rel-builder .rel-fs .rel-f")[i];
    if (!el || !def) return;
    const ok = RM().filtroCompleto(f, def.tipo);
    el.classList.toggle("rel-f-inc", !ok);
    let aviso = el.querySelector(".rel-hint-warn");
    if (ok && aviso) aviso.remove();
    if (!ok && !aviso) { aviso = document.createElement("p"); aviso.className = "rel-hint rel-hint-warn"; aviso.textContent = "Falta o valor: este filtro ainda não está valendo."; el.appendChild(aviso); }
  }
  function colunasHtml() {
    const d = ds(), q = RM().norm(est.colQ), sel = new Set(est.cfg.colunas);
    const grupos = [];
    visiveis(d).forEach(c => { let g = grupos.find(x => x.nome === c.grupo); if (!g) { g = { nome: c.grupo, itens: [] }; grupos.push(g); } g.itens.push(c); });
    const blocos = grupos.map(g => {
      const itens = g.itens.filter(c => !q || RM().norm(c.label).includes(q));
      if (!itens.length) return "";
      const nSel = g.itens.filter(c => sel.has(c.id)).length;
      const aberto = q || est.abertos.has(g.nome) || nSel > 0 && est.abertos.has("*" + g.nome);
      return `<details class="rel-grp" data-g="${esc(g.nome)}"${aberto ? " open" : ""}><summary>${esc(g.nome)} <small>${nSel}/${g.itens.length}</small></summary>
        ${itens.map(c => `<label class="rel-ck" title="${esc(c.ajuda || "")}"><input type="checkbox" data-rel="col" data-c="${esc(c.id)}"${sel.has(c.id) ? " checked" : ""}><span>${esc(c.label)}</span></label>`).join("")}</details>`;
    }).join("");
    return `<div class="rel-cols-t"><input type="search" data-rel="col-q" placeholder="Buscar campo…" value="${esc(est.colQ)}" autocomplete="off">
      <button type="button" class="rel-link" data-rel="col-padrao">Padrão</button><button type="button" class="rel-link" data-rel="col-limpar">Nenhuma</button></div>
      <div class="rel-cols">${blocos || '<p class="rel-hint">Nenhum campo com esse nome.</p>'}</div>`;
  }
  function resumoHtml() {
    const d = ds(), cfg = est.cfg;
    const grupos = cfg.agrupar.map((g, i) => {
      const def = d.campoPorId[g.campo];
      if (!def) return "";
      const gran = def.tipo === "data" ? `<select data-rel="g-gran" data-i="${i}">${RM().GRANULARIDADES.map(x => `<option value="${x.id}"${(g.gran || "mes") === x.id ? " selected" : ""}>${x.rotulo}</option>`).join("")}</select>` : "";
      return `<span class="rel-tag">${esc(def.label)}${gran}<button type="button" class="rel-x" data-rel="g-del" data-i="${i}" title="Remover">✕</button></span>`;
    }).join("");
    const metricas = cfg.metricas.map((m, i) => `<span class="rel-tag rel-tag-m">${esc(RM().descreverMetrica(m, d).label)}<button type="button" class="rel-x" data-rel="m-del" data-i="${i}" title="Remover">✕</button></span>`).join("");
    const agrupaveis = visiveis(d).filter(c => PODE_AGRUPAR.includes(c.tipo));
    /* escolha do cálculo: Quantidade de linhas, fórmulas prontas ou um campo (+ o tipo de conta) */
    const derivadas = Object.entries(d.derivadas || {});
    const cm = est.mCampo;
    const defM = d.campoPorId[cm];
    const precisaAgg = !!defM;
    const aggs = defM ? aggsDoTipo(defM.tipo) : [];
    if (defM && !aggs.includes(est.mAgg)) est.mAgg = aggs[0];
    return `<div class="rel-sub">Agrupar por <small>(uma linha para cada valor)</small></div>
      <div class="rel-tags">${grupos || '<span class="rel-hint">Nenhum: o resultado é uma lista.</span>'}</div>
      <select data-rel="g-add"><option value="">+ Agrupar por…</option>${optgroups(agrupaveis, "")}</select>
      <div class="rel-sub">Calcular <small>(soma, média, quantidade, custo por venda…)</small></div>
      <div class="rel-tags">${metricas || '<span class="rel-hint">Nenhum cálculo.</span>'}</div>
      <div class="rel-madd">
        <select data-rel="m-campo">
          <option value="*"${cm === "*" ? " selected" : ""}>Quantidade de linhas</option>
          ${derivadas.length ? `<optgroup label="Fórmulas prontas">${derivadas.map(([id, x]) => `<option value="d:${id}"${cm === "d:" + id ? " selected" : ""}>${esc(x.rotulo)}</option>`).join("")}</optgroup>` : ""}
          ${optgroups(visiveis(d), cm)}
        </select>
        ${precisaAgg ? `<select data-rel="m-agg">${aggs.map(a => `<option value="${a}"${a === est.mAgg ? " selected" : ""}>${esc(rotuloAgg(a))}</option>`).join("")}</select>` : ""}
        <button type="button" class="rel-btn rel-btn-sm" data-rel="m-add">Adicionar</button>
      </div>`;
  }
  function filtrosHtml() {
    const d = ds(), cfg = est.cfg;
    return `<div class="rel-fs">${cfg.filtros.map(filtroHtml).join("") || '<p class="rel-hint">Nenhum filtro: entram todos os registros do período.</p>'}</div>
      <select data-rel="f-add"><option value="">+ Adicionar filtro…</option>${optgroups(visiveis(d), "")}</select>`;
  }
  function pintarBuilder() {
    const el = $("rel-builder");
    if (!el) return;
    const d = ds(), cfg = est.cfg;
    const modoResumo = cfg.agrupar.length > 0 || cfg.metricas.length > 0;
    el.innerHTML = `
      <section class="rel-card"><h3><span class="rel-n">1</span>Assunto</h3>
        <select data-rel="base">${RD().lista().map(a => `<option value="${a.id}"${a.id === cfg.base ? " selected" : ""}>${esc(a.label)}</option>`).join("")}</select>
        <p class="rel-desc">${esc(d.descricao)}</p></section>
      <section class="rel-card"><h3><span class="rel-n">2</span>Período</h3>${periodoHtml()}</section>
      <section class="rel-card"><h3><span class="rel-n">3</span>Filtros <small>${cfg.filtros.length ? cfg.filtros.length + " ativo" + (cfg.filtros.length > 1 ? "s" : "") : "quantos quiser"}</small></h3>${filtrosHtml()}</section>
      <section class="rel-card"><h3><span class="rel-n">4</span>O que mostrar <small>${modoResumo ? "só na lista detalhada" : cfg.colunas.length + " coluna" + (cfg.colunas.length === 1 ? "" : "s")}</small></h3>${colunasHtml()}</section>
      <section class="rel-card"><h3><span class="rel-n">5</span>Agrupar e calcular <small>${modoResumo ? "resumo" : "opcional"}</small></h3>${resumoHtml()}</section>`;
  }

  /* ---------- resultado ---------- */
  const rotuloValor = (f, def) => {
    const op = RM().defOp(def.tipo, f.op); if (!op) return "";
    const fmt = v => RM().formatar(v, def.tipo === "texto" || def.tipo === "lista" ? "texto" : def.tipo);
    if (op.n === 0) return op.rotulo;
    if (op.n === "lista") { const v = f.v || []; return `${op.rotulo} ${v.slice(0, 3).join(", ")}${v.length > 3 ? ` +${v.length - 3}` : ""}`; }
    const tem = x => x !== null && x !== undefined && x !== "";
    if (op.n === 2) return tem(f.v) && tem(f.v2) ? `entre ${fmt(f.v)} e ${fmt(f.v2)}` : tem(f.v) ? `a partir de ${fmt(f.v)}` : `até ${fmt(f.v2)}`;
    return `${op.rotulo} ${fmt(f.v)}`;
  };
  function chipsDoResultado(res) {
    const d = ds(), cfg = est.cfg, out = [];
    const { de, ate } = RM().resolverPeriodo(cfg.periodo);
    const pc = d.campoPorId[cfg.periodo.campo];
    if ((de || ate) && pc) out.push(`${pc.label}: ${de ? RM().dmy(de) : "…"} a ${ate ? RM().dmy(ate) : "…"}`);
    cfg.filtros.forEach(f => { const def = d.campoPorId[f.campo]; if (def && RM().filtroCompleto(f, def.tipo)) out.push(`${def.label} ${rotuloValor(f, def)}`); });
    return out;
  }
  function celula(col, v, r) {
    const txt = RM().formatar(v, col.tipo);
    if (col.id === "cliente" && r._lead && typeof leadLink === "function") return leadLink(r._lead, v);
    return esc(txt);
  }
  const ehNum = t => t === "moeda" || t === "numero" || t === "percent";
  function tabelaHtml(res) {
    const cfg = est.cfg;
    const ord = cfg.ordenar || {};
    const th = res.colunas.map(c => `<th class="${ehNum(c.tipo) ? "r " : ""}${ord.col === c.id ? "ord" : ""}" data-rel="ordenar" data-c="${esc(c.id)}" title="${esc(c.label)} — clique para ordenar">${esc(c.label)}<span>${ord.col === c.id ? (ord.dir === "desc" ? " ▼" : " ▲") : ""}</span></th>`).join("");
    const visiveisL = res.linhas.slice(0, est.limite);
    const tr = visiveisL.map(r => `<tr>${res.colunas.map(c => `<td class="${ehNum(c.tipo) ? "r" : ""}${r[c.id] == null || r[c.id] === "" ? " vz" : ""}">${celula(c, r[c.id], r)}</td>`).join("")}</tr>`).join("");
    let tot = "";
    if (res.total && res.linhas.length) {
      tot = `<tr class="rel-total">${res.colunas.map((c, i) => `<td class="${ehNum(c.tipo) ? "r" : ""}">${c.id in res.total ? esc(RM().formatar(res.total[c.id], c.tipo)) : (i === 0 ? (res.modo === "resumo" ? "Total geral" : "Total") : "")}</td>`).join("")}</tr>`;
    }
    const mais = res.linhas.length > est.limite ? `<div class="rel-mais"><span>Mostrando ${est.limite.toLocaleString("pt-BR")} de ${res.linhas.length.toLocaleString("pt-BR")} linhas.</span> <button type="button" class="rel-btn rel-btn-sm" data-rel="mais">Mostrar mais</button> <span class="rel-hint">A exportação leva todas.</span></div>` : "";
    return `<div class="rel-tw"><table class="rel-tab"><thead><tr>${th}</tr></thead><tbody>${tr}</tbody><tfoot>${tot}</tfoot></table></div>${mais}`;
  }
  function kpisHtml(res) {
    if (res.modo !== "lista" || !res.total) return "";
    const cols = res.colunas.filter(c => c.tipo === "moeda" && c.id in res.total).slice(0, 4);
    if (!cols.length) return "";
    return `<div class="rel-kpis">${cols.map(c => `<div class="rel-kpi"><span>${esc(c.label)}</span><b>${esc(RM().formatar(res.total[c.id], c.tipo))}</b></div>`).join("")}</div>`;
  }
  let ultimoRes = null;
  function pintarResultado() {
    const el = $("rel-result");
    if (!el) return;
    let res;
    try { res = RM().executar(ds(), linhasBase(), est.cfg, new Date()); }
    catch (e) { console.error("Relatório:", e); el.innerHTML = `<div class="rel-vazio">Não foi possível montar este relatório (${esc(e.message)}).</div>`; return; }
    ultimoRes = res;
    const d = ds(), chips = chipsDoResultado(res);
    const salvoAtual = est.salvoId && est.salvos ? est.salvos.find(s => s.id === est.salvoId) : null;
    const salvar = podeSalvar() ? `<div class="rel-save"><input type="text" data-rel="nome" placeholder="Nome do relatório (para salvar)" value="${esc(est.nome)}" maxlength="120">
        <button type="button" class="rel-btn rel-btn-sm rel-btn-p" data-rel="salvar">${salvoAtual ? "Salvar alterações" : "Salvar relatório"}</button>
        ${salvoAtual ? `<button type="button" class="rel-btn rel-btn-sm" data-rel="salvar-novo">Salvar como novo</button>` : ""}</div>` : "";
    const aviso = res.avisos.length ? `<div class="rel-aviso">${res.avisos.map(esc).join("<br>")}</div>` : "";
    const vazio = res.nTotal === 0 ? "Ainda não há dados neste assunto." : "Nenhum registro com esses filtros. Tente ampliar o período ou tirar algum filtro.";
    el.innerHTML = `
      <div class="rel-rh">
        <div><h3>${esc(est.nome || d.label)}</h3>
          <p>${res.modo === "resumo" ? `Resumo · ${res.linhas.length.toLocaleString("pt-BR")} linha${res.linhas.length === 1 ? "" : "s"}` : `Lista · ${res.nFiltradas.toLocaleString("pt-BR")} de ${res.nTotal.toLocaleString("pt-BR")} registros`} · ${esc(d.label)}</p></div>
        <div class="rel-exp"><button type="button" class="rel-btn rel-btn-sm" data-rel="csv"${res.linhas.length ? "" : " disabled"}>Exportar CSV</button><button type="button" class="rel-btn rel-btn-sm" data-rel="xlsx"${res.linhas.length ? "" : " disabled"}>Exportar Excel</button></div>
      </div>
      ${chips.length ? `<div class="rel-chips-r">${chips.map(c => `<span>${esc(c)}</span>`).join("")}</div>` : ""}
      ${aviso}${salvar}
      ${res.linhas.length ? kpisHtml(res) + tabelaHtml(res) : `<div class="rel-vazio">${vazio}</div>`}`;
  }
  function repintar() { pintarBuilder(); pintarResultado(); guardar(); }
  let tDeb = null;
  const repintarResultadoDepois = () => { clearTimeout(tDeb); tDeb = setTimeout(() => { pintarResultado(); guardar(); }, 160); };

  /* ---------- popovers (valores de filtro, modelos, relatórios salvos) ---------- */
  function popEl() {
    let p = $("rel-pop");
    if (!p) { p = document.createElement("div"); p.id = "rel-pop"; p.className = "rel-pop"; p.hidden = true; document.body.appendChild(p); }
    return p;
  }
  let popAncora = null, popTipo = null, popIdx = null;
  function fecharPop() { const p = $("rel-pop"); if (p) p.hidden = true; popAncora = null; popTipo = null; popIdx = null; }
  /* texto e aparência do botão de valores de um filtro de lista, sem refazer a coluna da esquerda */
  function atualizarBotaoMs(i) {
    const f = est.cfg.filtros[i], btn = popAncora && popIdx === i ? popAncora : document.querySelector(`#rel-builder [data-rel=f-ms][data-i="${i}"]`);
    if (!f || !btn) return;
    const n = (f.v || []).length;
    btn.firstChild.nodeValue = n === 0 ? "Escolher…" : n === 1 ? f.v[0] : `${n} selecionados`;
    btn.classList.toggle("vazio", n === 0);
    marcarFiltro(i);
  }
  function abrirPop(ancora, tipo, idx, html) {
    const p = popEl();
    if (popAncora === ancora && popTipo === tipo && !p.hidden) { fecharPop(); return; }
    popAncora = ancora; popTipo = tipo; popIdx = idx;
    p.className = "rel-pop rel-pop-" + tipo;
    p.innerHTML = html;
    p.hidden = false;
    const r = ancora.getBoundingClientRect(), w = p.offsetWidth, h = p.offsetHeight;
    p.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + "px";
    p.style.top = (r.bottom + 6 + h > window.innerHeight - 8 && r.top - 6 - h > 8 ? r.top - 6 - h : r.bottom + 6) + "px";
    const q = p.querySelector("input[type=search]"); if (q) q.focus();
  }
  function contagensDoCampo(campo) {
    const m = new Map();
    linhasBase().forEach(r => { const x = r[campo]; const k = x === null || x === undefined || x === "" ? "(vazio)" : String(x); m.set(k, (m.get(k) || 0) + 1); });
    let ks = RM().opcoesDoCampo(linhasBase(), campo);
    /* consultor/gerente: quem está inativo não aparece nas opções do filtro (as linhas antigas continuam nos totais) */
    if (campo === "consultor" || campo === "gerente") {
      const lista = typeof users !== "undefined" ? users : [];
      const ativos = new Set(lista.filter(u => u.active !== false).map(u => u.name));
      const inativos = new Set(lista.filter(u => u.active === false && !ativos.has(u.name)).map(u => u.name));
      ks = ks.filter(k => !inativos.has(k));
    }
    return ks.map(k => [k, m.get(k) || 0]);
  }
  function msListaHtml(i) {
    const f = est.cfg.filtros[i], sel = new Set(f.v || []), q = RM().norm(est.msQ);
    const itens = contagensDoCampo(f.campo).filter(([v]) => !q || RM().norm(v).includes(q));
    return itens.map(([v, n]) => `<label class="rel-ck"><input type="checkbox" data-rel="ms-v" data-v="${esc(v)}"${sel.has(v) ? " checked" : ""}><span>${esc(v)}</span><small>${n}</small></label>`).join("") || '<p class="rel-hint">Nenhum valor encontrado.</p>';
  }
  function abrirMs(btn, i) {
    est.msQ = "";
    abrirPop(btn, "ms", i, `<div class="rel-pop-h"><input type="search" data-rel="ms-q" placeholder="Buscar…" autocomplete="off"><button type="button" class="rel-link" data-rel="ms-limpar">Limpar</button></div><div class="rel-pop-l" id="rel-ms-l">${msListaHtml(i)}</div>`);
  }
  function abrirModelos(btn) {
    abrirPop(btn, "modelos", null, `<div class="rel-pop-t">Modelos prontos</div><div class="rel-pop-l">${MODELOS.map(m => `<button type="button" class="rel-item" data-rel="modelo" data-id="${m.id}"><b>${esc(m.titulo)}</b><span>${esc(m.desc)}</span></button>`).join("")}</div>`);
  }
  const dataCurta = iso => { try { const d = new Date(iso); return d.toLocaleDateString("pt-BR"); } catch (e) { return ""; } };
  function abrirSalvos(btn) {
    const lista = est.salvos;
    const itens = lista === null ? '<p class="rel-hint">Carregando…</p>' : est.salvosErro ? '<p class="rel-hint">Não foi possível carregar os relatórios salvos agora.</p>' :
      !lista.length ? '<p class="rel-hint">Nenhum relatório salvo ainda. Monte um, dê um nome e clique em "Salvar relatório".</p>' :
      lista.map(s => `<div class="rel-item rel-item-s"><button type="button" data-rel="abrir-salvo" data-id="${s.id}"><b>${esc(s.nome)}</b><span>${esc((RD().assunto(s.config && s.config.base) || { label: "" }).label)} · ${esc(s.criado_por_nome || "")} · ${dataCurta(s.updated_at || s.created_at)}</span></button>${podeSalvar() ? `<button type="button" class="rel-x" data-rel="excluir-salvo" data-id="${s.id}" title="Excluir este relatório">✕</button>` : ""}</div>`).join("");
    abrirPop(btn, "salvos", null, `<div class="rel-pop-t">Relatórios salvos</div><div class="rel-pop-l">${itens}</div>`);
  }

  /* ---------- ações ---------- */
  function trocarBase(id) {
    const per = est.cfg.periodo;
    est.cfg = cfgPadrao(id);
    est.cfg.periodo.preset = per.preset; est.cfg.periodo.de = per.de; est.cfg.periodo.ate = per.ate;
    est.salvoId = null; est.nome = ""; est.limite = 200; est.mCampo = "*"; est.colQ = "";
    repintar();
  }
  function aplicarCfg(cfg, nome, salvoId) {
    est.cfg = normalizarCfg(cfg); est.nome = nome || ""; est.salvoId = salvoId || null; est.limite = 200; est.mCampo = "*"; est.colQ = "";
    repintar();
  }
  function novoFiltro(campo) {
    const def = ds().campoPorId[campo];
    if (!def) return;
    est.cfg.filtros.push({ campo, op: RM().opPadrao(def.tipo), v: def.tipo === "lista" ? [] : "", v2: "" });
    est.limite = 200;
    repintar();
    const el = document.querySelector(".rel-fs .rel-f:last-child [data-rel=f-val], .rel-fs .rel-f:last-child [data-rel=f-ms]");
    if (el && el.tagName === "INPUT") el.focus();
    else if (el) abrirMs(el, est.cfg.filtros.length - 1);
  }
  function setOperador(i, opId) {
    const f = est.cfg.filtros[i], def = ds().campoPorId[f.campo];
    if (!f || !def) return;
    const antes = RM().defOp(def.tipo, f.op), depois = RM().defOp(def.tipo, opId);
    f.op = opId;
    if (depois && depois.n === "lista" && !Array.isArray(f.v)) f.v = [];
    if (depois && depois.n !== "lista" && Array.isArray(f.v)) f.v = "";
    if (antes && antes.n !== depois.n && depois.n === 1) f.v2 = "";
    est.limite = 200;
    repintar();
  }
  function setPeriodo(campo, valor) {
    est.cfg.periodo[campo] = valor;
    est.limite = 200;
    repintar();
  }
  function alternarColuna(id, marcado) {
    const cols = est.cfg.colunas, i = cols.indexOf(id);
    if (marcado && i < 0) cols.push(id);
    if (!marcado && i >= 0) cols.splice(i, 1);
    pintarResultado(); guardar();
    const h = document.querySelector("#rel-builder .rel-card:nth-child(4) h3 small");
    const modoResumo = est.cfg.agrupar.length > 0 || est.cfg.metricas.length > 0;
    if (h) h.textContent = modoResumo ? "só na lista detalhada" : cols.length + " coluna" + (cols.length === 1 ? "" : "s");
    const g = document.querySelector(`#rel-builder details[data-g] input[data-c="${CSS.escape(id)}"]`);
    if (g) { const det = g.closest("details"); const gr = ds().campos.filter(c => c.grupo === det.dataset.g && !c.oculto); det.querySelector("summary small").textContent = `${gr.filter(c => cols.includes(c.id)).length}/${gr.length}`; }
  }
  function adicionarMetrica() {
    const d = ds(), cm = est.mCampo;
    let m;
    if (cm === "*") m = { campo: "*", agg: "contagem" };
    else if (cm.startsWith("d:")) m = { derivada: cm.slice(2) };
    else m = { campo: cm, agg: est.mAgg };
    if (!m.derivada && m.agg !== "contagem" && !d.campoPorId[m.campo]) return;
    const igual = x => (x.derivada || "") === (m.derivada || "") && (x.campo || "") === (m.campo || "") && (x.agg || "") === (m.agg || "");
    if (!est.cfg.metricas.some(igual)) est.cfg.metricas.push(m);
    repintar();
  }
  function ordenarPor(col) {
    const o = est.cfg.ordenar;
    if (!o || o.col !== col) est.cfg.ordenar = { col, dir: "asc" };
    else if (o.dir === "asc") est.cfg.ordenar = { col, dir: "desc" };
    else est.cfg.ordenar = null;
    pintarResultado(); guardar();
  }
  const slug = s => String(s || "relatorio").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase().slice(0, 50) || "relatorio";
  const nomeArquivo = ext => `${slug(est.nome || ds().label)}-${RM().diaLocal(new Date()).replace(/-/g, "")}.${ext}`;
  function baixar(nome, blob) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = nome; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 800);
  }
  async function exportar(tipo) {
    if (!ultimoRes || !ultimoRes.linhas.length) return;
    if (tipo === "csv") { baixar(nomeArquivo("csv"), new Blob([RM().paraCSV(ultimoRes)], { type: "text/csv;charset=utf-8" })); return; }
    try {
      if (typeof loadSheetJs === "function") await loadSheetJs();
      if (typeof XLSX === "undefined") throw new Error("sem planilha");
      const ws = XLSX.utils.aoa_to_sheet(RM().paraMatriz(ultimoRes));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Relatório");
      XLSX.writeFile(wb, nomeArquivo("xlsx"));
    } catch (e) {
      console.error("Exportar Excel:", e);
      alert("Não foi possível gerar o Excel agora (precisa de internet). O CSV abre normalmente no Excel.");
    }
  }

  /* ---------- relatórios salvos ---------- */
  async function carregarSalvos() {
    try {
      const { data, error } = await supabase.from("relatorios_salvos").select("id, nome, config, criado_por_nome, created_at, updated_at").order("updated_at", { ascending: false });
      if (error) throw error;
      est.salvos = data || []; est.salvosErro = false;
    } catch (e) { console.error("Relatórios salvos:", e); est.salvos = []; est.salvosErro = true; }
    if (popTipo === "salvos" && popAncora) { const a = popAncora; popTipo = null; abrirSalvos(a); }
  }
  async function salvar(novo) {
    const nome = (est.nome || "").trim();
    if (!nome) { alert("Dê um nome ao relatório para salvar."); const i = document.querySelector("[data-rel=nome]"); if (i) i.focus(); return; }
    const config = copia(est.cfg), s = sess();
    try {
      if (est.salvoId && !novo) {
        const { error } = await supabase.from("relatorios_salvos").update({ nome, config, updated_at: new Date().toISOString() }).eq("id", est.salvoId);
        if (error) throw error;
      } else {
        const { data, error } = await supabase.from("relatorios_salvos").insert({ nome, config, criado_por: s ? s.id : null, criado_por_nome: s ? (s.name || "") : "" }).select("id").single();
        if (error) throw error;
        est.salvoId = data.id;
      }
      await carregarSalvos();
      repintar();
    } catch (e) { console.error("Salvar relatório:", e); alert("Não foi possível salvar agora. Tente de novo em instantes."); }
  }
  async function excluirSalvo(id) {
    const s = (est.salvos || []).find(x => x.id === id);
    if (!s || !confirm(`Excluir o relatório "${s.nome}"? Isso não pode ser desfeito.`)) return;
    try {
      const { error } = await supabase.from("relatorios_salvos").delete().eq("id", id);
      if (error) throw error;
      if (est.salvoId === id) est.salvoId = null;
      await carregarSalvos();
      pintarResultado();
    } catch (e) { console.error("Excluir relatório:", e); alert("Não foi possível excluir agora."); }
  }

  /* ---------- dados: reler do banco ---------- */
  async function atualizarDados(silencioso) {
    if (est.atualizando) return;
    est.atualizando = true;
    const btn = $("rel-atualizar");
    if (btn && !silencioso) { btn.disabled = true; btn.textContent = "Atualizando…"; }
    try {
      const fn = n => (typeof window[n] === "function" ? window[n]() : null);
      /* funções do script.js: devolvem listas já no formato do sistema (erro de rede devolve [] e não apaga o que já está na tela) */
      const [lds, dls, enr, spl, com, inf, esc2, rec, tra, exp, ads, qts, cts, agd] = await Promise.all([
        fn("loadLeads"), fn("loadDeals"), fn("loadEnrollments"), fn("loadSaleSplits"), fn("loadCommissions"), fn("loadInfluencerCommissions"),
        fn("loadSchoolCommissions"), fn("loadReceivables"), fn("loadSchoolTransfers"), fn("loadExpenses"), fn("loadAdSpend"), fn("loadQuotes"), fn("loadContracts"), fn("loadAgendaItems")]);
      const novo = (f, a) => Array.isArray(f) && (f.length || !a.length);
      if (novo(lds, leads)) leads = lds;
      if (novo(dls, deals)) deals = dls;
      if (novo(enr, enrollments)) enrollments = enr;
      if (novo(spl, saleSplits)) saleSplits = spl;
      if (novo(com, commissions)) commissions = com;
      if (novo(inf, influencerCommissions)) influencerCommissions = inf;
      if (novo(esc2, schoolCommissions)) schoolCommissions = esc2;
      if (novo(rec, receivables)) receivables = rec;
      if (novo(tra, schoolTransfers)) schoolTransfers = tra;
      if (novo(exp, expenses)) expenses = exp;
      if (novo(ads, adSpend)) adSpend = ads;
      if (novo(qts, quotes)) quotes = qts;
      if (novo(cts, contracts)) contracts = cts;
      if (novo(agd, agendaItems)) agendaItems = agd;
      if (typeof accLoad === "function") await accLoad();
      est.atualizadoEm = Date.now();
    } catch (e) { console.error("Atualizar dados dos relatórios:", e); }
    est.atualizando = false;
    RD().recarregar();
    if (btn) { btn.disabled = false; btn.textContent = "↻ Atualizar dados"; }
    if (est.montou && currentViewEhRelatorios()) { pintarBuilder(); pintarResultado(); }
  }
  const currentViewEhRelatorios = () => { const v = $("view-relatorios"); return !!v && v.classList.contains("active"); };

  /* ---------- montagem e eventos ---------- */
  function montar() {
    const root = $("rel-root");
    root.innerHTML = `<div class="rel-wrap">
      <div class="rel-top">
        <div><h2 class="rel-h">Relatórios</h2><p class="rel-sub">Monte consultas personalizadas: escolha o assunto, marque o período, os filtros e o que quer ver. Dá para resumir, exportar e salvar.</p></div>
        <div class="rel-top-acts">
          <button type="button" class="rel-btn" data-rel="modelos">Modelos prontos <span>▾</span></button>
          <button type="button" class="rel-btn" data-rel="salvos">Relatórios salvos <span>▾</span></button>
          <button type="button" class="rel-btn rel-btn-g" id="rel-atualizar" data-rel="atualizar">↻ Atualizar dados</button>
          <button type="button" class="rel-btn rel-btn-g" data-rel="limpar">Limpar tudo</button>
        </div>
      </div>
      <div class="rel-grid"><aside class="rel-builder" id="rel-builder"></aside><section class="rel-result" id="rel-result"></section></div></div>`;
    est.montou = true;
  }
  function onClick(ev) {
    const alvo = ev.target.closest("[data-rel]");
    if (!alvo) { if (!ev.target.closest("#rel-pop")) fecharPop(); return; }
    const a = alvo.dataset.rel, i = Number(alvo.dataset.i);
    switch (a) {
      case "modelos": abrirModelos(alvo); return;
      case "salvos": if (est.salvos === null) carregarSalvos(); abrirSalvos(alvo); return;
      case "atualizar": atualizarDados(false); return;
      case "limpar": if (!est.cfg.filtros.length && !est.cfg.agrupar.length && !est.cfg.metricas.length || confirm("Limpar o relatório atual e começar do zero?")) { est.salvoId = null; est.nome = ""; est.cfg = cfgPadrao("vendas"); est.mCampo = "*"; repintar(); } return;
      case "modelo": { fecharPop(); const m = MODELOS.find(x => x.id === alvo.dataset.id); if (m) aplicarCfg(m.cfg, m.titulo, null); return; }
      case "abrir-salvo": { fecharPop(); const s = (est.salvos || []).find(x => x.id === alvo.dataset.id); if (s) aplicarCfg(s.config, s.nome, s.id); return; }
      case "excluir-salvo": excluirSalvo(alvo.dataset.id); return;
      case "per-preset": setPeriodo("preset", alvo.dataset.v); return;
      case "f-del": est.cfg.filtros.splice(i, 1); fecharPop(); repintar(); return;
      case "f-ms": abrirMs(alvo, i); return;
      case "ms-limpar": { const f = est.cfg.filtros[popIdx]; if (f) { f.v = []; const l = $("rel-ms-l"); if (l) l.innerHTML = msListaHtml(popIdx); atualizarBotaoMs(popIdx); pintarResultado(); guardar(); } return; }
      case "col-padrao": est.cfg.colunas = ds().colunasPadrao.slice(); repintar(); return;
      case "col-limpar": est.cfg.colunas = []; repintar(); return;
      case "g-del": est.cfg.agrupar.splice(i, 1); repintar(); return;
      case "m-del": est.cfg.metricas.splice(i, 1); repintar(); return;
      case "m-add": adicionarMetrica(); return;
      case "ordenar": ordenarPor(alvo.dataset.c); return;
      case "mais": est.limite += 300; pintarResultado(); return;
      case "csv": exportar("csv"); return;
      case "xlsx": exportar("xlsx"); return;
      case "salvar": salvar(false); return;
      case "salvar-novo": salvar(true); return;
    }
  }
  function onChange(ev) {
    const el = ev.target, a = el.dataset && el.dataset.rel, i = Number(el.dataset && el.dataset.i);
    if (!a) return;
    switch (a) {
      case "base": trocarBase(el.value); break;
      case "per-campo": setPeriodo("campo", el.value); break;
      case "per-de": setPeriodo("de", el.value); break;
      case "per-ate": setPeriodo("ate", el.value); break;
      case "f-add": if (el.value) novoFiltro(el.value); break;
      case "f-op": setOperador(i, el.value); break;
      case "f-val": { const f = est.cfg.filtros[i]; if (f) { f[el.dataset.k] = el.value; marcarFiltro(i); pintarResultado(); guardar(); } break; }
      case "col": alternarColuna(el.dataset.c, el.checked); break;
      case "g-add": if (el.value) { const def = ds().campoPorId[el.value]; est.cfg.agrupar.push(def && def.tipo === "data" ? { campo: el.value, gran: "mes" } : { campo: el.value }); repintar(); } break;
      case "g-gran": est.cfg.agrupar[i].gran = el.value; repintar(); break;
      case "m-campo": { est.mCampo = el.value; const def = ds().campoPorId[el.value]; est.mAgg = def ? aggsDoTipo(def.tipo)[0] : "soma"; pintarBuilder(); break; }
      case "m-agg": est.mAgg = el.value; break;
      case "ms-v": {
        const f = est.cfg.filtros[popIdx]; if (!f) break;
        const set = new Set(f.v || []);
        if (el.checked) set.add(el.dataset.v); else set.delete(el.dataset.v);
        f.v = Array.from(set);
        atualizarBotaoMs(popIdx);
        repintarResultadoDepois();
        break;
      }
    }
  }
  function onInput(ev) {
    const el = ev.target, a = el.dataset && el.dataset.rel;
    if (!a) return;
    if (a === "f-val") { const i = Number(el.dataset.i), f = est.cfg.filtros[i]; if (f) { f[el.dataset.k] = el.value; marcarFiltro(i); repintarResultadoDepois(); } }
    else if (a === "nome") { est.nome = el.value; guardar(); }
    else if (a === "col-q") { est.colQ = el.value; const c = document.querySelector("#rel-builder .rel-card:nth-child(4)"); if (c) { const sel = c.querySelector(".rel-cols"); if (sel) { const tmp = document.createElement("div"); tmp.innerHTML = colunasHtml(); sel.innerHTML = tmp.querySelector(".rel-cols").innerHTML; } } }
    else if (a === "ms-q") { est.msQ = el.value; const l = $("rel-ms-l"); if (l) l.innerHTML = msListaHtml(popIdx); }
  }
  function conectar() {
    const root = $("rel-root");
    root.addEventListener("click", onClick);
    root.addEventListener("change", onChange);
    root.addEventListener("input", onInput);
    root.addEventListener("toggle", ev => { const d = ev.target; if (d && d.matches && d.matches("details[data-g]")) { if (d.open) est.abertos.add(d.dataset.g); else est.abertos.delete(d.dataset.g); } }, true);
    /* o popover fica fora da tela principal: mesmos eventos */
    const p = popEl();
    p.addEventListener("click", onClick); p.addEventListener("change", onChange); p.addEventListener("input", onInput);
    document.addEventListener("click", ev => { if (est.montou && !ev.target.closest("#rel-pop") && !ev.target.closest("[data-rel=f-ms],[data-rel=modelos],[data-rel=salvos]")) fecharPop(); });
    document.addEventListener("keydown", ev => { if (ev.key === "Escape") fecharPop(); });
  }

  /* ---------- entrada da tela (chamada pelo switchView) ---------- */
  window.renderRelatorios = function () {
    const root = $("rel-root");
    if (!root) return;
    if (!window.RelMotor || !window.RelDados) { root.innerHTML = '<div class="rel-vazio">Os arquivos dos relatórios não carregaram. Atualize a página.</div>'; return; }
    if (!est.pronto) { restaurar(); montar(); conectar(); est.pronto = true; }
    RD().recarregar();
    pintarBuilder(); pintarResultado();
    /* em segundo plano: acomodação (carrega sob demanda) e dados mais novos do banco (no máximo a cada 2 min) */
    if (Date.now() - est.atualizadoEm > 120000) atualizarDados(true);
    else if (typeof accLoad === "function" && typeof accLoaded !== "undefined" && !accLoaded) accLoad().then(() => { RD().recarregar(); if (currentViewEhRelatorios()) pintarResultado(); });
    if (est.salvos === null) carregarSalvos();
  };
})();
