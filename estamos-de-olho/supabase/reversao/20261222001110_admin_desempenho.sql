-- Reversão de migrations/20261222001110_admin_desempenho.sql (não é migração: roda à mão ou por scripts/admin-v1/reversao.mjs, só na
-- pilha descartável). Nenhum dado muda: as funções voltam ao texto que tinham na 1000.

alter function app.aplicar_penalidade(uuid, text, int, text, uuid) reset enable_seqscan;
alter function app.desfazer_penalidade(bigint, text, uuid[]) reset enable_seqscan;

create or replace function app.admin_lista_ordenada(p jsonb, p_membro uuid, p_ordem text, p_dir integer)
returns TABLE(problema_id uuid, protocolo bigint, categoria categoria, bairro text, situacao text, criado_em timestamp with time zone, duracao_min integer, acompanhando boolean, posicao bigint)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  with b as materialized (
    select ba.id, ba.nome, app.sem_acento(ba.nome) as chave from public.bairros ba
  ),
  exp as materialized (
    select e.problema_id, max(e.criado_em) as em from public.eventos e where e.tipo = 'expirado' group by 1
  ),
  r as materialized (
    select x.problema_id, x.protocolo, x.categoria, x.bairro_id, x.situacao, x.criado_em
      from app.admin_recorte_base(p) x
     where (p->>'situacao' is null or x.situacao = p->>'situacao')
       and (p->>'protocolo' is null or x.protocolo = (p->>'protocolo')::bigint)
  ),
  d as materialized (
    select r.*, b.nome, b.chave, a.membro_id is not null as acompanhando,
           greatest(0, extract(epoch from coalesce(
             case r.situacao when 'resolvido' then coalesce(c.fim, pr.resolvido_em)
                             when 'recusado' then coalesce(c.fim, pr.analise_recusada_em)
                             when 'expirado' then exp.em end, app.agora()) - coalesce(c.inicio, r.criado_em))) as duracao_s
      from r
      join public.problemas pr on pr.id = r.problema_id
      left join public.ciclos c on c.problema_id = pr.id and c.numero = pr.ciclo_atual
      left join b on b.id = r.bairro_id
      left join exp on exp.problema_id = r.problema_id
      left join app.admin_acompanhamentos a on a.membro_id = p_membro and a.problema_id = r.problema_id
  ),
  -- a mesma conta de app.vistos_total, de uma vez só e apenas quando a ordem pede: por linha, ela custa
  -- 1,8 s em 12.818 ocorrências
  validas as materialized (
    select pf.id from public.perfis pf where p_ordem = 'apoios' and app.conta_valida(pf.id)
  ),
  ap as materialized (
    select v.problema_id, count(distinct v.usuario_id) as n
      from public.vistos v join validas on validas.id = v.usuario_id
     where p_ordem = 'apoios' group by 1
  ),
  -- só quem tem moderação R usa Sinalizadas; para os outros vem vazio, sem dizer que há fila
  sinal as materialized (
    select distinct i.problema_id from app.fila_itens() i where p->>'exibir' = 'sinalizadas' and app.membro_tem('moderacao', 'r')
  ),
  l as (
    select d.*, m.duracao_min, p->>'aba' = 'todas' or d.situacao = p->>'aba' as na_aba,
           case p_ordem when 'registro' then extract(epoch from d.criado_em)
                        when 'duracao' then d.duracao_s
                        when 'apoios' then coalesce(ap.n, 0)
                        when 'situacao' then array_position(array['aberto', 'validacao', 'resolvido', 'recusado', 'expirado'], d.situacao)
           end as num,
           case p_ordem when 'categoria' then d.categoria::text when 'local' then d.chave end as txt
      from d cross join lateral (select floor(d.duracao_s / 60)::int as duracao_min) m
      left join ap on ap.problema_id = d.problema_id
     where ((p->>'dias')::int = 0
            or (d.situacao in ('aberto', 'validacao') and m.duracao_min >= (p->>'dias')::int * 1440))
       and case p->>'exibir'
             when 'acompanhadas' then d.acompanhando
             when 'com_foto' then app.admin_tem_foto(d.problema_id)
             when 'sinalizadas' then d.problema_id in (select sinal.problema_id from sinal)
             else true end
       -- strpos: %, _ e \ são texto. Só o relato que a moderação não escondeu.
       and (p->>'busca' is null
            or strpos(d.chave, p->>'busca') > 0
            or exists (select 1 from public.relatos re
                        where re.problema_id = d.problema_id and not re.oculto
                          and strpos(app.sem_acento(normalize(re.descricao)), p->>'busca') > 0))
  )
  select l.problema_id, l.protocolo, l.categoria, l.nome, l.situacao, l.criado_em, l.duracao_min, l.acompanhando,
         case when l.na_aba then row_number() over (
           partition by l.na_aba
           order by case when p_dir = 1 then l.num end asc nulls last, case when p_dir = -1 then l.num end desc nulls last,
                    case when p_dir = 1 then l.txt end asc nulls last, case when p_dir = -1 then l.txt end desc nulls last,
                    l.protocolo desc) end
    from l
