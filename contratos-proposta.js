/* ============================================================
   CONTRATO COM A COTAÇÃO (lado da equipe) — "Gerar contrato" cria um
   link único em 3 etapas pro cliente: preencher os dados, ler a
   cotação + contrato e assinar com um código enviado ao e-mail.
   Aqui ficam: prévia antes de confirmar, link, acompanhamento do status,
   contrato assinado em PDF e o cadastro dos modelos (ADM).
   Depende de script.js (session, leads, quotes, contracts, enrollments,
   t, escapeHtml, statusLabel, currency, CONTRACT_STATUS_BADGE...) e de
   contrato-modelo.js. A página do cliente é proposta-publica.html.
   ============================================================ */

let contractTemplates = [];
let proposalCurrent = null;   /* { mode: "new"|"manage", quote?, contractId?, template? } */

async function loadContractTemplates() {
  const { data, error } = await supabase.from("contract_templates").select("*").order("created_at", { ascending: false });
  if (error) { console.error("Erro ao carregar modelos de contrato:", error); return []; }
  contractTemplates = data;
  return data;
}
const activeContractTemplate = () => contractTemplates.find(tp => tp.ativo) || null;

function proposalUrl(token) { return `${window.location.origin}/proposta-publica.html?t=${token}`; }

/* ---------------- dados do cliente a partir do cadastro ---------------- */
function proposalPrefill(quote) {
  const lead = quote.leadId ? leads.find(l => l.id === quote.leadId) : null;
  const en = quote.leadId
    ? enrollments.filter(e => e.leadId === quote.leadId).sort((a, b) => b.createdAt - a.createdAt)[0]
    : null;
  return {
    nome: (en && en.name) || (lead && lead.name) || quote.client || "",
    email: (en && en.email) || (lead && lead.email) || quote.email || "",
    telefone: (en && en.phone) || (lead && leadPhoneText(lead)) || "",
    cpf: en ? en.cpf : "",
    documento: en ? en.passportNumber : "",
    data_nascimento: en ? (en.birthDate || "") : "",
    nacionalidade: en ? (en.nationality || "") : "",
    rua: en ? en.addressStreet : "", numero: en ? en.addressNumber : "", complemento: en ? en.addressComplement : "",
    bairro: en ? en.addressNeighborhood : "", cidade: en ? en.addressCity : "", estado: en ? en.addressState : "",
    cep: en ? en.addressZip : "",
    contato_emergencia_nome: en ? (en.emergencyName || "") : "",
    contato_emergencia_telefone: en ? en.emergencyPhone : "",
    passaporte_expedicao: en ? (en.passportIssueDate || "") : "", passaporte_validade: en ? (en.passportExpiryDate || "") : "",
    data_chegada: en ? (en.arrivalDate || "") : "",
  };
}

/* dados do cliente para o contrato em papel: o que o cliente já preencheu no link, completado com o cadastro.
   Vírgula sobrando no fim de um campo de endereço ("Rua X,") não vira ",," no contrato. */
function proposalDadosEfetivos(c, quote) {
  const base = quote ? proposalPrefill(quote) : {};
  const proprios = {};
  Object.entries(c.dadosCliente || {}).forEach(([k, v]) => { if (String(v == null ? "" : v).trim()) proprios[k] = v; });
  const d = { ...base, ...proprios };
  ["rua", "numero", "complemento", "bairro", "cidade"].forEach(k => { if (typeof d[k] === "string") d[k] = d[k].trim().replace(/[\s,;]+$/, ""); });
  return d;
}

function proposalQuoteForDoc(q) {
  return {
    numero: q.numero, client: q.client, email: q.email, items_detail: q.itemsDetail || [], value: q.value,
    emissao: q.emissao, validade: q.validade, consultor_name: q.consultorName, consultor_email: q.consultorEmail,
  };
}

const proposalFieldLabel = key => {
  const campo = [...CONTRATO_CAMPOS, ...CONTRATO_CAMPOS_DERIVADOS].find(c => `cliente.${c.key}` === key);
  return campo ? campo.label : key;
};

/* ---------------- modal ---------------- */
const proposalBackdrop = document.getElementById("proposal-modal-backdrop");
const proposalFrame = document.getElementById("proposal-frame");
proposalFrame.setAttribute("sandbox", "allow-same-origin allow-modals");

function proposalSetError(msg) {
  const el = document.getElementById("proposal-error");
  el.textContent = msg || "";
  el.style.display = msg ? "block" : "none";
}
function closeProposalModal() { proposalBackdrop.classList.remove("open"); proposalCurrent = null; }
document.getElementById("proposal-modal-close").addEventListener("click", closeProposalModal);
document.getElementById("proposal-close").addEventListener("click", closeProposalModal);
proposalBackdrop.addEventListener("click", e => { if (e.target === proposalBackdrop) closeProposalModal(); });

function proposalInfoHtml(parts) {
  return parts.filter(Boolean).map(([k, v]) => `<div><small>${escapeHtml(k)}</small><b>${escapeHtml(v)}</b></div>`).join("");
}

