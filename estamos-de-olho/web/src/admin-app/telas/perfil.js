// O perfil de uma conta, por cima da Comunidade (kit: memberProfile, dash.js:1421-1489; capturas 17 a 19): cinco abas, a
// pessoa anterior e a próxima do diretório, e a ficha das ocorrências em que ela participou.
// Cada admin_perfil e cada admin_conta_atividade registra uma consulta: cada leitura é feita uma vez por abertura. Tudo o que
// é lido pertence à conta aberta (`dela`): ao trocar de pessoa, o que ainda não chegou é cancelado e nunca pinta outra.
import { no } from '../../dom.js'
import { SELOS } from '../../selos.js'
import { criarConsulta } from '../bloco.js'
import { abrirCamada } from '../dialogo.js'
import { SEM_BAIRRO, contagem, data, numero, protocoloTexto, rotuloCategoria } from '../formato.js'
import { criarFotos } from '../fotos-admin.js'
import { icone } from '../icones.js'
import { botao, botaoLink, carregando, estadoDoErro, paginaCerta, vazio } from '../pecas.js'
import { momento, noAr, restante, verPenalidades } from '../penalidade.js'
import { registrarCache } from '../sessao.js'
import { avatarDaConta, haQuanto, medalha, nomeDoEmblema, nomeNaTela, pilulaDaConta } from './comunidade-pecas.js'
import { criarMapaDaAtividade, lerAtividade } from './conta-mapa.js'
import { rotuloDaRevisao, textoDaEvidencia } from './decisao.js'
import { nomeDoAutor, quando } from './ficha-linha.js'
import { abrirFicha } from './ficha.js'
import { prepararFila } from './moderacao.js'

const PAGINA = 20
const TIPO = {
  relato: { nome: 'Relato', fez: 'enviou o relato', icone: 'file-text', tom: 0 },
  apoio: { nome: 'Apoio', fez: 'apoiou o relato', icone: 'eye', tom: 1 },
  confirmacao: { nome: 'Conserto confirmado', fez: 'confirmou o conserto', icone: 'circle-check', tom: 2 },
}
const GRUPOS = [['tudo', 'Tudo', () => true], ['relatos', 'Relatos', (e) => e.tipo === 'relato'], ['apoios', 'Apoios', (e) => e.tipo === 'apoio'], ['consertos', 'Consertos', (e) => e.tipo === 'confirmacao']]
const NOTA = 'Contagens dos últimos 365 dias, incluindo relatos ocultos, ações em ocorrências recusadas e confirmações anuladas. Emblemas têm regras próprias.'
export const SEM_LISTA = 'A ficha de cada ocorrência só abre para quem tem acesso a Ocorrências.'
const LIVRO = 'Progresso desde o cadastro da conta, com as mesmas regras do aplicativo.'
const LIVRO_BANIDA = 'Os emblemas não são calculados enquanto a conta está banida. Se o banimento for revertido, eles voltam a ser calculados.'
const SEM_PENALIDADES = 'Penalidades só aparecem para quem tem acesso a Penalidades.'

// Troca de conta ou perda de acesso: o conteúdo some na hora, antes do evento do diálogo.
let aberto = null
registrarCache({ clear: () => aberto?.esvaziar() })

