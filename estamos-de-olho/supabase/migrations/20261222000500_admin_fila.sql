-- Painel administrativo (lote 05): a fila de moderação (D14, D16, D17), só leitura. Os itens nascem do que o app já
-- marca (análises, denúncias e sinais); nenhuma regra nova de suspeita. As decisões estão na migração 510.
-- Conta excluída (D9) nunca aparece: nem o número, nem o apelido, nem uma lista de ocorrências que a agrupe.
-- Reversão: supabase/reversao/20261222000500_admin_fila.sql.

-- ===== revisão dos sinais =====
create table app.sinais_revisao (
  sinal_id uuid primary key references public.sinais_suspeita on delete cascade,
  decisao text not null check (decisao in ('liberada', 'mantida', 'sem_restricao', 'colocada')),
  ator uuid,
  motivo text not null check (char_length(btrim(motivo)) between 1 and 500),
  criado_em timestamptz not null default app.agora()
);
alter table app.sinais_revisao enable row level security;
revoke all on app.sinais_revisao from public, anon, authenticated;

-- a última decisão sobre uma conta, lida a cada detalhe
create index admin_auditoria_conta on app.admin_auditoria (objeto_id, id) where objeto_tipo = 'conta';

-- ===== o que um sinal pode mostrar =====
create function app.uuid_ou_nulo(p text) returns uuid
language sql immutable
set search_path = public, app, extensions, pg_temp
as $$
  select case when p ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p::uuid end
$$;

-- Das contas de uma lista, só as que existem e não foram excluídas, na ordem da lista.
create function app.contas_visiveis(p jsonb) returns uuid[]
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select coalesce(array_agg(pf.id order by t.o), '{}')
    from jsonb_array_elements_text(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) with ordinality t(x, o)
    join public.perfis pf on pf.id = app.uuid_ou_nulo(t.x) and not pf.excluido
$$;

-- As ocorrências citadas por um sinal. O grupinho com conta excluída não cita nenhuma: a lista diria quais
-- ocorrências são da mesma pessoa.
create function app.sinal_problemas(p_regra text, p_detalhe jsonb) returns uuid[]
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select case
    when p_regra in ('contas_em_sequencia', 'problema_falso') then array_remove(array[app.uuid_ou_nulo(p_detalhe->>'problema')], null)
    when p_regra = 'grupinho' and jsonb_typeof(p_detalhe->'problemas') = 'array'
         and (p_detalhe->>'com' is null or cardinality(app.contas_visiveis(jsonb_build_array(p_detalhe->'com'))) = 1)
      then (select coalesce(array_agg(u.id order by u.o), '{}')
              from (select app.uuid_ou_nulo(t.x) as id, t.o from jsonb_array_elements_text(p_detalhe->'problemas') with ordinality t(x, o)) u
             where u.id is not null)
    else '{}'::uuid[] end
$$;

-- O detalhe gravado, sem nada que aponte para conta excluída (para a função antiga de observação).
create function app.sinal_detalhe_visivel(p_regra text, p_detalhe jsonb) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select case
    when p_detalhe ? 'com' and cardinality(app.contas_visiveis(jsonb_build_array(p_detalhe->'com'))) = 0 then p_detalhe - 'com' - 'problemas'
    when p_detalhe ? 'contas' then p_detalhe || jsonb_build_object('contas', to_jsonb(app.contas_visiveis(p_detalhe->'contas')))
    else p_detalhe end
$$;

-- Só números, para a tela: contas e ocorrências contam apenas o que pode ser visto.
create function app.sinal_evidencia(p_regra text, p_detalhe jsonb) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'acoes', p_detalhe->'acoes', 'minutos', p_detalhe->'minutos', 'confirmacoes', p_detalhe->'confirmacoes', 'metros', p_detalhe->'metros',
    'contas', case when p_detalhe ? 'contas' then cardinality(app.contas_visiveis(p_detalhe->'contas')) end,
    'ocorrencias', case when p_regra = 'grupinho' then nullif(cardinality(app.sinal_problemas(p_regra, p_detalhe)), 0) end))
$$;

create function app.fila_causa_texto(p_causa text) returns text
language sql immutable
set search_path = public, app, extensions, pg_temp
as $$
  select case p_causa
    when 'publicacao' then 'Publicação em análise'
    when 'resolucao' then 'Conserto em análise'
    when 'verificacao' then 'Verificação em análise'
    when 'denuncia' then 'Denúncia da comunidade'
    when 'rajada' then 'Ações em sequência'
    when 'confirmacao_em_massa' then 'Confirmações em massa'
    when 'grupinho' then 'Atuação em grupo'
    when 'contas_em_sequencia' then 'Contas criadas em sequência'
    when 'problema_falso' then 'Ocorrência marcada como falsa'
    when 'deslocamento' then 'Deslocamento atípico'
    when 'decisao_equipe' then 'Colocada em observação pela equipe'
  end
$$;

create function app.fila_explicacao(p_causa text) returns text
language sql immutable
set search_path = public, app, extensions, pg_temp
as $$
  select case p_causa
    when 'publicacao' then 'As contribuições vieram só de contas novas ou as respostas se dividiram. A equipe decide se a ocorrência é publicada.'
    when 'resolucao' then 'As confirmações do conserto vieram só de contas novas. A equipe decide se o conserto vale.'
    when 'verificacao' then 'Moradores responderam que o problema não está mais no local. A equipe confere.'
    when 'denuncia' then 'Moradores denunciaram este relato. Confira o texto, a foto e o local antes de decidir.'
    when 'rajada' then 'Várias ações em poucos minutos.'
    when 'confirmacao_em_massa' then 'Muitas confirmações de conserto no mesmo dia.'
    when 'grupinho' then 'As mesmas contas agiram juntas em várias ocorrências.'
    when 'contas_em_sequencia' then 'Contas criadas em sequência contribuíram na mesma ocorrência.'
    when 'problema_falso' then 'A conta relatou ou confirmou uma ocorrência que a equipe marcou como falsa.'
    when 'deslocamento' then 'O intervalo entre dois locais é curto para a distância. É um sinal para conferir, não uma prova.'
    when 'decisao_equipe' then 'Uma pessoa da equipe colocou a conta em observação.'
  end
