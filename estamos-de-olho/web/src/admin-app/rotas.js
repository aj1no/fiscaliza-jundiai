// Endereços do painel, iguais aos do kit: admin.html#geral, admin.html?camada=calor#mapa,
// admin.html#historico?admin=<id>. #historico vive dentro de Administradores (dash.js:419-420).

// Menu na ordem do kit (dash.js:20), em dois grupos.
export const MENU = [
  { tela: 'geral', rotulo: 'Visão geral', icone: 'layout-dashboard', grupo: 'Monitoramento' },
  { tela: 'mapa', rotulo: 'Mapa', icone: 'map', grupo: 'Monitoramento' },
  { tela: 'lista', rotulo: 'Ocorrências', icone: 'clipboard-list', grupo: 'Monitoramento' },
  { tela: 'moderacao', rotulo: 'Moderação', icone: 'shield-check', grupo: 'Monitoramento' },
  { tela: 'penalidades', rotulo: 'Penalidades', icone: 'user-round-x', grupo: 'Monitoramento' },
  { tela: 'comunidade', rotulo: 'Comunidade', icone: 'users', grupo: 'Monitoramento' },
  { tela: 'estatisticas', rotulo: 'Estatísticas', icone: 'chart-no-axes-combined', grupo: 'Análise' },
  { tela: 'relatorios', rotulo: 'Relatórios', icone: 'file-chart-column', grupo: 'Análise' },
  { tela: 'configuracoes', rotulo: 'Configurações', icone: 'settings-2', grupo: 'Análise' },
  { tela: 'administradores', rotulo: 'Administradores', icone: 'users-round', grupo: 'Análise' },
]
export const TELAS = MENU.map((m) => m.tela)
export const rotuloDe = (tela) => MENU.find((m) => m.tela === tela)?.rotulo ?? tela

// Títulos do cabeçalho (dash.js:431).
const TITULOS = {
  geral: 'Visão geral',
  mapa: 'Mapa de ocorrências',
  lista: 'Central de ocorrências',
  moderacao: 'Central de moderação',
  penalidades: 'Penalidades de contas',
  comunidade: 'Central da Comunidade',
  estatisticas: 'Inteligência e Estatísticas',
  relatorios: 'Central de Relatórios',
  configuracoes: 'Central de Configurações',
  administradores: 'Administradores',
}
export const tituloDe = (tela, historico = false) => (tela === 'administradores' && historico ? 'Histórico de atividades' : TITULOS[tela] ?? 'Administração')

export const AVISO_AREA = 'Área indisponível para este perfil'

const objeto = (busca) => Object.fromEntries(new URLSearchParams(busca))

// {hash, search} → {tela, historico, params (do hash), consulta (antes do #)}. Tela desconhecida = geral.
export function lerRota({ hash = '', search = '' } = {}) {
  const [caminho, busca = ''] = String(hash).replace(/^#/, '').split('?', 2)
  const historico = caminho === 'historico'
  const tela = historico ? 'administradores' : TELAS.includes(caminho) ? caminho : 'geral'
  return { tela, historico, params: objeto(busca), consulta: objeto(search), ...(caminho ? {} : { semTela: true }) }
}

// A rota lida contra as permissões: a tela sem can(tela,'r') troca para a primeira permitida (com o aviso);
// o histórico também exige can('historico'). Sem nenhuma permitida, tela nula.
export function decidirRota(rota, can) {
  const pode = (tela, historico) => can(tela, 'r') && (!historico || can('historico', 'r'))
  // Sem tela no endereço (admin.html puro, a chegada por #/admin), ninguém pediu uma área: nada de "indisponível".
  if (pode(rota.tela, rota.historico)) return { tela: rota.tela, historico: rota.historico, destino: rota.semTela ? '#' + rota.tela : null, aviso: null }
  const primeira = TELAS.find((t) => can(t, 'r')) ?? null
  return { tela: primeira, historico: false, destino: primeira ? '#' + primeira : null, aviso: rota.semTela && primeira ? null : AVISO_AREA }
}

// O endereço da mesma tela sem o que vinha depois do ? (filtros, ficha): é de quem estava na conta.
export const semParametros = (hash) => hash.split('?', 1)[0]

// O endereço sem a medida com que as Estatísticas abrem o Mapa (?medida=taxa): quem a troca não a quer de volta ao recarregar.
export function semMedida(hash) {
  const [tela, busca = ''] = hash.split('?')
  const p = new URLSearchParams(busca)
  p.delete('medida')
  const resto = p.toString()
  return tela + (resto ? '?' + resto : '')
}

// Consulta antes do # com o modo do mapa trocado (?camada=calor|bairros; pontos = sem o parâmetro).
export function comCamada(search, camada) {
  const p = new URLSearchParams(search)
  if (camada) p.set('camada', camada)
  else p.delete('camada')
  const s = p.toString()
  return s ? '?' + s : ''
}
