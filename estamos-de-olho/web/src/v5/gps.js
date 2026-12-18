// Ciclo de GPS do mapa, portado de juntos-verde/src/main.js (de `lerPosicao` até `retornar`),
// sem tocar no DOM: a tela recebe os estados por `aoMudar` e as falhas por `aoFalhar`.
//   aoMudar({ evento, pos, situacao, centralizar? }), com evento:
//     'parado'   GPS desligado (pos null; situacao diz por quê);
//     'buscando' watch ligado, à espera da primeira leitura;
//     'posicao'  leitura nova dentro do recorte (centralizar só na primeira, se pedido);
//     'expirou'  a última leitura passou de validadeMs (idade_max_s da config, lida por quem cria).
//   aoFalhar(texto): recusa, demora, fora do recorte ou GPS indisponível (a v5 mostra em aviso()).
// A posição nunca sai daqui para log, URL ou telemetria.
export const OPCOES_GPS = { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
export const SEM_GPS = 'Ative a localização para relatar.'
const INTERROMPIDA = 'Localização interrompida. Tente novamente.'

export const lerPosicao = ({ coords, timestamp }) => ({
  pt: [coords.longitude, coords.latitude],
  m: coords.accuracy,
  instante: timestamp,
})

export function erroGps(err) {
  return err?.code === 1
    ? 'Permita a localização no navegador para relatar.'
    : err?.code === 3
      ? 'O GPS demorou para responder. Tente novamente.'
      : 'Localização indisponível. Confira o GPS e tente novamente.'
}

// geolocation: navigator.geolocation, ou null fora de contexto seguro (HTTPS ou localhost).
// janela: onde ouvir pagehide/pageshow (padrão: a janela do documento).
export function criarGps({
  geolocation,
  documento,
  janela = documento?.defaultView,
  aoMudar = () => {},
  aoFalhar = () => {},
  dentroDoRecorte,
  agora = () => Date.now(),
  // número ou função que o devolve na hora de cada leitura (limites que chegam depois)
  validadeMs = 30000,
}) {
  let watch = null,
    pos = null,
    situacao = SEM_GPS,
    resposta = null,
    prazo,
    expira,
    sessao = 0,
    retomar = false,
    destruido = false

  const avisar = (evento, extra = {}) => {
    if (!destruido) aoMudar({ evento, pos, situacao, ...extra })
  }

  function encerrarConsulta(erro = '') {
    clearTimeout(prazo)
    resposta?.(erro)
    resposta = null
  }

  function desligar() {
    sessao++
    clearTimeout(expira)
    if (watch !== null) geolocation?.clearWatch(watch)
    watch = pos = null
  }

  function parar(texto = SEM_GPS) {
    encerrarConsulta(INTERROMPIDA)
    desligar()
    situacao = texto
    avisar('parado')
  }

  function falhou(texto) {
    encerrarConsulta(texto)
    parar(texto)
    if (!destruido) aoFalhar(texto)
  }

  function recebeu(leitura, centralizar) {
    if (!dentroDoRecorte(leitura.pt)) {
      falhou('Você está fora da área deste mapa de Jundiaí.')
      return
    }
    pos = leitura
    situacao = ''
    clearTimeout(expira)
    expira = setTimeout(
      () => avisar('expirou'),
      Math.max(0, pos.instante + (typeof validadeMs === 'function' ? validadeMs() : validadeMs) - agora() + 10),
    )
    avisar('posicao', { centralizar })
  }

  // consulta(erro): resposta única da próxima leitura ('' quando deu certo), como na v5.
  function localizar(centralizar = true, consulta = null) {
    if (destruido || documento.hidden) {
      consulta?.('Volte ao mapa para usar a localização.')
      return
    }
    parar('Buscando sua localização…')
    resposta = consulta
    if (!geolocation) {
      falhou('Localização indisponível. Use HTTPS ou localhost e permita o acesso ao GPS.')
      return
    }
    avisar('buscando')
    const id = sessao
    let primeira = centralizar
    if (consulta) prazo = setTimeout(() => falhou(erroGps({ code: 3 })), OPCOES_GPS.timeout + 500)
    try {
      const novo = geolocation.watchPosition(
        (leitura) => {
          if (id !== sessao) return
          recebeu(lerPosicao(leitura), primeira)
          primeira = false
          encerrarConsulta()
        },
        (err) => {
          if (id === sessao) falhou(erroGps(err))
        },
        OPCOES_GPS,
      )
      // Um erro síncrono já encerrou esta sessão: não deixa o watch novo vivo.
      if (id === sessao) watch = novo
      else geolocation.clearWatch(novo)
    } catch (err) {
      falhou(erroGps(err))
    }
  }

  function suspender() {
    if (watch !== null) {
      retomar = true
      parar('Localização pausada.')
    }
  }

  function retornar(centralizar = true) {
    if (retomar && !destruido && !documento.hidden) {
      retomar = false
      localizar(centralizar)
    }
  }

  // Entrada no mapa com a aba oculta: localiza quando ela voltar (o `retomar = true` da v5).
  function adiar() {
    if (!destruido) retomar = true
  }

  const aoVisibilidade = () => (documento.hidden ? suspender() : retornar())
  const aoRetornar = () => retornar()
  documento.addEventListener('visibilitychange', aoVisibilidade)
  janela?.addEventListener('pagehide', suspender)
  janela?.addEventListener('pageshow', aoRetornar)

  function destruir() {
    if (destruido) return
    destruido = true
    retomar = false
    encerrarConsulta(INTERROMPIDA)
    desligar()
    documento.removeEventListener('visibilitychange', aoVisibilidade)
    janela?.removeEventListener('pagehide', suspender)
    janela?.removeEventListener('pageshow', aoRetornar)
  }

  return {
    localizar,
    parar,
    suspender,
    retornar,
    adiar,
    posicao: () => pos,
    situacao: () => situacao,
    destruir,
  }
}
