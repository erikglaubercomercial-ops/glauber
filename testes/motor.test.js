/* Testes do gerador de relatórios (opcionais — não fazem parte do site; ficam fora da publicação, ver .vercelignore).
   Rodar:  node testes/motor.test.js
   Os dados são INVENTADOS; nenhum dado de cliente deve entrar neste arquivo (o repositório é público). */
"use strict";
const assert = require("assert");
const R = require("../relatorios-motor.js");

let ok = 0;
const t = (nome, fn) => { try { fn(); ok++; console.log("  ok  " + nome); } catch (e) { console.error("FALHOU: " + nome + "\n   " + e.message); process.exitCode = 1; } };

/* ---------- datas e períodos ---------- */
t("diaLocal: número, Date, texto", () => {
  assert.strictEqual(R.diaLocal(new Date(2026, 11, 3, 23, 59)), "2026-12-03");
  assert.strictEqual(R.diaLocal("2026-11-30"), "2026-11-30");
  assert.strictEqual(R.diaLocal(new Date(2026, 0, 1).getTime()), "2026-01-01");
  assert.strictEqual(R.diaLocal(null), null);
  assert.strictEqual(R.diaLocal(""), null);
  assert.strictEqual(R.diaLocal("lixo"), null);
});
t("diasEntre", () => { assert.strictEqual(R.diasEntre("2026-11-01", "2026-11-30"), 29); assert.strictEqual(R.diasEntre("2026-12-31", "2027-01-01"), 1); assert.strictEqual(R.diasEntre(null, "2026-01-01"), null); });
const H = new Date(2026, 11, 3);   /* 03/12/2026 */
const per = (preset, h = H, extra = {}) => R.resolverPeriodo({ preset, ...extra }, h);
t("períodos prontos (dez/2026)", () => {
  assert.deepStrictEqual(per("tudo"), { de: null, ate: null });
  assert.deepStrictEqual(per("hoje"), { de: "2026-12-03", ate: "2026-12-03" });
  assert.deepStrictEqual(per("7d"), { de: "2026-11-27", ate: "2026-12-03" });
  assert.deepStrictEqual(per("30d"), { de: "2026-11-04", ate: "2026-12-03" });
  assert.deepStrictEqual(per("este_mes"), { de: "2026-12-01", ate: "2026-12-31" });
  assert.deepStrictEqual(per("mes_passado"), { de: "2026-11-01", ate: "2026-11-30" });
  assert.deepStrictEqual(per("3m"), { de: "2026-10-01", ate: "2026-12-31" });
  assert.deepStrictEqual(per("este_tri"), { de: "2026-10-01", ate: "2026-12-31" });
  assert.deepStrictEqual(per("tri_passado"), { de: "2026-07-01", ate: "2026-09-30" });
  assert.deepStrictEqual(per("este_ano"), { de: "2026-01-01", ate: "2026-12-31" });
  assert.deepStrictEqual(per("ano_passado"), { de: "2025-01-01", ate: "2025-12-31" });
  assert.deepStrictEqual(per("custom", H, { de: "2026-01-01", ate: "2026-03-31" }), { de: "2026-01-01", ate: "2026-03-31" });
});
t("períodos na virada do ano (15/01/2026)", () => {
  const h = new Date(2026, 0, 15);
  assert.deepStrictEqual(per("mes_passado", h), { de: "2025-12-01", ate: "2025-12-31" });
  assert.deepStrictEqual(per("3m", h), { de: "2025-11-01", ate: "2026-01-31" });
  assert.deepStrictEqual(per("tri_passado", h), { de: "2025-10-01", ate: "2025-12-31" });
  assert.deepStrictEqual(per("este_tri", h), { de: "2026-01-01", ate: "2026-03-31" });
  assert.deepStrictEqual(per("30d", h), { de: "2025-12-17", ate: "2026-01-15" });
});
t("fevereiro bissexto", () => { assert.deepStrictEqual(per("este_mes", new Date(2028, 1, 10)), { de: "2028-02-01", ate: "2028-02-29" }); });

