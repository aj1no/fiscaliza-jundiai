-- Painel administrativo (lote 03): o recorte comum (D11, D13) e a Visão geral.
-- Toda contagem do painel (indicadores, série, mapa, matriz e exportação) lê app.admin_recorte, para
-- os mesmos filtros darem sempre os mesmos totais. Unidade: a ocorrência (o problema, com protocolo),
-- pela data do primeiro relato e pela situação atual; reabrir não conta de novo. Os dias começam e
-- terminam em America/Sao_Paulo.
-- As funções internas de leitura (language sql, sem security definer e sem "set search_path") têm nomes
-- completos de propósito: assim o planejador as abre dentro da consulta e não as chama linha a linha.
-- Reversão: supabase/reversao/20261222000300_admin_recorte.sql.

-- ===== situação do painel (D13) =====
-- Recusado = a publicação que a equipe recusou e que segue parada (sem contribuição válida depois e fora
-- da fila), também depois de expirar por prazo, mais o marcado como falso. Assim o total de um período
-- passado não sobe sozinho quando uma recusada expira.
--
-- problemas.analise_recusada_em também é gravada na recusa de RESOLUÇÃO, e um aberto com a resolução
-- recusada pode voltar a pendente (app.recalcular_problema) com essa data. Qual das duas foi:
--   1. a linha da auditoria (mesma transação, mesma hora), quando existe;
--   2. sem ela (recusa de antes da auditoria), as confirmações de resolução do ciclo que valiam na hora
--      da recusa: a análise da resolução só nasce delas; sem nenhuma, a recusa foi da publicação.
-- Sobra um caso ambíguo no item 2: um problema que voltou a pendente com confirmações e só então teve
-- a publicação recusada conta como validação.
create function app.publicacao_recusada(p_problema uuid) returns boolean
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

-- "Falso" na verificação deixa o problema expirado. Só ele expira um problema publicado: a expiração
-- por prazo e o descarte por sorteio partem de pendente, que nunca tem publicado_em. Por isso
-- expirado com publicado_em é falso, também nas decisões de antes da auditoria.
create function app.situacao_regra(
  p_status public.status_problema, p_problema uuid, p_recusada_em timestamptz, p_publicado_em timestamptz
) returns text
language sql stable
as $$
  select case p_status
    when 'aberto'::public.status_problema then 'aberto'
    when 'resolvido'::public.status_problema then 'resolvido'
    when 'expirado'::public.status_problema then
      case when p_publicado_em is not null
                or (p_recusada_em is not null and app.publicacao_recusada(p_problema)) then 'recusado' else 'expirado' end
    when 'pendente'::public.status_problema then
      case when p_recusada_em is not null and app.publicacao_recusada(p_problema) then 'recusado' else 'validacao' end
  end
$$;

create function app.situacao_painel(p_problema public.problemas) returns text
language sql stable
as $$
  select app.situacao_regra(p_problema.status, p_problema.id, p_problema.analise_recusada_em, p_problema.publicado_em)
$$;

-- ===== filtros =====
-- Normaliza e valida {de, ate, bairro, categoria, situacao}; ausente, nulo e '' são a mesma coisa.
-- Sem datas: os últimos 30 dias. Outras chaves (agrupamento, por exemplo) são da tela e são ignoradas.
-- hoje - 364 <= de <= ate <= hoje já limita o período a 365 dias.
create function app.admin_filtros(p jsonb) returns jsonb
language plpgsql stable
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_hoje date := app.hoje();
  v_de_txt text;
  v_ate_txt text;
  v_de date;
  v_ate date;
  v_bairro_txt text;
  v_bairro int;
  v_categoria text;
  v_situacao text;