/* prévia ANTES de confirmar: contrato preenchido com o que já existe no cadastro */
async function openProposalForQuote(quote) {
  proposalCurrent = { mode: "new", quote };
  proposalSetError("");
  document.getElementById("proposal-modal-title").textContent = t("contracts.proposalTitle");
  document.getElementById("proposal-link-row").style.display = "none";
  ["proposal-print", "proposal-cancel-contract", "proposal-download-paper", "proposal-upload-signed", "proposal-signedfile-row", "proposal-clientcopy-row"].forEach(id => { document.getElementById(id).style.display = "none"; });
  const confirmBtn = document.getElementById("proposal-confirm");
  confirmBtn.style.display = ""; confirmBtn.disabled = true;
  document.getElementById("proposal-pending").style.display = "none";
  proposalFrame.srcdoc = "";
  document.getElementById("proposal-info").innerHTML = "";
  proposalBackdrop.classList.add("open");

  await loadContractTemplates();
  const tpl = activeContractTemplate();
  if (!tpl) { proposalSetError(t("contracts.proposalNoTemplate")); return; }
  proposalCurrent.template = tpl;

  const dados = proposalPrefill(quote);
  const qdoc = proposalQuoteForDoc(quote);
  const ctx = contratoContexto({ dados, numero: "—", cotacao: qdoc });
  proposalFrame.srcdoc = contratoMontarDocumento({ templateHtml: tpl.html, ctx, cotacao: qdoc, marcarPendentes: true });

  document.getElementById("proposal-info").innerHTML = proposalInfoHtml([
    [t("contracts.clientData"), dados.nome || quote.client],
    quote.numero ? [t("contracts.quoteNumber"), quote.numero] : null,
    [t("common.value"), currency(quote.value)],
    [t("contracts.model"), `${tpl.nome} · ${t("contracts.version")} ${tpl.versao}`],
  ]);
  const pend = contratoPendentes(tpl.html, ctx).filter(k => k.startsWith("cliente."));
  const pendEl = document.getElementById("proposal-pending");
  if (pend.length) {
    pendEl.textContent = `${t("contracts.proposalPending")} ${pend.map(proposalFieldLabel).join(", ")}.`;
    pendEl.style.display = "block";
  }
  confirmBtn.disabled = false;
}

document.getElementById("proposal-confirm").addEventListener("click", async () => {
  if (!proposalCurrent || proposalCurrent.mode !== "new") return;
  const { quote, template } = proposalCurrent;
  const btn = document.getElementById("proposal-confirm");
  btn.disabled = true;
  proposalSetError("");
  const { data, error } = await supabase.from("contracts").insert({
    lead_id: quote.leadId || null, quote_id: quote.id, title: `Contrato — ${quote.client}`, content: "", value: quote.value,
    status: "Aguardando assinatura", modo: "proposta", template_id: template.id, created_by: session.id,
  }).select().single();
  if (error || !data) {
    console.error("Erro ao gerar contrato:", error);
    btn.disabled = false;
    proposalSetError(t("contracts.proposalCreateError"));
    return;
  }
  const c = contractFromDb(data);
  contracts.unshift(c);
  renderContractsList();
  renderQuoteContractsPanel(quote);
  openProposalManage(c.id);
});

/* contrato já gerado: link, status, e o documento (ou o assinado) */
async function openProposalManage(contractId) {
  const c = contracts.find(x => x.id === contractId);
  if (!c) return;
  proposalCurrent = { mode: "manage", contractId };
  proposalSetError("");
  document.getElementById("proposal-modal-title").textContent = `${t("contracts.proposalTitle")} · ${c.numero}`;
  document.getElementById("proposal-confirm").style.display = "none";
  document.getElementById("proposal-pending").style.display = "none";
  const quote = c.quoteId ? quotes.find(q => q.id === c.quoteId) : null;
  const lead = c.leadId ? leads.find(l => l.id === c.leadId) : null;

  const linkRow = document.getElementById("proposal-link-row");
  const waiting = c.status === "Aguardando assinatura";
  linkRow.style.display = waiting ? "" : "none";
  if (waiting) document.getElementById("proposal-link").value = proposalUrl(c.publicToken);
  document.getElementById("proposal-cancel-contract").style.display = waiting ? "" : "none";
  /* excluir (inclusive contrato já assinado): só ADM e Gerente */
  document.getElementById("proposal-delete").style.display = session && ["ADM", "Gerente"].includes(session.role) ? "" : "none";
  document.getElementById("proposal-print").style.display = c.status === "Assinado" ? "" : "none";
  /* assinatura tradicional: qualquer um baixa o contrato para assinar; marcar como assinado (sobe a cópia) é só ADM e Gerente */
  document.getElementById("proposal-download-paper").style.display = waiting ? "" : "none";
  document.getElementById("proposal-upload-signed").style.display = waiting && proposalCanRegisterPaper() ? "" : "none";
  const copiaRow = document.getElementById("proposal-signedfile-row");
  const temCopia = c.status === "Assinado" && c.assinaturaTipo === "fisica" && !!c.pdfAssinadoPath;
  copiaRow.style.display = temCopia ? "flex" : "none";
  document.getElementById("proposal-signedfile-text").textContent = temCopia ? `📎 ${t("contracts.signedCopyLabel")}` : "";
  /* o cliente pode enviar o contrato assinado pelo próprio link: fica aguardando a conferência da equipe */
  const temEnvioCliente = c.status === "Aguardando assinatura" && !!c.copiaClientePath;
  document.getElementById("proposal-clientcopy-row").style.display = temEnvioCliente ? "flex" : "none";
  document.getElementById("proposal-clientcopy-text").textContent = temEnvioCliente
    ? `📎 ${t("contracts.clientCopyLabel").replace("{d}", proposalDiaBr(c.copiaClienteEm))}` : "";

  document.getElementById("proposal-info").innerHTML = proposalInfoHtml([
    [t("contracts.contractNumber"), c.numero],
    [t("contracts.clientData"), (lead && lead.name) || (quote && quote.client) || "—"],
    quote && quote.numero ? [t("contracts.quoteNumber"), quote.numero] : null,
    [t("common.value"), currency(c.value)],
    [t("common.status"), statusLabel(c.status)],
    c.status === "Assinado" && c.signerName ? [t("contracts.signedBy"), `${c.signerName}${c.signedAt ? ` · ${new Date(c.signedAt).toLocaleString("pt-BR")}` : ""}`] : null,
    c.status === "Assinado" && c.assinaturaTipo === "fisica" ? [t("contracts.signedMode"), t("contracts.signedModePaper")] : null,
  ]);
  proposalBackdrop.classList.add("open");
  renderProposalPassport(c);

  if (c.status === "Assinado" && c.snapshot) {
    const s = c.snapshot;
    const ctx = contratoContexto({ dados: s.cliente, numero: s.contrato.numero, assinadoEm: s.contrato.assinado_em, cotacao: s.cotacao });
    proposalFrame.srcdoc = contratoMontarDocumento({ templateHtml: s.template_html, ctx, cotacao: s.cotacao, snapshot: s });
    return;
  }
  if (c.status === "Cancelado") { proposalFrame.srcdoc = ""; return; }

  if (!contractTemplates.length) await loadContractTemplates();
  const tpl = contractTemplates.find(x => x.id === c.templateId);
  if (!tpl) { proposalFrame.srcdoc = ""; return; }
  const filled = Object.values(c.dadosCliente || {}).some(Boolean);
  const dados = filled ? c.dadosCliente : (quote ? proposalPrefill(quote) : {});
  const qdoc = quote ? proposalQuoteForDoc(quote) : null;
  const ctx = contratoContexto({ dados, numero: c.numero, cotacao: qdoc });
  proposalFrame.srcdoc = contratoMontarDocumento({ templateHtml: tpl.html, ctx, cotacao: qdoc, marcarPendentes: !filled });
  if (!filled) {
    const el = document.getElementById("proposal-pending");
    el.textContent = t("contracts.waitingClient");
    el.style.display = "block";
  }
}

