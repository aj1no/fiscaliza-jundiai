// O leitor do mapa de fundo (pmtiles) guarda até a leitura que falhou ou ficou presa. Sem trocá-lo, todo mapa aberto depois repete o erro até recarregar a
// página. Vale para o app e para o painel: os dois criam os mapas por v5/base.js.
import { beforeEach, expect, it, vi } from 'vitest'

let ler // o que o MapLibre chama a cada pedaço do mapa
let leitores
let responder
vi.mock('maplibre-gl', () => ({ default: { addProtocol: (nome, f) => { if (nome === 'pmtiles') ler = f } } }))
vi.mock('pmtiles', () => ({ Protocol: class { constructor() { leitores.push(this) } tile = (...a) => responder(this, ...a) } }))

const pedir = (sinal = new AbortController()) => ler({ url: 'pmtiles://x' }, sinal)
beforeEach(async () => {
  leitores = []
  responder = async () => ({ data: 1 })
  vi.resetModules()
  vi.stubGlobal('document', { baseURI: 'http://x/' })
  await import('./base.js')
})

it('a leitura que falha troca o leitor: o próximo mapa lê de novo, e o erro continua chegando ao mapa', async () => {
  responder = async () => { throw new Error('sem rede') }
  await expect(pedir()).rejects.toThrow('sem rede')
  expect(leitores).toHaveLength(2)
  responder = async (quem) => ({ data: leitores.indexOf(quem) })
  expect(await pedir()).toEqual({ data: 1 })
})
it('também quando o mapa já saiu da tela e a leitura só falha depois', async () => {
  let falhar
  responder = () => new Promise((_, nao) => { falhar = nao })
  const saiu = new AbortController()
  const p = pedir(saiu)
  saiu.abort()
  falhar(new Error('sem rede'))
  await expect(p).rejects.toThrow('sem rede')
  expect(leitores).toHaveLength(2)
})
it('várias leituras que falham juntas trocam o leitor uma vez só', async () => {
  responder = async () => { throw new Error('sem rede') }
  await Promise.allSettled([pedir(), pedir(), pedir()])
  expect(leitores).toHaveLength(2)
})
it('leitura certa, ou cancelada por quem saiu, não troca nada: o mapa carregado não é baixado outra vez', async () => {
  await pedir()
  responder = async () => { throw new DOMException('saiu', 'AbortError') }
  await expect(pedir()).rejects.toThrow('saiu')
  expect(leitores).toHaveLength(1)
})
// O pmtiles lê o começo do arquivo sem o sinal de cancelar: quem sai não encerra essa leitura, e todo mapa seguinte esperaria por ela.
const presa = () => new Promise(() => {})
const sai = (sinal) => sinal.abort()
it('a leitura que nunca responde: quando o mapa sai, o próximo lê de novo', async () => {
  responder = presa
  const mapa = new AbortController()
  pedir(mapa)
  expect(leitores).toHaveLength(1)
  sai(mapa)
  responder = async (quem) => ({ data: leitores.indexOf(quem) })
  expect(await pedir()).toEqual({ data: 1 })
})
it('com outro mapa esperando a mesma leitura, a saída de um não troca o leitor, e o outro carrega; quando sai o último, troca', async () => {
  let chegar
  responder = () => new Promise((ok) => { chegar = ok })
  const [um, outro, terceiro] = [new AbortController(), new AbortController(), new AbortController()]
  pedir(um)
  const doOutro = pedir(outro)
  sai(um)
  expect(leitores).toHaveLength(1)
  chegar({ data: 'veio' })
  expect(await doOutro).toEqual({ data: 'veio' })
  sai(outro) // já respondido: não conta
  responder = presa
  pedir(terceiro)
  sai(terceiro) // o começo já veio: é só um pedaço cancelado
  expect(leitores).toHaveLength(1)
})
it('dois mapas presos na mesma leitura: troca quando sai o último, uma vez só', async () => {
  responder = presa
  const [um, outro] = [new AbortController(), new AbortController()]
  pedir(um)
  pedir(outro)
  sai(um)
  expect(leitores).toHaveLength(1)
  sai(outro)
  expect(leitores).toHaveLength(2)
})
it('a leitura velha que falha depois da troca não derruba o leitor novo', async () => {
  let falhar
  responder = () => new Promise((_, nao) => { falhar = nao })
  const saiu = new AbortController()
  const p = pedir(saiu)
  sai(saiu)
  falhar(new Error('sem rede'))
  await expect(p).rejects.toThrow('sem rede')
  expect(leitores).toHaveLength(2)
})
