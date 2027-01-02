// Tela K · Histórico de atividades (kit: historico.js, captura 32). Só o dono. Filtros (pessoa, tipo,
// período, busca), cabeçalhos por dia, paginação de 10 e o detalhe da atividade, tudo do servidor
// (admin_auditoria_listar e admin_auditoria_item). Uma aprovação ou recusa de ocorrência abre a ficha por cima,
// com a decisão no topo (captura 33). A própria leitura do histórico não é registrada; abrir a ficha é, pelo servidor.
import { no } from '../../dom.js'
import { icone } from '../icones.js'
import { modelo } from '../shell.js'
import { montarEstado } from '../estados.js'
import { mensagemDe } from '../erros.js'
import { dataHora, diaDe, dias, hora, iniciais, numero, rotuloDia, rotuloSituacao, somarDias } from '../formato.js'
import { paginaCerta } from '../pecas.js'
import { nomeDaExportacao } from '../exportar.js'
import { rotuloDe, tituloDe, TELAS } from '../rotas.js'
import { NOMES_PERFIS, descreverLetras, AREAS } from '../permissoes.js'
import { abrirFicha } from './ficha.js'

// Os 12 tipos da tela K (historico.js:10-23) e o fim de uma suspensão no prazo, pela ação gravada no servidor:
// rótulo do filtro, rótulo da linha, ícone e cor.
export const TIPOS = {
  aprovacao: ['Aprovações', 'Relato aprovado', 'check', 'mint'],
  recusa: ['Recusas', 'Relato recusado', 'x', 'rose'],
  decisao: ['Outras decisões', 'Status alterado', 'clipboard-check', 'blue'],
  suspensao: ['Suspensões', 'Conta suspensa', 'pause', 'amber'],
  banimento: ['Banimentos', 'Conta banida', 'ban', 'rose'],
  reversao: ['Reversões', 'Penalidade revertida', 'undo-2', 'blue'],
  expiracao: ['Fim no prazo', 'Suspensão encerrada', 'clock-3', 'gray'],
  configuracao: ['Configurações', 'Regras alteradas', 'sliders-horizontal', 'purple'],
  equipe: ['Equipe', 'Equipe atualizada', 'users-round', 'blue'],
  migracao_equipe: ['Equipe', 'Equipe migrada', 'users-round', 'blue'],
  nota: ['Notas', 'Nota registrada', 'notebook-pen', 'amber'],
  acompanhamento: ['Acompanhamentos', 'Acompanhamento alterado', 'bookmark', 'blue'],
  exportacao: ['Exportações', 'Exportação solicitada', 'download', 'mint'],
  consulta: ['Consultas', 'Consulta', 'eye', 'gray'],
}
const TAMANHO = 10
// Valores de app.admin_auditoria.fase que ganham etiqueta; tentativa e concluida não.
export const FASES = { solicitada: 'Solicitada', falhou: 'Falhou' }

// Como no kit, só a aprovação e a recusa abrem a ficha; o id é o que a auditoria gravou.
const decide = (e) => e.acao === 'aprovacao' || e.acao === 'recusa'
export const abreFicha = (e) => decide(e) && e.objeto_tipo === 'problema' && Boolean(e.objeto_id)

// As decisões com ficha dentro dos filtros, na ordem da lista: por onde Anterior e Próxima andam. Vem inteira do servidor
// (admin_auditoria_decisoes), uma vez por abertura. É um retrato: uma decisão nova no meio não desloca ninguém.
export function sequenciaDeDecisoes({ dados, filtros }) {
  const itemDe = (d) => (d ? { id: d.problema_id, protocolo: d.protocolo, auditoria: d.auditoria_id } : null)
  let lidas = null
  let ultimo = 0
  return {
    async lugar({ auditoria }, sinal) {
      lidas ??= await dados.rpc('admin_auditoria_decisoes', { p_filtros: filtros }, { sinal })
      const i = lidas.findIndex((d) => d.auditoria_id === auditoria)
      // Uma possível duplicata não é decisão: como no kit fora do filtro, Próxima volta para a decisão de onde veio.
      if (i < 0) return { anterior: itemDe(lidas[ultimo - 1]), proxima: itemDe(lidas[ultimo]), fora: true, rotulo: 'Fora do histórico' }
      ultimo = i
      return { anterior: itemDe(lidas[i - 1]), proxima: itemDe(lidas[i + 1]), fora: false, rotulo: `Ficha ${numero(i + 1)} de ${numero(lidas.length)}` }
    },
  }
}

