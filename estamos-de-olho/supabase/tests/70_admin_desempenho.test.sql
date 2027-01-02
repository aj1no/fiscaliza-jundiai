begin;
\ir _helpers.psql
select plan(24);

-- Lote 11A: as funções reescritas para o volume dão a mesma resposta que a regra que já existia.
select tests.em('2026-12-22 15:30-03');

-- ===== a busca: lower(t) ~ app.padrao_busca(q) é strpos(app.sem_acento(t), q) > 0 =====
create table tests.textos (t text);
insert into tests.textos values ('Buraco na Rua São João, nº 12'), ('ILUMINAÇÃO APAGADA À NOITE'), ('50% de desconto_no asfalto'), ('a.b*c+d?e^f$g|h'),
  ('(parênteses) [colchetes] {chaves} \ barra'), ('Ñandu ýpê ÿ Ÿ ß İstanbul'), ('äëïöü ÂÊÎÔÛ ãõ å'), ('linha um
linha dois'), (''), (null), (normalize('Ação no córrego', NFD)), ('“aspas” – travessão… 😀'), ('abc'), ('a-b-c'), ('\d+ \1 \m');
create table tests.buscas (q text);
insert into tests.buscas
select distinct app.sem_acento(substr(t, i, n)) from tests.textos cross join generate_series(1, 40) i cross join generate_series(1, 6) n where length(substr(t, i, n)) > 0;
insert into tests.buscas values ('.'), ('%'), ('_'), ('.*'), ('\'), ('['), ('^'), ('$'), ('|'), ('()'), ('{2}'), ('-'), ('nada disso'), ('a|b'), ('[a-z]'), ('\d') ;
select cmp_ok((select count(*) from tests.textos cross join tests.buscas where strpos(app.sem_acento(t), q) > 0), '>', 400::bigint, 'busca: há pares que casam');
select is((select count(*) from tests.textos cross join tests.buscas where (strpos(app.sem_acento(t), q) > 0) is distinct from (lower(t) ~ app.padrao_busca(q))), 0::bigint,
  'busca: a expressão acha exatamente o que a busca sem acento achava');
select is(app.padrao_busca(null), null, 'busca: sem texto, sem expressão');

-- ===== o nível: app.niveis_de e app.emblemas_de =====
create function tests.sorte(variadic p text[]) returns float8 language sql immutable as $$ select (hashtext(array_to_string(p, ':')) & 65535) / 65536.0 $$;
create table tests.gente as select n, tests.criar_usuario('nivel_' || n) as id from generate_series(1, 24) n;
create table tests.locais as
with p as (
  insert into public.problemas (categoria, ponto, bairro_id, status, criado_em, publicado_em)
  select (enum_range(null::public.categoria))[1 + n % 4], app.ponto_de(tests.lat(n * 50), tests.lng()), case when n % 7 > 0 then (select b.id from public.bairros b order by b.id offset n % 3 limit 1) end,
         'aberto', app.agora() - n * interval '1 day', app.agora() - n * interval '1 day' from generate_series(1, 90) n returning id, criado_em
) select row_number() over (order by criado_em desc) as n, id, criado_em from p;
-- quem contribuiu pouco, médio e muito; alguns créditos sem o relato, outros com o relato de outra data
insert into public.relatos (problema_id, ciclo, usuario_id, categoria, ponto, descricao, criado_em)
select l.id, 1, g.id, pr.categoria, pr.ponto, 'Teste.', l.criado_em - interval '9 days' from tests.gente g join tests.locais l on tests.sorte('a', g.n::text, l.n::text) < g.n / 40.0 join public.problemas pr on pr.id = l.id where tests.sorte('b', g.n::text, l.n::text) < 0.7;
insert into public.pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
select g.id, l.id, 1, t.tipo, 5, l.criado_em + interval '1 hour' from tests.gente g cross join tests.locais l
  cross join lateral (values ('relato', 0.9), ('pioneiro', 0.3), ('confirmacao', 0.6)) t(tipo, chance) where tests.sorte(t.tipo, g.n::text, l.n::text) < g.n / 30.0 * t.chance;
-- estornos: no mesmo ciclo, e em outro com confirmação a mais
insert into public.pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
select pl.usuario_id, pl.problema_id, c, 'estorno_confirmacao', -5, pl.criado_em + interval '1 day' from public.pontos_lancamentos pl join tests.gente g on g.id = pl.usuario_id join tests.locais l on l.id = pl.problema_id cross join generate_series(1, 2) c
 where pl.tipo = 'confirmacao' and tests.sorte('c', g.n::text, l.n::text, c::text) < 0.15;
insert into public.pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
select pl.usuario_id, pl.problema_id, 2, 'confirmacao', 5, pl.criado_em + interval '20 days' from public.pontos_lancamentos pl join tests.gente g on g.id = pl.usuario_id join tests.locais l on l.id = pl.problema_id
 where pl.tipo = 'confirmacao' and tests.sorte('d', g.n::text, l.n::text) < 0.3;
update public.perfis set banido = true where id = (select id from tests.gente where n = 23);
update public.perfis set em_observacao = true where id = (select id from tests.gente where n = 22);

create function tests.niveis_diferentes() returns bigint language sql as $$
  select count(*) from ((select g.n, e.codigo, e.nivel from tests.gente g cross join lateral app.emblemas_de(g.id) e except all select g.n, e.codigo, e.nivel from tests.gente g cross join lateral app.niveis_de(g.id) e)
              union all (select g.n, e.codigo, e.nivel from tests.gente g cross join lateral app.niveis_de(g.id) e except all select g.n, e.codigo, e.nivel from tests.gente g cross join lateral app.emblemas_de(g.id) e)) x
$$;
select is(tests.niveis_diferentes(), 0::bigint, 'nível: o mesmo de app.emblemas_de, conta por conta');
select cmp_ok((select count(distinct (e.codigo, e.nivel)) from tests.gente g cross join lateral app.emblemas_de(g.id) e where e.nivel > 0), '>=', 8::bigint, 'nível: o caso passa por vários emblemas e níveis');
select is((select count(*) from tests.gente g cross join lateral app.niveis_de(g.id) e where g.n = 23 and e.nivel > 0), 0::bigint, 'nível: a conta banida não tem');
update app.metas_especialidades set quantidade = quantidade + 2, variedade = variedade + 1 where codigo in (select codigo from app.metas_especialidades group by 1 having count(*) > 1);
select is(tests.niveis_diferentes(), 0::bigint, 'nível: com outras metas, também');
select cmp_ok((select count(*) from tests.gente g cross join lateral app.niveis_de(g.id) e where e.nivel = 1 and app.tem_selo_antigo(g.id, e.codigo)), '>', 0::bigint, 'nível: o caso tem quem fica no nível 1 pela regra antiga');

-- ===== a fila adiada: cada conta marcada uma vez, e todas refeitas =====
set constraints app.emblemas_drenar deferred;
delete from public.pontos_lancamentos where usuario_id in (select id from tests.gente where n <= 20) and tipo = 'relato';
select cmp_ok((select count(*) from app.emblemas_pendentes), '>', 5::bigint, 'fila dos emblemas: várias contas esperam o fim da transação');
set constraints app.emblemas_drenar immediate;
select is((select count(*) from app.emblemas_pendentes), 0::bigint, 'fila dos emblemas: esvaziada');
select is((select count(*) from tests.gente g cross join lateral app.niveis_de(g.id) e left join app.emblemas_nivel n on n.usuario_id = g.id and n.codigo = e.codigo where g.n <> 23 and coalesce(n.nivel, 0) <> e.nivel and g.n <= 20 and e.codigo = 'primeiro_relato'), 0::bigint,
  'fila dos emblemas: todas foram refeitas');

-- ===== a regra da conta nova: liga quando há contas antigas bastantes =====
update public.perfis set criado_em = app.agora() - interval '30 days' where id in (select id from tests.gente where n <= 9 or n >= 22);
create table tests.antigas as select count(*) as n from public.perfis pf where not pf.banido and not pf.em_observacao and not pf.excluido and pf.criado_em <= app.agora() - interval '7 days';
update public.config set valor = 7 where chave = 'obs_conta_nova_dias';
create function tests.com_base(p_base numeric) returns boolean language plpgsql as $$
begin
  update public.config set valor = p_base where chave = 'obs_base_contas_antigas';
  return app.regra_conta_nova_ativa();
end;
$$;
select is((select array_agg(tests.com_base(a.n + d) order by d) from tests.antigas a cross join generate_series(-1, 1) d), array[true, true, false], 'conta nova: liga no número exato de contas antigas, sem a banida nem a em observação');
update public.config set valor = 0 where chave = 'obs_conta_nova_dias';
select is(tests.com_base(1), false, 'conta nova: com zero dias, desligada');

-- ===== o período: o dia é o de São Paulo, do primeiro ao último instante =====
update public.problemas set criado_em = '2026-03-01 00:00:00-03' where id = (select id from tests.locais where n = 1);
update public.problemas set criado_em = '2026-02-28 23:59:59.999-03' where id = (select id from tests.locais where n = 2);
update public.problemas set criado_em = '2026-03-31 23:59:59.999-03' where id = (select id from tests.locais where n = 3);
update public.problemas set criado_em = '2026-04-01 00:00:00-03' where id = (select id from tests.locais where n = 4);
select is((select array_agg(l.n order by l.n) from app.admin_recorte_base('{"de":"2026-03-01","ate":"2026-03-31"}') r join tests.locais l on l.id = r.problema_id where l.n <= 4), array[1, 3]::bigint[], 'período: inclui os dois dias das pontas, e só eles');

-- ===== a busca na lista de ocorrências =====
create function tests.achados(p_busca text) returns bigint language sql as $$
  select count(*) from app.admin_lista_posicoes(jsonb_build_object('de', '2026-08-01', 'ate', '2026-12-22', 'aba', 'todas', 'dias', 0, 'busca', p_busca), null, 'registro', -1)
$$;
insert into public.relatos (problema_id, ciclo, usuario_id, categoria, ponto, descricao, oculto, criado_em)
select l.id, 3, (select id from tests.gente where n = 1), 'buraco', app.ponto_de(tests.lat(0), tests.lng()), d.t, d.o, app.agora()
  from (values (10, normalize('Córrego cheio', NFD), false), (11, 'Vazão de 100%', false), (12, 'Córrego escondido', true)) d(n, t, o) join tests.locais l on l.n = d.n;
select is(tests.achados('corrego'), 1::bigint, 'lista: acha o texto gravado com o acento separado, e não acha o relato ocultado');
select is(tests.achados('100%'), 1::bigint, 'lista: % é texto');
select is(tests.achados('1.0%'), 0::bigint, 'lista: o ponto não vale por qualquer letra');

-- ===== a busca no histórico: o maior motivo possível tem 500 letras =====
insert into app.admin_auditoria (acao, objeto_tipo, motivo) values ('nota', 'problema', repeat('ação, ', 83) || 'çé');
select is((select count(*) from app.auditoria_recorte(jsonb_build_object('busca', repeat('ação, ', 83) || 'çé'))), 1::bigint, 'histórico: acha pelo motivo inteiro, de 500 letras');
select is((select count(*) from app.auditoria_recorte(jsonb_build_object('busca', repeat('a', 1001)))), 0::bigint, 'histórico: o texto que não cabe em nenhum campo não acha nada');
select lives_ok($$ select * from app.auditoria_recorte(jsonb_build_object('busca', repeat('a', 100000))) $$, 'histórico: um texto enorme não vira expressão');

-- ===== índices e acesso =====
select has_index('public', 'confirmacoes_resolucao', 'confirmacoes_resolucao_problema', array['problema_id', 'ciclo'], 'índice das confirmações de uma ocorrência');
select hasnt_index('public', 'relatos', 'relatos_usuario_criado_idx', 'sem o índice repetido de relatos');
select has_index('public', 'relatos', 'relatos_usuario_criado_em', array['usuario_id', 'criado_em'], 'o outro ficou');
select is((select count(*) from unnest(array['app.padrao_busca(text)', 'app.niveis_de(uuid)', 'app.admin_lista_posicoes(jsonb, uuid, text, int)']) f cross join unnest(array['anon', 'authenticated']) r
            where has_function_privilege(r, f, 'execute')), 0::bigint, 'as funções novas são só do servidor');

select * from finish();
rollback;
