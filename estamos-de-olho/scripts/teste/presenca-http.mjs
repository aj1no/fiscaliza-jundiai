// teste:presenca — prova por HTTP a presença com uma fonte de verdade (P4, C1 e C2): a precisão
// do GPS vai ao servidor e é recusada acima de precisao_max_m; a distância, acima de
// raio_presenca_m. Usa a conta de teste:criar (scripts/teste/.contas.json; a senha nunca é
// impressa). Cada passo imprime "OK"; na primeira falha, limpa o que criou e sai com código 1.
// Só chama relatar e lê public.config: nenhum canal externo (canais.js) é tocado.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { ambienteLocal, cliente, ErroCurto, lit, rodar, sql } from './comum.mjs'

const ARQUIVO_CONTAS = new URL('./.contas.json', import.meta.url)
const CONTA = 'caio_teste@teste.local'
// marca nos relatos deste teste, para achar sobras de uma execução interrompida
const MARCA = 'teste:presenca (prova HTTP da precisão)'

function lerConta(email) {
  if (!existsSync(ARQUIVO_CONTAS)) {
    throw new ErroCurto('Faltam as contas de teste. Rode antes: npm run teste:criar')
  }
  const { senha, contas } = JSON.parse(readFileSync(ARQUIVO_CONTAS, 'utf8'))
  if (!senha || !contas?.some((c) => c.email === email)) {
    throw new ErroCurto(`A conta ${email} não está em scripts/teste/.contas.json. Rode: npm run teste:criar`)
  }
  return { email, senha }
}

// Centro de um bairro dentro de Jundiaí sem nenhum problema a menos de 3 km, com um segundo
// ponto a 2 km dele também dentro da área (o pino longe da pessoa).
function pontos() {
  const l = sql(`
select ST_Y(b.centro::geometry) || ' ' || ST_X(b.centro::geometry) || ' ' ||
       ST_Y(l.ponto::geometry) || ' ' || ST_X(l.ponto::geometry) || ' ' ||
       ST_Y(p.ponto::geometry) || ' ' || ST_X(p.ponto::geometry)
  from public.bairros b
  cross join lateral (
    select ST_Project(b.centro, 2000, radians(az)) as ponto
      from unnest(array[0, 90, 180, 270]) az
     where app.dentro_da_area(ST_Project(b.centro, 2000, radians(az)))
     limit 1) l
  cross join lateral (select ST_Project(b.centro, 50, 0) as ponto) p
 where b.centro is not null and app.dentro_da_area(b.centro)
   and not exists (select 1 from public.problemas pr where ST_DWithin(pr.ponto, b.centro, 3000))
 order by b.id desc
 limit 1`)
  if (!l) throw new ErroCurto('Nenhum bairro livre dentro da área para o teste de presença.')
  const [lat, lng, longeLat, longeLng, pertoLat, pertoLng] = l.split(' ').map(Number)
  return { pessoa: { lat, lng }, longe: { lat: longeLat, lng: longeLng }, perto: { lat: pertoLat, lng: pertoLng } }
}

function limparSobras(uid) {
  return Number(sql(`
begin;
create temp table _sobras on commit drop as
  select distinct r.problema_id as id from public.relatos r
   where r.usuario_id = ${lit(uid)}::uuid and r.descricao = ${lit(MARCA)};
delete from public.pontos_lancamentos where problema_id in (select id from _sobras);
delete from public.problemas where id in (select id from _sobras);
select count(*) from _sobras;
commit;`))
}

async function main() {
  const env = ambienteLocal()
  const { email, senha } = lerConta(CONTA)
  const anon = cliente(env.url, env.anon)
  const c = cliente(env.url, env.anon)
  const login = await c.auth.signInWithPassword({ email, password: senha })
  if (login.error) throw new ErroCurto(`entrar ${email}: ${login.error.message}`)
  const uid = login.data.user.id

  const sobras = limparSobras(uid)
  if (sobras) console.log(`Sobras de uma execução anterior apagadas: ${sobras} problema(s).`)

  const { pessoa, longe, perto } = pontos()
  const relatar = (pino, extra = {}) => c.rpc('relatar', {
    p_categoria: 'buraco', p_lat: pino.lat, p_lng: pino.lng, p_user_lat: pessoa.lat, p_user_lng: pessoa.lng,
    p_descricao: MARCA, p_foto_path: null, p_problema_id: null, ...extra,
  })

  let n = 0
  let problema = null
  const passo = async (nome, fn) => {
    n++
    try {
      await fn()
    } catch (e) {
      throw new ErroCurto(`FALHOU ${n}. ${nome}: ${e?.message ?? e}`)
    }
    console.log(`OK ${n}. ${nome}`)
  }

  try {
    await passo('anon lê os limites na config: precisao_max_m 100, idade_max_s 30, raio_presenca_m 150', async () => {
      const { data, error } = await anon.from('config').select('chave, valor')
        .in('chave', ['precisao_max_m', 'idade_max_s', 'raio_presenca_m'])
      assert.equal(error, null, `config: ${error?.message}`)
      const valores = Object.fromEntries(data.map((l) => [l.chave, Number(l.valor)]))
      assert.deepEqual(valores, { precisao_max_m: 100, idade_max_s: 30, raio_presenca_m: 150 })
    })

    await passo('relatar com o pino a 2 km da pessoa dá fora_do_raio', async () => {
      const { data, error } = await relatar(longe, { p_precisao_m: 12 })
      assert.equal(data, null)
      assert.equal(error?.message, 'fora_do_raio')
    })

    await passo('p_precisao_m 101 dá gps_impreciso', async () => {
      const { data, error } = await relatar(perto, { p_precisao_m: 101 })
      assert.equal(data, null)
      assert.equal(error?.message, 'gps_impreciso')
    })

    await passo('sem p_precisao_m dá gps_impreciso', async () => {
      const { data, error } = await relatar(perto)
      assert.equal(data, null)
      assert.equal(error?.message, 'gps_impreciso')
    })

    await passo('precisão de 12 m e o pino a 50 m da pessoa: o relato passa', async () => {
      const { data, error } = await relatar(perto, { p_precisao_m: 12 })
      assert.equal(error, null, `relatar: ${error?.message}`)
      assert.match(String(data), /^[0-9a-f-]{36}$/)
      problema = data
      const status = sql(`select status from public.problemas where id = ${lit(problema)}::uuid`)
      assert.equal(status, 'pendente')
    })

    await passo('as recusas não gravaram nada: só o relato aceito existe', async () => {
      const total = Number(sql(`select count(*) from public.relatos
 where usuario_id = ${lit(uid)}::uuid and descricao = ${lit(MARCA)}`))
      assert.equal(total, 1)
    })
  } finally {
    limparSobras(uid)
  }
  const resto = Number(sql(`select count(*) from public.relatos
 where usuario_id = ${lit(uid)}::uuid and descricao = ${lit(MARCA)}`))
  assert.equal(resto, 0, 'sobrou relato do teste')
  console.log(`OK ${n + 1}. limpeza: ${problema ? 'o problema do teste apagado' : 'nada a apagar'}`)
}

rodar(main)