export const quemDe = (e) => (e.ator == null ? 'Sistema' : e.ator_nome || 'Administrador anterior')
export const rotuloDaAtividade = (e) => e.rotulo || TIPOS[e.acao]?.[1] || 'Atividade'
export function alvoDe(e) {
  if (e.excluida) return 'Conta excluída'
  // O servidor grava os códigos no alvo ("lista · all · CSV"); o formato só está ali.
  if (e.objeto_tipo === 'exportacao') return nomeDaExportacao(e.area, e.objeto_id, e.alvo?.split(' · ').at(-1).toLowerCase()) || '—'
  if (e.alvo) return e.alvo
  if (e.protocolo_texto) return e.protocolo_texto
  if (e.area === 'equipe') return 'Administradores'
  if (e.area === 'auditoria') return 'Histórico de atividades'
  if (e.area && TELAS.includes(e.area)) return tituloDe(e.area)
  if (e.objeto_tipo === 'conta' && e.objeto_id) return 'Conta #' + e.objeto_id.slice(0, 8)
  return '—'
}

// ===== o que mudou =====
// Cada chave que o servidor grava em antes/depois com o nome e o jeito de escrever o valor. Nas Configurações, a chave já é o
// nome da regra, e o valor já vem com a unidade. O que não está aqui nunca aparece cru: haSemNome diz que há mais.
export const SEM_NOME = 'Valor sem nome no painel'
const de = (nomes) => (v) => (typeof v === 'string' && Object.hasOwn(nomes, v) ? nomes[v] : SEM_NOME)
const simNao = (v) => (typeof v === 'boolean' ? (v ? 'Sim' : 'Não') : SEM_NOME)
const quantos = (v) => (typeof v === 'number' ? numero(v) : SEM_NOME)
const texto = (v) => (typeof v === 'string' ? v : SEM_NOME)
const SITUACOES = Object.fromEntries(['aberto', 'validacao', 'resolvido', 'recusado', 'expirado'].map((s) => [s, rotuloSituacao(s)]))
const DECISOES = {
  aprovar: 'Aprovar', recusar: 'Recusar', continua: 'Continua aberto', resolvido: 'Resolvido', falso: 'Falso', // os botões da ficha
  ocultado: 'Relato ocultado', dispensado: 'Denúncia dispensada',
  liberada: 'Conta liberada', mantida: 'Observação mantida', sem_restricao: 'Sinal revisado, sem restrição', colocada: 'Conta colocada em observação',
}
const CAMPOS = { // na ordem da tela
  valor: ['Regra', quantos], // com a chave, o nome da regra (abaixo)
  status: ['Situação', de({ ...SITUACOES, pendente: SITUACOES.validacao })],
  situacao: ['Situação', de(SITUACOES)],
  em_analise: ['Em análise', simNao],
  analise_motivo: ['Motivo da análise', de({ publicacao: 'Publicação', resolucao: 'Conserto', verificacao: 'Verificação' })],
  ciclo_atual: ['Ciclo', quantos],
  decisao: ['Decisão', de(DECISOES)],
  aprovar: ['Decisão', (v) => (typeof v === 'boolean' ? DECISOES[v ? 'aprovar' : 'recusar'] : SEM_NOME)],
  oculto: ['Oculto no aplicativo', simNao],
  denuncias_abertas: ['Denúncias abertas', quantos],
  em_observacao: ['Em observação', simNao],
  sinais_revisados: ['Sinais revisados', quantos],
  problemas_mudaram: ['Ocorrências que mudaram de situação', quantos],
  ocorrencias_mudaram: ['Ocorrências que mudaram de situação', quantos],
  banido: ['Conta banida', simNao],
  tipo: ['Penalidade', de({ suspensao: 'Suspensão', banimento: 'Banimento' })],
  dias: ['Duração', (v) => (typeof v === 'number' ? dias(v) : SEM_NOME)],
  termina_em: ['Término', (v) => (Number.isFinite(Date.parse(v)) ? dataHora(v) : SEM_NOME)],
  problemas: ['Ocorrências em que a conta participou', quantos],
  pessoas: ['Pessoas que receberam pontos', quantos], // a devolução aos moradores
  pontos: ['Pontos recebidos', quantos],
  nome: ['Nome', texto],
  email: ['E-mail', texto],
  perfil: ['Perfil', de(NOMES_PERFIS)],
  ativo: ['Acesso', (v) => (typeof v === 'boolean' ? (v ? 'Ativo' : 'Desativado') : SEM_NOME)],
  convite: ['Primeiro acesso', de({ pendente: 'Aguardando', vinculado: 'Feito' })],
  proprietario: ['Proprietário', simNao],
  acompanhando: ['Acompanhando', simNao],
}
// As duas regras que as funções antigas mudavam gravando o nome interno.
const REGRAS = { relatos_para_publicar: 'Relatos para publicar sem sorteio', confirmacoes_para_resolver: 'Confirmar conserto' }
const INTERNOS = new Set(['suspensao_substituida', 'membros']) // ids do servidor: não dizem nada a quem lê
// Uma chave que o servidor gravou de um lado só é mudança quando a coisa nasceu ou acabou ali: a decisão, o que ela causou, a penalidade, o
// cadastro novo. Das outras, o lado que falta apenas não foi gravado, e a tela não diz "—": não mostra a mudança.
const NASCE = new Set(['decisao', 'aprovar', 'sinais_revisados', 'problemas_mudaram', 'ocorrencias_mudaram', 'problemas', 'pessoas', 'pontos', 'nome', 'email', 'perfil', 'dias'])
function valeDeUmLado(k, d) {
  if (k === 'termina_em') return d.tipo !== null // no fim do prazo, a data não nasceu: ela chegou
  if (k === 'tipo') return d.tipo !== 'banimento' // pode ter entrado no lugar de uma suspensão; "Conta banida" já diz o que mudou
  return NASCE.has(k) || escrito(k)
}
const escrito = (k) => /[^a-z0-9_]/.test(k) // um rótulo, e não um código
const mudou = (a, d, k) => JSON.stringify(a[k]) !== JSON.stringify(d[k])
const ORDEM = Object.keys(CAMPOS)
const chavesDe = (a, d) => [...new Set([...Object.keys(a), ...Object.keys(d)])].filter((k) => !INTERNOS.has(k)).sort((x, y) => ORDEM.indexOf(x) - ORDEM.indexOf(y))

