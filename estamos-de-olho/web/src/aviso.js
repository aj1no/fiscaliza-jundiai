// Mensagem de uma tela para a seguinte (ex.: "Relato enviado" -> detalhe). Lida uma vez.
let pendente = null
export const definirAviso = (texto) => { pendente = texto }
export function consumirAviso() {
  const t = pendente
  pendente = null
  return t
}
