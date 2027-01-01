// Gerar o PDF ou o Excel do relatório, com rastro (comRastro em exportar.js). Os números são relidos com os filtros da prévia, e é essa
// leitura que o arquivo mostra. No Excel com a lista, as ocorrências têm de fechar com os totais: se não fecham, tudo é lido de novo, até
// quatro leituras ao todo; o arquivo que não fecha nunca é entregue. O erro só fala dos totais quando a comparação foi feita.
import { baixar, comRastro, juntarPaginas } from '../exportar.js'
import { ErroPainel } from '../erros.js'
import { fecha, planilhasDe } from './planilhas.js'

const TENTATIVAS = 4
const TAMANHO = 10000 // o maior que admin_exportar aceita em relatorios/ocorrencias
const MODULOS = { pdf: () => import('./pdf.js'), xlsx: () => import('./xlsx.js') }

// filtros: os que a prévia recebeu de volta. comLista: o Excel leva a planilha Ocorrências. montar(resposta) → modelo.
// desenhar(modelo, resposta) → os canvas das folhas.
export function gerarRelatorio({ dados, formato, comLista, filtros, secoes, montar, desenhar, sinal, importar = MODULOS, entregar = (a) => baixar(a.conteudo, a.nome, a.mime) }) {
  const ocorrencias = formato === 'xlsx' && comLista
  return comRastro({
    dados, area: 'relatorios', tipo: ocorrencias ? 'ocorrencias' : 'relatorio', formato, filtros, sinal, entregar,
    async preparar({ operacao, sinal: s }) {
      const parar = () => { if (s.aborted) throw new ErroPainel('abortado') }
      // Uma tentativa por vez: a lista que muda entre as páginas gasta do mesmo limite.
      const listar = () => juntarPaginas({ dados, operacao, area: 'relatorios', tipo: 'ocorrencias', sinal: s, tamanho: TAMANHO, tentativas: 1 })
        .catch((e) => { if (e.codigo !== 'recorte_mudou') throw e; return null })
      let mudou = false // a lista mudou entre as páginas: não houve o que comparar
      for (let t = 0; t < TENTATIVAS; t++) {
        const resposta = await dados.rpc('admin_relatorio_dados', { p_filtros: filtros, p_secoes: secoes }, { sinal: s })
        parar()
        const m = montar(resposta)
        if (!m.total) throw new ErroPainel('recorte_mudou') // a prévia tinha ocorrências
        const lista = ocorrencias ? await listar() : null
        if (ocorrencias && !lista) { mudou = true; continue }
        if (ocorrencias && !fecha(m, lista.linhas)) continue
        const folhas = await desenhar(m, resposta)
        const modulo = await importar[formato]()
        parar()
        const conteudo = formato === 'pdf'
          ? await modulo.gerarPdf({ titulo: m.titulo, folhas })
          : await modulo.gerarXlsx({ titulo: m.titulo, folhas, planilhas: planilhasDe(m, lista) })
        return { linhas: m.total, arquivo: { conteudo, nome: `Juntos-de-Olho_${m.de}_${m.ate}.${formato}`, mime: formato === 'pdf' ? 'application/pdf' : modulo.MIME_XLSX } }
      }
      throw new ErroPainel(mudou ? 'recorte_mudou' : 'relatorio_nao_fecha') // o segundo não diz por quê: pode não ser uma mudança
    },
  })
}
