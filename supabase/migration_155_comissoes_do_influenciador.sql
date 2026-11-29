-- MIGRAÇÃO 155 — Tela de comissões do influenciador.
-- get_comissoes_influenciador(): o influenciador vê só as comissões da origem dele (mesma identificação da migração 149:
-- link de divulgação + nome); ADM/Financeiro/Sócio veem todas com p_todos = true.
-- Devolve o necessário para explicar a retenção: quanto o aluno já pagou, parcelas e valor enviado à escola.
-- Regra de liberação (igual à do consultor): aluno com release_min_paid (hoje € 500) pagos E valor da escola enviado.
drop function if exists public.get_comissoes_influenciador(boolean);
create or replace function public.get_comissoes_influenciador(p_todos boolean default false, p_user uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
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
                        union all select origem from app_parceiros where user_id = v_user) t) nm
               where nm.n <> ''
                 and nm.n in (lower(regexp_replace(coalesce(ic.source, ''), '[^[:alnum:]]', '', 'g')),
                              lower(regexp_replace(coalesce(l.source, ''), '[^[:alnum:]]', '', 'g')),
                              lower(regexp_replace(coalesce(l.source2, ''), '[^[:alnum:]]', '', 'g'))))
    ) t), '[]'::jsonb));
end $$;
revoke all on function public.get_comissoes_influenciador(boolean, uuid) from public, anon;
grant execute on function public.get_comissoes_influenciador(boolean, uuid) to authenticated;
