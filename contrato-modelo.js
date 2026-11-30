/* ============================================================
   MODELO DE CONTRATO — preenche o HTML do modelo ({{grupo.campo}}) e
   monta o documento completo (contrato + cotação + comprovante).
   Usado pelo CRM (prévia / contrato assinado) e pela página pública da
   proposta, sempre a partir dos mesmos dados, então o que o cliente vê
   é o que fica guardado.
   Sem dependências.
   ============================================================ */

/* campos que o lead preenche na etapa 1 (todos obrigatórios, menos os marcados com optional: passaporte e complemento).
   `section` abre um título de grupo antes do campo. O endereço é coletado quadro a quadro, como na matrícula. */
const CONTRATO_CAMPOS = [
  { key: "nome", section: "Dados pessoais", label: "Nome completo", autocomplete: "name", placeholder: "Como está no documento" },
  { key: "cpf", label: "CPF", autocomplete: "off", inputmode: "numeric", placeholder: "000.000.000-00" },
  { key: "documento", optional: true, label: "Passaporte / documento", autocomplete: "off", placeholder: "Número do passaporte" },
  { key: "passaporte_expedicao", optional: true, label: "Passaporte — data de expedição", type: "date", autocomplete: "off" },
  { key: "passaporte_validade", optional: true, label: "Passaporte — validade", type: "date", autocomplete: "off" },
  { key: "data_nascimento", label: "Data de nascimento", type: "date", autocomplete: "bday" },
  { key: "data_chegada", label: "Data de chegada na Irlanda", type: "date", autocomplete: "off" },
  { key: "nacionalidade", label: "Nacionalidade", autocomplete: "off", placeholder: "Ex.: Brasileira" },
  { key: "rua", section: "Endereço no Brasil", label: "Rua", autocomplete: "address-line1", placeholder: "Nome da rua" },
  { key: "numero", label: "Número", autocomplete: "off", placeholder: "Ex.: 100 (ou S/N)" },
  { key: "complemento", optional: true, label: "Complemento", autocomplete: "address-line2", placeholder: "Apto, bloco, casa..." },
  { key: "bairro", label: "Bairro", autocomplete: "off" },
  { key: "cidade", label: "Cidade", autocomplete: "address-level2" },
  { key: "estado", label: "Estado", autocomplete: "address-level1", placeholder: "Ex: SP", maxlength: 2 },
  { key: "cep", label: "CEP", autocomplete: "postal-code", inputmode: "numeric", placeholder: "00000-000" },
  { key: "telefone", section: "Contato", label: "Telefone / WhatsApp", type: "tel", autocomplete: "tel", placeholder: "+55 41 99999-0000" },
  { key: "email", label: "E-mail", type: "email", autocomplete: "email", placeholder: "nome@email.com" },
  { key: "contato_emergencia_nome", label: "Contato de emergência — nome", autocomplete: "off", placeholder: "Nome de quem avisar" },
  { key: "contato_emergencia_telefone", label: "Contato de emergência — telefone", type: "tel", autocomplete: "off", placeholder: "+55 41 99999-0000" },
];

/* variáveis de modelo montadas a partir dos quadros do endereço (modelos antigos usam {{cliente.endereco}} e {{cliente.cidade_estado}}) */
const CONTRATO_CAMPOS_DERIVADOS = [
  { key: "endereco", label: "Endereço" },
  { key: "cidade_estado", label: "Cidade / Estado" },
];

/* "Rua X, 100, Apto 12, Centro" e "Curitiba / PR"; contratos antigos, sem os quadros, mantêm o texto que já tinham */
function contratoEnderecoDerivado(d) {
  const v = k => String((d && d[k]) || "").trim();
  const temQuadros = ["rua", "numero", "complemento", "bairro", "cidade", "estado"].some(v);
  if (!temQuadros) return { endereco: v("endereco"), cidade_estado: v("cidade_estado") };
  return {
    endereco: [v("rua"), v("numero"), v("complemento"), v("bairro")].filter(Boolean).join(", "),
    cidade_estado: [v("cidade"), v("estado").toUpperCase()].filter(Boolean).join(" / "),
  };
}

