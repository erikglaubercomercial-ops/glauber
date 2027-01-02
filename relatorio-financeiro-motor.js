/* ============================================================
   RELATÓRIO FINANCEIRO · MOTOR — as contas da auditoria financeira, sem tela e sem banco (testável em node).
   Recebe linhas de VENDA (as do assunto "vendas" de relatorios-dados.js) e as listas cruas do CRM e devolve:
     • vendas  — uma linha por venda com resultado projetado, resultado livre, divisão dos sócios, data limite etc.
     • kpis    — cada número com a lista dos itens que o compõem (drill-down)
     • alertas — checklist de qualidade de dados, cada um com os itens envolvidos
   REGRAS DE NEGÓCIO (vieram do pedido; não reinterpretar):
     • Resultado LIVRE da venda = lucro Peregrino + sobra de promoção (o que sobra para dividir).
       Resultado PROJETADO = livre + Budget MKT da venda (a verba que fica retida no caixa de marketing).
       É projetado até o aluno quitar; o caixa realizado é calculado à parte (só pagamentos feitos).
     • Divisão do livre: Erik 40%, Caio 30%, reserva de emergência 30% (alocação do resultado, não despesa). Base mínima 0.
     • Caixa de marketing = Σ Budget MKT das vendas − tráfego pago − pagamentos de influenciador sem venda vinculada.
     • CAC e caixa de marketing nunca juntos na mesma venda (alerta se acontecer).
     • Comissão da escola registrada é só registro do ganho já embutido: não entra como receita.
     • Cliente paga quanto quiser por mês, mas o curso precisa estar quitado 30 dias antes da chegada.
   Depende só de relatorios-motor.js (datas e arredondamento). Usado por relatorio-financeiro.js (tela).
   ============================================================ */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./relatorios-motor.js"));
  else root.RelFin = factory(root.RelMotor);
})(typeof self !== "undefined" ? self : this, function (M) {
  "use strict";

  const r2 = M.arred2;
  const dia = M.diaLocal;
  const n0 = v => Number(v) || 0;
  const soma = (l, f) => r2((l || []).reduce((s, x) => s + n0(f(x)), 0));
  const norm = M.norm;

  /* divisão do resultado livre (editável só aqui, em um lugar) */
  const DIVISAO = { erik: 0.40, caio: 0.30, reserva: 0.30 };
  const DIAS_QUITACAO = 30;      /* curso quitado até 30 dias antes da chegada */
  const OUTRO_LIMITE_PADRAO = 10; /* % de leads com origem "Outro" que dispara o alerta */

  /* ---------- datas ---------- */
  function somaDias(iso, n) {
    if (!iso) return null;
    const d = new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10) + n));
    return d.toISOString().slice(0, 10);
  }
  const noPeriodo = (iso, f) => {
    if (!f.de && !f.ate) return true;
    if (!iso) return false;
    return (!f.de || iso >= f.de) && (!f.ate || iso <= f.ate);
  };

  /* ---------- divisão do resultado livre ---------- */
  function dividir(livre) {
    const base = Math.max(n0(livre), 0);
    const erik = r2(base * DIVISAO.erik), caio = r2(base * DIVISAO.caio), reserva = r2(base * DIVISAO.reserva);
    return { base: r2(base), erik, caio, reserva };
  }
  /* o perfil de divisão precisa fechar 100% (alerta se alguém mexer e passar de 100%, como o "110%" da auditoria) */
  function somaDivisao() { return r2((DIVISAO.erik + DIVISAO.caio + DIVISAO.reserva) * 100); }

  /* ---------- 1. venda a venda ---------- */
  function statusPgto(venda, recebido) {
    if (!(venda > 0)) return "aberto";
    if (recebido + 0.005 >= venda) return "quitado";
    return recebido > 0.005 ? "parcial" : "aberto";
  }
  function montarVendas(env) {
    const parcPorDeal = new Map();
    (env.receivables || []).forEach(p => { if (!parcPorDeal.has(p.dealId)) parcPorDeal.set(p.dealId, []); parcPorDeal.get(p.dealId).push(p); });
    const hoje = dia(env.hoje || new Date());
    return (env.rows || []).map(r => {
      const dealId = String(r._id || "").replace(/^v-/, "");
      const parc = parcPorDeal.get(dealId) || [];
      const pendente = r.situacao_net === "Pendente (sem Net)" || r.net_escola == null;
      const vendaTotal = r.venda_total != null ? n0(r.venda_total) : n0(r.valor_negocio);
      const livre = pendente || r.lucro_peregrino == null ? null : r2(n0(r.lucro_peregrino) + n0(r.sobra_curso));
      const mkt = n0(r.budget_mkt);
      const projetado = livre == null ? null : r2(livre + mkt);
      const div = livre == null ? null : dividir(livre);
      const recebido = n0(r.recebido);
      const consPago = r.comissao_consultor_status === "Pago" ? n0(r.comissao_consultor_total) : 0;
      const infl = n0(r.influenciador), cacFixo = n0(r.cac_fixo);
      const cacTotal = r2(infl + cacFixo);
      const inflPago = n0(r.infl_comissao_paga);
      const cacPago = r2(Math.min(inflPago, infl) + (r.cac_status === "pago" ? cacFixo : 0));
      const retido = r2(recebido - n0(r.enviado_escola) - consPago - inflPago);
      /* data limite = chegada − 30 dias; alerta se o curso não está/estará quitado até lá */
      const limite = r.data_chegada ? somaDias(String(r.data_chegada).slice(0, 10), -DIAS_QUITACAO) : null;
      const ultimoVenc = parc.filter(p => p.dueDate).map(p => String(p.dueDate).slice(0, 10)).sort().pop() || null;
      const quitado = statusPgto(vendaTotal, recebido) === "quitado";
      let alerta30 = null;
      if (limite && !quitado) {
        if (ultimoVenc && ultimoVenc > limite) alerta30 = `última parcela vence ${M.dmy(ultimoVenc)}, depois do limite (${M.dmy(limite)})`;
        else if (!parc.some(p => !p.paid)) alerta30 = `sem parcelas em aberto cadastradas e o curso não está quitado (limite ${M.dmy(limite)})`;
        else if (limite < hoje) alerta30 = `limite ${M.dmy(limite)} já passou e falta receber ${r2(Math.max(0, vendaTotal - recebido))}`;
      }
      return {
        _id: r._id, dealId, aluno: r.cliente || "", pagador: r.pagador_terceiro || (parc.find(p => p.payerName && p.payerIsThirdParty) || {}).payerName || "",
        escola: r.escola || "", consultor: r.consultor || "", origem: r.origem || "", tipoOrigem: r.tipo_origem || "",
        fechamento: r.fechado_em || null, chegada: r.data_chegada ? String(r.data_chegada).slice(0, 10) : null,
        venda: vendaTotal, recebido, aberto: r2(Math.max(0, vendaTotal - recebido)), statusPgto: statusPgto(vendaTotal, recebido),
        dataLimite: limite, alerta30,
        liquidoEscola: r.net_escola == null ? null : n0(r.net_escola),
        ganho: pendente ? null : n0(r.comissao_escola), sobra: n0(r.sobra_curso),
        comissaoConsultor: n0(r.comissao_consultor_total), comissaoConsultorStatus: r.comissao_consultor_status || null, comissaoConsultorPagoEm: r.comissao_consultor_paga_em || null,
        cacQuem: infl > 0 ? (r.origem || "Influenciador") : (cacFixo > 0 ? "Tráfego pago" : ""), cacValor: cacTotal, cacPago, cacPendente: r2(Math.max(0, cacTotal - cacPago)),
        cacStatus: cacTotal <= 0 ? null : (cacPago + 0.005 >= cacTotal ? "pago" : "pendente"),
        caixaMkt: mkt,
        projetado, livre, div,
        retido, enviadoEscola: n0(r.enviado_escola),
        pendente, calculada: !pendente,
        situacao: pendente ? "Pendente (sem Net)" : "Calculada",
        influenciador: r.tipo_origem === "Influenciador" ? (r.origem || "") : "",
        _raw: r,
      };
    });
  }

  /* ---------- filtros globais ---------- */
  function aplicarFiltros(vendas, f, env) {
    const parcPorDeal = new Map();
    (env.receivables || []).forEach(p => { if (!parcPorDeal.has(p.dealId)) parcPorDeal.set(p.dealId, []); parcPorDeal.get(p.dealId).push(p); });
    const busca = norm(f.busca || "");
    return vendas.filter(v => {
      if (f.escola && v.escola !== f.escola) return false;
      if (f.consultor && v.consultor !== f.consultor) return false;
      if (f.origem && v.origem !== f.origem) return false;
      if (f.influenciador && v.influenciador !== f.influenciador) return false;
      if (f.statusVenda && v.situacao !== f.statusVenda) return false;
      if (f.statusPgto && v.statusPgto !== f.statusPgto) return false;
      if (busca && !norm(v.aluno + " " + v.pagador).includes(busca)) return false;
      if (f.de || f.ate) {
        const parc = parcPorDeal.get(v.dealId) || [];
        const campo = f.periodoCampo || "fechamento";
        if (campo === "fechamento") { if (!noPeriodo(v.fechamento, f)) return false; }
        else if (campo === "vencimento") { if (!parc.some(p => noPeriodo(p.dueDate && String(p.dueDate).slice(0, 10), f))) return false; }
        else if (campo === "pagamento") { if (!parc.some(p => p.paid && noPeriodo(dia(p.paidAt), f))) return false; }
      }
      return true;
    });
  }

  /* ---------- drill-down: colunas padrão ---------- */
  const COL = {
    aluno: { id: "aluno", label: "Aluno", tipo: "texto" }, escola: { id: "escola", label: "Escola", tipo: "texto" },
    consultor: { id: "consultor", label: "Consultor", tipo: "texto" }, origem: { id: "origem", label: "Origem", tipo: "texto" },
    fechamento: { id: "fechamento", label: "Fechamento", tipo: "data" }, data: { id: "data", label: "Data", tipo: "data" },
    descricao: { id: "descricao", label: "Descrição", tipo: "texto" }, categoria: { id: "categoria", label: "Categoria", tipo: "texto" },
    valor: { id: "valor", label: "Valor (€)", tipo: "moeda" }, status: { id: "status", label: "Situação", tipo: "texto" },
    moeda: { id: "moeda", label: "Moeda", tipo: "texto" }, taxa: { id: "taxa", label: "Taxa BRL→EUR", tipo: "numero" },
  };
  const col = (id, label, tipo) => ({ id, label, tipo });
  const drillVendas = (lista, extras) => ({
    cols: [COL.aluno, COL.escola, COL.consultor, COL.fechamento].concat(extras || []),
    rows: lista.map(v => Object.assign({ aluno: v.aluno, escola: v.escola, consultor: v.consultor, fechamento: v.fechamento }, v._x || {})),
  });
  const comX = (lista, mapa) => lista.map(v => Object.assign({}, v, { _x: mapa(v) }));

  /* ---------- 2. KPIs ---------- */
  function kpisVendas(vs) {
    const calc = vs.filter(v => v.calculada);
    const pend = vs.filter(v => v.pendente);
    const med = (tot, n) => (n > 0 ? r2(tot / n) : null);
    const K = [];
    const add = (id, grupo, label, valor, tipo, drill, dica) => K.push({ id, grupo, label, valor, tipo, drill: drill || null, dica: dica || "" });
    const G = "Vendas e resultado projetado";
    const fat = soma(vs, v => v.venda);
    add("n_vendas", G, "Nº de vendas", vs.length, "numero", drillVendas(comX(vs, v => ({ venda: v.venda, situacao: v.situacao })), [col("venda", "Venda (€)", "moeda"), col("situacao", "Cálculo", "texto")]));
    add("faturamento", G, "Faturamento total", fat, "moeda", drillVendas(comX(vs, v => ({ venda: v.venda })), [col("venda", "Venda (€)", "moeda")]), "Venda total (partilha) de cada venda; sem partilha vale o valor do negócio.");
    add("ticket", G, "Ticket médio", med(fat, vs.length), "moeda", drillVendas(comX(vs, v => ({ venda: v.venda })), [col("venda", "Venda (€)", "moeda")]));
    const ganhoT = soma(calc, v => v.ganho);
    add("ganho", G, "Ganho de curso (total)", ganhoT, "moeda", drillVendas(comX(calc, v => ({ ganho: v.ganho })), [col("ganho", "Ganho (€)", "moeda")]), "Valor vendido − Net da escola. É o registro do ganho já embutido: não é receita adicional.");
    add("ganho_med", G, "Ganho de curso (médio)", med(ganhoT, calc.length), "moeda", null);
    const sobraT = soma(vs, v => v.sobra);
    add("sobra", G, "Sobra de promoção", sobraT, "moeda", drillVendas(comX(vs.filter(v => v.sobra), v => ({ sobra: v.sobra })), [col("sobra", "Sobra (€)", "moeda")]), "Promoção não repassada ao cliente: fica no caixa como margem.");
    const projT = soma(calc, v => v.projetado), livreT = soma(calc, v => v.livre);
    const dProj = drillVendas(comX(calc, v => ({ livre: v.livre, mkt: v.caixaMkt, projetado: v.projetado })), [col("livre", "Livre (€)", "moeda"), col("mkt", "Caixa mkt (€)", "moeda"), col("projetado", "Projetado (€)", "moeda")]);
    add("projetado", G, "Resultado projetado (total)", projT, "moeda", dProj, "Livre + Budget MKT. PROJETADO até o aluno quitar.");
    add("projetado_med", G, "Resultado projetado (médio)", med(projT, calc.length), "moeda", dProj);
    add("livre", G, "Resultado livre (total)", livreT, "moeda", dProj, "Lucro Peregrino + sobra de promoção: é o que se divide entre sócios e reserva.");
    add("livre_med", G, "Resultado livre (médio)", med(livreT, calc.length), "moeda", dProj);
    const mktAc = soma(vs, v => v.caixaMkt);
    add("mkt_acumulado", G, "Caixa de marketing acumulado", mktAc, "moeda", drillVendas(comX(vs.filter(v => v.caixaMkt), v => ({ mkt: v.caixaMkt })), [col("mkt", "Budget MKT (€)", "moeda")]), "Soma do Budget MKT das vendas. Descontar tráfego e influenciador sem venda em “Caixa realizado”.");
    const divT = { erik: soma(calc, v => v.div && v.div.erik), caio: soma(calc, v => v.div && v.div.caio), reserva: soma(calc, v => v.div && v.div.reserva) };
    const dDiv = drillVendas(comX(calc, v => ({ livre: v.livre, erik: v.div.erik, caio: v.div.caio, reserva: v.div.reserva })), [col("livre", "Livre (€)", "moeda"), col("erik", "Erik 40% (€)", "moeda"), col("caio", "Caio 30% (€)", "moeda"), col("reserva", "Reserva 30% (€)", "moeda")]);
    add("reserva", G, "Reserva de emergência acumulada", divT.reserva, "moeda", dDiv, "30% do resultado livre.");
    add("div_erik", G, "Divisão: Erik (40%)", divT.erik, "moeda", dDiv);
    add("div_caio", G, "Divisão: Caio (30%)", divT.caio, "moeda", dDiv);
    add("div_reserva", G, "Divisão: reserva (30%)", divT.reserva, "moeda", dDiv);
    const cTot = soma(vs, v => v.comissaoConsultor), cPaga = soma(vs.filter(v => v.comissaoConsultorStatus === "Pago"), v => v.comissaoConsultor);
    const dCom = drillVendas(comX(vs.filter(v => v.comissaoConsultor), v => ({ com: v.comissaoConsultor, st: v.comissaoConsultorStatus || "Sem registro", em: v.comissaoConsultorPagoEm })), [col("com", "Comissão (€)", "moeda"), col("st", "Situação", "texto"), col("em", "Pago em", "data")]);
    add("com_total", G, "Comissão de consultor (total)", cTot, "moeda", dCom);
    add("com_paga", G, "Comissão de consultor paga", cPaga, "moeda", dCom);
    add("com_pendente", G, "Comissão de consultor pendente", r2(cTot - cPaga), "moeda", dCom);
    const cacT = soma(vs, v => v.cacValor), cacP = soma(vs, v => v.cacPago);
    const dCac = drillVendas(comX(vs.filter(v => v.cacValor), v => ({ quem: v.cacQuem, cac: v.cacValor, pago: v.cacPago, st: v.cacStatus })), [col("quem", "Quem", "texto"), col("cac", "CAC (€)", "moeda"), col("pago", "Pago (€)", "moeda"), col("st", "Situação", "texto")]);
    add("cac_total", G, "CAC total", cacT, "moeda", dCac);
    add("cac_pago", G, "CAC pago", cacP, "moeda", dCac);
    add("cac_pendente", G, "CAC pendente", r2(cacT - cacP), "moeda", dCac);
    return { K, calc, pend };
  }

  function kpisFunil(env, f, vendasFiltradas) {
    const K = [];
    const G = "Funil";
    const leads = (env.leads || []).filter(l => noPeriodo(dia(l.createdAt), f) && (!f.consultor || l._consultorNome === f.consultor) && (!f.origem || l.source === f.origem));
    const idsLeads = new Set(leads.map(l => l.id));
    const cotPorLead = new Map();
    (env.quotes || []).forEach(q => { if (!idsLeads.has(q.leadId)) return; if (!cotPorLead.has(q.leadId)) cotPorLead.set(q.leadId, []); cotPorLead.get(q.leadId).push(q); });
    const comCot = leads.filter(l => cotPorLead.has(l.id));
    const aprov = leads.filter(l => (cotPorLead.get(l.id) || []).some(q => q.aprovadaEm));
    const ganhos = new Set((env.dealsGanhos || []).map(d => d.leadId));
    const vend = leads.filter(l => ganhos.has(l.id));
    const pct = (a, b) => (b > 0 ? r2(a / b * 100) : null);
    const dl = lista => ({ cols: [col("lead", "Lead", "texto"), col("origem", "Origem", "texto"), col("entrada", "Entrada", "data")], rows: lista.map(l => ({ lead: l.name, origem: l.source || "", entrada: dia(l.createdAt) })) });
    K.push({ id: "f_leads", grupo: G, label: "Leads no período", valor: leads.length, tipo: "numero", drill: dl(leads), dica: "Filtra por período (entrada), consultor e origem." });
    K.push({ id: "f_cot", grupo: G, label: "Lead → cotação", valor: pct(comCot.length, leads.length), tipo: "percent", drill: dl(comCot), dica: `${comCot.length} de ${leads.length} leads receberam cotação.` });
    K.push({ id: "f_aprov", grupo: G, label: "Cotação → aprovada", valor: pct(aprov.length, comCot.length), tipo: "percent", drill: dl(aprov), dica: `${aprov.length} de ${comCot.length}.` });
    const vendAprov = aprov.filter(l => ganhos.has(l.id));
    K.push({ id: "f_venda", grupo: G, label: "Aprovada → venda", valor: pct(vendAprov.length, aprov.length), tipo: "percent", drill: dl(vendAprov), dica: `${vendAprov.length} de ${aprov.length} leads com cotação aprovada viraram venda.` });
    K.push({ id: "f_lead_venda", grupo: G, label: "Lead → venda (geral)", valor: pct(vend.length, leads.length), tipo: "percent", drill: dl(vend), dica: `${vend.length} de ${leads.length} leads do período viraram venda.` });
    /* propostas aprovadas sem venda e sem follow-up */
    const semFu = propostasSemFollowup(env, f);
    K.push({ id: "f_sem_fu", grupo: G, label: "Propostas aprovadas sem venda e sem follow-up", valor: semFu.length, tipo: "numero",
      drill: { cols: [col("cliente", "Cliente", "texto"), col("valor", "Valor (€)", "moeda"), col("aprovada", "Aprovada em", "data")], rows: semFu.map(x => ({ cliente: x.client, valor: x.value, aprovada: dia(x.aprovadaEm) })) } });
    K.push({ id: "f_sem_fu_valor", grupo: G, label: "Valor dessas propostas", valor: soma(semFu, x => x.value), tipo: "moeda", drill: null });
    return K;
  }
  function propostasSemFollowup(env, f) {
    const ganhos = new Set((env.dealsGanhos || []).map(d => d.leadId));
    const dealsPorLead = new Map();
    (env.deals || []).forEach(d => { if (!dealsPorLead.has(d.leadId)) dealsPorLead.set(d.leadId, []); dealsPorLead.get(d.leadId).push(d); });
    return (env.quotes || []).filter(q => q.aprovadaEm && q.leadId && !ganhos.has(q.leadId) && noPeriodo(dia(q.aprovadaEm), f)
      && !(dealsPorLead.get(q.leadId) || []).some(d => d.followUpAt));
  }

  /* ---------- 3. caixa realizado ---------- */
  function moedaDe(x) { return (x && x.currency) || "EUR"; }
  function caixa(env, f, vendasFiltradas, vendasCaixa) {
    const K = [];
    const G = "Caixa realizado";
    const add = (id, label, valor, tipo, drill, dica) => K.push({ id, grupo: G, label, valor, tipo, drill: drill || null, dica: dica || "" });
    /* vendasCaixa = vendas que passam nos filtros de venda, sem o período (o período vale para a data de cada pagamento) */
    const porDeal = new Map((vendasCaixa || vendasFiltradas).map(v => [v.dealId, v]));
    const filtraVenda = !!(f.escola || f.consultor || f.origem || f.influenciador || f.statusVenda || f.statusPgto || f.busca);
    /* pagamento de aluno ligado a uma venda: respeita os filtros de venda; geral (sem venda) só aparece sem filtro de venda */
    const dealOk = id => (id && porDeal.has(id)) || (!filtraVenda && !id);
    const moedaOk = x => !f.moeda || moedaDe(x) === f.moeda;
    const hoje = dia(env.hoje || new Date());
    const nome = id => { const v = porDeal.get(id); return v ? v.aluno : ""; };

    const pagos = (env.receivables || []).filter(p => p.paid && noPeriodo(dia(p.paidAt), f) && dealOk(p.dealId) && moedaOk(p));
    const abertas = (env.receivables || []).filter(p => !p.paid && noPeriodo(p.dueDate && String(p.dueDate).slice(0, 10), f) && dealOk(p.dealId) && moedaOk(p));
    const vencidas = abertas.filter(p => p.dueDate && String(p.dueDate).slice(0, 10) < hoje);
    const dParc = lista => ({ cols: [col("aluno", "Aluno", "texto"), col("parcela", "Parcela", "texto"), col("venc", "Vencimento", "data"), col("pago", "Pago em", "data"), col("valor", "Valor (€)", "moeda"), col("canal", "Canal", "texto"), col("pagador", "Pagador", "texto")],
      rows: lista.map(p => ({ aluno: nome(p.dealId) || p.clientName, parcela: p.installmentNumber ? `${p.installmentNumber}/${p.installmentsTotal || "?"}` : "", venc: p.dueDate ? String(p.dueDate).slice(0, 10) : null, pago: p.paid ? dia(p.paidAt) : null, valor: n0(p.amount), canal: p.channel || "", pagador: p.payerName || "" })) });
    const recebido = soma(pagos, p => p.amount);
    add("c_recebido", "Recebido de alunos no período", recebido, "moeda", dParc(pagos));
    add("c_aberto", "A receber (em aberto)", soma(abertas, p => p.amount), "moeda", dParc(abertas), "Parcelas não pagas com vencimento no período (sem período: todas).");
    add("c_vencido", "Vencido (em aberto e atrasado)", soma(vencidas, p => p.amount), "moeda", dParc(vencidas));

    /* repasses às escolas: valor positivo = enviado; negativo = reembolso */
    const matPorId = new Map(); (env.enrollments || []).forEach(e => matPorId.set(e.id, e));
    const dealDeMat = id => { const e = matPorId.get(id); const v = e && (vendasCaixa || vendasFiltradas).find(x => x._raw && x._raw._lead === e.leadId); return v ? v.dealId : null; };
    const reps = (env.schoolTransfers || []).filter(s => noPeriodo(s.sentAt && String(s.sentAt).slice(0, 10), f) && moedaOk(s) && dealOk(dealDeMat(s.enrollmentId)));
    const bruto = soma(reps.filter(s => n0(s.amount) > 0), s => s.amount), reemb = soma(reps.filter(s => n0(s.amount) < 0), s => s.amount);
    const dRep = { cols: [col("aluno", "Aluno", "texto"), col("data", "Enviado em", "data"), col("valor", "Valor (€)", "moeda"), col("obs", "Observação", "texto")],
      rows: reps.map(s => { const e = matPorId.get(s.enrollmentId); return { aluno: e ? e.name : "", data: s.sentAt ? String(s.sentAt).slice(0, 10) : null, valor: n0(s.amount), obs: s.notes || "" }; }) };
    add("c_rep_bruto", "Repasses a escolas (bruto)", bruto, "moeda", dRep);
    add("c_rep_reemb", "Reembolsos de escolas", Math.abs(reemb), "moeda", dRep, "Repasses lançados com valor negativo.");
    add("c_rep_liq", "Repasses a escolas (líquido)", r2(bruto + reemb), "moeda", dRep);

    const acom = (env.accTransfers || []).filter(x => noPeriodo(x.sentAt && String(x.sentAt).slice(0, 10), f) && moedaOk(x));
    const acomT = soma(acom, x => x.amount);
    add("c_acom", "Acomodação paga", acomT, "moeda", { cols: [col("data", "Enviado em", "data"), col("valor", "Valor (€)", "moeda"), col("obs", "Observação", "texto")], rows: acom.map(x => ({ data: x.sentAt ? String(x.sentAt).slice(0, 10) : null, valor: n0(x.amount), obs: x.notes || "" })) });

    const despesas = (env.despesas || []).filter(e => e.paid && noPeriodo(dia(e.paidAt || e.dueDate), f) && moedaOk(e));
    const comPagas = despesas.filter(e => e.source === "comissao"), inflPagas = despesas.filter(e => e.source === "influencer");
    const dDesp = lista => ({ cols: [col("data", "Pago em", "data"), col("categoria", "Categoria", "texto"), col("descricao", "Descrição", "texto"), col("valor", "Valor (€)", "moeda")], rows: lista.map(e => ({ data: dia(e.paidAt || e.dueDate), categoria: e.category || "", descricao: e.description || "", valor: n0(e.amount) })) });
    add("c_com_consultor", "Comissões pagas: consultor", soma(comPagas, e => e.amount), "moeda", dDesp(comPagas));
    add("c_com_influ", "Comissões pagas: influenciador", soma(inflPagas, e => e.amount), "moeda", dDesp(inflPagas));
    const normais = despesas.filter(e => e.source !== "comissao" && e.source !== "influencer");
    const porCat = new Map(); normais.forEach(e => { const c = e.category || "Outro"; porCat.set(c, r2((porCat.get(c) || 0) + n0(e.amount))); });
    add("c_despesas", "Despesas pagas (todas as categorias)", soma(normais, e => e.amount), "moeda", dDesp(normais));
    Array.from(porCat.entries()).sort((a, b) => b[1] - a[1]).forEach(([c, v]) => add("c_cat_" + norm(c).replace(/\W+/g, "_"), `Despesas: ${c}`, v, "moeda", dDesp(normais.filter(e => (e.category || "Outro") === c))));

    const trafego = (env.adSpend || []).filter(a => noPeriodo(a.spendDate && String(a.spendDate).slice(0, 10), f) && moedaOk(a));
    const trafT = soma(trafego, a => a.amount);
    add("c_trafego", "Tráfego pago", trafT, "moeda", { cols: [col("data", "Data", "data"), col("canal", "Canal", "texto"), col("camp", "Campanha", "texto"), col("valor", "Valor (€)", "moeda"), col("moeda", "Moeda lançada", "texto"), col("orig", "Valor lançado", "numero"), col("taxa", "Taxa BRL→EUR", "numero"), col("tdata", "Data da taxa", "data")],
      rows: trafego.map(a => ({ data: a.spendDate ? String(a.spendDate).slice(0, 10) : null, canal: a.channel, camp: a.origem || "", valor: n0(a.amount), moeda: a.currency || "EUR", orig: n0(a.amountOrig), taxa: a.fxRate, tdata: a.fxDate || null })) },
      "Conversão BRL→EUR: a taxa e a data aparecem no detalhe de cada lançamento.");

    /* caixa de marketing: acumulado das vendas − tráfego − influenciador sem venda vinculada */
    const inflSemVenda = (env.influencerCommissions || []).filter(c => !c.dealId && n0(c.paidAmount) > 0 && noPeriodo(dia(c.paidAt), f) && moedaOk(c));
    const inflSemVendaT = soma(inflSemVenda, c => c.paidAmount);
    const mktAc = soma(vendasFiltradas, v => v.caixaMkt);
    add("c_infl_sem_venda", "Influenciador pago sem venda vinculada", inflSemVendaT, "moeda", { cols: [col("data", "Pago em", "data"), col("origem", "Origem", "texto"), col("valor", "Valor (€)", "moeda")], rows: inflSemVenda.map(c => ({ data: dia(c.paidAt), origem: c.source || "", valor: n0(c.paidAmount) })) }, "Desconta do caixa de marketing, não do resultado de uma venda.");
    const saldoMkt = r2(mktAc - trafT - inflSemVendaT);
    add("c_mkt_saldo", "Saldo do caixa de marketing", saldoMkt, "moeda", { cols: [col("item", "Item", "texto"), col("valor", "Valor (€)", "moeda")], rows: [
      { item: "Acumulado (Budget MKT das vendas)", valor: mktAc }, { item: "− Tráfego pago", valor: -trafT }, { item: "− Influenciador sem venda vinculada", valor: -inflSemVendaT }, { item: "= Saldo", valor: saldoMkt }] }, "Acumulado − deduções = saldo.");

    /* saldo de caixa: inicial + entradas − saídas = final */
    const entradas = recebido;
    const saidas = r2((bruto + reemb) + acomT + soma(despesas, e => e.amount) + trafT + inflSemVendaT);
    const ini = n0(env.saldoInicial);
    add("c_entradas", "Entradas (recebido de alunos)", entradas, "moeda", dParc(pagos));
    add("c_saidas", "Saídas (escolas + acomodação + despesas e comissões + tráfego + influenciador s/ venda)", saidas, "moeda", { cols: [col("item", "Item", "texto"), col("valor", "Valor (€)", "moeda")], rows: [
      { item: "Repasses a escolas (líquido)", valor: r2(bruto + reemb) }, { item: "Acomodação paga", valor: acomT }, { item: "Despesas e comissões pagas", valor: soma(despesas, e => e.amount) }, { item: "Tráfego pago", valor: trafT }, { item: "Influenciador pago sem venda", valor: inflSemVendaT }] });
    add("c_saldo_final", "Saldo de caixa final", r2(ini + entradas - saidas), "moeda", { cols: [col("item", "Item", "texto"), col("valor", "Valor (€)", "moeda")], rows: [
      { item: "Saldo inicial (informado na tela)", valor: ini }, { item: "+ Entradas", valor: entradas }, { item: "− Saídas", valor: -saidas }, { item: "= Final", valor: r2(ini + entradas - saidas) },
      { item: "Dentro do final: caixa de marketing (pote interno)", valor: saldoMkt }, { item: "Dentro do final: reserva de emergência (pote interno)", valor: soma(vendasFiltradas.filter(v => v.calculada), v => v.div && v.div.reserva) }] },
      "Os potes internos (marketing e reserva) são separados aqui, mas contam como dinheiro da empresa.");
    return { K, saldoMkt, mktAc, trafT, inflSemVendaT };
  }

  /* ---------- 4. alertas de qualidade de dados ---------- */
  function alertas(env, f, vendasFiltradas, todasVendas) {
    const A = [];
    const add = (id, titulo, itens, cols, extra) => A.push(Object.assign({ id, titulo, n: itens.length, itens, cols, ok: itens.length === 0, aguardaMigracao: false }, extra || {}));
    const cV = [col("aluno", "Aluno", "texto"), col("escola", "Escola", "texto"), col("detalhe", "Detalhe", "texto")];
    const lin = (v, detalhe) => ({ aluno: v.aluno, escola: v.escola, detalhe });
    const hoje = dia(env.hoje || new Date());

    add("sem_net", "Venda sem líquido da escola / ganho", vendasFiltradas.filter(v => v.pendente).map(v => lin(v, "Sem Net: fora do resultado e da divisão até informar")), cV);
    add("regra30", "Data de quitação fora da regra dos 30 dias", vendasFiltradas.filter(v => v.alerta30).map(v => lin(v, v.alerta30)), cV);
    add("cac_caixa", "CAC e caixa de marketing na mesma venda (duplicado)", vendasFiltradas.filter(v => v.cacValor > 0 && v.caixaMkt > 0).map(v => lin(v, `CAC ${v.cacValor} e caixa de marketing ${v.caixaMkt}`)), cV);

    /* comissão paga sem data (extrato × CRM precisa de importação do extrato, que o sistema não tem) */
    const comSemData = (env.commissions || []).filter(c => c.status === "Pago" && !c.paidAt);
    add("com_sem_data", "Comissão marcada como paga sem data de pagamento", comSemData.map(c => ({ aluno: c.dealName, escola: "", detalhe: `${n0(c.amount)} marcada paga sem data` })), cV);
    const comLiberadaNaoPaga = vendasFiltradas.filter(v => v.comissaoConsultor > 0 && v.comissaoConsultorStatus !== "Pago" && v._raw && v._raw.comissao_consultor_liberada);
    add("com_liberada", "Comissão liberada e ainda pendente de pagamento", comLiberadaNaoPaga.map(v => lin(v, `${v.comissaoConsultor} liberada`)), cV);

    /* acomodação cobrada sem pagamento lançado (e vice-versa) */
    add("acom_sem_pgto", "Acomodação cobrada sem pagamento/custo lançado", vendasFiltradas.filter(v => v._raw && n0(v._raw.acom_venda) > 0 && n0(v._raw.acom_custo) === 0).map(v => lin(v, `Cobrado ${v._raw.acom_venda}, custo 0`)), cV);
    add("acom_sem_venda", "Acomodação paga sem valor cobrado", vendasFiltradas.filter(v => v._raw && n0(v._raw.acom_custo) > 0 && n0(v._raw.acom_venda) === 0).map(v => lin(v, `Custo ${v._raw.acom_custo}, cobrado 0`)), cV);

    /* despesa recorrente do mês não lançada; tráfego do mês não lançado */
    const mes = hoje.slice(0, 7);
    const despAll = (env.despesas || []).filter(e => e.source !== "comissao" && e.source !== "influencer");
    const rec = despAll.filter(e => e.recurring && String(e.dueDate || "").slice(0, 7) < mes);
    const recNomes = new Map(); rec.forEach(e => { const k = norm(e.description); if (!recNomes.has(k)) recNomes.set(k, e); });
    const mesTem = new Set(despAll.filter(e => String(e.dueDate || "").slice(0, 7) === mes).map(e => norm(e.description)));
    add("rec_nao_lancada", `Despesa recorrente de ${M.dmy(mes + "-01").slice(3)} não lançada`, Array.from(recNomes.entries()).filter(([k]) => !mesTem.has(k)).map(([, e]) => ({ aluno: e.description, escola: e.category || "", detalhe: `lançada antes (${M.dmy(String(e.dueDate).slice(0, 10))}) e ainda não neste mês` })), cV);
    const trafMes = (env.adSpend || []).some(a => String(a.spendDate || "").slice(0, 7) === mes);
    const trafAntes = (env.adSpend || []).some(a => String(a.spendDate || "").slice(0, 7) < mes);
    add("trafego_nao_lancado", `Tráfego pago de ${M.dmy(mes + "-01").slice(3)} não lançado`, trafAntes && !trafMes ? [{ aluno: "Tráfego pago", escola: "", detalhe: "Há lançamentos de meses anteriores e nenhum neste mês" }] : [], cV);

    add("proposta_sem_fu", "Proposta aprovada sem follow-up agendado", propostasSemFollowup(env, { de: null, ate: null }).map(q => ({ aluno: q.client, escola: "", detalhe: `aprovada em ${M.dmy(dia(q.aprovadaEm))}, valor ${n0(q.value)}` })), cV);

    /* origem "Outro" */
    const limite = n0(env.outroLimite) || OUTRO_LIMITE_PADRAO;
    const leads = (env.leads || []).filter(l => noPeriodo(dia(l.createdAt), { de: f.de, ate: f.ate }));
    const outros = leads.filter(l => norm(l.source) === "outro");
    const pctOutro = leads.length ? r2(outros.length / leads.length * 100) : 0;
    add("origem_outro", `Origem “Outro” acima de ${limite}% dos leads`, pctOutro > limite ? [{ aluno: `${outros.length} de ${leads.length} leads`, escola: "", detalhe: `${pctOutro}% com origem “Outro”` }] : [], cV);

    /* divisão dos sócios precisa fechar 100% */
    add("divisao_100", "Divisão dos sócios não fecha 100%", somaDivisao() === 100 ? [] : [{ aluno: "Erik/Caio/reserva", escola: "", detalhe: `soma ${somaDivisao()}%` }], cV);

    /* alertas que dependem das colunas novas (migração 185) */
    const temColunas = !!env.temColunasNovas;
    const pgs = (env.receivables || []).filter(p => p.paid && noPeriodo(dia(p.paidAt), f));
    A.push({ id: "pgto_sem_canal", titulo: "Recebimento sem canal/moeda ou pagador não identificado", cols: cV, aguardaMigracao: !temColunas,
      itens: temColunas ? pgs.filter(p => !p.channel || !p.currency || !p.payerName).map(p => ({ aluno: p.clientName, escola: "", detalhe: [!p.channel ? "sem canal" : "", !p.currency ? "sem moeda" : "", !p.payerName ? "sem pagador" : ""].filter(Boolean).join(", ") })) : [] });
    A[A.length - 1].n = A[A.length - 1].itens.length; A[A.length - 1].ok = A[A.length - 1].n === 0 && temColunas;
    return A;
  }

  /* ---------- tudo junto ---------- */
  function relatorio(env, f) {
    f = f || {};
    const todas = montarVendas(env);
    const vs = aplicarFiltros(todas, f, env);
    const v = kpisVendas(vs);
    const semPeriodo = aplicarFiltros(todas, Object.assign({}, f, { de: null, ate: null }), env);
    const cx = caixa(env, f, vs, semPeriodo);
    const funil = kpisFunil(env, f, vs);
    return { vendas: vs, todasVendas: todas, kpis: v.K.concat(funil, cx.K), alertas: alertas(env, f, vs, todas), pendentes: v.pend.length,
      totais: totaisTabela(vs), caixa: { saldoMkt: cx.saldoMkt, mktAc: cx.mktAc, trafego: cx.trafT, inflSemVenda: cx.inflSemVendaT } };
  }
  function totaisTabela(vs) {
    const s = f => soma(vs, f);
    return { venda: s(v => v.venda), recebido: s(v => v.recebido), aberto: s(v => v.aberto), liquidoEscola: s(v => v.liquidoEscola), ganho: s(v => v.ganho), sobra: s(v => v.sobra),
      comissaoConsultor: s(v => v.comissaoConsultor), cacValor: s(v => v.cacValor), caixaMkt: s(v => v.caixaMkt), projetado: s(v => v.projetado), livre: s(v => v.livre),
      erik: s(v => v.div && v.div.erik), caio: s(v => v.div && v.div.caio), reserva: s(v => v.div && v.div.reserva), retido: s(v => v.retido) };
  }

  /* ---------- CSV (Excel brasileiro: ; e vírgula decimal, UTF-8 com BOM) ---------- */
  function celula(v, tipo) {
    if (v === null || v === undefined || v === "") return "";
    if (tipo === "moeda" || tipo === "numero" || tipo === "percent") { const n = Number(v); return isFinite(n) ? String(n).replace(".", ",") : String(v); }
    if (tipo === "data") return M.dmy(String(v));
    return `"${String(v).replace(/"/g, '""')}"`;
  }
  function paraCSV(cols, rows, totais) {
    const out = [cols.map(c => `"${String(c.label).replace(/"/g, '""')}"`).join(";")];
    rows.forEach(r => out.push(cols.map(c => celula(r[c.id], c.tipo)).join(";")));
    if (totais) out.push(cols.map((c, i) => (i === 0 ? '"TOTAL"' : (c.id in totais ? celula(totais[c.id], c.tipo) : ""))).join(";"));
    return "\uFEFF" + out.join("\r\n");
  }

  return { DIVISAO, DIAS_QUITACAO, OUTRO_LIMITE_PADRAO, dividir, somaDivisao, somaDias, montarVendas, aplicarFiltros, kpisVendas, caixa, alertas, relatorio, totaisTabela, paraCSV, propostasSemFollowup, statusPgto };
});
