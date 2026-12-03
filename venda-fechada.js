/* ============================================================
   VENDA FECHADA — popup no topo da tela, com som de caixa registrador e o nome do consultor,
   toda vez que um cliente assina o contrato. Aparece para toda a equipe logada.
   • Consulta o banco a cada 10 s (rpc vendas_fechadas_novas).
   • Ao logar (ou recarregar a página), busca as vendas dos últimos 30 dias: as que a pessoa ainda
     não tinha visto neste navegador aparecem no popup (até 3, as mais recentes) e entram no sino
     do topo, que lista as últimas vendas e quem fechou. O que já foi visto fica guardado em
     localStorage por usuário (chave vf-visto:<id>); sem registro, vale a última semana.
   • O som é gerado no navegador (sem arquivo). Navegadores só liberam áudio depois do primeiro
     clique na página; antes disso o popup aparece sem som.
   • Em "Ver como…" (somente leitura) não aparece.
   Depende de script.js: session, supabase, escapeHtml.
   ============================================================ */
const VF_LOOKBACK_DAYS = 30;       /* quanto tempo para trás o sino lembra */
const VF_FIRST_VISIT_DAYS = 7;     /* sem registro de "já visto": só conta a última semana como novidade */
const VF_LOGIN_POPUPS = 3;         /* no login, no máximo 3 popups (os mais recentes); o resto fica no sino */
const VF_BELL_ITEMS = 10;
const vfState = { since: null, seen: new Set(), timer: null, queue: [], showing: false, audio: null,
                  list: [], marker: 0, unread: 0, bellReady: false };
const vfActive = () => typeof session !== "undefined" && !!session && !(typeof viewAs !== "undefined" && viewAs.active);

function vfAudioCtx() {
  if (vfState.audio) return vfState.audio;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  try { vfState.audio = new AC(); } catch (e) { return null; }
  return vfState.audio;
}
/* libera o áudio no primeiro clique/tecla do usuário */
["pointerdown", "keydown"].forEach(ev => document.addEventListener(ev, () => { const a = vfAudioCtx(); if (a && a.state === "suspended") a.resume().catch(() => {}); }, { passive: true }));

