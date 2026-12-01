-- MIGRAÇÃO 161 — Vínculo "origem do lead" ↔ "login do influenciador".
--
-- Até aqui o sistema só ligava o influenciador ao lead quando o NOME DO LOGIN era igual ao nome da origem do lead
-- (ex.: login "Marcelo" + origem "Marcelo"). Se os nomes diferiam (login "marcelonievinski", origem "Marcelo") o influenciador
-- não via o lead, nem a venda, nem a comissão.
--
-- Agora o ADM pode ligar cada origem a um login (tela Usuários > "Influenciadores: origem ↔ login"). O vínculo vale em
--   • influencer_ve_lead  (leads, funil, anotações, follow-ups, ficha — regra do banco para quem é Influencer)
--   • get_comissoes_influenciador  (tela Minhas comissões)
--   • view_as_influencer_lead_ids  ("Ver como" do ADM)
-- e SOMA com as regras que já existiam (nome igual, plano do app, formulário próprio): nada que funcionava deixa de funcionar.
-- Uma origem pertence a um só login; um login pode ter várias origens.

create table if not exists public.influencer_origens (
  origem     text primary key references public.lead_sources(name) on update cascade on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null
);
create index if not exists influencer_origens_user_idx on public.influencer_origens(user_id);

alter table public.influencer_origens enable row level security;

drop policy if exists "influencer_origens: ADM gerencia" on public.influencer_origens;
create policy "influencer_origens: ADM gerencia" on public.influencer_origens
  for all using (public.current_role_name() = 'ADM') with check (public.current_role_name() = 'ADM');

drop policy if exists "socio_pode_ver" on public.influencer_origens;
create policy "socio_pode_ver" on public.influencer_origens
  for select to authenticated using (public.is_socio());

-- ---------------------------------------------------------------------------------------------
-- 1) lead visível ao influenciador logado (usada nas políticas de leads, pipeline, app_planos e por can_see_lead)
create or replace function public.influencer_ve_lead(p_lead uuid, p_source text, p_source2 text)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  with norm as (
    select lower(regexp_replace(coalesce(x, ''), '[^[:alnum:]]', '', 'g')) as n
      from (
        select name as x from public.profiles where id = auth.uid()
        union all select nome from public.app_parceiros where user_id = auth.uid()
        union all select 'App ' || nome from public.app_parceiros where user_id = auth.uid()
        union all select origem from public.app_parceiros where user_id = auth.uid()
        union all select origem from public.influencer_origens where user_id = auth.uid()
      ) t
  )
  select
    exists (select 1 from public.app_planos ap
              join public.app_parceiros pa on pa.codigo = ap.parceiro
             where ap.lead_id = p_lead and pa.user_id = auth.uid())
    or exists (select 1 from norm
                where n <> ''
                  and (n = lower(regexp_replace(coalesce(p_source, ''), '[^[:alnum:]]', '', 'g'))
                       or n = lower(regexp_replace(coalesce(p_source2, ''), '[^[:alnum:]]', '', 'g'))))
    or exists (select 1 from public.form_submissions fs
                 join public.forms f on f.id = fs.form_id
                where fs.lead_id = p_lead and f.owner_user_id = auth.uid());
$function$;

