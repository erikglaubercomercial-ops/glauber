-- ============================================================================
-- migration_178 — Cada consultor vê só os próprios leads (e tudo que pende deles)
--
-- REGRA (pedido do Erik, 12/12/2026)
--   • Veem TODOS os leads: ADM, Gerente, Sócio, Financeiro e Suporte.
--   • Consultor vê só os leads atribuídos a ele (e conversas, follow-ups, anotações, negócios,
--     cotações, contratos, matrículas, respostas de formulário, agenda e arquivos desses leads).
--   • Influencer segue como antes: só os leads da própria origem (comissão dele).
--   • MKT deixa de ver lead de outras pessoas (antes via todos).
--
-- O QUE MUDA
--   1) função ve_todos_leads()   — fonte única da regra "quem vê todos" (ADM, Gerente, Financeiro, Suporte;
--      o Sócio já entra pela política "socio_pode_ver" de cada tabela).
--   2) políticas de leads, deals, app_eventos, app_planos, app_visitantes e a função can_see_lead
--      (follow-ups, anotações, ficha, formulários) passam a usar a função acima em vez de "qualquer um
--      que não seja Consultor/Influencer".
--   3) respostas de formulário: só quem vê todos, o dono do formulário, ou o consultor do lead.
--   4) agenda: só quem vê todos, o responsável, quem criou ou participante (toda a agenda de hoje traz
--      nome/e-mail/telefone de lead).
--   5) arquivos: passaportes e PDFs de contrato só abrem para quem vê todos ou para o consultor do lead.
--   6) Suporte ganha o módulo "leads" (hoje não tinha nenhuma permissão).
--
-- O FINAL DESTE ARQUIVO É UM AUTOTESTE: finge cada tipo de usuário e confere o que enxerga. Se qualquer
-- conferência falhar, a migração INTEIRA é desfeita (nada fica aplicado). Os dados criados pelo teste
-- (troca temporária de função de um usuário MKT) são descartados no fim.
-- ============================================================================

-- 1) quem vê todos os leads -------------------------------------------------
create or replace function public.ve_todos_leads()
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $fn$
  select coalesce(public.current_role_name() in ('ADM', 'Gerente', 'Financeiro', 'Suporte'), false);
$fn$;

-- 2) leads ------------------------------------------------------------------
alter policy "ver leads conforme função e atribuição" on public.leads using (
  has_module_access('leads')
  and (ve_todos_leads()
       or (current_role_name() = 'Consultor' and consultor_id = auth.uid())
       or (current_role_name() = 'Influencer' and influencer_ve_lead(id, source, source2)))
);
alter policy "editar leads conforme função e atribuição" on public.leads using (
  has_module_access('leads')
  and (ve_todos_leads()
       or (current_role_name() = 'Consultor' and consultor_id = auth.uid())
       or (current_role_name() = 'Influencer' and influencer_ve_lead(id, source, source2)))
);
alter policy "excluir leads conforme função e atribuição" on public.leads using (
  has_module_access('leads')
  and (ve_todos_leads()
       or (current_role_name() = 'Consultor' and consultor_id = auth.uid())
       or (current_role_name() = 'Influencer' and influencer_ve_lead(id, source, source2)))
);