$$;

revoke all on function app.admin_lista_ordenada(jsonb, uuid, text, int) from public, anon, authenticated;

create or replace function app.uuid_ou_nulo(p text)
returns uuid
language sql
 IMMUTABLE
set search_path = public, app, extensions, pg_temp
as $$
  select case when p ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p::uuid end
$$;

create or replace function app.publicacao_recusada(p_problema uuid)
returns boolean
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select exists (
    select 1 from public.problemas pr
     where pr.id = p_problema and pr.analise_recusada_em is not null and not pr.em_analise
       and not app.contribuicao_apos_recusa(pr.id, 'publicacao')
       and 'publicacao' = coalesce(
             (select a.antes->>'analise_motivo' from app.admin_auditoria a
               where a.protocolo = pr.protocolo and a.criado_em = pr.analise_recusada_em
                 and a.antes->>'analise_motivo' is not null
               order by a.id desc limit 1),
             case when exists (select 1 from public.confirmacoes_resolucao c
                                where c.problema_id = pr.id and c.ciclo = pr.ciclo_atual
                                  and c.criado_em <= pr.analise_recusada_em
                                  and (c.zerada_em is null or c.zerada_em > pr.analise_recusada_em))
                  then 'resolucao' else 'publicacao' end))
$$;

create or replace function app.contas_visiveis(p jsonb)
returns uuid[]
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select coalesce(array_agg(pf.id order by t.o), '{}')
    from jsonb_array_elements_text(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) with ordinality t(x, o)
    join public.perfis pf on pf.id = app.uuid_ou_nulo(t.x) and not pf.excluido
$$;

create or replace function app.sinal_problemas(p_regra text, p_detalhe jsonb)
returns uuid[]
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select case
    when p_regra in ('contas_em_sequencia', 'problema_falso') then array_remove(array[app.uuid_ou_nulo(p_detalhe->>'problema')], null)
    when p_regra = 'grupinho' and jsonb_typeof(p_detalhe->'problemas') = 'array'
         and (p_detalhe->>'com' is null or cardinality(app.contas_visiveis(jsonb_build_array(p_detalhe->'com'))) = 1)
      then (select coalesce(array_agg(u.id order by u.o), '{}')
              from (select app.uuid_ou_nulo(t.x) as id, t.o from jsonb_array_elements_text(p_detalhe->'problemas') with ordinality t(x, o)) u
             where u.id is not null)
    else '{}'::uuid[] end
$$;

create or replace function app.fila_itens()
returns TABLE(item text, tipo text, objeto_tipo text, objeto_id text, problema_id uuid, usuario_id uuid, causa text, data_fila timestamp with time zone, prioridade integer)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  with s as materialized (select * from app.sinais_pendentes()),
  citadas as materialized (
    select s.sinal_id, s.usuario_id, s.regra, s.criado_em, pr.id as problema_id, u.o
      from s cross join lateral unnest(app.sinal_problemas(s.regra, s.detalhe)) with ordinality u(id, o)
      join public.problemas pr on pr.id = u.id
  ),
  contas as (
    select s.usuario_id, max(s.criado_em) as em, app.causa_da_conta(array_agg(s.regra order by s.criado_em desc, s.sinal_id)) as regra
      from s where s.em_observacao or s.regra = 'deslocamento' group by 1
  )
  select 'problema:' || pr.id || ':' || pr.analise_motivo, 'validacao', 'problema', pr.id::text, pr.id, null::uuid, pr.analise_motivo, pr.criado_em, 1
    from public.problemas pr
   where app.em_analise_decidivel(pr)
  union all
  select 'relato:' || r.id, 'denuncia', 'relato', r.id::text, r.problema_id, null, 'denuncia', min(d.criado_em), 2
    from public.relatos r join public.denuncias d on d.relato_id = r.id and d.decisao is null
   where not r.oculto
   group by r.id
  union all
  select 'fraude:' || c.problema_id, 'fraude', 'problema', c.problema_id::text, c.problema_id, null,
         (array_agg(c.regra order by c.criado_em desc, c.sinal_id))[1], max(c.criado_em), 3
    from citadas c group by c.problema_id
  union all
  select 'conta:' || k.usuario_id, 'conta', 'conta', k.usuario_id::text,
         coalesce((select c.problema_id from citadas c where c.usuario_id = k.usuario_id order by c.criado_em desc, c.sinal_id, c.o limit 1),
                  (select r.problema_id from public.relatos r where r.usuario_id = k.usuario_id and r.criado_em <= k.em order by r.criado_em desc, r.ordem desc limit 1),
                  (select c.problema_id from public.confirmacoes_resolucao c where c.usuario_id = k.usuario_id and c.criado_em <= k.em order by c.criado_em desc, c.problema_id limit 1)),
         k.usuario_id, k.regra, k.em, 4
    from contas k
