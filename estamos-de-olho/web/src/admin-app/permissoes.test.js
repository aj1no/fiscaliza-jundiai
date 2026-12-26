// Matriz R/W/X do painel: os mesmos casos de scripts/admin-v1/fixtures/permissoes.json que o pgTAP 41
// prova no servidor (app.permissoes_mudar e app.permissoes_normalizar).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  AREAS, PERFIS, ALTERAR, letraExiste, normalizar, mudar, perfilDaMatriz, contarAreas,
  deServidor, criarCan, aplicarPrevia, descreverLetras,
} from './permissoes.js'

const FIXTURE = JSON.parse(readFileSync(new URL('../../../scripts/admin-v1/fixtures/permissoes.json', import.meta.url), 'utf8'))
const ordenar = (m) => Object.fromEntries(Object.entries(m).sort(([a], [b]) => a.localeCompare(b)))

describe('permissoes.js segue a fixture', () => {
  it('as 9 áreas, os 5 perfis e onde W e X existem', () => {
    expect(AREAS).toEqual(FIXTURE.areas)
    expect(PERFIS).toEqual(FIXTURE.perfis)
    expect(Object.keys(ALTERAR)).toEqual(FIXTURE.alterar_so_em)
    for (const a of AREAS) {
      expect(letraExiste(a, 'R')).toBe(true)
      expect(letraExiste(a, 'W')).toBe(FIXTURE.alterar_so_em.includes(a))
      expect(letraExiste(a, 'X')).toBe(!FIXTURE.exportar_exceto.includes(a))
    }
    expect(letraExiste('administradores', 'R')).toBe(false)
  })

  it.each(FIXTURE.casos.map((c) => [c.regra, c.descricao, c]))('regra %i, por mudança: %s', (_, __, c) => {
    const r = mudar(c.antes.matriz, c.mudanca.area, c.mudanca.letra, c.mudanca.marcado)
    expect(r.perfil).toBe(c.depois.perfil)
    expect(ordenar(r.matriz)).toEqual(ordenar(c.depois.matriz))
    // como no pgTAP 41: a normalização da matriz inteira não muda nenhum resultado das regras
    expect(ordenar(normalizar(r.matriz))).toEqual(ordenar(c.depois.matriz))
  })

  it.each(FIXTURE.normalizar.casos.map((c) => [c.descricao, c]))('normalizar (matriz inteira): %s', (_, c) => {
    expect(ordenar(normalizar(c.matriz))).toEqual(ordenar(c.depois))
  })

  it('regras 3 e 4 tiram em vez de pôr: {"moderacao":"R"} vira {} (sem_area no servidor)', () => {
    expect(normalizar({ moderacao: 'R' })).toEqual({})
    expect(normalizar({ penalidades: 'RW' })).toEqual({ penalidades: 'R' })
    expect(normalizar({ moderacao: 'RW', penalidades: 'RWX' })).toEqual({ penalidades: 'RX' })
  })

  it.each(FIXTURE.normalizar.erros.map((c) => [c.descricao, c]))('normalizar recusa: %s', (_, c) => {
    expect(() => normalizar(c.matriz)).toThrow('permissoes_invalidas')
  })

  it('mudar recusa letra que não existe na área', () => {
    expect(() => mudar({}, 'geral', 'W', true)).toThrow('permissoes_invalidas')
    expect(() => mudar({}, 'configuracoes', 'X', true)).toThrow('permissoes_invalidas')
  })

  it('perfilDaMatriz: igual a um perfil pronto devolve o perfil; senão personalizado (regra 7)', () => {
    for (const [p, m] of Object.entries(FIXTURE.perfis)) if (p !== 'personalizado') expect(perfilDaMatriz(m)).toBe(p)
    expect(perfilDaMatriz({ geral: 'R' })).toBe('personalizado')
    expect(perfilDaMatriz({})).toBe('personalizado')
  })

  it('contarAreas e descreverLetras', () => {
    expect(contarAreas(FIXTURE.perfis.moderacao)).toBe(6)
    expect(contarAreas({})).toBe(0)
    expect(descreverLetras('RWX')).toBe('Ver, Alterar, Exportar')
    expect(descreverLetras('')).toBe('Sem acesso')
    expect(descreverLetras(undefined)).toBe('Sem acesso')
  })
})

describe('permissões da sessão', () => {
  const sessao = (proprietario, permissoes) => ({ membro: { id: 'm', proprietario }, permissoes })

  it('deServidor converte {área:{r,w,x}} em letras e omite áreas sem R', () => {
    expect(deServidor({ geral: { r: true, w: false, x: true }, mapa: { r: false, w: false, x: false }, lista: { r: true, w: true, x: false } }))
      .toEqual({ geral: 'RX', lista: 'RW' })
    expect(deServidor(null)).toEqual({})
  })

  it('can segue as letras; W e X sem R não valem; administradores só para o dono', () => {
    const can = criarCan(sessao(false, { geral: { r: true, w: false, x: false }, lista: { r: true, w: true, x: false }, relatorios: { r: false, w: false, x: true } }))
    expect(can('geral')).toBe(true)
    expect(can('geral', 'x')).toBe(false)
    expect(can('lista', 'w')).toBe(true)
    expect(can('relatorios', 'x')).toBe(false)
    expect(can('mapa')).toBe(false)
    expect(can('administradores')).toBe(false)
    expect(can('historico')).toBe(false)
    expect(can('inexistente')).toBe(false)
  })

  it('o dono vê administradores e histórico', () => {
    const can = criarCan(sessao(true, Object.fromEntries(AREAS.map((a) => [a, { r: true, w: letraExiste(a, 'W'), x: letraExiste(a, 'X') }]))))
    expect(can('administradores')).toBe(true)
    expect(can('historico')).toBe(true)
    expect(can('configuracoes', 'w')).toBe(true)
    expect(can('configuracoes', 'x')).toBe(false)
  })

  it('sem sessão pronta, nada é permitido', () => {
    const can = criarCan(null)
    for (const a of [...AREAS, 'administradores']) expect(can(a)).toBe(false)
  })

  it('aplicarPrevia devolve um can da matriz normalizada, sem equipe', () => {
    const can = aplicarPrevia({ lista: 'RW', moderacao: 'R' })
    expect(can('lista', 'w')).toBe(true)
    expect(can('moderacao')).toBe(true)
    expect(can('administradores')).toBe(false)
  })
})
