// A atividade de uma conta (kit: accountLink, inspectAccount e accountMap, dash.js:947-1148; captura 12): a lista em quatro
// abas e, no mapa, os trechos de um dia. Só relatos e confirmações de conserto têm ponto; "Eu também vi" fica na lista.
// O mapa é de telas/conta-mapa.js, o mesmo do perfil. A atividade registra uma consulta: é lida uma vez por abertura.
import { no } from '../../dom.js'
import { arte, etiqueta } from '../detalhe.js'
import { abrirCamada } from '../dialogo.js'
import { SEM_BAIRRO, dataDoDia, hora, numero, protocoloTexto, rotuloCategoria } from '../formato.js'
import { icone } from '../icones.js'
import { botao, carregando, estadoDoErro, vazio } from '../pecas.js'
import { registrarCache } from '../sessao.js'
import { DIAS, SUMIU, TIPOS, criarMapaDaAtividade, lerAtividade } from './conta-mapa.js'
import { nomeDoAutor, quando } from './ficha-linha.js'

const ABAS = [
  ['Tudo', () => true, (c) => c.relatos + c.confirmacoes + c.apoios],
  ['Relatos', (e) => e.tipo === 'relato', (c) => c.relatos],
  ['Confirmações', (e) => e.tipo !== 'relato', (c) => c.confirmacoes + c.apoios],
  ['Ligadas ao alerta', (e) => e.alerta, (_c, pontas) => pontas.size],
]
const DE_QUEM = 'Descrição da ocorrência, do primeiro relato à vista. Pode ser de outra pessoa.'

// ===== os botões que a abrem =====
const parar = (agir) => (e) => { e.stopPropagation?.(); agir() }
export function botaoDaConta(conta, abrir) {
  const nome = nomeDoAutor(conta)
  const b = botao('account-link', icone('user-round'), nome, icone('arrow-up-right'))
  b.setAttribute('aria-label', 'Ver histórico da ' + nome.replace(/^C/, 'c'))
  b.addEventListener('click', parar(abrir))
  return b
}
export function botaoDoTrecho(conta, abrir) {
  const b = botao('travel-link', icone('map'), 'Ver trecho')
  b.setAttribute('aria-label', 'Ver trecho no mapa da ' + nomeDoAutor(conta).replace(/^C/, 'c'))
  b.addEventListener('click', parar(abrir))
  return b
}

// Troca de conta ou perda de acesso: o conteúdo some na hora, antes do evento do diálogo.
let aberta = null
registrarCache({ clear: () => aberta?.esvaziar() })

