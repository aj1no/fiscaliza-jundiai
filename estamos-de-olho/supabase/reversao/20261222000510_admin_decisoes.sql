-- Reversão de migrations/20261222000510_admin_decisoes.sql (não é migração: roda à mão ou por
-- scripts/admin-v1/reversao.mjs, só na pilha descartável). Devolve as quatro funções antigas como eram e apaga as
-- decisões motivadas. Os sinais 'decisao_equipe' saem, porque a regra antiga não os aceita: as contas continuam em
-- observação. A auditoria fica.

CREATE OR REPLACE FUNCTION public.admin_liberar(p_usuario uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app', 'extensions', 'pg_temp'
AS $function$
declare
  v_em boolean;
  v_problemas uuid[];
  v_problema uuid;
  v_pr public.problemas%rowtype;
  v_mudou int := 0;
begin
  perform app.exigir_permissao('moderacao', 'w');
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
  v_uid uuid;
  v_decisao text;
begin
  perform app.exigir_permissao('moderacao', 'w');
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
  perform app.auditar(gen_random_uuid(), 'decisao', 'moderacao', 'relato', p_relato_id::text,
                      (select pr.protocolo from public.relatos r join public.problemas pr on pr.id = r.problema_id
                        where r.id = p_relato_id),
                      null, jsonb_build_object('decisao', v_decisao, 'oculto', p_decisao = 'ocultar'), p_motivo => null,
                      p_contexto => jsonb_build_object('origem', 'funcao_antiga', 'funcao', 'admin_decidir_denuncia', 'rotulo', case when p_decisao = 'ocultar' then 'Denúncia: relato ocultado' else 'Denúncia dispensada' end));
end;
$function$;

drop function public.admin_decidir_problema(uuid, text, text, text, jsonb, uuid), public.admin_decidir_relato(uuid, text, text, jsonb, uuid),
  public.admin_decidir_conta(uuid, text, text, uuid[], jsonb, uuid);
drop function app.decisao_repetida(uuid, text, jsonb), app.exigir_motivo(text), app.liberar_interna(uuid), app.decidir_analise_interna(uuid, boolean),
  app.decidir_verificacao_interna(uuid, text), app.decidir_denuncia_interna(uuid, text);
delete from public.sinais_suspeita where regra = 'decisao_equipe';
alter table public.sinais_suspeita drop constraint sinais_suspeita_regra_check;
alter table public.sinais_suspeita add constraint sinais_suspeita_regra_check
  check (regra in ('rajada', 'confirmacao_em_massa', 'grupinho', 'contas_em_sequencia', 'problema_falso'));
