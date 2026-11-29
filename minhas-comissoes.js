/* Minhas comissões — planilha de acompanhamento do consultor (só leitura).
   Dados: RPC get_minhas_comissoes (o banco devolve apenas as linhas do próprio consultor; sem custo, lucro ou divisão com sócios).
   Regras mostradas:
   • Comissão do curso: liberada quando o cliente já pagou o mínimo (commission_settings.release_min_paid, hoje € 500) E o valor da escola foi enviado/pago.
   • Comissão da acomodação: liberada com o custo informado, o pagamento ao fornecedor registrado e o curso quitado pelo cliente.
   • Pagamento quinzenal: dia 15 e último dia útil do mês. */
(function () {
  "use strict";
  let dados = null, carregando = false, erro = false;
  const filtro = { q: "", status: "", tipo: "", consultor: "" };
  /* ADM/Financeiro/Sócio: veem as linhas de todos os consultores (com filtro por consultor), sem precisar trocar a visão */
  const modoGestor = () => !!(typeof session !== "undefined" && session && session.role !== "Consultor");

  const money = v => (typeof currency === "function" ? currency(Number(v) || 0) : "€ " + (Number(v) || 0).toFixed(2));
  const esc = s => (typeof escapeHtml === "function" ? escapeHtml(String(s == null ? "" : s)) : String(s == null ? "" : s));
  const dmy = d => `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
  const dia0 = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());

  /* último dia útil (seg–sex) do mês; feriados não entram */
  function ultimoDiaUtil(ano, mes) {
    const d = new Date(ano, mes + 1, 0);
    while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1);
    return d;
  }
  /* próxima data de pagamento a partir de hoje (inclusive): dia 15 ou último dia útil */
  function proximoPagamento(hoje) {
    const h = dia0(hoje || new Date());
    const cand = [];
    for (let m = 0; m < 3; m++) {
      const ano = h.getFullYear(), mes = h.getMonth() + m;
      cand.push(new Date(ano, mes, 15), ultimoDiaUtil(ano, mes));
    }
    return cand.filter(d => d >= h).sort((a, b) => a - b)[0];
  }

  /* situação de cada linha */
  function situacao(l, min) {
    if (l.sem_comissao) {
      const pc = l.socio_pct != null ? Number(l.socio_pct) : null;
      return { key: "socio", rotulo: pc ? "Sócio · " + pc + "% do lucro" : "Sócio", cls: "",
        nota: l.participacao != null ? "Sem comissão de consultor: recebe a parte dele no lucro da venda" : "Sem comissão de consultor. A parte do lucro é definida quando o Net da escola for lançado" };
    }
    if (l.status === "Pago") return { key: "paga", rotulo: "Paga", cls: "badge-good", nota: l.pago_em ? "em " + dmy(new Date(l.pago_em)) : "" };
    if (l.status === "Em cálculo") return { key: "calculo", rotulo: "Em cálculo", cls: "badge-warn", nota: "Aguardando o financeiro fechar o valor da venda" };
    if (l.tipo === "acomodacao") {
      if (!l.custo_informado) return { key: "retida", rotulo: "Retida", cls: "badge-warn", nota: "Aguardando o financeiro informar o custo da acomodação" };
      if (!l.quitado) return { key: "retida", rotulo: "Retida", cls: "badge-warn", nota: "Libera quando o cliente quitar o curso (falta " + money(l.falta_cliente) + ")" };
      if (!l.custo_enviado) return { key: "retida", rotulo: "Retida", cls: "badge-warn", nota: "Cliente já quitou o curso. Falta o financeiro registrar o pagamento ao fornecedor da acomodação." };
      return { key: "liberada", rotulo: "Liberada", cls: "badge-good", nota: "" };
    }
    /* curso: só libera com o aluno tendo pago o mínimo E o valor da escola registrado como enviado */
    const pago = Number(l.cliente_pago) || 0;
    const escola = (Number(l.enviado_escola) || 0) > 0;
    if (pago + 0.005 < min) return { key: "prevista", rotulo: "Prevista", cls: "badge-warn", nota: "Libera quando o cliente pagar " + money(min) + " (faltam " + money(min - pago) + ")" + (escola ? "" : " e o valor da escola for pago") };
    if (!escola) return { key: "retida", rotulo: "Retida", cls: "badge-warn", nota: "Cliente já pagou o mínimo; libera quando o valor da escola for pago" };
    return { key: "liberada", rotulo: "Liberada", cls: "badge-good", nota: "" };
  }

  function linhas() {
    if (!dados) return [];
    const min = Number(dados.min_pago) || 500;
    return (dados.linhas || []).map(l => ({ ...l, sit: situacao(l, min), prox: null }));
  }

  async function carregar() {
    if (carregando) return;
    carregando = true; erro = false;
    const args = modoGestor() ? { p_todos: true } : (typeof viewAs !== "undefined" && viewAs.active && viewAs.userId ? { p_consultor: viewAs.userId } : {});
    const { data, error } = await supabase.rpc("get_minhas_comissoes", args);
    carregando = false;
    if (error) { console.error("Minhas comissões:", error); erro = true; dados = null; }
    else dados = data;
    desenhar();
  }

  function desenhar() {
    const root = document.getElementById("mc-root");
    if (!root) return;
    if (erro) { root.innerHTML = '<p class="muted-note">Não foi possível carregar suas comissões agora. Tente atualizar a página.</p>'; return; }
    if (!dados) { root.innerHTML = '<p class="muted-note">Carregando…</p>'; return; }
    const todasSemPeriodo = linhas();
    /* abas de Ano/Mês (mesmo filtro do Financeiro), pela data da venda */
    const periodoOn = typeof finPerActive === "function" && finPerActive("mincom");
    /* base dos cartões e das contagens: período + consultor + tipo + busca (só a situação filtra apenas a tabela) */
    const q = filtro.q.trim().toLowerCase();
    const todas = todasSemPeriodo.filter(l =>
      (typeof finPerOk !== "function" || finPerOk("mincom", l.data)) &&
      (!filtro.tipo || l.tipo === filtro.tipo) &&
      (!filtro.consultor || l.consultor_id === filtro.consultor) &&
      (!q || String(l.aluno || "").toLowerCase().includes(q)));
    const prox = proximoPagamento(new Date());
    const agora = new Date();
    const doMes = l => l.sit.key === "paga" && l.pago_em && new Date(l.pago_em).getMonth() === agora.getMonth() && new Date(l.pago_em).getFullYear() === agora.getFullYear();
    const soma = (arr) => Math.round(arr.reduce((a, l) => a + (Number(l.comissao) || 0), 0) * 100) / 100;
    const liberadas = todas.filter(l => l.sit.key === "liberada");
    const previstas = todas.filter(l => l.sit.key === "prevista" || l.sit.key === "retida");
    const recebidoMes = periodoOn ? todas.filter(l => l.sit.key === "paga") : todas.filter(doMes);
    const recebidoTotal = todas.filter(l => l.sit.key === "paga");

    const lista = todas.filter(l => !filtro.status || l.sit.key === filtro.status);

    const gestor = modoGestor();
    const consultores = gestor ? Array.from(new Map(todasSemPeriodo.filter(l => l.consultor_id).map(l => [l.consultor_id, l.consultor || "—"])).entries()).sort((a, b) => String(a[1]).localeCompare(String(b[1]))) : [];
    const ICO = {
      ok: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
      clock: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
      cal: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
      wallet: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h13v4"/><path d="M3 7v11a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2z"/><circle cx="16.5" cy="14.5" r="1"/></svg>',
      search: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
      down: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg>',
      info: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>'
    };
    const card = (cls, ico, rot, val, sub, n) => `<div class="mc-card ${cls}"><div class="mc-card-top"><span class="mc-ico">${ico}</span><span class="mc-card-label">${rot}</span>${n != null ? `<span class="mc-count">${n}</span>` : ""}</div><div class="mc-card-val">${val}</div><div class="mc-card-sub">${sub || "&nbsp;"}</div></div>`;
    const cores = ["#3167a1", "#0f9d8a", "#8b5cf6", "#e2733d", "#d6457a", "#4f7cff", "#7a8b2c"];
    const avatar = nome => {
      const n = String(nome || "?").trim();
      const ini = n.split(/\s+/).slice(0, 2).map(p => p[0]).join("").toUpperCase() || "?";
      let h = 0; for (const c of n) h = (h * 31 + c.charCodeAt(0)) >>> 0;
      return `<span class="mc-av" style="background:${cores[h % cores.length]}">${esc(ini)}</span>`;
    };
    const linhaHtml = l => {
      const tipo = l.tipo === "acomodacao" ? '<span class="mc-tipo t-acom">Acomodação</span>' : '<span class="mc-tipo t-curso">Curso</span>';
      let cli = '<span class="mc-dim">—</span>';
      if (l.tipo === "curso") {
        const pg = Number(l.cliente_pago) || 0, tot = Number(l.valor) || 0;
        const pc = tot > 0 ? Math.max(0, Math.min(100, Math.round(pg / tot * 100))) : 0;
        cli = `<div class="mc-pg"><div class="mc-pg-top"><b>${money(pg)}</b>${l.parcelas ? `<span>${l.parcelas_pagas}/${l.parcelas} parc.</span>` : ""}</div><div class="mc-bar"><i style="width:${pc}%"></i></div></div>`;
      }
      const quando = l.sit.key === "liberada" ? `Pagamento em ${dmy(prox)}` : l.sit.nota;
      return `<tr>
        <td class="mc-date">${dmy(new Date(l.data))}</td>
        ${gestor ? `<td><span class="mc-cons">${avatar(l.consultor)}<span>${esc(l.consultor || "Sem consultor")}</span></span></td>` : ""}
        <td class="mc-cli">${typeof leadLink === "function" ? leadLink(l.lead_id, l.aluno || "—") : esc(l.aluno)}</td>
        <td class="mc-esc">${esc(l.escola || "—")}</td>
        <td>${tipo}</td>
        <td class="mc-num">${money(l.valor)}</td>
        <td class="mc-num mc-com" title="${l.comissao == null || l.sem_comissao ? "" : esc(money(l.valor) + " × " + l.pct + "%")}">${l.sem_comissao ? (l.participacao != null ? money(l.participacao) : '<span class="mc-dim" title="A parte do lucro é definida quando o Net da escola for lançado pelo financeiro">A definir</span>') : (l.comissao == null ? '<span class="mc-dim" title="O valor é definido quando o Net da escola for lançado pelo financeiro">A definir</span>' : money(l.comissao))}</td>
        <td>${cli}</td>
        <td><span class="mc-pill k-${l.sit.key}"><i></i>${l.sit.rotulo}</span>${quando ? `<div class="mc-nota">${esc(quando)}</div>` : ""}</td>
      </tr>`;
    };
    const cont = k => todas.filter(l => l.sit.key === k).length;
    const chips = [["", "Todas", todas.length], ["liberada", "Liberada", cont("liberada")], ["prevista", "Prevista", cont("prevista")], ["retida", "Retida", cont("retida")], ["calculo", "Em cálculo", cont("calculo")], ["paga", "Paga", cont("paga")], ["socio", "Sócio", cont("socio")]]
      .map(([v, r, n]) => `<button type="button" class="mc-chip ${filtro.status === v ? "on" : ""}" data-mc-status="${v}">${r}<span>${n}</span></button>`).join("");
    root.innerHTML = `
      <div class="mc-cards">
        ${card("c-ok", ICO.ok, "Liberada a receber", money(soma(liberadas)), `Próximo pagamento: <b>${dmy(prox)}</b>`, liberadas.length)}
        ${card("c-wait", ICO.clock, "Prevista / retida", money(soma(previstas)), "Depende do cliente ou da escola", previstas.length)}
        ${periodoOn
          ? card("c-month", ICO.cal, "Recebido no período", money(soma(recebidoMes)), "Vendas do período já pagas", recebidoMes.length) + card("c-total", ICO.wallet, "Total do período", money(soma(todas)), "Todas as comissões das vendas do período", todas.length)
          : card("c-month", ICO.cal, "Recebido no mês", money(soma(recebidoMes)), "Comissões pagas neste mês", recebidoMes.length) + card("c-total", ICO.wallet, "Recebido (total)", money(soma(recebidoTotal)), "Desde o início", recebidoTotal.length)}
      </div>
      <details class="mc-info"><summary>${ICO.info}<span>Como a comissão é liberada e paga</span></summary>
        <ul>
          <li><b>Curso:</b> libera quando o cliente já pagou <b>${money(dados.min_pago)}</b> <u>e</u> o valor da escola foi pago. Se um dos dois faltar, não libera.</li>
          <li><b>Acomodação:</b> libera quando o cliente quita o curso <u>e</u> o financeiro registra o pagamento ao fornecedor da acomodação.</li>
          <li><b>Pagamento:</b> quinzenal, no dia <b>15</b> e no <b>último dia útil</b> do mês.</li>
        </ul>
      </details>
      <div class="mc-panel">
        <div class="mc-tools">
          <label class="mc-search">${ICO.search}<input type="search" id="mc-q" placeholder="Buscar cliente…" value="${esc(filtro.q)}"></label>
          ${gestor ? `<select id="mc-consultor" class="mc-sel"><option value="">Todos os consultores</option>${consultores.map(([id, n]) => `<option value="${esc(id)}" ${filtro.consultor === id ? "selected" : ""}>${esc(n)}</option>`).join("")}</select>` : ""}
          <select id="mc-tipo" class="mc-sel">
            <option value="">Curso e acomodação</option>
            <option value="curso" ${filtro.tipo === "curso" ? "selected" : ""}>Só curso</option>
            <option value="acomodacao" ${filtro.tipo === "acomodacao" ? "selected" : ""}>Só acomodação</option>
          </select>
          <span class="mc-grow"></span>
          <button type="button" class="mc-export" id="mc-export">${ICO.down}<span>Exportar CSV</span></button>
        </div>
        <div class="mc-per" data-fin-per="mincom"></div>
        <div class="mc-chips">${chips}</div>
        <div class="mc-scroll"><table class="mc-table" id="mc-table">
          <thead><tr><th>Data</th>${gestor ? "<th>Consultor</th>" : ""}<th>Cliente</th><th>Escola</th><th>Tipo</th><th class="r">Valor</th><th class="r">Comissão</th><th>Cliente pagou</th><th>Situação</th></tr></thead>
          <tbody>${lista.map(linhaHtml).join("")}</tbody>
          <tfoot><tr><td colspan="${gestor ? 6 : 5}">${lista.length} linha(s)</td><td class="r mc-com">${money(soma(lista))}</td><td colspan="2"></td></tr></tfoot>
        </table></div>
        ${lista.length === 0 ? '<div class="mc-empty">Nenhuma comissão encontrada com esses filtros.</div>' : ""}
      </div>`;
    if (typeof finPerMount === "function") finPerMount("mincom", todasSemPeriodo.map(l => l.data));
    root._lista = lista;
  }

  function exportar() {
    const root = document.getElementById("mc-root");
    const lista = (root && root._lista) || [];
    const campo = v => `"${String(v == null ? "" : v).replace(/"/g, '""')}"`;
    const rows = [["Data da venda", "Consultor", "Cliente", "Escola", "Tipo", "Valor da venda", "%", "Minha comissão", "Cliente já pagou", "Situação", "Observação"]]
      .concat(lista.map(l => [dmy(new Date(l.data)), l.consultor || "Sem consultor", l.aluno, l.escola || "", l.tipo === "acomodacao" ? "Acomodação" : "Curso", l.valor, l.pct == null ? "" : l.pct, l.sem_comissao ? (l.participacao != null ? l.participacao : "") : (l.comissao == null ? "" : l.comissao), l.tipo === "curso" ? l.cliente_pago : "", l.sit.rotulo, l.sit.nota]));
    const csv = "﻿" + rows.map(r => r.map(campo).join(";")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = "minhas-comissoes.csv";
    document.body.appendChild(a); a.click(); a.remove();
  }

  document.addEventListener("input", e => {
    if (e.target && e.target.id === "mc-q") { filtro.q = e.target.value; const p = e.target.selectionStart; desenhar(); const n = document.getElementById("mc-q"); if (n) { n.focus(); try { n.setSelectionRange(p, p); } catch (x) {} } }
  });
  document.addEventListener("change", e => {
    if (!e.target) return;
    if (e.target.id === "mc-consultor") { filtro.consultor = e.target.value; desenhar(); }
    if (e.target.id === "mc-tipo") { filtro.tipo = e.target.value; desenhar(); }
  });
  document.addEventListener("click", e => {
    const t = e.target && e.target.closest ? e.target : null;
    if (!t) return;
    if (t.closest("#mc-export")) { exportar(); return; }
    const ch = t.closest("[data-mc-status]");
    if (ch) { filtro.status = ch.getAttribute("data-mc-status"); desenhar(); }
  });

  if (typeof FIN_PER_RERENDER !== "undefined") FIN_PER_RERENDER.mincom = desenhar;
  window.renderMinhasComissoes = function () {
    if (modoGestor()) {
      const t = document.getElementById("view-title"); if (t) t.textContent = "Comissões por consultor";
      const n = document.querySelector('.nav-item[data-view="mincomissoes"] span:last-child'); if (n) n.textContent = "Comissões por consultor";
    }
    desenhar(); carregar();
  };
})();
