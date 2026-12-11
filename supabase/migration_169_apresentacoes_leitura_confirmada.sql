-- ============================================================
-- MIGRAÇÃO 169 — Apresentações: confirmação de leitura ("Li e concordo") e lista de quem já leu.
--  • a apresentação pode pedir que o time confirme a leitura (presentations.pedir_leitura)
--  • quem enxerga a apresentação confirma a PRÓPRIA leitura, uma vez por versão (presentations.leitura_versao);
--    a versão sobe quando a gestão troca o arquivo e pede nova confirmação
--  • a confirmação não se desfaz (sem política de update/delete) e só vale para apresentação que a pessoa enxerga
--  • ADM, Gerente, Sócios e quem enviou a apresentação veem quem já leu: get_leituras_apresentacao()
--    (lista quem tem acesso à apresentação, menos quem a enviou)
-- ============================================================
alter table public.presentations
  add column if not exists pedir_leitura boolean not null default false,
  add column if not exists leitura_versao integer not null default 1 check (leitura_versao >= 1);

create table if not exists public.presentation_reads (
  presentation_id uuid not null references public.presentations(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  versao integer not null,
  lido_em timestamptz not null default now(),
  primary key (presentation_id, user_id, versao)
);
alter table public.presentation_reads enable row level security;

create policy "apresentacoes leituras: ver as próprias"
  on public.presentation_reads for select to authenticated
  using (user_id = auth.uid());

-- a subconsulta em presentations passa pela política de leitura dela: quem não enxerga a apresentação não consegue confirmar
create policy "apresentacoes leituras: confirmar a própria"
  on public.presentation_reads for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.presentations p
      where p.id = presentation_id and p.pedir_leitura and p.leitura_versao = versao
    )
  );

create or replace function public.get_leituras_apresentacao(p_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v public.presentations%rowtype;
begin
  if auth.uid() is null then raise exception 'não autenticado' using errcode = '28000'; end if;
  select * into v from public.presentations where id = p_id;
  if not found then raise exception 'apresentação não encontrada' using errcode = 'P0002'; end if;
  if not (public.current_role_name() in ('ADM', 'Gerente') or public.is_socio() or v.created_by = auth.uid()) then
    raise exception 'sem permissão' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'versao', v.leitura_versao,
    'pedir', v.pedir_leitura,
    'pessoas', coalesce((
      select jsonb_agg(x order by lower(x->>'nome')) from (
        select jsonb_build_object(
          'id', p.id, 'nome', p.name, 'email', p.email, 'papel', p.role,
          'socio', coalesce(p.secondary_role = 'Sócio', false),
          'lido_em', (select max(r.lido_em) from public.presentation_reads r
                       where r.presentation_id = v.id and r.user_id = p.id and r.versao = v.leitura_versao)) x
        from public.profiles p
        where p.active
          and p.id is distinct from v.created_by
          and (case when v.categoria = 'gestao'
                 then (p.role in ('ADM', 'Gerente', 'Financeiro') or p.secondary_role = 'Sócio')
                 else (p.role in ('ADM', 'Gerente', 'MKT', 'Consultor') or p.secondary_role = 'Sócio')
               end)
      ) t), '[]'::jsonb));
end $$;
revoke all on function public.get_leituras_apresentacao(uuid) from public, anon;
grant execute on function public.get_leituras_apresentacao(uuid) to authenticated;
