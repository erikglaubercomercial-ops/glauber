-- MIGRAÇÃO 150 — Influenciador só vê o(s) formulário(s) dele e as respostas deles.
-- forms.owner_user_id = influenciador responsável (definido pelo ADM/Gerente/MKT no cadastro do formulário).
-- Demais funções continuam vendo todos os formulários, como antes.
alter table public.forms add column if not exists owner_user_id uuid references public.profiles(id) on delete set null;

drop policy if exists "autenticados leem formularios" on public.forms;
create policy "autenticados leem formularios" on public.forms for select
  using (auth.role() = 'authenticated'
         and (public.current_role_name() <> 'Influencer' or owner_user_id = auth.uid()));

drop policy if exists "autenticados leem respostas de formularios" on public.form_submissions;
create policy "autenticados leem respostas de formularios" on public.form_submissions for select
  using (auth.role() = 'authenticated'
         and (public.current_role_name() <> 'Influencer'
              or exists (select 1 from public.forms f where f.id = form_submissions.form_id and f.owner_user_id = auth.uid())));
