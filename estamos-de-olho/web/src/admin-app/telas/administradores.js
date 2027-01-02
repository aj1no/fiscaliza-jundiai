// Tela J · Administradores (kit: administradores.js, capturas 29 e 30). Só o dono. Diretório com busca e
// filtro, editor com a matriz R/W/X, desativar e reativar, guarda "Descartar alterações?". Tudo pelo
// servidor: admin_equipe_listar, admin_equipe_salvar e admin_equipe_ativar (dono, versão, operação).
// "Ver como" abre a prévia (previa.js) com o rascunho, e a volta o encontra como estava. Cadastrar não envia convite: a pessoa entra com o mesmo
// e-mail e o vínculo acontece no primeiro acesso (D19).
import { no } from '../../dom.js'
import { icone } from '../icones.js'
import { modelo } from '../shell.js'
import { montarEstado } from '../estados.js'
import { confirmar } from '../dialogo.js'
import { ErroPainel, mensagemDe } from '../erros.js'
import { contagem, iniciais, semAcento } from '../formato.js'
import { rotuloDe, MENU } from '../rotas.js'
import {
  AREAS, ALTERAR, PERFIS, NOMES_PERFIS, letraExiste, mudar, normalizar, contarAreas, deServidor,
} from '../permissoes.js'
import { pessoaDaPrevia } from '../previa.js'

const TONS = ['#ffda9c', '#b9edcf', '#c8d8ff', '#f5cce0', '#dcd1ff']
const LETRAS = [['r', 'Ver'], ['w', 'Alterar'], ['x', 'Exportar']]
const iconeDaArea = (a) => MENU.find((m) => m.tela === a).icone

const doServidor = (m) => ({
  id: m.id, nome: m.nome ?? '', email: m.email ?? '', perfil: m.perfil, proprietario: m.proprietario === true,
  ativo: m.ativo === true, convite: m.convite, versao: m.versao, matriz: deServidor(m.permissoes),
  criadoEm: m.criado_em,
})

// Ordem do kit: o dono e depois a ordem de cadastro. Quem é novo entra no fim, e a cor do avatar (pela
// posição) não muda para os outros. O servidor manda por nome.
export const ordenarEquipe = (membros) => [...membros].sort((a, b) => (b.proprietario - a.proprietario) || (Date.parse(a.criadoEm) - Date.parse(b.criadoEm)))

const botao = (classe, id, nomeIcone, texto) => {
  const b = no('button', classe)
  b.type = 'button'
  if (id) b.id = id
  b.append(icone(nomeIcone), document.createTextNode(texto))
  return b
}

