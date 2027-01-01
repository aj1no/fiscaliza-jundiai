-- Painel administrativo (lote 09): as Configurações (tela I). As 13 regras e as metas dos emblemas, com faixas, versões e
-- salvamento de uma vez só: config, config_historico, a versão e a auditoria entram juntos ou não entram. Nenhum valor de
-- config nem de meta muda aqui: a versão 0 só fotografa o que já vale.
-- Nesta migração, mudar uma meta ainda recalcula todo mundo no commit, como antes; a 0910 passa isso para lotes.
-- Reversão: supabase/reversao/20261222000900_admin_config.sql.

-- ===== as 13 regras =====
-- Lista fechada, na ordem da tela. O servidor só tinha limite para três: a chance e o teto (app.chance_sorteio corta em 0 e 100) e
-- confirmacoes_para_resolver (admin_definir_limiar sempre exigiu de 2 a 50). Os outros mínimos e máximos são propostas, provisórias
-- até o proprietário aceitar. Mínimo 1: com 0 a regra deixaria de existir, e para isso há outras chaves. Máximo: o fim das réguas do
-- simulador do painel, salvo os que têm motivo próprio aqui.
--   raio_presenca_m, raio_agrupamento_m: valem até o limite, inclusive (ST_DWithin);
--   precisao_max_m: o servidor recusa leitura <= 0 ou acima do máximo;
--   idade_max_s: só o aparelho confere; 0 seria lido como ausente (lerNumero, em config-db.js);
--   sorteio_chance_max_pct: abaixo da chance, seria ignorado;
--   dias_ampliar_sorteio: tem dois efeitos. Numa pendência, a espera até a chance virar 100%; depois de dias_expirar_pendente ela já
--     venceu, e daí o máximo. Numa ocorrência aberta, o intervalo para perguntar de novo à mesma pessoa; aí o máximo é só proposta;
--   sorteio_validade_min: a cota conta as últimas 24 h (1.440 min), e uma pergunta aberta impede as outras;
--   sorteio_max_dia: o mesmo valor de limite_vistos_dia, o maior limite diário por pessoa.
create function app.config_faixas() returns table (chave text, minimo numeric, maximo numeric, unidade text, rotulo text)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select f.chave, f.minimo, f.maximo, f.unidade, f.rotulo
    from (values
      (1, 'raio_presenca_m', 1::numeric, 500::numeric, 'm', 'Raio de presença'),
      (2, 'precisao_max_m', 1, 250, 'm', 'Precisão do GPS'),
      (3, 'idade_max_s', 1, 180, 's', 'Validade da localização'),
      (4, 'raio_agrupamento_m', 1, 300, 'm', 'Agrupamento de relatos'),
      (5, 'sorteio_chance_pct', 0, 100, '%', 'Chance de sorteio'),
      (6, 'sorteio_chance_max_pct', 0, 100, '%', 'Chance ampliada'),
      (7, 'dias_ampliar_sorteio', 1, app.cfg('dias_expirar_pendente'), 'dias', 'Ampliar após'),
      (8, 'sorteio_validade_min', 1, 1440, 'min', 'Prazo de resposta'),
      (9, 'sorteio_max_dia', 1, app.cfg('limite_vistos_dia'), 'vezes', 'Limite por pessoa'),
      (10, 'confirmacoes_sorteadas_publicar', 1, 15, 'votos', 'Publicar no mapa'),
      (11, 'nao_para_descartar', 1, 15, 'votos', 'Descartar pendência'),
      (12, 'nao_para_analise', 1, 15, 'votos', 'Encaminhar para análise'),
      (13, 'confirmacoes_para_resolver', 2, 50, 'votos', 'Confirmar conserto')) f(ordem, chave, minimo, maximo, unidade, rotulo)
   order by f.ordem
$$;

create function app.config_valores() returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select jsonb_object_agg(f.chave, app.cfg(f.chave)) from app.config_faixas() f
$$;

