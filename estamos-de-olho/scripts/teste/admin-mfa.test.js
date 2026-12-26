import { describe, it, expect } from 'vitest'
import { base32, sqlDeApagar, totp } from './admin-mfa.mjs'

describe('apagar as contas sintéticas', () => {
  const sql = sqlDeApagar(["Um'a@teste.local"])
  it('tira o membro da equipe antes da conta: depois dela, o vínculo já é nulo', () => {
    expect(sql).toMatch(/delete from app\.admin_equipe where usuario_id in \(select id from _c\) or lower\(email::text\) in \('um''a@teste\.local'\)/)
    expect(sql.indexOf('delete from app.admin_equipe')).toBeLessThan(sql.indexOf('delete from auth.users'))
  })
  it('não abre a manutenção da equipe: a trava do proprietário continua valendo', () => {
    expect(sql).not.toContain('manutencao_equipe')
  })
})

describe('totp (RFC 6238, HMAC-SHA1)', () => {
  // Vetores do apêndice B da RFC 6238 (segredo ASCII "12345678901234567890"), com 6 dígitos.
  const segredo = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
  it('base32 decodifica o segredo da RFC', () => {
    expect(base32(segredo).toString('ascii')).toBe('12345678901234567890')
  })
  it.each([[59, '287082'], [1111111109, '081804'], [1234567890, '005924'], [2000000000, '279037']])('t=%i dá %s', (t, codigo) => {
    expect(totp(segredo, t * 1000)).toBe(codigo)
  })
})