// conta: { conta_id, apelido }. alerta: { rotulo, dia, evidencia }, o motivo da revisão, se houver.
// trecho: { de_evento, ate_evento }, o que levou à revisão; a evidência do alerta é a dele. direto: abre no mapa, nele.
// principal: { rotulo, agir }, o botão do rodapé; sem ele, volta à ficha de onde veio.
export function abrirAtividade(conta, { dados, alerta = null, trecho = null, direto = false, principal = { rotulo: 'Voltar à ficha' }, foco, reserva, importar }) {
  if (aberta) return
  const controle = new AbortController()
  let atividade = null
  let aba = 0
  let noMapa = direto
  let seguir = false

  // ===== moldura =====
  const d = no('dialog')
  d.id = 'account-review'
  d.setAttribute('aria-labelledby', 'account-title')
  const figura = no('div', 'avatar')
  figura.append(icone('user-round'))
  const titulo = no('h2', null, nomeDoAutor(conta))
  titulo.id = 'account-title'
  titulo.tabIndex = -1
  const textos = no('div')
  textos.append(no('small', null, ['Histórico da conta', conta.apelido].filter(Boolean).join(' · ')), titulo)
  const nome = no('div', 'name')
  nome.append(figura, textos)
  const trocar = botao('')
  trocar.id = 'switchActivity'
  trocar.addEventListener('click', () => { noMapa = !noMapa; pintar() })
  const dispensar = botao('close', icone('x'))
  dispensar.setAttribute('aria-label', 'Fechar histórico')
  const ferramentas = no('div', 'tools')
  ferramentas.append(trocar, dispensar)
  const topo = no('div', 'row')
  topo.append(nome, ferramentas)
  const cabeca = no('div', 'acct-head')
  cabeca.append(topo)
  const diaDoAlerta = no('small')
  const evidencia = no('p')
  if (alerta) {
    const linha = no('div')
    linha.append(icone('shield-alert'), no('b', null, alerta.rotulo))
    if (alerta.dia) linha.append(diaDoAlerta)
    diaDoAlerta.textContent = alerta.dia ? dataDoDia(alerta.dia) : ''
    const caixa = no('div', 'acct-alert')
    caixa.append(linha)
    if (alerta.evidencia && !trecho) evidencia.textContent = alerta.evidencia + '.'
    if (alerta.evidencia || trecho) caixa.append(evidencia)
    cabeca.append(caixa)
  }
  const abas = no('div', 'case-tabs')
  const totais = ABAS.map(([rotulo], i) => {
    const total = no('b', null, '—')
    const b = botao('', rotulo + ' ', total)
    b.dataset.group = String(i)
    b.addEventListener('click', () => { aba = i; pintar() })
    abas.append(b)
    return total
  })
  cabeca.append(abas)
  const lista = no('section', 'acct-list')
  lista.setAttribute('aria-label', 'Atividades da conta')
  const recorte = no('small', null, `Últimos ${DIAS} dias · Todos os bairros`)
  const agir = botao('primary', principal.rotulo, icone('arrow-right'))
  const pe = no('div', 'row acct-foot')
  pe.append(recorte, agir)
  d.append(cabeca, lista, pe)

  const mapa = criarMapaDaAtividade({ conta_id: conta.conta_id, dados, sinal: controle.signal, direto, importar, aoPintar: () => { lista.scrollTop = 0 } })

  // ===== leitura =====
  async function ler() {
    pintar()
    let r
    let erro
    try { r = await lerAtividade(dados, conta.conta_id, controle.signal) } catch (e) { erro = e }
    if (controle.signal.aborted) return
    if (erro) {
      lista.removeAttribute('aria-busy')
      return lista.replaceChildren(estadoDoErro(erro, () => { titulo.focus({ preventScroll: true }); ler() }))
    }
    atividade = r
    const { alvo, sumiu, pontas } = mapa.receber(r, trecho)
    if (trecho) evidencia.textContent = sumiu ? SUMIU : alerta?.evidencia ? alerta.evidencia + '.' : ''
    if (alvo) diaDoAlerta.textContent = dataDoDia(alvo.dia) // o sinal pode ter sido gravado em outro dia
    ABAS.forEach(([, , contar], i) => { totais[i].textContent = numero(contar(r.contagens, pontas)) })
    if (r.total > r.itens.length) recorte.append(no('br'), `Na lista, as ${numero(r.itens.length)} mais recentes de ${numero(r.total)}`)
    pintar()
  }

  // ===== desenho =====
  function pintar() {
    mapa.soltar()
    d.classList.toggle('is-geo', noMapa)
    trocar.replaceChildren(icone(noMapa ? 'list' : 'map'), noMapa ? 'Ver lista' : 'Ver mapa')
    for (const b of abas.children) b.setAttribute('aria-pressed', String(b.dataset.group === String(aba)))
    if (!atividade) { lista.setAttribute('aria-busy', 'true'); return lista.replaceChildren(carregando()) }
    lista.removeAttribute('aria-busy')
    const itens = atividade.itens.filter(ABAS[aba][1])
    if (!itens.length) {
      // As deste tipo podem ser mais velhas que as que o servidor mandou.
      const { itens: vieram, total, contagens } = atividade
      const fora = total > vieram.length && ABAS[aba][2](contagens, mapa.pontas()) > 0
      return lista.replaceChildren(vazio(fora ? `Nenhuma atividade deste tipo entre as ${numero(vieram.length)} mais recentes.` : 'Nenhuma atividade neste grupo.'))
    }
    lista.replaceChildren(...(noMapa ? mapa.pintar(itens, ABAS[aba][1], aba === 0 || aba === 3) : pintarLista(itens)))
    lista.scrollTop = 0
  }

  function pintarLista(itens) {
    return itens.flatMap((e, i) => [...(itens[i - 1]?.dia === e.dia ? [] : [no('h3', null, dataDoDia(e.dia))]), linhaDaLista(e)])
  }
  function linhaDaLista(e) {
    const t = TIPOS[e.tipo]
    const resumo = no('summary')
    const desenho = no('span', 'act-icon t' + t.tom)
    desenho.append(icone(t.icone))
    const oque = no('span', 'act-name')
    oque.append(no('b', null, t.nome), no('small', null, `${rotuloCategoria(e.categoria)} · ${e.bairro ?? SEM_BAIRRO}`))
    resumo.append(no('time', null, hora(e.criado_em)), desenho, oque)
    if (e.alerta) {
      const marca = no('span', 'alert-tag')
      marca.append(icone('flag'), 'Alerta')
      resumo.append(marca)
    }
    resumo.append(no('span', 'act-id', protocoloTexto(e.protocolo)), icone('chevron-down'))
    const onde = no('div', 'name')
    onde.append(arte(e.categoria), e.bairro ?? SEM_BAIRRO, etiqueta(e.situacao))
    const corpo = no('div', 'act-body')
    // Só no relato o texto é da própria conta: nos outros, a tela não pode deixar parecer que é.
    corpo.append(onde, ...(e.tipo !== 'relato' && e.descricao ? [no('small', null, DE_QUEM)] : []), ...(e.oculto ? [no('small', null, 'Oculto no aplicativo pela moderação.')] : []), no('p', null, e.descricao || 'Sem descrição.'), no('small', null, `${protocoloTexto(e.protocolo)} · Registrado em ${quando(e.registrado_em)}`))
    const linha = no('details', 'activity')
    linha.append(resumo, corpo)
    return linha
  }

  // ===== abrir e fechar =====
  const encerrar = () => { controle.abort(); mapa.soltar(); if (aberta === eu) aberta = null }
  const eu = { esvaziar() { encerrar(); seguir = false; d.replaceChildren() } }
  aberta = eu
  const fechar = abrirCamada(d, { foco, reserva, aoFechar() { encerrar(); if (seguir) principal.agir?.() } })
  dispensar.addEventListener('click', fechar)
  agir.addEventListener('click', () => { seguir = true; fechar() })
  ler()
}
