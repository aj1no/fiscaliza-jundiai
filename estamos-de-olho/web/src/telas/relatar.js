import L from 'leaflet'
import { config } from '../config.js'
import { supabase } from '../supabase.js'
import { relatar, problemasProximos, detalheProblema } from '../api.js'
import { obterPosicao, distanciaMetros } from '../geo.js'
import { CATEGORIAS, categoria } from '../categorias.js'
import { comprimirImagem } from '../imagem.js'
import { ErroApp, mensagemDe, ehSucessoEquivalente } from '../erros.js'
import { sessaoAtual } from '../sessao.js'
import { definirAviso } from '../aviso.js'

const RAIO_PADRAO = 150
const DESCRICAO_MAX = 500
const ROTULOS_STATUS = { pendente: 'Aguardando confirmação', aberto: 'Aberto', resolvido: 'Resolvido' }

const no = (tag, classe, texto) => {
  const e = document.createElement(tag)
  if (classe) e.className = classe
  if (texto !== undefined) e.textContent = texto
  return e
}
const codigoDe = (err) => (err instanceof ErroApp ? err.codigo : 'desconhecido')

// Mantém o ponto dentro do círculo (centro, raioM). Fora dele, volta para a borda, na mesma direção.
export function limitarAoRaio(centro, ponto, raioM) {
  const d = distanciaMetros(centro, ponto)
  if (d <= raioM) return { lat: ponto.lat, lng: ponto.lng }
  const f = raioM / d
  return {
    lat: centro.lat + (ponto.lat - centro.lat) * f,
    lng: centro.lng + (ponto.lng - centro.lng) * f,
  }
}

async function lerRaioPresenca() {
  try {
    const { data } = await supabase.from('config').select('valor').eq('chave', 'raio_presenca_m').maybeSingle()
    const n = Number(data?.valor)
    return Number.isFinite(n) && n > 0 ? n : RAIO_PADRAO
  } catch {
    return RAIO_PADRAO
  }
}

function mensagemDeSucesso(d) {
  if (d && d.status === 'pendente') {
    const n = Number(d.limiar_publicacao)
    const quem = Number.isFinite(n) && n > 0 ? `${n} pessoas` : 'outras pessoas'
    return `Relato enviado. Ele aparece no mapa quando ${quem} confirmarem.`
  }
  return 'Relato somado ao problema.'
}