function contratoEsc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/* "2026-10-06" ou "2026-10-06T12:00:00Z" -> "06/10/2026" */
function contratoDataBr(v) {
  if (!v) return "";
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(v);
  /* timestamp: usa o dia no fuso de São Paulo, não o dia em UTC */
  if (String(v).length > 10) {
    const d = new Date(v);
    if (!isNaN(d)) return d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  }
  return `${m[3]}/${m[2]}/${m[1]}`;
}

function contratoMoney(v) {
  return (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "EUR" });
}

/* dados -> o que o modelo pode usar. `opts.assinadoEm` ausente = prévia (usa a data de hoje) */
function contratoContexto({ dados, numero, assinadoEm, cotacao }) {
  const d = dados || {};
  const cliente = {};
  CONTRATO_CAMPOS.forEach(c => { cliente[c.key] = String(d[c.key] || "").trim(); });
  Object.assign(cliente, contratoEnderecoDerivado(d));
  cliente.data_nascimento = contratoDataBr(cliente.data_nascimento);
  cliente.passaporte_expedicao = contratoDataBr(cliente.passaporte_expedicao);
  cliente.passaporte_validade = contratoDataBr(cliente.passaporte_validade);
  cliente.data_chegada = contratoDataBr(cliente.data_chegada);
  const q = cotacao || {};
  return {
    cliente,
    contrato: {
      numero: numero || "",
      data_assinatura: contratoDataBr(assinadoEm) || new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }),
    },
    cotacao: {
      numero: q.numero || "",
      total: q.value != null ? contratoMoney(q.value) : "",
      consultor: q.consultor_name || "",
      emissao: contratoDataBr(q.emissao),
      validade: contratoDataBr(q.validade),
    },
  };
}

const CONTRATO_VAR_RE = /\{\{\s*([a-z_]+)\.([a-z_]+)\s*\}\}/gi;

/* variáveis {{grupo.campo}} usadas num modelo, sem repetir */
const CONTRATO_COMENTARIO_RE = /<!--[\s\S]*?-->/g;

function contratoVariaveis(html) {
  const out = [];
  /* comentários HTML do modelo (anotações) não contam como variáveis */
  String(html || "").replace(CONTRATO_COMENTARIO_RE, "").replace(CONTRATO_VAR_RE, (_, g, c) => {
    const k = `${g.toLowerCase()}.${c.toLowerCase()}`;
    if (!out.includes(k)) out.push(k);
    return _;
  });
  return out;
}

function contratoValor(ctx, chave) {
  const [g, c] = chave.split(".");
  return ctx[g] && ctx[g][c] != null ? String(ctx[g][c]) : "";
}

/* variáveis do modelo que ainda estão vazias */
function contratoPendentes(html, ctx) {
  return contratoVariaveis(html).filter(k => !contratoValor(ctx, k).trim());
}

/* troca as variáveis (valores escapados). Na prévia, o que falta aparece destacado */
function contratoPreencher(html, ctx, { marcarPendentes = false, emBranco = false } = {}) {
  return String(html || "").replace(CONTRATO_COMENTARIO_RE, "").replace(CONTRATO_VAR_RE, (_, g, c) => {
    const k = `${g.toLowerCase()}.${c.toLowerCase()}`;
    const v = contratoValor(ctx, k).trim();
    if (v) return contratoEsc(v);
    /* versão para imprimir e assinar em papel: o que falta vira uma linha em branco para preencher à mão */
    if (emBranco) return '<span class="em-branco">&nbsp;</span>';
    return marcarPendentes ? `<mark style="background:#fff3bf;padding:0 3px;border-radius:3px">[${contratoEsc(k)}]</mark>` : "";
  });
}

