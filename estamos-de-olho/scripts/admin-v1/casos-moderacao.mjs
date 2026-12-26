// admin-v1:casos-moderacao -- criar|apagar — o que a semente não tem e a Moderação e as Penalidades precisam mostrar, só na
// pilha descartável. É um cenário à parte: a semente e os números das telas já aprovadas não mudam enquanto ele não é ligado.
// - Tudo nasce das funções que o app e o painel chamam (relatar, sortear_pergunta, responder_pergunta, confirmar_resolucao,
//   denunciar, as varreduras do cron, admin_decidir_* e admin_penalidade_*), na ordem do tempo, com o relógio da transação.
//   Só duas coisas são postas à mão: as contas, em auth.users (o perfil nasce do gatilho), e o fim do banimento sem histórico
//   que a semente grava em conta_2042 e conta_2105, que o kit mostra com data, motivo e autor.
// - É determinístico: mesmos ids, contas, protocolos, horas, textos e operações. `resumo()` é o retrato, que o E3 compara de uma criação para a outra.
// - Dentro da transação, e só nela, a chance do sorteio vai a 100%, para a pergunta sempre sair, e os ids que o banco sorteia
//   seguem uma sequência (a fila desempata por eles). Os dois voltam antes do fim.
// - `criar` deixa o relógio fixo em 22/12/2026 15h30: com a hora real, o cron encerraria as suspensões. `apagar` tira tudo,
//   inclusive a auditoria do cenário, e solta o relógio.
// Precisa da semente e das contas de teste (admin-v1:semear e admin-v1:contas).
import { comLimpeza, ehPrincipal, ErroCurto, lit, rodar, sqlDescartavel } from './comum.mjs'
import { AGORA_FIXA, fixar, soltar } from './relogio.mjs'
import { idDe, sha256 } from './semear.mjs'

export const ULTIMO_PROTOCOLO = 43817 // o maior da semente: acima dele, só o que as provas criaram
const email = (apelido) => `caso_${apelido}@teste.local`
export const idDaConta = (apelido) => idDe('caso-conta', apelido)
const operacao = (nome) => lit(idDe('caso-operacao', nome))

// ----- contas -----
// Cada caso k usa os vizinhos k, k+1, k+4, k+14 e k+16 (módulo 21): duas pessoas nunca se encontram em mais de um caso, e
// a regra das contas ligadas não entra em cena.
const VIZINHOS = 21
const vizinho = (n) => 'vizinho_' + String((n % VIZINHOS) + 1).padStart(2, '0')
const doCaso = (k) => [0, 1, 4, 14, 16].map((d) => vizinho(k + d))
const CONTAS = [
  ...Array.from({ length: VIZINHOS }, (_, i) => [vizinho(i), `2026-0${3 + (i % 5)}-${String(10 + i).padStart(2, '0')} 09:00-03`]),
  ...[1, 2, 3, 4, 5].map((i) => ['chegou_agora_' + i, `2026-12-17 ${10 + i}:00-03`]), // menos de 7 dias: contas novas
  ['dupla_a', '2026-05-02 10:00-03'], ['dupla_b', '2026-06-08 10:00-03'],
  ...[0, 1, 2].map((i) => ['fila_' + (i + 1), `2026-12-12 09:0${i * 3}-03`]), // criadas em 6 minutos
  ['carro_rapido', '2026-04-11 10:00-03'], ['vira_noite', '2026-04-12 10:00-03'],
  ['mao_dupla', '2026-04-13 10:00-03'], ['fim_de_tarde', '2026-04-14 10:00-03'], ['praca_nova', '2026-04-15 10:00-03'],
  ['rua_de_cima', '2026-07-01 10:00-03'], ['duas_rodas', '2026-07-02 10:00-03'], ['ponto_final', '2026-07-03 10:00-03'], ['segunda_vez', '2026-07-04 10:00-03'],
  ['sem_rastro', '2026-07-05 10:00-03'], // banida e depois excluída pela própria pessoa: o perfil fica, sem apelido nem login
]

