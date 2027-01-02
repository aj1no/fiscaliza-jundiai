-- Emblemas, parte 1: o cálculo dos níveis no servidor (Tarefa 5 da v5 final).
-- 13 especialidades com até 3 níveis cada. As metas ficam numa tabela (metas ajustáveis): mudar uma
-- linha de app.metas_especialidades muda o nível na próxima leitura, sem migração nova.
-- Só os lançamentos do próprio servidor contam (relato, pioneiro, confirmacao e estorno_confirmacao).
-- Não há vizinhos nem votos simulados no cálculo, e as respostas do sorteio não viram emblema.

-- ===== 7 selos novos (nome do §7 do MD, descrição = a ação de conta/regras.js) =====
insert into public.selos (codigo, nome, descricao) values
  ('luz_na_rua', 'Luz na rua',
   'Identifique pontos de iluminação pública com defeito. Cada problema publicado conta uma vez.'),
  ('rua_limpa', 'Rua limpa',
   'Relate acúmulos de lixo ou entulho em locais diferentes. Só contam os casos publicados.'),
  ('passo_seguro', 'Passo seguro',
   'Registre trechos de calçada danificada que atrapalham a passagem. Cada caso publicado conta uma vez.'),
  ('direcao_certa', 'Na direção certa',
   'Identifique problemas distintos de sinalização, como placas danificadas ou faixas apagadas. Só valem casos publicados.'),
  ('guardiao_das_arvores', 'Guardião das árvores',
   'Relate árvores em risco sem se aproximar do perigo. Só contam ocorrências distintas publicadas.'),
  ('olho_na_agua', 'De olho na água',
   'Identifique vazamentos de água ou esgoto. Só contam os casos publicados e distintos.'),
  ('olhar_atento', 'Olhar atento',
   'Relate problemas que não se encaixam nas demais categorias. Só contam os que permanecerem em “Outro problema” após a revisão.');

-- ===== especialidades e metas (internas: sem grant) =====
create table app.especialidades (
  codigo text primary key references public.selos (codigo),
  ordem smallint unique not null,
  categoria public.categoria null,
  unica boolean not null default false
);
-- Ordem de exibição da referência.
insert into app.especialidades (codigo, ordem, categoria, unica) values
  ('cacador_buracos', 1, 'buraco', false),
  ('olho_no_mato', 2, 'mato_alto', false),
  ('luz_na_rua', 3, 'iluminacao', false),
  ('primeiro_relato', 4, null, true),
  ('rua_limpa', 5, 'lixo_entulho', false),
  ('passo_seguro', 6, 'calcada', false),
  ('fiscal_do_bairro', 7, null, false),
  ('olho_na_agua', 8, 'vazamento_esgoto', false),
  ('guardiao_das_arvores', 9, 'arvore', false),
  ('confirmador', 10, null, false),
  ('pioneiro', 11, null, false),
  ('direcao_certa', 12, 'sinalizacao', false),
  ('olhar_atento', 13, 'outros', false);

