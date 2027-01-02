import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bairroDoArquivo, baixarCSV, comRastro, exportar, juntarPaginas, montarArquivo, nomeDoArquivo, textoCSV, tiposPermitidos } from './exportar.js'
import { ErroPainel, mensagemDe } from './erros.js'
import { configurarDesmontagem, desmontarTudo } from './sessao.js'

const COLUNAS = [
  { chave: 'protocolo', rotulo: 'Protocolo', tipo: 'texto' }, { chave: 'registro', rotulo: 'Registro', tipo: 'datahora' },
  { chave: 'categoria', rotulo: 'Categoria', tipo: 'categoria' }, { chave: 'bairro', rotulo: 'Bairro', tipo: 'texto' },
  { chave: 'situacao', rotulo: 'Situação', tipo: 'situacao' }, { chave: 'dias_conserto', rotulo: 'Dias', tipo: 'decimal' },
  { chave: 'em_analise', rotulo: 'Em análise', tipo: 'booleano' }, { chave: 'longitude', rotulo: 'Longitude', tipo: 'coordenada' },
]
const linha = (i, extra = {}) => ({
  protocolo: `JO-${i}`, registro: '2026-12-23T02:30:00Z', categoria: 'buraco', bairro: 'Centro', situacao: 'aberto',
  dias_conserto: null, em_analise: false, longitude: -46.88, ...extra,
})
const RECORTE = { de: '2026-11-23', ate: '2026-12-22', bairro: 3, categoria: null, situacao: 'aberto', agrupamento: 'D' }

describe('textoCSV', () => {
  it('BOM, ponto e vírgula, tudo entre aspas, aspas dobradas e CRLF', () => {
    expect(textoCSV([['A', 'B'], ['diz "oi"; tudo', 2]])).toBe('\ufeff"A";"B"\r\n"diz ""oi""; tudo";"2"')
  })
  it.each(['=1+1', '+55', '-x', '@SOMA', '\tx', '\rx'])('texto que viraria fórmula (%j) ganha apóstrofo', (v) => {
    expect(textoCSV([[v]])).toBe(`\ufeff"'${v}"`)
  })
  it('número não é texto: negativo sai como número, com vírgula decimal', () => {
    expect(textoCSV([[-46.88, 3, 0]])).toBe('\ufeff"-46,88";"3";"0"')
  })
  it('vazio, nulo e quebra de linha dentro da célula', () => {
    expect(textoCSV([[null, undefined, 'a\r\nb']])).toBe('\ufeff"";"";"a\r\nb"')
  })
})

describe('montarArquivo', () => {
  const base = { area: 'geral', tipo: 'all', recorte: RECORTE, nomeBairro: 'Centro' }
  it('CSV: rótulos do catálogo, dia de Jundiaí, Sim/Não, sem bairro dito', () => {
    const { texto, nome } = montarArquivo({ ...base, formato: 'csv', colunas: COLUNAS, linhas: [linha(1, { bairro: null, dias_conserto: 3.3 })] })
    expect(texto.split('\r\n')[1]).toBe('"JO-1";"2026-12-22 23:30";"Buraco na via";"Sem bairro";"Em aberto";"3,3";"Não";"-46,88"')
    expect(nome).toBe('juntos-geral-all-2026-11-23_2026-12-22.csv')
  })
  it('fórmula em nome de bairro também é neutralizada', () => {
    const { texto } = montarArquivo({ ...base, formato: 'csv', colunas: COLUNAS, linhas: [linha(1, { bairro: '=HYPERLINK("x")' })] })
    expect(texto).toContain(`"'=HYPERLINK(""x"")"`)
  })
  it('JSON: recorte, tela e dados com números de verdade', () => {
    const { texto, nome } = montarArquivo({ ...base, area: 'mapa', formato: 'json', colunas: COLUNAS, linhas: [linha(1)] })
    const j = JSON.parse(texto)
    expect(Object.keys(j)).toEqual(['de', 'ate', 'bairro', 'categoria', 'situacao', 'tela', 'dados'])
    expect(j).toMatchObject({ de: '2026-11-23', ate: '2026-12-22', bairro: 'Centro', categoria: null, situacao: 'Em aberto', tela: 'mapa' })
    expect(j.dados[0]).toMatchObject({ Protocolo: 'JO-1', Longitude: -46.88, Dias: null })
    expect(nome).toBe('juntos-mapa-all-2026-11-23_2026-12-22.json')
  })
  it('matriz: categoria no cabeçalho e linha de Total que fecha com a soma', () => {
    const colunas = [{ chave: 'bairro', rotulo: 'Bairro', tipo: 'texto' }, { chave: 'buraco', rotulo: 'buraco', tipo: 'inteiro', catalogo: 'categoria' }, { chave: 'total', rotulo: 'Total', tipo: 'inteiro' }]
    const { texto } = montarArquivo({ ...base, tipo: 'matrix', formato: 'csv', colunas, linhas: [{ bairro: 'A', buraco: 2, total: 2 }, { bairro: null, buraco: 1, total: 1 }] })
    expect(texto).toBe('\ufeff"Bairro";"Buraco na via";"Total"\r\n"A";"2";"2"\r\n"Sem bairro";"1";"1"\r\n"Total";"3";"3"')
  })
  it('nome do arquivo', () => {
    expect(nomeDoArquivo('mapa', 'matrix', RECORTE, 'json')).toBe('juntos-mapa-matrix-2026-11-23_2026-12-22.json')
  })
})

