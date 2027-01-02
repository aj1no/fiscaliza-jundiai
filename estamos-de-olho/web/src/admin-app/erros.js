// Códigos curtos do servidor (raise exception 'codigo') para textos do painel.
const MENSAGENS = {
  nao_autenticado: 'Entre na sua conta para continuar.',
  sem_permissao: 'Você não tem permissão para fazer isso.',
  membro_inativo: 'Seu acesso à administração foi desativado.',
  mfa_necessario: 'Confirme o código do aplicativo autenticador para continuar.',
  parametros_invalidos: 'Não foi possível enviar. Tente de novo.',
  nome_invalido: 'Informe o nome, com até 70 caracteres.',
  email_invalido: 'Informe um e-mail válido, com até 150 caracteres.',
  email_em_uso: 'Este e-mail já está cadastrado.',
  email_vinculado: 'O e-mail de quem já entrou no painel não pode ser trocado.',
  perfil_invalido: 'Escolha um perfil de acesso da lista.',
  permissoes_invalidas: 'Permissões inválidas. Revise a matriz.',
  sem_area: 'Escolha pelo menos uma área de acesso.',
  dono_protegido: 'O proprietário mantém acesso completo e não pode ser desativado.',
  dono_unico: 'Transfira a função de proprietário antes de excluir a conta.',
  versao_conflito: 'A equipe mudou em outra aba. Recarregue para continuar.',
  estado_mudou: 'Este caso mudou enquanto você decidia. Confira a ficha atualizada antes de decidir.',
  motivo_obrigatorio: 'Escreva o motivo, com até 500 caracteres.',
  decisao_invalida: 'Esta decisão não vale para este caso. Confira a ficha e escolha de novo.',
  nao_elegivel: 'Este caso não está mais na fila de revisão.',
  alvo_da_equipe: 'Esta conta é de uma pessoa da equipe: não pode ser colocada em observação, suspensa nem banida. Desative o acesso dela antes.',
  dias_invalidos: 'A suspensão vale de 1 a 365 dias inteiros. Escolha a duração de novo.',
  ja_penalizada: 'Esta conta já tem uma penalidade em vigor. Confira antes de decidir.',
  penalidade_mudou: 'Esta penalidade já terminou ou foi alterada. Confira a lista atualizada.',
  nao_encontrado: 'Não encontramos este registro. Atualize a lista.',
  nao_e_decisao: 'Esta atividade não é uma aprovação nem uma recusa de ocorrência.',
  nota_invalida: 'Escreva a nota com até 600 caracteres.',
  operacao_reutilizada: 'Não foi possível concluir. Tente de novo.',
  operacao_obrigatoria: 'Não foi possível concluir. Tente de novo.',
  periodo_invalido: 'Período inválido. Escolha datas entre hoje e um ano atrás.',
  tipo_invalido: 'Esta área não exporta este conteúdo.',
  exportacao_nao_registrada: 'Esta exportação não está mais aberta. Comece de novo.',
  recorte_mudou: 'Os dados mudaram enquanto o arquivo era preparado. Nada foi baixado. Tente de novo.',
  relatorio_nao_fecha: 'Os totais e a lista de ocorrências não fecharam entre si. Nada foi baixado. Tente de novo.',
  mapa_indisponivel: 'O mapa não pôde ser desenhado. Nada foi baixado. Tente de novo.',
  conclusao_incerta: 'A conexão caiu na hora de concluir. O arquivo não foi baixado, mas a exportação pode aparecer como concluída no histórico. Tente de novo.',
  chave_invalida: 'Uma destas regras não pode ser mudada pelo painel. Recarregue a página.',
  valor_invalido: 'Um dos valores está fora do limite. Confira os campos e tente de novo.',
  meta_invalida: 'As metas de um dos emblemas não valem. Confira os níveis e tente de novo.',
  motivo_longo: 'Escreva o motivo com até 180 caracteres.',
  nada_mudou: 'Estes valores já estão em vigor. Nada foi salvo.',
  previa: 'A prévia não salva alterações.',
  previa_exportar: 'A prévia não gera arquivos.',
  previa_acompanhadas: 'A prévia não sabe quais ocorrências esta pessoa acompanha.',
  previa_sem_area: 'Selecione pelo menos uma área para testar.',
  tempo_esgotado: 'O servidor demorou demais para responder. Tente de novo.',
  rede: 'Sem conexão. Confira sua internet e tente de novo.',
  sessao_expirada: 'Sua sessão expirou. Entre de novo para continuar.',
  desconhecido: 'Algo deu errado. Tente novamente.',
}

// Os que mudam o que a sessão pode: o painel desmonta tudo e relê admin_sessao.
export const PERDA_DE_ACESSO = new Set(['sem_permissao', 'membro_inativo', 'mfa_necessario', 'nao_autenticado', 'sessao_expirada'])

// Permissão retirada com a tela aberta. A atualização automática também descobre isso, sem ação nenhuma da pessoa.
export const avisoDeAcesso = (codigo, { escrita }) => (codigo !== 'sem_permissao' ? null
  : `Seu acesso mudou${escrita ? ', e esta ação foi recusada' : ''}. O painel foi atualizado.`)

export const mensagemDe = (codigo) => (Object.hasOwn(MENSAGENS, codigo) ? MENSAGENS[codigo] : MENSAGENS.desconhecido)

export class ErroPainel extends Error {
  constructor(codigo) {
    super(mensagemDe(codigo))
    this.name = 'ErroPainel'
    this.codigo = codigo
  }
}

// Erro do supabase-js (PostgREST ou fetch) para um código conhecido.
export function codigoDoErro(error) {
  if (!error) return null
  if (error.name === 'AbortError') return 'abortado'
  const msg = String(error.message ?? '')
  if (Object.hasOwn(MENSAGENS, msg)) return msg
  if (error.code === '57014') return 'tempo_esgotado' // o limite de tempo do banco
  if (/Failed to fetch|NetworkError|Load failed|fetch failed/i.test(msg)) return 'rede'
  if (/JWT expired|invalid JWT|PGRST301|PGRST303/i.test(msg + ' ' + (error.code ?? ''))) return 'sessao_expirada'
  return 'desconhecido'
}
