// A ficha que está aberta agora (uma só: a da ocorrência ou a da conta), para o que chega depois achar o lugar certo.
// Cada ficha traz id(), avisar(texto, { certo }), esvaziar() e releu(resultado, texto), que relê e diz o texto se o bloco da
// decisão não estiver à vista; a da ocorrência, também salvou(), marcou() e devolveu(resultado,
// texto, deFora), que faz o mesmo com a caixa da devolução.
import { dizerNoDialogo } from '../dialogo.js'
import { registrarCache } from '../sessao.js'

let aberta = null
export const fichaAberta = () => aberta
export function tomarLugar(ficha) { aberta?.esvaziar(); aberta = ficha }
export function deixarLugar(ficha) { if (aberta === ficha) aberta = null }
// Troca de conta ou perda de acesso: a ficha some na hora, antes de qualquer evento do diálogo.
registrarCache({ clear: () => aberta?.esvaziar() })

// Uma falha que chega depois: com uma ficha aberta, na linha de aviso dela (o aviso comum ficaria embaixo do
// diálogo), com o protocolo quando é de outra ocorrência. Sem nenhuma, no aviso comum.
export function dizerFalha(id, { minha, outra, fora = outra }, avisar) {
  if (aberta) aberta.avisar(aberta.id() === id ? minha : outra)
  else avisar(fora)
}
// O que precisa ser visto agora, seja qual for a camada de cima: um diálogo, a ficha ou a tela.
export function dizerAVista(texto, opcoes, avisar) {
  if (dizerNoDialogo(texto, opcoes)) return
  if (aberta) aberta.avisar(texto, opcoes)
  else avisar(texto)
}