begin
  if coalesce(jsonb_typeof(p), 'null') not in ('object', 'null') then
    raise exception 'parametros_invalidos';
  end if;

  v_de_txt := nullif(p->>'de', '');
  v_ate_txt := nullif(p->>'ate', '');
  if v_de_txt !~ '^\d{4}-\d{2}-\d{2}$' or v_ate_txt !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'periodo_invalido';
  end if;
  begin
    v_ate := coalesce(v_ate_txt::date, v_hoje);
    v_de := coalesce(v_de_txt::date, greatest(v_ate - 29, v_hoje - 364));
  exception when datetime_field_overflow or invalid_datetime_format then
    raise exception 'periodo_invalido';
  end;
  if v_de > v_ate or v_ate > v_hoje or v_de < v_hoje - 364 then
    raise exception 'periodo_invalido';
  end if;

  v_bairro_txt := nullif(p->>'bairro', '');
  if v_bairro_txt !~ '^\d{1,9}$' then
    raise exception 'parametros_invalidos';
  end if;
  v_bairro := v_bairro_txt::int;
  if v_bairro is not null and not exists (select 1 from public.bairros b where b.id = v_bairro) then
    raise exception 'parametros_invalidos';
  end if;

  v_categoria := nullif(p->>'categoria', '');
  v_situacao := nullif(p->>'situacao', '');
  if v_categoria <> all (enum_range(null::public.categoria)::text[])
     or v_situacao not in ('aberto', 'validacao', 'resolvido', 'expirado') then
    raise exception 'parametros_invalidos';
  end if;

  return jsonb_build_object('de', v_de, 'ate', v_ate, 'bairro', v_bairro, 'categoria', v_categoria, 'situacao', v_situacao);
end;
$$;

-- ===== o recorte =====
-- p vem de app.admin_filtros (aqui nada é validado). A base inclui os recusados: é dela que sai a lista
-- de ocorrências do lote 04. dias_conserto: do início do ciclo à confirmação, só de quem está resolvido.
create function app.admin_recorte_base(p jsonb)
returns table (problema_id uuid, protocolo bigint, categoria public.categoria, bairro_id int, situacao text,
               criado_em timestamptz, resolvido_em timestamptz, dias_conserto numeric, ponto extensions.geography)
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
$$;

create function app.admin_recorte(p jsonb)
returns table (problema_id uuid, protocolo bigint, categoria public.categoria, bairro_id int, situacao text,
               criado_em timestamptz, resolvido_em timestamptz, dias_conserto numeric, ponto extensions.geography)
language sql stable
as $$
  select b.problema_id, b.protocolo, b.categoria, b.bairro_id, b.situacao, b.criado_em, b.resolvido_em, b.dias_conserto, b.ponto
    from app.admin_recorte_base(p) b
   where b.situacao <> 'recusado' and (p->>'situacao' is null or b.situacao = p->>'situacao')
$$;

-- Consertos concluídos dentro das datas, de qualquer coorte: um por ciclo fechado. Segue bairro e
-- categoria; a situação é a de hoje e não filtra. O ciclo fechado por "falso" não é conserto, e
-- problema recusado fica fora.
create function app.admin_consertos(p jsonb)
returns table (problema_id uuid, categoria public.categoria, bairro_id int, fim timestamptz)
language sql stable
as $$
  select pr.id, pr.categoria, pr.bairro_id, c.fim
    from public.ciclos c
    join public.problemas pr on pr.id = c.problema_id
   where c.fim >= ((p->>'de')::date)::timestamp at time zone 'America/Sao_Paulo'
     and c.fim < ((p->>'ate')::date + 1)::timestamp at time zone 'America/Sao_Paulo'
     and (p->>'bairro' is null or pr.bairro_id = (p->>'bairro')::int)
     and (p->>'categoria' is null or pr.categoria = (p->>'categoria')::public.categoria)
     and app.situacao_regra(pr.status, pr.id, pr.analise_recusada_em, pr.publicado_em) <> 'recusado'
$$;

create function app.inicio_dados() returns date
language sql stable
as $$
  select (min(pr.criado_em) at time zone 'America/Sao_Paulo')::date from public.problemas pr
$$;

-- O recorte anterior: mesma duração, logo antes. Nulo quando começa antes do primeiro dado do banco.
create function app.admin_filtros_anterior(p jsonb) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select p || jsonb_build_object('de', x.de, 'ate', x.ate)
    from (select (p->>'de')::date - ((p->>'ate')::date - (p->>'de')::date + 1) as de, (p->>'de')::date - 1 as ate) x
   where x.de >= app.inicio_dados()
$$;

