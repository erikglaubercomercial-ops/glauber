-- ============================================================
-- MIGRAÇÃO 182 — Conversas do WhatsApp: FIXAR e ARQUIVAR (app dos consultores; arrastar a conversa para o lado).
--  • É de cada pessoa (wa_conv_prefs), como o favoritar: o que eu fixo ou arquivo não muda a lista do colega.
--  • Fixar = a conversa fica no topo da lista. Arquivar = sai de "Todas" e vai para o filtro "Arquivadas".
--  • Chegou mensagem do cliente: a conversa sai do arquivo de TODOS (como no WhatsApp), para ninguém perder resposta.
--  • Tudo por funções (quem enxerga a conversa, wa_can_see); o navegador só lê as próprias preferências.
-- ============================================================

create table if not exists public.wa_conv_prefs (
  user_id uuid not null references public.profiles(id) on delete cascade,
  conversation_id uuid not null references public.wa_conversations(id) on delete cascade,
  pinned_at timestamptz,
  archived_at timestamptz,
  primary key (user_id, conversation_id)
);
alter table public.wa_conv_prefs enable row level security;
drop policy if exists "wa_conv_prefs: cada um lê as suas" on public.wa_conv_prefs;
create policy "wa_conv_prefs: cada um lê as suas" on public.wa_conv_prefs for select to authenticated using (user_id = auth.uid());
revoke all on public.wa_conv_prefs from anon, authenticated;
grant select on public.wa_conv_prefs to authenticated;

create or replace function public.wa_set_pinned(p_conv uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sem_login'; end if;
  if not public.wa_can_see(p_conv) then raise exception 'sem_acesso'; end if;
  insert into public.wa_conv_prefs (user_id, conversation_id, pinned_at) values (auth.uid(), p_conv, case when coalesce(p_on, false) then now() end)
  on conflict (user_id, conversation_id) do update set pinned_at = case when coalesce(p_on, false) then coalesce(public.wa_conv_prefs.pinned_at, now()) end;
  delete from public.wa_conv_prefs where user_id = auth.uid() and conversation_id = p_conv and pinned_at is null and archived_at is null;
end $$;

create or replace function public.wa_set_archived(p_conv uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sem_login'; end if;
  if not public.wa_can_see(p_conv) then raise exception 'sem_acesso'; end if;
  insert into public.wa_conv_prefs (user_id, conversation_id, archived_at) values (auth.uid(), p_conv, case when coalesce(p_on, false) then now() end)
  on conflict (user_id, conversation_id) do update set archived_at = case when coalesce(p_on, false) then coalesce(public.wa_conv_prefs.archived_at, now()) end;
  delete from public.wa_conv_prefs where user_id = auth.uid() and conversation_id = p_conv and pinned_at is null and archived_at is null;
end $$;

revoke all on function public.wa_set_pinned(uuid, boolean), public.wa_set_archived(uuid, boolean) from public, anon;
grant execute on function public.wa_set_pinned(uuid, boolean), public.wa_set_archived(uuid, boolean) to authenticated;

-- mensagem que chega: além do que a 180 já faz (excluída volta, bloqueada não fica "não lida"), tira a conversa do arquivo de todos
create or replace function public.trg_wa_msg_depois() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.direction = 'in' then
    update public.wa_conversations
       set deleted_at = null, deleted_by = null, unread = case when blocked_at is not null then false else unread end
     where id = new.conversation_id and (deleted_at is not null or blocked_at is not null);
    update public.wa_conv_prefs set archived_at = null where conversation_id = new.conversation_id and archived_at is not null;
    delete from public.wa_conv_prefs where conversation_id = new.conversation_id and pinned_at is null and archived_at is null;
  end if;
  return null;
end $$;
