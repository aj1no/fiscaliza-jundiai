-- Painel administrativo (lote 11A): as leituras e as escritas grandes em 100 mil ocorrências. Nenhuma resposta muda: cada função daqui
-- devolve o mesmo que a anterior, conferido em docs/admin-v1/provas/explain/ e no teste 70. Permissão, auditoria, textos e regras são
-- os de antes. Os índices estão na 1100.
-- Reversão: supabase/reversao/20261222001110_admin_desempenho.sql.

-- ===== a busca por texto =====
-- app.sem_acento troca letra por letra e custa uns 7 us por texto: numa busca em 300 mil relatos, são segundos. Aqui é a busca que vira
-- expressão regular, com cada letra aceitando as suas formas acentuadas, e o texto só passa por lower(). Para p_busca que já
-- passou por app.sem_acento, lower(t) ~ app.padrao_busca(p_busca) é o mesmo que strpos(app.sem_acento(t), p_busca) > 0.
create function app.padrao_busca(p_busca text) returns text
language sql immutable
set search_path = public, app, extensions, pg_temp
as $$
  select replace(replace(replace(replace(replace(replace(replace(replace(
           regexp_replace(p_busca, '([][\\.*+?^${}()|])', '\\\1', 'g'),
           'a', '[aáàâãäå]'), 'e', '[eéèêë]'), 'i', '[iíìîï]'), 'o', '[oóòôõö]'), 'u', '[uúùûü]'), 'c', '[cç]'), 'n', '[nñ]'), 'y', '[yý]')
$$;

-- ===== funções pequenas, chamadas linha a linha =====
-- As mesmas contas. Em plpgsql, o plano fica guardado na conexão; em sql, uma função chamada por outra é planejada a cada chamada.
-- Os "set" do planejador são para o plano não depender do de quem chama (recorrencia_pares e as estatísticas desligam nestloop).
create or replace function app.uuid_ou_nulo(p text) returns uuid
language plpgsql immutable
set search_path = public, app, extensions, pg_temp
as $$
begin
  return case when p ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p::uuid end;
end;
$$;

create or replace function app.publicacao_recusada(p_problema uuid) returns boolean
language plpgsql stable
set search_path = public, app, extensions, pg_temp
set enable_nestloop = on
set enable_sort = on
set plan_cache_mode = auto
as $$
begin
  return exists (
    select 1 from public.problemas pr
     where pr.id = p_problema and pr.analise_recusada_em is not null and not pr.em_analise
       -- app.contribuicao_apos_recusa(pr.id, 'publicacao')
       and not exists (select 1 from public.relatos r join public.perfis pf on pf.id = r.usuario_id and not pf.banido and not pf.em_observacao
                        where r.problema_id = pr.id and r.ciclo = pr.ciclo_atual and r.criado_em > pr.analise_recusada_em)
       and 'publicacao' = coalesce(
             (select a.antes->>'analise_motivo' from app.admin_auditoria a
               where a.protocolo = pr.protocolo and a.criado_em = pr.analise_recusada_em
                 and a.antes->>'analise_motivo' is not null
               order by a.id desc limit 1),
             case when exists (select 1 from public.confirmacoes_resolucao c
                                where c.problema_id = pr.id and c.ciclo = pr.ciclo_atual
                                  and c.criado_em <= pr.analise_recusada_em
                                  and (c.zerada_em is null or c.zerada_em > pr.analise_recusada_em))
                  then 'resolucao' else 'publicacao' end));
end;
$$;

-- a conta é procurada pelo id, uma a uma: junta com perfis, a lista curta virava uma leitura de todas as contas
create or replace function app.contas_visiveis(p jsonb) returns uuid[]
language plpgsql stable
set search_path = public, app, extensions, pg_temp
set plan_cache_mode = auto
as $$
begin
  return (
    select coalesce(array_agg(c.id order by c.o), '{}')
      from (select (select pf.id from public.perfis pf where pf.id = app.uuid_ou_nulo(t.x) and not pf.excluido) as id, t.o
              from jsonb_array_elements_text(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) with ordinality t(x, o)) c
     where c.id is not null);
end;
$$;

create or replace function app.sinal_problemas(p_regra text, p_detalhe jsonb) returns uuid[]
language plpgsql stable
set search_path = public, app, extensions, pg_temp
set plan_cache_mode = auto
as $$
begin
  if p_regra in ('contas_em_sequencia', 'problema_falso') then
    return array_remove(array[app.uuid_ou_nulo(p_detalhe->>'problema')], null);
  elsif p_regra = 'grupinho' and jsonb_typeof(p_detalhe->'problemas') = 'array'
        and (p_detalhe->>'com' is null
             or exists (select 1 from public.perfis pf where pf.id = app.uuid_ou_nulo(p_detalhe->>'com') and not pf.excluido)) then
    return (select coalesce(array_agg(u.id order by u.o), '{}')
              from (select app.uuid_ou_nulo(t.x) as id, t.o from jsonb_array_elements_text(p_detalhe->'problemas') with ordinality t(x, o)) u
             where u.id is not null);
  end if;
  return '{}';
end;
$$;

-- ===== a fila =====
-- As mesmas linhas. A ocorrência citada de cada conta sai de uma vez, e não de uma procura em todas as citadas por conta; o relato
-- denunciado é procurado pelo id.
create or replace function app.fila_itens()
returns table (item text, tipo text, objeto_tipo text, objeto_id text, problema_id uuid, usuario_id uuid, causa text, data_fila timestamptz, prioridade int)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  with s as materialized (select * from app.sinais_pendentes()),
  citadas as materialized (
    select s.sinal_id, s.usuario_id, s.regra, s.criado_em, pr.id as problema_id, u.o
      from s cross join lateral unnest(app.sinal_problemas(s.regra, s.detalhe)) with ordinality u(id, o)
      join public.problemas pr on pr.id = u.id
  ),
  citada as materialized (
    select distinct on (c.usuario_id) c.usuario_id, c.problema_id from citadas c order by c.usuario_id, c.criado_em desc, c.sinal_id, c.o
  ),
  contas as (
    select s.usuario_id, max(s.criado_em) as em, app.causa_da_conta(array_agg(s.regra order by s.criado_em desc, s.sinal_id)) as regra
      from s where s.em_observacao or s.regra = 'deslocamento' group by 1
  )
  select 'problema:' || pr.id || ':' || pr.analise_motivo, 'validacao', 'problema', pr.id::text, pr.id, null::uuid, pr.analise_motivo, pr.criado_em, 1
    from public.problemas pr
   where app.em_analise_decidivel(pr)
  union all
  select 'relato:' || r.id, 'denuncia', 'relato', r.id::text, r.problema_id, null, 'denuncia', d.em, 2
    from (select x.relato_id, min(x.criado_em) as em from public.denuncias x where x.decisao is null group by 1) d
   cross join lateral (select x.id, x.problema_id from public.relatos x where x.id = d.relato_id and not x.oculto limit 1) r
  union all
  select 'fraude:' || c.problema_id, 'fraude', 'problema', c.problema_id::text, c.problema_id, null,
         (array_agg(c.regra order by c.criado_em desc, c.sinal_id))[1], max(c.criado_em), 3
    from citadas c group by c.problema_id
  union all
  select 'conta:' || k.usuario_id, 'conta', 'conta', k.usuario_id::text,
         coalesce(ci.problema_id,
                  (select r.problema_id from public.relatos r where r.usuario_id = k.usuario_id and r.criado_em <= k.em order by r.criado_em desc, r.ordem desc limit 1),
                  (select c.problema_id from public.confirmacoes_resolucao c where c.usuario_id = k.usuario_id and c.criado_em <= k.em order by c.criado_em desc, c.problema_id limit 1)),
         k.usuario_id, k.regra, k.em, 4
    from contas k left join citada ci on ci.usuario_id = k.usuario_id
$$;

-- ===== o recorte do período =====
-- As mesmas linhas. O dia entra por make_date, que não depende de configuração: com o filtro conhecido, o começo e o fim do período são
-- calculados uma vez, e não a cada ocorrência. p->>'de' e p->>'ate' são sempre AAAA-MM-DD (app.admin_filtros).
create or replace function app.admin_recorte_base(p jsonb)
returns table (problema_id uuid, protocolo bigint, categoria public.categoria, bairro_id int, situacao text, criado_em timestamptz,
               resolvido_em timestamptz, dias_conserto numeric, ponto extensions.geography)
language sql stable
as $$
  select pr.id, pr.protocolo, pr.categoria, pr.bairro_id,
         app.situacao_regra(pr.status, pr.id, pr.analise_recusada_em, pr.publicado_em),
         pr.criado_em, pr.resolvido_em,
         case when pr.status = 'resolvido'::public.status_problema
              then round((extract(epoch from (c.fim - c.inicio)) / 86400)::numeric, 1) end,
         pr.ponto
    from public.problemas pr
    left join public.ciclos c on c.problema_id = pr.id and c.numero = pr.ciclo_atual
   where pr.criado_em >= make_date(left(p->>'de', 4)::int, substr(p->>'de', 6, 2)::int, substr(p->>'de', 9, 2)::int)::timestamp at time zone 'America/Sao_Paulo'
     and pr.criado_em < (make_date(left(p->>'ate', 4)::int, substr(p->>'ate', 6, 2)::int, substr(p->>'ate', 9, 2)::int) + 1)::timestamp at time zone 'America/Sao_Paulo'
     and (p->>'bairro' is null or pr.bairro_id = (p->>'bairro')::int)
     and (p->>'categoria' is null or pr.categoria = (p->>'categoria')::public.categoria)
     and (p->>'bairros' is null or p->'bairros' @> to_jsonb(pr.bairro_id))
     and (p->>'categorias' is null or p->'categorias' ? pr.categoria::text)
$$;

