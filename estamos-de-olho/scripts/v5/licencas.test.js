// Inventário de licenças (scripts/v5/licencas.mjs) com um lockfile sintético de 5 pacotes e com o
// lockfile real de web/.
import { describe, it, expect } from 'vitest'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { GRUPOS, SEM_TEXTO, inventario, paraTxt, CREDITOS_CIDADE, lerPacoteDoDisco, lerExtras, semTextoDeProducao, licencaDoPackageJson, COPIADOS, gerar, lerCopiados, paraJson } from './licencas.mjs'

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
    expect(por('duplo').texto).toBe('=== LICENSE-APACHE ===\n\nTexto Apache\n\n=== LICENSE-MIT ===\n\nTexto MIT')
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

describe('suplemento, variantes de plataforma e licença do package.json', () => {
  it('usa o suplemento só quando o disco não tem texto', () => {
    const lock = { packages: { 'node_modules/p': { version: '1.0.0', license: 'MIT' }, 'node_modules/q': { version: '1.0.0', license: 'MIT' } } }
    const r = inventario(lock, (c) => (c.endsWith('/q') ? { LICENSE: 'do disco' } : {}), { 'p@1.0.0': 'extra p', 'q@1.0.0': 'extra q' })
    expect(r.find((i) => i.nome === 'p').texto).toBe('extra p')
    expect(r.find((i) => i.nome === 'q').texto).toBe('do disco')
  })
  it('variantes de plataforma herdam o texto do pacote principal; fsevents fica sem', () => {
    const lock = { packages: {
      'node_modules/lightningcss': { version: '1', license: 'MPL-2.0' },
      'node_modules/lightningcss-win32-x64-msvc': { version: '1', license: 'MPL-2.0' },
      'node_modules/rolldown': { version: '1', license: 'MIT' },
      'node_modules/@rolldown/binding-linux-x64-gnu': { version: '1', license: 'MIT' },
      'node_modules/fsevents': { version: '2', license: 'MIT', dev: true },
    } }
    const ler = (c) => (c.endsWith('/lightningcss') ? { LICENSE: 'MPL texto' } : c.endsWith('/rolldown') ? { LICENSE: 'MIT texto' } : {})
    const r = inventario(lock, ler)
    expect(r.find((i) => i.nome === 'lightningcss-win32-x64-msvc').texto).toBe('MPL texto')
    expect(r.find((i) => i.nome === '@rolldown/binding-linux-x64-gnu').texto).toBe('MIT texto')
    expect(r.find((i) => i.nome === 'fsevents').texto).toBe(SEM_TEXTO)
  })
  it('sem license no lockfile, cai para o package.json (texto, objeto e lista antiga)', () => {
    expect(licencaDoPackageJson('{"license":"ISC"}')).toBe('ISC')
    expect(licencaDoPackageJson('{"license":{"type":"MIT"}}')).toBe('MIT')
    expect(licencaDoPackageJson('{"licenses":[{"type":"MIT"},{"type":"Apache-2.0"}]}')).toBe('(MIT OR Apache-2.0)')
    expect(licencaDoPackageJson('{"licenses":{"type":"BSD"}}')).toBe('BSD')
    expect(licencaDoPackageJson('{}')).toBeNull()
    const lock = { packages: { 'node_modules/p': { version: '1' } } }
    expect(inventario(lock, () => ({ 'package.json': '{"license":"ISC"}' }))[0].licenca).toBe('ISC')
  })
})

