-- ============================================================================
-- TESTE DE PERMISSÕES — app dos consultores (/consultores) e módulo WhatsApp do CRM
--
-- O QUE FAZ
--   Finge ser cada tipo de usuário (consultor, gerente, sócio, ADM, influencer, MKT, logado sem perfil e visitante
--   sem login) e confere o que cada um ENXERGA e o que consegue GRAVAR em conversas, mensagens, leads, negócios,
--   follow-ups, anotações, respostas rápidas, perfis, permissões e tabelas de dinheiro.
--
-- COMO RODAR
--   Cole tudo no SQL Editor do Supabase e execute (ou rode pelo MCP execute_sql). Pode rodar sempre que mudar uma
--   política, uma função do WhatsApp ou as permissões por função.
--
-- É SEGURO RODAR EM PRODUÇÃO
--   • usa só linhas inventadas (todas marcadas "ZZ-TESTE-PERMISSOES");
--   • escolhe usuários reais apenas para "fingir" a função deles (nada é alterado neles);
--   • no fim SEMPRE levanta um erro com o relatório, o que DESFAZ TUDO (nada fica gravado).
--   Por isso o resultado aparece como uma mensagem de ERRO que começa com "RELATORIO-PERMISSOES": é o relatório.
--
-- COMO LER O RELATÓRIO
--   OK      = como deveria ser.
--   FALHA   = bug de segurança ou regressão: corrigir antes de seguir.
--   LACUNA  = o README do app pede e o banco ainda não faz (informativo; vira OK quando for implementado).
--   PULADO  = faltou usuário ou dado para testar aquele ponto.
--
-- Sem e-mails nem IDs fixos: os usuários são escolhidos pela função (Consultor, Gerente, Sócio, ADM, ...).
-- ============================================================================
do $teste$
declare
  marca constant text := 'ZZ-TESTE-PERMISSOES';
  c1 uuid; c2 uuid; ger uuid; socio uuid; adm uuid; inf uuid; mkt uuid;
  ghost uuid := gen_random_uuid();                         -- logado, mas sem linha em profiles (ex.: aluno)
  l1 uuid := gen_random_uuid();  l2 uuid := gen_random_uuid();  lx uuid := gen_random_uuid();
  cv_a uuid := gen_random_uuid(); cv_b uuid := gen_random_uuid(); cv_q uuid := gen_random_uuid();
  cv_l1 uuid := gen_random_uuid(); cv_l2 uuid := gen_random_uuid(); cv_q2 uuid := gen_random_uuid();
  qr_t uuid := gen_random_uuid(); qr_1 uuid := gen_random_uuid(); qr_2 uuid := gen_random_uuid();
  fu1 uuid := gen_random_uuid();  fu2 uuid := gen_random_uuid();
  nt1 uuid := gen_random_uuid();  nt2 uuid := gen_random_uuid();
  conv_ids uuid[]; conv_lbl text[] := array['A','B','Q','L1','L2','Q2'];
  lead_ids uuid[]; lead_lbl text[] := array['L1','L2','LX'];
  fu_ids uuid[];   fu_lbl   text[] := array['F1','F2'];
  nt_ids uuid[];   nt_lbl   text[] := array['N1','N2'];
  qr_ids uuid[];   qr_lbl   text[] := array['T','P1','P2'];
  rel text := '';
  r record; s text; k bigint; lid uuid; fin_total bigint;
  n_ok int; n_fail int; n_gap int; n_skip int;
  fin_all   constant text := 'select (select count(*) from public.receivables) + (select count(*) from public.expenses) + (select count(*) from public.influencer_commissions) + (select count(*) from public.sale_splits) + (select count(*) from public.commissions)';
  fin_other constant text := 'select (select count(*) from public.receivables) + (select count(*) from public.expenses) + (select count(*) from public.influencer_commissions) + (select count(*) from public.sale_splits) + (select count(*) from public.commissions where consultor_id is distinct from auth.uid())';
