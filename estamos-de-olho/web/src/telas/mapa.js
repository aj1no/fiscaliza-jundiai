import L from 'leaflet'
import { config } from '../config.js'
import { problemasNoMapa } from '../api.js'
import { obterPosicao } from '../geo.js'
import { CATEGORIAS, categoria } from '../categorias.js'
import { estiloMarcador } from '../marcadores.js'
import { textoAguardando, textoDiasAberto } from '../formato.js'
import { ErroApp, mensagemDe } from '../erros.js'

const STATUS = [
  { valor: null, rotulo: 'Todos' },
  { valor: 'abertos', rotulo: 'Abertos' },
  { valor: 'resolvidos', rotulo: 'Resolvidos' },
]

function no(tag, classe, texto) {
  const e = document.createElement(tag)
  if (classe) e.className = classe
  if (texto !== undefined) e.textContent = texto
  return e
}

function popupDe(p) {
  const cat = categoria(p.categoria)
  const raiz = no('div', 'popup-problema')
  raiz.append(no('strong', null, cat ? cat.rotulo : 'Problema'))
  if (p.status === 'pendente') {
    raiz.append(no('div', 'selo-aguardando', textoAguardando(p.relatores, p.limiar_publicacao)))
  } else if (p.status === 'resolvido') {
    raiz.append(no('div', null, 'resolvido'))
  } else {
    raiz.append(no('div', null, textoDiasAberto(p.dias_aberto)))
  }
  const ver = no('a', 'btn', 'Ver detalhes')
  ver.href = `#/p/${encodeURIComponent(p.id)}`
  raiz.append(ver)
  return raiz
}

export function montar(el) {
  el.innerHTML = `
    <div class="mapa-tela">
      <div class="mapa-filtros">
        <div class="mapa-status" role="group" aria-label="Situação"></div>
        <div class="mapa-categorias" role="group" aria-label="Categorias"></div>
      </div>
      <div class="mapa-aviso" role="status" hidden></div>
      <div class="mapa-leaflet"></div>
      <a class="mapa-mais" href="#/relatar" aria-label="Relatar um problema">+</a>
    </div>`
  const barraStatus = el.querySelector('.mapa-status')
  const barraCats = el.querySelector('.mapa-categorias')
  const aviso = el.querySelector('.mapa-aviso')

  const map = L.map(el.querySelector('.mapa-leaflet'), { zoomControl: true }).setView(config.centro, config.zoom)
  L.tileLayer(config.tileUrl, { attribution: config.tileAttribution, maxZoom: 19 }).addTo(map)
  const camada = L.layerGroup().addTo(map)
  let marcaUsuario = null

  let ativo = true
  let posicao = null
  let statusAtual = null
  const catsAtivas = new Set()
  let seq = 0

  const mostrarAviso = (txt) => {
    aviso.textContent = txt || ''
    aviso.hidden = !txt
  }

  async function carregar() {
    const minha = ++seq
    try {
      const linhas = await problemasNoMapa({
        userLat: posicao?.lat ?? null,
        userLng: posicao?.lng ?? null,
        categorias: [...catsAtivas],
        status: statusAtual,
      })
      if (!ativo || minha !== seq) return
      mostrarAviso('')
      camada.clearLayers()
      for (const p of linhas) {
        const est = estiloMarcador(p)
        const pos = [p.lat, p.lng]
        let forma
        if (est.tipo === 'area') {
          forma = L.circle(pos, {
            radius: est.raio_m, color: est.cor, weight: 2, dashArray: '6 6',
            fillColor: est.cor, fillOpacity: est.opacidade, opacity: 0.7,
          })
        } else {
          forma = L.circleMarker(pos, {
            radius: 11, color: '#141414', weight: 2, opacity: est.opacidade,
            fillColor: est.cor, fillOpacity: est.opacidade,
          })
        }
        forma.bindPopup(() => popupDe(p))
        forma.addTo(camada)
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
  for (const c of CATEGORIAS) {
    const b = botao(c.rotulo, () => {
      if (catsAtivas.has(c.id)) catsAtivas.delete(c.id)
      else catsAtivas.add(c.id)
      b.setAttribute('aria-pressed', String(catsAtivas.has(c.id)))
      carregar()
    }, false)
    barraCats.append(b)
  }

  const aoVoltar = () => { if (document.visibilityState === 'visible') carregar() }
  document.addEventListener('visibilitychange', aoVoltar)

  carregar()
  // Posição sem bloquear: mostra o mapa já e recarrega quando chegar.
  obterPosicao().then((p) => {
    if (!ativo) return
    posicao = p
    marcaUsuario = L.circleMarker([p.lat, p.lng], {
      radius: 8, color: '#fff', weight: 3, fillColor: '#2f7bff', fillOpacity: 1, interactive: false,
    }).addTo(map)
    carregar()
  }).catch(() => {})

  return () => {
    ativo = false
    document.removeEventListener('visibilitychange', aoVoltar)
    marcaUsuario = null
    map.remove()
  }
}
