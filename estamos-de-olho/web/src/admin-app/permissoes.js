// Matriz de permissões do painel: 9 áreas × R (ver), W (alterar), X (exportar). As letras de uma área são
// um texto em ordem ("RWX"); área ausente = sem acesso. Espelha o servidor (supabase/migrations/
// 20261222000200_admin_permissoes.sql): mudar() = app.permissoes_mudar (regras 1–7 por mudança, como o
// protótipo, administradores.js:116-136) e normalizar() = app.permissoes_normalizar (a matriz inteira).
// Os casos ficam em scripts/admin-v1/fixtures/permissoes.json, compartilhados com o pgTAP 41.
// A tela só esconde o que a sessão não pode: quem decide é o servidor, a cada chamada.

export const AREAS = ['geral', 'mapa', 'lista', 'moderacao', 'penalidades', 'comunidade', 'estatisticas', 'relatorios', 'configuracoes']

// Onde W existe, com a descrição da matriz (administradores.js:6).
export const ALTERAR = {
  lista: 'Adicionar notas e acompanhar',
  moderacao: 'Aprovar, recusar e alterar status',
  penalidades: 'Aplicar e reverter penalidades',
  configuracoes: 'Mudar regras e emblemas',
}

export const PERFIS = {
  moderacao: { geral: 'R', mapa: 'R', lista: 'RW', moderacao: 'RW', penalidades: 'R', comunidade: 'R' },
  analise: { geral: 'RX', mapa: 'RX', lista: 'R', estatisticas: 'RX', relatorios: 'RX' },
  consulta: { geral: 'R', mapa: 'R', lista: 'R', estatisticas: 'R' },
  gestao: { geral: 'RX', mapa: 'RX', lista: 'RWX', moderacao: 'RWX', penalidades: 'RWX', comunidade: 'RX', estatisticas: 'RX', relatorios: 'RX', configuracoes: 'RW' },
  personalizado: {},
}

export const NOMES_PERFIS = { moderacao: 'Moderação', analise: 'Análise', consulta: 'Consulta', gestao: 'Gestão', personalizado: 'Personalizado' }

const NOMES_LETRAS = { R: 'Ver', W: 'Alterar', X: 'Exportar' }

const invalida = () => new Error('permissoes_invalidas')

export function letraExiste(area, letra) {
  if (!AREAS.includes(area)) return false
  switch (String(letra).toUpperCase()) {
    case 'R': return true
    case 'W': return Object.hasOwn(ALTERAR, area)
    case 'X': return area !== 'configuracoes'
    default: return false
  }
}

const emOrdem = (letras) => [...'RWX'].filter((c) => String(letras ?? '').toUpperCase().includes(c)).join('')

// Converte a entrada ({área: "RWX"} ou {área: {r,w,x}}) em letras, como app.permissoes_texto: área
// desconhecida, letra desconhecida ou tipo errado é erro; área sem letra sai.
function texto(matriz) {
  if (matriz == null) return {}
  if (typeof matriz !== 'object' || Array.isArray(matriz)) throw invalida()
  const r = {}
  for (const [area, v] of Object.entries(matriz)) {
    if (!AREAS.includes(area)) throw invalida()
    let letras
    if (v == null) letras = ''
    else if (typeof v === 'string') {
      if (!/^[RWX]*$/.test(v.toUpperCase())) throw invalida()
      letras = v
    } else if (typeof v === 'object' && !Array.isArray(v)) {
      if (Object.keys(v).some((k) => !['r', 'w', 'x'].includes(k))) throw invalida()
      letras = (v.r === true ? 'R' : '') + (v.w === true ? 'W' : '') + (v.x === true ? 'X' : '')
    } else throw invalida()
    letras = emOrdem(letras)
    if (letras) r[area] = letras
  }
  return r
}