document.getElementById("proposal-copy").addEventListener("click", async () => {
  const url = document.getElementById("proposal-link").value;
  try { await navigator.clipboard.writeText(url); alert(t("contracts.proposalCopied")); }
  catch (err) { document.getElementById("proposal-link").select(); prompt(t("common.copyLinkPrompt"), url); }
});

document.getElementById("proposal-whatsapp").addEventListener("click", () => {
  const c = proposalCurrent && contracts.find(x => x.id === proposalCurrent.contractId);
  if (!c) return;
  const lead = c.leadId ? leads.find(l => l.id === c.leadId) : null;
  let digits = lead ? String(leadPhoneText(lead)).replace(/\D/g, "") : "";
  if (digits && lead && (lead.countryCode || "BR") === "BR" && !digits.startsWith("55") && digits.length >= 10 && digits.length <= 11) digits = "55" + digits;
  const msg = `Olá${lead ? `, ${lead.name.split(" ")[0]}` : ""}! Segue o link com a sua cotação e o contrato. São 3 passos rápidos: seus dados, leitura do contrato e a assinatura com um código enviado ao seu e-mail:\n${proposalUrl(c.publicToken)}`;
  window.open(`https://wa.me/${digits}?text=${encodeURIComponent(msg)}`, "_blank", "noopener");
});

document.getElementById("proposal-cancel-contract").addEventListener("click", async () => {
  const c = proposalCurrent && contracts.find(x => x.id === proposalCurrent.contractId);
  if (!c || !confirm(t("contracts.confirmCancelProposal"))) return;
  const { error } = await supabase.from("contracts").update({ status: "Cancelado", updated_at: new Date().toISOString() }).eq("id", c.id);
  if (error) { console.error("Erro ao cancelar contrato:", error); proposalSetError(t("contracts.proposalCreateError")); return; }
  c.status = "Cancelado";
  renderContractsList();
  const q = c.quoteId ? quotes.find(x => x.id === c.quoteId) : null;
  if (q) renderQuoteContractsPanel(q);
  closeProposalModal();
});

document.getElementById("proposal-print").addEventListener("click", () => {
  if (proposalFrame.srcdoc) contratoImprimir(proposalFrame.srcdoc);
});

/* ---------------- lista de contratos do cliente (dentro da cotação) ---------------- */
function renderQuoteContractsPanel(quote) {
  const panel = document.getElementById("q-contracts-panel");
  const list = document.getElementById("q-contracts-list");
  const leadId = quote ? quote.leadId : null;
  if (!quote || (!leadId && !contracts.some(c => c.quoteId === quote.id))) { panel.style.display = "none"; return; }
  const mine = contracts
    .filter(c => (leadId && c.leadId === leadId) || c.quoteId === quote.id)
    .sort((a, b) => b.createdAt - a.createdAt);
  panel.style.display = "";
  if (!mine.length) { list.innerHTML = `<p class="muted-note" style="padding:0 20px 16px;">${escapeHtml(t("contracts.listEmpty"))}</p>`; return; }
  list.innerHTML = mine.map(c => `
    <div class="q-contract-row">
      <span class="q-contract-num">${escapeHtml(c.numero || "—")}</span>
      <span class="q-contract-title">${escapeHtml(c.title)}</span>
      <span class="cell-muted">${currency(c.value)}</span>
      <span class="badge ${CONTRACT_STATUS_BADGE[c.status] || "badge-neutral"}">${escapeHtml(statusLabel(c.status))}</span>
      <button type="button" class="btn btn-ghost btn-sm" data-open-contract="${c.id}">${escapeHtml(t("contracts.open"))}</button>
    </div>`).join("");
}
document.getElementById("q-contracts-list").addEventListener("click", e => {
  const btn = e.target.closest("[data-open-contract]");
  if (!btn) return;
  const c = contracts.find(x => x.id === btn.dataset.openContract);
  if (!c) return;
  if (c.modo === "proposta") openProposalManage(c.id);
  else { switchView("contratos"); openContractModal(c.id); }
});

/* ============================================================
   MODELOS DE CONTRATO (só ADM)
   ============================================================ */
