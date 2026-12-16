/* wa-send — envia a resposta de um consultor pelo número oficial da Peregrinos (API de Cloud da Meta).

   QUEM PODE RESPONDER a cada conversa e se a janela de 24 h ainda está aberta é decidido NO BANCO
   (wa_enqueue_outbound → wa_can_see). Esta função chama o banco com o login de quem pediu, chama a Meta e grava o
   resultado com wa_marcar_envio (só a chave de serviço executa essa função).

   Segredos (Supabase › Edge Functions › Secrets):
     WHATSAPP_ACCESS_TOKEN      token de acesso do usuário do sistema na Meta. NUNCA no código nem no chat.
     WHATSAPP_PHONE_NUMBER_ID   o mesmo id que o whatsapp-webhook já usa.
     WHATSAPP_API_VERSION       opcional; padrão v23.0 (conferir na documentação da Meta ao ligar o número).
   Sem os dois primeiros, a função responde nao_configurado e não grava nada.

   Pedidos:  { action: "status" }                  → { ok, configured }
             { conversation_id, body }             → { ok, message_id, status }
             { action: "template", template, params: [..], conversation_id }          → { ok, message_id, conversation_id, status }
             { action: "template", template, params: [..], lead_id, phone }           (lead sem conversa: o banco a cria)
             { action: "media", conversation_id, media_path, name, caption }          → { ok, message_id, status }
             Anexo (imagem, vídeo, áudio, documento): o app grava o arquivo no Storage (wa-media/<conversa>/out/…) e pede o envio aqui;
             o banco confere permissão, janela de 24 h, tipo e tamanho (wa_enqueue_media, migração 176) e esta função manda à Meta o link
             temporário do arquivo.
             Modelo (template) é o único jeito de puxar conversa ou voltar depois de 24 h; o banco só aceita modelo APROVADO na Meta
             (wa_enqueue_template, migração 174).
   Os erros devolvem só um código curto: nunca o texto da Meta, o token, o telefone ou o conteúdo da mensagem.
   Nenhum dado de cliente vai para o log. */

const SITE_ORIGIN = "https://crm.peregrinosintercambio.com";
/* endereços de onde o app pode chamar esta função: o domínio do CRM e o endereço da Vercel do mesmo projeto
   (consultor que abre o app por lá também precisa conseguir enviar). Qualquer outro recebe o do CRM e o navegador bloqueia. */
