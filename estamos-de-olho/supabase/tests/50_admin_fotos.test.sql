begin;
\ir _helpers.psql
select plan(33);

-- Foto privada no painel (lote 04, D9): lista R, aal2 e autor não excluído; o cidadão continua igual.
-- Os arquivos são linhas em storage.objects inseridas como postgres (que ignora a RLS do Storage).
select tests.em('2026-12-22 15:30-03');
update config set valor = 1 where chave = 'admin_exige_mfa';
update config set valor = 1 where chave = 'relatos_para_publicar';

create function tests.membro(p_uid uuid, p_nome text, p_matriz jsonb) returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  insert into app.admin_equipe (usuario_id, email, nome, perfil, convite)
  select p_uid, u.email, p_nome, 'personalizado', 'vinculado' from auth.users u where u.id = p_uid
  returning id into v_id;
  insert into app.admin_permissoes (membro_id, area, ler, alterar, exportar)
  select v_id, e.key, true, e.value ~ 'W', e.value ~ 'X' from jsonb_each_text(p_matriz) e;
  return v_id;
end;
$$;
create function tests.foto(p_dono uuid) returns text language plpgsql as $$
declare
  v_nome text := gen_random_uuid()::text || '.jpg';
begin
  insert into storage.objects (bucket_id, name, owner_id, metadata) values ('fotos', v_nome, p_dono::text, '{"size":1000}');
  return v_nome;
end;
$$;
create function tests.relatar_foto(p_uid uuid, p_cat public.categoria, p_foto text) returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  perform tests.como(p_uid);
  v_id := public.relatar(p_cat, tests.lat(0), tests.lng(), tests.lat(0), tests.lng(), null, p_foto, p_precisao_m => 12);
  perform tests.como_admin_db();
  return v_id;
end;
$$;
-- lê pela função e pela política do Storage (o que a assinatura de URL usa)
create function tests.le(p_nome text) returns text language sql as $$
  select public.foto_legivel(p_nome)::text || '/' || (select count(*) from storage.objects where name = p_nome)::text
$$;
grant execute on function tests.le(text) to anon, authenticated;

select tests.criar_usuario('a50_dono', true, '2026-01-01') as u_dono \gset
select tests.criar_usuario('a50_r', true, '2026-01-01') as u_r \gset
select tests.criar_usuario('a50_sem', true, '2026-01-01') as u_sem \gset
select tests.criar_usuario('a50_cid', true, '2026-01-01') as u_cid \gset
select app.definir_proprietario('a50_dono@teste.local') as m_dono \gset
select tests.membro(:'u_r', 'Consulta', '{"lista":"R"}') as m_r \gset
select tests.membro(:'u_sem', 'Sem lista', '{"geral":"R","mapa":"R"}') as m_sem \gset

select tests.criar_usuario('a50_a', true, '2026-01-01') as u_a \gset
select tests.criar_usuario('a50_p', true, '2026-01-01') as u_p \gset
select tests.criar_usuario('a50_o', true, '2026-01-01') as u_o \gset
select tests.criar_usuario('a50_b', true, '2026-01-01') as u_b \gset
select tests.criar_usuario('a50_e', true, '2026-01-01') as u_e \gset
select tests.criar_usuario('a50_obs', true, '2026-01-01') as u_obs \gset
select tests.foto(:'u_a') as f_aberto \gset
select tests.relatar_foto(:'u_a', 'buraco', :'f_aberto') as p_aberto \gset
select tests.foto(:'u_o') as f_oculta \gset
select tests.relatar_foto(:'u_o', 'mato_alto', :'f_oculta') as p_oculta \gset
update relatos set oculto = true where foto_path = :'f_oculta';
select tests.foto(:'u_b') as f_ban \gset
select tests.relatar_foto(:'u_b', 'calcada', :'f_ban') as p_ban \gset
update perfis set banido = true where id = :'u_b';
select tests.foto(:'u_obs') as f_obs \gset
select tests.relatar_foto(:'u_obs', 'arvore', :'f_obs') as p_obs \gset
update perfis set em_observacao = true where id = :'u_obs';
select tests.foto(:'u_e') as f_exc \gset
select tests.relatar_foto(:'u_e', 'sinalizacao', :'f_exc') as p_exc \gset
update config set valor = 3 where chave = 'relatos_para_publicar';
select tests.foto(:'u_p') as f_pend \gset
select tests.relatar_foto(:'u_p', 'iluminacao', :'f_pend') as p_pend \gset
select tests.foto(:'u_e') as f_orfa \gset
select is((select string_agg(status::text, ',' order by protocolo) from problemas where id in (:'p_aberto', :'p_exc', :'p_pend')), 'aberto,aberto,pendente', 'cenário');

