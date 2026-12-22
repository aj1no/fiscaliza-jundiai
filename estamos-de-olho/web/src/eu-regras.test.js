import { describe, it, expect } from 'vitest'
import {
  resumoRelatos, filtrarRelatos, quantosMostrar, proximoLimite, rotuloMais, textoTempoRelato,
  destaques, proximaConquista, textoFalta, passosProgresso, estadoEu, hashEu, tudoCompleto, rotuloRelato, estadoRelato,
  filtrarColecao, contagemFiltros, degraus, notaSemanas, textoPublico,
  TXT_TUDO_COMPLETO, TXT_COLECAO_VAZIA, TXT_PERFIL_VAZIO, rotulosImpacto, textoInfoRelatos, textoAvisoColecao, quantia,
} from './eu-regras.js'

// As 13 linhas de Rodolfo (teste:rodolfo): meus_emblemas() com as datas de conquista reais da fixture.
// O destaque ordenado por conquistado_em dá rua_limpa, cacador_buracos, olho_no_mato; a referência
// mostra o caçador primeiro. DESVIO ACEITO: vale a ordem real (dados sintéticos).
const M3 = [[3, 0], [10, 3], [30, 8]]
const METAS_TESTE = {
  primeiro_relato: [[1, 0]], guardiao_das_arvores: [[2, 0], [6, 3], [15, 8]], olho_na_agua: [[2, 0], [6, 3], [15, 8]],
  fiscal_do_bairro: [[5, 0], [15, 3], [40, 5]], confirmador: [[3, 0], [10, 3], [25, 8]], pioneiro: [[2, 0], [8, 3], [20, 6]],
}
const L = (codigo, nivel, total, variedade, prox_quantidade, prox_variedade, conquistado_em) =>
  ({ codigo, nivel, total, variedade, prox_quantidade, prox_variedade, conquistado_em, metas: METAS_TESTE[codigo] ?? M3 })
const RODOLFO = [
  L('cacador_buracos', 2, 23, 6, 30, 8, '2026-11-16T12:00:00Z'),
  L('olho_no_mato', 1, 8, 4, 10, 3, '2026-11-10T14:00:00Z'),
  L('luz_na_rua', 0, 2, 1, 3, 0, null),
  L('primeiro_relato', 1, 68, 10, null, null, '2026-10-12T12:00:00Z'),
  L('rua_limpa', 3, 30, 8, null, null, '2026-12-13T18:37:47Z'),
  L('passo_seguro', 0, 1, 1, 3, 0, null),
  L('fiscal_do_bairro', 2, 21, 4, 40, 5, '2026-10-28T16:00:00Z'),
  L('olho_na_agua', 1, 3, 2, 6, 3, '2026-10-22T05:00:00Z'),
  L('guardiao_das_arvores', 0, 0, 0, 2, 0, null),
  L('confirmador', 2, 10, 3, 25, 8, '2026-10-27T14:40:00Z'),
  L('pioneiro', 1, 6, 3, 8, 3, '2026-10-13T01:00:00Z'),
  L('direcao_certa', 0, 0, 0, 3, 0, null),
  L('olhar_atento', 0, 1, 1, 3, 0, null),
]
const ORDEM_TESTE = () => RODOLFO.map((e) => e.codigo)
const porCodigo = (c) => RODOLFO.find((e) => e.codigo === c)

describe('relatos', () => {
  const relatos = [
    { problema_id: 'a', status: 'aberto', relatado_em: '2026-12-01T10:00:00Z' },
    { problema_id: 'a', status: 'aberto', relatado_em: '2026-12-05T10:00:00Z' },
    { problema_id: 'b', status: 'resolvido', relatado_em: '2026-12-03T10:00:00Z' },
    { problema_id: 'c', status: 'pendente', relatado_em: '2026-12-04T10:00:00Z' },
  ]
  it('resumoRelatos conta problemas distintos', () => {
    expect(resumoRelatos(relatos)).toEqual({ enviados: 3, resolvidos: 1 })
    expect(resumoRelatos([])).toEqual({ enviados: 0, resolvidos: 0 })
  })
  it('71 relatos de 60 problemas dão enviados 60', () => {
    const muitos = Array.from({ length: 71 }, (_, i) => ({ problema_id: `p${i % 60}`, status: i % 60 < 45 ? 'resolvido' : 'aberto', relatado_em: new Date(2026, 0, 1 + i).toISOString() }))
    expect(resumoRelatos(muitos)).toEqual({ enviados: 60, resolvidos: 45 })
  })
  it('filtrarRelatos faz dedupe por problema e põe o mais recente primeiro', () => {
    expect(filtrarRelatos(relatos, 'todos').map((r) => r.problema_id)).toEqual(['a', 'c', 'b'])
    expect(filtrarRelatos(relatos, 'todos')[0].relatado_em).toBe('2026-12-05T10:00:00Z')
  })
  it('filtrarRelatos filtra por situação e trata filtro inválido como todos', () => {
    expect(filtrarRelatos(relatos, 'resolvido').map((r) => r.problema_id)).toEqual(['b'])
    expect(filtrarRelatos(relatos, 'pendente').map((r) => r.problema_id)).toEqual(['c'])
    expect(filtrarRelatos(relatos, 'aberto').map((r) => r.problema_id)).toEqual(['a'])
    expect(filtrarRelatos(relatos, 'zzz')).toHaveLength(3)
  })
})

