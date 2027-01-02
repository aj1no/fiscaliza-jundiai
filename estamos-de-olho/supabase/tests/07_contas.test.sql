begin;
\ir _helpers.psql
select plan(126);

-- estes testes dependem dos limiares: fixamos explicitamente
update config set valor = 3 where chave = 'relatos_para_publicar';
update config set valor = 3 where chave = 'confirmacoes_para_resolver';
update config set valor = 60 where chave = 'dias_expirar_pendente';
select tests.em('2026-12-10 15:00+00');

-- p_n usuários novos relatam no mesmo ponto; devolve o id do problema
create function tests.n_relatos(p_cat public.categoria, p_norte_m float8, p_n int) returns uuid
language plpgsql as $$
declare
  v_id uuid;
begin
  for i in 1..p_n loop
    v_id := tests.relatar_em(tests.criar_usuario('nr_' || substr(gen_random_uuid()::text, 1, 8)), p_cat, p_norte_m);
  end loop;
  return v_id;
end;
$$;

select tests.criar_usuario('adm') as adm \gset
update perfis set admin = true where id = :'adm';

-- ===== apelido =====
select tests.criar_usuario(null) as novo \gset
-- e-mail não confirmado
select tests.criar_usuario(null, false) as novo2 \gset
select tests.como(:'novo');
select lives_ok($$select definir_apelido('Ana')$$, 'define apelido');
select tests.como(:'novo2');
select throws_ok($$select definir_apelido('ana')$$, 'apelido_em_uso', 'colisão sem diferenciar maiúsculas');
select throws_ok($$select definir_apelido('a b')$$, 'apelido_invalido', 'espaço');
select throws_ok($$select definir_apelido('ab')$$, 'apelido_invalido', 'curto');
select throws_ok($$select definir_apelido(repeat('a', 21))$$, 'apelido_invalido', '21 caracteres');
select throws_ok($$select definir_apelido(null)$$, 'apelido_invalido', 'nulo');
select throws_ok($$select definir_apelido('ana!')$$, 'apelido_invalido', 'símbolo');
select lives_ok($$select definir_apelido('joão_1')$$, 'acentos; e-mail não confirmado pode');
select lives_ok($$select definir_apelido(repeat('b', 20))$$, '20 caracteres; troca de apelido');
select lives_ok($$select definir_apelido('j.o-ão')$$, 'ponto e hífen');
select tests.como(:'novo');
select lives_ok($$select definir_apelido('ANA')$$, 'mudar a caixa do próprio apelido');
select tests.como_admin_db();
select is((select apelido::text from perfis where id = :'novo'), 'ANA');
select is((select apelido::text from perfis where id = :'novo2'), 'j.o-ão');
select tests.como_anon();
select throws_ok($$select definir_apelido('anonimo')$$, 'nao_autenticado');
select tests.como_admin_db();

-- ===== excluir conta =====
select tests.criar_usuario('ea') as ea \gset
select tests.criar_usuario('eb') as eb \gset
select tests.criar_usuario('ec') as ec \gset
select tests.relatar_em(:'ea', 'buraco', 0) as pe \gset
select tests.relatar_em(:'eb', 'buraco', 0);
select tests.relatar_em(:'ec', 'buraco', 0);
-- pendente
select tests.relatar_em(:'ea', 'arvore', 9000) as pv \gset
select is((select status::text from problemas where id = :'pe'), 'aberto', 'pré: aberto');
select tests.como(:'ec');
select lives_ok($$select excluir_minha_conta()$$, 'exclui a própria conta');
select tests.como_admin_db();
select is((select apelido::text from perfis where id = :'ec'), null, 'perfil sem apelido');
select is((select excluido from perfis where id = :'ec'), true, 'perfil excluído');
select is((select count(*) from auth.users where id = :'ec'), 0::bigint, 'auth.users sem a linha');
select is((select status::text from problemas where id = :'pe'), 'aberto', 'status do problema não muda');
select is(app.relatores_validos(:'pe', 1), 3, 'relato da conta excluída ainda conta');
select is((select count(*) from relatos where usuario_id = :'ec'), 1::bigint, 'relato fica');
select is((select count(*) from pontos_lancamentos where usuario_id = :'ec'), 1::bigint, 'lançamento fica');
select is((select count(*) from pg_constraint
            where confrelid = 'auth.users'::regclass and connamespace = 'public'::regnamespace),
          0::bigint, 'nenhuma FK de public para auth.users');
