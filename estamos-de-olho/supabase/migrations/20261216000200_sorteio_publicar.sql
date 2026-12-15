-- Validação por sorteio, parte 2: responder a pergunta e publicar pendentes por confirmações
-- sorteadas. Com validacao_sorteio = 1, relatar não publica mais; quem publica (ou descarta, ou
-- põe em análise por empate) é responder_pergunta. A posição de quem responde não é gravada.

-- ===== pontos: +5 para a resposta sorteada que acompanhou o desfecho =====
alter table public.pontos_lancamentos drop constraint pontos_lancamentos_tipo_check;
alter table public.pontos_lancamentos add constraint pontos_lancamentos_tipo_check
  check (tipo in ('relato', 'pioneiro', 'confirmacao', 'estorno_confirmacao', 'confirmacao_sorteada'));
create unique index pontos_lancamentos_confirmacao_sorteada
  on public.pontos_lancamentos (usuario_id, problema_id, ciclo) where tipo = 'confirmacao_sorteada';

-- Publicado pelas respostas sorteadas: guarda o limiar de Sim em vigor (null = publicado por
-- relatos, regra antiga) e se foi o admin que desempatou (aí S > N não é exigido).
-- O recálculo (contas em observação, banidas) usa estas colunas para manter ou despublicar.
alter table public.problemas
  add column publicado_sorteio_limiar int,
  add column publicado_sorteio_admin boolean not null default false;

-- Respostas p_resposta de pessoas sorteadas no ciclo, só de contas que ainda são válidas.
-- p_tipo separa as perguntas de publicar das de "continua lá?" (o ciclo não muda ao publicar).
create function app.sorteadas(p_problema uuid, p_ciclo int, p_resposta text, p_tipo text default 'publicar')
returns int
language sql stable
set search_path = public, app, pg_temp
as $$
  select count(distinct s.usuario_id)::int
    from public.sorteios s
   where s.problema_id = p_problema and s.ciclo = p_ciclo and s.tipo = p_tipo
     and s.sorteada and s.resposta = p_resposta
     and app.conta_valida(s.usuario_id)
$$;

-- Como o chamador vê os Sim sorteados: quem está em observação vê o próprio Sim contado.
create function app.sorteadas_vis(p_problema uuid, p_ciclo int) returns int
language sql stable
set search_path = public, app, pg_temp
as $$
  select app.sorteadas(p_problema, p_ciclo, 'sim')
       + case when app.e_observado_chamador()
                and exists (select 1 from public.sorteios s
                             where s.problema_id = p_problema and s.ciclo = p_ciclo
                               and s.tipo = 'publicar' and s.sorteada and s.resposta = 'sim'
                               and s.usuario_id = auth.uid()) then 1 else 0 end
$$;

-- +5 de confirmacao_sorteada para cada resposta sorteada igual a p_resposta no ciclo atual.
-- Conta em observação não ganha pontos novos (como em relatar).
create function app.pontuar_sorteadas(p_problema uuid, p_resposta text, p_tipo text default 'publicar')
returns void
language sql
set search_path = public, app, pg_temp
as $$
  insert into public.pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
  select distinct s.usuario_id, pr.id, pr.ciclo_atual, 'confirmacao_sorteada', 5, app.agora()
    from public.problemas pr
    join public.sorteios s on s.problema_id = pr.id and s.ciclo = pr.ciclo_atual
   where pr.id = p_problema and s.tipo = p_tipo and s.sorteada and s.resposta = p_resposta
     and app.conta_valida(s.usuario_id)
  on conflict do nothing
$$;

-- Desfecho de um pendente pelas respostas sorteadas. O chamador já travou a linha.
--   publicar:  S >= confirmacoes_sorteadas_publicar, S > N e ao menos 1 relator válido;
--   empate:    S >= 2 e N >= 2 (sem publicar): em análise, motivo publicacao;
--   descartar: N >= nao_para_descartar e S = 0: expirado, com evento.
create function app.avaliar_pendente(p_problema uuid) returns void
language plpgsql
set search_path = public, app, pg_temp
as $$
declare
  v_pr public.problemas%rowtype;
  v_s int;
  v_n int;
