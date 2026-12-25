-- Painel administrativo (lote 05, parte C3): na lista de ocorrências, a busca por um protocolo exato acha a ocorrência
-- de qualquer data (aprovado pelo proprietário em 24/12/2026). Sem protocolo, tudo continua como estava, também o limite de um ano.
-- Quando ela está fora do período escolhido, o período do pedido passa a ser o dia do registro dela, e o escolhido fica em
-- periodo_escolhido (o que a auditoria da exportação guarda). Lista, contagens das abas, vizinhas e exportação leem estes filtros.
-- Bairro, categoria, situação, dias sem resolução e "Exibir" continuam valendo.
-- Reversão: supabase/reversao/20261222000550_admin_busca_protocolo.sql.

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
  v_dia date;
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
    select (pr.criado_em at time zone 'America/Sao_Paulo')::date into v_dia from public.problemas pr where pr.protocolo = v_protocolo;
    if v_dia not between (v_f->>'de')::date and (v_f->>'ate')::date then
      v_f := v_f || jsonb_build_object('de', v_dia, 'ate', v_dia, 'periodo_escolhido', jsonb_build_object('de', v_f->'de', 'ate', v_f->'ate'));
    end if;
  end if;
  return v_f || jsonb_build_object('aba', v_aba, 'dias', v_dias::int, 'exibir', v_exibir, 'busca', v_busca, 'protocolo', v_protocolo);
end;
$$;
