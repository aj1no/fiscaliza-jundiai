-- Painel administrativo (lote 07): recorrências: pares de ocorrências próximas, em que a nova foi registrada depois de um conserto de outra.
-- É proximidade, não prova: nada aqui diz que o defeito é o mesmo. Só distância real entre os pontos; nenhum nome de rua (D7, D15).
-- A nova é uma ocorrência do recorte (app.admin_recorte: a data do registro define o período, recusadas fora). O conserto é um ciclo
-- concluído de OUTRA ocorrência da mesma categoria, também não recusada, em qualquer data e bairro, num dia de Jundiaí anterior ao do
-- registro. Reabrir a mesma ocorrência nunca forma par.
-- Metros com duas casas: é esse número que decide se está no raio e se passa dos 100 m, o mesmo que a tela mostra e a exportação leva.
-- Reversão: supabase/reversao/20261222000710_admin_recorrencias.sql.

-- Os consertos anteriores a até 100 m, sem ordem. Sem "set search_path" e com nomes completos: o planejador a abre dentro da consulta.
-- A folga de 1 cm no ST_DWithin deixa o limite por conta do arredondamento.
create function app.recorrencia_candidatos(p_problema uuid)
returns table (conserto_problema uuid, conserto_ciclo int, conserto_em timestamptz, metros numeric)
language sql stable
as $$
  select c.problema_id, c.numero, c.fim, d.metros
    from public.problemas n
    join public.problemas a on a.categoria = n.categoria and a.id <> n.id and extensions.st_dwithin(a.ponto, n.ponto, 100.01)
    join public.ciclos c on c.problema_id = a.id
    cross join lateral (select round(extensions.st_distance(a.ponto, n.ponto)::numeric, 2) as metros) d
   where n.id = p_problema and d.metros <= 100
     and app.dia_local(c.fim) < app.dia_local(n.criado_em)
     and app.situacao_regra(a.status, a.id, a.analise_recusada_em, a.publicado_em) <> 'recusado'
$$;

-- O ponto em metros no elipsoide WGS84 (x, y, z), e em graus. Sem "set search_path": é aberta dentro da consulta.
create function app.recorrencia_xyz(p_ponto extensions.geography) returns table (x float8, y float8, z float8, lat float8, lng float8)
language sql immutable
as $$
  select e.n * cosd(g.lat) * cosd(g.lng), e.n * cosd(g.lat) * sind(g.lng), e.n * (1 - 0.0066943799901413165) * sind(g.lat), g.lat, g.lng
    from (select extensions.st_y(p_ponto::extensions.geometry) as lat, extensions.st_x(p_ponto::extensions.geometry) as lng) g
   cross join lateral (select 6378137 / sqrt(1 - 0.0066943799901413165 * sind(g.lat) * sind(g.lat)) as n) e
$$;

-- Um par por ocorrência nova que tem algum candidato. O automático: dentro do raio, o conserto de dia mais recente e, no mesmo dia, o
-- mais perto; sem nenhum dentro, o mais perto de todos. Empate completo: o conserto de hora mais recente.
-- As regras são as de app.recorrencia_candidatos, contadas de uma vez para o recorte inteiro: chamá-la uma vez por ocorrência passa dos 8 s
-- da API com dez vezes o volume de hoje (a prova 67 confere que as duas dizem o mesmo). Os vizinhos saem de uma grade com casas de
-- raio/100000 grau (maiores que o raio nos dois sentidos até a latitude 25), primeiro no raio e, só para quem sobrou, em 100 m. A distância
-- é a corda entre os pontos, que a 100 m só difere da geodésica na casa do nanômetro. A chave junta dias, centímetros e a posição do
-- conserto num número só, para o min() escolher sem ordenar milhões de pares.
create function app.recorrencia_pares(p jsonb, p_raio int)
returns table (problema_id uuid, protocolo bigint, dia date, conserto_problema uuid, conserto_ciclo int, conserto_em timestamptz,
               metros numeric, dias int, dentro boolean)
