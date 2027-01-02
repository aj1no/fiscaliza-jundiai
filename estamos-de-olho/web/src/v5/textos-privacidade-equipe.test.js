// D3 do Admin V1: a frase aprovada pelo proprietário, exata e uma vez só, junto do que o app diz que fica registrado.
import { expect, it } from 'vitest'
import { PRIVACIDADE } from './textos-servico.js'

it('a privacidade diz que a equipe pode ver horários e locais, com a frase aprovada', () => {
  const frase = 'Para conferir abusos, a equipe do projeto pode ver os horários e os locais dos problemas que sua conta relatou ou confirmou.'
  expect(PRIVACIDADE.join('\n').split(frase)).toHaveLength(2)
  expect(PRIVACIDADE.find((p) => p.includes(frase))).toContain('Fica registrado perto de quais problemas você passou')
})
