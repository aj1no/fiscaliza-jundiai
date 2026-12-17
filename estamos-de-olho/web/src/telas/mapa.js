// Mapa da v5 (div#atlas e dialog#info de juntos-verde/index.html), rota `mapa`. Porta o main.js da
// v5: base e lugares (v5/base.js e v5/lugares.js, intactos), tema, favoritos, camadas, ficha de
// lugar, compartilhar, teclado, escala, zoom, cidade, GPS ao entrar (v5/gps.js) e o diálogo
// "Dados do mapa". Os pinos das ocorrências, o cartão e as perguntas entram na Tarefa 3, pelos
// pontos de encaixe `aoCarregarEstilo`, `antesDoClique` e `limpezas`. Carregado sob demanda por
// telas/mapa-carregador.js, para o MapLibre ficar fora do pacote da home.
import maplibregl from 'maplibre-gl'
import { no } from '../dom.js'
import { lerValidacaoSorteio, lerRelatosParaPublicar, lerConfirmacoesParaResolver } from '../config-db.js'
import { abrirV5, telaAnterior } from '../v5/casca.js'
import { criarMapa, base, limite, origem, dentroDoRecorte } from '../v5/base.js'
import { icon, rotulos, cor, distancia, sprites, adicionarLocais, filtrar, regras } from '../v5/lugares.js'
import { raio } from '../v5/presenca.js'
import { criarGps } from '../v5/gps.js'
import { posInicial as calcularPosInicial, lerLinkDeLocal, textoDistancia, chaveLugar as key, ponto } from '../v5/atlas.js'
import { PRIVACIDADE, ATRIBUICAO, paragrafosComoFunciona } from '../v5/textos-servico.js'

export const TITULO = 'Juntos de Olho • Jundiaí, SP'

// Dados públicos da v5 em web/public/juntos/, relativos à base do app.
const pastaJuntos = () => new URL(import.meta.env.BASE_URL + 'juntos/', location.href)

function obter(chave, valor) {
  try {
    return JSON.parse(localStorage.getItem(chave)) ?? valor
  } catch {
    return valor
  }
}

// Lugares, índice, linhas e ícones: lidos uma vez por página, como o `dados` da v5. Uma falha
// libera nova tentativa na próxima entrada no mapa.
let dados = null
function carregarDados() {
  if (!dados) {
    const ler = async (nome) => {
      const r = await fetch(new URL(nome + '.json', pastaJuntos()))
      if (!r.ok) throw Error(nome)
      return r.json()
    }
    dados = Promise.all([ler('locais'), ler('busca'), ler('linhas'), ler('paradas'), sprites()]).then(
      ([l, b, linhas, pontos, imagens]) => {
        const lista = l.concat(
          pontos.map(([lng, lat, nome, osm]) => ({
            pt: [lng, lat],
            nome: nome || 'Parada de ônibus',
            cat: 'parada',
            rank: 10,
            osm,
          })),
        )
        lista.forEach((p, id) => (p.id = id))
        const indice = lista.concat(
          b.map(([nome, cat, x, y]) => ({ nome, cat, pt: [x, y], rank: cat === 'bairro' ? 2 : 12 })),
        )
        return { lista, indice, linhas, imagens }
      },
    )
    dados.catch(() => {
      dados = null
    })
  }
  return dados
}

// Gancho para a Tarefa 3 (pinos, cartão e perguntas): null fora do mapa.
let gancho = null
export const ganchoDoMapa = () => gancho

