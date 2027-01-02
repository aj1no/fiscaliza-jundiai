// admin-v1:e1 — E1: quem pode o quê no painel, na tela e no serviço, contra a pilha descartável.
// 1. Dez sessões, cada uma num contexto separado do navegador: visitante, cidadão, aal1, desativado, os 5
//    perfis e o dono. Em cada uma: o menu, o endereço direto de cada tela (carga nova) e a chamada direta
//    de cada RPC admin_* do catálogo pelo supabase-js da própria página.
// 2. As negativas levam alvos reais e a impressão digital do banco não pode mudar.
// 3. Sessão já aberta: perde o acesso quando o dono, em outro contexto, desativa o membro ou tira a área, também com o
//    formulário da decisão, da sanção, da reversão e da devolução já preenchido na tela.
// 4. Sem o Mapa, nenhum ponto exato: nem na tela, nem no serviço, nem na exportação que o dono libera.
// 5. Segunda etapa pela tela, troca de conta (com o Voltar), sessão expirada e o endereço #/admin, também com
//    o app guardado no aparelho.
// 6. "Ver como": o menu, o endereço direto, o Voltar, o tema, recarregar, trocar de conta e sair durante a prévia. Nada é escrito, nada
//    fica em nome da pessoa, e o rascunho volta inteiro.
// Os alvos da Moderação e das Penalidades vêm do cenário à parte (casos-moderacao.mjs), posto no começo e tirado no fim,
// também com erro ou Ctrl+C (comBancoDeVolta). Uma letra de permissão que falte é reposta na execução seguinte (contasDeTeste).
// O esperado vem de fixtures/permissoes.json e das tabelas RPCS e POR_AREA abaixo, não do código do painel.
import { randomUUID } from 'node:crypto'
import { comLimpeza, ehPrincipal, ErroCurto, lit, rodar, sqlDescartavel } from '../comum.mjs'
import { CENARIO, criarCasosModeracao, idDaConta, ULTIMO_PROTOCOLO } from '../casos-moderacao.mjs'
import { CONTAS, FIXTURE, matrizDe } from '../contas.mjs'
import { abrirNavegador, armazenamentoCom, codigoDe, entrar, subirPrevia } from '../previa.mjs'
import { abrir, abrirDaFila, assentar, baixarPelaTela, baixarRelatorio, comBancoDeVolta, criarConferencia, dadosDe, lerCSV, lerXLSX, previaPronta, rpc, totalDaTela, trocarConta } from './apoio.mjs'

const AREAS = FIXTURE.areas
const TELAS = [...AREAS, 'administradores']
const TITULOS = {
  geral: 'Visão geral', mapa: 'Mapa de ocorrências', lista: 'Central de ocorrências', moderacao: 'Central de moderação',
  penalidades: 'Penalidades de contas', comunidade: 'Central da Comunidade', estatisticas: 'Inteligência e Estatísticas',
  relatorios: 'Central de Relatórios', configuracoes: 'Central de Configurações', administradores: 'Administradores',
  historico: 'Histórico de atividades',
}
const AVISO = 'Área indisponível para este perfil'
const NADA = '00000000-0000-4000-8000-000000000000'
const PRONTAS = ['geral', 'mapa', 'lista'] // as que já têm conteúdo e exportação por conteúdo; as outras têm a conferência delas
const METAS = [{ codigo: 'luz_na_rua', niveis: [{ q: 4, v: 0 }, { q: 11, v: 3 }, { q: 31, v: 8 }] }]
const LISTA = { p_filtros: {}, p_ordem: 'registro', p_dir: -1 }

// Cada RPC admin_*: o portão (área e letra, 'dono' ou 'aberta'), os argumentos com alvo real (a) das
// negativas, os argumentos sem efeito (inofensivo) das permitidas e o que a permitida responde depois do
// portão ('ok' ou o erro de regra). anon: true = visitante tem execute e o portão responde (Ruling R6).
const RPCS = {
  admin_listar_observacao: { portao: ['moderacao', 'R'], responde: 'ok' },
  admin_listar_em_analise: { portao: ['moderacao', 'R'], responde: 'ok' },
  admin_listar_denuncias: { portao: ['moderacao', 'R'], responde: 'ok' },
  admin_liberar: { portao: ['moderacao', 'W'], a: (r) => ({ p_usuario: r.observada }), inofensivo: { p_usuario: NADA }, responde: 'nao_encontrado' },
  admin_decidir_analise: { portao: ['moderacao', 'W'], a: (r) => ({ p_problema: r.analise, p_aprovar: false }), inofensivo: { p_problema: NADA, p_aprovar: false }, responde: 'nao_encontrado' },
  admin_decidir_verificacao: { portao: ['moderacao', 'W'], a: (r) => ({ p_problema: r.analise, p_decisao: 'falso' }), inofensivo: { p_problema: NADA, p_decisao: 'falso' }, responde: 'nao_encontrado' },
  admin_decidir_denuncia: { portao: ['moderacao', 'W'], a: (r) => ({ p_relato_id: r.denunciado, p_decisao: 'ocultar' }), inofensivo: { p_relato_id: NADA, p_decisao: 'ocultar' }, responde: 'nao_encontrado' },
  admin_ocultar_relato: { portao: ['moderacao', 'W'], a: (r) => ({ p_relato_id: r.denunciado }), inofensivo: { p_relato_id: NADA }, responde: 'nao_encontrado' },
  admin_banir: { portao: ['penalidades', 'W'], anon: true, a: (r) => ({ p_usuario: r.observada }), inofensivo: { p_usuario: NADA }, responde: 'nao_encontrado' },
  admin_definir_limiar: { portao: ['configuracoes', 'W'], anon: true, a: () => ({ p_chave: 'relatos_para_publicar', p_valor: 7 }), inofensivo: { p_chave: 'inexistente', p_valor: 7 }, responde: 'config_invalida' },
  admin_metricas_perguntas: { portao: ['configuracoes', 'R'], a: () => ({ p_dias: 30 }), responde: 'ok' },
  admin_config_ler: { portao: ['configuracoes', 'R'], responde: 'ok' },
  admin_metas_ler: { portao: ['configuracoes', 'R'], responde: 'ok' },
  admin_config_historico: { portao: ['configuracoes', 'R'], a: () => ({ p_limite: 30 }), responde: 'ok' },
  admin_config_impacto: { portao: ['configuracoes', 'R'], a: () => ({ p_metas: METAS }), responde: 'ok' },
  admin_config_previa_conserto: { portao: ['configuracoes', 'R'], a: () => ({ p_valor: 2 }), responde: 'ok' },
  admin_config_salvar: {
    portao: ['configuracoes', 'W'], a: (r) => ({ p_valores: { raio_presenca_m: 180 }, p_metas: METAS, p_motivo: 'Intrusa', p_versao_esperada: r.regras, p_operacao: randomUUID() }),
    inofensivo: { p_valores: { raio_presenca_m: 180 }, p_metas: null, p_motivo: 'x', p_versao_esperada: -1, p_operacao: randomUUID() }, responde: 'versao_conflito',
  },
  admin_recalculo_situacao: { portao: ['configuracoes', 'R'], a: () => ({ p_recalculo: null }), responde: 'ok' },
  admin_distribuicao_emblemas: { portao: ['comunidade', 'R'], responde: 'ok' },
  admin_comunidade_resumo: { portao: ['comunidade', 'R'], responde: 'ok' },
  admin_comunidade_listar: { portao: ['comunidade', 'R'], a: () => ({ p_filtros: {}, p_ordem: 'recente', p_pagina: 1 }), responde: 'ok' },
  admin_comunidade_bairros: { portao: ['comunidade', 'R'], responde: 'ok' },
  admin_perfil: { portao: ['comunidade', 'R'], a: (r) => ({ p_usuario: r.suspeita }), inofensivo: { p_usuario: NADA }, responde: 'nao_encontrado' },
  admin_perfil_atividades: { portao: ['comunidade', 'R'], a: (r) => ({ p_usuario: r.suspeita, p_tipo: 'tudo', p_pagina: 1 }), inofensivo: { p_usuario: NADA, p_tipo: 'tudo', p_pagina: 1 }, responde: 'nao_encontrado' },
  admin_perfil_emblemas: { portao: ['comunidade', 'R'], a: (r) => ({ p_usuario: r.suspeita }), inofensivo: { p_usuario: NADA }, responde: 'nao_encontrado' },
  admin_equipe_listar: { portao: 'dono', responde: 'ok' },
  admin_equipe_salvar: {
    portao: 'dono', a: (r) => ({ p_membro: null, p_nome: 'Intrusa', p_email: `intrusa-${randomUUID()}@teste.local`, p_perfil: 'gestao', p_permissoes: null, p_versao: null, p_operacao: randomUUID() }),
    inofensivo: { p_membro: null, p_nome: '', p_email: 'x@teste.local', p_perfil: 'gestao', p_permissoes: null, p_versao: null, p_operacao: randomUUID() }, responde: 'nome_invalido',
  },
  admin_equipe_ativar: {
    portao: 'dono', a: (r) => ({ p_membro: r.membro, p_ativo: false, p_versao: r.versao, p_operacao: randomUUID() }),
    inofensivo: { p_membro: NADA, p_ativo: false, p_versao: 1, p_operacao: randomUUID() }, responde: 'nao_encontrado',
  },
  admin_auditoria_listar: { portao: 'dono', a: () => ({ p_filtros: {}, p_pagina: 1, p_tamanho: 10 }), responde: 'ok' },
  admin_auditoria_item: { portao: 'dono', a: (r) => ({ p_id: r.auditoria }), inofensivo: { p_id: 0 }, responde: 'nao_encontrado' },
  admin_auditoria_decisoes: { portao: 'dono', a: () => ({ p_filtros: {} }), responde: 'ok' },
  admin_auditoria_ficha: { portao: 'dono', a: (r) => ({ p_auditoria: r.auditoria }), inofensivo: { p_auditoria: 0 }, responde: 'nao_encontrado' },
  admin_painel_geral: { portao: ['geral', 'R'], a: () => ({ p_filtros: {} }), responde: 'ok' },
  admin_painel_serie: { portao: ['geral', 'R'], a: () => ({ p_filtros: {}, p_passo: 1 }), responde: 'ok' },
  admin_painel_ultimas: { portao: ['geral', 'R'], a: () => ({ p_filtros: {}, p_ordem: 'protocolo', p_dir: -1, p_limite: 5 }), responde: 'ok' },
  admin_mapa_pontos: { portao: ['mapa', 'R'], a: () => ({ p_filtros: {} }), responde: 'ok' },
  admin_bairros_contornos: { portao: ['mapa', 'R'], responde: 'ok' },
  admin_matriz_bairro_categoria: { portao: ['mapa', 'R'], a: () => ({ p_filtros: {} }), responde: 'ok' },
  admin_ocorrencias_listar: { portao: ['lista', 'R'], a: () => ({ ...LISTA, p_pagina: 1, p_tamanho: 10 }), responde: 'ok' },
  admin_ocorrencia_vizinhas: { portao: ['lista', 'R'], a: (r) => ({ ...LISTA, p_problema: r.analise }), responde: 'ok' },
  admin_ocorrencia_ficha: { portao: ['lista', 'R'], a: (r) => ({ p_problema: r.analise }), inofensivo: { p_problema: NADA }, responde: 'nao_encontrado' },
  admin_nota_adicionar: { portao: ['lista', 'W'], a: (r) => ({ p_problema: r.analise, p_texto: 'Nota intrusa', p_operacao: randomUUID() }), inofensivo: { p_problema: NADA, p_texto: 'x', p_operacao: randomUUID() }, responde: 'nao_encontrado' },
  admin_acompanhar: { portao: ['lista', 'W'], a: (r) => ({ p_problema: r.analise, p_ligado: true, p_operacao: randomUUID() }), inofensivo: { p_problema: NADA, p_ligado: true, p_operacao: randomUUID() }, responde: 'nao_encontrado' },
  admin_fila_listar: { portao: ['moderacao', 'R'], a: () => ({ p_filtros: {}, p_aba: 'pendentes', p_tipo: null, p_ordem: 'recentes', p_pagina: 1 }), responde: 'ok' },
  admin_fila_contagem: { portao: ['moderacao', 'R'], a: () => ({ p_filtros: {} }), responde: 'ok' },
  admin_sinal_detalhe: { portao: ['moderacao', 'R'], a: (r) => ({ p_item: r.item }), responde: 'ok' },
  admin_contas_em_observacao: { portao: ['moderacao', 'R'], a: () => ({ p_pagina: 1 }), responde: 'ok' },
  admin_conta_atividade: { portao: ['moderacao', 'R'], a: (r) => ({ p_usuario: r.suspeita, p_grupo: 'tudo', p_dias: 365 }), responde: 'ok' },
  admin_conta_trechos: { portao: ['moderacao', 'R'], a: (r) => ({ p_usuario: r.suspeita, p_dia: '2026-12-21' }), responde: 'ok' },
  // As que escrevem levam, nas negativas, o pedido inteiro que daria certo para quem pode.
  admin_decidir_problema: {
    portao: ['moderacao', 'W'], a: (r) => ({ p_problema: r.publicacao, p_motivo_fila: 'publicacao', p_decisao: 'aprovar', p_motivo: 'Intrusa', p_estado_esperado: r.estado_publicacao, p_operacao: randomUUID() }),
    inofensivo: { p_problema: NADA, p_motivo_fila: 'publicacao', p_decisao: 'aprovar', p_motivo: 'x', p_estado_esperado: {}, p_operacao: randomUUID() }, responde: 'nao_encontrado',
  },
  admin_decidir_relato: {
    portao: ['moderacao', 'W'], a: (r) => ({ p_relato: r.relato, p_decisao: 'ocultar', p_motivo: 'Intrusa', p_estado_esperado: { denuncias: r.denuncias }, p_operacao: randomUUID() }),
    inofensivo: { p_relato: NADA, p_decisao: 'ocultar', p_motivo: 'x', p_estado_esperado: { denuncias: [] }, p_operacao: randomUUID() }, responde: 'nao_encontrado',
  },
  admin_decidir_conta: {
    portao: ['moderacao', 'W'], a: (r) => ({ p_usuario: r.suspeita, p_decisao: 'manter', p_motivo: 'Intrusa', p_sinais: r.sinais, p_estado_esperado: r.estado_conta, p_operacao: randomUUID() }),
    inofensivo: { p_usuario: NADA, p_decisao: 'manter', p_motivo: 'x', p_sinais: [], p_estado_esperado: {}, p_operacao: randomUUID() }, responde: 'nao_encontrado',
  },
  admin_penalidades_listar: { portao: ['penalidades', 'R'], a: () => ({ p_filtros: {}, p_pagina: 1 }), responde: 'ok' },
  admin_penalidade_detalhe: { portao: ['penalidades', 'R'], a: (r) => ({ p_penalidade: r.penalidade }), responde: 'ok' },
  admin_devolucao_ocorrencia: { portao: ['penalidades', 'R'], a: (r) => ({ p_problema: r.devolver }), responde: 'ok' },
  admin_penalidade_aplicar: {
    portao: ['penalidades', 'W'], a: (r) => ({ p_usuario: r.suspeita, p_tipo: 'suspensao', p_dias: 7, p_motivo: 'Intrusa', p_operacao: randomUUID() }),
    inofensivo: { p_usuario: NADA, p_tipo: 'suspensao', p_dias: 7, p_motivo: 'x', p_operacao: randomUUID() }, responde: 'nao_encontrado',
  },
  admin_penalidade_reverter: {
    portao: ['penalidades', 'W'], a: (r) => ({ p_penalidade: r.penalidade, p_motivo: 'Intrusa', p_versao: r.versao_penalidade, p_operacao: randomUUID() }),
    inofensivo: { p_penalidade: 0, p_motivo: 'x', p_versao: 1, p_operacao: randomUUID() }, responde: 'nao_encontrado',
  },
  admin_devolver_banimento: {
    portao: ['penalidades', 'W'], a: (r) => ({ p_problema: r.devolver, p_caso: r.caso, p_motivo: 'Intrusa', p_estado: r.estado_caso, p_operacao: randomUUID() }),
    inofensivo: { p_problema: NADA, p_caso: NADA, p_motivo: 'x', p_estado: 'x', p_operacao: randomUUID() }, responde: 'nao_encontrado',
  },
  admin_estatisticas: { portao: ['estatisticas', 'R'], a: () => ({ p_filtros: {}, p_referencia: null, p_passo: 1 }), responde: 'ok' },
  admin_estatisticas_grupos: { portao: ['estatisticas', 'R'], a: () => ({ p_filtros: {}, p_referencia: null, p_dimensao: 'bairro' }), responde: 'ok' },
  admin_estatisticas_horarios: { portao: ['estatisticas', 'R'], a: () => ({ p_filtros: {}, p_referencia: null }), responde: 'ok' },
  admin_recorrencias: { portao: ['estatisticas', 'R'], a: () => ({ p_filtros: {}, p_raio: 25, p_escopo: 'dentro', p_ordem: 'recentes', p_pagina: 1, p_tamanho: 40, p_referencia: null }), responde: 'ok' },
  admin_recorrencia_candidatos: { portao: ['estatisticas', 'R'], a: (r) => ({ p_problema: r.analise }), inofensivo: { p_problema: NADA }, responde: 'nao_encontrado' },
  admin_relatorio_dados: { portao: ['relatorios', 'R'], a: () => ({ p_filtros: {}, p_secoes: ['overview', 'map', 'trend', 'categories', 'districts', 'compare', 'hours'] }), responde: 'ok' },
  // Por área, logo abaixo; sem portão próprio: admin_sessao, admin_resumo, admin_equipe_vincular.
  admin_registrar_acesso: { portao: 'por_area' },
  admin_mapa_bairros: { portao: 'por_area' },
  admin_exportar: { portao: 'por_area' },
  admin_exportacao_registrar: { portao: 'por_area' },
  admin_sessao: { portao: 'aberta' },
  admin_resumo: { portao: 'aberta', anon: true },
  admin_equipe_vincular: { portao: 'aberta' },
}