$$;

create or replace function app.admin_recorte_base(p jsonb)
returns TABLE(problema_id uuid, protocolo bigint, categoria categoria, bairro_id integer, situacao text, criado_em timestamp with time zone, resolvido_em timestamp with time zone, dias_conserto numeric, ponto geography)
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
   where pr.criado_em >= ((p->>'de')::date)::timestamp at time zone 'America/Sao_Paulo'
     and pr.criado_em < ((p->>'ate')::date + 1)::timestamp at time zone 'America/Sao_Paulo'
     and (p->>'bairro' is null or pr.bairro_id = (p->>'bairro')::int)
     and (p->>'categoria' is null or pr.categoria = (p->>'categoria')::public.categoria)
     and (p->>'bairros' is null or p->'bairros' @> to_jsonb(pr.bairro_id))
     and (p->>'categorias' is null or p->'categorias' ? pr.categoria::text)
$$;

create or replace function app.admin_lista_recorte(p jsonb, p_membro uuid)
returns TABLE(problema_id uuid, protocolo bigint, categoria categoria, bairro_id integer, bairro text, situacao text, criado_em timestamp with time zone, resolvido_em timestamp with time zone, dias_conserto numeric, ponto geography, duracao_min integer, acompanhando boolean)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  -- materialized: sem isso, a coorte é refeita linha a linha (11 s em 12.527 ocorrências; a API corta em 8 s)
  with l as materialized (select * from app.admin_lista_ordenada(p, p_membro, 'registro', -1)),
       b as materialized (select * from app.admin_recorte_base(p))
  select l.problema_id, l.protocolo, l.categoria, b.bairro_id, l.bairro, l.situacao, l.criado_em,
         b.resolvido_em, b.dias_conserto, b.ponto, l.duracao_min, l.acompanhando
    from l join b on b.problema_id = l.problema_id
   where l.posicao is not null
$$;

