/* ============================================================
   PPTX.JS — leitor, visualizador e editor de arquivos .pptx (PowerPoint) para o CRM (Apresentações)
   • Sem build e sem dependências próprias: só o JSZip (carregado pela tela quando precisa).
   • Mostra os slides em HTML/SVG (aproxima o PowerPoint: texto, formas, imagens, tabelas, fundo, tema, mestre/layout).
   • Edita de forma CIRÚRGICA: só mexe no XML do que a pessoa alterou (texto, imagem, ordem/duplicar/excluir slide);
     tudo o que não é entendido aqui (gráficos, SmartArt, animações, notas...) segue intacto no arquivo salvo.
   • Todo conteúdo do arquivo é tratado como NÃO CONFIÁVEL: a tela é montada com createElement/textContent (nunca innerHTML).
   ============================================================ */

(function (root) {
"use strict";

/* ---------- 1-core.js ---------- */

const NS = {
  a: "http://schemas.openxmlformats.org/drawingml/2006/main",
  p: "http://schemas.openxmlformats.org/presentationml/2006/main",
  r: "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
  rel: "http://schemas.openxmlformats.org/package/2006/relationships",
  ct: "http://schemas.openxmlformats.org/package/2006/content-types",
  svg: "http://www.w3.org/2000/svg",
};
const RT = n => `${NS.r}/${n}`;
const RT_DIAGRAM_DRAWING = "http://schemas.microsoft.com/office/2007/relationships/diagramDrawing";
const MIME_PPTX = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
const CT_SLIDE = "application/vnd.openxmlformats-officedocument.presentationml.slide+xml";
const EMU = 9525;          /* EMU por pixel (96 dpi) */
const PT = 96 / 72;        /* pixels por ponto */
const IMG_MIME = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", bmp: "image/bmp", svg: "image/svg+xml", webp: "image/webp", tif: "image/tiff", tiff: "image/tiff" };

/* ---------- utilidades de XML ---------- */
const kids = (n, ln) => { const o = []; if (n) for (const c of n.children) if (!ln || c.localName === ln) o.push(c); return o; };
const kid = (n, ln) => { if (n) for (const c of n.children) if (c.localName === ln) return c; return null; };
const dig = (n, ...ls) => { for (const l of ls) { n = kid(n, l); if (!n) return null; } return n; };
const at = (n, a, d) => { if (!n) return d; const v = n.getAttribute(a); return v == null ? d : v; };
const nm = (n, a, d) => { const v = at(n, a, null); if (v == null || v === "") return d; const x = Number(v); return Number.isFinite(x) ? x : d; };
const rattr = (n, a) => (n ? n.getAttributeNS(NS.r, a) || "" : "");
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const pxErr = (code, msg) => Object.assign(new Error(msg || code), { code });
const dirOf = p => p.slice(0, p.lastIndexOf("/") + 1);
const baseOf = p => p.slice(p.lastIndexOf("/") + 1);
const extOf = p => { const m = /\.([A-Za-z0-9]+)$/.exec(p); return m ? m[1].toLowerCase() : ""; };
const relsPathOf = part => `${dirOf(part)}_rels/${baseOf(part)}.rels`;
function joinPath(base, target) {
  if (target.startsWith("/")) return target.slice(1);
  const out = [];
  for (const s of (dirOf(base) + target).split("/")) { if (s === "" || s === ".") continue; if (s === "..") out.pop(); else out.push(s); }
  return out.join("/");
}
function relPathFrom(fromPart, toPart) {   /* caminho relativo de uma parte para outra (para o atributo Target) */
  const a = dirOf(fromPart).split("/").filter(Boolean), b = toPart.split("/");
  let i = 0; while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++;
  return [...a.slice(i).map(() => ".."), ...b.slice(i)].join("/");
}
const parseXml = txt => {
  const d = new DOMParser().parseFromString(txt, "application/xml");
  if (d.getElementsByTagName("parsererror").length) throw pxErr("xml", "XML inválido");
  return d;
};
const serializeXml = doc => {
  let s = new XMLSerializer().serializeToString(doc);
  if (!s.startsWith("<?xml")) s = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${s}`;
  return s;
};

/* ============================================================
   PACOTE (OPC): zip + partes XML + relacionamentos + tipos de conteúdo
   ============================================================ */
class Pkg {
  constructor(zip) { this.zip = zip; this.docs = new Map(); this.dirty = new Set(); this.blobs = new Map(); this.added = new Map(); }
  exists(path) { return this.docs.has(path) || this.added.has(path) || !!this.zip.file(path); }
  async readDoc(path) {
    if (this.docs.has(path)) return this.docs.get(path);
    const f = this.zip.file(path); if (!f) return null;
    const d = parseXml(await f.async("string"));
    this.docs.set(path, d); return d;
  }
  doc(path) { return this.docs.get(path) || null; }
  touch(path) { this.dirty.add(path); }
  async readRels(part) { return this.readDoc(relsPathOf(part)); }
  relList(part) {
    const d = this.doc(relsPathOf(part)); if (!d) return [];
    return kids(d.documentElement, "Relationship").map(e => {
      const external = at(e, "TargetMode", "") === "External", t = at(e, "Target", "");
      return { el: e, id: at(e, "Id", ""), type: at(e, "Type", ""), target: t, external, path: external ? null : joinPath(part, t) };
    });
  }
  rel(part, id) { return this.relList(part).find(r => r.id === id) || null; }
  relOfType(part, type) { return this.relList(part).filter(r => r.type === type); }
  ensureRelsDoc(part) {
    const p = relsPathOf(part);
    if (!this.docs.has(p)) this.docs.set(p, parseXml(`<Relationships xmlns="${NS.rel}"/>`));
    return this.docs.get(p);
  }
  addRel(part, type, target, external) {
    const d = this.ensureRelsDoc(part), used = new Set(kids(d.documentElement, "Relationship").map(e => at(e, "Id", "")));
    let n = 1; while (used.has(`rId${n}`)) n++;
    const e = d.createElementNS(NS.rel, "Relationship");
    e.setAttribute("Id", `rId${n}`); e.setAttribute("Type", type); e.setAttribute("Target", target);
    if (external) e.setAttribute("TargetMode", "External");
    d.documentElement.appendChild(e);
    this.touch(relsPathOf(part));
    return `rId${n}`;
  }
  removeRel(part, id) {
    const r = this.rel(part, id);
    if (r) { r.el.parentNode.removeChild(r.el); this.touch(relsPathOf(part)); }
  }
  /* tipos de conteúdo */
  ctDoc() { return this.doc("[Content_Types].xml"); }
  ctOverride(path) { const d = this.ctDoc(); const e = d && kids(d.documentElement, "Override").find(o => at(o, "PartName", "") === `/${path}`); return e ? at(e, "ContentType", "") : ""; }
  setOverride(path, type) {
    const d = this.ctDoc(); let e = kids(d.documentElement, "Override").find(o => at(o, "PartName", "") === `/${path}`);
    if (!e) { e = d.createElementNS(NS.ct, "Override"); e.setAttribute("PartName", `/${path}`); d.documentElement.appendChild(e); }
    e.setAttribute("ContentType", type); this.touch("[Content_Types].xml");
  }
  removeOverride(path) {
    const d = this.ctDoc(); const e = d && kids(d.documentElement, "Override").find(o => at(o, "PartName", "") === `/${path}`);
    if (e) { e.parentNode.removeChild(e); this.touch("[Content_Types].xml"); }
  }
  ensureDefault(ext, type) {
    const d = this.ctDoc();
    if (kids(d.documentElement, "Default").some(o => at(o, "Extension", "").toLowerCase() === ext)) return;
    const e = d.createElementNS(NS.ct, "Default"); e.setAttribute("Extension", ext); e.setAttribute("ContentType", type);
    d.documentElement.insertBefore(e, d.documentElement.firstChild); this.touch("[Content_Types].xml");
  }
  async blobUrl(path) {
    if (this.blobs.has(path)) return this.blobs.get(path);
    const data = this.added.get(path) || (this.zip.file(path) ? await this.zip.file(path).async("uint8array") : null);
    if (!data) return null;
    const url = URL.createObjectURL(new Blob([data], { type: IMG_MIME[extOf(path)] || "application/octet-stream" }));
    this.blobs.set(path, url); return url;
  }
  async dataUrl(path) {
    const data = this.added.get(path) || (this.zip.file(path) ? await this.zip.file(path).async("uint8array") : null);
    if (!data) return null;
    let bin = ""; for (let i = 0; i < data.length; i += 0x8000) bin += String.fromCharCode.apply(null, data.subarray(i, i + 0x8000));
    return `data:${IMG_MIME[extOf(path)] || "application/octet-stream"};base64,${btoa(bin)}`;
  }
  dispose() { this.blobs.forEach(u => URL.revokeObjectURL(u)); this.blobs.clear(); }
}

/* ============================================================
   CORES
   ============================================================ */
function parseHex(h) {
  h = String(h || "000000").replace("#", "");
  if (h.length === 3) h = h.split("").map(c => c + c).join("");
  const n = parseInt(h.slice(0, 6), 16) || 0;
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: 1 };
}
const PRESET_CLR = { black: "000000", white: "FFFFFF", red: "FF0000", green: "008000", blue: "0000FF", yellow: "FFFF00", gray: "808080", grey: "808080", orange: "FFA500", purple: "800080", cyan: "00FFFF", magenta: "FF00FF", darkBlue: "00008B", darkRed: "8B0000", darkGreen: "006400", lightGray: "D3D3D3", dkGray: "A9A9A9", ltGray: "D3D3D3", silver: "C0C0C0", navy: "000080", teal: "008080" };
const SYS_CLR = { windowText: "000000", window: "FFFFFF", btnFace: "F0F0F0", btnText: "000000", highlight: "3399FF", highlightText: "FFFFFF", grayText: "808080" };
function rgb2hsl({ r, g, b }) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let h = 0, s = 0;
  if (mx !== mn) {
    const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60;
  }
  return { h, s, l };
}
function hsl2rgb({ h, s, l }) {
  h = ((h % 360) + 360) % 360 / 360;
  if (s === 0) { const v = Math.round(l * 255); return { r: v, g: v, b: v }; }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = t => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return { r: Math.round(f(h + 1 / 3) * 255), g: Math.round(f(h) * 255), b: Math.round(f(h - 1 / 3) * 255) };
}
function schemeRgb(val, ctx) {
  if (val === "phClr") return ctx.phClr ? { ...ctx.phClr } : parseHex("000000");
  const map = ctx.clrMap || {};
  const key = map[val] || ({ bg1: "lt1", tx1: "dk1", bg2: "lt2", tx2: "dk2" }[val]) || val;
  const hex = ctx.theme && ctx.theme.clr[key];
  return parseHex(hex || (key === "lt1" ? "FFFFFF" : "000000"));
}
function applyColorMods(c, el) {
  for (const m of kids(el)) {
    const v = nm(m, "val", 0) / 100000;
    switch (m.localName) {
      case "alpha": c.a = v; break;
      case "alphaMod": c.a *= v; break;
      case "alphaOff": c.a = clamp(c.a + v, 0, 1); break;
      case "tint": c.r = 255 - (255 - c.r) * v; c.g = 255 - (255 - c.g) * v; c.b = 255 - (255 - c.b) * v; break;
      case "shade": c.r *= v; c.g *= v; c.b *= v; break;
      case "lumMod": case "lumOff": case "lum": case "satMod": case "satOff": case "sat": case "hueMod": case "hueOff": case "hue": {
        const h = rgb2hsl(c);
        if (m.localName === "lumMod") h.l *= v; else if (m.localName === "lumOff") h.l += v; else if (m.localName === "lum") h.l = v;
        else if (m.localName === "satMod") h.s *= v; else if (m.localName === "satOff") h.s += v; else if (m.localName === "sat") h.s = v;
        else if (m.localName === "hueMod") h.h *= v; else if (m.localName === "hueOff") h.h += nm(m, "val", 0) / 60000; else h.h = nm(m, "val", 0) / 60000;
        h.l = clamp(h.l, 0, 1); h.s = clamp(h.s, 0, 1);
        Object.assign(c, hsl2rgb(h)); break;
      }
      case "gray": { const y = Math.round(0.299 * c.r + 0.587 * c.g + 0.114 * c.b); c.r = c.g = c.b = y; break; }
      case "inv": c.r = 255 - c.r; c.g = 255 - c.g; c.b = 255 - c.b; break;
      case "comp": { const h = rgb2hsl(c); h.h += 180; Object.assign(c, hsl2rgb(h)); break; }
      default: break;
    }
  }
  c.r = clamp(Math.round(c.r), 0, 255); c.g = clamp(Math.round(c.g), 0, 255); c.b = clamp(Math.round(c.b), 0, 255);
  return c;
}
/* elemento de cor (srgbClr, schemeClr, sysClr, prstClr, scrgbClr, hslClr) → {r,g,b,a} */
function colorOf(el, ctx) {
  if (!el) return null;
  let c;
  switch (el.localName) {
    case "srgbClr": c = parseHex(at(el, "val", "000000")); break;
    case "sysClr": c = parseHex(at(el, "lastClr", null) || SYS_CLR[at(el, "val", "")] || "000000"); break;
    case "schemeClr": c = schemeRgb(at(el, "val", "tx1"), ctx); break;
    case "prstClr": c = parseHex(PRESET_CLR[at(el, "val", "")] || "000000"); break;
    case "scrgbClr": c = { r: nm(el, "r", 0) / 1000 * 2.55, g: nm(el, "g", 0) / 1000 * 2.55, b: nm(el, "b", 0) / 1000 * 2.55, a: 1 }; break;
    case "hslClr": c = { ...hsl2rgb({ h: nm(el, "hue", 0) / 60000, s: nm(el, "sat", 0) / 100000, l: nm(el, "lum", 0) / 100000 }), a: 1 }; break;
    default: return null;
  }
  return applyColorMods(c, el);
}
const cssRgba = c => (c.a >= 0.999 ? `rgb(${c.r},${c.g},${c.b})` : `rgba(${c.r},${c.g},${c.b},${+c.a.toFixed(3)})`);
const hexOf = c => `#${[c.r, c.g, c.b].map(v => v.toString(16).padStart(2, "0")).join("")}`;
/* pega o primeiro filho que seja uma cor */
const firstColor = (el, ctx) => { for (const c of kids(el)) { const r = colorOf(c, ctx); if (r) return r; } return null; };

/* ============================================================
   TEMA
   ============================================================ */
function parseTheme(doc) {
  const el = dig(doc.documentElement, "themeElements");
  const clr = {}, cs = kid(el, "clrScheme");
  for (const c of kids(cs)) {
    const v = c.firstElementChild; if (!v) continue;
    clr[c.localName] = v.localName === "sysClr" ? at(v, "lastClr", SYS_CLR[at(v, "val", "")] || "000000") : at(v, "val", "000000");
  }
  const fs = kid(el, "fontScheme"), fm = kid(el, "fmtScheme");
  return {
    clr,
    major: at(dig(fs, "majorFont", "latin"), "typeface", "Calibri Light"), minor: at(dig(fs, "minorFont", "latin"), "typeface", "Calibri"),
    fills: kids(kid(fm, "fillStyleLst")), lines: kids(kid(fm, "lnStyleLst")), effects: kids(kid(fm, "effectStyleLst")), bgFills: kids(kid(fm, "bgFillStyleLst")),
  };
}

/* ============================================================
   FONTES
   ============================================================ */
const FONT_STACKS = {
  "calibri": 'Calibri, Carlito, "Segoe UI", "Helvetica Neue", Arial, sans-serif',
  "calibri light": '"Calibri Light", Calibri, Carlito, "Segoe UI", "Helvetica Neue", Arial, sans-serif',
  "arial": 'Arial, Arimo, "Liberation Sans", Helvetica, sans-serif',
  "helvetica": 'Helvetica, Arial, Arimo, sans-serif',
  "times new roman": '"Times New Roman", Tinos, "Liberation Serif", Times, serif',
  "cambria": 'Cambria, Caladea, Georgia, serif',
  "courier new": '"Courier New", Cousine, Courier, monospace',
  "aptos": 'Aptos, "Segoe UI", "Helvetica Neue", Arial, sans-serif',
  "aptos display": '"Aptos Display", Aptos, "Segoe UI", "Helvetica Neue", Arial, sans-serif',
  "segoe ui": '"Segoe UI", "Helvetica Neue", Arial, sans-serif',
  "verdana": 'Verdana, Geneva, sans-serif', "tahoma": 'Tahoma, Geneva, sans-serif', "georgia": 'Georgia, serif', "trebuchet ms": '"Trebuchet MS", Helvetica, sans-serif',
  "garamond": 'Garamond, "EB Garamond", Georgia, serif', "century gothic": '"Century Gothic", "Questrial", "Helvetica Neue", Arial, sans-serif',
};
/* fontes que o computador costuma ter (ou que não existem na web): não vão ao Google Fonts */
const SYSTEM_FONTS = new Set(["calibri", "calibri light", "arial", "arial black", "arial narrow", "helvetica", "helvetica neue", "times new roman", "times", "cambria", "courier new", "courier", "aptos", "aptos display", "aptos narrow", "segoe ui", "segoe ui light", "segoe ui semibold", "verdana", "tahoma", "georgia", "trebuchet ms", "comic sans ms", "impact", "consolas", "lucida console", "lucida sans", "palatino", "palatino linotype", "book antiqua", "century gothic", "candara", "corbel", "constantia", "franklin gothic medium", "garamond", "gill sans mt", "rockwell", "symbol", "wingdings", "wingdings 2", "wingdings 3", "webdings", "cambria math", "sf pro", "sf pro display", "sf pro text", "system-ui", "-apple-system", "san francisco", "menlo", "monaco", "geneva", "optima", "futura", "avenir", "avenir next", "baskerville", "didot", "hoefler text", "gill sans", "american typewriter", "brush script mt", "copperplate", "papyrus", "skia", "tw cen mt", "calisto mt", "perpetua", "bookman old style", "microsoft sans serif", "ms gothic", "ms mincho", "meiryo", "yu gothic", "simsun", "simhei", "malgun gothic", "arial unicode ms"]);
const fontCss = name => {
  const n = String(name || "").replace(/[;{}\\<>"'`]/g, "").trim();
  if (!n || n.startsWith("+")) return "";
  return FONT_STACKS[n.toLowerCase()] || `"${n}", "Helvetica Neue", Arial, sans-serif`;
};
const fontLoads = new Map();   /* família → promessa */
function fontLink(href) {
  return new Promise(res => {
    const l = document.createElement("link"); l.rel = "stylesheet"; l.href = href; l.crossOrigin = "anonymous";
    l.onload = () => res(true); l.onerror = () => { l.remove(); res(false); };
    document.head.appendChild(l);
  });
}
/* carrega as fontes web que o arquivo usa, só do jsDelivr (pacotes @fontsource, que espelham o Google Fonts; Carlito/Caladea no lugar de
   Calibri/Cambria). Nenhum outro serviço de terceiros é chamado. Não achou a fonte? o navegador usa uma parecida. */
function ensureFonts(families, opts) {
  const o = Object.assign({ web: true }, opts), jobs = [];
  const pack = (id, weights) => Promise.all(weights.map(v => fontLink(`https://cdn.jsdelivr.net/npm/@fontsource/${id}@5/${v}.css`)));
  for (const f of families) {
    const key = String(f || "").trim().toLowerCase();
    if (!key || key.startsWith("+") || fontLoads.has(key)) continue;
    let p;
    if (key === "calibri" || key === "calibri light") p = pack("carlito", ["400", "700", "400-italic", "700-italic"]);
    else if (key === "cambria") p = pack("caladea", ["400", "700"]);
    else if (SYSTEM_FONTS.has(key) || !o.web || !/^[a-z0-9][a-z0-9 \-]{0,60}$/.test(key)) continue;
    else p = pack(key.replace(/ +/g, "-"), ["400", "700", "400-italic", "700-italic"]);
    fontLoads.set(key, p); jobs.push(p);
  }
  return Promise.all(jobs).then(() => (document.fonts && document.fonts.ready ? Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 2500))]) : null));
}

/* ============================================================
   LEITURA DE ESTILOS DE TEXTO (a:rPr, a:pPr, a:lstStyle)
   ============================================================ */
function readRPr(n) {
  if (!n) return {};
  const o = {};
  if (n.hasAttribute("sz")) o.sz = nm(n, "sz", undefined);
  for (const k of ["b", "i"]) if (n.hasAttribute(k)) o[k] = ["1", "true"].includes(at(n, k));
  if (n.hasAttribute("u")) o.u = at(n, "u");
  if (n.hasAttribute("strike")) o.strike = at(n, "strike") !== "noStrike";
  if (n.hasAttribute("baseline")) o.baseline = nm(n, "baseline", 0);
  if (n.hasAttribute("spc")) o.spc = nm(n, "spc", 0);
  if (n.hasAttribute("cap")) o.cap = at(n, "cap");
  for (const c of kids(n)) {
    switch (c.localName) {
      case "solidFill": case "gradFill": case "noFill": case "pattFill": case "blipFill": o.fill = c; break;
      case "latin": o.latin = at(c, "typeface", ""); break;
      case "highlight": o.highlight = c; break;
      case "hlinkClick": o.link = true; break;
      default: break;
    }
  }
  return o;
}
const spacing = c => { const p = kid(c, "spcPct"), q = kid(c, "spcPts"); return p ? { pct: nm(p, "val", 100000) / 1000 } : q ? { pts: nm(q, "val", 0) / 100 } : null; };
function readPPr(n) {
  if (!n) return {};
  const o = {};
  if (n.hasAttribute("marL")) o.marL = nm(n, "marL", 0);
  if (n.hasAttribute("marR")) o.marR = nm(n, "marR", 0);
  if (n.hasAttribute("indent")) o.indent = nm(n, "indent", 0);
  if (n.hasAttribute("algn")) o.algn = at(n, "algn");
  for (const c of kids(n)) {
    switch (c.localName) {
      case "lnSpc": o.lnSpc = spacing(c); break;
      case "spcBef": o.spcBef = spacing(c); break;
      case "spcAft": o.spcAft = spacing(c); break;
      case "buNone": o.bu = { t: "none" }; break;
      case "buChar": o.bu = { t: "char", ch: at(c, "char", "•") }; break;
      case "buAutoNum": o.bu = { t: "num", type: at(c, "type", "arabicPeriod"), start: nm(c, "startAt", 1) }; break;
      case "buBlip": o.bu = { t: "char", ch: "•" }; break;
      case "buClr": o.buClr = c; break;
      case "buSzPct": o.buSz = nm(c, "val", 100000) / 1000; break;
      case "buFont": o.buFont = at(c, "typeface", ""); break;
      case "defRPr": o.def = readRPr(c); break;
      default: break;
    }
  }
  return o;
}
const mergeR = (a, b) => Object.assign({}, a, b);
const mergeP = (a, b) => { const o = Object.assign({}, a, b); if (a && b && (a.def || b.def)) o.def = mergeR(a.def, b.def); return o; };
function readLst(lstStyle) {
  const o = {}; if (!lstStyle) return o;
  for (let i = 1; i <= 9; i++) { const n = kid(lstStyle, `lvl${i}pPr`); if (n) o[i] = readPPr(n); }
  return o;
}
const numFmt = (type, n) => {
  const alpha = k => { let s = ""; k = Math.max(1, k); while (k > 0) { s = String.fromCharCode(96 + ((k - 1) % 26) + 1) + s; k = Math.floor((k - 1) / 26); } return s; };
  const roman = k => { const t = [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]]; let s = ""; for (const [v, r] of t) while (k >= v) { s += r; k -= v; } return s; };
  const base = /^(arabic|alphaLc|alphaUc|romanLc|romanUc)/.exec(type), suffix = /Period$/.test(type) ? "." : /ParenR$/.test(type) ? ")" : /ParenBoth$/.test(type) ? ")" : /Plain$/.test(type) ? "" : ".";
  let s = String(n);
  if (base) { const b = base[1]; s = b === "arabic" ? String(n) : b === "alphaLc" ? alpha(n) : b === "alphaUc" ? alpha(n).toUpperCase() : b === "romanLc" ? roman(n) : roman(n).toUpperCase(); }
  return (/ParenBoth$/.test(type) ? "(" : "") + s + suffix;
};