// Antes → Depois, só com os campos gravados (antes/depois do servidor). A matriz vira uma linha por área.
export function mudancasDe(antes, depois) {
  const a = antes ?? {}
  const d = depois ?? {}
  const chaves = chavesDe(a, d)
  const regra = d.chave ?? a.chave
  const r = []
  for (const k of chaves) {
    if (!mudou(a, d, k) || (k === 'status' && chaves.includes('situacao'))) continue // a do painel separa Recusado de Em validação
    const [nome, comoDizer] = Object.hasOwn(CAMPOS, k) ? CAMPOS[k] : escrito(k) ? [k, (v) => (typeof v === 'number' ? numero(v) : texto(v))] : []
    if (!nome || (Object.hasOwn(a, k) !== Object.hasOwn(d, k) && !valeDeUmLado(k, d))) continue
    const dizer = (v) => (v == null ? '—' : comoDizer(v))
    r.push([k === 'valor' && Object.hasOwn(REGRAS, regra) ? REGRAS[regra] : nome, dizer(a[k]), dizer(d[k])])
  }
  if (chaves.includes('permissoes')) {
    for (const area of AREAS) {
      const x = a.permissoes?.[area] ?? ''
      const y = d.permissoes?.[area] ?? ''
      if (x !== y) r.push([rotuloDe(area), descreverLetras(x), descreverLetras(y)])
    }
  }
  return r
}
// Mudou também algo que este painel não sabe nomear (gravado por uma versão mais nova do servidor)?
export function haSemNome(antes, depois) {
  const a = antes ?? {}
  const d = depois ?? {}
  return chavesDe(a, d).some((k) => k !== 'permissoes' && !escrito(k) && mudou(a, d, k) && !Object.hasOwn(CAMPOS, k) && k !== 'chave')
}

