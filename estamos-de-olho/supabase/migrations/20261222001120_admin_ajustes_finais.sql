-- Painel administrativo (lote 11B): consertos pequenos. Só redefine funções que já existem; permissões e grants não mudam.
-- Reversão: supabase/reversao/20261222001120_admin_ajustes_finais.sql.

CREATE OR REPLACE FUNCTION public.excluir_minha_conta()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_membro uuid;
  v_nome text;
begin
  if v_uid is null then
    raise exception 'nao_autenticado';
  end if;
  -- Dois donos excluindo ao mesmo tempo: o segundo espera o primeiro confirmar, e a checagem abaixo já o vê sem dono.
  if exists (select 1 from app.admin_equipe e where e.usuario_id = v_uid and e.proprietario) then
    perform pg_advisory_xact_lock(hashtext('app.admin_equipe.proprietario'));
  end if;
  -- D10: "Transfira a função de proprietário antes de excluir a conta." Só conta dono com conta
  -- ligada: a linha de quem já excluiu a conta fica sem usuario_id e não é mais dono de ninguém.
  if exists (select 1 from app.admin_equipe e where e.usuario_id = v_uid and e.proprietario and e.ativo)
     and not exists (select 1 from app.admin_equipe e
                      where e.usuario_id is not null and e.usuario_id <> v_uid
                        and e.proprietario and e.ativo) then
    raise exception 'dono_unico';
  end if;
  -- Dono que não é o único: deixa de ser dono na mesma transação, para a linha órfã (usuario_id
  -- vira null ao apagar auth.users) não contar como "outro dono ativo".
  update app.admin_equipe set proprietario = false where usuario_id = v_uid and proprietario returning id, nome into v_membro, v_nome;
  if found then
    perform app.auditar(gen_random_uuid(), 'equipe', null, 'membro', v_membro::text, null, jsonb_build_object('proprietario', true),
                        jsonb_build_object('proprietario', false), null,
                        jsonb_build_object('origem', 'exclusao_conta', 'rotulo', 'Cadastro atualizado', 'alvo', v_nome,
                                           'mudancas', jsonb_build_array('proprietario')));
  end if;
  update public.perfis set excluido = true, apelido = null where id = v_uid;
  if not found then
    raise exception 'nao_autenticado';
  end if;
  delete from auth.users where id = v_uid;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.admin_equipe_salvar(p_membro uuid, p_nome text, p_email text, p_perfil text, p_permissoes jsonb, p_versao integer, p_operacao uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app', 'extensions', 'pg_temp'
AS $function$
declare
  v_uid uuid;
  v_prev jsonb;
  v_nome text;
  v_email text;
  v_perfil text;
  v_matriz jsonb;
  v_m app.admin_equipe;
  v_id uuid;
  v_antes jsonb;
  v_depois jsonb;
  v_mudancas text[] := '{}';
begin
  v_uid := app.exigir_proprietario();
  v_prev := app.operacao_anterior(p_operacao, 'equipe_salvar');
  if v_prev is not null then
    return v_prev;
  end if;

  v_nome := btrim(coalesce(p_nome, ''));
  if char_length(v_nome) not between 1 and 70 then
    raise exception 'nome_invalido';
  end if;
  v_email := lower(btrim(coalesce(p_email, '')));
  if char_length(v_email) > 150 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'email_invalido';
  end if;
  if p_perfil is null or p_perfil not in ('moderacao', 'analise', 'consulta', 'gestao', 'personalizado') then
    raise exception 'perfil_invalido';
  end if;
  v_matriz := app.permissoes_normalizar(coalesce(p_permissoes, app.permissoes_perfil(p_perfil)));
  if v_matriz = '{}'::jsonb then
    raise exception 'sem_area';
  end if;
  v_perfil := case when p_perfil <> 'personalizado' and v_matriz <> app.permissoes_perfil(p_perfil)
                   then 'personalizado' else p_perfil end;

  if p_membro is null then
    if exists (select 1 from app.admin_equipe e where e.email = v_email::extensions.citext) then
      raise exception 'email_em_uso';
    end if;
    begin
      insert into app.admin_equipe (email, nome, perfil, convite, criado_por, atualizado_por)
      values (v_email, v_nome, v_perfil, 'pendente', v_uid, v_uid)
      returning id into v_id;
    exception when unique_violation then
      raise exception 'email_em_uso';
    end;
    perform app.permissoes_gravar(v_id, v_matriz);
    v_depois := jsonb_build_object('nome', v_nome, 'email', v_email, 'perfil', v_perfil, 'permissoes', v_matriz);
    perform app.auditar(p_operacao, 'equipe', null, 'membro', v_id::text, null, null, v_depois, null,
                        jsonb_build_object('origem', 'painel', 'rotulo', 'Cadastro criado', 'alvo', v_nome,
                                           'mudancas', to_jsonb(array['nome', 'email', 'perfil', 'permissoes'])));
  else
    select * into v_m from app.admin_equipe e where e.id = p_membro for update;
    if not found then
      raise exception 'nao_encontrado';
    end if;
    if p_versao is distinct from v_m.versao then
      raise exception 'versao_conflito';
    end if;
    v_id := v_m.id;
    v_antes := jsonb_build_object('nome', v_m.nome, 'email', v_m.email::text, 'perfil', v_m.perfil,
                                  'permissoes', app.permissoes_matriz(v_m.id));
    if v_m.proprietario and (v_perfil <> v_m.perfil or v_matriz <> v_antes->'permissoes') then
      raise exception 'dono_protegido';
    end if;
    if v_email::extensions.citext <> v_m.email then
      if v_m.convite = 'vinculado' then
        raise exception 'email_vinculado';
      end if;
      if exists (select 1 from app.admin_equipe e where e.email = v_email::extensions.citext and e.id <> v_m.id) then
        raise exception 'email_em_uso';
      end if;
      v_mudancas := v_mudancas || 'email'::text;
    end if;
    if v_nome <> v_m.nome then
      v_mudancas := array_prepend('nome', v_mudancas);
    end if;
    if v_perfil <> v_m.perfil then
      v_mudancas := v_mudancas || 'perfil'::text;
    end if;
    if v_matriz <> v_antes->'permissoes' then
      v_mudancas := v_mudancas || 'permissoes'::text;
    end if;
    if cardinality(v_mudancas) > 0 then
      begin
        update app.admin_equipe
           set nome = v_nome, email = v_email, perfil = v_perfil, versao = versao + 1,
               atualizado_em = app.agora(), atualizado_por = v_uid
         where id = v_m.id;
      exception when unique_violation then
        raise exception 'email_em_uso';
      end;
      if 'permissoes' = any (v_mudancas) then
        perform app.permissoes_gravar(v_m.id, v_matriz);
      end if;
      v_depois := jsonb_build_object('nome', v_nome, 'email', v_email, 'perfil', v_perfil, 'permissoes', v_matriz);
      perform app.auditar(p_operacao, 'equipe', null, 'membro', v_m.id::text, null,
                          (select coalesce(jsonb_object_agg(k, v_antes->k), '{}') from unnest(v_mudancas) k),
                          (select coalesce(jsonb_object_agg(k, v_depois->k), '{}') from unnest(v_mudancas) k), null,
                          jsonb_build_object('origem', 'painel', 'rotulo', 'Cadastro atualizado', 'alvo', v_nome,
                                             'mudancas', to_jsonb(v_mudancas)));
    end if;
  end if;

  return app.operacao_concluir(p_operacao, 'equipe_salvar',
                               jsonb_build_object('membro', app.membro_json(v_id), 'versao', app.versao_equipe()));
end;
$function$
;

CREATE OR REPLACE FUNCTION app.comunidade_contas(p jsonb)
 RETURNS TABLE(conta_id uuid, apelido text, criado_em timestamp with time zone, situacao text, relatos integer, apoios integer, consertos integer, emblemas integer, penalidades integer, ultima_em timestamp with time zone)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'app', 'extensions', 'pg_temp'
AS $function$
  with f as materialized (
    select p->>'busca' as busca, p->>'conta' as conta, (p->>'bairro')::int as bairro, p->>'situacao' as situacao, app.comunidade_desde(365) as desde
  ),
  pen as materialized (
    select x.usuario_id, x.n, (app.penalidade_ativa(x.usuario_id)).tipo as ativa
      from (select a.usuario_id, count(*)::int as n from app.penalidades a group by 1) x
  ),
  caso as materialized (select distinct k.usuario_id from app.comunidade_casos() k),
  emb as materialized (select e.usuario_id, count(*)::int as n from app.emblemas_nivel e group by 1),
  no_bairro as materialized (
    select distinct r.usuario_id from f join public.problemas pr on pr.bairro_id = f.bairro
      join public.relatos r on r.problema_id = pr.id and r.criado_em >= f.desde
  ),
  c as materialized (
    select pf.id, pf.apelido::text as apelido, pf.criado_em, coalesce(pen.n, 0) as penalidades, coalesce(emb.n, 0) as emblemas, f.desde,
           case when pf.banido or pen.ativa = 'banimento' then 'banida' when pen.ativa = 'suspensao' then 'suspensa'
                when pf.em_observacao then 'em_observacao' when caso.usuario_id is not null then 'em_analise' else 'regular' end as situacao
      from f join public.perfis pf on not pf.excluido
      left join pen on pen.usuario_id = pf.id
      left join caso on caso.usuario_id = pf.id
      left join emb on emb.usuario_id = pf.id
     where (f.conta is null or starts_with(pf.id::text, f.conta) or strpos(app.sem_acento(normalize(pf.apelido::text)), f.conta) > 0)
       and (f.busca is null or strpos(app.sem_acento(normalize(pf.apelido::text)), f.busca) > 0
            or f.busca ~ '^[0-9a-f]{8}$' and starts_with(pf.id::text, f.busca) or f.busca = pf.id::text)
       and (f.bairro is null or pf.id in (select n.usuario_id from no_bairro n))
  )
  select c.id, c.apelido, c.criado_em, c.situacao, r.n, v.n, k.n, case when c.situacao <> 'banida' then c.emblemas end, c.penalidades, greatest(r.em, v.em, k.em)
    from c
    cross join lateral (select (count(*) filter (where x.criado_em >= c.desde))::int as n, max(x.criado_em) as em from public.relatos x where x.usuario_id = c.id) r
    cross join lateral (select (count(*) filter (where x.criado_em >= c.desde))::int as n, max(x.criado_em) as em from public.vistos x where x.usuario_id = c.id) v
    cross join lateral (select (count(*) filter (where x.criado_em >= c.desde))::int as n, max(x.criado_em) as em from public.confirmacoes_resolucao x where x.usuario_id = c.id) k
   where (select f.situacao from f) is null or c.situacao = (select f.situacao from f)
$function$
;

CREATE OR REPLACE FUNCTION app.fila_filtrada(p jsonb)
 RETURNS TABLE(item text, tipo text, objeto_tipo text, objeto_id text, problema_id uuid, usuario_id uuid, causa text, data_fila timestamp with time zone, prioridade integer)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'app', 'extensions', 'pg_temp'
AS $function$
  select i.*
    from app.fila_itens() i
    left join public.problemas pr on pr.id = i.problema_id
    left join public.bairros b on b.id = pr.bairro_id
    left join public.perfis pf on pf.id = i.usuario_id
    left join app.analise_causa ac on i.causa = 'publicacao' and ac.problema_id = i.problema_id
   where (p->>'bairro' is null or pr.bairro_id = (p->>'bairro')::int)
     and (p->>'categoria' is null or pr.categoria = (p->>'categoria')::public.categoria)
     and (p->>'protocolo' is null or pr.protocolo = (p->>'protocolo')::bigint)
     and (p->>'conta' is null or starts_with(i.usuario_id::text, p->>'conta') or strpos(app.sem_acento(pf.apelido::text), p->>'conta') > 0)
     and (p->>'busca' is null
          or strpos(app.sem_acento(concat_ws(' · ', app.fila_causa_texto(i.causa), app.fila_causa_texto(ac.causa))), p->>'busca') > 0
          or (i.causa = 'deslocamento' and exists (select 1 from app.sinais_pendentes() s
                where s.usuario_id = i.usuario_id and strpos(app.sem_acento(app.fila_causa_texto(s.regra)), p->>'busca') > 0))
          or strpos(app.sem_acento(b.nome), p->>'busca') > 0
          or strpos(app.sem_acento(pf.apelido::text), p->>'busca') > 0
          or (i.tipo = 'denuncia' and exists (select 1 from public.denuncias d
                where d.relato_id = i.objeto_id::uuid and d.decisao is null
                  and strpos(app.sem_acento(normalize(d.motivo)), p->>'busca') > 0)))
$function$
;

CREATE OR REPLACE FUNCTION app.fila_historico(p jsonb)
 RETURNS TABLE(id bigint, tipo text, objeto_tipo text, objeto_id text, item text, protocolo bigint, conta uuid, apelido text, acao text, antes jsonb, depois jsonb, motivo text, rotulo text, causa text, ator_nome text, criado_em timestamp with time zone)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'app', 'extensions', 'pg_temp'
AS $function$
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
     and (p->>'conta' is null or starts_with(pf.id::text, p->>'conta') or strpos(app.sem_acento(pf.apelido::text), p->>'conta') > 0)
     and (p->>'busca' is null
          or lower(normalize(a.motivo)) ~ (select app.padrao_busca(p->>'busca'))
          or lower(a.contexto->>'rotulo') ~ (select app.padrao_busca(p->>'busca'))
          or strpos(app.sem_acento(concat_ws(' · ', case when a.c in ('contas_novas', 'respostas_divididas') then app.fila_causa_texto('publicacao') end, app.fila_causa_texto(a.c))), p->>'busca') > 0
          or strpos(app.sem_acento(b.nome), p->>'busca') > 0
          or strpos(app.sem_acento(pf.apelido::text), p->>'busca') > 0)
$function$
;

CREATE OR REPLACE FUNCTION app.exportacao_filtros_guardados(p_area text, p_filtros jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'app', 'extensions', 'pg_temp'
AS $function$
  -- "conta" que não é um número inteiro da tela (8 primeiros ou completo) pode ser um apelido: fica só que houve busca.
  select case when app.exportacao_com_busca(p_area)
              then f.v - 'busca' || jsonb_build_object('com_busca', f.v->>'busca' is not null or coalesce(f.v->>'conta', '-') = '')
              else p_filtros end
    from (select case when p_filtros->>'conta' !~ '^([0-9a-f]{8}|[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$'
                      then p_filtros || '{"conta":""}'::jsonb else p_filtros end as v) f
$function$
;

CREATE OR REPLACE FUNCTION app.limpar_exportacoes(p_idade interval DEFAULT '1 day'::interval)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app', 'extensions', 'pg_temp'
AS $function$
declare
  v_n int;
begin
  update app.admin_operacoes o
     set resultado = (o.resultado - case when app.exportacao_com_busca(o.resultado->>'area') then 'pedido' else '' end) || jsonb_build_object('fim', 'abandonada', 'filtros', app.exportacao_filtros_guardados(o.resultado->>'area', o.resultado->'filtros'))
   where o.acao = 'exportacao' and not o.resultado ? 'fim'
     -- com texto de busca, vence em p_idade; as outras, que não guardam apelido, em sete dias
     and o.criado_em <= app.agora() - case when app.exportacao_com_busca(o.resultado->>'area') then p_idade else greatest(p_idade, interval '7 days') end;
  get diagnostics v_n = row_count;
  return v_n;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.admin_exportar(p_operacao uuid, p_area text, p_tipo text, p_pagina integer, p_tamanho integer DEFAULT 1000)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'app', 'extensions', 'pg_temp'
AS $function$
declare
  v_f jsonb;
  v_ponto boolean;
  v_matriz jsonb;
  v_pular bigint;
  v_colunas jsonb;
  v_linhas jsonb;
  v_total int;
  v_impressao text;
begin
  perform app.exigir_exportacao(p_area, p_tipo);
  if p_pagina is null or p_pagina < 1 or p_tamanho is null or p_tamanho < 1
     or p_tamanho > (case when p_area = 'relatorios' and p_tipo = 'ocorrencias' or p_area = 'lista' and p_tipo = 'all' then 10000 else 1000 end) then
    raise exception 'parametros_invalidos';
  end if;
  select o.resultado->'filtros' into v_f from app.admin_operacoes o
   where o.operacao_id = p_operacao and o.acao = 'exportacao' and o.ator = auth.uid()
     and o.resultado @> jsonb_build_object('area', p_area, 'tipo', p_tipo) and not o.resultado ? 'fim';
  if not found then
    raise exception 'exportacao_nao_registrada';
  end if;
  -- as áreas com formato próprio; nulo: os cinco tipos comuns, abaixo
  v_linhas := app.exportar_da_area(p_area, p_tipo, v_f, p_pagina, p_tamanho);
  if v_linhas is not null then
    return v_linhas;
  end if;
  v_pular := (p_pagina - 1)::bigint * p_tamanho;

  if p_tipo = 'all' then
    v_ponto := app.membro_tem('mapa', 'r');
    v_colunas := '[{"chave":"protocolo","rotulo":"Protocolo","tipo":"texto"},
                   {"chave":"registro","rotulo":"Registro","tipo":"datahora"},
                   {"chave":"categoria","rotulo":"Categoria","tipo":"categoria"},
                   {"chave":"bairro","rotulo":"Bairro","tipo":"texto"},
                   {"chave":"situacao","rotulo":"Situação","tipo":"situacao"},
                   {"chave":"resolvido_em","rotulo":"Data de resolução","tipo":"datahora"},
                   {"chave":"dias_conserto","rotulo":"Dias até a resolução","tipo":"decimal"},
                   {"chave":"em_analise","rotulo":"Em análise","tipo":"booleano"}]'::jsonb
      || case when v_ponto then '[{"chave":"latitude","rotulo":"Latitude","tipo":"coordenada"},
                                  {"chave":"longitude","rotulo":"Longitude","tipo":"coordenada"}]'::jsonb else '[]'::jsonb end;
    select count(*), md5(coalesce(string_agg(row(r.protocolo, r.criado_em, r.categoria, b.nome, r.situacao, r.resolvido_em,
             r.dias_conserto, pr.em_analise, case when v_ponto then r.ponto end)::text, ',' order by r.protocolo), ''))
      into v_total, v_impressao
      from app.admin_recorte(v_f) r
      join public.problemas pr on pr.id = r.problema_id
      left join public.bairros b on b.id = r.bairro_id;
    select coalesce(jsonb_agg(
             jsonb_build_object('protocolo', app.protocolo_texto(g.protocolo), 'registro', g.criado_em, 'categoria', g.categoria,
                                'bairro', b.nome, 'situacao', g.situacao, 'resolvido_em', g.resolvido_em,
                                'dias_conserto', g.dias_conserto, 'em_analise', pr.em_analise)
             || case when v_ponto then jsonb_build_object('latitude', ST_Y(g.ponto::geometry), 'longitude', ST_X(g.ponto::geometry))
                     else '{}'::jsonb end
             order by g.protocolo), '[]'::jsonb)
      into v_linhas
      from (select r.* from app.admin_recorte(v_f) r order by r.protocolo offset v_pular limit p_tamanho) g
      join public.problemas pr on pr.id = g.problema_id
      left join public.bairros b on b.id = g.bairro_id;

  elsif p_tipo = 'matrix' then
    v_matriz := app.admin_matriz(v_f);
    select '[{"chave":"bairro","rotulo":"Bairro","tipo":"texto"}]'::jsonb
           || coalesce(jsonb_agg(jsonb_build_object('chave', c->>'categoria', 'rotulo', c->>'categoria', 'tipo', 'inteiro', 'catalogo', 'categoria') order by o), '[]'::jsonb)
           || '[{"chave":"total","rotulo":"Total","tipo":"inteiro"}]'::jsonb
      into v_colunas from jsonb_array_elements(v_matriz->'categorias') with ordinality t(c, o);
    v_total := jsonb_array_length(v_matriz->'linhas');
    v_impressao := md5(v_matriz::text);
    select coalesce(jsonb_agg(jsonb_build_object('bairro', l->'nome', 'total', l->'total') || (l->'celulas') order by o), '[]'::jsonb)
      into v_linhas from jsonb_array_elements(v_matriz->'linhas') with ordinality t(l, o)
     where o > v_pular and o <= v_pular + p_tamanho;

  else
    v_colunas := case p_tipo when 'd' then '[{"chave":"data","rotulo":"Data","tipo":"data"}]'::jsonb
                             when 'c' then '[{"chave":"categoria","rotulo":"Categoria","tipo":"categoria"}]'::jsonb
                             else '[{"chave":"bairro","rotulo":"Bairro","tipo":"texto"}]'::jsonb end
      || '[{"chave":"recebidos","rotulo":"Recebidos","tipo":"inteiro"},
           {"chave":"abertos","rotulo":"Em aberto","tipo":"inteiro"},
           {"chave":"validacao","rotulo":"Em validação","tipo":"inteiro"},
           {"chave":"resolvidos","rotulo":"Resolvidos","tipo":"inteiro"},
           {"chave":"expirados","rotulo":"Expirados","tipo":"inteiro"}]'::jsonb
      || case when p_tipo = 'd' then '[]'::jsonb else
         '[{"chave":"taxa_resolucao","rotulo":"Taxa de resolução (%)","tipo":"decimal"},
           {"chave":"tempo_medio","rotulo":"Tempo médio (dias)","tipo":"decimal"},
           {"chave":"tempo_mediano","rotulo":"Tempo mediano (dias)","tipo":"decimal"}]'::jsonb end
      || '[{"chave":"consertos","rotulo":"Consertos concluídos no período","tipo":"inteiro"}]'::jsonb;
    with g as materialized (select * from app.admin_resumo_grupos(v_f, p_tipo))
    select (select count(*) from g), (select md5(coalesce(string_agg(g.linha::text, ',' order by g.ordem), '')) from g),
           (select coalesce(jsonb_agg(g.linha order by g.ordem), '[]'::jsonb) from g
             where g.ordem > v_pular and g.ordem <= v_pular + p_tamanho)
      into v_total, v_impressao, v_linhas;
  end if;

  return jsonb_build_object('colunas', v_colunas, 'linhas', v_linhas, 'total', v_total, 'pagina', p_pagina,
                            'paginas', ceil(v_total::numeric / p_tamanho)::int, 'impressao', v_impressao);
end;
$function$
;
