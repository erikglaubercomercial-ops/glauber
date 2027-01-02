/* ============================================================
   SESSÃO / PERMISSÕES DE NAVEGAÇÃO
   ============================================================ */
let session = null;

function canAccessView(view) {
  if (!session) return false;
  /* Sócio vê todas as telas (exceto Usuários); a edição continua só com as permissões da função principal */
  if (isSocioSession() && view !== "usuarios") return true;
  if (view === "dashboard") return true;
  /* telas novas ainda em construção — liberadas pra todo mundo por
     enquanto, sem nenhum conteúdo real por trás; quando ganharem
     funcionalidade de verdade, passam a exigir permissão por função
     como os demais módulos */
  if (view === "formularios" || view === "areaaluno") return true;
  /* Templates de e-mail: o influenciador não usa esta tela (as demais funções seguem como estavam) */
  if (view === "templates") return session.role !== "Influencer";
  /* Meus links: cada usuário tem a própria página de links da bio */
  if (view === "linkbio") return true;
  /* Mensagens internas: qualquer usuário ativo envia e recebe */
  if (view === "mensagens") return true;
  /* WhatsApp: caixa de entrada do número da empresa — ADM e Gerente veem tudo, Consultor só as conversas dos próprios leads */
  if (view === "whatsapp") return ["ADM", "Gerente", "Consultor"].includes(session.role);
  if (view === "usuarios") return session.role === "ADM";
  /* Minhas comissões: planilha de acompanhamento do consultor (só as dele; o banco devolve apenas as linhas dele) */
  if (view === "mincomissoes") return session.role === "Consultor" || session.role === "Influencer" || hasModuleAccess(session.role, "financeiro");
  /* Regras e guias: qualquer pessoa logada abre a tela. Quais guias aparecem depende da função (regras-guias.js): comissões só para quem recebe/gere comissão; o Manifesto (seção Marca) para todos os colaboradores */
  if (view === "regras") return true;
  /* Relatórios: gerador de relatórios com valores, comissões e lucro de todos — quem acessa o módulo Financeiro (ADM; Sócio entra pela regra geral lá em cima) */
  if (view === "relatorios") return hasModuleAccess(session.role, "financeiro");
  /* pipeline de pós-venda: ADM, Gerente e Suporte veem e alteram; Sócio só vê (a regra fica no banco também) */
  if (view === "posvenda") return typeof pvCanView === "function" && pvCanView();
  if (view === "agenda") return session.role !== "Influencer";
  /* MKT e Mapa Mental: ADM, Gerente e MKT editam; o Consultor só visualiza (o banco também só deixa ele ler) */
  if (view === "mkt" || view === "mapamental") return ["ADM", "Gerente", "MKT", "Consultor"].includes(session.role);
  /* Apresentações: a mesma regra do MKT e, além dela, o Financeiro abre a tela só para ver as de gestão (balanço...); o banco confere */
  if (view === "apresentacoes") return ["ADM", "Gerente", "MKT", "Consultor", "Financeiro"].includes(session.role);
  /* Time: a Arena dos Times é para todo o time (competição); o cadastro de colaboradores segue a permissão do módulo */
  if (view === "colaboradores") return session.role !== "Influencer";
  if (view === "leadsparados") return session.role === "ADM" || session.role === "Gerente";
  /* uso do App de Intercâmbio: só ADM e Gerente (o influenciador não precisa desta tela).
     Quem restringe de verdade são as funções app_* do Supabase. */
  if (view === "appacomp") return session.role === "ADM" || session.role === "Gerente";
  if (view === "meusleads") return hasModuleAccess(session.role, "leads");
  if (view === "escolas") return hasModuleAccess(session.role, "produtos") || hasModuleAccess(session.role, "cotacao");
  return hasModuleAccess(session.role, view);
}

function renderSessionChip() {
  if (!session) return;
  document.getElementById("session-avatar").textContent = initials(session.name) || "?";
  document.getElementById("session-name").textContent = session.name;
  document.getElementById("session-email").textContent = session.email;
}

document.getElementById("btn-signout").addEventListener("click", async () => {
  await signOut();
  window.location.href = "login.html";
});

/* ============================================================
   SIDEBAR: recolher/expandir
   ============================================================ */
const SIDEBAR_COLLAPSED_KEY = "crm-vendas-sidebar-collapsed";

function initSidebarToggle() {
  const sidebar = document.getElementById("sidebar");
  const toggle = document.getElementById("sidebar-toggle");
  const salvo = localStorage.getItem(SIDEBAR_COLLAPSED_KEY);
  /* sem escolha salva: em janela estreita (notebook pequeno) o menu já abre recolhido */
  const collapsed = salvo === null ? window.innerWidth < 1100 : salvo === "1";
  /* menu recolhido mostra só os ícones: o nome de cada item aparece ao passar o mouse */
  const dicas = isCollapsed => {
    sidebar.querySelectorAll(".nav-item, .sidebar-signout").forEach(el => {
      if (isCollapsed) {
        const t = (el.querySelector("span:last-child") || el).textContent.trim();
        if (t) { el.dataset.dica = "1"; el.title = t; }
      } else if (el.dataset.dica) { el.removeAttribute("title"); delete el.dataset.dica; }
    });
  };
  sidebar.classList.toggle("collapsed", collapsed);
  toggle.title = collapsed ? "Expandir menu" : "Recolher menu";
  dicas(collapsed);

  toggle.addEventListener("click", () => {
    const isCollapsed = sidebar.classList.toggle("collapsed");
    toggle.title = isCollapsed ? "Expandir menu" : "Recolher menu";
    localStorage.setItem(SIDEBAR_COLLAPSED_KEY, isCollapsed ? "1" : "0");
    dicas(isCollapsed);
  });

  /* celular: sidebar vira gaveta aberta pelo botão hambúrguer (o CSS
     só mostra o botão/gaveta em tela estreita); fecha ao tocar no fundo
     escuro ou ao escolher uma tela */
  const backdrop = document.getElementById("sidebar-backdrop");
  const closeDrawer = () => {
    sidebar.classList.remove("mobile-open");
    backdrop.classList.remove("open");
  };
  document.getElementById("mobile-nav-toggle").addEventListener("click", () => {
    sidebar.classList.add("mobile-open");
    backdrop.classList.add("open");
  });
  backdrop.addEventListener("click", closeDrawer);
  const navEl = document.getElementById("sidebar-nav");
  navEl.addEventListener("click", e => {
    const nav = e.currentTarget;
    if (nav.classList.contains("edit-mode")) return;
    if (e.target.closest(".nav-chevron")) return;
    if (e.target.closest(".nav-item, .nav-subitem")) closeDrawer();
  });

  /* setinha dos itens com submenu: esconde/mostra os submenus. Fase de
     captura pra o clique na setinha não chegar no botão do item (que
     trocaria de tela) */
  navEl.addEventListener("click", e => {
    const chev = e.target.closest(".nav-chevron");
    if (!chev || navEl.classList.contains("edit-mode")) return;
    e.preventDefault();
    e.stopPropagation();
    const id = chev.dataset.navChevron;
    const collapsed = getCollapsedMenuParents();
    if (collapsed.has(id)) collapsed.delete(id); else collapsed.add(id);
    setCollapsedMenuParents(collapsed);
    refreshMenuChevrons();
  }, true);
}

/* esconde o título de um grupo quando nenhum item dele aparece para esta pessoa (permissões); em modo de edição mostra todos */
function refreshMenuSectionLabels() {
  const nav = document.getElementById("sidebar-nav");
  if (!nav) return;
  const editing = nav.classList.contains("edit-mode");
  let label = null, visible = false;
  const apply = () => {
    if (!label) return;
    const hide = !editing && !visible;
    const want = hide ? "none" : "";
    if (label.style.display !== want) label.style.display = want;
  };
  Array.from(nav.children).forEach(el => {
    if (el.matches(".nav-label")) { apply(); label = el; visible = false; return; }
    if (el.classList.contains("nav-item-sub") || el.classList.contains("nav-subitem") || el.classList.contains("nav-drag-handle")) return;
    if (el.style.display !== "none") visible = true;
  });
  apply();
}
document.addEventListener("DOMContentLoaded", () => {
  const nav = document.getElementById("sidebar-nav");
  if (!nav || typeof MutationObserver !== "function") return;
  new MutationObserver(refreshMenuSectionLabels).observe(nav, { subtree: true, childList: true, attributes: true, attributeFilter: ["style", "class"] });
  refreshMenuSectionLabels();
});

/* ---- submenus recolhíveis: estado salvo por navegador ---- */
const MENU_COLLAPSED_KEY = "crm-vendas-menu-collapsed";
function getCollapsedMenuParents() {
  try { return new Set(JSON.parse(localStorage.getItem(MENU_COLLAPSED_KEY) || "[]")); }
  catch (err) { return new Set(); }
}
function setCollapsedMenuParents(set) {
  try { localStorage.setItem(MENU_COLLAPSED_KEY, JSON.stringify([...set])); } catch (err) { /* sem storage: só não lembra */ }
}

/* desenha a setinha nos itens que têm submenu visível e aplica o
   estado recolhido/aberto; chamar de novo sempre que a estrutura do
   menu mudar */
function refreshMenuChevrons() {
  const nav = document.getElementById("sidebar-nav");
  nav.querySelectorAll(".nav-chevron").forEach(c => c.remove());
  const collapsed = getCollapsedMenuParents();
  const parents = [...new Set([...nav.querySelectorAll("[data-parent]")].map(el => el.dataset.parent))];
  parents.forEach(parentId => {
    const parentEl = navElementFor(parentId);
    const children = [...nav.querySelectorAll(`[data-parent="${parentId}"]`)];
    /* item pai escondido para esta pessoa (permissão): o filho que ela acessa aparece como item normal, sem recuo e sem depender de um submenu que ela não vê */
    const parentGone = !!parentEl && parentEl.style.display === "none" && !nav.classList.contains("edit-mode");
    children.forEach(ch => {
      ch.classList.toggle("nav-sub-hidden", collapsed.has(parentId) && !parentGone);
      ch.classList.toggle("nav-item-orphan", parentGone);
    });
    const anyVisible = children.some(ch => ch.style.display !== "none");
    if (!parentEl || !anyVisible || parentEl.style.display === "none") return;
    const chev = document.createElement("span");
    chev.className = "nav-chevron" + (collapsed.has(parentId) ? " collapsed" : "");
    chev.dataset.navChevron = parentId;
    chev.setAttribute("role", "button");
    chev.setAttribute("aria-expanded", collapsed.has(parentId) ? "false" : "true");
    chev.title = t("nav.toggleSubmenu");
    chev.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>';
    parentEl.appendChild(chev);
  });
}

/* ao abrir uma tela que está dentro de um submenu recolhido, reabre o submenu */
function ensureMenuParentExpanded(view) {
  const el = document.querySelector(`#sidebar-nav .nav-item[data-view="${view}"]`);
  if (!el || !el.dataset.parent) return;
  const collapsed = getCollapsedMenuParents();
  if (!collapsed.has(el.dataset.parent)) return;
  collapsed.delete(el.dataset.parent);
  setCollapsedMenuParents(collapsed);
  refreshMenuChevrons();
}

/* ============================================================
   NAVIGATION
   ============================================================ */
const CURRENT_VIEW_KEY = "crm-vendas-current-view";
let currentView = "dashboard";

/* Ao atualizar a página (F5) o CRM volta para a mesma tela E para a mesma aba interna
   (ex.: Financeiro › Comissões, Agenda › Mês, Time › Colaboradores). Só clique de verdade do usuário grava a aba;
   cliques feitos pelo código (ex.: o Financeiro abrindo no Dashboard) não contam. */
const SUBTAB_KEY = "crm-vendas-subtabs";
let subtabRestorePending = true;
function readSubtabs() { try { return JSON.parse(localStorage.getItem(SUBTAB_KEY) || "{}") || {}; } catch (e) { return {}; } }
document.addEventListener("click", e => {
  if (!e.isTrusted) return;
  const b = e.target && e.target.closest ? e.target.closest(".subtabs[id] .subtab") : null;
  if (!b) return;
  const attr = b.getAttributeNames().find(n => n.startsWith("data-") && n !== "data-i18n");
  if (!attr) return;
  try {
    const all = readSubtabs();
    all[b.closest(".subtabs[id]").id] = { attr, val: b.getAttribute(attr) };
    localStorage.setItem(SUBTAB_KEY, JSON.stringify(all));
  } catch (err) { /* sem armazenamento: só não lembra a aba */ }
}, true);
function restoreSubtabs(view) {
  if (!subtabRestorePending) return;
  subtabRestorePending = false;
  const saved = readSubtabs();
  const sec = document.getElementById(`view-${view === "meusleads" ? "leads" : view}`);
  if (!sec) return;
  sec.querySelectorAll(".subtabs[id]").forEach(box => {
    const sv = saved[box.id];
    if (!sv || !sv.attr) return;
    const btn = Array.from(box.querySelectorAll(".subtab")).find(x => x.getAttribute(sv.attr) === sv.val);
    if (btn && btn.offsetParent !== null && !btn.classList.contains("active")) btn.click();
  });
}

function initNavigation() {
  const navItems = document.querySelectorAll(".nav-item[data-view]");
  navItems.forEach(item => {
    const view = item.dataset.view;
    if (!canAccessView(view)) {
      item.style.display = "none";
      return;
    }
    item.style.display = "";
    item.addEventListener("click", () => switchView(view));
  });

  if (session && session.role === "ADM") {
    document.getElementById("btn-manage-stages").style.display = "";
    document.getElementById("btn-manage-rotation").style.display = "";
    document.getElementById("btn-wa-first-message").style.display = "";
  }

  const priorityOrder = ["dashboard", "leads", "pipeline", "cotacao", "produtos", "financeiro", "matriculas", "colaboradores", "usuarios"];
  const savedView = localStorage.getItem(CURRENT_VIEW_KEY);
  const restoreView = savedView && canAccessView(savedView) ? savedView : null;
  const firstAccessible = priorityOrder.find(canAccessView);
  switchView(restoreView || firstAccessible || "leads");
  restoreSubtabs(currentView);
}

function switchView(view) {
  if (!canAccessView(view)) return;
  /* o botão "WhatsApp" do menu agora abre o WhatsApp Peregrinos Consultores (app dos consultores), em vez da tela antiga */
  if (view === "whatsapp") { window.open("/consultores/", "_blank", "noopener"); if (localStorage.getItem(CURRENT_VIEW_KEY) === "whatsapp") localStorage.removeItem(CURRENT_VIEW_KEY); return; }
  closeRowMenu();
  if (currentView === "pipeline" && view !== "pipeline") boardScrollPark();   /* guarda a rolagem do quadro antes de a tela ser escondida */
  currentView = view;
  localStorage.setItem(CURRENT_VIEW_KEY, view);
  document.querySelectorAll(".nav-item[data-view]").forEach(item => {
    item.classList.toggle("active", item.dataset.view === view);
  });
  ensureMenuParentExpanded(view);
  const sectionId = view === "meusleads" ? "leads" : view;
  document.querySelectorAll(".view").forEach(section => {
    section.classList.toggle("active", section.id === `view-${sectionId}`);
  });
  if (view === "pipeline") boardScrollUnpark();   /* tela de volta: devolve a rolagem que ficou guardada */
  document.getElementById("view-title").textContent = t(`nav.${view}`);
  if (view === "dashboard") renderDashboardView();
  if (view === "leads" || view === "meusleads") {
    leadsOwnOnlyMode = view === "meusleads";
    renderLeadFilterOptions();
    renderLeads();
  }
  if (view === "escolas") renderEscolas();
  if (view === "appacomp") renderAppTracking();
  if (view === "mapamental" && typeof renderMindMapView === "function") renderMindMapView();
  if (view === "apresentacoes" && typeof renderApresentacoes === "function") renderApresentacoes();
  if (view === "linkbio" && typeof renderLinkBio === "function") renderLinkBio();
  if (view === "whatsapp" && typeof renderWhatsApp === "function") renderWhatsApp();
  if (view === "usuarios" && typeof renderApiKeys === "function") renderApiKeys();
  if (view === "usuarios" && typeof refreshInfluencerLinks === "function") refreshInfluencerLinks();
  if (view === "areaaluno" && typeof renderAreaAlunoAdmin === "function") renderAreaAlunoAdmin();
  if (view === "templates" && typeof renderEmailTemplates === "function") renderEmailTemplates();
  if (view === "agenda" && typeof renderAgendaScreen === "function") renderAgendaScreen();
  if (view === "financeiro" && typeof showFinanceiroDashboard === "function") showFinanceiroDashboard();
  if (view === "mincomissoes" && typeof renderMinhasComissoes === "function") renderMinhasComissoes();
  if (view === "regras" && typeof renderRegras === "function") renderRegras();
  if (view === "relatorios" && typeof renderRelatorios === "function") renderRelatorios();
  if (view === "mensagens" && typeof renderMensagens === "function") renderMensagens();
  if (view === "posvenda" && typeof renderPosVenda === "function") renderPosVenda();
  if (view === "colaboradores" && typeof showTimeTab === "function") {
    const doc = document.getElementById("time-tab-cadastro");
    if (doc) doc.style.display = hasModuleAccess(session.role, "colaboradores") ? "" : "none";
    showTimeTab("arena");
  }
  if (view === "leadsparados") {
    document.getElementById("subview-stuck-detalhe").classList.remove("active");
    document.getElementById("subview-stuck-overview").classList.add("active");
    renderStuckOverview();
  }
}

/* refaz o título da tela e os textos gerados por JS quando o idioma muda */
document.addEventListener("langchange", () => {
  const titleEl = document.getElementById("view-title");
  if (titleEl) titleEl.textContent = t(`nav.${currentView}`);
  if (currentView === "dashboard" && session) renderDashboardView();
});

/* ============================================================
   MENU LATERAL — ordem/submenus configuráveis pelo ADM, salvos
   numa linha única (menu_config) e valendo pra todo mundo.
   Não altera função nenhuma: só reordena os nós já existentes
   na sidebar (ícones e textos continuam vindo do HTML/i18n).
   ============================================================ */
/* Ordem do menu: atender → vender → cuidar do aluno → catálogo → equipe → captação → financeiro (por último) */
const DEFAULT_MENU_STRUCTURE = {
  sections: [
    { id: "inicio", items: [{ id: "dashboard" }] },
    { id: "atendimento", items: [
      { id: "whatsapp" },
      { id: "leads", children: ["meusleads", "leadsparados"] },
      { id: "agenda" },
      { id: "templates" },
    ] },
    { id: "venda", items: [
      { id: "pipeline" },
      { id: "cotacao" },
      { id: "contratos" },
    ] },
    { id: "posvenda", items: [
      { id: "matriculas" },
      { id: "areaaluno", children: ["areaaluno-preview-link"] },
    ] },
    { id: "catalogo", items: [
      { id: "produtos" },
      { id: "escolas" },
    ] },
    { id: "equipe", items: [
      { id: "colaboradores" },
      { id: "usuarios" },
    ] },
    { id: "captacao", items: [
      { id: "linkbio" },
      { id: "formularios" },
      { id: "mkt", children: ["mapamental", "apresentacoes"] },
      { id: "appacomp" },
    ] },
    { id: "fin", items: [{ id: "financeiro" }, { id: "relatorios" }] },
  ],
};

let menuConfig = DEFAULT_MENU_STRUCTURE;

async function loadMenuConfig() {
  const { data, error } = await supabase.from("menu_config").select("structure").eq("id", 1).single();
  if (error || !data || !data.structure || !Array.isArray(data.structure.sections)) return DEFAULT_MENU_STRUCTURE;
  return data.structure;
}
async function saveMenuConfigRemote(structure) {
  const { error } = await supabase.from("menu_config")
    .update({ structure, updated_by_name: session.name || "", updated_at: new Date().toISOString() })
    .eq("id", 1);
  if (error) console.error("Erro ao salvar menu:", error);
  return !error;
}

function navIdOf(el) {
  return el ? (el.dataset.navId || el.dataset.view || null) : null;
}
function navElementFor(id) {
  return document.querySelector(`#sidebar-nav [data-nav-id="${id}"]`) || document.querySelector(`#sidebar-nav [data-view="${id}"]`);
}

function applyMenuStructure(structure) {
  const nav = document.getElementById("sidebar-nav");
  /* item novo (ainda fora do menu salvo): fica logo depois de Produtos */
  const inStructure = id => (structure.sections || []).some(sec => (sec.items || []).some(it => it.id === id || (it.children || []).includes(id)));
  const escolasEl = navElementFor("escolas");
  const produtosEl = navElementFor("produtos");
  if (escolasEl && produtosEl && !inStructure("escolas")) nav.insertBefore(escolasEl, produtosEl.nextSibling);
  /* MKT + Mapa Mental: itens novos entram logo depois de Templates */
  const mktEl = navElementFor("mkt"), mapaEl = navElementFor("mapamental"), templatesEl = navElementFor("templates");
  if (mktEl && mapaEl && templatesEl && !inStructure("mkt")) {
    nav.insertBefore(mktEl, templatesEl.nextSibling);
    mapaEl.classList.add("nav-item-sub"); mapaEl.dataset.parent = "mkt";
    nav.insertBefore(mapaEl, mktEl.nextSibling);
  }
  const agendaEl = navElementFor("agenda");
  const pipelineEl = navElementFor("pipeline");
  if (agendaEl && pipelineEl && !inStructure("agenda")) nav.insertBefore(agendaEl, pipelineEl.nextSibling);
  const relEl = navElementFor("relatorios");
  (structure.sections || []).forEach(section => {
    const label = document.querySelector(`#sidebar-nav .nav-label[data-nav-section="${section.id}"]`);
    if (!label) return;
    let anchor = label;
    (section.items || []).forEach(item => {
      const el = navElementFor(item.id);
      if (!el) return;
      el.classList.remove("nav-item-sub");
      delete el.dataset.parent;
      nav.insertBefore(el, anchor.nextSibling);
      anchor = el;
      (item.children || []).forEach(childId => {
        const childEl = navElementFor(childId);
        if (!childEl) return;
        childEl.classList.add("nav-item-sub");
        childEl.dataset.parent = item.id;
        nav.insertBefore(childEl, anchor.nextSibling);
        anchor = childEl;
      });
    });
  });
  /* Relatórios ainda fora do menu salvo pelo ADM: fica logo depois de Financeiro */
  const finEl = navElementFor("financeiro");
  if (relEl && finEl && !inStructure("relatorios")) nav.insertBefore(relEl, finEl.nextSibling);
  /* Apresentações ainda fora do menu salvo pelo ADM: sub-item do MKT, logo depois de Mapa Mental (ou do próprio MKT) */
  const aprEl = navElementFor("apresentacoes");
  if (aprEl && !inStructure("apresentacoes")) {
    const aprParent = navElementFor("mkt"), aprMapa = navElementFor("mapamental");
    const aprAfter = aprMapa && aprMapa.dataset.parent === "mkt" ? aprMapa : aprParent;
    if (aprAfter) {
      aprEl.classList.add("nav-item-sub"); aprEl.dataset.parent = "mkt";
      nav.insertBefore(aprEl, aprAfter.nextSibling);
    }
  }
}

function serializeMenuStructure() {
  const nav = document.getElementById("sidebar-nav");
  const sections = [];
  let currentSection = null;
  let currentTopItem = null;
  Array.from(nav.children).forEach(el => {
    if (el.matches(".nav-label")) {
      currentSection = { id: el.dataset.navSection, items: [] };
      sections.push(currentSection);
      currentTopItem = null;
      return;
    }
    if (el.classList.contains("nav-drag-handle") || !currentSection) return;
    const id = navIdOf(el);
    if (!id) return;
    if (el.classList.contains("nav-item-sub")) {
      if (currentTopItem) {
        currentTopItem.children = currentTopItem.children || [];
        currentTopItem.children.push(id);
      }
      return;
    }
    currentTopItem = { id };
    currentSection.items.push(currentTopItem);
  });
  return { sections };
}

function clearMenuDropMarkers() {
  document.querySelectorAll("#sidebar-nav [data-drop]").forEach(el => el.removeAttribute("data-drop"));
}

function setMenuDragHandles(on) {
  document.querySelectorAll("#sidebar-nav .nav-item, #sidebar-nav .nav-subitem").forEach(el => {
    let handle = el.querySelector(".nav-drag-handle");
    if (on) {
      if (!handle) {
        handle = document.createElement("span");
        handle.className = "nav-drag-handle";
        handle.textContent = "⠿";
        el.insertBefore(handle, el.firstChild);
      }
      el.draggable = true;
    } else {
      if (handle) handle.remove();
      el.removeAttribute("draggable");
    }
  });
}

/* bloqueia clique/navegação enquanto o menu está em modo de edição
   (arrastar não pode disparar troca de tela nem abrir o link externo) */
function menuEditClickBlocker(e) {
  e.preventDefault();
  e.stopPropagation();
}

let menuEditBackupHtml = null;

function initMenuEditor() {
  const nav = document.getElementById("sidebar-nav");
  const editBtn = document.getElementById("btn-edit-menu");
  const editBar = document.getElementById("sidebar-nav-edit-bar");
  const cancelBtn = document.getElementById("btn-menu-cancel");
  const saveBtn = document.getElementById("btn-menu-save");
  if (!editBtn) return;

  editBtn.style.display = session && session.role === "ADM" ? "flex" : "none";
  if (!(session && session.role === "ADM")) return;

  function enterEditMode() {
    menuEditBackupHtml = nav.innerHTML;
    nav.classList.add("edit-mode");
    nav.addEventListener("click", menuEditClickBlocker, true);
    editBtn.classList.add("active");
    editBar.style.display = "flex";
    setMenuDragHandles(true);
  }
  function exitEditMode() {
    nav.classList.remove("edit-mode");
    nav.removeEventListener("click", menuEditClickBlocker, true);
    editBtn.classList.remove("active");
    editBar.style.display = "none";
    setMenuDragHandles(false);
    clearMenuDropMarkers();
    refreshMenuChevrons();
  }

  editBtn.addEventListener("click", () => {
    if (nav.classList.contains("edit-mode")) exitEditMode();
    else enterEditMode();
  });

  cancelBtn.addEventListener("click", () => {
    nav.innerHTML = menuEditBackupHtml;
    exitEditMode();
    initNavigation();
  });

  saveBtn.addEventListener("click", async () => {
    const structure = serializeMenuStructure();
    saveBtn.disabled = true;
    const original = saveBtn.textContent;
    saveBtn.textContent = t("nav.savingMenu");
    const ok = await saveMenuConfigRemote(structure);
    saveBtn.disabled = false;
    saveBtn.textContent = original;
    if (!ok) { alert(t("nav.saveMenuError")); return; }
    menuConfig = structure;
    exitEditMode();
  });

  let draggedEl = null;

  nav.addEventListener("dragstart", e => {
    const el = e.target.closest(".nav-item, .nav-subitem");
    if (!el || !nav.classList.contains("edit-mode")) return;
    draggedEl = el;
    e.dataTransfer.effectAllowed = "move";
    requestAnimationFrame(() => el.classList.add("dragging"));
  });
  nav.addEventListener("dragend", () => {
    if (draggedEl) draggedEl.classList.remove("dragging");
    draggedEl = null;
    clearMenuDropMarkers();
  });
  nav.addEventListener("dragover", e => {
    if (!draggedEl || !nav.classList.contains("edit-mode")) return;
    const target = e.target.closest(".nav-item, .nav-subitem, .nav-label");
    clearMenuDropMarkers();
    if (!target || target === draggedEl) return;
    e.preventDefault();
    const draggedId = navIdOf(draggedEl);
    if (target.matches(".nav-label")) {
      target.dataset.drop = "label";
      return;
    }
    const rect = target.getBoundingClientRect();
    const offset = (e.clientY - rect.top) / rect.height;
    const targetIsChildOfDragged = target.dataset.parent === draggedId;
    const canNest = target.matches(".nav-item") && !target.classList.contains("nav-item-sub") && !targetIsChildOfDragged;
    if (canNest && offset > 0.3 && offset < 0.7) {
      target.dataset.drop = "nest";
    } else if (offset < 0.5) {
      target.dataset.drop = "before";
    } else {
      target.dataset.drop = "after";
    }
  });
  nav.addEventListener("drop", e => {
    if (!draggedEl || !nav.classList.contains("edit-mode")) return;
    const target = e.target.closest(".nav-item, .nav-subitem, .nav-label");
    if (!target || target === draggedEl) { clearMenuDropMarkers(); return; }
    e.preventDefault();
    const draggedId = navIdOf(draggedEl);
    const dropMode = target.dataset.drop;
    const targetIsChildOfDragged = target.dataset.parent === draggedId;

    draggedEl.classList.remove("nav-item-sub");
    delete draggedEl.dataset.parent;

    if (target.matches(".nav-label")) {
      nav.insertBefore(draggedEl, target.nextSibling);
    } else if (dropMode === "nest" && !targetIsChildOfDragged) {
      let insertAfterEl = target;
      let next = target.nextElementSibling;
      const targetId = navIdOf(target);
      while (next && next.classList.contains("nav-item-sub") && next.dataset.parent === targetId) {
        insertAfterEl = next;
        next = next.nextElementSibling;
      }
      draggedEl.classList.add("nav-item-sub");
      draggedEl.dataset.parent = targetId;
      nav.insertBefore(draggedEl, insertAfterEl.nextSibling);
    } else if (dropMode === "before") {
      if (target.classList.contains("nav-item-sub") && !targetIsChildOfDragged) {
        draggedEl.classList.add("nav-item-sub");
        draggedEl.dataset.parent = target.dataset.parent;
      }
      nav.insertBefore(draggedEl, target);
    } else {
      if (target.classList.contains("nav-item-sub") && !targetIsChildOfDragged) {
        draggedEl.classList.add("nav-item-sub");
        draggedEl.dataset.parent = target.dataset.parent;
      }
      nav.insertBefore(draggedEl, target.nextSibling);
    }
    clearMenuDropMarkers();
  });
}

function currency(v) {
  return (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "EUR" });
}

/* nome do lead clicável: abre a ficha do cliente em qualquer tela (ver ficha-cliente.js) */
function leadLink(leadId, text) {
  const safe = escapeHtml(text == null ? "" : String(text));
  return leadId ? `<span class="lead-link" data-lead-id="${leadId}" title="Abrir a ficha do cliente">${safe}</span>` : safe;
}
function leadIdOfDeal(dealId) { const d = deals.find(x => x.id === dealId); return d ? d.leadId : null; }
function leadIdOfEnrollment(enrId) { const e = enrollments.find(x => x.id === enrId); return e ? e.leadId : null; }

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str || "";
  return div.innerHTML;
}

/* traduz valores fixos de status/temperatura pra exibição, sem tocar no
   valor gravado no banco (que continua em português) — valores livres
   (ex.: origem, categoria, escola) não estão aqui de propósito, pois são
   editáveis pelo ADM e não têm tradução automática possível */
const STATUS_I18N_MAP = {
  "Novo": "status.novo", "Em contato": "status.emContato", "Qualificado": "status.qualificado", "Venda realizada": "status.vendaRealizada", "Descartado": "status.descartado",
  "Quente": "status.quente", "Morno": "status.morno", "Frio": "status.frio",
  "Aguardando aluno": "status.aguardandoAluno", "Preenchido pelo aluno": "status.preenchidoPeloAluno", "Completo": "status.completo",
  "Aguardando colaborador": "status.aguardandoColaborador", "Preenchido pelo colaborador": "status.preenchidoPeloColaborador",
  "Rascunho": "status.rascunho", "Aguardando assinatura": "status.aguardandoAssinatura", "Assinado": "status.assinado", "Cancelado": "status.cancelado",
  "Enviada": "status.enviada", "Em negociação": "status.emNegociacao", "Aprovada": "status.aprovada", "Recusada": "status.recusada",
  "pendente": "status.pendente", "pago": "status.pago",
};
function statusLabel(value) {
  const key = STATUS_I18N_MAP[value];
  return key ? t(key) : value;
}

const STAGE_I18N_MAP = {
  "Lead": "stage.lead", "Contato Feito": "stage.contato", "Proposta": "stage.proposta",
  "Negociação": "stage.negociacao", "Ganho": "status.ganho", "Perdido": "status.perdido",
};
function stageLabel(label) {
  const key = STAGE_I18N_MAP[label];
  return key ? t(key) : label;
}

function uid() {
  return crypto.randomUUID();
}

/* ============================================================
   PIPELINE (kanban) — negócios
   ============================================================ */
let STAGES = [];

function stageById(id) { return STAGES.find(s => s.id === id); }
function isWonStage(id) { const s = stageById(id); return !!(s && s.isWon); }
function isLostStage(id) { const s = stageById(id); return !!(s && s.isLost); }
function isClosedStage(id) { return isWonStage(id) || isLostStage(id); }

/* cor do estágio: azul (início do funil) → vermelho (prestes a fechar),
   Ganho sempre verde, Perdido sempre amarelo — usada no Pipeline e
   sincronizada na tela de Leads */
const STAGE_COLOR_START = { r: 49, g: 103, b: 161 };  // azul Peregrinos
const STAGE_COLOR_END = { r: 239, g: 68, b: 68 };     // vermelho
const STAGE_COLOR_WON = "#16a34a";
const STAGE_COLOR_LOST = "#eab308";

function stageColor(stageId) {
  const stage = stageById(stageId);
  if (!stage) return "#8891a5";
  if (stage.isWon) return STAGE_COLOR_WON;
  if (stage.isLost) return STAGE_COLOR_LOST;
  const openStages = STAGES.filter(s => !s.isWon && !s.isLost);
  const idx = openStages.findIndex(s => s.id === stageId);
  if (idx === -1) return "#8891a5";
  const t = openStages.length <= 1 ? 0 : idx / (openStages.length - 1);
  const r = Math.round(STAGE_COLOR_START.r + (STAGE_COLOR_END.r - STAGE_COLOR_START.r) * t);
  const g = Math.round(STAGE_COLOR_START.g + (STAGE_COLOR_END.g - STAGE_COLOR_START.g) * t);
  const b = Math.round(STAGE_COLOR_START.b + (STAGE_COLOR_END.b - STAGE_COLOR_START.b) * t);
  return `rgb(${r}, ${g}, ${b})`;
}

async function loadPipelineStages() {
  const { data, error } = await supabase.from("pipeline_stages").select("*").order("position");
  if (error || !data || !data.length) {
    return [
      { id: "lead", label: "Lead", position: 1, isWon: false, isLost: false },
      { id: "contato", label: "Contato Feito", position: 2, isWon: false, isLost: false },
      { id: "proposta", label: "Proposta", position: 3, isWon: false, isLost: false },
      { id: "negociacao", label: "Negociação", position: 4, isWon: false, isLost: false },
      { id: "ganho", label: "Ganho", position: 5, isWon: true, isLost: false },
      { id: "perdido", label: "Perdido", position: 6, isWon: false, isLost: true },
    ];
  }
  return data.map(r => ({ id: r.id, label: r.label, position: r.position, isWon: r.is_won, isLost: r.is_lost }));
}
async function addPipelineStageRemote(stage) {
  const { error } = await supabase.from("pipeline_stages")
    .insert({ id: stage.id, label: stage.label, position: stage.position, is_won: stage.isWon, is_lost: stage.isLost });
  if (error) console.error("Erro ao criar coluna do pipeline:", error);
}
async function renamePipelineStageRemote(id, label) {
  const { error } = await supabase.from("pipeline_stages").update({ label }).eq("id", id);
  if (error) console.error("Erro ao renomear coluna do pipeline:", error);
}
/* grava a nova ordem das colunas (só as que mudaram de posição) */
async function savePipelineStageOrderRemote(changed) {
  const results = await Promise.all(changed.map(st => supabase.from("pipeline_stages").update({ position: st.position }).eq("id", st.id)));
  const failed = results.find(r => r.error);
  if (failed) { console.error("Erro ao reordenar colunas do pipeline:", failed.error); return false; }
  return true;
}
async function deletePipelineStageRemote(id) {
  const { error } = await supabase.from("pipeline_stages").delete().eq("id", id);
  if (error) console.error("Erro ao excluir coluna do pipeline:", error);
}

function dealFromDb(r) {
  return {
    id: r.id, name: r.name, contact: r.contact || "", info: r.info || "",
    value: Number(r.value) || 0, stage: r.stage, notes: r.notes || "",
    leadId: r.lead_id || null, followUpAt: r.follow_up_at || null,
    consultorId: r.consultor_id || null,
    firstInteractionAt: r.first_interaction_at ? new Date(r.first_interaction_at).getTime() : null,
    createdAt: r.created_at ? new Date(r.created_at).getTime() : Date.now(),
    closedAt: r.closed_at ? new Date(r.closed_at).getTime() : null,
  };
}
function dealToDb(d) {
  return {
    id: d.id, name: d.name, contact: d.contact, info: d.info, value: d.value, stage: d.stage, notes: d.notes,
    lead_id: d.leadId || null, follow_up_at: d.followUpAt || null,
    consultor_id: d.leadId ? null : (d.consultorId || null),
    first_interaction_at: d.firstInteractionAt ? new Date(d.firstInteractionAt).toISOString() : null,
    created_at: new Date(d.createdAt).toISOString(),
    closed_at: d.closedAt ? new Date(d.closedAt).toISOString() : null,
  };
}

/* cria automaticamente o card do negócio no Pipeline (1ª coluna) para um lead novo */
function createDealForLead(lead) {
  const firstStage = STAGES[0];
  if (!firstStage) return null;
  /* mesmo id do lead: o trigger do banco (migração 056) cria o mesmo card,
     então o upsert cai no registro existente em vez de duplicar */
  const deal = {
    id: lead.id,
    name: lead.name,
    contact: lead.phone || lead.email || "",
    info: lead.email || lead.phone || "",
    value: 0,
    stage: firstStage.id,
    notes: "",
    leadId: lead.id,
    followUpAt: null,
    createdAt: lead.createdAt || Date.now(),
    closedAt: null,
  };
  deals.push(deal);
  return deal;
}

/* clique no botão de WhatsApp de um lead avança o negócio dele para a próxima
   coluna do pipeline — nunca fecha automaticamente (Ganho/Perdido) */
/* registra a data/hora da primeira interação do negócio, a partir do
   primeiro clique no botão de WhatsApp (lista de Leads ou card do
   Pipeline) — não sobrescreve se já tiver sido registrada antes */
async function recordFirstInteraction(deal) {
  if (!deal || deal.firstInteractionAt) return;
  deal.firstInteractionAt = Date.now();
  await saveDeals([deal]);
}

/* tira o lead da lista de "Leads Parados" assim que alguém interage com ele
   (clique no WhatsApp) — independe de existir negócio vinculado no pipeline,
   porque leads convertidos de formulário público não ganham negócio sozinhos */
function unstickLeadIfNew(leadId) {
  if (!leadId) return;
  const lead = leads.find(l => l.id === leadId);
  if (!lead || lead.status !== "Novo") return;
  lead.status = "Em contato";
  lead.rotationActive = false;
  renderLeads();
  saveLeads([lead]);
  refreshStuckLeadsAfterReassign([leadId]);
}

/* regra: o botão de WhatsApp só tira o card de "Lead Novo" para "Contato Feito". Depois disso o movimento é sempre
   manual, até a venda, que acontece quando o contrato é assinado. */
function advanceDealToContato(deal) {
  const contato = STAGES.length && deal.stage === STAGES[0].id ? (STAGES.find(s => s.id === "contato") || STAGES[1]) : null;
  if (!contato || contato.isWon || contato.isLost) { recordFirstInteraction(deal); return; }
  /* a primeira interação vai junto com a etapa: dois salvamentos seguidos podiam chegar fora de ordem e devolver o card para "Lead Novo" */
  if (!deal.firstInteractionAt) deal.firstInteractionAt = Date.now();
  moveDeal(deal.id, contato.id);
}
function advanceLeadPipelineStage(leadId) {
  unstickLeadIfNew(leadId);
  const deal = deals.find(d => d.leadId === leadId);
  if (deal) advanceDealToContato(deal);
}

/* O Supabase devolve no máximo 1.000 linhas por busca. Esta função busca em páginas e junta tudo
   (ordem desempatada por id para nenhuma linha se repetir ou sumir entre as páginas). */
async function fetchAllRows(table, orderCol) {
  const size = 1000;
  let from = 0;
  const all = [];
  for (;;) {
    const { data, error } = await supabase.from(table).select("*")
      .order(orderCol, { ascending: false }).order("id", { ascending: true }).range(from, from + size - 1);
    if (error) return { data: null, error };
    all.push(...(data || []));
    if (!data || data.length < size) break;
    from += size;
  }
  return { data: all, error: null };
}
async function loadDeals() {
  const { data, error } = await fetchAllRows("deals", "created_at");
  if (error) { console.error("Erro ao carregar pipeline:", error); return []; }
  return (await viewAsScopeRows("deals", data)).map(dealFromDb);
}
async function saveDeals(list) {
  const target = list || deals;
  if (!target.length) return;
  const CHUNK_SIZE = 50;
  let hadError = false;
  for (let i = 0; i < target.length; i += CHUNK_SIZE) {
    const chunk = target.slice(i, i + CHUNK_SIZE).map(dealToDb);
    const { error } = await supabase.from("deals").upsert(chunk);
    if (error) { console.error("Erro ao salvar pipeline:", error); hadError = true; }
  }
  if (hadError) alert(t("pipeline.saveError"));
}
async function deleteDealRemote(id) {
  const { error } = await supabase.from("deals").delete().eq("id", id);
  if (error) console.error("Erro ao excluir negócio:", error);
}

let deals = [];

const boardEl = document.getElementById("board");
const modalBackdrop = document.getElementById("modal-backdrop");
const dealForm = document.getElementById("deal-form");
const fieldStage = document.getElementById("field-stage");
const btnDelete = document.getElementById("btn-delete");

function renderStageOptions() {
  fieldStage.innerHTML = STAGES.map(s => `<option value="${s.id}">${escapeHtml(stageLabel(s.label))}</option>`).join("");
}

/* ---- filtro: performance por consultor ---- */
function dealConsultorId(deal) {
  if (deal.leadId) {
    const lead = leads.find(l => l.id === deal.leadId);
    return lead ? lead.consultorId : null;
  }
  return deal.consultorId || null;
}

/* usuário inativo não aparece em filtros nem listas (quem não está na lista de usuários conta como ativo) */
function userIsActive(id) {
  const u = users.find(x => x.id === id);
  return !u || u.active !== false;
}

function renderPipelineFilterOptions() {
  const sel = document.getElementById("pipeline-filter-consultor");
  const current = sel.value;
  if (isOwnLeadsOnly()) {
    sel.style.display = "none";
    return;
  }
  sel.style.display = "";
  const consultants = users.filter(u => isSellRole(u.role) && u.active !== false).slice().sort((a, b) => a.name.localeCompare(b.name));
  sel.innerHTML = `<option value="">${t("pipeline.allConsultants")}</option>` + consultants.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join("");
  sel.value = current;
}

let pipelineSearchQuery = "";

/* KPIs do topo do Pipeline (só contagens, sem valores): cada um filtra o quadro */
let pipelineQuick = null;   /* null | "month" | "nocontact" | "followup" | "meeting" | "responded" */

/* follow-ups agendados na ficha (em aberto), para o KPI de follow-up atrasado do Pipeline */
let openFollowups = [];
async function loadOpenFollowups() {
  const { data, error } = await supabase.from("lead_followups").select("lead_id, due_at").eq("done", false);
  if (error) { console.error("Erro ao carregar follow-ups em aberto:", error); return []; }
  return viewAsScopeRows("followups", data);
}
async function refreshOpenFollowups() {
  openFollowups = await loadOpenFollowups();
  if (document.getElementById("view-pipeline").classList.contains("active")) renderBoard();
}

function dealLead(d) { return d.leadId ? leads.find(l => l.id === d.leadId) : null; }
function localIsoDate(d) { const p = n => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; }
function dealIsFollowupLate(d) {
  if (isClosedStage(d.stage)) return false;
  const today = localIsoDate(new Date());
  if (d.followUpAt && d.followUpAt <= today) return true;
  return !!d.leadId && openFollowups.some(f => f.lead_id === d.leadId && localIsoDate(new Date(f.due_at)) <= today);
}
function dealIsNoContact(d) {
  const lead = dealLead(d);
  return !isClosedStage(d.stage) && !!lead && lead.active !== false && lead.status === "Novo";
}
/* lead criado neste mês, do dia 1º até hoje */
function dealCreatedThisMonth(d) {
  const lead = dealLead(d);
  if (lead && lead.active === false) return false;
  const created = new Date(lead ? lead.createdAt : d.createdAt), now = new Date();
  return created.getFullYear() === now.getFullYear() && created.getMonth() === now.getMonth() && created <= now;
}
const LEAD_RESPONDED_STATUSES = ["Em contato", "Qualificado", "Venda realizada"];
function dealLeadResponded(d) {
  const lead = dealLead(d);
  return !!lead && LEAD_RESPONDED_STATUSES.includes(lead.status);
}
/* chegou a "Reunião feita" (etapa de reunião) ou além, até a Venda */
function dealHadMeeting(d) {
  let mi = STAGES.findIndex(s => /reuni/i.test(s.label));
  if (mi < 0) mi = STAGES.findIndex(s => s.id === "negociacao");
  const wi = STAGES.findIndex(s => s.isWon);
  const idx = STAGES.findIndex(s => s.id === d.stage);
  return mi >= 0 && wi >= 0 && idx >= mi && idx <= wi;
}
const PIPELINE_QUICK_TESTS = {
  month: dealCreatedThisMonth,
  nocontact: dealIsNoContact,
  followup: dealIsFollowupLate,
  meeting: dealHadMeeting,
  responded: d => dealCreatedThisMonth(d) && dealLeadResponded(d),
};

function getFilteredDeals() {
  const list = getScopedDeals();
  return pipelineQuick ? list.filter(PIPELINE_QUICK_TESTS[pipelineQuick]) : list;
}

/* negócios do consultor/busca escolhidos, antes do filtro rápido dos KPIs */
function getScopedDeals() {
  let list = deals;
  if (isOwnLeadsOnly()) {
    list = list.filter(d => dealConsultorId(d) === session.id);
  } else {
    const consultorId = document.getElementById("pipeline-filter-consultor").value;
    if (consultorId) list = list.filter(d => dealConsultorId(d) === consultorId);
  }
  if (pipelineSearchQuery) list = list.filter(d => dealMatchesPipelineSearch(d, pipelineSearchQuery));
  return list;
}

document.getElementById("pipeline-filter-consultor").addEventListener("change", () => { renderBoard(); });
document.querySelectorAll("#view-pipeline [data-pipe-kpi]").forEach(card => {
  card.addEventListener("click", () => {
    pipelineQuick = pipelineQuick === card.dataset.pipeKpi ? null : card.dataset.pipeKpi;
    renderBoard();
  });
});
document.getElementById("pipeline-filter-clear").addEventListener("click", () => {
  pipelineQuick = null;
  document.getElementById("pipeline-filter-consultor").value = "";
  pipelineSearchQuery = "";
  document.getElementById("pipeline-search-input").value = "";
  renderBoard();
});

/* ---- busca no Pipeline por nome, telefone ou e-mail (do próprio negócio
   ou do lead vinculado): o board filtra enquanto digita. Texto ignora
   maiúsculas/acentos; telefone compara só os dígitos (com ou sem
   DDD/DDI/formatação) ---- */
function dealMatchesPipelineSearch(d, rawQuery) {
  const q = normalizeImportStr(rawQuery);
  if (!q) return true;
  const lead = d.leadId ? leads.find(l => l.id === d.leadId) : null;
  const text = normalizeImportStr([d.name, d.contact, d.info, lead && lead.name, lead && lead.email, lead && lead.phone].filter(Boolean).join(" "));
  if (text.includes(q)) return true;
  const qDigits = rawQuery.replace(/\D/g, "");
  if (qDigits.length < 3) return false;
  const pool = [
    d.contact, d.info, lead && lead.phone,
    lead && lead.phoneDdd && lead.phoneNumber ? `${lead.phoneDdd}${lead.phoneNumber}` : "",
    lead && leadWhatsAppDigits(lead),
  ].map(x => String(x || "").replace(/\D/g, "")).filter(Boolean);
  return pool.some(x => x.includes(qDigits));
}

const pipelineSearchInput = document.getElementById("pipeline-search-input");
let pipelineSearchTimer = null;
pipelineSearchInput.addEventListener("input", () => {
  clearTimeout(pipelineSearchTimer);
  pipelineSearchTimer = setTimeout(() => {
    pipelineSearchQuery = pipelineSearchInput.value.trim();
    renderBoard();
  }, 180);
});

/* ---- rolagem do quadro ----
   renderBoard() apaga e recria todas as colunas e cards — também a cada 30 s na atualização automática e a cada
   ação (mover card, follow-up, nota...) — e a lista nova de cada coluna nasce com a rolagem em 0: ela voltava ao
   topo sozinha e a pessoa perdia o lead que estava procurando. Antes de recriar, guarda a posição de cada coluna;
   depois devolve. Guarda o primeiro card visível (id + distância até o topo da lista), e não só os pixels: lead
   novo entra no topo da lista (mais recente primeiro) e, contando só pixels, a lista "escorregaria".
   Se filtro, busca ou consultor mudaram desde o último desenho, é outra lista: recomeça do topo.

   Tela escondida: ao ir para outra tela do CRM (WhatsApp, Leads...) o Pipeline fica com display:none, o navegador não deixa
   ler a rolagem das listas (devolve 0) e o quadro continua sendo redesenhado a cada 30 s, com listas novas em 0. Por isso a
   posição é guardada ao sair da tela (boardScrollPark) e devolvida ao voltar (boardScrollUnpark). */
let boardViewSig = null;
let boardScrollParked = null;
function boardIsShown() { return boardEl.getClientRects().length > 0; }
function boardViewSignature() {
  const sel = document.getElementById("pipeline-filter-consultor");
  return JSON.stringify([pipelineQuick || "", sel ? sel.value : "", pipelineSearchQuery]);
}
function boardScrollSnapshot() {
  const snap = { left: boardEl.scrollLeft, lists: {} };
  boardEl.querySelectorAll(".column-cards").forEach(list => {
    if (!list.scrollTop) return;
    const listTop = list.getBoundingClientRect().top;
    const first = Array.from(list.children).find(c => c.dataset.id && c.getBoundingClientRect().bottom > listTop);
    snap.lists[list.dataset.stage] = {
      top: list.scrollTop,
      id: first ? first.dataset.id : null,
      offset: first ? first.getBoundingClientRect().top - listTop : 0,
    };
  });
  return snap;
}
function boardScrollRestore(snap) {
  boardEl.scrollLeft = snap.left;
  boardEl.querySelectorAll(".column-cards").forEach(list => {
    const s = snap.lists[list.dataset.stage];
    if (!s) return;
    const card = s.id ? Array.from(list.children).find(c => c.dataset.id === s.id) : null;
    /* o card de referência ainda está na lista: devolve ele ao mesmo lugar; saiu (movido/excluído): volta aos mesmos pixels */
    list.scrollTop = card
      ? card.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop - s.offset
      : s.top;
  });
}
function boardScrollPark() {
  if (boardIsShown()) boardScrollParked = { sig: boardViewSignature(), snap: boardScrollSnapshot() };
}
function boardScrollUnpark() {
  const parked = boardScrollParked;
  boardScrollParked = null;
  if (parked && parked.sig === boardViewSignature()) boardScrollRestore(parked.snap);
}

/* Recarregar a página (F5, ou o navegador descartando a aba que ficou muito tempo em segundo plano) também zera tudo.
   Por isso a posição é guardada na própria aba (sessionStorage) quando a página vai para segundo plano ou é recarregada,
   e devolvida no início seguinte — só se foi há poucas horas, pelo mesmo usuário e com o filtro no padrão. */
const BOARD_SCROLL_KEY = "crm-vendas-pipeline-scroll";
const BOARD_SCROLL_KEEP_MS = 3 * 60 * 60 * 1000;
function boardScrollPersist() {
  if (!session) return;   /* ainda iniciando: não mexe no que já estava guardado */
  try {
    const cur = boardIsShown() ? { sig: boardViewSignature(), snap: boardScrollSnapshot() } : boardScrollParked;
    if (cur && (cur.snap.left || Object.keys(cur.snap.lists).length)) {
      sessionStorage.setItem(BOARD_SCROLL_KEY, JSON.stringify({ at: Date.now(), user: session.id, sig: cur.sig, snap: cur.snap }));
    } else {
      sessionStorage.removeItem(BOARD_SCROLL_KEY);
    }
  } catch (e) { /* sem sessionStorage: segue sem guardar */ }
}
function boardScrollRecover() {
  let saved = null;
  try {
    saved = JSON.parse(sessionStorage.getItem(BOARD_SCROLL_KEY) || "null");
    sessionStorage.removeItem(BOARD_SCROLL_KEY);
  } catch (e) { return; }
  if (!saved || !saved.snap || !session || saved.user !== session.id || Date.now() - saved.at > BOARD_SCROLL_KEEP_MS) return;
  if (saved.sig !== boardViewSignature()) return;   /* o filtro era outro: não é a mesma lista */
  if (boardIsShown()) boardScrollRestore(saved.snap);
  else boardScrollParked = { sig: saved.sig, snap: saved.snap };   /* abriu em outra tela: devolve quando voltar ao Pipeline */
}
document.addEventListener("visibilitychange", () => { if (document.hidden) boardScrollPersist(); });
window.addEventListener("pagehide", boardScrollPersist);

function renderBoard() {
  const view = boardViewSignature();
  /* com a tela escondida não dá para ler a rolagem (viria 0): a posição certa já está guardada em boardScrollParked */
  const scroll = boardIsShown() && view === boardViewSig ? boardScrollSnapshot() : null;
  boardViewSig = view;
  boardEl.innerHTML = "";
  const filteredDeals = getFilteredDeals();
  const statusEl = document.getElementById("pipeline-search-status");
  statusEl.style.display = pipelineSearchQuery ? "" : "none";
  statusEl.textContent = pipelineSearchQuery ? `${filteredDeals.length} ${t("pipeline.searchFound")}` : "";
  const leadById = new Map(leads.map(l => [l.id, l]));
  STAGES.forEach(stage => {
    const stageDeals = groupAdjacent(filteredDeals.filter(d => d.stage === stage.id), d => (leadById.get(d.leadId) || {}).grupoId);

    const column = document.createElement("div");
    column.className = "column";
    column.dataset.stage = stage.id;
    column.style.setProperty("--stage-color", stageColor(stage.id));
    column.innerHTML = `
      <div class="column-header">
        <span>${escapeHtml(stageLabel(stage.label))}</span>
        <span class="column-count">${stageDeals.length}</span>
      </div>
      <div class="column-cards" data-stage="${stage.id}"></div>
    `;

    const cardsEl = column.querySelector(".column-cards");
    if (stageDeals.length === 0) {
      cardsEl.innerHTML = `<div class="empty-hint">${t("pipeline.dragDealHere")}</div>`;
    } else {
      stageDeals.forEach(deal => cardsEl.appendChild(renderCard(deal)));
    }

    cardsEl.addEventListener("dragover", e => { e.preventDefault(); cardsEl.classList.add("drag-over"); });
    cardsEl.addEventListener("dragleave", () => cardsEl.classList.remove("drag-over"));
    cardsEl.addEventListener("drop", e => {
      e.preventDefault();
      cardsEl.classList.remove("drag-over");
      moveDeal(e.dataTransfer.getData("text/plain"), stage.id);
    });

    boardEl.appendChild(column);
  });

  renderPipelineDashboard();
  if (scroll) boardScrollRestore(scroll);
}

const CARD_CALENDAR_ICON_SVG = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>`;
const CARD_NOTES_ICON_SVG = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`;

function renderCard(deal) {
  const card = document.createElement("div");
  card.className = "card";
  card.draggable = true;
  card.dataset.id = deal.id;
  card.style.setProperty("--stage-color", stageColor(deal.stage));
  const consultorId = dealConsultorId(deal);
  const consultant = consultorId ? users.find(u => u.id === consultorId) : null;
  const lead = deal.leadId ? leads.find(l => l.id === deal.leadId) : null;
  const waDigits = lead ? leadWhatsAppDigits(lead) : null;
  const phoneText = lead ? (lead.phone || "") : (deal.contact || "");
  const emailText = lead ? (lead.email || "") : ((deal.info || "").includes("@") ? deal.info : "");
  if (lead && lead.grupoId) { card.classList.add("grp-card"); card.setAttribute("style", grupoStyle(lead.grupoId)); card.style.setProperty("--stage-color", stageColor(deal.stage)); }

  const todayIso = new Date().toISOString().slice(0, 10);
  const followUpOverdue = !!(deal.followUpAt && deal.followUpAt <= todayIso);
  const followUpClass = deal.followUpAt ? (followUpOverdue ? "urgent" : "set") : "";
  const followUpTitle = deal.followUpAt ? `Follow-up: ${formatDate(deal.followUpAt)}` : "Marcar follow-up";

  card.innerHTML = `
    <div class="card-name${deal.leadId ? " cell-name-link" : ""}" ${deal.leadId ? 'data-act="ficha"' : ""}>${escapeHtml(deal.name)}</div>
    ${lead && lead.grupoId ? `<div class="card-grp">${leadGroupChip(lead)}</div>` : ""}
    <div class="card-meta">${new Date(deal.createdAt).toLocaleDateString("pt-BR")}</div>
    ${lead ? `<div class="card-lastcontact" data-lc-lead="${lead.id}">${lastContactHtml(lead, deal)}</div>` : ""}
    ${phoneText ? `
      <div class="card-contact-row">
        <span>${escapeHtml(phoneText)}</span>
      </div>` : ""}
    ${emailText ? `<div class="card-email">${escapeHtml(emailText)}</div>` : ""}
    ${lead && (lead.source || lead.temperature) ? `
      <div class="card-tags">
        ${lead.source ? originBadges(lead) : ""}
        ${lead.temperature ? `<span class="badge ${TEMPERATURE_BADGE[lead.temperature] || "badge-neutral"}">${escapeHtml(statusLabel(lead.temperature))}</span>` : ""}
      </div>` : ""}
    ${consultant ? `<div class="card-consultor">${escapeHtml(consultant.name)}</div>` : `<div class="card-consultor card-consultor-none">${noConsultorMark()} ${escapeHtml(t("appt.noConsultor"))}</div>`}
    <div class="card-footer">
      <span></span>
      <div class="card-actions">
        ${phoneText ? (waDigits
          ? `<a class="wpp-btn" ${lead ? `data-wa-lead="${lead.id}"` : ""} href="${buildWhatsAppLink(waDigits, lead)}" target="_blank" rel="noopener" title="${t("common.openWhatsapp")}">${WPP_ICON_SVG}</a>`
          : `<span class="wpp-btn disabled" title="${t("lead.noWhatsappConfigured")}">${WPP_ICON_SVG}</span>`) : ""}
        <button type="button" class="card-action-btn ${followUpClass}" data-act="followup" title="${followUpTitle}">
          ${CARD_CALENDAR_ICON_SVG}${deal.followUpAt ? `<span>${formatDate(deal.followUpAt)}</span>` : ""}
        </button>
        <button type="button" class="card-action-btn ${deal.notes ? "set" : ""}" data-act="notes" title="${t("common.notes")}">${CARD_NOTES_ICON_SVG}</button>
      </div>
    </div>
  `;
  card.addEventListener("dragstart", e => {
    e.dataTransfer.setData("text/plain", deal.id);
    requestAnimationFrame(() => card.classList.add("dragging"));
  });
  card.addEventListener("dragend", () => card.classList.remove("dragging"));
  card.addEventListener("click", () => openDealModal(deal.id));

  const wppLink = card.querySelector("a.wpp-btn");
  if (wppLink) wppLink.addEventListener("click", e => {
    e.stopPropagation();
    unstickLeadIfNew(deal.leadId);
    advanceDealToContato(deal);
  });
  const nameLink = card.querySelector('[data-act="ficha"]');
  if (nameLink) nameLink.addEventListener("click", e => { e.stopPropagation(); openFicha(deal.leadId); });
  card.querySelector('[data-act="followup"]').addEventListener("click", e => {
    e.stopPropagation();
    openFollowUpModal(deal.id);
  });
  card.querySelector('[data-act="notes"]').addEventListener("click", e => {
    e.stopPropagation();
    openNotesModal(deal.id);
  });
  return card;
}

/* ---- follow-up rápido do negócio (data), pelo card do Pipeline ---- */
const followUpModalBackdrop = document.getElementById("followup-modal-backdrop");
const followUpForm = document.getElementById("followup-form");
let followUpDealId = null;

function openFollowUpModal(dealId) {
  const deal = deals.find(d => d.id === dealId);
  if (!deal) return;
  followUpDealId = dealId;
  document.getElementById("followup-field-date").value = deal.followUpAt || "";
  document.getElementById("followup-btn-delete").style.display = deal.followUpAt ? "" : "none";
  followUpModalBackdrop.classList.add("open");
}
function closeFollowUpModal() { followUpModalBackdrop.classList.remove("open"); }

document.getElementById("followup-modal-close").addEventListener("click", closeFollowUpModal);
document.getElementById("followup-btn-cancel").addEventListener("click", closeFollowUpModal);
followUpModalBackdrop.addEventListener("click", e => { if (e.target === followUpModalBackdrop) closeFollowUpModal(); });

document.getElementById("followup-btn-delete").addEventListener("click", async () => {
  const deal = deals.find(d => d.id === followUpDealId);
  if (!deal) return;
  if (!confirm("Excluir o follow-up marcado para este negócio?")) return;
  deal.followUpAt = null;
  renderBoard();
  closeFollowUpModal();
  await saveDeals([deal]);
});

followUpForm.addEventListener("submit", async e => {
  e.preventDefault();
  const deal = deals.find(d => d.id === followUpDealId);
  if (!deal) return;
  deal.followUpAt = document.getElementById("followup-field-date").value || null;
  renderBoard();
  closeFollowUpModal();
  await saveDeals([deal]);
});

/* ---- notas rápidas do negócio, pelo card do Pipeline ---- */
const notesModalBackdrop = document.getElementById("notes-modal-backdrop");
const notesForm = document.getElementById("notes-form");
let notesDealId = null;

function openNotesModal(dealId) {
  const deal = deals.find(d => d.id === dealId);
  if (!deal) return;
  notesDealId = dealId;
  document.getElementById("notes-field-text").value = deal.notes || "";
  notesModalBackdrop.classList.add("open");
  document.getElementById("notes-field-text").focus();
}
function closeNotesModal() { notesModalBackdrop.classList.remove("open"); }

document.getElementById("notes-modal-close").addEventListener("click", closeNotesModal);
document.getElementById("notes-btn-cancel").addEventListener("click", closeNotesModal);
notesModalBackdrop.addEventListener("click", e => { if (e.target === notesModalBackdrop) closeNotesModal(); });

notesForm.addEventListener("submit", async e => {
  e.preventDefault();
  const deal = deals.find(d => d.id === notesDealId);
  if (!deal) return;
  deal.notes = document.getElementById("notes-field-text").value.trim();
  renderBoard();
  closeNotesModal();
  await saveDeals([deal]);
});

/* venda só é liberada se o lead tiver uma cotação com contrato já
   assinado (única assinatura eletrônica real do sistema) — leads sem
   leadId (negócio avulso) não são travados. A cotação assinada também
   define o valor do negócio (puxado pro Financeiro) */
function findSignedQuoteForLead(leadId) {
  if (!leadId) return null;
  const leadQuotes = quotes.filter(q => q.leadId === leadId);
  for (const q of leadQuotes) {
    if (contracts.some(c => c.quoteId === q.id && c.status === "Assinado")) return q;
  }
  return null;
}
function hasSignedContractForLead(leadId) {
  return !!findSignedQuoteForLead(leadId);
}

function moveDeal(id, newStage) {
  const deal = deals.find(d => d.id === id);
  if (!deal || deal.stage === newStage) return;
  let signedQuote = null;
  if (isWonStage(newStage) && deal.leadId) {
    signedQuote = findSignedQuoteForLead(deal.leadId);
    if (!signedQuote) { alert(t("pipeline.needSignedContract")); return; }
  }
  if (signedQuote) deal.value = signedQuote.value;
  deal.stage = newStage;
  deal.closedAt = isClosedStage(newStage) ? Date.now() : null;
  if (deal.leadId && STAGES.length && newStage !== STAGES[0].id) {
    const lead = leads.find(l => l.id === deal.leadId);
    if (lead && lead.status === "Novo") {
      lead.status = "Em contato";
      saveLeads([lead]);
    }
  }
  const saving = saveDeals([deal]);
  renderBoard();
  renderLeads();
  if (isWonStage(newStage)) handleDealWon(deal, saving);
}

function renderPipelineDashboard() {
  const scoped = getScopedDeals();
  const month = scoped.filter(PIPELINE_QUICK_TESTS.month);
  const responded = scoped.filter(PIPELINE_QUICK_TESTS.responded);
  document.getElementById("stat-month").textContent = month.length;
  document.getElementById("stat-nocontact").textContent = scoped.filter(PIPELINE_QUICK_TESTS.nocontact).length;
  document.getElementById("stat-followup").textContent = scoped.filter(PIPELINE_QUICK_TESTS.followup).length;
  document.getElementById("stat-meeting").textContent = scoped.filter(PIPELINE_QUICK_TESTS.meeting).length;
  document.getElementById("stat-rate").textContent = month.length ? `${Math.round(responded.length / month.length * 100)}%` : "0%";
  document.getElementById("stat-rate-sub").textContent = `${responded.length} ${t("pipeline.kpiOf")} ${month.length} ${t("pipeline.kpiNewLeadsMonth")}`;
  document.querySelectorAll("#view-pipeline [data-pipe-kpi]").forEach(c => c.classList.toggle("is-active", c.dataset.pipeKpi === pipelineQuick));
}

function openDealModal(id) {
  dealForm.reset();
  renderStageOptions();
  if (id) {
    const deal = deals.find(d => d.id === id);
    const lead = deal.leadId ? leads.find(l => l.id === deal.leadId) : null;
    const consultorId = dealConsultorId(deal);
    const consultant = consultorId ? users.find(u => u.id === consultorId) : null;
    document.getElementById("modal-title").textContent = t("deal.editTitle");
    document.getElementById("deal-id").value = deal.id;
    document.getElementById("field-name").value = deal.name;
    document.getElementById("field-source").value = originText(lead) || "—";
    document.getElementById("field-consultor-display").value = (consultant && consultant.name) || "—";
    document.getElementById("field-contact").value = deal.contact || "";
    document.getElementById("field-info").value = deal.info || "";
    document.getElementById("field-first-interaction").value = deal.firstInteractionAt
      ? new Date(deal.firstInteractionAt).toLocaleString("pt-BR")
      : t("deal.noInteractionYet");
    document.getElementById("field-stage").value = deal.stage;
    document.getElementById("field-notes").value = deal.notes || "";
    btnDelete.style.display = "inline-block";

    const signedQuote = findSignedQuoteForLead(deal.leadId);
    const signedContract = signedQuote ? contracts.find(c => c.quoteId === signedQuote.id && c.status === "Assinado") : null;
    const docsRow = document.getElementById("deal-signed-docs-row");
    docsRow.style.display = signedQuote ? "flex" : "none";
    if (signedQuote) {
      document.getElementById("deal-btn-view-quote").onclick = () => {
        closeDealModal();
        switchView("cotacao");
        openQuoteBuilder(signedQuote.id);
      };
      document.getElementById("deal-btn-view-contract").onclick = () => {
        closeDealModal();
        switchView("contratos");
        openContractModal(signedContract.id);
      };
    }
  } else {
    document.getElementById("modal-title").textContent = t("deal.newTitle");
    document.getElementById("deal-id").value = "";
    document.getElementById("field-source").value = "—";
    document.getElementById("field-consultor-display").value = "—";
    document.getElementById("field-first-interaction").value = t("deal.noInteractionYet");
    document.getElementById("field-stage").value = STAGES[0] ? STAGES[0].id : "";
    btnDelete.style.display = "none";
    document.getElementById("deal-signed-docs-row").style.display = "none";
  }
  modalBackdrop.classList.add("open");
  document.getElementById("field-name").focus();
}

function closeDealModal() { modalBackdrop.classList.remove("open"); }

document.getElementById("btn-new").addEventListener("click", () => openDealModal(null));
document.getElementById("modal-close").addEventListener("click", closeDealModal);
document.getElementById("btn-cancel").addEventListener("click", closeDealModal);
modalBackdrop.addEventListener("click", e => { if (e.target === modalBackdrop) closeDealModal(); });

dealForm.addEventListener("submit", async e => {
  e.preventDefault();
  const id = document.getElementById("deal-id").value;
  const stage = document.getElementById("field-stage").value;
  const data = {
    name: document.getElementById("field-name").value.trim(),
    contact: document.getElementById("field-contact").value.trim(),
    info: document.getElementById("field-info").value.trim(),
    notes: document.getElementById("field-notes").value.trim(),
  };

  let deal;
  if (id) {
    deal = deals.find(d => d.id === id);
    Object.assign(deal, data);
  } else {
    deal = {
      id: uid(), ...data, value: 0, stage, createdAt: Date.now(), closedAt: isClosedStage(stage) ? Date.now() : null,
      consultorId: isOwnLeadsOnly() ? session.id : null,
    };
    deals.push(deal);
  }

  renderBoard();
  renderLeads();
  closeDealModal();
  const saving = saveDeals([deal]);
  await saving;
  if (isWonStage(deal.stage)) handleDealWon(deal, saving);
});

btnDelete.addEventListener("click", async () => {
  const id = document.getElementById("deal-id").value;
  if (!id) return;
  if (!confirm(t("deal.confirmDelete"))) return;
  deals = deals.filter(d => d.id !== id);
  renderBoard();
  closeDealModal();
  await deleteDealRemote(id);
});

/* ============================================================
   GERENCIAR COLUNAS DO PIPELINE (somente ADM)
   ============================================================ */
const stagesModalBackdrop = document.getElementById("stages-modal-backdrop");
const stagesListEl = document.getElementById("stages-list");
const stagesNewInput = document.getElementById("stages-new-input");

function stageUsageCount(id) {
  return deals.filter(d => d.stage === id).length;
}

function renderStagesList() {
  stagesListEl.innerHTML = STAGES.map((s, i) => `
    <div class="source-row stage-row" data-stage-row="${s.id}">
      <span class="stage-handle" data-stage-handle title="${t("pipeline.dragColumn")}" aria-label="${t("pipeline.dragColumn")}">⠿</span>
      <input type="text" value="${escapeHtml(s.label)}" data-id="${s.id}">
      <span class="stage-move">
        <button type="button" class="btn btn-icon" data-act="up" data-id="${s.id}" title="${t("pipeline.moveLeft")}" ${i === 0 ? "disabled" : ""}>▲</button>
        <button type="button" class="btn btn-icon" data-act="down" data-id="${s.id}" title="${t("pipeline.moveRight")}" ${i === STAGES.length - 1 ? "disabled" : ""}>▼</button>
      </span>
      <span class="source-usage">${stageUsageCount(s.id)} ${t("pipeline.dealsCount")}</span>
      <button type="button" class="btn btn-icon" data-act="del" data-id="${s.id}" title="${t("pipeline.deleteColumn")}" ${(s.isWon || s.isLost) ? "disabled" : ""}>&times;</button>
    </div>`).join("");
}

function openStagesModal() {
  renderStagesList();
  stagesNewInput.value = "";
  stagesModalBackdrop.classList.add("open");
}
function closeStagesModal() { stagesModalBackdrop.classList.remove("open"); }

document.getElementById("btn-manage-stages").addEventListener("click", openStagesModal);
document.getElementById("stages-modal-close").addEventListener("click", closeStagesModal);
document.getElementById("stages-btn-done").addEventListener("click", closeStagesModal);
stagesModalBackdrop.addEventListener("click", e => { if (e.target === stagesModalBackdrop) closeStagesModal(); });

stagesListEl.addEventListener("change", async e => {
  const input = e.target.closest('input[type="text"]');
  if (!input) return;
  const stage = STAGES.find(s => s.id === input.dataset.id);
  const newLabel = input.value.trim();
  if (!newLabel) { input.value = stage.label; return; }
  if (newLabel === stage.label) return;
  stage.label = newLabel;
  renderStagesList();
  renderStageOptions();
  renderBoard();
  await renamePipelineStageRemote(stage.id, newLabel);
});

/* ---- reorganizar colunas: arrastar pela alça ⠿ ou usar ▲ ▼ ---- */
async function moveStageTo(id, newIndex) {
  const from = STAGES.findIndex(s => s.id === id);
  if (from < 0) return;
  const to = Math.max(0, Math.min(STAGES.length - 1, newIndex));
  if (to === from) return;
  const before = new Map(STAGES.map(s => [s.id, s.position]));
  const [moved] = STAGES.splice(from, 1);
  STAGES.splice(to, 0, moved);
  STAGES.forEach((s, i) => { s.position = i + 1; });
  renderStagesList();
  renderStageOptions();
  renderBoard();
  const changed = STAGES.filter(s => before.get(s.id) !== s.position);
  if (!(await savePipelineStageOrderRemote(changed))) {
    alert(t("pipeline.reorderError"));
    STAGES = await loadPipelineStages();
    renderStagesList(); renderStageOptions(); renderBoard();
  }
}
let stageDragId = null;
stagesListEl.addEventListener("mousedown", e => {
  const h = e.target.closest("[data-stage-handle]");
  if (h) h.closest(".stage-row").draggable = true;
});
stagesListEl.addEventListener("dragstart", e => {
  const row = e.target.closest(".stage-row");
  if (!row || !row.draggable) return;
  stageDragId = row.dataset.stageRow;
  e.dataTransfer.effectAllowed = "move";
  try { e.dataTransfer.setData("text/plain", stageDragId); } catch (err) { /* navegador sem suporte */ }
  requestAnimationFrame(() => row.classList.add("is-dragging"));
});
stagesListEl.addEventListener("dragend", () => {
  stageDragId = null;
  stagesListEl.querySelectorAll(".stage-row").forEach(r => { r.draggable = false; r.classList.remove("is-dragging", "drop-before", "drop-after"); });
});
stagesListEl.addEventListener("dragover", e => {
  const row = e.target.closest(".stage-row");
  if (!row || !stageDragId || row.dataset.stageRow === stageDragId) return;
  e.preventDefault();
  const after = e.clientY > row.getBoundingClientRect().top + row.offsetHeight / 2;
  stagesListEl.querySelectorAll(".stage-row").forEach(r => r.classList.remove("drop-before", "drop-after"));
  row.classList.add(after ? "drop-after" : "drop-before");
});
stagesListEl.addEventListener("drop", e => {
  const row = e.target.closest(".stage-row");
  if (!row || !stageDragId) return;
  e.preventDefault();
  const after = e.clientY > row.getBoundingClientRect().top + row.offsetHeight / 2;
  const dragged = stageDragId;
  let target = STAGES.findIndex(s => s.id === row.dataset.stageRow) + (after ? 1 : 0);
  if (STAGES.findIndex(s => s.id === dragged) < target) target -= 1;
  stageDragId = null;
  moveStageTo(dragged, target);
});

stagesListEl.addEventListener("click", async e => {
  const mv = e.target.closest('button[data-act="up"], button[data-act="down"]');
  if (mv && !mv.disabled) {
    const i = STAGES.findIndex(s => s.id === mv.dataset.id);
    await moveStageTo(mv.dataset.id, mv.dataset.act === "up" ? i - 1 : i + 1);
    return;
  }
  const btn = e.target.closest('button[data-act="del"]');
  if (!btn || btn.disabled) return;
  const stage = STAGES.find(s => s.id === btn.dataset.id);
  const count = stageUsageCount(stage.id);
  if (count > 0) {
    alert(`${t("pipeline.moveBeforeDelete1")} ${count} ${t("pipeline.moveBeforeDelete2")}`);
    return;
  }
  if (STAGES.length <= 1) {
    alert(t("pipeline.keepAtLeastOneColumn"));
    return;
  }
  if (!confirm(`${t("pipeline.confirmDeleteColumn")} "${stageLabel(stage.label)}"?`)) return;
  STAGES = STAGES.filter(s => s.id !== stage.id);
  renderStagesList();
  renderStageOptions();
  renderBoard();
  await deletePipelineStageRemote(stage.id);
});

async function addNewStage() {
  const label = stagesNewInput.value.trim();
  if (!label) return;
  const duplicate = STAGES.some(s => s.label.toLowerCase() === label.toLowerCase());
  if (duplicate) { alert(t("pipeline.duplicateColumnName")); return; }
  const maxPos = STAGES.reduce((m, s) => Math.max(m, s.position), 0);
  const stage = { id: uid(), label, position: maxPos + 1, isWon: false, isLost: false };
  STAGES.push(stage);
  stagesNewInput.value = "";
  renderStagesList();
  renderStageOptions();
  renderBoard();
  stagesNewInput.focus();
  await addPipelineStageRemote(stage);
}
document.getElementById("stages-add-btn").addEventListener("click", addNewStage);
stagesNewInput.addEventListener("keydown", e => {
  if (e.key === "Enter") { e.preventDefault(); addNewStage(); }
});

/* ============================================================
   LEADS
   ============================================================ */
const CATEGORIES = ["Intercâmbio de Idiomas", "High School", "Au Pair", "Work and Travel", "Graduação/Pós no Exterior", "Vistos e Documentação", "Outro"];
const TEMPERATURES = ["Quente", "Morno", "Frio"];
const STATUSES = ["Novo", "Em contato", "Qualificado", "Venda realizada", "Descartado"];

/* configuração de comissão de influencer por origem (chave = nome da
   origem) — carregada junto com SOURCES, mantida em memória à parte
   porque SOURCES precisa continuar sendo uma lista simples de strings
   (usada em dezenas de lugares como filtro/valor de lead) */
let sourceInfluencerConfig = {};

async function loadSources() {
  const { data, error } = await supabase.from("lead_sources")
    .select("name, is_influencer, commission_pct, commission_mode, commission_fixed_am, commission_fixed_pm, is_paid").order("ordem");
  if (error || !data || !data.length) return ["Indicação", "Site", "Redes Sociais", "Anúncio", "Evento", "Outro"];
  sourceInfluencerConfig = {};
  data.forEach(r => {
    sourceInfluencerConfig[r.name] = {
      isInfluencer: !!r.is_influencer, commissionPct: Number(r.commission_pct) || 0,
      mode: r.commission_mode || "percentage",
      fixedAm: Number(r.commission_fixed_am) || 0, fixedPm: Number(r.commission_fixed_pm) || 0,
      isPaid: !!r.is_paid,
    };
  });
  return data.map(r => r.name);
}
async function addSourceRemote(name) {
  const { error } = await supabase.from("lead_sources").insert({ name, ordem: SOURCES.length + 1 });
  if (error) console.error("Erro ao adicionar origem:", error);
}
async function renameSourceRemote(oldName, newName) {
  const { error } = await supabase.from("lead_sources").update({ name: newName }).eq("name", oldName);
  if (error) console.error("Erro ao renomear origem:", error);
}
async function deleteSourceRemote(name) {
  const { error } = await supabase.from("lead_sources").delete().eq("name", name);
  if (error) console.error("Erro ao excluir origem:", error);
}
async function updateSourceInfluencerRemote(name, cfg) {
  const { error } = await supabase.from("lead_sources")
    .update({
      is_influencer: cfg.isInfluencer, commission_pct: cfg.commissionPct,
      commission_mode: cfg.mode, commission_fixed_am: cfg.fixedAm, commission_fixed_pm: cfg.fixedPm,
    })
    .eq("name", name);
  if (error) console.error("Erro ao salvar configuração de influencer:", error);
}

let SOURCES = [];

const LEAD_STATUS_BADGE = {
  "Novo": "badge-neutral",
  "Em contato": "badge-warn",
  "Qualificado": "badge-good",
  "Venda realizada": "badge-good",
  "Descartado": "badge-danger",
};
const TEMPERATURE_BADGE = {
  "Quente": "badge-danger",
  "Morno": "badge-warn",
  "Frio": "badge-cold",
};
const WPP_ICON_SVG = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>`;
const CELL_COPY_ICON_SVG = `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
const CELL_LINK_ICON_SVG = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1.5 1.5"/><path d="M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.5-1.5"/></svg>`;
const CELL_DUPLICATE_ICON_SVG = `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></svg>`;
/* placeholder de foto do consultor — até termos upload de foto de perfil */
const PERSON_PHOTO_PLACEHOLDER_SVG = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8"/></svg>`;

/* ---- ícone + cor por origem do lead — reconhece as origens mais comuns
   (por trecho do nome, tolera variações/erros de digitação) e cai num
   ícone genérico com cor determinística para qualquer origem customizada
   que o ADM cadastrar em "Gerenciar origens" ---- */
const ORIGIN_STYLES = [
  { match: ["instagram", "insta"], color: "#E1306C",
    icon: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.3" cy="6.7" r="1" fill="currentColor" stroke="none"/></svg>` },
  { match: ["facebook", "facebo", "face"], color: "#1877F2",
    icon: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 4h-2a4 4 0 0 0-4 4v2H7v4h2v6h4v-6h3l1-4h-4V8a1 1 0 0 1 1-1h3V4z"/></svg>` },
  { match: ["tiktok", "tik tok"], color: "#111827",
    icon: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l8 3"/><circle cx="6" cy="18" r="3"/></svg>` },
  { match: ["whatsapp"], color: "#1fa855", icon: WPP_ICON_SVG },
  { match: ["linkedin"], color: "#0A66C2",
    icon: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><line x1="8" y1="11" x2="8" y2="16"/><circle cx="8" cy="7.5" r="0.6" fill="currentColor" stroke="none"/><path d="M12 16v-3.5a1.8 1.8 0 0 1 3.6 0V16"/></svg>` },
  { match: ["google", "adwords"], color: "#EA4335",
    icon: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 12h7"/><path d="M12 3a9 9 0 0 1 6.4 15.4"/></svg>` },
  { match: ["indicacao", "indicação", "referral"], color: "#8B5CF6",
    icon: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1"/><circle cx="9" cy="7" r="3"/><path d="M22 19v-1a4 4 0 0 0-3-3.8"/><path d="M16 3.2a4 4 0 0 1 0 7.6"/></svg>` },
  { match: ["anuncio", "anúncio", "ads", "ad"], color: "#F59E0B",
    icon: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11v2a2 2 0 0 0 2 2h1l4 4V5L6 9H5a2 2 0 0 0-2 2z"/><path d="M17.5 8.5a5 5 0 0 1 0 7"/><path d="M20.5 6a9 9 0 0 1 0 12"/></svg>` },
  { match: ["evento", "event", "feira"], color: "#10B981",
    icon: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>` },
  { match: ["redes sociais", "social"], color: "#EC4899",
    icon: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.6" y1="10.5" x2="15.4" y2="6.5"/><line x1="8.6" y1="13.5" x2="15.4" y2="17.5"/></svg>` },
  { match: ["email", "e-mail"], color: "#6366F1",
    icon: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>` },
  { match: ["site", "website", "web"], color: "#0EA5E9",
    icon: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><line x1="3" y1="12" x2="21" y2="12"/><path d="M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18z"/></svg>` },
  { match: ["app intercambio", "aplicativo", "app"], color: "#F7931E", solid: true,
    icon: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="2" width="10" height="20" rx="2"/><line x1="11" y1="18" x2="13" y2="18"/></svg>` },
  { match: ["duda"], color: "#EC0B7A", solid: true,
    icon: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m12 17.3-6.2 3.6 1.6-7-5.4-4.7 7.1-.6L12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7z"/></svg>` },
];
const ORIGIN_ICON_FALLBACK = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20.6 12.6 12 21l-9-9 8.6-8.6a2 2 0 0 1 1.4-.6H20a1 1 0 0 1 1 1v6.6a2 2 0 0 1-.4 1.4z"/><circle cx="16.5" cy="7.5" r="1" fill="currentColor" stroke="none"/></svg>`;

function originStyle(source) {
  const norm = normalizeImportStr(source || "");
  const found = ORIGIN_STYLES.find(o => o.match.some(m => norm.includes(m)));
  if (found) return found;
  let hash = 0;
  for (let i = 0; i < norm.length; i++) hash = (hash * 31 + norm.charCodeAt(i)) >>> 0;
  return { color: DASH_PALETTE[hash % DASH_PALETTE.length], icon: ORIGIN_ICON_FALLBACK };
}

/* origem principal + segunda origem (quando houver) */
function originBadges(lead) {
  if (!lead || !lead.source) return "—";
  return originBadge(lead.source) + (lead.source2 ? " " + originBadge(lead.source2) : "");
}
const originText = lead => (lead && lead.source ? [lead.source, lead.source2].filter(Boolean).join(" + ") : "");
function originBadge(source) {
  if (!source) return "—";
  const style = originStyle(source);
  const solidClass = style.solid ? " origin-badge-solid" : "";
  return `<span class="origin-badge${solidClass}" style="--origin-color:${style.color}">${style.icon}${escapeHtml(source)}</span>`;
}

/* ---- nacionalidade do lead: bandeira + DDI, usados para montar o
   número completo do WhatsApp (DDI + DDD + número) ---- */
const COUNTRIES = [
  { code: "BR", name: "Brasil", ddi: "55", flag: "🇧🇷" },
  { code: "PT", name: "Portugal", ddi: "351", flag: "🇵🇹" },
  { code: "IE", name: "Irlanda", ddi: "353", flag: "🇮🇪" },
  { code: "US", name: "Estados Unidos", ddi: "1", flag: "🇺🇸" },
  { code: "CA", name: "Canadá", ddi: "1", flag: "🇨🇦" },
  { code: "GB", name: "Reino Unido", ddi: "44", flag: "🇬🇧" },
  { code: "AU", name: "Austrália", ddi: "61", flag: "🇦🇺" },
  { code: "NZ", name: "Nova Zelândia", ddi: "64", flag: "🇳🇿" },
  { code: "ES", name: "Espanha", ddi: "34", flag: "🇪🇸" },
  { code: "FR", name: "França", ddi: "33", flag: "🇫🇷" },
  { code: "DE", name: "Alemanha", ddi: "49", flag: "🇩🇪" },
  { code: "IT", name: "Itália", ddi: "39", flag: "🇮🇹" },
  { code: "NL", name: "Holanda", ddi: "31", flag: "🇳🇱" },
  { code: "CH", name: "Suíça", ddi: "41", flag: "🇨🇭" },
  { code: "MT", name: "Malta", ddi: "356", flag: "🇲🇹" },
  { code: "AR", name: "Argentina", ddi: "54", flag: "🇦🇷" },
  { code: "CL", name: "Chile", ddi: "56", flag: "🇨🇱" },
  { code: "CO", name: "Colômbia", ddi: "57", flag: "🇨🇴" },
  { code: "UY", name: "Uruguai", ddi: "598", flag: "🇺🇾" },
  { code: "PY", name: "Paraguai", ddi: "595", flag: "🇵🇾" },
  { code: "PE", name: "Peru", ddi: "51", flag: "🇵🇪" },
  { code: "MX", name: "México", ddi: "52", flag: "🇲🇽" },
  { code: "JP", name: "Japão", ddi: "81", flag: "🇯🇵" },
  { code: "CN", name: "China", ddi: "86", flag: "🇨🇳" },
  { code: "AO", name: "Angola", ddi: "244", flag: "🇦🇴" },
  { code: "MZ", name: "Moçambique", ddi: "258", flag: "🇲🇿" },
];
function countryByCode(code) { return COUNTRIES.find(c => c.code === code) || COUNTRIES[0]; }

function renderLeadCountryOptions(selectEl) {
  selectEl.innerHTML = COUNTRIES.map(c => `<option value="${c.code}">${c.flag} ${c.name} (+${c.ddi})</option>`).join("");
}

/* separa um telefone em texto livre (import de CSV / dados antigos)
   em DDD + número, assumindo formato brasileiro — mesma suposição
   que o botão de WhatsApp já fazia antes de existir o campo país */
function splitBrazilianPhone(raw) {
  let digits = (raw || "").replace(/\D/g, "");
  if (digits.length >= 12 && digits.startsWith("55")) digits = digits.slice(2);
  if (digits.length === 10 || digits.length === 11) {
    return { ddd: digits.slice(0, 2), number: digits.slice(2) };
  }
  return { ddd: "", number: "" };
}

/* dígitos completos (DDI+DDD+número) prontos pro link do WhatsApp —
   null quando faltar país, DDD ou número (bloqueia o botão) */
function leadWhatsAppDigits(lead) {
  const ddd = (lead.phoneDdd || "").replace(/\D/g, "");
  const number = (lead.phoneNumber || "").replace(/\D/g, "");
  if (!ddd || !number) return null;
  const country = countryByCode(lead.countryCode || "BR");
  return `${country.ddi}${ddd}${number}`;
}

function leadFromDb(r) {
  return {
    id: r.id, name: r.name, company: r.company || "", phone: r.phone || "", email: r.email || "",
    countryCode: r.country_code || "BR", phoneDdd: r.phone_ddd || "", phoneNumber: r.phone_number || "",
    source: r.source, source2: r.source2 || "", category: r.category, status: r.status, temperature: r.temperature || "",
    consultorId: r.consultor_id, active: r.active, notes: r.notes || "", pretendeVir: r.pretende_vir || "", comoConheceu: r.como_conheceu || "",
    bookingToken: r.booking_token || "",
    createdAt: r.created_at ? new Date(r.created_at).getTime() : Date.now(),
    rotationActive: !!r.rotation_active,
    rotationAssignedAt: r.rotation_assigned_at ? new Date(r.rotation_assigned_at).getTime() : null,
    rotationDeadline: r.rotation_deadline ? new Date(r.rotation_deadline).getTime() : null,
    rotationReassignCount: r.rotation_reassign_count || 0,
    referredByLeadId: r.referred_by_lead_id || null,
    grupoId: r.grupo_id || null,
    ultimoContatoEm: r.ultimo_contato_em ? new Date(r.ultimo_contato_em).getTime() : null,   /* só muda por lead_registrar_contato (clique no WhatsApp); fora de leadToDb */   /* leads vinculados (casal/família): mesmo grupo_id; só muda pelas funções lead_vincular/lead_desvincular, por isso fica fora de leadToDb */
  };
}
function leadToDb(l) {
  return {
    id: l.id, name: l.name, company: l.company, phone: l.phone, email: l.email,
    country_code: l.countryCode || "BR", phone_ddd: l.phoneDdd || "", phone_number: l.phoneNumber || "",
    source: l.source, source2: l.source2 || null, category: l.category, status: l.status, temperature: l.temperature || null,
    consultor_id: l.consultorId || null, active: l.active, notes: l.notes || "", pretende_vir: l.pretendeVir || "", como_conheceu: l.comoConheceu || "",
    created_at: new Date(l.createdAt).toISOString(),
    rotation_active: !!l.rotationActive,
    rotation_assigned_at: l.rotationAssignedAt ? new Date(l.rotationAssignedAt).toISOString() : null,
    rotation_deadline: l.rotationDeadline ? new Date(l.rotationDeadline).toISOString() : null,
    rotation_reassign_count: l.rotationReassignCount || 0,
    referred_by_lead_id: l.referredByLeadId || null,
  };
}

/* ============================================================
   LEADS VINCULADOS (casal, família, amigos): mesmo grupo_id = aparecem juntos e na mesma cor
   ============================================================ */
const GRUPO_HUES = [210, 335, 145, 28, 270, 2, 178, 52, 300, 238];
function grupoHue(gid) {
  let h = 0;
  for (const c of String(gid)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return GRUPO_HUES[h % GRUPO_HUES.length];
}
function grupoStyle(gid) {
  const h = grupoHue(gid);
  return `--grp-fg:hsl(${h} 62% 42%);--grp-bg:hsl(${h} 70% 50% / .14);`;
}
function leadGroupMates(lead) {
  return lead && lead.grupoId ? leads.filter(l => l.grupoId === lead.grupoId && l.id !== lead.id) : [];
}
/* mantém a ordem da lista, mas puxa os membros de um grupo para ficarem colados no primeiro que aparece */
function groupAdjacent(list, gidOf) {
  const byGroup = new Map();
  list.forEach(x => { const g = gidOf(x); if (g) { if (!byGroup.has(g)) byGroup.set(g, []); byGroup.get(g).push(x); } });
  if (!byGroup.size) return list;
  const out = [], placed = new Set();
  list.forEach(x => {
    const g = gidOf(x);
    if (!g) { out.push(x); return; }
    if (placed.has(g)) return;
    placed.add(g);
    byGroup.get(g).forEach(y => out.push(y));
  });
  return out;
}
function leadGroupChip(lead) {
  if (!lead || !lead.grupoId) return "";
  const mates = leadGroupMates(lead);
  const first = m => firstNameOf(m.name) || m.name;
  const label = mates.length ? mates.map(first).join(", ") : "vinculado";
  const title = mates.length ? `Vinculado com: ${mates.map(m => m.name).join(", ")}` : "Vinculado a outro lead";
  return `<span class="grp-chip" style="${grupoStyle(lead.grupoId)}" title="${escapeHtml(title)}">🔗 ${escapeHtml(label)}</span>`;
}

async function loadLeads() {
  const { data, error } = await fetchAllRows("leads", "created_at");
  if (error) { console.error("Erro ao carregar leads:", error); return []; }
  return (await viewAsScopeRows("leads", data)).map(leadFromDb);
}
/* `only`: salva só esses leads (o lead que acabou de ser criado/editado), assim um lead antigo com problema
   não derruba a gravação do novo. Sem argumento, grava a lista toda como antes. Devolve true se gravou. */
async function saveLeads(only) {
  if (only && !only.length) return true;   /* nada alterado: não regrava a lista inteira */
  const { error } = await supabase.from("leads").upsert((only || leads).map(leadToDb));
  if (error) {
    console.error("Erro ao salvar leads:", error);
    if (error.code === "VIEW_AS") return false;   /* "Ver como": o próprio aviso já foi mostrado */
    if (error.code === "23505") {
      alert((error.message || "").includes("telefone_duplicado") ? t("lead.duplicatePhoneSaveError") : t("lead.duplicateEmailSaveError"));
    } else {
      alert(`${t("lead.saveError")}\n\n${error.message || ""}`);
    }
    return false;
  }
  return true;
}
/* clique no botão do WhatsApp de um lead (qualquer tela): tira o lead da fila do rodízio e registra o contato:
   data/hora do último contato (mostrada no card do pipeline) + evento na linha do tempo do lead ("Primeiro contato" se o
   lead ainda era Novo; depois disso, "Follow-up realizado"). Roda na fase de CAPTURA, antes dos outros tratadores do
   clique, para ler o status do lead antes de ele virar "Em contato". (o link abre normalmente; o registro é só um aviso ao banco) */
function lastContactHtml(lead, deal) {
  if (!lead || !lead.ultimoContatoEm) return "";
  const d = new Date(lead.ultimoContatoEm);
  const days = Math.floor((Date.now() - lead.ultimoContatoEm) / 86400000);
  const stage = deal ? STAGES.find(x => x.id === deal.stage) : null;
  const open = !(stage && (stage.isWon || stage.isLost));
  const cls = open && days >= 7 ? "lc-old" : open && days >= 3 ? "lc-mid" : "";
  const when = `${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} às ${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
  const ago = days <= 0 ? "hoje" : days === 1 ? "ontem" : `há ${days} dias`;
  return `<span class="${cls}" title="Último contato pelo WhatsApp: ${d.toLocaleString("pt-BR")}">📞 Último contato: ${when} <em>(${ago})</em></span>`;
}
function paintLastContact(leadId) {
  const lead = leads.find(l => l.id === leadId);
  if (!lead) return;
  const deal = deals.find(d => d.leadId === leadId);
  document.querySelectorAll(`[data-lc-lead="${leadId}"]`).forEach(el => { el.innerHTML = lastContactHtml(lead, deal); });
}
document.addEventListener("click", e => {
  const a = e.target.closest("a[data-wa-lead]");
  if (!a) return;
  const leadId = a.dataset.waLead;
  const lead = leads.find(l => l.id === leadId);
  supabase.rpc("rodizio_marcar_contato", { p_lead_id: leadId }).then(r => {
    if (r.error) console.error("Erro ao marcar primeiro contato no rodízio:", r.error);
  });
  supabase.rpc("lead_registrar_contato", { p_lead: leadId, p_primeiro: lead ? lead.status === "Novo" : null }).then(r => {
    if (r.error) { if (r.error.code !== "VIEW_AS") console.error("Erro ao registrar o contato:", r.error); return; }
    if (lead && r.data) { lead.ultimoContatoEm = new Date(r.data).getTime(); paintLastContact(leadId); }
  });
  /* Agenda: o botão só abria a conversa; agora também move o lead de "Novo" para "Contato Feito", como nas outras telas */
  if (a.dataset.waAdv) advanceLeadPipelineStage(leadId);
}, true);

/* ---- rodízio automático de leads (fila de consultores + prazo pro
   primeiro contato) — a atribuição/reatribuição em si acontece no banco
   (funções abaixo), pra funcionar mesmo com o CRM fechado */
let rotationSettings = { enabled: false, timeoutHours: 24, memberUserIds: [] };

async function loadRotationSettings() {
  const { data, error } = await supabase.from("lead_rotation_settings").select("*").eq("id", 1).single();
  if (error || !data) return { enabled: false, timeoutHours: 24, memberUserIds: [] };
  return {
    enabled: !!data.enabled,
    timeoutHours: Number(data.timeout_hours) || 24,
    memberUserIds: Array.isArray(data.member_user_ids) ? data.member_user_ids : [],
  };
}
async function saveRotationSettingsRemote(settings) {
  const { error } = await supabase.from("lead_rotation_settings").update({
    enabled: settings.enabled,
    timeout_hours: settings.timeoutHours,
    member_user_ids: settings.memberUserIds,
    updated_by_name: session.name || "",
    updated_at: new Date().toISOString(),
  }).eq("id", 1);
  if (error) console.error("Erro ao salvar rodízio de leads:", error);
  return !error;
}

/* chamado sempre que um lead novo é criado sem consultor definido —
   a função no banco decide se o rodízio está ativo e faz a atribuição
   de forma atômica (evita duas pessoas criando leads ao mesmo tempo
   caírem no mesmo consultor) */
async function maybeAssignRotation(lead) {
  if (lead.consultorId) return;
  const { data, error } = await supabase.rpc("assign_lead_rotation", { p_lead_id: lead.id });
  if (error) { console.error("Erro ao atribuir rodízio:", error); return; }
  if (!data) return;
  Object.assign(lead, leadFromDb(data));
  renderLeads();
}

/* ---- leads sem consultor: alerta visual para ADM/Gerente direcionarem
   (selo no menu, faixa na tela App · Acompanhamento e aviso quando entra
   um novo). Com o rodízio ligado o banco já atribui sozinho. ---- */
function canDirectLeads() { return !!session && (session.role === "ADM" || session.role === "Gerente"); }
function getUnassignedLeads() {
  return leads.filter(l => !l.consultorId && l.active !== false && l.status !== "Descartado");
}
/* lead que se cadastrou pelo App de Intercâmbio (origem "App ...") */
function leadIsFromApp(l) { return /^app\b/i.test(String(l.source || "")) || /^app\b/i.test(String(l.source2 || "")); }
function getUnassignedAppLeads() { return getUnassignedLeads().filter(leadIsFromApp); }
/* "?" vermelho que marca visualmente o lead sem consultor */
function noConsultorMark() {
  return `<span class="lead-q" title="${escapeHtml(t("appt.noConsultor"))}">?</span>`;
}
function refreshUnassignedAlerts() {
  if (!canDirectLeads()) return;
  if (typeof apptRenderUnassignedBanner === "function") apptRenderUnassignedBanner();
  if (currentView === "formularios" && formResponsesFormId) renderFormResponses();
  if (currentView === "appacomp" && typeof apptState !== "undefined" && apptState.tab === "users" && apptState.users.data) apptRenderUsers();
}
let unassignedToastIds = [];
let unassignedToastKind = "lead";
function showUnassignedToast(fresh, kind) {
  unassignedToastKind = kind || "lead";
  let box = document.getElementById("lead-alert-toast");
  if (!box) {
    box = document.createElement("div");
    box.id = "lead-alert-toast";
    box.className = "lead-alert-toast";
    box.addEventListener("click", e => {
      if (e.target.closest("[data-lat-assign]")) { box.classList.remove("show"); if (unassignedToastKind === "form") { const sids = unassignedToastIds.filter(id => formSubmissions.some(x => x.id === id && !x.leadId)); if (sids.length) openAssignEachModal(sids, "form"); } else { const ids = unassignedToastIds.filter(id => leads.some(l => l.id === id && !l.consultorId)); if (ids.length > 1) openAssignEachModal(ids); else openAssignModal(ids); } }
      else if (e.target.closest("[data-lat-close]")) box.classList.remove("show");
    });
    document.body.appendChild(box);
  }
  unassignedToastIds = fresh.map(l => l.id);
  const names = fresh.slice(0, 3).map(l => l.name).join(", ") + (fresh.length > 3 ? ` +${fresh.length - 3}` : "");
  const title = unassignedToastKind === "form"
    ? (fresh.length === 1 ? "1 nova resposta de formulário sem consultor" : `${fresh.length} novas respostas de formulário sem consultor`)
    : (fresh.length === 1 ? t("alert.newUnassignedOne") : t("alert.newUnassignedMany").replace("{n}", fresh.length));
  box.innerHTML = `
    <span class="lat-icon">⚠</span>
    <div class="lat-body"><strong>${escapeHtml(title)}</strong><span>${escapeHtml(names)}</span></div>
    <button type="button" class="btn btn-primary btn-sm" data-lat-assign>${escapeHtml(t("appt.assign"))}</button>
    <button type="button" class="btn-icon" data-lat-close aria-label="×">&times;</button>`;
  box.classList.add("show");
}
/* distribui pelo rodízio os leads que ficaram sem consultor (rodízio ligado) */
async function distributeUnassignedByRotation(ids) {
  if (!ids.length || !confirm(t("appt.distributeConfirm").replace("{n}", ids.length))) return;
  for (const id of ids) {
    const lead = leads.find(l => l.id === id);
    if (!lead || lead.consultorId) continue;
    const { data, error } = await supabase.rpc("assign_lead_rotation", { p_lead_id: id });
    if (error) { console.error("Erro ao atribuir rodízio:", error); continue; }
    if (data) Object.assign(lead, leadFromDb(data));
  }
  renderLeads();
}

async function deleteLeadsRemote(ids) {
  const { error } = await supabase.from("leads").delete().in("id", ids);
  if (error) console.error("Erro ao excluir lead(s):", error);
}

let leads = [];
let selectedLeadIds = new Set();
let quotesClientFilter = null;
let quotesClientFilterLeadId = null;
let openRowMenuEl = null;

const leadModalBackdrop = document.getElementById("lead-modal-backdrop");
const leadForm = document.getElementById("lead-form");
const leadBtnDelete = document.getElementById("lead-btn-delete");
const leadsTbody = document.getElementById("leads-tbody");
const leadsEmpty = document.getElementById("leads-empty");

/* primeira mensagem pré-programada (wa_settings.primeira_mensagem): ao clicar no botão de WhatsApp de um lead,
   o WhatsApp abre com o texto já no campo de escrita. {nome} = primeiro nome do lead; {consultor} = primeiro nome de quem clica.
   O texto vem do banco (ADM edita em Leads › Mensagem inicial); vazio = abre sem mensagem. */
const WA_FIRST_MESSAGE_DEFAULT = "Olá {nome}, tudo bem? Meu nome é {consultor}, da Peregrinos Intercâmbio! Vi que você pediu informações sobre intercâmbio e fiquei feliz em poder te ajudar. Posso te fazer algumas perguntas rápidas para entender o seu objetivo?";
let waFirstMessage = WA_FIRST_MESSAGE_DEFAULT;
async function loadWaFirstMessage() {
  const { data, error } = await supabase.from("wa_settings").select("primeira_mensagem").eq("id", 1).maybeSingle();
  if (!error && data && typeof data.primeira_mensagem === "string") waFirstMessage = data.primeira_mensagem;
}
function firstNameOf(full) {
  const raw = String(full || "").trim().split(/\s+/)[0] || "";
  const clean = raw.replace(/[^\p{L}'’-]/gu, "");
  if (!clean) return "";
  return clean.charAt(0).toLocaleUpperCase("pt-BR") + clean.slice(1).toLocaleLowerCase("pt-BR");
}
function leadFirstName(lead) { return firstNameOf(lead && lead.name); }
/* {consultor} = primeiro nome de quem está clicando (o nome cadastrado em Usuários) */
function buildWaFirstMessage(lead, template = waFirstMessage, consultorName = session && session.name) {
  const tpl = String(template || "").trim();
  if (!tpl) return "";
  return tpl
    .replace(/\{nome\}/gi, leadFirstName(lead))
    .replace(/\{consultor\}/gi, firstNameOf(consultorName))
    .replace(/[ \t]+([,.!?;:])/g, "$1")   /* sem nome utilizável: "Olá , tudo bem?" vira "Olá, tudo bem?" */
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}
function buildWhatsAppLink(digits, lead) {
  const text = lead ? buildWaFirstMessage(lead) : "";
  return `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}

function renderLeadFormOptions(currentSource, currentSource2) {
  document.getElementById("lead-field-category").innerHTML = CATEGORIES.map(c => `<option value="${c}">${c}</option>`).join("");
  const sourceOptions = SOURCES.slice();
  if (currentSource && !sourceOptions.includes(currentSource)) sourceOptions.push(currentSource);
  document.getElementById("lead-field-source").innerHTML = sourceOptions.map(s => `<option value="${s}">${s}</option>`).join("");
  const source2Options = SOURCES.slice();
  if (currentSource2 && !source2Options.includes(currentSource2)) source2Options.push(currentSource2);
  document.getElementById("lead-field-source2").innerHTML = `<option value="">— nenhuma —</option>` + source2Options.map(s => `<option value="${s}">${s}</option>`).join("");
  document.getElementById("lead-field-temperature").innerHTML = `<option value="">${t("common.select")}</option>` +
    TEMPERATURES.map(temp => `<option value="${temp}">${escapeHtml(statusLabel(temp))}</option>`).join("");
}

/* chave canônica do telefone do lead (país + DDD + número, só dígitos) —
   mesma regra da função lead_phone_key do banco; null se não há número
   utilizável. Usada pra barrar lead com telefone repetido. */
function leadPhoneKey(l) {
  const country = l.countryCode || "BR";
  let digits = `${l.phoneDdd || ""}${l.phoneNumber || ""}`.replace(/\D/g, "");
  if (!digits) {
    digits = String(l.phone || "").replace(/\D/g, "");
    if (country === "BR" && digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) digits = digits.slice(2);
  }
  return digits.length >= 8 ? `${country}:${digits}` : null;
}
function findLeadWithSamePhone(lead, excludeId) {
  const key = leadPhoneKey(lead);
  if (!key) return null;
  const skip = excludeId !== undefined ? excludeId : lead.id;
  return leads.find(l => l.id !== skip && leadPhoneKey(l) === key) || null;
}

function isOwnLeadsOnly() {
  return !!(session && session.role === "Consultor");
}

/* o influenciador não é "dono" (consultor_id) de lead nenhum: os leads dele são os da origem dele, e o banco já
   entrega só esses. Por isso, para ele, "Meus leads" mostra todos os que ele captou, qualquer que seja o consultor
   que está atendendo, e a lista ganha o filtro por consultor. */
function isInfluencerSession() {
  return !!(session && session.role === "Influencer");
}
/* lista restrita aos leads em que consultor_id = eu (Consultor, ou "Meus leads" de quem normalmente vê todos) */
function leadsOwnOnlyActive() {
  return (isOwnLeadsOnly() || leadsOwnOnlyMode) && !isInfluencerSession();
}

/* quem pode ser dono de lead/negócio (aparece nos filtros e listas de
   atribuição de consultor) — Consultor sempre, Gerente também */
function isSellRole(role) {
  return role === "Consultor" || role === "Gerente";
}

/* ativado quando a tela "Meus leads" (submenu de Leads) está aberta —
   força ver só os próprios leads, mesmo pra quem normalmente vê todos */
let leadsOwnOnlyMode = false;

/* só ADM e Gerente podem alterar a origem de um lead já cadastrado —
   qualquer função pode definir a origem na hora de criar o lead */
function canEditLeadSource() {
  return !!(session && (session.role === "ADM" || session.role === "Gerente"));
}

function lostStagesForFilter() {
  return STAGES.filter(st => st.isLost || /perdid/i.test(st.label || ""));
}
function renderLeadFilterOptions() {
  /* o banco não deixa o influenciador gravar origens (nem a comissão delas): sem o botão ele não vê alteração que não vale */
  const manageSources = document.getElementById("btn-manage-sources");
  if (manageSources) manageSources.style.display = session && session.role === "Influencer" ? "none" : "";
  const statusSel = document.getElementById("filter-status");
  const sourceSel = document.getElementById("filter-source");
  const consultorSel = document.getElementById("filter-consultor");

  const currentStatus = statusSel.value;
  statusSel.innerHTML = `<option value="">${t("common.statusAll")}</option>` +
    ["Novo", "Em contato", "Qualificado", "Venda realizada", "Descartado"].map(st => `<option value="${st}">${escapeHtml(statusLabel(st))}</option>`).join("") +
    /* leads perdidos = o negócio deles está numa coluna de perda do funil (a marcada como "Perdido" no sistema
       ou qualquer coluna com "perdido" no nome). Diferente de "Descartado", que é o status do lead. */
    lostStagesForFilter().map(st => `<option value="__stage:${escapeHtml(st.id)}">${escapeHtml(st.label)}</option>`).join("");
  statusSel.value = currentStatus;
  sourceSel.innerHTML = `<option value="">Origem (todas)</option>` + SOURCES.map(s => `<option value="${s}">${s}</option>`).join("");

  if (leadsOwnOnlyActive()) {
    consultorSel.style.display = "none";
  } else {
    consultorSel.style.display = "";
    let consultants, semConsultor = "";
    if (isInfluencerSession()) {
      /* influenciador: só os consultores que atendem leads dele (e "Sem consultor", se houver lead ainda sem dono) */
      const donos = new Set(leads.filter(l => l.active !== false && l.consultorId).map(l => l.consultorId));
      consultants = users.filter(u => donos.has(u.id) && u.active !== false).slice().sort((a, b) => a.name.localeCompare(b.name));
      if (leads.some(l => l.active !== false && !l.consultorId)) semConsultor = `<option value="__none">${escapeHtml(t("appt.noConsultor"))}</option>`;
    } else {
      consultants = users.filter(u => isSellRole(u.role) && u.active !== false);
    }
    consultorSel.innerHTML = `<option value="">Consultor (todos)</option>` + consultants.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join("") + semConsultor;
  }

  /* onchange (e não addEventListener): esta função roda a cada abertura da tela, sem empilhar ouvintes */
  [statusSel, sourceSel, consultorSel].forEach(sel => { sel.onchange = leadsFilterChanged; });
  document.getElementById("filter-date-from").onchange = leadsFilterChanged;
  document.getElementById("filter-date-to").onchange = leadsFilterChanged;
}

/* "Novos (7 dias)": filtro rápido pelo card do topo (mesma contagem do número exibido) */
let leadsRecentOnly = false;
/* "Cadastrados hoje": só os leads criados hoje (desde 00:00 no horário do computador) */
let leadsTodayOnly = false;
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
function updateTodayButton() {
  const btn = document.getElementById("filter-today"); if (!btn) return;
  const since = startOfToday();
  const n = visibleLeadsBase().filter(l => l.createdAt >= since).length;
  btn.textContent = `Cadastrados hoje (${n})`;
  btn.classList.toggle("on", leadsTodayOnly);
  btn.setAttribute("aria-pressed", String(leadsTodayOnly));
}
document.getElementById("filter-today").addEventListener("click", () => { leadsTodayOnly = !leadsTodayOnly; leadsFilterChanged(); });

function resetLeadFilters() {
  document.getElementById("filter-status").value = "";
  document.getElementById("filter-source").value = "";
  document.getElementById("filter-consultor").value = "";
  document.getElementById("filter-date-from").value = "";
  document.getElementById("filter-date-to").value = "";
  leadsRecentOnly = false;
  leadsTodayOnly = false;
  clearLeadsSearch();
}
document.getElementById("filter-clear").addEventListener("click", () => {
  resetLeadFilters();
  renderLeads();
});

/* cards do topo clicáveis: Total (tudo), Novos (últimos 7 dias) e Qualificados */
document.querySelectorAll("#view-leads [data-leads-card]").forEach(card => {
  card.addEventListener("click", () => {
    const kind = card.dataset.leadsCard;
    const alreadyOn = card.classList.contains("is-active");
    resetLeadFilters();
    if (!alreadyOn && kind === "new") leadsRecentOnly = true;
    if (!alreadyOn && kind === "qualified") document.getElementById("filter-status").value = "Qualificado";
    renderLeads();
  });
});
function updateLeadStatCardsActive() {
  const statusVal = document.getElementById("filter-status").value;
  const flags = { new: leadsRecentOnly, qualified: !leadsRecentOnly && statusVal === "Qualificado" };
  flags.total = !flags.new && !flags.qualified && !statusVal && !leadsSearchSelectedId && !leadsSearchInput.value.trim();
  document.querySelectorAll("#view-leads [data-leads-card]").forEach(c => c.classList.toggle("is-active", !!flags[c.dataset.leadsCard]));
}

/* ---- busca de lead na própria barra de filtros: digitar mostra um dropdown por nome/e-mail;
   a lupa ou o Enter aplicam o texto à lista, junto com os demais filtros. Clicar num resultado
   deixa só aquele lead na lista, até mudar um filtro ou a pesquisa ---- */
let leadsSearchSelectedId = null;
const leadsSearchInput = document.getElementById("leads-search-input");
const leadsSearchResults = document.getElementById("leads-search-results");

function visibleLeadsBase() {
  const ownOnly = leadsOwnOnlyActive();
  return leads.filter(l => {
    if (ownOnly && l.consultorId !== session.id) return false;
    if (l.active === false) return false;
    return true;
  });
}

/* números do lead para busca: telefone digitado, DDD + número e o mesmo com o DDI do país (ex.: 21999991111 e 5521999991111) */
function leadPhoneDigits(lead) {
  const raw = String(lead.phone || "").replace(/\D/g, "");
  const local = `${lead.phoneDdd || ""}${lead.phoneNumber || ""}`.replace(/\D/g, "");
  const ddi = String((countryByCode(lead.countryCode || "BR") || {}).ddi || "").replace(/\D/g, "");
  return [raw, local, local && ddi ? ddi + local : "", String(lead.phoneNumber || "").replace(/\D/g, "")].filter(Boolean);
}
/* a busca procura por nome, e-mail e telefone; só vira busca por telefone quando o texto tem só números e símbolos de telefone */
function leadMatchesSearch(lead, query) {
  if (normalizeImportStr(`${lead.name || ""} ${lead.email || ""}`).includes(normalizeImportStr(query))) return true;
  if (!/^[\d\s()+.\-]+$/.test(query.trim())) return false;
  const digits = query.replace(/\D/g, "").replace(/^0+/, "");
  return digits.length >= 3 && leadPhoneDigits(lead).some(n => n.includes(digits));
}

function renderLeadsSearchResults(query) {
  const q = query.trim();
  if (!q) { leadsSearchResults.classList.remove("open"); leadsSearchResults.innerHTML = ""; return; }
  const matches = visibleLeadsBase().filter(l => leadMatchesSearch(l, q)).slice(0, 8);
  leadsSearchResults.innerHTML = matches.length
    ? matches.map(l => `
      <div class="enr-lead-result-item" data-id="${l.id}">
        <div>${escapeHtml(l.name)}</div>
        <div class="sub">${escapeHtml([l.email, l.phone].filter(Boolean).join(" · ") || t("enr.noContact"))}</div>
      </div>`).join("")
    : `<div class="enr-lead-result-empty">${t("enr.noLeadFound")}</div>`;
  leadsSearchResults.classList.add("open");
}

function clearLeadsSearch() {
  leadsSearchSelectedId = null;
  leadsSearchInput.value = "";
  leadsSearchResults.classList.remove("open");
  leadsSearchResults.innerHTML = "";
}

function applyLeadsSearch() {
  leadsSearchResults.classList.remove("open");
  renderLeads();
}
/* mudar um filtro solta o lead escolhido no dropdown; um texto digitado continua valendo junto com o filtro */
function leadsFilterChanged() {
  if (leadsSearchSelectedId) clearLeadsSearch();
  renderLeads();
}
document.getElementById("leads-search-btn").addEventListener("click", applyLeadsSearch);
leadsSearchInput.addEventListener("keydown", e => {
  if (e.key === "Enter") { e.preventDefault(); applyLeadsSearch(); }
});
leadsSearchInput.addEventListener("input", () => {
  const hadPick = leadsSearchSelectedId;
  leadsSearchSelectedId = null;
  renderLeadsSearchResults(leadsSearchInput.value);
  /* apagou o texto ou começou a editar o lead escolhido: a lista não fica presa no resultado anterior */
  if (hadPick || !leadsSearchInput.value.trim()) renderLeads();
});
leadsSearchInput.addEventListener("focus", () => {
  if (leadsSearchInput.value.trim() && !leadsSearchSelectedId) renderLeadsSearchResults(leadsSearchInput.value);
});
leadsSearchInput.addEventListener("blur", () => {
  setTimeout(() => leadsSearchResults.classList.remove("open"), 150);
});
leadsSearchResults.addEventListener("mousedown", e => {
  const item = e.target.closest(".enr-lead-result-item[data-id]");
  if (!item) return;
  const lead = leads.find(l => l.id === item.dataset.id);
  if (!lead) return;
  leadsSearchSelectedId = lead.id;
  leadsSearchInput.value = lead.name;
  leadsSearchResults.classList.remove("open");
  renderLeads();
});

function getFilteredLeads() {
  const base = visibleLeadsBase();
  if (leadsSearchSelectedId) return base.filter(l => l.id === leadsSearchSelectedId);
  const recentLimit = leadsRecentOnly ? Date.now() - 7 * 86400000 : null;
  const todayLimit = leadsTodayOnly ? startOfToday() : null;

  const status = document.getElementById("filter-status").value;
  const source = document.getElementById("filter-source").value;
  const consultorId = document.getElementById("filter-consultor").value;
  const dateFrom = document.getElementById("filter-date-from").value;
  const dateTo = document.getElementById("filter-date-to").value;
  const search = leadsSearchInput.value.trim();
  const perdidoStage = status.startsWith("__stage:") ? status.slice(8) : null;
  const perdidoLeadIds = perdidoStage ? new Set(deals.filter(d => d.leadId && d.stage === perdidoStage).map(d => d.leadId)) : null;

  return base.filter(l => {
    if (search && !leadMatchesSearch(l, search)) return false;
    if (perdidoLeadIds) { if (!perdidoLeadIds.has(l.id)) return false; }
    else if (status && !perdidoStage && (l.status || "Novo") !== status) return false;
    if (source && l.source !== source && l.source2 !== source) return false;
    if (consultorId === "__none" ? l.consultorId : (consultorId && l.consultorId !== consultorId)) return false;
    if (dateFrom && l.createdAt < new Date(`${dateFrom}T00:00:00`).getTime()) return false;
    if (dateTo && l.createdAt > new Date(`${dateTo}T23:59:59`).getTime()) return false;
    if (recentLimit && l.createdAt < recentLimit) return false;
    if (leadsTodayOnly && l.createdAt < todayLimit) return false;
    return true;
  });
}

function renderLeads() {
  const filtered = getFilteredLeads();
  updateTodayButton();
  leadsTbody.innerHTML = "";
  leadsEmpty.style.display = filtered.length === 0 ? "block" : "none";

  groupAdjacent(filtered.slice().sort((a, b) => b.createdAt - a.createdAt), l => l.grupoId).forEach(lead => {
    const tr = document.createElement("tr");
    if (lead.active === false) tr.className = "row-inactive";
    if (lead.grupoId) { tr.classList.add("grp-row"); tr.setAttribute("style", grupoStyle(lead.grupoId)); }
    const waDigits = leadWhatsAppDigits(lead);
    const consultant = users.find(u => u.id === lead.consultorId);
    const linkedDeal = deals.find(d => d.leadId === lead.id);
    tr.style.setProperty("--row-stage-color", linkedDeal ? stageColor(linkedDeal.stage) : "transparent");

    tr.innerHTML = `
      <td class="cell-check"><input type="checkbox" class="row-checkbox" data-id="${lead.id}" ${selectedLeadIds.has(lead.id) ? "checked" : ""}></td>
      <td class="cell-primary">
        <span class="cell-name-row">
          <span>${escapeHtml(lead.name)}</span>
          <button type="button" class="cell-copy-btn" data-copy="${escapeHtml(lead.name)}" title="${t("lead.copyName")}">${CELL_COPY_ICON_SVG}</button>
          ${lead.active === false ? '<span class="badge badge-neutral">Inativo</span>' : ""}
          ${leadGroupChip(lead)}
        </span>
        <div class="cell-meta-row">
          <span class="badge ${LEAD_STATUS_BADGE[lead.status] || "badge-neutral"}">${escapeHtml(statusLabel(lead.status))}</span>
          <span class="badge ${TEMPERATURE_BADGE[lead.temperature] || "badge-neutral"}">${escapeHtml(statusLabel(lead.temperature) || "—")}</span>
          ${waDigits
            ? `<a class="wpp-btn" data-wa-lead="${lead.id}" href="${buildWhatsAppLink(waDigits, lead)}" target="_blank" rel="noopener" title="${t("common.openWhatsapp")}">${WPP_ICON_SVG}</a>`
            : `<span class="wpp-btn disabled" title="${t("lead.fillPhoneForWhatsapp")}">${WPP_ICON_SVG}</span>`}
        </div>
      </td>
      <td class="cell-muted">
        ${lead.email ? `
          <div class="cell-email-row">
            <span>${escapeHtml(lead.email)}</span>
            <button type="button" class="cell-copy-btn" data-copy="${escapeHtml(lead.email)}" title="${t("lead.copyEmail")}">${CELL_COPY_ICON_SVG}</button>
          </div>` : "—"}
      </td>
      <td class="cell-muted">
        ${lead.phone ? `
          <div class="cell-email-row">
            <span>${escapeHtml(lead.phone)}</span>
            <button type="button" class="cell-copy-btn" data-copy="${escapeHtml(lead.phone)}" title="${t("lead.copyPhone")}">${CELL_COPY_ICON_SVG}</button>
          </div>` : "—"}
      </td>
      <td class="cell-muted">${originBadges(lead)}</td>
      <td class="cell-muted cell-date">${escapeHtml(new Date(lead.createdAt).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" }))}</td>
      <td class="cell-muted">${consultant ? escapeHtml(consultant.name) : (lead.active === false ? "—" : noConsultorMark())}</td>
      <td class="cell-actions"><button type="button" class="btn-icon row-menu-trigger" data-id="${lead.id}">⋮</button></td>
    `;

    tr.querySelectorAll(".cell-copy-btn").forEach(copyBtn => {
      copyBtn.addEventListener("click", async e => {
        e.stopPropagation();
        try {
          await navigator.clipboard.writeText(copyBtn.dataset.copy);
          copyBtn.classList.add("copied");
          setTimeout(() => copyBtn.classList.remove("copied"), 1200);
        } catch {
          prompt("Copie o valor abaixo:", copyBtn.dataset.copy);
        }
      });
    });

    const checkbox = tr.querySelector(".row-checkbox");
    checkbox.addEventListener("click", e => e.stopPropagation());
    checkbox.addEventListener("change", e => {
      if (e.target.checked) selectedLeadIds.add(lead.id);
      else selectedLeadIds.delete(lead.id);
      updateBulkBar();
      updateSelectAllState(filtered);
    });

    tr.querySelector(".row-menu-trigger").addEventListener("click", e => {
      e.stopPropagation();
      toggleRowMenu(lead, e.currentTarget);
    });

    const wppLink = tr.querySelector("a.wpp-btn");
    if (wppLink) {
      wppLink.addEventListener("click", () => advanceLeadPipelineStage(lead.id));
    }

    tr.addEventListener("click", e => {
      if (e.target.closest(".wpp-btn")) return;
      openFicha(lead.id);
    });
    leadsTbody.appendChild(tr);
  });

  updateSelectAllState(filtered);
  updateBulkBar();
  renderLeadsDashboard();
  refreshUnassignedAlerts();
}

function renderLeadsDashboard() {
  const now = Date.now();
  const sevenDaysAgo = now - 7 * 86400000;
  const ownOnly = isOwnLeadsOnly();
  const activeLeads = leads.filter(l => l.active !== false && (!ownOnly || l.consultorId === session.id));
  document.getElementById("leads-stat-total").textContent = activeLeads.length;
  document.getElementById("leads-stat-new").textContent = activeLeads.filter(l => l.createdAt >= sevenDaysAgo).length;
  document.getElementById("leads-stat-qualified").textContent = activeLeads.filter(l => l.status === "Qualificado").length;
  updateLeadStatCardsActive();
}

/* ---- seleção em massa ---- */
function updateSelectAllState(filteredLeads) {
  const cb = document.getElementById("leads-select-all");
  if (filteredLeads.length === 0) { cb.checked = false; cb.indeterminate = false; return; }
  const selectedCount = filteredLeads.filter(l => selectedLeadIds.has(l.id)).length;
  cb.checked = selectedCount === filteredLeads.length;
  cb.indeterminate = selectedCount > 0 && selectedCount < filteredLeads.length;
}

document.getElementById("leads-select-all").addEventListener("change", e => {
  const filtered = getFilteredLeads();
  if (e.target.checked) filtered.forEach(l => selectedLeadIds.add(l.id));
  else filtered.forEach(l => selectedLeadIds.delete(l.id));
  renderLeads();
});

function updateBulkBar() {
  const bar = document.getElementById("leads-bulk-bar");
  const count = selectedLeadIds.size;
  document.getElementById("leads-bulk-count").textContent = `${count} ${t("common.selectedCount")}`;
  bar.style.display = count > 0 ? "flex" : "none";
  document.getElementById("leads-bulk-menu-trigger").disabled = count === 0;
}

document.getElementById("leads-bulk-clear").addEventListener("click", () => {
  selectedLeadIds.clear();
  renderLeads();
});

/* ---- menu de 3 pontinhos das ações em massa (mesmo padrão do menu de linha) ---- */
let openBulkMenuEl = null;
function closeBulkMenu() {
  if (openBulkMenuEl) {
    openBulkMenuEl.remove();
    openBulkMenuEl = null;
  }
}

function toggleBulkMenu(triggerEl) {
  if (openBulkMenuEl) { closeBulkMenu(); return; }
  closeRowMenu();
  if (selectedLeadIds.size === 0) return;

  const ids = Array.from(selectedLeadIds);
  const rect = triggerEl.getBoundingClientRect();
  const menu = document.createElement("div");
  menu.className = "floating-menu";
  menu.style.top = `${rect.bottom + 4}px`;
  menu.style.left = `${Math.max(8, rect.right - 190)}px`;
  menu.innerHTML = `
    ${canDirectLeads() ? '<button type="button" class="row-menu-item" data-action="assign">Atribuir consultor</button>' : ""}
    <button type="button" class="row-menu-item" data-action="status">Mudar status</button>
    <button type="button" class="row-menu-item" data-action="temperature">Mudar temperatura</button>
    <button type="button" class="row-menu-item" data-action="category">Mudar categoria</button>
    ${canEditLeadSource() ? '<button type="button" class="row-menu-item" data-action="source">Mudar origem</button>' : ""}
    <div class="row-menu-divider"></div>
    <button type="button" class="row-menu-item" data-action="deactivate">Desativar leads</button>
    <button type="button" class="row-menu-item row-menu-item-danger" data-action="delete">Excluir leads</button>
  `;
  document.body.appendChild(menu);
  openBulkMenuEl = menu;

  menu.querySelector('[data-action="assign"]')?.addEventListener("click", () => {
    closeBulkMenu();
    openAssignModal(ids);
  });
  menu.querySelector('[data-action="status"]').addEventListener("click", () => {
    closeBulkMenu();
    openQuickFieldModal(ids, "status");
  });
  menu.querySelector('[data-action="temperature"]').addEventListener("click", () => {
    closeBulkMenu();
    openQuickFieldModal(ids, "temperature");
  });
  menu.querySelector('[data-action="category"]').addEventListener("click", () => {
    closeBulkMenu();
    openQuickFieldModal(ids, "category");
  });
  const sourceBtn = menu.querySelector('[data-action="source"]');
  if (sourceBtn) sourceBtn.addEventListener("click", () => {
    closeBulkMenu();
    openQuickFieldModal(ids, "source");
  });
  menu.querySelector('[data-action="deactivate"]').addEventListener("click", async () => {
    closeBulkMenu();
    const toDeactivate = leads.filter(l => selectedLeadIds.has(l.id));
    toDeactivate.forEach(l => { l.active = false; });
    selectedLeadIds.clear();
    renderLeads();
    await saveLeads(toDeactivate);
  });
  menu.querySelector('[data-action="delete"]').addEventListener("click", async () => {
    closeBulkMenu();
    if (!confirm(`${t("lead.confirmBulkDelete1")} ${ids.length} ${t("lead.confirmBulkDelete2")}`)) return;
    leads = leads.filter(l => !ids.includes(l.id));
    selectedLeadIds.clear();
    renderLeads();
    await deleteLeadsRemote(ids);
  });
}

document.getElementById("leads-bulk-menu-trigger").addEventListener("click", e => {
  e.stopPropagation();
  toggleBulkMenu(e.currentTarget);
});

document.addEventListener("click", e => {
  if (!openBulkMenuEl) return;
  if (e.target.closest(".floating-menu") || e.target.closest("#leads-bulk-menu-trigger")) return;
  closeBulkMenu();
});

/* ---- alterar temperatura / origem (individual ou em massa) ---- */
const quickFieldModalBackdrop = document.getElementById("quickfield-modal-backdrop");
const quickFieldForm = document.getElementById("quickfield-form");
const quickFieldSelect = document.getElementById("quickfield-select");
let quickFieldTarget = { ids: [], field: null };

const QUICK_FIELD_CONFIG = {
  temperature: { label: () => t("common.temperature"), title: () => t("leads.changeTemperature"), options: () => TEMPERATURES },
  source: { label: () => t("common.source"), title: () => t("leads.changeSource"), options: () => SOURCES },
  status: { label: () => t("common.status"), title: () => t("leads.changeStatus"), options: () => STATUSES },
  category: { label: () => t("common.category"), title: () => t("leads.changeCategory"), options: () => CATEGORIES },
};

function openQuickFieldModal(ids, field) {
  quickFieldTarget = { ids, field };
  const config = QUICK_FIELD_CONFIG[field];
  document.getElementById("quickfield-modal-title").textContent =
    config.title() + (ids.length > 1 ? ` (${ids.length} leads)` : "");
  document.getElementById("quickfield-label-text").textContent = config.label();
  quickFieldSelect.innerHTML = config.options().map(o => `<option value="${escapeHtml(o)}">${escapeHtml(statusLabel(o))}</option>`).join("");
  if (ids.length === 1) {
    const lead = leads.find(l => l.id === ids[0]);
    if (lead && lead[field]) quickFieldSelect.value = lead[field];
  }
  quickFieldModalBackdrop.classList.add("open");
}
function closeQuickFieldModal() { quickFieldModalBackdrop.classList.remove("open"); }

document.getElementById("quickfield-modal-close").addEventListener("click", closeQuickFieldModal);
document.getElementById("quickfield-btn-cancel").addEventListener("click", closeQuickFieldModal);
quickFieldModalBackdrop.addEventListener("click", e => { if (e.target === quickFieldModalBackdrop) closeQuickFieldModal(); });

quickFieldForm.addEventListener("submit", async e => {
  e.preventDefault();
  const value = quickFieldSelect.value;
  const { ids, field } = quickFieldTarget;
  const touched = [];
  ids.forEach(id => {
    const lead = leads.find(l => l.id === id);
    if (lead) { lead[field] = value; touched.push(lead); }
  });
  renderLeads();
  closeQuickFieldModal();
  await saveLeads(touched);
});

async function toggleLeadActive(lead) {
  lead.active = lead.active === false ? true : false;
  renderLeads();
  await saveLeads([lead]);
}

async function removeLead(id) {
  if (!confirm(t("lead.confirmDelete"))) return false;
  leads = leads.filter(l => l.id !== id);
  selectedLeadIds.delete(id);
  renderLeads();
  await deleteLeadsRemote([id]);
  return true;
}

/* ---- menu de 3 pontinhos (flutuante, fora do overflow do painel) ---- */
function closeRowMenu() {
  if (openRowMenuEl) {
    openRowMenuEl.remove();
    openRowMenuEl = null;
  }
}

function toggleRowMenu(lead, triggerEl) {
  if (openRowMenuEl && openRowMenuEl.dataset.leadId === lead.id) {
    closeRowMenu();
    return;
  }
  closeRowMenu();

  const rect = triggerEl.getBoundingClientRect();
  const menu = document.createElement("div");
  menu.className = "floating-menu";
  menu.dataset.leadId = lead.id;
  menu.style.top = `${rect.bottom + 4}px`;
  menu.style.left = `${Math.max(8, rect.right - 190)}px`;
  const isInactive = lead.active === false;
  menu.innerHTML = `
    <button type="button" class="row-menu-item" data-action="edit">Editar lead</button>
    ${canDirectLeads() ? '<button type="button" class="row-menu-item" data-action="assign">Atribuir consultor</button>' : ""}
    ${canLinkLeads() ? `<button type="button" class="row-menu-item" data-action="link">${lead.grupoId ? "Leads vinculados…" : "Vincular a outro lead…"}</button>` : ""}
    <button type="button" class="row-menu-item" data-action="status">Mudar status</button>
    <button type="button" class="row-menu-item" data-action="temperature">Mudar temperatura</button>
    <button type="button" class="row-menu-item" data-action="category">Mudar categoria</button>
    ${canEditLeadSource() ? '<button type="button" class="row-menu-item" data-action="source">Mudar origem</button>' : ""}
    <button type="button" class="row-menu-item" data-action="email" ${lead.email ? "" : "disabled"}>Enviar e-mail</button>
    ${canAccessView("cotacao") ? '<button type="button" class="row-menu-item" data-action="new-quote">Criar cotação</button>' : ""}
    <button type="button" class="row-menu-item" data-action="quote">${t("lead.viewQuote")}</button>
    <div class="row-menu-divider"></div>
    <button type="button" class="row-menu-item" data-action="toggle-active">${isInactive ? "Reativar lead" : "Desativar lead"}</button>
    <button type="button" class="row-menu-item row-menu-item-danger" data-action="delete">Excluir lead</button>
  `;
  document.body.appendChild(menu);
  openRowMenuEl = menu;

  menu.querySelector('[data-action="edit"]').addEventListener("click", () => {
    closeRowMenu();
    openLeadModal(lead.id);
  });
  menu.querySelector('[data-action="assign"]')?.addEventListener("click", () => {
    closeRowMenu();
    openAssignModal([lead.id]);
  });
  menu.querySelector('[data-action="link"]')?.addEventListener("click", () => {
    closeRowMenu();
    openLinkLeadsModal(lead.id);
  });
  menu.querySelector('[data-action="status"]').addEventListener("click", () => {
    closeRowMenu();
    openQuickFieldModal([lead.id], "status");
  });
  menu.querySelector('[data-action="temperature"]').addEventListener("click", () => {
    closeRowMenu();
    openQuickFieldModal([lead.id], "temperature");
  });
  menu.querySelector('[data-action="category"]').addEventListener("click", () => {
    closeRowMenu();
    openQuickFieldModal([lead.id], "category");
  });
  const sourceBtn = menu.querySelector('[data-action="source"]');
  if (sourceBtn) sourceBtn.addEventListener("click", () => {
    closeRowMenu();
    openQuickFieldModal([lead.id], "source");
  });
  menu.querySelector('[data-action="email"]').addEventListener("click", () => {
    closeRowMenu();
    sendLeadEmail(lead);
  });
  menu.querySelector('[data-action="toggle-active"]').addEventListener("click", () => {
    closeRowMenu();
    toggleLeadActive(lead);
  });
  menu.querySelector('[data-action="delete"]').addEventListener("click", () => {
    closeRowMenu();
    removeLead(lead.id);
  });
  menu.querySelector('[data-action="new-quote"]')?.addEventListener("click", () => {
    closeRowMenu();
    createQuoteForLead(lead);
  });
  menu.querySelector('[data-action="quote"]').addEventListener("click", () => {
    closeRowMenu();
    viewLeadQuotes(lead);
  });
}

document.addEventListener("click", e => {
  if (!openRowMenuEl) return;
  if (e.target.closest(".floating-menu") || e.target.closest(".row-menu-trigger")) return;
  closeRowMenu();
});

function sendLeadEmail(lead) {
  if (!lead.email) {
    alert(t("lead.noEmailRegistered"));
    return;
  }
  window.location.href = `mailto:${lead.email}`;
}

/* abre a tela de nova cotação já com este lead escolhido (dados do estudante e consultor preenchidos) */
function createQuoteForLead(lead) {
  if (!canAccessView("cotacao")) return;
  switchView("cotacao");
  openQuoteBuilder(null);
  document.getElementById("q-lead-id").value = lead.id;
  quoteLeadSearch.value = lead.name;
  quotePullFromLead(lead);
}

function viewLeadQuotes(lead) {
  quotesClientFilter = lead.company || lead.name;
  quotesClientFilterLeadId = lead.id;
  switchView("cotacao");
  openQuoteList();
  renderQuotes();
}

/* ---- atribuir consultor (individual ou em massa) ---- */
const assignModalBackdrop = document.getElementById("assign-modal-backdrop");
const assignForm = document.getElementById("assign-form");
const assignFieldConsultor = document.getElementById("assign-field-consultor");
const assignEachList = document.getElementById("assign-each-list");
let assigningLeadIds = [];
let assigningEach = false;
let assigningEachKind = "lead";

function assignSetMode(each) {
  assigningEach = each;
  assignEachList.style.display = each ? "" : "none";
  document.getElementById("assign-single-field").style.display = each ? "none" : "";
  assignModalBackdrop.querySelector(".modal").classList.toggle("modal-lg", each);
  if (!each) assignEachList.innerHTML = "";
}

/* lista dos leads sem consultor, com um consultor para cada um (faixa da tela App · Acompanhamento) */
function openAssignEachModal(leadIds, kind) {
  if (!canDirectLeads()) return;
  assigningEachKind = kind || "lead";
  assigningLeadIds = leadIds;
  assignSetMode(true);
  const consultants = users.filter(u => isSellRole(u.role) && u.active !== false);
  const options = `<option value="">${escapeHtml(t("appt.noConsultor"))}</option>` + consultants.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join("");
  assignEachList.innerHTML = leadIds.map(id => {
    let lead, origin = "";
    if (assigningEachKind === "form") {
      const sub = formSubmissions.find(x => x.id === id);
      const form = sub && forms.find(f => f.id === sub.formId);
      if (!sub || !form) return "";
      lead = buildLeadFromSubmission(form, sub);
      lead.id = sub.id;
      origin = ` · ${submissionOrigin(form, sub)}`;
    } else {
      lead = leads.find(l => l.id === id);
    }
    if (!lead) return "";
    const contact = [lead.phone, lead.email].filter(Boolean).join(" · ") || t("enr.noContact");
    return `<div class="assign-each-row">
      <div class="assign-each-lead"><strong>${escapeHtml(lead.name)}</strong><small>${escapeHtml(contact + origin)}</small></div>
      <select data-assign-lead="${lead.id}" aria-label="${escapeHtml(lead.name)}">${options}</select>
    </div>`;
  }).join("");
  document.getElementById("assign-modal-title").textContent = t("appt.assignEachTitle").replace("{n}", leadIds.length);
  assignModalBackdrop.classList.add("open");
}

function openAssignModal(leadIds) {
  if (!canDirectLeads()) return;   /* só ADM e Gerente atribuem consultor */
  assigningLeadIds = leadIds;
  assignSetMode(false);
  const consultants = users.filter(u => isSellRole(u.role) && u.active !== false);
  assignFieldConsultor.innerHTML = `<option value="">Sem consultor</option>` + consultants.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join("");

  if (leadIds.length === 1) {
    const lead = leads.find(l => l.id === leadIds[0]);
    assignFieldConsultor.value = (lead && lead.consultorId) || "";
    document.getElementById("assign-modal-title").textContent = "Atribuir consultor";
  } else {
    assignFieldConsultor.value = "";
    document.getElementById("assign-modal-title").textContent = `Atribuir consultor (${leadIds.length} leads)`;
  }

  assignModalBackdrop.classList.add("open");
}

function closeAssignModal() { assignModalBackdrop.classList.remove("open"); }

document.getElementById("assign-modal-close").addEventListener("click", closeAssignModal);
document.getElementById("assign-btn-cancel").addEventListener("click", closeAssignModal);
assignModalBackdrop.addEventListener("click", e => { if (e.target === assignModalBackdrop) closeAssignModal(); });

assignForm.addEventListener("submit", async e => {
  e.preventDefault();
  if (assigningEach && assigningEachKind === "form") {
    /* respostas de formulário: vira lead só quem teve consultor escolhido, com a origem do formulário */
    const picks = [];
    assignEachList.querySelectorAll("select[data-assign-lead]").forEach(sel => { if (sel.value) picks.push({ id: sel.dataset.assignLead, consultorId: sel.value }); });
    if (!picks.length) { closeAssignModal(); return; }
    const submit = assignForm.querySelector("button[type=submit]");
    submit.disabled = true;
    let failed = 0;
    for (const pk of picks) {
      const sub = formSubmissions.find(x => x.id === pk.id);
      const form = sub && forms.find(f => f.id === sub.formId);
      if (!sub || !form) continue;
      const res = await convertSubmissionToLead(pk.id, pk.consultorId, submissionOrigin(form, sub), form);
      if (res && res.failed) failed++;
    }
    submit.disabled = false;
    if (!failed) closeAssignModal();
    renderLeads();
    if (typeof renderFormsList === "function") renderFormsList();
    if (currentView === "formularios" && formResponsesFormId) renderFormResponses();
    return;
  }
  if (assigningEach) {
    /* quem ficou sem escolha não é alterado; se a gravação falhar, a lista continua aberta para tentar de novo */
    const changed = [];
    assignEachList.querySelectorAll("select[data-assign-lead]").forEach(sel => {
      const lead = leads.find(l => l.id === sel.dataset.assignLead);
      if (lead && sel.value) changed.push({ lead, before: lead.consultorId, after: sel.value });
    });
    if (!changed.length) { closeAssignModal(); return; }
    const submit = assignForm.querySelector("button[type=submit]");
    submit.disabled = true;
    changed.forEach(c => { c.lead.consultorId = c.after; });
    const saved = await saveLeads(changed.map(c => c.lead));
    submit.disabled = false;
    if (saved) closeAssignModal();
    else changed.forEach(c => { c.lead.consultorId = c.before; });
    renderLeads();
    return;
  }
  const consultorId = assignFieldConsultor.value || null;
  const reassigned = [];
  assigningLeadIds.forEach(id => {
    const lead = leads.find(l => l.id === id);
    if (lead) { lead.consultorId = consultorId; reassigned.push(lead); }
  });
  renderLeads();
  closeAssignModal();
  refreshStuckLeadsAfterReassign(assigningLeadIds);
  await saveLeads(reassigned);
});

/* ============================================================
   LEADS PARADOS — leads sem avanço (status "Novo") agrupados por
   consultor, com reatribuição em massa (ADM/Gerente).
   ============================================================ */
function leadIsStuck(lead) {
  return lead.active !== false && lead.status === "Novo";
}
function leadStuckDays(lead) {
  return Math.floor((Date.now() - lead.createdAt) / 86400000);
}
function stuckDaysBadgeClass(days) {
  if (days >= 7) return "badge-danger";
  if (days >= 3) return "badge-warn";
  return "badge-good";
}

function getStuckGroups() {
  const stuck = leads.filter(leadIsStuck);
  const byConsultor = new Map();
  stuck.forEach(l => {
    const key = l.consultorId || "";
    if (!byConsultor.has(key)) byConsultor.set(key, []);
    byConsultor.get(key).push(l);
  });
  return Array.from(byConsultor.entries()).map(([consultorId, group]) => {
    const consultant = consultorId ? users.find(u => u.id === consultorId) : null;
    return {
      consultorId: consultorId || null,
      consultorName: consultant ? consultant.name : "Sem consultor",
      leads: group,
      maxDays: Math.max(...group.map(leadStuckDays)),
    };
  }).sort((a, b) => b.leads.length - a.leads.length);
}

function renderStuckOverview() {
  const groups = getStuckGroups();
  const grid = document.getElementById("stuck-cards-grid");
  document.getElementById("stuck-overview-empty").style.display = groups.length === 0 ? "block" : "none";
  grid.innerHTML = groups.map(g => `
    <button type="button" class="stuck-card${g.maxDays >= 7 ? " is-urgent" : ""}" data-consultor="${g.consultorId || ""}">
      <span class="stuck-card-avatar">${PERSON_PHOTO_PLACEHOLDER_SVG}</span>
      <span class="stuck-card-body">
        <span class="stuck-card-name">${escapeHtml(g.consultorName)}</span>
        <span class="stuck-card-sub">${t("stuck.upTo")} ${g.maxDays} ${t("stuck.daysStalled")}</span>
      </span>
      <span class="stuck-card-count-wrap">
        <span class="stuck-card-count">${g.leads.length}</span>
        <span class="stuck-card-count-label">parados</span>
      </span>
      <svg class="stuck-card-chevron" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
    </button>`).join("");

  grid.querySelectorAll(".stuck-card").forEach(card => {
    card.addEventListener("click", () => openStuckDetail(card.dataset.consultor || null));
  });
}

let stuckDetailConsultorId;
let selectedStuckLeadIds = new Set();

function openStuckDetail(consultorId) {
  stuckDetailConsultorId = consultorId;
  selectedStuckLeadIds = new Set();
  document.getElementById("subview-stuck-overview").classList.remove("active");
  document.getElementById("subview-stuck-detalhe").classList.add("active");
  renderStuckDetailTable();
}
function closeStuckDetail() {
  document.getElementById("subview-stuck-detalhe").classList.remove("active");
  document.getElementById("subview-stuck-overview").classList.add("active");
  renderStuckOverview();
}
document.getElementById("stuck-btn-voltar").addEventListener("click", closeStuckDetail);

function renderStuckDetailTable() {
  const group = getStuckGroups().find(g => (g.consultorId || null) === stuckDetailConsultorId);
  const list = group ? groupAdjacent(group.leads.slice().sort((a, b) => leadStuckDays(b) - leadStuckDays(a)), l => l.grupoId) : [];
  const fallbackConsultor = users.find(u => u.id === stuckDetailConsultorId);
  const consultorName = group ? group.consultorName : (fallbackConsultor ? fallbackConsultor.name : "Sem consultor");

  document.getElementById("stuck-detalhe-title").textContent = `Leads parados — ${consultorName}`;
  document.getElementById("stuck-detalhe-empty").style.display = list.length === 0 ? "block" : "none";

  const tbody = document.getElementById("stuck-detalhe-tbody");
  tbody.innerHTML = list.map(l => {
    const days = leadStuckDays(l);
    return `
      <tr ${l.grupoId ? `class="grp-row" style="${grupoStyle(l.grupoId)}"` : ""}>
        <td class="cell-check"><input type="checkbox" class="stuck-row-checkbox" data-id="${l.id}" ${selectedStuckLeadIds.has(l.id) ? "checked" : ""}></td>
        <td class="cell-primary">${leadLink(l.id, l.name)} ${leadGroupChip(l)}</td>
        <td class="cell-muted">${escapeHtml(l.email || l.phone || "—")}</td>
        <td class="cell-muted">${escapeHtml(originText(l) || "—")}</td>
        <td><span class="badge ${TEMPERATURE_BADGE[l.temperature] || "badge-neutral"}">${escapeHtml(statusLabel(l.temperature) || "—")}</span></td>
        <td><span class="badge ${stuckDaysBadgeClass(days)}">${days} dia(s)</span></td>
      </tr>`;
  }).join("");

  tbody.querySelectorAll(".stuck-row-checkbox").forEach(cb => {
    cb.addEventListener("change", e => {
      if (e.target.checked) selectedStuckLeadIds.add(e.target.dataset.id);
      else selectedStuckLeadIds.delete(e.target.dataset.id);
      updateStuckSelectAllState(list);
      updateStuckBulkBar();
    });
  });

  updateStuckSelectAllState(list);
  updateStuckBulkBar();
}

function updateStuckSelectAllState(list) {
  const cb = document.getElementById("stuck-select-all");
  if (!list.length) { cb.checked = false; cb.indeterminate = false; return; }
  const selectedCount = list.filter(l => selectedStuckLeadIds.has(l.id)).length;
  cb.checked = selectedCount === list.length;
  cb.indeterminate = selectedCount > 0 && selectedCount < list.length;
}

document.getElementById("stuck-select-all").addEventListener("change", e => {
  const group = getStuckGroups().find(g => (g.consultorId || null) === stuckDetailConsultorId);
  const list = group ? group.leads : [];
  if (e.target.checked) list.forEach(l => selectedStuckLeadIds.add(l.id));
  else list.forEach(l => selectedStuckLeadIds.delete(l.id));
  renderStuckDetailTable();
});

function updateStuckBulkBar() {
  const bar = document.getElementById("stuck-bulk-bar");
  const count = selectedStuckLeadIds.size;
  document.getElementById("stuck-bulk-count").textContent = `${count} ${t("common.selectedCount")}`;
  bar.style.display = count > 0 ? "flex" : "none";
}

document.getElementById("stuck-bulk-clear").addEventListener("click", () => {
  selectedStuckLeadIds = new Set();
  renderStuckDetailTable();
});

document.getElementById("stuck-btn-reassign").addEventListener("click", () => {
  if (!selectedStuckLeadIds.size) return;
  openAssignModal(Array.from(selectedStuckLeadIds));
});

/* mudar a origem de todos os leads selecionados de uma vez (só ADM/Gerente) */
function stuckEnsureSourceModal() {
  if (document.getElementById("stuck-source-backdrop")) return;
  const wrap = document.createElement("div");
  wrap.innerHTML = `<div class="modal-backdrop" id="stuck-source-backdrop"><div class="modal">
    <div class="modal-header"><h2 id="stuck-source-title">Alterar origem</h2><button class="btn-icon" id="stuck-source-close" type="button">&times;</button></div>
    <form id="stuck-source-form">
      <label><span>Nova origem</span><select id="stuck-source-main" required></select></label>
      <label><span>2ª origem (opcional)</span><select id="stuck-source-second"></select></label>
      <p class="muted-note" id="stuck-source-note"></p>
      <div class="modal-actions"><div class="spacer"></div>
        <button type="button" class="btn btn-ghost" id="stuck-source-cancel">Cancelar</button>
        <button type="submit" class="btn btn-primary" id="stuck-source-save">Aplicar a todos</button></div>
    </form></div></div>`;
  document.body.appendChild(wrap.firstChild);
  const close = () => document.getElementById("stuck-source-backdrop").classList.remove("open");
  ["stuck-source-close", "stuck-source-cancel"].forEach(i => document.getElementById(i).addEventListener("click", close));
  document.getElementById("stuck-source-backdrop").addEventListener("click", e => { if (e.target.id === "stuck-source-backdrop") close(); });
  document.getElementById("stuck-source-form").addEventListener("submit", async e => {
    e.preventDefault();
    if (!canDirectLeads()) return;
    const main = document.getElementById("stuck-source-main").value;
    const second = document.getElementById("stuck-source-second").value;   /* "__keep" mantém, "" limpa */
    const targets = Array.from(selectedStuckLeadIds).map(id => leads.find(l => l.id === id)).filter(Boolean);
    if (!main || !targets.length) return;
    if (!confirm(`Mudar a origem de ${targets.length} lead(s) para "${main}"${second === "__keep" ? "" : (second ? ` + "${second}"` : " (sem 2ª origem)")}?`)) return;
    const btn = document.getElementById("stuck-source-save");
    btn.disabled = true; btn.textContent = "Salvando...";
    const before = targets.map(l => ({ l, source: l.source, source2: l.source2 }));
    targets.forEach(l => { l.source = main; if (second !== "__keep") l.source2 = second || ""; });
    let ok = true;
    for (let i = 0; i < targets.length && ok; i += 200) ok = await saveLeads(targets.slice(i, i + 200));
    btn.disabled = false; btn.textContent = "Aplicar a todos";
    if (!ok) {
      /* desfaz na tela o que não foi gravado: recarrega os valores de antes (o que já foi gravado em lotes anteriores será confirmado na próxima carga) */
      before.forEach(b => { b.l.source = b.source; b.l.source2 = b.source2; });
      renderLeads(); renderStuckDetailTable();
      return;
    }
    close();
    renderLeads();
    if (document.getElementById("subview-stuck-detalhe").classList.contains("active")) renderStuckDetailTable(); else renderStuckOverview();
    if (typeof agendaToast === "function") agendaToast(`Origem alterada em ${targets.length} lead(s)`);
  });
}
document.getElementById("stuck-btn-source").addEventListener("click", () => {
  if (!canDirectLeads() || !selectedStuckLeadIds.size) return;
  stuckEnsureSourceModal();
  const n = selectedStuckLeadIds.size;
  const opts = SOURCES.map(o => `<option value="${escapeHtml(o)}">${escapeHtml(o)}</option>`).join("");
  document.getElementById("stuck-source-main").innerHTML = `<option value="">Escolha a origem…</option>${opts}`;
  document.getElementById("stuck-source-second").innerHTML = `<option value="__keep">Manter como está</option><option value="">Nenhuma</option>${opts}`;
  document.getElementById("stuck-source-title").textContent = `Alterar origem (${n} leads)`;
  document.getElementById("stuck-source-note").textContent = `A nova origem vale para os ${n} leads selecionados.`;
  document.getElementById("stuck-source-backdrop").classList.add("open");
});

/* excluir vários leads parados de uma vez (só ADM/Gerente). Leads que já têm matrícula, contrato, cotação ou venda
   fechada NÃO são excluídos aqui — ficam de fora e o aviso diz quantos. Os cards deles no Pipeline saem junto. */
document.getElementById("stuck-btn-delete").addEventListener("click", async () => {
  if (!canDirectLeads() || !selectedStuckLeadIds.size) return;
  const ids = Array.from(selectedStuckLeadIds);
  const protectedIds = new Set(ids.filter(id =>
    enrollments.some(e => e.leadId === id) || contracts.some(c => c.leadId === id) || quotes.some(q => q.leadId === id) ||
    deals.some(d => d.leadId === id && isWonStage(d.stage))));
  const toDelete = ids.filter(id => !protectedIds.has(id));
  if (!toDelete.length) { alert(t("stuck.deleteAllProtected")); return; }
  let msg = `${t("stuck.confirmDelete1")} ${toDelete.length} ${t("stuck.confirmDelete2")}`;
  if (protectedIds.size) msg += `\n\n${protectedIds.size} ${t("stuck.deleteProtectedNote")}`;
  if (!confirm(msg)) return;
  const btn = document.getElementById("stuck-btn-delete");
  btn.disabled = true;
  /* primeiro os negócios (cards do Pipeline), depois os leads; só mexe na tela se o banco confirmar */
  const d1 = await supabase.from("deals").delete().in("lead_id", toDelete);
  const d2 = d1.error ? d1 : await supabase.from("leads").delete().in("id", toDelete);
  btn.disabled = false;
  if (d2.error) { console.error("Erro ao excluir leads parados:", d2.error); if (d2.error.code !== "VIEW_AS") alert(t("stuck.deleteError")); return; }
  const gone = new Set(toDelete);
  leads = leads.filter(l => !gone.has(l.id));
  deals = deals.filter(d => !gone.has(d.leadId));
  toDelete.forEach(id => selectedStuckLeadIds.delete(id));
  renderLeads(); renderBoard();
  if (document.getElementById("subview-stuck-detalhe").classList.contains("active")) renderStuckDetailTable(); else renderStuckOverview();
  if (typeof agendaToast === "function") agendaToast(`${toDelete.length} ${t("stuck.deletedToast")}`);
});

/* depois de reatribuir (pelo modal padrão de "Atribuir consultor"),
   atualiza a tela de Leads Parados se ela estiver aberta na hora */
function refreshStuckLeadsAfterReassign(reassignedIds) {
  if (!document.getElementById("view-leadsparados").classList.contains("active")) return;
  reassignedIds.forEach(id => selectedStuckLeadIds.delete(id));
  if (document.getElementById("subview-stuck-detalhe").classList.contains("active")) {
    renderStuckDetailTable();
  } else {
    renderStuckOverview();
  }
}

/* ---- modal de lead (criar/editar) ---- */
function openLeadModal(id) {
  leadForm.reset();
  const existingLead = id ? leads.find(l => l.id === id) : null;
  renderLeadFormOptions(existingLead ? existingLead.source : null, existingLead ? existingLead.source2 : null);
  renderLeadCountryOptions(document.getElementById("lead-field-country"));
  if (id) {
    const lead = existingLead;
    document.getElementById("lead-modal-title").textContent = t("lead.editTitle");
    document.getElementById("lead-id").value = lead.id;
    document.getElementById("lead-field-name").value = lead.name;
    document.getElementById("lead-field-country").value = lead.countryCode || "BR";
    document.getElementById("lead-field-phone").value = [lead.phoneDdd, lead.phoneNumber].filter(Boolean).join(" ");
    document.getElementById("lead-field-email").value = lead.email || "";
    document.getElementById("lead-field-category").value = lead.category || "Outro";
    document.getElementById("lead-field-source").value = lead.source || "Indicação";
    document.getElementById("lead-field-source2").value = lead.source2 || "";
    document.getElementById("lead-field-temperature").value = lead.temperature || "";
    document.getElementById("lead-field-status").value = lead.status || "Novo";
    document.getElementById("lead-field-notes").value = lead.notes || "";
    document.getElementById("lead-field-pretende-vir").value = lead.pretendeVir || "";
    document.getElementById("lead-field-como-conheceu").value = lead.comoConheceu || "";
    document.getElementById("lead-field-active").checked = lead.active !== false;
    leadBtnDelete.style.display = "inline-block";
    const referredLead = lead.referredByLeadId ? leads.find(l => l.id === lead.referredByLeadId) : null;
    document.getElementById("lead-field-referred-by").value = lead.referredByLeadId || "";
    document.getElementById("lead-referred-search").value = referredLead ? referredLead.name : "";
  } else {
    document.getElementById("lead-modal-title").textContent = t("lead.newTitle");
    document.getElementById("lead-id").value = "";
    document.getElementById("lead-field-country").value = "BR";
    document.getElementById("lead-field-category").value = "Outro";
    document.getElementById("lead-field-source").value = "Indicação";
    document.getElementById("lead-field-source2").value = "";
    document.getElementById("lead-field-temperature").value = "";
    document.getElementById("lead-field-active").checked = true;
    document.getElementById("lead-field-referred-by").value = "";
    document.getElementById("lead-referred-search").value = "";
    leadBtnDelete.style.display = "none";
  }

  /* consultor: ADM/Gerente já atribuem na criação (vazio = rodízio automático) */
  const consultorSel = document.getElementById("lead-field-consultor");
  consultorSel.innerHTML = `<option value="">${escapeHtml(t("lead.consultorAuto"))}</option>` + users
    .filter(u => isSellRole(u.role) && u.active !== false).sort((a, b) => a.name.localeCompare(b.name))
    .map(u => `<option value="${u.id}">${escapeHtml(u.name)}</option>`).join("");
  consultorSel.value = existingLead && existingLead.consultorId ? existingLead.consultorId : "";
  document.getElementById("lead-consultor-wrap").style.display = isOwnLeadsOnly() ? "none" : "";

  /* origem só pode ser alterada por ADM/Gerente depois que o lead já
     existe — na criação, qualquer função pode escolher a origem */
  const sourceField = document.getElementById("lead-field-source");
  const sourceLocked = !!id && !canEditLeadSource();
  sourceField.disabled = sourceLocked;
  sourceField.title = sourceLocked ? t("lead.sourceLockedHint") : "";
  const source2Field = document.getElementById("lead-field-source2");
  source2Field.disabled = sourceLocked;
  source2Field.title = sourceLocked ? t("lead.sourceLockedHint") : "";

  apptSetupLeadActivity(id || null);
  leadModalBackdrop.classList.add("open");
  document.getElementById("lead-field-name").focus();
}

function closeLeadModal() { leadModalBackdrop.classList.remove("open"); }

document.getElementById("btn-new-lead").addEventListener("click", () => openLeadModal(null));
document.getElementById("lead-modal-close").addEventListener("click", closeLeadModal);
document.getElementById("lead-btn-cancel").addEventListener("click", closeLeadModal);
leadModalBackdrop.addEventListener("click", e => { if (e.target === leadModalBackdrop) closeLeadModal(); });

/* ---- busca de lead pra "Indicado por" (mesmo padrão da busca de lead em Matrículas) ---- */
const leadReferredSearch = document.getElementById("lead-referred-search");
const leadReferredResults = document.getElementById("lead-referred-results");
const leadFieldReferredBy = document.getElementById("lead-field-referred-by");

function renderLeadReferredResults(query) {
  const q = query.trim().toLowerCase();
  if (!q) { leadReferredResults.classList.remove("open"); leadReferredResults.innerHTML = ""; return; }
  const currentId = document.getElementById("lead-id").value;
  const matches = leads.filter(l =>
    l.id !== currentId && ((l.name && l.name.toLowerCase().includes(q)) || (l.email && l.email.toLowerCase().includes(q)))
  ).slice(0, 8);
  leadReferredResults.innerHTML = matches.length
    ? matches.map(l => `
      <div class="enr-lead-result-item" data-id="${l.id}">
        <div>${escapeHtml(l.name)}</div>
        <div class="sub">${escapeHtml(l.email || l.phone || t("enr.noContact"))}</div>
      </div>`).join("")
    : `<div class="enr-lead-result-empty">${t("enr.noLeadFound")}</div>`;
  leadReferredResults.classList.add("open");
}
leadReferredSearch.addEventListener("input", () => {
  leadFieldReferredBy.value = "";
  renderLeadReferredResults(leadReferredSearch.value);
});
leadReferredSearch.addEventListener("focus", () => {
  if (leadReferredSearch.value.trim()) renderLeadReferredResults(leadReferredSearch.value);
});
leadReferredSearch.addEventListener("blur", () => {
  setTimeout(() => leadReferredResults.classList.remove("open"), 150);
});
leadReferredResults.addEventListener("mousedown", e => {
  const item = e.target.closest(".enr-lead-result-item[data-id]");
  if (!item) return;
  const lead = leads.find(l => l.id === item.dataset.id);
  if (!lead) return;
  leadFieldReferredBy.value = lead.id;
  leadReferredSearch.value = lead.name;
  leadReferredResults.classList.remove("open");
});

leadForm.addEventListener("submit", async e => {
  e.preventDefault();
  const id = document.getElementById("lead-id").value;
  const countryCode = document.getElementById("lead-field-country").value;
  /* campo único "DDD + número": separa o DDD (2 dígitos; 3 em EUA/Canadá) do restante */
  const phoneField = document.getElementById("lead-field-phone");
  let digits = phoneField.value.replace(/\D/g, "");
  if (countryCode === "BR" && digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) digits = digits.slice(2);
  const dddLen = (countryCode === "US" || countryCode === "CA") ? 3 : 2;
  const phoneDdd = digits.slice(0, dddLen);
  const phoneNumber = digits.slice(dddLen);
  const phoneInvalido = digits.length < dddLen + 6;
  phoneField.classList.toggle("err", phoneInvalido);
  if (phoneInvalido) {
    alert(t("lead.fillPhoneForWhatsapp"));
    phoneField.focus();
    return;
  }

  const data = {
    name: document.getElementById("lead-field-name").value.trim(),
    countryCode, phoneDdd, phoneNumber,
    phone: `(${phoneDdd}) ${phoneNumber}`,
    email: document.getElementById("lead-field-email").value.trim(),
    category: document.getElementById("lead-field-category").value,
    source: document.getElementById("lead-field-source").value,
    source2: (document.getElementById("lead-field-source2").value === document.getElementById("lead-field-source").value) ? "" : document.getElementById("lead-field-source2").value,
    temperature: document.getElementById("lead-field-temperature").value,
    status: document.getElementById("lead-field-status").value,
    notes: document.getElementById("lead-field-notes").value.trim(),
    pretendeVir: document.getElementById("lead-field-pretende-vir").value.trim(),
    comoConheceu: document.getElementById("lead-field-como-conheceu").value.trim(),
    active: document.getElementById("lead-field-active").checked,
    referredByLeadId: document.getElementById("lead-field-referred-by").value || null,
  };

  if (data.email && leads.some(l => l.id !== id && l.email && l.email.toLowerCase() === data.email.toLowerCase())) {
    alert(`${t("lead.emailAlreadyExists")} "${data.email}".`);
    return;
  }

  /* telefone repetido: só barra lead novo ou telefone alterado (leads
     antigos que já repetiam continuam editáveis) */
  const original = id ? leads.find(l => l.id === id) : null;
  if (!original || leadPhoneKey(original) !== leadPhoneKey(data)) {
    const phoneDup = findLeadWithSamePhone(data, id || null);
    if (phoneDup) {
      alert(`${t("lead.phoneAlreadyExists")} ${phoneDup.name}.`);
      return;
    }
  }

  const chosenConsultor = document.getElementById("lead-field-consultor").value || null;
  let newLead = null;
  if (id) {
    const target = leads.find(l => l.id === id);
    Object.assign(target, data);
    if (!isOwnLeadsOnly()) target.consultorId = chosenConsultor;
  } else {
    const consultorId = isOwnLeadsOnly() ? session.id : chosenConsultor;
    newLead = { id: uid(), ...data, company: "", consultorId, createdAt: Date.now() };
    leads.push(newLead);
  }
  renderLeads();
  closeLeadModal();
  const saved = await saveLeads(newLead ? [newLead] : [leads.find(l => l.id === id)]);
  if (!saved) {
    /* não gravou: o lead novo não pode ficar na lista como se tivesse sido salvo */
    if (newLead) { leads = leads.filter(l => l.id !== newLead.id); renderLeads(); }
    return;
  }

  if (newLead) {
    const newDeal = createDealForLead(newLead);
    renderBoard();
    await saveDeals(newDeal ? [newDeal] : []);
    await maybeAssignRotation(newLead);
  }
});

leadBtnDelete.addEventListener("click", async () => {
  const id = document.getElementById("lead-id").value;
  if (id && await removeLead(id)) closeLeadModal();
});

/* ---- atualização automática: leads e negócios que chegam por fora (App
   Intercâmbio, formulário, outro consultor) aparecem sem recarregar a página.
   Só roda com a aba visível e sem modal aberto ou card sendo arrastado, para
   não atropelar o que a pessoa está fazendo ---- */
const AUTO_REFRESH_MS = 30000;
let autoRefreshBusy = false;
async function refreshLeadsAndDeals() {
  if (autoRefreshBusy || document.hidden) return;
  if (document.querySelector(".modal-backdrop.open, .card.dragging")) return;
  autoRefreshBusy = true;
  try {
    const [freshLeads, freshDeals, freshAgenda, freshSubs] = await Promise.all([loadLeads(), loadDeals(), loadAgendaItems(), canDirectLeads() ? loadFormSubmissions() : Promise.resolve(null)]);
    /* erro de rede devolve [] — não troca a tela por uma lista vazia */
    if (!freshLeads.length && leads.length) return;
    if (document.querySelector(".modal-backdrop.open, .card.dragging")) return;
    const before = new Set(getUnassignedAppLeads().map(l => l.id));
    const beforeSubs = new Set(getPendingSubmissions().map(x => x.id));
    leads = freshLeads;
    if (freshSubs && (freshSubs.length || !formSubmissions.length)) formSubmissions = freshSubs;
    const arrivedSubs = freshSubs ? getPendingSubmissions().filter(x => !beforeSubs.has(x.id)) : [];
    deals = freshDeals;
    agendaItems = freshAgenda;
    const arrived = canDirectLeads() ? getUnassignedAppLeads().filter(l => !before.has(l.id)) : [];
    renderBoard();
    renderLeads();
    renderDashCalendar();
    renderDashAgendaDay();
    if (currentView === "agenda" && typeof renderAgendaScreen === "function") renderAgendaScreen();
    const dash = document.getElementById("view-dashboard");
    if (dash && dash.classList.contains("active")) renderDashboardView();
    if (arrived.length) showUnassignedToast(arrived);
    else if (arrivedSubs.length) showUnassignedToast(arrivedSubs.map(x => { const f = forms.find(ff => ff.id === x.formId); return { id: x.id, name: buildLeadFromSubmission(f, x).name }; }), "form");
  } catch (err) {
    console.error("Erro ao atualizar leads/pipeline:", err);
  } finally {
    autoRefreshBusy = false;
  }
}
function startAutoRefreshLeadsDeals() {
  setInterval(refreshLeadsAndDeals, AUTO_REFRESH_MS);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshLeadsAndDeals(); });
}

/* ============================================================
   IMPORTAR LEADS VIA CSV
   ============================================================ */
const IMPORT_FIELDS = [
  { key: "name", label: "Nome" },
  { key: "phone", label: "Telefone" },
  { key: "email", label: "E-mail" },
  { key: "category", label: "Categoria" },
  { key: "source", label: "Origem" },
  { key: "temperature", label: "Temperatura" },
  { key: "status", label: "Status" },
  { key: "entryDate", label: "Data de entrada" },
  { key: "pretendeVir", label: "Quando pretende vir?" },
  { key: "consultor", label: "Consultor" },
  /* respostas do formulário/pesquisa: não têm campo próprio no lead, então entram nas Notas */
  { key: "noteCompanion", label: "Vem sozinho(a) ou acompanhado(a)? (vai p/ Notas)", noteLabel: "Vem sozinho(a) ou acompanhado(a)" },
  { key: "noteSchool", label: "Qual escola gostaria de estudar? (vai p/ Notas)", noteLabel: "Escola de interesse" },
  { key: "noteHowFound", label: "Como chegou até nós? (vai p/ Notas)", noteLabel: "Como chegou até nós" },
  { key: "noteChildren", label: "Tem filhos? (vai p/ Notas)", noteLabel: "Tem filhos" },
  { key: "noteJob", label: "Profissão no Brasil (vai p/ Notas)", noteLabel: "Profissão no Brasil" },
];

const IMPORT_FIELD_GUESSES = {
  name: ["nome", "name", "cliente", "aluno", "estudante"],
  phone: ["telefone", "phone", "celular", "whatsapp", "fone", "contato"],
  email: ["email", "e-mail", "mail"],
  category: ["categoria", "category", "programa", "interesse"],
  source: ["origem", "source", "canal"],
  temperature: ["temperatura", "temperature"],
  status: ["status", "etapa", "estagio"],
  entryDate: ["data de entrada", "data entrada", "entrada", "data de cadastro", "data cadastro", "cadastro", "data de criacao", "criado em", "criacao", "created", "data do lead"],
  consultor: ["consultor", "responsavel", "vendedor", "owner"],
  pretendeVir: ["quando pretende", "pretende vir", "quando vai", "quando quer"],
  noteCompanion: ["sozinho", "acompanhado"],
  noteSchool: ["qual escola", "escola voce", "escola gostaria", "escola de interesse"],
  noteHowFound: ["como voce chegou", "como chegou", "chegou ate", "como conheceu"],
  noteChildren: ["filhos", "tem filho"],
  noteJob: ["profissao", "ocupacao", "trabalha com"],
};

function normalizeImportStr(s) {
  return (s == null ? "" : String(s)).trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

function guessImportField(header) {
  const h = normalizeImportStr(header);
  if (h === "data" || h === "date") return "entryDate";
  return Object.keys(IMPORT_FIELD_GUESSES).find(key => IMPORT_FIELD_GUESSES[key].some(k => h.includes(k))) || "";
}

/* "06/10/2026", "06/10/26 14:30", "06-10-2026", "2026-10-06", "2026-10-06T14:30:00" -> timestamp (ou null) */
function parseImportDate(raw) {
  const str = String(raw || "").trim();
  if (!str) return null;
  let y, mo, d, hh = 0, mi = 0, ss = 0, m;
  if ((m = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/))) {
    [y, mo, d] = [+m[1], +m[2], +m[3]]; hh = +(m[4] || 0); mi = +(m[5] || 0); ss = +(m[6] || 0);
  } else if ((m = str.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4}|\d{2})(?!\d)(?:[,\sT]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/))) {
    [d, mo, y] = [+m[1], +m[2], +m[3]]; if (y < 100) y += 2000;
    hh = +(m[4] || 0); mi = +(m[5] || 0); ss = +(m[6] || 0);
  } else return null;
  const dt = new Date(y, mo - 1, d, hh, mi, ss);
  if (isNaN(dt) || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;   /* 31/02 etc. */
  return dt.getTime();
}

function parseCSV(text) {
  const firstLine = text.slice(0, text.search(/\r?\n/) > -1 ? text.search(/\r?\n/) : text.length);
  const delimiter = (firstLine.split(";").length > firstLine.split(",").length) ? ";" : ",";

  const rows = [];
  let row = [], field = "", inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += c;
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === delimiter) {
      row.push(field); field = "";
    } else if (c === "\n") {
      row.push(field); rows.push(row); row = []; field = "";
    } else if (c === "\r") {
      /* ignora — \r\n tratado pelo \n */
    } else {
      field += c;
    }
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows
    .map(r => r.map(f => f.trim()))
    .filter(r => r.some(f => f !== ""));
}

function matchEnum(value, options, fallback) {
  const v = normalizeImportStr(value);
  if (!v) return fallback;
  const exact = options.find(o => normalizeImportStr(o) === v);
  if (exact) return exact;
  const partial = options.find(o => normalizeImportStr(o).includes(v) || v.includes(normalizeImportStr(o)));
  return partial || fallback;
}

let importHeaders = [];
let importRows = [];

const importModalBackdrop = document.getElementById("import-modal-backdrop");
const importFileInput = document.getElementById("import-file-input");
const importMappingTbody = document.getElementById("import-mapping-tbody");

document.getElementById("btn-import-leads").addEventListener("click", () => importFileInput.click());

importFileInput.addEventListener("change", () => {
  const file = importFileInput.files[0];
  importFileInput.value = "";
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const parsed = parseCSV(String(reader.result || ""));
    if (parsed.length < 2) {
      alert(t("import.noRowsFound"));
      return;
    }
    importHeaders = parsed[0];
    importRows = parsed.slice(1);
    openImportModal();
  };
  reader.onerror = () => alert(t("import.cantReadFile"));
  reader.readAsText(file, "UTF-8");
});

function openImportModal() {
  document.getElementById("import-summary").textContent =
    `${importRows.length} linha(s) encontrada(s) em ${importHeaders.length} coluna(s). Confira o mapeamento antes de importar.`;

  importMappingTbody.innerHTML = importHeaders.map((h, i) => {
    const sample = (importRows[0] && importRows[0][i]) || "";
    const guess = guessImportField(h);
    const options = `<option value="">${t("import.dontImport")}</option>` +
      IMPORT_FIELDS.map(f => `<option value="${f.key}"${f.key === guess ? " selected" : ""}>${f.label}</option>`).join("");
    return `
      <tr>
        <td class="cell-primary">${escapeHtml(h || `Coluna ${i + 1}`)}</td>
        <td class="cell-muted">${escapeHtml(sample)}</td>
        <td><select data-col="${i}">${options}</select></td>
      </tr>`;
  }).join("");

  importModalBackdrop.classList.add("open");
}

function closeImportModal() { importModalBackdrop.classList.remove("open"); }
document.getElementById("import-modal-close").addEventListener("click", closeImportModal);
document.getElementById("import-btn-cancel").addEventListener("click", closeImportModal);
importModalBackdrop.addEventListener("click", e => { if (e.target === importModalBackdrop) closeImportModal(); });

document.getElementById("import-btn-confirm").addEventListener("click", async () => {
  const mapping = {};
  importMappingTbody.querySelectorAll("select").forEach(sel => {
    if (sel.value) mapping[sel.value] = parseInt(sel.dataset.col, 10);
  });

  if (mapping.name === undefined) {
    alert('Mapeie ao menos a coluna "Nome" para importar.');
    return;
  }

  const now = Date.now();
  let imported = 0, skipped = 0, skippedDuplicates = 0;
  const importedLeads = [];
  const seenEmails = new Set(leads.filter(l => l.email).map(l => l.email.toLowerCase()));
  const seenPhones = new Set(leads.map(leadPhoneKey).filter(Boolean));

  importRows.forEach(row => {
    const get = key => mapping[key] !== undefined ? (row[mapping[key]] || "").trim() : "";
    const name = get("name");
    if (!name) { skipped++; return; }

    const email = get("email");
    if (email && seenEmails.has(email.toLowerCase())) { skippedDuplicates++; return; }

    let consultorId = null;
    const consultorRaw = get("consultor");
    if (consultorRaw) {
      const match = users.find(u => isSellRole(u.role) &&
        (normalizeImportStr(u.name) === normalizeImportStr(consultorRaw) || normalizeImportStr(u.email) === normalizeImportStr(consultorRaw)));
      if (match) consultorId = match.id;
    }
    if (!consultorId && isOwnLeadsOnly()) consultorId = session.id;

    const importedPhone = get("phone");
    const { ddd: importedDdd, number: importedNumber } = splitBrazilianPhone(importedPhone);

    const newLead = {
      id: uid(),
      name,
      company: "",
      pretendeVir: get("pretendeVir"),
      notes: IMPORT_FIELDS.filter(f => f.noteLabel).map(f => get(f.key) ? `${f.noteLabel}: ${get(f.key)}` : "").filter(Boolean).join("\n"),
      phone: importedPhone,
      countryCode: "BR", phoneDdd: importedDdd, phoneNumber: importedNumber,
      email,
      category: matchEnum(get("category"), CATEGORIES, "Outro"),
      source: matchEnum(get("source"), SOURCES, "Outro"),
      temperature: matchEnum(get("temperature"), TEMPERATURES, ""),
      status: matchEnum(get("status"), ["Novo", "Em contato", "Qualificado", "Venda realizada", "Descartado"], "Novo"),
      consultorId,
      active: true,
      /* data de entrada da planilha (se vier e for válida e não for do futuro); senão, hoje */
      createdAt: (() => { const ts = parseImportDate(get("entryDate")); return ts && ts <= now ? ts : now; })(),
    };
    const phoneKey = leadPhoneKey(newLead);
    if (phoneKey && seenPhones.has(phoneKey)) { skippedDuplicates++; return; }
    if (email) seenEmails.add(email.toLowerCase());
    if (phoneKey) seenPhones.add(phoneKey);
    leads.push(newLead);
    importedLeads.push(newLead);
    imported++;
  });

  renderLeads();
  closeImportModal();
  alert(`${t("import.completed1")} ${imported} ${t("import.completed2")}`
    + `${skipped ? `, ${skipped} ${t("import.skippedNoName")}` : ""}`
    + `${skippedDuplicates ? `, ${skippedDuplicates} ${t("import.skippedDuplicates")}` : ""}.`);
  await saveLeads(importedLeads);

  if (importedLeads.length) {
    const newDeals = importedLeads.map(l => createDealForLead(l)).filter(Boolean);
    renderBoard();
    await saveDeals(newDeals);
    for (const l of importedLeads) await maybeAssignRotation(l);
  }
});

/* ============================================================
   GERENCIAR ORIGENS DE LEADS
   ============================================================ */
const sourcesModalBackdrop = document.getElementById("sources-modal-backdrop");
const sourcesListEl = document.getElementById("sources-list");
const sourcesNewInput = document.getElementById("sources-new-input");

function sourceUsageCount(name) {
  return leads.filter(l => l.source === name || l.source2 === name).length;
}

function renderSourcesList() {
  sourcesListEl.innerHTML = SOURCES.map((s, i) => {
    const cfg = sourceInfluencerConfig[s] || { isInfluencer: false, commissionPct: 0, mode: "percentage", fixedAm: 0, fixedPm: 0 };
    const isFixed = cfg.mode === "fixed_turno";
    return `
    <div class="source-row">
      <input type="text" value="${escapeHtml(s)}" data-index="${i}">
      <span class="source-usage">${sourceUsageCount(s)} lead(s)</span>
      <label class="checkbox-label source-influencer-toggle">
        <input type="checkbox" class="source-influencer-checkbox" data-name="${escapeHtml(s)}" ${cfg.isInfluencer ? "checked" : ""}>
        <span>${t("leads.sourceIsInfluencer")}</span>
      </label>
      <select class="source-influencer-mode" data-name="${escapeHtml(s)}" style="${cfg.isInfluencer ? "" : "display:none;"}">
        <option value="percentage" ${!isFixed ? "selected" : ""}>${t("leads.commissionModePct")}</option>
        <option value="fixed_turno" ${isFixed ? "selected" : ""}>${t("leads.commissionModeFixedTurno")}</option>
      </select>
      <input type="number" class="source-influencer-pct" data-name="${escapeHtml(s)}" min="0" max="100" step="0.5"
        value="${cfg.commissionPct}" title="${t("leads.influencerCommissionPct")}" style="${cfg.isInfluencer && !isFixed ? "" : "display:none;"}">
      <span class="source-influencer-turno-fields" style="${cfg.isInfluencer && isFixed ? "display:inline-flex;" : "display:none;"}">
        <input type="number" class="source-influencer-fixed-am" data-name="${escapeHtml(s)}" min="0" step="0.01"
          value="${cfg.fixedAm}" title="${t("leads.commissionFixedAm")}" placeholder="${t("leads.commissionFixedAm")}">
        <input type="number" class="source-influencer-fixed-pm" data-name="${escapeHtml(s)}" min="0" step="0.01"
          value="${cfg.fixedPm}" title="${t("leads.commissionFixedPm")}" placeholder="${t("leads.commissionFixedPm")}">
      </span>
      <button type="button" class="btn btn-icon" data-act="del" data-index="${i}" title="${t("leads.deleteSource")}">&times;</button>
    </div>`;
  }).join("");
}

function openSourcesModal() {
  renderSourcesList();
  sourcesNewInput.value = "";
  sourcesModalBackdrop.classList.add("open");
}
function closeSourcesModal() { sourcesModalBackdrop.classList.remove("open"); }

document.getElementById("btn-manage-sources").addEventListener("click", openSourcesModal);
document.getElementById("sources-modal-close").addEventListener("click", closeSourcesModal);
document.getElementById("sources-btn-done").addEventListener("click", closeSourcesModal);
sourcesModalBackdrop.addEventListener("click", e => { if (e.target === sourcesModalBackdrop) closeSourcesModal(); });

sourcesListEl.addEventListener("change", async e => {
  const input = e.target.closest('input[type="text"]');
  if (!input) return;
  const index = parseInt(input.dataset.index, 10);
  const oldName = SOURCES[index];
  const newName = input.value.trim();

  if (!newName) { input.value = oldName; return; }
  const duplicate = SOURCES.some((s, i) => i !== index && s.toLowerCase() === newName.toLowerCase());
  if (duplicate) {
    alert(t("leads.duplicateSourceName"));
    input.value = oldName;
    return;
  }
  if (newName === oldName) return;

  SOURCES[index] = newName;
  const renamedLeads = leads.filter(l => l.source === oldName || l.source2 === oldName);
  leads.forEach(l => { if (l.source === oldName) l.source = newName; if (l.source2 === oldName) l.source2 = newName; });
  if (sourceInfluencerConfig[oldName]) {
    sourceInfluencerConfig[newName] = sourceInfluencerConfig[oldName];
    delete sourceInfluencerConfig[oldName];
  }
  renderSourcesList();
  renderLeadFilterOptions();
  renderLeads();
  await renameSourceRemote(oldName, newName);
  await saveLeads(renamedLeads);
});

sourcesListEl.addEventListener("click", async e => {
  const btn = e.target.closest('button[data-act="del"]');
  if (!btn) return;
  const index = parseInt(btn.dataset.index, 10);
  const name = SOURCES[index];
  if (SOURCES.length === 1) {
    alert(t("leads.keepAtLeastOneSource"));
    return;
  }
  const count = sourceUsageCount(name);
  const msg = count > 0
    ? `${t("leads.confirmDeleteSource1")} "${name}"? ${count} ${t("leads.confirmDeleteSource2")} "${name}" ${t("leads.confirmDeleteSource3")}`
    : `${t("leads.confirmDeleteSource1")} "${name}"?`;
  if (!confirm(msg)) return;
  SOURCES.splice(index, 1);
  delete sourceInfluencerConfig[name];
  renderSourcesList();
  renderLeadFilterOptions();
  await deleteSourceRemote(name);
});

sourcesListEl.addEventListener("change", async e => {
  const cb = e.target.closest(".source-influencer-checkbox");
  const modeSel = e.target.closest(".source-influencer-mode");
  const pctInput = e.target.closest(".source-influencer-pct");
  const fixedAmInput = e.target.closest(".source-influencer-fixed-am");
  const fixedPmInput = e.target.closest(".source-influencer-fixed-pm");
  const control = cb || modeSel || pctInput || fixedAmInput || fixedPmInput;
  if (!control) return;
  const name = control.dataset.name;
  const cfg = sourceInfluencerConfig[name] || { isInfluencer: false, commissionPct: 0, mode: "percentage", fixedAm: 0, fixedPm: 0 };
  if (cb) cfg.isInfluencer = cb.checked;
  if (modeSel) cfg.mode = modeSel.value;
  if (pctInput) cfg.commissionPct = Math.max(0, Math.min(100, parseFloat(pctInput.value) || 0));
  if (fixedAmInput) cfg.fixedAm = Math.max(0, parseFloat(fixedAmInput.value) || 0);
  if (fixedPmInput) cfg.fixedPm = Math.max(0, parseFloat(fixedPmInput.value) || 0);
  sourceInfluencerConfig[name] = cfg;
  renderSourcesList();
  await updateSourceInfluencerRemote(name, cfg);
});

async function addNewSource() {
  const name = sourcesNewInput.value.trim();
  if (!name) return;
  const duplicate = SOURCES.some(s => s.toLowerCase() === name.toLowerCase());
  if (duplicate) {
    alert(t("leads.duplicateSourceName"));
    return;
  }
  SOURCES.push(name);
  sourcesNewInput.value = "";
  renderSourcesList();
  renderLeadFilterOptions();
  sourcesNewInput.focus();
  await addSourceRemote(name);
}
document.getElementById("sources-add-btn").addEventListener("click", addNewSource);
sourcesNewInput.addEventListener("keydown", e => {
  if (e.key === "Enter") { e.preventDefault(); addNewSource(); }
});

/* ---- modal: rodízio de leads (ADM) ---- */
const rotationModalBackdrop = document.getElementById("rotation-modal-backdrop");
const rotationMembersListEl = document.getElementById("rotation-members-list");
let rotationDraftMemberIds = [];

function renderRotationMembersList() {
  const consultants = users.filter(u => isSellRole(u.role) && u.active !== false).slice().sort((a, b) => a.name.localeCompare(b.name));
  if (!consultants.length) {
    rotationMembersListEl.innerHTML = `<p class="muted-note">${t("leads.rotationNoConsultants")}</p>`;
    return;
  }
  rotationMembersListEl.innerHTML = consultants.map(c => `
    <label class="checkbox-label">
      <input type="checkbox" class="rotation-member-checkbox" data-id="${c.id}" ${rotationDraftMemberIds.includes(c.id) ? "checked" : ""}>
      <span>${escapeHtml(c.name)}</span>
    </label>`).join("");
}

function openRotationModal() {
  document.getElementById("rotation-field-enabled").checked = rotationSettings.enabled;
  document.getElementById("rotation-field-timeout").value = rotationSettings.timeoutHours;
  rotationDraftMemberIds = rotationSettings.memberUserIds.slice();
  renderRotationMembersList();
  rotationModalBackdrop.classList.add("open");
}
function closeRotationModal() { rotationModalBackdrop.classList.remove("open"); }

document.getElementById("btn-manage-rotation").addEventListener("click", openRotationModal);
document.getElementById("rotation-modal-close").addEventListener("click", closeRotationModal);
document.getElementById("rotation-btn-cancel").addEventListener("click", closeRotationModal);
rotationModalBackdrop.addEventListener("click", e => { if (e.target === rotationModalBackdrop) closeRotationModal(); });

rotationMembersListEl.addEventListener("change", e => {
  const cb = e.target.closest(".rotation-member-checkbox");
  if (!cb) return;
  const id = cb.dataset.id;
  if (cb.checked) {
    if (!rotationDraftMemberIds.includes(id)) rotationDraftMemberIds.push(id);
  } else {
    rotationDraftMemberIds = rotationDraftMemberIds.filter(x => x !== id);
  }
});

document.getElementById("rotation-btn-save").addEventListener("click", async () => {
  const enabled = document.getElementById("rotation-field-enabled").checked;
  const timeoutHours = Math.max(1, parseFloat(document.getElementById("rotation-field-timeout").value) || 24);
  if (enabled && rotationDraftMemberIds.length === 0) {
    alert(t("leads.rotationNeedMemberError"));
    return;
  }
  rotationSettings = { enabled, timeoutHours, memberUserIds: rotationDraftMemberIds.slice() };
  const ok = await saveRotationSettingsRemote(rotationSettings);
  if (!ok) { alert(t("leads.rotationSaveError")); return; }
  closeRotationModal();
});

/* ---- vincular leads (casal/família): modal aberto pelo menu ⋮ do lead e pela ficha ---- */
function canLinkLeads() { return !!session && session.role !== "Influencer" && canAccessView("leads"); }
const lkBackdrop = document.getElementById("lk-modal-backdrop");
let lkLeadId = null;
function lkRefreshScreens() {
  renderLeads();
  renderBoard();
  if (document.getElementById("subview-stuck-detalhe").classList.contains("active")) renderStuckDetailTable();
  const fb = document.getElementById("ficha-backdrop");
  if (fb && fb.classList.contains("open") && typeof fichaLoad === "function") { fichaJson = ""; fichaLoad(); }
}
function lkRender() {
  const lead = leads.find(l => l.id === lkLeadId);
  if (!lead) return;
  document.getElementById("lk-lead-name").textContent = lead.name;
  const mates = leadGroupMates(lead);
  const box = document.getElementById("lk-current");
  box.innerHTML = mates.length
    ? `<div class="lk-mates">${mates.map(m => `<span class="grp-chip" style="${grupoStyle(lead.grupoId)}">🔗 ${escapeHtml(m.name)}</span>`).join("")}</div>
       <button type="button" class="btn btn-ghost btn-sm" id="lk-btn-unlink">Desvincular ${escapeHtml(firstNameOf(lead.name) || lead.name)}</button>`
    : `<span class="muted-note">Este lead ainda não está vinculado a ninguém.</span>`;
  const un = document.getElementById("lk-btn-unlink");
  if (un) un.addEventListener("click", lkUnlink);
  lkRenderResults();
}
function lkRenderResults() {
  const lead = leads.find(l => l.id === lkLeadId);
  const q = document.getElementById("lk-search").value.trim();
  const box = document.getElementById("lk-results");
  if (!lead || !q) { box.innerHTML = ""; return; }
  const matches = leads.filter(l => l.id !== lead.id && l.active !== false && !(lead.grupoId && l.grupoId === lead.grupoId) && leadMatchesSearch(l, q)).slice(0, 8);
  box.innerHTML = matches.length ? matches.map(l => `
    <button type="button" class="lk-result" data-id="${l.id}">
      <span>${escapeHtml(l.name)}${l.grupoId ? ` <span class="muted-note">(já tem vinculados: todos entram juntos)</span>` : ""}</span>
      <span class="sub">${escapeHtml([l.email, l.phone].filter(Boolean).join(" · ") || "sem contato")}</span>
    </button>`).join("") : `<div class="muted-note">Nenhum lead encontrado.</div>`;
}
function openLinkLeadsModal(leadId) {
  if (!leads.some(l => l.id === leadId)) return;
  lkLeadId = leadId;
  document.getElementById("lk-search").value = "";
  lkRender();
  lkBackdrop.classList.add("open");
  document.getElementById("lk-search").focus();
}
window.openLinkLeadsModal = openLinkLeadsModal;
function closeLinkLeadsModal() { lkBackdrop.classList.remove("open"); lkLeadId = null; }
document.getElementById("lk-modal-close").addEventListener("click", closeLinkLeadsModal);
document.getElementById("lk-btn-done").addEventListener("click", closeLinkLeadsModal);
lkBackdrop.addEventListener("click", e => { if (e.target === lkBackdrop) closeLinkLeadsModal(); });
document.getElementById("lk-search").addEventListener("input", lkRenderResults);
document.getElementById("lk-results").addEventListener("click", async e => {
  const btn = e.target.closest(".lk-result");
  if (!btn || !lkLeadId) return;
  const lead = leads.find(l => l.id === lkLeadId), other = leads.find(l => l.id === btn.dataset.id);
  if (!lead || !other) return;
  btn.disabled = true;
  const { data, error } = await supabase.rpc("lead_vincular", { p_lead: lead.id, p_outro: other.id });
  if (error || !data) {
    console.error("Erro ao vincular leads:", error);
    if (!error || error.code !== "VIEW_AS") alert(`Não foi possível vincular.\n\n${(error && error.message) || ""}`);
    btn.disabled = false;
    return;
  }
  const olds = new Set([lead.grupoId, other.grupoId].filter(Boolean));
  leads.forEach(l => { if (l.id === lead.id || l.id === other.id || (l.grupoId && olds.has(l.grupoId))) l.grupoId = data; });
  document.getElementById("lk-search").value = "";
  lkRender();
  lkRefreshScreens();
});
async function lkUnlink() {
  const lead = leads.find(l => l.id === lkLeadId);
  if (!lead || !lead.grupoId) return;
  const { error } = await supabase.rpc("lead_desvincular", { p_lead: lead.id });
  if (error) {
    console.error("Erro ao desvincular lead:", error);
    if (error.code !== "VIEW_AS") alert(`Não foi possível desvincular.\n\n${error.message || ""}`);
    return;
  }
  const old = lead.grupoId;
  lead.grupoId = null;
  const rest = leads.filter(l => l.grupoId === old);
  if (rest.length === 1) rest[0].grupoId = null;   /* grupo de um só não existe (o banco faz o mesmo) */
  lkRender();
  lkRefreshScreens();
}

/* ---- mensagem inicial do WhatsApp (só o ADM edita; ver buildWaFirstMessage) ---- */
const wafmBackdrop = document.getElementById("wafm-modal-backdrop");
const wafmText = document.getElementById("wafm-field-text");
function wafmRenderPreview() {
  const txt = buildWaFirstMessage({ name: "Maria Souza" }, wafmText.value, session && session.name);
  document.getElementById("wafm-preview").textContent = txt || "(em branco: o WhatsApp abre sem mensagem)";
}
function openWaFirstMessageModal() {
  wafmText.value = waFirstMessage;
  wafmRenderPreview();
  wafmBackdrop.classList.add("open");
}
function closeWaFirstMessageModal() { wafmBackdrop.classList.remove("open"); }
document.getElementById("btn-wa-first-message").addEventListener("click", openWaFirstMessageModal);
document.getElementById("wafm-modal-close").addEventListener("click", closeWaFirstMessageModal);
document.getElementById("wafm-btn-cancel").addEventListener("click", closeWaFirstMessageModal);
wafmBackdrop.addEventListener("click", e => { if (e.target === wafmBackdrop) closeWaFirstMessageModal(); });
wafmText.addEventListener("input", wafmRenderPreview);
document.getElementById("wafm-btn-default").addEventListener("click", () => { wafmText.value = WA_FIRST_MESSAGE_DEFAULT; wafmRenderPreview(); });
document.getElementById("wafm-btn-save").addEventListener("click", async () => {
  const text = wafmText.value.trim();
  const { error } = await supabase.from("wa_settings").update({ primeira_mensagem: text, updated_at: new Date().toISOString() }).eq("id", 1);
  if (error) { console.error("Erro ao salvar a mensagem inicial do WhatsApp:", error); alert("Não foi possível salvar a mensagem. Tente novamente."); return; }
  waFirstMessage = text;
  closeWaFirstMessageModal();
  if (typeof renderBoard === "function") renderBoard();
  if (typeof renderLeads === "function") renderLeads();
});

/* ============================================================
   CONTRATOS — gerado a partir de um lead, enviado por link público
   pra assinatura eletrônica simples (desenho da assinatura + nome/
   documento/data-hora/IP como prova) e o PDF assinado fica salvo
   no bucket "contract-pdfs".
   ============================================================ */
const CONTRACT_STATUS_BADGE = {
  "Rascunho": "badge-neutral",
  "Aguardando assinatura": "badge-warn",
  "Assinado": "badge-good",
  "Cancelado": "badge-danger",
};
const CONTRACT_DEFAULT_TITLE = "Contrato de Prestação de Serviços";

let contracts = [];

function contractFromDb(r) {
  return {
    id: r.id, leadId: r.lead_id, quoteId: r.quote_id || null, title: r.title || CONTRACT_DEFAULT_TITLE, content: r.content || "",
    value: Number(r.value) || 0, status: r.status,
    signerName: r.signer_name || "", signerDocument: r.signer_document || "",
    signedAt: r.signed_at ? new Date(r.signed_at).getTime() : null, signedIp: r.signed_ip || "",
    pdfPath: r.pdf_path || null, publicToken: r.public_token,
    numero: r.numero || "", modo: r.modo || "simples", templateId: r.template_id || null,
    dadosCliente: r.dados_cliente || {}, snapshot: r.dados_snapshot || null, aceiteEmail: r.aceite_email || "",
    assinaturaTipo: r.assinatura_tipo || null, pdfAssinadoPath: r.pdf_assinado_url || null,
    copiaClientePath: r.copia_cliente_path || null, copiaClienteEm: r.copia_cliente_em || null,
    createdAt: r.created_at ? new Date(r.created_at).getTime() : Date.now(),
  };
}
function contractToDb(c) {
  return {
    id: c.id, lead_id: c.leadId || null, quote_id: c.quoteId || null, title: c.title, content: c.content, value: c.value, status: c.status,
    updated_at: new Date().toISOString(),
  };
}
async function loadContracts() {
  const { data, error } = await supabase.from("contracts").select("*").order("created_at", { ascending: false });
  if (error) { console.error("Erro ao carregar contratos:", error); return []; }
  return (await viewAsScopeRows("contracts", data)).map(contractFromDb);
}
async function saveContractRemote(c) {
  const { data, error } = await supabase.from("contracts").upsert(contractToDb(c)).select().single();
  if (error) { console.error("Erro ao salvar contrato:", error); return null; }
  return contractFromDb(data);
}
async function deleteContractRemote(id) {
  const { error } = await supabase.from("contracts").delete().eq("id", id);
  if (error) console.error("Erro ao excluir contrato:", error);
}
function buildContractPublicUrl(token) {
  return `${window.location.origin}/contrato-publico.html?token=${token}`;
}

function getFilteredContracts() {
  const status = document.getElementById("contract-filter-status").value;
  const month = document.getElementById("contract-filter-month").value;          /* "AAAA-MM" */
  const consId = document.getElementById("contract-filter-consultor").value;
  const term = (document.getElementById("contract-filter-search").value || "").trim().toLowerCase();
  const digits = term.replace(/\D/g, "");
  return contracts.filter(c => {
    if (status && c.status !== status) return false;
    const lead = c.leadId ? leads.find(l => l.id === c.leadId) : null;
    if (month) {
      const d = c.createdAt ? new Date(c.createdAt) : null;
      if (!d || `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}` !== month) return false;
    }
    if (consId) {
      if (consId === "__none" ? (lead && lead.consultorId) : !(lead && lead.consultorId === consId)) return false;
    }
    if (term) {
      const hay = [c.numero, c.title, lead && lead.name, lead && lead.email].join(" ").toLowerCase();
      const ph = lead && lead.phone ? String(lead.phone).replace(/\D/g, "") : "";
      if (!hay.includes(term) && !(digits.length >= 4 && ph.includes(digits))) return false;
    }
    return true;
  });
}
function renderContractsFilterOptions() {
  const sel = document.getElementById("contract-filter-consultor");
  const cur = sel.value;
  const cons = users.filter(u => isSellRole(u.role) && u.active !== false).slice().sort((a, b) => a.name.localeCompare(b.name));
  sel.innerHTML = `<option value="">Consultor (todos)</option>` + cons.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join("") + `<option value="__none">Sem consultor</option>`;
  sel.value = cur;
  /* Mês: só os meses que têm contrato, do mais recente ao mais antigo, escritos por extenso ("Novembro de 2026") */
  const mSel = document.getElementById("contract-filter-month");
  const mCur = mSel.value;
  const meses = new Set();
  contracts.forEach(c => {
    const d = c.createdAt ? new Date(c.createdAt) : null;
    if (d && !isNaN(d)) meses.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  });
  if (mCur) meses.add(mCur);
  const nomeMes = ym => {
    const [y, m] = ym.split("-").map(Number);
    const n = new Date(y, m - 1, 1).toLocaleDateString("pt-BR", { month: "long" });
    return `${n.charAt(0).toUpperCase()}${n.slice(1)} de ${y}`;
  };
  mSel.innerHTML = `<option value="">Mês (todos)</option>` + [...meses].sort().reverse().map(ym => `<option value="${ym}">${nomeMes(ym)}</option>`).join("");
  mSel.value = mCur;
}
document.getElementById("contract-filter-status").addEventListener("change", renderContractsList);
document.getElementById("contract-filter-month").addEventListener("change", renderContractsList);
document.getElementById("contract-filter-consultor").addEventListener("change", renderContractsList);
document.getElementById("contract-filter-search").addEventListener("input", renderContractsList);
document.getElementById("contract-filter-clear").addEventListener("click", () => {
  document.getElementById("contract-filter-status").value = "";
  document.getElementById("contract-filter-month").value = "";
  document.getElementById("contract-filter-consultor").value = "";
  document.getElementById("contract-filter-search").value = "";
  renderContractsList();
});

function renderContractsList() {
  renderContractsFilterOptions();
  const filtered = getFilteredContracts();
  const tbody = document.getElementById("contracts-tbody");
  document.getElementById("contracts-empty").style.display = filtered.length === 0 ? "block" : "none";
  tbody.innerHTML = filtered.map(c => {
    const lead = c.leadId ? leads.find(l => l.id === c.leadId) : null;
    const cons = lead && lead.consultorId ? users.find(u => u.id === lead.consultorId) : null;
    return `
      <tr data-id="${c.id}">
        <td class="cell-muted">${escapeHtml(c.numero || "—")}</td>
        <td class="cell-primary">${leadLink(c.leadId, lead ? lead.name : "—")}</td>
        <td class="cell-muted">${escapeHtml(c.title)}</td>
        <td class="cell-muted">${cons ? escapeHtml(cons.name) : "—"}</td>
        <td class="cell-muted">${currency(c.value)}</td>
        <td><span class="badge ${CONTRACT_STATUS_BADGE[c.status] || "badge-neutral"}">${escapeHtml(statusLabel(c.status))}</span></td>
        <td class="cell-actions">›</td>
      </tr>`;
  }).join("");
  tbody.querySelectorAll("tr[data-id]").forEach(tr => {
    tr.addEventListener("click", () => {
      const c = contracts.find(x => x.id === tr.dataset.id);
      if (c && c.modo === "proposta") openProposalManage(c.id);
      else openContractModal(tr.dataset.id);
    });
  });
}

/* ---- lead search dentro do modal de contrato ---- */
const contractLeadSearch = document.getElementById("contract-lead-search");
const contractLeadResults = document.getElementById("contract-lead-results");
const contractLeadIdField = document.getElementById("contract-field-lead-id");

function renderContractLeadResults(query) {
  const q = query.trim().toLowerCase();
  if (!q) { contractLeadResults.classList.remove("open"); contractLeadResults.innerHTML = ""; return; }
  const matches = leads.filter(l =>
    (l.name && l.name.toLowerCase().includes(q)) || (l.email && l.email.toLowerCase().includes(q))
  ).slice(0, 8);
  contractLeadResults.innerHTML = matches.length
    ? matches.map(l => `
      <div class="enr-lead-result-item" data-id="${l.id}">
        <div>${escapeHtml(l.name)}</div>
        <div class="sub">${escapeHtml(l.email || l.phone || t("enr.noContact"))}</div>
      </div>`).join("")
    : `<div class="enr-lead-result-empty">${t("enr.noLeadFound")}</div>`;
  contractLeadResults.classList.add("open");
}
contractLeadSearch.addEventListener("input", () => {
  contractLeadIdField.value = "";
  renderContractLeadResults(contractLeadSearch.value);
});
contractLeadSearch.addEventListener("focus", () => {
  if (contractLeadSearch.value.trim()) renderContractLeadResults(contractLeadSearch.value);
});
contractLeadSearch.addEventListener("blur", () => {
  setTimeout(() => contractLeadResults.classList.remove("open"), 150);
});
contractLeadResults.addEventListener("mousedown", e => {
  const item = e.target.closest(".enr-lead-result-item[data-id]");
  if (!item) return;
  const lead = leads.find(l => l.id === item.dataset.id);
  if (!lead) return;
  contractLeadIdField.value = lead.id;
  contractLeadSearch.value = lead.name;
  contractLeadResults.classList.remove("open");
});

/* ---- modal de contrato ---- */
const contractModalBackdrop = document.getElementById("contract-modal-backdrop");
const contractForm = document.getElementById("contract-form");
let currentContract = null;

function contractTemplateText(leadName, value) {
  return `CONTRATO DE PRESTAÇÃO DE SERVIÇOS DE INTERCÂMBIO

Pelo presente instrumento particular, de um lado PEREGRINOS INTERCÂMBIO, e de outro lado ${leadName || "[NOME DO CONTRATANTE]"}, doravante denominado CONTRATANTE, têm entre si justo e acordado o presente contrato de prestação de serviços, mediante as cláusulas e condições a seguir:

1. OBJETO
Prestação de serviços de assessoria e intermediação para programa de intercâmbio internacional.

2. VALOR E FORMA DE PAGAMENTO
O valor total dos serviços é de ${currency(value || 0)}, a ser pago conforme condições acordadas entre as partes.

3. OBRIGAÇÕES DAS PARTES
A CONTRATADA se compromete a prestar orientação e suporte durante todo o processo. O CONTRATANTE se compromete a fornecer as informações e documentos necessários dentro dos prazos solicitados.

4. VIGÊNCIA
Este contrato entra em vigor na data de sua assinatura eletrônica.

5. ACEITE ELETRÔNICO
As partes reconhecem como válida a assinatura eletrônica deste contrato, nos termos da legislação brasileira aplicável (MP 2.200-2/2001), com registro de nome, documento, data/hora e endereço IP como prova de aceite.

E, por estarem de acordo, assinam o presente instrumento.`;
}

document.getElementById("contract-btn-template").addEventListener("click", () => {
  const lead = leads.find(l => l.id === contractLeadIdField.value);
  const value = parseFloat(document.getElementById("contract-field-value").value) || 0;
  document.getElementById("contract-field-content").value = contractTemplateText(lead ? lead.name : "", value);
});

function setContractFieldsDisabled(disabled) {
  contractLeadSearch.disabled = disabled;
  document.getElementById("contract-field-title").disabled = disabled;
  document.getElementById("contract-field-value").disabled = disabled;
  document.getElementById("contract-field-content").disabled = disabled;
  document.getElementById("contract-btn-template").style.display = disabled ? "none" : "";
}

function openContractModal(id, quotePrefill) {
  contractForm.reset();
  currentContract = id ? contracts.find(c => c.id === id) : null;

  const canManage = !!(session && ["ADM", "Gerente"].includes(session.role));
  const btnDelete = document.getElementById("contract-btn-delete");
  const btnDownload = document.getElementById("contract-btn-download-pdf");
  const btnCopyLink = document.getElementById("contract-btn-copy-link");
  const btnCancelContract = document.getElementById("contract-btn-cancel-contract");
  const btnSend = document.getElementById("contract-btn-send");
  const btnSave = document.getElementById("contract-btn-save");
  const signedInfo = document.getElementById("contract-signed-info");
  [btnDelete, btnDownload, btnCopyLink, btnCancelContract, btnSend].forEach(b => b.style.display = "none");
  btnSave.style.display = "";
  signedInfo.style.display = "none";

  if (currentContract) {
    const lead = currentContract.leadId ? leads.find(l => l.id === currentContract.leadId) : null;
    document.getElementById("contract-modal-title").textContent = currentContract.title;
    document.getElementById("contract-id").value = currentContract.id;
    document.getElementById("contract-quote-id").value = currentContract.quoteId || "";
    contractLeadIdField.value = currentContract.leadId || "";
    contractLeadSearch.value = lead ? lead.name : "";
    document.getElementById("contract-field-title").value = currentContract.title;
    document.getElementById("contract-field-value").value = currentContract.value || "";
    document.getElementById("contract-field-content").value = currentContract.content;

    const isDraft = currentContract.status === "Rascunho";
    setContractFieldsDisabled(!isDraft);
    btnSave.style.display = isDraft ? "" : "none";
    btnSend.style.display = isDraft ? "" : "none";
    btnDelete.style.display = canManage ? "" : "none";

    if (currentContract.status === "Aguardando assinatura") {
      btnCopyLink.style.display = "";
      btnCancelContract.style.display = "";
    }
    if (currentContract.status === "Assinado") {
      btnDownload.style.display = "";
      signedInfo.style.display = "block";
      signedInfo.textContent = `Assinado por ${currentContract.signerName || "—"}${currentContract.signerDocument ? ` (documento: ${currentContract.signerDocument})` : ""} em ${currentContract.signedAt ? new Date(currentContract.signedAt).toLocaleString("pt-BR") : "—"}${currentContract.signedIp ? ` · IP ${currentContract.signedIp}` : ""}.`;
    }
  } else {
    document.getElementById("contract-modal-title").textContent = t("contracts.newTitle");
    document.getElementById("contract-id").value = "";
    document.getElementById("contract-quote-id").value = quotePrefill ? quotePrefill.id : "";
    document.getElementById("contract-field-title").value = CONTRACT_DEFAULT_TITLE;
    setContractFieldsDisabled(false);
    btnSend.style.display = "";

    if (quotePrefill) {
      const lead = quotePrefill.leadId ? leads.find(l => l.id === quotePrefill.leadId) : null;
      contractLeadIdField.value = quotePrefill.leadId || "";
      contractLeadSearch.value = lead ? lead.name : quotePrefill.client || "";
      document.getElementById("contract-field-value").value = quotePrefill.value || "";
      document.getElementById("contract-field-content").value = contractTemplateText(lead ? lead.name : quotePrefill.client, quotePrefill.value);
    }
  }

  contractModalBackdrop.classList.add("open");
}
function closeContractModal() { contractModalBackdrop.classList.remove("open"); }

/* "+ Novo contrato" agora parte de uma cotação existente (ver contratos-proposta.js › openContractQuotePicker) */
document.getElementById("contract-modal-close").addEventListener("click", closeContractModal);
document.getElementById("contract-btn-cancel").addEventListener("click", closeContractModal);
contractModalBackdrop.addEventListener("click", e => { if (e.target === contractModalBackdrop) closeContractModal(); });

function readContractFormData() {
  return {
    leadId: contractLeadIdField.value || null,
    quoteId: document.getElementById("contract-quote-id").value || null,
    title: document.getElementById("contract-field-title").value.trim() || CONTRACT_DEFAULT_TITLE,
    content: document.getElementById("contract-field-content").value.trim(),
    value: parseFloat(document.getElementById("contract-field-value").value) || 0,
  };
}

async function persistContract(statusOverride) {
  const data = readContractFormData();
  if (!data.leadId) { alert(t("contracts.selectLeadError")); return null; }
  if (!data.content) { alert(t("contracts.fillContent")); return null; }

  const id = document.getElementById("contract-id").value;
  const payload = {
    id: id || uid(),
    ...data,
    status: statusOverride || (currentContract ? currentContract.status : "Rascunho"),
  };
  const saved = await saveContractRemote(payload);
  if (!saved) { alert(t("contracts.saveError")); return null; }

  if (id) {
    const idx = contracts.findIndex(c => c.id === id);
    if (idx >= 0) contracts[idx] = saved; else contracts.push(saved);
  } else {
    contracts.push(saved);
  }
  renderContractsList();
  return saved;
}

contractForm.addEventListener("submit", async e => {
  e.preventDefault();
  const saved = await persistContract();
  if (saved) closeContractModal();
});

document.getElementById("contract-btn-send").addEventListener("click", async () => {
  if (!confirm(t("contracts.confirmSend"))) return;
  const saved = await persistContract("Aguardando assinatura");
  if (!saved) return;
  currentContract = saved;
  navigator.clipboard.writeText(buildContractPublicUrl(saved.publicToken)).catch(() => {});
  alert(t("contracts.sentSuccess"));
  openContractModal(saved.id);
});

document.getElementById("contract-btn-copy-link").addEventListener("click", () => {
  if (!currentContract) return;
  navigator.clipboard.writeText(buildContractPublicUrl(currentContract.publicToken));
  const btn = document.getElementById("contract-btn-copy-link");
  btn.textContent = t("common.copied");
  setTimeout(() => { btn.textContent = t("common.copyLink"); }, 1500);
});

document.getElementById("contract-btn-cancel-contract").addEventListener("click", async () => {
  if (!currentContract || !confirm(t("contracts.confirmCancel"))) return;
  const saved = await saveContractRemote({ ...currentContract, status: "Cancelado" });
  if (!saved) { alert(t("contracts.cancelError")); return; }
  const idx = contracts.findIndex(c => c.id === saved.id);
  if (idx >= 0) contracts[idx] = saved;
  renderContractsList();
  closeContractModal();
});

document.getElementById("contract-btn-delete").addEventListener("click", async () => {
  const id = document.getElementById("contract-id").value;
  if (!id || !confirm(t("contracts.confirmDelete"))) return;
  contracts = contracts.filter(c => c.id !== id);
  renderContractsList();
  closeContractModal();
  await deleteContractRemote(id);
});

document.getElementById("contract-btn-download-pdf").addEventListener("click", async () => {
  if (!currentContract || !currentContract.pdfPath) { alert(t("contracts.pdfNotReady")); return; }
  const { data, error } = await supabase.storage.from("contract-pdfs").createSignedUrl(currentContract.pdfPath, 300);
  if (error || !data) { alert(t("contracts.pdfLinkError")); return; }
  window.open(data.signedUrl, "_blank", "noopener");
});

/* ============================================================
   COTAÇÃO (quotes) — lista com filtros + construtor completo
   (puxa dados de um lead, monta o catálogo de serviços e gera
   o PDF; ao gerar, a cotação também é salva na tabela quotes)
   ============================================================ */
function quoteRowFromDb(r) {
  return {
    id: r.id, client: r.client, email: r.email || "", items: r.items || "",
    value: Number(r.value) || 0, validade: r.validade || "", status: r.status,
    leadId: r.lead_id || null, consultorId: r.consultor_id || null,
    consultorName: r.consultor_name || "", consultorEmail: r.consultor_email || "",
    emissao: r.emissao || "", observacoes: r.observacoes || "", numero: r.numero || "",
    publicToken: r.public_token || "", aprovadaEm: r.aprovada_em ? new Date(r.aprovada_em).getTime() : null,
    itemsDetail: Array.isArray(r.items_detail) ? r.items_detail : [],
    createdAt: r.created_at ? new Date(r.created_at).getTime() : Date.now(),
  };
}
function quoteRowToDb(q) {
  return {
    id: q.id, client: q.client, email: q.email || "", items: q.items || "",
    value: q.value, validade: q.validade || null, status: q.status,
    lead_id: q.leadId || null, consultor_id: q.consultorId || null,
    consultor_name: q.consultorName || "", consultor_email: q.consultorEmail || "",
    emissao: q.emissao || null, observacoes: q.observacoes || "",
    items_detail: q.itemsDetail || [],
    created_at: new Date(q.createdAt).toISOString(),
  };
}

async function loadQuotes() {
  const { data, error } = await supabase.from("quotes").select("*").order("created_at", { ascending: false });
  if (error) { console.error("Erro ao carregar cotações:", error); return []; }
  return (await viewAsScopeRows("quotes", data)).map(quoteRowFromDb);
}
async function saveQuoteRow(q) {
  const { error } = await supabase.from("quotes").upsert(quoteRowToDb(q));
  if (error) {
    console.error("Erro ao salvar cotação:", error);
    if (error.code === "42501" && /cotação|cotacao/i.test(error.message || "")) alert(error.message);
  }
  return !error;
}
async function deleteQuoteRemote(id) {
  const { error } = await supabase.from("quotes").delete().eq("id", id);
  if (error) {
    console.error("Erro ao excluir cotação:", error);
    if (error.code === "42501" && /cotação|cotacao/i.test(error.message || "")) alert(error.message);
    quotes = await loadQuotes();
  }
}

let quotes = [];

const quotesTbody = document.getElementById("quotes-tbody");
const quotesEmpty = document.getElementById("quotes-empty");

const QUOTE_STATUS_BADGE = {
  "Aberta": "badge-neutral",
  "Enviada": "badge-warn",
  "Em negociação": "badge-warn",
  "Aprovada": "badge-good",
  "Recusada": "badge-danger",
};

function formatDate(isoDate) {
  if (!isoDate) return "—";
  const [y, m, d] = isoDate.split("-");
  return `${d}/${m}/${y}`;
}

function isQuoteWon(q) { return q.status === "Aprovada"; }
function isQuoteLost(q) { return q.status === "Recusada"; }

/* ---- filtro: consultor ---- */
function renderQuotesFilterOptions() {
  const sel = document.getElementById("quotes-filter-consultor");
  const current = sel.value;
  const consultants = users.filter(u => isSellRole(u.role) && u.active !== false).slice().sort((a, b) => a.name.localeCompare(b.name));
  sel.innerHTML = `<option value="">Todos os consultores</option>` + consultants.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join("");
  sel.value = current;
}

function getFilteredQuotes() {
  const term = (document.getElementById("quotes-filter-search").value || "").trim().toLowerCase();
  const statusFilter = document.getElementById("quotes-filter-status").value;
  const consultorId = document.getElementById("quotes-filter-consultor").value;
  return quotes.filter(q => {
    if (quotesClientFilter) {
      const byLead = quotesClientFilterLeadId && q.leadId === quotesClientFilterLeadId;
      const byName = q.client.toLowerCase().includes(quotesClientFilter.toLowerCase());
      if (!byLead && !byName) return false;
    }
    if (term && !(q.client.toLowerCase().includes(term) || (q.email || "").toLowerCase().includes(term))) return false;
    if (statusFilter === "ganha" && !isQuoteWon(q)) return false;
    if (statusFilter === "perdida" && !isQuoteLost(q)) return false;
    if (consultorId && q.consultorId !== consultorId) return false;
    return true;
  });
}

function renderQuotes() {
  renderQuotesFilterOptions();
  const chipRow = document.getElementById("quotes-filter-chip-row");
  if (quotesClientFilter) {
    chipRow.style.display = "flex";
    document.getElementById("quotes-filter-chip-label").textContent = quotesClientFilter;
  } else {
    chipRow.style.display = "none";
  }

  const filtered = getFilteredQuotes();
  quotesTbody.innerHTML = "";
  quotesEmpty.style.display = filtered.length === 0 ? "block" : "none";

  filtered.slice().sort((a, b) => b.createdAt - a.createdAt).forEach(q => {
    const consultant = users.find(u => u.id === q.consultorId);
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td class="cell-primary">${leadLink(q.leadId, q.client)}</td>
      <td class="cell-muted">${escapeHtml(q.email || "—")}</td>
      <td class="cell-muted">${escapeHtml(q.items || "—")}</td>
      <td class="cell-muted">${escapeHtml((consultant && consultant.name) || q.consultorName || "—")}</td>
      <td class="cell-muted">${formatDate(q.validade)}</td>
      <td><span class="badge ${QUOTE_STATUS_BADGE[q.status] || "badge-neutral"}">${escapeHtml(statusLabel(q.status))}</span>${q.aprovadaEm ? `<div class="cell-muted" style="font-size:11px;margin-top:3px;">✓ ${escapeHtml(t("quotes.approvedByClient"))}</div>` : ""}</td>
      <td class="cell-primary">${currency(q.value)}</td>
      <td class="cell-actions">›</td>
    `;
    tr.addEventListener("click", () => openQuoteBuilder(q.id));
    quotesTbody.appendChild(tr);
  });

  renderQuotesDashboard();
}

document.getElementById("quotes-filter-search").addEventListener("input", renderQuotes);
document.getElementById("quotes-filter-status").addEventListener("change", renderQuotes);
document.getElementById("quotes-filter-consultor").addEventListener("change", renderQuotes);
document.getElementById("quotes-filter-clear").addEventListener("click", () => {
  document.getElementById("quotes-filter-search").value = "";
  document.getElementById("quotes-filter-status").value = "";
  document.getElementById("quotes-filter-consultor").value = "";
  quotesClientFilter = null;
  quotesClientFilterLeadId = null;
  renderQuotes();
});
document.getElementById("quotes-filter-chip-clear").addEventListener("click", () => {
  quotesClientFilter = null;
  quotesClientFilterLeadId = null;
  renderQuotes();
});

function renderQuotesDashboard() {
  const open = quotes.filter(q => !isQuoteWon(q) && !isQuoteLost(q));
  document.getElementById("quotes-stat-open").textContent = open.length;
  document.getElementById("quotes-stat-value").textContent = currency(quotes.reduce((s, q) => s + (Number(q.value) || 0), 0));
  document.getElementById("quotes-stat-approved").textContent = quotes.filter(isQuoteWon).length;
  document.getElementById("quotes-stat-lost").textContent = quotes.filter(isQuoteLost).length;
}

/* ---- alternância lista ⇄ construtor, dentro da própria tela de Cotação ---- */
function openQuoteList() {
  document.getElementById("subview-cotacao-lista").classList.add("active");
  document.getElementById("subview-cotacao-builder").classList.remove("active");
}

/* ============================================================
   ESCOLAS — cadastro (itens que cada escola oferece) + comparativo
   AM/PM com os valores vindos dos Produtos. Escola e produto se ligam
   por categoria + destino + nome (= subgrupo do produto).
   ============================================================ */
let schools = [];
let schoolCities = [];
let cmpShift = "am";
let cmpKind = "first";

function schoolFromDb(r) {
  return {
    id: r.id, nome: r.nome, categoria: r.categoria || "Outros", destino: r.destino || "Todos",
    descricao: r.descricao || "", inclusos: Array.isArray(r.inclusos) ? r.inclusos : [],
    ativo: r.ativo !== false, ordem: r.ordem || 0, coverPath: r.cover_path || null, codigo: r.codigo || "",
  };
}
function schoolToDb(s) {
  return {
    id: s.id, nome: s.nome, categoria: s.categoria, destino: s.destino, descricao: s.descricao,
    inclusos: s.inclusos, ativo: s.ativo, ordem: s.ordem, cover_path: s.coverPath || null, codigo: s.codigo,
  };
}
async function loadSchools() {
  const { data, error } = await supabase.from("schools").select("*").order("ordem");
  if (error) { console.error("Erro ao carregar escolas:", error); return []; }
  return data.map(schoolFromDb);
}
async function saveSchoolRemote(s) {
  const { error } = await supabase.from("schools").upsert(schoolToDb(s));
  if (error) console.error("Erro ao salvar escola:", error);
  return !error;
}
async function deleteSchoolRemote(id) {
  const { error } = await supabase.from("schools").delete().eq("id", id);
  if (error) console.error("Erro ao excluir escola:", error);
}

const SCHOOL_COVER_BUCKET = "school-covers";
function schoolCoverUrl(path) {
  return supabase.storage.from(SCHOOL_COVER_BUCKET).getPublicUrl(path).data.publicUrl;
}

/* reduz a foto antes de enviar (lado maior 1400px, JPEG) pra capa não
   pesar na página do cliente; se o navegador não conseguir ler o
   formato, envia o arquivo original */
async function prepareSchoolCover(file) {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1400 / bmp.width);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(res => canvas.toBlob(res, "image/jpeg", 0.85));
    if (blob) return { body: blob, ext: "jpg", type: "image/jpeg" };
  } catch (err) { console.error("Erro ao reduzir capa:", err); }
  const ext = (file.name.split(".").pop() || "jpg").toLowerCase();
  return { body: file, ext, type: file.type || "image/jpeg" };
}
async function uploadSchoolCover(schoolId, file) {
  const prepared = await prepareSchoolCover(file);
  const path = `${schoolId}-${Date.now()}.${prepared.ext}`;
  const { error } = await supabase.storage.from(SCHOOL_COVER_BUCKET).upload(path, prepared.body, { contentType: prepared.type });
  if (error) { console.error("Erro ao enviar capa da escola:", error); return null; }
  return path;
}
/* só apaga o arquivo se nenhuma outra escola (ex: cópia) ainda usa a mesma capa */
async function removeSchoolCoverFileIfUnused(path) {
  if (!path || schools.some(x => x.coverPath === path)) return;
  const { error } = await supabase.storage.from(SCHOOL_COVER_BUCKET).remove([path]);
  if (error) console.error("Erro ao apagar capa antiga:", error);
}

async function loadSchoolCities() {
  const { data, error } = await supabase.from("school_cities").select("*").order("ordem");
  if (error) { console.error("Erro ao carregar cidades do comparativo:", error); return []; }
  return data.map(r => ({ id: r.id, nome: r.nome, ordem: r.ordem || 0 }));
}
async function saveSchoolCityRemote(c) {
  const { error } = await supabase.from("school_cities").upsert({ id: c.id, nome: c.nome, ordem: c.ordem });
  if (error) console.error("Erro ao salvar cidade:", error);
  return !error;
}
async function deleteSchoolCityRemote(id) {
  const { error } = await supabase.from("school_cities").delete().eq("id", id);
  if (error) console.error("Erro ao excluir cidade:", error);
}
const schoolCityNames = () => schoolCities.slice().sort((a, b) => a.ordem - b.ordem).map(c => c.nome);

/* escola ↔ produtos: pelo código da escola (o nome pode mudar à vontade);
   produto que ainda não tem código cai na regra antiga, por nome */
function schoolProducts(school) {
  return catalog.filter(p => p.ativo && (p.escolaCodigo
    ? p.escolaCodigo === school.codigo
    : (p.categoria || "Outros") === school.categoria
      && (p.destino || "Todos") === school.destino
      && (p.subgrupo || "") === school.nome));
}

function schoolSlug(str) {
  return String(str || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
/* mesmo formato da migração 034: nome (+ destino, se o nome ainda não o cita), único */
function newSchoolCode(nome, destino) {
  const base = schoolSlug(String(nome).toLowerCase().includes(String(destino).toLowerCase()) ? nome : `${nome} ${destino}`) || "escola";
  let cand = base, n = 1;
  while (schools.some(x => x.codigo === cand)) cand = `${base}-${++n}`;
  return cand;
}

function renderEscolas() {
  const isAdmin = !!(session && session.role === "ADM");
  document.getElementById("btn-new-school").style.display = isAdmin ? "" : "none";
  document.getElementById("cmp-edit-cities").style.display = isAdmin ? "" : "none";
  document.getElementById("escolas-subtabs").style.display = isAdmin ? "" : "none";
  if (!isAdmin) showEscolasSubtab("comparativo");
  renderSchoolComparisonView();
  renderSchoolsList();
}

function showEscolasSubtab(target) {
  document.querySelectorAll("#escolas-subtabs .subtab").forEach(b => b.classList.toggle("active", b.dataset.escSubtab === target));
  document.getElementById("subview-escolas-comparativo").classList.toggle("active", target === "comparativo");
  document.getElementById("subview-escolas-cadastro").classList.toggle("active", target === "cadastro");
}

function renderSchoolComparisonView() {
  const destinoSel = document.getElementById("cmp-filter-destino");
  const term = (document.getElementById("cmp-filter-search").value || "").trim().toLowerCase();
  const ativas = schools.filter(s => s.ativo);
  const destinos = [...new Set(ativas.map(s => s.destino))].sort();
  const current = destinoSel.value;
  destinoSel.innerHTML = `<option value="">${t("quotes.cmpAllDestinations")}</option>` +
    destinos.map(d => `<option value="${escapeHtml(d)}">${escapeHtml(d)}</option>`).join("");
  destinoSel.value = destinos.includes(current) ? current : "";

  const list = ativas.filter(s => {
    if (destinoSel.value && s.destino !== destinoSel.value) return false;
    if (term && ![s.nome, s.destino, s.categoria].join(" ").toLowerCase().includes(term)) return false;
    return true;
  }).sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome));

  document.querySelectorAll("#cmp-shift-toggle .cmp-shift-btn").forEach(b => b.classList.toggle("active", b.dataset.shift === cmpShift));
  document.querySelectorAll("#cmp-kind-toggle .cmp-shift-btn").forEach(b => b.classList.toggle("active", b.dataset.kind === cmpKind));
  document.getElementById("cmp-copy-link").textContent =
    t("schools.copyLinkPrices") + (cmpKind === "renewal" ? ` ${t("schools.renewalSuffix")}` : "") + (destinoSel.value ? ` · ${destinoSel.value}` : "");
  document.getElementById("cmp-container").innerHTML = renderSchoolComparison(list, schoolProducts, cmpShift, {
    escape: escapeHtml, money: currency, classify: classifyTurnoShift, kind: cmpKind, coverUrl: schoolCoverUrl, cities: schoolCityNames(),
    labels: {
      empty: t("schools.empty"), from: t("quotes.cmpFrom"), values: t("quotes.cmpValues"), includes: t("schools.includesTitle"),
      overview: t("quotes.cmpOverview"), option: t("quotes.cmpOption"), options: t("quotes.cmpOptions"), noValues: t("schools.noValues"), cityNoSchools: t("schools.cityNoSchools"),
      more: t("schools.viewMore"), less: t("schools.viewLess"), all: t("schools.cityAll"), weeks25: t("schools.weeks25"),
    },
  });
  cmpFitCards(document.getElementById("cmp-container"));
}

function renderSchoolsList() {
  const isAdmin = !!(session && session.role === "ADM");
  const el = document.getElementById("schools-list");
  if (!schools.length) { el.innerHTML = `<p class="muted-note" style="padding:0 20px 16px;">${t("schools.empty")}</p>`; return; }
  const rows = schools.slice().sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome)).map(s => {
    const n = schoolProducts(s).length;
    return `
      <div class="school-row${s.ativo ? "" : " off"}">
        <div class="school-row-main">
          <div class="school-row-name">${escapeHtml(s.nome)}${s.ativo ? "" : ` <span class="prod-tag">${t("products.hiddenTag")}</span>`}</div>
          <div class="school-row-meta">${escapeHtml(s.destino)}, ${escapeHtml(s.categoria)} · ${n} ${t("schools.productsCount")} · ${s.inclusos.length} ${t("schools.includesCount")}</div>
        </div>
        ${isAdmin ? `<div class="acts">
          <button type="button" class="btn btn-ghost btn-sm" data-sact="edit" data-id="${s.id}">${t("common.edit")}</button>
          <button type="button" class="btn btn-ghost btn-sm" data-sact="dup" data-id="${s.id}">${t("common.duplicate")}</button>
          <button type="button" class="btn btn-danger btn-sm" data-sact="del" data-id="${s.id}">${t("common.delete")}</button>
        </div>` : ""}
      </div>`;
  }).join("");
  el.innerHTML = rows;
}

/* ---- modal da escola ---- */
const schoolModalBackdrop = document.getElementById("school-modal-backdrop");
const schoolForm = document.getElementById("school-form");

function fillSchoolDatalists() {
  const uniq = arr => [...new Set(arr.filter(Boolean))].sort();
  document.getElementById("school-categorias-list").innerHTML =
    uniq([...catalog.map(p => p.categoria), ...schools.map(s => s.categoria)]).map(v => `<option value="${escapeHtml(v)}">`).join("");
  document.getElementById("school-destinos-list").innerHTML =
    uniq([...catalog.map(p => p.destino), ...schools.map(s => s.destino)]).map(v => `<option value="${escapeHtml(v)}">`).join("");
}

let schoolCoverRemoved = false;
function showSchoolCoverPreview(url) {
  const box = document.getElementById("school-cover-preview");
  box.style.backgroundImage = url ? `url("${url}")` : "";
  box.textContent = url ? "" : t("schools.noCover");
  document.getElementById("school-cover-remove").style.display = url ? "" : "none";
}
document.getElementById("school-field-cover").addEventListener("change", e => {
  const file = e.target.files[0];
  if (!file) return;
  schoolCoverRemoved = false;
  showSchoolCoverPreview(URL.createObjectURL(file));
});
document.getElementById("school-cover-remove").addEventListener("click", () => {
  schoolCoverRemoved = true;
  document.getElementById("school-field-cover").value = "";
  showSchoolCoverPreview(null);
});

function openSchoolModal(id) {
  schoolForm.reset();
  fillSchoolDatalists();
  const s = id ? schools.find(x => x.id === id) : null;
  document.getElementById("school-modal-title").textContent = s ? t("schools.editTitle") : t("schools.newTitle");
  document.getElementById("school-id").value = s ? s.id : "";
  document.getElementById("school-field-nome").value = s ? s.nome : "";
  document.getElementById("school-code-line").style.display = s ? "" : "none";
  document.getElementById("school-code-value").textContent = s ? s.codigo : "";
  document.getElementById("school-field-categoria").value = s ? s.categoria : "";
  document.getElementById("school-field-destino").value = s ? s.destino : "";
  document.getElementById("school-field-descricao").value = s ? s.descricao : "";
  document.getElementById("school-field-inclusos").value = s ? s.inclusos.join("\n") : "";
  document.getElementById("school-field-ativo").checked = s ? s.ativo : true;
  schoolCoverRemoved = false;
  document.getElementById("school-field-cover").value = "";
  showSchoolCoverPreview(s && s.coverPath ? schoolCoverUrl(s.coverPath) : null);
  document.getElementById("school-btn-delete").style.display = s ? "" : "none";
  document.getElementById("school-btn-duplicate").style.display = s ? "" : "none";
  schoolModalBackdrop.classList.add("open");
}
function closeSchoolModal() { schoolModalBackdrop.classList.remove("open"); }

document.getElementById("btn-new-school").addEventListener("click", () => openSchoolModal(null));
document.getElementById("school-modal-close").addEventListener("click", closeSchoolModal);
document.getElementById("school-btn-cancel").addEventListener("click", closeSchoolModal);
schoolModalBackdrop.addEventListener("click", e => { if (e.target === schoolModalBackdrop) closeSchoolModal(); });

schoolForm.addEventListener("submit", async e => {
  e.preventDefault();
  const id = document.getElementById("school-id").value;
  const data = {
    nome: document.getElementById("school-field-nome").value.trim(),
    categoria: document.getElementById("school-field-categoria").value.trim(),
    destino: document.getElementById("school-field-destino").value.trim(),
    descricao: document.getElementById("school-field-descricao").value.trim(),
    inclusos: document.getElementById("school-field-inclusos").value.split("\n").map(x => x.trim()).filter(Boolean),
    ativo: document.getElementById("school-field-ativo").checked,
  };
  if (!data.nome || !data.categoria || !data.destino) return;
  const dup = schools.some(x => x.id !== id && x.nome === data.nome && x.categoria === data.categoria && x.destino === data.destino);
  if (dup) { alert(t("schools.duplicateError")); return; }

  let school;
  if (id) {
    school = schools.find(x => x.id === id);
    Object.assign(school, data);
  } else {
    school = { id: uid(), ordem: schools.reduce((m, x) => Math.max(m, x.ordem), 0) + 1, coverPath: null, codigo: newSchoolCode(data.nome, data.destino), ...data };
    schools.push(school);
  }

  const oldCover = school.coverPath;
  const coverFile = document.getElementById("school-field-cover").files[0];
  if (coverFile) {
    const newPath = await uploadSchoolCover(school.id, coverFile);
    if (newPath) school.coverPath = newPath;
    else alert(t("schools.coverError"));
  } else if (schoolCoverRemoved) {
    school.coverPath = null;
  }

  const ok = await saveSchoolRemote(school);
  if (!ok) alert(t("schools.saveError"));
  else {
    if (oldCover && oldCover !== school.coverPath) await removeSchoolCoverFileIfUnused(oldCover);
    /* a escola ganha (ou acompanha) a pasta dela em Produtos: País › Cidade › Cursos › Escola */
    await cfEnsureSchoolFolder(school);
  }
  closeSchoolModal();
  renderEscolas();
});

function uniqueSchoolCopyName(school) {
  let name = `${school.nome} (${t("common.copy")})`;
  let n = 2;
  while (schools.some(x => x.nome === name && x.categoria === school.categoria && x.destino === school.destino)) {
    name = `${school.nome} (${t("common.copy")} ${n++})`;
  }
  return name;
}

async function duplicateSchool(id) {
  const src = schools.find(x => x.id === id);
  if (!src) return;
  const copy = {
    ...src, id: uid(), nome: uniqueSchoolCopyName(src), inclusos: src.inclusos.slice(),
    ordem: schools.reduce((m, x) => Math.max(m, x.ordem), 0) + 1,
  };
  copy.codigo = newSchoolCode(copy.nome, copy.destino);
  schools.push(copy);
  const ok = await saveSchoolRemote(copy);
  if (!ok) alert(t("schools.saveError"));
  else await cfEnsureSchoolFolder(copy);
  renderEscolas();
  openSchoolModal(copy.id);
}

document.getElementById("school-btn-duplicate").addEventListener("click", () => {
  const id = document.getElementById("school-id").value;
  closeSchoolModal();
  duplicateSchool(id);
});
document.getElementById("school-btn-delete").addEventListener("click", async () => {
  const id = document.getElementById("school-id").value;
  const s = schools.find(x => x.id === id);
  if (!s || !confirm(`${t("schools.confirmDelete")} "${s.nome}"?`)) return;
  schools = schools.filter(x => x.id !== id);
  closeSchoolModal();
  renderEscolas();
  await deleteSchoolRemote(id);
  await removeSchoolCoverFileIfUnused(s.coverPath);
});

document.getElementById("schools-list").addEventListener("click", async e => {
  const btn = e.target.closest("[data-sact]");
  if (!btn || !(session && session.role === "ADM")) return;
  const id = btn.dataset.id;
  if (btn.dataset.sact === "edit") openSchoolModal(id);
  if (btn.dataset.sact === "dup") await duplicateSchool(id);
  if (btn.dataset.sact === "del") {
    const s = schools.find(x => x.id === id);
    if (!s || !confirm(`${t("schools.confirmDelete")} "${s.nome}"?`)) return;
    schools = schools.filter(x => x.id !== id);
    renderEscolas();
    await deleteSchoolRemote(id);
    await removeSchoolCoverFileIfUnused(s.coverPath);
  }
});

document.querySelectorAll("#escolas-subtabs .subtab").forEach(btn => {
  btn.addEventListener("click", () => showEscolasSubtab(btn.dataset.escSubtab));
});
document.getElementById("cmp-shift-toggle").addEventListener("click", e => {
  const btn = e.target.closest(".cmp-shift-btn");
  if (!btn) return;
  cmpShift = btn.dataset.shift;
  renderSchoolComparisonView();
});
document.getElementById("cmp-kind-toggle").addEventListener("click", e => {
  const btn = e.target.closest(".cmp-shift-btn");
  if (!btn) return;
  cmpKind = btn.dataset.kind;
  renderSchoolComparisonView();
});
document.getElementById("cmp-filter-destino").addEventListener("change", renderSchoolComparisonView);
document.getElementById("cmp-filter-search").addEventListener("input", renderSchoolComparisonView);
document.getElementById("cmp-container").addEventListener("click", e => {
  const link = e.target.closest("[data-cmp-target]");
  if (!link) return;
  e.preventDefault();
  const target = document.getElementById(link.dataset.cmpTarget);
  if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
});
/* ---- editor do menu de cidades (só ADM) ---- */
const citiesModalBackdrop = document.getElementById("cities-modal-backdrop");

function renderCitiesEditor() {
  const sorted = schoolCities.slice().sort((a, b) => a.ordem - b.ordem);
  document.getElementById("cities-list").innerHTML = sorted.map((c, i) => {
    const n = schools.filter(s => s.destino === c.nome).length;
    return `
    <div class="city-row">
      <input type="text" value="${escapeHtml(c.nome)}" data-id="${c.id}">
      <span class="city-count">${n} ${t("schools.cityCount")}</span>
      <button type="button" class="btn btn-ghost btn-icon" data-cact="up" data-id="${c.id}" ${i === 0 ? "disabled" : ""} title="${t("schools.moveUp")}">↑</button>
      <button type="button" class="btn btn-ghost btn-icon" data-cact="down" data-id="${c.id}" ${i === sorted.length - 1 ? "disabled" : ""} title="${t("schools.moveDown")}">↓</button>
      <button type="button" class="btn btn-icon" data-cact="del" data-id="${c.id}" title="${t("common.delete")}">&times;</button>
    </div>`;
  }).join("");
}
function refreshAfterCitiesChange() {
  renderCitiesEditor();
  renderSchoolComparisonView();
}

document.getElementById("cmp-edit-cities").addEventListener("click", () => {
  document.getElementById("cities-new-input").value = "";
  renderCitiesEditor();
  citiesModalBackdrop.classList.add("open");
});
const closeCitiesModal = () => citiesModalBackdrop.classList.remove("open");
document.getElementById("cities-modal-close").addEventListener("click", closeCitiesModal);
document.getElementById("cities-btn-done").addEventListener("click", closeCitiesModal);
citiesModalBackdrop.addEventListener("click", e => { if (e.target === citiesModalBackdrop) closeCitiesModal(); });

async function addSchoolCity() {
  if (!(session && session.role === "ADM")) return;
  const input = document.getElementById("cities-new-input");
  const nome = input.value.trim();
  if (!nome) return;
  if (schoolCities.some(c => c.nome.toLowerCase() === nome.toLowerCase())) { alert(t("schools.cityDuplicateError")); return; }
  const city = { id: uid(), nome, ordem: schoolCities.reduce((m, c) => Math.max(m, c.ordem), 0) + 1 };
  schoolCities.push(city);
  input.value = "";
  refreshAfterCitiesChange();
  await saveSchoolCityRemote(city);
}
document.getElementById("cities-add-btn").addEventListener("click", addSchoolCity);
document.getElementById("cities-new-input").addEventListener("keydown", e => {
  if (e.key === "Enter") { e.preventDefault(); addSchoolCity(); }
});

document.getElementById("cities-list").addEventListener("change", async e => {
  const input = e.target.closest('input[type="text"]');
  if (!input || !(session && session.role === "ADM")) return;
  const city = schoolCities.find(c => c.id === input.dataset.id);
  const nome = input.value.trim();
  if (!city) return;
  if (!nome) { input.value = city.nome; return; }
  if (schoolCities.some(c => c.id !== city.id && c.nome.toLowerCase() === nome.toLowerCase())) {
    alert(t("schools.cityDuplicateError")); input.value = city.nome; return;
  }
  city.nome = nome;
  refreshAfterCitiesChange();
  await saveSchoolCityRemote(city);
});

document.getElementById("cities-list").addEventListener("click", async e => {
  const btn = e.target.closest("[data-cact]");
  if (!btn || btn.disabled || !(session && session.role === "ADM")) return;
  const sorted = schoolCities.slice().sort((a, b) => a.ordem - b.ordem);
  const i = sorted.findIndex(c => c.id === btn.dataset.id);
  if (i === -1) return;
  if (btn.dataset.cact === "del") {
    if (!confirm(`${t("schools.confirmDeleteCity")} "${sorted[i].nome}"?`)) return;
    schoolCities = schoolCities.filter(c => c.id !== sorted[i].id);
    refreshAfterCitiesChange();
    await deleteSchoolCityRemote(sorted[i].id);
    return;
  }
  const j = btn.dataset.cact === "up" ? i - 1 : i + 1;
  if (j < 0 || j >= sorted.length) return;
  const a = sorted[i], b = sorted[j];
  [a.ordem, b.ordem] = [b.ordem, a.ordem];
  refreshAfterCitiesChange();
  await Promise.all([saveSchoolCityRemote(a), saveSchoolCityRemote(b)]);
});

/* link para o cliente: UM só link — o próprio cliente troca entre manhã (AM) e tarde (PM) na página.
   Leva o tipo (primeiro curso/renovação) e, se uma cidade estiver escolhida no filtro, só essa cidade.
   `shift` só é usado para abrir a prévia já no turno que você está vendo. */
function buildSchoolsPublicUrl(shift) {
  const cidade = document.getElementById("cmp-filter-destino").value;
  const q = [];
  if (shift) q.push(`turno=${shift}`);
  if (cmpKind === "renewal") q.push("tipo=renovacao");
  if (cidade) q.push(`cidade=${encodeURIComponent(cidade)}`);
  return `${window.location.origin}/escolas-publico.html${q.length ? `?${q.join("&")}` : ""}`;
}
document.getElementById("cmp-copy-link").addEventListener("click", e => {
  const btn = e.currentTarget;
  navigator.clipboard.writeText(buildSchoolsPublicUrl(null)).catch(() => {});
  const original = btn.textContent;
  btn.textContent = t("common.copied");
  setTimeout(() => { btn.textContent = original; }, 1500);
});
document.getElementById("cmp-open-client").addEventListener("click", () => {
  window.open(buildSchoolsPublicUrl(cmpShift), "_blank", "noopener");
});
document.getElementById("btn-compare-schools").addEventListener("click", () => { switchView("escolas"); showEscolasSubtab("comparativo"); });

/* regras de edição (valem também no banco): cotação aceita pelo cliente não se edita; só o consultor que criou ou o ADM edita */
function quoteMotivoBloqueio(q) {
  if (!q) return "";
  if (q.aprovadaEm) return "accepted";
  const ehAdm = !!session && session.role === "ADM";
  if (!ehAdm && q.consultorId !== (session && session.id)) return "owner";
  return "";
}
function quoteAplicaBloqueio(q) {
  const motivo = quoteMotivoBloqueio(q);
  const sub = document.getElementById("subview-cotacao-builder");
  const msg = document.getElementById("q-lock-msg");
  sub.classList.toggle("quote-locked", !!motivo);
  msg.hidden = !motivo;
  if (motivo) msg.textContent = t(motivo === "accepted" ? "quotes.lockedAccepted" : "quotes.lockedOwner");
  sub.querySelectorAll(".quote-form-body input, .quote-form-body select, .quote-form-body textarea, .quote-form-body button").forEach(el => {
    if (motivo) { if (!el.disabled) { el.dataset.lockedByRule = "1"; el.disabled = true; } }
    else if (el.dataset.lockedByRule) { el.disabled = false; delete el.dataset.lockedByRule; }
  });
  ["q-btn-salvar", "q-btn-limpar", "q-btn-excluir"].forEach(bid => {
    const b = document.getElementById(bid);
    if (b) b.dataset.hideLocked = motivo ? "1" : "";
  });
  document.getElementById("q-btn-salvar").style.display = motivo ? "none" : "";
  document.getElementById("q-btn-limpar").style.display = motivo ? "none" : "";
  /* cotação aceita: só o ADM exclui (o botão fica para ele); cotação de outro consultor: sem exclusão */
  if (motivo && !(motivo === "accepted" && session && session.role === "ADM")) document.getElementById("q-btn-excluir").style.display = "none";
}

function openQuoteBuilder(id) {
  document.getElementById("subview-cotacao-lista").classList.remove("active");
  document.getElementById("subview-cotacao-builder").classList.add("active");

  document.getElementById("q-id").value = id || "";
  document.getElementById("q-lead-id").value = "";
  document.getElementById("q-lead-summary").hidden = true;
  quoteLeadSearch.value = "";
  document.getElementById("q-nome").value = "";
  document.getElementById("q-email").value = "";
  document.getElementById("q-status").value = "Enviada";
  document.getElementById("q-consultor").value = "";
  document.getElementById("q-consultor-email").value = "";
  document.getElementById("q-emissao").value = "";
  document.getElementById("q-validade").value = "";
  document.getElementById("q-obs").value = "";
  document.getElementById("q-busca").value = "";
  quoteSelecionados = {}; quoteSubsOff = {};
  quoteDesconto = 0; quoteDescontoOriginal = 0; quoteEntrada = 0;
  quoteNavPath = [];
  document.querySelectorAll(".quote-form-body .err").forEach(el => el.classList.remove("err"));

  document.getElementById("q-btn-excluir").style.display = id ? "inline-block" : "none";
  document.getElementById("q-btn-gerar-contrato").style.display = id ? "" : "none";
  document.getElementById("q-btn-aprovacao").style.display = id ? "" : "none";
  document.getElementById("quote-builder-title").textContent = id ? t("quotes.editTitle") : t("quotes.newTitle");

  if (id) {
    const q = quotes.find(x => x.id === id);
    if (q) {
      document.getElementById("q-lead-id").value = q.leadId || "";
      quoteLeadSearch.value = q.client || "";
      document.getElementById("q-nome").value = q.client || "";
      document.getElementById("q-email").value = q.email || "";
      document.getElementById("q-status").value = q.status || "Enviada";
      document.getElementById("q-consultor").value = q.consultorName || "";
      document.getElementById("q-consultor-email").value = q.consultorEmail || "";
      document.getElementById("q-emissao").value = q.emissao || "";
      document.getElementById("q-validade").value = q.validade || "";
      quoteAplicaLimiteValidade();
      document.getElementById("q-obs").value = q.observacoes || "";
      (q.itemsDetail || []).forEach(l => {
        if (!l.id) return;
        quoteSelecionados[l.id] = l.qtd || 1;
        if (Array.isArray(l.removidos) && l.removidos.length) quoteSubsOff[l.id] = l.removidos.slice();
      });
      /* desconto = linha(s) de total negativo guardadas junto dos itens */
      quoteDescontoOriginal = Math.round((q.itemsDetail || []).reduce((a, l) => a + (Number(l.total) < 0 && !l.entrada ? -Number(l.total) : 0), 0) * 100) / 100;
      quoteDesconto = quoteDescontoOriginal;
      quoteEntrada = Math.round((q.itemsDetail || []).reduce((a, l) => a + (l.entrada ? -Number(l.total) || 0 : 0), 0) * 100) / 100;
    }
  }

  if (id) quoteAbreNoPrimeiroMarcado();
  if (!id) initQuoteBuilderDefaults();
  quoteMontaCatalogo();
  renderQuoteContractsPanel(id ? quotes.find(x => x.id === id) : null);
  quoteAplicaBloqueio(id ? quotes.find(x => x.id === id) : null);
  if (!quoteMotivoBloqueio(id ? quotes.find(x => x.id === id) : null)) document.getElementById("q-nome").focus();
}

document.getElementById("btn-new-quote").addEventListener("click", () => openQuoteBuilder(null));
document.getElementById("q-btn-voltar").addEventListener("click", () => { openQuoteList(); renderQuotes(); });

document.getElementById("q-btn-excluir").addEventListener("click", async () => {
  const id = document.getElementById("q-id").value;
  if (!id || !confirm(t("quotes.confirmDelete"))) return;
  quotes = quotes.filter(q => q.id !== id);
  await deleteQuoteRemote(id);
  openQuoteList();
  renderQuotes();
});

/* ---- puxar dados de um lead existente (busca por nome/e-mail) ---- */
const quoteLeadSearch = document.getElementById("quote-lead-search");
const quoteLeadResults = document.getElementById("quote-lead-results");
const quoteLeadIdField = document.getElementById("q-lead-id");

function renderQuoteLeadSearchResults(query) {
  const q = query.trim().toLowerCase();
  /* campo vazio: mostra os leads mais recentes pra escolher sem digitar */
  const matches = (q
    ? leads.filter(l => (l.name && l.name.toLowerCase().includes(q)) || (l.email && l.email.toLowerCase().includes(q)) || (l.phone && l.phone.replace(/\D/g, "").includes(q.replace(/\D/g, "") || "x")))
    : leads.slice().sort((a, b) => b.createdAt - a.createdAt)
  ).slice(0, 8);
  quoteLeadResults.innerHTML = matches.length
    ? matches.map(l => `
      <div class="enr-lead-result-item" data-id="${l.id}">
        <div>${escapeHtml(l.name)}</div>
        <div class="sub">${escapeHtml(l.email || l.phone || t("enr.noContact"))}</div>
      </div>`).join("")
    : `<div class="enr-lead-result-empty">${t("enr.noLeadFound")}</div>`;
  quoteLeadResults.classList.add("open");
}

quoteLeadSearch.addEventListener("input", () => {
  quoteLeadIdField.value = "";
  document.getElementById("q-lead-summary").hidden = true;
  renderQuoteLeadSearchResults(quoteLeadSearch.value);
});
quoteLeadSearch.addEventListener("focus", () => renderQuoteLeadSearchResults(quoteLeadSearch.value));
quoteLeadSearch.addEventListener("blur", () => {
  setTimeout(() => quoteLeadResults.classList.remove("open"), 150);
});
quoteLeadResults.addEventListener("mousedown", e => {
  const item = e.target.closest(".enr-lead-result-item[data-id]");
  if (!item) return;
  const lead = leads.find(l => l.id === item.dataset.id);
  if (!lead) return;
  quoteLeadIdField.value = lead.id;
  quoteLeadSearch.value = lead.name;
  quotePullFromLead(lead);
  quoteLeadResults.classList.remove("open");
});

function leadPhoneText(l) {
  return l.phone || [l.phoneDdd, l.phoneNumber].filter(Boolean).join(" ");
}

/* escolher um lead preenche os dados do estudante e o consultor responsável
   por ele, e mostra um resumo do que foi puxado */
function quotePullFromLead(lead) {
  document.getElementById("q-nome").value = lead.name || "";
  document.getElementById("q-email").value = lead.email || "";
  const owner = lead.consultorId ? users.find(u => u.id === lead.consultorId) : null;
  if (owner) {
    document.getElementById("q-consultor").value = owner.name || "";
    document.getElementById("q-consultor-email").value = owner.email || "";
  }
  document.querySelectorAll("#q-nome, #q-email, #q-consultor, #q-consultor-email").forEach(el => el.classList.remove("err"));
  const bits = [leadPhoneText(lead), lead.email, lead.status ? statusLabel(lead.status) : "", lead.temperature ? statusLabel(lead.temperature) : ""].filter(Boolean);
  const box = document.getElementById("q-lead-summary");
  box.innerHTML = `<strong>${escapeHtml(t("quotes.leadPulled"))}</strong> ${escapeHtml(lead.name)}${bits.length ? ` · ${escapeHtml(bits.join(" · "))}` : ""}${owner ? `<br>${escapeHtml(t("quotes.leadOwner"))}: ${escapeHtml(owner.name)}` : ""}`;
  box.hidden = false;
  if (typeof quoteRenderSheet === "function") quoteRenderSheet();
}

/* ============================================================
   PRODUTOS — catálogo (Cotações Peregrinos) + montador de cotação
   Estrutura inspirada em https://claude.ai/artifact/TP2symvqqkocx5MCh2Peqa
   Os dados agora vivem no Supabase (tabela catalog_items),
   compartilhados entre todos os usuários — sem sincronização
   automática com o artifact, que mantém seu próprio banco.
   ============================================================ */
function catalogFromDb(r) {
  return {
    id: r.id, nome: r.nome, categoria: r.categoria, destino: r.destino,
    subgrupo: r.subgrupo || "", turno: r.turno || "", unidade: r.unidade,
    preco: Number(r.preco) || 0, ordem: r.ordem, detalhe: r.detalhe || "",
    qtdFixa: !!r.qtd_fixa, qtdPadrao: r.qtd_padrao || 1, ativo: r.ativo,
    subs: Array.isArray(r.subs) ? r.subs : [], escolaCodigo: r.escola_codigo || "",
    folderId: r.folder_id || null,
  };
}
function catalogToDb(p) {
  return {
    id: p.id, nome: p.nome, categoria: p.categoria, destino: p.destino,
    subgrupo: p.subgrupo, turno: p.turno, unidade: p.unidade, preco: p.preco,
    ordem: p.ordem, detalhe: p.detalhe, qtd_fixa: p.qtdFixa, qtd_padrao: p.qtdPadrao,
    ativo: p.ativo, subs: p.subs, escola_codigo: p.escolaCodigo || null,
    folder_id: p.folderId || null,
  };
}

async function loadCatalog() {
  const { data, error } = await supabase.from("catalog_items").select("*");
  if (error) { console.error("Erro ao carregar catálogo:", error); return []; }
  return data.map(catalogFromDb);
}
async function saveCatalogItem(item) {
  const { error } = await supabase.from("catalog_items").upsert(catalogToDb(item));
  if (error) console.error("Erro ao salvar produto:", error);
  return !error;
}
async function deleteCatalogItemRemote(id) {
  const { error } = await supabase.from("catalog_items").delete().eq("id", id);
  if (error) console.error("Erro ao excluir produto:", error);
}

let catalog = [];
let catalogFolders = [];
let catalogNavPath = [];   /* ids das pastas abertas, da raiz até a atual */

/* ---- pastas reais do catálogo: País › Cidade › Cursos|Faculdade|Acomodação › Escola › Plano › Turno › produtos.
   Tela, copiar/colar e arrastar: catalogo-pastas.js e catalogo-explorer.js. Os campos antigos dos produtos
   (categoria, destino, subgrupo, turno, escola_codigo) são derivados da pasta — no banco por gatilho e aqui
   por cfApplyLegacy — porque Cotação, Comparativo e páginas públicas ainda leem esses campos. ---- */
function folderFromDb(r) {
  return { id: r.id, parentId: r.parent_id || null, kind: r.kind, nome: r.nome, ordem: r.ordem || 0, escolaCodigo: r.escola_codigo || "" };
}
function folderToDb(f) {
  return { id: f.id, parent_id: f.parentId || null, kind: f.kind, nome: f.nome, ordem: f.ordem, escola_codigo: f.escolaCodigo || null };
}
async function loadCatalogFolders() {
  const { data, error } = await supabase.from("catalog_folders").select("*");
  if (error) { console.error("Erro ao carregar pastas do catálogo:", error); return []; }
  return data.map(folderFromDb);
}
const cfById = id => (id ? catalogFolders.find(f => f.id === id) || null : null);
const cfSort = (a, b) => (a.ordem - b.ordem) || a.nome.localeCompare(b.nome);
const cfKids = pid => catalogFolders.filter(f => (f.parentId || null) === (pid || null)).sort(cfSort);
/* da raiz até a pasta (inclusive) */
function cfChain(id) {
  const out = [];
  let f = cfById(id);
  while (f && out.length < 20) { out.unshift(f); f = cfById(f.parentId); }
  return out;
}
function cfApplyLegacy(p) {
  const chain = p.folderId ? cfChain(p.folderId) : [];
  if (!chain.length) return;
  let cidade = "", escola = "", turno = "", cod = "", renov = false;
  chain.forEach(f => {
    if (f.kind === "cidade" && !cidade) cidade = f.nome;
    if (f.kind === "escola") { escola = f.nome; cod = f.escolaCodigo || ""; }
    if (f.kind === "plano" && /^renova/i.test(f.nome)) renov = true;
    if (f.kind === "turno") turno = f.nome;
  });
  p.categoria = chain[0].nome || "Outros";
  p.destino = cidade || (chain[1] && chain[1].nome) || "Todos";
  p.subgrupo = escola;
  p.turno = !turno ? "" : renov ? `${turno} · Renovação` : turno;
  p.escolaCodigo = cod;
}
function cfRecomputeAll() { catalog.forEach(cfApplyLegacy); }

const CATALOG_ICONS = {
  categoria: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>`,
  destino: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>`,
  escola: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10 12 5 2 10l10 5 10-5Z"/><path d="M6 12v5c0 1.5 2.7 3 6 3s6-1.5 6-3v-5"/></svg>`,
  turno: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`,
};
/* cor fixa por nível da árvore — padroniza visualmente (mesmo nível =
   mesma cor sempre) e dá contraste entre categoria/destino/escola/turno */
const CATALOG_KIND_COLORS = {
  categoria: "#3167A1",
  destino: "#0EA5E9",
  escola: "#8B5CF6",
  turno: "#F59E0B",
};

/* ---- estatísticas ---- */
function renderProductsDashboard() {
  document.getElementById("products-stat-total").textContent = catalog.length;
  document.getElementById("products-stat-active").textContent = catalog.filter(p => p.ativo).length;
  const destinos = new Set(catalog.filter(p => p.destino && p.destino !== "Todos").map(p => p.destino));
  document.getElementById("products-stat-destinos").textContent = destinos.size;
}

/* ---- árvore hierárquica compartilhada: Categoria > Destino > Escola > Turno > Itens ---- */
function buildCatalogTree(lista) {
  const categorias = [];
  const acha = (arr, nome) => arr.find(x => x.nome === nome) || null;
  lista.forEach(p => {
    const cn = p.categoria || "Outros", dn = p.destino || "Todos", en = p.subgrupo || "", tn = p.turno || "";
    let c = acha(categorias, cn);
    if (!c) { c = { nome: cn, destinos: [] }; categorias.push(c); }
    let d = acha(c.destinos, dn);
    if (!d) { d = { nome: dn, escolas: [] }; c.destinos.push(d); }
    let e = acha(d.escolas, en);
    if (!e) { e = { nome: en, turnos: [] }; d.escolas.push(e); }
    let t = acha(e.turnos, tn);
    if (!t) { t = { nome: tn, itens: [] }; e.turnos.push(t); }
    t.itens.push(p);
  });
  return categorias;
}

/* ---- lista administrativa do catálogo (mesma árvore de 4 níveis) ---- */
const catalogListEl = document.getElementById("catalog-list");

function adminItemCardHtml(p, isAdmin) {
  const subs = p.subs.length;
  const actions = isAdmin ? `
    <div class="acts">
      <button type="button" class="btn btn-ghost btn-sm prod-eye${p.ativo ? "" : " is-off"}" data-act="vis" data-id="${p.id}" title="${p.ativo ? t("products.hideTip") : t("products.showTip")}" aria-label="${p.ativo ? t("products.hideTip") : t("products.showTip")}">${p.ativo ? CATALOG_ICON_EYE : CATALOG_ICON_EYE_OFF}</button>
      <button type="button" class="btn btn-ghost btn-sm" data-act="edit" data-id="${p.id}">${t("common.edit")}</button>
      <button type="button" class="btn btn-ghost btn-sm" data-act="dup" data-id="${p.id}">${t("common.duplicate")}</button>
      <button type="button" class="btn btn-danger btn-sm" data-act="del" data-id="${p.id}">${t("common.delete")}</button>
    </div>` : "";
  const chips = [
    `<span class="prod-chip">${t("products.byUnit")} ${escapeHtml(p.unidade)}</span>`,
    subs ? `<span class="prod-chip">${subs} ${subs > 1 ? t("products.subitemPlural") : t("products.subitemSingular")}</span>` : "",
    p.qtdFixa ? `<span class="prod-chip">${t("products.fixedQtyTag")}</span>` : "",
    p.ativo ? "" : `<span class="prod-chip prod-chip-off">${t("products.hiddenTag")}</span>`,
  ].join("");
  return `
    <div class="prod-card${p.ativo ? "" : " off"}">
      <div class="prod-card-top">
        <div class="nm">${escapeHtml(p.nome)}</div>
        <div class="pr">${currency(p.preco)}</div>
      </div>
      ${p.detalhe ? `<p class="prod-desc">${escapeHtml(p.detalhe)}</p>` : ""}
      <div class="prod-chips">${chips}</div>
      ${actions}
    </div>`;
}

const CATALOG_ICON_EYE = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>`;
const CATALOG_ICON_EYE_OFF = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9.9 5.2A10.6 10.6 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6A16.7 16.7 0 0 0 2 12s3.6 7 10 7a10 10 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/><path d="M3 3l18 18"/></svg>`;
const CATALOG_BOX_ICON_RENAME = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`;
const CATALOG_BOX_ICON_DUPLICATE = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
const CATALOG_BOX_ICON_DELETE = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>`;

async function bulkSaveCatalogItemsRemote(items) {
  if (!items.length) return;
  const { error } = await supabase.from("catalog_items").upsert(items.map(catalogToDb));
  if (error) console.error("Erro ao salvar produtos em massa:", error);
  return !error;
}
async function bulkDeleteCatalogItemsRemote(ids) {
  if (!ids.length) return;
  const { error } = await supabase.from("catalog_items").delete().in("id", ids);
  if (error) console.error("Erro ao excluir produtos em massa:", error);
  return !error;
}
/* ---- modal de produto (com subitens dinâmicos) ---- */
const productModalBackdrop = document.getElementById("product-modal-backdrop");
const productForm = document.getElementById("product-form");
const productBtnDelete = document.getElementById("product-btn-delete");
const productSubsList = document.getElementById("product-subs-list");

function subRowHtml(s) {
  s = s || { nome: "", valor: 0 };
  return `
    <div class="sub-row" data-sub>
      <input type="text" data-sf="nome" placeholder="Nome do subitem" value="${escapeHtml(s.nome)}">
      <input type="number" step="0.01" min="0" data-sf="valor" placeholder="0,00" value="${Number(s.valor) || 0}">
      <button type="button" class="btn btn-icon" data-act="delsub" title="${t("products.removeSubitem")}">&times;</button>
    </div>`;
}

/* subitens padrão dos cursos de escola (o que está incluso no valor do curso).
   "General English 25 weeks" não entra: o valor muda de produto pra produto,
   então é cadastrado em cada um. */
const DEFAULT_PRODUCT_SUBS = [
  { nome: "Admission Fee", valor: 50 },
  { nome: "Health Insurance", valor: 150 },
  { nome: "Learner Protection", valor: 150 },
  { nome: "TIE Exam", valor: 130 },
  { nome: "Material (1st. book included)", valor: 50 },
  { nome: "Holidays", valor: 0 },
];
/* acrescenta os padrões que ainda não estão na lista (compara pelo nome) */
function addDefaultProductSubs() {
  const current = readProductSubs();
  const have = new Set(current.map(x => x.nome.trim().toLowerCase()));
  renderProductSubs([...current, ...DEFAULT_PRODUCT_SUBS.filter(d => !have.has(d.nome.toLowerCase()))]);
}
function renderProductSubs(subs) {
  productSubsList.innerHTML = (subs || []).map(subRowHtml).join("");
}

document.getElementById("btn-add-default-subs").addEventListener("click", addDefaultProductSubs);
document.getElementById("btn-add-sub").addEventListener("click", () => {
  productSubsList.insertAdjacentHTML("beforeend", subRowHtml());
});
productSubsList.addEventListener("click", e => {
  const btn = e.target.closest('button[data-act="delsub"]');
  if (btn) btn.closest("[data-sub]").remove();
});

/* "Pasta" do produto: lista só as pastas que podem guardar produtos (turnos, pastas livres,
   fornecedores de acomodação e qualquer pasta que ainda não tenha subpastas) */
function cfFolderLabel(f) { return cfChain(f.id).map(x => x.nome).join(" › "); }
function cfCanHoldItems(f) {
  if (f.kind === "turno" || f.kind === "grupo") return true;
  if (catalog.some(p => p.folderId === f.id)) return true;
  return cfKids(f.id).length === 0;
}
function renderProductFolderOptions(selectedId) {
  const sel = document.getElementById("product-field-pasta");
  const opts = catalogFolders.filter(f => cfCanHoldItems(f) || f.id === selectedId)
    .map(f => ({ id: f.id, label: cfFolderLabel(f) }))
    .sort((a, b) => a.label.localeCompare(b.label, "pt"));
  sel.innerHTML = opts.map(o => `<option value="${o.id}">${escapeHtml(o.label)}</option>`).join("");
  sel.value = selectedId && opts.some(o => o.id === selectedId) ? selectedId : (opts[0] ? opts[0].id : "");
  updateProductSchoolLine();
}
function updateProductSchoolLine() {
  const f = cfById(document.getElementById("product-field-pasta").value);
  const chain = f ? cfChain(f.id) : [];
  const esc = chain.find(x => x.kind === "escola");
  const sc = esc && esc.escolaCodigo ? schools.find(x => x.codigo === esc.escolaCodigo) : null;
  document.getElementById("product-pasta-hint").textContent = sc
    ? `Escola vinculada (comparativo): ${sc.nome} — ${sc.destino}`
    : "Este produto não está ligado a uma escola cadastrada.";
}
document.getElementById("product-field-pasta").addEventListener("change", () => {
  updateProductSchoolLine();
  const f = cfById(document.getElementById("product-field-pasta").value);
  if (f && cfChain(f.id).some(x => x.kind === "escola" && x.escolaCodigo) && readProductSubs().length === 0) addDefaultProductSubs();
});

/* abre o cadastro; folderId = pasta onde o produto nasce (a pasta aberta na tela) */
function openProductModal(id, folderId) {
  productForm.reset();
  if (id) {
    const p = catalog.find(p => p.id === id);
    document.getElementById("product-modal-title").textContent = t("products.editTitle");
    document.getElementById("product-id").value = p.id;
    document.getElementById("product-field-name").value = p.nome;
    document.getElementById("product-field-unidade").value = p.unidade;
    document.getElementById("product-field-preco").value = p.preco;
    document.getElementById("product-field-ordem").value = p.ordem;
    document.getElementById("product-field-qtdpadrao").value = p.qtdPadrao;
    document.getElementById("product-field-detalhe").value = p.detalhe;
    document.getElementById("product-field-qtdfixa").checked = p.qtdFixa;
    document.getElementById("product-field-ativo").checked = p.ativo;
    renderProductSubs(p.subs);
    renderProductFolderOptions(p.folderId);
    productBtnDelete.style.display = "inline-block";
  } else {
    document.getElementById("product-modal-title").textContent = t("products.newTitle");
    document.getElementById("product-id").value = "";
    document.getElementById("product-field-ordem").value = 100;
    document.getElementById("product-field-qtdpadrao").value = 1;
    document.getElementById("product-field-qtdfixa").checked = true;
    document.getElementById("product-field-ativo").checked = true;
    renderProductSubs([]);
    renderProductFolderOptions(folderId || null);
    productBtnDelete.style.display = "none";
  }
  productModalBackdrop.classList.add("open");
  document.getElementById("product-field-name").focus();
}

function closeProductModal() { productModalBackdrop.classList.remove("open"); }

document.getElementById("btn-new-catalog-item").addEventListener("click", () => openProductModal(null, catalogNavPath[catalogNavPath.length - 1] || null));
document.getElementById("product-modal-close").addEventListener("click", closeProductModal);
document.getElementById("product-btn-cancel").addEventListener("click", closeProductModal);
productModalBackdrop.addEventListener("click", e => { if (e.target === productModalBackdrop) closeProductModal(); });

function readProductSubs() {
  const subs = [];
  productSubsList.querySelectorAll("[data-sub]").forEach(row => {
    const nome = row.querySelector('[data-sf="nome"]').value.trim();
    const valor = parseFloat(row.querySelector('[data-sf="valor"]').value) || 0;
    if (nome) subs.push({ nome, valor });
  });
  return subs;
}

productForm.addEventListener("submit", async e => {
  e.preventDefault();
  const id = document.getElementById("product-id").value;
  const folderId = document.getElementById("product-field-pasta").value;
  if (!folderId) { alert("Escolha a pasta onde o produto vai ficar."); return; }
  const data = {
    nome: document.getElementById("product-field-name").value.trim(),
    unidade: document.getElementById("product-field-unidade").value.trim() || "unidade",
    preco: parseFloat(document.getElementById("product-field-preco").value) || 0,
    ordem: parseInt(document.getElementById("product-field-ordem").value, 10) || 100,
    detalhe: document.getElementById("product-field-detalhe").value.trim(),
    qtdFixa: document.getElementById("product-field-qtdfixa").checked,
    qtdPadrao: Math.max(1, parseInt(document.getElementById("product-field-qtdpadrao").value, 10) || 1),
    ativo: document.getElementById("product-field-ativo").checked,
    subs: readProductSubs(),
    folderId,
  };
  let item;
  if (id) {
    item = catalog.find(p => p.id === id);
    Object.assign(item, data);
  } else {
    item = { id: uid(), categoria: "", destino: "", subgrupo: "", turno: "", escolaCodigo: "", ...data };
    catalog.push(item);
  }
  cfApplyLegacy(item);
  renderCatalogList();
  quoteMontaDestinos();
  quoteMontaCatalogo();
  closeProductModal();
  await saveCatalogItem(item);
});

productBtnDelete.addEventListener("click", async () => {
  const id = document.getElementById("product-id").value;
  if (!id || !confirm(t("products.confirmDeleteSimple"))) return;
  catalog = catalog.filter(p => p.id !== id);
  renderCatalogList();
  quoteMontaDestinos();
  quoteMontaCatalogo();
  closeProductModal();
  await deleteCatalogItemRemote(id);
});

/* ============================================================
   MONTADOR DE COTAÇÃO (dentro de Produtos › Nova Cotação)
   ============================================================ */
let quoteSelecionados = {};   /* id -> quantidade */
/* Kit: o time pode tirar itens do kit na hora de montar o orçamento. id do kit -> nomes dos itens tirados.
   O valor de cada item tirado sai do preço do kit (e portanto do total). */
let quoteSubsOff = {};
const quoteEhKit = p => /kit/i.test(p.nome || "") && (p.subs || []).length > 0;
function quoteSubsTirados(p) { return (quoteSubsOff[p.id] || []); }
function quoteSubsMantidos(p) { const off = quoteSubsTirados(p); return (p.subs || []).filter(sb => !off.includes(sb.nome)); }
/* preço unitário que vale: o do catálogo menos o valor dos itens tirados do kit */
function quotePrecoUnit(p) {
  const base = Number(p.preco) || 0;
  if (!quoteEhKit(p)) return base;
  const off = quoteSubsTirados(p);
  const tirado = (p.subs || []).filter(sb => off.includes(sb.nome)).reduce((a, sb) => a + (Number(sb.valor) || 0), 0);
  return Math.max(0, Math.round((base - tirado) * 100) / 100);
}

function quoteAtivos() {
  /* o ADM enxerga também os itens ocultos para consultores (aparecem com a etiqueta "Oculto") */
  return typeof cxIsAdmin === "function" && cxIsAdmin() ? catalog : catalog.filter(p => p.ativo);
}

/* o filtro por destino saiu: a navegação por pastas faz esse papel */
function quoteMontaDestinos() {}

function quoteItemHtml(p, comCaminho) {
  const on = Object.prototype.hasOwnProperty.call(quoteSelecionados, p.id);
  const qtd = on ? quoteSelecionados[p.id] : (p.qtdPadrao || 1);
  return `
    <div class="q-opt${on ? " on" : ""}" data-id="${p.id}">
      <input type="checkbox" data-role="pick" data-id="${p.id}"${on ? " checked" : ""} aria-label="${escapeHtml(p.nome)}">
      <span class="body">
        ${comCaminho ? `<span class="cq-path">${escapeHtml(quotePathLabel(p))}</span>` : ""}
        <span class="nm">${escapeHtml(p.nome)}${p.ativo ? "" : ` <span class="prod-chip prod-chip-off">${t("products.hiddenTag")}</span>`}</span>
        ${p.detalhe ? `<span class="dt">${escapeHtml(p.detalhe)}</span>` : ""}
        ${p.qtdFixa ? "" : `<span class="q-qty"><label for="qq-${p.id}">Quantidade (${escapeHtml(p.unidade)}s):</label><input type="number" min="1" step="1" id="qq-${p.id}" data-role="qty" data-id="${p.id}" value="${qtd}"></span>`}
      </span>
      <span class="pr">${currency(p.preco)}<em>por ${escapeHtml(p.unidade)}</em>${on && !p.qtdFixa ? quoteSubtotalHtml(p, qtd) : ""}</span>
    </div>`;
}
/* total do item: quantidade × preço (aparece só nos itens marcados com quantidade livre) */
function quoteSubtotalHtml(p, qtd) {
  const q = Math.max(1, parseInt(qtd, 10) || 1);
  return `<b class="q-sub" data-sub-for="${p.id}">${q} × ${currency(p.preco)} = ${currency(q * (Number(p.preco) || 0))}</b>`;
}

const quoteCatalogEl = document.getElementById("quote-catalog");
const quoteCrumbsEl = document.getElementById("quote-crumbs");
const quoteSheetEl = document.getElementById("quote-sheet");

/* catálogo em tela dividida: à esquerda as MESMAS pastas de Produtos (País › Cidade › Cursos|Faculdade|
   Acomodação › Escola › Plano › Turno) até as tabelas de preço; à direita a prévia da cotação */
let quoteNavPath = [];      /* ids das pastas abertas */
let quoteShowSubs = false;  /* mostrar os subitens na prévia */
const quoteTem = id => Object.prototype.hasOwnProperty.call(quoteSelecionados, id);

function quoteSubtreeSet(fid) { return new Set(cfSubtreeIds(fid)); }
function quoteFolderCount(fid) {
  const ids = quoteSubtreeSet(fid);
  const its = quoteAtivos().filter(p => ids.has(p.folderId));
  return { total: its.length, marcados: its.filter(p => quoteTem(p.id)).length };
}
function quotePathLabel(p) {
  return p.folderId ? cfChain(p.folderId).map(f => f.nome).join(" › ") : [p.categoria, p.destino, p.subgrupo, p.turno].filter(Boolean).join(" › ");
}
/* abre a pasta do primeiro item marcado (ao editar uma cotação já salva) */
function quoteAbreNoPrimeiroMarcado() {
  const p = quoteAtivos().find(x => quoteTem(x.id) && x.folderId);
  quoteNavPath = p ? cfChain(p.folderId).map(f => f.id) : [];
}

function quoteMontaCatalogo() {
  const termo = (document.getElementById("q-busca").value || "").trim().toLowerCase();
  const ativos = quoteAtivos();

  if (termo) {
    quoteCrumbsEl.innerHTML = "";
    const res = ativos.filter(p => [p.nome, p.detalhe, quotePathLabel(p)].join(" ").toLowerCase().includes(termo))
      .sort((a, b) => a.ordem - b.ordem);
    quoteCatalogEl.innerHTML = res.length
      ? `<p class="cq-hint">${res.length} resultado(s), em todas as pastas</p><div class="cq-items">${res.map(p => quoteItemHtml(p, true)).join("")}</div>`
      : `<p class="muted-note">${t("quotes.noServiceFound1")} "${escapeHtml(termo)}".</p>`;
    quoteAtualizaPrevia();
    return;
  }

  /* o caminho aberto precisa continuar existindo */
  let parent = null;
  for (const id of quoteNavPath) {
    const f = cfById(id);
    if (!f || (f.parentId || null) !== parent) { quoteNavPath = []; break; }
    parent = id;
  }
  const cur = quoteNavPath[quoteNavPath.length - 1] || null;

  const crumbs = [{ l: t("common.catalogRoot"), i: -1 }, ...quoteNavPath.map((id, k) => ({ l: (cfById(id) || {}).nome || "?", i: k }))];
  quoteCrumbsEl.innerHTML = `<div class="cat-breadcrumb">${crumbs.map((c, k) =>
    `${k ? '<span class="cat-crumb-sep">›</span>' : ""}<button type="button" class="cat-crumb${k === crumbs.length - 1 ? " active" : ""}" data-qcrumb="${c.i}">${escapeHtml(c.l)}</button>`).join("")}</div>`;

  const kids = cfKids(cur).map(f => ({ f, ...quoteFolderCount(f.id) })).filter(x => x.total > 0);
  const its = (cur ? ativos.filter(p => p.folderId === cur) : ativos.filter(p => !p.folderId || !cfById(p.folderId)))
    .sort((a, b) => a.ordem - b.ordem);
  let html = "";
  if (kids.length) {
    html += `<div class="cat-box-grid">${kids.map(({ f, total, marcados }) => {
      const k = CF_KINDS[f.kind] || CF_KINDS.grupo;
      return `<div class="cat-box-wrap">${marcados ? `<span class="cq-pill">${marcados} ${t("quotes.inQuote")}</span>` : ""}
        <button type="button" class="cat-box" data-qnav="${f.id}" style="--box-color:${k.color}" title="${escapeHtml(k.label)}">
          <span class="cat-box-icon">${cfKindIcon(f)}</span>
          <span class="cat-box-name">${escapeHtml(f.nome)}</span>
          <span class="cat-box-count">${total} ${total === 1 ? "produto" : "produtos"}</span>
        </button></div>`;
    }).join("")}</div>`;
  }
  if (its.length) html += `<div class="cq-items">${its.map(p => quoteItemHtml(p, false)).join("")}</div>`;
  if (!kids.length && !its.length) html = `<p class="muted-note">${t("quotes.noServiceForDestination")}</p>`;
  if (!cur && kids.length) html += `<p class="cq-hint">Escolha o país, a cidade, o tipo (cursos, faculdade ou acomodação), a escola, o plano e o turno até chegar às tabelas de preço.</p>`;
  quoteCatalogEl.innerHTML = html;
  quoteAtualizaPrevia();
}

function quotePorId(id) { return catalog.find(p => p.id === id) || null; }

/* nome da escola do produto (pelo cadastro, via código; reserva: o texto do produto) */
function quoteSchoolName(p) {
  const sc = p.escolaCodigo ? schools.find(x => x.codigo === p.escolaCodigo) : null;
  return (sc && sc.nome) || p.subgrupo || "";
}
/* "Escola · turno" que vai logo abaixo do nome do curso na cotação */
function quoteItemMetaHtml(p) {
  const meta = [quoteSchoolName(p), p.turno].filter(Boolean);
  return meta.length ? `<div class="item-meta"><b>${escapeHtml(meta[0])}</b>${meta.length > 1 ? ` · ${escapeHtml(meta.slice(1).join(" · "))}` : ""}</div>` : "";
}

function quoteLinhas() {
  const out = [];
  quoteAtivos().forEach(p => {
    if (!Object.prototype.hasOwnProperty.call(quoteSelecionados, p.id)) return;
    const q = p.qtdFixa ? 1 : Math.max(1, parseInt(quoteSelecionados[p.id], 10) || 1);
    const preco = quotePrecoUnit(p);
    out.push({ p, qtd: q, preco, total: Math.round(q * preco * 100) / 100 });
  });
  /* a escola vem sempre primeiro; depois os serviços extras (acomodação, kit...) — a ordem
     dentro de cada grupo é a do catálogo */
  return out.sort((a, b) => (quoteSchoolName(a.p) ? 0 : 1) - (quoteSchoolName(b.p) ? 0 : 1));
}
/* desconto: limite por função (Consultor € 300, Gerente € 300, ADM sem limite). O banco confere o mesmo limite. */
let quoteDesconto = 0;            /* desconto digitado */
let quoteDescontoOriginal = 0;    /* desconto que a cotação já tinha ao abrir (dado por alguém com limite maior) */
/* entrada: valor já pago pelo cliente, descontado do total. Qualquer função pode preencher (sem limite). */
let quoteEntrada = 0;
function quoteEntradaAplicado() {
  const e = Math.round((Number(quoteEntrada) || 0) * 100) / 100;
  return Math.max(0, Math.min(e, quoteSubtotal() - quoteDescontoAplicado()));
}
function quoteDescontoLimite() {
  const r = session && session.role;
  return r === "ADM" ? Infinity : r === "Gerente" ? 300 : r === "Consultor" ? 300 : 0;
}
const quoteDescontoMax = () => Math.max(quoteDescontoLimite(), quoteDescontoOriginal);
function quoteSubtotal() { return quoteLinhas().reduce((a, l) => a + l.total, 0); }
/* desconto que vale: nunca passa do limite do perfil nem do subtotal */
function quoteDescontoAplicado() {
  const d = Math.round((Number(quoteDesconto) || 0) * 100) / 100;
  return Math.max(0, Math.min(d, quoteSubtotal(), quoteDescontoMax()));
}
function quoteTotal() { return Math.round((quoteSubtotal() - quoteDescontoAplicado() - quoteEntradaAplicado()) * 100) / 100; }
function quoteAtualizaPrevia() {
  document.getElementById("quote-preview-total").textContent = currency(quoteTotal());
  quoteRenderSheet();
}

/* ---- prévia da cotação (lado direito) ---- */
let quoteSheetUltimo = null;   /* item acabado de marcar: pisca na tabela */
function quoteRenderSheet() {
  if (!quoteSheetEl) return;
  const val = id => (document.getElementById(id) || {}).value || "";
  const linhas = quoteLinhas();
  const total = quoteTotal();
  const emissao = val("q-emissao"), validade = val("q-validade"), obs = val("q-obs").trim();
  let h = `
    <div class="cq-doc-head">
      <img src="assets/peregrinos-logo.png" alt="Peregrinos Intercâmbio">
      <div class="t"><h3>COTAÇÃO</h3><div>${emissao ? `Emitida em ${escapeHtml(contratoDataBr(emissao))}` : ""}${validade ? ` · válida até ${escapeHtml(contratoDataBr(validade))}` : ""}</div></div>
    </div>
    <div class="cq-info">
      <div><div class="l">Estudante</div><div class="v">${escapeHtml(val("q-nome").trim() || "—")}</div></div>
      <div><div class="l">Consultor</div><div class="v">${escapeHtml(val("q-consultor").trim() || "—")}</div></div>
    </div>`;
  if (!linhas.length) {
    h += `<div class="cq-blank">A cotação está vazia.<br>Marque os serviços na lista ao lado e eles aparecem aqui, com o total sendo calculado na hora.</div>`;
  } else {
    h += `<table class="cq-table"><thead><tr><th>Serviço</th><th class="c">Qtd</th><th class="r">Unit.</th><th class="r">Total</th><th></th></tr></thead><tbody>`;
    linhas.forEach(({ p, qtd, preco: precoUn, total: tot }) => {
      const meta = [quoteSchoolName(p), p.turno].filter(Boolean).join(" · ") || [p.categoria, p.destino].filter(Boolean).join(" · ");
      h += `<tr class="${quoteSheetUltimo === p.id ? "new" : ""}">
        <td class="it"><b>${escapeHtml(p.nome)}</b>${meta ? `<small>${escapeHtml(meta)}</small>` : ""}</td>
        <td class="c">${p.qtdFixa ? 1 : `<span class="cq-qty"><button type="button" data-qs="dec" data-id="${p.id}" aria-label="Diminuir">−</button><input type="number" min="1" step="1" value="${qtd}" data-qs="qty" data-id="${p.id}" aria-label="Quantidade"><button type="button" data-qs="inc" data-id="${p.id}" aria-label="Aumentar">+</button></span>`}</td>
        <td class="r">${precoUn < (Number(p.preco) || 0) ? `<s class="cq-old">${currency(p.preco)}</s><br>` : ""}${currency(precoUn)}</td><td class="r"><b>${currency(tot)}</b></td>
        <td><button type="button" class="cq-x" data-qs="rm" data-id="${p.id}" title="Remover da cotação">×</button></td></tr>`;
      if (quoteEhKit(p)) {
        /* itens do kit com caixinha: desmarcar tira o item do orçamento e abate o valor do total */
        const off = quoteSubsTirados(p);
        h += `<tr class="kit-itens"><td colspan="5"><div class="kit-itens-t">O que vem no kit — desmarque para tirar do orçamento</div>${
          (p.subs || []).map(sb => {
            const tirado = off.includes(sb.nome);
            return `<label class="kit-item${tirado ? " off" : ""}"><input type="checkbox" data-qs="kitsub" data-id="${p.id}" data-sub="${escapeHtml(sb.nome)}"${tirado ? "" : " checked"}><span class="n">${escapeHtml(sb.nome)}</span><span class="v">${sb.valor ? currency(sb.valor) : "incluso"}</span></label>`;
          }).join("")}</div></td></tr>`;
      } else if (quoteShowSubs) {
        (p.subs || []).forEach(sb => { h += `<tr class="sub"><td colspan="3">↳ ${escapeHtml(sb.nome)}</td><td class="r">${sb.valor ? currency(sb.valor) : ""}</td><td></td></tr>`; });
        /* curso de escola sem subitens cadastrados: avisa em vez de deixar o espaço em branco */
        if (!(p.subs || []).length && quoteSchoolName(p) && p.turno) h += `<tr class="sub sub-vazio"><td colspan="5">↳ Este produto ainda não tem subitens cadastrados (o ADM preenche em Produtos).</td></tr>`;
      }
    });
    const sub = quoteSubtotal(), desc = quoteDescontoAplicado(), ent = quoteEntradaAplicado();
    const lim = quoteDescontoMax();
    h += `</tbody></table>
      <div class="cq-desc">
        <div class="cq-desc-row"><span>Subtotal</span><b id="quote-sheet-subtotal">${currency(sub)}</b></div>
        <label class="cq-desc-row"><span>Desconto (€)</span>
          <input type="number" min="0" step="0.01" id="quote-desconto" value="${desc ? desc : ""}" placeholder="0,00" ${lim === 0 ? "disabled" : ""}>
        </label>
        <small class="cq-desc-hint" id="quote-desconto-hint">${lim === 0 ? "Seu perfil não pode dar desconto." : lim === Infinity ? "Sem limite de desconto." : `Limite do seu perfil: até ${currency(lim)}.`}</small>
        <label class="cq-desc-row"><span>Entrada já paga (€)</span>
          <input type="number" min="0" step="0.01" id="quote-entrada" value="${ent ? ent : ""}" placeholder="0,00">
        </label>
        <small class="cq-desc-hint" id="quote-entrada-hint">Valor que o cliente já pagou. É descontado do total.</small>
        <div class="cq-desc-row cq-desc-line" id="quote-sheet-desc-line" ${desc ? "" : "hidden"}><span>Desconto aplicado</span><b id="quote-sheet-desc">− ${currency(desc)}</b></div>
        <div class="cq-desc-row cq-desc-line" id="quote-sheet-ent-line" ${ent ? "" : "hidden"}><span>Entrada já paga</span><b id="quote-sheet-ent">− ${currency(ent)}</b></div>
      </div>
      <div class="cq-desc-row cq-desc-line" id="quote-sheet-vt-line" ${ent ? "" : "hidden"}><span>Valor total</span><b id="quote-sheet-vt">${currency(sub - desc)}</b></div>
      <div class="cq-total"><span id="quote-sheet-total-label">${ent ? "Valor devido após a entrada" : "Total"}</span><b id="quote-sheet-total">${currency(total)}</b></div>
      <div class="cq-opts"><label><input type="checkbox" data-qs="subs" ${quoteShowSubs ? "checked" : ""}> mostrar subitens (o que está incluso)</label><button type="button" class="cq-clear" data-qs="clear">Limpar serviços</button></div>
      <div class="cq-valid">Os subitens não somam no total: o total é preço × quantidade.</div>`;
  }
  if (obs) h += `<div class="cq-obs"><div class="l">Observações</div>${escapeHtml(obs)}</div>`;
  quoteSheetEl.innerHTML = h;
  quoteSheetUltimo = null;
}
function quoteBumpTotal() {
  const t0 = document.getElementById("quote-sheet-total");
  if (t0) { t0.classList.add("bump"); setTimeout(() => t0.classList.remove("bump"), 260); }
}
["q-nome", "q-consultor", "q-emissao", "q-validade", "q-obs"].forEach(id => {
  const el = document.getElementById(id);
  if (el) el.addEventListener("input", quoteRenderSheet);
});

/* desconto: ao digitar só os totais mudam (o campo mantém o foco); ao sair do campo a prévia é redesenhada */
function quoteAtualizaTotaisSemRedesenhar() {
  const sub = quoteSubtotal(), desc = quoteDescontoAplicado(), ent = quoteEntradaAplicado(), total = quoteTotal();
  const set = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
  set("quote-sheet-subtotal", currency(sub));
  set("quote-sheet-desc", `− ${currency(desc)}`);
  const line = document.getElementById("quote-sheet-desc-line");
  if (line) line.hidden = !desc;
  set("quote-sheet-ent", `− ${currency(ent)}`);
  const entLine = document.getElementById("quote-sheet-ent-line");
  if (entLine) entLine.hidden = !ent;
  set("quote-sheet-total", currency(total));
  set("quote-sheet-vt", currency(sub - desc));
  const vtLine = document.getElementById("quote-sheet-vt-line");
  if (vtLine) vtLine.hidden = !ent;
  set("quote-sheet-total-label", ent ? "Valor devido após a entrada" : "Total");
  document.getElementById("quote-preview-total").textContent = currency(total);
}
quoteSheetEl.addEventListener("input", e => {
  if (e.target.id === "quote-entrada") {
    let v = parseFloat(String(e.target.value).replace(",", ".")) || 0;
    const hint = document.getElementById("quote-entrada-hint");
    const max = Math.max(0, quoteSubtotal() - quoteDescontoAplicado());
    if (v < 0) v = 0;
    if (v > max) {
      v = max; e.target.value = max;
      if (hint) { hint.textContent = "A entrada não pode passar do valor da cotação."; hint.style.color = "var(--danger)"; }
    } else if (hint) { hint.textContent = "Valor que o cliente já pagou. É descontado do total."; hint.style.color = ""; }
    quoteEntrada = v;
    quoteAtualizaTotaisSemRedesenhar();
    return;
  }
  if (e.target.id !== "quote-desconto") return;
  const max = quoteDescontoMax();
  let v = parseFloat(String(e.target.value).replace(",", ".")) || 0;
  const hint = document.getElementById("quote-desconto-hint");
  if (v < 0) v = 0;
  if (v > max) {
    v = max; e.target.value = max;
    if (hint) { hint.textContent = `Limite do seu perfil: até ${currency(max)}.`; hint.style.color = "var(--danger)"; }
  } else if (v > quoteSubtotal()) {
    v = quoteSubtotal(); e.target.value = v;
    if (hint) { hint.textContent = "O desconto não pode passar do subtotal."; hint.style.color = "var(--danger)"; }
  } else if (hint) hint.style.color = "";
  quoteDesconto = v;
  quoteAtualizaTotaisSemRedesenhar();
});
quoteSheetEl.addEventListener("change", e => {
  if (e.target.id === "quote-desconto" || e.target.id === "quote-entrada") quoteRenderSheet();
});

quoteSheetEl.addEventListener("click", e => {
  const b = e.target.closest("[data-qs]");
  if (!b) return;
  const id = b.dataset.id, act = b.dataset.qs;
  if (act === "rm") { delete quoteSelecionados[id]; delete quoteSubsOff[id]; }
  else if (act === "inc") quoteSelecionados[id] = (parseInt(quoteSelecionados[id], 10) || 1) + 1;
  else if (act === "dec") quoteSelecionados[id] = Math.max(1, (parseInt(quoteSelecionados[id], 10) || 1) - 1);
  else if (act === "clear") { if (!Object.keys(quoteSelecionados).length || !confirm("Tirar todos os serviços da cotação?")) return; quoteSelecionados = {}; quoteSubsOff = {}; quoteDesconto = 0; }
  else return;
  quoteMontaCatalogo();
  quoteBumpTotal();
});
quoteSheetEl.addEventListener("change", e => {
  const el = e.target, act = el.dataset.qs;
  if (act === "subs") { quoteShowSubs = el.checked; quoteRenderSheet(); return; }
  if (act === "kitsub") {
    const id = el.dataset.id, nome = el.dataset.sub;
    const lista = (quoteSubsOff[id] || []).filter(n => n !== nome);
    if (!el.checked) lista.push(nome);
    if (lista.length) quoteSubsOff[id] = lista; else delete quoteSubsOff[id];
    quoteAtualizaPrevia();
    quoteBumpTotal();
    return;
  }
  if (act === "qty") {
    quoteSelecionados[el.dataset.id] = Math.max(1, parseInt(el.value, 10) || 1);
    quoteMontaCatalogo();
    quoteBumpTotal();
  }
});

/* ---- lista (lado esquerdo) ---- */
/* digitando a quantidade o total já acompanha (sem esperar sair do campo) */
quoteCatalogEl.addEventListener("input", e => {
  const el = e.target;
  if (el.getAttribute("data-role") !== "qty") return;
  const id = el.getAttribute("data-id");
  const p = quotePorId(id);
  const v = parseInt(el.value, 10);
  if (!p || !(v >= 1) || !quoteTem(id)) return;
  quoteSelecionados[id] = v;
  const sub = quoteCatalogEl.querySelector(`[data-sub-for="${id}"]`);
  if (sub) sub.outerHTML = quoteSubtotalHtml(p, v);
  quoteAtualizaPrevia();
  quoteBumpTotal();
});

quoteCatalogEl.addEventListener("change", e => {
  const el = e.target, id = el.getAttribute("data-id");
  if (!id) return;
  if (el.getAttribute("data-role") === "pick") {
    const p = quotePorId(id);
    if (el.checked) { quoteSelecionados[id] = (p && p.qtdPadrao) || 1; quoteSheetUltimo = id; }
    else { delete quoteSelecionados[id]; delete quoteSubsOff[id]; }
    quoteMontaCatalogo();
    quoteBumpTotal();
    return;
  }
  if (el.getAttribute("data-role") === "qty") {
    const v = Math.max(1, parseInt(el.value, 10) || 1);
    el.value = v;
    if (quoteTem(id)) quoteSelecionados[id] = v;
    const p = quotePorId(id), sub = quoteCatalogEl.querySelector(`[data-sub-for="${id}"]`);
    if (p && sub) sub.outerHTML = quoteSubtotalHtml(p, v);
  }
  quoteAtualizaPrevia();
  quoteBumpTotal();
});

quoteCatalogEl.addEventListener("click", e => {
  const nav = e.target.closest("[data-qnav]");
  if (nav) { quoteNavPath = [...quoteNavPath, nav.dataset.qnav]; quoteMontaCatalogo(); return; }
  if (e.target.tagName === "INPUT" || e.target.tagName === "LABEL") return;
  const card = e.target.closest(".q-opt");
  if (!card) return;
  const chk = card.querySelector('input[data-role="pick"]');
  if (!chk) return;
  chk.checked = !chk.checked;
  chk.dispatchEvent(new Event("change", { bubbles: true }));
});
quoteCrumbsEl.addEventListener("click", e => {
  const c = e.target.closest("[data-qcrumb]");
  if (!c) return;
  const k = parseInt(c.dataset.qcrumb, 10);
  quoteNavPath = k < 0 ? [] : quoteNavPath.slice(0, k + 1);
  quoteMontaCatalogo();
});

let quoteBuscaTimer = null;
document.getElementById("q-busca").addEventListener("input", () => {
  clearTimeout(quoteBuscaTimer);
  quoteBuscaTimer = setTimeout(quoteMontaCatalogo, 180);
});

document.getElementById("q-btn-limpar").addEventListener("click", () => {
  if (!confirm(t("quotes.confirmClear"))) return;
  ["q-nome", "q-email", "q-obs", "q-busca"].forEach(id => { document.getElementById(id).value = ""; });
  document.getElementById("q-status").value = "Enviada";
  document.getElementById("q-lead-id").value = "";
  document.getElementById("q-lead-summary").hidden = true;
  quoteLeadSearch.value = "";
  quoteSelecionados = {}; quoteSubsOff = {};
  quoteDesconto = 0; quoteDescontoOriginal = 0; quoteEntrada = 0;
  quoteNavPath = [];
  document.querySelectorAll(".quote-form-body .err").forEach(el => el.classList.remove("err"));
  quoteMontaCatalogo();
  document.getElementById("q-nome").focus();
});

function quoteValida() {
  const campos = [
    { el: document.getElementById("q-nome"), nome: t("quotes.fieldStudentName") },
    { el: document.getElementById("q-email"), nome: t("quotes.fieldStudentEmail") },
    { el: document.getElementById("q-consultor"), nome: t("quotes.fieldConsultorName") },
    { el: document.getElementById("q-consultor-email"), nome: t("quotes.fieldConsultorEmail") },
  ];
  const faltando = [];
  campos.forEach(c => {
    const vazio = !c.el.value.trim();
    c.el.classList.toggle("err", vazio);
    if (vazio) faltando.push(c.nome);
  });
  if (faltando.length) {
    alert(t("quotes.fillPrefix") + " " + faltando.join(", ") + " " + t("quotes.fillSuffix"));
    campos.find(c => !c.el.value.trim()).el.focus();
    return false;
  }
  const emailRuim = [document.getElementById("q-email"), document.getElementById("q-consultor-email")]
    .find(el => el && window.emailValido && !window.emailValido(el.value));
  if (emailRuim) {
    emailRuim.classList.add("err");
    alert(t("quotes.invalidEmail"));
    emailRuim.focus();
    return false;
  }
  if (quoteLinhas().length === 0) {
    alert(t("quotes.selectAtLeastOneService"));
    return false;
  }
  return true;
}

/* validação leve — só o nome do estudante é obrigatório para poder
   salvar o progresso e encontrar a cotação depois na lista/busca */
function quoteValidaMinima() {
  const nomeEl = document.getElementById("q-nome");
  const vazio = !nomeEl.value.trim();
  nomeEl.classList.toggle("err", vazio);
  if (vazio) {
    alert(t("quotes.fillStudentNameToSave"));
    nomeEl.focus();
    return false;
  }
  return true;
}

/* monta o registro a partir do formulário e salva na tabela quotes
   (usado tanto pelo botão "Salvar" quanto por "Gerar cotação") */
async function buildAndSaveQuoteRecord() {
  const nome = document.getElementById("q-nome").value.trim();
  const email = document.getElementById("q-email").value.trim();
  const status = document.getElementById("q-status").value;
  const consultorNome = document.getElementById("q-consultor").value.trim();
  const consultorEmail = document.getElementById("q-consultor-email").value.trim();
  const emissao = document.getElementById("q-emissao").value;
  const validade = quoteLimitaValidade(document.getElementById("q-emissao").value, document.getElementById("q-validade").value);
  const obs = document.getElementById("q-obs").value.trim();
  const leadId = document.getElementById("q-lead-id").value || null;
  const linhas = quoteLinhas();
  const total = quoteTotal();
  const desconto = quoteDescontoAplicado();
  const entrada = quoteEntradaAplicado();
  const itemsSummary = linhas.map(l => l.p.nome).slice(0, 3).join(", ") + (linhas.length > 3 ? ` +${linhas.length - 3}` : "");

  const id = document.getElementById("q-id").value || uid();
  document.getElementById("q-id").value = id;
  const existing = quotes.find(q => q.id === id);
  /* cotação bloqueada (aceita ou de outro consultor): não grava nada, só devolve o que já existe */
  if (existing && quoteMotivoBloqueio(existing)) return existing;
  const consultantUser = users.find(u => u.email && u.email.toLowerCase() === consultorEmail.toLowerCase());
  let consultorId = null;
  if (consultantUser) consultorId = consultantUser.id;
  else if (session && session.email && consultorEmail.toLowerCase() === session.email.toLowerCase()) consultorId = session.id;
  else if (existing) consultorId = existing.consultorId;

  const record = {
    id, client: nome, email, items: itemsSummary, value: total, validade, status,
    leadId, consultorId, consultorName: consultorNome, consultorEmail, emissao, observacoes: obs,
    itemsDetail: linhas.map(l => ({
      id: l.p.id, nome: l.p.nome, qtd: l.qtd, preco: l.preco, total: l.total,
      /* guardados junto pra cotação anexada ao contrato sair completa mesmo se o catálogo mudar */
      escola: quoteSchoolName(l.p), turno: l.p.turno || "", unidade: l.p.unidade || "",
      /* kit: só os itens que ficaram; os tirados vão em "removidos" (para reabrir a cotação do mesmo jeito) */
      subs: quoteSubsMantidos(l.p).map(sb => ({ nome: sb.nome, valor: Number(sb.valor) || 0 })),
      ...(quoteSubsTirados(l.p).length ? { removidos: quoteSubsTirados(l.p).slice() } : {}),
    })).concat(desconto > 0 ? [{
      /* o desconto fica nos itens como uma linha negativa: aparece igual no PDF, no contrato e na aprovação do cliente */
      id: null, nome: "Desconto", qtd: 1, preco: -desconto, total: -desconto, desconto: true, escola: "", turno: "", unidade: "", subs: [],
    }] : []).concat(entrada > 0 ? [{
      /* a entrada também é uma linha negativa, marcada à parte: não conta como desconto nem tem limite */
      id: null, nome: "Entrada já paga", qtd: 1, preco: -entrada, total: -entrada, entrada: true, escola: "", turno: "", unidade: "", subs: [],
    }] : []),
    createdAt: existing ? existing.createdAt : Date.now(),
  };
  if (existing) Object.assign(existing, record);
  else quotes.push(record);
  renderQuotes();
  await saveQuoteRow(record);
  return record;
}

async function quoteSalvar() {
  if (!quoteValidaMinima()) return;
  const btn = document.getElementById("q-btn-salvar");
  const textoOriginal = btn.textContent;
  btn.disabled = true;
  await buildAndSaveQuoteRecord();
  document.getElementById("q-btn-excluir").style.display = "inline-block";
  document.getElementById("q-btn-gerar-contrato").style.display = "";
  document.getElementById("q-btn-aprovacao").style.display = "";
  document.getElementById("quote-builder-title").textContent = t("quotes.editTitle");
  btn.textContent = t("quotes.saved");
  setTimeout(() => { btn.textContent = textoOriginal; btn.disabled = false; }, 1500);
}

document.getElementById("q-btn-salvar").addEventListener("click", quoteSalvar);

document.getElementById("q-btn-gerar-contrato").addEventListener("click", async () => {
  const quoteId = document.getElementById("q-id").value;
  let quote = quotes.find(q => q.id === quoteId);
  if (!quote) { alert(t("quotes.saveFirst")); return; }
  /* lead escolhido na tela mas ainda não gravado na cotação: salva antes de seguir */
  const formLeadId = document.getElementById("q-lead-id").value || null;
  if (formLeadId && formLeadId !== quote.leadId) {
    if (!quoteValidaMinima()) return;
    quote = (await buildAndSaveQuoteRecord()) || quote;
  }
  const existingContract = contracts.find(c => c.quoteId === quote.id && c.status !== "Cancelado");
  if (existingContract) {
    if (existingContract.modo === "proposta") { openProposalManage(existingContract.id); return; }
    switchView("contratos");
    openContractModal(existingContract.id);
    return;
  }
  if (!quote.leadId) { alert(t("quotes.needLeadForContract") + "\n" + t("quotes.needLeadHint")); return; }
  /* o cliente precisa ter aprovado a cotação pelo link (confere no banco antes) */
  refreshQuoteApproval(quote).then(() => {
    if (!quote.aprovadaEm) { alert(t("quotes.needClientApproval")); openQuoteApprovalModal(quote); return; }
    /* contrato novo: modelo + dados do cliente + cotação, em um link de 3 etapas */
    openProposalForQuote(quote);
  });
});

async function quoteGerar() {
  if (!quoteValida()) return;

  const nome = document.getElementById("q-nome").value.trim();
  const email = document.getElementById("q-email").value.trim();
  const status = document.getElementById("q-status").value;
  const consultorNome = document.getElementById("q-consultor").value.trim();
  const consultorEmail = document.getElementById("q-consultor-email").value.trim();
  const emissao = document.getElementById("q-emissao").value;
  const validade = quoteLimitaValidade(document.getElementById("q-emissao").value, document.getElementById("q-validade").value);
  const obs = document.getElementById("q-obs").value.trim();
  const linhas = quoteLinhas();
  const total = quoteTotal();

  /* ---- salva a cotação na tabela quotes (lista + filtros) ---- */
  await buildAndSaveQuoteRecord();

  /* ---- gera o documento imprimível (PDF via "Salvar como PDF") ---- */
  document.getElementById("d-nome").textContent = nome;
  document.getElementById("d-email").textContent = email;
  document.getElementById("d-titulo").textContent = t("quotes.quoteFor") + " " + nome;
  document.getElementById("d-status").textContent = status;
  document.getElementById("d-consultor").textContent = consultorNome;
  document.getElementById("d-consultor-email").textContent = consultorEmail;
  document.getElementById("d-emissao").textContent = formatDate(emissao);
  document.getElementById("d-validade").textContent = formatDate(validade);

  let html = "";
  linhas.forEach(l => {
    html += `<tr class="item"><td>${escapeHtml(l.p.nome)}${quoteItemMetaHtml(l.p)}</td><td class="c">${l.qtd}</td><td class="r">${currency(l.preco)}</td><td class="tot">${currency(l.total)}</td></tr>`;
    quoteSubsMantidos(l.p).forEach(s => {
      html += `<tr class="subrow-doc"><td class="name">${escapeHtml(s.nome)}</td><td class="c"></td><td class="r"></td><td class="tot">${currency(s.valor)}</td></tr>`;
    });
  });
  document.getElementById("d-itens").innerHTML = html;

  const descDoc = quoteDescontoAplicado();
  document.getElementById("d-subtotal").textContent = currency(quoteSubtotal());
  document.getElementById("d-desconto-line").hidden = !descDoc;
  document.getElementById("d-desconto").textContent = `− ${currency(descDoc)}`;
  const entDoc = quoteEntradaAplicado();
  document.getElementById("d-entrada-line").hidden = !entDoc;
  document.getElementById("d-entrada").textContent = `− ${currency(entDoc)}`;
  document.getElementById("d-vt-line").hidden = !entDoc;
  document.getElementById("d-vt").textContent = currency(quoteSubtotal() - descDoc);
  document.getElementById("d-total-label").textContent = entDoc ? "Valor devido após a entrada" : "Total";
  document.getElementById("d-total").textContent = currency(total);

  document.getElementById("d-obs").hidden = !obs;
  document.getElementById("d-obs-txt").textContent = obs;

  document.getElementById("quote-doc-overlay").hidden = false;
}

document.getElementById("q-btn-gerar").addEventListener("click", quoteGerar);
document.getElementById("quote-doc-back").addEventListener("click", () => {
  document.getElementById("quote-doc-overlay").hidden = true;
});
document.getElementById("quote-doc-print").addEventListener("click", () => window.print());

/* REGRA: a validade da cotação vai no máximo até o último dia do mês da emissão (o banco também garante). */
function quoteFimDoMes(iso) {
  const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(iso || "");
  if (!m) return "";
  const ultimo = new Date(Number(m[1]), Number(m[2]), 0).getDate();
  return `${m[1]}-${m[2]}-${String(ultimo).padStart(2, "0")}`;
}
function quoteLimitaValidade(emissao, validade) {
  const fim = quoteFimDoMes(emissao);
  return fim && validade && validade > fim ? fim : validade;
}
function quoteAplicaLimiteValidade() {
  const emissaoEl = document.getElementById("q-emissao");
  const validadeEl = document.getElementById("q-validade");
  const fim = quoteFimDoMes(emissaoEl.value);
  validadeEl.max = fim;
  const ajustada = quoteLimitaValidade(emissaoEl.value, validadeEl.value);
  if (ajustada !== validadeEl.value) validadeEl.value = ajustada;
}
["q-emissao", "q-validade"].forEach(id => document.getElementById(id).addEventListener("change", quoteAplicaLimiteValidade));

function initQuoteBuilderDefaults() {
  const hoje = new Date();
  const emissao = document.getElementById("q-emissao");
  const validade = document.getElementById("q-validade");
  if (!emissao.value) emissao.value = hoje.toISOString().slice(0, 10);
  if (!validade.value) validade.value = new Date(hoje.getTime() + 7 * 86400000).toISOString().slice(0, 10);
  quoteAplicaLimiteValidade();
  if (session) {
    if (!document.getElementById("q-consultor").value) document.getElementById("q-consultor").value = session.name;
    if (!document.getElementById("q-consultor-email").value) document.getElementById("q-consultor-email").value = session.email;
  }
}

/* ============================================================
   FINANCEIRO — despesas, comissões de consultores e contas a
   receber, conectado aos negócios Ganho/Perdido do Pipeline
   ============================================================ */
function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }

let EXPENSE_CATEGORIES = [];
let expenses = [];
let commissions = [];
let influencerCommissions = [];
let adSpend = [];
let schoolTransfers = [];
let receivables = [];
let commissionSettings = { defaultPercentage: 25, platformFee: 530, platformPct: 25, managerFixed: 100, cacFixed: 100, releaseMinPaid: 500 };

async function loadExpenseCategories() {
  const { data, error } = await supabase.from("expense_categories").select("name").order("ordem");
  if (error || !data || !data.length) return ["Aluguel", "Salários", "Marketing", "Ferramentas/Softwares", "Impostos", "Outro"];
  return data.map(r => r.name);
}
async function addExpenseCategoryRemote(name) {
  const { error } = await supabase.from("expense_categories").insert({ name, ordem: EXPENSE_CATEGORIES.length + 1 });
  if (error) console.error("Erro ao adicionar categoria de despesa:", error);
}
async function renameExpenseCategoryRemote(oldName, newName) {
  const { error } = await supabase.from("expense_categories").update({ name: newName }).eq("name", oldName);
  if (error) console.error("Erro ao renomear categoria de despesa:", error);
}
async function deleteExpenseCategoryRemote(name) {
  const { error } = await supabase.from("expense_categories").delete().eq("name", name);
  if (error) console.error("Erro ao excluir categoria de despesa:", error);
}

function expenseFromDb(r) {
  return {
    id: r.id, description: r.description, category: r.category || "Outro",
    amount: Number(r.amount) || 0,
    currency: r.currency === "BRL" ? "BRL" : "EUR", amountOrig: Number(r.amount_orig ?? r.amount) || 0,
    fxRate: r.fx_rate == null ? null : Number(r.fx_rate), fxDate: r.fx_date || null,
    dueDate: r.due_date, paid: !!r.paid,
    paidAt: r.paid_at ? new Date(r.paid_at).getTime() : null,
    recurring: !!r.recurring, notes: r.notes || "",
    createdAt: r.created_at ? new Date(r.created_at).getTime() : Date.now(),
  };
}
function expenseToDb(e) {
  return {
    id: e.id, description: e.description, category: e.category, amount: e.amount,
    currency: e.currency === "BRL" ? "BRL" : "EUR", amount_orig: e.amountOrig ?? e.amount,
    fx_rate: e.fxRate ?? null, fx_date: e.fxDate || null,
    due_date: e.dueDate, paid: e.paid,
    paid_at: e.paidAt ? new Date(e.paidAt).toISOString() : null,
    recurring: e.recurring, notes: e.notes,
    created_at: new Date(e.createdAt).toISOString(),
  };
}
async function loadExpenses() {
  const { data, error } = await supabase.from("expenses").select("*").order("due_date", { ascending: false });
  if (error) { console.error("Erro ao carregar despesas:", error); return []; }
  return data.map(expenseFromDb);
}
async function saveExpenses() {
  const { error } = await supabase.from("expenses").upsert(expenses.map(expenseToDb));
  if (error) console.error("Erro ao salvar despesas:", error);
}
async function deleteExpenseRemote(id) {
  const { error } = await supabase.from("expenses").delete().eq("id", id);
  if (error) console.error("Erro ao excluir despesa:", error);
}

const COMMISSION_DEFAULTS = { defaultPercentage: 25, platformFee: 530, platformPct: 25, managerFixed: 100, cacFixed: 100, releaseMinPaid: 500 };
async function loadCommissionSettings() {
  const { data, error } = await supabase.from("commission_settings").select("*").eq("id", 1).single();
  if (error || !data) return { ...COMMISSION_DEFAULTS };
  const n = (v, d) => (v == null || v === "" ? d : Number(v));
  return {
    defaultPercentage: n(data.default_percentage, COMMISSION_DEFAULTS.defaultPercentage),
    platformFee: n(data.platform_fee, COMMISSION_DEFAULTS.platformFee),
    platformPct: n(data.platform_pct, COMMISSION_DEFAULTS.platformPct),
    managerFixed: n(data.manager_fixed, COMMISSION_DEFAULTS.managerFixed),
    cacFixed: n(data.cac_fixed, COMMISSION_DEFAULTS.cacFixed),
    releaseMinPaid: n(data.release_min_paid, COMMISSION_DEFAULTS.releaseMinPaid),
  };
}
async function updateCommissionSettingsRemote(cfg) {
  const { error } = await supabase.from("commission_settings").update({
    default_percentage: cfg.defaultPercentage, platform_fee: cfg.platformFee, platform_pct: cfg.platformPct,
    manager_fixed: cfg.managerFixed, cac_fixed: cfg.cacFixed, release_min_paid: cfg.releaseMinPaid,
  }).eq("id", 1);
  if (error) console.error("Erro ao salvar regras de comissão:", error);
  return !error;
}

/* partilha de cada venda (Peregrinos, gerente, CAC) — só quem acessa o Financeiro recebe linhas */
let saleSplits = [];
function saleSplitFromDb(r) {
  return { dealId: r.deal_id, courseTotal: Number(r.course_total) || 0, fee: Number(r.fee) || 0, base: Number(r.base) || 0,
    peregrinosGross: Number(r.peregrinos_gross) || 0, consultorAmount: Number(r.consultor_amount) || 0,
    managerId: r.manager_id || null, managerAmount: Number(r.manager_amount) || 0, cacAmount: Number(r.cac_amount) || 0,
    kitAmount: Number(r.kit_amount) || 0, acomCobrado: Number(r.acom_cobrado) || 0, acomPago: Number(r.acom_pago) || 0, acomLucro: Number(r.acom_lucro) || 0,
    netCourse: r.net_course == null ? null : Number(r.net_course), courseGross: Number(r.course_gross) || 0, ganhoCurso: Number(r.ganho_curso) || 0,
    custoCurso: r.custo_curso == null ? null : Number(r.custo_curso), passagemManual: r.passagem_manual == null ? null : Number(r.passagem_manual),
    sobraAmount: Number(r.sobra_amount) || 0, consCurso: Number(r.cons_curso) || 0, consPassagem: Number(r.cons_passagem) || 0, acomConsultor: Number(r.acom_consultor) || 0,
    passagemAmount: Number(r.passagem_amount) || 0, trafficFlag: !!r.traffic_flag, influencerAmount: Number(r.influencer_amount) || 0, influencerPendente: !!r.influencer_pendente, reservaAmount: Number(r.reserva_amount) || 0,
    peregrinosNet: Number(r.peregrinos_net) || 0, overrides: r.manual_overrides && typeof r.manual_overrides === "object" ? r.manual_overrides : {} };
}
async function loadSaleSplits() {
  const { data, error } = await supabase.from("sale_splits").select("*");
  if (error) { console.error("Erro ao carregar partilha das vendas:", error); return []; }
  return data.map(saleSplitFromDb);
}

function commissionFromDb(r) {
  return {
    id: r.id, dealId: r.deal_id, consultorId: r.consultor_id,
    dealName: r.deal_name || "", dealValue: Number(r.deal_value) || 0,
    percentage: Number(r.percentage) || 0, amount: Number(r.amount) || 0,
    status: r.status, paidAt: r.paid_at ? new Date(r.paid_at).getTime() : null,
    createdAt: r.created_at ? new Date(r.created_at).getTime() : Date.now(),
  };
}
function commissionToDb(c) {
  return {
    id: c.id, deal_id: c.dealId, consultor_id: c.consultorId,
    deal_name: c.dealName, deal_value: c.dealValue,
    percentage: c.percentage, amount: c.amount, status: c.status,
    paid_at: c.paidAt ? new Date(c.paidAt).toISOString() : null,
    created_at: new Date(c.createdAt).toISOString(),
  };
}
async function loadCommissions() {
  const { data, error } = await supabase.from("commissions").select("*").order("created_at", { ascending: false });
  if (error) { console.error("Erro ao carregar comissões:", error); return []; }
  return (await viewAsScopeRows("commissions", data)).map(commissionFromDb);
}
async function saveCommission(c) {
  const { error } = await supabase.from("commissions").upsert(commissionToDb(c));
  if (error) console.error("Erro ao salvar comissão:", error);
}

/* ---- comissão de influencer (mesmo padrão de commissions, mas por
   origem em vez de consultor — origem não é um usuário do sistema) ---- */
function influencerCommissionFromDb(r) {
  return {
    id: r.id, dealId: r.deal_id, enrollmentId: r.enrollment_id || null, source: r.source || "",
    dealName: r.deal_name || "", dealValue: Number(r.deal_value) || 0,
    percentage: Number(r.percentage) || 0, amount: Number(r.amount) || 0, paidAmount: Number(r.paid_amount) || 0,
    status: r.status, paidAt: r.paid_at ? new Date(r.paid_at).getTime() : null,
    createdAt: r.created_at ? new Date(r.created_at).getTime() : Date.now(),
  };
}
function influencerCommissionToDb(c) {
  return {
    id: c.id, deal_id: c.dealId || null, enrollment_id: c.enrollmentId || null, source: c.source,
    deal_name: c.dealName, deal_value: c.dealValue,
    percentage: c.percentage, amount: c.amount, paid_amount: c.paidAmount || 0, status: c.status,
    paid_at: c.paidAt ? new Date(c.paidAt).toISOString() : null,
    created_at: new Date(c.createdAt).toISOString(),
  };
}
async function loadInfluencerCommissions() {
  const { data, error } = await supabase.from("influencer_commissions").select("*").order("created_at", { ascending: false });
  if (error) { console.error("Erro ao carregar comissões de influencer:", error); return []; }
  return data.map(influencerCommissionFromDb);
}
async function saveInfluencerCommission(c) {
  const { error } = await supabase.from("influencer_commissions").upsert(influencerCommissionToDb(c));
  if (error) console.error("Erro ao salvar comissão de influencer:", error);
  return !error;
}

/* ---- tráfego pago ---- */
/* amount = valor em EURO (é o que os painéis somam); amountOrig = valor digitado na moeda `currency`;
   fxRate = R$ por 1 € usado na conversão */
function adSpendFromDb(r) {
  return {
    id: r.id, channel: r.channel || "Outro", amount: Number(r.amount) || 0,
    currency: r.currency || "EUR", amountOrig: Number(r.amount_orig ?? r.amount) || 0,
    fxRate: r.fx_rate == null ? null : Number(r.fx_rate),
    origem: r.origem || null,
    spendDate: r.spend_date, notes: r.notes || "",
    createdAt: r.created_at ? new Date(r.created_at).getTime() : Date.now(),
  };
}
function adSpendToDb(a) {
  return {
    id: a.id, channel: a.channel, amount: a.amount,
    currency: a.currency || "EUR", amount_orig: a.amountOrig ?? a.amount, fx_rate: a.fxRate ?? null,
    origem: a.origem || null,
    spend_date: a.spendDate, notes: a.notes,
    created_at: new Date(a.createdAt).toISOString(),
  };
}
async function loadAdSpend() {
  const { data, error } = await supabase.from("ad_spend").select("*").order("spend_date", { ascending: false });
  if (error) { console.error("Erro ao carregar tráfego pago:", error); return []; }
  return data.map(adSpendFromDb);
}
async function saveAdSpendRemote(a) {
  const { error } = await supabase.from("ad_spend").upsert(adSpendToDb(a));
  if (error) console.error("Erro ao salvar tráfego pago:", error);
}
async function deleteAdSpendRemote(id) {
  const { error } = await supabase.from("ad_spend").delete().eq("id", id);
  if (error) console.error("Erro ao excluir tráfego pago:", error);
}

/* ---- envios de dinheiro para a escola de cada aluno ---- */
function schoolTransferFromDb(r) {
  return { id: r.id, enrollmentId: r.enrollment_id, amount: Number(r.amount) || 0, sentAt: r.sent_at, notes: r.notes || "",
    filePath: r.file_path || null, fileName: r.file_name || "",
    createdAt: r.created_at ? new Date(r.created_at).getTime() : Date.now() };
}
function schoolTransferToDb(x) {
  return { id: x.id, enrollment_id: x.enrollmentId, amount: x.amount, sent_at: x.sentAt, notes: x.notes,
    file_path: x.filePath || null, file_name: x.fileName || null };
}
async function loadSchoolTransfers() {
  const { data, error } = await supabase.from("school_transfers").select("*").order("sent_at", { ascending: false });
  if (error) { console.error("Erro ao carregar envios para escolas:", error); return []; }
  return data.map(schoolTransferFromDb);
}
async function saveSchoolTransferRemote(x) {
  const { error } = await supabase.from("school_transfers").upsert(schoolTransferToDb(x));
  if (error) { console.error("Erro ao salvar envio para escola:", error); return false; }
  return true;
}
async function deleteSchoolTransferRemote(id) {
  const { error } = await supabase.from("school_transfers").delete().eq("id", id);
  if (error) console.error("Erro ao excluir envio para escola:", error);
}

function receivableFromDb(r) {
  return {
    id: r.id, dealId: r.deal_id, clientName: r.client_name || "",
    installmentNumber: r.installment_number, installmentsTotal: r.installments_total,
    amount: Number(r.amount) || 0, dueDate: r.due_date,
    paid: !!r.paid, paidAt: r.paid_at ? new Date(r.paid_at).getTime() : null,
    createdAt: r.created_at ? new Date(r.created_at).getTime() : Date.now(),
    filePath: r.file_path || null, fileName: r.file_name || "",   /* comprovante do pagamento (bucket receivable-proofs) */
    nota: r.nota || "",   /* anotação do pagamento (tela Financeiro › Contas a receber); também gravada por update direto, fora de receivableToDb */
  };
}
function receivableToDb(r) {
  /* nota (anotação do pagamento) e file_path/file_name (comprovante do pagamento) ficam FORA daqui de propósito: só "Registrar pagamento" e "Anexar comprovante"
     gravam essas colunas, por update direto. Assim uma tela desatualizada nunca apaga o comprovante que outra pessoa anexou. */
  return {
    id: r.id, deal_id: r.dealId, client_name: r.clientName,
    installment_number: r.installmentNumber, installments_total: r.installmentsTotal,
    amount: r.amount, due_date: r.dueDate, paid: r.paid,
    paid_at: r.paidAt ? new Date(r.paidAt).toISOString() : null,
    created_at: new Date(r.createdAt).toISOString(),
  };
}
async function loadReceivables() {
  const { data, error } = await supabase.from("receivables").select("*").order("due_date", { ascending: true });
  if (error) { console.error("Erro ao carregar contas a receber:", error); return []; }
  return data.map(receivableFromDb);
}
async function saveReceivables(list) {
  const { error } = await supabase.from("receivables").upsert(list.map(receivableToDb));
  if (error) console.error("Erro ao salvar contas a receber:", error);
  return !error;
}
async function updateReceivableRemote(r) {
  const { error } = await supabase.from("receivables").update(receivableToDb(r)).eq("id", r.id);
  if (error) console.error("Erro ao atualizar conta a receber:", error);
}

/* classifica o turno (texto livre da Matrícula, ex: "AM · Segunda a
   Quinta", "PM · Dublin") em manhã/tarde, pra comissão de influencer
   fixa por turno — não distingue escola/destino de propósito */
function classifyTurnoShift(turno) {
  const norm = normalizeImportStr(turno || "");
  if (norm.startsWith("am") || norm.includes("manha")) return "am";
  if (norm.startsWith("pm") || norm.includes("tarde")) return "pm";
  return null;
}

/* origem do lead que é canal de influencer: vale a 1ª origem; se não for, a 2ª */
function leadInfluencerSource(lead) {
  if (!lead) return null;
  for (const name of [lead.source, lead.source2]) {
    const cfg = name && sourceInfluencerConfig[name];
    if (cfg && cfg.isInfluencer) return name;
  }
  return null;
}

/* ---- ao salvar uma matrícula: gera comissão fixa de influencer por
   turno, se a origem do lead usar esse modo — não mexe se já existe
   comissão paga pra essa matrícula ---- */
async function handleEnrollmentInfluencerCommission(enr) {
  if (!enr.leadId) return;
  const lead = leads.find(l => l.id === enr.leadId);
  const infSource = leadInfluencerSource(lead);
  if (!infSource) return;
  const cfg = sourceInfluencerConfig[infSource];
  if (!cfg || !cfg.isInfluencer || cfg.mode !== "fixed_turno") return;

  const shift = classifyTurnoShift(enr.turno);
  if (!shift) return;
  const amount = shift === "am" ? cfg.fixedAm : cfg.fixedPm;
  if (!(amount > 0)) return;

  const existing = influencerCommissions.find(c => c.enrollmentId === enr.id);
  if (existing) {
    if (existing.status === "Pago") return;
    if (existing.amount === amount) return;
    existing.amount = amount;
    existing.dealName = enr.name;
    renderInfluencerCommissions();
    await saveInfluencerCommission(existing);
    return;
  }

  const deal = deals.find(d => d.leadId === enr.leadId);
  const commission = {
    id: uid(), dealId: deal ? deal.id : null, enrollmentId: enr.id, source: infSource,
    dealName: enr.name, dealValue: enr.courseValue,
    percentage: 0, amount, paidAmount: 0,
    status: "Pendente", paidAt: null, createdAt: Date.now(),
  };
  influencerCommissions.push(commission);
  renderInfluencerCommissions();
  await saveInfluencerCommission(commission);
}

/* ---- ao marcar um negócio como Ganho: gera comissão e pede as parcelas ---- */
async function handleDealWon(deal, saving) {
  if (!isWonStage(deal.stage)) return;

  const lead = deal.leadId ? leads.find(l => l.id === deal.leadId) : null;

  /* a comissão do consultor e a partilha da venda são calculadas pelo banco (migração 047):
     (valor − taxa) × % da Peregrinos × % do consultor. Aqui só recarregamos o resultado. */
  if (saving) await saving;
  [commissions, saleSplits] = await Promise.all([loadCommissions(), loadSaleSplits()]);
  renderCommissions();

  const infSourceWon = leadInfluencerSource(lead);
  if (lead && infSourceWon && !influencerCommissions.some(c => c.dealId === deal.id)) {
    const cfg = sourceInfluencerConfig[infSourceWon];
    if (cfg && cfg.isInfluencer && cfg.mode !== "fixed_turno" && cfg.commissionPct > 0) {
      const influencerCommission = {
        id: uid(), dealId: deal.id, source: infSourceWon,
        dealName: deal.name, dealValue: deal.value,
        percentage: cfg.commissionPct, amount: round2(deal.value * cfg.commissionPct / 100), paidAmount: 0,
        status: "Pendente", paidAt: null, createdAt: Date.now(),
      };
      influencerCommissions.push(influencerCommission);
      renderInfluencerCommissions();
      await saveInfluencerCommission(influencerCommission);
    }
  }

  if (!receivables.some(r => r.dealId === deal.id)) {
    openReceivableSetupModal(deal);
  }
}

/* ---- modal: configurar recebimento (parcelas) ---- */
let receivableSetupDeal = null;
const receivableSetupModalBackdrop = document.getElementById("receivable-setup-modal-backdrop");
const receivableSetupForm = document.getElementById("receivable-setup-form");

function openReceivableSetupModal(deal) {
  receivableSetupDeal = deal;
  document.getElementById("rec-setup-total").value = deal.value || 0;
  document.getElementById("rec-setup-installments").value = 1;
  const firstDue = new Date(Date.now() + 30 * 86400000);
  document.getElementById("rec-setup-first-due").value = firstDue.toISOString().slice(0, 10);
  receivableSetupModalBackdrop.classList.add("open");
}
function closeReceivableSetupModal() {
  receivableSetupModalBackdrop.classList.remove("open");
  receivableSetupDeal = null;
}
document.getElementById("receivable-setup-modal-close").addEventListener("click", closeReceivableSetupModal);
document.getElementById("receivable-setup-btn-skip").addEventListener("click", closeReceivableSetupModal);
receivableSetupModalBackdrop.addEventListener("click", e => { if (e.target === receivableSetupModalBackdrop) closeReceivableSetupModal(); });

receivableSetupForm.addEventListener("submit", async e => {
  e.preventDefault();
  if (!receivableSetupDeal) return;
  const deal = receivableSetupDeal;
  const total = parseFloat(document.getElementById("rec-setup-total").value) || 0;
  const installmentsCount = Math.max(1, parseInt(document.getElementById("rec-setup-installments").value, 10) || 1);
  const firstDue = document.getElementById("rec-setup-first-due").value || new Date().toISOString().slice(0, 10);
  const perInstallment = round2(total / installmentsCount);

  const newReceivables = [];
  for (let i = 0; i < installmentsCount; i++) {
    const due = new Date(`${firstDue}T00:00:00`);
    due.setMonth(due.getMonth() + i);
    const amount = i === installmentsCount - 1 ? round2(total - perInstallment * (installmentsCount - 1)) : perInstallment;
    newReceivables.push({
      id: uid(), dealId: deal.id, clientName: deal.name,
      installmentNumber: i + 1, installmentsTotal: installmentsCount,
      amount, dueDate: due.toISOString().slice(0, 10),
      paid: false, paidAt: null, createdAt: Date.now(),
    });
  }
  receivables.push(...newReceivables);
  renderReceivables();
  renderFinanceiroOverview();
  closeReceivableSetupModal();
  await saveReceivables(newReceivables);
});

/* ---- sub-abas Financeiro ---- */
function initFinanceiroSubtabs() {
  document.querySelectorAll("#financeiro-subtabs .subtab").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#financeiro-subtabs .subtab").forEach(b => b.classList.toggle("active", b === btn));
      const target = btn.dataset.finSubtab;
      document.getElementById("subview-fin-dashboard").classList.toggle("active", target === "dashboard");
      /* os 4 cartões antigos continuam nas demais abas; no Dashboard seus números já estão nos KPIs */
      document.getElementById("fin-stat-row").style.display = target === "dashboard" || target === "acomodacao" ? "none" : "";
      document.getElementById("subview-fin-overview").classList.toggle("active", target === "overview");
      document.getElementById("subview-fin-receivables").classList.toggle("active", target === "receivables");
      document.getElementById("subview-fin-expenses").classList.toggle("active", target === "expenses");
      document.getElementById("subview-fin-commissions").classList.toggle("active", target === "commissions");
      document.getElementById("subview-fin-schooltransfers").classList.toggle("active", target === "schooltransfers");
      document.getElementById("subview-fin-acomodacao").classList.toggle("active", target === "acomodacao");
      document.getElementById("subview-fin-adspend").classList.toggle("active", target === "adspend");
      document.getElementById("subview-fin-metrics").classList.toggle("active", target === "metrics");
      if (target === "metrics") renderMetrics();
      if (target === "schooltransfers") renderSchoolTransfers();   /* o Net pode ter mudado na Partilha */
      if (target === "dashboard" && typeof renderFinDashboard === "function") renderFinDashboard();
    });
  });
}

/* ---- Visão Geral ---- */
let finOverviewSelectedIds = new Set();

function dealStatusLabel(d) {
  if (isWonStage(d.stage)) return t("status.ganho");
  if (isLostStage(d.stage)) return t("status.perdido");
  const stage = stageById(d.stage);
  return stage ? stageLabel(stage.label) : d.stage;
}

/* dados de uma venda da Visão geral: usados pela tabela e pelos filtros */
function finOverviewFacts(d) {
  const lead = d.leadId ? leads.find(l => l.id === d.leadId) : null;
  const consultant = lead && lead.consultorId ? users.find(u => u.id === lead.consultorId) : null;
  const enr = lead ? enrollments.filter(e => e.leadId === lead.id).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0] : null;
  const sp = saleSplits.find(x => x.dealId === d.id) || null;
  const recs = receivables.filter(r => r.dealId === d.id);
  const paidRecs = recs.filter(r => r.paid);
  const paidAmt = round2(paidRecs.reduce((x, r) => x + (Number(r.amount) || 0), 0));
  const pendingAmt = round2(recs.filter(r => !r.paid).reduce((x, r) => x + (Number(r.amount) || 0), 0));
  const lastPaid = paidRecs.reduce((m, r) => Math.max(m, r.paidAt || 0), 0);
  const situacaoKey = !recs.length ? "sem-conta" : pendingAmt <= 0.004 ? "quitado" : "a-receber";
  return {
    lead, consultant, enr, sp, recs, paidAmt, pendingAmt, lastPaid, situacaoKey,
    dateVal: d.closedAt || d.createdAt || 0,
    origem: lead ? (originText(lead) || "") : "",
    consultorId: consultant ? consultant.id : "",
    consultor: consultant ? (consultant.name || "") : "",
    escola: enr && enr.school ? enr.school : "",
  };
}

function getFilteredOverviewDeals() {
  const q = (document.getElementById("fin-overview-search-input").value || "").trim().toLowerCase();
  const f = {
    from: document.getElementById("fin-ov-date-from").value,
    to: document.getElementById("fin-ov-date-to").value,
    origem: document.getElementById("fin-ov-origem").value,
    consultor: document.getElementById("fin-ov-consultor").value,
    escola: document.getElementById("fin-ov-escola").value,
    situacao: document.getElementById("fin-ov-situacao").value,
  };
  const fromMs = f.from ? new Date(`${f.from}T00:00:00`).getTime() : null;
  const toMs = f.to ? new Date(`${f.to}T23:59:59.999`).getTime() : null;
  let list = deals.filter(d => isWonStage(d.stage));
  if (q) {
    list = list.filter(d => {
      const lead = d.leadId ? leads.find(l => l.id === d.leadId) : null;
      const haystack = [d.name, lead ? lead.source : "", lead ? lead.email : "", dealStatusLabel(d)].join(" ").toLowerCase();
      return haystack.includes(q);
    });
  }
  list = list.filter(d => {
    const x = finOverviewFacts(d);
    if (fromMs !== null && x.dateVal < fromMs) return false;
    if (toMs !== null && x.dateVal > toMs) return false;
    if (f.origem && x.origem !== f.origem) return false;
    if (f.consultor && x.consultorId !== f.consultor) return false;
    if (f.escola && x.escola !== f.escola) return false;
    if (f.situacao && x.situacaoKey !== f.situacao) return false;
    return true;
  });
  return list.slice().sort((a, b) => (b.closedAt || b.createdAt || 0) - (a.closedAt || a.createdAt || 0));
}

/* preenche as listas de origem, consultor e escola com o que existe nas vendas ganhas (mantém a escolha atual) */
function refreshFinOverviewFilterOptions() {
  const facts = deals.filter(d => isWonStage(d.stage)).map(finOverviewFacts);
  const fill = (id, placeholder, options) => {
    const sel = document.getElementById(id);
    const prev = sel.value;
    sel.innerHTML = `<option value="">${placeholder}</option>` + options.map(o => `<option value="${escapeHtml(o.value)}">${escapeHtml(o.label)}</option>`).join("");
    if (options.some(o => o.value === prev)) sel.value = prev;
  };
  const uniqSorted = arr => [...new Set(arr.filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  fill("fin-ov-origem", "Todas as origens", uniqSorted(facts.map(f => f.origem)).map(v => ({ value: v, label: v })));
  const cons = new Map();
  facts.forEach(f => { if (f.consultorId && userIsActive(f.consultorId)) cons.set(f.consultorId, f.consultor); });
  fill("fin-ov-consultor", "Todos os consultores", [...cons.entries()].sort((a, b) => a[1].localeCompare(b[1], "pt-BR")).map(([v, label]) => ({ value: v, label })));
  fill("fin-ov-escola", "Todas as escolas", uniqSorted(facts.map(f => f.escola)).map(v => ({ value: v, label: v })));
}

/* ---- Visão geral: "Todas" + um botão por mês do ano escolhido (preenche o período De/até) ---- */
const FIN_OV_MONTH_NAMES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
const finOvPad = n => String(n).padStart(2, "0");
function finOvMonthRange(year, month) {
  const last = new Date(year, month, 0).getDate();
  return { from: `${year}-${finOvPad(month)}-01`, to: `${year}-${finOvPad(month)}-${finOvPad(last)}` };
}
/* "all" (sem período), o número do mês se o período for exatamente um mês, ou null (período personalizado) */
function finOvActivePeriod() {
  const from = document.getElementById("fin-ov-date-from").value;
  const to = document.getElementById("fin-ov-date-to").value;
  if (!from && !to) return "all";
  if (!from || !to) return null;
  const [y, m] = from.split("-").map(Number);
  if (!y || !m) return null;
  const r = finOvMonthRange(y, m);
  return r.from === from && r.to === to ? String(m) : null;
}
function refreshFinOverviewYears() {
  const sel = document.getElementById("fin-ov-year");
  const nowYear = new Date().getFullYear();
  const years = deals.filter(d => isWonStage(d.stage)).map(d => new Date(d.closedAt || d.createdAt || Date.now()).getFullYear());
  const minYear = Math.min(nowYear, ...years);
  const prev = sel.value;
  let html = "";
  for (let y = minYear; y <= nowYear + 1; y++) html += `<option value="${y}">${y}</option>`;
  sel.innerHTML = html;
  sel.value = prev && Number(prev) >= minYear && Number(prev) <= nowYear + 1 ? prev : String(nowYear);
}
function updateFinOverviewPeriodTabs() {
  const active = finOvActivePeriod();
  document.querySelectorAll("#subview-fin-overview .fin-ov-tab").forEach(b => b.classList.toggle("active", b.dataset.ovMonth === active));
  const from = document.getElementById("fin-ov-date-from").value;
  if (from) {
    const yearSel = document.getElementById("fin-ov-year");
    const y = from.slice(0, 4);
    if ([...yearSel.options].some(o => o.value === y)) yearSel.value = y;
  }
}

/* soma do que foi recebido (contas a receber pagas) entre dois instantes (ms) */
function receivedInRange(startMs, endMs) {
  return receivables.filter(r => r.paid && r.paidAt && r.paidAt >= startMs && r.paidAt < endMs).reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
}

function renderFinanceiroOverview() {
  refreshFinOverviewYears();
  refreshFinOverviewFilterOptions();
  updateFinOverviewPeriodTabs();
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime();

  /* VENDAS do mês = soma dos negócios ganhos; FATURAMENTO do mês = só o que foi efetivamente recebido (parcelas pagas no mês) */
  const wonThisMonth = deals.filter(d => isWonStage(d.stage) && d.closedAt >= monthStart && d.closedAt < monthEnd);
  const salesMonth = wonThisMonth.reduce((sum, d) => sum + (Number(d.value) || 0), 0);
  const revenue = receivedInRange(monthStart, monthEnd);

  const expensesThisMonth = expenses.filter(e => {
    const t = new Date(`${e.dueDate}T00:00:00`).getTime();
    return t >= monthStart && t < monthEnd;
  });
  /* Kit de boas-vindas (€ 170): o valor que o cliente paga é gasto com o próprio kit, então não gera lucro nem entra nos ganhos do time.
     Entra como custo no mês da venda (valor da partilha de cada venda ganha no mês; se alguém digitou outro valor na célula do Kit, vale esse). */
  const kitSales = wonThisMonth.map(d => saleSplits.find(sp => sp.dealId === d.id)).filter(Boolean)
    .map(sp => Number(splitEffective(sp, "kit_amount")) || 0).filter(v => v > 0);
  const kitCost = round2(kitSales.reduce((sum, v) => sum + v, 0));
  const expensesTotal = round2(expensesThisMonth.reduce((sum, e) => sum + (Number(e.amount) || 0), 0) + kitCost);
  const pendingReceivable = receivables.filter(r => !r.paid).reduce((sum, r) => sum + (Number(r.amount) || 0), 0);

  document.getElementById("fin-stat-sales").textContent = currency(salesMonth);
  document.getElementById("fin-stat-revenue").textContent = currency(revenue);
  document.getElementById("fin-stat-expenses").textContent = currency(expensesTotal);
  const kitSub = document.getElementById("fin-stat-expenses-sub");
  if (kitSub) {
    kitSub.hidden = kitCost <= 0;
    kitSub.textContent = kitCost > 0 ? t("fin.statKitIncluded").replace("{n}", String(kitSales.length)).replace("{v}", currency(kitCost)) : "";
  }
  document.getElementById("fin-stat-profit").textContent = currency(revenue - expensesTotal);
  document.getElementById("fin-stat-receivable").textContent = currency(pendingReceivable);

  const list = getFilteredOverviewDeals();
  /* resumo do período mostrado (o que está filtrado) */
  const facts = list.map(finOverviewFacts);
  const sumOf = arr => round2(arr.reduce((x, y) => x + y, 0));
  document.getElementById("fin-ov-summary").innerHTML = `
    <span><b>${list.length}</b> venda(s)</span>
    <span>Contratos: <b>${currency(sumOf(list.map(d => Number(d.value) || 0)))}</b></span>
    <span>Recebido: <b>${currency(sumOf(facts.map(f => f.paidAmt)))}</b></span>
    <span>A receber: <b>${currency(sumOf(facts.map(f => f.pendingAmt)))}</b></span>`;
  const tbody = document.getElementById("fin-overview-tbody");
  /* colunas de partilha (escola, kit, reserva, comissões, lucro) só para ADM e Financeiro */
  const canSplit = !!session && (session.role === "ADM" || session.role === "Financeiro" || isSocioSession());
  tbody.closest("table").classList.toggle("fin-no-split", !canSplit);
  tbody.innerHTML = "";
  document.getElementById("fin-overview-empty").style.display = list.length === 0 ? "block" : "none";
  const dt = ms => ms ? new Date(ms).toLocaleDateString("pt-BR") : "—";
  list.forEach(d => {
    const x = finOverviewFacts(d);
    const { lead, enr, sp, recs, paidAmt, pendingAmt, lastPaid } = x;
    const situacao = x.situacaoKey === "sem-conta" ? `<span class="badge badge-neutral">Sem conta</span>`
      : x.situacaoKey === "quitado" ? `<span class="badge badge-good">Quitado</span>`
      : `<span class="badge badge-warn">A receber</span>`;
    /* partilha zerada: destaca a linha, igual ao aviso de partilha pendente */
    const splitZero = !!sp && (sp.consCurso + sp.consPassagem) === 0 && sp.peregrinosNet === 0;
    const dateVal = x.dateVal;
    const tr = document.createElement("tr");
    if (splitZero) tr.classList.add("fin-row-warn");
    /* nenhum pagamento recebido: linha avermelhada (tem prioridade sobre o aviso de partilha) */
    if (x.paidAmt <= 0.004) tr.classList.add("fin-row-danger");
    tr.innerHTML = `
      <td class="cell-check"><input type="checkbox" class="fin-overview-checkbox" data-id="${d.id}" ${finOverviewSelectedIds.has(d.id) ? "checked" : ""}></td>
      <td class="cell-muted">${dt(dateVal)}</td>
      <td class="cell-muted">${lead ? escapeHtml(originText(lead) || "—") : "—"}</td>
      <td>${x.consultor ? escapeHtml(x.consultor) : "—"}</td>
      <td class="cell-primary">${leadLink(d.leadId, d.name)}</td>
      <td class="cell-muted">${lead ? escapeHtml(lead.email || "—") : "—"}</td>
      <td>${enr && enr.school ? escapeHtml(enr.school) : "—"}</td>
      <td>${currency(d.value)}</td>
      <td class="fin-split-col">${sp ? currency(sp.courseGross) : "—"}</td>
      <td class="fin-split-col">${sp ? currency(sp.kitAmount) : "—"}</td>
      <td class="fin-split-col">${sp ? currency(sp.reservaAmount) : "—"}</td>
      <td class="fin-split-col">${sp ? currency(sp.influencerAmount) : "—"}</td>
      <td class="fin-split-col">${sp ? currency(sp.consCurso + sp.consPassagem) : "—"}</td>
      <td class="fin-split-col cell-primary">${sp ? currency(sp.peregrinosNet) : "—"}</td>
      ${divTd(sp, d, "caixa")}${divTd(sp, d, "caio")}${divTd(sp, d, "erik")}
      <td>${recs.length ? currency(round2(paidAmt + pendingAmt)) : "—"}</td>
      <td class="cell-muted">${lastPaid ? dt(lastPaid) : "—"}</td>
      <td>${currency(paidAmt)}</td>
      <td class="cell-primary">${currency(pendingAmt)}</td>
      <td>${situacao}</td>
    `;
    const checkbox = tr.querySelector(".fin-overview-checkbox");
    checkbox.addEventListener("click", e => e.stopPropagation());
    checkbox.addEventListener("change", e => {
      if (e.target.checked) finOverviewSelectedIds.add(d.id);
      else finOverviewSelectedIds.delete(d.id);
      updateFinOverviewSelectAllState(list);
      updateFinOverviewBulkBar();
    });
    tr.addEventListener("click", () => openDealModal(d.id));
    tbody.appendChild(tr);
  });
  updateFinOverviewSelectAllState(list);
  updateFinOverviewBulkBar();
}

function updateFinOverviewSelectAllState(list) {
  const cb = document.getElementById("fin-overview-select-all");
  if (!list.length) { cb.checked = false; cb.indeterminate = false; return; }
  const selectedCount = list.filter(d => finOverviewSelectedIds.has(d.id)).length;
  cb.checked = selectedCount === list.length;
  cb.indeterminate = selectedCount > 0 && selectedCount < list.length;
}
function updateFinOverviewBulkBar() {
  const bar = document.getElementById("fin-overview-bulk-bar");
  const count = finOverviewSelectedIds.size;
  document.getElementById("fin-overview-bulk-count").textContent = `${count} ${t("common.selectedCount")}`;
  bar.style.display = count > 0 ? "flex" : "none";
}

document.getElementById("fin-overview-search-input").addEventListener("input", renderFinanceiroOverview);
["fin-ov-date-from", "fin-ov-date-to", "fin-ov-origem", "fin-ov-consultor", "fin-ov-escola", "fin-ov-situacao"].forEach(id => {
  document.getElementById(id).addEventListener("change", renderFinanceiroOverview);
});
document.getElementById("fin-ov-year").addEventListener("change", () => {
  /* trocar o ano mantém o mês escolhido */
  const active = finOvActivePeriod();
  if (active && active !== "all") {
    const y = Number(document.getElementById("fin-ov-year").value) || new Date().getFullYear();
    const r = finOvMonthRange(y, Number(active));
    document.getElementById("fin-ov-date-from").value = r.from;
    document.getElementById("fin-ov-date-to").value = r.to;
  }
  renderFinanceiroOverview();
});
document.querySelectorAll("#subview-fin-overview .fin-ov-tab").forEach(btn => btn.addEventListener("click", () => {
  const m = btn.dataset.ovMonth;
  const fromEl = document.getElementById("fin-ov-date-from"), toEl = document.getElementById("fin-ov-date-to");
  if (m === "all") { fromEl.value = ""; toEl.value = ""; }
  else {
    const y = Number(document.getElementById("fin-ov-year").value) || new Date().getFullYear();
    const r = finOvMonthRange(y, Number(m));
    fromEl.value = r.from; toEl.value = r.to;
  }
  renderFinanceiroOverview();
}));
document.getElementById("fin-overview-search-clear").addEventListener("click", () => {
  document.getElementById("fin-overview-search-input").value = "";
  ["fin-ov-date-from", "fin-ov-date-to", "fin-ov-origem", "fin-ov-consultor", "fin-ov-escola", "fin-ov-situacao"].forEach(id => { document.getElementById(id).value = ""; });
  renderFinanceiroOverview();
});
document.getElementById("fin-overview-select-all").addEventListener("change", e => {
  const list = getFilteredOverviewDeals();
  if (e.target.checked) list.forEach(d => finOverviewSelectedIds.add(d.id));
  else list.forEach(d => finOverviewSelectedIds.delete(d.id));
  renderFinanceiroOverview();
});
document.getElementById("fin-overview-bulk-clear").addEventListener("click", () => {
  finOverviewSelectedIds = new Set();
  renderFinanceiroOverview();
});
document.getElementById("fin-overview-bulk-delete").addEventListener("click", async () => {
  const ids = Array.from(finOverviewSelectedIds);
  if (!ids.length) return;
  if (!confirm(`${t("fin.confirmBulkDeleteDeals1")} ${ids.length} ${t("fin.confirmBulkDeleteDeals2")}`)) return;
  deals = deals.filter(d => !ids.includes(d.id));
  commissions = commissions.filter(c => !ids.includes(c.dealId));
  influencerCommissions = influencerCommissions.filter(c => !ids.includes(c.dealId));
  receivables = receivables.filter(r => !ids.includes(r.dealId));
  finOverviewSelectedIds = new Set();
  renderFinanceiroOverview();
  renderBoard();
  renderCommissions();
  renderInfluencerCommissions();
  renderReceivables();
  await Promise.all(ids.map(id => deleteDealRemote(id)));
});

/* ---- Contas a Receber ---- */
/* ---- Contas a Receber: um cliente por linha; clicar no nome abre os detalhes (parcelas e valores pagos) ---- */
let recDetailKey = null;

function recGroups() {
  const map = new Map();
  receivables.forEach(r => {
    const key = r.dealId || `n:${r.clientName}`;
    let g = map.get(key);
    if (!g) { g = { key, dealId: r.dealId, name: r.clientName || "—", rows: [] }; map.set(key, g); }
    g.rows.push(r);
  });
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return [...map.values()].map(g => {
    g.rows.sort((a, b) => (a.installmentNumber - b.installmentNumber) || String(a.dueDate).localeCompare(String(b.dueDate)));
    g.total = round2(g.rows.reduce((x, r) => x + (Number(r.amount) || 0), 0));
    g.received = round2(g.rows.filter(r => r.paid).reduce((x, r) => x + (Number(r.amount) || 0), 0));
    g.pending = round2(g.total - g.received);
    g.paidCount = g.rows.filter(r => r.paid).length;
    const dealOf = g.dealId ? deals.find(d => d.id === g.dealId) : null;
    g.quote = dealOf ? round2(Number(dealOf.value) || 0) : 0;   /* valor da cotação aceita (negócio) */
    const open = g.rows.filter(r => !r.paid);
    g.nextDue = open.length ? open.map(r => r.dueDate).sort()[0] : null;
    g.overdueRows = open.filter(r => new Date(`${r.dueDate}T00:00:00`).getTime() < today.getTime());
    g.overdueDays = g.overdueRows.length ? Math.round((today.getTime() - new Date(`${g.overdueRows.map(r => r.dueDate).sort()[0]}T00:00:00`).getTime()) / 86400000) : 0;
    g.first = Math.min(...g.rows.map(r => r.createdAt || 0));   /* ordem de entrada na planilha de pagamentos */
    return g;
  });
}

/* prazo do saldo devedor: 30 dias antes da chegada na Irlanda; sem a data de chegada, 11 meses após a assinatura/venda */
function recDeadline(g) {
  const leadId = g.dealId ? leadIdOfDeal(g.dealId) : null;
  const iso = ms => localDayStr(ms);
  let arrival = null;
  if (leadId) {
    const e = enrollments.filter(x => x.leadId === leadId && x.arrivalDate).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0];
    if (e) arrival = String(e.arrivalDate).slice(0, 10);
    if (!arrival) {
      const c = contracts.filter(x => x.leadId === leadId && x.dadosCliente && x.dadosCliente.data_chegada).sort((a, b) => (b.signedAt || b.createdAt || 0) - (a.signedAt || a.createdAt || 0))[0];
      if (c) arrival = String(c.dadosCliente.data_chegada).slice(0, 10);
    }
  }
  if (arrival && /^\d{4}-\d{2}-\d{2}$/.test(arrival)) {
    const d = new Date(`${arrival}T12:00:00`); d.setDate(d.getDate() - 30);
    return { date: iso(d.getTime()), arrival, byArrival: true };
  }
  const dealOf = g.dealId ? deals.find(x => x.id === g.dealId) : null;
  const signed = leadId ? contracts.filter(x => x.leadId === leadId && x.signedAt).sort((a, b) => b.signedAt - a.signedAt)[0] : null;
  const base = new Date((signed && signed.signedAt) || (dealOf && dealOf.closedAt) || Date.now());
  base.setHours(12, 0, 0, 0); base.setMonth(base.getMonth() + 11);
  return { date: iso(base.getTime()), arrival: null, byArrival: false };
}

function recSituacao(g) {
  if (g.pending <= 0.004) return `<span class="badge badge-good">Quitado</span>`;
  if (g.overdueRows.length) return `<span class="badge badge-danger">${g.overdueDays} dia(s) em atraso</span>`;
  return `<span class="badge badge-warn">A receber</span>`;
}

function renderReceivables() {
  const groups = recGroups();
  const listPanel = document.getElementById("fin-rec-list-panel");
  const detailPanel = document.getElementById("fin-rec-detail-panel");
  const open = recDetailKey ? groups.find(g => g.key === recDetailKey) : null;
  if (recDetailKey && !open) recDetailKey = null;
  listPanel.style.display = open ? "none" : "";
  detailPanel.style.display = open ? "" : "none";
  if (open) { recRenderDetail(open); return; }

  const status = document.getElementById("fin-rec-filter-status").value;
  const q = normalizeImportStr(document.getElementById("fin-rec-search").value || "");
  const sort = document.getElementById("fin-rec-sort").value || "entrada-desc";
  finPerMount("receivables", receivables.flatMap(r => [r.dueDate, r.paidAt]));
  let list = groups.filter(g => {
    if (!g.rows.some(r => finPerOk("receivables", r.dueDate) || (r.paidAt && finPerOk("receivables", r.paidAt)))) return false;
    if (status === "pendente" && g.pending <= 0.004) return false;
    if (status === "pago" && g.pending > 0.004) return false;
    if (status === "atrasado" && !g.overdueRows.length) return false;
    if (q && !normalizeImportStr(g.name).includes(q)) return false;
    return true;
  });
  list.sort((a, b) => sort === "az" ? a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" })
    : sort === "entrada-asc" ? a.first - b.first : b.first - a.first);

  document.getElementById("fin-receivables-empty").style.display = list.length === 0 ? "block" : "none";
  document.getElementById("fin-rec-clients-tbody").innerHTML = list.map(g => `
    <tr class="rec-client-row" data-rec-open="${escapeHtml(g.key)}">
      <td class="cell-primary"><button type="button" class="rec-client-name" data-rec-open="${escapeHtml(g.key)}">${escapeHtml(g.name)}</button></td>
      <td>${currency(g.total)}</td>
      <td class="cell-muted">${currency(g.received)}</td>
      <td class="cell-primary">${currency(g.pending)}</td>
      <td class="cell-muted">${g.paidCount === 0 ? "nenhum" : g.paidCount === 1 ? "1 pagamento" : `${g.paidCount} pagamentos`}</td>
      <td class="cell-muted">${g.nextDue ? formatDate(g.nextDue) : "—"}</td>
      <td>${recSituacao(g)}</td>
      <td class="cell-actions">›</td>
    </tr>`).join("");
}

function recRenderDetail(g) {
  const leadId = leadIdOfDeal(g.dealId);
  const box = document.getElementById("fin-rec-detail-panel");
  const today0 = new Date().setHours(0, 0, 0, 0);
  const paidRows = g.rows.filter(r => r.paid).sort((a, b) => (a.paidAt || 0) - (b.paidAt || 0));
  const openRows = g.rows.filter(r => !r.paid).sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)));
  const gap = g.quote > 0 ? round2(g.quote - g.total) : 0;
  const gapBanner = gap > 0.005
    ? `<div class="rec-gap">⚠ A cotação do contrato é de <b>${currency(g.quote)}</b>, mas o total desta conta está em <b>${currency(g.total)}</b> (faltam <b>${currency(gap)}</b>). <button type="button" class="btn btn-primary btn-sm" data-act="complete-gap" data-key="${escapeHtml(g.key)}">Completar o saldo para ${currency(g.total + gap)}</button></div>`
    : gap < -0.005 ? `<div class="rec-gap">⚠ O total desta conta (<b>${currency(g.total)}</b>) passa da cotação do contrato (<b>${currency(g.quote)}</b>) em ${currency(-gap)}.</div>` : "";
  const dl = recDeadline(g);
  const dlDiff = openRows.some(r => r.dueDate !== dl.date);
  const dlBanner = g.pending > 0.004 ? `<div class="rec-gap rec-deadline">Prazo do saldo devedor: <b>${formatDate(dl.date)}</b> — ${dl.byArrival ? `30 dias antes da chegada na Irlanda (${formatDate(dl.arrival)})` : "chegada na Irlanda ainda não informada: prazo padrão de 11 meses"}. ${dlDiff ? `<button type="button" class="btn btn-primary btn-sm" data-act="apply-deadline" data-key="${escapeHtml(g.key)}">Ajustar vencimento do saldo para ${formatDate(dl.date)}</button>` : "O vencimento do saldo já está neste prazo."}</div>` : "";
  box.innerHTML = `
    <div class="panel-header">
      <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
        <button type="button" class="btn btn-ghost btn-sm" data-rec-back="1">← Voltar</button>
        <h2 style="margin:0;">${escapeHtml(g.name)}</h2>
        ${leadId ? `<span class="muted-note">${leadLink(leadId, "Abrir ficha do cliente")}</span>` : ""}
      </div>
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">${recSituacao(g)}${g.pending > 0.004 ? `<button type="button" class="btn btn-primary btn-sm" data-act="pay" data-key="${escapeHtml(g.key)}">+ Registrar pagamento</button>` : ""}</div>
    </div>
    ${gapBanner}
    ${dlBanner}
    <div class="stat-row rec-detail-stats">
      <div class="stat-card"><span class="stat-label">Valor total</span><span class="stat-value">${currency(g.total)}</span></div>
      <div class="stat-card"><span class="stat-label">Já recebido</span><span class="stat-value stat-good">${currency(g.received)}</span></div>
      <div class="stat-card"><span class="stat-label">Saldo a receber</span><span class="stat-value">${currency(g.pending)}</span></div>
      <div class="stat-card"><span class="stat-label">Pagamentos</span><span class="stat-value">${g.paidCount}</span></div>
    </div>
    <h3 class="rec-sub">Pagamentos recebidos</h3>
    ${paidRows.length ? `<table class="data-table">
      <thead><tr><th>Recebido em</th><th>Valor</th><th>Comprovante</th><th></th></tr></thead>
      <tbody>${paidRows.map(r => `<tr>
        <td class="cell-muted">${r.paidAt ? new Date(r.paidAt).toLocaleDateString("pt-BR") : "—"}</td>
        <td class="cell-primary">${currency(r.amount)}</td>
        <td class="rec-proof-cell">${recProofCell(r)}</td>
        <td class="cell-actions">${recCanManagePaid() ? `<button type="button" class="btn btn-ghost btn-sm" data-act="edit-paid-date" data-id="${r.id}">Editar data</button> ` : ""}<button type="button" class="btn btn-ghost btn-sm" data-act="toggle-paid" data-id="${r.id}">${t("fin.markPending")}</button>${recCanManagePaid() ? ` <button type="button" class="btn btn-danger btn-sm" data-act="delete-installment" data-id="${r.id}">Excluir</button>` : ""}</td>
      </tr>`).join("")}</tbody></table>` : `<p class="muted-note">Nenhum pagamento registrado ainda.</p>`}
    <h3 class="rec-sub">Saldo a receber</h3>
    ${openRows.length ? `<table class="data-table">
      <thead><tr><th>Vencimento</th><th>Valor</th><th>Situação</th><th></th></tr></thead>
      <tbody>${openRows.map(r => {
        const late = new Date(`${r.dueDate}T00:00:00`).getTime() < today0;
        return `<tr>
          <td class="cell-muted">${formatDate(r.dueDate)}</td>
          <td class="cell-primary">${currency(r.amount)}</td>
          <td><span class="badge ${late ? "badge-danger" : "badge-warn"}">${late ? "Em atraso" : t("status.pendente")}</span></td>
          <td class="cell-actions"><button type="button" class="btn btn-ghost btn-sm" data-act="split" data-id="${r.id}">Parcelar (opcional)</button>${recCanManagePaid() ? ` <button type="button" class="btn btn-danger btn-sm" data-act="delete-installment" data-id="${r.id}">Excluir</button>` : ""}</td>
        </tr>`;
      }).join("")}</tbody></table>
    <p class="muted-note">Não é preciso parcelar: a cada entrada, use "Registrar pagamento" e o valor sai do saldo.</p>` : `<p class="muted-note">Nada a receber: conta quitada.</p>`}`;
}

/* ---- registrar recebimento e dividir em parcelas (valores e datas livres) ---- */
function recRenumber(dealId) {
  const list = receivables.filter(r => r.dealId === dealId).sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)) || a.createdAt - b.createdAt);
  const changed = [];
  list.forEach((r, i) => {
    if (r.installmentNumber !== i + 1 || r.installmentsTotal !== list.length) { r.installmentNumber = i + 1; r.installmentsTotal = list.length; changed.push(r); }
  });
  return changed;
}
function recRefresh() { renderReceivables(); renderFinanceiroOverview(); }
/* editar a data de um pagamento já realizado e excluir parcelas: só ADM e Financeiro (o banco também confere) */
function recCanManagePaid() { return !!session && (session.role === "ADM" || session.role === "Financeiro"); }

/* ---- comprovante de cada pagamento recebido: arquivo PRIVADO no bucket receivable-proofs (só quem tem o módulo Financeiro) ----
   A linha da parcela paga guarda o caminho (file_path) e o nome (file_name). Um pagamento que quita mais de uma parcela
   aponta todas para o mesmo arquivo; o arquivo só sai do bucket quando nenhuma linha usa mais. */
const REC_PROOF_BUCKET = "receivable-proofs";
const REC_PROOF_MAX = 10 * 1024 * 1024;
const REC_PROOF_TYPES = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic", heif: "image/heif" };
function recProofCheck(file) {
  const dot = file.name.lastIndexOf(".");
  const extRaw = dot >= 0 ? file.name.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, "") : "";
  const type = Object.values(REC_PROOF_TYPES).includes(file.type) ? file.type : REC_PROOF_TYPES[extRaw];
  if (!type) return { ok: false, msg: "Formato não aceito. Envie uma imagem (JPG, PNG, WEBP ou HEIC) ou um PDF." };
  if (!(file.size > 0)) return { ok: false, msg: "O arquivo está vazio." };
  if (file.size > REC_PROOF_MAX) return { ok: false, msg: "Arquivo muito grande (máximo 10 MB)." };
  const ext = REC_PROOF_TYPES[extRaw] === type ? extRaw : Object.keys(REC_PROOF_TYPES).find(k => REC_PROOF_TYPES[k] === type);
  return { ok: true, type, ext };
}
const recProofSize = n => (n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1).replace(".", ",")} MB`);
function recProofCell(r) {
  const noteBtn = ` <button type="button" class="btn btn-ghost btn-sm" data-act="note" data-id="${r.id}" title="${r.nota ? escapeHtml(r.nota) : "Adicionar anotação a este pagamento"}">📝 Anotações${r.nota ? " •" : ""}</button>`;
  const notePreview = r.nota ? `<div class="muted-note rec-note-preview" style="margin-top:4px;white-space:pre-wrap;">${escapeHtml(r.nota.length > 120 ? r.nota.slice(0, 120).trimEnd() + "…" : r.nota)}</div>` : "";
  if (r.filePath) {
    return `<button type="button" class="btn btn-ghost btn-sm" data-act="view-proof" data-id="${r.id}" title="${escapeHtml(r.fileName || "Comprovante")}">📎 Ver</button>`
      + (recCanManagePaid() ? ` <button type="button" class="btn btn-ghost btn-sm" data-act="attach-proof" data-id="${r.id}">Trocar</button>` : "")
      + noteBtn + notePreview;
  }
  return `<button type="button" class="btn btn-ghost btn-sm" data-act="attach-proof" data-id="${r.id}">+ Anexar</button>` + noteBtn + notePreview;
}
/* sobe o arquivo numa pasta nova; devolve { path } ou { error } (error vazio = o aviso já saiu, como no "Ver como") */
async function recUploadProof(file) {
  const chk = recProofCheck(file);
  if (!chk.ok) return { error: chk.msg };
  const path = `${uid()}/comprovante-${Date.now()}.${chk.ext}`;
  const { error } = await supabase.storage.from(REC_PROOF_BUCKET).upload(path, file, { contentType: chk.type });
  if (error) {
    console.error("Erro ao enviar comprovante do pagamento:", error);
    return { error: error.code === "VIEW_AS" ? "" : "Não consegui enviar o comprovante. Confira a conexão e tente de novo." };
  }
  return { path };
}
/* apaga o arquivo do bucket, se nenhuma linha (conferido no banco, não só na tela) ainda aponta para ele */
async function recRemoveProof(path) {
  if (!path) return;
  const { data, error: e1 } = await supabase.from("receivables").select("id").eq("file_path", path).limit(1);
  if (e1 || (data && data.length)) return;
  const { error } = await supabase.storage.from(REC_PROOF_BUCKET).remove([path]);
  if (error) console.error("Erro ao apagar comprovante do pagamento:", error);
}
/* abre um arquivo PRIVADO do Storage numa aba nova. Baixa o arquivo (mesma permissão de leitura da URL assinada) e abre como blob:
   assim o PDF aparece no visualizador do navegador sem depender dos cabeçalhos da resposta do Storage (que podem deixar a aba em branco). */
async function openPrivateFile(bucket, path, missingMsg) {
  const win = window.open("", "_blank");
  const { data, error } = await supabase.storage.from(bucket).download(path);
  if (error || !data) {
    if (error) console.error("Erro ao baixar arquivo privado:", error);
    if (win) win.close();
    alert(missingMsg || "Não consegui abrir o comprovante.");
    return;
  }
  const dot = path.lastIndexOf(".");
  const type = REC_PROOF_TYPES[dot >= 0 ? path.slice(dot + 1).toLowerCase() : ""] || data.type || "application/octet-stream";
  const url = URL.createObjectURL(data.type === type ? data : new Blob([data], { type }));
  if (win) win.location.href = url;
  else { const a = document.createElement("a"); a.href = url; a.target = "_blank"; a.rel = "noopener"; document.body.appendChild(a); a.click(); a.remove(); }
  setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000);
}
async function recOpenProof(path) { return openPrivateFile(REC_PROOF_BUCKET, path); }
/* anexa (ou troca) o comprovante de um pagamento JÁ registrado */
let recAttachBusy = false;
async function recAttachProof(id, file) {
  if (recAttachBusy) return;
  const r = receivables.find(x => x.id === id);
  if (!r || !r.paid) return;
  recAttachBusy = true;
  try {
    const old = r.filePath || null;
    const up = await recUploadProof(file);
    if (!up.path) { if (up.error) alert(up.error); return; }
    const name = file.name.slice(0, 200);
    const { data, error } = await supabase.from("receivables").update({ file_path: up.path, file_name: name }).eq("id", id).select("id");
    if (error || !data || !data.length) {
      if (error) console.error("Erro ao salvar comprovante do pagamento:", error);
      await supabase.storage.from(REC_PROOF_BUCKET).remove([up.path]);
      alert("Não foi possível salvar o comprovante. Confira sua permissão e tente de novo.");
      return;
    }
    r.filePath = up.path; r.fileName = name;
    recRefresh();
    if (old && old !== up.path) await recRemoveProof(old);
    if (typeof agendaToast === "function") agendaToast(old ? "Comprovante trocado" : "Comprovante anexado");
  } finally { recAttachBusy = false; }
}

function recEnsureModals() {
  if (document.getElementById("rec-recv-backdrop")) return;
  const wrap = document.createElement("div");
  wrap.innerHTML = `
  <div class="modal-backdrop" id="rec-recv-backdrop"><div class="modal">
    <div class="modal-header"><h2>Registrar recebimento</h2><button class="btn-icon" id="rec-recv-close" type="button">&times;</button></div>
    <form id="rec-recv-form">
      <p class="muted-note" id="rec-recv-info"></p>
      <label><span>Valor recebido (€)</span><input type="number" id="rec-recv-amount" min="0.01" step="0.01" required></label>
      <label><span>Data do recebimento</span><input type="date" id="rec-recv-date" required></label>
      <p class="muted-note">Se for menos que o valor da parcela, o que faltar continua como pendente, com o mesmo vencimento.</p>
      <div class="modal-actions"><div class="spacer"></div>
        <button type="button" class="btn btn-ghost" id="rec-recv-cancel">Cancelar</button>
        <button type="submit" class="btn btn-primary">Salvar recebimento</button></div>
    </form></div></div>
  <div class="modal-backdrop" id="rec-pay-backdrop"><div class="modal">
    <div class="modal-header"><h2>Registrar pagamento</h2><button class="btn-icon" id="rec-pay-close" type="button">&times;</button></div>
    <form id="rec-pay-form">
      <p class="muted-note" id="rec-pay-info"></p>
      <label><span>Valor recebido (€)</span><input type="number" id="rec-pay-amount" min="0.01" step="0.01" required></label>
      <label><span>Data do recebimento</span><input type="date" id="rec-pay-date" required></label>
      <div class="enr-passport-box">
        <span class="enr-passport-title">Comprovante do pagamento (opcional)</span>
        <div class="enr-photo-row">
          <input type="file" id="rec-pay-proof" accept="image/*,application/pdf" hidden>
          <button type="button" class="btn btn-ghost btn-sm" id="rec-pay-proof-pick">Anexar comprovante</button>
          <button type="button" class="btn btn-ghost btn-sm" id="rec-pay-proof-clear" style="display:none;">Tirar arquivo</button>
        </div>
        <span class="muted-note" id="rec-pay-proof-status"></span>
      </div>
      <p class="muted-note">O valor sai do saldo a receber. Pode ser qualquer valor, sem parcelas.</p>
      <div class="modal-actions"><div class="spacer"></div>
        <button type="button" class="btn btn-ghost" id="rec-pay-cancel">Cancelar</button>
        <button type="submit" class="btn btn-primary" id="rec-pay-save">Salvar pagamento</button></div>
    </form></div></div>
  <input type="file" id="rec-attach-input" accept="image/*,application/pdf" hidden>
  <div class="modal-backdrop" id="rec-date-backdrop"><div class="modal">
    <div class="modal-header"><h2>Editar data do pagamento</h2><button class="btn-icon" id="rec-date-close" type="button">&times;</button></div>
    <form id="rec-date-form">
      <p class="muted-note" id="rec-date-info"></p>
      <label><span>Data do recebimento</span><input type="date" id="rec-date-value" required></label>
      <div class="modal-actions"><div class="spacer"></div>
        <button type="button" class="btn btn-ghost" id="rec-date-cancel">Cancelar</button>
        <button type="submit" class="btn btn-primary" id="rec-date-save">Salvar data</button></div>
    </form></div></div>
  <div class="modal-backdrop" id="rec-note-backdrop"><div class="modal">
    <div class="modal-header"><h2>Anotações do pagamento</h2><button class="btn-icon" id="rec-note-close" type="button">&times;</button></div>
    <form id="rec-note-form">
      <p class="muted-note" id="rec-note-info"></p>
      <label style="display:flex;flex-direction:column;gap:6px;"><span>Anotação</span>
        <textarea id="rec-note-text" rows="6" maxlength="2000" placeholder="Ex.: pago por transferência da mãe do aluno; conferido no extrato..." style="width:100%;box-sizing:border-box;font:inherit;resize:vertical;"></textarea></label>
      <p class="muted-note">Só quem acessa o Financeiro vê esta anotação. O aluno não vê.</p>
      <div class="modal-actions"><div class="spacer"></div>
        <button type="button" class="btn btn-ghost" id="rec-note-cancel">Cancelar</button>
        <button type="submit" class="btn btn-primary" id="rec-note-save">Salvar anotação</button></div>
    </form></div></div>
  <div class="modal-backdrop" id="rec-split-backdrop"><div class="modal">
    <div class="modal-header"><h2>Entrada e parcelas</h2><button class="btn-icon" id="rec-split-close" type="button">&times;</button></div>
    <form id="rec-split-form">
      <p class="muted-note" id="rec-split-info"></p>
      <div class="rec-split-gen">
        <label><span>Ou gerar parcelas iguais</span><input type="number" id="rec-split-n" min="2" max="60" value="2"></label>
        <label><span>1ª em</span><input type="date" id="rec-split-first"></label>
        <button type="button" class="btn btn-ghost btn-sm" id="rec-split-gen">Gerar</button>
      </div>
      <div id="rec-split-rows"></div>
      <button type="button" class="btn btn-ghost btn-sm" id="rec-split-add">+ Adicionar parcela</button>
      <p class="rec-split-sum" id="rec-split-sum"></p>
      <div class="modal-actions"><div class="spacer"></div>
        <button type="button" class="btn btn-ghost" id="rec-split-cancel">Cancelar</button>
        <button type="submit" class="btn btn-primary" id="rec-split-save">Salvar entrada e parcelas</button></div>
    </form></div></div>`;
  while (wrap.firstChild) document.body.appendChild(wrap.firstChild);
  const $ = id => document.getElementById(id);
  const closeRecv = () => $("rec-recv-backdrop").classList.remove("open");
  const closeSplit = () => $("rec-split-backdrop").classList.remove("open");
  ["rec-recv-close", "rec-recv-cancel"].forEach(i => $(i).addEventListener("click", closeRecv));
  ["rec-split-close", "rec-split-cancel"].forEach(i => $(i).addEventListener("click", closeSplit));
  $("rec-recv-backdrop").addEventListener("click", e => { if (e.target.id === "rec-recv-backdrop") closeRecv(); });
  $("rec-split-backdrop").addEventListener("click", e => { if (e.target.id === "rec-split-backdrop") closeSplit(); });

  /* pagamento do cliente: abate o valor do saldo (vale qualquer valor; sem parcelas) */
  const closePay = () => $("rec-pay-backdrop").classList.remove("open");
  ["rec-pay-close", "rec-pay-cancel"].forEach(i => $(i).addEventListener("click", closePay));
  $("rec-pay-backdrop").addEventListener("click", e => { if (e.target.id === "rec-pay-backdrop") closePay(); });
  /* comprovante (opcional) do pagamento que está sendo registrado */
  let recPayProofFile = null, recPayBusy = false;
  const recPayProofShow = () => {
    const f = recPayProofFile;
    $("rec-pay-proof-status").textContent = f ? `${f.name} (${recProofSize(f.size)}) — será enviado ao salvar` : "Nenhum arquivo. Imagem ou PDF, até 10 MB.";
    $("rec-pay-proof-pick").textContent = f ? "Trocar arquivo" : "Anexar comprovante";
    $("rec-pay-proof-clear").style.display = f ? "" : "none";
  };
  $("rec-pay-proof-pick").addEventListener("click", () => $("rec-pay-proof").click());
  $("rec-pay-proof").addEventListener("change", e => {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    const chk = recProofCheck(f);
    if (!chk.ok) { alert(chk.msg); return; }
    recPayProofFile = f;
    recPayProofShow();
  });
  $("rec-pay-proof-clear").addEventListener("click", () => { recPayProofFile = null; recPayProofShow(); });

  $("rec-pay-form").addEventListener("submit", async e => {
    e.preventDefault();
    if (recPayBusy) return;
    const g0 = recGroups().find(x => x.key === recPayKey);
    if (!g0) return;
    const amt = round2(parseFloat($("rec-pay-amount").value));
    const when = $("rec-pay-date").value;
    if (!(amt > 0) || !when) return;
    if (when > localDayStr(Date.now())) { alert("A data do recebimento não pode ser no futuro."); return; }
    if (amt > g0.pending + 0.005) { alert(`O valor (${currency(amt)}) passa do saldo a receber (${currency(g0.pending)}).`); return; }
    const saveBtn = $("rec-pay-save");
    recPayBusy = true; saveBtn.disabled = true;
    try {
      /* o comprovante sobe ANTES de lançar o pagamento: se falhar, nada é lançado e o formulário continua aberto, preenchido */
      let proof = null;
      if (recPayProofFile) {
        saveBtn.textContent = "Enviando comprovante...";
        const up = await recUploadProof(recPayProofFile);
        if (!up.path) { if (up.error) alert(up.error); return; }
        proof = { path: up.path, name: recPayProofFile.name.slice(0, 200) };
      }
      /* a conta é lida de novo depois da espera: outra pessoa pode ter mexido nela enquanto o arquivo subia */
      const g = recGroups().find(x => x.key === recPayKey);
      if (!g || amt > g.pending + 0.005) {
        if (proof) await supabase.storage.from(REC_PROOF_BUCKET).remove([proof.path]);
        closePay();
        recRefresh();
        alert("O saldo desta conta mudou enquanto o comprovante subia. Nada foi lançado: abra o pagamento de novo e confira os valores.");
        return;
      }
      const paidAt = new Date(`${when}T12:00:00`).getTime();
      const open = g.rows.filter(r => !r.paid).sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)) || a.createdAt - b.createdAt);
      const toSave = [], paidNow = [];
      let left = amt;
      for (const r of open) {
        if (left <= 0.004) break;
        if (left >= r.amount - 0.005) { left = round2(left - r.amount); r.paid = true; r.paidAt = paidAt; toSave.push(r); paidNow.push(r); }
        else {
          const rest = { id: uid(), dealId: r.dealId, clientName: r.clientName, installmentNumber: r.installmentNumber, installmentsTotal: r.installmentsTotal,
            amount: round2(r.amount - left), dueDate: r.dueDate, paid: false, paidAt: null, createdAt: Date.now() };
          receivables.push(rest);
          r.amount = left; r.paid = true; r.paidAt = paidAt; left = 0;
          toSave.push(r, rest); paidNow.push(r);
        }
      }
      if (g.dealId) toSave.push(...recRenumber(g.dealId));
      closePay();
      recRefresh();
      const ok = await saveReceivables([...new Set(toSave)]);
      if (!ok) {
        if (proof) await supabase.storage.from(REC_PROOF_BUCKET).remove([proof.path]);
        alert("Não foi possível salvar o pagamento. Recarregue a página e confira antes de tentar de novo.");
        return;
      }
      /* liga o comprovante às parcelas que este pagamento quitou (update direto só nas colunas do arquivo) */
      let proofOk = true;
      if (proof) {
        const ids = paidNow.map(r => r.id);
        const { data, error } = await supabase.from("receivables").update({ file_path: proof.path, file_name: proof.name }).in("id", ids).select("id");
        if (error) console.error("Erro ao ligar o comprovante ao pagamento:", error);
        const done = new Set((!error && data ? data : []).map(x => x.id));
        paidNow.forEach(r => { if (done.has(r.id)) { r.filePath = proof.path; r.fileName = proof.name; } });
        if (!done.size) await supabase.storage.from(REC_PROOF_BUCKET).remove([proof.path]);
        proofOk = done.size === ids.length;
        recRefresh();
      }
      if (!proofOk) alert("O pagamento foi registrado, mas o comprovante não ficou salvo. Use \"+ Anexar\" na linha do pagamento para tentar de novo.");
      else if (typeof agendaToast === "function") agendaToast(proof ? "Pagamento registrado, com comprovante" : "Pagamento registrado");
    } finally {
      recPayBusy = false; saveBtn.disabled = false; saveBtn.textContent = "Salvar pagamento";
    }
  });
  window.recOpenPay = key => {
    const g = recGroups().find(x => x.key === key);
    if (!g) return;
    recPayKey = key;
    $("rec-pay-info").textContent = `${g.name} — valor total ${currency(g.total)}, já recebido ${currency(g.received)}, saldo ${currency(g.pending)}.`;
    $("rec-pay-amount").value = "";
    $("rec-pay-amount").max = g.pending;
    $("rec-pay-date").value = localDayStr(Date.now());
    $("rec-pay-date").max = localDayStr(Date.now());
    recPayProofFile = null;
    recPayProofShow();
    $("rec-pay-backdrop").classList.add("open");
    $("rec-pay-amount").focus();
  };

  /* anexar (ou trocar) o comprovante de um pagamento que já estava registrado */
  let recAttachId = null;
  window.recPickProof = id => { recAttachId = id; $("rec-attach-input").click(); };
  $("rec-attach-input").addEventListener("change", async e => {
    const f = e.target.files[0], id = recAttachId;
    e.target.value = ""; recAttachId = null;
    if (!f || !id) return;
    const chk = recProofCheck(f);
    if (!chk.ok) { alert(chk.msg); return; }
    await recAttachProof(id, f);
  });

  /* anotação de um pagamento já registrado (coluna receivables.nota, update direto) */
  let recNoteId = null;
  const closeNote = () => { $("rec-note-backdrop").classList.remove("open"); recNoteId = null; };
  ["rec-note-close", "rec-note-cancel"].forEach(i => $(i).addEventListener("click", closeNote));
  $("rec-note-backdrop").addEventListener("click", e => { if (e.target.id === "rec-note-backdrop") closeNote(); });
  window.recOpenNote = id => {
    const r = receivables.find(x => x.id === id); if (!r) return;
    recNoteId = id;
    $("rec-note-info").textContent = `${r.clientName} — pagamento de ${currency(r.amount)}${r.paidAt ? ` em ${new Date(r.paidAt).toLocaleDateString("pt-BR")}` : ""}.`;
    $("rec-note-text").value = r.nota || "";
    $("rec-note-backdrop").classList.add("open");
    $("rec-note-text").focus();
  };
  $("rec-note-form").addEventListener("submit", async e => {
    e.preventDefault();
    const r = receivables.find(x => x.id === recNoteId); if (!r) return;
    const text = $("rec-note-text").value.trim();
    const btn = $("rec-note-save");
    btn.disabled = true;
    const { data, error } = await supabase.from("receivables").update({ nota: text || null }).eq("id", r.id).select("id");
    btn.disabled = false;
    if (error || !data || !data.length) {
      if (error) console.error("Erro ao salvar anotação do pagamento:", error);
      if (!error || error.code !== "VIEW_AS") alert("Não foi possível salvar a anotação. Confira sua permissão e tente de novo.");
      return;
    }
    r.nota = text;
    closeNote();
    recRefresh();
    if (typeof agendaToast === "function") agendaToast(text ? "Anotação salva" : "Anotação removida");
  });

  /* data de um pagamento já realizado */
  const closeDate = () => $("rec-date-backdrop").classList.remove("open");
  ["rec-date-close", "rec-date-cancel"].forEach(i => $(i).addEventListener("click", closeDate));
  $("rec-date-backdrop").addEventListener("click", e => { if (e.target.id === "rec-date-backdrop") closeDate(); });
  const localDay = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  $("rec-date-form").addEventListener("submit", async e => {
    e.preventDefault();
    const r = receivables.find(x => x.id === recDateId);
    const when = $("rec-date-value").value;
    if (!r || !when || when > localDay(Date.now())) return;
    const before = r.paidAt;
    const btn = $("rec-date-save");
    btn.disabled = true;
    r.paidAt = new Date(`${when}T12:00:00`).getTime();
    const ok = await saveReceivables([r]);
    btn.disabled = false;
    if (!ok) { r.paidAt = before; alert("Não foi possível salvar a data. Confira sua permissão e tente de novo."); return; }
    closeDate();
    recRefresh();
  });
  window.recOpenDate = id => {
    const r = receivables.find(x => x.id === id); if (!r || !recCanManagePaid()) return;
    recDateId = id;
    $("rec-date-info").textContent = `${r.clientName} — parcela ${r.installmentNumber}/${r.installmentsTotal}: ${currency(r.amount)}.`;
    $("rec-date-value").value = r.paidAt ? localDay(r.paidAt) : "";
    $("rec-date-value").max = localDay(Date.now());
    $("rec-date-backdrop").classList.add("open");
  };

  /* recebimento */
  $("rec-recv-form").addEventListener("submit", async e => {
    e.preventDefault();
    const r = receivables.find(x => x.id === recRecvId);
    if (!r) return;
    const amt = round2(parseFloat($("rec-recv-amount").value));
    const when = $("rec-recv-date").value || new Date().toISOString().slice(0, 10);
    if (!(amt > 0)) return;
    const paidAt = new Date(`${when}T12:00:00`).getTime();
    const toSave = [r];
    if (amt < r.amount - 0.005) {
      /* recebimento parcial: esta parcela vira o que foi recebido (paga) e o resto fica pendente */
      const rest = { id: uid(), dealId: r.dealId, clientName: r.clientName, installmentNumber: r.installmentNumber, installmentsTotal: r.installmentsTotal,
        amount: round2(r.amount - amt), dueDate: r.dueDate, paid: false, paidAt: null, createdAt: Date.now() };
      receivables.push(rest); toSave.push(rest);
      r.amount = amt;
    } else if (amt > r.amount + 0.005) {
      r.amount = amt;   /* recebeu mais do que o previsto: a parcela passa a refletir o valor recebido */
    }
    r.paid = true; r.paidAt = paidAt;
    toSave.push(...recRenumber(r.dealId));
    closeRecv();
    recRefresh();
    const ok = await saveReceivables([...new Set(toSave)]);
    if (!ok) alert("Não foi possível salvar o recebimento. Recarregue a página e confira antes de tentar de novo.");
  });

  /* divisão */
  const rowsEl = $("rec-split-rows");
  const rowHtml = (amount, due) => `<div class="rec-split-row"><span class="rs-tag"></span><input type="number" class="rs-amt" min="0.01" step="0.01" placeholder="Valor (€)" value="${amount == null ? "" : amount}"><input type="date" class="rs-due" value="${due || ""}"><button type="button" class="btn-icon rs-del" title="Remover">&times;</button></div>`;
  /* a 1ª linha é a ENTRADA; as demais são parcelas avulsas, com o valor que o cliente decidir */
  const tagRows = () => rowsEl.querySelectorAll(".rec-split-row").forEach((el, i) => { el.querySelector(".rs-tag").textContent = i === 0 ? "Entrada" : `Parcela ${i}`; });
  const sumUpdate = () => {
    const r = receivables.find(x => x.id === recSplitId); if (!r) return;
    tagRows();
    const total = round2([...rowsEl.querySelectorAll(".rs-amt")].reduce((a, i) => a + (parseFloat(i.value) || 0), 0));
    const diff = round2(r.amount - total);
    const sumEl = $("rec-split-sum");
    if (diff < -0.005) { sumEl.textContent = `Passou ${currency(-diff)} do valor da conta (total informado ${currency(total)})`; sumEl.classList.remove("ok"); }
    else if (diff < 0.005) { sumEl.textContent = `Total informado: ${currency(total)} ✓ — nada sobra`; sumEl.classList.add("ok"); }
    else { sumEl.textContent = total > 0 ? `Informado ${currency(total)} · saldo de ${currency(diff)} fica pendente (você divide depois, quando o cliente combinar)` : `Informe a entrada e as parcelas; o que sobrar fica como saldo pendente`; sumEl.classList.toggle("ok", total > 0); }
    $("rec-split-save").disabled = !(total > 0.004 && diff > -0.005);
  };
  rowsEl.addEventListener("input", sumUpdate);
  rowsEl.addEventListener("click", e => { if (e.target.closest(".rs-del")) { e.target.closest(".rec-split-row").remove(); sumUpdate(); } });
  $("rec-split-add").addEventListener("click", () => {
    const r = receivables.find(x => x.id === recSplitId); if (!r) return;
    const last = [...rowsEl.querySelectorAll(".rs-due")].pop();
    let next = r.dueDate;
    if (last && last.value) { const d = new Date(`${last.value}T00:00:00`); d.setMonth(d.getMonth() + 1); next = d.toISOString().slice(0, 10); }
    rowsEl.insertAdjacentHTML("beforeend", rowHtml("", next));
    sumUpdate();
    const inputs = rowsEl.querySelectorAll(".rs-amt"); inputs[inputs.length - 1].focus();
  });
  $("rec-split-gen").addEventListener("click", () => {
    const r = receivables.find(x => x.id === recSplitId); if (!r) return;
    const n = Math.max(2, Math.min(60, parseInt($("rec-split-n").value, 10) || 2));
    const first = $("rec-split-first").value || r.dueDate;
    const each = round2(r.amount / n);
    rowsEl.innerHTML = "";
    for (let i = 0; i < n; i++) {
      const d = new Date(`${first}T00:00:00`); d.setMonth(d.getMonth() + i);
      rowsEl.insertAdjacentHTML("beforeend", rowHtml(i === n - 1 ? round2(r.amount - each * (n - 1)) : each, d.toISOString().slice(0, 10)));
    }
    sumUpdate();
  });
  $("rec-split-form").addEventListener("submit", async e => {
    e.preventDefault();
    const r = receivables.find(x => x.id === recSplitId); if (!r) return;
    const rows = [...rowsEl.querySelectorAll(".rec-split-row")].map(el => ({ amount: round2(parseFloat(el.querySelector(".rs-amt").value)), due: el.querySelector(".rs-due").value }));
    if (!rows.length || rows.some(x => !(x.amount > 0) || !x.due)) { alert("Preencha o valor e a data de todas as linhas."); return; }
    const informed = round2(rows.reduce((a, x) => a + x.amount, 0));
    if (informed > r.amount + 0.005) { alert("A soma passou do valor da conta a receber."); return; }
    const toSave = [r];
    const original = r.amount;
    r.amount = rows[0].amount; r.dueDate = rows[0].due;
    const mk = (amount, due) => ({ id: uid(), dealId: r.dealId, clientName: r.clientName, installmentNumber: 1, installmentsTotal: 1, amount, dueDate: due, paid: false, paidAt: null, createdAt: Date.now() });
    rows.slice(1).forEach(x => { const n = mk(x.amount, x.due); receivables.push(n); toSave.push(n); });
    /* o que não foi distribuído continua pendente, num saldo que pode ser dividido de novo depois */
    const saldo = round2(original - informed);
    if (saldo > 0.005) {
      const lastDue = rows.map(x => x.due).sort().pop();
      const d = new Date(`${lastDue}T00:00:00`); d.setMonth(d.getMonth() + 1);
      const n = mk(saldo, d.toISOString().slice(0, 10)); receivables.push(n); toSave.push(n);
    }
    toSave.push(...recRenumber(r.dealId));
    closeSplit();
    recRefresh();
    const ok = await saveReceivables([...new Set(toSave)]);
    if (!ok) alert("Não foi possível salvar as parcelas. Recarregue a página e confira antes de tentar de novo.");
  });
  window.recOpenSplit = id => {
    const r = receivables.find(x => x.id === id); if (!r) return;
    recSplitId = id;
    $("rec-split-info").textContent = `${r.clientName} — valor da conta: ${currency(r.amount)}. Informe a entrada e as parcelas avulsas do jeito que o cliente combinou (valores livres). O que não for distribuído fica como saldo pendente.`;
    $("rec-split-first").value = r.dueDate;
    rowsEl.innerHTML = rowHtml("", r.dueDate);   /* 1ª linha = entrada, sem valor sugerido */
    sumUpdate();
    $("rec-split-backdrop").classList.add("open");
    rowsEl.querySelector(".rs-amt").focus();
  };
  window.recOpenRecv = id => {
    const r = receivables.find(x => x.id === id); if (!r) return;
    recRecvId = id;
    $("rec-recv-info").textContent = `${r.clientName} — parcela ${r.installmentNumber}/${r.installmentsTotal}: ${currency(r.amount)}, vencimento ${formatDate(r.dueDate)}.`;
    $("rec-recv-amount").value = r.amount;
    $("rec-recv-date").value = new Date().toISOString().slice(0, 10);
    $("rec-recv-backdrop").classList.add("open");
  };
}
let recRecvId = null, recSplitId = null, recDateId = null, recPayKey = null;
const localDayStr = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

/* total da conta abaixo da cotação do contrato: soma a diferença ao saldo a receber (ou cria o saldo, se tudo já foi pago) */
async function recCompleteGap(key) {
  const g = recGroups().find(x => x.key === key);
  if (!g || !g.dealId) return;
  const gap = round2(g.quote - g.total);
  if (!(gap > 0.005)) return;
  const open = g.rows.filter(r => !r.paid).sort((a, b) => String(b.dueDate).localeCompare(String(a.dueDate)) || b.createdAt - a.createdAt);
  if (!confirm(`${g.name}\n\nCotação do contrato: ${currency(g.quote)}\nTotal atual da conta: ${currency(g.total)}\n\nSomar ${currency(gap)} ao saldo a receber? O valor já recebido não muda.`)) return;
  let target;
  if (open.length) { target = open[0]; target.amount = round2(target.amount + gap); }
  else {
    const last = g.rows.slice().sort((a, b) => String(b.dueDate).localeCompare(String(a.dueDate)))[0];
    target = { id: uid(), dealId: g.dealId, clientName: g.name, installmentNumber: 1, installmentsTotal: 1, amount: gap, dueDate: recDeadline(g).date, paid: false, paidAt: null, createdAt: Date.now() };
    receivables.push(target);
  }
  const toSave = [target, ...recRenumber(g.dealId)];
  recRefresh();
  if (!(await saveReceivables([...new Set(toSave)]))) alert("Não foi possível salvar. Recarregue a página e confira antes de tentar de novo.");
  else if (typeof agendaToast === "function") agendaToast("Saldo completado");
}

async function recApplyDeadline(key) {
  const g = recGroups().find(x => x.key === key);
  if (!g) return;
  const dl = recDeadline(g);
  const open = g.rows.filter(r => !r.paid && r.dueDate !== dl.date);
  if (!open.length) return;
  if (!confirm(`${g.name}\n\nMudar o vencimento do saldo devedor (${currency(g.pending)}) para ${formatDate(dl.date)}${dl.byArrival ? ` (30 dias antes da chegada, ${formatDate(dl.arrival)})` : " (prazo padrão de 11 meses)"}?\n\nIsso vale para ${open.length} lançamento(s) em aberto; o que já foi recebido não muda.`)) return;
  open.forEach(r => { r.dueDate = dl.date; });
  recRefresh();
  if (!(await saveReceivables(open))) alert("Não foi possível salvar. Recarregue a página e confira antes de tentar de novo.");
  else if (typeof agendaToast === "function") agendaToast("Vencimento do saldo ajustado");
}

async function recDeleteInstallment(id) {
  const r = receivables.find(x => x.id === id);
  if (!r || !recCanManagePaid()) return;
  const siblings = receivables.filter(x => x.dealId === r.dealId && x.clientName === r.clientName);
  const total = siblings.reduce((acc, x) => acc + (Number(x.amount) || 0), 0);
  const lines = [`Excluir a parcela ${r.installmentNumber}/${r.installmentsTotal} de ${r.clientName}, de ${currency(r.amount)}?`];
  if (r.paid) lines.push(`Ela já está paga: ${currency(r.amount)} sai do valor recebido e do caixa.`);
  lines.push(siblings.length > 1 ? `O total desta conta passa de ${currency(total)} para ${currency(total - r.amount)}.` : "É a única parcela: o cliente sai de Contas a Receber.");
  lines.push("Esta ação não pode ser desfeita.");
  if (!confirm(lines.join("\n\n"))) return;
  const { data, error } = await supabase.from("receivables").delete().eq("id", id).select("id");
  if (error || !data || !data.length) {
    if (error) console.error("Erro ao excluir parcela:", error);
    alert("Não foi possível excluir a parcela. Confira sua permissão e tente de novo.");
    return;
  }
  receivables = receivables.filter(x => x.id !== id);
  const renumbered = r.dealId ? recRenumber(r.dealId) : [];
  recRefresh();
  if (renumbered.length && !(await saveReceivables(renumbered))) alert("A parcela foi excluída, mas a numeração das demais não foi salva. Recarregue a página e confira.");
  if (r.filePath) await recRemoveProof(r.filePath);   /* o comprovante só sai do bucket se nenhuma outra parcela usa o mesmo arquivo */
}

document.getElementById("subview-fin-receivables").addEventListener("click", async e => {
  const openBtn = e.target.closest("[data-rec-open]");
  if (openBtn) { recDetailKey = openBtn.dataset.recOpen; renderReceivables(); window.scrollTo({ top: 0 }); return; }
  if (e.target.closest("[data-rec-back]")) { recDetailKey = null; renderReceivables(); return; }
  const act = e.target.closest('button[data-act="receive"], button[data-act="split"], button[data-act="edit-paid-date"]');
  if (act) {
    recEnsureModals();
    const open = { receive: window.recOpenRecv, split: window.recOpenSplit, "edit-paid-date": window.recOpenDate }[act.dataset.act];
    open(act.dataset.id);
    return;
  }
  const payBtn = e.target.closest('button[data-act="pay"]');
  if (payBtn) { recEnsureModals(); window.recOpenPay(payBtn.dataset.key); return; }
  const viewProofBtn = e.target.closest('button[data-act="view-proof"]');
  if (viewProofBtn) { const pr = receivables.find(x => x.id === viewProofBtn.dataset.id); if (pr && pr.filePath) await recOpenProof(pr.filePath); return; }
  const noteBtn = e.target.closest('button[data-act="note"]');
  if (noteBtn) { recEnsureModals(); window.recOpenNote(noteBtn.dataset.id); return; }
  const attachProofBtn = e.target.closest('button[data-act="attach-proof"]');
  if (attachProofBtn) { recEnsureModals(); window.recPickProof(attachProofBtn.dataset.id); return; }
  const dlBtn = e.target.closest('button[data-act="apply-deadline"]');
  if (dlBtn) { await recApplyDeadline(dlBtn.dataset.key); return; }
  const gapBtn = e.target.closest('button[data-act="complete-gap"]');
  if (gapBtn) { await recCompleteGap(gapBtn.dataset.key); return; }
  const del = e.target.closest('button[data-act="delete-installment"]');
  if (del) { await recDeleteInstallment(del.dataset.id); return; }
  const btn = e.target.closest('button[data-act="toggle-paid"]');
  if (!btn) return;
  const r = receivables.find(x => x.id === btn.dataset.id);
  if (!r) return;
  /* o comprovante pertence ao pagamento: se o pagamento volta a pendente, o comprovante dele sai junto (com aviso, para não perder sem querer) */
  const proofPath = r.paid && r.filePath ? r.filePath : null;
  if (proofPath && !confirm("Este pagamento tem um comprovante anexado.\n\nAo marcar como pendente, o comprovante é removido. Continuar?")) return;
  r.paid = !r.paid;
  r.paidAt = r.paid ? Date.now() : null;
  if (proofPath) { r.filePath = null; r.fileName = ""; }
  renderReceivables();
  renderFinanceiroOverview();
  await updateReceivableRemote(r);
  if (proofPath) {
    const { error } = await supabase.from("receivables").update({ file_path: null, file_name: null }).eq("id", r.id);
    if (error) console.error("Erro ao soltar o comprovante da parcela:", error);
    else await recRemoveProof(proofPath);
  }
});
document.getElementById("fin-rec-filter-status").addEventListener("change", renderReceivables);
document.getElementById("fin-rec-sort").addEventListener("change", renderReceivables);
document.getElementById("fin-rec-search").addEventListener("input", renderReceivables);
document.getElementById("fin-rec-filter-clear").addEventListener("click", () => {
  document.getElementById("fin-rec-filter-status").value = "";
  document.getElementById("fin-rec-sort").value = "entrada-desc";
  document.getElementById("fin-rec-search").value = "";
  finPerReset("receivables");
  renderReceivables();
});

/* ---- Despesas ---- */
function renderExpenseFilterOptions() {
  const cats = [...EXPENSE_CATEGORIES, ...COMMISSION_EXPENSE_CATEGORIES];
  document.getElementById("fin-exp-filter-category").innerHTML =
    `<option value="">${t("leads.categoryAll")}</option>` + cats.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
}

/* comissões já pagas (consultores e influencers) são saídas de despesa do mês do pagamento.
   Não são cadastradas como despesa: vêm das próprias comissões, então não há duplicidade. */
const COMMISSION_EXPENSE_CATEGORIES = ["Comissão de consultor", "Comissão de influencer"];
function commissionExpenseItems() {
  const items = [];
  commissions.filter(c => c.status === "Pago" && c.paidAt).forEach(c => {
    const consultant = users.find(u => u.id === c.consultorId);
    items.push({
      id: `comm-${c.id}`, source: "comissao", category: "Comissão de consultor",
      description: `Comissão — ${consultant ? consultant.name : "consultor"}${c.dealName ? " · " + c.dealName : ""}`,
      amount: Number(c.amount) || 0, dueDate: localDayStr(c.paidAt), paid: true, paidAt: c.paidAt,
    });
  });
  influencerCommissions.filter(c => c.paidAmount > 0 && c.paidAt).forEach(c => {
    items.push({
      id: `inf-${c.id}`, source: "influencer", category: "Comissão de influencer",
      description: `Comissão influencer — ${c.source || "origem"}${c.dealName ? " · " + c.dealName : ""}`,
      amount: Number(c.paidAmount) || 0, dueDate: localDayStr(c.paidAt), paid: true, paidAt: c.paidAt,
    });
  });
  return items;
}
/* despesas cadastradas + comissões pagas: é o que aparece como despesa do mês */
function allExpenseItems() { return expenses.concat(commissionExpenseItems()); }

/* ---- Despesas: tela de progressão do ano (padrão) → clique em um mês mostra só as despesas dele ---- */
let finExpPeriod = "overview";   /* "overview" (progressão do ano) ou o número do mês (1 a 12) */
const FIN_EXP_MONTHS = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
let finExpChart = null;
let finExpYear = new Date().getFullYear();
function refreshFinExpYears() {
  const sel = document.getElementById("fin-exp-year");
  const nowYear = new Date().getFullYear();
  const years = allExpenseItems().map(e => Number(String(e.dueDate || "").slice(0, 4))).filter(Boolean);
  const minYear = Math.min(nowYear, finExpYear, ...years);
  const maxYear = Math.max(nowYear + 1, finExpYear, ...years);
  let html = "";
  for (let y = minYear; y <= maxYear; y++) html += `<option value="${y}">${y}</option>`;
  sel.innerHTML = html;
  sel.value = String(finExpYear);
}
function updateFinExpTabs() {
  document.querySelectorAll("#subview-fin-expenses .fin-ov-tab").forEach(b => b.classList.toggle("active", b.dataset.expMonth === finExpPeriod));
}
function getFilteredExpenses() {
  const category = document.getElementById("fin-exp-filter-category").value;
  const status = document.getElementById("fin-exp-filter-status").value;
  const moeda = document.getElementById("fin-exp-filter-currency").value;
  const monthKey = `${finExpYear}-${finOvPad(Number(finExpPeriod) || 0)}`;
  return allExpenseItems().filter(e => {
    if (category && e.category !== category) return false;
    if (status === "pendente" && e.paid) return false;
    if (status === "pago" && !e.paid) return false;
    if (moeda && (e.currency === "BRL" ? "BRL" : "EUR") !== moeda) return false;
    if (finExpPeriod !== "overview" && String(e.dueDate || "").slice(0, 7) !== monthKey) return false;
    return true;
  });
}

function expenseIsLate(e) { return !e.paid && !!e.dueDate && e.dueDate < localDayStr(Date.now()); }
/* progressão do ano: KPIs, gráfico (pago + pendente por mês e acumulado) e um cartão por mês */
function renderExpenseOverview() {
  const sumOf = arr => round2(arr.reduce((x, e) => x + (Number(e.amount) || 0), 0));
  const yearItems = allExpenseItems().filter(e => String(e.dueDate || "").slice(0, 4) === String(finExpYear));
  const yearLate = yearItems.filter(expenseIsLate);
  const months = [];
  let acc = 0;
  for (let m = 1; m <= 12; m++) {
    const key = `${finExpYear}-${finOvPad(m)}`;
    const items = yearItems.filter(e => String(e.dueDate || "").slice(0, 7) === key);
    const paid = sumOf(items.filter(e => e.paid)), pend = sumOf(items.filter(e => !e.paid));
    acc = round2(acc + paid + pend);
    months.push({ m, count: items.length, paid, pend, total: round2(paid + pend), late: items.filter(expenseIsLate).length, acc });
  }
  document.getElementById("fin-exp-kpis").innerHTML = `
    <div class="fin-exp-kpi"><span>Total do ano ${finExpYear}</span><strong>${currency(sumOf(yearItems))}</strong><small>${yearItems.length} despesa(s)</small></div>
    <div class="fin-exp-kpi is-paid"><span>Já pago</span><strong>${currency(sumOf(yearItems.filter(e => e.paid)))}</strong></div>
    <div class="fin-exp-kpi is-pend"><span>A pagar</span><strong>${currency(sumOf(yearItems.filter(e => !e.paid)))}</strong></div>
    <div class="fin-exp-kpi is-late"><span>Em atraso</span><strong>${currency(sumOf(yearLate))}</strong><small>${yearLate.length} despesa(s)</small></div>`;
  document.getElementById("fin-exp-months").innerHTML = months.map(x => `
    <button type="button" class="fin-exp-month${x.count ? "" : " is-empty"}" data-exp-open="${x.m}">
      <span class="fin-exp-month-name">${FIN_EXP_MONTHS[x.m - 1]}</span>
      <strong class="fin-exp-month-total">${currency(x.total)}</strong>
      <span class="fin-exp-month-split"><i class="pg">Pago ${currency(x.paid)}</i><i class="pe">Pendente ${currency(x.pend)}</i></span>
      <span class="fin-exp-month-foot">${x.count} despesa(s)${x.late ? ` · <b class="is-late">${x.late} em atraso</b>` : ""}</span>
    </button>`).join("");
  if (finExpChart) finExpChart.destroy();
  finExpChart = new Chart(document.getElementById("fin-exp-chart"), {
    data: {
      labels: months.map(x => FIN_EXP_MONTHS[x.m - 1].slice(0, 3)),
      datasets: [
        { type: "bar", label: "Pago", data: months.map(x => x.paid), backgroundColor: "#3167a1", borderRadius: 5, maxBarThickness: 28, stack: "mes" },
        { type: "bar", label: "Pendente", data: months.map(x => x.pend), backgroundColor: "#fb9d2d", borderRadius: 5, maxBarThickness: 28, stack: "mes" },
        { type: "line", label: "Acumulado", data: months.map(x => x.acc), borderColor: "#1f4670", borderDash: [6, 4], backgroundColor: "#1f4670", pointRadius: 3, tension: 0.3, stack: "acumulado" },
      ],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { position: "bottom" }, tooltip: { callbacks: { label: c => `${c.dataset.label}: ${currency(c.parsed.y)}` } } },
      scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, beginAtZero: true, ticks: { callback: v => currency(v) } } },
    },
  });
}

/* despesa em real: o valor digitado (R$) em destaque e o convertido em euro embaixo; em euro, igual a antes */
function expenseBRL(e) { return e.currency === "BRL" ? round2(e.amountOrig ?? e.amount) : 0; }
function expenseCellAmount(e) {
  if (e.currency !== "BRL") return `<td>${currency(e.amount)}</td>`;
  return `<td>${brlFormat(expenseBRL(e))}<div class="cell-muted" style="font-size:12px;font-weight:600;" title="${e.fxRate ? "Câmbio: R$ " + String(e.fxRate).replace(".", ",") + " por 1 €" : ""}">${currency(e.amount)}</div></td>`;
}
function renderExpenses() {
  refreshFinExpYears();
  updateFinExpTabs();
  const overview = finExpPeriod === "overview";
  document.getElementById("fin-exp-overview").style.display = overview ? "" : "none";
  document.getElementById("fin-exp-detail").style.display = overview ? "none" : "";
  if (overview) { renderExpenseOverview(); return; }
  document.getElementById("fin-exp-month-title").textContent = `${FIN_EXP_MONTHS[Number(finExpPeriod) - 1]} de ${finExpYear}`;
  const filtered = getFilteredExpenses().slice().sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate));
  const sumOf = arr => round2(arr.reduce((x, e) => x + (Number(e.amount) || 0), 0));
  document.getElementById("fin-exp-summary").innerHTML = `
    <span><b>${filtered.length}</b> despesa(s)</span>
    <span>Total: <b>${currency(sumOf(filtered))}</b></span>
    <span>Pago: <b>${currency(sumOf(filtered.filter(e => e.paid)))}</b></span>
    <span>Pendente: <b>${currency(sumOf(filtered.filter(e => !e.paid)))}</b></span>
    ${filtered.some(e => e.currency === "BRL") ? `<span>Lançado em real: <b>${brlFormat(round2(filtered.reduce((x, e) => x + expenseBRL(e), 0)))}</b> <small>(já somado no total em euro)</small></span>` : ""}
    ${filtered.some(expenseIsLate) ? `<span style="color:var(--danger);">Em atraso: <b>${filtered.filter(expenseIsLate).length} · ${currency(sumOf(filtered.filter(expenseIsLate)))}</b></span>` : ""}`;
  const tbody = document.getElementById("fin-expenses-tbody");
  tbody.innerHTML = "";
  document.getElementById("fin-expenses-empty").style.display = filtered.length === 0 ? "block" : "none";
  filtered.forEach(e => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td class="cell-primary">${escapeHtml(e.description)}</td>
      <td class="cell-muted">${escapeHtml(e.category)}</td>
      ${expenseCellAmount(e)}
      <td class="cell-muted">${formatDate(e.dueDate)}</td>
      <td><span class="badge ${e.paid ? "badge-good" : expenseIsLate(e) ? "badge-danger" : "badge-warn"}">${e.paid ? t("status.pago") : expenseIsLate(e) ? "Em atraso" : t("status.pendente")}</span></td>
      <td class="cell-actions">›</td>
    `;
    /* comissão paga abre a aba Comissões (não é despesa cadastrada) */
    tr.addEventListener("click", () => {
      if (e.source) { document.querySelector('#financeiro-subtabs [data-fin-subtab="commissions"]')?.click(); return; }
      openExpenseModal(e.id);
    });
    tbody.appendChild(tr);
  });
}
document.getElementById("fin-exp-months").addEventListener("click", e => {
  const b = e.target.closest("[data-exp-open]");
  if (!b) return;
  finExpPeriod = b.dataset.expOpen;
  renderExpenses();
});
document.getElementById("fin-exp-back").addEventListener("click", () => { finExpPeriod = "overview"; renderExpenses(); });
document.getElementById("fin-exp-filter-category").addEventListener("change", renderExpenses);
document.getElementById("fin-exp-filter-status").addEventListener("change", renderExpenses);
document.getElementById("fin-exp-filter-currency").addEventListener("change", renderExpenses);
document.getElementById("fin-exp-filter-clear").addEventListener("click", () => {
  document.getElementById("fin-exp-filter-category").value = "";
  document.getElementById("fin-exp-filter-status").value = "";
  document.getElementById("fin-exp-filter-currency").value = "";
  renderExpenses();
});
document.getElementById("fin-exp-year").addEventListener("change", e => { finExpYear = Number(e.target.value) || new Date().getFullYear(); renderExpenses(); });
document.querySelectorAll("#subview-fin-expenses .fin-ov-tab").forEach(btn => btn.addEventListener("click", () => {
  finExpPeriod = btn.dataset.expMonth;
  renderExpenses();
}));

const expenseModalBackdrop = document.getElementById("expense-modal-backdrop");
const expenseForm = document.getElementById("expense-form");
const expenseBtnDelete = document.getElementById("expense-btn-delete");

/* câmbio sugerido = o da última despesa em real (ou do último gasto de tráfego pago) */
function expenseLastRate() {
  const last = expenses.filter(x => x.currency === "BRL" && x.fxRate).sort((p, q) => String(q.dueDate).localeCompare(String(p.dueDate)))[0];
  if (last) return last.fxRate;
  return typeof adSpendLastRate === "function" ? adSpendLastRate() : "";
}
function expenseUpdateModalUi() {
  const isBRL = document.getElementById("expense-field-currency").value === "BRL";
  document.getElementById("expense-amount-label").textContent = isBRL ? "Valor (R$)" : t("contracts.valueEur");
  document.getElementById("expense-rate-wrap").style.display = isBRL ? "" : "none";
  const prev = document.getElementById("expense-conv-preview");
  if (!isBRL) { prev.textContent = ""; return; }
  const v = parseFloat(document.getElementById("expense-field-amount").value) || 0;
  const rate = parseFloat(document.getElementById("expense-field-rate").value) || 0;
  prev.textContent = !v || !rate ? "Informe o valor e o câmbio para ver a conversão." : `Convertido: ${currency(round2(v / rate))} (em euro)`;
}
["expense-field-currency", "expense-field-amount", "expense-field-rate"].forEach(id =>
  document.getElementById(id).addEventListener("input", expenseUpdateModalUi));

function openExpenseModal(id) {
  expenseForm.reset();
  document.getElementById("expense-field-category").innerHTML = EXPENSE_CATEGORIES.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
  if (id) {
    const e = expenses.find(x => x.id === id);
    document.getElementById("expense-modal-title").textContent = t("fin.editExpenseTitle");
    document.getElementById("expense-id").value = e.id;
    document.getElementById("expense-field-description").value = e.description;
    document.getElementById("expense-field-category").value = e.category;
    document.getElementById("expense-field-currency").value = e.currency === "BRL" ? "BRL" : "EUR";
    document.getElementById("expense-field-amount").value = (e.currency === "BRL" ? e.amountOrig : e.amount) || "";
    document.getElementById("expense-field-rate").value = e.fxRate ?? expenseLastRate();
    document.getElementById("expense-field-due-date").value = e.dueDate || "";
    document.getElementById("expense-field-paid").checked = !!e.paid;
    document.getElementById("expense-field-recurring").checked = !!e.recurring;
    document.getElementById("expense-field-notes").value = e.notes || "";
    expenseBtnDelete.style.display = "inline-block";
  } else {
    document.getElementById("expense-modal-title").textContent = t("fin.newExpenseTitle");
    document.getElementById("expense-id").value = "";
    document.getElementById("expense-field-currency").value = "EUR";
    document.getElementById("expense-field-rate").value = expenseLastRate();
    document.getElementById("expense-field-due-date").value = new Date().toISOString().slice(0, 10);
    expenseBtnDelete.style.display = "none";
  }
  expenseUpdateModalUi();
  expenseModalBackdrop.classList.add("open");
  document.getElementById("expense-field-description").focus();
}
function closeExpenseModal() { expenseModalBackdrop.classList.remove("open"); }

document.getElementById("btn-new-expense").addEventListener("click", () => openExpenseModal(null));
document.getElementById("expense-modal-close").addEventListener("click", closeExpenseModal);
document.getElementById("expense-btn-cancel").addEventListener("click", closeExpenseModal);
expenseModalBackdrop.addEventListener("click", e => { if (e.target === expenseModalBackdrop) closeExpenseModal(); });

/* ---- despesa recorrente: replica até dezembro do ano seguinte ao vencimento; cada mês é uma despesa própria ---- */
function expenseSeries(desc, cat, exceptId) {
  return expenses.filter(x => x.id !== exceptId && x.recurring && x.description === desc && x.category === cat);
}
/* cria as parcelas que faltam (meses após o vencimento até dezembro, sem repetir mês já existente) */
function addMissingRecurringCopies(base, existingSeries) {
  const [y, m, d] = String(base.dueDate).split("-").map(Number);
  const have = new Set(existingSeries.map(x => String(x.dueDate).slice(0, 7)));
  const created = [];
  /* até dezembro do ano seguinte ao vencimento */
  const last = (y + 1) * 12 + 11;
  const baseIdx = y * 12 + (m - 1);
  for (let k = baseIdx + 1; k <= last; k++) {
    const yy = Math.floor(k / 12), mm = (k % 12) + 1;
    const key = `${yy}-${finOvPad(mm)}`;
    if (have.has(key)) continue;
    const day = Math.min(d, new Date(yy, mm, 0).getDate());
    created.push({ id: uid(), description: base.description, category: base.category, amount: base.amount,
      currency: base.currency || "EUR", amountOrig: base.amountOrig ?? base.amount, fxRate: base.fxRate ?? null, fxDate: base.fxDate || null,
      dueDate: `${key}-${finOvPad(day)}`, paid: false, paidAt: null, recurring: true, notes: base.notes || "", createdAt: Date.now() });
  }
  expenses.push(...created);
  return created;
}
/* pergunta o alcance de uma ação em despesa recorrente: retorna o valor escolhido, ou null se cancelar */
function askRecurringScope({ title, text, buttons }) {
  return new Promise(resolve => {
    const back = document.createElement("div");
    back.className = "modal-backdrop open";
    back.innerHTML = `<div class="modal" style="max-width:440px;">
      <div class="modal-header"><h2>${escapeHtml(title)}</h2><button type="button" class="btn-icon" data-x="1">&times;</button></div>
      <form>
        <p style="margin:0;">${escapeHtml(text)}</p>
        <div class="modal-actions" style="flex-wrap:wrap;">
          <div class="spacer"></div>
          <button type="button" class="btn btn-ghost" data-v="">Cancelar</button>
          ${buttons.map(b => `<button type="button" class="btn ${b.danger ? "btn-danger" : "btn-primary"}" data-v="${b.value}">${escapeHtml(b.label)}</button>`).join("")}
        </div>
      </form></div>`;
    document.body.appendChild(back);
    const done = v => { back.remove(); resolve(v || null); };
    back.addEventListener("click", e => {
      const b = e.target.closest("[data-v]");
      if (b) done(b.dataset.v);
      else if (e.target === back || e.target.closest("[data-x]")) done(null);
    });
  });
}

expenseForm.addEventListener("submit", async e => {
  e.preventDefault();
  const id = document.getElementById("expense-id").value;
  const paid = document.getElementById("expense-field-paid").checked;
  const isBRL = document.getElementById("expense-field-currency").value === "BRL";
  const typed = round2(parseFloat(document.getElementById("expense-field-amount").value) || 0);
  const rate = parseFloat(document.getElementById("expense-field-rate").value) || 0;
  if (isBRL && !(rate > 0)) { alert("Informe o câmbio (R$ por 1 €) para a despesa em real."); return; }
  const prevEx = id ? expenses.find(x => x.id === id) : null;
  const data = {
    description: document.getElementById("expense-field-description").value.trim(),
    category: document.getElementById("expense-field-category").value,
    currency: isBRL ? "BRL" : "EUR",
    amountOrig: typed,
    fxRate: isBRL ? rate : null,
    fxDate: isBRL ? (prevEx && prevEx.currency === "BRL" && prevEx.fxRate === rate && prevEx.fxDate ? prevEx.fxDate : localDayStr(Date.now())) : null,
    amount: isBRL ? round2(typed / rate) : typed,
    dueDate: document.getElementById("expense-field-due-date").value || new Date().toISOString().slice(0, 10),
    paid,
    recurring: document.getElementById("expense-field-recurring").checked,
    notes: document.getElementById("expense-field-notes").value.trim(),
  };
  if (id) {
    const existing = expenses.find(x => x.id === id);
    const wasRecurring = existing.recurring;
    const wasPaid = existing.paid;
    const series = wasRecurring ? expenseSeries(existing.description, existing.category, id) : [];
    const futureOpen = series.filter(x => !x.paid && x.dueDate > existing.dueDate);
    const seriesChanged = wasRecurring && (data.description !== existing.description || data.category !== existing.category
      || data.amount !== existing.amount || data.currency !== existing.currency || data.fxRate !== existing.fxRate || data.notes !== existing.notes);
    let scope = null;
    if (seriesChanged && futureOpen.length) {
      scope = await askRecurringScope({
        title: "Editar despesa recorrente",
        text: `"${existing.description}" se repete nos próximos meses. Aplicar as mudanças (descrição, categoria, valor ou notas) a quais parcelas?`,
        buttons: [
          { value: "one", label: "Só esta parcela" },
          { value: "future", label: `Esta e as próximas não pagas (${futureOpen.length})` },
        ],
      });
      if (!scope) return;
    }
    Object.assign(existing, data);
    if (paid && !wasPaid) existing.paidAt = Date.now();
    if (!paid) existing.paidAt = null;
    if (scope === "future") futureOpen.forEach(x => Object.assign(x, { description: data.description, category: data.category, amount: data.amount,
      currency: data.currency, amountOrig: data.amountOrig, fxRate: data.fxRate, fxDate: data.fxDate, notes: data.notes }));
    if (data.recurring && !wasRecurring) {
      addMissingRecurringCopies(existing, expenseSeries(existing.description, existing.category, id));
    }
  } else {
    const row = { id: uid(), ...data, paidAt: paid ? Date.now() : null, createdAt: Date.now() };
    expenses.push(row);
    if (data.recurring) addMissingRecurringCopies(row, expenseSeries(row.description, row.category, row.id));
  }
  renderExpenses();
  renderFinanceiroOverview();
  closeExpenseModal();
  await saveExpenses();
});

expenseBtnDelete.addEventListener("click", async () => {
  const id = document.getElementById("expense-id").value;
  if (!id) return;
  const ex = expenses.find(x => x.id === id);
  let ids = [id];
  if (ex && ex.recurring) {
    const futureOpen = expenseSeries(ex.description, ex.category, id).filter(x => !x.paid && x.dueDate > ex.dueDate);
    const scope = await askRecurringScope({
      title: "Excluir despesa recorrente",
      text: `"${ex.description}" se repete nos próximos meses. O que deseja excluir? As parcelas já pagas não são apagadas.`,
      buttons: [
        { value: "one", label: "Só esta parcela", danger: true },
        { value: "future", label: `Esta e as próximas não pagas (${futureOpen.length})`, danger: true },
      ],
    });
    if (!scope) return;
    if (scope === "future") ids = [id, ...futureOpen.map(x => x.id)];
  } else {
    if (!confirm(t("fin.confirmDeleteExpense"))) return;
  }
  expenses = expenses.filter(x => !ids.includes(x.id));
  renderExpenses();
  renderFinanceiroOverview();
  closeExpenseModal();
  await Promise.all(ids.map(deleteExpenseRemote));
});

/* ---- gerenciar categorias de despesa ---- */
const expenseCategoriesModalBackdrop = document.getElementById("expense-categories-modal-backdrop");
const expenseCategoriesListEl = document.getElementById("expense-categories-list");
const expenseCategoriesNewInput = document.getElementById("expense-categories-new-input");

function expenseCategoryUsageCount(name) {
  return expenses.filter(e => e.category === name).length;
}
function renderExpenseCategoriesList() {
  expenseCategoriesListEl.innerHTML = EXPENSE_CATEGORIES.map((c, i) => `
    <div class="source-row">
      <input type="text" value="${escapeHtml(c)}" data-index="${i}">
      <span class="source-usage">${expenseCategoryUsageCount(c)} ${t("fin.expenseCount")}</span>
      <button type="button" class="btn btn-icon" data-act="del" data-index="${i}" title="${t("fin.deleteCategory")}">&times;</button>
    </div>`).join("");
}
function openExpenseCategoriesModal() {
  renderExpenseCategoriesList();
  expenseCategoriesNewInput.value = "";
  expenseCategoriesModalBackdrop.classList.add("open");
}
function closeExpenseCategoriesModal() { expenseCategoriesModalBackdrop.classList.remove("open"); }

document.getElementById("btn-manage-expense-categories").addEventListener("click", openExpenseCategoriesModal);
document.getElementById("expense-categories-modal-close").addEventListener("click", closeExpenseCategoriesModal);
document.getElementById("expense-categories-btn-done").addEventListener("click", closeExpenseCategoriesModal);
expenseCategoriesModalBackdrop.addEventListener("click", e => { if (e.target === expenseCategoriesModalBackdrop) closeExpenseCategoriesModal(); });

expenseCategoriesListEl.addEventListener("change", async e => {
  const input = e.target.closest('input[type="text"]');
  if (!input) return;
  const index = parseInt(input.dataset.index, 10);
  const oldName = EXPENSE_CATEGORIES[index];
  const newName = input.value.trim();
  if (!newName) { input.value = oldName; return; }
  const duplicate = EXPENSE_CATEGORIES.some((c, i) => i !== index && c.toLowerCase() === newName.toLowerCase());
  if (duplicate) { alert(t("fin.duplicateCategoryName")); input.value = oldName; return; }
  if (newName === oldName) return;
  EXPENSE_CATEGORIES[index] = newName;
  expenses.forEach(e => { if (e.category === oldName) e.category = newName; });
  renderExpenseCategoriesList();
  renderExpenseFilterOptions();
  renderExpenses();
  await renameExpenseCategoryRemote(oldName, newName);
  await saveExpenses();
});

expenseCategoriesListEl.addEventListener("click", async e => {
  const btn = e.target.closest('button[data-act="del"]');
  if (!btn) return;
  const index = parseInt(btn.dataset.index, 10);
  const name = EXPENSE_CATEGORIES[index];
  if (EXPENSE_CATEGORIES.length === 1) { alert(t("fin.keepAtLeastOneCategory")); return; }
  const count = expenseCategoryUsageCount(name);
  const msg = count > 0
    ? `${t("fin.confirmDeleteCategory1")} "${name}"? ${count} ${t("fin.confirmDeleteCategory2")} "${name}" ${t("fin.confirmDeleteCategory3")}`
    : `${t("fin.confirmDeleteCategory1")} "${name}"?`;
  if (!confirm(msg)) return;
  EXPENSE_CATEGORIES.splice(index, 1);
  renderExpenseCategoriesList();
  renderExpenseFilterOptions();
  await deleteExpenseCategoryRemote(name);
});

async function addNewExpenseCategory() {
  const name = expenseCategoriesNewInput.value.trim();
  if (!name) return;
  const duplicate = EXPENSE_CATEGORIES.some(c => c.toLowerCase() === name.toLowerCase());
  if (duplicate) { alert(t("fin.duplicateCategoryName")); return; }
  EXPENSE_CATEGORIES.push(name);
  expenseCategoriesNewInput.value = "";
  renderExpenseCategoriesList();
  renderExpenseFilterOptions();
  expenseCategoriesNewInput.focus();
  await addExpenseCategoryRemote(name);
}
document.getElementById("expense-categories-add-btn").addEventListener("click", addNewExpenseCategory);
expenseCategoriesNewInput.addEventListener("keydown", e => {
  if (e.key === "Enter") { e.preventDefault(); addNewExpenseCategory(); }
});

/* ---- Comissões ---- */
function renderCommissions() {
  const comDate = c => { const d = deals.find(x => x.id === c.dealId); return (d && (d.closedAt || d.createdAt)) || c.createdAt; };
  finPerMount("commissions", commissions.map(comDate));
  const list = commissions.filter(c => finPerOk("commissions", comDate(c))).sort((a, b) => b.createdAt - a.createdAt);
  const tbody = document.getElementById("fin-commissions-tbody");
  tbody.innerHTML = "";
  const accList = accRowsForCommissions();
  document.getElementById("fin-commissions-empty").style.display = list.length === 0 && accList.length === 0 ? "block" : "none";
  const canSplit = !!session && (session.role === "ADM" || session.role === "Financeiro" || isSocioSession());
  tbody.closest("table").classList.toggle("fin-no-split", !canSplit);
  /* resumo: quanto vai para cada um (vendas desde 01/11/2026) */
  const tot = { caixa: 0, caio: 0, erik: 0, pend: 0 };
  list.forEach(c => {
    const sp = saleSplits.find(x => x.dealId === c.dealId);
    const dl = deals.find(d => d.id === c.dealId);
    if (!sp) return;
    const dv = divisaoDoLucro(sp, dl);
    if (dv.pendente) { tot.pend++; return; }
    if (dv.aplicavel) { tot.caixa += dv.caixa; tot.caio += dv.caio; tot.erik += dv.erik; }
  });
  const resumo = document.getElementById("fin-com-div-resumo");
  if (resumo) resumo.innerHTML = `
    <span class="div-chip div-caixa">Caixa reserva 30%: <b>${currency(cents2(tot.caixa))}</b></span>
    <span class="div-chip div-caio">Caio 30%: <b>${currency(cents2(tot.caio))}</b></span>
    <span class="div-chip div-erik">Erik 40%: <b>${currency(cents2(tot.erik))}</b></span>
    ${tot.pend ? `<span class="div-chip div-pend-chip">${tot.pend} pendente(s) sem Net</span>` : ""}`;
  list.forEach(c => {
    const consultant = users.find(u => u.id === c.consultorId);
    const rel = commissionRelease(c.dealId);
    const dealSocio = deals.find(d => d.id === c.dealId) || null;
    const spSocio = saleSplits.find(x => x.dealId === c.dealId) || null;
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td class="cell-primary">${escapeHtml(consultant ? consultant.name : "—")}</td>
      <td class="cell-muted">${leadLink(leadIdOfDeal(c.dealId), c.dealName)}</td>
      <td class="cell-muted">${currency(c.dealValue)}</td>
      <td class="cell-muted">${c.percentage}%</td>
      <td class="cell-primary">${currency(c.amount)}</td>
      ${divTd(spSocio, dealSocio, "caixa")}${divTd(spSocio, dealSocio, "caio")}${divTd(spSocio, dealSocio, "erik")}
      <td class="cell-muted">${c.status === "Pago" ? "—" : (rel.released ? `<span class="badge badge-good">${escapeHtml(t("fin.releasedYes"))}</span>` : `<span class="badge badge-warn" title="${escapeHtml(commissionWaitReason(rel))}">${escapeHtml(rel.clientOk ? t("fin.releasedWaitShort") : "Aguardando cliente")}</span>`)}</td>
      <td><span class="badge ${c.status === "Pago" ? "badge-good" : "badge-warn"}">${escapeHtml(statusLabel(c.status))}</span></td>
      <td class="cell-actions"><button type="button" class="btn btn-ghost btn-sm" data-act="toggle-status" data-id="${c.id}">${c.status === "Pago" ? t("fin.markPending") : t("fin.markPaid")}</button></td>
    `;
    tbody.appendChild(tr);
  });
  accList.forEach(a => tbody.insertAdjacentHTML("beforeend", accCommissionRowHtml(a, canSplit)));

  document.getElementById("fin-commission-setting-wrap").style.display = session && session.role === "ADM" ? "flex" : "none";
  document.getElementById("fin-commission-pct").value = commissionSettings.defaultPercentage;
  document.getElementById("fin-rule-platform-pct").value = commissionSettings.platformPct;
  document.getElementById("fin-rule-manager").value = commissionSettings.managerFixed;
  document.getElementById("fin-rule-cac").value = commissionSettings.cacFixed;
  renderSaleSplits();
}

/* matrícula realizada? = já há valor enviado à escola (Financeiro › Envios para escolas) para a matrícula do lead; libera a comissão do consultor */
function commissionWaitReason(rel) {
  const falta = [];
  if (!rel.clientOk) falta.push(`o aluno pagar ${currency(rel.min)} (pagou ${currency(rel.paid)})`);
  if (!rel.schoolOk) falta.push("registrar o valor da escola como enviado (Financeiro › Envios para escolas)");
  return "Libera quando: " + falta.join(" e ") + ".";
}
function commissionRelease(dealId) {
  const leadId = leadIdOfDeal(dealId);
  const ids = new Set(enrollments.filter(e => leadId && e.leadId === leadId).map(e => e.id));
  const sent = schoolTransfers.filter(st => ids.has(st.enrollmentId)).reduce((s, st) => s + (Number(st.amount) || 0), 0);
  /* libera só com as DUAS condições: aluno pagou o mínimo (hoje € 500) E o valor da escola foi registrado como enviado */
  const paid = receivables.filter(r => r.dealId === dealId && r.paid).reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const min = Number(commissionSettings.releaseMinPaid) || 0;
  const clientOk = paid + 0.005 >= min, schoolOk = sent > 0;
  return { released: clientOk && schoolOk, sent, paid, min, clientOk, schoolOk };
}

/* cliente quitou o valor total do curso? (soma das parcelas pagas >= valor do negócio). A comissão do consultor sobre a acomodação fica retida até isso. */
function clientePagouTudo(enrollmentId) {
  const dl = deals.find(d => d.leadId && d.leadId === leadIdOfEnrollment(enrollmentId));
  if (!dl) return { quitado: false, falta: 0, total: 0 };
  const total = Number(dl.value) || 0;
  const recebido = receivables.filter(r => r.dealId === dl.id && r.paid).reduce((a, r) => a + (Number(r.amount) || 0), 0);
  return { quitado: total > 0 && recebido + 0.005 >= total, falta: Math.max(0, round2(total - recebido)), total };
}

/* comissões de acomodação aparecem na mesma tela das comissões de venda; os dados vêm do módulo Acomodação e são carregados uma vez */
let accCommissionsRequested = false;
function accRowsForCommissions() {
  if (typeof accSales === "undefined" || typeof accLoad !== "function") return [];
  if (!accLoaded && !accCommissionsRequested) { accCommissionsRequested = true; accLoad().then(() => renderCommissions()); }
  return accLoaded ? accSales.filter(a => a.sold > 0 && finPerOk("commissions", a.createdAt)) : [];
}
function accCommissionRowHtml(a, canSplit) {
  const e = enrollments.find(x => x.id === a.enrollmentId) || {};
  const consultant = users.find(u => u.id === e.consultorId);
  const c = accCalc(a);
  const needCost = a.status !== "Pago" && a.cost === 0;
  let lib = "—";
  if (a.status !== "Pago") {
    if (needCost) lib = '<span class="badge badge-warn" title="Informe o custo da acomodação na aba Acomodação">Informe o custo</span>';
    else if (!c.quitado) lib = `<span class="badge badge-warn" title="Retida até o cliente quitar o valor total do curso. Falta receber ${escapeHtml(currency(c.faltaCliente))}.">Retida: cliente não quitou</span>`;
    else if (!c.sentOk) lib = `<span class="badge badge-warn" title="Libera quando o total enviado à acomodação cobrir o custo">Falta enviar ${escapeHtml(currency(c.toSend))}</span>`;
    else lib = `<span class="badge badge-good">${escapeHtml(t("fin.releasedYes"))}</span>`;
  }
  const st = a.status === "Pago" ? "Pago" : "Pendente";
  return `<tr class="com-acom-row">
      <td class="cell-primary">${escapeHtml(consultant ? consultant.name : "—")}</td>
      <td class="cell-muted">${leadLink(e.leadId, e.name || "—")} <span class="muted-note">· Acomodação${a.description ? ": " + escapeHtml(a.description) : ""}</span></td>
      <td class="cell-muted">${currency(a.sold)}</td>
      <td class="cell-muted">${a.pct}%</td>
      <td class="cell-primary">${currency(c.commission)}</td>
      <td class="fin-split-col">—</td><td class="fin-split-col">—</td><td class="fin-split-col">—</td>
      <td class="cell-muted">${lib}</td>
      <td><span class="badge ${st === "Pago" ? "badge-good" : "badge-warn"}">${escapeHtml(statusLabel(st))}</span></td>
      <td class="cell-actions cell-muted" title="O pagamento desta comissão é marcado na aba Acomodação">Aba Acomodação</td>
    </tr>`;
}

/* partilha por venda: Ganho = Gross − Net; todo cliente tem CAC de € 100: vai para tráfego, influenciador ou, se não houver custo, para o Budget MKT.
   O Net é digitado por venda; sem Net a venda fica pendente. A tela só abre para quem tem acesso ao módulo Financeiro. */
function saleSplitsSorted() {
  return saleSplits.slice().sort((a, b) => (commissions.find(c => c.dealId === b.dealId) || {}).createdAt - (commissions.find(c => c.dealId === a.dealId) || {}).createdAt);
}
/* Net fora do normal: abaixo de 20% do custo do curso ou acima dele costuma ser erro de digitação (base = custo do curso, ou o valor vendido quando o custo está em branco) */
function splitNetLooksWrong(net, base) {
  return net != null && base > 0 && (net < base * 0.2 || net > base);
}
const splitMoney = v => Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const splitBase = sp => (sp.custoCurso != null ? sp.custoCurso : sp.courseGross);
/* alterações digitadas e ainda não salvas: chave "vendaId|campo" → texto digitado. Só vão para o banco no botão Salvar alterações. */
const splitPending = new Map();
const splitKey = (dealId, field) => `${dealId}|${field}`;
const splitPassValue = sp => (sp.passagemManual != null ? sp.passagemManual : (sp.passagemAmount > 0 ? sp.passagemAmount : null));
/* células calculadas que aceitam valor digitado (nome = coluna do banco; o valor digitado fica em manual_overrides) */
const SPLIT_LABELS = { course_gross: "Valor vendido", cac_amount: "CAC fixo", influencer_amount: "Influenciador", cons_curso: "Comissão consultor", manager_amount: "Comissão gerente",
  reserva_amount: "Budget MKT", acom_pago: "Acomodação: custo", acom_cobrado: "Acomodação: venda", acom_lucro: "Acomodação: lucro", acom_consultor: "Acomodação: comissão consultor",
  acom_ganho: "Acomodação: ganhos Peregrinos", kit_amount: "Kit", cons_passagem: "Passagem: comissão consultor", peregrinos_net: "Lucro Peregrino" };
const SPLIT_OVERRIDE = new Set(Object.keys(SPLIT_LABELS));
/* sem Net, estes três ainda não têm cálculo: aparecem como "pendente" */
const SPLIT_NEEDS_NET = new Set(["cons_curso", "manager_amount", "peregrinos_net"]);
const splitIsManual = (sp, field) => !!sp.overrides && sp.overrides[field] != null;
function splitEffective(sp, field) {
  if (splitIsManual(sp, field)) return Number(sp.overrides[field]);
  switch (field) {
    case "course_gross": return sp.courseGross;
    case "cac_amount": return sp.cacAmount;
    case "influencer_amount": return sp.influencerAmount;
    case "cons_curso": return sp.consCurso;
    case "manager_amount": return sp.managerAmount;
    case "reserva_amount": return sp.reservaAmount;
    case "acom_pago": return sp.acomPago;
    case "acom_cobrado": return sp.acomCobrado;
    case "acom_lucro": return sp.acomLucro;
    case "acom_consultor": return sp.acomConsultor;
    case "acom_ganho": return sp.acomLucro - sp.acomConsultor;
    case "kit_amount": return sp.kitAmount;
    case "cons_passagem": return sp.consPassagem;
    case "peregrinos_net": return sp.peregrinosNet;
  }
  return 0;
}
/* valor digitado: aceita "-" na frente só nas células calculadas (ex.: lucro negativo) */
function splitParse(field, raw) {
  const text = String(raw).trim();
  if (!SPLIT_OVERRIDE.has(field)) return parseEuroInput(text);
  const neg = /^[-−]/.test(text);
  const n = parseEuroInput(neg ? text.slice(1) : text);
  return neg ? -n : n;
}
function splitOriginal(field, sp) { return field === "custo" ? sp.custoCurso : field === "net" ? sp.netCourse : splitPassValue(sp); }
/* o que foi digitado vale o mesmo que já está salvo? (custo em branco vale o valor vendido) */
function splitSameAsSaved(field, sp, raw) {
  const empty = raw.trim() === "";
  const typed = empty ? null : splitParse(field, raw);
  if (!empty && !isFinite(typed)) return false;
  if (SPLIT_OVERRIDE.has(field)) {
    /* apagar só muda algo se havia valor digitado; digitar sobre o cálculo automático sempre fixa o valor */
    if (typed === null) return !splitIsManual(sp, field);
    return splitIsManual(sp, field) && Math.abs(typed - Number(sp.overrides[field])) < 0.005;
  }
  const orig = splitOriginal(field, sp);
  if (typed === null) return orig == null;
  if (orig == null) return field === "custo" && typed === sp.courseGross;
  return Math.abs(typed - orig) < 0.005;
}
/* escola da venda (+ turno AM/PM): vem da matrícula do lead (a mais antiga) */
function splitEnrollment(deal) {
  if (!deal || !deal.leadId) return null;
  return enrollments.filter(x => x.leadId === deal.leadId && x.school).sort((a, b) => a.createdAt - b.createdAt)[0] || null;
}
function splitEscola(deal) {
  const e = splitEnrollment(deal);
  if (!e) return "";
  const turno = classifyTurnoShift(e.turno);
  return turno ? `${e.school} · ${turno.toUpperCase()}` : e.school;
}
/* filtros da Partilha por venda: escola e consultor (inclui os sócios Erik e Caio) */
const splitFilter = { escola: "", consultor: "" };
const splitDealEscola = sp => { const e = splitEnrollment(deals.find(d => d.id === sp.dealId)); return e ? e.school : ""; };
const splitDealConsultor = sp => { const d = deals.find(x => x.id === sp.dealId); return (d && dealConsultorId(d)) || ""; };
function renderSplitFilters(all) {
  const box = document.getElementById("fin-splits-filters");
  if (!box) return;
  const escolas = Array.from(new Set(all.map(splitDealEscola).filter(Boolean))).sort((a, b) => a.localeCompare(b));
  const ids = Array.from(new Set(all.map(splitDealConsultor)));
  const cons = ids.filter(Boolean).map(id => ({ id, name: (users.find(u => u.id === id) || {}).name || "—" })).sort((a, b) => a.name.localeCompare(b.name));
  const semCons = ids.includes("");
  if (splitFilter.escola && !escolas.includes(splitFilter.escola)) splitFilter.escola = "";
  box.innerHTML = `
    <label class="filter-inline">Escola <select id="fin-splits-f-escola"><option value="">Todas</option>${escolas.map(e => `<option value="${escapeHtml(e)}"${splitFilter.escola === e ? " selected" : ""}>${escapeHtml(e)}</option>`).join("")}</select></label>
    <label class="filter-inline">Consultor <select id="fin-splits-f-consultor"><option value="">Todos</option>${cons.map(c => `<option value="${escapeHtml(c.id)}"${splitFilter.consultor === c.id ? " selected" : ""}>${escapeHtml(c.name)}</option>`).join("")}${semCons ? `<option value="__none"${splitFilter.consultor === "__none" ? " selected" : ""}>Sem consultor</option>` : ""}</select></label>
    ${splitFilter.escola || splitFilter.consultor ? '<button type="button" class="btn btn-ghost btn-sm" id="fin-splits-f-clear">Limpar filtros</button>' : ""}`;
}
document.addEventListener("change", e => {
  if (!e.target) return;
  if (e.target.id === "fin-splits-f-escola") { splitFilter.escola = e.target.value; renderSaleSplits(); }
  if (e.target.id === "fin-splits-f-consultor") { splitFilter.consultor = e.target.value; renderSaleSplits(); }
});
document.addEventListener("click", e => {
  if (e.target && e.target.id === "fin-splits-f-clear") { splitFilter.escola = ""; splitFilter.consultor = ""; renderSaleSplits(); }
});
function splitUpdateBar() {
  const n = splitPending.size;
  const save = document.getElementById("fin-splits-save"), discard = document.getElementById("fin-splits-discard");
  if (!save || !discard) return;
  save.hidden = discard.hidden = n === 0;
  save.textContent = `Salvar alterações (${n})`;
}
/* Partilha por venda, no padrão da planilha: cálculo da escola, acomodação, kit e passagem.
   Digitam-se o Custo do curso (invoice da escola), o Net e a Passagem; o resto é calculado no banco. Sem Net a venda fica pendente. */
function renderSaleSplits() {
  const tbody = document.getElementById("fin-splits-tbody");
  if (!tbody) return;
  const base = saleSplitsSorted().filter(sp => { const d = deals.find(x => x.id === sp.dealId); return finPerOk("commissions", d ? (d.closedAt || d.createdAt) : null); });
  renderSplitFilters(base);
  const list = base.filter(sp =>
    (!splitFilter.escola || splitDealEscola(sp) === splitFilter.escola) &&
    (!splitFilter.consultor || (splitFilter.consultor === "__none" ? !splitDealConsultor(sp) : splitDealConsultor(sp) === splitFilter.consultor)));
  document.getElementById("fin-splits-empty").style.display = list.length === 0 ? "block" : "none";
  const reserva = list.reduce((acc, sp) => acc + (sp.reservaAmount || 0), 0);
  const reservaEl = document.getElementById("fin-reserva-total");
  if (reservaEl) reservaEl.textContent = currency(reserva);
  tbody.innerHTML = list.map(sp => {
    const deal = deals.find(d => d.id === sp.dealId);
    const mgr = users.find(u => u.id === sp.managerId);
    const cons = deal ? users.find(u => u.id === dealConsultorId(deal)) : null;
    const pendente = sp.netCourse == null;
    const wrong = splitNetLooksWrong(sp.netCourse, splitBase(sp));
    const passValue = splitPassValue(sp);
    /* valor mostrado: o digitado e ainda não salvo, ou o que está salvo */
    const val = (field, saved) => splitPending.has(splitKey(sp.dealId, field)) ? splitPending.get(splitKey(sp.dealId, field)) : saved;
    const dirty = field => splitPending.has(splitKey(sp.dealId, field)) ? "split-in-dirty" : "";
    /* célula calculada que também aceita valor digitado: tracejada = cálculo automático, azul = valor digitado, laranja = alteração ainda não salva */
    const calc = (field, sep, sub) => {
      const manual = splitIsManual(sp, field);
      const hide = pendente && !manual && SPLIT_NEEDS_NET.has(field);
      const shown = val(field, hide ? "" : splitMoney(splitEffective(sp, field)));
      const cls = dirty(field) || (manual ? "split-in-manual" : "split-in-auto");
      const title = manual ? "Valor digitado por você (vale no lugar do cálculo). Apague para voltar ao cálculo automático." : "Calculado automaticamente. Digite um valor para substituir o cálculo.";
      return `<td class="${sep ? "split-sep" : ""}"><input type="text" inputmode="decimal" autocomplete="off" class="split-in ${cls}" data-deal="${sp.dealId}" data-field="${field}" value="${escapeHtml(shown)}" ${hide ? 'placeholder="pendente"' : ""} aria-label="${escapeHtml(SPLIT_LABELS[field])}" title="${title}">${sub || ""}</td>`;
    };
    return `<tr>
      <td class="cell-primary">${leadLink(deal && deal.leadId, deal ? deal.name : "—")}${splitEscola(deal) ? `<span class="split-sub split-escola">${escapeHtml(splitEscola(deal))}</span>` : ""}<span class="split-sub">Venda total ${currency(sp.courseTotal)}</span></td>
      <td class="split-sep"><input type="text" inputmode="decimal" autocomplete="off" class="split-in ${sp.custoCurso == null && !splitPending.has(splitKey(sp.dealId, "custo")) ? "split-in-auto" : ""} ${dirty("custo")}" data-deal="${sp.dealId}" data-field="custo" value="${escapeHtml(val("custo", splitMoney(sp.custoCurso == null ? sp.courseGross : sp.custoCurso)))}" aria-label="Custo do curso (Gross)" title="${sp.custoCurso == null ? "Gross da invoice da escola. Em branco, vale o valor vendido. Se o Gross for menor (promoção que não foi repassada ao cliente), digite-o: a diferença aparece como sobra do curso." : "Gross da invoice da escola. Apague para voltar a valer o valor vendido."}"></td>
      ${calc("course_gross", false)}
      <td><input type="text" inputmode="decimal" autocomplete="off" class="split-in ${wrong ? "split-net-warn" : ""} ${dirty("net")}" data-deal="${sp.dealId}" data-field="net" value="${escapeHtml(val("net", pendente ? "" : splitMoney(sp.netCourse)))}" placeholder="digite" aria-label="Net da escola" ${wrong ? `title="Confira: o custo do curso é ${currency(splitBase(sp))}"` : ""}></td>
      <td class="split-comissao-escola" title="Valor vendido menos o Net da escola">${pendente ? "—" : currency(cents2(sp.courseGross - sp.netCourse))}</td>
      ${calc("cac_amount", false)}${calc("influencer_amount", false, sp.influencerPendente ? '<span class="split-sub split-pendente">influenciador ainda não recebeu</span>' : "")}${calc("cons_curso", false, cons ? `<span class="split-sub">${escapeHtml(cons.name)}</span>` : "")}
      ${calc("manager_amount", false, mgr ? `<span class="split-sub">${escapeHtml(mgr.name)}</span>` : "")}
      ${calc("reserva_amount", false, sp.sobraAmount ? `<span class="split-sub">sobra do curso ${currency(sp.sobraAmount)} (entra na divisão do lucro)</span>` : "")}
      ${calc("acom_pago", true)}${calc("acom_cobrado", false)}${calc("acom_lucro", false)}${calc("acom_consultor", false)}${calc("acom_ganho", false)}
      ${calc("kit_amount", true)}
      <td class="split-sep"><input type="text" inputmode="decimal" autocomplete="off" class="split-in ${dirty("passagem")}" data-deal="${sp.dealId}" data-field="passagem" value="${escapeHtml(val("passagem", passValue == null ? "" : splitMoney(passValue)))}" placeholder="0,00" aria-label="Passagem"></td>
      ${calc("cons_passagem", false)}
      ${calc("peregrinos_net", true)}
    </tr>`;
  }).join("");
  splitUpdateBar();
}

/* valor em euro digitado com ponto ou vírgula, em qualquer ordem: 1 ou 2 dígitos no fim são centavos e grupos de 3 são milhares.
   "2.352", "2,352", "2.352,00", "1,851.75", "1851,75" e "1851.75" valem; o que for ambíguo, como "1.85175", é recusado */
function parseEuroInput(text) {
  const v = String(text).replace(/[€\s]/g, "");
  const dec = v.match(/([.,])(\d{1,2})$/);
  const whole = dec ? v.slice(0, dec.index) : v;
  const groups = whole.match(/^\d{1,3}([.,])\d{3}(?:\1\d{3})*$/);
  if (!/^\d+$/.test(whole) && (!groups || (dec && groups[1] === dec[1]))) return NaN;
  return Number(`${whole.replace(/[.,]/g, "")}${dec ? `.${dec[2]}` : ""}`);
}
/* digitar Custo do curso, Net ou Passagem só marca a alteração como pendente; o botão Salvar alterações grava tudo (função set_sale_input) */
document.getElementById("fin-splits-tbody").addEventListener("change", e => {
  const input = e.target.closest(".split-in");
  if (!input) return;
  const sp = saleSplits.find(x => x.dealId === input.dataset.deal);
  if (!sp) return;
  const key = splitKey(sp.dealId, input.dataset.field);
  if (splitSameAsSaved(input.dataset.field, sp, input.value)) splitPending.delete(key); else splitPending.set(key, input.value);
  input.classList.toggle("split-in-dirty", splitPending.has(key));
  if (input.dataset.field === "custo") input.classList.toggle("split-in-auto", sp.custoCurso == null && !splitPending.has(key));
  splitUpdateBar();
});
document.getElementById("fin-splits-discard").addEventListener("click", () => {
  splitPending.clear();
  renderSaleSplits();
});
document.getElementById("fin-splits-save").addEventListener("click", async () => {
  const btn = document.getElementById("fin-splits-save"), discard = document.getElementById("fin-splits-discard");
  /* 1) ler e validar tudo antes de gravar qualquer coisa */
  const byDeal = new Map(), errors = [];
  splitPending.forEach((raw, key) => {
    const [dealId, field] = key.split("|");
    const sp = saleSplits.find(x => x.dealId === dealId);
    if (!sp) { splitPending.delete(key); return; }
    const deal = deals.find(d => d.id === dealId), name = deal ? deal.name : "venda";
    const empty = raw.trim() === "";
    const value = empty ? null : splitParse(field, raw);
    if (empty && field === "net") errors.push(`${name}: digite o Net.`);
    else if (value !== null && !isFinite(value)) errors.push(`${name}: valor não reconhecido em "${raw}". Digite assim: 2.352,00`);
    else { if (!byDeal.has(dealId)) byDeal.set(dealId, { sp, name, fields: {} }); byDeal.get(dealId).fields[field] = value; }
  });
  if (errors.length) { alert(errors.join("\n")); return; }
  /* 2) conferir valores fora do normal; quem não for confirmado sai desta gravação */
  byDeal.forEach((item, dealId) => {
    const { sp, name, fields } = item;
    const custo = "custo" in fields ? (fields.custo == null ? sp.courseGross : fields.custo) : splitBase(sp);
    const net = "net" in fields ? fields.net : sp.netCourse;
    const asks = [];
    if ("net" in fields && splitNetLooksWrong(net, custo)) asks.push(`${name}: o Net ficou em ${currency(net)} para um custo de curso de ${currency(custo)}. Está certo?`);
    if ("custo" in fields && fields.custo != null && fields.custo > sp.courseGross + 0.005) asks.push(`${name}: o custo do curso (${currency(fields.custo)}) é maior que o valor vendido (${currency(sp.courseGross)}); a diferença fica negativa na sobra do curso. Está certo?`);
    if ("custo" in fields && !("net" in fields) && net != null && splitNetLooksWrong(net, custo)) asks.push(`${name}: com custo do curso de ${currency(custo)}, o Net de ${currency(net)} fica fora do normal. Está certo?`);
    if (asks.some(q => !confirm(q))) {
      Object.keys(fields).forEach(f => splitPending.delete(splitKey(dealId, f)));
      byDeal.delete(dealId);
    }
  });
  if (!byDeal.size) { renderSaleSplits(); return; }
  /* 3) gravar; o que falhar continua pendente para tentar de novo */
  btn.disabled = discard.disabled = true;
  const failed = [];
  for (const [dealId, { name, fields }] of byDeal) {
    for (const field of ["custo", "passagem", "net", ...Object.keys(fields).filter(f => SPLIT_OVERRIDE.has(f))]) {
      if (!(field in fields)) continue;
      const { error } = SPLIT_OVERRIDE.has(field)
        ? await supabase.rpc("set_sale_override", { p_deal_id: dealId, p_field: field, p_value: fields[field] })
        : await supabase.rpc("set_sale_input", { p_deal_id: dealId, p_field: field, p_value: fields[field] });
      if (error) failed.push(`${name}: ${error.message}`); else splitPending.delete(splitKey(dealId, field));
    }
  }
  await loadSaleSplitsView();
  btn.disabled = discard.disabled = false;
  splitUpdateBar();
  if (failed.length) alert("Não foi possível salvar tudo:\n" + failed.join("\n"));
  else if (typeof agendaToast === "function") agendaToast("Alterações salvas.");
});
async function loadSaleSplitsView() {
  [commissions, saleSplits] = await Promise.all([loadCommissions(), loadSaleSplits()]);
  renderCommissions();
}

/* planilha da partilha: .xlsx com números de verdade, abre no Google Planilhas sem depender do idioma da conta.
   A biblioteca só é carregada quando alguém clica em baixar. */
const SHEETJS_URL = "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js";
function loadSheetJs() {
  if (window.XLSX) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const el = document.createElement("script");
    el.src = SHEETJS_URL;
    el.onload = () => resolve();
    el.onerror = () => { el.remove(); reject(new Error("sheetjs")); };
    document.head.appendChild(el);
  });
}
/* divisão do lucro (Lucro Peregrino total + sobra do curso, base mínima 0) das vendas fechadas a partir de 01/11/2026:
   30% caixa da Peregrinos · 30% Caio (sócio) · 40% Erik (sócio). Vendas do Caio entram.
   Venda sem Net ainda não tem lucro: aparece como pendente. */
const DIVISAO_LUCRO = { caixa: 0.30, caio: 0.30, erik: 0.40 };
const DIVISAO_DESDE = new Date(2026, 10, 1, 0, 0, 0, 0).getTime();
const cents2 = v => Math.round(v * 100) / 100;
function divisaoDoLucro(sp, deal) {
  const base = Math.max((Number(sp.peregrinosNet) || 0) + (Number(sp.sobraAmount) || 0), 0);
  const aplicavel = !!deal && !!deal.closedAt && deal.closedAt >= DIVISAO_DESDE;
  if (!aplicavel) return { aplicavel: false, pendente: false, base, caixa: 0, caio: 0, erik: 0 };
  if (sp.netCourse == null) return { aplicavel: true, pendente: true, base, caixa: 0, caio: 0, erik: 0 };
  return { aplicavel: true, pendente: false, base,
    caixa: cents2(base * DIVISAO_LUCRO.caixa), caio: cents2(base * DIVISAO_LUCRO.caio), erik: cents2(base * DIVISAO_LUCRO.erik) };
}
/* célula da divisão nas tabelas (key: caixa | caio | erik) */
function divTd(sp, deal, key) {
  if (!sp) return `<td class="fin-split-col">—</td>`;
  const dv = divisaoDoLucro(sp, deal);
  if (dv.pendente) return `<td class="fin-split-col"><span class="div-pend">pendente</span></td>`;
  if (!dv.aplicavel) return `<td class="fin-split-col">—</td>`;
  return `<td class="fin-split-col div-${key}">${currency(dv[key])}</td>`;
}
function buildSaleSplitsWorkbook() {
  const groups = [["", 1], ["CÁLCULO VENDA ESCOLA", 9], ["CÁLCULOS ACOMODAÇÃO", 5], ["KIT", 1], ["PASSAGEM PEREGRINOS", 2], ["", 2], ["DIVISÃO DO LUCRO", 4], ["", 1]];
  const header = ["Negócio", "Custo do curso (Gross)", "Valor vendido", "Net escola", "Comissão escola (valor vendido − Net)", "CAC / Influenciador", "Comissão consultor (escola)", "Comissão gerente", "Budget MKT", "Sobra do curso",
    "Acom. custo", "Acom. venda", "Acom. lucro", "Acom. comissão consultor", "Acom. ganhos Peregrinos", "Kit (custo fixo, sem lucro)", "Passagem", "Passagem: comissão consultor",
    "Venda total", "Lucro Peregrino (total)", "Base da divisão (lucro + sobra)", "Caixa reserva (30%)", "Caio (30%)", "Erik (40%)", "Situação"];
  const rows = saleSplitsSorted().map(sp => {
    const deal = deals.find(d => d.id === sp.dealId);
    const pendente = sp.netCourse == null;
    const calc = v => (pendente ? null : v);
    const dv = divisaoDoLucro(sp, deal);
    const dvCalc = k => (dv.aplicavel && !dv.pendente ? dv[k] : null);
    /* CAC fixo (R$ 100) ou influenciador: a regra põe o valor em um ou outro, então a coluna soma os dois */
    return [deal ? deal.name : "", sp.custoCurso == null ? sp.courseGross : sp.custoCurso, sp.courseGross, sp.netCourse, calc(cents2(sp.courseGross - sp.netCourse)), (Number(sp.cacAmount) || 0) + (Number(sp.influencerAmount) || 0), calc(sp.consCurso), calc(sp.managerAmount), sp.reservaAmount, sp.sobraAmount,
      sp.acomPago, sp.acomCobrado, sp.acomLucro, sp.acomConsultor, sp.acomLucro - sp.acomConsultor, sp.kitAmount, sp.passagemAmount, sp.consPassagem,
      sp.courseTotal, calc(sp.peregrinosNet), (dv.aplicavel && !dv.pendente ? dv.base : null), dvCalc("caixa"), dvCalc("caio"), dvCalc("erik"),
      pendente ? "Pendente: falta o Net" : (sp.influencerPendente ? "Calculado · ATENÇÃO: influenciador ainda não recebeu" : "Calculado")];
  });
  const textCols = new Set([0, header.length - 1]);
  const totals = header.map((h, col) => textCols.has(col) ? (col === 0 ? "Total" : "") : Math.round(rows.reduce((acc, r) => acc + (Number(r[col]) || 0), 0) * 100) / 100);
  const groupRow = [];
  groups.forEach(([name, span]) => { groupRow.push(name); for (let i = 1; i < span; i++) groupRow.push(""); });
  const ws = XLSX.utils.aoa_to_sheet([groupRow, header, ...rows, totals]);
  const merges = []; let col = 0;
  groups.forEach(([name, span]) => { if (span > 1) merges.push({ s: { r: 0, c: col }, e: { r: 0, c: col + span - 1 } }); col += span; });
  ws["!merges"] = merges;
  const range = XLSX.utils.decode_range(ws["!ref"]);
  for (let r = 2; r <= range.e.r; r++) {
    for (let c = 1; c <= range.e.c; c++) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })];
      if (cell && cell.t === "n") cell.z = '"€" #,##0.00';
    }
  }
  ws["!cols"] = header.map((h, i) => ({ wch: i === 0 ? 36 : h === "Situação" ? 22 : Math.max(h.length + 2, 13) }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Partilha por venda");
  const regra = XLSX.utils.aoa_to_sheet([
    ["Divisão do lucro"],
    ["Base: Lucro Peregrino (total) + sobra do curso de cada venda. Prejuízo não gera divisão (base mínima 0)."],
    ["30% caixa reserva da Peregrinos"],
    ["30% Caio (sócio)"],
    ["40% Erik (sócio)"],
    ["Vendas: fechadas (Ganho) a partir de 01/11/2026. Vendas anteriores não entram."],
    ["Venda sem o Net ainda aparece como pendente."],
  ]);
  regra["!cols"] = [{ wch: 90 }];
  XLSX.utils.book_append_sheet(wb, regra, "Divisão do lucro");
  return wb;
}
document.getElementById("fin-splits-download").addEventListener("click", async e => {
  const btn = e.currentTarget;
  btn.disabled = true;
  try {
    await Promise.all([loadSheetJs(), loadSaleSplitsView()]);
    XLSX.writeFile(buildSaleSplitsWorkbook(), `partilha-por-venda-${new Date().toLocaleDateString("sv-SE")}.xlsx`);
  } catch (err) {
    console.error("Erro ao gerar a planilha:", err);
    alert("Não foi possível gerar a planilha. Confira a conexão e tente de novo.");
  }
  btn.disabled = false;
});

document.getElementById("fin-commissions-tbody").addEventListener("click", async e => {
  const btn = e.target.closest('button[data-act="toggle-status"]');
  if (!btn) return;
  const c = commissions.find(x => x.id === btn.dataset.id);
  if (!c) return;
  if (c.status !== "Pago") {
    const rel = commissionRelease(c.dealId);
    if (!rel.released) { alert("Comissão ainda não liberada. " + commissionWaitReason(rel)); return; }
  }
  c.status = c.status === "Pago" ? "Pendente" : "Pago";
  c.paidAt = c.status === "Pago" ? Date.now() : null;
  renderCommissions();
  await saveCommission(c);
});

document.getElementById("fin-commission-pct-save").addEventListener("click", async () => {
  const num = (id, d) => { const v = parseFloat(document.getElementById(id).value); return Number.isFinite(v) && v >= 0 ? v : d; };
  const cfg = {
    defaultPercentage: Math.min(100, num("fin-commission-pct", commissionSettings.defaultPercentage)),
    platformFee: commissionSettings.platformFee,
    platformPct: Math.min(100, num("fin-rule-platform-pct", commissionSettings.platformPct)),
    managerFixed: num("fin-rule-manager", commissionSettings.managerFixed),
    cacFixed: num("fin-rule-cac", commissionSettings.cacFixed),
    releaseMinPaid: commissionSettings.releaseMinPaid,
  };
  const ok = await updateCommissionSettingsRemote(cfg);
  if (!ok) { alert(t("fin.commissionSaveError")); return; }
  commissionSettings = cfg;
  alert(t("fin.commissionUpdated"));
});

/* ---- comissões de influencer (mesmo padrão das comissões de consultor) ---- */
const infMoneyInput = v => Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const infDayValue = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const infRemaining = c => Math.max(round2(c.amount - c.paidAmount), 0);
function renderInfluencerCommissions() {
  const list = influencerCommissions.slice().sort((a, b) => b.createdAt - a.createdAt);
  const tbody = document.getElementById("fin-influencer-commissions-tbody");
  tbody.innerHTML = "";
  document.getElementById("fin-influencer-commissions-empty").style.display = list.length === 0 ? "block" : "none";
  list.forEach(c => {
    const partial = c.status !== "Pago" && c.paidAmount > 0;
    const remaining = infRemaining(c);
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td class="cell-primary">${escapeHtml(c.source)}</td>
      <td class="cell-muted">${leadLink(leadIdOfDeal(c.dealId), c.dealName)}</td>
      <td class="cell-muted">${currency(c.dealValue)}</td>
      <td class="cell-muted">${c.percentage}%</td>
      <td class="cell-primary">${c.status === "Pago"
        ? currency(c.amount)
        : `<input type="text" inputmode="decimal" autocomplete="off" class="inf-amount" data-id="${c.id}" value="${infMoneyInput(c.amount)}" title="Valor da comissão a ser pago — edite se for diferente" aria-label="Valor a pagar">`}</td>
      <td class="cell-primary"><input type="text" inputmode="decimal" autocomplete="off" class="inf-amount inf-paid" data-id="${c.id}" value="${infMoneyInput(c.paidAmount)}" title="Quanto já foi pago ao influencer" aria-label="Valor pago"></td>
      <td class="cell-primary ${remaining > 0 ? "inf-remaining" : "cell-muted"}">${currency(remaining)}</td>
      <td class="cell-muted">${c.paidAt ? `<input type="date" class="inf-date" data-id="${c.id}" value="${infDayValue(c.paidAt)}" max="${infDayValue(Date.now())}" title="Data do pagamento — edite se precisar" aria-label="Data do pagamento">` : "—"}</td>
      <td><span class="badge ${c.status === "Pago" ? "badge-good" : "badge-warn"}">${partial ? escapeHtml(t("fin.influencerPartial")) : escapeHtml(statusLabel(c.status))}</span></td>
      <td class="cell-actions"><button type="button" class="btn btn-ghost btn-sm" data-act="toggle-status" data-id="${c.id}">${c.status === "Pago" ? t("fin.markPending") : t("fin.markPaid")}</button></td>
    `;
    tbody.appendChild(tr);
  });
}
/* grava a comissão; se falhar, volta ao que estava antes */
async function infSave(c, changes) {
  const before = { amount: c.amount, paidAmount: c.paidAmount, status: c.status, paidAt: c.paidAt };
  Object.assign(c, changes);
  const ok = await saveInfluencerCommission(c);
  if (ok === false) { Object.assign(c, before); alert("Não foi possível salvar a comissão. Tente de novo."); }
  renderInfluencerCommissions();
  return ok !== false;
}

/* valor a pagar e valor pago editáveis (o financeiro ajusta e registra pagamento parcial); pago por inteiro vira "Pago" */
document.getElementById("fin-influencer-commissions-tbody").addEventListener("change", async e => {
  const dateInp = e.target.closest("input.inf-date");
  if (dateInp) {
    const cd = influencerCommissions.find(x => x.id === dateInp.dataset.id);
    if (!cd) return;
    if (!dateInp.value || dateInp.value > infDayValue(Date.now())) { renderInfluencerCommissions(); return; }
    if (await infSave(cd, { paidAt: new Date(`${dateInp.value}T12:00:00`).getTime() }) && typeof agendaToast === "function") agendaToast("Data do pagamento salva");
    return;
  }
  const inp = e.target.closest("input.inf-amount");
  if (!inp) return;
  const c = influencerCommissions.find(x => x.id === inp.dataset.id);
  if (!c) return;
  const isPaidField = inp.classList.contains("inf-paid");
  const v = round2(parseEuroInput(inp.value));
  if (!isFinite(parseEuroInput(inp.value))) { alert("Valor não reconhecido. Digite assim: 150,00"); renderInfluencerCommissions(); return; }
  const amount = isPaidField ? c.amount : v, paid = isPaidField ? v : c.paidAmount;
  if (paid > amount + 0.005) { alert(`O valor pago (${currency(paid)}) não pode passar do valor a pagar (${currency(amount)}).`); renderInfluencerCommissions(); return; }
  const fullyPaid = amount > 0 && paid >= amount - 0.005;
  const changes = { amount, paidAmount: paid, status: fullyPaid ? "Pago" : "Pendente",
    paidAt: paid > 0 ? (isPaidField && paid !== c.paidAmount ? Date.now() : c.paidAt || Date.now()) : null };
  if (await infSave(c, changes) && typeof agendaToast === "function") agendaToast("Comissão salva");
});

document.getElementById("fin-influencer-commissions-tbody").addEventListener("click", async e => {
  const btn = e.target.closest('button[data-act="toggle-status"]');
  if (!btn) return;
  const c = influencerCommissions.find(x => x.id === btn.dataset.id);
  if (!c) return;
  await infSave(c, c.status === "Pago"
    ? { status: "Pendente", paidAmount: 0, paidAt: null }
    : { status: "Pago", paidAmount: c.amount, paidAt: Date.now() });
});

/* ---- comissão da escola: tabela própria, só quem acessa o Financeiro lê e grava.
   A tela "Comissão de Escolas" foi removida; os dados continuam carregados porque o Dashboard do Financeiro lê o que já foi recebido. ---- */
let schoolCommissions = [];
function schoolCommissionFromDb(r) {
  return { enrollmentId: r.enrollment_id, amount: Number(r.amount) || 0, percentage: r.percentage == null ? null : Number(r.percentage), baseAmount: r.base_amount == null ? null : Number(r.base_amount), status: r.status || "Pendente",
    expected: r.expected || null, received: r.received || null,
    createdAt: r.created_at ? new Date(r.created_at).getTime() : Date.now() };
}
async function loadSchoolCommissions() {
  const { data, error } = await supabase.from("school_commissions").select("*");
  if (error) { console.error("Erro ao carregar comissões de escolas:", error); return []; }
  return data.map(schoolCommissionFromDb);
}

/* ---- envios às escolas ---- */
/* Tela por aluno, no mesmo visual da tela de comissões: Net da escola × o que já foi enviado
   (normalmente matrícula + saldo final). A barra mostra o enviado dentro do Net. */
const transfersFilter = { q: "", school: "", consultor: "", status: "" };

/* situação do aluno com a escola: Net da partilha (o que a Peregrinos deve à escola) menos a soma dos envios.
   Sempre conta TODOS os envios do aluno, não só os que estão na lista filtrada. */
function schoolLeadKey(enrollmentId) {
  const e = enrollments.find(x => x.id === enrollmentId);
  return e && e.leadId ? e.leadId : "enr:" + enrollmentId;
}
function schoolNetOfLead(leadId) {
  if (!leadId) return null;
  const sps = deals.filter(d => d.leadId === leadId).map(d => saleSplits.find(s => s.dealId === d.id)).filter(Boolean);
  if (!sps.length || sps.some(s => s.netCourse == null)) return null;
  return round2(sps.reduce((s, p) => s + p.netCourse, 0));
}

const ST_CLIP = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>';
const ST_STATUS = {
  quitada: { rotulo: "Quitada", pill: "k-liberada" },
  falta: { rotulo: "Falta enviar", pill: "k-prevista" },
  amais: { rotulo: "Enviado a mais", pill: "k-retida" },
  semnet: { rotulo: "Sem Net", pill: "k-paga" },
};

/* um registro por aluno, com os envios em ordem e a soma acumulada depois de cada um */
function schoolStudents() {
  const byKey = new Map();
  schoolTransfers.slice().sort((a, b) => String(a.sentAt).localeCompare(String(b.sentAt)) || a.createdAt - b.createdAt).forEach(x => {
    const k = schoolLeadKey(x.enrollmentId);
    const s = byKey.get(k) || { key: k, sends: [], sent: 0 };
    s.enrollmentId = x.enrollmentId;
    s.sent = round2(s.sent + (Number(x.amount) || 0));
    s.sends.push({ x, cum: s.sent });
    byKey.set(k, s);
  });
  return [...byKey.values()].map(s => {
    const e = enrollments.find(v => v.id === s.enrollmentId) || {};
    const deal = e.leadId ? deals.find(d => d.leadId === e.leadId) : null;
    const consultorId = (deal && dealConsultorId(deal)) || e.consultorId || "";
    const net = schoolNetOfLead(e.leadId);
    const falta = net == null ? null : round2(net - s.sent);
    const status = net == null ? "semnet" : Math.abs(falta) < 0.005 ? "quitada" : falta < 0 ? "amais" : "falta";
    let prev = 0;
    s.sends.forEach((w, i) => {
      if (net == null) w.tag = i === 0 ? "Matrícula" : "Envio";
      else if (w.cum + 0.005 >= net) w.tag = prev + 0.005 < net ? "Quitou" : "A mais";
      else w.tag = i === 0 ? "Matrícula" : "Parcela";
      prev = w.cum;
    });
    const user = consultorId ? users.find(u => u.id === consultorId) : null;
    return Object.assign(s, { e, net, falta, status, consultorId, consultor: user ? user.name : "", last: s.sends[s.sends.length - 1].x.sentAt });
  });
}
function schoolStudentMatches(s) {
  const e = s.e;
  if (transfersFilter.school && e.school !== transfersFilter.school) return false;
  if (transfersFilter.consultor) {
    if (transfersFilter.consultor === "__none" ? s.consultorId : s.consultorId !== transfersFilter.consultor) return false;
  }
  if (!finPerOk("transfers", s.last)) return false;
  const q = normalizeImportStr(transfersFilter.q);
  if (q && !normalizeImportStr(`${e.name || ""} ${e.email || ""} ${e.phone || ""}`).includes(q)) return false;
  return true;
}
function schoolStatusMatches(s) {
  const f = transfersFilter.status;
  return !f || (f === "atencao" ? (s.status === "semnet" || s.status === "amais") : s.status === f);
}
function populateTransferFilters(students) {
  const fill = (id, first, items) => {
    const sel = document.getElementById(id), cur = sel.value;
    sel.innerHTML = `<option value="">${first}</option>` + items.map(([v, l]) => `<option value="${escapeHtml(v)}">${escapeHtml(l)}</option>`).join("");
    sel.value = items.some(([v]) => v === cur) ? cur : "";
  };
  fill("fin-transfers-school", "Todas as escolas", [...new Set(students.map(s => s.e.school).filter(Boolean))].sort((a, b) => a.localeCompare(b)).map(v => [v, v]));
  const cons = new Map();
  students.forEach(s => { if (s.consultorId && s.consultor && userIsActive(s.consultorId)) cons.set(s.consultorId, s.consultor); });
  const items = [...cons.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  if (students.some(s => !s.consultorId)) items.push(["__none", "Sem consultor"]);
  fill("fin-transfers-consultor", "Todos os consultores", items);
  transfersFilter.school = document.getElementById("fin-transfers-school").value;
  transfersFilter.consultor = document.getElementById("fin-transfers-consultor").value;
}
function schoolNota(s) {
  const n = s.sends.length;
  if (s.status === "quitada") {
    const q = s.sends.find(w => w.tag === "Quitou");
    return q ? `Net enviado por completo em ${formatDate(q.x.sentAt)}.` : "Net enviado por completo.";
  }
  if (s.status === "falta") {
    return n === 1
      ? `Matrícula enviada em ${formatDate(s.sends[0].x.sentAt)} (${currency(s.sent)}). Falta o saldo de ${currency(s.falta)} para quitar.`
      : `Já enviado ${currency(s.sent)} em ${n} envios. Falta ${currency(s.falta)} para quitar.`;
  }
  if (s.status === "amais") return `Passou do Net em ${currency(-s.falta)}. Confira se algum envio foi lançado em duplicidade.`;
  return "Informe o Net da escola em Financeiro › Partilha por venda para calcular o que falta.";
}
function schoolRowHtml(s) {
  const e = s.e, st = ST_STATUS[s.status];
  const turno = typeof classifyTurnoShift === "function" ? classifyTurnoShift(e.turno) : null;
  const pc = s.net > 0 ? Math.max(0, Math.min(100, Math.round(s.sent / s.net * 100))) : 0;
  const barCls = s.status === "quitada" ? "ok" : s.status === "amais" ? "bad" : "";
  const n = s.sends.length;
  const envios = s.sends.map(w => `<button type="button" class="st-send" data-st-edit="${w.x.id}" title="${escapeHtml(w.x.notes ? w.x.notes : "Abrir este envio")}">
      <span class="st-send-d">${formatDate(w.x.sentAt)}</span><b>${currency(w.x.amount)}</b><em class="st-tag t-${w.tag === "Quitou" ? "quitou" : w.tag === "A mais" ? "amais" : "n"}">${w.tag}</em>${w.x.filePath ? `<span class="st-clip" title="Tem comprovante">${ST_CLIP}</span>` : ""}</button>`).join("");
  return `<tr>
    <td class="mc-date">${s.last ? formatDate(s.last) : "—"}</td>
    <td><div class="mc-cli">${leadLink(e.leadId, e.name || "—")}</div>${e.email ? `<div class="mc-dim st-mail">${escapeHtml(e.email)}</div>` : ""}</td>
    <td class="mc-esc">${escapeHtml(e.school || "—")}${turno ? " · " + turno.toUpperCase() : ""}</td>
    <td class="mc-dim">${escapeHtml(s.consultor || "—")}</td>
    <td class="mc-num">${s.net == null ? "—" : currency(s.net)}</td>
    <td class="mc-num mc-com">${s.falta == null ? "—" : currency(Math.max(0, s.falta))}</td>
    <td><div class="mc-pg"><div class="mc-pg-top"><b>${currency(s.sent)}</b><span>${n} ${n === 1 ? "envio" : "envios"}</span></div>${s.net == null ? "" : `<div class="mc-bar"><i class="${barCls}" style="width:${pc}%"></i></div>`}</div></td>
    <td><div class="st-sends">${envios}</div></td>
    <td><span class="mc-pill ${st.pill}"><i></i>${st.rotulo}</span><div class="mc-nota">${escapeHtml(schoolNota(s))}</div>${s.status === "falta" ? `<button type="button" class="st-add" data-st-add="${s.enrollmentId}" data-falta="${s.falta}">+ Registrar saldo (${currency(s.falta)})</button>` : ""}</td>
  </tr>`;
}

let schoolTransfersShown = [];
function renderSchoolTransfers() {
  const students = schoolStudents();
  populateTransferFilters(students);
  finPerMount("transfers", students.map(s => s.last));
  const base = students.filter(schoolStudentMatches);
  const lista = base.filter(schoolStatusMatches)
    .sort((a, b) => String(b.last).localeCompare(String(a.last)) || (a.e.name || "").localeCompare(b.e.name || ""));
  schoolTransfersShown = lista;

  const cnt = f => base.filter(f).length;
  const chips = [
    ["", "Todas", base.length],
    ["falta", "Falta enviar", cnt(s => s.status === "falta")],
    ["quitada", "Quitada", cnt(s => s.status === "quitada")],
    ["atencao", "Atenção", cnt(s => s.status === "semnet" || s.status === "amais")],
  ];
  document.getElementById("fin-transfers-chips").innerHTML = chips.map(([v, r, n]) =>
    `<button type="button" class="mc-chip ${transfersFilter.status === v ? "on" : ""}" data-st-status="${v}" title="${v === "atencao" ? "Enviado a mais ou Net ainda não informado" : ""}">${r}<span>${n}</span></button>`).join("");

  document.getElementById("fin-transfers-tbody").innerHTML = lista.map(schoolRowHtml).join("");
  const sum = f => round2(lista.reduce((a, s) => a + (f(s) || 0), 0));
  document.getElementById("fin-transfers-tfoot").innerHTML = lista.length
    ? `<tr><td colspan="4">${lista.length} aluno(s)</td><td class="r">${currency(sum(s => s.net))}</td><td class="r mc-com">${currency(sum(s => (s.falta > 0 ? s.falta : 0)))}</td><td>${currency(sum(s => s.sent))} enviados</td><td colspan="2"></td></tr>` : "";

  const empty = document.getElementById("fin-transfers-empty");
  empty.style.display = lista.length === 0 ? "block" : "none";
  empty.textContent = students.length === 0 ? t("fin.noTransfers") : "Nenhum aluno encontrado com esses filtros.";
}

function exportSchoolTransfers() {
  const campo = v => `"${String(v == null ? "" : v).replace(/"/g, '""')}"`;
  const rows = [["Último envio", "Aluno", "E-mail", "Escola", "Turno", "Consultor", "Net da escola", "Enviado", "Falta enviar", "Situação", "Envios"]]
    .concat(schoolTransfersShown.map(s => {
      const turno = typeof classifyTurnoShift === "function" ? classifyTurnoShift(s.e.turno) : null;
      return [formatDate(s.last), s.e.name || "", s.e.email || "", s.e.school || "", turno ? turno.toUpperCase() : "", s.consultor || "Sem consultor",
        s.net == null ? "" : s.net, s.sent, s.falta == null ? "" : Math.max(0, s.falta), ST_STATUS[s.status].rotulo,
        s.sends.map(w => `${formatDate(w.x.sentAt)}: ${w.x.amount} (${w.tag})`).join(" | ")];
    }));
  const csv = "﻿" + rows.map(r => r.map(campo).join(";")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = "envios-as-escolas.csv";
  document.body.appendChild(a); a.click(); a.remove();
}

document.getElementById("fin-transfers-search").addEventListener("input", e => { transfersFilter.q = e.target.value; renderSchoolTransfers(); });
document.getElementById("fin-transfers-school").addEventListener("change", e => { transfersFilter.school = e.target.value; renderSchoolTransfers(); });
document.getElementById("fin-transfers-consultor").addEventListener("change", e => { transfersFilter.consultor = e.target.value; renderSchoolTransfers(); });
document.getElementById("fin-transfers-export").addEventListener("click", exportSchoolTransfers);
document.getElementById("fin-transfers-chips").addEventListener("click", e => {
  const b = e.target.closest("[data-st-status]");
  if (!b) return;
  transfersFilter.status = b.dataset.stStatus;
  renderSchoolTransfers();
});
document.getElementById("fin-transfers-tbody").addEventListener("click", e => {
  const edit = e.target.closest("[data-st-edit]");
  if (edit) { openTransferModal(edit.dataset.stEdit); return; }
  const add = e.target.closest("[data-st-add]");
  if (add) {
    openTransferModal(null, add.dataset.stAdd);
    document.getElementById("transfer-field-amount").value = add.dataset.falta;
    transferBalanceUi();
  }
});

const transferModalBackdrop = document.getElementById("transfer-modal-backdrop");
const transferForm = document.getElementById("transfer-form");
const transferBtnDelete = document.getElementById("transfer-btn-delete");

/* comprovante do envio para a escola: arquivo privado no bucket school-transfer-proofs (só Financeiro) */
const TRANSFER_PROOF_BUCKET = "school-transfer-proofs";
let transferProofFile = null;
function transferProofShow(name, path) {
  document.getElementById("transfer-proof-status").textContent = name || "Nenhum arquivo enviado.";
  const view = document.getElementById("transfer-proof-view");
  view.dataset.path = path || "";
  view.style.display = path ? "" : "none";
}
async function uploadTransferProof(file, transferId) {
  const ext = ((file.name.split(".").pop() || "").toLowerCase().replace(/[^a-z0-9]/g, "")) || "pdf";
  const path = `${transferId}/comprovante-${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from(TRANSFER_PROOF_BUCKET).upload(path, file, { contentType: file.type || undefined });
  if (error) { console.error("Erro ao enviar comprovante do envio:", error); return null; }
  return path;
}
async function removeTransferProof(path) {
  if (!path) return;
  const { error } = await supabase.storage.from(TRANSFER_PROOF_BUCKET).remove([path]);
  if (error) console.error("Erro ao apagar comprovante do envio:", error);
}
async function openTransferProof(path) { return openPrivateFile(TRANSFER_PROOF_BUCKET, path); }

/* aviso no formulário: Net da escola, quanto já foi enviado, quanto falta e o que este envio faz (quita / ainda falta / passa do Net) */
function transferBalanceUi() {
  const box = document.getElementById("transfer-balance");
  const enrId = document.getElementById("transfer-field-enrollment").value;
  if (!enrId || !enrollments.find(x => x.id === enrId)) { box.style.display = "none"; box.innerHTML = ""; return; }
  const key = schoolLeadKey(enrId);
  const editingId = document.getElementById("transfer-id").value;
  const net = schoolNetOfLead((enrollments.find(x => x.id === enrId) || {}).leadId);
  const sent = round2(schoolTransfers.filter(st => st.id !== editingId && schoolLeadKey(st.enrollmentId) === key).reduce((s, st) => s + (Number(st.amount) || 0), 0));
  const amount = round2(parseFloat(document.getElementById("transfer-field-amount").value) || 0);
  let html;
  if (net == null) {
    html = `Net da escola ainda não informado (Financeiro › Partilha por venda). Já enviado: <b>${currency(sent)}</b>.`;
  } else {
    const falta = round2(net - sent);
    html = `Net da escola <b>${currency(net)}</b> · já enviado <b>${currency(sent)}</b> · `;
    if (falta > 0.005) {
      html += `falta <b>${currency(falta)}</b> <button type="button" class="btn btn-ghost btn-sm" data-fill="${falta}">Preencher ${currency(falta)}</button>`;
    } else if (falta < -0.005) {
      html += `já passou do Net em <b>${currency(-falta)}</b>`;
    } else {
      html += `escola já quitada`;
    }
    if (amount > 0) {
      const depois = round2(net - sent - amount);
      html += `<div class="transfer-balance-next ${depois < -0.005 ? "warn" : depois < 0.005 ? "good" : ""}">` +
        (Math.abs(depois) < 0.005 ? "Com este envio a escola fica <b>quitada</b>."
          : depois > 0 ? `Com este envio ainda faltam <b>${currency(depois)}</b>.`
          : `Com este envio passa <b>${currency(-depois)}</b> do Net. Confira se não é um lançamento repetido.`) + `</div>`;
    }
  }
  box.innerHTML = html;
  box.style.display = "";
}
document.getElementById("transfer-field-enrollment").addEventListener("change", transferBalanceUi);
document.getElementById("transfer-field-amount").addEventListener("input", transferBalanceUi);
document.getElementById("transfer-balance").addEventListener("click", e => {
  const b = e.target.closest("[data-fill]");
  if (!b) return;
  document.getElementById("transfer-field-amount").value = b.dataset.fill;
  transferBalanceUi();
});

function openTransferModal(id, enrollmentId) {
  transferForm.reset();
  transferProofFile = null;
  const sel = document.getElementById("transfer-field-enrollment");
  sel.innerHTML = enrollments.slice().sort((a, b) => (a.name || "").localeCompare(b.name || ""))
    .map(e => `<option value="${e.id}">${escapeHtml(e.name || "—")}${e.school ? " — " + escapeHtml(e.school) : ""}</option>`).join("");
  const x = id ? schoolTransfers.find(v => v.id === id) : null;
  if (id && !x) return;
  document.getElementById("transfer-modal-title").textContent = x ? t("fin.editTransferTitle") : t("fin.newTransferTitle");
  document.getElementById("transfer-id").value = x ? x.id : "";
  if (x || enrollmentId) sel.value = x ? x.enrollmentId : enrollmentId;
  document.getElementById("transfer-field-amount").value = x ? x.amount : "";
  document.getElementById("transfer-field-date").value = x ? x.sentAt : new Date().toISOString().slice(0, 10);
  document.getElementById("transfer-field-notes").value = x ? (x.notes || "") : "";
  transferProofShow(x && x.filePath ? (x.fileName || "Comprovante anexado") : null, x ? x.filePath : null);
  transferBtnDelete.style.display = x ? "inline-block" : "none";
  transferBalanceUi();
  transferModalBackdrop.classList.add("open");
}
function closeTransferModal() { transferModalBackdrop.classList.remove("open"); }
document.getElementById("btn-new-transfer").addEventListener("click", () => openTransferModal(null));
document.getElementById("transfer-modal-close").addEventListener("click", closeTransferModal);
document.getElementById("transfer-btn-cancel").addEventListener("click", closeTransferModal);
transferModalBackdrop.addEventListener("click", e => { if (e.target === transferModalBackdrop) closeTransferModal(); });

document.getElementById("transfer-proof-pick").addEventListener("click", () => document.getElementById("transfer-field-proof").click());
document.getElementById("transfer-field-proof").addEventListener("change", e => {
  const f = e.target.files[0];
  if (!f) return;
  if (f.size > 10 * 1024 * 1024) { alert("Arquivo muito grande (máximo 10 MB)."); e.target.value = ""; return; }
  transferProofFile = f;
  transferProofShow(`${f.name} (será enviado ao salvar)`, null);
});
document.getElementById("transfer-proof-view").addEventListener("click", () => {
  const path = document.getElementById("transfer-proof-view").dataset.path;
  if (path) openTransferProof(path);
});

transferForm.addEventListener("submit", async e => {
  e.preventDefault();
  const id = document.getElementById("transfer-id").value;
  const prev = id ? schoolTransfers.find(v => v.id === id) : null;
  const data = {
    id: id || uid(),
    enrollmentId: document.getElementById("transfer-field-enrollment").value,
    amount: round2(parseFloat(document.getElementById("transfer-field-amount").value) || 0),
    sentAt: document.getElementById("transfer-field-date").value,
    notes: document.getElementById("transfer-field-notes").value.trim(),
    filePath: prev ? prev.filePath || null : null,
    fileName: prev ? prev.fileName || "" : "",
    createdAt: prev ? prev.createdAt || Date.now() : Date.now(),
  };
  if (!data.enrollmentId || !(data.amount > 0)) return;
  let newPath = null;
  if (transferProofFile) {
    newPath = await uploadTransferProof(transferProofFile, data.id);
    if (!newPath) { alert("Não consegui enviar o comprovante. Tente de novo."); return; }
    data.filePath = newPath;
    data.fileName = transferProofFile.name;
  }
  const ok = await saveSchoolTransferRemote(data);
  if (!ok) { if (newPath) await removeTransferProof(newPath); alert(t("fin.transferError")); return; }
  /* trocou o comprovante: apaga o arquivo antigo depois de salvar */
  if (newPath && prev && prev.filePath && prev.filePath !== newPath) await removeTransferProof(prev.filePath);
  transferProofFile = null;
  if (id) Object.assign(schoolTransfers.find(v => v.id === id), data); else schoolTransfers.push(data);
  renderSchoolTransfers();
  renderCommissions();
  closeTransferModal();
});
transferBtnDelete.addEventListener("click", async () => {
  const id = document.getElementById("transfer-id").value;
  if (!id || !confirm(t("fin.confirmDeleteTransfer"))) return;
  const gone = schoolTransfers.find(v => v.id === id);
  schoolTransfers = schoolTransfers.filter(v => v.id !== id);
  renderSchoolTransfers();
  renderCommissions();
  closeTransferModal();
  await deleteSchoolTransferRemote(id);
  if (gone && gone.filePath) await removeTransferProof(gone.filePath);
});

/* ---- tráfego pago ---- */
const brlFormat = v => Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
/* valor em real de um lançamento: o digitado (se foi em R$) ou o euro convertido pelo câmbio dele */
function adSpendBRL(a) {
  if (a.currency === "BRL") return round2(a.amountOrig ?? a.amount);
  return a.fxRate ? round2(a.amount * a.fxRate) : null;
}
/* uma coluna por moeda: o valor digitado fica em destaque, o convertido em cinza (sem câmbio, a coluna do real mostra "—") */
function adSpendCellReal(a) {
  if (a.currency === "BRL") return `<td class="cell-primary">${brlFormat(a.amountOrig ?? a.amount)}</td>`;
  const brl = adSpendBRL(a);
  return brl == null
    ? `<td class="cell-muted" title="Câmbio não informado">—</td>`
    : `<td class="cell-muted">${brlFormat(brl)}</td>`;
}
function adSpendCellEuro(a) {
  return a.currency === "BRL"
    ? `<td class="cell-muted">${currency(a.amount)}</td>`
    : `<td class="cell-primary">${currency(a.amountOrig ?? a.amount)}</td>`;
}
function renderAdSpendTotals(list) {
  const eur = round2(list.reduce((s, a) => s + (Number(a.amount) || 0), 0));
  const brlValues = list.map(adSpendBRL);
  const brl = round2(brlValues.filter(v => v != null).reduce((s, v) => s + v, 0));
  const missing = brlValues.filter(v => v == null).length;
  document.getElementById("fin-adspend-totals").innerHTML = list.length ? `
    <span><b>${list.length}</b> lançamento(s)</span>
    <span>Total em euro: <b>${currency(eur)}</b></span>
    <span>Total em real: <b>${brlFormat(brl)}</b>${missing ? ` <small>(${missing} sem câmbio)</small>` : ""}</span>` : "";
}
function renderAdSpend() {
  finPerMount("adspend", adSpend.map(a => a.spendDate));
  const list = adSpend.filter(a => finPerOk("adspend", a.spendDate)).sort((a, b) => new Date(b.spendDate) - new Date(a.spendDate));
  const tbody = document.getElementById("fin-adspend-tbody");
  tbody.innerHTML = "";
  document.getElementById("fin-adspend-empty").style.display = list.length === 0 ? "block" : "none";
  renderAdSpendTotals(list);
  list.forEach(a => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td class="cell-primary">${escapeHtml(a.channel)}${a.origem ? `<div class="cell-muted" style="font-size:12px;font-weight:600;">${escapeHtml(a.origem)}</div>` : ""}</td>
      ${adSpendCellReal(a)}
      ${adSpendCellEuro(a)}
      <td class="cell-muted">${formatDate(a.spendDate)}</td>
      <td class="cell-muted">${escapeHtml(a.notes || "—")}</td>
      <td class="cell-actions">›</td>
    `;
    tr.addEventListener("click", () => openAdSpendModal(a.id));
    tbody.appendChild(tr);
  });
}

const adSpendModalBackdrop = document.getElementById("adspend-modal-backdrop");
const adSpendForm = document.getElementById("adspend-form");
const adSpendBtnDelete = document.getElementById("adspend-btn-delete");

/* câmbio padrão = o do último lançamento que tem câmbio */
function adSpendLastRate() {
  const last = adSpend.filter(a => a.fxRate).sort((p, q) => String(q.spendDate).localeCompare(String(p.spendDate)))[0];
  return last ? last.fxRate : "";
}
function adSpendUpdateModalUi() {
  const isBRL = document.getElementById("adspend-field-currency").value === "BRL";
  document.getElementById("adspend-amount-label").textContent = isBRL ? "Valor (R$)" : "Valor (€)";
  const v = parseFloat(document.getElementById("adspend-field-amount").value) || 0;
  const rate = parseFloat(document.getElementById("adspend-field-rate").value) || 0;
  const prev = document.getElementById("adspend-conv-preview");
  if (!v || !rate) { prev.textContent = "Informe o valor e o câmbio para ver a conversão."; return; }
  prev.textContent = isBRL ? `Convertido: ${currency(round2(v / rate))} (em euro)` : `Convertido: ${brlFormat(round2(v * rate))} (em real)`;
}
["adspend-field-currency", "adspend-field-amount", "adspend-field-rate"].forEach(id =>
  document.getElementById(id).addEventListener("input", adSpendUpdateModalUi));

/* campanha / origem: lista de origens do CRM (+ a que já estiver gravada, mesmo que tenha sido apagada da lista) */
function adSpendFillOrigem(atual) {
  const sel = document.getElementById("adspend-field-origem");
  const nomes = SOURCES.slice();
  if (atual && !nomes.includes(atual)) nomes.push(atual);
  sel.innerHTML = `<option value="">Gasto geral (sem campanha)</option>` + nomes.map(n => `<option value="${escapeHtml(n).replace(/"/g, "&quot;")}">${escapeHtml(n)}</option>`).join("");
  sel.value = atual || "";
}
function openAdSpendModal(id) {
  adSpendForm.reset();
  adSpendFillOrigem(id ? ((adSpend.find(x => x.id === id) || {}).origem || "") : "");
  if (id) {
    const a = adSpend.find(x => x.id === id);
    if (!a) return;
    document.getElementById("adspend-modal-title").textContent = a.channel;
    document.getElementById("adspend-id").value = a.id;
    document.getElementById("adspend-field-channel").value = a.channel;
    document.getElementById("adspend-field-currency").value = a.currency || "EUR";
    document.getElementById("adspend-field-amount").value = a.amountOrig ?? a.amount;
    document.getElementById("adspend-field-rate").value = a.fxRate ?? adSpendLastRate();
    document.getElementById("adspend-field-date").value = a.spendDate;
    document.getElementById("adspend-field-notes").value = a.notes || "";
    adSpendBtnDelete.style.display = "inline-block";
  } else {
    document.getElementById("adspend-modal-title").textContent = t("fin.newAdSpendTitle");
    document.getElementById("adspend-id").value = "";
    document.getElementById("adspend-field-currency").value = "EUR";
    document.getElementById("adspend-field-rate").value = adSpendLastRate();
    document.getElementById("adspend-field-date").value = new Date().toISOString().slice(0, 10);
    adSpendBtnDelete.style.display = "none";
  }
  adSpendUpdateModalUi();
  adSpendModalBackdrop.classList.add("open");
}
function closeAdSpendModal() { adSpendModalBackdrop.classList.remove("open"); }

document.getElementById("btn-new-adspend").addEventListener("click", () => openAdSpendModal(null));
document.getElementById("adspend-modal-close").addEventListener("click", closeAdSpendModal);
document.getElementById("adspend-btn-cancel").addEventListener("click", closeAdSpendModal);
adSpendModalBackdrop.addEventListener("click", e => { if (e.target === adSpendModalBackdrop) closeAdSpendModal(); });

adSpendForm.addEventListener("submit", async e => {
  e.preventDefault();
  const id = document.getElementById("adspend-id").value;
  const currencyChosen = document.getElementById("adspend-field-currency").value === "BRL" ? "BRL" : "EUR";
  const typed = round2(parseFloat(document.getElementById("adspend-field-amount").value) || 0);
  const rate = parseFloat(document.getElementById("adspend-field-rate").value) || 0;
  if (!(typed > 0) || !(rate > 0)) { alert("Informe o valor e o câmbio (R$ por 1 €)."); return; }
  const data = {
    id: id || uid(),
    channel: document.getElementById("adspend-field-channel").value,
    currency: currencyChosen,
    amountOrig: typed,
    fxRate: rate,
    amount: currencyChosen === "BRL" ? round2(typed / rate) : typed,
    spendDate: document.getElementById("adspend-field-date").value,
    notes: document.getElementById("adspend-field-notes").value.trim(),
    origem: document.getElementById("adspend-field-origem").value || null,
    createdAt: id ? (adSpend.find(x => x.id === id) || {}).createdAt || Date.now() : Date.now(),
  };
  if (id) {
    Object.assign(adSpend.find(x => x.id === id), data);
  } else {
    adSpend.push(data);
  }
  renderAdSpend();
  closeAdSpendModal();
  await saveAdSpendRemote(data);
});

adSpendBtnDelete.addEventListener("click", async () => {
  const id = document.getElementById("adspend-id").value;
  if (!id || !confirm(t("fin.confirmDeleteAdSpend"))) return;
  adSpend = adSpend.filter(x => x.id !== id);
  renderAdSpend();
  closeAdSpendModal();
  await deleteAdSpendRemote(id);
});

/* ---- métricas: CAC, LTV e LTV:CAC ----
   CAC (período) = (tráfego pago + comissão de influencer + comissão de
   consultor, tudo no período) ÷ nº de negócios Ganhos no período.
   LTV (por cliente raiz) = soma da receita de todas as vendas ligadas a
   uma "árvore" de indicação (o cliente + quem ele indicou, recursivamente)
   menos a comissão de consultor dessas vendas — dividido pelo nº de
   clientes raiz, dando a média. */
function findRootLeadId(leadId, guard) {
  guard = guard || new Set();
  if (guard.has(leadId)) return leadId;
  guard.add(leadId);
  const lead = leads.find(l => l.id === leadId);
  if (!lead || !lead.referredByLeadId) return leadId;
  return findRootLeadId(lead.referredByLeadId, guard);
}

function renderMetrics() {
  finPerMount("metrics", deals.map(d => d.closedAt).concat(adSpend.map(a => a.spendDate)));
  const fromVal = document.getElementById("metrics-filter-from").value;
  const toVal = document.getElementById("metrics-filter-to").value;
  const fromTs = fromVal ? new Date(`${fromVal}T00:00:00`).getTime() : -Infinity;
  const toTs = toVal ? new Date(`${toVal}T23:59:59`).getTime() : Infinity;
  const inPeriod = ts => ts >= fromTs && ts <= toTs;

  const adSpendTotal = adSpend.filter(a => inPeriod(new Date(`${a.spendDate}T00:00:00`).getTime())).reduce((s, a) => s + a.amount, 0);
  const influencerTotal = influencerCommissions.filter(c => inPeriod(c.createdAt)).reduce((s, c) => s + c.amount, 0);
  const consultorTotal = commissions.filter(c => inPeriod(c.createdAt)).reduce((s, c) => s + c.amount, 0);
  const wonDeals = deals.filter(d => isWonStage(d.stage) && d.closedAt && inPeriod(d.closedAt));

  const cacCost = adSpendTotal + influencerTotal + consultorTotal;
  const cac = wonDeals.length > 0 ? cacCost / wonDeals.length : 0;

  /* agrupa os negócios ganhos do período por cliente raiz (própria
     árvore de indicação), somando receita e subtraindo a comissão de
     consultor de cada venda daquela árvore */
  const rootTotals = new Map();
  wonDeals.forEach(d => {
    if (!d.leadId) return;
    const rootId = findRootLeadId(d.leadId);
    const commission = commissions.find(c => c.dealId === d.id);
    const net = (Number(d.value) || 0) - (commission ? commission.amount : 0);
    rootTotals.set(rootId, (rootTotals.get(rootId) || 0) + net);
  });
  const ltvValues = Array.from(rootTotals.values());
  const ltv = ltvValues.length > 0 ? ltvValues.reduce((s, v) => s + v, 0) / ltvValues.length : 0;

  const ratio = cac > 0 ? ltv / cac : null;

  document.getElementById("metrics-stat-cac").textContent = currency(cac);
  document.getElementById("metrics-stat-ltv").textContent = currency(ltv);
  document.getElementById("metrics-stat-ratio").textContent = ratio == null ? "—" : `${ratio.toFixed(1)} : 1`;

  const rows = [
    [t("fin.tabAdSpend"), currency(adSpendTotal)],
    [t("fin.influencerCommissions"), currency(influencerTotal)],
    [t("fin.consultantCommissions"), currency(consultorTotal)],
    [t("fin.metricWonDeals"), String(wonDeals.length)],
    [t("fin.metricRootClients"), String(ltvValues.length)],
  ];
  document.getElementById("metrics-breakdown-tbody").innerHTML = rows.map(([label, value]) => `
    <tr><td class="cell-muted">${escapeHtml(label)}</td><td class="cell-primary">${escapeHtml(value)}</td></tr>
  `).join("");
}
/* digitar as datas à mão desfaz a escolha de ano/mês; escolher ano/mês preenche as datas */
document.getElementById("metrics-filter-from").addEventListener("change", () => { finPerReset("metrics"); renderMetrics(); });
document.getElementById("metrics-filter-to").addEventListener("change", () => { finPerReset("metrics"); renderMetrics(); });
document.getElementById("metrics-filter-clear").addEventListener("click", () => {
  document.getElementById("metrics-filter-from").value = "";
  document.getElementById("metrics-filter-to").value = "";
  finPerReset("metrics");
  renderMetrics();
});
FIN_PER_RERENDER.metrics = () => {
  const r = finPerRange("metrics");
  document.getElementById("metrics-filter-from").value = r.from;
  document.getElementById("metrics-filter-to").value = r.to;
  renderMetrics();
};
FIN_PER_RERENDER.receivables = () => renderReceivables();
FIN_PER_RERENDER.commissions = () => { renderCommissions(); renderSaleSplits(); };
FIN_PER_RERENDER.transfers = () => renderSchoolTransfers();
FIN_PER_RERENDER.adspend = () => renderAdSpend();

/* ============================================================
   MATRÍCULAS — documentos e dados do aluno, com link público
   para o próprio aluno preencher (sem precisar de login)
   ============================================================ */
let enrollments = [];

function enrollmentFromDb(r) {
  return {
    id: r.id, leadId: r.lead_id, consultorId: r.consultor_id,
    name: r.name, email: r.email || "", phone: r.phone || "",
    emergencyPhone: r.emergency_phone || "",
    birthDate: r.birth_date || "", nationality: r.nationality || "", emergencyName: r.emergency_name || "",
    passportNumber: r.passport_number || "", passportPhotoPath: r.passport_photo_path || null,
    passportIssueDate: r.passport_issue_date || "", passportExpiryDate: r.passport_expiry_date || "",
    matriculaPendente: !!r.matricula_pendente, schoolFormFilledAt: r.school_form_filled_at || null, preEmbarkAt: r.pre_embark_at || null,
    cpf: r.cpf || "",
    addressStreet: r.address_street || "", addressNumber: r.address_number || "",
    addressComplement: r.address_complement || "", addressNeighborhood: r.address_neighborhood || "",
    addressCity: r.address_city || "", addressState: r.address_state || "", addressZip: r.address_zip || "",
    school: r.school || "", turno: r.turno || "",
    courseValue: Number(r.course_value) || 0,
    arrivalDate: r.arrival_date, classStartDate: r.class_start_date,
    status: r.status, publicToken: r.public_token, studentUserId: r.student_user_id || null,
    createdAt: r.created_at ? new Date(r.created_at).getTime() : Date.now(),
  };
}
function enrollmentToDb(e) {
  return {
    id: e.id, lead_id: e.leadId || null, consultor_id: e.consultorId || null,
    name: e.name, email: e.email, phone: e.phone,
    emergency_phone: e.emergencyPhone,
    birth_date: e.birthDate || null,
    passport_number: e.passportNumber, passport_photo_path: e.passportPhotoPath,
    passport_issue_date: e.passportIssueDate || null, passport_expiry_date: e.passportExpiryDate || null,
    matricula_pendente: !!e.matriculaPendente,
    school_form_filled_at: e.schoolFormFilledAt || null,
    cpf: e.cpf,
    address_street: e.addressStreet, address_number: e.addressNumber,
    address_complement: e.addressComplement, address_neighborhood: e.addressNeighborhood,
    address_city: e.addressCity, address_state: e.addressState, address_zip: e.addressZip,
    school: e.school, turno: e.turno,
    course_value: e.courseValue,
    arrival_date: e.arrivalDate || null, class_start_date: e.classStartDate || null,
    status: e.status, student_user_id: e.studentUserId || null,
  };
}

/* ---- acesso do aluno: cria login real (Supabase Auth) quando a matrícula
   tem e-mail e ainda não tem login vinculado. Usa um cliente isolado pra
   não trocar a sessão de quem está usando o CRM. ---- */
function generateStudentPassword() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = new Uint32Array(10);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => chars[b % chars.length]).join("");
}

async function provisionStudentAccess(enr) {
  if (!enr.email || enr.studentUserId) return null;
  const authClient = window.createIsolatedSupabaseClient();
  const password = generateStudentPassword();
  const { data, error } = await authClient.auth.signUp({
    email: enr.email,
    password,
    options: { data: { app_role: "aluno", name: enr.name || "" } },
  });
  if (error) {
    console.error("Erro ao criar acesso do aluno:", error);
    return { error: true };
  }
  if (!data.user || (data.user.identities && data.user.identities.length === 0)) {
    return { alreadyExists: true };
  }
  enr.studentUserId = data.user.id;
  await saveEnrollmentRemote(enr);
  return { password };
}

function buildAlunoLoginUrl() {
  return `${window.location.origin}${window.location.pathname.replace(/index\.html$/, "")}area-aluno-login.html`;
}

const studentAccessModalBackdrop = document.getElementById("student-access-modal-backdrop");
function openStudentAccessModal(enr, password, title) {
  document.querySelector("#student-access-modal-backdrop h2").textContent = title || t("studentAccess.title");
  document.getElementById("student-access-link").value = buildAlunoLoginUrl();
  document.getElementById("student-access-email").value = enr.email;
  document.getElementById("student-access-password").value = password;
  studentAccessModalBackdrop.classList.add("open");
}
function closeStudentAccessModal() { studentAccessModalBackdrop.classList.remove("open"); }
document.getElementById("student-access-modal-close").addEventListener("click", closeStudentAccessModal);
document.getElementById("student-access-btn-close").addEventListener("click", closeStudentAccessModal);
studentAccessModalBackdrop.addEventListener("click", e => { if (e.target === studentAccessModalBackdrop) closeStudentAccessModal(); });
document.getElementById("student-access-btn-copy").addEventListener("click", async e => {
  const text = `${t("studentAccess.copyAccess")} ${document.getElementById("student-access-link").value}\n${t("studentAccess.copyEmail")} ${document.getElementById("student-access-email").value}\n${t("studentAccess.copyPassword")} ${document.getElementById("student-access-password").value}`;
  const btn = e.currentTarget;
  const original = btn.textContent;
  try {
    await navigator.clipboard.writeText(text);
    btn.textContent = t("common.copied");
  } catch {
    prompt(t("common.copyDataPrompt"), text);
  }
  setTimeout(() => { btn.textContent = original; }, 1500);
});

async function loadEnrollments() {
  const { data, error } = await supabase.from("enrollments").select("*").order("created_at", { ascending: false });
  if (error) { console.error("Erro ao carregar matrículas:", error); return []; }
  return (await viewAsScopeRows("enrollments", data)).map(enrollmentFromDb);
}
async function saveEnrollmentRemote(e) {
  const { data, error } = await supabase.from("enrollments").upsert(enrollmentToDb(e)).select().single();
  if (error) { console.error("Erro ao salvar matrícula:", error); return null; }
  return enrollmentFromDb(data);
}
async function deleteEnrollmentRemote(id) {
  const { error } = await supabase.from("enrollments").delete().eq("id", id);
  if (error) console.error("Erro ao excluir matrícula:", error);
}

async function uploadPassportPhoto(file, enrollmentId) {
  const ext = (file.name.split(".").pop() || "jpg").toLowerCase();
  const path = `${enrollmentId}/passaporte-${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from("passport-photos").upload(path, file, { upsert: true });
  if (error) { console.error("Erro ao enviar foto do passaporte:", error); return null; }
  return path;
}
async function getPassportPhotoSignedUrl(path) {
  if (!path) return null;
  const { data, error } = await supabase.storage.from("passport-photos").createSignedUrl(path, 3600);
  if (error) { console.error("Erro ao gerar link da foto:", error); return null; }
  return data.signedUrl;
}

/* ---- passaporte na ficha da matrícula: enviar (foto ou PDF), ver e baixar ---- */
const PASSPORT_MAX_BYTES = 10 * 1024 * 1024;

function passportFileName(enr) {
  const ext = ((enr.passportPhotoPath || "").split(".").pop() || "jpg").toLowerCase();
  const who = (enr.name || "aluno").replace(/[\\/:*?"<>|]+/g, " ").trim();
  return `Passaporte - ${who}.${ext}`;
}

function renderEnrollmentPassportBox(enr) {
  const has = !!enr.passportPhotoPath;
  document.getElementById("enr-passport-upload").textContent = t(has ? "enr.passportReplace" : "enr.passportUpload");
  document.getElementById("enr-passport-view").style.display = has ? "" : "none";
  document.getElementById("enr-passport-download").style.display = has ? "" : "none";
  document.getElementById("enr-passport-status").textContent = has ? `✓ ${t("enr.passportSent")}` : t("enr.passportNone");
}
function currentEnrollmentForPassport() {
  return enrollments.find(x => x.id === document.getElementById("enr-id").value) || null;
}

document.getElementById("enr-passport-upload").addEventListener("click", () => document.getElementById("enr-field-passport-photo").click());

document.getElementById("enr-field-passport-photo").addEventListener("change", async e => {
  const enr = currentEnrollmentForPassport();
  const input = e.target;
  const file = input.files[0];
  input.value = "";
  if (!enr || !file) return;
  const status = document.getElementById("enr-passport-status");
  if (file.size > PASSPORT_MAX_BYTES) { status.textContent = t("enr.passportTooBig"); return; }
  const btn = document.getElementById("enr-passport-upload");
  btn.disabled = true;
  status.textContent = t("enr.passportUploading");
  const oldPath = enr.passportPhotoPath;
  const path = await uploadPassportPhoto(file, enr.id);
  btn.disabled = false;
  if (!path) { status.textContent = t("enr.passportError"); return; }
  enr.passportPhotoPath = path;
  await saveEnrollmentRemote(enr);
  /* troca: apaga o arquivo anterior (se der erro, só sobra um arquivo solto) */
  if (oldPath && oldPath !== path) supabase.storage.from("passport-photos").remove([oldPath]).catch(() => {});
  renderEnrollmentPassportBox(enr);
});

document.getElementById("enr-passport-view").addEventListener("click", async () => {
  const enr = currentEnrollmentForPassport();
  if (!enr || !enr.passportPhotoPath) return;
  const url = await getPassportPhotoSignedUrl(enr.passportPhotoPath);
  if (url) window.open(url, "_blank", "noopener");
  else document.getElementById("enr-passport-status").textContent = t("enr.passportError");
});

document.getElementById("enr-passport-download").addEventListener("click", async () => {
  const enr = currentEnrollmentForPassport();
  if (!enr || !enr.passportPhotoPath) return;
  const { data: blob, error } = await supabase.storage.from("passport-photos").download(enr.passportPhotoPath);
  if (error || !blob) { console.error("Erro ao baixar passaporte:", error); document.getElementById("enr-passport-status").textContent = t("enr.passportError"); return; }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = passportFileName(enr);
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
});

function buildPublicEnrollmentUrl(token) {
  return `${window.location.origin}${window.location.pathname.replace(/index\.html$/, "")}matricula-publica.html?token=${token}`;
}

const ENROLLMENT_STATUS_BADGE = {
  "Aguardando aluno": "badge-warn",
  "Preenchido pelo aluno": "badge-neutral",
  "Completo": "badge-good",
};

/* ---- lista ---- */
let enrOnlyPending = false;
let enrUnread = {};   /* mensagens do aluno ainda não lidas, por matrícula */
function getFilteredEnrollments() {
  const status = document.getElementById("enr-filter-status").value;
  return enrollments.filter(e => (!status || e.status === status) && (!enrOnlyPending || e.matriculaPendente));
}

async function copyEnrollmentLink(enr, btnEl) {
  const url = buildPublicEnrollmentUrl(enr.publicToken);
  const original = btnEl.textContent;
  try {
    await navigator.clipboard.writeText(url);
    btnEl.textContent = t("common.copied");
  } catch {
    prompt(t("common.copyLinkPrompt"), url);
  }
  setTimeout(() => { btnEl.textContent = original; }, 1500);
}

function renderEnrollments() {
  const filtered = getFilteredEnrollments().slice().sort((a, b) => (b.matriculaPendente - a.matriculaPendente) || (b.createdAt - a.createdAt));
  const tbody = document.getElementById("enrollments-tbody");
  tbody.innerHTML = "";
  document.getElementById("enrollments-empty").style.display = filtered.length === 0 ? "block" : "none";
  filtered.forEach(e => {
    const tr = document.createElement("tr");
    if (e.matriculaPendente) tr.classList.add(enrFormFilled(e) ? "enr-row-form-ok" : "enr-row-pending");
    tr.innerHTML = `
      <td class="cell-primary">${leadLink(e.leadId, e.name || "—")}${e.matriculaPendente ? `<div>${enrFormFilled(e) ? `<span class="badge badge-good enr-pending-badge">✓ ${escapeHtml(t("enr.badgeWaitEnroll"))}</span>` : `<span class="badge badge-danger enr-pending-badge">⚠ ${escapeHtml(t("enr.badgeWaitForm"))}</span>`}</div>` : ""}${enrUnread[e.id] ? `<div><span class="badge badge-warn enr-pending-badge">${escapeHtml(t("enr.msgNew").replace("{n}", enrUnread[e.id]))}</span></div>` : ""}</td>
      <td class="cell-muted">${escapeHtml(e.school || "—")}</td>
      <td class="cell-muted">${escapeHtml(e.turno || "—")}</td>
      <td><span class="badge ${ENROLLMENT_STATUS_BADGE[e.status] || "badge-neutral"}">${escapeHtml(statusLabel(e.status))}</span></td>
      <td class="cell-actions"><button type="button" class="btn btn-ghost btn-sm" data-act="copy-link">Copiar link</button></td>
    `;
    tr.querySelector('[data-act="copy-link"]').addEventListener("click", ev => {
      ev.stopPropagation();
      copyEnrollmentLink(e, ev.currentTarget);
    });
    tr.addEventListener("click", () => openEnrollmentModal(e.id));
    tbody.appendChild(tr);
  });
  renderEnrollmentsDashboard();
}

function renderEnrollmentsDashboard() {
  const pending = enrollments.filter(e => e.matriculaPendente).length;
  document.getElementById("enr-stat-pending").textContent = pending;
  const banner = document.getElementById("enr-pending-banner");
  banner.style.display = pending ? "flex" : "none";
  document.getElementById("enr-pending-title").textContent = pending === 1
    ? t("enr.pendingBannerOne") : t("enr.pendingBannerMany").replace("{n}", pending);
  document.getElementById("enr-pending-filter").textContent = enrOnlyPending ? t("enr.pendingShowAll") : t("enr.pendingSee");
  document.getElementById("enr-stat-total").textContent = enrollments.length;
  document.getElementById("enr-stat-waiting").textContent = enrollments.filter(e => e.status === "Aguardando aluno").length;
  document.getElementById("enr-stat-filled").textContent = enrollments.filter(e => e.status === "Preenchido pelo aluno").length;
  document.getElementById("enr-stat-complete").textContent = enrollments.filter(e => e.status === "Completo").length;
}

document.getElementById("enr-filter-status").addEventListener("change", renderEnrollments);
document.getElementById("enr-filter-clear").addEventListener("click", () => {
  document.getElementById("enr-filter-status").value = "";
  enrOnlyPending = false;
  renderEnrollments();
});
document.getElementById("enr-pending-filter").addEventListener("click", () => {
  enrOnlyPending = !enrOnlyPending;
  renderEnrollments();
});

/* ---- modal: nova matrícula (buscar lead de origem por nome/e-mail) ---- */
const enrollmentNewModalBackdrop = document.getElementById("enrollment-new-modal-backdrop");
const enrollmentLeadSearch = document.getElementById("enrollment-lead-search");
const enrollmentLeadResults = document.getElementById("enrollment-lead-results");
const enrollmentNewLeadId = document.getElementById("enrollment-new-lead-id");

function renderLeadSearchResults(query) {
  const q = query.trim().toLowerCase();
  if (!q) { enrollmentLeadResults.classList.remove("open"); enrollmentLeadResults.innerHTML = ""; return; }
  const matches = leads.filter(l =>
    (l.name && l.name.toLowerCase().includes(q)) || (l.email && l.email.toLowerCase().includes(q))
  ).slice(0, 8);
  enrollmentLeadResults.innerHTML = matches.length
    ? matches.map(l => `
      <div class="enr-lead-result-item" data-id="${l.id}">
        <div>${escapeHtml(l.name)}</div>
        <div class="sub">${escapeHtml(l.email || l.phone || t("enr.noContact"))}</div>
      </div>`).join("")
    : `<div class="enr-lead-result-empty">${t("enr.noLeadFound")}</div>`;
  enrollmentLeadResults.classList.add("open");
}

enrollmentLeadSearch.addEventListener("input", () => {
  enrollmentNewLeadId.value = "";
  renderLeadSearchResults(enrollmentLeadSearch.value);
});
enrollmentLeadSearch.addEventListener("focus", () => {
  if (enrollmentLeadSearch.value.trim()) renderLeadSearchResults(enrollmentLeadSearch.value);
});
enrollmentLeadSearch.addEventListener("blur", () => {
  setTimeout(() => enrollmentLeadResults.classList.remove("open"), 150);
});
enrollmentLeadResults.addEventListener("mousedown", e => {
  const item = e.target.closest(".enr-lead-result-item[data-id]");
  if (!item) return;
  const lead = leads.find(l => l.id === item.dataset.id);
  if (!lead) return;
  enrollmentNewLeadId.value = lead.id;
  enrollmentLeadSearch.value = lead.name;
  enrollmentLeadResults.classList.remove("open");
});

function openNewEnrollmentModal() {
  enrollmentLeadSearch.value = "";
  enrollmentNewLeadId.value = "";
  enrollmentLeadResults.innerHTML = "";
  enrollmentLeadResults.classList.remove("open");
  enrollmentNewModalBackdrop.classList.add("open");
  enrollmentLeadSearch.focus();
}
function closeNewEnrollmentModal() { enrollmentNewModalBackdrop.classList.remove("open"); }

document.getElementById("btn-new-enrollment").addEventListener("click", openNewEnrollmentModal);
document.getElementById("enrollment-new-modal-close").addEventListener("click", closeNewEnrollmentModal);
document.getElementById("enrollment-new-btn-cancel").addEventListener("click", closeNewEnrollmentModal);
enrollmentNewModalBackdrop.addEventListener("click", e => { if (e.target === enrollmentNewModalBackdrop) closeNewEnrollmentModal(); });

/* matrícula puxa escola/turno/valor da cotação assinada do lead — 1º
   item da cotação define escola/turno, valor é o total da cotação */
function enrollmentPrefillFromQuote(quote) {
  if (!quote) return { school: "", turno: "", courseValue: 0 };
  const firstItem = (quote.itemsDetail || [])[0];
  const product = firstItem ? catalog.find(p => p.id === firstItem.id) : null;
  return {
    school: product ? (product.subgrupo || "") : "",
    turno: product ? (product.turno || "") : "",
    courseValue: quote.value || 0,
  };
}

document.getElementById("enrollment-new-form").addEventListener("submit", async e => {
  e.preventDefault();
  const leadId = enrollmentNewLeadId.value || null;
  const lead = leadId ? leads.find(l => l.id === leadId) : null;
  const prefill = enrollmentPrefillFromQuote(findSignedQuoteForLead(leadId));
  const draft = {
    leadId, consultorId: (lead ? lead.consultorId : null) || (isOwnLeadsOnly() ? session.id : null),
    name: lead ? lead.name : "", email: lead ? lead.email : "", phone: lead ? lead.phone : "",
    emergencyPhone: "", passportNumber: "", passportPhotoPath: null, cpf: "",
    addressStreet: "", addressNumber: "", addressComplement: "", addressNeighborhood: "",
    addressCity: "", addressState: "", addressZip: "",
    school: prefill.school, turno: prefill.turno, courseValue: prefill.courseValue, arrivalDate: null, classStartDate: null,
    status: "Aguardando aluno",
    /* as duas etapas (formulário da escola preenchido / matrícula realizada) só são marcadas à mão, pelos botões da janela da matrícula:
       a matrícula nasce com as duas pendentes (antes nascia sem esse campo, e o sistema lia isso como "tudo concluído") */
    matriculaPendente: true, schoolFormFilledAt: null,
  };
  const saved = await saveEnrollmentRemote(draft);
  if (!saved) { alert(t("enr.createError")); return; }
  enrollments.push(saved);
  renderEnrollments();
  closeNewEnrollmentModal();
  openEnrollmentModal(saved.id);
});

/* ---- modal: matrícula (edição completa) ---- */
const enrollmentModalBackdrop = document.getElementById("enrollment-modal-backdrop");
const enrollmentForm = document.getElementById("enrollment-form");
const enrBtnDelete = document.getElementById("enr-btn-delete");

function renderEnrollmentDatalists() {
  const schools = [...new Set(catalog.map(c => c.subgrupo).filter(Boolean))].sort();
  const turnos = [...new Set(catalog.map(c => c.turno).filter(Boolean))].sort();
  document.getElementById("enr-schools-list").innerHTML = schools.map(s => `<option value="${escapeHtml(s)}">`).join("");
  document.getElementById("enr-turnos-list").innerHTML = turnos.map(t => `<option value="${escapeHtml(t)}">`).join("");
}

/* duas etapas da matrícula: 1) formulário de matrícula da escola preenchido, 2) matrícula realizada */
function enrFormFilled(enr) { return !!enr && (!!enr.schoolFormFilledAt || !enr.matriculaPendente); }
function renderEnrollmentSteps(enr) {
  const formDone = enrFormFilled(enr);
  const enrolledDone = !enr.matriculaPendente;
  const f = document.getElementById("enr-step-form"), m = document.getElementById("enr-step-enrolled");
  f.classList.toggle("done", formDone);
  m.classList.toggle("done", enrolledDone);
  m.classList.toggle("blocked", !formDone && !enrolledDone);
  document.getElementById("enr-step-form-sub").textContent = t(formDone ? "enr.stepFormDone" : "enr.stepFormWait");
  document.getElementById("enr-step-enrolled-sub").textContent = t(enrolledDone ? "enr.stepEnrolledDone" : (formDone ? "enr.stepEnrolledWait" : "enr.stepEnrolledBlocked"));
  const formBtn = document.getElementById("enr-form-done");
  formBtn.style.display = formDone ? "none" : "";
  const btn = document.getElementById("enr-pending-done");
  btn.style.display = enrolledDone ? "none" : "";
  btn.disabled = !formDone;
}

async function openEnrollmentModal(id) {
  enrollmentForm.reset();
  renderEnrollmentDatalists();
  const enr = enrollments.find(x => x.id === id);
  if (!enr) return;

  document.getElementById("enrollment-modal-title").textContent = enr.name || t("enr.newTitle");
  renderEnrollmentSteps(enr);
  openEnrollmentMessages(enr);
  document.getElementById("enr-id").value = enr.id;
  document.getElementById("enr-field-name").value = enr.name || "";
  document.getElementById("enr-field-status").value = enr.status || "Aguardando aluno";
  document.getElementById("enr-field-phone").value = enr.phone || "";
  document.getElementById("enr-field-email").value = enr.email || "";
  document.getElementById("enr-field-emergency").value = enr.emergencyPhone || "";
  document.getElementById("enr-field-cpf").value = enr.cpf || "";
  document.getElementById("enr-field-birth-date").value = enr.birthDate || "";
  document.getElementById("enr-field-passport-number").value = enr.passportNumber || "";
  document.getElementById("enr-field-passport-issue").value = enr.passportIssueDate || "";
  document.getElementById("enr-field-passport-expiry").value = enr.passportExpiryDate || "";
  document.getElementById("enr-field-street").value = enr.addressStreet || "";
  document.getElementById("enr-field-number").value = enr.addressNumber || "";
  document.getElementById("enr-field-complement").value = enr.addressComplement || "";
  document.getElementById("enr-field-neighborhood").value = enr.addressNeighborhood || "";
  document.getElementById("enr-field-city").value = enr.addressCity || "";
  document.getElementById("enr-field-state").value = enr.addressState || "";
  document.getElementById("enr-field-zip").value = enr.addressZip || "";
  document.getElementById("enr-field-school").value = enr.school || "";
  document.getElementById("enr-field-turno").value = enr.turno || "";
  document.getElementById("enr-field-course-value").value = enr.courseValue || "";
  document.getElementById("enr-field-arrival").value = enr.arrivalDate || "";
  document.getElementById("enr-field-class-start").value = enr.classStartDate || "";

  renderEnrollmentPassportBox(enr);

  const linkRow = document.getElementById("enr-link-row");
  if (enr.publicToken) {
    linkRow.style.display = "flex";
    document.getElementById("enr-public-link").value = buildPublicEnrollmentUrl(enr.publicToken);
  } else {
    linkRow.style.display = "none";
  }

  enrBtnDelete.style.display = "inline-block";
  enrollmentModalBackdrop.classList.add("open");
}
function closeEnrollmentModal() { enrollmentModalBackdrop.classList.remove("open"); }

/* ---- mensagens com o aluno (Área do Aluno) ---- */
async function refreshEnrUnread() {
  const { data, error } = await supabase.from("aluno_mensagens").select("enrollment_id").eq("autor", "aluno").eq("lida", false);
  if (error) { console.error("Erro ao carregar mensagens não lidas:", error); return; }
  enrUnread = {};
  (data || []).forEach(m => { enrUnread[m.enrollment_id] = (enrUnread[m.enrollment_id] || 0) + 1; });
  renderEnrollments();
}
function renderEnrollmentMessages(list) {
  const box = document.getElementById("enr-msg-thread");
  if (!list.length) { box.innerHTML = `<div class="muted-note">${escapeHtml(t("enr.msgEmpty"))}</div>`; return; }
  box.innerHTML = list.map(m => {
    const mine = m.autor === "equipe";
    const when = new Date(m.created_at).toLocaleString(undefined, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
    return `<div class="enr-msg${mine ? " mine" : ""}"><span class="enr-msg-author">${escapeHtml(mine ? (m.autor_nome || "—") : t("enr.msgStudent"))} · ${escapeHtml(when)}</span><span>${escapeHtml(m.texto)}</span></div>`;
  }).join("");
  box.scrollTop = box.scrollHeight;
}
async function loadEnrollmentMessages(enrId) {
  const { data, error } = await supabase.from("aluno_mensagens")
    .select("id, autor, autor_nome, texto, created_at").eq("enrollment_id", enrId).order("created_at", { ascending: true });
  if (error) { console.error("Erro ao carregar mensagens:", error); return []; }
  renderEnrollmentMessages(data || []);
  return data || [];
}
async function openEnrollmentMessages(enr) {
  document.getElementById("enr-msgs").style.display = "";
  document.getElementById("enr-msg-text").value = "";
  document.getElementById("enr-msg-thread").innerHTML = "";
  const list = await loadEnrollmentMessages(enr.id);
  if (list.some(m => m.autor === "aluno")) {
    const { error } = await supabase.from("aluno_mensagens").update({ lida: true }).eq("enrollment_id", enr.id).eq("autor", "aluno").eq("lida", false);
    if (!error && enrUnread[enr.id]) { delete enrUnread[enr.id]; renderEnrollments(); }
  }
}
document.getElementById("enr-msg-send").addEventListener("click", async () => {
  const enrId = document.getElementById("enr-id").value;
  const ta = document.getElementById("enr-msg-text");
  const texto = ta.value.trim();
  if (!enrId || !texto) return;
  const btn = document.getElementById("enr-msg-send");
  btn.disabled = true;
  const { error } = await supabase.from("aluno_mensagens").insert({ enrollment_id: enrId, autor: "equipe", autor_nome: session.name || "", texto });
  btn.disabled = false;
  if (error) { console.error("Erro ao enviar resposta:", error); alert(t("enr.msgError")); return; }
  ta.value = "";
  loadEnrollmentMessages(enrId);
});

document.getElementById("enrollment-modal-close").addEventListener("click", closeEnrollmentModal);
document.getElementById("enr-btn-cancel").addEventListener("click", closeEnrollmentModal);
enrollmentModalBackdrop.addEventListener("click", e => { if (e.target === enrollmentModalBackdrop) closeEnrollmentModal(); });

document.getElementById("enr-copy-link").addEventListener("click", async () => {
  const input = document.getElementById("enr-public-link");
  input.select();
  const btn = document.getElementById("enr-copy-link");
  try {
    await navigator.clipboard.writeText(input.value);
    const original = btn.textContent;
    btn.textContent = t("common.copied");
    setTimeout(() => { btn.textContent = original; }, 1500);
  } catch {
    /* clipboard indisponível — o campo já fica selecionado para copiar com Ctrl/Cmd+C */
  }
});

enrollmentForm.addEventListener("submit", async e => {
  e.preventDefault();
  const id = document.getElementById("enr-id").value;
  const enr = enrollments.find(x => x.id === id);
  if (!enr) return;

  const fileInput = document.getElementById("enr-field-passport-photo");
  const file = fileInput.files[0];
  if (file) {
    const path = await uploadPassportPhoto(file, enr.id);
    if (path) enr.passportPhotoPath = path;
  }

  Object.assign(enr, {
    name: document.getElementById("enr-field-name").value.trim(),
    status: document.getElementById("enr-field-status").value,
    phone: document.getElementById("enr-field-phone").value.trim(),
    email: document.getElementById("enr-field-email").value.trim(),
    emergencyPhone: document.getElementById("enr-field-emergency").value.trim(),
    cpf: document.getElementById("enr-field-cpf").value.trim(),
    birthDate: document.getElementById("enr-field-birth-date").value,
    passportNumber: document.getElementById("enr-field-passport-number").value.trim(),
    passportIssueDate: document.getElementById("enr-field-passport-issue").value,
    passportExpiryDate: document.getElementById("enr-field-passport-expiry").value,
    addressStreet: document.getElementById("enr-field-street").value.trim(),
    addressNumber: document.getElementById("enr-field-number").value.trim(),
    addressComplement: document.getElementById("enr-field-complement").value.trim(),
    addressNeighborhood: document.getElementById("enr-field-neighborhood").value.trim(),
    addressCity: document.getElementById("enr-field-city").value.trim(),
    addressState: document.getElementById("enr-field-state").value.trim(),
    addressZip: document.getElementById("enr-field-zip").value.trim(),
    school: document.getElementById("enr-field-school").value.trim(),
    turno: document.getElementById("enr-field-turno").value.trim(),
    courseValue: parseFloat(document.getElementById("enr-field-course-value").value) || 0,
    arrivalDate: document.getElementById("enr-field-arrival").value || null,
    classStartDate: document.getElementById("enr-field-class-start").value || null,
  });

  renderEnrollments();
  closeEnrollmentModal();
  await saveEnrollmentRemote(enr);
  await handleEnrollmentInfluencerCommission(enr);

  if (enr.email && !enr.studentUserId) {
    const result = await provisionStudentAccess(enr);
    if (result && result.password) {
      renderEnrollments();
      openStudentAccessModal(enr, result.password);
    }
  }
});

document.getElementById("enr-form-done").addEventListener("click", async () => {
  const enr = enrollments.find(x => x.id === document.getElementById("enr-id").value);
  if (!enr || enrFormFilled(enr)) return;
  enr.schoolFormFilledAt = new Date().toISOString();
  renderEnrollmentSteps(enr);
  renderEnrollments();
  const saved = await saveEnrollmentRemote(enr);
  if (!saved) { enr.schoolFormFilledAt = null; renderEnrollmentSteps(enr); renderEnrollments(); alert(t("enr.createError")); }
});

document.getElementById("enr-pending-done").addEventListener("click", async () => {
  const enr = enrollments.find(x => x.id === document.getElementById("enr-id").value);
  if (!enr) return;
  if (!enrFormFilled(enr)) return;
  /* com as duas etapas confirmadas (formulário preenchido + matrícula realizada), o status passa a Completo: dá para filtrar a lista por ele */
  const statusAntes = enr.status;
  enr.matriculaPendente = false;
  enr.status = "Completo";
  document.getElementById("enr-field-status").value = "Completo";
  renderEnrollmentSteps(enr);
  renderEnrollments();
  const saved = await saveEnrollmentRemote(enr);
  if (!saved) {
    enr.matriculaPendente = true; enr.status = statusAntes;
    document.getElementById("enr-field-status").value = statusAntes || "Aguardando aluno";
    renderEnrollmentSteps(enr); renderEnrollments(); alert(t("enr.createError"));
  }
});

enrBtnDelete.addEventListener("click", async () => {
  const id = document.getElementById("enr-id").value;
  if (!id) return;
  if (!confirm(t("enr.confirmDelete"))) return;
  enrollments = enrollments.filter(x => x.id !== id);
  renderEnrollments();
  closeEnrollmentModal();
  await deleteEnrollmentRemote(id);
});

/* ============================================================
   COLABORADORES — cadastro de novos funcionários, com link
   público (sem login) para o próprio colaborador preencher seus
   dados pessoais e enviar documentos. Mesmo padrão de Matrículas.
   ============================================================ */
function collaboratorFromDb(r) {
  return {
    id: r.id, managerId: r.manager_id,
    name: r.name, workEmail: r.work_email || "", roleTitle: r.role_title || "",
    department: r.department || "", startDate: r.start_date, contractType: r.contract_type || "",
    birthDate: r.birth_date, cpf: r.cpf || "", rg: r.rg || "",
    maritalStatus: r.marital_status || "", nationality: r.nationality || "",
    personalPhone: r.personal_phone || "", personalEmail: r.personal_email || "",
    emergencyName: r.emergency_name || "", emergencyRelationship: r.emergency_relationship || "", emergencyPhone: r.emergency_phone || "",
    addressStreet: r.address_street || "", addressNumber: r.address_number || "",
    addressComplement: r.address_complement || "", addressNeighborhood: r.address_neighborhood || "",
    addressCity: r.address_city || "", addressState: r.address_state || "", addressZip: r.address_zip || "",
    idDocumentPath: r.id_document_path || null, addressProofPath: r.address_proof_path || null,
    photoPath: r.photo_path || null, resumePath: r.resume_path || null, workCardPath: r.work_card_path || null,
    status: r.status, publicToken: r.public_token,
    createdAt: r.created_at ? new Date(r.created_at).getTime() : Date.now(),
  };
}
function collaboratorToDb(c) {
  return {
    id: c.id, manager_id: c.managerId || null,
    name: c.name, work_email: c.workEmail, role_title: c.roleTitle,
    department: c.department, start_date: c.startDate || null, contract_type: c.contractType,
    birth_date: c.birthDate || null, cpf: c.cpf, rg: c.rg,
    marital_status: c.maritalStatus, nationality: c.nationality,
    personal_phone: c.personalPhone, personal_email: c.personalEmail,
    emergency_name: c.emergencyName, emergency_relationship: c.emergencyRelationship, emergency_phone: c.emergencyPhone,
    address_street: c.addressStreet, address_number: c.addressNumber,
    address_complement: c.addressComplement, address_neighborhood: c.addressNeighborhood,
    address_city: c.addressCity, address_state: c.addressState, address_zip: c.addressZip,
    id_document_path: c.idDocumentPath, address_proof_path: c.addressProofPath,
    photo_path: c.photoPath, resume_path: c.resumePath, work_card_path: c.workCardPath,
    status: c.status,
  };
}

async function loadCollaborators() {
  const { data, error } = await supabase.from("collaborators").select("*").order("created_at", { ascending: false });
  if (error) { console.error("Erro ao carregar colaboradores:", error); return []; }
  return data.map(collaboratorFromDb);
}
async function saveCollaboratorRemote(c) {
  const { data, error } = await supabase.from("collaborators").upsert(collaboratorToDb(c)).select().single();
  if (error) { console.error("Erro ao salvar colaborador:", error); return null; }
  return collaboratorFromDb(data);
}
async function deleteCollaboratorRemote(id) {
  const { error } = await supabase.from("collaborators").delete().eq("id", id);
  if (error) console.error("Erro ao excluir colaborador:", error);
}

const COLLAB_DOC_FIELDS = [
  { key: "photoPath", input: "collab-field-photo", link: "collab-photo-view-link", slug: "foto-perfil" },
];

async function uploadCollaboratorDocument(file, collaboratorId, slug) {
  const ext = (file.name.split(".").pop() || "jpg").toLowerCase();
  const path = `${collaboratorId}/${slug}-${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from("collaborator-documents").upload(path, file, { upsert: true });
  if (error) { console.error("Erro ao enviar documento do colaborador:", error); return null; }
  return path;
}
async function getCollaboratorDocSignedUrl(path) {
  if (!path) return null;
  const { data, error } = await supabase.storage.from("collaborator-documents").createSignedUrl(path, 3600);
  if (error) { console.error("Erro ao gerar link do documento:", error); return null; }
  return data.signedUrl;
}

/* link único e fixo, igual para qualquer novo colaborador — não há
   mais um token por pessoa; quem preenche cria o próprio cadastro */
function buildCollaboratorSignupUrl() {
  return `${window.location.origin}${window.location.pathname.replace(/index\.html$/, "")}colaborador-publico.html`;
}

document.getElementById("btn-copy-collaborator-signup-link").addEventListener("click", async e => {
  const url = buildCollaboratorSignupUrl();
  const btn = e.currentTarget;
  const original = btn.textContent;
  try {
    await navigator.clipboard.writeText(url);
    btn.textContent = t("common.copied");
  } catch {
    prompt(t("common.copyLinkPrompt"), url);
  }
  setTimeout(() => { btn.textContent = original; }, 1500);
});

const COLLAB_STATUS_BADGE = {
  "Aguardando colaborador": "badge-warn",
  "Preenchido pelo colaborador": "badge-neutral",
  "Completo": "badge-good",
};

let collaborators = [];

/* ---- aviso do time (dashboard, linha única de configuração) ---- */
let teamAnnouncement = { message: "", updatedByName: "", updatedAt: null, recipients: ["todos"], readAt: null };

/* destinatários do aviso do time */
const ANNOUNCE_RECIPIENTS = [
  { key: "todos", label: "Todos" },
  { key: "consultores", label: "Consultores" },
  { key: "gerentes", label: "Gerentes" },
  { key: "mkt", label: "MKT" },
  { key: "time_brasil", label: "Time Brasil" },
  { key: "time_latino", label: "Time Latino" },
];
function announcementRecipientsLabel(list) {
  return (list || ["todos"]).map(k => (ANNOUNCE_RECIPIENTS.find(r => r.key === k) || { label: k }).label).join(", ");
}
/* o aviso é para a pessoa logada? (ADM sempre vê; os demais conforme função e time) */
function announcementTargetsMe(a) {
  if (!session) return false;
  if (session.role === "ADM") return true;
  const r = a.recipients && a.recipients.length ? a.recipients : ["todos"];
  if (r.includes("todos")) return true;
  if (session.role === "Consultor" && r.includes("consultores")) return true;
  if (session.role === "Gerente" && r.includes("gerentes")) return true;
  if (session.role === "MKT" && r.includes("mkt")) return true;
  const me = users.find(u => u.id === session.id);
  const team = me && me.team_id ? teams.find(tm => tm.id === me.team_id) : null;
  if (team) {
    const n = team.name.toLowerCase();
    if (n.includes("brasil") && r.includes("time_brasil")) return true;
    if (n.includes("latino") && r.includes("time_latino")) return true;
  }
  return false;
}

async function loadTeamAnnouncement() {
  const empty = { message: "", updatedByName: "", updatedAt: null, recipients: ["todos"], readAt: null };
  const { data, error } = await supabase.from("team_announcements").select("*").eq("id", 1).single();
  if (error || !data) return empty;
  let readAt = null;
  if (session) {
    const { data: rd } = await supabase.from("team_announcement_reads").select("read_at").eq("user_id", session.id).maybeSingle();
    if (rd && rd.read_at) readAt = new Date(rd.read_at).getTime();
  }
  return {
    message: data.message || "",
    updatedByName: data.updated_by_name || "",
    updatedAt: data.updated_at ? new Date(data.updated_at).getTime() : null,
    recipients: data.recipients && data.recipients.length ? data.recipients : ["todos"],
    readAt,
  };
}
async function updateTeamAnnouncementRemote(message, recipients) {
  const { data, error } = await supabase.from("team_announcements")
    .update({ message, recipients, updated_by_name: session.name || "" })
    .eq("id", 1).select().single();
  if (error) { console.error("Erro ao salvar aviso do time:", error); return false; }
  if (data && data.updated_at) teamAnnouncement.updatedAt = new Date(data.updated_at).getTime();
  return true;
}

/* popup de aviso: aparece na primeira entrada depois de cada envio */
function showTeamAnnouncementPopup() {
  const a = teamAnnouncement;
  if (!session || viewAs.active || session.role === "ADM" || !a.message || !announcementTargetsMe(a)) return;
  if (a.readAt && a.updatedAt && a.readAt >= a.updatedAt) return;
  const box = document.createElement("div");
  box.className = "modal-backdrop open tm-popup-backdrop";
  const when = a.updatedAt ? new Date(a.updatedAt).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
  box.innerHTML = `
    <div class="modal tm-popup">
      <div class="tm-popup-icon">📢</div>
      <h2>Aviso do time</h2>
      <p class="tm-popup-text">${escapeHtml(a.message)}</p>
      <p class="tm-popup-meta">${escapeHtml(a.updatedByName || "ADM")}${when ? " · " + when : ""}</p>
      <button type="button" class="btn btn-primary" id="tm-popup-ok">Entendi</button>
    </div>`;
  document.body.appendChild(box);
  box.querySelector("#tm-popup-ok").addEventListener("click", async () => {
    box.remove();
    a.readAt = Date.now();
    const { error } = await supabase.rpc("team_announcement_mark_read");
    if (error) console.error("Erro ao registrar leitura do aviso:", error);
  });
}

/* ---- agenda do dashboard (tarefas, reuniões, avisos) ---- */
let agendaItems = [];

function agendaItemFromDb(r) {
  return {
    id: r.id, title: r.title, type: r.type, itemDate: r.item_date, itemTime: r.item_time,
    endTime: r.end_time || null, tz: r.tz || "America/Sao_Paulo", location: r.location || "", leadId: r.lead_id || null,
    status: r.status || "agendada", participantIds: r.participant_ids || [],
    consultorId: r.consultor_id, notes: r.notes || "", done: r.done,
    googleEventId: r.google_event_id, createdBy: r.created_by,
    bookingToken: r.booking_token || null, bookedByClient: !!r.booked_by_client,
    clientName: r.client_name || "", clientEmail: r.client_email || "", clientPhone: r.client_phone || "",
    bookingEvent: r.booking_event || null, bookingSeenAt: r.booking_seen_at || null,
    createdAt: r.created_at ? new Date(r.created_at).getTime() : Date.now(),
  };
}
function agendaItemToDb(a) {
  return {
    id: a.id, title: a.title, type: a.type, item_date: a.itemDate, item_time: a.itemTime,
    end_time: a.endTime || null, tz: a.tz || "America/Sao_Paulo", location: a.location || "", lead_id: a.leadId || null,
    status: a.status || "agendada", participant_ids: a.participantIds || [],
    consultor_id: a.consultorId || null, notes: a.notes || "", done: !!a.done,
    google_event_id: a.googleEventId || null, created_by: a.createdBy || null,
  };
}
async function loadAgendaItems() {
  const { data, error } = await supabase.from("agenda_items").select("*").order("item_date", { ascending: true });
  if (error) { console.error("Erro ao carregar agenda:", error); return []; }
  return data.map(agendaItemFromDb);
}
/* item novo = insert; item existente = update (assim ADM/Gerente editam o item de
   outra pessoa sem trocar o criador) */
async function saveAgendaItemRemote(a) {
  const row = agendaItemToDb(a);
  const isNew = !agendaItems.some(x => x.id === a.id);
  const q = isNew
    ? supabase.from("agenda_items").insert(row)
    : supabase.from("agenda_items").update({ ...row, id: undefined, created_by: undefined }).eq("id", a.id);
  const { data, error } = await q.select().single();
  if (error) { console.error("Erro ao salvar item da agenda:", error); return null; }
  return agendaItemFromDb(data);
}
async function deleteAgendaItemRemote(id) {
  const { error } = await supabase.from("agenda_items").delete().eq("id", id);
  if (error) console.error("Erro ao excluir item da agenda:", error);
}

function getFilteredCollaborators() {
  const status = document.getElementById("collab-filter-status").value;
  return collaborators.filter(c => !status || c.status === status);
}

function renderCollaborators() {
  const filtered = getFilteredCollaborators().slice().sort((a, b) => b.createdAt - a.createdAt);
  const tbody = document.getElementById("collaborators-tbody");
  tbody.innerHTML = "";
  document.getElementById("collaborators-empty").style.display = filtered.length === 0 ? "block" : "none";
  filtered.forEach(c => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td class="cell-primary">${escapeHtml(c.name || "—")}</td>
      <td class="cell-muted">${escapeHtml(c.roleTitle || "—")}</td>
      <td class="cell-muted">${escapeHtml(c.department || "—")}</td>
      <td><span class="badge ${COLLAB_STATUS_BADGE[c.status] || "badge-neutral"}">${escapeHtml(statusLabel(c.status))}</span></td>
      <td class="cell-actions">›</td>
    `;
    tr.addEventListener("click", () => openCollaboratorModal(c.id));
    tbody.appendChild(tr);
  });
  renderCollaboratorsDashboard();
}

function renderCollaboratorsDashboard() {
  document.getElementById("collab-stat-total").textContent = collaborators.length;
  document.getElementById("collab-stat-waiting").textContent = collaborators.filter(c => c.status === "Aguardando colaborador").length;
  document.getElementById("collab-stat-filled").textContent = collaborators.filter(c => c.status === "Preenchido pelo colaborador").length;
  document.getElementById("collab-stat-complete").textContent = collaborators.filter(c => c.status === "Completo").length;
}

document.getElementById("collab-filter-status").addEventListener("change", renderCollaborators);
document.getElementById("collab-filter-clear").addEventListener("click", () => {
  document.getElementById("collab-filter-status").value = "";
  renderCollaborators();
});

/* ---- modal: colaborador (criar/editar em um único formulário) ---- */
const collaboratorModalBackdrop = document.getElementById("collaborator-modal-backdrop");
const collaboratorForm = document.getElementById("collaborator-form");
const collabBtnDelete = document.getElementById("collab-btn-delete");

function renderCollaboratorManagerOptions() {
  const sel = document.getElementById("collab-field-manager");
  const current = sel.value;
  const managers = users.filter(u => (u.role === "ADM" || u.role === "Gerente") && u.active !== false).slice().sort((a, b) => a.name.localeCompare(b.name));
  sel.innerHTML = `<option value="">${t("team.noManagerSet")}</option>` + managers.map(u => `<option value="${u.id}">${escapeHtml(u.name)}</option>`).join("");
  sel.value = current;
}

function openCollaboratorModal(id) {
  collaboratorForm.reset();
  renderCollaboratorManagerOptions();
  COLLAB_DOC_FIELDS.forEach(f => { document.getElementById(f.link).style.display = "none"; });

  if (id) {
    const c = collaborators.find(x => x.id === id);
    if (!c) return;
    document.getElementById("collaborator-modal-title").textContent = c.name || t("team.collaborator");
    document.getElementById("collab-id").value = c.id;
    document.getElementById("collab-field-name").value = c.name || "";
    document.getElementById("collab-field-status").value = c.status || "Aguardando colaborador";
    document.getElementById("collab-field-work-email").value = c.workEmail || "";
    document.getElementById("collab-field-role-title").value = c.roleTitle || "";
    document.getElementById("collab-field-department").value = c.department || "";
    document.getElementById("collab-field-contract-type").value = c.contractType || "";
    document.getElementById("collab-field-start-date").value = c.startDate || "";
    document.getElementById("collab-field-manager").value = c.managerId || "";
    document.getElementById("collab-field-birth-date").value = c.birthDate || "";
    document.getElementById("collab-field-nationality").value = c.nationality || "";
    document.getElementById("collab-field-cpf").value = c.cpf || "";
    document.getElementById("collab-field-rg").value = c.rg || "";
    document.getElementById("collab-field-marital-status").value = c.maritalStatus || "";
    document.getElementById("collab-field-personal-phone").value = c.personalPhone || "";
    document.getElementById("collab-field-personal-email").value = c.personalEmail || "";
    document.getElementById("collab-field-street").value = c.addressStreet || "";
    document.getElementById("collab-field-number").value = c.addressNumber || "";
    document.getElementById("collab-field-complement").value = c.addressComplement || "";
    document.getElementById("collab-field-neighborhood").value = c.addressNeighborhood || "";
    document.getElementById("collab-field-city").value = c.addressCity || "";
    document.getElementById("collab-field-state").value = c.addressState || "";
    document.getElementById("collab-field-zip").value = c.addressZip || "";
    document.getElementById("collab-field-emergency-name").value = c.emergencyName || "";
    document.getElementById("collab-field-emergency-relationship").value = c.emergencyRelationship || "";
    document.getElementById("collab-field-emergency-phone").value = c.emergencyPhone || "";
    collabBtnDelete.style.display = "inline-block";

    COLLAB_DOC_FIELDS.forEach(f => {
      if (!c[f.key]) return;
      getCollaboratorDocSignedUrl(c[f.key]).then(url => {
        if (!url) return;
        const link = document.getElementById(f.link);
        link.href = url;
        link.style.display = "inline";
      });
    });
  } else {
    document.getElementById("collaborator-modal-title").textContent = t("team.newTitle");
    document.getElementById("collab-id").value = "";
    document.getElementById("collab-field-status").value = "Aguardando colaborador";
    collabBtnDelete.style.display = "none";
  }

  collaboratorModalBackdrop.classList.add("open");
  document.getElementById("collab-field-name").focus();
}
function closeCollaboratorModal() { collaboratorModalBackdrop.classList.remove("open"); }

document.getElementById("btn-new-collaborator").addEventListener("click", () => openCollaboratorModal(null));
document.getElementById("collaborator-modal-close").addEventListener("click", closeCollaboratorModal);
document.getElementById("collab-btn-cancel").addEventListener("click", closeCollaboratorModal);
collaboratorModalBackdrop.addEventListener("click", e => { if (e.target === collaboratorModalBackdrop) closeCollaboratorModal(); });

collaboratorForm.addEventListener("submit", async e => {
  e.preventDefault();
  const id = document.getElementById("collab-id").value;
  const isNew = !id;
  const collabId = id || uid();

  const data = {
    id: collabId,
    name: document.getElementById("collab-field-name").value.trim(),
    status: document.getElementById("collab-field-status").value,
    workEmail: document.getElementById("collab-field-work-email").value.trim(),
    roleTitle: document.getElementById("collab-field-role-title").value.trim(),
    department: document.getElementById("collab-field-department").value.trim(),
    contractType: document.getElementById("collab-field-contract-type").value,
    startDate: document.getElementById("collab-field-start-date").value || null,
    managerId: document.getElementById("collab-field-manager").value || null,
    birthDate: document.getElementById("collab-field-birth-date").value || null,
    nationality: document.getElementById("collab-field-nationality").value.trim(),
    cpf: document.getElementById("collab-field-cpf").value.trim(),
    rg: document.getElementById("collab-field-rg").value.trim(),
    maritalStatus: document.getElementById("collab-field-marital-status").value,
    personalPhone: document.getElementById("collab-field-personal-phone").value.trim(),
    personalEmail: document.getElementById("collab-field-personal-email").value.trim(),
    addressStreet: document.getElementById("collab-field-street").value.trim(),
    addressNumber: document.getElementById("collab-field-number").value.trim(),
    addressComplement: document.getElementById("collab-field-complement").value.trim(),
    addressNeighborhood: document.getElementById("collab-field-neighborhood").value.trim(),
    addressCity: document.getElementById("collab-field-city").value.trim(),
    addressState: document.getElementById("collab-field-state").value.trim(),
    addressZip: document.getElementById("collab-field-zip").value.trim(),
    emergencyName: document.getElementById("collab-field-emergency-name").value.trim(),
    emergencyRelationship: document.getElementById("collab-field-emergency-relationship").value.trim(),
    emergencyPhone: document.getElementById("collab-field-emergency-phone").value.trim(),
  };

  const existing = isNew ? null : collaborators.find(x => x.id === id);
  const merged = existing ? Object.assign(existing, data) : data;

  for (const f of COLLAB_DOC_FIELDS) {
    const file = document.getElementById(f.input).files[0];
    if (!file) continue;
    const path = await uploadCollaboratorDocument(file, collabId, f.slug);
    if (path) merged[f.key] = path;
  }

  const saved = await saveCollaboratorRemote(merged);
  if (!saved) { alert(t("team.saveError")); return; }

  if (existing) Object.assign(existing, saved);
  else collaborators.push(saved);

  renderCollaborators();
  closeCollaboratorModal();
});

collabBtnDelete.addEventListener("click", async () => {
  const id = document.getElementById("collab-id").value;
  if (!id || !confirm(t("team.confirmDelete"))) return;
  collaborators = collaborators.filter(x => x.id !== id);
  renderCollaborators();
  closeCollaboratorModal();
  await deleteCollaboratorRemote(id);
});

/* ============================================================
   FORMULÁRIOS — construtor simples de formulários públicos. Cada
   envio cria um lead automaticamente: campos especiais (nome/
   e-mail/telefone/origem) alimentam as colunas do lead; qualquer
   outro campo extra vira uma linha em leads.notes. O envio em si
   roda todo no banco (RPC security definer), sem passar por aqui.
   ============================================================ */
const FORM_FIELD_TYPES = [
  { value: "name", label: () => t("forms.fieldTypeName") },
  { value: "email", label: () => t("forms.fieldTypeEmail") },
  { value: "phone_br", label: () => t("forms.fieldTypePhone") },
  { value: "source", label: () => t("forms.fieldTypeSource") },
  { value: "boolean", label: () => t("forms.fieldTypeBoolean") },
  { value: "date", label: () => t("forms.fieldTypeDate") },
  { value: "text", label: () => t("forms.fieldTypeTextShort") },
  { value: "textarea", label: () => t("forms.fieldTypeTextLong") },
  { value: "select", label: () => t("forms.fieldTypeSelect") },
];

let forms = [];
let formSubmissions = [];

function formFromDb(r) {
  return {
    id: r.id, title: r.title || t("forms.newTitle"), subtitle: r.subtitle || "",
    slug: r.slug, fields: Array.isArray(r.fields) ? r.fields : [], active: r.active !== false,
    ownerId: r.owner_user_id || null,
    createdAt: r.created_at ? new Date(r.created_at).getTime() : Date.now(),
  };
}
function formToDb(f) {
  return {
    id: f.id, title: f.title, subtitle: f.subtitle, slug: f.slug,
    fields: f.fields, active: f.active, owner_user_id: f.ownerId || null, updated_at: new Date().toISOString(),
  };
}

async function loadForms() {
  const { data, error } = await supabase.from("forms").select("*").order("created_at", { ascending: false });
  if (error) { console.error("Erro ao carregar formulários:", error); return []; }
  /* influenciador só vê o(s) formulário(s) em que ele é o responsável (o banco já filtra; isto cobre o "ver como") */
  const mine = session && session.role === "Influencer" ? data.filter(r => r.owner_user_id === session.id) : data;
  return mine.map(formFromDb);
}
function formSubmissionFromDb(r) {
  return {
    id: r.id, formId: r.form_id, answers: r.answers || {}, leadId: r.lead_id, tracking: r.tracking || null,
    createdAt: r.created_at ? new Date(r.created_at).getTime() : Date.now(),
  };
}
async function loadFormSubmissions() {
  const { data, error } = await supabase.from("form_submissions").select("*").order("created_at", { ascending: false });
  if (error) { console.error("Erro ao carregar respostas de formulários:", error); return []; }
  let ids = null;
  if (session && session.role === "Influencer") {
    const r = await supabase.from("forms").select("id").eq("owner_user_id", session.id);
    ids = new Set((r.data || []).map(x => x.id));
  }
  return data.filter(r => !ids || ids.has(r.form_id)).map(formSubmissionFromDb);
}
async function markSubmissionLeadRemote(submissionId, leadId) {
  const { error } = await supabase.from("form_submissions").update({ lead_id: leadId }).eq("id", submissionId);
  if (error) console.error("Erro ao vincular lead à resposta:", error);
}
async function deleteFormSubmissionsRemote(ids) {
  const { error } = await supabase.from("form_submissions").delete().in("id", ids);
  if (error) console.error("Erro ao excluir respostas de formulário:", error);
}
async function saveFormRemote(f) {
  const { data, error } = await supabase.from("forms").upsert(formToDb(f)).select().single();
  if (error) { console.error("Erro ao salvar formulário:", error); return null; }
  return formFromDb(data);
}
async function deleteFormRemote(id) {
  const { error } = await supabase.from("forms").delete().eq("id", id);
  if (error) console.error("Erro ao excluir formulário:", error);
}

function slugify(text) {
  return (text || "")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "formulario";
}
function uniqueFormSlug(base) {
  let slug = base, i = 2;
  while (forms.some(f => f.slug === slug)) { slug = `${base}-${i}`; i++; }
  return slug;
}
function buildFormPublicUrl(slug) {
  return `${window.location.origin}/formulario-publico.html?f=${encodeURIComponent(slug)}`;
}
function canManageForms() {
  return !!(session && ["ADM", "Gerente", "MKT"].includes(session.role));
}

function formSubmissionCount(formId) {
  return formSubmissions.filter(s => s.formId === formId).length;
}

function renderFormsList() {
  document.getElementById("btn-new-form").style.display = canManageForms() ? "" : "none";
  const tbody = document.getElementById("forms-tbody");
  tbody.innerHTML = "";
  document.getElementById("forms-empty").style.display = forms.length === 0 ? "block" : "none";
  forms.slice().sort((a, b) => b.createdAt - a.createdAt).forEach(f => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td class="cell-primary">${escapeHtml(f.title)}</td>
      <td class="cell-muted">${escapeHtml(f.subtitle || "—")}</td>
      <td class="cell-muted">${f.fields.length}</td>
      <td><button type="button" class="btn btn-ghost btn-sm" data-act="responses">${t("forms.responses")} (${formSubmissionCount(f.id)})</button></td>
      <td class="cell-actions">
        <div class="cell-actions-row">
          <button type="button" class="cell-act-btn act-link" data-act="copy" title="${t("common.copyLink")}">${CELL_LINK_ICON_SVG}<span class="lbl">${t("common.copyLink")}</span></button>
          <button type="button" class="cell-act-btn act-dup" data-act="duplicate" title="${t("forms.duplicate")}" style="${canManageForms() ? "" : "display:none;"}">${CELL_DUPLICATE_ICON_SVG}<span class="lbl">${t("common.duplicate")}</span></button>
          <span>›</span>
        </div>
      </td>
    `;
    tr.addEventListener("click", () => openFormModal(f.id));
    tr.querySelector('[data-act="copy"]').addEventListener("click", e => {
      e.stopPropagation();
      navigator.clipboard.writeText(buildFormPublicUrl(f.slug));
      const btn = e.currentTarget;
      btn.classList.add("copied");
      const lbl = btn.querySelector(".lbl"), before = lbl.textContent;
      lbl.textContent = t("common.copied");
      setTimeout(() => { btn.classList.remove("copied"); lbl.textContent = before; }, 1500);
    });
    tr.querySelector('[data-act="duplicate"]').addEventListener("click", e => {
      e.stopPropagation();
      duplicateForm(f.id);
    });
    tr.querySelector('[data-act="responses"]').addEventListener("click", e => {
      e.stopPropagation();
      openFormResponses(f.id);
    });
    tbody.appendChild(tr);
  });
}

async function duplicateForm(id) {
  const original = forms.find(f => f.id === id);
  if (!original) return;
  const title = `${original.title} (${t("common.copySuffix")})`;
  const data = {
    id: uid(),
    title,
    subtitle: original.subtitle || "",
    slug: uniqueFormSlug(slugify(title)),
    fields: original.fields.map(f => ({ ...f, options: f.options ? [...f.options] : [] })),
    active: true,
  };
  const saved = await saveFormRemote(data);
  if (!saved) { alert(t("forms.saveError")); return; }
  forms.push(saved);
  renderFormsList();
}

/* ---- construtor de campos, dentro do modal do formulário ---- */
let formBuilderFields = [];
let formBuilderFieldSeq = 0;
let formBuilderReadOnly = false;

function newFormFieldId() {
  formBuilderFieldSeq++;
  return `campo_${Date.now().toString(36)}${formBuilderFieldSeq}`;
}

/* opções de uma pergunta "lista": sem vazias nem repetidas (ignora maiúsculas) */
function cleanFormOptions(f) {
  const seen = new Set();
  return (f.options || []).map(o => String(o).trim()).filter(o => {
    const k = o.toLowerCase();
    if (!o || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
function formOptionsEditor(f, dis) {
  return `<div class="ff-opts">
    <span class="ff-opts-title">${escapeHtml(t("forms.optionsTitle"))}</span>
    ${(f.options || []).map((o, oi) => `<div class="ff-opt-row"><span class="ff-opt-n">${oi + 1}</span>
      <input type="text" class="ff-opt" ${dis} maxlength="100" data-oi="${oi}" placeholder="${escapeHtml(t("forms.optionPlaceholder"))}" value="${escapeHtml(o)}">
      ${dis ? "" : `<button type="button" class="btn-icon ff-opt-del" data-oi="${oi}" title="${escapeHtml(t("forms.removeOption"))}" aria-label="${escapeHtml(t("forms.removeOption"))}">&times;</button>`}</div>`).join("")}
    ${dis ? "" : `<div class="ff-opts-foot"><button type="button" class="btn btn-ghost btn-sm ff-opt-add">+ ${escapeHtml(t("forms.addOption"))}</button><small class="muted-note">${escapeHtml(t("forms.optionsHint"))}</small></div>`}
  </div>`;
}

function renderFormBuilderFields() {
  const container = document.getElementById("form-builder-fields");
  const dis = formBuilderReadOnly ? "disabled" : "";
  /* uma pergunta de lista sempre mostra pelo menos uma linha de opção para preencher */
  if (!formBuilderReadOnly) formBuilderFields.forEach(f => { if (f.type === "select" && !(f.options || []).length) f.options = [""]; });
  container.innerHTML = formBuilderFields.map((f, i) => `
    <div class="form-field-row" data-index="${i}">
      <div class="form-field-row-main">
        <input type="text" class="ff-label" ${dis} placeholder="${t("forms.questionPlaceholder")}" value="${escapeHtml(f.label || "")}">
        <select class="ff-type" ${dis}>
          ${FORM_FIELD_TYPES.map(ft => `<option value="${ft.value}" ${f.type === ft.value ? "selected" : ""}>${escapeHtml(ft.label())}</option>`).join("")}
        </select>
      </div>
      <div class="form-field-row-sub">
        ${formBuilderReadOnly ? "" : `<span class="ff-drag" title="${escapeHtml(t("forms.dragToReorder"))}" aria-hidden="true">⠿</span>`}
        <label class="checkbox-label"><input type="checkbox" class="ff-required" ${dis} ${f.required ? "checked" : ""}><span>${t("forms.required")}</span></label>
        ${formBuilderReadOnly ? "" : `<span class="ff-move"><button type="button" class="btn-icon ff-up" ${i === 0 ? "disabled" : ""} title="${escapeHtml(t("forms.moveUp"))}" aria-label="${escapeHtml(t("forms.moveUp"))}">▲</button><button type="button" class="btn-icon ff-down" ${i === formBuilderFields.length - 1 ? "disabled" : ""} title="${escapeHtml(t("forms.moveDown"))}" aria-label="${escapeHtml(t("forms.moveDown"))}">▼</button></span>
        <button type="button" class="btn-icon ff-delete" title="${t("forms.deleteField")}">&times;</button>`}
      </div>
      ${f.type === "select" ? formOptionsEditor(f, dis) : ""}
    </div>`).join("");
}
function focusFormOption(rowIndex, optionIndex) {
  const el = document.querySelector(`#form-builder-fields .form-field-row[data-index="${rowIndex}"] .ff-opt[data-oi="${optionIndex}"]`);
  if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
}

document.getElementById("form-builder-fields").addEventListener("input", e => {
  const row = e.target.closest(".form-field-row");
  if (!row) return;
  const i = parseInt(row.dataset.index, 10);
  if (e.target.classList.contains("ff-label")) formBuilderFields[i].label = e.target.value;
  if (e.target.classList.contains("ff-opt")) formBuilderFields[i].options[parseInt(e.target.dataset.oi, 10)] = e.target.value;
});
/* Enter na opção cria a próxima (e não envia o formulário) */
document.getElementById("form-builder-fields").addEventListener("keydown", e => {
  if (e.key !== "Enter" || !e.target.classList.contains("ff-opt")) return;
  e.preventDefault();
  const i = parseInt(e.target.closest(".form-field-row").dataset.index, 10), oi = parseInt(e.target.dataset.oi, 10);
  formBuilderFields[i].options.splice(oi + 1, 0, "");
  renderFormBuilderFields();
  focusFormOption(i, oi + 1);
});
/* colar uma lista (uma opção por linha, ou separadas por vírgula, ponto e vírgula ou tab) cria uma opção para cada item */
document.getElementById("form-builder-fields").addEventListener("paste", e => {
  const input = e.target.closest(".ff-opt");
  if (!input) return;
  const parts = ((e.clipboardData || window.clipboardData).getData("text") || "").split(/[\n\r\t;,]+/).map(x => x.trim()).filter(Boolean);
  if (parts.length < 2) return;
  e.preventDefault();
  const i = parseInt(input.closest(".form-field-row").dataset.index, 10), oi = parseInt(input.dataset.oi, 10);
  const opts = formBuilderFields[i].options;
  if (!input.value.trim()) opts.splice(oi, 1, ...parts); else opts.splice(oi + 1, 0, ...parts);
  renderFormBuilderFields();
  focusFormOption(i, (input.value.trim() ? oi + 1 : oi) + parts.length - 1);
});
document.getElementById("form-builder-fields").addEventListener("change", e => {
  const row = e.target.closest(".form-field-row");
  if (!row) return;
  const i = parseInt(row.dataset.index, 10);
  if (e.target.classList.contains("ff-type")) {
    formBuilderFields[i].type = e.target.value;
    renderFormBuilderFields();
    if (e.target.value === "select") focusFormOption(i, 0);
  }
  if (e.target.classList.contains("ff-required")) formBuilderFields[i].required = e.target.checked;
});
document.getElementById("form-builder-fields").addEventListener("click", e => {
  const optRow = e.target.closest(".form-field-row");
  const mover = e.target.closest(".ff-up, .ff-down");
  if (optRow && mover && !mover.disabled) {
    const i = parseInt(optRow.dataset.index, 10), to = mover.classList.contains("ff-up") ? i - 1 : i + 1;
    if (to >= 0 && to < formBuilderFields.length) {
      [formBuilderFields[i], formBuilderFields[to]] = [formBuilderFields[to], formBuilderFields[i]];
      renderFormBuilderFields();
      const again = document.querySelector(`#form-builder-fields .form-field-row[data-index="${to}"] .${mover.classList.contains("ff-up") ? "ff-up" : "ff-down"}`);
      if (again && !again.disabled) again.focus();
    }
    return;
  }
  if (optRow && e.target.closest(".ff-opt-add")) {
    const i = parseInt(optRow.dataset.index, 10), opts = formBuilderFields[i].options;
    opts.push("");
    renderFormBuilderFields();
    focusFormOption(i, opts.length - 1);
    return;
  }
  if (optRow && e.target.closest(".ff-opt-del")) {
    const i = parseInt(optRow.dataset.index, 10);
    formBuilderFields[i].options.splice(parseInt(e.target.closest(".ff-opt-del").dataset.oi, 10), 1);
    renderFormBuilderFields();
    return;
  }
  const btn = e.target.closest(".ff-delete");
  if (!btn) return;
  const i = parseInt(btn.closest(".form-field-row").dataset.index, 10);
  formBuilderFields.splice(i, 1);
  renderFormBuilderFields();
});
document.getElementById("form-btn-add-field").addEventListener("click", () => {
  formBuilderFields.push({ id: newFormFieldId(), label: "", type: "text", required: false, options: [] });
  renderFormBuilderFields();
  const rows = document.querySelectorAll("#form-builder-fields .form-field-row");
  const last = rows[rows.length - 1];
  if (last) { last.scrollIntoView({ block: "nearest", behavior: "smooth" }); const input = last.querySelector(".ff-label"); if (input) input.focus(); }
});

/* arrastar as perguntas pela alça ⠿ para mudar a ordem (a linha só fica arrastável enquanto o mouse está na alça,
   para não atrapalhar a seleção de texto nos campos) */
let formDragIndex = null;
function formDropTarget(e) {
  const rows = [...document.querySelectorAll("#form-builder-fields .form-field-row")];
  for (const row of rows) {
    const r = row.getBoundingClientRect();
    if (e.clientY < r.top + r.height / 2) return { row, before: true };
  }
  return rows.length ? { row: rows[rows.length - 1], before: false } : null;
}
function formClearDrop() {
  document.querySelectorAll("#form-builder-fields .drop-before, #form-builder-fields .drop-after, #form-builder-fields .dragging").forEach(r => r.classList.remove("drop-before", "drop-after", "dragging"));
}
document.addEventListener("mousedown", e => {
  const h = e.target.closest && e.target.closest(".ff-drag");
  if (h) h.closest(".form-field-row").draggable = true;
});
document.addEventListener("mouseup", () => document.querySelectorAll("#form-builder-fields .form-field-row[draggable]").forEach(r => { if (formDragIndex === null) r.removeAttribute("draggable"); }));
document.addEventListener("dragstart", e => {
  const row = e.target.closest && e.target.closest("#form-builder-fields .form-field-row");
  if (!row || formBuilderReadOnly) return;
  formDragIndex = parseInt(row.dataset.index, 10);
  e.dataTransfer.effectAllowed = "move";
  try { e.dataTransfer.setData("text/plain", String(formDragIndex)); } catch (err) { /* alguns navegadores exigem dado */ }
  requestAnimationFrame(() => row.classList.add("dragging"));
});
document.addEventListener("dragover", e => {
  if (formDragIndex === null || !e.target.closest || !e.target.closest("#form-builder-fields")) return;
  e.preventDefault();
  formClearDrop();
  const dragRow = document.querySelector(`#form-builder-fields .form-field-row[data-index="${formDragIndex}"]`);
  if (dragRow) dragRow.classList.add("dragging");
  const target = formDropTarget(e);
  if (target) target.row.classList.add(target.before ? "drop-before" : "drop-after");
});
document.addEventListener("drop", e => {
  if (formDragIndex === null || !e.target.closest || !e.target.closest("#form-builder-fields")) return;
  e.preventDefault();
  const target = formDropTarget(e), from = formDragIndex;
  formDragIndex = null;
  if (!target) return;
  let to = parseInt(target.row.dataset.index, 10) + (target.before ? 0 : 1);
  const [moved] = formBuilderFields.splice(from, 1);
  if (from < to) to -= 1;
  formBuilderFields.splice(to, 0, moved);
  renderFormBuilderFields();
});
document.addEventListener("dragend", () => {
  formDragIndex = null;
  formClearDrop();
  document.querySelectorAll("#form-builder-fields .form-field-row[draggable]").forEach(r => r.removeAttribute("draggable"));
});

/* ---- modal do formulário (criar/editar) ---- */
const formModalBackdrop = document.getElementById("form-modal-backdrop");
const formBuilderForm = document.getElementById("form-builder-form");
const formBtnDelete = document.getElementById("form-btn-delete");
const formBtnCopyLink = document.getElementById("form-btn-copy-link");
const formBtnCopyLinkMeta = document.getElementById("form-btn-copy-link-meta");
let formModalSlug = "";

function fillFormOwnerSelect(current) {
  const sel = document.getElementById("form-field-owner");
  const wrap = document.getElementById("form-owner-wrap");
  if (!sel || !wrap) return;
  wrap.style.display = canManageForms() ? "" : "none";
  const infl = (typeof users !== "undefined" ? users : []).filter(u => u.role === "Influencer" && (u.active !== false || u.id === current));
  sel.innerHTML = `<option value="">— Nenhum (só a equipe vê) —</option>` + infl.map(u => `<option value="${escapeHtml(u.id)}">${escapeHtml(u.name)}</option>`).join("");
  sel.value = current || "";
  sel.disabled = formBuilderReadOnly;
}
function openFormModal(id) {
  formBuilderForm.reset();
  const existing = id ? forms.find(f => f.id === id) : null;
  formBuilderReadOnly = !canManageForms();

  if (existing) {
    document.getElementById("form-modal-title").textContent = existing.title;
    document.getElementById("form-id").value = existing.id;
    document.getElementById("form-field-title").value = existing.title;
    document.getElementById("form-field-subtitle").value = existing.subtitle;
    formBuilderFields = existing.fields.map(f => ({ ...f, options: f.options || [] }));
    formModalSlug = existing.slug;
    fillFormOwnerSelect(existing.ownerId);
    formBtnDelete.style.display = formBuilderReadOnly ? "none" : "inline-block";
    formBtnCopyLink.style.display = "inline-block";
    formBtnCopyLinkMeta.style.display = "inline-block";
  } else {
    document.getElementById("form-modal-title").textContent = t("forms.newTitle");
    document.getElementById("form-id").value = "";
    formBuilderFields = [];
    formModalSlug = "";
    fillFormOwnerSelect("");
    formBtnDelete.style.display = "none";
    formBtnCopyLink.style.display = "none";
    formBtnCopyLinkMeta.style.display = "none";
  }
  renderFormBuilderFields();

  document.getElementById("form-field-title").disabled = formBuilderReadOnly;
  document.getElementById("form-field-subtitle").disabled = formBuilderReadOnly;
  document.getElementById("form-btn-add-field").style.display = formBuilderReadOnly ? "none" : "";
  formBuilderForm.querySelector('button[type="submit"]').style.display = formBuilderReadOnly ? "none" : "";

  formModalBackdrop.classList.add("open");
  if (!formBuilderReadOnly) document.getElementById("form-field-title").focus();
}
function closeFormModal() { formModalBackdrop.classList.remove("open"); }

document.getElementById("btn-new-form").addEventListener("click", () => openFormModal(null));
document.getElementById("form-modal-close").addEventListener("click", closeFormModal);
document.getElementById("form-btn-cancel").addEventListener("click", closeFormModal);
formModalBackdrop.addEventListener("click", e => { if (e.target === formModalBackdrop) closeFormModal(); });

formBtnCopyLink.addEventListener("click", () => {
  if (!formModalSlug) return;
  navigator.clipboard.writeText(buildFormPublicUrl(formModalSlug));
  formBtnCopyLink.textContent = t("common.copied");
  setTimeout(() => { formBtnCopyLink.textContent = t("common.copyLink"); }, 1500);
});

/* link do formulário com o rastreamento: quem se cadastrar por ele entra no CRM com a origem "Anúncio Meta" */
formBtnCopyLinkMeta.addEventListener("click", () => {
  if (!formModalSlug) return;
  navigator.clipboard.writeText(`${buildFormPublicUrl(formModalSlug)}&origem=meta`);
  formBtnCopyLinkMeta.textContent = t("common.copied");
  setTimeout(() => { formBtnCopyLinkMeta.textContent = "Copiar link para anúncio Meta"; }, 1500);
});

formBuilderForm.addEventListener("submit", async e => {
  e.preventDefault();
  if (formBuilderReadOnly) return;
  const id = document.getElementById("form-id").value;
  const title = document.getElementById("form-field-title").value.trim();
  const subtitle = document.getElementById("form-field-subtitle").value.trim();
  if (!formBuilderFields.length) {
    alert(t("forms.addFieldError"));
    return;
  }
  if (formBuilderFields.some(f => !f.label.trim())) {
    alert(t("forms.fillQuestionsError"));
    return;
  }
  if (formBuilderFields.some(f => f.type === "select" && !cleanFormOptions(f).length)) {
    alert(t("forms.optionsRequiredError"));
    return;
  }

  const slug = id ? formModalSlug : uniqueFormSlug(slugify(title));
  const data = {
    id: id || uid(),
    title, subtitle, slug,
    fields: formBuilderFields.map(f => ({
      id: f.id, label: f.label.trim(), type: f.type, required: !!f.required,
      ...(f.type === "select" ? { options: cleanFormOptions(f) } : {}),
    })),
    active: true,
    ownerId: document.getElementById("form-field-owner").value || null,
  };

  const saved = await saveFormRemote(data);
  if (!saved) { alert(t("forms.saveError")); return; }

  if (id) {
    const idx = forms.findIndex(x => x.id === id);
    if (idx >= 0) forms[idx] = saved; else forms.push(saved);
  } else {
    forms.push(saved);
  }
  renderFormsList();
  closeFormModal();
});

formBtnDelete.addEventListener("click", async () => {
  const id = document.getElementById("form-id").value;
  if (!id || !confirm(t("forms.confirmDelete"))) return;
  forms = forms.filter(f => f.id !== id);
  renderFormsList();
  closeFormModal();
  await deleteFormRemote(id);
});

/* ---- tela de respostas de um formulário (por formulário) ---- */
let formResponsesFormId = null;

function openFormResponses(formId) {
  formResponsesFormId = formId;
  const form = forms.find(f => f.id === formId);
  document.getElementById("fr-title").textContent = form ? `${t("forms.responsesTitlePrefix")} ${form.title}` : t("forms.responses");
  document.getElementById("subview-formularios-lista").classList.remove("active");
  document.getElementById("subview-formularios-respostas").classList.add("active");
  renderFormResponses();
}
function closeFormResponses() {
  document.getElementById("subview-formularios-respostas").classList.remove("active");
  document.getElementById("subview-formularios-lista").classList.add("active");
  formResponsesFormId = null;
}
document.getElementById("fr-btn-voltar").addEventListener("click", closeFormResponses);

let frSelectedIds = new Set();

/* consultor e origem escolhidos em cada resposta: a tabela é redesenhada a cada conversão e as escolhas das outras linhas não podem se perder */
const frPicks = new Map();
function renderFormResponses() {
  const form = forms.find(f => f.id === formResponsesFormId);
  const thead = document.getElementById("fr-thead");
  const tbody = document.getElementById("fr-tbody");
  if (!form) { thead.innerHTML = ""; tbody.innerHTML = ""; return; }

  /* transformar em lead e escolher/atribuir consultor: só ADM e Gerente (consultor não distribui lead) */
  const canConvert = hasModuleAccess(session.role, "leads") && canDirectLeads();
  const consultants = users.filter(u => isSellRole(u.role) && u.active !== false);
  const sourceField = form.fields.find(f => f.type === "source");

  /* resposta de quem já é lead (mesmo telefone ou e-mail): liga as duas pontas, para aparecer quem está atendendo */
  linkSubmissionsToExistingLeads(form);

  thead.innerHTML = `<tr>
    <th class="cell-check"><input type="checkbox" id="fr-select-all"></th>
    ${form.fields.map(f => `<th>${escapeHtml(f.label)}</th>`).join("")}
    <th>${t("forms.receivedOn")}</th>
    <th>${t("appt.colConsultor")}</th>
    <th>${t("common.lead")}</th>
  </tr>`;

  const rows = formSubmissions.filter(s => s.formId === form.id).sort((a, b) => b.createdAt - a.createdAt);
  document.getElementById("fr-empty").style.display = rows.length === 0 ? "block" : "none";
  document.getElementById("fr-table").style.display = rows.length === 0 ? "none" : "table";

  tbody.innerHTML = rows.map(s => {
    const cells = form.fields.map(f => {
      const raw = s.answers ? s.answers[f.id] : "";
      let value = f.type === "date" && raw ? formatDate(raw) : (raw || "—");
      /* telefone: mostra a bandeira e o DDI do país escolhido no formulário */
      if (f.type === "phone_br" && raw) {
        const c = COUNTRIES.find(x => x.code === (s.answers[`${f.id}__pais`] || "BR")) || COUNTRIES[0];
        value = `${c.flag} +${c.ddi} ${raw}`;
      }
      return `<td>${escapeHtml(value)}</td>`;
    }).join("");
    const when = new Date(s.createdAt).toLocaleString("pt-BR") + (s.tracking && s.tracking.origem ? `<span class="split-sub" title="${escapeHtml(formTrackingNote(s.tracking).trim())}">📣 ${escapeHtml(s.tracking.origem)}</span>` : "");

    let leadCell;
    if (s.leadId) {
      leadCell = `<button type="button" class="fr-lead-badge" data-act="view-lead" data-lead-id="${s.leadId}">${t("forms.viewLeadBtn")}</button>`;
    } else if (canConvert) {
      /* origem: a que o cliente marcou no formulário já vem escolhida; sem escolha, vale a regra do formulário */
      const answeredSource = (s.tracking && s.tracking.origem) || (sourceField && s.answers ? String(s.answers[sourceField.id] || "").trim() : "");
      const pick = frPicks.get(s.id) || {};
      const pickedSource = pick.source !== undefined ? pick.source : answeredSource;
      const sourceOptions = pickedSource && !SOURCES.includes(pickedSource) ? [...SOURCES, pickedSource] : SOURCES;
      leadCell = `
        <div class="fr-convert-cell">
          <select data-role="consultor" data-submission-id="${s.id}">
            <option value="">${t("forms.noConsultant")}</option>
            ${consultants.map(c => `<option value="${c.id}" ${pick.consultor === c.id ? "selected" : ""}>${escapeHtml(c.name)}</option>`).join("")}
          </select>
          <select data-role="source" data-submission-id="${s.id}" aria-label="${escapeHtml(t("forms.sourcePick"))}">
            <option value="">${escapeHtml(t("forms.sourcePick"))}</option>
            ${sourceOptions.map(o => `<option value="${escapeHtml(o)}" ${o === pickedSource ? "selected" : ""}>${escapeHtml(o)}</option>`).join("")}
          </select>
          <button type="button" class="btn btn-primary btn-sm" data-act="convert" data-submission-id="${s.id}">${t("forms.convertToLead")}</button>
        </div>`;
    } else {
      leadCell = "—";
    }

    /* consultor dono do lead gerado por esta resposta */
    let consultorCell = `<span class="muted-note">—</span>`;
    const linkedLead = s.leadId ? leads.find(l => l.id === s.leadId) : null;
    if (linkedLead) {
      const owner = linkedLead.consultorId ? users.find(u => u.id === linkedLead.consultorId) : null;
      consultorCell = owner
        ? `<span class="appt-consultor">${escapeHtml(owner.name)}</span>`
        : `<span class="ua-none">${noConsultorMark()} ${escapeHtml(t("appt.noConsultor"))}</span>` +
          (canDirectLeads() ? ` <button type="button" class="btn btn-primary btn-sm" data-act="assign-lead" data-lead-id="${linkedLead.id}">${escapeHtml(t("appt.assign"))}</button>` : "");
    }

    return `<tr>
      <td class="cell-check"><input type="checkbox" class="fr-row-checkbox" data-id="${s.id}" ${frSelectedIds.has(s.id) ? "checked" : ""}></td>
      ${cells}<td>${when}</td><td>${consultorCell}</td><td>${leadCell}</td>
    </tr>`;
  }).join("");

  tbody.querySelectorAll('[data-act="convert"]').forEach(btn => {
    btn.addEventListener("click", async () => {
      const row = btn.closest("tr");
      const consultorSel = row.querySelector('[data-role="consultor"]');
      const sourceSel = row.querySelector('[data-role="source"]');
      btn.disabled = true;
      btn.textContent = t("forms.saving");
      const res = await convertSubmissionToLead(btn.dataset.submissionId, consultorSel.value || null, sourceSel.value);
      /* já era lead: a resposta foi ligada a ele (sem aviso), aparece o consultor que atende */
      if (res && !res.ok && !res.duplicate) renderFormResponses();
    });
  });
  tbody.querySelectorAll(".fr-convert-cell select").forEach(sel => {
    sel.addEventListener("change", () => {
      const pick = frPicks.get(sel.dataset.submissionId) || {};
      pick[sel.dataset.role] = sel.value;
      frPicks.set(sel.dataset.submissionId, pick);
    });
  });
  tbody.querySelectorAll('[data-act="assign-lead"]').forEach(btn => {
    btn.addEventListener("click", () => openAssignModal([btn.dataset.leadId]));
  });
  tbody.querySelectorAll('[data-act="view-lead"]').forEach(btn => {
    btn.addEventListener("click", () => {
      if (!canAccessView("leads")) return;
      switchView("leads");
      openFicha(btn.dataset.leadId);
    });
  });
  tbody.querySelectorAll(".fr-row-checkbox").forEach(cb => {
    cb.addEventListener("click", e => e.stopPropagation());
    cb.addEventListener("change", e => {
      if (e.target.checked) frSelectedIds.add(e.target.dataset.id);
      else frSelectedIds.delete(e.target.dataset.id);
      updateFrSelectAllState(rows);
      updateFrBulkBar();
    });
  });

  const bulkConsultorSel = document.getElementById("fr-bulk-consultor");
  bulkConsultorSel.style.display = canDirectLeads() ? "" : "none";
  document.getElementById("fr-bulk-assign").style.display = canDirectLeads() ? "" : "none";
  bulkConsultorSel.innerHTML = `<option value="">${t("forms.noConsultant")}</option>` + consultants.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join("");

  updateFrSelectAllState(rows);
  updateFrBulkBar();
}

function updateFrSelectAllState(rows) {
  const cb = document.getElementById("fr-select-all");
  if (!cb) return;
  if (!rows.length) { cb.checked = false; cb.indeterminate = false; return; }
  const selectedCount = rows.filter(s => frSelectedIds.has(s.id)).length;
  cb.checked = selectedCount === rows.length;
  cb.indeterminate = selectedCount > 0 && selectedCount < rows.length;
}
function updateFrBulkBar() {
  const bar = document.getElementById("fr-bulk-bar");
  const count = frSelectedIds.size;
  document.getElementById("fr-bulk-count").textContent = `${count} ${t("common.selectedCount")}`;
  bar.style.display = count > 0 ? "flex" : "none";
}

document.getElementById("fr-thead").addEventListener("change", e => {
  const cb = e.target.closest("#fr-select-all");
  if (!cb) return;
  const rows = formSubmissions.filter(s => s.formId === formResponsesFormId);
  if (cb.checked) rows.forEach(s => frSelectedIds.add(s.id));
  else rows.forEach(s => frSelectedIds.delete(s.id));
  renderFormResponses();
});
document.getElementById("fr-bulk-clear").addEventListener("click", () => {
  frSelectedIds = new Set();
  renderFormResponses();
});
document.getElementById("fr-bulk-delete").addEventListener("click", async () => {
  const ids = Array.from(frSelectedIds);
  if (!ids.length) return;
  if (!confirm(`${t("forms.confirmBulkDeleteResponses1")} ${ids.length} ${t("forms.confirmBulkDeleteResponses2")}`)) return;
  formSubmissions = formSubmissions.filter(s => !ids.includes(s.id));
  frSelectedIds = new Set();
  renderFormResponses();
  renderFormsList();
  await deleteFormSubmissionsRemote(ids);
});
document.getElementById("fr-bulk-assign").addEventListener("click", async () => {
  if (!canDirectLeads()) return;
  const ids = Array.from(frSelectedIds);
  if (!ids.length) return;
  const consultorId = document.getElementById("fr-bulk-consultor").value || null;
  const form = forms.find(f => f.id === formResponsesFormId);
  if (!form) return;
  const targets = formSubmissions.filter(s => ids.includes(s.id) && !s.leadId);
  if (!targets.length) { alert(t("forms.bulkAssignNoneEligible")); return; }
  const btn = document.getElementById("fr-bulk-assign");
  btn.disabled = true;
  btn.textContent = t("forms.saving");
  let duplicates = 0;
  for (const submission of targets) {
    const res = await convertSubmissionToLead(submission.id, consultorId);
    if (res && res.duplicate) duplicates++;
  }
  btn.disabled = false;
  btn.textContent = t("forms.bulkAssignConsultant");
  frSelectedIds = new Set();
  renderFormResponses();
  if (duplicates) alert(`${duplicates} ${t("forms.bulkAssignPhoneDuplicates")}`);
});

/* campos criados como "texto" mas que na verdade pedem nome, e-mail ou WhatsApp (ex.: "Nome completo", "E-mail",
   "Número watsapp com DDD") também preenchem o lead — o primeiro de cada tipo vale */
function formFieldKind(f, taken) {
  if (f.type !== "text") return f.type;
  const l = normalizeImportStr(f.label);
  let kind = f.type;
  if (/e-?mail/.test(l)) kind = "email";
  else if (/(wh?a?t?s+a?pp?|watsap|telefone|celular|\bfone\b|numero com ddd|\bddd\b)/.test(l)) kind = "phone_br";
  else if (/\b(nome|name)\b/.test(l) && !/(pai|mae|filho|escola|empresa|indic|conjuge|esposa|marido|contato de emergencia)/.test(l)) kind = "name";
  return kind !== "text" && taken.has(kind) ? "text" : kind;
}

/* "📣 Veio de anúncio Meta · campanha: X · anúncio: Y." */
function formTrackingNote(tr) {
  if (!tr || !tr.origem) return "";
  const o = String(tr.origem);
  return `\n📣 Veio de ${o.charAt(0).toLowerCase()}${o.slice(1)}${tr.utm_campaign ? ` · campanha: ${tr.utm_campaign}` : ""}${tr.utm_content ? ` · anúncio: ${tr.utm_content}` : ""}.`;
}
function buildLeadFromSubmission(form, submission) {
  const answers = submission.answers || {};
  let name = "", email = "", ddd = "", number = "", source = "Outro", notes = "", countryCode = "BR", comoConheceu = "";
  const taken = new Set(form.fields.filter(f => ["name", "email", "phone_br"].includes(f.type)).map(f => f.type));

  form.fields.forEach(f => {
    const val = (answers[f.id] || "").toString().trim();
    const kind = formFieldKind(f, taken);
    if (kind !== f.type) taken.add(kind);
    /* pergunta "Como você nos conheceu?" (qualquer tipo): a resposta vira o campo Como conheceu do lead */
    if (val && /conhec/i.test(f.label || "") && !comoConheceu) comoConheceu = val.slice(0, 120);
    if (kind === "name") name = val;
    else if (kind === "email") email = val;
    else if (kind === "phone_br") {
      /* o formulário público guarda o país escolhido em "<campo>__pais" (DDI); sem ele, Brasil */
      const chosen = String(answers[`${f.id}__pais`] || "BR");
      countryCode = COUNTRIES.some(c => c.code === chosen) ? chosen : "BR";
      let digits = val.replace(/\D/g, "");
      if (countryCode === "BR" && digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) digits = digits.slice(2);
      const dddLen = (countryCode === "US" || countryCode === "CA") ? 3 : 2;
      ddd = digits.slice(0, dddLen);
      number = digits.slice(dddLen);
    } else if (f.type === "source") {
      source = val || "Outro";
    } else if (val) {
      notes += `${f.label}: ${val}\n`;
    }
  });

  /* veio por link de anúncio: a origem do link vale mais que a resposta do cliente, e a campanha vai para as observações */
  if (submission.tracking && submission.tracking.origem) {
    source = submission.tracking.origem;
    notes += formTrackingNote(submission.tracking);
  }
  return {
    id: uid(), name: name || t("forms.leadNoName"), company: "", email, comoConheceu,
    countryCode, phoneDdd: ddd, phoneNumber: number,
    phone: ddd && number ? `(${ddd}) ${number}` : "",
    source, category: "Outro", status: "Novo", temperature: "",
    consultorId: null, active: true, notes: notes.trim(),
    createdAt: Date.now(),
  };
}

/* origem do lead que nasce de uma resposta: a do link/pergunta de origem; sem ela, o nome do formulário */
function submissionOrigin(form, submission) {
  const src = buildLeadFromSubmission(form, submission).source;
  return src && src !== "Outro" ? src : `Formulário: ${form.title}`;
}
/* respostas ainda sem lead (e sem lead existente com o mesmo telefone/e-mail) */
function getPendingSubmissions() {
  return formSubmissions.filter(s => {
    if (s.leadId) return false;
    const form = forms.find(f => f.id === s.formId);
    return form && !findExistingLeadForSubmission(form, s);
  });
}

/* acha o lead que já existe para esta resposta (telefone igual ou e-mail igual) */
function findExistingLeadForSubmission(form, submission) {
  const draft = buildLeadFromSubmission(form, submission);
  const byPhone = findLeadWithSamePhone(draft);
  if (byPhone) return byPhone;
  const mail = String(draft.email || "").trim().toLowerCase();
  return mail ? (leads.find(l => String(l.email || "").trim().toLowerCase() === mail) || null) : null;
}
function linkSubmissionsToExistingLeads(form) {
  formSubmissions.filter(s => s.formId === form.id && !s.leadId).forEach(s => {
    const lead = findExistingLeadForSubmission(form, s);
    if (!lead) return;
    s.leadId = lead.id;
    if (canDirectLeads()) markSubmissionLeadRemote(s.id, lead.id);
  });
}

async function convertSubmissionToLead(submissionId, consultorId, source, formArg) {
  if (!canDirectLeads()) return;
  const submission = formSubmissions.find(s => s.id === submissionId);
  const form = formArg || forms.find(f => f.id === formResponsesFormId);
  if (!submission || !form) return;

  const lead = buildLeadFromSubmission(form, submission);
  lead.consultorId = consultorId || null;
  if (source) lead.source = source;

  const phoneDup = findLeadWithSamePhone(lead);
  if (phoneDup) {
    /* a pessoa já é lead: a resposta passa a apontar para ele (e mostra o consultor que atende) */
    submission.leadId = phoneDup.id;
    await markSubmissionLeadRemote(submission.id, phoneDup.id);
    frPicks.delete(submission.id);
    renderFormResponses();
    return { duplicate: phoneDup };
  }

  /* se o lead não gravar, a resposta continua pendente (não fica marcada como convertida para um lead que não existe) */
  if (!(await saveLeads([lead]))) return { failed: true };
  leads.push(lead);
  await maybeAssignRotation(lead);

  submission.leadId = lead.id;
  frPicks.delete(submission.id);
  await markSubmissionLeadRemote(submission.id, lead.id);

  renderFormResponses();
  renderFormsList();
  renderLeads();
  return { ok: true };
}

/* ============================================================
   DASHBOARD — visão geral com funil, gráficos e alertas
   ============================================================ */
if (window.Chart) {
  Chart.defaults.font.family = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
  Chart.defaults.color = "#8891a5";
}

const DASH_PALETTE = ["#3167a1", "#fb9d2d", "#1f4670", "#6faed6", "#16a34a", "#e2483d", "#8891a5", "#9b6dd6"];
const MONTH_ABBR = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
let dashCharts = {};

function destroyDashChart(key) {
  if (dashCharts[key]) { dashCharts[key].destroy(); delete dashCharts[key]; }
}

function renderDashboardHello() {
  const el = document.getElementById("dash-hello-title");
  if (!el) return;
  const first = String(session.name || "").trim().split(/\s+/)[0] || "";
  el.textContent = first ? t("dash.hello").replace("{name}", first) : "Olá!";
}

function renderDashboardView() {
  renderDashboardHello();
  renderDashboardStatCards();
  renderDashboardFunnel();
  renderDashboardLeadsMonth();
  renderDashboardOrigemChart();
  renderDashboardFaturamentoChart();
  renderDashboardRankingChart();
  renderDashboardAlertas();
  renderDashboardAtividade();
  renderDashCalendar();
  renderDashAgendaDay();
  renderTeamMessagePanel();
  renderDashFollowupsPanel();
  renderDashFinanceiroVencidoPanel();
}

/* ---- cartões de estatística ---- */
function renderDashboardStatCards() {
  const now = Date.now();
  const sevenDaysAgo = now - 7 * 86400000;
  const activeLeads = leads.filter(l => l.active !== false);
  const newLeads = activeLeads.filter(l => l.createdAt >= sevenDaysAgo).length;

  const openDeals = deals.filter(d => !isClosedStage(d.stage));
  const openValue = openDeals.reduce((s, d) => s + (Number(d.value) || 0), 0);

  const closedDeals = deals.filter(d => isClosedStage(d.stage));
  const wonDeals = deals.filter(d => isWonStage(d.stage));
  const conversion = closedDeals.length === 0 ? 0 : Math.round((wonDeals.length / closedDeals.length) * 100);

  const cards = [
    { label: t("dash.statNewLeads"), value: String(newLeads) },
    { label: t("dash.statOpenDeals"), value: `${openDeals.length} · ${currency(openValue)}` },
    { label: t("dash.statConversion"), value: `${conversion}%`, good: true },
  ];

  if (hasModuleAccess(session.role, "financeiro")) {
    const now2 = new Date();
    const monthStart = new Date(now2.getFullYear(), now2.getMonth(), 1).getTime();
    const monthEnd = new Date(now2.getFullYear(), now2.getMonth() + 1, 1).getTime();
    const sales = deals
      .filter(d => isWonStage(d.stage) && d.closedAt >= monthStart && d.closedAt < monthEnd)
      .reduce((s, d) => s + (Number(d.value) || 0), 0);
    const revenue = receivedInRange(monthStart, monthEnd);   /* faturamento = só o que foi recebido */
    const pendingReceivable = receivables.filter(r => !r.paid).reduce((s, r) => s + (Number(r.amount) || 0), 0);
    cards.push({ label: t("dash.statSales"), value: currency(sales) });
    cards.push({ label: t("dash.statRevenue"), value: currency(revenue), good: true });
    cards.push({ label: t("dash.statReceivable"), value: currency(pendingReceivable) });
  }

  if (hasModuleAccess(session.role, "matriculas")) {
    const waiting = enrollments.filter(e => e.status === "Aguardando aluno").length;
    const pendingEnr = enrollments.filter(e => e.matriculaPendente).length;
    if (pendingEnr) cards.push({ label: t("enr.pendingStat"), value: String(pendingEnr), bad: true });
    cards.push({ label: t("dash.statEnrollWaiting"), value: String(waiting) });
  }

  document.getElementById("dash-stat-row").innerHTML = cards.map(c => `
    <div class="stat-card">
      <span class="stat-label">${escapeHtml(c.label)}</span>
      <span class="stat-value${c.good ? " stat-good" : ""}${c.bad ? " stat-bad" : ""}">${c.value}</span>
    </div>`).join("");
}

/* ---- funil de vendas ---- */
function renderDashboardFunnel() {
  const container = document.getElementById("dash-funnel");
  const openStages = STAGES.filter(s => !s.isLost);

  if (deals.length === 0 || openStages.length === 0) {
    container.innerHTML = `<p class="muted-note dash-funnel-empty">${t("dash.noDealsInPipeline")}</p>`;
    return;
  }

  const counts = openStages.map(s => deals.filter(d => d.stage === s.id).length);
  const maxCount = Math.max(1, ...counts);
  const lostCount = deals.filter(d => isLostStage(d.stage)).length;

  const rows = openStages.map((s, i) => {
    const count = counts[i];
    const pct = count === 0 ? 10 : Math.max(22, Math.round((count / maxCount) * 100));
    const color = s.isWon ? "#16a34a" : DASH_PALETTE[i % DASH_PALETTE.length];
    return `
      <div class="dash-funnel-row">
        <div class="dash-funnel-bar-wrap">
          <div class="dash-funnel-bar" style="width:${pct}%; background:${color};">
            <span class="n">${count}</span>
          </div>
        </div>
        <div class="dash-funnel-label">${escapeHtml(stageLabel(s.label))}</div>
      </div>`;
  }).join("");

  const lostHtml = lostCount > 0
    ? `<p class="muted-note" style="margin-top:6px;">+ ${lostCount} ${t("dash.lostDealsInFunnel")}</p>`
    : "";

  container.innerHTML = rows + lostHtml;
}

/* ---- leads por temperatura (barras compactas, ao lado do funil) ---- */
const TEMP_COLORS = { "Quente": "#e2483d", "Morno": "#fb9d2d", "Frio": "#3167a1", "": "#8891a5" };
/* leads recebidos por mês (barras empilhadas: responderam x ainda sem resposta), com o total em cima de cada mês */
const LEADS_MONTH_NAVY = "#14254d";
const LEADS_MONTH_ORANGE = "#e8751a";
const leadsMonthTotalsPlugin = {
  id: "leadsMonthTotals",
  afterDatasetsDraw(chart) {
    const { ctx } = chart;
    const totals = chart.options.plugins.leadsMonthTotals.totals || [];
    const currentIdx = chart.options.plugins.leadsMonthTotals.currentIdx;
    const top = chart.getDatasetMeta(chart.data.datasets.length - 1);
    ctx.save();
    ctx.textAlign = "center";
    top.data.forEach((bar, i) => {
      if (!totals[i]) return;
      ctx.font = `${i === currentIdx ? "800" : "500"} 12px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      ctx.fillStyle = i === currentIdx ? LEADS_MONTH_NAVY : "#3c4a66";
      ctx.fillText(String(totals[i]), bar.x, bar.y - 8);
    });
    ctx.restore();
  },
};

function renderDashboardLeadsMonth() {
  const canvas = document.getElementById("dash-chart-leadsmonth");
  const emptyEl = document.getElementById("dash-chart-leadsmonth-empty");
  const yearSel = document.getElementById("dash-leads-year");
  destroyDashChart("leadsmonth");

  const nowYear = new Date().getFullYear();
  const firstYear = leads.reduce((m, l) => Math.min(m, new Date(l.createdAt).getFullYear()), nowYear);
  const years = [];
  for (let y = nowYear; y >= firstYear; y--) years.push(y);
  const selected = years.includes(Number(yearSel.value)) ? Number(yearSel.value) : nowYear;
  yearSel.innerHTML = years.map(y => `<option value="${y}">${y}</option>`).join("");
  yearSel.value = String(selected);
  yearSel.onchange = renderDashboardLeadsMonth;

  const responded = Array(12).fill(0), total = Array(12).fill(0);
  leads.forEach(l => {
    const d = new Date(l.createdAt);
    if (d.getFullYear() !== selected) return;
    total[d.getMonth()] += 1;
    if (LEAD_RESPONDED_STATUSES.includes(l.status)) responded[d.getMonth()] += 1;
  });
  const noResponse = total.map((v, i) => v - responded[i]);
  const hasData = total.some(v => v > 0);
  canvas.style.display = hasData ? "" : "none";
  emptyEl.style.display = hasData ? "none" : "";
  if (!hasData) return;

  const currentIdx = selected === nowYear ? new Date().getMonth() : -1;
  dashCharts.leadsmonth = new Chart(canvas, {
    type: "bar",
    plugins: [leadsMonthTotalsPlugin],
    data: {
      labels: MONTH_ABBR,
      datasets: [
        { label: t("dash.leadsResponded"), data: responded, backgroundColor: LEADS_MONTH_NAVY, borderColor: "#fff", borderWidth: { top: 2, right: 0, bottom: 0, left: 0 }, borderSkipped: false, maxBarThickness: 34, stack: "s" },
        { label: t("dash.leadsNoResponse"), data: noResponse, backgroundColor: LEADS_MONTH_ORANGE, borderRadius: { topLeft: 6, topRight: 6 }, borderSkipped: false, maxBarThickness: 34, stack: "s" },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      layout: { padding: { top: 22 } },
      plugins: {
        leadsMonthTotals: { totals: total, currentIdx },
        legend: { position: "bottom", labels: { usePointStyle: true, pointStyle: "rectRounded", boxWidth: 12, boxHeight: 12, padding: 16, color: "#3c4a66", font: { size: 12 } } },
        tooltip: { callbacks: { footer: items => `${t("dash.leadsTotal")}: ${total[items[0].dataIndex]}` } },
      },
      scales: {
        x: { stacked: true, grid: { display: false }, border: { display: false }, ticks: { color: "#3c4a66", font: { size: 12 } } },
        y: { stacked: true, display: false, beginAtZero: true },
      },
    },
  });
}

function renderDashboardOrigemChart() {
  const canvas = document.getElementById("dash-chart-origem");
  const emptyEl = document.getElementById("dash-chart-origem-empty");
  destroyDashChart("origem");

  const counts = {};
  leads.filter(l => l.active !== false).forEach(l => {
    /* lead com duas origens conta nas duas */
    [l.source || "Outro", l.source2].filter(Boolean).forEach(k => { counts[k] = (counts[k] || 0) + 1; });
  });
  const labels = Object.keys(counts);

  if (!labels.length) {
    canvas.style.display = "none";
    emptyEl.style.display = "block";
    return;
  }
  canvas.style.display = "";
  emptyEl.style.display = "none";

  dashCharts.origem = new Chart(canvas, {
    type: "doughnut",
    data: {
      labels,
      datasets: [{
        data: labels.map(k => counts[k]),
        backgroundColor: labels.map((_, i) => DASH_PALETTE[i % DASH_PALETTE.length]),
        borderWidth: 0,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: "62%",
      plugins: { legend: { position: "right", labels: { boxWidth: 10, padding: 12, font: { size: 11.5 }, usePointStyle: true } } },
    },
  });
}

/* ---- gráfico: faturamento últimos 6 meses (barras) ---- */
/* metas mensais do ano todo: a barra clara é a meta e a escura "sobe" conforme o faturamento realizado do mês */
let monthlyGoals = [];
async function loadMonthlyGoals() {
  const { data, error } = await supabase.from("monthly_goals").select("year, month, amount");
  if (error) { console.error("Erro ao carregar metas:", error); return []; }
  return data.map(r => ({ year: r.year, month: r.month, amount: Number(r.amount) || 0 }));
}
function goalCompact(v) {
  v = Number(v) || 0;
  return v >= 1000 ? `${(v / 1000).toFixed(1).replace(".", ",").replace(",0", "")}k` : String(Math.round(v));
}
const goalsLabelsPlugin = {
  id: "goalsLabels",
  afterDatasetsDraw(chart) {
    const opt = chart.options.plugins.goalsLabels;
    const doneMeta = chart.getDatasetMeta(0), topMeta = chart.getDatasetMeta(1);
    const { ctx } = chart;
    ctx.save();
    ctx.textAlign = "center";
    const font = (w, s) => `${w} ${s}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    topMeta.data.forEach((bar, i) => {
      const goal = opt.goals[i], done = opt.actual[i], total = Math.max(goal, done);
      if (!total) return;
      const isNow = i === opt.currentIdx;
      /* total do mês (a meta, ou o realizado se passou da meta) em cima da barra */
      ctx.font = font(isNow ? "800" : "500", 12);
      ctx.fillStyle = isNow ? LEADS_MONTH_NAVY : "#3c4a66";
      ctx.fillText((goal > 0 && done >= goal ? "✓ " : "") + goalCompact(total), bar.x, bar.y - 8);
      /* realizado dentro da parte azul, quando cabe */
      const seg = doneMeta.data[i];
      const h = seg.base - seg.y;
      if (done > 0 && h >= 20) {
        ctx.font = font("700", 11);
        ctx.fillStyle = "#fff";
        ctx.fillText(goalCompact(done), seg.x, seg.y + h / 2 + 4);
      }
    });
    ctx.restore();
  },
};

function renderDashboardFaturamentoChart() {
  const panel = document.getElementById("dash-panel-faturamento");
  const grid = document.getElementById("dash-row-charts");
  if (!hasModuleAccess(session.role, "financeiro")) {
    panel.style.display = "none";
    grid.classList.add("dash-single");
    return;
  }
  panel.style.display = "";
  grid.classList.remove("dash-single");

  const canvas = document.getElementById("dash-chart-faturamento");
  destroyDashChart("faturamento");
  const yearSel = document.getElementById("dash-goals-year");
  const nowYear = new Date().getFullYear();
  const years = [nowYear - 1, nowYear, nowYear + 1];
  const selected = years.includes(Number(yearSel.value)) ? Number(yearSel.value) : nowYear;
  yearSel.innerHTML = years.map(y => `<option value="${y}">${y}</option>`).join("");
  yearSel.value = String(selected);
  yearSel.onchange = renderDashboardFaturamentoChart;
  document.getElementById("btn-edit-goals").style.display = (session.role === "ADM" || session.role === "Gerente") ? "" : "none";

  const goals = Array(12).fill(0), actual = Array(12).fill(0);
  monthlyGoals.filter(g => g.year === selected).forEach(g => { goals[g.month - 1] = g.amount; });
  deals.forEach(d => {
    if (!isWonStage(d.stage) || !d.closedAt) return;
    const c = new Date(d.closedAt);
    if (c.getFullYear() === selected) actual[c.getMonth()] += Number(d.value) || 0;
  });
  const sumGoal = goals.reduce((s, v) => s + v, 0), sumDone = actual.reduce((s, v) => s + v, 0);
  const summary = document.getElementById("dash-goals-summary");
  summary.textContent = sumGoal > 0
    ? `${t("dash.goalYear")}: ${currency(sumDone)} ${t("dash.goalOf")} ${currency(sumGoal)} (${Math.round(sumDone / sumGoal * 100)}%)`
    : t("dash.goalNone");

  const currentIdx = selected === nowYear ? new Date().getMonth() : -1;
  const missing = goals.map((g, i) => Math.max(g - actual[i], 0));
  dashCharts.faturamento = new Chart(canvas, {
    type: "bar",
    plugins: [goalsLabelsPlugin],
    data: {
      labels: MONTH_ABBR,
      datasets: [
        { label: t("dash.goalDone"), data: actual, backgroundColor: LEADS_MONTH_NAVY, borderColor: "#fff", borderWidth: { top: 2, right: 0, bottom: 0, left: 0 }, borderSkipped: false, maxBarThickness: 34, stack: "g" },
        { label: t("dash.goalMissing"), data: missing, backgroundColor: LEADS_MONTH_ORANGE, borderRadius: { topLeft: 6, topRight: 6 }, borderSkipped: false, maxBarThickness: 34, stack: "g" },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      layout: { padding: { top: 22 } },
      plugins: {
        goalsLabels: { goals, actual, currentIdx },
        legend: { position: "bottom", labels: { usePointStyle: true, pointStyle: "rectRounded", boxWidth: 12, boxHeight: 12, padding: 16, color: "#3c4a66", font: { size: 12 } } },
        tooltip: { callbacks: {
          label: ctx => `${ctx.dataset.label}: ${currency(ctx.parsed.y)}`,
          footer: items => {
            const k = items[0].dataIndex;
            return goals[k] > 0 ? `${t("dash.goalGoal")}: ${currency(goals[k])} · ${Math.round(actual[k] / goals[k] * 100)}% ${t("dash.goalOfGoal")}` : "";
          },
        } },
      },
      scales: {
        x: { stacked: true, grid: { display: false }, border: { display: false }, ticks: { color: "#3c4a66", font: { size: 12 } } },
        y: { stacked: true, display: false, beginAtZero: true },
      },
    },
  });
}

/* modal: definir as metas do ano */
const goalsModalBackdrop = document.getElementById("goals-modal-backdrop");
function openGoalsModal() {
  const year = Number(document.getElementById("dash-goals-year").value) || new Date().getFullYear();
  document.getElementById("goals-modal-year").textContent = year;
  const grid = document.getElementById("goals-fields");
  grid.innerHTML = MONTH_ABBR.map((m, i) => {
    const g = monthlyGoals.find(x => x.year === year && x.month === i + 1);
    return `<label><span>${m}</span><input type="number" min="0" step="0.01" data-goal-month="${i + 1}" value="${g ? g.amount : ""}" placeholder="0"></label>`;
  }).join("");
  document.getElementById("goals-start").value = "";
  document.getElementById("goals-growth").value = "";
  goalsModalBackdrop.dataset.year = String(year);
  goalsModalBackdrop.classList.add("open");
}
function closeGoalsModal() { goalsModalBackdrop.classList.remove("open"); }
document.getElementById("btn-edit-goals").addEventListener("click", openGoalsModal);
document.getElementById("goals-modal-close").addEventListener("click", closeGoalsModal);
document.getElementById("goals-btn-cancel").addEventListener("click", closeGoalsModal);
goalsModalBackdrop.addEventListener("click", e => { if (e.target === goalsModalBackdrop) closeGoalsModal(); });
document.getElementById("goals-btn-generate").addEventListener("click", () => {
  const start = parseFloat(document.getElementById("goals-start").value);
  const growth = parseFloat(document.getElementById("goals-growth").value) || 0;
  if (!(start >= 0)) return;
  document.querySelectorAll("#goals-fields [data-goal-month]").forEach((inp, i) => {
    inp.value = (Math.round(start * Math.pow(1 + growth / 100, i) * 100) / 100).toString();
  });
});
document.getElementById("goals-form").addEventListener("submit", async e => {
  e.preventDefault();
  const year = Number(goalsModalBackdrop.dataset.year);
  const rows = [], toRemove = [];
  document.querySelectorAll("#goals-fields [data-goal-month]").forEach(inp => {
    const month = Number(inp.dataset.goalMonth), v = parseFloat(inp.value);
    if (v > 0) rows.push({ year, month, amount: Math.round(v * 100) / 100, updated_at: new Date().toISOString() });
    else toRemove.push(month);
  });
  if (rows.length) {
    const { error } = await supabase.from("monthly_goals").upsert(rows);
    if (error) { console.error(error); alert(t("dash.goalSaveError")); return; }
  }
  if (toRemove.length) await supabase.from("monthly_goals").delete().eq("year", year).in("month", toRemove);
  monthlyGoals = monthlyGoals.filter(g => g.year !== year).concat(rows.map(r => ({ year: r.year, month: r.month, amount: r.amount })));
  renderDashboardFaturamentoChart();
  closeGoalsModal();
});

/* ---- gráfico: ranking de consultores (barras) ---- */
function renderDashboardRankingChart() {
  const panel = document.getElementById("dash-panel-ranking");
  const isManager = session.role === "ADM" || session.role === "Gerente";
  if (!isManager) {
    panel.style.display = "none";
    return;
  }
  panel.style.display = "";

  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime();

  const totals = {};
  deals.filter(d => isWonStage(d.stage) && d.closedAt >= monthStart && d.closedAt < monthEnd).forEach(d => {
    const lead = d.leadId ? leads.find(l => l.id === d.leadId) : null;
    const consultorId = lead ? lead.consultorId : null;
    if (!consultorId) return;
    totals[consultorId] = (totals[consultorId] || 0) + (Number(d.value) || 0);
  });

  const rows = Object.entries(totals)
    .map(([id, value]) => ({ name: (users.find(u => u.id === id) || {}).name || "—", value }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 8);

  const canvas = document.getElementById("dash-chart-ranking");
  const emptyEl = document.getElementById("dash-chart-ranking-empty");
  destroyDashChart("ranking");

  if (!rows.length) {
    canvas.style.display = "none";
    emptyEl.style.display = "block";
    return;
  }
  canvas.style.display = "";
  emptyEl.style.display = "none";

  dashCharts.ranking = new Chart(canvas, {
    type: "bar",
    data: {
      labels: rows.map(r => r.name),
      datasets: [{
        data: rows.map(r => r.value),
        backgroundColor: rows.map((_, i) => DASH_PALETTE[i % DASH_PALETTE.length]),
        borderRadius: 6,
        maxBarThickness: 34,
      }],
    },
    options: {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => currency(ctx.parsed.x) } } },
      scales: { x: { beginAtZero: true, ticks: { callback: v => currency(v).replace(",00", "") } } },
    },
  });
}

/* ---- lista: atenção necessária (vencidos) ---- */
function renderDashboardAlertas() {
  const panel = document.getElementById("dash-panel-alertas");
  const listRow = document.getElementById("dash-row-lists");
  if (!hasModuleAccess(session.role, "financeiro")) {
    panel.style.display = "none";
    listRow.classList.add("dash-single");
    return;
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const overdueReceivables = receivables.filter(r => !r.paid && r.dueDate && r.dueDate < todayIso);
  const overdueExpenses = expenses.filter(e => !e.paid && e.dueDate && e.dueDate < todayIso);

  const items = [
    ...overdueReceivables.map(r => ({
      title: `${r.clientName || t("dash.clientFallback")} — ${t("dash.installmentWord")} ${r.installmentNumber}/${r.installmentsTotal}`,
      sub: `${t("dash.overdueSub")} ${formatDate(r.dueDate)}`, value: currency(r.amount), date: r.dueDate, leadId: leadIdOfDeal(r.dealId),
    })),
    ...overdueExpenses.map(e => ({
      title: e.description, sub: `${t("dash.expenseDueSub")} ${formatDate(e.dueDate)}`, value: currency(e.amount), date: e.dueDate,
    })),
  ].sort((a, b) => a.date.localeCompare(b.date)).slice(0, 8);

  if (!items.length) {
    panel.style.display = "none";
    listRow.classList.add("dash-single");
    return;
  }
  panel.style.display = "";
  listRow.classList.remove("dash-single");

  document.getElementById("dash-alertas-list").innerHTML = items.map(it => `
    <div class="dash-list-item">
      <span class="dash-list-icon warn">!</span>
      <div class="dash-list-body">
        <div class="dash-list-title">${leadLink(it.leadId, it.title)}</div>
        <div class="dash-list-sub">${escapeHtml(it.sub)}</div>
      </div>
      <span class="dash-list-value danger">${it.value}</span>
    </div>`).join("");
}

/* ---- lista: atividade recente ---- */
function renderDashboardAtividade() {
  const recentLeads = leads.slice().sort((a, b) => b.createdAt - a.createdAt).slice(0, 5)
    .map(l => ({ kind: "lead", id: l.id, title: l.name, sub: `${t("dash.newLeadSub")} ${l.source || t("common.other")}`, date: l.createdAt }));

  const recentDeals = deals.filter(d => isClosedStage(d.stage) && d.closedAt).slice()
    .sort((a, b) => b.closedAt - a.closedAt).slice(0, 5)
    .map(d => ({
      kind: "deal", id: d.id, title: d.name,
      sub: isWonStage(d.stage) ? `${t("dash.dealWonSub")} · ${currency(d.value)}` : t("dash.dealLostSub"),
      date: d.closedAt, won: isWonStage(d.stage),
    }));

  const items = [...recentLeads, ...recentDeals].sort((a, b) => b.date - a.date).slice(0, 8);

  const listEl = document.getElementById("dash-atividade-list");
  if (!items.length) {
    listEl.innerHTML = `<p class="muted-note" style="padding:16px 20px;">${t("dash.noRecentActivity")}</p>`;
    return;
  }

  listEl.innerHTML = items.map(it => {
    const iconClass = it.kind === "lead" ? "info" : (it.won ? "good" : "warn");
    const icon = it.kind === "lead" ? "+" : (it.won ? "✓" : "×");
    return `
      <div class="dash-list-item dash-activity-item" data-kind="${it.kind}" data-id="${it.id}">
        <span class="dash-list-icon ${iconClass}">${icon}</span>
        <div class="dash-list-body">
          <div class="dash-list-title">${escapeHtml(it.title)}</div>
          <div class="dash-list-sub">${escapeHtml(it.sub)}</div>
        </div>
        <span class="dash-list-value">${new Date(it.date).toLocaleDateString("pt-BR")}</span>
      </div>`;
  }).join("");

  listEl.querySelectorAll(".dash-activity-item").forEach(el => {
    el.style.cursor = "pointer";
    el.addEventListener("click", () => {
      const kind = el.dataset.kind;
      const id = el.dataset.id;
      if (kind === "lead") {
        openFicha(id);
      } else if (kind === "deal") {
        const dl = deals.find(x => x.id === id);
        if (dl && dl.leadId) openFicha(dl.leadId);
        else if (canAccessView("pipeline")) { switchView("pipeline"); openDealModal(id); }
      }
    });
  });
}

/* ---- barra lateral do dashboard: calendário ---- */
let dashCalendarCursor = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let dashCalendarSelectedDate = new Date().toISOString().slice(0, 10);
const DASH_CAL_DOW = ["D", "S", "T", "Q", "Q", "S", "S"];
function dashCalMonthLabel(i) {
  const keys = ["monthJan", "monthFeb", "monthMar", "monthApr", "monthMay", "monthJun", "monthJul", "monthAug", "monthSep", "monthOct", "monthNov", "monthDec"];
  return t(`dash.${keys[i]}`);
}
/* "Outubro de 2026" (pt/es) ou "October 2026" (en): só o mês em maiúscula */
function dashCalTitle(month, year) {
  const name = dashCalMonthLabel(month);
  const cap = name.charAt(0).toUpperCase() + name.slice(1);
  return getLang() === "en" ? `${cap} ${year}` : `${cap} de ${year}`;
}
/* ---- fusos da agenda: todo horário é marcado em Brasília 🇧🇷 ou Irlanda 🇮🇪 e
   mostrado nos dois (a Irlanda muda de horário de verão, por isso a conversão
   usa as regras reais de cada fuso) ---- */
const AGENDA_TZS = {
  "America/Sao_Paulo": { flag: "🇧🇷", name: "Brasília", other: "Europe/Dublin" },
  "Europe/Dublin": { flag: "🇮🇪", name: "Irlanda", other: "America/Sao_Paulo" },
};
const AGENDA_TZ_KEY = "crm-agenda-fuso";
function agendaTzParts(ms, tz) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(ms));
  const g = k => Number(parts.find(p => p.type === k).value);
  return { y: g("year"), mo: g("month"), d: g("day"), h: g("hour"), mi: g("minute"), s: g("second") };
}
function agendaTzOffsetMs(ms, tz) {
  const p = agendaTzParts(ms, tz);
  return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - Math.floor(ms / 1000) * 1000;
}
/* instante (ms) de "data + hora" no fuso informado */
function agendaInstant(dateIso, time, tz) {
  const [y, m, d] = dateIso.split("-").map(Number);
  const [h, mi] = (time || "00:00").split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let t = guess - agendaTzOffsetMs(guess, tz);
  t = guess - agendaTzOffsetMs(t, tz);
  return t;
}
/* data e hora (parede) de um instante num fuso */
function agendaWall(ms, tz) {
  const p = agendaTzParts(ms, tz), z = n => String(n).padStart(2, "0");
  return { date: `${p.y}-${z(p.mo)}-${z(p.d)}`, time: `${z(p.h)}:${z(p.mi)}` };
}
function agendaDayShift(fromIso, toIso) {
  const a = Date.UTC(...fromIso.split("-").map((v, i) => i === 1 ? v - 1 : +v));
  const b = Date.UTC(...toIso.split("-").map((v, i) => i === 1 ? v - 1 : +v));
  return Math.round((b - a) / 86400000);
}
function agendaItemTz(a) { return AGENDA_TZS[a.tz] ? a.tz : "America/Sao_Paulo"; }
/* início/fim do compromisso como instantes (ms); sem término = 1 hora */
function agendaItemSpan(a) {
  if (!a.itemTime) return null;
  const tz = agendaItemTz(a);
  const start = agendaInstant(a.itemDate, a.itemTime.slice(0, 5), tz);
  const end = a.endTime ? agendaInstant(a.itemDate, a.endTime.slice(0, 5), tz) : start + 3600000;
  return { start, end };
}
/* horário do compromisso no fuso pedido: { text: "14:00–15:00", shift: -1|0|1 } */
function agendaTimeIn(a, tz) {
  const span = agendaItemSpan(a);
  if (!span) return null;
  const s = agendaWall(span.start, tz);
  const own = agendaWall(span.start, agendaItemTz(a));
  const e = a.endTime ? agendaWall(span.end, tz).time : null;
  return { text: s.time + (e ? "–" + e : ""), shift: agendaDayShift(own.date, s.date) };
}
/* "🇧🇷 14:00–15:00 · 🇮🇪 18:00–19:00" (o fuso em que foi marcado vem primeiro) */
function agendaTimeText(a) {
  const own = agendaItemTz(a), other = AGENDA_TZS[own].other;
  const o = agendaTimeIn(a, own), x = agendaTimeIn(a, other);
  if (!o) return "";
  const shiftTxt = x.shift ? ` (${x.shift > 0 ? "+" : ""}${x.shift}d)` : "";
  return `${AGENDA_TZS[own].flag} ${o.text} · ${AGENDA_TZS[other].flag} ${x.text}${shiftTxt}`;
}
function agendaNowClocks() {
  const now = Date.now();
  return Object.keys(AGENDA_TZS).map(tz => `${AGENDA_TZS[tz].flag} ${agendaWall(now, tz).time}`).join(" · ");
}

const AGENDA_STATUS_LABEL = { agendada: "Agendada", realizada: "Realizada", nao_compareceu: "Não compareceu", remarcada: "Remarcada", cancelada: "Cancelada" };
function agendaTypeLabel(type) {
  return { tarefa: t("agenda.taskType"), reuniao: t("agenda.meetingType"), aviso: t("agenda.noticeType") }[type] || type;
}

function renderDashCalendar() {
  const grid = document.getElementById("dash-calendar");
  const year = dashCalendarCursor.getFullYear();
  const month = dashCalendarCursor.getMonth();
  const todayIso = new Date().toISOString().slice(0, 10);

  const typesByDate = {};
  agendaItems.forEach(a => {
    if (!typesByDate[a.itemDate]) typesByDate[a.itemDate] = new Set();
    typesByDate[a.itemDate].add(a.type);
  });

  const firstOfMonth = new Date(year, month, 1);
  const startOffset = firstOfMonth.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const daysInPrevMonth = new Date(year, month, 0).getDate();

  const cells = [];
  for (let i = 0; i < startOffset; i++) {
    cells.push({ day: daysInPrevMonth - startOffset + 1 + i, muted: true });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    cells.push({
      day: d, muted: false, iso, isToday: iso === todayIso, isSelected: iso === dashCalendarSelectedDate,
      types: typesByDate[iso] ? Array.from(typesByDate[iso]) : [],
    });
  }
  let nextDay = 1;
  while (cells.length % 7 !== 0) {
    cells.push({ day: nextDay++, muted: true });
  }

  const dowHtml = DASH_CAL_DOW.map(d => `<div class="dash-cal-dow">${d}</div>`).join("");
  const daysHtml = cells.map(c => `
    <button type="button" class="dash-cal-day${c.muted ? " is-muted" : ""}${c.isToday ? " is-today" : ""}${c.isSelected ? " is-selected" : ""}" ${c.muted ? "disabled" : `data-date="${c.iso}"`}>
      ${c.day}
      ${c.types && c.types.length ? `<span class="dash-cal-dots">${c.types.map(t => `<span class="dash-cal-dot dot-${t}"></span>`).join("")}</span>` : ""}
    </button>`).join("");

  grid.innerHTML = `
    <div class="dash-calendar-nav">
      <button type="button" id="dash-cal-prev" aria-label="${t("dash.prevMonth")}">&lsaquo;</button>
      <span class="dash-cal-label">${dashCalTitle(month, year)}</span>
      <button type="button" id="dash-cal-next" aria-label="${t("dash.nextMonth")}">&rsaquo;</button>
    </div>
    <div class="dash-cal-grid">${dowHtml}${daysHtml}</div>
    <div class="dash-cal-legend">
      <span class="dash-cal-legend-item"><span class="dash-cal-dot dot-tarefa"></span>${t("agenda.taskType")}</span>
      <span class="dash-cal-legend-item"><span class="dash-cal-dot dot-reuniao"></span>${t("agenda.meetingType")}</span>
      <span class="dash-cal-legend-item"><span class="dash-cal-dot dot-aviso"></span>${t("agenda.noticeType")}</span>
    </div>`;

  document.getElementById("dash-cal-prev").addEventListener("click", () => {
    dashCalendarCursor = new Date(year, month - 1, 1);
    renderDashCalendar();
  });
  document.getElementById("dash-cal-next").addEventListener("click", () => {
    dashCalendarCursor = new Date(year, month + 1, 1);
    renderDashCalendar();
  });
  grid.querySelectorAll(".dash-cal-day[data-date]").forEach(btn => {
    btn.addEventListener("click", () => {
      dashCalendarSelectedDate = btn.dataset.date;
      renderDashCalendar();
      renderDashAgendaDay();
      openAgendaModal(null, dashCalendarSelectedDate);
    });
  });
}

/* ---- barra lateral do dashboard: agenda do dia selecionado ---- */
function renderDashAgendaDay() {
  const label = document.getElementById("dash-agenda-day-label");
  const todayIso = new Date().toISOString().slice(0, 10);
  label.textContent = dashCalendarSelectedDate === todayIso
    ? t("dash.todayAgenda")
    : `${t("dash.agendaOn")} ${formatDate(dashCalendarSelectedDate)}`;

  const items = agendaItems
    .filter(a => a.itemDate === dashCalendarSelectedDate)
    .sort((a, b) => ((agendaItemSpan(a) || { start: Infinity }).start) - ((agendaItemSpan(b) || { start: Infinity }).start));

  const list = document.getElementById("dash-agenda-day-list");
  if (!items.length) {
    list.innerHTML = `<p class="muted-note dash-empty-note">${t("dash.nothingScheduled")}</p>`;
    return;
  }

  list.innerHTML = items.map(a => {
    const consultor = a.consultorId ? users.find(u => u.id === a.consultorId) : null;
    const metaParts = [agendaTypeLabel(a.type)];
    if (a.itemTime) metaParts.push(agendaTimeText(a));
    if (consultor) metaParts.push(consultor.name);
    const lead = a.leadId ? leads.find(l => l.id === a.leadId) : null;
    if (lead) metaParts.push(lead.name);
    if (a.status && a.status !== "agendada") metaParts.push(AGENDA_STATUS_LABEL[a.status] || a.status);
    return `
      <div class="dash-agenda-item" data-id="${a.id}">
        <span class="dash-agenda-item-badge dot-${a.type}">${a.itemTime ? a.itemTime.slice(0, 5) : "—"}</span>
        <div class="dash-agenda-item-body">
          <div class="dash-agenda-item-title">${escapeHtml(a.title)}</div>
          <div class="dash-agenda-item-meta">${escapeHtml(metaParts.join(" · "))}</div>
        </div>
      </div>`;
  }).join("");

  list.querySelectorAll(".dash-agenda-item").forEach(el => {
    el.addEventListener("click", () => openAgendaModal(el.dataset.id));
  });
}

/* ---- modal: novo compromisso / editar (tarefa, reunião, aviso) ---- */
const agendaModalBackdrop = document.getElementById("agenda-modal-backdrop");
const agendaForm = document.getElementById("agenda-form");
const agendaBtnDelete = document.getElementById("agenda-btn-delete");
const agendaFieldType = document.getElementById("agenda-field-type");

/* "Meu link de reunião" (Agendamento online): preenche o "Link ou local" de uma reunião NOVA, sem sobrescrever o que já foi digitado */
let agendaMyMeetingLink;   // undefined = ainda não buscou; "" = não tem
async function agendaPrefillMeetingLink() {
  if (!session || document.getElementById("agenda-id").value) return;
  const loc = document.getElementById("agenda-field-location");
  if (!loc || loc.value.trim()) return;
  if (agendaMyMeetingLink === undefined) {
    try {
      const { data } = await supabase.from("booking_settings").select("meeting_link").eq("consultor_id", session.id).maybeSingle();
      agendaMyMeetingLink = (data && data.meeting_link) || "";
    } catch (e) { agendaMyMeetingLink = ""; }
  }
  if (agendaMyMeetingLink && !loc.value.trim() && agendaFieldType.value === "reuniao" && !document.getElementById("agenda-id").value) loc.value = agendaMyMeetingLink;
}
function setAgendaType(type) {
  agendaFieldType.value = type;
  document.querySelectorAll(".agenda-type-btn").forEach(b => b.classList.toggle("active", b.dataset.type === type));
  if (type === "reuniao") agendaPrefillMeetingLink();
}
document.querySelectorAll(".agenda-type-btn").forEach(btn => {
  btn.addEventListener("click", () => setAgendaType(btn.dataset.type));
});

/* quem pode ser responsável/convidado: time ativo que atende (ADM, Gerente, Consultor) */
function agendaTeamUsers() {
  return users.filter(u => u.active !== false && ["ADM", "Gerente", "Consultor"].includes(u.role))
    .slice().sort((x, y) => x.name.localeCompare(y.name));
}
function renderAgendaConsultorOptions(currentId) {
  const sel = document.getElementById("agenda-field-consultor");
  sel.innerHTML = `<option value="">${t("agenda.noSpecificConsultant")}</option>` + agendaTeamUsers().map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join("");
  if (currentId) sel.value = currentId;
  else if (session) sel.value = session.id;
}
function renderAgendaGuests(selectedIds) {
  document.getElementById("agenda-guests").innerHTML = agendaTeamUsers().map(u => `
    <label class="ag-guest"><input type="checkbox" value="${u.id}" ${selectedIds.includes(u.id) ? "checked" : ""}><span>${escapeHtml(u.name)}</span></label>`).join("");
}
/* botão do WhatsApp do lead escolhido no compromisso */
function agendaUpdateLeadWpp() {
  const a = document.getElementById("agenda-lead-wpp");
  const lead = leads.find(l => l.id === document.getElementById("agenda-field-lead").value);
  /* leads de outros países podem não ter DDD separado: monta o número com o código do país mesmo assim */
  let digits = lead ? leadWhatsAppDigits(lead) : null;
  if (lead && !digits) {
    const ddi = countryByCode(lead.countryCode || "BR").ddi;
    const num = (lead.phoneNumber || "").replace(/\D/g, "");
    const raw = String(lead.phone || "");
    if (num) digits = `${ddi}${(lead.phoneDdd || "").replace(/\D/g, "")}${num}`;
    else if (raw.replace(/\D/g, "").length >= 8) digits = raw.trim().startsWith("+") ? raw.replace(/\D/g, "") : `${ddi}${raw.replace(/\D/g, "")}`;
  }
  a.innerHTML = WPP_ICON_SVG;
  a.classList.toggle("disabled", !digits);
  if (digits) { a.href = buildWhatsAppLink(digits, lead); a.title = t("common.openWhatsapp"); a.dataset.waLead = lead.id; a.dataset.waAdv = "1"; }
  else { a.removeAttribute("href"); delete a.dataset.waLead; delete a.dataset.waAdv; a.title = lead ? t("lead.noWhatsappConfigured") : "Escolha um lead com telefone para abrir o WhatsApp"; }
  /* e-mail e WhatsApp do lead escolhido, à vista de quem abre o compromisso */
  const contact = document.getElementById("agenda-lead-contact");
  const phoneText = digits ? `+${digits}` : String((lead && lead.phone) || "").trim();
  const email = lead ? String(lead.email || "").trim() : "";
  contact.style.display = lead ? "" : "none";
  contact.innerHTML = !lead ? "" : `
    <div><span>E-mail</span>${email ? `<a href="mailto:${escapeHtml(email)}">${escapeHtml(email)}</a>` : "<em>não informado</em>"}</div>
    <div><span>WhatsApp</span>${digits ? `<a href="${buildWhatsAppLink(digits, lead)}" target="_blank" rel="noopener" data-wa-lead="${lead.id}" data-wa-adv="1">${escapeHtml(phoneText)}</a>` : phoneText ? escapeHtml(phoneText) : "<em>não informado</em>"}</div>`;
}
function agendaSetLead(leadId) {
  const lead = leadId ? leads.find(l => l.id === leadId) : null;
  document.getElementById("agenda-field-lead").value = lead ? lead.id : "";
  document.getElementById("agenda-lead-search").value = lead ? lead.name : "";
  document.getElementById("agenda-lead-results").style.display = "none";
  agendaUpdateLeadWpp();
}
document.getElementById("agenda-lead-search").addEventListener("input", e => {
  const box = document.getElementById("agenda-lead-results");
  document.getElementById("agenda-field-lead").value = "";
  agendaUpdateLeadWpp();
  const q = normalizeImportStr(e.target.value);
  const qDigits = e.target.value.replace(/\D/g, "");
  if (q.length < 2) { box.style.display = "none"; return; }
  const found = leads.filter(l => l.active !== false && (
    normalizeImportStr(`${l.name} ${l.email}`).includes(q) ||
    (qDigits.length >= 4 && String(l.phone || "").replace(/\D/g, "").includes(qDigits))
  )).slice(0, 8);
  box.innerHTML = found.length
    ? found.map(l => `<button type="button" class="ag-lead-opt" data-lead-id="${l.id}"><strong>${escapeHtml(l.name)}</strong><small>${escapeHtml(l.email || l.phone || "")}</small></button>`).join("")
    : `<div class="ag-lead-none">Nenhum lead encontrado</div>`;
  box.style.display = "block";
});
document.getElementById("agenda-lead-results").addEventListener("click", e => {
  const opt = e.target.closest("[data-lead-id]");
  if (opt) agendaSetLead(opt.dataset.leadId);
});

/* opts: { leadId, time } — pré-preenchimento (ex.: botão "Agendar reunião" da ficha) */
function openAgendaModal(id, presetDate, opts) {
  opts = opts || {};
  agendaForm.reset();
  const existing = id ? agendaItems.find(a => a.id === id) : null;
  const canEdit = !existing || agendaCanEdit(existing);
  agendaForm.querySelectorAll("input, select, textarea").forEach(el => { el.disabled = !canEdit; });
  document.querySelectorAll(".agenda-type-btn").forEach(b => { b.disabled = !canEdit; });
  document.querySelector("#agenda-form button[type=submit]").style.display = canEdit ? "" : "none";

  if (existing) {
    document.getElementById("agenda-modal-title").textContent = canEdit ? t("agenda.editTitle") : existing.title;
    document.getElementById("agenda-id").value = existing.id;
    document.getElementById("agenda-field-title").value = existing.title;
    document.getElementById("agenda-field-date").value = existing.itemDate;
    document.getElementById("agenda-field-time").value = existing.itemTime ? existing.itemTime.slice(0, 5) : "";
    document.getElementById("agenda-field-end").value = existing.endTime ? existing.endTime.slice(0, 5) : "";
    document.getElementById("agenda-field-tz").value = agendaItemTz(existing);
    document.getElementById("agenda-field-location").value = existing.location || "";
    document.getElementById("agenda-field-notes").value = existing.notes || "";
    document.getElementById("agenda-field-status").value = existing.status || "agendada";
    const ci = document.getElementById("agenda-client-info");
    ci.style.display = existing.bookedByClient ? "" : "none";
    ci.textContent = existing.bookedByClient ? `🌐 Agendado pelo cliente pelo link online — ${existing.clientName} · ${existing.clientEmail} · ${existing.clientPhone}` : "";
    document.getElementById("agenda-status-wrap").style.display = "";
    renderAgendaConsultorOptions(existing.consultorId);
    renderAgendaGuests(existing.participantIds || []);
    agendaSetLead(existing.leadId);
    setAgendaType(existing.type);
    agendaBtnDelete.style.display = canEdit ? "inline-block" : "none";
  } else {
    document.getElementById("agenda-modal-title").textContent = t("agenda.newTitle");
    document.getElementById("agenda-id").value = "";
    document.getElementById("agenda-field-date").value = presetDate || dashCalendarSelectedDate;
    if (opts.time) document.getElementById("agenda-field-time").value = opts.time;
    let lastTz = "";
    try { lastTz = localStorage.getItem(AGENDA_TZ_KEY) || ""; } catch (err) { /* sem storage */ }
    document.getElementById("agenda-field-tz").value = AGENDA_TZS[lastTz] ? lastTz : "America/Sao_Paulo";
    document.getElementById("agenda-status-wrap").style.display = "none";
    document.getElementById("agenda-client-info").style.display = "none";
    renderAgendaConsultorOptions(null);
    renderAgendaGuests([]);
    agendaSetLead(opts.leadId || null);
    if (opts.leadId) {
      const lead = leads.find(l => l.id === opts.leadId);
      if (lead) document.getElementById("agenda-field-title").value = `Reunião com ${lead.name}`;
    }
    setAgendaType("reuniao");
    agendaBtnDelete.style.display = "none";
  }

  agendaModalBackdrop.classList.add("open");
  agendaUpdateTzPreview();
  document.getElementById("agenda-field-title").focus();
}
/* mostra, ao lado do horário digitado, quanto dá no outro fuso */
function agendaUpdateTzPreview() {
  const el = document.getElementById("agenda-tz-preview");
  const time = document.getElementById("agenda-field-time").value;
  const tz = document.getElementById("agenda-field-tz").value;
  if (!time) { el.textContent = "Sem horário definido: o compromisso fica como dia todo."; return; }
  const item = {
    itemDate: document.getElementById("agenda-field-date").value || new Date().toISOString().slice(0, 10),
    itemTime: time, endTime: document.getElementById("agenda-field-end").value || null, tz,
  };
  el.textContent = agendaTimeText(item);
}
["agenda-field-time", "agenda-field-end", "agenda-field-tz", "agenda-field-date"].forEach(id => {
  document.getElementById(id).addEventListener("input", agendaUpdateTzPreview);
  document.getElementById(id).addEventListener("change", agendaUpdateTzPreview);
});
/* quem pode alterar o item: criador, responsável, ADM e Gerente (convidado só vê) */
function agendaCanEdit(a) {
  if (!session) return false;
  return session.role === "ADM" || session.role === "Gerente" || a.createdBy === session.id || a.consultorId === session.id;
}
/* compromissos do mesmo dia que se sobrepõem em horário para o responsável ou convidados */
function agendaFindConflicts(item) {
  const span = agendaItemSpan(item);
  if (!span) return [];
  const people = new Set([item.consultorId, ...(item.participantIds || [])].filter(Boolean));
  if (!people.size) return [];
  return agendaItems.filter(o => {
    if (o.id === item.id || !o.itemTime || o.type === "aviso") return false;
    if (o.status === "cancelada" || o.status === "remarcada") return false;
    const os = agendaItemSpan(o);
    if (!(span.start < os.end && os.start < span.end)) return false;
    return [o.consultorId, ...(o.participantIds || [])].some(p => p && people.has(p));
  });
}

function closeAgendaModal() { agendaModalBackdrop.classList.remove("open"); }

document.getElementById("agenda-modal-close").addEventListener("click", closeAgendaModal);
document.getElementById("agenda-btn-cancel").addEventListener("click", closeAgendaModal);
agendaModalBackdrop.addEventListener("click", e => { if (e.target === agendaModalBackdrop) closeAgendaModal(); });

let agendaSaving = false;
function agendaToast(msg) {
  let el = document.getElementById("ag-toast");
  if (!el) { el = document.createElement("div"); el.id = "ag-toast"; el.className = "aluno-toast"; document.body.appendChild(el); }
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(agendaToast.timer);
  agendaToast.timer = setTimeout(() => el.classList.remove("show"), 4500);
}
agendaForm.addEventListener("submit", async e => {
  e.preventDefault();
  const id = document.getElementById("agenda-id").value;
  const existing = id ? agendaItems.find(a => a.id === id) : null;
  const consultorId = document.getElementById("agenda-field-consultor").value || null;
  const data = {
    id: id || uid(),
    title: document.getElementById("agenda-field-title").value.trim(),
    type: agendaFieldType.value,
    itemDate: document.getElementById("agenda-field-date").value,
    itemTime: document.getElementById("agenda-field-time").value || null,
    endTime: document.getElementById("agenda-field-end").value || null,
    tz: document.getElementById("agenda-field-tz").value,
    location: document.getElementById("agenda-field-location").value.trim(),
    leadId: document.getElementById("agenda-field-lead").value || null,
    status: existing ? document.getElementById("agenda-field-status").value : "agendada",
    participantIds: Array.from(document.querySelectorAll("#agenda-guests input:checked")).map(i => i.value).filter(v => v !== consultorId),
    consultorId,
    notes: document.getElementById("agenda-field-notes").value.trim(),
    done: existing ? existing.done : false,
    createdBy: existing ? existing.createdBy : session.id,
  };
  if (data.endTime && data.itemTime && data.endTime <= data.itemTime) { alert("O término precisa ser depois do início."); return; }
  try { localStorage.setItem(AGENDA_TZ_KEY, data.tz); } catch (err) { /* sem storage */ }
  if (agendaSaving) return;
  if (data.status === "agendada" || !existing) {
    const conflicts = agendaFindConflicts(data);
    if (conflicts.length) {
      /* mesmo título, dia e horário = provável duplicado; o resto é choque de agendas */
      const sameAs = c => c.title.trim().toLowerCase() === data.title.toLowerCase() && c.itemDate === data.itemDate && c.itemTime === data.itemTime;
      const dupes = conflicts.filter(sameAs).length;
      const groups = new Map();
      conflicts.forEach(c => {
        const line = `• ${formatDate(c.itemDate)} · ${agendaTimeText(c)} · ${c.title}`;
        groups.set(line, (groups.get(line) || 0) + 1);
      });
      const list = Array.from(groups).slice(0, 4).map(([line, n]) => n > 1 ? `${line} (${n}×)` : line).join("\n");
      const head = dupes ? `Já existe${dupes > 1 ? "m" : ""} ${dupes} reunião(ões) igual(is) a esta (mesmo título, dia e horário):` : "Choque de horário com:";
      if (!confirm(`${head}\n${list}\n\nSalvar mesmo assim?`)) return;
    }
  }

  /* trava o botão enquanto salva: clique duplo não pode criar dois compromissos */
  agendaSaving = true;
  const submitBtn = agendaForm.querySelector("button[type=submit]");
  submitBtn.disabled = true;
  let saved;
  try { saved = await saveAgendaItemRemote(data); }
  finally { agendaSaving = false; submitBtn.disabled = false; }
  if (!saved) { alert(t("agenda.saveError")); return; }

  if (existing) {
    const idx = agendaItems.findIndex(a => a.id === id);
    if (idx >= 0) agendaItems[idx] = saved; else agendaItems.push(saved);
  } else {
    agendaItems.push(saved);
  }

  dashCalendarSelectedDate = saved.itemDate;
  renderDashCalendar();
  renderDashAgendaDay();
  closeAgendaModal();
  /* a Agenda pula para o dia salvo (senão o compromisso "some" quando é de outra semana) */
  if (typeof agendaFocusDate === "function") agendaFocusDate(saved.itemDate);
  if (typeof renderAgendaScreen === "function") renderAgendaScreen();
  if (typeof fichaRefreshIfOpen === "function") fichaRefreshIfOpen();
  agendaToast(`Salvo: ${saved.title} · ${formatDate(saved.itemDate)}${saved.itemTime ? " · " + agendaTimeText(saved) : ""}`);

  if (existing && existing.status !== "realizada" && saved.status === "realizada") agendaOfferMoveDeal(saved);
});

/* reunião realizada: oferece avançar o negócio do lead para "Reunião feita" */
function agendaOfferMoveDeal(item) {
  if (!item.leadId) return;
  const deal = deals.find(d => d.leadId === item.leadId);
  const target = STAGES.find(s => s.id === "negociacao");
  if (!deal || !target || isClosedStage(deal.stage)) return;
  if (STAGES.findIndex(s => s.id === deal.stage) >= STAGES.findIndex(s => s.id === target.id)) return;
  if (confirm(`Mover o negócio de ${deal.name} para "${stageLabel(target.label)}" no Pipeline?`)) moveDeal(deal.id, target.id);
}

agendaBtnDelete.addEventListener("click", async () => {
  const id = document.getElementById("agenda-id").value;
  if (!id || !confirm(t("agenda.confirmDelete"))) return;
  agendaItems = agendaItems.filter(a => a.id !== id);
  renderDashCalendar();
  renderDashAgendaDay();
  closeAgendaModal();
  if (typeof renderAgendaScreen === "function") renderAgendaScreen();
  await deleteAgendaItemRemote(id);
});

/* ---- barra lateral do dashboard: aviso do time (ADM edita) ---- */
function renderTeamMessagePanel() {
  const isAdmin = !!(session && session.role === "ADM");
  document.getElementById("btn-edit-team-message").style.display = isAdmin ? "" : "none";
  const body = document.getElementById("dash-team-message-body");
  const visible = teamAnnouncement.message && announcementTargetsMe(teamAnnouncement);
  body.innerHTML = visible
    ? `<p class="dash-team-message-text">${escapeHtml(teamAnnouncement.message)}</p>` +
      (isAdmin ? `<p class="dash-team-message-to">Para: ${escapeHtml(announcementRecipientsLabel(teamAnnouncement.recipients))}</p>` : "")
    : `<p class="dash-team-message-empty">Nenhum aviso no momento.</p>`;
}

const teamMessageModalBackdrop = document.getElementById("team-message-modal-backdrop");
const teamMessageForm = document.getElementById("team-message-form");

function renderTeamMessageRecipients(selected) {
  const box = document.getElementById("team-message-recipients");
  const all = selected.includes("todos");
  box.innerHTML = ANNOUNCE_RECIPIENTS.map(r => `
    <label class="ag-guest"><input type="checkbox" value="${r.key}" ${selected.includes(r.key) ? "checked" : ""} ${all && r.key !== "todos" ? "disabled" : ""}><span>${r.label}</span></label>`).join("");
}
document.getElementById("team-message-recipients").addEventListener("change", e => {
  const checked = Array.from(document.querySelectorAll("#team-message-recipients input:checked")).map(i => i.value);
  /* "Todos" é exclusivo: marcado, desmarca e trava os outros */
  renderTeamMessageRecipients(checked.includes("todos") ? ["todos"] : checked);
});
function openTeamMessageModal() {
  document.getElementById("team-message-field-text").value = teamAnnouncement.message || "";
  renderTeamMessageRecipients(teamAnnouncement.recipients && teamAnnouncement.recipients.length ? teamAnnouncement.recipients : ["todos"]);
  teamMessageModalBackdrop.classList.add("open");
  document.getElementById("team-message-field-text").focus();
}
function closeTeamMessageModal() { teamMessageModalBackdrop.classList.remove("open"); }

document.getElementById("btn-edit-team-message").addEventListener("click", openTeamMessageModal);
document.getElementById("team-message-modal-close").addEventListener("click", closeTeamMessageModal);
document.getElementById("team-message-btn-cancel").addEventListener("click", closeTeamMessageModal);
teamMessageModalBackdrop.addEventListener("click", e => { if (e.target === teamMessageModalBackdrop) closeTeamMessageModal(); });

teamMessageForm.addEventListener("submit", async e => {
  e.preventDefault();
  const message = document.getElementById("team-message-field-text").value.trim();
  const recipients = Array.from(document.querySelectorAll("#team-message-recipients input:checked")).map(i => i.value);
  if (message && !recipients.length) { alert("Escolha pelo menos um destinatário."); return; }
  teamAnnouncement.message = message;
  teamAnnouncement.recipients = recipients.length ? recipients : ["todos"];
  renderTeamMessagePanel();
  closeTeamMessageModal();
  const ok = await updateTeamAnnouncementRemote(message, teamAnnouncement.recipients);
  if (!ok) alert("Não foi possível enviar o aviso.");
});

/* ---- barra lateral do dashboard: follow-ups pendentes do pipeline ---- */
function renderDashFollowupsPanel() {
  const panel = document.getElementById("dash-aviso-followup");
  const todayIso = new Date().toISOString().slice(0, 10);

  const items = deals
    .filter(d => !isClosedStage(d.stage) && d.followUpAt)
    .map(d => ({ deal: d, overdue: d.followUpAt < todayIso, today: d.followUpAt === todayIso }))
    .filter(it => it.overdue || it.today)
    .sort((a, b) => a.deal.followUpAt.localeCompare(b.deal.followUpAt))
    .slice(0, 8);

  if (!items.length) {
    panel.style.display = "none";
    return;
  }
  panel.style.display = "";

  document.getElementById("dash-followup-list").innerHTML = `<div class="dash-aviso-list">${items.map(it => `
    <div class="dash-aviso-item${it.overdue ? " is-overdue" : ""}" data-deal-id="${it.deal.id}">
      <span class="dash-aviso-item-title">${escapeHtml(it.deal.name)}</span>
      <span class="dash-aviso-item-meta">${it.overdue ? "Atrasado" : "Hoje"} · ${formatDate(it.deal.followUpAt)}</span>
    </div>`).join("")}</div>`;

  document.getElementById("dash-followup-list").querySelectorAll(".dash-aviso-item").forEach(el => {
    el.style.cursor = "pointer";
    el.addEventListener("click", () => {
      const dl = deals.find(x => x.id === el.dataset.dealId);
      if (dl && dl.leadId) { openFicha(dl.leadId); return; }
      if (!canAccessView("pipeline")) return;
      switchView("pipeline");
      openDealModal(el.dataset.dealId);
    });
  });
}

/* ---- barra lateral do dashboard: financeiro vencido (a pagar/receber) ---- */
function renderDashFinanceiroVencidoPanel() {
  const panel = document.getElementById("dash-aviso-financeiro");
  if (!hasModuleAccess(session.role, "financeiro")) {
    panel.style.display = "none";
    return;
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const overdueReceivables = receivables.filter(r => !r.paid && r.dueDate && r.dueDate < todayIso);
  const overdueExpenses = expenses.filter(e => !e.paid && e.dueDate && e.dueDate < todayIso);

  const items = [
    ...overdueReceivables.map(r => ({
      title: `${r.clientName || "Cliente"} — a receber`, value: currency(r.amount), date: r.dueDate, leadId: leadIdOfDeal(r.dealId),
    })),
    ...overdueExpenses.map(e => ({
      title: `${e.description} — a pagar`, value: currency(e.amount), date: e.dueDate,
    })),
  ].sort((a, b) => a.date.localeCompare(b.date)).slice(0, 8);

  if (!items.length) {
    panel.style.display = "none";
    return;
  }
  panel.style.display = "";

  document.getElementById("dash-financeiro-vencido-list").innerHTML = `<div class="dash-aviso-list">${items.map(it => `
    <div class="dash-aviso-item is-overdue">
      <span class="dash-aviso-item-title">${leadLink(it.leadId, it.title)}</span>
      <span class="dash-aviso-item-meta">Venceu em ${formatDate(it.date)} · ${it.value}</span>
    </div>`).join("")}</div>`;
}

/* ============================================================
   USUÁRIOS (somente ADM)
   ============================================================ */
let users = [];

const userModalBackdrop = document.getElementById("user-modal-backdrop");
const userForm = document.getElementById("user-form");
const userBtnDelete = document.getElementById("user-btn-delete");
const usersTbody = document.getElementById("users-tbody");
const usersEmpty = document.getElementById("users-empty");
/* segunda função (opcional) para qualquer função principal, exceto ADM */
function fillSecondaryRoleSelect(primary, current) {
  const sel = document.getElementById("user-field-secondary");
  const opts = [...CONFIGURABLE_ROLES, "Sócio"].filter(r => r !== primary);
  sel.innerHTML = `<option value="">Nenhuma</option>` + opts.map(r => `<option value="${r}">${r}</option>`).join("");
  sel.value = opts.includes(current) ? current : "";
}
const userFieldRole = document.getElementById("user-field-role");
const permissionsTbody = document.getElementById("permissions-tbody");

function renderRoleOptions() {
  userFieldRole.innerHTML = ROLES.map(r => `<option value="${r}">${r}</option>`).join("");
}

function renderUsers() {
  usersTbody.innerHTML = "";
  /* inativos ficam fora da lista; só aparecem se o ADM marcar "Mostrar inativos" (para poder reativar) */
  const showInactive = !!(document.getElementById("users-show-inactive") || {}).checked;
  const shownUsers = users.filter(u => showInactive || u.active !== false);
  usersEmpty.style.display = shownUsers.length === 0 ? "block" : "none";

  shownUsers.slice().sort((a, b) => a.name.localeCompare(b.name)).forEach(u => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td class="cell-primary">${escapeHtml(u.name)}</td>
      <td class="cell-muted">${escapeHtml(u.email)}</td>
      <td><span class="badge ${u.role === "ADM" ? "badge-role-adm" : "badge-neutral"}">${escapeHtml(u.role)}</span>${u.secondary_role ? ` <span class="badge badge-neutral">+ ${escapeHtml(u.secondary_role)}</span>` : ""}</td>
      <td class="cell-muted">${escapeHtml((teams.find(tm => tm.id === u.team_id) || {}).name || "—")}</td>
      <td><span class="badge ${u.active ? "badge-good" : "badge-danger"}">${u.active ? t("users.statusActive") : t("users.statusInactive")}</span></td>
      <td class="cell-actions">›</td>
    `;
    tr.addEventListener("click", () => openUserModal(u.id));
    usersTbody.appendChild(tr);
  });

  renderUsersDashboard();
  renderTeams();
  if (typeof renderInfluencerLinks === "function") renderInfluencerLinks();
}

/* ---- times (Brasil, Time Latinos...) ---- */
let teams = [];
function teamFromDb(r) { return { id: r.id, name: r.name, managerId: r.manager_id || null, countries: r.countries || [] }; }
async function loadTeams() {
  const { data, error } = await supabase.from("teams").select("*").order("name");
  if (error) { console.error("Erro ao carregar times:", error); return []; }
  return data.map(teamFromDb);
}
function teamCountryLabel(code) { const c = COUNTRIES.find(x => x.code === code); return c ? `${c.flag} ${c.name}` : code; }
function renderTeams() {
  const tbody = document.getElementById("teams-tbody");
  if (!tbody) return;
  tbody.innerHTML = teams.map(tm => {
    const mgr = users.find(u => u.id === tm.managerId);
    const members = users.filter(u => u.team_id === tm.id && u.active);
    return `<tr data-id="${tm.id}">
      <td class="cell-primary">${escapeHtml(tm.name)}</td>
      <td class="cell-muted">${escapeHtml(mgr ? mgr.name : "—")}</td>
      <td class="cell-muted">${escapeHtml(tm.countries.map(teamCountryLabel).join(", ") || "—")}</td>
      <td class="cell-muted">${escapeHtml(members.map(m => m.name).join(", ") || "—")}</td>
      <td class="cell-actions">${session && session.role === "ADM" ? "›" : ""}</td>
    </tr>`;
  }).join("");
  tbody.querySelectorAll("tr").forEach(tr => tr.addEventListener("click", () => { if (session && session.role === "ADM") openTeamModal(tr.dataset.id); }));
}
const teamModalBackdrop = document.getElementById("team-modal-backdrop");
function openTeamModal(id) {
  const tm = teams.find(x => x.id === id);
  if (!tm) return;
  document.getElementById("team-id").value = tm.id;
  document.getElementById("team-field-name").value = tm.name;
  document.getElementById("team-field-manager").innerHTML = `<option value="">—</option>` + users.filter(u => u.active)
    .sort((a, b) => a.name.localeCompare(b.name)).map(u => `<option value="${u.id}">${escapeHtml(u.name)} (${escapeHtml(u.role)})</option>`).join("");
  document.getElementById("team-field-manager").value = tm.managerId || "";
  document.getElementById("team-field-countries").innerHTML = COUNTRIES.map(c => `<label class="team-country"><input type="checkbox" value="${c.code}" ${tm.countries.includes(c.code) ? "checked" : ""}> ${c.flag} ${escapeHtml(c.name)}</label>`).join("");
  teamModalBackdrop.classList.add("open");
}
function closeTeamModal() { teamModalBackdrop.classList.remove("open"); }
document.getElementById("team-modal-close").addEventListener("click", closeTeamModal);
document.getElementById("team-btn-cancel").addEventListener("click", closeTeamModal);
teamModalBackdrop.addEventListener("click", e => { if (e.target === teamModalBackdrop) closeTeamModal(); });
document.getElementById("team-form").addEventListener("submit", async e => {
  e.preventDefault();
  const tm = teams.find(x => x.id === document.getElementById("team-id").value);
  if (!tm) return;
  const name = document.getElementById("team-field-name").value.trim();
  if (!name) return;
  const patch = {
    name, manager_id: document.getElementById("team-field-manager").value || null,
    countries: [...document.querySelectorAll("#team-field-countries input:checked")].map(i => i.value),
  };
  const { error } = await supabase.from("teams").update(patch).eq("id", tm.id);
  if (error) { console.error(error); alert(t("users.teamSaveError")); return; }
  Object.assign(tm, { name: patch.name, managerId: patch.manager_id, countries: patch.countries });
  renderTeams(); renderUsers();
  closeTeamModal();
});

function renderUsersDashboard() {
  document.getElementById("users-stat-total").textContent = users.length;
  document.getElementById("users-stat-active").textContent = users.filter(u => u.active).length;
  document.getElementById("users-stat-adm").textContent = users.filter(u => u.role === "ADM").length;
}

/* influenciador: o nome do login e a origem são o mesmo texto (a visibilidade dos leads usa isso, além do link de divulgação).
   O campo de nome NUNCA fica travado: no celular um campo travado (readOnly) não abre o teclado e não dá para renomear.
   Quem mantém nome e origem ligados é a sincronização abaixo: digitar o nome escolhe sozinho a origem de mesmo nome (ou
   "Criar origem com o nome acima" se não existir) e escolher uma origem preenche o nome. "Mesmo nome" = mesmo texto sem
   maiúsculas, espaços e pontuação (é assim que o banco compara), então "Marcelo Nievinski" já liga à origem "marcelonievinski". */
const infNorm = x => String(x || "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
function refreshInfluencerOriginField(role, currentName) {
  const wrap = document.getElementById("user-inf-origin-wrap");
  const sel = document.getElementById("user-field-inf-origin");
  const nameInput = document.getElementById("user-field-name");
  const preview = document.getElementById("user-inf-origin-preview");
  const show = role === "Influencer";
  wrap.style.display = show ? "" : "none";
  nameInput.readOnly = false;
  nameInput.oninput = null;
  if (preview) preview.textContent = "";
  if (!show) return;
  const origens = SOURCES.filter(s => sourceInfluencerConfig[s] && sourceInfluencerConfig[s].isInfluencer);
  const origemDoNome = n => origens.find(s => infNorm(s) === infNorm(n)) || "";
  sel.innerHTML = `<option value="">Criar origem com o nome acima</option>` + origens.map(s => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join("");

  /* origem que este login usa hoje (pelo nome gravado): se o nome mudar, ela deixa de aparecer para ele, a não ser que esteja ligada no quadro de vínculos */
  const gravado = users.find(x => x.id === document.getElementById("user-id").value);
  const origemHoje = gravado && gravado.role === "Influencer" ? origemDoNome(gravado.name) : "";
  const explica = () => {
    if (!preview) return;
    const nome = nameInput.value.trim();
    let txt = "";
    if (nome) txt = sel.value
      ? `Ao salvar, o login fica ligado à origem existente "${sel.value}".`
      : `Ao salvar, será criada a origem nova "${nome}" (de influenciador, com comissão zerada até você configurar em Gerenciar origens).`;
    if (origemHoje && sel.value !== origemHoje && !(typeof influencerLinks !== "undefined" && influencerLinks[origemHoje] === gravado.id)) {
      const n = leads.filter(l => l.source === origemHoje || l.source2 === origemHoje).length;
      if (n) txt += ` Atenção: a origem "${origemHoje}" (${n} lead${n === 1 ? "" : "s"}) só aparecia para este login por ter o mesmo nome. Depois de salvar, ligue-a a ele no quadro "Influenciadores: origem ↔ login" para ele continuar vendo.`;
    }
    preview.textContent = txt;
  };

  sel.value = origemDoNome(currentName);
  nameInput.oninput = () => { sel.value = origemDoNome(nameInput.value); explica(); };
  sel.onchange = () => { if (sel.value) nameInput.value = sel.value; explica(); };
  explica();
}

function openUserModal(id) {
  const u = users.find(u => u.id === id);
  if (!u) return;
  userForm.reset();
  renderRoleOptions();

  const isLastAdmin = u.role === "ADM" && users.filter(x => x.role === "ADM" && x.active).length === 1;

  document.getElementById("user-id").value = u.id;
  document.getElementById("user-field-name").value = u.name;
  document.getElementById("user-field-email").value = u.email;
  document.getElementById("user-field-role").value = u.role;
  document.getElementById("user-field-active").checked = !!u.active;
  fillSecondaryRoleSelect(u.role, u.secondary_role || "");
  const teamSel = document.getElementById("user-field-team");
  teamSel.innerHTML = `<option value="">${escapeHtml(t("users.noTeam"))}</option>` + teams.map(tm => `<option value="${tm.id}">${escapeHtml(tm.name)}</option>`).join("");
  teamSel.value = u.team_id || "";
  const showTeam = r => r === "Consultor" || r === "Gerente";
  document.getElementById("user-team-wrap").style.display = showTeam(u.role) ? "" : "none";
  refreshInfluencerOriginField(u.role, u.name);
  document.getElementById("user-field-role").onchange = ev => {
    document.getElementById("user-team-wrap").style.display = showTeam(ev.target.value) ? "" : "none";
    fillSecondaryRoleSelect(ev.target.value, document.getElementById("user-field-secondary").value);
    refreshInfluencerOriginField(ev.target.value, document.getElementById("user-field-name").value);
  };
  document.getElementById("user-field-role").disabled = isLastAdmin;
  document.getElementById("user-field-active").disabled = isLastAdmin;
  document.getElementById("user-adm-hint").style.display = isLastAdmin ? "block" : "none";
  userBtnDelete.style.display = (u.id === session.id || isLastAdmin) ? "none" : "inline-block";

  userModalBackdrop.classList.add("open");
  document.getElementById("user-field-name").focus();
}

function closeUserModal() { userModalBackdrop.classList.remove("open"); }

document.getElementById("users-show-inactive").addEventListener("change", () => renderUsers());
document.getElementById("btn-new-user").addEventListener("click", () => {
  alert(t("users.createInfoAlert"));
});
document.getElementById("user-modal-close").addEventListener("click", closeUserModal);
document.getElementById("user-btn-cancel").addEventListener("click", closeUserModal);
userModalBackdrop.addEventListener("click", e => { if (e.target === userModalBackdrop) closeUserModal(); });

document.getElementById("user-btn-reset-password").addEventListener("click", async () => {
  const id = document.getElementById("user-id").value;
  const u = users.find(u => u.id === id);
  if (!u) return;
  if (!confirm(`${t("users.confirmSendReset1")} ${u.name} (${u.email})?`)) return;

  const btn = document.getElementById("user-btn-reset-password");
  const original = btn.textContent;
  btn.disabled = true;
  btn.textContent = t("users.sending");

  const { error } = await supabase.auth.resetPasswordForEmail(u.email, {
    redirectTo: `${window.location.origin}${window.location.pathname.replace(/index\.html$/, "")}redefinir-senha.html`,
  });

  btn.disabled = false;
  btn.textContent = original;

  if (error) {
    alert(t("users.resetSendError"));
    return;
  }
  alert(`${t("users.resetSentSuccess")} ${u.email}.`);
});

userForm.addEventListener("submit", async e => {
  e.preventDefault();
  const id = document.getElementById("user-id").value;
  const u = users.find(u => u.id === id);
  if (!u) return;

  const role = document.getElementById("user-field-role").value;
  const active = document.getElementById("user-field-active").checked;
  const wasLastAdmin = u.role === "ADM" && users.filter(x => x.role === "ADM" && x.active).length === 1;
  if (wasLastAdmin && (role !== "ADM" || !active)) {
    alert(t("users.cantRemoveLastAdmin"));
    return;
  }

  u.name = document.getElementById("user-field-name").value.trim();
  if (role === "Influencer") {
    const escolhida = document.getElementById("user-field-inf-origin").value;
    if (escolhida && infNorm(escolhida) !== infNorm(u.name)) u.name = escolhida;   /* nome e origem só diferem em maiúsculas/espaços: mantém o que foi digitado */
    /* origem ainda não existe: cria, já marcada como de influenciador (a comissão se configura em Gerenciar origens) */
    const existente = SOURCES.find(x => infNorm(x) === infNorm(u.name));
    if (!existente && u.name) {
      SOURCES.push(u.name);
      sourceInfluencerConfig[u.name] = { isInfluencer: true, commissionPct: 0, mode: "percentage", fixedAm: 0, fixedPm: 0, isPaid: false };
      await addSourceRemote(u.name);
      await updateSourceInfluencerRemote(u.name, sourceInfluencerConfig[u.name]);
    } else if (existente && !(sourceInfluencerConfig[existente] || {}).isInfluencer) {
      const cfg = sourceInfluencerConfig[existente] || { commissionPct: 0, mode: "percentage", fixedAm: 0, fixedPm: 0, isPaid: false };
      cfg.isInfluencer = true;
      sourceInfluencerConfig[existente] = cfg;
      await updateSourceInfluencerRemote(existente, cfg);
    }
  }
  u.role = role;
  u.active = active;
  u.team_id = (role === "Consultor" || role === "Gerente") ? (document.getElementById("user-field-team").value || null) : null;
  const secondary = document.getElementById("user-field-secondary").value || null;
  u.secondary_role = secondary && secondary !== role ? secondary : null;

  renderUsers();
  closeUserModal();
  await updateUserProfile(u.id, { name: u.name, role: u.role, active: u.active, teamId: u.team_id, secondaryRole: u.secondary_role });
  renderTeams();
});

userBtnDelete.addEventListener("click", async () => {
  const id = document.getElementById("user-id").value;
  if (!id) return;
  const u = users.find(u => u.id === id);
  if (u.role === "ADM" && users.filter(x => x.role === "ADM" && x.active).length === 1) {
    alert(t("users.cantDeactivateLastAdmin"));
    return;
  }
  if (!confirm(`${t("users.confirmDeactivate1")} "${u.name}"${t("users.confirmDeactivate2")}`)) return;
  u.active = false;
  renderUsers();
  closeUserModal();
  await updateUserProfile(u.id, { name: u.name, role: u.role, active: false });
});

/* ============================================================
   PERMISSÕES POR FUNÇÃO (somente ADM)
   ============================================================ */
function renderPermissionsTable() {
  permissionsTbody.innerHTML = "";

  const admRow = document.createElement("tr");
  admRow.innerHTML = `
    <td class="perm-role-name">ADM</td>
    <td colspan="8" class="perm-locked">${t("users.fullAccessFixed")}</td>
  `;
  permissionsTbody.appendChild(admRow);

  CONFIGURABLE_ROLES.forEach(role => {
    const tr = document.createElement("tr");
    const rolePerms = rolePermissions[role] || {};
    const cells = MODULES.map(m => `
      <td>
        <input type="checkbox" data-role="${role}" data-module="${m.id}" ${rolePerms[m.id] ? "checked" : ""}>
      </td>
    `).join("");
    tr.innerHTML = `<td class="perm-role-name">${escapeHtml(role)}</td>${cells}`;
    permissionsTbody.appendChild(tr);
  });

  permissionsTbody.querySelectorAll('input[type="checkbox"]').forEach(cb => {
    cb.addEventListener("change", async () => {
      await setModuleAccess(cb.dataset.role, cb.dataset.module, cb.checked);
    });
  });
}

/* ============================================================
   GLOBAL: Escape closes any open modal
   ============================================================ */
document.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  if (modalBackdrop.classList.contains("open")) closeDealModal();
  if (leadModalBackdrop.classList.contains("open")) closeLeadModal();
  if (document.getElementById("subview-cotacao-builder").classList.contains("active") && !document.getElementById("quote-doc-overlay").hidden) {
    document.getElementById("quote-doc-overlay").hidden = true;
  } else if (document.getElementById("subview-cotacao-builder").classList.contains("active")) {
    openQuoteList();
    renderQuotes();
  }
  if (productModalBackdrop.classList.contains("open")) closeProductModal();
  if (userModalBackdrop.classList.contains("open")) closeUserModal();
  if (assignModalBackdrop.classList.contains("open")) closeAssignModal();
  if (importModalBackdrop.classList.contains("open")) closeImportModal();
  if (sourcesModalBackdrop.classList.contains("open")) closeSourcesModal();
  if (rotationModalBackdrop.classList.contains("open")) closeRotationModal();
  if (adSpendModalBackdrop.classList.contains("open")) closeAdSpendModal();
  if (transferModalBackdrop.classList.contains("open")) closeTransferModal();
  if (teamModalBackdrop.classList.contains("open")) closeTeamModal();
  if (goalsModalBackdrop.classList.contains("open")) closeGoalsModal();
  if (collaboratorModalBackdrop.classList.contains("open")) closeCollaboratorModal();
  if (followUpModalBackdrop.classList.contains("open")) closeFollowUpModal();
  if (notesModalBackdrop.classList.contains("open")) closeNotesModal();
  if (teamMessageModalBackdrop.classList.contains("open")) closeTeamMessageModal();
  if (formModalBackdrop.classList.contains("open")) closeFormModal();
  if (agendaModalBackdrop.classList.contains("open")) closeAgendaModal();
  if (contractModalBackdrop.classList.contains("open")) closeContractModal();
  if (studentAccessModalBackdrop.classList.contains("open")) closeStudentAccessModal();
  closeRowMenu();
});

/* ============================================================
   LINK DIRETO — endereços que abrem o CRM já no lugar certo, depois do login:
     /?apresentacao=<id>                       → Apresentações, com a apresentação aberta em tela cheia (botão "🔗 Link" do cartão)
     /?guia=<consultor|influenciador|manifesto> → Regras e guias, naquele guia (botão "🔗 Copiar link" da tela)
   O pedido fica guardado na aba (sessionStorage) antes de ir para a tela de login e sai da barra de endereço, para não
   abrir de novo ao recarregar. Vale por 30 minutos. Quem não tem acesso recebe um aviso, nunca o conteúdo.
   ============================================================ */
const LINK_DIRETO_KEY = "crm-link-direto";
const LINK_DIRETO_VALIDADE_MS = 30 * 60 * 1000;
function linkDiretoCapturar() {
  try {
    const q = new URLSearchParams(location.search);
    const apresentacao = q.get("apresentacao"), guia = q.get("guia");
    if (!apresentacao && !guia) return;
    sessionStorage.setItem(LINK_DIRETO_KEY, JSON.stringify({ apresentacao, guia, em: Date.now() }));
    q.delete("apresentacao"); q.delete("guia");
    const resto = q.toString();
    history.replaceState(null, "", location.pathname + (resto ? `?${resto}` : "") + location.hash);
  } catch (e) { /* sem sessionStorage: o link só funciona com o CRM já aberto */ }
}
async function linkDiretoAbrir() {
  let alvo = null;
  try { alvo = JSON.parse(sessionStorage.getItem(LINK_DIRETO_KEY) || "null"); sessionStorage.removeItem(LINK_DIRETO_KEY); } catch (e) { alvo = null; }
  if (!alvo || !(Date.now() - (alvo.em || 0) < LINK_DIRETO_VALIDADE_MS)) return;
  if (alvo.apresentacao) {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(alvo.apresentacao)) return;   /* só confere o formato; quem decide se existe e se pode ver é a lista carregada com as regras do banco */
    if (!canAccessView("apresentacoes")) { agendaToast("Você não tem acesso às Apresentações."); return; }
    switchView("apresentacoes");
    if (typeof aprAbrirPorId === "function") await aprAbrirPorId(alvo.apresentacao);
  } else if (alvo.guia) {
    if (!/^[a-z0-9_-]{1,40}$/.test(alvo.guia)) return;
    if (!canAccessView("regras")) { agendaToast("Você não tem acesso às Regras e guias."); return; }
    if (typeof regrasIr === "function") regrasIr("", alvo.guia); else switchView("regras");
  }
}
/* copia um texto para a área de transferência (com plano B para navegador sem permissão); devolve true/false */
async function crmCopiarLink(texto) {
  try {
    if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(texto); return true; }
  } catch (e) { /* tenta o plano B */ }
  const ta = document.createElement("textarea");
  ta.value = texto; ta.setAttribute("readonly", ""); ta.style.cssText = "position:fixed;top:0;left:0;opacity:0";
  document.body.appendChild(ta); ta.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
  ta.remove();
  if (!ok) window.prompt("Copie o link (Ctrl+C):", texto);
  return ok;
}

/* ============================================================
   INIT (assíncrono — busca tudo do Supabase antes de renderizar)
   ============================================================ */
(async () => {
  linkDiretoCapturar();   /* antes de qualquer ida para o login: o endereço pedido não pode se perder */
  session = await getSession();
  if (!session) {
    window.location.href = "login.html";
    return;
  }
  session = await viewAsPrepare(session);   /* ADM vendo como outra função (ver-como.js) */

  await loadRolePermissions();
  await loadWaFirstMessage().catch(() => {});   /* texto pré-programado do botão de WhatsApp dos leads */

  [users, leads, deals, quotes, catalog, SOURCES, STAGES, EXPENSE_CATEGORIES, expenses, commissions, influencerCommissions, adSpend, receivables, commissionSettings, enrollments, collaborators, teamAnnouncement, forms, formSubmissions, agendaItems, contracts, menuConfig, rotationSettings, schools, schoolCities, schoolTransfers, saleSplits, schoolCommissions, teams, openFollowups, monthlyGoals, catalogFolders] = await Promise.all([
    loadUsers(),
    loadLeads(),
    loadDeals(),
    loadQuotes(),
    loadCatalog(),
    loadSources(),
    loadPipelineStages(),
    loadExpenseCategories(),
    loadExpenses(),
    loadCommissions(),
    loadInfluencerCommissions(),
    loadAdSpend(),
    loadReceivables(),
    loadCommissionSettings(),
    loadEnrollments(),
    loadCollaborators(),
    loadTeamAnnouncement(),
    loadForms(),
    loadFormSubmissions(),
    loadAgendaItems(),
    loadContracts(),
    loadMenuConfig(),
    loadRotationSettings(),
    loadSchools(),
    loadSchoolCities(),
    loadSchoolTransfers(),
    loadSaleSplits(),
    loadSchoolCommissions(),
    loadTeams(),
    loadOpenFollowups(),
    loadMonthlyGoals(),
    loadCatalogFolders(),
  ]);
  cfRecomputeAll();

  renderSessionChip();
  refreshEnrUnread();
  initSidebarToggle();
  applyMenuStructure(menuConfig);
  initNavigation();
  refreshMenuChevrons();
  initMenuEditor();
  initContractTemplatesButton();
  renderStageOptions();
  renderPipelineFilterOptions();
  renderBoard();
  boardScrollRecover();   /* página recarregada há pouco: devolve a rolagem do quadro */
  renderLeadFilterOptions();
  renderLeads();
  startAutoRefreshLeadsDeals();
  if (typeof startAgendaReminders === "function") startAgendaReminders();
  renderQuotes();
  renderCatalogList();
  quoteMontaDestinos();
  quoteMontaCatalogo();
  initFinanceiroSubtabs();
  renderExpenseFilterOptions();
  renderFinanceiroOverview();
  renderReceivables();
  renderExpenses();
  renderCommissions();
  renderInfluencerCommissions();
  renderAdSpend();
  renderSchoolTransfers();
  renderEnrollments();
  renderCollaborators();
  renderFormsList();
  renderContractsList();
  if (session.role === "ADM") {
    renderUsers();
    renderPermissionsTable();
  }

  viewAsInitUi();
  if (typeof regrasInitBadge === "function") regrasInitBadge();
  document.body.style.visibility = "visible";
  showTeamAnnouncementPopup();
  linkDiretoAbrir();   /* ?apresentacao=... / ?guia=...: vai direto para o que o link pediu */
})();
