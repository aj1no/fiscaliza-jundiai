-- Presença com uma fonte de verdade (P4, decisões C1 e C2 do dono).
-- O cliente manda a precisão da leitura do GPS (p_precisao_m, em metros) e o servidor recusa
-- com gps_impreciso quando ela falta, não é positiva ou passa de precisao_max_m. A idade da
-- leitura (idade_max_s) é conferida só no cliente; a chave fica aqui para ele ler do servidor.
-- As duas valem já. raio_presenca_m (150) e raio_agrupamento_m (40) não mudam.
-- relatar e confirmar_resolucao ganham p_precisao_m no fim; a assinatura antiga sai, para não
-- sobrar sobrecarga ambígua. contestar_resolucao, problemas_proximos e responder_pergunta não
-- mudam (C1 fala de relatar e confirmar).

insert into public.config (chave, valor) values ('precisao_max_m', 100), ('idade_max_s', 30);

-- Leitura do GPS com margem de erro aceitável. NaN e infinito passam de qualquer limite.
-- A precisão só é usada para esta checagem; nunca é gravada.
create function app.exigir_precisao(p_precisao_m float8) returns void
language plpgsql stable
set search_path = public, app, extensions, pg_temp
as $$
begin
  if p_precisao_m is null or p_precisao_m <= 0 or p_precisao_m > app.cfg('precisao_max_m') then
    raise exception 'gps_impreciso';
  end if;
end;
$$;

revoke all on function app.exigir_precisao(float8) from public, anon, authenticated;

-- ===== relatar =====
-- Corpo de 20261217000500_fotos_privadas.sql, com app.exigir_precisao logo depois da conta.
drop function public.relatar(public.categoria, float8, float8, float8, float8, text, text, uuid, uuid[]);

create function public.relatar(
  p_categoria public.categoria,
  p_lat float8,
  p_lng float8,
  p_user_lat float8,
  p_user_lng float8,
  p_descricao text default null,
  p_foto_path text default null,
  p_problema_id uuid default null,
  p_recusados uuid[] default null,
  p_precisao_m float8 default null
) returns uuid
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid;
  v_pino geography;
  v_problema public.problemas%rowtype;
