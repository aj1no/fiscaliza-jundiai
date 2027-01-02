// As planilhas do relatório: o que cada uma leva, antes do ExcelJS, e a conferência de que as linhas fecham com os totais.
import { describe, expect, it } from 'vitest'
import { fecha, planilhasDe } from './planilhas.js'
import { SECOES, configInicial, montarModelo, secoesDoPedido } from './modelo.js'
import { medidas, respostaDe, respostaSo } from '../../teste/massa-relatorio.js'

const TODAS = SECOES.map(([k]) => k)
const COLUNAS = [['protocolo', 'Protocolo', 'texto'], ['data', 'Data', 'data'], ['horario', 'Horário', 'texto'], ['bairro', 'Bairro', 'texto'], ['categoria', 'Categoria', 'categoria'], ['situacao', 'Situação', 'situacao'], ['dias_conserto', 'Dias até conserto', 'decimal'], ['latitude', 'Latitude', 'coordenada'], ['longitude', 'Longitude', 'coordenada']].map(([chave, rotulo, tipo]) => ({ chave, rotulo, tipo }))
// 30 linhas que fecham com a massa: Centro 20, Eloy 7, sem bairro 3; buraco 18, mato alto 12; 15 abertas, 5 em validação, 10 resolvidas.
const linhas = Array.from({ length: 30 }, (_, i) => ({
  protocolo: `JO-${i}`, data: i < 10 ? '2026-11-23' : '2026-11-24', horario: '08:05', bairro: i < 20 ? 'Centro' : i < 27 ? 'Eloy' : null, categoria: i < 18 ? 'buraco' : 'mato_alto',
  situacao: i < 15 ? 'aberto' : i < 20 ? 'validacao' : 'resolvido', dias_conserto: i < 20 ? null : 3.3, latitude: -23.2, longitude: -46.9,
}))
const modelo = (cfg = {}, resposta = {}) => montarModelo({ cfg: { ...configInicial({}, '2026-12-22'), secoes: TODAS, ...cfg }, resposta: respostaDe({ secoes: TODAS, ...resposta }), nomes: new Map(), podeMapa: true })
const montar = (cfg, resposta, ocorrencias = { colunas: COLUNAS, linhas }) => planilhasDe(modelo(cfg, resposta), ocorrencias)
const achar = (l, nome) => l.find((p) => p.nome === nome)

