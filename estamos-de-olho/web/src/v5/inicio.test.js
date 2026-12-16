import { describe, it, expect } from 'vitest'
import { ATALHOS, DESTINOS, hrefAtalho, hrefDestino, linksDoMapa } from './inicio.js'
import { CATEGORIAS } from '../categorias.js'
import { rotear } from '../router.js'

describe('home da v5: atalhos e destinos', () => {
  it('9 atalhos na ordem de categorias.js, com os rótulos da v5', () => {
    expect(ATALHOS.map((a) => a.id)).toEqual(CATEGORIAS.map((c) => c.id))
    expect(ATALHOS.map((a) => a.rotulo)).toEqual([
      'Buraco na via', 'Mato alto', 'Iluminação pública', 'Lixo ou entulho', 'Calçada danificada',
      'Sinalização', 'Árvore em risco', 'Vazamento ou esgoto', 'Outro problema',
    ])
  })

  it('4 destinos', () => {
    expect(DESTINOS).toEqual([
      { rotulo: 'Meus relatos', filtro: 'todos' },
      { rotulo: 'Em validação', filtro: 'pendente' },
      { rotulo: 'Em aberto', filtro: 'aberto' },
      { rotulo: 'Resolvido', filtro: 'resolvido' },
    ])
  })

  it('hrefs dos atalhos e destinos', () => {
    expect(hrefAtalho('buraco')).toBe('#mapa/relatar-buraco')
    expect(hrefDestino('pendente')).toBe('#mapa/lista-pendente')
  })

  it('14 links para o mapa, cada um com rota válida', () => {
    const links = linksDoMapa()
    expect(links).toHaveLength(14)
    expect(new Set(links).size).toBe(14)
    for (const h of links) expect(h.startsWith('#mapa')).toBe(true)
    for (const a of ATALHOS) expect(rotear(hrefAtalho(a.id))).toEqual({ tela: 'relatar', params: { categoria: a.id } })
    for (const d of DESTINOS) expect(rotear(hrefDestino(d.filtro))).toEqual({ tela: 'acompanhar', params: { filtro: d.filtro } })
  })
})