select tests.como(:'ec');
select throws_ok($$select definir_apelido('volta')$$, 'conta_excluida', 'excluída não define apelido');
select throws_ok($$select relatar('mato_alto', tests.lat(0), tests.lng(), tests.lat(0), tests.lng(), p_precisao_m => 12)$$,
                 'conta_excluida', 'excluída não relata');
-- conta excluída vê o mapa como anon: sem pendentes
select is((select count(*) from problemas_no_mapa() where status = 'pendente'), 0::bigint, 'excluída não vê pendentes no mapa');
select throws_ok(format($$select detalhe_problema(%L)$$, :'pv'), 'nao_encontrado', 'excluída: detalhe de pendente');
select is((select count(*) from problemas_no_mapa() where id = :'pe'), 1::bigint, 'excluída vê aberto');
select tests.como(:'ea');
select is((select count(*) from problemas_no_mapa() where id = :'pv'), 1::bigint, 'conta ativa vê pendente');
select is((detalhe_problema(:'pv'))->>'status', 'pendente', 'conta ativa: detalhe de pendente');
select tests.como_anon();
select throws_ok($$select excluir_minha_conta()$$, 'nao_autenticado');
select tests.como_admin_db();

-- ===== denunciar =====
select id as rel_ea from relatos where usuario_id = :'ea' and problema_id = :'pe' \gset
select tests.como(:'eb');
select lives_ok(format($$select denunciar(%L, 'ofensivo')$$, :'rel_ea'), 'denuncia');
select lives_ok(format($$select denunciar(%L, repeat('x', 300))$$, :'rel_ea'), 'motivo de 300 caracteres');
select throws_ok(format($$select denunciar(%L, repeat('x', 301))$$, :'rel_ea'), '23514', null, 'motivo com mais de 300');
select throws_ok(format($$select denunciar(%L, 'x')$$, gen_random_uuid()), 'nao_encontrado', 'relato inexistente');
select tests.como_anon();
select throws_ok(format($$select denunciar(%L, 'x')$$, :'rel_ea'), 'nao_autenticado');
select tests.como_admin_db();
select is((select count(*) from denuncias where relato_id = :'rel_ea' and usuario_id = :'eb'), 2::bigint, 'denúncias gravadas');

-- ===== ocultar relato =====
select tests.como(:'ea');
select relatar('mato_alto', tests.lat(5000), tests.lng(), tests.lat(5000), tests.lng(), 'texto ruim', p_precisao_m => 12) as po \gset
select tests.como_admin_db();
select tests.n_relatos('mato_alto', 5000, 2);
select id as rel_ruim from relatos where problema_id = :'po' and usuario_id = :'ea' \gset
select is(jsonb_array_length(detalhe_problema(:'po')->'descricoes'), 1, 'pré: descrição aparece');
select is((detalhe_problema(:'po')->'descricoes'->0->>'relato_id')::uuid, :'rel_ruim'::uuid, 'descrição traz o relato_id');
select tests.como(:'eb');
select throws_ok(format($$select admin_ocultar_relato(%L)$$, :'rel_ruim'), 'sem_permissao');
select tests.como(:'adm');
select lives_ok(format($$select admin_ocultar_relato(%L)$$, :'rel_ruim'), 'admin oculta');
select throws_ok(format($$select admin_ocultar_relato(%L)$$, gen_random_uuid()), 'nao_encontrado');
select tests.como_admin_db();
select is((select oculto from relatos where id = :'rel_ruim'), true);
select is(jsonb_array_length(detalhe_problema(:'po')->'descricoes'), 0, 'relato oculto some de descricoes');

-- ===== limiares crescentes (spec §6.3.1) =====
-- pendente com 2
select tests.n_relatos('buraco', 3000, 2) as l1 \gset
-- aberto com 3
select tests.n_relatos('buraco', 4000, 3) as l2 \gset
select tests.como(:'adm');
select is(admin_definir_limiar('relatos_para_publicar', 5), 0, 'subir o limiar: nada muda na hora');
select tests.como_admin_db();
select is((select valor from config where chave = 'relatos_para_publicar'), 5::numeric, 'config atualizada');
select is((select status::text from problemas where id = :'l2'), 'aberto', 'aberto continua aberto');
select is((select limiar_publicacao from problemas where id = :'l2'), 3, 'aberto mantém o limiar gravado');
select tests.n_relatos('buraco', 3000, 2); -- 3º e 4º
select is((select status::text from problemas where id = :'l1'), 'pendente', '3º e 4º relatos não publicam');
select tests.n_relatos('buraco', 3000, 1); -- 5º
select is((select status::text from problemas where id = :'l1'), 'aberto', '5º relato publica');
select is((select limiar_publicacao from problemas where id = :'l1'), 5, 'publicado com limiar 5');