-- ===== a lista de ocorrências =====
-- A mesma regra de antes, separada do que só as linhas mostradas precisam (duração, bairro, acompanhando): quais ocorrências entram no filtro,
-- a situação de cada uma e a posição na aba pedida. Em plpgsql e com o plano feito para os valores de cada chamada: o que o filtro não
-- pede sai do plano, e as junções sabem quantas linhas esperar.
create function app.admin_lista_posicoes(p jsonb, p_membro uuid, p_ordem text, p_dir int)
returns table (problema_id uuid, situacao text, posicao bigint)
language plpgsql stable
set search_path = public, app, extensions, pg_temp
set plan_cache_mode = force_custom_plan
set work_mem = '32MB'
as $$
declare
  v_dias int := (p->>'dias')::int;
  v_padrao text := app.padrao_busca(p->>'busca');
  v_duracao boolean := p_ordem = 'duracao' or v_dias <> 0;
  v_invalidas uuid[];
  v_sinalizadas uuid[];
begin
  if p_ordem = 'apoios' then
    -- a mesma conta de app.vistos_total, de uma vez só, sem as contas que não valem
    v_invalidas := array(select pf.id from public.perfis pf where not app.conta_valida(pf.id));
  end if;
  if p->>'exibir' = 'sinalizadas' and app.membro_tem('moderacao', 'r') then
    -- só quem tem moderação R usa Sinalizadas; para os outros vem vazio, sem dizer que há fila
    v_sinalizadas := array(select distinct i.problema_id from app.fila_itens() i where i.problema_id is not null);
  end if;
  return query
  with b as materialized (
    select ba.id, app.sem_acento(ba.nome) as chave from public.bairros ba
  ),
  exp as materialized (
    select e.problema_id, max(e.criado_em) as em from public.eventos e where v_duracao and e.tipo = 'expirado' group by 1
  ),
  ap as materialized (
    select v.problema_id, count(distinct v.usuario_id) as n from public.vistos v
     where p_ordem = 'apoios' and v.usuario_id <> all (v_invalidas) group by 1
  ),
  d as materialized (
    select r.problema_id, r.protocolo, r.situacao, b.chave, r.criado_em, r.categoria,
           case when v_duracao then greatest(0, extract(epoch from coalesce(
             case r.situacao when 'resolvido' then coalesce(c.fim, pr.resolvido_em)
                             when 'recusado' then coalesce(c.fim, pr.analise_recusada_em)
                             when 'expirado' then exp.em end, app.agora()) - coalesce(c.inicio, r.criado_em))) end as duracao_s
      from app.admin_recorte_base(p) r
      left join b on b.id = r.bairro_id
      left join public.problemas pr on v_duracao and pr.id = r.problema_id
      left join public.ciclos c on v_duracao and c.problema_id = pr.id and c.numero = pr.ciclo_atual
      left join exp on v_duracao and exp.problema_id = r.problema_id
     where (p->>'situacao' is null or r.situacao = p->>'situacao')
       and (p->>'protocolo' is null or r.protocolo = (p->>'protocolo')::bigint)
  ),
  l as (
    select d.*, p->>'aba' = 'todas' or d.situacao = p->>'aba' as na_aba,
           case p_ordem when 'duracao' then d.duracao_s
                        when 'apoios' then coalesce(ap.n, 0)
                        when 'situacao' then array_position(array['aberto', 'validacao', 'resolvido', 'recusado', 'expirado'], d.situacao)
           end as num,
           case p_ordem when 'categoria' then d.categoria::text when 'local' then d.chave end as txt,
           case when p_ordem = 'registro' then d.criado_em end as em
      from d
      left join ap on p_ordem = 'apoios' and ap.problema_id = d.problema_id
     where (v_dias = 0
            or (d.situacao in ('aberto', 'validacao') and floor(d.duracao_s / 60)::int >= v_dias * 1440))
       and case p->>'exibir'
             when 'acompanhadas' then exists (select 1 from app.admin_acompanhamentos a where a.membro_id = p_membro and a.problema_id = d.problema_id)
             -- a mesma regra de app.admin_tem_foto
             when 'com_foto' then exists (select 1 from public.relatos re join public.perfis pf on pf.id = re.usuario_id
                                           where re.problema_id = d.problema_id and re.foto_path is not null and not re.oculto and not pf.excluido)
             when 'sinalizadas' then coalesce(d.problema_id = any (v_sinalizadas), false)
             else true end
       -- %, _ e \ são texto. Só o relato que a moderação não escondeu. Abaixo de U+0300 não há o que normalizar.
       -- offset 0: procura nos relatos de cada ocorrência do período, e não em todos os do banco
       and (v_padrao is null
            or d.chave ~ v_padrao
            or exists (select 1 from public.relatos re
                        where re.problema_id = d.problema_id and not re.oculto
                          and lower(case when re.descricao ~ '[^\u0001-\u02ff]' then normalize(re.descricao) else re.descricao end) ~ v_padrao offset 0))
  )
  select l.problema_id, l.situacao,
         case when l.na_aba then row_number() over (
           partition by l.na_aba
           order by case when p_dir = 1 then l.em end asc nulls last, case when p_dir = -1 then l.em end desc nulls last,
                    case when p_dir = 1 then l.num end asc nulls last, case when p_dir = -1 then l.num end desc nulls last,
                    case when p_dir = 1 then l.txt end asc nulls last, case when p_dir = -1 then l.txt end desc nulls last,
                    l.protocolo desc) end
    from l;
end;
$$;

-- As mesmas linhas, sem ordenar e sem ler o recorte duas vezes. Era feita de app.admin_lista_ordenada, que só ela usava.
create or replace function app.admin_lista_recorte(p jsonb, p_membro uuid)
returns table (problema_id uuid, protocolo bigint, categoria public.categoria, bairro_id int, bairro text, situacao text, criado_em timestamptz,
               resolvido_em timestamptz, dias_conserto numeric, ponto extensions.geography, duracao_min int, acompanhando boolean)
language sql stable
set search_path = public, app, extensions, pg_temp
set enable_nestloop = off
set work_mem = '32MB'
as $$
  with exp as materialized (
    select e.problema_id, max(e.criado_em) as em from public.eventos e where e.tipo = 'expirado' group by 1
  )
  select l.problema_id, pr.protocolo, pr.categoria, pr.bairro_id, b.nome, l.situacao, pr.criado_em, pr.resolvido_em,
         case when pr.status = 'resolvido' then round((extract(epoch from (c.fim - c.inicio)) / 86400)::numeric, 1) end,
         pr.ponto,
         floor(greatest(0, extract(epoch from coalesce(
           case l.situacao when 'resolvido' then coalesce(c.fim, pr.resolvido_em)
                           when 'recusado' then coalesce(c.fim, pr.analise_recusada_em)
                           when 'expirado' then exp.em end, app.agora()) - coalesce(c.inicio, pr.criado_em))) / 60)::int,
         a.membro_id is not null
    from app.admin_lista_posicoes(p, p_membro, 'registro', -1) l
    join public.problemas pr on pr.id = l.problema_id
    left join public.ciclos c on c.problema_id = pr.id and c.numero = pr.ciclo_atual
    left join public.bairros b on b.id = pr.bairro_id
    left join exp on exp.problema_id = l.problema_id
    left join app.admin_acompanhamentos a on a.membro_id = p_membro and a.problema_id = l.problema_id
   where l.posicao is not null
$$;

drop function app.admin_lista_ordenada(jsonb, uuid, text, int);

create or replace function public.admin_ocorrencias_listar(p_filtros jsonb, p_ordem text, p_dir int, p_pagina int, p_tamanho int) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_f jsonb;
  v_membro uuid;
  v_pular bigint;
  v_moderacao boolean;
begin
  perform app.exigir_permissao('lista', 'r');
  v_moderacao := app.membro_tem('moderacao', 'r');
  perform app.exigir_ordem_lista(p_ordem, p_dir);
  if p_pagina is null or p_pagina < 1 or p_tamanho is null or p_tamanho not in (10, 25, 50) then
    raise exception 'parametros_invalidos';
  end if;
  v_f := app.admin_lista_filtros(p_filtros);
  v_membro := (app.membro_atual()).id;
  v_pular := (p_pagina - 1)::bigint * p_tamanho;
  return (
    with l as materialized (select * from app.admin_lista_posicoes(v_f, v_membro, p_ordem, p_dir)),
    -- a duração, os apoios, a foto e o acompanhamento só das linhas da página
    g as materialized (
      select l.problema_id, l.situacao, l.posicao, pr.protocolo, pr.categoria, pr.criado_em, pr.bairro_id,
             floor(greatest(0, extract(epoch from coalesce(
               case l.situacao when 'resolvido' then coalesce(c.fim, pr.resolvido_em)
                               when 'recusado' then coalesce(c.fim, pr.analise_recusada_em)
                               when 'expirado' then (select max(e.criado_em) from public.eventos e where e.problema_id = pr.id and e.tipo = 'expirado') end,
               app.agora()) - coalesce(c.inicio, pr.criado_em))) / 60)::int as duracao_min
        from l cross join lateral (select x.* from public.problemas x where x.id = l.problema_id offset 0) pr
        left join public.ciclos c on c.problema_id = pr.id and c.numero = pr.ciclo_atual
       where l.posicao > v_pular and l.posicao <= v_pular + p_tamanho
    ),
    sinal as materialized (
      select distinct on (i.problema_id) i.problema_id, app.fila_causa_texto(i.causa) as motivo
        from app.fila_itens() i where v_moderacao and i.problema_id in (select g.problema_id from g)
       order by i.problema_id, i.prioridade, i.data_fila desc, i.item
    )
    select jsonb_build_object(
      'itens', (select coalesce(jsonb_agg(jsonb_build_object(
                         'problema_id', g.problema_id, 'protocolo', g.protocolo, 'categoria', g.categoria,
                         'bairro', (select b.nome from public.bairros b where b.id = g.bairro_id),
                         'registrado_em', g.criado_em, 'situacao', g.situacao, 'duracao_min', g.duracao_min,
                         'apoios', app.vistos_total(g.problema_id), 'tem_foto', app.admin_tem_foto(g.problema_id),
                         -- item pendente na fila de moderação; sem moderação R, sempre falso e nulo
                         'sinalizada', s.problema_id is not null, 'motivo_sinal', s.motivo,
                         'acompanhando', exists (select 1 from app.admin_acompanhamentos a where a.membro_id = v_membro and a.problema_id = g.problema_id)) order by g.posicao), '[]'::jsonb)
                  from g left join sinal s on s.problema_id = g.problema_id),
      'total', count(l.posicao),
      'abas', jsonb_build_object(
        'todas', count(*),
        'aberto', count(*) filter (where l.situacao = 'aberto'),
        'validacao', count(*) filter (where l.situacao = 'validacao'),
        'resolvido', count(*) filter (where l.situacao = 'resolvido'),
        'recusado', count(*) filter (where l.situacao = 'recusado'),
        'expirado', count(*) filter (where l.situacao = 'expirado')))
      from l);
