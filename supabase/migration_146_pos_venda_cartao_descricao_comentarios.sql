-- ============================================================
-- MIGRAÇÃO 146 — Pós-venda: janela do cartão com descrição, comentários e atividade
-- • posvenda_alunos.descricao: texto livre do cartão.
-- • posvenda_atividade: comentários da equipe + histórico automático (entrada no quadro, mudança de etapa,
--   item marcado/desmarcado), preenchido por gatilhos (nenhuma função existente foi alterada).
-- • checklists próprios do cartão (criar em branco ou copiando itens de uma etapa/coluna ou de outro cartão).
-- • etiquetas, prazo (data) e membros do cartão; pv_cartao_salvar, pv_membros_listar, pv_comentar, pv_atividade_listar.
-- ============================================================
alter table public.posvenda_alunos add column if not exists descricao text not null default '';
alter table public.posvenda_alunos add column if not exists etiquetas jsonb not null default '[]'::jsonb;  -- [{"cor":"#hex","nome":"texto"}]
alter table public.posvenda_alunos add column if not exists prazo date;
alter table public.posvenda_alunos add column if not exists membros uuid[] not null default '{}';

create table if not exists public.posvenda_atividade (
  id uuid primary key default gen_random_uuid(),
  enrollment_id uuid not null references public.enrollments(id) on delete cascade,
  tipo text not null check (tipo in ('comentario', 'atividade')),
  texto text not null,
  autor_id uuid references public.profiles(id) on delete set null,
  autor_nome text,
  created_at timestamptz not null default now()
);
create index if not exists posvenda_atividade_enr_idx on public.posvenda_atividade (enrollment_id, created_at desc);

alter table public.posvenda_atividade enable row level security;
drop policy if exists posvenda_atividade_select on public.posvenda_atividade;
create policy posvenda_atividade_select on public.posvenda_atividade for select to authenticated using (public.pv_pode_ver());
-- escrita só pelas funções/gatilhos

create or replace function public.pv_log(p_enr uuid, p_tipo text, p_texto text)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_nome text;
begin
  select name into v_nome from public.profiles where id = auth.uid();
  insert into public.posvenda_atividade (enrollment_id, tipo, texto, autor_id, autor_nome)
    values (p_enr, p_tipo, p_texto, auth.uid(), coalesce(v_nome, 'Sistema'));
end;
$$;
revoke all on function public.pv_log(uuid, text, text) from public, anon, authenticated;

-- histórico automático
create or replace function public.pv_trg_aluno_log()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare v_novo text; v_velho text;
begin
  if tg_op = 'INSERT' then
    select nome into v_novo from public.posvenda_etapas where id = new.etapa_id;
    perform public.pv_log(new.enrollment_id, 'atividade', 'adicionou este cartão a ' || coalesce(v_novo, 'uma etapa'));
  elsif new.etapa_id is distinct from old.etapa_id then
    select nome into v_novo from public.posvenda_etapas where id = new.etapa_id;
    select nome into v_velho from public.posvenda_etapas where id = old.etapa_id;
    perform public.pv_log(new.enrollment_id, 'atividade', 'moveu este cartão de ' || coalesce(v_velho, '?') || ' para ' || coalesce(v_novo, '?'));
  end if;
  return null;
end;
$$;
drop trigger if exists pv_aluno_log on public.posvenda_alunos;
create trigger pv_aluno_log after insert or update on public.posvenda_alunos
  for each row execute function public.pv_trg_aluno_log();

create or replace function public.pv_trg_progresso_log()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare v_txt text;
begin
  if tg_op = 'INSERT' then
    select texto into v_txt from public.posvenda_itens where id = new.item_id;
    perform public.pv_log(new.enrollment_id, 'atividade', 'concluiu o item "' || coalesce(v_txt, '?') || '"');
  else
    select texto into v_txt from public.posvenda_itens where id = old.item_id;
    if v_txt is not null then
      perform public.pv_log(old.enrollment_id, 'atividade', 'desmarcou o item "' || v_txt || '"');
    end if;
  end if;
  return null;
end;
$$;
drop trigger if exists pv_progresso_log on public.posvenda_progresso;
create trigger pv_progresso_log after insert or delete on public.posvenda_progresso
  for each row execute function public.pv_trg_progresso_log();

