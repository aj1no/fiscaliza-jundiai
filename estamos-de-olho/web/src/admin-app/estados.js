// Estados de uma tela: carregando, vazio, erro (com "Tentar novamente"), sem acesso, sessão expirada,
// offline. Zero é número; indisponível é "—" com o texto "Indisponível".
import { no } from '../dom.js'
import { numero } from './formato.js'

const ESTADOS = {
  carregando: { titulo: 'Carregando…', texto: '', acao: null, papel: 'status' },
  vazio: { titulo: 'Nada por aqui', texto: 'Nenhum registro neste recorte.', acao: null, papel: 'status' },
  erro: { titulo: 'Não foi possível carregar', texto: 'Algo deu errado. Tente novamente.', acao: 'Tentar novamente', papel: 'alert' },
  sem_acesso: { titulo: 'Sem acesso', texto: 'Seu perfil não inclui esta área.', acao: null, papel: 'status' },
  sessao_expirada: { titulo: 'Sessão expirada', texto: 'Entre de novo para continuar.', acao: null, papel: 'alert', link: { rotulo: 'Entrar', href: './#/entrar' } },
  offline: { titulo: 'Sem conexão', texto: 'Confira sua internet e tente de novo.', acao: 'Tentar novamente', papel: 'alert' },
  indisponivel: { titulo: 'Área em preparação', texto: 'Esta área ainda não está disponível nesta versão do painel.', acao: null, papel: 'status' },
  visitante: { titulo: 'Administração', texto: 'Entre na sua conta para abrir o painel.', acao: null, papel: 'status', link: { rotulo: 'Entrar', href: './#/entrar' } },
  desativado: { titulo: 'Acesso desativado', texto: 'Seu acesso à administração foi desativado.', acao: null, papel: 'status', link: { rotulo: 'Abrir aplicativo', href: './' } },
  cidadao: { titulo: 'Administração', texto: 'Esta página é só para administradores.', acao: null, papel: 'status', link: { rotulo: 'Abrir aplicativo', href: './' } },
}
export const TIPOS_ESTADO = Object.keys(ESTADOS)

export function descreverEstado(tipo, { texto } = {}) {
  const e = ESTADOS[tipo] ?? ESTADOS.erro
  return { tipo, titulo: e.titulo, texto: texto ?? e.texto, acao: e.acao, papel: e.papel, link: e.link ?? null }
}

export function montarEstado(tipo, { aoTentar, texto } = {}) {
  const d = descreverEstado(tipo, { texto })
  const el = no('div', `estado estado-${d.tipo}`)
  el.setAttribute('role', d.papel)
  el.append(no('h2', null, d.titulo))
  if (d.texto) el.append(no('p', null, d.texto))
  if (d.acao && aoTentar) {
    const b = no('button', 'btn', d.acao)
    b.type = 'button'
    b.addEventListener('click', () => aoTentar())
    el.append(b)
  }
  if (d.link) {
    const a = no('a', 'primary', d.link.rotulo)
    a.href = d.link.href
    el.append(a)
  }
  return el
}

export function valorOuIndisponivel(v) {
  if (v == null || (typeof v === 'number' && !Number.isFinite(v))) return { texto: '—', indisponivel: true, rotulo: 'Indisponível' }
  return { texto: numero(v), indisponivel: false }
}