end;
$$;

create or replace function public.admin_ocorrencia_vizinhas(p_filtros jsonb, p_ordem text, p_dir int, p_problema uuid) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_f jsonb;
  v_membro uuid;
begin
  perform app.exigir_permissao('lista', 'r');
  perform app.exigir_ordem_lista(p_ordem, p_dir);
  v_f := app.admin_lista_filtros(p_filtros);
  v_membro := (app.membro_atual()).id;
  return (
    with l as materialized (
      select x.problema_id, x.posicao from app.admin_lista_posicoes(v_f, v_membro, p_ordem, p_dir) x where x.posicao is not null
    ),
    eu as (select l.posicao from l where l.problema_id = p_problema)
    select jsonb_build_object(
      'anterior', (select l.problema_id from l join eu on l.posicao = eu.posicao - 1),
      'proxima', (select l.problema_id from l join eu on l.posicao = eu.posicao + 1),
      'posicao', (select eu.posicao from eu),
      'total', (select count(*) from l),
      'fora_do_filtro', not exists (select 1 from eu)));
end;
$$;

-- ===== recorrências =====
-- Os mesmos pares. As nove casas em volta de cada conserto deixam de ser gravadas em disco antes da junção, e a casa vira um número só.
-- As coordenadas em metros são as de app.recorrencia_xyz, com o seno e o cosseno de cada ponto calculados uma vez.
-- Duas casas diferentes com o mesmo número não atrapalham: a distância é conferida par a par.
create or replace function app.recorrencia_pares(p jsonb, p_raio int)
returns table (problema_id uuid, protocolo bigint, dia date, conserto_problema uuid, conserto_ciclo int, conserto_em timestamptz, metros numeric, dias int, dentro boolean)
language plpgsql stable
set search_path = public, app, extensions, pg_temp
set plan_cache_mode = force_custom_plan
set enable_nestloop = off
set enable_sort = off
set work_mem = '64MB'
as $$
begin
  return query
  with n as materialized (
    select g.problema_id, g.protocolo, g.categoria, g.dia, g.lat, g.lng, g.n * g.clat * cosd(g.lng) as x, g.n * g.clat * sind(g.lng) as y, g.n * (1 - 0.0066943799901413165) * g.slat as z
      from (select g.*, 6378137 / sqrt(1 - 0.0066943799901413165 * g.slat * g.slat) as n
              from (select g.*, cosd(g.lat) as clat, sind(g.lat) as slat
                      from (select r.problema_id, r.protocolo, r.categoria, app.dia_local(r.criado_em) as dia, st_y(r.ponto::geometry) as lat, st_x(r.ponto::geometry) as lng
                              from app.admin_recorte(p) r offset 0) g offset 0) g offset 0) g
  ),
  c as materialized (
    select g.id, g.numero, g.fim, g.categoria, g.dia, g.lat, g.lng, g.n * g.clat * cosd(g.lng) as x, g.n * g.clat * sind(g.lng) as y, g.n * (1 - 0.0066943799901413165) * g.slat as z,
           row_number() over (order by g.fim desc, g.id, g.numero desc) as pos
      from (select g.*, 6378137 / sqrt(1 - 0.0066943799901413165 * g.slat * g.slat) as n
              from (select g.*, cosd(g.lat) as clat, sind(g.lat) as slat
                      from (select a.id, k.numero, k.fim, a.categoria, app.dia_local(k.fim) as dia, st_y(a.ponto::geometry) as lat, st_x(a.ponto::geometry) as lng
                              from public.ciclos k join public.problemas a on a.id = k.problema_id
                             where k.fim is not null and app.dia_local(k.fim) < (p->>'ate')::date
                               and (p->>'categoria' is null or a.categoria = (p->>'categoria')::public.categoria)
                               and app.situacao_regra(a.status, a.id, a.analise_recusada_em, a.publicado_em) <> 'recusado' offset 0) g offset 0) g offset 0) g
  ),
  -- no raio: cada conserto nas nove casas em volta dele; chave com dias, centímetros e posição
  v1 as materialized (
    select n.problema_id, n.categoria, n.dia, n.x, n.y, n.z, floor(n.lng * 100000 / p_raio)::bigint * 1000003 + floor(n.lat * 100000 / p_raio)::bigint as casa from n
  ),
  -- offset 0: as casas são montadas antes da junção; sem isso, a base pequena junta só pela categoria e confere a casa depois
  w1 as not materialized (
    select c.id, c.categoria, c.dia, c.x, c.y, c.z, c.pos,
           (floor(c.lng * 100000 / p_raio)::bigint + g / 3 - 1) * 1000003 + floor(c.lat * 100000 / p_raio)::bigint + g % 3 - 1 as casa
      from c cross join generate_series(0, 8) g offset 0
  ),
  perto as materialized (
    select v.problema_id, min(((v.dia - w.dia)::bigint << 38) | (round(100 * sqrt((w.x - v.x) * (w.x - v.x) + (w.y - v.y) * (w.y - v.y) + (w.z - v.z) * (w.z - v.z)))::bigint << 24) | w.pos) as chave
      from w1 w join v1 v on v.casa = w.casa and v.categoria = w.categoria and v.dia > w.dia and v.problema_id <> w.id
     where round(100 * sqrt((w.x - v.x) * (w.x - v.x) + (w.y - v.y) * (w.y - v.y) + (w.z - v.z) * (w.z - v.z))) <= p_raio * 100
     group by v.problema_id
  ),
  -- quem não tem nenhum no raio, em 100 m: chave com centímetros e posição
  v2 as materialized (
    select n.problema_id, n.categoria, n.dia, n.x, n.y, n.z, floor(n.lng * 1000)::bigint * 1000003 + floor(n.lat * 1000)::bigint as casa from n
     where p_raio < 100 and n.problema_id not in (select q.problema_id from perto q)
  ),
  w2 as not materialized (
    select c.id, c.categoria, c.dia, c.x, c.y, c.z, c.pos,
           (floor(c.lng * 1000)::bigint + g / 3 - 1) * 1000003 + floor(c.lat * 1000)::bigint + g % 3 - 1 as casa
      from c cross join generate_series(0, 8) g where p_raio < 100 offset 0
  ),
  longe as materialized (
    select v.problema_id, min((round(100 * sqrt((w.x - v.x) * (w.x - v.x) + (w.y - v.y) * (w.y - v.y) + (w.z - v.z) * (w.z - v.z)))::bigint << 24) | w.pos) as chave
      from w2 w join v2 v on v.casa = w.casa and v.categoria = w.categoria and v.dia > w.dia and v.problema_id <> w.id
     where round(100 * sqrt((w.x - v.x) * (w.x - v.x) + (w.y - v.y) * (w.y - v.y) + (w.z - v.z) * (w.z - v.z))) <= 10000
     group by v.problema_id
  )
  select n.problema_id, n.protocolo, n.dia, c.id, c.numero, c.fim, round(((m.chave >> 24) & 16383) / 100.0, 2), n.dia - c.dia, m.dentro
    from (select q.*, true as dentro from perto q union all select q.*, false from longe q) m
    join n on n.problema_id = m.problema_id
    join c on c.pos = m.chave & 16777215;
end;
$$;

-- ===== estatísticas =====
-- As mesmas contas, com o recorte lido uma vez por função e os participantes contados sem ordenar: cada pessoa entra uma vez por grupo.
create or replace function app.estatisticas_medidas(p jsonb, p_dimensao text, p_passo int)
returns table (chave text, medidas jsonb)
language plpgsql stable
set search_path = public, app, extensions, pg_temp
set plan_cache_mode = force_custom_plan
set random_page_cost = 1.1
set work_mem = '64MB'
as $$
begin
  return query
  with r as materialized (
    select case p_dimensao when 'bairro' then x.bairro_id::text when 'categoria' then x.categoria::text when 'total' then 'total'
                           else (((p->>'ate')::date - app.dia_local(x.criado_em)) / p_passo)::text end as g,
           x.problema_id, x.situacao, x.dias_conserto
      from app.admin_recorte(p) x
  ),
  m as (
    select r.g, jsonb_build_object(
             'recebidos', count(*),
             'abertos', count(*) filter (where r.situacao = 'aberto'),
             'validacao', count(*) filter (where r.situacao = 'validacao'),
             'resolvidos', count(*) filter (where r.situacao = 'resolvido'),
             'expirados', count(*) filter (where r.situacao = 'expirado'),
             'tempo_medio', round(avg(r.dias_conserto), 1),
             'tempo_mediano', round((percentile_cont(0.5) within group (order by r.dias_conserto))::numeric, 1)) as i
      from r group by 1
  ),
  q as materialized (
    select d.g, count(*)::int as n
      from (select distinct r.g, re.usuario_id from r join public.relatos re on re.problema_id = r.problema_id) d
     where d.usuario_id not in (select pf.id from public.perfis pf where pf.excluido)
     group by 1
  )
  select m.g, app.estatisticas_montar(m.i, q.n, p) from m left join q on q.g is not distinct from m.g;
end;
$$;

create or replace function app.estatisticas_total(p jsonb) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select case when p is not null then coalesce((select m.medidas from app.estatisticas_medidas(p, 'total', null) m), app.estatisticas_montar('{}', 0, p)) end
$$;

