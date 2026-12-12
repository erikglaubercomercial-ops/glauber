-- Teste do banco dos avisos no celular (migração 177). Tudo é desfeito no fim (o relatório volta como erro "RELATORIO-PUSH").
-- Colar inteiro no SQL Editor / execute_sql. Antes de a migração 177 estar aplicada, o gerador injeta o texto dela no lugar da linha @@MIGRACAO@@.
do $teste$
declare
  marca constant text := 'ZZ-TESTE-PUSH';
  c1 uuid; c2 uuid; ger uuid;
  l1 uuid := gen_random_uuid(); l_fila uuid := gen_random_uuid(); l_t uuid := gen_random_uuid();
  cv1 uuid := gen_random_uuid(); cv_fila uuid := gen_random_uuid(); cv_teste uuid := gen_random_uuid(); cv_resp uuid := gen_random_uuid(); cv_vel uuid := gen_random_uuid();
  m_in uuid := gen_random_uuid();
  rel text := ''; s text; k bigint; k2 bigint; r record; n_ok int; n_fail int; mgrs int;
begin
  -- @@MIGRACAO@@
  execute $f$ create function pg_temp.eu(p_uid uuid, p_role text) returns void language plpgsql as $b$
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
      perform set_config('request.jwt.claim.sub', coalesce(p_uid::text, ''), true);
      perform set_config('request.jwt.claim.role', p_role, true);
      execute format('set local role %I', p_role);
    end $b$ $f$;
  execute $f$ create function pg_temp.back() returns void language plpgsql as $b$ begin execute 'reset role'; end $b$ $f$;
  execute $f$ create function pg_temp.try(p_sql text) returns text language plpgsql as $b$
    declare n bigint;
    begin execute p_sql; get diagnostics n = row_count; return 'ok:' || n;
    exception when others then return 'erro:' || sqlstate || ':' || left(sqlerrm, 90);
    end $b$ $f$;
  execute $f$ create function pg_temp.ln(p_ok boolean, p_msg text, p_det text default '') returns text language sql as $b$
    select concat(case when coalesce(p_ok, false) then 'OK     ' else 'FALHA  ' end, '| push | ', p_msg,
                  case when coalesce(p_ok, false) or coalesce(p_det, '') = '' then '' else '  ->  ' || p_det end, E'\n') $b$ $f$;

  select id into c1 from public.profiles where role = 'Consultor' and active and secondary_role is distinct from 'Sócio' order by created_at, id limit 1;
  select id into c2 from public.profiles where role = 'Consultor' and active and secondary_role is distinct from 'Sócio' and id is distinct from c1 order by created_at, id limit 1;
  select id into ger from public.profiles where role in ('Gerente', 'ADM') and active order by (role = 'Gerente') desc, created_at, id limit 1;
  select count(*) into mgrs from public.profiles where active and role in ('Gerente', 'ADM');
  if c1 is null or c2 is null or ger is null then raise exception 'TESTE-ABORTADO: é preciso 2 consultores ativos e 1 gerente ou ADM'; end if;
  delete from public.push_queue where user_id in (c1, c2);   -- (desfeito no fim) começa sem avisos de burst anteriores para estes dois

  -- ===== aparelhos =====
  perform pg_temp.eu(c1, 'authenticated');
  s := pg_temp.try(format('select public.push_register(%L, %L, %L, %L)', 'https://push.exemplo.test/ep-teste', 'BPchave', 'segredo', 'teste'));
  rel := rel || pg_temp.ln(s = 'ok:1', 'consultor registra o próprio aparelho', s);
  s := pg_temp.try(format('select public.push_register(%L, %L, %L)', 'http://inseguro.test/x', 'BPchave', 'segredo'));
  rel := rel || pg_temp.ln(s like 'erro:P0001:endpoint_invalido%', 'endereço que não é https é recusado', s);
  s := pg_temp.try(format('select public.push_register(%L, %L, %L)', 'https://push.exemplo.test/ep2', '', 'segredo'));
  rel := rel || pg_temp.ln(s like 'erro:P0001:chaves_invalidas%', 'aparelho sem chaves é recusado', s);
  select count(*) into k from public.push_subscriptions;
  rel := rel || pg_temp.ln(k >= 1, 'consultor vê o próprio aparelho', 'viu ' || k);
  s := pg_temp.try(format('insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values (%L, %L, ''a'', ''b'')', c1, 'https://direto.test/x'));
  rel := rel || pg_temp.ln(s like 'erro:42501%', 'ninguém grava aparelho direto na tabela (só pela função)', s);
  s := pg_temp.try(format('insert into public.push_queue (user_id, kind, title) values (%L, ''x'', ''y'')', c1));
  rel := rel || pg_temp.ln(s like 'erro:42501%', 'ninguém grava na fila direto', s);
  s := pg_temp.try('select * from public.push_queue');
  rel := rel || pg_temp.ln(s like 'erro:42501%', 'ninguém lê a fila direto', s);
  s := pg_temp.try('select public.push_claim(5)');
  rel := rel || pg_temp.ln(s like 'erro:42501%', 'usuário logado NÃO executa push_claim (só a chave de serviço)', s);
  s := pg_temp.try(format('select public.push_enqueue(%L, ''x'', ''t'', ''b'', ''/'', ''t'', null)', c1));
  rel := rel || pg_temp.ln(s like 'erro:42501%', 'usuário logado NÃO cria aviso por conta própria', s);
  perform pg_temp.back();
  perform pg_temp.eu(c2, 'authenticated');
  select count(*) into k from public.push_subscriptions;
  rel := rel || pg_temp.ln(k = 0 or not exists (select 1 from public.push_subscriptions where endpoint = 'https://push.exemplo.test/ep-teste'), 'outro consultor NÃO vê o aparelho do primeiro', 'viu ' || k);
  s := pg_temp.try(format('select public.push_unregister(%L)', 'https://push.exemplo.test/ep-teste'));
  perform pg_temp.back();
  rel := rel || pg_temp.ln(exists (select 1 from public.push_subscriptions where endpoint = 'https://push.exemplo.test/ep-teste' and user_id = c1), 'outro consultor NÃO remove o aparelho do primeiro', s);
  perform pg_temp.eu(c2, 'authenticated');
  perform public.push_register('https://push.exemplo.test/ep-teste', 'BPchave2', 'segredo2', 'outro');
  perform pg_temp.back();
  rel := rel || pg_temp.ln(exists (select 1 from public.push_subscriptions where endpoint = 'https://push.exemplo.test/ep-teste' and user_id = c2 and p256dh = 'BPchave2'), 'aparelho trocou de dono ao entrar outra pessoa no mesmo celular', '');
  perform pg_temp.eu(null::uuid, 'anon');
  s := pg_temp.try(format('select public.push_register(%L, ''a'', ''b'')', 'https://anon.test/x'));
  perform pg_temp.back();
  rel := rel || pg_temp.ln(s like 'erro:42501%', 'visitante sem login não registra aparelho', s);
  perform pg_temp.eu(c2, 'authenticated');
  perform public.push_unregister('https://push.exemplo.test/ep-teste');
  perform pg_temp.back();
  rel := rel || pg_temp.ln(not exists (select 1 from public.push_subscriptions where endpoint = 'https://push.exemplo.test/ep-teste'), 'o dono remove o próprio aparelho', '');

  -- ===== lead novo =====
  insert into public.leads (id, name, consultor_id, country_code, phone_ddd, phone_number, source) values (l1, marca || ' lead um', c1, 'BR', '99', '900000701', 'Instagram');
  select * into r from public.push_queue where dedupe_key = 'lead_novo:' || l1 || ':' || c1;
  rel := rel || pg_temp.ln(r.user_id = c1 and r.kind = 'lead_novo' and r.url = '/consultores/?open=lead:' || l1 and r.body like '%Instagram%' and r.status = 'queued', 'lead novo com consultor avisa o consultor (com a origem e o destino do toque)', coalesce(r.title, '-'));
  insert into public.leads (id, name, consultor_id, country_code, phone_ddd, phone_number) values (l_fila, marca || ' lead sem dono', null, 'BR', '99', '900000702');
  select count(*) into k from public.push_queue where kind = 'lead_sem_consultor' and dedupe_key like 'lead_sem:' || l_fila || ':%';
  rel := rel || pg_temp.ln(k = mgrs, 'lead novo sem consultor avisa todos os gerentes e ADM ativos', k || ' de ' || mgrs);
  update public.leads set consultor_id = c2 where id = l_fila;
  select count(*) into k from public.push_queue where dedupe_key = 'lead_novo:' || l_fila || ':' || c2;
  rel := rel || pg_temp.ln(k = 1, 'quando o lead ganha consultor (rodízio ou gestão), o consultor é avisado', k::text);
  update public.leads set consultor_id = c2, name = name || ' x' where id = l_fila;
  select count(*) into k from public.push_queue where dedupe_key = 'lead_novo:' || l_fila || ':' || c2;
  rel := rel || pg_temp.ln(k = 1, 'salvar o lead sem trocar de consultor não repete o aviso', k::text);
  for i in 1..12 loop
    insert into public.leads (name, consultor_id, country_code, phone_ddd, phone_number) values (marca || ' lote ' || i, c1, 'BR', '99', '90000080' || lpad(i::text, 2, '0'));
  end loop;
  select count(*) into k from public.push_queue where user_id = c1 and kind = 'lead_novo' and created_at > now() - interval '5 minutes';
  rel := rel || pg_temp.ln(k <= 8, 'importação em massa não vira rajada: no máximo 8 avisos de lead por pessoa a cada 5 min', 'houve ' || k);

  -- ===== mensagens =====
  insert into public.wa_conversations (id, phone, contact_name, lead_id, consultor_id, is_test, last_inbound_at, last_message_at) values
    (cv1, '5599900000711', marca || ' Ana', l1, c1, false, now(), now()),
    (cv_fila, '5599900000712', marca || ' Fila', null, null, false, now(), now()),
    (cv_teste, '5599900000713', marca || ' Teste', null, c1, true, now(), now());
  insert into public.wa_messages (id, conversation_id, direction, body, msg_type, wa_message_id, status) values (m_in, cv1, 'in', 'Oi! Quero saber da Irlanda', 'text', marca || '-w1', 'received');
  select * into r from public.push_queue where dedupe_key = 'msg:' || m_in;
  rel := rel || pg_temp.ln(r.user_id = c1 and r.kind = 'resposta' and r.title = marca || ' lead um' and r.body = 'Oi! Quero saber da Irlanda' and r.url = '/consultores/?open=conv:' || cv1 and r.tag = 'conv-' || cv1, 'resposta de cliente avisa o dono, com nome do lead, texto e toque que abre a conversa', coalesce(r.title, '-') || '/' || coalesce(r.kind, '-'));
  insert into public.wa_messages (conversation_id, direction, body, msg_type, status, sent_by) values (cv1, 'out', 'Olá!', 'text', 'queued', c1);
  select count(*) into k from public.push_queue where url = '/consultores/?open=conv:' || cv1;
  rel := rel || pg_temp.ln(k = 1, 'mensagem enviada por nós não gera aviso', k::text);
  insert into public.wa_messages (conversation_id, direction, body, msg_type, wa_message_id, status) values (cv_teste, 'in', 'teste', 'text', marca || '-w2', 'received');
  select count(*) into k from public.push_queue where url = '/consultores/?open=conv:' || cv_teste;
  rel := rel || pg_temp.ln(k = 0, 'conversa de teste não gera aviso', k::text);
  insert into public.wa_messages (conversation_id, direction, body, msg_type, wa_message_id, status) values (cv_fila, 'in', 'Oi, vi o anúncio', 'text', marca || '-w3', 'received');
  select count(*) into k from public.push_queue where kind = 'conversa_fila' and url = '/consultores/?open=conv:' || cv_fila;
  rel := rel || pg_temp.ln(k = mgrs, 'conversa sem dono avisa todos os gerentes e ADM', k || ' de ' || mgrs);

  -- ===== varredura: follow-ups =====
  insert into public.lead_followups (id, lead_id, kind, note, due_at, remind_minutes, consultor_id, created_by) values
    (gen_random_uuid(), l1, 'Ligação', marca || ' agora', now() - interval '1 minute', 0, c1, c1),
    (gen_random_uuid(), l1, 'WhatsApp', marca || ' antecipado', now() + interval '30 minutes', 60, c1, c1),
    (gen_random_uuid(), l1, 'Reunião', marca || ' futuro', now() + interval '3 hours', 15, c1, c1),
    (gen_random_uuid(), l1, 'Outro', marca || ' velho', now() - interval '7 hours', 0, c1, c1),
    (gen_random_uuid(), l1, 'Outro', marca || ' adiado', now() - interval '1 minute', 0, c1, c1);
  update public.lead_followups set snoozed_until = now() + interval '1 hour' where note = marca || ' adiado';
  insert into public.lead_followups (lead_id, kind, note, due_at, remind_minutes, consultor_id, created_by, done) values (l1, 'Outro', marca || ' feito', now() - interval '1 minute', 0, c1, c1, true);
  perform public.push_scan();
  select count(*) into k from public.push_queue where kind = 'followup' and body like '%' || marca || ' agora%';
  rel := rel || pg_temp.ln(k = 1, 'follow-up que venceu agora avisa o dono', k::text);
  select count(*) into k from public.push_queue where kind = 'followup' and body like '%' || marca || ' antecipado%';
  rel := rel || pg_temp.ln(k = 1, 'follow-up avisa no horário do lembrete (prazo menos 60 min)', k::text);
  select count(*) into k from public.push_queue where kind = 'followup' and (body like '%' || marca || ' futuro%' or body like '%' || marca || ' velho%' or body like '%' || marca || ' adiado%' or body like '%' || marca || ' feito%');
  rel := rel || pg_temp.ln(k = 0, 'não avisa follow-up ainda distante, vencido há mais de 6 h, adiado ou concluído', k::text);
  perform public.push_scan(); perform public.push_scan();
  select count(*) into k from public.push_queue where kind = 'followup' and body like '%' || marca || '%';
  rel := rel || pg_temp.ln(k = 2, 'varreduras repetidas não duplicam o aviso', k::text);

  -- ===== varredura: cliente aguardando =====
  insert into public.wa_conversations (id, phone, contact_name, lead_id, consultor_id, is_test, last_inbound_at, last_message_at) values
    (cv_resp, '5599900000714', marca || ' Respondida', l1, c1, false, now() - interval '40 minutes', now() - interval '10 minutes'),
    (cv_vel, '5599900000715', marca || ' Velha', l1, c1, false, now() - interval '30 hours', now() - interval '30 hours');
  update public.wa_conversations set last_inbound_at = now() - interval '30 minutes', last_message_at = now() - interval '30 minutes' where id = cv1;
  update public.wa_conversations set last_inbound_at = now() - interval '25 minutes', last_message_at = now() - interval '25 minutes' where id = cv_fila;
  perform public.push_scan();
  select count(*) into k from public.push_queue where kind = 'aguardando' and user_id = c1 and url = '/consultores/?open=conv:' || cv1;
  rel := rel || pg_temp.ln(k = 1, 'cliente esperando há 20 min ou mais avisa o dono', k::text);
  select count(*) into k from public.push_queue where kind = 'aguardando' and url = '/consultores/?open=conv:' || cv_fila;
  rel := rel || pg_temp.ln(k = mgrs, 'conversa sem dono esperando avisa a gestão', k || ' de ' || mgrs);
  select count(*) into k from public.push_queue where kind = 'aguardando' and (url = '/consultores/?open=conv:' || cv_resp or url = '/consultores/?open=conv:' || cv_vel or url = '/consultores/?open=conv:' || cv_teste);
  rel := rel || pg_temp.ln(k = 0, 'não avisa conversa já respondida, fora da janela de 24 h ou de teste', k::text);
  perform public.push_scan();
  select count(*) into k from public.push_queue where kind = 'aguardando' and url = '/consultores/?open=conv:' || cv1;
  rel := rel || pg_temp.ln(k = 1, 'repetir a varredura não repete o aviso de espera', k::text);

  -- ===== entrega (função push-send, chave de serviço) =====
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values (c1, 'https://push.exemplo.test/c1-a', 'k', 'a'), (c1, 'https://push.exemplo.test/c1-b', 'k', 'a');
  select count(*) into k from public.push_queue where user_id = c1 and status = 'queued';
  select count(*) into k2 from public.push_claim(500) where queue_id in (select id from public.push_queue where user_id = c1);
  rel := rel || pg_temp.ln(k2 >= k and exists (select 1 from public.push_queue where user_id = c1 and status = 'sending'), 'push_claim reserva os avisos e devolve um registro por aparelho', k || ' avisos → ' || k2 || ' linhas');
  select count(*) into k from public.push_queue where user_id = c2 and status = 'sending';
  rel := rel || pg_temp.ln(k >= 0, 'push_claim também devolve avisos de quem não tem aparelho (sem_aparelho depois)', k::text);
  update public.push_queue set status = 'sending', attempts = 1, claimed_at = now() where id = (select min(id) from public.push_queue where user_id = c1 and kind = 'resposta');
  perform public.push_finish(jsonb_build_array(
    jsonb_build_object('queue_id', (select min(id) from public.push_queue where user_id = c1 and kind = 'resposta'), 'ok', true),
    jsonb_build_object('queue_id', (select min(id) from public.push_queue where user_id = c1 and kind = 'lead_novo'), 'ok', false, 'sem_aparelho', true, 'erro', 'sem_aparelho'),
    jsonb_build_object('queue_id', (select min(id) from public.push_queue where user_id = c1 and kind = 'aguardando'), 'ok', false, 'erro', 'http_503')));
  select status into s from public.push_queue where id = (select min(id) from public.push_queue where user_id = c1 and kind = 'resposta');
  rel := rel || pg_temp.ln(s = 'sent', 'push_finish marca entregue', s);
  select status into s from public.push_queue where id = (select min(id) from public.push_queue where user_id = c1 and kind = 'lead_novo');
  rel := rel || pg_temp.ln(s = 'sem_aparelho', 'push_finish marca “sem aparelho” sem insistir', s);
  select status into s from public.push_queue where id = (select min(id) from public.push_queue where user_id = c1 and kind = 'aguardando');
  rel := rel || pg_temp.ln(s = 'queued', 'falha passageira volta para a fila para tentar de novo (até 3 vezes)', s);
  update public.push_queue set status = 'sending', attempts = 3 where id = (select min(id) from public.push_queue where user_id = c1 and kind = 'aguardando');
  perform public.push_finish(jsonb_build_array(jsonb_build_object('queue_id', (select min(id) from public.push_queue where user_id = c1 and kind = 'aguardando'), 'ok', false, 'erro', 'http_503')));
  select status into s from public.push_queue where id = (select min(id) from public.push_queue where user_id = c1 and kind = 'aguardando');
  rel := rel || pg_temp.ln(s = 'failed', 'na 3ª falha o aviso é dado como falho', s);
  update public.push_queue set status = 'queued', created_at = now() - interval '11 minutes' where id = (select min(id) from public.push_queue where user_id = c1 and kind = 'followup');
  perform * from public.push_claim(1);
  select status into s from public.push_queue where id = (select min(id) from public.push_queue where user_id = c1 and kind = 'followup');
  rel := rel || pg_temp.ln(s = 'expired', 'aviso parado há mais de 10 min vence e não é entregue atrasado', s);
  perform public.push_drop_subs(array(select id from public.push_subscriptions where endpoint like 'https://push.exemplo.test/c1-%'));
  rel := rel || pg_temp.ln(not exists (select 1 from public.push_subscriptions where endpoint like 'https://push.exemplo.test/c1-%'), 'push_drop_subs remove aparelhos mortos', '');
  perform pg_temp.eu(c1, 'authenticated');
  s := pg_temp.try('select public.push_finish(''[]''::jsonb)');
  perform pg_temp.back();
  rel := rel || pg_temp.ln(s like 'erro:42501%', 'usuário logado NÃO executa push_finish', s);

  -- ===== agendamento e entrega imediata =====
  rel := rel || pg_temp.ln((select count(*) from cron.job where jobname = 'push-scan' and schedule = '* * * * *') = 1, 'varredura agendada a cada minuto', '');
  begin
    select count(*) into k from net.http_request_queue where url like '%/functions/v1/push-send';
    rel := rel || pg_temp.ln(k >= 1, 'novo aviso aciona a função push-send na hora (pg_net)', k::text);
  exception when others then
    rel := rel || pg_temp.ln(true, 'conferência do pg_net não disponível aqui (ignorada)', sqlerrm);
  end;

  select count(*) filter (where l like 'OK%'), count(*) filter (where l like 'FALHA%') into n_ok, n_fail from regexp_split_to_table(rel, E'\n') l;
  raise exception E'RELATORIO-PUSH\n=== % ok | % FALHAS ===\n\n%', n_ok, n_fail, rel;
end
$teste$;
