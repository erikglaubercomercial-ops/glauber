/* Testes do App dos Consultores — funções puras (opcionais — não fazem parte do site; ficam fora da publicação, ver .vercelignore).
   Rodar:  node testes/consultores-core.test.js
   Os dados são INVENTADOS; nenhum dado de cliente deve entrar neste arquivo (o repositório é público). */
"use strict";
process.env.TZ = "America/Sao_Paulo";   /* datas e horas dependem do fuso: fixa um para o teste valer em qualquer máquina */
const assert = require("assert");
const path = require("path");
const C = require(path.join(__dirname, "..", "consultores", "core.js"));

let ok = 0;
function t(nome, fn) {
  try { fn(); ok++; console.log("OK     " + nome); }
  catch (e) { process.exitCode = 1; console.log("FALHOU " + nome + "\n       " + (e && e.message || e)); }
}
const at = (y, m, d, h = 12, mi = 0) => new Date(y, m - 1, d, h, mi, 0, 0).getTime();
const iso = ms => new Date(ms).toISOString();

/* ---------------- permissões ---------------- */
t("consultor: só o próprio, sem fila, sem editar respostas da equipe", () => {
  const c = C.capsFor({ role: "Consultor", secondaryRole: null });
  assert.deepStrictEqual([c.allowed, c.viewAll, c.assign, c.editTeamQuick], [true, false, false, false]);
});
t("gerente e ADM: veem tudo, distribuem a fila e editam as respostas da equipe", () => {
  ["Gerente", "ADM"].forEach(role => {
    const c = C.capsFor({ role });
    assert.deepStrictEqual([c.allowed, c.viewAll, c.assign, c.editTeamQuick], [true, true, true, true], role);
  });
});
t("sócio (segunda função) vê tudo mas não distribui: a função do banco só aceita ADM e Gerente", () => {
  const c = C.capsFor({ role: "Consultor", secondaryRole: "Sócio" });
  assert.deepStrictEqual([c.allowed, c.viewAll, c.assign, c.editTeamQuick, c.isSocio], [true, true, false, false, true]);
  const g = C.capsFor({ role: "Gerente", secondary_role: "Sócio" });
  assert.strictEqual(g.assign, true);
});
t("outras funções (MKT, Financeiro, Influencer, Suporte) e sessão vazia não entram no app", () => {
  ["MKT", "Financeiro", "Influencer", "Suporte", "", undefined].forEach(role => {
    const c = C.capsFor({ role, secondaryRole: "Sócio" });
    assert.deepStrictEqual([c.allowed, c.viewAll, c.assign, c.editTeamQuick], [false, false, false, false], String(role));
  });
  assert.strictEqual(C.capsFor(null).allowed, false);
});

/* ---------------- nome e {nome} ---------------- */
t("primeiro nome: acento, caixa, título e lixo do WhatsApp", () => {
  assert.strictEqual(C.firstName("Mariana Costa"), "Mariana");
  assert.strictEqual(C.firstName("  MARIANA costa "), "Mariana");
  assert.strictEqual(C.firstName("joão"), "João");
  assert.strictEqual(C.firstName("Dra. Helena Souza"), "Helena");
  assert.strictEqual(C.firstName("🌸 Bia 🌸"), "Bia");
  assert.strictEqual(C.firstName("McDonald Silva"), "McDonald");
  assert.strictEqual(C.firstName("Ana-Clara"), "Ana-Clara");
  ["", null, undefined, "5511999990000", "+55 11 99999-0000", "A", "👍", "João2"].forEach(v => assert.strictEqual(C.firstName(v), "", String(v)));
});
t("{nome} vira o primeiro nome, em qualquer quantidade e caixa", () => {
  assert.strictEqual(C.fillName("Oi, {nome}! Tudo bem, {NOME}?", "Mariana Costa"), "Oi, Mariana! Tudo bem, Mariana?");
  assert.strictEqual(C.fillName("Sem variável.", "Mariana"), "Sem variável.");
});
t("sem nome confiável, {nome} some junto com a pontuação que o acompanhava", () => {
  const f = C.fillName;
  assert.strictEqual(f("Oi, {nome}! Tudo bem?", ""), "Oi! Tudo bem?");
  assert.strictEqual(f("Olá {nome}, tudo bem?", "5511999990000"), "Olá, tudo bem?");
  assert.strictEqual(f("{nome}, posso ajudar?", null), "Posso ajudar?");
  assert.strictEqual(f("Bom dia {nome}!", "A"), "Bom dia!");
  assert.strictEqual(f("Posso ajudar, {nome}?", ""), "Posso ajudar?");
  assert.strictEqual(f("Oi {nome}", ""), "Oi");
  assert.strictEqual(f("Linha um\n{nome}, linha dois", ""), "Linha um\nLinha dois");
  assert.strictEqual(f("{nome}", ""), "");
});
t("texto da resposta rápida entra na caixa sem apagar o que já foi escrito", () => {
  assert.strictEqual(C.insertAtCaret("", "Oi!"), "Oi!");
  assert.strictEqual(C.insertAtCaret("   ", "Oi!"), "Oi!");
  assert.strictEqual(C.insertAtCaret("Já escrevi isto", "Oi!"), "Já escrevi isto\nOi!");
  assert.strictEqual(C.insertAtCaret("Antes \nDepois", "X", 7, 7), "Antes \nXDepois");
});

