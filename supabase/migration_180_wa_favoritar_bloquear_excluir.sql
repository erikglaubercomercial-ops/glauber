-- ============================================================
-- MIGRAÇÃO 180 — Conversas do WhatsApp: favoritar, bloquear e excluir (app dos consultores).
--  • FAVORITAR é de cada pessoa (wa_favorites): o que eu favorito não aparece como favorito para o colega.
--  • BLOQUEAR é da conversa (wa_conversations.blocked_at): ninguém da equipe responde ou manda modelo enquanto estiver bloqueada
--    (gatilho recusa a saída com 'contato_bloqueado'); mensagens que o contato mandar continuam sendo guardadas, mas sem
--    "não lida" e sem aviso no celular. Desbloquear volta ao normal.
--  • EXCLUIR é "esconder" (wa_conversations.deleted_at): a conversa some das listas, mas o histórico NÃO é apagado do banco
--    (regra da casa: o que se conversa com o cliente fica registrado). Se o cliente escrever de novo, ela reaparece.
--  Quem pode: quem enxerga a conversa (wa_can_see: ADM/Gerente em todas; Consultor na dele). Tudo por funções; o navegador não grava direto.
-- ============================================================

alter table public.wa_conversations
  add column if not exists blocked_at timestamptz,
  add column if not exists blocked_by uuid references public.profiles(id) on delete set null,
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid references public.profiles(id) on delete set null;

create table if not exists public.wa_favorites (
  user_id uuid not null references public.profiles(id) on delete cascade,
  conversation_id uuid not null references public.wa_conversations(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, conversation_id)
);
alter table public.wa_favorites enable row level security;
drop policy if exists "wa_favorites: cada um lê as suas" on public.wa_favorites;
create policy "wa_favorites: cada um lê as suas" on public.wa_favorites for select to authenticated using (user_id = auth.uid());
revoke all on public.wa_favorites from anon, authenticated;
grant select on public.wa_favorites to authenticated;

-- ---------- ações (security definer; só quem enxerga a conversa) ----------
create or replace function public.wa_set_favorite(p_conv uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sem_login'; end if;
  if not public.wa_can_see(p_conv) then raise exception 'sem_acesso'; end if;
  if coalesce(p_on, false) then
    insert into public.wa_favorites (user_id, conversation_id) values (auth.uid(), p_conv) on conflict do nothing;
  else
    delete from public.wa_favorites where user_id = auth.uid() and conversation_id = p_conv;
  end if;
end $$;

create or replace function public.wa_set_blocked(p_conv uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sem_login'; end if;
  if not public.wa_can_see(p_conv) then raise exception 'sem_acesso'; end if;
  if coalesce(p_on, false) then
    update public.wa_conversations set blocked_at = coalesce(blocked_at, now()), blocked_by = coalesce(blocked_by, auth.uid()), unread = false where id = p_conv;
  else
    update public.wa_conversations set blocked_at = null, blocked_by = null where id = p_conv;
  end if;
end $$;

create or replace function public.wa_delete_conv(p_conv uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sem_login'; end if;
  if not public.wa_can_see(p_conv) then raise exception 'sem_acesso'; end if;
  update public.wa_conversations set deleted_at = coalesce(deleted_at, now()), deleted_by = coalesce(deleted_by, auth.uid()), unread = false where id = p_conv;
  delete from public.wa_favorites where conversation_id = p_conv;
end $$;

revoke all on function public.wa_set_favorite(uuid, boolean), public.wa_set_blocked(uuid, boolean), public.wa_delete_conv(uuid) from public, anon;
grant execute on function public.wa_set_favorite(uuid, boolean), public.wa_set_blocked(uuid, boolean), public.wa_delete_conv(uuid) to authenticated;

-- ---------- gatilhos nas mensagens ----------
-- saída para contato bloqueado é recusada no banco (vale para texto, modelo e anexo; nota interna passa)
create or replace function public.trg_wa_msg_antes() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.direction = 'out' and exists (select 1 from public.wa_conversations c where c.id = new.conversation_id and c.blocked_at is not null) then
    raise exception 'contato_bloqueado';
  end if;
  return new;
end $$;
drop trigger if exists trg_wa_msg_antes on public.wa_messages;
create trigger trg_wa_msg_antes before insert on public.wa_messages for each row execute function public.trg_wa_msg_antes();

-- mensagem que chega: conversa excluída reaparece; conversa bloqueada não fica "não lida"
create or replace function public.trg_wa_msg_depois() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.direction = 'in' then
    update public.wa_conversations
       set deleted_at = null, deleted_by = null, unread = case when blocked_at is not null then false else unread end
     where id = new.conversation_id and (deleted_at is not null or blocked_at is not null);
  end if;
  return null;
end $$;
drop trigger if exists trg_wa_msg_depois on public.wa_messages;
create trigger trg_wa_msg_depois after insert on public.wa_messages for each row execute function public.trg_wa_msg_depois();

-- ---------- avisos no celular: nada de aviso de contato bloqueado ----------
-- (as duas funções existentes são ajustadas no próprio texto, para não depender de uma cópia que pode ter mudado)
do $$
declare d text; novo text;
begin
  d := pg_get_functiondef('public.trg_push_msg'::regproc);
  novo := replace(replace(d, 'c.is_test, c.phone', 'c.is_test, c.blocked_at, c.phone'), 'if not found or v.is_test then', 'if not found or v.is_test or v.blocked_at is not null then');
  if novo = d or position('v.blocked_at is not null' in novo) = 0 or position('c.blocked_at' in novo) = 0 then raise exception 'trg_push_msg mudou: ajuste a migração 180'; end if;
  execute novo;

  d := pg_get_functiondef('public.push_scan'::regproc);
  novo := replace(d, 'where not c.is_test and c.last_inbound_at is not null', 'where not c.is_test and c.blocked_at is null and c.deleted_at is null and c.last_inbound_at is not null');
  if novo = d then raise exception 'push_scan mudou: ajuste a migração 180'; end if;
  execute novo;
end $$;
