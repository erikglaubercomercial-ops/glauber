-- ============================================================
-- MIGRAÇÃO 174 — modelos de mensagem (templates) para o primeiro contato pelo número oficial
--  A Meta só deixa o consultor puxar conversa (ou voltar depois de 24 h sem resposta) com um MODELO aprovado por ela.
--  1) wa_templates: os modelos (texto com {{1}}, {{2}}), com o estado na Meta (pendente/aprovado/rejeitado). Leitura para a
--     equipe; ninguém escreve direto. Só o ADM muda o estado, por wa_template_status (depois de a Meta aprovar).
--  2) wa_enqueue_template: o BANCO decide quem pode usar o modelo (gestão, ou o consultor dono do lead/da conversa), confere o
--     telefone contra o cadastro do lead, só aceita modelo aprovado (conversa de teste aceita qualquer um), recusa repetir
--     modelo na mesma conversa em 24 h, cria a conversa do lead se ainda não existir e grava a mensagem como "na fila".
--     A função wa-send chama a Meta e grava o resultado com wa_marcar_envio (migração 173).
--  Para desfazer: drop das 3 funções do wa_* abaixo e da tabela wa_templates.
-- ============================================================

create table if not exists public.wa_templates (
  name text primary key check (name ~ '^[a-z0-9_]{1,200}$'),
  label text not null,
  uso text not null default '',
  language text not null default 'pt_BR',
  category text not null default 'marketing' check (category in ('marketing', 'utility')),
  body text not null,
  param_labels text[] not null,
  meta_status text not null default 'pendente' check (meta_status in ('pendente', 'aprovado', 'rejeitado')),
  ordem int not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.wa_templates enable row level security;
revoke all on public.wa_templates from public, anon, authenticated;
grant select on public.wa_templates to authenticated;
grant all on public.wa_templates to service_role;
drop policy if exists wa_templates_leitura on public.wa_templates;
create policy wa_templates_leitura on public.wa_templates for select to authenticated
  using (public.current_role_name() in ('ADM', 'Gerente', 'Consultor'));

insert into public.wa_templates (name, label, uso, body, param_labels, ordem) values
  ('primeiro_contato_lead_novo', 'Primeiro contato (lead novo)', 'Lead que acabou de se cadastrar ou pediu informações.',
   'Oi, {{1}}! Aqui é o(a) {{2}}, da Peregrinos Intercâmbio. 😊 Vi que você tem interesse em fazer um intercâmbio e fiquei feliz em te ajudar nesse primeiro passo. Posso te fazer duas ou três perguntas rápidas para entender o que você procura?',
   array['Nome do lead', 'Seu nome'], 1),
  ('retomada_contato', 'Retomar contato', 'Lead que sumiu depois de conversar.',
   'Oi, {{1}}, tudo bem? Aqui é o(a) {{2}}, da Peregrinos Intercâmbio. Passando só para saber como você está e se ainda faz sentido conversarmos sobre o seu intercâmbio. Se o momento mudou, sem problema, é só me contar. Estou por aqui!',
   array['Nome do lead', 'Seu nome'], 2),
  ('confirmacao_de_conversa', 'Marcar uma conversa', 'Para combinar dia e horário de uma ligação ou vídeo.',
   'Olá, {{1}}! Aqui é o(a) {{2}}, da Peregrinos Intercâmbio. Combinamos de conversar sobre o seu intercâmbio. Qual o melhor dia e horário para você? Escolha o que ficar mais confortável, eu me adapto.',
   array['Nome do lead', 'Seu nome'], 3),
  ('proximos_passos', 'Depois da proposta', 'Lead que recebeu proposta ou orçamento.',
   'Oi, {{1}}! Aqui é o(a) {{2}}, da Peregrinos Intercâmbio. Você conseguiu ver com calma a proposta que te enviei? Se tiver qualquer dúvida, pode me perguntar por aqui. Quero que você decida com tranquilidade e segurança.',
   array['Nome do lead', 'Seu nome'], 4)
on conflict (name) do nothing;

-- o telefone que o app manda precisa ser o do próprio lead (mesma regra de busca do wa_match_lead, mas só para este lead)
create or replace function public.wa_lead_phone_ok(p_lead uuid, p_phone text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_keys text[] := '{}';
  v_ddd text; v_num text;
begin
  if p_phone like '55%' and length(p_phone) in (12, 13) then
    v_ddd := substr(p_phone, 3, 2); v_num := substr(p_phone, 5);
    v_keys := array['BR:' || v_ddd || v_num];
    if length(v_num) = 9 and v_num like '9%' then v_keys := v_keys || ('BR:' || v_ddd || substr(v_num, 2));
    elsif length(v_num) = 8 then v_keys := v_keys || ('BR:' || v_ddd || '9' || v_num); end if;
  end if;
  return exists (
    select 1 from public.leads l
     where l.id = p_lead
       and ((cardinality(v_keys) > 0 and public.lead_phone_key(l.country_code, l.phone_ddd, l.phone_number, l.phone) = any (v_keys))
         or (regexp_replace(coalesce(l.phone, ''), '\D', '', 'g') = p_phone)
         or (l.country_code <> 'BR' and length(p_phone) >= 8
             and right(regexp_replace(coalesce(l.phone_ddd, '') || coalesce(l.phone_number, ''), '\D', '', 'g'), 8) = right(p_phone, 8))));
end;
$$;
revoke all on function public.wa_lead_phone_ok(uuid, text) from public, anon, authenticated;

create or replace function public.wa_enqueue_template(p_conv uuid, p_lead uuid, p_phone text, p_template text, p_params text[])
returns table (msg_id uuid, conv_id uuid, to_phone text, conv_is_test boolean, conv_lead_id uuid, tpl_language text, tpl_name text, tpl_params text[])
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := public.current_role_name();
  v_conv public.wa_conversations%rowtype;
  v_tpl public.wa_templates%rowtype;
  v_lead public.leads%rowtype;
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_params text[] := '{}';
  v_p text;
  v_body text;
  v_i int;
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'sem_login'; end if;
  if v_role is null or v_role not in ('ADM', 'Gerente', 'Consultor') then raise exception 'sem_acesso'; end if;

  select * into v_tpl from public.wa_templates t where t.name = p_template;
  if not found then raise exception 'modelo_indisponivel'; end if;
  if p_params is null or coalesce(cardinality(p_params), 0) <> cardinality(v_tpl.param_labels) then raise exception 'parametros_invalidos'; end if;
  foreach v_p in array p_params loop
    v_p := btrim(regexp_replace(coalesce(v_p, ''), '\s+', ' ', 'g'));
    if v_p = '' or char_length(v_p) > 60 then raise exception 'parametros_invalidos'; end if;
    v_params := v_params || v_p;
  end loop;

  if p_conv is not null then
    if not public.wa_can_see(p_conv) then raise exception 'sem_acesso'; end if;
    select * into v_conv from public.wa_conversations c where c.id = p_conv for update;
  else
    if p_lead is null then raise exception 'lead_invalido'; end if;
    select * into v_lead from public.leads l where l.id = p_lead;
    if not found then raise exception 'lead_invalido'; end if;
    if not (v_role in ('ADM', 'Gerente') or (v_role = 'Consultor' and v_lead.consultor_id = auth.uid())) then raise exception 'sem_acesso'; end if;
    if v_phone !~ '^[0-9]{6,15}$' or not public.wa_lead_phone_ok(p_lead, v_phone) then raise exception 'telefone_invalido'; end if;
    insert into public.wa_conversations (phone, contact_name, lead_id, consultor_id)
    values (v_phone, left(btrim(coalesce(v_lead.name, '')), 120), p_lead, v_lead.consultor_id)
    on conflict (phone) do nothing;
    select * into v_conv from public.wa_conversations c where c.phone = v_phone for update;
    if not public.wa_can_see(v_conv.id) then raise exception 'sem_acesso'; end if;
  end if;

  if not v_conv.is_test then
    if v_tpl.meta_status <> 'aprovado' then raise exception 'modelo_indisponivel'; end if;
    if exists (select 1 from public.wa_messages m
                where m.conversation_id = v_conv.id and m.direction = 'out' and m.msg_type = 'template'
                  and m.status <> 'failed' and m.created_at > now() - interval '24 hours') then
      raise exception 'modelo_recente';
    end if;
  end if;

  v_body := v_tpl.body;
  for v_i in 1 .. cardinality(v_params) loop
    v_body := replace(v_body, '{{' || v_i || '}}', v_params[v_i]);
  end loop;

  insert into public.wa_messages (conversation_id, direction, body, msg_type, status, sent_by)
  values (v_conv.id, 'out', v_body, 'template', 'queued', auth.uid())
  returning id into v_id;

  update public.wa_conversations c set last_message_at = now(), preview = left(v_body, 120) where c.id = v_conv.id;

  return query select v_id, v_conv.id, v_conv.phone, v_conv.is_test, v_conv.lead_id, v_tpl.language, v_tpl.name, v_params;
end;
$$;

-- só o ADM muda o estado do modelo na Meta (depois de conferir lá)
create or replace function public.wa_template_status(p_name text, p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'sem_login'; end if;
  if public.current_role_name() is distinct from 'ADM' then raise exception 'sem_acesso'; end if;
  if p_status not in ('pendente', 'aprovado', 'rejeitado') then raise exception 'estado_invalido'; end if;
  update public.wa_templates set meta_status = p_status, updated_at = now() where name = p_name;
  if not found then raise exception 'modelo_indisponivel'; end if;
end;
$$;

revoke all on function public.wa_enqueue_template(uuid, uuid, text, text, text[]) from public, anon;
grant execute on function public.wa_enqueue_template(uuid, uuid, text, text, text[]) to authenticated, service_role;
revoke all on function public.wa_template_status(text, text) from public, anon;
grant execute on function public.wa_template_status(text, text) to authenticated, service_role;
