// "Números da cidade" da home: carregando, as quatro métricas (com a linha dos moradores) ou o erro
// com "Tentar novamente". O conteúdo vai em #resumo-cidade (display: contents, para os filhos
// entrarem na grade de #cidade); o anúncio para leitores de tela vai numa região à parte
// (#aviso-cidade, role="status", com caixa própria e escondida da vista). Quando a pessoa toca em
// "Tentar novamente", o foco acompanha: vai para o aviso de carregando e depois para os números
// (ou para o novo "Tentar novamente"), nunca para o <body>.
import { no } from '../dom.js'
import { metricasDaCidade, notaMoradores, PERIODO_CIDADE } from './inicio.js'

export const TXT_CARREGANDO = 'Carregando os números…'
export const TXT_ERRO = 'Não foi possível carregar os números.'
export const TXT_CARREGADO = 'Números dos últimos 30 dias carregados.'

// { resumo, aviso }: os elementos; buscar(periodo): a chamada à API; ativa(): false depois que a
// home saiu (resposta atrasada é descartada); aoCarregar(est): chamada com o mesmo objeto da API
// depois que os números aparecem. Devolve carregar(), que já pode ser chamada.
export function ligarResumoCidade({ resumo, aviso, buscar, ativa, aoCarregar }) {
  const focar = (e) => {
    if (e.localName !== 'button') e.setAttribute('tabindex', '-1')
    e.focus()
  }
  const carregar = async (porBotao = false) => {
    const carregando = no('p', 'estado-cidade', TXT_CARREGANDO)
    resumo.replaceChildren(carregando)
    aviso.textContent = TXT_CARREGANDO
    if (porBotao) focar(carregando)
    let est
    try {
      est = await buscar(PERIODO_CIDADE)
    } catch {
      if (!ativa()) return
      const tentar = no('button', 'tentar-cidade', 'Tentar novamente')
      tentar.type = 'button'
      tentar.addEventListener('click', () => carregar(true))
      resumo.replaceChildren(no('p', 'estado-cidade', TXT_ERRO), tentar)
      aviso.textContent = TXT_ERRO
      if (porBotao) focar(tentar)
      return
    }
    if (!ativa()) return
    const grade = no('dl', 'metricas-cidade')
    for (const [rotulo, valor] of metricasDaCidade(est ?? {})) {
      const celula = no('div')
      celula.append(no('dt', null, rotulo), no('dd', null, valor))
      grade.append(celula)
    }
    resumo.replaceChildren(grade)
    const nota = notaMoradores(est ?? {})
    if (nota) resumo.append(no('p', 'participacao', nota))
    aviso.textContent = TXT_CARREGADO
    aoCarregar?.(est)
    if (porBotao) focar(grade)
  }
  return carregar
}