$$;

-- ===== sinais que esperam revisão =====
-- Fora: conta excluída ou banida, sinal já revisado e sinal anterior à última liberação (a varredura também ignora
-- o que veio antes dela).
create function app.sinais_pendentes()
returns table (sinal_id uuid, usuario_id uuid, regra text, detalhe jsonb, criado_em timestamptz, em_observacao boolean)
language sql stable
as $$
  select s.id, s.usuario_id, s.regra, s.detalhe, s.criado_em, pf.em_observacao
    from public.sinais_suspeita s
    join public.perfis pf on pf.id = s.usuario_id
   where not pf.excluido and not pf.banido
     and (pf.liberada_em is null or s.criado_em > pf.liberada_em)
     and not exists (select 1 from app.sinais_revisao v where v.sinal_id = s.id)
$$;

-- ===== o estado que a tela mostra =====
-- O que o servidor aceita decidir: a publicação só em problema pendente; o conserto também no que voltou a pendente
-- com a análise aberta, para dar para encerrar.
create function app.em_analise_decidivel(p_problema public.problemas) returns boolean
language sql immutable
as $$
  select p_problema.em_analise and coalesce((p_problema.status, p_problema.analise_motivo) in
    (('pendente', 'publicacao'), ('pendente', 'resolucao'), ('aberto', 'resolucao'), ('aberto', 'verificacao')), false)
$$;