create function app.admin_indicadores(p jsonb) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select jsonb_build_object(
           'recebidos', count(*),
           'abertos', count(*) filter (where r.situacao = 'aberto'),
           'validacao', count(*) filter (where r.situacao = 'validacao'),
           'resolvidos', count(*) filter (where r.situacao = 'resolvido'),
           'expirados', count(*) filter (where r.situacao = 'expirado'),
           'tempo_medio', round(avg(r.dias_conserto), 1),
           'tempo_mediano', round((percentile_cont(0.5) within group (order by r.dias_conserto))::numeric, 1))
    from app.admin_recorte(p) r
$$;

-- ===== visão geral =====
create function public.admin_painel_geral(p_filtros jsonb) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_f jsonb;
  v_ant_f jsonb;
  v_atual jsonb;
  v_ant jsonb;
  v_motivo text;
  v_variacao jsonb;
  v_categorias jsonb;
  v_bairros jsonb;
begin
  perform app.exigir_permissao('geral', 'r');
  v_f := app.admin_filtros(p_filtros);
  v_atual := app.admin_indicadores(v_f);
  v_ant_f := app.admin_filtros_anterior(v_f);
  if v_ant_f is null then
    v_motivo := 'antes_do_inicio';
  else
    v_ant := app.admin_indicadores(v_ant_f);
    if (v_ant->>'recebidos')::int = 0 then
      v_motivo := 'base_zero';
    end if;
  end if;
  select jsonb_object_agg(k, round(100 * ((v_atual->>k)::numeric / nullif((v_ant->>k)::numeric, 0) - 1), 1))
    into v_variacao
    from unnest(array['recebidos', 'abertos', 'validacao', 'resolvidos', 'expirados']) k;

  with g as materialized (
    select r.categoria, r.bairro_id, count(*)::int as n from app.admin_recorte(v_f) r group by 1, 2
  ),
  cat as (select g.categoria, sum(g.n)::int as n from g group by 1),
  bai as (select g.bairro_id, sum(g.n)::int as n from g group by 1),
  tot as (select sum(g.n)::numeric as n from g)
  select (select coalesce(jsonb_agg(jsonb_build_object('categoria', c.categoria, 'total', c.n, 'pct', round(100 * c.n / t.n, 1))
                                    order by c.n desc, c.categoria::text), '[]'::jsonb) from cat c, tot t),
         (select coalesce(jsonb_agg(jsonb_build_object('bairro_id', b.bairro_id, 'nome', ba.nome, 'total', b.n, 'pct', round(100 * b.n / t.n, 1))
                                    order by b.n desc, app.sem_acento(ba.nome)), '[]'::jsonb)
            from bai b cross join tot t left join public.bairros ba on ba.id = b.bairro_id)
    into v_categorias, v_bairros;

  return jsonb_build_object(
    'filtros', v_f,
    'atual', v_atual,
    'anterior', v_ant,
    'periodo_anterior', case when v_ant_f is not null then jsonb_build_object('de', v_ant_f->'de', 'ate', v_ant_f->'ate') end,
    'variacao', v_variacao,
    'comparavel', v_motivo is null,
    'motivo_sem_comparacao', v_motivo,
    'por_categoria', v_categorias,
    'por_bairro', v_bairros,
    'consertos_no_periodo', (select count(*) from app.admin_consertos(v_f)),
    'inicio_dados', app.inicio_dados());
end;
$$;

-- Caixas de 1, 7 ou 30 dias contadas de ate para trás, em ordem de data. A mais antiga pode ser menor que
-- o passo: ela vem com parcial = true.
create function public.admin_painel_serie(p_filtros jsonb, p_passo int) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_f jsonb;
  v_ant_f jsonb;
  v_de date;
  v_ate date;
