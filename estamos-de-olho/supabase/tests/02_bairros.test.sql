begin;
\ir _helpers.psql
select plan(3);
delete from bairros;
insert into bairros(nome, geom, centro) values
  ('Teste Centro', ST_Multi(ST_Buffer(ST_SetSRID(ST_MakePoint(-46.8978,-23.1857),4326)::geography, 500)::geometry), null),
  ('Teste Ponto',  null, ST_SetSRID(ST_MakePoint(-46.80,-23.10),4326)::geography);
select is((select nome from bairros where id = app.bairro_de(ST_SetSRID(ST_MakePoint(-46.8978,-23.1857),4326)::geography)), 'Teste Centro', 'dentro do poligono');
select is((select nome from bairros where id = app.bairro_de(ST_SetSRID(ST_MakePoint(-46.801,-23.101),4326)::geography)), 'Teste Ponto', 'reserva pelo centro mais próximo');
select is(app.bairro_de(ST_SetSRID(ST_MakePoint(-40,-10),4326)::geography), null, 'longe de tudo: sem bairro');
select * from finish();
rollback;