// As RPCs que recebem a área: um portão por combinação. A linha por ocorrência ('all') exige também lista R.
const daExportacao = (area, tipo, portoes) => [
  { nome: 'admin_exportacao_registrar', rotulo: `${area}, ${tipo}`, portoes, args: () => ({ p_operacao: randomUUID(), p_area: area, p_tipo: tipo, p_formato: 'csv', p_filtros: {}, p_fase: 'solicitada', p_linhas: null }), responde: 'ok' },
  { nome: 'admin_exportar', rotulo: `${area}, ${tipo}`, portoes, args: () => ({ p_operacao: NADA, p_area: area, p_tipo: tipo, p_pagina: 1, p_tamanho: 10 }), responde: 'exportacao_nao_registrada' },
]
const POR_AREA = [...PRONTAS.flatMap((area) => [
  { nome: 'admin_mapa_bairros', rotulo: area, portoes: [[area, 'R']], args: () => ({ p_filtros: {}, p_area: area }), responde: 'ok' },
  ...['all', 'matrix', 'd', 'c', 'b'].flatMap((tipo) => daExportacao(area, tipo, [[area, 'X'], ...(tipo === 'all' ? [['lista', 'R']] : [])])),
]), ...daExportacao('comunidade', 'diretorio', [['comunidade', 'X']]),
// Os botões da Moderação e das Penalidades vêm no lote 08C. Lista de ocorrências e fila levam protocolos: exigem lista R.
...daExportacao('relatorios', 'relatorio', [['relatorios', 'X']]), ...daExportacao('relatorios', 'ocorrencias', [['relatorios', 'X'], ['lista', 'R']]),
...daExportacao('moderacao', 'fila', [['moderacao', 'X'], ['lista', 'R']]), ...daExportacao('penalidades', 'penalidades', [['penalidades', 'X']]),
...['insight', 'insight-groups', 'insight-days', 'insight-hours', 'insight-points', 'all'].flatMap((tipo) => daExportacao('estatisticas', tipo, [['estatisticas', 'X'], ...(['insight-points', 'all'].includes(tipo) ? [['lista', 'R']] : [])]))]

// Quem é quem: a conta, o nível da sessão e o código que o portão devolve a quem não passa.
const SESSOES = [
  { id: 'visitante', conta: null, estado: 'visitante', titulo: 'Administração', codigo: 'nao_autenticado' },
  { id: 'cidadão', conta: 'cidadao_teste', nivel: 'aal1', estado: 'cidadao', texto: 'Esta página é só para administradores.', codigo: 'sem_permissao', sessao: 'nula' },
  { id: 'aal1', conta: 'gestao_teste', nivel: 'aal1', estado: 'segunda_etapa', codigo: 'mfa_necessario', sessao: 'precisa_mfa' },
  { id: 'desativado', conta: 'desativado_teste', nivel: 'aal2', estado: 'desativado', texto: 'Seu acesso à administração foi desativado.', codigo: 'membro_inativo', sessao: 'nula' },
  ...['moderacao_teste', 'analise_teste', 'consulta_teste', 'gestao_teste', 'personalizado_teste'].map((conta) => (
    { id: FIXTURE.contas_teste[conta].perfil, conta, nivel: 'aal2', estado: 'pronto', codigo: 'sem_permissao', sessao: 'membro' })),
  { id: 'dono', conta: 'dono_teste', nivel: 'aal2', estado: 'pronto', dono: true, codigo: 'sem_permissao', sessao: 'membro' },
]

// ===== resultado =====
const contador = criarConferencia()
const { conferir, igual, falhas, porParte, em } = contador