-- funções chamadas pela tela
-- p_campos aceita qualquer combinação de: descricao (texto), etiquetas (lista), prazo (data ou null), membros (lista de ids)
create or replace function public.pv_cartao_salvar(p_enrollment uuid, p_campos jsonb)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_ant public.posvenda_alunos; v_membros uuid[]; v_nomes text;
begin
  if not public.pv_pode_editar() then raise exception 'sem_permissao'; end if;
  select * into v_ant from public.posvenda_alunos where enrollment_id = p_enrollment;
  if v_ant.enrollment_id is null then raise exception 'aluno_nao_encontrado'; end if;
  if p_campos ? 'descricao' then
    update public.posvenda_alunos set descricao = left(coalesce(p_campos->>'descricao', ''), 5000) where enrollment_id = p_enrollment;
  end if;
  if p_campos ? 'etiquetas' then
    update public.posvenda_alunos set etiquetas = coalesce((
      select jsonb_agg(jsonb_build_object('cor', left(coalesce(x->>'cor', '#6b7280'), 9), 'nome', left(coalesce(x->>'nome', ''), 40)))
        from jsonb_array_elements(case when jsonb_typeof(p_campos->'etiquetas') = 'array' then p_campos->'etiquetas' else '[]'::jsonb end) x), '[]'::jsonb)
     where enrollment_id = p_enrollment;
  end if;
  if p_campos ? 'prazo' then
    update public.posvenda_alunos set prazo = nullif(p_campos->>'prazo', '')::date where enrollment_id = p_enrollment;
    perform public.pv_log(p_enrollment, 'atividade',
      case when nullif(p_campos->>'prazo', '') is null then 'removeu a data do cartão'
           else 'definiu a data do cartão para ' || to_char(nullif(p_campos->>'prazo', '')::date, 'DD/MM/YYYY') end);
  end if;
  if p_campos ? 'membros' then
    select coalesce(array_agg(pr.id), '{}') into v_membros from public.profiles pr
     where pr.id::text in (select jsonb_array_elements_text(case when jsonb_typeof(p_campos->'membros') = 'array' then p_campos->'membros' else '[]'::jsonb end));
    update public.posvenda_alunos set membros = v_membros where enrollment_id = p_enrollment;
    select string_agg(name, ', ') into v_nomes from public.profiles where id = any(v_membros);
    perform public.pv_log(p_enrollment, 'atividade', case when v_nomes is null then 'removeu todos os membros do cartão' else 'definiu os membros: ' || v_nomes end);
  end if;
end;
$$;

-- todos os usuários ativos do sistema podem ser marcados como membros de um cartão
create or replace function public.pv_membros_listar()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.pv_pode_ver() then raise exception 'sem_permissao'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name)
                     from public.profiles where active), '[]'::jsonb);
end;
$$;

create or replace function public.pv_comentar(p_enrollment uuid, p_texto text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.pv_pode_editar() then raise exception 'sem_permissao'; end if;
  if trim(coalesce(p_texto, '')) = '' then raise exception 'nome_obrigatorio'; end if;
  if not exists (select 1 from public.posvenda_alunos where enrollment_id = p_enrollment) then raise exception 'aluno_nao_encontrado'; end if;
  perform public.pv_log(p_enrollment, 'comentario', left(trim(p_texto), 3000));
end;
$$;

create or replace function public.pv_atividade_listar(p_enrollment uuid)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.pv_pode_ver() then raise exception 'sem_permissao'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'tipo', a.tipo, 'texto', a.texto, 'autor', a.autor_nome, 'em', a.created_at) order by a.created_at desc)
                     from (select * from public.posvenda_atividade where enrollment_id = p_enrollment order by created_at desc limit 200) a), '[]'::jsonb);
end;
$$;


