/* Testes do gerador de relatórios (opcionais — não fazem parte do site; ficam fora da publicação, ver .vercelignore).
   Rodar:  node testes/dados.test.js
   Os dados são INVENTADOS; nenhum dado de cliente deve entrar neste arquivo (o repositório é público). */
"use strict";
/* Testa relatorios-dados.js com dados inventados, rodando as FÓRMULAS REAIS do script.js (extraídas do arquivo). */
const fs = require("fs");
const vm = require("vm");
const assert = require("assert");
const RAIZ = require("path").join(__dirname, "..") + "/";
const ler = f => fs.readFileSync(RAIZ + f, "utf8");

/* ---- extrai declarações do script.js (function X(...) {...} ou const X = ...;) ---- */
function extrair(src, nome) {
  const re = new RegExp("^(?:async\\s+)?function\\s+" + nome + "\\s*\\(|^const\\s+" + nome + "\\s*=", "m");
  const m = re.exec(src);
  if (!m) throw new Error("não achei " + nome);
  let i = m.index, depth = 0, started = false, inStr = null;
  for (let j = i; j < src.length; j++) {
    const ch = src[j], prev = src[j - 1];
    if (inStr) { if (ch === inStr && prev !== "\\") inStr = null; continue; }
    if (ch === '"' || ch === "'" || ch === "`") { inStr = ch; continue; }
    if (ch === "/" && src[j + 1] === "/") { j = src.indexOf("\n", j); continue; }
    if (ch === "/" && src[j + 1] === "*") { j = src.indexOf("*/", j) + 1; continue; }
    if ("({[".includes(ch)) { depth++; started = true; }
    else if (")}]".includes(ch)) { depth--; if (started && depth === 0 && /^function|^async/.test(src.slice(i, i + 8)) && ch === "}") return src.slice(i, j + 1); }
    else if (ch === ";" && depth === 0 && started && src.slice(i, i + 5) === "const") return src.slice(i, j + 1);
  }
  throw new Error("fim não achado " + nome);
}
const script = ler("script.js"), acc = ler("acomodacao-financeiro.js");
const codigoFormulas = [
  ...["round2", "cents2", "localDayStr", "leadIdOfDeal", "leadIdOfEnrollment", "splitIsManual", "splitEffective", "divisaoDoLucro", "commissionRelease",
    "clientePagouTudo", "commissionExpenseItems", "allExpenseItems"].map(n => extrair(script, n)),
  "const DIVISAO_LUCRO = { caixa: 0.30, caio: 0.30, erik: 0.40 };",
  "const DIVISAO_DESDE = new Date(2026, 10, 1, 0, 0, 0, 0).getTime();",
  extrair(acc, "accCalc"),
].join("\n");

/* ---- dados inventados no formato do CRM ---- */
const D = (a, m, d) => new Date(a, m - 1, d, 12).getTime();
const users = [
  { id: "u_c1", name: "Consultor 1", role: "Consultor", team_id: "T1" },
  { id: "u_c2", name: "Consultor 2", role: "Consultor", team_id: "T1" },
  { id: "u_c3", name: "Consultor 3", role: "Consultor", team_id: "T2" },
  { id: "u_mgr", name: "Marcos Gerente", role: "Gerente", team_id: null },
  { id: "u_mgr2", name: "Paula Gerente", role: "Gerente", team_id: null },
];
const teams = [{ id: "T1", name: "Time Brasil", managerId: "u_mgr", countries: [] }, { id: "T2", name: "Time Latinos", managerId: "u_mgr2", countries: [] }];
const schools = [
  { nome: "NED Limerick", destino: "Limerick", categoria: "Escola" }, { nome: "NED Dublin", destino: "Dublin", categoria: "Escola" },
  { nome: "Future Learning", destino: "Dublin", categoria: "Escola" }, { nome: "Future Learning", destino: "Athlone", categoria: "Escola" },
  { nome: "English Talks", destino: "Cork", categoria: "Escola" },
];
const STAGES = [{ id: "lead", label: "Lead Novo", isWon: false, isLost: false }, { id: "ganho", label: "Venda", isWon: true, isLost: false }, { id: "perdido", label: "Sem resposta", isWon: false, isLost: true }];
const sourceInfluencerConfig = { DUDA: { isInfluencer: true, isPaid: false }, "Campanha 2": { isInfluencer: false, isPaid: true }, "Indicação": { isInfluencer: false, isPaid: false } };
const COUNTRIES = [{ code: "BR", name: "Brasil" }, { code: "PT", name: "Portugal" }];
const L = (id, name, source, consultorId, createdAt, extra) => Object.assign({ id, name, email: name.toLowerCase() + "@x.com", phone: "(11) 9", countryCode: "BR", source, source2: "", category: "Outro", status: "Novo", temperature: "Frio",
  consultorId, active: true, comoConheceu: "", pretendeVir: "", createdAt, referredByLeadId: null }, extra || {});
