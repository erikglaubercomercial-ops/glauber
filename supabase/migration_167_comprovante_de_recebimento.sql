-- ============================================================
-- MIGRAÇÃO 167 — comprovante de cada pagamento recebido.
-- Financeiro › Contas a receber › "Registrar pagamento": a equipe pode anexar o
-- comprovante (imagem ou PDF) na hora de registrar o pagamento, ou depois, na linha
-- do pagamento já registrado.
-- O arquivo fica num bucket PRIVADO (o aluno não tem acesso); quem tem o módulo
-- Financeiro envia, vê e apaga. A linha do pagamento (receivables) guarda só o caminho
-- e o nome do arquivo. Um pagamento que quita mais de uma parcela aponta para o mesmo arquivo.
-- Só soma coluna e bucket novos: nada que já existe muda.
-- ============================================================

alter table public.receivables
  add column if not exists file_path text,
  add column if not exists file_name text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receivable-proofs', 'receivable-proofs', false, 10485760,
        array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'])
on conflict (id) do nothing;

drop policy if exists "recebimentos: financeiro envia comprovante" on storage.objects;
create policy "recebimentos: financeiro envia comprovante" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'receivable-proofs' and public.has_module_access('financeiro'));

drop policy if exists "recebimentos: financeiro lê comprovante" on storage.objects;
create policy "recebimentos: financeiro lê comprovante" on storage.objects
  for select to authenticated
  using (bucket_id = 'receivable-proofs' and public.has_module_access('financeiro'));

drop policy if exists "recebimentos: financeiro apaga comprovante" on storage.objects;
create policy "recebimentos: financeiro apaga comprovante" on storage.objects
  for delete to authenticated
  using (bucket_id = 'receivable-proofs' and public.has_module_access('financeiro'));