// verComo(pessoa, retomada): abre a prévia, ou devolve por que não. retomada: o que esta tela entregou ao abrir, na volta.
export function montarEquipe({ raiz, cabecalho, dados, sessao, avisar, verComo, retomada }) {
  const controle = new AbortController()
  const sinal = controle.signal
  const eu = sessao.membro.id
  let membros = []
  let selecionado = retomada?.selecionado ?? null
  let rascunho = null
  let sujo = false
  let base = null // o cadastro de onde o rascunho partiu
  let busca = retomada?.busca ?? ''
  let filtro = retomada?.filtro ?? 'all'
  const salvar = retomada?.salvar ?? dados.intencao() // repetir o mesmo salvamento depois da prévia leva a mesma operação
  const ativar = dados.intencao()

  const ferramentas = no('div', 'tm-tools')
  const historico = botao('btn', 'tm-history', 'history', 'Histórico')
  const novo = botao('primary', 'tm-new', 'user-plus', 'Novo administrador')
  ferramentas.append(historico, novo)
  cabecalho.append(ferramentas)

  const quadro = modelo('tpl-equipe')
  const $ = (s) => raiz.querySelector(s)
  raiz.replaceChildren(quadro)
  const lista = $('#tm-list')
  const editor = $('.tm-editor')
  const campoBusca = $('.tm-search input')
  campoBusca.value = busca
  lista.replaceChildren(montarEstado('carregando'))

  const achar = (id) => membros.find((m) => m.id === id)
  const avatar = (m, i) => {
    const s = no('span', 'tm-avatar', iniciais(m.nome))
    s.style.background = TONS[i % TONS.length]
    return s
  }
  const estadoPill = (m) => no('span', 'tm-state' + (m.ativo ? '' : ' off'), m.ativo ? 'Ativo' : 'Desativado')
  const papel = (m) => (m.proprietario ? 'Proprietário' : NOMES_PERFIS[m.perfil] ?? 'Personalizado')
    + (m.convite === 'pendente' ? ' · Aguardando primeiro acesso' : '')

  function diretorio() {
    $('#tm-total').textContent = contagem(membros.filter((m) => m.ativo).length, 'ativo', 'ativos')
    for (const b of raiz.querySelectorAll('[data-tfilter]')) b.setAttribute('aria-pressed', String(b.dataset.tfilter === filtro))
    const q = semAcento(busca.trim())
    const itens = []
    membros.forEach((m, i) => {
      if ((filtro !== 'all' && m.ativo !== (filtro === 'on')) || !semAcento(m.nome + ' ' + m.email).includes(q)) return
      const b = no('button')
      b.type = 'button'
      b.dataset.user = m.id
      b.setAttribute('aria-pressed', String(m.id === rascunho?.id))
      const texto = no('span')
      texto.append(no('strong', null, m.nome + (m.id === eu ? ' · Você' : '')), no('small', null, papel(m)))
      b.append(avatar(m, i), texto, m.ativo ? icone(m.proprietario ? 'crown' : 'chevron-right') : estadoPill(m))
      itens.push(b)
    })
    lista.replaceChildren(...(itens.length ? itens : [no('p', 'tm-empty', 'Nenhuma pessoa encontrada.')]))
  }

  function matriz() {
    const travada = rascunho.proprietario || !rascunho.ativo
    const tabela = editor.querySelector('#tm-table')
    const rotulos = no('div', 'tm-line tm-labels')
    rotulos.append(no('span', null, 'Área do painel'), ...LETRAS.map(([, t]) => no('span', null, t)))
    const linhas = AREAS.map((a) => {
      const linha = no('div', 'tm-line')
      const nome = no('div')
      const texto = no('span', null, rotuloDe(a))
      if (ALTERAR[a]) texto.append(no('small', null, ALTERAR[a]))
      nome.append(icone(iconeDaArea(a)), texto)
      linha.append(nome)
      for (const [l, t] of LETRAS) {
        if (!letraExiste(a, l)) { linha.append(no('span', null, '—')); continue }
        const celula = no('label', 'tm-cell')
        const caixa = no('input')
        caixa.type = 'checkbox'
        caixa.dataset.area = a
        caixa.dataset.perm = l
        caixa.setAttribute('aria-label', `${t} · ${rotuloDe(a)}`)
        caixa.checked = (rascunho.matriz[a] ?? '').includes(l.toUpperCase())
        caixa.disabled = travada
        celula.append(caixa)
        linha.append(celula)
      }
      return linha
    })
    tabela.replaceChildren(rotulos, ...linhas)
    editor.querySelector('#tm-count').textContent = `${contarAreas(rascunho.matriz)} de ${AREAS.length} áreas`
  }

  const erro = (t) => {
    const e = editor.querySelector('#tm-error')
    e.textContent = t
    if (t) e.scrollIntoView?.({ block: 'nearest' })
  }

  function alterado() {
    sujo = true
    editor.querySelector('#tm-save').disabled = false
    editor.querySelector('#tm-cancel').hidden = false
    erro('')
  }

  // doRascunho: o que a pessoa já tinha mudado (a volta da prévia).
  function mostrar(m, doRascunho) {
    base = m
    rascunho = structuredClone(doRascunho ?? m)
    sujo = false
    diretorio()
    const dono = m.proprietario
    const novoCadastro = !m.id
    const f = modelo('tpl-editor')
    const q = (s) => f.querySelector(s)
    const cabeca = q('.tm-head')
    if (novoCadastro) {
      const s = no('span', 'tm-avatar')
      s.append(icone('user-plus'))
      q('.tm-avatar').replaceWith(s)
      q('.tm-state').remove()
      q('#tm-activity').remove()
    } else {
      q('.tm-avatar').replaceWith(avatar(m, membros.findIndex((u) => u.id === m.id)))
      q('.tm-state').replaceWith(estadoPill(m))
    }
    cabeca.querySelector('h2').textContent = m.nome || 'Novo administrador'
    cabeca.querySelector('small').textContent = m.email || 'O acesso vale depois que a pessoa entrar com este e-mail.'
    const form = q('.tm-form')
    q('.tm-copy').textContent = dono
      ? 'O proprietário mantém acesso completo e não pode ser desativado.'
      : !m.ativo
        ? 'Acesso desativado. Reative o cadastro para editar as permissões.'
        : 'Alterar ou exportar inclui visualizar. Moderação requer acesso às ocorrências. Aplicar penalidades requer acesso à moderação.'
    if (dono) {
      q('.tm-fields').remove()
      q('.tm-role').remove()
      q('.tm-footer').remove()
    } else {
      form.elements.person.value = rascunho.nome
      form.elements.email.value = rascunho.email
      form.elements.role.value = rascunho.perfil ?? 'personalizado'
      if (m.convite === 'vinculado') {
        form.elements.email.readOnly = true
        form.elements.email.title = 'O e-mail de quem já entrou no painel não muda.'
      }
      if (!m.ativo) for (const el of [form.elements.person, form.elements.email, form.elements.role]) el.disabled = true
      const alternar = q('#tm-toggle')
      if (novoCadastro) alternar.remove()
      else alternar.append(icone(m.ativo ? 'user-round-minus' : 'user-round-check'), document.createTextNode(m.ativo ? 'Desativar' : 'Reativar'))
      q('#tm-cancel').hidden = !novoCadastro
      if (!m.ativo) q('#tm-preview').remove()
      q('.tm-save-texto').textContent = novoCadastro ? 'Cadastrar' : 'Salvar alterações'
      q('#tm-save').disabled = !novoCadastro
    }
    editor.replaceChildren(f)
    matriz()
    if (!novoCadastro) editor.querySelector('#tm-activity').addEventListener('click', () => trocar(() => { location.hash = 'historico?admin=' + encodeURIComponent(m.id) }))
    if (dono) return

    form.addEventListener('input', (e) => {
      const el = e.target
      if (el.name === 'person') rascunho.nome = el.value.trim()
      else if (el.name === 'email') rascunho.email = el.value.trim().toLowerCase()
      else return
      alterado()
    })
    form.addEventListener('change', (e) => {
      const el = e.target
      if (el.name === 'role') {
        rascunho.perfil = el.value
        if (el.value !== 'personalizado') rascunho.matriz = { ...PERFIS[el.value] }
        matriz(); alterado()
        return
      }
      const { area, perm } = el.dataset
      if (!area) return
      rascunho.matriz = mudar(rascunho.matriz, area, perm, el.checked).matriz
      rascunho.perfil = form.elements.role.value = 'personalizado'
      matriz(); alterado()
      editor.querySelector(`#tm-table [data-area="${area}"][data-perm="${perm}"]`)?.focus({ preventScroll: true })
    })
    form.addEventListener('submit', (e) => { e.preventDefault(); enviar(novoCadastro) })
    editor.querySelector('#tm-cancel').addEventListener('click', () => mostrar(achar(selecionado) ?? membros[0]))
    editor.querySelector('#tm-toggle')?.addEventListener('click', () => alternarAcesso(achar(m.id)))
    editor.querySelector('#tm-preview')?.addEventListener('click', previa)
    if (doRascunho) alterado()
  }

  function previa() {
    let pessoa
    try { pessoa = pessoaDaPrevia(rascunho) } catch (e) { return erro(e.message) }
    const falta = verComo(pessoa, { base, rascunho: structuredClone(rascunho), sujo, selecionado, busca, filtro, salvar, rolagem: window.scrollY })
    if (falta) erro(falta)
  }
  // A volta da prévia: o rascunho como estava, sobre o cadastro de onde ele partiu. Se alguém o mudou enquanto isso, a versão do rascunho
  // é a antiga, e o servidor recusa o salvamento em vez de desfazer a mudança.
  function retomar() {
    const { base: antes, rascunho: doRascunho, sujo: mudou, rolagem } = retomada
    retomada = null
    if (mudou || !antes.id) mostrar(antes, doRascunho)
    else mostrar(achar(antes.id) ?? antes)
    if (!mudou) sujo = false
    window.scrollTo(0, rolagem)
    editor.querySelector('#tm-preview')?.focus({ preventScroll: true })
  }

  async function enviar(novoCadastro) {
    if (!rascunho.nome || !rascunho.email) return erro('Informe nome e e-mail.')
    if (membros.some((u) => u.id !== rascunho.id && u.email.toLowerCase() === rascunho.email)) return erro(mensagemDe('email_em_uso'))
    let m
    try { m = normalizar(rascunho.matriz) } catch { return erro(mensagemDe('permissoes_invalidas')) }
    if (!contarAreas(m)) return erro(mensagemDe('sem_area'))
    if (!rascunho.ativo) return
    const args = {
      p_membro: rascunho.id || null, p_nome: rascunho.nome, p_email: rascunho.email, p_perfil: rascunho.perfil,
      p_permissoes: m, p_versao: rascunho.versao ?? null,
    }
    const operacao = salvar.operacao(JSON.stringify(args))
    const b = editor.querySelector('#tm-save')
    b.disabled = true
    b.setAttribute('aria-busy', 'true')
    try {
      const r = await dados.rpc('admin_equipe_salvar', args, { sinal, escrita: true, operacao })
      salvar.concluir()
      aplicar(r.membro)
      avisar(novoCadastro ? 'Cadastro criado' : 'Cadastro atualizado')
    } catch (e) {
      if (sinal.aborted || e.codigo === 'abortado') return
      b.disabled = false
      b.removeAttribute('aria-busy')
      erro(e instanceof ErroPainel ? e.message : mensagemDe('desconhecido'))
    }
  }

  async function alternarAcesso(m) {
    const acao = m.ativo ? 'Desativar' : 'Reativar'
    const ok = await confirmar({
      titulo: `${acao} acesso?`,
      texto: m.nome + (m.ativo ? ' ficará sem acesso ao painel. As permissões serão preservadas.' : ' voltará a ter as permissões anteriores.') + ' Esta ação usa o cadastro salvo.',
      botao: `${acao} acesso`,
    })
    if (!ok || sinal.aborted) return
    const args = { p_membro: m.id, p_ativo: !m.ativo, p_versao: m.versao }
    try {
      const r = await dados.rpc('admin_equipe_ativar', args, { sinal, escrita: true, operacao: ativar.operacao(JSON.stringify(args)) })
      ativar.concluir()
      aplicar(r.membro)
      avisar(m.ativo ? 'Acesso desativado' : 'Acesso reativado')
    } catch (e) {
      if (sinal.aborted || e.codigo === 'abortado') return
      erro(e instanceof ErroPainel ? e.message : mensagemDe('desconhecido'))
    }
  }

  // Resposta do servidor (o membro como na lista): só ela atualiza a tela.
  function aplicar(cru) {
    const m = doServidor(cru)
    membros = achar(m.id) ? membros.map((u) => (u.id === m.id ? m : u)) : [...membros, m]
    selecionado = m.id
    busca = campoBusca.value = ''
    filtro = 'all'
    mostrar(m)
  }

  function trocar(fn) {
    if (!sujo) return fn()
    confirmar({ titulo: 'Descartar alterações?', texto: 'Há alterações que ainda não foram salvas.', botao: 'Descartar e continuar' })
      .then((ok) => { if (ok && !sinal.aborted) fn() })
  }

  novo.addEventListener('click', () => trocar(() => {
    mostrar({ id: '', nome: '', email: '', ativo: true, perfil: 'personalizado', proprietario: false, convite: 'pendente', matriz: {} })
    editor.querySelector('.tm-fields input')?.focus()
  }))
  historico.addEventListener('click', () => trocar(() => { location.hash = 'historico' }))
  campoBusca.addEventListener('input', () => { busca = campoBusca.value; diretorio() })
  raiz.addEventListener('click', (e) => {
    const b = e.target.closest?.('button')
    if (!b || !raiz.contains(b)) return
    if (b.dataset.tfilter) { filtro = b.dataset.tfilter; diretorio() }
    if (b.dataset.user) trocar(() => { selecionado = b.dataset.user; mostrar(achar(selecionado)) })
  })

  async function carregar() {
    try {
      const r = await dados.rpc('admin_equipe_listar', {}, { sinal })
      membros = ordenarEquipe((r?.membros ?? []).map(doServidor))
      const inicial = achar(selecionado) ?? membros.find((m) => !m.proprietario) ?? membros[0]
      if (!inicial) { lista.replaceChildren(no('p', 'tm-empty', 'Nenhuma pessoa encontrada.')); return }
      if (retomada) return retomar()
      selecionado = inicial.id
      mostrar(inicial)
    } catch (e) {
      if (sinal.aborted || e.codigo === 'abortado') return
      const tipo = e.codigo === 'rede' ? 'offline' : 'erro'
      lista.replaceChildren(montarEstado(tipo, { texto: e.message, aoTentar: () => { lista.replaceChildren(montarEstado('carregando')); carregar() } }))
    }
  }
  carregar()

  return {
    dispose() {
      controle.abort()
      ferramentas.remove()
    },
  }
}
