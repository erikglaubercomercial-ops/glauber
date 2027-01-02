-- Leads vinculados (casal, família, amigos): leads com o mesmo grupo_id aparecem juntos e na mesma cor nas telas.
-- O grupo não tem tabela própria: é só o grupo_id em comum. Um grupo nunca fica com 1 lead só.
alter table public.leads add column if not exists grupo_id uuid;
create index if not exists leads_grupo_id_idx on public.leads (grupo_id) where grupo_id is not null;

create or replace function public.lead_vincular(p_lead uuid, p_outro uuid)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  g_a uuid; g_b uuid; g uuid; n_a text; n_b text;
begin
  if p_lead is null or p_outro is null or p_lead = p_outro then
    raise exception 'Escolha dois leads diferentes.';
  end if;
  if coalesce(public.current_role_name(), '') = 'Influencer'
     or not (public.can_see_lead(p_lead) and public.can_see_lead(p_outro)) then
    raise exception 'Sem permissão para vincular estes leads.';
  end if;
  select grupo_id, name into g_a, n_a from public.leads where id = p_lead;
  if not found then raise exception 'Lead não encontrado.'; end if;
  select grupo_id, name into g_b, n_b from public.leads where id = p_outro;
  if not found then raise exception 'Lead não encontrado.'; end if;

  g := coalesce(g_b, g_a, gen_random_uuid());
  -- se os dois já tinham grupos diferentes, os grupos se fundem (todos os membros, mesmo os que quem clicou não vê)
  if g_a is not null and g_a <> g then update public.leads set grupo_id = g where grupo_id = g_a; end if;
  if g_b is not null and g_b <> g then update public.leads set grupo_id = g where grupo_id = g_b; end if;
  update public.leads set grupo_id = g where id in (p_lead, p_outro) and grupo_id is distinct from g;

  perform public.log_lead_event(p_lead,  'lead_vinculado', 'Vinculado a ' || n_b, 'all', now());
  perform public.log_lead_event(p_outro, 'lead_vinculado', 'Vinculado a ' || n_a, 'all', now());
  return g;
end $$;

create or replace function public.lead_desvincular(p_lead uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  g uuid; n text; restante uuid;
begin
  if coalesce(public.current_role_name(), '') = 'Influencer' or not public.can_see_lead(p_lead) then
    raise exception 'Sem permissão para desvincular este lead.';
  end if;
  select grupo_id, name into g, n from public.leads where id = p_lead;
  if g is null then return; end if;
  update public.leads set grupo_id = null where id = p_lead;
  -- sobrou um lead só no grupo: ele também sai (grupo de um não existe)
  if (select count(*) from public.leads where grupo_id = g) = 1 then
    select id into restante from public.leads where grupo_id = g;
    update public.leads set grupo_id = null where id = restante;
    perform public.log_lead_event(restante, 'lead_desvinculado', 'Desvinculado de ' || n, 'all', now());
  end if;
  perform public.log_lead_event(p_lead, 'lead_desvinculado', 'Desvinculado do grupo', 'all', now());
end $$;

revoke all on function public.lead_vincular(uuid, uuid) from public, anon;
revoke all on function public.lead_desvincular(uuid) from public, anon;
grant execute on function public.lead_vincular(uuid, uuid) to authenticated;
grant execute on function public.lead_desvincular(uuid) to authenticated;