export function montarHistorico({ raiz, cabecalho, dados, cliente, can, avisar, sessao, rota }) {
  const controle = new AbortController()
  const hoje = diaDe(sessao.agora ?? Date.now())
  let consulta = null
  let detalhe = null
  let pagina = 1
  let itens = []
  let total = 0
  let listados = {} // os filtros de `itens`
  let daEquipe = new Set() // os ids dos cadastros; o filtro também aceita 'sistema' e a conta de quem fez
  let escolhido = null
  let espera

  const voltar = no('a', 'btn au-back')
  voltar.href = '#administradores'
  voltar.append(icone('arrow-left'), document.createTextNode('Administradores'))
  cabecalho.append(voltar)

  raiz.replaceChildren(modelo('tpl-historico'))
  const $ = (s) => raiz.querySelector(s)
  const pessoa = $('#au-person')
  const tipo = $('#au-kind')
  const periodo = $('#au-period')
  const busca = $('#au-query')
  const de = $('#au-start')
  const ate = $('#au-end')
  const eventos = $('#au-events')
  const painel = $('.au-detail')
  de.value = somarDias(hoje, -29)
  ate.value = hoje
  for (const i of [de, ate]) i.max = hoje
  eventos.replaceChildren(montarEstado('carregando'))
  painel.replaceChildren(no('p', 'au-empty', 'Os detalhes da atividade aparecerão aqui.'))

  const opcao = (v, t) => { const o = no('option', null, t); o.value = v; return o }
  function pessoas(membros) {
    const atual = pessoa.value
    daEquipe = new Set(membros.map((m) => m.id))
    pessoa.replaceChildren(opcao('', 'Toda a equipe'), ...membros.map((m) => opcao(m.id, m.nome)))
    pessoa.value = [...pessoa.options].some((o) => o.value === atual) ? atual : ''
  }

  function filtros() {
    const f = { periodo: periodo.value }
    if (pessoa.value) f.ator = pessoa.value
    if (tipo.value) f.acao = tipo.value === 'equipe' ? ['equipe', 'migracao_equipe'] : tipo.value
    if (periodo.value === 'livre') { f.de = de.value; f.ate = ate.value }
    if (busca.value.trim()) f.busca = busca.value.trim()
    return f
  }

  async function listar() {
    consulta?.abort()
    consulta = new AbortController()
    const sinal = AbortSignal.any([controle.signal, consulta.signal])
    $('#au-dates').hidden = periodo.value !== 'livre'
    if (periodo.value === 'livre' && (!de.value || !ate.value || de.value > ate.value)) {
      eventos.replaceChildren(no('div', 'au-empty', 'A data inicial deve ser anterior ou igual à final.'))
      return
    }
    try {
      const f = filtros()
      const r = await dados.rpc('admin_auditoria_listar', { p_filtros: f, p_pagina: pagina, p_tamanho: TAMANHO }, { sinal })
      itens = r?.itens ?? []
      total = r?.total ?? 0
      listados = f
      if (!itens.some((e) => e.id === escolhido?.id)) escolhido = itens[0] ?? null
      pintar()
    } catch (e) {
      if (sinal.aborted || e.codigo === 'abortado') return
      eventos.replaceChildren(montarEstado(e.codigo === 'rede' ? 'offline' : 'erro', { texto: e.message, aoTentar: listar }))
    }
  }

  function pintar() {
    $('#au-count').textContent = numero(total)
    const nos = []
    let ultimo = ''
    itens.forEach((e, i) => {
      if (e.dia !== ultimo) { ultimo = e.dia; nos.push(no('div', 'au-date', rotuloDia(e.dia, hoje))) }
      const [, , ic, cor] = TIPOS[e.acao] ?? TIPOS.consulta
      const b = no('button', 'au-item')
      b.type = 'button'
      b.dataset.audit = String(i)
      b.setAttribute('aria-pressed', String(e === escolhido))
      if (abreFicha(e)) { b.setAttribute('aria-haspopup', 'dialog'); b.title = 'Abrir ficha da ocorrência ' + alvoDe(e) }
      const glifo = no('span', 'au-glyph ' + cor)
      glifo.append(icone(ic))
      const texto = no('span')
      texto.append(no('strong', null, rotuloDaAtividade(e)), no('small', null, `${quemDe(e)} · ${alvoDe(e)}`))
      const quando = no('time', null, hora(e.criado_em))
      quando.dateTime = e.criado_em
      b.append(glifo, texto)
      if (FASES[e.fase]) b.append(no('span', 'au-tag', FASES[e.fase]))
      b.append(quando, icone('chevron-right'))
      nos.push(b)
    })
    if (!nos.length) {
      // O cadastro de quem excluiu a conta pode ter perdido o elo com o que a pessoa fez. A tela não sabe se é o caso.
      const soOCadastro = daEquipe.has(listados.ator) && listados.periodo === 'tudo' && Object.keys(listados).length === 2
      const vazio = no('div', 'au-empty', soOCadastro
        ? 'Nenhuma atividade ligada a este cadastro. Se a pessoa excluiu a conta, o que ela fez pode estar em Toda a equipe, com o nome dela.'
        : 'Nenhuma atividade com esses filtros.')
      const limpar = no('button', 'btn', 'Limpar filtros')
      limpar.type = 'button'
      limpar.id = 'au-clear'
      vazio.append(no('br'), limpar)
      nos.push(vazio)
    }
    eventos.replaceChildren(...nos)
    const nav = $('.au-nav')
    if (total > TAMANHO) {
      const paginas = Math.ceil(total / TAMANHO)
      const ant = no('button', 'btn', 'Anterior')
      ant.type = 'button'; ant.id = 'au-prev'; ant.disabled = pagina === 1
      const prox = no('button', 'btn', 'Próxima')
      prox.type = 'button'; prox.id = 'au-next'; prox.disabled = pagina >= paginas
      nav.replaceChildren(ant, document.createTextNode(`Página ${numero(pagina)} de ${numero(paginas)}`), prox)
    } else nav.replaceChildren()
    mostrarDetalhe()
  }

  async function mostrarDetalhe() {
    detalhe?.abort()
    const e = escolhido
    if (!e) { painel.replaceChildren(no('p', 'au-empty', 'Os detalhes da atividade aparecerão aqui.')); return }
    const f = modelo('tpl-detalhe')
    const q = (s) => f.querySelector(s)
    if (FASES[e.fase]) q('.au-head .row').append(no('span', 'au-tag', FASES[e.fase]))
    q('.au-head h2').textContent = rotuloDaAtividade(e)
    q('.au-alvo').textContent = alvoDe(e)
    q('#au-actor b').textContent = iniciais(quemDe(e))
    q('.au-ator-nome').textContent = quemDe(e)
    q('#au-actor small').textContent = dataHora(e.criado_em)
    q('.au-filter-texto').textContent = 'Histórico de ' + quemDe(e)
    const mudancas = q('.au-mudancas')
    const extra = q('.au-extra')
    if (e.motivo) extra.append(no('h3', null, 'Motivo'), no('p', null, e.motivo))
    if (abreFicha(e)) {
      const abrir = no('button', 'primary')
      abrir.type = 'button'
      abrir.id = 'au-open'
      abrir.append(icone('file-text'), 'Abrir ficha da ocorrência')
      q('#au-filter').before(abrir)
    } else if (decide(e) && e.protocolo_texto) q('#au-filter').before(no('p', null, 'Ficha indisponível para este protocolo.'))
    painel.replaceChildren(f)
    detalhe = new AbortController()
    const sinal = AbortSignal.any([controle.signal, detalhe.signal])
    try {
      const item = await dados.rpc('admin_auditoria_item', { p_id: e.id }, { sinal })
      for (const [titulo, a, d] of mudancasDe(item.antes, item.depois)) {
        const bloco = no('div', 'au-change')
        const linha = no('div')
        const antes = no('span'); antes.append(no('small', null, 'Antes'), document.createTextNode(a))
        const depois = no('span'); depois.append(no('small', null, 'Depois'), document.createTextNode(d))
        linha.append(antes, icone('arrow-right'), depois)
        bloco.append(no('strong', null, titulo), linha)
        mudancas.append(bloco)
      }
      if (haSemNome(item.antes, item.depois)) mudancas.append(no('p', null, 'Há outra mudança registrada que o painel ainda não sabe nomear.'))
      if (e.acao === 'nota' && typeof item.contexto?.texto === 'string') extra.append(no('h3', null, 'Nota interna'), no('p', null, item.contexto.texto))
      if (typeof item.contexto?.detalhe === 'string') extra.append(no('h3', null, 'Contexto'), no('p', null, item.contexto.detalhe))
    } catch (err) {
      if (sinal.aborted || err.codigo === 'abortado') return
      mudancas.append(no('p', 'au-indisponivel', mensagemDe(err.codigo)))
    }
  }

  // A ficha por cima do histórico: a página, os filtros, a escolha e a rolagem ficam como estavam, mesmo que a
  // pessoa ande até decisões de outras páginas.
  function abrirEscolhida() {
    if (!escolhido || !abreFicha(escolhido)) return
    abrirFicha({ id: escolhido.objeto_id, protocolo: escolhido.protocolo, auditoria: escolhido.id }, {
      modo: 'historico', dados, cliente, can, avisar, sequencia: sequenciaDeDecisoes({ dados, filtros: listados }),
      ler: lerDecisao,
      contexto: ({ decisao }) => decisaoNoTopo(decisao),
      reserva: () => busca,
    })
  }
  // A decisão gravada e a ficha dela, numa leitura que o servidor registra. Uma possível duplicata, aberta a partir da ficha, não é
  // decisão: lê a ocorrência, como nas outras telas.
  async function lerDecisao(item, sinal) {
    if (item.auditoria == null) return dados.rpc('admin_ocorrencia_ficha', { p_problema: item.id }, { sinal })
    const r = await dados.rpc('admin_auditoria_ficha', { p_auditoria: item.auditoria }, { sinal })
    item.decisao = r.decisao
    return r.ficha ?? { indisponivel: r.indisponivel === 'sem_permissao' ? 'Você não tem permissão para ver esta ficha.' : 'Ficha indisponível para este protocolo.' }
  }
  function decisaoNoTopo(e) {
    if (!e) return null // uma possível duplicata: a decisão não é dela
    const caixa = no('div', 'activity-source au-decision' + (e.acao === 'recusa' ? ' au-refused' : ''))
    const texto = no('div')
    texto.append(no('b', null, rotuloDaAtividade(e)), no('small', null, `${quemDe(e)} · ${dataHora(e.em)}`))
    if (e.motivo) texto.append(no('p', null, e.motivo))
    caixa.append(icone(e.acao === 'recusa' ? 'circle-x' : 'circle-check'), texto)
    return caixa
  }

  // Filtrar por quem fez: o servidor aceita o id do membro ou o da conta (o ator gravado).
  function filtrarPor(e) {
    const valorAtor = e.ator == null ? 'sistema' : e.ator
    if (![...pessoa.options].some((o) => o.value === valorAtor)) pessoa.append(opcao(valorAtor, quemDe(e)))
    limpar(valorAtor)
    window.scrollTo?.(0, 0)
  }

  function limpar(ator = '') {
    pessoa.value = ator
    tipo.value = ''
    periodo.value = 'tudo'
    busca.value = ''
    pagina = 1
    escolhido = null
    listar()
  }

  const refazer = () => { pagina = 1; escolhido = null; listar() }
  for (const s of [pessoa, tipo, periodo, de, ate]) s.addEventListener('change', refazer)
  busca.addEventListener('input', () => { clearTimeout(espera); espera = setTimeout(refazer, 300) })
  raiz.addEventListener('click', (ev) => {
    const b = ev.target.closest?.('button')
    if (!b || !raiz.contains(b)) return
    if (b.dataset.audit != null) {
      escolhido = itens[Number(b.dataset.audit)]
      for (const x of raiz.querySelectorAll('.au-item')) x.setAttribute('aria-pressed', String(x === b))
      mostrarDetalhe()
      if (abreFicha(escolhido)) { b.focus({ preventScroll: true }); abrirEscolhida(); return }
      if (innerWidth < 970) painel.scrollIntoView({ block: 'start' })
    }
    if (b.id === 'au-open') abrirEscolhida()
    if (b.id === 'au-refresh') carregar()
    if (b.id === 'au-prev' || b.id === 'au-next') { pagina = paginaCerta(pagina + (b.id === 'au-next' ? 1 : -1), Math.ceil(total / TAMANHO)); escolhido = null; listar(); raiz.scrollIntoView() }
    if ((b.id === 'au-actor' || b.id === 'au-filter') && escolhido) filtrarPor(escolhido)
    if (b.id === 'au-clear') limpar()
  })

  async function carregar() {
    try {
      const r = await dados.rpc('admin_equipe_listar', {}, { sinal: controle.signal })
      pessoas(r?.membros ?? [])
    } catch (e) {
      if (controle.signal.aborted || e.codigo === 'abortado') return
    }
    const alvo = rota.params.admin
    if (alvo && [...pessoa.options].some((o) => o.value === alvo)) pessoa.value = alvo
    rota = { ...rota, params: {} }
    listar()
  }
  carregar()

  return {
    dispose() {
      clearTimeout(espera)
      controle.abort()
      voltar.remove()
    },
  }
}