-- quantidade = problemas distintos; variedade = semanas distintas (no fiscal, categorias distintas
-- no mesmo bairro). Os dois critérios valem juntos; 0 = sem requisito de variedade.
create table app.metas_especialidades (
  codigo text references app.especialidades (codigo),
  nivel smallint check (nivel between 1 and 3),
  quantidade int not null check (quantidade > 0),
  variedade int not null check (variedade >= 0),
  primary key (codigo, nivel)
);
-- Valores do §7 do MD.
insert into app.metas_especialidades (codigo, nivel, quantidade, variedade) values
  ('primeiro_relato', 1, 1, 0),
  ('cacador_buracos', 1, 3, 0), ('cacador_buracos', 2, 10, 3), ('cacador_buracos', 3, 30, 8),
  ('olho_no_mato', 1, 3, 0), ('olho_no_mato', 2, 10, 3), ('olho_no_mato', 3, 30, 8),
  ('luz_na_rua', 1, 3, 0), ('luz_na_rua', 2, 10, 3), ('luz_na_rua', 3, 30, 8),
  ('rua_limpa', 1, 3, 0), ('rua_limpa', 2, 10, 3), ('rua_limpa', 3, 30, 8),
  ('passo_seguro', 1, 3, 0), ('passo_seguro', 2, 10, 3), ('passo_seguro', 3, 30, 8),
  ('direcao_certa', 1, 3, 0), ('direcao_certa', 2, 10, 3), ('direcao_certa', 3, 30, 8),
  ('guardiao_das_arvores', 1, 2, 0), ('guardiao_das_arvores', 2, 6, 3), ('guardiao_das_arvores', 3, 15, 8),
  ('olho_na_agua', 1, 2, 0), ('olho_na_agua', 2, 6, 3), ('olho_na_agua', 3, 15, 8),
  ('olhar_atento', 1, 3, 0), ('olhar_atento', 2, 10, 3), ('olhar_atento', 3, 30, 8),
  ('fiscal_do_bairro', 1, 5, 0), ('fiscal_do_bairro', 2, 15, 3), ('fiscal_do_bairro', 3, 40, 5),
  ('confirmador', 1, 3, 0), ('confirmador', 2, 10, 3), ('confirmador', 3, 25, 8),
  ('pioneiro', 1, 2, 0), ('pioneiro', 2, 8, 3), ('pioneiro', 3, 20, 6);

alter table app.especialidades enable row level security;
alter table app.metas_especialidades enable row level security;
revoke all on app.especialidades, app.metas_especialidades from public, anon, authenticated;

-- ===== semana local =====
-- Sem "set search_path" de propósito: assim a função é embutida na consulta (só usa pg_catalog).
create function app.semana_local(ts timestamptz) returns date
language sql immutable
as $$
  select pg_catalog.date_trunc('week', pg_catalog.timezone('America/Sao_Paulo', ts))::date
$$;
comment on function app.semana_local(timestamptz) is
  'Convenção da semana dos emblemas (C3): começa na segunda-feira às 00:00 no fuso America/Sao_Paulo '
  '(calendário de Jundiaí) e devolve essa segunda. Domingo 23:59 fica na semana anterior; 28/12/2026 e '
  '03/01/2027 são a mesma semana. A mesma regra vale no banco e nos testes. Convenção irmã: olhar_atento '
  'conta os problemas que estão em "outros" no momento do cálculo; reclassificar move o crédito.';
revoke all on function app.semana_local(timestamptz) from public, anon, authenticated;

-- ===== regra antiga (a dos 10), guardada para a preservação =====
-- Mesma regra de app.selos_usuario. app.selos_usuario continua existindo com a mesma regra
-- (perfil_publico e o 08_rankings dependem dela); a Tarefa 6 a redefine. "not materialized" deixa
-- o filtro por usuario_id descer até cada ramo (o resultado é o mesmo).
create view app.selos_regra_antiga as
with l as not materialized (
  select pl.usuario_id, pl.tipo, p.categoria, p.bairro_id
    from public.pontos_lancamentos pl
    join public.perfis u on u.id = pl.usuario_id and not u.banido
    left join public.problemas p on p.id = pl.problema_id
)
select usuario_id, 'primeiro_relato'::text as selo
  from l where tipo = 'relato' group by usuario_id
union all
select usuario_id, 'cacador_buracos'
  from l where tipo = 'relato' and categoria = 'buraco'
 group by usuario_id having count(*) >= 10
union all
select usuario_id, 'olho_no_mato'
  from l where tipo = 'relato' and categoria = 'mato_alto'
 group by usuario_id having count(*) >= 10
union all
select usuario_id, 'fiscal_do_bairro'
  from (select usuario_id, bairro_id, count(*) n
          from l where tipo = 'relato' and bairro_id is not null
         group by usuario_id, bairro_id) b
 group by usuario_id having max(n) >= 10
union all
select usuario_id, 'confirmador'
  from l where tipo in ('confirmacao', 'estorno_confirmacao')
 group by usuario_id
having count(*) filter (where tipo = 'confirmacao')
     - count(*) filter (where tipo = 'estorno_confirmacao') >= 10
union all
select usuario_id, 'pioneiro'
  from l where tipo = 'pioneiro' group by usuario_id having count(*) >= 10;
revoke all on app.selos_regra_antiga from public, anon, authenticated;

