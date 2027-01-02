-- Fotos privadas (lote C, item 06): o bucket deixa de ser público e o Storage só entrega ou
-- aceita um arquivo quando uma função booleana permite. Novos envios usam o caminho opaco
-- <uuid>.jpg (a dona fica só em storage.objects.owner_id); relatar confere o dono e o reuso;
-- fotos_para_limpar lista o que a retenção permite apagar (24 h órfã, 30 dias as demais).

insert into public.config (chave, valor) values ('fotos_por_dia', 20)
on conflict (chave) do nothing;

update storage.buckets set public = false where id = 'fotos';

-- foto_legivel e fotos_para_limpar procuram relatos pelo arquivo
create index if not exists relatos_foto_path_idx on public.relatos (foto_path) where foto_path is not null;

-- ===== leitura =====
-- Verdadeiro quando um relato não oculto, de um problema aberto ou resolvido, aponta para o
-- arquivo e o autor é visível ao chamador (conta válida, ou a própria conta em observação) e não
-- foi excluído; ou quando o chamador é admin com o segundo fator (a mesma regra de
-- app.exigir_admin, em forma booleana).
create or replace function public.foto_legivel(p_name text) returns boolean
language sql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
  select exists (
           select 1
             from public.relatos r
             join public.problemas pr on pr.id = r.problema_id
             join public.perfis pf on pf.id = r.usuario_id
            where r.foto_path = p_name
              and not r.oculto
              and pr.status in ('aberto', 'resolvido')
              and not pf.excluido
              and app.visivel_ao_chamador(r.usuario_id))
      or (auth.uid() is not null
          and exists (select 1 from public.perfis pf
                       where pf.id = auth.uid() and pf.admin and not pf.banido and not pf.excluido)
          and (app.cfg('admin_exige_mfa') = 0 or app.sessao_aal2()))
$$;

revoke all on function public.foto_legivel(text) from public;
grant execute on function public.foto_legivel(text) to anon, authenticated;

-- ===== envio =====
-- Só o caminho opaco <uuid>.jpg, com login, e no máximo config.fotos_por_dia arquivos da conta
-- nas últimas 24 horas (relógio do Storage: now()).
create or replace function public.foto_envio_permitido(p_name text) returns boolean
language sql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
  select auth.uid() is not null
     and p_name ~ '^[0-9a-f-]{36}\.jpg$'
     and (select count(*) from storage.objects o
           where o.bucket_id = 'fotos'
             and o.owner_id = auth.uid()::text
             and o.created_at > now() - interval '24 hours') < app.cfg('fotos_por_dia')
$$;

revoke all on function public.foto_envio_permitido(text) from public;
grant execute on function public.foto_envio_permitido(text) to anon, authenticated;

-- ===== políticas do Storage =====
drop policy if exists fotos_insert_propria_pasta on storage.objects;
drop policy if exists fotos_insert on storage.objects;
drop policy if exists fotos_select on storage.objects;

create policy fotos_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'fotos' and public.foto_envio_permitido(name));

create policy fotos_select on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'fotos' and public.foto_legivel(name));

-- ===== relatar: só a checagem da foto (passo 3) muda =====
create or replace function public.relatar(
  p_categoria public.categoria,
  p_lat float8,
  p_lng float8,
  p_user_lat float8,
  p_user_lng float8,
  p_descricao text default null,
  p_foto_path text default null,
  p_problema_id uuid default null,
  p_recusados uuid[] default null
) returns uuid
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid;
  v_pino geography;
  v_problema public.problemas%rowtype;
