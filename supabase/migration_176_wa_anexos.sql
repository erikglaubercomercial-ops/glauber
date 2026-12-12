-- ============================================================================
-- 176 — Anexos na conversa do WhatsApp (imagem, vídeo, áudio e documento), nos dois sentidos
--
-- • wa_messages ganha media_path / media_mime / media_name / media_size.
-- • Pasta PRIVADA "wa-media" no Storage: <conversa>/out/... (o consultor envia) e <conversa>/in/... (o webhook baixa da Meta).
--   Quem enxerga a conversa (wa_can_see) lê os arquivos; só quem enxerga a conversa grava em /out/. Ninguém grava em /in/ (só a chave de serviço).
-- • wa_enqueue_media: confere permissão, janela de 24 h, existência/tipo/tamanho do arquivo NO STORAGE e grava a mensagem "na fila".
--   A função wa-send (action "media") pega o arquivo, manda à Meta e marca o resultado (wa_marcar_envio, como no texto).
-- • wa_attach_media: só a chave de serviço; o webhook liga o arquivo baixado à mensagem recebida.
-- Limites da Meta: imagem JPEG/PNG até 5 MB; vídeo MP4/3GP até 16 MB; áudio AAC/MP4/MPEG/AMR/OGG até 16 MB; documento até 100 MB (aqui 20 MB).
-- ============================================================================

alter table public.wa_messages
  add column if not exists media_path text,
  add column if not exists media_mime text,
  add column if not exists media_name text,
  add column if not exists media_size bigint;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('wa-media', 'wa-media', false, 20971520, null)
on conflict (id) do update set public = false, file_size_limit = 20971520;

-- primeiro trecho do caminho = id da conversa (nulo se não for um uuid válido: a política então nega)
create or replace function public.wa_media_conv(p_name text)
returns uuid
language sql
immutable
set search_path = public
as $$
  select case when split_part(coalesce(p_name, ''), '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then split_part(p_name, '/', 1)::uuid end;
$$;

drop policy if exists wa_media_select on storage.objects;
create policy wa_media_select on storage.objects for select to authenticated
  using (bucket_id = 'wa-media' and public.wa_can_see(public.wa_media_conv(name)));

drop policy if exists wa_media_insert on storage.objects;
create policy wa_media_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'wa-media'
              and split_part(name, '/', 2) = 'out'
              and name !~ '\.\.'
              and public.wa_can_see(public.wa_media_conv(name)));

-- tipo da Meta para o arquivo (null = não aceito) e tamanho máximo em bytes
create or replace function public.wa_media_kind(p_mime text)
returns text
language sql
immutable
set search_path = public
as $$
  select case lower(split_part(coalesce(p_mime, ''), ';', 1))
    when 'image/jpeg' then 'image' when 'image/png' then 'image'
    when 'video/mp4' then 'video' when 'video/3gpp' then 'video'
    when 'audio/aac' then 'audio' when 'audio/mp4' then 'audio' when 'audio/mpeg' then 'audio' when 'audio/amr' then 'audio' when 'audio/ogg' then 'audio'
    when 'application/pdf' then 'document' when 'application/msword' then 'document'
    when 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' then 'document'
    when 'application/vnd.ms-excel' then 'document'
    when 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' then 'document'
    when 'application/vnd.ms-powerpoint' then 'document'
    when 'application/vnd.openxmlformats-officedocument.presentationml.presentation' then 'document'
    when 'text/plain' then 'document'
  end;
$$;

create or replace function public.wa_media_max_bytes(p_kind text)
returns bigint
language sql
immutable
set search_path = public
as $$
  select case p_kind when 'image' then 5242880 when 'video' then 16777216 when 'audio' then 16777216 when 'document' then 20971520 else 0 end::bigint;
$$;

