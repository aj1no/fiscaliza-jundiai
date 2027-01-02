// Exportação em CSV e JSON (kit: exportDialog, dash.js:397-411), sempre do servidor e com rastro:
// admin_exportacao_registrar('solicitada'), todas as páginas de admin_exportar, 'concluida' e só então o
// arquivo; qualquer erro registra 'falhou' e não entrega nada. Cada página traz `impressao` e `colunas`: se
// uma delas mudar em relação à página 1, tudo é descartado e a leitura recomeça, até o limite de tentativas.
import { no } from '../dom.js'
import { frasePeriodos, indicador, textoDaVariacao } from './comparacao.js'
import { ErroPainel, PERDA_DE_ACESSO } from './erros.js'
import { SEM_BAIRRO, contagem, dataDoDia, dataHoraCurta, numero, rotuloCategoria, rotuloSituacao, rotuloSituacaoConta } from './formato.js'
import { paraServidor } from './filtros.js'
import { TELAS, tituloDe } from './rotas.js'
import { liberarUrl, registrarUrl, sinalGlobal } from './sessao.js'
import { abrirDialogo } from './dialogo.js'
import { icone } from './icones.js'

const TAMANHO = 1000
// As Ocorrências detalhadas da lista vêm em páginas maiores: cada página confere o recorte inteiro (o servidor aceita até 10.000).
const TAMANHO_DA_LISTA = 10000
const TENTATIVAS = 4
const VIDA_DA_URL_MS = 30000

// Os tipos de app.exportacoes_permitidas. `all` e `insight-points` são uma linha por ocorrência, e a `fila` leva protocolos: exigem também lista R.
const TIPOS = [['all', 'Ocorrências detalhadas'], ['matrix', 'Bairros por categoria'], ['d', 'Evolução diária'], ['c', 'Resumo por categoria'], ['b', 'Resumo por bairro']]
const DAS_ESTATISTICAS = [['insight-points', 'Pares e prazos'], ['insight', 'Comparação de indicadores'], ['insight-groups', 'Bairros e categorias'], ['insight-days', 'Evolução do indicador'], ['insight-hours', 'Dias e horários'], ['all', 'Ocorrências detalhadas']]
const TIPOS_DA_AREA = { geral: TIPOS, mapa: TIPOS, lista: TIPOS, comunidade: [['diretorio', 'Diretório de participantes']], moderacao: [['fila', 'Fila de revisão']], penalidades: [['penalidades', 'Penalidades']], estatisticas: DAS_ESTATISTICAS }
// Os do relatório não se escolhem num diálogo. O relatório em si já tem o nome da tela; ocorrencias é a planilha que o Excel leva a mais.
const DOS_RELATORIOS = [['ocorrencias', 'Ocorrências']]
const FORMATOS = { csv: 'CSV', json: 'JSON', pdf: 'PDF', xlsx: 'Excel' }
// O que o servidor grava de uma exportação (área, tipo e formato), com os nomes do painel. Um código sem nome fica de fora.
export function nomeDaExportacao(area, tipo, formato) {
  const conteudo = (area === 'relatorios' ? DOS_RELATORIOS : TIPOS_DA_AREA[area] ?? []).find(([t]) => t === tipo)?.[1]
  return [TELAS.includes(area) ? tituloDe(area) : null, conteudo, Object.hasOwn(FORMATOS, formato) ? FORMATOS[formato] : null].filter(Boolean).join(' · ')
}
const DETALHADOS = ['all', 'insight-points', 'fila']
export const tiposPermitidos = (area, can) =>
  (TIPOS_DA_AREA[area] && can(area, 'x') ? TIPOS_DA_AREA[area].filter(([t]) => !DETALHADOS.includes(t) || can('lista', 'r')) : [])

// ===== arquivo =====
// Texto que uma planilha leria como fórmula ganha um apóstrofo. Número (typeof number) não é texto: sai com
// vírgula decimal, também o negativo das coordenadas. A variação das Estatísticas ("+30,9%", "-1 d") começa por sinal e não é
// fórmula: só ela, inteira, e na coluna dela, fica sem o apóstrofo.
const VARIACAO = /^[+-][\d.]+(,\d+)?(%| p\.p\.| d)$/
const semFormula = (t) => (/^[=+\-@\t\r]/.test(t) ? "'" + t : t)
const celula = (v, variacao) => {
  if (typeof v === 'number') return String(v).replace('.', ',')
  const t = v == null ? '' : String(v)
  return variacao && VARIACAO.test(t) ? t : semFormula(t)
}
// variacoes: as posições das colunas de variação.
export const textoCSV = (linhas, variacoes = []) =>
  '\ufeff' + linhas.map((l) => l.map((v, i) => '"' + celula(v, variacoes.includes(i)).replaceAll('"', '""') + '"').join(';')).join('\r\n')

