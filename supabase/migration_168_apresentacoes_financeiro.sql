-- ============================================================
-- MIGRAÇÃO 168 — Apresentações: o Financeiro também vê a categoria 'gestao' (balanço, números da empresa).
--  • 'gestao' passa a ser: ADM, Gerente, Financeiro, Sócio e quem criou.
--  • as outras categorias seguem como estavam (ADM, Gerente, MKT, Consultor e Sócio): o Financeiro NÃO vê
--    "Para leads" nem "Reunião interna".
--  • o Financeiro só LÊ: criar e editar continuam com ADM, Gerente e MKT; excluir, com ADM ou quem criou.
--  • os arquivos seguem a apresentação (a regra do bucket pergunta se a pessoa enxerga a apresentação dona da pasta),
--    então nada muda no armazenamento.
-- ============================================================
alter policy "apresentacoes: leitura" on public.presentations
  using (
    case when categoria = 'gestao'
      then (public.current_role_name() in ('ADM', 'Gerente', 'Financeiro') or public.is_socio() or created_by = auth.uid())
      else (public.current_role_name() in ('ADM', 'Gerente', 'MKT', 'Consultor') or public.is_socio())
    end
  );
