// Respostas de admin_relatorio_dados inventadas, para os testes dos relatórios.
// Como o servidor: cada seção pedida traz só as chaves dela.
const CHAVES = { map: ['mapa'], trend: ['passo', 'tendencia'], categories: ['por_categoria'], districts: ['por_bairro'], compare: ['referencia', 'anterior', 'comparavel', 'motivo_sem_comparacao', 'variacao', 'motivos'], hours: ['horarios'] }
export function respostaSo(secoes, extra = {}) {
  const r = respostaDe({ secoes, ...extra })
  for (const [secao, chaves] of Object.entries(CHAVES)) if (!secoes.includes(secao)) for (const k of chaves) delete r[k]
  return r
}
export const medidas = (n, extra = {}) => ({ recebidos: n, taxa: n ? 33.3 : null, media_dias: n ? 5.1 : null, mediana_dias: n ? 4 : null, abertos: Math.round(n / 2), validacao: n - Math.round(n / 2) - Math.round(n / 3), resolvidos: Math.round(n / 3), expirados: 0, ...extra })

export const respostaDe = (extra = {}) => ({
  filtros: { de: '2026-11-23', ate: '2026-12-22', bairros: null, categorias: null, situacao: null, ...extra.filtros },
  secoes: ['overview'], gerado_em: '2026-12-22T18:30:00+00:00', inicio_dados: '2025-12-23', total: extra.atual?.recebidos ?? 30, atual: medidas(30),
  mapa: { com_pontos: true, pontos: [[-46.9, -23.2]], bairros: [{ bairro_id: 1, nome: 'Centro', recebidos: 20, taxa: 33.3 }, { bairro_id: 2, nome: 'Eloy', recebidos: 7, taxa: 33.3 }, { bairro_id: null, nome: null, recebidos: 3, taxa: 33.3 }] },
  passo: 1, tendencia: [{ de: '2026-11-23', ate: '2026-11-23', parcial: false, atual: medidas(10) }, { de: '2026-11-24', ate: '2026-11-24', parcial: false, atual: medidas(20) }],
  por_categoria: [{ categoria: 'buraco', atual: medidas(18) }, { categoria: 'mato_alto', atual: medidas(12) }],
  por_bairro: [{ bairro_id: 1, nome: 'Centro', atual: medidas(20) }, { bairro_id: 2, nome: 'Eloy', atual: medidas(7) }, { bairro_id: null, nome: null, atual: medidas(3) }],
  referencia: { modo: 'auto', valida: true, de: '2026-10-24', ate: '2026-11-22', motivo: null }, anterior: medidas(20), comparavel: true, motivo_sem_comparacao: null, variacao: {}, motivos: {},
  horarios: Array.from({ length: 56 }, (_, i) => ({ dia: Math.floor(i / 8), faixa: i % 8, atual: i < 30 ? 1 : 0 })),
  ...extra, ...(extra.filtros ? { filtros: { bairros: null, categorias: null, situacao: null, ...extra.filtros } } : {}),
})
