-- Painel administrativo (lote 04): a lista de ocorrências, as vizinhas, a ficha, as notas e o
-- acompanhamento. A lista sai de app.admin_recorte_base, a mesma coorte da Visão geral e do Mapa, aqui com
-- as recusadas (D13). Nenhum campo de rua (D7) e, do cidadão, só apelido e número interno (D9).
-- Notas e acompanhamento nunca saem por RPC cidadã.
-- Reversão: supabase/reversao/20261222000400_admin_ocorrencias.sql.

-- ===== notas (só acréscimo) e acompanhamento =====
create table app.admin_notas (
  id bigint generated always as identity primary key,
  problema_id uuid not null references public.problemas,
  autor uuid not null references app.admin_equipe,
  texto text not null check (char_length(btrim(texto)) between 1 and 600),
  criado_em timestamptz not null default app.agora()
);
create index admin_notas_problema on app.admin_notas (problema_id, id desc);
create trigger auditoria_imutavel before update or delete on app.admin_notas
  for each row execute function app.auditoria_imutavel();
create trigger auditoria_imutavel_truncate before truncate on app.admin_notas
  for each statement execute function app.auditoria_imutavel();

create table app.admin_acompanhamentos (
  membro_id uuid not null references app.admin_equipe on delete cascade,
  problema_id uuid not null references public.problemas on delete cascade,
  criado_em timestamptz not null default app.agora(),
  primary key (membro_id, problema_id)
);

alter table app.admin_notas enable row level security;
alter table app.admin_acompanhamentos enable row level security;
revoke all on app.admin_notas, app.admin_acompanhamentos from public, anon, authenticated;
revoke all on sequence app.admin_notas_id_seq from public, anon, authenticated;
revoke update, delete, truncate on app.admin_notas from service_role;

-- ===== filtros da lista =====
-- Os do recorte (app.admin_filtros) mais aba, busca, dias_sem_resolucao e exibir. Ausente, nulo e '' são a
-- mesma coisa. A busca vira protocolo (JO-123, jo123 ou só números: exato) ou busca (texto, sem acento).
create function app.admin_lista_filtros(p jsonb) returns jsonb
language plpgsql stable
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_f jsonb := app.admin_filtros(p);
  v_aba text := coalesce(nullif(p->>'aba', ''), 'todas');
  v_dias text := coalesce(nullif(p->>'dias_sem_resolucao', ''), '0');
  v_exibir text := nullif(p->>'exibir', '');
  v_busca text := nullif(app.sem_acento(btrim(normalize(coalesce(p->>'busca', '')))), '');
  v_protocolo bigint;
begin
  if v_aba not in ('todas', 'aberto', 'validacao', 'resolvido', 'recusado', 'expirado')
     or v_dias not in ('0', '7', '15', '30')
     or v_exibir not in ('acompanhadas', 'com_foto', 'sinalizadas')
     or char_length(v_busca) > 100 then
    raise exception 'parametros_invalidos';
  end if;
  if v_busca ~ '^(jo[- ]?)?[0-9]{1,18}$' then
    v_protocolo := regexp_replace(v_busca, '\D', '', 'g')::bigint;
    v_busca := null;
  end if;
  return v_f || jsonb_build_object('aba', v_aba, 'dias', v_dias::int, 'exibir', v_exibir, 'busca', v_busca, 'protocolo', v_protocolo);
end;
$$;

-- Há foto que a equipe vê como do relato: relato não oculto, de conta não excluída (D9).
create function app.admin_tem_foto(p_problema uuid) returns boolean
language sql stable
as $$
  select exists (select 1 from public.relatos r join public.perfis pf on pf.id = r.usuario_id
                  where r.problema_id = p_problema and r.foto_path is not null and not r.oculto and not pf.excluido)
$$;

-- ===== a lista em ordem =====
-- p vem de app.admin_lista_filtros. Traz o recorte inteiro, com todos os filtros menos a aba (as contagens
-- das abas saem daqui); posicao é o lugar na aba pedida, nula para quem está fora dela. A lista e as vizinhas
-- leem esta função: a ordem é uma só. Empate sempre por protocolo decrescente; sem bairro, no fim.
-- Duração: do início do ciclo atual (como dias_conserto) até resolver, recusar ou expirar; senão, até agora.
-- A ordem usa os segundos: em minutos inteiros, duas abertas empatam ou não conforme a hora da leitura e
-- trocam de lugar entre uma página e outra. duracao_min é só para mostrar e para o filtro de dias.
-- Categoria segue a ordem alfabética, como em admin_painel_ultimas, e situação, a das abas.
create function app.admin_lista_ordenada(p jsonb, p_membro uuid, p_ordem text, p_dir int)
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

create function app.exigir_ordem_lista(p_ordem text, p_dir int) returns void
language plpgsql immutable
set search_path = public, app, extensions, pg_temp
as $$
begin
  if p_ordem is null or p_ordem not in ('categoria', 'local', 'registro', 'duracao', 'apoios', 'situacao')
     or p_dir is null or p_dir not in (-1, 1) then
    raise exception 'parametros_invalidos';
  end if;
end;
$$;

-- abas conta com todos os filtros menos a própria aba; total é o da aba pedida. apoios = pessoas com conta
-- válida que marcaram "Eu também vi" (a mesma conta do app).
create function public.admin_ocorrencias_listar(p_filtros jsonb, p_ordem text, p_dir int, p_pagina int, p_tamanho int) returns jsonb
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