-- negócios (pipeline) --------------------------------------------------------
alter policy "pipeline: leitura conforme função e atribuição" on public.deals using (
  has_module_access('pipeline')
  and (ve_todos_leads()
       or (current_role_name() = 'Consultor'
           and (consultor_id = auth.uid()
                or exists (select 1 from leads l where l.id = deals.lead_id and l.consultor_id = auth.uid())))
       or (current_role_name() = 'Influencer'
           and exists (select 1 from leads l where l.id = deals.lead_id and influencer_ve_lead(l.id, l.source, l.source2))))
);
alter policy "pipeline: edição conforme função e atribuição" on public.deals using (
  has_module_access('pipeline')
  and (ve_todos_leads()
       or (current_role_name() = 'Consultor'
           and (consultor_id = auth.uid()
                or exists (select 1 from leads l where l.id = deals.lead_id and l.consultor_id = auth.uid())))
       or (current_role_name() = 'Influencer'
           and exists (select 1 from leads l where l.id = deals.lead_id and influencer_ve_lead(l.id, l.source, l.source2))))
) with check (
  has_module_access('pipeline')
  and (ve_todos_leads()
       or (current_role_name() = 'Consultor'
           and (consultor_id = auth.uid()
                or exists (select 1 from leads l where l.id = deals.lead_id and l.consultor_id = auth.uid())))
       or (current_role_name() = 'Influencer'
           and exists (select 1 from leads l where l.id = deals.lead_id and influencer_ve_lead(l.id, l.source, l.source2))))
);
alter policy "pipeline: exclusão conforme função e atribuição" on public.deals using (
  has_module_access('pipeline')
  and (ve_todos_leads()
       or (current_role_name() = 'Consultor'
           and (consultor_id = auth.uid()
                or exists (select 1 from leads l where l.id = deals.lead_id and l.consultor_id = auth.uid())))
       or (current_role_name() = 'Influencer'
           and exists (select 1 from leads l where l.id = deals.lead_id and influencer_ve_lead(l.id, l.source, l.source2))))
);

-- dados do app do aluno ligados ao lead ----------------------------------------
alter policy "app_eventos: ver conforme função e atribuição" on public.app_eventos using (
  has_module_access('leads')
  and (ve_todos_leads()
       or (current_role_name() = 'Consultor'
           and exists (select 1 from leads l where l.id = app_eventos.lead_id and l.consultor_id = auth.uid()))
       or (current_role_name() = 'Influencer'
           and exists (select 1 from leads l where l.id = app_eventos.lead_id and influencer_ve_lead(l.id, l.source, l.source2))))
);
alter policy "app_planos: ver conforme função e atribuição" on public.app_planos using (
  has_module_access('leads')
  and (ve_todos_leads()
       or (current_role_name() = 'Consultor'
           and exists (select 1 from leads l where l.id = app_planos.lead_id and l.consultor_id = auth.uid()))
       or (current_role_name() = 'Influencer'
           and exists (select 1 from leads l where l.id = app_planos.lead_id and influencer_ve_lead(l.id, l.source, l.source2))))
);
alter policy "app_visitantes: ver conforme função e atribuição" on public.app_visitantes using (
  has_module_access('leads')
  and (ve_todos_leads()
       or (current_role_name() = 'Consultor'
           and exists (select 1 from leads l where l.id = app_visitantes.lead_id and l.consultor_id = auth.uid()))
       or (current_role_name() = 'Influencer'
           and exists (select 1 from leads l where l.id = app_visitantes.lead_id and influencer_ve_lead(l.id, l.source, l.source2))))
);

-- follow-ups, anotações, ficha, respostas de formulário, matrícula, arquivos da ficha: tudo passa por aqui
create or replace function public.can_see_lead(p_lead uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $fn$
  select public.has_module_access('leads')
     and exists (
       select 1 from public.leads l
        where l.id = p_lead
          and (
            public.ve_todos_leads()
            or (public.current_role_name() = 'Consultor'  and l.consultor_id = auth.uid())
            or (public.current_role_name() = 'Influencer' and public.influencer_ve_lead(l.id, l.source, l.source2))
          ));
$fn$;

-- 3) respostas de formulário --------------------------------------------------
alter policy "autenticados leem respostas de formularios" on public.form_submissions using (
  auth.role() = 'authenticated'
  and (ve_todos_leads()
       or exists (select 1 from forms f where f.id = form_submissions.form_id and f.owner_user_id = auth.uid())
       or (current_role_name() = 'Consultor'
           and form_submissions.lead_id is not null
           and exists (select 1 from leads l where l.id = form_submissions.lead_id)))
);

-- 4) agenda (itens trazem nome, e-mail e telefone do lead) ----------------------
alter policy "agenda: time vê a agenda de todos" on public.agenda_items using (
  auth.role() = 'authenticated'
  and (ve_todos_leads()
       or consultor_id = auth.uid()
       or created_by = auth.uid()
       or auth.uid() = any (participant_ids))
);