begin
  select * into v_pr from public.problemas pr where pr.id = p_problema;
  if v_pr.id is null or v_pr.status <> 'pendente' or v_pr.em_analise then
    return;
  end if;

  v_s := app.sorteadas(p_problema, v_pr.ciclo_atual, 'sim');
  v_n := app.sorteadas(p_problema, v_pr.ciclo_atual, 'nao');

  if v_s >= app.cfg('confirmacoes_sorteadas_publicar') and v_s > v_n
     and app.relatores_validos(p_problema, v_pr.ciclo_atual) >= 1 then
    -- tentar_publicar mantém as regras de em análise (contas novas) e de recusa anterior
    if app.tentar_publicar(p_problema) then
      update public.problemas set publicado_sorteio_limiar = app.cfg('confirmacoes_sorteadas_publicar')::int
       where id = p_problema;
      perform app.pontuar_sorteadas(p_problema, 'sim');
    end if;
    return;
  end if;

  if v_s >= 2 and v_n >= 2 then
    -- um empate já recusado pelo admin só volta à fila com relato novo (como em tentar_publicar)
    if v_pr.analise_recusada_em is null or app.contribuicao_apos_recusa(p_problema, 'publicacao') then
      update public.problemas set em_analise = true, analise_motivo = 'publicacao' where id = p_problema;
    end if;
    return;
  end if;

  if v_n >= app.cfg('nao_para_descartar') and v_s = 0 then
    update public.problemas set status = 'expirado', em_analise = false, analise_motivo = null
     where id = p_problema;
    insert into public.eventos (problema_id, ciclo, tipo, criado_em)
    values (p_problema, v_pr.ciclo_atual, 'expirado', app.agora());
    perform app.pontuar_sorteadas(p_problema, 'nao');
  end if;
end;
$$;

-- Responde a pergunta sorteada. Devolve {status} com o status do problema depois da resposta.
create function public.responder_pergunta(
  p_sorteio_id uuid, p_resposta text, p_user_lat float8, p_user_lng float8
) returns jsonb
language plpgsql volatile security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_s public.sorteios%rowtype;
  v_pr public.problemas%rowtype;
begin
  if v_uid is null then
    raise exception 'nao_autenticado';
  end if;

  select * into v_s from public.sorteios s
   where s.id = p_sorteio_id and s.usuario_id = v_uid and s.sorteada;
  if v_s.id is null then
    raise exception 'nao_encontrado';
  end if;

  -- trava o problema antes da pergunta (mesma ordem de quem mexe no problema), depois relê a
  -- pergunta travada: duas respostas simultâneas não passam juntas
  select * into v_pr from public.problemas pr where pr.id = v_s.problema_id for update;
  select * into v_s from public.sorteios s where s.id = p_sorteio_id for update;

  if v_s.resposta is not null then
    raise exception 'ja_respondida';
  end if;
  if v_s.expira_em is null or v_s.expira_em <= app.agora() then
    raise exception 'pergunta_expirada';
  end if;
  if p_resposta is null or p_resposta not in ('sim', 'nao', 'nao_sei') then
    raise exception 'resposta_invalida';
  end if;
  perform app.exigir_presenca(v_pr.ponto, p_user_lat, p_user_lng);

  -- a pergunta pode ter sido sorteada antes de o problema mudar (publicado por outras respostas,
  -- em análise, expirado, reaberto em outro ciclo): a resposta não vale mais
  if v_s.tipo = 'publicar'
     and (v_pr.status <> 'pendente' or v_pr.em_analise or v_pr.ciclo_atual <> v_s.ciclo) then
    raise exception 'status_invalido';
  end if;

  update public.sorteios set resposta = p_resposta, respondida_em = app.agora()
   where id = v_s.id;

  if v_s.tipo = 'publicar' then
    perform app.avaliar_pendente(v_pr.id);
  end if;
  -- tipo 'continua': o desfecho de abertos vem na parte 3

  return jsonb_build_object('status', (select pr.status from public.problemas pr where pr.id = v_pr.id));
end;
$$;