/* ---------------- telefone ---------------- */
t("link do WhatsApp só com dígitos válidos (nunca texto do cliente na URL)", () => {
  assert.strictEqual(C.waLink("5511900000001"), "https://wa.me/5511900000001");
  assert.strictEqual(C.waLink("+55 (11) 90000-0001", "Oi, Maria! 100% & mais"), "https://wa.me/5511900000001?text=Oi%2C%20Maria!%20100%25%20%26%20mais");
  ["", "123", "abc", null, "1234567890123456"].forEach(v => assert.strictEqual(C.waLink(v), "", String(v)));
  assert.strictEqual(C.telLink("5511900000001"), "tel:+5511900000001");
  assert.strictEqual(C.telLink("12"), "");
});
t("primeira mensagem do WhatsApp: {nome} vira o primeiro nome do lead, sem deixar sobra quando não há nome", () => {
  const tpl = "Olá {nome}, tudo bem? Aqui é da Peregrinos.";
  assert.strictEqual(C.firstMessage({ name: "Nereu chaves" }, tpl), "Olá Nereu, tudo bem? Aqui é da Peregrinos.");
  assert.strictEqual(C.firstMessage({ name: "  gabriela  RODRIGUES " }, tpl), "Olá Gabriela, tudo bem? Aqui é da Peregrinos.");
  assert.strictEqual(C.firstMessage({ name: "Érica" }, tpl), "Olá Érica, tudo bem? Aqui é da Peregrinos.");
  assert.strictEqual(C.firstMessage({ name: "\u26A0\uFE0F" }, tpl), "Olá, tudo bem? Aqui é da Peregrinos.", "nome só com símbolo: some sem deixar espaço antes da vírgula");
  assert.strictEqual(C.firstMessage(null, tpl), "Olá, tudo bem? Aqui é da Peregrinos.");
  assert.strictEqual(C.firstMessage({ name: "Ana" }, ""), "", "texto vazio = abre o WhatsApp sem mensagem");
  assert.ok(C.firstMessage({ name: "Ana" }, null).startsWith("Olá Ana, tudo bem?"), "sem configuração, vale o texto padrão");
  assert.strictEqual(C.waLink("5511900000001", C.firstMessage({ name: "Ana" }, "Oi {nome}!")), "https://wa.me/5511900000001?text=Oi%20Ana!");
  assert.strictEqual(C.waLink("5511900000001", C.firstMessage({ name: "Ana" }, "")), "https://wa.me/5511900000001");
  assert.strictEqual(C.firstMessage({ name: "Ana" }, "Oi {nome}, sou {consultor}!", "Anderson Enande"), "Oi Ana, sou Anderson!", "{consultor} = primeiro nome de quem envia");
  assert.strictEqual(C.firstMessage({ name: "Ana" }, "Oi {nome}, sou {consultor}!", "  isabella PEPELESTINGI "), "Oi Ana, sou Isabella!");
  assert.strictEqual(C.firstMessage({ name: "Ana" }, "Oi {nome}, sou {consultor} da Peregrinos.", null), "Oi Ana, sou da Peregrinos.", "sem nome do consultor: some sem sobra");
  assert.ok(C.firstMessage({ name: "Ana" }, null, "Caio").includes("Meu nome é Caio, da Peregrinos"), "texto padrão usa o consultor");
});
t("janela de 24 h: aberta até 24 h depois da última mensagem do cliente, fechada depois", () => {
  const agora = Date.parse("2026-12-11T15:00:00Z");
  const h = (horas) => new Date(agora - horas * 3600000).toISOString();
  assert.strictEqual(C.janelaAberta(h(0), agora), true);
  assert.strictEqual(C.janelaAberta(h(23.99), agora), true);
  assert.strictEqual(C.janelaAberta(h(24), agora), false, "exatamente 24 h já está fechada");
  assert.strictEqual(C.janelaAberta(h(72), agora), false);
  assert.strictEqual(C.janelaAberta(new Date(agora + 60000).toISOString(), agora), true, "relógio adiantado não fecha a janela");
  [null, undefined, "", "não é data"].forEach(v => assert.strictEqual(C.janelaAberta(v, agora), false, String(v)));
});
t("mensagens de envio: cada código do servidor vira um texto para o consultor; código desconhecido cai no genérico", () => {
  assert.match(C.erroEnvio("nao_configurado"), /ainda não está ligado/);
  assert.match(C.erroEnvio("fora_da_janela"), /24 h/);
  assert.match(C.erroEnvio("sem_acesso"), /não está com você/);
  assert.match(C.erroEnvio("rede"), /Sem conexão/);
  assert.match(C.erroEnvio("envio_recusado"), /Meta não aceitou/);
  assert.strictEqual(C.erroEnvio("nao_existe"), C.erroEnvio("erro_interno"));
  assert.strictEqual(C.erroEnvio("constructor"), C.erroEnvio("erro_interno"), "nunca devolve propriedade herdada");
  assert.ok(!/131047|token|Mensagem recusada/i.test(C.erroEnvio("envio_recusado")), "nenhum detalhe técnico chega ao consultor");
});
t("dígitos do lead: DDI do país + DDD + número, como o botão do CRM", () => {
  assert.strictEqual(C.leadDigits({ country_code: "BR", phone_ddd: "11", phone_number: "900000001" }), "5511900000001");
  assert.strictEqual(C.leadDigits({ country_code: "IE", phone_ddd: "87", phone_number: "1234567" }), "353871234567");
  assert.strictEqual(C.leadDigits({ phone_ddd: "21", phone_number: "98888-7777" }), "552198888" + "7777");
  assert.strictEqual(C.leadDigits({ country_code: "BR", phone_ddd: "", phone_number: "900000001" }), "");
  assert.strictEqual(C.leadDigits(null), "");
});
t("telefone formatado para exibir", () => {
  assert.strictEqual(C.fmtPhone("5511900000001"), "+55 (11) 90000-0001");
  assert.strictEqual(C.fmtPhone("551130000001"), "+55 (11) 3000-0001");
  assert.strictEqual(C.fmtPhone("353871234567"), "+353871234567");
  assert.strictEqual(C.fmtPhone(""), "");
});