describe('rótulos dos relatos', () => {
  it('rotuloRelato usa os nomes da referência', () => {
    expect(rotuloRelato('buraco')).toBe('Buraco na via')
    expect(rotuloRelato('lixo_entulho')).toBe('Lixo ou entulho')
    expect(rotuloRelato('arvore')).toBe('Árvore em risco')
    expect(rotuloRelato('xyz')).toBe('Outro problema')
  })
  it('estadoRelato', () => {
    expect(estadoRelato('pendente')).toEqual({ visual: 'pendente', rotulo: 'Em validação' })
    expect(estadoRelato('aberto')).toEqual({ visual: 'aberto', rotulo: 'Em aberto' })
    expect(estadoRelato('resolvido')).toEqual({ visual: 'resolvido', rotulo: 'Resolvido' })
    expect(estadoRelato('expirado')).toEqual({ visual: 'pendente', rotulo: 'Expirado' })
  })
})

describe('quantos mostrar', () => {
  it('3 no celular, 4 no resto, ou o limite', () => {
    expect(quantosMostrar({ compacto: true, limite: 0 })).toBe(3)
    expect(quantosMostrar({ compacto: false, limite: 0 })).toBe(4)
    expect(quantosMostrar({ compacto: true, limite: 12 })).toBe(12)
  })
  it('proximoLimite soma 8 ao que já aparece', () => {
    expect(proximoLimite(4)).toBe(12)
    expect(proximoLimite(12)).toBe(20)
  })
  it('rotuloMais', () => {
    expect(rotuloMais(0, 71, 4)).toBe('Ver histórico (71)')
    expect(rotuloMais(12, 71, 12)).toBe('Mostrar mais (59)')
    expect(rotuloMais(0, 1234, 4)).toBe('Ver histórico (1.234)')
    expect(rotuloMais(12, 2234, 1000)).toBe('Mostrar mais (1.234)')
  })
})

describe('textoTempoRelato', () => {
  const agora = new Date('2026-12-18T12:00:00Z')
  const antes = (ms) => new Date(agora.getTime() - ms)
  const MIN = 60000, H = 3600000, D = 24 * H
  it.each([
    [30 * 1000, 'Agora'],
    [MIN, 'Há 1 minuto'], [5 * MIN, 'Há 5 minutos'], [59 * MIN, 'Há 59 minutos'],
    [H, 'Há 1 hora'], [2 * H, 'Há 2 horas'], [23 * H, 'Há 23 horas'],
    [24 * H, 'Ontem'], [47 * H, 'Ontem'],
    [2 * D, 'Há 2 dias'], [29 * D, 'Há 29 dias'],
    [30 * D, 'Há 1 mês'], [59 * D, 'Há 1 mês'],
    [60 * D, 'Há 2 meses'], [200 * D, 'Há 6 meses'],
  ])('há %i ms', (ms, texto) => {
    expect(textoTempoRelato(antes(ms), agora)).toBe(texto)
  })
  it('data no futuro vira Agora', () => {
    expect(textoTempoRelato(new Date(agora.getTime() + 5000), agora)).toBe('Agora')
  })
})

