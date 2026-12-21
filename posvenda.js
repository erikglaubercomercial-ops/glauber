/* ============================================================
   PIPELINE DE PÓS-VENDA (menu Pós-venda)
   Pipeline separada da pipeline de vendas. Etapas e itens configuráveis.
   Quem vê: ADM, Gerente, Suporte e Sócio. Quem altera: ADM, Gerente e Suporte.
   O aluno entra na pipeline quando a primeira parcela (matrícula) é paga (banco).
   Depende de script.js (session, supabase, escapeHtml, isSocioSession).
   ============================================================ */

let pvData = null;          /* { etapas: [...], alunos: [...] } vindo de pv_listar */
let pvSel = null;           /* enrollment_id do aluno selecionado */
let pvEdit = null;          /* null | { id: etapa id ou null } */
let pvBusy = false;
let pvPop = null;           /* painel aberto no cartão: null | "etq" | "data" | "memb" */
let pvMembros = null;       /* pessoas que podem ser membros (pv_membros_listar) */
let pvAtiv = null;          /* comentários e atividade do cartão aberto: null = carregando, false = indisponível */
const PV_CORES = ["#4bce97", "#f5cd47", "#fea362", "#f87168", "#9f8fef", "#579dff", "#6cc3e0", "#8590a2"];
let pvTagLib = [];          /* etiquetas já usadas no quadro (cor + nome), reaproveitáveis em qualquer cartão */
const pvLS = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) {} return null; };
let pvTagsTexto = pvLS("pv-tags-texto") === "1";   /* etiquetas como barras finas (padrão) ou com texto */
let pvColapsadas = new Set((pvLS("pv-colapsadas") || "").split(",").filter(Boolean));
let pvView = pvLS("pv-view") === "meses" ? "meses" : "etapas";   /* tela: colunas por etapa ou meses de chegada */
let pvAno = new Date().getFullYear();
let pvAnoManual = false;   /* até a pessoa mexer nas setas, o ano é o da próxima chegada */
const PV_MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
let pvQuery = "";           /* busca por nome do aluno (mesma ideia da busca do Pipeline de vendas) */

const pvCanView = () => !!session && (["ADM", "Gerente", "Suporte"].includes(session.role) || isSocioSession());
const pvCanEdit = () => !!session && ["ADM", "Gerente", "Suporte"].includes(session.role);

/* cor da etapa: mesma escala do Pipeline de vendas (azul no início → vermelho no fim),
   usando STAGE_COLOR_START / STAGE_COLOR_END definidos em script.js */
function pvStageColor(i, n) {
  const t = n <= 1 ? 0 : i / (n - 1);
  const mix = (a, b) => Math.round(a + (b - a) * t);
  return `rgb(${mix(STAGE_COLOR_START.r, STAGE_COLOR_END.r)}, ${mix(STAGE_COLOR_START.g, STAGE_COLOR_END.g)}, ${mix(STAGE_COLOR_START.b, STAGE_COLOR_END.b)})`;
}

function pvYmd(s) {
  const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}
function pvDateBR(s) {
  const d = pvYmd(s);
  return d ? `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}` : "";
}
function pvDaysUntil(s) {
  const d = pvYmd(s);
  if (!d) return null;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return Math.round((d - today) / 86400000);
}

/* alertas calculados a partir dos dados do aluno */
function pvAlerts(a) {
  const out = [];
  const arrival = pvYmd(a.arrival_date);
  const expiry = pvYmd(a.passport_expiry_date);
  if (arrival && expiry) {
    const limite = new Date(arrival.getFullYear(), arrival.getMonth() + 6, arrival.getDate());
    if (expiry < limite) out.push(["d", "Passaporte vence antes de 6 meses da chegada"]);
  }
  const dias = pvDaysUntil(a.arrival_date);
  if (dias !== null && dias >= 0 && dias <= 45) {
    if (!a.pre_embark_at) out.push(["w", "Reunião a agendar"]);
    if (!a.arrival_time) out.push(["w", "Voo sem horário"]);
  }
  return out;
}

function pvEtapaIndex(etapaId) {
  return pvData ? pvData.etapas.findIndex(e => e.id === etapaId) : -1;
}

function pvErrorText(error) {
  const msg = (error && error.message) || "";
  if (msg.includes("sem_permissao")) return "Você não tem permissão para alterar a pipeline de pós-venda.";
  if (msg.includes("etapa_com_alunos")) return "Esta etapa tem alunos. Escolha para qual etapa eles vão antes de excluir.";
  if (msg.includes("nome_obrigatorio")) return "Informe o nome da etapa.";
  if (msg.includes("aluno_ja_no_quadro")) return "Este aluno já tem card no quadro. Atualize a tela.";
  if (msg.includes("matricula_nao_encontrada")) return "Matrícula não encontrada.";
  if (msg.includes("item_de_outra_etapa")) return "Este item não pertence à etapa atual do aluno. Atualize a tela.";
  return "Não foi possível salvar. Tente de novo.";
}

async function pvLoad() {
  const { data, error } = await supabase.rpc("pv_listar");
  if (error) { console.error("Erro ao carregar pós-venda:", error); pvData = null; return false; }
  pvData = data || { etapas: [], alunos: [] };
  return true;
}

async function renderPosVenda() {
  if (!pvCanView()) return;
  const note = document.getElementById("pv-note");
  note.textContent = pvCanEdit()
    ? "Marque os itens de cada aluno. Ao concluir todos os itens de uma etapa, o aluno avança para a próxima."
    : "Você pode acompanhar os alunos. Só ADM, Gerente e Suporte alteram.";
  document.getElementById("pv-new").style.display = pvCanEdit() ? "" : "none";
  document.getElementById("pv-add-card").style.display = pvCanEdit() ? "" : "none";
  if (!pvData) document.getElementById("pv-board").innerHTML = `<p class="muted-note">Carregando…</p>`;
  if (!(await pvLoad()) && !pvData) {
    document.getElementById("pv-board").innerHTML = `<p class="muted-note">Não foi possível carregar a pipeline agora.</p>`;
    return;
  }
  pvRender();
}

async function pvReload() {
  await pvLoad();
  pvRender();
}

