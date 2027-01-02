const env = import.meta.env

export const config = {
  supabaseUrl: env.VITE_SUPABASE_URL,
  supabaseAnonKey: env.VITE_SUPABASE_ANON_KEY,
  tileUrl: env.VITE_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  tileAttribution: env.VITE_TILE_ATTRIBUTION || '© OpenStreetMap',
  centro: [-23.1857, -46.8978],
  zoom: 13,
  // bbox do contorno de Jundiaí: [[sul, oeste], [norte, leste]]
  limites: [[-23.3268, -47.0289], [-23.0764, -46.7861]],
  zoomMinimo: 11,
}