create or replace function public.wa_enqueue_media(p_conv uuid, p_path text, p_name text, p_caption text default '')
returns table(message_id uuid, phone text, is_test boolean, lead_id uuid, media_type text, media_path text, media_mime text, media_name text, caption text)
language plpgsql
security definer
set search_path = public, storage
as $$
declare
  v_conv public.wa_conversations%rowtype;
  v_obj storage.objects%rowtype;
  v_mime text; v_kind text; v_size bigint;
  v_name text := left(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 150);
  v_cap text := btrim(coalesce(p_caption, ''));
  v_id uuid; v_prev text;
begin
  if auth.uid() is null then raise exception 'sem_login'; end if;
  if not public.wa_can_see(p_conv) then raise exception 'sem_acesso'; end if;
  if p_path is null or left(p_path, length(p_conv::text) + 5) <> p_conv::text || '/out/' or p_path ~ '\.\.' then raise exception 'arquivo_inexistente'; end if;
  if char_length(v_cap) > 1000 then raise exception 'legenda_longa'; end if;

  select * into v_obj from storage.objects o where o.bucket_id = 'wa-media' and o.name = p_path;
  if not found then raise exception 'arquivo_inexistente'; end if;
  v_mime := lower(split_part(coalesce(v_obj.metadata ->> 'mimetype', ''), ';', 1));
  v_kind := public.wa_media_kind(v_mime);
  if v_kind is null then raise exception 'tipo_nao_aceito'; end if;
  v_size := coalesce((v_obj.metadata ->> 'size')::bigint, 0);
  if v_size <= 0 then raise exception 'arquivo_inexistente'; end if;
  if v_size > public.wa_media_max_bytes(v_kind) then raise exception 'arquivo_grande'; end if;
  if v_kind = 'audio' then v_cap := ''; end if;      -- a Meta não aceita legenda em áudio
  if v_name = '' then v_name := 'arquivo'; end if;

  select * into v_conv from public.wa_conversations c where c.id = p_conv for update;
  if v_conv.last_inbound_at is null or v_conv.last_inbound_at <= now() - interval '24 hours' then
    raise exception 'fora_da_janela';
  end if;

  insert into public.wa_messages (conversation_id, direction, body, msg_type, status, sent_by, media_path, media_mime, media_name, media_size)
  values (p_conv, 'out', v_cap, v_kind, 'queued', auth.uid(), p_path, v_mime, v_name, v_size)
  returning id into v_id;

  v_prev := case v_kind when 'image' then '📷 Foto' when 'video' then '🎬 Vídeo' when 'audio' then '🎧 Áudio' else '📎 ' || v_name end;
  update public.wa_conversations c
     set last_message_at = now(),
         preview = left(case when v_cap <> '' and v_kind <> 'document' then v_prev || ' ' || v_cap else v_prev end, 120)
   where c.id = p_conv;

  return query select v_id, v_conv.phone, v_conv.is_test, v_conv.lead_id, v_kind, p_path, v_mime, v_name, v_cap;
end;
$$;
revoke all on function public.wa_enqueue_media(uuid, text, text, text) from public, anon;
grant execute on function public.wa_enqueue_media(uuid, text, text, text) to authenticated, service_role;

-- webhook: liga o arquivo baixado da Meta à mensagem recebida (só a chave de serviço)
create or replace function public.wa_attach_media(p_wa_message_id text, p_path text, p_mime text, p_name text, p_size bigint)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare n int;
begin
  update public.wa_messages
     set media_path = p_path, media_mime = left(lower(coalesce(p_mime, '')), 120), media_name = left(coalesce(p_name, ''), 150), media_size = p_size
   where wa_message_id = p_wa_message_id and direction = 'in' and media_path is null;
  get diagnostics n = row_count;
  return n > 0;
end;
$$;
revoke all on function public.wa_attach_media(text, text, text, text, bigint) from public, anon, authenticated;
grant execute on function public.wa_attach_media(text, text, text, text, bigint) to service_role;

revoke all on function public.wa_media_conv(text), public.wa_media_kind(text), public.wa_media_max_bytes(text) from public, anon;
grant execute on function public.wa_media_conv(text), public.wa_media_kind(text), public.wa_media_max_bytes(text) to authenticated, service_role;