// conteudo: texto ou bytes.
export function baixar(conteudo, nome, tipo) {
  const url = registrarUrl(URL.createObjectURL(new Blob([conteudo], { type: tipo })))
  const a = document.createElement('a')
  a.href = url
  a.download = nome
  a.click()
  setTimeout(() => liberarUrl(url), VIDA_DA_URL_MS)
}
const MIME = { csv: 'text/csv;charset=utf-8', json: 'application/json' }
export const baixarCSV = (linhas, nome) => baixar(textoCSV(linhas), nome, MIME.csv)

// Sem período (recorte nulo: as Penalidades e a fila pendente), o nome não inventa um.
export const nomeDoArquivo = (tela, tipo, recorte, formato) => `juntos-${tela}-${tipo}${recorte ? `-${recorte.de}_${recorte.ate}` : ''}.${formato}`

const BAIRROS = ['bairro', 'bairro_anterior', 'bairro_novo']
export function valorDe(coluna, linha) {
  const v = linha[coluna.chave]
  if (coluna.tipo === 'variacao') return textoDaVariacao(linha.indicador, v)
  if (v == null && (BAIRROS.includes(coluna.chave) || coluna.tipo === 'nome_do_grupo')) return SEM_BAIRRO
  if (v == null) return coluna.tipo === 'prazo' ? 'Sem prazo' : null
  switch (coluna.tipo) {
    case 'categoria': return rotuloCategoria(v)
    case 'situacao': return rotuloSituacao(v)
    case 'situacao_conta': return rotuloSituacaoConta(v)
    case 'booleano': return v ? 'Sim' : 'Não'
    case 'prazo':
    case 'datahora': return dataHoraCurta(v)
    case 'indicador': return indicador(v)?.nome ?? v
    case 'nome_do_grupo': return linha.grupo === 'Categoria' ? rotuloCategoria(v) : v
    default: return v
  }
}

// Os filtros que só a lista tem (telas/lista.js), no cabeçalho do JSON.
export const EXIBICOES = { acompanhadas: 'Acompanhando', sinalizadas: 'Sinalizadas para revisão', com_foto: 'Com foto' }
const soDaLista = ({ busca, dias_sem_resolucao, exibir }) => ({ busca, dias_sem_resolucao, exibir: EXIBICOES[exibir] ?? null })

// O diretório tem filtros próprios e nenhum período escolhido: a nota diz de quando é cada contagem, no diálogo e no JSON.
const NOTA_DO_DIRETORIO = 'Relatos, consertos e apoios dos últimos 365 dias, incluindo relatos ocultos, ações em ocorrências recusadas e confirmações anuladas. Emblemas contam desde o cadastro, e penalidades são de qualquer data, incluindo as encerradas e as revertidas.'
// A fila e as Penalidades dizem a aba; só o histórico da fila tem período.
function daModeracao(area, recorte, { aba, tipo, categoria, busca }, bairro) {
  if (area === 'penalidades') return { aba, busca }
  return { ...(recorte ? { de: recorte.de, ate: recorte.ate } : {}), aba, tipo, ...bairro, categoria: categoria == null ? null : rotuloCategoria(categoria), busca }
}
const DA_MODERACAO = ['moderacao', 'penalidades']
// O bairro escolhido. A Comunidade e a Moderação têm filtros próprios, e o recorte delas é nulo ou só o período.
export const bairroDoArquivo = (area, recorte, filtros) => (area === 'comunidade' || DA_MODERACAO.includes(area) ? filtros : recorte).bairro ?? null
// bairro: { bairro: nome ou nulo } ou, sem o nome, { bairro_id }.
const doRecorte = (area, recorte, filtros, bairro, referencia) => (DA_MODERACAO.includes(area) ? daModeracao(area, recorte, filtros, bairro) : area === 'comunidade'
  ? { ...bairro, situacao: filtros.situacao == null ? null : rotuloSituacaoConta(filtros.situacao), busca: filtros.busca, nota: NOTA_DO_DIRETORIO }
  : {
    de: recorte.de,
    ate: recorte.ate,
    ...bairro,
    categoria: recorte.categoria == null ? null : rotuloCategoria(recorte.categoria),
    situacao: recorte.situacao == null ? null : rotuloSituacao(recorte.situacao),
    ...(area === 'lista' ? soDaLista(filtros) : {}),
    ...(area === 'estatisticas' ? { referencia: referencia ?? null } : {}),
  })

