// O servidor manda o término da suspensão já na hora de Jundiaí (2027-01-15T14:30). Fica guardado porque as telas pedem
// a mensagem só pelo código.
let suspensaAte = null
function dataHora(detalhe) {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)$/.exec(detalhe ?? '')
  return m && `${m[3]}/${m[2]}/${m[1]} às ${m[4]}h${m[5]}`
}

export class ErroApp extends Error {
  constructor(codigo, mensagem, detalhe) {
    super(mensagem ?? codigo)
    this.name = 'ErroApp'
    this.codigo = codigo
    if (codigo === 'conta_suspensa') suspensaAte = dataHora(detalhe)
  }
}

const MENSAGENS = {
  nao_autenticado: 'Entre na sua conta para continuar.',
  email_nao_confirmado: 'Confirme seu e-mail para continuar.',
  sem_apelido: 'Escolha um apelido antes de continuar.',
  conta_banida: 'Esta conta foi banida e não pode mais relatar, confirmar nem responder perguntas.',
  conta_suspensa: 'Esta conta está suspensa. Por enquanto, você pode ver o mapa, mas não pode relatar, confirmar nem responder perguntas.',
  conta_excluida: 'Esta conta foi excluída.',
  fora_do_raio: 'Você precisa estar perto do local para fazer isso.',
  fora_da_area: 'Por enquanto o Juntos de Olho funciona só em Jundiaí.',
  gps_impreciso: 'GPS impreciso. Tente localizar novamente.',
  limite_diario: 'Você atingiu o limite de hoje. Tente amanhã.',
  ja_relatou: 'Seu relato já está registrado.',
  problema_incompativel: 'Este problema não é compatível com o relato enviado.',
  nao_encontrado: 'Não encontramos o que você procurou.',
  status_invalido: 'Esta ação não está disponível para o estado atual do problema.',
  pergunta_expirada: 'Essa pergunta já expirou.',
  ja_respondida: 'Você já respondeu essa pergunta.',
  resposta_invalida: 'Resposta inválida. Tente de novo.',
  ja_confirmou: 'Você já confirmou a resolução deste problema.',
  sem_confirmacoes_pendentes: 'Não há confirmações de resolução para contestar.',
  ja_contestou_hoje: 'Você já contestou este problema hoje.',
  ja_viu_hoje: 'Você já marcou este problema hoje.',
  apelido_invalido: 'Apelido inválido. Use de 3 a 20 letras, números, ponto, traço ou _.',
  apelido_em_uso: 'Este apelido já está em uso. Escolha outro.',
  foto_invalida: 'A foto enviada não é válida.',
  foto_nao_enviada: 'Não foi possível enviar a foto. Tente de novo ou remova a foto e envie sem ela.',
  sem_permissao: 'Você não tem permissão para fazer isso.',
  outro_parecido: 'Apareceu outro problema parecido aqui perto. Confira antes de enviar.',
  parametros_invalidos: 'Não foi possível enviar. Tente de novo.',
  area_invalida: 'Aproxime o mapa para ver os problemas desta área.',
  mfa_necessario: 'Confirme o código do aplicativo autenticador para continuar.',
  config_ausente: 'Configuração do sistema ausente. Tente novamente mais tarde.',
  config_invalida: 'Configuração do sistema inválida. Tente novamente mais tarde.',
  sem_gps: 'Não conseguimos obter sua localização. Verifique o GPS e tente de novo.',
  gps_negado: 'Permita o acesso à localização no navegador para continuar.',
  nao_em_observacao: 'Esta conta já foi tratada.',
  nao_em_analise: 'Este problema já foi tratado.',
  motivo_invalido: 'Este item precisa de outra decisão. Atualize a lista.',
  decisao_invalida: 'Decisão inválida.',
  captcha_indisponivel: 'Não foi possível verificar que você não é um robô. Confira sua internet e tente de novo.',
  captcha_failed: 'Não foi possível verificar que você não é um robô. Confira sua internet e tente de novo.',
  desconhecido: 'Algo deu errado. Tente novamente.',
}

export function mensagemDe(codigo) {
  if (codigo === 'conta_suspensa' && suspensaAte) {
    return `Esta conta está suspensa até ${suspensaAte}. Até lá, você pode ver o mapa, mas não pode relatar, confirmar nem responder perguntas.`
  }
  return Object.hasOwn(MENSAGENS, codigo) ? MENSAGENS[codigo] : MENSAGENS.desconhecido
}

const EQUIVALENTES = new Set(['ja_relatou', 'ja_viu_hoje', 'ja_confirmou'])
export function ehSucessoEquivalente(codigo) {
  return EQUIVALENTES.has(codigo)
}

// O Storage recusa a foto da conta punida sem dizer por quê. consultar é uma chamada que passa pela checagem da conta: se ela
// recusar por isso, a pessoa vê esse motivo, e não "não foi possível enviar a foto".
export async function falhaDaFoto(consultar) {
  try {
    await consultar()
  } catch (e) {
    if (e?.codigo === 'conta_suspensa' || e?.codigo === 'conta_banida') return e
  }
  return new ErroApp('foto_nao_enviada')
}