// Servidor falso: devolve páginas de uma lista; `mexer(chamada)` pode trocar a impressão ou as colunas.
function servidor({ total = 2500, mexer = () => ({}), falhar = () => null } = {}) {
  const chamadas = []
  let n = 0
  const rpc = vi.fn(async (nome, args, opcoes) => {
    chamadas.push([nome, args.p_fase ?? args.p_pagina, args])
    const erro = falhar(nome, args, opcoes)
    if (erro) throw erro instanceof Error ? erro : new ErroPainel(erro)
    if (nome === 'admin_exportacao_registrar') return null
    n++
    const de = (args.p_pagina - 1) * args.p_tamanho
    const linhas = Array.from({ length: Math.max(0, Math.min(args.p_tamanho, total - de)) }, (_, i) => linha(de + i + 1))
    return { colunas: COLUNAS, linhas, total, pagina: args.p_pagina, paginas: Math.ceil(total / args.p_tamanho), impressao: 'a', ...mexer(n, args) }
  })
  return { dados: { rpc }, chamadas, paginas: () => chamadas.filter(([x]) => x === 'admin_exportar').map(([, p]) => p), fases: () => chamadas.filter(([x]) => x !== 'admin_exportar').map(([, f]) => f) }
}
const pedir = (s, extra = {}) => juntarPaginas({ dados: s.dados, operacao: 'op', area: 'geral', tipo: 'all', ...extra })

describe('juntarPaginas', () => {
  it.each([['lista', 'all', 10000], ['lista', 'matrix', 1000], ['geral', 'all', 1000]])('%s, %s: pede páginas de %i linhas', async (area, tipo, tamanho) => {
    const s = servidor()
    await pedir(s, { area, tipo })
    expect(s.chamadas[0][2].p_tamanho).toBe(tamanho)
  })
  it('traz os registros além da primeira página, em ordem', async () => {
    const s = servidor()
    const r = await pedir(s)
    expect(r.linhas).toHaveLength(2500)
    expect(r.linhas.at(-1).protocolo).toBe('JO-2500')
    expect(s.paginas()).toEqual([1, 2, 3])
  })
  it('impressão diferente no meio: descarta tudo e recomeça da página 1', async () => {
    const s = servidor({ mexer: (n) => ({ impressao: n === 1 ? 'a' : 'b' }) })
    const r = await pedir(s)
    expect(s.paginas()).toEqual([1, 2, 1, 2, 3])
    expect(r.linhas).toHaveLength(2500)
    expect(new Set(r.linhas.map((l) => l.protocolo)).size).toBe(2500)
  })
  it('colunas diferentes no meio (perdeu o mapa) também recomeçam', async () => {
    const s = servidor({ mexer: (n) => (n === 1 ? {} : { colunas: COLUNAS.slice(0, 7) }) })
    const r = await pedir(s)
    expect(s.paginas()).toEqual([1, 2, 1, 2, 3])
    expect(r.colunas).toHaveLength(7)
  })
  it('lista que não para de mudar: desiste no limite, sem entregar nada', async () => {
    const s = servidor({ mexer: (n) => ({ impressao: 'x' + n }) })
    await expect(pedir(s, { tentativas: 3 })).rejects.toMatchObject({ codigo: 'recorte_mudou' })
    expect(s.paginas()).toEqual([1, 2, 1, 2, 1, 2])
  })
  it('página com linhas a menos não passa', async () => {
    const s = servidor({ total: 1500, mexer: (n, a) => (a.p_pagina === 2 ? { linhas: [linha(1001)] } : {}) })
    await expect(pedir(s, { tentativas: 2 })).rejects.toMatchObject({ codigo: 'recorte_mudou' })
  })
  it('vazio: uma página, nenhuma linha', async () => {
    const s = servidor({ total: 0 })
    expect((await pedir(s)).linhas).toEqual([])
    expect(s.paginas()).toEqual([1])
  })
})

