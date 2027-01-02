-- Reversão de migrations/20261222000550_admin_busca_protocolo.sql (não é migração: roda à mão ou por
-- scripts/admin-v1/reversao.mjs, só na pilha descartável). A busca por protocolo volta a seguir o período. Nenhum dado muda.

create or replace function app.admin_lista_filtros(p jsonb) returns jsonb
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