begin
  -- 1. quem e onde
  v_uid := app.exigir_usuario_apto();
  -- Com problema conhecido só a pessoa é checada (o problema já está dentro da cidade e o pino
  -- enviado é ignorado); sem ele, o pino e a pessoa.
  if not coalesce(app.dentro_da_area(app.ponto_de(p_user_lat, p_user_lng)), false)
     or (p_problema_id is null and not coalesce(app.dentro_da_area(app.ponto_de(p_lat, p_lng)), false)) then
    raise exception 'fora_da_area';
  end if;
  if p_problema_id is not null and coalesce(cardinality(p_recusados), 0) > 0 then
    raise exception 'parametros_invalidos';
  end if;
  -- Trava por usuário antes de contar: sem ela, N relatos simultâneos do mesmo usuário
  -- (categorias ou lugares diferentes) leem a mesma contagem e todos passam do limite diário.
  -- Ordem fixa em todo caminho: trava do usuário primeiro, depois a da categoria (passo 4).
  perform pg_advisory_xact_lock(hashtext('relatar_usuario:' || v_uid::text));
  if p_problema_id is null then
    v_pino := app.ponto_de(p_lat, p_lng);
    perform app.exigir_presenca(v_pino, p_user_lat, p_user_lng);
  end if;

  -- 2. limite diário (dia de São Paulo)
  if (select count(*) from public.relatos r
       where r.usuario_id = v_uid
         and (r.criado_em at time zone 'America/Sao_Paulo')::date = app.hoje())
     >= app.cfg('limite_relatos_dia') then
    raise exception 'limite_diario';
  end if;

  -- 3. a foto precisa ser <uuid>.jpg (caminho opaco), um arquivo do bucket fotos enviado por
  -- quem relata há menos de 24 horas. A trava do usuário (passo 1) serializa dois envios da
  -- mesma pessoa; o dono impede que outra conta use o mesmo arquivo; o prazo impede anexar uma
  -- órfã que a limpeza já pode apagar (fotos_para_limpar).
  if p_foto_path is not null and (
       p_foto_path !~ '^[0-9a-f-]{36}\.jpg$'
       or not exists (select 1 from storage.objects o
                       where o.bucket_id = 'fotos' and o.name = p_foto_path
                         and o.owner_id = v_uid::text
                         and o.created_at > now() - interval '24 hours')) then
    raise exception 'foto_invalida';
  end if;
  -- Arquivo já usado por um relato: como o dono confere acima, o relato é de quem chama. É o
  -- mesmo envio repetido depois de uma resposta perdida, e o app trata ja_relatou como sucesso.
  if p_foto_path is not null and exists (select 1 from public.relatos r where r.foto_path = p_foto_path) then
    raise exception 'ja_relatou';
  end if;

  -- 4. serializa relatos da mesma categoria para não criar duplicados
  perform pg_advisory_xact_lock(hashtext('relatar:' || p_categoria::text));

  -- 5. escolha do problema
  if p_problema_id is not null then
    select * into v_problema from public.problemas pr where pr.id = p_problema_id for update;
    if v_problema.id is null then
      raise exception 'nao_encontrado';
    end if;
    if v_problema.categoria <> p_categoria
       or not app.agrupavel(v_problema.status, v_problema.resolvido_em) then
      raise exception 'problema_incompativel';
    end if;
    if not ST_DWithin(v_problema.ponto, app.ponto_de(p_user_lat, p_user_lng), app.cfg('raio_presenca_m')) then
      raise exception 'fora_do_raio';
    end if;
    -- o relato guarda o ponto do problema, nunca o pino enviado nem a posição da pessoa
    v_pino := v_problema.ponto;
  else
    select * into v_problema
      from public.problemas pr
     where pr.categoria = p_categoria
       and app.agrupavel(pr.status, pr.resolvido_em)
       and ST_DWithin(pr.ponto, v_pino, app.cfg('raio_agrupamento_m'))
       -- só candidatos que a pessoa também vê em problemas_proximos (dentro do raio de presença)
       and ST_DWithin(pr.ponto, app.ponto_de(p_user_lat, p_user_lng), app.cfg('raio_presenca_m'))
       and (coalesce(cardinality(p_recusados), 0) = 0 or pr.id <> all(p_recusados))
     order by ST_Distance(pr.ponto, v_pino), pr.criado_em, pr.id
     limit 1
     for update;
    -- "Não, é aqui": nenhum recusado (p_recusados, todos os já recusados no fluxo) é reaberto. Se outro problema parecido apareceu, nada é
    -- gravado: toque repetido (já há relato nele) dá ja_relatou, o resto pede conferência.
    if coalesce(cardinality(p_recusados), 0) > 0 and v_problema.id is not null then
      if exists (select 1 from public.relatos r
                  where r.problema_id = v_problema.id and r.ciclo = v_problema.ciclo_atual
                    and r.usuario_id = v_uid) then
        raise exception 'ja_relatou';
      end if;
      raise exception 'outro_parecido';
    end if;
  end if;

  -- 6. nenhum: problema novo, pendente, com o ponto deste relato
  if v_problema.id is null then
    insert into public.problemas (categoria, ponto, bairro_id, status, criado_em)
    values (p_categoria, v_pino, app.bairro_de(v_pino), 'pendente', app.agora())
    returning * into v_problema;
    insert into public.ciclos (problema_id, numero, inicio)
    values (v_problema.id, 1, app.agora());
    insert into public.eventos (problema_id, ciclo, tipo, criado_em)
    values (v_problema.id, 1, 'relatado', app.agora());
  end if;

  -- 6b. resolvido há até dias_reabrir (app.agrupavel): um relato válido basta para reabrir.
  -- A linha do problema já está travada (for update) no passo 5. Conta em observação não reabre:
  -- o relato dela fica no ciclo atual e o problema segue resolvido para todos (ela inclusive).
  if v_problema.status = 'resolvido' and app.conta_valida(v_uid) then
    perform app.reabrir(v_problema.id);
    select * into v_problema from public.problemas pr where pr.id = v_problema.id;
  end if;

  -- 7. um relato por usuário por ciclo
  if exists (select 1 from public.relatos r
              where r.problema_id = v_problema.id and r.ciclo = v_problema.ciclo_atual and r.usuario_id = v_uid) then
    raise exception 'ja_relatou';
  end if;
  insert into public.relatos (problema_id, ciclo, usuario_id, categoria, ponto, descricao, foto_path, criado_em)
  values (v_problema.id, v_problema.ciclo_atual, v_uid, p_categoria, v_pino,
          nullif(btrim(p_descricao), ''), p_foto_path, app.agora());

  -- 8. publicação ou pontos imediatos (reaberto já está aberto: +10 só para quem nunca teve;
  -- conta em observação não ganha pontos novos)
  if v_problema.status = 'pendente' then
    -- pendente está sempre no ciclo 1. Com a validação por sorteio ligada, relatos não publicam:
    -- quem publica é responder_pergunta (app.avaliar_pendente).
    if app.cfg('validacao_sorteio') = 0
       and app.relatores_validos(v_problema.id, v_problema.ciclo_atual) >= app.cfg('relatos_para_publicar') then
      perform app.tentar_publicar(v_problema.id);
    end if;
  elsif v_problema.status = 'aberto' and app.conta_valida(v_uid) then
    insert into public.pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
    select v_uid, v_problema.id, v_problema.ciclo_atual, 'relato', 10, app.agora()
     where not exists (select 1 from public.pontos_lancamentos l
                        where l.usuario_id = v_uid and l.problema_id = v_problema.id and l.tipo = 'relato');
  end if;

  -- 9. regras de observação (a ação já foi aceita; a trava deste problema está em mãos)
  perform app.checar_regras_na_hora(v_uid, v_problema.id);

  return v_problema.id;