-- 5) arquivos: passaporte e PDF de contrato só abrem para quem vê o lead ----------
create or replace function public.arquivo_de_lead_liberado(p_bucket text, p_name text)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $fn$
  select case p_bucket
    when 'passport-photos' then exists (
      select 1 from public.enrollments e
       where e.passport_photo_path = p_name and public.can_see_enrollment(e.id))
    when 'contract-pdfs' then exists (
      select 1 from public.contracts c
       where c.lead_id is not null
         and p_name in (c.pdf_path, c.pdf_assinado_url, c.copia_cliente_path)
         and public.can_see_lead(c.lead_id))
    else false
  end;
$fn$;

alter policy "passport-photos: equipe lê" on storage.objects using (
  bucket_id = 'passport-photos' and has_module_access('matriculas')
  and (ve_todos_leads() or arquivo_de_lead_liberado(bucket_id, name))
);
alter policy "passport-photos: equipe de contratos lê" on storage.objects using (
  bucket_id = 'passport-photos' and has_module_access('contratos')
  and (ve_todos_leads() or arquivo_de_lead_liberado(bucket_id, name))
);
alter policy "contract-pdfs: equipe lê" on storage.objects using (
  bucket_id = 'contract-pdfs' and has_module_access('contratos')
  and (ve_todos_leads() or arquivo_de_lead_liberado(bucket_id, name))
);
-- a política "equipe gerencia" era ALL (inclusive leitura, que ignorava o dono do lead):
-- vira três políticas só de gravação, com o mesmo alcance de antes
drop policy "contract-pdfs: equipe gerencia" on storage.objects;
create policy "contract-pdfs: equipe envia" on storage.objects for insert
  with check (bucket_id = 'contract-pdfs' and has_module_access('contratos'));
create policy "contract-pdfs: equipe atualiza" on storage.objects for update
  using (bucket_id = 'contract-pdfs' and has_module_access('contratos'))
  with check (bucket_id = 'contract-pdfs' and has_module_access('contratos'));
create policy "contract-pdfs: equipe exclui" on storage.objects for delete
  using (bucket_id = 'contract-pdfs' and has_module_access('contratos'));

-- 6) Suporte: passa a ver os leads (os demais módulos continuam desligados; o ADM liga em Permissões) --
insert into public.role_permissions (role, module, allowed)
select 'Suporte', m, (m = 'leads')
  from unnest(array['leads','pipeline','cotacao','produtos','financeiro','matriculas','colaboradores','contratos']) as m
on conflict (role, module) do nothing;


-- ============================================================================
-- AUTOTESTE (se algo falhar, a migração inteira é desfeita)
-- ============================================================================
do $teste$
declare
  rel   text := '';
  falhas int := 0;
  c record;
  total_leads bigint; meus bigint; n bigint;
  adm uuid; ger uuid; socio uuid; mkt uuid; mkt2 uuid;
