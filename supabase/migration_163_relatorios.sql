-- ============================================================
-- MIGRAÇÃO 163 — Relatórios (menu novo, gerador de relatórios personalizados)
--
-- 1) ad_spend.origem: cada gasto de tráfego pode apontar para a campanha / origem dos leads a que se refere
--    (o mesmo nome de lead_sources.name, ex.: "Campanha 2"). Vazio = gasto geral, não vinculado a uma campanha.
--    Serve para calcular CAC e custo por lead POR CAMPANHA. Nada muda para quem não preencher.
-- 2) relatorios_salvos: relatórios montados na tela Relatórios (assunto + filtros + colunas + agrupamento),
--    compartilhados por quem acessa o Financeiro. Sócio só lê.
-- Só adiciona; nenhuma coluna/tabela existente é alterada.
-- ============================================================

alter table public.ad_spend add column if not exists origem text;
comment on column public.ad_spend.origem is 'Origem de leads (lead_sources.name) / campanha a que o gasto se refere; vazio = não vinculado';

create table if not exists public.relatorios_salvos (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(btrim(nome)) > 0),
  config jsonb not null,
  criado_por uuid references public.profiles(id) on delete set null,
  criado_por_nome text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.relatorios_salvos enable row level security;

drop policy if exists "relatorios_salvos: conforme módulo financeiro" on public.relatorios_salvos;
create policy "relatorios_salvos: conforme módulo financeiro" on public.relatorios_salvos
  for all using (public.has_module_access('financeiro')) with check (public.has_module_access('financeiro'));

drop policy if exists "socio_pode_ver" on public.relatorios_salvos;
create policy "socio_pode_ver" on public.relatorios_salvos
  for select to authenticated using (public.is_socio());