create or replace function public.admin_ocorrencias_listar(p_filtros jsonb, p_ordem text, p_dir integer, p_pagina integer, p_tamanho integer)
returns jsonb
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
    with l as materialized (select * from app.admin_lista_ordenada(v_f, v_membro, p_ordem, p_dir)),
    sinal as materialized (
      select distinct on (i.problema_id) i.problema_id, app.fila_causa_texto(i.causa) as motivo
        from app.fila_itens() i where v_moderacao
       order by i.problema_id, i.prioridade, i.data_fila desc, i.item
    )
    select jsonb_build_object(
      'itens', (select coalesce(jsonb_agg(jsonb_build_object(
                         'problema_id', g.problema_id, 'protocolo', g.protocolo, 'categoria', g.categoria, 'bairro', g.bairro,
                         'registrado_em', g.criado_em, 'situacao', g.situacao, 'duracao_min', g.duracao_min,
                         'apoios', app.vistos_total(g.problema_id), 'tem_foto', app.admin_tem_foto(g.problema_id),
                         -- item pendente na fila de moderação; sem moderação R, sempre falso e nulo
                         'sinalizada', s.problema_id is not null, 'motivo_sinal', s.motivo,
                         'acompanhando', g.acompanhando) order by g.posicao), '[]'::jsonb)
                  from l g left join sinal s on s.problema_id = g.problema_id where g.posicao > v_pular and g.posicao <= v_pular + p_tamanho),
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

create or replace function public.admin_ocorrencia_vizinhas(p_filtros jsonb, p_ordem text, p_dir integer, p_problema uuid)
returns jsonb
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
      select x.problema_id, x.posicao from app.admin_lista_ordenada(v_f, v_membro, p_ordem, p_dir) x where x.posicao is not null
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

create or replace function app.recorrencia_pares(p jsonb, p_raio integer)
returns TABLE(problema_id uuid, protocolo bigint, dia date, conserto_problema uuid, conserto_ciclo integer, conserto_em timestamp with time zone, metros numeric, dias integer, dentro boolean)
language sql stable
set search_path = public, app, extensions, pg_temp
set enable_nestloop = 'off'
set enable_sort = 'off'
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

create or replace function app.estatisticas_medidas(p jsonb, p_dimensao text, p_passo integer)
returns TABLE(chave text, medidas jsonb)
language sql stable
set search_path = public, app, extensions, pg_temp
set enable_nestloop = 'off'
as $$
  with r as materialized (
    select case p_dimensao when 'bairro' then x.bairro_id::text when 'categoria' then x.categoria::text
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
    select r.g, count(distinct re.usuario_id)::int as n
      from r join public.relatos re on re.problema_id = r.problema_id
     where re.usuario_id not in (select pf.id from public.perfis pf where pf.excluido)
     group by 1
  )
  select m.g, app.estatisticas_montar(m.i, q.n, p) from m left join q on q.g is not distinct from m.g
$$;

create or replace function app.estatisticas_total(p jsonb)
returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
set enable_nestloop = 'off'
as $$
  select case when p is not null then app.estatisticas_montar(
           app.admin_indicadores(p),
           (select count(distinct re.usuario_id)::int from app.admin_recorte(p) r
              join public.relatos re on re.problema_id = r.problema_id
             where re.usuario_id not in (select pf.id from public.perfis pf where pf.excluido)), p) end
$$;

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
              and (strpos(app.sem_acento(coalesce(a.motivo, '')), v_busca) > 0
                   or ((strpos(app.sem_acento(coalesce(a.objeto_id, '')), v_busca) > 0
                        or strpos(app.sem_acento(coalesce(a.contexto->>'alvo', '')), v_busca) > 0)
                       and not coalesce(lower(a.objeto_id) in (select pf.id::text from public.perfis pf where pf.excluido), false))
                   or strpos(app.sem_acento(coalesce(a.contexto->>'rotulo', '')), v_busca) > 0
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
          or strpos(app.sem_acento(normalize(a.motivo)), p->>'busca') > 0
          or strpos(app.sem_acento(a.contexto->>'rotulo'), p->>'busca') > 0
          or strpos(app.sem_acento(concat_ws(' · ', case when a.c in ('contas_novas', 'respostas_divididas') then app.fila_causa_texto('publicacao') end, app.fila_causa_texto(a.c))), p->>'busca') > 0
          or strpos(app.sem_acento(b.nome), p->>'busca') > 0
          or strpos(app.sem_acento(pf.apelido::text), p->>'busca') > 0)
$$;

create or replace function public.admin_config_impacto(p_metas jsonb)
returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
set statement_timeout = '5s'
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
    grupos as materialized (
      select c.usuario_id, c.codigo, case when c.codigo = 'fiscal_do_bairro' then c.bairro_id else 0 end as grupo, count(*) as total,
             count(distinct case when c.codigo = 'fiscal_do_bairro' then c.categoria::text else app.semana_local(c.data)::text end) as variedade
        from app.contribuicoes c
       where c.codigo = any (v_codigos)
       group by 1, 2, 3
    ),
    por_grupo as (
      select g.usuario_id, g.codigo, g.grupo, m.nova,
             coalesce(min(m.nivel) filter (where not (g.total >= m.quantidade and g.variedade >= m.variedade)) - 1, max(m.nivel)) as nivel
        from grupos g join metas m on m.codigo = g.codigo
       group by 1, 2, 3, 4
    ),
    -- quem tinha o emblema pela regra antiga fica no mínimo no nível 1
    antigos as materialized (select distinct r.usuario_id, r.selo from app.selos_regra_antiga r where r.selo = any (v_codigos)),
    pessoas as (
      select p.usuario_id, p.codigo, greatest(max(p.nivel) filter (where not p.nova), (max(a.selo) is not null)::int) as de,
             greatest(max(p.nivel) filter (where p.nova), (max(a.selo) is not null)::int) as para
        from por_grupo p
        join public.perfis pf on pf.id = p.usuario_id and not pf.excluido
        left join antigos a on a.usuario_id = p.usuario_id and a.selo = p.codigo
       group by 1, 2
    )
    select jsonb_agg(jsonb_build_object('codigo', n.codigo, 'nivel', n.nivel,
             'ganham', (select count(*) from pessoas p where p.codigo = n.codigo and p.de < n.nivel and p.para >= n.nivel),
             'perdem', (select count(*) from pessoas p where p.codigo = n.codigo and p.de >= n.nivel and p.para < n.nivel))
             order by e.ordem, n.nivel)
      from metas n join app.especialidades e on e.codigo = n.codigo
     where n.nova);
