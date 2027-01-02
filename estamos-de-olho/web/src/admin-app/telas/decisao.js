// A decisão da moderação dentro da ficha (kit: moderation, dash.js:721-803). O servidor diz o que está pendente, o que
// dá para decidir, o rótulo e o efeito de cada decisão (D14); aqui só se escolhe, se escreve o motivo e se envia o
// estado como veio. O motivo por enviar fica em memória, por alvo, até a troca de conta: a resposta pode chegar com a
// ficha fechada, reaberta ou em outra ocorrência.
import { no } from '../../dom.js'
import { contagem, data, diaDe, numero, protocoloTexto, rotuloSituacao } from '../formato.js'
import { criarGesto } from '../gesto.js'
import { icone } from '../icones.js'
import { penalidadeAtiva, verPenalidades } from '../penalidade.js'
import { botao } from '../pecas.js'
import { registrarCache, sinalGlobal } from '../sessao.js'
import { textoDoTrecho } from '../trecho.js'
import { abrirAtividade, botaoDaConta, botaoDoTrecho } from './conta.js'
import { dizerFalha, fichaAberta } from './ficha-aberta.js'
import { nomeDoAutor, quando } from './ficha-linha.js'
import { PADRAO_DA_SANCAO, SANCOES, formularioDaSancao, resultadoDaSancao, textoDaAtiva } from './sancao.js'

export const LIMITE_MOTIVO = 500
// Os cartões da fila, na ordem do kit; a posição é a cor (q0 a q3).
export const TIPOS_DA_FILA = [['validacao', 'Validações', 'clock-3'], ['conta', 'Contas suspeitas', 'user-round-search'], ['denuncia', 'Denúncias', 'flag'], ['fraude', 'Fraudes e duplicidades', 'copy']]
export const nomeDoTipo = (tipo) => TIPOS_DA_FILA.find(([t]) => t === tipo)?.[1] ?? 'Outros'
export const iconeDaFila = ({ tipo, causa }) => (causa === 'deslocamento' ? 'route' : TIPOS_DA_FILA.find(([t]) => t === tipo)?.[2] ?? 'history')
// O nome de uma conta na moderação, em texto. Onde ele abre a atividade da conta, é contaQueAbre.
export const nomeDaConta = (c) => (c.excluida ? 'Conta excluída' : nomeDoAutor(c))
const contaQueAbre = (c, abrir) => (c.excluida ? [nomeDaConta(c)] : [botaoDaConta(c, abrir), ...(c.apelido ? [' · ' + c.apelido] : [])])

const ROTULOS_CONTA = { liberada: 'Conta liberada', mantida: 'Observação mantida', sem_restricao: 'Sinal revisado, sem restrição', colocada: 'Conta colocada em observação' }
export const rotuloDaRevisao = (r) => r.rotulo ?? ROTULOS_CONTA[r.decisao] ?? 'Conta revisada'

// Como cada decisão se apresenta. A que não está aqui aparece com o rótulo do servidor, num botão comum.
const JEITO = {
  aprovar: { classe: 'primary', icone: 'check', confirma: 'Confirmar aprovação' },
  continua: { classe: 'primary', icone: 'check', confirma: 'Confirmar análise' },
  dispensar: { classe: 'primary', icone: 'check', confirma: 'Confirmar dispensa' },
  liberar: { classe: 'primary', confirma: 'Confirmar decisão' },
  recusar: { classe: 'btn refuse', icone: 'x', confirma: 'Confirmar recusa', perigo: true },
  ocultar: { classe: 'btn refuse', icone: 'x', confirma: 'Confirmar ocultação', perigo: true },
  resolvido: { status: true, confirma: 'Confirmar resolução' },
  falso: { status: true, confirma: 'Confirmar decisão', perigo: true },
}
const jeitoDe = (d) => JEITO[d] ?? { classe: 'btn', confirma: 'Confirmar decisão' }
// O título do formulário na análise de publicação é o do kit. Nos outros casos, o rótulo do servidor.
const TITULOS_DA_PUBLICACAO = { aprovar: 'Aprovar relato', recusar: 'Recusar relato' }
const STATUS = 'status' // o botão "Alterar status", que reúne as decisões com `status`