create function app.instante_texto(p timestamptz) returns text
language sql immutable
as $$
  select to_char(p at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
$$;

-- O número da última decisão da equipe sobre a ocorrência ou a conta, também pelas funções antigas. Só cresce: quem
-- decide deixa sempre uma marca nova, mesmo que tudo volte ao que era. Só sai em respostas que pedem moderação R.
create function app.problema_marcador(p_protocolo bigint) returns bigint
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select max(a.id) from app.admin_auditoria a
   where a.protocolo = p_protocolo and a.objeto_tipo = 'problema' and a.area = 'moderacao' and a.acao in ('aprovacao', 'recusa', 'decisao')
$$;

-- Só o que decide algo sobre a conta: consultar a ficha ou a atividade dela também deixa linha na auditoria, e não pode
-- invalidar a tela de ninguém. Uma sanção com ação nova entra nesta lista.
create function app.conta_marcador(p_usuario uuid) returns bigint
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select max(a.id) from app.admin_auditoria a
   where a.objeto_tipo = 'conta' and a.objeto_id = p_usuario::text and a.area in ('moderacao', 'penalidades')
     and a.acao in ('decisao', 'suspensao', 'banimento', 'reversao', 'expiracao')
$$;

-- Vai no detalhe e volta em p_estado_esperado de admin_decidir_problema. Além da situação, tem o que muda a cada
-- decisão (marcador, horas da última recusa e do último "continua") e a cada contribuição do ciclo: sem isso, uma tela
-- antiga decidiria de novo, ou sem ter mostrado um relato novo. impressao resume quem contribuiu, o que respondeu, se
-- o relato está oculto e se a conta vale: a quantidade de válidas não muda quando uma conta deixa de valer e outra volta.
create function app.problema_estado(p_problema public.problemas) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select jsonb_build_object(
    'status', p_problema.status, 'em_analise', p_problema.em_analise, 'analise_motivo', p_problema.analise_motivo, 'ciclo_atual', p_problema.ciclo_atual,
    'analise_recusada_em', app.instante_texto(p_problema.analise_recusada_em), 'verificacao_zerada_em', app.instante_texto(p_problema.verificacao_zerada_em),
    'marcador', app.problema_marcador(p_problema.protocolo),
    'contribuicoes', (select jsonb_build_object('relatos', count(*) filter (where x.t = 'r'), 'confirmacoes', count(*) filter (where x.t = 'c'),
                                                'respostas', count(*) filter (where x.t = 's'), 'validas', count(*) filter (where v.vale),
                                                'ultima', app.instante_texto(max(x.em)),
                                                'impressao', md5(string_agg(concat_ws(' ', x.id, x.resposta, x.oculto, v.vale), ',' order by x.id)))
      from (select 'r' as t, r.id, r.usuario_id, null as resposta, r.oculto, r.criado_em as em from public.relatos r
             where r.problema_id = p_problema.id and r.ciclo = p_problema.ciclo_atual
            union all
            select 'c', c.id, c.usuario_id, null, null, c.criado_em from public.confirmacoes_resolucao c
             where c.problema_id = p_problema.id and c.ciclo = p_problema.ciclo_atual and c.zerada_em is null
            union all
            select 's', o.id, o.usuario_id, o.resposta, null, o.respondida_em from public.sorteios o
             where o.problema_id = p_problema.id and o.ciclo = p_problema.ciclo_atual and o.sorteada and o.resposta is not null) x
      cross join lateral (select app.conta_valida(x.usuario_id) as vale) v))
$$;

-- O mesmo para a conta, em admin_decidir_conta: a última decisão da equipe, desde quando está em observação e o total
-- de sinais, que só cresce. Uma conta pode voltar a "em observação, nada pendente" depois de outra pessoa decidir.
create function app.conta_estado(p_conta public.perfis) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select jsonb_build_object('em_observacao', p_conta.em_observacao, 'observacao_desde', app.instante_texto(p_conta.observacao_desde),
                            'sinais', (select count(*) from public.sinais_suspeita s where s.usuario_id = p_conta.id),
                            'marcador', app.conta_marcador(p_conta.id))
$$;

-- ===== a fila =====
-- validacao: em análise · denuncia: relato visível com denúncia aberta · fraude (D17): ocorrência citada por sinal
-- de grupo ou de problema falso · conta: em observação com sinal sem revisão, ou fora dela com sinal de deslocamento
-- (D16: entra na fila e não restringe). data_fila: a do último alerta para sinais; a da denúncia aberta mais antiga,
-- que é quando o relato entrou na fila; e a de registro para as análises, porque a entrada delas não é gravada.
-- prioridade: a ordem dos itens de uma mesma ocorrência. usuario_id só no item de conta.
-- problema_id da conta: a ocorrência citada pelo sinal mais recente que cite alguma; senão, a última que ela relatou
-- (ou confirmou) até o alerta.
create function app.fila_itens()
returns table (item text, tipo text, objeto_tipo text, objeto_id text, problema_id uuid, usuario_id uuid, causa text,
               data_fila timestamptz, prioridade int)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  with s as materialized (select * from app.sinais_pendentes()),
  citadas as materialized (
    select s.sinal_id, s.usuario_id, s.regra, s.criado_em, pr.id as problema_id, u.o
      from s cross join lateral unnest(app.sinal_problemas(s.regra, s.detalhe)) with ordinality u(id, o)
      join public.problemas pr on pr.id = u.id
  ),
  contas as (
    select s.usuario_id, max(s.criado_em) as em, (array_agg(s.regra order by s.criado_em desc, s.sinal_id))[1] as regra
      from s where s.em_observacao or s.regra = 'deslocamento' group by 1
  )
  select 'problema:' || pr.id || ':' || pr.analise_motivo, 'validacao', 'problema', pr.id::text, pr.id, null::uuid, pr.analise_motivo, pr.criado_em, 1
    from public.problemas pr
   where app.em_analise_decidivel(pr)
  union all
  select 'relato:' || r.id, 'denuncia', 'relato', r.id::text, r.problema_id, null, 'denuncia', min(d.criado_em), 2
    from public.relatos r join public.denuncias d on d.relato_id = r.id and d.decisao is null
   where not r.oculto
   group by r.id
  union all
  select 'fraude:' || c.problema_id, 'fraude', 'problema', c.problema_id::text, c.problema_id, null,
         (array_agg(c.regra order by c.criado_em desc, c.sinal_id))[1], max(c.criado_em), 3
    from citadas c group by c.problema_id
  union all
  select 'conta:' || k.usuario_id, 'conta', 'conta', k.usuario_id::text,
         coalesce((select c.problema_id from citadas c where c.usuario_id = k.usuario_id order by c.criado_em desc, c.sinal_id, c.o limit 1),
                  (select r.problema_id from public.relatos r where r.usuario_id = k.usuario_id and r.criado_em <= k.em order by r.criado_em desc, r.ordem desc limit 1),
                  (select c.problema_id from public.confirmacoes_resolucao c where c.usuario_id = k.usuario_id and c.criado_em <= k.em order by c.criado_em desc, c.problema_id limit 1)),
         k.usuario_id, k.regra, k.em, 4
    from contas k
$$;

-- Bairro e categoria do recorte (a situação não vale aqui) mais a busca: protocolo, #conta (começo do número interno)
-- ou texto, sem acento. O período vale só no histórico: uma pendência nunca some por ser antiga (decisão do
-- proprietário, 24/12/2026).
create function app.fila_filtros(p jsonb, p_com_periodo boolean) returns jsonb
language plpgsql stable
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_f jsonb;
  v_busca text;
  v_protocolo bigint;
  v_conta text;
begin
  if coalesce(jsonb_typeof(p), 'null') not in ('object', 'null') then
    raise exception 'parametros_invalidos';
  end if;
  p := case when jsonb_typeof(p) = 'object' then p - 'situacao' else '{}'::jsonb end;
  v_f := case when p_com_periodo then app.admin_filtros(p) else app.admin_filtros(p - 'de' - 'ate') - 'de' - 'ate' end - 'situacao';
  v_busca := nullif(app.sem_acento(btrim(normalize(coalesce(p->>'busca', '')))), '');
  if char_length(v_busca) > 100 then
    raise exception 'parametros_invalidos';
  end if;
  if v_busca ~ '^(jo[- ]?)?[0-9]{1,18}$' then
    v_protocolo := regexp_replace(v_busca, '\D', '', 'g')::bigint;
    v_busca := null;
  elsif v_busca ~ '^#[0-9a-f-]+$' then
    v_conta := substr(v_busca, 2);
    v_busca := null;
  end if;
  return v_f || jsonb_build_object('busca', v_busca, 'protocolo', v_protocolo, 'conta', v_conta);
end;
$$;

-- As pendências com todos os filtros menos o tipo. Os cartões e a lista saem daqui.
create function app.fila_filtrada(p jsonb)
returns table (item text, tipo text, objeto_tipo text, objeto_id text, problema_id uuid, usuario_id uuid, causa text,
               data_fila timestamptz, prioridade int)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select i.*
    from app.fila_itens() i
    left join public.problemas pr on pr.id = i.problema_id
    left join public.bairros b on b.id = pr.bairro_id
    left join public.perfis pf on pf.id = i.usuario_id
   where (p->>'bairro' is null or pr.bairro_id = (p->>'bairro')::int)
     and (p->>'categoria' is null or pr.categoria = (p->>'categoria')::public.categoria)
     and (p->>'protocolo' is null or pr.protocolo = (p->>'protocolo')::bigint)
     and (p->>'conta' is null or starts_with(i.usuario_id::text, p->>'conta'))
     and (p->>'busca' is null
          or strpos(app.sem_acento(app.fila_causa_texto(i.causa)), p->>'busca') > 0
          or strpos(app.sem_acento(b.nome), p->>'busca') > 0
          or strpos(app.sem_acento(pf.apelido::text), p->>'busca') > 0
          or (i.tipo = 'denuncia' and exists (select 1 from public.denuncias d
                where d.relato_id = i.objeto_id::uuid and d.decisao is null
                  and strpos(app.sem_acento(normalize(d.motivo)), p->>'busca') > 0)))
$$;

-- As decisões da moderação, da auditoria (também as das funções antigas). Uma sanção entra quando nasceu de um item
-- da fila (contexto.item, gravado pelo lote de penalidades). A conta excluída depois sai sem número nem apelido.
create function app.fila_historico(p jsonb)
returns table (id bigint, tipo text, objeto_tipo text, objeto_id text, item text, protocolo bigint, conta uuid, apelido text,
               acao text, antes jsonb, depois jsonb, motivo text, rotulo text, causa text, ator_nome text, criado_em timestamptz)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  with a as (
    select a.*, coalesce(a.contexto->>'tipo', case a.objeto_tipo when 'problema' then 'validacao' when 'relato' then 'denuncia' else 'conta' end) as t,
           coalesce(a.contexto->>'causa', a.antes->>'analise_motivo', case when a.objeto_tipo = 'relato' then 'denuncia' end) as c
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
     and (p->>'conta' is null or starts_with(pf.id::text, p->>'conta'))
     and (p->>'busca' is null
          or strpos(app.sem_acento(normalize(a.motivo)), p->>'busca') > 0
          or strpos(app.sem_acento(a.contexto->>'rotulo'), p->>'busca') > 0
          or strpos(app.sem_acento(app.fila_causa_texto(a.c)), p->>'busca') > 0
          or strpos(app.sem_acento(b.nome), p->>'busca') > 0
          or strpos(app.sem_acento(pf.apelido::text), p->>'busca') > 0)
$$;

create function app.fila_problema_json(p_problema uuid) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select jsonb_build_object('problema_id', pr.id, 'protocolo', pr.protocolo, 'categoria', pr.categoria,
                            'bairro', (select b.nome from public.bairros b where b.id = pr.bairro_id), 'situacao', app.situacao_painel(pr))
    from public.problemas pr where pr.id = p_problema
$$;

-- ===== o que dá para decidir (D14) =====
create function app.conta_da_equipe(p_usuario uuid) returns boolean
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select exists (select 1 from app.admin_equipe e where e.usuario_id = p_usuario and e.ativo)
$$;

-- Cada decisão com o rótulo do botão e o efeito, para a tela dizer só o que é verdade.
create function app.decisoes_permitidas(p_motivo text, p_status public.status_problema default null) returns jsonb
language sql immutable
set search_path = public, app, extensions, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object('decisao', d.decisao, 'rotulo', d.rotulo, 'efeito', d.efeito) order by d.o), '[]'::jsonb)
    from (values
      (1, 'publicacao', 'aprovar', 'Aprovar', 'O servidor confere as regras de novo. Se as contribuições ainda bastarem, o problema é publicado. Se não, continua aguardando confirmação.'),
      (2, 'publicacao', 'recusar', 'Recusar', 'A publicação será recusada. O problema continua aguardando confirmação e só volta à análise com relatos novos. Sem novidade, expira em 60 dias.'),
      (3, 'resolucao', 'aprovar', 'Aprovar', 'O servidor confere as regras de novo. Se as confirmações ainda bastarem, o problema passa a resolvido. Se não, continua aberto.'),
      (4, 'resolucao', 'recusar', 'Recusar', 'O conserto será recusado. O problema continua aberto e só volta à análise com confirmações novas.'),
      (5, 'verificacao', 'continua', 'Continua aberto', 'O problema continua aberto no mapa e a contagem das respostas recomeça.'),
      (6, 'verificacao', 'resolvido', 'Resolvido', 'O problema passa a resolvido por decisão da equipe.'),
      (7, 'verificacao', 'falso', 'Falso', 'O problema sai do mapa e passa para Recusadas. Quem relatou ou confirmou perde os pontos deste ciclo, e as contas entram na fila de fraudes.'),
      (8, 'denuncia', 'ocultar', 'Ocultar relato', 'O texto e a foto deste relato deixam de aparecer no aplicativo. A situação do problema e os outros relatos não mudam.'),
      (9, 'denuncia', 'dispensar', 'Dispensar denúncia', 'O relato continua visível, e as denúncias abertas dele são encerradas.'),
      (10, 'resolucao pendente', 'aprovar', 'Aprovar', 'O problema não está publicado, então não passa a resolvido: sai da análise e continua aguardando confirmação.'),
      (11, 'resolucao pendente', 'recusar', 'Recusar', 'O conserto será recusado. O problema continua aguardando confirmação e só é publicado ou volta à análise com relatos novos.')
    ) d(o, motivo, decisao, rotulo, efeito)
   where d.motivo = p_motivo || case when p_motivo = 'resolucao' and p_status = 'pendente' then ' pendente' else '' end
