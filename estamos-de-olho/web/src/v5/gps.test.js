import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { criarGps, erroGps, OPCOES_GPS } from './gps.js'

const dentro = ([x, y]) => x >= -47.03 && x <= -46.785 && y >= -23.33 && y <= -23.075
const TEATRO = { longitude: -46.880893, latitude: -23.192376, accuracy: 12 }

function alvo() {
  const ouvintes = {}
  return {
    ouvintes,
    addEventListener: (tipo, fn) => { (ouvintes[tipo] ||= []).push(fn) },
    removeEventListener: (tipo, fn) => { ouvintes[tipo] = (ouvintes[tipo] || []).filter((f) => f !== fn) },
    disparar: (tipo) => { for (const fn of [...(ouvintes[tipo] || [])]) fn() },
    total: () => Object.values(ouvintes).reduce((n, l) => n + l.length, 0),
  }
}

function geoFalso() {
  let proximo = 1
  const ativos = new Map()
  return {
    ativos,
    opcoes: [],
    limpos: [],
    watchPosition(ok, erro, opcoes) {
      const id = proximo++
      ativos.set(id, { ok, erro })
      this.opcoes.push(opcoes)
      return id
    },
    clearWatch(id) {
      this.limpos.push(id)
      ativos.delete(id)
    },
    // Entrega ao watch mais recente (ou a um id dado, para simular resposta atrasada).
    ler(coords, instante = Date.now(), id = [...ativos.keys()].at(-1)) {
      ativos.get(id)?.ok({ coords, timestamp: instante })
    },
    falhar(code, id = [...ativos.keys()].at(-1)) {
      ativos.get(id)?.erro({ code })
    },
  }
}

