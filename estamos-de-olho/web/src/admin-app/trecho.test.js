// A conta do deslocamento, com os mesmos casos do pgTAP 53 (supabase/tests/53_admin_deslocamentos.test.sql).
import { describe, expect, it } from 'vitest'
import { atipico, intervalo, kmhComMargem, marcarAlertas, textoDaDistancia, textoDaDuracao, textoDaVelocidade, textoDoTrecho } from './trecho.js'

// 1 km ao norte, no elipsoide, perto de Jundiaí
const LAT = -23.18
const GRAU = 110746.5 // metros por grau de latitude ali (ST_Distance)
const em = (hora, km, extra = {}) => ({ evento: 'relato:' + hora + km, tipo: 'relato', criado_em: /^\d{4}/.test(hora) ? hora : `2026-12-20T${hora}-03:00`, lat: LAT + (km * 1000) / GRAU, lng: -46.88, ...extra })
const pares = (l) => marcarAlertas(l).filter((e) => e.trecho).map((e) => `${e.trecho.minutos} ${e.trecho.alerta}`).join(',')

describe('a regra', () => {
  it.each([[2000, 0, false], [2000.1, 0, true], [20000, 9, false], [20001, 9, true], [0, 0, false]])('%s m em %s min: %s', (m, min, alerta) => {
    expect(atipico(m, min)).toBe(alerta)
  })
  it('uma casa, como no kit; o que passa do limite nunca aparece igual a ele', () => {
    expect([162.24, 120, 119.96, 120.06, 120.04, 120.0004, 120.00000001, null].map(textoDaVelocidade))
      .toEqual(['162,2 km/h', '120 km/h', '120 km/h', '120,1 km/h', '120,04 km/h', '120,0004 km/h', 'Mais de 120 km/h', 'Indefinida'])
  })
  it('2.000 m no mesmo minuto são 120 com a margem', () => expect(kmhComMargem(2000, 0)).toBe(120))
})

describe('intervalo', () => {
  it('os segundos não contam, e a distância é a do servidor (elipsoide)', () => {
    const t = intervalo(em('10:00:50', 0), em('10:01:05', 3))
    expect(t).toMatchObject({ minutos: 1, alerta: false })
    expect(t.metros).toBeCloseTo(3000, -1)
    // 6.102,44 m: st_distance de (-23,18; -46,88) a (-23,21; -46,93) na pilha descartável
    expect(Math.abs(intervalo({ ...em('10:00:00', 0) }, { criado_em: '2026-12-20T13:05:00Z', lat: -23.21, lng: -46.93 }).metros - 6102.44)).toBeLessThan(1)
  })
  it('mesmo minuto: sem média teórica; ida e volta dão o mesmo', () => {
    const [a, b] = [em('10:01:05', 3), em('10:01:59', 6)]
    expect(intervalo(a, b)).toMatchObject({ minutos: 0, kmh: null, alerta: true })
    expect(intervalo(b, a)).toEqual(intervalo(a, b))
  })
  it('mesmo ponto e mesma hora: 0 m, sem alerta', () => {
    expect(intervalo(em('10:00:00', 0), em('10:00:00', 0))).toEqual({ metros: 0, minutos: 0, kmh: null, kmh_margem: 0, alerta: false })
  })
})

describe('marcarAlertas', () => {
  it('só pares seguidos, na ordem da hora; um evento atrasado muda os vizinhos', () => {
    expect(pares([em('10:00:50', 0), em('10:01:05', 3), em('10:01:59', 6)])).toBe('1 false,0 true')
    const [a, b] = [em('10:00:00', 0), em('10:05:00', 13)]
    expect(pares([a, b])).toBe('5 true')
    expect(pares([a, b, em('10:02:00', 0.5)])).toBe('2 false,3 true')
  })
  it('cruza a meia-noite', () => {
    expect(pares([em('2026-12-19T21:30:00-03:00', 0), em('2026-12-19T23:59:00-03:00', 0.1), em('2026-12-20T00:01:00-03:00', 9)])).toBe('149 false,2 true')
  })
  it('as duas pontas ficam marcadas, e só elas', () => {
    expect(marcarAlertas([em('09:00:00', 0), em('10:00:00', 0), em('10:05:00', 13), em('12:00:00', 13)]).map((e) => e.alerta)).toEqual([false, true, true, false])
  })
  it('apoio e pergunta sorteada não fazem trecho, mesmo com ponto', () => {
    expect(pares([em('10:00:00', 0), em('10:01:00', 13, { tipo: 'apoio' }), em('10:02:00', 13, { tipo: 'sorteio' }), em('10:30:00', 0)])).toBe('30 false')
  })
  it('o número do servidor vale mais do que o daqui', () => {
    const [a, b] = [em('10:00:00', 0), em('10:05:00', 13)]
    const doServidor = { de_evento: a.evento, ate_evento: b.evento, metros: 12999, minutos: 5, kmh: 156, kmh_margem: 130, alerta: true }
    expect(marcarAlertas([a, b], [doServidor])[1].trecho).toMatchObject({ metros: 12999, kmh_margem: 130, de: a.evento })
  })
  it('não muda a lista recebida', () => {
    const l = [em('10:05:00', 13), em('10:00:00', 0)]
    marcarAlertas(l)
    expect(l[0].trecho).toBe(undefined)
  })
})

describe('textos do kit', () => {
  it('distância e tempo', () => {
    expect(textoDoTrecho({ metros: 5405, minutos: 1 })).toBe('5,4 km em 1 min')
    expect(textoDoTrecho({ metros: 4000, minutos: 0 })).toBe('4 km no mesmo minuto')
    expect([999.4, 1000, 12345].map(textoDaDistancia)).toEqual(['999 m', '1 km', '12,3 km'])
    expect([0, 1, 60, 490, 1441, 2880].map(textoDaDuracao)).toEqual(['Mesmo minuto', '1 min', '1 h', '8 h 10 min', '1 d 1 min', '2 d'])
  })
})