-- ===== metas: [{codigo, unica, bairro, niveis: [{q, v}]}], na ordem dos emblemas =====
-- q = quantidade; v = variedade (semanas distintas; no Fiscal do bairro, categorias distintas no mesmo bairro).
create function app.metas_atuais() returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select jsonb_agg(jsonb_build_object('codigo', e.codigo, 'unica', e.unica, 'bairro', e.codigo = 'fiscal_do_bairro',
           'niveis', (select jsonb_agg(jsonb_build_object('q', m.quantidade, 'v', m.variedade) order by m.nivel)
                        from app.metas_especialidades m where m.codigo = e.codigo)) order by e.ordem)
    from app.especialidades e
$$;

create function app.metas_linhas(p_metas jsonb) returns table (codigo text, nivel int, quantidade int, variedade int)
language sql immutable
set search_path = public, app, extensions, pg_temp
as $$
  select m->>'codigo', n.i::int, (n.x->>'q')::int, (n.x->>'v')::int
    from jsonb_array_elements(p_metas) m cross join lateral jsonb_array_elements(m->'niveis') with ordinality n(x, i)
$$;

-- As metas de hoje com as de p_metas por cima. Aceita só os emblemas que mudam. Os do tipo único podem vir, desde que iguais.
create function app.metas_resultantes(p_metas jsonb) returns jsonb
language plpgsql stable
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_metas jsonb := app.metas_atuais();
  v_categorias int := cardinality(enum_range(null::public.categoria));
  v_vistos text[] := '{}';
  v_codigo text;
  v_i int;
  v_atual jsonb;
  m jsonb;
  n jsonb;
  q numeric;
  v numeric;
  q_antes numeric;
  v_antes numeric;
begin
  if coalesce(jsonb_typeof(p_metas), 'null') = 'null' then
    return v_metas;
  end if;
  if jsonb_typeof(p_metas) <> 'array' then
    raise exception 'parametros_invalidos';
  end if;
  for m in select x from jsonb_array_elements(p_metas) x loop
    v_codigo := case when jsonb_typeof(m) = 'object' then m->>'codigo' end;
    select (o - 1)::int, x into v_i, v_atual from jsonb_array_elements(v_metas) with ordinality t(x, o) where x->>'codigo' = v_codigo;
    if not found or v_codigo = any (v_vistos) or jsonb_typeof(m->'niveis') is distinct from 'array'
       or jsonb_array_length(m->'niveis') <> jsonb_array_length(v_atual->'niveis')
       or ((v_atual->>'unica')::boolean and m->'niveis' <> v_atual->'niveis') then
      raise exception 'meta_invalida' using detail = coalesce(v_codigo, '');
    end if;
    v_vistos := v_vistos || v_codigo;
    continue when (v_atual->>'unica')::boolean;
    q_antes := 0;
    v_antes := 0;
    for n in select x from jsonb_array_elements(m->'niveis') x loop
      if jsonb_typeof(n) <> 'object' or jsonb_typeof(n->'q') is distinct from 'number' or jsonb_typeof(n->'v') is distinct from 'number' then
        raise exception 'meta_invalida' using detail = v_codigo;
      end if;
      q := (n->>'q')::numeric;
      v := (n->>'v')::numeric;
      if q <> trunc(q) or v <> trunc(v) or q <= q_antes or q > 2147483647 or v < v_antes or v > q
         or ((v_atual->>'bairro')::boolean and v > v_categorias) then
        raise exception 'meta_invalida' using detail = v_codigo;
      end if;
      q_antes := q;
      v_antes := v;
    end loop;
    v_metas := jsonb_set(v_metas, array[v_i::text, 'niveis'],
                         (select jsonb_agg(jsonb_build_object('q', (x->>'q')::numeric::int, 'v', (x->>'v')::numeric::int) order by o)
                            from jsonb_array_elements(m->'niveis') with ordinality t(x, o)));
  end loop;
  return v_metas;
end;
$$;

-- O valor de uma regra, conferido. As recusas de admin_config_salvar e de admin_config_previa_conserto são estas.
create function app.config_valor(p_chave text, p_valor jsonb) returns numeric
language plpgsql stable
set search_path = public, app, extensions, pg_temp
as $$
declare
  f record;
  v numeric;