// primeiro: a linha do diretório. n e total: a posição dela. contaNa(n, sinal) → { item, n, total }: quem está em outra
// posição. foco(item) e reserva(): para onde o foco volta ao fechar.
export function abrirPerfil(primeiro, { n, total, contaNa, dados, cliente, can, avisar, navegar, foco, reserva, importar }) {
  if (aberto) return
  const controle = new AbortController()
  const procurar = criarConsulta(controle.signal)
  const abreFicha = can('lista', 'r')
  const ABAS = [
    ['resumo', 'Resumo'], ['atividades', 'Atividades'], ...(can('moderacao', 'r') ? [['mapa', 'Mapa']] : []), ['emblemas', 'Emblemas'],
    ...(can('moderacao', 'r') || can('penalidades', 'r') ? [['moderacao', 'Moderação']] : []),
  ]
  let conta = primeiro
  let dela = null // o que é só da conta aberta
  let aba = 'resumo'
  let grupo = 'tudo'
  let destino = n // para onde os cliques já levaram: a resposta pode não ter chegado
  let vez = 0
  let fotos = null

  // ===== moldura: fica a mesma, para o foco não se perder ao trocar de pessoa =====
  const d = no('dialog')
  d.id = 'member'
  d.setAttribute('aria-labelledby', 'member-title')
  const detalhe = no('small')
  const titulo = no('h2')
  titulo.id = 'member-title'
  titulo.tabIndex = -1
  const textos = no('div')
  textos.append(detalhe, titulo)
  const nome = no('div', 'member-name')
  let avatar = no('span')
  let pilula = no('span')
  nome.append(avatar, textos, pilula)
  const dispensar = botao('close', icone('x'))
  dispensar.dataset.foco = 'fechar'
  dispensar.setAttribute('aria-label', 'Fechar perfil')
  const topo = no('div', 'row')
  topo.append(nome, dispensar)
  const abas = no('div', 'case-tabs')
  for (const [chave, rotulo] of ABAS) {
    const b = botao('', rotulo)
    b.dataset.mtab = chave
    b.addEventListener('click', () => irPara(chave))
    abas.append(b)
  }
  const aviso = no('p', 'ficha-aviso')
  aviso.setAttribute('role', 'alert')
  aviso.hidden = true
  const cabeca = no('div', 'member-top')
  cabeca.append(topo, aviso, abas)
  const corpo = no('section', 'member-content')
  corpo.setAttribute('aria-label', 'Conteúdo do perfil')
  const anterior = botao('btn', icone('chevron-left'), 'Anterior')
  const proximo = botao('btn', 'Próximo', icone('chevron-right'))
  const posicao = no('small')
  posicao.setAttribute('role', 'status')
  const pe = no('div', 'row member-footer')
  pe.append(anterior, posicao, proximo)
  d.append(cabeca, corpo, pe)

  function soltarMidia() {
    vez++
    fotos?.limpar()
    fotos = null
    dela?.geo.soltar()
  }

  // ===== a conta aberta =====
  function mostrar(item) {
    soltarMidia()
    dela?.controle.abort()
    conta = item
    const c = new AbortController()
    dela = {
      controle: c, lidas: new Map(), pagina: 1, trecho: null, recebeu: false,
      geo: criarMapaDaAtividade({ conta_id: item.conta_id, dados, sinal: c.signal, importar, aoPintar: () => { corpo.scrollTop = 0 } }),
    }
    pintarCabeca()
    pintarPe()
    pintar()
    // O perfil é lido em qualquer aba: é ele que registra a consulta e traz a situação de agora.
    lerPerfil().then((p) => { if (!c.signal.aborted) { conta = { ...conta, apelido: p.apelido, situacao: p.situacao, criado_em: p.criado_em }; pintarCabeca() } }, () => {})
  }
  function pintarCabeca() {
    detalhe.textContent = [conta.apelido && nomeDoAutor(conta), 'Cadastro em ' + data(conta.criado_em)].filter(Boolean).join(' · ')
    titulo.textContent = nomeNaTela(conta)
    // O bloco do título não sai do documento: ele pode estar com o foco.
    const novos = [avatarDaConta(conta), pilulaDaConta(conta.situacao)]
    avatar.replaceWith(novos[0])
    pilula.replaceWith(novos[1])
    ;[avatar, pilula] = novos
  }
  function pintarPe() {
    posicao.textContent = `${numero(n)} de ${contagem(total, 'perfil', 'perfis')}`
    anterior.disabled = n <= 1
    proximo.disabled = n >= total
  }
  async function andar(passo) {
    destino = Math.max(1, Math.min(total, destino + passo))
    aviso.hidden = true
    let r
    try { r = await procurar((s) => contaNa(destino, s)) } catch (e) {
      destino = n
      if (controle.signal.aborted) return
      aviso.textContent = e.message
      aviso.hidden = false
      return
    }
    if (r.velha || controle.signal.aborted) return
    ;({ n, total } = r.dados)
    destino = n
    mostrar(r.dados.item)
    titulo.focus({ preventScroll: true })
  }
  anterior.addEventListener('click', () => andar(-1))
  proximo.addEventListener('click', () => andar(1))

  // Uma leitura por chave enquanto a conta está aberta. Só a que falhou pode ser pedida de novo.
  function ler(chave, pedir) {
    const { lidas, controle: c } = dela
    if (!lidas.has(chave)) {
      const leitura = { promessa: pedir(c.signal) }
      lidas.set(chave, leitura)
      leitura.promessa.then((v) => { leitura.valor = v }, () => lidas.delete(chave))
    }
    return lidas.get(chave).promessa
  }
  const p_usuario = () => conta.conta_id
  const lerPerfil = () => ler('perfil', (sinal) => dados.rpc('admin_perfil', { p_usuario: p_usuario() }, { sinal }).then((p) => ({ ...p, relogio: noAr(p.agora) })))
  const lerPagina = (tipo, p) => ler(`atividades:${tipo}:${p}`, (sinal) => dados.rpc('admin_perfil_atividades', { p_usuario: p_usuario(), p_tipo: tipo, p_pagina: p }, { sinal }))

  // ===== desenho =====
  const comFoco = (el, chave) => { el.dataset.foco = chave; return el }
  const acharFoco = (chave) => [...corpo.querySelectorAll('button')].find((b) => b.dataset.foco === chave && !b.disabled)

  function irPara(chave, qual = 'tudo') {
    aba = chave
    grupo = qual
    dela.pagina = 1
    ;[...abas.children].find((b) => b.dataset.mtab === aba).focus({ preventScroll: true })
    pintar()
  }
  const PARTES = {
    resumo: ['perfil', lerPerfil, pintarResumo],
    atividades: [() => `atividades:${grupo}:${dela.pagina}`, () => lerPagina(grupo, dela.pagina), pintarAtividades],
    mapa: ['mapa', () => ler('mapa', (s) => lerAtividade(dados, p_usuario(), s)), pintarMapa],
    emblemas: ['emblemas', () => ler('emblemas', (sinal) => dados.rpc('admin_perfil_emblemas', { p_usuario: p_usuario() }, { sinal })), pintarEmblemas],
    moderacao: ['perfil', lerPerfil, pintarModeracao],
  }
  // O que já foi lido aparece na hora; o resto, quando chegar, se a pessoa ainda estiver aqui.
  async function pintar() {
    soltarMidia()
    const minha = vez
    const [chave, pedir, desenhar] = PARTES[aba]
    for (const b of abas.children) b.setAttribute('aria-pressed', String(b.dataset.mtab === aba))
    const tinha = corpo.contains(document.activeElement) ? document.activeElement.dataset.foco ?? '' : null
    const por = (nos) => {
      corpo.removeAttribute('aria-busy')
      corpo.replaceChildren(...nos.filter(Boolean))
      corpo.scrollTop = 0
      const perdido = !document.activeElement?.isConnected || document.activeElement === document.body
      if (tinha != null && perdido) ([tinha, 'anterior', 'proxima'].map(acharFoco).find(Boolean) ?? titulo).focus({ preventScroll: true })
    }
    let v = dela.lidas.get(typeof chave === 'function' ? chave() : chave)?.valor
    if (v === undefined) {
      corpo.setAttribute('aria-busy', 'true')
      corpo.replaceChildren(carregando())
      let erro
      try { v = await pedir() } catch (e) { erro = e }
      if (minha !== vez || controle.signal.aborted) return
      if (erro) return por([estadoDoErro(erro, () => { titulo.focus({ preventScroll: true }); pintar() })])
    }
    por(desenhar(v))
  }

  // ===== resumo =====
  function pintarResumo(p) {
    const { relatos, apoios, consertos, emblemas } = p.contagens
    const cartoes = no('div', 'member-metrics')
    for (const [chave, rotulo, valor] of [['relatos', 'Relatos', relatos], ['apoios', 'Apoios', apoios], ['consertos', 'Consertos confirmados', consertos], ['emblemas', 'Emblemas', emblemas]]) {
      const b = botao('', no('strong', null, valor == null ? '—' : numero(valor)), rotulo)
      b.dataset.stat = chave
      b.addEventListener('click', () => (chave === 'emblemas' ? irPara('emblemas') : irPara('atividades', chave)))
      cartoes.append(b)
    }
    const linha = (t, b) => { const l = no('div', 'row'); l.append(no('h3', null, t), b); return l }
    const recentes = no('section')
    recentes.append(linha('Atividades recentes', botaoLink('Ver todas', () => irPara('atividades'))), ...(p.recentes.length
      ? [...pintarLinhas(p.recentes, p.agora), semLista()]
      : [no('p', null, 'Sem atividades nos últimos 365 dias.')]).filter(Boolean))

    const colecao = botao('', 'Ver coleção')
    colecao.addEventListener('click', () => irPara('emblemas'))
    const conquistas = no('section', 'member-highlights')
    conquistas.append(linha('Conquistas', colecao))
    if (p.conquistas?.length) {
      const melhores = no('div', 'best-badges')
      for (const c of p.conquistas.slice(0, 3)) {
        const b = botao('', medalha(c, false), nomeDoEmblema(c.codigo))
        b.addEventListener('click', () => irPara('emblemas'))
        melhores.append(b)
      }
      conquistas.append(melhores)
    } else conquistas.append(no('p', null, p.conquistas ? 'Aguardando a primeira conquista.' : LIVRO_BANIDA))
    const lado = no('div')
    lado.append(conquistas, ...[botaoDaModeracao(p)].filter(Boolean))
    const grade = no('div', 'profile-grid')
    grade.append(recentes, lado)
    return [cartoes, no('p', 'member-note', NOTA), grade]
  }
  function botaoDaModeracao({ moderacao: m, penalidades: pen }) {
    if (!m && !pen) return null
    const texto = pen?.total ? contagem(pen.total, 'penalidade', 'penalidades') : m?.item_fila?.pendente ? 'Revisão pendente' : m?.alertas.length ? 'Alerta ainda sem revisão' : pen ? 'Sem penalidades' : 'Sem revisão pendente'
    const b = botao('member-pen', icone('shield-check'), texto, icone('chevron-right'))
    b.addEventListener('click', () => irPara('moderacao'))
    return b
  }

  // ===== atividades =====
  const semLista = () => (abreFicha ? null : no('p', 'member-note', SEM_LISTA))
  function pintarLinhas(itens, agora) {
    fotos = criarFotos(cliente, [...new Set(itens.map((a) => a.foto_path).filter(Boolean))])
    return itens.map((a) => linhaDe(a, agora))
  }
  function linhaDe(a, agora) {
    const t = TIPO[a.tipo]
    const figura = no('span', 'act-icon t' + t.tom)
    figura.append(icone(t.icone))
    if (a.foto_path) {
      // O ícone fica até a foto abrir, e continua se ela não abrir.
      const img = no('img')
      fotos.por(img, a.foto_path).then((abriu) => {
        if (!abriu || !figura.isConnected) return
        const quadro = no('span', 'activity-thumb')
        quadro.style.backgroundImage = `url(${JSON.stringify(img.src)})`
        figura.replaceWith(quadro)
      }, () => {})
    }
    const oque = no('span', 'act-name')
    oque.append(no('b', null, `${t.nome} · ${rotuloCategoria(a.categoria)}`), no('small', null, `${a.bairro ?? SEM_BAIRRO} · ${protocoloTexto(a.protocolo)}`))
    const partes = [figura, oque, no('time', null, haQuanto(a.criado_em, agora))]
    if (!abreFicha) { const l = no('div', 'member-event'); l.append(...partes); return l }
    const b = comFoco(botao('member-event', ...partes, icone('chevron-right')), 'ev-' + a.evento)
    b.dataset.event = a.evento
    b.title = 'Abrir ficha da ocorrência ' + protocoloTexto(a.protocolo)
    b.addEventListener('click', () => abrirOcorrencia(a))
    return b
  }
  function pintarGrupos(contagens) {
    const linha = no('div', 'member-kinds')
    for (const [chave, rotulo] of GRUPOS) {
      const b = comFoco(botao('', `${rotulo} · ${numero(contagens[chave])}`), 'grupo-' + chave)
      b.dataset.which = chave
      b.setAttribute('aria-pressed', String(grupo === chave))
      b.addEventListener('click', () => { grupo = chave; dela.pagina = 1; pintar() })
      linha.append(b)
    }
    return linha
  }
  function pintarAtividades(r) {
    const itens = no('div', 'member-items')
    if (r.itens.length) itens.append(...pintarLinhas(r.itens, r.agora), ...[semLista(), r.total > PAGINA && pintarPaginas(r.total)].filter(Boolean))
    else itens.append(vazio(grupo === 'tudo' ? 'Sem atividades nos últimos 365 dias.' : 'Sem atividades deste tipo nos últimos 365 dias.'))
    return [pintarGrupos(r.contagens), itens]
  }
  function pintarPaginas(quantas) {
    const paginas = Math.ceil(quantas / PAGINA)
    const p = dela.pagina
    const passo = (k, rotulo, chave, desenho) => {
      const b = comFoco(botao('', icone(desenho)), chave)
      b.setAttribute('aria-label', rotulo)
      b.disabled = p + k < 1 || p + k > paginas
      b.addEventListener('click', () => { dela.pagina = paginaCerta(p + k, paginas); pintar() })
      return b
    }
    const ferramentas = no('div', 'tools')
    ferramentas.append(passo(-1, 'Página anterior', 'anterior', 'chevron-left'), `${numero(p)} / ${numero(paginas)}`, passo(1, 'Próxima página', 'proxima', 'chevron-right'))
    const linha = no('div', 'row footcase')
    linha.append(no('span', null, `${numero((p - 1) * PAGINA + 1)}–${numero(Math.min(quantas, p * PAGINA))} de ${numero(quantas)}`), ferramentas)
    return linha
  }

  // A ficha anda pelas atividades como estão filtradas (no Resumo, por todas) e volta para a linha da última vista.
  function abrirOcorrencia(primeira) {
    const tipo = grupo
    const minha = dela
    const itemDe = (a, k) => ({ id: a.problema_id, protocolo: a.protocolo, atividade: a, n: k })
    const naPagina = (k) => Math.ceil(k / PAGINA)
    const daPosicao = async (k, quantas) => {
      if (k < 1 || k > quantas) return null
      const a = (await lerPagina(tipo, naPagina(k))).itens[(k - 1) % PAGINA]
      return a ? itemDe(a, k) : null
    }
    let ultima = 1
    async function lugar(item) {
      const perto = item.n ? naPagina(item.n) : aba === 'atividades' ? dela.pagina : 1
      const { total: quantas } = await lerPagina(tipo, perto)
      let k = null
      for (const p of item.atividade ? [perto, perto - 1, perto + 1] : []) {
        if (p < 1 || (p - 1) * PAGINA >= quantas) continue
        const i = (await lerPagina(tipo, p)).itens.findIndex((a) => a.evento === item.atividade.evento)
        if (i >= 0) { k = (p - 1) * PAGINA + i + 1; break }
      }
      // Uma possível duplicata, aberta de dentro da ficha: os dois botões voltam para onde a pessoa estava.
      if (k == null) return { anterior: await daPosicao(ultima, quantas), proxima: await daPosicao(ultima + 1, quantas), fora: true, rotulo: 'Fora do filtro' }
      ultima = k
      return { anterior: await daPosicao(k - 1, quantas), proxima: await daPosicao(k + 1, quantas), posicao: k, fora: false, rotulo: `${numero(k)} de ${numero(quantas)}` }
    }
    const linhaDaFicha = ({ atividade: a }) => {
      const b = a && acharFoco('ev-' + a.evento)
      b?.scrollIntoView({ block: 'nearest' })
      return b
    }
    abrirFicha(itemDe(primeira, null), {
      modo: 'perfil', dados, cliente, can, avisar, importar, foco: linhaDaFicha, reserva: () => titulo,
      contexto({ atividade: a }) {
        if (!a) return null
        const t = TIPO[a.tipo]
        const textoDela = no('div')
        textoDela.append(no('b', null, `${nomeNaTela(conta)} · ${t.fez}`), no('small', null, quando(a.criado_em)))
        const faixa = no('div', 'activity-source')
        faixa.append(icone(t.icone), textoDela)
        return faixa
      },
      sequencia: {
        lugar,
        aoMostrar(_item, l) {
          if (aba !== 'atividades' || !l.posicao || dela !== minha || controle.signal.aborted) return
          const p = naPagina(l.posicao)
          if (p !== dela.pagina) { dela.pagina = p; pintar() }
        },
      },
    })
  }

  // ===== mapa =====
  function pintarMapa(r) {
    if (dela.trecho) dela.geo.mirar(r, dela.trecho)
    else if (!dela.recebeu) dela.geo.receber(r)
    dela.recebeu = true
    dela.trecho = null // só ao chegar: trocar o grupo depois não volta para ele
    const { relatos, confirmacoes, apoios } = r.contagens
    const filtro = GRUPOS.find(([g]) => g === grupo)[2]
    const itens = r.itens.filter(filtro)
    const lugar = no('div', 'member-items')
    // O servidor manda só as mais recentes: as deste tipo podem ter ficado de fora.
    const contagens = { tudo: relatos + confirmacoes + apoios, relatos, apoios, consertos: confirmacoes }
    const nada = () => (grupo === 'tudo' ? 'Sem atividades nos últimos 365 dias.' : contagens[grupo] ? `Nenhuma atividade deste tipo entre as ${numero(r.itens.length)} mais recentes.` : 'Sem atividades deste tipo nos últimos 365 dias.')
    lugar.append(...(itens.length ? dela.geo.pintar(itens, filtro, grupo === 'tudo') : [vazio(nada())]))
    // Só em Tudo os dias de alerta entram na lista de datas. Sem nenhuma data, não há lista a explicar.
    const comDatas = itens.some((e) => e.ponto) || (grupo === 'tudo' && r.alertas.length > 0)
    const cortou = r.total > r.itens.length && comDatas
      ? no('p', 'member-note', `A lista de datas vem das ${numero(r.itens.length)} atividades mais recentes de ${numero(r.total)}${grupo === 'tudo' ? ' e dos alertas. Apoios não têm ponto no mapa.' : ', de todos os tipos.'}`) : null
    return [pintarGrupos(contagens), lugar, cortou]
  }

  // ===== emblemas =====
  function pintarEmblemas(lista) {
    const banida = lista.every((e) => e.nivel == null)
    const livro = no('div', 'badge-book')
    for (const e of lista) {
      const s = SELOS[e.codigo]
      const texto = no('div')
      if (!banida) texto.append(no('small', null, !e.nivel ? 'Em progresso' : s?.unica ? 'Conquista única' : 'Nível ' + e.nivel))
      texto.append(no('h4', null, nomeDoEmblema(e.codigo)))
      if (e.proxima) {
        const barra = no('progress')
        barra.max = e.proxima.q
        barra.value = Math.min(e.total, e.proxima.q)
        barra.setAttribute('aria-label', 'Progresso de ' + nomeDoEmblema(e.codigo))
        texto.append(barra, no('small', null, `${numero(e.total)} de ${numero(e.proxima.q)}${e.proxima.v ? ` · ${numero(e.variedade)}/${numero(e.proxima.v)} ${s?.bairro ? 'categorias' : 'semanas'}` : ''}`))
      } else if (!banida) texto.append(no('small', null, 'Concluído'))
      const artigo = no('article', e.nivel ? null : 'locked')
      artigo.append(medalha(e, false), texto)
      livro.append(artigo)
    }
    const tem = lista.filter((e) => e.nivel).length
    return [no('h3', null, banida ? 'Emblemas' : `${tem} de ${lista.length} emblemas conquistados`), no('p', null, banida ? LIVRO_BANIDA : LIVRO), livro]
  }

  // ===== moderação =====
  function pintarModeracao({ moderacao: m, penalidades: pen, relogio }) {
    const partes = [no('h3', null, 'Histórico de moderação')]
    if (pen) partes.push(no('p', null, `${contagem(pen.total, 'penalidade registrada', 'penalidades registradas')} · ${numero(pen.em_vigor)} em vigor`))
    const sinal = m && pintarSinal(m)
    if (sinal) partes.push(sinal)
    if (pen?.itens.length) {
      partes.push(...pen.itens.map((x) => pintarPenalidade(x, relogio())))
      const b = botao('btn manage-pen', 'Consultar penalidades', icone('arrow-up-right'))
      const dono = conta.conta_id
      b.addEventListener('click', () => { fechar(); verPenalidades(dono, pen.em_vigor ? 'ativas' : 'encerradas') })
      partes.push(b)
    }
    if (!pen) partes.push(no('p', 'member-note', SEM_PENALIDADES))
    else if (!sinal && !pen.itens.length) {
      const nada = no('div', 'automatic')
      nada.append(icone('shield-check'), m ? 'Nenhuma penalidade ou revisão registrada.' : 'Nenhuma penalidade registrada.')
      partes.push(nada)
    }
    return partes
  }
  // Alertas sem revisão, o caso na fila e a última revisão: qualquer um deles pode faltar.
  function pintarSinal({ alertas, item_fila: item, ultima_revisao: u }) {
    if (!alertas.length && !item && !u) return null
    const caixa = no('div', 'signal')
    for (const a of alertas) {
      const p = [textoDaEvidencia(a), 'Alerta de ' + quando(a.criado_em)].filter(Boolean).join(' · ')
      caixa.append(no('b', null, a.rotulo), no('p', null, p), ...(a.explicacao ? [no('p', null, a.explicacao)] : []))
    }
    if (!alertas.length && item) caixa.append(no('b', null, item.causa_rotulo))
    if (item?.pendente) caixa.append(no('p', null, 'Aguardando análise'))
    else if (alertas.length) caixa.append(no('p', null, 'Alerta ainda sem revisão. Não há caso aberto na fila para este alerta.'))
    if (u) caixa.append(no('p', null, `Última revisão da conta: ${rotuloDaRevisao(u)}, em ${quando(u.criado_em)}.${u.motivo ? ' Motivo: ' + u.motivo : ''}`))
    const busca = item?.pendente && buscaNaFila(item, alertas)
    if (busca) {
      const b = botao('btn', 'Analisar na moderação', icone('arrow-up-right'))
      b.id = 'go-queue'
      b.addEventListener('click', () => analisar(item.tipo, busca))
      caixa.append(b)
    }
    const t = item?.deslocamento
    if (t) {
      const b = botao('btn', 'Ver trecho', icone('map'))
      b.id = 'go-trip'
      b.addEventListener('click', () => { dela.trecho = { de_evento: t.de_evento, ate_evento: t.ate_evento }; irPara('mapa') })
      caixa.append(b)
    }
    return caixa
  }
  // O caso de fraude é da ocorrência, não da conta: a fila só o encontra pelo protocolo.
  // Sem o que buscar, a fila abriria inteira, como se fosse a desta conta: o botão não aparece.
  function buscaNaFila(item, alertas) {
    if (item.tipo === 'conta') return nomeDoAutor(conta)
    const o = alertas.flatMap((a) => a.ocorrencias).find((x) => item.item === 'fraude:' + x.problema_id)
    return o ? protocoloTexto(o.protocolo) : null
  }
  function analisar(tipo, busca) {
    prepararFila({ tipo, busca })
    fechar()
    navegar('moderacao', { bairro: null, categoria: null })
  }
  function pintarPenalidade(x, relogio) {
    const suspensao = x.tipo === 'suspensao'
    const l = no('div', 'pen-log')
    const falta = x.situacao === 'ativa' && suspensao ? ' · Restam ' + restante(Date.parse(x.termina_em) - relogio) : ''
    l.append(
      no('b', null, suspensao ? `Suspensa por ${contagem(x.dias, 'dia', 'dias')}` : 'Banimento definitivo'),
      no('small', null, `${x.aplicada_por_nome ?? 'Autor não identificado'} · ${momento(x.inicio)}${falta}`),
      no('p', null, x.motivo),
    )
    if (x.situacao === 'revertida') l.append(no('p', null, `Revertida em ${momento(x.revertida_em)} · ${x.motivo_reversao}`))
    else if (x.situacao === 'encerrada') l.append(no('p', null, x.encerrada_motivo === 'substituida' ? `Suspensão substituída por um banimento em ${momento(x.encerrada_em)}.` : `Suspensão encerrada em ${momento(x.encerrada_em)}.`))
    return l
  }

  // ===== abrir e fechar =====
  const encerrar = () => { controle.abort(); dela?.controle.abort(); soltarMidia(); if (aberto === eu) aberto = null }
  const eu = { esvaziar() { encerrar(); d.replaceChildren() } }
  aberto = eu
  const fechar = abrirCamada(d, { foco: () => foco?.(conta), reserva, aoFechar: encerrar })
  dispensar.addEventListener('click', fechar)
  mostrar(primeiro)
}
