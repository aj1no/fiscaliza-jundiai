-- Painel administrativo (lote 02): as 12 funções administrativas antigas com portão por área
-- (Apêndice D do levantamento). Cada corpo é a definição efetiva no banco antes desta migração
-- (pg_get_functiondef), com duas mudanças só: app.exigir_admin() vira app.exigir_permissao(área, letra)
-- e as que escrevem chamam app.auditar(..., p_motivo => null, p_contexto => {origem: funcao_antiga})
-- no fim, na mesma transação. admin_resumo (13ª) já foi redefinida na migração 200 (qualquer membro
-- ativo) e não muda aqui.
--   moderacao R: admin_listar_observacao, admin_listar_em_analise, admin_listar_denuncias
--   moderacao W: admin_liberar, admin_decidir_analise, admin_decidir_verificacao, admin_decidir_denuncia,
--                admin_ocultar_relato
--   penalidades W: admin_banir
--   configuracoes W: admin_definir_limiar; configuracoes R: admin_metricas_perguntas
--   comunidade R: admin_distribuicao_emblemas
-- Reversão: supabase/reversao/20261222000230_admin_legado.sql.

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

CREATE OR REPLACE FUNCTION public.admin_listar_em_analise()
 RETURNS TABLE(problema_id uuid, categoria categoria, bairro text, motivo text, contribuicoes integer, criado_em timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'app', 'extensions', 'pg_temp'
AS $function$
begin
  perform app.exigir_permissao('moderacao', 'r');
  return query
    select pr.id, pr.categoria,
           (select b.nome from public.bairros b where b.id = pr.bairro_id),
           pr.analise_motivo,
           case pr.analise_motivo
             when 'publicacao' then app.relatores_validos(pr.id, pr.ciclo_atual)
             when 'verificacao' then app.nao_seguidos(pr.id)
             else app.confirmacoes_validas(pr.id, pr.ciclo_atual) end,
           pr.criado_em
      from public.problemas pr
     where pr.em_analise and pr.status in ('pendente', 'aberto')
     order by pr.criado_em, pr.id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_listar_denuncias()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'app', 'extensions', 'pg_temp'
AS $function$
begin
  perform app.exigir_permissao('moderacao', 'r');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'relato_id', g.relato_id,
             'problema_id', g.problema_id,
             'categoria', g.categoria,
             'descricao', g.descricao,
             'foto_path', g.foto_path,
             'quantidade', g.quantidade,
             'motivos', g.motivos,
             'primeira', g.primeira,
             'ultima', g.ultima
           ) order by g.ultima desc, g.relato_id)
      from (
        select r.id as relato_id, r.problema_id, r.categoria, r.descricao, r.foto_path,
               count(*)::int as quantidade,
               (select coalesce(jsonb_agg(m.motivo order by m.criado_em desc, m.id), '[]'::jsonb)
                  from (select d2.motivo, d2.criado_em, d2.id
                          from public.denuncias d2
                         where d2.relato_id = r.id and d2.decisao is null
                         order by d2.criado_em desc, d2.id
                         limit 5) m) as motivos,
               min(d.criado_em) as primeira,
               max(d.criado_em) as ultima
          from public.denuncias d
          join public.relatos r on r.id = d.relato_id
         where d.decisao is null
           and not r.oculto
         group by r.id
         order by max(d.criado_em) desc, r.id
         limit 50
      ) g
  ), '[]'::jsonb);
end;
$function$;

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