describe('emblemas', () => {
  it('destaques: até 3, nível >= 1, do mais recente ao mais antigo (ordem real da fixture)', () => {
    expect(destaques(RODOLFO).map((e) => e.codigo)).toEqual(['rua_limpa', 'cacador_buracos', 'olho_no_mato'])
  })
  it('destaques desempata pela ORDEM do catálogo', () => {
    const t = '2026-11-01T00:00:00Z'
    const r = destaques([L('rua_limpa', 1, 3, 0, 10, 3, t), L('cacador_buracos', 1, 3, 0, 10, 3, t), L('pioneiro', 1, 2, 0, 8, 3, t), L('confirmador', 1, 3, 0, 10, 3, t)])
    expect(r.map((e) => e.codigo)).toEqual(['cacador_buracos', 'rua_limpa', 'confirmador'])
  })
  it('proximaConquista: a de nível 0 com a menor falta relativa', () => {
    expect(proximaConquista(RODOLFO).codigo).toBe('luz_na_rua')
  })
  it('proximaConquista desempata pela ORDEM', () => {
    // olhar_atento e passo_seguro ambos 1 de 3: passo_seguro vem antes no catálogo
    const r = proximaConquista([L('olhar_atento', 0, 1, 1, 3, 0, null), L('passo_seguro', 0, 1, 1, 3, 0, null)])
    expect(r.codigo).toBe('passo_seguro')
  })
  it('sem nível 0, o próximo nível mais perto; tudo no máximo é null', () => {
    const r = proximaConquista([L('cacador_buracos', 2, 28, 6, 30, 8, 'x'), L('rua_limpa', 1, 4, 1, 10, 3, 'x'), L('pioneiro', 3, 20, 6, null, null, 'x')])
    expect(r.codigo).toBe('cacador_buracos')
    expect(proximaConquista([L('pioneiro', 3, 20, 6, null, null, 'x'), L('primeiro_relato', 1, 5, 1, null, null, 'x')])).toBeNull()
  })
  it('passosProgresso', () => {
    const [p] = passosProgresso(porCodigo('luz_na_rua'))
    expect(p.texto).toBe('2 de 3 casos')
    expect(p.pct).toBeCloseTo(66.667, 2)
    expect(p.cumprido).toBe(false)
    expect(passosProgresso(porCodigo('luz_na_rua'))).toHaveLength(1)
  })
  it('passosProgresso: um passo por critério, sem somar, com a meta ultrapassada', () => {
    const passos = passosProgresso(porCodigo('cacador_buracos'))
    expect(passos.map((p) => p.texto)).toEqual(['23 de 30 buracos', '6 de 8 semanas'])
    expect(passos.map((p) => p.cumprido)).toEqual([false, false])
    const acima = passosProgresso(L('luz_na_rua', 1, 12, 4, 10, 3, 'x'))
    expect(acima.map((p) => p.texto)).toEqual(['12 casos · meta de 10', '4 semanas · meta de 3'])
    expect(passosProgresso(L('luz_na_rua', 1, 1234, 4, 2000, 3, 'x'))[0].texto).toBe('1.234 de 2.000 casos')
    expect(passosProgresso(L('luz_na_rua', 1, 2500, 4, 1234, 3, 'x'))[0].texto).toBe('2.500 casos · meta de 1.234')
    expect(acima[0].pct).toBe(100)
    expect(acima[0].cumprido).toBe(true)
  })
  it('passosProgresso do fiscal usa categorias; no máximo e no único não há passos', () => {
    expect(passosProgresso(porCodigo('fiscal_do_bairro')).map((p) => p.texto)).toEqual(['21 de 40 relatos', '4 de 5 categorias'])
    expect(passosProgresso(porCodigo('rua_limpa'))).toEqual([])
    expect(passosProgresso(porCodigo('primeiro_relato'))).toEqual([])
  })
  it('textoFalta', () => {
    expect(textoFalta(porCodigo('cacador_buracos'))).toBe('Faltam 7 buracos e 2 semanas para chegar ao ouro.')
    expect(textoFalta(porCodigo('luz_na_rua'))).toBe('Falta 1 caso para ganhar o emblema.')
    expect(textoFalta(porCodigo('rua_limpa'))).toBe('Você chegou ao ouro!')
    expect(textoFalta(porCodigo('fiscal_do_bairro'))).toBe('Faltam 19 relatos e 1 categoria para chegar ao ouro.')
    expect(textoFalta(L('primeiro_relato', 0, 0, 0, 1, 0, null))).toBe('Falta 1 relato para ganhar o emblema.')
    expect(textoFalta(porCodigo('primeiro_relato'))).toBeNull()
    expect(textoFalta(porCodigo('olho_no_mato'))).toBe('Faltam 2 casos para chegar à prata.')
  })
})

