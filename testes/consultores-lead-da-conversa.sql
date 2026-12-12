-- ============================================================================
-- TESTE DO CADASTRO DE LEAD PELA CONVERSA (migração 175)
-- Como rodar: cole inteiro no SQL do Supabase (ou execute_sql). Usa linhas inventadas (marca ZZ-TESTE-LEADCONV) e
-- termina com RAISE EXCEPTION de propósito: tudo é desfeito e o relatório volta como erro "RELATORIO-LEADCONV".
-- Sem e-mails, telefones reais nem IDs fixos: os usuários são escolhidos pela função.
-- ============================================================================
do $teste$
declare
  marca constant text := 'ZZ-TESTE-LEADCONV';
  c1 uuid; c2 uuid; sup uuid;
  cv_fila uuid := gen_random_uuid(); cv_dono uuid := gen_random_uuid(); cv_dup uuid := gen_random_uuid();
  cv_teste uuid := gen_random_uuid(); cv_lead uuid := gen_random_uuid(); cv_fila2 uuid := gen_random_uuid();
  l_exist uuid := gen_random_uuid(); l_outro uuid := gen_random_uuid(); l_dup uuid := gen_random_uuid();
  rel text := ''; s text; k bigint; v_lead uuid; r record;
  n_ok int; n_fail int;
