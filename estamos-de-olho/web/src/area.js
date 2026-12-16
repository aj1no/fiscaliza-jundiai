// Consulta do mapa pela área visível: caixa com margem, chave para não repetir a mesma consulta
// e o sinal de "há mais problemas" (o servidor devolve até limite + 1 linhas).

export const AVISO_INCOMPLETO = 'Há mais problemas nesta área. Aproxime o mapa.'

// Aumenta a caixa {oeste, sul, leste, norte} em `margem` da largura e da altura para cada lado.
export function caixaComMargem(b, margem = 0.2) {
  const dx = (b.leste - b.oeste) * margem
  const dy = (b.norte - b.sul) * margem
  return { oeste: b.oeste - dx, sul: b.sul - dy, leste: b.leste + dx, norte: b.norte + dy }
}

const r4 = (v) => (Math.round(v * 1e4) / 1e4).toFixed(4)

// Mesma caixa arredondada a 4 casas e mesmos filtros dão a mesma chave.
export function chaveConsulta(caixa, filtros = {}) {
  const categorias = [...(filtros.categorias ?? [])].sort().join(',')
  return [r4(caixa.oeste), r4(caixa.sul), r4(caixa.leste), r4(caixa.norte),
    categorias, filtros.status ?? ''].join('|')
}

// Com mais linhas que o limite, desenha só o limite e avisa que a área está incompleta.
export function resultadoDaArea(linhas, limite = 500) {
  const todas = linhas ?? []
  return { pinos: todas.slice(0, limite), incompleto: todas.length > limite }
}
