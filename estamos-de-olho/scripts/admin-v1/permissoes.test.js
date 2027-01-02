// Fixture da matriz de permissões (compartilhada com o pgTAP 41 e permissoes.js do lote 02) e as
// travas da pilha descartável.
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { configDescartavel } from './ambiente.mjs'
import {
  exigirContainerDescartavel, exigirKit, exigirUrlDescartavel, PORTAS_PROIBIDAS, portaLivre, portaProibida,
} from './comum.mjs'
import { conferirKit } from './conferir-kit.mjs'
import { FIXTURE, matrizDe } from './contas.mjs'

// Regras do protótipo (administradores.js:116-136), com letras maiúsculas e áreas vazias omitidas.
function aplicarMudanca({ matriz }, { area, letra, marcado }) {
  const m = { ...matriz }
  const letras = new Set(m[area] ?? '')
  if (marcado) { letras.add('R'); letras.add(letra) } else if (letra === 'R') letras.clear(); else letras.delete(letra)
  m[area] = [...'RWX'].filter((c) => letras.has(c)).join('')
  if (area === 'penalidades' && m[area].includes('W')) { m.moderacao ||= 'R'; m.lista ||= 'R' }
  if (area === 'moderacao' && m[area]) m.lista ||= 'R'
  if (area === 'lista' && !m.lista) m.moderacao = ''
  if (!m.moderacao && m.penalidades) m.penalidades = m.penalidades.replace('W', '')
  return { perfil: 'personalizado', matriz: Object.fromEntries(Object.entries(m).filter(([, v]) => v)) }
}

function valida(matriz) {
  return Object.entries(matriz).every(([area, l]) =>
    FIXTURE.areas.includes(area) && /^R?W?X?$/.test(l) && l.length > 0
    && (!/[WX]/.test(l) || l.includes('R'))
    && (!l.includes('W') || FIXTURE.alterar_so_em.includes(area))
    && (!l.includes('X') || !FIXTURE.exportar_exceto.includes(area)))
}

const ordenar = (m) => Object.fromEntries(Object.entries(m).sort(([a], [b]) => a.localeCompare(b)))

describe('fixtures/permissoes.json', () => {
  it('tem as 9 áreas, os 5 perfis e as 7 regras', () => {
    expect(FIXTURE.areas).toEqual(['geral', 'mapa', 'lista', 'moderacao', 'penalidades', 'comunidade', 'estatisticas', 'relatorios', 'configuracoes'])
    expect(Object.keys(FIXTURE.perfis)).toEqual(['moderacao', 'analise', 'consulta', 'gestao', 'personalizado'])
    expect(FIXTURE.regras.map((r) => r.n)).toEqual([1, 2, 3, 4, 5, 6, 7])
  })
  it('os perfis prontos respeitam W só onde existe, X fora de configuracoes e W/X com R', () => {
    for (const m of Object.values(FIXTURE.perfis)) expect(valida(m)).toBe(true)
    expect(FIXTURE.perfis.gestao).toEqual({ geral: 'RX', mapa: 'RX', lista: 'RWX', moderacao: 'RWX', penalidades: 'RWX', comunidade: 'RX', estatisticas: 'RX', relatorios: 'RX', configuracoes: 'RW' })
  })
  it('cada regra de 1 a 7 tem pelo menos um caso', () => {
    expect(new Set(FIXTURE.casos.map((c) => c.regra))).toEqual(new Set([1, 2, 3, 4, 5, 6, 7]))
  })
  it.each(FIXTURE.casos.map((c) => [c.descricao, c]))('%s', (_, c) => {
    expect(valida(c.antes.matriz)).toBe(true)
    const depois = aplicarMudanca(c.antes, c.mudanca)
    expect(depois.perfil).toBe(c.depois.perfil)
    expect(ordenar(depois.matriz)).toEqual(ordenar(c.depois.matriz))
    expect(valida(c.depois.matriz)).toBe(true)
  })
  it('as matrizes inválidas são recusadas', () => {
    for (const x of FIXTURE.invalidas) expect(valida(x.matriz), x.descricao).toBe(false)
  })
  it('as 8 contas de teste têm perfis válidos', () => {
    expect(Object.keys(FIXTURE.contas_teste)).toHaveLength(8)
    for (const nome of Object.keys(FIXTURE.contas_teste)) expect(valida(matrizDe(nome))).toBe(true)
    expect(FIXTURE.contas_teste.desativado_teste.ativo).toBe(false)
    expect(FIXTURE.contas_teste.cidadao_teste.membro).toBe(false)
  })
})