describe('exportar: as três fases', () => {
  beforeEach(() => configurarDesmontagem({ esvaziar: () => {}, esvaziarShell: () => {}, fecharDialogos: () => {}, revogar: () => {} }))
  const rodar = (s, entregar = vi.fn(), extra = {}) => ({ entregar, p: exportar({ dados: s.dados, area: 'geral', tipo: 'all', formato: 'csv', recorte: RECORTE, nomeBairro: 'Centro', entregar, ...extra }) })

  it('solicitada, todas as páginas, concluída com o número de linhas e só então o arquivo', async () => {
    const s = servidor()
    const { entregar, p } = rodar(s)
    expect(await p).toEqual({ linhas: 2500 })
    expect(s.chamadas.map(([, x]) => x)).toEqual(['solicitada', 1, 2, 3, 'concluida'])
    expect(s.chamadas.at(-1)[2].p_linhas).toBe(2500)
    expect(new Set(s.chamadas.map(([, , a]) => a.p_operacao)).size).toBe(1)
    expect(s.chamadas[0][2].p_filtros).toEqual({ de: '2026-11-23', ate: '2026-12-22', bairro: 3, categoria: null, situacao: 'aberto' })
    expect(entregar).toHaveBeenCalledTimes(1)
  })
  it('a lista manda os filtros dela, e o JSON diz quais foram', async () => {
    const filtros = { de: RECORTE.de, ate: RECORTE.ate, bairro: 3, categoria: null, situacao: null, aba: 'aberto', busca: 'praça', dias_sem_resolucao: 15, exibir: 'com_foto' }
    const s = servidor({ total: 1 })
    const { entregar, p } = rodar(s, undefined, { area: 'lista', formato: 'json', filtros })
    await p
    expect(s.chamadas[0][2]).toMatchObject({ p_area: 'lista', p_filtros: filtros })
    expect(JSON.parse(entregar.mock.calls[0][0].texto)).toMatchObject({ tela: 'lista', bairro: 'Centro', situacao: 'Em aberto', busca: 'praça', dias_sem_resolucao: 15, exibir: 'Com foto' })
  })
  it('erro numa página: registra falhou e não entrega', async () => {
    const s = servidor({ falhar: (n, a) => (a.p_pagina === 2 ? 'rede' : null) })
    const { entregar, p } = rodar(s)
    await expect(p).rejects.toMatchObject({ codigo: 'rede' })
    expect(s.fases()).toEqual(['solicitada', 'falhou'])
    expect(entregar).not.toHaveBeenCalled()
  })
  it('limite de mudanças: falhou, com a mensagem verdadeira', async () => {
    const s = servidor({ mexer: (n) => ({ impressao: 'x' + n }) })
    await expect(rodar(s).p).rejects.toThrow('Os dados mudaram enquanto o arquivo era preparado. Nada foi baixado. Tente de novo.')
    expect(s.fases()).toEqual(['solicitada', 'falhou'])
  })
  it('a conclusão que não chega é repetida com a mesma operação; sem ela, nada é entregue', async () => {
    let falhas = 1
    const s = servidor({ total: 1, falhar: (n, a) => (a.p_fase === 'concluida' && falhas-- > 0 ? 'rede' : null) })
    const ok = rodar(s)
    await ok.p
    expect(s.fases()).toEqual(['solicitada', 'concluida', 'concluida'])
    expect(ok.entregar).toHaveBeenCalledTimes(1)
    const t = servidor({ total: 1, falhar: (n, a) => (a.p_fase === 'concluida' ? 'rede' : null) })
    const ruim = rodar(t)
    // o servidor pode ter gravado a conclusão: a mensagem não diz que falhou nem que deu certo
    await expect(ruim.p).rejects.toMatchObject({ codigo: 'conclusao_incerta', message: expect.stringMatching(/não foi baixado.*pode aparecer como concluída/) })
    expect(ruim.entregar).not.toHaveBeenCalled()
    expect(t.fases().at(-1)).toBe('falhou')
  })
  it('troca de conta no meio: para, não entrega e não registra nada em nome da conta nova', async () => {
    const s = servidor({ falhar: (n, a) => { if (a.p_pagina === 2) desmontarTudo(); return null } })
    const { entregar, p } = rodar(s)
    await expect(p).rejects.toMatchObject({ codigo: 'abortado' })
    expect(s.fases()).toEqual(['solicitada'])
    expect(entregar).not.toHaveBeenCalled()
  })
  it.each([1, 2])('fechar o diálogo durante a conclusão (tentativa %i) não cancela mais: conclui e entrega', async (vez) => {
    const c = new AbortController()
    let n = 0
    const s = servidor({ total: 1, falhar: (_, a, o) => {
      if (a.p_fase !== 'concluida') return null
      if (++n === vez) c.abort()
      if (o.sinal.aborted) return 'abortado'
      return n < vez ? 'rede' : null
    } })
    const { entregar, p } = rodar(s, undefined, { sinal: c.signal })
    expect(await p).toEqual({ linhas: 1 })
    expect(s.fases()).not.toContain('falhou')
    expect(entregar).toHaveBeenCalledTimes(1)
  })
  it('fechou na conclusão e ela falhou: o erro é o verdadeiro, não "cancelada"', async () => {
    const c = new AbortController()
    const s = servidor({ total: 1, falhar: (_, a) => { if (a.p_fase !== 'concluida') return null; c.abort(); return 'rede' } })
    await expect(rodar(s, undefined, { sinal: c.signal }).p).rejects.toMatchObject({ codigo: 'conclusao_incerta' })
  })
  it('troca de conta durante a conclusão: não entrega nem registra mais nada', async () => {
    const s = servidor({ total: 1, falhar: (_, a) => { if (a.p_fase === 'concluida') desmontarTudo(); return null } })
    const { entregar, p } = rodar(s)
    await expect(p).rejects.toMatchObject({ codigo: 'abortado' })
    expect(s.fases()).toEqual(['solicitada', 'concluida'])
    expect(entregar).not.toHaveBeenCalled()
  })
  it('quem fecha o diálogo cancela: registra falhou e não entrega', async () => {
    const c = new AbortController()
    const s = servidor({ falhar: (n, a) => { if (a.p_pagina === 2) c.abort(); return null } })
    const { entregar, p } = rodar(s, undefined, { sinal: c.signal })
    await expect(p).rejects.toMatchObject({ codigo: 'abortado' })
    expect(s.fases()).toEqual(['solicitada', 'falhou'])
    expect(entregar).not.toHaveBeenCalled()
  })
})