/* tipo de placeholder → qual estilo do mestre vale */
const normPh = t => ({ ctrTitle: "title", subTitle: "body", obj: "body", tbl: "body", chart: "body", pic: "body", media: "body", dgm: "body", clipArt: "body" }[t] || t);
const phOf = sp => { const ph = dig(sp, "nvSpPr", "nvPr", "ph") || dig(sp, "nvPicPr", "nvPr", "ph") || dig(sp, "nvGraphicFramePr", "nvPr", "ph"); return ph ? { type: at(ph, "type", "obj"), idx: at(ph, "idx", null) } : null; };
const styleKindOf = t => (t === "title" ? "titleStyle" : ["dt", "ftr", "sldNum", "hdr"].includes(t) ? "otherStyle" : "bodyStyle");
function findPlaceholder(spTree, ph, isMaster) {
  if (!spTree || !ph) return null;
  const shapes = kids(spTree).filter(s => ["sp", "pic", "graphicFrame"].includes(s.localName));
  if (!isMaster && ph.idx != null) { const m = shapes.find(s => { const k = phOf(s); return k && k.idx === ph.idx; }); if (m) return m; }
  const t = normPh(ph.type);
  return shapes.find(s => { const k = phOf(s); return k && normPh(k.type) === t && (isMaster || k.idx == null || ph.idx == null || k.idx === ph.idx); }) || shapes.find(s => { const k = phOf(s); return k && normPh(k.type) === t; }) || null;
}