// ===== banco =====
const alvosReais = () => JSON.parse(sqlDescartavel(`select json_build_object(
  'observada', (select id from public.perfis where em_observacao and not banido order by id limit 1),
  'analise', (select id from public.problemas where em_analise order by id limit 1),
  'denunciado', (select relato_id from public.denuncias where decisao is null order by relato_id limit 1),
  'membro', (select id from app.admin_equipe where email = 'consulta_teste@teste.local'),
  'versao', (select versao from app.admin_equipe where email = 'consulta_teste@teste.local'),
  'regras', (select max(versao) from app.config_versoes),
  'auditoria', (select max(id) from app.admin_auditoria)) :: jsonb
  || (select jsonb_build_object('publicacao', p.id, 'estado_publicacao', app.problema_estado(p)) from public.problemas p
       where p.protocolo > ${ULTIMO_PROTOCOLO} and p.analise_motivo = 'publicacao' and p.em_analise order by p.protocolo limit 1)
  || (select jsonb_build_object('suspeita', c.id, 'item', 'conta:' || c.id, 'estado_conta', app.conta_estado(c),
        'sinais', (select jsonb_agg(s.sinal_id) from app.sinais_pendentes() s where s.usuario_id = c.id)) from public.perfis c where c.id = '${idDaConta('mao_dupla')}')
  || (select jsonb_build_object('relato', d.relato_id, 'denuncias', jsonb_agg(d.id)) from public.denuncias d join public.relatos r on r.id = d.relato_id join public.problemas p on p.id = r.problema_id
       where d.decisao is null and p.protocolo > ${ULTIMO_PROTOCOLO} group by d.relato_id order by d.relato_id limit 1)
  || (select jsonb_build_object('penalidade', x.id, 'versao_penalidade', x.versao) from app.penalidades x where x.usuario_id = '${idDaConta('segunda_vez')}' and x.encerrada_em is null)
  || (select jsonb_build_object('devolver', p.id, 'caso', app.devolucao_caso(p.id, x.caso), 'estado_caso', app.devolucao_estado(p.id, x.id)) from app.penalidades x
        join public.sorteios s on s.usuario_id = x.usuario_id join public.problemas p on p.id = s.problema_id where x.usuario_id = '${idDaConta('sem_rastro')}')`))
// O que uma negativa não pode mudar (sem o que o pg_cron da pilha mexe sozinho).
const digital = () => sqlDescartavel(`select json_build_object(
  'config', (select md5(string_agg(chave || '=' || valor, ',' order by chave)) from public.config),
  'historico', (select count(*) from public.config_historico),
  'metas', (select md5(string_agg(m::text, ',' order by codigo, nivel)) from app.metas_especialidades m),
  'versoes', (select count(*) from app.config_versoes),
  'recalculos', (select count(*) from app.recalculos_metas),
  'banidos', (select count(*) from public.perfis where banido),
  'admins', (select count(*) from public.perfis where admin),
  'em_analise', (select count(*) from public.problemas where em_analise),
  'ocultos', (select count(*) from public.relatos where oculto),
  'decididas', (select count(*) from public.denuncias where decisao is not null),
  'equipe', (select md5(string_agg(e::text, ',' order by id)) from app.admin_equipe e),
  'permissoes', (select md5(string_agg(p::text, ',' order by membro_id, area)) from app.admin_permissoes p),
  'observadas', (select count(*) from public.perfis where em_observacao),
  'publicados', (select count(*) from public.problemas where status in ('aberto', 'resolvido')),
  'pontos', (select sum(pontos) from public.pontos_lancamentos),
  'revisoes', (select count(*) from app.sinais_revisao),
  'penalidades', (select md5(string_agg(x::text, ',' order by id)) from app.penalidades x),
  'quedas', (select count(*) from app.penalidade_quedas),
  'notas', (select count(*) from app.admin_notas),
  'acompanhamentos', (select count(*) from app.admin_acompanhamentos),
  'operacoes', (select count(*) from app.admin_operacoes),
  'auditoria', (select count(*) from app.admin_auditoria))`)

// ===== página =====
const lerTela = (page) => page.evaluate(() => ({
  menu: [...document.querySelectorAll('aside nav a')].map((a) => a.getAttribute('href').slice(1)),
  ativo: document.querySelector('aside nav a.active')?.getAttribute('href').slice(1) ?? null,
  pessoa: document.querySelector('.person').hidden ? null : document.querySelector('.person-nome').textContent,
  h1: document.querySelector('main header h1').textContent,
  titulo: document.title,
  hash: location.hash,
  toast: document.querySelector('#toast').textContent,
  work: document.querySelector('#work').textContent.trim(),
  estado: [...(document.querySelector('#work > .estado')?.classList ?? [])].find((c) => c.startsWith('estado-'))?.slice(7)
    ?? (document.querySelector('#work > .segunda-etapa') ? 'segunda_etapa' : null),
  equipe: Boolean(document.querySelector('#team')),
}))

const letrasDe = (s) => (s.dono ? FIXTURE.perfis.gestao : s.estado === 'pronto' ? matrizDe(s.conta) : {})
const areasDe = (s) => AREAS.filter((a) => (letrasDe(s)[a] ?? '').includes('R'))
const menuDe = (s) => [...areasDe(s), ...(s.dono ? ['administradores'] : [])]
const passa = (s, portao) => s.estado === 'pronto' && (portao === 'dono' ? Boolean(s.dono) : (letrasDe(s)[portao[0]] ?? '').includes(portao[1]))

// Os números do banco no recorte padrão, e só os caminhos que a pessoa pode seguir. A lista conta as recusadas (D13).
const totalDaLista = () => Number(sqlDescartavel("select count(*) from app.admin_recorte_base(app.admin_filtros('{}'))"))
const totalPadrao = () => Number(sqlDescartavel("select count(*) from app.admin_recorte(app.admin_filtros('{}'))"))
// A fila inteira, com ou sem os controles conforme a letra W; o que cada papel vê na ficha é do E4.
async function conteudoDaModeracao(s, page) {
  await page.locator('.qtable tbody tr').first().waitFor()
  const total = Number(sqlDescartavel('select count(*) from app.fila_itens()'))
  const n = (t) => Number(t.replace(/\D/g, ''))
  igual('#moderacao: todas as pendências do banco, na tela, nos cartões e no menu', [
    n(await page.locator('.qcount span').textContent()),
    (await page.locator('.qcard strong').allTextContents()).reduce((t, x) => t + n(x), 0),
    n(await page.locator('nav em').textContent()),
  ], [total, total, total])
  igual('#moderacao: exportar só com a letra e a Lista', await page.locator('#export').isVisible(), (letrasDe(s).moderacao ?? '').includes('X') && (letrasDe(s).lista ?? '').includes('R'))
  await page.locator('.qtable .btn').first().click()
  await page.locator('#sheet .casebody:not([aria-busy]) .signal').first().waitFor()
  igual('#moderacao: decidir só com Alterar', await page.locator('#review-box .decide').count() > 0, (letrasDe(s).moderacao ?? '').includes('W'))
}

// As penalidades do banco, com ou sem Reverter conforme a letra W. As sanções e a reversão são do E3.
async function conteudoDasPenalidades(s, page) {
  await page.locator('.central > div:last-child > :is(.scroll, .empty:not([role=status]))').first().waitFor()
  const ativas = Number(sqlDescartavel('select count(*) from app.penalidades p join public.perfis pf on pf.id = p.usuario_id and not pf.excluido where p.encerrada_em is null and (p.termina_em is null or p.termina_em > app.agora())'))
  igual('#penalidades: as ativas do banco na aba', Number((await page.locator('[data-aba=ativas] b').textContent()).replace(/\D/g, '')), ativas)
  igual('#penalidades: exportar só com a letra; sem período, bairro nem categoria', [await page.locator('#export').isVisible(), await page.locator('#date:visible, .filter:visible').count()], [(letrasDe(s).penalidades ?? '').includes('X'), 0])
  const linhas = await page.locator('.penalties tbody tr').count()
  igual('#penalidades: reverter só com Alterar', await page.locator('.penalties .btn', { hasText: 'Reverter' }).count(), (letrasDe(s).penalidades ?? '').includes('W') ? linhas : 0)
}

// O diretório do banco; no perfil, só as abas e os caminhos que a pessoa pode seguir. O resto do perfil é do E4.
async function conteudoDaComunidade(s, page) {
  const tem = (a, l) => (letrasDe(s)[a] ?? '').includes(l)
  await page.locator('#directory:not([aria-busy]) tr[data-member]').first().waitFor()
  await page.waitForFunction(() => /\d/.test(document.querySelector('.member-stats strong').textContent))
  const contas = Number(sqlDescartavel('select count(*) from public.perfis where not excluido'))
  const n = (t) => Number(t.replace(/\D/g, ''))
  igual('#comunidade: as contas do banco, no indicador e no diretório', [n(await page.locator('.member-stats strong').first().textContent()), n((await page.locator('#directory .footcase > span').textContent()).split(' de ')[1])], [contas, contas])
  igual('#comunidade: exportar só com a letra; sem período nem categoria', [await page.locator('#export').isVisible(), await page.locator('#date:visible, .filter:visible').count()], [tem('comunidade', 'X'), 0])
  await page.locator('#directory .member-name').first().click()
  await page.locator('#member .member-content:not([aria-busy]) .member-metrics').waitFor()
  igual('#comunidade: as abas do perfil pelas letras', await page.locator('#member .case-tabs button').allTextContents(),
    ['Resumo', 'Atividades', ...(tem('moderacao', 'R') ? ['Mapa'] : []), 'Emblemas', ...(tem('moderacao', 'R') || tem('penalidades', 'R') ? ['Moderação'] : [])])
  igual('#comunidade: a atividade abre a ficha só com Ocorrências', await page.locator('#member button.member-event').count(), tem('lista', 'R') ? await page.locator('#member .member-event').count() : 0)
  igual('#comunidade: moderação e penalidades no resumo só para quem as vê', await page.locator('#member .member-pen').count(), Number(tem('moderacao', 'R') || tem('penalidades', 'R')))
  await page.locator('#member .close').click()
}

async function conteudoDaArea(s, page, tela) {
  const tem = (a, l) => (letrasDe(s)[a] ?? '').includes(l)
  igual(`#${tela}: o total do banco na tela`, await totalDaTela(page, tela), tela === 'lista' ? totalDaLista() : totalPadrao())
  igual(`#${tela}: exportar só com a letra`, await page.locator('#export').isVisible(), tem(tela, 'X'))
  if (tela === 'lista') {
    igual('#lista: dez linhas', await page.locator('tr[data-record]').count(), 10)
    igual('#lista: acompanhar só com Alterar', await page.locator('.cases .mark').count(), tem('lista', 'W') ? 10 : 0)
    await page.waitForFunction(() => document.querySelector('[data-filter=b]')?.options.length > 1)
    igual('#lista: o seletor de bairro tem todos os nomes', await page.locator('[data-filter=b] option').count() - 1, Number(sqlDescartavel('select count(*) from public.bairros')))
    return
  }
  if (tela === 'geral') {
    igual('#geral: caminhos para o mapa só com o Mapa', await page.locator('.mapLinks button').count(), tem('mapa', 'R') ? 2 : 0)
    igual('#geral: cartões abrem a lista só com a Lista', await page.locator('.metric:not([disabled])').count(), tem('lista', 'R') ? 4 : 0)
  } else {
    igual('#mapa: exportar a tabela só com a letra', await page.locator('#export-matrix').count(), tem('mapa', 'X') ? 1 : 0)
    igual('#mapa: a matriz soma o total', Number((await page.locator('table.matrix tr').last().locator('th').last().textContent()).replaceAll('.', '')), totalPadrao())
  }
}