describe('baixarCSV e a URL blob:', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
  const preparar = () => {
    vi.useFakeTimers()
    const link = { click: vi.fn() }
    vi.stubGlobal('document', { createElement: () => link })
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x')
    const revogar = vi.fn()
    configurarDesmontagem({ esvaziar: () => {}, esvaziarShell: () => {}, fecharDialogos: () => {}, revogar })
    return { link, revogar }
  }
  it('revogada em 30 s', () => {
    const { link, revogar } = preparar()
    baixarCSV([['a']], 'x.csv')
    expect(link).toMatchObject({ href: 'blob:x', download: 'x.csv' })
    expect(link.click).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(29999)
    expect(revogar).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(revogar).toHaveBeenCalledExactlyOnceWith('blob:x')
  })
  it('troca de conta: revogada na hora, uma vez só', () => {
    const { revogar } = preparar()
    baixarCSV([['a']], 'x.csv')
    desmontarTudo()
    expect(revogar).toHaveBeenCalledExactlyOnceWith('blob:x')
    vi.advanceTimersByTime(30000)
    expect(revogar).toHaveBeenCalledTimes(1)
  })
})

describe('diretório da Comunidade', () => {
  const colunas = [{ chave: 'conta', rotulo: 'Conta', tipo: 'texto' }, { chave: 'apelido', rotulo: 'Apelido', tipo: 'texto' }, { chave: 'emblemas', rotulo: 'Emblemas', tipo: 'inteiro' }, { chave: 'situacao', rotulo: 'Situação', tipo: 'situacao_conta' }]
  const linhas = [{ conta: 'abc', apelido: '=ana', emblemas: null, situacao: 'em_observacao' }, { conta: 'def', apelido: null, emblemas: 0, situacao: 'banida' }]
  const NOTA = 'Relatos, consertos e apoios dos últimos 365 dias, incluindo relatos ocultos, ações em ocorrências recusadas e confirmações anuladas. Emblemas contam desde o cadastro, e penalidades são de qualquer data, incluindo as encerradas e as revertidas.'
  const base = { area: 'comunidade', tipo: 'diretorio', recorte: { ...RECORTE, de: '2025-12-23' }, filtros: { busca: 'ana', bairro: 7, situacao: 'em_observacao' }, nomeBairro: 'Vila Rio', colunas, linhas }
  it('situação da conta com o rótulo da tela, apelido que parece fórmula neutralizado e banida sem número de emblemas', () => {
    const { texto, nome } = montarArquivo({ ...base, formato: 'csv' })
    expect(texto.split('\r\n').slice(1)).toEqual(['"abc";"\'=ana";"";"Em observação"', '"def";"";"0";"Banida"'])
    expect(nome).toBe('juntos-comunidade-diretorio-2025-12-23_2026-12-22.csv')
  })
  it('sem o nome do bairro, o JSON leva o número dele num campo que diz que é número', () => {
    const j = JSON.parse(montarArquivo({ ...base, nomeBairro: null, formato: 'json' }).texto)
    expect(Object.keys(j)).toEqual(['bairro_id', 'situacao', 'busca', 'nota', 'tela', 'dados'])
    expect(j.bairro_id).toBe(7)
    const sem = JSON.parse(montarArquivo({ ...base, filtros: { ...base.filtros, bairro: null }, nomeBairro: null, formato: 'json' }).texto)
    expect(sem.bairro).toBe(null)
    expect(sem).not.toHaveProperty('bairro_id')
  })
  it('a nota das contagens não vira linha no CSV, nem vai ao arquivo das outras áreas', () => {
    expect(montarArquivo({ ...base, formato: 'csv' }).texto).not.toContain('365 dias')
    expect(JSON.parse(montarArquivo({ ...base, area: 'geral', tipo: 'c', formato: 'json' }).texto)).not.toHaveProperty('nota')
  })
  it('o JSON diz os filtros da tela, e não os do recorte das outras', () => {
    const j = JSON.parse(montarArquivo({ ...base, formato: 'json' }).texto)
    expect(Object.keys(j)).toEqual(['bairro', 'situacao', 'busca', 'nota', 'tela', 'dados'])
    expect(j.nota).toBe(NOTA)
    expect(j).toMatchObject({ bairro: 'Vila Rio', situacao: 'Em observação', busca: 'ana', tela: 'comunidade' })
    expect(j.dados[1]).toEqual({ Conta: 'def', Apelido: null, Emblemas: 0, 'Situação': 'Banida' })
  })
  it('um conteúdo só, com a letra Exportar, sem precisar da lista', () => {
    const can = (l) => (a, x) => a === 'comunidade' && l.includes(x)
    expect(tiposPermitidos('comunidade', can('rx')).map(([t]) => t)).toEqual(['diretorio'])
    expect(tiposPermitidos('comunidade', can('r'))).toEqual([])
    expect(tiposPermitidos('geral', () => true).map(([t]) => t)).not.toContain('diretorio')
  })
})

