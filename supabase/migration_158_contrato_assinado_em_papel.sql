-- MIGRAÇÃO 158 — Contrato assinado de forma tradicional (em papel).
-- Fluxo: a equipe baixa o contrato já preenchido (com linhas de assinatura e data), manda ao cliente, o cliente assina e devolve,
-- e a equipe sobe a cópia assinada no sistema. Ao subir, o contrato passa a "Assinado" pelo MESMO caminho da assinatura por link
-- (os gatilhos de matrícula, venda e financeiro disparam ao mudar o status para Assinado) e o histórico do lead registra que foi em papel.
-- Só ADM e Gerente registram a assinatura em papel (é o que dispara venda e comissões), e só com o arquivo assinado anexado.

alter table public.contracts add column if not exists assinatura_tipo text
  check (assinatura_tipo in ('eletronica', 'fisica'));                       -- nulo = assinatura por link (como sempre foi)
alter table public.contracts add column if not exists assinatura_registrada_por uuid references auth.users(id) on delete set null;
alter table public.contracts add column if not exists assinatura_registrada_em timestamptz;
-- pdf_assinado_url (já existe) guarda o caminho da cópia assinada no bucket contract-pdfs: <id do contrato>/assinado-<hora>.<ext>

create or replace function public.register_manual_signature(p_contract_id uuid, p_pdf_path text, p_signed_on date, p_dados jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  c public.contracts;
  q public.quotes;
  v_html text;
  v_versao integer;
  v_dados jsonb;
  v_quem text;
  v_signed_at timestamptz;
begin
  if auth.uid() is null or coalesce(public.current_role_name(), '') not in ('ADM', 'Gerente') then
    raise exception 'sem_permissao';
  end if;

  select * into c from public.contracts where id = p_contract_id and modo = 'proposta' for update;
  if not found or c.status <> 'Aguardando assinatura' then
    raise exception 'contrato_indisponivel';
  end if;

  /* o arquivo assinado é a prova: tem que estar no Storage, dentro da pasta deste contrato */
  if coalesce(btrim(p_pdf_path), '') = '' or p_pdf_path not like c.id::text || '/%'
     or not exists (select 1 from storage.objects o where o.bucket_id = 'contract-pdfs' and o.name = p_pdf_path) then
    raise exception 'arquivo_obrigatorio';
  end if;
  if p_signed_on is null or p_signed_on > (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'data_invalida';
  end if;

  /* dados do cliente que ficam no contrato: o que o cliente já tinha preenchido, completado com o que a equipe enviou */
  v_dados := coalesce(c.dados_cliente, '{}'::jsonb) || coalesce(p_dados, '{}'::jsonb);
  v_signed_at := (p_signed_on::timestamp + interval '12 hours') at time zone 'America/Sao_Paulo';
  select coalesce(nullif(btrim(name), ''), 'equipe') into v_quem from public.profiles where id = auth.uid();

  select t.html, t.versao into v_html, v_versao from public.contract_templates t where t.id = c.template_id;
  select * into q from public.quotes where id = c.quote_id;

  update public.contracts set
    status = 'Assinado',
    signed_at = v_signed_at,
    signed_ip = null,
    signer_name = v_dados ->> 'nome',
    signer_document = coalesce(nullif(v_dados ->> 'cpf', ''), v_dados ->> 'documento'),
    aceite_email = null,
    aceite_user_agent = null,
    codigo_validado_em = null,
    assinatura_tipo = 'fisica',
    assinatura_registrada_por = auth.uid(),
    assinatura_registrada_em = now(),
    pdf_assinado_url = p_pdf_path,
    dados_cliente = v_dados,
    dados_snapshot = jsonb_build_object(
      'cliente', v_dados,
      'contrato', jsonb_build_object('numero', c.numero, 'assinado_em', v_signed_at, 'tipo', 'fisica',
                                      'registrado_por', v_quem, 'registrado_em', now()),
      'cotacao', case when q.id is null then null else jsonb_build_object(
        'numero', q.numero, 'client', q.client, 'email', q.email, 'items_detail', q.items_detail,
        'value', q.value, 'emissao', q.emissao, 'validade', q.validade,
        'consultor_name', q.consultor_name, 'consultor_email', q.consultor_email) end,
      'template_html', v_html,
      'template_versao', v_versao
    ),
    updated_at = now()
  where id = c.id;

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.register_manual_signature(uuid, text, date, jsonb) from public, anon;
grant execute on function public.register_manual_signature(uuid, text, date, jsonb) to authenticated;

-- histórico do lead: diz se o contrato foi assinado em papel ou com código por e-mail (o resto da função não muda)
create or replace function public.evt_contracts()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.lead_id is null then return null; end if;
  if tg_op = 'INSERT' then
    perform public.log_lead_event(new.lead_id, 'contrato_gerado', 'Contrato nº ' || coalesce(new.numero, '—') || ' gerado', 'all', new.created_at, 'contracts', new.id);
  elsif new.status = 'Assinado' and old.status is distinct from 'Assinado' then
    perform public.log_lead_event(new.lead_id, 'contrato_assinado',
      'Contrato nº ' || coalesce(new.numero, '—') ||
        case when new.assinatura_tipo = 'fisica' then ' assinado em papel (cópia assinada anexada)' else ' assinado com código por e-mail' end,
      'all', coalesce(new.signed_at, now()), 'contracts', new.id);
  end if;
  return null;
end; $$;