// Depois destes erros, o que a ficha mostra não vale mais.
const RELER = new Set(['estado_mudou', 'nao_elegivel', 'nao_encontrado', 'decisao_invalida', 'alvo_da_equipe', 'ja_penalizada'])

// Sem resposta certa: o servidor pode ter gravado a decisão e a resposta ter se perdido. Nunca "não foi registrada".
const INCERTOS = new Set(['rede', 'desconhecido'])

// ===== motivos por enviar =====
// chave → { registro, escolha, decisao, motivo, intencao, enviando, falha, falhaInteira (fora do formulário), repintar, e os dias da suspensão }. escolha: o botão clicado.
const rascunhos = registrarCache(new Map())
const doRegistro = (registro) => [...rascunhos].filter(([, r]) => r.registro === registro)
function rascunhoDe(chave, registro, dados) {
  if (!rascunhos.has(chave)) rascunhos.set(chave, { registro, escolha: null, decisao: null, motivo: '', intencao: dados.intencao(), enviando: false, falha: '', repintar: null, ...PADRAO_DA_SANCAO })
  return rascunhos.get(chave)
}
// Cancelar esquece o motivo, e não a operação: se a resposta de um envio se perdeu, repeti-lo igual leva a mesma.
const esquecer = (r) => Object.assign(r, { escolha: null, decisao: null, motivo: '', falha: '', ...PADRAO_DA_SANCAO })
export const temDecisaoPorEnviar = (registro) => doRegistro(registro).some(([, r]) => r.motivo.trim() || r.enviando)

// ===== textos =====
const metros = (m) => (m >= 1000 ? numero(Math.round(m / 100) / 10) + ' km' : numero(m) + ' m')
export function textoDaEvidencia({ regra, evidencia: e = {} }) {
  if (regra === 'deslocamento' && e.metros != null && e.minutos != null) return textoDoTrecho(e)
  const partes = []
  if (e.acoes != null) partes.push(contagem(e.acoes, 'ação', 'ações'))
  if (e.confirmacoes != null) partes.push(contagem(e.confirmacoes, 'confirmação', 'confirmações') + ' no dia')
  if (e.metros != null) partes.push(metros(e.metros))
  if (e.contas != null) partes.push(contagem(e.contas, 'conta', 'contas'))
  if (e.ocorrencias != null) partes.push(contagem(e.ocorrencias, 'ocorrência', 'ocorrências') + (regra === 'grupinho' ? ' em comum' : ''))
  const texto = partes.join(' · ')
  return e.minutos == null ? texto : [texto, contagem(e.minutos, 'minuto', 'minutos')].filter(Boolean).join(' em ')
}
function textoDoResultado(objeto, r, nome) {
  if (objeto === 'penalidade') return { ...resultadoDaSancao(r, nome), conta_id: r.conta_id }
  if (objeto === 'conta') return { titulo: r.rotulo, efeito: r.efeito }
  if (objeto === 'relato') {
    return { titulo: r.decisao === 'ocultado' ? 'Relato ocultado' : 'Denúncia dispensada', efeito: contagem(r.denuncias_encerradas, 'denúncia encerrada', 'denúncias encerradas') + '.' }
  }
  const [de, para] = [r.situacao_painel_antes, r.situacao_painel_depois].map(rotuloSituacao)
  return { titulo: null, efeito: de === para ? `A situação continua ${para}.` : `A situação passou de ${de} para ${para}.` }
}