end;
$$;

revoke all on function public.relatar(public.categoria, float8, float8, float8, float8, text, text, uuid, uuid[]) from public;
grant execute on function public.relatar(public.categoria, float8, float8, float8, float8, text, text, uuid, uuid[]) to anon, authenticated;

-- ===== retenção =====
-- Primeira vez que a limpeza viu a foto oculta, expirada ou de conta excluída.
create table public.fotos_retencao (
  path text primary key,
  motivo text not null,
  desde timestamptz not null
);
alter table public.fotos_retencao enable row level security;
revoke all on public.fotos_retencao from public, anon, authenticated, service_role;

-- Lista os arquivos do bucket fotos que deixaram de ser servidos:
-- - 'orfa': nenhum relato aponta para ele; apagável 24 horas depois do envio (created_at);
-- - 'oculta', 'expirada', 'conta_excluida': todos os relatos que apontam para ele estão nesse
--   estado; apagável 30 dias depois de fotos_retencao.desde (gravado na primeira vez que aparece).
-- Uma foto com algum relato ainda servido (ou que pode voltar a ser, como pendente, banido ou em
-- observação) nunca aparece, e a linha de retenção dela é removida. Escreve em fotos_retencao,
-- por isso é volatile. Só o service_role (script local de limpeza) executa.
create or replace function public.fotos_para_limpar()
returns table (path text, bytes bigint, motivo text, apagavel boolean)
language plpgsql volatile security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  create temp table if not exists pg_temp._fotos_limpar (
    path text primary key, bytes bigint, motivo text, criado timestamptz
  ) on commit drop;
  truncate pg_temp._fotos_limpar;

  insert into pg_temp._fotos_limpar (path, bytes, motivo, criado)
  select o.name,
         (o.metadata ->> 'size')::bigint,
         case
           when m.n is null then 'orfa'
           when m.vivos > 0 then null
           when m.ocultos > 0 then 'oculta'
           when m.expirados > 0 then 'expirada'
           else 'conta_excluida'
         end,
         o.created_at
    from storage.objects o
    left join lateral (
      select count(*) as n,
             count(*) filter (where not r.oculto and pr.status <> 'expirado' and not pf.excluido) as vivos,
             count(*) filter (where r.oculto) as ocultos,
             count(*) filter (where not r.oculto and pr.status = 'expirado') as expirados
        from public.relatos r
        join public.problemas pr on pr.id = r.problema_id
        join public.perfis pf on pf.id = r.usuario_id
       where r.foto_path = o.name
      having count(*) > 0
    ) m on true
   where o.bucket_id = 'fotos';

  delete from pg_temp._fotos_limpar t where t.motivo is null;

  -- quem voltou a ser servido (ou mudou de estado para órfã) perde o registro antigo
  delete from public.fotos_retencao fr
   where not exists (select 1 from pg_temp._fotos_limpar t
                      where t.path = fr.path and t.motivo <> 'orfa');

  insert into public.fotos_retencao as fr (path, motivo, desde)
  select t.path, t.motivo, now() from pg_temp._fotos_limpar t where t.motivo <> 'orfa'
  on conflict on constraint fotos_retencao_pkey do update set motivo = excluded.motivo;

  return query
    select t.path, t.bytes, t.motivo,
           case when t.motivo = 'orfa' then t.criado < now() - interval '24 hours'
                else fr.desde < now() - interval '30 days' end
      from pg_temp._fotos_limpar t
      left join public.fotos_retencao fr on fr.path = t.path
     order by t.path;
end;
$$;

revoke all on function public.fotos_para_limpar() from public, anon, authenticated;
grant execute on function public.fotos_para_limpar() to service_role;
