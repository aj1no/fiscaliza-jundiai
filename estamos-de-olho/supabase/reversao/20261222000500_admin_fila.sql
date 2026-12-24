-- Reversão de migrations/20261222000500_admin_fila.sql (não é migração: roda à mão ou por
-- scripts/admin-v1/reversao.mjs, só na pilha descartável). Devolve a lista, a ficha, admin_listar_observacao
-- e admin_resumo como eram e apaga a fila com as revisões dos sinais. A auditoria das decisões fica.

create or replace function app.admin_lista_ordenada(p jsonb, p_membro uuid, p_ordem text, p_dir int)
returns table (problema_id uuid, protocolo bigint, categoria public.categoria, bairro text, situacao text,
               criado_em timestamptz, duracao_min int, acompanhando boolean, posicao bigint)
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
             when 'sinalizadas' then false -- lote 05: item pendente na fila de moderação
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

create or replace function public.admin_ocorrencias_listar(p_filtros jsonb, p_ordem text, p_dir int, p_pagina int, p_tamanho int) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_f jsonb;
  v_membro uuid;
  v_pular bigint;
begin
  perform app.exigir_permissao('lista', 'r');
  perform app.exigir_ordem_lista(p_ordem, p_dir);
  if p_pagina is null or p_pagina < 1 or p_tamanho is null or p_tamanho not in (10, 25, 50) then
    raise exception 'parametros_invalidos';
  end if;
  v_f := app.admin_lista_filtros(p_filtros);
  v_membro := (app.membro_atual()).id;
  v_pular := (p_pagina - 1)::bigint * p_tamanho;
  return (
    with l as materialized (select * from app.admin_lista_ordenada(v_f, v_membro, p_ordem, p_dir))
    select jsonb_build_object(
      'itens', (select coalesce(jsonb_agg(jsonb_build_object(
                         'problema_id', g.problema_id, 'protocolo', g.protocolo, 'categoria', g.categoria, 'bairro', g.bairro,
                         'registrado_em', g.criado_em, 'situacao', g.situacao, 'duracao_min', g.duracao_min,
                         'apoios', app.vistos_total(g.problema_id), 'tem_foto', app.admin_tem_foto(g.problema_id),
                         -- lote 05: verdadeiro e com o motivo quando há item pendente na fila de moderação
                         'sinalizada', false, 'motivo_sinal', null,
                         'acompanhando', g.acompanhando) order by g.posicao), '[]'::jsonb)
                  from l g where g.posicao > v_pular and g.posicao <= v_pular + p_tamanho),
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

create or replace function public.admin_ocorrencia_ficha(p_problema uuid) returns jsonb
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_pr public.problemas;
  v_membro uuid;
begin
  perform app.exigir_permissao('lista', 'r');
  select * into v_pr from public.problemas pr where pr.id = p_problema;
  if not found then
    raise exception 'nao_encontrado';
  end if;
  v_membro := (app.membro_atual()).id;
  perform app.auditar(null, 'consulta', 'lista', 'ficha', v_pr.id::text, v_pr.protocolo, null, null, null,
                      jsonb_build_object('origem', 'painel', 'rotulo', 'Abriu a ficha da ocorrência'));
  return jsonb_build_object(
    'protocolo', v_pr.protocolo,
    'categoria', v_pr.categoria,
    'bairro', (select b.nome from public.bairros b where b.id = v_pr.bairro_id),
    'situacao', app.situacao_painel(v_pr),
    'em_analise', v_pr.em_analise,
    'registrado_em', v_pr.criado_em,
    'apoios', app.vistos_total(v_pr.id),
    'ponto', jsonb_build_object('lat', ST_Y(v_pr.ponto::geometry), 'lng', ST_X(v_pr.ponto::geometry)),
    'relatos', (select coalesce(jsonb_agg(jsonb_build_object(
                         'relato_id', r.id,
                         'autor', case when pf.excluido then jsonb_build_object('excluida', true)
                                       else jsonb_build_object('conta_id', pf.id, 'apelido', pf.apelido) end,
                         'descricao', r.descricao,
                         'foto_path', case when not pf.excluido then r.foto_path end,
                         'oculto', r.oculto,
                         'criado_em', r.criado_em) order by r.criado_em, r.ordem), '[]'::jsonb)
                  from public.relatos r join public.perfis pf on pf.id = r.usuario_id where r.problema_id = v_pr.id),
    'linha_do_tempo', jsonb_build_object(
      'eventos', (select coalesce(jsonb_agg(jsonb_build_object('tipo', e.tipo, 'ciclo', e.ciclo, 'criado_em', e.criado_em)
                                            order by e.criado_em, e.id), '[]'::jsonb)
                    from public.eventos e where e.problema_id = v_pr.id),
      'ciclos', (select coalesce(jsonb_agg(jsonb_build_object('numero', c.numero, 'inicio', c.inicio, 'fim', c.fim) order by c.numero), '[]'::jsonb)
                   from public.ciclos c where c.problema_id = v_pr.id),
      -- ator_nome nulo = sistema
      'decisoes', (select coalesce(jsonb_agg(jsonb_build_object(
                            'acao', a.acao, 'rotulo', a.contexto->>'rotulo', 'ator_nome', a.ator_nome, 'criado_em', a.criado_em,
                            'motivo', a.motivo, 'de', a.antes->>'status', 'para', a.depois->>'status', 'decisao', a.depois->>'decisao',
                            'relato_id', case when a.objeto_tipo = 'relato' then a.objeto_id end) order by a.criado_em, a.id), '[]'::jsonb)
                     from app.admin_auditoria a
                    where a.protocolo = v_pr.protocolo and a.fase = 'concluida' and a.objeto_tipo in ('problema', 'relato')
                      and a.acao in ('aprovacao', 'recusa', 'decisao'))),
    'notas', (select coalesce(jsonb_agg(app.admin_nota_json(n) order by n.id desc), '[]'::jsonb)
                from app.admin_notas n where n.problema_id = v_pr.id),
    'acompanhando', exists (select 1 from app.admin_acompanhamentos a where a.membro_id = v_membro and a.problema_id = v_pr.id),
    'moderacao', null, -- lote 05
    -- só contexto (D17): mesma categoria, até 100 m, aberta ou pendente
    'possiveis_duplicatas', (select coalesce(jsonb_agg(jsonb_build_object(
                                      'problema_id', o.id, 'protocolo', o.protocolo, 'situacao', app.situacao_painel(o),
                                      'registrado_em', o.criado_em, 'distancia_m', round(ST_Distance(o.ponto, v_pr.ponto))::int)
                                      order by ST_Distance(o.ponto, v_pr.ponto), o.protocolo desc), '[]'::jsonb)
                               from public.problemas o
                              where o.id <> v_pr.id and o.categoria = v_pr.categoria and o.status in ('aberto', 'pendente')
                                and ST_DWithin(o.ponto, v_pr.ponto, 100)));
end;
$$;

CREATE OR REPLACE FUNCTION public.admin_listar_observacao()
 RETURNS TABLE(usuario_id uuid, apelido text, conta_criada_em timestamp with time zone, observacao_desde timestamp with time zone, sinais jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'app', 'extensions', 'pg_temp'
AS $function$
begin
  perform app.exigir_permissao('moderacao', 'r');
  return query
    select pf.id, pf.apelido::text, pf.criado_em, pf.observacao_desde,
           coalesce((select jsonb_agg(jsonb_build_object('regra', s.regra, 'criado_em', s.criado_em,
                                                         'detalhe', s.detalhe)
                                      order by s.criado_em desc, s.id)
                       from public.sinais_suspeita s where s.usuario_id = pf.id), '[]'::jsonb)
      from public.perfis pf
     where pf.em_observacao
     order by pf.observacao_desde, pf.id;
end;
$function$;

create or replace function public.admin_resumo() returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  if (app.membro_atual()).id is null then
    return null;
  end if;
  if app.cfg('admin_exige_mfa') <> 0 and not app.sessao_aal2() then
    return jsonb_build_object('precisa_mfa', true, 'observacao', 0, 'em_analise', 0);
  end if;
  return jsonb_build_object(
    'precisa_mfa', false,
    'observacao', (select count(*)::int from public.perfis where em_observacao),
    'em_analise', (select count(*)::int from public.problemas
                    where em_analise and status in ('pendente', 'aberto')));
end;
$$;

drop function public.admin_contas_em_observacao(int), public.admin_fila_listar(jsonb, text, text, text, int), public.admin_fila_contagem(jsonb), public.admin_sinal_detalhe(text);
drop function app.ficha_moderacao(uuid), app.fila_item_json(text, text, text, text, uuid, uuid, text, timestamptz, int),
  app.fila_conta_json(uuid, uuid[]), app.decisoes_permitidas(text, public.status_problema), app.contas_observacao_sem_sinal(), app.conta_ultima_revisao(uuid),
  app.conta_da_equipe(uuid), app.fila_problema_json(uuid),
  app.fila_historico(jsonb), app.fila_filtrada(jsonb), app.fila_filtros(jsonb, boolean), app.fila_itens(),
  app.problema_estado(public.problemas), app.conta_estado(public.perfis), app.problema_marcador(bigint), app.conta_marcador(uuid), app.instante_texto(timestamptz), app.em_analise_decidivel(public.problemas), app.sinais_pendentes(),
  app.fila_explicacao(text), app.fila_causa_texto(text), app.sinal_evidencia(text, jsonb), app.sinal_detalhe_visivel(text, jsonb),
  app.sinal_problemas(text, jsonb), app.contas_visiveis(jsonb), app.uuid_ou_nulo(text);
drop index app.admin_auditoria_conta;
drop table app.sinais_revisao;
