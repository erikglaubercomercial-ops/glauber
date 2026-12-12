-- ============================================================================
-- TESTE DOS MODELOS DE PRIMEIRO CONTATO (migração 174) — NÃO ENVIA NADA À META
-- Como rodar: cole inteiro no SQL do Supabase (ou execute_sql). Usa linhas inventadas (marca ZZ-TESTE-MODELOS) e
-- termina com RAISE EXCEPTION de propósito: tudo é desfeito e o relatório volta como erro "RELATORIO-MODELOS".
-- Sem e-mails, telefones reais nem IDs fixos: os usuários são escolhidos pela função.
-- ============================================================================
do $teste$
declare
  marca constant text := 'ZZ-TESTE-MODELOS';
  c1 uuid; c2 uuid; sup uuid; adm uuid;
  l1 uuid := gen_random_uuid(); l2 uuid := gen_random_uuid(); l3 uuid := gen_random_uuid();
  cv_dono uuid := gen_random_uuid(); cv_outro uuid := gen_random_uuid(); cv_teste uuid := gen_random_uuid();
  p1 constant text := '5599900000301'; p2 constant text := '5599900000302'; p3 constant text := '5599900000303';
  tpl constant text := 'primeiro_contato_lead_novo';
  par text[] := array['Maria ZZ', 'Ana ZZ'];
  rel text := ''; s text; k bigint; v_body text; v_lead uuid; v_cons uuid; v_status text;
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
    select concat(case when coalesce(p_ok, false) then 'OK     ' else 'FALHA  ' end, '| modelos | ', p_msg,
                  case when coalesce(p_ok, false) or coalesce(p_det, '') = '' then '' else '  ->  ' || p_det end, E'\n')
    $b$ $f$;

  select id into c1 from public.profiles where role = 'Consultor' and active and secondary_role is distinct from 'Sócio' order by created_at, id limit 1;
  select id into c2 from public.profiles where role = 'Consultor' and active and secondary_role is distinct from 'Sócio' and id is distinct from c1 order by created_at, id limit 1;
  select id into sup from public.profiles where role in ('Gerente', 'ADM') and active order by (role = 'Gerente') desc, created_at, id limit 1;
  select id into adm from public.profiles where role = 'ADM' and active order by created_at, id limit 1;
  if c1 is null or c2 is null or sup is null or adm is null then raise exception 'TESTE-ABORTADO: é preciso 2 consultores ativos, 1 gerente ou ADM e 1 ADM'; end if;

  insert into public.leads (id, name, consultor_id, country_code, phone_ddd, phone_number) values
    (l1, marca || ' lead1', c1, 'BR', '99', '900000301'),
    (l2, marca || ' lead2', c1, 'BR', '99', '900000302'),
    (l3, marca || ' lead3', c2, 'BR', '99', '900000303');
  -- a conversa já existente do número do lead2 é de outro consultor (c2)
  insert into public.wa_conversations (id, phone, contact_name, lead_id, consultor_id, is_test, last_inbound_at) values
    (cv_outro, p2, marca || ' outro', null, c2, false, now() - interval '3 days'),
    (cv_dono,  '90000000311', marca || ' dono', null, c1, false, now() - interval '3 days'),
    (cv_teste, '90000000312', marca || ' teste', null, c1, true, now() - interval '3 days');

  -- 1) modelo ainda "pendente" na Meta: o banco recusa em conversa real
  perform pg_temp.eu(c1, 'authenticated');
  s := pg_temp.try(format('select * from public.wa_enqueue_template(null, %L, %L, %L, %L)', l1, p1, tpl, par));
  rel := rel || pg_temp.ln(s like 'erro:P0001:modelo_indisponivel%', 'modelo ainda pendente na Meta NÃO sai em conversa real', s);
  -- 2) o consultor não aprova modelo; o ADM aprova
  s := pg_temp.try(format('select public.wa_template_status(%L, %L)', tpl, 'aprovado'));
  rel := rel || pg_temp.ln(s like 'erro:P0001:sem_acesso%', 'consultor NÃO muda o estado do modelo', s);
  s := pg_temp.try(format('update public.wa_templates set meta_status = %L where name = %L', 'aprovado', tpl));
  rel := rel || pg_temp.ln(s like 'erro:42501%', 'consultor NÃO escreve direto na tabela de modelos', s);
  perform pg_temp.back();
  perform pg_temp.eu(adm, 'authenticated');
  s := pg_temp.try(format('select public.wa_template_status(%L, %L)', tpl, 'aprovado'));
  rel := rel || pg_temp.ln(s = 'ok:1', 'ADM marca o modelo como aprovado', s);
  s := pg_temp.try(format('select public.wa_template_status(%L, %L)', tpl, 'qualquer'));
  rel := rel || pg_temp.ln(s like 'erro:P0001:estado_invalido%', 'estado inventado é recusado', s);
  perform pg_temp.back();

  -- 3) consultor dono do lead: cria a conversa do lead e grava a mensagem na fila
  perform pg_temp.eu(c1, 'authenticated');
  s := pg_temp.try(format('select * from public.wa_enqueue_template(null, %L, %L, %L, %L)', l1, p1, tpl, par));
  rel := rel || pg_temp.ln(s = 'ok:1', 'consultor dono do lead envia o modelo (cria a conversa)', s);
  perform pg_temp.back();
  select c.lead_id, c.consultor_id into v_lead, v_cons from public.wa_conversations c where c.phone = p1;
  rel := rel || pg_temp.ln(v_lead = l1 and v_cons = c1, 'a conversa nasce ligada ao lead e ao consultor dono', coalesce(v_lead::text, '-'));
  select m.body, m.status into v_body, v_status from public.wa_messages m join public.wa_conversations c on c.id = m.conversation_id
   where c.phone = p1 and m.msg_type = 'template';
  rel := rel || pg_temp.ln(v_body like 'Oi, Maria ZZ! Aqui é o(a) Ana ZZ, da Peregrinos%' and v_status = 'queued', 'o texto sai com o nome do lead e do consultor, "na fila"', coalesce(left(v_body, 60), '-'));
  -- 4) o mesmo modelo não repete em 24 h
  perform pg_temp.eu(c1, 'authenticated');
  s := pg_temp.try(format('select * from public.wa_enqueue_template(null, %L, %L, %L, %L)', l1, p1, tpl, par));
  rel := rel || pg_temp.ln(s like 'erro:P0001:modelo_recente%', 'modelo não se repete na mesma conversa em 24 h', s);
  -- 5) telefone que não é do lead
  s := pg_temp.try(format('select * from public.wa_enqueue_template(null, %L, %L, %L, %L)', l2, '5599900000999', tpl, par));
  rel := rel || pg_temp.ln(s like 'erro:P0001:telefone_invalido%', 'telefone que não é do lead é recusado', s);
  -- 6) número do lead já tem conversa de OUTRO consultor
  s := pg_temp.try(format('select * from public.wa_enqueue_template(null, %L, %L, %L, %L)', l2, p2, tpl, par));
  rel := rel || pg_temp.ln(s like 'erro:P0001:sem_acesso%', 'número que já tem conversa de outro consultor é recusado', s);
  -- 7) lead de outro consultor
  s := pg_temp.try(format('select * from public.wa_enqueue_template(null, %L, %L, %L, %L)', l3, p3, tpl, par));
  rel := rel || pg_temp.ln(s like 'erro:P0001:sem_acesso%', 'lead de outro consultor é recusado', s);
  -- 8) parâmetros
  s := pg_temp.try(format('select * from public.wa_enqueue_template(%L, null, null, %L, %L)', cv_dono, tpl, array['Maria ZZ']));
  rel := rel || pg_temp.ln(s like 'erro:P0001:parametros_invalidos%', 'faltou um dado do modelo: recusado', s);
  s := pg_temp.try(format('select * from public.wa_enqueue_template(%L, null, null, %L, %L)', cv_dono, tpl, array['Maria ZZ', '   ']));
  rel := rel || pg_temp.ln(s like 'erro:P0001:parametros_invalidos%', 'dado só com espaços: recusado', s);
  s := pg_temp.try(format('select * from public.wa_enqueue_template(%L, null, null, %L, %L)', cv_dono, tpl, array['Maria ZZ', repeat('x', 61)]));
  rel := rel || pg_temp.ln(s like 'erro:P0001:parametros_invalidos%', 'dado com mais de 60 caracteres: recusado', s);
  s := pg_temp.try(format('select * from public.wa_enqueue_template(%L, null, null, %L, %L)', cv_dono, 'modelo_que_nao_existe', par));
  rel := rel || pg_temp.ln(s like 'erro:P0001:modelo_indisponivel%', 'modelo que não existe: recusado', s);
  -- 9) conversa que já existe (janela fechada): o consultor dono usa; o de outro não
  s := pg_temp.try(format('select * from public.wa_enqueue_template(%L, null, null, %L, %L)', cv_dono, tpl, par));
  rel := rel || pg_temp.ln(s = 'ok:1', 'conversa já existente com janela fechada aceita o modelo (dono)', s);
  s := pg_temp.try(format('select * from public.wa_enqueue_template(%L, null, null, %L, %L)', cv_outro, tpl, par));
  rel := rel || pg_temp.ln(s like 'erro:P0001:sem_acesso%', 'conversa de outro consultor NÃO aceita o modelo', s);
  -- 10) conversa de teste aceita qualquer modelo, quantas vezes quiser
  perform pg_temp.back();
  perform pg_temp.eu(adm, 'authenticated');
  perform public.wa_template_status('retomada_contato', 'pendente');
  perform pg_temp.back();
  perform pg_temp.eu(c1, 'authenticated');
  s := pg_temp.try(format('select * from public.wa_enqueue_template(%L, null, null, %L, %L)', cv_teste, 'retomada_contato', par));
  rel := rel || pg_temp.ln(s = 'ok:1', 'conversa de teste aceita modelo ainda pendente', s);
  s := pg_temp.try(format('select * from public.wa_enqueue_template(%L, null, null, %L, %L)', cv_teste, 'retomada_contato', par));
  rel := rel || pg_temp.ln(s = 'ok:1', 'conversa de teste aceita repetir o modelo', s);
  perform pg_temp.back();

  -- 11) gerente/ADM usa o modelo em lead de qualquer consultor
  perform pg_temp.eu(sup, 'authenticated');
  s := pg_temp.try(format('select * from public.wa_enqueue_template(null, %L, %L, %L, %L)', l3, p3, tpl, par));
  rel := rel || pg_temp.ln(s = 'ok:1', 'gerente/ADM envia o modelo em lead de qualquer consultor', s);
  perform pg_temp.back();

  -- 12) visitante e funções internas
  perform pg_temp.eu(null::uuid, 'anon');
  s := pg_temp.try(format('select * from public.wa_enqueue_template(%L, null, null, %L, %L)', cv_dono, tpl, par));
  rel := rel || pg_temp.ln(s like 'erro:42501%', 'visitante sem login não usa modelo', s);
  s := pg_temp.try('select * from public.wa_templates');
  rel := rel || pg_temp.ln(s like 'erro:42501%', 'visitante sem login não lê os modelos', s);
  perform pg_temp.back();
  perform pg_temp.eu(c1, 'authenticated');
  s := pg_temp.try(format('select public.wa_lead_phone_ok(%L, %L)', l1, p1));
  rel := rel || pg_temp.ln(s like 'erro:42501%', 'a conferência interna de telefone não é chamável pelo consultor', s);
  select count(*) into k from public.wa_templates;
  rel := rel || pg_temp.ln(k = 4, 'consultor lê os 4 modelos', 'achou ' || k);
  perform pg_temp.back();

  -- RELATÓRIO (o erro abaixo desfaz TUDO)
  select count(*) filter (where l like 'OK%'), count(*) filter (where l like 'FALHA%')
    into n_ok, n_fail from regexp_split_to_table(rel, E'\n') l;
  raise exception E'RELATORIO-MODELOS\n=== % ok | % FALHAS ===\n\n%', n_ok, n_fail, rel;
end
$teste$;
