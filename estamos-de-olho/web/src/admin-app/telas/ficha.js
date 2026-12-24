// A ficha única da ocorrência (kit: showRecord, dash.js:795-880; capturas 08 e 33), a mesma para a lista, o
// histórico e as próximas telas. Cada admin_ocorrencia_ficha registra uma consulta (D22): por isso a ficha lê
// uma vez por abertura, não busca as vizinhas antes e não relê depois de gravar nota ou acompanhamento.
// A decisão da moderação chega no lote 05: o lugar dela é #review-box.
import { no } from '../../dom.js'
import { criarConsulta } from '../bloco.js'
import { arte, etiqueta } from '../detalhe.js'
import { abrirCamada } from '../dialogo.js'
import { SEM_BAIRRO, contagem, data, hora, protocoloTexto, rotuloCategoria, rotuloSituacao } from '../formato.js'
import { criarFotos } from '../fotos-admin.js'
import { icone } from '../icones.js'
import { botao, carregando, estadoDoErro, pintarAvisoDoMapa } from '../pecas.js'
import { registrarCache, sinalGlobal } from '../sessao.js'

const ABAS = ['Resumo', 'Histórico', 'Notas']
const VOLTAR = { historico: 'Voltar ao histórico', perfil: 'Voltar ao perfil' }
const quando = (t) => `${data(t)} · ${hora(t)}`

// ===== acompanhar =====
// Uma intenção por ocorrência: repetir o que falhou leva a mesma operação. Some na troca de conta.
const seguindo = registrarCache(new Map())
export async function acompanhar(dados, id, ligado) {
  if (!seguindo.has(id)) seguindo.set(id, dados.intencao())
  const intencao = seguindo.get(id)
  try {
    const r = await dados.rpc('admin_acompanhar', { p_problema: id, p_ligado: ligado }, { escrita: true, operacao: intencao.operacao(String(ligado)) })
    intencao.concluir()
    return r.acompanhando
  } catch (e) {
    if (e.codigo === 'operacao_reutilizada') intencao.concluir()
    throw e
  }
}
export function botaoMarca(protocolo, ligado, aoClicar) {
  const b = botao('mark' + (ligado ? ' pinned' : ''), icone('bookmark'))
  b.title = ligado ? 'Parar de acompanhar' : 'Acompanhar'
  b.setAttribute('aria-label', 'Acompanhar ' + protocoloTexto(protocolo))
  b.setAttribute('aria-pressed', String(ligado))
  b.addEventListener('click', (e) => { e.stopPropagation?.(); if (b.getAttribute('aria-busy') !== 'true') aoClicar(b) })
  return b
}

// ===== rascunhos de nota =====
// O texto que ainda não foi salvo e a operação dele ficam com a ocorrência, em memória, até salvar ou sair da conta.
const rascunhos = registrarCache(new Map())
const rascunhoDe = (dados, id) => {
  if (!rascunhos.has(id)) rascunhos.set(id, { texto: '', intencao: dados.intencao(), enviando: false, erro: '' })
  return rascunhos.get(id)
}

// ===== textos =====
const nomeDoAutor = (a) => (a.excluida ? 'conta excluída' : `Conta #${a.conta_id.slice(0, 8)}`)
const autorCompleto = (a) => (a.excluida || !a.apelido ? nomeDoAutor(a) : `${a.apelido} · ${nomeDoAutor(a)}`)
const EVENTOS = {
  publicado: ['Publicado no mapa', 'Ocorrência validada e disponível para acompanhamento.'],
  resolvido: ['Resolução confirmada', 'Conserto confirmado.'],
  reaberto: ['Reaberta', 'O problema voltou a ser relatado.'],
  contestado: ['Conserto contestado', 'A comunidade informou que o problema continua.'],
  expirado: ['Expirada', 'Encerrada sem conserto confirmado.'],
}
const DECISOES = { aprovacao: 'Relato aprovado', recusa: 'Relato recusado', decisao: 'Status alterado' }
const doStatus = (s) => rotuloSituacao(s === 'pendente' ? 'validacao' : s)