begin
  execute $f$ create function pg_temp.eu(p_uid uuid, p_role text) returns void language plpgsql as $b$
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
      perform set_config('request.jwt.claim.sub', coalesce(p_uid::text, ''), true);
      perform set_config('request.jwt.claim.role', p_role, true);
      execute format('set local role %I', p_role);
    end $b$ $f$;
  execute $f$ create function pg_temp.back() returns void language plpgsql as $b$
    begin execute 'reset role'; end $b$ $f$;
  execute $f$ create function pg_temp.try(p_sql text) returns text language plpgsql as $b$
    declare n bigint;
    begin
      execute p_sql; get diagnostics n = row_count; return 'ok:' || n;
    exception when others then return 'erro:' || sqlstate || ':' || left(sqlerrm, 90);
    end $b$ $f$;
  execute $f$ create function pg_temp.ln(p_ok boolean, p_msg text, p_det text default '') returns text language sql as $b$
    select concat(case when coalesce(p_ok, false) then 'OK     ' else 'FALHA  ' end, '| lead da conversa | ', p_msg,
                  case when coalesce(p_ok, false) or coalesce(p_det, '') = '' then '' else '  ->  ' || p_det end, E'\n')
    $b$ $f$;

  select id into c1 from public.profiles where role = 'Consultor' and active and secondary_role is distinct from 'Sócio' order by created_at, id limit 1;
  select id into c2 from public.profiles where role = 'Consultor' and active and secondary_role is distinct from 'Sócio' and id is distinct from c1 order by created_at, id limit 1;
  select id into sup from public.profiles where role in ('Gerente', 'ADM') and active order by (role = 'Gerente') desc, created_at, id limit 1;
  if c1 is null or c2 is null or sup is null then raise exception 'TESTE-ABORTADO: é preciso 2 consultores ativos e 1 gerente ou ADM'; end if;

  insert into public.leads (id, name, consultor_id, country_code, phone_ddd, phone_number, email, pretende_vir, notes) values
    (l_exist, marca || ' existente', c1, 'BR', '99', '900000411', 'antigo@example.com', 'So 2027', 'nota antiga'),
    (l_outro, marca || ' de outro', c2, 'BR', '99', '900000412', '', '', ''),
    (l_dup,   marca || ' duplicado', c2, 'BR', '99', '900000413', '', '', '');
  insert into public.wa_conversations (id, phone, contact_name, lead_id, consultor_id, is_test) values
    (cv_fila,  '5599900000401', marca || ' fila', null, null, false),
    (cv_fila2, '5599900000404', marca || ' fila2', null, null, false),
    (cv_dono,  '5599900000402', marca || ' dono', null, c1, false),
    (cv_dup,   '5599900000413', marca || ' dup', null, c1, false),
    (cv_teste, '90000000405', marca || ' teste', null, c1, true),
    (cv_lead,  '5599900000411', marca || ' com lead', l_exist, c1, false);

  -- 1) gerente/ADM cadastra a conversa da fila escolhendo quem atende
  perform pg_temp.eu(sup, 'authenticated');
  s := pg_temp.try(format('select public.wa_salvar_lead(%L, %L, %L, %L, %L, %L, %L, %L)', cv_fila, marca || ' Maria  Souza', 'Maria@Example.com', 'High School', 'Abril de 2027', 'Instagram', 'quer 6 meses na Irlanda', c1));
  rel := rel || pg_temp.ln(s = 'ok:1', 'gerente/ADM cadastra o lead da fila escolhendo o consultor', s);
  perform pg_temp.back();
  select * into r from public.leads l where l.id = (select lead_id from public.wa_conversations where id = cv_fila);
  rel := rel || pg_temp.ln(r.id is not null and r.name = marca || ' Maria Souza' and r.email = 'maria@example.com' and r.category = 'High School'
    and r.pretende_vir = 'Abril de 2027' and r.como_conheceu = 'Instagram' and r.consultor_id = c1 and r.status = 'Novo' and r.source = 'WhatsApp',
    'o lead nasce com nome (espaços juntos), e-mail em minúsculas, categoria, datas, origem WhatsApp e o consultor escolhido', coalesce(r.name, '-'));
  rel := rel || pg_temp.ln(r.country_code = 'BR' and r.phone_ddd = '99' and r.phone_number = '900000401', 'telefone e país saem do número da conversa', coalesce(r.phone_ddd, '-') || ' ' || coalesce(r.phone_number, '-'));
  rel := rel || pg_temp.ln(r.notes like '%quer 6 meses na Irlanda%', 'a observação entra nas notas do lead', left(coalesce(r.notes, '-'), 80));
  select count(*) into k from public.wa_conversations where id = cv_fila and lead_id = r.id and consultor_id = c1;
  rel := rel || pg_temp.ln(k = 1, 'a conversa passa a ser do lead e do consultor escolhido', 'achou ' || k);

  -- 2) gerente sem escolher o consultor numa conversa da fila: recusa
  perform pg_temp.eu(sup, 'authenticated');
  s := pg_temp.try(format('select public.wa_salvar_lead(%L, %L, null, null, null, null, null, null)', cv_fila2, marca || ' Fila Dois'));
  rel := rel || pg_temp.ln(s like 'erro:P0001:consultor_invalido%', 'conversa da fila sem consultor escolhido é recusada', s);
  perform pg_temp.back();

  -- 3) consultor não vê a fila
  perform pg_temp.eu(c2, 'authenticated');
  s := pg_temp.try(format('select public.wa_salvar_lead(%L, %L, null, null, null, null, null, null)', cv_fila2, marca || ' Fila Dois'));
  rel := rel || pg_temp.ln(s like 'erro:P0001:sem_acesso%', 'consultor NÃO cadastra conversa da fila', s);
  perform pg_temp.back();

  -- 4) consultor cadastra a conversa que já é dele: fica como dono, mesmo pedindo outro
  perform pg_temp.eu(c1, 'authenticated');
  s := pg_temp.try(format('select public.wa_salvar_lead(%L, %L, null, null, null, null, null, %L)', cv_dono, marca || ' Joao Dono', c2));
  rel := rel || pg_temp.ln(s = 'ok:1', 'consultor cadastra o lead da conversa que já é dele', s);
  perform pg_temp.back();
  select l.consultor_id into v_lead from public.leads l where l.id = (select lead_id from public.wa_conversations where id = cv_dono);
  rel := rel || pg_temp.ln(v_lead = c1, 'o consultor fica como dono (não consegue passar o lead para outro por aqui)', coalesce(v_lead::text, '-'));

  -- 5) lead já existente: completa sem apagar; outro consultor não mexe
  perform pg_temp.eu(c1, 'authenticated');
  s := pg_temp.try(format('select public.wa_salvar_lead(%L, %L, %L, %L, %L, %L, %L, null)', cv_lead, marca || ' Existente Novo Nome', '', 'Au Pair', '', 'Indicação', 'ligar às 18h'));
  rel := rel || pg_temp.ln(s = 'ok:1', 'consultor dono completa os dados do lead que já existe', s);
  perform pg_temp.back();
  select * into r from public.leads where id = l_exist;
  rel := rel || pg_temp.ln(r.name = marca || ' Existente Novo Nome' and r.category = 'Au Pair' and r.como_conheceu = 'Indicação', 'nome, categoria e como conheceu foram atualizados', coalesce(r.name, '-'));
  rel := rel || pg_temp.ln(r.email = 'antigo@example.com' and r.pretende_vir = 'So 2027', 'campo em branco NÃO apaga e-mail nem “quando pretende vir”', coalesce(r.email, '-') || ' / ' || coalesce(r.pretende_vir, '-'));
  rel := rel || pg_temp.ln(r.notes like 'nota antiga%' and r.notes like '%ligar às 18h%', 'a observação é acrescentada às notas, sem apagar a antiga', left(coalesce(r.notes, '-'), 90));
  perform pg_temp.eu(c2, 'authenticated');
  s := pg_temp.try(format('select public.wa_salvar_lead(%L, %L, null, null, null, null, null, null)', cv_lead, marca || ' Invasor'));
  rel := rel || pg_temp.ln(s like 'erro:P0001:sem_acesso%', 'outro consultor NÃO edita o lead de quem não é dele', s);
  perform pg_temp.back();

  -- 6) telefone que já é de lead de OUTRO consultor
  perform pg_temp.eu(c1, 'authenticated');
  s := pg_temp.try(format('select public.wa_salvar_lead(%L, %L, null, null, null, null, null, null)', cv_dup, marca || ' Duplicado'));
  rel := rel || pg_temp.ln(s like 'erro:%', 'consultor NÃO assume pelo telefone um lead que é de outro consultor', s);
  perform pg_temp.back();

  -- 7) gerente: telefone que já existe completa o lead existente, sem duplicar
  perform pg_temp.eu(sup, 'authenticated');
  s := pg_temp.try(format('select public.wa_salvar_lead(%L, %L, %L, null, null, null, null, %L)', cv_dup, marca || ' Duplicado Ok', 'dup@example.com', c2));
  rel := rel || pg_temp.ln(s = 'ok:1', 'gerente: telefone que já existe no CRM completa o lead existente', s);
  perform pg_temp.back();
  select count(*) into k from public.leads where phone_ddd = '99' and phone_number = '900000413';
  rel := rel || pg_temp.ln(k = 1, 'não cria lead duplicado', 'achou ' || k);
  select count(*) into k from public.wa_conversations where id = cv_dup and lead_id = l_dup;
  rel := rel || pg_temp.ln(k = 1, 'a conversa fica ligada ao lead que já existia', 'achou ' || k);

  -- 8) validações
  perform pg_temp.eu(sup, 'authenticated');
  s := pg_temp.try(format('select public.wa_salvar_lead(%L, %L, null, null, null, null, null, %L)', cv_fila2, 'A', c1));
  rel := rel || pg_temp.ln(s like 'erro:P0001:nome_invalido%', 'nome com menos de 2 letras é recusado', s);
  s := pg_temp.try(format('select public.wa_salvar_lead(%L, %L, %L, null, null, null, null, %L)', cv_fila2, marca || ' Ok', 'sem-arroba', c1));
  rel := rel || pg_temp.ln(s like 'erro:P0001:email_invalido%', 'e-mail inválido é recusado', s);
  s := pg_temp.try(format('select public.wa_salvar_lead(%L, %L, null, %L, null, null, null, %L)', cv_fila2, marca || ' Ok', 'Categoria Inventada', c1));
  rel := rel || pg_temp.ln(s like 'erro:P0001:categoria_invalida%', 'categoria fora da lista do CRM é recusada', s);
  s := pg_temp.try(format('select public.wa_salvar_lead(%L, %L, null, null, null, null, null, %L)', cv_teste, marca || ' Teste', c1));
  rel := rel || pg_temp.ln(s like 'erro:P0001:conversa_de_teste%', 'conversa de teste não vira lead', s);
  s := pg_temp.try(format('select public.wa_salvar_lead(%L, %L, null, null, null, null, null, %L)', gen_random_uuid(), marca || ' Nada', c1));
  rel := rel || pg_temp.ln(s like 'erro:P0001:conversa_nao_encontrada%', 'conversa que não existe é recusada', s);
  perform pg_temp.back();

  -- 9) visitante
  perform pg_temp.eu(null::uuid, 'anon');
  s := pg_temp.try(format('select public.wa_salvar_lead(%L, %L, null, null, null, null, null, null)', cv_fila2, marca || ' Anon'));
  rel := rel || pg_temp.ln(s like 'erro:42501%', 'visitante sem login não cadastra lead', s);
  perform pg_temp.back();

  select count(*) filter (where l like 'OK%'), count(*) filter (where l like 'FALHA%')
    into n_ok, n_fail from regexp_split_to_table(rel, E'\n') l;
  raise exception E'RELATORIO-LEADCONV\n=== % ok | % FALHAS ===\n\n%', n_ok, n_fail, rel;
end
$teste$;
