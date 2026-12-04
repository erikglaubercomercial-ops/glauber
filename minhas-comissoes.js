/* Minhas comissões — planilha de acompanhamento do consultor (só leitura).
   Dados: RPC get_minhas_comissoes (o banco devolve apenas as linhas do próprio consultor; sem custo, lucro ou divisão com sócios).
   Regras mostradas:
   • Comissão do curso: liberada quando o cliente já pagou o mínimo (commission_settings.release_min_paid, hoje € 500) E o valor da escola foi enviado/pago.
   • Comissão da acomodação: liberada com o custo informado, o pagamento ao fornecedor registrado e o curso quitado pelo cliente.
   • Pagamento quinzenal: dia 15 e último dia útil do mês. */
(function () {
  "use strict";
  let dados = null, carregando = false, erro = false;
  const filtro = { q: "", status: "", tipo: "", consultor: "", vendedor: "", socio: "", influ: "" };
  /* Ganhos de sócio (RPC get_ganhos_socio): a parte do sócio no lucro de TODAS as vendas */
  let ganhos = null;
  let modo = "comissoes";
  try { const m = localStorage.getItem("mc-modo"); modo = m === "ganhos" || m === "influ" ? m : "comissoes"; } catch (e) { /* sem armazenamento */ }
  const temGanhos = () => !!(ganhos && (ganhos.socio_pct != null || (ganhos.socios || []).length > 0));
  /* ADM/Financeiro/Sócio: veem as linhas de todos os consultores (com filtro por consultor), sem precisar trocar a visão */
  const modoGestor = () => !!(typeof session !== "undefined" && session && session.role !== "Consultor" && session.role !== "Influencer");
  /* Influenciador: vê as vendas da origem dele e a etapa da comissão de cada uma (RPC get_comissoes_influenciador; a venda que
     ainda não tem comissão gerada aparece como "Em cálculo", como já acontece com as consultoras). Em "Ver como", mostra todas (só leitura). */
  const ehInf = () => !!(typeof session !== "undefined" && session && session.role === "Influencer");
  let inf = null;
  /* "Ver como" uma pessoa: o banco continua sabendo que é o ADM, então a pessoa vista vai como parâmetro */
  const vistaComo = () => (typeof viewAs !== "undefined" && viewAs.active && viewAs.userId ? viewAs.userId : null);
  const socioArgs = () => (filtro.socio ? { p_socio: filtro.socio } : (vistaComo() ? { p_socio: vistaComo() } : {}));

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
    if (ehInf()) {
      const r = await supabase.rpc("get_comissoes_influenciador", vistaComo() ? { p_user: vistaComo() } : { p_todos: !!(typeof viewAs !== "undefined" && viewAs.active) });
      carregando = false;
      if (r.error) { console.error("Comissões do influenciador:", r.error); erro = true; inf = null; } else inf = r.data;
      desenhar();
      return;
    }
    const args = modoGestor() ? { p_todos: true } : (typeof viewAs !== "undefined" && viewAs.active && viewAs.userId ? { p_consultor: viewAs.userId } : {});
    const [rc, rg, ri] = await Promise.all([
      supabase.rpc("get_minhas_comissoes", args),
      supabase.rpc("get_ganhos_socio", socioArgs()),
      modoGestor() ? supabase.rpc("get_comissoes_influenciador", { p_todos: true }) : Promise.resolve({ error: true }),
    ]);
    inf = ri.error ? null : ri.data;
    carregando = false;
    if (rc.error) { console.error("Minhas comissões:", rc.error); erro = true; dados = null; }
    else dados = rc.data;
    ganhos = rg.error ? null : rg.data;
    if (rg.error) console.warn("Ganhos de sócio:", rg.error);
    desenhar();
  }
  async function recarregarGanhos() {
    const rg = await supabase.rpc("get_ganhos_socio", socioArgs());
    ganhos = rg.error ? null : rg.data;
    desenhar();
  }

  const ICO = {
    ok: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
    clock: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    cal: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
    wallet: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h13v4"/><path d="M3 7v11a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2z"/><circle cx="16.5" cy="14.5" r="1"/></svg>',
    search: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    down: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg>',
    info: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>'
  };

  function desenhar() {
    const root = document.getElementById("mc-root");
    if (!root) return;
    if (erro) { root.innerHTML = '<p class="muted-note">Não foi possível carregar suas comissões agora. Tente atualizar a página.</p>'; return; }
    if (ehInf()) { if (!inf) { root.innerHTML = '<p class="muted-note">Carregando…</p>'; return; } desenharInfluenciador(root, false); return; }
    if (!dados) { root.innerHTML = '<p class="muted-note">Carregando…</p>'; return; }
    if (modo === "ganhos" && temGanhos()) { desenharGanhos(root); return; }
    if (modo === "influ" && modoGestor() && inf) { desenharInfluenciador(root, true); return; }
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
    /* valor que a coluna "Comissão" mostra em cada linha: venda de sócio mostra a parte dele no lucro, as demais a comissão (null = "A definir") */
    const valorLinha = l => l.sem_comissao ? (l.participacao != null ? Number(l.participacao) : null) : (l.comissao == null ? null : Number(l.comissao));
    const somaVis = arr => Math.round(arr.reduce((a, l) => a + (valorLinha(l) || 0), 0) * 100) / 100;
    const liberadas = todas.filter(l => l.sit.key === "liberada");
    const previstas = todas.filter(l => l.sit.key === "prevista" || l.sit.key === "retida");
    const recebidoMes = periodoOn ? todas.filter(l => l.sit.key === "paga") : todas.filter(doMes);
    const recebidoTotal = todas.filter(l => l.sit.key === "paga");

    const lista = todas.filter(l => !filtro.status || l.sit.key === filtro.status);

    const gestor = modoGestor();
    const consultores = gestor ? Array.from(new Map(todasSemPeriodo.filter(l => l.consultor_id).map(l => [l.consultor_id, l.consultor || "—"])).entries()).sort((a, b) => String(a[1]).localeCompare(String(b[1]))) : [];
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
        <td class="mc-num mc-com" title="${l.comissao == null || l.sem_comissao ? "" : esc(l.pct + (l.tipo === "acomodacao" ? "% do lucro da acomodação" : "% do ganho do curso (mais o ganho da passagem, se houver)"))}">${l.sem_comissao ? (l.participacao != null ? money(l.participacao) : '<span class="mc-dim" title="A parte do lucro é definida quando o Net da escola for lançado pelo financeiro">A definir</span>') : (l.comissao == null ? '<span class="mc-dim" title="O valor é definido quando o Net da escola for lançado pelo financeiro">A definir</span>' : money(l.comissao))}</td>
        <td>${cli}</td>
        <td><span class="mc-pill k-${l.sit.key}" data-rg-go="${l.sit.key === "calculo" ? "calculo" : (l.sit.key === "liberada" || l.sit.key === "paga" ? "pagamento" : "liberacao")}" title="Ver a regra no guia"><i></i>${l.sit.rotulo}</span>${quando ? `<div class="mc-nota">${esc(quando)}</div>` : ""}</td>
      </tr>`;
    };
    const cont = k => todas.filter(l => l.sit.key === k).length;
    const chips = [["", "Todas", todas.length], ["liberada", "Liberada", cont("liberada")], ["prevista", "Prevista", cont("prevista")], ["retida", "Retida", cont("retida")], ["calculo", "Em cálculo", cont("calculo")], ["paga", "Paga", cont("paga")], ["socio", "Sócio", cont("socio")]]
      .map(([v, r, n]) => `<button type="button" class="mc-chip ${filtro.status === v ? "on" : ""}" data-mc-status="${v}">${r}<span>${n}</span></button>`).join("");
    /* vendas de sócio (Erik, Caio) não têm comissão de consultor: o valor deles é a parte no lucro. Entram no topo para o número seguir o consultor escolhido */
    const socRows = todas.filter(l => l.sem_comissao);
    const consRows = todas.filter(l => !l.sem_comissao);
    const socCalc = socRows.filter(l => l.participacao != null);
    const socAguardaNet = socRows.length - socCalc.length;
    const somaSocio = Math.round(socCalc.reduce((a, l) => a + (Number(l.participacao) || 0), 0) * 100) / 100;
    let cardsHtml;
    if (socRows.length && !consRows.length) {
      /* só vendas de sócio na seleção (ex.: consultor = Caio ou Erik) */
      const vendido = Math.round(socRows.reduce((a, l) => a + (Number(l.valor) || 0), 0) * 100) / 100;
      cardsHtml = card("c-ok", ICO.ok, "Participação no lucro", money(somaSocio), "Parte do sócio nas vendas já calculadas", socCalc.length)
        + card("c-wait", ICO.clock, "Aguardando Net", String(socAguardaNet), "Entram assim que o Net da escola for lançado")
        + card("c-month", ICO.cal, periodoOn ? "Vendas do período" : "Vendas", money(vendido), "Valor total vendido", socRows.length);
    } else {
      cardsHtml = card("c-ok", ICO.ok, "Liberada a receber", money(soma(liberadas)), `Próximo pagamento: <b>${dmy(prox)}</b>`, liberadas.length)
        + card("c-wait", ICO.clock, "Prevista / retida", money(soma(previstas)), "Depende do cliente ou da escola", previstas.length)
        + (periodoOn
          ? card("c-month", ICO.cal, "Recebido no período", money(soma(recebidoMes)), "Vendas do período já pagas", recebidoMes.length) + card("c-total", ICO.wallet, "Total do período", money(soma(todas)), "Todas as comissões das vendas do período", todas.length)
          : card("c-month", ICO.cal, "Recebido no mês", money(soma(recebidoMes)), "Comissões pagas neste mês", recebidoMes.length) + card("c-total", ICO.wallet, "Recebido (total)", money(soma(recebidoTotal)), "Desde o início", recebidoTotal.length))
        + (socRows.length ? card("c-ok", ICO.wallet, "Participação de sócios", money(somaSocio), "Parte dos sócios no lucro das vendas deles" + (socAguardaNet ? " · " + socAguardaNet + " aguardando Net" : ""), socCalc.length) : "");
    }
    root.innerHTML = `
      ${modosHtml()}
      <div class="mc-cards">${cardsHtml}</div>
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
          <button type="button" class="mc-help" data-rg-go="liberacao" title="Abrir o guia de regras de comissão"><b>?</b><span>Como funciona</span></button><button type="button" class="mc-export" id="mc-export">${ICO.down}<span>Exportar CSV</span></button>
        </div>
        <div class="mc-per" data-fin-per="mincom"></div>
        <div class="mc-chips">${chips}</div>
        <div class="mc-scroll"><table class="mc-table" id="mc-table">
          <thead><tr><th>Data</th>${gestor ? "<th>Consultor</th>" : ""}<th>Cliente</th><th>Escola</th><th>Tipo</th><th class="r">Valor</th><th class="r">Comissão</th><th>Cliente pagou</th><th>Situação</th></tr></thead>
          <tbody>${lista.map(linhaHtml).join("")}</tbody>
          <tfoot><tr><td colspan="${gestor ? 6 : 5}">${lista.length} linha(s)${lista.some(l => valorLinha(l) == null) ? " · " + lista.filter(l => valorLinha(l) == null).length + " a definir (fora do total)" : ""}</td><td class="r mc-com">${money(somaVis(lista))}${lista.some(l => l.sem_comissao) && lista.some(l => !l.sem_comissao) ? `<div class="mc-foot-det">comissões ${money(somaVis(lista.filter(l => !l.sem_comissao)))} + sócios ${money(somaVis(lista.filter(l => l.sem_comissao)))}</div>` : ""}</td><td colspan="2"></td></tr></tfoot>
        </table></div>
        ${lista.length === 0 ? '<div class="mc-empty">Nenhuma comissão encontrada com esses filtros.</div>' : ""}
      </div>`;
    if (typeof finPerMount === "function") finPerMount("mincom", todasSemPeriodo.map(l => l.data));
    root._lista = lista;
  }

  const SVG_PERC = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 5 5 19"/><circle cx="7" cy="7" r="2.5"/><circle cx="17" cy="17" r="2.5"/></svg>';
  const SVG_TREND = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 17 6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg>';
  const SVG_OK = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';
  const SVG_CLOCK = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';

  function modosHtml() {
    const lista = [["comissoes", modoGestor() ? "Comissões por consultor" : "Minhas comissões"]];
    if (temGanhos()) lista.push(["ganhos", "Ganhos de sócio"]);
    if (modoGestor() && inf) lista.push(["influ", "Comissões de influenciadores"]);
    if (lista.length < 2) return "";
    return `<div class="mc-modos">${lista.map(([k, r]) => `<button type="button" class="mc-modo ${modo === k ? "on" : ""}" data-mc-modo="${k}">${r}</button>`).join("")}</div>`;
  }

  /* sócios para o seletor (ADM/Financeiro/Sócio): um por percentual, preferindo o nome curto (Erik tem dois logins) */
  function sociosParaSeletor() {
    const m = new Map();
    (ganhos.socios || []).forEach(x => {
      const cur = m.get(String(x.pct));
      if (!cur || (/^[^.@]+$/.test(x.nome) && !/^[^.@]+$/.test(cur.nome))) m.set(String(x.pct), x);
    });
    return Array.from(m.values()).sort((a, b) => String(a.nome).localeCompare(String(b.nome)));
  }

  function desenharGanhos(root) {
    const pct = Number(ganhos.socio_pct) || 0;
    const todasG = (ganhos.linhas || []);
    const q = filtro.q.trim().toLowerCase();
    const filtradas = todasG.filter(l =>
      (typeof finPerOk !== "function" || finPerOk("mincom", l.data)) &&
      (!filtro.vendedor || (filtro.vendedor === "__none" ? !l.vendedor_id : l.vendedor_id === filtro.vendedor)) &&
      (!q || String(l.aluno || "").toLowerCase().includes(q)));
    const calc = filtradas.filter(l => l.net_lancado);
    const soma = (arr, k) => Math.round(arr.reduce((a, l) => a + (Number(l[k]) || 0), 0) * 100) / 100;
    const vendedores = Array.from(new Map(todasG.filter(l => l.vendedor_id).map(l => [l.vendedor_id, l.vendedor || "—"])).entries()).sort((a, b) => String(a[1]).localeCompare(String(b[1])));
    const temSemVend = todasG.some(l => !l.vendedor_id);
    const socios = modoGestor() ? sociosParaSeletor() : [];
    const cores = ["#3167a1", "#0f9d8a", "#8b5cf6", "#e2733d", "#d6457a", "#4f7cff", "#7a8b2c"];
    const avatar = nome => {
      const n = String(nome || "?").trim();
      const ini = n.split(/\s+/).slice(0, 2).map(p => p[0]).join("").toUpperCase() || "?";
      let h = 0; for (const c of n) h = (h * 31 + c.charCodeAt(0)) >>> 0;
      return `<span class="mc-av" style="background:${cores[h % cores.length]}">${esc(ini)}</span>`;
    };
    const card = (cls, ico, rot, val, sub, n) => `<div class="mc-card ${cls}"><div class="mc-card-top"><span class="mc-ico">${ico}</span><span class="mc-card-label">${rot}</span>${n != null ? `<span class="mc-count">${n}</span>` : ""}</div><div class="mc-card-val">${val}</div><div class="mc-card-sub">${sub || "&nbsp;"}</div></div>`;
    const linhaG = l => `<tr>
        <td class="mc-date">${dmy(new Date(l.data))}</td>
        <td class="mc-cli">${typeof leadLink === "function" ? leadLink(l.lead_id, l.aluno || "—") : esc(l.aluno)}</td>
        <td class="mc-esc">${esc(l.escola || "—")}</td>
        <td><span class="mc-cons">${avatar(l.vendedor)}<span>${esc(l.vendedor || "Sem consultor")}</span></span></td>
        <td class="mc-num">${money(l.valor)}</td>
        <td class="mc-num">${l.net_lancado ? money(l.lucro) : '<span class="mc-dim">—</span>'}</td>
        <td class="mc-num mc-com">${l.net_lancado ? money(l.parte) : '<span class="mc-dim" title="Definido quando o Net da escola for lançado na Partilha por venda">A definir</span>'}</td>
        <td>${l.net_lancado ? '<span class="mc-pill k-liberada"><i></i>Calculado</span>' : '<span class="mc-pill k-calculo"><i></i>Aguardando Net</span><div class="mc-nota">O financeiro precisa lançar o Net da escola</div>'}</td>
      </tr>`;
    root.innerHTML = `
      ${modosHtml()}
      <div class="mc-cards">
        ${card("c-ok", SVG_PERC, "Minha parte (" + pct + "%)", money(soma(calc, "parte")), "Sobre o lucro das vendas já calculadas", calc.length)}
        ${card("c-month", SVG_TREND, "Lucro das vendas", money(soma(calc, "lucro")), "Base da divisão de todas as vendas calculadas")}
        ${card("c-total", SVG_OK, "Vendas calculadas", String(calc.length), "Com o Net da escola lançado")}
        ${card("c-wait", SVG_CLOCK, "Aguardando Net", String(filtradas.length - calc.length), "Entram assim que o Net for lançado")}
      </div>
      <details class="mc-info"><summary>${ICO.info}<span>Como a minha parte é calculada</span></summary>
        <ul>
          <li><b>Sócio:</b> você não recebe comissão de consultor. Recebe <b>${pct}%</b> do <b>lucro de cada venda</b>, de todos os consultores, nas vendas fechadas a partir de 01/11/2026.</li>
          <li><b>Lucro da venda:</b> ganho da Peregrinos no curso, na acomodação e na passagem, já descontados os custos e as comissões das consultoras, mais a sobra do curso.</li>
          <li><b>Divisão do lucro:</b> 30% caixa reserva, 30% Caio e 40% Erik.</li>
        </ul>
      </details>
      <div class="mc-panel">
        <div class="mc-tools">
          <label class="mc-search">${ICO.search}<input type="search" id="mc-q" placeholder="Buscar cliente…" value="${esc(filtro.q)}"></label>
          <select id="mc-vendedor" class="mc-sel"><option value="">Todos os vendedores</option>${vendedores.map(([id, n]) => `<option value="${esc(id)}" ${filtro.vendedor === id ? "selected" : ""}>${esc(n)}</option>`).join("")}${temSemVend ? `<option value="__none" ${filtro.vendedor === "__none" ? "selected" : ""}>Sem consultor</option>` : ""}</select>
          ${socios.length > 1 ? `<select id="mc-socio" class="mc-sel" title="Ver os ganhos de qual sócio">${socios.map(x => `<option value="${esc(x.id)}" ${Number(x.pct) === pct ? "selected" : ""}>Ganhos de ${esc(x.nome)} (${Number(x.pct)}%)</option>`).join("")}</select>` : ""}
          <span class="mc-grow"></span>
          <button type="button" class="mc-export" id="mc-export">${ICO.down}<span>Exportar CSV</span></button>
        </div>
        <div class="mc-per" data-fin-per="mincom"></div>
        <div class="mc-scroll"><table class="mc-table" id="mc-table">
          <thead><tr><th>Data</th><th>Cliente</th><th>Escola</th><th>Vendedor</th><th class="r">Valor da venda</th><th class="r">Lucro da venda</th><th class="r">Minha parte (${pct}%)</th><th>Situação</th></tr></thead>
          <tbody>${filtradas.map(linhaG).join("")}</tbody>
          <tfoot><tr><td colspan="6">${filtradas.length} venda(s)</td><td class="r mc-com">${money(soma(calc, "parte"))}</td><td></td></tr></tfoot>
        </table></div>
        ${filtradas.length === 0 ? '<div class="mc-empty">Nenhuma venda encontrada com esses filtros.</div>' : ""}
      </div>`;
    if (typeof finPerMount === "function") finPerMount("mincom", todasG.map(l => l.data));
    root._listaG = filtradas;
  }

  /* ---------- Comissões de influenciador ---------- */
  function sitInf(l, min) {
    const total = Number(l.comissao) || 0, pago = Number(l.pago) || 0, resta = Math.max(0, Math.round((total - pago) * 100) / 100);
    if (l.status === "Pago") return { key: "paga", rotulo: "Paga", resta: 0, nota: l.pago_em ? "em " + dmy(new Date(l.pago_em)) : "" };
    /* venda realizada que ainda não tem linha de comissão: aparece na lista para o influenciador acompanhar a etapa */
    if (l.status === "Em cálculo") return { key: "calculo", rotulo: "Em cálculo", resta: 0, nota: "Venda realizada. O valor da comissão ainda está sendo definido pelo financeiro" };
    const aluno = Number(l.cliente_pago) || 0, escola = (Number(l.enviado_escola) || 0) > 0;
    const parcial = pago > 0.005 ? "Já recebeu " + money(pago) + "; falta " + money(resta) + ". " : "";
    if (aluno + 0.005 >= min && escola) return { key: pago > 0.005 ? "parcial" : "liberada", rotulo: pago > 0.005 ? "Paga em parte" : "Liberada", resta, nota: parcial + "O restante entra no próximo pagamento" };
    if (aluno + 0.005 < min) return { key: "prevista", rotulo: "Retida", resta,
      nota: parcial + "Libera quando o aluno pagar " + money(min) + " (pagou " + money(aluno) + ", faltam " + money(min - aluno) + ")" + (escola ? "" : " e o valor da escola for pago") };
    return { key: "retida", rotulo: "Retida", resta, nota: parcial + "O aluno já pagou os " + money(min) + ". Falta o valor da escola ser pago" };
  }
  function mcCard(cls, ico, rot, val, sub, n) { return `<div class="mc-card ${cls}"><div class="mc-card-top"><span class="mc-ico">${ico}</span><span class="mc-card-label">${rot}</span>${n != null ? `<span class="mc-count">${n}</span>` : ""}</div><div class="mc-card-val">${val}</div><div class="mc-card-sub">${sub || "&nbsp;"}</div></div>`; }

  function desenharInfluenciador(root, todos) {
    const min = Number(inf.min_pago) || 500;
    const prox = proximoPagamento(new Date());
    const all = (inf.linhas || []).map(l => ({ ...l, sit: sitInf(l, min) }));
    const q = filtro.q.trim().toLowerCase();
    const base = all.filter(l =>
      (typeof finPerOk !== "function" || finPerOk("mincom", l.data)) &&
      (!filtro.influ || l.origem === filtro.influ) &&
      (!q || String(l.aluno || "").toLowerCase().includes(q)));
    const lib = base.filter(l => l.sit.key === "liberada" || (l.sit.key === "parcial"));
    const ret = base.filter(l => l.sit.key === "prevista" || l.sit.key === "retida");
    const soma = (arr, k) => Math.round(arr.reduce((a, l) => a + (Number(k === "resta" ? l.sit.resta : l[k]) || 0), 0) * 100) / 100;
    const cnt = ks => base.filter(l => ks.includes(l.sit.key)).length;
    const calc = base.filter(l => l.sit.key === "calculo");
    const chipsDef = [["", "Todas", base.length], ["liberada", "Liberada", cnt(["liberada", "parcial"])], ["retida", "Retida", cnt(["prevista", "retida"])], ["calculo", "Em cálculo", calc.length], ["paga", "Paga", cnt(["paga"])]];
    const casa = l => !filtro.status || (filtro.status === "retida" ? (l.sit.key === "prevista" || l.sit.key === "retida") : filtro.status === "liberada" ? (l.sit.key === "liberada" || l.sit.key === "parcial") : l.sit.key === filtro.status);
    const lista = base.filter(casa);
    const origens = Array.from(new Set(all.map(l => l.origem).filter(Boolean))).sort((a, b) => a.localeCompare(b));
    const turnoTxt = t => { const x = typeof classifyTurnoShift === "function" ? classifyTurnoShift(t) : null; return x ? " · " + x.toUpperCase() : ""; };
    const linha = l => {
      const pg = Number(l.cliente_pago) || 0, tot = Number(l.valor) || 0;
      const pc = tot > 0 ? Math.max(0, Math.min(100, Math.round(pg / tot * 100))) : 0;
      const quando = l.sit.key === "liberada" || l.sit.key === "parcial" ? (l.sit.nota ? l.sit.nota + " · " : "") + "Pagamento em " + dmy(prox) : l.sit.nota;
      return `<tr>
        <td class="mc-date">${dmy(new Date(l.data))}</td>
        ${todos ? `<td class="mc-cli">${esc(l.origem || "—")}</td>` : ""}
        <td class="mc-cli">${typeof leadLink === "function" && !ehInf() ? leadLink(l.lead_id, l.aluno || "—") : esc(l.aluno || "—")}</td>
        <td class="mc-esc">${esc(l.escola || "—")}${turnoTxt(l.turno)}</td>
        ${l.sit.key === "calculo"
          ? '<td class="mc-num"><span class="mc-dim" title="O valor é definido pelo financeiro">A definir</span></td><td class="mc-num mc-dim">—</td><td class="mc-num mc-dim">—</td>'
          : `<td class="mc-num">${money(l.comissao)}</td>
        <td class="mc-num mc-dim">${money(l.pago)}</td>
        <td class="mc-num mc-com">${money(l.sit.resta)}</td>`}
        <td><div class="mc-pg"><div class="mc-pg-top"><b>${money(pg)}</b>${l.parcelas ? `<span>${l.parcelas_pagas}/${l.parcelas} parc.</span>` : ""}</div><div class="mc-bar"><i style="width:${pc}%"></i></div></div></td>
        <td><span class="mc-pill k-${l.sit.key === "parcial" ? "liberada" : l.sit.key}" data-rg-go="${l.sit.key === "calculo" ? "tela" : (l.sit.key === "liberada" || l.sit.key === "parcial" || l.sit.key === "paga" ? "pagamento" : "liberacao")}" data-rg-guia="influenciador" title="Ver a regra no guia"><i></i>${l.sit.rotulo}</span>${quando ? `<div class="mc-nota">${esc(quando)}</div>` : ""}</td>
      </tr>`;
    };
    root.innerHTML = `
      ${modosHtml()}
      <div class="mc-cards">
        ${mcCard("c-ok", ICO.ok, "Liberada a receber", money(soma(lib, "resta")), `Próximo pagamento: <b>${dmy(prox)}</b>`, lib.length)}
        ${mcCard("c-wait", ICO.clock, "Retida", money(soma(ret, "resta")), "Aguardando o aluno ou a escola", ret.length)}
        ${calc.length ? mcCard("c-wait", ICO.clock, "Em cálculo", "A definir", "Vendas aguardando o valor da comissão", calc.length) : ""}
        ${mcCard("c-month", ICO.cal, "Já recebido", money(soma(base, "pago")), "Pagamentos já feitos a você", base.filter(l => (Number(l.pago) || 0) > 0).length)}
        ${mcCard("c-total", ICO.wallet, "Total de comissões", money(soma(base, "comissao")), "Das indicações do período", base.length - calc.length)}
      </div>
      <details class="mc-info"><summary>${ICO.info}<span>Como a comissão é liberada e paga</span></summary>
        <ul>
          <li><b>Liberação:</b> a comissão libera quando o aluno indicado já pagou <b>${money(min)}</b> <u>e</u> o valor da escola foi pago. Se um dos dois faltar, ela fica retida, e a coluna Situação mostra o motivo.</li>
          <li><b>Em cálculo:</b> a venda já foi realizada e o financeiro ainda vai definir o valor da comissão. Quando definir, a linha passa para Retida ou Liberada.</li>
          <li><b>Pagamento:</b> quinzenal, no dia <b>15</b> e no <b>último dia útil</b> do mês.</li>
          <li><b>Valor:</b> definido pela sua origem (valor fixo por turno AM/PM ou percentual da venda).</li>
        </ul>
      </details>
      <div class="mc-panel">
        <div class="mc-tools">
          <label class="mc-search">${ICO.search}<input type="search" id="mc-q" placeholder="Buscar aluno…" value="${esc(filtro.q)}"></label>
          ${todos ? `<select id="mc-influ" class="mc-sel"><option value="">Todos os influenciadores</option>${origens.map(o => `<option value="${esc(o)}" ${filtro.influ === o ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>` : ""}
          <span class="mc-grow"></span>
          <button type="button" class="mc-help" data-rg-go="liberacao" data-rg-guia="influenciador" title="Abrir o guia de regras de comissão"><b>?</b><span>Como funciona</span></button><button type="button" class="mc-export" id="mc-export">${ICO.down}<span>Exportar CSV</span></button>
        </div>
        <div class="mc-per" data-fin-per="mincom"></div>
        <div class="mc-chips">${chipsDef.map(([v, r, n]) => `<button type="button" class="mc-chip ${filtro.status === v ? "on" : ""}" data-mc-status="${v}">${r}<span>${n}</span></button>`).join("")}</div>
        <div class="mc-scroll"><table class="mc-table" id="mc-table">
          <thead><tr><th>Data</th>${todos ? "<th>Influenciador</th>" : ""}<th>Aluno</th><th>Escola</th><th class="r">Comissão</th><th class="r">Já recebido</th><th class="r">A receber</th><th>Aluno pagou</th><th>Situação</th></tr></thead>
          <tbody>${lista.map(linha).join("")}</tbody>
          <tfoot><tr><td colspan="${todos ? 4 : 3}">${lista.length} linha(s)</td><td class="r">${money(soma(lista, "comissao"))}</td><td class="r">${money(soma(lista, "pago"))}</td><td class="r mc-com">${money(soma(lista, "resta"))}</td><td colspan="2"></td></tr></tfoot>
        </table></div>
        ${lista.length === 0 ? '<div class="mc-empty">' + (all.length === 0 ? "Ainda não há vendas das suas indicações. Quando um aluno indicado por você fechar a venda, ela aparece aqui, com a etapa da comissão." : "Nenhuma venda encontrada com esses filtros.") + "</div>" : ""}
      </div>`;
    if (typeof finPerMount === "function") finPerMount("mincom", all.map(l => l.data));
    root._listaI = lista;
  }

  function exportar() {
    const root = document.getElementById("mc-root");
    const campo = v => `"${String(v == null ? "" : v).replace(/"/g, '""')}"`;
    if ((ehInf() || (modo === "influ" && modoGestor())) && root && root._listaI) {
      const rowsI = [["Data", "Influenciador", "Aluno", "Escola", "Comissão", "Já recebido", "A receber", "Aluno já pagou", "Situação", "Observação"]]
        .concat(root._listaI.map(l => [dmy(new Date(l.data)), l.origem || "", l.aluno || "", l.escola || "", l.comissao, l.pago, l.sit.resta, l.cliente_pago, l.sit.rotulo, l.sit.nota]));
      const csvI = "\ufeff" + rowsI.map(r => r.map(campo).join(";")).join("\r\n");
      const aI = document.createElement("a");
      aI.href = URL.createObjectURL(new Blob([csvI], { type: "text/csv;charset=utf-8" }));
      aI.download = "comissoes-influenciador.csv";
      document.body.appendChild(aI); aI.click(); aI.remove();
      return;
    }
    if (modo === "ganhos" && temGanhos()) {
      const g = (root && root._listaG) || [];
      const rowsG = [["Data da venda", "Cliente", "Escola", "Vendedor", "Valor da venda", "Lucro da venda", "Minha parte (" + (Number(ganhos.socio_pct) || 0) + "%)", "Situação"]]
        .concat(g.map(l => [dmy(new Date(l.data)), l.aluno, l.escola || "", l.vendedor || "Sem consultor", l.valor, l.net_lancado ? l.lucro : "", l.net_lancado ? l.parte : "", l.net_lancado ? "Calculado" : "Aguardando Net"]));
      const csvG = "\ufeff" + rowsG.map(r => r.map(campo).join(";")).join("\r\n");
      const aG = document.createElement("a");
      aG.href = URL.createObjectURL(new Blob([csvG], { type: "text/csv;charset=utf-8" }));
      aG.download = "ganhos-de-socio.csv";
      document.body.appendChild(aG); aG.click(); aG.remove();
      return;
    }
    const lista = (root && root._lista) || [];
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
    if (e.target.id === "mc-vendedor") { filtro.vendedor = e.target.value; desenhar(); }
    if (e.target.id === "mc-influ") { filtro.influ = e.target.value; desenhar(); }
    if (e.target.id === "mc-socio") { filtro.socio = e.target.value; recarregarGanhos(); }
  });
  document.addEventListener("click", e => {
    const t = e.target && e.target.closest ? e.target : null;
    if (!t) return;
    if (t.closest("#mc-export")) { exportar(); return; }
    const md = t.closest("[data-mc-modo]");
    if (md) {
      const mv = md.getAttribute("data-mc-modo"); modo = mv === "ganhos" || mv === "influ" ? mv : "comissoes";
      try { localStorage.setItem("mc-modo", modo); } catch (err) { /* sem armazenamento */ }
      desenhar();
      return;
    }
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
