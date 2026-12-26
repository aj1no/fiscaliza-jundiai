begin;
\ir _helpers.psql
select plan(67);

-- Fotos privadas: leitura e envio por política (funções booleanas), relatar confere o dono do
-- arquivo e a limpeza lista o que pode ser apagado. Os arquivos são simulados com linhas em
-- storage.objects inseridas como postgres (que ignora a RLS do Storage).
update config set valor = 40 where chave = 'raio_agrupamento_m';
update config set valor = 150 where chave = 'raio_presenca_m';
update config set valor = 1000 where chave in ('obs_rajada_acoes', 'obs_confirmacoes_dia');
update config set valor = 0 where chave = 'validacao_sorteio';
update config set valor = 1 where chave = 'admin_exige_mfa';
-- um relato basta para abrir; os pendentes são criados com o limiar alto
update config set valor = 1 where chave = 'relatos_para_publicar';
select tests.em('2026-12-16 12:00-03');

-- Simula um arquivo enviado há p_horas horas (como postgres). Devolve o nome.
create function tests.foto(p_dono uuid, p_horas float8 default 1, p_nome text default null) returns text
language plpgsql as $$
declare v_nome text := coalesce(p_nome, gen_random_uuid()::text || '.jpg');
begin
  insert into storage.objects (bucket_id, name, owner_id, created_at, metadata)
  values ('fotos', v_nome, p_dono::text, now() - make_interval(secs => p_horas * 3600),
          jsonb_build_object('size', 1000));
  return v_nome;
end $$;

-- Relata com foto como p_uid, no ponto p_norte_m; volta para postgres.
create function tests.relatar_foto(p_uid uuid, p_cat public.categoria, p_norte_m float8, p_foto text) returns uuid
language plpgsql as $$
declare v_id uuid;
begin
  perform tests.como(p_uid);
  v_id := public.relatar(p_cat, tests.lat(p_norte_m), tests.lng(), tests.lat(p_norte_m), tests.lng(), null, p_foto, p_precisao_m => 12);
  perform tests.como_admin_db();
  return v_id;
end $$;
grant execute on all functions in schema tests to anon, authenticated;

select tests.criar_usuario('ft_a') as a \gset
select tests.criar_usuario('ft_b') as b \gset
select tests.criar_usuario('ft_adm') as adm \gset
update perfis set admin = true where id = :'adm';

-- ===== bucket_privado =====
select is((select public from storage.buckets where id = 'fotos'), false, 'bucket_privado: fotos não é público');
select ok(exists(select 1 from storage.buckets where id = 'fotos' and file_size_limit = 2097152
                  and allowed_mime_types = '{image/jpeg}'), 'bucket_privado: 2 MiB e jpeg continuam');
select is((select count(*)::int from pg_policies where schemaname = 'storage' and tablename = 'objects'
            and policyname = 'fotos_insert_propria_pasta'), 0, 'política antiga por pasta removida');

-- ===== cenário =====
-- aberto (um relato abre) com foto de a
select tests.foto(:'a') as f_aberto \gset
select tests.relatar_foto(:'a', 'buraco', 0, :'f_aberto') as p_aberto \gset
select is((select status::text from problemas where id = :'p_aberto'), 'aberto', 'cenário: aberto');

-- pendente com foto de b
update config set valor = 3 where chave = 'relatos_para_publicar';
select tests.foto(:'b') as f_pend \gset
select tests.relatar_foto(:'b', 'buraco', 600, :'f_pend') as p_pend \gset
update config set valor = 1 where chave = 'relatos_para_publicar';
select is((select status::text from problemas where id = :'p_pend'), 'pendente', 'cenário: pendente');

-- aberto com foto que será ocultada
select tests.criar_usuario('ft_o') as uo \gset
select tests.foto(:'uo') as f_oculta \gset
select tests.relatar_foto(:'uo', 'mato_alto', 0, :'f_oculta') as p_oc \gset
select id as rel_oc from relatos where problema_id = :'p_oc' and usuario_id = :'uo' \gset

-- aberto com foto de um autor que será banido
select tests.criar_usuario('ft_ban') as uban \gset
select tests.foto(:'uban') as f_ban \gset
select tests.relatar_foto(:'uban', 'calcada', 0, :'f_ban') as p_ban \gset

-- aberto que vai expirar, e aberto de conta que será excluída
select tests.criar_usuario('ft_x') as ux \gset
select tests.foto(:'ux') as f_exp \gset
select tests.relatar_foto(:'ux', 'arvore', 0, :'f_exp') as p_exp \gset
select tests.criar_usuario('ft_exc') as uexc \gset
select tests.foto(:'uexc') as f_exc \gset
select tests.relatar_foto(:'uexc', 'sinalizacao', 0, :'f_exc') as p_exc \gset

