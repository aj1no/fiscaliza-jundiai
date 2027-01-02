// As regras e as metas em edição, num objeto só: { raio_presenca_m: 150, …, 'luz_na_rua/0/1': 0, … } (emblema/nível/critério, a
// partir de 0; critério 0 é a quantidade, e 1, a variedade). A validação é a do servidor, com as mensagens do kit; as faixas das
// regras vêm dele (admin_config_ler).
import { CATEGORIAS } from '../categorias.js'
import { unidadeSegundoCriterio } from '../eu-regras.js'
import { SELOS } from '../selos.js'
import { numero, plural } from './formato.js'

// Os padrões do §I do contrato do kit: o que "Restaurar padrões" e "Restaurar metas" carregam.
export const PADROES = Object.freeze({
  raio_presenca_m: 150, precisao_max_m: 100, idade_max_s: 30, raio_agrupamento_m: 40,
  sorteio_chance_pct: 50, sorteio_chance_max_pct: 75, dias_ampliar_sorteio: 7, sorteio_validade_min: 10, sorteio_max_dia: 5,
  confirmacoes_sorteadas_publicar: 2, nao_para_descartar: 2, nao_para_analise: 3, confirmacoes_para_resolver: 3,
})
const COMUM = [[3, 0], [10, 3], [30, 8]]
const MAIS_RARO = [[2, 0], [6, 3], [15, 8]]
// Na ordem da tela do kit.
export const METAS_PADRAO = Object.freeze({
  cacador_buracos: COMUM, olho_no_mato: COMUM, luz_na_rua: COMUM, rua_limpa: COMUM, passo_seguro: COMUM, direcao_certa: COMUM,
  guardiao_das_arvores: MAIS_RARO, olho_na_agua: MAIS_RARO, olhar_atento: COMUM, primeiro_relato: [[1, 0]],
  fiscal_do_bairro: [[5, 0], [15, 3], [40, 5]], confirmador: [[3, 0], [10, 3], [25, 8]], pioneiro: [[2, 0], [8, 3], [20, 6]],
})
export const ORDEM_DO_PAINEL = Object.keys(METAS_PADRAO)
const INTEIRO_MAXIMO = 2147483647 // o int do banco

export const chaveDaMeta = (codigo, nivel, criterio) => `${codigo}/${nivel}/${criterio}`
const partesDaMeta = (chave) => { const [codigo, nivel, criterio] = chave.split('/'); return nivel === undefined ? null : { codigo, nivel: +nivel, criterio: +criterio } }
export const emblemaDa = (chave) => partesDaMeta(chave)?.codigo ?? null
const planos = (codigo, pares) => pares.flatMap((par, i) => par.map((v, j) => [chaveDaMeta(codigo, i, j), v]))

// valores e metas como o servidor os manda. Só entram as 13 regras: o histórico pode trazer outra, do painel anterior.
export const planificar = (valores, metas) => Object.fromEntries([
  ...Object.keys(PADROES).map((k) => [k, valores[k]]),
  ...ORDEM_DO_PAINEL.flatMap((codigo) => planos(codigo, metas.find((m) => m.codigo === codigo).niveis.map(({ q, v }) => [q, v]))),
])
export const metasPadraoDe = (codigo) => Object.fromEntries(planos(codigo, METAS_PADRAO[codigo]))
export const padroes = () => ({ ...PADROES, ...Object.assign({}, ...ORDEM_DO_PAINEL.map(metasPadraoDe)) })
export const niveisDe = (codigo, rascunho) => METAS_PADRAO[codigo].map((par, i) => par.map((_, j) => rascunho[chaveDaMeta(codigo, i, j)]))

export function errosDoRascunho(rascunho, faixas) {
  const erros = {}
  for (const { chave, minimo, maximo } of faixas) {
    const v = rascunho[chave]
    if (!Number.isInteger(v) || v < minimo || v > maximo) erros[chave] = `Use um inteiro de ${numero(minimo)} a ${numero(maximo)}.`
  }
  if (rascunho.sorteio_chance_max_pct < rascunho.sorteio_chance_pct) erros.sorteio_chance_max_pct ??= 'O teto deve ser igual ou superior à chance inicial.'
  for (const codigo of ORDEM_DO_PAINEL) {
    const { unica, bairro } = SELOS[codigo]
    if (unica) continue
    niveisDe(codigo, rascunho).forEach(([q, v], i, todos) => {
      const antes = todos[i - 1] ?? [0, 0]
      if (!Number.isInteger(q) || q <= antes[0] || q > INTEIRO_MAXIMO) erros[chaveDaMeta(codigo, i, 0)] = 'A quantidade deve ser positiva e crescer a cada nível.'
      if (!Number.isInteger(v) || v < antes[1] || v < 0 || v > q || (bairro && v > CATEGORIAS.length)) {
        erros[chaveDaMeta(codigo, i, 1)] = `A variedade não pode diminuir nem superar a quantidade${bairro ? ` ou as ${CATEGORIAS.length} categorias` : ''}.`
      }
    })
  }
  return erros
}

export const diferencas = (a, b) => Object.keys(a).filter((k) => a[k] !== b[k])
// O que eu mudei, sobre os valores que outra pessoa acabou de salvar. fixas: o que pedi também quando era igual à base.
export const rebasear = (base, rascunho, novo, fixas = []) => ({ ...novo, ...Object.fromEntries([...diferencas(base, rascunho), ...fixas].map((k) => [k, rascunho[k]])) })

// Os argumentos de admin_config_salvar, só com o que muda.
export function pedidoDe(atual, rascunho) {
  const mudam = diferencas(atual, rascunho)
  const regras = mudam.filter((k) => !emblemaDa(k))
  const emblemas = ORDEM_DO_PAINEL.filter((codigo) => mudam.some((k) => emblemaDa(k) === codigo))
  return {
    p_valores: regras.length ? Object.fromEntries(regras.map((k) => [k, rascunho[k]])) : null,
    p_metas: emblemas.length ? emblemas.map((codigo) => ({ codigo, niveis: niveisDe(codigo, rascunho).map(([q, v]) => ({ q, v })) })) : null,
  }
}

export function nomeDaChave(chave, faixas) {
  const m = partesDaMeta(chave)
  if (!m) return faixas.find((f) => f.chave === chave).rotulo
  return `${SELOS[m.codigo].nome} · N${m.nivel + 1} · ${m.criterio ? unidadeSegundoCriterio(m.codigo)[1] : 'quantidade'}`
}

// O servidor manda a unidade no plural.
const SINGULAR = { votos: 'voto', dias: 'dia', vezes: 'vez' }
export const comUnidade = (n, unidade) => plural(n, SINGULAR[unidade] ?? unidade, unidade)