const ORIGENS = [SITE_ORIGIN, "https://peregrinosintercambio-pi.vercel.app"];
const CORS = {
  "Access-Control-Allow-Origin": SITE_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "600",
  "Vary": "Origin"
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TELEFONE = /^[0-9]{6,15}$/;
const MAX_CHARS = 4000;
/* mensagens que o banco levanta (texto exato) → status HTTP da resposta */
const ERROS_DO_BANCO = { sem_login: 401, sem_acesso: 403, fora_da_janela: 409, mensagem_vazia: 400, mensagem_longa: 400,
  modelo_indisponivel: 409, modelo_recente: 409, parametros_invalidos: 400, lead_invalido: 400, telefone_invalido: 422,
  tipo_nao_aceito: 415, arquivo_grande: 413, arquivo_inexistente: 400, legenda_longa: 400, contato_bloqueado: 403 };
const NOME_MODELO = /^[a-z0-9_]{1,200}$/;

function json(status, corpo) {
  return new Response(JSON.stringify(corpo), {
    status: status,
    headers: Object.assign({ "Content-Type": "application/json; charset=utf-8" }, CORS)
  });
}

export function createHandler(deps) {
  const env = deps.env || {};
  const doFetch = deps.fetch;
  const token = env.WHATSAPP_ACCESS_TOKEN || "";
  const phoneId = env.WHATSAPP_PHONE_NUMBER_ID || "";
  const apiVersion = env.WHATSAPP_API_VERSION || "v23.0";
  const configurado = !!(token && phoneId);
  const supaUrl = String(env.SUPABASE_URL || "").replace(/\/+$/, "");
  const chaveServico = env.SUPABASE_SERVICE_ROLE_KEY || "";

  async function rpc(nome, args, cabecalhos) {
    const res = await doFetch(supaUrl + "/rest/v1/rpc/" + nome, {
      method: "POST",
      headers: Object.assign({ "Content-Type": "application/json" }, cabecalhos),
      body: JSON.stringify(args)
    });
    let dados = null;
    try { dados = await res.json(); } catch (e) { dados = null; }
    return { ok: res.ok, status: res.status, dados: dados };
  }
  /* com o login de quem pediu: o banco confere o usuário, o cargo e a conversa */
  function comLogin(req) {
    return { apikey: req.headers.get("apikey") || env.SUPABASE_ANON_KEY || "", Authorization: req.headers.get("authorization") || "" };
  }
  function comServico() {
    return { apikey: chaveServico, Authorization: "Bearer " + chaveServico };
  }
  async function marcar(mensagem, status, waId, erro) {
    const r = await rpc("wa_marcar_envio", { p_message_id: mensagem, p_status: status, p_wa_message_id: waId || null, p_erro: erro || null }, comServico());
    if (!r.ok) console.error("wa-send: não consegui gravar o resultado do envio (HTTP " + r.status + ")");
    return r.ok;
  }

  /* chama a Meta e grava o resultado; devolve null se enviou, ou a resposta de erro para o app */
  async function chamarMeta(mensagem, payload) {
    let res = null, dados = null;
    try {
      res = await doFetch("https://graph.facebook.com/" + apiVersion + "/" + encodeURIComponent(phoneId) + "/messages", {
        method: "POST",
        headers: { "Authorization": "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      try { dados = await res.json(); } catch (e) { dados = null; }
    } catch (e) {
      await marcar(mensagem, "failed", null, "rede");
      return json(502, { ok: false, code: "rede" });
    }
    const waId = dados && Array.isArray(dados.messages) && dados.messages[0] ? dados.messages[0].id : null;
    if (res.ok && waId) {
      await marcar(mensagem, "sent", String(waId), null);
      return null;
    }
    const erro = dados && dados.error ? String(dados.error.code || dados.error.error_subcode || res.status) : "HTTP " + res.status;
    await marcar(mensagem, "failed", null, erro);
    return json(502, { ok: false, code: "envio_recusado" });
  }

  /* modelo aprovado pela Meta: primeiro contato com um lead, ou volta depois das 24 h */
  async function enviarModelo(req, pedido) {
    const convId = typeof pedido.conversation_id === "string" ? pedido.conversation_id : "";
    const leadId = typeof pedido.lead_id === "string" ? pedido.lead_id : "";
    const nome = typeof pedido.template === "string" ? pedido.template : "";
    const telefone = typeof pedido.phone === "string" ? pedido.phone : "";
    const params = pedido.params;
    if (!NOME_MODELO.test(nome) || !Array.isArray(params) || params.length < 1 || params.length > 10
        || params.some(function (p) { return typeof p !== "string"; })) return json(400, { ok: false, code: "pedido_invalido" });
    if ((convId ? 1 : 0) + (leadId ? 1 : 0) !== 1) return json(400, { ok: false, code: "pedido_invalido" });
    if ((convId && !UUID.test(convId)) || (leadId && !UUID.test(leadId))) return json(400, { ok: false, code: "pedido_invalido" });
    if (leadId && !/^[0-9]{6,15}$/.test(telefone)) return json(400, { ok: false, code: "telefone_invalido" });

    /* sem os segredos da Meta, só conversa de TESTE passa (nela nada vai à Meta) */
    if (!configurado) {
      if (!convId) return json(503, { ok: false, code: "nao_configurado" });
      const teste = await doFetch(supaUrl + "/rest/v1/wa_conversations?select=is_test&id=eq." + convId, { method: "GET", headers: comLogin(req) })
        .then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; });
      if (!Array.isArray(teste) || !teste[0] || teste[0].is_test !== true) return json(503, { ok: false, code: "nao_configurado" });
    }

    const enf = await rpc("wa_enqueue_template", { p_conv: convId || null, p_lead: leadId || null, p_phone: leadId ? telefone : null, p_template: nome, p_params: params }, comLogin(req));
    if (!enf.ok) {
      if (enf.status === 401) return json(401, { ok: false, code: "sem_login" });
      const msg = enf.dados && typeof enf.dados.message === "string" ? enf.dados.message.trim() : "";
      if (Object.prototype.hasOwnProperty.call(ERROS_DO_BANCO, msg)) return json(ERROS_DO_BANCO[msg], { ok: false, code: msg });
      console.error("wa-send: o banco recusou o modelo (HTTP " + enf.status + ")");
      return json(500, { ok: false, code: "erro_interno" });
    }
    const linha = Array.isArray(enf.dados) ? enf.dados[0] : enf.dados;
    if (!linha || !linha.msg_id || !linha.conv_id) return json(500, { ok: false, code: "erro_interno" });
    const mensagem = linha.msg_id;

    if (linha.conv_is_test) {
      await marcar(mensagem, "sent", null, null);
      return json(200, { ok: true, message_id: mensagem, conversation_id: linha.conv_id, status: "sent", simulado: true });
    }
    const para = String(linha.to_phone || "");
    if (!TELEFONE.test(para)) {
      await marcar(mensagem, "failed", null, "telefone_invalido");
      return json(422, { ok: false, code: "telefone_invalido" });
    }
    const textos = Array.isArray(linha.tpl_params) ? linha.tpl_params : [];
    const falha = await chamarMeta(mensagem, {
      messaging_product: "whatsapp", recipient_type: "individual", to: para, type: "template",
      template: {
        name: String(linha.tpl_name), language: { code: String(linha.tpl_language || "pt_BR") },
        components: [{ type: "body", parameters: textos.map(function (t) { return { type: "text", text: String(t) }; }) }]
      }
    });
    if (falha) return falha;
    return json(200, { ok: true, message_id: mensagem, conversation_id: linha.conv_id, status: "sent" });
  }

  /* anexo: o arquivo já está no Storage; o banco confere tudo e a Meta recebe um link temporário */
  async function enviarMidia(req, pedido) {
    const convId = typeof pedido.conversation_id === "string" ? pedido.conversation_id : "";
    const caminho = typeof pedido.media_path === "string" ? pedido.media_path : "";
    const nome = typeof pedido.name === "string" ? pedido.name.slice(0, 200) : "";
    const legenda = typeof pedido.caption === "string" ? pedido.caption.trim() : "";
    if (!UUID.test(convId) || !caminho || caminho.length > 300 || caminho.indexOf(convId + "/out/") !== 0 || caminho.indexOf("..") >= 0) {
      return json(400, { ok: false, code: "pedido_invalido" });
    }
    if (legenda.length > 1000) return json(400, { ok: false, code: "legenda_longa" });

    if (!configurado) {
      const teste = await doFetch(supaUrl + "/rest/v1/wa_conversations?select=is_test&id=eq." + convId, { method: "GET", headers: comLogin(req) })
        .then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; });
      if (!Array.isArray(teste) || !teste[0] || teste[0].is_test !== true) return json(503, { ok: false, code: "nao_configurado" });
    }

    const enf = await rpc("wa_enqueue_media", { p_conv: convId, p_path: caminho, p_name: nome, p_caption: legenda }, comLogin(req));
    if (!enf.ok) {
      if (enf.status === 401) return json(401, { ok: false, code: "sem_login" });
      const msg = enf.dados && typeof enf.dados.message === "string" ? enf.dados.message.trim() : "";
      if (Object.prototype.hasOwnProperty.call(ERROS_DO_BANCO, msg)) return json(ERROS_DO_BANCO[msg], { ok: false, code: msg });
      console.error("wa-send: o banco recusou o anexo (HTTP " + enf.status + ")");
      return json(500, { ok: false, code: "erro_interno" });
    }
    const linha = Array.isArray(enf.dados) ? enf.dados[0] : enf.dados;
    if (!linha || !linha.message_id) return json(500, { ok: false, code: "erro_interno" });
    const mensagem = linha.message_id;

    if (linha.is_test) {
      await marcar(mensagem, "sent", null, null);
      return json(200, { ok: true, message_id: mensagem, status: "sent", simulado: true });
    }
    const para = String(linha.phone || "");
    if (!TELEFONE.test(para)) {
      await marcar(mensagem, "failed", null, "telefone_invalido");
      return json(422, { ok: false, code: "telefone_invalido" });
    }

    /* link temporário (15 min) do arquivo privado */
    let url = "";
    try {
      const cam = String(linha.media_path).split("/").map(encodeURIComponent).join("/");
      const r = await doFetch(supaUrl + "/storage/v1/object/sign/wa-media/" + cam, {
        method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, comServico()), body: JSON.stringify({ expiresIn: 900 })
      });
      const d = r.ok ? await r.json() : null;
      if (d && typeof d.signedURL === "string") url = d.signedURL.indexOf("http") === 0 ? d.signedURL : supaUrl + "/storage/v1" + (d.signedURL.charAt(0) === "/" ? "" : "/") + d.signedURL;
    } catch (e) { url = ""; }
    if (!url) {
      await marcar(mensagem, "failed", null, "arquivo");
      return json(502, { ok: false, code: "erro_interno" });
    }

    const tipo = String(linha.media_type);
    const corpo = { link: url };
    if (tipo !== "audio" && linha.caption) corpo.caption = String(linha.caption);
    if (tipo === "document") corpo.filename = String(linha.media_name || "arquivo");
    /* OGG/Opus (o que o app grava) chega como nota de voz: balão com onda, foto e microfone; sem isso a Meta entrega como arquivo de áudio.
       Outros formatos (MP3 de reserva) seguem como áudio comum: a Meta ignora a marca neles, mas não a enviamos. */
    if (tipo === "audio" && /^audio\/ogg\b/i.test(String(linha.media_mime || ""))) corpo.voice = true;
    const payload = { messaging_product: "whatsapp", recipient_type: "individual", to: para, type: tipo };
    payload[tipo] = corpo;
    const falha = await chamarMeta(mensagem, payload);
    if (falha) return falha;
    return json(200, { ok: true, message_id: mensagem, status: "sent" });
  }

  /* mesma resposta de sempre, só com o Allow-Origin ajustado ao endereço de quem chamou (se estiver na lista) */
  return async function atender(req) {
    const res = await atenderPedido(req);
    const origem = req.headers.get("origin") || "";
    if (ORIGENS.indexOf(origem) >= 0) res.headers.set("Access-Control-Allow-Origin", origem);
    return res;
  };

  async function atenderPedido(req) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (req.method !== "POST") return json(405, { ok: false, code: "metodo" });
    if (!/^Bearer\s+\S+/i.test(req.headers.get("authorization") || "")) return json(401, { ok: false, code: "sem_login" });

    let pedido = null;
    try { pedido = await req.json(); } catch (e) { pedido = null; }
    if (!pedido || typeof pedido !== "object") return json(400, { ok: false, code: "pedido_invalido" });

    if (pedido.action === "status") return json(200, { ok: true, configured: configurado });
    if (pedido.action === "template") return await enviarModelo(req, pedido);
    if (pedido.action === "media") return await enviarMidia(req, pedido);
    const convId = typeof pedido.conversation_id === "string" ? pedido.conversation_id : "";
    const texto = typeof pedido.body === "string" ? pedido.body.trim() : "";
    if (!UUID.test(convId)) return json(400, { ok: false, code: "pedido_invalido" });
    if (!texto) return json(400, { ok: false, code: "mensagem_vazia" });
    if (texto.length > MAX_CHARS) return json(400, { ok: false, code: "mensagem_longa" });

    /* sem os segredos da Meta, só conversa de TESTE passa (nela nada vai à Meta); qualquer outra para aqui, sem gravar nada */
    if (!configurado) {
      const teste = await doFetch(supaUrl + "/rest/v1/wa_conversations?select=is_test&id=eq." + convId, { method: "GET", headers: comLogin(req) })
        .then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; });
      if (!Array.isArray(teste) || !teste[0] || teste[0].is_test !== true) return json(503, { ok: false, code: "nao_configurado" });
    }

    /* 1) o banco decide (permissão e janela de 24 h) e grava a mensagem como "na fila" */
    const enf = await rpc("wa_enqueue_outbound", { p_conv: convId, p_body: texto }, comLogin(req));
    if (!enf.ok) {
      if (enf.status === 401) return json(401, { ok: false, code: "sem_login" });
      const msg = enf.dados && typeof enf.dados.message === "string" ? enf.dados.message.trim() : "";
      if (Object.prototype.hasOwnProperty.call(ERROS_DO_BANCO, msg)) return json(ERROS_DO_BANCO[msg], { ok: false, code: msg });
      console.error("wa-send: o banco recusou o envio (HTTP " + enf.status + ")");
      return json(500, { ok: false, code: "erro_interno" });
    }
    const linha = Array.isArray(enf.dados) ? enf.dados[0] : enf.dados;
    if (!linha || !linha.message_id) return json(500, { ok: false, code: "erro_interno" });
    const mensagem = linha.message_id;

    /* 2) conversa de teste (número fictício): não chama a Meta */
    if (linha.is_test) {
      await marcar(mensagem, "sent", null, null);
      return json(200, { ok: true, message_id: mensagem, status: "sent", simulado: true });
    }

    const para = String(linha.phone || "");
    if (!TELEFONE.test(para)) {
      await marcar(mensagem, "failed", null, "telefone_invalido");
      return json(422, { ok: false, code: "telefone_invalido" });
    }

    /* 3) Meta */
    const falha = await chamarMeta(mensagem, { messaging_product: "whatsapp", recipient_type: "individual", to: para, type: "text", text: { preview_url: false, body: texto } });
    if (falha) return falha;
    return json(200, { ok: true, message_id: mensagem, status: "sent" });
  }
}

if (typeof Deno !== "undefined" && typeof Deno.serve === "function") {
  Deno.serve(createHandler({ env: Deno.env.toObject(), fetch: function (url, opts) { return fetch(url, opts); } }));
}
