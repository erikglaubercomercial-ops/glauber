-- MIGRAÇÃO 154 — Ganhos de sócio: a parte de cada sócio (profiles.socio_pct: Caio 30%, Erik 40%) no lucro de TODAS as vendas
-- fechadas a partir de 01/11/2026. Cada sócio vê só a própria parte; ADM/Financeiro/Sócio podem consultar a de outro sócio.
-- Lucro da venda = peregrinos_net + sobra do curso (mesma base da divisão 30/30/40 do Financeiro), nunca negativo.
create or replace function public.get_ganhos_socio(p_socio uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v uuid := coalesce(p_socio, auth.uid());
  v_pct numeric;
  v_nome text;
  v_priv boolean := (has_module_access('financeiro') or is_socio());
begin
  if auth.uid() is null then raise exception 'não autenticado' using errcode = '28000'; end if;
  if v <> auth.uid() and not v_priv then raise exception 'sem permissão' using errcode = '42501'; end if;
  select socio_pct, name into v_pct, v_nome from profiles where id = v;
  return jsonb_build_object(
    'socio_pct', v_pct, 'socio_id', v, 'socio', v_nome,
    'socios', case when v_priv then coalesce((select jsonb_agg(jsonb_build_object('id', id, 'nome', name, 'pct', socio_pct) order by name) from profiles where socio_pct is not null and (role = 'ADM' or active)), '[]'::jsonb) else '[]'::jsonb end,
    'linhas', case when v_pct is null then '[]'::jsonb else coalesce((
      select jsonb_agg(x order by x->>'data' desc) from (
        select jsonb_build_object(
          'deal_id', d.id, 'aluno', d.name, 'lead_id', d.lead_id,
          'data', coalesce(d.closed_at, d.created_at),
          'escola', (select en.school from enrollments en where en.lead_id = d.lead_id order by en.created_at limit 1),
          'vendedor_id', coalesce(d.consultor_id, ld.consultor_id),
          'vendedor', (select name from profiles where id = coalesce(d.consultor_id, ld.consultor_id)),
          'valor', ss.course_total,
          'net_lancado', ss.net_course is not null,
          'lucro', case when ss.net_course is not null then greatest(coalesce(ss.peregrinos_net, 0) + coalesce(ss.sobra_amount, 0), 0) end,
          'parte', case when ss.net_course is not null then round(greatest(coalesce(ss.peregrinos_net, 0) + coalesce(ss.sobra_amount, 0), 0) * v_pct / 100, 2) end) x
        from sale_splits ss
        join deals d on d.id = ss.deal_id
        left join leads ld on ld.id = d.lead_id
        where d.stage = 'ganho' and coalesce(d.closed_at, d.created_at) >= timestamptz '2026-11-01 00:00:00-03'
      ) t), '[]'::jsonb) end);
end $$;
revoke all on function public.get_ganhos_socio(uuid) from public, anon;
grant execute on function public.get_ganhos_socio(uuid) to authenticated;