-- Função à parte (não embutida por causa do "set"): só é planejada e executada quando o nível
-- calculado é 0, e aí o filtro pelo selo deixa só o ramo daquele código.
create function app.tem_selo_antigo(p_usuario uuid, p_selo text) returns boolean
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select exists (select 1 from app.selos_regra_antiga ra where ra.usuario_id = p_usuario and ra.selo = p_selo)
$$;
revoke all on function app.tem_selo_antigo(uuid, text) from public, anon, authenticated;

-- ===== contribuições: uma linha por (usuário, código, problema) =====
-- Sem CTE de propósito: o filtro por usuario_id desce até cada ramo.
create view app.contribuicoes as
-- Crédito 'relato' (um por pessoa e problema), lido uma vez e repartido em três códigos:
-- a especialidade da categoria ATUAL do problema (olhar_atento = 'outros' agora; reclassificar move
-- o crédito), primeiro_relato e fiscal_do_bairro (este só com bairro). data = o primeiro relato da
-- pessoa no problema.
select r.usuario_id, x.codigo, r.problema_id, r.categoria, r.bairro_id, r.data
  from (select pl.usuario_id, pl.problema_id, p.categoria, p.bairro_id,
               coalesce((select min(rl.criado_em) from public.relatos rl
                          where rl.problema_id = pl.problema_id and rl.usuario_id = pl.usuario_id),
                        min(pl.criado_em)) as data
          from public.pontos_lancamentos pl
          join public.perfis u on u.id = pl.usuario_id and not u.banido
          join public.problemas p on p.id = pl.problema_id
         where pl.tipo = 'relato'
         group by pl.usuario_id, pl.problema_id, p.categoria, p.bairro_id) r
 cross join lateral (
   select e.codigo from app.especialidades e where e.categoria = r.categoria
   union all select 'primeiro_relato'::text
   union all select 'fiscal_do_bairro'::text where r.bairro_id is not null) x
union all
-- pioneiro: crédito 'pioneiro', com a data do primeiro relato.
select pl.usuario_id, 'pioneiro', pl.problema_id, p.categoria, p.bairro_id,
       coalesce((select min(r.criado_em) from public.relatos r
                  where r.problema_id = pl.problema_id and r.usuario_id = pl.usuario_id),
                min(pl.criado_em))
  from public.pontos_lancamentos pl
  join public.perfis u on u.id = pl.usuario_id and not u.banido
  join public.problemas p on p.id = pl.problema_id
 where pl.tipo = 'pioneiro'
 group by pl.usuario_id, pl.problema_id, p.categoria, p.bairro_id
union all
-- confirmador: confirmacao − estorno_confirmacao > 0 por (usuário, problema). O estorno de um
-- ciclo anula a confirmação daquele ciclo; data = a confirmação não estornada mais recente.
select pl.usuario_id, 'confirmador', pl.problema_id, p.categoria, p.bairro_id,
       max(pl.criado_em) filter (where pl.tipo = 'confirmacao' and not exists (
         select 1 from public.pontos_lancamentos x
          where x.usuario_id = pl.usuario_id and x.problema_id = pl.problema_id
            and x.ciclo = pl.ciclo and x.tipo = 'estorno_confirmacao'))
  from public.pontos_lancamentos pl
  join public.perfis u on u.id = pl.usuario_id and not u.banido
  join public.problemas p on p.id = pl.problema_id
 where pl.tipo in ('confirmacao', 'estorno_confirmacao')
 group by pl.usuario_id, pl.problema_id, p.categoria, p.bairro_id
having count(*) filter (where pl.tipo = 'confirmacao')
     - count(*) filter (where pl.tipo = 'estorno_confirmacao') > 0;
revoke all on app.contribuicoes from public, anon, authenticated;