/* só na tela: o documento aparece como uma folha A4 centralizada (no PC o texto
   não se espalha pela largura toda); a impressão/PDF não muda */
const CONTRATO_TELA_CSS = `
  @media screen {
    html { background: #e9edf3; }
    body { max-width: 210mm; margin: 14px auto !important; padding: 14mm 16mm !important; background: #fff; box-shadow: 0 2px 14px rgba(0, 0, 0, 0.12); }
  }
`;

const CONTRATO_DOC_CSS = `
  .ct-extra { font-family: "Segoe UI", Arial, sans-serif; color: #1a2233; font-size: 11pt; padding: 0; }
  .ct-extra h2 { margin: 0 0 4mm; font-size: 15pt; color: #1f4670; }
  .ct-extra .sub { color: #65768b; font-size: 9.5pt; margin-bottom: 4mm; }
  .ct-extra table { width: 100%; border-collapse: collapse; margin-top: 3mm; }
  .ct-extra th { text-align: left; background: #1f4670; color: #fff; font-size: 9pt; letter-spacing: 0.06em; text-transform: uppercase; padding: 2.4mm 3mm; }
  .ct-extra th.r, .ct-extra td.r { text-align: right; white-space: nowrap; }
  .ct-extra th.c, .ct-extra td.c { text-align: center; }
  .ct-extra td { padding: 2.2mm 3mm; border-bottom: 1px solid #e4e9f0; font-size: 10.5pt; vertical-align: top; }
  .ct-extra td.item { font-weight: 700; color: #1f4670; }
  .ct-extra tr.sub td { background: #f7f9fc; color: #5c6b7d; font-size: 9.5pt; padding-left: 8mm; }
  .ct-extra .total { text-align: right; margin-top: 4mm; padding-top: 3mm; border-top: 3px solid #fb9d2d; font-size: 14pt; font-weight: 800; color: #1f4670; }
  .ct-extra .proof { margin-top: 8mm; border: 1px solid #e4e9f0; border-left: 4px solid #fb9d2d; border-radius: 8px; background: #f7f9fc; padding: 4mm 5mm; font-size: 10pt; line-height: 1.6; }
  .ct-extra .proof b { color: #1f4670; }
  .ct-break { page-break-before: always; break-before: page; }
  /* impressão / PDF: margens iguais nos quatro lados, nada escapa da folha, cores preservadas e numeração */
  @page { size: A4; margin: 18mm 18mm 20mm 18mm; @bottom-center { content: "Página " counter(page) " de " counter(pages); font: 8pt "Helvetica Neue", Arial, sans-serif; color: #7a8796; } }
  @media print {
    html, body { width: auto !important; max-width: none !important; margin: 0 !important; padding: 0 !important; background: #fff !important; box-shadow: none !important; }
    body, .header, .dados, .ct-extra th, .ct-extra tr.sub td, .ct-extra .proof, .ref-cotacao { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    img { max-width: 100%; }
    p, li { orphans: 3; widows: 3; }
    h1, h2, h3 { break-after: avoid; page-break-after: avoid; }
    .header, .dados, .proof, .ct-extra .total, .assinaturas, tr { break-inside: avoid; page-break-inside: avoid; }
    .ct-extra thead { display: table-header-group; }
  }
`;

