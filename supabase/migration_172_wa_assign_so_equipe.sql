-- ============================================================
-- MIGRAÇÃO 172 — wa_assign: quem está logado mas NÃO tem perfil (ex.: aluno) não atribui conversa
--  Achado pelo teste de permissões (testes/consultores-permissoes.sql). A função checava
--      if public.current_role_name() not in ('ADM', 'Gerente') then raise exception 'sem_permissao'; end if;
--  Para quem tem login mas nenhuma linha em profiles, current_role_name() é NULL e `NULL not in (...)` também é NULL:
--  o IF não disparava e a atribuição seguia adiante. Agora NULL vale como "sem permissão":
--      if coalesce(public.current_role_name(), '') not in ('ADM', 'Gerente') then ...
--  Nada muda para ADM e Gerente. Para não sobrescrever nenhuma outra mudança feita na função, a migração troca só
--  essa expressão no código que está no ar (e confere que achou uma — e só uma — ocorrência). Pode rodar de novo sem efeito.
--  Para desfazer: troque `coalesce(public.current_role_name(), '')` por `public.current_role_name()` na mesma linha.
-- ============================================================
do $m$
declare
  d text := pg_get_functiondef('public.wa_assign(uuid, uuid)'::regprocedure);
  velho constant text := 'if public.current_role_name() not in (''ADM'', ''Gerente'') then';
  novo  constant text := 'if coalesce(public.current_role_name(), '''') not in (''ADM'', ''Gerente'') then';
  achados int;
begin
  if position(novo in d) > 0 then return; end if;   -- já aplicada
  achados := (length(d) - length(replace(d, velho, ''))) / length(velho);
  if achados <> 1 then
    raise exception 'wa_assign: esperava 1 ocorrência da checagem de função e achei % — revise a função antes de aplicar', achados;
  end if;
  execute replace(d, velho, novo);
end
$m$;
