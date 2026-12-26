import { supabase } from './supabase.js'
import { ErroApp } from './erros.js'

function paraErro(error) {
  const msg = String(error?.message ?? '').trim()
  return new ErroApp(/^[a-z][a-z0-9_]*$/.test(msg) ? msg : 'desconhecido', undefined, error?.details)
}

async function chamar(consulta) {
  let resposta
  try {
    resposta = await consulta
  } catch {
    throw new ErroApp('desconhecido')
  }
  if (resposta.error) throw paraErro(resposta.error)
  return resposta.data
}

const rpc = (nome, args) => chamar(supabase.rpc(nome, args))

// precisao: margem de erro da leitura do GPS em metros; o servidor recusa acima de precisao_max_m.
export const relatar = ({ categoria, lat, lng, userLat, userLng, precisao, descricao = null, fotoPath = null, problemaId = null, recusados = null }) =>
  rpc('relatar', {
    p_categoria: categoria, p_lat: lat, p_lng: lng, p_user_lat: userLat, p_user_lng: userLng,
    p_descricao: descricao, p_foto_path: fotoPath, p_problema_id: problemaId,
    p_recusados: recusados && recusados.length ? recusados : null,
    p_precisao_m: precisao ?? null,
  })

export const problemasProximos = ({ categoria, lat, lng, userLat, userLng }) =>
  rpc('problemas_proximos', {
    p_categoria: categoria, p_lat: lat, p_lng: lng, p_user_lat: userLat, p_user_lng: userLng,
  })

export const confirmarResolucao = (problemaId, userLat, userLng, precisao) =>
  rpc('confirmar_resolucao', { p_problema_id: problemaId, p_user_lat: userLat, p_user_lng: userLng, p_precisao_m: precisao ?? null })

export const contestarResolucao = (problemaId, userLat, userLng) =>
  rpc('contestar_resolucao', { p_problema_id: problemaId, p_user_lat: userLat, p_user_lng: userLng })

export const euTambemVi = (problemaId) => rpc('eu_tambem_vi', { p_problema_id: problemaId })

export const problemasNoMapa = ({ userLat = null, userLng = null, categorias = null, status = null } = {}) =>
  rpc('problemas_no_mapa', {
    p_user_lat: userLat, p_user_lng: userLng,
    p_categorias: categorias && categorias.length ? categorias : null,
    p_status: status,
  })

// Pinos de uma caixa {oeste, sul, leste, norte}: até limite + 1 linhas (a mais é o sinal de incompleto).
export const problemasNaArea = ({ caixa, userLat = null, userLng = null, categorias = null, status = null, limite = 500 }) =>
  rpc('problemas_na_area', {
    p_oeste: caixa.oeste, p_sul: caixa.sul, p_leste: caixa.leste, p_norte: caixa.norte,
    p_user_lat: userLat, p_user_lng: userLng,
    p_categorias: categorias && categorias.length ? categorias : null,
    p_status: status, p_limite: limite,
  })

export const detalheProblema = (id, pos = null) =>
  rpc('detalhe_problema', { p_id: id, p_user_lat: pos?.lat ?? null, p_user_lng: pos?.lng ?? null })

export const sortearPergunta = (lat, lng) =>
  rpc('sortear_pergunta', { p_user_lat: lat, p_user_lng: lng })

export const responderPergunta = (id, resposta, lat, lng) =>
  rpc('responder_pergunta', { p_sorteio_id: id, p_resposta: resposta, p_user_lat: lat, p_user_lng: lng })

export const dispensarPergunta = (id) => rpc('dispensar_pergunta', { p_sorteio_id: id })

export const marcarPerguntaExibida = (id) => rpc('marcar_pergunta_exibida', { p_sorteio_id: id })

export const meusRelatos = () => rpc('meus_relatos')

export const definirApelido = (apelido) => rpc('definir_apelido', { p_apelido: apelido })

export const excluirMinhaConta = () => rpc('excluir_minha_conta')

export const denunciar = (relatoId, motivo) => rpc('denunciar', { p_relato_id: relatoId, p_motivo: motivo })

export const adminResumo = () => rpc('admin_resumo')

export const adminMetricasPerguntas = (dias = 30) => rpc('admin_metricas_perguntas', { p_dias: dias })

export const adminListarObservacao = () => rpc('admin_listar_observacao')

export const adminLiberar = (usuarioId) => rpc('admin_liberar', { p_usuario: usuarioId })

export const adminBanir = (usuarioId) => rpc('admin_banir', { p_usuario: usuarioId })

export const adminListarEmAnalise = () => rpc('admin_listar_em_analise')

export const adminDecidirAnalise = (problemaId, aprovar) =>
  rpc('admin_decidir_analise', { p_problema: problemaId, p_aprovar: aprovar })

export const adminDecidirVerificacao = (problemaId, decisao) =>
  rpc('admin_decidir_verificacao', { p_problema: problemaId, p_decisao: decisao })

// Emblemas do titular: código, nível, totais, variedade, metas do próximo nível, conquistado_em e metas (as metas de todos os níveis: [[quantidade, variedade], ...]).
export const meusEmblemas = () => rpc('meus_emblemas')

// Comemoração (fila no servidor): as conquistas ainda não exibidas, reservadas por 2 minutos para esta aba
// ([{id, codigo, nivel, anterior, quantidade, variedade}]), e a confirmação de que a festa fechou.
export const minhasConquistasNovas = () => rpc('minhas_conquistas_novas')

export const marcarConquistaExibida = (id) => rpc('marcar_conquista_exibida', { p_id: id })

// A festa aberta há mais de 90 s renova a reserva da linha (só a da própria conta e ainda não exibida).
export const renovarConquista = (id) => rpc('renovar_conquista', { p_id: id })

// Só admin (com a segunda etapa): { niveis: [{codigo, nivel, pessoas}], bairros: [{bairro, categorias_elegiveis}] }.
export const adminDistribuicaoEmblemas = () => rpc('admin_distribuicao_emblemas')

// Perfil público: id, apelido, criado_em, verificado, selos e emblemas ([{codigo, nivel}], nível >= 1).
export const perfilPublico = async (id) =>
  (await chamar(supabase.from('perfil_publico').select('*').eq('id', id).maybeSingle())) ?? null

export async function meuPerfil() {
  const { data } = await supabase.auth.getUser()
  const uid = data?.user?.id
  if (!uid) return null
  return perfilPublico(uid)
}

export const estatisticas = (periodo) => rpc('estatisticas', { p_periodo: periodo })

export const adminListarDenuncias = () => rpc('admin_listar_denuncias')

export const adminDecidirDenuncia = (relatoId, decisao) =>
  rpc('admin_decidir_denuncia', { p_relato_id: relatoId, p_decisao: decisao })
