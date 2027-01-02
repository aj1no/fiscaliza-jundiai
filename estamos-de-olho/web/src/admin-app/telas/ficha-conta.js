// A ficha de uma conta sem ocorrência ligada, ou em observação sem nada pendente: não há ficha de ocorrência para
// abrir, então o mesmo painel lateral mostra o detalhe do item (admin_sinal_detalhe) e a mesma decisão.
// O número da conta abre a atividade dela (telas/conta.js).
import { no } from '../../dom.js'
import { criarConsulta } from '../bloco.js'
import { abrirCamada } from '../dialogo.js'
import { data } from '../formato.js'
import { icone } from '../icones.js'
import { botao, carregando, estadoDoErro } from '../pecas.js'
import { focoDaRevisao, nomeDaConta, notaDaDecisao, pintarRevisao } from './decisao.js'
import { deixarLugar, tomarLugar } from './ficha-aberta.js'

export function abrirConta({ item, conta_id, apelido }, { dados, can, avisar, aoDecidir, foco, reserva }) {
  const controle = new AbortController()
  const ler = criarConsulta(controle.signal)
  const nome = nomeDaConta({ conta_id })
  let resultado = null

  const sheet = no('dialog')
  sheet.id = 'sheet'
  sheet.setAttribute('aria-labelledby', 'case-title')
  const dispensar = botao('close', icone('x'))
  dispensar.id = 'dismiss'
  dispensar.setAttribute('aria-label', 'Fechar ficha')
  const ferramentas = no('div', 'tools')
  ferramentas.append(dispensar)
  const topo = no('div', 'row')
  topo.append(no('span', 'protocol', 'Conta'), ferramentas)
  const figura = no('span', 'act-icon')
  figura.append(icone('user-round'))
  const titulo = no('h2', null, nome)
  titulo.id = 'case-title'
  titulo.tabIndex = -1
  const quem = no('span', null, apelido ?? '')
  const textos = no('div')
  textos.append(titulo, quem)
  const cabecaNome = no('div', 'name')
  cabecaNome.append(figura, textos)
  const aviso = no('p', 'ficha-aviso')
  aviso.setAttribute('role', 'alert')
  aviso.hidden = true
  const cabeca = no('div', 'shead da-conta')
  cabeca.append(topo, cabecaNome, aviso)
  const corpo = no('section', 'casebody')
  corpo.append(carregando())
  sheet.append(cabeca, corpo)

  async function mostrar() {
    aviso.hidden = true
    corpo.setAttribute('aria-busy', 'true')
    corpo.inert = true
    let r
    let erro
    try { r = await ler((sinal) => dados.rpc('admin_sinal_detalhe', { p_item: item }, { sinal })) } catch (e) { erro = e }
    if (r?.velha || controle.signal.aborted) return
    corpo.removeAttribute('aria-busy')
    corpo.inert = false
    const saiu = erro?.codigo === 'nao_encontrado' // liberada: não está mais na fila nem em observação
    if (erro && !saiu) return corpo.replaceChildren(estadoDoErro(erro, () => { titulo.focus({ preventScroll: true }); mostrar() }))
    const d = r?.dados
    if (d?.contas[0]) quem.textContent = [d.contas[0].apelido, 'criada em ' + data(d.contas[0].criada_em)].filter(Boolean).join(' · ')
    const caixa = pintarCaixa(d, saiu)
    corpo.replaceChildren(caixa)
    if (document.activeElement === titulo) focoDaRevisao(caixa)?.focus({ preventScroll: true })
  }
  function pintarCaixa(d, saiu) {
    const caixa = no('div')
    caixa.id = 'review-box'
    const aoDescartar = () => {
      const nova = pintarCaixa(d, saiu)
      corpo.replaceChildren(nova)
      ;(focoDaRevisao(nova) ?? titulo).focus({ preventScroll: true })
    }
    caixa.append(...pintarRevisao({ registro: item, nome, itens: d ? [d] : [], podeDecidir: can('moderacao', 'w'), can, dados, avisar, aoDecidir, aoDescartar, atalhoDe: resultado?.conta_id }))
    if (resultado) caixa.append(notaDaDecisao({ ...resultado, titulo: resultado.objeto === 'penalidade' ? resultado.titulo : `${resultado.titulo} · ${resultado.nome}` }))
    else if (saiu) caixa.append(no('p', null, 'Esta conta não está mais na fila de revisão nem em observação.'))
    return caixa
  }

  const encerrar = () => { controle.abort(); deixarLugar(eu) }
  const eu = {
    id: () => item,
    avisar(t, { certo = false } = {}) { aviso.textContent = t; aviso.hidden = !t; aviso.className = 'ficha-aviso' + (certo ? ' certo' : '') },
    async releu(r, texto) {
      if (r) resultado = r
      titulo.focus({ preventScroll: true })
      await mostrar()
      if (!controle.signal.aborted && !corpo.querySelector('div#review-box')) eu.avisar(texto, { certo: Boolean(r) })
    },
    esvaziar() { encerrar(); sheet.replaceChildren() },
  }
  tomarLugar(eu)
  const fechar = abrirCamada(sheet, { foco, reserva, aoFechar: encerrar })
  dispensar.addEventListener('click', fechar)
  sheet.addEventListener('click', (e) => { if (e.target === sheet && e.clientX < sheet.getBoundingClientRect().left) fechar() })
  mostrar()
}