/* ---------- 2-geom.js ---------- */

/* ============================================================
   GEOMETRIA DAS FORMAS (formas prontas do PowerPoint e formas livres) → caminho SVG
   ============================================================ */
const fx = n => +Number(n).toFixed(2);
const pts2path = pts => `M${pts.map(p => `${fx(p[0])} ${fx(p[1])}`).join("L")}Z`;
const arcTo = (rx, ry, x, y, sweep = 1, large = 0) => `A${fx(rx)} ${fx(ry)} 0 ${large} ${sweep} ${fx(x)} ${fx(y)}`;
function fitPts(pts, w, h) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return pts.map(([x, y]) => [(x - x0) / ((x1 - x0) || 1) * w, (y - y0) / ((y1 - y0) || 1) * h]);
}
const starPts = (n, ratio) => { const o = []; for (let i = 0; i < n * 2; i++) { const a = -Math.PI / 2 + i * Math.PI / n, r = i % 2 ? ratio : 1; o.push([Math.cos(a) * r, Math.sin(a) * r]); } return o; };
function adjOf(geom) {
  const o = {};
  for (const g of kids(kid(geom, "avLst"), "gd")) { const m = /val\s+(-?\d+)/.exec(at(g, "fmla", "")); if (m) o[at(g, "name", "")] = Number(m[1]); }
  return o;
}
/* retângulo com cantos arredondados ("round") ou cortados ("snip"): r = [tl, tr, br, bl] em px */
function cornerPath(w, h, r, mode) {
  const [tl, tr, br, bl] = r.map(v => clamp(v, 0, Math.min(w, h) / 2));
  const c = (x, y, ex, ey) => (mode === "snip" ? `L${fx(ex)} ${fx(ey)}` : arcTo(x, y, ex, ey));
  let d = `M${fx(tl)} 0H${fx(w - tr)}`;
  if (tr) d += mode === "snip" ? `L${fx(w)} ${fx(tr)}` : arcTo(tr, tr, w, tr);
  d += `V${fx(h - br)}`;
  if (br) d += mode === "snip" ? `L${fx(w - br)} ${fx(h)}` : arcTo(br, br, w - br, h);
  d += `H${fx(bl)}`;
  if (bl) d += mode === "snip" ? `L0 ${fx(h - bl)}` : arcTo(bl, bl, 0, h - bl);
  d += `V${fx(tl)}`;
  if (tl) d += mode === "snip" ? `L${fx(tl)} 0` : arcTo(tl, tl, tl, 0);
  return `${d}Z`;
}
/* → { d, evenodd, open, unsupported } */
function presetPath(prst, w, h, adj) {
  const ss = Math.min(w, h), A = (k, def) => (adj[k] != null ? adj[k] : def);
  const rect = () => ({ d: `M0 0H${fx(w)}V${fx(h)}H0Z` });
  switch (prst) {
    case "rect": case "flowChartProcess": case "flowChartPredefinedProcess": case "flowChartInternalStorage": case "textBox": return rect();
    case "roundRect": case "flowChartAlternateProcess": { const r = ss * clamp(A("adj", 16667), 0, 50000) / 100000; return { d: cornerPath(w, h, [r, r, r, r], "round") }; }
    case "flowChartTerminator": { const r = ss / 2; return { d: cornerPath(w, h, [r, r, r, r], "round") }; }
    case "round1Rect": { const r = ss * A("adj", 16667) / 100000; return { d: cornerPath(w, h, [0, r, 0, 0], "round") }; }
    case "round2SameRect": { const a = ss * A("adj1", 16667) / 100000, b = ss * A("adj2", 0) / 100000; return { d: cornerPath(w, h, [a, a, b, b], "round") }; }
    case "round2DiagRect": { const a = ss * A("adj1", 16667) / 100000, b = ss * A("adj2", 0) / 100000; return { d: cornerPath(w, h, [a, b, a, b], "round") }; }
    case "snip1Rect": { const r = ss * A("adj", 16667) / 100000; return { d: cornerPath(w, h, [0, r, 0, 0], "snip") }; }
    case "snip2SameRect": { const a = ss * A("adj1", 16667) / 100000, b = ss * A("adj2", 0) / 100000; return { d: cornerPath(w, h, [a, a, b, b], "snip") }; }
    case "snip2DiagRect": { const a = ss * A("adj1", 0) / 100000, b = ss * A("adj2", 16667) / 100000; return { d: cornerPath(w, h, [a, b, a, b], "snip") }; }
    case "ellipse": case "flowChartConnector": case "flowChartSummingJunction": case "flowChartOr":
      return { d: `M0 ${fx(h / 2)}${arcTo(w / 2, h / 2, w, h / 2)}${arcTo(w / 2, h / 2, 0, h / 2)}Z` };
    case "triangle": case "flowChartExtract": return { d: pts2path([[w * A("adj", 50000) / 100000, 0], [w, h], [0, h]]) };
    case "rtTriangle": return { d: pts2path([[0, 0], [0, h], [w, h]]) };
    case "diamond": case "flowChartDecision": return { d: pts2path([[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]]) };
    case "parallelogram": case "flowChartData": { const x = ss * A("adj", 25000) / 100000; return { d: pts2path([[x, 0], [w, 0], [w - x, h], [0, h]]) }; }
    case "trapezoid": case "flowChartManualOperation": { const x = ss * A("adj", 25000) / 100000; return { d: pts2path([[0, h], [x, 0], [w - x, 0], [w, h]]) }; }
    case "hexagon": { const x = ss * A("adj", 25000) / 100000; return { d: pts2path([[0, h / 2], [x, 0], [w - x, 0], [w, h / 2], [w - x, h], [x, h]]) }; }
    case "octagon": { const x = ss * A("adj", 29289) / 100000; return { d: pts2path([[0, x], [x, 0], [w - x, 0], [w, x], [w, h - x], [w - x, h], [x, h], [0, h - x]]) }; }
    case "pentagon": return { d: pts2path(fitPts(starPts(5, 1).filter((_, i) => i % 2 === 0), w, h)) };
    case "plus": case "mathPlus": { const x = ss * A("adj", 25000) / 100000; return { d: pts2path([[x, 0], [w - x, 0], [w - x, x], [w, x], [w, h - x], [w - x, h - x], [w - x, h], [x, h], [x, h - x], [0, h - x], [0, x], [x, x]]) }; }
    case "chevron": { const x = ss * A("adj", 50000) / 100000; return { d: pts2path([[0, 0], [w - x, 0], [w, h / 2], [w - x, h], [0, h], [x, h / 2]]) }; }
    case "homePlate": { const x = ss * A("adj", 50000) / 100000; return { d: pts2path([[0, 0], [w - x, 0], [w, h / 2], [w - x, h], [0, h]]) }; }
    case "rightArrow": case "leftArrow": {
      const th = h * A("adj1", 50000) / 100000, hd = Math.min(ss * A("adj2", 50000) / 100000, w), y1 = (h - th) / 2;
      const r = [[0, y1], [w - hd, y1], [w - hd, 0], [w, h / 2], [w - hd, h], [w - hd, h - y1], [0, h - y1]];
      return { d: pts2path(prst === "rightArrow" ? r : r.map(([x, y]) => [w - x, y])) };
    }
    case "upArrow": case "downArrow": {
      const th = w * A("adj1", 50000) / 100000, hd = Math.min(ss * A("adj2", 50000) / 100000, h), x1 = (w - th) / 2;
      const u = [[x1, h], [x1, hd], [0, hd], [w / 2, 0], [w, hd], [w - x1, hd], [w - x1, h]];
      return { d: pts2path(prst === "upArrow" ? u : u.map(([x, y]) => [x, h - y])) };
    }
    case "leftRightArrow": {
      const th = h * A("adj1", 50000) / 100000, hd = Math.min(ss * A("adj2", 50000) / 100000, w / 2), y1 = (h - th) / 2;
      return { d: pts2path([[0, h / 2], [hd, 0], [hd, y1], [w - hd, y1], [w - hd, 0], [w, h / 2], [w - hd, h], [w - hd, h - y1], [hd, h - y1], [hd, h]]) };
    }
    case "star4": return { d: pts2path(fitPts(starPts(4, A("adj", 12500) / 50000), w, h)) };
    case "star5": return { d: pts2path(fitPts(starPts(5, A("adj", 19098) / 50000), w, h)) };
    case "star6": return { d: pts2path(fitPts(starPts(6, A("adj", 28868) / 50000), w, h)) };
    case "star8": return { d: pts2path(fitPts(starPts(8, A("adj", 37500) / 50000), w, h)) };
    case "star10": return { d: pts2path(fitPts(starPts(10, A("adj", 42533) / 50000), w, h)) };
    case "star12": return { d: pts2path(fitPts(starPts(12, A("adj", 37500) / 50000), w, h)) };
    case "donut": {
      const dr = ss * A("adj", 25000) / 100000, ell = (x, y, rx, ry) => `M${fx(x)} ${fx(y + ry)}${arcTo(rx, ry, x + 2 * rx, y + ry)}${arcTo(rx, ry, x, y + ry)}Z`;
      return { d: ell(0, 0, w / 2, h / 2) + ell(dr, dr, Math.max(0, w / 2 - dr), Math.max(0, h / 2 - dr)), evenodd: true };
    }
    case "frame": {
      const t = ss * A("adj1", 12500) / 100000;
      return { d: `M0 0H${fx(w)}V${fx(h)}H0ZM${fx(t)} ${fx(t)}V${fx(h - t)}H${fx(w - t)}V${fx(t)}Z`, evenodd: true };
    }
    case "line": case "straightConnector1": case "lnSpc": return { d: `M0 0L${fx(w)} ${fx(h)}`, open: true };
    case "bentConnector2": return { d: `M0 0H${fx(w)}V${fx(h)}`, open: true };
    case "bentConnector3": { const x = w * A("adj1", 50000) / 100000; return { d: `M0 0H${fx(x)}V${fx(h)}H${fx(w)}`, open: true }; }
    case "bentConnector4": case "bentConnector5": { const x = w * A("adj1", 50000) / 100000; return { d: `M0 0H${fx(x)}V${fx(h)}H${fx(w)}`, open: true }; }
    case "curvedConnector2": return { d: `M0 0C${fx(w / 2)} 0 ${fx(w)} ${fx(h / 2)} ${fx(w)} ${fx(h)}`, open: true };
    case "curvedConnector3": case "curvedConnector4": case "curvedConnector5": { const x = w * A("adj1", 50000) / 100000; return { d: `M0 0C${fx(x)} 0 ${fx(x)} ${fx(h)} ${fx(w)} ${fx(h)}`, open: true }; }
    case "wedgeRectCallout": return rect();
    case "wedgeRoundRectCallout": { const r = ss * 0.16667; return { d: cornerPath(w, h, [r, r, r, r], "round") }; }
    case "wedgeEllipseCallout": return { d: `M0 ${fx(h / 2)}${arcTo(w / 2, h / 2, w, h / 2)}${arcTo(w / 2, h / 2, 0, h / 2)}Z` };
    default: return { ...rect(), unsupported: true };
  }
}
/* forma livre (a:custGeom) → [{ d, fill: boolean, stroke: boolean }] */
function custPaths(cg, w, h) {
  const out = [];
  for (const path of kids(kid(cg, "pathLst"), "path")) {
    const pw = nm(path, "w", 0) || 0, ph = nm(path, "h", 0) || 0, sx = pw ? w / pw : w / EMU, sy = ph ? h / ph : h / EMU;
    let d = "", cx = 0, cy = 0, sxp = 0, syp = 0;
    const P = n => [nm(n, "x", 0) * sx, nm(n, "y", 0) * sy];
    for (const c of kids(path)) {
      const pts = kids(c, "pt");
      switch (c.localName) {
        case "moveTo": { [cx, cy] = P(pts[0]); sxp = cx; syp = cy; d += `M${fx(cx)} ${fx(cy)}`; break; }
        case "lnTo": { [cx, cy] = P(pts[0]); d += `L${fx(cx)} ${fx(cy)}`; break; }
        case "cubicBezTo": { const q = pts.map(P); d += `C${q.map(p => `${fx(p[0])} ${fx(p[1])}`).join(" ")}`; [cx, cy] = q[2]; break; }
        case "quadBezTo": { const q = pts.map(P); d += `Q${q.map(p => `${fx(p[0])} ${fx(p[1])}`).join(" ")}`; [cx, cy] = q[1]; break; }
        case "arcTo": {
          const wr = nm(c, "wR", 0) * sx, hr = nm(c, "hR", 0) * sy, st = nm(c, "stAng", 0) / 60000, sw = nm(c, "swAng", 0) / 60000;
          if (!wr || !hr || !sw) break;
          const rad = a => a * Math.PI / 180, ox = cx - wr * Math.cos(rad(st)), oy = cy - hr * Math.sin(rad(st));
          const seg = (a0, delta) => { const a1 = a0 + delta; const ex = ox + wr * Math.cos(rad(a1)), ey = oy + hr * Math.sin(rad(a1)); d += arcTo(wr, hr, ex, ey, delta > 0 ? 1 : 0, Math.abs(delta) > 180 ? 1 : 0); cx = ex; cy = ey; };
          if (Math.abs(sw) >= 360) { seg(st, sw / 2); seg(st + sw / 2, sw / 2); } else seg(st, sw);
          break;
        }
        case "close": d += "Z"; cx = sxp; cy = syp; break;
        default: break;
      }
    }
    if (d) out.push({ d, fill: at(path, "fill", "norm") !== "none", stroke: at(path, "stroke", "1") !== "0" && at(path, "stroke", "1") !== "false" });
  }
  return out;
}