$$;

-- Da auditoria, e não de sinais_revisao: liberar uma conta sem sinal pendente também é uma decisão. As funções antigas
-- não gravam motivo.
create function app.conta_ultima_revisao(p_usuario uuid) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select jsonb_build_object('decisao', coalesce(a.depois->>'decisao', 'liberada'), 'rotulo', a.contexto->>'rotulo', 'motivo', a.motivo, 'criado_em', a.criado_em)
    from app.admin_auditoria a
   where a.objeto_tipo = 'conta' and a.objeto_id = p_usuario::text and a.area = 'moderacao' and a.acao = 'decisao'
   order by a.id desc limit 1
$$;

-- Contas em observação que não estão na fila, porque todos os sinais já foram revisados. Não são pendências: ficam numa
-- leitura à parte, para a equipe poder liberá-las. causa: a do sinal mais recente.
create function app.contas_observacao_sem_sinal() returns table (usuario_id uuid, desde timestamptz, causa text)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select pf.id, pf.observacao_desde,
         (select s.regra from public.sinais_suspeita s where s.usuario_id = pf.id order by s.criado_em desc, s.id limit 1)
    from public.perfis pf
   where pf.em_observacao and not pf.excluido and not pf.banido
     and not exists (select 1 from app.sinais_pendentes() p where p.usuario_id = pf.id)
