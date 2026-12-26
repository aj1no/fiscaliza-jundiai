// Política de segurança de conteúdo (CSP) do site publicado: o navegador só roda scripts
// do próprio site (e do captcha), só fala com o Supabase e só carrega imagens do próprio
// site, do Supabase e do servidor de mapas. Fica fora do modo dev (o Vite injeta scripts).

const origem = (url) => {
  try { return new URL(url.replace(/\{[a-z]\}/g, 'a')).origin } catch { return null }
}

export function politicaCsp(env = {}) {
  const supa = origem(env.VITE_SUPABASE_URL || '')
  const tiles = origem(env.VITE_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png')
  const tilesCuringa = tiles && /\{s\}/.test(env.VITE_TILE_URL || '')
    ? tiles.replace('//a.', '//*.') : tiles
  const captcha = 'https://challenges.cloudflare.com'
  const ws = supa ? supa.replace(/^http/, 'ws') : null
  const lista = (...xs) => xs.filter(Boolean).join(' ')
  return [
    "default-src 'self'",
    `script-src ${lista("'self'", captcha)}`,
    // o MapLibre roda o worker a partir de um blob:; 'self' mantém o service worker (sw.js)
    "worker-src 'self' blob:",
    "child-src 'self' blob:",
    // 'unsafe-inline' fica pelos estilos inline que o MapLibre e a v5 gravam no DOM (atributo style)
    "style-src 'self' 'unsafe-inline'",
    `img-src ${lista("'self'", 'data:', 'blob:', supa, tilesCuringa)}`,
    `connect-src ${lista("'self'", supa, ws, captcha)}`,
    `frame-src ${captcha}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ')
}
