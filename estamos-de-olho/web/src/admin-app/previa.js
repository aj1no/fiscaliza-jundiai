// "Ver como" (kit: simulate em administradores.js, captura 31): o painel com a matriz do rascunho, só em memória. Quem está na sessão
// continua sendo o dono: o servidor responde a ele, e as consultas que ele registra sozinho ficam no nome dele. Por isso a prévia faz aqui o que
// o servidor faria com a pessoa: não deixa escrever, recusa a área que ela não tem e tira da resposta o que ela não veria.
// Nega por padrão: só passa o que está em LEITURAS. Recarregar a página sai da prévia.
import { ErroPainel } from './erros.js'
import { aplicarPrevia, contarAreas, normalizar } from './permissoes.js'
import { isolarCaches } from './sessao.js'

// ===== o que o servidor tira da resposta, pela permissão de quem pede (app.membro_tem) =====
const semFoto = (can) => (x) => (can('lista', 'r') ? x : { ...x, foto_path: null })
const semPonto = (x) => ({ ...x, lat: null, lng: null })
// As marcas são de quem está na sessão. As da pessoa, a prévia não sabe: null, e a tela não desenha o marcador.
const semMarca = (x) => ({ ...x, acompanhando: null })
const semW = (area, chave) => (r, can) => ({ ...r, [chave]: r[chave] && can(area, 'w') })

function daLista(r, can) {
  const ve = can('moderacao', 'r')
  return { ...r, itens: r.itens?.map((x) => semMarca(ve ? x : { ...x, sinalizada: false, motivo_sinal: null })) }
}
function daFicha(r, can) {
  const moderacao = can('moderacao', 'r') && r.moderacao ? { ...r.moderacao, pode_decidir: r.moderacao.pode_decidir && can('moderacao', 'w') } : null
  return semMarca({ ...r, moderacao })
}
function doPerfil({ moderacao, penalidades, ...r }, can) {
  return {
    ...r, recentes: r.recentes?.map(semFoto(can)),
    ...(can('moderacao', 'r') && moderacao ? { moderacao } : {}), ...(can('penalidades', 'r') && penalidades ? { penalidades } : {}),
  }
}
const dasRecorrencias = (r, can) => (can('mapa', 'r') ? r : { ...r, com_pontos: false, pares: r.pares?.map((p) => ({ ...p, novo: semPonto(p.novo), conserto: semPonto(p.conserto) })) })
const dosCandidatos = (r, can) => (can('mapa', 'r') ? r : { ...r, com_pontos: false, novo: semPonto(r.novo), candidatos: r.candidatos?.map((c) => ({ ...c, conserto: semPonto(c.conserto) })) })
const doRelatorio = (r, can) => (can('mapa', 'r') || !r.mapa ? r : { ...r, mapa: { ...r.mapa, com_pontos: false, pontos: null } })

// Os filtros que dependem de quem pede.
function filtroDaLista(args, can) {
  const exibir = args.p_filtros?.exibir
  if (exibir === 'acompanhadas') throw new ErroPainel('previa_acompanhadas')
  if (exibir === 'sinalizadas' && !can('moderacao', 'r')) throw new ErroPainel('sem_permissao')
}