describe('lerPacoteDoDisco', () => {
  it('lê só licença, aviso e package.json, sem BOM nem CRLF', () => {
    const raiz = mkdtempSync(join(tmpdir(), 'lic-'))
    try {
      const pasta = join(raiz, 'node_modules/pkg')
      mkdirSync(pasta, { recursive: true })
      writeFileSync(join(pasta, 'LICENSE.md'), '\uFEFFlinha 1\r\nlinha 2\r\n\r\n')
      writeFileSync(join(pasta, 'NOTICE'), 'aviso\r\n')
      writeFileSync(join(pasta, 'LEIAME.txt'), 'não casa')
      writeFileSync(join(pasta, 'README.md'), 'x')
      writeFileSync(join(pasta, 'package.json'), '{"license":"MIT"}')
      mkdirSync(join(pasta, 'LICENSES'))
      const r = lerPacoteDoDisco(raiz)('node_modules/pkg')
      expect(r['LICENSE.md']).toBe('linha 1\nlinha 2')
      expect(r.NOTICE).toBe('aviso')
      expect(r['package.json']).toBe('{"license":"MIT"}')
      expect(Object.keys(r).sort()).toEqual(['LICENSE.md', 'NOTICE', 'package.json'])
      expect(lerPacoteDoDisco(raiz)('node_modules/ausente')).toEqual({})
    } finally { rmSync(raiz, { recursive: true, force: true }) }
  })
})

describe('guarda do lockfile real', () => {
  const web = fileURLToPath(new URL('../../web/', import.meta.url))
  it('nenhum item de produção fica sem texto (com o suplemento)', () => {
    const lock = JSON.parse(readFileSync(join(web, 'package-lock.json'), 'utf8'))
    const itens = inventario(lock, lerPacoteDoDisco(web), lerExtras())
    expect(semTextoDeProducao(itens).map((i) => i.nome)).toEqual([])
    const pm = itens.find((i) => i.nome === 'pmtiles')
    expect(pm.texto).toContain('Protomaps LLC')
    expect(itens.find((i) => i.nome === 'murmurhash-js').texto).toContain('Gary Court')
  })
})

describe('o que o painel leva copiado, fora do npm', () => {
  const web = fileURLToPath(new URL('../../web/', import.meta.url))
  it('ExcelJS e o JSZip que vem dentro dele, com o texto da pasta vendor e a versão do próprio arquivo', () => {
    const fonte = readFileSync(join(web, 'src/admin-app/vendor/exceljs.min.js'), 'utf8')
    expect(fonte.startsWith('/*! ExcelJS 19-10-2023 */')).toBe(true) // a data do pacote 4.4.0
    expect(fonte).toContain('JSZip v3.10.1')
    const itens = lerCopiados(web)
    expect(itens.map((i) => [i.nome, i.versao, i.licenca, i.grupo])).toEqual([
      ['ExcelJS', '4.4.0', 'MIT', 'Painel administrativo'],
      ['JSZip', '3.10.1', '(MIT OR GPL-3.0-or-later)', 'Painel administrativo'],
    ])
    expect(itens[0].texto).toContain('Guyon Roche')
    expect(itens[1].texto).toContain('Stuart Knightley')
    expect(itens[1].texto).toContain('THE SOFTWARE IS PROVIDED')
    expect(COPIADOS).toHaveLength(2)
  })
  it('a lista e o texto gerados têm os dois e o pdf-lib, no grupo do painel', () => {
    const { json, txt } = gerar(web)
    const grupo = JSON.parse(json).grupos.find((g) => g.nome === 'Painel administrativo')
    expect(grupo.itens.map((i) => i.nome)).toEqual(['@pdf-lib/standard-fonts', '@pdf-lib/upng', 'ExcelJS', 'JSZip', 'pdf-lib'])
    expect(grupo.itens.at(-1).versao).toBe('1.17.1')
    expect(JSON.parse(json).total).toBe(JSON.parse(json).grupos.reduce((n, g) => n + g.itens.length, 0))
    for (const t of ['PAINEL ADMINISTRATIVO', 'ExcelJS 4.4.0 · MIT', 'JSZip 3.10.1', 'pdf-lib 1.17.1 · MIT', 'Andrew Dillon']) expect(txt).toContain(t)
  })
  it('sem o arquivo da licença, falha em vez de omitir', () => {
    expect(() => lerCopiados(mkdtempSync(join(tmpdir(), 'lic-')))).toThrow(/ENOENT/)
  })
  it('o grupo só aparece quando tem item', () => expect(paraJson([]).grupos).toEqual([]))
})