const leads = [
  L("l1", "Ana", "DUDA", "u_c1", D(2026, 10, 1)), L("l2", "Bruno", "DUDA", "u_c1", D(2026, 10, 5)), L("l3", "Carla", "Campanha 2", "u_c2", D(2026, 11, 2)),
  L("l4", "Davi", "Campanha 2", "u_c2", D(2026, 11, 3)), L("l5", "Érica", "Campanha 2", "u_c3", D(2026, 11, 10)), L("l6", "Fábio", "Indicação", "u_c1", D(2026, 11, 12), { referredByLeadId: "l1" }),
  L("l7", "Gabi", "Indicação", "u_c1", D(2026, 12, 1), { countryCode: "PT" }), L("l8", "Hugo", "Campanha 2", "u_c3", D(2026, 12, 2)),
];
const N = (id, leadId, stage, value, closed, extra) => Object.assign({ id, name: leads.find(l => l.id === leadId).name, contact: "", info: "", value, stage, notes: "", leadId, followUpAt: null,
  consultorId: null, firstInteractionAt: closed ? closed - 2 * 86400000 : null, createdAt: leads.find(l => l.id === leadId).createdAt, closedAt: closed }, extra || {});
const deals = [
  N("d1", "l1", "ganho", 3000, D(2026, 10, 20)), N("d2", "l2", "lead", 2000, null), N("d3", "l3", "ganho", 2500, D(2026, 11, 20)), N("d4", "l4", "ganho", 2600, D(2026, 11, 25)),
  N("d5", "l5", "perdido", 2000, null), N("d6", "l6", "ganho", 2400, D(2026, 11, 28)), N("d7", "l7", "lead", 1000, null), N("d8", "l8", "lead", 1000, null),
];
const SP = (dealId, o) => Object.assign({ dealId, courseTotal: 0, fee: 0, base: 0, peregrinosGross: 0, consultorAmount: 0, managerId: null, managerAmount: 0, cacAmount: 0, kitAmount: 0,
  acomCobrado: 0, acomPago: 0, acomLucro: 0, netCourse: null, courseGross: 0, ganhoCurso: 0, custoCurso: null, passagemManual: null, sobraAmount: 0, consCurso: 0, consPassagem: 0,
  acomConsultor: 0, passagemAmount: 0, trafficFlag: false, influencerAmount: 0, influencerPendente: false, reservaAmount: 0, peregrinosNet: 0, overrides: {} }, o);