// Eventos do app e decisões da equipe, em ordem.
export function linhaDoTempo(f) {
  const { eventos, decisoes } = f.linha_do_tempo
  let relatos = 0
  const itens = eventos.map((e) => {
    if (e.tipo === 'relatado') {
      const r = f.relatos[relatos++]
      const texto = relatos === 1 ? 'Registro criado e enviado para validação.' : 'Mais um relato da mesma ocorrência.'
      return { em: e.criado_em, titulo: relatos === 1 ? 'Relato recebido' : 'Novo relato', sub: data(e.criado_em), texto: r?.criado_em === e.criado_em ? `${texto} Enviado por ${autorCompleto(r.autor)}.` : texto }
    }
    const [titulo, texto] = EVENTOS[e.tipo] ?? [e.tipo, '']
    return { em: e.criado_em, titulo, sub: data(e.criado_em), texto }
  })
  for (const d of decisoes) {
    const mudou = d.de && d.para && d.de !== d.para ? `${doStatus(d.de)} → ${doStatus(d.para)}` : ''
    itens.push({ em: d.criado_em, titulo: d.rotulo || DECISOES[d.acao], sub: `${d.ator_nome ?? 'Sistema'} · ${quando(d.criado_em)}`, texto: [mudou, d.motivo].filter(Boolean).join('\n') })
  }
  itens.sort((a, b) => Date.parse(a.em) - Date.parse(b.em))
  if (f.situacao === 'validacao') itens.push({ titulo: 'Em validação', sub: 'Agora', texto: 'Aguardando verificação da ocorrência.' })
  return itens
}

let aberta = null
// Troca de conta ou perda de acesso: a ficha some na hora, antes de qualquer evento do diálogo.
registrarCache({ clear: () => aberta?.esvaziar() })

