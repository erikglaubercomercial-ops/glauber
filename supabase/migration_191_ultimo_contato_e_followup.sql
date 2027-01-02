-- Último contato pelo WhatsApp: cada clique no botão do WhatsApp (CRM e app dos consultores) grava a data/hora em
-- leads.ultimo_contato_em e um evento na linha do tempo do lead: "Primeiro contato pelo WhatsApp" (lead ainda novo)
-- ou "Follow-up realizado pelo WhatsApp" (qualquer clique depois disso). Cliques repetidos da mesma pessoa em menos
-- de 10 minutos atualizam a data, mas não criam outro evento.
alter table public.leads add column if not exists ultimo_contato_em timestamptz;

create or replace function public.lead_registrar_contato(p_lead uuid, p_primeiro boolean default null)
returns timestamptz
language plpgsql security definer set search_path = public as $$
declare
  v_now timestamptz := now();
  v_status text; v_ultimo timestamptz; v_primeiro boolean; v_nome text; v_titulo text;
begin
  if coalesce(public.current_role_name(), '') = 'Influencer' or not public.can_see_lead(p_lead) then
    raise exception 'Sem permissão para registrar contato neste lead.';
  end if;
  select status, ultimo_contato_em into v_status, v_ultimo from public.leads where id = p_lead;
  if not found then raise exception 'Lead não encontrado.'; end if;

  v_primeiro := coalesce(p_primeiro, v_status = 'Novo' and v_ultimo is null);
  update public.leads set ultimo_contato_em = v_now where id = p_lead;

  if not exists (
    select 1 from public.lead_events
     where lead_id = p_lead and kind in ('contato_whatsapp', 'followup_whatsapp')
       and actor_id is not distinct from auth.uid() and occurred_at > v_now - interval '10 minutes'
  ) then
    select name into v_nome from public.profiles where id = auth.uid();
    v_titulo := case when v_primeiro then 'Primeiro contato pelo WhatsApp' else 'Follow-up realizado pelo WhatsApp' end
                || coalesce(' — ' || v_nome, '');
    perform public.log_lead_event(p_lead, case when v_primeiro then 'contato_whatsapp' else 'followup_whatsapp' end, v_titulo, 'all', v_now);
  end if;
  return v_now;
end $$;

revoke all on function public.lead_registrar_contato(uuid, boolean) from public, anon;
grant execute on function public.lead_registrar_contato(uuid, boolean) to authenticated;
