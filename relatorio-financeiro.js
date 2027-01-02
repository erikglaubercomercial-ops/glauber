/* ============================================================
   RELATÓRIO FINANCEIRO — a auditoria financeira dentro do CRM (menu Financeiro › Relatório financeiro).
   Resultado projetado venda por venda, caixa realizado, obrigações futuras e alertas de qualidade de dados.
   • Cada número (KPI) é clicável: abre a lista dos itens que o compõem (drill-down), com busca e CSV.
   • Filtros globais valem para tudo: período (fechamento / vencimento / pagamento), escola, consultor, origem,
     influenciador, status da venda, status de pagamento, moeda e busca por aluno/pagador.
   • Só ADM e Sócio abrem esta tela (script.js › canAccessView); o banco também só entrega a partilha a quem acessa o Financeiro.
   • As contas ficam em relatorio-financeiro-motor.js (testável em node: node testes/relatorio-financeiro.test.js).
   Depende de relatorio-financeiro-motor.js, relatorios-motor.js, relatorios-dados.js e dos dados globais do script.js.
   ============================================================ */
(function () {
  "use strict";
  const RF = () => window.RelFin, RM = () => window.RelMotor, RD = () => window.RelDados;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* sem armazenamento: só não lembra */ } },
  };
  const LS = "relfin-estado-v1";
  const FILTROS_VAZIOS = { periodoCampo: "fechamento", preset: "tudo", de: "", ate: "", escola: "", consultor: "", origem: "", influenciador: "", statusVenda: "", statusPgto: "", moeda: "", busca: "" };
  const est = { f: Object.assign({}, FILTROS_VAZIOS), saldoInicial: 0, outroLimite: 10, drill: null, drillQ: "", abertos: new Set(), res: null, atualizando: false, montou: false };
  try { const salvo = JSON.parse(store.get(LS) || "null"); if (salvo) { Object.assign(est.f, salvo.f || {}); est.saldoInicial = Number(salvo.saldoInicial) || 0; est.outroLimite = Number(salvo.outroLimite) || 10; } } catch (e) { /* estado antigo inválido: começa limpo */ }
  const salvar = () => store.set(LS, JSON.stringify({ f: est.f, saldoInicial: est.saldoInicial, outroLimite: est.outroLimite }));

  const eur = v => (v == null || v === "" ? "—" : currency(v));
  const dmy = v => (v ? RM().dmy(String(v)) : "—");
  const fmt = (v, tipo) => {
    if (v == null || v === "") return "—";
    if (tipo === "moeda") return currency(v);
    if (tipo === "percent") return `${Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
    if (tipo === "numero") return Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 4 });
    if (tipo === "data") return dmy(v);
    return esc(v);
  };

  /* ---------- dados ---------- */
  const lista = f => { try { const v = f(); return Array.isArray(v) ? v : []; } catch (e) { return []; } };
  function montarEnv() {
    const nomeUser = id => { const u = lista(() => users).find(x => x.id === id); return u ? u.name : ""; };
    const rec = lista(() => receivables);
    return {
      hoje: new Date(),
      rows: RD().linhas("vendas"),
      receivables: rec, schoolTransfers: lista(() => schoolTransfers), accTransfers: lista(() => accTransfers),
      despesas: lista(() => allExpenseItems()), adSpend: lista(() => adSpend), influencerCommissions: lista(() => influencerCommissions),
      commissions: lista(() => commissions), quotes: lista(() => quotes), deals: lista(() => deals), enrollments: lista(() => enrollments),
      dealsGanhos: lista(() => deals).filter(d => { try { return isWonStage(d.stage); } catch (e) { return false; } }),
      leads: lista(() => leads).map(l => Object.assign({}, l, { _consultorNome: nomeUser(l.consultorId) })),
      temColunasNovas: rec.length ? !!rec[0].hasFinCols : false,
      saldoInicial: est.saldoInicial, outroLimite: est.outroLimite,
    };
  }
  function periodoEfetivo() {
    const f = est.f;
    if (f.preset === "custom") return { de: f.de || null, ate: f.ate || null };
    return RM().resolverPeriodo({ preset: f.preset }, new Date());
  }
  function calcular() {
    const p = periodoEfetivo();
    const filtros = Object.assign({}, est.f, { de: p.de, ate: p.ate });
    est.res = RF().relatorio(montarEnv(), filtros);
    est.filtrosEfetivos = filtros;
    return est.res;
  }

  /* ---------- opções dos seletores (do que existe nas vendas) ---------- */
  function opcoes(campo) { return Array.from(new Set((est.res ? est.res.todasVendas : []).map(v => v[campo]).filter(Boolean))).sort((a, b) => a.localeCompare(b, "pt")); }
  const sel = (id, label, valores, atual, vazio) => `<label class="rf-l">${esc(label)}<select data-rf-f="${id}"><option value="">${esc(vazio || "Todos")}</option>${valores.map(v => {
    const [val, txt] = Array.isArray(v) ? v : [v, v];
    return `<option value="${esc(val)}"${val === atual ? " selected" : ""}>${esc(txt)}</option>`;
  }).join("")}</select></label>`;

  /* ---------- peças da tela ---------- */
  function filtrosHtml() {
    const f = est.f;
    const presets = [["tudo", "Todo o período"], ["este_mes", "Este mês"], ["mes_passado", "Mês passado"], ["3m", "Últimos 3 meses"], ["este_ano", "Este ano"], ["ano_passado", "Ano passado"], ["custom", "Datas livres…"]];
    return `<div class="rf-filtros">
      ${sel("periodoCampo", "Período por", [["fechamento", "Fechamento da venda"], ["vencimento", "Vencimento da parcela"], ["pagamento", "Pagamento"]], f.periodoCampo, "Fechamento da venda").replace('<option value="">Fechamento da venda</option>', "")}
      <label class="rf-l">Período<select data-rf-f="preset">${presets.map(([v, t]) => `<option value="${v}"${v === f.preset ? " selected" : ""}>${t}</option>`).join("")}</select></label>
      ${f.preset === "custom" ? `<label class="rf-l">De<input type="date" data-rf-f="de" value="${esc(f.de)}"></label><label class="rf-l">Até<input type="date" data-rf-f="ate" value="${esc(f.ate)}"></label>` : ""}
      ${sel("escola", "Escola", opcoes("escola"), f.escola)}
      ${sel("consultor", "Consultor", opcoes("consultor"), f.consultor)}
      ${sel("origem", "Origem do lead", opcoes("origem"), f.origem)}
      ${sel("influenciador", "Influenciador", opcoes("influenciador"), f.influenciador)}
      ${sel("statusVenda", "Status da venda", [["Calculada", "Calculada (com Net)"], ["Pendente (sem Net)", "Pendente (sem Net)"]], f.statusVenda)}
      ${sel("statusPgto", "Pagamento do aluno", [["quitado", "Quitado"], ["parcial", "Parcial"], ["aberto", "Em aberto"]], f.statusPgto)}
      ${sel("moeda", "Moeda", [["EUR", "EUR"], ["BRL", "BRL"]], f.moeda, "Todas")}
      <label class="rf-l rf-busca">Aluno / pagador<input type="search" data-rf-f="busca" placeholder="Buscar…" value="${esc(f.busca)}"></label>
      <label class="rf-l">Saldo inicial do caixa (€)<input type="number" step="0.01" data-rf-saldo value="${est.saldoInicial || ""}" placeholder="0,00"></label>
      <button type="button" class="rf-btn rf-btn-g" data-rf-act="limpar">Limpar filtros</button>
    </div>
    <p class="rf-nota">Valores em EUR. Conversão BRL→EUR: a taxa e a data aparecem no detalhe do lançamento (clique em “Tráfego pago”). Despesas e tráfego são gerais: seguem o período, não os filtros de venda.</p>`;
  }

  function kpiHtml(k) {
    const clic = !!(k.drill && k.drill.rows && k.drill.rows.length);
    return `<button type="button" class="rf-kpi${clic ? " clic" : ""}${est.drill === k.id ? " on" : ""}" data-rf-kpi="${esc(k.id)}" ${clic ? "" : "disabled"} title="${esc(k.dica || (clic ? "Clique para ver os itens" : ""))}">
      <span class="rf-kl">${esc(k.label)}</span>
      <b class="rf-kv${k.valor != null && k.tipo === "moeda" && k.valor < 0 ? " neg" : ""}">${k.valor == null ? "—" : fmt(k.valor, k.tipo)}</b>
      ${clic ? `<span class="rf-kc">${k.drill.rows.length} ${k.drill.rows.length === 1 ? "item" : "itens"} ›</span>` : ""}
    </button>`;
  }
  function kpisHtml(res) {
    const grupos = [];
    res.kpis.forEach(k => { let g = grupos.find(x => x.nome === k.grupo); if (!g) { g = { nome: k.grupo, ks: [] }; grupos.push(g); } g.ks.push(k); });
    return grupos.map(g => `<section class="rf-sec"><h3>${esc(g.nome)}</h3><div class="rf-kpis">${g.ks.map(kpiHtml).join("")}</div></section>`).join("");
  }

  function drillHtml(res) {
    if (!est.drill) return "";
    const k = res.kpis.find(x => x.id === est.drill) || (() => { const a = res.alertas.find(x => "al-" + x.id === est.drill); return a ? { label: a.titulo, drill: { cols: a.cols, rows: a.itens } } : null; })();
    if (!k || !k.drill) return "";
    const q = RM().norm(est.drillQ);
    const rows = k.drill.rows.filter(r => !q || RM().norm(k.drill.cols.map(c => r[c.id]).join(" ")).includes(q));
    const tot = {};
    k.drill.cols.filter(c => c.tipo === "moeda").forEach(c => { tot[c.id] = RM().arred2(rows.reduce((s, r) => s + (Number(r[c.id]) || 0), 0)); });
    return `<div class="rf-drill" id="rf-drill">
      <div class="rf-drill-h"><h4>${esc(k.label)}</h4><input type="search" data-rf-dq placeholder="Pesquisar nesta lista…" value="${esc(est.drillQ)}">
        <button type="button" class="rf-btn rf-btn-sm" data-rf-act="drill-csv">Exportar CSV</button><button type="button" class="rf-btn rf-btn-sm rf-btn-g" data-rf-act="drill-fechar">Fechar ✕</button></div>
      <div class="rf-tw"><table class="rf-t"><thead><tr>${k.drill.cols.map(c => `<th class="${c.tipo === "moeda" || c.tipo === "numero" ? "r" : ""}">${esc(c.label)}</th>`).join("")}</tr></thead>
      <tbody>${rows.map(r => `<tr>${k.drill.cols.map(c => `<td class="${c.tipo === "moeda" || c.tipo === "numero" ? "r" : ""}">${fmt(r[c.id], c.tipo)}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="${k.drill.cols.length}" class="rf-vazio">Nada encontrado.</td></tr>`}</tbody>
      ${Object.keys(tot).length ? `<tfoot><tr>${k.drill.cols.map((c, i) => `<td class="${c.tipo === "moeda" ? "r" : ""}">${i === 0 ? "Total" : (c.id in tot ? fmt(tot[c.id], "moeda") : "")}</td>`).join("")}</tr></tfoot>` : ""}
      </table></div></div>`;
  }

  function alertasHtml(res) {
    const n = res.alertas.filter(a => !a.ok && !a.aguardaMigracao).length;
    return `<section class="rf-sec"><h3>Alertas de qualidade de dados <span class="rf-badge ${n ? "warn" : "ok"}">${n ? n + " com pendência" : "tudo certo"}</span></h3>
      <div class="rf-alertas">${res.alertas.map(a => {
        const cls = a.aguardaMigracao ? "espera" : (a.ok ? "ok" : "warn");
        const clic = !a.ok && !a.aguardaMigracao && a.itens.length;
        return `<button type="button" class="rf-al ${cls}" data-rf-al="${esc(a.id)}" ${clic ? "" : "disabled"}>
          <span class="rf-al-i">${a.aguardaMigracao ? "⏳" : (a.ok ? "✓" : "!")}</span>
          <span class="rf-al-t">${esc(a.titulo)}${a.aguardaMigracao ? `<small>Aguardando a migração 185 (campos de canal, moeda e pagador ainda não existem no banco)</small>` : ""}</span>
          <b>${a.aguardaMigracao ? "—" : a.n}</b></button>`;
      }).join("")}</div>
      <label class="rf-l rf-l-inline">Alertar quando a origem “Outro” passar de <input type="number" min="1" max="100" data-rf-outro value="${est.outroLimite}"> % dos leads</label></section>`;
  }

  /* colunas da tabela venda a venda */
  const COLS = [
    { id: "aluno", label: "Aluno", tipo: "texto", fix: true }, { id: "pagador", label: "Pagador terceiro", tipo: "texto" }, { id: "escola", label: "Escola", tipo: "texto" },
    { id: "fechamento", label: "Fechamento", tipo: "data" }, { id: "chegada", label: "Chegada", tipo: "data" },
    { id: "venda", label: "Venda", tipo: "moeda", soma: true }, { id: "recebido", label: "Recebido", tipo: "moeda", soma: true }, { id: "aberto", label: "Aberto", tipo: "moeda", soma: true },
    { id: "dataLimite", label: "Data limite (−30 dias)", tipo: "data" },
    { id: "liquidoEscola", label: "Líquido da escola", tipo: "moeda", soma: true }, { id: "ganho", label: "Ganho", tipo: "moeda", soma: true }, { id: "sobra", label: "Sobra", tipo: "moeda", soma: true },
    { id: "comissaoConsultor", label: "Comissão consultor", tipo: "moeda", soma: true }, { id: "comissaoConsultorStatus", label: "Situação", tipo: "texto" }, { id: "comissaoConsultorPagoEm", label: "Pago em", tipo: "data" },
    { id: "cacQuem", label: "CAC: quem", tipo: "texto" }, { id: "cacValor", label: "CAC: valor", tipo: "moeda", soma: true }, { id: "cacStatus", label: "CAC: situação", tipo: "texto" },
    { id: "caixaMkt", label: "Caixa de marketing", tipo: "moeda", soma: true },
    { id: "projetado", label: "Resultado projetado", tipo: "moeda", soma: true }, { id: "livre", label: "Resultado livre", tipo: "moeda", soma: true },
    { id: "div_erik", label: "Erik 40%", tipo: "moeda", soma: true }, { id: "div_caio", label: "Caio 30%", tipo: "moeda", soma: true }, { id: "div_reserva", label: "Reserva 30%", tipo: "moeda", soma: true },
    { id: "retido", label: "Caixa retido hoje", tipo: "moeda", soma: true },
  ];
  const valorCol = (v, c) => (c.id.startsWith("div_") ? (v.div ? v.div[c.id.slice(4)] : null) : v[c.id]);
  const rotulo = s => ({ pago: "Pago", pendente: "Pendente", quitado: "Quitado", parcial: "Parcial", aberto: "Em aberto" }[s] || s);

  function tabelaHtml(res) {
    const vs = res.vendas.slice().sort((a, b) => String(b.fechamento || "").localeCompare(String(a.fechamento || "")));
    const tot = res.totais;
    const totCol = c => (c.id.startsWith("div_") ? tot[c.id.slice(4)] : tot[c.id]);
    const cel = (v, c) => {
      const x = valorCol(v, c);
      if (c.id === "dataLimite") return `<td>${x ? dmy(x) : "—"}${v.alerta30 ? ` <span class="rf-warn" title="${esc(v.alerta30)}">⚠</span>` : ""}</td>`;
      if (c.id === "aluno") return `<td class="rf-fix"><button type="button" class="rf-exp" data-rf-exp="${esc(v.dealId)}" aria-label="Detalhes">${est.abertos.has(v.dealId) ? "▾" : "▸"}</button> ${esc(x)}${v.pendente ? ` <span class="rf-tag">sem Net</span>` : ""}</td>`;
      if (c.tipo === "moeda") return `<td class="r">${x == null ? "—" : eur(x)}</td>`;
      if (c.tipo === "data") return `<td>${x ? dmy(x) : "—"}</td>`;
      if (c.id === "cacStatus" || c.id === "comissaoConsultorStatus") return `<td>${x ? esc(rotulo(String(x).toLowerCase() === "pago" ? "pago" : String(x).toLowerCase() === "pendente" ? "pendente" : x)) : "—"}</td>`;
      return `<td>${x ? esc(x) : "—"}</td>`;
    };
    const detalhe = v => `<tr class="rf-det"><td colspan="${COLS.length}"><div class="rf-det-g">
      <div><b>Venda</b><span>${eur(v.venda)} · recebido ${eur(v.recebido)} · aberto ${eur(v.aberto)} (${rotulo(v.statusPgto)})</span></div>
      <div><b>Escola</b><span>líquido ${eur(v.liquidoEscola)} · ganho ${eur(v.ganho)} · sobra de promoção ${eur(v.sobra)} · enviado à escola ${eur(v.enviadoEscola)}</span></div>
      <div><b>Comissão do consultor</b><span>${eur(v.comissaoConsultor)} · ${esc(v.comissaoConsultorStatus || "sem registro")}${v.comissaoConsultorPagoEm ? " · pago em " + dmy(v.comissaoConsultorPagoEm) : ""}</span></div>
      <div><b>CAC</b><span>${v.cacValor ? `${esc(v.cacQuem)} · ${eur(v.cacValor)} (pago ${eur(v.cacPago)})` : "sem CAC"} · caixa de marketing ${eur(v.caixaMkt)}</span></div>
      <div><b>Resultado</b><span>livre ${eur(v.livre)} + caixa mkt ${eur(v.caixaMkt)} = projetado ${eur(v.projetado)}${v.div ? ` · Erik ${eur(v.div.erik)} · Caio ${eur(v.div.caio)} · reserva ${eur(v.div.reserva)}` : ""}</span></div>
      <div><b>Caixa retido hoje</b><span>${eur(v.retido)} (recebido − enviado à escola − comissões pagas)</span></div>
      <div><b>Regra dos 30 dias</b><span>${v.dataLimite ? `quitar até ${dmy(v.dataLimite)}` : "sem data de chegada"}${v.alerta30 ? ` · <span class="rf-warn">⚠ ${esc(v.alerta30)}</span>` : ""}</span></div></div></td></tr>`;
    return `<section class="rf-sec"><h3>Venda por venda <small>${vs.length} ${vs.length === 1 ? "venda" : "vendas"}${res.pendentes ? ` · ${res.pendentes} sem Net (fora do resultado)` : ""}</small>
      <span class="rf-acts"><button type="button" class="rf-btn rf-btn-sm" data-rf-act="csv">Exportar CSV</button><button type="button" class="rf-btn rf-btn-sm" data-rf-act="pdf">Imprimir / PDF</button></span></h3>
      <div class="rf-tw rf-tw-big"><table class="rf-t rf-t-vendas"><thead><tr>${COLS.map(c => `<th class="${c.tipo === "moeda" ? "r" : ""}${c.fix ? " rf-fix" : ""}">${esc(c.label)}</th>`).join("")}</tr></thead>
      <tbody>${vs.map(v => `<tr>${COLS.map(c => cel(v, c)).join("")}</tr>${est.abertos.has(v.dealId) ? detalhe(v) : ""}`).join("") || `<tr><td colspan="${COLS.length}" class="rf-vazio">Nenhuma venda com esses filtros.</td></tr>`}</tbody>
      <tfoot><tr>${COLS.map((c, i) => `<td class="${c.tipo === "moeda" ? "r" : ""}${c.fix ? " rf-fix" : ""}">${i === 0 ? "Total (com os filtros)" : (c.soma ? eur(totCol(c)) : "")}</td>`).join("")}</tr></tfoot></table></div></section>`;
  }

  function desenhar() {
    const root = $("relfin-root");
    if (!root) return;
    const alt = window.scrollY, topo = $("rf-scroller");
    const res = calcular();
    root.innerHTML = `<div class="rf-wrap">
      <div class="rf-top">
        <div><h2 class="rf-h">Relatório financeiro</h2><p class="rf-sub">Resultado projetado venda por venda, caixa realizado, obrigações e alertas. Clique em qualquer número para ver os itens que o compõem. O resultado é <b>projetado</b> até o aluno quitar; o caixa realizado só conta o que já foi pago.</p></div>
        <div class="rf-top-acts"><button type="button" class="rf-btn rf-btn-g" id="rf-atualizar" data-rf-act="atualizar">↻ Atualizar dados</button></div>
      </div>
      ${filtrosHtml()}
      ${drillHtml(res)}
      ${kpisHtml(res)}
      ${alertasHtml(res)}
      ${tabelaHtml(res)}
    </div>`;
    window.scrollTo(0, alt);
  }

  /* ---------- exportações ---------- */
  function baixar(nome, texto) {
    const blob = new Blob([texto], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = nome; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  const hoje = () => RM().diaLocal(new Date());
  function csvTabela() {
    const res = est.res;
    const cols = COLS.map(c => ({ id: c.id, label: c.label, tipo: c.tipo }));
    const rows = res.vendas.map(v => { const r = {}; COLS.forEach(c => { r[c.id] = valorCol(v, c); }); return r; });
    const tot = {}; COLS.forEach(c => { if (c.soma) tot[c.id] = c.id.startsWith("div_") ? res.totais[c.id.slice(4)] : res.totais[c.id]; });
    baixar(`relatorio-financeiro-vendas-${hoje()}.csv`, RF().paraCSV(cols, rows, tot));
  }
  function csvDrill() {
    const res = est.res;
    const k = res.kpis.find(x => x.id === est.drill) || (() => { const a = res.alertas.find(x => "al-" + x.id === est.drill); return a ? { label: a.titulo, drill: { cols: a.cols, rows: a.itens } } : null; })();
    if (!k) return;
    const nome = RM().norm(k.label).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    baixar(`relatorio-financeiro-${nome}-${hoje()}.csv`, RF().paraCSV(k.drill.cols, k.drill.rows, null));
  }

  /* ---------- atualizar dados do banco ---------- */
  async function atualizarDados() {
    if (est.atualizando) return;
    est.atualizando = true;
    const btn = $("rf-atualizar");
    if (btn) { btn.disabled = true; btn.textContent = "Atualizando…"; }
    try {
      const fn = n => (typeof window[n] === "function" ? window[n]() : null);
      const [lds, dls, enr, spl, com, inf, esc2, rec, tra, exp, ads, qts, cts] = await Promise.all([
        fn("loadLeads"), fn("loadDeals"), fn("loadEnrollments"), fn("loadSaleSplits"), fn("loadCommissions"), fn("loadInfluencerCommissions"),
        fn("loadSchoolCommissions"), fn("loadReceivables"), fn("loadSchoolTransfers"), fn("loadExpenses"), fn("loadAdSpend"), fn("loadQuotes"), fn("loadContracts")]);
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
      if (typeof accLoad === "function") await accLoad();
    } catch (e) { console.error("Atualizar dados do relatório financeiro:", e); }
    est.atualizando = false;
    RD().recarregar();
    desenhar();
  }

  /* ---------- eventos ---------- */
  function ligar() {
    const root = $("relfin-root");
    root.addEventListener("change", e => {
      const el = e.target;
      if (el.dataset.rfF) { est.f[el.dataset.rfF] = el.value; if (el.dataset.rfF === "preset" && el.value !== "custom") { est.f.de = ""; est.f.ate = ""; } salvar(); desenhar(); return; }
      if (el.hasAttribute("data-rf-saldo")) { est.saldoInicial = Number(String(el.value).replace(",", ".")) || 0; salvar(); desenhar(); return; }
      if (el.hasAttribute("data-rf-outro")) { est.outroLimite = Math.min(100, Math.max(1, Number(el.value) || 10)); salvar(); desenhar(); }
    });
    let t0 = null;
    root.addEventListener("input", e => {
      const el = e.target;
      if (el.dataset.rfF === "busca") {
        est.f.busca = el.value; salvar(); clearTimeout(t0);
        t0 = setTimeout(() => { desenhar(); const i = root.querySelector('[data-rf-f="busca"]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 250);
      } else if (el.hasAttribute("data-rf-dq")) {
        est.drillQ = el.value; const pos = el.selectionStart; desenhar();
        const i = root.querySelector("[data-rf-dq]"); if (i) { i.focus(); i.setSelectionRange(pos, pos); }
      }
    });
    root.addEventListener("click", e => {
      const kp = e.target.closest("[data-rf-kpi]");
      if (kp && !kp.disabled) { est.drill = est.drill === kp.dataset.rfKpi ? null : kp.dataset.rfKpi; est.drillQ = ""; desenhar(); const d = $("rf-drill"); if (d) d.scrollIntoView({ behavior: "smooth", block: "nearest" }); return; }
      const al = e.target.closest("[data-rf-al]");
      if (al && !al.disabled) { est.drill = "al-" + al.dataset.rfAl; est.drillQ = ""; desenhar(); const d = $("rf-drill"); if (d) d.scrollIntoView({ behavior: "smooth", block: "nearest" }); return; }
      const ex = e.target.closest("[data-rf-exp]");
      if (ex) { const id = ex.dataset.rfExp; if (est.abertos.has(id)) est.abertos.delete(id); else est.abertos.add(id); desenhar(); return; }
      const ac = e.target.closest("[data-rf-act]");
      if (!ac) return;
      const a = ac.dataset.rfAct;
      if (a === "limpar") { est.f = Object.assign({}, FILTROS_VAZIOS); salvar(); desenhar(); }
      else if (a === "atualizar") atualizarDados();
      else if (a === "csv") csvTabela();
      else if (a === "drill-csv") csvDrill();
      else if (a === "drill-fechar") { est.drill = null; desenhar(); }
      else if (a === "pdf") { document.body.classList.add("rf-imprimindo"); window.print(); setTimeout(() => document.body.classList.remove("rf-imprimindo"), 500); }
    });
    window.addEventListener("afterprint", () => document.body.classList.remove("rf-imprimindo"));
  }

  /* ---------- entrada (chamada pelo script.js ao abrir a tela) ---------- */
  window.renderRelFin = function renderRelFin() {
    const root = $("relfin-root");
    if (!root) return;
    const s = typeof session !== "undefined" ? session : null;
    const permitido = !!s && (s.role === "ADM" || (typeof isSocioSession === "function" && isSocioSession()));
    if (!permitido) { root.innerHTML = `<div class="rf-wrap"><p class="rf-sub">Esta tela é só para ADM e Sócio.</p></div>`; return; }
    if (!est.montou) { ligar(); est.montou = true; }
    RD().recarregar();
    desenhar();
  };
})();
