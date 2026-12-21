// Sessões das contas de teste (`teste:criar` e `teste:rodolfo`) do Supabase local, para as provas no navegador
// (v5:estados e v5:fluxo). A senha fica em scripts/teste/.contas.json (fora do git): é lida só aqui e nunca
// impressa. A sessão vai para o localStorage antes da carga da página, como o app guarda a dele.
import { readFileSync } from 'node:fs'
import { ambienteLocal, cliente } from '../teste/comum.mjs'

const cache = {}

// quem: o apelido de uma conta de teste:criar (ana_teste, bia_teste...) ou 'rodolfo'.
export async function sessaoDe(quem) {
  if (cache[quem]) return cache[quem]
  const env = ambienteLocal()
  const arquivo = JSON.parse(readFileSync(new URL('../teste/.contas.json', import.meta.url), 'utf8'))
  const conta = quem === 'rodolfo' ? arquivo.rodolfo : { email: `${quem}@teste.local`, senha: arquivo.senha }
  if (!conta?.email) throw new Error(`Conta ${quem} sem dados: rode \`npm run teste:criar\` e \`npm run teste:rodolfo\`.`)
  const { data, error } = await cliente(env.url, env.anon).auth.signInWithPassword({ email: conta.email, password: conta.senha })
  if (error || !data.session) throw new Error(`Login de ${quem} falhou: rode \`npm run teste:criar\` (e \`teste:rodolfo\`).`)
  cache[quem] = { chave: `sb-${new URL(env.url).hostname.split('.')[0]}-auth-token`, valor: JSON.stringify(data.session) }
  return cache[quem]
}

// Contexto do navegador com a sessão de `quem` (null: visitante).
export async function contexto(browser, opcoes, quem = null) {
  const ctx = await browser.newContext({ locale: 'pt-BR', serviceWorkers: 'block', ...opcoes })
  if (quem) {
    await ctx.addInitScript(({ chave, valor }) => { if (!localStorage.getItem(chave)) localStorage.setItem(chave, valor) }, await sessaoDe(quem))
  }
  return ctx
}

// Registro das checagens: imprime OK/FALHA e guarda as falhas.
export function registro() {
  const falhas = []
  const checar = (nome, ok, detalhe = '') => {
    console.log(`${ok ? 'OK   ' : 'FALHA'} ${nome}${detalhe ? ' — ' + detalhe : ''}`)
    if (!ok) falhas.push(nome)
    return ok
  }
  return { falhas, checar }
}