/* ============================================================
   SVG / DOM: auxiliares
   ============================================================ */
function svgEl(tag, attrs, parent) {
  const e = document.createElementNS(NS.svg, tag);
  if (attrs) for (const k in attrs) if (attrs[k] != null && attrs[k] !== "") e.setAttribute(k, String(attrs[k]));
  if (parent) parent.appendChild(e);
  return e;
}
function htmlEl(tag, cls, style, parent) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (style) Object.assign(e.style, style);
  if (parent) parent.appendChild(e);
  return e;
}
const DASH = { dot: [1, 1], sysDot: [1, 1], dash: [4, 3], sysDash: [3, 1], lgDash: [8, 3], dashDot: [4, 3, 1, 3], sysDashDot: [3, 1, 1, 1], lgDashDot: [8, 3, 1, 3], lgDashDotDot: [8, 3, 1, 3, 1, 3], sysDashDotDot: [3, 1, 1, 1, 1, 1] };


/* ---------- 3-render.js ---------- */

/* ============================================================
   RENDERIZADOR: slide (XML) → elemento HTML na medida natural do slide (EMU/9525 px).
   A tela só precisa escalar o elemento (transform: scale) para caber na janela.
   ============================================================ */
let renderSeq = 0;
const IDENT = { ox: 0, oy: 0, kx: 1, ky: 1 };
function readXfrm(x) {
  if (!x) return null;
  const off = kid(x, "off"), ext = kid(x, "ext"), chOff = kid(x, "chOff"), chExt = kid(x, "chExt");
  const b = v => v === "1" || v === "true";
  return { x: nm(off, "x", 0), y: nm(off, "y", 0), cx: nm(ext, "cx", 0), cy: nm(ext, "cy", 0), rot: nm(x, "rot", 0) / 60000, flipH: b(at(x, "flipH", "")), flipV: b(at(x, "flipV", "")), chX: nm(chOff, "x", 0), chY: nm(chOff, "y", 0), chCx: nm(chExt, "cx", 0), chCy: nm(chExt, "cy", 0) };
}
const xfrmOfShape = n => readXfrm(dig(n, "spPr", "xfrm") || dig(n, "grpSpPr", "xfrm") || kid(n, "xfrm"));
const firstOfKids = (nodes, names) => { for (const n of nodes) if (n) for (const c of n.children) if (names.includes(c.localName)) return c; return null; };

class Renderer {
  constructor(deck, ref, info, urls, opts, index) {
    this.deck = deck; this.pkg = deck.pkg; this.ref = ref; this.info = info; this.urls = urls; this.opts = opts || {}; this.index = index;
    this.uidp = `pxr${++renderSeq}`; this.gid = 0; this.warn = new Set();
    this.slideDoc = this.pkg.doc(ref.part); this.layoutDoc = this.pkg.doc(info.layoutPart); this.masterDoc = this.pkg.doc(info.masterPart);
    const m = deck.masterInfo(info.masterPart);
    this.master = m;
    const ovr = dig(this.slideDoc.documentElement, "clrMapOvr", "overrideClrMapping");
    const lovr = dig(this.layoutDoc.documentElement, "clrMapOvr", "overrideClrMapping");
    const mapFrom = n => { const o = {}; if (n) for (const a of n.attributes) o[a.name] = a.value; return o; };
    this.scopes = {
      master: { level: "master", relPart: info.masterPart, ctx: { theme: m.theme, clrMap: m.clrMap }, tree: dig(this.masterDoc.documentElement, "cSld", "spTree") },
      layout: { level: "layout", relPart: info.layoutPart, ctx: { theme: m.theme, clrMap: lovr ? mapFrom(lovr) : m.clrMap }, tree: dig(this.layoutDoc.documentElement, "cSld", "spTree") },
      slide: { level: "slide", relPart: ref.part, ctx: { theme: m.theme, clrMap: ovr ? mapFrom(ovr) : m.clrMap }, tree: dig(this.slideDoc.documentElement, "cSld", "spTree") },
    };
    this.scopes.slide.layoutTree = this.scopes.layout.tree; this.scopes.slide.masterTree = this.scopes.master.tree;
    this.scopes.layout.masterTree = this.scopes.master.tree;
    this.numbering = [];
  }
  uid(p) { return `${this.uidp}-${p}${++this.gid}`; }
  build() {
    const { w, h } = this.deck.size;
    const root = htmlEl("div", "px-slide", { width: `${w}px`, height: `${h}px` });
    root.dataset.index = String(this.index);
    this.root = root;
    this.paintBackground(root);
    const sShow = at(this.slideDoc.documentElement, "showMasterSp", "1") !== "0", lShow = at(this.layoutDoc.documentElement, "showMasterSp", "1") !== "0";
    if (sShow && lShow && this.scopes.master.tree) this.tree(this.scopes.master.tree, this.scopes.master, root, IDENT);
    if (sShow && this.scopes.layout.tree) this.tree(this.scopes.layout.tree, this.scopes.layout, root, IDENT);
    if (this.scopes.slide.tree) this.tree(this.scopes.slide.tree, this.scopes.slide, root, IDENT);
    root.__warnings = [...this.warn];
    return root;
  }

  /* ---------- fundo ---------- */
  paintBackground(root) {
    root.style.background = "#fff";
    for (const [doc, scope] of [[this.slideDoc, this.scopes.slide], [this.layoutDoc, this.scopes.layout], [this.masterDoc, this.scopes.master]]) {
      const bg = dig(doc.documentElement, "cSld", "bg"); if (!bg) continue;
      const pr = kid(bg, "bgPr"), ref = kid(bg, "bgRef");
      if (pr) { const f = firstOfKids([pr], ["noFill", "solidFill", "gradFill", "blipFill", "pattFill"]); if (f) { this.cssFillInto(root, f, scope, this.deck.size.w, this.deck.size.h); return; } }
      else if (ref) {
        const idx = nm(ref, "idx", 0), th = scope.ctx.theme, ctx = { ...scope.ctx, phClr: firstColor(ref, scope.ctx) };
        const f = idx >= 1001 ? th.bgFills[idx - 1001] : idx >= 1 ? th.fills[idx - 1] : null;
        if (f) { this.cssFillInto(root, f, { ...scope, ctx }, this.deck.size.w, this.deck.size.h); return; }
        const c = firstColor(ref, scope.ctx); if (c) { root.style.background = cssRgba(c); return; }
      }
    }
  }
  /* preenchimento → CSS background (fundos, células de tabela, imagens) */
  cssFillInto(elm, f, scope, w, h) {
    const css = this.fillCss(f, scope, w, h);
    if (css.color) elm.style.backgroundColor = css.color;
    if (css.image) { elm.style.backgroundImage = css.image; elm.style.backgroundSize = css.size || "100% 100%"; elm.style.backgroundRepeat = css.repeat || "no-repeat"; elm.style.backgroundPosition = "center"; }
  }
  fillCss(f, scope, w, h) {
    const ctx = scope.ctx;
    switch (f && f.localName) {
      case "solidFill": { const c = firstColor(f, ctx); return c ? { color: cssRgba(c) } : {}; }
      case "gradFill": { const g = this.gradient(f, ctx, w, h); return g ? { image: g } : {}; }
      case "pattFill": { const c = firstColor(kid(f, "fgClr"), ctx); return c ? { color: cssRgba(c) } : {}; }
      case "blipFill": {
        const url = this.blipUrl(kid(f, "blip"), scope);
        if (!url) return {};
        const tile = kid(f, "tile");
        return { image: `url("${url}")`, size: tile ? "auto" : "100% 100%", repeat: tile ? "repeat" : "no-repeat" };
      }
      default: return {};
    }
  }
  gradient(f, ctx, w, h) {
    const stops = kids(kid(f, "gsLst"), "gs").map(g => ({ pos: nm(g, "pos", 0) / 1000, c: firstColor(g, ctx) })).filter(s => s.c);
    if (!stops.length) return "";
    stops.sort((a, b) => a.pos - b.pos);
    const list = stops.map(s => `${cssRgba(s.c)} ${s.pos.toFixed(1)}%`).join(",");
    const path = kid(f, "path");
    if (path) {
      const r = kid(path, "fillToRect"), cx = r ? nm(r, "l", 50000) / 1000 : 50, cy = r ? nm(r, "t", 50000) / 1000 : 50;
      return at(path, "path", "circle") === "circle" ? `radial-gradient(circle at ${cx}% ${cy}%,${[...stops].reverse().map(s => `${cssRgba(s.c)} ${(100 - s.pos).toFixed(1)}%`).join(",")})` : `radial-gradient(ellipse at ${cx}% ${cy}%,${[...stops].reverse().map(s => `${cssRgba(s.c)} ${(100 - s.pos).toFixed(1)}%`).join(",")})`;
    }
    const lin = kid(f, "lin"), ang = lin ? nm(lin, "ang", 0) / 60000 : 0;
    return `linear-gradient(${(ang + 90) % 360}deg,${list})`;
  }
  blipUrl(blip, scope) {
    if (!blip) return null;
    const rid = rattr(blip, "embed"); if (!rid) return null;
    const rel = this.pkg.rel(scope.relPart, rid); if (!rel || !rel.path) return null;
    if (/\.(emf|wmf)$/i.test(rel.path)) { this.warn.add("emf"); return null; }
    return this.urls.get(rel.path) || null;
  }