// referencia: { de, ate } ou nulo, só nas Estatísticas.
export function montarArquivo({ area, tipo, formato, recorte, filtros, nomeBairro, referencia, colunas, linhas }) {
  const cabecalho = colunas.map((c) => (c.catalogo === 'categoria' ? rotuloCategoria(c.rotulo) : c.rotulo))
  const corpo = linhas.map((l) => colunas.map((c) => valorDe(c, l)))
  // A tabela da tela tem a linha de totais; o servidor manda só os bairros.
  if (tipo === 'matrix' && corpo.length) corpo.push(colunas.map((c, i) => (i ? linhas.reduce((n, l) => n + l[c.chave], 0) : 'Total')))
  const id = bairroDoArquivo(area, recorte, filtros)
  // Sem o nome do bairro, o número dele, num campo que diz que é número.
  const bairro = id != null && nomeBairro == null ? { bairro_id: id } : { bairro: id == null ? null : nomeBairro }
  const texto = formato === 'csv' ? textoCSV([cabecalho, ...corpo], colunas.flatMap((c, i) => (c.tipo === 'variacao' ? [i] : []))) : JSON.stringify({
    ...doRecorte(area, recorte, filtros, bairro, referencia),
    tela: area,
    dados: corpo.map((l) => Object.fromEntries(cabecalho.map((h, i) => [h, l[i]]))),
  }, null, 2)
  return { texto, nome: nomeDoArquivo(area, tipo, recorte, formato), mime: MIME[formato] }
}

// ===== leitura =====
const conferirSinal = (sinal) => { if (sinal?.aborted) throw new ErroPainel('abortado') }

export async function juntarPaginas({ dados, operacao, area, tipo, sinal, aoAvancar = () => {}, tamanho = area === 'lista' && tipo === 'all' ? TAMANHO_DA_LISTA : TAMANHO, tentativas = TENTATIVAS }) {
  const pagina = async (n) => {
    const r = await dados.rpc('admin_exportar', { p_operacao: operacao, p_area: area, p_tipo: tipo, p_pagina: n, p_tamanho: tamanho }, { sinal })
    conferirSinal(sinal)
    return r
  }
  for (let t = 0; t < tentativas; t++) {
    const primeira = await pagina(1)
    const colunas = JSON.stringify(primeira.colunas)
    const linhas = [...primeira.linhas]
    aoAvancar(linhas.length, primeira.total)
    let inteira = true
    for (let n = 2; n <= primeira.paginas; n++) {
      const r = await pagina(n)
      if (r.impressao !== primeira.impressao || JSON.stringify(r.colunas) !== colunas) { inteira = false; break }
      for (const l of r.linhas) linhas.push(l)
      aoAvancar(linhas.length, primeira.total)
    }
    if (inteira && linhas.length === primeira.total) return { colunas: primeira.colunas, linhas }
  }
  throw new ErroPainel('recorte_mudou')
}

