// As planilhas do relatório (kit: table() em relatorios.js) antes do ExcelJS: funções puras. Todo texto vai como célula de texto, que o
// Excel nunca lê como fórmula: sai igual ao que a pessoa digitou, sem o apóstrofo do CSV. Os totais são os do servidor; as linhas de
// Ocorrências também, e fecha() confere que umas somam os outros antes de o arquivo existir.
import { valorDe } from '../exportar.js'
import { SEM_BAIRRO } from '../formato.js'

const dia = (d) => new Date(d + 'T00:00:00Z')
const DATA = 'dd/mm/yyyy'
const contar = (linhas, chaveDe) => { const n = new Map(); for (const l of linhas) { const k = chaveDe(l); n.set(k, (n.get(k) ?? 0) + 1) } return n }

// → [{ nome, cabecalho, linhas, larguras, formatos, notas }]. ocorrencias: { colunas, linhas } de admin_exportar, ou nulo.
export function planilhasDe(m, ocorrencias) {
  const medidas = m.medidas
  const rotulos = medidas.map(([k, r]) => (k === 'media_dias' ? r + ' (dias)' : r))
  const doFormato = medidas.map(([k]) => (k === 'taxa' ? '0.0%' : k === 'media_dias' ? '0.0' : undefined))
  const valores = (o) => medidas.map(([k]) => (k === 'taxa' && o.taxa != null ? Number((o.taxa / 100).toFixed(4)) : o[k]))
  const rodape = [`Período: ${m.periodo} · Gerado em ${m.geradoEm} · Recusadas não entram.`, m.notaDosIndicadores].filter(Boolean)
  const totais = (nome, antes, linhas, { larguras = [], formatos = antes.map(() => undefined), notas = [] } = {}) => ({
    nome, cabecalho: [...antes, ...rotulos], linhas, larguras, formatos: [...formatos, ...doFormato], notas: [...rodape, ...notas],
  })
  const compara = m.blocos.includes('compare') ? m.comparacao : null

  const planilhas = [
    {
      nome: 'Resumo', cabecalho: ['Campo', 'Seleção'], larguras: [24, 76], formatos: [], notas: [], alta: true,
      linhas: [
        ['Relatório', m.titulo], ['Fonte', 'Juntos de Olho · Sem ocorrências recusadas'], ['Período', m.periodo], ['Gerado em', m.geradoEm],
        ['Bairros', m.escopo[0]], ['Categorias', m.escopo[1]], ['Situação', m.escopo[2]], ['Observação', m.nota], ['Registros', m.total],
        ...(m.atual.expirados ? [['Expiradas', m.atual.expirados]] : []),
      ],
    },
    totais('Indicadores', ['Período'], [[m.periodo, ...valores(m.atual)], ...(compara?.vale ? [[compara.periodo, ...valores(m.anterior)]] : [])], { larguras: [32], notas: compara && !compara.vale ? [compara.texto] : [] }),
  ]
  for (const [secao, nome, rotulo, itens] of [['districts', 'Bairros', 'Bairro', m.bairros], ['categories', 'Categorias', 'Categoria', m.categorias]]) {
    if (m.blocos.includes(secao)) planilhas.push(totais(nome, [rotulo], itens.map((v) => [v.nome, ...valores(v.atual)]), { larguras: [29] }))
  }
  if (m.blocos.includes('trend')) planilhas.push(totais('Evolução', ['De', 'Até'], m.tendencia.map((v) => [dia(v.de), dia(v.ate), ...valores(v.atual)]), { formatos: [DATA, DATA], notas: m.notaDaTendencia ? [m.notaDaTendencia] : [] }))
  if (m.blocos.includes('hours')) {
    planilhas.push({ nome: 'Horários', cabecalho: ['Dia', ...m.horarios[0].valores.map((_, j) => `${j * 3}h a ${(j + 1) * 3}h`)], linhas: m.horarios.map((h) => [h.dia, ...h.valores]), larguras: [], formatos: [], notas: [rodape[0], m.notaDasExpiradas].filter(Boolean) })
  }
  if (ocorrencias) {
    const { colunas, linhas } = ocorrencias
    planilhas.push({
      nome: 'Ocorrências', cabecalho: colunas.map((c) => c.rotulo), larguras: [18, 17, 14, 26, 29], formatos: colunas.map((c) => (c.tipo === 'data' ? DATA : undefined)), notas: [],
      // Da mais nova para a mais antiga, como no kit; o servidor manda por protocolo.
      linhas: linhas.map((l) => colunas.map((c) => (c.tipo === 'data' ? dia(l[c.chave]) : valorDe(c, l)))).reverse(),
    })
  }
  return planilhas
}

// As linhas contra os totais, em tudo o que o relatório mostra. false: os dados mudaram entre as duas leituras.
export function fecha(m, linhas) {
  if (linhas.length !== m.total || m.total !== m.atual.recebidos) return false
  const igual = (contagem, pares) => {
    const totais = new Map()
    for (const [k, n] of pares) totais.set(k, (totais.get(k) ?? 0) + n) // dois bairros podem ter o mesmo nome
    return [...totais].every(([k, n]) => (contagem.get(k) ?? 0) === n) && pares.reduce((s, [, n]) => s + n, 0) === linhas.length
  }
  const { abertos, validacao, resolvidos, expirados } = m.atual
  if (!igual(contar(linhas, (l) => l.situacao), [['aberto', abertos], ['validacao', validacao], ['resolvido', resolvidos], ['expirado', expirados]])) return false
  const por = (bloco, chaveDe, itens) => !m.blocos.includes(bloco) || igual(contar(linhas, chaveDe), itens)
  return por('districts', (l) => l.bairro ?? SEM_BAIRRO, m.bairros.map((b) => [b.nome, b.atual.recebidos]))
    && por('categories', (l) => valorDe({ chave: 'categoria', tipo: 'categoria' }, l), m.categorias.map((c) => [c.nome, c.atual.recebidos]))
    && por('trend', (l) => m.tendencia.findIndex((t) => l.data >= t.de && l.data <= t.ate), m.tendencia.map((t, i) => [i, t.atual.recebidos]))
}