const templatesBackdrop = document.getElementById("templates-modal-backdrop");
const CONTRATO_VARS_CONHECIDAS = [
  ...CONTRATO_CAMPOS.map(c => `cliente.${c.key}`),
  ...CONTRATO_CAMPOS_DERIVADOS.map(c => `cliente.${c.key}`),
  "contrato.numero", "contrato.data_assinatura",
  "cotacao.numero", "cotacao.total", "cotacao.consultor", "cotacao.emissao", "cotacao.validade",
];

function templatesSetError(msg) {
  const el = document.getElementById("template-error");
  el.textContent = msg || "";
  el.style.display = msg ? "block" : "none";
}

function renderTemplatesList() {
  const el = document.getElementById("templates-list");
  if (!contractTemplates.length) { el.innerHTML = `<p class="muted-note">${escapeHtml(t("contracts.templatesNone"))}</p>`; return; }
  el.innerHTML = contractTemplates.map(tp => `
    <div class="template-row">
      <span class="template-name">${escapeHtml(tp.nome)} <small>${escapeHtml(t("contracts.version"))} ${tp.versao}</small></span>
      <span class="cell-muted">${new Date(tp.created_at).toLocaleDateString("pt-BR")}</span>
      ${tp.ativo ? `<span class="badge badge-good">${escapeHtml(t("contracts.templateActive"))}</span>` : `<button type="button" class="btn btn-ghost btn-sm" data-activate-template="${tp.id}">${escapeHtml(t("contracts.templateActivate"))}</button>`}
    </div>`).join("");
}

async function activateContractTemplate(id) {
  /* o índice permite um ativo só: desativa o atual antes de ativar o novo */
  let r = await supabase.from("contract_templates").update({ ativo: false }).eq("ativo", true);
  if (r.error) return r.error;
  r = await supabase.from("contract_templates").update({ ativo: true }).eq("id", id);
  return r.error;
}

async function openTemplatesModal() {
  templatesSetError("");
  document.getElementById("template-frame").style.display = "none";
  document.getElementById("template-vars").style.display = "none";
  await loadContractTemplates();
  renderTemplatesList();
  templatesBackdrop.classList.add("open");
}
document.getElementById("btn-contract-templates").addEventListener("click", openTemplatesModal);
document.getElementById("templates-modal-close").addEventListener("click", () => templatesBackdrop.classList.remove("open"));
templatesBackdrop.addEventListener("click", e => { if (e.target === templatesBackdrop) templatesBackdrop.classList.remove("open"); });

document.getElementById("templates-list").addEventListener("click", async e => {
  const btn = e.target.closest("[data-activate-template]");
  if (!btn) return;
  const err = await activateContractTemplate(btn.dataset.activateTemplate);
  if (err) { console.error("Erro ao ativar modelo:", err); templatesSetError(t("contracts.proposalCreateError")); return; }
  await loadContractTemplates();
  renderTemplatesList();
});

document.getElementById("template-html").addEventListener("input", () => {
  const vars = contratoVariaveis(document.getElementById("template-html").value);
  const box = document.getElementById("template-vars");
  if (!vars.length) { box.style.display = "none"; return; }
  const unknown = vars.filter(v => !CONTRATO_VARS_CONHECIDAS.includes(v));
  box.textContent = `${t("contracts.templateUsed")} ${vars.join(", ")}.${unknown.length ? ` ${t("contracts.templateUnknown")} ${unknown.join(", ")}.` : ""}`;
  box.style.display = "block";
});

document.getElementById("template-preview").addEventListener("click", () => {
  const html = document.getElementById("template-html").value;
  if (!html.trim()) return;
  const sample = {
    nome: "Maria Exemplo da Silva", cpf: "000.000.000-00", documento: "AB123456", data_nascimento: "1995-05-20", nacionalidade: "Brasileira",
    rua: "Rua das Flores", numero: "100", complemento: "ap. 12", bairro: "Centro", cidade: "Curitiba", estado: "PR", cep: "80000-000", telefone: "+55 41 99999-0000",
    email: "maria@email.com", contato_emergencia_nome: "João Exemplo", contato_emergencia_telefone: "+55 41 98888-0000",
  };
  const cot = { numero: "2026-0001", client: sample.nome, items_detail: [{ nome: "Curso exemplo", qtd: 25, preco: 100, total: 2500, subs: [{ nome: "Material", valor: 0 }] }], value: 2500, emissao: new Date().toISOString().slice(0, 10), consultor_name: "Consultor" };
  const ctx = contratoContexto({ dados: sample, numero: "2026-0001", cotacao: cot });
  const frame = document.getElementById("template-frame");
  frame.style.display = "";
  frame.srcdoc = contratoMontarDocumento({ templateHtml: html, ctx, cotacao: cot, marcarPendentes: true });
});

document.getElementById("template-save").addEventListener("click", async () => {
  templatesSetError("");
  const nome = document.getElementById("template-name").value.trim();
  const html = document.getElementById("template-html").value;
  if (!nome || !html.trim()) { templatesSetError(t("contracts.templateEmpty")); return; }
  const versao = contractTemplates.filter(tp => tp.nome === nome).reduce((m, tp) => Math.max(m, tp.versao), 0) + 1;
  const { data, error } = await supabase.from("contract_templates").insert({ nome, versao, html, ativo: false, created_by: session.id }).select().single();
  if (error || !data) { console.error("Erro ao salvar modelo:", error); templatesSetError(t("contracts.proposalCreateError")); return; }
  if (document.getElementById("template-activate").checked) {
    const err = await activateContractTemplate(data.id);
    if (err) { console.error("Erro ao ativar modelo:", err); templatesSetError(t("contracts.proposalCreateError")); }
  }
  await loadContractTemplates();
  renderTemplatesList();
  document.getElementById("template-html").value = "";
  alert(t("contracts.templateSaved"));
});