end;
$$;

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
    select c.bairro_id, count(distinct c.categoria) as n
      from app.contribuicoes c
     where c.codigo = 'fiscal_do_bairro'
     group by c.bairro_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('bairro', b.nome, 'categorias_elegiveis', coalesce(c.n, 0))
                            order by b.nome, b.id), '[]'::jsonb)
    into v_bairros
    from public.bairros b
    left join cats c on c.bairro_id = b.id;

  return jsonb_build_object('niveis', coalesce(v_niveis, '[]'::jsonb), 'bairros', v_bairros);
end;
$$;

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
    l as materialized (
      select r.*, pr.em_analise, coalesce(ap.n, 0) as apoios, app.admin_tem_foto(r.problema_id) as foto,
             round(r.duracao_min / 1440.0, 1) as duracao_dias, row_number() over (order by r.protocolo) as ordem
        from r join public.problemas pr on pr.id = r.problema_id
        left join ap on ap.problema_id = r.problema_id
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

create or replace function app.emblemas_de(p_usuario uuid)
returns TABLE(codigo text, nivel integer, total integer, variedade integer, prox_quantidade integer, prox_variedade integer, conquistado_em timestamp with time zone)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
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
   order by f.ordem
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
   cross join lateral app.emblemas_de(u.id) e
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

create or replace function app.conta_valida(p_usuario uuid)
returns boolean
language sql stable
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.perfis pf
                  where pf.id = p_usuario and not pf.banido and not pf.em_observacao)
$$;

create or replace function app.conta_valida_sem_banimento(p_usuario uuid)
returns boolean
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select exists (select 1 from public.perfis pf where pf.id = p_usuario and not pf.em_observacao)
     and not coalesce((app.penalidade_ativa(p_usuario)).observacao_antes, false)
$$;

create or replace function app.valia_em(p_usuario uuid, p_em timestamp with time zone)
returns boolean
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select case when pf.observacao_desde is null then not pf.em_observacao
              else p_em <= pf.observacao_desde or (pf.liberada_em >= pf.observacao_desde and pf.liberada_em <= p_em) is true end
    from public.perfis pf where pf.id = p_usuario
$$;

create or replace function app.relatores_validos(p_problema uuid, p_ciclo integer)
returns integer
language sql stable
set search_path = public, pg_temp
as $$
  select count(distinct r.usuario_id)::int
  from public.relatos r
  join public.perfis pf on pf.id = r.usuario_id
  where r.problema_id = p_problema and r.ciclo = p_ciclo and app.conta_valida(pf.id)
$$;

create or replace function app.confirmacoes_validas(p_problema uuid, p_ciclo integer)
returns integer
language sql stable
set search_path = public, pg_temp
as $$
  select count(*)::int
  from public.confirmacoes_resolucao c
  join public.perfis pf on pf.id = c.usuario_id
  where c.problema_id = p_problema and c.ciclo = p_ciclo
    and c.zerada_em is null and app.conta_valida(pf.id)
$$;

create or replace function app.sorteadas(p_problema uuid, p_ciclo integer, p_resposta text, p_tipo text DEFAULT 'publicar'::text)
returns integer
language sql stable
set search_path = public, app, pg_temp
as $$
  select count(distinct s.usuario_id)::int
    from public.sorteios s
   where s.problema_id = p_problema and s.ciclo = p_ciclo and s.tipo = p_tipo
     and s.sorteada and s.resposta = p_resposta
     and app.conta_valida(s.usuario_id)
$$;

create or replace function app.nao_seguidos(p_problema uuid)
returns integer
language sql stable
set search_path = public, app, pg_temp
as $$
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
                                    '-infinity'::timestamptz)
