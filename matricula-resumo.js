/* Matrícula: "Dados para a escola" — mostra todos os dados da matrícula juntos, organizados num só texto
   (em inglês ou português) para copiar e colar no e-mail da escola.
   • Só leitura: lê o que está na janela da matrícula agora (inclusive alterações ainda não salvas) e não grava nada.
   • O texto sai em inglês por padrão (os e-mails para as escolas são em inglês); a escolha de idioma fica lembrada.
   • Depende de script.js/i18n.js: t(), currentEnrollmentForPassport() e dos campos enr-field-* da janela da matrícula. */
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const LANG_KEY = "enr-summary-lang";
  let lang = "en";
  try { const l = localStorage.getItem(LANG_KEY); if (l === "pt" || l === "en") lang = l; } catch (e) { /* sem armazenamento */ }

  const TXT = {
    en: {
      student: "STUDENT", passport: "PASSPORT", address: "ADDRESS IN BRAZIL", course: "COURSE",
      name: "Full name", birth: "Date of birth", email: "E-mail", phone: "Phone", emergency: "Emergency contact", cpf: "CPF (Brazilian ID)",
      passNum: "Passport number", passIssue: "Issue date", passExpiry: "Expiry date", passFile: "Passport copy",
      passFileYes: "uploaded (attach it to the e-mail)", passFileNo: "not uploaded yet",
      street: "Street", complement: "Complement", neighborhood: "Neighborhood", city: "City", state: "State", country: "Country", countryName: "Brazil", zip: "ZIP code",
      school: "School", shift: "Shift", fee: "Course fee", arrival: "Arrival date", start: "Course start date",
    },
    pt: {
      student: "ALUNO", passport: "PASSAPORTE", address: "ENDEREÇO NO BRASIL", course: "CURSO",
      name: "Nome completo", birth: "Data de nascimento", email: "E-mail", phone: "Telefone", emergency: "Contato de emergência", cpf: "CPF",
      passNum: "Número do passaporte", passIssue: "Data de expedição", passExpiry: "Validade", passFile: "Cópia do passaporte",
      passFileYes: "enviada (anexar ao e-mail)", passFileNo: "ainda não enviada",
      street: "Rua", complement: "Complemento", neighborhood: "Bairro", city: "Cidade", state: "Estado", country: "País", countryName: "Brasil", zip: "CEP",
      school: "Escola", shift: "Turno", fee: "Valor do curso", arrival: "Data de chegada", start: "Data de início de aula",
    },
  };

  const val = id => { const el = $(id); return el ? String(el.value || "").trim() : ""; };
  const dmy = iso => { const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : ""; };
  const money = n => {
    const x = Number(n);
    if (!(x > 0)) return "";
    return "€ " + x.toLocaleString(lang === "pt" ? "pt-BR" : "en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };

  /* o texto organizado: um bloco por assunto, uma linha por dado; o que falta aparece como "—" para dar para ver o que ainda falta preencher */
  function montar() {
    const T = TXT[lang];
    const enr = typeof currentEnrollmentForPassport === "function" ? currentEnrollmentForPassport() : null;
    const linha = (rotulo, valor) => `${rotulo}: ${valor || "—"}`;
    const bloco = (titulo, linhas) => [titulo, ...linhas].join("\n");
    const street = [val("enr-field-street"), val("enr-field-number")].filter(Boolean).join(", ");
    return [
      bloco(T.student, [
        linha(T.name, val("enr-field-name")), linha(T.birth, dmy(val("enr-field-birth-date"))),
        linha(T.email, val("enr-field-email")), linha(T.phone, val("enr-field-phone")),
        linha(T.emergency, val("enr-field-emergency")), linha(T.cpf, val("enr-field-cpf")),
      ]),
      bloco(T.passport, [
        linha(T.passNum, val("enr-field-passport-number")), linha(T.passIssue, dmy(val("enr-field-passport-issue"))),
        linha(T.passExpiry, dmy(val("enr-field-passport-expiry"))),
        linha(T.passFile, enr && enr.passportPhotoPath ? T.passFileYes : T.passFileNo),
      ]),
      bloco(T.address, [
        linha(T.street, street), linha(T.complement, val("enr-field-complement")), linha(T.neighborhood, val("enr-field-neighborhood")),
        linha(T.city, val("enr-field-city")), linha(T.state, val("enr-field-state").toUpperCase()), linha(T.country, T.countryName),
        linha(T.zip, val("enr-field-zip")),
      ]),
      bloco(T.course, [
        linha(T.school, val("enr-field-school")), linha(T.shift, val("enr-field-turno")), linha(T.fee, money(val("enr-field-course-value"))),
        linha(T.arrival, dmy(val("enr-field-arrival"))), linha(T.start, dmy(val("enr-field-class-start"))),
      ]),
    ].join("\n\n") + "\n";
  }

  /* a janela de resumo é criada uma vez e reaproveitada */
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
          </div>
          <textarea id="enr-summary-text" class="enr-summary-text" readonly spellcheck="false" rows="24"></textarea>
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
    $("enr-summary-copy").addEventListener("click", copiar);
    /* clicar no texto seleciona tudo, para copiar também à mão */
    $("enr-summary-text").addEventListener("focus", e => e.target.select());
  }

  function pintar() {
    $("enr-summary-title").textContent = t("enr.summaryTitle");
    $("enr-summary-hint").textContent = t("enr.summaryHint");
    $("enr-summary-lang-label").textContent = t("enr.summaryLang");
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
    pintar();
    $("enr-summary-backdrop").classList.add("open");
  }

  document.addEventListener("click", e => {
    if (e.target.closest("#enr-btn-summary")) abrir();
  });
})();
