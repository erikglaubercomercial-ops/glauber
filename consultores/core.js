/* ============================================================
   APP DOS CONSULTORES — funções puras (sem tela e sem rede).
   Carregado antes de app.js; no navegador fica em window.ConsultoresCore.
   Testado em testes/consultores-core.test.js (node testes/consultores-core.test.js).
   ============================================================ */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.ConsultoresCore = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /* metas do CRM (whatsapp.js: WA_GOAL_MIN = 20 e WA_RED_MIN = 60) */
  var WAIT_GOAL_MIN = 20, WAIT_RED_MIN = 60;
  /* limites do banco (migração 107) */
  var QUICK_TITLE_MAX = 80, QUICK_BODY_MAX = 2000, QUICK_CATEGORY_MAX = 60;
  /* grupos de respostas rápidas do CRM no computador (whatsapp.js: WA_QR_GROUPS) */
  var QUICK_GROUPS = ["Topo de Funil", "Meio de Funil", "Em Fechamento"];
  var FOLLOWUP_KINDS = ["Ligação", "WhatsApp", "Reunião", "Enviar cotação", "Cobrar documento", "Outro"];
  var REMIND_OPTIONS = [
    { min: 0, label: "No horário" },
    { min: 15, label: "15 min antes" },
    { min: 60, label: "1 hora antes" },
    { min: 1440, label: "1 dia antes" }
  ];
  /* só estas funções usam o app; as demais (MKT, Financeiro, Influencer…) seguem no CRM do computador */
  var APP_ROLES = ["ADM", "Gerente", "Consultor"];
  /* DDI por país (mesma lista do cadastro de leads do CRM) */
  var DDI = {
    BR: "55", PT: "351", IE: "353", US: "1", CA: "1", GB: "44", AU: "61", NZ: "64", ES: "34", FR: "33", DE: "49",
    IT: "39", NL: "31", CH: "41", MT: "356", AR: "54", CL: "56", CO: "57", UY: "598", PY: "595", PE: "51", MX: "52",
    JP: "81", CN: "86", AO: "244", MZ: "258"
  };
  var AVATAR_COLORS = ["#3060a0", "#173d67", "#a65e0e", "#42586e", "#2e6e8e", "#7c4a21", "#1f4e79", "#5b6b7c"];
  var WEEKDAYS = ["dom.", "seg.", "ter.", "qua.", "qui.", "sex.", "sáb."];
  var TITLES = ["dr", "dra", "sr", "sra", "srta", "prof", "profa", "mr", "mrs", "ms"];

  /* ---------------- texto ---------------- */
  function str(v) { return v == null ? "" : String(v); }
  function norm(s) { return str(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim(); }
  function digits(v) { return str(v).replace(/\D+/g, ""); }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function truncate(s, n) { s = str(s); return s.length > n ? s.slice(0, Math.max(0, n - 1)).trimEnd() + "…" : s; }
  function matchesQuery(q, fields) {
    var needle = norm(q);
    if (!needle) return true;
    return norm((fields || []).join(" ")).indexOf(needle) >= 0;
  }

  /* ---------------- permissões (a tela só reflete o que o banco já decide) ---------------- */
  function capsFor(session) {
    var role = session && session.role;
    var sec = session && (session.secondaryRole || session.secondary_role);
    var socio = sec === "Sócio";
    var allowed = APP_ROLES.indexOf(role) >= 0;
    var mgr = role === "ADM" || role === "Gerente";
    return {
      role: role || "",
      allowed: allowed,
      isSocio: socio,
      viewAll: allowed && (mgr || socio),    /* ver as conversas de todos (o banco libera para ADM, Gerente e Sócio) */
      assign: allowed && mgr,                /* distribuir a fila: a função wa_assign só aceita ADM e Gerente */
      editTeamQuick: allowed && mgr,         /* respostas rápidas da equipe: só ADM e Gerente editam */
      deleteForever: allowed && role === "ADM"   /* apagar conversa de vez: a função wa_delete_forever só aceita ADM */
    };
  }

  /* ---------------- nome do cliente e {nome} ---------------- */
  function firstName(raw) {
    var s = str(raw).trim().replace(/^[^\p{L}]+/u, "");
    var toks = s.split(/\s+/).filter(Boolean);
    while (toks.length > 1 && TITLES.indexOf(norm(toks[0]).replace(/\.$/, "")) >= 0) toks.shift();
    var tok = toks[0] || "";
    var word = tok.replace(/[^\p{L}'’-]+$/u, "");
    if (!word || /\d/.test(tok)) return "";
    if (word.replace(/[^\p{L}]/gu, "").length < 2) return "";
    if (word === word.toUpperCase() || word === word.toLowerCase()) {
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    }
    return word;
  }
  /* troca {nome} pelo primeiro nome; sem nome confiável, tira o {nome} e a pontuação que o acompanhava */
  function fillName(body, name) {
    var text = str(body), first = firstName(name);
    if (first) return text.replace(/\{nome\}/gi, function () { return first; });
    var out = text.replace(/[ \t]*,?[ \t]*\{nome\}/gi, "");
    out = out.split("\n").map(function (line) {
      var had = /^[ \t]*[,;:][ \t]*/.test(line);
      line = line.replace(/^[ \t]*[,;:][ \t]*/, "");
      if (had && line) line = line.charAt(0).toUpperCase() + line.slice(1);
      return line.replace(/[ \t]{2,}/g, " ").replace(/[ \t]+([!?.,;:])/g, "$1");
    }).join("\n");
    return out.trim() === "" ? "" : out;
  }
  function insertAtCaret(current, insert, start, end) {
    var cur = str(current);
    if (!cur.trim()) return insert;
    var s = typeof start === "number" ? start : cur.length, e = typeof end === "number" ? end : s;
    var before = cur.slice(0, s), after = cur.slice(e);
    var sep = before && !/\s$/.test(before) ? "\n" : "";
    return before + sep + insert + after;
  }

  /* ---------------- telefone ---------------- */
  function leadDigits(lead) {
    if (!lead) return "";
    var ddd = digits(lead.phone_ddd), num = digits(lead.phone_number);
    if (!ddd || !num) return "";
    return (DDI[lead.country_code || "BR"] || "55") + ddd + num;
  }
  function validDigits(d) { d = digits(d); return d.length >= 8 && d.length <= 15 ? d : ""; }
  function waLink(d, text) {
    var v = validDigits(d);
    if (!v) return "";
    return "https://wa.me/" + v + (text ? "?text=" + encodeURIComponent(text) : "");
  }
  /* primeira mensagem pré-programada do botão WhatsApp (wa_settings.primeira_mensagem; o ADM edita no CRM).
     {nome} = primeiro nome do lead; {consultor} = de quem envia. null/undefined = texto padrão; texto vazio = abre o WhatsApp sem mensagem. */
  var FIRST_MESSAGE_DEFAULT = "Olá {nome}, tudo bem? Meu nome é {consultor}, da Peregrinos Intercâmbio! Vi que você pediu informações sobre intercâmbio e fiquei feliz em poder te ajudar. Posso te fazer algumas perguntas rápidas para entender o seu objetivo?";
  function firstNameOf(full) {
    var raw = str(full).trim().split(/\s+/)[0] || "";
    var clean = raw.replace(/[^\p{L}'’-]/gu, "");
    return clean ? clean.charAt(0).toLocaleUpperCase("pt-BR") + clean.slice(1).toLocaleLowerCase("pt-BR") : "";
  }
  function leadFirstName(lead) { return firstNameOf(lead && lead.name); }
  /* {consultor} = primeiro nome de quem envia (nome cadastrado em Usuários) */
  function firstMessage(lead, template, consultorName) {
    var tpl = str(template == null ? FIRST_MESSAGE_DEFAULT : template).trim();
    if (!tpl) return "";
    return tpl.replace(/\{nome\}/gi, leadFirstName(lead)).replace(/\{consultor\}/gi, firstNameOf(consultorName)).replace(/[ \t]+([,.!?;:])/g, "$1").replace(/[ \t]{2,}/g, " ").trim();
  }
  function telLink(d) { var v = validDigits(d); return v ? "tel:+" + v : ""; }

  /* ---------------- envio pelo número oficial ---------------- */
  /* Regra da Meta: texto livre só até 24 h depois da última mensagem do cliente (last_inbound_at). */
  var JANELA_MS = 24 * 60 * 60 * 1000;
  function janelaAberta(lastInboundIso, nowMs) {
    var t = Date.parse(lastInboundIso || "");
    return !isNaN(t) && t > nowMs - JANELA_MS;
  }
  /* códigos que a função wa-send devolve → texto para o consultor (nunca o erro cru da Meta) */
  var ERRO_ENVIO = {
    sem_conversa: "Este lead ainda não escreveu para o número oficial. Para puxar a conversa, use um modelo de primeiro contato aprovado pela Meta.",
    nao_configurado: "O envio pelo número oficial ainda não está ligado. Por enquanto você lê e anota; sua mensagem continua escrita aqui.",
    fora_da_janela: "Já passaram 24 h desde a última mensagem do cliente. Para voltar a falar com ele, use um modelo aprovado pela Meta.",
    modelo_indisponivel: "Esse modelo ainda não foi aprovado pela Meta. Escolha outro ou use a nota interna.",
    modelo_recente: "Você já enviou um modelo para esta pessoa nas últimas 24 h. Espere ela responder.",
    parametros_invalidos: "Confira os campos do modelo: o nome do lead e o seu nome, com até 60 letras cada.",
    lead_invalido: "Não achei este lead. Atualize a tela e tente de novo.",
    bloqueado: "Este contato está bloqueado. Desbloqueie para voltar a responder.",
    contato_bloqueado: "Este contato está bloqueado. Desbloqueie para voltar a responder.",
    sem_acesso: "Esta conversa não está com você. Peça para a gestão atribuir a conversa a você.",
    sem_login: "Sua sessão expirou. Entre de novo para enviar.",
    mensagem_vazia: "Escreva a mensagem antes de enviar.",
    mensagem_longa: "A mensagem passou de 4.000 caracteres. Divida em duas.",
    telefone_invalido: "Este contato está sem um telefone válido. A gestão precisa corrigir o cadastro.",
    tipo_nao_aceito: "Esse tipo de arquivo o WhatsApp não aceita. Use imagem (JPG/PNG), vídeo MP4, áudio, PDF, Word, Excel, PowerPoint ou texto.",
    arquivo_grande: "O arquivo é grande demais. Limites: imagem 5 MB, vídeo e áudio 16 MB, documento 20 MB.",
    arquivo_inexistente: "Não consegui enviar o arquivo. Tente anexar de novo.",
    legenda_longa: "A legenda passou de 1.000 caracteres. Encurte o texto.",
    microfone_negado: "O navegador não deixou usar o microfone. Libere o microfone para este site (cadeado ao lado do endereço) e tente de novo.",
    sem_microfone: "Não achei um microfone neste aparelho.",
    gravacao_nao_suportada: "Este navegador não grava áudio em formato que o WhatsApp aceita. Use o Chrome ou o Safari atualizados, ou anexe um arquivo de áudio pelo clipe.",
    audio_vazio: "A gravação ficou vazia. Fale mais perto do microfone e tente de novo.",
    upload_falhou: "Não consegui subir o arquivo. Confira a conexão e tente de novo.",
    rede: "Sem conexão agora. Sua mensagem continua escrita aqui; tente de novo.",
    envio_recusado: "A Meta não aceitou o envio. Tente de novo; se continuar, avise a gestão.",
    mensagem_do_cliente: "O que o cliente escreveu não pode ser apagado.",
    sem_permissao: "Só quem enviou a mensagem (ou o ADM) pode apagá-la.",
    enviando_agora: "Esta mensagem ainda está sendo enviada. Espere um instante e tente de novo.",
    mensagem_inexistente: "Não achei esta mensagem. Atualize a tela.",
    erro_interno: "Não consegui enviar agora. Tente de novo."
  };
  function erroEnvio(codigo) {
    return Object.prototype.hasOwnProperty.call(ERRO_ENVIO, codigo) ? ERRO_ENVIO[codigo] : ERRO_ENVIO.erro_interno;
  }
  /* modelo da Meta: troca {{1}}, {{2}}... pelos dados (mesma regra do banco: espaços juntos, até 60 caracteres, nada vazio) */
  function cleanTemplateParam(v) { return str(v).replace(/\s+/g, " ").trim(); }
  function templateParamsOk(values, labels) {
    if (!Array.isArray(values) || !Array.isArray(labels) || values.length !== labels.length) return false;
    return values.every(function (v) { var t = cleanTemplateParam(v); return t.length >= 1 && t.length <= 60; });
  }
  function fillTemplate(body, values) {
    var text = str(body);
    (values || []).forEach(function (v, i) { text = text.split("{{" + (i + 1) + "}}").join(cleanTemplateParam(v)); });
    return text;
  }
  function fmtPhone(d) {
    d = digits(d);
    if (!d) return "";
    if (d.indexOf("55") === 0 && (d.length === 12 || d.length === 13)) {
      var ddd = d.slice(2, 4), n = d.slice(4);
      return "+55 (" + ddd + ") " + (n.length === 9 ? n.slice(0, 5) + "-" + n.slice(5) : n.slice(0, 4) + "-" + n.slice(4));
    }
    return "+" + d;
  }

  /* ---------------- avatar ---------------- */
  function initials(name) {
    function letter(w) { var m = w.match(/\p{L}/u); return m ? m[0] : ""; }
    var parts = str(name).trim().split(/\s+/).filter(function (w) { return letter(w); });
    return ((parts[0] ? letter(parts[0]) : "") + (parts[1] ? letter(parts[1]) : "")).toUpperCase() || "#";
  }
  function colorFor(name) {
    var s = str(name), h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 997;
    return AVATAR_COLORS[h % AVATAR_COLORS.length];
  }

  /* ---------------- datas ---------------- */
  function startOfDay(ms) { var d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); }
  function dayDiff(aMs, bMs) {
    var A = new Date(aMs), B = new Date(bMs);
    return Math.round((Date.UTC(A.getFullYear(), A.getMonth(), A.getDate()) - Date.UTC(B.getFullYear(), B.getMonth(), B.getDate())) / 86400000);
  }
  function dayKey(iso) { var d = new Date(iso); return isNaN(d) ? "" : d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()); }
  function fmtClock(iso) { var d = new Date(iso); return isNaN(d) ? "" : pad2(d.getHours()) + ":" + pad2(d.getMinutes()); }
  function fmtListTime(iso, now) {
    var t = Date.parse(iso);
    if (!isFinite(t)) return "";
    var n = now == null ? Date.now() : now, diff = dayDiff(n, t);
    if (diff <= 0) return fmtClock(iso);
    if (diff === 1) return "Ontem";
    var d = new Date(t);
    if (diff < 7) return WEEKDAYS[d.getDay()];
    return pad2(d.getDate()) + "/" + pad2(d.getMonth() + 1);
  }
  function fmtDayLabel(iso, now) {
    var t = Date.parse(iso);
    if (!isFinite(t)) return "";
    var n = now == null ? Date.now() : now, diff = dayDiff(n, t), d = new Date(t);
    var dm = pad2(d.getDate()) + "/" + pad2(d.getMonth() + 1);
    if (diff <= 0) return "Hoje";
    if (diff === 1) return "Ontem";
    if (diff < 7) return WEEKDAYS[d.getDay()] + ", " + dm;
    return dm + "/" + d.getFullYear();
  }
  function fmtDateTime(iso, now) {
    var t = Date.parse(iso);
    if (!isFinite(t)) return "";
    var n = now == null ? Date.now() : now, diff = dayDiff(t, n), d = new Date(t);
    var day = diff === 0 ? "Hoje" : diff === 1 ? "Amanhã" : diff === -1 ? "Ontem" : pad2(d.getDate()) + "/" + pad2(d.getMonth() + 1);
    return day + " · " + fmtClock(iso);
  }
  function fmtDuration(min) {
    if (min == null) return "";
    min = Math.max(0, Math.floor(min));
    if (min < 1) return "menos de 1 min";
    if (min < 60) return min + " min";
    var h = Math.floor(min / 60), m = min % 60;
    if (h < 24) return m ? h + " h " + pad2(m) : h + " h";
    var d = Math.floor(h / 24);
    return d + (d === 1 ? " dia" : " dias");
  }

  /* ---------------- conversas ---------------- */
  /* "aguardando" = a última mensagem foi do cliente (o webhook grava last_message_at e last_inbound_at com o mesmo valor;
     resposta ou nota nossa não mexe em last_inbound_at) */
  function isWaiting(conv) {
    if (!conv || !conv.last_inbound_at) return false;
    var inb = Date.parse(conv.last_inbound_at), last = Date.parse(conv.last_message_at);
    if (!isFinite(inb)) return false;
    if (!isFinite(last)) return true;
    return inb >= last - 1500;
  }
  function waitingMinutes(conv, now) {
    if (!isWaiting(conv)) return null;
    return Math.max(0, Math.floor(((now == null ? Date.now() : now) - Date.parse(conv.last_inbound_at)) / 60000));
  }
  function waitLevel(min) {
    if (min == null) return "";
    if (min > WAIT_RED_MIN) return "late";
    if (min > WAIT_GOAL_MIN) return "warn";
    return "wait";
  }
  function isQueueConv(c) { return !!c && !c.consultor_id && !c.lead_id; }
  function convOwnerId(c, lead) { return (c && c.consultor_id) || (lead && lead.consultor_id) || null; }
  function convTitle(c, lead) {
    var n = str((lead && lead.name) || (c && c.contact_name)).trim();
    if (n && !/^\+?\d[\d\s().-]*$/.test(n)) return n;
    return fmtPhone(c && c.phone) || "Contato sem nome";
  }
  function convNameForTemplate(c, lead) { return str((lead && lead.name) || (c && c.contact_name)).trim(); }
  function isBlocked(c) { return !!(c && c.blocked_at); }
  /* filtros da lista de conversas. Excluída nunca aparece; bloqueada só no filtro "bloqueadas"; arquivada só no filtro "arquivadas".
     Mapas {id: true} de quem está logado (cada pessoa tem os seus): o.favs (favoritas), o.arch (arquivadas), o.pins (fixadas: sobem para o topo). */
  function filterConvs(convs, o) {
    o = o || {};
    var f = o.filter || "todas", q = o.q || "", leads = o.leadsById || {}, me = o.meId, favs = o.favs || {}, arch = o.arch || {}, pins = o.pins || {};
    var out = (convs || []).filter(function (c) {
      if (c.deleted_at) return false;
      var lead = c.lead_id ? leads[c.lead_id] : null;
      if (f === "bloqueadas") return isBlocked(c) && matchesQuery(q, [convTitle(c, lead), c.phone, c.preview]);
      if (isBlocked(c)) return false;
      if (f === "arquivadas") return !!arch[c.id] && matchesQuery(q, [convTitle(c, lead), c.phone, c.preview]);
      if (arch[c.id]) return false;
      if (isQueueConv(c)) return false;   /* a fila tem aba própria (e só gestão vê) */
      if (f === "favoritas" && !favs[c.id]) return false;
      if (f === "minhas" && convOwnerId(c, lead) !== me) return false;
      if (f === "naolidas" && !c.unread) return false;
      if (f === "aguardando" && !isWaiting(c)) return false;
      return matchesQuery(q, [convTitle(c, lead), c.phone, c.preview]);
    });
    if (f === "bloqueadas" || f === "arquivadas") return out;
    return out.filter(function (c) { return pins[c.id]; }).concat(out.filter(function (c) { return !pins[c.id]; }));   /* fixadas primeiro, cada grupo na ordem de antes */
  }
  function groupByDay(msgs, now) {
    var out = [], last = "";
    (msgs || []).forEach(function (m) {
      var k = dayKey(m.created_at);
      if (k !== last) { out.push({ type: "day", key: k, label: fmtDayLabel(m.created_at, now) }); last = k; }
      out.push({ type: "msg", msg: m });
    });
    return out;
  }
  /* mensagem apagada (só some do CRM; o cliente continua vendo no WhatsApp dele) */
  function isDeletedMsg(m) { return !!(m && m.deleted_at); }
  /* quem pode apagar: o autor da mensagem da equipe (ou da nota) e o ADM; o que o cliente escreveu nunca */
  function canDeleteMsg(m, meId, role) {
    if (!m || m.deleted_at || (m.direction !== "out" && m.direction !== "note")) return false;
    return role === "ADM" || (!!meId && m.sent_by === meId);
  }
  var STATUS_LABEL = { sent: "enviada", delivered: "entregue", read: "lida", failed: "falhou", queued: "na fila" };
  function tickFor(m) {
    if (!m || m.direction !== "out") return { mark: "", label: "" };
    var mark = { sent: "✓", delivered: "✓✓", read: "✓✓", failed: "⚠", queued: "…" }[m.status] || "";
    return { mark: mark, label: STATUS_LABEL[m.status] || "", read: m.status === "read", failed: m.status === "failed" };
  }

  /* ---------------- respostas rápidas ---------------- */
  function autoTitle(body) {
    var one = str(body).replace(/\{nome\}[,!]?\s*/gi, "").replace(/\s+/g, " ").trim();
    one = one.replace(/^(oi|olá|ola|e aí|bom dia|boa tarde|boa noite)[,!.]?\s+(?=\S)/i, "");
    var t = one.split(" ").slice(0, 5).join(" ");
    t = truncate(t.replace(/[,;:!?.]+$/, ""), 40);
    return t || "Resposta";
  }
  function truncateWords(s, n) {
    s = str(s);
    if (s.length <= n) return s;
    var cut = s.slice(0, n - 1), sp = cut.lastIndexOf(" ");
    if (sp >= Math.floor(n / 2)) cut = cut.slice(0, sp);
    return cut.replace(/[\s,;:]+$/, "") + "…";
  }
  function quickLabel(q, clientName) {
    var t = str(q && q.title).trim();
    return t || truncateWords(fillName(str(q && q.body), clientName).replace(/\s+/g, " ").trim(), 32);
  }
  function validateQuick(input) {
    var body = str(input && input.body).trim(), title = str(input && input.title).trim(), cat = str(input && input.category).trim();
    if (!body) return { ok: false, error: "Escreva o texto da resposta antes de salvar." };
    if (body.length > QUICK_BODY_MAX) return { ok: false, error: "O texto passou de " + QUICK_BODY_MAX.toLocaleString("pt-BR") + " caracteres." };
    if (!title) title = autoTitle(body);
    if (title.length > QUICK_TITLE_MAX) return { ok: false, error: "O título passou de " + QUICK_TITLE_MAX + " caracteres." };
    if (!cat) cat = "Geral";
    if (cat.length > QUICK_CATEGORY_MAX) return { ok: false, error: "O nome do grupo passou de " + QUICK_CATEGORY_MAX + " caracteres." };
    return { ok: true, title: title, body: body, category: cat };
  }
  /* quem pode mexer em cada resposta (o banco confere de novo): equipe = owner_id nulo */
  function canEditQuick(q, me, caps) {
    if (!q || !me || !caps || !caps.allowed) return false;
    if (q.owner_id == null) return !!caps.editTeamQuick;
    return q.owner_id === me.id;
  }
  function groupQuick(list) {
    var map = {}, order = [];
    (list || []).forEach(function (q) {
      var c = str(q.category).trim() || "Geral";
      if (!map[c]) { map[c] = []; order.push(c); }
      map[c].push(q);
    });
    order.sort(function (a, b) {
      var ra = QUICK_GROUPS.indexOf(a), rb = QUICK_GROUPS.indexOf(b);
      ra = ra < 0 ? QUICK_GROUPS.length : ra; rb = rb < 0 ? QUICK_GROUPS.length : rb;
      return ra - rb || a.localeCompare(b, "pt-BR");
    });
    function sortKey(q) { return (str(q.title).trim() || autoTitle(q.body)).toLowerCase(); }
    order.forEach(function (c) { map[c].sort(function (a, b) { return sortKey(a).localeCompare(sortKey(b), "pt-BR"); }); });
    return order.map(function (c) { return { category: c, items: map[c] }; });
  }

  /* ---------------- follow-ups ---------------- */
  function followupBucket(dueIso, now) {
    var t = Date.parse(dueIso), n = now == null ? Date.now() : now;
    if (!isFinite(t)) return "later";
    if (t < n) return "overdue";
    var diff = dayDiff(t, n);
    return diff <= 0 ? "today" : diff === 1 ? "tomorrow" : "later";
  }
  var BUCKET_LABEL = { overdue: "Atrasados", today: "Hoje", tomorrow: "Amanhã", later: "Próximos dias" };
  function groupFollowups(list, now) {
    var order = ["overdue", "today", "tomorrow", "later"], map = { overdue: [], today: [], tomorrow: [], later: [] };
    (list || []).forEach(function (f) { map[followupBucket(f.due_at, now)].push(f); });
    return order.filter(function (k) { return map[k].length; }).map(function (k) {
      map[k].sort(function (a, b) { return Date.parse(a.due_at) - Date.parse(b.due_at); });
      return { key: k, label: BUCKET_LABEL[k], items: map[k] };
    });
  }
  function combineDateTime(dateStr, timeStr) {
    var dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str(dateStr).trim()), tm = /^(\d{2}):(\d{2})$/.exec(str(timeStr).trim());
    if (!dm || !tm) return null;
    var y = +dm[1], mo = +dm[2], d = +dm[3], h = +tm[1], mi = +tm[2];
    var date = new Date(y, mo - 1, d, h, mi, 0, 0);
    if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d || h > 23 || mi > 59) return null;
    return date.toISOString();
  }
  function atLocal(now, plusDays, hour, minute) {
    var d = new Date(now); d.setDate(d.getDate() + plusDays); d.setHours(hour, minute || 0, 0, 0); return d.getTime();
  }
  function followupPresets(now) {
    var n = now == null ? Date.now() : now, out = [];
    var inHour = Math.ceil((n + 3600000) / 300000) * 300000;
    out.push({ id: "plus1h", label: "Em 1 hora", at: inHour });
    if (n < atLocal(n, 0, 15, 30)) out.push({ id: "today16", label: "Hoje 16h", at: atLocal(n, 0, 16) });
    out.push({ id: "tomorrow9", label: "Amanhã 9h", at: atLocal(n, 1, 9) });
    out.push({ id: "plus3d10", label: "Em 3 dias", at: atLocal(n, 3, 10) });
    return out.map(function (p) { return { id: p.id, label: p.label, iso: new Date(p.at).toISOString() }; });
  }
  function toLocalInputs(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return { date: "", time: "" };
    return { date: d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()), time: pad2(d.getHours()) + ":" + pad2(d.getMinutes()) };
  }


  /* ---------------- anexos (mesmas regras do banco: wa_media_kind / wa_media_max_bytes) ---------------- */
  var MB = 1024 * 1024;
  var MEDIA_MAX = { image: 5 * MB, video: 16 * MB, audio: 16 * MB, document: 20 * MB };
  var MIME_BY_EXT = {
    jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", bmp: "image/bmp",
    mp4: "video/mp4", "3gp": "video/3gpp", aac: "audio/aac", m4a: "audio/mp4", mp3: "audio/mpeg", amr: "audio/amr", ogg: "audio/ogg", opus: "audio/ogg",
    pdf: "application/pdf", doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation", txt: "text/plain"
  };
  var KIND_BY_MIME = {
    "image/jpeg": "image", "image/png": "image", "video/mp4": "video", "video/3gpp": "video",
    "audio/aac": "audio", "audio/mp4": "audio", "audio/mpeg": "audio", "audio/amr": "audio", "audio/ogg": "audio",
    "application/pdf": "document", "application/msword": "document",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "document", "application/vnd.ms-excel": "document",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "document", "application/vnd.ms-powerpoint": "document",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation": "document", "text/plain": "document"
  };
  var CONVERTIBLE = { "image/webp": 1, "image/gif": 1, "image/bmp": 1 };   /* o app converte para JPEG antes de enviar */
  var ACCEPT_ATTR = "image/*,video/mp4,video/3gpp,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt";
  function fileExt(name) { var m = /\.([A-Za-z0-9]{1,5})$/.exec(str(name)); return m ? m[1].toLowerCase() : ""; }
  /* → { ok, kind, mime, convert } ou { ok:false, code }; imagem JPEG/PNG acima de 5 MB também pede conversão (reduzir) */
  function classifyFile(name, mime, size) {
    var m = str(mime).split(";")[0].trim().toLowerCase();
    if (!m || m === "application/octet-stream") m = MIME_BY_EXT[fileExt(name)] || m;
    if (m === "image/jpg") m = "image/jpeg";
    var kind = KIND_BY_MIME[m], convert = false;
    if (!kind && CONVERTIBLE[m]) { kind = "image"; convert = true; m = "image/jpeg"; }
    if (!kind) return { ok: false, code: "tipo_nao_aceito" };
    if (size > 0 && size > MEDIA_MAX[kind]) {
      if (kind === "image") return { ok: true, kind: kind, mime: m, convert: true };
      return { ok: false, code: "arquivo_grande" };
    }
    return { ok: true, kind: kind, mime: m, convert: convert };
  }
  function fmtSize(b) {
    b = Number(b) || 0;
    if (b < 1024) return b + " B";
    if (b < MB) return Math.round(b / 1024) + " KB";
    return (b / MB).toFixed(b < 10 * MB ? 1 : 0).replace(".", ",") + " MB";
  }
  /* nome seguro para o caminho no Storage: sem acento, barra nem símbolo */
  function safeFileName(name) {
    var n = str(name).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/\.{2,}/g, ".").replace(/^[-.]+|-+$/g, "").slice(0, 80);
    return n || "arquivo";
  }
  /* tipo de exibição da mensagem: usa o tipo guardado; figurinha e voz entram como imagem e áudio */
  function mediaKindOf(m) {
    var t = str(m && m.msg_type), mime = str(m && m.media_mime).toLowerCase();
    if (t === "sticker") return "image";
    if (t === "voice") return "audio";
    if (t === "image" || t === "video" || t === "audio" || t === "document") return t;
    return mime.indexOf("image/") === 0 ? "image" : mime.indexOf("video/") === 0 ? "video" : mime.indexOf("audio/") === 0 ? "audio" : "document";
  }
  /* o webhook grava "[imagem] legenda" / "[documento] nome.pdf legenda": aqui sobra só a legenda */
  function mediaCaption(m) {
    var b = str(m && m.body).trim();
    if (!m || !m.media_path) return b;
    b = b.replace(/^\[(imagem|áudio|vídeo|documento|figurinha)\]\s*/i, "");
    if (m.direction === "in" && m.media_name && b.indexOf(m.media_name) === 0) b = b.slice(m.media_name.length).trim();
    return b;
  }
  /* quem digita Enter envia; Shift+Enter quebra a linha; durante a composição (acento, japonês…) o Enter não envia */
  function isSendKey(e) {
    return !!e && e.key === "Enter" && !e.shiftKey && !e.altKey && !e.isComposing && e.keyCode !== 229;
  }
  function pastedName(kind, mime, when) {
    var d = when instanceof Date ? when : new Date(), p = function (n) { return (n < 10 ? "0" : "") + n; };
    var ext = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" }[str(mime).toLowerCase()] || "png";
    return (kind || "imagem") + "-" + d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "-" + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()) + "." + ext;
  }


  /* ---------------- gravação de áudio: só formatos que a Meta aceita (OGG/Opus, MP4/AAC); WebM não serve ---------------- */
  var RECORD_TYPES = [
    { mime: "audio/ogg;codecs=opus", ext: "ogg" },
    { mime: "audio/mp4;codecs=mp4a.40.2", ext: "m4a" },
    { mime: "audio/mp4", ext: "m4a" },
    { mime: "audio/aac", ext: "aac" }
  ];
  function pickRecorderType(isSupported) {
    for (var i = 0; i < RECORD_TYPES.length; i++) {
      var ok = false; try { ok = !!isSupported(RECORD_TYPES[i].mime); } catch (e) { ok = false; }
      if (ok) return RECORD_TYPES[i];
    }
    return null;
  }
  function fmtTimer(ms) {
    var t = Math.max(0, Math.floor((Number(ms) || 0) / 1000)), m = Math.floor(t / 60), sec = t % 60;
    return m + ":" + (sec < 10 ? "0" : "") + sec;
  }
  function audioName(ext, when) { return C_pastedName("audio", ext, when); }
  function C_pastedName(prefix, ext, when) {
    var d = when instanceof Date ? when : new Date(), p = function (n) { return (n < 10 ? "0" : "") + n; };
    return prefix + "-" + d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "-" + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()) + "." + ext;
  }


  /* ---------------- avisos no celular (Web Push) ---------------- */
  function urlB64ToBytes(s) {
    s = String(s || "").replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "=";
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  /* destino de um aviso: "conv:<uuid>" | "lead:<uuid>" | "hoje" (vem de ?open= no endereço ou do clique na notificação) */
  function parseOpen(v) {
    var s = String(v || "").trim(), m = /^(conv|lead):([0-9a-f-]{36})$/i.exec(s);
    if (m) return { kind: m[1].toLowerCase(), id: m[2].toLowerCase() };
    if (s === "hoje") return { kind: "hoje", id: null };
    return null;
  }
  function openFromUrl(u) {
    try { return parseOpen(new URL(u, "https://x.invalid").searchParams.get("open")); } catch (e) { return null; }
  }

  /* ---------------- busca de leads (valor seguro para o filtro .or do PostgREST) ---------------- */
  function leadSearchFilter(q) {
    var t = str(q).normalize("NFC").replace(/[^\p{L}\p{N}\s@+_.-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60);
    if (t.length < 2) return "";
    var d = digits(t);
    var parts = ["name.ilike.%" + t + "%", "email.ilike.%" + t + "%"];
    if (d.length >= 3) parts.push("phone_number.ilike.%" + d + "%");
    return parts.join(",");
  }

  return {
    WAIT_GOAL_MIN: WAIT_GOAL_MIN, WAIT_RED_MIN: WAIT_RED_MIN, QUICK_TITLE_MAX: QUICK_TITLE_MAX, QUICK_BODY_MAX: QUICK_BODY_MAX,
    QUICK_GROUPS: QUICK_GROUPS, FOLLOWUP_KINDS: FOLLOWUP_KINDS, REMIND_OPTIONS: REMIND_OPTIONS, APP_ROLES: APP_ROLES,
    norm: norm, digits: digits, truncate: truncate, matchesQuery: matchesQuery,
    capsFor: capsFor, firstName: firstName, fillName: fillName, insertAtCaret: insertAtCaret,
    leadDigits: leadDigits, fillTemplate: fillTemplate, templateParamsOk: templateParamsOk, cleanTemplateParam: cleanTemplateParam, waLink: waLink, firstMessage: firstMessage, leadFirstName: leadFirstName, telLink: telLink, janelaAberta: janelaAberta, erroEnvio: erroEnvio, fmtPhone: fmtPhone, initials: initials, colorFor: colorFor,
    dayKey: dayKey, fmtClock: fmtClock, fmtListTime: fmtListTime, fmtDayLabel: fmtDayLabel, fmtDateTime: fmtDateTime, fmtDuration: fmtDuration,
    isWaiting: isWaiting, waitingMinutes: waitingMinutes, waitLevel: waitLevel, isQueueConv: isQueueConv, isBlocked: isBlocked, convOwnerId: convOwnerId,
    convTitle: convTitle, convNameForTemplate: convNameForTemplate, filterConvs: filterConvs, groupByDay: groupByDay, tickFor: tickFor, isDeletedMsg: isDeletedMsg, canDeleteMsg: canDeleteMsg,
    autoTitle: autoTitle, quickLabel: quickLabel, validateQuick: validateQuick, canEditQuick: canEditQuick, groupQuick: groupQuick,
    followupBucket: followupBucket, groupFollowups: groupFollowups, combineDateTime: combineDateTime, followupPresets: followupPresets,
    toLocalInputs: toLocalInputs, leadSearchFilter: leadSearchFilter,
    MEDIA_MAX: MEDIA_MAX, ACCEPT_ATTR: ACCEPT_ATTR, classifyFile: classifyFile, fmtSize: fmtSize, safeFileName: safeFileName, mediaKindOf: mediaKindOf,
    mediaCaption: mediaCaption, isSendKey: isSendKey, pastedName: pastedName,
    pickRecorderType: pickRecorderType, fmtTimer: fmtTimer, audioName: audioName,
    urlB64ToBytes: urlB64ToBytes, parseOpen: parseOpen, openFromUrl: openFromUrl
  };
});