-- conta em observação relata com foto num problema aberto por outra pessoa
select tests.criar_usuario('ft_obs') as uobs \gset
update perfis set em_observacao = true where id = :'uobs';
select tests.foto(:'uobs') as f_obs \gset
select tests.relatar_foto(:'uobs', 'buraco', 0, :'f_obs') as p_obs \gset
select is(:'p_obs'::uuid, :'p_aberto'::uuid, 'cenário: observada relata no aberto');

-- órfãs
select tests.foto(:'a', 25) as f_orfa25 \gset
select tests.foto(:'a', 23) as f_orfa23 \gset

-- ===== legivel =====
select tests.como_anon();
select is(public.foto_legivel(:'f_aberto'), true, 'legivel_aberto: anon lê a foto do aberto');
select is((select count(*)::int from storage.objects where name = :'f_aberto'), 1, 'legivel_aberto: a política de leitura entrega o objeto');
select is(public.foto_legivel(:'f_pend'), false, 'legivel_pendente: anon não lê');
select is((select count(*)::int from storage.objects where name = :'f_pend'), 0, 'legivel_pendente: a política não entrega');
select is(public.foto_legivel(:'f_oculta'), true, 'legivel_oculto: antes de ocultar, lê');
select tests.como(:'adm');
select admin_ocultar_relato(:'rel_oc');
select tests.como_anon();
select is(public.foto_legivel(:'f_oculta'), false, 'legivel_oculto: depois de ocultar, não lê');
select is(public.foto_legivel(:'f_orfa25'), false, 'legivel_orfa: órfã não é lida');
select is(public.foto_legivel('nao-existe.jpg'), false, 'legivel: nome desconhecido');
select tests.como_admin_db();
update perfis set banido = true where id = :'uban';
update problemas set status = 'expirado' where id = :'p_exp';
update perfis set excluido = true, apelido = null where id = :'uexc';
select tests.como_anon();
select is(public.foto_legivel(:'f_ban'), false, 'legivel_banido: autor banido, anon não lê');
select is(public.foto_legivel(:'f_exp'), false, 'legivel_expirado: não lê');
select is(public.foto_legivel(:'f_exc'), false, 'legivel_conta_excluida: deixa de ser servida');
select is(public.foto_legivel(:'f_obs'), false, 'legivel_observacao: anon não lê a foto da conta em observação');
select tests.como(:'b');
select is(public.foto_legivel(:'f_obs'), false, 'legivel_observacao: outra conta não lê');
select is(public.foto_legivel(:'f_aberto'), true, 'legivel_aberto: conta comum lê');
select tests.como(:'uobs');
select is(public.foto_legivel(:'f_obs'), true, 'legivel_observacao: a própria conta em observação lê');
select tests.como(:'adm');
select is(public.foto_legivel(:'f_pend'), true, 'legivel_admin: admin aal2 lê a foto do pendente');
select is(public.foto_legivel(:'f_oculta'), true, 'legivel_admin: admin aal2 lê a foto oculta');
select is((select count(*)::int from storage.objects where name = :'f_pend'), 1, 'legivel_admin: a política entrega ao admin aal2');
select tests.como_aal1(:'adm');
select is(public.foto_legivel(:'f_pend'), false, 'legivel_admin: admin aal1 não lê');
select tests.como_admin_db();

-- ===== envio =====
select tests.como(:'b');
select is(public.foto_envio_permitido('0f0e0d0c-0b0a-0908-0706-050403020100.jpg'), true, 'envio_formato: uuid.jpg');
select is(public.foto_envio_permitido(:'b' || '/0f0e0d0c-0b0a-0908-0706-050403020100.jpg'), false, 'envio_formato: <uid>/<uuid>.jpg recusado');
select is(public.foto_envio_permitido('../x.jpg'), false, 'envio_formato: ../x.jpg recusado');
select is(public.foto_envio_permitido('0F0E0D0C-0B0A-0908-0706-050403020100.jpg'), false, 'envio_formato: maiúsculas recusadas');
select is(public.foto_envio_permitido('0f0e0d0c-0b0a-0908-0706-050403020100.png'), false, 'envio_formato: outra extensão recusada');
select lives_ok($$insert into storage.objects (bucket_id, name, owner_id)
                  values ('fotos', '1f0e0d0c-0b0a-0908-0706-050403020100.jpg', auth.uid()::text)$$,
                'envio_formato: a política aceita o caminho opaco');
select throws_ok(format($$insert into storage.objects (bucket_id, name, owner_id) values ('fotos', %L, %L)$$,
                        :'b' || '/2f0e0d0c-0b0a-0908-0706-050403020100.jpg', :'b'),
                 '42501', null, 'envio_formato: a política recusa o caminho antigo');