/* ---------- assunto de teste ---------- */
const campos = [
  { id: "cliente", label: "Cliente", tipo: "texto", grupo: "Cliente" },
  { id: "consultor", label: "Consultor", tipo: "lista", grupo: "Cliente" },
  { id: "escola", label: "Escola", tipo: "lista", grupo: "Venda" },
  { id: "valor", label: "Valor", tipo: "moeda", grupo: "Venda" },
  { id: "qtd", label: "Quantidade", tipo: "numero", grupo: "Venda" },
  { id: "pct", label: "Percentual", tipo: "percent", grupo: "Venda" },
  { id: "pago", label: "Pago?", tipo: "bool", grupo: "Venda" },
  { id: "data", label: "Data", tipo: "data", grupo: "Datas" },
  { id: "gasto", label: "Gasto", tipo: "moeda", grupo: "Marketing" },
  { id: "vendas", label: "Vendas", tipo: "numero", grupo: "Marketing" },
];
const ds = R.montarAssunto({
  id: "teste", campos, colunasPadrao: ["cliente", "valor"],
  derivadas: { cac: { rotulo: "CAC", tipo: "moeda", calc: g => (g.soma("vendas") > 0 ? g.soma("gasto") / g.soma("vendas") : null) } },
});
const L = (cliente, consultor, escola, valor, qtd, pct, pago, data, gasto, vendas) => ({ _id: cliente, cliente, consultor, escola, valor, qtd, pct, pago, data, gasto, vendas });
const rows = [
  L("Ana", "Consultor 1", "NED Dublin", 1000, 2, 10, true, "2026-01-10", 100, 1),
  L("Bruno", "Consultor 1", "NED Limerick", 2000, 1, 20, false, "2026-02-15", 200, 0),
  L("Carla", "Consultor 2", "NED Dublin", 3000, 3, 30, true, "2026-03-31", 300, 2),
  L("Davi", "Consultor 2", null, 500, null, null, false, "2026-04-01", 0, 0),
  L("Érica", "", "Future Learning", null, 4, 40, true, null, 50, 1),
];
const run = (cfg, h = H) => R.executar(ds, rows, cfg, h);
const nomes = res => res.linhas.map(l => l.cliente);