// As Estatísticas: o total do banco e só os caminhos que a pessoa pode seguir. Os números e os pares são do E5.
async function conteudoDasEstatisticas(s, page) {
  const tem = (a, l) => (letrasDe(s)[a] ?? '').includes(l)
  await page.waitForFunction(() => document.querySelector('.stat-note')?.textContent && !document.querySelector('#insights [aria-busy=true]'))
  igual('#estatisticas: o total do banco no indicador', Number((await page.locator('[data-indicator="recebidos"] strong').textContent()).replace(/\D/g, '')), totalPadrao())
  igual('#estatisticas: exportar e abrir o mapa só com a letra', [await page.locator('#export').isVisible(), await page.locator('#stats-map').count()], [tem('estatisticas', 'X'), Number(tem('mapa', 'R'))])
  igual('#estatisticas: abrir as ocorrências só com a Lista', await page.locator('#insights').getByText('Ver ocorrências ↗').count(), tem('lista', 'R') ? 2 : 0)
  await page.locator('[data-stat-tab="3"]').click()
  await page.locator('.point-facts').waitFor()
  igual('#estatisticas: as duas fichas do par só com a Lista; o mapa do par só com o Mapa', [await page.locator('.point-facts button').count(), await page.locator('#repeat-map').isVisible()], [tem('lista', 'R') ? 2 : 0, tem('mapa', 'R')])
}

// Os Relatórios: o total do banco na prévia, baixar só com a letra, e o mapa só com o Mapa. Os arquivos são do E7.
async function conteudoDosRelatorios(s, page) {
  const tem = (a, l) => (letrasDe(s)[a] ?? '').includes(l)
  await previaPronta(page)
  igual('#relatorios: o total do banco na prévia', Number((await page.locator('#r-hits').textContent()).replace(/\D/g, '')), totalPadrao())
  igual('#relatorios: baixar só com a letra', [await page.locator('#make-pdf').count(), await page.locator('#make-xlsx').count()], tem('relatorios', 'X') ? [1, 1] : [0, 0])
  igual('#relatorios: sem período, filtros nem exportar do cabeçalho comum', await page.locator('#date:visible, #export:visible, .filter:visible').count(), 0)
  igual('#relatorios: escolher o mapa só com o Mapa; sem ele, a explicação', [await page.locator('#r-map').isVisible(), await page.getByText('a tabela de bairros entra no lugar dele').count()], [tem('mapa', 'R'), tem('mapa', 'R') ? 0 : 1])
  await page.waitForFunction(() => document.querySelector('.r-choose label'))
  igual('#relatorios: todos os bairros na escolha', await page.locator('.r-choose').first().locator('label').count(), Number(sqlDescartavel('select count(*) from public.bairros')))
}

async function conteudoDasConfiguracoes(s, page) {
  const letras = letrasDe(s)
  const altera = (letras.configuracoes ?? '').includes('W')
  const pedidos = []
  const ouvir = (r) => { if (r.url().endsWith('/rpc/admin_distribuicao_emblemas')) pedidos.push(r) }
  await page.locator('[data-val=raio_presenca_m]').waitFor()
  igual('#configuracoes: o valor do banco', await page.locator('[data-val=raio_presenca_m]').inputValue(), sqlDescartavel("select valor from public.config where chave = 'raio_presenca_m'"))
  igual('#configuracoes: salvar e editar só com a letra', [await page.locator('#cfg-save').count(), await page.locator('[data-val]:enabled').count(), await page.getByText('Seu acesso não inclui alterar as Configurações.').count()], altera ? [1, 13, 0] : [0, 0, 1])
  igual('#configuracoes: sem período, filtros nem exportar do cabeçalho comum', await page.locator('#date:visible, #export:visible, .filter:visible').count(), 0)
  page.on('request', ouvir)
  await page.locator('[data-tab="1"]').click()
  await page.locator('#cfg-prize').waitFor()
  if ((letras.comunidade ?? '').includes('R')) {
    await page.waitForFunction(() => /\d/.test(document.querySelector('#cfg-people')?.textContent ?? ''))
    conferir('#configuracoes: pessoas em cada nível com a Comunidade', pedidos.length === 1, String(pedidos.length))
  } else igual('#configuracoes: sem a Comunidade, nem a linha nem a chamada', [await page.locator('#cfg-people').count(), pedidos.length], [0, 0])
  page.off('request', ouvir)
}

async function telasDaSessao(s, page, base) {
  const menu = menuDe(s)
  for (const alvo of [...TELAS, 'historico']) {
    await abrir(page, base, alvo)
    const tela = alvo === 'historico' ? 'administradores' : alvo
    if (menu.includes(tela)) {
      if (tela === 'administradores') await page.locator(alvo === 'historico' ? '#au-events .au-item' : '#tm-list [data-user]').first().waitFor()
      const v = await lerTela(page)
      igual(`#${alvo}: abre`, [v.hash, v.ativo, v.h1, v.menu], ['#' + alvo, tela, TITULOS[alvo], menu])
      if (menu.includes('moderacao')) await page.locator('nav em').waitFor() // chega depois da tela
      igual(`#${alvo}: contagem no menu só com a Moderação`, await page.locator('nav em').count(), menu.includes('moderacao') ? 1 : 0)
      if (tela === 'moderacao') await conteudoDaModeracao(s, page)
      else if (tela === 'penalidades') await conteudoDasPenalidades(s, page)
      else if (tela === 'comunidade') await conteudoDaComunidade(s, page)
      else if (tela === 'estatisticas') await conteudoDasEstatisticas(s, page)
      else if (tela === 'relatorios') await conteudoDosRelatorios(s, page)
      else if (tela === 'configuracoes') await conteudoDasConfiguracoes(s, page)
      else if (PRONTAS.includes(tela)) await conteudoDaArea(s, page, tela)
      else conferir(`#${alvo}: conteúdo da área`, v.equipe, v.estado ?? '')
    } else if (s.estado === 'pronto') {
      const v = await lerTela(page)
      igual(`#${alvo}: negada, vai para a primeira permitida`, [v.hash, v.ativo, v.h1, v.menu, v.toast], ['#' + menu[0], menu[0], TITULOS[menu[0]], menu, AVISO])
      conferir(`#${alvo}: nada da área negada`, !v.equipe)
    } else {
      const v = await lerTela(page)
      igual(`#${alvo}: sem painel`, [v.estado, v.menu, v.pessoa, v.h1, v.equipe], [s.estado, [], null, 'Administração', false])
      if (s.texto) conferir(`#${alvo}: texto verdadeiro`, v.work.includes(s.texto), v.work)
    }
  }
  if (s.conta && s.estado === 'pronto') {
    const nome = sqlDescartavel(`select nome from app.admin_equipe where email = ${lit(s.conta + '@teste.local')}`)
    igual('bloco da pessoa vem da sessão', (await lerTela(page)).pessoa, nome)
  }
}