select tests.como_anon();
select is(public.foto_envio_permitido('0f0e0d0c-0b0a-0908-0706-050403020100.jpg'), false, 'envio_formato: anon recusado');
select tests.como_admin_db();

select tests.criar_usuario('ft_lim') as ulim \gset
select count(tests.foto(:'ulim', 30)) from generate_series(1, 5);  -- antigas não contam
select count(tests.foto(:'ulim', 2)) from generate_series(1, 19);
select tests.como(:'ulim');
select is(public.foto_envio_permitido('3f0e0d0c-0b0a-0908-0706-050403020100.jpg'), true, 'envio_limite: com 19 nas últimas 24 horas, permite');
select tests.como_admin_db();
select tests.foto(:'ulim', 2);
select tests.como(:'ulim');
select is(public.foto_envio_permitido('3f0e0d0c-0b0a-0908-0706-050403020100.jpg'), false, 'envio_limite: com 20, recusa');
select throws_ok($$insert into storage.objects (bucket_id, name, owner_id)
                   values ('fotos', '4f0e0d0c-0b0a-0908-0706-050403020100.jpg', auth.uid()::text)$$,
                 '42501', null, 'envio_limite: a política recusa o 21º');
select tests.como_admin_db();

-- ===== relatar =====
select tests.criar_usuario('ft_r') as ur \gset
select tests.foto(:'b') as f_de_b \gset
select tests.como(:'ur');
select throws_ok(format($$select relatar('lixo_entulho', tests.lat(1200), tests.lng(), tests.lat(1200), tests.lng(), null, %L, p_precisao_m => 12)$$, :'f_de_b'),
                 'foto_invalida', 'relatar_foto_dono: objeto de outra conta');
select throws_ok($$select relatar('lixo_entulho', tests.lat(1200), tests.lng(), tests.lat(1200), tests.lng(), null, '5f0e0d0c-0b0a-0908-0706-050403020100.jpg', p_precisao_m => 12)$$,
                 'foto_invalida', 'relatar_foto_inexistente');
select tests.como_admin_db();
select tests.foto(:'ur', 1, :'ur' || '/6f0e0d0c-0b0a-0908-0706-050403020100.jpg') as f_antiga \gset
select tests.como(:'ur');
select throws_ok(format($$select relatar('lixo_entulho', tests.lat(1200), tests.lng(), tests.lat(1200), tests.lng(), null, %L, p_precisao_m => 12)$$, :'f_antiga'),
                 'foto_invalida', 'relatar_foto_formato_antigo: mesmo sendo dela');
select tests.como_admin_db();
select tests.foto(:'ur') as f_r \gset
select tests.relatar_foto(:'ur', 'lixo_entulho', 1200, :'f_r') as p_r \gset
select is((select foto_path from relatos where problema_id = :'p_r' and usuario_id = :'ur'), :'f_r', 'relatar: foto própria no formato novo é aceita');
select tests.como(:'ur');
select throws_ok(format($$select relatar('iluminacao', tests.lat(1800), tests.lng(), tests.lat(1800), tests.lng(), null, %L, p_precisao_m => 12)$$, :'f_r'),
                 'ja_relatou', 'relatar_foto_reuso: a mesma foto num segundo relato é envio repetido');
select lives_ok($$select relatar('iluminacao', tests.lat(1800), tests.lng(), tests.lat(1800), tests.lng(), 'sem foto', p_precisao_m => 12)$$,
                'relatar_sem_foto: continua igual');
select tests.como_admin_db();
select is((select count(*)::int from relatos where usuario_id = :'ur'), 2, 'relatar: só os dois relatos válidos');

-- relatar_foto_reenvio: a resposta do primeiro envio se perdeu e o app repete a mesma chamada;
-- a segunda dá ja_relatou (o app trata como sucesso) e só um relato fica gravado.
select tests.criar_usuario('ft_re') as ure \gset
select tests.foto(:'ure') as f_re \gset
select tests.relatar_foto(:'ure', 'lixo_entulho', 3000, :'f_re') as p_re \gset
select tests.como(:'ure');
select throws_ok(format($$select relatar('lixo_entulho', tests.lat(3000), tests.lng(), tests.lat(3000), tests.lng(), null, %L, p_precisao_m => 12)$$, :'f_re'),
                 'ja_relatou', 'relatar_foto_reenvio: a mesma chamada de novo dá ja_relatou');
select tests.como_admin_db();
select is((select count(*)::int from relatos where usuario_id = :'ure'), 1, 'relatar_foto_reenvio: um relato só');

