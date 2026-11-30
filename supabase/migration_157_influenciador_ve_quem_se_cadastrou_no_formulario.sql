-- MIGRAÇÃO 157 — O influenciador também vê, em Leads e Pipeline, quem se cadastrou no formulário dele.
-- Até aqui o influenciador só via o lead pela ORIGEM (o nome/link dele) ou pelo app. Só que o cadastro do formulário vira lead
-- com a origem que o consultor escolhe na conversão (Instagram, Anúncio Meta...), e aí quem se cadastrou no formulário do
-- influenciador não aparecia para ele. Agora também vale: o lead nasceu de uma resposta de um formulário cujo responsável
-- (forms.owner_user_id, definido em Formulários › Influenciador responsável) é o influenciador.
-- As respostas em si (Formulários › Respostas) já eram do responsável desde a migração 150.
-- Esta função é usada pelas políticas de leads, deals (pipeline) e das tabelas app_*: o resto da regra (origem e app) não muda.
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
                       or n = lower(regexp_replace(coalesce(p_source2, ''), '[^[:alnum:]]', '', 'g'))))
    or exists (select 1 from public.form_submissions fs
                 join public.forms f on f.id = fs.form_id
                where fs.lead_id = p_lead and f.owner_user_id = auth.uid());
$$;

-- a regra acima procura a resposta pelo lead: índice para não varrer a tabela inteira a cada linha de lead
create index if not exists form_submissions_lead_id_idx on public.form_submissions (lead_id) where lead_id is not null;
