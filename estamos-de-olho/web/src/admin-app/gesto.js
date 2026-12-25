// Duas etapas no mesmo lugar da tela (revisar e confirmar, abrir e confirmar): o gesto que abriu uma não aciona a
// outra. Vale para clique duplo, toque duplo e Enter repetido ou segurado. Não muda nada na aparência.
const ESPERA = 700 // o clique duplo do Windows vai até 500 ms por padrão

// nova(): a etapa acabou de aparecer. vale(clique): é um gesto novo? Conta a hora do clique, e não a de quando a
// página conseguiu tratá-lo.
export function criarGesto(form, relogio = () => performance.now()) {
  let desde = relogio()
  form.addEventListener('input', () => { desde = -Infinity }) // quem escreveu já fez outro gesto
  form.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.repeat && e.target.tagName !== 'TEXTAREA') e.preventDefault() })
  return {
    nova() { desde = relogio() },
    vale: (e) => !(e.detail > 1) && (e.timeStamp ?? relogio()) - desde >= ESPERA,
  }
}
