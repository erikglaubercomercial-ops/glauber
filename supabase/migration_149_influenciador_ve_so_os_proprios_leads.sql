-- ============================================================
-- MIGRAÇÃO 149 — Influenciador (função Influencer) vê só os leads que entraram com origem no nome dele
-- Um lead é "dele" quando (qualquer uma das duas pistas):
--   1) LINK: o lead chegou pelo link de divulgação dele (app_planos.parceiro = código de um app_parceiros com user_id = ele);
--   2) NOME: a 1ª ou a 2ª origem do lead é igual (sem acento/maiúscula/espaço/pontuação) ao nome do usuário, ao nome do link,
--      a "App <nome do link>" ou à origem configurada no link.
-- Vale para leads, pipeline (deals) e as tabelas do app ligadas ao lead (leitura, edição e exclusão).
-- As demais funções (ADM, Gerente, Suporte, MKT etc.) e a regra do Consultor ficam como estavam.
-- ============================================================
create or replace function public.influencer_ve_lead(p_lead uuid, p_source text, p_source2 text)
returns boolean
language sql stable security definer set search_path = public
as $$
  with norm as (
    select lower(regexp_replace(coalesce(x, ''), '[^[:alnum:]]', '', 'g')) as n
      from (
        select name as x from public.profiles where id = auth.uid()
        union all select nome from public.app_parceiros where user_id = auth.uid()
        union all select 'App ' || nome from public.app_parceiros where user_id = auth.uid()
        union all select origem from public.app_parceiros where user_id = auth.uid()
      ) t
  )
  select
    exists (select 1 from public.app_planos ap
              join public.app_parceiros pa on pa.codigo = ap.parceiro
             where ap.lead_id = p_lead and pa.user_id = auth.uid())
    or exists (select 1 from norm
                where n <> ''
                  and (n = lower(regexp_replace(coalesce(p_source, ''), '[^[:alnum:]]', '', 'g'))
                       or n = lower(regexp_replace(coalesce(p_source2, ''), '[^[:alnum:]]', '', 'g'))));
$$;
revoke all on function public.influencer_ve_lead(uuid, text, text) from public, anon;
grant execute on function public.influencer_ve_lead(uuid, text, text) to authenticated;

-- leads
drop policy if exists "ver leads conforme função e atribuição" on public.leads;
create policy "ver leads conforme função e atribuição" on public.leads for select
  using (public.has_module_access('leads') and (
    public.current_role_name() not in ('Consultor', 'Influencer')
    or (public.current_role_name() = 'Consultor' and consultor_id = auth.uid())
    or (public.current_role_name() = 'Influencer' and public.influencer_ve_lead(id, source, source2))));
drop policy if exists "editar leads conforme função e atribuição" on public.leads;
create policy "editar leads conforme função e atribuição" on public.leads for update
  using (public.has_module_access('leads') and (
    public.current_role_name() not in ('Consultor', 'Influencer')
    or (public.current_role_name() = 'Consultor' and consultor_id = auth.uid())
    or (public.current_role_name() = 'Influencer' and public.influencer_ve_lead(id, source, source2))));
drop policy if exists "excluir leads conforme função e atribuição" on public.leads;
create policy "excluir leads conforme função e atribuição" on public.leads for delete
  using (public.has_module_access('leads') and (
    public.current_role_name() not in ('Consultor', 'Influencer')
    or (public.current_role_name() = 'Consultor' and consultor_id = auth.uid())
    or (public.current_role_name() = 'Influencer' and public.influencer_ve_lead(id, source, source2))));

-- pipeline (deals)
drop policy if exists "pipeline: leitura conforme função e atribuição" on public.deals;
create policy "pipeline: leitura conforme função e atribuição" on public.deals for select
  using (public.has_module_access('pipeline') and (
    public.current_role_name() not in ('Consultor', 'Influencer')
    or (public.current_role_name() = 'Consultor' and (consultor_id = auth.uid()
        or exists (select 1 from public.leads l where l.id = deals.lead_id and l.consultor_id = auth.uid())))
    or (public.current_role_name() = 'Influencer'
        and exists (select 1 from public.leads l where l.id = deals.lead_id and public.influencer_ve_lead(l.id, l.source, l.source2)))));
