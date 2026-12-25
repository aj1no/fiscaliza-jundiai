// Suspender e banir, dentro da ficha (kit: sanctionForm, dash.js:660-722). Duas etapas: preencher e confirmar. O
// término só é certo na resposta do servidor; antes disso é "previsto". Quem envia é decisao.js.
import { no } from '../../dom.js'
import { contagem } from '../formato.js'
import { criarGesto } from '../gesto.js'
import { icone } from '../icones.js'
import { momento } from '../penalidade.js'
import { botao } from '../pecas.js'

const DIA = 86400000
const ATALHOS = [1, 7, 30, 0] // 0: "Outro"
export const SANCOES = {
  suspender: { rotulo: 'Suspender conta', classe: 'btn pause-user', icone: 'circle-pause', titulo: 'Suspender conta', confirma: 'Confirmar suspensão' },
  banir: { rotulo: 'Banir conta', classe: 'btn refuse', icone: 'ban', titulo: 'Banir definitivamente', confirma: 'Confirmar banimento' },
}
export const PADRAO_DA_SANCAO = { dias: 7, outro: '', revisando: false }

export const textoDaAtiva = (p) => (p.tipo === 'banimento' ? 'Conta banida.' : `Conta suspensa até ${momento(p.termina_em)}.`)
export function resultadoDaSancao(r, nome) {
  if (r.tipo === 'suspensao') return { titulo: `${nome} · Suspensa por ${contagem(r.dias, 'dia', 'dias')} · Término em ${momento(r.termina_em)}`, efeito: '' }
  const n = r.problemas_mudaram
  return { titulo: `${nome} · Banida definitivamente`, efeito: n ? contagem(n, 'ocorrência mudou', 'ocorrências mudaram') + ' de situação.' : 'Nenhuma ocorrência mudou de situação.' }
}

// Os dias escolhidos, ou null se não são um inteiro de 1 a 365.
export function diasDe(r) {
  const n = r.dias || (/^\d+$/.test(r.outro.trim()) ? Number(r.outro) : 0)
  return n >= 1 && n <= 365 ? n : null
}