// As três fases de admin_exportacao_registrar sob uma operação só. preparar({ operacao, sinal }) → { linhas, arquivo }: lê e monta tudo;
// o arquivo só é entregue depois de a conclusão ser gravada. Qualquer erro registra 'falhou' e nada sai.
export async function comRastro({ dados, area, tipo, formato, filtros, sinal, preparar, entregar }) {
  const operacao = crypto.randomUUID()
  // A sessão de quem pediu. Se ela acabar no meio (troca de conta), nem 'falhou' é registrado: a chamada já
  // sairia em nome de outra pessoa.
  const daSessao = sinalGlobal()
  const todos = sinal ? AbortSignal.any([daSessao, sinal]) : daSessao
  const registrar = (fase, linhas, s) => dados.rpc('admin_exportacao_registrar', {
    p_operacao: operacao, p_area: area, p_tipo: tipo, p_formato: formato, p_filtros: filtros, p_fase: fase, p_linhas: linhas,
  }, { sinal: s })
  let vale = todos // o que ainda cancela
  try {
    await registrar('solicitada', null, todos)
    conferirSinal(todos)
    const { linhas, arquivo } = await preparar({ operacao, sinal: todos })
    conferirSinal(todos)
    // Daqui em diante o servidor pode já ter gravado a conclusão: fechar o diálogo não cancela mais, só a troca
    // de conta. Repetir a mesma fase com a mesma operação não duplica: uma queda de rede ganha outra chance.
    vale = daSessao
    try {
      await registrar('concluida', linhas, vale)
    } catch (e) {
      conferirSinal(vale)
      if (e.codigo !== 'rede') throw e
      await registrar('concluida', linhas, vale).catch((e2) => { throw e2.codigo === 'rede' ? new ErroPainel('conclusao_incerta') : e2 })
    }
    conferirSinal(vale)
    entregar(arquivo)
    return { linhas }
  } catch (e) {
    if (!daSessao.aborted) await registrar('falhou', null, daSessao).catch(() => {})
    conferirSinal(PERDA_DE_ACESSO.has(e.codigo) ? null : vale)
    throw e
  }
}

export const exportar = ({ dados, area, tipo, formato, recorte, filtros = paraServidor(recorte), nomeBairro, referencia, sinal, aoAvancar, entregar = (a) => baixar(a.texto, a.nome, a.mime) }) => comRastro({
  dados, area, tipo, formato, filtros, sinal, entregar,
  async preparar({ operacao, sinal: s }) {
    const { colunas, linhas } = await juntarPaginas({ dados, operacao, area, tipo, sinal: s, aoAvancar })
    return { linhas: linhas.length, arquivo: montarArquivo({ area, tipo, formato, recorte, filtros, nomeBairro, referencia, colunas, linhas }) }
  },
})

// ===== diálogo =====
// As duas frases do diálogo: o que o arquivo leva e o que ele tem ou não de cada conta. total: nulo enquanto não se sabe. Na Moderação,
// só o histórico tem recorte (o período). As Estatísticas escrevem a primeira frase conforme o conteúdo escolhido.
const SEM_CONTATO = 'Inclui apelido e número da conta, sem e-mail nem telefone.'
const DIZERES = {
  comum({ area, total, recorte, dia }) {
    const datas = dia ? `registrada em ${dataDoDia(dia)}, fora do período escolhido` : `de ${dataDoDia(recorte.de)} a ${dataDoDia(recorte.ate)}`
    const oQue = dia && !total ? `Nenhuma ocorrência nesta aba. A do protocolo foi ${datas}` : `${total == null ? 'Ocorrências' : contagem(total, 'ocorrência', 'ocorrências')} ${datas}`
    return [`${oQue}. Todos os filtros ativos serão aplicados, incluindo os registros das outras páginas.`, `Sem dados de conta dos moradores. ${area === 'lista' ? 'Recusadas e expiradas entram conforme a aba.' : 'Recusadas não entram.'}`]
  },
  comunidade: ({ total }) => [`${total == null ? 'Perfis' : contagem(total, 'perfil', 'perfis')} de todas as páginas do filtro atual. Inclui contagens de participação e situação da conta.`, SEM_CONTATO],
  moderacao: ({ total, recorte }) => [`${recorte
    ? `${total == null ? 'Decisões' : contagem(total, 'decisão', 'decisões')} de ${dataDoDia(recorte.de)} a ${dataDoDia(recorte.ate)}`
    : `${total == null ? 'Pendências' : contagem(total, 'pendência', 'pendências')} de qualquer data`}. Todos os filtros ativos serão aplicados, incluindo os registros das outras páginas.`, SEM_CONTATO],
  penalidades: ({ total }) => [`${total == null ? 'Penalidades' : contagem(total, 'penalidade', 'penalidades')} do filtro atual, em todas as páginas. Inclui motivos e reversões.`, 'Inclui apelido, número da conta e os motivos escritos pela equipe.'],
}
const opcoes = (id, rotulo, itens, escolhida) => {
  const s = no('select')
  s.id = id
  for (const [v, t] of itens) { const o = no('option', null, t); o.value = v; s.append(o) }
  if (escolhida) s.value = escolhida
  const l = no('label', null, rotulo)
  l.append(s)
  return [l, s]
}