drop policy if exists "pipeline: edição conforme função e atribuição" on public.deals;
create policy "pipeline: edição conforme função e atribuição" on public.deals for update
  using (public.has_module_access('pipeline') and (
    public.current_role_name() not in ('Consultor', 'Influencer')
    or (public.current_role_name() = 'Consultor' and (consultor_id = auth.uid()
        or exists (select 1 from public.leads l where l.id = deals.lead_id and l.consultor_id = auth.uid())))
    or (public.current_role_name() = 'Influencer'
        and exists (select 1 from public.leads l where l.id = deals.lead_id and public.influencer_ve_lead(l.id, l.source, l.source2)))))
  with check (public.has_module_access('pipeline') and (
    public.current_role_name() not in ('Consultor', 'Influencer')
    or (public.current_role_name() = 'Consultor' and (consultor_id = auth.uid()
        or exists (select 1 from public.leads l where l.id = deals.lead_id and l.consultor_id = auth.uid())))
    or (public.current_role_name() = 'Influencer'
        and exists (select 1 from public.leads l where l.id = deals.lead_id and public.influencer_ve_lead(l.id, l.source, l.source2)))));
drop policy if exists "pipeline: exclusão conforme função e atribuição" on public.deals;
create policy "pipeline: exclusão conforme função e atribuição" on public.deals for delete
  using (public.has_module_access('pipeline') and (
    public.current_role_name() not in ('Consultor', 'Influencer')
    or (public.current_role_name() = 'Consultor' and (consultor_id = auth.uid()
        or exists (select 1 from public.leads l where l.id = deals.lead_id and l.consultor_id = auth.uid())))
    or (public.current_role_name() = 'Influencer'
        and exists (select 1 from public.leads l where l.id = deals.lead_id and public.influencer_ve_lead(l.id, l.source, l.source2)))));

-- tabelas do app ligadas ao lead (leitura)
drop policy if exists "app_planos: ver conforme função e atribuição" on public.app_planos;
create policy "app_planos: ver conforme função e atribuição" on public.app_planos for select
  using (public.has_module_access('leads') and (
    public.current_role_name() not in ('Consultor', 'Influencer')
    or (public.current_role_name() = 'Consultor' and exists (select 1 from public.leads l where l.id = app_planos.lead_id and l.consultor_id = auth.uid()))
    or (public.current_role_name() = 'Influencer' and exists (select 1 from public.leads l where l.id = app_planos.lead_id and public.influencer_ve_lead(l.id, l.source, l.source2)))));
drop policy if exists "app_eventos: ver conforme função e atribuição" on public.app_eventos;
create policy "app_eventos: ver conforme função e atribuição" on public.app_eventos for select
  using (public.has_module_access('leads') and (
    public.current_role_name() not in ('Consultor', 'Influencer')
    or (public.current_role_name() = 'Consultor' and exists (select 1 from public.leads l where l.id = app_eventos.lead_id and l.consultor_id = auth.uid()))
    or (public.current_role_name() = 'Influencer' and exists (select 1 from public.leads l where l.id = app_eventos.lead_id and public.influencer_ve_lead(l.id, l.source, l.source2)))));
drop policy if exists "app_visitantes: ver conforme função e atribuição" on public.app_visitantes;
create policy "app_visitantes: ver conforme função e atribuição" on public.app_visitantes for select
  using (public.has_module_access('leads') and (
    public.current_role_name() not in ('Consultor', 'Influencer')
    or (public.current_role_name() = 'Consultor' and exists (select 1 from public.leads l where l.id = app_visitantes.lead_id and l.consultor_id = auth.uid()))
    or (public.current_role_name() = 'Influencer' and exists (select 1 from public.leads l where l.id = app_visitantes.lead_id and public.influencer_ve_lead(l.id, l.source, l.source2)))));
