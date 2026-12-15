/* Emojis do app dos consultores: lista por categoria + "usados recentemente".
   Os desenhos vêm do próprio aparelho: no iPhone e no Mac são os mesmos emojis do WhatsApp (Apple); em outros aparelhos, os do sistema.
   Só dados e funções simples, sem tocar na tela (a tela fica no app.js). */
(function (root) {
  "use strict";

  /* texto sem cor (☺ ❤ ✈ …) precisa do sinal U+FE0F para virar emoji colorido; coloca sozinho quando falta */
  var TEM_PROP = (function () { try { new RegExp("\\p{Emoji}", "u"); return true; } catch (e) { return false; } })();
  function emojiCompleto(t) {
    if (!TEM_PROP || t.length > 2 && t.indexOf("‍") >= 0) return t;
    if (/^\p{Emoji}$/u.test(t) && !/^\p{Emoji_Presentation}$/u.test(t) && !/^[0-9#*]$/.test(t)) return t + "️";
    return t;
  }
  function lista(texto) {
    return texto.split(/\s+/).filter(Boolean).map(emojiCompleto);
  }
  function bandeiras(codigos) {
    return codigos.split(/\s+/).filter(Boolean).map(function (c) {
      return String.fromCodePoint(0x1F1E6 + c.charCodeAt(0) - 65, 0x1F1E6 + c.charCodeAt(1) - 65);
    });
  }
  var TECLAS = "0123456789".split("").map(function (d) { return d + "️⃣"; });

  var ROSTOS = "😀 😃 😄 😁 😆 😅 🤣 😂 🙂 🙃 😉 😊 😇 🥰 😍 🤩 😘 😗 ☺ 😚 😙 🥲 😋 😛 😜 🤪 😝 🤑 🤗 🤭 🤫 🤔 🤐 🤨 😐 😑 😶 😏 😒 🙄 😬 🤥 😌 😔 😪 🤤 😴 😷 🤒 🤕 🤢 🤮 🤧 🥵 🥶 🥴 😵 🤯 🤠 🥳 🥸 😎 🤓 🧐 😕 😟 🙁 ☹ 😮 😯 😲 😳 🥺 😦 😧 😨 😰 😥 😢 😭 😱 😖 😣 😞 😓 😩 😫 🥱 😤 😡 😠 🤬 😈 👿 💀 ☠ 💩 🤡 👹 👺 👻 👽 👾 🤖 😺 😸 😹 😻 😼 😽 🙀 😿 😾 🙈 🙉 🙊 💋 💌 💘 💝 💖 💗 💓 💞 💕 💟 ❣ 💔 ❤ 🧡 💛 💚 💙 💜 🤎 🖤 🤍 💯 💢 💥 💫 💦 💨 🕳 💬 🗨 💭 💤";

  var GENTE = "👋 🤚 🖐 ✋ 🖖 👌 🤌 🤏 ✌ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 ☝ 👍 👎 ✊ 👊 🤛 🤜 👏 🙌 👐 🤲 🤝 🙏 ✍ 💅 🤳 💪 🦾 🦵 🦶 👂 👃 🧠 🦷 👀 👁 👅 👄 👶 🧒 👦 👧 🧑 👱 👨 🧔 👩 🧓 👴 👵 🙍 🙎 🙅 🙆 💁 🙋 🧏 🙇 🤦 🤷 👮 🕵 💂 👷 🤴 👸 👳 👲 🧕 🤵 👰 🤰 🤱 👼 🎅 🤶 🦸 🦹 🧙 🧚 🧛 🧜 🧝 🧞 🧟 💆 💇 🚶 🏃 💃 🕺 👯 🧖 🧘 👭 👫 👬 💏 💑 👪 👣 🗣 👤 👥";

  var NATUREZA = "🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🐔 🐧 🐦 🐤 🦆 🦅 🦉 🦇 🐺 🐗 🐴 🦄 🐝 🐛 🦋 🐌 🐞 🐜 🕷 🦂 🐢 🐍 🦎 🐙 🦑 🦐 🦀 🐡 🐠 🐟 🐬 🐳 🐋 🦈 🐊 🐅 🐆 🦓 🦍 🐘 🦛 🦏 🐪 🐫 🦒 🦘 🐃 🐂 🐄 🐎 🐖 🐏 🐑 🦙 🐐 🦌 🐕 🐩 🐈 🐓 🦃 🦚 🦜 🦢 🕊 🐇 🦝 🦨 🦡 🐁 🐀 🐿 🦔 🌵 🎄 🌲 🌳 🌴 🌱 🌿 ☘ 🍀 🎍 🍃 🍂 🍁 🍄 🌾 💐 🌷 🌹 🥀 🌺 🌸 🌼 🌻 🌞 🌝 🌛 🌜 🌚 🌕 🌖 🌗 🌘 🌑 🌒 🌓 🌔 🌙 🌎 🌍 🌏 🪐 ⭐ 🌟 ✨ ⚡ ☄ 🔥 🌪 🌈 ☀ 🌤 ⛅ 🌥 ☁ 🌦 🌧 ⛈ 🌩 🌨 ❄ ☃ ⛄ 🌬 💧 ☔ ☂ 🌊 🌫";

  var COMIDA = "🍏 🍎 🍐 🍊 🍋 🍌 🍉 🍇 🍓 🫐 🍈 🍒 🍑 🥭 🍍 🥥 🥝 🍅 🍆 🥑 🥦 🥬 🥒 🌶 🌽 🥕 🧄 🧅 🥔 🍠 🥐 🥯 🍞 🥖 🥨 🧀 🥚 🍳 🧈 🥞 🧇 🥓 🥩 🍗 🍖 🌭 🍔 🍟 🍕 🥪 🥙 🧆 🌮 🌯 🥗 🥘 🍝 🍜 🍲 🍛 🍣 🍱 🥟 🍤 🍙 🍚 🍘 🍥 🥠 🍢 🍡 🍧 🍨 🍦 🥧 🧁 🍰 🎂 🍮 🍭 🍬 🍫 🍿 🍩 🍪 🌰 🥜 🍯 🥛 🍼 ☕ 🍵 🧃 🥤 🍶 🍺 🍻 🥂 🍷 🥃 🍸 🍹 🍾 🧊 🥄 🍴 🍽 🥣 🥡 🥢 🧂";

  var ATIVIDADES = "⚽ 🏀 🏈 ⚾ 🥎 🎾 🏐 🏉 🥏 🎱 🏓 🏸 🏒 🏑 🥍 🏏 ⛳ 🏹 🎣 🥊 🥋 🎽 🛹 🛼 ⛸ 🥌 🎿 ⛷ 🏂 🏋 🤼 🤸 ⛹ 🤺 🤾 🏌 🏇 🏄 🏊 🤽 🚣 🧗 🚵 🚴 🏆 🥇 🥈 🥉 🏅 🎖 🏵 🎗 🎫 🎟 🎪 🎭 🎨 🎬 🎤 🎧 🎼 🎹 🥁 🎷 🎺 🎸 🎻 🎲 ♟ 🎯 🎳 🎮 🎰 🧩 🎉 🎊 🎈 🎁 🎀";

  var VIAGEM = "✈ 🛫 🛬 🛩 💺 🧳 🛂 🛃 🛄 🛅 🌐 🗺 🧭 🚗 🚕 🚙 🚌 🚎 🏎 🚓 🚑 🚒 🚐 🚚 🚛 🚜 🛵 🏍 🚲 🛴 🚨 🚔 🚍 🚘 🚖 🚡 🚠 🚟 🚃 🚋 🚞 🚝 🚄 🚅 🚈 🚂 🚆 🚇 🚊 🚉 🛰 🚀 🛸 🚁 🛶 ⛵ 🚤 🛥 🛳 ⛴ 🚢 ⚓ ⛽ 🚧 🚦 🚥 🗿 🗽 🗼 🏰 🏯 🏟 🎡 🎢 🎠 ⛲ ⛱ 🏖 🏝 🏜 🌋 ⛰ 🏔 🗻 🏕 ⛺ 🏠 🏡 🏘 🏚 🏗 🏭 🏢 🏬 🏣 🏤 🏥 🏦 🏨 🏪 🏫 🏩 💒 🏛 ⛪ 🕌 🕍 ⛩ 🌁 🌃 🏙 🌄 🌅 🌆 🌇 🌉 🌌 🎑 🏞";

  var OBJETOS = "⌚ 📱 📲 💻 ⌨ 🖥 🖨 🖱 💽 💾 💿 📀 🎥 🎞 📞 ☎ 📟 📠 📺 📻 🎙 ⏰ ⏳ ⌛ 📡 🔋 🔌 💡 🔦 🕯 💸 💵 💴 💶 💷 💰 💳 🧾 💎 ⚖ 🔧 🔨 ⚒ 🛠 ⛏ 🔩 ⚙ 🧰 🧲 🛡 🔮 📿 🧿 💈 🔭 🔬 💊 💉 🩸 🧬 🦠 🧪 🌡 🧹 🧺 🧻 🚽 🚿 🛁 🧼 🧽 🔑 🗝 🚪 🛋 🛏 🧸 🖼 🛍 🛒 ✉ 📩 📨 📧 📦 📫 📪 📬 📭 📮 📝 📁 📂 🗂 📅 📆 🗒 🗓 📇 📈 📉 📊 📋 📌 📍 📎 🖇 📏 📐 ✂ 🗃 🗄 🗑 🔒 🔓 🔏 🔐 📕 📗 📘 📙 📚 📖 🔖 🏷 📓 📔 📒 📃 📜 📄 📰 🗞 🔍 🔎 🖊 🖋 ✒ 🖌 🖍 ✏ 📣 📢 🔔 🔕 🎓 👓 🕶 👔 👕 👖 🧣 🧤 🧥 👗 👘 👙 👚 👛 👜 👝 🎒 👞 👟 👠 👡 👢 👑 👒 🎩 🧢 💄 💍 💼";

  var SIMBOLOS = "✅ ☑ ✔ ❌ ❎ ➕ ➖ ➗ ✖ ♾ ‼ ⁉ ❓ ❔ ❕ ❗ 〰 © ® ™ 🔟 🔠 🔡 🔢 🔣 🔤 🅰 🆎 🅱 🆑 🆒 🆓 ℹ 🆔 Ⓜ 🆕 🆖 🅾 🆗 🅿 🆘 🆙 🆚 🔴 🟠 🟡 🟢 🔵 🟣 🟤 ⚫ ⚪ 🟥 🟧 🟨 🟩 🟦 🟪 🟫 ⬛ ⬜ ◼ ◻ 🔶 🔷 🔸 🔹 🔺 🔻 💠 🔘 🔳 🔲 ➡ ⬅ ⬆ ⬇ ↗ ↘ ↙ ↖ ↕ ↔ ↩ ↪ ⤴ ⤵ 🔃 🔄 🔙 🔚 🔛 🔜 🔝 ⚠ 🚫 ⛔ 📵 🔞 ♻ ⚜ 🔱 ✳ ❇ ✴ 💲 ⭕ ▶ ⏸ ⏯ ⏹ ⏺ ⏭ ⏮ ⏩ ⏪ 🔼 🔽 ➰ ➿ 🎦 🔅 🔆 📶 📳 📴 ✝ ☮ ☯";

  var FAMILIA = "\u{1F468}‍\u{1F469}‍\u{1F467}‍\u{1F466}";

  /* países que mais aparecem no intercâmbio, depois os demais */
  var PAISES = "BR IE PT GB US CA AU NZ MT ES IT DE FR NL BE CH AT SE NO DK FI IS PL GR CZ HU RO HR LU AR CL UY PY BO PE EC CO VE MX CU ZA AE IL TR JP KR CN IN RU UA";

  var CATEGORIAS = [
    { id: "recentes", rotulo: "Usados recentemente", icone: "\u{1F552}", itens: [] },
    { id: "rostos", rotulo: "Rostos e corações", icone: "\u{1F600}", itens: lista(ROSTOS) },
    { id: "gente", rotulo: "Gestos e pessoas", icone: "\u{1F44B}", itens: lista(GENTE).concat([FAMILIA]) },
    { id: "natureza", rotulo: "Animais e natureza", icone: "\u{1F43B}", itens: lista(NATUREZA) },
    { id: "comida", rotulo: "Comidas e bebidas", icone: "\u{1F354}", itens: lista(COMIDA) },
    { id: "atividades", rotulo: "Atividades", icone: "⚽", itens: lista(ATIVIDADES) },
    { id: "viagem", rotulo: "Viagem e lugares", icone: "✈️", itens: lista(VIAGEM) },
    { id: "objetos", rotulo: "Objetos", icone: "\u{1F4A1}", itens: lista(OBJETOS) },
    { id: "simbolos", rotulo: "Símbolos", icone: "❤️", itens: lista(SIMBOLOS).concat(TECLAS) },
    { id: "bandeiras", rotulo: "Bandeiras", icone: "\u{1F3F3}️", itens: lista("🏁 🚩 🎌 🏴 🏳").concat(bandeiras(PAISES)) }
  ];

  /* recentes: os últimos usados primeiro, sem repetir */
  var MAX_RECENTES = 32;
  function pushRecente(lista0, em) {
    var out = [em];
    for (var i = 0; i < lista0.length && out.length < MAX_RECENTES; i++) if (lista0[i] !== em) out.push(lista0[i]);
    return out;
  }

  /* apaga o último emoji (ou letra) antes do cursor; um emoji composto conta como um só */
  function apagarAntes(texto, pos) {
    var antes = texto.slice(0, pos), depois = texto.slice(pos);
    if (!antes) return { texto: texto, pos: pos };
    var partes;
    if (typeof Intl !== "undefined" && Intl.Segmenter) {
      partes = Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(antes), function (s) { return s.segment; });
    } else partes = Array.from(antes);
    partes.pop();
    var novo = partes.join("");
    return { texto: novo + depois, pos: novo.length };
  }

  /* põe o emoji na posição do cursor, respeitando o limite da caixa; devolve null se não couber */
  function inserir(texto, ini, fim, em, max) {
    if (ini == null || ini > texto.length) ini = texto.length;
    if (fim == null || fim < ini || fim > texto.length) fim = ini;
    var novo = texto.slice(0, ini) + em + texto.slice(fim);
    if (max && novo.length > max) return null;
    return { texto: novo, pos: ini + em.length };
  }

  root.Emojis = { CATEGORIAS: CATEGORIAS, pushRecente: pushRecente, apagarAntes: apagarAntes, inserir: inserir, MAX_RECENTES: MAX_RECENTES };
})(typeof window !== "undefined" ? window : globalThis);