-- pendente com 4 sob limiar 5
select tests.n_relatos('buraco', 6000, 4) as l3 \gset
select is((select status::text from problemas where id = :'l3'), 'pendente', 'pré: 4 de 5');
select tests.como(:'adm');
select is(admin_definir_limiar('relatos_para_publicar', 4), 1, 'baixar o limiar publica na hora');
select tests.como_admin_db();
select is((select status::text from problemas where id = :'l3'), 'aberto', 'publicado');
select is((select limiar_publicacao from problemas where id = :'l3'), 4, 'publicado com limiar 4');
select is((select count(*) from eventos where problema_id = :'l3' and tipo = 'publicado'), 1::bigint, 'evento publicado');
select is((select sum(pontos)::int from pontos_lancamentos where problema_id = :'l3'), 45, '4 × 10 + pioneiro 5');

select tests.criar_usuario('k1') as k1 \gset
select tests.criar_usuario('k2') as k2 \gset
select tests.criar_usuario('k3') as k3 \gset
select tests.criar_usuario('k4') as k4 \gset
select tests.criar_usuario('k5') as k5 \gset
select tests.problema_aberto('arvore') as lc \gset
select tests.confirmar_em(:'k1', :'lc');
select tests.confirmar_em(:'k2', :'lc');
select tests.como(:'adm');
select is(admin_definir_limiar('confirmacoes_para_resolver', 5), 0, 'subir limiar de resolução: nada muda');
select tests.como_admin_db();
select is(tests.confirmar_em(:'k3', :'lc'), 'aberto'::status_problema, '3ª confirmação não resolve');
select is(tests.confirmar_em(:'k4', :'lc'), 'aberto'::status_problema, '4ª confirmação não resolve');
select is(tests.confirmar_em(:'k5', :'lc'), 'resolvido'::status_problema, '5ª confirmação resolve');
select is((select limiar_resolucao from ciclos where problema_id = :'lc' and numero = 1), 5, 'resolvido com limiar 5');

select tests.problema_aberto('vazamento_esgoto') as ld \gset
select tests.confirmar_em(:'k1', :'ld');
select tests.confirmar_em(:'k2', :'ld');
select tests.como(:'adm');
select is(admin_definir_limiar('confirmacoes_para_resolver', 2), 1, 'baixar para 2 resolve na hora');
select tests.como_admin_db();
select is((select status::text from problemas where id = :'ld'), 'resolvido', 'resolvido');
select is((select limiar_resolucao from ciclos where problema_id = :'ld' and numero = 1), 2, 'resolvido com limiar 2');
select is((select count(*) from pontos_lancamentos where problema_id = :'ld' and tipo = 'confirmacao'), 2::bigint, '+5 para as 2 confirmações');
select is((select count(*) from eventos where problema_id = :'ld' and tipo = 'resolvido'), 1::bigint, 'evento resolvido');

select is((select array_agg(array[valor_antigo, valor_novo] order by id) from config_historico),
          '{{3,5},{5,4},{3,5},{5,2}}'::numeric[], 'histórico: valor antigo e novo');
select is((select array_agg(chave order by id) from config_historico),
          array['relatos_para_publicar','relatos_para_publicar','confirmacoes_para_resolver','confirmacoes_para_resolver'],
          'histórico: chaves');
select is((select count(*) from config_historico where alterado_por = :'adm' and alterado_em = app.agora()), 4::bigint, 'histórico: quem e quando');

select tests.como(:'eb');
select throws_ok($$select admin_definir_limiar('relatos_para_publicar', 4)$$, 'sem_permissao');
select tests.como_anon();
select throws_ok($$select admin_definir_limiar('relatos_para_publicar', 4)$$, 'nao_autenticado');
select tests.como(:'adm');
select throws_ok($$select admin_definir_limiar('relatos_para_publicar', 1)$$, 'config_invalida', 'valor 1');
select throws_ok($$select admin_definir_limiar('relatos_para_publicar', 51)$$, 'config_invalida', 'valor 51');
select throws_ok($$select admin_definir_limiar('relatos_para_publicar', null)$$, 'config_invalida', 'valor nulo');
select throws_ok($$select admin_definir_limiar('raio_presenca_m', 10)$$, 'config_invalida', 'chave não permitida');
select throws_ok($$select admin_definir_limiar(null, 10)$$, 'config_invalida', 'chave nula');
select lives_ok($$select admin_definir_limiar('relatos_para_publicar', 2)$$, 'limite inferior 2');
select lives_ok($$select admin_definir_limiar('relatos_para_publicar', 50)$$, 'limite superior 50');
select tests.como_admin_db();
select is((select count(*) from config_historico), 6::bigint, 'erros não gravam histórico');