begin
  -- ---------------------------------------------------------------- ajudantes (somem junto com a transação)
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
  execute $f$ create function pg_temp.cnt(p_sql text) returns bigint language plpgsql as $b$
    declare n bigint;
    begin execute p_sql into n; return n; exception when others then return -1; end $b$ $f$;
  execute $f$ create function pg_temp.vis(p_table text, p_col text, p_ids uuid[], p_lbl text[]) returns text language plpgsql as $b$
    declare s text;
    begin
      execute format('select coalesce(string_agg(distinct l.lbl, '','' order by l.lbl), '''') from unnest(%L::uuid[], %L::text[]) as l(id, lbl) join %s t on t.%I = l.id', p_ids, p_lbl, p_table, p_col) into s;
      return s;
    exception when insufficient_privilege then return '';
              when others then return 'ERRO:' || sqlstate;
    end $b$ $f$;
  execute $f$ create function pg_temp.ln(p_kind text, p_ok boolean, p_area text, p_msg text, p_det text default '') returns text language sql as $b$
    select concat(case when coalesce(p_ok, false) then 'OK     ' when p_kind = 'lacuna' then 'LACUNA ' else 'FALHA  ' end,
                  '| ', p_area, ' | ', p_msg,
                  case when coalesce(p_ok, false) or coalesce(p_det, '') = '' then '' else '  ->  ' || p_det end, E'\n')
    $b$ $f$;

  -- ---------------------------------------------------------------- usuários reais, escolhidos pela função
  select id into c1 from public.profiles where role = 'Consultor' and active and secondary_role is distinct from 'Sócio' order by created_at, id limit 1;
  select id into c2 from public.profiles where role = 'Consultor' and active and secondary_role is distinct from 'Sócio' and id is distinct from c1 order by created_at, id limit 1;
  select id into ger   from public.profiles where role = 'Gerente' and active and secondary_role is null order by created_at, id limit 1;
  select id into socio from public.profiles where role = 'Gerente' and active and secondary_role = 'Sócio' order by created_at, id limit 1;
  select id into adm   from public.profiles where role = 'ADM' and active order by created_at, id limit 1;
  select id into inf   from public.profiles where role = 'Influencer' and active order by created_at, id limit 1;
  select id into mkt   from public.profiles where role = 'MKT' and active order by created_at, id limit 1;
  if c1 is null or c2 is null then raise exception 'TESTE-ABORTADO: é preciso ter 2 consultores ativos para comparar um com o outro'; end if;
  rel := rel || format(E'USUÁRIOS USADOS (só a função, nunca nome nem e-mail): 2 consultores%s%s%s%s%s%s\n\n',
    case when ger is not null then ', gerente' else ', (sem gerente puro)' end,
    case when socio is not null then ', gerente+sócio' else ', (sem sócio)' end,
    case when adm is not null then ', ADM' else ', (sem ADM)' end,
    case when inf is not null then ', influencer' else ', (sem influencer)' end,
    case when mkt is not null then ', MKT' else ', (sem MKT)' end,
    ', logado sem perfil, visitante sem login');

  -- ---------------------------------------------------------------- linhas inventadas (feitas como dono do banco)
  insert into public.leads (id, name, phone, country_code, phone_ddd, phone_number, category, source, status, consultor_id) values
    (l1, marca || ' lead 1', '(00) 90000001', 'BR', '00', '90000001', 'Outro', 'Outro', 'Novo', c1),
    (l2, marca || ' lead 2', '(00) 90000002', 'BR', '00', '90000002', 'Outro', 'Outro', 'Novo', c2),
    (lx, marca || ' lead X', '(00) 90000003', 'BR', '00', '90000003', 'Outro', 'Outro', 'Novo', c1);
  insert into public.wa_conversations (id, phone, contact_name, lead_id, consultor_id, is_test, unread, preview, last_message_at, last_inbound_at) values
    (cv_a,  '90000000011', marca || ' A',  null, c1,   true,  true,  'a',  now(), now()),
    (cv_b,  '90000000012', marca || ' B',  null, c2,   true,  true,  'b',  now(), now()),
    (cv_q,  '90000000013', marca || ' fila', null, null, true,  true,  'q',  now(), now()),
    (cv_l1, '90000000014', marca || ' L1', l1,   null, true,  false, 'l1', now(), now()),
    (cv_l2, '90000000015', marca || ' L2', l2,   null, true,  false, 'l2', now(), now()),
    (cv_q2, '550090000999', marca || ' fila real', null, null, false, true, 'q2', now(), now());
  insert into public.wa_messages (conversation_id, direction, body, msg_type, status)
    select id, 'in', marca || ' ' || id::text, 'text', 'received' from public.wa_conversations where contact_name like marca || '%';
  insert into public.wa_quick_replies (id, owner_id, category, title, body) values
    (qr_t, null, 'Geral', marca || ' equipe', marca),
    (qr_1, c1,   'Geral', marca || ' do c1',  marca),
    (qr_2, c2,   'Geral', marca || ' do c2',  marca);
  insert into public.lead_followups (id, lead_id, kind, note, due_at, consultor_id, created_by) values
    (fu1, l1, 'Ligação', marca, now() + interval '1 hour', c1, c1),
    (fu2, l2, 'Ligação', marca, now() + interval '1 hour', c2, c2);
  insert into public.lead_notes (id, lead_id, author_id, author_name, body) values
    (nt1, l1, c1, marca, marca), (nt2, l2, c2, marca, marca);
  conv_ids := array[cv_a, cv_b, cv_q, cv_l1, cv_l2, cv_q2];
  lead_ids := array[l1, l2, lx];  fu_ids := array[fu1, fu2];  nt_ids := array[nt1, nt2];  qr_ids := array[qr_t, qr_1, qr_2];
  fin_total := pg_temp.cnt(fin_all);

  -- ================================================================ 1) ESTRUTURA (como dono do banco)
  rel := rel || pg_temp.ln('exigido',
    not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                 where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
                   and c.relname in ('wa_conversations','wa_messages','wa_quick_replies','wa_settings','lead_followups','lead_notes','leads','deals','profiles','role_permissions','api_keys')),
    'estrutura', 'segurança por linha (RLS) ligada nas tabelas do WhatsApp, leads, negócios, perfis e permissões');
  rel := rel || pg_temp.ln('exigido',
    (select count(*) from pg_policies where schemaname = 'public' and tablename in ('wa_conversations','wa_messages') and cmd <> 'SELECT') = 0,
    'estrutura', 'conversas e mensagens só mudam por funções do banco (nenhuma política de gravação direta nas tabelas)');
  rel := rel || pg_temp.ln('exigido',
    not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
                 and p.proname in ('wa_assign','wa_add_note','wa_mark_read','wa_delete_tests','wa_simulate_inbound') and has_function_privilege('anon', p.oid, 'execute')),
    'estrutura', 'visitante sem login não executa nenhuma função do WhatsApp');
  rel := rel || pg_temp.ln('exigido',
    not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
                 and p.proname in ('wa_ingest_message','wa_ingest_status','wa_match_lead')
                 and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))),
    'estrutura', 'entrada de mensagens do WhatsApp (ingest/match) só para o servidor, nunca para usuário logado');

  -- ================================================================ 2) QUEM ENXERGA O QUÊ (estado inicial)
  for r in
    select * from (values
      ('consultor 1',  c1,    'authenticated', 'A,L1',            'L1,LX',    'F1',    'N1',    'P1,T'),
      ('consultor 2',  c2,    'authenticated', 'B,L2',            'L2',       'F2',    'N2',    'P2,T'),
      ('gerente',      ger,   'authenticated', 'A,B,L1,L2,Q,Q2',  'L1,L2,LX', 'F1,F2', 'N1,N2', 'T'),
      ('ADM',          adm,   'authenticated', 'A,B,L1,L2,Q,Q2',  'L1,L2,LX', 'F1,F2', 'N1,N2', 'T'),
      ('sócio',        socio, 'authenticated', 'A,B,L1,L2,Q,Q2',  'L1,L2,LX', 'F1,F2', 'N1,N2', 'P1,P2,T'),
      ('influencer',   inf,   'authenticated', '',                 '',         '',      '',      ''),
      ('MKT',          mkt,   'authenticated', '',                 null,       null,    null,    ''),
      ('logado sem perfil (ex.: aluno)', ghost, 'authenticated', '', '',       '',      '',      ''),
      ('visitante sem login', null::uuid, 'anon', '',              '',         '',      '',      '')
    ) v(quem, uid, papel, e_conv, e_lead, e_fu, e_nota, e_qr)
  loop
    if r.uid is null and r.papel = 'authenticated' then
      rel := rel || 'PULADO | visibilidade | ' || r.quem || ': não há usuário ativo dessa função para testar' || E'\n';
      continue;
    end if;
    perform pg_temp.eu(r.uid, r.papel);
    s := pg_temp.vis('public.wa_conversations', 'id', conv_ids, conv_lbl);
    rel := rel || pg_temp.ln('exigido', s = r.e_conv, 'visibilidade', r.quem || ' vê as conversas [' || r.e_conv || ']', 'viu [' || s || ']');
    s := pg_temp.vis('public.wa_messages', 'conversation_id', conv_ids, conv_lbl);
    rel := rel || pg_temp.ln('exigido', s = r.e_conv, 'visibilidade', r.quem || ' vê as mensagens das conversas [' || r.e_conv || ']', 'viu [' || s || ']');
    if r.e_lead is not null then
      s := pg_temp.vis('public.leads', 'id', lead_ids, lead_lbl);
      rel := rel || pg_temp.ln('exigido', s = r.e_lead, 'visibilidade', r.quem || ' vê os leads [' || r.e_lead || ']', 'viu [' || s || ']');
      s := pg_temp.vis('public.deals', 'id', lead_ids, lead_lbl);
      rel := rel || pg_temp.ln('exigido', s = r.e_lead, 'visibilidade', r.quem || ' vê os negócios dos leads [' || r.e_lead || ']', 'viu [' || s || ']');
      s := pg_temp.vis('public.lead_followups', 'id', fu_ids, fu_lbl);
      rel := rel || pg_temp.ln('exigido', s = r.e_fu, 'visibilidade', r.quem || ' vê os follow-ups [' || r.e_fu || ']', 'viu [' || s || ']');
      s := pg_temp.vis('public.lead_notes', 'id', nt_ids, nt_lbl);
      rel := rel || pg_temp.ln('exigido', s = r.e_nota, 'visibilidade', r.quem || ' vê as anotações [' || r.e_nota || ']', 'viu [' || s || ']');
    end if;
    s := pg_temp.vis('public.wa_quick_replies', 'id', qr_ids, qr_lbl);
    rel := rel || pg_temp.ln('exigido', s = r.e_qr, 'visibilidade', r.quem || ' vê as respostas rápidas [' || r.e_qr || ']', 'viu [' || s || ']');
  end loop;
  perform pg_temp.back();

  -- ================================================================ 3) CONSULTOR 1: o que NÃO pode e o que pode
  perform pg_temp.eu(c1, 'authenticated');
  s := pg_temp.try(format('insert into public.wa_conversations (phone) values (%L)', '90000000099'));
  rel := rel || pg_temp.ln('exigido', s like 'erro:42501%', 'consultor', 'não cria conversa direto na tabela', s);
  s := pg_temp.try(format('insert into public.wa_messages (conversation_id, direction, body) values (%L, ''out'', %L)', cv_a, marca));
  rel := rel || pg_temp.ln('exigido', s like 'erro:42501%', 'consultor', 'não grava mensagem direto na tabela (nem na própria conversa)', s);
  s := pg_temp.try(format('update public.wa_conversations set preview = %L where id = %L', 'x', cv_a));
  rel := rel || pg_temp.ln('exigido', s = 'ok:0', 'consultor', 'não altera a própria conversa direto na tabela (só pelas funções)', s);
  s := pg_temp.try(format('delete from public.wa_messages where conversation_id = %L', cv_a));
  rel := rel || pg_temp.ln('exigido', s = 'ok:0', 'consultor', 'não apaga mensagens', s);
  s := pg_temp.try(format('delete from public.wa_conversations where id = %L', cv_a));
  rel := rel || pg_temp.ln('exigido', s = 'ok:0', 'consultor', 'não apaga conversa', s);
  s := pg_temp.try(format('select public.wa_assign(%L, %L)', cv_q, c1));
  rel := rel || pg_temp.ln('exigido', s like 'erro:P0001:sem_permissao%', 'consultor', 'não puxa conversa da fila para si (atribuir é de ADM/Gerente)', s);
  s := pg_temp.try(format('select public.wa_add_note(%L, %L)', cv_a, marca || ' nota'));
  rel := rel || pg_temp.ln('exigido', s = 'ok:1', 'consultor', 'anota na própria conversa', s);
  k := pg_temp.cnt(format('select count(*) from public.wa_messages where conversation_id = %L', cv_a));
  rel := rel || pg_temp.ln('exigido', k = 2, 'consultor', 'a anotação aparece na própria conversa (mensagem + nota = 2)', 'viu ' || k);
  s := pg_temp.try(format('select public.wa_add_note(%L, %L)', cv_b, marca));
  rel := rel || pg_temp.ln('exigido', s like 'erro:P0001:sem_acesso%', 'consultor', 'não anota na conversa de outro consultor', s);
  s := pg_temp.try(format('select public.wa_mark_read(%L)', cv_b));
  rel := rel || pg_temp.ln('exigido', s like 'erro:P0001:sem_acesso%', 'consultor', 'não marca como lida a conversa de outro consultor', s);
  s := pg_temp.try(format('select public.wa_mark_read(%L)', cv_a));
  rel := rel || pg_temp.ln('exigido', s = 'ok:1', 'consultor', 'marca como lida a própria conversa', s);
  -- respostas rápidas
  s := pg_temp.try(format('insert into public.wa_quick_replies (owner_id, category, title, body, created_by) values (%L, ''Geral'', %L, %L, %L)', c1, marca, marca, c1));
  rel := rel || pg_temp.ln('exigido', s = 'ok:1', 'consultor', 'cria resposta rápida pessoal', s);
  s := pg_temp.try(format('insert into public.wa_quick_replies (owner_id, category, title, body) values (null, ''Geral'', %L, %L)', marca, marca));
  rel := rel || pg_temp.ln('exigido', s like 'erro:42501%', 'consultor', 'não cria resposta rápida da equipe', s);
  s := pg_temp.try(format('insert into public.wa_quick_replies (owner_id, category, title, body) values (%L, ''Geral'', %L, %L)', c2, marca, marca));
  rel := rel || pg_temp.ln('exigido', s like 'erro:42501%', 'consultor', 'não cria resposta rápida em nome de outro consultor', s);
  s := pg_temp.try(format('update public.wa_quick_replies set body = %L where id = %L', marca, qr_t));
  rel := rel || pg_temp.ln('exigido', s = 'ok:0', 'consultor', 'não edita resposta rápida da equipe', s);
  s := pg_temp.try(format('delete from public.wa_quick_replies where id = %L', qr_t));
  rel := rel || pg_temp.ln('exigido', s = 'ok:0', 'consultor', 'não apaga resposta rápida da equipe', s);
  s := pg_temp.try(format('update public.wa_quick_replies set body = %L where id = %L', marca, qr_2));
  rel := rel || pg_temp.ln('exigido', s = 'ok:0', 'consultor', 'não edita resposta rápida pessoal de outro consultor', s);
  s := pg_temp.try(format('update public.wa_quick_replies set body = %L where id = %L', marca || ' editada', qr_1));
  rel := rel || pg_temp.ln('exigido', s = 'ok:1', 'consultor', 'edita a própria resposta rápida', s);
  s := pg_temp.try(format('delete from public.wa_quick_replies where id = %L', qr_1));
  rel := rel || pg_temp.ln('exigido', s = 'ok:1', 'consultor', 'apaga a própria resposta rápida', s);
  -- leads, anotações, follow-ups, negócios
  s := pg_temp.try(format('update public.leads set notes = %L where id = %L', marca, l2));
  rel := rel || pg_temp.ln('exigido', s = 'ok:0', 'consultor', 'não edita lead de outro consultor', s);
  s := pg_temp.try(format('update public.leads set consultor_id = %L where id = %L', c1, l2));
  rel := rel || pg_temp.ln('exigido', s = 'ok:0', 'consultor', 'não puxa para si o lead de outro consultor', s);
  s := pg_temp.try(format('update public.leads set consultor_id = %L where id = %L', c2, l1));
  rel := rel || pg_temp.ln('exigido', s like 'erro:42501%', 'consultor', 'não passa o próprio lead para outro consultor (isso é do gerente)', s);
  s := pg_temp.try(format('delete from public.leads where id = %L', l2));
  rel := rel || pg_temp.ln('exigido', s = 'ok:0', 'consultor', 'não apaga lead de outro consultor', s);
  s := pg_temp.try(format('insert into public.lead_notes (lead_id, author_id, author_name, body) values (%L, %L, %L, %L)', l2, c1, 'x', marca));
  rel := rel || pg_temp.ln('exigido', s like 'erro:42501%', 'consultor', 'não anota no lead de outro consultor', s);
  s := pg_temp.try(format('insert into public.lead_notes (lead_id, author_id, author_name, body) values (%L, %L, %L, %L)', l1, c1, 'x', marca));
  rel := rel || pg_temp.ln('exigido', s = 'ok:1', 'consultor', 'anota no próprio lead', s);
  s := pg_temp.try(format('delete from public.lead_notes where lead_id = %L', l1));
  rel := rel || pg_temp.ln('exigido', s = 'ok:0', 'consultor', 'não apaga anotação (só ADM apaga)', s);
  s := pg_temp.try(format('insert into public.lead_followups (lead_id, kind, note, due_at, consultor_id, created_by) values (%L, ''Ligação'', %L, now(), %L, %L)', l2, marca, c1, c1));
  rel := rel || pg_temp.ln('exigido', s like 'erro:42501%', 'consultor', 'não agenda follow-up no lead de outro consultor', s);
  s := pg_temp.try(format('insert into public.lead_followups (lead_id, kind, note, due_at, consultor_id, created_by) values (%L, ''Ligação'', %L, now(), %L, %L)', l1, marca, c1, c1));
  rel := rel || pg_temp.ln('exigido', s = 'ok:1', 'consultor', 'agenda follow-up no próprio lead', s);
  s := pg_temp.try(format('update public.deals set value = 1 where id = %L', l2));
  rel := rel || pg_temp.ln('exigido', s = 'ok:0', 'consultor', 'não edita negócio de outro consultor', s);
  -- tentativa de subir de nível
  s := pg_temp.try(format('update public.profiles set role = %L where id = %L', 'ADM', c1));
  rel := rel || pg_temp.ln('exigido', s = 'ok:0', 'consultor', 'não vira ADM mexendo no próprio perfil', s);
  s := pg_temp.try(format('update public.profiles set secondary_role = %L where id = %L', 'Sócio', c1));
  rel := rel || pg_temp.ln('exigido', s = 'ok:0', 'consultor', 'não vira sócio mexendo no próprio perfil', s);
  s := pg_temp.try(format('update public.role_permissions set allowed = true where role = %L and module = %L', 'Consultor', 'financeiro'));
  rel := rel || pg_temp.ln('exigido', s = 'ok:0', 'consultor', 'não libera o financeiro para a própria função', s);
  s := pg_temp.try('update public.wa_settings set assign_mode = assign_mode');
  rel := rel || pg_temp.ln('exigido', s = 'ok:0', 'consultor', 'não muda a configuração do WhatsApp', s);
  if fin_total > 0 then
    k := pg_temp.cnt(fin_other);
    rel := rel || pg_temp.ln('exigido', k = 0, 'consultor', 'não vê dinheiro dos outros (comissões, recebíveis, despesas, divisões); só as próprias comissões', 'viu ' || k || ' linhas');
  else
    rel := rel || E'PULADO | consultor | financeiro: as tabelas de dinheiro estão vazias (ou não consegui contar), nada a comparar\n';
  end if;
  perform pg_temp.back();
  rel := rel || pg_temp.ln('exigido',
    (select not unread from public.wa_conversations where id = cv_a) and (select unread from public.wa_conversations where id = cv_b),
    'consultor', 'marcar como lida só vale na própria conversa (a do outro continua não lida)');

  -- ================================================================ 4) CONSULTOR 2
  perform pg_temp.eu(c2, 'authenticated');
  s := pg_temp.try(format('select public.wa_add_note(%L, %L)', cv_a, marca));
  rel := rel || pg_temp.ln('exigido', s like 'erro:P0001:sem_acesso%', 'consultor 2', 'não anota na conversa do consultor 1', s);
  s := pg_temp.try(format('update public.lead_followups set done = true where id = %L', fu1));
  rel := rel || pg_temp.ln('exigido', s = 'ok:0', 'consultor 2', 'não conclui follow-up do consultor 1', s);
  perform pg_temp.back();

  -- ================================================================ 5) GERENTE (sem ser sócio)
  if ger is null then
    rel := rel || E'PULADO | gerente | não há gerente ativo sem papel de sócio\n';
  else
    perform pg_temp.eu(ger, 'authenticated');
    s := pg_temp.try(format('select public.wa_assign(%L, %L)', cv_q, c1));
    rel := rel || pg_temp.ln('exigido', s = 'ok:1', 'gerente', 'atribui conversa da fila a um consultor', s);
    if inf is not null then
      s := pg_temp.try(format('select public.wa_assign(%L, %L)', cv_q, inf));
      rel := rel || pg_temp.ln('exigido', s like 'erro:P0001:consultor_invalido%', 'gerente', 'não atribui conversa a quem não é consultor/gerente/ADM', s);
    end if;
    s := pg_temp.try(format('select public.wa_assign(%L, %L)', cv_q2, c1));
    rel := rel || pg_temp.ln('exigido', s = 'ok:1', 'gerente', 'atribui conversa nova (cria o lead no nome do consultor)', s);
    perform pg_temp.back();
    select lead_id into lid from public.wa_conversations where id = cv_q2;
    rel := rel || pg_temp.ln('exigido', lid is not null and (select consultor_id from public.leads where id = lid) = c1,
      'gerente', 'o lead criado na atribuição fica ligado à conversa e no nome do consultor escolhido');
    perform pg_temp.eu(ger, 'authenticated');
    s := pg_temp.try(format('select public.wa_assign(%L, %L)', cv_q2, c2));
    rel := rel || pg_temp.ln('lacuna', s like 'ok%', 'gerente', 'reatribui pela API uma conversa que já virou lead (assumir/reatribuir é a fase 2)', s);
    s := pg_temp.try(format('select public.wa_add_note(%L, %L)', cv_b, marca));
    rel := rel || pg_temp.ln('exigido', s = 'ok:1', 'gerente', 'anota em qualquer conversa', s);
    s := pg_temp.try(format('select public.wa_mark_read(%L)', cv_b));
    rel := rel || pg_temp.ln('exigido', s = 'ok:1', 'gerente', 'marca como lida qualquer conversa', s);
    s := pg_temp.try(format('delete from public.wa_messages where conversation_id = %L', cv_b));
    rel := rel || pg_temp.ln('exigido', s = 'ok:0', 'gerente', 'não apaga mensagens', s);
    s := pg_temp.try(format('delete from public.wa_conversations where id = %L', cv_b));
    rel := rel || pg_temp.ln('exigido', s = 'ok:0', 'gerente', 'não apaga conversa', s);
    -- respostas rápidas
    s := pg_temp.try(format('insert into public.wa_quick_replies (owner_id, category, title, body) values (null, ''Geral'', %L, %L)', marca, marca));
    rel := rel || pg_temp.ln('exigido', s = 'ok:1', 'gerente', 'cria resposta rápida da equipe', s);
    s := pg_temp.try(format('update public.wa_quick_replies set body = %L where id = %L', marca || ' editada', qr_t));
    rel := rel || pg_temp.ln('exigido', s = 'ok:1', 'gerente', 'edita resposta rápida da equipe', s);
    s := pg_temp.try(format('update public.wa_quick_replies set body = %L where id = %L', marca, qr_2));
    rel := rel || pg_temp.ln('exigido', s = 'ok:0', 'gerente', 'não edita resposta rápida pessoal de consultor', s);
    s := pg_temp.try(format('delete from public.wa_quick_replies where id = %L', qr_2));
    rel := rel || pg_temp.ln('exigido', s = 'ok:0', 'gerente', 'não apaga resposta rápida pessoal de consultor', s);
    -- o que o README proíbe para o gerente
    s := pg_temp.try(format('update public.profiles set role = %L where id = %L', 'ADM', ger));
    rel := rel || pg_temp.ln('exigido', s = 'ok:0', 'gerente', 'não muda função/permissão de usuário (nem a própria)', s);
    s := pg_temp.try(format('update public.profiles set active = false where id = %L', c1));
    rel := rel || pg_temp.ln('exigido', s = 'ok:0', 'gerente', 'não desativa usuário', s);
    s := pg_temp.try(format('delete from public.profiles where id = %L', c2));
    rel := rel || pg_temp.ln('exigido', s = 'ok:0', 'gerente', 'não exclui usuário', s);
    s := pg_temp.try(format('insert into public.profiles (id, name, email, role) values (gen_random_uuid(), %L, %L, ''ADM'')', marca, marca || '@teste.invalid'));
    rel := rel || pg_temp.ln('exigido', s like 'erro:%', 'gerente', 'não cria usuário', s);
    s := pg_temp.try(format('update public.role_permissions set allowed = true where role = %L and module = %L', 'Gerente', 'financeiro'));
    rel := rel || pg_temp.ln('exigido', s = 'ok:0', 'gerente', 'não altera a tabela de permissões por função', s);
    s := pg_temp.try('update public.wa_settings set assign_mode = assign_mode');
    rel := rel || pg_temp.ln('exigido', s = 'ok:0', 'gerente', 'não muda a configuração do WhatsApp (integração)', s);
    s := pg_temp.try(format('delete from public.lead_notes where id = %L', nt1));
    rel := rel || pg_temp.ln('exigido', s = 'ok:0', 'gerente', 'não apaga anotação do histórico (só ADM)', s);
    if fin_total > 0 then
      k := pg_temp.cnt(fin_all);
      rel := rel || pg_temp.ln('exigido', k = 0, 'gerente', 'não vê dinheiro (comissões, recebíveis, despesas, divisões de venda)', 'viu ' || k || ' linhas');
    else
      rel := rel || E'PULADO | gerente | financeiro: as tabelas de dinheiro estão vazias (ou não consegui contar), nada a comparar\n';
    end if;
    -- gerente reatribui o lead (é o que o CRM do computador faz)
    s := pg_temp.try(format('update public.leads set consultor_id = %L where id = %L', c2, lid));
    rel := rel || pg_temp.ln('exigido', s = 'ok:1', 'gerente', 'reatribui lead a outro consultor', s);
    -- lacunas conhecidas em relação ao README (o banco hoje permite)
    s := pg_temp.try(format('delete from public.deals where id = %L', lx));
    rel := rel || pg_temp.ln('lacuna', s = 'ok:0', 'gerente', 'NÃO apaga negócio definitivamente (README: gerente não faz exclusão definitiva)', 'hoje apaga: ' || s);
    s := pg_temp.try(format('delete from public.leads where id = %L', lx));
    rel := rel || pg_temp.ln('lacuna', s = 'ok:0', 'gerente', 'NÃO apaga lead definitivamente (README: gerente não faz exclusão definitiva)', 'hoje apaga: ' || s);
    perform pg_temp.back();

    -- depois da reatribuição do lead: quem perdeu e quem ganhou acesso à conversa
    perform pg_temp.eu(c1, 'authenticated');
    s := pg_temp.vis('public.wa_conversations', 'id', conv_ids, conv_lbl);
    rel := rel || pg_temp.ln('exigido', 'Q' = any (string_to_array(s, ',')), 'atribuição', 'o consultor escolhido na fila passa a ver a conversa', 'viu [' || s || ']');
    rel := rel || pg_temp.ln('lacuna', not ('Q2' = any (string_to_array(s, ','))), 'reatribuição', 'o consultor ANTERIOR deixa de ver a conversa depois que o gerente reatribui o lead (README: assumir/reatribuir)', 'ainda vê [' || s || '] — a conversa guarda o consultor antigo');
    perform pg_temp.eu(c2, 'authenticated');
    s := pg_temp.vis('public.wa_conversations', 'id', conv_ids, conv_lbl);
    rel := rel || pg_temp.ln('exigido', 'Q2' = any (string_to_array(s, ',')), 'reatribuição', 'o consultor NOVO passa a ver a conversa do lead reatribuído', 'viu [' || s || ']');
    perform pg_temp.back();
  end if;

  -- ================================================================ 6) ADM
  if adm is null then
    rel := rel || E'PULADO | ADM | não há ADM ativo\n';
  else
    perform pg_temp.eu(adm, 'authenticated');
    s := pg_temp.try(format('select public.wa_assign(%L, %L)', cv_q, c2));
    rel := rel || pg_temp.ln('exigido', s = 'ok:1', 'ADM', 'atribui conversa da fila', s);
    s := pg_temp.try(format('insert into public.wa_quick_replies (owner_id, category, title, body) values (null, ''Geral'', %L, %L)', marca, marca));
    rel := rel || pg_temp.ln('exigido', s = 'ok:1', 'ADM', 'cria resposta rápida da equipe', s);
    if fin_total > 0 then
      k := pg_temp.cnt(fin_all);
      rel := rel || pg_temp.ln('exigido', k = fin_total, 'ADM', 'vê todo o dinheiro', 'viu ' || k || ' de ' || fin_total);
    end if;
    perform pg_temp.back();
  end if;

  -- ================================================================ 7) SÓCIO (gerente + sócio)
  if socio is null then
    rel := rel || E'PULADO | sócio | não há gerente+sócio ativo\n';
  else
    perform pg_temp.eu(socio, 'authenticated');
    if fin_total > 0 then
      k := pg_temp.cnt(fin_all);
      rel := rel || pg_temp.ln('exigido', k = fin_total, 'sócio', 'lê todo o dinheiro (comissões, recebíveis, despesas, divisões de venda)', 'viu ' || k || ' de ' || fin_total);
      s := pg_temp.try('update public.expenses set id = id');
      rel := rel || pg_temp.ln('exigido', s = 'ok:0', 'sócio', 'só lê o financeiro: não altera despesas', s);
    else
      rel := rel || E'PULADO | sócio | financeiro: as tabelas de dinheiro estão vazias (ou não consegui contar), nada a comparar\n';
    end if;
    s := pg_temp.try(format('update public.profiles set role = %L where id = %L', 'ADM', socio));
    rel := rel || pg_temp.ln('exigido', s = 'ok:0', 'sócio', 'não muda função/permissão de usuário', s);
    perform pg_temp.back();
  end if;

  -- ================================================================ 8) INFLUENCER / MKT
  if inf is not null then
    perform pg_temp.eu(inf, 'authenticated');
    s := pg_temp.try(format('select public.wa_add_note(%L, %L)', cv_a, marca));
    rel := rel || pg_temp.ln('exigido', s like 'erro:P0001:sem_acesso%', 'influencer', 'não anota em conversa', s);
    s := pg_temp.try(format('select public.wa_assign(%L, %L)', cv_q, c1));
    rel := rel || pg_temp.ln('exigido', s like 'erro:P0001:sem_permissao%', 'influencer', 'não atribui conversa', s);
    s := pg_temp.try(format('insert into public.wa_quick_replies (owner_id, category, title, body) values (%L, ''Geral'', %L, %L)', inf, marca, marca));
    rel := rel || pg_temp.ln('exigido', s like 'erro:42501%', 'influencer', 'não cria resposta rápida', s);
    perform pg_temp.back();
  end if;
  if mkt is not null then
    perform pg_temp.eu(mkt, 'authenticated');
    s := pg_temp.try(format('select public.wa_assign(%L, %L)', cv_q, c1));
    rel := rel || pg_temp.ln('exigido', s like 'erro:P0001:sem_permissao%', 'MKT', 'não atribui conversa', s);
    perform pg_temp.back();
  end if;

  -- ================================================================ 9) LOGADO SEM PERFIL (ex.: aluno) e VISITANTE
  perform pg_temp.eu(ghost, 'authenticated');
  s := pg_temp.try(format('select public.wa_assign(%L, %L)', cv_q, c1));
  rel := rel || pg_temp.ln('exigido', s like 'erro:P0001:sem_permissao%', 'sem perfil', 'quem está logado mas não tem perfil (ex.: aluno) NÃO atribui conversa', s);
  s := pg_temp.try(format('select public.wa_add_note(%L, %L)', cv_a, marca));
  rel := rel || pg_temp.ln('exigido', s like 'erro:P0001:sem_acesso%', 'sem perfil', 'não anota em conversa', s);
  s := pg_temp.try(format('insert into public.lead_followups (lead_id, kind, note, due_at) values (%L, ''Ligação'', %L, now())', l1, marca));
  rel := rel || pg_temp.ln('exigido', s like 'erro:42501%', 'sem perfil', 'não agenda follow-up', s);
  k := pg_temp.cnt('select count(*) from public.profiles');
  rel := rel || pg_temp.ln('lacuna', k = 0, 'sem perfil', 'quem não é da equipe (ex.: aluno logado) NÃO lê a tabela de perfis (nomes, e-mails, função e % de sócio)', 'lê ' || k || ' perfis');
  perform pg_temp.back();
  update public.wa_conversations set consultor_id = null where id = cv_q;          -- caso a linha acima tenha passado, não contamina o resto

  perform pg_temp.eu(null::uuid, 'anon');
  s := pg_temp.try(format('select public.wa_assign(%L, %L)', cv_q, c1));
  rel := rel || pg_temp.ln('exigido', s like 'erro:42501%', 'visitante', 'sem login não executa wa_assign', s);
  s := pg_temp.try(format('insert into public.wa_conversations (phone) values (%L)', '90000000098'));
  rel := rel || pg_temp.ln('exigido', s like 'erro:%', 'visitante', 'sem login não cria conversa', s);
  perform pg_temp.back();

  -- ================================================================ 10) USUÁRIO DESATIVADO
  s := pg_temp.try(format('update public.profiles set active = false where id = %L', c2));
  if s = 'ok:1' then
    perform pg_temp.eu(c2, 'authenticated');
    s := pg_temp.vis('public.wa_conversations', 'id', conv_ids, conv_lbl);
    rel := rel || pg_temp.ln('lacuna', s = '', 'desativado', 'usuário DESATIVADO deixa de ver conversas já no servidor', 'ainda vê [' || s || '] — hoje a trava de desativado está só na tela (auth.js); confira se desativar também bloqueia o login no Auth');
    perform pg_temp.back();
  else
    rel := rel || 'PULADO | desativado | não consegui desativar o usuário de teste: ' || s || E'\n';
  end if;

  -- ================================================================ RELATÓRIO (o erro abaixo desfaz TUDO)
  perform pg_temp.back();
  select count(*) filter (where l like 'OK%'), count(*) filter (where l like 'FALHA%'),
         count(*) filter (where l like 'LACUNA%'), count(*) filter (where l like 'PULADO%')
    into n_ok, n_fail, n_gap, n_skip from regexp_split_to_table(rel, E'\n') l;
  raise exception E'RELATORIO-PERMISSOES\n=== % ok | % FALHAS | % lacunas conhecidas | % puladas ===\n\n%', n_ok, n_fail, n_gap, n_skip, rel;
end
$teste$;
