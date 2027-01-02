-- Anotação livre em cada pagamento recebido (Financeiro › Contas a receber › Pagamentos recebidos).
-- Coluna nova e opcional; as regras de leitura/edição da tabela receivables (módulo Financeiro) continuam valendo.
alter table public.receivables add column if not exists nota text;