describe('tudoCompleto', () => {
  const maximo = ORDEM_TESTE().map((codigo) => L(codigo, 3, 30, 8, null, null, '2026-12-01T00:00:00Z'))
  it('só com os 13 no máximo', () => {
    expect(tudoCompleto(maximo)).toBe(true)
    expect(tudoCompleto(RODOLFO)).toBe(false)
  })
  it('lista vazia, incompleta ou ausente nunca é completa', () => {
    expect(tudoCompleto([])).toBe(false)
    expect(tudoCompleto(maximo.slice(0, 12))).toBe(false)
    expect(tudoCompleto(null)).toBe(false)
    expect(tudoCompleto(undefined)).toBe(false)
  })
})

describe('estado da rota', () => {
  it('lê filtro e limite', () => {
    expect(estadoEu('#/eu?f=aberto&n=12')).toEqual({ colecao: false, filtro: 'aberto', limite: 12, ver: 'todos' })
  })
  it('lê a coleção e o que ver', () => {
    expect(estadoEu('#/eu?emblemas')).toEqual({ colecao: true, filtro: 'todos', limite: 0, ver: 'todos' })
    expect(estadoEu('#/eu?emblemas&ver=conquistados')).toEqual({ colecao: true, filtro: 'todos', limite: 0, ver: 'conquistados' })
  })
  it('filtro, limite e ver inválidos voltam ao padrão', () => {
    expect(estadoEu('#/eu?f=xx&n=-3&ver=oi')).toEqual({ colecao: false, filtro: 'todos', limite: 0, ver: 'todos' })
    expect(estadoEu('#/eu?n=abc')).toEqual({ colecao: false, filtro: 'todos', limite: 0, ver: 'todos' })
    expect(estadoEu('#/eu')).toEqual({ colecao: false, filtro: 'todos', limite: 0, ver: 'todos' })
    expect(estadoEu('')).toEqual({ colecao: false, filtro: 'todos', limite: 0, ver: 'todos' })
  })
  it('hashEu é o inverso e omite o padrão', () => {
    expect(hashEu({ colecao: false, filtro: 'aberto', limite: 12, ver: 'todos' })).toBe('#/eu?f=aberto&n=12')
    expect(hashEu({ colecao: false, filtro: 'todos', limite: 0, ver: 'todos' })).toBe('#/eu')
    expect(hashEu({ colecao: true, filtro: 'todos', limite: 0, ver: 'conquistados' })).toBe('#/eu?emblemas&ver=conquistados')
    expect(hashEu({ colecao: true, filtro: 'todos', limite: 0, ver: 'todos' })).toBe('#/eu?emblemas')
  })
})