language sql stable
set search_path = public, app, extensions, pg_temp
set enable_nestloop = off
set enable_sort = off
set work_mem = '64MB'
as $$
  with n as materialized (
    select r.problema_id, r.protocolo, r.categoria, app.dia_local(r.criado_em) as dia, x.*
      from app.admin_recorte(p) r cross join lateral app.recorrencia_xyz(r.ponto) x
  ),
  c as materialized (
    select a.id, k.numero, k.fim, a.categoria, app.dia_local(k.fim) as dia, x.*,
           row_number() over (order by k.fim desc, a.id, k.numero desc) as pos
      from public.ciclos k join public.problemas a on a.id = k.problema_id
     cross join lateral app.recorrencia_xyz(a.ponto) x
     where k.fim is not null and app.dia_local(k.fim) < (p->>'ate')::date
       and (p->>'categoria' is null or a.categoria = (p->>'categoria')::public.categoria)
       and app.situacao_regra(a.status, a.id, a.analise_recusada_em, a.publicado_em) <> 'recusado'
  ),
  -- no raio: cada conserto nas nove casas em volta dele; chave com dias, centímetros e posição
  v1 as materialized (select n.*, floor(n.lng * 100000 / p_raio)::int as cx, floor(n.lat * 100000 / p_raio)::int as cy from n),
  w1 as materialized (
    select c.*, floor(c.lng * 100000 / p_raio)::int + g / 3 - 1 as cx, floor(c.lat * 100000 / p_raio)::int + g % 3 - 1 as cy
      from c cross join generate_series(0, 8) g
  ),
  perto as materialized (
    select v.problema_id, min(((v.dia - w.dia)::bigint << 38) | (round(100 * sqrt((w.x - v.x) * (w.x - v.x) + (w.y - v.y) * (w.y - v.y) + (w.z - v.z) * (w.z - v.z)))::bigint << 24) | w.pos) as chave
      from w1 w join v1 v on v.categoria = w.categoria and v.cx = w.cx and v.cy = w.cy and v.dia > w.dia and v.problema_id <> w.id
     where round(100 * sqrt((w.x - v.x) * (w.x - v.x) + (w.y - v.y) * (w.y - v.y) + (w.z - v.z) * (w.z - v.z))) <= p_raio * 100
     group by v.problema_id
  ),
  -- quem não tem nenhum no raio, em 100 m: chave com centímetros e posição
  v2 as materialized (
    select n.*, floor(n.lng * 1000)::int as cx, floor(n.lat * 1000)::int as cy from n
     where p_raio < 100 and n.problema_id not in (select q.problema_id from perto q)
  ),
  w2 as materialized (
    select c.*, floor(c.lng * 1000)::int + g / 3 - 1 as cx, floor(c.lat * 1000)::int + g % 3 - 1 as cy
      from c cross join generate_series(0, 8) g where p_raio < 100
  ),
  longe as materialized (
    select v.problema_id, min((round(100 * sqrt((w.x - v.x) * (w.x - v.x) + (w.y - v.y) * (w.y - v.y) + (w.z - v.z) * (w.z - v.z)))::bigint << 24) | w.pos) as chave
      from w2 w join v2 v on v.categoria = w.categoria and v.cx = w.cx and v.cy = w.cy and v.dia > w.dia and v.problema_id <> w.id
     where round(100 * sqrt((w.x - v.x) * (w.x - v.x) + (w.y - v.y) * (w.y - v.y) + (w.z - v.z) * (w.z - v.z))) <= 10000
     group by v.problema_id
  )
  select n.problema_id, n.protocolo, n.dia, c.id, c.numero, c.fim, round(((m.chave >> 24) & 16383) / 100.0, 2), n.dia - c.dia, m.dentro
    from (select q.*, true as dentro from perto q union all select q.*, false from longe q) m
    join n on n.problema_id = m.problema_id
    join c on c.pos = m.chave & 16777215
$$;

-- Os pares do escopo, em ordem: recentes (dia do registro), curtos (menos dias) ou perto (menos metros); no empate, o mais perto e, por
-- fim, o protocolo mais novo.
create function app.recorrencia_lista(p jsonb, p_raio int, p_escopo text, p_ordem text)
returns table (ordem bigint, problema_id uuid, protocolo bigint, dia date, conserto_problema uuid, conserto_ciclo int, conserto_em timestamptz,
               metros numeric, dias int, dentro boolean, n_dentro bigint, n_todos bigint)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  with t as materialized (select * from app.recorrencia_pares(p, p_raio)),
  n as (select count(*) filter (where t.dentro) as dentro, count(*) as todos from t),
  e as (select * from t where p_escopo = 'todos' or t.dentro = (p_escopo = 'dentro'))
  -- a linha com ordem nula leva as contagens quando o escopo não tem par
  select case when e.problema_id is not null then row_number() over (
           order by case p_ordem when 'recentes' then -(e.dia - date '2000-01-01') when 'curtos' then e.dias end nulls last, e.metros, e.protocolo desc) end,
         e.*, n.dentro, n.todos
    from n left join e on true