// ===== envio =====
// A resposta vale para quem está à vista agora: a ficha deste registro é relida, e a tela de trás, sempre.
async function enviar(r, { objeto, rpc, args, nome }, { dados, avisar, aoDecidir }) {
  if (r.enviando) return
  const daConta = sinalGlobal()
  const minhaFicha = () => { const f = fichaAberta(); return f?.id() === r.registro ? f : null }
  Object.assign(r, { enviando: true, falha: '' })
  r.repintar?.()
  let resposta
  try {
    resposta = await dados.rpc(rpc, args, { escrita: true, operacao: r.intencao.operacao(JSON.stringify([rpc, args])) })
  } catch (e) {
    if (daConta.aborted || e.codigo === 'abortado') return
    r.enviando = false
    const incerta = INCERTOS.has(e.codigo)
    if (e.codigo === 'dias_invalidos') r.revisando = false
    r.falha = incerta ? 'Não foi possível confirmar se a decisão foi registrada. ' + e.message : e.message
    const minha = r.falhaInteira = incerta ? r.falha : `A decisão não foi registrada. ${e.message}`
    const outra = `${incerta ? `Não foi possível confirmar se a decisão sobre ${nome} foi registrada.` : `A decisão sobre ${nome} não foi registrada.`} ${e.message} O motivo ficou na ficha.`
    if (RELER.has(e.codigo) || e.codigo === 'operacao_reutilizada') r.intencao.concluir()
    const reler = RELER.has(e.codigo)
    const ficha = minhaFicha()
    if (reler || incerta) aoDecidir?.()
    if (ficha && reler) return ficha.releu(null, outra)
    if (ficha && r.naTela?.()) {
      r.repintar()
      if (incerta && objeto === 'penalidade') r.reconferir()
      return
    }
    dizerFalha(r.registro, { minha, outra }, avisar)
    return
  }
  if (daConta.aborted) return
  r.intencao.concluir()
  const resultado = { ...textoDoResultado(objeto, resposta, nome), motivo: args.p_motivo, objeto, nome }
  for (const [k, v] of rascunhos) if (v === r) rascunhos.delete(k)
  aoDecidir?.()
  const ficha = minhaFicha()
  const texto = `Decisão registrada: ${objeto === 'penalidade' ? resultado.titulo : nome}. ${resultado.efeito}`.trim()
  if (ficha) return ficha.releu(resultado, texto)
  if (fichaAberta()) fichaAberta().avisar(texto, { certo: true })
  else avisar(texto)
}

// ===== o bloco =====
function botaoDasPenalidades(conta_id) {
  const b = botao('btn', 'Ver penalidades da conta')
  b.addEventListener('click', () => verPenalidades(conta_id))
  return b
}
// conta_id: a conta que acabou de receber uma penalidade.
export function notaDaDecisao({ titulo, efeito, motivo, sub, conta_id }) {
  const n = no('div', 'last-review')
  n.setAttribute('role', 'status')
  n.tabIndex = -1
  if (titulo) n.append(no('b', null, titulo))
  for (const t of [efeito, motivo]) if (t) n.append(no('p', null, t))
  if (sub) n.append(no('small', null, sub))
  if (conta_id) n.append(botaoDasPenalidades(conta_id))
  return n
}

