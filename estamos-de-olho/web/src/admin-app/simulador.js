// O simulador das Configurações: as contas do servidor, com os mesmos limites, feitas aqui com as regras em edição (`r`, pelas
// chaves de public.config). Nada é gravado nem perguntado ao servidor. Entre parênteses, de onde vem cada comparação.

// Por que a localização seria recusada; vazio quando serve. Valem até o limite, inclusive: a distância (ST_DWithin), a margem
// (app.exigir_precisao, que também recusa zero) e a idade da leitura (presenca.js, no aparelho).
export const motivosDaRecusa = ({ distancia, precisao, idade }, r) => [
  distancia > r.raio_presenca_m && 'fora do raio',
  (precisao <= 0 || precisao > r.precisao_max_m) && 'GPS impreciso',
  idade > r.idade_max_s && 'leitura vencida',
].filter(Boolean)

// O relato entra num caso do mesmo tipo a esta distância? (relatar: ST_DWithin)
export const agrupa = (distancia, r) => distancia <= r.raio_agrupamento_m

// A chance de uma pendência com estes dias virar pergunta (app.chance_sorteio): a inicial e a das contas com mais de 30 dias e
// relato creditado. Com os dias do limite, 100% para todas.
export function chances(dias, r) {
  if (dias >= r.dias_ampliar_sorteio) return { inicial: 100, ampliada: 100 }
  const cortar = (n) => Math.max(0, Math.min(100, n))
  const inicial = r.sorteio_chance_pct
  return { inicial: cortar(inicial), ampliada: cortar(Math.max(inicial, Math.min(r.sorteio_chance_max_pct, 2 * inicial))) }
}

// sortear_pergunta: para ao atingir o limite das últimas 24 h; a pergunta vence no minuto do prazo.
export const podeReceber = (recebidas, r) => recebidas < r.sorteio_max_dia
export const perguntaVenceu = (minutos, r) => minutos >= r.sorteio_validade_min

// app.avaliar_pendente, na ordem dele: publicar, respostas divididas (dois de cada lado), descartar.
export function decisaoDaPendencia({ sim, nao }, r) {
  if (sim >= r.confirmacoes_sorteadas_publicar && sim > nao) return 'publicar'
  if (sim >= 2 && nao >= 2) return 'analise'
  return nao >= r.nao_para_descartar && sim === 0 ? 'descartar' : 'pendente'
}

// app.avaliar_aberto e app.destino_resolucao.
export const publicadoVaiParaAnalise = (seguidas, r) => seguidas >= r.nao_para_analise
export const consertado = (confirmacoes, r) => confirmacoes >= r.confirmacoes_para_resolver

// app.emblemas_de: o último nível antes da primeira meta que falta. niveis: [[quantidade, variedade], …].
export function nivelDe(total, variedade, niveis) {
  const falta = niveis.findIndex(([q, v]) => !(total >= q && variedade >= v))
  return falta < 0 ? niveis.length : falta
}