t("lista sem filtros usa colunas padrão e total", () => {
  const r = run({});
  assert.strictEqual(r.modo, "lista");
  assert.deepStrictEqual(r.colunas.map(c => c.id), ["cliente", "valor"]);
  assert.strictEqual(r.linhas.length, 5);
  assert.strictEqual(r.total.valor, 6500);
  assert.strictEqual(r.nFiltradas, 5);
});
t("filtro lista: é / não é / (vazio)", () => {
  assert.deepStrictEqual(nomes(run({ filtros: [{ campo: "consultor", op: "em", v: ["Consultor 1"] }] })), ["Ana", "Bruno"]);
  assert.deepStrictEqual(nomes(run({ filtros: [{ campo: "consultor", op: "nao_em", v: ["Consultor 1"] }] })), ["Carla", "Davi", "Érica"]);
  assert.deepStrictEqual(nomes(run({ filtros: [{ campo: "escola", op: "em", v: ["(vazio)"] }] })), ["Davi"]);
  assert.deepStrictEqual(nomes(run({ filtros: [{ campo: "consultor", op: "em", v: ["(vazio)", "Consultor 2"] }] })), ["Carla", "Davi", "Érica"]);
  assert.deepStrictEqual(nomes(run({ filtros: [{ campo: "escola", op: "nao_em", v: ["NED Dublin"] }] })), ["Bruno", "Davi", "Érica"]);
});
t("filtro texto sem acento e sem caixa", () => {
  assert.deepStrictEqual(nomes(run({ filtros: [{ campo: "cliente", op: "contem", v: "ERICA" }] })), ["Érica"]);
  assert.deepStrictEqual(nomes(run({ filtros: [{ campo: "cliente", op: "comeca", v: "ca" }] })), ["Carla"]);
  assert.deepStrictEqual(nomes(run({ filtros: [{ campo: "cliente", op: "igual", v: "davi" }] })), ["Davi"]);
});
t("filtro texto: 'não contém a' (Bruno tem 'a'? não) ", () => {
  /* Bruno não tem 'a'; Davi tem 'a'; Érica tem 'a'; Ana tem; Carla tem */
  assert.deepStrictEqual(nomes(run({ filtros: [{ campo: "cliente", op: "nao_contem", v: "a" }] })), ["Bruno"]);
});
t("filtro numérico: comparações, entre, vazio", () => {
  assert.deepStrictEqual(nomes(run({ filtros: [{ campo: "valor", op: "maior", v: 1000 }] })), ["Bruno", "Carla"]);
  assert.deepStrictEqual(nomes(run({ filtros: [{ campo: "valor", op: "maior_igual", v: 1000 }] })), ["Ana", "Bruno", "Carla"]);
  assert.deepStrictEqual(nomes(run({ filtros: [{ campo: "valor", op: "menor", v: 1000 }] })), ["Davi"]);
  assert.deepStrictEqual(nomes(run({ filtros: [{ campo: "valor", op: "entre", v: 1000, v2: 2000 }] })), ["Ana", "Bruno"]);
  assert.deepStrictEqual(nomes(run({ filtros: [{ campo: "valor", op: "entre", v: 2000, v2: "" }] })), ["Bruno", "Carla"]);
  assert.deepStrictEqual(nomes(run({ filtros: [{ campo: "valor", op: "vazio" }] })), ["Érica"]);
  assert.deepStrictEqual(nomes(run({ filtros: [{ campo: "valor", op: "preenchido" }] })), ["Ana", "Bruno", "Carla", "Davi"]);
  assert.deepStrictEqual(nomes(run({ filtros: [{ campo: "valor", op: "diferente", v: 1000 }] })), ["Bruno", "Carla", "Davi", "Érica"]);
  assert.deepStrictEqual(nomes(run({ filtros: [{ campo: "valor", op: "igual", v: 0 }] })), []);
  assert.deepStrictEqual(nomes(run({ filtros: [{ campo: "pct", op: "menor_igual", v: 20 }] })), ["Ana", "Bruno"]);
});
t("filtro Sim/Não (sem valor conta como Não)", () => {
  assert.deepStrictEqual(nomes(run({ filtros: [{ campo: "pago", op: "sim" }] })), ["Ana", "Carla", "Érica"]);
  assert.deepStrictEqual(nomes(run({ filtros: [{ campo: "pago", op: "nao" }] })), ["Bruno", "Davi"]);
});
t("filtro de data: entre, a partir, até, igual, vazio", () => {
  assert.deepStrictEqual(nomes(run({ filtros: [{ campo: "data", op: "entre", v: "2026-01-01", v2: "2026-03-31" }] })), ["Ana", "Bruno", "Carla"]);
  assert.deepStrictEqual(nomes(run({ filtros: [{ campo: "data", op: "a_partir", v: "2026-03-31" }] })), ["Carla", "Davi"]);
  assert.deepStrictEqual(nomes(run({ filtros: [{ campo: "data", op: "ate", v: "2026-02-15" }] })), ["Ana", "Bruno"]);
  assert.deepStrictEqual(nomes(run({ filtros: [{ campo: "data", op: "igual", v: "2026-04-01" }] })), ["Davi"]);
  assert.deepStrictEqual(nomes(run({ filtros: [{ campo: "data", op: "vazio" }] })), ["Érica"]);
});
t("período pronto usa o campo escolhido; sem data fica de fora", () => {
  const r = run({ periodo: { campo: "data", preset: "custom", de: "2026-01-01", ate: "2026-03-31" } });
  assert.deepStrictEqual(nomes(r), ["Ana", "Bruno", "Carla"]);
  assert.deepStrictEqual(nomes(run({ periodo: { campo: "data", preset: "tudo" } })).length, 5);
  assert.deepStrictEqual(nomes(run({ periodo: { campo: "data", preset: "este_ano" } }, new Date(2026, 5, 1))), ["Ana", "Bruno", "Carla", "Davi"]);
});
t("vários filtros valem ao mesmo tempo (E)", () => {
  const r = run({ filtros: [{ campo: "consultor", op: "em", v: ["Consultor 1", "Consultor 2"] }, { campo: "escola", op: "em", v: ["NED Dublin"] }, { campo: "pago", op: "sim" }, { campo: "valor", op: "maior", v: 1500 }] });
  assert.deepStrictEqual(nomes(r), ["Carla"]);
});
t("filtros incompletos ou de campo inexistente são ignorados com aviso", () => {
  const r = run({ filtros: [{ campo: "consultor", op: "em", v: [] }, { campo: "nao_existe", op: "em", v: ["x"] }, { campo: "valor", op: "maior", v: "" }] });
  assert.strictEqual(r.linhas.length, 5);
  assert.strictEqual(r.avisos.length, 3);
});
t("filtros ilimitados (50 filtros iguais)", () => {
  const f = Array.from({ length: 50 }, () => ({ campo: "valor", op: "maior", v: 100 }));
  assert.strictEqual(run({ filtros: f }).linhas.length, 4);
});

