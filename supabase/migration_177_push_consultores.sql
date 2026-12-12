-- ============================================================
-- MIGRAÇÃO 177 — avisos no celular (Web Push) do app dos consultores
--  O que avisa: cliente novo (lead), resposta de cliente, cliente aguardando (20 min) e follow-up chegando na hora.
--  Quem recebe: o dono da conversa/lead; conversa e lead sem dono vão para ADM e Gerente.
--  Peças: push_subscriptions (aparelhos), push_queue (fila de avisos), gatilhos em leads e wa_messages, push_scan (a cada
--  minuto: follow-ups e clientes aguardando) e a função de borda push-send, que criptografa e entrega (precisa das chaves VAPID).
--  Nada daqui derruba o fluxo existente: todo gatilho engole o próprio erro.
--  Para desfazer: cron.unschedule('push-scan'); drop dos gatilhos trg_push_*; drop das funções push_* e das 2 tabelas.
-- ============================================================

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

create table if not exists public.push_queue (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  kind text not null,
  title text not null,
  body text not null default '',
  url text not null default '/consultores/',
  tag text,
  dedupe_key text,
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed', 'expired', 'sem_aparelho')),
  attempts int not null default 0,
  error text,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  sent_at timestamptz
);
create unique index if not exists push_queue_dedupe_idx on public.push_queue (dedupe_key) where dedupe_key is not null;
create index if not exists push_queue_status_idx on public.push_queue (status, id) where status in ('queued', 'sending');
create index if not exists push_queue_burst_idx on public.push_queue (user_id, kind, created_at);

alter table public.push_subscriptions enable row level security;
alter table public.push_queue enable row level security;
revoke all on public.push_subscriptions, public.push_queue from anon, authenticated;
grant select on public.push_subscriptions to authenticated;
drop policy if exists "push: cada um vê os próprios aparelhos" on public.push_subscriptions;
create policy "push: cada um vê os próprios aparelhos" on public.push_subscriptions for select to authenticated using (user_id = auth.uid());

-- ---------- aparelhos (o app chama estas duas) ----------
create or replace function public.push_register(p_endpoint text, p_p256dh text, p_auth text, p_ua text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sem_login'; end if;
  if coalesce(public.current_role_name(), '') not in ('Consultor', 'Gerente', 'ADM') then raise exception 'sem_acesso'; end if;
  if p_endpoint is null or p_endpoint !~ '^https://' or char_length(p_endpoint) > 1000 then raise exception 'endpoint_invalido'; end if;
  if coalesce(p_p256dh, '') = '' or coalesce(p_auth, '') = '' or char_length(p_p256dh) > 200 or char_length(p_auth) > 100 then raise exception 'chaves_invalidas'; end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_ua, 300))
  on conflict (endpoint) do update
     set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent, last_seen_at = now();
end $$;

