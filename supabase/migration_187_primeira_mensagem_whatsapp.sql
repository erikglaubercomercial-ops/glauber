-- 187: primeira mensagem do WhatsApp pré-programada.
-- Ao clicar no botão de WhatsApp de um lead, o WhatsApp (web ou app) abre com este texto já no campo de escrita.
-- {nome} vira o primeiro nome do lead. Texto vazio = abre o WhatsApp sem mensagem (como antes).
-- Aditiva: uma coluna nova em wa_settings (todo o time lê; só o ADM altera, pelas políticas que já existem).
alter table public.wa_settings add column if not exists primeira_mensagem text not null
  default 'Olá {nome}, tudo bem? Aqui é da Peregrinos Intercâmbio! Vi que você pediu informações sobre intercâmbio e fiquei feliz em poder te ajudar. Posso te fazer algumas perguntas rápidas para entender o seu objetivo?';
