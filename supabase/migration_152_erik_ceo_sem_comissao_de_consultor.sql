-- MIGRAÇÃO 152 — Vendas do Erik (CEO): sem comissão de consultor (ele recebe só os 40% da divisão do lucro).
-- • profiles.sem_comissao_consultor (mesmo padrão de sem_comissao_gerente), ligado para os dois perfis do Erik.
-- • apply_sale_rules: para vendas fechadas a partir de 01/11/2026 de quem tem a marca, a comissão de consultor
--   do curso/passagem (25%) é 0. Todo o lucro entra na base da divisão 30% caixa / 30% Caio / 40% Erik.
--   A linha em commissions existe com 0 € e já quitada (para a venda continuar aparecendo na divisão).
-- • Comissão de acomodação (40% do lucro) não foi alterada. Vendas anteriores a 01/11/2026 não foram alteradas.
-- A definição completa da função está aplicada no banco (cópia da versão anterior + as linhas marcadas "v_ceo").
alter table public.profiles add column if not exists sem_comissao_consultor boolean not null default false;
update public.profiles set sem_comissao_consultor = true
 where id in ('b359d92f-6a3a-4093-b22c-6e13b980f5eb', '63313456-b0e4-4890-9030-787d31ec0482');
-- apply_sale_rules(p_deal_id uuid): acrescentado
--   v_ceo boolean := d.closed_at >= '2026-11-01 00:00:00-03' and consultor com profiles.sem_comissao_consultor;
--   após calcular v_cons_venda / v_cons_pass:  if v_ceo then v_cons_venda := 0; v_cons_pass := 0; end if;
--   na linha de commissions: percentage 0, amount 0, status 'Pago' quando v_ceo.