/* cotação (itens, subitens, total) para o final do documento */
function contratoCotacaoHtml(cotacao) {
  if (!cotacao) return "";
  /* escola primeiro, depois os serviços extras (cotações salvas em qualquer ordem) */
  const todos = Array.isArray(cotacao.items_detail) ? cotacao.items_detail : [];
  const desconto = todos.reduce((a, it) => a + (Number(it.total) < 0 && !it.entrada ? -Number(it.total) : 0), 0);   /* desconto = linha(s) negativa(s), exceto entrada */
  const entrada = todos.reduce((a, it) => a + (it.entrada ? -Number(it.total) || 0 : 0), 0);   /* entrada já paga: descontada do total */
  const itens = todos.filter(it => !(Number(it.total) < 0)).slice().sort((a, b) => (a.escola ? 0 : 1) - (b.escola ? 0 : 1));
  const linhas = itens.map(it => {
    const meta = [it.escola, it.turno].filter(Boolean).join(" · ");
    const subs = (it.subs || []).map(s => `<tr class="sub"><td colspan="3">↳ ${contratoEsc(s.nome)}</td><td class="r">${s.valor ? contratoMoney(s.valor) : ""}</td></tr>`).join("");
    return `<tr><td class="item">${contratoEsc(it.nome)}${meta ? `<div style="font-weight:400;color:#65768b;font-size:9pt">${contratoEsc(meta)}</div>` : ""}</td><td class="c">${contratoEsc(it.qtd)}</td><td class="r">${contratoMoney(it.preco)}</td><td class="r">${contratoMoney(it.total)}</td></tr>${subs}`;
  }).join("");
  return `
    <h2>Cotação${cotacao.numero ? ` nº ${contratoEsc(cotacao.numero)}` : ""}</h2>
    <div class="sub">${contratoEsc(cotacao.client || "")}${cotacao.emissao ? ` · emitida em ${contratoDataBr(cotacao.emissao)}` : ""}${cotacao.validade ? ` · válida até ${contratoDataBr(cotacao.validade)}` : ""}${cotacao.consultor_name ? ` · consultor: ${contratoEsc(cotacao.consultor_name)}` : ""}</div>
    <table>
      <thead><tr><th>Produto / serviço</th><th class="c">Qtd</th><th class="r">Preço unit.</th><th class="r">Total</th></tr></thead>
      <tbody>${linhas}</tbody>
    </table>
    ${desconto > 0 || entrada > 0 ? `<div class="sub" style="text-align:right;margin-top:3mm">Subtotal ${contratoMoney(Number(cotacao.value) + desconto + entrada)}${desconto > 0 ? ` · <b>Desconto − ${contratoMoney(desconto)}</b>` : ""}${entrada > 0 ? ` · <b>Entrada já paga − ${contratoMoney(entrada)}</b>` : ""}</div>` : ""}
    ${entrada > 0 ? `<div class="sub" style="text-align:right">Valor total ${contratoMoney(Number(cotacao.value) + entrada)}</div><div class="total">Valor devido após a entrada ${contratoMoney(cotacao.value)}</div>` : `<div class="total">Total ${contratoMoney(cotacao.value)}</div>`}
    ${cotacao.observacoes ? `<div class="sub" style="margin-top:4mm"><b>Observações:</b> ${contratoEsc(cotacao.observacoes)}</div>` : ""}`;
}