  /* ---------- árvore de formas ---------- */
  tree(tree, scope, parent, xf) {
    for (const n of tree.children) {
      switch (n.localName) {
        case "sp": this.shape(n, scope, parent, xf, false); break;
        case "cxnSp": this.shape(n, scope, parent, xf, true); break;
        case "pic": this.picture(n, scope, parent, xf); break;
        case "grpSp": this.group(n, scope, parent, xf); break;
        case "graphicFrame": this.frame(n, scope, parent, xf); break;
        case "AlternateContent": {
          const fb = kid(n, "Fallback"), ch = kid(n, "Choice"), src = fb || ch;
          if (src) { const wrap = { children: src.children }; this.tree(wrap, scope, parent, xf); }
          break;
        }
        default: break;
      }
    }
  }
  place(elm, t, xf) {
    const x = (t.x - xf.ox) * xf.kx / EMU, y = (t.y - xf.oy) * xf.ky / EMU, w = t.cx * xf.kx / EMU, h = t.cy * xf.ky / EMU;
    Object.assign(elm.style, { position: "absolute", left: `${fx(x)}px`, top: `${fx(y)}px`, width: `${fx(w)}px`, height: `${fx(h)}px` });
    if (t.rot) elm.style.transform = `rotate(${t.rot}deg)`;
    return { w, h };
  }
  group(g, scope, parent, xf) {
    const t = readXfrm(dig(g, "grpSpPr", "xfrm")); if (!t) return;
    const box = htmlEl("div", "px-grp", null, parent); this.place(box, t, xf);
    box.__px = { kind: "shape", node: g };
    const kx = t.chCx ? (t.cx / t.chCx) * xf.kx : xf.kx, ky = t.chCy ? (t.cy / t.chCy) * xf.ky : xf.ky;
    /* dentro do grupo: coordenada filha → px do grupo = (emu - chOff) * (ext/chExt) / EMU */
    this.tree(g, scope, box, { ox: t.chX, oy: t.chY, kx: kx / xf.kx, ky: ky / xf.ky });
  }