begin
  -- 1. quem e onde
  v_uid := app.exigir_usuario_apto();
  perform app.exigir_precisao(p_precisao_m);
  -- Com problema conhecido só a pessoa é checada (o problema já está dentro da cidade e o pino
  -- enviado é ignorado); sem ele, o pino e a pessoa.
  if not coalesce(app.dentro_da_area(app.ponto_de(p_user_lat, p_user_lng)), false)
     or (p_problema_id is null and not coalesce(app.dentro_da_area(app.ponto_de(p_lat, p_lng)), false)) then
    raise exception 'fora_da_area';
  end if;
  if p_problema_id is not null and coalesce(cardinality(p_recusados), 0) > 0 then
    raise exception 'parametros_invalidos';
  end if;
  -- Trava por usuário antes de contar: sem ela, N relatos simultâneos do mesmo usuário
  -- (categorias ou lugares diferentes) leem a mesma contagem e todos passam do limite diário.
  -- Ordem fixa em todo caminho: trava do usuário primeiro, depois a da categoria (passo 4).
  perform pg_advisory_xact_lock(hashtext('relatar_usuario:' || v_uid::text));
  if p_problema_id is null then
    v_pino := app.ponto_de(p_lat, p_lng);
    perform app.exigir_presenca(v_pino, p_user_lat, p_user_lng);
  end if;

  -- 2. limite diário (dia de São Paulo)
  if (select count(*) from public.relatos r
       where r.usuario_id = v_uid
         and (r.criado_em at time zone 'America/Sao_Paulo')::date = app.hoje())
     >= app.cfg('limite_relatos_dia') then
    raise exception 'limite_diario';
  end if;

  -- 3. a foto precisa ser <uuid>.jpg (caminho opaco), um arquivo do bucket fotos enviado por
  -- quem relata há menos de 24 horas. A trava do usuário (passo 1) serializa dois envios da
  -- mesma pessoa; o dono impede que outra conta use o mesmo arquivo; o prazo impede anexar uma
  -- órfã que a limpeza já pode apagar (fotos_para_limpar).
  if p_foto_path is not null and (
       p_foto_path !~ '^[0-9a-f-]{36}\.jpg$'
       or not exists (select 1 from storage.objects o
                       where o.bucket_id = 'fotos' and o.name = p_foto_path
                         and o.owner_id = v_uid::text
                         and o.created_at > now() - interval '24 hours')) then
    raise exception 'foto_invalida';
  end if;
  -- Arquivo já usado por um relato: como o dono confere acima, o relato é de quem chama. É o
  -- mesmo envio repetido depois de uma resposta perdida, e o app trata ja_relatou como sucesso.
  if p_foto_path is not null and exists (select 1 from public.relatos r where r.foto_path = p_foto_path) then
    raise exception 'ja_relatou';
  end if;

  -- 4. serializa relatos da mesma categoria para não criar duplicados
  perform pg_advisory_xact_lock(hashtext('relatar:' || p_categoria::text));

  -- 5. escolha do problema
  if p_problema_id is not null then
    select * into v_problema from public.problemas pr where pr.id = p_problema_id for update;
    if v_problema.id is null then
      raise exception 'nao_encontrado';
    end if;
    if v_problema.categoria <> p_categoria
       or not app.agrupavel(v_problema.status, v_problema.resolvido_em) then
      raise exception 'problema_incompativel';
    end if;
    if not ST_DWithin(v_problema.ponto, app.ponto_de(p_user_lat, p_user_lng), app.cfg('raio_presenca_m')) then
      raise exception 'fora_do_raio';
    end if;
    -- o relato guarda o ponto do problema, nunca o pino enviado nem a posição da pessoa
    v_pino := v_problema.ponto;
  else
    select * into v_problema
      from public.problemas pr
     where pr.categoria = p_categoria
       and app.agrupavel(pr.status, pr.resolvido_em)
       and ST_DWithin(pr.ponto, v_pino, app.cfg('raio_agrupamento_m'))
       -- só candidatos que a pessoa também vê em problemas_proximos (dentro do raio de presença)
       and ST_DWithin(pr.ponto, app.ponto_de(p_user_lat, p_user_lng), app.cfg('raio_presenca_m'))
       and (coalesce(cardinality(p_recusados), 0) = 0 or pr.id <> all(p_recusados))
     order by ST_Distance(pr.ponto, v_pino), pr.criado_em, pr.id
     limit 1
     for update;
    -- "Não, é aqui": nenhum recusado (p_recusados, todos os já recusados no fluxo) é reaberto. Se outro problema parecido apareceu, nada é
    -- gravado: toque repetido (já há relato nele) dá ja_relatou, o resto pede conferência.
    if coalesce(cardinality(p_recusados), 0) > 0 and v_problema.id is not null then
      if exists (select 1 from public.relatos r
                  where r.problema_id = v_problema.id and r.ciclo = v_problema.ciclo_atual
                    and r.usuario_id = v_uid) then
        raise exception 'ja_relatou';
      end if;
      raise exception 'outro_parecido';
    end if;
  end if;

  -- 6. nenhum: problema novo, pendente, com o ponto deste relato
  if v_problema.id is null then
    insert into public.problemas (categoria, ponto, bairro_id, status, criado_em)
    values (p_categoria, v_pino, app.bairro_de(v_pino), 'pendente', app.agora())
    returning * into v_problema;
    insert into public.ciclos (problema_id, numero, inicio)
    values (v_problema.id, 1, app.agora());
    insert into public.eventos (problema_id, ciclo, tipo, criado_em)
    values (v_problema.id, 1, 'relatado', app.agora());
  end if;

  -- 6b. resolvido há até dias_reabrir (app.agrupavel): um relato válido basta para reabrir.
  -- A linha do problema já está travada (for update) no passo 5. Conta em observação não reabre:
  -- o relato dela fica no ciclo atual e o problema segue resolvido para todos (ela inclusive).
  if v_problema.status = 'resolvido' and app.conta_valida(v_uid) then
    perform app.reabrir(v_problema.id);
    select * into v_problema from public.problemas pr where pr.id = v_problema.id;
  end if;

  -- 7. um relato por usuário por ciclo
  if exists (select 1 from public.relatos r
              where r.problema_id = v_problema.id and r.ciclo = v_problema.ciclo_atual and r.usuario_id = v_uid) then
    raise exception 'ja_relatou';
  end if;
  insert into public.relatos (problema_id, ciclo, usuario_id, categoria, ponto, descricao, foto_path, criado_em)
  values (v_problema.id, v_problema.ciclo_atual, v_uid, p_categoria, v_pino,
          nullif(btrim(p_descricao), ''), p_foto_path, app.agora());

  -- 8. publicação ou pontos imediatos (reaberto já está aberto: +10 só para quem nunca teve;
  -- conta em observação não ganha pontos novos)
  if v_problema.status = 'pendente' then
    -- pendente está sempre no ciclo 1. Com a validação por sorteio ligada, relatos não publicam:
    -- quem publica é responder_pergunta (app.avaliar_pendente).
    if app.cfg('validacao_sorteio') = 0
       and app.relatores_validos(v_problema.id, v_problema.ciclo_atual) >= app.cfg('relatos_para_publicar') then
      perform app.tentar_publicar(v_problema.id);
    end if;
  elsif v_problema.status = 'aberto' and app.conta_valida(v_uid) then
    insert into public.pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
    select v_uid, v_problema.id, v_problema.ciclo_atual, 'relato', 10, app.agora()
     where not exists (select 1 from public.pontos_lancamentos l
                        where l.usuario_id = v_uid and l.problema_id = v_problema.id and l.tipo = 'relato');
  end if;

  -- 9. regras de observação (a ação já foi aceita; a trava deste problema está em mãos)
  perform app.checar_regras_na_hora(v_uid, v_problema.id);

  return v_problema.id;