describe('planilhasDe', () => {
  it('as planilhas do kit, na ordem dele', () => {
    expect(montar().map((p) => p.nome)).toEqual(['Resumo', 'Indicadores', 'Bairros', 'Categorias', 'Evolução', 'Horários', 'Ocorrências'])
    expect(montar({ secoes: ['overview'] }).map((p) => p.nome)).toEqual(['Resumo', 'Indicadores', 'Ocorrências'])
    expect(montar({}, {}, null).map((p) => p.nome)).not.toContain('Ocorrências')
  })
  it('o Resumo diz período, filtros, geração, recusadas e o total', () => {
    const r = Object.fromEntries(achar(montar({ nota: 'para a reunião' }), 'Resumo').linhas)
    expect(r).toMatchObject({ 'Relatório': 'Panorama de Jundiaí', Fonte: 'Juntos de Olho · Sem ocorrências recusadas', 'Período': '23/11/2026 a 22/12/2026', 'Gerado em': '22/12/2026 às 15:30', Bairros: 'Todos os bairros', 'Observação': 'para a reunião', Registros: 30 })
    expect(r).not.toHaveProperty('Expiradas')
  })
  it('título, observação e nome de bairro que parecem fórmula saem iguais ao que a pessoa digitou: são células de texto', () => {
    const l = montar({ titulo: '=1+1', nota: '@SOMA(A1)' }, { por_bairro: [{ bairro_id: 1, nome: '+Centro', atual: medidas(30) }] }, { colunas: COLUNAS, linhas: [{ ...linhas[0], bairro: '-Centro' }] })
    expect(achar(l, 'Resumo').linhas.map((x) => x[1])).toEqual(expect.arrayContaining(['=1+1', '@SOMA(A1)']))
    expect(achar(l, 'Bairros').linhas[0][0]).toBe('+Centro')
    expect(achar(l, 'Ocorrências').linhas[0][3]).toBe('-Centro')
  })
  it('a taxa é fração com formato de porcentagem; sem taxa, a célula fica vazia', () => {
    const p = achar(montar(), 'Indicadores')
    const i = p.cabecalho.indexOf('Taxa de resolução')
    expect(p.linhas[0][i]).toBe(0.333)
    expect(p.formatos[i]).toBe('0.0%')
    expect(p.formatos[p.cabecalho.indexOf('Tempo médio (dias)')]).toBe('0.0')
    expect(achar(montar({}, { atual: medidas(30, { taxa: null }) }), 'Indicadores').linhas[0][i]).toBe(null)
  })
  it('o período anterior só vira linha quando a comparação vale; senão a nota diz por quê', () => {
    expect(achar(montar(), 'Indicadores').linhas.map((l) => l[0])).toEqual(['23/11/2026 a 22/12/2026', '24/10/2026 a 22/11/2026'])
    const sem = achar(montar({}, { anterior: medidas(0), comparavel: false, motivo_sem_comparacao: 'base_zero' }), 'Indicadores')
    expect(sem.linhas).toHaveLength(1)
    expect(sem.notas).toContain('Sem comparação. Nenhuma ocorrência no período anterior.')
    expect(achar(montar({ secoes: ['overview'] }), 'Indicadores').linhas).toHaveLength(1)
  })
  it('toda planilha de totais diz o período, a geração e as recusadas; com expiradas, a coluna e a nota', () => {
    const l = montar({}, { atual: medidas(30, { expirados: 2, abertos: 13 }) })
    for (const nome of ['Indicadores', 'Bairros', 'Categorias', 'Evolução', 'Horários']) {
      const p = achar(l, nome)
      expect(p.notas[0], nome).toBe('Período: 23/11/2026 a 22/12/2026 · Gerado em 22/12/2026 às 15:30 · Recusadas não entram.')
      if (nome !== 'Horários') expect(p.cabecalho, nome).toContain('Expiradas')
      expect(p.notas.join(' '), nome).toContain('Recebidas inclui 2 expiradas sem confirmação.')
    }
    expect(achar(l, 'Resumo').linhas).toContainEqual(['Expiradas', 2])
    expect(achar(montar(), 'Bairros').cabecalho).not.toContain('Expiradas')
  })
  it('"Sem bairro" é linha, e a soma da planilha é o total', () => {
    const p = achar(montar(), 'Bairros')
    expect(p.linhas.map((l) => l[0])).toEqual(['Centro', 'Eloy', 'Sem bairro'])
    expect(p.linhas.reduce((n, l) => n + l[1], 0)).toBe(30)
  })
  it('datas são datas, na meia-noite UTC que o Excel mostra como o dia certo', () => {
    const e = achar(montar(), 'Evolução')
    expect(e.linhas[0].slice(0, 2)).toEqual([new Date('2026-11-23T00:00:00Z'), new Date('2026-11-23T00:00:00Z')])
    const o = achar(montar(), 'Ocorrências')
    expect(o.linhas.at(-1)).toEqual(['JO-0', new Date('2026-11-23T00:00:00Z'), '08:05', 'Centro', 'Buraco na via', 'Em aberto', null, -23.2, -46.9])
    expect(o.formatos[1]).toBe('dd/mm/yyyy')
    expect(o.linhas[0].slice(0, 4)).toEqual(['JO-29', new Date('2026-11-24T00:00:00Z'), '08:05', 'Sem bairro'])
  })
  it('Horários: dia na primeira coluna, faixas de três horas', () => {
    const p = achar(montar(), 'Horários')
    expect(p.cabecalho).toEqual(['Dia', '0h a 3h', '3h a 6h', '6h a 9h', '9h a 12h', '12h a 15h', '15h a 18h', '18h a 21h', '21h a 24h'])
    expect(p.linhas.map((l) => l[0])).toEqual(['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'])
  })
  it('sem a seção do mapa no servidor, a tabela que ficou no lugar dele também vira planilha', () => {
    const m = montarModelo({ cfg: { ...configInicial({}, '2026-12-22'), secoes: ['map'] }, resposta: respostaDe({ mapa: undefined }), nomes: new Map(), podeMapa: false })
    expect(planilhasDe(m, null).map((p) => p.nome)).toContain('Bairros')
  })
})

describe('fecha', () => {
  const m = modelo()
  it('as linhas somam o total, as situações, os bairros, as categorias e os intervalos', () => expect(fecha(m, linhas)).toBe(true))
  it('uma linha a menos, outra situação, outro bairro, outra categoria ou outro dia não passam', () => {
    expect(fecha(m, linhas.slice(1))).toBe(false)
    for (const troca of [{ situacao: 'expirado' }, { bairro: 'Eloy' }, { bairro: null }, { categoria: 'outros' }, { data: '2026-11-24' }]) {
      expect(fecha(m, [{ ...linhas[0], ...troca }, ...linhas.slice(1)]), JSON.stringify(troca)).toBe(false)
    }
  })
  it('sem o Mapa no meio, só com as seções pedidas: fecha, e a planilha Bairros tem as linhas', () => {
    const cfg = { ...configInicial({}, '2026-12-22'), secoes: ['overview', 'map'] }
    const sem = montarModelo({ cfg, resposta: respostaSo(secoesDoPedido(cfg, true), { mapa: { com_pontos: false, pontos: null, bairros: [] } }), nomes: new Map(), podeMapa: true })
    expect(fecha(sem, linhas)).toBe(true)
    expect(achar(planilhasDe(sem, null), 'Bairros').linhas.map((l) => l[1])).toEqual([20, 7, 3])
  })
  it('dois bairros com o mesmo nome somam juntos', () => {
    const dois = modelo({}, { por_bairro: [{ bairro_id: 1, nome: 'Centro', atual: medidas(12) }, { bairro_id: 4, nome: 'Centro', atual: medidas(8) }, { bairro_id: 2, nome: 'Eloy', atual: medidas(7) }, { bairro_id: null, nome: null, atual: medidas(3) }] })
    expect(fecha(dois, linhas)).toBe(true)
  })
  it('só confere o que foi pedido', () => {
    const so = montarModelo({ cfg: { ...configInicial({}, '2026-12-22'), secoes: ['overview'] }, resposta: respostaDe({ por_bairro: undefined, por_categoria: undefined, tendencia: undefined }), nomes: new Map(), podeMapa: true })
    expect(fecha(so, linhas)).toBe(true)
  })
})