-- ===== buscas do histórico e da Moderação =====
-- As mesmas linhas, com a busca por app.padrao_busca.
create or replace function app.auditoria_recorte(p_filtros jsonb, p_entre text[] DEFAULT NULL::text[])
returns TABLE(id bigint, criado_em timestamp with time zone, dia text)
language plpgsql stable
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_f jsonb := coalesce(p_filtros, '{}'::jsonb);
  v_periodo text;
  v_hoje date := (app.agora() at time zone 'America/Sao_Paulo')::date;
  v_de date;
  v_ate date;
  v_ini timestamptz;
  v_fim timestamptz;
  v_ator text;
  v_ator_id uuid;
  v_ator_ids uuid[];
  v_acoes text[];
  v_busca text;
  v_proto bigint;
  v_conta text;
  v_padrao text;
begin
  if jsonb_typeof(v_f) <> 'object' then
    raise exception 'parametros_invalidos';
  end if;

  v_periodo := coalesce(v_f->>'periodo', 'tudo');
  begin
    case v_periodo
      when 'tudo' then null;
      when 'hoje' then v_de := v_hoje; v_ate := v_hoje;
      when '7' then v_de := v_hoje - 6; v_ate := v_hoje;
      when '30' then v_de := v_hoje - 29; v_ate := v_hoje;
      when 'livre' then v_de := nullif(v_f->>'de', '')::date; v_ate := nullif(v_f->>'ate', '')::date;
      else raise exception 'parametros_invalidos';
    end case;
  exception when invalid_datetime_format or datetime_field_overflow then
    raise exception 'parametros_invalidos';
  end;
  if v_de > v_ate then
    raise exception 'parametros_invalidos';
  end if;
  v_ini := v_de::timestamp at time zone 'America/Sao_Paulo';
  v_fim := (v_ate + 1)::timestamp at time zone 'America/Sao_Paulo';

  v_ator := nullif(v_f->>'ator', '');
  if v_ator is not null and v_ator <> 'sistema' then
    if v_ator !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'parametros_invalidos';
    end if;
    v_ator_id := v_ator::uuid;
    select array_agg(x.id) into v_ator_ids
      from (select v_ator_id as id
            union select e.usuario_id from app.admin_equipe e where e.id = v_ator_id and e.usuario_id is not null
            union select a.ator from app.admin_auditoria a
                   where a.acao = 'equipe' and a.objeto_tipo = 'membro' and a.objeto_id = v_ator_id::text
                     and a.contexto->>'origem' = 'primeiro_login') x;
  end if;

  if jsonb_typeof(v_f->'acao') = 'string' then
    v_acoes := array[v_f->>'acao'];
  elsif jsonb_typeof(v_f->'acao') = 'array' then
    select array_agg(x) into v_acoes from jsonb_array_elements_text(v_f->'acao') x;
  elsif coalesce(jsonb_typeof(v_f->'acao'), 'null') <> 'null' then
    raise exception 'parametros_invalidos';
  end if;
  if v_acoes = '{}' then
    v_acoes := null;
  end if;

  v_busca := nullif(app.sem_acento(btrim(coalesce(v_f->>'busca', ''))), '');
  if v_busca ~ '^jo-?[0-9]{1,18}$' then
    v_proto := regexp_replace(v_busca, '\D', '', 'g')::bigint;
  elsif v_busca ~ '^#.' then
    v_conta := substr(v_busca, 2);
  elsif char_length(v_busca) > 1000 then
    -- não cabe em nenhum campo pesquisado: o maior, o motivo, tem até 500 letras (e uma letra em minúscula nunca vira mais de duas)
    return;
  else
    v_padrao := app.padrao_busca(v_busca);
  end if;

  return query
  select a.id, a.criado_em, to_char(a.criado_em at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as dia
    from app.admin_auditoria a
   where (v_ini is null or a.criado_em >= v_ini)
     and (v_fim is null or a.criado_em < v_fim)
     and (v_ator is null
          or (v_ator = 'sistema' and a.ator is null)
          or (a.ator = any (v_ator_ids) and a.ator_nome is not null))
     and (v_acoes is null or a.acao = any (v_acoes))
     and (p_entre is null or a.acao = any (p_entre))
     and (v_busca is null
          or (v_proto is not null and a.protocolo = v_proto)
          or (v_conta is not null and a.objeto_tipo = 'conta' and starts_with(lower(a.objeto_id), v_conta)
              and not coalesce(lower(a.objeto_id) in (select pf.id::text from public.perfis pf where pf.excluido), false))
          or (v_proto is null and v_conta is null
              and (lower(a.motivo) ~ v_padrao
                   or ((lower(a.objeto_id) ~ v_padrao
                        or lower(a.contexto->>'alvo') ~ v_padrao)
                       and not coalesce(lower(a.objeto_id) in (select pf.id::text from public.perfis pf where pf.excluido), false))
                   or lower(a.contexto->>'rotulo') ~ v_padrao
                   or strpos(lower(coalesce(app.protocolo_texto(a.protocolo), '')), v_busca) > 0)));
end;
$$;

create or replace function app.fila_historico(p jsonb)
returns TABLE(id bigint, tipo text, objeto_tipo text, objeto_id text, item text, protocolo bigint, conta uuid, apelido text, acao text, antes jsonb, depois jsonb, motivo text, rotulo text, causa text, ator_nome text, criado_em timestamp with time zone)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  with a as (
    select a.*, coalesce(a.contexto->>'tipo', case a.objeto_tipo when 'problema' then 'validacao' when 'relato' then 'denuncia' else 'conta' end) as t,
           coalesce(a.contexto->>'causa_detalhe', a.contexto->>'causa', a.antes->>'analise_motivo', case when a.objeto_tipo = 'relato' then 'denuncia' end) as c
      from app.admin_auditoria a
     where a.fase = 'concluida' and a.objeto_tipo in ('problema', 'relato', 'conta')
       and ((a.area = 'moderacao' and a.acao in ('aprovacao', 'recusa', 'decisao'))
            or (a.acao in ('suspensao', 'banimento') and a.contexto->>'item' is not null))
       and a.criado_em >= ((p->>'de')::date)::timestamp at time zone 'America/Sao_Paulo'
       and a.criado_em < ((p->>'ate')::date + 1)::timestamp at time zone 'America/Sao_Paulo'
  )
  select a.id, a.t, a.objeto_tipo, case when a.objeto_tipo <> 'conta' or pf.id is not null then a.objeto_id end,
         case when a.objeto_tipo <> 'conta' or pf.id is not null then a.contexto->>'item' end,
         a.protocolo, pf.id, pf.apelido::text, a.acao, a.antes, a.depois, a.motivo, a.contexto->>'rotulo', a.c, a.ator_nome, a.criado_em
    from a
    left join public.problemas pr on pr.protocolo = a.protocolo
    left join public.bairros b on b.id = pr.bairro_id
    left join public.perfis pf on a.objeto_tipo = 'conta' and pf.id = app.uuid_ou_nulo(a.objeto_id) and not pf.excluido
   where (p->>'bairro' is null or pr.bairro_id = (p->>'bairro')::int)
     and (p->>'categoria' is null or pr.categoria = (p->>'categoria')::public.categoria)
     and (p->>'protocolo' is null or a.protocolo = (p->>'protocolo')::bigint)
     and (p->>'conta' is null or starts_with(pf.id::text, p->>'conta'))
     and (p->>'busca' is null
          or lower(normalize(a.motivo)) ~ (select app.padrao_busca(p->>'busca'))
          or lower(a.contexto->>'rotulo') ~ (select app.padrao_busca(p->>'busca'))
          or strpos(app.sem_acento(concat_ws(' · ', case when a.c in ('contas_novas', 'respostas_divididas') then app.fila_causa_texto('publicacao') end, app.fila_causa_texto(a.c))), p->>'busca') > 0
          or strpos(app.sem_acento(b.nome), p->>'busca') > 0
          or strpos(app.sem_acento(pf.apelido::text), p->>'busca') > 0)
$$;

-- ===== emblemas: o impacto de mudar as metas e a distribuição =====
-- As mesmas contagens. As contribuições são as de app.contribuicoes, montadas de uma vez para todas as contas: a data do primeiro relato de cada
-- pessoa em cada ocorrência sai de uma leitura só dos relatos, e não de uma procura por crédito. Os créditos 'relato' e 'pioneiro' são únicos por
-- pessoa e ocorrência.
create or replace function public.admin_config_impacto(p_metas jsonb) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
set statement_timeout = '5s'
set enable_sort = off
set work_mem = '64MB'
as $$
declare
  v_atuais jsonb;
  v_novas jsonb;
  v_codigos text[];
begin
  perform app.exigir_permissao('configuracoes', 'r');
  v_atuais := app.metas_atuais();
  v_novas := app.metas_resultantes(p_metas);
  select array_agg(distinct a.codigo) into v_codigos
    from app.metas_linhas(v_atuais) a join app.metas_linhas(v_novas) n using (codigo, nivel)
   where (a.quantidade, a.variedade) <> (n.quantidade, n.variedade);
  if v_codigos is null then
    return '[]'::jsonb;
  end if;
  return (
    with metas as materialized (
      select false as nova, a.* from app.metas_linhas(v_atuais) a where a.codigo = any (v_codigos)
      union all
      select true, n.* from app.metas_linhas(v_novas) n where n.codigo = any (v_codigos)
    ),
    creditos as materialized (
      select pl.usuario_id, pl.tipo, p.categoria, p.bairro_id, app.semana_local(coalesce(r.data, pl.criado_em)) as semana
        from public.pontos_lancamentos pl
        join public.perfis u on u.id = pl.usuario_id and not u.banido
        join public.problemas p on p.id = pl.problema_id
        left join (select rl.problema_id, rl.usuario_id, min(rl.criado_em) as data from public.relatos rl group by 1, 2) r
          on r.problema_id = pl.problema_id and r.usuario_id = pl.usuario_id
       where pl.tipo in ('relato', 'pioneiro') and v_codigos <> array['confirmador']
    ),
    -- o total de contribuições e a variedade de cada pessoa: semanas diferentes, ou categorias diferentes no fiscal
    grupos as materialized (
      select x.usuario_id, e.codigo, sum(x.n) as total, count(*) as variedade
        from (select c.usuario_id, c.categoria, count(*) as n from creditos c where c.tipo = 'relato' group by 1, 2, c.semana) x
        join app.especialidades e on e.categoria = x.categoria
       where e.codigo = any (v_codigos) group by 1, 2
      union all
      select x.usuario_id, 'primeiro_relato', sum(x.n), count(*)
        from (select c.usuario_id, count(*) as n from creditos c where c.tipo = 'relato' and 'primeiro_relato' = any (v_codigos) group by 1, c.semana) x group by 1
      union all
      select x.usuario_id, 'fiscal_do_bairro', sum(x.n), count(*)
        from (select c.usuario_id, c.bairro_id, count(*) as n from creditos c
               where c.tipo = 'relato' and c.bairro_id is not null and 'fiscal_do_bairro' = any (v_codigos) group by 1, 2, c.categoria) x group by 1, x.bairro_id
      union all
      select x.usuario_id, 'pioneiro', sum(x.n), count(*)
        from (select c.usuario_id, count(*) as n from creditos c where c.tipo = 'pioneiro' and 'pioneiro' = any (v_codigos) group by 1, c.semana) x group by 1
      union all
      -- a confirmação estornada no mesmo ciclo não dá a data, e o crédito só vale com mais confirmações do que estornos
      select x.usuario_id, 'confirmador', sum(x.n), count(*)
        from (select k.usuario_id, count(*) as n
                from (select pl.usuario_id, max(pl.criado_em) filter (where pl.tipo = 'confirmacao' and not exists (
                               select 1 from public.pontos_lancamentos x where x.usuario_id = pl.usuario_id and x.problema_id = pl.problema_id
                                  and x.ciclo = pl.ciclo and x.tipo = 'estorno_confirmacao')) as data
                        from public.pontos_lancamentos pl join public.perfis u on u.id = pl.usuario_id and not u.banido
                       where pl.tipo in ('confirmacao', 'estorno_confirmacao') and 'confirmador' = any (v_codigos)
                       group by pl.usuario_id, pl.problema_id
                      having count(*) filter (where pl.tipo = 'confirmacao') > count(*) filter (where pl.tipo = 'estorno_confirmacao')) k
               group by 1, app.semana_local(k.data)) x group by 1
    ),
    -- o nível depende só do total e da variedade: calculado uma vez para cada par que aparece
    niveis as materialized (
      select g.codigo, g.total, g.variedade, x.de, x.para
        from (select distinct g.codigo, g.total, g.variedade from grupos g) g
       cross join lateral (
         select coalesce(min(m.nivel) filter (where not m.nova and not (g.total >= m.quantidade and g.variedade >= m.variedade)) - 1, max(m.nivel) filter (where not m.nova)) as de,
                coalesce(min(m.nivel) filter (where m.nova and not (g.total >= m.quantidade and g.variedade >= m.variedade)) - 1, max(m.nivel) filter (where m.nova)) as para
           from metas m where m.codigo = g.codigo) x
    ),
    -- quem tinha o emblema pela regra antiga fica no mínimo no nível 1
    antigos as materialized (select distinct r.usuario_id, r.selo from app.selos_regra_antiga r where r.selo = any (v_codigos)),
    pessoas as materialized (
      select m.codigo, m.de, m.para, count(*) as n
        from (select p.codigo, greatest(p.de, (a.selo is not null)::int) as de, greatest(p.para, (a.selo is not null)::int) as para
                from (select g.usuario_id, g.codigo, max(n.de) as de, max(n.para) as para
                        from grupos g join niveis n on n.codigo = g.codigo and n.total = g.total and n.variedade = g.variedade group by 1, 2) p
                join public.perfis pf on pf.id = p.usuario_id and not pf.excluido
                left join antigos a on a.usuario_id = p.usuario_id and a.selo = p.codigo) m
       where m.de <> m.para group by 1, 2, 3
    )
    select jsonb_agg(jsonb_build_object('codigo', n.codigo, 'nivel', n.nivel,
             'ganham', (select coalesce(sum(p.n), 0) from pessoas p where p.codigo = n.codigo and p.de < n.nivel and p.para >= n.nivel),
             'perdem', (select coalesce(sum(p.n), 0) from pessoas p where p.codigo = n.codigo and p.de >= n.nivel and p.para < n.nivel))
             order by e.ordem, n.nivel)
      from metas n join app.especialidades e on e.codigo = n.codigo
     where n.nova);
end;
$$;

-- As mesmas categorias por bairro: as que têm relato com ponto de conta não banida, sem montar todas as contribuições.
create or replace function public.admin_distribuicao_emblemas()
returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_ativos bigint;
  v_niveis jsonb;
  v_bairros jsonb;
begin
  perform app.exigir_permissao('comunidade', 'r');

  select count(*) into v_ativos from public.perfis u where not u.banido and not u.excluido;

  with contagem as (
    select n.codigo, n.nivel::int as nivel, count(*) as pessoas
      from app.emblemas_nivel n
      join public.perfis u on u.id = n.usuario_id and not u.banido and not u.excluido
     group by n.codigo, n.nivel
  ),
  grade as (
    select es.codigo, es.ordem, g.nivel
      from app.especialidades es
     cross join lateral generate_series(
       0, (select max(mt.nivel) from app.metas_especialidades mt where mt.codigo = es.codigo)) g(nivel)
  )
  select jsonb_agg(jsonb_build_object(
           'codigo', g.codigo,
           'nivel', g.nivel,
           'pessoas', case when g.nivel = 0
                           then v_ativos - coalesce((select sum(c.pessoas) from contagem c where c.codigo = g.codigo), 0)
                           else coalesce((select c.pessoas from contagem c
                                           where c.codigo = g.codigo and c.nivel = g.nivel), 0) end)
         order by g.ordem, g.nivel)
    into v_niveis
    from grade g;

  with cats as (
    select p.bairro_id, count(distinct p.categoria) as n
      from public.problemas p
     where p.bairro_id is not null
       and exists (select 1 from public.pontos_lancamentos pl join public.perfis u on u.id = pl.usuario_id and not u.banido
                    where pl.problema_id = p.id and pl.tipo = 'relato')
     group by p.bairro_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('bairro', b.nome, 'categorias_elegiveis', coalesce(c.n, 0))
                            order by b.nome, b.id), '[]'::jsonb)
    into v_bairros
    from public.bairros b
    left join cats c on c.bairro_id = b.id;

  return jsonb_build_object('niveis', coalesce(v_niveis, '[]'::jsonb), 'bairros', v_bairros);
