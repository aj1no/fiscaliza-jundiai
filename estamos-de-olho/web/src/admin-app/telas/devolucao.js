// Devolver às outras pessoas o que caiu com o banimento de uma conta que depois se excluiu. Não existe no kit: usa as
// peças da revisão (.signal, .decide, .last-review) e o formulário da sanção, com id próprio. A leitura não diz de quem era
// a conta (D9), e a tela também não.
import { no } from '../../dom.js'
import { contagem, rotuloSituacao } from '../formato.js'
import { criarGesto } from '../gesto.js'
import { icone } from '../icones.js'
import { botao, carregando, estadoDoErro } from '../pecas.js'
import { registrarCache, sinalGlobal } from '../sessao.js'
import { LIMITE_MOTIVO, notaDaDecisao } from './decisao.js'
import { dizerAVista, fichaAberta } from './ficha-aberta.js'

const INCERTOS = new Set(['rede', 'desconhecido'])
const MUDOU = new Set(['estado_mudou', 'nao_encontrado', 'operacao_reutilizada'])

// O que a pessoa escreveu, por caso: { problema, motivo, aberto, revisando, enviando, falha, incerta, certa, intencao, repintar }.
// Repetir o que falhou leva a mesma operação. incerta: o que foi dito quando uma resposta se perdeu; até saber o que houve,
// nenhuma recusa seguinte pode dizer que nada foi registrado. certa: o que dizer no lugar se a ficha relida provar que nada
// valeu. repintar(): o formulário à vista. Some na troca de conta.
const rascunhos = registrarCache(new Map())
export const temDevolucaoPorEnviar = (problema) => [...rascunhos.values()].some((r) => r.problema === problema && (r.motivo.trim() || r.enviando))

// "A, B e C"
const juntar = (nomes) => nomes.join(', ').replace(/, ([^,]*)$/, ' e $1')
// Só o que é verdade com um banimento ou com vários: a queda pode ter vindo do outro, e devolver um pode não bastar.
// situacao: a de agora. A ocorrência pode ter voltado, ou mudado, por outro caminho depois da queda.
export function textosDoCaso(c, situacao) {
  const publicada = situacao === 'aberto' || situacao === 'resolvido'
  const consertada = situacao === 'resolvido'
  const agora = rotuloSituacao(situacao)
  const mudou = c.publicacao ? situacao !== 'validacao' : consertada // a situação já é outra: o que caiu é dito "na época"
  const houve = c.publicacao
    ? !mudou
      ? c.conserto ? 'O conserto deixou de valer, e a ocorrência voltou a aguardar validação.' : 'A ocorrência deixou de estar publicada e voltou a aguardar validação.'
      : `${c.conserto ? 'O conserto deixou de valer, e a' : 'A'} ocorrência deixou de estar publicada na época. A situação atual dela é ${agora}.`
    : mudou ? `O conserto deixou de valer na época. A situação atual da ocorrência é ${agora}.` : 'O conserto deixou de valer.'
  const jaVoltou = (c.publicacao && publicada) || (c.conserto && consertada)
  const volta = [c.publicacao && !publicada && 'a publicação', c.conserto && !consertada && 'o conserto',
    c.pontos && (jaVoltou ? 'os pontos que ainda faltarem às outras pessoas' : 'os pontos das outras pessoas')].filter(Boolean)
  const verbo = volta.length > 1 || c.pontos ? 'voltam' : 'volta'
  return {
    explica: `Uma conta que participou desta ocorrência foi banida e, depois, excluída. ${houve}`,
    perderam: c.pontos ? `${contagem(c.pessoas, 'pessoa perdeu', 'pessoas perderam')} ${contagem(c.pontos, 'ponto', 'pontos')} aqui${mudou ? ' na época' : ''}.` : 'Não há pontos de outras pessoas a devolver aqui.',
    outro: c.outro_banimento ? 'Outra conta banida também participou desta ocorrência. Só esta devolução pode não bastar.' : null,
    volta: [
      'A contribuição da conta excluída volta a contar.' + (volta.length ? ` Se com ela houver o mínimo exigido, ${verbo} ${juntar(volta)}.` : ''),
      ...(c.outras ? ['O mesmo vale para outras ocorrências de que essa conta participou.'] : []),
    ],
    // De volta ao mapa: a publicação caiu, e a situação de agora é Em aberto ou Resolvido. O servidor não diz por qual caminho.
    naoVolta: [
      'A conta excluída, os pontos e as fotos dela.',
      ...(c.publicacao && publicada ? ['Se a ocorrência voltou pelas respostas dos moradores e agora passar a valer pelos relatos, os pontos dessas respostas saem.'] : []),
    ],
    depois: 'O que a equipe ou os moradores decidiram depois continua valendo.',
  }
}
export function resultadoDaDevolucao(r, c) {
  const [de, para] = [r.situacao_antes, r.situacao].map(rotuloSituacao)
  const mudaram = r.ocorrencias_mudaram ? contagem(r.ocorrencias_mudaram, 'ocorrência mudou', 'ocorrências mudaram') : 'nenhuma ocorrência mudou'
  const pontos = r.pontos ? `${contagem(r.pessoas, 'pessoa recebeu', 'pessoas receberam')} ${contagem(r.pontos, 'ponto', 'pontos')}` : 'nenhum ponto voltou agora'
  // De pé tudo o que caiu, o servidor apaga a queda guardada: desfazer o outro banimento já não tem o que trazer de volta aqui.
  const falta = (c.publicacao && !['aberto', 'resolvido'].includes(r.situacao)) || (c.conserto && r.situacao !== 'resolvido')
  return {
    titulo: 'Devolução registrada',
    efeito: [
      de === para ? `Esta ocorrência continua ${para}.` : `Esta ocorrência passou de ${de} para ${para}.`,
      de === para && falta && c.outro_banimento && 'Outra conta banida também participou dela: se esse banimento for desfeito, a ocorrência será reavaliada.',
      `No total, ${mudaram} de situação e ${pontos}.`,
    ].filter(Boolean).join(' '),
  }
}

