-- 186: despesas lançadas em real (R$), como já existe no tráfego pago (migração 142).
-- Aditiva: só colunas novas e opcionais. `amount` continua sendo o valor em EUR (tudo que soma despesas segue igual);
-- as colunas novas guardam o que foi digitado e o câmbio usado na conversão.
--   currency    'EUR' (padrão) ou 'BRL'
--   amount_orig valor como foi digitado (R$ quando currency = 'BRL'); vazio = igual a amount
--   fx_rate     R$ por 1 € usado na conversão
--   fx_date     dia em que esse câmbio foi informado
-- (a migração 185, do Relatório financeiro, também cria currency/fx_rate/fx_date com "if not exists": convive sem conflito)
alter table public.expenses add column if not exists currency text not null default 'EUR';
alter table public.expenses add column if not exists amount_orig numeric;
alter table public.expenses add column if not exists fx_rate numeric;
alter table public.expenses add column if not exists fx_date date;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'expenses_currency_check') then
    alter table public.expenses add constraint expenses_currency_check check (currency in ('EUR','BRL'));
  end if;
end $$;
