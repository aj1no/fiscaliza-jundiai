-- Painel administrativo (lote 05): as decisões motivadas (D13, D14). Cada uma age só no próprio objeto (ocorrência,
-- relato ou conta), exige motivo, confere o estado que a tela mostrava e grava a auditoria na mesma transação.
-- O efeito é o corpo que já valia, agora em app.*_interna, sem portão; as funções antigas viram envoltórios com o
-- mesmo contrato e a mesma auditoria de antes.
-- Reversão: supabase/reversao/20261222000510_admin_decisoes.sql.

-- 'decisao_equipe': o sinal que app.colocar_em_observacao grava quando é uma pessoa que decide.
alter table public.sinais_suspeita drop constraint sinais_suspeita_regra_check;
alter table public.sinais_suspeita add constraint sinais_suspeita_regra_check
  check (regra in ('rajada', 'confirmacao_em_massa', 'grupinho', 'contas_em_sequencia', 'problema_falso', 'decisao_equipe'));

-- ===== o efeito, sem portão nem auditoria =====
CREATE FUNCTION app.liberar_interna(p_usuario uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'public', 'app', 'extensions', 'pg_temp'
AS $function$
declare
  v_em boolean;
  v_problemas uuid[];
  v_problema uuid;
  v_pr public.problemas%rowtype;
  v_mudou int := 0;
begin
  select pf.em_observacao into v_em from public.perfis pf where pf.id = p_usuario;
  if not found then
    raise exception 'nao_encontrado';
  end if;
  if not v_em then
    raise exception 'nao_em_observacao';
  end if;

  -- problemas primeiro (por id), depois a conta; a mesma lista é usada depois
  select coalesce(array_agg(t order by t), '{}') into v_problemas from app.problemas_tocados(p_usuario) t;
  foreach v_problema in array v_problemas loop
    perform 1 from public.problemas pr where pr.id = v_problema for update;
  end loop;

  update public.perfis set em_observacao = false, liberada_em = app.agora()
   where id = p_usuario and em_observacao;
  if not found then
    raise exception 'nao_em_observacao';
  end if;

  foreach v_problema in array v_problemas loop
    select * into v_pr from public.problemas pr where pr.id = v_problema;
    if v_pr.status = 'pendente' and app.cfg('validacao_sorteio') = 0
       and app.relatores_validos(v_pr.id, v_pr.ciclo_atual) >= app.cfg('relatos_para_publicar') then
      if app.tentar_publicar(v_pr.id) then
        v_mudou := v_mudou + 1;
      end if;
    elsif v_pr.status = 'pendente' and app.cfg('validacao_sorteio') <> 0 then
      -- com o sorteio, relatos não publicam: as respostas sorteadas dela voltam a contar
      perform app.avaliar_pendente(v_pr.id);
      if (select pr.status from public.problemas pr where pr.id = v_pr.id) <> 'pendente' then
        v_mudou := v_mudou + 1;
      end if;
    elsif v_pr.status = 'aberto'
          and app.confirmacoes_validas(v_pr.id, v_pr.ciclo_atual) >= app.cfg('confirmacoes_para_resolver') then
      if app.tentar_resolver(v_pr.id) then
        v_mudou := v_mudou + 1;
      end if;
    end if;
  end loop;
  return v_mudou;
end;
$function$;

CREATE FUNCTION app.decidir_analise_interna(p_problema uuid, p_aprovar boolean)
 RETURNS status_problema
 LANGUAGE plpgsql
 SET search_path TO 'public', 'app', 'extensions', 'pg_temp'
AS $function$
declare
  v_pr public.problemas%rowtype;
begin
  select * into v_pr from public.problemas pr where pr.id = p_problema for update;
  if v_pr.id is null then
    raise exception 'nao_encontrado';
  end if;
  if not v_pr.em_analise then
    raise exception 'nao_em_analise';
  end if;
  if v_pr.analise_motivo = 'verificacao' then
    raise exception 'motivo_invalido';
  end if;

  update public.problemas
     set em_analise = false, analise_motivo = null,
         analise_recusada_em = case when p_aprovar then analise_recusada_em else app.agora() end
   where id = p_problema;

  if p_aprovar then
    if v_pr.analise_motivo = 'publicacao' then
      if app.cfg('validacao_sorteio') <> 0 then
        if v_pr.status = 'pendente'
           and app.relatores_validos(v_pr.id, v_pr.ciclo_atual) >= 1
           and app.sorteadas(v_pr.id, v_pr.ciclo_atual, 'sim') >= app.cfg('confirmacoes_sorteadas_publicar') then
          perform app.publicar(v_pr.id);
          update public.problemas
             set publicado_sorteio_limiar = app.cfg('confirmacoes_sorteadas_publicar')::int,
                 publicado_sorteio_admin = true
           where id = v_pr.id;
          perform app.pontuar_sorteadas(v_pr.id, 'sim');
        end if;
      elsif v_pr.status = 'pendente'
            and app.relatores_validos(v_pr.id, v_pr.ciclo_atual) >= app.cfg('relatos_para_publicar') then
        perform app.publicar(v_pr.id);
      end if;
    elsif v_pr.status = 'aberto'
          and app.confirmacoes_validas(v_pr.id, v_pr.ciclo_atual) >= app.cfg('confirmacoes_para_resolver') then
      perform app.resolver(v_pr.id);
    end if;
  end if;

  return (select pr.status from public.problemas pr where pr.id = p_problema);
end;
$function$;

CREATE FUNCTION app.decidir_verificacao_interna(p_problema uuid, p_decisao text)
 RETURNS status_problema
 LANGUAGE plpgsql
 SET search_path TO 'public', 'app', 'extensions', 'pg_temp'
AS $function$
declare
  v_pr public.problemas%rowtype;
begin
  select * into v_pr from public.problemas pr where pr.id = p_problema for update;
  if v_pr.id is null then
    raise exception 'nao_encontrado';
  end if;
  if not v_pr.em_analise or v_pr.analise_motivo is distinct from 'verificacao' or v_pr.status <> 'aberto' then
    raise exception 'nao_em_analise';
  end if;
  if p_decisao is null or p_decisao not in ('continua', 'resolvido', 'falso') then
    raise exception 'decisao_invalida';
  end if;

  update public.problemas set em_analise = false, analise_motivo = null where id = p_problema;

  if p_decisao = 'continua' then
    perform app.pontuar_continua(p_problema, 'sim');
    update public.problemas set verificacao_zerada_em = app.agora() where id = p_problema;
  elsif p_decisao = 'resolvido' then
    perform app.resolver(p_problema);
    update public.ciclos set resolvido_verificacao = true
     where problema_id = p_problema and numero = v_pr.ciclo_atual;
    perform app.pontuar_continua(p_problema, 'nao');
  else
    update public.problemas set status = 'expirado' where id = p_problema;
    update public.ciclos set fim = app.agora()
     where problema_id = p_problema and numero = v_pr.ciclo_atual;
    insert into public.eventos (problema_id, ciclo, tipo, criado_em)
    values (p_problema, v_pr.ciclo_atual, 'expirado', app.agora());
    perform app.pontuar_continua(p_problema, 'nao');
    -- só o ciclo julgado: os pontos de ciclos anteriores (legítimos) ficam; pioneiro e
    -- confirmacao_sorteada só existem no ciclo 1 e saem só quando o ciclo 1 é o falso
    delete from public.pontos_lancamentos
     where problema_id = p_problema and ciclo = v_pr.ciclo_atual
       and tipo in ('relato', 'pioneiro', 'confirmacao_sorteada');
    insert into public.sinais_suspeita (usuario_id, regra, detalhe, criado_em)
    select x.usuario_id, 'problema_falso', jsonb_build_object('problema', p_problema), app.agora()
      from (select r.usuario_id from public.relatos r
             where r.problema_id = p_problema and r.ciclo = v_pr.ciclo_atual
            union
            select s.usuario_id from public.sorteios s
             where s.problema_id = p_problema and s.ciclo = v_pr.ciclo_atual
               and s.sorteada and s.resposta = 'sim') x
     order by x.usuario_id;
  end if;

  return (select pr.status from public.problemas pr where pr.id = p_problema);
end;
$function$;

CREATE FUNCTION app.decidir_denuncia_interna(p_relato_id uuid, p_decisao text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'app', 'extensions', 'pg_temp'
AS $function$
declare
  v_uid uuid;
  v_decisao text;
begin
  v_uid := auth.uid();
  if p_decisao is null or p_decisao not in ('ocultar', 'dispensar') then
    raise exception 'parametros_invalidos';
  end if;
  v_decisao := case p_decisao when 'ocultar' then 'ocultado' else 'dispensado' end;
  -- trava o relato: duas decisões simultâneas sobre ele não passam juntas pela checagem abaixo
  perform 1 from public.relatos where id = p_relato_id for update;
  if not exists (select 1 from public.denuncias d where d.relato_id = p_relato_id and d.decisao is null) then
    raise exception 'nao_encontrado';
  end if;
  if p_decisao = 'ocultar' then
    update public.relatos set oculto = true where id = p_relato_id;
  end if;
  update public.denuncias
     set decisao = v_decisao, decidido_em = app.agora(), decidido_por = v_uid
   where relato_id = p_relato_id and decisao is null;
end;
$function$;

-- ===== funções antigas: envoltórios =====
CREATE OR REPLACE FUNCTION public.admin_liberar(p_usuario uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app', 'extensions', 'pg_temp'
AS $function$
declare
  v_mudou int;
begin
  perform app.exigir_permissao('moderacao', 'w');
  v_mudou := app.liberar_interna(p_usuario);
  perform app.auditar(gen_random_uuid(), 'decisao', 'moderacao', 'conta', p_usuario::text, null,
                      jsonb_build_object('em_observacao', true),
                      jsonb_build_object('em_observacao', false, 'problemas_mudaram', v_mudou), p_motivo => null,
                      p_contexto => jsonb_build_object('origem', 'funcao_antiga', 'funcao', 'admin_liberar', 'rotulo', 'Conta liberada da observação'));
  return v_mudou;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_decidir_analise(p_problema uuid, p_aprovar boolean)
 RETURNS status_problema
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app', 'extensions', 'pg_temp'
AS $function$
declare
  v_pr public.problemas%rowtype;
begin
  perform app.exigir_permissao('moderacao', 'w');
  select * into v_pr from public.problemas pr where pr.id = p_problema for update;
  perform app.decidir_analise_interna(p_problema, p_aprovar);
  perform app.auditar(gen_random_uuid(), case when p_aprovar then 'aprovacao' else 'recusa' end, 'moderacao',
                      'problema', p_problema::text, v_pr.protocolo,
                      jsonb_build_object('status', v_pr.status, 'em_analise', true, 'analise_motivo', v_pr.analise_motivo),
                      jsonb_build_object('status', (select pr.status from public.problemas pr where pr.id = p_problema),
                                         'em_analise', false, 'aprovar', p_aprovar), p_motivo => null,
                      p_contexto => jsonb_build_object('origem', 'funcao_antiga', 'funcao', 'admin_decidir_analise', 'rotulo', case when p_aprovar then 'Análise aprovada' else 'Análise recusada' end));
  return (select pr.status from public.problemas pr where pr.id = p_problema);
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_decidir_verificacao(p_problema uuid, p_decisao text)
 RETURNS status_problema
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app', 'extensions', 'pg_temp'
AS $function$
declare
  v_pr public.problemas%rowtype;
begin
  perform app.exigir_permissao('moderacao', 'w');
  select * into v_pr from public.problemas pr where pr.id = p_problema for update;
  perform app.decidir_verificacao_interna(p_problema, p_decisao);
  perform app.auditar(gen_random_uuid(), 'decisao', 'moderacao', 'problema', p_problema::text, v_pr.protocolo,
                      jsonb_build_object('status', v_pr.status, 'em_analise', true, 'analise_motivo', 'verificacao'),
                      jsonb_build_object('status', (select pr.status from public.problemas pr where pr.id = p_problema),
                                         'em_analise', false, 'decisao', p_decisao), p_motivo => null,
                      p_contexto => jsonb_build_object('origem', 'funcao_antiga', 'funcao', 'admin_decidir_verificacao', 'rotulo', 'Verificação decidida'));
  return (select pr.status from public.problemas pr where pr.id = p_problema);
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_decidir_denuncia(p_relato_id uuid, p_decisao text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app', 'extensions', 'pg_temp'
AS $function$
declare
  v_decisao text := case p_decisao when 'ocultar' then 'ocultado' else 'dispensado' end;
begin
  perform app.exigir_permissao('moderacao', 'w');
  perform app.decidir_denuncia_interna(p_relato_id, p_decisao);
  perform app.auditar(gen_random_uuid(), 'decisao', 'moderacao', 'relato', p_relato_id::text,
                      (select pr.protocolo from public.relatos r join public.problemas pr on pr.id = r.problema_id
                        where r.id = p_relato_id),
                      null, jsonb_build_object('decisao', v_decisao, 'oculto', p_decisao = 'ocultar'), p_motivo => null,
                      p_contexto => jsonb_build_object('origem', 'funcao_antiga', 'funcao', 'admin_decidir_denuncia', 'rotulo', case when p_decisao = 'ocultar' then 'Denúncia: relato ocultado' else 'Denúncia dispensada' end));
end;
$function$;

-- ===== apoio =====
create function app.exigir_motivo(p_motivo text) returns text
language plpgsql immutable
set search_path = public, app, extensions, pg_temp
as $$
declare
  v text := regexp_replace(p_motivo, '^\s+|\s+$', '', 'g');
begin
  if v is null or char_length(v) not between 1 and 500 then
    raise exception 'motivo_obrigatorio';
  end if;
  return v;
end;
$$;

-- O resultado guardado de uma decisão repetida, ou nulo se ela é nova. Outro pedido com a mesma operação, ou a
-- operação de outra pessoa: operacao_reutilizada. Só o md5 do pedido fica guardado, nunca o motivo.
create function app.decisao_repetida(p_operacao uuid, p_acao text, p_pedido jsonb) returns jsonb
language plpgsql
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_op jsonb := app.operacao_anterior(p_operacao, p_acao);
begin
  if v_op is null then
    return null;
  end if;
  if v_op->>'pedido' is distinct from md5(p_pedido::text) then
    raise exception 'operacao_reutilizada';
  end if;
  return v_op->'resultado';
end;
$$;

-- ===== ocorrência =====
create function public.admin_decidir_problema(p_problema uuid, p_motivo_fila text, p_decisao text, p_motivo text, p_estado_esperado jsonb, p_operacao uuid) returns jsonb
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_motivo text;
  v_pedido jsonb;
  v_res jsonb;
  v_pr public.problemas;
  v_dep public.problemas;
  v_estado jsonb;
  v_antes jsonb;
  v_depois jsonb;
  v_sit_antes text;
  v_sit_depois text;
  v_mudou boolean;
  v_rotulo text;
begin
  perform app.exigir_permissao('moderacao', 'w');
  v_motivo := app.exigir_motivo(p_motivo);
  v_pedido := jsonb_build_object('problema', p_problema, 'motivo_fila', p_motivo_fila, 'decisao', p_decisao, 'motivo', v_motivo, 'estado', p_estado_esperado);
  v_res := app.decisao_repetida(p_operacao, 'decisao_problema', v_pedido);
  if v_res is not null then
    return v_res;
  end if;
  if (p_motivo_fila in ('publicacao', 'resolucao') and p_decisao in ('aprovar', 'recusar')) is not true
     and (p_motivo_fila = 'verificacao' and p_decisao in ('continua', 'resolvido', 'falso')) is not true then
    raise exception 'decisao_invalida';
  end if;
  if jsonb_typeof(p_estado_esperado) is distinct from 'object' then
    raise exception 'parametros_invalidos';
  end if;

  -- a trava vem antes de ler o estado: a segunda decisão simultânea espera e lê o que a primeira deixou
  select * into v_pr from public.problemas pr where pr.id = p_problema for update;
  if not found then
    raise exception 'nao_encontrado';
  end if;
  v_estado := app.problema_estado(v_pr);
  if exists (select 1 from jsonb_object_keys(v_estado) k where not p_estado_esperado ? k) then
    raise exception 'parametros_invalidos';
  end if;
  if exists (select 1 from jsonb_each(v_estado) e where e.value is distinct from p_estado_esperado->e.key) then
    raise exception 'estado_mudou';
  end if;
  v_antes := jsonb_build_object('status', v_pr.status, 'em_analise', v_pr.em_analise, 'analise_motivo', v_pr.analise_motivo, 'ciclo_atual', v_pr.ciclo_atual);
  if not app.em_analise_decidivel(v_pr) or v_pr.analise_motivo <> p_motivo_fila then
    raise exception 'nao_elegivel';
  end if;
  v_sit_antes := app.situacao_painel(v_pr);

  if p_motivo_fila = 'verificacao' then
    perform app.decidir_verificacao_interna(p_problema, p_decisao);
  else
    perform app.decidir_analise_interna(p_problema, p_decisao = 'aprovar');
  end if;

  select * into v_dep from public.problemas pr where pr.id = p_problema;
  v_mudou := v_dep.status <> v_pr.status;
  v_depois := jsonb_build_object('status', v_dep.status, 'em_analise', v_dep.em_analise, 'analise_motivo', v_dep.analise_motivo, 'ciclo_atual', v_dep.ciclo_atual);
  -- app.situacao_painel lê a linha de auditoria que ainda vai ser gravada. Num problema pendente, a recusa da publicação
  -- é Recusado por definição (D13), e a do conserto não é
  v_sit_depois := case when p_decisao = 'recusar' and v_dep.status = 'pendente'
                       then case p_motivo_fila when 'publicacao' then 'recusado' else 'validacao' end
                       else app.situacao_painel(v_dep) end;
  v_rotulo := case p_motivo_fila || ' ' || p_decisao
    when 'publicacao aprovar' then case when v_mudou then 'Publicação aprovada' else 'Publicação aprovada, sem atingir o mínimo' end
    when 'publicacao recusar' then 'Publicação recusada'
    when 'resolucao aprovar' then case when v_mudou then 'Conserto aprovado' else 'Conserto aprovado, sem atingir o mínimo' end
    when 'resolucao recusar' then 'Conserto recusado'
    when 'verificacao continua' then 'Verificação: continua aberto'
    when 'verificacao resolvido' then 'Verificação: resolvido pela equipe'
    when 'verificacao falso' then 'Verificação: marcado como falso' end;

  perform app.auditar(p_operacao, case p_decisao when 'aprovar' then 'aprovacao' when 'recusar' then 'recusa' else 'decisao' end, 'moderacao',
                      'problema', p_problema::text, v_pr.protocolo,
                      v_antes || jsonb_build_object('situacao', v_sit_antes),
                      v_depois || jsonb_build_object('situacao', v_sit_depois, 'decisao', p_decisao), v_motivo,
                      jsonb_build_object('origem', 'painel', 'rotulo', v_rotulo, 'tipo', 'validacao', 'causa', p_motivo_fila,
                                         'item', 'problema:' || p_problema || ':' || p_motivo_fila));
  v_res := jsonb_build_object('antes', v_antes, 'depois', v_depois, 'situacao_painel_antes', v_sit_antes, 'situacao_painel_depois', v_sit_depois,
                              'publicado', v_pr.status = 'pendente' and v_dep.status = 'aberto', 'resolvido', v_mudou and v_dep.status = 'resolvido');
  perform app.operacao_concluir(p_operacao, 'decisao_problema', jsonb_build_object('pedido', md5(v_pedido::text), 'resultado', v_res));
  return v_res;
end;
$$;

-- ===== relato =====
-- p_estado_esperado = {denuncias: [ids abertas]}, como vem no detalhe. Se chegou ou foi encerrada alguma, quem decidiu
-- não viu o conjunto de agora: estado_mudou.
create function public.admin_decidir_relato(p_relato uuid, p_decisao text, p_motivo text, p_estado_esperado jsonb, p_operacao uuid) returns jsonb
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_motivo text;
  v_pedido jsonb;
  v_res jsonb;
  v_problema uuid;
  v_oculto boolean;
  v_vistas uuid[];
  v_ids uuid[];
  v_abertas int;
begin
  perform app.exigir_permissao('moderacao', 'w');
  v_motivo := app.exigir_motivo(p_motivo);
  v_pedido := jsonb_build_object('relato', p_relato, 'decisao', p_decisao, 'motivo', v_motivo, 'estado', p_estado_esperado);
  v_res := app.decisao_repetida(p_operacao, 'decisao_relato', v_pedido);
  if v_res is not null then
    return v_res;
  end if;
  if p_decisao is null or p_decisao not in ('ocultar', 'dispensar') then
    raise exception 'decisao_invalida';
  end if;
  if jsonb_typeof(p_estado_esperado->'denuncias') is distinct from 'array' then
    raise exception 'parametros_invalidos';
  end if;
  select coalesce(array_agg(distinct app.uuid_ou_nulo(x) order by app.uuid_ou_nulo(x)), '{}') into v_vistas
    from jsonb_array_elements_text(p_estado_esperado->'denuncias') x;

  select r.problema_id, r.oculto into v_problema, v_oculto from public.relatos r where r.id = p_relato for update;
  if not found then
    raise exception 'nao_encontrado';
  end if;
  if not exists (select 1 from public.denuncias d where d.relato_id = p_relato) then
    raise exception 'nao_elegivel';
  end if;
  select coalesce(array_agg(d.id order by d.id), '{}') into v_ids from public.denuncias d where d.relato_id = p_relato and d.decisao is null;
  v_abertas := cardinality(v_ids);
  if v_abertas = 0 or v_oculto or v_ids <> v_vistas then
    raise exception 'estado_mudou';
  end if;

  perform app.decidir_denuncia_interna(p_relato, p_decisao);
  v_res := jsonb_build_object('relato_id', p_relato, 'problema_id', v_problema, 'decisao', case p_decisao when 'ocultar' then 'ocultado' else 'dispensado' end,
                              'oculto', p_decisao = 'ocultar', 'denuncias_encerradas', v_abertas);
  perform app.auditar(p_operacao, 'decisao', 'moderacao', 'relato', p_relato::text, (select pr.protocolo from public.problemas pr where pr.id = v_problema),
                      jsonb_build_object('oculto', false, 'denuncias_abertas', v_abertas),
                      jsonb_build_object('oculto', p_decisao = 'ocultar', 'denuncias_abertas', 0, 'decisao', v_res->>'decisao'), v_motivo,
                      jsonb_build_object('origem', 'painel', 'rotulo', case p_decisao when 'ocultar' then 'Denúncia: relato ocultado' else 'Denúncia dispensada' end,
                                         'tipo', 'denuncia', 'causa', 'denuncia', 'item', 'relato:' || p_relato));
  perform app.operacao_concluir(p_operacao, 'decisao_relato', jsonb_build_object('pedido', md5(v_pedido::text), 'resultado', v_res));
  return v_res;
end;
$$;

-- ===== conta =====
-- p_estado_esperado: app.conta_estado, como vem no detalhe. A mesma decisão tem outro efeito quando a conta está ou não
-- em observação, e nada do que foi decidido ou sinalizado depois da tela pode passar despercebido.
--   em observação: liberar = a de sempre, com a reavaliação automática das ocorrências; manter = só revisa os sinais;
--   fora dela:     liberar = só revisa os sinais escolhidos; manter = uma pessoa a coloca em observação, pela mesma
--                  função das regras automáticas (o que não vale para membro ativo da equipe).
-- p_sinais: os da decisão, como vêm em decisoes_permitidas[].sinais. Fora o "liberar" sem restrição, têm de ser todos
-- os pendentes: se chegou outro, quem decidiu não o viu (estado_mudou).
create function public.admin_decidir_conta(p_usuario uuid, p_decisao text, p_motivo text, p_sinais uuid[], p_estado_esperado jsonb, p_operacao uuid) returns jsonb
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_motivo text;
  v_pedido jsonb;
  v_res jsonb;
  v_sinais uuid[];
  v_pendentes uuid[];
  v_pf public.perfis;
  v_estado jsonb;
  v_problemas uuid[];
  v_problema uuid;
  v_situacoes jsonb;
  v_caso text;
  v_causa text;
  v_da_conta boolean;
  v_mudaram int := 0;
  v_rotulo text;
  v_efeito text;
begin
  perform app.exigir_permissao('moderacao', 'w');
  v_motivo := app.exigir_motivo(p_motivo);
  select coalesce(array_agg(distinct x order by x), '{}') into v_sinais from unnest(p_sinais) x where x is not null;
  v_pedido := jsonb_build_object('usuario', p_usuario, 'decisao', p_decisao, 'motivo', v_motivo, 'sinais', v_sinais, 'estado', p_estado_esperado);
  v_res := app.decisao_repetida(p_operacao, 'decisao_conta', v_pedido);
  if v_res is not null then
    return v_res;
  end if;
  if p_decisao is null or p_decisao not in ('liberar', 'manter') then
    raise exception 'decisao_invalida';
  end if;
  if jsonb_typeof(p_estado_esperado) is distinct from 'object' then
    raise exception 'parametros_invalidos';
  end if;

  -- a ordem de travas do resto do sistema: problemas por id, depois a conta
  select coalesce(array_agg(t order by t), '{}') into v_problemas from app.problemas_tocados(p_usuario) t;
  foreach v_problema in array v_problemas loop
    perform 1 from public.problemas pr where pr.id = v_problema for update;
  end loop;
  -- "no key": a varredura grava o sinal, que segura a chave desta linha, antes de pedir as ocorrências. Um "for update"
  -- esperaria por ela enquanto ela espera por nós
  select * into v_pf from public.perfis pf where pf.id = p_usuario for no key update;
  if not found or v_pf.excluido then
    raise exception 'nao_encontrado';
  end if;
  -- a conta entrou em outra ocorrência enquanto esperávamos: ela não está travada, e o efeito não a contaria
  if v_problemas is distinct from (select coalesce(array_agg(t order by t), '{}') from app.problemas_tocados(p_usuario) t) then
    raise exception 'estado_mudou';
  end if;
  v_estado := app.conta_estado(v_pf);
  if exists (select 1 from jsonb_object_keys(v_estado) k where not p_estado_esperado ? k) then
    raise exception 'parametros_invalidos';
  end if;
  if v_pf.banido or exists (select 1 from jsonb_each(v_estado) e where e.value is distinct from p_estado_esperado->e.key) then
    raise exception 'estado_mudou';
  end if;
  if exists (select 1 from unnest(v_sinais) x where not exists (select 1 from public.sinais_suspeita s where s.id = x and s.usuario_id = p_usuario)) then
    raise exception 'parametros_invalidos';
  end if;
  select coalesce(array_agg(s.sinal_id order by s.sinal_id), '{}') into v_pendentes from app.sinais_pendentes() s where s.usuario_id = p_usuario;

  v_caso := case when v_pf.em_observacao then case p_decisao when 'liberar' then 'liberada' else 'mantida' end
                 else case p_decisao when 'liberar' then 'sem_restricao' else 'colocada' end end;
  if not v_sinais <@ v_pendentes or (v_caso <> 'sem_restricao' and not v_pendentes <@ v_sinais) then
    raise exception 'estado_mudou';
  end if;
  if cardinality(v_sinais) = 0 and v_caso <> 'liberada' then
    raise exception 'nao_elegivel';
  end if;
  if v_caso = 'colocada' and app.conta_da_equipe(p_usuario) then
    raise exception 'alvo_da_equipe';
  end if;
  select (array_agg(s.regra order by s.criado_em desc, s.id))[1], bool_or(s.regra = 'deslocamento') into v_causa, v_da_conta
    from public.sinais_suspeita s where s.id = any (v_sinais);
  v_da_conta := v_pf.em_observacao or coalesce(v_da_conta, false);

  -- a situação do painel, e não só o status: um Recusado pode voltar a Em validação
  select jsonb_object_agg(pr.id, app.situacao_painel(pr)) into v_situacoes from public.problemas pr where pr.id = any (v_problemas);
  insert into app.sinais_revisao (sinal_id, decisao, ator, motivo) select x, v_caso, auth.uid(), v_motivo from unnest(v_sinais) x;
  if v_caso = 'liberada' then
    perform app.liberar_interna(p_usuario);
  elsif v_caso = 'colocada' then
    perform app.colocar_em_observacao(p_usuario, 'decisao_equipe', '{}'::jsonb);
    -- o sinal que a função interna acabou de gravar já nasce revisado: ele é a própria decisão
    insert into app.sinais_revisao (sinal_id, decisao, ator, motivo)
    select s.id, v_caso, auth.uid(), v_motivo from public.sinais_suspeita s
     where s.usuario_id = p_usuario and s.regra = 'decisao_equipe' and not exists (select 1 from app.sinais_revisao v where v.sinal_id = s.id);
  end if;
  -- uma contribuição da conta não espera a nossa trava: se uma entrou depois da releitura, a função interna a tratou sem
  -- a ordem de travas e a conta abaixo não a veria. Desfaz tudo
  if v_problemas is distinct from (select coalesce(array_agg(t order by t), '{}') from app.problemas_tocados(p_usuario) t) then
    raise exception 'estado_mudou';
  end if;
  select count(*) into v_mudaram from public.problemas pr where pr.id = any (v_problemas) and app.situacao_painel(pr) <> v_situacoes->>pr.id::text;

  v_rotulo := case v_caso when 'liberada' then 'Conta liberada' when 'mantida' then 'Observação mantida'
                          when 'sem_restricao' then 'Sinal revisado, sem restrição' else 'Conta colocada em observação' end;
  v_efeito := case v_caso
      when 'mantida' then 'A conta continua em observação. Nenhum problema mudou.'
      when 'sem_restricao' then 'Os sinais foram revisados. A conta e os problemas não mudaram.'
      else case v_caso when 'liberada' then 'A conta foi liberada, e as ações dela voltam a contar. '
                       else 'A conta está em observação, e as ações dela deixam de contar até a equipe liberar. ' end
        || case v_mudaram when 0 then 'Nenhum problema mudou de situação.'
                          when 1 then 'Pela regra automática, 1 problema mudou de situação.'
                          else 'Pela regra automática, ' || v_mudaram || ' problemas mudaram de situação.' end end;
  v_res := jsonb_build_object('conta_id', p_usuario, 'decisao', p_decisao, 'caso', v_caso, 'rotulo', v_rotulo, 'efeito', v_efeito,
                              'em_observacao_antes', v_pf.em_observacao, 'em_observacao_depois', v_caso in ('mantida', 'colocada'),
                              'sinais_revisados', cardinality(v_sinais), 'problemas_mudaram', v_mudaram);
  -- sem protocolo nem ocorrência: a conta pode ser excluída depois, e a auditoria não se apaga (D9)
  perform app.auditar(p_operacao, 'decisao', 'moderacao', 'conta', p_usuario::text, null,
                      jsonb_build_object('em_observacao', v_pf.em_observacao),
                      jsonb_build_object('em_observacao', v_res->'em_observacao_depois', 'decisao', v_caso, 'sinais_revisados', cardinality(v_sinais), 'problemas_mudaram', v_mudaram), v_motivo,
                      jsonb_build_object('origem', 'painel', 'rotulo', v_rotulo, 'tipo', case when v_da_conta then 'conta' else 'fraude' end, 'causa', v_causa)
                      || case when v_da_conta then jsonb_build_object('item', 'conta:' || p_usuario) else '{}'::jsonb end);
  perform app.operacao_concluir(p_operacao, 'decisao_conta', jsonb_build_object('pedido', md5(v_pedido::text), 'resultado', v_res));
  return v_res;
end;
$$;

revoke all on function app.liberar_interna(uuid), app.decidir_analise_interna(uuid, boolean), app.decidir_verificacao_interna(uuid, text),
  app.decidir_denuncia_interna(uuid, text), app.exigir_motivo(text), app.decisao_repetida(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.admin_decidir_problema(uuid, text, text, text, jsonb, uuid), public.admin_decidir_relato(uuid, text, text, jsonb, uuid),
  public.admin_decidir_conta(uuid, text, text, uuid[], jsonb, uuid) from public, anon;
grant execute on function public.admin_decidir_problema(uuid, text, text, text, jsonb, uuid), public.admin_decidir_relato(uuid, text, text, jsonb, uuid),
  public.admin_decidir_conta(uuid, text, text, uuid[], jsonb, uuid) to authenticated;