$$;

-- Uma conta ligada a um item. p_sinais: os sinais do item. "sinais" traz todos os pendentes da conta, com do_item: o que
-- se decide é sempre o que a tela mostra. "sinais" de cada decisão é o que volta em p_sinais de admin_decidir_conta: com
-- a conta em observação, ou para colocá-la, todos os pendentes; para revisar sem restrição, só os do item. Sem sinal
-- pendente (conta mantida ou colocada em observação), resta liberar. Membro ativo da equipe não pode ser colocado em observação pelo painel.
create function app.fila_conta_json(p_usuario uuid, p_sinais uuid[]) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  with todos as materialized (select s.* from app.sinais_pendentes() s where s.usuario_id = p_usuario),
  lista as (
    select coalesce(jsonb_agg(t.sinal_id order by t.criado_em, t.sinal_id), '[]'::jsonb) as todos,
           coalesce(jsonb_agg(t.sinal_id order by t.criado_em, t.sinal_id) filter (where t.sinal_id = any (p_sinais)), '[]'::jsonb) as do_item
      from todos t
  )
  select jsonb_build_object(
    'conta_id', pf.id, 'apelido', pf.apelido, 'criada_em', pf.criado_em, 'em_observacao', pf.em_observacao,
    'observacao_desde', case when pf.em_observacao then pf.observacao_desde end, 'da_equipe', e.sim,
    'estado_esperado', app.conta_estado(pf),
    'sinais', (select coalesce(jsonb_agg(jsonb_build_object(
                        'sinal_id', t.sinal_id, 'do_item', t.sinal_id = any (p_sinais), 'regra', t.regra, 'rotulo', app.fila_causa_texto(t.regra), 'explicacao', app.fila_explicacao(t.regra),
                        'criado_em', t.criado_em, 'evidencia', app.sinal_evidencia(t.regra, t.detalhe),
                        'contas_ligadas', (select coalesce(jsonb_agg(jsonb_build_object('conta_id', o.id, 'apelido', o.apelido) order by o.id), '[]'::jsonb)
                                             from public.perfis o
                                            where o.id <> p_usuario
                                              and o.id = any (app.contas_visiveis(coalesce(t.detalhe->'contas', '[]'::jsonb)
                                                    || case when t.detalhe ? 'com' then jsonb_build_array(t.detalhe->'com') else '[]'::jsonb end))),
                        'ocorrencias', (select coalesce(jsonb_agg(jsonb_build_object('problema_id', pr.id, 'protocolo', pr.protocolo) order by pr.protocolo), '[]'::jsonb)
                                          from public.problemas pr where pr.id = any (app.sinal_problemas(t.regra, t.detalhe))))
                        order by t.criado_em desc, t.sinal_id), '[]'::jsonb)
                 from todos t),
    'ultima_revisao', app.conta_ultima_revisao(pf.id),
    'decisoes_permitidas', case when pf.em_observacao then jsonb_build_array(
        jsonb_build_object('decisao', 'liberar', 'rotulo', 'Liberar conta', 'sinais', l.todos,
          'efeito', 'As ações da conta voltam a contar. Com isso, a regra automática pode publicar ou resolver problemas em que ela participou.'))
        || case when l.todos = '[]'::jsonb then '[]'::jsonb else jsonb_build_array(jsonb_build_object('decisao', 'manter', 'rotulo', 'Manter em observação', 'sinais', l.todos,
          'efeito', 'A conta continua em observação, e as ações dela seguem sem contar. Nenhum problema muda.')) end
      else jsonb_build_array(jsonb_build_object('decisao', 'liberar', 'rotulo', 'Sinal revisado, sem restrição', 'sinais', l.do_item,
          'efeito', 'Os sinais ficam como revisados. A conta e os problemas não mudam.'))
        || case when e.sim then '[]'::jsonb else jsonb_build_array(jsonb_build_object('decisao', 'manter', 'rotulo', 'Colocar em observação', 'sinais', l.todos,
          'efeito', 'As ações da conta deixam de contar até a equipe liberar. Problemas que dependiam delas podem voltar a aguardar confirmação ou reabrir.')) end end)
    from public.perfis pf cross join lista l cross join lateral (select app.conta_da_equipe(pf.id) as sim) e
   where pf.id = p_usuario and not pf.excluido
