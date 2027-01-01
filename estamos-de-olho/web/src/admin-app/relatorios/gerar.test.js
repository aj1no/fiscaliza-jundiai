// A geração do arquivo: relê os números, confere que as ocorrências fecham com eles e só então desenha.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { gerarRelatorio } from './gerar.js'
import { configInicial, montarModelo } from './modelo.js'
import { ErroPainel } from '../erros.js'
import { configurarDesmontagem } from '../sessao.js'
import { medidas, respostaDe } from '../../teste/massa-relatorio.js'

const COLUNAS = [{ chave: 'protocolo', rotulo: 'Protocolo', tipo: 'texto' }, { chave: 'situacao', rotulo: 'Situação', tipo: 'situacao' }]
const linhasDe = (n) => Array.from({ length: n }, (_, i) => ({ protocolo: `JO-${i}`, situacao: 'aberto' }))
const respostaCom = (n) => respostaDe({ atual: medidas(n, { abertos: n, validacao: 0, resolvidos: 0 }) })
const FILTROS = { de: '2026-11-23', ate: '2026-12-22', bairros: null, categorias: null, situacao: null }
let chamadas
let entregar
beforeEach(() => {
  chamadas = []
  entregar = vi.fn()
  configurarDesmontagem({ esvaziar: () => {}, esvaziarShell: () => {}, fecharDialogos: () => {}, revogar: () => {} })
})
// totais: o que cada leitura dos números devolve; listas: o que cada leitura da lista devolve.
// paginada: a lista vem em duas páginas, e a segunda nunca é da mesma leitura; com um número, só nas primeiras leituras.
function rodar({ formato = 'xlsx', comLista = true, totais = [3], listas = [3], paginada = false, falhar = () => null, sinal } = {}) {
  let [i, j] = [0, 0]
  const dados = { rpc: vi.fn(async (nome, args) => {
    chamadas.push([nome, args])
    const e = falhar(nome, args)
    if (e) throw new ErroPainel(e)
    if (nome === 'admin_exportacao_registrar') return null
    if (nome === 'admin_relatorio_dados') return respostaCom(totais[Math.min(i++, totais.length - 1)])
    const n = listas[Math.min(j++, listas.length - 1)]
    const duas = typeof paginada === 'number' ? j <= 2 * paginada : paginada
    return { colunas: COLUNAS, linhas: linhasDe(n), total: duas ? 2 * n : n, pagina: args.p_pagina, paginas: duas ? 2 : 1, impressao: duas ? `${j}` : 'a' }
  }) }
  const desenhar = vi.fn(async (m) => [`folha de ${m.total}`])
  const pdf = vi.fn(async () => 'bytes do pdf')
  const xlsx = vi.fn(async () => 'bytes do xlsx')
  const p = gerarRelatorio({
    dados, formato, comLista, filtros: FILTROS, secoes: ['overview'], sinal, entregar, desenhar,
    montar: (r) => montarModelo({ cfg: { ...configInicial({}, '2026-12-22'), secoes: ['overview'] }, resposta: r, nomes: new Map(), podeMapa: true }),
    importar: { pdf: async () => ({ gerarPdf: pdf }), xlsx: async () => ({ gerarXlsx: xlsx, MIME_XLSX: 'mime/xlsx' }) },
  })
  return { p, desenhar, pdf, xlsx }
}
const fases = () => chamadas.filter(([n]) => n === 'admin_exportacao_registrar').map(([, a]) => [a.p_fase, a.p_tipo, a.p_formato, a.p_linhas])