-- volta aos limiares de base para as seções seguintes
update config set valor = 3 where chave in ('relatos_para_publicar', 'confirmacoes_para_resolver');

-- ===== banir: publicação desfeita =====
select tests.criar_usuario('ba') as ba \gset
select tests.criar_usuario('bb') as bb \gset
select tests.criar_usuario('bc') as bc \gset
select tests.relatar_em(:'ba', 'iluminacao', 0) as p1 \gset
select tests.relatar_em(:'bb', 'iluminacao', 0);
select tests.relatar_em(:'bc', 'iluminacao', 0);
select is((select status::text from problemas where id = :'p1'), 'aberto', 'pré: aberto por ba, bb, bc');
select is((select count(*) from pontos_lancamentos where problema_id = :'p1'), 4::bigint, 'pré: 3 relatos + pioneiro');
select tests.como(:'eb');
select throws_ok(format($$select admin_banir(%L)$$, :'bc'), 'sem_permissao', 'não admin não bane');
select tests.como_anon();
select throws_ok(format($$select admin_banir(%L)$$, :'bc'), 'nao_autenticado');
select tests.como(:'adm');
select throws_ok(format($$select admin_banir(%L)$$, gen_random_uuid()), 'nao_encontrado');
select lives_ok(format($$select admin_banir(%L)$$, :'bc'), 'admin bane bc');
select tests.como_admin_db();
select is((select banido from perfis where id = :'bc'), true, 'perfil banido');
select is((select status::text from problemas where id = :'p1'), 'pendente', 'volta a pendente');
select is((select publicado_em from problemas where id = :'p1'), null, 'sem publicado_em');
select is((select limiar_publicacao from problemas where id = :'p1'), null, 'sem limiar gravado');
select is((select count(*) from pontos_lancamentos where problema_id = :'p1'), 0::bigint, 'pontos de ba e bb somem');
select is((select count(*) from pontos_lancamentos where usuario_id = :'bc'), 0::bigint, 'todos os lançamentos do banido somem');
select is((select count(*) from eventos where problema_id = :'p1' and tipo = 'publicado'), 0::bigint, 'evento publicado apagado');
select tests.como(:'bc');
select throws_ok($$select definir_apelido('outro_nome')$$, 'conta_banida', 'banido não troca apelido');
select is((select count(*) from problemas_no_mapa() where status = 'pendente'), 0::bigint, 'banido não vê pendentes no mapa');
select throws_ok(format($$select detalhe_problema(%L)$$, :'p1'), 'nao_encontrado', 'banido: detalhe de pendente');
select is((select count(*) from problemas_no_mapa() where id = :'pe'), 1::bigint, 'banido vê aberto');
select tests.como(:'ea');
select is((select count(*) from problemas_no_mapa() where id = :'p1'), 1::bigint, 'conta ativa vê o pendente');
select tests.como_admin_db();
select tests.n_relatos('iluminacao', 0, 1); -- novo 3º relator válido
select is((select status::text from problemas where id = :'p1'), 'aberto', 'novo relator publica de novo');
select is((select count(*) from pontos_lancamentos where problema_id = :'p1' and usuario_id = :'ba'), 2::bigint, 'ba volta a ter relato + pioneiro');

-- ===== banir: resolução desfeita =====
select tests.n_relatos('lixo_entulho', 0, 3) as p2 \gset
select tests.criar_usuario('cx') as cx \gset
select tests.criar_usuario('cy') as cy \gset
select tests.criar_usuario('cz') as cz \gset
select tests.confirmar_em(:'cx', :'p2');
select tests.confirmar_em(:'cy', :'p2');
select is(tests.confirmar_em(:'cz', :'p2'), 'resolvido'::status_problema, 'pré: resolvido por cx, cy, cz');
select tests.como(:'adm');
select admin_banir(:'cz');
select tests.como_admin_db();
select is((select status::text from problemas where id = :'p2'), 'aberto', 'volta a aberto');
select is((select resolvido_em from problemas where id = :'p2'), null, 'sem resolvido_em');
select is((select fim from ciclos where problema_id = :'p2' and numero = 1), null, 'ciclo reaberto');
select is((select limiar_resolucao from ciclos where problema_id = :'p2' and numero = 1), null, 'sem limiar de resolução');
select is((select count(*) from pontos_lancamentos where problema_id = :'p2' and tipo = 'confirmacao'), 0::bigint,
          'lançamentos de confirmação do ciclo somem');