const saleSplits = [
  SP("d1", { courseTotal: 3000, courseGross: 3000, netCourse: 2352.3, consCurso: 236.68, influencerAmount: 100, peregrinosNet: 610.02, reservaAmount: 0 }),
  SP("d3", { courseTotal: 2500, courseGross: 2500, netCourse: 1899, consCurso: 112.5, cacAmount: 100, reservaAmount: 100, peregrinosNet: 237.5, acomLucro: 160, acomConsultor: 64 }),
  SP("d4", { courseTotal: 2600, courseGross: 2600, netCourse: null }),   /* pendente: sem Net */
  SP("d6", { courseTotal: 2400, courseGross: 2400, netCourse: 1800, consCurso: 0, peregrinosNet: 500, sobraAmount: 100, reservaAmount: 100 }),
];
const commissions = [
  { id: "c1", dealId: "d1", consultorId: "u_c1", dealName: "Ana", dealValue: 3000, percentage: 25, amount: 236.68, status: "Pago", paidAt: D(2026, 11, 15), createdAt: D(2026, 10, 21) },
  { id: "c3", dealId: "d3", consultorId: "u_c2", dealName: "Carla", dealValue: 2500, percentage: 25, amount: 112.5, status: "Pendente", paidAt: null, createdAt: D(2026, 11, 21) },
];
const influencerCommissions = [{ id: "i1", dealId: "d1", enrollmentId: "e1", source: "DUDA", dealName: "Ana", dealValue: 3000, percentage: 0, amount: 100, paidAmount: 100, status: "Pago", paidAt: D(2026, 11, 2), createdAt: D(2026, 10, 21) }];
const schoolCommissions = [{ enrollmentId: "e1", amount: 647.7, status: "Recebido", expected: "2026-11-10", received: "2026-11-12", createdAt: D(2026, 10, 25), percentage: 0, baseAmount: 0 }];
const enrollments = [
  { id: "e1", leadId: "l1", consultorId: "u_c1", name: "Ana Silva", school: "NED Limerck", turno: "PM - Segunda a Quinta", courseValue: 3000, arrivalDate: "2027-02-01", classStartDate: "2027-02-08", status: "Completo", matriculaPendente: false, createdAt: D(2026, 10, 22), nationality: "Brasileira", email: "", preEmbarkAt: null },
  { id: "e3", leadId: "l3", consultorId: "u_c2", name: "Carla Souza", school: "Future Learning", turno: "AM", courseValue: 2500, arrivalDate: null, classStartDate: null, status: "Aguardando aluno", matriculaPendente: true, createdAt: D(2026, 11, 22), nationality: "", email: "", preEmbarkAt: null },
  { id: "e6", leadId: "l6", consultorId: "u_c1", name: "Fábio Lima", school: "NED Dublin", turno: "AM", courseValue: 2400, arrivalDate: "2027-03-01", classStartDate: null, status: "Completo", matriculaPendente: false, createdAt: D(2026, 11, 29), nationality: "", email: "", preEmbarkAt: null },
];
const receivables = [
  { id: "r1", dealId: "d1", clientName: "Ana", installmentNumber: 1, installmentsTotal: 2, amount: 1500, dueDate: "2026-10-25", paid: true, paidAt: D(2026, 10, 25), createdAt: D(2026, 10, 21) },
  { id: "r2", dealId: "d1", clientName: "Ana", installmentNumber: 2, installmentsTotal: 2, amount: 1500, dueDate: "2026-11-25", paid: true, paidAt: D(2026, 11, 26), createdAt: D(2026, 10, 21) },
  { id: "r3", dealId: "d3", clientName: "Carla", installmentNumber: 1, installmentsTotal: 2, amount: 600, dueDate: "2026-11-21", paid: true, paidAt: D(2026, 11, 21), createdAt: D(2026, 11, 21) },
  { id: "r4", dealId: "d3", clientName: "Carla", installmentNumber: 2, installmentsTotal: 2, amount: 1900, dueDate: "2026-11-30", paid: false, paidAt: null, createdAt: D(2026, 11, 21) },
  { id: "r5", dealId: "d6", clientName: "Fábio", installmentNumber: 1, installmentsTotal: 1, amount: 2400, dueDate: "2027-01-10", paid: false, paidAt: null, createdAt: D(2026, 11, 28) },
];
const schoolTransfers = [{ id: "s1", enrollmentId: "e1", amount: 2352.3, sentAt: "2026-11-05", notes: "", filePath: "x.pdf", createdAt: D(2026, 11, 5) }, { id: "s3", enrollmentId: "e3", amount: 500, sentAt: "2026-11-23", notes: "parte", filePath: null, createdAt: D(2026, 11, 23) }];
const expenses = [{ id: "x1", description: "Software", category: "Ferramentas/Softwares", amount: 50, dueDate: "2026-11-10", paid: true, paidAt: D(2026, 11, 10), recurring: true, notes: "", createdAt: D(2026, 11, 1) }];
const adSpend = [
  { id: "t1", channel: "Meta", amount: 200, currency: "EUR", amountOrig: 200, fxRate: 5.5, spendDate: "2026-11-15", notes: "", origem: "Campanha 2", createdAt: D(2026, 11, 15) },
  { id: "t2", channel: "Meta", amount: 100, currency: "BRL", amountOrig: 550, fxRate: 5.5, spendDate: "2026-11-20", notes: "geral", origem: null, createdAt: D(2026, 11, 20) },
  { id: "t3", channel: "Google", amount: 50, currency: "EUR", amountOrig: 50, fxRate: null, spendDate: "2026-12-02", notes: "", origem: "Campanha 2", createdAt: D(2026, 12, 2) },
];
const quotes = [
  { id: "q1", client: "Ana", leadId: "l1", consultorId: "u_c1", consultorName: "Consultor 1", value: 3000, status: "Aprovada", numero: "1", items: "x", emissao: "2026-10-10", validade: "2026-10-31", aprovadaEm: D(2026, 10, 12), createdAt: D(2026, 10, 10) },
  { id: "q2", client: "Bruno", leadId: "l2", consultorId: "u_c1", consultorName: "Consultor 1", value: 2000, status: "Enviada", numero: "2", items: "x", emissao: "2026-10-12", validade: "", aprovadaEm: null, createdAt: D(2026, 10, 12) },
];
const contracts = [{ id: "ct1", leadId: "l1", title: "Contrato", value: 3000, status: "Assinado", signerName: "Ana", signedAt: D(2026, 10, 15), numero: "C1", modo: "proposta", assinaturaTipo: null, createdAt: D(2026, 10, 13) }];
const accSales = [
  { id: "a1", enrollmentId: "e1", description: "Homestay", sold: 500, cost: 220, pct: 40, status: "Pago", paidAt: "2026-12-03T10:57:50.993+00:00", notes: "", createdAt: D(2026, 11, 25) },
  { id: "a3", enrollmentId: "e3", description: "Residência", sold: 250, cost: 161, pct: 40, status: "Pendente", paidAt: null, notes: "", createdAt: D(2026, 11, 26) },
];
const accTransfers = [{ id: "at1", accId: "a1", amount: 220, sentAt: "2026-11-27", notes: "", createdAt: D(2026, 11, 27) }];
const agendaItems = [
  { id: "g1", title: "Reunião com Ana", type: "reuniao", itemDate: "2026-10-10", itemTime: "10:00:00", consultorId: "u_c1", leadId: "l1", status: "realizada", bookedByClient: true, location: "Meet", notes: "", clientName: "", createdAt: D(2026, 10, 5) },
  { id: "g2", title: "Reunião com Bruno", type: "reuniao", itemDate: "2026-10-12", itemTime: "15:30:00", consultorId: "u_c1", leadId: "l2", status: "nao_compareceu", bookedByClient: false, location: "", notes: "", clientName: "", createdAt: D(2026, 10, 6) },
  { id: "g3", title: "Reunião com Carla", type: "reuniao", itemDate: "2026-11-05", itemTime: "09:00:00", consultorId: "u_c2", leadId: "l3", status: "realizada", bookedByClient: false, location: "", notes: "", clientName: "", createdAt: D(2026, 11, 3) },
  { id: "g4", title: "Lead sem cadastro", type: "reuniao", itemDate: "2026-11-06", itemTime: "11:00:00", consultorId: "u_c3", leadId: null, status: "agendada", bookedByClient: true, location: "", notes: "", clientName: "Fulano de Fora", createdAt: D(2026, 11, 4) },
];
const commissionSettings = { defaultPercentage: 25, platformFee: 530, platformPct: 25, managerFixed: 100, cacFixed: 100, releaseMinPaid: 500 };
let accLoaded = true;

