// teste:mapa — prova por HTTP (anon) o corte de problemas_no_mapa e a cobertura de
// problemas_na_area. Para N = 999, 1000 e 1001 problemas abertos sintéticos dentro de Jundiaí:
// * problemas_no_mapa devolve no máximo 1000 linhas (max_rows do PostgREST): com mais, corta;
// * problemas_na_area, percorrendo caixas de até 0,5° de lado com limite 500 e subdividindo a
//   caixa que vem incompleta (limite + 1 linhas), devolve todos os N, sem repetir nenhum.
// Imprime o tempo e os bytes de cada modo. No fim apaga tudo o que criou: é repetível.
// Os problemas sintéticos têm criado_em em 2001-01-01 (a marca para achar sobras).
import assert from 'node:assert/strict'
import { ambienteLocal, ErroCurto, rodar, sql } from './comum.mjs'

const TAMANHOS = [999, 1000, 1001]
const LIMITE = 500
const LADO_MAX = 0.5
const MAX_ROWS = 1000
const MARCA_INICIO = '2001-01-01 00:00+00'
const MARCA_FIM = '2001-01-02 00:00+00'

function apagarSinteticos() {
  return Number(sql(`
with d as (
  delete from public.problemas
   where criado_em >= '${MARCA_INICIO}' and criado_em < '${MARCA_FIM}'
  returning 1)
select count(*) from d;`))
}

// N pontos aleatórios (semente fixa) dentro do contorno de Jundiaí, abertos, com criado_em
// distinto dentro do dia da marca. Devolve os ids.
function criarSinteticos(n) {
  const saida = sql(`
select setseed(0.4242);
with caixa as (
  select ST_XMin(e) x0, ST_YMin(e) y0, ST_XMax(e) x1, ST_YMax(e) y1
    from (select ST_Extent(geom) e from public.areas_atendidas) a
), candidatos as (
  select g, app.ponto_de(y0 + random() * (y1 - y0), x0 + random() * (x1 - x0)) p
    from caixa, generate_series(1, ${n * 4}) g
), dentro as (
  select row_number() over (order by g) i, p from candidatos where app.dentro_da_area(p)
), novos as (
  insert into public.problemas (categoria, ponto, status, criado_em, publicado_em)
  select 'buraco', p, 'aberto',
         timestamptz '${MARCA_INICIO}' + i * interval '1 second',
         timestamptz '${MARCA_INICIO}' + i * interval '1 second'
    from dentro where i <= ${n}
  returning id)
select id from novos;`)
  const ids = saida.split(/\r?\n/).filter((l) => /^[0-9a-f-]{36}$/.test(l))
  if (ids.length !== n) throw new ErroCurto(`criou ${ids.length} de ${n} problemas sintéticos`)
  return ids
}