describe('travas da pilha descartável', () => {
  it('aceita só 127.0.0.1/localhost na porta 55321', () => {
    expect(exigirUrlDescartavel('http://127.0.0.1:55321')).toBe('http://127.0.0.1:55321')
    expect(exigirUrlDescartavel('http://localhost:55321')).toBe('http://localhost:55321')
    for (const u of ['http://127.0.0.1:54321', 'https://abc.supabase.co', 'http://example.com:55321', 'http://127.0.0.1.example.com:55321', 'lixo']) {
      expect(() => exigirUrlDescartavel(u), u).toThrow(/descartável/)
    }
  })
  it('aceita só containers da pilha jdo-admin-v1', () => {
    expect(exigirContainerDescartavel('supabase_db_jdo-admin-v1')).toBe('supabase_db_jdo-admin-v1')
    for (const c of ['supabase_db_estamos-de-olho', 'supabase_rest_estamos-de-olho', 'postgres', '']) expect(() => exigirContainerDescartavel(c)).toThrow()
  })
  it('portaLivre nunca devolve porta proibida', async () => {
    for (const p of [5173, 4180, 47832, 47833, 47838, 47839, 54320, 54329, 55320, 55329]) expect(portaProibida(p)).toBe(true)
    expect(PORTAS_PROIBIDAS).toHaveLength(26)
    for (let i = 0; i < 5; i++) expect(portaProibida(await portaLivre())).toBe(false)
  })
  it('o config descartável troca project_id e todas as portas 5432x', () => {
    const t = configDescartavel('{ "project_id": "estamos-de-olho", "api": { "port": 54321 }, "db": { "port": 54322, "shadow_port": 54320, "pooler": { "port": 54329 } }, "studio": { "port": 54323 }, "x": 54324, "y": 54327 }')
    expect(t).toContain('"project_id": "jdo-admin-v1"')
    expect(t).not.toMatch(/5432\d/)
    for (const p of [55320, 55321, 55322, 55323, 55324, 55327, 55329]) expect(t).toContain(String(p))
  })
  it('exigirKit falha com mensagem clara sem KIT', () => {
    expect(() => exigirKit({})).toThrow(/Defina KIT/)
    expect(() => exigirKit({ KIT: tmpdir() })).toThrow(/não aponta/)
  })
})

describe('conferir-kit', () => {
  it('acha pares pelo conteúdo, lista os sem par e reprova cópia divergente', () => {
    const kit = mkdtempSync(join(tmpdir(), 'kit-'))
    const web = mkdtempSync(join(tmpdir(), 'web-'))
    mkdirSync(join(kit, 'referencia', 'conta'), { recursive: true })
    mkdirSync(join(web, 'public', 'outro'), { recursive: true })
    writeFileSync(join(kit, 'referencia', 'conta', 'a.svg'), '<svg/>')
    writeFileSync(join(kit, 'referencia', 'conta', 'b.js'), 'b')
    writeFileSync(join(web, 'public', 'outro', 'a-copia.svg'), '<svg/>')
    writeFileSync(join(web, 'public', 'b.js'), 'B')
    const r = conferirKit(kit, web, [['referencia/conta/b.js', 'public/b.js']])
    expect(r.identicos).toEqual([{ kit: 'referencia/conta/a.svg', app: 'public/outro/a-copia.svg' }])
    expect(r.semPar).toEqual([{ kit: 'referencia/conta/b.js', mesmoNome: 'public/b.js' }])
    expect(r.erros).toEqual(['public/b.js: diverge de referencia/conta/b.js'])
  })
})