/* só a cotação, como folha A4 (página pública de aprovação) */
function contratoCotacaoDocumento(cotacao) {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`
    + `<style>body{font-family:"Segoe UI",Arial,sans-serif;color:#1a2233;line-height:1.5;margin:0;font-size:11pt}${CONTRATO_DOC_CSS}${CONTRATO_TELA_CSS}</style></head>`
    + `<body><div class="ct-extra">${contratoCotacaoHtml(cotacao)}</div></body></html>`;
}

/* comprovante do aceite eletrônico (só depois de assinado) */
function contratoComprovanteHtml(snapshot) {
  if (!snapshot || !snapshot.contrato) return "";
  const c = snapshot.contrato;
  const cli = snapshot.cliente || {};
  if (c.tipo === "fisica") {
    /* assinado em papel: a cópia assinada e digitalizada fica anexada ao contrato no sistema */
    const dia = v => (v ? new Date(v).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "");
    return `
    <div class="proof">
      <b>Registro de assinatura em papel</b><br>
      Contrato nº <b>${contratoEsc(c.numero)}</b> assinado de próprio punho por <b>${contratoEsc(cli.nome)}</b>${cli.cpf ? ` (CPF ${contratoEsc(cli.cpf)})` : ""}
      em <b>${contratoEsc(dia(c.assinado_em))}</b>.<br>
      A cópia assinada e digitalizada foi anexada ao contrato no sistema${c.registrado_em ? ` em <b>${contratoEsc(dia(c.registrado_em))}</b>` : ""}.
    </div>`;
  }
  const quando = c.assinado_em ? new Date(c.assinado_em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "";
  return `
    <div class="proof">
      <b>Comprovante de aceite eletrônico</b><br>
      Contrato nº <b>${contratoEsc(c.numero)}</b> aceito por <b>${contratoEsc(cli.nome)}</b>${cli.cpf ? ` (CPF ${contratoEsc(cli.cpf)})` : ""}
      em <b>${contratoEsc(quando)}</b> (horário de Brasília).<br>
      Identidade confirmada por código enviado ao e-mail <b>${contratoEsc(c.email_confirmado)}</b>${c.ip ? ` · IP ${contratoEsc(c.ip)}` : ""}.<br>
      Assinatura eletrônica simples, com o aceite dos termos do contrato e confirmação por código (MP 2.200-2/2001 e Lei 14.063/2020).
    </div>`;
}

/* imprime / salva em PDF numa janela própria: assim o @page do contrato (margens, A4) vale de verdade;
   impressão de dentro do iframe herdava a página do CRM (sem margem) e cortava o texto à direita */
function contratoImprimir(html) {
  const w = window.open("", "_blank");
  if (!w) { alert("Permita pop-ups deste site para gerar o PDF."); return; }
  w.document.open();
  w.document.write(html);
  w.document.close();
  let feito = false;
  const imprimir = () => { if (feito) return; feito = true; w.focus(); w.print(); };
  w.addEventListener("load", () => setTimeout(imprimir, 300));
  setTimeout(imprimir, 2500);   /* reserva, caso o evento de carga não dispare */
}

/* ---- versão para imprimir e assinar em papel ---- */
const CONTRATO_DATA_EM_BRANCO = "_____ / _____ / __________";

const CONTRATO_PAPEL_CSS = `
  /* folha A4 com largura fixa: o texto quebra em 174 mm (A4 menos 18 mm de margem de cada lado) em qualquer navegador/celular,
     mesmo quando o programa de impressão ignora a margem da página ou usa outra largura de layout — nada é cortado à direita */
  @media print {
    html { width: auto !important; background: #fff !important; }
    body { width: 174mm !important; max-width: 174mm !important; margin: 0 auto !important; padding: 0 !important; }
  }
  .em-branco { display: inline-block; min-width: 38mm; height: 1em; border-bottom: 1px solid #1a2233; vertical-align: baseline; }
  .assinaturas .linha { margin-top: 34px !important; }
  .ct-assina { margin-top: 12mm; border: 1px solid #c9d3df; border-radius: 6px; padding: 5mm 6mm; break-inside: avoid; page-break-inside: avoid; }
  .ct-assina h3 { margin: 0 0 2mm; font-size: 12pt; color: #1f4670; }
  .ct-assina p { margin: 0; font-size: 10pt; line-height: 1.5; }
  .ct-assina .ct-par { display: flex; gap: 10mm; margin-top: 16mm; }
  .ct-assina .ct-par > div { flex: 1; }
  .ct-assina .ct-linha { border-top: 1px solid #1a2233; padding-top: 1.5mm; font-size: 9.5pt; text-align: center; }
`;

/* o modelo fala em assinatura eletrônica: na versão em papel a legenda sai, e o texto dos anexos deixa de dizer "eletronicamente".
   Já assinado em papel (assinado = true), a legenda diz isso. */
function contratoTextoFisico(html, { assinado = false } = {}) {
  return String(html || "")
    .replace(/<span[^>]*>\s*Assinado eletronicamente via CRM\s*<\/span>/gi,
      assinado ? '<span style="color:#7a8796">Assinado em papel (cópia anexada ao sistema)</span>' : "")
    .replace(/assinados eletronicamente em conjunto com ele/gi, "assinados em conjunto com ele");
}

/* bloco final da versão em papel: aceite do contratante, com linha de data e de assinatura */
function contratoAssinaturaFinalHtml(ctx) {
  const cli = (ctx && ctx.cliente) || {}, ct = (ctx && ctx.contrato) || {}, cot = (ctx && ctx.cotacao) || {};
  const docs = [`do Contrato nº ${contratoEsc(ct.numero)}`, cot.numero ? `da Cotação nº ${contratoEsc(cot.numero)}` : "", "dos Anexos 1 e 2"].filter(Boolean);
  const lista = docs.length > 1 ? `${docs.slice(0, -1).join(", ")} e ${docs[docs.length - 1]}` : docs[0];
  return `
    <div class="ct-assina">
      <h3>Aceite e assinatura do Contratante</h3>
      <p>Declaro que li e concordo com os termos ${lista}.</p>
      <div class="ct-par">
        <div><div class="ct-linha">Local e data</div></div>
        <div><div class="ct-linha"><b>${contratoEsc(cli.nome)}</b>${cli.cpf ? `<br>CPF ${contratoEsc(cli.cpf)}` : ""}<br>Assinatura do Contratante</div></div>
      </div>
    </div>`;
}

/* o nome do arquivo ao salvar em PDF vem do título da página */
function contratoDefinirTitulo(html, titulo) {
  const t = contratoEsc(titulo);
  if (/<title[^>]*>[\s\S]*?<\/title>/i.test(html)) return html.replace(/<title[^>]*>[\s\S]*?<\/title>/i, () => `<title>${t}</title>`);
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, m => `${m}<title>${t}</title>`);
  return html;
}

/* documento completo para iframe/impressão: contrato preenchido + cotação (+ comprovante).
   papel = true: versão para assinar à mão (dados preenchidos, o que falta vira linha em branco, data em branco, bloco de assinatura no final). */
function contratoMontarDocumento({ templateHtml, ctx, cotacao, snapshot, marcarPendentes = false, papel = false, titulo = "" }) {
  const fisicoAssinado = !!(snapshot && snapshot.contrato && snapshot.contrato.tipo === "fisica");
  const ctxDoc = papel ? { ...ctx, contrato: { ...(ctx && ctx.contrato), data_assinatura: CONTRATO_DATA_EM_BRANCO } } : ctx;
  let contrato = contratoPreencher(templateHtml, ctxDoc, { marcarPendentes, emBranco: papel });
  if (papel) contrato = contratoTextoFisico(contrato);
  else if (fisicoAssinado) contrato = contratoTextoFisico(contrato, { assinado: true });
  if (titulo) contrato = contratoDefinirTitulo(contrato, titulo);
  const fim = papel ? contratoAssinaturaFinalHtml(ctxDoc) : contratoComprovanteHtml(snapshot);
  const extra = `<div class="ct-break"></div><div class="ct-extra">${contratoCotacaoHtml(cotacao)}${fim}</div>`;
  const style = `<style>${CONTRATO_DOC_CSS}${papel ? CONTRATO_PAPEL_CSS : ""}${CONTRATO_TELA_CSS}</style>`;
  if (/<\/body>/i.test(contrato)) {
    let out = contrato.replace(/<\/body>/i, `${style}${extra}</body>`);
    return out;
  }
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`
    + `<style>body{font-family:"Segoe UI",Arial,sans-serif;color:#1a2233;line-height:1.55;margin:0;padding:12mm 14mm;font-size:11pt}</style></head>`
    + `<body>${contrato}${style}${extra}</body></html>`;
}