-- Anterior e próxima na mesma ordem da lista, através das páginas. Quem não está no filtro (nem na aba)
-- volta com fora_do_filtro, sem posição nem vizinhas.
create function public.admin_ocorrencia_vizinhas(p_filtros jsonb, p_ordem text, p_dir int, p_problema uuid) returns jsonb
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

-- ===== ficha =====
create function app.admin_nota_json(p_nota app.admin_notas) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select jsonb_build_object('autor_nome', (select e.nome from app.admin_equipe e where e.id = p_nota.autor),
                            'criado_em', p_nota.criado_em, 'texto', p_nota.texto)
$$;

-- Cada abertura grava uma consulta (D22), por isso não é stable. Relato de conta excluída sai sem número
-- interno e sem foto (D9). As decisões vêm da auditoria só com estes campos: o contexto, onde fica a cópia
-- do texto das notas, só se lê pela própria auditoria.
create function public.admin_ocorrencia_ficha(p_problema uuid) returns jsonb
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

-- ===== escritas =====
-- A operação guarda só o id da nota: repetir devolve a mesma nota, e outro pedido com a mesma operação é
-- recusado. A cópia do texto fica no contexto da auditoria.
create function public.admin_nota_adicionar(p_problema uuid, p_texto text, p_operacao uuid) returns jsonb
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_texto text := regexp_replace(p_texto, '^\s+|\s+$', '', 'g');
  v_op jsonb;
  v_nota app.admin_notas;
  v_protocolo bigint;
begin
  perform app.exigir_permissao('lista', 'w');
  v_op := app.operacao_anterior(p_operacao, 'nota');
  if v_op is not null then
    select * into v_nota from app.admin_notas n where n.id = (v_op->>'nota_id')::bigint;
    if v_nota.problema_id is distinct from p_problema or v_nota.texto is distinct from v_texto then
      raise exception 'operacao_reutilizada';
    end if;
    return app.admin_nota_json(v_nota);
  end if;
  if v_texto is null or char_length(v_texto) not between 1 and 600 then
    raise exception 'nota_invalida';
  end if;
  select pr.protocolo into v_protocolo from public.problemas pr where pr.id = p_problema;
  if not found then
    raise exception 'nao_encontrado';
  end if;
  insert into app.admin_notas (problema_id, autor, texto) values (p_problema, (app.membro_atual()).id, v_texto) returning * into v_nota;
  perform app.auditar(p_operacao, 'nota', 'lista', 'problema', p_problema::text, v_protocolo, null, null, null,
                      jsonb_build_object('origem', 'painel', 'rotulo', 'Nota registrada', 'texto', v_texto));
  perform app.operacao_concluir(p_operacao, 'nota', jsonb_build_object('nota_id', v_nota.id));
  return app.admin_nota_json(v_nota);
end;
$$;

-- Idempotente pelo estado: pedir o que já está assim não muda nada e não grava auditoria.
create function public.admin_acompanhar(p_problema uuid, p_ligado boolean, p_operacao uuid) returns jsonb
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_membro uuid;
  v_op jsonb;
  v_protocolo bigint;
begin
  perform app.exigir_permissao('lista', 'w');
  if p_ligado is null then
    raise exception 'parametros_invalidos';
  end if;
  v_op := app.operacao_anterior(p_operacao, 'acompanhamento');
  if v_op is not null then
    if v_op <> jsonb_build_object('problema_id', p_problema, 'acompanhando', p_ligado) then
      raise exception 'operacao_reutilizada';
    end if;
    return jsonb_build_object('acompanhando', p_ligado);
  end if;
  select pr.protocolo into v_protocolo from public.problemas pr where pr.id = p_problema;
  if not found then
    raise exception 'nao_encontrado';
  end if;
  v_membro := (app.membro_atual()).id;
  if p_ligado then
    insert into app.admin_acompanhamentos (membro_id, problema_id) values (v_membro, p_problema) on conflict do nothing;
  else
    delete from app.admin_acompanhamentos a where a.membro_id = v_membro and a.problema_id = p_problema;
  end if;
  if found then
    perform app.auditar(p_operacao, 'acompanhamento', 'lista', 'problema', p_problema::text, v_protocolo,
                        jsonb_build_object('acompanhando', not p_ligado), jsonb_build_object('acompanhando', p_ligado), null,
                        jsonb_build_object('origem', 'painel', 'rotulo',
                          case when p_ligado then 'Iniciou o acompanhamento' else 'Encerrou o acompanhamento' end));
  end if;
  perform app.operacao_concluir(p_operacao, 'acompanhamento', jsonb_build_object('problema_id', p_problema, 'acompanhando', p_ligado));
  return jsonb_build_object('acompanhando', p_ligado);
end;
$$;

revoke all on function app.admin_lista_filtros(jsonb), app.admin_tem_foto(uuid), app.admin_lista_ordenada(jsonb, uuid, text, int),
  app.exigir_ordem_lista(text, int), app.admin_nota_json(app.admin_notas) from public, anon, authenticated;
revoke all on function public.admin_ocorrencias_listar(jsonb, text, int, int, int),
  public.admin_ocorrencia_vizinhas(jsonb, text, int, uuid), public.admin_ocorrencia_ficha(uuid),
  public.admin_nota_adicionar(uuid, text, uuid), public.admin_acompanhar(uuid, boolean, uuid) from public, anon;
grant execute on function public.admin_ocorrencias_listar(jsonb, text, int, int, int),
  public.admin_ocorrencia_vizinhas(jsonb, text, int, uuid), public.admin_ocorrencia_ficha(uuid),
  public.admin_nota_adicionar(uuid, text, uuid), public.admin_acompanhar(uuid, boolean, uuid) to authenticated;