/* ---------- agrupar e calcular ---------- */
const col = (res, id) => res.linhas.map(l => l[id]);
t("resumo por consultor: soma, média, contagem, ordem pela 1ª métrica", () => {
  const r = run({ agrupar: [{ campo: "consultor" }], metricas: [{ campo: "valor", agg: "soma" }, { campo: "valor", agg: "media" }, { campo: "*", agg: "contagem" }] });
  assert.strictEqual(r.modo, "resumo");
  assert.deepStrictEqual(col(r, "grupo:consultor:"), ["Consultor 2", "Consultor 1", "(vazio)"]);
  assert.deepStrictEqual(col(r, "soma:valor"), [3500, 3000, null].map(v => v === null ? 0 : v));
  assert.deepStrictEqual(col(r, "media:valor"), [1750, 1500, null]);
  assert.deepStrictEqual(col(r, "contagem:*"), [2, 2, 1]);
  assert.strictEqual(r.total["soma:valor"], 6500);
  assert.strictEqual(r.total["media:valor"], 1625);
  assert.strictEqual(r.total["contagem:*"], 5);
});
t("resumo sem grupo = linha de total; grupo sem métrica = contagem", () => {
  const r = run({ metricas: [{ campo: "valor", agg: "soma" }] });
  assert.strictEqual(r.linhas.length, 1);
  assert.strictEqual(r.linhas[0]["soma:valor"], 6500);
  const r2 = run({ agrupar: [{ campo: "escola" }] });
  assert.deepStrictEqual(r2.colunas.map(c => c.id), ["grupo:escola:", "contagem:*"]);
  assert.strictEqual(r2.linhas.find(l => l["grupo:escola:"] === "NED Dublin")["contagem:*"], 2);
});
t("agrupar por mês e por trimestre (data ascendente)", () => {
  const r = run({ agrupar: [{ campo: "data", gran: "mes" }], metricas: [{ campo: "valor", agg: "soma" }] });
  assert.deepStrictEqual(col(r, "grupo:data:mes"), ["jan/2026", "fev/2026", "mar/2026", "abr/2026", "(vazio)"]);
  const q = run({ agrupar: [{ campo: "data", gran: "trimestre" }], metricas: [{ campo: "valor", agg: "soma" }] });
  assert.deepStrictEqual(col(q, "grupo:data:trimestre"), ["T1/2026", "T2/2026", "(vazio)"]);
  assert.deepStrictEqual(col(q, "soma:valor"), [6000, 500, 0]);
  const a = run({ agrupar: [{ campo: "data", gran: "ano" }], metricas: [{ campo: "*", agg: "contagem" }] });
  assert.deepStrictEqual(col(a, "contagem:*"), [4, 1]);
});
t("dois níveis de agrupamento", () => {
  const r = run({ agrupar: [{ campo: "consultor" }, { campo: "escola" }], metricas: [{ campo: "valor", agg: "soma" }] });
  assert.strictEqual(r.linhas.length, 5);
  const row = r.linhas.find(l => l["grupo:consultor:"] === "Consultor 2" && l["grupo:escola:"] === "NED Dublin");
  assert.strictEqual(row["soma:valor"], 3000);
});
t("agrupar por Sim/Não e % de Sim", () => {
  const r = run({ agrupar: [{ campo: "pago" }], metricas: [{ campo: "*", agg: "contagem" }] });
  assert.deepStrictEqual(col(r, "grupo:pago:").sort(), ["Não", "Sim"]);
  const p = run({ metricas: [{ campo: "pago", agg: "pct_verdadeiros" }, { campo: "pago", agg: "verdadeiros" }] });
  assert.strictEqual(p.linhas[0]["pct_verdadeiros:pago"], 60);
  assert.strictEqual(p.linhas[0]["verdadeiros:pago"], 3);
});
t("menor/maior (número e data) e valores diferentes", () => {
  const r = run({ metricas: [{ campo: "valor", agg: "min" }, { campo: "valor", agg: "max" }, { campo: "data", agg: "min" }, { campo: "data", agg: "max" }, { campo: "consultor", agg: "distintos" }] });
  const l = r.linhas[0];
  assert.strictEqual(l["min:valor"], 500); assert.strictEqual(l["max:valor"], 3000);
  assert.strictEqual(l["min:data"], "2026-01-10"); assert.strictEqual(l["max:data"], "2026-04-01");
  assert.strictEqual(l["distintos:consultor"], 2);
});
t("métrica derivada recalcula a partir das somas (não é média de médias)", () => {
  const r = run({ agrupar: [{ campo: "consultor" }], metricas: [{ derivada: "cac" }] });
  const caio = r.linhas.find(l => l["grupo:consultor:"] === "Consultor 2");
  assert.strictEqual(caio["derivada:cac"], 150);            /* (300+0) / (2+0) */
  const erik = r.linhas.find(l => l["grupo:consultor:"] === "Consultor 1");
  assert.strictEqual(erik["derivada:cac"], 300);            /* (100+200) / (1+0) */
  const vazio = r.linhas.find(l => l["grupo:consultor:"] === "(vazio)");
  assert.strictEqual(vazio["derivada:cac"], 50);
  assert.strictEqual(r.total["derivada:cac"], 162.5);       /* (100+200+300+0+50) / (1+0+2+0+1) = 650 / 4 */
});
t("derivada sem denominador devolve vazio (não Infinity)", () => {
  const r = run({ filtros: [{ campo: "cliente", op: "igual", v: "Davi" }], metricas: [{ derivada: "cac" }] });
  assert.strictEqual(r.linhas[0]["derivada:cac"], null);
});
t("ordenar por coluna escolhida; vazios sempre no fim", () => {
  const a = run({ ordenar: { col: "valor", dir: "asc" } });
  assert.deepStrictEqual(nomes(a), ["Davi", "Ana", "Bruno", "Carla", "Érica"]);
  const d = run({ ordenar: { col: "valor", dir: "desc" } });
  assert.deepStrictEqual(nomes(d), ["Carla", "Bruno", "Ana", "Davi", "Érica"]);
  const s = run({ colunas: ["cliente", "escola"], ordenar: { col: "escola", dir: "asc" } });
  assert.deepStrictEqual(nomes(s), ["Érica", "Ana", "Carla", "Bruno", "Davi"]);
});
t("colunas escolhidas e ordem respeitadas", () => {
  const r = run({ colunas: ["valor", "cliente", "inexistente"] });
  assert.deepStrictEqual(r.colunas.map(c => c.id), ["valor", "cliente"]);
});
t("total da lista soma só moeda e número", () => {
  const r = run({ colunas: ["cliente", "valor", "qtd", "pct", "pago"] });
  assert.deepStrictEqual(Object.keys(r.total).sort(), ["qtd", "valor"]);
  assert.strictEqual(r.total.qtd, 10);
});