function montar(extra = {}) {
  const geolocation = geoFalso()
  const documento = { hidden: false, ...alvo() }
  const janela = alvo()
  const eventos = []
  const falhas = []
  const gps = criarGps({
    geolocation,
    documento,
    janela,
    dentroDoRecorte: dentro,
    aoMudar: (e) => eventos.push(e),
    aoFalhar: (t) => falhas.push(t),
    ...extra,
  })
  return { gps, geolocation, documento, janela, eventos, falhas }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('criarGps', () => {
  it('usa as opções da v5', () => {
    const { gps, geolocation } = montar()
    gps.localizar()
    expect(geolocation.opcoes[0]).toEqual({ enableHighAccuracy: true, timeout: 15000, maximumAge: 0 })
    expect(OPCOES_GPS).toEqual(geolocation.opcoes[0])
  })

  it('a primeira leitura centraliza e as seguintes não', () => {
    const { gps, geolocation, eventos } = montar()
    gps.localizar()
    expect(gps.situacao()).toBe('Buscando sua localização…')
    expect(eventos.at(-1).evento).toBe('buscando')
    geolocation.ler(TEATRO)
    expect(eventos.at(-1)).toMatchObject({ evento: 'posicao', centralizar: true })
    expect(gps.posicao()).toMatchObject({ pt: [-46.880893, -23.192376], m: 12 })
    expect(gps.situacao()).toBe('')
    geolocation.ler({ ...TEATRO, accuracy: 8 })
    expect(eventos.at(-1)).toMatchObject({ evento: 'posicao', centralizar: false })
  })

  it('localizar(false) não centraliza nem na primeira leitura', () => {
    const { gps, geolocation, eventos } = montar()
    gps.localizar(false)
    geolocation.ler(TEATRO)
    expect(eventos.at(-1)).toMatchObject({ evento: 'posicao', centralizar: false })
  })

  it('erro 1 pede permissão', () => {
    const { gps, geolocation, falhas } = montar()
    gps.localizar()
    geolocation.falhar(1)
    expect(falhas).toEqual(['Permita a localização no navegador para relatar.'])
    expect(gps.situacao()).toBe('Permita a localização no navegador para relatar.')
    expect(gps.posicao()).toBeNull()
    expect(geolocation.ativos.size).toBe(0)
  })

  it('erro 3 diz que o GPS demorou; outros erros, indisponível', () => {
    expect(erroGps({ code: 3 })).toBe('O GPS demorou para responder. Tente novamente.')
    expect(erroGps({ code: 2 })).toBe('Localização indisponível. Confira o GPS e tente novamente.')
    const { gps, geolocation, falhas } = montar()
    gps.localizar()
    geolocation.falhar(3)
    expect(falhas).toEqual(['O GPS demorou para responder. Tente novamente.'])
  })

  it('posição fora do recorte avisa e para o GPS', () => {
    const { gps, geolocation, falhas, eventos } = montar()
    gps.localizar()
    geolocation.ler({ longitude: -46.63, latitude: -23.55, accuracy: 10 })
    expect(falhas).toEqual(['Você está fora da área deste mapa de Jundiaí.'])
    expect(gps.posicao()).toBeNull()
    expect(geolocation.ativos.size).toBe(0)
    expect(eventos.at(-1).evento).toBe('parado')
  })

  it('sem geolocalização (contexto inseguro) falha com a mensagem da v5', () => {
    const { gps, falhas } = montar({ geolocation: null })
    gps.localizar()
    expect(falhas).toEqual(['Localização indisponível. Use HTTPS ou localhost e permita o acesso ao GPS.'])
  })

  it('aba oculta suspende e a volta retoma', () => {
    const { gps, geolocation, documento, eventos } = montar()
    gps.localizar()
    geolocation.ler(TEATRO)
    documento.hidden = true
    documento.disparar('visibilitychange')
    expect(geolocation.ativos.size).toBe(0)
    expect(gps.situacao()).toBe('Localização pausada.')
    expect(gps.posicao()).toBeNull()
    documento.hidden = false
    documento.disparar('visibilitychange')
    expect(geolocation.ativos.size).toBe(1)
    expect(eventos.at(-1).evento).toBe('buscando')
  })

  it('pagehide suspende e pageshow retoma', () => {
    const { gps, geolocation, janela } = montar()
    gps.localizar()
    janela.disparar('pagehide')
    expect(geolocation.ativos.size).toBe(0)
    janela.disparar('pageshow')
    expect(geolocation.ativos.size).toBe(1)
  })

  it('sem GPS ativo, ocultar a aba não agenda retomada', () => {
    const { geolocation, documento } = montar()
    documento.hidden = true
    documento.disparar('visibilitychange')
    documento.hidden = false
    documento.disparar('visibilitychange')
    expect(geolocation.ativos.size).toBe(0)
  })

  it('adiar() faz a localização começar quando a aba volta', () => {
    const { gps, geolocation, documento } = montar()
    documento.hidden = true
    gps.adiar()
    expect(geolocation.ativos.size).toBe(0)
    documento.hidden = false
    documento.disparar('visibilitychange')
    expect(geolocation.ativos.size).toBe(1)
  })

  it('com a aba oculta, localizar responde a consulta e não liga o GPS', () => {
    const { gps, geolocation, documento } = montar()
    documento.hidden = true
    const respostas = []
    gps.localizar(true, (r) => respostas.push(r))
    expect(respostas).toEqual(['Volte ao mapa para usar a localização.'])
    expect(geolocation.ativos.size).toBe(0)
  })

  it('resposta de uma sessão anterior é ignorada', () => {
    const { gps, geolocation, eventos } = montar()
    gps.localizar()
    const antigo = [...geolocation.ativos.keys()][0]
    // O navegador ainda pode entregar uma leitura do watch já cancelado.
    const { ok } = geolocation.ativos.get(antigo)
    gps.localizar()
    const antes = eventos.length
    ok({ coords: TEATRO, timestamp: Date.now() })
    expect(eventos.length).toBe(antes)
    expect(gps.posicao()).toBeNull()
  })

  it('consulta recebe vazio na leitura e o erro no prazo', () => {
    const { gps, geolocation } = montar()
    const r1 = []
    gps.localizar(false, (r) => r1.push(r))
    geolocation.ler(TEATRO)
    expect(r1).toEqual([''])
    const r2 = []
    gps.localizar(false, (r) => r2.push(r))
    vi.advanceTimersByTime(OPCOES_GPS.timeout + 500)
    expect(r2).toEqual(['O GPS demorou para responder. Tente novamente.'])
  })

  it('avisa quando a leitura passa da validade (30 s por padrão)', () => {
    const { gps, geolocation, eventos } = montar()
    gps.localizar()
    geolocation.ler(TEATRO, Date.now())
    vi.advanceTimersByTime(30000 + 9)
    expect(eventos.at(-1).evento).toBe('posicao')
    vi.advanceTimersByTime(2)
    expect(eventos.at(-1).evento).toBe('expirou')
  })

  it('validadeMs vem de quem cria: com 5000, expira 5 s depois da leitura', () => {
    const { gps, geolocation, eventos } = montar({ validadeMs: 5000 })
    gps.localizar()
    geolocation.ler(TEATRO, Date.now())
    vi.advanceTimersByTime(5000 + 9)
    expect(eventos.at(-1).evento).toBe('posicao')
    vi.advanceTimersByTime(2)
    expect(eventos.at(-1).evento).toBe('expirou')
  })

  it('validadeMs também pode ser lida na hora da leitura (limites que chegam depois)', () => {
    let validade = 30000
    const { gps, geolocation, eventos } = montar({ validadeMs: () => validade })
    gps.localizar()
    validade = 8000
    geolocation.ler(TEATRO, Date.now())
    vi.advanceTimersByTime(8000 + 11)
    expect(eventos.at(-1).evento).toBe('expirou')
  })

  it('parar desliga o watch com o texto padrão', () => {
    const { gps, geolocation } = montar()
    gps.localizar()
    gps.parar()
    expect(geolocation.ativos.size).toBe(0)
    expect(gps.situacao()).toBe('Ative a localização para relatar.')
  })

  it('destruir limpa o watch, os timers e os listeners', () => {
    const { gps, geolocation, documento, janela, eventos } = montar()
    gps.localizar(true, () => {})
    geolocation.ler(TEATRO)
    gps.localizar(false, () => {})
    expect(documento.total() + janela.total()).toBe(3)
    gps.destruir()
    expect(geolocation.ativos.size).toBe(0)
    expect(documento.total() + janela.total()).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
    const antes = eventos.length
    gps.localizar()
    expect(geolocation.ativos.size).toBe(0)
    expect(eventos.length).toBe(antes)
  })
})
