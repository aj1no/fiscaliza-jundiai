// O gesto que abriu uma etapa não aciona a outra: "Revisar" e "Confirmar" são o mesmo botão, no mesmo lugar.
// Por ESPERA ms o botão de enviar aparece desligado e recusa; depois, todo clique ou tecla vale.
export const ESPERA = 700 // mais que o clique duplo do sistema (500 ms)

// form: o formulário, já com o botão .primary. nova(outros): a etapa mudou; outros botões que também esperam.
// vale(e): o clique vale. Conta quando o gesto começou, e não quando soltou nem quando a página o tratou.
export function criarGesto(form, relogio = () => performance.now()) {
  let livre, comecou, religa
  let botoes = []
  const parar = () => {
    clearTimeout(religa)
    for (const b of botoes) b.removeAttribute('aria-disabled')
    botoes = []
  }
  const nova = (outros = []) => {
    parar()
    livre = relogio() + ESPERA
    botoes = [form.querySelector('.primary'), ...outros]
    for (const b of botoes) b.setAttribute('aria-disabled', 'true') // e não disabled, que perderia o foco
    religa = setTimeout(parar, ESPERA)
  }
  form.addEventListener('pointerdown', (e) => { comecou = e.timeStamp })
  form.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return
    if (!e.repeat) comecou = e.timeStamp
    else if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA') e.preventDefault() // mantida apertada
  })
  form.addEventListener('click', () => { comecou = undefined }) // depois do botão: o gesto acabou
  // O toque que virou rolagem e o clique direito (ou toque longo) acabam sem clique: a hora deles não vale para o próximo.
  for (const fim of ['pointercancel', 'contextmenu']) form.addEventListener(fim, () => { comecou = undefined })
  form.addEventListener('input', () => { parar(); livre = comecou = undefined }) // quem escreveu já fez outro gesto
  nova()
  // O formulário só entra no diálogo depois de montado.
  queueMicrotask(() => form.closest('dialog')?.addEventListener('close', parar, { once: true }))
  return { nova, vale: (e) => livre === undefined || (comecou ?? e.timeStamp ?? relogio()) >= livre }
}
