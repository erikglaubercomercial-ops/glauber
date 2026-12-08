-- ============================================================
-- MIGRAÇÃO 165 — o aluno informa, pelo Portal do Aluno, o endereço onde vai morar na Irlanda.
--
-- • enrollments ganha o endereço na Irlanda: rua e número, complemento, cidade, condado e
--   Eircode (o código postal irlandês), mais a data da última atualização. É separado do
--   endereço do Brasil (address_*), que continua sendo o do contrato.
-- • aluno_endereco_irlanda(p_enr): o portal lê o endereço (o ADM espectador passa p_enr)
-- • aluno_salvar_endereco_irlanda(...): só o PRÓPRIO aluno grava (a matrícula vem do login,
--   nunca de um parâmetro). Confere os campos, formata o Eircode e deixa um aviso na linha
--   do tempo da ficha quando o endereço é informado ou muda (sem o endereço no texto)
-- • lead_ficha: o cartão "Portal do aluno" passa a dizer se o endereço já foi informado
-- • lead_ficha_dados: o endereço completo aparece em "Ver todos os dados" (que registra quem
--   olhou), como o CPF; o Influenciador não recebe
--
-- As duas funções existentes são ajustadas por troca de trecho (replace) sobre o código que
-- está no banco, para não apagar nenhuma mudança feita nelas depois da migração que as criou.
-- ============================================================

alter table public.enrollments
  add column if not exists ireland_address_line1 text,
  add column if not exists ireland_address_line2 text,
  add column if not exists ireland_city text,
  add column if not exists ireland_county text,
  add column if not exists ireland_eircode text,
  add column if not exists ireland_address_updated_at timestamptz;

create or replace function public.aluno_endereco_irlanda(p_enr uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare e public.enrollments;
begin
  e := public.portal_matricula_alvo(p_enr);
  if e.id is null then return null; end if;
  return jsonb_build_object(
    'line1', e.ireland_address_line1, 'line2', e.ireland_address_line2,
    'city', e.ireland_city, 'county', e.ireland_county,
    'eircode', e.ireland_eircode, 'updated_at', e.ireland_address_updated_at);
end;
$$;
revoke all on function public.aluno_endereco_irlanda(uuid) from public, anon;
grant execute on function public.aluno_endereco_irlanda(uuid) to authenticated;

create or replace function public.aluno_salvar_endereco_irlanda(
  p_line1 text, p_line2 text, p_city text, p_county text, p_eircode text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  e public.enrollments;
  v_l1 text; v_l2 text; v_city text; v_county text; v_ec text;
  v_first boolean; v_changed boolean;
begin
  select * into e from public.enrollments where student_user_id = auth.uid() order by created_at desc limit 1;
  if e.id is null then raise exception 'sem_matricula'; end if;

  v_l1     := left(btrim(regexp_replace(coalesce(p_line1, ''), '\s+', ' ', 'g')), 200);
  v_l2     := nullif(left(btrim(regexp_replace(coalesce(p_line2, ''), '\s+', ' ', 'g')), 200), '');
  v_city   := left(btrim(regexp_replace(coalesce(p_city, ''), '\s+', ' ', 'g')), 100);
  v_county := nullif(left(btrim(regexp_replace(coalesce(p_county, ''), '\s+', ' ', 'g')), 60), '');
  v_ec     := upper(regexp_replace(coalesce(p_eircode, ''), '[^A-Za-z0-9]', '', 'g'));

  if v_l1 = '' then raise exception 'endereco_obrigatorio'; end if;
  if v_city = '' then raise exception 'cidade_obrigatoria'; end if;
  if v_ec = '' then
    v_ec := null;
  elsif length(v_ec) = 7 then
    v_ec := left(v_ec, 3) || ' ' || right(v_ec, 4);   -- ex.: D02 X285
  else
    raise exception 'eircode_invalido';
  end if;

  v_first := e.ireland_address_updated_at is null;
  v_changed := (e.ireland_address_line1, e.ireland_address_line2, e.ireland_city, e.ireland_county, e.ireland_eircode)
               is distinct from (v_l1, v_l2, v_city, v_county, v_ec);

  -- salvar o mesmo endereço de novo não mexe em nada nem enche a linha do tempo
  if v_changed then
    update public.enrollments set
      ireland_address_line1 = v_l1, ireland_address_line2 = v_l2, ireland_city = v_city,
      ireland_county = v_county, ireland_eircode = v_ec, ireland_address_updated_at = now()
    where id = e.id;
    perform public.log_lead_event(e.lead_id, 'endereco_irlanda',
      case when v_first then 'Aluno informou o endereço na Irlanda' else 'Aluno atualizou o endereço na Irlanda' end,
      'all', now());
  end if;

  return jsonb_build_object(
    'line1', v_l1, 'line2', v_l2, 'city', v_city, 'county', v_county, 'eircode', v_ec,
    'updated_at', case when v_changed then now() else e.ireland_address_updated_at end);
end;
$$;
revoke all on function public.aluno_salvar_endereco_irlanda(text, text, text, text, text) from public, anon;
grant execute on function public.aluno_salvar_endereco_irlanda(text, text, text, text, text) to authenticated;

do $mig$
declare
  v_def text; v_new text; v_old text; v_cnt int;
begin
  -- lead_ficha: o cartão "Portal do aluno" informa se o endereço da Irlanda já foi preenchido
  v_def := pg_get_functiondef('public.lead_ficha(uuid)'::regprocedure);
  if position('ireland_address_at' in v_def) = 0 then
    v_old := $a$and m.autor = 'aluno' and not m.lida));$a$;
    v_cnt := (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old);
    if v_cnt <> 1 then raise exception 'lead_ficha mudou: o trecho esperado apareceu % vez(es)', v_cnt; end if;
    v_new := replace(v_def, v_old, $a$and m.autor = 'aluno' and not m.lida),
      'ireland_address_at', e.ireland_address_updated_at);$a$);
    execute v_new;
  end if;

  -- lead_ficha_dados: o endereço completo vem junto dos demais dados pessoais (Influenciador não recebe)
  v_def := pg_get_functiondef('public.lead_ficha_dados(uuid)'::regprocedure);
  if position('ireland' in v_def) = 0 then
    v_old := $a$'emergency_name', e.emergency_name, 'emergency_phone', e.emergency_phone);$a$;
    v_cnt := (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old);
    if v_cnt <> 1 then raise exception 'lead_ficha_dados mudou: o trecho esperado apareceu % vez(es)', v_cnt; end if;
    v_new := replace(v_def, v_old, $a$'emergency_name', e.emergency_name, 'emergency_phone', e.emergency_phone,
    'ireland', case when public.current_role_name() = 'Influencer' then null else jsonb_build_object(
      'line1', e.ireland_address_line1, 'line2', e.ireland_address_line2, 'city', e.ireland_city,
      'county', e.ireland_county, 'eircode', e.ireland_eircode, 'updated_at', e.ireland_address_updated_at) end);$a$);
    execute v_new;
  end if;
end
$mig$;
