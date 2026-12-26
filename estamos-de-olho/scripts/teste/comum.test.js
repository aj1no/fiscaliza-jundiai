import { describe, expect, it } from 'vitest'
import { hostLocal } from './comum.mjs'

describe('hostLocal', () => {
  it('aceita o Supabase local', () => {
    expect(hostLocal('http://127.0.0.1:54321')).toBe(true)
    expect(hostLocal('http://localhost:54321')).toBe(true)
  })

  it('recusa qualquer outro host', () => {
    expect(hostLocal('https://abc.supabase.co')).toBe(false)
    expect(hostLocal('https://exemplo.supabase.co')).toBe(false)
    expect(hostLocal('http://127.0.0.1.evil.com')).toBe(false)
  })

  it('recusa o que não é URL', () => {
    expect(hostLocal('não é url')).toBe(false)
    expect(hostLocal('')).toBe(false)
    expect(hostLocal(undefined)).toBe(false)
  })
})