/* ---------- formatação e exportação ---------- */
t("formatar", () => {
  assert.strictEqual(R.formatar(null, "moeda"), "—");
  assert.strictEqual(R.formatar(true, "bool"), "Sim");
  assert.strictEqual(R.formatar(false, "bool"), "Não");
  assert.strictEqual(R.formatar("2026-11-30", "data"), "30/11/2026");
  assert.strictEqual(R.formatar(12.5, "percent"), "12,5%");
  assert.ok(/1\.234,50/.test(R.formatar(1234.5, "moeda")) && /€/.test(R.formatar(1234.5, "moeda")));
});
t("CSV: BOM, ponto e vírgula, decimal com vírgula, aspas, total", () => {
  const r = run({ colunas: ["cliente", "valor", "data", "pago"], filtros: [{ campo: "cliente", op: "em", v: ["x"] }].slice(0, 0) });
  const csv = R.paraCSV(r);
  assert.ok(csv.startsWith("﻿"));
  const linhas = csv.slice(1).split("\r\n");
  assert.strictEqual(linhas[0], "Cliente;Valor;Data;Pago?");
  assert.strictEqual(linhas[1], "Ana;1000,00;10/01/2026;Sim");
  assert.strictEqual(linhas[5], "Érica;;;Sim");
  assert.strictEqual(linhas[6], "TOTAL;6500,00;;");
  const r2 = R.executar(ds, [L('Com "aspas"; e ponto', "x", "y", 1, 1, 1, false, null, 0, 0)], {}, H);
  assert.ok(R.paraCSV(r2).includes('"Com ""aspas""; e ponto"'));
});
t("matriz para planilha mantém números", () => {
  const m = R.paraMatriz(run({ colunas: ["cliente", "valor"] }));
  assert.strictEqual(m[1][1], 1000);
  assert.strictEqual(typeof m[1][1], "number");
  assert.strictEqual(m[m.length - 1][0], "TOTAL");
});
t("opcoesDoCampo: ordem alfabética, (vazio) por último", () => {
  assert.deepStrictEqual(R.opcoesDoCampo(rows, "consultor"), ["Consultor 1", "Consultor 2", "(vazio)"]);
  assert.deepStrictEqual(R.opcoesDoCampo(rows, "escola"), ["Future Learning", "NED Dublin", "NED Limerick", "(vazio)"]);
});
t("operadores por tipo existem e opPadrao é válido", () => {
  ["texto", "lista", "numero", "moeda", "percent", "data", "bool"].forEach(tp => { assert.ok(R.operadoresDe(tp).length > 0); assert.ok(R.defOp(tp, R.opPadrao(tp))); });
});

console.log(`\n${ok} testes passaram` + (process.exitCode ? " (com falhas)" : ""));