$$;

create function app.recorrencia_contagens(p_dentro bigint, p_todos bigint) returns jsonb
language sql immutable
set search_path = public, app, extensions, pg_temp
as $$
  select jsonb_build_object('dentro', p_dentro, 'fora', p_todos - p_dentro, 'todos', p_todos)
$$;

-- Uma ponta do par. O ponto exato só com mapa R, como no resto do painel; sem ele, lat e lng vêm nulos.
create function app.recorrencia_ponta(p_problema uuid, p_ponto boolean) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select jsonb_build_object('problema_id', pr.id, 'protocolo', pr.protocolo, 'protocolo_texto', app.protocolo_texto(pr.protocolo),
                            'categoria', pr.categoria, 'bairro_id', pr.bairro_id, 'bairro', b.nome, 'situacao', app.situacao_painel(pr),
                            'criado_em', pr.criado_em,
                            'lat', case when p_ponto then ST_Y(pr.ponto::geometry) end, 'lng', case when p_ponto then ST_X(pr.ponto::geometry) end)
    from public.problemas pr left join public.bairros b on b.id = pr.bairro_id where pr.id = p_problema
$$;

create function app.recorrencia_conserto(p_problema uuid, p_ciclo int, p_em timestamptz, p_ponto boolean) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select app.recorrencia_ponta(p_problema, p_ponto) || jsonb_build_object('ciclo', p_ciclo, 'conserto_em', p_em, 'dia', app.dia_local(p_em))
$$;

-- raio, escopo e ordem da exportação.
create function app.recorrencias_filtros(p jsonb) returns jsonb
language plpgsql immutable
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_raio text := coalesce(nullif(p->>'raio', ''), '25');
  v_escopo text := coalesce(nullif(p->>'escopo', ''), 'dentro');
  v_ordem text := coalesce(nullif(p->>'ordem', ''), 'recentes');
begin
  if v_raio not in ('10', '25', '50', '100') or v_escopo not in ('dentro', 'fora', 'todos') or v_ordem not in ('recentes', 'curtos', 'perto') then
    raise exception 'parametros_invalidos';
  end if;
  return jsonb_build_object('raio', v_raio::int, 'escopo', v_escopo, 'ordem', v_ordem);
end;
$$;

-- ===== o que a tela chama =====
-- contagens: um par por ocorrência nova; não mudam com o escopo. outros_candidatos: quantos consertos anteriores a até 100 m ela tem além
-- do escolhido. p_referencia: como em admin_estatisticas.
create function public.admin_recorrencias(
  p_filtros jsonb, p_raio int, p_escopo text, p_ordem text, p_pagina int, p_tamanho int default 40, p_referencia jsonb default null
) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_f jsonb;
  v_ref jsonb;
  v_ant_f jsonb;
  v_ponto boolean;
