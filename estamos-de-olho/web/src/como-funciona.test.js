import { describe, it, expect } from 'vitest'
import { paragrafosComoFunciona } from './como-funciona.js'

describe('paragrafosComoFunciona', () => {
  it('com o sorteio ligado descreve o sorteio', () => {
    const ps = paragrafosComoFunciona({ sorteio: true, publicar: 3, resolver: 3 })
    expect(ps[0]).toContain('Um problema só é publicado no mapa depois que pessoas sorteadas confirmam, no local, que ele existe. Até lá ele fica pendente: só quem tem conta o vê, como “Em validação”, e quem está longe vê só uma área aproximada.')
    expect(ps[0]).toContain('Um problema vira resolvido quando 3 pessoas diferentes confirmam, no local, que foi resolvido, ou quando pessoas sorteadas que passam por lá dizem que ele não está mais lá e a equipe confere. Em alguns casos, a equipe confere antes de marcar como resolvido.')
    expect(ps).toContain('Quem confirma que o problema existe é escolhido por sorteio entre as pessoas que passam pelo local, para dificultar que alguém combine confirmações. Depois de publicado, o app também pergunta, de vez em quando, a quem passa por perto se o problema continua lá.')
  })

  it('com o sorteio desligado mantém o texto antigo (N pessoas relatam)', () => {
    const ps = paragrafosComoFunciona({ sorteio: false, publicar: 3, resolver: 4 })
    expect(ps[0]).toContain('Um problema só é publicado no mapa quando 3 pessoas diferentes o relatam. Até lá ele fica pendente: só quem tem conta o vê, como “Em validação”, e quem está longe vê só uma área aproximada.')
    expect(ps[0]).toContain('Um problema vira resolvido quando 4 pessoas diferentes confirmam, no local, que foi resolvido. Em alguns casos, a equipe confere antes de marcar como resolvido.')
    expect(ps.some((p) => p.includes('sorte'))).toBe(false)
  })

  it('chave desconhecida (null) usa texto neutro, sem a regra clássica', () => {
    const ps = paragrafosComoFunciona({ sorteio: null, publicar: null, resolver: null })
    expect(ps[0]).not.toContain('diferentes o relatam')
    expect(ps[0]).toContain('Um problema só é publicado no mapa depois de ser confirmado por moradores. Até lá ele fica pendente: só quem tem conta o vê, como “Em validação”, e quem está longe vê só uma área aproximada.')
  })

  it('nunca afirma que confirmar é o único caminho nem que os números só sobem', () => {
    for (const sorteio of [true, false, null]) {
      const [p] = paragrafosComoFunciona({ sorteio, publicar: 3, resolver: 3 })
      expect(p).not.toMatch(/Só vira resolvido/)
      expect(p).not.toMatch(/podem subir/)
      expect(p).toContain('Esses números podem mudar com o tempo.')
      expect(p).not.toContain('sempre mostra o valor atual')
    }
  })

  it('as frases falsas antigas sumiram de todos os ramos (auditoria F-02, F-03, I-09, I-18)', () => {
    for (const sorteio of [true, false, null]) {
      const t = paragrafosComoFunciona({ sorteio, publicar: 3, resolver: 3 }).join('\n')
      expect(t).not.toContain('só aparece no mapa')
      expect(t).not.toContain('com a localização aproximada')
      expect(t).not.toContain('Não está resolvido')
      expect(t).not.toContain('ninguém consiga')
      expect(t).not.toContain('sempre mostra')
      expect(t).toContain('pode tocar em “Não, continua com problema”.')
    }
  })

  it('sempre explica "Eu também vi" e a contestação', () => {
    for (const sorteio of [true, false]) {
      const ps = paragrafosComoFunciona({ sorteio, publicar: 3, resolver: 3 })
      expect(ps.some((p) => p.startsWith('"Eu também vi"'))).toBe(true)
      expect(ps.some((p) => p.startsWith('Contestação:'))).toBe(true)
      expect(ps.some((p) => p.includes('pendentes e expirados não entram'))).toBe(true)
    }
  })
})