$$;

create or replace function app.relato_novo(p_problema uuid, p_ciclo integer, p_desde timestamp with time zone)
returns timestamp with time zone
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select min(r.criado_em) from public.relatos r
   where r.problema_id = p_problema and r.ciclo = p_ciclo and not r.oculto and r.criado_em > p_desde and app.valia_em(r.usuario_id, r.criado_em)
$$;

create or replace function app.queda_vale(q app.penalidade_quedas, p_sem_banimento boolean)
returns boolean
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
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
    from n
$$;

create or replace function app.queda_outra_causa(q app.penalidade_quedas)
returns boolean
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select (pr.status = 'expirado' and q.expirada_em is null)
      or (pr.status = case q.parte when 'publicacao' then 'pendente' else 'aberto' end::public.status_problema and pr.analise_recusada_em >= q.caiu_em)
      or (q.parte = 'resolucao' and pr.verificacao_zerada_em >= q.caiu_em)
    from public.problemas pr where pr.id = q.problema_id
$$;

create or replace function app.queda_refeita(q app.penalidade_quedas)
returns boolean
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select case when q.parte = 'publicacao' then pr.status in ('aberto', 'resolvido')
              when pr.ciclo_atual = q.ciclo then pr.status = 'resolvido'
              else pr.status in ('aberto', 'resolvido')
                   and not exists (select 1 from public.pontos_lancamentos l where l.problema_id = pr.id and l.ciclo = q.ciclo and l.tipo = 'estorno_confirmacao') end
    from public.problemas pr where pr.id = q.problema_id
$$;

create or replace function app.queda_relato_novo(q app.penalidade_quedas)
returns timestamp with time zone
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select case when q.parte = 'resolucao' then app.relato_novo(q.problema_id, q.ciclo, greatest(q.em, q.caiu_em - interval '1 minute')) end
$$;

create or replace function app.problema_tem_banida(p_problema uuid)
returns boolean
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select exists (select 1 from public.perfis pf
                  where pf.banido and pf.id in (select r.usuario_id from public.relatos r where r.problema_id = p_problema
                                                union all select c.usuario_id from public.confirmacoes_resolucao c where c.problema_id = p_problema
                                                union all select s.usuario_id from public.sorteios s where s.problema_id = p_problema and s.sorteada and s.resposta is not null))
$$;

create or replace function app.contribuicao_apos_recusa(p_problema uuid, p_motivo text)
returns boolean
language sql stable
set search_path = public, pg_temp
as $$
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
  )
$$;

create or replace function app.so_contas_novas(p_problema uuid, p_motivo text)
returns boolean
language sql stable
set search_path = public, pg_temp
as $$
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
  )
$$;

create or replace function app.destino_resolucao(p_problema problemas)
returns text
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select case when p_problema.analise_recusada_em is not null and not app.contribuicao_apos_recusa(p_problema.id, 'resolucao') then null
              when app.regra_conta_nova_ativa() and app.so_contas_novas(p_problema.id, 'resolucao') then 'analise'
              else 'resolver' end
$$;

create or replace function app.marcar_emblemas(p_usuarios uuid[])
returns void
language sql security definer
set search_path = public, app, extensions, pg_temp
as $$
  insert into app.emblemas_pendentes (usuario_id)
  select distinct u from unnest(p_usuarios) u where u is not null
  on conflict do nothing;
$$;

create or replace function app.gat_emblemas_drenar()
returns trigger
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_xid xid8 := pg_current_xact_id();
  v uuid;
begin
  for v in select p.usuario_id from app.emblemas_pendentes p where p.xid = v_xid order by 1 loop
    perform app.recalcular_emblemas(v);
  end loop;
  delete from app.emblemas_pendentes p where p.xid = v_xid;
  return null;
end;
$$;

create or replace function app.regra_conta_nova_ativa()
returns boolean
language sql stable
set search_path = public, pg_temp
as $$
  select app.cfg('obs_conta_nova_dias') > 0
     and (select count(*) from public.perfis pf
           where app.conta_valida(pf.id) and not pf.excluido
             and pf.criado_em <= app.agora() - make_interval(days => app.cfg('obs_conta_nova_dias')::int))
         >= app.cfg('obs_base_contas_antigas')
$$;

drop function app.niveis_de(uuid);
drop function app.admin_lista_posicoes(jsonb, uuid, text, int);
drop function app.padrao_busca(text);