describe('o que a pessoa pode exportar', () => {
  const can = (letras) => (area, l) => (letras[area] ?? '').includes(l)
  it('sem X, nada; sem lista R, sem o detalhado', () => {
    expect(tiposPermitidos('geral', can({ geral: 'r', lista: 'r' }))).toEqual([])
    expect(tiposPermitidos('geral', can({ geral: 'rx' })).map(([t]) => t)).toEqual(['matrix', 'd', 'c', 'b'])
    expect(tiposPermitidos('mapa', can({ mapa: 'rx', lista: 'r' })).map(([t]) => t)).toEqual(['all', 'matrix', 'd', 'c', 'b'])
    expect(tiposPermitidos('lista', can({ lista: 'rx' })).map(([t]) => t)).toEqual(['all', 'matrix', 'd', 'c', 'b'])
    expect(tiposPermitidos('lista', can({ lista: 'rw' }))).toEqual([])
  })
  it('cada código das RPCs do lote 03 tem texto próprio', () => {
    for (const c of ['periodo_invalido', 'tipo_invalido', 'exportacao_nao_registrada', 'operacao_reutilizada', 'operacao_obrigatoria', 'parametros_invalidos', 'nao_encontrado', 'recorte_mudou']) {
      expect(mensagemDe(c), c).not.toBe(mensagemDe('desconhecido'))
    }
  })
})