begin
  select * into f from app.config_faixas() c where c.chave = p_chave;
  if not found then
    raise exception 'chave_invalida' using detail = p_chave;
  end if;
  if jsonb_typeof(p_valor) is distinct from 'number' then
    raise exception 'valor_invalido' using detail = p_chave;
  end if;
  v := (p_valor#>>'{}')::numeric;
  if v <> trunc(v) or v not between f.minimo and f.maximo then
    raise exception 'valor_invalido' using detail = p_chave;
  end if;
  return trunc(v);
end;
$$;

-- ===== versões =====
-- valores e metas: como tudo ficou depois desta versão (é o que "Recuperar versão anterior" carrega no rascunho).
-- mudancas: [{tipo, chave | codigo+nivel+campo, rotulo, unidade, antes, depois}].
create table app.config_versoes (
  versao int primary key check (versao >= 0),
  ator uuid null,
  ator_nome text,
  motivo text check (char_length(motivo) <= 180),
  mudancas jsonb not null,
  valores jsonb not null,
  metas jsonb not null,
  criado_em timestamptz not null default app.agora()
);
alter table app.config_versoes enable row level security;
revoke all on app.config_versoes from public, anon, authenticated;

-- Só com a trava admin_config na mão: duas gravações não pegam o mesmo número.
create function app.config_versao_nova(p_motivo text, p_mudancas jsonb) returns int
language sql volatile
set search_path = public, app, extensions, pg_temp
as $$
  insert into app.config_versoes (versao, ator, ator_nome, motivo, mudancas, valores, metas)
  select coalesce((select max(c.versao) + 1 from app.config_versoes c), 0), auth.uid(),
         (select e.nome from app.admin_equipe e where e.usuario_id = auth.uid()),
         p_motivo, p_mudancas, app.config_valores(), app.metas_atuais()
  returning versao
$$;
select app.config_versao_nova(null, '[]');

create function app.config_versao_atual() returns int
language sql stable
set search_path = public, app, extensions, pg_temp
as $$ select max(c.versao) from app.config_versoes c $$;

-- ===== efeitos =====
-- O que a passada de confirmacoes_para_resolver acha e o que faz com cada ocorrência: a regra fica aqui, uma vez só, para a prévia
-- (admin_config_previa_conserto) e o salvamento darem os mesmos números.
create function app.elegiveis_para_resolver(p_limiar int) returns setof public.problemas
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select pr from public.problemas pr where pr.status = 'aberto' and app.confirmacoes_validas(pr.id, pr.ciclo_atual) >= p_limiar
$$;

-- 'resolver', 'analise' (só contas novas confirmaram) ou nulo (a equipe recusou, e ninguém confirmou depois).
create function app.destino_resolucao(p_problema public.problemas) returns text
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select case when p_problema.analise_recusada_em is not null and not app.contribuicao_apos_recusa(p_problema.id, 'resolucao') then null
              when app.regra_conta_nova_ativa() and app.so_contas_novas(p_problema.id, 'resolucao') then 'analise'
              else 'resolver' end
$$;

-- O mesmo de 20261216000400, com a escolha em app.destino_resolucao.
create or replace function app.tentar_resolver(p_problema uuid) returns boolean
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_destino text;
begin
  select app.destino_resolucao(pr) into v_destino from public.problemas pr where pr.id = p_problema;
  if v_destino is null then
    return false;
  end if;
  if v_destino = 'analise' then
    update public.problemas set em_analise = true, analise_motivo = 'resolucao'
     where id = p_problema and analise_motivo is distinct from 'verificacao';
    return false;
  end if;
  update public.problemas set em_analise = false, analise_motivo = null where id = p_problema;
  perform app.resolver(p_problema);
  return true;
end;
$$;

-- A passada de sempre depois de mudar confirmacoes_para_resolver: resolve os abertos que já têm confirmações bastantes, em
-- ordem de id (a ordem de travas do resto do sistema). Os que só têm contas novas vão para a fila de análise.
create function app.resolver_elegiveis(p_limiar int) returns jsonb
language plpgsql
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_id uuid;
  v_pr public.problemas;
  v_resolvidos int := 0;
  v_analise int := 0;
begin
  for v_id in select e.id from app.elegiveis_para_resolver(p_limiar) e order by e.id loop
    -- trava e confere de novo: uma confirmação ou contestação pode ter chegado antes
    select * into v_pr from public.problemas pr where pr.id = v_id and pr.status = 'aberto' for update;
    if found and app.confirmacoes_validas(v_id, v_pr.ciclo_atual) >= p_limiar then
      if app.tentar_resolver(v_id) then
        v_resolvidos := v_resolvidos + 1;
      elsif not v_pr.em_analise and (select pr.em_analise from public.problemas pr where pr.id = v_id) then
        v_analise := v_analise + 1;
      end if;
    end if;
  end loop;
  return jsonb_build_object('resolvidos', v_resolvidos, 'em_analise', v_analise);
end;
$$;

-- Chamada depois de gravar metas novas. Aqui os gatilhos já recalculam no commit; a 0910 cria o recálculo e devolve o id.
create function app.metas_mudaram(p_versao int) returns bigint
language sql volatile
set search_path = public, app, extensions, pg_temp
as $$ select null::bigint $$;

-- 1440 e 'min' -> '1.440 min'; 1 e 'votos' -> '1 voto'. Para a auditoria.
create function app.config_texto(p_valor numeric, p_unidade text) returns text
language sql immutable
set search_path = public, app, extensions, pg_temp
as $$
  select replace(to_char(p_valor, 'FM999,999,999,990'), ',', '.') || case when p_unidade = '%' then '%'
         else coalesce(' ' || case when p_valor <> 1 then p_unidade else case p_unidade when 'votos' then 'voto' when 'dias' then 'dia' when 'vezes' then 'vez' else p_unidade end end, '') end
$$;

-- ===== leitura =====
create function public.admin_config_ler() returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  perform app.exigir_permissao('configuracoes', 'r');
  return jsonb_build_object(
    'valores', app.config_valores(),
    'sorteio_ativo', app.cfg('validacao_sorteio') <> 0,
    'relatos_para_publicar', app.cfg('relatos_para_publicar'),
    'faixas', (select jsonb_agg(to_jsonb(f)) from app.config_faixas() f),
    'versao', app.config_versao_atual());
end;
$$;

create function public.admin_metas_ler() returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  perform app.exigir_permissao('configuracoes', 'r');
  return jsonb_build_object('metas', app.metas_atuais(), 'versao', app.config_versao_atual());
end;
$$;

-- As últimas versões, da mais nova para a mais antiga. A 0 (inicial) é a fotografia da migração, sem autor.
create function public.admin_config_historico(p_limite int default 30) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  perform app.exigir_permissao('configuracoes', 'r');
  if p_limite is null or p_limite not between 1 and 100 then
    raise exception 'parametros_invalidos';
  end if;
  return (
    select jsonb_build_object(
             'versao', max(x.versao),
             'itens', jsonb_agg(jsonb_build_object(
               'versao', x.versao, 'criado_em', x.criado_em, 'ator_nome', x.ator_nome, 'motivo', x.motivo, 'mudancas', x.mudancas,
               'valores', x.valores, 'metas', x.metas, 'atual', x.versao = app.config_versao_atual(), 'inicial', x.versao = 0) order by x.versao desc))
      from (select * from app.config_versoes c order by c.versao desc limit p_limite) x);
end;
$$;

-- Quantas pessoas ganham e quantas perdem cada nível com as metas de p_metas, contra as de hoje. Uma linha por nível dos emblemas
-- que mudam, também quando é zero. A mesma conta de app.emblemas_de, feita para todos de uma vez. O PostgREST leva o limite de
-- 5 s para a transação da chamada: passou disso, 57014 ("Impacto indisponível").
create function public.admin_config_impacto(p_metas jsonb) returns jsonb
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

-- Quantas ocorrências salvar este valor de confirmacoes_para_resolver resolveria agora, e quantas iriam para análise. Não grava nada.
-- O valor de hoje dá zero, porque salvar o mesmo valor não faz nada. Mesmo limite de 5 s do impacto das metas.
create function public.admin_config_previa_conserto(p_valor jsonb) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
set statement_timeout = '5s'
as $$
declare
  v_valor int;
begin
  perform app.exigir_permissao('configuracoes', 'r');
  v_valor := app.config_valor('confirmacoes_para_resolver', p_valor);
  if v_valor = app.cfg('confirmacoes_para_resolver') then
    return '{"resolvidos": 0, "em_analise": 0}';
  end if;
  return (
    select jsonb_build_object('resolvidos', count(*) filter (where x.destino = 'resolver'),
                              'em_analise', count(*) filter (where x.destino = 'analise' and not x.em_analise))
      from (select e.em_analise, app.destino_resolucao(e) as destino from app.elegiveis_para_resolver(v_valor) e) x);
end;
$$;

-- ===== salvar =====
-- p_valores {chave: número} e p_metas (o formato de admin_metas_ler) aceitam só o que muda; o que vier igual ao de hoje é
-- ignorado. Devolve {versao, recalculo_id, publicados, resolvidos, em_analise}. publicados é sempre 0: nenhuma das 13 regras
-- publica por si (a resposta seguinte de um morador é que confere).
create function public.admin_config_salvar(p_valores jsonb, p_metas jsonb, p_motivo text, p_versao_esperada int, p_operacao uuid) returns jsonb
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid;
  v_motivo text := nullif(regexp_replace(p_motivo, '^\s+|\s+$', '', 'g'), '');
  v_pedido jsonb := jsonb_build_object('valores', p_valores, 'metas', p_metas, 'motivo', v_motivo, 'versao', p_versao_esperada);
  v_res jsonb;
  v_atuais jsonb;
  v_novos jsonb := '{}';
  v_metas jsonb;
  v_metas_novas jsonb;
  v_mudancas jsonb;
  v_das_metas jsonb;
  v_versao int;
  v_recalculo bigint;
  v_efeito jsonb := '{"resolvidos": 0, "em_analise": 0}';
  k text;
  x jsonb;
begin
  v_uid := app.exigir_permissao('configuracoes', 'w');
  if p_versao_esperada is null or coalesce(jsonb_typeof(p_valores), 'null') not in ('null', 'object') then
    raise exception 'parametros_invalidos';
  end if;
  if char_length(v_motivo) > 180 then
    raise exception 'motivo_longo';
  end if;
  v_res := app.decisao_repetida(p_operacao, 'config_salvar', v_pedido);
  if v_res is not null then
    return v_res;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('admin_config', 0));
  if app.config_versao_atual() <> p_versao_esperada then
    raise exception 'versao_conflito';
  end if;

  -- regras
  v_atuais := app.config_valores();
  if jsonb_typeof(p_valores) = 'object' then
    for k, x in select e.key, e.value from jsonb_each(p_valores) e loop
      continue when x = v_atuais->k;
      v_novos := v_novos || jsonb_build_object(k, app.config_valor(k, x));
    end loop;
  end if;
  if v_novos ?| array['sorteio_chance_pct', 'sorteio_chance_max_pct']
     and ((v_atuais || v_novos)->>'sorteio_chance_max_pct')::numeric < ((v_atuais || v_novos)->>'sorteio_chance_pct')::numeric then
    raise exception 'valor_invalido' using detail = 'sorteio_chance_max_pct';
  end if;

  -- metas
  v_metas := app.metas_atuais();
  v_metas_novas := app.metas_resultantes(p_metas);

  select coalesce(jsonb_agg(jsonb_build_object('tipo', 'regra', 'chave', c.chave, 'rotulo', c.rotulo, 'unidade', c.unidade,
                                               'antes', v_atuais->c.chave, 'depois', v_novos->c.chave)), '[]'::jsonb)
    into v_mudancas from app.config_faixas() c where v_novos ? c.chave;
  select coalesce(jsonb_agg(jsonb_build_object('tipo', 'meta', 'codigo', a.codigo, 'nivel', a.nivel, 'campo', c.campo,
                    'rotulo', s.nome || ' · N' || a.nivel || ' · ' || case when c.campo = 'quantidade' then 'quantidade'
                                                                           when a.codigo = 'fiscal_do_bairro' then 'categorias' else 'semanas' end,
                    'unidade', null, 'antes', c.antes, 'depois', c.depois) order by e.ordem, a.nivel, c.campo), '[]'::jsonb)
    into v_das_metas
    from app.metas_linhas(v_metas) a
    join app.metas_linhas(v_metas_novas) n using (codigo, nivel)
    join app.especialidades e on e.codigo = a.codigo
    join public.selos s on s.codigo = a.codigo
   cross join lateral (values ('quantidade', a.quantidade, n.quantidade), ('variedade', a.variedade, n.variedade)) c(campo, antes, depois)
   where c.antes <> c.depois;
  if v_mudancas = '[]' and v_das_metas = '[]' then
    raise exception 'nada_mudou';
  end if;

  -- grava
  update public.config c set valor = (v_novos->>c.chave)::numeric where v_novos ? c.chave;
  insert into public.config_historico (chave, valor_antigo, valor_novo, alterado_por, alterado_em)
  select e.key, (v_atuais->>e.key)::numeric, (e.value#>>'{}')::numeric, v_uid, app.agora() from jsonb_each(v_novos) e order by e.key;
  if v_das_metas <> '[]' then
    perform set_config('app.metas_em_lotes', '1', true);
    update app.metas_especialidades m set quantidade = n.quantidade, variedade = n.variedade
      from app.metas_linhas(v_metas_novas) n
     where n.codigo = m.codigo and n.nivel = m.nivel and (n.quantidade, n.variedade) <> (m.quantidade, m.variedade);
    perform set_config('app.metas_em_lotes', '', true);
  end if;
  v_mudancas := v_mudancas || v_das_metas;
  v_versao := app.config_versao_nova(v_motivo, v_mudancas);

  -- efeitos
  if v_das_metas <> '[]' then
    v_recalculo := app.metas_mudaram(v_versao);
  end if;
  if v_novos ? 'confirmacoes_para_resolver' then
    v_efeito := app.resolver_elegiveis((v_novos->>'confirmacoes_para_resolver')::int);
  end if;
  v_res := jsonb_build_object('versao', v_versao, 'recalculo_id', v_recalculo, 'publicados', 0) || v_efeito;

  perform app.auditar(p_operacao, 'configuracao', 'configuracoes', 'config', v_versao::text, null,
    (select jsonb_object_agg(m->>'rotulo', app.config_texto((m->>'antes')::numeric, m->>'unidade')) from jsonb_array_elements(v_mudancas) m),
    (select jsonb_object_agg(m->>'rotulo', app.config_texto((m->>'depois')::numeric, m->>'unidade')) from jsonb_array_elements(v_mudancas) m)
      || case when v_novos ? 'confirmacoes_para_resolver' then jsonb_build_object('Ocorrências resolvidas', (v_efeito->>'resolvidos')::int,
                                                                                  'Ocorrências enviadas para análise', (v_efeito->>'em_analise')::int) else '{}'::jsonb end,
    v_motivo, jsonb_build_object('origem', 'painel', 'rotulo', 'Regras alteradas') || v_res);
  perform app.operacao_concluir(p_operacao, 'config_salvar', jsonb_build_object('pedido', md5(v_pedido::text), 'resultado', v_res));
  return v_res;
end;
$$;

-- ===== admin_definir_limiar: o mesmo de 20261222000230, agora com a trava e as versões das Configurações =====
create or replace function public.admin_definir_limiar(p_chave text, p_valor int) returns int
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid;
  v_antigo numeric;
  v_id uuid;
  v_em_analise boolean;
  v_mudou int := 0;
  v_analise int := 0;
  v_efeito jsonb;
begin
  v_uid := app.exigir_permissao('configuracoes', 'w');
  if p_chave is null or p_chave not in ('relatos_para_publicar', 'confirmacoes_para_resolver')
     or p_valor is null or p_valor not between 2 and 50 then
    raise exception 'config_invalida';
  end if;

  -- uma mudança de regra por vez, também contra admin_config_salvar
  perform pg_advisory_xact_lock(hashtextextended('admin_config', 0));

  select c.valor into v_antigo from public.config c where c.chave = p_chave for update;
  update public.config set valor = p_valor where chave = p_chave;
  insert into public.config_historico (chave, valor_antigo, valor_novo, alterado_por, alterado_em)
  values (p_chave, v_antigo, p_valor, v_uid, app.agora());
  if p_valor <> v_antigo then
    perform app.config_versao_nova(null, jsonb_build_array(jsonb_build_object(
      'tipo', 'regra', 'chave', p_chave, 'rotulo', case p_chave when 'relatos_para_publicar' then 'Relatos para publicar sem sorteio' else 'Confirmar conserto' end,
      'unidade', case p_chave when 'relatos_para_publicar' then 'relatos' else 'votos' end, 'antes', v_antigo, 'depois', p_valor)));
  end if;

  -- ordem de id: a mesma ordem de travas de problemas do resto do sistema
  if p_chave = 'relatos_para_publicar' then
    for v_id in
      select pr.id from public.problemas pr
       where pr.status = 'pendente' and app.cfg('validacao_sorteio') = 0
         and app.relatores_validos(pr.id, 1) >= p_valor
       order by pr.id
    loop
      -- trava e confere de novo: um relato concorrente pode ter publicado antes
      select pr.em_analise into v_em_analise from public.problemas pr where pr.id = v_id and pr.status = 'pendente' for update;
      if found and app.relatores_validos(v_id, 1) >= p_valor then
        if app.tentar_publicar(v_id) then
          v_mudou := v_mudou + 1;
        elsif not v_em_analise and (select pr.em_analise from public.problemas pr where pr.id = v_id) then
          v_analise := v_analise + 1;
        end if;
      end if;
    end loop;
  else
    v_efeito := app.resolver_elegiveis(p_valor);
    v_mudou := (v_efeito->>'resolvidos')::int;
    v_analise := (v_efeito->>'em_analise')::int;
  end if;

  perform app.auditar(gen_random_uuid(), 'configuracao', 'configuracoes', 'config', p_chave, null,
                      jsonb_build_object('chave', p_chave, 'valor', v_antigo),
                      jsonb_build_object('chave', p_chave, 'valor', p_valor, 'problemas_mudaram', v_mudou, 'Ocorrências enviadas para análise', v_analise), p_motivo => null,
                      p_contexto => jsonb_build_object('origem', 'funcao_antiga', 'funcao', 'admin_definir_limiar', 'rotulo', 'Limiar alterado'));
  return v_mudou;
end;
$$;

-- ===== grants =====
revoke all on function app.config_faixas(), app.config_valores(), app.metas_atuais(), app.metas_linhas(jsonb), app.metas_resultantes(jsonb),
  app.config_valor(text, jsonb), app.config_versao_nova(text, jsonb), app.config_versao_atual(), app.elegiveis_para_resolver(int), app.destino_resolucao(public.problemas), app.resolver_elegiveis(int), app.metas_mudaram(int), app.config_texto(numeric, text)
  from public, anon, authenticated;
revoke all on function public.admin_config_ler(), public.admin_metas_ler(), public.admin_config_historico(int), public.admin_config_impacto(jsonb), public.admin_config_previa_conserto(jsonb),
  public.admin_config_salvar(jsonb, jsonb, text, int, uuid) from public, anon;
grant execute on function public.admin_config_ler(), public.admin_metas_ler(), public.admin_config_historico(int), public.admin_config_impacto(jsonb), public.admin_config_previa_conserto(jsonb),
  public.admin_config_salvar(jsonb, jsonb, text, int, uuid) to authenticated;
