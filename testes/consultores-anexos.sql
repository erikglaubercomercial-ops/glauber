-- ============================================================================
-- TESTE DOS ANEXOS NA CONVERSA (migração 176)
-- Como rodar: cole inteiro no SQL do Supabase (ou execute_sql). Usa linhas inventadas (marca ZZ-TESTE-ANEXOS) e
-- termina com RAISE EXCEPTION de propósito: tudo é desfeito e o relatório volta como erro "RELATORIO-ANEXOS".
-- Sem e-mails, telefones reais nem IDs fixos: os usuários são escolhidos pela função.
-- ============================================================================
do $teste$
declare
  marca constant text := 'ZZ-TESTE-ANEXOS';
  c1 uuid; c2 uuid; sup uuid;
  cv1 uuid := gen_random_uuid(); cv2 uuid := gen_random_uuid(); cv_velha uuid := gen_random_uuid();
  rel text := ''; s text; k bigint; r record; p text;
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
    select concat(case when coalesce(p_ok, false) then 'OK     ' else 'FALHA  ' end, '| anexos | ', p_msg,
                  case when coalesce(p_ok, false) or coalesce(p_det, '') = '' then '' else '  ->  ' || p_det end, E'\n')
    $b$ $f$;

  select id into c1 from public.profiles where role = 'Consultor' and active and secondary_role is distinct from 'Sócio' order by created_at, id limit 1;
  select id into c2 from public.profiles where role = 'Consultor' and active and secondary_role is distinct from 'Sócio' and id is distinct from c1 order by created_at, id limit 1;
  select id into sup from public.profiles where role in ('Gerente', 'ADM') and active order by (role = 'Gerente') desc, created_at, id limit 1;
  if c1 is null or c2 is null or sup is null then raise exception 'TESTE-ABORTADO: é preciso 2 consultores ativos e 1 gerente ou ADM'; end if;

  insert into public.wa_conversations (id, phone, contact_name, lead_id, consultor_id, is_test, last_inbound_at) values
    (cv1, '5599900000501', marca || ' c1', null, c1, false, now()),
    (cv2, '5599900000502', marca || ' c2', null, c2, false, now()),
    (cv_velha, '5599900000503', marca || ' velha', null, c1, false, now() - interval '30 hours');
  -- arquivos "já enviados" ao Storage (como a API do Storage grava: nome + metadata com tipo e tamanho)
  insert into storage.objects (bucket_id, name, metadata) values
    ('wa-media', cv1 || '/out/ok.jpg',   jsonb_build_object('mimetype', 'image/jpeg', 'size', 1000)),
    ('wa-media', cv1 || '/out/doc.pdf',  jsonb_build_object('mimetype', 'application/pdf', 'size', 2000)),
    ('wa-media', cv1 || '/out/som.ogg',  jsonb_build_object('mimetype', 'audio/ogg', 'size', 3000)),
    ('wa-media', cv1 || '/out/foto.webp', jsonb_build_object('mimetype', 'image/webp', 'size', 1000)),
    ('wa-media', cv1 || '/out/grande.jpg', jsonb_build_object('mimetype', 'image/jpeg', 'size', 6000000)),
    ('wa-media', cv1 || '/out/zip.zip', jsonb_build_object('mimetype', 'application/zip', 'size', 1000)),
    ('wa-media', cv2 || '/out/do-outro.jpg', jsonb_build_object('mimetype', 'image/jpeg', 'size', 1000)),
    ('wa-media', cv_velha || '/out/a.jpg', jsonb_build_object('mimetype', 'image/jpeg', 'size', 1000)),
    ('wa-media', cv1 || '/in/recebido.jpg', jsonb_build_object('mimetype', 'image/jpeg', 'size', 1000));

  -- 1) Storage: quem grava e quem lê
  perform pg_temp.eu(c1, 'authenticated');
  s := pg_temp.try(format('insert into storage.objects (bucket_id, name, metadata) values (%L, %L, %L)', 'wa-media', cv1 || '/out/novo.jpg', '{"mimetype":"image/jpeg","size":10}'));
  rel := rel || pg_temp.ln(s = 'ok:1', 'consultor grava arquivo na pasta de envio da PRÓPRIA conversa', s);
  s := pg_temp.try(format('insert into storage.objects (bucket_id, name, metadata) values (%L, %L, %L)', 'wa-media', cv2 || '/out/invasor.jpg', '{"mimetype":"image/jpeg","size":10}'));
  rel := rel || pg_temp.ln(s like 'erro:42501%', 'consultor NÃO grava na conversa de outro consultor', s);
  s := pg_temp.try(format('insert into storage.objects (bucket_id, name, metadata) values (%L, %L, %L)', 'wa-media', cv1 || '/in/falso.jpg', '{"mimetype":"image/jpeg","size":10}'));
  rel := rel || pg_temp.ln(s like 'erro:42501%', 'ninguém grava na pasta de RECEBIDOS (só a chave de serviço)', s);
  s := pg_temp.try(format('insert into storage.objects (bucket_id, name, metadata) values (%L, %L, %L)', 'wa-media', 'nao-e-uuid/out/x.jpg', '{"mimetype":"image/jpeg","size":10}'));
  rel := rel || pg_temp.ln(s like 'erro:42501%', 'caminho que não começa com uma conversa é recusado', s);
  select count(*) into k from storage.objects where bucket_id = 'wa-media' and name like cv1 || '/%';
  rel := rel || pg_temp.ln(k >= 8, 'consultor LÊ os arquivos da própria conversa (enviados e recebidos)', 'viu ' || k);
  select count(*) into k from storage.objects where bucket_id = 'wa-media' and name like cv2 || '/%';
  rel := rel || pg_temp.ln(k = 0, 'consultor NÃO lê arquivos da conversa de outro consultor', 'viu ' || k);
  perform pg_temp.back();
  perform pg_temp.eu(sup, 'authenticated');
  select count(*) into k from storage.objects where bucket_id = 'wa-media' and name like cv2 || '/%';
  rel := rel || pg_temp.ln(k >= 1, 'gerente/ADM lê os arquivos de qualquer conversa', 'viu ' || k);
  perform pg_temp.back();
  perform pg_temp.eu(null::uuid, 'anon');
  s := pg_temp.try(format('select count(*) from storage.objects where bucket_id = %L and name like %L', 'wa-media', cv1 || '/%'));
  select count(*) into k from storage.objects where bucket_id = 'wa-media' and name like cv1 || '/%';
  rel := rel || pg_temp.ln(k = 0, 'visitante sem login não lê nada da pasta', 'viu ' || k);
  perform pg_temp.back();

  -- 2) enfileirar o envio
  perform pg_temp.eu(c1, 'authenticated');
  s := pg_temp.try(format('select public.wa_enqueue_media(%L, %L, %L, %L)', cv1, cv1 || '/out/ok.jpg', 'foto.jpg', 'olha só'));
  rel := rel || pg_temp.ln(s = 'ok:1', 'consultor enfileira uma imagem com legenda na própria conversa', s);
  s := pg_temp.try(format('select public.wa_enqueue_media(%L, %L, %L, %L)', cv1, cv1 || '/out/doc.pdf', 'Proposta  Irlanda.pdf', ''));
  rel := rel || pg_temp.ln(s = 'ok:1', 'consultor enfileira um PDF', s);
  s := pg_temp.try(format('select public.wa_enqueue_media(%L, %L, %L, %L)', cv1, cv1 || '/out/som.ogg', 'som.ogg', 'legenda que deve sumir'));
  rel := rel || pg_temp.ln(s = 'ok:1', 'consultor enfileira um áudio', s);
  perform pg_temp.back();
  select * into r from public.wa_messages where conversation_id = cv1 and media_path = cv1 || '/out/ok.jpg';
  rel := rel || pg_temp.ln(r.direction = 'out' and r.status = 'queued' and r.msg_type = 'image' and r.body = 'olha só' and r.media_mime = 'image/jpeg' and r.media_name = 'foto.jpg' and r.media_size = 1000 and r.sent_by = c1,
    'a mensagem fica "na fila" com tipo, legenda, nome, tamanho e quem enviou', coalesce(r.msg_type, '-') || '/' || coalesce(r.status, '-'));
  select * into r from public.wa_messages where conversation_id = cv1 and media_path = cv1 || '/out/som.ogg';
  rel := rel || pg_temp.ln(r.msg_type = 'audio' and r.body = '', 'áudio não leva legenda (a Meta não aceita)', coalesce(r.body, '-'));
  select * into r from public.wa_messages where conversation_id = cv1 and media_path = cv1 || '/out/doc.pdf';
  rel := rel || pg_temp.ln(r.msg_type = 'document' and r.media_name = 'Proposta Irlanda.pdf', 'documento guarda o nome (espaços juntos)', coalesce(r.media_name, '-'));
  select preview into p from public.wa_conversations where id = cv1;
  rel := rel || pg_temp.ln(p like '%Proposta%' or p like '%Áudio%', 'a prévia da conversa mostra o anexo', coalesce(p, '-'));

  perform pg_temp.eu(c1, 'authenticated');
  s := pg_temp.try(format('select public.wa_enqueue_media(%L, %L, %L, %L)', cv1, cv1 || '/out/foto.webp', 'foto.webp', ''));
  rel := rel || pg_temp.ln(s like 'erro:P0001:tipo_nao_aceito%', 'WebP não é aceito pela Meta como imagem', s);
  s := pg_temp.try(format('select public.wa_enqueue_media(%L, %L, %L, %L)', cv1, cv1 || '/out/zip.zip', 'a.zip', ''));
  rel := rel || pg_temp.ln(s like 'erro:P0001:tipo_nao_aceito%', 'ZIP não é aceito', s);
  s := pg_temp.try(format('select public.wa_enqueue_media(%L, %L, %L, %L)', cv1, cv1 || '/out/grande.jpg', 'g.jpg', ''));
  rel := rel || pg_temp.ln(s like 'erro:P0001:arquivo_grande%', 'imagem acima de 5 MB é recusada', s);
  s := pg_temp.try(format('select public.wa_enqueue_media(%L, %L, %L, %L)', cv1, cv1 || '/out/nao-existe.jpg', 'x.jpg', ''));
  rel := rel || pg_temp.ln(s like 'erro:P0001:arquivo_inexistente%', 'arquivo que não está no Storage é recusado', s);
  s := pg_temp.try(format('select public.wa_enqueue_media(%L, %L, %L, %L)', cv1, cv1 || '/in/recebido.jpg', 'x.jpg', ''));
  rel := rel || pg_temp.ln(s like 'erro:P0001:arquivo_inexistente%', 'não dá para reenviar um arquivo da pasta de recebidos', s);
  s := pg_temp.try(format('select public.wa_enqueue_media(%L, %L, %L, %L)', cv1, cv2 || '/out/do-outro.jpg', 'x.jpg', ''));
  rel := rel || pg_temp.ln(s like 'erro:P0001:arquivo_inexistente%', 'arquivo de OUTRA conversa não serve nesta', s);
  s := pg_temp.try(format('select public.wa_enqueue_media(%L, %L, %L, %L)', cv1, cv1 || '/out/ok.jpg', 'x.jpg', repeat('a', 1001)));
  rel := rel || pg_temp.ln(s like 'erro:P0001:legenda_longa%', 'legenda acima de 1.000 caracteres é recusada', s);
  s := pg_temp.try(format('select public.wa_enqueue_media(%L, %L, %L, %L)', cv2, cv2 || '/out/do-outro.jpg', 'x.jpg', ''));
  rel := rel || pg_temp.ln(s like 'erro:P0001:sem_acesso%', 'consultor NÃO enfileira na conversa de outro consultor', s);
  s := pg_temp.try(format('select public.wa_enqueue_media(%L, %L, %L, %L)', cv_velha, cv_velha || '/out/a.jpg', 'a.jpg', ''));
  rel := rel || pg_temp.ln(s like 'erro:P0001:fora_da_janela%', 'depois de 24 h sem resposta do cliente o anexo é recusado', s);
  perform pg_temp.back();
  perform pg_temp.eu(null::uuid, 'anon');
  s := pg_temp.try(format('select public.wa_enqueue_media(%L, %L, %L, %L)', cv1, cv1 || '/out/ok.jpg', 'x.jpg', ''));
  rel := rel || pg_temp.ln(s like 'erro:42501%', 'visitante sem login não enfileira', s);
  perform pg_temp.back();

  -- 3) webhook: ligar o arquivo recebido à mensagem
  insert into public.wa_messages (conversation_id, direction, body, msg_type, wa_message_id, status) values (cv1, 'in', '[imagem]', 'image', marca || '-wamid-1', 'received');
  perform pg_temp.eu(c1, 'authenticated');
  s := pg_temp.try(format('select public.wa_attach_media(%L, %L, %L, %L, 10)', marca || '-wamid-1', cv1 || '/in/recebido.jpg', 'image/jpeg', 'recebido.jpg'));
  rel := rel || pg_temp.ln(s like 'erro:42501%', 'usuário logado NÃO executa wa_attach_media (só a chave de serviço)', s);
  perform pg_temp.back();
  s := pg_temp.try(format('select public.wa_attach_media(%L, %L, %L, %L, 10)', marca || '-wamid-1', cv1 || '/in/recebido.jpg', 'image/jpeg', 'recebido.jpg'));
  select media_path into p from public.wa_messages where wa_message_id = marca || '-wamid-1';
  rel := rel || pg_temp.ln(p = cv1 || '/in/recebido.jpg', 'a chave de serviço liga o arquivo à mensagem recebida', coalesce(p, '-'));
  perform public.wa_attach_media(marca || '-wamid-1', 'outro/caminho', 'image/png', 'x', 1);
  select media_path into p from public.wa_messages where wa_message_id = marca || '-wamid-1';
  rel := rel || pg_temp.ln(p = cv1 || '/in/recebido.jpg', 'uma segunda ligação não troca o arquivo já ligado', coalesce(p, '-'));

  select count(*) filter (where l like 'OK%'), count(*) filter (where l like 'FALHA%')
    into n_ok, n_fail from regexp_split_to_table(rel, E'\n') l;
  raise exception E'RELATORIO-ANEXOS\n=== % ok | % FALHAS ===\n\n%', n_ok, n_fail, rel;
end
$teste$;