export function montar(el, params = {}) {
  let ativo = true
  let mapa = null
  let raioM = RAIO_PADRAO
  let urlFoto = null
  let enviando = false
  let seq = 0

  const fixo = params.problema ?? null
  const s = {
    pos: null, pino: null, categoria: null, problemaId: fixo,
    foto: null, descricao: '', proximos: [],
  }

  const raiz = no('section', 'relatar')
  el.replaceChildren(raiz)

  const limparMapa = () => { if (mapa) { mapa.remove(); mapa = null } }
  const limparFoto = () => { if (urlFoto) { URL.revokeObjectURL(urlFoto); urlFoto = null } }

  function mostrar(...filhos) {
    limparMapa()
    raiz.replaceChildren(...filhos)
  }
  const botao = (rotulo, aoClicar, classe = '') => {
    const b = no('button', classe, rotulo)
    b.type = 'button'
    b.addEventListener('click', aoClicar)
    return b
  }
  const aviso = (texto, tipo = 'erro') => {
    const p = no('p', `detalhe-msg ${tipo}`, texto)
    p.setAttribute('role', tipo === 'erro' ? 'alert' : 'status')
    return p
  }
  const titulo = (t, passo) => {
    const h = no('header', 'relatar-topo')
    h.append(no('h1', null, t))
    if (passo) h.append(no('p', 'detalhe-sub', passo))
    return h
  }

  // 1) GPS
  async function etapaGps() {
    const minha = ++seq
    mostrar(titulo('Relatar um problema'), no('p', 'dica', 'Obtendo sua localização...'))
    try {
      s.pos = await obterPosicao()
    } catch (err) {
      if (!ativo || minha !== seq) return
      mostrar(titulo('Relatar um problema'), aviso(mensagemDe(codigoDe(err))), botao('Tentar de novo', etapaGps))
      return
    }
    if (!ativo || minha !== seq) return
    raioM = await lerRaioPresenca()
    if (!ativo || minha !== seq) return
    if (fixo) return etapaProblemaFixo()
    s.pino = { lat: s.pos.lat, lng: s.pos.lng }
    etapaPino()
  }

  // Com ?problema=<id>: categoria e problema vêm dele; o pino do relato é a posição do usuário.
  async function etapaProblemaFixo() {
    const minha = ++seq
    try {
      const d = await detalheProblema(fixo, s.pos)
      if (!ativo || minha !== seq) return
      s.categoria = d.categoria
      s.pino = { lat: s.pos.lat, lng: s.pos.lng }
      etapaFoto()
    } catch (err) {
      if (!ativo || minha !== seq) return
      const voltar = no('a', 'btn secundario', 'Voltar ao mapa')
      voltar.href = '#/'
      mostrar(titulo('Relatar um problema'), aviso(mensagemDe(codigoDe(err))), botao('Tentar de novo', etapaProblemaFixo), voltar)
    }
  }

  // 2) Pino arrastável preso ao raio
  function etapaPino() {
    const mapaEl = no('div', 'relatar-mapa')
    const continuar = botao('Confirmar local', () => etapaCategoria())
    mostrar(
      titulo('Onde está o problema?', 'Passo 1 de 5'),
      no('p', 'dica', `Arraste o pino até o problema. Ele fica a até ${raioM} m de você.`),
      mapaEl,
      continuar,
    )
    const centro = [s.pos.lat, s.pos.lng]
    mapa = L.map(mapaEl, { zoomControl: true }).setView(centro, 18)
    L.tileLayer(config.tileUrl, { attribution: config.tileAttribution, maxZoom: 19 }).addTo(mapa)
    L.circle(centro, { radius: raioM, color: '#FFCC00', weight: 2, dashArray: '6 6', fillColor: '#FFCC00', fillOpacity: 0.08 }).addTo(mapa)
    L.circleMarker(centro, { radius: 6, color: '#141414', weight: 2, fillColor: '#4AA8FF', fillOpacity: 1, interactive: false }).addTo(mapa)
    const pino = L.marker([s.pino.lat, s.pino.lng], { draggable: true, keyboard: true, title: 'Pino do problema' }).addTo(mapa)
    const prender = (ll) => {
      const p = limitarAoRaio(s.pos, { lat: ll.lat, lng: ll.lng }, raioM)
      s.pino = p
      pino.setLatLng([p.lat, p.lng])
    }
    pino.on('drag', (e) => prender(e.target.getLatLng()))
    pino.on('dragend', (e) => prender(e.target.getLatLng()))
    mapa.on('click', (e) => prender(e.latlng))
  }

  // 3) Categoria
  function etapaCategoria() {
    const grade = no('div', 'relatar-categorias')
    for (const c of CATEGORIAS) {
      const b = no('button', 'secundario relatar-categoria')
      b.type = 'button'
      b.style.borderColor = c.cor
      b.append(no('span', null, c.rotulo))
      b.addEventListener('click', () => { s.categoria = c.id; s.problemaId = null; etapaProximos() })
      grade.append(b)
    }
    mostrar(
      titulo('Que tipo de problema é?', 'Passo 2 de 5'),
      grade,
      botao('Voltar', etapaPino, 'secundario'),
    )
  }

  // 4) "É algum destes?"
  async function etapaProximos() {
    const minha = ++seq
    mostrar(titulo('É algum destes?', 'Passo 3 de 5'), no('p', 'dica', 'Procurando problemas por perto...'))
    try {
      s.proximos = await problemasProximos({
        categoria: s.categoria, lat: s.pino.lat, lng: s.pino.lng, userLat: s.pos.lat, userLng: s.pos.lng,
      }) ?? []
    } catch (err) {
      if (!ativo || minha !== seq) return
      mostrar(
        titulo('É algum destes?', 'Passo 3 de 5'),
        aviso(mensagemDe(codigoDe(err))),
        botao('Tentar de novo', etapaProximos),
        botao('Voltar', etapaCategoria, 'secundario'),
      )
      return
    }
    if (!ativo || minha !== seq) return
    if (!s.proximos.length) return etapaFoto()
    const lista = no('div', 'relatar-proximos')
    for (const p of s.proximos) {
      const cat = categoria(p.categoria)
      const partes = [ROTULOS_STATUS[p.status] ?? p.status, `a ${Math.round(p.distancia_m)} m`]
      const b = no('button', 'secundario relatar-proximo')
      b.type = 'button'
      b.append(no('strong', null, cat ? cat.rotulo : 'Problema'), no('span', null, partes.join(' · ')))
      b.addEventListener('click', () => { s.problemaId = p.id; etapaFoto() })
      lista.append(b)
    }
    mostrar(
      titulo('É algum destes?', 'Passo 3 de 5'),
      no('p', 'dica', 'Se já existe um relato do mesmo problema, some o seu a ele.'),
      lista,
      botao('Nenhum destes, é um problema novo', () => { s.problemaId = null; etapaFoto() }),
      botao('Voltar', etapaCategoria, 'secundario'),
    )
  }

  const voltarDaFoto = () => (fixo ? (location.hash = `#/p/${encodeURIComponent(fixo)}`) : (s.proximos.length ? etapaProximos() : etapaCategoria()))

  // 5) Foto opcional
  function etapaFoto(erro = null) {
    const entrada = no('input')
    entrada.type = 'file'
    entrada.accept = 'image/*'
    entrada.id = 'relatar-foto'
    const rotulo = no('label', null, 'Foto (opcional)')
    rotulo.htmlFor = entrada.id
    const previa = no('div', 'relatar-previa')
    const pintarPrevia = () => {
      previa.replaceChildren()
      if (!urlFoto) return
      const img = no('img')
      img.src = urlFoto
      img.alt = 'Prévia da foto escolhida'
      previa.append(img, botao('Remover foto', () => { s.foto = null; limparFoto(); pintarPrevia() }, 'secundario'))
    }
    const msg = erro ? aviso(erro) : no('p', 'detalhe-msg')
    entrada.addEventListener('change', async () => {
      const arquivo = entrada.files?.[0]
      if (!arquivo) return
      msg.textContent = 'Preparando a foto...'
      msg.className = 'detalhe-msg'
      try {
        const blob = await comprimirImagem(arquivo)
        if (!ativo) return
        s.foto = blob
        limparFoto()
        urlFoto = URL.createObjectURL(blob)
        msg.textContent = ''
        pintarPrevia()
      } catch {
        if (!ativo) return
        msg.textContent = 'Não foi possível usar esta foto. Escolha outra ou continue sem foto.'
        msg.className = 'detalhe-msg erro'
      }
      entrada.value = ''
    })
    mostrar(
      titulo('Uma foto ajuda', fixo ? null : 'Passo 4 de 5'),
      no('p', 'dica', 'Evite rostos e placas de carro.'),
      rotulo, entrada, previa, msg,
      botao('Continuar', etapaDescricao),
      botao('Voltar', voltarDaFoto, 'secundario'),
    )
    pintarPrevia()
  }

  // 6) Descrição opcional + envio
  function etapaDescricao(erro = null) {
    const area = no('textarea')
    area.id = 'relatar-descricao'
    area.maxLength = DESCRICAO_MAX
    area.rows = 4
    area.value = s.descricao
    const rotulo = no('label', null, 'Descrição (opcional)')
    rotulo.htmlFor = area.id
    const contador = no('p', 'dica')
    const atualizar = () => { contador.textContent = `${area.value.length}/${DESCRICAO_MAX}` }
    area.addEventListener('input', () => { s.descricao = area.value; atualizar() })
    atualizar()
    const msg = erro ? aviso(erro.texto, erro.tipo) : no('p', 'detalhe-msg')
    const enviar = botao('Enviar relato', () => enviarRelato(enviar, msg))
    mostrar(
      titulo('Quer contar mais?', fixo ? null : 'Passo 5 de 5'),
      rotulo, area, contador, msg, enviar,
      botao('Voltar', () => etapaFoto(), 'secundario'),
    )
  }

  // 7) Enviar
  async function enviarRelato(btn, msg) {
    if (enviando) return
    enviando = true
    btn.disabled = true
    msg.className = 'detalhe-msg'
    msg.textContent = 'Enviando...'
    let fotoPath = null
    try {
      if (s.foto) {
        const uid = sessaoAtual().usuario?.id
        if (!uid) throw new ErroApp('nao_autenticado')
        const caminho = `${uid}/${crypto.randomUUID()}.jpg`
        const { error } = await supabase.storage.from('fotos').upload(caminho, s.foto, { contentType: 'image/jpeg' })
        if (error) throw new ErroApp('foto_invalida')
        fotoPath = caminho
      }
      const id = await relatar({
        categoria: s.categoria, lat: s.pino.lat, lng: s.pino.lng,
        userLat: s.pos.lat, userLng: s.pos.lng,
        descricao: s.descricao.trim() || null, fotoPath, problemaId: s.problemaId,
      })
      let d = null
      try { d = await detalheProblema(id, s.pos) } catch { d = null }
      definirAviso(mensagemDeSucesso(d))
      if (ativo) location.hash = `#/p/${encodeURIComponent(id)}`
    } catch (err) {
      // Se relatar falhar depois do upload, a foto fica órfã no bucket (aceitável).
      if (!ativo) return
      enviando = false
      const cod = codigoDe(err)
      if (ehSucessoEquivalente(cod)) {
        definirAviso(mensagemDe(cod))
        if (s.problemaId) {
          location.hash = `#/p/${encodeURIComponent(s.problemaId)}`
          return
        }
        const voltar = no('a', 'btn', 'Voltar ao mapa')
        voltar.href = '#/'
        mostrar(titulo('Relatar um problema'), aviso(mensagemDe(cod), 'ok'), voltar)
        return
      }
      etapaDescricao({ texto: mensagemDe(cod), tipo: 'erro' })
    }
  }

  etapaGps()

  return () => {
    ativo = false
    limparMapa()
    limparFoto()
  }
}