CREATE OR REPLACE FUNCTION public.admin_ocultar_relato(p_relato_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app', 'extensions', 'pg_temp'
AS $function$
begin
  perform app.exigir_permissao('moderacao', 'w');
  update public.relatos set oculto = true where id = p_relato_id;
  if not found then
    raise exception 'nao_encontrado';
  end if;
  perform app.auditar(gen_random_uuid(), 'decisao', 'moderacao', 'relato', p_relato_id::text,
                      (select pr.protocolo from public.relatos r join public.problemas pr on pr.id = r.problema_id
                        where r.id = p_relato_id),
                      null, jsonb_build_object('oculto', true), p_motivo => null,
                      p_contexto => jsonb_build_object('origem', 'funcao_antiga', 'funcao', 'admin_ocultar_relato', 'rotulo', 'Relato ocultado'));
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_banir(p_usuario uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app', 'extensions', 'pg_temp'
AS $function$
declare
  v_problemas uuid[];
  v_problema uuid;
begin
  perform app.exigir_permissao('penalidades', 'w');
  if not exists (select 1 from public.perfis pf where pf.id = p_usuario) then
    raise exception 'nao_encontrado';
  end if;
  -- problemas primeiro (por id), depois a conta; a mesma lista é usada depois
  select coalesce(array_agg(t order by t), '{}') into v_problemas from app.problemas_tocados(p_usuario) t;
  foreach v_problema in array v_problemas loop
    perform 1 from public.problemas pr where pr.id = v_problema for update;
  end loop;
  update public.perfis set banido = true, em_observacao = false, recalculo_pendente = false
   where id = p_usuario;
  delete from public.pontos_lancamentos where usuario_id = p_usuario;
  foreach v_problema in array v_problemas loop
    perform app.recalcular_problema(v_problema);
  end loop;
  perform app.auditar(gen_random_uuid(), 'banimento', 'penalidades', 'conta', p_usuario::text, null, null,
                      jsonb_build_object('banido', true, 'problemas', cardinality(v_problemas)), p_motivo => null,
                      p_contexto => jsonb_build_object('origem', 'funcao_antiga', 'funcao', 'admin_banir', 'rotulo', 'Conta banida'));
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_definir_limiar(p_chave text, p_valor integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app', 'extensions', 'pg_temp'
AS $function$
declare
  v_uid uuid;
  v_antigo numeric;
  v_id uuid;
  v_mudou int := 0;
begin
  v_uid := app.exigir_permissao('configuracoes', 'w');
  if p_chave is null or p_chave not in ('relatos_para_publicar', 'confirmacoes_para_resolver')
     or p_valor is null or p_valor not between 2 and 50 then
    raise exception 'config_invalida';
  end if;

  -- uma mudança de limiar por vez
  perform pg_advisory_xact_lock(hashtext('admin_limiar'));

  select c.valor into v_antigo from public.config c where c.chave = p_chave for update;
  update public.config set valor = p_valor where chave = p_chave;
  insert into public.config_historico (chave, valor_antigo, valor_novo, alterado_por, alterado_em)
  values (p_chave, v_antigo, p_valor, v_uid, app.agora());

  -- ordem de id: a mesma ordem de travas de problemas do resto do sistema
  if p_chave = 'relatos_para_publicar' then
    for v_id in
      select pr.id from public.problemas pr
       where pr.status = 'pendente' and app.cfg('validacao_sorteio') = 0
         and app.relatores_validos(pr.id, 1) >= p_valor
       order by pr.id
    loop
      -- trava e confere de novo: um relato concorrente pode ter publicado antes
      perform 1 from public.problemas pr where pr.id = v_id and pr.status = 'pendente' for update;
      if found and app.relatores_validos(v_id, 1) >= p_valor then
        if app.tentar_publicar(v_id) then
          v_mudou := v_mudou + 1;
        end if;
      end if;
    end loop;
  else
    for v_id in
      select pr.id from public.problemas pr
       where pr.status = 'aberto' and app.confirmacoes_validas(pr.id, pr.ciclo_atual) >= p_valor
       order by pr.id
    loop
      perform 1 from public.problemas pr where pr.id = v_id and pr.status = 'aberto' for update;
      if found and app.confirmacoes_validas(v_id, (select ciclo_atual from public.problemas where id = v_id)) >= p_valor then
        if app.tentar_resolver(v_id) then
          v_mudou := v_mudou + 1;
        end if;
      end if;
    end loop;
  end if;

  perform app.auditar(gen_random_uuid(), 'configuracao', 'configuracoes', 'config', p_chave, null,
                      jsonb_build_object('chave', p_chave, 'valor', v_antigo),
                      jsonb_build_object('chave', p_chave, 'valor', p_valor, 'problemas_mudaram', v_mudou), p_motivo => null,
                      p_contexto => jsonb_build_object('origem', 'funcao_antiga', 'funcao', 'admin_definir_limiar', 'rotulo', 'Limiar alterado'));
  return v_mudou;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_metricas_perguntas(p_dias integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'app', 'extensions', 'pg_temp'
AS $function$
declare
  v_desde timestamptz;
begin
  perform app.exigir_permissao('configuracoes', 'r');
  if p_dias is null or p_dias < 1 or p_dias > 365 then
    raise exception 'parametros_invalidos';
  end if;
  v_desde := app.agora() - make_interval(days => p_dias);
  return (
    select jsonb_build_object(
             'geradas', count(*)::int,
             'exibidas', count(*) filter (where s.exibida_em is not null)::int,
             'respondidas', count(*) filter (where s.resposta is not null)::int,
             'dispensadas', count(*) filter (where s.dispensada_em is not null)::int,
             'vencidas', count(*) filter (where s.resposta is null and s.dispensada_em is null
                                            and s.expira_em <= app.agora())::int,
             'desde', v_desde)
      from public.sorteios s
     where s.sorteada and s.criado_em >= v_desde);
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_distribuicao_emblemas()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'app', 'extensions', 'pg_temp'
AS $function$
declare
  v_ativos bigint;
  v_niveis jsonb;
  v_bairros jsonb;
begin
  perform app.exigir_permissao('comunidade', 'r');

  select count(*) into v_ativos from public.perfis u where not u.banido and not u.excluido;

  with contagem as (
    select n.codigo, n.nivel::int as nivel, count(*) as pessoas
      from app.emblemas_nivel n
      join public.perfis u on u.id = n.usuario_id and not u.banido and not u.excluido
     group by n.codigo, n.nivel
  ),
  grade as (
    select es.codigo, es.ordem, g.nivel
      from app.especialidades es
     cross join lateral generate_series(
       0, (select max(mt.nivel) from app.metas_especialidades mt where mt.codigo = es.codigo)) g(nivel)
  )
  select jsonb_agg(jsonb_build_object(
           'codigo', g.codigo,
           'nivel', g.nivel,
           'pessoas', case when g.nivel = 0
                           then v_ativos - coalesce((select sum(c.pessoas) from contagem c where c.codigo = g.codigo), 0)
                           else coalesce((select c.pessoas from contagem c
                                           where c.codigo = g.codigo and c.nivel = g.nivel), 0) end)
         order by g.ordem, g.nivel)
    into v_niveis
    from grade g;

  with cats as (
    select c.bairro_id, count(distinct c.categoria) as n
      from app.contribuicoes c
     where c.codigo = 'fiscal_do_bairro'
     group by c.bairro_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('bairro', b.nome, 'categorias_elegiveis', coalesce(c.n, 0))
                            order by b.nome, b.id), '[]'::jsonb)
    into v_bairros
    from public.bairros b
    left join cats c on c.bairro_id = b.id;

  return jsonb_build_object('niveis', coalesce(v_niveis, '[]'::jsonb), 'bairros', v_bairros);
end;
$function$;

-- Visitante não executa mais. Ficam com anon, porque o portão já responde nao_autenticado e o pgTAP 07
-- (que não muda) prova isso pela chamada: admin_banir e admin_definir_limiar. admin_resumo também fica
-- (devolve nulo ao visitante: pgTAP 16 e o contrato do eu.js).
revoke execute on function public.admin_listar_observacao(), public.admin_listar_em_analise(),
  public.admin_listar_denuncias(), public.admin_liberar(uuid), public.admin_decidir_analise(uuid, boolean),
  public.admin_decidir_verificacao(uuid, text), public.admin_decidir_denuncia(uuid, text),
  public.admin_ocultar_relato(uuid), public.admin_metricas_perguntas(int), public.admin_distribuicao_emblemas()
  from anon;