describe('Estatísticas', () => {
  const can = (letras) => (area, l) => (letras[area] ?? '').includes(l)
  const COMUNS = [
    { chave: 'indicador', rotulo: 'Indicador', tipo: 'indicador' }, { chave: 'de', rotulo: 'De', tipo: 'data' }, { chave: 'valor', rotulo: 'Valor', tipo: 'decimal' },
    { chave: 'referencia_de', rotulo: 'Referência de', tipo: 'data' }, { chave: 'valor_referencia', rotulo: 'Valor de referência', tipo: 'decimal' }, { chave: 'variacao', rotulo: 'Variação', tipo: 'variacao' },
  ]
  const GRUPO = [{ chave: 'grupo', rotulo: 'Grupo', tipo: 'texto' }, { chave: 'nome', rotulo: 'Nome', tipo: 'nome_do_grupo' }]
  const base = { area: 'estatisticas', tipo: 'insight', recorte: { ...RECORTE, situacao: null }, nomeBairro: 'Centro', filtros: {}, referencia: { de: '2026-10-24', ate: '2026-11-22' } }
  const dado = (indicador, valor, valor_referencia, variacao, extra = {}) => ({ indicador, de: '2026-11-23', valor, referencia_de: '2026-10-24', valor_referencia, variacao, ...extra })
  const linhasDe = (o) => montarArquivo({ ...base, formato: 'csv', ...o }).texto.split('\r\n').slice(1)

  it('pontos e o detalhado pedem também a lista; os outros, só a letra Exportar', () => {
    expect(tiposPermitidos('estatisticas', can({ estatisticas: 'rx' })).map(([t]) => t)).toEqual(['insight', 'insight-groups', 'insight-days', 'insight-hours'])
    expect(tiposPermitidos('estatisticas', can({ estatisticas: 'rx', lista: 'r' })).map(([t]) => t)).toEqual(['insight-points', 'insight', 'insight-groups', 'insight-days', 'insight-hours', 'all'])
    expect(tiposPermitidos('estatisticas', can({ estatisticas: 'r', lista: 'rx' }))).toEqual([])
  })
  it('a variação sai com a unidade e sem o apóstrofo; sem comparação é dita', () => {
    expect(linhasDe({ colunas: COMUNS, linhas: [dado('recebidos', 1205, 921, 30.8), dado('taxa', 40.1, 51.3, -11.2), dado('mediana_dias', 4, 5, -1), dado('expirados', 0, 0, null)] })).toEqual([
      '"Ocorrências recebidas";"2026-11-23";"1205";"2026-10-24";"921";"+30,8%"',
      '"Taxa de resolução";"2026-11-23";"40,1";"2026-10-24";"51,3";"-11,2 p.p."',
      '"Tempo mediano";"2026-11-23";"4";"2026-10-24";"5";"-1 d"',
      '"Expiradas";"2026-11-23";"0";"2026-10-24";"0";"Sem comparação"',
    ])
  })
  it('só a variação inteira escapa do apóstrofo', () => {
    for (const t of ['+30,8%+1', '-1 d+cmd', '+1', '-A1%', '+30%\n=1']) expect(textoCSV([[t]]), t).toContain(`"'`)
  })
  it('bairro nulo é "Sem bairro", categoria leva o rótulo, e um bairro com nome de código continua sendo bairro', () => {
    const linhas = [['Bairro', null], ['Bairro', 'buraco'], ['Categoria', 'buraco']].map(([grupo, nome]) => dado('recebidos', 1, 1, 0, { grupo, nome }))
    expect(linhasDe({ tipo: 'insight-groups', colunas: [...GRUPO, ...COMUNS], linhas }).map((l) => l.split(';').slice(0, 2).join(';'))).toEqual(['"Bairro";"Sem bairro"', '"Bairro";"buraco"', '"Categoria";"Buraco na via"'])
  })
  it('pares: os dois bairros podem faltar', () => {
    const colunas = [{ chave: 'bairro_anterior', rotulo: 'Bairro anterior', tipo: 'texto' }, { chave: 'bairro_novo', rotulo: 'Novo bairro', tipo: 'texto' }, { chave: 'dentro', rotulo: 'Dentro do raio', tipo: 'booleano' }]
    expect(linhasDe({ tipo: 'insight-points', colunas, linhas: [{ bairro_anterior: null, bairro_novo: null, dentro: false }] })).toEqual(['"Sem bairro";"Sem bairro";"Não"'])
  })
  it('o JSON diz a referência, também quando não há', () => {
    const j = (referencia) => JSON.parse(montarArquivo({ ...base, referencia, formato: 'json', colunas: COMUNS, linhas: [dado('recebidos', 1, 1, 0)] }).texto)
    expect(j(base.referencia)).toMatchObject({ tela: 'estatisticas', referencia: { de: '2026-10-24', ate: '2026-11-22' } })
    expect(j(null).referencia).toBe(null)
    expect(JSON.parse(montarArquivo({ ...base, area: 'geral', formato: 'json', colunas: COLUNAS, linhas: [] }).texto)).not.toHaveProperty('referencia')
  })
})