// primeiraTela: o mapa é a primeira tela da página. O carregador mede isso antes do import, porque
// a troca de tela já foi registrada quando o módulo chega.
export function montar(el, params = {}, { primeiraTela = telaAnterior() === null } = {}) {
  // Link de consulta (?local= ou ?p=) só vale quando o mapa é a primeira tela da página, como no
  // iniciar() da v5, que só o lê uma vez, ao carregar.
  const aplicarLink = primeiraTela
  const { conteudo: atlas, fechar: fecharCasca } = abrirV5(el, 'v5-atlas', TITULO, { mapa: true })
  const $ = (id) => atlas.querySelector('#' + id)
  let ativo = true,
    timer,
    map = null,
    gps = null,
    info = null,
    marcador = null,
    eu = null
  // Tudo o que desmontar() desfaz antes de remover o mapa (ouvintes globais e, na Tarefa 3, os
  // timers e as consultas dos pinos e das perguntas).
  const limpezas = []
  const ouvir = (alvo, tipo, fn) => {
    alvo.addEventListener(tipo, fn)
    limpezas.push(() => alvo.removeEventListener(tipo, fn))
  }

  function desmontar() {
    if (!ativo) return
    ativo = false
    gancho = null
    clearTimeout(timer)
    gps?.destruir()
    for (const limpar of limpezas) limpar()
    marcador?.remove()
    eu?.remove()
    map?.remove()
    if (info?.open) info.close()
    info?.remove()
    document.documentElement.classList.remove('noite')
    fecharCasca()
  }

  try {
    const btn = (nome, simbolo, fn, cls = 'icone') => {
      const b = no('button', cls)
      b.title = nome
      b.setAttribute('aria-label', nome)
      b.onclick = fn
      b.append(icon(simbolo))
      return b
    }
    function aviso(txt, ms = 4200) {
      if (!ativo) return
      clearTimeout(timer)
      $('mensagem').textContent = txt
      $('mensagem').hidden = !txt
      if (ms) timer = setTimeout(() => aviso('', 0), ms)
    }
    function salvarLocal(chave, v) {
      try {
        localStorage.setItem(chave, JSON.stringify(v))
      } catch {
        aviso('O navegador não permitiu salvar neste aparelho.')
      }
    }
    const mobile = () => matchMedia('(max-width:740px)').matches
    const posInicial = () =>
      calcularPosInicial({ largura: innerWidth, altura: innerHeight, mobile: mobile(), centro: origem })

    let escuro = obter('jdo-verde-tema', false),
      salvos = obter('edo-salvos', []),
      modo = '',
      atual = null,
      pos = null,
      imagens = null,
      lista = [],
      linhas = {},
      indice = []
    const aoFecharFicha = new Set()

    function tema() {
      document.documentElement.classList.toggle('noite', escuro)
      $('tema').replaceChildren(icon(escuro ? 'sun' : 'moon'))
      $('tema').title = escuro ? 'Modo claro' : 'Modo escuro'
      $('tema').setAttribute('aria-label', $('tema').title)
    }
    tema()

    // Estilo da v5 com o PMTiles da pasta juntos/ (base.js aponta para a raiz da página).
    function atualizarEstilo() {
      const estilo = base(escuro, $('divisas').checked, $('nomes').checked)
      estilo.sources.cidade.url = 'pmtiles://' + new URL('jundiai.pmtiles', pastaJuntos()).href
      return estilo
    }
    const centro = posInicial()
    map = criarMapa('mapa', { center: centro.center, zoom: centro.zoom, style: atualizarEstilo() })
    map.jumpTo({ center: map.unproject(centro.pontoCentral) })
    map.touchZoomRotate.disableRotation()
    map.addControl(new maplibregl.ScaleControl({ maxWidth: 100 }), 'bottom-left')
    map.on('error', (e) => {
      console.error(e.error)
      $('aguarde').hidden = true
      aviso('Falha ao carregar parte do mapa. Confira a conexão e recarregue.', 7500)
    })

    function filtros() {
      filtrar(map, atual?.id)
    }
    // Camadas próprias recolocadas a cada estilo novo (setStyle do tema apaga todas). A Tarefa 3
    // registra aqui as dos pinos das ocorrências.
    const aoCarregarEstilo = []
    function montarLocais() {
      if (!imagens || map.getSource('pontos')) return
      adicionarLocais(map, lista, imagens, escuro)
      filtros()
      precisao()
      for (const fn of aoCarregarEstilo) fn()
    }
    map.on('style.load', montarLocais)
    carregarDados()
      .then((d) => {
        if (!ativo) return
        ;({ lista, indice, linhas, imagens } = d)
        if (map.getLayer('fundo')) montarLocais()
        $('aguarde').hidden = true
        if (aplicarLink && !location.hash.startsWith('#mapa/')) {
          const p = lerLinkDeLocal(location.search, indice, dentroDoRecorte)
          if (p) selecionar(p)
        }
      })
      .catch((e) => {
        if (!ativo) return
        console.error(e)
        $('aguarde').setAttribute('role', 'alert')
        $('aguarde').textContent = 'Não foi possível carregar os locais. Recarregue o mapa.'
      })

    function mover(p, zoom) {
      map.easeTo({
        center: p,
        offset: mobile() ? [0, -52] : [Math.min(170, innerWidth * 0.17), -32],
        zoom,
        duration: 500,
      })
    }
    function recarregar() {
      map.setStyle(atualizarEstilo(), { diff: false })
    }
    $('tema').onclick = () => {
      escuro = !escuro
      tema()
      salvarLocal('jdo-verde-tema', escuro)
      recarregar()
    }
    $('divisas').onchange = $('nomes').onchange = recarregar
    $('mais').onclick = () => map.zoomIn()
    $('menos').onclick = () => map.zoomOut()
    $('inicio').onclick = () => {
      reset()
      const { center, zoom, offset } = posInicial()
      map.easeTo({ center, zoom, offset, duration: 520 })
    }
    $('cidade').onclick = () => {
      reset()
      map.fitBounds(limite[0].concat(limite[1]), {
        padding: mobile()
          ? { top: 194, right: 25, bottom: 65, left: 25 }
          : { top: 42, right: 78, bottom: 65, left: 385 },
        duration: 550,
      })
    }
    function camadas(mostrar) {
      const devolver = $('opcoes').contains(document.activeElement)
      $('opcoes').hidden = !mostrar
      if (mostrar) $('sairCamadas').focus()
      else if (devolver) $('camadas').focus()
      $('camadas').setAttribute('aria-expanded', mostrar)
    }
    $('camadas').onclick = () => camadas($('opcoes').hidden)
    $('sairCamadas').onclick = () => camadas(false)

    // "Dados do mapa": conteúdo da v5 e, depois dele, as regras, a privacidade e as atribuições
    // do serviço conectado.
    info = document.getElementById('v5-info').content.firstElementChild.cloneNode(true)
    for (const e of info.querySelectorAll('[data-i]')) e.append(icon(e.dataset.i))
    const regrasServico = no('div')
    const textoRegras = (opcoes) =>
      regrasServico.replaceChildren(...paragrafosComoFunciona(opcoes).map((t) => no('p', null, t)))
    textoRegras({ sorteio: null, publicar: null, resolver: null })
    Promise.all([lerValidacaoSorteio(), lerRelatosParaPublicar(), lerConfirmacoesParaResolver()])
      .then(([sorteio, publicar, resolver]) => {
        if (ativo) textoRegras({ sorteio, publicar, resolver })
      })
      .catch(() => {})
    const atribuicao = no('p')
    const osm = no('a', null, ATRIBUICAO.rotuloOsm)
    osm.href = ATRIBUICAO.urlOsm
    osm.target = '_blank'
    osm.rel = 'noopener'
    atribuicao.append(ATRIBUICAO.bairros, osm, ATRIBUICAO.fim)
    info.append(
      no('h3', null, 'Como funciona'),
      regrasServico,
      no('h3', null, 'Privacidade'),
      ...PRIVACIDADE.map((t) => no('p', null, t)),
      no('h3', null, 'Atribuições'),
      atribuicao,
    )
    el.append(info)
    $('fontes').onclick = $('dados-mapa').onclick = () => {
      camadas(false)
      info.showModal()
    }
    info.querySelector('#sairSobre').onclick = () => info.close()
    info.onclick = (e) => {
      if (e.target === info) info.close()
    }

    function simbolo(p) {
      const s = no('span', 'simbolo')
      s.style.setProperty('--c', cor(p))
      s.append(icon(p.icone || p.cat))
      return s
    }
    function fecharFicha() {
      const selecionado = atual
      $('ficha').hidden = true
      atual = null
      marcador?.remove()
      marcador = null
      if (selecionado) {
        filtros()
        for (const fn of aoFecharFicha) fn()
      }
    }
    function reset() {
      fecharFicha()
      camadas(false)
      modo = ''
      $('lista').hidden = true
      $('explorar').hidden = false
      $('salvos').setAttribute('aria-pressed', 'false')
      filtros()
    }
    const distanciaTexto = (pt) => textoDistancia(distancia(pt, pos.pt))
    function subtitulo(p) {
      if (p.cat === 'parada') return 'Parada · OSM ' + p.osm
      if (p.cat === 'rua' || p.cat === 'bairro') return rotulos[p.cat] + ' · Jundiaí'
      return [rotulos[p.cat], p.bairro].filter(Boolean).join(' · ')
    }
    function resultados(titulo, itens, vazio) {
      fecharFicha()
      camadas(false)
      $('explorar').hidden = true
      $('lista').hidden = false
      const top = no('div', 'titulo')
      top.append(no('h2', null, titulo), btn('Fechar lista', 'x', reset))
      const r = no('div')
      r.id = 'resultados'
      $('lista').replaceChildren(top, r)
      top.querySelector('button').focus()
      if (!itens.length) {
        r.append(no('p', null, vazio))
        return
      }
      let n = 0
      const mais = no('button', 'mais', 'Ver mais')
      const exibir = () => {
        mais.remove()
        for (const p of itens.slice(n, n + 40)) {
          const b = no('button', 'item')
          const t = no('span')
          t.append(
            no('strong', null, p.nome),
            no('small', null, subtitulo(p) + (pos ? ' · ' + distanciaTexto(p.pt) : '')),
          )
          b.append(simbolo(p), t, icon('next'))
          b.onclick = () => selecionar(p)
          r.append(b)
        }
        n += 40
        if (n < itens.length) r.append(mais)
      }
      mais.onclick = exibir
      exibir()
    }
    function favoritos() {
      if (modo === 'salvos') return reset()
      reset()
      modo = 'salvos'
      $('salvos').setAttribute('aria-pressed', 'true')
      const itens = salvos.map((k) => indice.find((p) => key(p) === k)).filter(Boolean)
      resultados('Salvos', itens, 'Abra um local no mapa e toque na estrela para guardá-lo aqui.')
    }
    $('salvos').onclick = favoritos
    ouvir(document, 'keydown', (e) => {
      if (document.querySelector('dialog[open]')) return
      if (e.key === 'Escape') {
        if (!$('opcoes').hidden) camadas(false)
        else if (atual) $('ficha').querySelector('[aria-label="Fechar local"]').click()
        else reset()
      }
    })
    async function copiar(p) {
      const url = new URL(location.href)
      url.search = ''
      url.hash = 'mapa'
      if (p.cat === 'pin') url.searchParams.set('p', p.pt.join(','))
      else url.searchParams.set('local', key(p))
      try {
        if (navigator.share) {
          await navigator.share({ title: p.nome, url: url.href })
          return
        }
        await navigator.clipboard.writeText(url.href)
        if (!ativo) return
        aviso('Link do local copiado.')
      } catch (e) {
        if (!ativo) return
        if (e.name !== 'AbortError') prompt('Copie o link deste local', url.href)
      }
    }
    function textoCoords(p) {
      return p.pt[1].toFixed(5) + ', ' + p.pt[0].toFixed(5) + (pos ? ' · ' + distanciaTexto(p.pt) : '')
    }
    function selecionar(p, aproximar = true) {
      camadas(false)
      fecharFicha()
      atual = p
      filtros()
      if (mobile()) $('lista').hidden = true
      const el = no('div'),
        sm = no('div', 'escolha')
      sm.style.setProperty('--c', cor(p))
      sm.append(icon(p.icone || p.cat))
      el.append(sm)
      marcador = new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, -4] })
        .setLngLat(p.pt)
        .addTo(map)
      const invocador = document.activeElement
      const f = $('ficha')
      f.hidden = false
      f.tabIndex = -1
      f.focus({ preventScroll: true })
      f.replaceChildren()
      const top = no('div', 'titulo')
      top.append(simbolo(p), no('div', null, subtitulo(p)))
      if (p.cat !== 'pin') {
        const fav = btn('Salvar local', 'star', () => {
          const k = key(p)
          salvos = salvos.includes(k) ? salvos.filter((x) => x !== k) : [k, ...salvos]
          salvarLocal('edo-salvos', salvos)
          atualizar()
        })
        const atualizar = () => {
          const s = salvos.includes(key(p))
          fav.setAttribute('aria-pressed', s)
          fav.title = s ? 'Remover dos salvos' : 'Salvar local'
          fav.setAttribute('aria-label', fav.title)
        }
        atualizar()
        top.append(fav)
      }
      top.append(
        btn('Fechar local', 'x', () => {
          fecharFicha()
          if (modo === 'salvos') {
            modo = ''
            favoritos()
          } else if (modo) $('lista').hidden = false
          else reset()
          if (invocador?.isConnected && invocador !== document.body && invocador.getClientRects().length)
            invocador.focus()
          else $('inicio').focus()
        }),
      )
      f.append(top, no('h2', null, p.nome))
      if (p.ref && p.ref !== p.bairro && p.ref.length < 124) f.append(no('p', null, p.ref))
      const det = no('p', null, textoCoords(p))
      det.id = 'coords'
      f.append(det)
      if (p.osm) f.append(no('p', null, 'Parada colaborativa. Linhas urbanas não confirmadas neste ponto.'))
      const a = no('div', 'actions')
      const ir = btn('Aproximar', 'locate', () => mover(p.pt, Math.min(19, Math.max(map.getZoom() + 1, 17))), '')
      ir.append('Aproximar')
      const share = btn('Compartilhar', 'share', () => copiar(p), '')
      share.append('Compartilhar')
      a.append(ir, share)
      f.append(a)
      if (linhas[p.terminal]) {
        const link = no('a', null, 'Horários no SITU ↗')
        link.href = 'https://situ.jundiai.sp.gov.br/' + p.terminal + '.php'
        link.target = '_blank'
        link.rel = 'noopener'
        const t = no('h3', null, 'Linhas · ')
        t.append(link)
        f.append(t)
        for (const [codigo, nome] of linhas[p.terminal]) {
          const l = no('div', 'linha')
          l.append(no('b', null, codigo), no('span', null, nome))
          f.append(l)
        }
      }
      f.scrollTop = 0
      if (aproximar) mover(p.pt, p.cat === 'bairro' ? 14.5 : p.cat === 'rua' ? 16.2 : 16.7)
    }
    const pins = Object.keys(regras)
    // Antes da consulta aos lugares: quem devolver true fica com o clique (na Tarefa 3, o toque
    // num pino de ocorrência tem prioridade sobre a ficha de lugar e o toque livre).
    const antesDoClique = []
    map.on('click', (e) => {
      if (e.originalEvent.target.closest('.pino-relato')) return
      if (antesDoClique.some((fn) => fn(e))) return
      if (!$('opcoes').hidden) {
        camadas(false)
        return
      }
      if (!map.getLayer('destaque')) return
      const f = map.queryRenderedFeatures(e.point, { layers: pins })[0]
      if (f) {
        selecionar(lista[f.properties.id])
        return
      }
      if (atual || modo) {
        reset()
        return
      }
      const xy = e.lngLat.toArray()
      if (dentroDoRecorte(xy)) selecionar(ponto(xy), mobile())
    })
    map.on('mousemove', (e) => {
      if (map.getLayer('destaque'))
        map.getCanvas().style.cursor = map.queryRenderedFeatures(e.point, { layers: pins }).length
          ? 'pointer'
          : ''
    })
    function precisao() {
      if (!map.getSource('cidade') || !map.getLayer('destaque')) return
      if (!map.getSource('precisao')) {
        map.addSource('precisao', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
        map.addLayer(
          {
            id: 'alcance',
            filter: ['==', ['get', 'tipo'], 'gps'],
            type: 'fill',
            source: 'precisao',
            paint: { 'fill-color': '#1b77fe', 'fill-opacity': 0.12, 'fill-outline-color': '#2577d7' },
          },
          'paradas',
        )
        // Contorno do raio de relato: fica oculto até a marcação do relato (etapa 3).
        map.addLayer(
          {
            id: 'limite-relato',
            type: 'line',
            source: 'precisao',
            filter: ['==', ['get', 'tipo'], 'limite'],
            layout: { visibility: 'none' },
            paint: {
              'line-color': escuro ? '#82eda6' : '#03594d',
              'line-dasharray': [3, 2],
              'line-width': 2,
            },
          },
          'paradas',
        )
      }
      if (!pos) {
        map.getSource('precisao').setData({ type: 'FeatureCollection', features: [] })
        return
      }
      const [x, y] = pos.pt
      function circulo(tipo, metros) {
        const delta = ((metros / 6371000) * 180) / Math.PI
        const pontos = Array.from({ length: 96 }, (_, i) => {
          const angulo = (i * Math.PI) / 48
          return [x + (delta * Math.cos(angulo)) / Math.cos((y * Math.PI) / 180), y + delta * Math.sin(angulo)]
        })
        pontos.push(pontos[0])
        return { type: 'Feature', properties: { tipo }, geometry: { type: 'Polygon', coordinates: [pontos] } }
      }
      map.getSource('precisao').setData({
        type: 'FeatureCollection',
        features: [circulo('limite', raio), ...(Number.isFinite(pos.m) && pos.m > 0 ? [circulo('gps', pos.m)] : [])],
      })
    }

    // GPS: estados de v5/gps.js refletidos no botão, no ponto azul, no círculo e na ficha.
    function mudouGps({ evento, pos: leitura, centralizar }) {
      const g = $('gps')
      if (evento === 'parado') {
        pos = null
        eu?.remove()
        eu = null
        precisao()
        if (atual) $('coords').textContent = textoCoords(atual)
        g.removeAttribute('aria-busy')
        g.classList.remove('ativo')
        $('compartilhar-gps').checked = false
        g.querySelector('b').textContent = 'Minha localização'
        g.title = 'Minha localização'
      } else if (evento === 'buscando') {
        $('compartilhar-gps').checked = true
        g.setAttribute('aria-busy', 'true')
        g.querySelector('b').textContent = 'Localizando…'
      } else if (evento === 'posicao') {
        pos = leitura
        const { pt, m } = pos
        g.removeAttribute('aria-busy')
        g.classList.add('ativo')
        g.title = 'Centralizar na minha localização'
        g.querySelector('b').textContent = 'Minha localização'
        if (!eu) eu = new maplibregl.Marker({ element: no('div', 'me') }).setLngLat(pt).addTo(map)
        else eu.setLngLat(pt)
        precisao()
        if (atual) $('coords').textContent = textoCoords(atual)
        if (centralizar && !atual) map.jumpTo({ center: pt, zoom: m <= 150 ? 16.8 : 14 })
      }
      // TODO etapa 3: 'expirou' (leitura passou da validade) atualiza "Confirme o local", como o
      // fiscal.atualizarGps() da v5. Sem a marcação do relato, nada muda na tela.
    }
    gps = criarGps({
      geolocation: window.isSecureContext ? navigator.geolocation ?? null : null,
      documento: document,
      janela: window,
      dentroDoRecorte,
      aoMudar: mudouGps,
      aoFalhar: (txt) => aviso(txt, 6500),
    })
    function recentrar() {
      reset()
      aviso('', 0)
      gps.localizar()
    }
    $('gps').onclick = $('retomar-gps').onclick = recentrar
    $('compartilhar-gps').onchange = (e) => {
      if (e.target.checked) gps.localizar()
      else gps.parar()
    }

    $('voltar').onclick = () => {
      location.hash = 'inicio-site'
    }
    // Até a etapa 3, #mapa/relatar abre a tela de relatar atual.
    $('relatar-painel').onclick = $('relatar-mapa').onclick = () => {
      location.hash = 'mapa/relatar'
    }
    const canvas = map.getCanvas()
    canvas.setAttribute(
      'aria-label',
      'Mapa de Jundiaí. Mova com as setas, amplie com mais e menos e marque o centro com Enter.',
    )
    canvas.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return
      const pt = map.getCenter().toArray()
      if (dentroDoRecorte(pt)) selecionar(ponto(pt))
      else aviso('Mova o centro para a área de Jundiaí.')
    })

    gancho = {
      map,
      mostrarAviso: (texto, ms) => aviso(texto, ms),
      aoFecharFicha(fn) {
        aoFecharFicha.add(fn)
        return () => aoFecharFicha.delete(fn)
      },
      fichaAberta: () => atual !== null,
      posicao: () => pos,
    }

    // Entrada no mapa (navegar() da v5): pede a localização, ou espera a aba voltar.
    if (document.hidden) gps.adiar()
    else gps.localizar()
    $('inicio').focus({ preventScroll: true })

    return desmontar
  } catch (e) {
    desmontar()
    throw e
  }
}
