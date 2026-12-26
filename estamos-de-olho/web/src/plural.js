// Concordância em pt-BR: só o número 1 usa o singular (0, 1,5 e os demais vão ao plural).
export const plural = (n, singular, plurais) => (Number(n) === 1 ? singular : plurais)

// Número no formato brasileiro: 1234 vira "1.234".
export const numero = (n) => Number(n).toLocaleString('pt-BR')

// "1 relato", "3 relatos", "1.234 relatos": o número no formato brasileiro e a palavra concordando.
export const contagem = (n, singular, plurais) => `${numero(n)} ${plural(n, singular, plurais)}`