create or replace function public.push_unregister(p_endpoint text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sem_login'; end if;
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
end $$;

-- ---------- fila ----------
create or replace function public.push_enqueue(p_user uuid, p_kind text, p_title text, p_body text, p_url text, p_tag text, p_dedupe text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_user is null then return; end if;
  if not exists (select 1 from public.profiles pr where pr.id = p_user and pr.active and pr.role in ('Consultor', 'Gerente', 'ADM')) then return; end if;
  /* importação em massa não vira rajada de avisos: no máximo 8 avisos do mesmo tipo por pessoa a cada 5 minutos */
  if p_kind in ('lead_novo', 'lead_sem_consultor') and (
       select count(*) from public.push_queue q where q.user_id = p_user and q.kind = p_kind and q.created_at > now() - interval '5 minutes') >= 8 then return; end if;
  insert into public.push_queue (user_id, kind, title, body, url, tag, dedupe_key)
  values (p_user, p_kind, left(p_title, 80), left(coalesce(p_body, ''), 140), coalesce(p_url, '/consultores/'), left(p_tag, 60), p_dedupe)
  on conflict (dedupe_key) where dedupe_key is not null do nothing;
exception when others then
  null;
end $$;

create or replace function public.push_to_managers(p_kind text, p_title text, p_body text, p_url text, p_tag text, p_dedupe text)
returns void language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select id from public.profiles where active and role in ('Gerente', 'ADM') loop
    perform public.push_enqueue(r.id, p_kind, p_title, p_body, p_url, p_tag, case when p_dedupe is null then null else p_dedupe || ':' || r.id end);
  end loop;
exception when others then
  null;
end $$;

-- ---------- gatilhos ----------
create or replace function public.trg_push_lead() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and (new.consultor_id is null or new.consultor_id is not distinct from old.consultor_id) then return null; end if;
  if new.consultor_id is not null then
    perform public.push_enqueue(new.consultor_id, 'lead_novo', 'Novo lead para você',
      coalesce(nullif(btrim(new.name), ''), 'Contato sem nome') || coalesce(' · ' || nullif(btrim(new.source), ''), ''),
      '/consultores/?open=lead:' || new.id, 'lead-' || new.id, 'lead_novo:' || new.id || ':' || new.consultor_id);
  elsif tg_op = 'INSERT' then
    perform public.push_to_managers('lead_sem_consultor', 'Novo lead sem consultor', coalesce(nullif(btrim(new.name), ''), 'Contato sem nome'),
      '/consultores/?open=lead:' || new.id, 'lead-' || new.id, 'lead_sem:' || new.id);
  end if;
  return null;
exception when others then
  return null;
end $$;
drop trigger if exists trg_push_lead_ins on public.leads;
create trigger trg_push_lead_ins after insert on public.leads for each row execute function public.trg_push_lead();
drop trigger if exists trg_push_lead_upd on public.leads;
create trigger trg_push_lead_upd after update of consultor_id on public.leads for each row execute function public.trg_push_lead();

create or replace function public.trg_push_msg() returns trigger language plpgsql security definer set search_path = public as $$
declare v record; v_owner uuid; v_name text;
begin
  if new.direction <> 'in' then return null; end if;
  select c.id, c.is_test, c.phone, c.contact_name, c.consultor_id c_owner, l.consultor_id l_owner, l.name l_name
    into v from public.wa_conversations c left join public.leads l on l.id = c.lead_id where c.id = new.conversation_id;
  if not found or v.is_test then return null; end if;
  v_owner := coalesce(v.c_owner, v.l_owner);
  v_name := coalesce(nullif(btrim(v.l_name), ''), nullif(btrim(v.contact_name), ''), v.phone, 'Cliente');
  if v_owner is not null then
    perform public.push_enqueue(v_owner, 'resposta', v_name, coalesce(nullif(btrim(new.body), ''), 'Nova mensagem'),
      '/consultores/?open=conv:' || new.conversation_id, 'conv-' || new.conversation_id, 'msg:' || new.id);
  else
    perform public.push_to_managers('conversa_fila', 'Fila · ' || v_name, coalesce(nullif(btrim(new.body), ''), 'Nova mensagem'),
      '/consultores/?open=conv:' || new.conversation_id, 'conv-' || new.conversation_id, 'msg:' || new.id);
  end if;
  return null;
exception when others then
  return null;
end $$;
drop trigger if exists trg_push_msg on public.wa_messages;
create trigger trg_push_msg after insert on public.wa_messages for each row execute function public.trg_push_msg();

-- ---------- entrega imediata: avisa a função de borda quando entra algo na fila ----------
create or replace function public.push_kick() returns void language plpgsql security definer set search_path = public as $$
begin
  perform net.http_post(url := 'https://knfkrigpithcaaiutosj.supabase.co/functions/v1/push-send',
                        headers := jsonb_build_object('Content-Type', 'application/json'), body := '{}'::jsonb);
exception when others then
  null;
end $$;
create or replace function public.trg_push_kick() returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.push_kick(); return null; exception when others then return null; end $$;
drop trigger if exists trg_push_queue_kick on public.push_queue;
create trigger trg_push_queue_kick after insert on public.push_queue referencing new table as novos for each statement execute function public.trg_push_kick();

-- ---------- varredura de cada minuto: follow-ups e clientes aguardando ----------
create or replace function public.push_scan() returns void language plpgsql security definer set search_path = public as $$
declare r record; v_name text;
begin
  /* follow-up chegando na hora (aviso = prazo menos o lembrete; ignora o que venceu há mais de 6 h) */
  for r in
    select f.id, f.due_at, f.kind, f.note, coalesce(f.consultor_id, f.created_by) as owner, l.name as lead_name, f.lead_id
      from public.lead_followups f join public.leads l on l.id = f.lead_id
     where not f.done
       and f.due_at - make_interval(mins => greatest(coalesce(f.remind_minutes, 0), 0)) <= now()
       and f.due_at > now() - interval '6 hours'
       and (f.snoozed_until is null or f.snoozed_until <= now())
  loop
    perform public.push_enqueue(r.owner, 'followup', 'Follow-up · ' || coalesce(nullif(btrim(r.lead_name), ''), 'Lead'),
      coalesce(r.kind, 'Follow-up') || coalesce(' · ' || nullif(btrim(r.note), ''), '') ||
        case when r.due_at > now() then ' · às ' || to_char(r.due_at at time zone 'America/Sao_Paulo', 'HH24:MI') else ' · agora' end,
      '/consultores/?open=hoje', 'fu-' || r.id, 'fu:' || r.id || ':' || extract(epoch from r.due_at)::bigint);
  end loop;
  /* cliente aguardando há 20 min ou mais (última mensagem é do cliente), só dentro da janela de 24 h */
  for r in
    select c.id, c.last_inbound_at, c.phone, c.contact_name, l.name as l_name, coalesce(c.consultor_id, l.consultor_id) as owner
      from public.wa_conversations c left join public.leads l on l.id = c.lead_id
     where not c.is_test and c.last_inbound_at is not null
       and c.last_inbound_at >= coalesce(c.last_message_at, c.last_inbound_at) - interval '1.5 seconds'
       and c.last_inbound_at <= now() - interval '20 minutes'
       and c.last_inbound_at > now() - interval '24 hours'
  loop
    v_name := coalesce(nullif(btrim(r.l_name), ''), nullif(btrim(r.contact_name), ''), r.phone, 'Cliente');
    if r.owner is not null then
      perform public.push_enqueue(r.owner, 'aguardando', 'Cliente aguardando', v_name || ' espera há ' || floor(extract(epoch from now() - r.last_inbound_at) / 60)::int || ' min',
        '/consultores/?open=conv:' || r.id, 'wait-' || r.id, 'wait:' || r.id || ':' || extract(epoch from r.last_inbound_at)::bigint);
    else
      perform public.push_to_managers('aguardando', 'Fila aguardando', v_name || ' espera há ' || floor(extract(epoch from now() - r.last_inbound_at) / 60)::int || ' min',
        '/consultores/?open=conv:' || r.id, 'wait-' || r.id, 'wait:' || r.id || ':' || extract(epoch from r.last_inbound_at)::bigint);
    end if;
  end loop;
  /* se sobrou algo na fila (entrega imediata falhou), chama a função de novo */
  if exists (select 1 from public.push_queue where status = 'queued' and created_at > now() - interval '10 minutes') then perform public.push_kick(); end if;
exception when others then
  null;
end $$;

-- ---------- uso exclusivo da função push-send (chave de serviço) ----------
create or replace function public.push_claim(p_limit int default 50)
returns table (queue_id bigint, sub_id uuid, endpoint text, p256dh text, auth text, title text, body text, url text, tag text, kind text)
language plpgsql security definer set search_path = public as $$
begin
  update public.push_queue set status = 'expired' where status = 'queued' and created_at <= now() - interval '10 minutes';
  update public.push_queue set status = case when attempts >= 3 then 'failed' else 'queued' end, error = coalesce(error, 'sem_resposta')
   where status = 'sending' and claimed_at <= now() - interval '2 minutes';
  return query
    with picked as (
      select q.id from public.push_queue q where q.status = 'queued' order by q.id limit greatest(least(p_limit, 200), 1) for update skip locked
    ), upd as (
      update public.push_queue q set status = 'sending', claimed_at = now(), attempts = q.attempts + 1 from picked where q.id = picked.id returning q.*
    )
    select u.id, s.id, s.endpoint, s.p256dh, s.auth, u.title, u.body, u.url, u.tag, u.kind
      from upd u left join public.push_subscriptions s on s.user_id = u.user_id
     order by u.id;
end $$;

create or replace function public.push_finish(p_results jsonb)
returns void language sql security definer set search_path = public as $$
  update public.push_queue q
     set status = case when r.ok then 'sent' when r.sem_aparelho then 'sem_aparelho' when q.attempts >= 3 then 'failed' else 'queued' end,
         error = left(r.erro, 120), sent_at = case when r.ok then now() else q.sent_at end
    from jsonb_to_recordset(coalesce(p_results, '[]'::jsonb)) as r(queue_id bigint, ok boolean, sem_aparelho boolean, erro text)
   where q.id = r.queue_id and q.status = 'sending';
$$;

create or replace function public.push_drop_subs(p_ids uuid[])
returns void language sql security definer set search_path = public as $$
  delete from public.push_subscriptions where id = any(coalesce(p_ids, '{}'::uuid[]));
$$;

revoke all on function public.push_register(text, text, text, text), public.push_unregister(text) from public, anon;
grant execute on function public.push_register(text, text, text, text), public.push_unregister(text) to authenticated;
revoke all on function public.push_enqueue(uuid, text, text, text, text, text, text), public.push_to_managers(text, text, text, text, text, text),
  public.push_kick(), public.push_scan(), public.push_claim(int), public.push_finish(jsonb), public.push_drop_subs(uuid[]),
  public.trg_push_lead(), public.trg_push_msg(), public.trg_push_kick() from public, anon, authenticated;
grant execute on function public.push_claim(int), public.push_finish(jsonb), public.push_drop_subs(uuid[]) to service_role;

select cron.unschedule('push-scan') where exists (select 1 from cron.job where jobname = 'push-scan');
select cron.schedule('push-scan', '* * * * *', 'select public.push_scan();');