describe('gerarRelatorio', () => {
  it('PDF: as três fases, os números relidos com os filtros da prévia, e o nome do kit', async () => {
    const { p, pdf, xlsx } = rodar({ formato: 'pdf' })
    await p
    expect(fases()).toEqual([['solicitada', 'relatorio', 'pdf', null], ['concluida', 'relatorio', 'pdf', 3]])
    expect(chamadas[0][1]).toMatchObject({ p_area: 'relatorios', p_filtros: FILTROS })
    expect(chamadas[1]).toEqual(['admin_relatorio_dados', { p_filtros: FILTROS, p_secoes: ['overview'] }])
    expect(chamadas.some(([n]) => n === 'admin_exportar')).toBe(false)
    expect(pdf).toHaveBeenCalledWith({ titulo: 'Panorama de Jundiaí', folhas: ['folha de 3'] })
    expect(xlsx).not.toHaveBeenCalled()
    expect(entregar).toHaveBeenCalledExactlyOnceWith({ conteudo: 'bytes do pdf', nome: 'Juntos-de-Olho_2026-11-23_2026-12-22.pdf', mime: 'application/pdf' })
  })
  it('Excel com a lista: páginas de 10.000 na mesma operação, e a planilha Ocorrências', async () => {
    const { p, xlsx } = rodar()
    await p
    expect(fases()).toEqual([['solicitada', 'ocorrencias', 'xlsx', null], ['concluida', 'ocorrencias', 'xlsx', 3]])
    const pagina = chamadas.find(([n]) => n === 'admin_exportar')[1]
    expect(pagina).toMatchObject({ p_area: 'relatorios', p_tipo: 'ocorrencias', p_tamanho: 10000, p_operacao: chamadas[0][1].p_operacao })
    expect(xlsx.mock.calls[0][0].planilhas.map((x) => x.nome)).toEqual(['Resumo', 'Indicadores', 'Ocorrências'])
  })
  it('Excel sem a lista: não pede ocorrência nenhuma', async () => {
    const { p, xlsx } = rodar({ comLista: false })
    await p
    expect(fases()[0]).toEqual(['solicitada', 'relatorio', 'xlsx', null])
    expect(chamadas.some(([n]) => n === 'admin_exportar')).toBe(false)
    expect(xlsx.mock.calls[0][0].planilhas.map((x) => x.nome)).toEqual(['Resumo', 'Indicadores'])
  })
  it('a lista que não fecha com os totais é relida; o arquivo sai com a leitura que fechou', async () => {
    const { p, desenhar } = rodar({ totais: [3, 4], listas: [4] })
    await p
    expect(fases().at(-1)).toEqual(['concluida', 'ocorrencias', 'xlsx', 4])
    expect(desenhar).toHaveBeenCalledTimes(1)
  })
  it('se nunca fecha, falha sem afirmar que os dados mudaram, e nada sai', async () => {
    const { p, desenhar } = rodar({ totais: [3], listas: [2] })
    await expect(p).rejects.toMatchObject({ codigo: 'relatorio_nao_fecha', message: 'Os totais e a lista de ocorrências não fecharam entre si. Nada foi baixado. Tente de novo.' })
    expect(chamadas.filter(([n]) => n === 'admin_relatorio_dados')).toHaveLength(4)
    expect(fases().map(([f]) => f)).toEqual(['solicitada', 'falhou'])
    expect(desenhar).not.toHaveBeenCalled()
    expect(entregar).not.toHaveBeenCalled()
  })
  it('a lista que muda entre as páginas gasta do mesmo limite: quatro leituras ao todo, e não quatro vezes quatro; o erro diz que os dados mudaram', async () => {
    const { p } = rodar({ totais: [6], paginada: true })
    await expect(p).rejects.toMatchObject({ codigo: 'recorte_mudou', message: 'Os dados mudaram enquanto o arquivo era preparado. Nada foi baixado. Tente de novo.' })
    expect(chamadas.filter(([n]) => n === 'admin_relatorio_dados')).toHaveLength(4)
    expect(chamadas.filter(([n]) => n === 'admin_exportar')).toHaveLength(8)
  })
  it('mudou numa leitura e não fechou nas outras: os dados mudaram', async () => {
    await expect(rodar({ totais: [6], listas: [3], paginada: 1 }).p).rejects.toMatchObject({ codigo: 'recorte_mudou' })
    expect(chamadas.filter(([n]) => n === 'admin_exportar')).toHaveLength(5)
  })
  it('um erro do serviço na lista não é repetido: sai com o motivo dele', async () => {
    await expect(rodar({ falhar: (n) => (n === 'admin_exportar' ? 'rede' : null) }).p).rejects.toMatchObject({ codigo: 'rede' })
    expect(chamadas.filter(([n]) => n === 'admin_exportar')).toHaveLength(1)
  })
  it('recorte que ficou vazio não vira arquivo', async () => {
    await expect(rodar({ formato: 'pdf', totais: [0] }).p).rejects.toMatchObject({ codigo: 'recorte_mudou' })
  })
  it('sair da tela no meio registra falhou e não entrega', async () => {
    const c = new AbortController()
    await expect(rodar({ sinal: c.signal, falhar: (n) => { if (n === 'admin_exportar') c.abort(); return null } }).p).rejects.toMatchObject({ codigo: 'abortado' })
    expect(fases().map(([f]) => f)).toEqual(['solicitada', 'falhou'])
    expect(entregar).not.toHaveBeenCalled()
  })
})
