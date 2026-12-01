/* ============================================================
   INFLUENCIADORES: VÍNCULO ORIGEM ↔ LOGIN (tela Usuários, só ADM)
   O influenciador só vê os leads (e as comissões) da origem dele. Antes isso só funcionava quando o nome do login era IGUAL ao
   nome da origem. Aqui o ADM liga cada origem a um login (pelo e-mail), mesmo com nomes diferentes. O vínculo fica na tabela
   influencer_origens (migração 161) e o banco já o usa nas regras de leads, funil, comissões e no "Ver como".
   Sem vínculo, continua valendo o nome igual (e o plano do app / formulário próprio, como sempre).
   Carregado depois do script.js; usa users, SOURCES, sourceInfluencerConfig, leads, session, infNorm, t e escapeHtml só em tempo de uso.
   ============================================================ */

let influencerLinks = {};   /* origem -> id do login (tabela influencer_origens) */

async function loadInfluencerLinks() {
  const { data, error } = await supabase.from("influencer_origens").select("origem, user_id");
  if (error) { console.error("Erro ao carregar vínculos de influenciador:", error); return false; }
  influencerLinks = {};
  (data || []).forEach(r => { influencerLinks[r.origem] = r.user_id; });
  return true;
}

/* logins que podem receber uma origem de influenciador: função Influencer ou segunda função Influencer */
function infLinkLogins() {
  return users.filter(u => u.role === "Influencer" || u.secondary_role === "Influencer")
    .slice().sort((a, b) => a.name.localeCompare(b.name));
}
function infLinkLoginLabel(u) {
  const extra = u.role !== "Influencer" ? ` — ${u.role} + Influencer` : "";
  return `${u.name} · ${u.email}${extra}${u.active ? "" : ` (${t("users.statusInactive")})`}`;
}

function renderInfluencerLinks() {
  const tbody = document.getElementById("inf-links-tbody");
  if (!tbody) return;
  const origens = SOURCES.filter(s => sourceInfluencerConfig[s] && sourceInfluencerConfig[s].isInfluencer);
  const logins = infLinkLogins();
  document.getElementById("inf-links-empty").style.display = origens.length ? "none" : "block";

  tbody.innerHTML = origens.map(o => {
    const meus = leads.filter(l => l.source === o || l.source2 === o);
    const vendas = meus.filter(l => l.status === "Venda realizada").length;
    const linkedId = influencerLinks[o] || "";
    const linked = linkedId ? users.find(u => u.id === linkedId) : null;
    const auto = !linked ? logins.filter(u => u.active && infNorm(u.name) === infNorm(o)) : [];
    const status = linked
      ? `<span class="badge badge-good">${escapeHtml(t("users.infStatusLinked"))}</span>`
      : auto.length
        ? `<span class="badge badge-neutral">${escapeHtml(t("users.infStatusAuto"))}</span>`
        : `<span class="badge badge-warn">${escapeHtml(t("users.infStatusNone"))}</span>`;
    const opts = [`<option value="">${escapeHtml(auto.length ? `${t("users.infOptAuto")}: ${auto.map(u => u.email).join(", ")}` : t("users.infOptNone"))}</option>`]
      .concat(logins.filter(u => u.active || u.id === linkedId).map(u => `<option value="${u.id}"${u.id === linkedId ? " selected" : ""}>${escapeHtml(infLinkLoginLabel(u))}</option>`));
    return `<tr>
      <td class="cell-primary">${escapeHtml(o)}</td>
      <td class="cell-muted">${meus.length} (${vendas})</td>
      <td><select class="inf-link-select" data-origem="${escapeHtml(o)}" style="min-width:260px;max-width:100%;">${opts.join("")}</select></td>
      <td>${status}</td>
    </tr>`;
  }).join("");

  /* logins de influenciador que nenhuma origem alcança (nem por vínculo nem por nome igual) */
  const alcancados = new Set();
  origens.forEach(o => {
    if (influencerLinks[o]) alcancados.add(influencerLinks[o]);
    logins.filter(u => infNorm(u.name) === infNorm(o)).forEach(u => alcancados.add(u.id));
  });
  const soltos = logins.filter(u => u.active && !alcancados.has(u.id));
  const note = document.getElementById("inf-links-loose");
  if (note) {
    note.style.display = soltos.length ? "" : "none";
    note.innerHTML = soltos.length ? `${escapeHtml(t("users.infLoose"))} ${soltos.map(u => `<b>${escapeHtml(u.name)}</b> (${escapeHtml(u.email)})`).join(", ")}` : "";
  }
}

/* ao abrir a tela Usuários: busca os vínculos atuais e redesenha */
async function refreshInfluencerLinks() {
  renderInfluencerLinks();
  if (await loadInfluencerLinks()) renderInfluencerLinks();
}

document.getElementById("inf-links-tbody")?.addEventListener("change", async e => {
  const sel = e.target.closest(".inf-link-select");
  if (!sel) return;
  const origem = sel.dataset.origem, userId = sel.value;
  sel.disabled = true;
  const { error } = userId
    ? await supabase.from("influencer_origens").upsert({ origem, user_id: userId, created_by: session.id }, { onConflict: "origem" })
    : await supabase.from("influencer_origens").delete().eq("origem", origem);
  if (error) {
    if (error.code !== "VIEW_AS") { console.error("Erro ao salvar vínculo de influenciador:", error); alert(t("users.infSaveError")); }
    await loadInfluencerLinks();
  } else if (userId) influencerLinks[origem] = userId;
  else delete influencerLinks[origem];
  renderInfluencerLinks();
});
