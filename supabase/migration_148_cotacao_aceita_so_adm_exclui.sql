-- ============================================================
-- MIGRAÇÃO 148 — Cotação aceita pelo cliente só pode ser excluída pelo ADM
-- Cotações não aceitas seguem a regra anterior de exclusão. Fluxos do sistema sem usuário logado não são afetados.
-- ============================================================
create or replace function public.quotes_guard_exclusao()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then return old; end if;
  if old.aprovada_em is not null and public.current_role_name() is distinct from 'ADM' then
    raise exception 'Cotação aceita pelo cliente só pode ser excluída pelo ADM.' using errcode = '42501';
  end if;
  return old;
end;
$$;

drop trigger if exists quotes_guard_exclusao on public.quotes;
create trigger quotes_guard_exclusao before delete on public.quotes
  for each row execute function public.quotes_guard_exclusao();
