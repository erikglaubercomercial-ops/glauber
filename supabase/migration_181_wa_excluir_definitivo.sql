-- ============================================================
-- MIGRAÇÃO 181 — ADM pode excluir uma conversa DEFINITIVAMENTE (app dos consultores).
--  • wa_delete_forever(conv): só ADM. Apaga a conversa e, em cascata, as mensagens, notas e favoritos. O lead NÃO é apagado.
--    O registro de clique de anúncio (lead_ad_clicks) é mantido, só solta a conversa (conversation_id = null), para o CAC por campanha não perder dado.
--  • Arquivos da conversa (bucket wa-media): o app do ADM os remove pela API do Storage ANTES de chamar a função (apagar linha de storage.objects
--    por SQL deixaria o arquivo órfão). Para isso, só ADM ganha permissão de apagar no bucket wa-media.
--  Não há volta: o app pede confirmação em dois passos.
-- ============================================================

create or replace function public.wa_delete_forever(p_conv uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sem_login'; end if;
  if public.current_role_name() is distinct from 'ADM' then raise exception 'sem_permissao'; end if;
  if not exists (select 1 from public.wa_conversations where id = p_conv) then raise exception 'conversa_inexistente'; end if;
  update public.lead_ad_clicks set conversation_id = null where conversation_id = p_conv;
  delete from public.wa_conversations where id = p_conv;
end $$;
revoke all on function public.wa_delete_forever(uuid) from public, anon;
grant execute on function public.wa_delete_forever(uuid) to authenticated;

drop policy if exists wa_media_delete on storage.objects;
create policy wa_media_delete on storage.objects for delete to authenticated
  using (bucket_id = 'wa-media' and public.current_role_name() = 'ADM');
