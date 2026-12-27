-- ============================================================
-- MIGRAÇÃO 185 — Campos para a tela "Relatório financeiro" (auditoria dentro do CRM)
--
-- SÓ ADICIONA colunas vazias (nullable, sem default): nenhum dado existente é alterado.
-- Vazio = comportamento de sempre (moeda vazia = EUR). A tela já funciona sem estas colunas;
-- os alertas que dependem delas aparecem como "aguardando migração" até serem aplicadas.
--
-- Moeda e conversão (regra: toda conversão BRL→EUR mostra taxa e data):
--   receivables, expenses, school_transfers, commissions, influencer_commissions → currency, fx_rate, fx_date
--   ad_spend (já tem currency, amount_orig, fx_rate)                              → fx_date
-- Recebimentos de alunos:
--   receivables.channel (canal: Pix, transferência, cartão, Wise…), payer_name (quem pagou), payer_is_third_party
-- CAC como verba da venda (quem recebeu, se já foi pago e quando):
--   sale_splits.cac_beneficiary, cac_status ('pendente' | 'pago'), cac_paid_at
-- (comissões já têm paid_at; categoria de despesa já existe em expenses.category;
--  lançamento mensal de tráfego pago já existe em ad_spend com moeda e taxa)
-- ============================================================

alter table public.receivables           add column if not exists currency text;
alter table public.receivables           add column if not exists fx_rate numeric;
alter table public.receivables           add column if not exists fx_date date;
alter table public.receivables           add column if not exists channel text;
alter table public.receivables           add column if not exists payer_name text;
alter table public.receivables           add column if not exists payer_is_third_party boolean;

alter table public.expenses              add column if not exists currency text;
alter table public.expenses              add column if not exists fx_rate numeric;
alter table public.expenses              add column if not exists fx_date date;

alter table public.school_transfers      add column if not exists currency text;
alter table public.school_transfers      add column if not exists fx_rate numeric;
alter table public.school_transfers      add column if not exists fx_date date;

alter table public.commissions           add column if not exists currency text;
alter table public.influencer_commissions add column if not exists currency text;

alter table public.ad_spend              add column if not exists fx_date date;

alter table public.sale_splits           add column if not exists cac_beneficiary text;
alter table public.sale_splits           add column if not exists cac_status text;
alter table public.sale_splits           add column if not exists cac_paid_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'sale_splits_cac_status_check') then
    alter table public.sale_splits add constraint sale_splits_cac_status_check
      check (cac_status is null or cac_status in ('pendente', 'pago')) not valid;
  end if;
end $$;

comment on column public.receivables.channel is 'Canal do recebimento (Pix, transferência, cartão, Wise…)';
comment on column public.receivables.payer_name is 'Quem pagou (quando não é o próprio aluno)';
comment on column public.sale_splits.cac_status is 'CAC da venda: pendente | pago';
