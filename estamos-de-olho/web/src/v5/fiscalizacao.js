import { conferirPresenca, raio } from './presenca.js'
import {
  createElement,
  Camera,
  Construction,
  Sprout,
  Lightbulb,
  Trash2,
  Footprints,
  Signpost,
  TreeDeciduous,
  Droplets,
  MessageCircle,
  Check,
  MapPin,
  Plus,
  ChevronRight,
} from 'lucide'
import {
  categorias,
  nomes,
  estados,
  perfis,
  novoRelato,
  aplicar,
  coordenadas,
  mensagem,
} from './ciclo.js'
const icones = [
  Construction,
  Sprout,
  Lightbulb,
  Trash2,
  Footprints,
  Signpost,
  TreeDeciduous,
  Droplets,
  MessageCircle,
]
const simbolos = Object.fromEntries(
  categorias.map(([id], i) => [id, icones[i]]),
)
const desenho = (icone) =>
  createElement(icone, { 'aria-hidden': 'true', 'stroke-width': 2 })
const $ = (id) => document.getElementById(id)
function el(tag, txt = '', cl = '') {
  const b = document.createElement(tag)
  b.className = cl
  if (txt) b.textContent = txt
  return b
}
function acao(txt, fn, cl = 'acao', icone) {
  const b = el('button', '', cl)
  b.type = 'button'
  if (icone) b.append(desenho(icone))
  b.append(txt)
  b.onclick = fn
  return b
}
const dataBR = (n) =>
  new Date(n).toLocaleString('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  })

function campo(txt, input) {
  const l = el('label', txt, 'f-campo')
  l.append(input)
  return l
}
function escolha(lista, selecionada) {
  const s = el('select')
  for (const [v, n] of lista) s.add(new Option(n, v, false, v === selecionada))
  return s
}
async function fotoReduzida(file) {
  if (!file.type.startsWith('image/') || file.size > 16000000)
    throw Error('Escolha uma imagem de até 16 MB.')
  const img = await createImageBitmap(file)
  const fator = Math.min(1, 900 / Math.max(img.width, img.height))
  const cv = document.createElement('canvas')
  cv.width = Math.max(1, Math.round(img.width * fator))
  cv.height = Math.max(1, Math.round(img.height * fator))
  cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height)
  img.close()
  return cv.toDataURL('image/jpeg', 0.74)
}
export function montarFiscalizacao({
  map,
  maplibregl,
  icon,
  reset,
  aviso,
  distancia,
  dentroDoRecorte,
  posicao,
  mostrarLimite,
  situacaoGps,
  localizar,
  verificarAgora,
}) {
  const modal = $('relatos'),
    key = 'jdo-relatos-locais-v1'
  let rascunho = null,
    picking = false,
    pinos = [],
    filtro = 'todos',
    tipo = '',
    perfil = 0
  const marcando = () => picking
  function ler() {
    try {
      return JSON.parse(localStorage.getItem(key) || '[]')
    } catch {
      return []
    }
  }
  function falha(msg) {
    const aviso = modal.querySelector('.f-erro')
    if (aviso) {
      aviso.textContent = msg
      if (msg) aviso.scrollIntoView({ block: 'nearest' })
    }
  }
  function salvar(arr) {
    try {
      localStorage.setItem(key, JSON.stringify(arr))
    } catch {
      falha(
        'Não foi possível salvar. Libere espaço no navegador ou retire a foto.',
      )
      return false
    }
    render()
    return true
  }
  function fechar() {
    modal.close()
  }
  function janela(titulo, voltar) {
    modal.replaceChildren()
    const h = el('h2', titulo)
    h.id = 'titulo-relato'
    const head = el('div', '', 'titulo')
    if (voltar) {
      const b = acao('', voltar, 'icone')
      b.append(icon('next'))
      b.style.transform = 'rotate(180deg)'
      b.setAttribute('aria-label', 'Voltar')
      head.append(b)
    }
    const x = acao('', fechar, 'icone')
    x.append(icon('x'))
    x.setAttribute('aria-label', 'Fechar ocorrência')
    head.append(h, x)
    const erro = el('p', '', 'f-erro')
    erro.setAttribute('role', 'alert')
    const corpo = el('div', '', 'f-corpo')
    modal.append(head, corpo, erro)
    if (!modal.open) modal.showModal()
    modal.scrollTop = 0
    h.tabIndex = -1
    h.focus({ preventScroll: true })
    return corpo
  }
  const textoLocal =
    'Prévia local · Só neste navegador. Sem envio à Prefeitura.'
  const rotulo = (r) => el('span', estados[r.estado], 'situacao ' + r.estado)
  function linha(r) {
    const b = acao('', () => detalhe(r.id), 'f-linha')
    const a = el('span', '', 'f-icon ' + r.estado)
    a.append(desenho(simbolos[r.cat]))
    const col = el('span')
    col.append(el('strong', nomes[r.cat]), el('small', r.referencia), rotulo(r))
    b.append(a, col, desenho(ChevronRight))
    return b
  }
  function visiveis() {
    return ler().filter(
      (r) =>
        (filtro === 'todos' || r.estado === filtro) &&
        (!tipo || r.cat === tipo),
    )
  }
  function render() {
    const arr = visiveis()
    pinos.forEach((p) => p.remove())
    pinos = []
    if (picking) return
    for (const r of arr) {
      const b = acao(
        '',
        (e) => {
          e.stopPropagation()
          detalhe(r.id)
        },
        'pino-relato ' + r.estado,
        simbolos[r.cat],
      )
      b.title = nomes[r.cat] + ' · ' + estados[r.estado] + ' · ' + r.referencia
      b.setAttribute('aria-label', b.title)
      const marcador = new maplibregl.Marker({ element: b, anchor: 'bottom' })
        .setLngLat(r.pt)
        .addTo(map)
      pinos.push(marcador)
    }
  }
  function lista(estado = filtro) {
    filtro = estado
    const c = janela('Meus relatos')
    const situacao = escolha(
      [['todos', 'Todos os estados'], ...Object.entries(estados)],
      filtro,
    )
    const categoria = escolha(
      [['', 'Todas as categorias'], ...categorias],
      tipo,
    )
    const itens = el('div', '', 'f-itens')
    function atualizar() {
      filtro = situacao.value
      tipo = categoria.value
      const arr = visiveis()
      itens.replaceChildren(...arr.map(linha))
      if (!arr.length)
        itens.append(
          el(
            'p',
            ler().length
              ? 'Nenhum relato neste filtro.'
              : 'Seu primeiro relato vai aparecer aqui. Você poderá acompanhar a situação e anotar o protocolo de atendimento.',
            'f-vazio',
          ),
        )
      render()
    }
    categoria.onchange = situacao.onchange = atualizar
    c.append(
      el('p', textoLocal),
      campo('Situação', situacao),
      campo('Categoria', categoria),
      itens,
      acao('Relatar um problema', () => comecar(), 'pilula', Plus),
    )
    atualizar()
  }
  function cancelar() {
    picking = false
    mostrarLimite(false)
    rascunho = null
    $('escolher').hidden = true
    $('alvejo').hidden = true
    $('atlas').classList.remove('marcando')
    reset()
    render()
  }
  function impedimento(pt) {
    return (
      situacaoGps() ||
      (!dentroDoRecorte(pt)
        ? 'Escolha um ponto na área de Jundiaí.'
        : conferirPresenca(posicao(), pt))
    )
  }
  function atualizarGps() {
    if (!picking) return
    const centro = map.getCenter().toArray()
    const mensagem = impedimento(centro)
    const buscando = mensagem === 'Buscando sua localização…'
    const metros = mensagem ? 0 : Math.round(distancia(posicao().pt, centro))
    const ajuda =
      mensagem ||
      (metros <= 5
        ? 'Toque no local do problema, a até ' + raio + ' m de você.'
        : 'Ponto a ' + metros + ' m de você. Limite de ' + raio + ' m.')
    if ($('orientacao').textContent !== ajuda)
      $('orientacao').textContent = ajuda
    $('usar-ponto').disabled = !!mensagem
    $('usar-ponto').hidden = !!mensagem && !buscando
    $('retomar-gps').hidden = !mensagem || buscando
    $('alvejo').hidden = !posicao()
    $('alvejo').classList.toggle('invalido', !!mensagem)
  }
  map.on('moveend', atualizarGps)
  function apontar(pt, enquadrar = false) {
    if (!picking || !dentroDoRecorte(pt)) return
    // Enquadrar o raio ao iniciar. Um toque posterior preserva o zoom escolhido.
    const tela = map.getContainer()
    const pixels = Math.max(
      90,
      Math.min(tela.clientWidth * 0.415, tela.clientHeight * 0.24),
    )
    const escala =
      (2 * Math.PI * 6371000 * Math.cos((pt[1] * Math.PI) / 180)) / 512
    const zoom = enquadrar ? Math.log2((pixels * escala) / raio) : map.getZoom()
    map.jumpTo({ center: pt, zoom })
    atualizarGps()
  }
  function escolher() {
    fechar()
    reset()
    aviso('', 0)
    picking = true
    mostrarLimite(true)
    render()
    $('escolher').hidden = false
    $('atlas').classList.add('marcando')
    const pos = posicao()
    if (pos && !conferirPresenca(pos, pos.pt)) {
      const anterior = rascunho.pt
      apontar(anterior && !impedimento(anterior) ? anterior : pos.pt, true)
    } else if (situacaoGps() !== 'Buscando sua localização…') localizar()
    atualizarGps()
    map.getCanvas().focus({ preventScroll: true })
  }
  function comecar(cat = '') {
    rascunho = { cat, referencia: '', descricao: '', foto: '' }
    perfil = 0
    escolher()
  }
  function confirmarPonto() {
    if (!picking || !rascunho) return
    const pt = map
      .getCenter()
      .toArray()
      .map((n) => +n.toFixed(6))
    if (impedimento(pt)) {
      atualizarGps()
      return
    }
    rascunho.pt = pt
    picking = false
    mostrarLimite(false)
    $('escolher').hidden = true
    $('alvejo').hidden = true
    $('atlas').classList.remove('marcando')
    render()
    formulario()
  }
  function formulario() {
    const c = janela('Relatar um problema', escolher),
      r = rascunho
    const form = el('form', '', 'f-corpo')
    const cat = escolha([['', 'Escolha uma categoria'], ...categorias], r.cat)
    cat.required = true
    cat.name = 'categoria'
    const ref = el('input')
    ref.value = r.referencia
    ref.required = true
    ref.maxLength = 120
    ref.name = 'referencia'
    ref.placeholder = 'Rua, número ou ponto de referência'
    const desc = el('textarea')
    desc.name = 'descricao'
    desc.rows = 3
    desc.maxLength = 500
    desc.value = r.descricao
    desc.placeholder = 'Descreva o que aconteceu no local.'
    const file = el('input')
    file.type = 'file'
    file.accept = 'image/*'
    file.id = 'foto-relato'
    const foto = el('div', '', 'f-foto')
    const botao = acao('Salvar relato local', null, 'pilula', Check)
    botao.type = 'submit'
    function preview() {
      foto.replaceChildren()
      if (!r.foto) return
      const img = el('img')
      img.src = r.foto
      img.alt = 'Foto do problema'
      foto.append(
        img,
        acao('Remover foto', () => {
          r.foto = ''
          file.value = ''
          preview()
        }),
      )
    }
    file.onchange = async () => {
      if (!file.files[0]) return
      botao.disabled = true
      file.disabled = true
      try {
        r.foto = await fotoReduzida(file.files[0])
        preview()
        falha('')
      } catch {
        file.value = ''
        falha('Imagem inválida. Selecione outra foto de até 16 MB.')
      } finally {
        file.disabled = false
        botao.disabled = false
      }
    }
    preview()
    const pin = acao(
      coordenadas(r.pt) + ' · Ajustar ponto',
      escolher,
      'f-ver',
      MapPin,
    )
    form.oninput = () => {
      r.cat = cat.value
      r.referencia = ref.value
      r.descricao = desc.value
    }
    const anexar = campo('Foto (opcional)', file)
    const escolherFoto = el('span', 'Escolher uma foto', 'anexar-foto')
    escolherFoto.prepend(desenho(Camera))
    anexar.append(escolherFoto)
    form.append(
      pin,
      campo('O que você viu?', cat),
      campo('Onde fica?', ref),
      campo('Detalhes (opcional)', desc),
      anexar,
      foto,
      el(
        'p',
        'Evite rostos, placas e dados pessoais. O ponto escolhido, o texto e a foto ficam neste navegador. Nada será enviado automaticamente.',
      ),
      botao,
    )
    form.onsubmit = (e) => {
      e.preventDefault()
      if (!ref.value.trim()) {
        ref.focus()
        falha('Informe onde fica o problema.')
        return
      }
      r.cat = cat.value
      r.referencia = ref.value.trim()
      r.descricao = desc.value.trim()
      const perto = ler()
        .filter((a) => a.cat === r.cat && distancia(a.pt, r.pt) <= 40)
        .sort((a, b) => distancia(a.pt, r.pt) - distancia(b.pt, r.pt))[0]
      if (perto) {
        const d = janela('É o mesmo problema?', formulario)
        d.append(
          el(
            'p',
            'Existe um relato dessa categoria a ' +
              Math.round(distancia(perto.pt, r.pt)) +
              ' m. Confira antes de criar outro.',
          ),
          linha(perto),
          acao('Ver o relato existente', () => detalhe(perto.id), 'pilula'),
          acao('É outro problema. Salvar separado', gravar),
        )
      } else gravar()
    }
    c.append(form)
  }
  async function presenca(pt) {
    if (modal.hasAttribute('aria-busy')) return false
    const corpo = modal.querySelector('.f-corpo')
    const status = el('p', 'Conferindo sua localização…', 'f-checando')
    status.setAttribute('role', 'status')
    modal.setAttribute('aria-busy', 'true')
    corpo.inert = true
    modal.insertBefore(status, modal.lastChild)
    status.scrollIntoView({ block: 'nearest' })
    falha('')
    const erro = await verificarAgora(pt)
    status.remove()
    corpo.inert = false
    modal.removeAttribute('aria-busy')
    if (!modal.open || !corpo.isConnected) return false
    if (erro) falha(erro)
    return !erro
  }
  async function gravar() {
    if (!rascunho || !(await presenca(rascunho.pt))) return
    const novo = novoRelato(rascunho)
    filtro = 'todos'
    tipo = ''
    if (!salvar([novo, ...ler()])) return
    rascunho = null
    detalhe(novo.id, true)
  }
  function detalhe(id, sucesso = false) {
    const r = ler().find((x) => x.id === id)
    if (!r) {
      lista()
      return
    }
    const c = janela(nomes[r.cat], () => lista())
    const editar = async (nome, nota = '') => {
      try {
        if (nome !== 'nota' && !(await presenca(r.pt))) return
        const arr = ler()
        const i = arr.findIndex((x) => x.id === id)
        if (i === -1) throw Error('Relato não encontrado.')
        arr[i] = aplicar(arr[i], nome, perfil, nota)
        if (salvar(arr)) {
          detalhe(id)
          if (nome !== 'nota') modal.querySelector('.simulador').open = true
        }
      } catch (e) {
        falha(e.message)
      }
    }
    if (sucesso)
      c.append(
        el(
          'p',
          'Relato salvo neste navegador. Você pode encontrá-lo em Meus relatos.',
          'f-ok',
        ),
      )
    c.append(
      rotulo(r),
      el('strong', r.referencia),
      el('p', dataBR(r.data) + ' · Ciclo ' + r.ciclo),
    )
    if (r.descricao) c.append(el('p', r.descricao))
    if (r.foto) {
      const img = el('img')
      img.src = r.foto
      img.alt = 'Foto do problema'
      c.append(img)
    }
    c.append(
      acao(
        'Ver ponto no mapa',
        () => {
          fechar()
          reset()
          filtro = 'todos'
          tipo = ''
          render()
          map.jumpTo({ center: r.pt, zoom: 16.8 })
        },
        'acao',
        MapPin,
      ),
    )
    const avisoLocal = el(
      'small',
      textoLocal + ' Validações e consertos são simulados.',
      'aviso-local',
    )
    c.append(avisoLocal)
    const sim = el('details', '', 'simulador')
    sim.append(
      el('summary', 'Simular participação dos vizinhos'),
      el(
        'p',
        'Teste local com três perfis. Cada etapa exige dois perfis diferentes no local do problema.',
      ),
    )
    const nomesPerfil = escolha(
      perfis.map((p, i) => [String(i), p]),
      String(perfil),
    )
    const acoes = el('div', '', 'f-corpo')
    function votos() {
      acoes.replaceChildren(
        el(
          'p',
          'Eu também vi: ' +
            r.vistos.length +
            ' · Validações: ' +
            r.validacoes.length +
            '/2 · Conserto: ' +
            r.consertos.length +
            '/2',
        ),
      )
      const votar = (txt, cmd, bloqueado = false) => {
        const b = acao(txt, () => editar(cmd))
        b.disabled = bloqueado
        acoes.append(b)
      }
      if (r.estado !== 'resolvido') {
        if (perfil !== 0)
          votar(
            r.vistos.includes(perfil)
              ? 'Visualização registrada'
              : 'Eu também vi',
            'vi',
            r.vistos.includes(perfil),
          )
        acoes.append(el('p', '“Eu também vi” não conta como confirmação.'))
      }
      if (r.estado === 'pendente') {
        if (!perfil)
          acoes.append(
            el(
              'p',
              'Como autor, você não valida o próprio relato. Escolha um vizinho de teste.',
            ),
          )
        else
          votar(
            r.validacoes.includes(perfil)
              ? 'Já confirmado'
              : 'Confirmar que existe',
            'validar',
            r.validacoes.includes(perfil),
          )
      } else if (r.estado === 'aberto') {
        votar(
          r.consertos.includes(perfil)
            ? 'Conserto confirmado'
            : 'Confirmar conserto',
          'resolver',
          r.consertos.includes(perfil),
        )
        if (r.consertos.length) votar('Não está resolvido', 'contestar')
      } else votar('Voltou a acontecer aqui', 'reabrir')
    }
    nomesPerfil.onchange = () => {
      perfil = Number(nomesPerfil.value)
      votos()
    }
    votos()
    sim.append(campo('Perfil de teste', nomesPerfil), acoes)
    c.append(sim)
    const msg = el('details')
    const modelo = el('textarea')
    modelo.rows = 6
    modelo.readOnly = true
    modelo.value = mensagem(r)
    const copiar = acao(
      'Copiar texto para o 156',
      async () => {
        try {
          await navigator.clipboard.writeText(modelo.value)
          copiar.textContent = 'Texto copiado'
        } catch {
          modelo.select()
          falha('Selecione e copie o texto manualmente.')
        }
      },
      'pilula',
    )
    msg.append(
      el('summary', 'Preparar solicitação ao 156'),
      el(
        'p',
        'Confira os dados e encaminhe pelo canal oficial. Copiar o texto não abre um protocolo.',
      ),
      campo('Texto da solicitação', modelo),
      copiar,
    )
    c.append(msg)
    const historico = el('section', '', 'historico')
    historico.append(el('h3', 'Histórico local'))
    for (const h of [...r.historico].reverse()) {
      const p = el('p')
      p.append(el('small', dataBR(h.data)), el('span', h.texto))
      historico.append(p)
    }
    const nota = el('textarea')
    nota.rows = 2
    nota.maxLength = 500
    nota.placeholder = 'Ex. Protocolo 12345, previsão de 10 dias'
    c.append(
      historico,
      campo('Anotar protocolo ou resposta', nota),
      acao('Salvar anotação', () => editar('nota', nota.value)),
    )
    c.append(
      acao(
        'Excluir relato deste aparelho',
        () => {
          const d = janela('Excluir este relato?', () => detalhe(id))
          d.append(
            el(
              'p',
              'O relato, a foto e o histórico serão apagados deste navegador.',
            ),
            acao('Manter relato', () => detalhe(id), 'pilula'),
            acao(
              'Excluir definitivamente',
              () => {
                if (salvar(ler().filter((x) => x.id !== id))) lista('todos')
              },
              'remover',
            ),
          )
        },
        'remover',
      ),
    )
  }
  function rota(chave) {
    if (chave.startsWith('relatar-') && nomes[chave.slice(8)])
      comecar(chave.slice(8))
    else if (chave.startsWith('lista-')) {
      tipo = ''
      lista(chave.slice(6))
    }
  }
  function navegou() {
    if (modal.open) fechar()
    if (picking) cancelar()
    perfil = 0
    filtro = 'todos'
    tipo = ''
  }
  $('relatar-mapa').onclick = () => comecar()
  $('relatar-painel').onclick = () => comecar()
  $('relatar-capa').onclick = () => {
    location.hash = 'mapa/relatar'
  }
  $('usar-ponto').onclick = confirmarPonto
  $('cancelar-ponto').onclick = cancelar
  for (const [id, nome] of categorias) {
    const link = el('a')
    link.href = '#mapa/relatar-' + id
    link.append(desenho(simbolos[id]), el('span', nome), icon('link'))
    $('tipos').append(link)
  }
  for (const [id, nome] of [
    ['todos', 'Meus relatos'],
    ...Object.entries(estados),
  ]) {
    const link = el('a')
    link.href = '#mapa/lista-' + id
    link.append(el('span', nome), icon('link'))
    $('destinos').append(link)
  }
  render()
  return {
    atualizar: render,
    atualizarGps,
    apontar,
    comecar,
    marcando,
    cancelar,
    navegou,
    rota(chave) {
      render()
      if (chave === 'relatar') comecar()
      else rota(chave)
    },
  }
}
