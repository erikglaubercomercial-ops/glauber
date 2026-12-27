/* Testes da tela "Relatório financeiro" (opcionais — ficam fora da publicação, ver .vercelignore).
   Rodar:  node testes/relatorio-financeiro.test.js
   Os dados são INVENTADOS (13 vendas fictícias). O repositório é público: números reais da empresa NÃO entram aqui.
   As contas são conferidas contra somas feitas no próprio teste. A conferência com os totais reais da auditoria
   fica num arquivo local fora do git (testes/auditoria-real.local.test.js). */
"use strict";
const assert = require("assert");
const RF = require("../relatorio-financeiro-motor.js");

let ok = 0;
const t = (nome, fn) => { try { fn(); ok++; console.log("  ok  " + nome); } catch (e) { console.error("FALHOU: " + nome + "\n   " + e.message); process.exitCode = 1; } };
const r2 = n => Math.round(n * 100) / 100;

/* ---------- base de 13 vendas fictícias ---------- */
const LIVRE = [612.37, 405.11, 298.64, 733.90, 251.08, 467.55, 480.26, 263.12, 301.47, 590.83, 655.29, 244.76, 498.02];
const soma2 = l => r2(l.reduce((a, b) => a + b, 0));
const LIVRE_TOTAL = soma2(LIVRE), RESERVA_TOTAL = soma2(LIVRE.map(x => r2(x * 0.3)));
const VENDA = [2100, 2600, 2400, 2300, 2500, 2200, 2650, 2350, 2450, 2550, 2700, 2250];
VENDA.push(r2(31000 - VENDA.reduce((a, b) => a + b, 0)));
const ESCOLAS = ["Escola A", "Escola B", "Escola C"];
const rows = LIVRE.map((livre, i) => {
  const comMkt = i < 6;                     /* 6 vendas sem custo de canal: 90 vão para o caixa de marketing */
  const sobra = i === 2 ? 25 : 0;
  return {
    _id: "v-d" + (i + 1), _lead: "l" + (i + 1), cliente: "Aluno " + (i + 1), escola: ESCOLAS[i % 3], consultor: i % 2 ? "Consultor X" : "Consultor Y",
    origem: comMkt ? "Instagram" : "Influenciador Z", tipo_origem: comMkt ? "Comum (sem custo)" : "Influenciador",
    fechado_em: "2026-11-" + String(10 + i).padStart(2, "0"), data_chegada: "2027-03-15",
    valor_negocio: VENDA[i], venda_total: VENDA[i], net_escola: VENDA[i] - 400, situacao_net: "Calculada", comissao_escola: 400,
    lucro_peregrino: r2(livre - sobra), sobra_curso: sobra, budget_mkt: comMkt ? 90 : 0, cac_fixo: 0, influenciador: comMkt ? 0 : 100,
    comissao_consultor_total: 150, comissao_consultor_status: i < 4 ? "Pago" : "Pendente", recebido: 0, enviado_escola: 0,
  };
});
const env = {
  rows, hoje: new Date(2026, 11, 20), receivables: [], schoolTransfers: [], accTransfers: [], despesas: [], quotes: [], leads: [], deals: [], dealsGanhos: [], enrollments: [],
  adSpend: [{ id: "a1", channel: "Meta", amount: 250, currency: "EUR", amountOrig: 250, fxRate: null, spendDate: "2026-11-30", origem: "Instagram" }],
  influencerCommissions: [{ id: "i1", dealId: null, source: "Influenciador W", amount: 120.5, paidAmount: 120.5, paidAt: new Date(2026, 10, 25).getTime() }],
  commissions: [], saldoInicial: 0,
};

