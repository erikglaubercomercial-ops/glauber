-- MIGRAÇÃO 159 — O cliente baixa o contrato e envia a cópia assinada pela própria página do link.
-- O cliente (sem login) só ANEXA o arquivo: o contrato continua "Aguardando assinatura" até a equipe (ADM ou Gerente) conferir e marcar como assinado
-- (migração 158). Assim ninguém consegue disparar venda e comissão só com o link. A equipe vê o arquivo no contrato e confirma com um clique.

alter table public.contracts add column if not exists copia_cliente_path text;       -- arquivo enviado pelo cliente: proposta/<token>/assinado-<hora>.<ext> no bucket contract-pdfs
alter table public.contracts add column if not exists copia_cliente_em timestamptz;

-- o cliente avisa que enviou o arquivo (ele já foi para o Storage pela política "assinante envia pelo link público")
create or replace function public.submit_signed_copy(p_token uuid, p_path text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.contracts;
  o storage.objects;
  v_size bigint;
  v_mime text;
begin
  select * into c from public.contracts where public_token = p_token and modo = 'proposta' for update;
  if not found or c.status <> 'Aguardando assinatura' then
    raise exception 'proposta_indisponivel';
  end if;

  /* só aceita o arquivo que ele mesmo enviou para a pasta deste link, PDF ou imagem, até 15 MB */
  if coalesce(p_path, '') = '' or p_path not like 'proposta/' || p_token::text || '/%' then
    raise exception 'arquivo_invalido';
  end if;
  select * into o from storage.objects where bucket_id = 'contract-pdfs' and name = p_path;
  if not found then
    raise exception 'arquivo_invalido';
  end if;
  v_size := coalesce(nullif(o.metadata ->> 'size', '')::bigint, 0);
  v_mime := lower(coalesce(o.metadata ->> 'mimetype', ''));
  if v_size <= 0 or v_size > 15 * 1024 * 1024 or not (v_mime = 'application/pdf' or v_mime like 'image/%') then
    raise exception 'arquivo_invalido';
  end if;

  update public.contracts set copia_cliente_path = p_path, copia_cliente_em = now(), updated_at = now() where id = c.id;

  if c.lead_id is not null then
    perform public.log_lead_event(c.lead_id, 'contrato_copia_cliente',
      'Cliente enviou o contrato nº ' || coalesce(c.numero, '—') || ' assinado em papel (aguardando conferência da equipe)',
      'all', now(), 'contracts', c.id);
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.submit_signed_copy(uuid, text) to anon, authenticated;

-- a página do link pergunta se o cliente já enviou (para mostrar "recebemos" depois de recarregar)
create or replace function public.get_proposal_copy(p_token uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when c.copia_cliente_path is null then null
              else jsonb_build_object('enviada_em', c.copia_cliente_em) end
    from public.contracts c
   where c.public_token = p_token and c.modo = 'proposta' and c.status = 'Aguardando assinatura';
$$;

grant execute on function public.get_proposal_copy(uuid) to anon, authenticated;

-- a equipe pode marcar como assinado usando o arquivo que o cliente enviou (além de um arquivo próprio na pasta do contrato)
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

  /* o arquivo assinado é a prova: tem que estar no Storage, na pasta deste contrato ou na pasta do link (envio do cliente) */
  if coalesce(btrim(p_pdf_path), '') = ''
     or not (p_pdf_path like c.id::text || '/%' or p_pdf_path like 'proposta/' || c.public_token::text || '/%')
     or not exists (select 1 from storage.objects o where o.bucket_id = 'contract-pdfs' and o.name = p_pdf_path) then
    raise exception 'arquivo_obrigatorio';
  end if;
  if p_signed_on is null or p_signed_on > (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'data_invalida';
  end if;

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
