-- (inclui 'participacao' = parte do sócio na divisão do lucro: profiles.socio_pct, Caio 30% / Erik 40%)
-- MIGRAÇÃO 151 (+ enviado_escola: libera só com 500 € pagos pelo aluno E valor enviado à escola) — Tela "Minhas comissões" do consultor.
-- get_minhas_comissoes(): devolve só as linhas do próprio consultor (ou, para quem tem o módulo Financeiro,
-- as de p_consultor). Não expõe custo, lucro, Net, divisão com sócios nem comissão de outros.
drop function if exists public.get_minhas_comissoes(uuid);
alter table public.profiles add column if not exists socio_pct numeric(5,2);
update public.profiles set socio_pct = 40 where id in ('b359d92f-6a3a-4093-b22c-6e13b980f5eb', '63313456-b0e4-4890-9030-787d31ec0482');  -- Erik
update public.profiles set socio_pct = 30 where id = 'a4e04d5c-e1e1-4127-99ff-b518b6cae638';  -- Caio

create or replace function public.get_minhas_comissoes(p_consultor uuid default null, p_todos boolean default false)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v uuid := coalesce(p_consultor, auth.uid());
  v_min numeric;
  v_priv boolean := (has_module_access('financeiro') or is_socio());
begin
  if auth.uid() is null then raise exception 'não autenticado' using errcode = '28000'; end if;
  if (v <> auth.uid() or coalesce(p_todos, false)) and not v_priv then
    raise exception 'sem permissão' using errcode = '42501';
  end if;
  select release_min_paid into v_min from commission_settings where id = 1;
  v_min := coalesce(v_min, 500);

  return jsonb_build_object('min_pago', v_min, 'linhas', coalesce((
    select jsonb_agg(l.x order by l.x->>'data' desc) from (
      -- comissão do curso
      select jsonb_build_object(
        'consultor_id',c.consultor_id,'consultor',(select name from profiles where id=c.consultor_id),'sem_comissao',(coalesce(d.closed_at,c.created_at) >= timestamptz '2026-11-01 00:00:00-03' and coalesce((select sem_comissao_consultor from profiles where id=c.consultor_id),false)),'socio_pct',(select socio_pct from profiles where id=c.consultor_id),'participacao',case when ss.net_course is not null and (coalesce(d.closed_at,c.created_at) >= timestamptz '2026-11-01 00:00:00-03' and coalesce((select sem_comissao_consultor from profiles where id=c.consultor_id),false)) then round(greatest(coalesce(ss.peregrinos_net,0)+coalesce(ss.sobra_amount,0),0)*coalesce((select socio_pct from profiles where id=c.consultor_id),0)/100,2) end,'escola',(select en.school from enrollments en where en.lead_id=d.lead_id order by en.created_at limit 1),'tipo','curso','id',c.id,'aluno',c.deal_name,'lead_id',d.lead_id,
        'data',coalesce(d.closed_at,c.created_at),'valor',c.deal_value,'pct',c.percentage,'comissao',c.amount,
        'status',case when c.status='Pago' then 'Pago' else 'Pendente' end,'pago_em',c.paid_at,
        'cliente_pago',rp.pago,'parcelas',rp.total,'parcelas_pagas',rp.pagas,
        'enviado_escola',coalesce((select sum(st.amount) from school_transfers st join enrollments en on en.id=st.enrollment_id where en.lead_id=d.lead_id),0)) x
      from commissions c
      left join deals d on d.id = c.deal_id
      left join sale_splits ss on ss.deal_id = c.deal_id
      left join lateral (select coalesce(sum(r.amount) filter (where r.paid),0) pago, count(*) total, count(*) filter (where r.paid) pagas
                         from receivables r where r.deal_id = c.deal_id) rp on true
      where (coalesce(p_todos,false) or c.consultor_id = v)
      union all
      -- vendas ganhas ainda sem comissão calculada
      select jsonb_build_object(
        'consultor_id',coalesce(d.consultor_id,ld.consultor_id),'consultor',(select name from profiles where id=coalesce(d.consultor_id,ld.consultor_id)),'sem_comissao',(coalesce(d.closed_at,d.created_at) >= timestamptz '2026-11-01 00:00:00-03' and coalesce((select sem_comissao_consultor from profiles where id=coalesce(d.consultor_id,ld.consultor_id)),false)),'socio_pct',(select socio_pct from profiles where id=coalesce(d.consultor_id,ld.consultor_id)),'participacao',case when ss.net_course is not null and (coalesce(d.closed_at,d.created_at) >= timestamptz '2026-11-01 00:00:00-03' and coalesce((select sem_comissao_consultor from profiles where id=coalesce(d.consultor_id,ld.consultor_id)),false)) then round(greatest(coalesce(ss.peregrinos_net,0)+coalesce(ss.sobra_amount,0),0)*coalesce((select socio_pct from profiles where id=coalesce(d.consultor_id,ld.consultor_id)),0)/100,2) end,'escola',(select en.school from enrollments en where en.lead_id=d.lead_id order by en.created_at limit 1),'tipo','curso','id',d.id,'aluno',d.name,'lead_id',d.lead_id,
        'data',coalesce(d.closed_at,d.created_at),'valor',d.value,'pct',null,'comissao',null,
        'status','Em cálculo','pago_em',null,
        'cliente_pago',rp.pago,'parcelas',rp.total,'parcelas_pagas',rp.pagas)
      from deals d
      left join leads ld on ld.id = d.lead_id  -- o consultor do negócio pode estar vazio: vale o do lead
      left join sale_splits ss on ss.deal_id = d.id
      left join lateral (select coalesce(sum(r.amount) filter (where r.paid),0) pago, count(*) total, count(*) filter (where r.paid) pagas
                         from receivables r where r.deal_id = d.id) rp on true
      where (coalesce(p_todos,false) or coalesce(d.consultor_id,ld.consultor_id) = v) and d.stage = 'ganho'
        and not exists (select 1 from commissions c where c.deal_id = d.id)
      union all
      -- comissão da acomodação
      select jsonb_build_object(
        'consultor_id',e.consultor_id,'consultor',(select name from profiles where id=e.consultor_id),'sem_comissao',(a.created_at >= timestamptz '2026-11-01 00:00:00-03' and coalesce((select sem_comissao_consultor from profiles where id=e.consultor_id),false)),'escola',e.school,'tipo','acomodacao','id',a.id,'aluno',e.name,'lead_id',e.lead_id,'descricao',a.description,
        'data',a.created_at,'valor',a.sold_amount,'pct',a.commission_pct,
        'comissao',round(greatest(0,a.sold_amount-a.cost_amount)*a.commission_pct/100,2),
        'status',case when a.commission_status='Pago' then 'Pago' else 'Pendente' end,'pago_em',a.commission_paid_at,
        'custo_informado',a.cost_amount>0,
        'custo_enviado',coalesce(t.enviado,0)+0.001 >= a.cost_amount,
        'quitado',coalesce(q.quitado,false),'falta_cliente',coalesce(q.falta,0))
      from accommodation_sales a
      join enrollments e on e.id = a.enrollment_id
      left join lateral (select sum(amount) enviado from accommodation_transfers where accommodation_id = a.id) t on true
      left join lateral (
        select (dd.value > 0 and rec + 0.005 >= dd.value) quitado, greatest(0, dd.value - rec) falta
        from (select dl.value, (select coalesce(sum(r.amount),0) from receivables r where r.deal_id = dl.id and r.paid) rec
              from deals dl where dl.lead_id = e.lead_id order by dl.created_at limit 1) dd) q on true
      where (coalesce(p_todos,false) or e.consultor_id = v)
    ) l
  ), '[]'::jsonb));
end $$;
revoke all on function public.get_minhas_comissoes(uuid, boolean) from public, anon;
grant execute on function public.get_minhas_comissoes(uuid, boolean) to authenticated;
