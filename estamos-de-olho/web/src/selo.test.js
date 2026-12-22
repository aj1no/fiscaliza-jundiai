import { describe, it, expect, vi, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { criarDocumentoFalso } from './teste/dom-falso.js'
import { seloVerificado, ROTULO_VERIFICADO } from './selo.js'

afterEach(() => { vi.unstubAllGlobals() })

describe('marca de conta (auditoria I-08)', () => {
  it('não promete verificação de identidade: diz só o que a regra mede', () => {
    expect(ROTULO_VERIFICADO).toBe('Conta com muitos relatos publicados')
    vi.stubGlobal('document', criarDocumentoFalso())
    const s = seloVerificado(26)
    expect(s.title).toBe('Conta com muitos relatos publicados')
    expect(s.getAttribute('aria-label')).toBe('Conta com muitos relatos publicados')
  })
  it('eu.js e perfil.js usam o mesmo rótulo e nenhum texto diz "verificada/verificado" ao morador', () => {
    for (const f of ['./telas/eu.js', './telas/perfil.js', './selo.js']) {
      const fonte = readFileSync(new URL(f, import.meta.url), 'utf8')
      expect(fonte, f).not.toMatch(/'Conta verificada'|'Verificado'/)
    }
    expect(readFileSync(new URL('./telas/eu.js', import.meta.url), 'utf8')).toContain('aria-label\', ROTULO_VERIFICADO')
    expect(readFileSync(new URL('./telas/perfil.js', import.meta.url), 'utf8')).toContain('aria-label\', ROTULO_VERIFICADO')
  })
  it('eu.js: "cada relato fica ligado a uma conta" (I-15), sem "pessoa de verdade"', () => {
    const eu = readFileSync(new URL('./telas/eu.js', import.meta.url), 'utf8')
    expect(eu).toContain('Assim cada relato fica ligado a uma conta.')
    expect(eu).not.toContain('pessoa de verdade')
  })
})
