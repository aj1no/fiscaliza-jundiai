// Presença com uma fonte de verdade: os limites vêm de public.config (lerLimitesPresenca).
// O servidor recusa precisão acima de precisao_max_m (gps_impreciso) e distância acima de
// raio_presenca_m (fora_do_raio); a idade da leitura (idade_max_s) só o cliente confere.
// Os textos são os de v5/presenca.js, que fica como cópia conferida da v5.
import { distanciaMetros } from './geo.js'
import { ErroApp, mensagemDe } from './erros.js'

export const TXT_ATUALIZE = 'Atualize sua localização para relatar.'
export const TXT_IMPRECISO = 'GPS impreciso. Tente localizar novamente.'
export const TXT_LOCALIZACAO_ATUALIZADA = 'Localização atualizada. Toque em enviar.'
const CODIGO = 'presenca'

const numero = (n) => n.toLocaleString('pt-BR')
const coordenadas = (p) => !!p && Number.isFinite(p.lat) && Number.isFinite(p.lng)

// Idade e precisão da leitura pos = { lat, lng, precisao, instante }. '' quando serve.
export function conferirLeitura(pos, limites, agora = Date.now()) {
  if (
    !pos ||
    !Number.isFinite(pos.instante) ||
    agora - pos.instante > limites.idadeMaxMs ||
    pos.instante > agora + 1000
  )
    return TXT_ATUALIZE
  if (!Number.isFinite(pos.precisao) || pos.precisao <= 0) return TXT_IMPRECISO
  if (pos.precisao > limites.precisaoMaxM)
    return (
      'GPS impreciso. Margem de erro de ' + numero(Math.ceil(pos.precisao)) +
      ' m. Aguarde até cair para ' + numero(limites.precisaoMaxM) + ' m ou menos.'
    )
  return ''
}

// Leitura e distância até ponto = { lat, lng }. '' quando a pessoa pode relatar ali.
export function conferirPresenca(pos, ponto, limites, agora = Date.now()) {
  const leitura = conferirLeitura(pos, limites, agora)
  if (leitura) return leitura
  if (!coordenadas(pos) || !coordenadas(ponto)) return TXT_ATUALIZE
  const metros = distanciaMetros(pos, ponto)
  if (!Number.isFinite(metros)) return TXT_ATUALIZE
  if (metros > limites.raioM)
    return (
      'O ponto está a ' + numero(Math.ceil(metros)) +
      ' m de você. O limite é de ' + numero(limites.raioM) + ' m.'
    )
  return ''
}

// Tipo da falha de um texto de conferirPresenca: null, 'expirou', 'impreciso' ou 'distancia'.
export function falhaDePresenca(texto) {
  if (!texto) return null
  if (texto === TXT_ATUALIZE) return 'expirou'
  if (texto.startsWith('GPS impreciso.')) return 'impreciso'
  return 'distancia'
}

// Depois de renovar na foto: com leitura nova, o aviso de sucesso (como status, sem reenviar sozinho);
// sem leitura, null (quem chama mantém o texto da falha).
export const avisoAposRenovar = (pos) => (pos ? { texto: TXT_LOCALIZACAO_ATUALIZADA, tipo: 'status' } : null)

// A leitura expirou: só ela sai. Categoria, pino, descrição, foto e recusados ficam.
export function estadoAposExpirar(s) {
  return { ...s, pos: null, erroPos: null }
}

// Erro com o texto da conferência, para as telas que mostram mensagemDe(código).
export const erroDePresenca = (texto) => new ErroApp(CODIGO, texto)

export function textoDoErro(err) {
  if (err instanceof ErroApp && err.codigo === CODIGO) return err.message
  return mensagemDe(err instanceof ErroApp ? err.codigo : 'desconhecido')
}
