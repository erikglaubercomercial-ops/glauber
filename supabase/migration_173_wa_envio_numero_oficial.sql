-- ============================================================
-- MIGRAÇÃO 173 — envio pelo número oficial (app dos consultores)
--  O consultor responde pelo app; a mensagem sai pela função wa-send (API de Cloud da Meta), com o número único da empresa.
--  1) wa_enqueue_outbound: o BANCO decide quem pode responder (wa_can_see: ADM/Gerente ou dono da conversa/lead) e se a
--     janela de 24 h ainda está aberta (regra da Meta: texto livre só até 24 h depois da última mensagem do cliente).
--     Grava a mensagem como "na fila" e devolve o telefone de destino.
--  2) wa_marcar_envio: a função wa-send grava o resultado (enviada + id da Meta, ou falhou + código curto). Só a chave de
--     serviço executa. O status só sai de "na fila" (nunca atropela o status que o webhook já trouxe).
--  3) erro_envio: código curto do erro da Meta, para a gestão ver por que um envio falhou.
--  Sem o número ligado (segredos da função wa-send), nada disso é usado. Para desfazer: drop das duas funções e da coluna.
-- ============================================================

alter table public.wa_messages add column if not exists erro_envio text;

create or replace function public.wa_enqueue_outbound(p_conv uuid, p_body text)
returns table (message_id uuid, phone text, is_test boolean, lead_id uuid)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conv public.wa_conversations%rowtype;
  v_body text := btrim(coalesce(p_body, ''));
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'sem_login'; end if;
  if not public.wa_can_see(p_conv) then raise exception 'sem_acesso'; end if;
  if v_body = '' then raise exception 'mensagem_vazia'; end if;
  if char_length(v_body) > 4000 then raise exception 'mensagem_longa'; end if;

  select * into v_conv from public.wa_conversations where id = p_conv for update;
  if v_conv.last_inbound_at is null or v_conv.last_inbound_at <= now() - interval '24 hours' then
    raise exception 'fora_da_janela';
  end if;

  insert into public.wa_messages (conversation_id, direction, body, msg_type, status, sent_by)
  values (p_conv, 'out', v_body, 'text', 'queued', auth.uid())
  returning id into v_id;

  update public.wa_conversations
     set last_message_at = now(),
         preview = left(v_body, 120)
   where id = p_conv;

  return query select v_id, v_conv.phone, v_conv.is_test, v_conv.lead_id;
end;
$$;

create or replace function public.wa_marcar_envio(p_message_id uuid, p_status text, p_wa_message_id text, p_erro text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.wa_messages
     set status = p_status,
         wa_message_id = case when p_status = 'sent' then coalesce(p_wa_message_id, wa_message_id) else wa_message_id end,
         erro_envio = case when p_status = 'failed' then left(p_erro, 120) else erro_envio end
   where id = p_message_id
     and direction = 'out'
     and status = 'queued'
     and p_status in ('sent', 'failed');
$$;

revoke all on function public.wa_enqueue_outbound(uuid, text) from public, anon;
grant execute on function public.wa_enqueue_outbound(uuid, text) to authenticated, service_role;

revoke all on function public.wa_marcar_envio(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.wa_marcar_envio(uuid, text, text, text) to service_role;
