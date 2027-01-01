-- Painel administrativo (lote 10): a ficha por cima do histórico (tela K). Duas leituras, só do dono: a sequência das
-- aprovações e recusas que têm ficha, com os mesmos filtros da listagem, e a ficha de uma delas, com a decisão como foi
-- gravada. "Tem ficha": a decisão é sobre uma ocorrência (objeto_tipo 'problema') que ainda existe, pelo id gravado. O
-- protocolo, o lugar e o texto nunca servem para achar outra.
-- Reversão: supabase/reversao/20261222001000_admin_auditoria_fichas.sql.

-- ===== o recorte dos filtros, um só para a listagem e a sequência =====
-- Os filtros estão descritos em 20261222000220. p_entre, se vier, deixa só essas ações, além do filtro de ação da pessoa.
create function app.auditoria_recorte(p_filtros jsonb, p_entre text[] default null)
returns table (id bigint, criado_em timestamptz, dia text)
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
  v_ator_conta uuid;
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
    select e.usuario_id into v_ator_conta from app.admin_equipe e where e.id = v_ator_id;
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
          or (v_ator_id is not null and (a.ator = v_ator_id or a.ator = v_ator_conta)))
     and (v_acoes is null or a.acao = any (v_acoes))
     and (p_entre is null or a.acao = any (p_entre))
     and (v_busca is null
          or (v_proto is not null and a.protocolo = v_proto)
          or (v_conta is not null and a.objeto_tipo = 'conta' and starts_with(lower(a.objeto_id), v_conta))
          or (v_proto is null and v_conta is null
              and (strpos(app.sem_acento(coalesce(a.motivo, '')), v_busca) > 0
                   or strpos(app.sem_acento(coalesce(a.objeto_id, '')), v_busca) > 0
                   or strpos(app.sem_acento(coalesce(a.contexto->>'alvo', '')), v_busca) > 0
                   or strpos(app.sem_acento(coalesce(a.contexto->>'rotulo', '')), v_busca) > 0
                   or strpos(lower(coalesce(app.protocolo_texto(a.protocolo), '')), v_busca) > 0)));
end;
$$;

-- Igual à de 20261222000220, com o recorte na função acima.
create or replace function public.admin_auditoria_listar(p_filtros jsonb, p_pagina int, p_tamanho int default 10) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_pagina int := coalesce(p_pagina, 1);
  v_tamanho int := coalesce(p_tamanho, 10);
  v_total int;
  v_itens jsonb;
  v_dias jsonb;
begin
  perform app.exigir_proprietario();
  if v_pagina < 1 or v_tamanho not between 1 and 100 then
    raise exception 'parametros_invalidos';
  end if;

  with recorte as materialized (
    select r.id, r.criado_em, r.dia from app.auditoria_recorte(p_filtros) r
  ),
  pagina as (
    select r.id, r.dia from recorte r
     order by r.criado_em desc, r.id desc
     offset (v_pagina - 1) * v_tamanho limit v_tamanho
  )
  select (select count(*)::int from recorte),
         (select coalesce(jsonb_agg(jsonb_build_object(
                    'id', a.id, 'criado_em', a.criado_em, 'dia', p.dia,
                    'ator', a.ator, 'ator_nome', a.ator_nome, 'acao', a.acao, 'area', a.area, 'fase', a.fase,
                    'objeto_tipo', a.objeto_tipo, 'objeto_id', a.objeto_id, 'protocolo', a.protocolo,
                    'protocolo_texto', app.protocolo_texto(a.protocolo), 'motivo', a.motivo,
                    'rotulo', a.contexto->>'rotulo', 'alvo', a.contexto->>'alvo', 'operacao_id', a.operacao_id)
                    order by a.criado_em desc, a.id desc), '[]'::jsonb)
            from pagina p join app.admin_auditoria a on a.id = p.id),
         (select coalesce(jsonb_agg(jsonb_build_object('dia', d.dia, 'total', d.total) order by d.dia desc), '[]'::jsonb)
            from (select r.dia, count(*)::int as total from recorte r
                   where r.dia in (select p.dia from pagina p)
                   group by r.dia) d)
    into v_total, v_itens, v_dias;

  return jsonb_build_object('itens', v_itens, 'total', v_total, 'dias', v_dias);
end;
$$;

-- ===== a sequência das decisões com ficha (só o dono) =====
-- [{auditoria_id, protocolo, problema_id}], na ordem da listagem e sem páginas. Filtro de ação sem aprovação nem recusa: [].
create function public.admin_auditoria_decisoes(p_filtros jsonb) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  perform app.exigir_proprietario();
  return (
    select coalesce(jsonb_agg(jsonb_build_object('auditoria_id', r.id, 'protocolo', pr.protocolo, 'problema_id', pr.id)
                              order by r.criado_em desc, r.id desc), '[]'::jsonb)
      from app.auditoria_recorte(p_filtros, array['aprovacao', 'recusa']) r
      join app.admin_auditoria a on a.id = r.id and a.objeto_tipo = 'problema'
      join public.problemas pr on pr.id = app.uuid_ou_nulo(a.objeto_id));
end;
$$;

-- ===== a ficha de uma decisão (dono e lista R) =====
-- {decisao, ficha} ou {decisao, indisponivel}. A decisão é a linha gravada, e não a situação de hoje. A ficha é a de
-- admin_ocorrencia_ficha, que já registra a consulta (D22), sem o bloco moderacao: por aqui não se decide de novo. Sem
-- ficha, nada é registrado.
create function public.admin_auditoria_ficha(p_auditoria bigint) returns jsonb
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_a app.admin_auditoria;
  v_problema uuid;
  v jsonb;
begin
  perform app.exigir_proprietario();
  select * into v_a from app.admin_auditoria a where a.id = p_auditoria;
  if not found then
    raise exception 'nao_encontrado';
  end if;
  if v_a.acao not in ('aprovacao', 'recusa') then
    raise exception 'nao_e_decisao';
  end if;
  v := jsonb_build_object('decisao', jsonb_build_object(
    'auditoria_id', v_a.id, 'acao', v_a.acao, 'rotulo', v_a.contexto->>'rotulo', 'ator', v_a.ator, 'ator_nome', v_a.ator_nome,
    'em', v_a.criado_em, 'motivo', v_a.motivo, 'antes', v_a.antes, 'depois', v_a.depois));
  -- o dono sempre tem lista R; a resposta existe para o dia em que isso mudar
  if not app.membro_tem('lista', 'r') then
    return v || '{"indisponivel":"sem_permissao"}';
  end if;
  select pr.id into v_problema from public.problemas pr where v_a.objeto_tipo = 'problema' and pr.id = app.uuid_ou_nulo(v_a.objeto_id);
  if not found then
    return v || '{"indisponivel":"sem_protocolo"}';
  end if;
  return v || jsonb_build_object('ficha', public.admin_ocorrencia_ficha(v_problema) - 'moderacao');
end;
$$;

-- ===== grants =====
revoke all on function app.auditoria_recorte(jsonb, text[]) from public, anon, authenticated;
revoke all on function public.admin_auditoria_decisoes(jsonb), public.admin_auditoria_ficha(bigint) from public, anon;
grant execute on function public.admin_auditoria_decisoes(jsonb), public.admin_auditoria_ficha(bigint) to authenticated;