t("13 vendas e faturamento somado", () => {
  const r = RF.relatorio(env, {});
  const k = id => r.kpis.find(x => x.id === id).valor;
  assert.strictEqual(k("n_vendas"), 13);
  assert.strictEqual(k("faturamento"), 31000);
  assert.strictEqual(k("ticket"), r2(31000 / 13));
});
t("resultado projetado = livre + caixa de marketing", () => {
  const k = id => RF.relatorio(env, {}).kpis.find(x => x.id === id).valor;
  assert.strictEqual(k("livre"), LIVRE_TOTAL);
  assert.strictEqual(k("projetado"), r2(LIVRE_TOTAL + 540));
  assert.strictEqual(k("mkt_acumulado"), 540);
  assert.strictEqual(k("livre_med"), r2(LIVRE_TOTAL / 13));
});
t("reserva de emergência (30% do livre) e divisão 40/30/30", () => {
  const k = id => RF.relatorio(env, {}).kpis.find(x => x.id === id).valor;
  assert.strictEqual(k("reserva"), RESERVA_TOTAL);
  assert.strictEqual(RF.somaDivisao(), 100);
  const d = RF.dividir(1000);
  assert.deepStrictEqual([d.erik, d.caio, d.reserva], [400, 300, 300]);
  /* resultado negativo: base 0, ninguém "paga" a divisão */
  assert.deepStrictEqual(RF.dividir(-50), { base: 0, erik: 0, caio: 0, reserva: 0 });
});
t("caixa de marketing: acumulado − tráfego − influenciador sem venda = saldo", () => {
  const r = RF.relatorio(env, {});
  assert.strictEqual(r.kpis.find(x => x.id === "c_mkt_saldo").valor, r2(540 - 250 - 120.5));
  assert.strictEqual(r.kpis.find(x => x.id === "c_trafego").valor, 250);
  assert.strictEqual(r.kpis.find(x => x.id === "c_infl_sem_venda").valor, 120.5);
});
t("saldo de caixa: inicial + entradas − saídas, com saldo inicial informado", () => {
  const e2 = Object.assign({}, env, { saldoInicial: 1000, receivables: [{ id: "p1", dealId: "d1", paid: true, paidAt: new Date(2026, 10, 12).getTime(), amount: 2000, dueDate: "2026-11-12" }] });
  const r = RF.relatorio(e2, {});
  assert.strictEqual(r.kpis.find(x => x.id === "c_entradas").valor, 2000);
  assert.strictEqual(r.kpis.find(x => x.id === "c_saidas").valor, r2(250 + 120.5));
  assert.strictEqual(r.kpis.find(x => x.id === "c_saldo_final").valor, r2(1000 + 2000 - 370.5));
});
t("CAC e comissões: pago × pendente", () => {
  const r = RF.relatorio(env, {});
  const k = id => r.kpis.find(x => x.id === id).valor;
  assert.strictEqual(k("com_total"), 150 * 13);
  assert.strictEqual(k("com_paga"), 150 * 4);
  assert.strictEqual(k("com_pendente"), 150 * 9);
  assert.strictEqual(k("cac_total"), 700);           /* 7 vendas com influenciador × 100 */
  assert.strictEqual(k("cac_pago"), 0);
  assert.strictEqual(k("cac_pendente"), 700);
});
t("venda sem Net fica fora do resultado e gera alerta", () => {
  const e2 = Object.assign({}, env, { rows: rows.map((x, i) => (i === 0 ? Object.assign({}, x, { net_escola: null, situacao_net: "Pendente (sem Net)", lucro_peregrino: null }) : x)) });
  const r = RF.relatorio(e2, {});
  assert.strictEqual(r.kpis.find(x => x.id === "livre").valor, r2(LIVRE_TOTAL - LIVRE[0]));
  assert.strictEqual(r.alertas.find(a => a.id === "sem_net").n, 1);
  assert.strictEqual(r.pendentes, 1);
});
t("filtros globais: escola, consultor, busca e período de fechamento", () => {
  const porEscola = RF.relatorio(env, { escola: "Escola A" });
  assert.strictEqual(porEscola.vendas.length, 5);
  assert.ok(porEscola.vendas.every(v => v.escola === "Escola A"));
  assert.strictEqual(RF.relatorio(env, { consultor: "Consultor X" }).vendas.length, 6);
  assert.strictEqual(RF.relatorio(env, { busca: "aluno 13" }).vendas.length, 1);
  const per = RF.relatorio(env, { periodoCampo: "fechamento", de: "2026-11-10", ate: "2026-11-12" });
  assert.strictEqual(per.vendas.length, 3);
});
t("regra dos 30 dias: data limite e alerta", () => {
  const e2 = Object.assign({}, env, {
    rows: [Object.assign({}, rows[0], { data_chegada: "2027-03-15", recebido: 500 })],
    receivables: [{ id: "p1", dealId: "d1", paid: false, dueDate: "2027-03-01", amount: 2000 }],
  });
  const v = RF.relatorio(e2, {}).vendas[0];
  assert.strictEqual(v.dataLimite, "2027-02-13");
  assert.ok(v.alerta30, "última parcela depois do limite deve alertar");
  const e3 = Object.assign({}, e2, { receivables: [{ id: "p1", dealId: "d1", paid: false, dueDate: "2027-02-10", amount: 2000 }] });
  assert.strictEqual(RF.relatorio(e3, {}).vendas[0].alerta30, null);
});
t("CAC e caixa de marketing na mesma venda: alerta de duplicidade", () => {
  const e2 = Object.assign({}, env, { rows: [Object.assign({}, rows[0], { budget_mkt: 100, influenciador: 100 })] });
  assert.strictEqual(RF.relatorio(e2, {}).alertas.find(a => a.id === "cac_caixa").n, 1);
  assert.strictEqual(RF.relatorio(env, {}).alertas.find(a => a.id === "cac_caixa").n, 0);
});
t("alertas dependentes da migração aparecem como 'aguardando'", () => {
  const a = RF.relatorio(env, {}).alertas.find(x => x.id === "pgto_sem_canal");
  assert.strictEqual(a.aguardaMigracao, true);
  const b = RF.relatorio(Object.assign({}, env, { temColunasNovas: true }), {}).alertas.find(x => x.id === "pgto_sem_canal");
  assert.strictEqual(b.aguardaMigracao, false);
});
t("origem Outro acima do limite", () => {
  const leads = Array.from({ length: 10 }, (_, i) => ({ id: "L" + i, name: "L" + i, source: i < 3 ? "Outro" : "Instagram", createdAt: new Date(2026, 10, 5).getTime() }));
  const a = RF.relatorio(Object.assign({}, env, { leads }), {}).alertas.find(x => x.id === "origem_outro");
  assert.strictEqual(a.n, 1);
});
t("drill-down: cada KPI de valor traz as linhas que o compõem", () => {
  const r = RF.relatorio(env, {});
  const k = r.kpis.find(x => x.id === "livre");
  assert.strictEqual(k.drill.rows.length, 13);
  assert.strictEqual(r2(k.drill.rows.reduce((s, x) => s + x.livre, 0)), k.valor);
  const m = r.kpis.find(x => x.id === "mkt_acumulado");
  assert.strictEqual(r2(m.drill.rows.reduce((s, x) => s + x.mkt, 0)), 540);
});
t("CSV: separador ;, vírgula decimal e BOM", () => {
  const csv = RF.paraCSV([{ id: "a", label: "A", tipo: "texto" }, { id: "v", label: "V", tipo: "moeda" }], [{ a: 'x"y', v: 1.5 }], { v: 1.5 });
  assert.ok(csv.startsWith("\uFEFF"));
  assert.ok(csv.includes('"x""y";1,5'));
  assert.ok(csv.endsWith('"TOTAL";1,5'));
});

t("funil: aprovada→venda nunca passa de 100% e lead→venda é calculado", () => {
  const leads = Array.from({ length: 4 }, (_, i) => ({ id: "L" + i, name: "L" + i, source: "Instagram", createdAt: new Date(2026, 10, 5).getTime(), _consultorNome: "" }));
  const quotes = [{ id: "q0", leadId: "L0", aprovadaEm: Date.now(), value: 10 }, { id: "q1", leadId: "L1", aprovadaEm: Date.now(), value: 10 }];
  const e2 = Object.assign({}, env, { leads, quotes, dealsGanhos: [{ leadId: "L0" }, { leadId: "L3" }], deals: [] });
  const k = id => RF.relatorio(e2, {}).kpis.find(x => x.id === id).valor;
  assert.strictEqual(k("f_venda"), 50);        /* 1 de 2 aprovadas */
  assert.strictEqual(k("f_lead_venda"), 50);   /* 2 de 4 leads */
  assert.strictEqual(k("f_cot"), 50);          /* 2 de 4 leads com cotação */
});
console.log(ok + " testes ok");
