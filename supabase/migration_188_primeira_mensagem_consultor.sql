-- Primeira mensagem do WhatsApp: passa a usar {consultor} (primeiro nome de quem envia, vindo de Usuários).
-- Só troca o texto se ainda for o padrão antigo (não sobrescreve texto que o ADM já tenha editado).
update public.wa_settings
   set primeira_mensagem = replace(primeira_mensagem, 'Aqui é da Peregrinos Intercâmbio!', 'Meu nome é {consultor}, da Peregrinos Intercâmbio!'),
       updated_at = now()
 where id = 1
   and primeira_mensagem like 'Olá {nome}, tudo bem? Aqui é da Peregrinos Intercâmbio!%';

alter table public.wa_settings
  alter column primeira_mensagem set default 'Olá {nome}, tudo bem? Meu nome é {consultor}, da Peregrinos Intercâmbio! Vi que você pediu informações sobre intercâmbio e fiquei feliz em poder te ajudar. Posso te fazer algumas perguntas rápidas para entender o seu objetivo?';