-- ===== antes da exclusão, a foto abre =====
select tests.como_anon();
select is(tests.le(:'f_exc'), 'true/1', 'antes de excluir: o visitante lê');
select tests.como(:'u_r');
select is(tests.le(:'f_exc'), 'true/1', 'antes de excluir: a equipe lê');
select tests.como(:'u_e');
select excluir_minha_conta();
select tests.como_admin_db();
select is((select status::text from problemas where id = :'p_exc'), 'aberto', 'depois de excluir: o problema continua aberto');

-- ===== conta excluída: não abre para ninguém =====
select tests.como(:'u_r');
select is(tests.le(:'f_exc'), 'false/0', 'conta excluída: membro com lista R em aal2 não lê');
select is(tests.le(:'f_orfa'), 'false/0', 'conta excluída: arquivo dela que não entrou em relato também não');
select tests.como(:'u_dono');
select is(tests.le(:'f_exc'), 'false/0', 'conta excluída: o dono não lê');
select tests.como(:'u_cid');
select is(tests.le(:'f_exc'), 'false/0', 'conta excluída: cidadão não lê');
select tests.como(:'u_e');
select is(tests.le(:'f_exc'), 'false/0', 'conta excluída: nem uma sessão antiga da própria conta');
select tests.como_anon();
select is(tests.le(:'f_exc'), 'false/0', 'conta excluída: visitante não lê');

-- ===== equipe com lista R em aal2 =====
select tests.como(:'u_r');
select is(tests.le(:'f_aberto'), 'true/1', 'lista R: foto do aberto');
select is(tests.le(:'f_pend'), 'true/1', 'lista R: foto do pendente');
select is(tests.le(:'f_oculta'), 'true/1', 'lista R: foto do relato oculto (as denúncias precisam)');
select is(tests.le(:'f_ban'), 'true/1', 'lista R: foto de conta banida');
select is(tests.le(:'f_obs'), 'true/1', 'lista R: foto de conta em observação');
select is(public.foto_legivel('nao-existe.jpg'), false, 'lista R: nome sem relato');
select is(public.foto_legivel(null), false, 'lista R: nome nulo');
select tests.como(:'u_dono');
select is(tests.le(:'f_pend'), 'true/1', 'dono: foto do pendente');
select tests.como_aal1(:'u_r');
select is(tests.le(:'f_pend'), 'false/0', 'lista R em aal1: não lê o pendente');
select is(tests.le(:'f_oculta'), 'false/0', 'lista R em aal1: não lê a oculta');
select tests.como(:'u_sem');
select is(tests.le(:'f_pend'), 'false/0', 'membro sem lista R: não lê o pendente');
select tests.como_admin_db();
update app.admin_equipe set ativo = false where id = :'m_r';
select tests.como(:'u_r');
select is(tests.le(:'f_pend'), 'false/0', 'membro desativado: não lê o pendente');
select tests.como_admin_db();
update app.admin_equipe set ativo = true where id = :'m_r';
update config set valor = 0 where chave = 'admin_exige_mfa';
select tests.como_aal1(:'u_r');
select is(tests.le(:'f_pend'), 'true/1', 'sem exigir a segunda etapa: lista R em aal1 lê');
select is(tests.le(:'f_exc'), 'false/0', 'sem exigir a segunda etapa: conta excluída continua fechada');
select tests.como_admin_db();
update config set valor = 1 where chave = 'admin_exige_mfa';

-- ===== o cidadão continua igual (amostras do pgTAP 29) =====
select tests.como_anon();
select is(tests.le(:'f_aberto'), 'true/1', 'visitante: foto do aberto');
select is(tests.le(:'f_pend'), 'false/0', 'visitante: não lê o pendente');
select is(tests.le(:'f_oculta'), 'false/0', 'visitante: não lê a oculta');
select is(tests.le(:'f_ban'), 'false/0', 'visitante: não lê a de conta banida');
select tests.como(:'u_cid');
select is(tests.le(:'f_aberto'), 'true/1', 'cidadão: foto do aberto');
select is(tests.le(:'f_obs'), 'false/0', 'cidadão: não lê a de outra conta em observação');
select tests.como(:'u_obs');
select is(tests.le(:'f_obs'), 'true/1', 'conta em observação: lê a própria');
select tests.como(:'u_p');
select is(tests.le(:'f_pend'), 'false/0', 'autor do pendente: não lê, como antes');
select tests.como_admin_db();
select ok((select bool_and(has_function_privilege(r, 'public.foto_legivel(text)', 'execute')) from unnest(array['anon', 'authenticated']) r),
          'grants de foto_legivel continuam (a política do Storage chama a função)');

select * from finish();
rollback;