-- ---------- checklists próprios do cartão ----------
create table if not exists public.posvenda_cartao_checklists (
  id uuid primary key default gen_random_uuid(),
  enrollment_id uuid not null references public.enrollments(id) on delete cascade,
  titulo text not null default 'Checklist',
  ordem integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists posvenda_cartao_checklists_enr_idx on public.posvenda_cartao_checklists (enrollment_id, ordem);
create table if not exists public.posvenda_cartao_itens (
  id uuid primary key default gen_random_uuid(),
  checklist_id uuid not null references public.posvenda_cartao_checklists(id) on delete cascade,
  texto text not null,
  feito boolean not null default false,
  ordem integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists posvenda_cartao_itens_ck_idx on public.posvenda_cartao_itens (checklist_id, ordem);
alter table public.posvenda_cartao_checklists enable row level security;
alter table public.posvenda_cartao_itens enable row level security;
drop policy if exists posvenda_cartao_checklists_select on public.posvenda_cartao_checklists;
create policy posvenda_cartao_checklists_select on public.posvenda_cartao_checklists for select to authenticated using (public.pv_pode_ver());
drop policy if exists posvenda_cartao_itens_select on public.posvenda_cartao_itens;
create policy posvenda_cartao_itens_select on public.posvenda_cartao_itens for select to authenticated using (public.pv_pode_ver());

-- p_copiar: null | {"tipo":"etapa","id":"<etapa>"} | {"tipo":"cartao","id":"<checklist de outro cartão>"}; copia só os textos (itens novos, desmarcados)
create or replace function public.pv_checklist_criar(p_enrollment uuid, p_titulo text, p_copiar jsonb default null)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare v_id uuid := gen_random_uuid(); v_ord integer; v_titulo text := left(coalesce(nullif(trim(p_titulo), ''), 'Checklist'), 120);
begin
  if not public.pv_pode_editar() then raise exception 'sem_permissao'; end if;
  if not exists (select 1 from public.posvenda_alunos where enrollment_id = p_enrollment) then raise exception 'aluno_nao_encontrado'; end if;
  select coalesce(max(ordem), 0) + 10 into v_ord from public.posvenda_cartao_checklists where enrollment_id = p_enrollment;
  insert into public.posvenda_cartao_checklists (id, enrollment_id, titulo, ordem) values (v_id, p_enrollment, v_titulo, v_ord);
  if p_copiar is not null and p_copiar->>'tipo' = 'etapa' then
    insert into public.posvenda_cartao_itens (checklist_id, texto, ordem)
      select v_id, i.texto, i.ordem from public.posvenda_itens i where i.etapa_id = (p_copiar->>'id')::uuid;
  elsif p_copiar is not null and p_copiar->>'tipo' = 'cartao' then
    insert into public.posvenda_cartao_itens (checklist_id, texto, ordem)
      select v_id, i.texto, i.ordem from public.posvenda_cartao_itens i where i.checklist_id = (p_copiar->>'id')::uuid;
  end if;
  perform public.pv_log(p_enrollment, 'atividade', 'adicionou o checklist "' || v_titulo || '"');
  return v_id;
end;
$$;

create or replace function public.pv_checklist_excluir(p_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_enr uuid; v_t text;
begin
  if not public.pv_pode_editar() then raise exception 'sem_permissao'; end if;
  select enrollment_id, titulo into v_enr, v_t from public.posvenda_cartao_checklists where id = p_id;
  if v_enr is null then raise exception 'item_nao_encontrado'; end if;
  delete from public.posvenda_cartao_checklists where id = p_id;
  perform public.pv_log(v_enr, 'atividade', 'removeu o checklist "' || v_t || '"');
end;
$$;

create or replace function public.pv_checklist_renomear(p_id uuid, p_titulo text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.pv_pode_editar() then raise exception 'sem_permissao'; end if;
  if trim(coalesce(p_titulo, '')) = '' then raise exception 'nome_obrigatorio'; end if;
  update public.posvenda_cartao_checklists set titulo = left(trim(p_titulo), 120) where id = p_id;
  if not found then raise exception 'item_nao_encontrado'; end if;
end;
$$;

create or replace function public.pv_ck_item_adicionar(p_checklist uuid, p_texto text)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare v_id uuid := gen_random_uuid(); v_ord integer;
begin
  if not public.pv_pode_editar() then raise exception 'sem_permissao'; end if;
  if trim(coalesce(p_texto, '')) = '' then raise exception 'nome_obrigatorio'; end if;
  if not exists (select 1 from public.posvenda_cartao_checklists where id = p_checklist) then raise exception 'item_nao_encontrado'; end if;
  select coalesce(max(ordem), 0) + 10 into v_ord from public.posvenda_cartao_itens where checklist_id = p_checklist;
  insert into public.posvenda_cartao_itens (id, checklist_id, texto, ordem) values (v_id, p_checklist, left(trim(p_texto), 300), v_ord);
  return v_id;
end;
$$;

create or replace function public.pv_ck_item_marcar(p_item uuid, p_feito boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_enr uuid; v_t text;
begin
  if not public.pv_pode_editar() then raise exception 'sem_permissao'; end if;
  select c.enrollment_id, i.texto into v_enr, v_t from public.posvenda_cartao_itens i join public.posvenda_cartao_checklists c on c.id = i.checklist_id where i.id = p_item;
  if v_enr is null then raise exception 'item_nao_encontrado'; end if;
  update public.posvenda_cartao_itens set feito = coalesce(p_feito, false) where id = p_item;
  perform public.pv_log(v_enr, 'atividade', case when p_feito then 'concluiu o item "' else 'desmarcou o item "' end || v_t || '"');
end;
$$;

create or replace function public.pv_ck_item_renomear(p_item uuid, p_texto text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.pv_pode_editar() then raise exception 'sem_permissao'; end if;
  if trim(coalesce(p_texto, '')) = '' then raise exception 'nome_obrigatorio'; end if;
  update public.posvenda_cartao_itens set texto = left(trim(p_texto), 300) where id = p_item;
  if not found then raise exception 'item_nao_encontrado'; end if;
end;
$$;

create or replace function public.pv_ck_item_excluir(p_item uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.pv_pode_editar() then raise exception 'sem_permissao'; end if;
  delete from public.posvenda_cartao_itens where id = p_item;
end;
$$;

-- pv_listar passa a devolver a descrição
create or replace function public.pv_listar()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare v_etapas jsonb; v_alunos jsonb;
begin
  if not public.pv_pode_ver() then raise exception 'sem_permissao'; end if;
  select coalesce(jsonb_agg(x order by ord), '[]'::jsonb) into v_etapas from (
    select e.ordem as ord, jsonb_build_object(
      'id', e.id, 'ordem', e.ordem, 'nome', e.nome, 'responsavel', e.responsavel,
      'itens', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'ordem', i.ordem, 'texto', i.texto) order by i.ordem)
                           from public.posvenda_itens i where i.etapa_id = e.id), '[]'::jsonb)) as x
      from public.posvenda_etapas e
  ) s;
  select coalesce(jsonb_agg(y order by y->>'name'), '[]'::jsonb) into v_alunos from (
    select jsonb_build_object(
      'enrollment_id', en.id, 'name', en.name, 'school', en.school, 'turno', en.turno,
      'arrival_date', en.arrival_date, 'arrival_time', en.arrival_time,
      'passport_expiry_date', en.passport_expiry_date, 'pre_embark_at', en.pre_embark_at,
      'etapa_id', pa.etapa_id, 'etapa_em', pa.etapa_em, 'descricao', pa.descricao,
      'etiquetas', pa.etiquetas, 'prazo', pa.prazo, 'membros', to_jsonb(pa.membros),
      'checklists', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'titulo', c.titulo,
          'itens', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'texto', i.texto, 'feito', i.feito) order by i.ordem)
                               from public.posvenda_cartao_itens i where i.checklist_id = c.id), '[]'::jsonb)) order by c.ordem)
                            from public.posvenda_cartao_checklists c where c.enrollment_id = en.id), '[]'::jsonb),
      'feitos', coalesce((select jsonb_agg(p.item_id) from public.posvenda_progresso p where p.enrollment_id = en.id), '[]'::jsonb)) as y
      from public.posvenda_alunos pa
      join public.enrollments en on en.id = pa.enrollment_id
  ) t;
  return jsonb_build_object('etapas', v_etapas, 'alunos', v_alunos);
end;
$$;

revoke all on function public.pv_checklist_criar(uuid, text, jsonb), public.pv_checklist_excluir(uuid), public.pv_checklist_renomear(uuid, text),
  public.pv_ck_item_adicionar(uuid, text), public.pv_ck_item_marcar(uuid, boolean), public.pv_ck_item_renomear(uuid, text), public.pv_ck_item_excluir(uuid) from public, anon;
grant execute on function public.pv_checklist_criar(uuid, text, jsonb), public.pv_checklist_excluir(uuid), public.pv_checklist_renomear(uuid, text),
  public.pv_ck_item_adicionar(uuid, text), public.pv_ck_item_marcar(uuid, boolean), public.pv_ck_item_renomear(uuid, text), public.pv_ck_item_excluir(uuid) to authenticated;
revoke all on function public.pv_cartao_salvar(uuid, jsonb), public.pv_membros_listar(), public.pv_comentar(uuid, text), public.pv_atividade_listar(uuid) from public, anon;
grant execute on function public.pv_cartao_salvar(uuid, jsonb), public.pv_membros_listar(), public.pv_comentar(uuid, text), public.pv_atividade_listar(uuid) to authenticated;
