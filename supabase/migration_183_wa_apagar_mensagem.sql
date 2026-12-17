-- ============================================================
-- MIGRAÇÃO 183 — Apagar mensagem ENVIADA (texto, áudio, imagem, documento) e nota interna, no WhatsApp interno.
--  • Só some DO CRM: a Meta (API oficial) não permite "apagar para todos". O cliente continua vendo a mensagem no WhatsApp dele.
--  • Apagar = marcar (deleted_at/deleted_by). A linha fica no banco como registro interno; nas telas vira "Mensagem apagada".
--  • Quem pode: quem enviou a mensagem, ou ADM. Só mensagens da equipe (out) e notas; o que o cliente escreveu não se apaga.
--  • Mensagem que ainda está sendo enviada (na fila há menos de 2 min) não pode ser apagada; falha ou fila parada pode.
--  • Se era a última mensagem da conversa, a prévia da lista vira "Mensagem apagada".
-- ============================================================

alter table public.wa_messages add column if not exists deleted_at timestamptz;
alter table public.wa_messages add column if not exists deleted_by uuid references public.profiles(id) on delete set null;

create or replace function public.wa_delete_message(p_msg uuid)
returns void language plpgsql security definer set search_path = public as $$
declare m public.wa_messages%rowtype;
begin
  if auth.uid() is null then raise exception 'sem_login'; end if;
  select * into m from public.wa_messages where id = p_msg;
  if not found then raise exception 'mensagem_inexistente'; end if;
  if not public.wa_can_see(m.conversation_id) then raise exception 'sem_acesso'; end if;
  if m.direction not in ('out', 'note') then raise exception 'mensagem_do_cliente'; end if;
  if m.sent_by is distinct from auth.uid() and public.current_role_name() is distinct from 'ADM' then raise exception 'sem_permissao'; end if;
  if m.deleted_at is not null then return; end if;
  if m.direction = 'out' and m.status = 'queued' and m.created_at > now() - interval '2 minutes' then raise exception 'enviando_agora'; end if;
  update public.wa_messages set deleted_at = now(), deleted_by = auth.uid() where id = p_msg;
  if m.direction = 'out' and not exists (select 1 from public.wa_messages x where x.conversation_id = m.conversation_id and x.direction <> 'note' and x.created_at > m.created_at) then
    update public.wa_conversations set preview = 'Mensagem apagada' where id = m.conversation_id;
  end if;
end $$;
revoke all on function public.wa_delete_message(uuid) from public, anon;
grant execute on function public.wa_delete_message(uuid) to authenticated;
