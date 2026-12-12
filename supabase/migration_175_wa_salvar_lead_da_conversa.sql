-- ============================================================
-- MIGRAÇÃO 175 — cadastrar/completar o lead pela própria conversa (app dos consultores)
--  O consultor (ou a gestão) abre a ficha dentro da conversa, o app traz nome e telefone da conversa e a pessoa completa
--  com o que o cliente foi contando. wa_salvar_lead:
--   • conversa SEM lead: cria o lead (mesma regra do wa_assign: telefone e país pelo número, origem "WhatsApp" ou "Anúncio
--     Meta/Google" quando a conversa veio de anúncio) e liga a conversa a ele. Gerente/ADM escolhem quem atende; o consultor
--     só cadastra a conversa que já é dele (ele fica como dono). Se o telefone já existe no CRM, completa o lead que já existe.
--   • conversa COM lead: atualiza nome, e-mail, categoria, quando pretende vir, como conheceu e acrescenta a observação.
--     Campo em branco NÃO apaga o que já está cadastrado.
--  Quem pode: ADM/Gerente em qualquer conversa; Consultor só na dele (wa_can_see). Conversa de teste não vira lead.
--  Para desfazer: drop function public.wa_salvar_lead.
-- ============================================================

create or replace function public.wa_salvar_lead(
  p_conv uuid, p_name text, p_email text, p_category text, p_pretende text, p_como text, p_obs text, p_consultor uuid default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := public.current_role_name();
  c public.wa_conversations;
  v_name text := left(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 120);
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_cat_in text := btrim(coalesce(p_category, ''));
  v_pre text := left(btrim(coalesce(p_pretende, '')), 80);
  v_como text := left(btrim(coalesce(p_como, '')), 120);
  v_obs text := left(btrim(coalesce(p_obs, '')), 1000);
  v_nota text;
  v_cons uuid;
  v_lead uuid;
  v_existing boolean := false;
  v_digits text; v_country text := 'BR'; v_ddd text := ''; v_num text; v_phone text;
  v_ad public.lead_ad_clicks;
  v_source text := 'WhatsApp';
  v_notes text := E'💬 Lead cadastrado pela conversa no WhatsApp da empresa.';
begin
  if auth.uid() is null then raise exception 'sem_login'; end if;
  if v_role is null or v_role not in ('ADM', 'Gerente', 'Consultor') then raise exception 'sem_acesso'; end if;
  select * into c from public.wa_conversations x where x.id = p_conv for update;
  if not found then raise exception 'conversa_nao_encontrada'; end if;
  if not public.wa_can_see(p_conv) then raise exception 'sem_acesso'; end if;
  if c.is_test then raise exception 'conversa_de_teste'; end if;
  if char_length(v_name) < 2 then raise exception 'nome_invalido'; end if;
  if v_email <> '' and (char_length(v_email) > 200 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') then raise exception 'email_invalido'; end if;
  if v_cat_in <> '' and v_cat_in not in ('Intercâmbio de Idiomas', 'High School', 'Au Pair', 'Work and Travel', 'Graduação/Pós no Exterior', 'Vistos e Documentação', 'Outro') then
    raise exception 'categoria_invalida';
  end if;
  v_nota := case when v_obs <> '' then E'\n📝 ' || to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM/YYYY') || ': ' || v_obs else '' end;

  v_lead := c.lead_id;
  if v_lead is null then
    if v_role = 'Consultor' then
      v_cons := auth.uid();
    else
      v_cons := coalesce(p_consultor, c.consultor_id);
      if v_cons is null or not exists (select 1 from public.profiles p where p.id = v_cons and p.active and p.role in ('Consultor', 'Gerente', 'ADM')) then
        raise exception 'consultor_invalido';
      end if;
    end if;

    v_digits := c.phone;
    if v_digits like '55%' and length(v_digits) in (12, 13) then
      v_ddd := substr(v_digits, 3, 2); v_num := substr(v_digits, 5); v_phone := '(' || v_ddd || ') ' || v_num;
    else
      v_country := case
        when v_digits like '353%' then 'IE' when v_digits like '351%' then 'PT' when v_digits like '34%' then 'ES'
        when v_digits like '44%' then 'GB' when v_digits like '33%' then 'FR' when v_digits like '49%' then 'DE'
        when v_digits like '39%' then 'IT' when v_digits like '1%' then 'US' else 'BR' end;
      v_num := v_digits; v_phone := '+' || v_digits;
    end if;
    select * into v_ad from public.lead_ad_clicks a where a.conversation_id = c.id order by a.created_at desc limit 1;
    if found then
      v_source := case v_ad.platform when 'google' then 'Anúncio Google' else 'Anúncio Meta' end;
      v_notes := v_notes || E'\n📣 Veio de anúncio' || coalesce(': ' || nullif(v_ad.headline, ''), '') || coalesce(' (ID ' || nullif(v_ad.ad_id, '') || ')', '') || '.';
    end if;
    insert into public.lead_sources (name, ordem) values (v_source, (select coalesce(max(s.ordem), 0) + 1 from public.lead_sources s))
    on conflict (name) do nothing;
    begin
      insert into public.leads (name, phone, email, country_code, phone_ddd, phone_number, category, source, status, consultor_id, notes, pretende_vir, como_conheceu)
      values (v_name, v_phone, v_email, v_country, v_ddd, v_num, coalesce(nullif(v_cat_in, ''), 'Outro'), v_source, 'Novo', v_cons, v_notes || v_nota, v_pre, v_como)
      returning id into v_lead;
    exception when unique_violation then
      v_lead := public.wa_match_lead(c.phone);
      if v_lead is null then raise; end if;
      v_existing := true;
    end;
    if v_existing then
      select l.consultor_id into v_cons from public.leads l where l.id = v_lead;
      /* o telefone é de um lead que já existe: consultor só completa se for dele (senão desfaz tudo) */
      if v_role = 'Consultor' and v_cons is distinct from auth.uid() then raise exception 'sem_acesso'; end if;
    end if;
    update public.wa_conversations x set lead_id = v_lead, consultor_id = coalesce(v_cons, x.consultor_id) where x.id = c.id;
    update public.lead_ad_clicks a set lead_id = v_lead where a.conversation_id = c.id and a.lead_id is null;
    if not v_existing then return v_lead; end if;
  end if;

  /* lead que já existia (da conversa ou achado pelo telefone): completa sem apagar o que já está cadastrado */
  update public.leads l set
    name = v_name,
    email = case when v_email <> '' then v_email else l.email end,
    category = case when v_cat_in <> '' then v_cat_in else l.category end,
    pretende_vir = case when v_pre <> '' then v_pre else l.pretende_vir end,
    como_conheceu = case when v_como <> '' then v_como else l.como_conheceu end,
    notes = case when v_nota <> '' then btrim(coalesce(l.notes, '') || v_nota) else l.notes end
   where l.id = v_lead;
  return v_lead;
end;
$$;

revoke all on function public.wa_salvar_lead(uuid, text, text, text, text, text, text, uuid) from public, anon;
grant execute on function public.wa_salvar_lead(uuid, text, text, text, text, text, text, uuid) to authenticated, service_role;