describe('coleção de emblemas', () => {
  it('contagemFiltros de Rodolfo: 13, 8 e 5', () => {
    expect(contagemFiltros(RODOLFO)).toEqual({ todos: 13, conquistados: 8, a_conquistar: 5 })
  })
  it('filtrarColecao separa conquistados e a conquistar, na ordem do catálogo', () => {
    expect(filtrarColecao(RODOLFO, 'todos').map((e) => e.codigo)).toEqual(ORDEM_TESTE())
    expect(filtrarColecao(RODOLFO, 'conquistados')).toHaveLength(8)
    expect(filtrarColecao(RODOLFO, 'conquistados').every((e) => e.nivel >= 1)).toBe(true)
    expect(filtrarColecao(RODOLFO, 'a_conquistar').map((e) => e.codigo)).toEqual(['luz_na_rua', 'passo_seguro', 'guardiao_das_arvores', 'direcao_certa', 'olhar_atento'])
    expect(filtrarColecao([...RODOLFO].reverse(), 'todos').map((e) => e.codigo)).toEqual(ORDEM_TESTE())
    expect(filtrarColecao(RODOLFO, 'xx')).toHaveLength(13)
  })
  it('degraus do caçador (23 buracos, 6 semanas, nível 2)', () => {
    const d = degraus(porCodigo('cacador_buracos'))
    expect(d.map((x) => x.estado)).toEqual(['Conquistado', 'Seu nível', 'Próxima meta'])
    expect(d.map((x) => x.requisitos)).toEqual([['3 buracos'], ['10 buracos', '+ 3 semanas'], ['30 buracos', '+ 8 semanas']])
    expect(d.map((x) => x.rotulo)).toEqual(['I · Menta', 'II · Prata', 'III · Ouro'])
  })
  it('degraus de quem está no nível 0 e no 3', () => {
    expect(degraus(porCodigo('luz_na_rua')).map((x) => x.estado)).toEqual(['Próxima meta', 'Bloqueado', 'Bloqueado'])
    expect(degraus(porCodigo('rua_limpa')).map((x) => x.estado)).toEqual(['Conquistado', 'Conquistado', 'Seu nível'])
  })
  it('o fiscal usa categorias como segundo critério', () => {
    expect(degraus(porCodigo('fiscal_do_bairro'))[2].requisitos).toEqual(['40 relatos', '+ 5 categorias'])
  })
  it('metas alteradas pelo admin chegam à ficha (degraus vêm de e.metas)', () => {
    const e = { ...porCodigo('cacador_buracos'), metas: [[3, 0], [4, 1], [35, 9]], prox_quantidade: 35, prox_variedade: 9 }
    expect(degraus(e).map((x) => x.requisitos)).toEqual([['3 buracos'], ['4 buracos', '+ 1 semana'], ['35 buracos', '+ 9 semanas']])
  })
  it('sem metas no dado, não há degraus', () => {
    expect(degraus({ ...porCodigo('cacador_buracos'), metas: undefined })).toEqual([])
  })
  it('primeiro_relato tem um degrau só', () => {
    expect(degraus(porCodigo('primeiro_relato'))).toHaveLength(1)
    expect(degraus({ ...porCodigo('primeiro_relato'), nivel: 0 })[0].estado).toBe('Próxima meta')
  })
  it('notaSemanas: aparece fora do fiscal e abaixo do ouro', () => {
    const nota = 'Cada problema conta uma vez. As semanas com atividade podem ser alternadas.'
    expect(notaSemanas(porCodigo('cacador_buracos'))).toBe(nota)
    expect(notaSemanas(porCodigo('luz_na_rua'))).toBe(nota)
    expect(notaSemanas(porCodigo('fiscal_do_bairro'))).toBeNull()
    expect(notaSemanas(porCodigo('rua_limpa'))).toBeNull()
    expect(notaSemanas(porCodigo('primeiro_relato'))).toBeNull()
  })
  it('textoPublico: texto da referência, ou o rótulo da categoria, ou o primeiro relato', () => {
    expect(textoPublico('cacador_buracos')).toBe('Buracos na via')
    expect(textoPublico('fiscal_do_bairro')).toBe('Problemas publicados no mesmo bairro')
    expect(textoPublico('rua_limpa')).toBe('Lixo ou entulho')
    expect(textoPublico('luz_na_rua')).toBe('Iluminação pública')
    expect(textoPublico('primeiro_relato')).toBe('Primeiro relato publicado na cidade.')
  })
})

describe('textos da decisão do dono (21/12) e concordância', () => {
  it('textos exatos', () => {
    expect(TXT_TUDO_COMPLETO).toBe('Parabéns! Você alcançou o nível máximo em todos os emblemas!')
    expect(TXT_COLECAO_VAZIA).toBe('Nenhum emblema nesta situação.')
    expect(TXT_PERFIL_VAZIO).toBe('Nenhum emblema conquistado ainda.')
  })
  it('rotulosImpacto: singular e plural', () => {
    expect(rotulosImpacto(1, 1)).toEqual(['relato enviado', 'resolvido'])
    expect(rotulosImpacto(0, 0)).toEqual(['relatos enviados', 'resolvidos'])
    expect(rotulosImpacto(5, 2)).toEqual(['relatos enviados', 'resolvidos'])
  })
  it('textoInfoRelatos concorda com o total (leitor de tela)', () => {
    expect(textoInfoRelatos(1, 1)).toBe('1 de 1 relato')
    expect(textoInfoRelatos(4, 12)).toBe('4 de 12 relatos')
    expect(textoInfoRelatos(1, 2)).toBe('1 de 2 relatos')
    expect(textoInfoRelatos(0, 0)).toBe('0 de 0 relatos')
  })
  it('textoAvisoColecao concorda com a quantidade (leitor de tela)', () => {
    expect(textoAvisoColecao(1, 'Conquistados')).toBe('1 emblema. Conquistados')
    expect(textoAvisoColecao(13, 'Todos')).toBe('13 emblemas. Todos')
    expect(textoAvisoColecao(0, 'A conquistar')).toBe('0 emblemas. A conquistar')
  })
  it('quantia concorda, com milhar em pt-BR', () => {
    expect(quantia(1, ['semana', 'semanas'])).toBe('1 semana')
    expect(quantia(2, ['semana', 'semanas'])).toBe('2 semanas')
    expect(quantia(1234, ['relato', 'relatos'])).toBe('1.234 relatos')
  })
})