select is((select count(*) from eventos where problema_id = :'p2' and tipo = 'resolvido'), 0::bigint, 'evento resolvido apagado');
select is((select count(*) from pontos_lancamentos where problema_id = :'p2' and tipo = 'relato'), 3::bigint, 'pontos de relato ficam');
select is(app.confirmacoes_validas(:'p2', 1), 2, 'confirmações de cx e cy seguem valendo');

-- ===== banir: reabertura não é desfeita =====
select tests.n_relatos('calcada', 0, 3) as p3 \gset
select tests.confirmar_em(:'cx', :'p3');
select tests.confirmar_em(:'cy', :'p3');
select tests.confirmar_em(:'k1', :'p3');
select tests.criar_usuario('dr') as dr \gset
select tests.relatar_em(:'dr', 'calcada', 0);
select is((select ciclo_atual from problemas where id = :'p3'), 2, 'pré: reaberto no ciclo 2');
select tests.como(:'adm');
select admin_banir(:'dr');
select tests.como_admin_db();
select is((select status::text from problemas where id = :'p3'), 'aberto', 'reabertura por banido continua');
select is((select ciclo_atual from problemas where id = :'p3'), 2, 'continua no ciclo 2');

-- ===== banir depois de subir o limiar: compara com o limiar gravado =====
select tests.criar_usuario('qa') as qa \gset
select tests.criar_usuario('qd') as qd \gset
select tests.relatar_em(:'qa', 'outros', 0) as q1 \gset
select tests.n_relatos('outros', 0, 2);
select tests.n_relatos('outros', 1000, 3) as q2 \gset
select tests.relatar_em(:'qd', 'outros', 1000);
select is((select array_agg(limiar_publicacao order by id) from problemas where id in (:'q1', :'q2')), array[3, 3], 'pré: publicados com 3');
update config set valor = 5 where chave = 'relatos_para_publicar';
select tests.como(:'adm');
select admin_banir(:'qa');
select admin_banir(:'qd');
select tests.como_admin_db();
select is((select status::text from problemas where id = :'q1'), 'pendente', 'sobram 2 < 3 gravado: volta a pendente');
select is((select status::text from problemas where id = :'q2'), 'aberto', 'sobram 3 >= 3 gravado (atual 5): continua aberto');
select is((select limiar_publicacao from problemas where id = :'q2'), 3, 'limiar gravado mantido');
update config set valor = 3 where chave = 'relatos_para_publicar';

-- ===== expiração =====
select tests.em('2026-10-10 14:00+00'); -- 61 dias antes
select tests.n_relatos('sinalizacao', 0, 1) as v61 \gset
select tests.em('2026-10-12 15:00+00'); -- 59 dias antes
select tests.n_relatos('sinalizacao', 1000, 1) as v59 \gset
select tests.em('2026-12-10 15:00+00');
select is(app.expirar_pendentes(), 1, 'expira um');
select is((select status::text from problemas where id = :'v61'), 'expirado', 'há 61 dias: expirado');
select is((select status::text from problemas where id = :'v59'), 'pendente', 'há 59 dias: continua');
select is((select count(*) from eventos where problema_id = :'v61' and tipo = 'expirado'), 1::bigint, 'evento expirado');
select is(app.expirar_pendentes(), 0, 'segunda rodada não expira de novo');
select tests.n_relatos('sinalizacao', 0, 1) as vnovo \gset
select isnt(:'vnovo'::uuid, :'v61'::uuid, 'expirado não absorve relatos: problema novo');
select is((select status::text from problemas where id = :'vnovo'), 'pendente', 'problema novo pendente');
select ok(exists(select 1 from cron.job where jobname = 'expirar-pendentes'), 'job agendado');
select is((select schedule || ' | ' || command from cron.job where jobname = 'expirar-pendentes'),
          '20 6 * * * | select app.expirar_pendentes()', 'agendamento 03h20 em São Paulo');

select * from finish();
rollback;