/* só o ADM vê o botão de modelos */
function initContractTemplatesButton() {
  document.getElementById("btn-contract-templates").style.display = session && session.role === "ADM" ? "" : "none";
}


/* ============================================================
   NOVO CONTRATO = ESCOLHER UMA COTAÇÃO
   Não existe contrato sem cotação: a busca lista as cotações criadas
   e só segue adiante a que pode gerar contrato (aprovada, ligada a
   um lead e sem outro contrato ativo).
   ============================================================ */
const cqpickBackdrop = document.getElementById("cqpick-backdrop");

/* devolve o motivo de a cotação ainda não poder gerar contrato (ou null) */
function contractQuoteBlocker(q) {
  if (contracts.some(c => c.quoteId === q.id && c.status !== "Cancelado")) return "has-contract";
  if (!q.aprovadaEm) return t("quotes.needClientApproval");
  if (!q.leadId) return t("quotes.needLeadForContract");
  return null;
}

function renderContractQuotePicker() {
  const term = document.getElementById("cqpick-search").value.trim().toLowerCase();
  const list = quotes.filter(q => {
    if (!term) return true;
    return [q.client, q.email, q.consultorName, q.numero].join(" ").toLowerCase().includes(term);
  }).sort((a, b) => b.createdAt - a.createdAt).slice(0, 30);
  const el = document.getElementById("cqpick-list");
  if (!list.length) { el.innerHTML = `<p class="muted-note">${escapeHtml(t("contracts.pickQuoteEmpty"))}</p>`; return; }
  el.innerHTML = list.map(q => {
    const block = contractQuoteBlocker(q);
    const note = block === "has-contract" ? t("contracts.quoteHasContract") : block;
    return `
      <button type="button" class="cqpick-row${block ? " blocked" : ""}" data-quote="${q.id}">
        <span class="cqpick-num">${escapeHtml(q.numero || "—")}</span>
        <span class="cqpick-main"><b>${escapeHtml(q.client)}</b><small>${escapeHtml(q.email || "")}${q.consultorName ? ` · ${escapeHtml(q.consultorName)}` : ""}</small></span>
        <span class="cell-muted">${currency(q.value)}</span>
        <span class="badge ${q.aprovadaEm ? "badge-good" : "badge-neutral"}">${escapeHtml(q.aprovadaEm ? t("quotes.approvedByClient") : statusLabel(q.status))}</span>
        ${note ? `<span class="cqpick-note">${escapeHtml(note)}</span>` : ""}
      </button>`;
  }).join("");
}

async function openContractQuotePicker() {
  document.getElementById("cqpick-search").value = "";
  renderContractQuotePicker();
  /* confere no banco quais cotações o cliente já aprovou desde que a tela foi aberta */
  refreshAllQuoteApprovals().then(renderContractQuotePicker);
  cqpickBackdrop.classList.add("open");
  document.getElementById("cqpick-search").focus();
}
document.getElementById("btn-new-contract").addEventListener("click", openContractQuotePicker);
document.getElementById("cqpick-close").addEventListener("click", () => cqpickBackdrop.classList.remove("open"));
cqpickBackdrop.addEventListener("click", e => { if (e.target === cqpickBackdrop) cqpickBackdrop.classList.remove("open"); });
document.getElementById("cqpick-search").addEventListener("input", renderContractQuotePicker);

document.getElementById("cqpick-list").addEventListener("click", e => {
  const row = e.target.closest("[data-quote]");
  if (!row) return;
  const q = quotes.find(x => x.id === row.dataset.quote);
  if (!q) return;
  const block = contractQuoteBlocker(q);
  if (block === "has-contract") {
    const c = contracts.find(x => x.quoteId === q.id && x.status !== "Cancelado");
    cqpickBackdrop.classList.remove("open");
    if (c.modo === "proposta") openProposalManage(c.id); else openContractModal(c.id);
    return;
  }
  if (block) { alert(block); return; }
  cqpickBackdrop.classList.remove("open");
  openProposalForQuote(q);
});


/* ---------------- excluir contrato (ADM e Gerente; vale também para o assinado) ---------------- */
document.getElementById("proposal-delete").addEventListener("click", async () => {
  const c = proposalCurrent && contracts.find(x => x.id === proposalCurrent.contractId);
  if (!c || !session || !["ADM", "Gerente"].includes(session.role)) return;
  if (c.status === "Assinado") {
    /* contrato assinado: exige digitar o número, pois o aceite e o comprovante somem junto */
    const typed = prompt(`${t("contracts.confirmDeleteSigned")} (${c.numero})`);
    if (typed === null || typed.trim() !== c.numero) return;
  } else if (!confirm(`${t("contracts.confirmDeleteContract")} ${c.numero}?`)) return;

  const { data, error } = await supabase.from("contracts").delete().eq("id", c.id).select("id");
  if (error || !data || !data.length) {
    console.error("Erro ao excluir contrato:", error);
    proposalSetError(t("contracts.deleteError"));
    return;
  }
  contracts = contracts.filter(x => x.id !== c.id);
  renderContractsList();
  const q = c.quoteId ? quotes.find(x => x.id === c.quoteId) : null;
  if (q) renderQuoteContractsPanel(q);
  closeProposalModal();
});


/* ============================================================
   APROVAÇÃO DA COTAÇÃO PELO CLIENTE (link aprovacao-publica.html)
   ============================================================ */
const qaBackdrop = document.getElementById("qa-modal-backdrop");
let qaCurrentQuote = null;

function quoteApprovalUrl(token) { return `${window.location.origin}/aprovacao-publica.html?t=${token}`; }