// ----- lugares ----- sem nenhuma ocorrência da semente a menos de 165 m (a pergunta procura até 150 m)
const EM = {
  novas1: [-23.196, -46.87], novas2: [-23.198, -46.87], divididas: [-23.204, -46.9], conserto1: [-23.208, -46.896], conserto2: [-23.206, -46.898],
  verificar1: [-23.204, -46.896], verificar2: [-23.192, -46.89], verificar3: [-23.196, -46.904], denunciado1: [-23.194, -46.88], denunciado2: [-23.19, -46.876],
  aprovado: [-23.186, -46.892], recusado: [-23.182, -46.882], falso: [-23.18, -46.888], ocultado: [-23.174, -46.904], dispensado: [-23.172, -46.916],
  dupla1: [-23.186, -46.906], dupla2: [-23.184, -46.902], dupla3: [-23.178, -46.914], emFila: [-23.172, -46.872],
  rapido1: [-23.206, -46.88], rapido2: [-23.172, -46.842], noite1: [-23.204, -46.864], noite2: [-23.17, -46.918],
  maoDupla: [-23.188, -46.87], devolver: [-23.164, -46.908], fimDeTarde: [-23.184, -46.852], pracaNova: [-23.178, -46.858],
}

// ----- os passos: [hora de São Paulo, SQL], postos em ordem no fim -----
function passos() {
  const p = []
  const em = (t, sql) => p.push([t, sql])
  const [dia, soma] = [(d, hm) => `2026-12-${String(d).padStart(2, '0')} ${hm}`, (hm, min) => { const m = Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3)) + min; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}` }]
  const relato = (d, hm, quem, caso, categoria, texto = null) => em(dia(d, hm), `perform pg_temp.relato(${lit(quem)}, ${lit(caso)}, ${lit(categoria)}, ${(EM[caso] ?? EM[caso.replace(/-.*/, '')]).join(', ')}, ${texto === null ? 'null' : lit(texto)});`)
  const resposta = (d, hm, quem, caso, r) => em(dia(d, hm), `perform pg_temp.resposta(${lit(quem)}, ${lit(caso)}, ${lit(r)});`)
  const publicado = (k, d, hm, caso, categoria, texto) => {
    const v = doCaso(k)
    relato(d, hm, v[0], caso, categoria, texto)
    resposta(d, soma(hm, 90), v[1], caso, 'sim')
    resposta(d, soma(hm, 210), v[2], caso, 'sim')
    return v
  }
  // Só contas novas: quem relatou chegou há menos de 7 dias, e as respostas atingem o mínimo.
  for (const [i, k, caso, texto] of [[4, 0, 'novas1', 'Buraco fundo na faixa da direita.'], [5, 1, 'novas2', 'Buraco perto do ponto de ônibus.']]) {
    const v = doCaso(k)
    relato(20, '09:10', 'chegou_agora_' + i, caso, 'buraco', texto)
    resposta(20, '11:00', v[1], caso, 'sim'); resposta(20, '12:30', v[2], caso, 'sim')
  }
  { // Respostas divididas: duas de cada lado.
    const v = doCaso(2)
    relato(21, '08:20', v[0], 'divididas', 'iluminacao', 'Poste apagado há três noites.')
    ;['sim', 'nao', 'nao', 'sim'].forEach((r, i) => resposta(21, `${10 + i}:00`, v[i + 1], 'divididas', r))
  }
  // Conserto confirmado só por contas novas.
  ;[['conserto1', 3, 'vazamento_esgoto', 'Água correndo pela sarjeta.', '08:30'], ['conserto2', 4, 'calcada', 'Calçada quebrada em frente ao mercado.', '13:30']].forEach(([caso, k, cat, texto, h]) => {
    publicado(k, 14, '08:00', caso, cat, texto)
    for (let i = 0; i < 3; i++) em(dia(21, soma(h, i * 45)), `perform pg_temp.confirma(${lit('chegou_agora_' + (i + 1))}, ${lit(caso)});`)
  })
  // Verificação: três respostas "não" seguidas à pergunta "continua?".
  ;[['verificar1', 5, 'lixo_entulho', 'Entulho na calçada.'], ['verificar2', 6, 'mato_alto', 'Mato alto no canteiro.'], ['verificar3', 7, 'sinalizacao', 'Placa de pare caída.'], ['falso', 8, 'buraco', 'Cratera no meio da rua.']].forEach(([caso, k, cat, texto]) => {
    const v = publicado(k, 10, '09:00', caso, cat, texto)
    ;[v[3], v[4], v[1]].forEach((quem, i) => resposta(20, `${14 + i}:20`, quem, caso, 'nao'))
  })
  // Relatos denunciados.
  ;[['denunciado1', 9, 'arvore', 'Galho grande apoiado na fiação.'], ['denunciado2', 10, 'outros', 'Tampa de bueiro solta.'], ['ocultado', 11, 'outros', 'Texto que cita uma pessoa pelo nome.'], ['dispensado', 12, 'iluminacao', 'Lâmpada piscando na praça.']].forEach(([caso, k, cat, texto]) => {
    const v = publicado(k, 16, '09:00', caso, cat, texto)
    em(dia(20, '17:05'), `perform pg_temp.denuncia(${lit(v[3])}, ${lit(caso)}, 'A descrição não corresponde ao local.');`)
    if (caso !== 'dispensado') em(dia(20, '18:40'), `perform pg_temp.denuncia(${lit(v[4])}, ${lit(caso)}, 'Expõe outra pessoa.');`)
  })
  // Para o histórico: uma publicação aprovada e uma recusada.
  ;[['aprovado', 13, 'buraco', 'Buraco na saída da garagem.'], ['recusado', 14, 'lixo_entulho', 'Sacos de lixo na esquina.']].forEach(([caso, k, cat, texto]) => {
    const v = doCaso(k)
    relato(19, '08:00', v[0], caso, cat, texto)
    ;['sim', 'nao', 'nao', 'sim'].forEach((r, i) => resposta(19, `${10 + i}:00`, v[i + 1], caso, r))
  })
  // Fraudes: duas contas nas mesmas três ocorrências em poucos minutos; três contas criadas em sequência na mesma ocorrência.
  ;[['dupla1', 18, '10:00', 'buraco'], ['dupla2', 19, '15:00', 'calcada'], ['dupla3', 20, '10:30', 'sinalizacao']].forEach(([caso, d, h, cat]) => {
    relato(d, h, 'dupla_a', caso, cat, 'Precisa de reparo.'); relato(d, soma(h, 4), 'dupla_b', caso, cat, 'Precisa de reparo urgente.')
  })
  ;[1, 2, 3].forEach((i) => relato(20, soma('14:00', i * 25), 'fila_' + i, 'emFila', 'buraco', 'Buraco na pista.'))
  // Deslocamento atípico: 5,4 km em 1 minuto (captura 12) e um trecho que cruza a meia-noite.
  relato(21, '10:41', 'carro_rapido', 'rapido1', 'arvore', 'Árvore caída, ocupa meia pista.')
  relato(21, '10:42', 'carro_rapido', 'rapido2', 'arvore')
  relato(20, '23:59', 'vira_noite', 'noite1', 'arvore', 'Raiz levantando a calçada.')
  relato(21, '00:01', 'vira_noite', 'noite2', 'arvore', 'Galho na fiação.')
  // Ações em sequência: cinco relatos em dois minutos, no mesmo lugar.
  ;[['mao_dupla', 'maoDupla', 21, '16:00'], ['fim_de_tarde', 'fimDeTarde', 19, '17:30'], ['praca_nova', 'pracaNova', 19, '18:30']].forEach(([quem, caso, d, h]) => {
    ['buraco', 'calcada', 'iluminacao', 'mato_alto', 'sinalizacao'].forEach((cat, i) => relato(d, `${soma(h, Math.floor(i / 2))}:${i % 2 ? 30 : '00'}`, quem, `${caso}-${cat}`, cat))
  })
  // As varreduras do cron: a primeira esvazia a fila que a semente deixou.
  em(dia(1, '00:00'), 'loop perform app.varrer_deslocamentos(); exit when not exists (select 1 from app.deslocamentos_pendentes); end loop;')
  for (const [d, h] of [[21, '00:05'], [21, '10:45'], [22, '15:20']]) em(dia(d, h), 'perform app.varrer_deslocamentos();')
  for (const [d, h] of [[20, '15:30'], [21, '15:30'], [22, '15:15']]) em(dia(d, h), 'perform app.varrer_suspeitas();')
  // Decisões da equipe.
  const decide = (d, hm, nome, sql) => em(dia(d, hm), `perform pg_temp.equipe('moderacao_teste'); ${sql(operacao(nome))}`)
  const doProblema = (caso, fila, decisao, motivo) => (op) => `perform pg_temp.decide_problema(${lit(caso)}, ${lit(fila)}, ${lit(decisao)}, ${lit(motivo)}, ${op});`
  const doRelato = (caso, decisao, motivo) => (op) => `perform pg_temp.decide_relato(${lit(caso)}, ${lit(decisao)}, ${lit(motivo)}, ${op});`
  const daConta = (quem, decisao, motivo) => (op) => `perform pg_temp.decide_conta(${lit(quem)}, ${lit(decisao)}, ${lit(motivo)}, ${op});`
  decide(20, '09:40', 'aprovado', doProblema('aprovado', 'publicacao', 'aprovar', 'A foto da rua confirma o buraco.'))
  decide(20, '10:05', 'recusado', doProblema('recusado', 'publicacao', 'recusar', 'O local informado não tem o problema relatado.'))
  decide(21, '09:15', 'falso', doProblema('falso', 'verificacao', 'falso', 'A equipe foi ao local e não havia cratera.'))
  decide(21, '09:30', 'ocultado', doRelato('ocultado', 'ocultar', 'O texto expõe outra pessoa.'))
  decide(21, '09:45', 'dispensado', doRelato('dispensado', 'dispensar', 'A descrição corresponde ao local.'))
  decide(20, '11:10', 'mantida', daConta('fim_de_tarde', 'manter', 'Ainda sem explicação para a sequência de relatos.'))
  decide(20, '11:25', 'liberada', daConta('praca_nova', 'liberar', 'Relatos conferidos: são problemas diferentes na mesma praça.'))
  // Penalidades: as seis do kit e os outros fins possíveis.
  const pune = (d, hm, nome, quem, tipo, dias, motivo) => em(dia(d, hm), `perform pg_temp.equipe('gestao_teste'); perform admin_penalidade_aplicar(pg_temp.conta(${lit(quem)}), ${lit(tipo)}, ${dias}, ${lit(motivo)}, ${operacao(nome)});`)
  const reverte = (d, hm, nome, quem, motivo) => em(dia(d, hm), `perform pg_temp.equipe('gestao_teste'); perform admin_penalidade_reverter(x.id, ${lit(motivo)}, x.versao, ${operacao(nome)}) from app.penalidades x where x.usuario_id = pg_temp.conta(${lit(quem)}) and x.encerrada_em is null;`)
  const expira = (d, hm) => em(dia(d, hm), 'perform app.encerrar_penalidades();')
  pune(7, '05:54', 'p2105', 'conta_2105', 'banimento', null, 'Manipulação recorrente de confirmações com contas vinculadas.')
  pune(12, '15:30', 'p2114', 'conta_2114', 'suspensao', 7, 'Apoios repetidos em locais incompatíveis com os horários informados.')
  pune(14, '05:54', 'p2093', 'conta_2093', 'suspensao', 30, 'Relatos duplicados enviados em sequência após orientação.')
  pune(19, '19:34', 'p2071', 'conta_2071', 'suspensao', 3, 'Publicação repetida da mesma foto em endereços diferentes.')
  pune(19, '22:42', 'p2042', 'conta_2042', 'banimento', null, 'Reincidência no uso de contas coordenadas para confirmar consertos inexistentes.')
  pune(21, '08:18', 'p2018', 'conta_2018', 'suspensao', 7, 'Confirmações em massa verificadas em ocorrências de bairros distantes.')
  pune(2, '10:00', 'expirada', 'rua_de_cima', 'suspensao', 3, 'Relatos repetidos depois do aviso.')
  pune(8, '10:00', 'revertida', 'duas_rodas', 'suspensao', 30, 'Denúncias em série sem fundamento.')
  reverte(9, '14:00', 'revertida-fim', 'duas_rodas', 'As denúncias foram conferidas e tinham fundamento.')
  pune(10, '16:00', 'ban-revertido', 'ponto_final', 'banimento', null, 'Conta apontada como duplicada.')
  reverte(11, '09:00', 'ban-revertido-fim', 'ponto_final', 'A pessoa comprovou que a conta é única.')
  pune(15, '11:00', 'substituida', 'segunda_vez', 'suspensao', 15, 'Relatos falsos em sequência.')
  pune(17, '17:00', 'substituida-fim', 'segunda_vez', 'banimento', null, 'Repetiu os relatos falsos durante a suspensão.')
  // Quem foi banida se excluiu depois: a ocorrência perdeu a resposta dela e voltou à validação, e quem contribuiu perdeu os
  // pontos. É o caso da devolução aos moradores (admin_devolucao_ocorrencia).
  { const v = doCaso(15)
    relato(12, '09:00', v[0], 'devolver', 'calcada', 'Degrau solto na escadaria.')
    resposta(12, '10:30', v[1], 'devolver', 'sim'); resposta(12, '12:30', 'sem_rastro', 'devolver', 'sim')
    pune(18, '12:00', 'devolver', 'sem_rastro', 'banimento', null, 'Conta criada para confirmar problemas.')
    em(dia(19, '12:00'), "perform pg_temp.sou('sem_rastro'); perform public.excluir_minha_conta();") }
  for (const [d, h] of [[5, '10:01'], [19, '15:31'], [22, '15:25']]) expira(d, h)
  // O sort é estável: na mesma hora, vale a ordem de cima.
  return p.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
}

const SQL_AJUDA = `
create temp table caso (nome text primary key, problema uuid not null) on commit drop;
create function pg_temp.conta(a text) returns uuid language plpgsql as $$
declare v uuid; begin select id into strict v from public.perfis where apelido = a; return v; end $$;
create function pg_temp.sou(a text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.conta(a), 'role', 'authenticated', 'aal', 'aal1')::text, true) $$;
create function pg_temp.equipe(m text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', (select usuario_id from app.admin_equipe where email = m || '@teste.local'), 'role', 'authenticated', 'aal', 'aal2')::text, true) $$;
create function pg_temp.relato(quem text, c text, cat public.categoria, la float8, lo float8, texto text) returns void language plpgsql as $$
declare v uuid; begin
  perform pg_temp.sou(quem);
  v := public.relatar(cat, la, lo, la, lo, p_descricao => texto, p_precisao_m => 12);
  insert into caso values (c, v) on conflict do nothing;
  if v <> (select problema from caso where nome = c) then raise exception 'caso %: o relato caiu em outra ocorrência', c; end if; end $$;
create function pg_temp.resposta(quem text, c text, r text) returns void language plpgsql as $$
declare v record; s jsonb; begin
  select pr.id, st_y(pr.ponto::extensions.geometry) la, st_x(pr.ponto::extensions.geometry) lo into strict v from caso join public.problemas pr on pr.id = problema where nome = c;
  perform pg_temp.sou(quem);
  s := public.sortear_pergunta(v.la, v.lo);
  if (s->>'problema_id')::uuid is distinct from v.id then raise exception 'caso %: a pergunta de % não saiu (%)', c, quem, s; end if;
  perform public.responder_pergunta((s->>'id')::uuid, r, v.la, v.lo); end $$;
create function pg_temp.confirma(quem text, c text) returns void language plpgsql as $$ begin
  perform pg_temp.sou(quem);
  perform public.confirmar_resolucao(pr.id, st_y(pr.ponto::extensions.geometry), st_x(pr.ponto::extensions.geometry), 12) from caso join public.problemas pr on pr.id = problema where nome = c; end $$;
create function pg_temp.relato_de(c text) returns uuid language sql as $$ select r.id from caso join public.relatos r on r.problema_id = problema where nome = c order by r.criado_em, r.ordem limit 1 $$;
create function pg_temp.denuncia(quem text, c text, motivo text) returns void language plpgsql as $$ begin
  perform pg_temp.sou(quem); perform public.denunciar(pg_temp.relato_de(c), motivo); end $$;
-- As decisões levam o estado que a tela leria: o do detalhe do item.
create function pg_temp.decide_problema(c text, fila text, decisao text, motivo text, op uuid) returns void language plpgsql as $$
declare v uuid := (select problema from caso where nome = c); begin
  perform public.admin_decidir_problema(v, fila, decisao, motivo, public.admin_sinal_detalhe('problema:' || v || ':' || fila)->'estado_esperado', op); end $$;
create function pg_temp.decide_relato(c text, decisao text, motivo text, op uuid) returns void language plpgsql as $$
declare v uuid := pg_temp.relato_de(c); begin
  perform public.admin_decidir_relato(v, decisao, motivo, public.admin_sinal_detalhe('relato:' || v)->'estado_esperado', op); end $$;
create function pg_temp.decide_conta(quem text, decisao text, motivo text, op uuid) returns void language plpgsql as $$
declare v uuid := pg_temp.conta(quem); d jsonb; begin
  select x into strict d from jsonb_array_elements(public.admin_sinal_detalhe('conta:' || v)->'contas') x where x->>'conta_id' = v::text;
  perform public.admin_decidir_conta(v, decisao, motivo, array(select (s->>'sinal_id')::uuid from jsonb_array_elements(d->'sinais') s), d->'estado_esperado', op); end $$;`

// Troca o valor padrão dos ids sorteados pelo banco, nas tabelas que têm um.
const idsPadrao = (expressao) => `do $ids$ declare t record; begin
  for t in select * from _ids loop execute format('alter table %s alter column %I set default ${expressao}', t.tabela, t.coluna); end loop; end $ids$;`
const SQL_IDS = `create temp sequence caso_id;
create temp table _ids on commit drop as select d.adrelid::regclass as tabela, a.attname as coluna from pg_attrdef d join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
 where d.adrelid::regclass in (${['public.problemas', 'public.relatos', 'public.sorteios', 'public.confirmacoes_resolucao', 'public.denuncias', 'public.sinais_suspeita', 'app.penalidades'].map((t) => `'${t}'`).join(', ')}) and pg_get_expr(d.adbin, d.adrelid) = 'gen_random_uuid()';`

const DO_KIT = ['conta_2018', 'conta_2042', 'conta_2071', 'conta_2093', 'conta_2105', 'conta_2114']
const BANIDAS_NA_SEMENTE = ['conta_2042', 'conta_2105']

// Tira o cenário e tudo o que as provas fizeram em cima dele: as ocorrências acima da semente, as contas caso_*, o que o
// morador de teste fez, as penalidades e a auditoria destes objetos (o protocolo volta a ser usado, e uma linha antiga
// apontaria para a ocorrência errada).
const SQL_APAGAR = `
create temp table _c on commit drop as select id, true as sai from public.perfis where id in (${CONTAS.map(([a]) => `'${idDaConta(a)}'`).join(', ')})
  union select id, false from auth.users where email = 'cidadao_teste@teste.local';
create temp table _k on commit drop as select id from public.perfis where apelido in (${DO_KIT.map(lit).join(', ')});
create temp table _p on commit drop as select id from public.problemas where protocolo > ${ULTIMO_PROTOCOLO};
create temp table _o on commit drop as select distinct a.id, a.operacao_id from app.admin_auditoria a
 where a.protocolo > ${ULTIMO_PROTOCOLO} or a.objeto_id in (select id::text from _c union select id::text from _k union select id::text from _p
   union select r.id::text from public.relatos r where r.problema_id in (select id from _p));
alter table app.admin_auditoria disable trigger auditoria_imutavel;
delete from app.admin_auditoria a using _o where a.id = _o.id;
alter table app.admin_auditoria enable trigger auditoria_imutavel;
delete from app.admin_operacoes o using _o where o.operacao_id = _o.operacao_id;
delete from app.penalidades where usuario_id in (select id from _c union select id from _k);
delete from public.problemas where id in (select id from _p);
${['pontos_lancamentos', 'denuncias', 'relatos', 'confirmacoes_resolucao', 'contestacoes', 'vistos', 'sorteios', 'sinais_suspeita'].map((t) => `delete from public.${t} where usuario_id in (select id from _c);`).join('\n')}
update public.perfis set banido = false, em_observacao = false, observacao_desde = null, liberada_em = null where id in (select id from _c union select id from _k);
update public.perfis set recalculo_pendente = false where id in (select id from _c); -- nada delas ficou por recalcular
update public.perfis set banido = true where apelido in (${BANIDAS_NA_SEMENTE.map(lit).join(', ')});
delete from public.perfis where id in (select id from _c where sai);
delete from auth.users where id in (select id from _c where sai);
delete from app.deslocamentos_pendentes where usuario_id in (select id from _c union select id from _k);
select setval('public.problemas_protocolo_seq', (select max(protocolo) from public.problemas));`

function exigirBase() {
  const tem = sqlDescartavel(`select (select count(*) from public.problemas where protocolo = ${ULTIMO_PROTOCOLO}) + (select count(*) from app.admin_equipe where email in ('moderacao_teste@teste.local', 'gestao_teste@teste.local') and usuario_id is not null)`)
  if (tem !== '3') throw new ErroCurto('Faltam a semente ou as contas de teste: rode admin-v1:semear -- --aplicar e admin-v1:contas antes.')
}

export function apagarCasosModeracao() {
  sqlDescartavel(`begin;${SQL_APAGAR}\ncommit;`)
}

// Refaz o cenário do zero. O relógio é o da transação; quem chama cuida do relógio do banco.
export function criarCasosModeracao() {
  exigirBase()
  sqlDescartavel(`begin;${SQL_APAGAR}
create temp table _cfg on commit drop as select chave, valor from public.config where chave = 'sorteio_chance_pct';
update public.config set valor = 100 where chave = 'sorteio_chance_pct';
insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at) values
${CONTAS.map(([a, d]) => `('${idDaConta(a)}', 'authenticated', 'authenticated', '${email(a)}', '${d}', '${d}', '${d}')`).join(',\n')};
${SQL_AJUDA}
${SQL_IDS}
${idsPadrao("md5(''jdo-caso-'' || nextval(''pg_temp.caso_id''))::uuid")}
update public.perfis set banido = false where apelido in (${BANIDAS_NA_SEMENTE.map(lit).join(', ')});
do $passos$ begin
${CONTAS.map(([a]) => `perform set_config('request.jwt.claims', '{"sub":"${idDaConta(a)}","role":"authenticated"}', true); perform public.definir_apelido('${a}');`).join('\n')}
${passos().map(([t, sql]) => `perform set_config('app.agora_teste', '${t}-03', true); ${sql}`).join('\n')}
end $passos$;
update public.config c set valor = _cfg.valor from _cfg where c.chave = _cfg.chave;
${idsPadrao('gen_random_uuid()')}
commit;`)
}

// A ocorrência de um caso, pelo lugar dele (cada lugar tem uma, menos os das ações em sequência).
export function idDoCaso(nome) {
  const [lat, lng] = EM[nome]
  return sqlDescartavel(`select id from public.problemas where protocolo > ${ULTIMO_PROTOCOLO} and extensions.st_dwithin(ponto, app.ponto_de(${lat}, ${lng}), 5) order by protocolo limit 1`)
}
export const lugarDoCaso = (nome) => EM[nome]

// O morador de teste ganha um alerta de verdade, para aparecer na fila: dois relatos longe um do outro em um minuto.
export function moradorNaFila() {
  sqlDescartavel(`begin;${SQL_AJUDA}
