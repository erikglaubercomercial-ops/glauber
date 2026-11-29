-- MIGRAÇÃO 153 — Acomodação vendida (a partir de 01/11/2026) para aluno de sócio (Erik/Caio): sem comissão de consultor.
-- O lucro inteiro da acomodação (e o da passagem aérea, que já entrava) vai para a base da divisão 30% caixa / 30% Caio / 40% Erik.
-- Gatilho BEFORE INSERT/UPDATE em accommodation_sales: zera commission_pct quando o consultor do aluno tem profiles.sem_comissao_consultor.
create or replace function public.accommodation_sales_socio_sem_comissao()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if coalesce(new.created_at, now()) >= timestamptz '2026-11-01 00:00:00-03'
     and exists (
       select 1 from public.enrollments e
         left join public.leads l on l.id = e.lead_id
         join public.profiles p on p.id = coalesce(e.consultor_id, l.consultor_id)
        where e.id = new.enrollment_id and p.sem_comissao_consultor) then
    new.commission_pct := 0;
  end if;
  return new;
end;
$$;
drop trigger if exists accommodation_sales_socio_sem_comissao on public.accommodation_sales;
create trigger accommodation_sales_socio_sem_comissao
  before insert or update of commission_pct, enrollment_id on public.accommodation_sales
  for each row execute function public.accommodation_sales_socio_sem_comissao();
