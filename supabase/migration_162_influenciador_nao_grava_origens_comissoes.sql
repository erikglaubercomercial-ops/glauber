-- MIGRAÇÃO 162 — O influenciador não grava origens nem comissões.
--
-- O papel Influencer tem acesso aos módulos "leads" e "pipeline" (para ver os leads dele). Como as políticas de escrita só
-- perguntavam "tem acesso ao módulo?", ele também conseguia:
--   • alterar lead_sources: nome das origens e, principalmente, a configuração de comissão (is_influencer, commission_pct,
--     commission_mode, commission_fixed_am/pm, is_paid) — que é o que calcula quanto o influenciador recebe;
--   • inserir linhas em commissions, influencer_commissions e receivables (a política de criação libera quem tem pipeline).
-- Testado antes da correção: como influenciador, `update lead_sources set commission_fixed_am = 9999` afetou 1 linha.
--
-- Agora essas escritas exigem que a função principal NÃO seja Influencer. Quem gravava antes (ADM, Gerente, Consultor, MKT,
-- Financeiro) continua gravando igual. As funções do banco que criam essas linhas (venda, contrato, comprovante) rodam com
-- permissão própria (security definer) e não são afetadas. A leitura de lead_sources segue liberada a todo usuário logado.

-- origens de leads
drop policy if exists "quem acessa leads gerencia origens" on public.lead_sources;

create policy "origens: criar (menos influenciador)" on public.lead_sources
  for insert with check (public.has_module_access('leads') and public.current_role_name() <> 'Influencer');
create policy "origens: editar (menos influenciador)" on public.lead_sources
  for update using (public.has_module_access('leads') and public.current_role_name() <> 'Influencer')
  with check (public.has_module_access('leads') and public.current_role_name() <> 'Influencer');
create policy "origens: excluir (menos influenciador)" on public.lead_sources
  for delete using (public.has_module_access('leads') and public.current_role_name() <> 'Influencer');

-- criação de comissões e parcelas
alter policy "commissions: criação ao fechar negócio" on public.commissions
  with check ((public.has_module_access('pipeline') or public.has_module_access('financeiro')) and public.current_role_name() <> 'Influencer');
alter policy "influencer_commissions: criação ao fechar negócio" on public.influencer_commissions
  with check ((public.has_module_access('pipeline') or public.has_module_access('financeiro')) and public.current_role_name() <> 'Influencer');
alter policy "receivables: criação ao fechar negócio" on public.receivables
  with check ((public.has_module_access('pipeline') or public.has_module_access('financeiro')) and public.current_role_name() <> 'Influencer');