const sandbox = { deals, leads, users, teams, schools, enrollments, saleSplits, commissions, influencerCommissions, schoolCommissions, receivables, schoolTransfers, expenses, adSpend,
  quotes, contracts, accSales, accTransfers, agendaItems, STAGES, sourceInfluencerConfig, COUNTRIES, commissionSettings, accLoaded, console, Date, Math, Number, String, Array, Set, Map, Object, JSON };
vm.createContext(sandbox);
vm.runInContext(codigoFormulas, sandbox);
vm.runInContext(ler("relatorios-motor.js"), sandbox);
vm.runInContext(ler("relatorios-dados.js"), sandbox);
const RM = sandbox.RelMotor, RD = sandbox.RelDados;

/* "hoje" fixo: 03/12/2026 */
const envBase = () => { const e = RD.lerSistema(); e.hoje = new Date(2026, 11, 3, 12); return e; };
RD.recarregar(envBase());

let ok = 0;
const t = (nome, fn) => { try { fn(); ok++; console.log("  ok  " + nome); } catch (e) { console.error("FALHOU: " + nome + "\n   " + String(e.message).slice(0, 900).replace(/\n/g, "\n   ")); process.exitCode = 1; } };
const rodar = (id, cfg) => RM.executar(RD.assunto(id), RD.linhas(id), cfg, new Date(2026, 11, 3, 12));
const col = (res, id) => Array.from(res.linhas, l => l[id]);   /* Array do realm principal (o do vm tem outro protótipo) */

t("todos os assuntos constroem linhas sem erro e têm campos válidos", () => {
  RD.ORDEM.forEach(id => {
    const ds = RD.assunto(id), ls = RD.linhas(id);
    assert.ok(ds && ds.campos.length > 3, id);
    (ds.colunasPadrao || []).forEach(c => assert.ok(ds.campoPorId[c], `${id}: coluna padrão inexistente ${c}`));
    ls.forEach(r => { assert.ok(r._id, id + " sem _id"); Object.keys(r).forEach(k => { if (!k.startsWith("_")) assert.ok(ds.campoPorId[k], `${id}: linha tem '${k}' que não está nos campos`); }); });
    ds.campos.forEach(f => { assert.ok(["texto", "lista", "numero", "moeda", "percent", "data", "bool"].includes(f.tipo), `${id}.${f.id} tipo ${f.tipo}`); });
    const ids = ds.campos.map(f => f.id); assert.strictEqual(new Set(ids).size, ids.length, id + " tem campo repetido");
    assert.ok(ds.campoPorId[ds.periodoPadrao], `${id}: campo de período ${ds.periodoPadrao} não existe`);
    Object.values(ds.derivadas || {}).forEach(d => assert.ok(typeof d.calc === "function"));
  });
});
t("datas das linhas estão no formato AAAA-MM-DD", () => {
  RD.ORDEM.forEach(id => { const ds = RD.assunto(id); RD.linhas(id).forEach(r => ds.campos.filter(f => f.tipo === "data").forEach(f => { if (r[f.id] != null) assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(r[f.id]), `${id}.${f.id}=${r[f.id]}`); })); });
});