$$;

-- Um item inteiro. Fotos só com lista R (a mesma regra de foto_legivel), nunca de conta excluída.
create function app.fila_item_json(p_item text, p_tipo text, p_objeto_tipo text, p_objeto_id text, p_problema uuid, p_usuario uuid,
                                   p_causa text, p_data timestamptz, p_prioridade int) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select jsonb_build_object(
    'item', p_item, 'tipo', p_tipo, 'objeto_tipo', p_objeto_tipo, 'objeto_id', p_objeto_id,
    'causa', p_causa, 'causa_rotulo', app.fila_causa_texto(p_causa), 'explicacao', app.fila_explicacao(p_causa),
    'data_fila', p_data, 'prioridade', p_prioridade, 'pendente', true,
    'problema', app.fila_problema_json(p_problema),
    'motivo_fila', case when p_tipo = 'validacao' then p_causa end,
    'decisoes_permitidas', case when p_tipo in ('validacao', 'denuncia')
       then app.decisoes_permitidas(p_causa, (select pr.status from public.problemas pr where pr.id = p_problema)) else '[]'::jsonb end,
    'estado_esperado', case p_tipo
       when 'validacao' then (select app.problema_estado(pr) from public.problemas pr where pr.id = p_problema)
       when 'denuncia' then (select jsonb_build_object('denuncias', coalesce(jsonb_agg(d.id order by d.id), '[]'::jsonb))
                               from public.denuncias d where d.relato_id = p_objeto_id::uuid and d.decisao is null) end,
    'contas', case p_tipo
       when 'conta' then jsonb_build_array(app.fila_conta_json(p_usuario,
         (select array_agg(s.sinal_id) from app.sinais_pendentes() s where s.usuario_id = p_usuario and (s.em_observacao or s.regra = 'deslocamento'))))
       when 'fraude' then
         (select coalesce(jsonb_agg(app.fila_conta_json(g.usuario_id, g.sinais) order by g.em, g.usuario_id), '[]'::jsonb)
            from (select s.usuario_id, array_agg(s.sinal_id) as sinais, min(s.criado_em) as em from app.sinais_pendentes() s
                   where p_problema = any (app.sinal_problemas(s.regra, s.detalhe)) group by 1) g)
       else '[]'::jsonb end,
    'relato', case when p_tipo = 'denuncia' then
       (select jsonb_build_object('relato_id', r.id, 'descricao', r.descricao, 'criado_em', r.criado_em,
                 'autor', case when pf.excluido then jsonb_build_object('excluida', true) else jsonb_build_object('conta_id', pf.id, 'apelido', pf.apelido) end)
          from public.relatos r join public.perfis pf on pf.id = r.usuario_id where r.id = p_objeto_id::uuid) end,
    'denuncias', case when p_tipo = 'denuncia' then
       (select jsonb_build_object('quantidade', count(*), 'motivos', coalesce(jsonb_agg(jsonb_build_object('denuncia_id', d.id, 'motivo', d.motivo, 'criado_em', d.criado_em)
                                    order by d.criado_em desc, d.id), '[]'::jsonb))
          from public.denuncias d where d.relato_id = p_objeto_id::uuid and d.decisao is null) end,
    'fotos', (select coalesce(jsonb_agg(r.foto_path order by r.criado_em, r.ordem), '[]'::jsonb)
                from public.relatos r join public.perfis pf on pf.id = r.usuario_id
               where r.problema_id = p_problema and r.foto_path is not null and not pf.excluido and app.membro_tem('lista', 'r')
                 and (p_tipo <> 'denuncia' or r.id::text = p_objeto_id) and (p_tipo <> 'conta' or r.usuario_id = p_usuario)))
$$;

-- O bloco moderacao da ficha. As fotos e o relato já estão na própria ficha.
create function app.ficha_moderacao(p_problema uuid) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select jsonb_build_object('elegivel', count(*) > 0, 'pode_decidir', app.membro_tem('moderacao', 'w'),
    'itens', coalesce(jsonb_agg(app.fila_item_json(i.item, i.tipo, i.objeto_tipo, i.objeto_id, i.problema_id, i.usuario_id, i.causa, i.data_fila, i.prioridade)
                                - array['fotos', 'relato', 'problema'] order by i.prioridade, i.data_fila desc, i.item), '[]'::jsonb))
    from app.fila_itens() i where i.problema_id = p_problema
$$;

-- ===== RPCs de leitura =====
-- contagens segue todos os filtros menos o tipo, e o período só no histórico; total é o do tipo pedido (ou a soma). Página de 10. Empate de data:
-- prioridade e item, que não mudam com a hora.
create function public.admin_fila_listar(p_filtros jsonb, p_aba text, p_tipo text, p_ordem text, p_pagina int) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_f jsonb;
  v_pular bigint;