// total: ocorrências do recorte na tela (null enquanto não se sabe). tipo: o conteúdo já escolhido. filtros: o que
// vai ao servidor, quando não é só o recorte (a lista). dia: o do registro da ocorrência achada pelo protocolo fora
// do período; o diálogo e o arquivo dizem esse dia, que é o que o servidor usa. Das Estatísticas: referencia, o período com que
// ela compara; semTipos, os conteúdos que não são da aba à vista; aviso, o que o arquivo de pares tem de diferente da tela.
export function abrirExportacao({ area, tipo, dados, can, recorte: escolhido, filtros, nomeBairro, total, dia, referencia, semTipos = [], aviso, avisar }) {
  const tipos = tiposPermitidos(area, can).filter(([t]) => !semTipos.includes(t))
  if (!tipos.length) return
  const controle = new AbortController()
  const recorte = dia ? { ...escolhido, de: dia, ate: dia } : escolhido
  const [oQueLeva, oQueInclui] = (DIZERES[area] ?? DIZERES.comum)({ area, total, recorte, dia })
  // As ocorrências detalhadas são só as do período principal; os outros arquivos das Estatísticas levam a referência.
  const referenciaDo = (t) => (t === 'all' ? null : referencia)
  const daAnalise = (t) => {
    const ref = referenciaDo(t)
    return `${frasePeriodos(recorte.de, recorte.ate)}${ref ? ` · Referência de ${frasePeriodos(ref.de, ref.ate)}` : ''}. Os filtros de bairro e categoria serão mantidos.${aviso && t === 'insight-points' ? ' ' + aviso : ''}`
  }
  const p = no('p', null, oQueLeva)
  const [lTipo, sTipo] = opcoes('kind', 'Conteúdo', tipos, tipos.some(([t]) => t === tipo) ? tipo : null)
  if (area === 'estatisticas') {
    const dizer = () => { p.textContent = daAnalise(sTipo.value) }
    sTipo.addEventListener('change', dizer)
    dizer()
  }
  const [lFormato, sFormato] = opcoes('format', 'Formato', [['csv', 'CSV para Excel e Planilhas Google'], ['json', 'JSON para análise']])
  const nota = no('div', 'info')
  nota.append(icone('info'), no('span', null, `${oQueInclui} CSV em UTF-8 separado por ponto e vírgula.`))
  const erro = no('div', 'exp-erro')
  erro.setAttribute('role', 'alert')
  const salvar = no('button', 'primary')
  salvar.id = 'save'
  salvar.type = 'button'
  const texto = no('span', null, 'Baixar arquivo')
  salvar.append(icone('download'), texto)
  salvar.disabled = total === 0
  let gerando = false
  const { fechar } = abrirDialogo({ titulo: 'Exportar dados', corpo: [p, ...(area === 'comunidade' ? [no('p', null, NOTA_DO_DIRETORIO)] : []), ...(tipos.length > 1 ? [lTipo] : []), lFormato, nota, erro, salvar], aoFechar: () => controle.abort() })

  salvar.addEventListener('click', async () => {
    if (gerando) return
    gerando = true
    for (const c of [salvar, sTipo, sFormato]) c.disabled = true
    salvar.setAttribute('aria-busy', 'true')
    erro.textContent = ''
    texto.textContent = 'Preparando…'
    try {
      const r = await exportar({
        dados, area, tipo: sTipo.value, formato: sFormato.value, recorte, filtros, nomeBairro, referencia: referenciaDo(sTipo.value), sinal: controle.signal,
        aoAvancar: (n, de) => { texto.textContent = `Preparando… ${numero(n)} de ${numero(de)}` },
      })
      fechar()
      avisar(`Exportação preparada · ${contagem(r.linhas, 'linha', 'linhas')}`)
    } catch (e) {
      // O diálogo fechou no meio: a pessoa desistiu, ou o acesso acabou (e aí a recusa precisa ser dita).
      if (PERDA_DE_ACESSO.has(e.codigo)) avisar(e.message)
      else if (e.codigo === 'abortado') avisar('Exportação cancelada')
      else if (controle.signal.aborted) avisar(e.message)
      else erro.textContent = e.message
    } finally {
      gerando = false
      for (const c of [salvar, sTipo, sFormato]) c.disabled = false
      salvar.removeAttribute('aria-busy')
      texto.textContent = 'Baixar arquivo'
    }
  })
}