begin
  perform app.exigir_permissao('estatisticas', 'r');
  if p_raio is null or p_raio not in (10, 25, 50, 100) or p_escopo is null or p_escopo not in ('dentro', 'fora', 'todos')
     or p_ordem is null or p_ordem not in ('recentes', 'curtos', 'perto')
     or p_pagina is null or p_pagina < 1 or p_tamanho is null or p_tamanho not between 1 and 100 then
    raise exception 'parametros_invalidos';
  end if;
  v_f := app.admin_filtros(p_filtros);
  v_ref := app.referencia_valida(v_f, p_referencia);
  v_ant_f := app.referencia_filtros(v_f, v_ref);
  v_ponto := app.membro_tem('mapa', 'r');
  return (
    with l as materialized (select * from app.recorrencia_lista(v_f, p_raio, p_escopo, p_ordem)),
    pg as materialized (select * from l where l.ordem > (p_pagina - 1)::bigint * p_tamanho and l.ordem <= p_pagina::bigint * p_tamanho)
    select jsonb_build_object(
      'filtros', v_f, 'raio', p_raio, 'escopo', p_escopo, 'ordem', p_ordem, 'pagina', p_pagina, 'tamanho', p_tamanho, 'com_pontos', v_ponto,
      'pares', (select coalesce(jsonb_agg(jsonb_build_object(
                         'novo', app.recorrencia_ponta(pg.problema_id, v_ponto) || jsonb_build_object('dia', pg.dia),
                         'conserto', app.recorrencia_conserto(pg.conserto_problema, pg.conserto_ciclo, pg.conserto_em, v_ponto),
                         'metros', pg.metros, 'dias', pg.dias, 'dentro', pg.dentro,
                         'outros_candidatos', (select count(*) - 1 from app.recorrencia_candidatos(pg.problema_id))) order by pg.ordem), '[]'::jsonb) from pg),
      'contagens', (select app.recorrencia_contagens(l.n_dentro, l.n_todos) from l limit 1),
      'referencia', v_ref || jsonb_build_object('contagens',
        case when v_ant_f is not null then (select app.recorrencia_contagens(count(*) filter (where a.dentro), count(*)) from app.recorrencia_pares(v_ant_f, p_raio) a) end),
      'total', (select count(l.ordem) from l)));
end;
$$;

-- Todos os consertos anteriores de uma ocorrência, do dia mais recente para o mais antigo e, no mesmo dia, do mais perto para o mais longe.
create function public.admin_recorrencia_candidatos(p_problema uuid) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_ponto boolean;
  v_dia date;
begin
  perform app.exigir_permissao('estatisticas', 'r');
  select app.dia_local(pr.criado_em) into v_dia from public.problemas pr where pr.id = p_problema and app.situacao_painel(pr) <> 'recusado';
  if not found then
    raise exception 'nao_encontrado';
  end if;
  v_ponto := app.membro_tem('mapa', 'r');
  return jsonb_build_object(
    'novo', app.recorrencia_ponta(p_problema, v_ponto) || jsonb_build_object('dia', v_dia), 'com_pontos', v_ponto,
    'candidatos', (select coalesce(jsonb_agg(jsonb_build_object(
                            'conserto', app.recorrencia_conserto(c.conserto_problema, c.conserto_ciclo, c.conserto_em, v_ponto),
                            'metros', c.metros, 'dias', v_dia - app.dia_local(c.conserto_em))
                            order by app.dia_local(c.conserto_em) desc, c.metros, c.conserto_em desc, c.conserto_problema, c.conserto_ciclo desc), '[]'::jsonb)
                     from app.recorrencia_candidatos(p_problema) c));
end;
$$;

-- ===== exportação =====
-- Os pares automáticos do período e depois os da referência, no escopo e na ordem pedidos. Sem coluna de rua e sem coordenadas.
create function app.recorrencias_colunas() returns jsonb
language sql immutable
set search_path = public, app, extensions, pg_temp
as $$
  select '[{"chave":"periodo","rotulo":"Período","tipo":"texto"},
           {"chave":"categoria","rotulo":"Categoria","tipo":"categoria"},
           {"chave":"protocolo_anterior","rotulo":"Protocolo anterior","tipo":"texto"},
           {"chave":"conserto","rotulo":"Conserto","tipo":"data"},
           {"chave":"bairro_anterior","rotulo":"Bairro anterior","tipo":"texto"},
           {"chave":"protocolo_novo","rotulo":"Novo protocolo","tipo":"texto"},
           {"chave":"registro","rotulo":"Data do relato","tipo":"data"},
           {"chave":"bairro_novo","rotulo":"Novo bairro","tipo":"texto"},
           {"chave":"metros","rotulo":"Distância (m)","tipo":"decimal"},
           {"chave":"raio","rotulo":"Raio (m)","tipo":"inteiro"},
           {"chave":"dias","rotulo":"Dias depois","tipo":"inteiro"},
           {"chave":"dentro","rotulo":"Dentro do raio","tipo":"booleano"}]'::jsonb
$$;

