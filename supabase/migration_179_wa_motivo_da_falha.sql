-- 179: guarda o MOTIVO da falha que a Meta informa depois do envio (ex.: 131053 = arquivo de mídia recusado).
-- Até aqui o webhook marcava a mensagem como "failed" mas jogava o motivo fora, então ninguém sabia por quê.
-- A função antiga (2 argumentos) continua existindo, para o webhook em produção não quebrar durante a troca.

create or replace function public.wa_ingest_status(p_wa_message_id text, p_status text, p_erro text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.wa_messages
     set status = p_status,
         erro_envio = case when p_status = 'failed' and nullif(btrim(coalesce(p_erro, '')), '') is not null then left(btrim(p_erro), 120) else erro_envio end
   where wa_message_id = p_wa_message_id
     and direction = 'out'
     and p_status in ('sent', 'delivered', 'read', 'failed');
$$;

revoke all on function public.wa_ingest_status(text, text, text) from public, anon, authenticated;
grant execute on function public.wa_ingest_status(text, text, text) to service_role;