/* ---- VENDAS ---- */
t("vendas: só negócios ganhos (4) com contexto do lead e da escola", () => {
  const v = RD.linhas("vendas");
  assert.strictEqual(v.length, 4);
  const ana = v.find(r => r.cliente === "Ana");
  assert.strictEqual(ana.origem, "DUDA"); assert.strictEqual(ana.tipo_origem, "Influenciador");
  assert.strictEqual(ana.consultor, "Consultor 1"); assert.strictEqual(ana.time, "Time Brasil"); assert.strictEqual(ana.gerente, "Marcos Gerente");
  assert.strictEqual(ana.fechado_em, "2026-10-20"); assert.strictEqual(ana.criado_em, "2026-10-01"); assert.strictEqual(ana.dias_para_fechar, 19);
  assert.strictEqual(ana.escola, "NED Limerick", "juntou 'NED Limerck' ao nome certo");
  assert.strictEqual(ana.cidade, "Limerick"); assert.strictEqual(ana.periodo_turno, "PM"); assert.strictEqual(ana.pais, "Brasil");
  const carla = v.find(r => r.cliente === "Carla");
  assert.strictEqual(carla.escola, "Future Learning"); assert.strictEqual(carla.cidade, null, "escola em 2 cidades → cidade vazia");
  assert.strictEqual(v.find(r => r.cliente === "Fábio").indicado, true); assert.strictEqual(v.find(r => r.cliente === "Fábio").indicado_por, "Ana");
});
t("vendas: partilha, lucro e divisão iguais às fórmulas do sistema", () => {
  const v = RD.linhas("vendas");
  const ana = v.find(r => r.cliente === "Ana");
  assert.strictEqual(ana.valor_negocio, 3000); assert.strictEqual(ana.net_escola, 2352.3); assert.strictEqual(ana.comissao_escola, 647.7);
  assert.strictEqual(ana.lucro_peregrino, 610.02); assert.strictEqual(ana.comissao_consultor_curso, 236.68); assert.strictEqual(ana.influenciador, 100);
  assert.strictEqual(ana.situacao_net, "Calculada");
  assert.strictEqual(ana.base_divisao, null, "venda de outubro: fora da divisão (só a partir de 01/11/2026)");
  const carla = v.find(r => r.cliente === "Carla");
  assert.strictEqual(carla.lucro_peregrino, 237.5); assert.strictEqual(carla.comissao_consultor_acom, 64);
  assert.strictEqual(carla.comissao_consultor_total, 176.5, "112,50 + 0 + 64");
  assert.strictEqual(carla.base_divisao, 237.5); assert.strictEqual(carla.caixa_reserva, 71.25); assert.strictEqual(carla.caio, 71.25); assert.strictEqual(carla.erik, 95);
  assert.strictEqual(carla.cac_fixo, 100); assert.strictEqual(carla.budget_mkt, 100);
  const davi = v.find(r => r.cliente === "Davi");
  assert.strictEqual(davi.situacao_net, "Pendente (sem Net)"); assert.strictEqual(davi.lucro_peregrino, null); assert.strictEqual(davi.comissao_escola, null);
  const fabio = v.find(r => r.cliente === "Fábio");
  assert.strictEqual(fabio.base_divisao, 600, "lucro 500 + sobra 100");
});
t("vendas: pagamentos do cliente, escola e comissões", () => {
  const v = RD.linhas("vendas");
  const ana = v.find(r => r.cliente === "Ana"), carla = v.find(r => r.cliente === "Carla"), fabio = v.find(r => r.cliente === "Fábio");
  assert.strictEqual(ana.recebido, 3000); assert.strictEqual(ana.a_receber, 0); assert.strictEqual(ana.quitado, true); assert.strictEqual(ana.parcelas, 2); assert.strictEqual(ana.parcelas_pagas, 2);
  assert.strictEqual(carla.recebido, 600); assert.strictEqual(carla.a_receber, 1900); assert.strictEqual(carla.quitado, false);
  assert.strictEqual(carla.atrasado, true, "parcela de 30/11 em aberto e hoje é 03/12"); assert.strictEqual(carla.proximo_vencimento, "2026-11-30");
  assert.strictEqual(fabio.atrasado, false); assert.strictEqual(fabio.proximo_vencimento, "2027-01-10");
  assert.strictEqual(ana.enviado_escola, 2352.3); assert.strictEqual(ana.falta_enviar_escola, 0);
  assert.strictEqual(carla.enviado_escola, 500); assert.strictEqual(carla.falta_enviar_escola, 1399);
  assert.strictEqual(ana.comissao_consultor_status, "Pago"); assert.strictEqual(ana.comissao_consultor_paga_em, "2026-11-15"); assert.strictEqual(ana.comissao_consultor_liberada, true);
  assert.strictEqual(carla.comissao_consultor_status, "Pendente"); assert.strictEqual(carla.comissao_consultor_liberada, true, "pagou 600 ≥ 500 e a escola recebeu 500");
  assert.strictEqual(ana.infl_comissao, 100); assert.strictEqual(ana.infl_comissao_paga, 100); assert.strictEqual(ana.infl_status, "Pago");
  assert.strictEqual(ana.escola_comissao, 647.7); assert.strictEqual(ana.escola_comissao_status, "Recebido"); assert.strictEqual(ana.escola_comissao_recebida_em, "2026-11-12");
  assert.strictEqual(fabio.comissao_consultor_status, null);
});
t("vendas: relatório 'lucro por consultor em novembro' soma certo", () => {
  const r = rodar("vendas", { periodo: { campo: "fechado_em", preset: "custom", de: "2026-11-01", ate: "2026-11-30" }, agrupar: [{ campo: "consultor" }],
    metricas: [{ campo: "*", agg: "contagem" }, { campo: "valor_negocio", agg: "soma" }, { campo: "lucro_peregrino", agg: "soma" }] });
  const caio = r.linhas.find(l => l["grupo:consultor:"] === "Consultor 2"), erik = r.linhas.find(l => l["grupo:consultor:"] === "Consultor 1");
  assert.strictEqual(caio["contagem:*"], 2); assert.strictEqual(caio["soma:valor_negocio"], 5100); assert.strictEqual(caio["soma:lucro_peregrino"], 237.5);
  assert.strictEqual(erik["contagem:*"], 1); assert.strictEqual(erik["soma:lucro_peregrino"], 500);
  assert.strictEqual(r.total["soma:lucro_peregrino"], 737.5);
});

