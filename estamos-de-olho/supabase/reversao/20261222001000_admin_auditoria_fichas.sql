-- Reversão de migrations/20261222001000_admin_auditoria_fichas.sql (não é migração: roda à mão ou por
-- scripts/admin-v1/reversao.mjs, só na pilha descartável). Nenhum dado muda. A listagem volta a ter o recorte no próprio corpo, e ela e o
-- detalhe voltam a mostrar o id de conta excluída. A consulta volta a aceitar qualquer texto de até 100 letras como objeto.

drop function public.admin_auditoria_ficha(bigint);
drop function public.admin_auditoria_decisoes(jsonb);

create or replace function public.admin_auditoria_listar(p_filtros jsonb, p_pagina int, p_tamanho int default 10) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_f jsonb := coalesce(p_filtros, '{}'::jsonb);
  v_pagina int := coalesce(p_pagina, 1);
  v_tamanho int := coalesce(p_tamanho, 10);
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
  v_total int;
  v_itens jsonb;
  v_dias jsonb;
begin
  perform app.exigir_proprietario();
  if jsonb_typeof(v_f) <> 'object' or v_pagina < 1 or v_tamanho not between 1 and 100 then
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

  with recorte as materialized (
    select a.id, a.criado_em, to_char(a.criado_em at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as dia
      from app.admin_auditoria a
     where (v_ini is null or a.criado_em >= v_ini)
       and (v_fim is null or a.criado_em < v_fim)
       and (v_ator is null
            or (v_ator = 'sistema' and a.ator is null)
            or (v_ator_id is not null and (a.ator = v_ator_id or a.ator = v_ator_conta)))
       and (v_acoes is null or a.acao = any (v_acoes))
       and (v_busca is null
            or (v_proto is not null and a.protocolo = v_proto)
            or (v_conta is not null and a.objeto_tipo = 'conta' and starts_with(lower(a.objeto_id), v_conta))
            or (v_proto is null and v_conta is null
                and (strpos(app.sem_acento(coalesce(a.motivo, '')), v_busca) > 0
                     or strpos(app.sem_acento(coalesce(a.objeto_id, '')), v_busca) > 0
                     or strpos(app.sem_acento(coalesce(a.contexto->>'alvo', '')), v_busca) > 0
                     or strpos(app.sem_acento(coalesce(a.contexto->>'rotulo', '')), v_busca) > 0
                     or strpos(lower(coalesce(app.protocolo_texto(a.protocolo), '')), v_busca) > 0)))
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

create or replace function public.admin_auditoria_item(p_id bigint) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v jsonb;
begin
  perform app.exigir_proprietario();
  select jsonb_build_object(
           'id', a.id, 'criado_em', a.criado_em,
           'dia', to_char(a.criado_em at time zone 'America/Sao_Paulo', 'YYYY-MM-DD'),
           'operacao_id', a.operacao_id, 'ator', a.ator, 'ator_nome', a.ator_nome, 'acao', a.acao, 'area', a.area,
           'objeto_tipo', a.objeto_tipo, 'objeto_id', a.objeto_id, 'protocolo', a.protocolo,
           'protocolo_texto', app.protocolo_texto(a.protocolo), 'antes', a.antes, 'depois', a.depois,
           'motivo', a.motivo, 'contexto', a.contexto, 'fase', a.fase)
    into v
    from app.admin_auditoria a
   where a.id = p_id;
  if v is null then
    raise exception 'nao_encontrado';
  end if;
  return v;
end;
$$;

create or replace function public.admin_registrar_acesso(p_area text, p_objeto_tipo text, p_objeto_id text) returns void
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_protocolo bigint;
begin
  if p_area in ('equipe', 'auditoria') then
    perform app.exigir_proprietario();
  else
    perform app.exigir_permissao(p_area, 'r');
  end if;
  if (p_objeto_tipo is not null and p_objeto_tipo !~ '^[a-z_]{1,40}$')
     or char_length(p_objeto_id) > 100 then
    raise exception 'parametros_invalidos';
  end if;
  if p_objeto_tipo = 'problema' and p_objeto_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select pr.protocolo into v_protocolo from public.problemas pr where pr.id = p_objeto_id::uuid;
  end if;
  perform app.auditar(null, 'consulta', p_area, p_objeto_tipo, p_objeto_id, v_protocolo, null, null, null,
                      jsonb_build_object('origem', 'painel'));
end;
$$;

drop function app.auditoria_recorte(jsonb, text[]);
drop function app.auditoria_conta_excluida(app.admin_auditoria);