  /* ---------- formas (p:sp / p:cxnSp) ---------- */
  phChain(sp, scope) {
    const ph = phOf(sp);
    if (!ph || scope.level !== "slide") return { layoutSp: null, masterSp: null };
    const layoutSp = findPlaceholder(scope.layoutTree, ph, false);
    const masterSp = findPlaceholder(scope.masterTree, (layoutSp && phOf(layoutSp)) || ph, true);
    return { layoutSp, masterSp };
  }
  shape(sp, scope, parent, xf, isCxn) {
    const spPr = kid(sp, "spPr"), phc = this.phChain(sp, scope), ph = phOf(sp);
    if (scope.level !== "slide" && ph) return;   /* marcadores do mestre/layout não aparecem no slide */
    const chain = [spPr, phc.layoutSp && kid(phc.layoutSp, "spPr"), phc.masterSp && kid(phc.masterSp, "spPr")].filter(Boolean);
    const t = readXfrm(dig(spPr, "xfrm")) || (chain.slice(1).map(c => readXfrm(kid(c, "xfrm"))).find(Boolean));
    if (!t) return;
    const hidden = at(dig(sp, "nvSpPr", "cNvPr") || dig(sp, "nvCxnSpPr", "cNvPr"), "hidden", "0");
    if (hidden === "1" || hidden === "true") return;
    const box = htmlEl("div", "px-sp", null, parent), { w, h } = this.place(box, t, xf);
    box.__px = { kind: "shape", node: sp };
    const style = kid(sp, "style"), ctx = scope.ctx;
    /* geometria + preenchimento + linha */
    const geomNode = firstOfKids(chain, ["prstGeom", "custGeom"]);
    const fillNode = firstOfKids(chain, ["noFill", "solidFill", "gradFill", "blipFill", "pattFill", "grpFill"]);
    const line = this.lineOf(chain, style, scope);
    let fillSrc = fillNode, fillScope = scope;
    if (!fillSrc && style) {
      const fr = kid(style, "fillRef"), idx = nm(fr, "idx", 0);
      if (idx > 0) { const th = ctx.theme.fills[idx - 1]; if (th) { fillSrc = th; fillScope = { ...scope, ctx: { ...ctx, phClr: firstColor(fr, ctx) } }; } }
    }
    const hasFill = fillSrc && !["noFill", "grpFill"].includes(fillSrc.localName);
    if ((hasFill || line.w > 0) && geomNode || (!geomNode && (hasFill || line.w > 0))) {
      const prst = geomNode && geomNode.localName === "prstGeom" ? at(geomNode, "prst", "rect") : geomNode ? "cust" : (isCxn ? "line" : "rect");
      const vw = Math.max(w, 0.1), vh = Math.max(h, 0.1);   /* linhas e conectores têm altura (ou largura) 0: um viewBox vazio não desenha nada */
      const svg = svgEl("svg", { class: "px-geom", width: fx(vw), height: fx(vh), viewBox: `0 0 ${fx(vw)} ${fx(vh)}` }, box);
      svg.style.overflow = "visible";
      let paths;
      if (prst === "cust") paths = custPaths(geomNode, w, h).map(p => ({ ...p }));
      else { const g = presetPath(prst, w, h, adjOf(geomNode)); if (g.unsupported) this.warn.add("geom"); paths = [{ d: g.d, fill: !g.open, stroke: true, evenodd: g.evenodd }]; }
      const defs = svgEl("defs", null, svg);
      const paint = this.svgPaint(fillSrc, fillScope, defs, w, h);
      const lp = line.w > 0 ? this.svgLine(line, scope, defs) : null;
      for (const p of paths) {
        const attrs = { d: p.d, fill: p.fill && paint ? paint.fill : "none", "fill-opacity": p.fill && paint ? paint.opacity : null, "fill-rule": p.evenodd ? "evenodd" : null };
        if (lp && p.stroke) Object.assign(attrs, lp.attrs);
        const pe = svgEl("path", attrs, svg);
        if (lp && lp.markers && (prst === "line" || prst === "cust" || /Connector/.test(prst))) { if (lp.markers.start) pe.setAttribute("marker-start", lp.markers.start); if (lp.markers.end) pe.setAttribute("marker-end", lp.markers.end); }
      }
      const flip = `${t.flipH ? "scaleX(-1) " : ""}${t.flipV ? "scaleY(-1)" : ""}`.trim();
      if (flip) svg.style.transform = flip;
      const sh = this.shadowOf(chain, style, scope);
      if (sh) svg.style.filter = sh;
    } else if (!geomNode && !hasFill && !line.w && !kid(sp, "txBody")) { box.remove(); return; }
    /* texto */
    const tx = kid(sp, "txBody");
    if (tx) this.addText(box, tx, sp, scope, phc, w, h, style);
  }
  lineOf(chain, style, scope) {
    const nodes = chain.map(c => kid(c, "ln")).filter(Boolean);
    const o = { w: 0, fill: null, dash: null, cap: null, join: null, head: null, tail: null, ctx: scope.ctx };
    let base = null;
    if (style) {
      const lr = kid(style, "lnRef"), idx = nm(lr, "idx", 0);
      if (idx > 0 && scope.ctx.theme.lines[idx - 1]) { base = scope.ctx.theme.lines[idx - 1]; o.ctx = { ...scope.ctx, phClr: firstColor(lr, scope.ctx) }; }
    }
    const all = [...nodes, base].filter(Boolean);
    for (const n of all) {
      if (o.w === 0 && n.hasAttribute("w")) o.w = nm(n, "w", 0);
      if (!o.fill) o.fill = firstOfKids([n], ["noFill", "solidFill", "gradFill", "pattFill"]);
      if (!o.dash) { const d = kid(n, "prstDash"); if (d) o.dash = at(d, "val", "solid"); }
      if (!o.cap && n.hasAttribute("cap")) o.cap = at(n, "cap");
      if (!o.join) o.join = firstOfKids([n], ["round", "bevel", "miter"]);
      if (!o.head) o.head = kid(n, "headEnd"); if (!o.tail) o.tail = kid(n, "tailEnd");
    }
    if (o.fill && o.fill.localName === "noFill") o.w = 0;
    if (o.w === 0 && nodes.length === 0 && !base) o.w = 0;
    if (o.w === 0 && (nodes.length || base) && o.fill && o.fill.localName !== "noFill") o.w = 12700;   /* linha sem espessura declarada = 1 pt */
    if (!o.fill && o.w > 0 && !nodes.some(n => kid(n, "noFill"))) { if (!base && !nodes.some(n => firstOfKids([n], ["solidFill", "gradFill"]))) o.w = 0; }
    o.wpx = o.w / EMU;
    return { ...o, w: o.wpx };
  }
  svgPaint(f, scope, defs, w, h) {
    if (!f) return null;
    const ctx = scope.ctx;
    switch (f.localName) {
      case "solidFill": { const c = firstColor(f, ctx); return c ? { fill: cssRgba({ ...c, a: 1 }), opacity: c.a } : null; }
      case "pattFill": { const c = firstColor(kid(f, "fgClr"), ctx); return c ? { fill: cssRgba({ ...c, a: 1 }), opacity: c.a } : null; }
      case "gradFill": return this.svgGradient(f, ctx, defs, w, h);
      case "blipFill": {
        const url = this.blipUrl(kid(f, "blip"), scope); if (!url) return null;
        const id = this.uid("p");
        const pat = svgEl("pattern", { id, patternUnits: "userSpaceOnUse", width: fx(w), height: fx(h) }, defs);
        svgEl("image", { href: url, width: fx(w), height: fx(h), preserveAspectRatio: "none" }, pat);
        return { fill: `url(#${id})`, opacity: 1 };
      }
      default: return null;
    }
  }
  svgGradient(f, ctx, defs, w, h) {
    const stops = kids(kid(f, "gsLst"), "gs").map(g => ({ pos: nm(g, "pos", 0) / 100000, c: firstColor(g, ctx) })).filter(s => s.c);
    if (!stops.length) return null;
    stops.sort((a, b) => a.pos - b.pos);
    const id = this.uid("g"), path = kid(f, "path");
    let g;
    if (path) {
      const r = kid(path, "fillToRect"), cx = r ? nm(r, "l", 50000) / 100000 : 0.5, cy = r ? nm(r, "t", 50000) / 100000 : 0.5;
      g = svgEl("radialGradient", { id, cx: fx(cx * w), cy: fx(cy * h), r: fx(Math.max(w, h) * 0.7), gradientUnits: "userSpaceOnUse" }, defs);
      stops.reverse().forEach(s => svgEl("stop", { offset: fx(1 - s.pos), "stop-color": cssRgba({ ...s.c, a: 1 }), "stop-opacity": s.c.a }, g));
    } else {
      const lin = kid(f, "lin"), a = (lin ? nm(lin, "ang", 0) / 60000 : 0) * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a), half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2, cx = w / 2, cy = h / 2;
      g = svgEl("linearGradient", { id, x1: fx(cx - dx * half), y1: fx(cy - dy * half), x2: fx(cx + dx * half), y2: fx(cy + dy * half), gradientUnits: "userSpaceOnUse" }, defs);
      stops.forEach(s => svgEl("stop", { offset: fx(s.pos), "stop-color": cssRgba({ ...s.c, a: 1 }), "stop-opacity": s.c.a }, g));
    }
    return { fill: `url(#${id})`, opacity: 1 };
  }
  svgLine(line, scope, defs) {
    const ctx = line.ctx;
    let stroke = "none", op = 1;
    if (line.fill && line.fill.localName === "solidFill") { const c = firstColor(line.fill, ctx); if (c) { stroke = cssRgba({ ...c, a: 1 }); op = c.a; } }
    else if (line.fill && line.fill.localName === "gradFill") { const s = kids(kid(line.fill, "gsLst"), "gs")[0], c = s && firstColor(s, ctx); if (c) { stroke = cssRgba({ ...c, a: 1 }); op = c.a; } }
    else if (line.fill && line.fill.localName === "pattFill") { const c = firstColor(kid(line.fill, "fgClr"), ctx); if (c) stroke = cssRgba({ ...c, a: 1 }); }
    else stroke = "#000";
    const wpx = Math.max(line.w, 0.5);
    const attrs = { stroke, "stroke-width": fx(wpx), "stroke-opacity": op, "stroke-linecap": line.cap === "rnd" ? "round" : line.cap === "sq" ? "square" : "butt", "stroke-linejoin": line.join ? (line.join.localName === "round" ? "round" : line.join.localName === "bevel" ? "bevel" : "miter") : "round" };
    if (line.dash && DASH[line.dash]) attrs["stroke-dasharray"] = DASH[line.dash].map(v => fx(v * wpx)).join(" ");
    const markers = {};
    const mk = (e, pos) => {
      const type = at(e, "type", "none"); if (type === "none") return null;
      const id = this.uid("m"), sz = { sm: 2, med: 3, lg: 5 }[at(e, "w", "med")] || 3, m = svgEl("marker", { id, markerUnits: "userSpaceOnUse", orient: "auto", markerWidth: fx(wpx * sz * 2), markerHeight: fx(wpx * sz * 2), refX: type === "oval" ? fx(wpx * sz) : (pos === "start" ? 0 : fx(wpx * sz * 2)) * 0.5, refY: fx(wpx * sz), viewBox: `0 0 ${fx(wpx * sz * 2)} ${fx(wpx * sz * 2)}`, overflow: "visible" }, defs);
      const u = wpx * sz, rot = pos === "start" ? `rotate(180 ${fx(u)} ${fx(u)})` : "";
      if (type === "oval") svgEl("circle", { cx: fx(u), cy: fx(u), r: fx(u), fill: stroke }, m);
      else if (type === "diamond") svgEl("path", { d: `M0 ${fx(u)}L${fx(u)} 0L${fx(2 * u)} ${fx(u)}L${fx(u)} ${fx(2 * u)}Z`, fill: stroke }, m);
      else if (type === "stealth") svgEl("path", { d: `M0 0L${fx(2 * u)} ${fx(u)}L0 ${fx(2 * u)}L${fx(u * 0.7)} ${fx(u)}Z`, fill: stroke, transform: rot }, m);
      else if (type === "arrow") svgEl("path", { d: `M0 0L${fx(2 * u)} ${fx(u)}L0 ${fx(2 * u)}`, fill: "none", stroke, "stroke-width": fx(wpx), transform: rot }, m);
      else svgEl("path", { d: `M0 0L${fx(2 * u)} ${fx(u)}L0 ${fx(2 * u)}Z`, fill: stroke, transform: rot }, m);
      return `url(#${id})`;
    };
    if (line.head) markers.start = mk(line.head, "start");
    if (line.tail) markers.end = mk(line.tail, "end");
    return { attrs, markers };
  }
  shadowOf(chain, style, scope) {
    let eff = firstOfKids(chain, ["effectLst"]), ctx = scope.ctx;
    if (!eff && style) {
      const er = kid(style, "effectRef"), idx = nm(er, "idx", 0);
      if (idx > 0) { const es = ctx.theme.effects[idx - 1]; eff = es && kid(es, "effectLst"); ctx = { ...ctx, phClr: firstColor(er, ctx) }; }
    }
    const sh = eff && kid(eff, "outerShdw"); if (!sh) return "";
    const c = firstColor(sh, ctx) || { r: 0, g: 0, b: 0, a: 0.4 }, dist = nm(sh, "dist", 0) / EMU, dir = nm(sh, "dir", 0) / 60000 * Math.PI / 180, blur = nm(sh, "blurRad", 0) / EMU;
    return `drop-shadow(${fx(Math.cos(dir) * dist)}px ${fx(Math.sin(dir) * dist)}px ${fx(blur / 2)}px ${cssRgba(c)})`;
  }

  /* ---------- imagens ---------- */
  picture(pic, scope, parent, xf) {
    const t = readXfrm(dig(pic, "spPr", "xfrm")); if (!t) return;
    const ph = phOf(pic);
    if (scope.level !== "slide" && ph) return;
    const box = htmlEl("div", "px-pic", { overflow: "hidden" }, parent), { w, h } = this.place(box, t, xf);
    box.__px = { kind: "pic", node: pic, scopeRel: scope.relPart };
    const blip = dig(pic, "blipFill", "blip"), rel = blip && this.pkg.rel(scope.relPart, rattr(blip, "embed"));
    const url = rel && rel.path && !/\.(emf|wmf)$/i.test(rel.path) ? this.urls.get(rel.path) : null;
    if (rel && rel.path && /\.(emf|wmf)$/i.test(rel.path)) this.warn.add("emf");
    if (url) {
      const sr = dig(pic, "blipFill", "srcRect"), l = nm(sr, "l", 0) / 100000, tp = nm(sr, "t", 0) / 100000, r = nm(sr, "r", 0) / 100000, b = nm(sr, "b", 0) / 100000;
      const iw = w / Math.max(0.0001, 1 - l - r), ih = h / Math.max(0.0001, 1 - tp - b);
      const img = htmlEl("img", "px-img", { position: "absolute", left: `${fx(-l * iw)}px`, top: `${fx(-tp * ih)}px`, width: `${fx(iw)}px`, height: `${fx(ih)}px`, maxWidth: "none", display: "block" }, box);
      img.src = url; img.alt = at(dig(pic, "nvPicPr", "cNvPr"), "descr", ""); img.draggable = false;
      if (t.flipH || t.flipV) box.style.transform = `${t.rot ? `rotate(${t.rot}deg) ` : ""}${t.flipH ? "scaleX(-1) " : ""}${t.flipV ? "scaleY(-1)" : ""}`.trim();
      const am = dig(pic, "blipFill", "blip", "alphaModFix"); if (am) img.style.opacity = String(nm(am, "amt", 100000) / 100000);
    } else if (rel) {
      box.classList.add("px-missing"); box.textContent = "imagem não exibida";
    }
    const geom = dig(pic, "spPr", "prstGeom"), prst = at(geom, "prst", "rect");
    if (prst === "ellipse") box.style.borderRadius = "50%";
    else if (prst === "roundRect") box.style.borderRadius = `${fx(Math.min(w, h) * (adjOf(geom).adj != null ? adjOf(geom).adj : 16667) / 100000)}px`;
    const ln = kid(dig(pic, "spPr"), "ln");
    if (ln && !kid(ln, "noFill")) { const c = firstColor(kid(ln, "solidFill"), scope.ctx); const lw = nm(ln, "w", 0) / EMU; if (c && lw > 0) { box.style.boxSizing = "border-box"; box.style.border = `${fx(lw)}px solid ${cssRgba(c)}`; } }
    const sh = this.shadowOf([dig(pic, "spPr")], null, scope); if (sh) box.style.filter = sh;
  }

  /* ---------- quadros: tabela, gráfico, diagrama... ---------- */
  frame(gf, scope, parent, xf) {
    const t = readXfrm(kid(gf, "xfrm")); if (!t) return;
    const gd = dig(gf, "graphic", "graphicData"), uri = at(gd, "uri", "");
    if (/\/table$/.test(uri)) { this.table(gf, kid(gd, "tbl"), t, scope, parent, xf); return; }
    if (/\/diagram$/.test(uri) && this.diagram(gf, t, scope, parent, xf)) return;
    const box = htmlEl("div", "px-sp px-unsupported", null, parent); this.place(box, t, xf);
    box.__px = { kind: "shape", node: gf, locked: true };
    const kind = /\/chart$/.test(uri) ? "Gráfico" : /\/diagram$/.test(uri) ? "Diagrama (SmartArt)" : /ole|object/i.test(uri) ? "Objeto incorporado" : "Conteúdo";
    this.warn.add(/\/chart$/.test(uri) ? "chart" : /\/diagram$/.test(uri) ? "diagram" : "other");
    const lab = htmlEl("span", null, null, box); lab.textContent = `${kind} — aparece normalmente no PowerPoint`;
  }
  diagram(gf, t, scope, parent, xf) {
    const drawRel = this.pkg.relOfType(scope.relPart, RT_DIAGRAM_DRAWING)[0];
    const doc = drawRel && this.pkg.doc(drawRel.path); if (!doc) return false;
    const box = htmlEl("div", "px-grp", null, parent), { w, h } = this.place(box, t, xf);
    box.__px = { kind: "shape", node: gf, locked: true };
    const tree = dig(doc.documentElement, "spTree"); if (!tree) return false;
    this.warn.add("diagram-drawn");
    this.tree(tree, { ...scope, level: "diagram" }, box, { ox: 0, oy: 0, kx: 1, ky: 1 });
    void w; void h;
    return true;
  }
  table(gf, tbl, t, scope, parent, xf) {
    if (!tbl) return;
    const wrap = htmlEl("div", "px-sp px-tblwrap", null, parent), pos = this.place(wrap, t, xf);
    wrap.__px = { kind: "shape", node: gf, locked: true };
    const grid = kids(kid(tbl, "tblGrid"), "gridCol").map(c => nm(c, "w", 0) * xf.kx / EMU);
    const tp = kid(tbl, "tblPr"), flag = k => ["1", "true"].includes(at(tp, k, "0"));
    const styleId = (kid(tp, "tableStyleId") || {}).textContent, tstyle = styleId && this.deck.tableStyles.get(styleId.trim());
    const table = htmlEl("table", "px-tbl", { width: `${fx(grid.reduce((a, b) => a + b, 0) || pos.w)}px`, tableLayout: "fixed", borderCollapse: "collapse" }, wrap);
    const cg = htmlEl("colgroup", null, null, table); grid.forEach(wd => htmlEl("col", null, { width: `${fx(wd)}px` }, cg));
    const rows = kids(tbl, "tr"), nRows = rows.length, nCols = grid.length;
    rows.forEach((tr, ri) => {
      const trEl = htmlEl("tr", null, { height: `${fx(nm(tr, "h", 0) * xf.ky / EMU)}px` }, table);
      let ci = 0;
      for (const tc of kids(tr, "tc")) {
        const colIdx = ci; ci++;
        if (["1", "true"].includes(at(tc, "hMerge", "0")) || ["1", "true"].includes(at(tc, "vMerge", "0"))) continue;
        const td = htmlEl("td", "px-td", null, trEl), tcPr = kid(tc, "tcPr");
        const gs = nm(tc, "gridSpan", 1), rs = nm(tc, "rowSpan", 1);
        if (gs > 1) td.colSpan = gs; if (rs > 1) td.rowSpan = rs;
        /* estilo da tabela: partes que valem para esta célula (de baixo para cima na precedência) */
        const parts = [];
        if (tstyle) {
          parts.push("wholeTbl");
          if (flag("bandRow")) parts.push(((ri - (flag("firstRow") ? 1 : 0)) % 2 === 0) ? "band1H" : "band2H");
          if (flag("bandCol")) parts.push(((colIdx - (flag("firstCol") ? 1 : 0)) % 2 === 0) ? "band1V" : "band2V");
          if (flag("firstCol") && colIdx === 0) parts.push("firstCol");
          if (flag("lastCol") && colIdx + gs >= nCols) parts.push("lastCol");
          if (flag("firstRow") && ri === 0) parts.push("firstRow");
          if (flag("lastRow") && ri + rs >= nRows) parts.push("lastRow");
        }
        const sty = parts.map(p => tstyle && tstyle[p]).filter(Boolean);
        const ml = nm(tcPr, "marL", 91440), mr = nm(tcPr, "marR", 91440), mt = nm(tcPr, "marT", 45720), mb = nm(tcPr, "marB", 45720);
        td.style.padding = `${fx(mt / EMU)}px ${fx(mr / EMU)}px ${fx(mb / EMU)}px ${fx(ml / EMU)}px`;
        td.style.verticalAlign = { ctr: "middle", b: "bottom" }[at(tcPr, "anchor", "t")] || "top";
        td.style.overflow = "hidden";
        /* preenchimento */
        const fillN = firstOfKids([tcPr], ["noFill", "solidFill", "gradFill", "blipFill", "pattFill"]);
        if (fillN) this.cssFillInto(td, fillN, scope, 100, 30);
        else for (const s of sty) if (s.fill) { const c = s.fill.ctxColor; if (c) td.style.backgroundColor = cssRgba(c); }
        /* bordas */
        const bord = (tag, key) => {
          const ln = kid(tcPr, tag);
          if (ln) { if (kid(ln, "noFill")) return "none"; const c = firstColor(kid(ln, "solidFill"), scope.ctx), w = nm(ln, "w", 12700) / EMU; if (c) return `${Math.max(0.5, fx(w))}px ${DASH[at(kid(ln, "prstDash"), "val", "solid")] ? "dashed" : "solid"} ${cssRgba(c)}`; }
          for (let i = sty.length - 1; i >= 0; i--) { const b = sty[i].borders && (sty[i].borders[key] || (key === "left" || key === "right" ? sty[i].borders.insideV : sty[i].borders.insideH)); if (b) return b === "none" ? "none" : `${b.w}px solid ${cssRgba(b.c)}`; }
          return null;
        };
        const bl = bord("lnL", "left"), br = bord("lnR", "right"), bt = bord("lnT", "top"), bb = bord("lnB", "bottom");
        if (bl) td.style.borderLeft = bl; if (br) td.style.borderRight = br; if (bt) td.style.borderTop = bt; if (bb) td.style.borderBottom = bb;
        const tx = kid(tc, "txBody");
        if (tx) {
          const defTxt = {};
          for (const s of sty) { if (s.b != null) defTxt.b = s.b; if (s.i != null) defTxt.i = s.i; if (s.color) defTxt.fillColor = s.color; }
          this.addText(td, tx, tc, scope, { layoutSp: null, masterSp: null }, 0, 0, null, { cell: true, defTxt });
        }
      }
    });
  }

  /* ---------- texto ---------- */
  addText(box, txBody, owner, scope, phc, w, h, style, extra) {
    const cell = extra && extra.cell;
    const ph = phOf(owner), lsts = [this.deck.defaultLst];
    const bodyPrs = [];
    if (style) {
      const fr = kid(style, "fontRef"), c = fr && firstColor(fr, scope.ctx);
      if (c) { const sf = document.createElementNS(NS.a, "a:solidFill"); sf.appendChild(fr.firstElementChild.cloneNode(true)); const o = {}; for (let i = 1; i <= 9; i++) o[i] = { def: { fill: sf } }; lsts.push(o); }
    }
    if (extra && extra.defTxt && (extra.defTxt.fillColor || extra.defTxt.b != null || extra.defTxt.i != null)) {
      const d = {}; if (extra.defTxt.b != null) d.b = extra.defTxt.b; if (extra.defTxt.i != null) d.i = extra.defTxt.i;
      if (extra.defTxt.fillColor) d.rgb = extra.defTxt.fillColor;
      const o = {}; for (let i = 1; i <= 9; i++) o[i] = { def: d }; lsts.push(o);
    }
    if (ph && scope.level === "slide") {
      lsts.push(this.master.txStyles[styleKindOf(normPh(ph.type))] || {});
      for (const sp of [phc.masterSp, phc.layoutSp]) if (sp) { lsts.push(readLst(dig(sp, "txBody", "lstStyle"))); bodyPrs.push(dig(sp, "txBody", "bodyPr")); }
    } else if (scope.level === "master") lsts.push(this.master.txStyles.otherStyle || {});
    lsts.push(readLst(kid(txBody, "lstStyle"))); bodyPrs.push(kid(txBody, "bodyPr"));
    const bp = {};
    for (const n of bodyPrs) { if (!n) continue; for (const a of n.attributes) bp[a.name] = a.value; const af = firstOfKids([n], ["normAutofit", "spAutoFit", "noAutofit"]); if (af) bp.autofit = af; }
    const container = cell ? htmlEl("div", "px-tx px-tcell", null, box) : htmlEl("div", "px-tx", null, box);
    container.__px = { kind: "tx", node: txBody, owner };
    if (!cell) {
      const l = nm0(bp.lIns, 91440), t = nm0(bp.tIns, 45720), r = nm0(bp.rIns, 91440), b = nm0(bp.bIns, 45720);
      Object.assign(container.style, { padding: `${fx(t / EMU)}px ${fx(r / EMU)}px ${fx(b / EMU)}px ${fx(l / EMU)}px`, justifyContent: { ctr: "center", b: "flex-end", just: "space-between", dist: "space-around" }[bp.anchor] || "flex-start" });
      if (bp.wrap === "none") container.style.whiteSpace = "nowrap";
      if (bp.vert === "vert" || bp.vert === "eaVert") { container.style.writingMode = "vertical-rl"; }
      else if (bp.vert === "vert270") { container.style.writingMode = "vertical-rl"; container.style.transform = "rotate(180deg)"; }
    }
    let fscale = 1, lnRed = 0;
    if (bp.autofit && bp.autofit.localName === "normAutofit") { fscale = nm(bp.autofit, "fontScale", 100000) / 100000; lnRed = nm(bp.autofit, "lnSpcReduction", 0) / 1000; }
    const counters = [];
    let first = true;
    for (const p of kids(txBody, "p")) { this.paragraph(container, p, lsts, scope, fscale, lnRed, counters, first); first = false; }
    if (!kids(txBody, "p").length) htmlEl("div", "px-p", null, container).appendChild(document.createElement("br"));
    void w; void h;
  }
  paragraph(container, p, lsts, scope, fscale, lnRed, counters, isFirst) {
    const ctx = scope.ctx, pPrNode = kid(p, "pPr"), lvl = nm(pPrNode, "lvl", 0);
    let pp = {}; for (const l of lsts) pp = mergeP(pp, l[lvl + 1]);
    pp = mergeP(pp, readPPr(pPrNode));
    const div = htmlEl("div", "px-p", null, container);
    div.__px = { kind: "p", node: p };
    const def = pp.def || {};
    const sizeOf = r => (r.sz || 1800) / 100 * PT * fscale;
    /* tamanho base do parágrafo (para marcador, linha vazia, espaçamento): o da primeira execução */
    const firstRun = kids(p).find(c => ["r", "fld"].includes(c.localName)), firstR = mergeR(def, firstRun ? readRPr(kid(firstRun, "rPr")) : readRPr(kid(p, "endParaRPr")));
    const base = sizeOf(firstR);
    const st = div.style;
    st.fontSize = `${fx(base)}px`;
    st.textAlign = { l: "left", ctr: "center", r: "right", just: "justify", dist: "justify", justLow: "justify" }[pp.algn] || "left";
    if (pp.algn === "dist") st.textAlignLast = "justify";
    const marL = (pp.marL || 0) / EMU, ind = (pp.indent || 0) / EMU;
    if (marL) st.paddingLeft = `${fx(marL)}px`;
    if ((pp.marR || 0)) st.paddingRight = `${fx(pp.marR / EMU)}px`;
    if (ind) st.textIndent = `${fx(ind)}px`;
    const ls = pp.lnSpc;
    if (ls) st.lineHeight = ls.pts != null ? `${fx(ls.pts * PT)}px` : `${fx(1.2 * Math.max(0.1, (ls.pct - lnRed)) / 100)}`;
    else st.lineHeight = "1.2";
    const sp = (s, force) => (s ? (s.pts != null ? s.pts * PT : (s.pct / 100) * base * 1.2) : 0);
    if (!isFirst && pp.spcBef) st.marginTop = `${fx(sp(pp.spcBef))}px`;
    if (pp.spcAft) st.marginBottom = `${fx(sp(pp.spcAft))}px`;
    /* marcador */
    const bu = pp.bu;
    if (bu && bu.t !== "none" && kids(p).some(c => ["r", "fld", "br"].includes(c.localName))) {
      let label = "";
      if (bu.t === "char") label = bu.ch;
      else { counters.length = lvl + 1; counters[lvl] = (counters[lvl] != null ? counters[lvl] + 1 : (bu.start || 1)); label = numFmt(bu.type, counters[lvl]); }
      div.dataset.bu = label;
      st.setProperty("--bw", `${fx(Math.max(Math.abs(ind), base * 0.6))}px`);
      if (pp.buClr) { const c = firstColor(pp.buClr, ctx); if (c) st.setProperty("--bc", cssRgba(c)); }
      if (pp.buSz) st.setProperty("--bs", `${pp.buSz}%`);
      if (pp.buFont && !pp.buFont.startsWith("+") && !/^(wingdings|symbol|webdings)/i.test(pp.buFont)) st.setProperty("--bf", fontCss(pp.buFont));
    } else { counters.length = Math.min(counters.length, lvl); }
    /* execuções */
    let any = false;
    for (const c of kids(p)) {
      if (c.localName === "r" || c.localName === "fld") {
        const rp = mergeR(def, readRPr(kid(c, "rPr")));
        const span = htmlEl("span", null, null, div);
        let text = (kid(c, "t") || { textContent: "" }).textContent;
        if (c.localName === "fld") { span.dataset.fld = at(c, "type", ""); if (/^slidenum/i.test(at(c, "type", ""))) text = String(this.index + 1); }
        span.textContent = text;
        this.runStyle(span, rp, ctx, fscale, sizeOf(rp), base, def);
        any = true;
      } else if (c.localName === "br") { div.appendChild(document.createElement("br")); any = true; }
    }
    if (!any) div.appendChild(document.createElement("br"));
  }
  runStyle(span, rp, ctx, fscale, size, base) {
    const st = span.style;
    if (Math.abs(size - base) > 0.01) st.fontSize = `${fx(size)}px`;
    const ff = rp.latin ? (rp.latin === "+mj-lt" ? this.master.theme.major : rp.latin === "+mn-lt" ? this.master.theme.minor : rp.latin) : this.master.theme.minor;
    st.fontFamily = fontCss(ff);
    if (rp.b) st.fontWeight = "700"; if (rp.i) st.fontStyle = "italic";
    const deco = []; if (rp.u && rp.u !== "none") deco.push("underline"); if (rp.strike) deco.push("line-through");
    let color = null;
    if (rp.rgb) color = rp.rgb;
    if (rp.fill) {
      if (rp.fill.localName === "solidFill") color = firstColor(rp.fill, ctx);
      else if (rp.fill.localName === "gradFill") { const g = kids(kid(rp.fill, "gsLst"), "gs")[0]; color = g && firstColor(g, ctx); }
      else if (rp.fill.localName === "noFill") color = { r: 0, g: 0, b: 0, a: 0 };
    }
    if (rp.link) { const hl = schemeRgb("hlink", ctx); color = color && rp.fill ? color : hl; if (!deco.includes("underline")) deco.push("underline"); }
    if (!color) color = schemeRgb("tx1", ctx);
    st.color = cssRgba(color);
    if (deco.length) st.textDecoration = deco.join(" ");
    if (rp.spc) st.letterSpacing = `${fx(rp.spc / 100 * PT)}px`;
    if (rp.cap === "all") st.textTransform = "uppercase"; else if (rp.cap === "small") st.fontVariant = "small-caps";
    if (rp.baseline) { st.verticalAlign = rp.baseline > 0 ? "super" : "sub"; st.fontSize = `${fx(size * 0.66)}px`; }
    if (rp.highlight) { const c = firstColor(rp.highlight, ctx); if (c) st.backgroundColor = cssRgba(c); }
  }
}
const nm0 = (v, d) => { const x = Number(v); return v == null || v === "" || !Number.isFinite(x) ? d : x; };


