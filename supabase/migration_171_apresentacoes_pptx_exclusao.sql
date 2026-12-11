-- ============================================================
-- MIGRAÇÃO 171 — Apresentação em PowerPoint: quem criou (sem ser ADM) não exclui a linha.
--  A exclusão da linha era "ADM ou quem criou". Um PDF criado por Gerente/MKT e depois trocado por um PowerPoint pelo ADM
--  ficaria com a linha apagável pelo criador, mas o arquivo .pptx só o ADM apaga (migração 170) — sobraria arquivo órfão.
--  Agora: ADM exclui qualquer uma; quem criou exclui só as de PDF.
-- ============================================================
alter policy "apresentacoes: exclusão ADM ou quem criou" on public.presentations
  using (public.current_role_name() = 'ADM' or (created_by = auth.uid() and file_kind = 'pdf'));
