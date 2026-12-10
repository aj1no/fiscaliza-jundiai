// Cria um elemento com texto seguro (textContent): nunca use innerHTML com dados.
export function no(tag, classe, texto) {
  const e = document.createElement(tag)
  if (classe) e.className = classe
  if (texto !== undefined) e.textContent = texto
  return e
}