revoke all on function public.responder_pergunta(uuid, text, float8, float8) from public;
grant execute on function public.responder_pergunta(uuid, text, float8, float8) to anon, authenticated;

-- ===== detalhe_problema: "S de limiar" confirmações sorteadas =====

create or replace function public.detalhe_problema(
  p_id uuid,
  p_user_lat float8 default null,
  p_user_lng float8 default null
) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_pr public.problemas%rowtype;
  v_vis boolean;
  v_pos geography;
  v_pendente boolean;
  v_confirmacoes int;
  v_observado boolean := app.e_observado_chamador();
begin
  select * into v_pr from public.problemas pr where pr.id = p_id;
  if not found or v_pr.status = 'expirado'
     or (v_pr.status = 'pendente' and not app.pode_ver_pendentes()) then
    raise exception 'nao_encontrado';
  end if;

  v_pendente := v_pr.status = 'pendente';
  v_vis := app.ponto_visivel(v_pr.status, v_pr.ponto, p_user_lat, p_user_lng);
  v_pos := case when v_vis then v_pr.ponto else app.centro_aproximado(v_pr.id, v_pr.ponto) end;
  v_confirmacoes := case when v_pr.status = 'aberto'
                         then app.confirmacoes_validas_vis(v_pr.id, v_pr.ciclo_atual) else 0 end;

  return jsonb_build_object(
    'id', v_pr.id,
    'categoria', v_pr.categoria,
    'status', v_pr.status,
    'bairro', (select b.nome from public.bairros b where b.id = v_pr.bairro_id),
    'lat', ST_Y(v_pos::geometry),
    'lng', ST_X(v_pos::geometry),
    'aproximado', not v_vis,
    'raio_m', case when v_vis then null else app.cfg('raio_area_pendente_m')::int end,
    'criado_em', v_pr.criado_em,
    'publicado_em', v_pr.publicado_em,
    'resolvido_em', v_pr.resolvido_em,
    'dias_aberto', coalesce(app.dias_aberto(v_pr.id), 0),
    'relatores_total', app.relatores_total_vis(v_pr.id),
    'relatores_ciclo', app.relatores_validos_vis(v_pr.id, v_pr.ciclo_atual),
    'limiar_publicacao', case when v_pendente then app.cfg('relatos_para_publicar')::int
                              else v_pr.limiar_publicacao end,
    'limiar_resolucao', case when v_pr.status = 'resolvido'
                             then (select c.limiar_resolucao from public.ciclos c
                                    where c.problema_id = v_pr.id and c.numero = v_pr.ciclo_atual)
                             else app.cfg('confirmacoes_para_resolver')::int end,
    'confirmacoes_pendentes', v_confirmacoes,
    -- validação por sorteio: "S de limiar" confirmações sorteadas (null com a regra antiga)
    'sorteadas_sim', case when app.cfg('validacao_sorteio') <> 0
                          then app.sorteadas_vis(v_pr.id, v_pr.ciclo_atual) end,
    'limiar_sorteado', case when app.cfg('validacao_sorteio') <> 0
                            then app.cfg('confirmacoes_sorteadas_publicar')::int end,
    'vistos_total', app.vistos_total_vis(v_pr.id),
    'visto_ultimo', (select max(v.criado_em) from public.vistos v
                      join public.perfis pf on pf.id = v.usuario_id
                     where v.problema_id = v_pr.id and app.visivel_ao_chamador(pf.id)),
    'fotos', case when v_pendente then '[]'::jsonb else
               coalesce((select jsonb_agg(jsonb_build_object('relato_id', r.id, 'path', r.foto_path)
                                          order by r.criado_em, r.ordem)
                           from public.relatos r
                           join public.perfis pf on pf.id = r.usuario_id
                          where r.problema_id = v_pr.id and r.foto_path is not null
                            and not r.oculto and app.visivel_ao_chamador(pf.id)), '[]'::jsonb) end,
    'descricoes', case when v_pendente then '[]'::jsonb else
               coalesce((select jsonb_agg(jsonb_build_object(
                                   'relato_id', r.id,
                                   'texto', r.descricao,
                                   'apelido', case when pf.excluido then 'conta excluída' else pf.apelido::text end,
                                   'criado_em', r.criado_em) order by r.criado_em, r.ordem)
                           from public.relatos r
                           join public.perfis pf on pf.id = r.usuario_id
                          where r.problema_id = v_pr.id and r.descricao is not null
                            and not r.oculto and app.visivel_ao_chamador(pf.id)), '[]'::jsonb) end,
    -- para quem está em observação, as contestações dela que não geraram evento aparecem como
    -- se tivessem gerado (as que valeram já têm o evento, no mesmo instante)
    'linha_do_tempo', coalesce((select jsonb_agg(jsonb_build_object('tipo', t.tipo, 'em', t.em)
                                                 order by t.em, t.origem, t.id)
                                  from (select e.tipo, e.criado_em as em, 0 as origem, e.id
                                          from public.eventos e where e.problema_id = v_pr.id
                                        union all
                                        select 'contestado', ct.criado_em, 1, null
                                          from public.contestacoes ct
                                         where v_observado and ct.problema_id = v_pr.id
                                           and ct.usuario_id = v_uid
                                           and not exists (select 1 from public.eventos e
                                                            where e.problema_id = ct.problema_id
                                                              and e.ciclo = ct.ciclo
                                                              and e.tipo = 'contestado'
                                                              and e.criado_em = ct.criado_em)) t),
                               '[]'::jsonb),
    'ja_relatei_ciclo', v_uid is not null
                        and exists (select 1 from public.relatos r
                                     where r.problema_id = v_pr.id and r.ciclo = v_pr.ciclo_atual
                                       and r.usuario_id = v_uid),
    'ja_confirmei', v_uid is not null
                    and exists (select 1 from public.confirmacoes_resolucao c
                                 where c.problema_id = v_pr.id and c.ciclo = v_pr.ciclo_atual
                                   and c.usuario_id = v_uid and c.zerada_em is null),
    'pode_contestar_hoje', v_uid is not null and v_confirmacoes > 0
                           and not exists (select 1 from public.contestacoes ct
                                            where ct.problema_id = v_pr.id and ct.usuario_id = v_uid
                                              and ct.dia = app.hoje())
  );
