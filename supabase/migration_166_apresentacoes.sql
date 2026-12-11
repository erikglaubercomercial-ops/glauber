-- ============================================================
-- MIGRAÇÃO 166 — Apresentações (menu MKT › Apresentações).
-- Biblioteca de apresentações em PDF, para reuniões internas e como material de apoio nas reuniões com leads.
--  • cada apresentação = 1 PDF + 1 capa (JPG gerada na hora do envio) num armazenamento PRIVADO
--    (bucket "apresentacoes", até 50 MB por arquivo, abertos por link temporário)
--  • categoria: 'leads'   = material de apoio para reuniões com leads
--               'interna' = reunião do time
--               'gestao'  = só ADM, Gerente e Sócios (números da empresa, balanço...)
--  • VER: ADM, Gerente, MKT, Consultor e Sócio. A categoria 'gestao': só ADM, Gerente, Sócio e quem criou.
--  • CRIAR e EDITAR: ADM, Gerente e MKT. EXCLUIR: ADM ou quem criou.
--  • os arquivos seguem a apresentação: quem não enxerga a apresentação também não abre o arquivo
--    (a pasta do arquivo é o id da apresentação)
-- ============================================================
create table public.presentations (
  id uuid primary key default gen_random_uuid(),
  titulo text not null,
  descricao text not null default '',
  categoria text not null default 'leads' check (categoria in ('leads', 'interna', 'gestao')),
  file_path text not null default '',
  file_name text not null default '',
  file_size bigint not null default 0,
  page_count integer not null default 0,
  cover_path text,
  created_by uuid references public.profiles(id) on delete set null,
  updated_by_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.presentations enable row level security;

create policy "apresentacoes: leitura"
  on public.presentations for select to authenticated
  using (
    case when categoria = 'gestao'
      then (public.current_role_name() in ('ADM', 'Gerente') or public.is_socio() or created_by = auth.uid())
      else (public.current_role_name() in ('ADM', 'Gerente', 'MKT', 'Consultor') or public.is_socio())
    end
  );
create policy "apresentacoes: criação ADM, Gerente e MKT"
  on public.presentations for insert to authenticated
  with check (public.current_role_name() in ('ADM', 'Gerente', 'MKT') and created_by = auth.uid());
create policy "apresentacoes: edição ADM, Gerente e MKT"
  on public.presentations for update to authenticated
  using (public.current_role_name() in ('ADM', 'Gerente', 'MKT'))
  with check (public.current_role_name() in ('ADM', 'Gerente', 'MKT'));
create policy "apresentacoes: exclusão ADM ou quem criou"
  on public.presentations for delete to authenticated
  using (public.current_role_name() = 'ADM' or created_by = auth.uid());

-- armazenamento privado: PDF da apresentação e capa
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('apresentacoes', 'apresentacoes', false, 52428800, array['application/pdf', 'image/jpeg'])
on conflict (id) do nothing;

-- abre o arquivo quem enxerga a apresentação dona da pasta (o ADM enxerga tudo, inclusive sobras, para poder limpar)
create policy "apresentacoes: arquivos visíveis com a apresentação"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'apresentacoes'
    and (
      public.current_role_name() = 'ADM'
      or exists (select 1 from public.presentations p where p.id::text = (storage.foldername(name))[1])
    )
  );
-- envia só para uma apresentação que já existe (a tela cria a linha antes de mandar os arquivos)
create policy "apresentacoes: ADM, Gerente e MKT enviam arquivos"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'apresentacoes'
    and public.current_role_name() in ('ADM', 'Gerente', 'MKT')
    and exists (select 1 from public.presentations p where p.id::text = (storage.foldername(name))[1])
  );
create policy "apresentacoes: ADM, Gerente e MKT apagam arquivos"
  on storage.objects for delete to authenticated
  using (bucket_id = 'apresentacoes' and public.current_role_name() in ('ADM', 'Gerente', 'MKT'));
