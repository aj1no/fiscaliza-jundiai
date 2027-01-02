// Os 13 emblemas (especialidades). Nomes, ações e unidades vêm da referência final (18/12): a tabela do MD
// e conta/regras.js. Quem calcula os níveis é o servidor (meus_emblemas, perfil_publico.emblemas); aqui só há
// o texto e o caminho das artes. `categoria` é o id da categoria de relato que alimenta o emblema (ou null).
export const SELOS = {
  cacador_buracos: {
    nome: 'Caçador de buracos', descricao: 'Relatou vários buracos que viraram problemas publicados.',
    acao: 'Registre buracos diferentes que sejam publicados no mapa.',
    unidade: ['buraco', 'buracos'], categoria: 'buraco', unica: false, bairro: false,
  },
  olho_no_mato: {
    nome: 'Olho no mato', descricao: 'Relatou vários casos de mato alto que viraram problemas publicados.',
    acao: 'Identifique locais diferentes com mato alto. Só contam os casos publicados.',
    unidade: ['caso', 'casos'], categoria: 'mato_alto', unica: false, bairro: false,
  },
  luz_na_rua: {
    nome: 'Luz na rua', descricao: 'Identifique pontos de iluminação pública com defeito. Cada problema publicado conta uma vez.',
    acao: 'Identifique pontos de iluminação pública com defeito. Cada problema publicado conta uma vez.',
    unidade: ['caso', 'casos'], categoria: 'iluminacao', unica: false, bairro: false,
  },
  primeiro_relato: {
    nome: 'Primeiro relato', descricao: 'Você ganha este emblema uma única vez, quando seu primeiro relato é publicado.',
    acao: 'Você ganha este emblema uma única vez, quando seu primeiro relato é publicado.',
    unidade: ['relato', 'relatos'], categoria: null, unica: true, bairro: false,
  },
  rua_limpa: {
    nome: 'Rua limpa', descricao: 'Relate acúmulos de lixo ou entulho em locais diferentes. Só contam os casos publicados.',
    acao: 'Relate acúmulos de lixo ou entulho em locais diferentes. Só contam os casos publicados.',
    unidade: ['caso', 'casos'], categoria: 'lixo_entulho', unica: false, bairro: false,
  },
  passo_seguro: {
    nome: 'Passo seguro', descricao: 'Registre trechos de calçada danificada que atrapalham a passagem. Cada caso publicado conta uma vez.',
    acao: 'Registre trechos de calçada danificada que atrapalham a passagem. Cada caso publicado conta uma vez.',
    unidade: ['caso', 'casos'], categoria: 'calcada', unica: false, bairro: false,
  },
  fiscal_do_bairro: {
    nome: 'Fiscal do bairro', descricao: 'Relatou vários problemas publicados no mesmo bairro.',
    acao: 'Relate problemas de diferentes categorias em um mesmo bairro. Cada bairro tem sua própria contagem.',
    unidade: ['relato', 'relatos'], categoria: null, unica: false, bairro: true,
  },
  olho_na_agua: {
    nome: 'De olho na água', descricao: 'Identifique vazamentos de água ou esgoto. Só contam os casos publicados e distintos.',
    acao: 'Identifique vazamentos de água ou esgoto. Só contam os casos publicados e distintos.',
    unidade: ['caso', 'casos'], categoria: 'vazamento_esgoto', unica: false, bairro: false,
  },
  guardiao_das_arvores: {
    nome: 'Guardião das árvores', descricao: 'Relate árvores em risco sem se aproximar do perigo. Só contam ocorrências distintas publicadas.',
    acao: 'Relate árvores em risco sem se aproximar do perigo. Só contam ocorrências distintas publicadas.',
    unidade: ['caso', 'casos'], categoria: 'arvore', unica: false, bairro: false,
  },
  confirmador: {
    nome: 'Confirmador', descricao: 'Confirmou a resolução de vários problemas.',
    acao: 'Confirme que um problema foi resolvido. A confirmação conta quando o problema é marcado como resolvido e deixa de contar se ele for reaberto logo depois.',
    unidade: ['confirmação', 'confirmações'], categoria: null, unica: false, bairro: false,
  },
  pioneiro: {
    nome: 'Pioneiro', descricao: 'Foi a primeira pessoa a relatar problemas que depois foram publicados.',
    acao: 'Seja a primeira pessoa a relatar um problema que depois seja publicado.',
    unidade: ['problema', 'problemas'], categoria: null, unica: false, bairro: false,
  },
  direcao_certa: {
    nome: 'Na direção certa', descricao: 'Identifique problemas distintos de sinalização, como placas danificadas ou faixas apagadas. Só valem casos publicados.',
    acao: 'Identifique problemas distintos de sinalização, como placas danificadas ou faixas apagadas. Só valem casos publicados.',
    unidade: ['caso', 'casos'], categoria: 'sinalizacao', unica: false, bairro: false,
  },
  olhar_atento: {
    nome: 'Olhar atento', descricao: 'Relate problemas que não se encaixam nas demais categorias. Só contam os casos publicados em “Outro problema”.',
    acao: 'Relate problemas que não se encaixam nas demais categorias. Só contam os casos publicados em “Outro problema”.',
    unidade: ['caso', 'casos'], categoria: 'outros', unica: false, bairro: false,
  },
}

// Ordem de exibição, igual a app.especialidades.ordem no servidor.
export const ORDEM = Object.keys(SELOS)

// Arte do emblema no nível dado (nível 0 mostra a arte do nível 1, em cinza, pela tela). O primeiro relato
// tem uma arte só.
export const arteDe = (codigo, nivel) => (SELOS[codigo]?.unica
  ? 'juntos/emblemas/primeiro_relato.svg'
  : `juntos/emblemas/niveis/${codigo}-${Math.max(1, nivel)}.svg`)

// Mascote sem estrelas do emblema (a escolha do problema usa o das categorias).
export const mascoteDe = (codigo) => `juntos/emblemas/${codigo}.svg`

const NIVEIS = ['A conquistar', 'Nível I · Menta', 'Nível II · Prata', 'Nível III · Ouro']
export const rotuloNivel = (n) => NIVEIS[n] ?? NIVEIS[0]

export function selosDe(codigos) {
  return (codigos ?? [])
    .filter((c) => Object.hasOwn(SELOS, c))
    .map((codigo) => ({ codigo, ...SELOS[codigo] }))
}
