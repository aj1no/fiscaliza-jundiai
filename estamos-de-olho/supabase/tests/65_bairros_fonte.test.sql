begin;
\ir _helpers.psql
select plan(12);

-- De onde vem cada contorno de bairro, para o mapa do painel dar o crédito certo (lote 05, parte C3).
select tests.em('2026-12-24 12:00-03');
update config set valor = 1 where chave = 'admin_exige_mfa';
update bairros set geom = null where id >= 9001; -- a semente das provas, se houver
select tests.criar_usuario('a65_mapa', true, '2026-01-01') as u \gset
insert into app.admin_equipe (usuario_id, email, nome, perfil, convite)
select id, email, 'Mapa', 'personalizado', 'vinculado' from auth.users where id = :'u' returning id as m \gset
insert into app.admin_permissoes (membro_id, area, ler) values (:'m', 'mapa', true);
select set_config('request.jwt.claims', json_build_object('sub', :'u', 'role', 'authenticated', 'aal', 'aal2')::text, true);

select is((select array_agg(distinct fonte) from bairros where id < 9001), '{osm}', 'todo o cadastro real é do OpenStreetMap');
select is(admin_bairros_contornos()->'fontes', '["osm"]', 'no cadastro real, os contornos são só do OpenStreetMap');
select is(array(select jsonb_object_keys(admin_bairros_contornos()) order by 1), '{features,fontes,type}', 'o resto da resposta não muda');

insert into bairros (id, nome, geom, fonte) select 99001, 'Teste A', geom, 'geojundiai' from bairros where geom is not null limit 1;
select is(admin_bairros_contornos()->'fontes', '["geojundiai", "osm"]', 'com contornos das duas fontes, as duas, sem repetir');
update bairros set geom = null where fonte = 'osm' or id < 9001;
select is(admin_bairros_contornos()->'fontes', '["geojundiai"]', 'fonte sem nenhum contorno à mostra não entra');
update bairros set geom = null;
select is(admin_bairros_contornos()->'fontes', '[]', 'sem contorno nenhum, lista vazia');

insert into bairros (id, nome) values (99002, 'Teste B');
select is((select fonte from bairros where id = 99002), null, 'bairro novo sem fonte fica sem fonte: não vira OpenStreetMap');
select g as quadrado from (select 'SRID=4326;MULTIPOLYGON(((-46.9 -23.2,-46.8 -23.2,-46.8 -23.1,-46.9 -23.2)))'::text g) x \gset
update bairros set geom = :'quadrado' where id = 99002;
select is(admin_bairros_contornos()->'fontes', '["nao_informada"]', 'e o painel sabe que a fonte dele não foi informada');
update bairros set geom = :'quadrado' where id = (select min(id) from bairros);
select is((select fonte from bairros where id = (select min(id) from bairros)), null, 'contorno trocado sem dizer a fonte: a antiga não vale para ele');
update bairros set geom = :'quadrado', fonte = 'geojundiai' where id = 99001 or id = (select max(id) from bairros where id < 9001);
select is((select fonte from bairros where id = (select max(id) from bairros where id < 9001)), 'geojundiai', 'contorno trocado dizendo a fonte nova: vale a nova');
update bairros set nome = nome || ' X', geom = geom where id = (select max(id) from bairros where id < 9001);
select is((select fonte from bairros where id = (select max(id) from bairros where id < 9001)), 'geojundiai', 'o mesmo contorno não perde a fonte');
select throws_ok($$ insert into bairros (id, nome, fonte) values (99003, 'Teste C', 'outra') $$, '23514', null, 'fonte desconhecida é recusada');

select * from finish();
rollback;
