// Consulta do mapa pela área visível: caixa com margem, chave para não repetir a mesma consulta
// e o sinal de "há mais problemas" (o servidor devolve até limite + 1 linhas).

export const AVISO_INCOMPLETO = 'Há mais problemas nesta área. Aproxime o mapa.'

// Lado máximo aceito pelo servidor (0,5°), com folga para o arredondamento.
export const LADO_MAX = 0.5 - 1e-6

// Aumenta a caixa {oeste, sul, leste, norte} em `margem` da largura e da altura para cada lado e,
// depois, limita cada eixo a LADO_MAX em torno do centro (senão o servidor dá area_invalida).
export function caixaComMargem(b, margem = 0.2) {
  const eixo = (min, max) => {
    const centro = (min + max) / 2
    const meio = Math.min((max - min) * (1 + 2 * margem), LADO_MAX) / 2
    return [centro - meio, centro + meio]
  }
  const [oeste, leste] = eixo(b.oeste, b.leste)
  const [sul, norte] = eixo(b.sul, b.norte)
  return { oeste, sul, leste, norte }
}

const r4 = (v) => (Math.round(v * 1e4) / 1e4).toFixed(4)

// Posição grossa (passos de 0,0005°, cerca de 50 m): o resultado depende dela, porque um pendente
// fica exato perto de quem consulta. Sem posição, fica vazia.
const grossa = (v) => (Math.round(v / 0.0005) * 0.0005).toFixed(4)

// Mesma caixa arredondada a 4 casas, mesmos filtros e mesma posição grossa dão a mesma chave.
// A chave fica só na memória (nunca vai para log, URL ou armazenamento).
export function chaveConsulta(caixa, filtros = {}, pos = null) {
  const categorias = [...(filtros.categorias ?? [])].sort().join(',')
  const onde = pos ? `${grossa(pos.lat)},${grossa(pos.lng)}` : ''
  return [r4(caixa.oeste), r4(caixa.sul), r4(caixa.leste), r4(caixa.norte),
    categorias, filtros.status ?? '', onde].join('|')
}

// Com mais linhas que o limite, desenha só o limite e avisa que a área está incompleta.
// Sem repetir id: quem junta respostas de várias caixas pode receber o mesmo pino duas vezes
// (a borda da caixa é inclusiva, então um ponto exatamente na divisa vem nas duas).
export function resultadoDaArea(linhas, limite = 500) {
  const todas = linhas ?? []
  const vistos = new Set()
  const unicas = todas.filter((l) => !vistos.has(l.id) && vistos.add(l.id))
  return { pinos: unicas.slice(0, limite), incompleto: todas.length > limite }
}