/* ---------- 4-deck.js ---------- */

/* ============================================================
   APRESENTAÇÃO (Deck): abre o .pptx, lista os slides, desenha e (em 5-edit.js) edita/salva
   ============================================================ */
const MAX_PART_BYTES = 80 * 1024 * 1024, MAX_TOTAL_BYTES = 900 * 1024 * 1024;   /* por parte do arquivo / no total, já descompactado */
class Deck {
  constructor(pkg) {
    this.pkg = pkg; this.presPart = "ppt/presentation.xml";
    this.chains = new Map(); this.masters = new Map(); this.tableStyles = new Map();
    this.undo = []; this.redo = [];
  }
  static async open(input) {
    if (!root.JSZip) throw pxErr("jszip", "Leitor de PPTX indisponível");
    const buf = input instanceof Blob ? await input.arrayBuffer() : input;
    const u8 = new Uint8Array(buf);
    if (u8.length >= 4 && u8[0] === 0xD0 && u8[1] === 0xCF && u8[2] === 0x11 && u8[3] === 0xE0) throw pxErr("legacy", "Arquivo .ppt antigo ou protegido por senha");
    let zip;
    try { zip = await root.JSZip.loadAsync(buf); } catch (e) { throw pxErr("zip", "Não é um arquivo .pptx válido"); }
    /* arquivo "bomba" (poucos MB que viram GB): confere o tamanho descompactado declarado antes de ler qualquer parte */
    { let total = 0, big = false;
      zip.forEach((name, entry) => { const n = entry && entry._data ? Number(entry._data.uncompressedSize) : 0; if (n > 0) { total += n; if (n > MAX_PART_BYTES) big = true; } });
      if (big || total > MAX_TOTAL_BYTES) throw pxErr("toobig", "Arquivo grande demais depois de aberto"); }
    const pkg = new Pkg(zip), deck = new Deck(pkg);
    try {
      if (!zip.file("[Content_Types].xml") || !zip.file(deck.presPart)) throw pxErr("notpptx", "Não é um arquivo .pptx válido");
      await pkg.readDoc("[Content_Types].xml");
      await pkg.readDoc(deck.presPart); await pkg.readRels(deck.presPart);
      const refs = deck.slideRefs();
      if (!refs.length) throw pxErr("noslides", "A apresentação não tem slides");
      for (const r of refs) await deck.loadSlide(r.part);
      const ts = deck.pkg.relOfType(deck.presPart, RT("tableStyles"))[0];
      if (ts) { await pkg.readDoc(ts.path); deck.tsPart = ts.path; }
      deck.defaultLst = readLst(dig(deck.pres.documentElement, "defaultTextStyle"));
      deck.loadTableStyles();
    } catch (e) { pkg.dispose(); throw e.code ? e : pxErr("xml", "Não consegui ler o conteúdo do arquivo"); }
    return deck;
  }
  get pres() { return this.pkg.doc(this.presPart); }
  get size() { const s = dig(this.pres.documentElement, "sldSz"); return { w: nm(s, "cx", 9144000) / EMU, h: nm(s, "cy", 6858000) / EMU }; }
  slideRefs() {
    const lst = dig(this.pres.documentElement, "sldIdLst");
    return kids(lst, "sldId").map(e => { const rid = rattr(e, "id"), rel = this.pkg.rel(this.presPart, rid); return { idEl: e, rid, part: rel && rel.path, id: nm(e, "id", 0) }; }).filter(s => s.part);
  }
  get count() { return this.slideRefs().length; }
  isHidden(i) { const r = this.slideRefs()[i], d = r && this.pkg.doc(r.part); return !!d && at(d.documentElement, "show", "1") === "0"; }
  /* carrega slide + layout + mestre + tema (tudo o que o desenho precisa) */
  async loadSlide(part) {
    const pkg = this.pkg;
    if (this.chains.has(part)) return this.chains.get(part);
    await pkg.readDoc(part); await pkg.readRels(part);
    const lay = pkg.relOfType(part, RT("slideLayout"))[0];
    if (!lay) throw pxErr("xml", "Slide sem layout");
    await pkg.readDoc(lay.path); await pkg.readRels(lay.path);
    const mas = pkg.relOfType(lay.path, RT("slideMaster"))[0];
    if (!mas) throw pxErr("xml", "Layout sem mestre");
    await pkg.readDoc(mas.path); await pkg.readRels(mas.path);
    const th = pkg.relOfType(mas.path, RT("theme"))[0];
    if (!th) throw pxErr("xml", "Mestre sem tema");
    await pkg.readDoc(th.path);
    for (const dr of pkg.relOfType(part, RT_DIAGRAM_DRAWING)) { try { await pkg.readDoc(dr.path); } catch (e) { /* desenho opcional */ } }
    const chain = { slidePart: part, layoutPart: lay.path, masterPart: mas.path, themePart: th.path };
    this.chains.set(part, chain);
    return chain;
  }
  masterInfo(part) {
    if (this.masters.has(part)) return this.masters.get(part);
    const doc = this.pkg.doc(part), th = this.pkg.relOfType(part, RT("theme"))[0];
    const clrMap = {}; const cm = kid(doc.documentElement, "clrMap"); if (cm) for (const a of cm.attributes) clrMap[a.name] = a.value;
    const tx = kid(doc.documentElement, "txStyles");
    const info = { theme: parseTheme(this.pkg.doc(th.path)), clrMap, txStyles: { titleStyle: readLst(kid(tx, "titleStyle")), bodyStyle: readLst(kid(tx, "bodyStyle")), otherStyle: readLst(kid(tx, "otherStyle")) } };
    this.masters.set(part, info);
    return info;
  }
  loadTableStyles() {
    this.tableStyles = new Map();
    const doc = this.tsPart && this.pkg.doc(this.tsPart); if (!doc) return;
    const first = this.chains.values().next().value; if (!first) return;
    const m = this.masterInfo(first.masterPart), ctx = { theme: m.theme, clrMap: m.clrMap };
    const lnOf = ln => {
      if (!ln) return null; if (kid(ln, "noFill")) return "none";
      const c = firstColor(kid(ln, "solidFill"), ctx) || firstColor(ln, ctx);
      return c ? { w: Math.max(0.5, nm(ln, "w", 12700) / EMU), c } : null;
    };
    for (const s of kids(doc.documentElement, "tblStyle")) {
      const o = {};
      for (const part of kids(s)) {
        if (["tblBg", "extLst"].includes(part.localName)) continue;
        const e = {}, tx = kid(part, "tcTxStyle"), ts = kid(part, "tcStyle");
        if (tx) {
          if (tx.hasAttribute("b")) e.b = at(tx, "b") === "on"; if (tx.hasAttribute("i")) e.i = at(tx, "i") === "on";
          const fr = kid(tx, "fontRef"); e.color = firstColor(fr, ctx) || firstColor(tx, ctx) || null;
        }
        if (ts) {
          const f = dig(ts, "fill", "solidFill"); if (f) e.fill = { ctxColor: firstColor(f, ctx) };
          const bd = kid(ts, "tcBdr");
          if (bd) { e.borders = {}; for (const k of ["left", "right", "top", "bottom", "insideH", "insideV"]) { const b = kid(bd, k); if (b) { const v = lnOf(kid(b, "ln")); if (v) e.borders[k] = v; } } }
        }
        o[part.localName] = e;
      }
      this.tableStyles.set(at(s, "styleId", ""), o);
    }
  }
  /* famílias de fonte usadas (slides, layouts, mestres e tema) */
  fontFamilies() {
    const set = new Set();
    const add = (v, th) => { if (!v) return; if (v === "+mj-lt") v = th && th.major; else if (v === "+mn-lt") v = th && th.minor; if (v && !v.startsWith("+")) set.add(v); };
    for (const chain of this.chains.values()) {
      const m = this.masterInfo(chain.masterPart); add(m.theme.major); add(m.theme.minor);
      for (const part of [chain.slidePart, chain.layoutPart, chain.masterPart]) { const d = this.pkg.doc(part); if (d) for (const e of d.getElementsByTagNameNS(NS.a, "latin")) add(e.getAttribute("typeface"), m.theme); }
    }
    return [...set];
  }
  loadFonts() { return ensureFonts(this.fontFamilies()); }
  /* o que este arquivo tem e a tela não desenha igual (para avisar quem envia) */
  features() {
    const out = [];
    this.slideRefs().forEach((r, i) => {
      const d = this.pkg.doc(r.part); if (!d) return;
      for (const gf of d.getElementsByTagNameNS(NS.p, "graphicFrame")) {
        const uri = at(dig(gf, "graphic", "graphicData"), "uri", "");
        if (/\/chart$/.test(uri)) out.push({ slide: i + 1, kind: "chart" }); else if (/\/diagram$/.test(uri)) out.push({ slide: i + 1, kind: "diagram" }); else if (!/\/table$/.test(uri)) out.push({ slide: i + 1, kind: "other" });
      }
      if (d.getElementsByTagNameNS(NS.p, "timing").length) out.push({ slide: i + 1, kind: "animation" });
      for (const rel of this.pkg.relList(r.part)) if (/\/(video|audio|media)$/.test(rel.type)) out.push({ slide: i + 1, kind: "media" });
    });
    return out;
  }
  async imageUrls(parts, inline) {
    const map = new Map();
    for (const part of parts) {
      for (const rel of this.pkg.relOfType(part, RT("image"))) {
        if (!rel.path || map.has(rel.path)) continue;
        const url = inline ? await this.pkg.dataUrl(rel.path) : await this.pkg.blobUrl(rel.path);
        if (url) map.set(rel.path, url);
      }
    }
    return map;
  }
  /* desenha o slide i; devolve o elemento (.px-slide) com __warnings */
  async render(index, opts) {
    const ref = this.slideRefs()[index];
    if (!ref) throw pxErr("index", "Slide inexistente");
    const info = await this.loadSlide(ref.part);
    const urls = await this.imageUrls([ref.part, info.layoutPart, info.masterPart], opts && opts.inline);
    return new Renderer(this, ref, info, urls, opts, index).build();
  }
  dispose() { this.pkg.dispose(); }
}

root.PPTX = { Deck, Pkg, Renderer, ensureFonts, MIME_PPTX, EMU, pxErr, parseXml, serializeXml };
})(window);
