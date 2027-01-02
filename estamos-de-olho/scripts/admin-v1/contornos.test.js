// Os contornos que o servidor entrega ao painel (admin_bairros_contornos) contra os originais do kit
// (referencia/painel/bairros.json). A referência das telas de bairros (kit ajustado) lê os contornos do banco;
// sem este teste, um contorno errado no banco apareceria igual nos dois lados.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { containersDescartaveis, CONTAINER_DB, exigirKit, sqlDescartavel } from './comum.mjs'
import { BAIRRO_BASE } from './semear.mjs'

const LIMITE = 0.00005 // graus (cerca de 5 m): a simplificação de admin_bairros_contornos
const ARREDONDA = 0.000001 // o servidor entrega 6 casas

const aneis = (g) => (g.type === 'Polygon' ? g.coordinates : g.coordinates.flat())
const doPontoAoTraco = ([x, y], anel) => {
  let menor = Infinity
  for (let i = 1; i < anel.length; i++) {
    const [[ax, ay], [bx, by]] = [anel[i - 1], anel[i]]
    const [dx, dy] = [bx - ax, by - ay]
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)))
    menor = Math.min(menor, Math.hypot(x - ax - t * dx, y - ay - t * dy))
  }
  return menor
}
// O vértice mais longe do outro contorno, nos dois sentidos, anel por anel, na mesma ordem.
function maiorDistancia(a, b) {
  const [as, bs] = [aneis(a), aneis(b)]
  if (as.length !== bs.length) return Infinity
  let maior = 0
  as.forEach((anel, i) => {
    for (const p of anel) maior = Math.max(maior, doPontoAoTraco(p, bs[i]))
    for (const p of bs[i]) maior = Math.max(maior, doPontoAoTraco(p, anel))
  })
  return maior
}

describe('distância entre contornos', () => {
  const quadrado = (dx = 0) => ({ type: 'Polygon', coordinates: [[[dx, 0], [dx + 1, 0], [dx + 1, 1], [dx, 1], [dx, 0]]] })
  it('vértice no meio de um lado não conta; deslocamento, canto a mais e anel a menos contam', () => {
    const comMeio = { type: 'MultiPolygon', coordinates: [[[[0, 0], [0.5, 0], [1, 0], [1, 1], [0, 1], [0, 0]]]] }
    expect(maiorDistancia(quadrado(), comMeio)).toBe(0)
    expect(maiorDistancia(quadrado(), quadrado(0.0001))).toBeCloseTo(0.0001, 9)
    const comBico = { type: 'Polygon', coordinates: [[[0, 0], [0.5, -0.2], [1, 0], [1, 1], [0, 1], [0, 0]]] }
    expect(maiorDistancia(quadrado(), comBico)).toBeCloseTo(0.2, 9)
    expect(maiorDistancia(comBico, quadrado())).toBeCloseTo(0.2, 9)
    expect(maiorDistancia(quadrado(), { type: 'MultiPolygon', coordinates: [quadrado().coordinates, quadrado(2).coordinates] })).toBe(Infinity)
  })
})

// Só dois motivos para pular: falta o KIT, ou a pilha não está de pé ou não tem a semente. Qualquer outro erro (docker que não
// responde, consulta recusada, tabela que mudou) não é "pilha parada": o teste roda e falha com ele.
function porQueNao({ kit = process.env.KIT, containers = containersDescartaveis, sql = sqlDescartavel } = {}) {
  if (!kit) return { pular: 'KIT não definido' }
  try {
    if (!containers()[CONTAINER_DB]?.startsWith('Up')) return { pular: 'pilha descartável parada' }
    return sql(`select count(*) from public.bairros where id >= ${BAIRRO_BASE}`) === '0' ? { pular: 'pilha descartável sem a semente' } : {}
  } catch (erro) { return { erro } }
}

describe('quando os contornos são pulados', () => {
  const dePe = () => ({ [CONTAINER_DB]: 'Up 3 minutes (healthy)' })
  it('sem KIT, com a pilha parada ou sem semente: pula, com o motivo', () => {
    expect(porQueNao({ kit: '' })).toEqual({ pular: 'KIT não definido' })
    expect(porQueNao({ kit: 'x', containers: () => ({}) })).toEqual({ pular: 'pilha descartável parada' })
    expect(porQueNao({ kit: 'x', containers: () => ({ [CONTAINER_DB]: 'Exited (0) 2 hours ago' }) })).toEqual({ pular: 'pilha descartável parada' })
    expect(porQueNao({ kit: 'x', containers: dePe, sql: () => '0' })).toEqual({ pular: 'pilha descartável sem a semente' })
    expect(porQueNao({ kit: 'x', containers: dePe, sql: () => '74' })).toEqual({})
  })
  it('qualquer outro erro não pula', () => {
    const erro = new Error('relation "public.bairros" does not exist')
    expect(porQueNao({ kit: 'x', containers: dePe, sql: () => { throw erro } })).toEqual({ erro })
    expect(porQueNao({ kit: 'x', containers: () => { throw erro } })).toEqual({ erro })
  })
})

const { pular: motivo, erro: impedimento } = porQueNao()

describe.skipIf(motivo)(`contornos do servidor × bairros.json do kit (KIT e pilha descartável semeada)${motivo ? `: pulado, ${motivo}` : ''}`, () => {
  it('os 74 contornos estão lá, cada um a no máximo 0,00005° do original', () => {
    if (impedimento) throw impedimento
    const kit = JSON.parse(readFileSync(join(exigirKit(), 'referencia', 'painel', 'bairros.json'), 'utf8')).features
    // A função do painel, com a sessão do proprietário de teste (só leitura: a transação é desfeita).
    const servidos = JSON.parse(sqlDescartavel(`begin;
      set local transaction read only;
      do $$ begin perform set_config('request.jwt.claims', json_build_object('sub', (select usuario_id from app.admin_equipe where proprietario and ativo limit 1), 'role', 'authenticated', 'aal', 'aal2')::text, true); end $$;
      select public.admin_bairros_contornos();
      rollback;`)).features
    const doTeste = new Map(servidos.filter((f) => f.properties.bairro_id >= BAIRRO_BASE).map((f) => [f.properties.nome.toUpperCase(), f.geometry]))
    expect(kit.length).toBe(74)
    expect([...doTeste.keys()].sort()).toEqual(kit.map((f) => f.properties.nmbairro).sort())
    const longe = kit.map((f) => [f.properties.nmbairro, maiorDistancia(f.geometry, doTeste.get(f.properties.nmbairro))])
      .filter(([, d]) => d > LIMITE + ARREDONDA)
    expect(longe).toEqual([])
  })
})