// Sem execute para anon: quem nega é o banco, antes do portão, e diz qual função. Só o código 42501 não basta:
// uma tabela sem grant dentro da função responde o mesmo.
const semExecute = (r) => ({ codigo: r.codigo, erro: r.erro })
const negadaAoVisitante = (nome) => ({ codigo: '42501', erro: `permission denied for function ${nome}` })
function conferirNegada(s, nome, def, r) {
  if (s.id === 'visitante' && !def.anon) igual(`${nome}: negada (sem execute)`, semExecute(r), negadaAoVisitante(nome.replace(/\(.*/, '')))
  else igual(`${nome}: negada no serviço`, r.erro ?? 'PASSOU', s.codigo)
}

async function rpcsDaSessao(s, page) {
  const reais = alvosReais()
  if (!Object.hasOwn(reais ?? {}, 'caso') || Object.values(reais).some((v) => v == null)) throw new ErroCurto('Faltam alvos reais: aplique a semente (admin-v1:semear -- --aplicar).')
  const antes = digital()
  for (const [nome, def] of Object.entries(RPCS)) {
    if (!Array.isArray(def.portao) && def.portao !== 'dono') continue
    if (passa(s, def.portao)) continue
    conferirNegada(s, nome, def, await rpc(page, nome, def.a?.(reais) ?? {}))
  }
  for (const area of [...AREAS, 'equipe', 'auditoria']) {
    if (AREAS.includes(area) ? passa(s, [area, 'R']) : passa(s, 'dono')) continue
    conferirNegada(s, `admin_registrar_acesso(${area})`, {}, await rpc(page, 'admin_registrar_acesso', { p_area: area, p_objeto_tipo: null, p_objeto_id: null }))
  }
  for (const c of POR_AREA) {
    if (c.portoes.every((p) => passa(s, p))) continue
    conferirNegada(s, `${c.nome}(${c.rotulo})`, {}, await rpc(page, c.nome, c.args()))
  }
  igual('as negativas não mudaram nada no banco', digital(), antes)

  // Sem portão próprio: contam só a própria situação.
  const sessao = await rpc(page, 'admin_sessao')
  const resumo = await rpc(page, 'admin_resumo')
  const vinculo = await rpc(page, 'admin_equipe_vincular')
  if (s.id === 'visitante') {
    igual('admin_sessao: negada (sem execute)', semExecute(sessao), negadaAoVisitante('admin_sessao'))
    igual('admin_resumo: nulo', resumo, { data: null })
    igual('admin_equipe_vincular: negada (sem execute)', semExecute(vinculo), negadaAoVisitante('admin_equipe_vincular'))
  } else {
    if (s.sessao === 'nula') igual('admin_sessao: nulo', sessao, { data: null })
    if (s.sessao === 'precisa_mfa') igual('admin_sessao: só pede a segunda etapa', sessao, { data: { precisa_mfa: true } })
    if (s.sessao === 'membro') {
      const letras = letrasDe(s)
      const esperado = Object.fromEntries(AREAS.map((a) => [a, { r: (letras[a] ?? '').includes('R'), w: (letras[a] ?? '').includes('W'), x: (letras[a] ?? '').includes('X') }]))
      const ordenar = (o) => Object.fromEntries(AREAS.map((a) => [a, o?.[a] && { r: o[a].r, w: o[a].w, x: o[a].x }]))
      igual('admin_sessao: as letras da fixture', ordenar(sessao.data?.permissoes), esperado)
      igual('admin_sessao: dono só quem é', sessao.data?.membro?.proprietario, Boolean(s.dono))
    }
    igual('admin_resumo: por pertencimento', resumo.data === null ? 'nulo' : resumo.data?.precisa_mfa, s.sessao === 'nula' ? 'nulo' : s.sessao === 'precisa_mfa')
    igual('admin_equipe_vincular: só diz se há vínculo', vinculo, { data: { vinculado: s.id !== 'cidadão' } })
  }
  igual('as chamadas abertas não mudaram nada no banco', digital(), antes)

  // Permitidas: passam do portão; as que escrevem levam um alvo que não existe e param na regra.
  for (const [nome, def] of Object.entries(RPCS)) {
    if ((!Array.isArray(def.portao) && def.portao !== 'dono') || !passa(s, def.portao)) continue
    const r = await rpc(page, nome, def.inofensivo ?? def.a?.(reais) ?? {})
    igual(`${nome}: passa do portão`, r.erro ?? 'ok', def.responde)
  }
  for (const c of POR_AREA) {
    if (!c.portoes.every((p) => passa(s, p))) continue
    igual(`${c.nome}(${c.rotulo}): passa do portão`, (await rpc(page, c.nome, c.args())).erro ?? 'ok', c.responde)
  }
  const permitidas = [...areasDe(s), ...(s.dono ? ['equipe', 'auditoria'] : [])]
  const consultas = () => Number(sqlDescartavel("select count(*) from app.admin_auditoria where acao = 'consulta'"))
  const c0 = consultas()
  for (const area of permitidas) igual(`admin_registrar_acesso(${area}): passa`, (await rpc(page, 'admin_registrar_acesso', { p_area: area, p_objeto_tipo: null, p_objeto_id: null })).erro ?? 'ok', 'ok')
  igual('cada acesso permitido deixou uma consulta', consultas() - c0, permitidas.length)
}

// ===== execução =====
// Com a hora real, o cron mexeria nas penalidades no meio da prova, e a impressão digital mudaria sozinha: o que ele faria
// (encerrar o que vence na próxima hora e a revisão única dos banimentos) é feito antes.
const CASOS = {
  criar() {
    criarCasosModeracao()
    sqlDescartavel(`begin; select set_config('app.agora_teste', (now() + interval '1 hour')::text, true); select app.encerrar_penalidades(); commit;
select app.revisar_banimentos();`)
  },
  apagar: CENARIO.apagar,
}
// so: o id das sessões e o nome das partes, para rodar só algumas; sem nada, todas.
const PARTES = { sessaoAberta, formularioAberto, semOMapa, relatoriosPorLetra, verComo, outrosCaminhos }
export async function e1(so = []) {
  const quer = (nome) => !so.length || so.includes(nome)
  await comBancoDeVolta(contador, CASOS, (o) => percorrer({ ...o, quer }))
  return { total: contador.total, falhas, porParte }
}
async function percorrer({ contas, aoAbrir, quer }) {
  em('preparo')
  // A tabela cobre todas as admin_* do catálogo: uma função nova sem linha aqui reprova.
  const catalogo = sqlDescartavel("select string_agg(distinct p.proname, ',' order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'admin\\_%'").split(',')
  igual('todas as admin_* do catálogo estão na prova', catalogo, Object.keys(RPCS).sort())
  igual('as 8 contas de teste existem', Object.keys(contas).sort(), [...CONTAS].sort())

  const previa = await subirPrevia()
  let navegador
  await comLimpeza(async () => {
    navegador = await abrirNavegador('chrome', [], { handleSIGINT: false })
    aoAbrir(navegador)
    const problemas = []
    const contexto = async (sessao, opcoes = {}) => {
      const ctx = await navegador.newContext({
        locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block',
        storageState: armazenamentoCom(previa.base, sessao), ...opcoes,
      })
      const page = await ctx.newPage()
      page.setDefaultTimeout(15000)
      page.on('pageerror', (e) => problemas.push(`${contador.parte}: ${e.message}`))
      page.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) problemas.push(`${contador.parte}: CSP`) })
      return { ctx, page }
    }

    for (const s of SESSOES.filter((x) => quer(x.id))) {
      em(s.id)
      const { ctx, page } = await contexto(s.conta ? await entrar(contas[s.conta], s.nivel) : null)
      await telasDaSessao(s, page, previa.base)
      await rpcsDaSessao(s, page)
      await ctx.close()
      console.log(`${s.id}: ${porParte[contador.parte]} conferências`)
    }

    for (const [nome, parte] of Object.entries(PARTES)) if (quer(nome)) await parte({ contas, contexto, base: previa.base })
    em('página')
    igual('sem erro de página nem violação de CSP', problemas, [])
  }, () => navegador?.close(), () => previa.parar())
}

const irPara = (page, hash) => page.evaluate((h) => { location.hash = h }, hash)
const semMembroNaTela = (v) => !v.menu.length && v.pessoa === null && v.h1 === 'Administração' && v.titulo === 'Administração · Juntos de Olho'

async function sessaoAberta({ contas, contexto, base }) {
  em('sessão aberta')
  const dono = await contexto(await entrar(contas.dono_teste))
  const membro = await contexto(await entrar(contas.moderacao_teste))
  const idMembro = sqlDescartavel("select id from app.admin_equipe where email = 'moderacao_teste@teste.local'")
  await abrir(membro.page, base, 'lista')
  await abrir(dono.page, base, 'administradores')
  const editar = async () => { await dono.page.locator(`[data-user="${idMembro}"]`).click(); await dono.page.locator('#tm-save').waitFor() }
  const alternar = async (texto) => {
    await editar()
    await dono.page.locator('#tm-toggle').click()
    await dono.page.locator('dialog[open]').getByRole('button', { name: `${texto} acesso` }).click()
    await dono.page.waitForFunction((t) => document.querySelector('#tm-toggle')?.textContent === t, texto === 'Desativar' ? 'Reativar' : 'Desativar')
  }
  const depoisDe = (estado) => membro.page.locator(`#work > .estado-${estado}`).waitFor()

  igual('antes: o membro lê a moderação', (await rpc(membro.page, 'admin_listar_em_analise')).erro ?? 'ok', 'ok')

  // 1. O dono tira a área Moderação pela tela; a sessão do membro continua aberta.
  await editar()
  await dono.page.locator('[data-area="moderacao"][data-perm="r"]').uncheck()
  await dono.page.locator('#tm-save').click()
  await dono.page.waitForFunction(() => document.querySelector('#toast').textContent === 'Cadastro atualizado')
  igual('sem a área: o serviço nega na chamada seguinte', (await rpc(membro.page, 'admin_listar_em_analise')).erro ?? 'PASSOU', 'sem_permissao')
  igual('sem a área: as outras continuam', (await rpc(membro.page, 'admin_distribuicao_emblemas')).erro ?? 'ok', 'ok')
  await irPara(membro.page, 'moderacao')
  await membro.page.waitForFunction((a) => document.querySelector('#toast').textContent === a, AVISO)
  let v = await lerTela(membro.page)
  igual('sem a área: a tela aberta sai dela e o menu a perde', [v.hash, v.menu], ['#geral', ['geral', 'mapa', 'lista', 'penalidades', 'comunidade']])

  // 2. O dono desativa o membro.
  await alternar('Desativar')
  igual('desativado: o serviço nega na chamada seguinte', (await rpc(membro.page, 'admin_distribuicao_emblemas')).erro ?? 'PASSOU', 'membro_inativo')
  await irPara(membro.page, 'comunidade')
  await depoisDe('desativado')
  v = await lerTela(membro.page)
  conferir('desativado: menu, nome e título do membro somem', semMembroNaTela(v), JSON.stringify(v))
  conferir('desativado: a tela diz a verdade', v.work.includes('Seu acesso à administração foi desativado.'), v.work)
  await irPara(membro.page, 'mapa')
  conferir('desativado: mudar o endereço não traz o painel de volta', semMembroNaTela(await lerTela(membro.page)))

  // 3. Reativa e devolve o perfil Moderação: a conta volta ao que a fixture diz.
  await alternar('Reativar')
  await dono.page.locator('[name=role]').selectOption('moderacao')
  await dono.page.locator('#tm-save').click()
  await dono.page.waitForFunction(() => document.querySelector('#toast').textContent === 'Cadastro atualizado')
  igual('reativado: o serviço volta a responder', (await rpc(membro.page, 'admin_listar_em_analise')).erro ?? 'ok', 'ok')
  igual('auditoria das mudanças da equipe', sqlDescartavel(`select string_agg(contexto->>'rotulo', ',' order by id) from (select * from app.admin_auditoria where acao = 'equipe' and objeto_id = ${lit(idMembro)} order by id desc limit 4) x`),
    'Cadastro atualizado,Acesso desativado,Acesso reativado,Cadastro atualizado')
  await dono.ctx.close()
  await membro.ctx.close()
  console.log(`${contador.parte}: ${porParte[contador.parte]} conferências`)
}