end;
$$;

-- ===== a exportação de Ocorrências =====
-- As mesmas linhas: quais têm foto sai de uma leitura só, e não de uma procura por ocorrência. A regra é a de app.admin_tem_foto.
create or replace function app.admin_lista_exportar(p_f jsonb, p_tipo text, p_pagina integer, p_tamanho integer)
returns jsonb
language plpgsql stable
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_membro uuid := (app.membro_atual()).id;
  v_ponto boolean := app.membro_tem('mapa', 'r');
  v_taxa boolean := p_f->>'situacao' is null and p_f->>'aba' = 'todas' and (p_f->>'dias')::int = 0;
  v_pular bigint := (p_pagina - 1)::bigint * p_tamanho;
  v_colunas jsonb;
  v_linhas jsonb;
  v_total int;
  v_impressao text;
begin
  if p_tipo = 'all' then
    v_colunas := '[{"chave":"protocolo","rotulo":"Protocolo","tipo":"texto"},
                   {"chave":"registro","rotulo":"Registro","tipo":"datahora"},
                   {"chave":"categoria","rotulo":"Categoria","tipo":"categoria"},
                   {"chave":"bairro","rotulo":"Bairro","tipo":"texto"},
                   {"chave":"situacao","rotulo":"Situação","tipo":"situacao"},
                   {"chave":"resolvido_em","rotulo":"Data de resolução","tipo":"datahora"},
                   {"chave":"dias_conserto","rotulo":"Dias até a resolução","tipo":"decimal"},
                   {"chave":"em_analise","rotulo":"Em análise","tipo":"booleano"},
                   {"chave":"duracao_dias","rotulo":"Duração em dias","tipo":"decimal"},
                   {"chave":"apoios","rotulo":"Apoios","tipo":"inteiro"},
                   {"chave":"foto","rotulo":"Foto","tipo":"booleano"},
                   {"chave":"acompanhando","rotulo":"Acompanhando","tipo":"booleano"}]'::jsonb
      || case when v_ponto then '[{"chave":"latitude","rotulo":"Latitude","tipo":"coordenada"},
                                  {"chave":"longitude","rotulo":"Longitude","tipo":"coordenada"}]'::jsonb else '[]'::jsonb end;
    with r as materialized (select * from app.admin_lista_recorte(p_f, v_membro)),
    -- a conta de app.vistos_total, de uma vez só
    ap as materialized (
      select v.problema_id, count(distinct v.usuario_id)::int as n
        from public.vistos v
        join (select pf.id from public.perfis pf where app.conta_valida(pf.id)) ok on ok.id = v.usuario_id
       where v.problema_id in (select r.problema_id from r) group by 1
    ),
    fo as materialized (
      select distinct re.problema_id from public.relatos re join public.perfis pf on pf.id = re.usuario_id
       where re.foto_path is not null and not re.oculto and not pf.excluido
    ),
    l as materialized (
      select r.*, pr.em_analise, coalesce(ap.n, 0) as apoios, fo.problema_id is not null as foto,
             round(r.duracao_min / 1440.0, 1) as duracao_dias, row_number() over (order by r.protocolo) as ordem
        from r join public.problemas pr on pr.id = r.problema_id
        left join ap on ap.problema_id = r.problema_id
        left join fo on fo.problema_id = r.problema_id
    )
    select (select count(*) from l),
           (select md5(coalesce(string_agg(row(l.protocolo, l.criado_em, l.categoria, l.bairro, l.situacao, l.resolvido_em, l.dias_conserto,
                     l.em_analise, l.apoios, l.foto, l.acompanhando,
                     case when v_ponto then l.ponto end)::text, ',' order by l.ordem), '')) from l),
           (select coalesce(jsonb_agg(
                     jsonb_build_object('protocolo', app.protocolo_texto(l.protocolo), 'registro', l.criado_em, 'categoria', l.categoria,
                                        'bairro', l.bairro, 'situacao', l.situacao, 'resolvido_em', l.resolvido_em,
                                        'dias_conserto', l.dias_conserto, 'em_analise', l.em_analise, 'duracao_dias', l.duracao_dias,
                                        'apoios', l.apoios, 'foto', l.foto, 'acompanhando', l.acompanhando)
                     || case when v_ponto then jsonb_build_object('latitude', ST_Y(l.ponto::geometry), 'longitude', ST_X(l.ponto::geometry))
                             else '{}'::jsonb end
                     order by l.ordem), '[]'::jsonb)
              from l where l.ordem > v_pular and l.ordem <= v_pular + p_tamanho)
      into v_total, v_impressao, v_linhas;

  elsif p_tipo = 'matrix' then
    -- como app.admin_matriz: linhas e colunas com pelo menos uma ocorrência, da maior para a menor
    with g as materialized (
      select r.bairro_id, r.bairro, r.categoria, count(*)::int as n from app.admin_lista_recorte(p_f, v_membro) r group by 1, 2, 3
    ),
    cat as materialized (select g.categoria, sum(g.n)::int as n from g group by 1),
    linhas as materialized (
      select b.bairro, b.n, row_number() over (order by b.n desc, app.sem_acento(b.bairro)) as ordem,
             jsonb_build_object('bairro', b.bairro, 'total', b.n) || jsonb_object_agg(c.categoria, coalesce(g.n, 0)) as linha
        from (select g.bairro_id, g.bairro, sum(g.n)::int as n from g group by 1, 2) b
       cross join cat c
        left join g on g.categoria = c.categoria and g.bairro_id is not distinct from b.bairro_id
       group by b.bairro_id, b.bairro, b.n
    )
    select '[{"chave":"bairro","rotulo":"Bairro","tipo":"texto"}]'::jsonb
           || (select coalesce(jsonb_agg(jsonb_build_object('chave', c.categoria, 'rotulo', c.categoria, 'tipo', 'inteiro', 'catalogo', 'categoria')
                                         order by c.n desc, c.categoria), '[]'::jsonb) from cat c)
           || '[{"chave":"total","rotulo":"Total","tipo":"inteiro"}]'::jsonb,
           (select count(*) from linhas),
           (select md5(coalesce(string_agg(l.linha::text, ',' order by l.ordem), '')) from linhas l),
           (select coalesce(jsonb_agg(l.linha order by l.ordem), '[]'::jsonb) from linhas l
             where l.ordem > v_pular and l.ordem <= v_pular + p_tamanho)
      into v_colunas, v_total, v_impressao, v_linhas;

  else
    v_colunas := case p_tipo when 'd' then '[{"chave":"data","rotulo":"Data","tipo":"data"}]'::jsonb
                             when 'c' then '[{"chave":"categoria","rotulo":"Categoria","tipo":"categoria"}]'::jsonb
                             else '[{"chave":"bairro","rotulo":"Bairro","tipo":"texto"}]'::jsonb end
      || '[{"chave":"recebidos","rotulo":"Recebidos","tipo":"inteiro"},
           {"chave":"abertos","rotulo":"Em aberto","tipo":"inteiro"},
           {"chave":"validacao","rotulo":"Em validação","tipo":"inteiro"},
           {"chave":"resolvidos","rotulo":"Resolvidos","tipo":"inteiro"},
           {"chave":"recusados","rotulo":"Recusados","tipo":"inteiro"},
           {"chave":"expirados","rotulo":"Expirados","tipo":"inteiro"}]'::jsonb
      || case when p_tipo = 'd' then '[]'::jsonb else
         '[{"chave":"taxa_resolucao","rotulo":"Taxa de resolução (%)","tipo":"decimal"},
           {"chave":"tempo_medio","rotulo":"Tempo médio (dias)","tipo":"decimal"},
           {"chave":"tempo_mediano","rotulo":"Tempo mediano (dias)","tipo":"decimal"}]'::jsonb end;
    with r as materialized (
      select case p_tipo when 'd' then ((x.criado_em at time zone 'America/Sao_Paulo')::date)::text
                         when 'c' then x.categoria::text else x.bairro_id::text end as g,
             x.bairro, x.situacao, x.dias_conserto
        from app.admin_lista_recorte(p_f, v_membro) x
    ),
    grupos as (
      select r.g, case when p_tipo = 'b' then r.bairro end as bairro, r.situacao, r.dias_conserto, 1 as n from r
      union all
      -- o dia sem ocorrência também tem linha
      select ((p_f->>'de')::date + i)::text, null, null, null, 0
        from generate_series(0, (p_f->>'ate')::date - (p_f->>'de')::date) i where p_tipo = 'd'
    ),
    soma as (
      select x.g, x.bairro, sum(x.n)::int as recebidos,
             (count(*) filter (where x.situacao = 'aberto'))::int as abertos,
             (count(*) filter (where x.situacao = 'validacao'))::int as validacao,
             (count(*) filter (where x.situacao = 'resolvido'))::int as resolvidos,
             (count(*) filter (where x.situacao = 'recusado'))::int as recusados,
             (count(*) filter (where x.situacao = 'expirado'))::int as expirados,
             round(avg(x.dias_conserto), 1) as medio,
             round((percentile_cont(0.5) within group (order by x.dias_conserto))::numeric, 1) as mediano
        from grupos x group by 1, 2
    ),
    l as materialized (
      select row_number() over (order by case when p_tipo = 'd' then s.g end, s.recebidos desc,
                                         case when p_tipo = 'c' then s.g::public.categoria end, app.sem_acento(coalesce(s.bairro, s.g))) as ordem,
             jsonb_build_object(
               case p_tipo when 'd' then 'data' when 'c' then 'categoria' else 'bairro' end, case when p_tipo = 'b' then s.bairro else s.g end,
               'recebidos', s.recebidos, 'abertos', s.abertos, 'validacao', s.validacao, 'resolvidos', s.resolvidos,
               'recusados', s.recusados, 'expirados', s.expirados)
             || case when p_tipo = 'd' then '{}'::jsonb else jsonb_build_object(
                  'taxa_resolucao', case when v_taxa then round(100.0 * s.resolvidos / nullif(s.recebidos - s.recusados, 0), 1) end,
                  'tempo_medio', s.medio, 'tempo_mediano', s.mediano) end as linha
        from soma s
    )
    select (select count(*) from l), (select md5(coalesce(string_agg(l.linha::text, ',' order by l.ordem), '')) from l),
           (select coalesce(jsonb_agg(l.linha order by l.ordem), '[]'::jsonb) from l where l.ordem > v_pular and l.ordem <= v_pular + p_tamanho)
      into v_total, v_impressao, v_linhas;
  end if;

  return jsonb_build_object('colunas', v_colunas, 'linhas', v_linhas, 'total', v_total, 'pagina', p_pagina,
                            'paginas', ceil(v_total::numeric / p_tamanho)::int, 'impressao', v_impressao);