begin
  perform app.exigir_permissao('moderacao', 'r');
  if p_aba is null or p_aba not in ('pendentes', 'historico') or p_tipo not in ('validacao', 'conta', 'denuncia', 'fraude')
     or p_ordem is null or p_ordem not in ('recentes', 'antigas') or p_pagina is null or p_pagina < 1 then
    raise exception 'parametros_invalidos';
  end if;
  v_f := app.fila_filtros(p_filtros, p_aba = 'historico');
  v_pular := (p_pagina - 1)::bigint * 10;
  if p_aba = 'pendentes' then
    return (
      with f as materialized (select * from app.fila_filtrada(v_f)),
      o as (
        select f.*, case when p_ordem = 'recentes' then row_number() over (order by f.data_fila desc, f.prioridade, f.item)
                         else row_number() over (order by f.data_fila, f.prioridade desc, f.item desc) end as pos
          from f where p_tipo is null or f.tipo = p_tipo
      )
      select jsonb_build_object(
        'itens', (select coalesce(jsonb_agg(jsonb_build_object(
                           'item', o.item, 'tipo', o.tipo, 'objeto_tipo', o.objeto_tipo, 'objeto_id', o.objeto_id,
                           'causa', o.causa, 'causa_rotulo', app.fila_causa_texto(o.causa), 'data_fila', o.data_fila, 'prioridade', o.prioridade,
                           'problema', app.fila_problema_json(o.problema_id),
                           'conta', (select jsonb_build_object('conta_id', pf.id, 'apelido', pf.apelido) from public.perfis pf where pf.id = o.usuario_id))
                           order by o.pos), '[]'::jsonb)
                    from o where o.pos > v_pular and o.pos <= v_pular + 10),
        'total', (select count(*) from o),
        'contagens', (select jsonb_build_object('validacao', count(*) filter (where f.tipo = 'validacao'), 'conta', count(*) filter (where f.tipo = 'conta'),
                                                'denuncia', count(*) filter (where f.tipo = 'denuncia'), 'fraude', count(*) filter (where f.tipo = 'fraude')) from f)));
  end if;
  return (
    with f as materialized (select * from app.fila_historico(v_f)),
    o as (
      select f.*, case when p_ordem = 'recentes' then row_number() over (order by f.criado_em desc, f.id desc)
                       else row_number() over (order by f.criado_em, f.id) end as pos
        from f where p_tipo is null or f.tipo = p_tipo
    )
    select jsonb_build_object(
      'itens', (select coalesce(jsonb_agg(jsonb_build_object(
                         'id', o.id, 'item', o.item, 'tipo', o.tipo, 'objeto_tipo', o.objeto_tipo, 'objeto_id', o.objeto_id,
                         'acao', o.acao, 'decisao', o.depois->>'decisao', 'rotulo', o.rotulo, 'motivo', o.motivo,
                         'causa', o.causa, 'causa_rotulo', app.fila_causa_texto(o.causa), 'ator_nome', o.ator_nome, 'criado_em', o.criado_em,
                         'antes', o.antes, 'depois', o.depois,
                         'problema', (select app.fila_problema_json(pr.id) from public.problemas pr where pr.protocolo = o.protocolo),
                         'conta', case when o.objeto_tipo <> 'conta' then null
                                       when o.conta is null then jsonb_build_object('excluida', true)
                                       else jsonb_build_object('conta_id', o.conta, 'apelido', o.apelido) end) order by o.pos), '[]'::jsonb)
                  from o where o.pos > v_pular and o.pos <= v_pular + 10),
      'total', (select count(*) from o),
      'contagens', (select jsonb_build_object('validacao', count(*) filter (where f.tipo = 'validacao'), 'conta', count(*) filter (where f.tipo = 'conta'),
                                              'denuncia', count(*) filter (where f.tipo = 'denuncia'), 'fraude', count(*) filter (where f.tipo = 'fraude')) from f)));
end;
$$;

-- O selo do menu: todas as pendências. Nenhum filtro vale, nem o período.
create function public.admin_fila_contagem(p_filtros jsonb) returns int
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  perform app.exigir_permissao('moderacao', 'r');
  if coalesce(jsonb_typeof(p_filtros), 'null') not in ('object', 'null') then
    raise exception 'parametros_invalidos';
  end if;
  return (select count(*)::int from app.fila_itens());
end;
$$;

-- Item que não está mais pendente: nao_encontrado. A exceção é a conta que continua em observação: o detalhe abre com
-- pendente falso, para a equipe poder liberá-la.
create function public.admin_sinal_detalhe(p_item text) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v jsonb;
begin
  perform app.exigir_permissao('moderacao', 'r');
  select app.fila_item_json(i.item, i.tipo, i.objeto_tipo, i.objeto_id, i.problema_id, i.usuario_id, i.causa, i.data_fila, i.prioridade)
    into v from app.fila_itens() i where i.item = p_item;
  if v is null then
    select app.fila_item_json('conta:' || c.usuario_id, 'conta', 'conta', c.usuario_id::text, null, c.usuario_id, c.causa, c.desde, 4) || '{"pendente":false}'::jsonb
      into v from app.contas_observacao_sem_sinal() c where p_item = 'conta:' || c.usuario_id;
  end if;
  if v is null then
    raise exception 'nao_encontrado';
  end if;
  return v;
end;
$$;

-- As contas em observação que não estão na fila. Página de 10, da mais recente para a mais antiga.
create function public.admin_contas_em_observacao(p_pagina int) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  perform app.exigir_permissao('moderacao', 'r');
  if p_pagina is null or p_pagina < 1 then
    raise exception 'parametros_invalidos';
  end if;
  return (
    with c as materialized (
      select c.*, row_number() over (order by c.desde desc nulls last, c.usuario_id) as pos from app.contas_observacao_sem_sinal() c
    )
    select jsonb_build_object(
      'itens', (select coalesce(jsonb_agg(jsonb_build_object(
                         'item', 'conta:' || c.usuario_id, 'conta_id', c.usuario_id, 'apelido', pf.apelido, 'observacao_desde', c.desde,
                         'causa', c.causa, 'causa_rotulo', app.fila_causa_texto(c.causa), 'ultima_revisao', app.conta_ultima_revisao(c.usuario_id)) order by c.pos), '[]'::jsonb)
                  from c join public.perfis pf on pf.id = c.usuario_id
                 where c.pos > (p_pagina - 1)::bigint * 10 and c.pos <= p_pagina::bigint * 10),
      'total', (select count(*) from c)));
