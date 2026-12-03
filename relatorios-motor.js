/* ============================================================
   RELATÓRIOS · MOTOR — filtra, agrupa e calcula. Não conhece tela nem banco: recebe linhas (objetos simples)
   e a definição do assunto (campos) e devolve o resultado. Por isso dá para testar sozinho (node).
   • Linha  = objeto { idDoCampo: valor }. Datas = "AAAA-MM-DD" (texto). Vazio = null / "" / undefined.
   • Campo  = { id, label, tipo, grupo }. Tipos: texto, lista, numero, moeda, percent, data, bool.
   • Filtro = { campo, op, v, v2 } (todos os filtros valem ao mesmo tempo, "E"). Operadores em OPERADORES.
   • Config = { base, periodo:{campo,preset,de,ate}, filtros:[], colunas:[], agrupar:[{campo,gran}], metricas:[], ordenar:{col,dir} }
   • Com agrupar/metricas o resultado é um RESUMO (uma linha por grupo + total); sem eles, uma LISTA das linhas escolhidas.
   • Métrica = { campo, agg } (soma, media, contagem, …) ou { derivada:"id" } (fórmula do assunto, ex.: CAC = gasto ÷ vendas,
     sempre recalculada a partir das somas do grupo, nunca "média de médias").
   Usado por relatorios.js (tela) e relatorios-dados.js (assuntos).
   ============================================================ */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.RelMotor = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /* ---------- texto e números ---------- */
  const norm = s => String(s == null ? "" : s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
  const pad2 = n => String(n).padStart(2, "0");
  const ehVazio = x => x === null || x === undefined || x === "" || (typeof x === "number" && isNaN(x));
  const num = x => { const n = Number(x); return isFinite(n) ? n : 0; };
  const arred2 = n => Math.round((Number(n) || 0) * 100) / 100;

  /* ---------- datas (sempre "AAAA-MM-DD" no horário local) ---------- */
  function diaLocal(v) {
    if (v === null || v === undefined || v === "") return null;
    if (typeof v === "string") {
      if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
      const t = new Date(v);
      return isNaN(t) ? null : `${t.getFullYear()}-${pad2(t.getMonth() + 1)}-${pad2(t.getDate())}`;
    }
    const d = v instanceof Date ? v : new Date(v);
    return isNaN(d) ? null : `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }
  const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const dmy = iso => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");
  /* dias entre dois "AAAA-MM-DD" (b − a), em dias inteiros */
  function diasEntre(a, b) {
    if (!a || !b) return null;
    const ta = Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10));
    const tb = Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10));
    return Math.round((tb - ta) / 86400000);
  }
  const ultimoDiaDoMes = (ano, mes0) => new Date(ano, mes0 + 1, 0).getDate();
  const isoDe = (ano, mes0, dia) => `${ano}-${pad2(mes0 + 1)}-${pad2(dia)}`;

  /* ---------- períodos prontos ---------- */
  const PERIODOS = [
    { id: "tudo", rotulo: "Todo o período" },
    { id: "hoje", rotulo: "Hoje" },
    { id: "7d", rotulo: "Últimos 7 dias" },
    { id: "30d", rotulo: "Últimos 30 dias" },
    { id: "este_mes", rotulo: "Este mês" },
    { id: "mes_passado", rotulo: "Mês passado" },
    { id: "3m", rotulo: "Últimos 3 meses" },
    { id: "este_tri", rotulo: "Este trimestre" },
    { id: "tri_passado", rotulo: "Trimestre passado" },
    { id: "este_ano", rotulo: "Este ano" },
    { id: "ano_passado", rotulo: "Ano passado" },
    { id: "custom", rotulo: "Datas à escolha" },
  ];
  /* devolve { de, ate } ("AAAA-MM-DD" ou null = sem limite) */
  function resolverPeriodo(p, hoje) {
    const h = hoje instanceof Date ? hoje : new Date();
    const y = h.getFullYear(), m = h.getMonth(), d = h.getDate();
    if (!p || !p.preset || p.preset === "tudo") return { de: null, ate: null };
    switch (p.preset) {
      case "hoje": return { de: isoDe(y, m, d), ate: isoDe(y, m, d) };
      case "7d": { const a = new Date(y, m, d - 6); return { de: diaLocal(a), ate: isoDe(y, m, d) }; }
      case "30d": { const a = new Date(y, m, d - 29); return { de: diaLocal(a), ate: isoDe(y, m, d) }; }
      case "este_mes": return { de: isoDe(y, m, 1), ate: isoDe(y, m, ultimoDiaDoMes(y, m)) };
      case "mes_passado": { const a = new Date(y, m - 1, 1); return { de: isoDe(a.getFullYear(), a.getMonth(), 1), ate: isoDe(a.getFullYear(), a.getMonth(), ultimoDiaDoMes(a.getFullYear(), a.getMonth())) }; }
      case "3m": { const a = new Date(y, m - 2, 1); return { de: isoDe(a.getFullYear(), a.getMonth(), 1), ate: isoDe(y, m, ultimoDiaDoMes(y, m)) }; }
      case "este_tri": { const q = Math.floor(m / 3) * 3; return { de: isoDe(y, q, 1), ate: isoDe(y, q + 2, ultimoDiaDoMes(y, q + 2)) }; }
      case "tri_passado": { const q = Math.floor(m / 3) * 3 - 3; const a = new Date(y, q, 1); const e = new Date(y, q + 2, 1);
        return { de: isoDe(a.getFullYear(), a.getMonth(), 1), ate: isoDe(e.getFullYear(), e.getMonth(), ultimoDiaDoMes(e.getFullYear(), e.getMonth())) }; }
      case "este_ano": return { de: isoDe(y, 0, 1), ate: isoDe(y, 11, 31) };
      case "ano_passado": return { de: isoDe(y - 1, 0, 1), ate: isoDe(y - 1, 11, 31) };
      case "custom": return { de: p.de || null, ate: p.ate || null };
      default: return { de: null, ate: null };
    }
  }

  /* ---------- operadores de filtro, por tipo de campo ---------- */
  /* n: quantos valores o operador pede (0, 1, 2 ou "lista") */
  const OP = (id, rotulo, n) => ({ id, rotulo, n });
  const OPS_NUM = [OP("igual", "é igual a", 1), OP("diferente", "é diferente de", 1), OP("maior", "é maior que", 1), OP("maior_igual", "é maior ou igual a", 1),
    OP("menor", "é menor que", 1), OP("menor_igual", "é menor ou igual a", 1), OP("entre", "está entre", 2), OP("vazio", "está vazio", 0), OP("preenchido", "está preenchido", 0)];
  const OPERADORES = {
    texto: [OP("contem", "contém", 1), OP("nao_contem", "não contém", 1), OP("igual", "é igual a", 1), OP("diferente", "é diferente de", 1),
      OP("comeca", "começa com", 1), OP("vazio", "está vazio", 0), OP("preenchido", "está preenchido", 0)],
    lista: [OP("em", "é", "lista"), OP("nao_em", "não é", "lista"), OP("vazio", "está vazio", 0), OP("preenchido", "está preenchido", 0)],
    numero: OPS_NUM, moeda: OPS_NUM, percent: OPS_NUM,
    data: [OP("entre", "está entre", 2), OP("a_partir", "a partir de", 1), OP("ate", "até", 1), OP("igual", "é em", 1), OP("vazio", "está vazio", 0), OP("preenchido", "está preenchido", 0)],
    bool: [OP("sim", "é Sim", 0), OP("nao", "é Não", 0)],
  };
  const operadoresDe = tipo => OPERADORES[tipo] || OPERADORES.texto;
  const opPadrao = tipo => operadoresDe(tipo)[0].id;
  const defOp = (tipo, id) => operadoresDe(tipo).find(o => o.id === id) || null;

  /* o filtro já tem o que precisa para valer? (filtro incompleto é ignorado e a tela avisa) */
  function filtroCompleto(f, tipo) {
    const o = defOp(tipo, f.op);
    if (!o) return false;
    if (o.n === 0) return true;
    if (o.n === "lista") return Array.isArray(f.v) && f.v.length > 0;
    if (o.n === 1) return !ehVazio(f.v);
    if (o.n === 2) return !ehVazio(f.v) || !ehVazio(f.v2);       /* "entre" com um lado só vira "a partir de"/"até" */
    return false;
  }

  function testarFiltro(row, f, tipo) {
    const x = row[f.campo];
    const vazio = ehVazio(x);
    if (f.op === "vazio") return vazio;
    if (f.op === "preenchido") return !vazio;
    switch (tipo) {
      case "bool": return f.op === "sim" ? x === true : x !== true;          /* sem valor conta como "Não" */
      case "lista": {
        const alvo = vazio ? "(vazio)" : String(x);
        return f.op === "nao_em" ? !f.v.includes(alvo) : f.v.includes(alvo);
      }
      case "texto": {
        const a = norm(x), b = norm(f.v);
        switch (f.op) {
          case "contem": return a.includes(b);
          case "nao_contem": return !a.includes(b);
          case "igual": return a === b;
          case "diferente": return a !== b;
          case "comeca": return a.startsWith(b);
        }
        return true;
      }
      case "data": {
        if (vazio) return false;
        const d = String(x);
        switch (f.op) {
          case "entre": return (ehVazio(f.v) || d >= f.v) && (ehVazio(f.v2) || d <= f.v2);
          case "a_partir": return d >= f.v;
          case "ate": return d <= f.v;
          case "igual": return d === f.v;
        }
        return true;
      }
      default: {   /* numero, moeda, percent */
        if (vazio) return f.op === "diferente";
        const n = Number(x), a = Number(f.v), b = Number(f.v2);
        switch (f.op) {
          case "igual": return Math.abs(n - a) < 0.005;
          case "diferente": return Math.abs(n - a) >= 0.005;
          case "maior": return n > a;
          case "maior_igual": return n >= a - 0.0001;
          case "menor": return n < a;
          case "menor_igual": return n <= a + 0.0001;
          case "entre": return (ehVazio(f.v) || n >= a - 0.0001) && (ehVazio(f.v2) || n <= b + 0.0001);
        }
        return true;
      }
    }
  }

  /* aplica período + filtros. Devolve { linhas, avisos } */
  function filtrar(rows, ds, cfg, hoje) {
    const avisos = [];
    const porId = ds.campoPorId;
    const lista = [];
    const per = cfg.periodo || null;
    if (per && per.campo && porId[per.campo]) {
      const { de, ate } = resolverPeriodo(per, hoje);
      if (de || ate) lista.push({ f: { campo: per.campo, op: "entre", v: de, v2: ate }, tipo: "data" });
    }
    (cfg.filtros || []).forEach((f, i) => {
      const def = porId[f.campo];
      if (!def) { avisos.push(`Filtro ${i + 1}: o campo "${f.campo}" não existe neste assunto e foi ignorado.`); return; }
      if (!filtroCompleto(f, def.tipo)) { avisos.push(`Filtro "${def.label}" sem valor: ainda não está valendo.`); return; }
      lista.push({ f, tipo: def.tipo });
    });
    const out = lista.length ? rows.filter(r => lista.every(({ f, tipo }) => testarFiltro(r, f, tipo))) : rows.slice();
    return { linhas: out, avisos };
  }

  /* ---------- agrupar e calcular ---------- */
  const AGREGACOES = [
    { id: "contagem", rotulo: "Quantidade de linhas", tipos: "*" },
    { id: "soma", rotulo: "Soma", tipos: ["numero", "moeda", "percent"] },
    { id: "media", rotulo: "Média", tipos: ["numero", "moeda", "percent"] },
    { id: "min", rotulo: "Menor valor", tipos: ["numero", "moeda", "percent", "data"] },
    { id: "max", rotulo: "Maior valor", tipos: ["numero", "moeda", "percent", "data"] },
    { id: "distintos", rotulo: "Quantidade de valores diferentes", tipos: ["texto", "lista", "data"] },
    { id: "verdadeiros", rotulo: "Quantos são Sim", tipos: ["bool"] },
    { id: "pct_verdadeiros", rotulo: "% que são Sim", tipos: ["bool"] },
  ];
  const agregacoesDe = tipo => AGREGACOES.filter(a => a.id !== "contagem" && (a.tipos === "*" || a.tipos.includes(tipo)));

  /* ajudante de contas sobre as linhas de um grupo (também usado pelas fórmulas "derivadas" do assunto) */
  function ajudante(rows) {
    return {
      n: rows.length,
      conta: () => rows.length,
      soma: c => arred2(rows.reduce((s, r) => s + num(r[c]), 0)),
      comValor: c => rows.filter(r => !ehVazio(r[c])).length,
      verdadeiros: c => rows.filter(r => r[c] === true).length,
      igual: (c, v) => rows.filter(r => r[c] === v).length,
      distintos: c => new Set(rows.map(r => r[c]).filter(v => !ehVazio(v))).size,
    };
  }
  function calcularMetrica(m, rows, ds) {
    if (m.derivada) {
      const d = (ds.derivadas || {})[m.derivada];
      if (!d) return null;
      const v = d.calc(ajudante(rows));
      return v === null || v === undefined || !isFinite(v) ? null : v;
    }
    const campo = m.campo, def = ds.campoPorId[campo];
    switch (m.agg) {
      case "contagem": return rows.length;
      case "soma": return arred2(rows.reduce((s, r) => s + num(r[campo]), 0));
      case "media": { const v = rows.filter(r => !ehVazio(r[campo])); return v.length ? arred2(v.reduce((s, r) => s + num(r[campo]), 0) / v.length) : null; }
      case "min": case "max": {
        const v = rows.map(r => r[campo]).filter(x => !ehVazio(x));
        if (!v.length) return null;
        if (def && def.tipo === "data") return v.reduce((a, b) => (m.agg === "min" ? (b < a ? b : a) : (b > a ? b : a)));
        const ns = v.map(Number);
        return m.agg === "min" ? Math.min(...ns) : Math.max(...ns);
      }
      case "distintos": return new Set(rows.map(r => r[campo]).filter(x => !ehVazio(x))).size;
      case "verdadeiros": return rows.filter(r => r[campo] === true).length;
      case "pct_verdadeiros": return rows.length ? Math.round(rows.filter(r => r[campo] === true).length / rows.length * 1000) / 10 : null;
    }
    return null;
  }
  /* id estável da coluna de uma métrica + rótulo e tipo para exibir */
  function descreverMetrica(m, ds) {
    if (m.derivada) {
      const d = (ds.derivadas || {})[m.derivada] || { rotulo: m.derivada, tipo: "numero" };
      return { id: `derivada:${m.derivada}`, label: m.rotulo || d.rotulo, tipo: d.tipo };
    }
    const def = ds.campoPorId[m.campo] || { label: m.campo, tipo: "numero" };
    const ag = AGREGACOES.find(a => a.id === m.agg) || { rotulo: m.agg };
    let tipo = def.tipo;
    let label;
    switch (m.agg) {
      case "contagem": tipo = "numero"; label = "Quantidade"; break;
      case "distintos": case "verdadeiros": tipo = "numero"; label = `${ag.rotulo.replace("Quantidade de valores diferentes", "Valores diferentes")}: ${def.label}`; break;
      case "pct_verdadeiros": tipo = "percent"; label = `% Sim: ${def.label}`; break;
      case "soma": label = `Soma: ${def.label}`; break;
      case "media": label = `Média: ${def.label}`; break;
      case "min": label = `Menor: ${def.label}`; break;
      case "max": label = `Maior: ${def.label}`; break;
      default: label = def.label;
    }
    if (m.agg === "verdadeiros") label = `Quantos Sim: ${def.label}`;
    return { id: `${m.agg}:${m.campo}`, label: m.rotulo || label, tipo };
  }

  /* chave de grupo de uma linha: { key (para ordenar/agrupar), label (para mostrar) } */
  const GRANULARIDADES = [{ id: "dia", rotulo: "por dia" }, { id: "mes", rotulo: "por mês" }, { id: "trimestre", rotulo: "por trimestre" }, { id: "ano", rotulo: "por ano" }];
  function chaveGrupo(row, g, def) {
    const x = row[g.campo];
    if (ehVazio(x)) return { key: "￿(vazio)", label: "(vazio)" };
    if (def.tipo === "data") {
      const d = String(x);
      switch (g.gran || "mes") {
        case "dia": return { key: d, label: dmy(d) };
        case "ano": return { key: d.slice(0, 4), label: d.slice(0, 4) };
        case "trimestre": { const q = Math.floor((+d.slice(5, 7) - 1) / 3) + 1; return { key: `${d.slice(0, 4)}-T${q}`, label: `T${q}/${d.slice(0, 4)}` }; }
        default: return { key: d.slice(0, 7), label: `${MESES[+d.slice(5, 7) - 1]}/${d.slice(0, 4)}` };
      }
    }
    if (def.tipo === "bool") return { key: x === true ? "1" : "0", label: x === true ? "Sim" : "Não" };
    return { key: norm(x) + "\u0000" + String(x), label: String(x) };
  }

  const comparar = (a, b) => (a === b ? 0 : a === null || a === undefined ? 1 : b === null || b === undefined ? -1 : (typeof a === "number" && typeof b === "number") ? a - b : String(a).localeCompare(String(b), "pt-BR", { numeric: true }));

  /* ---------- execução completa ---------- */
  /* ds = definição do assunto (com campoPorId e, opcionalmente, derivadas); rows = linhas do assunto */
  function executar(ds, rows, cfg, hoje) {
    const { linhas, avisos } = filtrar(rows, ds, cfg, hoje);
    const grupos = (cfg.agrupar || []).filter(g => ds.campoPorId[g.campo]);
    const metricas = (cfg.metricas || []).filter(m => m.derivada ? !!(ds.derivadas || {})[m.derivada] : (m.agg === "contagem" || !!ds.campoPorId[m.campo]));
    const resumo = grupos.length > 0 || metricas.length > 0;
    const res = { modo: resumo ? "resumo" : "lista", colunas: [], linhas: [], total: null, avisos, nFiltradas: linhas.length, nTotal: rows.length };

    if (!resumo) {
      const ids = (cfg.colunas && cfg.colunas.length ? cfg.colunas : ds.colunasPadrao || []).filter(id => ds.campoPorId[id]);
      res.colunas = ids.map(id => ({ id, label: ds.campoPorId[id].label, tipo: ds.campoPorId[id].tipo, grupo: ds.campoPorId[id].grupo }));
      res.linhas = linhas.map(r => { const o = { _id: r._id, _lead: r._lead || null }; ids.forEach(id => { o[id] = ehVazio(r[id]) ? null : r[id]; }); return o; });
      /* total: soma das colunas de valor */
      const tot = {};
      res.colunas.forEach(c => { if (c.tipo === "moeda" || c.tipo === "numero") tot[c.id] = arred2(res.linhas.reduce((s, r) => s + num(r[c.id]), 0)); });
      res.total = tot;
      ordenar(res, cfg.ordenar);
      return res;
    }

    const ms = metricas.length ? metricas : [{ campo: "*", agg: "contagem" }];
    const colsG = grupos.map(g => { const def = ds.campoPorId[g.campo];
      return { id: `grupo:${g.campo}:${g.gran || ""}`, label: def.tipo === "data" ? `${def.label} (${(GRANULARIDADES.find(x => x.id === (g.gran || "mes")) || {}).rotulo || "por mês"})` : def.label, tipo: "texto", eGrupo: true }; });
    const colsM = ms.map(m => ({ ...descreverMetrica(m, ds), eMetrica: true }));
    res.colunas = colsG.concat(colsM);

    const mapa = new Map();
    linhas.forEach(r => {
      const ks = grupos.map(g => chaveGrupo(r, g, ds.campoPorId[g.campo]));
      const k = ks.map(x => x.key).join("\u0001");
      let gr = mapa.get(k);
      if (!gr) { gr = { ks, rows: [] }; mapa.set(k, gr); }
      gr.rows.push(r);
    });
    const out = [];
    mapa.forEach(gr => {
      const o = {};
      colsG.forEach((c, i) => { o[c.id] = gr.ks[i].label; });
      o._sort = gr.ks.map(x => x.key);
      ms.forEach((m, i) => { o[colsM[i].id] = calcularMetrica(m, gr.rows, ds); });
      out.push(o);
    });
    /* ordem padrão: grupos de data do mais antigo ao mais novo; senão, pela primeira métrica do maior ao menor */
    const primeiroEhData = grupos.length && ds.campoPorId[grupos[0].campo].tipo === "data";
    if (grupos.length) {
      if (primeiroEhData) out.sort((a, b) => { for (let i = 0; i < a._sort.length; i++) { const c = comparar(a._sort[i], b._sort[i]); if (c) return c; } return 0; });
      else out.sort((a, b) => comparar(b[colsM[0].id], a[colsM[0].id]) || comparar(a._sort[0], b._sort[0]));
    }
    res.linhas = out;
    const tot = {};
    ms.forEach((m, i) => { tot[colsM[i].id] = calcularMetrica(m, linhas, ds); });
    res.total = tot;
    ordenar(res, cfg.ordenar);
    return res;
  }

  function ordenar(res, ord) {
    if (!ord || !ord.col || !res.colunas.some(c => c.id === ord.col)) return;
    const dir = ord.dir === "desc" ? -1 : 1;
    res.linhas = res.linhas.slice().sort((a, b) => {
      const x = a[ord.col], y = b[ord.col];
      const vx = ehVazio(x), vy = ehVazio(y);
      if (vx || vy) return vx === vy ? 0 : vx ? 1 : -1;          /* vazios sempre no fim, qualquer que seja a direção */
      return comparar(x, y) * dir;
    });
  }

  /* ---------- formatação ---------- */
  const fmtEuro = n => Number(n).toLocaleString("pt-BR", { style: "currency", currency: "EUR" });
  function formatar(v, tipo) {
    if (ehVazio(v)) return "—";
    switch (tipo) {
      case "moeda": return fmtEuro(v);
      case "numero": return Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
      case "percent": return `${Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
      case "data": return /^\d{4}-\d{2}-\d{2}$/.test(v) ? dmy(v) : String(v);
      case "bool": return v === true ? "Sim" : "Não";
      default: return String(v);
    }
  }

  /* ---------- exportação ---------- */
  function celulaCSV(v, tipo) {
    if (ehVazio(v)) return "";
    let s;
    if (tipo === "moeda" || tipo === "numero" || tipo === "percent") s = Number(v).toFixed(2).replace(".", ",");
    else if (tipo === "data") s = /^\d{4}-\d{2}-\d{2}$/.test(v) ? dmy(v) : String(v);
    else if (tipo === "bool") s = v === true ? "Sim" : "Não";
    else s = String(v);
    return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }
  /* CSV para o Excel brasileiro: separador ";", vírgula decimal, UTF-8 com BOM */
  function paraCSV(res) {
    const linhas = [res.colunas.map(c => celulaCSV(c.label, "texto")).join(";")];
    res.linhas.forEach(r => linhas.push(res.colunas.map(c => celulaCSV(r[c.id], c.tipo)).join(";")));
    if (res.total) {
      linhas.push(res.colunas.map((c, i) => (i === 0 && !(c.id in res.total) ? "TOTAL" : (c.id in res.total ? celulaCSV(res.total[c.id], c.tipo) : ""))).join(";"));
    }
    return "﻿" + linhas.join("\r\n");
  }
  /* matriz para planilha (.xlsx): números continuam números, datas viram dd/mm/aaaa */
  function paraMatriz(res) {
    const cel = (v, tipo) => (ehVazio(v) ? "" : (tipo === "moeda" || tipo === "numero" || tipo === "percent") ? Number(v) : tipo === "data" ? formatar(v, "data") : tipo === "bool" ? (v === true ? "Sim" : "Não") : String(v));
    const m = [res.colunas.map(c => c.label)];
    res.linhas.forEach(r => m.push(res.colunas.map(c => cel(r[c.id], c.tipo))));
    if (res.total) m.push(res.colunas.map((c, i) => (i === 0 && !(c.id in res.total) ? "TOTAL" : (c.id in res.total ? cel(res.total[c.id], c.tipo) : ""))));
    return m;
  }

  /* ---------- definição de assunto: cria campoPorId e valida ---------- */
  function montarAssunto(def) {
    const ds = { ...def };
    ds.campoPorId = {};
    (ds.campos || []).forEach(c => { ds.campoPorId[c.id] = c; });
    return ds;
  }
  /* opções (valores existentes) de um campo do tipo lista, em ordem alfabética; "(vazio)" por último se houver linhas sem valor */
  function opcoesDoCampo(rows, campo) {
    const set = new Map();
    let temVazio = false;
    rows.forEach(r => { const x = r[campo]; if (ehVazio(x)) temVazio = true; else set.set(String(x), (set.get(String(x)) || 0) + 1); });
    const lista = Array.from(set.keys()).sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }));
    if (temVazio) lista.push("(vazio)");
    return lista;
  }

  return {
    norm, diaLocal, dmy, diasEntre, MESES, PERIODOS, resolverPeriodo,
    OPERADORES, operadoresDe, opPadrao, defOp, filtroCompleto, testarFiltro, filtrar,
    AGREGACOES, agregacoesDe, GRANULARIDADES, ajudante, calcularMetrica, descreverMetrica, chaveGrupo,
    executar, formatar, paraCSV, paraMatriz, montarAssunto, opcoesDoCampo, arred2, ehVazio,
  };
});
