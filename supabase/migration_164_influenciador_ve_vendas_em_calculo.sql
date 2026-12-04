-- MIGRAÇÃO 164 — Minhas comissões do influenciador: todas as vendas, mesmo as que ainda não têm linha de comissão.
--
-- Até aqui a tela só listava as linhas de influencer_commissions. Uma venda fechada de um aluno da origem do influenciador que
-- ainda não tinha comissão gerada (a comissão nasce quando o negócio é ganho ou a matrícula é salva com o turno; trocar a origem
-- do lead depois da venda não gera nada) simplesmente não aparecia para ele.
--
-- Agora a venda aparece como "Em cálculo" (a mesma etapa que as consultoras já veem), sem valor, e passa a Retida / Liberada / Paga
-- quando a comissão existir.
--
-- • Mesma assinatura e mesmo formato de resposta: só entram linhas novas (status 'Em cálculo', comissao nula).
-- • A venda é do influenciador quando a origem do lead que LEVA a comissão (a 1ª origem, ou a 2ª se a 1ª não for de influenciador)
--   é uma das origens dele — as mesmas regras de nome / link do app / vínculo origem ↔ login de antes.
-- • Com p_todos (ADM, Financeiro, Sócio, "Ver como") entram as vendas de todas as origens de influenciador sem comissão gerada.
-- • Não cria nem altera nenhuma linha: é só leitura.

create or replace function public.get_comissoes_influenciador(p_todos boolean default false, p_user uuid default null::uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare
  v_user uuid := coalesce(p_user, auth.uid());
  v_min numeric;
  v_priv boolean := (has_module_access('financeiro') or is_socio());
  v_names text[];
begin
  if auth.uid() is null then raise exception 'não autenticado' using errcode = '28000'; end if;
  if (coalesce(p_todos, false) or v_user <> auth.uid()) and not v_priv then raise exception 'sem permissão' using errcode = '42501'; end if;
  select release_min_paid into v_min from commission_settings where id = 1;
  v_min := coalesce(v_min, 500);

  -- nomes (sem acento nem pontuação) que ligam este login às origens dele: nome do login, links do app e vínculo origem ↔ login
  select coalesce(array_agg(distinct nm.n) filter (where nm.n <> ''), '{}'::text[]) into v_names
    from (select lower(regexp_replace(coalesce(z, ''), '[^[:alnum:]]', '', 'g')) n
            from (select name z from profiles where id = v_user
                  union all select nome from app_parceiros where user_id = v_user
                  union all select 'App ' || nome from app_parceiros where user_id = v_user
                  union all select origem from app_parceiros where user_id = v_user
                  union all select origem from influencer_origens where user_id = v_user) t) nm;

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
      union all
      -- vendas fechadas de leads de origem de influenciador que ainda não têm linha de comissão ("Em cálculo")
      select jsonb_build_object(
        'id', d.id, 'origem', io.origem, 'aluno', d.name, 'lead_id', d.lead_id,
        'data', coalesce(d.closed_at, d.created_at),
        'escola', fe.school, 'turno', fe.turno,
        'valor', d.value, 'comissao', null, 'pago', 0,
        'status', 'Em cálculo', 'pago_em', null,
        'cliente_pago', rp.pago, 'parcelas', rp.total, 'parcelas_pagas', rp.pagas,
        'enviado_escola', coalesce((select sum(st.amount) from school_transfers st join enrollments e3 on e3.id = st.enrollment_id where e3.lead_id = d.lead_id), 0)) x
      from deals d
      join leads l on l.id = d.lead_id
      cross join lateral (
        select ls.name as origem
          from (values (1, l.source), (2, l.source2)) s(ord, nome)
          join lead_sources ls on ls.name = s.nome and ls.is_influencer
         order by s.ord
         limit 1) io
      left join lateral (select e2.school, e2.turno from enrollments e2 where e2.lead_id = d.lead_id order by e2.created_at limit 1) fe on true
      left join lateral (select coalesce(sum(r.amount) filter (where r.paid), 0) pago, count(*) total, count(*) filter (where r.paid) pagas
                         from receivables r where r.deal_id = d.id) rp on true
      where d.stage is not distinct from public.won_stage_id()
        and not exists (select 1 from influencer_commissions ic2 where ic2.deal_id = d.id)
        and (coalesce(p_todos, false)
             or lower(regexp_replace(coalesce(io.origem, ''), '[^[:alnum:]]', '', 'g')) = any (v_names))
    ) t), '[]'::jsonb));
end $function$;
