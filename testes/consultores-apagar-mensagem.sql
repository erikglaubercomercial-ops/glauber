-- Teste da migração 183 (rode no SQL Editor; termina com um erro de propósito para desfazer tudo: o resultado vem na mensagem).
-- Esperado: sem_login; outro_consultor=sem_permissao; cliente=mensagem_do_cliente; fila=enviando_agora; dono_apagou=true; previa=Mensagem apagada; adm_apagou_de_outro=true; nota_apagada=true; repetir_ok=true
do $$
declare c uuid; adm uuid; con uuid; outro uuid; m1 uuid; m2 uuid; m3 uuid; mq uuid; mn uuid; r text := ''; p text; d1 timestamptz; d2 timestamptz;
begin
  select id into adm from public.profiles where role = 'ADM' limit 1;
  select id into con from public.profiles where role = 'Consultor' limit 1;
  select id into outro from public.profiles where role = 'Consultor' and id <> con limit 1;
  insert into public.wa_conversations (phone, contact_name, is_test, consultor_id) values ('990000000183', 'Teste 183', true, con) returning id into c;
  insert into public.wa_messages (conversation_id, direction, body, status, sent_by) values (c, 'in', 'oi do cliente', 'received', null) returning id into m3;
  insert into public.wa_messages (conversation_id, direction, body, status, sent_by) values (c, 'out', 'enviada pelo consultor', 'sent', con) returning id into m1;
  insert into public.wa_messages (conversation_id, direction, body, status, sent_by, created_at) values (c, 'out', 'enviada pelo ADM', 'sent', adm, now() + interval '1 second') returning id into m2;
  insert into public.wa_messages (conversation_id, direction, body, status, sent_by, created_at) values (c, 'out', 'na fila', 'queued', con, now() + interval '2 seconds') returning id into mq;
  insert into public.wa_messages (conversation_id, direction, body, sent_by) values (c, 'note', 'nota', con) returning id into mn;
  begin perform public.wa_delete_message(m1); r := r || 'ERRO_sem_login;'; exception when others then r := r || 'sem_login=' || sqlerrm || ';'; end;
  perform set_config('request.jwt.claims', json_build_object('sub', con, 'role', 'authenticated')::text, true);
  begin perform public.wa_delete_message(m3); r := r || 'ERRO_cliente;'; exception when others then r := r || 'cliente=' || sqlerrm || ';'; end;
  begin perform public.wa_delete_message(mq); r := r || 'ERRO_fila;'; exception when others then r := r || 'fila=' || sqlerrm || ';'; end;
  begin perform public.wa_delete_message(m2); r := r || 'ERRO_de_outro;'; exception when others then r := r || 'de_outro_consultor=' || sqlerrm || ';'; end;
  perform public.wa_delete_message(m1);
  select deleted_at into d1 from public.wa_messages where id = m1;
  r := r || 'dono_apagou=' || (d1 is not null) || ';';
  perform public.wa_delete_message(mn);
  r := r || 'nota_apagada=' || ((select deleted_at from public.wa_messages where id = mn) is not null) || ';';
  perform public.wa_delete_message(m1);
  r := r || 'repetir_ok=true;';
  update public.wa_messages set status = 'sent' where id = mq;
  perform public.wa_delete_message(mq);
  select preview into p from public.wa_conversations where id = c;
  r := r || 'previa=' || p || ';';
  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
  perform public.wa_delete_message(m2);
  select deleted_at into d2 from public.wa_messages where id = m2;
  r := r || 'adm_apagou_de_outro=' || (d2 is not null) || ';';
  raise exception 'RESULTADO: %', r;
end $$;