begin
  select count(*) into total_leads from public.leads;
  select id into adm   from public.profiles where role = 'ADM' and active order by created_at, id limit 1;
  select id into ger   from public.profiles where role = 'Gerente' and active and secondary_role is null order by created_at, id limit 1;
  select id into socio from public.profiles where role = 'Gerente' and active and secondary_role = 'Sócio' order by created_at, id limit 1;
  select id into mkt   from public.profiles where role = 'MKT' and active order by created_at, id limit 1;
  select id into mkt2  from public.profiles where role = 'MKT' and active and id is distinct from mkt order by created_at, id limit 1;

  begin  -- tudo aqui dentro é descartado no final (ponto de retorno)
    execute $f$ create function pg_temp.eu(p_uid uuid) returns void language plpgsql as $b$
      begin
        perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
        perform set_config('request.jwt.claim.sub', p_uid::text, true);
        perform set_config('request.jwt.claim.role', 'authenticated', true);
        execute 'set local role authenticated';
      end $b$ $f$;
    execute $f$ create function pg_temp.cnt(p_sql text) returns bigint language plpgsql as $b$
      declare n bigint;
      begin execute p_sql into n; return n; exception when others then return -1; end $b$ $f$;

    -- ---------------- cada consultor: só o que é seu
    for c in select id from public.profiles where role = 'Consultor' and active and secondary_role is distinct from 'Sócio' order by created_at, id loop
      select count(*) into meus from public.leads where consultor_id = c.id;
      perform pg_temp.eu(c.id);
      n := pg_temp.cnt('select count(*) from public.leads');
      if n <> meus then falhas := falhas + 1; rel := rel || format(E'FALHA consultor %s vê %s leads, deveria ver %s\n', left(c.id::text, 8), n, meus); end if;
      -- tudo abaixo deve dar ZERO: linha que não é dele
      n := pg_temp.cnt(format('select count(*) from public.deals d where d.consultor_id is distinct from %L::uuid and not exists (select 1 from public.leads l where l.id = d.lead_id and l.consultor_id = %L::uuid)', c.id, c.id));
      if n <> 0 then falhas := falhas + 1; rel := rel || format(E'FALHA consultor %s vê %s negócios de outros\n', left(c.id::text, 8), n); end if;
      n := pg_temp.cnt(format('select count(*) from public.lead_followups where lead_id not in (select id from public.leads where consultor_id = %L::uuid)', c.id));
      if n <> 0 then falhas := falhas + 1; rel := rel || format(E'FALHA consultor %s vê %s follow-ups de outros\n', left(c.id::text, 8), n); end if;
      n := pg_temp.cnt(format('select count(*) from public.lead_notes where lead_id not in (select id from public.leads where consultor_id = %L::uuid)', c.id));
      if n <> 0 then falhas := falhas + 1; rel := rel || format(E'FALHA consultor %s vê %s anotações de outros\n', left(c.id::text, 8), n); end if;
      n := pg_temp.cnt(format('select count(*) from public.wa_conversations where consultor_id is distinct from %L::uuid and (lead_id is null or lead_id not in (select id from public.leads where consultor_id = %L::uuid))', c.id, c.id));
      if n <> 0 then falhas := falhas + 1; rel := rel || format(E'FALHA consultor %s vê %s conversas de outros\n', left(c.id::text, 8), n); end if;
      n := pg_temp.cnt(format('select count(*) from public.form_submissions s where (s.lead_id is null or s.lead_id not in (select id from public.leads where consultor_id = %L::uuid)) and not exists (select 1 from public.forms f where f.id = s.form_id and f.owner_user_id = %L::uuid)', c.id, c.id));
      if n <> 0 then falhas := falhas + 1; rel := rel || format(E'FALHA consultor %s vê %s respostas de formulário de outros\n', left(c.id::text, 8), n); end if;
      n := pg_temp.cnt(format('select count(*) from public.agenda_items where consultor_id is distinct from %L::uuid and created_by is distinct from %L::uuid and not (%L::uuid = any (coalesce(participant_ids, ''{}''::uuid[])))', c.id, c.id, c.id));
      if n <> 0 then falhas := falhas + 1; rel := rel || format(E'FALHA consultor %s vê %s itens de agenda de outros\n', left(c.id::text, 8), n); end if;
      n := pg_temp.cnt(format('select count(*) from public.quotes q where q.consultor_id is distinct from %L::uuid and (q.lead_id is null or q.lead_id not in (select id from public.leads where consultor_id = %L::uuid))', c.id, c.id));
      if n <> 0 then falhas := falhas + 1; rel := rel || format(E'FALHA consultor %s vê %s cotações de outros\n', left(c.id::text, 8), n); end if;
      n := pg_temp.cnt(format('select count(*) from public.contracts where lead_id is null or lead_id not in (select id from public.leads where consultor_id = %L::uuid)', c.id));
      if n <> 0 then falhas := falhas + 1; rel := rel || format(E'FALHA consultor %s vê %s contratos de outros\n', left(c.id::text, 8), n); end if;
      n := pg_temp.cnt(format('select count(*) from public.enrollments where consultor_id is distinct from %L::uuid', c.id));
      if n <> 0 then falhas := falhas + 1; rel := rel || format(E'FALHA consultor %s vê %s matrículas de outros\n', left(c.id::text, 8), n); end if;
      n := pg_temp.cnt(format('select count(*) from public.app_visitantes where lead_id is null or lead_id not in (select id from public.leads where consultor_id = %L::uuid)', c.id));
      if n <> 0 then falhas := falhas + 1; rel := rel || format(E'FALHA consultor %s vê %s visitantes do app de outros\n', left(c.id::text, 8), n); end if;
      n := pg_temp.cnt('select count(*) from storage.objects o where o.bucket_id in (''passport-photos'', ''contract-pdfs'') and not public.arquivo_de_lead_liberado(o.bucket_id, o.name)');
      if n <> 0 then falhas := falhas + 1; rel := rel || format(E'FALHA consultor %s abre %s arquivos (passaporte/contrato) de outros\n', left(c.id::text, 8), n); end if;
      reset role;
    end loop;

    -- ---------------- quem vê todos
    if adm is not null then
      perform pg_temp.eu(adm);
      n := pg_temp.cnt('select count(*) from public.leads');
      if n <> total_leads then falhas := falhas + 1; rel := rel || format(E'FALHA ADM vê %s de %s leads\n', n, total_leads); end if;
      reset role;
    end if;
    if ger is not null then
      perform pg_temp.eu(ger);
      n := pg_temp.cnt('select count(*) from public.leads');
      if n <> total_leads then falhas := falhas + 1; rel := rel || format(E'FALHA Gerente vê %s de %s leads\n', n, total_leads); end if;
      reset role;
    end if;
    if socio is not null then
      perform pg_temp.eu(socio);
      n := pg_temp.cnt('select count(*) from public.leads');
      if n <> total_leads then falhas := falhas + 1; rel := rel || format(E'FALHA Sócio vê %s de %s leads\n', n, total_leads); end if;
      reset role;
    end if;

    -- ---------------- Financeiro e Suporte: troca temporária da função de dois usuários MKT (desfeita no fim)
    if mkt is not null then
      update public.profiles set role = 'Financeiro' where id = mkt;
      perform pg_temp.eu(mkt);
      n := pg_temp.cnt('select count(*) from public.leads');
      if n <> total_leads then falhas := falhas + 1; rel := rel || format(E'FALHA Financeiro vê %s de %s leads\n', n, total_leads); end if;
      reset role;
      update public.profiles set role = 'MKT' where id = mkt;
    end if;
    if mkt2 is not null then
      update public.profiles set role = 'Suporte' where id = mkt2;
      perform pg_temp.eu(mkt2);
      n := pg_temp.cnt('select count(*) from public.leads');
      if n <> total_leads then falhas := falhas + 1; rel := rel || format(E'FALHA Suporte vê %s de %s leads\n', n, total_leads); end if;
      reset role;
      update public.profiles set role = 'MKT' where id = mkt2;
    end if;

    -- ---------------- MKT: não vê lead de ninguém
    if mkt is not null then
      select count(*) into meus from public.leads where consultor_id = mkt;
      perform pg_temp.eu(mkt);
      n := pg_temp.cnt('select count(*) from public.leads');
      if n <> meus then falhas := falhas + 1; rel := rel || format(E'FALHA MKT vê %s leads, deveria ver %s\n', n, meus); end if;
      n := pg_temp.cnt('select count(*) from public.deals');
      if n <> 0 then falhas := falhas + 1; rel := rel || format(E'FALHA MKT vê %s negócios\n', n); end if;
      reset role;
    end if;

    raise exception 'DESCARTAR-TESTE';
  exception when others then
    if sqlerrm <> 'DESCARTAR-TESTE' then raise; end if;
  end;

  if falhas > 0 then
    raise exception E'AUTOTESTE-FALHOU (% falhas) — nada foi aplicado:\n%', falhas, rel;
  end if;
end
$teste$;