describe('arquivos da Moderação e das Penalidades', () => {
  const PENALIDADES = [{ chave: 'apelido', rotulo: 'Apelido', tipo: 'texto' }, { chave: 'motivo', rotulo: 'Motivo', tipo: 'texto' }, { chave: 'termina_em', rotulo: 'Fim previsto', tipo: 'prazo' }, { chave: 'revertida_em', rotulo: 'Revertida em', tipo: 'datahora' }]
  const pena = (extra) => ({ apelido: 'Caio', motivo: '=1+1 repetição', termina_em: null, revertida_em: null, ...extra })
  const base = { area: 'penalidades', tipo: 'penalidades', formato: 'csv', recorte: null, filtros: { aba: 'ativas', ordem: 'recentes', busca: 'ana' }, colunas: PENALIDADES, linhas: [pena(), pena({ termina_em: '2026-12-29T13:00:00Z' })] }
  it('prazo nulo é "Sem prazo"; a data da reversão que não houve fica em branco; motivo que parece fórmula é neutralizado', () => {
    expect(montarArquivo(base).texto.split('\r\n').slice(1)).toEqual([`"Caio";"'=1+1 repetição";"Sem prazo";""`, `"Caio";"'=1+1 repetição";"2026-12-29 10:00";""`])
  })
  it('motivo que parece uma variação das Estatísticas também é neutralizado: só a coluna da variação escapa', () => {
    expect(montarArquivo({ ...base, linhas: [pena({ apelido: '+30,9%', motivo: '-1 d' })] }).texto.split('\r\n')[1]).toBe(`"'+30,9%";"'-1 d";"Sem prazo";""`)
  })
  it('a fila pede a letra Exportar e a lista; as penalidades, só a letra', () => {
    const can = (letras) => (area, l) => (letras[area] ?? '').includes(l)
    expect(tiposPermitidos('moderacao', can({ moderacao: 'rx', lista: 'r' })).map(([t]) => t)).toEqual(['fila'])
    for (const letras of [{ moderacao: 'rx' }, { moderacao: 'rw', lista: 'rwx' }, { penalidades: 'rx', lista: 'r' }]) expect(tiposPermitidos('moderacao', can(letras))).toEqual([])
    expect(tiposPermitidos('penalidades', can({ penalidades: 'rx' })).map(([t]) => t)).toEqual(['penalidades'])
    expect(tiposPermitidos('penalidades', can({ penalidades: 'rw', moderacao: 'rx', lista: 'rx' }))).toEqual([])
  })
  it('sem período, o nome e o cabeçalho não inventam um', () => {
    expect(montarArquivo(base).nome).toBe('juntos-penalidades-penalidades.csv')
    const j = JSON.parse(montarArquivo({ ...base, formato: 'json' }).texto)
    expect(Object.keys(j)).toEqual(['aba', 'busca', 'tela', 'dados'])
  })
  it('na fila, só o histórico tem período', () => {
    const fila = (filtros, recorte) => montarArquivo({ area: 'moderacao', tipo: 'fila', formato: 'json', recorte, filtros, nomeBairro: 'Centro', colunas: [], linhas: [] })
    const pendentes = fila({ aba: 'pendentes', tipo: null, bairro: 3, categoria: 'buraco', busca: null }, null)
    expect(JSON.parse(pendentes.texto)).toEqual({ aba: 'pendentes', tipo: null, bairro: 'Centro', categoria: 'Buraco na via', busca: null, tela: 'moderacao', dados: [] })
    expect(pendentes.nome).toBe('juntos-moderacao-fila.json')
    const historico = fila({ aba: 'historico', tipo: null, bairro: null, categoria: null, busca: null }, { de: '2026-12-01', ate: '2026-12-22' })
    expect(JSON.parse(historico.texto)).toMatchObject({ de: '2026-12-01', ate: '2026-12-22', aba: 'historico' })
    expect(historico.nome).toBe('juntos-moderacao-fila-2026-12-01_2026-12-22.json')
  })
})