end;
$$;

-- ===== recálculo dos emblemas =====
-- O mesmo nível que app.emblemas_de, só ele, sem as datas de conquista: o recálculo no fim de um banimento passa por milhares de contas.
-- O teste 70 confere as duas, conta por conta.
create function app.niveis_de(p_usuario uuid) returns table (codigo text, nivel int)
language plpgsql stable
set search_path = public, app, extensions, pg_temp
set plan_cache_mode = auto
as $$
#variable_conflict use_column
begin
  return query
  with creditos as materialized (
    select pl.tipo, p.categoria, p.bairro_id,
           app.semana_local(coalesce((select min(r.criado_em) from public.relatos r where r.problema_id = pl.problema_id and r.usuario_id = pl.usuario_id), pl.criado_em)) as semana
      from public.pontos_lancamentos pl join public.problemas p on p.id = pl.problema_id
     where pl.usuario_id = p_usuario and pl.tipo in ('relato', 'pioneiro')
       and exists (select 1 from public.perfis u where u.id = p_usuario and not u.banido)
  ),
  grupos as (
    select e.codigo, count(*) as total, count(distinct c.semana) as variedade
      from creditos c join app.especialidades e on e.categoria = c.categoria where c.tipo = 'relato' group by 1
    union all
    select 'primeiro_relato', count(*), count(distinct c.semana) from creditos c where c.tipo = 'relato' having count(*) > 0
    union all
    select 'fiscal_do_bairro', count(*), count(distinct c.categoria) from creditos c where c.tipo = 'relato' and c.bairro_id is not null group by c.bairro_id
    union all
    select 'pioneiro', count(*), count(distinct c.semana) from creditos c where c.tipo = 'pioneiro' having count(*) > 0
    union all
    -- a confirmação estornada no mesmo ciclo não dá a data, e o crédito só vale com mais confirmações do que estornos
    select 'confirmador', count(*), count(distinct app.semana_local(k.data))  + (count(*) filter (where k.data is null) > 0)::int
      from (select max(pl.criado_em) filter (where pl.tipo = 'confirmacao' and not exists (
                     select 1 from public.pontos_lancamentos x where x.usuario_id = pl.usuario_id and x.problema_id = pl.problema_id
                        and x.ciclo = pl.ciclo and x.tipo = 'estorno_confirmacao')) as data
              from public.pontos_lancamentos pl
             where pl.usuario_id = p_usuario and pl.tipo in ('confirmacao', 'estorno_confirmacao')
               and exists (select 1 from public.perfis u where u.id = p_usuario and not u.banido)
             group by pl.problema_id
            having count(*) filter (where pl.tipo = 'confirmacao') > count(*) filter (where pl.tipo = 'estorno_confirmacao')) k
    having count(*) > 0
  ),
  niveis as (
    select g.codigo, max(coalesce((select min(mt.nivel) - 1 from app.metas_especialidades mt
                                    where mt.codigo = g.codigo and not (g.total >= mt.quantidade and g.variedade >= mt.variedade)),
                                  (select max(mt.nivel) from app.metas_especialidades mt where mt.codigo = g.codigo), 0))::int as nivel
      from grupos g group by 1
  ),
  antigos as materialized (select distinct a.selo from app.selos_regra_antiga a where a.usuario_id = p_usuario)
  select e.codigo, greatest(coalesce(n.nivel, 0), (a.selo is not null)::int)
    from app.especialidades e left join niveis n on n.codigo = e.codigo left join antigos a on a.selo = e.codigo;