select set_config('request.jwt.claims', json_build_object('sub', (select id from auth.users where email = 'cidadao_teste@teste.local'), 'role', 'authenticated')::text, true);
${[['09:00', 'rapido1'], ['09:01', 'rapido2']].map(([h, c]) => `select set_config('app.agora_teste', '2026-12-22 ${h}-03', true); select public.relatar('outros', ${EM[c].join(', ')}, ${EM[c].join(', ')}, p_descricao => 'Relato do morador de teste.', p_precisao_m => 12);`).join('\n')}
select set_config('app.agora_teste', '2026-12-22 09:05-03', true); select app.varrer_deslocamentos();
commit;`)
}

// Para as provas que mexem nele (rodarPartes): entra com o relógio fixo, sai sem deixar nada.
export const CENARIO = {
  // A base é conferida antes de mexer no relógio; se algo falhar depois, ele volta.
  async criar() {
    exigirBase()
    try { await fixar(); criarCasosModeracao() } catch (e) { await comLimpeza(() => { throw e }, soltar) }
  },
  apagar: () => comLimpeza(apagarCasosModeracao, soltar),
}
// Há algo dele no banco?
export const cenarioLigado = () => sqlDescartavel(`select exists (select 1 from public.problemas where protocolo > ${ULTIMO_PROTOCOLO}) or exists (select 1 from auth.users where email::text like 'caso\\_%@teste.local')`) === 't'

// O retrato do cenário: igual a cada vez que ele é criado.
export const resumo = () => sqlDescartavel(`
select 'fila|' || i.tipo || '|' || i.causa || '|' || coalesce(pr.protocolo::text, '-') || '|' || coalesce(pf.apelido::text, '-') || '|' || (i.data_fila at time zone 'UTC') || '|' || i.item
  from app.fila_itens() i left join public.problemas pr on pr.id = i.problema_id left join public.perfis pf on pf.id = i.usuario_id
 where pr.protocolo > ${ULTIMO_PROTOCOLO} or pf.id in (select id from auth.users)