create function app.recorrencias_linhas(p jsonb) returns table (ordem bigint, linha jsonb)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select row_number() over (order by q.g, l.ordem),
         jsonb_build_object('periodo', q.rotulo, 'categoria', n.categoria, 'protocolo_anterior', app.protocolo_texto(a.protocolo),
                            'conserto', app.dia_local(l.conserto_em), 'bairro_anterior', ba.nome, 'protocolo_novo', app.protocolo_texto(l.protocolo),
                            'registro', l.dia, 'bairro_novo', bn.nome, 'metros', l.metros, 'raio', (p->>'raio')::int, 'dias', l.dias, 'dentro', l.dentro)
    from (values (1, 'Atual', p), (2, 'Referência', app.referencia_filtros(p, p->'referencia'))) q(g, rotulo, f)
    cross join lateral app.recorrencia_lista(q.f, (p->>'raio')::int, p->>'escopo', p->>'ordem') l
    join public.problemas n on n.id = l.problema_id
    join public.problemas a on a.id = l.conserto_problema
    left join public.bairros bn on bn.id = n.bairro_id
    left join public.bairros ba on ba.id = a.bairro_id
$$;

revoke all on function app.recorrencia_candidatos(uuid), app.recorrencia_xyz(extensions.geography), app.recorrencia_pares(jsonb, int), app.recorrencia_lista(jsonb, int, text, text),
  app.recorrencia_contagens(bigint, bigint), app.recorrencia_ponta(uuid, boolean), app.recorrencia_conserto(uuid, int, timestamptz, boolean),
  app.recorrencias_filtros(jsonb), app.recorrencias_colunas(), app.recorrencias_linhas(jsonb) from public, anon, authenticated;
revoke all on function public.admin_recorrencias(jsonb, int, text, text, int, int, jsonb), public.admin_recorrencia_candidatos(uuid) from public, anon;
grant execute on function public.admin_recorrencias(jsonb, int, text, text, int, int, jsonb), public.admin_recorrencia_candidatos(uuid) to authenticated;

-- ===== o que muda nas funções da migração 700 =====
-- Entram os pares. É uma linha por ocorrência, com protocolo: exige lista R.
create or replace function app.exportacoes_permitidas() returns table (area text, tipo text, detalhado boolean)
language sql immutable
set search_path = public, app, extensions, pg_temp
as $$
  select a.area, t.tipo, t.detalhado
    from (values ('geral'), ('mapa'), ('lista')) a(area)
   cross join (values ('all', true), ('matrix', false), ('d', false), ('c', false), ('b', false)) t(tipo, detalhado)
  union all
  select 'comunidade', 'diretorio', false
  union all
  select 'estatisticas', t.tipo, t.detalhado
    from (values ('insight', false), ('insight-groups', false), ('insight-days', false), ('insight-hours', false), ('insight-points', true), ('all', true)) t(tipo, detalhado)
$$;

create or replace function app.exportacao_filtros(p_area text, p_filtros jsonb) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select case p_area when 'lista' then app.admin_lista_filtros(p_filtros) when 'comunidade' then app.comunidade_filtros(p_filtros)
                     when 'estatisticas' then app.estatisticas_filtros(p_filtros) || app.recorrencias_filtros(p_filtros) else app.admin_filtros(p_filtros) end
$$;

create or replace function app.estatisticas_exportar(p jsonb, p_tipo text, p_pagina int, p_tamanho int) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  with l as materialized (
    select * from app.estatisticas_linhas(p, p_tipo) where p_tipo <> 'insight-points'
    union all
    select * from app.recorrencias_linhas(p) where p_tipo = 'insight-points'
  )
  select jsonb_build_object(
    'colunas', case when p_tipo = 'insight-points' then app.recorrencias_colunas() else app.estatisticas_colunas(p_tipo) end,
    'linhas', (select coalesce(jsonb_agg(l.linha order by l.ordem), '[]'::jsonb) from l
                where l.ordem > (p_pagina - 1)::bigint * p_tamanho and l.ordem <= p_pagina::bigint * p_tamanho),
    'total', (select count(*) from l), 'pagina', p_pagina, 'paginas', (select ceil(count(*)::numeric / p_tamanho)::int from l),
    'impressao', (select md5(coalesce(string_agg(l.linha::text, ',' order by l.ordem), '')) from l))
$$;