-- ---------------------------------------------------------------------------------------------
-- 2) comissões do influenciador (Minhas comissões)
create or replace function public.get_comissoes_influenciador(p_todos boolean default false, p_user uuid default null::uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_user uuid := coalesce(p_user, auth.uid());
  v_min numeric;
  v_priv boolean := (has_module_access('financeiro') or is_socio());
begin
  if auth.uid() is null then raise exception 'não autenticado' using errcode = '28000'; end if;
  if (coalesce(p_todos, false) or v_user <> auth.uid()) and not v_priv then raise exception 'sem permissão' using errcode = '42501'; end if;
  select release_min_paid into v_min from commission_settings where id = 1;
  v_min := coalesce(v_min, 500);

  return jsonb_build_object('min_pago', v_min, 'linhas', coalesce((
    select jsonb_agg(x order by x->>'data' desc) from (
      select jsonb_build_object(
        'id', ic.id, 'origem', ic.source, 'aluno', ic.deal_name, 'lead_id', d.lead_id,
        'data', coalesce(d.closed_at, ic.created_at),
        'escola', coalesce(en.school, (select e2.school from enrollments e2 where e2.lead_id = d.lead_id order by e2.created_at limit 1)),
        'turno', en.turno,
        'valor', ic.deal_value, 'comissao', ic.amount, 'pago', ic.paid_amount,
        'status', case when ic.status = 'Pago' then 'Pago' else 'Pendente' end, 'pago_em', ic.paid_at,
        'cliente_pago', rp.pago, 'parcelas', rp.total, 'parcelas_pagas', rp.pagas,
        'enviado_escola', coalesce((select sum(st.amount) from school_transfers st join enrollments e3 on e3.id = st.enrollment_id where e3.lead_id = d.lead_id), 0)) x
      from influencer_commissions ic
      left join deals d on d.id = ic.deal_id
      left join leads l on l.id = d.lead_id
      left join enrollments en on en.id = ic.enrollment_id
      left join lateral (select coalesce(sum(r.amount) filter (where r.paid), 0) pago, count(*) total, count(*) filter (where r.paid) pagas
                         from receivables r where r.deal_id = ic.deal_id) rp on true
      where coalesce(p_todos, false)
         or exists (select 1 from app_planos ap join app_parceiros pa on pa.codigo = ap.parceiro where ap.lead_id = l.id and pa.user_id = v_user)
         or exists (
              select 1 from (
                select lower(regexp_replace(coalesce(z, ''), '[^[:alnum:]]', '', 'g')) n
                  from (select name z from profiles where id = v_user
                        union all select nome from app_parceiros where user_id = v_user
                        union all select 'App ' || nome from app_parceiros where user_id = v_user
                        union all select origem from app_parceiros where user_id = v_user
                        union all select origem from influencer_origens where user_id = v_user) t) nm
               where nm.n <> ''
                 and nm.n in (lower(regexp_replace(coalesce(ic.source, ''), '[^[:alnum:]]', '', 'g')),
                              lower(regexp_replace(coalesce(l.source, ''), '[^[:alnum:]]', '', 'g')),
                              lower(regexp_replace(coalesce(l.source2, ''), '[^[:alnum:]]', '', 'g'))))
    ) t), '[]'::jsonb));
end $function$;

-- ---------------------------------------------------------------------------------------------
-- 3) "Ver como" do ADM: leads de um influenciador específico (mesma regra de influencer_ve_lead)
create or replace function public.view_as_influencer_lead_ids(p_user uuid)
returns uuid[]
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or coalesce(public.current_role_name(), '') <> 'ADM' then
    raise exception 'sem permissão' using errcode = '42501';
  end if;

  return coalesce((
    with norm as (
      select distinct lower(regexp_replace(coalesce(x, ''), '[^[:alnum:]]', '', 'g')) as n
        from (
          select name as x from public.profiles where id = p_user
          union all select nome from public.app_parceiros where user_id = p_user
          union all select 'App ' || nome from public.app_parceiros where user_id = p_user
          union all select origem from public.app_parceiros where user_id = p_user
          union all select origem from public.influencer_origens where user_id = p_user
        ) t
    )
    select array_agg(l.id)
      from public.leads l
     where exists (select 1 from public.app_planos ap
                     join public.app_parceiros pa on pa.codigo = ap.parceiro
                    where ap.lead_id = l.id and pa.user_id = p_user)
        or exists (select 1 from norm
                    where n <> ''
                      and (n = lower(regexp_replace(coalesce(l.source, ''), '[^[:alnum:]]', '', 'g'))
                           or n = lower(regexp_replace(coalesce(l.source2, ''), '[^[:alnum:]]', '', 'g'))))
        or exists (select 1 from public.form_submissions fs
                     join public.forms f on f.id = fs.form_id
                    where fs.lead_id = l.id and f.owner_user_id = p_user)
  ), '{}'::uuid[]);
end;
$$;

revoke all on function public.view_as_influencer_lead_ids(uuid) from public, anon;
grant execute on function public.view_as_influencer_lead_ids(uuid) to authenticated;
