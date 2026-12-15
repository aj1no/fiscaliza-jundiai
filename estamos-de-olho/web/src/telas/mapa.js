import L from 'leaflet'
import { config } from '../config.js'
import { opcoesMapa, dentroDosLimites } from '../limites.js'
import { no } from '../dom.js'
import { problemasNoMapa, sortearPergunta } from '../api.js'
import { obterPosicao, observarPosicao } from '../geo.js'
import { categoria } from '../categorias.js'
import { estiloPino, urlPino, urlIcone, ROTULO_SITUACAO } from '../icones.js'
import { ErroApp, mensagemDe } from '../erros.js'
import { abrirCartao } from './cartao.js'
import { abrirPergunta } from './pergunta.js'
import { sessaoAtual } from '../sessao.js'
import { deveSortearDeNovo } from '../pergunta.js'

const STATUS = [
  { valor: null, rotulo: 'Todos' },
  { valor: 'abertos', rotulo: 'Abertos' },
  { valor: 'resolvidos', rotulo: 'Resolvidos' },
]

const LADO_PINO = 38
const LADO_TOQUE = 48 // área clicável do pino; o desenho continua com LADO_PINO
const AVISO_SEM_GPS = 'Ative a localização para relatar ou confirmar'

// Ícone do pino como elemento DOM (sem innerHTML). Aberto usa a imagem do pino;
// aguardando e resolvido usam um círculo colorido com o ícone em branco.
function iconeDoPino(p) {
  const est = estiloPino(p)
  const rotulo = categoria(est.categoria).rotulo
  const raiz = no('span', `pino pino-${est.situacao}`)
  const img = no('img')
  img.src = est.situacao === 'aberto' ? urlPino(est.categoria) : urlIcone(est.categoria)
  img.alt = `${rotulo}, ${ROTULO_SITUACAO[est.situacao]}`
  img.width = LADO_PINO
  img.height = LADO_PINO
  raiz.append(img)
  // Marca além da cor (o alt já diz a situação): ✓ resolvido, … aguardando.
  const selo = est.situacao === 'resolvido' ? no('span', 'pino-check', '✓')
    : est.situacao === 'aguardando' ? no('span', 'pino-espera', '…') : null
  if (selo) {
    selo.setAttribute('aria-hidden', 'true')
    raiz.append(selo)
  }
  return L.divIcon({
    html: raiz, className: 'pino-leaflet',
    iconSize: [LADO_TOQUE, LADO_TOQUE], iconAnchor: [LADO_TOQUE / 2, LADO_TOQUE / 2],
  })
}

const MARCA_LEGENDA = { aberto: '', aguardando: '…', resolvido: '✓' }

function legenda() {
  const raiz = no('div', 'mapa-legenda')
  raiz.setAttribute('role', 'group')
  raiz.setAttribute('aria-label', 'Legenda')
  for (const [sit, rot] of [['aberto', 'Aberto'], ['aguardando', 'Aguardando'], ['resolvido', 'Resolvido']]) {
    const item = no('span', 'legenda-item')
    const marca = no('span', `legenda-marca legenda-${sit}`, MARCA_LEGENDA[sit])
    marca.setAttribute('aria-hidden', 'true')
    item.append(marca, no('span', null, rot))
    raiz.append(item)
  }
  return raiz
}