// Chamada anon por HTTP puro, para medir bytes e tempo de verdade.
async function rpcAnon(env, nome, corpo) {
  const t0 = performance.now()
  const res = await fetch(`${env.url}/rest/v1/rpc/${nome}`, {
    method: 'POST',
    headers: { apikey: env.anon, Authorization: `Bearer ${env.anon}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
  })
  const texto = await res.text()
  const ms = performance.now() - t0
  if (!res.ok) throw new ErroCurto(`${nome}: HTTP ${res.status} ${texto.slice(0, 200)}`)
  return { linhas: JSON.parse(texto), bytes: Buffer.byteLength(texto), ms }
}

function caixaDaArea() {
  const [oeste, sul, leste, norte] = sql(`
select concat_ws(' ', ST_XMin(e), ST_YMin(e), ST_XMax(e), ST_YMax(e))
  from (select ST_Extent(geom) e from public.areas_atendidas) a`).split(' ').map(Number)
  return { oeste, sul, leste, norte }
}

// Grade inicial: caixas de no máximo LADO_MAX que cobrem a área.
function grade(c) {
  const nx = Math.max(1, Math.ceil((c.leste - c.oeste) / LADO_MAX))
  const ny = Math.max(1, Math.ceil((c.norte - c.sul) / LADO_MAX))
  const dx = (c.leste - c.oeste) / nx
  const dy = (c.norte - c.sul) / ny
  const caixas = []
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      caixas.push({ oeste: c.oeste + i * dx, sul: c.sul + j * dy, leste: c.oeste + (i + 1) * dx, norte: c.sul + (j + 1) * dy })
    }
  }
  return caixas
}

function quartos(c) {
  const mx = (c.oeste + c.leste) / 2
  const my = (c.sul + c.norte) / 2
  return [
    { oeste: c.oeste, sul: c.sul, leste: mx, norte: my },
    { oeste: mx, sul: c.sul, leste: c.leste, norte: my },
    { oeste: c.oeste, sul: my, leste: mx, norte: c.norte },
    { oeste: mx, sul: my, leste: c.leste, norte: c.norte },
  ]
}

// Percorre a grade; caixa incompleta é descartada e subdividida em 4.
// As bordas das caixas vizinhas se tocam e o filtro do servidor é inclusivo (ST_Intersects):
// um ponto exatamente na divisa vem nas duas caixas. Por isso a junção conta por id (Map) e
// separa essas repetições de borda; qualquer outra repetição é erro.
async function percorrerArea(env, area) {
  const fila = grade(area)
  const vistos = new Map() // id -> quantas vezes veio
  let consultas = 0
  let incompletas = 0
  let bordas = 0
  let bytes = 0
  let ms = 0
  while (fila.length) {
    const c = fila.shift()
    const r = await rpcAnon(env, 'problemas_na_area', {
      p_oeste: c.oeste, p_sul: c.sul, p_leste: c.leste, p_norte: c.norte,
      p_status: 'abertos', p_limite: LIMITE,
    })
    consultas++
    bytes += r.bytes
    ms += r.ms
    assert.ok(r.linhas.length <= LIMITE + 1, `caixa devolveu ${r.linhas.length} linhas (mais que limite + 1)`)
    if (r.linhas.length > LIMITE) {
      incompletas++
      fila.push(...quartos(c))
      continue
    }
    for (const l of r.linhas) {
      const ja = vistos.get(l.id)
      if (ja) {
        const naBorda = [c.oeste, c.leste].includes(l.lng) || [c.sul, c.norte].includes(l.lat)
        if (!naBorda) throw new ErroCurto(`id ${l.id} repetido fora da borda das caixas`)
        bordas++
        continue
      }
      vistos.set(l.id, 1)
    }
  }
  return { vistos, consultas, incompletas, bordas, bytes, ms }
}

const kb = (b) => `${(b / 1024).toFixed(1)} KB`
const tempo = (ms) => `${ms.toFixed(0)} ms`

async function main() {
  const env = ambienteLocal()
  const sobras = apagarSinteticos()
  if (sobras) console.log(`Sobras de uma execução anterior apagadas: ${sobras} problema(s).`)
  const area = caixaDaArea()

  let n = 0
  const passo = async (nome, fn) => {
    n++
    try {
      await fn()
    } catch (e) {
      throw new ErroCurto(`FALHOU ${n}. ${nome}: ${e?.message ?? e}`)
    }
  }

  try {
    for (const N of TAMANHOS) {
      apagarSinteticos()
      const ids = criarSinteticos(N)
      const outros = Number(sql(`select count(*) from public.problemas where status = 'aberto'`)) - N
      const total = N + outros

      await passo(`N=${N}: problemas_no_mapa corta em ${MAX_ROWS}`, async () => {
        const r = await rpcAnon(env, 'problemas_no_mapa', { p_status: 'abertos' })
        const esperado = Math.min(total, MAX_ROWS)
        assert.equal(r.linhas.length, esperado, `devolveu ${r.linhas.length}, esperado ${esperado}`)
        const nossos = new Set(ids)
        const faltam = N - r.linhas.filter((l) => nossos.has(l.id)).length
        console.log(`OK ${n}. N=${N} (+${outros} outros abertos) · problemas_no_mapa: ${r.linhas.length} linhas`
          + `${total > MAX_ROWS ? ` (corte: faltam ${total - r.linhas.length}, ${faltam} dos sintéticos)` : ', sem corte'}`
          + ` · ${tempo(r.ms)} · ${kb(r.bytes)}`)
      })

      await passo(`N=${N}: problemas_na_area cobre todos sem repetir`, async () => {
        const r = await percorrerArea(env, area)
        const faltando = ids.filter((id) => !r.vistos.has(id)).length
        assert.equal(faltando, 0, `${faltando} sintético(s) não vieram`)
        assert.equal(r.vistos.size, total, `vieram ${r.vistos.size}, esperado ${total}`)
        assert.ok(r.incompletas >= 1, 'nenhuma caixa veio incompleta (o limite não foi exercitado)')
        console.log(`OK ${n}. N=${N} · problemas_na_area: ${r.vistos.size} ids únicos (${r.bordas} repetido(s) de borda), em ${r.consultas} consultas`
          + ` (${r.incompletas} incompleta(s), subdivididas) · ${tempo(r.ms)} · ${kb(r.bytes)}`)
      })
    }
  } finally {
    const apagados = apagarSinteticos()
    const resto = Number(sql(`select count(*) from public.problemas where criado_em >= '${MARCA_INICIO}' and criado_em < '${MARCA_FIM}'`))
    if (resto !== 0) throw new ErroCurto(`sobraram ${resto} problema(s) sintético(s)`)
    console.log(`OK ${n + 1}. limpeza: ${apagados} problema(s) sintético(s) apagados`)
  }
}

rodar(main)
