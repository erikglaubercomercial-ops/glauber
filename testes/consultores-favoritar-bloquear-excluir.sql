-- Teste da migração 180 (rode no SQL Editor; termina com um erro de propósito para desfazer tudo: o resultado vem na mensagem).
-- Esperado: saida_livre_ok; bloqueio_recusou(contato_bloqueado); nota_ok; apos_entrada: unread=false deleted_at_nulo=true; desbloqueio_ok; push_msg_patch=true; push_scan_patch=true
do $$
declare c uuid; r text := ''; u boolean; del timestamptz;
begin
  insert into public.wa_conversations (phone, contact_name, is_test) values ('990000000180', 'Teste 180', true) returning id into c;
  insert into public.wa_messages (conversation_id, direction, body) values (c, 'out', 'saída livre');
  r := r || 'saida_livre_ok;';
  update public.wa_conversations set blocked_at = now() where id = c;
  begin insert into public.wa_messages (conversation_id, direction, body) values (c, 'out', 'deve falhar'); r := r || 'ERRO_saiu_bloqueado;';
  exception when others then r := r || 'bloqueio_recusou(' || sqlerrm || ');'; end;
  insert into public.wa_messages (conversation_id, direction, body) values (c, 'note', 'nota passa');
  r := r || 'nota_ok;';
  update public.wa_conversations set unread = true, deleted_at = now() where id = c;
  insert into public.wa_messages (conversation_id, direction, body) values (c, 'in', 'oi');
  select unread, deleted_at into u, del from public.wa_conversations where id = c;
  r := r || 'apos_entrada: unread=' || u || ' deleted_at_nulo=' || (del is null) || ';';
  update public.wa_conversations set blocked_at = null where id = c;
  insert into public.wa_messages (conversation_id, direction, body) values (c, 'out', 'desbloqueado');
  r := r || 'desbloqueio_ok;';
  r := r || 'push_msg_patch=' || (position('blocked_at' in pg_get_functiondef('public.trg_push_msg'::regproc)) > 0) || ';push_scan_patch=' || (position('blocked_at is null' in pg_get_functiondef('public.push_scan'::regproc)) > 0);
  raise exception 'RESULTADO: %', r;
end $$;
