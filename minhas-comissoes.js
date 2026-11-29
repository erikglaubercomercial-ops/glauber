/* Minhas comissões — planilha de acompanhamento do consultor (só leitura).
   Dados: RPC get_minhas_comissoes (o banco devolve apenas as linhas do próprio consultor; sem custo, lucro ou divisão com sócios).
   Regras mostradas:
   • Comissão do curso: liberada quando o cliente já pagou o mínimo (commission_settings.release_min_paid, hoje € 500) E o valor da escola foi enviado/pago.
   • Comissão da acomodação: liberada com o custo informado, o custo enviado e o curso quitado pelo cliente.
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
    if (l.status === "Pago") return { key: "paga", rotulo: "Paga", cls: "badge-good", nota: l.pago_em ? "em " + dmy(new Date(l.pago_em)) : "" };
    if (l.status === "Em cálculo") return { key: "calculo", rotulo: "Em cálculo", cls: "badge-warn", nota: "Aguardando o financeiro fechar o valor da venda" };
    if (l.tipo === "acomodacao") {
      if (!l.custo_informado) return { key: "retida", rotulo: "Retida", cls: "badge-warn", nota: "Aguardando o custo da acomodação" };
      if (!l.quitado) return { key: "retida", rotulo: "Retida", cls: "badge-warn", nota: "Libera quando o cliente quitar o curso (falta " + money(l.falta_cliente) + ")" };
      if (!l.custo_enviado) return { key: "retida", rotulo: "Retida", cls: "badge-warn", nota: "Libera quando o custo for enviado ao fornecedor" };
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
    if (carregando && !dados) { root.innerHTML = '<p class="muted-note">Carregando…</p>'; return; }
    if (erro) { root.innerHTML = '<p class="muted-note">Não foi possível carregar suas comissões agora. Tente atualizar a página.</p>'; return; }
    const todas = linhas();
    const prox = proximoPagamento(new Date());
    const agora = new Date();
    const doMes = l => l.sit.key === "paga" && l.pago_em && new Date(l.pago_em).getMonth() === agora.getMonth() && new Date(l.pago_em).getFullYear() === agora.getFullYear();
    const soma = (arr) => Math.round(arr.reduce((a, l) => a + (Number(l.comissao) || 0), 0) * 100) / 100;
    const liberadas = todas.filter(l => l.sit.key === "liberada");
    const previstas = todas.filter(l => l.sit.key === "prevista" || l.sit.key === "retida");
    const recebidoMes = todas.filter(doMes);
    const recebidoTotal = todas.filter(l => l.sit.key === "paga");

    const q = filtro.q.trim().toLowerCase();
    const lista = todas.filter(l =>
      (!filtro.status || l.sit.key === filtro.status) &&
      (!filtro.tipo || l.tipo === filtro.tipo) &&
      (!filtro.consultor || l.consultor_id === filtro.consultor) &&
      (!q || String(l.aluno || "").toLowerCase().includes(q)));

    const gestor = modoGestor();
    const consultores = gestor ? Array.from(new Map(todas.filter(l => l.consultor_id).map(l => [l.consultor_id, l.consultor || "—"])).entries()).sort((a, b) => String(a[1]).localeCompare(String(b[1]))) : [];
    const card = (rot, val, sub, cls) => `<div class="stat-card"><span class="stat-label">${rot}</span><span class="stat-value ${cls || ""}">${val}</span>${sub ? `<span class="muted-note">${sub}</span>` : ""}</div>`;
    const linhaHtml = l => {
      const tipo = l.tipo === "acomodacao" ? `Acomodação${l.descricao ? ": " + esc(l.descricao) : ""}` : "Curso";
      const cli = l.tipo === "curso"
        ? `${money(l.cliente_pago)} <span class="muted-note">${l.parcelas ? `(${l.parcelas_pagas}/${l.parcelas} parc.)` : ""}</span>`
        : "—";
      const quando = l.sit.key === "liberada" ? `<span class="badge badge-good">Pagamento em ${dmy(prox)}</span>` : (l.sit.nota ? `<span class="muted-note">${esc(l.sit.nota)}</span>` : "—");
      const calc = l.comissao == null ? "—" : money(l.comissao);
      return `<tr>
        <td class="cell-muted">${dmy(new Date(l.data))}</td>
        ${modoGestor() ? `<td class="cell-primary">${esc(l.consultor || "Sem consultor")}</td>` : ""}
        <td class="cell-primary">${typeof leadLink === "function" ? leadLink(l.lead_id, l.aluno || "—") : esc(l.aluno)}</td>
        <td class="cell-muted">${tipo}</td>
        <td class="cell-muted">${money(l.valor)}</td>
        <td class="cell-muted">${l.pct == null ? "—" : l.pct + "%"}</td>
        <td class="cell-primary" title="${l.comissao == null ? "" : esc(money(l.valor) + " × " + l.pct + "%")}">${calc}</td>
        <td class="cell-muted">${cli}</td>
        <td><span class="badge ${l.sit.cls}">${l.sit.rotulo}</span></td>
        <td class="cell-muted">${quando}</td>
      </tr>`;
    };
    root.innerHTML = `
      <div class="stat-row">
        ${card("Liberada a receber", money(soma(liberadas)), `Próximo pagamento: <b>${dmy(prox)}</b>`, "stat-good")}
        ${card("Prevista / retida", money(soma(previstas)), "Ainda depende do cliente ou da escola")}
        ${card("Recebido no mês", money(soma(recebidoMes)), "")}
        ${card("Recebido (total)", money(soma(recebidoTotal)), "")}
      </div>
      <p class="muted-note" style="margin:6px 2px 12px;">Pagamentos quinzenais: dia 15 e último dia útil do mês. A comissão do curso é liberada quando o cliente paga ${money(dados.min_pago)} <b>e</b> o valor da escola é pago (se um dos dois faltar, não libera); a da acomodação, quando o cliente quita o curso e o custo é enviado.</p>
      <div class="card">
        <div class="mc-filtros">
          <input type="search" id="mc-q" placeholder="Buscar cliente…" value="${esc(filtro.q)}">
          ${gestor ? `<select id="mc-consultor"><option value="">Todos os consultores</option>${consultores.map(([id, n]) => `<option value="${esc(id)}" ${filtro.consultor === id ? "selected" : ""}>${esc(n)}</option>`).join("")}</select>` : ""}
          <select id="mc-status">
            <option value="">Todas as situações</option>
            ${[["liberada", "Liberada"], ["prevista", "Prevista"], ["retida", "Retida"], ["calculo", "Em cálculo"], ["paga", "Paga"]].map(([v, r]) => `<option value="${v}" ${filtro.status === v ? "selected" : ""}>${r}</option>`).join("")}
          </select>
          <select id="mc-tipo">
            <option value="">Curso e acomodação</option>
            <option value="curso" ${filtro.tipo === "curso" ? "selected" : ""}>Só curso</option>
            <option value="acomodacao" ${filtro.tipo === "acomodacao" ? "selected" : ""}>Só acomodação</option>
          </select>
          <span class="spacer"></span>
          <button type="button" class="btn btn-ghost btn-sm" id="mc-export">Exportar planilha (CSV)</button>
        </div>
        <div class="table-wrap"><table class="data-table" id="mc-table">
          <thead><tr><th>Data da venda</th>${gestor ? "<th>Consultor</th>" : ""}<th>Cliente</th><th>Tipo</th><th>Valor da venda</th><th>%</th><th>Minha comissão</th><th>Cliente já pagou</th><th>Situação</th><th>Quando recebo</th></tr></thead>
          <tbody>${lista.map(linhaHtml).join("")}</tbody>
          <tfoot><tr><td colspan="${gestor ? 6 : 5}" class="cell-muted">${lista.length} linha(s) filtrada(s)</td><td class="cell-primary">${money(soma(lista))}</td><td colspan="3"></td></tr></tfoot>
        </table></div>
        ${lista.length === 0 ? '<p class="empty-state" style="padding:18px;">Nenhuma comissão encontrada.</p>' : ""}
      </div>`;
    root._lista = lista;
  }

  function exportar() {
    const root = document.getElementById("mc-root");
    const lista = (root && root._lista) || [];
    const campo = v => `"${String(v == null ? "" : v).replace(/"/g, '""')}"`;
    const rows = [["Data da venda", "Consultor", "Cliente", "Tipo", "Valor da venda", "%", "Minha comissão", "Cliente já pagou", "Situação", "Observação"]]
      .concat(lista.map(l => [dmy(new Date(l.data)), l.consultor || "Sem consultor", l.aluno, l.tipo === "acomodacao" ? "Acomodação" : "Curso", l.valor, l.pct == null ? "" : l.pct, l.comissao == null ? "" : l.comissao, l.tipo === "curso" ? l.cliente_pago : "", l.sit.rotulo, l.sit.nota]));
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
    if (e.target.id === "mc-status") { filtro.status = e.target.value; desenhar(); }
    if (e.target.id === "mc-consultor") { filtro.consultor = e.target.value; desenhar(); }
    if (e.target.id === "mc-tipo") { filtro.tipo = e.target.value; desenhar(); }
  });
  document.addEventListener("click", e => { if (e.target && e.target.id === "mc-export") exportar(); });

  window.renderMinhasComissoes = function () {
    if (modoGestor()) {
      const t = document.getElementById("view-title"); if (t) t.textContent = "Comissões por consultor";
      const n = document.querySelector('.nav-item[data-view="mincomissoes"] span:last-child'); if (n) n.textContent = "Comissões por consultor";
    }
    desenhar(); carregar();
  };
})();