/* traz do banco o estado de aprovação (o cliente aprova fora do sistema) */
async function refreshQuoteApproval(q) {
  const { data, error } = await supabase.from("quotes").select("status, aprovada_em, public_token").eq("id", q.id).maybeSingle();
  if (error) { console.error("Erro ao buscar aprovação da cotação:", error); return false; }
  if (!data) return false; /* a cotação ainda não está gravada no banco */
  q.status = data.status;
  q.aprovadaEm = data.aprovada_em ? new Date(data.aprovada_em).getTime() : null;
  q.publicToken = data.public_token || q.publicToken;
  return true;
}
async function refreshAllQuoteApprovals() {
  const { data, error } = await supabase.from("quotes").select("id, status, aprovada_em, public_token");
  if (error || !data) return;
  data.forEach(r => {
    const q = quotes.find(x => x.id === r.id);
    if (!q) return;
    q.status = r.status;
    q.aprovadaEm = r.aprovada_em ? new Date(r.aprovada_em).getTime() : null;
    q.publicToken = r.public_token || q.publicToken;
  });
}

function renderQuoteApprovalModal() {
  const q = qaCurrentQuote;
  if (!q) return;
  const box = document.getElementById("qa-status");
  if (q.aprovadaEm) {
    box.className = "public-message success";
    box.textContent = `${t("quotes.approvalDone")} ${new Date(q.aprovadaEm).toLocaleString("pt-BR")}.`;
  } else {
    box.className = "public-message info";
    box.textContent = t("quotes.approvalWaiting");
  }
  document.getElementById("qa-link").value = q.publicToken ? quoteApprovalUrl(q.publicToken) : "";
  document.getElementById("qa-contract").style.display = q.aprovadaEm && !contracts.some(c => c.quoteId === q.id && c.status !== "Cancelado") ? "" : "none";
}

async function openQuoteApprovalModal(q) {
  qaCurrentQuote = q;
  qaBackdrop.classList.add("open");
  renderQuoteApprovalModal();
  /* se a cotação ainda não está no banco, grava antes: o link (token) só existe depois de gravada */
  let saveError = null;
  if (!(await refreshQuoteApproval(q))) {
    const { error } = await supabase.from("quotes").upsert(quoteRowToDb(q));
    saveError = error;
    if (!error) await refreshQuoteApproval(q);
  }
  renderQuoteApprovalModal();
  renderQuotes();
  if (!q.publicToken) {
    const box = document.getElementById("qa-status");
    box.className = "public-message error";
    box.textContent = saveError
      ? "Não foi possível salvar a cotação para gerar o link: " + saveError.message
      : "Não foi possível gerar o link. Confira se a cotação foi salva e tente de novo.";
  }
}

document.getElementById("q-btn-aprovacao").addEventListener("click", () => {
  const quote = quotes.find(q => q.id === document.getElementById("q-id").value);
  if (!quote) { alert(t("quotes.saveFirst")); return; }
  openQuoteApprovalModal(quote);
});
document.getElementById("qa-modal-close").addEventListener("click", () => qaBackdrop.classList.remove("open"));
document.getElementById("qa-close").addEventListener("click", () => qaBackdrop.classList.remove("open"));
qaBackdrop.addEventListener("click", e => { if (e.target === qaBackdrop) qaBackdrop.classList.remove("open"); });
document.getElementById("qa-refresh").addEventListener("click", async () => {
  if (!qaCurrentQuote) return;
  await refreshQuoteApproval(qaCurrentQuote);
  renderQuoteApprovalModal();
  renderQuotes();
});
document.getElementById("qa-copy").addEventListener("click", async () => {
  const url = document.getElementById("qa-link").value;
  try { await navigator.clipboard.writeText(url); alert(t("contracts.proposalCopied")); }
  catch (err) { prompt(t("common.copyLinkPrompt"), url); }
});
document.getElementById("qa-whatsapp").addEventListener("click", () => {
  const q = qaCurrentQuote;
  if (!q || !q.publicToken) return;
  const lead = q.leadId ? leads.find(l => l.id === q.leadId) : null;
  let digits = lead ? String(leadPhoneText(lead)).replace(/\D/g, "") : "";
  if (digits && lead && (lead.countryCode || "BR") === "BR" && !digits.startsWith("55") && digits.length >= 10 && digits.length <= 11) digits = "55" + digits;
  const first = (lead ? lead.name : q.client || "").split(" ")[0];
  const msg = `Olá${first ? `, ${first}` : ""}! Segue a sua cotação${q.numero ? ` nº ${q.numero}` : ""}. Abra o link, leia e, se estiver de acordo, marque "li e concordo" e aprove:\n${quoteApprovalUrl(q.publicToken)}`;
  window.open(`https://wa.me/${digits}?text=${encodeURIComponent(msg)}`, "_blank", "noopener");
});
document.getElementById("qa-contract").addEventListener("click", () => {
  const q = qaCurrentQuote;
  if (!q) return;
  qaBackdrop.classList.remove("open");
  const blocker = contractQuoteBlocker(q);
  if (blocker && blocker !== "has-contract") { alert(blocker); return; }
  openProposalForQuote(q);
});


/* ---------------- passaporte enviado pelo cliente no link do contrato ---------------- */
function proposalPassportPath(c) {
  return (c.snapshot && c.snapshot.cliente && c.snapshot.cliente.passaporte_path) || (c.dadosCliente && c.dadosCliente.passaporte_path) || "";
}
function renderProposalPassport(c) {
  const row = document.getElementById("proposal-passport-row");
  const path = proposalPassportPath(c);
  row.style.display = path ? "flex" : "none";
  document.getElementById("proposal-passport-text").textContent = path ? `📎 ${t("enr.passportSent")}` : "";
}
function currentProposalContract() { return proposalCurrent ? contracts.find(x => x.id === proposalCurrent.contractId) : null; }