// r: o rascunho (decisao.js). nome: "Conta #…". ativa: a penalidade em vigor. agora(): a hora do servidor.
// Devolve { form, pintar, foco, entrar }: pintar() mostra o rascunho como está, inclusive durante o envio.
export function formularioDaSancao(r, { nome, apelido, ativa, agora, limite, aoCancelar, aoConfirmar }) {
  const banir = r.escolha === 'banir'
  const s = SANCOES[r.escolha]
  const form = no('form', 'sanction-form')
  form.id = 'decision'
  form.noValidate = true // os dias têm o texto próprio em #until
  const x = botao('close', icone('x'))
  x.setAttribute('aria-label', 'Cancelar decisão')
  x.addEventListener('click', aoCancelar)
  const topo = no('div', 'row')
  topo.append(no('h3', null, s.titulo), x)

  const campos = no('div', 'edit-fields')
  const periodos = no('div', 'periods')
  const caixaDoOutro = no('div')
  const outro = no('input')
  const ate = no('p')
  if (banir) {
    const aviso = no('div', 'ban-info')
    const suspensa = ativa?.tipo === 'suspensao' ? ' A suspensão atual termina e não volta se o banimento for revertido.' : ''
    aviso.append(icone('ban'), no('span', null, 'O banimento não tem prazo. A conta não pode mais relatar, confirmar nem responder perguntas, e não será reativada automaticamente.' + suspensa))
    campos.append(aviso)
  } else {
    for (const d of ATALHOS) {
      const b = botao('', d ? contagem(d, 'dia', 'dias') : 'Outro')
      b.dataset.days = String(d)
      b.addEventListener('click', () => { Object.assign(r, { dias: d, falha: '' }); pintar(); if (!d) outro.focus() })
      periodos.append(b)
    }
    caixaDoOutro.id = 'custom-days'
    Object.assign(outro, { type: 'number', step: '1', min: '1', max: '365', placeholder: '1 a 365' })
    outro.setAttribute('aria-describedby', 'until')
    outro.value = r.outro
    const rotuloDoOutro = no('label', null, 'Duração em dias')
    rotuloDoOutro.append(outro)
    caixaDoOutro.append(rotuloDoOutro)
    ate.id = 'until'
    ate.setAttribute('aria-live', 'polite')
    const grupo = no('fieldset')
    grupo.append(no('legend', null, 'Duração da suspensão'), periodos, caixaDoOutro, ate)
    campos.append(grupo)
  }
  const campo = no('textarea')
  Object.assign(campo, { maxLength: limite, rows: 3, required: true, placeholder: 'Descreva o que você verificou na análise…', value: r.motivo })
  campo.setAttribute('aria-describedby', 'decision-help')
  const rotulo = no('label', null, 'Motivo da decisão')
  rotulo.append(campo)
  const quantos = no('span')
  const ajuda = no('small', 'row')
  ajuda.id = 'decision-help'
  ajuda.append(no('span', null, 'O motivo ficará no histórico administrativo.'), quantos)
  campos.append(rotulo, ajuda)

  const pergunta = no('b')
  const motivo = no('p')
  const confirma = no('div', 'confirm-penalty')
  confirma.append(pergunta, motivo, no('small', null, banir
    ? 'Os relatos da conta continuam no mapa, mas deixam de contar para publicar e resolver problemas.'
    : 'Os relatos existentes permanecem inalterados.'))
  const falha = no('p', 'exp-erro')
  falha.setAttribute('role', 'alert')
  const voltar = botao('btn cancel-penalty')
  const seguir = no('button', 'primary')
  seguir.type = 'submit'
  const pe = no('div', 'decide')
  pe.append(voltar, seguir)
  form.append(topo, no('p', null, [nome, apelido].filter(Boolean).join(' · ')), campos, confirma, falha, pe)
  const gesto = criarGesto(form)

  const previsto = () => momento(agora() + diasDe(r) * DIA)
  const vale = () => Boolean(r.motivo.trim()) && (banir || diasDe(r) != null)
  function pintar() {
    const dias = banir ? null : diasDe(r)
    if (!banir) {
      for (const b of periodos.children) { b.setAttribute('aria-pressed', String(Number(b.dataset.days) === r.dias)); b.disabled = r.enviando }
      caixaDoOutro.hidden = Boolean(r.dias)
      outro.disabled = Boolean(r.dias) || r.enviando
      const texto = dias ? `Reativação prevista em ${previsto()}` : 'Escolha de 1 a 365 dias inteiros.'
      if (ate.textContent !== texto) ate.textContent = texto
    }
    campos.hidden = r.revisando
    confirma.hidden = !r.revisando
    if (r.revisando) {
      pergunta.textContent = banir ? `Banir a ${nome.replace(/^Conta/, 'conta')} definitivamente?` : `Suspender por ${contagem(dias, 'dia', 'dias')}, com término previsto em ${previsto()}?`
      motivo.textContent = r.motivo.trim()
    }
    quantos.textContent = `${campo.value.length}/${limite}`
    falha.textContent = r.falha
    voltar.textContent = r.revisando ? 'Editar' : 'Cancelar'
    seguir.textContent = r.revisando ? s.confirma : 'Revisar decisão'
    seguir.className = 'primary' + (r.revisando ? ' danger' : '')
    seguir.disabled = r.enviando || !vale()
    voltar.disabled = x.disabled = r.enviando
    if (r.enviando) form.setAttribute('aria-busy', 'true')
    else form.removeAttribute('aria-busy')
  }
  // Os dois botões trocam de papel sem sair do lugar. Cancelar apaga o que foi escrito: também espera, à vista. Editar não.
  let trocou = false
  const trocarEtapa = (revisando) => { Object.assign(r, { revisando, falha: '' }); trocou = true; pintar(); gesto.nova(revisando ? [] : [voltar]) }
  voltar.addEventListener('click', (e) => {
    if (r.revisando) { trocarEtapa(false); return campo.focus() }
    if (!trocou || gesto.vale(e)) aoCancelar()
  })
  form.addEventListener('input', () => {
    if (r.enviando) return
    Object.assign(r, { motivo: campo.value, outro: outro.value ?? '', falha: '' })
    pintar()
  })
  seguir.addEventListener('click', (e) => { if (!gesto.vale(e)) e.preventDefault() })
  form.addEventListener('submit', (e) => {
    e.preventDefault()
    if (r.enviando || !vale()) return
    if (r.revisando) return aoConfirmar(banir ? null : diasDe(r), r.motivo.trim())
    trocarEtapa(true)
    voltar.focus()
  })
  pintar()
  return {
    form, pintar,
    // Onde o foco fica quando a resposta não muda a ficha: na confirmação, em "Editar"; senão, no motivo.
    foco: () => (r.revisando ? voltar : campo),
    // Ao abrir: a duração vem antes do motivo, e o formulário sobe ao alto da ficha, 8 px abaixo da borda, pela conta do kit.
    entrar() {
      const primeiro = r.revisando ? voltar : banir || r.motivo ? campo : [...periodos.children].find((b) => b.getAttribute('aria-pressed') === 'true')
      primeiro.focus({ preventScroll: true })
      const corpo = form.closest?.('.casebody')
      if (corpo) corpo.scrollTop = form.offsetTop - corpo.offsetTop - 8
    },
  }
}
