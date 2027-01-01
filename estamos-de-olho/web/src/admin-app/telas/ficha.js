// A ficha única da ocorrência (kit: showRecord, dash.js:795-880; capturas 08 e 33), a mesma para a lista, o
// histórico e as próximas telas. Cada admin_ocorrencia_ficha registra uma consulta (D22): por isso a ficha lê
// uma vez por abertura, não busca as vizinhas antes e não relê depois de gravar nota ou acompanhamento.
// Só uma decisão da moderação a relê (telas/decisao.js, em #review-box): o que ela mostrava deixou de valer.
import { no } from '../../dom.js'
import { criarConsulta } from '../bloco.js'
import { arte, etiqueta } from '../detalhe.js'
import { abrirCamada } from '../dialogo.js'
import { SEM_BAIRRO, contagem, data, protocoloTexto, rotuloCategoria } from '../formato.js'
import { criarFotos } from '../fotos-admin.js'
import { icone } from '../icones.js'
import { botao, carregando, estadoDoErro, pintarAvisoDoMapa } from '../pecas.js'
import { registrarCache, sinalGlobal } from '../sessao.js'
import { focoDaRevisao, notaDaDecisao, pintarRevisao, temDecisaoPorEnviar } from './decisao.js'
import { pintarDevolucao, temDevolucaoPorEnviar } from './devolucao.js'
import { deixarLugar, dizerFalha, fichaAberta, tomarLugar } from './ficha-aberta.js'
import { autorCompleto, nomeDoAutor, pintarLinhaDoTempo, quando, rotuloDaDecisao } from './ficha-linha.js'
import { falhaDaNota, juntarNotas, pintarNotas, temRascunho } from './ficha-notas.js'

const ABAS = ['Resumo', 'Histórico', 'Notas']
const VOLTAR = { historico: 'Voltar ao histórico', perfil: 'Voltar ao perfil', par: 'Voltar ao mapa' }