-- ===== emblemas de uma pessoa (interna) =====
-- 13 linhas na ordem. nivel = maior n com total >= quantidade(k) e variedade >= variedade(k) para todo
-- k <= n. No fiscal_do_bairro vale o bairro de maior nível (desempate: maior total, maior variedade);
-- o bairro nunca sai da função. Quem tinha o selo pela regra antiga fica no mínimo no nível 1.
create function app.emblemas_de(p_usuario uuid)
returns table (codigo text, nivel int, total int, variedade int,
               prox_quantidade int, prox_variedade int, conquistado_em timestamptz)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  with c as (
    -- grupo: o bairro no fiscal, 0 nos demais; dim: a categoria no fiscal, a semana nos demais
    select c.codigo,
           case when c.codigo = 'fiscal_do_bairro' then c.bairro_id else 0 end as grupo,
           c.problema_id, c.data,
           case when c.codigo = 'fiscal_do_bairro' then c.categoria::text
                else app.semana_local(c.data)::text end as dim
      from app.contribuicoes c
     where c.usuario_id = p_usuario
  ),
  marcado as (
    select c.*,
           row_number() over (partition by c.codigo, c.grupo, c.dim order by c.data, c.problema_id) = 1 as dim_nova
      from c
  ),
  acum as (
    -- total e variedade acumulados na ordem do tempo, para achar a contribuição que fechou cada meta
    select m.codigo, m.grupo, m.data,
           count(*) over w as tot,
           count(*) filter (where m.dim_nova) over w as var
      from marcado m
    window w as (partition by m.codigo, m.grupo order by m.data, m.problema_id rows unbounded preceding)
  ),
  grupos as (
    select a.codigo, a.grupo, max(a.tot)::int as total, max(a.var)::int as variedade, max(a.data) as ultima
      from acum a
     group by a.codigo, a.grupo
  ),
  niveis as (
    select g.*,
           coalesce((select min(mt.nivel) - 1 from app.metas_especialidades mt
                      where mt.codigo = g.codigo
                        and not (g.total >= mt.quantidade and g.variedade >= mt.variedade)),
                    (select max(mt.nivel) from app.metas_especialidades mt where mt.codigo = g.codigo),
                    0)::int as nivel
      from grupos g
  ),
  escolhido as (
    select distinct on (n.codigo) n.*
      from niveis n
     order by n.codigo, n.nivel desc, n.total desc, n.variedade desc, n.grupo
  ),
  -- para cada meta, a primeira contribuição (no grupo escolhido) em que ela passou a valer
  fechos as (
    select a.codigo, mt.nivel, min(a.data) as data
      from acum a
      join escolhido s on s.codigo = a.codigo and s.grupo = a.grupo
      join app.metas_especialidades mt
        on mt.codigo = a.codigo and mt.nivel <= s.nivel
       and a.tot >= mt.quantidade and a.var >= mt.variedade
     group by a.codigo, mt.nivel
  ),
  base as (
    select e.codigo, e.ordem,
           coalesce(s.nivel, 0) as nivel_calc,
           coalesce(s.total, 0) as total,
           coalesce(s.variedade, 0) as variedade,
           s.grupo, s.ultima
      from app.especialidades e
      left join escolhido s on s.codigo = e.codigo
  ),
  final as (
    -- a regra antiga só é lida onde o nível calculado é 0
    select b.*,
           case when b.nivel_calc < 1
                 and app.tem_selo_antigo(p_usuario, b.codigo)
                then 1 else b.nivel_calc end as nivel
      from base b
  )
  select f.codigo,
         f.nivel,
         f.total,
         f.variedade,
         prox.quantidade,
         prox.variedade,
         case
           when f.nivel = 0 then null
           when f.nivel_calc < f.nivel then f.ultima
           else (select max(fx.data) from fechos fx where fx.codigo = f.codigo and fx.nivel <= f.nivel)
         end
    from final f
    left join app.metas_especialidades prox on prox.codigo = f.codigo and prox.nivel = f.nivel + 1
   order by f.ordem
$$;
revoke all on function app.emblemas_de(uuid) from public, anon, authenticated;

-- ===== exposição para o titular =====
create function public.meus_emblemas()
returns table (codigo text, nivel int, total int, variedade int,
               prox_quantidade int, prox_variedade int, conquistado_em timestamptz)
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'nao_autenticado';
  end if;
  return query select * from app.emblemas_de(v_uid);
end;
$$;
revoke all on function public.meus_emblemas() from public, anon;
grant execute on function public.meus_emblemas() to authenticated;