// O dono tira só a letra Alterar com o formulário já preenchido na tela do membro: o envio é recusado, a tela diz, nada é
// gravado, e quem só ficou com Ver continua vendo. As mesmas chamadas diretas, com alvos reais, também são negadas.
async function formularioAberto({ contas, contexto, base }) {
  em('formulário aberto')
  const dono = await contexto(await entrar(contas.dono_teste))
  await abrir(dono.page, base, 'administradores')
  const quem = { moderacao: 'moderacao_teste', penalidades: 'gestao_teste' }
  const idDe = (conta) => sqlDescartavel(`select id from app.admin_equipe where email = ${lit(conta + '@teste.local')}`)
  const letras = (conta) => sqlDescartavel(`select e.perfil || ' ' || string_agg(area || ler || alterar || exportar, ',' order by area) from app.admin_permissoes p join app.admin_equipe e on e.id = p.membro_id where e.id = '${idDe(conta)}' group by e.perfil`)
  const marcar = async (conta, area, marcado) => {
    await dono.page.locator(`[data-user="${idDe(conta)}"]`).click()
    await dono.page.locator('#tm-save').waitFor()
    // Tirar a letra muda o perfil para Personalizado; devolver é escolher o perfil outra vez, que traz a letra.
    if (marcado) await dono.page.locator('[name=role]').selectOption(FIXTURE.contas_teste[conta].perfil)
    else await dono.page.locator(`[data-area="${area}"][data-perm="w"]`).uncheck()
    const gravou = dono.page.waitForResponse((r) => r.url().endsWith('/rpc/admin_equipe_salvar') && r.request().method() === 'POST')
    await dono.page.locator('#tm-save').click()
    if (!(await gravou).ok()) throw new ErroCurto('admin_equipe_salvar recusou a mudança de permissão.')
  }
  const naFila = async (page, apelido) => { await abrir(page, base, 'moderacao'); await abrirDaFila(page, 'conta:' + idDaConta(apelido), apelido) }
  const recusada = async (page, area, rpcName, enviar) => {
    const antes = letras(quem[area])
    await marcar(quem[area], area, false)
    try {
      const d = digital()
      const veio = page.waitForResponse((r) => r.url().endsWith('/rpc/' + rpcName))
      await enviar()
      igual(`${rpcName}: o envio da tela é recusado`, [(await veio).ok(), (await (await veio).json()).message], [false, 'sem_permissao'])
      await page.waitForFunction(() => document.querySelector('#toast').textContent === 'Seu acesso mudou, e esta ação foi recusada. O painel foi atualizado.')
      igual(`${rpcName}: nenhum diálogo aberto`, await page.locator('dialog[open]').count(), 0)
      await page.waitForFunction(() => !document.querySelector('dialog, textarea')) // sai da página no evento close, logo depois
      conferir(`${rpcName}: a ficha e o motivo saem da página`, true)
      const reais = alvosReais()
      for (const [nome, def] of Object.entries(RPCS)) {
        if (Array.isArray(def.portao) && def.portao[0] === area) igual(`${nome}: ${def.portao[1] === 'W' ? 'negada' : 'segue'} sem Alterar`, (await rpc(page, nome, (def.portao[1] === 'W' ? def.a : def.inofensivo ? () => def.inofensivo : def.a)?.(reais) ?? {})).erro ?? 'ok', def.portao[1] === 'W' ? 'sem_permissao' : def.responde)
      }
      igual(`${rpcName}: nada foi gravado`, { ...JSON.parse(digital()), auditoria: 0 }, { ...JSON.parse(d), auditoria: 0 })
      await abrir(page, base, area)
      await page.locator(area === 'moderacao' ? '.qtable tbody tr' : '.penalties tbody tr').first().waitFor()
      if (area === 'penalidades') igual('#penalidades: sem Reverter', await page.locator('.penalties .btn', { hasText: 'Reverter' }).count(), 0)
      else {
        await page.locator('.qtable .btn').first().click()
        await page.locator('#sheet .casebody:not([aria-busy]) .signal').first().waitFor()
        igual('#moderacao: sem decidir', await page.locator('#review-box .decide').count(), 0)
      }
    } finally { await marcar(quem[area], area, true) }
    igual(`${quem[area]}: o perfil e as permissões voltaram`, letras(quem[area]), antes)
  }

  const m = await contexto(await entrar(contas.moderacao_teste))
  await naFila(m.page, 'mao_dupla')
  await m.page.locator('#review-box [data-escolha=manter]').click()
  await m.page.locator('#decision textarea').fill('Motivo escrito antes da mudança.')
  await recusada(m.page, 'moderacao', 'admin_decidir_conta', () => m.page.locator('#decision [type=submit]:not([aria-disabled])').click())
  await m.ctx.close()

  const g = await contexto(await entrar(contas.gestao_teste))
  await naFila(g.page, 'mao_dupla')
  await g.page.locator('.pause-user').click()
  await g.page.locator('#decision textarea').fill('Motivo escrito antes da mudança.')
  await g.page.locator('#decision [type=submit]:not([aria-disabled])').click()
  await recusada(g.page, 'penalidades', 'admin_penalidade_aplicar', () => g.page.locator('#decision [type=submit]:not([aria-disabled])', { hasText: 'Confirmar' }).click())
  await abrir(g.page, base, 'penalidades')
  await g.page.locator('.penalties .btn', { hasText: 'Reverter' }).first().click()
  await g.page.locator('#revoke-form textarea').fill('Motivo escrito antes da mudança.')
  await recusada(g.page, 'penalidades', 'admin_penalidade_reverter', () => g.page.locator('#revoke-form [type=submit]:not([aria-disabled])').click())
  // A devolução aos moradores, pela ficha da ocorrência.
  await abrir(g.page, base, 'lista?protocolo=' + sqlDescartavel(`select protocolo from public.problemas where id = '${alvosReais().devolver}'`))
  await g.page.locator('#devolucao .btn', { hasText: 'Devolver aos moradores' }).click()
  await g.page.locator('#devolucao form textarea').fill('Motivo escrito antes da mudança.')
  await g.page.locator('#devolucao form [type=submit]:not([aria-disabled])').click()
  await recusada(g.page, 'penalidades', 'admin_devolver_banimento', () => g.page.locator('#devolucao form [type=submit]:not([aria-disabled])', { hasText: 'Confirmar' }).click())
  await g.ctx.close()
  await dono.ctx.close()
  console.log(`${contador.parte}: ${porParte[contador.parte]} conferências`)
}

// Nenhuma chave de coordenada em lugar nenhum da resposta, salvo o centro do bairro (bolha agregada, público).
const chavesDePonto = (v, caminho = '') => {
  if (v === null || typeof v !== 'object') return []
  return Object.entries(v).flatMap(([k, x]) => (k === 'centro' ? []
    : [...(/^(lat|lng|lon|latitude|longitude|ponto|geom|geometry|coordinates)$/i.test(k) ? [`${caminho}.${k}`] : []), ...chavesDePonto(x, `${caminho}.${k}`)]))
}

// personalizado_teste tem Visão geral e Lista, sem o Mapa. O dono libera a exportação da Visão geral.
async function semOMapa({ contas, contexto, base }) {
  em('sem o Mapa')
  const dono = await contexto(await entrar(contas.dono_teste))
  const id = sqlDescartavel("select id from app.admin_equipe where email = 'personalizado_teste@teste.local'")
  const permissoes = () => sqlDescartavel(`select string_agg(area || ler || alterar || exportar, ',' order by area) from app.admin_permissoes where membro_id = '${id}'`)
  const antes = permissoes()
  const marcarExportar = async (marcado) => {
    await dono.page.locator(`[data-user="${id}"]`).click()
    await dono.page.locator('#tm-save').waitFor()
    await dono.page.locator('[data-area="geral"][data-perm="x"]').setChecked(marcado)
    // A resposta do serviço, não o aviso: o da gravação anterior pode ainda estar na tela.
    const gravou = dono.page.waitForResponse((r) => r.url().endsWith('/rpc/admin_equipe_salvar') && r.request().method() === 'POST')
    await dono.page.locator('#tm-save').click()
    if (!(await gravou).ok()) throw new ErroCurto('admin_equipe_salvar recusou a mudança de permissão.')
    await dono.page.waitForFunction(() => document.querySelector('#toast').textContent === 'Cadastro atualizado')
  }
  await abrir(dono.page, base, 'administradores')
  await marcarExportar(true)
  try {
    const membro = await contexto(await entrar(contas.personalizado_teste))
    const respostas = []
    membro.page.on('response', (r) => {
      const nome = /\/rpc\/(\w+)$/.exec(new URL(r.url()).pathname)?.[1]
      if (nome && r.request().method() === 'POST') respostas.push(r.json().catch(() => null).then((corpo) => ({ nome, corpo })))
    })
    await abrir(membro.page, base, 'geral')
    const total = await totalDaTela(membro.page, 'geral')
    const csv = await baixarPelaTela(membro.page, { tipo: 'all', formato: 'csv' })
    const json = await baixarPelaTela(membro.page, { tipo: 'all', formato: 'json' })
    const [cabecalho, ...linhas] = lerCSV(csv.bytes)
    const dados = JSON.parse(json.bytes.toString('utf8')).dados
    igual('CSV: colunas sem latitude nem longitude', cabecalho, ['Protocolo', 'Registro', 'Categoria', 'Bairro', 'Situação', 'Data de resolução', 'Dias até a resolução', 'Em análise'])
    igual('JSON: as mesmas colunas', Object.keys(dados[0]), cabecalho)
    igual('os arquivos trazem o recorte inteiro', [linhas.length, dados.length], [total, total])
    conferir('nenhum texto com cara de coordenada nos arquivos', !/-2[23][.,]\d{3,}|-4[67][.,]\d{3,}/.test(csv.bytes.toString('utf8') + json.bytes.toString('utf8')))
    const lidas = await Promise.all(respostas)
    const nomes = new Set(lidas.map((r) => r.nome))
    igual('a página leu a exportação e o minimapa', ['admin_exportar', 'admin_mapa_bairros', 'admin_painel_ultimas'].filter((n) => !nomes.has(n)), [])
    igual('a página não pede pontos, contornos nem matriz', ['admin_mapa_pontos', 'admin_bairros_contornos', 'admin_matriz_bairro_categoria'].filter((n) => nomes.has(n)), [])
    igual('nenhuma resposta do serviço traz ponto', lidas.flatMap((r) => chavesDePonto(r.corpo, r.nome)).slice(0, 5), [])
    igual('os pontos do mapa: negados', (await rpc(membro.page, 'admin_mapa_pontos', { p_filtros: {} })).erro ?? 'PASSOU', 'sem_permissao')
    igual('exportar pelo Mapa: negado', (await rpc(membro.page, 'admin_exportacao_registrar', { p_operacao: randomUUID(), p_area: 'mapa', p_tipo: 'all', p_formato: 'csv', p_filtros: {}, p_fase: 'solicitada', p_linhas: null })).erro ?? 'PASSOU', 'sem_permissao')
    // A mesma busca acha o ponto em quem vê o Mapa: a prova acima não passa por olhar para o lugar errado.
    const comMapa = await rpc(dono.page, 'admin_mapa_pontos', { p_filtros: {} })
    conferir('controle: com o Mapa, a resposta traz ponto', chavesDePonto(comMapa.data).length > 0)
    await marcarExportar(false)
    igual('sem a letra outra vez: o serviço nega na chamada seguinte', (await rpc(membro.page, 'admin_exportacao_registrar', { p_operacao: randomUUID(), p_area: 'geral', p_tipo: 'd', p_formato: 'csv', p_filtros: {}, p_fase: 'solicitada', p_linhas: null })).erro ?? 'PASSOU', 'sem_permissao')
    await membro.ctx.close()
  } finally {
    if (permissoes() !== antes) await marcarExportar(false)
  }
  igual('as permissões voltaram ao que a fixture diz', permissoes(), antes)
  await dono.ctx.close()
  console.log(`${contador.parte}: ${porParte[contador.parte]} conferências`)
}