describe('o bairro que o cabeçalho diz', () => {
  it('é o dos filtros do arquivo, também quando o recorte só tem o período; sem filtros próprios, o do recorte', () => {
    const periodo = { de: '2026-12-01', ate: '2026-12-22' }
    expect(bairroDoArquivo('moderacao', periodo, { ...periodo, aba: 'historico', bairro: 7 })).toBe(7)
    expect(bairroDoArquivo('moderacao', null, { aba: 'pendentes', bairro: 7 })).toBe(7)
    expect(bairroDoArquivo('comunidade', { ...periodo, bairro: 7 }, { bairro: 7 })).toBe(7)
    expect(bairroDoArquivo('penalidades', null, { aba: 'ativas' })).toBe(null)
    for (const area of ['geral', 'mapa', 'estatisticas', 'lista']) expect(bairroDoArquivo(area, RECORTE, undefined), area).toBe(3)
  })
  it('em toda área, sem o nome o número sai num campo que diz que é número', () => {
    for (const [area, recorte, filtros] of [['moderacao', null, { aba: 'pendentes', bairro: 7 }], ['geral', { ...RECORTE, bairro: 7 }, {}], ['lista', { ...RECORTE, bairro: 7 }, {}], ['estatisticas', { ...RECORTE, bairro: 7 }, {}]]) {
      const ler = (nomeBairro) => JSON.parse(montarArquivo({ area, tipo: 'x', formato: 'json', recorte, filtros, nomeBairro, colunas: [], linhas: [] }).texto)
      expect([ler(null).bairro_id, 'bairro' in ler(null)], area).toEqual([7, false])
      expect([ler('Centro').bairro, 'bairro_id' in ler('Centro')], area).toEqual(['Centro', false])
    }
  })
})

describe('o que os relatórios usam', () => {
  it('comRastro: registra as três fases com a mesma operação e entrega o que preparar devolveu', async () => {
    const s = servidor()
    const entregar = vi.fn()
    const preparar = vi.fn(async ({ operacao, sinal }) => { expect(sinal.aborted).toBe(false); return { linhas: 7, arquivo: operacao } })
    await comRastro({ dados: s.dados, area: 'relatorios', tipo: 'relatorio', formato: 'pdf', filtros: { de: 'x' }, preparar, entregar })
    expect(s.chamadas.map(([, f, a]) => [f, a.p_area, a.p_tipo, a.p_formato, a.p_filtros, a.p_linhas])).toEqual([['solicitada', 'relatorios', 'relatorio', 'pdf', { de: 'x' }, null], ['concluida', 'relatorios', 'relatorio', 'pdf', { de: 'x' }, 7]])
    expect(entregar).toHaveBeenCalledExactlyOnceWith(s.chamadas[0][2].p_operacao)
  })
})