union all select 'ocorrência|' || protocolo || '|' || categoria || '|' || status || '|' || em_analise || '|' || coalesce(analise_motivo, '-') || '|' || coalesce((select causa from app.analise_causa c where c.problema_id = p.id), '-') || '|' || (criado_em at time zone 'UTC')
  from public.problemas p where protocolo > ${ULTIMO_PROTOCOLO}
union all select 'conta|' || apelido || '|' || em_observacao || '|' || banido || '|' || coalesce((observacao_desde at time zone 'UTC')::text, '-') from public.perfis where id in (select id from auth.users where email::text like 'caso\\_%')
union all select 'penalidade|' || coalesce(pf.apelido::text, 'conta excluída') || '|' || x.tipo || '|' || coalesce(x.dias::text, '-') || '|' || (x.inicio at time zone 'UTC') || '|' || coalesce(x.encerrada_motivo, 'em aberto') from app.penalidades x join public.perfis pf on pf.id = x.usuario_id
union all select 'decisão|' || a.acao || '|' || coalesce(a.contexto->>'rotulo', '-') || '|' || coalesce(a.protocolo::text, '-') || '|' || (a.criado_em at time zone 'UTC') from app.admin_auditoria a
 where a.operacao_id is not null and (a.protocolo > ${ULTIMO_PROTOCOLO} or a.area = 'penalidades' or a.objeto_id in (select id::text from auth.users))
order by 1`)

if (ehPrincipal(import.meta.url)) {
  rodar(async () => {
    const cmd = process.argv[2]
    if (cmd === 'criar') {
      await CENARIO.criar()
      const r = resumo()
      console.log(r)
      console.log(`Cenário criado (retrato ${sha256(r).slice(0, 16)}). O relógio ficou fixo em ${AGORA_FIXA}: solte com "casos-moderacao -- apagar" ou "relogio -- soltar".`)
    } else if (cmd === 'apagar') {
      await CENARIO.apagar()
      console.log('Cenário apagado e relógio solto.')
    } else throw new ErroCurto('Uso: npm run admin-v1:casos-moderacao -- criar|apagar')
  })
}