// Os Relatórios de quem tem menos letras: sem o Mapa nenhum ponto chega nem sai; sem a Lista o Excel vai sem as ocorrências; sem
// Exportar fica só a prévia. As letras de personalizado_teste mudam direto no banco e voltam no fim.
async function relatoriosPorLetra({ contas, contexto, base }) {
  em('relatórios por letra')
  const dele = "membro_id = (select id from app.admin_equipe where email = 'personalizado_teste@teste.local')"
  const permissoes = () => sqlDescartavel(`select json_agg(p order by area) from app.admin_permissoes p where ${dele}`)
  const antes = permissoes()
  const membro = await contexto(await entrar(contas.personalizado_teste))
  const { page } = membro
  const respostas = []
  page.on('response', (r) => {
    const nome = /\/rpc\/(\w+)$/.exec(new URL(r.url()).pathname)?.[1]
    if (nome && r.request().method() === 'POST') respostas.push(r.json().catch(() => null).then((corpo) => ({ nome, corpo })))
  })
  try {
    await abrir(page, base, 'relatorios')
    await previaPronta(page)
    const comLista = await lerXLSX((await baixarRelatorio(page, 'xlsx')).bytes)
    igual('sem o Mapa: a planilha de ocorrências vai sem coordenada', comLista['Ocorrências'].linhas[0], ['Protocolo', 'Data', 'Horário', 'Bairro', 'Categoria', 'Situação', 'Dias até conserto'])
    conferir('sem o Mapa: a tabela de bairros no lugar dele', Boolean(comLista.Bairros))
    const lidas = await Promise.all(respostas)
    igual('sem o Mapa: nenhum contorno pedido e nenhum ponto nas respostas', [lidas.some((r) => r.nome === 'admin_bairros_contornos'), lidas.flatMap((r) => chavesDePonto(r.corpo, r.nome)), lidas.filter((r) => r.corpo?.mapa).length], [false, [], 0])

    // O dono tira o Mapa com a tela aberta, num modelo que tem o mapa e não tem os bairros: a tabela entra no lugar, com as linhas.
    sqlDescartavel(`insert into app.admin_permissoes (membro_id, area, ler, alterar, exportar) select membro_id, 'mapa', true, false, false from app.admin_permissoes where ${dele} limit 1`)
    await abrir(page, base, 'relatorios')
    await page.locator('#r-model').selectOption({ label: 'Acompanhamento de consertos' })
    await previaPronta(page)
    igual('com o Mapa: o tipo de mapa se escolhe, e nenhuma frase', [await page.locator('#r-map').isVisible(), await page.getByText('a tabela de bairros entra no lugar dele').count()], [true, 0])
    sqlDescartavel(`delete from app.admin_permissoes where ${dele} and area = 'mapa'`)
    for (const [quando, mudar] of [['ao baixar', null], ['na prévia seguinte', () => page.locator('#r-status').selectOption('resolvido')]]) {
      await mudar?.()
      if (mudar) await previaPronta(page)
      const x = await lerXLSX((await baixarRelatorio(page, 'xlsx')).bytes)
      const bairros = x.Bairros ? dadosDe(x.Bairros) : []
      const total = Object.fromEntries(dadosDe(x.Resumo)).Registros
      igual(`Mapa retirado no meio, ${quando}: a tabela de bairros tem linhas e soma o total`, [bairros.length > 1, bairros.reduce((n, l) => n + l[1], 0)], [true, total])
      igual(`Mapa retirado no meio, ${quando}: as ocorrências vão sem coordenada, e a tela diz`, [x['Ocorrências'].linhas[0].includes('Latitude'), await page.getByText('a tabela de bairros entra no lugar dele').isVisible(), await page.locator('#r-map').isVisible()], [false, true, false])
    }

    sqlDescartavel(`delete from app.admin_permissoes where ${dele} and area in ('lista', 'moderacao')`)
    await abrir(page, base, 'relatorios')
    await previaPronta(page)
    igual('sem a Lista: a tela diz que o Excel vai sem as ocorrências', await page.getByText('o Excel sai sem a planilha com a lista delas').count(), 1)
    igual('sem a Lista: as planilhas', Object.keys(await lerXLSX((await baixarRelatorio(page, 'xlsx')).bytes)).filter((n) => !n.startsWith('Página')), ['Resumo', 'Indicadores', 'Bairros', 'Categorias', 'Evolução'])

    sqlDescartavel(`update app.admin_permissoes set exportar = false where ${dele} and area = 'relatorios'`)
    await abrir(page, base, 'relatorios')
    await previaPronta(page)
    igual('sem Exportar: a prévia, sem os botões', await page.locator('#make-pdf, #make-xlsx').count(), 0)
    igual('sem Exportar: negado no serviço', (await rpc(page, 'admin_exportacao_registrar', { p_operacao: randomUUID(), p_area: 'relatorios', p_tipo: 'relatorio', p_formato: 'pdf', p_filtros: {}, p_fase: 'solicitada', p_linhas: null })).erro ?? 'PASSOU', 'sem_permissao')
  } finally {
    sqlDescartavel(`begin; delete from app.admin_permissoes where ${dele}; insert into app.admin_permissoes select * from json_populate_recordset(null::app.admin_permissoes, ${lit(antes)}); commit;`)
  }
  igual('as permissões voltaram ao que a fixture diz', permissoes(), antes)
  await membro.ctx.close()
  console.log(`${contador.parte}: ${porParte[contador.parte]} conferências`)
}

// O dono testa as permissões do rascunho. O esperado sai da fixture, sem a Comunidade, que o rascunho tira.
async function verComo({ contas, contexto, base }) {
  em('ver como')
  const NOME = 'Rascunho de Prova'
  const MENU = menuDe({ estado: 'pronto', conta: 'moderacao_teste' }).filter((a) => a !== 'comunidade')
  const dono = await contexto(await entrar(contas.dono_teste))
  const { page } = dono
  const idDe = (conta) => sqlDescartavel(`select id from app.admin_equipe where email = ${lit(conta + '@teste.local')}`)
  const id = idDe('moderacao_teste')
  const chamadas = []
  page.on('request', (r) => { const nome = /\/rpc\/(\w+)$/.exec(new URL(r.url()).pathname)?.[1]; if (nome && r.method() === 'POST') chamadas.push(nome) })
  // Tudo que a prova vigia, menos a auditoria: as leituras do servidor entram nela, em nome do dono.
  const semAuditoria = () => { const { auditoria: _, ...resto } = JSON.parse(digital()); return resto }
  const daPessoa = () => Number(sqlDescartavel(`select count(*) from app.admin_auditoria where ator in (select unnest(array[id, usuario_id]) from app.admin_equipe where id = ${lit(id)})`))
  const faixa = () => page.evaluate(() => document.querySelector('.tm-preview')?.textContent ?? null)
  const naFaixa = `Prévia de ${NOME}Alterações não serão salvasSair da prévia ×`
  const avisou = (t) => page.waitForFunction((x) => document.querySelector('#toast').textContent === x, t)
  const rascunho = () => page.evaluate(() => ({
    nome: document.querySelector('[name=person]').value, perfil: document.querySelector('[name=role]').value, salvar: !document.querySelector('#tm-save').disabled,
    comunidade: document.querySelector('[data-area=comunidade][data-perm=r]').checked, busca: document.querySelector('.tm-search input').value,
    escolhido: document.querySelector('#tm-list [aria-pressed=true]')?.dataset.user, foco: document.activeElement?.id,
  }))
  const preparar = async () => {
    await page.locator('.tm-search input').fill('moderação')
    await page.locator(`[data-user="${id}"]`).click()
    await page.locator('[name=person]').fill(NOME)
    await page.locator('[data-area="comunidade"][data-perm="r"]').uncheck()
  }
  const entrarNaPrevia = async () => { await page.locator('#tm-preview').click(); await page.locator('.tm-preview').waitFor(); await assentar(page) }

  await abrir(page, base, 'administradores')
  await preparar()
  const antes = semAuditoria()
  const delaAntes = daPessoa()
  chamadas.length = 0
  await entrarNaPrevia()
  let v = await lerTela(page)
  igual('abre na primeira área, com o menu da pessoa e sem Administradores', [v.hash, v.ativo, v.menu], ['#geral', 'geral', MENU])
  igual('a faixa e a pessoa do menu são as do rascunho', [await faixa(), v.pessoa], [naFaixa, 'Rascunho'])
  for (const tela of MENU) {
    await page.locator(`aside nav a[href="#${tela}"]`).click()
    await assentar(page)
    await page.waitForFunction(() => !document.querySelector('#work [aria-busy=true]'))
    v = await lerTela(page)
    igual(`${tela}: abre com os dados, sem erro`, [v.hash.split('?')[0], v.h1, v.estado, await page.locator('#work .estado-erro').count()], ['#' + tela, TITULOS[tela], null, 0])
  }

  // O endereço direto e o Voltar.
  for (const tela of ['administradores', 'historico', 'comunidade', 'estatisticas', 'configuracoes']) {
    await irPara(page, tela)
    await page.waitForFunction(() => location.hash === '#geral')
    await avisou(AVISO)
    v = await lerTela(page)
    igual(`endereço direto de ${tela}: a primeira área dela, ainda na prévia`, [v.h1, v.equipe, await page.locator('.au-item').count(), await faixa()], [TITULOS.geral, false, 0, naFaixa])
    await page.waitForFunction(() => document.querySelector('#toast').textContent === '')
  }
  for (let i = 0; i < 4; i++) await page.evaluate(() => history.back())
  await assentar(page)
  igual('Voltar não sai da prévia nem mostra a equipe', [await faixa(), (await lerTela(page)).equipe], [naFaixa, false])
  await page.locator('#theme').click()
  igual('trocar o tema não sai da prévia', [await faixa(), await page.evaluate(() => document.body.classList.contains('dark'))], [naFaixa, true])
  await page.locator('#theme').click()

  // O que não age diz por quê.
  await irPara(page, 'lista')
  await totalDaTela(page, 'lista')
  const marcas = [await page.locator('.cases .mark').count()]
  await page.locator('.opencase').first().click()
  await page.locator('#sheet .casebody:not([aria-busy])').waitFor()
  igual('sem saber o que a pessoa acompanha, nem a lista nem a ficha têm o marcador', [...marcas, await page.locator('#sheet .mark').count()], [0, 0])
  await page.locator('#sheet [data-pane="Notas"]').click()
  await page.locator('#draft textarea').fill('Nota que a prévia não grava')
  await page.locator('#draft button').click()
  await page.locator('#sheet .ficha-aviso:not([hidden])').waitFor()
  conferir('salvar uma nota: "A prévia não salva alterações."', (await page.locator('#sheet .ficha-aviso').textContent()).includes('A prévia não salva alterações.'), await page.locator('#sheet .ficha-aviso').textContent())
  await page.locator('#dismiss').click()
  await page.locator('#sheet').waitFor({ state: 'detached' })
  igual('nada foi escrito, e nada ficou em nome da pessoa', [semAuditoria(), daPessoa()], [antes, delaAntes])
  igual('nenhuma chamada de escrita, de visita, de exportação ou de equipe saiu', [...new Set(chamadas)].filter((n) => /registrar|nota|acompanhar|salvar|equipe|auditoria|decidir|aplicar|exportar/.test(n)), [])

  // Sair: o rascunho inteiro.
  await page.locator('.tm-preview button').click()
  await page.locator('#tm-save').waitFor()
  igual('sair devolve o rascunho, a busca, a escolha e o foco', await rascunho(), { nome: NOME, perfil: 'personalizado', salvar: true, comunidade: false, busca: 'moderação', escolhido: id, foco: 'tm-preview' })
  v = await lerTela(page)
  igual('e o painel do dono', [await faixa(), v.hash, v.menu], [null, '#administradores', menuDe({ estado: 'pronto', dono: true })])

  // Exportar: o rascunho com a letra, na prévia, não gera arquivo.
  await page.locator('[name=role]').selectOption('gestao')
  await entrarNaPrevia()
  await totalDaTela(page, 'geral')
  await page.locator('#export').click()
  await avisou('A prévia não gera arquivos.')
  igual('exportar: diz que a prévia não gera arquivos, sem abrir o diálogo', await page.locator('dialog[open]').count(), 0)

  // Recarregar sai da prévia, e o que não foi salvo se perde, como em qualquer recarga.
  await page.reload()
  await assentar(page)
  v = await lerTela(page)
  igual('recarregar: o painel do dono, sem a faixa', [await faixa(), v.menu], [null, menuDe({ estado: 'pronto', dono: true })])

  // Sem área nenhuma, não há o que testar.
  await irPara(page, 'administradores')
  await page.locator(`[data-user="${id}"]`).click()
  for (const c of await page.locator('#tm-table input:checked').evaluateAll((l) => l.map((x) => x.dataset.area))) {
    const caixa = page.locator(`#tm-table [data-area="${c}"][data-perm="r"]`)
    if (await caixa.isChecked()) await caixa.uncheck()
  }
  await page.locator('#tm-preview').click()
  igual('sem nenhuma área, o erro no editor', [await page.locator('#tm-error').textContent(), await faixa()], ['Selecione pelo menos uma área para testar.', null])

  // Outra conta entra, ou a pessoa sai, durante a prévia: nada dela fica.
  await page.reload()
  await page.locator('#tm-list button').first().waitFor()
  await preparar()
  await entrarNaPrevia()
  await rpc(page, 'admin_sessao')
  chamadas.length = 0
  await trocarConta(page, await entrar(contas.consulta_teste))
  await page.waitForFunction(() => document.querySelector('.person-nome')?.textContent.startsWith('Consulta'))
  await assentar(page)
  v = await lerTela(page)
  igual('outra conta durante a prévia: o painel dela, sem a faixa', [await faixa(), v.menu], [null, menuDe({ estado: 'pronto', conta: 'consulta_teste' })])
  conferir('e a guarda saiu junto: a visita dela é gravada', chamadas.includes('admin_registrar_acesso'))
  await trocarConta(page, await entrar(contas.dono_teste))
  await page.waitForFunction(() => document.querySelector('.person-nome')?.textContent.startsWith('Dono'))
  await irPara(page, 'administradores')
  await page.locator('#tm-list button').first().waitFor()
  conferir('o rascunho do dono não volta depois da troca', (await page.locator('[name=person]').inputValue()) !== NOME)
  await preparar()
  await entrarNaPrevia()
  await page.locator('#sair').click()
  await page.locator('#work > .estado-visitante').waitFor()
  igual('sair da conta na prévia: nem faixa, nem menu, nem nome', [await faixa(), semMembroNaTela(await lerTela(page))], [null, true])
  igual('no fim, a equipe e as permissões como antes', [semAuditoria().equipe, semAuditoria().permissoes], [antes.equipe, antes.permissoes])
  await dono.ctx.close()
  console.log(`${contador.parte}: ${porParte[contador.parte]} conferências`)
}

