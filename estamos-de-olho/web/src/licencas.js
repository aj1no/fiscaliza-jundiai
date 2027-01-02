// Lista de licenças da página Sobre ("Licenças e créditos"): carregada na primeira abertura, a partir
// de licencas.json (gerado no build pelo plugin `licencas()` de vite.config.js). Nada de innerHTML:
// tudo entra por no()/textContent.
import { no } from './dom.js'

export const TXT_CARREGANDO = 'Carregando licenças…'
export const TXT_ERRO = 'Não foi possível carregar a lista. Tente abrir a seção novamente ou baixe o arquivo abaixo.'

const URL_LISTA = `${import.meta.env?.BASE_URL ?? '/'}licencas.json`

function montarItem(i) {
  const item = no('details', 'lic-item')
  item.append(no('summary', '', `${i.nome} ${i.versao} · ${i.licenca}`))
  for (const aviso of i.avisos ?? []) item.append(no('p', 'lic-aviso', aviso))
  const pre = no('pre', '', i.texto)
  pre.setAttribute('lang', 'en')
  pre.setAttribute('tabindex', '0')
  pre.setAttribute('aria-label', `Licença de ${i.nome}`)
  item.append(pre)
  return item
}

export function montarLista(dados) {
  if (!dados || !Array.isArray(dados.grupos)) throw new Error('formato')
  return dados.grupos.map((g) => {
    const grupo = no('details', 'lic-grupo')
    grupo.append(no('summary', '', g.nome), ...g.itens.map(montarItem))
    return grupo
  })
}

// `details`: #licencas-app; `lista`: #lista-creditos dentro dele.
export function ligarLicencas(details, lista, buscar = (...a) => fetch(...a)) {
  let carregada = false
  let carregando = false
  details.addEventListener('toggle', async () => {
    if (!details.open || carregada || carregando) return
    carregando = true
    lista.textContent = TXT_CARREGANDO
    try {
      const resp = await buscar(URL_LISTA)
      if (!resp.ok) throw new Error('http')
      lista.replaceChildren(...montarLista(await resp.json()))
      carregada = true
    } catch {
      lista.textContent = TXT_ERRO
    } finally {
      carregando = false
    }
  })
}