/* ---- LEADS / FUNIL ---- */
t("leads: 8 linhas; vendeu, etapa e totais por origem (influenciador DUDA)", () => {
  assert.strictEqual(RD.linhas("leads").length, 8);
  const r = rodar("leads", { filtros: [{ campo: "origem", op: "em", v: ["DUDA"] }], metricas: [{ campo: "*", agg: "contagem" }, { campo: "vendeu", agg: "verdadeiros" }, { campo: "valor_venda", agg: "soma" },
    { campo: "lucro_peregrino", agg: "soma" }, { campo: "comissao_influenciador", agg: "soma" }, { campo: "comissao_consultor", agg: "soma" }, { derivada: "conversao" }] });
  const l = r.linhas[0];
  assert.strictEqual(l["contagem:*"], 2); assert.strictEqual(l["verdadeiros:vendeu"], 1); assert.strictEqual(l["soma:valor_venda"], 3000);
  assert.strictEqual(l["soma:lucro_peregrino"], 610.02); assert.strictEqual(l["soma:comissao_influenciador"], 100); assert.strictEqual(l["soma:comissao_consultor"], 236.68);
  assert.strictEqual(l["derivada:conversao"], 50);
});
t("leads: funil por origem, conversão e etapa", () => {
  const r = rodar("leads", { agrupar: [{ campo: "origem" }], metricas: [{ campo: "*", agg: "contagem" }, { campo: "vendeu", agg: "verdadeiros" }, { derivada: "conversao" }] });
  const c2 = r.linhas.find(l => l["grupo:origem:"] === "Campanha 2");
  assert.strictEqual(c2["contagem:*"], 4); assert.strictEqual(c2["verdadeiros:vendeu"], 2);
  const por = RD.linhas("leads").find(x => x.cliente === "Érica");
  assert.strictEqual(por.etapa, "Sem resposta"); assert.strictEqual(por.vendeu, false);
  assert.strictEqual(RD.linhas("leads").find(x => x.cliente === "Gabi").pais, "Portugal");
});
t("leads: cotações, contrato e datas do funil", () => {
  const ana = RD.linhas("leads").find(x => x.cliente === "Ana");
  assert.strictEqual(ana.cotacoes, 1); assert.strictEqual(ana.valor_cotado, 3000); assert.strictEqual(ana.cotacao_status, "Aprovada");
  assert.strictEqual(ana.contrato_status, "Assinado"); assert.strictEqual(ana.contrato_assinado_em, "2026-10-15");
  assert.strictEqual(ana.primeiro_contato, "2026-10-18"); assert.strictEqual(ana.dias_ate_contato, 17); assert.strictEqual(ana.matriculado, true);
  assert.strictEqual(ana.data_venda, "2026-10-20");
  const bruno = RD.linhas("leads").find(x => x.cliente === "Bruno");
  assert.strictEqual(bruno.valor_venda, null); assert.strictEqual(bruno.lucro_peregrino, null); assert.strictEqual(bruno.etapa, "Lead Novo");
});

/* ---- COMISSÕES ---- */
t("comissões de consultores: curso + acomodação; 'pagas no período de um consultor da escola X'", () => {
  const todas = RD.linhas("com_consultor");
  assert.strictEqual(todas.length, 4);
  const r = rodar("com_consultor", { periodo: { campo: "pago_em", preset: "custom", de: "2026-11-01", ate: "2026-12-31" }, filtros: [
    { campo: "consultor", op: "em", v: ["Consultor 1"] }, { campo: "escola", op: "em", v: ["NED Limerick"] }, { campo: "status", op: "em", v: ["Pago"] }], colunas: ["consultor", "cliente", "tipo", "valor", "pago_em"] });
  assert.strictEqual(r.linhas.length, 2, "comissão do curso (15/11) + comissão da acomodação (03/12)");
  assert.strictEqual(r.total.valor, r2(236.68 + 112));
  assert.deepStrictEqual(col(r, "tipo").sort(), ["Acomodação", "Curso / venda"]);
  assert.strictEqual(todas.find(x => x.tipo === "Acomodação" && x.status === "Pendente").liberada, false, "acomodação: curso da Carla ainda não quitado");
  assert.strictEqual(todas.find(x => x.cliente === "Carla" && x.tipo === "Curso / venda").liberada, true);
});
function r2(n) { return Math.round(n * 100) / 100; }
t("comissões de influenciadores e de escolas", () => {
  const ci = RD.linhas("com_influenciador")[0];
  assert.strictEqual(ci.influenciador, "DUDA"); assert.strictEqual(ci.valor, 100); assert.strictEqual(ci.valor_pago, 100); assert.strictEqual(ci.valor_pendente, 0); assert.strictEqual(ci.escola, "NED Limerick"); assert.strictEqual(ci.consultor, "Consultor 1");
  const ce = RD.linhas("com_escola")[0];
  assert.strictEqual(ce.escola, "NED Limerick"); assert.strictEqual(ce.recebida, true); assert.strictEqual(ce.valor_recebido, 647.7); assert.strictEqual(ce.recebido_em, "2026-11-12"); assert.strictEqual(ce.consultor, "Consultor 1");
});