/* "cha-ching": gaveta abrindo (ruído curto) + dois sinos agudos + moedas */
function vfPlayCashRegister() {
  const a = vfAudioCtx();
  if (!a) return;
  if (a.state === "suspended") a.resume().catch(() => {});
  if (a.state !== "running") return;
  const t0 = a.currentTime + 0.02;
  const master = a.createGain();
  master.gain.value = 0.55;
  master.connect(a.destination);
  /* clique mecânico da gaveta */
  const buf = a.createBuffer(1, Math.floor(a.sampleRate * 0.12), a.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 3);
  const noise = a.createBufferSource();
  noise.buffer = buf;
  const nf = a.createBiquadFilter();
  nf.type = "bandpass"; nf.frequency.value = 1800; nf.Q.value = 0.9;
  const ng = a.createGain();
  ng.gain.setValueAtTime(0.9, t0);
  ng.gain.exponentialRampToValueAtTime(0.001, t0 + 0.12);
  noise.connect(nf); nf.connect(ng); ng.connect(master);
  noise.start(t0);
  /* sino: duas notas com harmônico, o "ching" */
  const bell = (freq, start, dur, vol) => {
    [1, 2.76, 5.4].forEach((mult, i) => {
      const o = a.createOscillator(), g = a.createGain();
      o.type = "sine"; o.frequency.value = freq * mult;
      const v = vol / (i + 1.2);
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(v, start + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      o.connect(g); g.connect(master);
      o.start(start); o.stop(start + dur + 0.05);
    });
  };
  bell(1568, t0 + 0.10, 0.9, 0.5);
  bell(2093, t0 + 0.24, 1.3, 0.5);
  /* moedas caindo */
  [0.55, 0.64, 0.70, 0.80, 0.86].forEach((d, i) => {
    const o = a.createOscillator(), g = a.createGain();
    o.type = "triangle"; o.frequency.value = 2600 + i * 310;
    g.gain.setValueAtTime(0.0001, t0 + d);
    g.gain.exponentialRampToValueAtTime(0.16, t0 + d + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.12);
    o.connect(g); g.connect(master);
    o.start(t0 + d); o.stop(t0 + d + 0.15);
  });
}

function vfEnsureDom() {
  let host = document.getElementById("vf-host");
  if (host) return host;
  host = document.createElement("div");
  host.id = "vf-host";
  host.setAttribute("aria-live", "polite");
  document.body.appendChild(host);
  return host;
}
function vfShowNext() {
  if (vfState.showing || !vfState.queue.length) return;
  const v = vfState.queue.shift();
  vfState.showing = true;
  const host = vfEnsureDom();
  const card = document.createElement("div");
  card.className = "vf-card";
  const quando = vfWhen(v.signed_at);
  const sub = quando === "agora" ? "o cliente acabou de assinar o contrato" : `fechou uma venda · ${quando}`;
  card.innerHTML = `<div class="vf-icon">💰</div>
    <div class="vf-text"><div class="vf-title">Venda fechada!</div><div class="vf-name">${escapeHtml(v.consultor)}</div><div class="vf-sub">${escapeHtml(sub)}</div></div>
    <button type="button" class="vf-close" aria-label="Fechar">&times;</button>`;
  host.appendChild(card);
  requestAnimationFrame(() => card.classList.add("vf-in"));
  if (v.sound !== false) vfPlayCashRegister();
  const done = () => {
    clearTimeout(timer);
    card.classList.remove("vf-in");
    setTimeout(() => { card.remove(); vfState.showing = false; vfShowNext(); }, 350);
  };
  const timer = setTimeout(done, 9000);
  card.querySelector(".vf-close").addEventListener("click", done);
}

/* "agora", "há 12 min", "hoje, 15:40", "ontem, 15:40" ou "02/12, 15:40" */
function vfWhen(iso) {
  const t = new Date(iso);
  const min = Math.round((Date.now() - t.getTime()) / 60000);
  if (min < 3) return "agora";
  if (min < 60) return `há ${min} min`;
  const hm = t.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  if (t.toDateString() === new Date().toDateString()) return `hoje, ${hm}`;
  if (t.toDateString() === new Date(Date.now() - 864e5).toDateString()) return `ontem, ${hm}`;
  return `${t.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}, ${hm}`;
}

/* o que esta pessoa já viu, guardado neste navegador (por usuário) */
const vfKey = () => `vf-visto:${session && session.id}`;
function vfMarkerGet() { try { return localStorage.getItem(vfKey()); } catch (e) { return null; } }
function vfMarkerSet(iso) { try { localStorage.setItem(vfKey(), iso); } catch (e) { /* sem armazenamento: o sino só perde a memória */ } }

/* ---- sino do topo ---- */
function vfBellRender(showNew) {
  const wrap = document.getElementById("vf-bell-wrap");
  if (!wrap) return;
  const btn = document.getElementById("topbar-sales-btn");
  const badge = document.getElementById("topbar-sales-badge");
  const n = vfState.unread;
  badge.textContent = n > 99 ? "99+" : String(n);
  badge.hidden = !n;
  btn.classList.toggle("has-unread", !!n);
  btn.title = n ? `Últimas vendas: ${n} nova${n > 1 ? "s" : ""}` : "Últimas vendas";
  const ul = document.getElementById("vf-panel-list");
  const recentes = vfState.list.slice(-VF_BELL_ITEMS).reverse();
  ul.innerHTML = recentes.length
    ? recentes.map(v => {
        const novo = showNew && new Date(v.signed_at).getTime() > vfState.marker;
        return `<li><div class="vf-panel-av">💰</div>
          <div class="vf-panel-who"><div class="vf-panel-name">${escapeHtml(v.consultor)}</div><div class="vf-panel-when">${escapeHtml(vfWhen(v.signed_at))}</div></div>
          ${novo ? '<span class="vf-panel-new">novo</span>' : ""}</li>`;
      }).join("")
    : `<li class="vf-panel-empty">Nenhuma venda fechada nos últimos ${VF_LOOKBACK_DAYS} dias.</li>`;
}
function vfBellToggle(open) {
  const panel = document.getElementById("vf-panel");
  const btn = document.getElementById("topbar-sales-btn");
  if (!panel || !btn) return;
  const abrir = typeof open === "boolean" ? open : panel.hidden;
  if (abrir) {
    vfBellRender(true);              /* mostra as novas marcadas como "novo"… */
    panel.hidden = false;
    vfState.unread = 0;              /* …e zera o aviso do sino */
    const last = vfState.list[vfState.list.length - 1];
    if (last) vfState.marker = new Date(last.signed_at).getTime();
    const badge = document.getElementById("topbar-sales-badge");
    badge.hidden = true;
    btn.classList.remove("has-unread");
  } else {
    panel.hidden = true;
  }
  btn.setAttribute("aria-expanded", String(abrir));
}
function vfBellInit() {
  if (vfState.bellReady) return;
  const wrap = document.getElementById("vf-bell-wrap");
  const btn = document.getElementById("topbar-sales-btn");
  if (!wrap || !btn) return;
  vfState.bellReady = true;
  wrap.hidden = false;
  btn.addEventListener("click", e => { e.stopPropagation(); vfBellToggle(); });
  document.addEventListener("click", e => { if (!wrap.contains(e.target)) vfBellToggle(false); });
  document.addEventListener("keydown", e => { if (e.key === "Escape") vfBellToggle(false); });
}

/* ---- popup ---- */
function vfQueue(v, sound) {
  vfState.queue.push(Object.assign({}, v, { sound }));
}
function vfRememberNewest() {
  const last = vfState.list[vfState.list.length - 1];
  if (!last) return;
  const guardado = vfMarkerGet();
  if (!guardado || new Date(last.signed_at) > new Date(guardado)) vfMarkerSet(last.signed_at);
}

async function vfPoll() {
  if (!vfActive() || document.visibilityState !== "visible") return;
  const first = vfState.since === null;
  /* 1ª consulta (login): volta 30 dias para montar o sino. Depois: volta 2 min, porque uma assinatura gravada
     há pouco pode só ficar visível depois; o conjunto "seen" evita repetir */
  const from = first
    ? new Date(Date.now() - VF_LOOKBACK_DAYS * 864e5).toISOString()
    : new Date(new Date(vfState.since).getTime() - 120000).toISOString();
  const { data, error } = await supabase.rpc("vendas_fechadas_novas", { p_desde: from });
  if (error || !data) return;
  vfState.since = data.agora;
  const novas = (data.vendas || []).filter(v => !vfState.seen.has(v.lead_id));
  novas.forEach(v => { vfState.seen.add(v.lead_id); vfState.list.push(v); });
  vfState.list.sort((a, b) => new Date(a.signed_at) - new Date(b.signed_at));
  vfBellInit();
  if (first) {
    /* login: o que é mais novo do que o último que esta pessoa viu */
    const guardado = vfMarkerGet();
    vfState.marker = guardado ? new Date(guardado).getTime() : Date.now() - VF_FIRST_VISIT_DAYS * 864e5;
    const naoVistas = vfState.list.filter(v => new Date(v.signed_at).getTime() > vfState.marker);
    vfState.unread = naoVistas.length;
    naoVistas.slice(-VF_LOGIN_POPUPS).forEach((v, i) => vfQueue(v, i === 0));   /* som só no primeiro */
  } else if (novas.length) {
    const panel = document.getElementById("vf-panel");
    const aberto = panel && !panel.hidden;
    novas.forEach(v => vfQueue(v, true));
    if (!aberto) vfState.unread += novas.length;
  } else {
    return;
  }
  vfRememberNewest();
  const panel = document.getElementById("vf-panel");
  vfBellRender(!!(panel && !panel.hidden));
  vfShowNext();
}
function vfStart() {
  if (vfState.timer) return;
  vfPoll();
  vfState.timer = setInterval(vfPoll, 10000);
}
(function vfBoot() {
  let tries = 0;
  const iv = setInterval(() => {
    tries++;
    if (vfActive()) { clearInterval(iv); vfStart(); }
    else if (tries > 60) clearInterval(iv);
  }, 1000);
})();