// item: { id, … }. sequencia:
//   lugar(item, sinal) → { anterior, proxima: item|null, fora, rotulo }, a posição na lista de onde a ficha veio;
//   aoMostrar(item, lugar) e aoMarcar(id, ligado), opcionais; aoMarcar devolve true se o lugar pode ter mudado.
// modo: 'lista' | 'moderacao' | 'perfil' | 'historico'. contexto(item): o que abre o corpo nos dois últimos.
// foco(item): para onde o foco volta ao fechar. aoSairDaPrimeira(): a ficha do endereço deixou de ser a aberta.
export function abrirFicha(primeiro, {
  modo = 'lista', sequencia, dados, cliente, can, avisar, contexto, foco, aoSairDaPrimeira, importar = () => import('../mapa-base.js'),
}) {
  const controle = new AbortController()
  const sinal = controle.signal
  const daConta = sinalGlobal()
  const lerFicha = criarConsulta(sinal)
  const lerLugar = criarConsulta(sinal)
  const deFora = modo === 'perfil' || modo === 'historico'
  const altera = can('lista', 'w')
  let item = primeiro
  let ficha = null
  let lugar = null
  let aba = ABAS[0]
  let fotos = null
  let mapa = null
  let vez = 0 // cada desenho do corpo; o que chega de um desenho anterior não pinta

  // ===== moldura: fica a mesma, para o foco não se perder ao trocar de ficha =====
  const sheet = no('dialog', deFora ? 'from-member' : null)
  sheet.id = 'sheet'
  sheet.setAttribute('aria-labelledby', 'case-title')
  const protocolo = no('span', 'protocol')
  const marca = no('span')
  marca.hidden = true
  const dispensar = botao('close', icone('x'))
  dispensar.id = 'dismiss'
  dispensar.setAttribute('aria-label', 'Fechar ficha')
  const ferramentas = no('div', 'tools')
  ferramentas.append(marca, dispensar)
  const topo = no('div', 'row')
  if (deFora) {
    const voltar = botao('', icone('arrow-left'), VOLTAR[modo])
    voltar.id = 'back-member'
    voltar.addEventListener('click', () => fechar())
    topo.append(voltar)
  }
  topo.append(protocolo, ferramentas)
  const emblema = no('span', 'emblema')
  const titulo = no('h2', null, 'Abrindo ficha…')
  titulo.id = 'case-title'
  const bairro = no('span')
  const textos = no('div')
  textos.append(titulo, bairro)
  const nome = no('div', 'name')
  nome.append(emblema, textos)
  const resumo = no('div', 'row iconsline')
  const abas = no('div', 'case-tabs')
  for (const t of ABAS) {
    const b = botao('', t)
    b.dataset.pane = t
    b.addEventListener('click', () => { aba = t; pintarCorpo(); b.focus({ preventScroll: true }) })
    abas.append(b)
  }
  const aviso = no('p', 'ficha-aviso')
  aviso.setAttribute('role', 'alert')
  aviso.hidden = true
  const cabeca = no('div', 'shead')
  cabeca.append(topo, nome, resumo, abas, aviso)
  const corpo = no('section', 'casebody')
  const anterior = botao('btn', icone('chevron-left'), 'Anterior')
  anterior.id = 'prevrec'
  const posicao = no('span')
  posicao.setAttribute('role', 'status')
  const proxima = botao('btn', 'Próxima', icone('chevron-right'))
  proxima.id = 'nextrec'
  const pe = no('div', 'row sheetfoot')
  pe.append(anterior, posicao, proxima)
  sheet.append(cabeca, corpo, pe)

  const avisarAqui = (t) => { aviso.textContent = t; aviso.hidden = !t }

  function soltarMidia() {
    vez++
    fotos?.limpar()
    fotos = null
    mapa?.remove()
    mapa = null
  }

  // ===== leitura =====
  async function mostrar(novo) {
    if (novo !== primeiro) aoSairDaPrimeira?.()
    item = novo
    ficha = null
    soltarMidia()
    avisarAqui('')
    corpo.setAttribute('aria-busy', 'true')
    corpo.inert = true // o que ainda está à vista é da ficha anterior: não recebe clique nem texto
    marca.inert = abas.inert = true
    procurarLugar()
    let r
    let erro
    try {
      r = await lerFicha((s) => dados.rpc('admin_ocorrencia_ficha', { p_problema: novo.id }, { sinal: s }))
    } catch (e) { erro = e }
    if (r?.velha || sinal.aborted) return
    corpo.removeAttribute('aria-busy')
    corpo.inert = marca.inert = abas.inert = false
    if (erro) {
      protocolo.textContent = novo.protocolo == null ? '' : protocoloTexto(novo.protocolo)
      titulo.textContent = 'Ficha indisponível'
      bairro.textContent = ''
      emblema.replaceChildren()
      marca.hidden = resumo.hidden = abas.hidden = true
      corpo.replaceChildren(estadoDoErro(erro, () => { corpo.replaceChildren(carregando()); mostrar(novo) }))
      return
    }
    ficha = r.dados
    pintarCabeca()
    pintarCorpo()
  }

  async function procurarLugar() {
    lugar = null
    pintarPe()
    let r
    const meu = item
    try { r = await lerLugar((s) => sequencia.lugar(meu, s)) } catch { r = { dados: { anterior: null, proxima: null, rotulo: 'Posição indisponível' } } }
    if (r.velha || sinal.aborted) return
    lugar = r.dados
    pintarPe()
    sequencia.aoMostrar?.(meu, lugar)
  }

  // Enquanto o lugar não chega, os botões não agem, mas continuam focáveis: quem navega pelo teclado não perde o foco.
  function pintarPe() {
    const focado = document.activeElement
    for (const [b, alvo] of [[anterior, lugar?.anterior], [proxima, lugar?.proxima]]) {
      if (lugar) b.removeAttribute('aria-disabled')
      else b.setAttribute('aria-disabled', 'true')
      b.disabled = Boolean(lugar) && !alvo
    }
    posicao.textContent = lugar?.rotulo ?? '…'
    if ((focado === anterior || focado === proxima) && focado.disabled) [proxima, anterior, dispensar].find((b) => !b.disabled).focus({ preventScroll: true })
  }
  const andar = (lado) => { if (lugar?.[lado]) mostrar(lugar[lado]) }
  anterior.addEventListener('click', () => andar('anterior'))
  proxima.addEventListener('click', () => andar('proxima'))

  // ===== cabeçalho =====
  function pintarCabeca() {
    const f = ficha
    protocolo.textContent = protocoloTexto(f.protocolo)
    titulo.textContent = rotuloCategoria(f.categoria)
    bairro.textContent = f.bairro ?? SEM_BAIRRO
    emblema.replaceChildren(arte(f.categoria))
    const quandoFoi = no('span')
    quandoFoi.append(icone('calendar-days'), quando(f.registrado_em))
    const apoios = no('span')
    apoios.append(icone('users'), contagem(f.apoios, 'apoio', 'apoios'))
    resumo.replaceChildren(etiqueta(f.situacao), quandoFoi, apoios)
    resumo.hidden = abas.hidden = false
    pintarMarca()
  }
  function pintarMarca() {
    marca.hidden = !altera
    if (!altera) return
    const focada = marca.contains(document.activeElement)
    marca.replaceChildren(botaoMarca(ficha.protocolo, ficha.acompanhando, marcar))
    if (focada) marca.children[0].focus({ preventScroll: true })
  }
  async function marcar(b) {
    const dona = ficha
    const { id } = item
    b.setAttribute('aria-busy', 'true')
    avisarAqui('')
    try {
      dona.acompanhando = await acompanhar(dados, id, !dona.acompanhando)
    } catch (e) {
      if (daConta.aborted || e.codigo === 'abortado') return
      if (ficha === dona) { b.removeAttribute('aria-busy'); avisarAqui(e.message) } else avisar(e.message)
      return
    }
    if (daConta.aborted) return
    const mudaLugar = sequencia.aoMarcar?.(id, dona.acompanhando)
    if (ficha !== dona || sinal.aborted) return
    pintarMarca()
    if (!mudaLugar) return
    // Como no kit: quem deixa de caber no filtro (só as que acompanho) fecha a ficha.
    const cabia = lugar && !lugar.fora
    await procurarLugar()
    if (cabia && lugar?.fora && ficha === dona && !rascunhos.get(id)?.texto) fechar()
  }

  // ===== corpo =====
  function pintarCorpo() {
    if (!ficha) return
    soltarMidia()
    for (const b of abas.children) b.setAttribute('aria-pressed', String(b.dataset.pane === aba))
    const partes = { Resumo: pintarResumo, 'Histórico': pintarHistorico, Notas: pintarNotas }[aba]()
    const cabecaDeFora = deFora ? contexto?.(item) : null
    corpo.replaceChildren(...[cabecaDeFora, ...partes].filter(Boolean))
    corpo.scrollTop = 0
    if (aba === 'Resumo') abrirMapa()
  }

  function pintarResumo() {
    const f = ficha
    const partes = []
    if (!deFora) {
      // Sem a fila (lote 05), a ficha não sabe se há item de moderação: só diz o que a situação garante.
      const revisao = no('div')
      revisao.id = 'review-box'
      revisao.hidden = f.situacao !== 'validacao'
      if (!revisao.hidden) {
        const auto = no('div', 'automatic')
        auto.append(no('i'), 'Aguardando validação da comunidade') // o ícone vazio guarda o espaço dele, como no kit
        revisao.append(auto)
      }
      partes.push(revisao)
    }
    fotos = criarFotos(cliente, [...new Set(f.relatos.map((r) => r.foto_path).filter(Boolean))])
    f.relatos.forEach((r, i) => partes.push(pintarRelato(r, i)))

    const ampliar = botao('', icone('maximize-2'), 'Ampliar')
    ampliar.id = 'expand-local'
    ampliar.setAttribute('aria-expanded', 'false')
    const rotulo = no('div', 'row maplabel')
    rotulo.append(no('h3', null, 'Localização'), ampliar)
    const lugarDoMapa = no('div')
    lugarDoMapa.id = 'smallmap'
    ampliar.addEventListener('click', () => {
      const grande = lugarDoMapa.classList.toggle('wide')
      ampliar.setAttribute('aria-expanded', String(grande))
      ampliar.replaceChildren(icone('maximize-2'), grande ? 'Recolher' : 'Ampliar')
      mapa?.resize()
      lugarDoMapa.scrollIntoView({ block: 'nearest' })
    })
    partes.push(rotulo, no('p', null, f.bairro ?? SEM_BAIRRO), lugarDoMapa, no('small', null, 'GeoJundiaí · © OpenStreetMap'))
    if (f.possiveis_duplicatas.length) partes.push(...pintarDuplicatas(f.possiveis_duplicatas))
    return partes
  }

  function pintarRelato(r, i) {
    const bloco = no('div', 'relato')
    const primeiroRelato = i === 0
    bloco.append(no('h3', null, deFora && primeiroRelato ? `Relato original · ${nomeDoAutor(r.autor)}` : primeiroRelato ? 'Relato do morador' : 'Outro relato'))
    if (!primeiroRelato) bloco.append(no('small', null, `${autorCompleto(r.autor)} · ${quando(r.criado_em)}`))
    if (r.oculto) bloco.append(no('small', null, 'Oculto no aplicativo pela moderação.'))
    bloco.append(no('p', 'descricao', r.descricao || 'Sem descrição.'), pintarFoto(r))
    return bloco
  }

  const semFoto = (texto) => { const d = no('div', 'absent'); d.append(icone('image-off'), texto); return d }
  function pintarFoto(r) {
    if (r.autor.excluida) return semFoto('Foto indisponível: conta excluída')
    if (!r.foto_path) return semFoto('Sem foto anexada')
    const minha = vez
    const minhas = fotos
    const lugarDaFoto = no('div')
    const tentar = async () => {
      const b = botao('photo')
      b.setAttribute('aria-label', 'Ampliar foto do relato')
      b.setAttribute('aria-busy', 'true')
      const img = no('img')
      img.alt = ''
      const legenda = no('span')
      legenda.append(icone('expand'), 'Foto do relato')
      b.append(img, legenda)
      b.addEventListener('click', () => ampliarFoto(minhas, r.foto_path))
      lugarDaFoto.replaceChildren(b)
      const abriu = await minhas.por(img, r.foto_path)
      if (abriu == null || minha !== vez) return
      if (abriu) return b.removeAttribute('aria-busy')
      const outra = botao('btn', 'Tentar novamente')
      outra.addEventListener('click', tentar)
      lugarDaFoto.replaceChildren(semFoto('Foto indisponível'), outra)
    }
    tentar()
    return lugarDaFoto
  }

  function ampliarFoto(minhas, caminho) {
    const d = no('dialog', 'fullpic')
    d.setAttribute('aria-label', 'Foto do relato')
    const x = botao('close', icone('x'))
    x.setAttribute('aria-label', 'Fechar foto')
    const linha = no('div', 'row')
    linha.append(no('h3', null, 'Foto do relato'), x)
    const quadro = no('div', 'photo')
    const img = no('img')
    img.alt = 'Foto enviada com o relato'
    quadro.append(img)
    d.append(linha, quadro)
    const fecharFoto = abrirCamada(d, { aoFechar: () => minhas.soltar(img) })
    d.addEventListener('click', fecharFoto) // como no kit: um clique em qualquer lugar fecha
    minhas.por(img, caminho).then((abriu) => { if (abriu === false) quadro.replaceWith(semFoto('Foto indisponível')) })
  }

  async function abrirMapa() {
    const minha = vez
    const caixa = corpo.querySelector('div#smallmap')
    const { lat, lng } = ficha.ponto
    const espera = no('div', 'loading-geo')
    pintarAvisoDoMapa(espera)
    caixa.replaceChildren(espera)
    try {
      const base = await importar()
      if (minha !== vez) return
      caixa.replaceChildren()
      mapa = base.criarMapaDaFicha(caixa, [lng, lat])
    } catch (e) {
      if (minha !== vez) return
      console.error(e)
      pintarAvisoDoMapa(espera, abrirMapa)
      caixa.replaceChildren(espera)
    }
  }

  function pintarDuplicatas(lista) {
    const t = no('h3', null, 'Possíveis duplicatas')
    t.className = 'maplabel'
    return [t, no('p', null, 'Mesma categoria, a até 100 m, ainda sem conserto. A proximidade não prova que é o mesmo problema.'), ...lista.map((x) => {
      const b = botao('duplicata', no('b', null, protocoloTexto(x.protocolo)), etiqueta(x.situacao), no('small', null, `a ${x.distancia_m} m · ${data(x.registrado_em)}`))
      b.addEventListener('click', () => mostrar({ id: x.problema_id, protocolo: x.protocolo }))
      return b
    })]
  }

  function pintarHistorico() {
    const linha = no('div', 'timeline')
    for (const e of linhaDoTempo(ficha)) {
      const d = no('div', 'event')
      d.append(no('b', null, e.titulo), no('small', null, e.sub), no('p', null, e.texto))
      linha.append(d)
    }
    return [no('h3', null, 'Histórico da ocorrência'), linha]
  }

  function pintarNotas() {
    const dona = ficha
    const { id } = item
    const minha = vez
    const naTela = () => minha === vez && !sinal.aborted
    const log = no('div')
    log.id = 'log'
    const pintarLog = () => log.replaceChildren(...(dona.notas.length ? dona.notas.map((n) => {
      const a = no('article')
      a.append(no('small', null, `${n.autor_nome ?? 'Administrador anterior'} · ${quando(n.criado_em)}`), no('p', 'descricao', n.texto))
      return a
    }) : [no('p', null, 'Nenhuma nota ainda.')]))
    pintarLog()
    const partes = [no('h3', null, 'Notas de acompanhamento'), no('p', null, 'Só a equipe vê. Uma nota salva não pode ser editada nem apagada.')]
    if (altera) partes.push(formulario())
    return [...partes, log]

    function formulario() {
      const rascunho = rascunhoDe(dados, id)
      const form = no('form')
      form.id = 'draft'
      const campo = no('textarea')
      campo.required = true
      campo.maxLength = 600
      campo.placeholder = 'Escreva uma observação…'
      campo.setAttribute('aria-label', 'Observação')
      campo.value = rascunho.texto
      const salvar = no('button', 'primary', 'Salvar nota')
      const erro = no('p', 'ficha-aviso')
      erro.setAttribute('role', 'alert')
      const pintarEnvio = () => {
        salvar.disabled = campo.readOnly = rascunho.enviando
        if (rascunho.enviando) salvar.setAttribute('aria-busy', 'true')
        else salvar.removeAttribute('aria-busy')
        erro.textContent = rascunho.erro
        erro.hidden = !rascunho.erro
      }
      // A ficha pode ter sido fechada e reaberta com a nota a caminho: ela entra na que está aberta, uma vez.
      const receber = (nota) => { if (!dona.notas.some((n) => n.criado_em === nota.criado_em && n.texto === nota.texto)) dona.notas.unshift(nota) }
      rascunho.receber = receber
      rascunho.repintar = () => { if (naTela()) { pintarLog(); campo.value = rascunho.texto; pintarEnvio() } }
      pintarEnvio()
      campo.addEventListener('input', () => { rascunho.texto = campo.value })
      form.addEventListener('submit', async (e) => {
        e.preventDefault()
        const texto = rascunho.texto.trim()
        if (rascunho.enviando) return
        if (!texto) { rascunho.erro = 'Escreva a nota antes de salvar.'; pintarEnvio(); return campo.focus() }
        rascunho.enviando = true
        rascunho.erro = ''
        pintarEnvio()
        try {
          const nota = await dados.rpc('admin_nota_adicionar', { p_problema: id, p_texto: texto }, { escrita: true, operacao: rascunho.intencao.operacao(texto) })
          if (daConta.aborted) return
          rascunho.intencao.concluir()
          rascunho.texto = ''
          receber(nota)
          if (rascunho.receber !== receber) rascunho.receber(nota)
        } catch (falha) {
          if (daConta.aborted || falha.codigo === 'abortado') return
          if (falha.codigo === 'operacao_reutilizada') rascunho.intencao.concluir()
          rascunho.erro = falha.message
          if (sinal.aborted || item.id !== id) avisar(`A nota de ${protocoloTexto(dona.protocolo)} não foi salva. O texto ficou na ficha.`)
        } finally {
          rascunho.enviando = false
        }
        rascunho.repintar()
        if (naTela()) campo.focus({ preventScroll: true })
      })
      form.append(campo, erro, salvar)
      return form
    }
  }

  // ===== abrir e fechar =====
  const encerrar = () => { controle.abort(); soltarMidia(); if (aberta === eu) aberta = null }
  const eu = {
    esvaziar() {
      encerrar()
      ficha = lugar = null
      sheet.replaceChildren()
    },
  }
  aberta?.esvaziar()
  aberta = eu
  const fechar = abrirCamada(sheet, {
    foco: () => foco?.(item),
    aoFechar() { encerrar(); aoSairDaPrimeira?.() },
  })
  dispensar.addEventListener('click', fechar)
  sheet.addEventListener('click', (e) => { if (e.target === sheet && e.clientX < sheet.getBoundingClientRect().left) fechar() })
  resumo.hidden = abas.hidden = true
  if (primeiro.protocolo != null) protocolo.textContent = protocoloTexto(primeiro.protocolo)
  corpo.append(carregando())
  mostrar(primeiro)
}
