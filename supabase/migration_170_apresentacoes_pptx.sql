-- ============================================================
-- MIGRAÇÃO 170 — Apresentações em PowerPoint (.pptx): só o ADM envia e edita (dentro do CRM).
--  • presentations.file_kind: 'pdf' (como sempre) ou 'pptx'
--  • presentations.versions: histórico das versões anteriores de um .pptx editado no CRM
--    [{ path, name, size, pages, at }], mais novas primeiro (a tela guarda as últimas 5)
--  • PPTX: criar, editar, trocar o arquivo e excluir só o ADM (as linhas e os arquivos .pptx).
--    PDF continua como era (ADM, Gerente e MKT).
--  • ver e apresentar um PPTX: quem vê a apresentação (as mesmas regras da categoria)
--  • o bucket passa a aceitar .pptx (mesmo limite de 50 MB)
--  • arquivos: quem não é ADM só abre o arquivo ATUAL e a capa ATUAL da apresentação (Gerente e MKT continuam abrindo
--    qualquer arquivo que não seja .pptx da pasta, como antes: o envio de PDF depende disso). Versões antigas de um .pptx
--    (e .pptx que sobraram de uma troca) ficam visíveis só ao ADM — assim um número corrigido ou removido num slide
--    não continua acessível pela versão anterior.
-- ============================================================
alter table public.presentations
  add column if not exists file_kind text not null default 'pdf',
  add column if not exists versions jsonb not null default '[]'::jsonb;
alter table public.presentations
  add constraint presentations_file_kind_check check (file_kind in ('pdf', 'pptx'));
alter table public.presentations
  add constraint presentations_versions_array check (jsonb_typeof(versions) = 'array');

alter policy "apresentacoes: criação ADM, Gerente e MKT" on public.presentations
  with check (
    public.current_role_name() in ('ADM', 'Gerente', 'MKT') and created_by = auth.uid()
    and (file_kind = 'pdf' or public.current_role_name() = 'ADM')
  );
alter policy "apresentacoes: edição ADM, Gerente e MKT" on public.presentations
  using (public.current_role_name() = 'ADM' or (public.current_role_name() in ('Gerente', 'MKT') and file_kind = 'pdf'))
  with check (public.current_role_name() = 'ADM' or (public.current_role_name() in ('Gerente', 'MKT') and file_kind = 'pdf'));
-- exclusão: ADM, ou quem criou (um PPTX só nasce pelas mãos do ADM, então na prática só o ADM)
-- (política "apresentacoes: exclusão ADM ou quem criou" segue como estava)

-- o bucket aceita .pptx
update storage.buckets
   set allowed_mime_types = array['application/pdf', 'image/jpeg', 'application/vnd.openxmlformats-officedocument.presentationml.presentation']
 where id = 'apresentacoes';

-- abrir arquivo: o ADM abre tudo; os demais só o arquivo atual e a capa atual da apresentação que enxergam
alter policy "apresentacoes: arquivos visíveis com a apresentação" on storage.objects
  using (
    bucket_id = 'apresentacoes'
    and (
      public.current_role_name() = 'ADM'
      or exists (
        select 1 from public.presentations p
         where p.id::text = (storage.foldername(name))[1]
           and (
             p.file_path = name or p.cover_path = name
             or (public.current_role_name() in ('Gerente', 'MKT') and lower(name) not like '%.pptx')
           )
      )
    )
  );
-- enviar arquivo: .pptx só o ADM
alter policy "apresentacoes: ADM, Gerente e MKT enviam arquivos" on storage.objects
  with check (
    bucket_id = 'apresentacoes'
    and public.current_role_name() in ('ADM', 'Gerente', 'MKT')
    and exists (select 1 from public.presentations p where p.id::text = (storage.foldername(name))[1])
    and (lower(name) not like '%.pptx' or public.current_role_name() = 'ADM')
  );
-- apagar arquivo: .pptx só o ADM
alter policy "apresentacoes: ADM, Gerente e MKT apagam arquivos" on storage.objects
  using (
    bucket_id = 'apresentacoes'
    and public.current_role_name() in ('ADM', 'Gerente', 'MKT')
    and (lower(name) not like '%.pptx' or public.current_role_name() = 'ADM')
  );