begin
  perform app.exigir_permissao('geral', 'r');
  if p_passo is null or p_passo not in (1, 7, 30) then
    raise exception 'parametros_invalidos';
  end if;
  v_f := app.admin_filtros(p_filtros);
  v_ant_f := app.admin_filtros_anterior(v_f);
  v_de := v_f->>'de';
  v_ate := v_f->>'ate';
  return (
    with atual as (
      select (v_ate - (r.criado_em at time zone 'America/Sao_Paulo')::date) / p_passo as i,
             count(*)::int as n, (count(*) filter (where r.situacao = 'resolvido'))::int as resolvidos
        from app.admin_recorte(v_f) r group by 1
    ),
    -- v_de - 1 é o último dia do período anterior; sem período anterior não há linha
    anterior as (
      select (v_de - 1 - (r.criado_em at time zone 'America/Sao_Paulo')::date) / p_passo as i, count(*)::int as n
        from app.admin_recorte(v_ant_f) r group by 1
    )
    select jsonb_agg(jsonb_build_object(
             'de', greatest(v_de, v_ate - (g.i + 1) * p_passo + 1), 'ate', v_ate - g.i * p_passo,
             'parcial', v_ate - (g.i + 1) * p_passo + 1 < v_de,
             'recebidos', coalesce(a.n, 0), 'resolvidos', coalesce(a.resolvidos, 0),
             'anterior', case when v_ant_f is not null then coalesce(b.n, 0) end) order by g.i desc)
      from generate_series(0, (v_ate - v_de) / p_passo) g(i)
      left join atual a on a.i = g.i
      left join anterior b on b.i = g.i);
end;
$$;

create function public.admin_painel_ultimas(p_filtros jsonb, p_ordem text, p_dir int, p_limite int default 5) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_f jsonb;
begin
  perform app.exigir_permissao('geral', 'r');
  if p_ordem is null or p_ordem not in ('protocolo', 'registro', 'categoria', 'bairro', 'situacao', 'dias')
     or p_dir is null or p_dir not in (-1, 1) or p_limite is null or p_limite not between 1 and 20 then
    raise exception 'parametros_invalidos';
  end if;
  v_f := app.admin_filtros(p_filtros);
  return (
    with b as materialized (
      select ba.id, ba.nome, app.sem_acento(ba.nome) as chave from public.bairros ba
    ),
    -- a chave de ordem é um número ou um texto; a outra fica nula. Sem valor vai para o fim.
    x as (
      select r.*, b.nome,
             case p_ordem when 'protocolo' then r.protocolo::numeric
                          when 'registro' then extract(epoch from r.criado_em)
                          when 'dias' then r.dias_conserto
                          when 'situacao' then array_position(array['aberto', 'validacao', 'resolvido', 'expirado'], r.situacao)::numeric
             end as num,
             case p_ordem when 'categoria' then r.categoria::text when 'bairro' then b.chave end as txt
        from app.admin_recorte(v_f) r left join b on b.id = r.bairro_id
    ),
    pagina as (
      select x.*, row_number() over () as o from (
        select * from x
         order by case when p_dir = 1 then x.num end asc nulls last, case when p_dir = -1 then x.num end desc nulls last,
                  case when p_dir = 1 then x.txt end asc nulls last, case when p_dir = -1 then x.txt end desc nulls last,
                  x.protocolo desc
         limit p_limite) x
    )
    select coalesce(jsonb_agg(jsonb_build_object(
             'problema_id', g.problema_id, 'protocolo', g.protocolo, 'protocolo_texto', app.protocolo_texto(g.protocolo),
             'criado_em', g.criado_em, 'categoria', g.categoria, 'bairro_id', g.bairro_id, 'bairro', g.nome,
             'situacao', g.situacao, 'resolvido_em', g.resolvido_em, 'dias_conserto', g.dias_conserto,
             'em_analise', pr.em_analise) order by g.o), '[]'::jsonb)
      from pagina g join public.problemas pr on pr.id = g.problema_id);
end;
$$;

revoke all on function app.publicacao_recusada(uuid),
  app.situacao_regra(public.status_problema, uuid, timestamptz, timestamptz), app.situacao_painel(public.problemas),
  app.admin_filtros(jsonb), app.admin_filtros_anterior(jsonb), app.admin_recorte_base(jsonb), app.admin_recorte(jsonb),
  app.admin_consertos(jsonb), app.inicio_dados(), app.admin_indicadores(jsonb)
  from public, anon, authenticated;
revoke all on function public.admin_painel_geral(jsonb), public.admin_painel_serie(jsonb, int),
  public.admin_painel_ultimas(jsonb, text, int, int) from public, anon;
grant execute on function public.admin_painel_geral(jsonb), public.admin_painel_serie(jsonb, int),
  public.admin_painel_ultimas(jsonb, text, int, int) to authenticated;
