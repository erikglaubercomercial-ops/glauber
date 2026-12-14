/* Tabelas largas (MacBook, notebook): toda .data-table ganha rolagem lateral, e uma barra fica presa no pé
   da janela enquanto o fim da tabela está fora da tela — no Mac a barra normal fica escondida ou lá embaixo.
   Vale também para as tabelas montadas depois pelo JavaScript, e a posição lateral sobrevive ao redesenho. */
(function () {
  "use strict";
  const CAIXAS = ".tabela-larga, .table-scroll, .mc-scroll";
  const posicao = new Map();   /* chave da tabela -> scrollLeft */

  const barra = document.createElement("div");
  barra.className = "barra-lateral";
  barra.hidden = true;
  barra.setAttribute("aria-hidden", "true");
  const miolo = document.createElement("div");
  barra.appendChild(miolo);
  document.body.appendChild(barra);
  let dona = null;             /* caixa que a barra do rodapé está controlando */

  /* mesma tabela redesenhada = mesma chave: id mais próximo + ordem dela lá dentro */
  function chave(caixa) {
    const base = caixa.parentElement && caixa.parentElement.closest("[id]");
    if (!base) return null;
    return base.id + "#" + Array.prototype.indexOf.call(base.querySelectorAll(CAIXAS), caixa);
  }

  function envolver(tabela) {
    if (!tabela.parentElement || tabela.closest(CAIXAS)) return;
    const caixa = document.createElement("div");
    caixa.className = "tabela-larga";
    tabela.before(caixa);
    caixa.appendChild(tabela);
    const k = chave(caixa);
    if (k && posicao.get(k)) caixa.dataset.voltarPara = posicao.get(k);
  }

  const procurar = raiz => {
    if (raiz.matches && raiz.matches("table.data-table")) envolver(raiz);
    if (raiz.querySelectorAll) raiz.querySelectorAll("table.data-table").forEach(envolver);
  };

  /* primeira tabela visível que sobra para o lado e cujo fim (onde fica a barra dela) está abaixo da janela */
  function escolher() {
    for (const caixa of document.querySelectorAll(CAIXAS)) {
      if (caixa.scrollWidth <= caixa.clientWidth + 1) continue;
      const r = caixa.getBoundingClientRect();
      if (!r.width || r.bottom <= window.innerHeight || r.top > window.innerHeight - 80) continue;
      const rola = getComputedStyle(caixa).overflowX;
      if (rola === "auto" || rola === "scroll") return caixa;
    }
    return null;
  }

  let marcado = false;
  function atualizar() {
    marcado = false;
    document.querySelectorAll(".tabela-larga[data-voltar-para]").forEach(caixa => {
      if (!caixa.clientWidth) return;   /* tela escondida: devolve quando aparecer */
      const x = Number(caixa.dataset.voltarPara);
      delete caixa.dataset.voltarPara;
      caixa.scrollLeft = x;
    });
    dona = escolher();
    barra.hidden = !dona;
    if (!dona) return;
    const r = dona.getBoundingClientRect();
    barra.style.left = r.left + "px";
    barra.style.width = r.width + "px";
    miolo.style.width = (dona.scrollWidth + r.width - dona.clientWidth) + "px";
    if (Math.abs(barra.scrollLeft - dona.scrollLeft) > 1) barra.scrollLeft = dona.scrollLeft;
  }
  const agendar = () => { if (!marcado) { marcado = true; requestAnimationFrame(atualizar); } };

  barra.addEventListener("scroll", () => { if (dona && Math.abs(dona.scrollLeft - barra.scrollLeft) > 1) dona.scrollLeft = barra.scrollLeft; });
  document.addEventListener("scroll", e => {
    const el = e.target;
    if (el === barra) return;
    if (el.matches && el.matches(CAIXAS)) { const k = chave(el); if (k) posicao.set(k, el.scrollLeft); }
    agendar();
  }, true);
  window.addEventListener("resize", agendar);
  document.addEventListener("click", () => setTimeout(agendar, 60));

  new MutationObserver(mudancas => {
    let externa = false;
    for (const m of mudancas) {
      if (barra.contains(m.target)) continue;
      externa = true;
      m.addedNodes.forEach(no => { if (no.nodeType === 1) procurar(no); });
    }
    if (externa) agendar();
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style", "hidden"] });
  if (window.ResizeObserver) new ResizeObserver(agendar).observe(document.body);

  procurar(document.body);
  agendar();
})();