// ===== acompanhar =====
// Uma intenção por ocorrência: repetir o que falhou leva a mesma operação. Some na troca de conta.
const seguindo = registrarCache(new Map())
export async function acompanhar(dados, id, ligado) {
  if (!seguindo.has(id)) seguindo.set(id, dados.intencao())
  const intencao = seguindo.get(id)
  try {
    const r = await dados.rpc('admin_acompanhar', { p_problema: id, p_ligado: ligado }, { escrita: true, operacao: intencao.operacao(String(ligado)) })
    intencao.concluir()
    fichaAberta()?.marcou?.(id, r.acompanhando)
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

export { dizerFalha }
const falhaAoAcompanhar = (protocolo, e) => ({ minha: e.message, outra: `O acompanhamento de ${protocoloTexto(protocolo)} não mudou. ${e.message}` })

// item: { id, … }. sequencia:
//   lugar(item, sinal) → { anterior, proxima: item|null, fora, rotulo }, a posição na lista de onde a ficha veio;
//   aoMostrar(item, lugar) e aoMarcar(id, ligado), opcionais; aoMarcar devolve true se o lugar pode ter mudado.
// modo: 'lista' | 'moderacao' | 'perfil' | 'historico' | 'par' (as duas de uma recorrência). contexto(item): o que abre o corpo nos três
// últimos.
// foco(item): para onde o foco volta ao fechar; reserva(): para onde, se quem abriu também sumiu.
// ler(item, sinal): a ficha deste item, ou { indisponivel: o texto que diz por quê }; o histórico lê a da decisão.
// abaInicial: a aba aberta primeiro. aoDecidir(): uma decisão mudou o que está atrás da ficha.
// aoSairDaPrimeira(): a ficha do endereço deixou de ser a aberta.
export function abrirFicha(primeiro, {
  modo = 'lista', sequencia, dados, ler = (i, s) => dados.rpc('admin_ocorrencia_ficha', { p_problema: i.id }, { sinal: s }), cliente, can, avisar, contexto, foco, reserva, aoSairDaPrimeira, aoDecidir, abaInicial = ABAS[0], importar = () => import('../mapa-base.js'),
}) {
  const controle = new AbortController()
  const sinal = controle.signal
  const daConta = sinalGlobal()
  const lerFicha = criarConsulta(sinal)
  const lerLugar = criarConsulta(sinal)
  const deFora = Object.hasOwn(VOLTAR, modo)
  const altera = can('lista', 'w')
  let item = primeiro
  let ficha = null
  let lugar = null
  let aba = abaInicial
  let velha = null // depois de uma decisão, com outra aba à vista: Resumo espera a releitura. { erro } se ela falhou
  // { texto, certo, naCaixa }: a decisão, ou a devolução, que a releitura do Resumo ainda não mostrou. naCaixa: a recusa da
  // devolução, que só aparece quando a caixa dela também é lida.
  let porDizer = null
  let resultado = null // a decisão que acabou de ser registrada aqui
  let devolvida = null // a devolução que acabou de ser registrada aqui (telas/devolucao.js)
  let focoNaDevolucao = false // a ficha foi relida por causa dela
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
    const voltar = botao('', icone('arrow-left'), modo === 'par' && !can('mapa', 'r') ? 'Voltar às recorrências' : VOLTAR[modo])
    voltar.id = 'back-member'
    voltar.addEventListener('click', () => fechar())
    topo.append(voltar)
  }
  topo.append(protocolo, ferramentas)
  const emblema = no('span', 'emblema')
  const titulo = no('h2', null, 'Abrindo ficha…')
  titulo.id = 'case-title'
  titulo.tabIndex = -1 // recebe o foco quando o botão que trocou a ficha deixa de existir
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
  const repetirLugar = botao('', 'Tentar novamente')
  repetirLugar.id = 'retry-place'
  repetirLugar.hidden = true
  const meio = no('div', 'lugar')
  meio.append(posicao, repetirLugar)
  const proxima = botao('btn', 'Próxima', icone('chevron-right'))
  proxima.id = 'nextrec'
  const pe = no('div', 'row sheetfoot')
  pe.append(anterior, meio, proxima)
  sheet.append(cabeca, corpo, pe)

  // certo: o que deu certo não sai na cor de erro.
  const avisarAqui = (t, { certo = false } = {}) => { aviso.textContent = t; aviso.hidden = !t; aviso.className = 'ficha-aviso' + (certo ? ' certo' : '') }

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
    if (novo !== item) resultado = devolvida = null
    const dela = novo === item ? null : porDizer // foi para outra ficha antes de ver o que aconteceu
    item = novo
    ficha = velha = null
    soltarMidia()
    avisarAqui(dela?.texto ?? '', dela ?? {})
    if (dela) porDizer = null
    corpo.setAttribute('aria-busy', 'true')
    corpo.inert = true // o que ainda está à vista é da ficha anterior: não recebe clique nem texto
    marca.inert = abas.inert = true
    procurarLugar()
    let r
    let erro
    try {
      r = await lerFicha((s) => ler(novo, s))
    } catch (e) { erro = e }
    if (r?.velha || sinal.aborted) return
    corpo.removeAttribute('aria-busy')
    corpo.inert = marca.inert = abas.inert = false
    const falta = r?.dados?.indisponivel
    if (erro || falta) {
      protocolo.textContent = novo.protocolo == null ? '' : protocoloTexto(novo.protocolo)
      titulo.textContent = 'Ficha indisponível'
      bairro.textContent = ''
      emblema.replaceChildren()
      marca.hidden = resumo.hidden = abas.hidden = true
      // O que se sabe de quem abriu a ficha (a decisão, no histórico) continua à vista; sem a ficha, não há o que tentar de novo.
      corpo.replaceChildren(...(falta
        ? [contexto?.(novo), no('p', null, falta)].filter(Boolean)
        : [estadoDoErro(erro, () => { corpo.replaceChildren(carregando()); titulo.focus({ preventScroll: true }); mostrar(novo) })]))
      return
    }
    ficha = r.dados
    juntarNotas(novo.id, ficha)
    if (aviso.hidden) avisarAqui(falhaDaNota(novo.id))
    pintarCabeca()
    pintarCorpo()
  }

  // Uma decisão chegou com a pessoa em Histórico ou Notas: a ficha é relida por baixo. O campo da nota, com o texto e
  // o foco, fica como está; Resumo não mostra o caso antigo enquanto isso. Se a releitura falha, o Histórico e o
  // cabeçalho também não.
  async function relerPorBaixo() {
    // antiga: já se sabe que o que está à vista não vale. Vale até uma releitura dar certo.
    const minha = velha = { antiga: Boolean(velha?.antiga) }
    procurarLugar()
    let r
    let erro
    try { r = await lerFicha((s) => ler(item, s)) } catch (e) { erro = e }
    if (r?.velha || velha !== minha || sinal.aborted) return
    if (erro) { velha = { erro, antiga: true }; resumo.hidden = true } else {
      velha = null
      Object.assign(ficha, r.dados) // o mesmo objeto: a aba Notas à vista escreve nele
      juntarNotas(item.id, ficha)
      pintarCabeca()
    }
    if (aba !== 'Notas') pintarCorpo()
  }

  async function procurarLugar() {
    lugar = null
    pintarPe()
    let r
    const meu = item
    try { r = await lerLugar((s) => sequencia.lugar(meu, s)) } catch { r = { dados: { anterior: null, proxima: null, falhou: true, rotulo: 'Posição indisponível' } } }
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
    if (lugar) repetirLugar.hidden = !lugar.falhou
    const perdeu = focado === repetirLugar ? repetirLugar.hidden : (focado === anterior || focado === proxima) && focado.disabled
    if (perdeu) [proxima, anterior, dispensar].find((b) => !b.disabled).focus({ preventScroll: true })
  }
  const andar = (lado) => { if (lugar?.[lado]) mostrar(lugar[lado]) }
  anterior.addEventListener('click', () => andar('anterior'))
  proxima.addEventListener('click', () => andar('proxima'))
  repetirLugar.addEventListener('click', () => { if (lugar) procurarLugar() })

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
    marca.hidden = !altera || ficha.acompanhando == null // null: a prévia "Ver como" não sabe
    if (marca.hidden) return marca.replaceChildren()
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
      b.removeAttribute('aria-busy')
      dizerFalha(id, falhaAoAcompanhar(dona.protocolo, e), avisar)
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
    if (cabia && lugar?.fora && ficha === dona && !temRascunho(id) && !temDecisaoPorEnviar(id) && !temDevolucaoPorEnviar(id)) fechar()
  }

  // ===== corpo =====
  function pintarCorpo() {
    if (!ficha) return
    soltarMidia()
    for (const b of abas.children) b.setAttribute('aria-pressed', String(b.dataset.pane === aba))
    if (velha && (aba === 'Resumo' || (velha.antiga && aba === 'Histórico'))) {
      corpo.replaceChildren(velha.erro ? estadoDoErro(velha.erro, () => { relerPorBaixo(); pintarCorpo(); titulo.focus({ preventScroll: true }) }) : carregando())
      return
    }
    const partes = { Resumo: pintarResumo, 'Histórico': () => pintarLinhaDoTempo(ficha), Notas: abaDeNotas }[aba]()
    const cabecaDeFora = deFora ? contexto?.(item) : null
    corpo.replaceChildren(...[cabecaDeFora, ...partes].filter(Boolean))
    corpo.scrollTop = 0
    if (aba === 'Resumo') abrirMapa()
  }

  function abaDeNotas() {
    const minha = vez
    return pintarNotas({
      dados, id: item.id, ficha, altera, avisar: avisarAqui,
      naTela: () => minha === vez && !sinal.aborted,
      aoSalvar: (id) => fichaAberta()?.salvou?.(id),
      aoDesistir: (falha) => { if (aviso.textContent === falha) avisarAqui('') },
      aoFalhar: (id, jo) => dizerFalha(id, { minha: falhaDaNota(id), outra: `A nota de ${jo} não foi salva. O texto ficou na ficha dela.` }, avisar),
    })
  }

  // O que a moderação sabe da ocorrência. Sem moderação R (moderacao nula), só o que a situação e em_analise garantem.
  function pintarModeracao() {
    const f = ficha
    const m = can('moderacao', 'r') ? f.moderacao : null
    const caixa = no('div')
    caixa.id = 'review-box'
    if (m) {
      caixa.append(...pintarRevisao({
        registro: item.id, nome: protocoloTexto(f.protocolo), itens: m.itens, podeDecidir: m.pode_decidir && can('moderacao', 'w'), can,
        relatos: f.relatos, dados, avisar, aoDecidir, atalhoDe: resultado?.conta_id,
        aoDescartar() {
          const nova = pintarModeracao()
          caixa.replaceWith(nova)
          ;(focoDaRevisao(nova) ?? titulo).focus({ preventScroll: true })
        },
      }))
      const nota = notaDaUltima(f)
      if (nota) caixa.append(nota)
      if (caixa.children.length) return caixa
    }
    const texto = f.em_analise ? 'Aguardando análise da equipe' : f.situacao === 'validacao' ? 'Aguardando validação da comunidade' : m ? 'Sem pendências de moderação' : null
    caixa.hidden = !texto
    if (texto) {
      const auto = no('div', 'automatic')
      auto.append(no('i'), texto) // o ícone vazio guarda o espaço dele, como no kit
      caixa.append(auto)
    }
    return caixa
  }
  function notaDaUltima(f) {
    if (resultado?.titulo) {
      const titulo = resultado.objeto === 'conta' ? `${resultado.titulo} · ${resultado.nome}` : resultado.titulo
      return notaDaDecisao({ ...resultado, titulo })
    }
    const u = f.linha_do_tempo.decisoes.reduce((a, d) => (!a || Date.parse(d.criado_em) >= Date.parse(a.criado_em) ? d : a), null)
    if (u) return notaDaDecisao({ titulo: rotuloDaDecisao(u), efeito: resultado?.efeito, motivo: u.motivo, sub: `${u.ator_nome ?? 'Sistema'} · ${quando(u.criado_em)}` })
    return resultado ? notaDaDecisao({ titulo: 'Decisão registrada', efeito: resultado.efeito, motivo: resultado.motivo }) : null
  }

  function pintarResumo() {
    const f = ficha
    const partes = []
    if (!deFora) {
      const revisao = pintarModeracao()
      partes.push(revisao)
      if (can('penalidades', 'r')) partes.push(pintarADevolver())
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

  // Só aparece alguma coisa se um banimento de conta já excluída derrubou esta ocorrência.
  function pintarADevolver() {
    const minha = vez
    return pintarDevolucao({
      problema: item.id, nome: protocoloTexto(ficha.protocolo), situacao: ficha.situacao, dados, avisar, feita: devolvida,
      naTela: () => minha === vez && !sinal.aborted,
      focar() { if (porDizer?.naCaixa) porDizer = null; const f = focoNaDevolucao && document.activeElement === titulo; focoNaDevolucao = false; return f },
      aoMudar: () => aoDecidir?.(),
      desdizer: (antes, agora) => { if (aviso.textContent === antes) avisarAqui(agora) },
    })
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
    if (r.autor.excluida) return semFoto('Conta excluída: fotos não são exibidas')
    if (!r.foto_path) return semFoto('Sem foto anexada')
    const minha = vez
    const minhas = fotos
    const lugarDaFoto = no('div')
    // O botão com o foco sai da tela: quem entra no lugar dele o recebe.
    const trocar = (...nos) => {
      const tinhaFoco = lugarDaFoto.contains(document.activeElement)
      lugarDaFoto.replaceChildren(...nos)
      if (tinhaFoco) nos.at(-1).focus({ preventScroll: true })
    }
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
      trocar(b)
      const abriu = await minhas.por(img, r.foto_path)
      if (abriu == null || minha !== vez) return
      if (abriu) return b.removeAttribute('aria-busy')
      const outra = botao('btn', 'Tentar novamente')
      outra.addEventListener('click', tentar)
      trocar(semFoto('Foto indisponível'), outra)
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
      b.addEventListener('click', () => { titulo.focus({ preventScroll: true }); mostrar({ id: x.problema_id, protocolo: x.protocolo }) })
      return b
    })]
  }

  // ===== abrir e fechar =====
  const encerrar = () => { controle.abort(); soltarMidia(); deixarLugar(eu) }
  // Duas respostas na mesma releitura: a segunda não apaga a primeira.
  const guardarAviso = (novo) => (porDizer = porDizer ? { texto: `${porDizer.texto} ${novo.texto}`, certo: porDizer.certo && novo.certo, naCaixa: porDizer.naCaixa || novo.naCaixa } : novo)
  const eu = {
    id: () => item.id,
    avisar: avisarAqui,
    salvou(id) { if (ficha && id === item.id) juntarNotas(id, ficha) },
    marcou(id, ligado) { if (ficha && id === item.id) { ficha.acompanhando = ligado; pintarMarca() } },
    async releu(r, texto) {
      if (r) resultado = r
      if (aba !== 'Resumo' && ficha) { avisarAqui(texto, { certo: Boolean(r) }); return relerPorBaixo() }
      titulo.focus({ preventScroll: true })
      const minha = item
      const meu = guardarAviso({ texto, certo: Boolean(r) })
      await mostrar(minha)
      if (porDizer !== meu) return // já dito: em outra ficha ou, com esta fechada, fora dela
      porDizer = null
      if (!sinal.aborted && !corpo.querySelector('div#review-box')) avisarAqui(texto, { certo: Boolean(r) })
      if (document.activeElement === titulo && !sinal.aborted) focoDaRevisao(corpo.querySelector('div#review-box'))?.focus({ preventScroll: true })
    },
    // deFora: o mesmo texto, com o protocolo, para quem sai antes de a releitura mostrar o resultado.
    async devolveu(r, texto, deFora) {
      if (r) devolvida = r
      const dizer = () => avisarAqui(texto, { certo: Boolean(r) })
      if (aba !== 'Resumo' && ficha) { dizer(); return relerPorBaixo() }
      titulo.focus({ preventScroll: true })
      focoNaDevolucao = aba === 'Resumo'
      const minha = item
      const meu = guardarAviso({ texto: deFora, certo: Boolean(r), naCaixa: !r })
      await mostrar(minha)
      if (porDizer !== meu) return // como em releu
      const caixa = corpo.querySelector('div#devolucao')
      if (!r && caixa) return // a caixa ainda está sendo lida: focar() diz quando a recusa apareceu
      porDizer = null
      if (!sinal.aborted && !caixa) dizer()
    },
    esvaziar() {
      porDizer = null
      encerrar()
      ficha = lugar = null
      sheet.replaceChildren()
    },
  }
  tomarLugar(eu)
  const fechar = abrirCamada(sheet, {
    foco: () => foco?.(item),
    reserva,
    aoFechar() {
      encerrar()
      aoSairDaPrimeira?.()
      if (porDizer) avisar(porDizer.texto)
      porDizer = null
    },
  })
  dispensar.addEventListener('click', fechar)
  sheet.addEventListener('click', (e) => { if (e.target === sheet && e.clientX < sheet.getBoundingClientRect().left) fechar() })
  resumo.hidden = abas.hidden = true
  if (primeiro.protocolo != null) protocolo.textContent = protocoloTexto(primeiro.protocolo)
  corpo.append(carregando())
  mostrar(primeiro)
}