// registro: o id da ficha (ocorrência ou item de conta). nome: como dizer dela em outro lugar. relatos: os da ficha.
// can: as permissões da sessão, para suspender e banir (Penalidades), que não dependem de decidir na Moderação.
// atalhoDe: a conta que já tem o atalho para Penalidades no resultado, logo abaixo.
// aoDecidir(): a decisão mudou o que está na tela de trás. aoDescartar(): o bloco precisa ser refeito. Devolve os nós, sem nada quando não há item nem motivo por enviar.
export function pintarRevisao({ registro, nome, itens, podeDecidir, can, relatos = [], dados, avisar, aoDecidir, aoDescartar, atalhoDe = null }) {
  const alvos = []
  const comSancao = new Set() // a conta que está em dois itens tem um bloco de sanção só
  const explicadas = new Set() // e diz uma vez só o que a observação faz
  const partes = itens.flatMap(pintarItem)
  // Um motivo escrito para um item que saiu da fila não some sem a pessoa saber.
  for (const [chave, r] of doRegistro(registro)) {
    if (alvos.some((a) => a.chave === chave) || r.enviando || !r.motivo.trim()) continue
    const d = notaDaDecisao({ titulo: 'Este caso não está mais na fila', efeito: r.falha, motivo: 'Motivo que você escreveu: ' + r.motivo.trim() })
    const descartar = botao('btn', 'Descartar')
    descartar.addEventListener('click', () => { rascunhos.delete(chave); aoDescartar() })
    d.append(descartar)
    partes.push(d)
  }
  return partes

  function pintarItem(item) {
    const sinal = no('div', 'signal')
    const b = no('b')
    // Uma conta em observação pode não ter motivo gravado: vale o nome da fila, como na lista.
    b.append(icone(iconeDaFila(item)), item.causa_rotulo ?? nomeDoTipo(item.tipo))
    sinal.append(b, ...(item.explicacao ? [no('p', null, item.explicacao)] : []))
    if (item.denuncias) sinal.append(...pintarDenuncias(item))
    // Uma conta suspeita: tudo na mesma caixa. Numa fraude, uma caixa por conta.
    if (item.tipo === 'conta' && item.contas.length === 1) return pintarConta(item, item.contas[0], sinal)
    if (item.contas.length) return [sinal, ...item.contas.flatMap((c) => pintarConta(item, c))]
    const doRelato = item.objeto_tipo === 'relato'
    return [sinal, ...pintarDecisoes(item.item, item.decisoes_permitidas, (d, motivo) => ({
      objeto: item.objeto_tipo, nome,
      rpc: doRelato ? 'admin_decidir_relato' : 'admin_decidir_problema',
      args: {
        ...(doRelato ? { p_relato: item.objeto_id } : { p_problema: item.objeto_id, p_motivo_fila: item.motivo_fila }),
        p_decisao: d.decisao, p_motivo: motivo, p_estado_esperado: item.estado_esperado,
      },
    }), undefined, item.motivo_fila === 'publicacao' ? TITULOS_DA_PUBLICACAO : undefined)]
  }

  function pintarDenuncias({ denuncias, objeto_id }) {
    const relato = relatos.length > 1 && relatos.find((r) => r.relato_id === objeto_id)
    const quantas = contagem(denuncias.quantidade, 'denúncia', 'denúncias')
    return [
      no('p', null, quantas + (relato ? ` sobre o relato de ${nomeDoAutor(relato.autor)}, de ${quando(relato.criado_em)}` : '')),
      ...denuncias.motivos.map((m) => no('p', 'descricao', `${data(m.criado_em)} · ${m.motivo || 'Sem motivo escrito.'}`)),
    ]
  }

  // A atividade por cima da ficha: fechar volta para o botão ou, se a ficha foi refeita, para o título dela.
  // s: o sinal que explica por que a conta está em revisão; sem ele, a atividade abre sem motivo.
  function verAtividade(c, s = null, direto = false) {
    const { de_evento, ate_evento } = s?.regra === 'deslocamento' ? s.evidencia : {}
    abrirAtividade(c, {
      dados, direto, trecho: ate_evento ? { de_evento, ate_evento } : null, reserva: () => document.querySelector('h2#case-title'),
      alerta: s && { rotulo: s.rotulo, dia: diaDe(s.criado_em), evidencia: textoDaEvidencia(s) || null },
    })
  }
  function pintarSinal(s, semTitulo, c) {
    const d = no('div', 'evidencia')
    d.append(...(semTitulo ? [] : [no('b', null, s.rotulo)]), no('p', null, [textoDaEvidencia(s), 'Alerta de ' + quando(s.criado_em)].filter(Boolean).join(' · ')))
    if (s.regra === 'deslocamento' && !c.excluida) d.append(botaoDoTrecho(c, () => verAtividade(c, s, true)))
    if (s.contas_ligadas.length) {
      const com = no('p', null, 'Com ')
      s.contas_ligadas.forEach((l, i) => com.append(...(i ? [', '] : []), ...contaQueAbre(l, () => verAtividade(l))))
      d.append(com)
    }
    if (s.ocorrencias.length) d.append(no('p', null, 'Em ' + s.ocorrencias.map((o) => protocoloTexto(o.protocolo)).join(', ')))
    return d
  }
  function pintarConta(item, c, daCausa = null) {
    const caixa = daCausa ?? no('div', 'signal')
    const b = no('b', daCausa ? 'conta' : null)
    // O sinal que explica a linha da fila: com vários deslocamentos, o do trecho que ela mostra.
    const t = item.deslocamento
    const doItem = c.sinais.filter((s) => s.regra === item.causa)
    const principal = doItem.find((s) => t && s.evidencia.de_evento === t.de_evento && s.evidencia.ate_evento === t.ate_evento) ?? doItem[0] ?? c.sinais[0]
    b.append(...(c.excluida ? [icone('user-round')] : []), ...contaQueAbre(c, () => verAtividade(c, principal)))
    caixa.append(b, no('p', null, [c.em_observacao ? (c.observacao_desde ? 'Em observação desde ' + data(c.observacao_desde) : 'Em observação') : 'Não está em observação', c.da_equipe && 'Pessoa da equipe'].filter(Boolean).join(' · ')))
    if (c.em_observacao && !explicadas.has(c.conta_id)) {
      explicadas.add(c.conta_id)
      caixa.append(no('p', null, 'As contribuições desta conta não contam para publicar ou resolver ocorrências.'))
    }
    const sinais = c.sinais.map((s) => pintarSinal(s, Boolean(daCausa) && c.sinais.length === 1 && s.rotulo === item.causa_rotulo, c))
    if (!sinais.length) caixa.append(no('p', null, 'Nenhum sinal por revisar.'))
    caixa.append(...sinais.slice(0, 3))
    if (sinais.length > 3) {
      const resto = no('details')
      resto.append(no('summary', null, `Mais ${contagem(sinais.length - 3, 'sinal', 'sinais')}`), ...sinais.slice(3))
      caixa.append(resto)
    }
    const u = c.ultima_revisao
    if (u) caixa.append(no('p', 'descricao', `Última revisão da conta: ${rotuloDaRevisao(u)}, em ${quando(u.criado_em)}.${u.motivo ? ' Motivo: ' + u.motivo : ''}`))
    const qual = (d) => (d.sinais.length && d.sinais.length < c.sinais.length ? ` Vale para ${d.sinais.length} de ${c.sinais.length} sinais.` : '')
    return [caixa, ...pintarDecisoes(`${item.item}|${c.conta_id}`, c.decisoes_permitidas, (d, motivo) => ({
      objeto: 'conta', nome: nomeDaConta(c), rpc: 'admin_decidir_conta',
      args: { p_usuario: c.conta_id, p_decisao: d.decisao, p_motivo: motivo, p_sinais: d.sinais, p_estado_esperado: c.estado_esperado },
    }), (d) => `A decisão se aplica à conta ${nomeDaConta(c).replace(/^Conta /, '')}. ${d.efeito}${qual(d)}`, undefined, sancoesDe(c, caixa))]
  }

  // O que dá para fazer com a penalidade desta conta: null se nada aparece. Pessoa da equipe não pode ser punida.
  function sancoesDe(c, caixa) {
    if (!can('penalidades', 'r') || c.excluida || comSancao.has(c.conta_id)) return null
    comSancao.add(c.conta_id)
    const altera = can('penalidades', 'w')
    if (altera && c.da_equipe) caixa.append(no('p', null, 'Desative o acesso desta pessoa à equipe antes de suspender ou banir a conta.'))
    return { conta: c, caixa, altera: altera && !c.da_equipe }
  }

  // Os botões e o formulário de um alvo. pedir(decisão, motivo): a chamada inteira. sancoes: ver sancoesDe.
  function pintarDecisoes(chave, doServidor, pedir, efeitoDe = (d) => d.efeito, titulos = {}, sancoes = null) {
    const permitidas = podeDecidir ? doServidor : []
    if (!permitidas.length && !sancoes) return []
    const alvo = { chave, fechar }
    alvos.push(alvo)
    const botoes = no('div', 'decide')
    const lugar = no('div')
    const deStatus = permitidas.filter((d) => jeitoDe(d.decisao).status)
    const diretas = permitidas.filter((d) => !jeitoDe(d.decisao).status)
    const ordem = (d) => (jeitoDe(d.decisao).classe === 'primary' ? 0 : 1)
    const opcoes = [
      ...diretas.sort((a, b) => ordem(a) - ordem(b)).map((d) => ({ escolha: d.decisao, rotulo: d.rotulo, ...jeitoDe(d.decisao) })),
      ...(deStatus.length ? [{ escolha: STATUS, rotulo: 'Alterar status', classe: 'btn', icone: 'sliders-horizontal' }] : []),
    ]
    for (const o of opcoes) botoes.append(botaoDe(o))
    function botaoDe(o) {
      const b = botao(o.classe, ...(o.icone ? [icone(o.icone)] : []), o.rotulo)
      b.dataset.escolha = o.escolha
      b.addEventListener('click', () => {
        // Um formulário por vez: com um envio no caminho, os outros esperam.
        if (doRegistro(registro).some(([, r]) => r.enviando)) return
        for (const a of alvos) if (a !== alvo) a.fechar({ guardar: true })
        const r = rascunhoDe(chave, registro, dados)
        Object.assign(r, { escolha: o.escolha, decisao: o.escolha === STATUS ? null : o.escolha, falha: '', revisando: false })
        abrir(r, true)
      })
      return b
    }
    let sancao = null // { ativa, agora }: o que se sabe da penalidade da conta
    if (sancoes) prepararSancoes()
    const guardado = rascunhos.get(chave)
    if (guardado?.escolha && !SANCOES[guardado.escolha]) {
      // A decisão que estava aberta pode ter deixado de existir: o motivo fica, e a pessoa escolhe de novo.
      if (opcoes.some((o) => o.escolha === guardado.escolha)) abrir(guardado, false)
      else { guardado.escolha = guardado.decisao = null; if (guardado.falha) lugar.append(no('p', 'exp-erro', guardado.falha)) }
    }
    botoes.hidden = botoes.hidden || !botoes.children.length
    return [botoes, lugar]

    // A sanção que estava aberta deixou de caber: diz o que houve com ela. O motivo fica guardado.
    function encerrarSancao(r) {
      const tinhaFoco = lugar.contains(document.activeElement)
      lugar.replaceChildren()
      if (r.falha) {
        const p = no('p', 'exp-erro', r.falhaInteira)
        p.setAttribute('role', 'alert')
        p.tabIndex = -1
        lugar.append(p)
        if (tinhaFoco) p.focus({ preventScroll: true })
      }
      Object.assign(r, { escolha: null, decisao: null, falha: '', revisando: false })
    }
    // Só oferece o que cabe depois de saber da penalidade em vigor. O servidor confere de novo. Também roda depois
    // de uma resposta perdida: a sanção pode ter valido.
    async function prepararSancoes() {
      const { conta, caixa, altera } = sancoes
      const antes = sancao
      sancao = null
      sancoes.nos?.forEach((n) => n.remove())
      const aviso = no('div', 'penalidade')
      sancoes.nos = [aviso]
      aviso.setAttribute('role', 'status')
      if (altera) aviso.append(no('p', null, 'Conferindo penalidades…'))
      caixa.append(aviso)
      const r = () => { const x = rascunhos.get(chave); return SANCOES[x?.escolha] ? x : null }
      if (!altera && r() && !r().enviando) encerrarSancao(r())
      const daConta = sinalGlobal()
      const velha = () => daConta.aborted || !aviso.isConnected // a ficha foi redesenhada: outra conferência vale
      let nova
      try { nova = await penalidadeAtiva(dados, conta.conta_id) } catch (e) {
        if (velha() || e.codigo === 'abortado') return
        const outra = botao('btn', 'Tentar novamente')
        outra.addEventListener('click', prepararSancoes)
        return aviso.replaceChildren(no('p', null, 'Não foi possível conferir se a conta já tem penalidade.'), outra)
      }
      if (velha()) return
      sancao = nova
      const { ativa } = sancao
      aviso.replaceChildren(...(ativa ? [no('p', null, textoDaAtiva(ativa)), ...(atalhoDe === conta.conta_id ? [] : [botaoDasPenalidades(conta.conta_id)])] : []))
      if (!altera) return
      const cabem = Object.keys(SANCOES).filter((k) => !ativa || (k === 'banir' && ativa.tipo === 'suspensao'))
      if (cabem.length) {
        const caixaDelas = no('div', 'sanctions')
        caixaDelas.append(...cabem.map((k) => botaoDe({ escolha: k, ...SANCOES[k] })))
        sancoes.nos.push(caixaDelas)
        botoes.append(caixaDelas)
      }
      const aberta = r()
      if (aberta && (cabem.includes(aberta.escolha) || aberta.enviando)) {
        const f = lugar.querySelector('form')
        if (f && antes?.ativa?.penalidade_id === ativa?.penalidade_id) return // nada mudou: o formulário fica como está
        return abrir(aberta, document.activeElement?.id === 'case-title' || Boolean(f?.contains(document.activeElement)))
      }
      if (aberta) encerrarSancao(aberta)
      if (!lugar.querySelector('form')) botoes.hidden = !botoes.children.length
    }

    // guardar: a pessoa abriu outra decisão, sem cancelar esta. O que escreveu volta quando reabrir.
    function fechar({ guardar = false } = {}) {
      const r = rascunhos.get(chave)
      if (r && guardar) Object.assign(r, { escolha: null, decisao: null })
      else if (r) esquecer(r)
      lugar.replaceChildren()
      botoes.hidden = !botoes.children.length
    }

    // Sem saber da penalidade, os botões da sanção não estão lá: o foco vai para o título da ficha.
    function focoNoBotao(escolha) { ([...botoes.querySelectorAll('button')].find((b) => b.dataset.escolha === escolha) ?? document.querySelector('h2#case-title'))?.focus({ preventScroll: true }) }
    function abrirSancao(r, comFoco) {
      const { conta } = sancoes
      const escolha = r.escolha
      const f = formularioDaSancao(r, {
        nome: nomeDaConta(conta), apelido: conta.apelido, ...sancao, limite: LIMITE_MOTIVO,
        aoCancelar() { if (r.enviando) return; fechar(); focoNoBotao(escolha) },
        aoConfirmar: (dias, motivo) => enviar(r, {
          objeto: 'penalidade', nome: nomeDaConta(conta), rpc: 'admin_penalidade_aplicar',
          args: { p_usuario: conta.conta_id, p_tipo: escolha === 'banir' ? 'banimento' : 'suspensao', p_dias: dias, p_motivo: motivo },
        }, { dados, avisar, aoDecidir }),
      })
      r.naTela = () => f.form.isConnected
      r.repintar = () => {
        if (!f.form.isConnected) return
        const tinhaFoco = f.form.contains(document.activeElement)
        f.pintar()
        if (tinhaFoco || document.activeElement === document.body) f.foco().focus({ preventScroll: true })
      }
      r.reconferir = prepararSancoes
      lugar.replaceChildren(f.form)
      if (comFoco) f.entrar()
    }

    function abrir(r, comFoco) {
      botoes.hidden = true
      if (SANCOES[r.escolha]) return abrirSancao(r, comFoco)
      const form = no('form')
      form.id = 'decision'
      const o = opcoes.find((x) => x.escolha === r.escolha)
      const cancelar = () => {
        if (r.enviando) return
        fechar()
        ;focoNoBotao(o.escolha)
      }
      const x = botao('close', icone('x'))
      x.setAttribute('aria-label', 'Cancelar decisão')
      x.addEventListener('click', cancelar)
      const topo = no('div', 'row')
      topo.append(no('h3', null, titulos[o.escolha] ?? o.rotulo), x)
      form.append(topo)
      let novo = null
      if (r.escolha === STATUS) {
        novo = no('select')
        novo.required = true
        for (const [v, t] of [['', 'Escolha a situação'], ...deStatus.map((d) => [d.decisao, d.rotulo])]) { const op = no('option', null, t); op.value = v; novo.append(op) }
        const l = no('label', null, 'Novo status')
        l.append(novo)
        form.append(l)
      }
      const efeito = no('p')
      efeito.setAttribute('role', 'status')
      const campo = no('textarea')
      campo.maxLength = LIMITE_MOTIVO
      campo.rows = 3
      campo.required = true
      campo.placeholder = 'Explique brevemente o motivo…'
      campo.setAttribute('aria-describedby', 'decision-help')
      const rotulo = no('label', null, 'Motivo da decisão')
      rotulo.append(campo)
      const ajuda = no('small', 'row')
      ajuda.id = 'decision-help'
      const quantos = no('span')
      ajuda.append(no('span', null, 'Visível no histórico administrativo.'), quantos)
      const falha = no('p', 'exp-erro')
      falha.setAttribute('role', 'alert')
      const desistir = botao('btn', 'Cancelar')
      desistir.addEventListener('click', cancelar)
      const confirmar = no('button', 'primary')
      confirmar.type = 'submit'
      const pe = no('div', 'decide')
      pe.append(desistir, confirmar)
      form.append(efeito, rotulo, ajuda, falha, pe)
      const gesto = criarGesto(form)
      confirmar.addEventListener('click', (e) => { if (!gesto.vale(e)) e.preventDefault() })

      const escolhida = () => permitidas.find((d) => d.decisao === r.decisao)
      if (novo) novo.value = escolhida() ? r.decisao : ''
      campo.value = r.motivo
      const pintar = () => {
        const d = escolhida()
        const texto = d ? efeitoDe(d) : ''
        if (efeito.textContent !== texto) efeito.textContent = texto
        quantos.textContent = `${campo.value.length}/${LIMITE_MOTIVO}`
        falha.textContent = r.falha
        confirmar.textContent = d ? jeitoDe(d.decisao).confirma : 'Salvar alteração'
        confirmar.className = 'primary' + (d && jeitoDe(d.decisao).perigo ? ' danger' : '')
        confirmar.disabled = r.enviando || !d || !campo.value.trim()
        campo.readOnly = r.enviando
        desistir.disabled = x.disabled = r.enviando
        if (novo) novo.disabled = r.enviando
        if (r.enviando) form.setAttribute('aria-busy', 'true')
        else form.removeAttribute('aria-busy')
      }
      const mudou = () => {
        if (r.enviando) return
        r.motivo = campo.value
        if (novo) r.decisao = novo.value || null
        r.falha = ''
        pintar()
      }
      form.addEventListener('input', mudou)
      form.addEventListener('change', mudou)
      form.addEventListener('submit', (e) => {
        e.preventDefault()
        const d = escolhida()
        const motivo = campo.value.trim()
        if (r.enviando || !d || !motivo) return
        enviar(r, pedir(d, motivo), { dados, avisar, aoDecidir })
      })
      r.naTela = () => form.isConnected
      r.repintar = () => {
        if (!form.isConnected) return
        const tinhaFoco = form.contains(document.activeElement)
        pintar()
        if (tinhaFoco || document.activeElement === document.body) campo.focus({ preventScroll: true })
      }
      pintar()
      lugar.replaceChildren(form)
      if (comFoco) (novo ?? campo).focus()
    }
  }
}

// Para onde vai o foco depois de reler a ficha: o formulário que continua aberto ou o que aconteceu.
export const focoDaRevisao = (caixa) => caixa?.querySelector('textarea') ?? caixa?.querySelector('.last-review') ?? null
