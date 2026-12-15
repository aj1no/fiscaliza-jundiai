// Regra da senha nova (a mesma do servidor): 8 caracteres ou mais, com letras e números.
// Devolve a mensagem do problema, ou null se a senha serve.
export function mensagemSenha(senha) {
  if (senha.length >= 8 && /\p{L}/u.test(senha) && /\d/.test(senha)) return null
  return 'Use pelo menos 8 caracteres, com letras e números.'
}