end;
$$;

-- As mesmas linhas: em plpgsql o plano fica guardado na conexão, em vez de ser refeito a cada conta.
create or replace function app.emblemas_de(p_usuario uuid)
returns TABLE(codigo text, nivel integer, total integer, variedade integer, prox_quantidade integer, prox_variedade integer, conquistado_em timestamp with time zone)
language plpgsql stable
set search_path = public, app, extensions, pg_temp
as $$
#variable_conflict use_column
begin
  return query
    with c as (
      -- grupo: o bairro no fiscal, 0 nos demais; dim: a categoria no fiscal, a semana nos demais
      select c.codigo,
             case when c.codigo = 'fiscal_do_bairro' then c.bairro_id else 0 end as grupo,
             c.problema_id, c.data,
             case when c.codigo = 'fiscal_do_bairro' then c.categoria::text
                  else app.semana_local(c.data)::text end as dim
        from app.contribuicoes c
       where c.usuario_id = p_usuario
    ),
    marcado as (
      select c.*,
             row_number() over (partition by c.codigo, c.grupo, c.dim order by c.data, c.problema_id) = 1 as dim_nova
        from c
    ),
    acum as (
      -- total e variedade acumulados na ordem do tempo, para achar a contribuição que fechou cada meta
      select m.codigo, m.grupo, m.data,
             count(*) over w as tot,
             count(*) filter (where m.dim_nova) over w as var
        from marcado m
      window w as (partition by m.codigo, m.grupo order by m.data, m.problema_id rows unbounded preceding)
    ),
    grupos as (
      select a.codigo, a.grupo, max(a.tot)::int as total, max(a.var)::int as variedade, max(a.data) as ultima
        from acum a
       group by a.codigo, a.grupo
    ),
    niveis as (
      select g.*,
             coalesce((select min(mt.nivel) - 1 from app.metas_especialidades mt
                        where mt.codigo = g.codigo
                          and not (g.total >= mt.quantidade and g.variedade >= mt.variedade)),
                      (select max(mt.nivel) from app.metas_especialidades mt where mt.codigo = g.codigo),
                      0)::int as nivel
        from grupos g
    ),
    escolhido as (
      select distinct on (n.codigo) n.*
        from niveis n
       order by n.codigo, n.nivel desc, n.total desc, n.variedade desc, n.grupo
    ),
    -- para cada meta, a primeira contribuição (no grupo escolhido) em que ela passou a valer
    fechos as (
      select a.codigo, mt.nivel, min(a.data) as data
        from acum a
        join escolhido s on s.codigo = a.codigo and s.grupo = a.grupo
        join app.metas_especialidades mt
          on mt.codigo = a.codigo and mt.nivel <= s.nivel
         and a.tot >= mt.quantidade and a.var >= mt.variedade
       group by a.codigo, mt.nivel
    ),
    base as (
      select e.codigo, e.ordem,
             coalesce(s.nivel, 0) as nivel_calc,
             coalesce(s.total, 0) as total,
             coalesce(s.variedade, 0) as variedade,
             s.grupo, s.ultima
        from app.especialidades e
        left join escolhido s on s.codigo = e.codigo
    ),
    final as (
      -- a regra antiga só é lida onde o nível calculado é 0
      select b.*,
             case when b.nivel_calc < 1
                   and app.tem_selo_antigo(p_usuario, b.codigo)
                  then 1 else b.nivel_calc end as nivel
        from base b
    )
    select f.codigo,
           f.nivel,
           f.total,
           f.variedade,
           prox.quantidade,
           prox.variedade,
           case
             when f.nivel = 0 then null
             when f.nivel_calc < f.nivel then f.ultima
             else (select max(fx.data) from fechos fx where fx.codigo = f.codigo and fx.nivel <= f.nivel)
           end
      from final f
      left join app.metas_especialidades prox on prox.codigo = f.codigo and prox.nivel = f.nivel + 1
     order by f.ordem;
end;
$$;

create or replace function app.refazer_emblemas(p_usuario uuid, p_antes_de timestamp with time zone)
returns void
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_ativo app.recalculos_metas;
  v_antes jsonb;
  v_codigos text[];
begin
  select coalesce(jsonb_object_agg(n.codigo, n.nivel), '{}'::jsonb) into v_antes from app.emblemas_nivel n where n.usuario_id = p_usuario;
  delete from app.emblemas_nivel where usuario_id = p_usuario;
  insert into app.emblemas_nivel (usuario_id, codigo, nivel)
  select p_usuario, e.codigo, e.nivel
    from public.perfis u
   cross join lateral app.niveis_de(u.id) e
   where u.id = p_usuario and not u.banido and not u.excluido and e.nivel >= 1;

  -- depois de refazer, e não antes: quem viu as metas novas vê também o recálculo, que entrou no mesmo commit
  v_ativo := app.recalculo_ativo();
  if v_ativo.id is null or p_usuario <= v_ativo.cursor then
    return;
  end if;
  select array_agg(n.codigo) into v_codigos from app.emblemas_nivel n
   where n.usuario_id = p_usuario and n.nivel > coalesce((v_antes->>n.codigo)::int, 0);
  if v_codigos is null then
    return;
  end if;
  -- a mesma trava de minhas_conquistas_novas, sempre depois da de emblemas_nivel
  perform pg_advisory_xact_lock(hashtextextended('conquistas_exibicao:' || p_usuario::text, 0));
  with pela_meta as (
    select g.codigo, k as nivel
      from (select n.codigo, case when p_antes_de = 'infinity' then n.nivel
                                  else least(n.nivel, app.nivel_antes_de(p_usuario, n.codigo, p_antes_de)) end as pela_meta
              from app.emblemas_nivel n where n.usuario_id = p_usuario and n.codigo = any (v_codigos)) g
     cross join lateral generate_series(1, g.pela_meta) k
     where g.pela_meta > coalesce((v_antes->>g.codigo)::int, 0)
  ), ja_pedidas as (
    -- skip locked: marcar_conquista_exibida trava estas linhas sem a trava acima, e em outra ordem
    update app.conquistas_exibicao x set exibido_em = app.agora(), reservado_ate = null
     where x.id in (select y.id from app.conquistas_exibicao y join pela_meta m using (codigo, nivel)
                     where y.usuario_id = p_usuario and y.exibido_em is null for update of y skip locked)
  )
  insert into app.conquistas_exibicao (usuario_id, codigo, nivel, exibido_em)
  select p_usuario, m.codigo, m.nivel, app.agora() from pela_meta m order by 2, 3
  on conflict (usuario_id, codigo, nivel) do nothing;
end;
$$;

-- ===== funções pequenas do banimento, da reversão e do conserto =====
-- As mesmas contas, em plpgsql: cada uma roda milhares de vezes numa sanção ou numa regra nova, e em sql era planejada de novo a cada vez.

create or replace function app.conta_valida(p_usuario uuid)
returns boolean
language plpgsql stable
set search_path = public, pg_temp
as $$
begin
  return (
    select exists (select 1 from public.perfis pf
                    where pf.id = p_usuario and not pf.banido and not pf.em_observacao));
end;
$$;

create or replace function app.conta_valida_sem_banimento(p_usuario uuid)
returns boolean
language plpgsql stable
set search_path = public, app, extensions, pg_temp
as $$
begin
  return (
    select exists (select 1 from public.perfis pf where pf.id = p_usuario and not pf.em_observacao)
       and not coalesce((app.penalidade_ativa(p_usuario)).observacao_antes, false));
end;
$$;

create or replace function app.valia_em(p_usuario uuid, p_em timestamp with time zone)
returns boolean
language plpgsql stable
set search_path = public, app, extensions, pg_temp
as $$
begin
  return (
    select case when pf.observacao_desde is null then not pf.em_observacao
                else p_em <= pf.observacao_desde or (pf.liberada_em >= pf.observacao_desde and pf.liberada_em <= p_em) is true end
      from public.perfis pf where pf.id = p_usuario);
end;
$$;

create or replace function app.relatores_validos(p_problema uuid, p_ciclo integer)
returns integer
language plpgsql stable
set search_path = public, pg_temp
as $$
begin
  return (
    select count(distinct r.usuario_id)::int
    from public.relatos r
    join public.perfis pf on pf.id = r.usuario_id
    where r.problema_id = p_problema and r.ciclo = p_ciclo and app.conta_valida(pf.id));
end;
$$;

create or replace function app.confirmacoes_validas(p_problema uuid, p_ciclo integer)
returns integer
language plpgsql stable
set search_path = public, pg_temp
as $$
begin
  return (
    select count(*)::int
    from public.confirmacoes_resolucao c
    join public.perfis pf on pf.id = c.usuario_id
    where c.problema_id = p_problema and c.ciclo = p_ciclo
      and c.zerada_em is null and app.conta_valida(pf.id));
end;
$$;

create or replace function app.sorteadas(p_problema uuid, p_ciclo integer, p_resposta text, p_tipo text DEFAULT 'publicar'::text)
returns integer
language plpgsql stable
set search_path = public, app, pg_temp
as $$
begin
  return (
    select count(distinct s.usuario_id)::int
      from public.sorteios s
     where s.problema_id = p_problema and s.ciclo = p_ciclo and s.tipo = p_tipo
       and s.sorteada and s.resposta = p_resposta
       and app.conta_valida(s.usuario_id));