// ===== o que a prévia lê: { a área cuja leitura o servidor exige (ou como achá-la), tirar, antes } =====
const de = (area, tirar, antes) => ({ area, tirar, antes })
export const LEITURAS = {
  admin_painel_geral: de('geral'),
  admin_painel_serie: de('geral'),
  admin_painel_ultimas: de('geral'),
  admin_mapa_bairros: de((args) => args.p_area),
  admin_mapa_pontos: de('mapa'),
  admin_matriz_bairro_categoria: de('mapa'),
  admin_bairros_contornos: de('mapa'),
  admin_ocorrencias_listar: de('lista', daLista, filtroDaLista),
  admin_ocorrencia_vizinhas: de('lista', undefined, filtroDaLista),
  admin_ocorrencia_ficha: de('lista', daFicha),
  admin_fila_contagem: de('moderacao'),
  admin_fila_listar: de('moderacao'),
  admin_contas_em_observacao: de('moderacao'),
  admin_sinal_detalhe: de('moderacao', (r, can) => (can('lista', 'r') ? r : { ...r, fotos: [] })),
  admin_conta_atividade: de('moderacao'),
  admin_conta_trechos: de('moderacao'),
  admin_penalidades_listar: de('penalidades'),
  admin_penalidade_detalhe: de('penalidades', semW('penalidades', 'pode_reverter')),
  admin_devolucao_ocorrencia: de('penalidades', semW('penalidades', 'pode_devolver')),
  admin_comunidade_resumo: de('comunidade'),
  admin_comunidade_bairros: de('comunidade'),
  admin_comunidade_listar: de('comunidade'),
  admin_distribuicao_emblemas: de('comunidade'),
  admin_perfil: de('comunidade', doPerfil),
  admin_perfil_atividades: de('comunidade', (r, can) => ({ ...r, itens: r.itens?.map(semFoto(can)) })),
  admin_perfil_emblemas: de('comunidade'),
  admin_estatisticas: de('estatisticas'),
  admin_estatisticas_horarios: de('estatisticas'),
  admin_recorrencias: de('estatisticas', dasRecorrencias),
  admin_recorrencia_candidatos: de('estatisticas', dosCandidatos),
  admin_relatorio_dados: de('relatorios', doRelatorio),
  admin_config_ler: de('configuracoes'),
  admin_config_historico: de('configuracoes'),
  admin_config_impacto: de('configuracoes'),
  admin_config_previa_conserto: de('configuracoes'),
  admin_metas_ler: de('configuracoes'),
  admin_metricas_perguntas: de('configuracoes'),
  admin_recalculo_situacao: de('configuracoes'),
}
// Recusadas como as outras; só a frase muda.
const DO_DONO = /^admin_(equipe|auditoria)_(listar|item|decisoes|ficha)$/
const DE_EXPORTAR = /^admin_exporta/

function guardar(can, nome, args, { escrita }) {
  const leitura = Object.hasOwn(LEITURAS, nome) && !escrita ? LEITURAS[nome] : null
  if (!leitura) throw new ErroPainel(DE_EXPORTAR.test(nome) ? 'previa_exportar' : DO_DONO.test(nome) ? 'sem_permissao' : 'previa')
  const { area, tirar, antes } = leitura
  if (!can(typeof area === 'function' ? area(args) : area, 'r')) throw new ErroPainel('sem_permissao')
  antes?.(args, can)
  return (dados) => (tirar && dados ? tirar(dados, can) : dados)
}

// ===== a pessoa =====
// O rascunho do editor, com as regras que o servidor aplicaria ao salvar. Lança ErroPainel se não há o que testar.
export function pessoaDaPrevia({ nome, perfil, matriz }) {
  let m
  try { m = normalizar(matriz) } catch { throw new ErroPainel('permissoes_invalidas') }
  if (!contarAreas(m)) throw new ErroPainel('previa_sem_area')
  return { nome: nome || 'Novo administrador', perfil, matriz: m }
}

// pintarFaixa(nome | null): a faixa no alto do painel (shell.js). Só main.js cria a prévia; as telas recebem o can dela.
export function criarPrevia({ pintarFaixa }) {
  let atual = null // { pessoa, can, retomada, voltar }
  return {
    ativa: () => atual != null,
    can: (doDono) => atual?.can ?? doDono,
    // Quem aparece no menu (kit: só o primeiro nome).
    membro: (dono) => (atual ? { nome: atual.pessoa.nome.split(' ')[0], perfil: atual.pessoa.perfil, proprietario: false } : dono),
    // Para criarDados: null fora da prévia; nela, lança ou devolve o que tirar da resposta.
    guarda: (nome, args, opcoes) => (atual ? guardar(atual.can, nome, args, opcoes) : null),
    // retomada: o que devolver ao sair (o rascunho do editor).
    entrar(pessoa, retomada) {
      atual = { pessoa, can: aplicarPrevia(pessoa.matriz), retomada, voltar: isolarCaches() }
      pintarFaixa(pessoa.nome)
    },
    sair() {
      if (!atual) return null
      const { retomada, voltar } = atual
      atual = null
      voltar()
      pintarFaixa(null)
      return retomada
    },
    // Dentro de desmontarTudo (saída, troca de conta, perda de acesso): nada volta.
    encerrar() {
      if (!atual) return
      atual = null
      pintarFaixa(null)
    },
  }
}