function pvRender() {
  if (!pvData) return;
  const { etapas, alunos } = pvData;
  const vistos = new Set(); pvTagLib = [];
  alunos.forEach(a => (a.etiquetas || []).forEach(t => { const k = t.cor + "|" + t.nome; if (!vistos.has(k)) { vistos.add(k); pvTagLib.push(t); } }));
  const canEdit = pvCanEdit();
  document.getElementById("pv-count").textContent = `${alunos.length} aluno(s) em pós-venda`;
  const q = pvQuery.toLowerCase();
  const visiveis = q ? alunos.filter(a => String(a.name || "").toLowerCase().includes(q)) : alunos;

  const meses = pvView === "meses";
  document.getElementById("pv-board").hidden = meses;
  document.getElementById("pv-months").hidden = !meses;
  document.getElementById("pv-year").hidden = !meses;
  document.querySelectorAll("[data-pv-act=setview]").forEach(b => b.classList.toggle("on", b.dataset.view === pvView));
  document.getElementById("pv-new").style.display = pvCanEdit() && !meses ? "" : "none";
  if (meses) {
    pvRenderMonths(visiveis);
  } else if (!etapas.length) {
    document.getElementById("pv-board").innerHTML = `<p class="muted-note">Nenhuma etapa cadastrada.</p>`;
  } else {
    document.getElementById("pv-board").innerHTML = etapas.map((e, i) => {
      const cards = visiveis.filter(a => a.etapa_id === e.id).sort((x, y) => String(x.name).localeCompare(String(y.name)));
      return `
        <div class="column pv-list${pvColapsadas.has(e.id) ? " colapsada" : ""}" style="--stage-color:${pvStageColor(i, etapas.length)}">
          <div class="pv-list-head" title="Responsável: ${escapeHtml(e.responsavel)}">
            <div class="pv-name">${escapeHtml(e.nome)}</div>
            <span class="pv-list-count">${cards.length}</span>
            <button type="button" class="pv-list-menu" data-pv-act="collapse" data-id="${e.id}" title="${pvColapsadas.has(e.id) ? "Expandir" : "Recolher"} lista" aria-label="Recolher lista">${pvColapsadas.has(e.id) ? "&#8644;" : "&#8676;"}</button>
            ${canEdit && !pvColapsadas.has(e.id) ? `<button type="button" class="pv-list-menu" data-pv-act="edit-step" data-id="${e.id}" title="Editar etapa" aria-label="Editar etapa">&#8943;</button>` : ""}
          </div>
          ${pvColapsadas.has(e.id) ? "" : `<div class="column-cards" data-pv-etapa="${e.id}">
            ${cards.map(a => pvCardHtml(a, e)).join("") || (q ? `<div class="empty-hint">Nenhum aluno encontrado</div>` : "")}
          </div>`}
          ${canEdit && !pvColapsadas.has(e.id) ? `<button type="button" class="pv-list-add" data-pv-act="add-card" data-id="${e.id}">+ Adicionar um cartão</button>` : ""}
        </div>`;
    }).join("");
  }

  pvRenderDetail();
  pvRenderEditPanel();
  pvSyncModal();
}

/* checklist acumulado: itens da etapa atual e de todas as anteriores (as marcações ficam no card quando ele avança) */
function pvChecklist(a) {
  const idx = pvEtapaIndex(a.etapa_id);
  const grupos = idx < 0 ? [] : pvData.etapas.slice(0, idx + 1).map(e => ({ e })).filter(g => g.e.itens.length);
  const itens = grupos.flatMap(g => g.e.itens);
  return { grupos, total: itens.length, feitos: itens.filter(it => a.feitos.includes(it.id)).length };
}
function pvGrupoRotulo(g, grupos) {
  return grupos.length > 1 ? `<div class="pv-grp">${escapeHtml(g.e.nome)}</div>` : "";
}

/* tela por mês: cada aluno fica no mês da chegada na Irlanda (mesmos cartões e mesma janela de checklist da tela por etapa) */
function pvRenderMonths(visiveis) {
  if (!pvAnoManual) {
    const hoje0 = new Date(); hoje0.setHours(0, 0, 0, 0);
    const prox = pvData.alunos.map(a => pvYmd(a.arrival_date)).filter(d => d && d >= hoje0).sort((x, y) => x - y)[0];
    const ult = pvData.alunos.map(a => pvYmd(a.arrival_date)).filter(Boolean).sort((x, y) => y - x)[0];
    pvAno = (prox || ult || hoje0).getFullYear();
  }
  document.getElementById("pv-year-label").textContent = pvAno;
  const porMes = Array.from({ length: 12 }, () => []);
  const semData = [];
  let outros = 0;
  visiveis.forEach(a => {
    const d = pvYmd(a.arrival_date);
    if (!d) semData.push(a);
    else if (d.getFullYear() === pvAno) porMes[d.getMonth()].push(a);
    else outros++;
  });
  const porChegada = (x, y) => String(x.arrival_date || "").localeCompare(String(y.arrival_date || "")) || String(x.name).localeCompare(String(y.name));
  const hoje = new Date();
  const coluna = (titulo, lista, cor, extra) => `
    <div class="column pv-list${extra || ""}" style="--stage-color:${cor}">
      <div class="pv-list-head"><div class="pv-name">${escapeHtml(titulo)}</div><span class="pv-list-count">${lista.length}</span></div>
      <div class="column-cards">${lista.sort(porChegada).map(a => pvCardHtml(a, pvData.etapas[pvEtapaIndex(a.etapa_id)], true)).join("")}</div>
    </div>`;
  document.getElementById("pv-months").innerHTML =
    porMes.map((l, m) => coluna(PV_MESES[m], l, pvStageColor(m, 12), pvAno === hoje.getFullYear() && m === hoje.getMonth() ? " pv-mes-atual" : "")).join("") +
    (semData.length ? coluna("Sem data de chegada", semData, "#8590a2") : "");
  const note = document.getElementById("pv-note");
  note.textContent = outros ? `${outros} aluno(s) com chegada em outro ano — use as setas para mudar de ano.`
    : (pvCanEdit() ? "Cada aluno fica no mês da chegada na Irlanda. Clique no card para ver e marcar o checklist." : "Cada aluno fica no mês da chegada na Irlanda. Clique no card para ver o checklist.");
}

function pvCardHtml(a, e, porMes) {
  const cl = pvChecklist(a);
  const ckp = (a.checklists || []).flatMap(c => c.itens);
  const total = cl.total + ckp.length, feitos = cl.feitos + ckp.filter(i => i.feito).length;
  const alerts = pvAlerts(a);
  const sub = [a.school, a.turno].filter(Boolean).join(" · ");
  const chegada = a.arrival_date ? pvDateBR(a.arrival_date).slice(0, 5) : "";
  const completo = total > 0 && feitos === total;
  const ico = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><polyline points="8 12 11 15 16 9"/></svg>`;
  const cal = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>`;
  return `
    <div class="card pv-card${pvSel === a.enrollment_id ? " sel" : ""}" data-pv-card="${a.enrollment_id}" draggable="${pvCanEdit() && !porMes ? "true" : "false"}">
      <span class="pv-label"></span>
      ${(a.etiquetas || []).length ? `<div class="pv-etqs">${a.etiquetas.map(pvTagHtml).join("")}</div>` : ""}
      <div class="pv-card-title">${escapeHtml(a.name || "—")}</div>
      ${sub ? `<div class="pv-card-sub">${escapeHtml(sub)}</div>` : ""}
      <div class="pv-badges">
        ${total ? `<span class="pv-badge${completo ? " ok" : ""}" title="Itens concluídos">${ico}${feitos}/${total}</span>` : ""}
        ${a.prazo ? `<span class="pv-badge${pvDaysUntil(a.prazo) < 0 && !completo ? " bad" : ""}" title="Data do cartão">${cal}${pvDateBR(a.prazo).slice(0, 5)}</span>` : ""}
        ${porMes && e ? `<span class="pv-badge" title="Etapa atual">${escapeHtml(e.nome)}</span>` : ""}
        ${chegada ? `<span class="pv-badge" title="Chegada${a.arrival_time ? " " + escapeHtml(String(a.arrival_time).slice(0, 5)) : ""}">${cal}${chegada}</span>` : ""}
        ${alerts.map(([k, txt]) => `<span class="pv-badge ${k === "d" ? "bad" : "warn"}">${escapeHtml(txt)}</span>`).join("")}
        ${(a.membros || []).length ? `<span class="pv-avs">${a.membros.map(id => pvAvatar(id)).join("")}</span>` : ""}
      </div>
    </div>`;
}

/* detalhe do card e edição de etapa abrem como janela (como o cartão do Trello) */
function pvSyncModal() {
  const det = document.getElementById("pv-det"), ed = document.getElementById("pv-edit"), back = document.getElementById("pv-back");
  const detOpen = !!pvSel && !!pvData && pvData.alunos.some(x => x.enrollment_id === pvSel);
  det.hidden = !detOpen;
  const edOpen = !!pvEdit;
  back.hidden = !(detOpen || edOpen);
  document.documentElement.classList.toggle("pv-modal-open", detOpen || edOpen);
}
function pvCloseAll() { pvSel = null; pvEdit = null; pvRender(); }

function pvTagHtml(t) {
  return `<span class="pv-etq${pvTagsTexto ? "" : " bar"}" data-pv-tagtoggle style="background:${escapeHtml(t.cor)}" title="${escapeHtml(t.nome)}">${pvTagsTexto ? escapeHtml(t.nome || " ") : ""}</span>`;
}
function pvIniciais(nome) {
  const p = String(nome || "?").trim().split(/\s+/);
  return ((p[0] || "?")[0] + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase();
}
function pvNomeMembro(id) {
  const m = (pvMembros || []).find(x => x.id === id);
  return m ? m.name : "";
}
function pvAvatar(id) {
  const n = pvNomeMembro(id);
  return `<span class="pv-av" title="${escapeHtml(n)}">${escapeHtml(pvIniciais(n || "?"))}</span>`;
}
function pvQuando(iso) {
  const d = new Date(iso);
  return isNaN(d) ? "" : d.toLocaleString("pt-BR", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function pvAtivHtml() {
  if (pvAtiv === null) return `<p class="muted-note">Carregando…</p>`;
  if (pvAtiv === false) return `<p class="muted-note">Não foi possível carregar o histórico agora.</p>`;
  if (!pvAtiv.length) return `<p class="muted-note">Nenhuma atividade ainda.</p>`;
  return pvAtiv.map(x => `
    <div class="pv-ev">
      <span class="pv-av">${escapeHtml(pvIniciais(x.autor))}</span>
      <div class="pv-ev-b">
        ${x.tipo === "comentario"
          ? `<div><strong>${escapeHtml(x.autor || "—")}</strong> <span class="pv-ev-t">${escapeHtml(pvQuando(x.em))}</span></div><div class="pv-ev-c">${escapeHtml(x.texto)}</div>`
          : `<div><strong>${escapeHtml(x.autor || "—")}</strong> ${escapeHtml(x.texto)}</div><div class="pv-ev-t">${escapeHtml(pvQuando(x.em))}</div>`}
      </div>
    </div>`).join("");
}

function pvPopHtml(a) {
  if (pvPop === "etq") {
    const tem = t => (a.etiquetas || []).some(x => x.cor === t.cor && x.nome === t.nome);
    return `<div class="pv-pop"><strong>Etiquetas</strong>
      ${pvTagLib.length ? `<div class="pv-tr-k">Etiquetas do quadro</div>` + pvTagLib.map((t, i) => `<label class="pv-memb"><input type="checkbox" data-pv-tag="${i}" ${tem(t) ? "checked" : ""}><span class="pv-etq pv-etq-w" style="background:${escapeHtml(t.cor)}">${escapeHtml(t.nome || " ")}</span></label>`).join("") : ""}
      <div class="pv-tr-k">Criar uma nova etiqueta</div>
      <label class="pv-pop-l">Nome<input type="text" id="pv-etq-nome" maxlength="40" placeholder="Ex.: Urgente"></label>
      <div class="pv-cores">${PV_CORES.map(c => `<button type="button" class="pv-cor" style="background:${c}" data-pv-act="etq-add" data-cor="${c}" aria-label="Criar etiqueta ${c}"></button>`).join("")}</div>
    </div>`;
  }
  if (pvPop === "ck") {
    const outros = pvData.alunos.filter(x => x.enrollment_id !== a.enrollment_id).flatMap(x => (x.checklists || []).map(c => ({ v: "cartao:" + c.id, t: `${x.name || "—"} — ${c.titulo} (${c.itens.length})` })));
    const cols = pvData.etapas.filter(e => e.itens.length);
    return `<div class="pv-pop"><strong>Adicionar checklist</strong>
      <label class="pv-pop-l">Título<input type="text" id="pv-ck-titulo" value="Checklist" maxlength="120"></label>
      <label class="pv-pop-l">Copiar itens de…<select id="pv-ck-copiar">
        <option value="">(nenhum)</option>
        ${cols.length ? `<optgroup label="Colunas (etapas)">${cols.map(e => `<option value="etapa:${e.id}">${escapeHtml(e.nome)} (${e.itens.length})</option>`).join("")}</optgroup>` : ""}
        ${outros.length ? `<optgroup label="Outros cartões">${outros.map(o => `<option value="${o.v}">${escapeHtml(o.t)}</option>`).join("")}</optgroup>` : ""}
      </select></label>
      <div class="pv-pop-row"><button type="button" class="btn btn-primary btn-sm" data-pv-act="ck-add">Adicionar</button></div>
    </div>`;
  }
  if (pvPop === "data") {
    return `<div class="pv-pop"><strong>Datas</strong>
      <label class="pv-pop-l">Data do cartão<input type="date" id="pv-prazo" value="${escapeHtml(a.prazo || "")}"></label>
      <div class="pv-pop-row"><button type="button" class="btn btn-primary btn-sm" data-pv-act="prazo-save">Salvar</button>${a.prazo ? `<button type="button" class="btn btn-ghost btn-sm" data-pv-act="prazo-clear">Remover</button>` : ""}</div>
    </div>`;
  }
  if (pvPop === "memb") {
    const lista = pvMembros || [];
    return `<div class="pv-pop"><strong>Membros</strong>
      <input type="text" id="pv-memb-q" placeholder="Pesquisar membros" autocomplete="off">
      <div class="pv-tr-k">Usuários do sistema</div>
      <div class="pv-memb-list">${lista.length ? lista.map(m => `<label class="pv-memb" data-nome="${escapeHtml(String(m.name || "").toLowerCase())}"><input type="checkbox" data-pv-memb="${m.id}" ${(a.membros || []).includes(m.id) ? "checked" : ""}><span class="pv-av">${escapeHtml(pvIniciais(m.name))}</span>${escapeHtml(m.name)}</label>`).join("") : `<p class="muted-note">Carregando…</p>`}</div>
    </div>`;
  }
  return "";
}

function pvRenderDetail() {
  const box = document.getElementById("pv-det");
  const a = pvSel ? pvData.alunos.find(x => x.enrollment_id === pvSel) : null;
  if (!a) { box.innerHTML = ""; return; }
  const idx = pvEtapaIndex(a.etapa_id);
  const canEdit = pvCanEdit();
  const chegada = a.arrival_date ? `Chegada ${pvDateBR(a.arrival_date)}${a.arrival_time ? " às " + String(a.arrival_time).slice(0, 5) : ""}` : "Chegada a informar";
  const cl = pvChecklist(a);
  const dis = canEdit && !pvBusy ? "" : "disabled";
  box.innerHTML = `
    <div class="pv-tr-top">
      ${canEdit ? `<select id="pv-move-sel" class="pv-etapa-sel" title="Mover para outra etapa">${pvData.etapas.map((x, k) => `<option value="${x.id}" ${x.id === a.etapa_id ? "selected" : ""}>${escapeHtml(x.nome)}</option>`).join("")}</select>`
                 : `<span class="pv-chip-step">${escapeHtml(pvData.etapas[idx] ? pvData.etapas[idx].nome : "—")}</span>`}
      <button type="button" class="pv-x" data-pv-act="close" aria-label="Fechar">&times;</button>
    </div>
    <div class="pv-tr-body">
      <div class="pv-tr-main">
        <h3 class="pv-tr-title">${escapeHtml(a.name || "—")}</h3>
        <p class="pv-tr-sub">${escapeHtml([a.school, a.turno].filter(Boolean).join(" · ") || "—")} · ${escapeHtml(chegada)}</p>
        ${canEdit ? `<div class="pv-tr-btns">
          <button type="button" class="btn btn-ghost btn-sm${pvPop === "etq" ? " on" : ""}" data-pv-act="pop" data-pop="etq">Etiquetas</button>
          <button type="button" class="btn btn-ghost btn-sm${pvPop === "data" ? " on" : ""}" data-pv-act="pop" data-pop="data">Datas</button>
          <button type="button" class="btn btn-ghost btn-sm${pvPop === "ck" ? " on" : ""}" data-pv-act="pop" data-pop="ck">Checklist</button>
          <button type="button" class="btn btn-ghost btn-sm${pvPop === "memb" ? " on" : ""}" data-pv-act="pop" data-pop="memb">Membros</button>
        </div>` : ""}
        ${pvPopHtml(a)}
        ${(a.etiquetas || []).length || a.prazo || (a.membros || []).length ? `<div class="pv-tr-meta">
          ${(a.etiquetas || []).length ? `<div><div class="pv-tr-k">Etiquetas</div>${a.etiquetas.map(t => `<span class="pv-etq pv-etq-w" style="background:${escapeHtml(t.cor)}">${escapeHtml(t.nome || " ")}</span>`).join(" ")}</div>` : ""}
          ${a.prazo ? `<div><div class="pv-tr-k">Data</div><span class="pv-badge">${pvDateBR(a.prazo)}</span></div>` : ""}
          ${(a.membros || []).length ? `<div><div class="pv-tr-k">Membros</div><span class="pv-avs">${a.membros.map(id => pvAvatar(id)).join("")}</span></div>` : ""}
        </div>` : ""}
        <div class="pv-tr-h">Descrição</div>
        <textarea id="pv-desc" rows="4" placeholder="Adicione uma descrição mais detalhada…" ${canEdit ? "" : "readonly"}>${escapeHtml(a.descricao || "")}</textarea>
        <div class="pv-tr-h" id="pv-check-h">Checklist${cl.total ? ` <span class="pv-tr-k">${cl.feitos}/${cl.total}</span>` : ""}</div>
        ${cl.total ? cl.grupos.map(g => pvGrupoRotulo(g, cl.grupos) + g.e.itens.map(it => {
          const done = a.feitos.includes(it.id);
          return `<div class="pv-it">
            <input type="checkbox" data-pv-item="${it.id}" ${done ? "checked" : ""} ${dis}>
            <span class="${done ? "pv-done" : ""}" data-pv-rename="${it.id}"${canEdit ? ' title="Clique duas vezes para renomear"' : ""}>${escapeHtml(it.texto)}</span>
          </div>`;
        }).join("")).join("") : `<p class="muted-note" style="margin:0">Esta etapa ainda não tem itens. Edite a etapa para incluir.</p>`}
        ${(() => {
          const fut = idx < 0 ? [] : pvData.etapas.slice(idx + 1).filter(x => x.itens.length);
          return fut.length ? `<div class="pv-tr-h">Próximas etapas <span class="pv-tr-k">(liberam quando o aluno chegar nelas)</span></div>` + fut.map(x => `<div class="pv-grp">${escapeHtml(x.nome)}</div>` + x.itens.map(it => `<div class="pv-it"><input type="checkbox" disabled><span>${escapeHtml(it.texto)}</span></div>`).join("")).join("") : "";
        })()}
        ${(a.checklists || []).map(c => {
          const f = c.itens.filter(i => i.feito).length;
          return `<div class="pv-ck">
            <div class="pv-tr-h pv-ck-h"><span data-ck-titulo="${c.id}"${canEdit ? ' title="Clique duas vezes para renomear"' : ""}>${escapeHtml(c.titulo)}</span> <span class="pv-tr-k">${f}/${c.itens.length}</span>
              ${canEdit ? `<button type="button" class="btn btn-ghost btn-sm" data-pv-act="ck-del" data-id="${c.id}">Excluir</button>` : ""}</div>
            <div class="pv-bar"><i style="width:${c.itens.length ? Math.round(f / c.itens.length * 100) : 0}%"></i></div>
            ${c.itens.map(it => `<div class="pv-it">
              <input type="checkbox" data-ck-item="${it.id}" ${it.feito ? "checked" : ""} ${dis}>
              <span class="${it.feito ? "pv-done" : ""}" data-ck-rename="${it.id}"${canEdit ? ' title="Clique duas vezes para renomear"' : ""} style="flex:1">${escapeHtml(it.texto)}</span>
              ${canEdit ? `<button type="button" class="pv-x-sm" data-pv-act="ck-item-del" data-id="${it.id}" aria-label="Excluir item">&times;</button>` : ""}
            </div>`).join("")}
            ${canEdit ? `<div class="pv-ck-add"><input type="text" data-ck-novo="${c.id}" placeholder="Adicionar um item" maxlength="300"><button type="button" class="btn btn-ghost btn-sm" data-pv-act="ck-item-add" data-id="${c.id}">Adicionar</button></div>` : ""}
          </div>`;
        }).join("")}
      </div>
      <div class="pv-tr-side">
        <div class="pv-tr-h" style="margin-top:0">Comentários e atividade</div>
        ${canEdit ? `<textarea id="pv-coment" rows="2" placeholder="Escrever um comentário…"></textarea>
        <div class="pv-acts" style="margin:6px 0 10px"><button type="button" class="btn btn-primary btn-sm" data-pv-act="comentar">Salvar comentário</button></div>` : ""}
        <div id="pv-ativ">${pvAtivHtml()}</div>
      </div>
    </div>`;
}

async function pvCarregarAtiv() {
  const enr = pvSel;
  if (!enr) return;
  pvAtiv = null;
  const { data, error } = await supabase.rpc("pv_atividade_listar", { p_enrollment: enr });
  if (pvSel !== enr) return;
  pvAtiv = error ? false : (data || []);
  const el = document.getElementById("pv-ativ");
  if (el) el.innerHTML = pvAtivHtml();
}
async function pvCarregarMembros() {
  if (pvMembros) return;
  const { data, error } = await supabase.rpc("pv_membros_listar");
  pvMembros = error ? [] : (data || []);
}

/* salva campos do cartão (descrição, etiquetas, data, membros) */
async function pvSalvarCartao(campos, recarregar = true) {
  if (pvBusy || !pvSel) return;
  const a = pvData.alunos.find(x => x.enrollment_id === pvSel);
  if (!a) return;
  Object.assign(a, campos);
  pvBusy = true;
  const { error } = await supabase.rpc("pv_cartao_salvar", { p_enrollment: pvSel, p_campos: campos });
  pvBusy = false;
  if (error) { console.error(error); alert(pvErrorText(error)); }
  if (recarregar) { await pvLoad(); pvRender(); pvCarregarAtiv(); }
}

/* ---- criar, editar e excluir etapas ---- */
function pvOpenEdit(id) {
  pvEdit = { id: id || null };
  pvSel = null; pvRenderDetail();
  const panel = document.getElementById("pv-edit");
  const e = id ? pvData.etapas.find(x => x.id === id) : null;
  const alunos = e ? pvData.alunos.filter(a => a.etapa_id === e.id).length : 0;
  panel.hidden = false;
  panel.innerHTML = `
    <h3>${e ? "Editar etapa" : "Nova etapa"}</h3>
    <p class="q-card-sub">${e ? "As mudanças valem para todos os alunos desta etapa." : "A etapa entra no fim do quadro."}</p>
    <div class="pv-form">
      <label>Nome da etapa<input type="text" id="pv-f-nome" value="${escapeHtml(e ? e.nome : "")}"></label>
      <label>Responsável<input type="text" id="pv-f-resp" list="pv-resp-list" value="${escapeHtml(e ? e.responsavel : "a definir")}"></label>
      <label>Itens (um por linha)<textarea id="pv-f-itens" rows="5">${escapeHtml(e ? e.itens.map(i => i.texto).join("\n") : "")}</textarea></label>
      <p class="q-card-sub" style="margin:0">Itens que você tirar da lista somem para todos os alunos. Se trocar o texto de um item, a marcação feita nele é perdida.</p>
    </div>
    <div class="pv-move-del" id="pv-del-box" hidden></div>
    <div class="pv-acts">
      ${e ? `<button type="button" class="btn btn-danger btn-sm" data-pv-act="del-step" data-id="${e.id}" data-alunos="${alunos}">Excluir etapa</button>` : ""}
      <button type="button" class="btn btn-ghost btn-sm" data-pv-act="cancel-edit">Cancelar</button>
      <button type="button" class="btn btn-primary btn-sm" data-pv-act="save-step">Salvar</button>
    </div>`;
  pvSyncModal();
}

/* ---- novo card: coloca no quadro uma matrícula que ainda não está nele ---- */
async function pvOpenAdd(etapaId) {
  if (!pvData || !pvData.etapas.length) { alert("Cadastre uma etapa antes de criar cards."); return; }
  const { data, error } = await supabase.rpc("pv_alunos_disponiveis");
  if (error) { console.error(error); alert(pvErrorText(error)); return; }
  const lista = data || [];
  pvEdit = { add: true };
  pvSel = null; pvRenderDetail();
  const panel = document.getElementById("pv-edit");
  panel.hidden = false;
  const opt = a => {
    const sub = [a.school, a.turno].filter(Boolean).join(" · ");
    return `<option value="${a.enrollment_id}">${escapeHtml(a.name || "—")}${sub ? " — " + escapeHtml(sub) : ""}</option>`;
  };
  panel.innerHTML = `
    <h3>Novo card</h3>
    <p class="q-card-sub">Escolha uma matrícula que ainda não está no quadro. O card entra na etapa escolhida.</p>
    ${lista.length ? `
    <div class="pv-form">
      <label>Aluno (matrícula)<select id="pv-add-aluno">${lista.map(opt).join("")}</select></label>
      <label>Etapa<select id="pv-add-etapa">${pvData.etapas.map((e, i) => `<option value="${e.id}"${e.id === etapaId ? " selected" : ""}>Etapa ${i + 1}: ${escapeHtml(e.nome)}</option>`).join("")}</select></label>
    </div>` : `<p class="muted-note">Todas as matrículas já têm card no quadro. Para um aluno novo, crie primeiro a matrícula no menu Matrículas.</p>`}
    <div class="pv-acts">
      <button type="button" class="btn btn-ghost btn-sm" data-pv-act="cancel-edit">Cancelar</button>
      ${lista.length ? `<button type="button" class="btn btn-primary btn-sm" data-pv-act="add-card-save">Criar card</button>` : ""}
    </div>`;
  pvSyncModal();
}

async function pvSaveAdd() {
  if (pvBusy) return;
  const enr = document.getElementById("pv-add-aluno").value;
  const etapa = document.getElementById("pv-add-etapa").value;
  if (!enr || !etapa) return;
  pvBusy = true;
  const { error } = await supabase.rpc("pv_adicionar_aluno", { p_enrollment: enr, p_etapa: etapa });
  pvBusy = false;
  if (error) { console.error(error); alert(pvErrorText(error)); return; }
  pvSel = enr;
  pvCloseEdit();
  await pvReload();
}

function pvRenderEditPanel() {
  const panel = document.getElementById("pv-edit");
  if (!pvEdit) { panel.hidden = true; panel.innerHTML = ""; }
}

function pvCloseEdit() {
  pvEdit = null;
  pvRenderEditPanel();
  pvSyncModal();
}

function pvItensFromText(texto, existentes) {
  const usados = new Set();
  return texto.split("\n").map(l => l.trim()).filter(Boolean).map(t => {
    const igual = existentes.find(i => i.texto === t && !usados.has(i.id));
    if (igual) { usados.add(igual.id); return { id: igual.id, texto: t }; }
    return { texto: t };
  });
}

async function pvSaveEdit() {
  if (pvBusy) return;
  const nome = document.getElementById("pv-f-nome").value.trim();
  const resp = document.getElementById("pv-f-resp").value.trim() || "a definir";
  if (!nome) { alert("Informe o nome da etapa."); return; }
  const existente = pvEdit.id ? pvData.etapas.find(x => x.id === pvEdit.id) : null;
  const itens = pvItensFromText(document.getElementById("pv-f-itens").value, existente ? existente.itens : []);
  pvBusy = true;
  const { error } = await supabase.rpc("pv_etapa_salvar", { p_id: pvEdit.id, p_nome: nome, p_responsavel: resp, p_itens: itens });
  pvBusy = false;
  if (error) { console.error(error); alert(pvErrorText(error)); return; }
  pvCloseEdit();
  await pvReload();
}

async function pvDeleteStep(id, alunos) {
  if (pvBusy) return;
  const e = pvData.etapas.find(x => x.id === id);
  const box = document.getElementById("pv-del-box");
  let moverPara = null;
  if (alunos > 0) {
    const outras = pvData.etapas.filter(x => x.id !== id);
    if (!outras.length) { alert("Não é possível excluir a última etapa enquanto houver alunos nela."); return; }
    if (box.hidden || !box.dataset.ok) {
      box.hidden = false;
      box.innerHTML = `<p class="q-card-sub" style="margin:0">Esta etapa tem ${alunos} aluno(s). Para onde eles vão?</p>
        <select id="pv-del-dest">${outras.map(x => `<option value="${x.id}">${escapeHtml(x.nome)}</option>`).join("")}</select>
        <button type="button" class="btn btn-danger btn-sm" data-pv-act="del-step" data-id="${id}" data-alunos="${alunos}" data-ok="1">Confirmar exclusão</button>`;
      box.dataset.ok = "1";
      return;
    }
    moverPara = document.getElementById("pv-del-dest").value;
  } else if (!confirm(`Excluir a etapa "${e.nome}"? Os itens dela também são removidos.`)) {
    return;
  }
  pvBusy = true;
  const { error } = await supabase.rpc("pv_etapa_excluir", { p_id: id, p_mover_para: moverPara });
  pvBusy = false;
  if (error) { console.error(error); alert(pvErrorText(error)); return; }
  pvSel = null;
  pvCloseEdit();
  await pvReload();
}

/* ---- ações sobre o aluno ---- */
/* renomear item com duplo clique: vale para todos os alunos (o item é da etapa); as marcações já feitas continuam */
function pvStartRename(sp) {
  const id = sp.dataset.pvRename;
  const old = sp.textContent;
  const inp = document.createElement("input");
  inp.type = "text"; inp.className = "pv-rename-in"; inp.value = old; inp.maxLength = 300;
  sp.replaceWith(inp);
  inp.focus(); inp.select();
  let fim = false;
  const salvar = async () => {
    if (fim) return;
    fim = true;
    const novo = inp.value.trim();
    if (!novo || novo === old) { pvRender(); return; }
    pvBusy = true;
    const { error } = await supabase.rpc("pv_item_renomear", { p_item: id, p_texto: novo });
    pvBusy = false;
    if (error) { console.error(error); alert(pvErrorText(error)); }
    await pvReload();
  };
  inp.addEventListener("keydown", ev => {
    if (ev.key === "Enter") { ev.preventDefault(); salvar(); }
    else if (ev.key === "Escape") { fim = true; pvRender(); }
  });
  inp.addEventListener("blur", salvar);
}

async function pvCkRpc(fn, args, confirmar) {
  if (pvBusy || !pvSel) return;
  if (confirmar && !confirm(confirmar)) return;
  pvBusy = true;
  const { error } = await supabase.rpc(fn, args);
  pvBusy = false;
  if (error) { console.error(error); alert(pvErrorText(error)); }
  await pvLoad(); pvRender(); pvCarregarAtiv();
}
function pvCkCriar() {
  const t = document.getElementById("pv-ck-titulo").value.trim() || "Checklist";
  const c = document.getElementById("pv-ck-copiar").value;
  const [tipo, id] = c ? c.split(":") : [null, null];
  pvPop = null;
  pvCkRpc("pv_checklist_criar", { p_enrollment: pvSel, p_titulo: t, p_copiar: tipo ? { tipo, id } : null });
}

async function pvComentar() {
  const el = document.getElementById("pv-coment");
  if (pvBusy || !pvSel || !el || !el.value.trim()) return;
  pvBusy = true;
  const { error } = await supabase.rpc("pv_comentar", { p_enrollment: pvSel, p_texto: el.value.trim() });
  pvBusy = false;
  if (error) { console.error(error); alert(pvErrorText(error)); return; }
  el.value = "";
  pvCarregarAtiv();
}

async function pvToggleItem(itemId, feito, enrollmentId) {
  const enr = enrollmentId || pvSel;
  if (pvBusy || !enr) return;
  pvBusy = true;
  const { error } = await supabase.rpc("pv_marcar_item", { p_enrollment: enr, p_item: itemId, p_feito: feito });
  pvBusy = false;
  if (error) { console.error(error); alert(pvErrorText(error)); }
  await pvReload();
}

async function pvMoveAluno() {
  const sel = document.getElementById("pv-move-sel");
  if (pvBusy || !sel || !pvSel) return;
  pvBusy = true;
  const { error } = await supabase.rpc("pv_mover_aluno", { p_enrollment: pvSel, p_etapa: sel.value });
  pvBusy = false;
  if (error) { console.error(error); alert(pvErrorText(error)); return; }
  await pvReload();
}

/* ---- arrastar aluno para outra etapa (mesmo gesto do Pipeline de vendas) ---- */
async function pvMoveTo(enrollmentId, etapaId) {
  if (pvBusy || !pvCanEdit() || !enrollmentId || !etapaId) return;
  const a = pvData.alunos.find(x => x.enrollment_id === enrollmentId);
  if (!a || a.etapa_id === etapaId) return;
  pvBusy = true;
  const { error } = await supabase.rpc("pv_mover_aluno", { p_enrollment: enrollmentId, p_etapa: etapaId });
  pvBusy = false;
  if (error) { console.error(error); alert(pvErrorText(error)); }
  await pvReload();
}

function pvBind() {
  const root = document.getElementById("view-posvenda");
  if (!root) return;

  root.addEventListener("dragstart", e => {
    const card = e.target.closest("[data-pv-card]");
    if (!card || !pvCanEdit()) return;
    e.dataTransfer.setData("text/plain", card.dataset.pvCard);
    e.dataTransfer.effectAllowed = "move";
    requestAnimationFrame(() => card.classList.add("dragging"));
  });
  root.addEventListener("dragend", () => {
    root.querySelectorAll(".dragging").forEach(el => el.classList.remove("dragging"));
    root.querySelectorAll(".column-cards.drag-over").forEach(el => el.classList.remove("drag-over"));
  });
  root.addEventListener("dragover", e => {
    const zone = e.target.closest("[data-pv-etapa]");
    if (!zone || !pvCanEdit()) return;
    e.preventDefault();
    zone.classList.add("drag-over");
  });
  root.addEventListener("dragleave", e => {
    const zone = e.target.closest("[data-pv-etapa]");
    if (zone && !zone.contains(e.relatedTarget)) zone.classList.remove("drag-over");
  });
  root.addEventListener("drop", e => {
    const zone = e.target.closest("[data-pv-etapa]");
    if (!zone || !pvCanEdit()) return;
    e.preventDefault();
    zone.classList.remove("drag-over");
    pvMoveTo(e.dataTransfer.getData("text/plain"), zone.dataset.pvEtapa);
  });

  document.getElementById("pv-new").addEventListener("click", () => { if (pvCanEdit()) pvOpenEdit(null); });
  document.getElementById("pv-add-card").addEventListener("click", () => { if (pvCanEdit()) pvOpenAdd(); });
  document.getElementById("pv-search-input").addEventListener("input", e => { pvQuery = e.target.value.trim(); pvRender(); });

  document.getElementById("pv-back").addEventListener("click", pvCloseAll);
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && (pvSel || pvEdit) && !e.target.closest(".pv-rename-in")) pvCloseAll();
  });
  root.addEventListener("click", e => {
    if (e.target.closest(".pv-check")) return;  /* marcar item no card não seleciona o aluno */
    if (e.target.closest("[data-pv-tagtoggle]")) { pvTagsTexto = !pvTagsTexto; pvLS("pv-tags-texto", pvTagsTexto ? "1" : "0"); pvRender(); return; }
    const card = e.target.closest("[data-pv-card]");
    if (card) { pvSel = card.dataset.pvCard; pvPop = null; pvAtiv = null; pvRender(); pvCarregarMembros().then(() => { if (pvSel) { const a = document.getElementById("pv-det"); } }); pvCarregarAtiv(); return; }
    const b = e.target.closest("[data-pv-act]");
    if (b && b.dataset.pvAct === "collapse") {
      pvColapsadas.has(b.dataset.id) ? pvColapsadas.delete(b.dataset.id) : pvColapsadas.add(b.dataset.id);
      pvLS("pv-colapsadas", [...pvColapsadas].join(","));
      pvRender();
      return;
    }
    if (b && b.dataset.pvAct === "setview") {
      pvView = b.dataset.view === "meses" ? "meses" : "etapas";
      pvLS("pv-view", pvView);
      pvSel = null; pvEdit = null;
      const note = document.getElementById("pv-note");
      note.textContent = pvCanEdit() ? "Marque os itens de cada aluno. Ao concluir todos os itens de uma etapa, o aluno avança para a próxima." : "Você pode acompanhar os alunos. Só ADM, Gerente e Suporte alteram.";
      pvRender();
      return;
    }
    if (b && b.dataset.pvAct === "ano") { pvAnoManual = true; pvAno += Number(b.dataset.d) || 0; pvRender(); return; }
    if (!b || !pvCanEdit()) return;
    const act = b.dataset.pvAct;
    if (act === "edit-step") pvOpenEdit(b.dataset.id);
    else if (act === "save-step") pvSaveEdit();
    else if (act === "add-card-save") pvSaveAdd();
    else if (act === "cancel-edit") pvCloseEdit();
    else if (act === "close") pvCloseAll();
    else if (act === "pop") { pvPop = pvPop === b.dataset.pop ? null : b.dataset.pop; pvRenderDetail(); if (pvPop === "memb") pvCarregarMembros().then(pvRenderDetail); }
    else if (act === "ck-add") pvCkCriar();
    else if (act === "ck-del") pvCkRpc("pv_checklist_excluir", { p_id: b.dataset.id }, "Excluir este checklist e todos os itens dele?");
    else if (act === "ck-item-add") { const inp = root.querySelector(`[data-ck-novo="${b.dataset.id}"]`); if (inp && inp.value.trim()) pvCkRpc("pv_ck_item_adicionar", { p_checklist: b.dataset.id, p_texto: inp.value.trim() }); }
    else if (act === "ck-item-del") pvCkRpc("pv_ck_item_excluir", { p_item: b.dataset.id });
    else if (act === "etq-add") { const a = pvData.alunos.find(x => x.enrollment_id === pvSel); const n = document.getElementById("pv-etq-nome"); if (a) pvSalvarCartao({ etiquetas: [...(a.etiquetas || []), { cor: b.dataset.cor, nome: n ? n.value.trim() : "" }] }); }
    else if (act === "etq-del") { const a = pvData.alunos.find(x => x.enrollment_id === pvSel); if (a) pvSalvarCartao({ etiquetas: (a.etiquetas || []).filter((_, i) => i !== Number(b.dataset.i)) }); }
    else if (act === "prazo-save") { const v = document.getElementById("pv-prazo").value; pvSalvarCartao({ prazo: v || null }); }
    else if (act === "prazo-clear") pvSalvarCartao({ prazo: null });
    else if (act === "comentar") pvComentar();
    else if (act === "add-card") pvOpenAdd(b.dataset.id);
    else if (act === "del-step") pvDeleteStep(b.dataset.id, Number(b.dataset.alunos) || 0);
    else if (act === "move") pvMoveAluno();
  });

  root.addEventListener("change", e => {
    const mv = e.target.closest("#pv-move-sel");
    if (mv && pvCanEdit() && pvSel) { pvMoveTo(pvSel, mv.value).then(pvCarregarAtiv); return; }
    const tg = e.target.closest("[data-pv-tag]");
    if (tg && pvCanEdit()) {
      const a = pvData.alunos.find(x => x.enrollment_id === pvSel), t = pvTagLib[Number(tg.dataset.pvTag)];
      if (a && t) {
        const sem = (a.etiquetas || []).filter(x => !(x.cor === t.cor && x.nome === t.nome));
        pvSalvarCartao({ etiquetas: tg.checked ? [...sem, { cor: t.cor, nome: t.nome }] : sem });
      }
      return;
    }
    const mb = e.target.closest("[data-pv-memb]");
    if (mb && pvCanEdit()) {
      const a = pvData.alunos.find(x => x.enrollment_id === pvSel);
      if (a) {
        const set = new Set(a.membros || []);
        if (mb.checked) set.add(mb.dataset.pvMemb); else set.delete(mb.dataset.pvMemb);
        pvSalvarCartao({ membros: [...set] });
      }
      return;
    }
    const ci = e.target.closest("[data-ck-item]");
    if (ci && pvCanEdit()) { pvCkRpc("pv_ck_item_marcar", { p_item: ci.dataset.ckItem, p_feito: ci.checked }); return; }
    const cb = e.target.closest("[data-pv-item]");
    if (cb && pvCanEdit()) {
      /* marcou dentro de um card: vale para o aluno daquele card (não o selecionado embaixo) */
      const card = cb.closest("[data-pv-card]");
      pvToggleItem(cb.dataset.pvItem, cb.checked, card ? card.dataset.pvCard : null).then(pvCarregarAtiv);
    }
  });
  root.addEventListener("focusout", e => {
    if (e.target.id !== "pv-desc" || !pvCanEdit() || !pvSel) return;
    const a = pvData.alunos.find(x => x.enrollment_id === pvSel);
    if (a && (a.descricao || "") !== e.target.value) pvSalvarCartao({ descricao: e.target.value }, false);
  });
  root.addEventListener("input", e => {
    if (e.target.id !== "pv-memb-q") return;
    const q = e.target.value.trim().toLowerCase();
    root.querySelectorAll(".pv-memb").forEach(l => { l.hidden = !!q && !l.dataset.nome.includes(q); });
  });
  root.addEventListener("keydown", e => {
    if (e.key !== "Enter" || !e.target.matches("[data-ck-novo]")) return;
    e.preventDefault();
    const b = root.querySelector(`[data-pv-act="ck-item-add"][data-id="${e.target.dataset.ckNovo}"]`);
    if (b) b.click();
  });
  root.addEventListener("dblclick", e => {
    const t = e.target.closest("[data-ck-titulo],[data-ck-rename]");
    if (t && pvCanEdit() && !pvBusy) {
      const titulo = !!t.dataset.ckTitulo;
      const novo = prompt(titulo ? "Novo título do checklist:" : "Novo texto do item:", t.textContent);
      if (novo && novo.trim() && novo.trim() !== t.textContent) {
        titulo ? pvCkRpc("pv_checklist_renomear", { p_id: t.dataset.ckTitulo, p_titulo: novo.trim() })
               : pvCkRpc("pv_ck_item_renomear", { p_item: t.dataset.ckRename, p_texto: novo.trim() });
      }
      return;
    }
    const sp = e.target.closest("[data-pv-rename]");
    if (sp && pvCanEdit() && !pvBusy) pvStartRename(sp);
  });
}

pvBind();
