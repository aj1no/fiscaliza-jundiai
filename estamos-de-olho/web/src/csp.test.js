import { it, expect } from 'vitest'
import { politicaCsp } from './csp.js'

it('libera só o próprio site, o Supabase, os mapas e o captcha', () => {
  const p = politicaCsp({ VITE_SUPABASE_URL: 'https://abc.supabase.co' })
  expect(p).toContain("script-src 'self' https://challenges.cloudflare.com")
  expect(p).toContain("connect-src 'self' https://abc.supabase.co wss://abc.supabase.co https://challenges.cloudflare.com")
  expect(p).toContain("img-src 'self' data: blob: https://abc.supabase.co https://tile.openstreetmap.org")
  expect(p).toContain("object-src 'none'")
  expect(p).not.toContain('unsafe-eval')
})
it('servidor de mapas com {s} vira curinga', () => {
  const p = politicaCsp({ VITE_TILE_URL: 'https://{s}.tiles.exemplo.com/{z}/{x}/{y}.png' })
  expect(p).toContain('https://*.tiles.exemplo.com')
})
it('libera o worker do MapLibre (blob:) sem barrar o service worker', () => {
  const p = politicaCsp({})
  expect(p).toContain("worker-src 'self' blob:")
  expect(p).toContain("child-src 'self' blob:")
})
