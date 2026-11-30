/* Matrícula: "Dados para a escola" — e-mail pré-montado para a escola, com os dados do aluno e o nome da escola já preenchidos,
   pronto para copiar e colar (em inglês ou português).
   • Só leitura do sistema: lê o que está na janela da matrícula agora (inclusive alterações ainda não salvas) e não grava nada na matrícula.
   • O e-mail sai em inglês por padrão (as escolas são estrangeiras); a escolha de idioma e o nome da assinatura ficam lembrados neste navegador.
   • O texto pode ser ajustado à mão antes de copiar (trocar o idioma ou a assinatura refaz o texto do zero).
   • Depende de script.js/i18n.js: t(), currentEnrollmentForPassport(), session e dos campos enr-field-* da janela da matrícula. */
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const LANG_KEY = "enr-summary-lang";
  const SIGN_KEY = "enr-summary-sign";
  let lang = "en";
  try { const l = localStorage.getItem(LANG_KEY); if (l === "pt" || l === "en") lang = l; } catch (e) { /* sem armazenamento */ }

  /* textos do e-mail: o modelo é o e-mail que a equipe já mandava para as escolas */
  const TXT = {
    en: {
      greet: escola => `Dear ${escola ? escola + " " : ""}team,`,
      hope: "I hope this email finds you well.",
      anexos: temPassaporte => temPassaporte
        ? "the proof of payment for the enrollment fee and a copy of the passport"
        : "the proof of payment for the enrollment fee",
      intro: (anexos, nome) => `Please find attached ${anexos} for our student, ${nome}, from Peregrinos Intercâmbio.`,
      below: "Below are the student's registration details for your records so we can proceed with the enrollment process:",
      name: "Full Name", birth: "Date of Birth", nationality: "Nationality", nationalityValue: "Brazilian", cpf: "Tax ID (CPF)",
      passport: "Passport", passAttached: "Attached", passNo: "No.", passExpires: "expires", passMissing: "— (not uploaded yet)",
      email: "Email", phone: "Phone", address: "Address", zip: "ZIP Code", country: "Brazil", emergency: "Emergency Contact",
      closing: "Please let me know if you need any further information or additional documentation to issue the enrollment letters or confirm the student's placement.",
      regards: "Kind regards,", signPlaceholder: "[Your name]", agency: "Peregrinos Intercâmbio",
    },
    pt: {
      greet: escola => `Prezada equipe${escola ? " da " + escola : ""},`,
      hope: "Espero que estejam bem.",
      anexos: temPassaporte => temPassaporte
        ? "o comprovante de pagamento da taxa de matrícula e a cópia do passaporte"
        : "o comprovante de pagamento da taxa de matrícula",
      intro: (anexos, nome) => `Seguem em anexo ${anexos} do(a) nosso(a) aluno(a), ${nome}, da Peregrinos Intercâmbio.`,
      below: "Abaixo estão os dados de cadastro do aluno, para os registros de vocês, para que possamos dar andamento à matrícula:",
      name: "Nome completo", birth: "Data de nascimento", nationality: "Nacionalidade", nationalityValue: "Brasileiro(a)", cpf: "CPF",
      passport: "Passaporte", passAttached: "Anexado", passNo: "Nº", passExpires: "validade", passMissing: "— (ainda não enviado)",
      email: "E-mail", phone: "Telefone", address: "Endereço", zip: "CEP", country: "Brasil", emergency: "Contato de emergência",
      closing: "Por favor, avisem se precisarem de mais alguma informação ou documentação para emitir as cartas de matrícula ou confirmar a vaga do aluno.",
      regards: "Atenciosamente,", signPlaceholder: "[Seu nome]", agency: "Peregrinos Intercâmbio",
    },
  };

  const val = id => { const el = $(id); return el ? String(el.value || "").trim() : ""; };
  const dmy = iso => { const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : ""; };
  const semFimSujo = v => String(v || "").trim().replace(/[\s,;]+$/, "");   /* "Rua X," digitada com vírgula sobrando */

  /* telefone brasileiro no padrão "+55 (61) 99509-9110"; o que não der para reconhecer fica como foi digitado */
  function foneBR(raw) {
    const s = String(raw || "").trim();
    if (!s) return "";
    if (/^\+/.test(s) && !/^\+\s*55/.test(s)) return s;            /* número de outro país: não mexe */
    let d = s.replace(/\D/g, "");
    if (d.length === 12 || d.length === 13) { if (d.startsWith("55")) d = d.slice(2); else return s; }
    if (d.length === 11) return `+55 (${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
    if (d.length === 10) return `+55 (${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
    return s;
  }
  /* o contato de emergência costuma vir como "Nome 55 11 95608-7646": vira "Nome, +55 (11) 95608-7646" */
  function emergenciaBR(raw) {
    const s = String(raw || "").trim();
    if (!s) return "";
    const m = s.match(/^(.*?)[\s,;:–-]*((?:\+\s*)?\(?\d[\d\s().-]{7,}\d)\s*$/);
    if (!m) return s;
    const nome = m[1].replace(/[\s,;:–-]+$/, "").trim();
    const fone = foneBR(m[2]);
    return nome ? `${nome}, ${fone}` : fone;
  }

  function nomeDaSessao() {
    const n = typeof session !== "undefined" && session && session.name ? String(session.name).trim() : "";
    return n && !/[.@\d_]/.test(n) ? n : "";   /* login tipo "fulano.comercial" não serve de assinatura */
  }
  function assinaturaGuardada() {
    try { return localStorage.getItem(SIGN_KEY) || ""; } catch (e) { return ""; }
  }

  /* o e-mail: segue o modelo da equipe; o que falta preencher aparece como "—" para dar para ver antes de enviar */
  function montar() {
    const T = TXT[lang];
    const enr = typeof currentEnrollmentForPassport === "function" ? currentEnrollmentForPassport() : null;
    const temPassaporte = !!(enr && enr.passportPhotoPath);
    const escola = val("enr-field-school");
    const nome = val("enr-field-name") || "—";
    const ponto = (rotulo, valor) => `* ${rotulo}: ${valor || "—"}`;

    let passaporte;
    if (temPassaporte) passaporte = T.passAttached;
    else {
      const num = val("enr-field-passport-number"), validade = dmy(val("enr-field-passport-expiry"));
      passaporte = num ? `${T.passNo} ${num}${validade ? ` (${T.passExpires} ${validade})` : ""}` : T.passMissing;
    }

    const uf = val("enr-field-state").toUpperCase(), cidade = semFimSujo(val("enr-field-city"));
    const cidadeUf = cidade && uf ? `${cidade}/${uf}` : (cidade || uf);
    const partes = ["enr-field-street", "enr-field-number", "enr-field-complement", "enr-field-neighborhood"].map(id => semFimSujo(val(id))).filter(Boolean);
    const cep = val("enr-field-zip");
    const endereco = partes.length || cidadeUf || cep
      ? [...partes, cidadeUf, T.country].filter(Boolean).join(", ") + (cep ? ` – ${T.zip}: ${cep}` : "")
      : "";

    const assinatura = ($("enr-summary-sign") ? $("enr-summary-sign").value.trim() : "") || T.signPlaceholder;

    return [
      T.greet(escola),
      T.hope,
      `${T.intro(T.anexos(temPassaporte), nome)}\n${T.below}`,
      [
        ponto(T.name, val("enr-field-name")),
        ponto(T.birth, dmy(val("enr-field-birth-date"))),
        ponto(T.nationality, T.nationalityValue),
        ponto(T.cpf, val("enr-field-cpf")),
        ponto(T.passport, passaporte),
        ponto(T.email, val("enr-field-email")),
        ponto(T.phone, foneBR(val("enr-field-phone"))),
        ponto(T.address, endereco),
        ponto(T.emergency, emergenciaBR(val("enr-field-emergency"))),
      ].join("\n"),
      T.closing,
      `${T.regards}\n${assinatura}\n${T.agency}`,
    ].join("\n\n") + "\n";
  }

  /* a janela do e-mail é criada uma vez e reaproveitada */
  function garantirJanela() {
    if ($("enr-summary-backdrop")) return;
    const w = document.createElement("div");
    w.className = "modal-backdrop";
    w.id = "enr-summary-backdrop";
    w.innerHTML = `
      <div class="modal enr-summary-modal">
        <div class="modal-header">
          <h2 id="enr-summary-title"></h2>
          <button type="button" class="btn-icon" id="enr-summary-x" aria-label="Fechar">&times;</button>
        </div>
        <div class="enr-summary-body">
          <p class="muted-note enr-summary-hint" id="enr-summary-hint"></p>
          <div class="enr-summary-bar">
            <span class="enr-summary-lang-label" id="enr-summary-lang-label"></span>
            <div class="enr-summary-lang">
              <button type="button" data-sum-lang="en">English</button>
              <button type="button" data-sum-lang="pt">Português</button>
            </div>
            <span class="enr-summary-lang-label" id="enr-summary-sign-label"></span>
            <input type="text" id="enr-summary-sign" class="enr-summary-sign" maxlength="80" autocomplete="off">
          </div>
          <textarea id="enr-summary-text" class="enr-summary-text" spellcheck="false" rows="26"></textarea>
        </div>
        <div class="modal-actions">
          <div class="spacer"></div>
          <button type="button" class="btn btn-ghost" id="enr-summary-close"></button>
          <button type="button" class="btn btn-primary" id="enr-summary-copy"></button>
        </div>
      </div>`;
    document.body.appendChild(w);
    const fechar = () => w.classList.remove("open");
    $("enr-summary-x").addEventListener("click", fechar);
    $("enr-summary-close").addEventListener("click", fechar);
    w.addEventListener("click", e => { if (e.target === w) fechar(); });
    document.addEventListener("keydown", e => { if (e.key === "Escape" && w.classList.contains("open")) { e.stopPropagation(); fechar(); } }, true);
    w.querySelectorAll("[data-sum-lang]").forEach(b => b.addEventListener("click", () => {
      lang = b.getAttribute("data-sum-lang");
      try { localStorage.setItem(LANG_KEY, lang); } catch (e) { /* sem armazenamento */ }
      pintar();
    }));
    /* o nome da assinatura fica lembrado neste navegador e o e-mail se refaz a cada letra */
    $("enr-summary-sign").addEventListener("input", () => {
      try { localStorage.setItem(SIGN_KEY, $("enr-summary-sign").value.trim()); } catch (e) { /* sem armazenamento */ }
      $("enr-summary-text").value = montar();
    });
    $("enr-summary-copy").addEventListener("click", copiar);
  }

  function pintar() {
    $("enr-summary-title").textContent = t("enr.summaryTitle");
    $("enr-summary-hint").textContent = t("enr.summaryHint");
    $("enr-summary-lang-label").textContent = t("enr.summaryLang");
    $("enr-summary-sign-label").textContent = t("enr.summarySign");
    $("enr-summary-sign").placeholder = t("enr.summarySignPh");
    $("enr-summary-close").textContent = t("common.close");
    $("enr-summary-copy").textContent = t("enr.summaryCopy");
    document.querySelectorAll("#enr-summary-backdrop [data-sum-lang]").forEach(b => b.classList.toggle("on", b.getAttribute("data-sum-lang") === lang));
    $("enr-summary-text").value = montar();
  }

  async function copiar() {
    const ta = $("enr-summary-text"), btn = $("enr-summary-copy");
    let ok = false;
    try { await navigator.clipboard.writeText(ta.value); ok = true; } catch (e) { /* tenta o jeito antigo abaixo */ }
    if (!ok) { ta.focus(); ta.select(); try { ok = document.execCommand("copy"); } catch (e) { ok = false; } }
    /* se o navegador bloquear a cópia automática, o texto fica selecionado e o botão avisa para copiar à mão */
    btn.textContent = ok ? "✓ " + t("enr.summaryCopied") : t("enr.summaryManual");
    if (!ok) { ta.focus(); ta.select(); }
    setTimeout(() => { btn.textContent = t("enr.summaryCopy"); }, 1600);
  }

  function abrir() {
    garantirJanela();
    $("enr-summary-sign").value = assinaturaGuardada() || nomeDaSessao();
    pintar();
    $("enr-summary-backdrop").classList.add("open");
  }

  document.addEventListener("click", e => {
    if (e.target.closest("#enr-btn-summary")) abrir();
  });
})();
