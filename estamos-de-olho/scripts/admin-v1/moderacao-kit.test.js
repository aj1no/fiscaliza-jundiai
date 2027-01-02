// A fila do servidor no formato do kit: o que a referência dos pares 10 a 15 desenha.
import { describe, expect, it } from 'vitest'
import { paraOKit } from './moderacao-kit.mjs'

const CONTA = 'abcdef12-0000-0000-0000-000000000000'
const denuncia = (extra = {}) => ({
  item: 'relato:r1', tipo: 'denuncia', data_fila: '2026-12-20T02:30:00Z', causa_rotulo: 'Denúncia da comunidade', conta: { conta_id: CONTA, apelido: 'ana' },
  problema: { problema_id: 'p1', protocolo: 43799, categoria: 'iluminacao', bairro: 'Vila Municipal', situacao: 'validacao' },
  ocorrencia: { criado_em: '2026-12-22T12:43:00Z', lat: -23.1, lng: -46.8, apoios: 1, primeiro: { descricao: null, foto: true } }, ...extra,
})
const lista = (...itens) => ({ total: itens.length, itens })
const banco = (fila, extra = {}) => ({ total: fila.length, fila, atividades: null, ativas: lista(), encerradas: lista(), ...extra })

describe('paraOKit', () => {
  it('números do kit, e a data no dia de Jundiaí', () => {
    const { total, fila: [x] } = paraOKit(banco([denuncia()]))
    expect(total).toBe(1)
    expect(x).toMatchObject({ id: 'JO-43799', c: 2, b: 5, s: 1, kind: 2, user: 'abcdef12', apelido: 'ana', causa: 'Denúncia da comunidade', i: 3, registro: 0, minuto: 583, pt: [-46.8, -23.1], apoios: 1, foto: true, descricao: 'Sem descrição.' })
  })
  it('leitura pela metade ou item à vista que o kit não sabe mostrar: erro, e não outro desenho', () => {
    expect(() => paraOKit({ ...banco([denuncia()]), total: 2 })).toThrow('não veio inteira')
    expect(() => paraOKit({ ...banco([denuncia()]), ativas: { total: 1, itens: [] } })).toThrow('não veio inteira')
    const fora = denuncia({ problema: { ...denuncia().problema, bairro: 'Outro' } })
    expect(() => paraOKit(banco([fora]))).toThrow('não tem como mostrar relato:r1')
    expect(paraOKit(banco([...Array(10).fill(denuncia()), fora])).fila).toHaveLength(11) // fora da primeira página, só conta
  })
  it('deslocamento: o trecho é o do servidor, com a média que ele calculou', () => {
    const evento = (id, hora, alerta) => ({ evento: id, protocolo: 1, categoria: 'arvore', bairro: 'Colônia', ponto: { lat: -23, lng: -46 }, tipo: 'relato', criado_em: `2026-12-21T${hora}:00Z`, alerta })
    const item = denuncia({ tipo: 'conta', deslocamento: { dia: '2026-12-21', ate_evento: 'b', tambem: ['Rajada'] } })
    const atividades = { [CONTA]: { itens: [evento('a', '13:41', true), evento('b', '13:42', true)], trechos: [{ alerta: true, de_evento: 'a', ate_evento: 'b', metros: 5414, minutos: 1, kmh: 324.9, kmh_margem: 162.4 }] } }
    const [x] = paraOKit(banco([item], { atividades })).fila
    expect([x.trecho, x.tambem, x.atividade[1].anterior, x.atividade[1].stats.lower]).toEqual([1, 'Rajada', 0, 162.4])
    expect(x.atividade[1].stats.meters / 1000 * 60).toBeCloseTo(324.9, 6)
  })
  it('penalidade revertida leva o motivo da reversão', () => {
    const p = { penalidade_id: 7, conta: { conta_id: CONTA }, inicio: '2026-12-20T12:00:00Z', dias: 7, motivo: 'm', tipo: 'suspensao', termina_em: '2026-12-27T12:00:00Z', situacao: 'revertida', aplicada_por_nome: 'Dono Teste', revertida_em: '2026-12-21T12:00:00Z', motivo_reversao: 'engano' }
    expect(paraOKit(banco([], { encerradas: lista(p) })).penalidades.p7).toMatchObject([{ action: 'suspend', period: 7, fim: true, autor: 'Dono Teste' }, { action: 'revoke', reason: 'engano' }])
  })
})