// A matriz inteira, igual a app.permissoes_normalizar: (1) W ou X trazem o R; W ou X onde não existem são
// erro; (5) sem lista, sai moderacao; (6) sem moderacao, penalidades perde o W. As regras 3 e 4 valem por
// consequência: tiram em vez de pôr ({"moderacao":"R"} vira {}, e o servidor responde sem_area).
export function normalizar(matriz) {
  const m = {}
  for (const [area, l] of Object.entries(texto(matriz))) m[area] = emOrdem('R' + l)
  for (const [area, l] of Object.entries(m)) {
    if ((l.includes('W') && !letraExiste(area, 'W')) || (l.includes('X') && !letraExiste(area, 'X'))) throw invalida()
  }
  if (!m.lista) delete m.moderacao
  if (!m.moderacao && m.penalidades) m.penalidades = m.penalidades.replace('W', '')
  return m
}

// Uma mudança no editor, igual a app.permissoes_mudar: marcar traz o R; tirar o R limpa a área; tirar W
// ou X tira só a letra; depois as regras 3 a 6; a mudança manual vira Personalizado (7).
export function mudar(matriz, area, letra, marcado) {
  const L = String(letra).toUpperCase()
  if (!letraExiste(area, L) || typeof marcado !== 'boolean') throw invalida()
  const m = texto(matriz)
  let l = m[area] ?? ''
  if (marcado) l = l + 'R' + L
  else if (L === 'R') l = ''
  else l = l.replace(L, '')
  l = emOrdem(l)
  if (l) m[area] = l
  else delete m[area]
  if (area === 'penalidades' && l.includes('W')) {
    m.moderacao ||= 'R'
    m.lista ||= 'R'
  }
  if (area === 'moderacao' && m.moderacao && !m.lista) m.lista = 'R'
  if (area === 'lista' && !m.lista) delete m.moderacao
  if (!m.moderacao && m.penalidades) m.penalidades = m.penalidades.replace('W', '')
  for (const k of Object.keys(m)) if (!m[k]) delete m[k]
  return { perfil: 'personalizado', matriz: m }
}

const iguais = (a, b) => {
  const ka = Object.keys(a).filter((k) => a[k])
  const kb = Object.keys(b).filter((k) => b[k])
  return ka.length === kb.length && ka.every((k) => a[k] === b[k])
}

// O perfil pronto igual à matriz, ou Personalizado.
export function perfilDaMatriz(matriz) {
  for (const [p, m] of Object.entries(PERFIS)) if (p !== 'personalizado' && iguais(m, matriz)) return p
  return 'personalizado'
}

export const contarAreas = (matriz) => AREAS.filter((a) => (matriz?.[a] ?? '').includes('R')).length

export const descreverLetras = (letras) =>
  [...'RWX'].filter((c) => (letras ?? '').includes(c)).map((c) => NOMES_LETRAS[c]).join(', ') || 'Sem acesso'

// Permissões como o servidor as entrega ({área: {r,w,x}}) para letras. Área sem R não vale.
export function deServidor(permissoes) {
  const r = {}
  for (const a of AREAS) {
    const p = permissoes?.[a]
    if (p?.r === true) r[a] = 'R' + (p.w === true && letraExiste(a, 'W') ? 'W' : '') + (p.x === true && letraExiste(a, 'X') ? 'X' : '')
  }
  return r
}

const canDaMatriz = (matriz, proprietario) => (area, letra = 'r') => {
  if (area === 'administradores' || area === 'historico') return proprietario
  const L = String(letra).toUpperCase()
  return AREAS.includes(area) && letraExiste(area, L) && (matriz[area] ?? '').includes(L)
}

// can(área, letra) da sessão pronta (admin_sessao). Administradores e Histórico não são áreas: só o dono.
export function criarCan(sessao) {
  if (!sessao?.membro) return () => false
  return canDaMatriz(deServidor(sessao.permissoes), sessao.membro.proprietario === true)
}

// Prévia "Ver como" (lote 10): o can de uma matriz, sem equipe nem histórico. Não grava nada.
export const aplicarPrevia = (matriz) => canDaMatriz(normalizar(matriz), false)