/* ---- PARCELAS / ENVIOS / DESPESAS / TRÁFEGO ---- */
t("parcelas: atraso e valores em aberto", () => {
  const atrasadas = rodar("parcelas", { filtros: [{ campo: "atrasada", op: "sim" }], colunas: ["cliente", "valor", "vencimento", "dias_atraso", "consultor", "escola"] });
  assert.strictEqual(atrasadas.linhas.length, 1);
  assert.strictEqual(atrasadas.linhas[0].dias_atraso, 3); assert.strictEqual(atrasadas.linhas[0].consultor, "Consultor 2"); assert.strictEqual(atrasadas.linhas[0].escola, "Future Learning");
  const tot = rodar("parcelas", { metricas: [{ campo: "valor_aberto", agg: "soma" }, { campo: "valor_pago", agg: "soma" }] });
  assert.strictEqual(tot.linhas[0]["soma:valor_aberto"], 4300); assert.strictEqual(tot.linhas[0]["soma:valor_pago"], 3600);
  const mes = rodar("parcelas", { filtros: [{ campo: "pago", op: "sim" }], agrupar: [{ campo: "pago_em", gran: "mes" }], metricas: [{ campo: "valor", agg: "soma" }] });
  assert.deepStrictEqual(col(mes, "grupo:pago_em:mes"), ["out/2026", "nov/2026"]); assert.deepStrictEqual(col(mes, "soma:valor"), [1500, 2100]);
});
t("envios às escolas e despesas (inclui comissões pagas)", () => {
  const e = RD.linhas("envios_escola"); assert.strictEqual(e.length, 2);
  assert.strictEqual(e.find(x => x.cliente === "Ana Silva").escola, "NED Limerick"); assert.strictEqual(e.find(x => x.cliente === "Ana Silva").comprovante, true);
  const d = RD.linhas("despesas");
  assert.strictEqual(d.length, 1 + 1 + 1, "1 cadastrada + comissão de consultor paga + comissão de influenciador paga");
  assert.ok(d.some(x => x.lancamento === "Comissão paga" && x.categoria === "Comissão de consultor" && x.valor === 236.68));
  assert.strictEqual(rodar("despesas", { metricas: [{ campo: "valor", agg: "soma" }] }).linhas[0]["soma:valor"], r2(50 + 236.68 + 100));
});
t("tráfego pago e campanha", () => {
  const t0 = RD.linhas("trafego"); assert.strictEqual(t0.length, 3);
  const r = rodar("trafego", { agrupar: [{ campo: "campanha" }], metricas: [{ campo: "valor", agg: "soma" }] });
  assert.strictEqual(r.linhas.find(l => l["grupo:campanha:"] === "Campanha 2")["soma:valor"], 250);
  assert.strictEqual(r.linhas.find(l => l["grupo:campanha:"] === "(vazio)")["soma:valor"], 100);
});