document.getElementById("proposal-passport-view").addEventListener("click", async () => {
  const c = currentProposalContract();
  const path = c && proposalPassportPath(c);
  if (!path) return;
  const { data, error } = await supabase.storage.from("passport-photos").createSignedUrl(path, 3600);
  if (error || !data) { proposalSetError(t("enr.passportError")); return; }
  window.open(data.signedUrl, "_blank", "noopener");
});
document.getElementById("proposal-passport-download").addEventListener("click", async () => {
  const c = currentProposalContract();
  const path = c && proposalPassportPath(c);
  if (!path) return;
  const { data: blob, error } = await supabase.storage.from("passport-photos").download(path);
  if (error || !blob) { console.error("Erro ao baixar passaporte:", error); proposalSetError(t("enr.passportError")); return; }
  const cli = (c.snapshot && c.snapshot.cliente) || c.dadosCliente || {};
  const who = (cli.nome || "cliente").replace(/[\\/:*?"<>|]+/g, " ").trim();
  const ext = (path.split(".").pop() || "jpg").toLowerCase();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = `Passaporte - ${who}.${ext}`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
});


/* ---------------- assinatura tradicional (em papel): baixar, assinar à mão, subir a cópia assinada ---------------- */
const proposalCanRegisterPaper = () => !!(session && ["ADM", "Gerente"].includes(session.role));
const proposalDiaBr = v => (v ? new Date(v).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "");

/* "Baixar para assinar": o contrato já com os dados do cliente, com linhas de assinatura e data, para salvar em PDF e mandar ao cliente */
document.getElementById("proposal-download-paper").addEventListener("click", async () => {
  const c = currentProposalContract();
  if (!c || c.status !== "Aguardando assinatura") return;
  proposalSetError("");
  if (!contractTemplates.length) await loadContractTemplates();
  const tpl = contractTemplates.find(x => x.id === c.templateId);
  if (!tpl) { proposalSetError(t("contracts.proposalNoTemplate")); return; }
  const quote = c.quoteId ? quotes.find(q => q.id === c.quoteId) : null;
  const dados = proposalDadosEfetivos(c, quote);
  const qdoc = quote ? proposalQuoteForDoc(quote) : null;
  const ctx = contratoContexto({ dados, numero: c.numero, cotacao: qdoc });
  /* só avisa dos campos obrigatórios (passaporte e complemento podem ficar em branco) */
  const faltam = contratoPendentes(tpl.html, ctx).filter(k => CONTRATO_CAMPOS.some(f => `cliente.${f.key}` === k && !f.optional));
  if (faltam.length && !confirm(`${t("contracts.paperMissing")}\n\n${faltam.map(proposalFieldLabel).join(", ")}\n\n${t("contracts.paperMissingAsk")}`)) return;
  const quem = String(dados.nome || (quote && quote.client) || "cliente").replace(/[\\/:*?"<>|]+/g, " ").trim();
  const html = contratoMontarDocumento({ templateHtml: tpl.html, ctx, cotacao: qdoc, papel: true, titulo: `Contrato ${c.numero} - ${quem}` });
  contratoImprimir(html);
  const dica = document.getElementById("proposal-pending");
  dica.textContent = t("contracts.paperDownloadHint");
  dica.style.display = "block";
});

/* janela de envio da cópia assinada */
const proposalSignedBackdrop = document.getElementById("proposal-signed-backdrop");
function proposalSignedSetError(msg) {
  const el = document.getElementById("proposal-signed-error");
  el.textContent = msg || "";
  el.style.display = msg ? "block" : "none";
}
function closeProposalSignedModal() { proposalSignedBackdrop.classList.remove("open"); }
document.getElementById("proposal-signed-x").addEventListener("click", closeProposalSignedModal);
document.getElementById("proposal-signed-cancel").addEventListener("click", closeProposalSignedModal);
proposalSignedBackdrop.addEventListener("click", e => { if (e.target === proposalSignedBackdrop) closeProposalSignedModal(); });

document.getElementById("proposal-upload-signed").addEventListener("click", () => {
  const c = currentProposalContract();
  if (!c || c.status !== "Aguardando assinatura" || !proposalCanRegisterPaper()) return;
  const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });   /* AAAA-MM-DD, dia de hoje no Brasil */
  const dateEl = document.getElementById("proposal-signed-date");
  /* se o cliente já mandou o arquivo, a data sugerida é o dia do envio (a equipe pode ajustar) */
  const diaEnvio = c.copiaClienteEm ? new Date(c.copiaClienteEm).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" }) : "";
  dateEl.value = diaEnvio && diaEnvio <= hoje ? diaEnvio : hoje; dateEl.max = hoje;
  const nota = document.getElementById("proposal-signed-clientnote");
  nota.textContent = c.copiaClientePath ? t("contracts.paperUseClientFile").replace("{d}", proposalDiaBr(c.copiaClienteEm)) : "";
  nota.style.display = c.copiaClientePath ? "" : "none";
  document.getElementById("proposal-signed-file").value = "";
  /* sem arquivo: só o ADM (é o que dispara venda e comissão); precisa de motivo */
  document.getElementById("proposal-signed-nofile-box").style.display = session && session.role === "ADM" ? "" : "none";
  document.getElementById("proposal-signed-nofile").checked = false;
  document.getElementById("proposal-signed-reason").value = "";
  document.getElementById("proposal-signed-reason-row").style.display = "none";
  document.getElementById("proposal-signed-confirm").disabled = false;
  document.getElementById("proposal-signed-confirm").textContent = t("contracts.paperConfirm");
  proposalSignedSetError("");
  proposalSignedBackdrop.classList.add("open");
});

document.getElementById("proposal-signed-nofile").addEventListener("change", e => {
  document.getElementById("proposal-signed-reason-row").style.display = e.target.checked ? "" : "none";
  if (e.target.checked) document.getElementById("proposal-signed-file").value = "";
});

document.getElementById("proposal-signed-confirm").addEventListener("click", async () => {
  const c = currentProposalContract();
  if (!c || c.status !== "Aguardando assinatura" || !proposalCanRegisterPaper()) return;
  const file = document.getElementById("proposal-signed-file").files[0];
  const dia = document.getElementById("proposal-signed-date").value;
  const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  const semArquivo = document.getElementById("proposal-signed-nofile").checked && session && session.role === "ADM";
  const motivo = document.getElementById("proposal-signed-reason").value.trim();
  const usaArquivoDoCliente = !file && !semArquivo && !!c.copiaClientePath;
  if (semArquivo && !motivo) { proposalSignedSetError(t("contracts.paperNoFileReasonRequired")); return; }
  if (!file && !usaArquivoDoCliente && !semArquivo) { proposalSignedSetError(t("contracts.paperFileRequired")); return; }
  const tipoOk = !file || file.type === "application/pdf" || /^image\//.test(file.type) || /\.(pdf|jpe?g|png|heic|webp)$/i.test(file.name);
  if (!tipoOk || (file && file.size > 15 * 1024 * 1024)) { proposalSignedSetError(t("contracts.paperFileBad")); return; }
  if (!dia || dia > hoje) { proposalSignedSetError(t("contracts.paperDateRequired")); return; }

  const btn = document.getElementById("proposal-signed-confirm");
  btn.disabled = true; btn.textContent = t("contracts.paperSending");
  proposalSignedSetError("");
  const ext = file ? ((file.name.split(".").pop() || "pdf").toLowerCase().replace(/[^a-z0-9]/g, "") || "pdf").slice(0, 5) : "";
  const path = semArquivo ? null : usaArquivoDoCliente ? c.copiaClientePath : `${c.id}/assinado-${Date.now()}.${ext}`;
  if (!usaArquivoDoCliente && !semArquivo) {
    const up = await supabase.storage.from("contract-pdfs").upload(path, file, { contentType: file.type || undefined, upsert: false });
    if (up.error) {
      console.error("Erro ao enviar o contrato assinado:", up.error);
      btn.disabled = false; btn.textContent = t("contracts.paperConfirm");
      proposalSignedSetError(t("contracts.paperSaveError"));
      return;
    }
  }
  const quote = c.quoteId ? quotes.find(q => q.id === c.quoteId) : null;
  const { error } = await supabase.rpc("register_manual_signature", { p_contract_id: c.id, p_pdf_path: path, p_signed_on: dia, p_dados: semArquivo ? { ...proposalDadosEfetivos(c, quote), motivo_sem_arquivo: motivo } : proposalDadosEfetivos(c, quote) });
  if (error) {
    console.error("Erro ao registrar a assinatura em papel:", error);
    if (!usaArquivoDoCliente && !semArquivo) await supabase.storage.from("contract-pdfs").remove([path]);   /* não deixa o arquivo solto (o do cliente fica) */
    btn.disabled = false; btn.textContent = t("contracts.paperConfirm");
    const msg = String(error.message || "");
    proposalSignedSetError(msg.includes("motivo_obrigatorio") ? t("contracts.paperNoFileReasonRequired") : msg.includes("sem_permissao") ? t("contracts.paperNoPermission")
      : msg.includes("contrato_indisponivel") ? t("contracts.paperUnavailable")
      : msg.includes("data_invalida") ? t("contracts.paperDateRequired") : t("contracts.paperSaveError"));
    return;
  }
  /* a assinatura cria/atualiza matrícula, venda e financeiro no banco: recarrega a página para tudo aparecer certo */
  alert(t("contracts.paperDone"));
  window.location.reload();
});

/* arquivos do contrato no Storage (cópia assinada e arquivo enviado pelo cliente): ver / baixar */
async function proposalFileOpen(path) {
  const { data, error } = await supabase.storage.from("contract-pdfs").createSignedUrl(path, 3600);
  if (error || !data) { console.error("Erro ao abrir o arquivo do contrato:", error); proposalSetError(t("contracts.signedCopyError")); return; }
  window.open(data.signedUrl, "_blank", "noopener");
}
async function proposalFileDownload(c, path, prefixo) {
  const { data: blob, error } = await supabase.storage.from("contract-pdfs").download(path);
  if (error || !blob) { console.error("Erro ao baixar o arquivo do contrato:", error); proposalSetError(t("contracts.signedCopyError")); return; }
  const cli = (c.snapshot && c.snapshot.cliente) || c.dadosCliente || {};
  const quem = String(cli.nome || "cliente").replace(/[\\/:*?"<>|]+/g, " ").trim();
  const ext = (path.split(".").pop() || "pdf").toLowerCase();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = `${prefixo} ${c.numero} - ${quem}.${ext}`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
document.getElementById("proposal-signedfile-view").addEventListener("click", () => {
  const c = currentProposalContract();
  if (c && c.pdfAssinadoPath) proposalFileOpen(c.pdfAssinadoPath);
});
document.getElementById("proposal-signedfile-download").addEventListener("click", () => {
  const c = currentProposalContract();
  if (c && c.pdfAssinadoPath) proposalFileDownload(c, c.pdfAssinadoPath, "Contrato assinado");
});
document.getElementById("proposal-clientcopy-view").addEventListener("click", () => {
  const c = currentProposalContract();
  if (c && c.copiaClientePath) proposalFileOpen(c.copiaClientePath);
});
document.getElementById("proposal-clientcopy-download").addEventListener("click", () => {
  const c = currentProposalContract();
  if (c && c.copiaClientePath) proposalFileDownload(c, c.copiaClientePath, "Contrato enviado pelo cliente");
});
