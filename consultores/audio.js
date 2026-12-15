/* Áudio do app dos consultores: converte a gravação para um formato que o WhatsApp (Meta) aceita e prepara áudios para tocar.

   Por que converter: o iPhone grava MP4 "fragmentado" (formato de streaming). A Meta baixa o arquivo, mas depois recusa a mensagem.
   Aqui a gravação é decodificada e refeita em:
     1) OGG/Opus (como a nota de voz do próprio WhatsApp) quando o aparelho sabe codificar Opus (WebCodecs); ou
     2) MP3 (biblioteca lamejs, em vendor/) quando não sabe.
   Tudo roda no aparelho; nada sai dele além do envio normal. O nome global é "Audios" (o nome "Audio" já é do navegador). */
(function (root) {
  "use strict";

  var OPUS_RATE = 48000, MP3_RATE = 44100, MP3_KBPS = 48;

  /* ---------------- decodificar e reamostrar ---------------- */
  function ctxClass() { return root.AudioContext || root.webkitAudioContext || null; }
  function offlineClass() { return root.OfflineAudioContext || root.webkitOfflineAudioContext || null; }

  function lerBytes(blob) {
    if (blob.arrayBuffer) return blob.arrayBuffer();
    return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; r.readAsArrayBuffer(blob); });
  }
  function decodificar(bytes) {
    var Ctx = ctxClass(); if (!Ctx) return Promise.reject(new Error("sem_audio_context"));
    var ctx = new Ctx();
    return new Promise(function (res, rej) {
      var p; try { p = ctx.decodeAudioData(bytes, res, rej); } catch (e) { rej(e); return; }
      if (p && p.then) p.then(res, rej);
    }).then(function (b) { try { ctx.close(); } catch (e) { /* já fechado */ } return b; }, function (e) { try { ctx.close(); } catch (e2) { /* já fechado */ } throw e; });
  }
  /* uma só faixa (mono) na taxa pedida: o próprio navegador mistura os canais e reamostra */
  function monoNaTaxa(buffer, taxa) {
    var Off = offlineClass(); if (!Off) return Promise.reject(new Error("sem_offline_context"));
    var frames = Math.max(1, Math.ceil(buffer.duration * taxa));
    var off = new Off(1, frames, taxa), src = off.createBufferSource();
    src.buffer = buffer; src.connect(off.destination); src.start(0);
    var p = off.startRendering();
    return (p && p.then ? p : new Promise(function (res) { off.oncomplete = function (e) { res(e.renderedBuffer); }; })).then(function (r) { return r.getChannelData(0); });
  }

  /* ---------------- OGG/Opus ---------------- */
  var CRC = (function () {
    var t = [], i, j, r;
    for (i = 0; i < 256; i++) { r = i << 24; for (j = 0; j < 8; j++) r = (r & 0x80000000) ? ((r << 1) ^ 0x04C11DB7) : (r << 1); t[i] = r >>> 0; }
    return t;
  })();
  function crcOgg(bytes) { var c = 0; for (var i = 0; i < bytes.length; i++) c = ((c << 8) ^ CRC[((c >>> 24) ^ bytes[i]) & 255]) >>> 0; return c; }
  function u32(v, out, o) { out[o] = v & 255; out[o + 1] = (v >>> 8) & 255; out[o + 2] = (v >>> 16) & 255; out[o + 3] = (v >>> 24) & 255; }

  /* uma página OGG: cabeçalho de 27 bytes + tabela de segmentos + dados dos pacotes */
  function paginaOgg(tipo, granule, serie, seq, pacotes) {
    var segs = [], total = 0, i, n;
    for (i = 0; i < pacotes.length; i++) {
      n = pacotes[i].length; total += n;
      while (n >= 255) { segs.push(255); n -= 255; }
      segs.push(n);
    }
    var out = new Uint8Array(27 + segs.length + total), o = 27 + segs.length;
    out.set([79, 103, 103, 83, 0, tipo], 0);                       /* "OggS", versão 0, tipo */
    u32(granule % 4294967296, out, 6); u32(Math.floor(granule / 4294967296), out, 10);
    u32(serie, out, 14); u32(seq, out, 18); out[26] = segs.length;
    for (i = 0; i < segs.length; i++) out[27 + i] = segs[i];
    for (i = 0; i < pacotes.length; i++) { out.set(pacotes[i], o); o += pacotes[i].length; }
    u32(crcOgg(out), out, 22);
    return out;
  }
  function texto(s) { var b = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 127; return b; }

  /* pacotes Opus (20 ms cada) → arquivo .ogg; "amostras" = quantas amostras reais (48 kHz) a gravação tem */
  function montarOgg(pacotes, amostras, preSkip) {
    var serie = Math.floor(Math.random() * 4294967295), seq = 0, partes = [];
    var head = new Uint8Array(19);
    head.set(texto("OpusHead"), 0); head[8] = 1; head[9] = 1; head[10] = preSkip & 255; head[11] = (preSkip >> 8) & 255;
    u32(OPUS_RATE, head, 12); head[16] = 0; head[17] = 0; head[18] = 0;           /* ganho 0, mapa de canais 0 */
    var v = texto("Peregrinos"), tags = new Uint8Array(8 + 4 + v.length + 4);
    tags.set(texto("OpusTags"), 0); u32(v.length, tags, 8); tags.set(v, 12); u32(0, tags, 12 + v.length);
    partes.push(paginaOgg(2, 0, serie, seq++, [head]));
    partes.push(paginaOgg(0, 0, serie, seq++, [tags]));
    var i = 0, feitos = 0, ate, grupo, segs;
    while (i < pacotes.length) {
      grupo = []; segs = 0;
      while (i < pacotes.length && grupo.length < 50) {
        var need = Math.floor(pacotes[i].length / 255) + 1;
        if (segs + need > 255) break;
        grupo.push(pacotes[i]); segs += need; i++;
      }
      if (!grupo.length) throw new Error("pacote_grande");
      feitos += grupo.length * 960;
      var ultima = i >= pacotes.length;
      ate = ultima ? Math.min(feitos, preSkip + amostras) : feitos;    /* a última página corta o silêncio que sobrou */
      partes.push(paginaOgg(ultima ? 4 : 0, ate, serie, seq++, grupo));
    }
    return new Blob(partes, { type: "audio/ogg" });
  }

  function opusSuportado() { return typeof root.AudioEncoder === "function" && typeof root.AudioData === "function"; }
  function paraOgg(pcm) {
    var cfg = { codec: "opus", sampleRate: OPUS_RATE, numberOfChannels: 1, bitrate: 32000 };
    return root.AudioEncoder.isConfigSupported(cfg).then(function (r) {
      if (!r || !r.supported) throw new Error("opus_nao_suportado");
      return new Promise(function (resolve, reject) {
        var pacotes = [], preSkip = 312, viuDescricao = false;
        var enc = new root.AudioEncoder({
          output: function (chunk, meta) {
            var b = new Uint8Array(chunk.byteLength); chunk.copyTo(b); pacotes.push(b);
            var d = meta && meta.decoderConfig && meta.decoderConfig.description;
            if (d && !viuDescricao) {
              viuDescricao = true;
              var dv = new Uint8Array(d.buffer ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d);
              if (dv.length >= 12 && dv[0] === 79 && dv[1] === 112) preSkip = dv[10] | (dv[11] << 8);
            }
          },
          error: function (e) { reject(e); }
        });
        try {
          enc.configure(cfg);
          var FR = 960;
          for (var i = 0; i < pcm.length; i += FR) {
            var dados = new Float32Array(FR); dados.set(pcm.subarray(i, Math.min(i + FR, pcm.length)));
            var ad = new root.AudioData({ format: "f32", sampleRate: OPUS_RATE, numberOfFrames: FR, numberOfChannels: 1, timestamp: Math.round(i * 1e6 / OPUS_RATE), data: dados });
            enc.encode(ad); ad.close();
          }
          enc.flush().then(function () {
            try { enc.close(); } catch (e) { /* já fechado */ }
            if (!pacotes.length) { reject(new Error("opus_vazio")); return; }
            resolve(montarOgg(pacotes, pcm.length, preSkip));
          }, reject);
        } catch (e) { reject(e); }
      });
    });
  }

  /* ---------------- MP3 ---------------- */
  function carregarLame() {
    if (root.lamejs && root.lamejs.Mp3Encoder) return Promise.resolve();
    return new Promise(function (res, rej) {
      var s = document.createElement("script"); s.src = "/consultores/vendor/lame.min.js?v=1"; s.async = true;
      s.onload = function () { root.lamejs && root.lamejs.Mp3Encoder ? res() : rej(new Error("lame_vazio")); };
      s.onerror = function () { rej(new Error("lame_nao_carregou")); };
      document.head.appendChild(s);
    });
  }
  function paraMp3(pcm) {
    return carregarLame().then(function () {
      var enc = new root.lamejs.Mp3Encoder(1, MP3_RATE, MP3_KBPS), partes = [], i = 0, BLOCO = 1152;
      var pcm16 = new Int16Array(pcm.length);
      for (var k = 0; k < pcm.length; k++) { var x = Math.max(-1, Math.min(1, pcm[k])); pcm16[k] = x < 0 ? x * 32768 : x * 32767; }
      return new Promise(function (resolve, reject) {
        function passo() {
          try {
            var ate = Math.min(pcm16.length, i + BLOCO * 200);
            for (; i < ate; i += BLOCO) { var o = enc.encodeBuffer(pcm16.subarray(i, Math.min(i + BLOCO, pcm16.length))); if (o.length) partes.push(o); }
            if (i < pcm16.length) { setTimeout(passo, 0); return; }   /* respira entre blocos: a tela não trava */
            var fim = enc.flush(); if (fim.length) partes.push(fim);
            resolve(new Blob(partes, { type: "audio/mpeg" }));
          } catch (e) { reject(e); }
        }
        passo();
      });
    });
  }

  /* ---------------- API ---------------- */
  /* gravação (qualquer formato que o navegador entenda) → { blob, mime, ext, via } pronto para a Meta */
  function preparar(blob) {
    return lerBytes(blob).then(decodificar).then(function (buf) {
      var mp3 = function () { return monoNaTaxa(buf, MP3_RATE).then(paraMp3).then(function (b) { return { blob: b, mime: "audio/mpeg", ext: "mp3", via: "mp3" }; }); };
      if (opusSuportado()) {
        return monoNaTaxa(buf, OPUS_RATE).then(paraOgg).then(function (b) { return { blob: b, mime: "audio/ogg", ext: "ogg", via: "opus" }; }).catch(mp3);
      }
      return mp3();
    });
  }

  /* WAV de 16 bits para tocar o que o navegador não toca sozinho (ex.: OGG/Opus no Safari) */
  function paraWav(buffer) {
    var n = buffer.length, ch = buffer.numberOfChannels, taxa = buffer.sampleRate, dados = new Int16Array(n), c, i, soma;
    for (i = 0; i < n; i++) { soma = 0; for (c = 0; c < ch; c++) soma += buffer.getChannelData(c)[i]; var x = Math.max(-1, Math.min(1, soma / ch)); dados[i] = x < 0 ? x * 32768 : x * 32767; }
    var h = new Uint8Array(44), dv = new DataView(h.buffer);
    h.set(texto("RIFF"), 0); dv.setUint32(4, 36 + dados.length * 2, true); h.set(texto("WAVEfmt "), 8);
    dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, taxa, true);
    dv.setUint32(28, taxa * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); h.set(texto("data"), 36); dv.setUint32(40, dados.length * 2, true);
    return new Blob([h, dados], { type: "audio/wav" });
  }
  /* endereço (https) → endereço blob: de um WAV; usado só quando o <audio> não consegue tocar o original */
  function tocavel(url) {
    return fetch(url).then(function (r) { if (!r.ok) throw new Error("baixar_" + r.status); return r.arrayBuffer(); }).then(decodificar).then(function (b) {
      return { url: URL.createObjectURL(paraWav(b)), duracao: b.duration };
    });
  }

  root.Audios = { preparar: preparar, tocavel: tocavel, opusSuportado: opusSuportado, _montarOgg: montarOgg, _paraOgg: paraOgg, _paraMp3: paraMp3, _decodificar: function (b) { return lerBytes(b).then(decodificar); }, _monoNaTaxa: monoNaTaxa };
})(typeof window !== "undefined" ? window : globalThis);