end;
$$;

-- ===== relatar: com o sorteio ligado, 3 relatos não publicam =====

create or replace function public.relatar(
  p_categoria public.categoria,
  p_lat float8,
  p_lng float8,
  p_user_lat float8,
  p_user_lng float8,
  p_descricao text default null,
  p_foto_path text default null,
  p_problema_id uuid default null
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
  -- Trava por usuário antes de contar: sem ela, N relatos simultâneos do mesmo usuário
  -- (categorias ou lugares diferentes) leem a mesma contagem e todos passam do limite diário.
  -- Ordem fixa em todo caminho: trava do usuário primeiro, depois a da categoria (passo 4).
  perform pg_advisory_xact_lock(hashtext('relatar_usuario:' || v_uid::text));
  v_pino := app.ponto_de(p_lat, p_lng);
  perform app.exigir_presenca(v_pino, p_user_lat, p_user_lng);

  -- 2. limite diário (dia de São Paulo)
  if (select count(*) from public.relatos r
       where r.usuario_id = v_uid
         and (r.criado_em at time zone 'America/Sao_Paulo')::date = app.hoje())
     >= app.cfg('limite_relatos_dia') then
    raise exception 'limite_diario';
  end if;

  -- 3. a foto precisa ser <uid>/<uuid>.jpg do próprio usuário (sem "..", subpastas ou outro formato)
  if p_foto_path is not null and p_foto_path !~ ('^' || v_uid::text || '/[0-9a-f-]{36}\.jpg$') then
    raise exception 'foto_invalida';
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
  else
    select * into v_problema
      from public.problemas pr
     where pr.categoria = p_categoria
       and app.agrupavel(pr.status, pr.resolvido_em)
       and ST_DWithin(pr.ponto, v_pino, app.cfg('raio_agrupamento_m'))
     order by ST_Distance(pr.ponto, v_pino), pr.criado_em, pr.id
     limit 1
     for update;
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

-- ===== admin_decidir_analise: com o sorteio, aprovar publicação olha os Sim sorteados =====
-- Com validacao_sorteio = 1, aprovar o motivo publicacao publica se S >= confirmacoes_sorteadas_publicar
-- (o admin desempata, então não exige S > N) e dá +5 aos Sim sorteados. Com a chave em 0, como antes.

create or replace function public.admin_decidir_analise(p_problema uuid, p_aprovar boolean)
returns public.status_problema
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_pr public.problemas%rowtype;
begin
  perform app.exigir_admin();
  select * into v_pr from public.problemas pr where pr.id = p_problema for update;
  if v_pr.id is null then
    raise exception 'nao_encontrado';
  end if;
  if not v_pr.em_analise then
    raise exception 'nao_em_analise';
  end if;

  update public.problemas
     set em_analise = false, analise_motivo = null,
         analise_recusada_em = case when p_aprovar then analise_recusada_em else app.agora() end
   where id = p_problema;

  if p_aprovar then
    if v_pr.analise_motivo = 'publicacao' then
      if app.cfg('validacao_sorteio') <> 0 then
        if v_pr.status = 'pendente'
           and app.relatores_validos(v_pr.id, v_pr.ciclo_atual) >= 1
           and app.sorteadas(v_pr.id, v_pr.ciclo_atual, 'sim') >= app.cfg('confirmacoes_sorteadas_publicar') then
          perform app.publicar(v_pr.id);
          update public.problemas
             set publicado_sorteio_limiar = app.cfg('confirmacoes_sorteadas_publicar')::int,
                 publicado_sorteio_admin = true
           where id = v_pr.id;
          perform app.pontuar_sorteadas(v_pr.id, 'sim');
        end if;
      elsif v_pr.status = 'pendente'
            and app.relatores_validos(v_pr.id, v_pr.ciclo_atual) >= app.cfg('relatos_para_publicar') then
        perform app.publicar(v_pr.id);
      end if;
    elsif v_pr.status = 'aberto'
          and app.confirmacoes_validas(v_pr.id, v_pr.ciclo_atual) >= app.cfg('confirmacoes_para_resolver') then
      perform app.resolver(v_pr.id);
    end if;
  end if;

  return (select pr.status from public.problemas pr where pr.id = p_problema);
end;
$$;

-- ===== recálculo (observação, ban, varredura) com o sorteio =====

-- Publicado pelo sorteio continua publicado enquanto tem 1 relator válido e os Sim sorteados
-- válidos atingem o limiar gravado; S > N só não é exigido quando foi o admin que desempatou.
create function app.publicacao_sorteada_vale(p_problema uuid, p_limiar int, p_admin boolean)
returns boolean
language sql stable
set search_path = public, app, pg_temp
as $$
  select app.relatores_validos(p_problema, 1) >= 1
     and app.sorteadas(p_problema, 1, 'sim') >= p_limiar
     and (p_admin or app.sorteadas(p_problema, 1, 'sim') > app.sorteadas(p_problema, 1, 'nao'))
$$;

-- Pendente em análise (motivo publicacao) com o sorteio: ainda há o que analisar se as respostas
-- sorteadas válidas atingem a publicação (em análise por contas novas) ou o empate.
create function app.analise_sorteio_vale(p_problema uuid, p_ciclo int) returns boolean
language sql stable
set search_path = public, app, pg_temp
as $$
  select (s >= app.cfg('confirmacoes_sorteadas_publicar') and s > n
          and app.relatores_validos(p_problema, p_ciclo) >= 1)
      or (s >= 2 and n >= 2)
    from (select app.sorteadas(p_problema, p_ciclo, 'sim') as s,
                 app.sorteadas(p_problema, p_ciclo, 'nao') as n) x
$$;

-- Problemas tocados pela conta passam a incluir os que ela respondeu num sorteio: se ela entra em
-- observação ou é banida, a resposta deixa de contar e o problema é recalculado.
create or replace function app.problemas_tocados(p_usuario uuid) returns setof uuid
language sql stable
set search_path = public, pg_temp
as $$
  select x.problema_id from (
    select r.problema_id from public.relatos r where r.usuario_id = p_usuario
    union
    select c.problema_id from public.confirmacoes_resolucao c where c.usuario_id = p_usuario
    union
    select s.problema_id from public.sorteios s
     where s.usuario_id = p_usuario and s.sorteada and s.resposta is not null
  ) x
  order by x.problema_id
$$;

create or replace function app.recalcular_problema(p_problema uuid) returns void
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_pr public.problemas%rowtype;
  v_limiar int;
begin
  select * into v_pr from public.problemas where id = p_problema for update;
  if not found then
    return;
  end if;

  if v_pr.status = 'resolvido' then
    select c.limiar_resolucao into v_limiar
      from public.ciclos c where c.problema_id = p_problema and c.numero = v_pr.ciclo_atual;
    if app.confirmacoes_validas(p_problema, v_pr.ciclo_atual) < v_limiar then
      update public.problemas set status = 'aberto', resolvido_em = null where id = p_problema;
      update public.ciclos set fim = null, limiar_resolucao = null
       where problema_id = p_problema and numero = v_pr.ciclo_atual;
      delete from public.pontos_lancamentos
       where problema_id = p_problema and ciclo = v_pr.ciclo_atual and tipo = 'confirmacao';
      delete from public.eventos
       where problema_id = p_problema and ciclo = v_pr.ciclo_atual and tipo = 'resolvido';
      v_pr.status := 'aberto';
    end if;
  end if;

  -- publicado por relatos (regra antiga) segue o limiar de relatos gravado; publicado pelo
  -- sorteio segue a regra do sorteio (ver app.publicacao_sorteada_vale)
  if v_pr.status = 'aberto' and v_pr.ciclo_atual = 1
     and (case when v_pr.publicado_sorteio_limiar is null
               then app.relatores_validos(p_problema, 1) < v_pr.limiar_publicacao
               else not app.publicacao_sorteada_vale(p_problema, v_pr.publicado_sorteio_limiar,
                                                    v_pr.publicado_sorteio_admin) end) then
    update public.problemas set status = 'pendente', publicado_em = null, limiar_publicacao = null,
                                publicado_sorteio_limiar = null, publicado_sorteio_admin = false
     where id = p_problema;
    delete from public.pontos_lancamentos
     where problema_id = p_problema and tipo in ('relato', 'pioneiro');
    if v_pr.publicado_sorteio_limiar is not null then
      delete from public.pontos_lancamentos
       where problema_id = p_problema and ciclo = 1 and tipo = 'confirmacao_sorteada';
    end if;
    delete from public.eventos where problema_id = p_problema and tipo = 'publicado';
    v_pr.status := 'pendente';
  end if;

  -- Caiu abaixo do limiar: não há mais o que analisar. Com o sorteio ligado, o limiar de um
  -- pendente é o das respostas sorteadas (publicar ou empate), não o de relatos.
  if (v_pr.status = 'pendente'
      and (case when app.cfg('validacao_sorteio') = 0
                then app.relatores_validos(p_problema, v_pr.ciclo_atual) < app.cfg('relatos_para_publicar')
                else not app.analise_sorteio_vale(p_problema, v_pr.ciclo_atual) end))
     or (v_pr.status = 'aberto'
         and app.confirmacoes_validas(p_problema, v_pr.ciclo_atual) < app.cfg('confirmacoes_para_resolver')) then
    update public.problemas set em_analise = false, analise_motivo = null where id = p_problema;
  end if;
end;
$$;

-- ===== admin_liberar: com o sorteio, liberar a conta reavalia pelas respostas sorteadas =====

create or replace function public.admin_liberar(p_usuario uuid) returns int
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_em boolean;
  v_problemas uuid[];
  v_problema uuid;
  v_pr public.problemas%rowtype;
  v_mudou int := 0;
begin
  perform app.exigir_admin();
  select pf.em_observacao into v_em from public.perfis pf where pf.id = p_usuario;
  if not found then
    raise exception 'nao_encontrado';
  end if;
  if not v_em then
    raise exception 'nao_em_observacao';
  end if;

  -- problemas primeiro (por id), depois a conta; a mesma lista é usada depois
  select coalesce(array_agg(t order by t), '{}') into v_problemas from app.problemas_tocados(p_usuario) t;
  foreach v_problema in array v_problemas loop
    perform 1 from public.problemas pr where pr.id = v_problema for update;
  end loop;

  update public.perfis set em_observacao = false, liberada_em = app.agora()
   where id = p_usuario and em_observacao;
  if not found then
    raise exception 'nao_em_observacao';
  end if;

  foreach v_problema in array v_problemas loop
    select * into v_pr from public.problemas pr where pr.id = v_problema;
    if v_pr.status = 'pendente' and app.cfg('validacao_sorteio') = 0
       and app.relatores_validos(v_pr.id, v_pr.ciclo_atual) >= app.cfg('relatos_para_publicar') then
      if app.tentar_publicar(v_pr.id) then
        v_mudou := v_mudou + 1;
      end if;
    elsif v_pr.status = 'pendente' and app.cfg('validacao_sorteio') <> 0 then
      -- com o sorteio, relatos não publicam: as respostas sorteadas dela voltam a contar
      perform app.avaliar_pendente(v_pr.id);
      if (select pr.status from public.problemas pr where pr.id = v_pr.id) <> 'pendente' then
        v_mudou := v_mudou + 1;
      end if;
    elsif v_pr.status = 'aberto'
          and app.confirmacoes_validas(v_pr.id, v_pr.ciclo_atual) >= app.cfg('confirmacoes_para_resolver') then
      if app.tentar_resolver(v_pr.id) then
        v_mudou := v_mudou + 1;
      end if;
    end if;
  end loop;
  return v_mudou;
end;
$$;

-- ===== admin_definir_limiar: com o sorteio, baixar o limiar de relatos não publica =====

create or replace function public.admin_definir_limiar(p_chave text, p_valor int) returns int
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid;
  v_antigo numeric;
  v_id uuid;
  v_mudou int := 0;
begin
  v_uid := app.exigir_admin();
  if p_chave is null or p_chave not in ('relatos_para_publicar', 'confirmacoes_para_resolver')
     or p_valor is null or p_valor not between 2 and 50 then
    raise exception 'config_invalida';
  end if;

  -- uma mudança de limiar por vez
  perform pg_advisory_xact_lock(hashtext('admin_limiar'));

  select c.valor into v_antigo from public.config c where c.chave = p_chave for update;
  update public.config set valor = p_valor where chave = p_chave;
  insert into public.config_historico (chave, valor_antigo, valor_novo, alterado_por, alterado_em)
  values (p_chave, v_antigo, p_valor, v_uid, app.agora());

  -- ordem de id: a mesma ordem de travas de problemas do resto do sistema
  if p_chave = 'relatos_para_publicar' then
    for v_id in
      select pr.id from public.problemas pr
       where pr.status = 'pendente' and app.cfg('validacao_sorteio') = 0
         and app.relatores_validos(pr.id, 1) >= p_valor
       order by pr.id
    loop
      -- trava e confere de novo: um relato concorrente pode ter publicado antes
      perform 1 from public.problemas pr where pr.id = v_id and pr.status = 'pendente' for update;
      if found and app.relatores_validos(v_id, 1) >= p_valor then
        if app.tentar_publicar(v_id) then
          v_mudou := v_mudou + 1;
        end if;
      end if;
    end loop;
  else
    for v_id in
      select pr.id from public.problemas pr
       where pr.status = 'aberto' and app.confirmacoes_validas(pr.id, pr.ciclo_atual) >= p_valor
       order by pr.id
    loop
      perform 1 from public.problemas pr where pr.id = v_id and pr.status = 'aberto' for update;
      if found and app.confirmacoes_validas(v_id, (select ciclo_atual from public.problemas where id = v_id)) >= p_valor then
        if app.tentar_resolver(v_id) then
          v_mudou := v_mudou + 1;
        end if;
      end if;
    end loop;
  end if;

  return v_mudou;
end;
$$;
