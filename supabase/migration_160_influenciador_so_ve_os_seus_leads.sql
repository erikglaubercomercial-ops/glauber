-- MIGRAÇÃO 160 — O influenciador só enxerga os leads que vieram por ele.
--
-- 1) can_see_lead: a função só separava "Consultor" (vê os leads dele) de "todo o resto" (vê tudo). Assim o Influencer passava
--    como "todo o resto": lia as anotações (lead_notes) e os follow-ups (lead_followups) de TODOS os leads e conseguia abrir a ficha
--    (lead_ficha, lead_ficha_dados, lead_form_answers) de qualquer lead. Agora o Influencer usa a mesma regra que já valia para
--    leads e pipeline (influencer_ve_lead): origem igual ao nome dele, plano do app dele ou formulário dele.
-- 2) view_as_influencer_lead_ids: devolve os ids de lead que um influenciador específico enxerga. Só o ADM chama; é o que o
--    "Ver como" usa para mostrar ao ADM exatamente a visão daquele influenciador (antes mostrava tudo).
--    ATENÇÃO: a regra aqui é a mesma de influencer_ve_lead (migração anterior); se uma mudar, mude a outra junto.

create or replace function public.can_see_lead(p_lead uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.has_module_access('leads')
     and exists (
       select 1 from public.leads l
        where l.id = p_lead
          and (
            (public.current_role_name() = 'Consultor'  and l.consultor_id = auth.uid())
            or (public.current_role_name() = 'Influencer' and public.influencer_ve_lead(l.id, l.source, l.source2))
            or public.current_role_name() not in ('Consultor', 'Influencer')
          ));
$$;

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
