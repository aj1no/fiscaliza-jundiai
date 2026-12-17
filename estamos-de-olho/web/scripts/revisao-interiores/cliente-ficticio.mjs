// Cliente substituto exclusivo do servidor de teste, sem rede nem sessão real.
const caso = new URLSearchParams(location.search).get('caso')
const user = caso === 'visitante' ? null : { id: 'local' }
const perfil = {
  apelido: caso === 'novo' ? null : 'Marina',
  selos: ['primeiro_relato', 'olho_no_mato'],
  verificado: true,
}
const data = (dias) => new Date(Date.now() - 86400000 * dias).toISOString()
const itens = ['aberto', 'pendente', 'resolvido'].map((status, i) => ({
  status,
  problema_id: status,
  categoria: ['buraco', 'iluminacao', 'mato_alto'][i],
  relatado_em: data(2 + i),
}))
function problema(id = 'aberto') {
  const r = itens.find((x) => x.status === id) || itens[0]
  return {
    ...r,
    id,
    lat: -23.192376,
    lng: -46.880893,
    bairro: 'Centro',
    aproximado: false,
    relatores_ciclo: 3,
    limiar_publicacao: 4,
    confirmacoes_pendentes: 0,
    dias_aberto: 2,
    publicado_em: data(3),
    resolvido_em: data(1),
    criado_em: data(4),
    descricoes: [
      { apelido: 'Marina', texto: 'Na esquina da praça, perto do ponto de ônibus.', criado_em: data(3) },
    ],
    linha_do_tempo: [{ tipo: 'publicado', em: data(3) }],
  }
}
const numeros = {
  publicados: 24,
  consertos: 9,
  abertos: 16,
  moradores: 38,
  publicados_resolvidos: 8,
  tempo_medio_dias: 4.2,
  por_categoria: ['buraco', 'iluminacao', 'mato_alto', 'lixo_entulho', 'calcada'].map((categoria, i) => ({
    categoria,
    publicados: [9, 6, 5, 3, 1][i],
    publicados_resolvidos: [4, 2, 1, 1, 0][i],
  })),
  bairros: ['Centro', 'Vila Arens', 'Ponte São João', 'Jardim do Lago', 'Vila Hortolândia'].map(
    (bairro, i) => ({ bairro, abertos: 5 - i }),
  ),
}
export const supabase = {
  auth: {
    getSession: async () => ({ data: { session: { user } } }),
    getUser: async () => ({ data: { user } }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    mfa: { listFactors: async () => ({ data: { totp: [{ status: 'verified' }] } }) },
  },
  from: (t) => ({
    select: () => ({
      eq: () => ({ maybeSingle: async () => ({ data: t === 'perfil_publico' ? perfil : null }) }),
    }),
  }),
  rpc: async (n, v) => ({
    data:
      {
        estatisticas: numeros,
        meus_relatos: caso === 'vazio' ? [] : itens,
        admin_resumo:
          caso === 'mfa' ? { precisa_mfa: true } : caso === 'admin' ? { observacao: 0, em_analise: 1 } : null,
        problemas_na_area: [problema()],
        detalhe_problema: problema(v?.p_id),
        problemas_proximos: caso === 'duplicata' ? [{ id: 'aberto', distancia_m: 24 }] : [],
        relatar: 'pendente',
        admin_listar_observacao: [],
        admin_listar_em_analise: [
          { problema_id: 'aberto', bairro: 'Centro', categoria: 'buraco', motivo: 'publicacao' },
        ],
        admin_listar_denuncias: [
          {
            problema_id: 'aberto',
            relato_id: 1,
            categoria: 'buraco',
            motivos: ['Conteúdo inadequado'],
            quantidade: 1,
            ultima: data(1),
          },
        ],
      }[n] ?? null,
  }),
}
