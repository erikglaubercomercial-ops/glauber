-- ============================================================================
-- TESTE DO ENVIO PELO NÚMERO OFICIAL (migração 173) — NÃO ENVIA NADA À META
-- Como rodar: cole inteiro no SQL do Supabase (ou execute_sql). Usa linhas inventadas (marca ZZ-TESTE-ENVIO) e
-- termina com RAISE EXCEPTION de propósito: tudo é desfeito e o relatório volta como erro "RELATORIO-ENVIO".
-- Sem e-mails, telefones reais nem IDs fixos: os usuários são escolhidos pela função.
-- ============================================================================
do $teste$
declare
  marca constant text := 'ZZ-TESTE-ENVIO';
  c1 uuid; c2 uuid; sup uuid;
  cv_dono uuid := gen_random_uuid(); cv_outro uuid := gen_random_uuid();
  cv_fora uuid := gen_random_uuid(); cv_teste uuid := gen_random_uuid();
  m_envio uuid := gen_random_uuid(); m_falha uuid := gen_random_uuid();
  rel text := ''; s text; k bigint; v_status text; v_wa text; v_erro text; v_preview text;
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
    select concat(case when coalesce(p_ok, false) then 'OK     ' else 'FALHA  ' end, '| envio | ', p_msg,
                  case when coalesce(p_ok, false) or coalesce(p_det, '') = '' then '' else '  ->  ' || p_det end, E'\n')
    $b$ $f$;

  select id into c1 from public.profiles where role = 'Consultor' and active and secondary_role is distinct from 'Sócio' order by created_at, id limit 1;
  select id into c2 from public.profiles where role = 'Consultor' and active and secondary_role is distinct from 'Sócio' and id is distinct from c1 order by created_at, id limit 1;
  select id into sup from public.profiles where role in ('Gerente', 'ADM') and active order by (role = 'ADM') desc, created_at, id limit 1;
  if c1 is null or c2 is null or sup is null then raise exception 'TESTE-ABORTADO: é preciso 2 consultores ativos e 1 gerente ou ADM'; end if;

  insert into public.wa_conversations (id, phone, contact_name, lead_id, consultor_id, is_test, unread, preview, last_message_at, last_inbound_at) values
    (cv_dono,  '90000000201', marca || ' dono',  null, c1, false, false, '', now(), now() - interval '1 hour'),
    (cv_outro, '90000000202', marca || ' outro', null, c2, false, false, '', now(), now() - interval '1 hour'),
    (cv_fora,  '90000000203', marca || ' fora',  null, c1, false, false, '', now(), now() - interval '3 days'),
    (cv_teste, '90000000204', marca || ' teste', null, c1, true,  false, '', now(), now() - interval '1 hour');
  insert into public.wa_messages (id, conversation_id, direction, body, msg_type, status) values
    (m_envio, cv_dono, 'out', marca || ' a enviar', 'text', 'queued'),
    (m_falha, cv_dono, 'out', marca || ' a falhar', 'text', 'queued');

  -- 1) o consultor responde na própria conversa: entra na fila e atualiza a prévia
  perform pg_temp.eu(c1, 'authenticated');
  s := pg_temp.try(format('select * from public.wa_enqueue_outbound(%L, %L)', cv_dono, marca || ' oi'));
  rel := rel || pg_temp.ln(s = 'ok:1', 'consultor responde na própria conversa (entra na fila)', s);
  perform pg_temp.back();
  select count(*) into k from public.wa_messages where conversation_id = cv_dono and direction = 'out' and status = 'queued' and sent_by = c1 and body = marca || ' oi';
  rel := rel || pg_temp.ln(k = 1, 'a mensagem nova fica registrada como "na fila", com quem enviou', 'achou ' || k);
  select preview into v_preview from public.wa_conversations where id = cv_dono;
  rel := rel || pg_temp.ln(v_preview = marca || ' oi', 'a prévia da conversa mostra a última mensagem enviada', 'prévia: ' || v_preview);

  -- 2) conversa de outro consultor
  perform pg_temp.eu(c1, 'authenticated');
  s := pg_temp.try(format('select * from public.wa_enqueue_outbound(%L, %L)', cv_outro, marca));
  rel := rel || pg_temp.ln(s like 'erro:P0001:sem_acesso%', 'consultor NÃO responde na conversa de outro consultor', s);
  -- 3) janela de 24 h fechada (cliente não escreve há 3 dias)
  s := pg_temp.try(format('select * from public.wa_enqueue_outbound(%L, %L)', cv_fora, marca));
  rel := rel || pg_temp.ln(s like 'erro:P0001:fora_da_janela%', 'depois de 24 h sem mensagem do cliente, o banco recusa texto livre', s);
  -- 4) texto vazio e texto longo
  s := pg_temp.try(format('select * from public.wa_enqueue_outbound(%L, %L)', cv_dono, '   '));
  rel := rel || pg_temp.ln(s like 'erro:P0001:mensagem_vazia%', 'texto só com espaços é recusado', s);
  s := pg_temp.try(format('select * from public.wa_enqueue_outbound(%L, %L)', cv_dono, repeat('x', 4001)));
  rel := rel || pg_temp.ln(s like 'erro:P0001:mensagem_longa%', 'texto com mais de 4.000 caracteres é recusado', s);
  -- 5) o consultor não grava o resultado do envio (só a função de envio)
  s := pg_temp.try(format('select public.wa_marcar_envio(%L, %L, %L, %L)', m_envio, 'sent', 'wamid.FALSO', null));
  rel := rel || pg_temp.ln(s like 'erro:42501%', 'consultor NÃO grava o resultado do envio', s);
  perform pg_temp.back();

  -- 6) a conversa de teste aceita o envio (a função de envio é que não chama a Meta nela)
  perform pg_temp.eu(c1, 'authenticated');
  s := pg_temp.try(format('select * from public.wa_enqueue_outbound(%L, %L)', cv_teste, marca));
  rel := rel || pg_temp.ln(s = 'ok:1', 'conversa de teste aceita o envio', s);
  perform pg_temp.back();

  -- 7) visitante sem login não envia
  perform pg_temp.eu(null::uuid, 'anon');
  s := pg_temp.try(format('select * from public.wa_enqueue_outbound(%L, %L)', cv_dono, marca));
  rel := rel || pg_temp.ln(s like 'erro:42501%', 'visitante sem login não consegue enviar', s);
  perform pg_temp.back();

  -- 8) gerente/ADM responde em qualquer conversa
  perform pg_temp.eu(sup, 'authenticated');
  s := pg_temp.try(format('select * from public.wa_enqueue_outbound(%L, %L)', cv_outro, marca || ' gestão'));
  rel := rel || pg_temp.ln(s = 'ok:1', 'gerente/ADM responde em qualquer conversa', s);
  perform pg_temp.back();

  -- 9) a função de envio grava o resultado (chave de serviço)
  perform pg_temp.eu(null::uuid, 'service_role');
  perform public.wa_marcar_envio(m_envio, 'sent', 'wamid.TESTE-ABC', null);
  perform public.wa_marcar_envio(m_falha, 'failed', null, '131047');
  perform pg_temp.back();
  select status, wa_message_id into v_status, v_wa from public.wa_messages where id = m_envio;
  rel := rel || pg_temp.ln(v_status = 'sent' and v_wa = 'wamid.TESTE-ABC', 'envio certo vira "enviada" com o id da Meta', 'status ' || v_status);
  select status, erro_envio into v_status, v_erro from public.wa_messages where id = m_falha;
  rel := rel || pg_temp.ln(v_status = 'failed' and v_erro = '131047', 'envio recusado vira "falhou" com o código da Meta', 'status ' || v_status || ' / ' || coalesce(v_erro, '-'));

  -- 10) o status não volta atrás: marcar "falhou" depois de "enviada" não mexe em nada
  perform pg_temp.eu(null::uuid, 'service_role');
  perform public.wa_marcar_envio(m_envio, 'failed', null, '999');
  perform pg_temp.back();
  select status, erro_envio into v_status, v_erro from public.wa_messages where id = m_envio;
  rel := rel || pg_temp.ln(v_status = 'sent' and v_erro is null, 'depois de enviada, nenhuma atualização volta o status atrás', 'status ' || v_status);

  -- 11) o resultado só pode ser gravado de "na fila" (conferido acima: a mensagem enviada não muda)
  select count(*) into k from public.wa_messages where id = m_envio and status = 'sent';
  rel := rel || pg_temp.ln(k = 1, 'a mensagem enviada continua enviada', 'achou ' || k);

  -- RELATÓRIO (o erro abaixo desfaz TUDO)
  select count(*) filter (where l like 'OK%'), count(*) filter (where l like 'FALHA%')
    into n_ok, n_fail from regexp_split_to_table(rel, E'\n') l;
  raise exception E'RELATORIO-ENVIO\n=== % ok | % FALHAS ===\n\n%', n_ok, n_fail, rel;
end
$teste$;
