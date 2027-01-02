import { numero } from './plural.js'

// Os números "150 m" e "100 m" de "Dados do mapa › Sua localização" vêm de public.config
// (lerLimitesPresenca), a mesma fonte que o servidor aplica e que as telas de presença usam.
// O markup (index.html, #v5-info) traz os valores de hoje dentro de <span data-limite="raio|precisao">:
// valem enquanto a leitura não chega e quando ela falha. Só textContent, nunca innerHTML.
const CHAVE = { raio: 'raioM', precisao: 'precisaoMaxM' }

export function preencherLimites(raiz, limites) {
  for (const e of raiz.querySelectorAll('[data-limite]')) {
    const n = limites?.[CHAVE[e.dataset.limite]]
    if (Number.isFinite(n) && n > 0) e.textContent = numero(n)
  }
}
