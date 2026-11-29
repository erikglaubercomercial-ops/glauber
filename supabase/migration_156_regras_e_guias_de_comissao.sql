-- MIGRAÇÃO 156 — Tela "Regras e guias" (guias de comissão para consultores e influenciadores).
-- 1) get_regras_comissao(): números ao vivo para a tela (percentual do curso/passagem, da acomodação e mínimo do aluno),
--    lidos das configurações do sistema para o guia nunca contradizer o que o CRM calcula.
-- 2) regras_leituras + registrar_leitura_regras(): cada consultor/influenciador marca "li e entendi" por guia e versão.
--    A tabela só pode ser lida pelo próprio usuário; a escrita é só pela função.
-- 3) get_leituras_regras(): ADM/Gerente/Financeiro/Sócio veem quem já leu a versão atual de cada guia.

create table if not exists public.regras_leituras (
  user_id uuid not null references public.profiles(id) on delete cascade,
  guia text not null check (guia in ('consultor', 'influenciador')),
  versao text not null,
  lido_em timestamptz not null default now(),
  primary key (user_id, guia, versao)
);
alter table public.regras_leituras enable row level security;
drop policy if exists "regras_leituras: ler as próprias" on public.regras_leituras;
create policy "regras_leituras: ler as próprias" on public.regras_leituras
  for select to authenticated using (user_id = auth.uid());
-- sem política de insert/update/delete: a escrita é só pela função registrar_leitura_regras()

create or replace function public.get_regras_comissao()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'não autenticado' using errcode = '28000'; end if;
  return jsonb_build_object(
    'pct_comissao', coalesce((select default_percentage from commission_settings where id = 1), 25),
    -- a acomodação tem % por venda (padrão 40): usa o mais usado nas vendas já lançadas
    'pct_acomodacao', coalesce((select commission_pct from accommodation_sales
                                 group by commission_pct order by count(*) desc, max(created_at) desc limit 1), 40),
    'min_pago', coalesce((select release_min_paid from commission_settings where id = 1), 500));
end $$;
revoke all on function public.get_regras_comissao() from public, anon;
grant execute on function public.get_regras_comissao() to authenticated;

create or replace function public.registrar_leitura_regras(p_guia text, p_versao text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'não autenticado' using errcode = '28000'; end if;
  if p_guia not in ('consultor', 'influenciador') or coalesce(trim(p_versao), '') = '' then
    raise exception 'guia ou versão inválidos' using errcode = '22023';
  end if;
  insert into regras_leituras (user_id, guia, versao) values (auth.uid(), p_guia, trim(p_versao))
  on conflict do nothing;
end $$;
revoke all on function public.registrar_leitura_regras(text, text) from public, anon;
grant execute on function public.registrar_leitura_regras(text, text) to authenticated;

create or replace function public.get_leituras_regras(p_versao text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'não autenticado' using errcode = '28000'; end if;
  if not (current_role_name() in ('ADM', 'Gerente') or has_module_access('financeiro') or is_socio()) then
    raise exception 'sem permissão' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(x order by x->>'papel', lower(x->>'nome')) from (
      select jsonb_build_object(
        'id', p.id, 'nome', p.name, 'email', p.email, 'papel', p.role,
        'guia', case when p.role = 'Influencer' then 'influenciador' else 'consultor' end,
        'lido_em', (select max(r.lido_em) from regras_leituras r
                     where r.user_id = p.id and r.versao = p_versao
                       and r.guia = case when p.role = 'Influencer' then 'influenciador' else 'consultor' end)) x
      from profiles p
      where p.active and p.role in ('Consultor', 'Influencer')
    ) t), '[]'::jsonb);
end $$;
revoke all on function public.get_leituras_regras(text) from public, anon;
grant execute on function public.get_leituras_regras(text) to authenticated;