end;
$$;

create or replace function app.nao_seguidos(p_problema uuid)
returns integer
language plpgsql stable
set search_path = public, app, pg_temp
as $$
begin
  return (
    with r as (
      select s.resposta, s.respondida_em
        from public.problemas pr
        join public.sorteios s on s.problema_id = pr.id and s.ciclo = pr.ciclo_atual
       where pr.id = p_problema and s.tipo = 'continua' and s.sorteada
         and s.resposta in ('sim', 'nao')
         and s.respondida_em > coalesce(pr.verificacao_zerada_em, '-infinity'::timestamptz)
         and app.conta_valida(s.usuario_id)
    )
    select count(*)::int from r
     where r.resposta = 'nao'
       and r.respondida_em > coalesce((select max(x.respondida_em) from r x where x.resposta = 'sim'),
                                      '-infinity'::timestamptz));
end;
$$;

create or replace function app.relato_novo(p_problema uuid, p_ciclo integer, p_desde timestamp with time zone)
returns timestamp with time zone
language plpgsql stable
set search_path = public, app, extensions, pg_temp
as $$
begin
  return (
    select min(r.criado_em) from public.relatos r
     where r.problema_id = p_problema and r.ciclo = p_ciclo and not r.oculto and r.criado_em > p_desde and app.valia_em(r.usuario_id, r.criado_em));
end;
$$;

create or replace function app.queda_vale(q app.penalidade_quedas, p_sem_banimento boolean)
returns boolean
language plpgsql stable
set search_path = public, app, extensions, pg_temp
as $$
begin
  return (
    with v as materialized (
      select x.tipo, x.usuario_id
        from (select distinct 'relato' as tipo, r.usuario_id from public.relatos r where q.parte = 'publicacao' and r.problema_id = q.problema_id and r.ciclo = 1
              union all
              select distinct s.resposta, s.usuario_id from public.sorteios s
               where q.parte = 'publicacao' and q.sorteio_limiar is not null and s.problema_id = q.problema_id and s.ciclo = 1 and s.tipo = 'publicar'
                 and s.sorteada and s.resposta in ('sim', 'nao')
              union all
              select 'confirmacao', c.usuario_id from public.confirmacoes_resolucao c
               where q.parte = 'resolucao' and c.problema_id = q.problema_id and c.ciclo = q.ciclo and c.zerada_em is null) x
       where case when p_sem_banimento then app.conta_valida_sem_banimento(x.usuario_id) else app.conta_valida(x.usuario_id) end
    ),
    n as (
      select count(*) filter (where v.tipo = 'relato') as relatos, count(*) filter (where v.tipo = 'sim') as sim,
             count(*) filter (where v.tipo = 'nao') as nao, count(*) filter (where v.tipo = 'confirmacao') as confirmacoes from v
    )
    select case when q.parte = 'resolucao' then n.confirmacoes >= q.limiar
                when q.sorteio_limiar is null then n.relatos >= q.limiar
                else n.relatos >= 1 and n.sim >= q.sorteio_limiar and (q.sorteio_admin or n.sim > n.nao) end
      from n);
end;
$$;

create or replace function app.queda_outra_causa(q app.penalidade_quedas)
returns boolean
language plpgsql stable
set search_path = public, app, extensions, pg_temp
as $$
begin
  return (
    select (pr.status = 'expirado' and q.expirada_em is null)
        or (pr.status = case q.parte when 'publicacao' then 'pendente' else 'aberto' end::public.status_problema and pr.analise_recusada_em >= q.caiu_em)
        or (q.parte = 'resolucao' and pr.verificacao_zerada_em >= q.caiu_em)
      from public.problemas pr where pr.id = q.problema_id);
end;
$$;

create or replace function app.queda_refeita(q app.penalidade_quedas)
returns boolean
language plpgsql stable
set search_path = public, app, extensions, pg_temp
as $$
begin
  return (
    select case when q.parte = 'publicacao' then pr.status in ('aberto', 'resolvido')
                when pr.ciclo_atual = q.ciclo then pr.status = 'resolvido'
                else pr.status in ('aberto', 'resolvido')
                     and not exists (select 1 from public.pontos_lancamentos l where l.problema_id = pr.id and l.ciclo = q.ciclo and l.tipo = 'estorno_confirmacao') end
      from public.problemas pr where pr.id = q.problema_id);
end;
$$;

create or replace function app.queda_relato_novo(q app.penalidade_quedas)
returns timestamp with time zone
language plpgsql stable
set search_path = public, app, extensions, pg_temp
as $$
begin
  return (
    select case when q.parte = 'resolucao' then app.relato_novo(q.problema_id, q.ciclo, greatest(q.em, q.caiu_em - interval '1 minute')) end);
end;
$$;

create or replace function app.problema_tem_banida(p_problema uuid)
returns boolean
language plpgsql stable
set search_path = public, app, extensions, pg_temp
as $$
begin
  return (
    select exists (select 1 from public.perfis pf
                    where pf.banido and pf.id in (select r.usuario_id from public.relatos r where r.problema_id = p_problema
                                                  union all select c.usuario_id from public.confirmacoes_resolucao c where c.problema_id = p_problema
                                                  union all select s.usuario_id from public.sorteios s where s.problema_id = p_problema and s.sorteada and s.resposta is not null)));
end;
$$;

create or replace function app.contribuicao_apos_recusa(p_problema uuid, p_motivo text)
returns boolean
language plpgsql stable
set search_path = public, pg_temp
as $$
begin
  return (
    select exists (
      select 1
        from public.problemas pr
        join lateral (
          select r.usuario_id, r.criado_em from public.relatos r
           where p_motivo = 'publicacao' and r.problema_id = pr.id and r.ciclo = pr.ciclo_atual
          union all
          select c.usuario_id, c.criado_em from public.confirmacoes_resolucao c
           where p_motivo = 'resolucao' and c.problema_id = pr.id and c.ciclo = pr.ciclo_atual
             and c.zerada_em is null
        ) x on true
       where pr.id = p_problema and app.conta_valida(x.usuario_id)
         and x.criado_em > pr.analise_recusada_em
    ));
end;
$$;

create or replace function app.so_contas_novas(p_problema uuid, p_motivo text)
returns boolean
language plpgsql stable
set search_path = public, pg_temp
as $$
begin
  return (
    select not exists (
      select 1
        from public.problemas pr
        join lateral (
          select r.usuario_id from public.relatos r
           where p_motivo = 'publicacao' and r.problema_id = pr.id and r.ciclo = pr.ciclo_atual
          union all
          select c.usuario_id from public.confirmacoes_resolucao c
           where p_motivo = 'resolucao' and c.problema_id = pr.id and c.ciclo = pr.ciclo_atual
             and c.zerada_em is null
        ) x on true
        join public.perfis pf on pf.id = x.usuario_id
       where pr.id = p_problema and app.conta_valida(pf.id)
         and pf.criado_em <= app.agora() - make_interval(days => app.cfg('obs_conta_nova_dias')::int)
    ));
end;
$$;

create or replace function app.destino_resolucao(p_problema problemas)
returns text
language plpgsql stable
set search_path = public, app, extensions, pg_temp
as $$
begin
  return (
    select case when p_problema.analise_recusada_em is not null and not app.contribuicao_apos_recusa(p_problema.id, 'resolucao') then null
                when app.regra_conta_nova_ativa() and app.so_contas_novas(p_problema.id, 'resolucao') then 'analise'
                else 'resolver' end);
end;
$$;

create or replace function app.marcar_emblemas(p_usuarios uuid[])
returns void
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  insert into app.emblemas_pendentes (usuario_id)
  select distinct u from unnest(p_usuarios) u where u is not null
  on conflict do nothing;
end;
$$;

-- O gatilho dispara uma vez por conta marcada, e a primeira vez já refaz todas, em ordem: as seguintes só conferem, pela chave, que a
-- linha delas saiu, em vez de percorrer de novo as que a transação apagou.
create or replace function app.gat_emblemas_drenar()
returns trigger
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_xid xid8 := pg_current_xact_id();
  v uuid;
begin
  if not exists (select 1 from app.emblemas_pendentes p where p.xid = new.xid and p.usuario_id = new.usuario_id) then
    return null;
  end if;
  for v in select p.usuario_id from app.emblemas_pendentes p where p.xid = v_xid order by 1 loop
    perform app.recalcular_emblemas(v);
  end loop;
  delete from app.emblemas_pendentes p where p.xid = v_xid;
  return null;
end;
$$;

-- As guardas do banimento começam vazias, e o plano guardado enquanto elas estão assim percorreria a tabela inteira a cada linha.
alter function app.aplicar_penalidade(uuid, text, int, text, uuid) set enable_seqscan = off;
alter function app.desfazer_penalidade(bigint, text, uuid[]) set enable_seqscan = off;

-- ===== a regra da conta nova =====
-- A mesma resposta: para saber se há contas antigas bastantes, para de contar quando chega lá. Contava todas, uma a uma, a cada ocorrência
-- que ia ser publicada ou resolvida.
create or replace function app.regra_conta_nova_ativa() returns boolean
language plpgsql stable
set search_path = public, pg_temp
as $$
declare
  v_dias numeric := app.cfg('obs_conta_nova_dias');
  v_base numeric := app.cfg('obs_base_contas_antigas');
  v_ate timestamptz := app.agora() - make_interval(days => v_dias::int);
begin
  return v_dias > 0
     and (select count(*) from (select 1 from public.perfis pf
                                 where app.conta_valida(pf.id) and not pf.excluido and pf.criado_em <= v_ate limit greatest(0, ceil(v_base))) x) >= v_base;
end;
$$;

-- ===== grants =====
revoke all on function app.padrao_busca(text), app.admin_lista_posicoes(jsonb, uuid, text, int), app.niveis_de(uuid) from public, anon, authenticated;