/* ---------------- avatar ---------------- */
t("iniciais e cor do avatar", () => {
  assert.strictEqual(C.initials("Mariana Costa"), "MC");
  assert.strictEqual(C.initials("bia"), "B");
  assert.strictEqual(C.initials("🌸 Ana Lima"), "AL");
  assert.strictEqual(C.initials(""), "#");
  assert.strictEqual(C.colorFor("Mariana"), C.colorFor("Mariana"));
  assert.ok(/^#[0-9a-f]{6}$/.test(C.colorFor("Qualquer")));
});

/* ---------------- datas ---------------- */
t("hora na lista: hoje mostra o horário, ontem 'Ontem', semana o dia, antes disso a data", () => {
  const now = at(2026, 12, 11, 15, 30);
  assert.strictEqual(C.fmtListTime(iso(at(2026, 12, 11, 9, 5)), now), "09:05");
  assert.strictEqual(C.fmtListTime(iso(at(2026, 12, 10, 23, 59)), now), "Ontem");
  assert.strictEqual(C.fmtListTime(iso(at(2026, 12, 8, 10)), now), "ter.");
  assert.strictEqual(C.fmtListTime(iso(at(2026, 11, 20, 10)), now), "20/11");
  assert.strictEqual(C.fmtListTime("lixo", now), "");
});
t("separador de dia na conversa", () => {
  const now = at(2026, 12, 11, 15);
  assert.strictEqual(C.fmtDayLabel(iso(at(2026, 12, 11, 1)), now), "Hoje");
  assert.strictEqual(C.fmtDayLabel(iso(at(2026, 12, 10, 22)), now), "Ontem");
  assert.strictEqual(C.fmtDayLabel(iso(at(2026, 12, 8, 10)), now), "ter., 08/12");
  assert.strictEqual(C.fmtDayLabel(iso(at(2026, 1, 3, 10)), now), "03/01/2026");
});
t("duração de espera", () => {
  assert.deepStrictEqual([0, 5, 59, 60, 65, 120, 1440, 2900].map(C.fmtDuration), ["menos de 1 min", "5 min", "59 min", "1 h", "1 h 05", "2 h", "1 dia", "2 dias"]);
  assert.strictEqual(C.fmtDuration(null), "");
});
t("mensagens agrupadas por dia, com o separador antes da primeira do dia", () => {
  const now = at(2026, 12, 11, 15);
  const msgs = [{ id: 1, created_at: iso(at(2026, 12, 10, 10)) }, { id: 2, created_at: iso(at(2026, 12, 10, 11)) }, { id: 3, created_at: iso(at(2026, 12, 11, 9)) }];
  const g = C.groupByDay(msgs, now);
  assert.deepStrictEqual(g.map(x => x.type === "day" ? "D:" + x.label : "M:" + x.msg.id), ["D:Ontem", "M:1", "M:2", "D:Hoje", "M:3"]);
});

/* ---------------- conversas ---------------- */
const base = { id: "c", phone: "5511900000001", contact_name: "Cliente Teste", lead_id: null, consultor_id: null, unread: false, preview: "oi" };
t("aguardando: a última mensagem foi do cliente", () => {
  const in1 = iso(at(2026, 12, 11, 10)), out1 = iso(at(2026, 12, 11, 10, 5));
  assert.strictEqual(C.isWaiting({ ...base, last_inbound_at: in1, last_message_at: in1 }), true);
  assert.strictEqual(C.isWaiting({ ...base, last_inbound_at: in1, last_message_at: out1 }), false, "já respondemos");
  assert.strictEqual(C.isWaiting({ ...base, last_inbound_at: null, last_message_at: out1 }), false, "o cliente nunca falou");
  assert.strictEqual(C.isWaiting({ ...base, last_inbound_at: in1, last_message_at: iso(Date.parse(in1) + 900) }), true, "tolera diferença de milissegundos entre as duas datas");
  assert.strictEqual(C.isWaiting(null), false);
});
t("tempo e nível de espera seguem as metas do CRM (20 min e 1 h)", () => {
  const now = at(2026, 12, 11, 12);
  const mk = min => ({ ...base, last_inbound_at: iso(now - min * 60000), last_message_at: iso(now - min * 60000) });
  assert.strictEqual(C.waitingMinutes(mk(12), now), 12);
  assert.strictEqual(C.waitingMinutes({ ...mk(12), last_message_at: iso(now) }, now), null);
  assert.deepStrictEqual([3, 20, 21, 60, 61, 300].map(m => C.waitLevel(C.waitingMinutes(mk(m), now))), ["wait", "wait", "warn", "warn", "late", "late"]);
  assert.strictEqual(C.waitLevel(null), "");
});
t("fila = sem consultor e sem lead; conversa de lead com dono não é fila", () => {
  assert.strictEqual(C.isQueueConv(base), true);
  assert.strictEqual(C.isQueueConv({ ...base, consultor_id: "u1" }), false);
  assert.strictEqual(C.isQueueConv({ ...base, lead_id: "l1" }), false);
  assert.strictEqual(C.convOwnerId({ ...base, lead_id: "l1" }, { consultor_id: "u2" }), "u2");
  assert.strictEqual(C.convOwnerId({ ...base, consultor_id: "u1", lead_id: "l1" }, { consultor_id: "u2" }), "u1");
});
t("título da conversa: lead, nome do WhatsApp ou telefone formatado", () => {
  assert.strictEqual(C.convTitle(base, { name: "Mariana Costa" }), "Mariana Costa");
  assert.strictEqual(C.convTitle(base, null), "Cliente Teste");
  assert.strictEqual(C.convTitle({ ...base, contact_name: "5511900000001" }, null), "+55 (11) 90000-0001");
  assert.strictEqual(C.convTitle({ ...base, contact_name: "", phone: "" }, null), "Contato sem nome");
});
t("filtros da lista: a fila nunca aparece; minhas, não lidas, aguardando e busca sem acento", () => {
  const now = at(2026, 12, 11, 12), w = iso(now - 600000);
  const convs = [
    { ...base, id: "fila", contact_name: "Pessoa da Fila", preview: "quero saber" },
    { ...base, id: "a", consultor_id: "me", contact_name: "José Álvares", unread: true, last_inbound_at: w, last_message_at: w, preview: "tem vaga?" },
    { ...base, id: "b", consultor_id: "outro", contact_name: "Bia", last_inbound_at: w, last_message_at: iso(now) },
    { ...base, id: "c", lead_id: "L1", contact_name: "", phone: "5511911112222", preview: "obrigada" }
  ];
  const leads = { L1: { id: "L1", name: "Carla Dias", consultor_id: "me" } };
  const ids = o => C.filterConvs(convs, { leadsById: leads, meId: "me", ...o }).map(c => c.id);
  assert.deepStrictEqual(ids({}), ["a", "b", "c"], "fila fora");
  assert.deepStrictEqual(ids({ filter: "minhas" }), ["a", "c"], "dono vem do lead quando a conversa não tem consultor");
  assert.deepStrictEqual(ids({ filter: "naolidas" }), ["a"]);
  assert.deepStrictEqual(ids({ filter: "aguardando" }), ["a"]);
  assert.deepStrictEqual(ids({ q: "jose alvares" }), ["a"]);
  assert.deepStrictEqual(ids({ q: "carla" }), ["c"]);
  assert.deepStrictEqual(ids({ q: "91111" }), ["c"]);
  assert.deepStrictEqual(ids({ q: "tem vaga" }), ["a"]);
  assert.deepStrictEqual(ids({ q: "zzz" }), []);
});
t("marcas de entrega: só mensagens enviadas por nós têm", () => {
  assert.strictEqual(C.tickFor({ direction: "in", status: "read" }).mark, "");
  assert.strictEqual(C.tickFor({ direction: "note", status: "note" }).mark, "");
  assert.strictEqual(C.tickFor({ direction: "out", status: "sent" }).mark, "✓");
  assert.strictEqual(C.tickFor({ direction: "out", status: "delivered" }).mark, "✓✓");
  const r = C.tickFor({ direction: "out", status: "read" });
  assert.deepStrictEqual([r.mark, r.read], ["✓✓", true]);
  assert.strictEqual(C.tickFor({ direction: "out", status: "failed" }).failed, true);
});

/* ---------------- respostas rápidas ---------------- */
t("rótulo do botão: título, ou o começo do texto", () => {
  assert.strictEqual(C.quickLabel({ title: "Boas-vindas", body: "Oi!" }), "Boas-vindas");
  assert.strictEqual(C.quickLabel({ title: "  ", body: "Oi, {nome}! Posso te mandar a proposta com os valores fechados?" }, "Mariana Costa"), "Oi, Mariana! Posso te mandar a…");
  assert.strictEqual(C.quickLabel({ title: "", body: "Oi, {nome}! Tudo bem?" }, ""), "Oi! Tudo bem?", "sem nome, o rótulo não mostra {nome}");
});
t("validar resposta rápida: obrigatório, limites do banco, título automático e grupo padrão", () => {
  assert.strictEqual(C.validateQuick({ body: "   " }).ok, false);
  assert.strictEqual(C.validateQuick({ body: "x".repeat(2001) }).ok, false);
  assert.strictEqual(C.validateQuick({ body: "ok", title: "t".repeat(81) }).ok, false);
  assert.strictEqual(C.validateQuick({ body: "ok", category: "g".repeat(61) }).ok, false);
  const v = C.validateQuick({ body: "  Oi, {nome}! Posso te mandar a proposta com os valores?  " });
  assert.deepStrictEqual([v.ok, v.title, v.category, v.body], [true, "Posso te mandar a proposta", "Geral", "Oi, {nome}! Posso te mandar a proposta com os valores?"]);
  const w = C.validateQuick({ body: "texto", title: " Meu título ", category: " Meio de Funil " });
  assert.deepStrictEqual([w.title, w.category], ["Meu título", "Meio de Funil"]);
  assert.ok(C.validateQuick({ body: "x".repeat(2000) }).ok);
});
t("quem edita qual resposta: equipe só ADM/Gerente; pessoal só o dono", () => {
  const me = { id: "u1" }, cons = C.capsFor({ role: "Consultor" }), ger = C.capsFor({ role: "Gerente" });
  assert.strictEqual(C.canEditQuick({ owner_id: null }, me, cons), false);
  assert.strictEqual(C.canEditQuick({ owner_id: null }, me, ger), true);
  assert.strictEqual(C.canEditQuick({ owner_id: "u1" }, me, cons), true);
  assert.strictEqual(C.canEditQuick({ owner_id: "u2" }, me, ger), false, "nem o gerente mexe na resposta pessoal de outro");
  assert.strictEqual(C.canEditQuick({ owner_id: "u1" }, me, C.capsFor({ role: "MKT" })), false);
});
t("grupos das respostas: ordem do CRM primeiro, depois os outros em ordem alfabética", () => {
  const g = C.groupQuick([{ category: "Zeta" }, { category: "Em Fechamento" }, { category: "Alfa" }, { category: "Topo de Funil" }, { category: "" }]);
  assert.deepStrictEqual(g.map(x => x.category), ["Topo de Funil", "Em Fechamento", "Alfa", "Geral", "Zeta"]);
});
t("dentro de cada grupo, as respostas ficam em ordem alfabética pelo rótulo (igual ao CRM do computador), sem depender do banco", () => {
  const g = C.groupQuick([
    { category: "Topo de Funil", title: "Posso te mandar uma proposta", body: "x" },
    { category: "Topo de Funil", title: "", body: "Álvaro, tudo bem? Vamos conversar" },
    { category: "Topo de Funil", title: "boas-vindas", body: "y" },
    { category: "Topo de Funil", title: "Ótimo", body: "z" }
  ]);
  assert.deepStrictEqual(g[0].items.map(q => q.title || q.body.slice(0, 5)), ["Álvar", "boas-vindas", "Ótimo", "Posso te mandar uma proposta"]);
});

/* ---------------- follow-ups ---------------- */
t("follow-ups agrupados: atrasados, hoje, amanhã e próximos, cada grupo por horário", () => {
  const now = at(2026, 12, 11, 12);
  const mk = (id, ms) => ({ id, due_at: iso(ms) });
  const g = C.groupFollowups([
    mk("later", at(2026, 12, 20, 9)), mk("tom", at(2026, 12, 12, 8)), mk("today-late", at(2026, 12, 11, 18)), mk("today-early", at(2026, 12, 11, 13)),
    mk("old", at(2026, 12, 9, 10)), mk("earlier-today", at(2026, 12, 11, 8))
  ], now);
  assert.deepStrictEqual(g.map(x => x.key), ["overdue", "today", "tomorrow", "later"]);
  assert.deepStrictEqual(g.map(x => x.items.map(i => i.id)), [["old", "earlier-today"], ["today-early", "today-late"], ["tom"], ["later"]]);
  assert.deepStrictEqual(C.groupFollowups([], now), []);
});
t("data e hora do follow-up viram um instante; entrada inválida é recusada", () => {
  assert.strictEqual(C.combineDateTime("2026-12-11", "16:00"), iso(at(2026, 12, 11, 16)));
  ["", "2026-13-01", "2026-02-30", "11/12/2026", "2026-12-11 16:00"].forEach(d => assert.strictEqual(C.combineDateTime(d, "10:00"), null, d));
  ["", "25:00", "10:61", "1000"].forEach(h => assert.strictEqual(C.combineDateTime("2026-12-11", h), null, h));
  assert.deepStrictEqual(C.toLocalInputs(iso(at(2026, 12, 11, 9, 5))), { date: "2026-12-11", time: "09:05" });
});
t("atalhos de horário: 'Hoje 16h' some quando já passou das 15h30", () => {
  const manha = C.followupPresets(at(2026, 12, 11, 9, 2)), noite = C.followupPresets(at(2026, 12, 11, 17));
  assert.deepStrictEqual(manha.map(p => p.id), ["plus1h", "today16", "tomorrow9", "plus3d10"]);
  assert.deepStrictEqual(noite.map(p => p.id), ["plus1h", "tomorrow9", "plus3d10"]);
  assert.strictEqual(manha[0].iso, iso(at(2026, 12, 11, 10, 5)), "em 1 hora, arredondado para 5 min");
  assert.strictEqual(manha.find(p => p.id === "tomorrow9").iso, iso(at(2026, 12, 12, 9)));
  assert.strictEqual(manha.find(p => p.id === "plus3d10").iso, iso(at(2026, 12, 14, 10)));
});

/* ---------------- busca de leads ---------------- */
t("filtro de busca do banco: sem caractere que quebre ou injete outro filtro", () => {
  assert.strictEqual(C.leadSearchFilter("a"), "");
  assert.strictEqual(C.leadSearchFilter("   "), "");
  assert.strictEqual(C.leadSearchFilter("Maria"), "name.ilike.%Maria%,email.ilike.%Maria%");
  const f = C.leadSearchFilter("x),consultor_id.neq.0,(y%*\\");
  assert.ok(!/[()*\\]/.test(f.replace(/\.ilike\.%/g, "").replace(/%/g, "")), f);
  assert.strictEqual(f.split(",").length, 2, "continua com só os 2 filtros nossos: " + f);
  assert.ok(C.leadSearchFilter("1190000").includes("phone_number.ilike.%1190000%"));
  assert.ok(C.leadSearchFilter("jo@ex.com").includes("email.ilike.%jo@ex.com%"));
});

t("modelos da Meta: preenche {{1}} e {{2}}, junta espaços e valida os dados", () => {
  const body = "Oi, {{1}}! Aqui é o(a) {{2}}.";
  assert.strictEqual(C.fillTemplate(body, ["Maria", "Ana"]), "Oi, Maria! Aqui é o(a) Ana.");
  assert.strictEqual(C.fillTemplate(body, ["  Maria   Souza ", "Ana"]), "Oi, Maria Souza! Aqui é o(a) Ana.");
  assert.strictEqual(C.fillTemplate("{{1}} e {{1}}", ["X"]), "X e X", "o mesmo campo pode aparecer mais de uma vez");
  assert.strictEqual(C.fillTemplate(null, ["a"]), "");
  const labels = ["Nome do lead", "Seu nome"];
  assert.strictEqual(C.templateParamsOk(["Maria", "Ana"], labels), true);
  assert.strictEqual(C.templateParamsOk(["Maria"], labels), false, "faltou um dado");
  assert.strictEqual(C.templateParamsOk(["Maria", "   "], labels), false, "dado só com espaços");
  assert.strictEqual(C.templateParamsOk(["Maria", "x".repeat(61)], labels), false, "mais de 60 caracteres");
  assert.strictEqual(C.templateParamsOk(["Maria", "x".repeat(60)], labels), true);
  assert.strictEqual(C.templateParamsOk("Maria", labels), false);
  assert.match(C.erroEnvio("modelo_indisponivel"), /aprovado pela Meta/);
  assert.match(C.erroEnvio("modelo_recente"), /24 h/);
  assert.match(C.erroEnvio("parametros_invalidos"), /60 letras/);
  assert.match(C.erroEnvio("sem_conversa"), /modelo/);
});

t("anexos: tipo e tamanho seguem as regras da Meta (e do banco)", () => {
  const MB = 1024 * 1024;
  assert.deepStrictEqual(C.classifyFile("a.png", "image/png", MB), { ok: true, kind: "image", mime: "image/png", convert: false });
  assert.deepStrictEqual(C.classifyFile("Foto.JPG", "", 1000), { ok: true, kind: "image", mime: "image/jpeg", convert: false }, "sem tipo: vale a extensão");
  assert.strictEqual(C.classifyFile("grande.png", "image/png", 6 * MB).convert, true, "imagem acima de 5 MB é reduzida");
  assert.deepStrictEqual(C.classifyFile("a.webp", "image/webp", 1000), { ok: true, kind: "image", mime: "image/jpeg", convert: true });
  assert.strictEqual(C.classifyFile("v.mp4", "video/mp4", 17 * MB).code, "arquivo_grande");
  assert.strictEqual(C.classifyFile("v.mp4", "video/mp4", 16 * MB).ok, true);
  assert.strictEqual(C.classifyFile("p.pdf", "application/pdf", 21 * MB).code, "arquivo_grande");
  assert.strictEqual(C.classifyFile("a.zip", "application/zip", 10).code, "tipo_nao_aceito");
  assert.strictEqual(C.classifyFile("a.heic", "image/heic", 10).code, "tipo_nao_aceito");
  assert.strictEqual(C.classifyFile("sem-tipo", "", 10).code, "tipo_nao_aceito");
  assert.strictEqual(C.classifyFile("n.docx", "", 10).kind, "document");
  assert.strictEqual(C.classifyFile("z.exe", "application/x-msdownload", 10).ok, false);
});
t("anexos: nome seguro, tamanho legível e nome de imagem colada", () => {
  assert.strictEqual(C.safeFileName("Passaporte João ../x.pdf"), "Passaporte-Joao-.-x.pdf");
  assert.strictEqual(C.safeFileName("???"), "arquivo");
  assert.ok(C.safeFileName("a".repeat(200) + ".pdf").length <= 80);
  assert.strictEqual(C.fmtSize(512), "512 B");
  assert.strictEqual(C.fmtSize(2048), "2 KB");
  assert.strictEqual(C.fmtSize(1.5 * 1024 * 1024), "1,5 MB");
  assert.strictEqual(C.pastedName("imagem", "image/png", new Date(2026, 11, 12, 9, 5, 7)), "imagem-2026-12-12-090507.png");
});
t("anexos: legenda e tipo de exibição da mensagem", () => {
  assert.strictEqual(C.mediaCaption({ direction: "in", media_path: "x", media_name: "p.pdf", body: "[documento] p.pdf segue o passaporte" }), "segue o passaporte");
  assert.strictEqual(C.mediaCaption({ direction: "in", media_path: "x", body: "[imagem] minha foto" }), "minha foto");
  assert.strictEqual(C.mediaCaption({ direction: "in", media_path: "x", body: "[imagem]" }), "");
  assert.strictEqual(C.mediaCaption({ direction: "out", media_path: "x", body: "olha só" }), "olha só");
  assert.strictEqual(C.mediaCaption({ direction: "in", body: "[imagem] sem arquivo baixado" }), "[imagem] sem arquivo baixado", "sem arquivo, mostra o texto como veio");
  assert.strictEqual(C.mediaKindOf({ msg_type: "sticker" }), "image");
  assert.strictEqual(C.mediaKindOf({ msg_type: "audio" }), "audio");
  assert.strictEqual(C.mediaKindOf({ msg_type: "weird", media_mime: "video/mp4" }), "video");
});
t("Enter envia; Shift+Enter, Alt+Enter e composição de acento não", () => {
  assert.strictEqual(C.isSendKey({ key: "Enter" }), true);
  assert.strictEqual(C.isSendKey({ key: "Enter", ctrlKey: true }), true);
  assert.strictEqual(C.isSendKey({ key: "Enter", metaKey: true }), true);
  assert.strictEqual(C.isSendKey({ key: "Enter", shiftKey: true }), false);
  assert.strictEqual(C.isSendKey({ key: "Enter", altKey: true }), false);
  assert.strictEqual(C.isSendKey({ key: "Enter", isComposing: true }), false);
  assert.strictEqual(C.isSendKey({ key: "Enter", keyCode: 229 }), false);
  assert.strictEqual(C.isSendKey({ key: "a" }), false);
});
t("anexos: textos de erro novos existem", () => {
  for (const c of ["tipo_nao_aceito", "arquivo_grande", "arquivo_inexistente", "legenda_longa", "upload_falhou"]) assert.ok(!/Não consegui enviar agora/.test(C.erroEnvio(c)), c);
  assert.match(C.erroEnvio("arquivo_grande"), /5 MB/);
});

t("gravação de áudio: escolhe só formato que a Meta aceita (WebM nunca)", () => {
  assert.deepStrictEqual(C.pickRecorderType(m => m === "audio/mp4"), { mime: "audio/mp4", ext: "m4a" });
  assert.strictEqual(C.pickRecorderType(m => m === "audio/webm;codecs=opus"), null, "só WebM: não grava");
  assert.strictEqual(C.pickRecorderType(() => true).ext, "ogg", "se aceita OGG/Opus, esse vem primeiro (vira nota de voz)");
  assert.strictEqual(C.pickRecorderType(() => { throw new Error("x"); }), null);
  assert.strictEqual(C.fmtTimer(0), "0:00"); assert.strictEqual(C.fmtTimer(65000), "1:05"); assert.strictEqual(C.fmtTimer(600000), "10:00");
  assert.strictEqual(C.audioName("m4a", new Date(2026, 11, 12, 9, 5, 7)), "audio-2026-12-12-090507.m4a");
  for (const c of ["microfone_negado", "sem_microfone", "gravacao_nao_suportada", "audio_vazio"]) assert.ok(!/Não consegui enviar agora/.test(C.erroEnvio(c)), c);
});

t("avisos: chave VAPID em base64url vira bytes e o destino do aviso é lido com segurança", () => {
  const b = C.urlB64ToBytes("BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcpD3d9vfBTlW5Uy3pFxbg7k4gBhr9PB9ZN-W1BbHImKPvtmq0S7rlRIk0");
  assert.strictEqual(b.length, 65); assert.strictEqual(b[0], 4);
  const id = "11111111-2222-4333-8444-555555555555";
  assert.deepStrictEqual(C.parseOpen("conv:" + id), { kind: "conv", id });
  assert.deepStrictEqual(C.parseOpen("lead:" + id.toUpperCase()), { kind: "lead", id });
  assert.deepStrictEqual(C.parseOpen("hoje"), { kind: "hoje", id: null });
  for (const ruim of ["", null, "conv:abc", "conv:" + id + "x", "javascript:alert(1)", "../x", "conv:" + id + "&a=1"]) assert.strictEqual(C.parseOpen(ruim), null, String(ruim));
  assert.deepStrictEqual(C.openFromUrl("/consultores/?open=conv:" + id), { kind: "conv", id });
  assert.strictEqual(C.openFromUrl("/consultores/?x=1"), null); assert.strictEqual(C.openFromUrl("::::"), null);
});

t("filtros: excluída nunca aparece; bloqueada só em Bloqueadas; Favoritas usa o mapa de quem está logado", () => {
  const base = { phone: "5511900000000", contact_name: "X", lead_id: "L", consultor_id: "me", unread: false, preview: "", last_inbound_at: null, last_message_at: null };
  const convs = [
    { ...base, id: "ok", contact_name: "Normal" },
    { ...base, id: "fav", contact_name: "Favorita" },
    { ...base, id: "blk", contact_name: "Bloqueada", blocked_at: "2026-12-16T10:00:00Z", unread: true },
    { ...base, id: "del", contact_name: "Excluida", deleted_at: "2026-12-16T10:00:00Z" },
    { ...base, id: "blkfila", contact_name: "Bloqueada da fila", lead_id: null, consultor_id: null, blocked_at: "2026-12-16T10:00:00Z" }
  ];
  const ids = o => C.filterConvs(convs, { leadsById: {}, meId: "me", favs: { fav: true, del: true, blk: true }, ...o }).map(c => c.id);
  assert.deepStrictEqual(ids({}), ["ok", "fav"], "bloqueada e excluída fora de Todas");
  assert.deepStrictEqual(ids({ filter: "naolidas" }), [], "bloqueada não conta como não lida");
  assert.deepStrictEqual(ids({ filter: "favoritas" }), ["fav"], "favorita bloqueada ou excluída não aparece em Favoritas");
  assert.deepStrictEqual(ids({ filter: "bloqueadas" }), ["blk", "blkfila"], "excluída nunca; bloqueada da fila entra para poder desbloquear");
  assert.deepStrictEqual(ids({ filter: "bloqueadas", q: "fila" }), ["blkfila"]);
  assert.strictEqual(C.isBlocked(convs[2]), true); assert.strictEqual(C.isBlocked(convs[0]), false); assert.strictEqual(C.isBlocked(null), false);
  assert.ok(/bloqueado/i.test(C.erroEnvio("contato_bloqueado")) && /bloqueado/i.test(C.erroEnvio("bloqueado")));
});

t("filtros: arquivada só em Arquivadas; fixadas sobem para o topo (menos em Arquivadas e Bloqueadas)", () => {
  const base = { phone: "5511900000000", contact_name: "X", lead_id: "L", consultor_id: "me", unread: false, preview: "", last_inbound_at: null, last_message_at: null };
  const convs = [
    { ...base, id: "a", contact_name: "Ana" }, { ...base, id: "b", contact_name: "Bia" }, { ...base, id: "c", contact_name: "Caio" },
    { ...base, id: "arq", contact_name: "Arquivada" }, { ...base, id: "blk", contact_name: "Bloq", blocked_at: "2026-12-16T10:00:00Z" }
  ];
  const ids = o => C.filterConvs(convs, { leadsById: {}, meId: "me", ...o }).map(c => c.id);
  assert.deepStrictEqual(ids({ arch: { arq: true } }), ["a", "b", "c"], "arquivada fora de Todas");
  assert.deepStrictEqual(ids({ arch: { arq: true }, filter: "arquivadas" }), ["arq"]);
  assert.deepStrictEqual(ids({ arch: { blk: true }, filter: "arquivadas" }), [], "bloqueada não aparece em Arquivadas");
  assert.deepStrictEqual(ids({ pins: { c: true } }), ["c", "a", "b", "arq"], "fixada sobe; o resto mantém a ordem");
  assert.deepStrictEqual(ids({ pins: { c: true, b: true } }), ["b", "c", "a", "arq"], "várias fixadas mantêm a ordem entre si");
  assert.deepStrictEqual(ids({ pins: { c: true }, arch: { c: true }, filter: "arquivadas" }), ["c"]);
  assert.deepStrictEqual(ids({ pins: { c: true }, arch: { c: true } }), ["a", "b", "arq"], "fixada e arquivada: arquivo vence");
});

t("apagar mensagem: só o autor ou o ADM, só mensagem da equipe e nota", () => {
  const out = { direction: "out", sent_by: "eu" }, nota = { direction: "note", sent_by: "eu" }, cliente = { direction: "in", sent_by: null };
  assert.strictEqual(C.canDeleteMsg(out, "eu", "Consultor"), true);
  assert.strictEqual(C.canDeleteMsg(nota, "eu", "Consultor"), true);
  assert.strictEqual(C.canDeleteMsg({ direction: "out", sent_by: "outro" }, "eu", "Consultor"), false, "de outra pessoa");
  assert.strictEqual(C.canDeleteMsg({ direction: "out", sent_by: "outro" }, "eu", "Gerente"), false, "gerente não é autor");
  assert.strictEqual(C.canDeleteMsg({ direction: "out", sent_by: "outro" }, "eu", "ADM"), true, "ADM apaga de qualquer um");
  assert.strictEqual(C.canDeleteMsg(cliente, "eu", "ADM"), false, "o que o cliente escreveu não se apaga");
  assert.strictEqual(C.canDeleteMsg({ ...out, deleted_at: "2026-12-17T10:00:00Z" }, "eu", "ADM"), false, "já apagada");
  assert.strictEqual(C.canDeleteMsg(null, "eu", "ADM"), false);
  assert.strictEqual(C.isDeletedMsg({ deleted_at: "2026-12-17T10:00:00Z" }), true);
  assert.strictEqual(C.isDeletedMsg({ deleted_at: null }), false);
  assert.ok(/Meta|cliente/.test(C.erroEnvio("mensagem_do_cliente")) && /ADM/.test(C.erroEnvio("sem_permissao")));
});

console.log(`\n${ok} testes passaram` + (process.exitCode ? " (com falhas)" : ""));
