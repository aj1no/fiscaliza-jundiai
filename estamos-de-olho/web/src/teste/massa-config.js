// O que admin_config_ler e admin_metas_ler respondem com os valores de hoje. Só para os testes.
import { METAS_PADRAO, PADROES } from '../admin-app/metas.js'
import { ORDEM, SELOS } from '../selos.js'

const faixa = ([chave, minimo, maximo, unidade, rotulo]) => ({ chave, minimo, maximo, unidade, rotulo })
export const FAIXAS = [
  ['raio_presenca_m', 1, 500, 'm', 'Raio de presença'], ['precisao_max_m', 1, 250, 'm', 'Precisão do GPS'],
  ['idade_max_s', 1, 180, 's', 'Validade da localização'], ['raio_agrupamento_m', 1, 300, 'm', 'Agrupamento de relatos'],
  ['sorteio_chance_pct', 0, 100, '%', 'Chance de sorteio'], ['sorteio_chance_max_pct', 0, 100, '%', 'Chance ampliada'],
  ['dias_ampliar_sorteio', 1, 60, 'dias', 'Ampliar após'], ['sorteio_validade_min', 1, 1440, 'min', 'Prazo de resposta'],
  ['sorteio_max_dia', 1, 20, 'vezes', 'Limite por pessoa'], ['confirmacoes_sorteadas_publicar', 1, 15, 'votos', 'Publicar no mapa'],
  ['nao_para_descartar', 1, 15, 'votos', 'Descartar pendência'], ['nao_para_analise', 1, 15, 'votos', 'Encaminhar para análise'],
  ['confirmacoes_para_resolver', 2, 50, 'votos', 'Confirmar conserto'],
].map(faixa)
export const METAS = ORDEM.map((codigo) => ({
  codigo, unica: SELOS[codigo].unica, bairro: SELOS[codigo].bairro, niveis: METAS_PADRAO[codigo].map(([q, v]) => ({ q, v })),
}))
export const configDe = (valores = {}, resto = {}) => ({ valores: { ...PADROES, ...valores }, sorteio_ativo: true, relatos_para_publicar: 3, versao: 0, faixas: FAIXAS, ...resto })
