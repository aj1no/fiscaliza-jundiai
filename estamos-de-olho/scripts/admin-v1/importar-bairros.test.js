// O importador de bairros com um arquivo local: a fonte é dita por quem importa, e nunca vira OpenStreetMap por omissão.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const SCRIPT = fileURLToPath(new URL('../../supabase/scripts/importar_bairros.mjs', import.meta.url))
let pasta, arquivo
const rodar = (...args) => spawnSync(process.execPath, [SCRIPT, arquivo, ...args], { encoding: 'utf8' })

beforeAll(() => {
  pasta = mkdtempSync(join(tmpdir(), 'bairros-'))
  arquivo = join(pasta, 'b.geojson')
  writeFileSync(arquivo, JSON.stringify({ type: 'FeatureCollection', features: [
    { type: 'Feature', properties: { nome: 'Vila' }, geometry: { type: 'Polygon', coordinates: [[[-46.9, -23.2], [-46.8, -23.2], [-46.8, -23.1], [-46.9, -23.2]]] } }] }))
})
afterAll(() => rmSync(pasta, { recursive: true, force: true }))

describe('importar bairros de um arquivo', () => {
  it.each([[[]], [['prefeitura']]])('sem uma fonte conhecida (%j), recusa e não gera nada', (args) => {
    const r = rodar(...args)
    expect(r.status).toBe(1)
    expect(r.stdout).toBe('')
    expect(r.stderr).toContain('osm ou geojundiai')
  })
  it('grava a fonte dita, sem crédito ao OpenStreetMap', () => {
    const r = rodar('geojundiai')
    expect(r.status).toBe(0)
    expect(r.stdout).toContain('insert into public.bairros (nome, geom, centro, fonte) values')
    expect(r.stdout).toMatch(/::geography, 'geojundiai'\);/)
    expect(r.stdout).not.toMatch(/OpenStreetMap|ODbL/)
  })
  it('do OpenStreetMap, com o crédito dele', () => {
    const r = rodar('osm')
    expect(r.stdout).toMatch(/::geography, 'osm'\);/)
    expect(r.stdout).toContain('© colaboradores do OpenStreetMap, licença ODbL')
  })
})