end;
$$;

revoke all on function app.uuid_ou_nulo(text), app.contas_visiveis(jsonb), app.sinal_problemas(text, jsonb), app.sinal_detalhe_visivel(text, jsonb),
  app.sinal_evidencia(text, jsonb), app.fila_causa_texto(text), app.fila_explicacao(text), app.sinais_pendentes(), app.fila_itens(),
  app.fila_filtros(jsonb, boolean), app.fila_filtrada(jsonb), app.em_analise_decidivel(public.problemas), app.instante_texto(timestamptz),
  app.problema_estado(public.problemas), app.conta_estado(public.perfis), app.problema_marcador(bigint), app.conta_marcador(uuid), app.conta_ultima_revisao(uuid), app.contas_observacao_sem_sinal(), app.fila_historico(jsonb), app.fila_problema_json(uuid), app.conta_da_equipe(uuid),
  app.decisoes_permitidas(text, public.status_problema), app.fila_conta_json(uuid, uuid[]),
  app.fila_item_json(text, text, text, text, uuid, uuid, text, timestamptz, int), app.ficha_moderacao(uuid)
  from public, anon, authenticated;
revoke all on function public.admin_fila_listar(jsonb, text, text, text, int), public.admin_fila_contagem(jsonb), public.admin_sinal_detalhe(text), public.admin_contas_em_observacao(int) from public, anon;
grant execute on function public.admin_fila_listar(jsonb, text, text, text, int), public.admin_fila_contagem(jsonb), public.admin_sinal_detalhe(text), public.admin_contas_em_observacao(int) to authenticated;

-- ===== o que muda nas funções que já existiam =====
-- Sem conta excluída, nem na lista nem no detalhe do sinal.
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
                                                         'detalhe', app.sinal_detalhe_visivel(s.regra, s.detalhe))
                                      order by s.criado_em desc, s.id)
                       from public.sinais_suspeita s where s.usuario_id = pf.id), '[]'::jsonb)
      from public.perfis pf
     where pf.em_observacao and not pf.excluido
     order by pf.observacao_desde, pf.id;
end;
$function$;

-- A contagem do painel antigo segue a lista: sem conta excluída.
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
    'observacao', (select count(*)::int from public.perfis where em_observacao and not excluido),
    'em_analise', (select count(*)::int from public.problemas
                    where em_analise and status in ('pendente', 'aberto')));
end;
$$;

-- Igual à do lote 04, com "Sinalizadas" ligada à fila. Vizinhas e exportação leem esta função.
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
  -- só quem tem moderação R usa Sinalizadas; para os outros vem vazio, sem dizer que há fila
  sinal as materialized (
    select distinct i.problema_id from app.fila_itens() i where p->>'exibir' = 'sinalizadas' and app.membro_tem('moderacao', 'r')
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
             when 'sinalizadas' then d.problema_id in (select sinal.problema_id from sinal)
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

-- Igual à do lote 04, com sinalizada e motivo_sinal.
create or replace function public.admin_ocorrencias_listar(p_filtros jsonb, p_ordem text, p_dir int, p_pagina int, p_tamanho int) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_f jsonb;
  v_membro uuid;
  v_pular bigint;
  v_moderacao boolean;
begin
  perform app.exigir_permissao('lista', 'r');
  v_moderacao := app.membro_tem('moderacao', 'r');
  perform app.exigir_ordem_lista(p_ordem, p_dir);
  if p_pagina is null or p_pagina < 1 or p_tamanho is null or p_tamanho not in (10, 25, 50) then
    raise exception 'parametros_invalidos';
  end if;
  v_f := app.admin_lista_filtros(p_filtros);
  v_membro := (app.membro_atual()).id;
  v_pular := (p_pagina - 1)::bigint * p_tamanho;
  return (
    with l as materialized (select * from app.admin_lista_ordenada(v_f, v_membro, p_ordem, p_dir)),
    sinal as materialized (
      select distinct on (i.problema_id) i.problema_id, app.fila_causa_texto(i.causa) as motivo
        from app.fila_itens() i where v_moderacao
       order by i.problema_id, i.prioridade, i.data_fila desc, i.item
    )
    select jsonb_build_object(
      'itens', (select coalesce(jsonb_agg(jsonb_build_object(
                         'problema_id', g.problema_id, 'protocolo', g.protocolo, 'categoria', g.categoria, 'bairro', g.bairro,
                         'registrado_em', g.criado_em, 'situacao', g.situacao, 'duracao_min', g.duracao_min,
                         'apoios', app.vistos_total(g.problema_id), 'tem_foto', app.admin_tem_foto(g.problema_id),
                         -- item pendente na fila de moderação; sem moderação R, sempre falso e nulo
                         'sinalizada', s.problema_id is not null, 'motivo_sinal', s.motivo,
                         'acompanhando', g.acompanhando) order by g.posicao), '[]'::jsonb)
                  from l g left join sinal s on s.problema_id = g.problema_id where g.posicao > v_pular and g.posicao <= v_pular + p_tamanho),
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

-- Igual à do lote 04, com o bloco moderacao (nulo sem moderação R).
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
    'moderacao', case when app.membro_tem('moderacao', 'r') then app.ficha_moderacao(v_pr.id) end,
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
