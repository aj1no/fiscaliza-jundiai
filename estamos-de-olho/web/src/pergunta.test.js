import { describe, it, expect } from 'vitest'
import {
  textoPergunta, TEXTO_OBRIGADO, deveSortearDeNovo, podeTentarDeNovo,
  podeSortearAgora, podeRetomar, deveRecarregarPinos, destinoDaGuardada, acaoAoRetomar,
  fichaOcupada,
} from './pergunta.js'

describe('pergunta', () => {
  it('textoPergunta', () => {
    expect(textoPergunta({ tipo: 'publicar', categoria: 'buraco' })).toBe('Você vê um buraco aqui?')
    expect(textoPergunta({ tipo: 'continua', categoria: 'buraco' })).toBe('Ainda tem um buraco aqui?')
  })
  it('TEXTO_OBRIGADO', () => {
    expect(TEXTO_OBRIGADO).toBe('Obrigado! Sua resposta ajuda a manter o mapa certo.')
  })
  it('deveSortearDeNovo', () => {
    const a = { lat: -23.1857, lng: -46.8978 }
    expect(deveSortearDeNovo(null, a, 0, null)).toBe(true)
    const b = { lat: -23.1857 + 150 / 111320, lng: -46.8978 }
    expect(deveSortearDeNovo(a, b, 61000, 0)).toBe(true)
    expect(deveSortearDeNovo(a, b, 30000, 0)).toBe(false)
    const c = { lat: -23.1857 + 50 / 111320, lng: -46.8978 }
    expect(deveSortearDeNovo(a, c, 61000, 0)).toBe(false)
  })
  it('podeTentarDeNovo: só erros de posição e de rede deixam responder de novo', () => {
    for (const c of ['fora_do_raio', 'sem_gps', 'gps_negado', 'desconhecido', undefined, 'qualquer_outro']) {
      expect(podeTentarDeNovo(c)).toBe(true)
    }
    for (const c of ['pergunta_expirada', 'ja_respondida', 'status_invalido', 'nao_encontrado']) {
      expect(podeTentarDeNovo(c)).toBe(false)
    }
  })
  it('podeSortearAgora: só visível, sem cartão aberto e sem chamada em curso', () => {
    for (const visivel of [true, false]) {
      for (const cartaoAberto of [true, false]) {
        for (const emCurso of [true, false]) {
          expect(podeSortearAgora({ visivel, cartaoAberto, emCurso }))
            .toBe(visivel && !cartaoAberto && !emCurso)
        }
      }
    }
  })
  it('podeRetomar: válida e a até 100 m de onde foi sorteada', () => {
    const agora = Date.parse('2026-12-16T15:00:00Z')
    const pos = { lat: -23.1857, lng: -46.8978 }
    const valida = { pergunta: { id: 's', expira_em: '2026-12-16T15:05:00Z' }, pos }
    const vencida = { pergunta: { id: 's', expira_em: '2026-12-16T14:59:59Z' }, pos }
    const a80 = { lat: -23.1857 + 80 / 111320, lng: -46.8978 }
    const a150 = { lat: -23.1857 + 150 / 111320, lng: -46.8978 }
    expect(podeRetomar(vencida, pos, agora)).toBe(false)
    expect(podeRetomar(valida, a150, agora)).toBe(false)
    expect(podeRetomar(valida, a80, agora)).toBe(true)
    expect(podeRetomar(null, pos, agora)).toBe(false)
    expect(podeRetomar(valida, null, agora)).toBe(false)
  })
  it('destinoDaGuardada: retoma perto, espera longe ou sem posição, descarta vencida', () => {
    const agora = Date.parse('2026-12-16T15:00:00Z')
    const pos = { lat: -23.1857, lng: -46.8978 }
    const valida = { pergunta: { id: 's', expira_em: '2026-12-16T15:05:00Z' }, pos }
    const vencida = { pergunta: { id: 's', expira_em: '2026-12-16T14:59:59Z' }, pos }
    const semData = { pergunta: { id: 's' }, pos }
    const a150 = { lat: -23.1857 + 150 / 111320, lng: -46.8978 }
    expect(destinoDaGuardada(valida, pos, agora)).toBe('retomar')
    expect(destinoDaGuardada(valida, a150, agora)).toBe('manter')
    expect(destinoDaGuardada(valida, null, agora)).toBe('manter')
    expect(destinoDaGuardada(vencida, pos, agora)).toBe('descartar')
    expect(destinoDaGuardada(semData, pos, agora)).toBe('descartar')
    expect(destinoDaGuardada(null, pos, agora)).toBe('nenhuma')
  })
  it('acaoAoRetomar: guardada válida não dá lugar a outro sorteio', () => {
    expect(acaoAoRetomar('retomar')).toBe('abrir')
    expect(acaoAoRetomar('manter')).toBe('esperar')
    expect(acaoAoRetomar('descartar')).toBe('sortear')
    expect(acaoAoRetomar('nenhuma')).toBe('sortear')
  })
  it('deveRecarregarPinos: nunca recarregou, ou mais de 50 m e 30 s', () => {
    const a = { lat: -23.1857, lng: -46.8978 }
    const a40 = { lat: -23.1857 + 40 / 111320, lng: -46.8978 }
    const a60 = { lat: -23.1857 + 60 / 111320, lng: -46.8978 }
    expect(deveRecarregarPinos(null, a, null, 0)).toBe(true)
    expect(deveRecarregarPinos(a, a40, 0, 60000)).toBe(false)
    expect(deveRecarregarPinos(a, a60, 0, 10000)).toBe(false)
    expect(deveRecarregarPinos(a, a60, 0, 31000)).toBe(true)
    expect(deveRecarregarPinos(a, null, 0, 31000)).toBe(false)
    expect(deveRecarregarPinos(null, null, null, 0)).toBe(false)
  })

  it('fichaOcupada: a lista à vista (busca, salvos) também segura a pergunta', () => {
    const livre = { cartao: false, pergunta: false, local: false, listaVisivel: false, dialogo: false }
    expect(fichaOcupada(livre)).toBe(false)
    for (const k of Object.keys(livre)) expect(fichaOcupada({ ...livre, [k]: true })).toBe(true)
  })
})
