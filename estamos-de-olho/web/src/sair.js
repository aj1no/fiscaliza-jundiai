// Sair da conta, no aplicativo e no painel: a saída é pedida para todos os aparelhos, e a sessão deste navegador é apagada sem esperar a resposta.
// signOut() do auth-js não serve para isso: no alcance global ele só apaga a sessão guardada depois de o servidor aceitar, e apagaria
// a de quem entrasse nesse meio-tempo; no local, com o token vencido, ele antes espera a renovação.
const PRAZO = 3000 // para renovar um token vencido, sem o qual o servidor não aceita o pedido

// conta: de quem é a página que pediu a saída. Se quem está guardado já é outra pessoa, nada sai.
export async function sairDaConta(cliente, { prazo = PRAZO, conta } = {}) {
  const { auth } = cliente // storage e storageKey: onde o auth-js guarda a sessão
  const dono = () => { try { return JSON.parse(auth.storage.getItem(auth.storageKey))?.user?.id ?? null } catch { return null } }
  const quem = dono()
  if (conta && quem && quem !== conta) return
  let relogio
  const sessao = await Promise.race([
    auth.getSession().then(({ data }) => data?.session ?? null, () => null),
    new Promise((ok) => { relogio = setTimeout(ok, prazo, null) }),
  ])
  clearTimeout(relogio)
  if (sessao && sessao.user?.id === quem) auth.admin.signOut(sessao.access_token, 'global').catch(() => {})
  if (dono() !== quem) return // outra pessoa entrou enquanto o token era renovado
  // Com o lugar já vazio, o alcance local não vai à rede: larga uma renovação em curso e avisa as outras abas.
  auth.storage.removeItem(auth.storageKey)
  await auth.signOut({ scope: 'local' }).catch(() => {})
}