/* ---- MARKETING / CAC ---- */
t("marketing: CAC por campanha e mês", () => {
  const r = rodar("marketing", { filtros: [{ campo: "origem", op: "em", v: ["Campanha 2"] }], periodo: { campo: "mes", preset: "custom", de: "2026-11-01", ate: "2026-11-30" },
    metricas: [{ campo: "gasto", agg: "soma" }, { campo: "leads", agg: "soma" }, { campo: "vendas", agg: "soma" }, { derivada: "cac" }, { derivada: "cpl" }, { derivada: "cac_completo" }, { derivada: "ticket" }] });
  const l = r.linhas[0];
  assert.strictEqual(l["soma:gasto"], 200); assert.strictEqual(l["soma:leads"], 3); assert.strictEqual(l["soma:vendas"], 2);
  assert.strictEqual(l["derivada:cac"], 100); assert.ok(Math.abs(l["derivada:cpl"] - 200 / 3) < 1e-9); assert.strictEqual(l["derivada:ticket"], 2550);
  assert.strictEqual(l["derivada:cac_completo"], (200 + 112.5 + 64) / 2, "tráfego + comissão consultor (curso+acomodação) ÷ vendas");
});
t("marketing: gasto sem campanha fica à parte e entra no CAC geral do período", () => {
  const semCamp = RD.linhas("marketing").find(x => x.origem === "(sem campanha)");
  assert.strictEqual(semCamp.gasto, 100); assert.strictEqual(semCamp.vendas, 0);
  const geral = rodar("marketing", { periodo: { campo: "mes", preset: "custom", de: "2026-11-01", ate: "2026-11-30" }, metricas: [{ campo: "gasto", agg: "soma" }, { campo: "vendas", agg: "soma" }, { derivada: "cac" }] }).linhas[0];
  assert.strictEqual(geral["soma:gasto"], 300); assert.strictEqual(geral["soma:vendas"], 3); assert.strictEqual(geral["derivada:cac"], 100);
  const canal = RD.linhas("marketing").find(x => x.origem === "Campanha 2");
  assert.strictEqual(canal.canal, "Meta", "canal principal da campanha = o de maior gasto");
  assert.strictEqual(RD.linhas("marketing").find(x => x.origem === "DUDA").canal, "—");
  const abr = rodar("marketing", { agrupar: [{ campo: "mes", gran: "mes" }], metricas: [{ campo: "gasto", agg: "soma" }, { campo: "vendas", agg: "soma" }, { derivada: "cac" }] });
  assert.deepStrictEqual(col(abr, "grupo:mes:mes"), ["out/2026", "nov/2026", "dez/2026"]);
  assert.strictEqual(abr.linhas[2]["derivada:cac"], null, "dezembro: gasto de 50 e nenhuma venda → sem CAC");
});

/* ---- OUTROS ---- */
t("acomodação, matrículas, cotações e contratos", () => {
  const a = RD.linhas("acomodacao"); assert.strictEqual(a.length, 2);
  const a1 = a.find(x => x.descricao === "Homestay"); assert.strictEqual(a1.lucro, 280); assert.strictEqual(a1.comissao, 112); assert.strictEqual(a1.enviado, 220); assert.strictEqual(a1.falta_enviar, 0); assert.strictEqual(a1.comissao_paga_em, "2026-12-03");
  const m = RD.linhas("matriculas"); assert.strictEqual(m.length, 3);
  assert.strictEqual(m.find(x => x.cliente === "Ana Silva").lucro_peregrino, 610.02); assert.strictEqual(m.find(x => x.cliente === "Carla Souza").pendente, true);
  const q = rodar("cotacoes", { metricas: [{ derivada: "aprovacao" }, { campo: "valor", agg: "soma" }] }).linhas[0];
  assert.strictEqual(q["derivada:aprovacao"], 50); assert.strictEqual(q["soma:valor"], 5000);
  assert.strictEqual(RD.linhas("cotacoes").find(x => x.cliente === "Ana").fechou, true);
  const ct = RD.linhas("contratos")[0]; assert.strictEqual(ct.dias_para_assinar, 2); assert.strictEqual(ct.consultor, "Consultor 1");
});
t("agenda: situação, comparecimento e quem fechou venda", () => {
  const a = RD.linhas("agenda"); assert.strictEqual(a.length, 4);
  assert.strictEqual(a.find(x => x.titulo === "Reunião com Ana").situacao, "Realizada"); assert.strictEqual(a.find(x => x.titulo === "Reunião com Ana").fechou, true);
  assert.strictEqual(a.find(x => x.titulo === "Reunião com Ana").hora, "10:00"); assert.strictEqual(a.find(x => x.titulo === "Reunião com Ana").marcada_pelo_cliente, true);
  assert.strictEqual(a.find(x => x.titulo === "Lead sem cadastro").cliente, "Fulano de Fora"); assert.strictEqual(a.find(x => x.titulo === "Lead sem cadastro").consultor, "Consultor 3");
  const r = rodar("agenda", { agrupar: [{ campo: "consultor" }], metricas: [{ campo: "*", agg: "contagem" }, { derivada: "comparecimento" }, { derivada: "virou_venda" }] });
  const erik = r.linhas.find(l => l["grupo:consultor:"] === "Consultor 1");
  assert.strictEqual(erik["contagem:*"], 2); assert.strictEqual(erik["derivada:comparecimento"], 50); assert.strictEqual(erik["derivada:virou_venda"], 50);
  assert.strictEqual(r.linhas.find(l => l["grupo:consultor:"] === "Consultor 3")["derivada:comparecimento"], null, "nenhuma reunião aconteceu ou faltou ainda");
});
t("dados ainda não carregados não quebram nada", () => {
  const vazio = RD.lerSistema(); ["deals", "leads", "enrollments", "saleSplits"].forEach(k => { vazio[k] = []; });
  RD.recarregar(vazio);
  RD.ORDEM.forEach(id => { assert.ok(Array.isArray(RD.linhas(id))); rodar(id, { agrupar: [], metricas: [{ campo: "*", agg: "contagem" }] }); });
  RD.recarregar(envBase());
});

console.log(`\n${ok} testes passaram` + (process.exitCode ? " (com falhas)" : ""));