-- relatar_foto_prazo: uma órfã que a limpeza já pode apagar (25 h) não é anexada; 23 h ainda é
select tests.criar_usuario('ft_pz') as upz \gset
select tests.foto(:'upz', 25) as f_pz25 \gset
select tests.foto(:'upz', 23) as f_pz23 \gset
select tests.como(:'upz');
select throws_ok(format($$select relatar('arvore', tests.lat(2400), tests.lng(), tests.lat(2400), tests.lng(), null, %L, p_precisao_m => 12)$$, :'f_pz25'),
                 'foto_invalida', 'relatar_foto_prazo: arquivo de 25 horas recusado');
select lives_ok(format($$select relatar('arvore', tests.lat(2400), tests.lng(), tests.lat(2400), tests.lng(), null, %L, p_precisao_m => 12)$$, :'f_pz23'),
                'relatar_foto_prazo: arquivo de 23 horas aceito');
select tests.como_admin_db();

-- ===== sem update nem delete pelo cliente =====
-- A trava storage.protect_delete barra DELETE direto sem esta opção; ligada aqui, o que sobra é
-- a RLS: sem política de update/delete, nada é afetado (f_aberto é legível, então existe para eles).
set local storage.allow_delete_query = 'true';
select tests.como(:'a');
with u as (update storage.objects set name = name where bucket_id = 'fotos' returning 1)
select is(count(*)::int, 0, 'sem_update: authenticated não altera objetos') from u;
with d as (delete from storage.objects where bucket_id = 'fotos' returning 1)
select is(count(*)::int, 0, 'sem_delete: authenticated não apaga objetos') from d;
select tests.como_anon();
with u as (update storage.objects set name = name where bucket_id = 'fotos' returning 1)
select is(count(*)::int, 0, 'sem_update: anon não altera objetos') from u;
with d as (delete from storage.objects where bucket_id = 'fotos' returning 1)
select is(count(*)::int, 0, 'sem_delete: anon não apaga objetos') from d;
select tests.como_admin_db();
reset storage.allow_delete_query;

-- ===== limpar =====
select tests.como_anon();
select throws_ok($$select * from public.fotos_para_limpar()$$, '42501', null, 'limpar: anon não executa');
select tests.como(:'a');
select throws_ok($$select * from public.fotos_para_limpar()$$, '42501', null, 'limpar: authenticated não executa');
select tests.como_admin_db();

set local role service_role;
create temp table l1 as select * from public.fotos_para_limpar();
reset role;
select is((select motivo || ':' || apagavel from l1 where path = :'f_orfa25'), 'orfa:true', 'limpar: órfã de 25 horas é apagável');
select is((select motivo || ':' || apagavel from l1 where path = :'f_orfa23'), 'orfa:false', 'limpar: órfã de 23 horas não é');
select is((select bytes from l1 where path = :'f_orfa25'), 1000::bigint, 'limpar: bytes do metadata');
select is((select motivo || ':' || apagavel from l1 where path = :'f_oculta'), 'oculta:false', 'limpar: oculta aparece, ainda não apagável');
select is((select motivo from fotos_retencao where path = :'f_oculta'), 'oculta', 'limpar: oculta registrada em fotos_retencao');
select is((select motivo || ':' || apagavel from l1 where path = :'f_exp'), 'expirada:false', 'limpar: expirada');
select is((select motivo || ':' || apagavel from l1 where path = :'f_exc'), 'conta_excluida:false', 'limpar: conta excluída');
select is((select count(*)::int from l1 where path in (:'f_aberto', :'f_pend', :'f_r', :'f_obs', :'f_ban')), 0,
          'limpar: fotos de relatos visíveis (e pendente, banido, observação) não aparecem');

update fotos_retencao set desde = now() - interval '31 days' where path = :'f_oculta';
update fotos_retencao set desde = now() - interval '29 days' where path = :'f_exp';
set local role service_role;
create temp table l2 as select * from public.fotos_para_limpar();
reset role;
select is((select apagavel from l2 where path = :'f_oculta'), true, 'limpar: oculta com desde há 31 dias fica apagável');
select is((select apagavel from l2 where path = :'f_exp'), false, 'limpar: expirada com desde há 29 dias ainda não');
select ok((select desde < now() - interval '30 days' from fotos_retencao where path = :'f_oculta'), 'limpar: nova passada não reinicia desde');

-- tabela de retenção fechada
select is((select relrowsecurity from pg_class where oid = 'public.fotos_retencao'::regclass), true, 'fotos_retencao: RLS ligado');
select tests.como(:'a');
select throws_ok($$select * from public.fotos_retencao$$, '42501', null, 'fotos_retencao: sem acesso para authenticated');
select tests.como_admin_db();
set local role service_role;
select throws_ok($$select * from public.fotos_retencao$$, '42501', null, 'fotos_retencao: sem acesso direto para service_role');
reset role;

select * from finish();
rollback;