export function montar(el) {
  el.innerHTML = `
    <div class="mapa-tela">
      <div class="mapa-filtros">
        <div class="mapa-status" role="group" aria-label="Situação"></div>
      </div>
      <div class="mapa-aviso" role="status" hidden></div>
      <div class="mapa-aviso" role="status" hidden data-gps></div>
      <div class="mapa-area">
        <div class="mapa-leaflet"></div>
        <button type="button" class="mapa-perto secundario">◎ Perto de mim</button>
        <a class="mapa-relatar" href="#/relatar">＋ Relatar um problema</a>
      </div>
    </div>`
  const barraStatus = el.querySelector('.mapa-status')
  const aviso = el.querySelector('.mapa-aviso:not([data-gps])')
  const avisoGps = el.querySelector('.mapa-aviso[data-gps]')
  const area = el.querySelector('.mapa-area')
  area.append(legenda())

  const map = L.map(el.querySelector('.mapa-leaflet'), { zoomControl: false, ...opcoesMapa(config) })
    .setView(config.centro, config.zoom)
  L.control.zoom({ position: 'topright' }).addTo(map)
  L.tileLayer(config.tileUrl, { attribution: config.tileAttribution, maxZoom: 19 }).addTo(map)
  const camada = L.layerGroup().addTo(map)
  let marcaUsuario = null

  let ativo = true
  let posicao = null
  let statusAtual = null
  let seq = 0

  const mostrarAviso = (txt) => {
    aviso.textContent = txt || ''
    aviso.hidden = !txt
  }

  const mostrarAvisoGps = (txt) => {
    avisoGps.textContent = txt || ''
    avisoGps.hidden = !txt
  }

  let fecharCartao = null
  let fecharPergunta = null
  const aoTocarPino = (problema) => {
    if (fecharPergunta) fecharPergunta()
    fecharCartao = abrirCartao(el, problema, { pos: posicao })
  }

  // Sorteio de pergunta: silencioso; só abre se não houver outro cartão na tela.
  let ultimaSorteada = null
  let ultimaSorteadaMs = null
  async function tentarSortear(p) {
    if (!sessaoAtual().usuario) return
    const agora = Date.now()
    if (!deveSortearDeNovo(ultimaSorteada, p, agora, ultimaSorteadaMs)) return
    ultimaSorteada = p
    ultimaSorteadaMs = agora
    try {
      const pergunta = await sortearPergunta(p.lat, p.lng)
      if (!ativo || !pergunta) return
      if (el.querySelector('.folha')) return
      fecharPergunta = abrirPergunta(el, pergunta, { aoResponder: carregar })
    } catch { /* erros do sorteio não aparecem */ }
  }

  // Pergunta de novo quando a pessoa anda (spec 5.2): com a tela aberta e visível e a conta
  // logada, acompanha a posição e repassa a tentarSortear (que aplica 100 m + 60 s). Só começa
  // depois de uma posição já obtida (a permissão já foi dada): não pede permissão sozinho.
  // Não mexe na vista do mapa.
  let podeVigiar = false
  let pararVigia = null
  function vigiar() {
    if (pararVigia || !ativo || !podeVigiar || document.visibilityState !== 'visible') return
    if (!sessaoAtual().usuario) return
    pararVigia = observarPosicao((p) => {
      if (!ativo) return
      posicao = p
      marcarUsuario(p)
      tentarSortear(p)
    })
  }
  function pararDeVigiar() {
    if (pararVigia) pararVigia()
    pararVigia = null
  }

  function marcarUsuario(p) {
    if (marcaUsuario) marcaUsuario.setLatLng([p.lat, p.lng])
    else {
      marcaUsuario = L.circleMarker([p.lat, p.lng], {
        radius: 8, color: '#fff', weight: 3, fillColor: '#2f7bff', fillOpacity: 1, interactive: false,
      }).addTo(map)
    }
  }

  async function carregar() {
    const minha = ++seq
    try {
      const linhas = await problemasNoMapa({
        userLat: posicao?.lat ?? null,
        userLng: posicao?.lng ?? null,
        status: statusAtual,
      })
      if (!ativo || minha !== seq) return
      mostrarAviso('')
      camada.clearLayers()
      const corAguardando = getComputedStyle(document.documentElement).getPropertyValue('--aguardando').trim() || '#757575'
      for (const p of linhas) {
        const est = estiloPino(p)
        const pos = [p.lat, p.lng]
        if (est.tipo === 'area') {
          L.circle(pos, {
            radius: est.raio_m, color: corAguardando, weight: 2, dashArray: '6 6',
            fillColor: corAguardando, fillOpacity: 0.25, opacity: 0.8, interactive: false,
          }).addTo(camada)
        } else {
          L.marker(pos, { icon: iconeDoPino(p), keyboard: true, title: categoria(est.categoria).rotulo })
            .on('click', () => aoTocarPino(p))
            .addTo(camada)
        }
      }
    } catch (err) {
      if (!ativo || minha !== seq) return
      mostrarAviso(mensagemDe(err instanceof ErroApp ? err.codigo : 'desconhecido'))
    }
  }

  function botao(rotulo, aoClicar, pressionado) {
    const b = no('button', 'chip secundario', rotulo)
    b.type = 'button'
    b.setAttribute('aria-pressed', String(pressionado))
    b.addEventListener('click', aoClicar)
    return b
  }

  for (const s of STATUS) {
    const b = botao(s.rotulo, () => {
      statusAtual = s.valor
      for (const x of barraStatus.children) x.setAttribute('aria-pressed', String(x === b))
      carregar()
    }, s.valor === statusAtual)
    barraStatus.append(b)
  }

  el.querySelector('.mapa-perto').addEventListener('click', async () => {
    try {
      const p = await obterPosicao()
      if (!ativo) return
      posicao = p
      marcarUsuario(p)
      if (!dentroDosLimites(config, p.lat, p.lng)) {
        mostrarAvisoGps(mensagemDe('fora_da_area'))
        return
      }
      map.setView([p.lat, p.lng], 16)
      mostrarAvisoGps('')
      carregar()
      tentarSortear(p)
      podeVigiar = true
      vigiar()
    } catch {
      if (ativo) mostrarAvisoGps(AVISO_SEM_GPS)
    }
  })

  const aoVoltar = () => {
    if (document.visibilityState === 'visible') {
      carregar()
      vigiar()
    } else {
      pararDeVigiar()
    }
  }
  document.addEventListener('visibilitychange', aoVoltar)

  carregar()
  // Posição sem bloquear: mostra o mapa já e recarrega quando chegar.
  obterPosicao().then((p) => {
    if (!ativo) return
    posicao = p
    marcarUsuario(p)
    carregar()
    tentarSortear(p)
    podeVigiar = true
    vigiar()
  }).catch(() => {})

  return () => {
    ativo = false
    pararDeVigiar()
    if (fecharCartao) fecharCartao()
    if (fecharPergunta) fecharPergunta()
    document.removeEventListener('visibilitychange', aoVoltar)
    marcaUsuario = null
    map.remove()
  }
}
