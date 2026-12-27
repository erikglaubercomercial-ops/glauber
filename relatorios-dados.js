/* ============================================================
   RELATÓRIOS · ASSUNTOS — define o que dá para consultar e monta as linhas de cada assunto a partir dos dados
   que o CRM já carrega (nada novo é buscado no banco; quem não tem acesso a um dado não o recebe, como nas telas normais).
   Cada assunto = uma tabela onde cada LINHA é uma coisa (uma venda, um lead, uma parcela…) e cada CAMPO é uma variável
   (consultor, escola, lucro, data…). Campos de contexto (origem, consultor, escola…) aparecem em vários assuntos.
   • Valores de dinheiro seguem as mesmas fórmulas das telas do Financeiro (partilha por venda, divisão do lucro, liberação
     de comissão): aqui só se LÊ, nenhuma conta do sistema foi alterada.
   • Para criar um assunto novo: acrescentar um item em ASSUNTOS (campos + construir) e a chave em ORDEM.
   Depende de relatorios-motor.js e dos dados globais do script.js (deals, leads, users, enrollments, saleSplits…).
   ============================================================ */
(function (root) {
  "use strict";
  const M = () => root.RelMotor;
  const dia = v => M().diaLocal(v);
  const r2 = n => M().arred2(n);
  const nz = v => (v === null || v === undefined || v === "" ? null : v);
  const soma = (lista, f) => r2((lista || []).reduce((s, x) => s + (Number(f(x)) || 0), 0));

  /* ---------- leitura dos dados globais do CRM (tolera dado que ainda não carregou) ---------- */
  function lerSistema() {
    const A = f => { try { const v = f(); return Array.isArray(v) ? v : []; } catch (e) { return []; } };
    const O = (f, d) => { try { const v = f(); return v == null ? d : v; } catch (e) { return d; } };
    return {
      deals: A(() => deals), leads: A(() => leads), users: A(() => users), teams: A(() => teams), schools: A(() => schools),
      enrollments: A(() => enrollments), saleSplits: A(() => saleSplits), commissions: A(() => commissions),
      influencerCommissions: A(() => influencerCommissions), schoolCommissions: A(() => schoolCommissions),
      receivables: A(() => receivables), schoolTransfers: A(() => schoolTransfers), expenses: A(() => expenses),
      adSpend: A(() => adSpend), quotes: A(() => quotes), contracts: A(() => contracts),
      accSales: A(() => accSales), accTransfers: A(() => accTransfers), agenda: A(() => agendaItems),
      stages: A(() => STAGES), fontes: O(() => sourceInfluencerConfig, {}), paises: A(() => COUNTRIES),
      despesasTodas: () => A(() => allExpenseItems()),
      liberacaoMin: O(() => Number(commissionSettings.releaseMinPaid) || 0, 0),
      fn: {
        splitEffective: O(() => splitEffective, null),
        divisaoDoLucro: O(() => divisaoDoLucro, null),
        accCalc: O(() => accCalc, null),
        commissionRelease: O(() => commissionRelease, null),
      },
      hoje: new Date(),
    };
  }

  /* ---------- nomes de escola: junta variações de digitação ("NED Limerck" → "NED Limerick") ---------- */
  function distancia(a, b) {
    if (a === b) return 0;
    const m = a.length, n = b.length;
    if (Math.abs(m - n) > 1) return 2;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[n];
  }
  function criarEscolas(schools) {
    const porNome = new Map();   /* nome normalizado → { nome, destinos:Set, categorias:Set } */
    schools.forEach(s => {
      const k = M().norm(s.nome);
      if (!k) return;
      if (!porNome.has(k)) porNome.set(k, { nome: s.nome, destinos: new Set(), categorias: new Set() });
      const e = porNome.get(k);
      if (s.destino && s.destino !== "Todos") e.destinos.add(s.destino);
      if (s.categoria) e.categorias.add(s.categoria);
    });
    const cache = new Map();
    function achar(bruto) {
      const k = M().norm(bruto);
      if (!k) return null;
      if (cache.has(k)) return cache.get(k);
      let achada = porNome.get(k) || null;
      if (!achada && k.length >= 6) {
        const cand = Array.from(porNome.entries()).filter(([nk]) => distancia(k, nk) <= 1);
        if (cand.length === 1) achada = cand[0][1];
      }
      cache.set(k, achada);
      return achada;
    }
    return {
      nome: bruto => { const e = achar(bruto); return e ? e.nome : (String(bruto || "").trim() || null); },
      cidade: bruto => { const e = achar(bruto); return e && e.destinos.size === 1 ? Array.from(e.destinos)[0] : null; },
    };
  }

  /* ---------- contexto: índices para ligar as tabelas sem varrer listas ---------- */
  function criarContexto(env) {
    const c = { env, hojeISO: dia(env.hoje) };
    const mapa = (lista, chave) => { const m = new Map(); lista.forEach(x => { const k = chave(x); if (k == null) return; if (!m.has(k)) m.set(k, []); m.get(k).push(x); }); return m; };
    const unico = (lista, chave) => { const m = new Map(); lista.forEach(x => m.set(chave(x), x)); return m; };
    c.usuarioPorId = unico(env.users, u => u.id);
    c.timePorId = unico(env.teams, t => t.id);
    c.leadPorId = unico(env.leads, l => l.id);
    c.dealPorId = unico(env.deals, d => d.id);
    c.dealsPorLead = mapa(env.deals, d => d.leadId);
    c.splitPorDeal = unico(env.saleSplits, s => s.dealId);
    c.parcelasPorDeal = mapa(env.receivables, r => r.dealId);
    c.matriculaPorId = unico(env.enrollments, e => e.id);
    c.matriculasPorLead = mapa(env.enrollments.slice().sort((a, b) => a.createdAt - b.createdAt), e => e.leadId);
    c.enviosPorMatricula = mapa(env.schoolTransfers, x => x.enrollmentId);
    c.comEscolaPorMatricula = unico(env.schoolCommissions, x => x.enrollmentId);
    c.comissoesPorDeal = mapa(env.commissions, x => x.dealId);
    c.comInflPorDeal = mapa(env.influencerCommissions, x => x.dealId);
    c.cotacoesPorLead = mapa(env.quotes.slice().sort((a, b) => a.createdAt - b.createdAt), q => q.leadId);
    c.contratosPorLead = mapa(env.contracts.slice().sort((a, b) => a.createdAt - b.createdAt), x => x.leadId);
    c.etapaPorId = unico(env.stages, s => s.id);
    c.escolas = criarEscolas(env.schools);
    c.ganho = d => { const s = c.etapaPorId.get(d.stage); return !!(s && s.isWon); };
    c.etapaNome = d => { const s = c.etapaPorId.get(d.stage); return s ? s.label : (d.stage || ""); };
    c.usuario = id => { const u = c.usuarioPorId.get(id); return u ? u.name : ""; };
    c.timeDe = id => { const u = c.usuarioPorId.get(id); const t = u && u.team_id ? c.timePorId.get(u.team_id) : null; return t ? t.name : ""; };
    c.gerenteDe = id => { const u = c.usuarioPorId.get(id); const t = u && u.team_id ? c.timePorId.get(u.team_id) : null; return t && t.managerId ? c.usuario(t.managerId) : ""; };
    c.pais = cod => { const p = env.paises.find(x => x.code === cod); return p ? p.name : (cod || ""); };
    /* consultor da venda: o do lead (ou o do negócio avulso), como em dealConsultorId */
    c.consultorDoDeal = d => { if (d.leadId) { const l = c.leadPorId.get(d.leadId); return l ? l.consultorId : null; } return d.consultorId || null; };
    /* matrícula da venda: a mais antiga que tem escola (como splitEnrollment); senão a mais antiga */
    c.matriculaDoLead = leadId => { const l = c.matriculasPorLead.get(leadId) || []; return l.find(e => e.school) || l[0] || null; };
    c.tipoOrigem = nome => { const f = env.fontes[nome] || {}; return f.isInfluencer ? "Influenciador" : f.isPaid ? "Paga (tráfego)" : "Comum (sem custo)"; };
    c.eff = (sp, campo) => {
      if (!sp) return null;
      if (env.fn.splitEffective) return Number(env.fn.splitEffective(sp, campo)) || 0;
      const mapa = { course_gross: sp.courseGross, cac_amount: sp.cacAmount, influencer_amount: sp.influencerAmount, cons_curso: sp.consCurso, manager_amount: sp.managerAmount,
        reserva_amount: sp.reservaAmount, acom_pago: sp.acomPago, acom_cobrado: sp.acomCobrado, acom_lucro: sp.acomLucro, acom_consultor: sp.acomConsultor,
        kit_amount: sp.kitAmount, cons_passagem: sp.consPassagem, peregrinos_net: sp.peregrinosNet };
      return Number(mapa[campo]) || 0;
    };
    return c;
  }

  /* ---------- campos de contexto reutilizados ---------- */
  const F = (id, label, tipo, grupo, extra) => Object.assign({ id, label, tipo, grupo }, extra || {});
  const G_CLI = "Cliente", G_ORI = "Origem e equipe", G_DAT = "Datas", G_ESC = "Escola e matrícula", G_VEN = "Valores da venda", G_PAR = "Partilha e lucro",
    G_PGT = "Pagamentos do cliente", G_COM = "Comissões", G_FUN = "Funil de vendas", G_MKT = "Marketing", G_FIN = "Financeiro";
  const camposCliente = () => [
    F("cliente", "Cliente", "texto", G_CLI),
    F("email", "E-mail", "texto", G_CLI),
    F("telefone", "Telefone", "texto", G_CLI),
    F("pais", "País do cliente", "lista", G_CLI),
    F("categoria", "Categoria do lead", "lista", G_CLI),
    F("temperatura", "Temperatura", "lista", G_CLI),
    F("status_lead", "Status do lead", "lista", G_CLI),
    F("indicado", "Veio por indicação de outro cliente?", "bool", G_CLI),
    F("indicado_por", "Indicado por (cliente)", "texto", G_CLI),
  ];
  const camposOrigem = () => [
    F("origem", "Origem / campanha", "lista", G_ORI, { ajuda: "De onde o lead veio (a lista de Origens do CRM)." }),
    F("tipo_origem", "Tipo de origem", "lista", G_ORI, { ajuda: "Influenciador, Paga (tráfego) ou Comum (sem custo), conforme o cadastro da origem." }),
    F("origem2", "Origem secundária", "lista", G_ORI),
    F("como_conheceu", "Como conheceu", "texto", G_ORI),
    F("consultor", "Consultor", "lista", G_ORI),
    F("time", "Time do consultor", "lista", G_ORI),
    F("gerente", "Gerente do time", "lista", G_ORI),
  ];
  const camposContexto = () => camposCliente().concat(camposOrigem());
  const camposEscola = () => [
    F("escola", "Escola", "lista", G_ESC, { ajuda: "Escola da matrícula do cliente. Variações de digitação do mesmo nome são juntadas." }),
    F("cidade", "Cidade da escola", "lista", G_ESC, { ajuda: "Vem do cadastro de Escolas; vazio quando a escola existe em mais de uma cidade." }),
    F("turno", "Turno (como cadastrado)", "lista", G_ESC),
    F("periodo_turno", "Manhã ou tarde (AM/PM)", "lista", G_ESC),
  ];
  /* valores de contexto de um lead (para as linhas de qualquer assunto ligado a um cliente) */
  function ctxLead(c, lead, consultorIdForcado) {
    if (!lead) return { consultor: consultorIdForcado ? c.usuario(consultorIdForcado) : null };
    const cid = consultorIdForcado !== undefined && consultorIdForcado !== null ? consultorIdForcado : lead.consultorId;
    const ref = lead.referredByLeadId ? c.leadPorId.get(lead.referredByLeadId) : null;
    return {
      _lead: lead.id,
      cliente: nz(lead.name), email: nz(lead.email), telefone: nz(lead.phone), pais: nz(c.pais(lead.countryCode)), categoria: nz(lead.category),
      temperatura: nz(lead.temperature), status_lead: nz(lead.status), indicado: !!lead.referredByLeadId, indicado_por: ref ? ref.name : null,
      origem: nz(lead.source), tipo_origem: lead.source ? c.tipoOrigem(lead.source) : null, origem2: nz(lead.source2), como_conheceu: nz(lead.comoConheceu),
      consultor: nz(c.usuario(cid)), time: nz(c.timeDe(cid)), gerente: nz(c.gerenteDe(cid)),
    };
  }
  /* escola e turno de uma matrícula */
  function ctxEscola(c, m) {
    if (!m) return { escola: null, cidade: null, turno: null, periodo_turno: null };
    const t = String(m.turno || "").trim();
    return { escola: nz(c.escolas.nome(m.school)), cidade: nz(c.escolas.cidade(m.school)), turno: nz(t), periodo_turno: /^pm/i.test(t) ? "PM" : /^am/i.test(t) ? "AM" : null };
  }

  /* =========================================================
     ASSUNTOS
     ========================================================= */
  const ASSUNTOS = {};
  const ORDEM = ["vendas", "leads", "com_consultor", "com_influenciador", "com_escola", "parcelas", "envios_escola", "despesas", "trafego", "marketing", "acomodacao", "matriculas", "cotacoes", "contratos", "agenda"];

  /* ---------- VENDAS (uma linha por negócio ganho) ---------- */
  ASSUNTOS.vendas = {
    id: "vendas", label: "Vendas fechadas", icone: "venda", periodoPadrao: "fechado_em",
    descricao: "Cada venda ganha, com origem, consultor, escola, partilha, lucro, comissões e pagamentos.",
    campos: [].concat(camposCliente(), camposOrigem(), [
      F("fechado_em", "Data do fechamento", "data", G_DAT), F("criado_em", "Data de entrada do lead", "data", G_DAT), F("primeiro_contato", "Data do 1º contato", "data", G_DAT),
      F("dias_para_fechar", "Dias da entrada até o fechamento", "numero", G_DAT),
    ], camposEscola(), [
      F("data_chegada", "Data de chegada", "data", G_ESC), F("inicio_aulas", "Início das aulas", "data", G_ESC), F("matricula_status", "Situação da matrícula", "lista", G_ESC),
      F("valor_negocio", "Valor do negócio", "moeda", G_VEN, { ajuda: "Valor da venda no pipeline." }),
      F("venda_total", "Venda total (partilha)", "moeda", G_VEN), F("curso_vendido", "Curso: valor vendido", "moeda", G_VEN), F("curso_custo", "Curso: custo (Gross)", "moeda", G_VEN),
      F("net_escola", "Net da escola", "moeda", G_VEN, { ajuda: "Valor que a Peregrinos paga à escola. Sem ele a venda fica pendente e não entra no lucro." }),
      F("situacao_net", "Situação do cálculo", "lista", G_PAR, { ajuda: "Calculada = Net informado. Pendente = sem Net." }),
      F("comissao_escola", "Comissão da escola (vendido − Net)", "moeda", G_PAR), F("cac_fixo", "CAC fixo (tráfego)", "moeda", G_PAR),
      F("influenciador", "Comissão do influenciador (partilha)", "moeda", G_PAR), F("budget_mkt", "Budget MKT", "moeda", G_PAR),
      F("comissao_consultor_curso", "Comissão do consultor: curso", "moeda", G_PAR), F("comissao_consultor_passagem", "Comissão do consultor: passagem", "moeda", G_PAR),
      F("comissao_consultor_acom", "Comissão do consultor: acomodação", "moeda", G_PAR), F("comissao_consultor_total", "Comissão do consultor: total", "moeda", G_PAR),
      F("comissao_gerente", "Comissão do gerente", "moeda", G_PAR), F("sobra_curso", "Sobra do curso", "moeda", G_PAR),
      F("acom_custo", "Acomodação: custo", "moeda", G_PAR), F("acom_venda", "Acomodação: venda", "moeda", G_PAR), F("acom_lucro", "Acomodação: lucro", "moeda", G_PAR),
      F("acom_ganho", "Acomodação: ganho da Peregrinos", "moeda", G_PAR), F("kit", "Kit (custo, sem lucro)", "moeda", G_PAR), F("passagem", "Passagem", "moeda", G_PAR),
      F("lucro_peregrino", "Lucro Peregrino", "moeda", G_PAR, { ajuda: "Comissão da escola + lucro da acomodação − comissões − CAC/Budget MKT. Vazio quando a venda está sem Net." }),
      F("base_divisao", "Base da divisão (lucro + sobra)", "moeda", G_PAR), F("caixa_reserva", "Divisão: caixa reserva (30%)", "moeda", G_PAR),
      F("caio", "Divisão: Caio (30%)", "moeda", G_PAR), F("erik", "Divisão: Erik (40%)", "moeda", G_PAR),
      F("recebido", "Já recebido do cliente", "moeda", G_PGT), F("a_receber", "Falta receber do cliente", "moeda", G_PGT),
      F("parcelas", "Parcelas cadastradas", "numero", G_PGT), F("parcelas_pagas", "Parcelas pagas", "numero", G_PGT),
      F("quitado", "Cliente quitou tudo?", "bool", G_PGT), F("atrasado", "Tem parcela atrasada?", "bool", G_PGT), F("proximo_vencimento", "Próximo vencimento", "data", G_PGT),
      F("enviado_escola", "Enviado à escola", "moeda", G_PGT), F("falta_enviar_escola", "Falta enviar à escola (Net − enviado)", "moeda", G_PGT),
      F("comissao_consultor_status", "Comissão do consultor: situação", "lista", G_COM), F("comissao_consultor_paga_em", "Comissão do consultor: pago em", "data", G_COM),
      F("comissao_consultor_liberada", "Comissão do consultor liberada p/ pagar?", "bool", G_COM),
      F("infl_comissao", "Comissão do influenciador (registrada)", "moeda", G_COM), F("infl_comissao_paga", "Comissão do influenciador: já paga", "moeda", G_COM),
      F("infl_status", "Comissão do influenciador: situação", "lista", G_COM),
      F("escola_comissao", "Comissão da escola (registrada)", "moeda", G_COM), F("escola_comissao_status", "Comissão da escola: situação", "lista", G_COM),
      F("escola_comissao_recebida_em", "Comissão da escola: recebida em", "data", G_COM),
      F("cac_status", "CAC: situação (pendente/pago)", "lista", G_COM, { ajuda: "Vem da migração 185; vazio enquanto não for informado." }), F("cac_beneficiario", "CAC: quem recebe", "texto", G_COM),
    ]),
    colunasPadrao: ["cliente", "fechado_em", "origem", "consultor", "escola", "valor_negocio", "lucro_peregrino"],
    derivadas: {
      ticket: { rotulo: "Ticket médio", tipo: "moeda", calc: g => (g.comValor("valor_negocio") ? g.soma("valor_negocio") / g.comValor("valor_negocio") : null) },
      margem: { rotulo: "Lucro ÷ valor do negócio", tipo: "percent", calc: g => (g.soma("valor_negocio") > 0 ? g.soma("lucro_peregrino") / g.soma("valor_negocio") * 100 : null) },
    },
    construir(c) {
      return c.env.deals.filter(c.ganho).map(d => {
        const l = c.leadPorId.get(d.leadId) || null;
        const sp = c.splitPorDeal.get(d.id) || null;
        const m = c.matriculaDoLead(d.leadId);
        const pend = !!sp && sp.netCourse == null;
        const calc = v => (pend ? null : v);
        const parc = c.parcelasPorDeal.get(d.id) || [];
        const pagas = parc.filter(p => p.paid);
        const recebido = soma(pagas, p => p.amount);
        const aberto = parc.filter(p => !p.paid && p.dueDate).sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)));
        const consId = c.consultorDoDeal(d);
        const comRows = c.comissoesPorDeal.get(d.id) || [];
        const com = comRows[0] || null;
        const infl = (c.comInflPorDeal.get(d.id) || []);
        const envios = m ? (c.enviosPorMatricula.get(m.id) || []) : [];
        const enviado = soma(envios, x => x.amount);
        const ce = m ? c.comEscolaPorMatricula.get(m.id) : null;
        const dv = sp && c.env.fn.divisaoDoLucro ? c.env.fn.divisaoDoLucro(sp, d) : null;
        const dvv = k => (dv && dv.aplicavel && !dv.pendente ? dv[k] : null);
        const rel = com && com.status !== "Pago" && c.env.fn.commissionRelease ? c.env.fn.commissionRelease(d.id) : null;
        const consCurso = sp ? calc(c.eff(sp, "cons_curso")) : null;
        const consPass = sp ? c.eff(sp, "cons_passagem") : null;
        const consAcom = sp ? c.eff(sp, "acom_consultor") : null;
        const row = Object.assign({ _id: "v-" + d.id }, ctxLead(c, l, consId), ctxEscola(c, m), {
          cliente: nz(l ? l.name : d.name),
          fechado_em: dia(d.closedAt), criado_em: dia(l ? l.createdAt : d.createdAt), primeiro_contato: dia(d.firstInteractionAt),
          dias_para_fechar: M().diasEntre(dia(l ? l.createdAt : d.createdAt), dia(d.closedAt)),
          data_chegada: nz(m && m.arrivalDate ? String(m.arrivalDate).slice(0, 10) : null), inicio_aulas: nz(m && m.classStartDate ? String(m.classStartDate).slice(0, 10) : null),
          matricula_status: nz(m ? m.status : null),
          valor_negocio: r2(d.value),
          venda_total: sp ? sp.courseTotal : null, curso_vendido: sp ? c.eff(sp, "course_gross") : null,
          curso_custo: sp ? (sp.custoCurso != null ? sp.custoCurso : sp.courseGross) : null, net_escola: sp ? sp.netCourse : null,
          situacao_net: sp ? (pend ? "Pendente (sem Net)" : "Calculada") : null,
          comissao_escola: sp && !pend ? r2(sp.courseGross - sp.netCourse) : null,
          cac_fixo: sp ? c.eff(sp, "cac_amount") : null, influenciador: sp ? c.eff(sp, "influencer_amount") : null, budget_mkt: sp ? c.eff(sp, "reserva_amount") : null,
          comissao_consultor_curso: consCurso, comissao_consultor_passagem: consPass, comissao_consultor_acom: consAcom,
          comissao_consultor_total: sp ? r2((consCurso || 0) + (consPass || 0) + (consAcom || 0)) : null,
          comissao_gerente: sp ? calc(c.eff(sp, "manager_amount")) : null, sobra_curso: sp ? sp.sobraAmount : null,
          acom_custo: sp ? c.eff(sp, "acom_pago") : null, acom_venda: sp ? c.eff(sp, "acom_cobrado") : null, acom_lucro: sp ? c.eff(sp, "acom_lucro") : null,
          acom_ganho: sp ? r2(c.eff(sp, "acom_lucro") - c.eff(sp, "acom_consultor")) : null, kit: sp ? c.eff(sp, "kit_amount") : null, passagem: sp ? sp.passagemAmount : null,
          lucro_peregrino: sp ? calc(c.eff(sp, "peregrinos_net")) : null,
          base_divisao: dvv("base"), caixa_reserva: dvv("caixa"), caio: dvv("caio"), erik: dvv("erik"),
          recebido, a_receber: r2(Math.max(0, (Number(d.value) || 0) - recebido)),
          parcelas: parc.length, parcelas_pagas: pagas.length,
          quitado: (Number(d.value) || 0) > 0 && recebido + 0.005 >= (Number(d.value) || 0),
          atrasado: aberto.some(p => String(p.dueDate) < c.hojeISO),
          proximo_vencimento: aberto.length ? String(aberto[0].dueDate).slice(0, 10) : null,
          enviado_escola: m ? enviado : null,
          falta_enviar_escola: m && sp && !pend ? r2(Math.max(0, sp.netCourse - enviado)) : null,
          comissao_consultor_status: com ? com.status : null, comissao_consultor_paga_em: com && com.status === "Pago" ? dia(com.paidAt) : null,
          comissao_consultor_liberada: com ? (com.status === "Pago" ? true : !!(rel && rel.released)) : null,
          infl_comissao: infl.length ? soma(infl, x => x.amount) : null, infl_comissao_paga: infl.length ? soma(infl, x => x.paidAmount) : null,
          infl_status: infl.length ? infl[0].status : null,
          cac_status: sp ? (sp.cacStatus || null) : null, cac_beneficiario: sp ? (sp.cacBeneficiary || null) : null,
          escola_comissao: ce ? ce.amount : null, escola_comissao_status: ce ? ce.status : null, escola_comissao_recebida_em: ce ? nz(ce.received) : null,
        });
        return row;
      });
    },
  };

  /* ---------- LEADS E FUNIL (uma linha por lead, com o que ele virou) ---------- */
  ASSUNTOS.leads = {
    id: "leads", label: "Leads e funil", icone: "funil", periodoPadrao: "criado_em",
    descricao: "Cada lead com a origem, o consultor, a etapa e o que ele gerou: venda, lucro e comissões. Ideal para funil por origem, influenciador ou consultor.",
    campos: [].concat(camposCliente(), camposOrigem(), [
      F("criado_em", "Data de entrada do lead", "data", G_DAT), F("primeiro_contato", "Data do 1º contato", "data", G_DAT),
      F("dias_ate_contato", "Dias até o 1º contato", "numero", G_DAT), F("proximo_followup", "Próximo follow-up", "data", G_DAT),
      F("lead_ativo", "Lead ativo?", "bool", G_FUN), F("pretende_vir", "Pretende vir (previsão)", "texto", G_FUN),
      F("etapa", "Etapa do funil", "lista", G_FUN), F("vendeu", "Fechou venda?", "bool", G_FUN),
      F("matriculado", "Tem matrícula?", "bool", G_FUN), F("cotacoes", "Cotações enviadas", "numero", G_FUN), F("valor_cotado", "Valor da última cotação", "moeda", G_FUN),
      F("cotacao_status", "Situação da última cotação", "lista", G_FUN),
      F("contrato_status", "Situação do último contrato", "lista", G_FUN), F("contrato_assinado_em", "Contrato assinado em", "data", G_FUN),
      F("data_venda", "Data da venda", "data", G_VEN), F("dias_para_fechar", "Dias da entrada até o fechamento", "numero", G_VEN),
      F("valor_venda", "Valor vendido", "moeda", G_VEN), F("lucro_peregrino", "Lucro Peregrino", "moeda", G_PAR),
      F("comissao_consultor", "Comissão do consultor (todas)", "moeda", G_PAR), F("comissao_influenciador", "Comissão do influenciador", "moeda", G_PAR),
      F("recebido", "Já recebido do cliente", "moeda", G_PGT), F("a_receber", "Falta receber do cliente", "moeda", G_PGT),
    ], camposEscola()),
    colunasPadrao: ["cliente", "criado_em", "origem", "consultor", "etapa", "vendeu", "valor_venda"],
    derivadas: {
      conversao: { rotulo: "Conversão (% que fechou)", tipo: "percent", calc: g => (g.n ? g.verdadeiros("vendeu") / g.n * 100 : null) },
      ticket: { rotulo: "Ticket médio das vendas", tipo: "moeda", calc: g => (g.verdadeiros("vendeu") ? g.soma("valor_venda") / g.verdadeiros("vendeu") : null) },
      lucro_por_venda: { rotulo: "Lucro médio por venda", tipo: "moeda", calc: g => (g.verdadeiros("vendeu") ? g.soma("lucro_peregrino") / g.verdadeiros("vendeu") : null) },
    },
    construir(c) {
      return c.env.leads.map(l => {
        const ds = c.dealsPorLead.get(l.id) || [];
        const ganhos = ds.filter(c.ganho);
        const princ = ganhos[0] || ds.slice().sort((a, b) => b.createdAt - a.createdAt)[0] || null;
        const m = c.matriculaDoLead(l.id);
        const cots = c.cotacoesPorLead.get(l.id) || [];
        const ultCot = cots[cots.length - 1] || null;
        const cts = c.contratosPorLead.get(l.id) || [];
        const ultCt = cts[cts.length - 1] || null;
        const assin = cts.filter(x => x.signedAt).map(x => x.signedAt).sort((a, b) => a - b)[0];
        const splits = ganhos.map(d => c.splitPorDeal.get(d.id)).filter(Boolean);
        const pagas = ganhos.flatMap(d => (c.parcelasPorDeal.get(d.id) || []).filter(p => p.paid));
        const valor = soma(ganhos, d => d.value);
        const recebido = soma(pagas, p => p.amount);
        const dataVenda = ganhos.map(d => dia(d.closedAt)).filter(Boolean).sort()[0] || null;
        const consTot = soma(splits, sp => (sp.netCourse == null ? 0 : c.eff(sp, "cons_curso")) + c.eff(sp, "cons_passagem") + c.eff(sp, "acom_consultor"));
        const lucro = soma(splits, sp => (sp.netCourse == null ? 0 : c.eff(sp, "peregrinos_net")));
        const inflReg = ganhos.flatMap(d => c.comInflPorDeal.get(d.id) || []);
        const inflPart = soma(splits, sp => c.eff(sp, "influencer_amount"));
        return Object.assign({ _id: "l-" + l.id }, ctxLead(c, l), ctxEscola(c, m), {
          criado_em: dia(l.createdAt), primeiro_contato: princ ? dia(princ.firstInteractionAt) : null,
          dias_ate_contato: princ ? M().diasEntre(dia(l.createdAt), dia(princ.firstInteractionAt)) : null,
          proximo_followup: princ && princ.followUpAt ? String(princ.followUpAt).slice(0, 10) : null,
          lead_ativo: l.active !== false, pretende_vir: nz(l.pretendeVir),
          etapa: princ ? c.etapaNome(princ) : "(sem negócio)", vendeu: ganhos.length > 0, matriculado: !!m,
          cotacoes: cots.length, valor_cotado: ultCot ? ultCot.value : null, cotacao_status: ultCot ? ultCot.status : null,
          contrato_status: ultCt ? ultCt.status : null, contrato_assinado_em: dia(assin),
          data_venda: dataVenda, dias_para_fechar: dataVenda ? M().diasEntre(dia(l.createdAt), dataVenda) : null,
          valor_venda: ganhos.length ? valor : null, lucro_peregrino: splits.length ? lucro : null,
          comissao_consultor: splits.length ? consTot : null,
          comissao_influenciador: ganhos.length ? (inflReg.length ? soma(inflReg, x => x.amount) : inflPart) : null,
          recebido: ganhos.length ? recebido : null, a_receber: ganhos.length ? r2(Math.max(0, valor - recebido)) : null,
        });
      });
    },
  };

  /* ---------- COMISSÕES DOS CONSULTORES (curso/venda + acomodação) ---------- */
  ASSUNTOS.com_consultor = {
    id: "com_consultor", label: "Comissões dos consultores", icone: "comissao", periodoPadrao: "pago_em",
    descricao: "Comissões de venda e de acomodação de cada consultor: valor, se já foi paga, quando e se está liberada.",
    campos: [F("tipo", "Tipo da comissão", "lista", G_COM)].concat(camposContexto(), camposEscola(), [
      F("valor_base", "Valor da venda / acomodação", "moeda", G_VEN), F("percentual", "Percentual", "percent", G_COM), F("valor", "Valor da comissão", "moeda", G_COM),
      F("status", "Situação", "lista", G_COM), F("paga", "Já foi paga?", "bool", G_COM),
      F("valor_pago", "Valor já pago", "moeda", G_COM), F("valor_pendente", "Valor ainda a pagar", "moeda", G_COM),
      F("liberada", "Liberada para pagar?", "bool", G_COM, { ajuda: "Curso: aluno pagou o mínimo e a escola recebeu o valor. Acomodação: custo enviado e curso quitado." }),
      F("pago_em", "Data do pagamento", "data", G_DAT), F("data_venda", "Data da venda", "data", G_DAT), F("criada_em", "Data de criação", "data", G_DAT),
      F("detalhe", "Detalhe", "texto", G_COM),
    ]),
    colunasPadrao: ["consultor", "cliente", "escola", "tipo", "valor", "status", "pago_em"],
    construir(c) {
      const out = [];
      c.env.commissions.forEach(x => {
        const d = c.dealPorId.get(x.dealId) || null;
        const l = d ? c.leadPorId.get(d.leadId) || null : null;
        const m = d ? c.matriculaDoLead(d.leadId) : null;
        const paga = x.status === "Pago";
        const rel = !paga && c.env.fn && c.dealPorId.has(x.dealId) && c.env.fn.commissionRelease ? c.env.fn.commissionRelease(x.dealId) : null;
        out.push(Object.assign({ _id: "cc-" + x.id }, ctxLead(c, l, x.consultorId), ctxEscola(c, m), {
          tipo: "Curso / venda", cliente: nz(x.dealName || (l && l.name)), consultor: nz(c.usuario(x.consultorId)), time: nz(c.timeDe(x.consultorId)), gerente: nz(c.gerenteDe(x.consultorId)),
          valor_base: x.dealValue, percentual: x.percentage, valor: x.amount, status: x.status, paga,
          valor_pago: paga ? x.amount : 0, valor_pendente: paga ? 0 : x.amount, liberada: paga ? true : !!(rel && rel.released),
          pago_em: paga ? dia(x.paidAt) : null, data_venda: d ? dia(d.closedAt) : null, criada_em: dia(x.createdAt), detalhe: null,
        }));
      });
      c.env.accSales.filter(a => a.sold > 0).forEach(a => {
        const e = c.matriculaPorId.get(a.enrollmentId) || null;
        const l = e ? c.leadPorId.get(e.leadId) || null : null;
        const d = e ? (c.dealsPorLead.get(e.leadId) || []).find(c.ganho) || null : null;
        const calc = c.env.fn.accCalc ? c.env.fn.accCalc(a) : { commission: r2(Math.max(0, a.sold - a.cost) * (a.pct / 100)), released: false };
        const paga = a.status === "Pago";
        out.push(Object.assign({ _id: "ca-" + a.id }, ctxLead(c, l, e ? e.consultorId : null), ctxEscola(c, e), {
          tipo: "Acomodação", cliente: nz(e ? e.name : (l && l.name)), consultor: nz(c.usuario(e ? e.consultorId : null)), time: nz(c.timeDe(e ? e.consultorId : null)), gerente: nz(c.gerenteDe(e ? e.consultorId : null)),
          valor_base: a.sold, percentual: a.pct, valor: calc.commission, status: a.status, paga,
          valor_pago: paga ? calc.commission : 0, valor_pendente: paga ? 0 : calc.commission, liberada: paga ? true : !!calc.released,
          pago_em: paga ? dia(a.paidAt) : null, data_venda: d ? dia(d.closedAt) : null, criada_em: dia(a.createdAt), detalhe: nz(a.description),
        }));
      });
      return out;
    },
  };

  /* ---------- COMISSÕES DOS INFLUENCIADORES ---------- */
  ASSUNTOS.com_influenciador = {
    id: "com_influenciador", label: "Comissões dos influenciadores", icone: "comissao", periodoPadrao: "pago_em",
    descricao: "O que cada influenciador (origem) gerou de comissão: valor, quanto já foi pago e o que falta.",
    campos: [F("influenciador", "Influenciador (origem da comissão)", "lista", G_ORI)].concat(camposContexto(), camposEscola(), [
      F("valor_base", "Valor da venda", "moeda", G_VEN), F("percentual", "Percentual", "percent", G_COM), F("valor", "Valor da comissão", "moeda", G_COM),
      F("valor_pago", "Valor já pago", "moeda", G_COM), F("valor_pendente", "Valor ainda a pagar", "moeda", G_COM), F("status", "Situação", "lista", G_COM),
      F("paga", "Já foi paga?", "bool", G_COM), F("pago_em", "Data do pagamento", "data", G_DAT), F("data_venda", "Data da venda", "data", G_DAT), F("criada_em", "Data de criação", "data", G_DAT),
    ]),
    colunasPadrao: ["influenciador", "cliente", "valor", "valor_pago", "status", "pago_em"],
    construir(c) {
      return c.env.influencerCommissions.map(x => {
        const d = x.dealId ? c.dealPorId.get(x.dealId) || null : null;
        const e = x.enrollmentId ? c.matriculaPorId.get(x.enrollmentId) || null : null;
        const leadId = d ? d.leadId : (e ? e.leadId : null);
        const l = leadId ? c.leadPorId.get(leadId) || null : null;
        const m = e || (leadId ? c.matriculaDoLead(leadId) : null);
        const consId = d ? c.consultorDoDeal(d) : (e ? e.consultorId : null);
        const paga = x.status === "Pago";
        return Object.assign({ _id: "ci-" + x.id }, ctxLead(c, l, consId), ctxEscola(c, m), {
          influenciador: nz(x.source), cliente: nz(x.dealName || (l && l.name)),
          valor_base: x.dealValue, percentual: x.percentage, valor: x.amount, valor_pago: x.paidAmount, valor_pendente: r2(Math.max(0, x.amount - x.paidAmount)),
          status: x.status, paga, pago_em: x.paidAmount > 0 ? dia(x.paidAt) : null, data_venda: d ? dia(d.closedAt) : null, criada_em: dia(x.createdAt),
        });
      });
    },
  };

  /* ---------- COMISSÕES DAS ESCOLAS ---------- */
  ASSUNTOS.com_escola = {
    id: "com_escola", label: "Comissões das escolas", icone: "comissao", periodoPadrao: "recebido_em",
    descricao: "O que cada escola deve de comissão para a Peregrinos: previsão, valor e se já foi recebido.",
    campos: camposContexto().concat(camposEscola(), [
      F("percentual", "Percentual", "percent", G_COM), F("base", "Base do cálculo (Net)", "moeda", G_COM), F("valor", "Valor da comissão", "moeda", G_COM),
      F("status", "Situação", "lista", G_COM), F("recebida", "Já recebida?", "bool", G_COM),
      F("valor_recebido", "Valor já recebido", "moeda", G_COM), F("valor_a_receber", "Valor a receber", "moeda", G_COM),
      F("previsao", "Previsão de recebimento", "data", G_DAT), F("recebido_em", "Recebida em", "data", G_DAT), F("criada_em", "Data de criação", "data", G_DAT),
    ]),
    colunasPadrao: ["cliente", "escola", "valor", "status", "previsao", "recebido_em"],
    construir(c) {
      return c.env.schoolCommissions.map(x => {
        const e = c.matriculaPorId.get(x.enrollmentId) || null;
        const l = e ? c.leadPorId.get(e.leadId) || null : null;
        const rec = x.status === "Recebido";
        return Object.assign({ _id: "ce-" + x.enrollmentId }, ctxLead(c, l, e ? e.consultorId : null), ctxEscola(c, e), {
          cliente: nz(e ? e.name : (l && l.name)),
          percentual: x.percentage, base: x.baseAmount, valor: x.amount, status: x.status, recebida: rec,
          valor_recebido: rec ? x.amount : 0, valor_a_receber: rec ? 0 : x.amount,
          previsao: nz(x.expected ? String(x.expected).slice(0, 10) : null), recebido_em: nz(x.received ? String(x.received).slice(0, 10) : null), criada_em: dia(x.createdAt),
        });
      });
    },
  };

  /* ---------- PARCELAS DOS CLIENTES (contas a receber) ---------- */
  ASSUNTOS.parcelas = {
    id: "parcelas", label: "Pagamentos dos clientes (parcelas)", icone: "caixa", periodoPadrao: "vencimento",
    descricao: "Cada parcela que o cliente deve ou já pagou: vencimento, pagamento, atraso, e de quem é a venda.",
    campos: camposContexto().concat(camposEscola(), [
      F("parcela", "Parcela (n/total)", "texto", G_FIN), F("numero_parcela", "Nº da parcela", "numero", G_FIN), F("total_parcelas", "Total de parcelas", "numero", G_FIN),
      F("valor", "Valor da parcela", "moeda", G_FIN), F("pago", "Já foi paga?", "bool", G_FIN),
      F("valor_pago", "Valor já recebido", "moeda", G_FIN), F("valor_aberto", "Valor em aberto", "moeda", G_FIN),
      F("atrasada", "Está atrasada?", "bool", G_FIN), F("dias_atraso", "Dias de atraso", "numero", G_FIN),
      F("vencimento", "Data de vencimento", "data", G_DAT), F("pago_em", "Data do pagamento", "data", G_DAT), F("valor_negocio", "Valor do negócio", "moeda", G_VEN),
    ]),
    colunasPadrao: ["cliente", "parcela", "valor", "vencimento", "pago", "pago_em", "consultor"],
    construir(c) {
      return c.env.receivables.map(x => {
        const d = c.dealPorId.get(x.dealId) || null;
        const l = d ? c.leadPorId.get(d.leadId) || null : null;
        const m = d ? c.matriculaDoLead(d.leadId) : null;
        const venc = x.dueDate ? String(x.dueDate).slice(0, 10) : null;
        const atr = !x.paid && !!venc && venc < c.hojeISO;
        return Object.assign({ _id: "p-" + x.id }, ctxLead(c, l, d ? c.consultorDoDeal(d) : null), ctxEscola(c, m), {
          cliente: nz(x.clientName || (l && l.name)),
          parcela: x.installmentNumber ? `${x.installmentNumber}/${x.installmentsTotal || "?"}` : null, numero_parcela: x.installmentNumber || null, total_parcelas: x.installmentsTotal || null,
          valor: x.amount, pago: !!x.paid, valor_pago: x.paid ? x.amount : 0, valor_aberto: x.paid ? 0 : x.amount,
          atrasada: atr, dias_atraso: atr ? M().diasEntre(venc, c.hojeISO) : null,
          vencimento: venc, pago_em: x.paid ? dia(x.paidAt) : null, valor_negocio: d ? d.value : null,
        });
      });
    },
  };

  /* ---------- ENVIOS ÀS ESCOLAS ---------- */
  ASSUNTOS.envios_escola = {
    id: "envios_escola", label: "Envios de dinheiro às escolas", icone: "caixa", periodoPadrao: "enviado_em",
    descricao: "Cada valor que a Peregrinos enviou para uma escola, por aluno, com data e comprovante.",
    campos: camposContexto().concat(camposEscola(), [
      F("valor", "Valor enviado", "moeda", G_FIN), F("enviado_em", "Data do envio", "data", G_DAT), F("comprovante", "Tem comprovante?", "bool", G_FIN), F("observacoes", "Observações", "texto", G_FIN),
    ]),
    colunasPadrao: ["enviado_em", "escola", "cliente", "valor", "consultor", "comprovante"],
    construir(c) {
      return c.env.schoolTransfers.map(x => {
        const e = c.matriculaPorId.get(x.enrollmentId) || null;
        const l = e ? c.leadPorId.get(e.leadId) || null : null;
        return Object.assign({ _id: "e-" + x.id }, ctxLead(c, l, e ? e.consultorId : null), ctxEscola(c, e), {
          cliente: nz(e ? e.name : (l && l.name)),
          valor: x.amount, enviado_em: x.sentAt ? String(x.sentAt).slice(0, 10) : null, comprovante: !!x.filePath, observacoes: nz(x.notes),
        });
      });
    },
  };

  /* ---------- DESPESAS (cadastradas + comissões pagas, como no Financeiro) ---------- */
  ASSUNTOS.despesas = {
    id: "despesas", label: "Despesas", icone: "despesa", periodoPadrao: "vencimento",
    descricao: "Despesas cadastradas e comissões já pagas (mesma lista do Financeiro), por categoria, vencimento e pagamento.",
    campos: [
      F("descricao", "Descrição", "texto", G_FIN), F("categoria", "Categoria", "lista", G_FIN), F("lancamento", "Tipo de lançamento", "lista", G_FIN),
      F("valor", "Valor", "moeda", G_FIN), F("pago", "Já foi paga?", "bool", G_FIN), F("recorrente", "É recorrente?", "bool", G_FIN),
      F("vencimento", "Data de vencimento / pagamento", "data", G_DAT), F("pago_em", "Data do pagamento", "data", G_DAT), F("observacoes", "Observações", "texto", G_FIN),
    ],
    colunasPadrao: ["vencimento", "descricao", "categoria", "valor", "pago", "pago_em"],
    construir(c) {
      return c.env.despesasTodas().map((x, i) => ({
        _id: "d-" + (x.id || i), descricao: nz(x.description), categoria: nz(x.category), lancamento: x.source === "comissao" || x.source === "influencer" ? "Comissão paga" : "Despesa cadastrada",
        valor: Number(x.amount) || 0, pago: !!x.paid, recorrente: !!x.recurring, vencimento: x.dueDate ? String(x.dueDate).slice(0, 10) : null,
        pago_em: x.paid ? dia(x.paidAt || x.dueDate) : null, observacoes: nz(x.notes),
      }));
    },
  };

  /* ---------- TRÁFEGO PAGO ---------- */
  ASSUNTOS.trafego = {
    id: "trafego", label: "Tráfego pago (investimentos)", icone: "anuncio", periodoPadrao: "data",
    descricao: "Cada investimento em anúncios: canal, campanha (origem), valor em euro e em moeda original.",
    campos: [
      F("canal", "Canal", "lista", G_MKT), F("campanha", "Campanha / origem", "lista", G_MKT, { ajuda: "Preenchida no cadastro do investimento (Financeiro › Tráfego Pago). Vazio = gasto geral." }),
      F("valor", "Valor (€)", "moeda", G_MKT), F("moeda", "Moeda lançada", "lista", G_MKT), F("valor_original", "Valor na moeda lançada", "numero", G_MKT), F("cambio", "Câmbio usado (R$ por €)", "numero", G_MKT),
      F("data", "Data do gasto", "data", G_DAT), F("observacoes", "Observações", "texto", G_MKT),
    ],
    colunasPadrao: ["data", "canal", "campanha", "valor", "observacoes"],
    construir(c) {
      return c.env.adSpend.map(x => ({
        _id: "t-" + x.id, canal: nz(x.channel), campanha: nz(x.origem), valor: x.amount, moeda: nz(x.currency), valor_original: x.amountOrig, cambio: x.fxRate,
        data: x.spendDate ? String(x.spendDate).slice(0, 10) : null, observacoes: nz(x.notes),
      }));
    },
  };

  /* ---------- MARKETING: custo × resultado por mês e origem ---------- */
  ASSUNTOS.marketing = {
    id: "marketing", label: "Marketing: custo × resultado (CAC)", icone: "anuncio", periodoPadrao: "mes",
    descricao: "Por mês e origem/campanha: quanto foi investido, quantos leads e vendas vieram, e o custo de cada um (CAC). Para o gasto entrar na campanha certa, informe a campanha no cadastro do tráfego pago.",
    campos: [
      F("mes", "Mês", "data", G_DAT, { ajuda: "Primeiro dia do mês. Gasto = mês do gasto; leads = mês de entrada; vendas = mês do fechamento." }),
      F("origem", "Origem / campanha", "lista", G_MKT, { ajuda: "\"(sem campanha)\" reúne os gastos de tráfego que não foram ligados a uma campanha." }),
      F("tipo_origem", "Tipo de origem", "lista", G_MKT), F("canal", "Canal de anúncio da origem", "lista", G_MKT, { ajuda: "Canal onde a campanha teve mais gasto (Meta, Google…). \"—\" = sem gasto lançado." }),
      F("gasto", "Investido em tráfego (€)", "moeda", G_MKT), F("leads", "Leads que entraram", "numero", G_MKT), F("vendas", "Vendas fechadas", "numero", G_MKT),
      F("receita", "Valor vendido", "moeda", G_MKT), F("lucro", "Lucro Peregrino", "moeda", G_MKT),
      F("comissao_consultor", "Comissões dos consultores", "moeda", G_MKT), F("comissao_influenciador", "Comissões dos influenciadores", "moeda", G_MKT),
    ],
    colunasPadrao: ["mes", "origem", "gasto", "leads", "vendas", "receita", "lucro"],
    derivadas: {
      cac: { rotulo: "CAC (tráfego ÷ vendas)", tipo: "moeda", calc: g => (g.soma("vendas") > 0 ? g.soma("gasto") / g.soma("vendas") : null) },
      cac_completo: { rotulo: "CAC completo ((tráfego + comissões) ÷ vendas)", tipo: "moeda", calc: g => (g.soma("vendas") > 0 ? (g.soma("gasto") + g.soma("comissao_consultor") + g.soma("comissao_influenciador")) / g.soma("vendas") : null) },
      cpl: { rotulo: "Custo por lead (tráfego ÷ leads)", tipo: "moeda", calc: g => (g.soma("leads") > 0 ? g.soma("gasto") / g.soma("leads") : null) },
      ticket: { rotulo: "Ticket médio", tipo: "moeda", calc: g => (g.soma("vendas") > 0 ? g.soma("receita") / g.soma("vendas") : null) },
      conversao: { rotulo: "Vendas ÷ leads do período", tipo: "percent", calc: g => (g.soma("leads") > 0 ? g.soma("vendas") / g.soma("leads") * 100 : null) },
      lucro_por_euro: { rotulo: "Lucro por € investido", tipo: "numero", calc: g => (g.soma("gasto") > 0 ? g.soma("lucro") / g.soma("gasto") : null) },
      lucro_menos_gasto: { rotulo: "Lucro − investido", tipo: "moeda", calc: g => g.soma("lucro") - g.soma("gasto") },
    },
    construir(c) {
      const SEM = "(sem campanha)", SEM_ORIGEM = "(sem origem)";
      const mes = iso => (iso ? iso.slice(0, 7) + "-01" : null);
      const mapa = new Map();
      const linha = (m, o) => {
        const k = m + "|" + o;
        if (!mapa.has(k)) mapa.set(k, { _id: "m-" + k, mes: m, origem: o, gasto: 0, leads: 0, vendas: 0, receita: 0, lucro: 0, comissao_consultor: 0, comissao_influenciador: 0 });
        return mapa.get(k);
      };
      const gastoPorCanal = new Map();   /* origem → canal → total (para achar o canal principal) */
      c.env.adSpend.forEach(x => {
        const m = mes(x.spendDate ? String(x.spendDate).slice(0, 10) : null);
        if (!m) return;
        const o = x.origem || SEM;
        linha(m, o).gasto = r2(linha(m, o).gasto + (Number(x.amount) || 0));
        if (!gastoPorCanal.has(o)) gastoPorCanal.set(o, new Map());
        const cm = gastoPorCanal.get(o);
        cm.set(x.channel || "Outro", (cm.get(x.channel || "Outro") || 0) + (Number(x.amount) || 0));
      });
      c.env.leads.forEach(l => {
        const m = mes(dia(l.createdAt));
        if (!m) return;
        linha(m, l.source || SEM_ORIGEM).leads += 1;
      });
      c.env.deals.filter(c.ganho).forEach(d => {
        const m = mes(dia(d.closedAt));
        if (!m) return;
        const l = c.leadPorId.get(d.leadId) || null;
        const lin = linha(m, (l && l.source) || SEM_ORIGEM);
        lin.vendas += 1; lin.receita = r2(lin.receita + (Number(d.value) || 0));
        const sp = c.splitPorDeal.get(d.id);
        if (sp) {
          if (sp.netCourse != null) lin.lucro = r2(lin.lucro + c.eff(sp, "peregrinos_net"));
          lin.comissao_consultor = r2(lin.comissao_consultor + (sp.netCourse == null ? 0 : c.eff(sp, "cons_curso")) + c.eff(sp, "cons_passagem") + c.eff(sp, "acom_consultor"));
          const regs = c.comInflPorDeal.get(d.id) || [];
          lin.comissao_influenciador = r2(lin.comissao_influenciador + (regs.length ? soma(regs, x => x.amount) : c.eff(sp, "influencer_amount")));
        }
      });
      const canalDe = o => {
        const cm = gastoPorCanal.get(o);
        if (!cm) return "—";
        return Array.from(cm.entries()).sort((a, b) => b[1] - a[1])[0][0];
      };
      return Array.from(mapa.values()).map(r => Object.assign(r, { tipo_origem: r.origem === SEM || r.origem === SEM_ORIGEM ? null : c.tipoOrigem(r.origem), canal: canalDe(r.origem) }));
    },
  };

  /* ---------- ACOMODAÇÃO ---------- */
  ASSUNTOS.acomodacao = {
    id: "acomodacao", label: "Acomodação", icone: "casa", periodoPadrao: "criada_em",
    descricao: "Vendas de acomodação: valor vendido, custo, lucro, quanto já foi enviado ao fornecedor e a comissão do consultor.",
    campos: [F("descricao", "Descrição da acomodação", "texto", G_VEN)].concat(camposContexto(), camposEscola(), [
      F("vendido", "Valor vendido", "moeda", G_VEN), F("custo", "Custo", "moeda", G_VEN), F("lucro", "Lucro", "moeda", G_VEN),
      F("enviado", "Já enviado ao fornecedor", "moeda", G_PGT), F("falta_enviar", "Falta enviar ao fornecedor", "moeda", G_PGT),
      F("percentual", "% de comissão do consultor", "percent", G_COM), F("comissao", "Comissão do consultor", "moeda", G_COM), F("comissao_status", "Situação da comissão", "lista", G_COM),
      F("comissao_liberada", "Comissão liberada p/ pagar?", "bool", G_COM), F("comissao_paga_em", "Comissão paga em", "data", G_DAT), F("criada_em", "Data do lançamento", "data", G_DAT),
    ]),
    colunasPadrao: ["cliente", "escola", "vendido", "custo", "lucro", "comissao", "comissao_status"],
    construir(c) {
      return c.env.accSales.map(a => {
        const e = c.matriculaPorId.get(a.enrollmentId) || null;
        const l = e ? c.leadPorId.get(e.leadId) || null : null;
        const enviado = soma(c.env.accTransfers.filter(x => x.accId === a.id), x => x.amount);
        const calc = c.env.fn.accCalc ? c.env.fn.accCalc(a) : { profit: r2(a.sold - a.cost), commission: r2(Math.max(0, a.sold - a.cost) * (a.pct / 100)), released: false };
        return Object.assign({ _id: "a-" + a.id }, ctxLead(c, l, e ? e.consultorId : null), ctxEscola(c, e), {
          cliente: nz(e ? e.name : (l && l.name)), descricao: nz(a.description),
          vendido: a.sold, custo: a.cost, lucro: calc.profit, enviado, falta_enviar: r2(Math.max(0, a.cost - enviado)),
          percentual: a.pct, comissao: calc.commission, comissao_status: a.status, comissao_liberada: a.status === "Pago" ? true : !!calc.released,
          comissao_paga_em: a.status === "Pago" ? dia(a.paidAt) : null, criada_em: dia(a.createdAt),
        });
      });
    },
  };

  /* ---------- MATRÍCULAS ---------- */
  ASSUNTOS.matriculas = {
    id: "matriculas", label: "Matrículas (alunos)", icone: "aluno", periodoPadrao: "criada_em",
    descricao: "Cada aluno matriculado: escola, turno, datas de chegada e início, situação do cadastro e valor do negócio.",
    campos: [F("nacionalidade", "Nacionalidade", "lista", G_CLI)].concat(camposContexto(), camposEscola(), [
      F("status", "Situação do cadastro", "lista", G_ESC), F("pendente", "Matrícula pendente?", "bool", G_ESC), F("valor_curso", "Valor do curso (matrícula)", "moeda", G_VEN),
      F("valor_negocio", "Valor do negócio", "moeda", G_VEN), F("lucro_peregrino", "Lucro Peregrino da venda", "moeda", G_PAR),
      F("chegada", "Data de chegada", "data", G_DAT), F("inicio_aulas", "Início das aulas", "data", G_DAT), F("pre_embarque", "Reunião pré-embarque", "data", G_DAT),
      F("data_venda", "Data da venda", "data", G_DAT), F("criada_em", "Data da matrícula", "data", G_DAT),
    ]),
    colunasPadrao: ["cliente", "escola", "turno", "chegada", "inicio_aulas", "status", "consultor"],
    construir(c) {
      return c.env.enrollments.map(e => {
        const l = c.leadPorId.get(e.leadId) || null;
        const d = (c.dealsPorLead.get(e.leadId) || []).find(c.ganho) || null;
        const sp = d ? c.splitPorDeal.get(d.id) : null;
        return Object.assign({ _id: "mt-" + e.id }, ctxLead(c, l, e.consultorId), ctxEscola(c, e), {
          cliente: nz(e.name || (l && l.name)), email: nz(e.email || (l && l.email)), nacionalidade: nz(e.nationality), status: nz(e.status), pendente: !!e.matriculaPendente,
          valor_curso: e.courseValue || null, valor_negocio: d ? d.value : null, lucro_peregrino: sp && sp.netCourse != null ? c.eff(sp, "peregrinos_net") : null,
          chegada: e.arrivalDate ? String(e.arrivalDate).slice(0, 10) : null, inicio_aulas: e.classStartDate ? String(e.classStartDate).slice(0, 10) : null,
          pre_embarque: e.preEmbarkAt ? String(e.preEmbarkAt).slice(0, 10) : null, data_venda: d ? dia(d.closedAt) : null, criada_em: dia(e.createdAt),
        });
      });
    },
  };

  /* ---------- COTAÇÕES ---------- */
  ASSUNTOS.cotacoes = {
    id: "cotacoes", label: "Cotações", icone: "cotacao", periodoPadrao: "criada_em",
    descricao: "Cada cotação enviada: consultor, valor, situação, validade e se o cliente acabou fechando venda.",
    campos: [F("numero", "Número da cotação", "texto", G_VEN)].concat(camposContexto(), [
      F("valor", "Valor da cotação", "moeda", G_VEN), F("status", "Situação", "lista", G_VEN), F("itens", "Itens", "texto", G_VEN), F("fechou", "Cliente fechou venda?", "bool", G_FUN),
      F("criada_em", "Data de criação", "data", G_DAT), F("emissao", "Data de emissão", "data", G_DAT), F("validade", "Validade", "data", G_DAT), F("aprovada_em", "Aprovada em", "data", G_DAT),
    ]),
    colunasPadrao: ["criada_em", "cliente", "consultor", "valor", "status", "fechou"],
    derivadas: { aprovacao: { rotulo: "% aprovadas", tipo: "percent", calc: g => (g.n ? g.igual("status", "Aprovada") / g.n * 100 : null) } },
    construir(c) {
      return c.env.quotes.map(q => {
        const l = q.leadId ? c.leadPorId.get(q.leadId) || null : null;
        const cid = q.consultorId || (l ? l.consultorId : null);
        const fechou = !!(q.leadId && (c.dealsPorLead.get(q.leadId) || []).some(c.ganho));
        return Object.assign({ _id: "q-" + q.id }, ctxLead(c, l, cid), {
          numero: nz(q.numero), cliente: nz(q.client || (l && l.name)), consultor: nz(c.usuario(cid) || q.consultorName),
          valor: q.value, status: nz(q.status), itens: nz(q.items), fechou, criada_em: dia(q.createdAt), emissao: q.emissao ? String(q.emissao).slice(0, 10) : null,
          validade: q.validade ? String(q.validade).slice(0, 10) : null, aprovada_em: dia(q.aprovadaEm),
        });
      });
    },
  };
  /* ---------- CONTRATOS ---------- */
  ASSUNTOS.contratos = {
    id: "contratos", label: "Contratos", icone: "contrato", periodoPadrao: "criado_em",
    descricao: "Cada contrato: cliente, valor, situação, quando foi assinado e como.",
    campos: [F("numero", "Número do contrato", "texto", G_VEN), F("titulo", "Título", "texto", G_VEN)].concat(camposContexto(), [
      F("valor", "Valor do contrato", "moeda", G_VEN), F("status", "Situação", "lista", G_VEN), F("modo", "Modelo", "lista", G_VEN), F("assinatura", "Tipo de assinatura", "lista", G_VEN),
      F("criado_em", "Data de criação", "data", G_DAT), F("assinado_em", "Data da assinatura", "data", G_DAT), F("dias_para_assinar", "Dias da criação até a assinatura", "numero", G_DAT),
    ]),
    colunasPadrao: ["criado_em", "cliente", "consultor", "valor", "status", "assinado_em"],
    construir(c) {
      return c.env.contracts.map(x => {
        const l = x.leadId ? c.leadPorId.get(x.leadId) || null : null;
        return Object.assign({ _id: "ct-" + x.id }, ctxLead(c, l), {
          numero: nz(x.numero), titulo: nz(x.title), cliente: nz(l ? l.name : (x.signerName || null)),
          valor: x.value, status: nz(x.status), modo: nz(x.modo), assinatura: nz(x.assinaturaTipo), criado_em: dia(x.createdAt), assinado_em: dia(x.signedAt),
          dias_para_assinar: x.signedAt ? M().diasEntre(dia(x.createdAt), dia(x.signedAt)) : null,
        });
      });
    },
  };

  /* ---------- REUNIÕES E AGENDA ---------- */
  const TIPO_AGENDA = { reuniao: "Reunião", tarefa: "Tarefa", aviso: "Aviso" };
  const SITUACAO_AGENDA = { agendada: "Agendada", remarcada: "Remarcada", realizada: "Realizada", nao_compareceu: "Não compareceu", cancelada: "Cancelada" };
  ASSUNTOS.agenda = {
    id: "agenda", label: "Reuniões e agenda", icone: "agenda", periodoPadrao: "data",
    descricao: "Reuniões e compromissos da agenda: situação (agendada, realizada, não compareceu), consultor, cliente e se o cliente fechou venda.",
    campos: [
      F("titulo", "Título", "texto", G_FUN), F("tipo", "Tipo", "lista", G_FUN), F("situacao", "Situação", "lista", G_FUN),
      F("marcada_pelo_cliente", "Marcada pelo próprio cliente (link de agendamento)?", "bool", G_FUN), F("local", "Local", "texto", G_FUN), F("observacoes", "Observações", "texto", G_FUN),
      F("fechou", "Cliente fechou venda?", "bool", G_FUN), F("data", "Data da reunião", "data", G_DAT), F("hora", "Hora", "texto", G_DAT), F("criada_em", "Data de criação", "data", G_DAT),
    ].concat(camposContexto()),
    colunasPadrao: ["data", "hora", "tipo", "situacao", "cliente", "consultor", "fechou"],
    derivadas: {
      comparecimento: { rotulo: "Comparecimento (% das marcadas que aconteceram)", tipo: "percent",
        calc: g => { const ok = g.igual("situacao", "Realizada"), falta = g.igual("situacao", "Não compareceu"); return ok + falta > 0 ? ok / (ok + falta) * 100 : null; } },
      virou_venda: { rotulo: "% em que o cliente fechou", tipo: "percent", calc: g => (g.n ? g.verdadeiros("fechou") / g.n * 100 : null) },
    },
    construir(c) {
      return c.env.agenda.map(a => {
        const l = a.leadId ? c.leadPorId.get(a.leadId) || null : null;
        const cid = a.consultorId || (l ? l.consultorId : null);
        return Object.assign({ _id: "ag-" + a.id }, ctxLead(c, l, cid), {
          titulo: nz(a.title), tipo: nz(TIPO_AGENDA[a.type] || a.type), situacao: nz(SITUACAO_AGENDA[a.status] || a.status),
          marcada_pelo_cliente: !!a.bookedByClient, local: nz(a.location), observacoes: nz(a.notes),
          cliente: nz(l ? l.name : a.clientName), fechou: !!(a.leadId && (c.dealsPorLead.get(a.leadId) || []).some(c.ganho)),
          data: a.itemDate ? String(a.itemDate).slice(0, 10) : null, hora: a.itemTime ? String(a.itemTime).slice(0, 5) : null, criada_em: dia(a.createdAt),
        });
      });
    },
  };

  /* ---------- API ---------- */
  let cache = null;   /* { ctx, linhas:{} } da última leitura dos dados */
  const montados = {};
  function assunto(id) {
    const a = ASSUNTOS[id];
    if (!a) return null;
    if (!montados[id]) montados[id] = M().montarAssunto(a);
    return montados[id];
  }
  /* relê os dados do CRM (chamar ao abrir a tela ou ao clicar em Atualizar) */
  function recarregar(env) {
    cache = { ctx: criarContexto(env || lerSistema()), linhas: {} };
    return cache;
  }
  function linhas(id) {
    if (!cache) recarregar();
    if (!cache.linhas[id]) cache.linhas[id] = ASSUNTOS[id].construir(cache.ctx);
    return cache.linhas[id];
  }
  function lista() { return ORDEM.map(id => ASSUNTOS[id]).filter(Boolean).map(a => ({ id: a.id, label: a.label, descricao: a.descricao, icone: a.icone })); }
  root.RelDados = { ORDEM, assunto, linhas, recarregar, lista, lerSistema, criarContexto };
})(typeof self !== "undefined" ? self : this);