// problema: o id. nome: o protocolo. situacao: a da ficha. feita: a devolução que acabou de ser registrada nesta ficha. naTela(): a ficha ainda é a
// mesma. focar(): a ficha foi relida por causa desta caixa, e o foco espera por ela. aoMudar(): o que está na tela de trás mudou.
// desdizer(antes, agora): se a ficha ainda diz antes no aviso, passa a dizer agora.
// Registrada, ou com o caso mudado (resultado nulo), a ficha desta ocorrência é relida inteira, se estiver aberta: devolveu().
// Devolve uma caixa, vazia sem caso nenhum.
export function pintarDevolucao({ problema, nome, situacao, dados, avisar, feita, naTela, focar = () => false, aoMudar, desdizer }) {
  const caixa = no('div')
  caixa.id = 'devolucao'
  if (feita) caixa.append(notaDaDecisao(feita))
  const lugar = no('div')
  caixa.append(lugar)
  ler()
  return caixa

  async function ler() {
    let r
    try { r = await dados.rpc('admin_devolucao_ocorrencia', { p_problema: problema }) } catch (e) {
      if (!naTela() || e.codigo === 'abortado') return
      const s = no('div', 'signal')
      s.append(no('p', null, 'Não foi possível conferir se há algo a devolver.'), estadoDoErro(e, () => { lugar.replaceChildren(carregando()); ler() }))
      return lugar.replaceChildren(s)
    }
    if (!naTela()) return
    // o servidor disse que o caso mudou, e ele ainda está aqui: nenhuma tentativa valeu, nem a de resposta perdida
    for (const [k, x] of rascunhos) {
      if (!x.certa || !r.casos.some((c) => c.caso === k)) continue
      if (x.falha) { desdizer?.(x.falha, x.certa); x.falha = x.certa }
      x.certa = ''
    }
    const nos = r.casos.flatMap((c, i) => pintarCaso(c, r.pode_devolver, 'devolver-' + (i + 1)))
    // o caso já não existe, e havia algo escrito, enviado ou não: a pessoa vê o que escreveu, e a ficha fica livre.
    // Uma ocorrência pode ter mais de um caso: o título só vale sem nenhum à vista.
    for (const [k, x] of rascunhos) {
      if (x.problema !== problema || x.enviando || !x.motivo.trim() || r.casos.some((c) => c.caso === k)) continue
      rascunhos.delete(k)
      nos.push(notaDaDecisao({ titulo: r.casos.length ? null : 'Não há mais o que devolver aqui', efeito: x.falha || x.incerta, motivo: 'Motivo que você escreveu: ' + x.motivo.trim() }))
    }
    const comFoco = focar()
    lugar.replaceChildren(...nos)
    if (comFoco) (caixa.querySelector('.last-review') ?? caixa.querySelector('textarea'))?.focus({ preventScroll: true })
  }

  function pintarCaso(c, pode, id) {
    const t = textosDoCaso(c, situacao)
    const s = no('div', 'signal')
    const b = no('b')
    b.append(icone('undo-2'), 'Banimento de uma conta já excluída')
    s.append(b, ...[t.explica, t.perderam, t.outro].filter(Boolean).map((x) => no('p', null, x)))
    if (!pode) return [s]
    const botoes = no('div', 'decide')
    const espaco = no('div')
    const abrirBotao = botao('btn', icone('undo-2'), 'Devolver aos moradores')
    botoes.append(abrirBotao)
    const r = rascunhos.get(c.caso) ?? { problema, motivo: '', aberto: false, revisando: false, enviando: false, falha: '', incerta: '', certa: '', intencao: dados.intencao() }
    rascunhos.set(c.caso, r)
    const abrir = (comFoco) => {
      r.aberto = true
      botoes.hidden = true
      const f = formulario(c, t, r, id, () => {
        Object.assign(r, { motivo: '', aberto: false, revisando: false, falha: '' })
        espaco.replaceChildren()
        botoes.hidden = false
        abrirBotao.focus({ preventScroll: true })
      })
      espaco.replaceChildren(f.form)
      if (comFoco) { f.campo.focus({ preventScroll: true }); f.form.scrollIntoView({ block: 'start' }) }
    }
    abrirBotao.addEventListener('click', () => abrir(true))
    if (r.aberto) abrir(false)
    return [s, botoes, espaco]
  }

  // id: só deste caso. Na mesma ficha podem estar abertos o formulário da Moderação e o de outro caso.
  function formulario(c, t, r, id, aoCancelar) {
    const form = no('form', 'sanction-form')
    form.id = id
    const x = botao('close', icone('x'))
    x.setAttribute('aria-label', 'Cancelar devolução')
    x.addEventListener('click', aoCancelar)
    const topo = no('div', 'row')
    topo.append(no('h3', null, 'Devolver aos moradores'), x)
    const lista = (titulo, itens) => {
      const d = no('div', 'evidencia')
      d.append(no('b', null, titulo), ...itens.map((i) => no('p', null, i)))
      return d
    }
    const campo = no('textarea')
    Object.assign(campo, { maxLength: LIMITE_MOTIVO, rows: 3, required: true, placeholder: 'Explique por que o banimento foi um engano…', value: r.motivo })
    campo.setAttribute('aria-describedby', id + '-help')
    const rotulo = no('label', null, 'Motivo da devolução')
    rotulo.append(campo)
    const quantos = no('span')
    const ajuda = no('small', 'row')
    ajuda.id = id + '-help'
    ajuda.append(no('span', null, 'Fica no histórico administrativo. Não diga de quem era a conta.'), quantos)
    const campos = no('div', 'edit-fields')
    campos.append(lista('O que volta', [...t.volta, t.outro].filter(Boolean)), lista('O que não volta', t.naoVolta), no('p', null, t.depois), rotulo, ajuda)
    const motivo = no('p')
    const confirma = no('div', 'confirm-penalty')
    confirma.append(no('b', null, 'Devolver aos moradores?'), motivo, no('small', null, 'Vale uma vez só e não pode ser desfeito.'))
    const falha = no('p', 'exp-erro')
    falha.setAttribute('role', 'alert')
    const voltar = botao('btn cancel-penalty')
    const seguir = no('button', 'primary')
    seguir.type = 'submit'
    const pe = no('div', 'decide')
    pe.append(voltar, seguir)
    form.append(topo, campos, confirma, falha, pe)
    const gesto = criarGesto(form)
    let trocou = false
    const pintar = () => {
      campos.hidden = r.revisando
      confirma.hidden = !r.revisando
      motivo.textContent = r.motivo.trim()
      quantos.textContent = `${campo.value.length}/${LIMITE_MOTIVO}`
      falha.textContent = r.falha
      voltar.textContent = r.revisando ? 'Editar' : 'Cancelar'
      seguir.textContent = r.revisando ? 'Confirmar devolução' : 'Revisar devolução'
      seguir.disabled = r.enviando || !r.motivo.trim()
      voltar.disabled = x.disabled = r.enviando
      if (r.enviando) form.setAttribute('aria-busy', 'true')
      else form.removeAttribute('aria-busy')
    }
    // Como em sancao.js: Cancelar apaga o que foi escrito e, na volta da revisão, também espera, à vista. Editar não.
    const etapa = (revisando) => { Object.assign(r, { revisando, falha: '' }); trocou = true; pintar(); gesto.nova(revisando ? [] : [voltar]) }
    voltar.addEventListener('click', (e) => {
      if (r.revisando) { etapa(false); return campo.focus() }
      if (!trocou || gesto.vale(e)) aoCancelar()
    })
    campo.addEventListener('input', () => { Object.assign(r, { motivo: campo.value, falha: '' }); pintar() })
    seguir.addEventListener('click', (e) => { if (!gesto.vale(e)) e.preventDefault() })
    form.addEventListener('submit', (e) => {
      e.preventDefault()
      if (r.enviando || !r.motivo.trim()) return
      if (r.revisando) return enviar(c, r)
      etapa(true)
      voltar.focus()
    })
    // Como em decisao.js: pinta o formulário à vista, e só toma o foco de quem está nele ou o perdeu. Falso se ele já saiu.
    r.repintar = () => {
      if (!form.isConnected) return false
      const tinhaFoco = form.contains(document.activeElement)
      pintar()
      if (tinhaFoco || document.activeElement === document.body) voltar.focus({ preventScroll: true })
      return true
    }
    pintar()
    return { form, campo }
  }

  // A resposta pode chegar com a ficha fechada ou em outra ocorrência.
  async function enviar(c, r) {
    const daConta = sinalGlobal()
    // A pessoa pode ter saído e voltado durante o envio, até sem passar pelo Resumo: vale a ficha aberta agora.
    const relerAVista = (resultado, texto, deFora) => {
      const ficha = fichaAberta()
      if (ficha?.id() !== problema) return false
      ficha.devolveu(resultado, texto, deFora)
      return true
    }
    const args = { p_problema: problema, p_caso: c.caso, p_motivo: r.motivo.trim(), p_estado: c.estado }
    Object.assign(r, { enviando: true, falha: '', certa: '' })
    r.repintar()
    let resposta
    try {
      resposta = await dados.rpc('admin_devolver_banimento', args, { escrita: true, operacao: r.intencao.operacao(JSON.stringify(args)) })
    } catch (e) {
      if (daConta.aborted || e.codigo === 'abortado') return
      const incerta = r.incerta || INCERTOS.has(e.codigo)
      const certa = `A devolução não foi registrada. ${e.message}`
      const texto = incerta ? `Não foi possível confirmar se a devolução foi registrada. ${e.message}` : certa
      const deFora = `${nome}: ${texto}`
      Object.assign(r, { enviando: false, falha: texto, incerta: incerta ? texto : '' })
      if (MUDOU.has(e.codigo)) {
        // o caso à vista não vale mais: a ficha inteira é relida, com o motivo guardado
        r.intencao.concluir()
        Object.assign(r, { revisando: false, incerta: '', certa: incerta ? certa : '' })
        aoMudar?.()
        if (relerAVista(null, texto, deFora)) return
      }
      if (!r.repintar()) dizerAVista(deFora, {}, avisar)
      return
    }
    if (daConta.aborted) return
    r.intencao.concluir()
    rascunhos.delete(c.caso)
    const resultado = { ...resultadoDaDevolucao(resposta, c), motivo: args.p_motivo }
    aoMudar?.()
    const deFora = `${resultado.titulo}: ${nome}. ${resultado.efeito}`
    if (!relerAVista(resultado, `${resultado.titulo}. ${resultado.efeito}`, deFora)) dizerAVista(deFora, { certo: true }, avisar)
  }
}
