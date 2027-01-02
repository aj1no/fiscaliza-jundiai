import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { conferir } from './sem-atalhos.mjs'

let pasta
const build = (arquivos) => {
  pasta = mkdtempSync(join(tmpdir(), 'jdo-sem-atalhos-'))
  for (const [nome, texto] of Object.entries({ 'admin.html': '<h1>Painel</h1>', ...arquivos })) {
    mkdirSync(dirname(join(pasta, nome)), { recursive: true })
    writeFileSync(join(pasta, nome), texto)
  }
  return conferir(pasta).achados.map((a) => `${a.arquivo} ${a.termo}`)
}
const jwt = (role) => ['{"alg":"HS256"}', `{"role":"${role}"}`, 'x'].map((p) => Buffer.from(p).toString('base64url')).join('.')

describe('sem-atalhos', () => {
  afterEach(() => rmSync(pasta, { recursive: true, force: true }))

  it('passa o build limpo, a chave anônima, o prefixo da biblioteca e as exceções', () => {
    expect(build({
      'assets/sair-a.js': `k.startsWith('sb_secret_');"${jwt('anon')}"`,
      'assets/admin-pdf-a.js': 'this.seed=e',
      'juntos/locais.json': '{"nome":"Praça Dom Rodolfo Ítalo Cherubini"}',
    })).toEqual([])
  })

  it.each([
    ['location.search="?revisar=1"', '?revisar='],
    ['p.get(`revisar`)', 'revisar lido do endereço'],
    ['"jdo-demo-contas"', 'jdo-demo-'],
    ['"Simula\\u00e7\\u00e3o local"', 'Simulação local'],
    ['{simulado:!0}', 'simulado:true'],
    ['a="Rodolfo"', 'Rodolfo'],
    ['const seed=2026', 'seed'],
    [`"${jwt('service_role')}"`, 'JWT de serviço'],
    ['"sb_secret_abcdefgh12"', 'chave sb_secret_'],
  ])('reprova um atalho plantado: %s', (texto, termo) => {
    expect(build({ 'assets/admin-a.js': texto })).toContain(`assets/admin-a.js ${termo}`)
  })

  it('a exceção não vale para outro arquivo nem para outro trecho do mesmo', () => {
    expect(build({ 'juntos/locais.json': '"Praça Dom Rodolfo Ítalo Cherubini","Rodolfo"', 'assets/admin-b.js': 'seed' }).sort())
      .toEqual(['assets/admin-b.js seed', 'juntos/locais.json Rodolfo'])
  })
})