end;
$$;

revoke all on function public.relatar(public.categoria, float8, float8, float8, float8, text, text, uuid, uuid[], float8) from public;
grant execute on function public.relatar(public.categoria, float8, float8, float8, float8, text, text, uuid, uuid[], float8) to anon, authenticated;

-- ===== confirmar_resolucao =====
-- Corpo de 20261217000200_area_checagens.sql, com app.exigir_precisao logo depois da conta
-- (antes de app.exigir_presenca).
drop function public.confirmar_resolucao(uuid, float8, float8);

create function public.confirmar_resolucao(
  p_problema_id uuid,
  p_user_lat float8,
  p_user_lng float8,
  p_precisao_m float8 default null
)
returns public.status_problema
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid;
  v_problema public.problemas%rowtype;
  v_resultado public.status_problema;
begin
  v_uid := app.exigir_usuario_apto();
  perform app.exigir_precisao(p_precisao_m);
  if not coalesce(app.dentro_da_area(app.ponto_de(p_user_lat, p_user_lng)), false) then
    raise exception 'fora_da_area';
  end if;

  -- Trava a linha do problema antes de contar: confirmações e contestações simultâneas
  -- do mesmo problema se serializam aqui.
  select * into v_problema from public.problemas pr where pr.id = p_problema_id for update;
  if v_problema.id is null then
    raise exception 'nao_encontrado';
  end if;
  if v_problema.status <> 'aberto' then
    raise exception 'status_invalido';
  end if;
  perform app.exigir_presenca(v_problema.ponto, p_user_lat, p_user_lng);

  if exists (select 1 from public.confirmacoes_resolucao c
              where c.problema_id = v_problema.id and c.ciclo = v_problema.ciclo_atual
                and c.usuario_id = v_uid and c.zerada_em is null) then
    raise exception 'ja_confirmou';
  end if;

  insert into public.confirmacoes_resolucao (problema_id, ciclo, usuario_id, criado_em)
  values (v_problema.id, v_problema.ciclo_atual, v_uid, app.agora());

  if app.confirmacoes_validas(v_problema.id, v_problema.ciclo_atual) >= app.cfg('confirmacoes_para_resolver')
     and app.tentar_resolver(v_problema.id) then
    v_resultado := 'resolvido'::public.status_problema;
  else
    v_resultado := v_problema.status;
  end if;

  -- regras de observação (a ação já foi aceita; a trava deste problema está em mãos)
  perform app.checar_regras_na_hora(v_uid, v_problema.id);
  return v_resultado;
end;
$$;

revoke all on function public.confirmar_resolucao(uuid, float8, float8, float8) from public;
grant execute on function public.confirmar_resolucao(uuid, float8, float8, float8) to anon, authenticated;