async function outrosCaminhos({ contas, contexto, base }) {
  em('segunda etapa')
  const etapa = await contexto(await entrar(contas.gestao_teste, 'aal1'))
  await abrir(etapa.page, base, 'mapa')
  await etapa.page.fill('#mfa-codigo', codigoDe(contas.gestao_teste))
  await etapa.page.locator('.mfa-form button').click()
  await etapa.page.locator('aside nav a.active').waitFor()
  let v = await lerTela(etapa.page)
  igual('o código certo abre a tela pedida', [v.hash, v.h1, v.menu], ['#mapa', TITULOS.mapa, AREAS])
  await etapa.ctx.close()

  // A outra conta entra nesta mesma página, com admin_sessao preso: nada da conta anterior pode sobrar.
  em('troca de conta')
  const troca = await contexto(await entrar(contas.dono_teste))
  await abrir(troca.page, base, 'administradores')
  await troca.page.locator('#tm-list [data-user]').first().waitFor()
  await rpc(troca.page, 'admin_sessao')
  const outra = await entrar(contas.cidadao_teste, 'aal1')
  let soltar
  const preso = new Promise((ok) => { soltar = ok })
  let pedido
  const pediu = new Promise((ok) => { pedido = ok })
  await troca.page.route('**/rest/v1/rpc/admin_sessao', async (rota) => { pedido(); await preso; await rota.continue() })
  await troca.page.evaluate(({ access_token, refresh_token }) => { window.__clienteDaPagina.auth.setSession({ access_token, refresh_token }) }, outra)
  await pediu
  v = await lerTela(troca.page)
  conferir('menu, nome e título somem antes da resposta do servidor', semMembroNaTela(v) && !v.equipe, JSON.stringify(v))
  soltar()
  await troca.page.locator('#work > .estado-cidadao').waitFor()
  conferir('a conta nova vê só o que é dela', semMembroNaTela(await lerTela(troca.page)))
  await troca.ctx.close()

  // Outra conta com painel na mesma aba: o Voltar não traz os filtros que a anterior deixou no endereço.
  em('troca de conta')
  const volta = await contexto(await entrar(contas.dono_teste))
  await abrir(volta.page, base, 'geral?bairro=9001&categoria=buraco')
  await totalDaTela(volta.page, 'geral')
  await irPara(volta.page, 'mapa?categoria=arvore')
  await totalDaTela(volta.page, 'mapa')
  await rpc(volta.page, 'admin_sessao')
  const seguinte = await entrar(contas.consulta_teste)
  await volta.page.evaluate(({ access_token, refresh_token }) => window.__clienteDaPagina.auth.setSession({ access_token, refresh_token }).then(() => {}), seguinte)
  const nomeSeguinte = sqlDescartavel("select nome from app.admin_equipe where email = 'consulta_teste@teste.local'")
  await volta.page.waitForFunction((n) => document.querySelector('.person-nome').textContent === n, nomeSeguinte)
  await volta.page.goBack()
  await volta.page.waitForFunction(() => location.hash.startsWith('#geral'))
  igual('Voltar depois da troca: tela sem os filtros da conta anterior', [await totalDaTela(volta.page, 'geral'), await volta.page.evaluate(() => location.hash)], [totalPadrao(), '#geral'])
  await volta.ctx.close()

  // Um token que o servidor não aceita (assinatura trocada) leva ao login do app.
  em('sessão expirada')
  const boa = await entrar(contas.consulta_teste)
  const [cab, corpo] = boa.access_token.split('.')
  const velha = await contexto({ ...boa, access_token: `${cab}.${corpo}.${'A'.repeat(43)}` })
  await abrir(velha.page, base, 'geral')
  await velha.page.locator('#work > .estado-sessao_expirada').waitFor()
  conferir('a tela diz que a sessão expirou, sem painel', semMembroNaTela(await lerTela(velha.page)))
  await velha.page.locator('#work > .estado a').click()
  await velha.page.locator('input[type=email]').first().waitFor()
  igual('"Entrar" chega ao login do app', await velha.page.evaluate(() => location.hash), '#/entrar')
  await velha.ctx.close()

  em('endereço do painel')
  const nomeDaGestao = sqlDescartavel("select nome from app.admin_equipe where email = 'gestao_teste@teste.local'")
  const comSessao = await contexto(await entrar(contas.gestao_teste))
  for (const hash of ['#/admin', '#/admin?antigo']) {
    await comSessao.page.goto(base + hash)
    await comSessao.page.waitForURL('**/admin.html#geral')
    await comSessao.page.locator('nav .active').waitFor()
    igual(`${hash} leva ao painel, com a mesma sessão`, await comSessao.page.locator('.person-nome').textContent(), nomeDaGestao)
  }
  await comSessao.page.goto(`${base}admin.html#configuracoes`)
  await comSessao.page.locator('#cfg-questions summary').click()
  await comSessao.page.locator('#cfg-questions .cfg-diff').first().waitFor()
  igual('nas Configurações não há link para a tela anterior', await comSessao.page.locator('a[href*="antigo"], a[href*="#/admin"]').count(), 0)
  await comSessao.page.goto(`${base}#/eu`)
  await comSessao.page.locator('#ajustesEu > summary').click()
  await comSessao.page.locator('#admin:not([hidden])').click()
  await comSessao.page.waitForURL('**/admin.html#geral')
  await comSessao.page.locator('nav .active').waitFor()
  igual('o botão da página Eu leva ao painel', await comSessao.page.locator('.person-nome').textContent(), nomeDaGestao)
  await comSessao.ctx.close()

  // O app guardado no aparelho, com o service worker de verdade. Só a busca do worker novo é trocada: falha, e depois não termina.
  const guardado = await contexto(await entrar(contas.gestao_teste), { serviceWorkers: 'allow' })
  const { page } = guardado
  const FALHOU = 'Não foi possível abrir a administração. Confira a conexão e tente de novo.'
  const DE_NOVO = 'Não foi possível abrir a administração. Se a conexão está boa, use uma janela anônima ou outro navegador.'
  const naTela = async () => [await page.locator('#tela [role=alert]').textContent(), await page.getByRole('button', { name: 'Tentar de novo' }).count(), new URL(page.url()).hash]
  await page.goto(`${base}#/sobre`)
  await page.evaluate(async () => { await navigator.serviceWorker.ready; if (!navigator.serviceWorker.controller) await new Promise((ok) => navigator.serviceWorker.addEventListener('controllerchange', ok, { once: true })) })
  let cargas = 0
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) cargas++ })
  await page.evaluate(() => {
    const proto = ServiceWorkerRegistration.prototype
    window.atualizarDeVerdade = proto.update
    proto.update = () => Promise.reject(new TypeError('sem rede'))
    location.hash = '#/admin'
  })
  await page.locator('#tela [role=alert]').waitFor()
  igual('a atualização falha: aviso e botão, não tela em branco', await naTela(), [FALHOU, 1, '#/admin'])
  await page.evaluate(() => { ServiceWorkerRegistration.prototype.update = () => new Promise(() => {}) })
  await page.getByRole('button', { name: 'Tentar de novo' }).click()
  await page.getByText('Abrindo a administração…').waitFor()
  await page.locator('#tela [role=alert]').waitFor()
  igual('o worker novo não assume em 8 s: o aviso volta, e diz por onde abrir', await naTela(), [DE_NOVO, 1, '#/admin'])
  const antes = cargas
  await page.waitForTimeout(3000)
  igual('e a página não recarrega nem navega sozinha', cargas, antes)
  await page.evaluate(() => { ServiceWorkerRegistration.prototype.update = window.atualizarDeVerdade })
  await page.getByRole('button', { name: 'Tentar de novo' }).click()
  await page.waitForURL('**/admin.html#geral')
  await page.locator('nav .active').waitFor()
  igual('"Tentar de novo" abre o painel, com a mesma sessão', await page.locator('.person-nome').textContent(), nomeDaGestao)
  await guardado.ctx.close()

  const visita = await contexto(null)
  await visita.page.goto(`${base}#/admin`)
  await visita.page.waitForURL('**/admin.html') // sem sessão nenhuma área é escolhida: o endereço fica sem #
  await visita.page.locator('#work > .estado-visitante a').click()
  await visita.page.locator('input[type=email]').first().waitFor()
  igual('#/admin sem sessão: a entrada, e dela ao login do app', new URL(visita.page.url()).hash, '#/entrar')
  await visita.ctx.close()
}

if (ehPrincipal(import.meta.url)) {
  rodar(async () => {
    const so = process.argv.slice(2)
    const nomes = [...SESSOES.map((s) => s.id), ...Object.keys(PARTES)]
    if (so.some((p) => !nomes.includes(p))) throw new ErroCurto(`Partes: ${nomes.join(', ')}`)
    const r = await e1(so)
    console.log(`E1: ${r.total} conferências, ${r.falhas.length} falhas. ${JSON.stringify(r.porParte)}`)
    if (r.falhas.length) throw new ErroCurto('E1 reprovou.')
  })
}
