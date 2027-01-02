/* ============================================================
   APP DOS CONSULTORES — telas e dados (fase 1).
   Usa o mesmo Supabase do CRM (config.js + auth.js). QUEM DECIDE O QUE CADA PESSOA VÊ E FAZ É O BANCO (RLS e funções wa_*):
   aqui a tela só mostra ou esconde botões conforme o cargo; nenhum dado de outra pessoa chega ao aparelho do consultor.
   Texto de cliente e de colega NUNCA vira HTML: tudo entra na tela por textContent (função h()).
   Conversas internas: o consultor lê, responde e anota pelo número oficial da Peregrinos, sem sair do app.
   O envio passa pela função wa-send, que confere quem é o dono da conversa e a janela de 24 h no banco e chama a Meta.
   O chat interno está DESLIGADO (CHAT_INTERNO = false) até ser testado com o número oficial. Enquanto isso o app
   segue como antes: botão WhatsApp (wa.me) nas telas e nenhum envio pelo app.
   ============================================================ */
(function () {
  "use strict";
  var C = window.ConsultoresCore;

  /* Chat interno (envio pelo número oficial, função wa-send): DESLIGADO até ser testado de ponta a ponta com o número real.
     Enquanto for false, o app segue como antes: o botão WhatsApp (wa.me) continua nas telas e o envio não é usado. */
  var CHAT_INTERNO = true;

  var POLL_LIST_MS = 20000, POLL_CHAT_MS = 8000, FOLLOWUP_EVERY = 3, LEADS_PAGE = 40, MSG_LIMIT = 200, IDS_CHUNK = 60;
  var CONV_COLS = "id,phone,contact_name,lead_id,consultor_id,is_test,unread,preview,last_message_at,last_inbound_at,created_at,blocked_at";
  var LEAD_COLS = "id,name,phone,email,status,temperature,source,category,consultor_id,created_at,country_code,phone_ddd,phone_number,active";
  var FU_COLS = "id,lead_id,kind,note,due_at,remind_minutes,snoozed_until,done,consultor_id,created_by";

  /* ---------------- estado ---------------- */
  var S = freshState();
  function freshState() {
    return {
      me: null, caps: null, tab: "conversas", crmSeg: "leads", waConfigured: null, firstMsg: null, sending: {}, virt: {}, templates: [], files: {}, mediaUrls: {},
      stages: {}, stageList: [],
      convs: [], favs: {}, pins: {}, arch: {}, swipeOpen: null, convsLoaded: false, convsError: false, convFilter: "todas", convQuery: "",
      leadsById: {}, dealsByLead: {}, leadsStamp: 0,
      profiles: [], profilesById: {}, team: [],
      quick: [], quickLoaded: false, quickError: false, quickForm: null, quickDeleteId: null,
      followups: [], fuLoaded: false, fuError: false, fuScope: "mine", fuResched: null,
      leads: { items: [], q: "", filter: "todos", loaded: false, loading: false, done: false, error: false },
      chat: { id: null, token: 0, msgs: [], sig: "", loaded: false, error: false, mode: "reply", stick: true, newBelow: false },
      drafts: {}, tickN: 0, busy: {}, timers: {}
    };
  }

  /* ---------------- DOM ---------------- */
  function $(id) { return document.getElementById(id); }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }
  var PROPS = { value: 1, checked: 1, disabled: 1, hidden: 1, selected: 1 };
  function append(el, kid) {
    if (kid == null || kid === false) return;
    if (Array.isArray(kid)) { kid.forEach(function (k) { append(el, k); }); return; }
    el.appendChild(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  function h(tag, props) {
    var el = document.createElement(tag);
    if (props) Object.keys(props).forEach(function (k) {
      var v = props[k];
      if (v == null || v === false) return;
      if (k === "class") el.className = v;
      else if (k.slice(0, 2) === "on" && typeof v === "function") el.addEventListener(k.slice(2), v);
      else if (PROPS[k]) el[k] = v;
      else el.setAttribute(k, v === true ? "" : String(v));
    });
    for (var i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  }
  function ic(name) {
    var ns = "http://www.w3.org/2000/svg", s = document.createElementNS(ns, "svg"), u = document.createElementNS(ns, "use");
    s.setAttribute("class", "ic"); u.setAttribute("href", "#i-" + name); s.appendChild(u); return s;
  }
  function avatar(name, size) {
    var el = h("span", { class: "avatar" + (size ? " " + size : ""), "aria-hidden": "true" }, C.initials(name));
    el.style.background = C.colorFor(name); return el;
  }
  function tag(text, cls) { return h("span", { class: "tag" + (cls ? " " + cls : "") }, text); }
  function isNarrow() { return window.matchMedia("(max-width: 899px)").matches; }
  function now() { return Date.now(); }
  function logErr(what, e) { console.warn("[consultores] " + what + ":", (e && (e.code || e.message)) || e); }

  var toastTimer = 0;
  function hideToast() { $("toast").classList.remove("show"); }
  function toast(msg, o) {
    o = o || {};
    var t = $("toast"); clear(t); t.appendChild(document.createTextNode(msg));
    if (o.action) t.appendChild(h("button", { type: "button", onclick: function () { hideToast(); o.action.fn(); } }, o.action.label));
    t.classList.toggle("error", !!o.error); t.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(hideToast, o.ms || (o.action ? 7000 : o.error ? 5000 : 3200));
  }

  /* ---------------- acesso ao banco ---------------- */
  function fail(what, error) { var e = new Error(what + (error && error.message ? ": " + error.message : "")); e.code = error && error.code; e.detail = error; return e; }
  function must(promise, what) {
    return Promise.resolve(promise).then(function (r) { if (r && r.error) throw fail(what, r.error); return r ? r.data : null; });
  }
  function chunks(arr, n) { var out = []; for (var i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; }
  function uniq(arr) { var seen = {}; return arr.filter(function (x) { if (!x || seen[x]) return false; seen[x] = 1; return true; }); }

  function loadStages() {
    return must(supabase.from("pipeline_stages").select("id,label,position,is_won,is_lost").order("position"), "etapas").then(function (rows) {
      S.stageList = rows || []; S.stages = {}; S.stageList.forEach(function (r) { S.stages[r.id] = r; });
    });
  }
  function loadProfiles() {
    return must(supabase.from("profiles").select("id,name,role,active,secondary_role").limit(300), "equipe").then(function (rows) {
      S.profiles = rows || []; S.profilesById = {}; S.profiles.forEach(function (p) { S.profilesById[p.id] = p; });
      S.team = S.profiles.filter(function (p) { return p.active && C.APP_ROLES.indexOf(p.role) >= 0; })
        .sort(function (a, b) { return a.name.localeCompare(b.name, "pt-BR"); });
    });
  }
  function nameOf(id, fallback) { var p = id && S.profilesById[id]; return p ? p.name : (fallback || ""); }

  function ensureLeads(ids, force) {
    var need = uniq(ids).filter(function (id) { return force || !S.leadsById[id]; });
    if (!need.length) return Promise.resolve();
    return Promise.all(chunks(need, IDS_CHUNK).map(function (part) {
      return must(supabase.from("leads").select(LEAD_COLS).in("id", part), "leads").then(function (rows) {
        (rows || []).forEach(function (l) { S.leadsById[l.id] = l; });
      }).then(function () {
        return must(supabase.from("deals").select("id,lead_id,stage,first_interaction_at,created_at").in("lead_id", part).order("created_at", { ascending: false }), "etapas dos leads");
      }).then(function (deals) {
        part.forEach(function (id) { delete S.dealsByLead[id]; });
        (deals || []).forEach(function (d) { if (!S.dealsByLead[d.lead_id]) S.dealsByLead[d.lead_id] = d; });
      });
    }));
  }
  function stageLabel(lead) {
    if (!lead) return "";
    var d = S.dealsByLead[lead.id], st = d && S.stages[d.stage];
    return st ? st.label : (lead.status || "");
  }

  /* ---------------- conversas ---------------- */
  function findConv(id) { for (var i = 0; i < S.convs.length; i++) if (S.convs[i].id === id) return S.convs[i]; return S.virt[id] || null; }
  /* lead que ainda não escreveu para o número oficial: abre a tela da conversa vazia (a conversa de verdade nasce quando ele escrever) */
  function isVirtual(c) { return !!c && String(c.id).indexOf("lead:") === 0; }
  function openLeadChat(leadId) {
    var real = null; S.convs.forEach(function (c) { if (c.lead_id === leadId) real = c; });
    if (real) { switchTab("conversas"); openChat(real.id); return; }
    var l = S.leadsById[leadId]; if (!l) { openLeadSheet(leadId); return; }
    var id = "lead:" + leadId;
    S.virt[id] = { id: id, phone: C.leadDigits(l), contact_name: l.name, lead_id: leadId, consultor_id: l.consultor_id, is_test: false, unread: false, preview: "", last_message_at: l.created_at, last_inbound_at: null, created_at: l.created_at };
    switchTab("conversas"); openChat(id);
  }
  function convLead(c) { return c && c.lead_id ? S.leadsById[c.lead_id] || null : null; }
  function ownerOf(c) { return C.convOwnerId(c, convLead(c)); }
  function myConvs() { return S.convs.filter(function (c) { return !C.isQueueConv(c) && !C.isBlocked(c) && !S.arch[c.id]; }); }
  function queueConvs() { return S.convs.filter(function (c) { return C.isQueueConv(c) && !C.isBlocked(c); }); }
  function blockedConvs() { return S.convs.filter(C.isBlocked); }

  function refreshConvs(o) {
    o = o || {};
    return Promise.all([
      must(supabase.from("wa_conversations").select(CONV_COLS).is("deleted_at", null).order("last_message_at", { ascending: false }).limit(200), "conversas"),
      must(supabase.from("wa_favorites").select("conversation_id"), "favoritas").then(function (r) { var m = {}; (r || []).forEach(function (f) { m[f.conversation_id] = true; }); return m; }, function (e) { logErr("favoritas", e); return null; }),
      must(supabase.from("wa_conv_prefs").select("conversation_id,pinned_at,archived_at"), "fixadas e arquivadas").then(function (r) { var p = {}, a = {}; (r || []).forEach(function (x) { if (x.pinned_at) p[x.conversation_id] = true; if (x.archived_at) a[x.conversation_id] = true; }); return { pins: p, arch: a }; }, function (e) { logErr("fixadas e arquivadas", e); return null; })
    ]).then(function (res) {
      var rows = res[0], prev = {}; S.convs.forEach(function (c) { prev[c.id] = c; });
      var first = !S.convsLoaded;
      if (res[1]) S.favs = res[1];
      if (res[2]) { S.pins = res[2].pins; S.arch = res[2].arch; }
      S.convs = rows || []; S.convsLoaded = true; S.convsError = false;
      var stale = now() - S.leadsStamp > 300000;
      var leadIds = S.convs.map(function (c) { return c.lead_id; });
      return ensureLeads(leadIds, stale).then(function () {
        if (stale) S.leadsStamp = now();
        if (!first && !o.silent) announceNew(prev);
        renderConvChips(); renderConvList(); renderQueue(); renderTeam(); updateBadges(); if (S.tab === "hoje") renderFollowups();
        if (S.chat.id) {
          var open = findConv(S.chat.id);
          if (!open) { toast("Esta conversa saiu da sua lista."); closeChat(); }
          else { renderChatHead(); if (open.unread && !document.hidden) markRead(open.id); }
        }
      });
    }).catch(function (e) {
      logErr("conversas", e); S.convsError = true; renderConvList(); renderQueue();
      if (o.manual) toast("Não consegui atualizar as conversas.", { error: true });
      throw e;
    });
  }
  /* aviso de mensagem nova enquanto o app está aberto (aviso com o app fechado depende do push, fase 2) */
  function announceNew(prev) {
    var news = S.convs.filter(function (c) {
      var p = prev[c.id]; if (!c.last_inbound_at || c.id === S.chat.id) return false;
      if (p ? c.last_inbound_at === p.last_inbound_at : false) return false;
      if (!p && now() - Date.parse(c.last_inbound_at) > 120000) return false;
      if (C.isBlocked(c)) return false;
      return C.isQueueConv(c) ? S.caps.viewAll : ownerOf(c) === S.me.id;
    });
    if (!news.length) return;
    var c = news[0], title = C.convTitle(c, convLead(c));
    toast(news.length > 1 ? news.length + " conversas com mensagem nova." : (C.isQueueConv(c) ? "Nova conversa na fila: " : "Mensagem nova de ") + title,
      { action: { label: "Abrir", fn: function () { if (C.isQueueConv(c)) { S.convFilter = "fila"; renderConvChips(); renderConvList(); } switchTab("conversas"); openChat(c.id); } }, ms: 6000 });
  }
  function badgeUnread() {
    return S.convs.filter(function (c) { return c.unread && !C.isBlocked(c) && !S.arch[c.id] && !C.isQueueConv(c) && (!S.caps.viewAll || ownerOf(c) === S.me.id); }).length;
  }
  function myFollowups() { return S.followups.filter(function (f) { return (f.consultor_id || f.created_by) === S.me.id; }); }
  function overdueCount() { return myFollowups().filter(function (f) { return C.followupBucket(f.due_at, now()) === "overdue"; }).length; }
  function updateBadges() {
    var n = badgeUnread(), fo = overdueCount();
    setBadge("conversas", n, ""); setBadge("hoje", fo, "red");
    document.title = (n ? "(" + n + ") " : "") + "Peregrinos · Consultores";
    try { if (navigator.setAppBadge) { if (n) navigator.setAppBadge(n); else navigator.clearAppBadge(); } } catch (e) { /* sem suporte */ }
  }
  function setBadge(tab, n, cls) {
    var b = document.querySelector('#bottomNav [data-tab="' + tab + '"] .badge'); if (!b) return;
    b.hidden = !n; b.textContent = n > 99 ? "99+" : String(n); b.className = "badge" + (cls ? " " + cls : "");
  }

  function renderConvChips() {
    var box = $("convChips"); clear(box);
    var list = myConvs();
    var counts = {
      todas: list.length,
      minhas: list.filter(function (c) { return ownerOf(c) === S.me.id; }).length,
      naolidas: list.filter(function (c) { return c.unread; }).length,
      aguardando: list.filter(C.isWaiting).length
    };
    counts.fila = S.caps.viewAll ? queueConvs().length : 0;
    counts.favoritas = list.filter(function (c) { return S.favs[c.id]; }).length;
    counts.bloqueadas = blockedConvs().length;
    counts.arquivadas = S.convs.filter(function (c) { return S.arch[c.id] && !C.isBlocked(c); }).length;
    var defs = [["todas", "Todas"]].concat(S.caps.viewAll ? [["minhas", "Minhas"]] : []).concat([["naolidas", "Não lidas"], ["aguardando", "Aguardando"]])
      .concat(counts.favoritas || S.convFilter === "favoritas" ? [["favoritas", "Favoritas"]] : [])
      .concat(S.caps.viewAll ? [["fila", "Fila"]] : [])
      .concat(counts.arquivadas || S.convFilter === "arquivadas" ? [["arquivadas", "Arquivadas"]] : [])
      .concat(counts.bloqueadas || S.convFilter === "bloqueadas" ? [["bloqueadas", "Bloqueadas"]] : []);
    defs.forEach(function (d) {
      box.appendChild(h("button", { type: "button", class: "chip", "aria-pressed": S.convFilter === d[0] ? "true" : "false", onclick: function () { S.convFilter = d[0]; renderConvChips(); renderConvList(); } },
        d[1], counts[d[0]] ? h("span", { class: "n" }, counts[d[0]]) : null));
    });
  }
  function stateBox(title, text, btn) {
    return h("div", { class: "state-box" }, h("b", null, title), text, btn ? h("div", null, btn) : null);
  }
  function loadingLines(n) { var f = document.createDocumentFragment(); for (var i = 0; i < n; i++) f.appendChild(h("div", { class: "load-line" })); return f; }
  function retryBtn(fn) { return h("button", { class: "btn btn-azul btn-sm", type: "button", onclick: fn }, "Tentar de novo"); }

  function convItem(c) {
    var lead = convLead(c), title = C.convTitle(c, lead), wmin = C.waitingMinutes(c, now()), owner = ownerOf(c), stage = stageLabel(lead);
    var meta = [];
    if (stage) meta.push(tag(stage, "stage"));
    if (S.caps.viewAll && !C.isQueueConv(c)) meta.push(tag(owner ? (owner === S.me.id ? "Minha" : nameOf(owner, "Outro consultor")) : "Sem consultor", owner === S.me.id ? "mine" : ""));
    if (wmin != null) meta.push(tag("esperando há " + C.fmtDuration(wmin), C.waitLevel(wmin)));
    if (c.is_test) meta.push(tag("teste"));
    if (C.isBlocked(c)) meta.push(tag("bloqueado", "late"));
    var el = h("button", { type: "button", class: "list-item" + (S.chat.id === c.id ? " selected" : ""), "data-conv": c.id },
      avatar(title),
      h("span", { class: "li-main" },
        h("span", { class: "li-top" }, h("span", { class: "li-name" }, title, S.favs[c.id] ? h("span", { class: "fav-star", role: "img", "aria-label": "favorita" }, ic("star")) : null, S.pins[c.id] ? h("span", { class: "li-pin", role: "img", "aria-label": "fixada" }, ic("pin")) : null), h("span", { class: "li-time" + (c.unread ? " unread" : "") }, C.fmtListTime(c.last_message_at, now()))),
        h("span", { class: "li-prev" }, c.preview || "…"),
        meta.length ? h("span", { class: "li-meta" }, meta) : null),
      c.unread ? h("span", { class: "dot", role: "img", "aria-label": "não lida" }) : null);
    return swipeRow(c, el);
  }
  /* ---- arrastar a conversa para o lado: aparecem Fixar, Arquivar e Excluir ---- */
  var SWIPE_BTN = 72, SWIPE_W = SWIPE_BTN * 3, swipeSuppress = 0;
  function setSwipeOpen(row, id, open) {
    [].forEach.call(document.querySelectorAll("#convBody .swipe-row.open"), function (r) { if (r !== row) r.classList.remove("open"); });
    row.classList.toggle("open", !!open); row.querySelector(".list-item").style.transform = "";
    S.swipeOpen = open ? id : (S.swipeOpen === id ? null : S.swipeOpen);
  }
  function swipeRow(c, item) {
    var id = c.id, pinned = !!S.pins[id], arch = !!S.arch[id];
    function act(cls, label, icon, fn) { return h("button", { type: "button", class: "swipe-act " + cls, onclick: function (e) { e.stopPropagation(); setSwipeOpen(row, id, false); fn(); } }, ic(icon), label); }
    var row = h("div", { class: "swipe-row" + (S.swipeOpen === id ? " open" : ""), "data-row": id },
      h("div", { class: "swipe-actions" },
        act("pin", pinned ? "Desafixar" : "Fixar", "pin", function () { setPinned(id, !pinned); }),
        act("arch", arch ? "Desarquivar" : "Arquivar", "archive", function () { setArchived(id, !arch); }),
        act("del", "Excluir", "trash", function () { confirmSheet(c, "delete", true); })),
      item);
    item.onclick = function () {
      if (Date.now() < swipeSuppress) return;
      if (row.classList.contains("open")) { setSwipeOpen(row, id, false); return; }
      openChat(id);
    };
    var st = null;
    item.addEventListener("pointerdown", function (e) {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      st = { x: e.clientX, y: e.clientY, base: row.classList.contains("open") ? -SWIPE_W : 0, mode: "", pid: e.pointerId, now: 0 };
    });
    item.addEventListener("pointermove", function (e) {
      if (!st || e.pointerId !== st.pid) return;
      var dx = e.clientX - st.x, dy = e.clientY - st.y;
      if (!st.mode) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        if (Math.abs(dx) > Math.abs(dy) * 1.3) {
          st.mode = "h"; try { item.setPointerCapture(e.pointerId); } catch (x) { /* sem captura */ }
          [].forEach.call(document.querySelectorAll("#convBody .swipe-row.open"), function (r) { if (r !== row) r.classList.remove("open"); });
          row.classList.add("dragging");
        } else { st = null; return; }
      }
      st.now = Math.max(-SWIPE_W, Math.min(0, st.base + dx));
      item.style.transform = "translateX(" + st.now + "px)";
    });
    function end(e) {
      if (!st || e.pointerId !== st.pid) return;
      var s = st; st = null; if (s.mode !== "h") return;
      row.classList.remove("dragging"); swipeSuppress = Date.now() + 350;
      setSwipeOpen(row, id, e.type !== "pointercancel" && s.now < -SWIPE_W / 2);
    }
    item.addEventListener("pointerup", end); item.addEventListener("pointercancel", end);
    return row;
  }
  function renderConvList() {
    var body = $("convBody"), top = body.scrollTop; clear(body);
    if (S.convFilter === "fila" && S.caps.viewAll) { renderQueueInto(body); body.scrollTop = top; return; }
    if (!S.convsLoaded) { body.appendChild(S.convsError ? stateBox("Não consegui carregar as conversas", "Confira a conexão e tente de novo.", retryBtn(function () { refreshConvs({ manual: true }).catch(function () {}); })) : loadingLines(5)); return; }
    var items = C.filterConvs(S.convs, { filter: S.convFilter, q: S.convQuery, leadsById: S.leadsById, meId: S.me.id, favs: S.favs, arch: S.arch, pins: S.pins });
    if (!items.length) {
      var searching = !!S.convQuery.trim(), filtered = S.convFilter !== "todas";
      body.appendChild(searching ? stateBox("Nada encontrado", "Nenhuma conversa combina com a busca.")
        : S.convFilter === "favoritas" ? stateBox("Nenhuma favorita", "Abra uma conversa, toque nos três pontos e escolha “Favoritar”.")
        : S.convFilter === "arquivadas" ? stateBox("Nenhuma conversa arquivada", "Arraste uma conversa para o lado e toque em Arquivar. Quando o cliente escrever, ela volta para a lista.")
        : S.convFilter === "bloqueadas" ? stateBox("Nenhum contato bloqueado", "Contatos bloqueados ficam aqui e podem ser desbloqueados.")
        : filtered ? stateBox("Nenhuma conversa aqui", "Troque o filtro para ver as outras.")
        : S.caps.viewAll ? stateBox("Nenhuma conversa ainda", "Quando um cliente chamar no WhatsApp oficial, a conversa aparece aqui.")
        : stateBox("Nenhuma conversa atribuída a você", "Quando a gestão passar um lead para você, ele aparece aqui, já com o histórico."));
    } else items.forEach(function (c) { body.appendChild(convItem(c)); });
    body.scrollTop = top;
  }

  /* ---------------- mensagens ---------------- */
  function msgSender(m) { return nameOf(m.sent_by, "Peregrinos"); }
  function msgMenuBtn(m) {
    if (!C.canDeleteMsg(m, S.me.id, S.caps.role)) return null;
    return h("button", { type: "button", class: "msg-menu", "aria-label": "Opções da mensagem", onclick: function (e) { e.stopPropagation(); openMsgMenu(m); } }, ic("down"));
  }
  function bubble(m) {
    var when = C.fmtClock(m.created_at);
    if (C.isDeletedMsg(m)) {
      var gone = m.direction === "note" ? "Nota apagada" : "Mensagem apagada";
      return h("div", { class: m.direction === "note" ? "note-msg gone" : "bubble gone " + (m.direction === "out" ? "out" : "in") }, ic("ban"), gone + " · " + when);
    }
    var el = bubbleLive(m), can = C.canDeleteMsg(m, S.me.id, S.caps.role);
    if (can) el.addEventListener("contextmenu", function (e) { e.preventDefault(); openMsgMenu(m); });
    return el;
  }
  function bubbleLive(m) {
    var when = C.fmtClock(m.created_at);
    if (m.direction === "note") return h("div", { class: "note-msg" }, msgMenuBtn(m), h("small", null, "Nota interna · " + nameOf(m.sent_by, "equipe") + " · " + when), m.body);
    var out = m.direction === "out", tk = C.tickFor(m);
    return h("div", { class: "bubble " + (out ? "out" : "in") },
      msgMenuBtn(m),
      out ? h("span", { class: "sender" }, msgSender(m) + " · Peregrinos") : null,
      m.media_path ? mediaBlock(m) : (m.body || "[" + (m.msg_type || "mensagem") + "]"),
      h("span", { class: "meta" }, when, tk.mark ? h("span", { class: tk.read ? "read" : tk.failed ? "failed" : "", title: tk.label, "aria-label": tk.label }, tk.mark) : null));
  }
  function renderMessages(initial, grew) {
    var box = $("messages"), ch = S.chat;
    var nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 90, prevTop = box.scrollTop;
    clear(box);
    if (ch.error && !ch.msgs.length) { box.appendChild(h("div", { class: "messages-empty" }, "Não consegui carregar as mensagens.", h("div", null, retryBtn(function () { refreshMessages(true); })))); return; }
    if (!ch.loaded) { box.appendChild(loadingLines(3)); return; }
    if (!ch.msgs.length) { box.appendChild(h("div", { class: "messages-empty" }, "Ainda não há mensagens nesta conversa.")); return; }
    C.groupByDay(ch.msgs, now()).forEach(function (it) {
      box.appendChild(it.type === "day" ? h("div", { class: "day-sep" }, it.label) : bubble(it.msg));
    });
    if (initial || ch.stick || nearBottom) { box.scrollTop = box.scrollHeight; ch.newBelow = false; }
    else { box.scrollTop = prevTop; if (grew) ch.newBelow = true; }
    $("jumpBottom").hidden = !ch.newBelow;
    hydrateMedia();
  }
  function refreshMessages(initial) {
    var id = S.chat.id, tok = S.chat.token; if (!id) return Promise.resolve();
    if (String(id).indexOf("lead:") === 0) { S.chat.msgs = []; S.chat.loaded = true; S.chat.error = false; if (initial) renderMessages(true); return Promise.resolve(); }
    return must(supabase.from("wa_messages").select("id,direction,body,msg_type,status,sent_by,created_at,media_path,media_mime,media_name,media_size,deleted_at").eq("conversation_id", id)
      .order("created_at", { ascending: false }).limit(MSG_LIMIT), "mensagens").then(function (rows) {
      if (S.chat.token !== tok) return;
      rows = (rows || []).slice().reverse();
      var sig = rows.map(function (m) { return m.id + m.status + (m.deleted_at ? "x" : "") + (m.media_path ? "m" : ""); }).join("|"), grew = rows.length > S.chat.msgs.length;
      S.chat.loaded = true; S.chat.error = false;
      if (initial || sig !== S.chat.sig) {
        S.chat.msgs = rows; S.chat.sig = sig; renderMessages(initial, grew);
        var last = rows[rows.length - 1];
        if (!initial && grew && last && last.direction === "in") markRead(id, true);
      }
    }).catch(function (e) {
      if (S.chat.token !== tok) return;
      logErr("mensagens", e);
      if (initial) { S.chat.error = true; S.chat.loaded = true; renderMessages(true); }
    });
  }
  function markRead(id, force) {
    var c = findConv(id); if (!c || (!c.unread && !force)) return;
    var owner = ownerOf(c); if (owner && owner !== S.me.id) return;   /* só quem é dono (ou a fila) marca como lida */
    c.unread = false; renderConvList(); renderConvChips(); updateBadges();
    supabase.rpc("wa_mark_read", { p_conv: id }).then(function (r) { if (r && r.error) logErr("marcar como lida", r.error); });
  }

  /* ---------------- conversa aberta ---------------- */
  function chatTitle(c) { return C.convTitle(c, convLead(c)); }
  /* por que não dá para responder agora ("" se dá). Quem decide de verdade é o banco (wa_enqueue_outbound); aqui é só para avisar antes. */
  function replyBlock(c) {
    if (isVirtual(c)) return "sem_conversa";
    if (C.isBlocked(c)) return "bloqueado";
    if (!CHAT_INTERNO || (S.waConfigured === false && !(c && c.is_test))) return "nao_configurado";   /* conversa de teste não usa a Meta */
    if (c && !C.janelaAberta(c.last_inbound_at, Date.now())) return "fora_da_janela";
    return "";
  }
  function renderChatHead() {
    var c = findConv(S.chat.id); if (!c) return;
    var lead = convLead(c), title = chatTitle(c), owner = ownerOf(c), queue = C.isQueueConv(c);
    var a = $("chatAvatar"); a.textContent = C.initials(title); a.style.background = C.colorFor(title);
    $("chatName").textContent = title;
    var sub = [C.fmtPhone(c.phone), stageLabel(lead)];
    if (S.caps.viewAll) sub.push(queue ? "sem consultor" : (owner ? (owner === S.me.id ? "com você" : "com " + nameOf(owner, "outro consultor")) : ""));
    $("chatSub").textContent = sub.filter(Boolean).join(" · ");
    $("chatAssign").hidden = !(queue && S.caps.assign);
    var note = $("chatNote");
    if (isVirtual(c)) { note.hidden = false; note.className = "chat-note warn"; note.textContent = C.erroEnvio("sem_conversa"); }
    else if (!CHAT_INTERNO) { note.hidden = false; note.className = "chat-note warn"; note.textContent = "O envio pelo número oficial do WhatsApp ainda não está ligado. Por enquanto você lê, anota e agenda follow-up."; }
    else { var bloqueio = replyBlock(c); note.hidden = !bloqueio; note.className = "chat-note warn"; note.textContent = bloqueio ? C.erroEnvio(bloqueio) : ""; }
    $("chatMenu").hidden = isVirtual(c);
    if (!note.hidden && C.isBlocked(c)) {
      note.appendChild(h("button", { class: "btn btn-sm chat-note-btn", type: "button", onclick: function () { setBlocked(c.id, false); } }, "Desbloquear"));
    } else if (!note.hidden && podeUsarModelo(c, replyBlock(c))) {
      note.appendChild(h("button", { class: "btn btn-sm chat-note-btn", type: "button", onclick: function () { openTemplateSheet(); } }, "Usar modelo"));
    }
  }
  /* ---------------- favoritar, bloquear e excluir ---------------- */
  function actionFail(what, e) {
    logErr(what, e); var raw = (e && ((e.detail && e.detail.message) || e.message)) || "";
    toast(raw.indexOf("sem_acesso") >= 0 ? C.erroEnvio("sem_acesso") : raw.indexOf("sem_login") >= 0 ? C.erroEnvio("sem_login") : "Não consegui concluir. Confira a conexão e tente de novo.", { error: true });
  }
  function toggleFavorite(id) {
    var on = !S.favs[id];
    if (on) S.favs[id] = true; else delete S.favs[id];
    renderConvChips(); renderConvList();
    toast(on ? "Conversa favoritada." : "Removida das favoritas.");
    Promise.resolve(supabase.rpc("wa_set_favorite", { p_conv: id, p_on: on })).then(function (r) { if (r && r.error) throw fail("favoritar", r.error); }).catch(function (e) {
      if (on) delete S.favs[id]; else S.favs[id] = true;
      renderConvChips(); renderConvList(); actionFail("favoritar", e);
    });
  }
  function setPref(id, rpcName, key, map, on, okMsg, offMsg) {
    var was = !!map[id];
    if (on) map[id] = true; else delete map[id];
    renderConvChips(); renderConvList(); updateBadges();
    toast(on ? okMsg : offMsg);
    var args = { p_conv: id, p_on: on };
    Promise.resolve(supabase.rpc(rpcName, args)).then(function (r) { if (r && r.error) throw fail(key, r.error); }).catch(function (e) {
      if (was) map[id] = true; else delete map[id];
      renderConvChips(); renderConvList(); updateBadges(); actionFail(key, e);
    });
  }
  /* ---- apagar mensagem enviada (só no CRM; a Meta não deixa apagar para o cliente) ---- */
  function openMsgMenu(m) {
    openSheet({ key: "msgmenu", title: "Mensagem", sub: m.direction === "note" ? "Nota interna" : "Enviada por " + msgSender(m), render: function (body) {
      body.appendChild(h("div", { class: "sheet-section" },
        h("button", { class: "btn btn-block menu-act danger", type: "button", onclick: function () { confirmDeleteMsg(m); } }, ic("trash"), m.direction === "note" ? "Apagar nota" : "Apagar mensagem")));
    } });
  }
  function confirmDeleteMsg(m) {
    var note = m.direction === "note";
    openSheet({ key: "msgdel", title: note ? "Apagar esta nota?" : "Apagar esta mensagem?", sub: msgSender(m), back: function () { openMsgMenu(m); }, render: function (body) {
      body.appendChild(h("p", { class: "confirm-text" }, note
        ? "A nota some da conversa para toda a equipe."
        : "Ela some da conversa aqui no CRM, para toda a equipe. O cliente continua vendo a mensagem no WhatsApp dele: a Meta não permite apagar para o cliente."));
      body.appendChild(h("div", { class: "sheet-section" },
        h("button", { class: "btn btn-block btn-danger", type: "button", onclick: function () { deleteMsg(m); } }, note ? "Apagar nota" : "Apagar mensagem"),
        h("button", { class: "btn btn-block", type: "button", onclick: function () { openMsgMenu(m); } }, "Cancelar")));
    } });
  }
  function deleteMsg(m) {
    closeSheet();
    var was = m.deleted_at;
    m.deleted_at = new Date().toISOString(); S.chat.sig = ""; renderMessages(false, false);
    Promise.resolve(supabase.rpc("wa_delete_message", { p_msg: m.id })).then(function (r) { if (r && r.error) throw fail("apagar", r.error); }).then(function () {
      toast(m.direction === "note" ? "Nota apagada." : "Mensagem apagada.");
      refreshConvs().catch(function () {});
    }).catch(function (e) {
      m.deleted_at = was || null; S.chat.sig = ""; renderMessages(false, false);
      logErr("apagar mensagem", e); var raw = (e && ((e.detail && e.detail.message) || e.message)) || "", code = ["mensagem_do_cliente", "sem_permissao", "enviando_agora", "sem_acesso", "sem_login", "mensagem_inexistente"].filter(function (k) { return raw.indexOf(k) >= 0; })[0];
      toast(code ? C.erroEnvio(code) : "Não consegui apagar. Confira a conexão e tente de novo.", { error: true });
    });
  }
  function setPinned(id, on) { setPref(id, "wa_set_pinned", "fixar", S.pins, on, "Conversa fixada no topo.", "Conversa desafixada."); }
  function setArchived(id, on) { setPref(id, "wa_set_archived", "arquivar", S.arch, on, "Conversa arquivada. Se o cliente escrever, ela volta para a lista.", "Conversa de volta à lista."); }
  function setBlocked(id, on) {
    var c = findConv(id); if (!c) return Promise.resolve();
    return Promise.resolve(supabase.rpc("wa_set_blocked", { p_conv: id, p_on: on })).then(function (r) { if (r && r.error) throw fail("bloquear", r.error); }).then(function () {
      c.blocked_at = on ? new Date().toISOString() : null; if (on) c.unread = false;
      if (on && S.convFilter !== "bloqueadas" && S.chat.id === id) { /* segue na conversa aberta; ela só sai de "Todas" */ }
      renderChatHead(); setMode(S.chat.mode); renderConvChips(); renderConvList(); updateBadges();
      toast(on ? "Contato bloqueado. Ninguém da equipe consegue responder até desbloquear." : "Contato desbloqueado.");
    }).catch(function (e) { actionFail("bloquear", e); });
  }
  function afterRemoved(id, msg) {
    S.convs = S.convs.filter(function (c) { return c.id !== id; }); delete S.favs[id]; delete S.drafts[id];
    closeSheet(); if (S.chat.id === id) setTimeout(function () { if (S.chat.id === id) closeChat(); }, 120);   /* espera a folha fechar (no celular ela mexe no histórico) */
    renderConvChips(); renderConvList(); renderQueue(); updateBadges();
    toast(msg, { ms: 5000 });
  }
  function deleteConv(id) {
    return Promise.resolve(supabase.rpc("wa_delete_conv", { p_conv: id })).then(function (r) { if (r && r.error) throw fail("excluir", r.error); }).then(function () {
      afterRemoved(id, "Conversa excluída. Se o cliente escrever de novo, ela volta.");
    }).catch(function (e) { actionFail("excluir", e); });
  }
  /* ADM: apaga a conversa de vez (mensagens, notas e arquivos). Primeiro os arquivos, pela API do Storage; só se todos saírem é que o banco apaga a conversa. */
  function mediaPathsOf(id) {
    var out = [];
    function page(from) {
      return must(supabase.from("wa_messages").select("media_path").eq("conversation_id", id).not("media_path", "is", null).range(from, from + 999), "arquivos").then(function (rows) {
        (rows || []).forEach(function (r) { if (r.media_path) out.push(r.media_path); });
        return rows && rows.length === 1000 ? page(from + 1000) : out;
      });
    }
    return page(0);
  }
  function deleteForever(id, btn) {
    if (!S.caps.deleteForever || S.busy["forever:" + id]) return Promise.resolve();
    S.busy["forever:" + id] = true; if (btn) { btn.disabled = true; btn.textContent = "Apagando…"; }
    return mediaPathsOf(id).then(function (paths) {
      return chunks(paths, 100).reduce(function (p, part) {
        return p.then(function () { return Promise.resolve(supabase.storage.from(MEDIA_BUCKET).remove(part)).then(function (r) { if (r && r.error) throw fail("apagar arquivos", r.error); }); });
      }, Promise.resolve());
    }).then(function () { return supabase.rpc("wa_delete_forever", { p_conv: id }); })
      .then(function (r) { if (r && r.error) throw fail("apagar de vez", r.error); })
      .then(function () { afterRemoved(id, "Conversa apagada definitivamente."); })
      .catch(function (e) { if (btn) { btn.disabled = false; btn.textContent = "Sim, apagar para sempre"; } actionFail("apagar de vez", e); })
      .then(function () { delete S.busy["forever:" + id]; });
  }
  function openChatMenu() {
    var c = findConv(S.chat.id); if (!c || isVirtual(c)) return;
    openSheet({ key: "chatmenu", title: chatTitle(c), sub: C.fmtPhone(c.phone), render: function (body) {
      var fav = !!S.favs[c.id], blk = C.isBlocked(c), pin = !!S.pins[c.id], arq = !!S.arch[c.id];
      body.appendChild(h("div", { class: "sheet-section" },
        h("button", { class: "btn btn-block menu-act", type: "button", onclick: function () { closeSheet(); toggleFavorite(c.id); } }, ic("star"), fav ? "Remover das favoritas" : "Favoritar"),
        h("button", { class: "btn btn-block menu-act", type: "button", onclick: function () { closeSheet(); setPinned(c.id, !pin); } }, ic("pin"), pin ? "Desafixar conversa" : "Fixar conversa"),
        h("button", { class: "btn btn-block menu-act", type: "button", onclick: function () { closeSheet(); setArchived(c.id, !arq); } }, ic("archive"), arq ? "Desarquivar conversa" : "Arquivar conversa"),
        h("button", { class: "btn btn-block menu-act", type: "button", onclick: function () { if (blk) { closeSheet(); setBlocked(c.id, false); } else confirmSheet(c, "block"); } }, ic("ban"), blk ? "Desbloquear contato" : "Bloquear contato"),
        h("button", { class: "btn btn-block menu-act danger", type: "button", onclick: function () { confirmSheet(c, "delete"); } }, ic("trash"), "Excluir conversa")));
    } });
  }
  function confirmForever(c, fromSwipe) {
    openSheet({ key: "chatmenu-forever", title: "Apagar para sempre?", sub: chatTitle(c), back: function () { confirmSheet(c, "delete", fromSwipe); }, render: function (body) {
      body.appendChild(h("p", { class: "confirm-text" }, "Isto NÃO tem volta. Somem todas as mensagens, notas internas, áudios, fotos e arquivos desta conversa, para você e para a equipe. O lead e o registro do anúncio de origem continuam no CRM."));
      var go = h("button", { class: "btn btn-block btn-danger", type: "button", onclick: function () { deleteForever(c.id, go); } }, "Sim, apagar para sempre");
      body.appendChild(h("div", { class: "sheet-section" }, go, h("button", { class: "btn btn-block", type: "button", onclick: function () { confirmSheet(c, "delete", fromSwipe); } }, "Voltar")));
    } });
  }
  function confirmSheet(c, what, fromSwipe) {
    var del = what === "delete";
    openSheet({ key: "chatmenu-" + what, title: del ? "Excluir esta conversa?" : "Bloquear este contato?", sub: chatTitle(c), back: fromSwipe ? null : function () { openChatMenu(); }, render: function (body) {
      body.appendChild(h("p", { class: "confirm-text" }, del
        ? "Ela some da sua lista e da dos colegas. O histórico fica guardado no CRM e, se o cliente escrever de novo, a conversa volta." + (S.caps.deleteForever ? " Como ADM, você também pode apagar de vez." : "")
        : "Ninguém da equipe consegue responder nem mandar modelo para este contato. O que ele escrever continua sendo guardado, mas sem aviso. Você pode desbloquear quando quiser."));
      body.appendChild(h("div", { class: "sheet-section" },
        h("button", { class: "btn btn-block " + (del ? "btn-danger" : "btn-primary"), type: "button", onclick: function () { if (del) deleteConv(c.id); else { closeSheet(); setBlocked(c.id, true); } } }, del ? "Excluir conversa" : "Bloquear contato"),
        del && S.caps.deleteForever ? h("button", { class: "btn btn-block menu-act danger", type: "button", onclick: function () { confirmForever(c, fromSwipe); } }, ic("trash"), "Excluir definitivamente…") : null,
        h("button", { class: "btn btn-block", type: "button", onclick: function () { if (fromSwipe) closeSheet(); else openChatMenu(); } }, "Cancelar")));
    } });
  }
  /* modelo (template aprovado pela Meta): único jeito de puxar conversa com lead que não escreveu ou de voltar depois de 24 h */
  function podeUsarModelo(c, bloqueio) {
    if (!CHAT_INTERNO || !c) return false;
    if (S.waConfigured === false && !c.is_test) return false;
    return isVirtual(c) || bloqueio === "fora_da_janela";
  }
  function loadTemplates() {
    return must(supabase.from("wa_templates").select("name,label,uso,body,param_labels,meta_status,language,ordem").order("ordem"), "modelos").then(function (rows) {
      S.templates = rows || [];
    }, function (e) { logErr("modelos", e); });
  }
  function openTemplateSheet() {
    var c = findConv(S.chat.id); if (!c) return;
    openSheet({ key: "template", title: "Usar um modelo", sub: "A Meta só deixa iniciar a conversa com um modelo aprovado.", render: function (body) { renderTemplateList(body, c); } });
  }
  function renderTemplateList(body, c) {
    clear(body);
    var list = S.templates.filter(function (t) { return t.meta_status === "aprovado" || c.is_test; });
    if (!list.length) { body.appendChild(stateBox("Nenhum modelo aprovado ainda", "Os modelos de primeiro contato estão em aprovação na Meta. Quando forem aprovados, aparecem aqui.")); return; }
    var box = h("div", { class: "assign-list" });
    list.forEach(function (t) {
      box.appendChild(h("button", { class: "assign-opt", type: "button", onclick: function () { renderTemplateForm(body, c, t); } },
        h("span", null, h("b", null, t.label, t.meta_status !== "aprovado" ? tag("só teste") : null), h("span", null, t.uso))));
    });
    body.appendChild(box);
  }
  function renderTemplateForm(body, c, t) {
    clear(body);
    var lead = convLead(c), meName = C.firstName(S.me && S.me.name);
    var guess = C.firstName(lead ? lead.name : c.contact_name);
    var values = [guess, meName], inputs = [], preview = h("div", { class: "tpl-preview", "aria-live": "polite" }), err = h("div", { class: "form-alert error", role: "alert", hidden: true });
    function refresh() { values = inputs.map(function (i) { return i.value; }); preview.textContent = C.fillTemplate(t.body, values); }
    body.appendChild(h("p", { class: "hint tpl-hint" }, "Confira o texto e os nomes. É exatamente isto que o cliente vai receber."));
    t.param_labels.forEach(function (label, i) {
      var inp = h("input", { type: "text", id: "tplP" + i, maxlength: "60", autocomplete: "off", value: values[i] || "" }); inp.value = values[i] || "";
      inp.addEventListener("input", refresh); inputs.push(inp);
      body.appendChild(h("div", { class: "field" }, h("label", { for: "tplP" + i }, label), inp));
    });
    body.appendChild(h("div", { class: "field" }, h("span", { class: "field-label" }, "Prévia"), preview));
    body.appendChild(err);
    var send = h("button", { class: "btn btn-primary btn-block", type: "button" }, "Enviar modelo");
    send.addEventListener("click", function () {
      refresh(); err.hidden = true;
      if (!C.templateParamsOk(values, t.param_labels)) { err.textContent = C.erroEnvio("parametros_invalidos"); err.hidden = false; return; }
      send.disabled = true;
      enviarModelo(c, t, values).then(function (ok) { if (!ok) send.disabled = false; });
    });
    body.appendChild(send);
    body.appendChild(h("button", { class: "btn btn-block", type: "button", onclick: function () { renderTemplateList(body, c); } }, "Escolher outro modelo"));
    refresh();
  }
  function enviarModelo(c, t, values) {
    var pedido = { action: "template", template: t.name, params: values.map(C.cleanTemplateParam) };
    if (isVirtual(c)) {
      if (!/^[0-9]{6,15}$/.test(c.phone || "")) { toast(C.erroEnvio("telefone_invalido"), { error: true, ms: 6000 }); return Promise.resolve(false); }
      pedido.lead_id = c.lead_id; pedido.phone = c.phone;
    } else pedido.conversation_id = c.id;
    if (S.sending[c.id]) return Promise.resolve(false);
    S.sending[c.id] = true;
    var leadId = c.lead_id, virt = isVirtual(c);
    return supabase.functions.invoke("wa-send", { body: pedido }).then(function (r) {
      if (r.error) return codigoDoErro(r.error).then(function (codigo) { toast(C.erroEnvio(codigo), { error: true, ms: 6000 }); return false; });
      var convId = r.data && r.data.conversation_id;
      toast("Modelo enviado.");
      closeSheet({ noFocus: true });
      if (leadId) markContacted(leadId);
      return refreshConvs({ silent: true }).catch(function () {}).then(function () {
        if (virt && convId && S.chat.id === c.id) { delete S.virt[c.id]; openChat(convId); }
        else if (S.chat.id === c.id) { S.chat.stick = true; refreshMessages(false).catch(function () {}); }
        return true;
      });
    }).catch(function (err) { logErr("modelo", err); toast(C.erroEnvio("rede"), { error: true, ms: 6000 }); return false; })
      .then(function (ok) { S.sending[c.id] = false; return ok; });
  }
  function openChat(id) {
    var c = findConv(id); if (!c) return Promise.resolve();
    saveDraft(); cancelRecording(); closeEmoji(false);
    var narrow = isNarrow(), wasOpen = !!S.chat.id;
    S.chat = { id: id, token: S.chat.token + 1, msgs: [], sig: "", loaded: false, error: false, mode: "reply", stick: true, newBelow: false };
    $("chat").hidden = false; $("detailEmpty").hidden = true; document.body.classList.add("chat-open");
    if (narrow && !wasOpen) {
      if (history.state && history.state.s) history.replaceState({ c: 1 }, ""); else history.pushState({ c: 1 }, "");
    }
    renderChatHead(); setMode("reply"); $("composerInput").value = S.drafts[id] || ""; autosize();
    $("jumpBottom").hidden = true; renderQuickBar(); renderMessages(true); renderConvList();
    var p = refreshMessages(true); markRead(id);
    return p;
  }
  function saveDraft() { var id = S.chat.id; if (id && S.chat.mode === "reply") S.drafts[id] = $("composerInput").value; }
  function closeChat() {
    if (!S.chat.id) return;
    if (isNarrow() && history.state && history.state.c) { history.back(); return; }
    doCloseChat();
  }
  function doCloseChat() {
    saveDraft(); cancelRecording(); closeEmoji(false); S.chat.id = null; S.chat.token++;
    $("chat").hidden = true; $("detailEmpty").hidden = false; document.body.classList.remove("chat-open");
    renderConvList();
  }
  function setMode(mode) {
    S.chat.mode = mode; var note = mode === "note", comp = $("composer"), t = $("noteToggle"), send = $("sendBtn");
    comp.classList.toggle("is-note", note); t.setAttribute("aria-pressed", note ? "true" : "false");
    $("composerInput").placeholder = note ? "Nota interna (o cliente não vê)…" : "Escreva como Peregrinos…";
    $("composerInput").setAttribute("aria-label", note ? "Nota interna" : "Mensagem para o cliente");
    send.setAttribute("aria-label", note ? "Salvar nota interna" : "Enviar mensagem");
    send.setAttribute("aria-disabled", !note && replyBlock(findConv(S.chat.id)) ? "true" : "false");
    send.replaceChild(ic(note ? "check" : "send"), send.firstChild);
    renderTray();
  }

  /* ---------------- anexos: ver o que chegou/foi enviado ---------------- */
  var MEDIA_BUCKET = "wa-media", URL_TTL_MS = 3300 * 1000;
  function mediaBlock(m) {
    var kind = C.mediaKindOf(m), cap = C.mediaCaption(m), mp = m.media_path, box;
    if (kind === "image") {
      box = h("button", { type: "button", class: "media-img", "aria-label": "Abrir imagem", onclick: function () { openViewer(mp, cap); } },
        h("img", { alt: cap || "Imagem", "data-mp": mp, decoding: "async" }));
    } else if (kind === "video") box = h("video", { controls: true, preload: "metadata", playsinline: true, "data-mp": mp });
    else if (kind === "audio") box = audioPlayer(mp);
    else box = h("a", { class: "media-doc", target: "_blank", rel: "noopener", "data-mp": mp, "data-href": "1", download: m.media_name || "arquivo" },
      ic("file"), h("span", null, h("span", { class: "md-name" }, m.media_name || "Documento"), h("small", null, C.fmtSize(m.media_size))));
    return h("div", { class: "media media-" + kind }, box, cap ? h("div", { class: "media-cap" }, cap) : null);
  }
  function signedUrls(paths) {
    var now = Date.now(), need = paths.filter(function (p, i) { var c = S.mediaUrls[p]; return paths.indexOf(p) === i && !(c && c.exp > now); });
    if (!need.length) return Promise.resolve();
    return supabase.storage.from(MEDIA_BUCKET).createSignedUrls(need, 3600).then(function (r) {
      if (r.error) throw r.error;
      (r.data || []).forEach(function (d) { if (d && d.signedUrl && d.path) S.mediaUrls[d.path] = { url: d.signedUrl, exp: Date.now() + URL_TTL_MS }; });
    });
  }
  function applyMediaUrl(el) {
    var c = S.mediaUrls[el.getAttribute("data-mp")]; if (!c) return false;
    if (el.classList.contains("wa-audio")) { audioSetSrc(el.getAttribute("data-mp"), c.url); return true; }
    if (el.getAttribute("data-href")) el.setAttribute("href", c.url);
    else if (el.getAttribute("src") !== c.url) el.setAttribute("src", c.url);
    if (el.tagName === "IMG" && !el._hooked) {
      el._hooked = true;
      el.addEventListener("load", function () { if (S.chat.stick) { var b = $("messages"); b.scrollTop = b.scrollHeight; } });
    }
    return true;
  }
  /* depois de desenhar as mensagens: preenche src/href com links temporários (privados) do Storage */
  function hydrateMedia() {
    var els = Array.prototype.slice.call($("messages").querySelectorAll("[data-mp]"));
    if (!els.length) return;
    var missing = els.filter(function (el) { return !applyMediaUrl(el); });
    if (!missing.length) return;
    var tok = S.chat.token;
    signedUrls(missing.map(function (el) { return el.getAttribute("data-mp"); })).then(function () {
      if (S.chat.token !== tok) return;
      missing.forEach(function (el) {
        if (!applyMediaUrl(el) && el.parentNode && !el.parentNode.querySelector(".media-off")) el.parentNode.appendChild(h("div", { class: "media-off" }, "Arquivo indisponível no momento."));
      });
    }).catch(function (e) { logErr("links dos anexos", e); });
  }
  function openViewer(path, cap) {
    signedUrls([path]).then(function () {
      var c = S.mediaUrls[path]; if (!c) { toast("Não consegui abrir a imagem.", { error: true }); return; }
      $("imgViewerImg").src = c.url; $("imgViewerImg").alt = cap || "Imagem";
      $("imgViewerOpen").href = c.url; $("imgViewer").hidden = false; $("imgViewerClose").focus();
    }).catch(function (e) { logErr("abrir imagem", e); toast("Não consegui abrir a imagem.", { error: true }); });
  }
  function closeViewer() { $("imgViewer").hidden = true; $("imgViewerImg").removeAttribute("src"); }

  /* ---------------- player de áudio (visual do WhatsApp) ----------------
     O <audio> de verdade fica guardado em audioPool (fora da tela): a conversa é redesenhada a cada mensagem nova,
     mas o áudio que está tocando continua tocando; o desenho só se religa a ele. */
  var audioPool = {}, audioNow = null, AUDIO_SPEEDS = [1, 1.5, 2], WAVE_BARS = 36, fallbackFila = Promise.resolve();
  function fmtDur(sec) { sec = isFinite(sec) && sec > 0 ? Math.round(sec) : 0; return Math.floor(sec / 60) + ":" + (sec % 60 < 10 ? "0" : "") + (sec % 60); }
  /* barras da "onda": sempre as mesmas para o mesmo áudio (desenho só decorativo, parecido com a voz) */
  function waveHeights(seed, n) {
    var a = 1779033703, i, out = [];
    for (i = 0; i < seed.length; i++) { a = Math.imul(a ^ seed.charCodeAt(i), 3432918353); a = (a << 13) | (a >>> 19); }
    var rnd = function () { a = Math.imul(a ^ (a >>> 16), 2246822507); a = Math.imul(a ^ (a >>> 13), 3266489909); a ^= a >>> 16; return (a >>> 0) / 4294967296; };
    var prev = 0.5;
    for (i = 0; i < n; i++) { prev = 0.55 * prev + 0.45 * rnd(); out.push(0.18 + 0.82 * Math.pow(Math.min(1, prev * 1.5), 1.2)); }
    return out;
  }
  function audioEntry(mp) {
    var e = audioPool[mp]; if (e) return e;
    var el = new Audio(); el.preload = "metadata";
    e = audioPool[mp] = { mp: mp, el: el, ui: null, dur: NaN, speed: 1, url: "", erros: 0, falhou: false };
    var sync = function () { if (e.ui) e.ui.sync(); };
    var duracao = function () {
      var d = el.duration;
      if (d === Infinity && !e.hack) { e.hack = true; try { el.currentTime = 1e7; } catch (x) { /* sem busca */ } return; }   /* OGG/MP4 sem duração no cabeçalho: ir ao fim faz o navegador descobrir */
      if (isFinite(d) && d > 0) { e.dur = d; if (e.hack && el.currentTime > 1) { e.hack = false; try { el.currentTime = 0; } catch (x) { /* ok */ } } }
      sync();
    };
    el.addEventListener("loadedmetadata", duracao); el.addEventListener("durationchange", duracao);
    el.addEventListener("timeupdate", function () { if (e.hack) { duracao(); return; } sync(); });
    el.addEventListener("play", sync); el.addEventListener("pause", sync);
    el.addEventListener("ended", function () { try { el.currentTime = 0; } catch (x) { /* ok */ } if (audioNow === e) audioNow = null; sync(); });
    el.addEventListener("error", function () { audioErro(e); });
    return e;
  }
  /* erro ao carregar: 1º tenta um link novo (o antigo pode ter vencido); 2º converte para WAV no aparelho (ex.: Safari não toca OGG/Opus) */
  function audioErro(e) {
    e.erros++;
    if (e.convertido) { e.falhou = true; if (e.ui) e.ui.sync(); return; }
    if (e.erros === 1) {
      delete S.mediaUrls[e.mp];
      signedUrls([e.mp]).then(function () { var c = S.mediaUrls[e.mp]; if (c && c.url !== e.url) { e.url = c.url; e.el.src = c.url; } else audioErro(e); }).catch(function () { audioErro(e); });
      return;
    }
    if (!window.Audios || !e.url) { e.falhou = true; if (e.ui) e.ui.sync(); return; }
    fallbackFila = fallbackFila.then(function () {
      return window.Audios.tocavel(e.url).then(function (t) { e.convertido = true; e.dur = t.duracao; e.el.src = t.url; }, function (x) { logErr("tocar áudio", x); e.falhou = true; });
    }).then(function () { if (e.ui) e.ui.sync(); });
  }
  function audioSetSrc(mp, url) {
    var e = audioEntry(mp);
    if (e.url || e.convertido) return;       /* já tem endereço: não troca no meio do caminho */
    e.url = url; e.el.src = url;
  }
  function audioToggle(e) {
    if (e.falhou) return;
    if (!e.el.src) { toast("O áudio ainda está carregando. Toque de novo em um instante.", { ms: 2500 }); return; }
    if (!e.el.paused) { e.el.pause(); return; }
    if (audioNow && audioNow !== e) audioNow.el.pause();
    audioNow = e; e.el.playbackRate = e.speed;
    var p = e.el.play();
    if (p && p.catch) p.catch(function (err) { if (err && err.name !== "AbortError") logErr("tocar áudio", err); });
  }
  function audioPlayer(mp) {
    var e = audioEntry(mp), bars = [], heights = waveHeights(mp, WAVE_BARS);
    var play = h("button", { type: "button", class: "wa-play", "aria-label": "Tocar áudio" }, ic("play"));
    var wave = h("div", { class: "wa-wave", role: "slider", tabindex: "0", "aria-label": "Posição do áudio", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": "0" });
    heights.forEach(function (v) { var b = h("span", { class: "wa-bar" }); b.style.height = Math.round(v * 100) + "%"; bars.push(b); wave.appendChild(b); });
    var dot = h("span", { class: "wa-dot" }); wave.appendChild(dot);
    var time = h("span", { class: "wa-time" }, fmtDur(e.dur));
    var speed = h("button", { type: "button", class: "wa-speed", hidden: true, "aria-label": "Velocidade da reprodução" }, "1×");
    var root = h("div", { class: "wa-audio", "data-mp": mp }, play, wave, h("div", { class: "wa-foot" }, time, speed));
    var ui = e.ui = {
      sync: function () {
        var el = e.el, dur = isFinite(e.dur) && e.dur > 0 ? e.dur : (isFinite(el.duration) ? el.duration : 0), cur = el.currentTime || 0, tocando = !el.paused && !el.ended;
        var p = dur ? Math.min(1, cur / dur) : 0, ate = Math.round(p * bars.length);
        bars.forEach(function (b, i) { b.classList.toggle("on", i < ate); });
        dot.style.left = (p * 100) + "%";
        wave.setAttribute("aria-valuenow", String(Math.round(p * 100)));
        root.classList.toggle("is-playing", tocando); root.classList.toggle("is-failed", !!e.falhou);
        play.firstChild.firstChild.setAttribute("href", tocando ? "#i-pause" : "#i-play");
        play.setAttribute("aria-label", tocando ? "Pausar áudio" : "Tocar áudio");
        time.textContent = e.falhou ? "Não foi possível tocar" : fmtDur(tocando || cur > 0.3 ? cur : dur);
        speed.hidden = !(tocando || cur > 0.3); speed.textContent = String(e.speed).replace(".", ",") + "×";
      }
    };
    play.addEventListener("click", function () { audioToggle(e); });
    speed.addEventListener("click", function () { e.speed = AUDIO_SPEEDS[(AUDIO_SPEEDS.indexOf(e.speed) + 1) % AUDIO_SPEEDS.length]; e.el.playbackRate = e.speed; ui.sync(); });
    var seekTo = function (clientX) {
      var dur = isFinite(e.dur) && e.dur > 0 ? e.dur : e.el.duration; if (!isFinite(dur) || !dur) return;
      var r = wave.getBoundingClientRect(), p = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
      try { e.el.currentTime = p * dur; } catch (x) { /* ainda sem dados */ } ui.sync();
    };
    var arrastando = false;
    wave.addEventListener("pointerdown", function (ev) { arrastando = true; try { wave.setPointerCapture(ev.pointerId); } catch (x) { /* ok */ } seekTo(ev.clientX); });
    wave.addEventListener("pointermove", function (ev) { if (arrastando) seekTo(ev.clientX); });
    wave.addEventListener("pointerup", function () { arrastando = false; }); wave.addEventListener("pointercancel", function () { arrastando = false; });
    wave.addEventListener("keydown", function (ev) {
      var dur = isFinite(e.dur) && e.dur > 0 ? e.dur : e.el.duration; if (!isFinite(dur) || !dur) return;
      if (ev.key === "ArrowRight") { e.el.currentTime = Math.min(dur, e.el.currentTime + 5); ev.preventDefault(); }
      else if (ev.key === "ArrowLeft") { e.el.currentTime = Math.max(0, e.el.currentTime - 5); ev.preventDefault(); }
      else if (ev.key === " " || ev.key === "Enter") { audioToggle(e); ev.preventDefault(); }
    });
    ui.sync();
    return root;
  }

  /* ---------------- anexos: escolher, colar, arrastar e enviar ---------------- */
  var MAX_STAGED = 10, stagedSeq = 0;
  function stagedFiles() { return S.files[S.chat.id] || []; }
  function renderTray() {
    var tray = $("attachTray"), items = stagedFiles(), note = S.chat.mode === "note";
    clear(tray);
    var show = items.length > 0 && !note;
    tray.hidden = !show;
    $("attachBtn").setAttribute("aria-disabled", note ? "true" : "false");
    $("composer").classList.toggle("has-files", show); syncMic();
    if (!note) $("composerInput").placeholder = show ? "Legenda (opcional)…" : "Escreva como Peregrinos…";
    if (!show) return;
    items.forEach(function (it) {
      tray.appendChild(h("div", { class: "attach-item" },
        it.url ? h("img", { class: "thumb", src: it.url, alt: "" }) : h("span", { class: "thumb" }, ic(it.kind === "document" ? "file" : "clip")),
        h("span", { class: "ai-txt" }, h("b", null, it.name), h("small", null, C.fmtSize(it.size))),
        h("button", { type: "button", class: "ai-x", "aria-label": "Tirar " + it.name, onclick: function () { unstage(S.chat.id, it.id); } }, ic("close"))));
    });
  }
  function unstage(convId, id) {
    var list = S.files[convId] || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) { if (list[i].url) URL.revokeObjectURL(list[i].url); list.splice(i, 1); break; }
    if (!list.length) delete S.files[convId];
    if (S.chat.id === convId) renderTray();
  }
  function clearAllStaged() {
    Object.keys(S.files).forEach(function (k) { S.files[k].forEach(function (it) { if (it.url) URL.revokeObjectURL(it.url); }); });
    S.files = {};
  }
  /* imagem que a Meta não aceita (WebP, GIF…) ou acima de 5 MB: redesenha como JPEG, menor se preciso */
  function toJpeg(file, name) {
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(file), img = new Image();
      function done(f) { URL.revokeObjectURL(url); resolve(f); }
      img.onload = function () {
        try {
          var w = img.naturalWidth, h0 = img.naturalHeight, scale = Math.min(1, 2560 / Math.max(w, h0)), tries = 0;
          (function attempt() {
            var cv = document.createElement("canvas"); cv.width = Math.max(1, Math.round(w * scale)); cv.height = Math.max(1, Math.round(h0 * scale));
            var cx = cv.getContext("2d"); cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(img, 0, 0, cv.width, cv.height);
            cv.toBlob(function (b) {
              if (!b) return done(null);
              if (b.size > C.MEDIA_MAX.image) { if (tries++ < 4) { scale *= 0.75; return attempt(); } return done(null); }
              done(new File([b], name, { type: "image/jpeg" }));
            }, "image/jpeg", 0.88);
          })();
        } catch (e) { done(null); }
      };
      img.onerror = function () { done(null); };
      img.src = url;
    });
  }
  function addFiles(fileList) {
    var c = findConv(S.chat.id), arr = Array.prototype.slice.call(fileList || []);
    if (!c || !arr.length) return;
    if (S.chat.mode === "note") { toast("Anexos só vão nas mensagens para o cliente. Volte para a mensagem.", { ms: 4500 }); return; }
    var bloqueio = replyBlock(c);
    if (bloqueio) { toast(C.erroEnvio(bloqueio), { ms: 6000 }); return; }
    var convId = c.id, chain = Promise.resolve(), rejected = 0, lastCode = "";
    arr.forEach(function (f) {
      chain = chain.then(function () {
        var list = S.files[convId] = S.files[convId] || [];
        if (list.length >= MAX_STAGED) { rejected++; lastCode = "muitos"; return; }
        var name = f.name && !/^image\.(png|jpe?g|gif|webp)$/i.test(f.name) ? f.name : C.pastedName("imagem", f.type);
        var cls = C.classifyFile(name, f.type, f.size);
        if (!cls.ok) { rejected++; lastCode = cls.code; return; }
        var ready = f;
        if (cls.convert) {
          ready = toJpeg(f, name.replace(/\.[A-Za-z0-9]{1,5}$/, "") + ".jpg");
        }
        return Promise.resolve(ready).then(function (file) {
          if (!file) { rejected++; lastCode = "arquivo_grande"; return; }
          var kind = cls.kind, mime = cls.mime;
          if (file !== f) { mime = "image/jpeg"; name = file.name; }
          (S.files[convId] = S.files[convId] || []).push({ id: ++stagedSeq, file: file, kind: kind, mime: mime, name: name, size: file.size, url: kind === "image" ? URL.createObjectURL(file) : "" });
        });
      });
    });
    chain.then(function () {
      if (S.chat.id === convId) { renderTray(); $("composerInput").focus(); }
      if (rejected) toast(lastCode === "muitos" ? "Dá para enviar até " + MAX_STAGED + " arquivos por vez." : C.erroEnvio(lastCode), { error: true, ms: 6000 });
    });
  }
  function enviarAnexos(c, caption, items) {
    if (S.sending[c.id]) return;
    if (caption.length > 1000) { toast(C.erroEnvio("legenda_longa"), { error: true, ms: 6000 }); return; }
    S.sending[c.id] = true;
    var btn = $("sendBtn"), clip = $("attachBtn"), total = items.length, i = 0, leadId = c.lead_id, ta = $("composerInput");
    btn.disabled = true; clip.disabled = true;
    function falhou(code) { toast(C.erroEnvio(code), { error: true, ms: 6500 }); return false; }
    function next() {
      if (i >= total) return Promise.resolve(true);
      var it = items[i], legenda = i === 0 && it.kind !== "audio" ? caption : "";
      toast(total > 1 ? "Enviando " + (i + 1) + " de " + total + "…" : "Enviando…", { ms: 90000 });
      var path = c.id + "/out/" + Date.now() + "-" + Math.random().toString(36).slice(2, 8) + "-" + C.safeFileName(it.name);
      return supabase.storage.from(MEDIA_BUCKET).upload(path, it.file, { contentType: it.mime, upsert: false }).then(function (r) {
        if (r.error) { logErr("subir anexo", r.error); return falhou("upload_falhou"); }
        return supabase.functions.invoke("wa-send", { body: { action: "media", conversation_id: c.id, media_path: path, name: it.name, caption: legenda } }).then(function (r2) {
          if (r2.error) return codigoDoErro(r2.error).then(falhou);
          unstage(c.id, it.id); i++;
          if (legenda && S.chat.id === c.id && ta.value.trim() === caption) { ta.value = ""; autosize(); }
          if (legenda && S.drafts[c.id] === caption) delete S.drafts[c.id];
          return next();
        });
      });
    }
    next().then(function (ok) {
      if (!ok) return;
      hideToast(); toast(total > 1 ? total + " arquivos enviados." : "Arquivo enviado.");
      S.chat.stick = true; if (leadId) markContacted(leadId);
      refreshMessages(false).catch(function () {}); refreshConvs({ silent: true }).catch(function () {});
    }).catch(function (err) { logErr("anexo", err); falhou("rede"); })
      .then(function () { S.sending[c.id] = false; btn.disabled = false; clip.disabled = false; });
  }
  function hasFiles(dt) { return !!dt && Array.prototype.indexOf.call(dt.types || [], "Files") >= 0; }
  function wireAttachments() {
    var ta = $("composerInput");
    /* No computador, Enter envia (Shift+Enter quebra a linha). No celular/tablet (tela de toque), como no WhatsApp: o Enter do teclado
       desce uma linha e quem envia é o botão. */
    var toque = window.matchMedia ? window.matchMedia("(hover: none) and (pointer: coarse)") : { matches: false };
    function ajustaTecla() { ta.setAttribute("enterkeyhint", toque.matches ? "enter" : "send"); }
    ajustaTecla();
    if (toque.addEventListener) toque.addEventListener("change", ajustaTecla);
    ta.addEventListener("keydown", function (e) {
      if (toque.matches || !C.isSendKey(e)) return;
      e.preventDefault();
      if ($("sendBtn").disabled) return;
      submitComposer(e);
    });
    /* Ctrl/Cmd+V com imagem ou arquivo copiado: vira anexo (texto colado segue normal) */
    ta.addEventListener("paste", function (e) {
      var cd = e.clipboardData; if (!cd) return;
      var files = Array.prototype.slice.call(cd.files || []);
      if (!files.length && cd.items) Array.prototype.forEach.call(cd.items, function (it) { if (it.kind === "file") { var f = it.getAsFile(); if (f) files.push(f); } });
      if (!files.length) return;
      var txt = (cd.getData("text/plain") || "").trim();
      if (txt && !files.some(function (f) { return f.name && txt.indexOf(f.name) >= 0; })) return;   /* copiou texto (ex.: células do Excel): cola o texto */
      e.preventDefault(); addFiles(files);
    });
    $("attachBtn").addEventListener("click", function () {
      var c = findConv(S.chat.id); if (!c) return;
      if (S.chat.mode === "note") { toast("Anexos só vão nas mensagens para o cliente. Volte para a mensagem.", { ms: 4500 }); return; }
      var bloqueio = replyBlock(c); if (bloqueio) { toast(C.erroEnvio(bloqueio), { ms: 6000 }); return; }
      $("fileInput").click();
    });
    $("fileInput").setAttribute("accept", C.ACCEPT_ATTR);
    $("fileInput").addEventListener("change", function () { var l = Array.prototype.slice.call(this.files || []); this.value = ""; addFiles(l); });
    var chat = $("chat"), depth = 0;
    chat.addEventListener("dragenter", function (e) { if (hasFiles(e.dataTransfer)) { e.preventDefault(); depth++; chat.classList.add("drop-on"); } });
    chat.addEventListener("dragover", function (e) { if (hasFiles(e.dataTransfer)) e.preventDefault(); });
    chat.addEventListener("dragleave", function (e) { if (hasFiles(e.dataTransfer) && --depth <= 0) { depth = 0; chat.classList.remove("drop-on"); } });
    chat.addEventListener("drop", function (e) { if (!hasFiles(e.dataTransfer)) return; e.preventDefault(); depth = 0; chat.classList.remove("drop-on"); addFiles(e.dataTransfer.files); });
    /* soltar um arquivo fora da conversa não pode abrir o arquivo no lugar do app */
    document.addEventListener("dragover", function (e) { if (hasFiles(e.dataTransfer)) e.preventDefault(); });
    document.addEventListener("drop", function (e) { if (hasFiles(e.dataTransfer)) e.preventDefault(); });
    $("micBtn").addEventListener("click", startRecording);
    $("recCancel").addEventListener("click", cancelRecording);
    $("imgViewerClose").addEventListener("click", closeViewer);
    $("imgViewer").addEventListener("click", function (e) { if (e.target === this) closeViewer(); });
  }

  /* ---------------- emojis: painel como o do WhatsApp (os desenhos são os do aparelho) ---------------- */
  var EMO_KEY = "consultores-emojis-recentes", emo = { cat: "rostos", open: false, recent: null, built: false };
  function emoRecents() {
    if (!emo.recent) {
      try { var l = JSON.parse(localStorage.getItem(EMO_KEY) || "[]"); emo.recent = Array.isArray(l) ? l.filter(function (x) { return typeof x === "string"; }).slice(0, Emojis.MAX_RECENTES) : []; } catch (e) { emo.recent = []; }
    }
    return emo.recent;
  }
  function emoUsou(em) { emo.recent = Emojis.pushRecente(emoRecents(), em); try { localStorage.setItem(EMO_KEY, JSON.stringify(emo.recent)); } catch (e) { /* sem armazenamento */ } }
  function emoCategoria(id) { var l = Emojis.CATEGORIAS; for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return l[1]; }
  function renderEmojiTabs() {
    var tabs = clear($("emojiTabs")), cats = h("div", { class: "emoji-cats" });
    Emojis.CATEGORIAS.forEach(function (c) {
      cats.appendChild(h("button", { type: "button", "data-cat": c.id, "aria-label": c.rotulo, title: c.rotulo, "aria-pressed": c.id === emo.cat ? "true" : "false" }, c.icone));
    });
    tabs.appendChild(cats);
    tabs.appendChild(h("button", { type: "button", class: "emoji-del", id: "emojiDel", "aria-label": "Apagar", title: "Apagar" }, ic("bksp")));
  }
  function renderEmojiGrid() {
    var cat = emoCategoria(emo.cat), itens = cat.id === "recentes" ? emoRecents() : cat.itens, grid = clear($("emojiGrid"));
    $("emojiTitle").textContent = cat.rotulo; grid.scrollTop = 0;
    Array.prototype.forEach.call($("emojiTabs").querySelectorAll("[data-cat]"), function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-cat") === cat.id ? "true" : "false"); });
    if (!itens.length) { grid.appendChild(h("div", { class: "emoji-empty" }, "Os emojis que você usar aparecem aqui.")); return; }
    var frag = document.createDocumentFragment();
    itens.forEach(function (em) { frag.appendChild(h("button", { type: "button", "data-e": em, "aria-label": em }, em)); });
    grid.appendChild(frag);
  }
  function emoSetOpen(on) {
    emo.open = on;
    $("emojiPanel").hidden = !on; $("chat").classList.toggle("emoji-open", on);
    var b = $("emojiBtn"); b.setAttribute("aria-expanded", on ? "true" : "false");
    b.setAttribute("aria-label", on ? "Voltar ao teclado" : "Abrir emojis"); b.title = on ? "Voltar ao teclado" : "Emojis";
    b.querySelector("use").setAttribute("href", on ? "#i-kbd" : "#i-smile");
  }
  function openEmoji() {
    if (rec) return;
    var ta = $("composerInput");
    if (!emo.built) { emo.built = true; renderEmojiTabs(); }
    emo.cat = emoRecents().length ? "recentes" : (emo.cat === "recentes" ? "rostos" : emo.cat); /* abre nos mais usados; sem histórico, nos rostos */
    renderEmojiGrid();
    ta.blur(); /* no celular o teclado desce e o painel ocupa o lugar dele */
    emoSetOpen(true);
    if (S.chat.stick) requestAnimationFrame(function () { var m = $("messages"); m.scrollTop = m.scrollHeight; });
  }
  function closeEmoji(refocus) {
    if (!emo.open) return;
    emoSetOpen(false);
    if (refocus) $("composerInput").focus();
  }
  function emoInserir(em) {
    var ta = $("composerInput"), r = Emojis.inserir(ta.value, ta.selectionStart, ta.selectionEnd, em, ta.maxLength > 0 ? ta.maxLength : 0);
    if (!r) { toast("A mensagem chegou ao limite de caracteres.", { ms: 3000 }); return; }
    ta.value = r.texto; ta.setSelectionRange(r.pos, r.pos);
    if (r.pos >= r.texto.length) ta.scrollTop = ta.scrollHeight;
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    emoUsou(em);
    if (!window.matchMedia("(pointer: coarse)").matches) ta.focus({ preventScroll: true }); /* no computador segue digitando; no celular o teclado não volta sozinho */
  }
  function emoApagar() {
    var ta = $("composerInput"), a = ta.selectionStart, z = ta.selectionEnd, r;
    if (z > a) r = { texto: ta.value.slice(0, a) + ta.value.slice(z), pos: a }; else r = Emojis.apagarAntes(ta.value, a);
    ta.value = r.texto; ta.setSelectionRange(r.pos, r.pos);
    ta.dispatchEvent(new Event("input", { bubbles: true }));
  }
  function wireEmojis() {
    $("emojiBtn").addEventListener("click", function () { if (emo.open) closeEmoji(true); else openEmoji(); });
    /* tocar na caixa de texto traz o teclado de volta e fecha o painel */
    $("composerInput").addEventListener("pointerdown", function () { closeEmoji(false); });
    /* no computador, clicar no painel não tira o cursor da caixa */
    $("emojiPanel").addEventListener("mousedown", function (e) { if (e.target.closest && e.target.closest("button")) e.preventDefault(); });
    $("emojiTabs").addEventListener("click", function (e) {
      var t = e.target.closest && e.target.closest("button"); if (!t) return;
      if (t.id === "emojiDel") { emoApagar(); return; }
      emo.cat = t.getAttribute("data-cat"); renderEmojiGrid();
    });
    $("emojiGrid").addEventListener("click", function (e) {
      var t = e.target.closest && e.target.closest("button[data-e]"); if (t) emoInserir(t.getAttribute("data-e"));
    });
  }

  /* ---------------- gravar mensagem de voz ---------------- */
  var rec = null, REC_MAX_MS = 5 * 60 * 1000;
  function recorderSupport() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof window.MediaRecorder === "undefined") return null;
    return C.pickRecorderType(function (m) { return window.MediaRecorder.isTypeSupported(m); });
  }
  function syncMic() {
    var staged = stagedFiles().length > 0, has = !!$("composerInput").value.trim();
    $("micBtn").hidden = S.chat.mode === "note" || staged || has || !!rec;
    $("sendBtn").hidden = !$("micBtn").hidden; /* um lugar só: microfone com a caixa vazia, enviar com texto */
  }
  function showRecBar(on) { $("composer").classList.toggle("is-recording", on); $("recBar").hidden = !on; if (on) $("sendBtn").hidden = false; else syncMic(); }
  function stopStream(r) { try { r.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { /* já parado */ } }
  function startRecording() {
    var c = findConv(S.chat.id); if (!c || rec) return;
    closeEmoji(false);
    if (S.chat.mode === "note") { toast("Áudio só vai nas mensagens para o cliente. Volte para a mensagem.", { ms: 4500 }); return; }
    var bloqueio = replyBlock(c); if (bloqueio) { toast(C.erroEnvio(bloqueio), { ms: 6000 }); return; }
    var type = recorderSupport();
    if (!type) { toast(C.erroEnvio("gravacao_nao_suportada"), { error: true, ms: 8000 }); return; }
    var convId = c.id;
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
      if (rec || S.chat.id !== convId) { stream.getTracks().forEach(function (t) { t.stop(); }); return; }
      var mr, r;
      try { mr = new window.MediaRecorder(stream, { mimeType: type.mime }); } catch (e) { stream.getTracks().forEach(function (t) { t.stop(); }); toast(C.erroEnvio("gravacao_nao_suportada"), { error: true, ms: 8000 }); return; }
      r = rec = { mr: mr, stream: stream, chunks: [], t0: Date.now(), type: type, convId: convId, send: false, timer: 0 };
      mr.ondataavailable = function (e) { if (e.data && e.data.size) r.chunks.push(e.data); };
      mr.onstop = function () { onRecordingStop(r); };
      mr.start(500);
      $("recTime").textContent = "0:00"; showRecBar(true);
      r.timer = setInterval(function () {
        var ms = Date.now() - r.t0; $("recTime").textContent = C.fmtTimer(ms);
        if (ms >= REC_MAX_MS) { toast("Limite de 5 minutos: enviei o que você gravou."); finishRecording(true); }
      }, 250);
    }).catch(function (e) {
      var n = e && e.name;
      toast(C.erroEnvio(n === "NotAllowedError" || n === "SecurityError" ? "microfone_negado" : n === "NotFoundError" || n === "OverconstrainedError" ? "sem_microfone" : "gravacao_nao_suportada"), { error: true, ms: 8000 });
    });
  }
  function finishRecording(send) {
    var r = rec; if (!r) return;
    r.send = !!send;
    if (!send) stopStream(r); /* cancelar solta o microfone já, sem esperar o gravador fechar */
    try { if (r.mr.state !== "inactive") r.mr.stop(); else onRecordingStop(r); } catch (e) { onRecordingStop(r); }
  }
  function cancelRecording() { if (rec) finishRecording(false); }
  function onRecordingStop(r) {
    if (rec !== r) return;
    rec = null; clearInterval(r.timer); if (r.send) stopStream(r); showRecBar(false);
    if (!r.send) return;
    var c = findConv(r.convId), ms = Date.now() - r.t0;
    if (!c) return;
    var blob = new Blob(r.chunks, { type: r.type.mime.split(";")[0] });
    if (blob.size < 800 || ms < 600) { toast(C.erroEnvio("audio_vazio"), { error: true, ms: 6000 }); return; }
    /* a Meta recusa o MP4 que o iPhone grava: refaz o áudio em OGG/Opus (ou MP3) antes de enviar; se não der, vai o original */
    toast("Preparando o áudio…", { ms: 20000 });
    var original = { blob: blob, ext: r.type.ext };
    (window.Audios ? window.Audios.preparar(blob).then(function (p) { return { blob: p.blob, ext: p.ext }; }) : Promise.reject(new Error("sem_conversor")))
      .catch(function (e) { logErr("converter áudio", e); return original; })
      .then(function (p) {
        hideToast();
        var c2 = findConv(r.convId); if (!c2) return;
        var name = C.audioName(p.ext), file = new File([p.blob], name, { type: p.blob.type }), cls = C.classifyFile(name, p.blob.type, p.blob.size);
        if (!cls.ok) { toast(C.erroEnvio(cls.code), { error: true, ms: 6000 }); return; }
        enviarAnexos(c2, "", [{ id: ++stagedSeq, file: file, kind: "audio", mime: cls.mime, name: name, size: p.blob.size, url: "" }]);
      });
  }
  function autosize() { var ta = $("composerInput"); ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight, 128) + "px"; syncMic(); }
  function submitComposer(e) {
    e.preventDefault();
    if (rec) { finishRecording(true); return; }
    var ta = $("composerInput"), text = ta.value.trim(), c = findConv(S.chat.id); if (!c) return;
    if (S.chat.mode === "note") {
      if (isVirtual(c)) { toast("Anote pelos detalhes do lead (botão i, no alto).", { ms: 4500 }); return; }
      if (!text) { toast("Escreva a nota antes de salvar."); return; }
      var btn = $("sendBtn"); btn.disabled = true;
      supabase.rpc("wa_add_note", { p_conv: c.id, p_body: text }).then(function (r) {
        if (r.error) throw fail("nota", r.error);
        ta.value = ""; autosize(); S.chat.stick = true; toast("Nota salva na conversa."); return refreshMessages(false);
      }).catch(function (err) { logErr("nota", err); toast("Não consegui salvar a nota. Tente de novo.", { error: true }); })
        .then(function () { btn.disabled = false; });
      return;
    }
    if (!CHAT_INTERNO) { toast("O envio pelo WhatsApp oficial ainda não está ligado. Use a nota interna ou agende um follow-up.", { ms: 5200 }); return; }
    var bloqueio = replyBlock(c);
    var staged = S.files[c.id] || [];
    if (!text && !staged.length) return;
    if (bloqueio) { toast(C.erroEnvio(bloqueio), { ms: 6000 }); return; }
    if (staged.length) { enviarAnexos(c, text, staged.slice()); return; }
    enviarResposta(c, text);
  }
  /* envio pelo número oficial: o servidor confere o dono da conversa e a janela de 24 h, chama a Meta e grava o resultado */
  function enviarResposta(c, texto) {
    if (S.sending[c.id]) return;
    S.sending[c.id] = true;
    var btn = $("sendBtn"); btn.disabled = true;
    var leadId = c.lead_id;
    supabase.functions.invoke("wa-send", { body: { conversation_id: c.id, body: texto } }).then(function (r) {
      if (r.error) return codigoDoErro(r.error).then(function (codigo) { toast(C.erroEnvio(codigo), { error: true, ms: 6000 }); });
      if (S.drafts[c.id] === texto) delete S.drafts[c.id];
      if (S.chat.id === c.id && $("composerInput").value.trim() === texto) { $("composerInput").value = ""; autosize(); }
      S.chat.stick = true; toast("Mensagem enviada.");
      if (leadId) markContacted(leadId);
      refreshMessages(false).catch(function () {}); refreshConvs({ silent: true }).catch(function () {});
    }).catch(function (err) { logErr("envio", err); toast(C.erroEnvio("rede"), { error: true, ms: 6000 }); })
      .then(function () { S.sending[c.id] = false; btn.disabled = false; });
  }
  /* o código de erro vem no corpo da resposta da função; sem resposta, foi a rede */
  function codigoDoErro(err) {
    var ctx = err && err.context;
    if (!ctx || typeof ctx.json !== "function") return Promise.resolve("rede");
    return ctx.json().then(function (j) { return (j && j.code) || "erro_interno"; }, function () { return "erro_interno"; });
  }
  /* texto pré-programado do botão WhatsApp (o ADM edita no CRM); se não carregar, vale o texto padrão */
  function loadFirstMessage() {
    return supabase.from("wa_settings").select("primeira_mensagem").eq("id", 1).maybeSingle().then(function (r) {
      if (!r.error && r.data && typeof r.data.primeira_mensagem === "string") S.firstMsg = r.data.primeira_mensagem;
    }, function (e) { logErr("mensagem inicial", e); });
  }
  function loadSendStatus() {
    return supabase.functions.invoke("wa-send", { body: { action: "status" } }).then(function (r) {
      S.waConfigured = !r.error && !!(r.data && r.data.configured);
    }, function (e) { logErr("status do envio", e); S.waConfigured = false; }).then(function () { return loadTemplates(); }).then(function () {
      if (S.chat.id) { renderChatHead(); setMode(S.chat.mode); }
    });
  }

  /* ---------------- respostas rápidas ---------------- */
  function clientName() { var c = findConv(S.chat.id); return c ? C.convNameForTemplate(c, convLead(c)) : ""; }
  function visibleQuick() { return S.quick.filter(function (q) { return q.owner_id == null || q.owner_id === S.me.id; }); }
  function loadQuick() {
    return must(supabase.from("wa_quick_replies").select("id,owner_id,category,title,body,updated_at").order("category").order("title"), "respostas rápidas").then(function (rows) {
      S.quick = rows || []; S.quickLoaded = true; S.quickError = false; renderQuickBar();
    }, function (e) { S.quickError = true; renderQuickBar(); throw e; });
  }
  function renderQuickBar() {
    var bar = $("quickBar"); clear(bar);
    var cur = findConv(S.chat.id);
    if (cur && !isVirtual(cur) && !cur.is_test) {
      bar.appendChild(h("button", { type: "button", role: "listitem", class: "form-chip", onclick: function () { openLeadForm(cur.id); } },
        ic("users"), cur.lead_id ? "Dados do lead" : "Cadastrar lead"));
    }
    var name = clientName(), list = [];
    C.groupQuick(visibleQuick()).forEach(function (g) { list = list.concat(g.items); });
    if (!S.quickLoaded) {
      bar.appendChild(S.quickError
        ? h("button", { type: "button", class: "dashed", onclick: function () { S.quickError = false; renderQuickBar(); loadQuick().catch(function () {}); } }, "Não consegui carregar as respostas. Toque para tentar de novo.")
        : h("button", { type: "button", class: "dashed", disabled: true }, "Carregando respostas…"));
      return;
    }
    if (!list.length) { bar.appendChild(h("button", { type: "button", class: "dashed", onclick: openQuickSheet }, "Sem respostas rápidas. Toque nos três pontinhos para criar.")); return; }
    list.forEach(function (q) {
      bar.appendChild(h("button", { type: "button", role: "listitem", title: C.fillName(q.body, name), onclick: function () { pickQuick(q); } }, C.quickLabel(q, name)));
    });
  }
  function pickQuick(q) {
    var ta = $("composerInput"), text = C.fillName(q.body, clientName());
    if (S.chat.mode === "note" && !ta.value.trim()) setMode("reply");
    ta.value = C.insertAtCaret(ta.value, text, ta.selectionStart, ta.selectionEnd);
    autosize(); if (sheetState.open) closeSheet();
    ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
  }
  function openQuickSheet() {
    S.quickForm = null; S.quickDeleteId = null;
    openSheet({ key: "quick", title: "Respostas rápidas", render: renderQuickSheet });
  }
  function renderQuickSheet() {
    var body = clear($("sheetBody")), name = clientName(), caps = S.caps;
    setSheetText("Respostas rápidas", S.quickForm ? "" : (caps.editTeamQuick ? "Toque para colocar na caixa de mensagem. Você edita as da equipe e as suas." : "Toque para colocar na caixa de mensagem. As da equipe são editadas pela gestão; as suas você edita aqui."));
    if (!S.quickLoaded) { body.appendChild(stateBox("Respostas rápidas indisponíveis", "Não consegui carregar a lista agora.", retryBtn(function () { S.quickError = false; loadQuick().then(renderQuickSheet, function () { toast("Ainda sem conexão com as respostas.", { error: true }); }); }))); return; }
    if (S.quickForm) { body.appendChild(quickForm()); return; }
    body.appendChild(h("div", { class: "quick-tools" },
      h("button", { class: "btn btn-primary btn-sm", type: "button", onclick: function () { S.quickForm = { id: null }; renderQuickSheet(); } }, ic("plus"), "Nova resposta"),
      h("span", { class: "hint" }, "Escreva ", h("code", null, "{nome}"), " e ele vira o nome do cliente.")));
    var groups = C.groupQuick(visibleQuick());
    if (!groups.length) { body.appendChild(stateBox("Nenhuma resposta rápida", "Crie a primeira em “Nova resposta”. Ela aparece na linha do chat e nesta lista.")); return; }
    groups.forEach(function (g) {
      var box = h("div", { class: "quick-group" }, h("h3", null, g.category));
      g.items.forEach(function (q) {
        var label = C.quickLabel(q, name), text = C.fillName(q.body, name), editable = C.canEditQuick(q, S.me, caps);
        if (S.quickDeleteId === q.id) {
          box.appendChild(h("div", { class: "quick-item" }, h("div", { class: "quick-confirm", role: "alert" }, h("span", null, "Excluir “" + label + "”?"), h("span", { class: "spacer" }),
            h("button", { class: "btn btn-danger btn-sm", type: "button", onclick: function () { deleteQuick(q); } }, "Excluir"),
            h("button", { class: "btn btn-sm", type: "button", onclick: function () { S.quickDeleteId = null; renderQuickSheet(); } }, "Cancelar"))));
          return;
        }
        box.appendChild(h("div", { class: "quick-item" },
          h("button", { class: "quick-use", type: "button", onclick: function () { pickQuick(q); } },
            h("b", null, label, q.owner_id ? tag("só minha") : null), h("span", null, text)),
          editable ? h("button", { class: "quick-icon", type: "button", "aria-label": "Editar resposta: " + label, title: "Editar", onclick: function () { S.quickForm = { id: q.id }; renderQuickSheet(); } }, ic("pencil")) : null,
          editable ? h("button", { class: "quick-icon danger", type: "button", "aria-label": "Excluir resposta: " + label, title: "Excluir", onclick: function () { S.quickDeleteId = q.id; renderQuickSheet(); } }, ic("trash")) : null));
      });
      body.appendChild(box);
    });
  }
  function quickForm() {
    var editing = S.quickForm.id ? S.quick.filter(function (q) { return q.id === S.quickForm.id; })[0] : null, caps = S.caps;
    var title = h("input", { type: "text", id: "qfTitle", maxlength: C.QUICK_TITLE_MAX, value: editing ? editing.title : "", placeholder: "Ex.: Boas-vindas (opcional)", autocomplete: "off" });
    var text = h("textarea", { id: "qfText", rows: "5", maxlength: C.QUICK_BODY_MAX, placeholder: "Ex.: Oi, {nome}! Posso te mandar a proposta com os valores fechados?" });
    text.value = editing ? editing.body : "";
    var count = h("span", { class: "char-count" }, text.value.length + "/" + C.QUICK_BODY_MAX);
    text.addEventListener("input", function () { count.textContent = text.value.length + "/" + C.QUICK_BODY_MAX; });
    var cats = C.QUICK_GROUPS.slice(); visibleQuick().forEach(function (q) { if (q.category && cats.indexOf(q.category) < 0) cats.push(q.category); });
    if (cats.indexOf("Geral") < 0) cats.push("Geral");
    var cat = h("select", { id: "qfCat" }, cats.map(function (c) { return h("option", { value: c }, c); }));
    cat.value = editing && editing.category ? editing.category : "Geral";
    var scope = (editing ? editing.owner_id == null : false) ? "team" : (!editing && caps.editTeamQuick ? "team" : "me");
    var scopeBox = null;
    if (!editing && caps.editTeamQuick) {
      var bTeam = h("button", { type: "button", "aria-pressed": scope === "team" ? "true" : "false" }, "Para a equipe"), bMe = h("button", { type: "button", "aria-pressed": scope === "me" ? "true" : "false" }, "Só para mim");
      var setScope = function (s) { scope = s; bTeam.setAttribute("aria-pressed", s === "team" ? "true" : "false"); bMe.setAttribute("aria-pressed", s === "me" ? "true" : "false"); };
      bTeam.addEventListener("click", function () { setScope("team"); }); bMe.addEventListener("click", function () { setScope("me"); });
      scopeBox = h("div", { class: "field" }, h("span", { class: "field-label" }, "Quem pode usar"), h("div", { class: "seg" }, bTeam, bMe));
    }
    var err = h("div", { class: "form-alert error", role: "alert", hidden: true });
    var saveBtn = h("button", { class: "btn btn-primary", type: "submit" }, editing ? "Salvar alterações" : "Criar resposta");
    var form = h("form", { class: "quick-form", novalidate: true },
      h("h3", null, editing ? "Editar resposta" : "Nova resposta rápida"),
      h("div", { class: "field" }, h("label", { for: "qfText" }, "Texto"), text),
      h("div", { class: "form-row" }, h("button", { class: "btn btn-sm", type: "button", onclick: function () {
        var s = text.selectionStart, e = text.selectionEnd; if (typeof s !== "number") { s = e = text.value.length; }
        text.value = text.value.slice(0, s) + "{nome}" + text.value.slice(e); text.setSelectionRange(s + 6, s + 6); text.focus(); text.dispatchEvent(new Event("input"));
      } }, "Inserir {nome}"), count),
      h("div", { class: "field" }, h("label", { for: "qfTitle" }, "Título do botão"), title),
      h("div", { class: "field" }, h("label", { for: "qfCat" }, "Grupo"), cat),
      scopeBox, err,
      h("div", { class: "form-row" }, saveBtn, h("button", { class: "btn", type: "button", onclick: function () { S.quickForm = null; renderQuickSheet(); } }, "Cancelar")));
    form.addEventListener("submit", function (e) {
      e.preventDefault(); err.hidden = true;
      var v = C.validateQuick({ title: title.value, body: text.value, category: cat.value });
      if (!v.ok) { err.textContent = v.error; err.hidden = false; text.focus(); return; }
      saveBtn.disabled = true;
      var row = { title: v.title, body: v.body, category: v.category, updated_at: new Date().toISOString() }, op;
      if (editing) op = supabase.from("wa_quick_replies").update(row).eq("id", editing.id);
      else { row.owner_id = scope === "team" ? null : S.me.id; op = supabase.from("wa_quick_replies").insert(row); }
      must(op, "salvar resposta").then(loadQuick).then(function () { S.quickForm = null; renderQuickSheet(); toast("Resposta salva."); })
        .catch(function (e2) { logErr("salvar resposta", e2); err.textContent = "Não consegui salvar. Confira a conexão e tente de novo."; err.hidden = false; saveBtn.disabled = false; });
    });
    setTimeout(function () { text.focus(); }, 30);
    return form;
  }
  function deleteQuick(q) {
    must(supabase.from("wa_quick_replies").delete().eq("id", q.id), "excluir resposta").then(loadQuick).then(function () {
      S.quickDeleteId = null; renderQuickSheet(); toast("Resposta excluída.");
    }).catch(function (e) { logErr("excluir resposta", e); S.quickDeleteId = null; renderQuickSheet(); toast("Não consegui excluir. Tente de novo.", { error: true }); });
  }

  /* ---------------- folha de baixo ---------------- */
  var sheetState = { open: false, key: "", pushed: false, opener: null };
  function setSheetText(title, sub) {
    $("sheetTitle").textContent = title; var p = $("sheetSub"); p.textContent = sub || ""; p.hidden = !sub;
  }
  function openSheet(o) {
    sheetState.key = o.key || ""; setSheetText(o.title, o.sub); $("sheetBack").hidden = !o.back; $("sheetBack").onclick = o.back || null;
    if (!sheetState.open) {
      sheetState.open = true; sheetState.opener = document.activeElement;
      $("sheetBackdrop").hidden = false; $("sheet").hidden = false;
      try { history.pushState({ s: 1 }, ""); sheetState.pushed = true; } catch (e) { sheetState.pushed = false; }
    }
    clear($("sheetBody")); o.render($("sheetBody")); $("sheetBody").scrollTop = 0;
    if (!o.keepFocus) $("sheet").focus();
  }
  function closeSheet(o) {
    if (!sheetState.open) return;
    sheetState.open = false; sheetState.key = ""; $("sheet").hidden = true; $("sheetBackdrop").hidden = true; clear($("sheetBody"));
    var opener = sheetState.opener; sheetState.opener = null;
    var viaPop = o && o.fromPop, keep = o && o.keepEntry;
    if (sheetState.pushed && !viaPop && !keep) { sheetState.pushed = false; history.back(); } else sheetState.pushed = false;
    if (opener && opener.focus && document.contains(opener) && !(o && o.noFocus)) { try { opener.focus(); } catch (e) { /* ignora */ } }
  }
  function trapTab(e) {
    if (e.key !== "Tab" || !sheetState.open) return;
    var f = [].slice.call($("sheet").querySelectorAll("button, a[href], input, select, textarea, [tabindex]:not([tabindex='-1'])")).filter(function (x) { return !x.disabled && !x.hidden && x.offsetParent !== null; });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1], active = document.activeElement;
    if (e.shiftKey && (active === first || active === $("sheet"))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
  }

  /* ---------------- lead ---------------- */
  function leadDetail(id) {
    return Promise.all([
      must(supabase.from("leads").select(LEAD_COLS + ",pretende_vir,como_conheceu").eq("id", id).limit(1), "lead"),
      must(supabase.from("deals").select("id,stage,value,first_interaction_at,created_at,closed_at").eq("lead_id", id).order("created_at", { ascending: false }).limit(1), "negócio"),
      must(supabase.from("lead_followups").select(FU_COLS).eq("lead_id", id).eq("done", false).order("due_at"), "follow-ups"),
      must(supabase.from("lead_notes").select("id,author_name,body,created_at").eq("lead_id", id).order("created_at", { ascending: false }).limit(10), "anotações")
    ]).then(function (r) { return { lead: r[0] && r[0][0], deal: r[1] && r[1][0], followups: r[2] || [], notes: r[3] || [] }; });
  }
  function openLeadSheet(id) {
    var key = "lead:" + id;
    openSheet({ key: key, title: "Lead", render: function (b) { b.appendChild(loadingLines(3)); } });
    leadDetail(id).then(function (d) {
      if (sheetState.key !== key) return;
      if (!d.lead) { setSheetText("Lead", ""); clear($("sheetBody")).appendChild(stateBox("Lead não encontrado", "Ele pode ter sido removido ou não estar mais com você.")); return; }
      S.leadsById[d.lead.id] = d.lead; if (d.deal) S.dealsByLead[d.lead.id] = d.deal;
      renderLeadSheet(d);
    }).catch(function (e) {
      logErr("lead", e); if (sheetState.key !== key) return;
      clear($("sheetBody")).appendChild(stateBox("Não consegui carregar o lead", "Confira a conexão e tente de novo.", retryBtn(function () { openLeadSheet(id); })));
    });
  }
  function renderLeadSheet(d) {
    var lead = d.lead, body = clear($("sheetBody")), top = 0, st = d.deal && S.stages[d.deal.stage], stage = st ? st.label : (lead.status || "");
    var digits = C.leadDigits(lead), wa = C.waLink(digits, C.firstMessage(lead, S.firstMsg, S.me && S.me.name)), tel = C.telLink(digits), conv = null;
    S.convs.forEach(function (c) { if (c.lead_id === lead.id) conv = c; });
    var owner = lead.consultor_id;
    setSheetText(lead.name, "");
    body.appendChild(h("div", { class: "lead-head" }, avatar(lead.name, "lg"),
      h("div", { class: "who" }, h("h3", null, lead.name), h("p", null, [lead.source, "entrou " + C.fmtDayLabel(lead.created_at, now()).toLowerCase()].filter(Boolean).join(" · ")))));
    var tags = [stage ? tag(stage, "stage") : null, lead.temperature ? tag(lead.temperature) : null];
    if (S.caps.viewAll) tags.push(tag(owner ? (owner === S.me.id ? "Com você" : "Com " + nameOf(owner, "outro consultor")) : "Sem consultor"));
    body.appendChild(h("div", { class: "tag-row" }, tags));
    var actions = [];
    actions.push(wa ? h("a", { class: "btn btn-azul", href: wa, target: "_blank", rel: "noopener noreferrer", onclick: function () { markContacted(lead.id); } }, ic("chat"), "WhatsApp") : h("button", { class: "btn", type: "button", disabled: true }, ic("chat"), "Sem telefone"));
    if (tel) actions.push(h("a", { class: "btn", href: tel }, ic("phone"), "Ligar"));
    if (conv && !conv.is_test) actions.push(h("button", { class: "btn", type: "button", onclick: function () { openLeadForm(conv.id); } }, ic("pencil"), "Editar dados"));
    if (conv) actions.push(h("button", { class: "btn", type: "button", onclick: function () {
      if (S.chat.id === conv.id) { closeSheet(); return; }
      closeSheet(isNarrow() ? { keepEntry: true, noFocus: true } : { noFocus: true }); switchTab("conversas"); openChat(conv.id);
    } }, ic("chat"), "Conversa"));
    body.appendChild(h("div", { class: "sheet-section" }, h("div", { class: "row-actions" }, actions),
      wa ? h("p", { class: "hint" }, "O botão WhatsApp abre o WhatsApp do seu celular, como no CRM do computador.") : null));
    body.appendChild(dealBlock(lead, d.deal));
    body.appendChild(quickFollowupBlock(lead));
    var kv = [["Telefone", lead.phone || C.fmtPhone(digits) || "—"], ["E-mail", lead.email || "—"], ["Categoria", lead.category || "—"], ["Pretende vir", lead.pretende_vir || "—"], ["Como conheceu", lead.como_conheceu || "—"]];
    body.appendChild(h("div", { class: "sheet-section" }, h("dl", { class: "kv" }, kv.map(function (p) { return h("div", null, h("dt", null, p[0]), h("dd", null, p[1])); }))));
    /* follow-ups do lead */
    var fuBox = h("div", { class: "sheet-section" }, h("h3", null, "Follow-ups agendados",
      h("button", { class: "btn btn-primary btn-sm", type: "button", onclick: function () { openFollowupForm({ lead: lead, back: function () { openLeadSheet(lead.id); } }); } }, ic("plus"), "Agendar")));
    if (!d.followups.length) fuBox.appendChild(h("p", { class: "hint" }, "Nenhum follow-up marcado para este lead."));
    d.followups.forEach(function (f) {
      var over = C.followupBucket(f.due_at, now()) === "overdue";
      fuBox.appendChild(h("div", { class: "mini-fu" + (over ? " overdue" : "") }, h("span", { class: "when" }, C.fmtDateTime(f.due_at, now())), h("span", { class: "what" }, f.kind + (f.note ? " · " + f.note : "")),
        h("button", { class: "btn btn-sm", type: "button", onclick: function () { completeFollowup(f.id, function () { openLeadSheet(lead.id); }); } }, "Concluir")));
    });
    body.appendChild(fuBox);
    /* anotações */
    var ta = h("textarea", { rows: "3", maxlength: "4000", placeholder: "Anotação visível só para a equipe…", "aria-label": "Nova anotação" });
    var save = h("button", { class: "btn btn-azul btn-block", type: "button" }, "Salvar anotação");
    save.addEventListener("click", function () {
      var txt = ta.value.trim(); if (!txt) { toast("Escreva a anotação antes de salvar."); return; }
      save.disabled = true;
      must(supabase.from("lead_notes").insert({ lead_id: lead.id, author_name: S.me.name || "", body: txt }), "anotação").then(function () { toast("Anotação salva no CRM."); top = $("sheetBody").scrollTop; return leadDetail(lead.id); })
        .then(function (nd) { if (sheetState.key === "lead:" + lead.id && nd.lead) { renderLeadSheet(nd); $("sheetBody").scrollTop = top; } })
        .catch(function (e) { logErr("anotação", e); toast("Não consegui salvar a anotação.", { error: true }); save.disabled = false; });
    });
    var notes = h("div", { class: "sheet-section" }, h("h3", null, "Anotações"), h("div", { class: "field" }, ta), save);
    d.notes.forEach(function (n) { notes.appendChild(h("div", { class: "note-card" }, n.body, h("small", null, (n.author_name || "equipe") + " · " + C.fmtDateTime(n.created_at, now())))); });
    if (!d.notes.length) notes.appendChild(h("p", { class: "hint" }, "Nenhuma anotação ainda."));
    body.appendChild(notes);
  }
  /* etapa e orçamento do negócio, editáveis sem sair da conversa (o banco decide pelas mesmas permissões do CRM) */
  function fmtEuro(v) { return (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "EUR" }); }
  function dealBlock(lead, deal) {
    var box = h("div", { class: "sheet-section deal-block" }, h("h3", null, "Negócio"));
    box.appendChild(h("p", { class: "hint" }, "Origem: " + (lead.source || "não informada")));
    if (!deal) { box.appendChild(h("p", { class: "hint" }, "Este lead ainda não tem negócio no funil.")); return box; }
    var won = S.stageList.filter(function (st) { return st.is_won; })[0];
    var sel = h("select", { id: "dealStage", "aria-label": "Etapa do negócio" }, S.stageList.map(function (st) {
      return h("option", { value: st.id, disabled: st.is_won ? true : null }, st.label + (st.is_won ? " (feche no computador)" : ""));
    }));
    sel.value = deal.stage;
    var val = h("input", { type: "text", id: "dealValue", inputmode: "decimal", autocomplete: "off", placeholder: "0,00", "aria-label": "Orçamento em euros" });
    val.value = deal.value ? String(deal.value).replace(".", ",") : "";
    var cur = deal.stage;
    sel.addEventListener("change", function () {
      var next = sel.value, prev = cur, st = S.stages[next];
      if (!st || st.is_won) { sel.value = prev; toast("A venda fechada é registrada no CRM do computador.", { ms: 5000 }); return; }
      sel.disabled = true;
      var upd = { stage: next, closed_at: st.is_lost ? new Date().toISOString() : null };
      if (!deal.first_interaction_at && next !== (S.stageList[0] && S.stageList[0].id)) upd.first_interaction_at = new Date().toISOString();
      must(supabase.from("deals").update(upd).eq("id", deal.id).select("id,stage"), "etapa").then(function (rows) {
        if (!rows || !rows.length) throw fail("etapa", { message: "sem permissão" });
        cur = next; deal.stage = next; S.dealsByLead[lead.id] = Object.assign({}, S.dealsByLead[lead.id] || {}, { id: deal.id, stage: next });
        S.leadsStamp = 0; renderChatHead(); renderConvList(); sel.disabled = false;
        toast("Etapa: " + st.label + ".", { action: { label: "Desfazer", fn: function () {
          var back = S.stages[prev]; if (!back) return;
          must(supabase.from("deals").update({ stage: prev, closed_at: back.is_lost ? new Date().toISOString() : null }).eq("id", deal.id), "desfazer etapa").then(function () {
            cur = prev; deal.stage = prev; sel.value = prev; S.dealsByLead[lead.id] = Object.assign({}, S.dealsByLead[lead.id] || {}, { stage: prev }); renderChatHead(); renderConvList(); toast("Etapa voltou para " + back.label + ".");
          }).catch(function (e) { logErr("desfazer etapa", e); toast("Não consegui desfazer.", { error: true }); });
        } } });
      }).catch(function (e) { logErr("etapa", e); sel.value = prev; sel.disabled = false; toast("Não consegui mudar a etapa. Tente de novo.", { error: true }); });
    });
    function saveValue() {
      var raw = val.value.trim().replace(/\./g, "").replace(",", "."), num = raw === "" ? 0 : Number(raw);
      if (!isFinite(num) || num < 0 || num > 99999999) { toast("Digite o orçamento só com números.", { error: true }); val.value = deal.value ? String(deal.value).replace(".", ",") : ""; return; }
      if (num === Number(deal.value || 0)) return;
      must(supabase.from("deals").update({ value: num }).eq("id", deal.id).select("id"), "orçamento").then(function (rows) {
        if (!rows || !rows.length) throw fail("orçamento", { message: "sem permissão" });
        deal.value = num; val.value = num ? String(num).replace(".", ",") : ""; toast("Orçamento salvo: " + fmtEuro(num) + ".");
      }).catch(function (e) { logErr("orçamento", e); toast("Não consegui salvar o orçamento.", { error: true }); });
    }
    val.addEventListener("change", saveValue);
    val.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); val.blur(); } });
    box.appendChild(h("div", { class: "field" }, h("label", { for: "dealStage" }, "Etapa"), sel));
    box.appendChild(h("div", { class: "field" }, h("label", { for: "dealValue" }, "Orçamento (€)"), val));
    void won; return box;
  }
  /* follow-up em um toque (o formulário completo continua em “Agendar”) */
  function quickFollowupBlock(lead) {
    var box = h("div", { class: "sheet-section" }, h("h3", null, "Próximo contato"));
    box.appendChild(h("div", { class: "reschedule" }, C.followupPresets(now()).map(function (p) {
      return h("button", { class: "chip", type: "button", onclick: function (e) {
        var b = e.currentTarget; b.disabled = true;
        must(supabase.from("lead_followups").insert({ lead_id: lead.id, kind: "WhatsApp", note: "", due_at: p.iso, remind_minutes: 0, consultor_id: lead.consultor_id || S.me.id }), "agendar").then(function () {
          toast("Follow-up marcado: " + p.label.toLowerCase() + "."); return refreshFollowups().catch(function () {});
        }).then(function () { if (sheetState.key === "lead:" + lead.id) openLeadSheet(lead.id); })
          .catch(function (er) { logErr("follow-up rápido", er); toast("Não consegui agendar. Tente de novo.", { error: true }); b.disabled = false; });
      } }, p.label);
    })));
    return box;
  }
  /* mesmo efeito do botão de WhatsApp do CRM no computador (aqui, ao enviar uma resposta): lead novo vira "em contato", sai do rodízio e a 1ª interação fica registrada */
  function markContacted(leadId) {
    /* registra a data do último contato e o evento "primeiro contato"/"follow-up" na linha do tempo (o banco decide qual dos dois);
       a chamada vai antes das demais para ler o status "Novo" antes de ele virar "Em contato" */
    var reg = supabase.rpc("lead_registrar_contato", { p_lead: leadId }).then(function (r) { if (r && r.error) logErr("último contato", r.error); }, function () {});
    reg.then(function () { markContactedRest(leadId); });
  }
  function markContactedRest(leadId) {
    try {
      supabase.rpc("rodizio_marcar_contato", { p_lead_id: leadId }).then(function (r) { if (r && r.error) logErr("rodízio", r.error); });
      supabase.from("leads").update({ status: "Em contato", rotation_active: false }).eq("id", leadId).eq("status", "Novo").then(function (r) {
        if (r && r.error) logErr("lead em contato", r.error);
      });
      supabase.from("deals").select("id,stage,first_interaction_at").eq("lead_id", leadId).order("created_at", { ascending: false }).limit(1).then(function (r) {
        var deal = r && r.data && r.data[0]; if (!deal) return;
        var first = S.stageList[0], second = S.stages.contato || S.stageList[1], stamp = new Date().toISOString();
        if (first && second && deal.stage === first.id && !second.is_won && !second.is_lost) {
          return supabase.from("deals").update({ stage: second.id, first_interaction_at: deal.first_interaction_at || stamp }).eq("id", deal.id).eq("stage", first.id).then(function () { S.leadsStamp = 0; });
        }
        if (!deal.first_interaction_at) return supabase.from("deals").update({ first_interaction_at: stamp }).eq("id", deal.id).is("first_interaction_at", null);
      }).catch(function (e) { logErr("negócio", e); });
    } catch (e) { logErr("marcar contato", e); }
  }

  /* ---------------- follow-ups ---------------- */
  function refreshFollowups() {
    return must(supabase.from("lead_followups").select(FU_COLS).eq("done", false).order("due_at").limit(400), "follow-ups").then(function (rows) {
      S.followups = rows || []; S.fuLoaded = true; S.fuError = false;
      return ensureLeads(S.followups.map(function (f) { return f.lead_id; })).then(function () { renderFollowups(); renderTeam(); updateBadges(); });
    }).catch(function (e) { logErr("follow-ups", e); S.fuError = true; renderFollowups(); throw e; });
  }
  function renderFuChips() {
    var wrap = $("fuChipsWrap"), box = $("fuChips"); wrap.hidden = !S.caps.viewAll; clear(box);
    if (!S.caps.viewAll) return;
    [["mine", "Meus"], ["all", "Da equipe"]].forEach(function (d) {
      box.appendChild(h("button", { type: "button", class: "chip", "aria-pressed": S.fuScope === d[0] ? "true" : "false", onclick: function () { S.fuScope = d[0]; renderFuChips(); renderFollowups(); } }, d[1]));
    });
  }
  function renderFollowups() {
    var body = $("fuBody"), top = body.scrollTop; clear(body);
    if (!S.fuLoaded) { body.appendChild(S.fuError ? stateBox("Não consegui carregar os follow-ups", "Confira a conexão e tente de novo.", retryBtn(function () { refreshFollowups().catch(function () {}); })) : loadingLines(4)); return; }
    var all = S.caps.viewAll && S.fuScope === "all", list = all ? S.followups : myFollowups();
    var waiting = S.convsLoaded ? myConvs().filter(function (c) { return C.isWaiting(c) && (all || ownerOf(c) === S.me.id); }) : [];
    var sum = $("hojeSub"); if (sum) sum.textContent = list.length + (list.length === 1 ? " follow-up" : " follow-ups") + " · " + waiting.length + (waiting.length === 1 ? " conversa aguardando" : " conversas aguardando");
    if (!list.length && !waiting.length) { body.appendChild(stateBox("Dia em dia", "Nenhum follow-up pendente nem conversa esperando resposta. Agende o próximo passo de cada conversa no botão “Novo”.")); return; }
    var waitGroup = function () {
      if (!waiting.length) return;
      body.appendChild(h("div", { class: "group-head" }, "Aguardando sua resposta (" + waiting.length + ")"));
      waiting.sort(function (a, b) { return (C.waitingMinutes(b, now()) || 0) - (C.waitingMinutes(a, now()) || 0); }).forEach(function (c) { body.appendChild(convItem(c)); });
    };
    var groups = C.groupFollowups(list, now()), placed = false;
    groups.forEach(function (g) {
      if (!placed && g.key !== "overdue" && g.key !== "today") { waitGroup(); placed = true; }
      body.appendChild(h("div", { class: "group-head" + (g.key === "overdue" ? " late" : "") }, g.label + " (" + g.items.length + ")"));
      g.items.forEach(function (f) { body.appendChild(followupItem(f, g.key)); });
    });
    if (!placed) waitGroup();
    body.scrollTop = top;
  }
  function followupItem(f, bucket) {
    var lead = S.leadsById[f.lead_id], name = lead ? lead.name : "Lead", d = new Date(f.due_at);
    var dayTxt = bucket === "later" || bucket === "overdue" ? C.fmtDateTime(f.due_at, now()).split(" · ")[0] : (bucket === "today" ? "hoje" : "amanhã");
    var ownerName = S.caps.viewAll && S.fuScope === "all" ? nameOf(f.consultor_id || f.created_by, "") : "";
    var item = h("div", { class: "fu-item" + (bucket === "overdue" ? " overdue" : "") },
      h("div", { class: "fu-when" }, h("b", null, C.fmtClock(f.due_at)), h("span", null, dayTxt)),
      h("div", { class: "fu-main" },
        h("h3", null, h("button", { type: "button", onclick: function () { openLeadSheet(f.lead_id); } }, name)),
        h("p", null, f.kind + (f.note ? " · " + f.note : "") + (ownerName ? " · " + ownerName : "")),
        h("div", { class: "fu-actions" },
          h("button", { class: "btn btn-azul btn-sm", type: "button", onclick: function () { completeFollowup(f.id); } }, ic("check"), "Concluir"),
          h("button", { class: "btn btn-sm", type: "button", "aria-expanded": S.fuResched === f.id ? "true" : "false", onclick: function () { S.fuResched = S.fuResched === f.id ? null : f.id; renderFollowups(); } }, "Reagendar")),
        S.fuResched === f.id ? h("div", { class: "reschedule" }, C.followupPresets(now()).map(function (p) {
          return h("button", { class: "chip", type: "button", onclick: function () { rescheduleFollowup(f.id, p.iso, p.label); } }, p.label);
        })) : null));
    void d; return item;
  }
  function completeFollowup(id, then) {
    must(supabase.from("lead_followups").update({ done: true, done_at: new Date().toISOString() }).eq("id", id), "concluir").then(function () {
      S.followups = S.followups.filter(function (f) { return f.id !== id; }); renderFollowups(); renderTeam(); updateBadges();
      toast("Follow-up concluído.", { action: { label: "Desfazer", fn: function () { undoFollowup(id); } } });
      if (then) then();
    }).catch(function (e) { logErr("concluir follow-up", e); toast("Não consegui concluir. Tente de novo.", { error: true }); });
  }
  function undoFollowup(id) {
    must(supabase.from("lead_followups").update({ done: false, done_at: null }).eq("id", id), "desfazer").then(refreshFollowups).then(function () { toast("Follow-up voltou para a lista."); })
      .catch(function (e) { logErr("desfazer follow-up", e); toast("Não consegui desfazer.", { error: true }); });
  }
  function rescheduleFollowup(id, iso, label) {
    must(supabase.from("lead_followups").update({ due_at: iso, snoozed_until: null }).eq("id", id), "reagendar").then(function () {
      S.fuResched = null; return refreshFollowups();
    }).then(function () { toast("Follow-up reagendado: " + label.toLowerCase() + "."); })
      .catch(function (e) { logErr("reagendar", e); toast("Não consegui reagendar.", { error: true }); });
  }
  function openFollowupForm(ctx) {
    var lead = ctx.lead || null, chosen = lead, presets = C.followupPresets(now());
    openSheet({ key: "followup", title: "Novo follow-up", back: ctx.back || null, keepFocus: false, render: function (body) {
      var pickBox = h("div", { class: "field" });
      var leadLabel = h("p", { class: "hint" });
      function showChosen() { leadLabel.textContent = chosen ? "Lead: " + chosen.name : ""; }
      if (!lead) {
        var search = h("input", { type: "search", placeholder: "Buscar lead por nome, e-mail ou telefone", autocomplete: "off", "aria-label": "Buscar lead" }), results = h("div", { class: "pick-list", hidden: true }), tmr = 0;
        search.addEventListener("input", function () {
          clearTimeout(tmr); var f = C.leadSearchFilter(search.value);
          if (!f) { results.hidden = true; return; }
          tmr = setTimeout(function () {
            must(supabase.from("leads").select(LEAD_COLS).eq("active", true).or(f).order("created_at", { ascending: false }).limit(8), "buscar leads").then(function (rows) {
              clear(results); results.hidden = false;
              if (!rows || !rows.length) { results.appendChild(h("div", { class: "pick-item" }, "Nenhum lead encontrado.")); return; }
              rows.forEach(function (l) {
                S.leadsById[l.id] = l;
                results.appendChild(h("button", { class: "pick-item", type: "button", onclick: function () { chosen = l; showChosen(); results.hidden = true; search.value = l.name; } }, l.name, h("small", null, [l.source, C.fmtPhone(C.leadDigits(l))].filter(Boolean).join(" · "))));
              });
            }).catch(function (e) { logErr("buscar leads", e); });
          }, 280);
        });
        pickBox.appendChild(h("label", { for: "fuLeadSearch" }, "Lead")); search.id = "fuLeadSearch"; pickBox.appendChild(search); pickBox.appendChild(results);
      }
      showChosen();
      var date = h("input", { type: "date", id: "fuDate" }), time = h("input", { type: "time", id: "fuTime" });
      function setWhen(iso) { var p = C.toLocalInputs(iso); date.value = p.date; time.value = p.time; }
      var def = presets.filter(function (p) { return p.id === "tomorrow9"; })[0] || presets[0]; setWhen(def.iso);
      var presetRow = h("div", { class: "preset-row" }, presets.map(function (p) { return h("button", { class: "chip", type: "button", onclick: function () { setWhen(p.iso); } }, p.label); }));
      var kind = h("select", { id: "fuKind" }, C.FOLLOWUP_KINDS.map(function (k) { return h("option", { value: k }, k); }));
      var remind = h("select", { id: "fuRemind" }, C.REMIND_OPTIONS.map(function (r) { return h("option", { value: r.min }, r.label); })); remind.value = "15";
      var note = h("textarea", { id: "fuNote", rows: "2", maxlength: "500", placeholder: "O que combinar ou lembrar (opcional)" });
      var err = h("div", { class: "form-alert error", role: "alert", hidden: true });
      var save = h("button", { class: "btn btn-primary btn-block", type: "submit" }, "Agendar follow-up");
      var form = h("form", { novalidate: true }, lead ? h("div", { class: "field" }, leadLabel) : [pickBox, leadLabel],
        h("span", { class: "field-label" }, "Quando"), presetRow,
        h("div", { class: "two-fields" }, h("div", { class: "field" }, h("label", { for: "fuDate" }, "Data"), date), h("div", { class: "field" }, h("label", { for: "fuTime" }, "Hora"), time)),
        h("div", { class: "two-fields" }, h("div", { class: "field" }, h("label", { for: "fuKind" }, "Tipo"), kind), h("div", { class: "field" }, h("label", { for: "fuRemind" }, "Lembrete"), remind)),
        h("div", { class: "field" }, h("label", { for: "fuNote" }, "Observação"), note), err, save);
      form.addEventListener("submit", function (e) {
        e.preventDefault(); err.hidden = true;
        if (!chosen) { err.textContent = "Escolha o lead do follow-up."; err.hidden = false; return; }
        var due = C.combineDateTime(date.value, time.value);
        if (!due) { err.textContent = "Escolha a data e a hora."; err.hidden = false; return; }
        save.disabled = true;
        must(supabase.from("lead_followups").insert({ lead_id: chosen.id, kind: kind.value, note: note.value.trim(), due_at: due, remind_minutes: +remind.value || 0, consultor_id: chosen.consultor_id || S.me.id }), "agendar").then(function () {
          toast("Follow-up agendado: " + C.fmtDateTime(due, now()) + "."); return refreshFollowups().catch(function () {});
        }).then(function () { if (ctx.back) ctx.back(); else closeSheet(); })
          .catch(function (e2) { logErr("agendar", e2); err.textContent = "Não consegui agendar. Confira a conexão e tente de novo."; err.hidden = false; save.disabled = false; });
      });
      body.appendChild(form);
    } });
  }

  /* ---------------- leads ---------------- */
  function loadLeads(reset) {
    var L = S.leads; if (L.loading) return Promise.resolve();
    if (reset) { L.items = []; L.done = false; L.loaded = false; L.error = false; }
    L.loading = true; renderLeadList();
    var from = L.items.length, tok = L.q;
    var q = supabase.from("leads").select(LEAD_COLS).eq("active", true), f = C.leadSearchFilter(L.q);
    if (f) q = q.or(f);
    q = q.order("created_at", { ascending: false }).order("id", { ascending: true }).range(from, from + LEADS_PAGE - 1);
    return must(q, "leads").then(function (rows) {
      if (tok !== S.leads.q) return;
      rows = rows || []; rows.forEach(function (l) { S.leadsById[l.id] = l; });
      L.items = L.items.concat(rows); L.done = rows.length < LEADS_PAGE; L.loaded = true; L.error = false;
      return ensureLeads(rows.map(function (l) { return l.id; }), true);
    }).catch(function (e) { logErr("leads", e); L.error = true; L.loaded = true; })
      .then(function () { L.loading = false; renderLeadChips(); renderLeadList(); });
  }
  function leadConv(lead) { var r = null; S.convs.forEach(function (c) { if (c.lead_id === lead.id) r = c; }); return r; }
  function nextFollowup(leadId) { var best = null; S.followups.forEach(function (f) { if (f.lead_id === leadId && (!best || Date.parse(f.due_at) < Date.parse(best.due_at))) best = f; }); return best; }
  function renderLeadChips() {
    var box = $("leadChips"); clear(box);
    [["todos", "Todos"], ["aguardando", "Aguardando"], ["semfu", "Sem follow-up"], ["quentes", "Quentes"]].forEach(function (d) {
      box.appendChild(h("button", { type: "button", class: "chip", "aria-pressed": S.leads.filter === d[0] ? "true" : "false", onclick: function () { S.leads.filter = d[0]; renderLeadChips(); renderLeadList(); } }, d[1]));
    });
  }
  function renderLeadList() {
    var L = S.leads, body = $("leadBody"), top = body.scrollTop; clear(body);
    if (!L.loaded) { body.appendChild(L.error ? stateBox("Não consegui carregar os leads", "Confira a conexão e tente de novo.", retryBtn(function () { loadLeads(true); })) : loadingLines(5)); return; }
    var items = L.items.filter(function (l) {
      if (L.filter === "aguardando") { var c = leadConv(l); return c && C.isWaiting(c); }
      if (L.filter === "semfu") return !nextFollowup(l.id);
      if (L.filter === "quentes") return C.norm(l.temperature) === "quente";
      return true;
    });
    if (!items.length) {
      body.appendChild(L.q.trim() ? stateBox("Nenhum lead encontrado", "Nenhum lead combina com a busca.")
        : L.filter !== "todos" ? stateBox("Nenhum lead neste filtro", "Troque o filtro para ver os outros." + (L.done ? "" : " Toque em “Carregar mais” para olhar mais leads."))
        : S.caps.viewAll ? stateBox("Nenhum lead ainda", "Os leads cadastrados no CRM aparecem aqui.") : stateBox("Nenhum lead com você", "Quando a gestão passar um lead para você, ele aparece aqui."));
    }
    items.forEach(function (l) {
      var st = stageLabel(l), fu = nextFollowup(l.id), cv = leadConv(l), w = cv ? C.waitingMinutes(cv, now()) : null, meta = [];
      if (st) meta.push(tag(st, "stage"));
      if (l.temperature) meta.push(tag(l.temperature));
      if (l.source) meta.push(tag(l.source));
      if (w != null) meta.push(tag("esperando há " + C.fmtDuration(w), C.waitLevel(w)));
      if (S.caps.viewAll) meta.push(tag(l.consultor_id ? (l.consultor_id === S.me.id ? "Minha" : nameOf(l.consultor_id, "Outro consultor")) : "Sem consultor", l.consultor_id === S.me.id ? "mine" : ""));
      var late = fu && C.followupBucket(fu.due_at, now()) === "overdue";
      body.appendChild(h("button", { type: "button", class: "list-item", onclick: function () { openLeadChat(l.id); } }, avatar(l.name),
        h("span", { class: "li-main" },
          h("span", { class: "li-top" }, h("span", { class: "li-name" }, l.name), h("span", { class: "li-time" }, C.fmtListTime(l.created_at, now()))),
          h("span", { class: "li-prev" }, fu ? "Follow-up: " + C.fmtDateTime(fu.due_at, now()) + (late ? " (atrasado)" : "") : "Sem follow-up agendado"),
          h("span", { class: "li-meta" }, meta))));
    });
    if (!L.done) body.appendChild(h("div", { class: "more-row" }, h("button", { class: "btn btn-sm", type: "button", disabled: L.loading, onclick: function () { loadLeads(false); } }, L.loading ? "Carregando…" : "Carregar mais")));
    body.scrollTop = top;
  }

  /* ---------------- fila e equipe (gestão) ---------------- */
  function renderQueue() { if (S.convFilter === "fila") renderConvList(); }
  function renderQueueInto(body) {
    var top = body.scrollTop, list = queueConvs();
    body.appendChild(h("p", { class: "view-sub queue-sub" }, S.caps.assign ? "Conversas do WhatsApp oficial que ainda não têm consultor. Assuma ou atribua." : "Conversas que ainda não têm consultor. Quem distribui é gerente ou ADM."));
    if (!S.convsLoaded) { body.appendChild(S.convsError ? stateBox("Não consegui carregar a fila", "Confira a conexão e tente de novo.", retryBtn(function () { refreshConvs({ manual: true }).catch(function () {}); })) : loadingLines(3)); return; }
    if (!list.length) { body.appendChild(stateBox("Fila vazia", "Nenhuma conversa esperando por consultor.")); return; }
    list.forEach(function (c) {
      var title = C.convTitle(c, null), w = C.waitingMinutes(c, now()), meta = [];
      if (w != null) meta.push(tag("esperando há " + C.fmtDuration(w), C.waitLevel(w)));
      if (c.is_test) meta.push(tag("teste"));
      body.appendChild(h("div", { class: "list-item", "data-conv": c.id, onclick: function (e) { if (!e.target.closest("button")) openChat(c.id); } },
        avatar(title),
        h("span", { class: "li-main" },
          h("span", { class: "li-top" }, h("button", { type: "button", class: "li-name linklike", onclick: function () { openChat(c.id); } }, title), h("span", { class: "li-time" }, C.fmtListTime(c.last_message_at, now()))),
          h("span", { class: "li-prev" }, c.preview || "…"),
          meta.length ? h("span", { class: "li-meta" }, meta) : null,
          S.caps.assign ? h("span", { class: "li-meta" },
            h("button", { class: "btn btn-azul btn-sm", type: "button", onclick: function () { doAssign(c.id, S.me.id); } }, "Assumir"),
            h("button", { class: "btn btn-sm", type: "button", onclick: function () { openAssignSheet(c.id); } }, "Atribuir…")) : null)));
    });
    body.scrollTop = top;
  }
  function loadOf(id) {
    var mine = myConvs().filter(function (c) { return ownerOf(c) === id; });
    return { open: mine.length, wait: mine.filter(C.isWaiting).length, late: S.followups.filter(function (f) { return (f.consultor_id || f.created_by) === id && C.followupBucket(f.due_at, now()) === "overdue"; }).length };
  }
  function renderTeam() {
    if (!S.caps || !S.caps.viewAll) return;
    var body = $("equipeBody"), top = body.scrollTop; clear(body);
    if (!S.team.length) { body.appendChild(stateBox("Equipe não carregada", "Tente de novo em instantes.")); return; }
    S.team.forEach(function (p) {
      var l = loadOf(p.id);
      body.appendChild(h("div", { class: "team-card" }, avatar(p.name), h("div", { class: "team-main" }, h("b", null, p.name + (p.id === S.me.id ? " (você)" : "")), h("span", null, p.role + (p.secondary_role ? " · " + p.secondary_role : ""))),
        h("div", { class: "team-stats" }, h("div", null, h("b", null, l.open), h("span", null, "conversas")), h("div", null, h("b", null, l.wait), h("span", null, "esperando")), h("div", null, h("b", { class: l.late ? "red" : "" }, l.late), h("span", null, "atrasados")))));
    });
    body.scrollTop = top;
  }
  var ASSIGN_ERRORS = {
    sem_permissao: "Só gerente e ADM distribuem a fila.", conversa_nao_encontrada: "Esta conversa não existe mais.",
    consultor_invalido: "Essa pessoa não pode receber conversas.", conversa_de_lead_existente: "Esta conversa já tem um lead. Trocar o dono é feito no CRM do computador."
  };
  function doAssign(convId, userId) {
    var c = findConv(convId), who = userId === S.me.id ? "você" : nameOf(userId, "o consultor");
    supabase.rpc("wa_assign", { p_conv: convId, p_consultor: userId }).then(function (r) {
      if (r.error) throw fail("atribuir", r.error);
      if (sheetState.open) closeSheet(); toast("Conversa" + (c ? " de " + C.convTitle(c, null) : "") + " atribuída a " + who + ".");
      return refreshConvs({ silent: true });
    }).catch(function (e) {
      logErr("atribuir", e); var raw = (e.detail && e.detail.message) || e.message || "", key = Object.keys(ASSIGN_ERRORS).filter(function (k) { return raw.indexOf(k) >= 0; })[0];
      toast(key ? ASSIGN_ERRORS[key] : "Não consegui atribuir. Tente de novo.", { error: true });
    });
  }
  /* ficha do lead dentro da conversa: cria o lead (conversa sem lead) ou completa o que já existe; o banco confere quem pode (wa_salvar_lead) */
  var LEAD_CATEGORIES = ["Intercâmbio de Idiomas", "High School", "Au Pair", "Work and Travel", "Graduação/Pós no Exterior", "Vistos e Documentação", "Outro"];
  var LEAD_FORM_ERRORS = {
    sem_acesso: "Esta conversa não está com você. Peça para a gestão atribuir.",
    sem_login: "Sua sessão expirou. Entre de novo.",
    nome_invalido: "Escreva o nome do cliente (pelo menos 2 letras).",
    email_invalido: "Confira o e-mail: parece incompleto.",
    categoria_invalida: "Escolha uma categoria da lista.",
    consultor_invalido: "Escolha quem vai atender esta conversa.",
    conversa_de_teste: "Conversa de teste não vira lead.",
    conversa_nao_encontrada: "Não achei esta conversa. Atualize a tela."
  };
  function leadFormError(err) {
    var raw = (err && (err.message || (err.detail && err.detail.message))) || "";
    var key = Object.keys(LEAD_FORM_ERRORS).filter(function (k) { return raw.indexOf(k) >= 0; })[0];
    return key ? LEAD_FORM_ERRORS[key] : "Não consegui salvar. Tente de novo.";
  }
  function openLeadForm(convId) {
    var c = findConv(convId); if (!c || isVirtual(c)) return;
    var lead = convLead(c);
    openSheet({ key: "leadform", title: lead ? "Dados do lead" : "Cadastrar lead", sub: lead ? "Complete o que o cliente contou. Campo em branco não apaga o que já está salvo." : "O app já trouxe o nome e o telefone da conversa.", keepFocus: false, render: function (body) {
      if (!lead) { renderLeadForm(body, c, null); return; }
      body.appendChild(loadingLines(4));
      must(supabase.from("leads").select("id,name,email,category,pretende_vir,como_conheceu").eq("id", lead.id).limit(1), "lead").then(function (rows) {
        if (sheetState.key !== "leadform") return;
        renderLeadForm(clear($("sheetBody")), c, (rows && rows[0]) || lead);
      }).catch(function (e) { logErr("ficha do lead", e); if (sheetState.key === "leadform") { clear($("sheetBody")).appendChild(stateBox("Não consegui abrir a ficha", "Confira a conexão e tente de novo.")); } });
    } });
  }
  function renderLeadForm(body, c, lead) {
    var isNew = !lead, startName = lead ? lead.name : (c.contact_name || "");
    if (/^WhatsApp \+/.test(startName)) startName = "";
    var f = {
      name: h("input", { type: "text", id: "lfName", maxlength: "120", autocomplete: "off" }),
      email: h("input", { type: "email", id: "lfEmail", maxlength: "200", autocomplete: "off", inputmode: "email" }),
      cat: h("select", { id: "lfCat" }, [h("option", { value: "" }, isNew ? "Outro (padrão)" : "Manter como está")].concat(LEAD_CATEGORIES.map(function (k) { return h("option", { value: k }, k); }))),
      pre: h("input", { type: "text", id: "lfPre", maxlength: "80", autocomplete: "off", placeholder: "Ex.: abril de 2027, em 6 meses" }),
      como: h("input", { type: "text", id: "lfComo", maxlength: "120", autocomplete: "off", placeholder: "Ex.: Instagram, indicação de amigo" }),
      obs: h("textarea", { id: "lfObs", rows: "3", maxlength: "1000", placeholder: "O que o cliente contou: destino, duração, dúvidas…" })
    };
    f.name.value = startName; f.email.value = (lead && lead.email) || ""; f.cat.value = (lead && lead.category) || "";
    f.pre.value = (lead && lead.pretende_vir) || ""; f.como.value = (lead && lead.como_conheceu) || "";
    var who = null;
    if (isNew && S.caps.assign) {
      who = h("select", { id: "lfWho" }, [h("option", { value: "" }, "Escolha quem atende")].concat(S.team.map(function (p) { return h("option", { value: p.id }, p.name + (p.id === S.me.id ? " (você)" : "")); })));
      who.value = c.consultor_id || "";
    }
    var err = h("div", { class: "form-alert error", role: "alert", hidden: true });
    var save = h("button", { class: "btn btn-primary btn-block", type: "button" }, isNew ? "Cadastrar lead" : "Salvar dados");
    function field(label, el, id) { return h("div", { class: "field" }, h("label", { for: id }, label), el); }
    body.appendChild(h("p", { class: "hint" }, "Telefone: " + C.fmtPhone(c.phone)));
    body.appendChild(field("Nome do cliente", f.name, "lfName"));
    body.appendChild(field("E-mail", f.email, "lfEmail"));
    body.appendChild(field("Categoria", f.cat, "lfCat"));
    body.appendChild(field("Quando pretende viajar", f.pre, "lfPre"));
    body.appendChild(field("Como conheceu a Peregrinos", f.como, "lfComo"));
    if (who) body.appendChild(field("Quem atende", who, "lfWho"));
    body.appendChild(field(isNew ? "Observação" : "Acrescentar observação", f.obs, "lfObs"));
    body.appendChild(err); body.appendChild(save);
    save.addEventListener("click", function () {
      err.hidden = true;
      if (C.cleanTemplateParam(f.name.value).length < 2) { err.textContent = LEAD_FORM_ERRORS.nome_invalido; err.hidden = false; return; }
      if (who && !who.value) { err.textContent = LEAD_FORM_ERRORS.consultor_invalido; err.hidden = false; return; }
      save.disabled = true;
      supabase.rpc("wa_salvar_lead", { p_conv: c.id, p_name: f.name.value, p_email: f.email.value, p_category: f.cat.value, p_pretende: f.pre.value, p_como: f.como.value, p_obs: f.obs.value, p_consultor: who ? who.value : null }).then(function (r) {
        if (r.error) throw fail("lead", r.error);
        toast(isNew ? "Lead cadastrado no CRM." : "Dados salvos no CRM.");
        S.leadsStamp = 0; closeSheet({ noFocus: true });
        return refreshConvs({ silent: true }).catch(function () {}).then(function () { if (S.chat.id === c.id) { renderChatHead(); renderQuickBar(); } });
      }).catch(function (e) { logErr("salvar lead", e); err.textContent = leadFormError(e); err.hidden = false; save.disabled = false; });
    });
  }
  function openAssignSheet(convId) {
    var c = findConv(convId); if (!c) return;
    openSheet({ key: "assign", title: "Atribuir conversa", sub: "Quem vai atender " + C.convTitle(c, convLead(c)) + "?", render: function (body) {
      var box = h("div", { class: "assign-list" });
      S.team.forEach(function (p) {
        var l = loadOf(p.id);
        box.appendChild(h("button", { class: "assign-opt", type: "button", onclick: function () { doAssign(convId, p.id); } }, avatar(p.name), h("span", null, h("b", null, p.name + (p.id === S.me.id ? " (você)" : "")), h("span", null, p.role + " · " + l.open + " conversas · " + l.wait + " esperando"))));
      });
      body.appendChild(box);
    } });
  }
  function openContactSheet(convId) {
    var c = findConv(convId); if (!c) return;
    var lead = convLead(c);
    if (lead) { openLeadSheet(lead.id); return; }
    openSheet({ key: "contact", title: C.convTitle(c, null), render: function (body) {
      body.appendChild(h("dl", { class: "kv" }, [["Telefone", C.fmtPhone(c.phone)], ["Nome no WhatsApp", c.contact_name || "—"], ["Primeira mensagem", C.fmtDateTime(c.created_at, now())], ["Situação", "Sem lead e sem consultor"]].map(function (p) { return h("div", null, h("dt", null, p[0]), h("dd", null, p[1])); })));
      body.appendChild(h("div", { class: "sheet-section" },
        !c.is_test ? h("button", { class: "btn btn-primary btn-block", type: "button", onclick: function () { openLeadForm(c.id); } }, ic("users"), "Cadastrar lead") : null,
        h("div", { class: "lock-note" }, ic("lock"), h("span", null, "O lead também é criado quando a conversa é atribuída a um consultor. " + (S.caps.assign ? "Use o botão Atribuir." : "Quem distribui é gerente ou ADM.")))));
    } });
  }

  /* ---------------- navegação ---------------- */
  function navDefs() {
    return [["conversas", "Conversas", "chat"], ["hoje", "Hoje", "clock"], ["crm", "CRM", "users"]];
  }
  function buildNav() {
    var nav = clear($("bottomNav"));
    navDefs().forEach(function (d) {
      nav.appendChild(h("button", { type: "button", "data-tab": d[0], "aria-selected": "false", onclick: function () { switchTab(d[0]); } }, ic(d[2]), d[1], h("span", { class: "badge", hidden: true })));
    });
  }
  var LEGACY_TABS = { leads: "crm", equipe: "crm", followups: "hoje", fila: "conversas" };
  function switchTab(tab) {
    if (LEGACY_TABS[tab]) { if (tab === "equipe" && S.caps && S.caps.viewAll) S.crmSeg = "equipe"; if (tab === "fila" && S.caps && S.caps.viewAll) S.convFilter = "fila"; tab = LEGACY_TABS[tab]; }
    if (navDefs().every(function (d) { return d[0] !== tab; })) tab = "conversas";
    S.tab = tab; try { sessionStorage.setItem("consultores-tab", tab); } catch (e) { /* sem armazenamento */ }
    var seg = S.caps && S.caps.viewAll && S.crmSeg === "equipe" ? "equipe" : "leads";
    var show = { conversas: tab === "conversas", followups: tab === "hoje", leads: tab === "crm" && seg === "leads", equipe: tab === "crm" && seg === "equipe" };
    Object.keys(show).forEach(function (t) { var v = $("view-" + t); if (v) v.hidden = !show[t]; });
    [].forEach.call(document.querySelectorAll("#bottomNav button"), function (b) { b.setAttribute("aria-selected", b.getAttribute("data-tab") === tab ? "true" : "false"); });
    if (tab === "conversas") { renderConvChips(); renderConvList(); }
    if (tab === "crm") { renderCrmSeg(); if (seg === "leads" && !S.leads.loaded && !S.leads.loading) loadLeads(true); if (seg === "equipe") renderTeam(); }
    if (tab === "hoje") { renderFuChips(); renderFollowups(); }
  }
  function renderCrmSeg() {
    ["crmSeg", "crmSeg2"].forEach(function (id) {
      var box = $(id); if (!box) return; clear(box); box.hidden = !(S.caps && S.caps.viewAll);
      if (box.hidden) return;
      [["leads", "Leads"], ["equipe", "Equipe"]].forEach(function (d) {
        box.appendChild(h("button", { type: "button", "aria-pressed": S.crmSeg === d[0] ? "true" : "false", onclick: function () { S.crmSeg = d[0]; switchTab("crm"); } }, d[1]));
      });
    });
  }

  /* ---------------- avisos no celular (Web Push) ---------------- */
  var PUSH_ASKED = "consultores-push-asked";
  function pushSupported() { return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window; }
  function isIos() { return /iphone|ipad|ipod/i.test(navigator.userAgent || "") || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1); }
  function isStandalone() { return (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true; }
  function pushRegistration() { return navigator.serviceWorker.getRegistration("/consultores/"); }
  function currentPushSub() { return pushRegistration().then(function (reg) { return reg && reg.pushManager ? reg.pushManager.getSubscription() : null; }); }
  function pushState() {
    if (!pushSupported()) return Promise.resolve(isIos() && !isStandalone() ? "ios_instalar" : "sem_suporte");
    if (Notification.permission === "denied") return Promise.resolve("bloqueado");
    return currentPushSub().then(function (sub) { return sub && Notification.permission === "granted" ? "ligado" : "desligado"; }).catch(function () { return "desligado"; });
  }
  var PUSH_TEXT = { ligado: "Avisos ligados neste aparelho · desligar", desligado: "Ligar avisos neste aparelho", bloqueado: "Avisos bloqueados no navegador",
    ios_instalar: "Avisos: instale o app (Compartilhar › Adicionar à Tela de Início)", sem_suporte: "Este navegador não tem avisos no celular" };
  function paintPushBtn() {
    var btn = $("pushBtn"); if (!btn || !S.me) return Promise.resolve();
    return pushState().then(function (st) {
      btn.hidden = false; btn.setAttribute("data-state", st); $("pushBtnText").textContent = PUSH_TEXT[st];
      btn.disabled = st === "bloqueado" || st === "ios_instalar" || st === "sem_suporte";
    });
  }
  function registerDevice(sub) {
    var j = sub.toJSON(), k = j.keys || {};
    return supabase.rpc("push_register", { p_endpoint: sub.endpoint, p_p256dh: k.p256dh || "", p_auth: k.auth || "", p_ua: navigator.userAgent || "" }).then(function (r) { if (r.error) throw fail("registrar aparelho", r.error); });
  }
  function enablePush() {
    return supabase.functions.invoke("push-send", { method: "GET" }).then(function (r) {
      var d = r && r.data;
      if (!d || !d.configured || !d.key) { toast("Os avisos ainda não foram ligados pela equipe técnica.", { ms: 5000 }); return null; }
      return Notification.requestPermission().then(function (perm) {
        if (perm !== "granted") { toast(perm === "denied" ? "Sem permissão: libere as notificações deste site nas configurações do navegador." : "Tudo bem. Você pode ligar depois pelo menu da conta.", { ms: 5500 }); return null; }
        return pushRegistration().then(function (reg) {
          if (!reg) throw new Error("sem service worker");
          return reg.pushManager.getSubscription().then(function (old) { return old || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: C.urlB64ToBytes(d.key) }); });
        }).then(function (sub) { return registerDevice(sub).then(function () { toast("Avisos ligados neste aparelho."); }); });
      });
    }).catch(function (e) { logErr("ligar avisos", e); toast("Não consegui ligar os avisos agora. Tente de novo.", { error: true }); }).then(paintPushBtn);
  }
  function disablePush() {
    return currentPushSub().then(function (sub) {
      if (!sub) return null;
      var ep = sub.endpoint;
      return supabase.rpc("push_unregister", { p_endpoint: ep }).then(function () { return sub.unsubscribe(); });
    }).then(function () { toast("Avisos desligados neste aparelho."); })
      .catch(function (e) { logErr("desligar avisos", e); toast("Não consegui desligar agora.", { error: true }); }).then(paintPushBtn);
  }
  /* ao entrar: se o aparelho já tem aviso ligado, garante que ele pertence a QUEM entrou (troca de usuário no mesmo celular) */
  function syncPushOnEnter() {
    if (!pushSupported() || Notification.permission !== "granted") return Promise.resolve();
    return currentPushSub().then(function (sub) { if (sub) return registerDevice(sub); }).catch(function (e) { logErr("renovar aparelho", e); });
  }
  /* uma vez por aparelho: oferece ligar os avisos */
  function offerPushOnce() {
    try { if (localStorage.getItem(PUSH_ASKED)) return; } catch (e) { return; }
    if (!pushSupported() || Notification.permission !== "default") return;
    try { localStorage.setItem(PUSH_ASKED, "1"); } catch (e) { /* sem armazenamento */ }
    setTimeout(function () { if (S.me) toast("Quer receber aviso de cliente novo e de resposta?", { ms: 12000, action: { label: "Ligar avisos", fn: enablePush } }); }, 2500);
  }
  /* o aparelho sai da conta: para de receber os avisos desta pessoa (volta ao entrar de novo) */
  function dropDeviceOnLogout() {
    if (!pushSupported()) return Promise.resolve();
    return currentPushSub().then(function (sub) { return sub ? supabase.rpc("push_unregister", { p_endpoint: sub.endpoint }) : null; }).catch(function () { /* melhor esforço */ });
  }
  /* destino vindo do aviso (?open= no endereço ou clique na notificação com o app já aberto) */
  function openTarget(t) {
    if (!t || !S.me || !S.caps || !S.caps.allowed) return;
    if (t.kind === "hoje") { closeSheetNow(); switchTab("hoje"); return; }
    if (t.kind === "conv") {
      var go = function () { if (findConv(t.id)) { closeSheetNow(); switchTab("conversas"); openChat(t.id); return true; } return false; };
      if (!go()) refreshConvs({ silent: true }).catch(function () {}).then(function () { if (!go()) toast("Esta conversa não está mais disponível para você."); });
      return;
    }
    if (t.kind === "lead") {
      ensureLeads([t.id]).catch(function () {}).then(function () { closeSheetNow(); if (S.leadsById[t.id]) openLeadChat(t.id); else toast("Este lead não está mais disponível para você."); });
    }
  }
  function takePendingOpen() {
    var t = null;
    try { var u = new URL(location.href); t = C.parseOpen(u.searchParams.get("open")); if (u.searchParams.has("open")) { u.searchParams.delete("open"); history.replaceState(history.state, "", u.pathname + (u.search || "") + u.hash); } } catch (e) { /* sem URL */ }
    return t;
  }

  /* ---------------- ciclo de vida ---------------- */
  function show(which) {
    $("screenBoot").hidden = which !== "boot"; $("screenLogin").hidden = which !== "login"; $("screenBlocked").hidden = which !== "blocked"; $("app").hidden = which !== "app";
    document.body.classList.toggle("booting", which === "boot");
  }
  function showLogin() { show("login"); $("loginEmail").focus(); }
  function loginAlert(id, msg) { var el = $(id); el.textContent = msg || ""; el.hidden = !msg; }
  function paintMe() {
    var a = $("meAvatar"); a.textContent = C.initials(S.me.name); a.style.background = C.colorFor(S.me.name);
    $("meName").textContent = S.me.name; $("meRole").textContent = S.me.role + (S.me.secondaryRole ? " · " + S.me.secondaryRole : "");
  }
  function enter(sess) {
    var pendingOpen = (S && S.pendingOpen) || takePendingOpen();
    S = freshState(); S.me = sess; S.caps = C.capsFor(sess); S.pendingOpen = pendingOpen;
    try { S.tab = sessionStorage.getItem("consultores-tab") || "conversas"; } catch (e) { /* sem armazenamento */ }
    if (!S.caps.allowed) { show("blocked"); return Promise.resolve(); }
    paintMe(); buildNav(); renderConvChips(); renderLeadChips(); renderFuChips(); renderConvList(); renderFollowups(); renderQuickBar();
    $("chat").hidden = true; $("detailEmpty").hidden = false; document.body.classList.remove("chat-open");
    show("app"); switchTab(S.tab);
    var jobs = [loadStages(), loadProfiles(), loadQuick(), refreshConvs({ silent: true }), refreshFollowups()];
    return Promise.all(jobs.map(function (p) { return p.catch(function (e) { logErr("carga inicial", e); }); })).then(function () {
      if (!S.convsLoaded) { S.convsError = true; renderConvList(); }
      renderConvChips(); renderConvList(); renderQueue(); renderTeam(); renderFollowups(); renderQuickBar(); updateBadges(); startPolling();
      paintPushBtn(); syncPushOnEnter(); offerPushOnce();
      var pend = S.pendingOpen || takePendingOpen(); S.pendingOpen = null; if (pend) openTarget(pend);
    });
  }
  function leave() {
    stopPolling(); closeSheetNow(); document.body.classList.remove("chat-open");
    ["convBody", "leadBody", "fuBody", "equipeBody", "messages", "quickBar"].forEach(function (id) { clear($(id)); });
    $("composerInput").value = ""; $("meMenu").hidden = true; hideToast(); clearAllStaged(); closeViewer(); cancelRecording(); closeEmoji(false);
    try { if (navigator.clearAppBadge) navigator.clearAppBadge(); } catch (e) { /* sem suporte */ }
    document.title = "Peregrinos · Consultores"; S = freshState();
  }
  function closeSheetNow() { if (sheetState.open) { sheetState.pushed = false; closeSheet({ fromPop: true, noFocus: true }); } }
  function startPolling() {
    stopPolling();
    S.timers.list = setInterval(tick, POLL_LIST_MS);
    S.timers.chat = setInterval(function () { if (!document.hidden && S.chat.id && !S.busy.chat) { S.busy.chat = true; refreshMessages(false).then(function () { S.busy.chat = false; }, function () { S.busy.chat = false; }); } }, POLL_CHAT_MS);
    loadFirstMessage();
    S.timers.clock = setInterval(function () { if (!document.hidden && S.me) { renderConvList(); renderQueue(); renderFollowups(); } }, 60000);
    if (CHAT_INTERNO) { S.timers.send = setInterval(function () { if (!document.hidden && S.me) loadSendStatus(); }, 120000); loadSendStatus(); }
  }
  function stopPolling() { Object.keys(S.timers).forEach(function (k) { clearInterval(S.timers[k]); }); S.timers = {}; }
  function tick(force) {
    if (!S.me || (document.hidden && !force) || S.busy.list) return Promise.resolve();
    S.busy.list = true; S.tickN++;
    var jobs = [refreshConvs()]; if (force === true || S.tickN % FOLLOWUP_EVERY === 0) jobs.push(refreshFollowups());
    return Promise.all(jobs.map(function (p) { return p.catch(function () {}); })).then(function () { S.busy.list = false; }, function () { S.busy.list = false; });
  }
  function setConn(on) { $("connPill").hidden = on; }

  /* ---------------- entrada, saída ---------------- */
  function bootOffline() {
    $("bootText").textContent = "Sem conexão. Ligue a internet para entrar."; $("bootRetry").hidden = false; show("boot");
  }
  function backendReady() { return !!(window.supabase && window.supabase.auth && typeof getSession === "function"); }
  function boot() {
    show("boot"); $("bootRetry").hidden = true; $("bootText").textContent = "Carregando…";
    if (!backendReady()) { $("bootText").textContent = "Não consegui carregar o app. Confira a conexão e tente de novo."; $("bootRetry").hidden = false; return Promise.resolve(); }
    var p;
    try { p = getSession(); } catch (e) { p = Promise.resolve(null); }
    return Promise.resolve(p).catch(function (e) { logErr("sessão", e); return null; }).then(function (sess) {
      if (!sess) { if (!navigator.onLine) { bootOffline(); return; } showLogin(); return; }
      return enter(sess);
    });
  }
  function wireStatic() {
    $("passToggle").addEventListener("click", function () {
      var i = $("loginPassword"), show = i.type === "password"; i.type = show ? "text" : "password";
      this.textContent = show ? "Ocultar" : "Mostrar"; this.setAttribute("aria-pressed", show ? "true" : "false"); this.setAttribute("aria-label", show ? "Ocultar a senha" : "Mostrar a senha");
    });
    $("loginForm").addEventListener("submit", function (e) {
      e.preventDefault(); loginAlert("loginError", ""); loginAlert("loginInfo", "");
      var email = $("loginEmail").value.trim().toLowerCase(), pass = $("loginPassword").value;
      if (!email || !pass) { loginAlert("loginError", "Digite o e-mail e a senha."); return; }
      var btn = $("loginSubmit"); btn.disabled = true; btn.textContent = "Entrando…";
      supabase.auth.signInWithPassword({ email: email, password: pass }).then(function (r) {
        if (r.error) { loginAlert("loginError", r.error.message === "Invalid login credentials" ? "E-mail ou senha incorretos." : "Não foi possível entrar agora. Tente de novo."); return; }
        return Promise.resolve(getSession()).then(function (sess) {
          if (!sess) { return supabase.auth.signOut().then(function () { loginAlert("loginError", "Este usuário está desativado. Fale com a gestão."); }); }
          $("loginPassword").value = ""; return enter(sess);
        });
      }).catch(function (err) { logErr("entrar", err); loginAlert("loginError", navigator.onLine ? "Não foi possível entrar agora. Tente de novo." : "Sem conexão. Ligue a internet e tente de novo."); })
        .then(function () { btn.disabled = false; btn.textContent = "Entrar"; });
    });
    $("forgotBtn").addEventListener("click", function () {
      loginAlert("loginError", ""); loginAlert("loginInfo", "");
      var email = $("loginEmail").value.trim().toLowerCase();
      if (!email) { loginAlert("loginError", "Digite o seu e-mail acima e toque de novo em “Esqueci minha senha”."); $("loginEmail").focus(); return; }
      supabase.auth.resetPasswordForEmail(email, { redirectTo: location.origin + "/redefinir-senha.html" }).then(function (r) {
        if (r.error) throw r.error; loginAlert("loginInfo", "Se esse e-mail tem cadastro, enviamos o link para criar uma nova senha. Confira também o spam.");
      }).catch(function (err) { logErr("recuperar senha", err); loginAlert("loginError", "Não consegui enviar o e-mail agora. Tente de novo em instantes."); });
    });
    $("bootRetry").addEventListener("click", function () { if (backendReady()) boot(); else location.reload(); });
    $("blockedLogout").addEventListener("click", doLogout);
    $("logoutBtn").addEventListener("click", doLogout);
    $("meBtn").addEventListener("click", function (e) { e.stopPropagation(); var m = $("meMenu"); m.hidden = !m.hidden; this.setAttribute("aria-expanded", m.hidden ? "false" : "true"); });
    document.addEventListener("click", function (e) { var m = $("meMenu"); if (!m.hidden && !m.contains(e.target)) { m.hidden = true; $("meBtn").setAttribute("aria-expanded", "false"); } });
    $("convSearch").addEventListener("input", function () { S.convQuery = this.value; renderConvList(); });
    var lt = 0; $("leadSearch").addEventListener("input", function () { var v = this.value; clearTimeout(lt); lt = setTimeout(function () { S.leads.q = v; loadLeads(true); }, 320); });
    $("fuNew").addEventListener("click", function () { openFollowupForm({}); });
    $("chatBack").addEventListener("click", closeChat);
    $("chatInfo").addEventListener("click", function () { openContactSheet(S.chat.id); });
    $("chatMenu").addEventListener("click", openChatMenu);
    $("pushBtn").addEventListener("click", function () { $("meMenu").hidden = true; pushState().then(function (st) { if (st === "ligado") disablePush(); else if (st === "desligado") enablePush(); }); });
    if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", function (e) {
      var m = e.data || {};
      if (m.type === "open") openTarget(C.openFromUrl(m.url));
      else if (m.type === "resubscribe" && S.me) syncPushOnEnter();
    });
    $("chatWho").addEventListener("click", function () { openContactSheet(S.chat.id); });
    $("chatAssign").addEventListener("click", function () { openAssignSheet(S.chat.id); });
    $("quickMore").addEventListener("click", openQuickSheet);
    /* tocar em enviar não tira o foco da caixa: o teclado continua aberto, como no WhatsApp */
    $("sendBtn").addEventListener("mousedown", function (e) { e.preventDefault(); });
    $("noteToggle").addEventListener("click", function () { if (rec) return; var ta = $("composerInput"); S.drafts[S.chat.id] = S.chat.mode === "reply" ? ta.value : S.drafts[S.chat.id]; var toNote = S.chat.mode === "reply"; setMode(toNote ? "note" : "reply"); ta.value = toNote ? "" : (S.drafts[S.chat.id] || ""); autosize(); ta.focus(); });
    $("composer").addEventListener("submit", submitComposer);
    $("composerInput").addEventListener("input", autosize);
    wireAttachments(); wireEmojis();
    $("jumpBottom").addEventListener("click", function () { var m = $("messages"); m.scrollTop = m.scrollHeight; S.chat.newBelow = false; S.chat.stick = true; this.hidden = true; });
    $("messages").addEventListener("scroll", function () {
      var m = this, near = m.scrollHeight - m.scrollTop - m.clientHeight < 90; S.chat.stick = near; if (near) { S.chat.newBelow = false; $("jumpBottom").hidden = true; }
    }, { passive: true });
    $("sheetClose").addEventListener("click", function () { closeSheet(); });
    $("sheetBackdrop").addEventListener("click", function () { closeSheet(); });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { if (emo.open) closeEmoji(true); else if (rec) cancelRecording(); else if (!$("imgViewer").hidden) closeViewer(); else if (sheetState.open) closeSheet(); else if (!$("meMenu").hidden) $("meMenu").hidden = true; else if (S.chat.id && !isNarrow()) closeChat(); }
      trapTab(e);
    });
    window.addEventListener("popstate", function (e) {
      if (sheetState.open) { closeSheet({ fromPop: true }); return; }
      if (S.chat.id && isNarrow() && !(e.state && e.state.c)) doCloseChat();
    });
    document.addEventListener("visibilitychange", function () { if (!document.hidden && S.me) { tick(true); if (S.chat.id) refreshMessages(false); } });
    window.addEventListener("online", function () { setConn(true); if (S.me) tick(true); });
    window.addEventListener("offline", function () { setConn(false); });
    if (!navigator.onLine) setConn(false);
    try { supabase.auth.onAuthStateChange(function (evt) { if (evt === "SIGNED_OUT" && S.me) { leave(); showLogin(); } }); } catch (e) { logErr("sessão", e); }
  }
  function doLogout() {
    $("meMenu").hidden = true;
    dropDeviceOnLogout().then(function () { return signOut(); }).catch(function (e) { logErr("sair", e); }).then(function () { if (S.me) leave(); showLogin(); });
  }
  /* o teclado do celular encolhe a área visível: a tela acompanha (iOS não faz isso sozinho).
     Quem diz se o teclado está aberto é o foco num campo de texto, e não a diferença entre alturas:
     no iPhone a altura da janela pode encolher junto com a área visível e a diferença some. */
  function syncViewport() {
    var vv = window.visualViewport; if (!vv) return;
    var root = document.documentElement;
    var digitando = function () {
      var el = document.activeElement;
      return !!el && (el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && !/^(button|checkbox|radio|file|range|color|submit|reset)$/.test(el.type)));
    };
    var apply = function () {
      var on = digitando();
      root.classList.toggle("digitando", on);
      /* sem campo de texto em uso vale a tela inteira: o iOS (app instalado) informa uma altura menor e sobrava uma faixa vazia */
      if (on) root.style.setProperty("--vvh", Math.round(vv.height) + "px");
      else root.style.removeProperty("--vvh");
      if (vv.offsetTop > 0) window.scrollTo(0, 0);
      var msgs = $("messages"); if (on && msgs && S.chat.stick) msgs.scrollTop = msgs.scrollHeight;
    };
    /* o teclado leva um instante para subir ou descer, e o toque num botão não pode mudar a tela antes do clique */
    var depois = function () { setTimeout(apply, 120); setTimeout(apply, 350); setTimeout(apply, 700); };
    vv.addEventListener("resize", apply); vv.addEventListener("scroll", apply);
    document.addEventListener("focusin", depois); document.addEventListener("focusout", depois);
    apply();
  }
  /* app aberto há dias (o iPhone mantém o app vivo em segundo plano) não recebe as correções sozinho:
     ao voltar para o app, e de tempos em tempos, compara os arquivos de hoje com os carregados; se mudaram, recarrega quando for seguro */
  function assetKey(list) { return list.filter(function (u) { return /^\/consultores\/[^?#]+\.(js|css)\?v=/.test(u); }).sort().join("|"); }
  function seguroRecarregar() {
    var enviando = Object.keys(S.sending || {}).some(function (k) { return S.sending[k]; });
    var anexos = Object.keys(S.files || {}).some(function (k) { return (S.files[k] || []).length; });
    var rascunho = !!($("composerInput") && $("composerInput").value.trim());
    return !rec && !enviando && !anexos && !rascunho;
  }
  function watchUpdates() {
    var carregados = assetKey(Array.prototype.map.call(document.querySelectorAll("script[src], link[rel=stylesheet][href]"), function (el) { return (el.getAttribute("src") || el.getAttribute("href") || "").replace(/^https?:\/\/[^/]+/, ""); }));
    var avisou = false, checando = false;
    function checar() {
      if (checando || document.visibilityState !== "visible") return;
      checando = true;
      fetch("/consultores/", { cache: "no-store", credentials: "same-origin" }).then(function (r) { return r.ok ? r.text() : ""; }).then(function (html) {
        var urls = []; html.replace(/(?:src|href)="(\/consultores\/[^"#]+)"/g, function (_, u) { urls.push(u); return _; });
        var novos = assetKey(urls);
        if (!novos || novos === carregados) return;
        if (seguroRecarregar()) { location.reload(); return; }
        if (!avisou) { avisou = true; toast("Há uma versão nova do app. Termine o que está fazendo e feche e abra o app de novo.", { ms: 9000 }); }
      }).catch(function () { /* sem internet: tenta na próxima */ }).then(function () { checando = false; });
    }
    document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible") setTimeout(checar, 400); });
    setInterval(checar, 5 * 60 * 1000);
  }
  function registerSW() {
    if (!("serviceWorker" in navigator)) return;
    window.addEventListener("load", function () { navigator.serviceWorker.register("/consultores/sw.js", { scope: "/consultores/" }).catch(function (e) { logErr("service worker", e); }); });
  }

  syncViewport(); registerSW(); watchUpdates(); wireStatic(); boot();
})();
