// Inventário de licenças (scripts/v5/licencas.mjs) com um lockfile sintético de 5 pacotes e com o
// lockfile real de web/.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { GRUPOS, inventario, paraTxt, CREDITOS_CIDADE } from './licencas.mjs'

const LOCK = {
  packages: {
    '': { name: 'x' },
    'node_modules/maplibre-gl': { version: '5.0.0', license: 'BSD-3-Clause' },
    'node_modules/duplo': { version: '1.2.3', license: '(MIT OR Apache-2.0)' },
    'node_modules/vitest': { version: '9.0.0', license: 'MIT', dev: true },
    'node_modules/sem-texto': { version: '0.1.0' },
    'node_modules/ligado': { resolved: '../fora', link: true },
    'node_modules/@supabase/auth-js': { version: '2.0.0', license: 'MIT' },
    'node_modules/a/node_modules/aninhado': { version: '3.0.0', license: 'ISC' },
  },
}
const ARQUIVOS = {
  'node_modules/maplibre-gl': { 'LICENSE.txt': 'Texto BSD', 'NOTICE': 'Aviso 1' },
  'node_modules/duplo': { 'LICENSE-MIT': 'Texto MIT', 'LICENSE-APACHE': 'Texto Apache', 'README.md': 'x' },
  'node_modules/vitest': { LICENSE: 'Texto vitest' },
}
const ler = (chave) => ARQUIVOS[chave] ?? {}
const itens = inventario(LOCK, ler)
const por = (nome) => itens.find((i) => i.nome === nome)

describe('inventario', () => {
  it('uma entrada por chave node_modules, sem links', () => {
    expect(itens).toHaveLength(6)
    expect(itens.map((i) => i.nome)).not.toContain('ligado')
    expect(por('aninhado').versao).toBe('3.0.0')
  })
  it('mantém a licença dupla como está e usa "Não declarada" sem o campo', () => {
    expect(por('duplo').licenca).toBe('(MIT OR Apache-2.0)')
    expect(por('sem-texto').licenca).toBe('Não declarada')
  })
  it('agrupa por regra', () => {
    expect(por('vitest').grupo).toBe('Desenvolvimento e testes')
    expect(por('maplibre-gl').grupo).toBe('Mapa e navegação')
    expect(por('@supabase/auth-js').grupo).toBe('Serviços da aplicação')
    expect(por('duplo').grupo).toBe('Outras dependências')
    for (const i of itens) expect(GRUPOS).toContain(i.grupo)
  })
  it('texto do primeiro arquivo de licença e avisos dos NOTICE', () => {
    expect(por('maplibre-gl').texto).toBe('Texto BSD')
    expect(por('maplibre-gl').avisos).toEqual(['Aviso 1'])
    expect(por('duplo').texto).toBe('Texto Apache')
    expect(por('duplo').avisos).toEqual([])
  })
  it('sem arquivo de licença dá o texto padrão', () => {
    expect(por('sem-texto').texto).toBe('O pacote não inclui o texto da licença.')
  })
})

describe('paraTxt', () => {
  const txt = paraTxt(itens, CREDITOS_CIDADE)
  it('começa pelos dados da cidade e cita OSM, ODbL e Geofabrik', () => {
    expect(txt.startsWith('Dados da cidade e transporte')).toBe(true)
    for (const s of ['© colaboradores do OpenStreetMap', 'ODbL', 'Geofabrik', 'GeoJundiaí', 'SITU']) expect(txt).toContain(s)
  })
  it('lista cada pacote com versão, licença, aviso e texto', () => {
    expect(txt).toContain('maplibre-gl 5.0.0 · BSD-3-Clause')
    expect(txt).toContain('Aviso 1')
    expect(txt).toContain('Texto BSD')
    expect(txt).toContain('MAPA E NAVEGAÇÃO')
  })
})

describe('lockfile real', () => {
  const lock = JSON.parse(readFileSync(fileURLToPath(new URL('../../web/package-lock.json', import.meta.url)), 'utf8'))
  const reais = inventario(lock, () => ({}))
  it('não tem leaflet e cobre todas as chaves node_modules não link', () => {
    expect(reais.map((i) => i.nome)).not.toContain('leaflet')
    const esperado = Object.entries(lock.packages).filter(([k, v]) => k.startsWith('node_modules/') && !v.link).length
    expect(reais).toHaveLength(esperado)
  })
})
