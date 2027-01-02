const ic = (d) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`

export const SELOS = {
  primeiro_relato: { nome: 'Primeiro relato', descricao: 'Fez o primeiro relato de um problema na cidade.', icone: ic('<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>') },
  cacador_buracos: { nome: 'Caçador de buracos', descricao: 'Relatou vários buracos que viraram problemas publicados.', icone: ic('<ellipse cx="12" cy="14" rx="8" ry="4"/><path d="M4 14v-3M20 14v-3"/>') },
  olho_no_mato: { nome: 'Olho no mato', descricao: 'Relatou vários casos de mato alto que viraram problemas publicados.', icone: ic('<path d="M12 21V9M12 13c-3 0-5-2-5-5 3 0 5 2 5 5zM12 15c3 0 5-2 5-5-3 0-5 2-5 5z"/>') },
  fiscal_do_bairro: { nome: 'Fiscal do bairro', descricao: 'Relatou vários problemas publicados no mesmo bairro.', icone: ic('<path d="M3 11l9-7 9 7M5 10v10h14V10"/>') },
  confirmador: { nome: 'Confirmador', descricao: 'Confirmou a resolução de vários problemas.', icone: ic('<path d="M5 12l5 5 9-10"/>') },
  pioneiro: { nome: 'Pioneiro', descricao: 'Foi a primeira pessoa a relatar problemas que depois foram publicados.', icone: ic('<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>') },
}

export function selosDe(codigos) {
  return (codigos ?? [])
    .filter((c) => Object.hasOwn(SELOS, c))
    .map((codigo) => ({ codigo, ...SELOS[codigo] }))
}
