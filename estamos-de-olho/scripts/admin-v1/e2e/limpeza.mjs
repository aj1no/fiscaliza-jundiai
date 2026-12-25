// admin-v1:limpeza — a limpeza do cenário e das provas quando algo falha no meio, com falhas de verdade no banco da pilha
// descartável (um gatilho que recusa a escrita). Em cada caso: chega a quem chamou o erro certo, e o relógio fica solto.
// 1. `criar` sem a semente. 2. `criar` com erro no SQL. 3. `apagar` com erro no SQL.
// 4. A parte de uma prova falha, e depois o `apagar` também: o erro que aparece é o da parte, e guarda.desfazer() roda.
// 5. Só o `apagar` falha dentro de desfazer: o erro que aparece é o dele, e guarda.desfazer() roda.
// 6. Uma espera que ninguém aguarda falha solta: não derruba o processo antes da limpeza, e reprova a prova.
// 7. Ctrl+C com o `apagar` falhando: a tela diz a falha. 8. Uma prova morta no meio (cenário e relógio ligados, membro
// desativado, semente escondida, falha provocada): a seguinte recupera tudo. 9. O relógio fixado de propósito fica como estava,
// também o que já estava fixado antes desta prova, e morta aqui ela não o deixa fixo. 10. Com o cenário ligado à mão nenhuma prova roda,
// e duas ao mesmo tempo também não.
// Depois de cada um, sem a falha, a execução seguinte recupera e confere o banco inteiro.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { CENARIO, cenarioLigado, ULTIMO_PROTOCOLO } from '../casos-moderacao.mjs'
import { ehPrincipal, ErroCurto, rodar, sqlDescartavel } from '../comum.mjs'
import { contasCertas } from '../contas.mjs'
import { AGORA_FIXA, fixar, porRelogio, relogioFixado as relogio, soltar } from '../relogio.mjs'
import { comBancoDeVolta, criarConferencia, recuperar, rodarPartes } from './apoio.mjs'
import { ambienteDoFilho, comTrava, desmarcarRelogio, esconderSemente, marcarRelogio, mostrarSemente, porFalha, tirarFalha } from './falhas.mjs'
import { guardarFichas } from './guarda.mjs'

const contador = criarConferencia()
const { conferir, igual } = contador
const erroDe = (promessa) => promessa.then(() => 'nenhum erro', (e) => e.message)

const PROVOCADA = (quando) => `Erro no banco descartável: ERROR:  falha provocada (${quando})`

// O banco é guardado antes: morta aqui, a execução seguinte tira o cenário e confere tudo.
const SO_APAGAR = { criar() {}, apagar: CENARIO.apagar }
async function criarEApagar() {
  contador.em('criar')
  esconderSemente()
  try {
    conferir('sem a semente: o erro diz o que falta', (await erroDe(CENARIO.criar())).startsWith('Faltam a semente ou as contas de teste'))
    igual('sem a semente: relógio solto', relogio(), 'solto')
    const r = spawnSync(process.execPath, [fileURLToPath(new URL('../casos-moderacao.mjs', import.meta.url)), 'criar'], { encoding: 'utf8' })
    igual('sem a semente, pelo comando: sai com erro, e relógio solto', [r.status, relogio()], [1, 'solto'])
  } finally { mostrarSemente() }
  porFalha('insert')
  try {
    igual('SQL que falha na criação: o erro é o da criação', await erroDe(CENARIO.criar()), PROVOCADA('insert'))
    igual('SQL que falha na criação: relógio solto', relogio(), 'solto')
  } finally { tirarFalha() }

  contador.em('apagar')
  await CENARIO.criar()
  porFalha('delete')
  try {
    igual('SQL que falha no apagar: o erro é o do apagar', await erroDe(CENARIO.apagar()), PROVOCADA('delete'))
    igual('SQL que falha no apagar: relógio solto', relogio(), 'solto')
  } finally { tirarFalha() }
  await CENARIO.apagar()
}

const nada = (cenario) => rodarPartes(criarConferencia(), { nada() {} }, undefined, cenario)
let horaDeAntes
async function limpeza() {
  await comBancoDeVolta(contador, SO_APAGAR, criarEApagar)

  // Uma prova de verdade: a parte muda um relato, avisa a guarda, e o apagar do fim falha.
  const relato = sqlDescartavel('select id from public.relatos where descricao is not null order by id limit 1')
  const texto = () => sqlDescartavel(`select descricao from public.relatos where id = '${relato}'`)
  const original = texto()
  const prova = (erro, { solta = false } = {}) => rodarPartes(criarConferencia(), {
    async parte({ guarda }) {
      guarda.lembrar('public.relatos', 'descricao', `id = '${relato}'`)
      sqlDescartavel(`update public.relatos set descricao = 'mudado pela prova' where id = '${relato}'`)
      if (texto() !== 'mudado pela prova') throw new ErroCurto('a mudança não foi feita')
      if (solta) { Promise.reject(new ErroCurto(erro)); await new Promise((r) => setTimeout(r, 50)); return }
      porFalha('delete')
      if (erro) throw new ErroCurto(erro)
    },
  }, undefined, CENARIO)
  for (const [nome, erro, esperado] of [['a parte e o apagar falham', 'a parte falhou', 'a parte falhou'], ['só o apagar falha', null, PROVOCADA('delete')]]) {
    contador.em(nome)
    try {
      igual(`${nome}: o erro que chega`, await erroDe(prova(erro)), esperado)
      igual(`${nome}: relógio solto`, relogio(), 'solto')
      igual(`${nome}: guarda.desfazer() rodou`, texto(), original)
    } finally { tirarFalha() }
    const r = await nada(CENARIO)
    igual(`${nome}: a execução seguinte recupera e confere tudo`, r.falhas, [])
    igual(`${nome}: nada do cenário fica`, sqlDescartavel(`select count(*) from public.problemas where protocolo > ${ULTIMO_PROTOCOLO}`), '0')
  }
  contador.em('espera solta')
  igual('espera solta: o erro dela chega', await erroDe(prova('ninguém esperou', { solta: true })), 'ninguém esperou')
  igual('espera solta: relógio solto e guarda.desfazer() rodou', [relogio(), texto()], ['solto', original])

  contador.em('Ctrl+C')
  const c = filho('interrompida')
  igual('Ctrl+C com o apagar falhando: sai com 130', c.status, 130)
  conferir('Ctrl+C com o apagar falhando: a tela diz a falha', c.stderr.includes(`A limpeza falhou: ${PROVOCADA('delete')}`), c.stderr)
  igual('Ctrl+C com o apagar falhando: a seguinte recupera e confere tudo', (await nada(CENARIO)).falhas, [])

  contador.em('morta')
  guardarFichas()
  await CENARIO.criar()
  sqlDescartavel("update app.admin_equipe set ativo = false where email = 'moderacao_teste@teste.local'; select app.sincronizar_perfil_admin((select id from auth.users where email = 'moderacao_teste@teste.local'), false)")
  esconderSemente()
  porFalha('delete')
  igual('morta: a seguinte recupera e confere tudo', (await nada(null)).falhas, [])
  igual('morta: sem cenário, com o relógio solto e a equipe da fixture', [cenarioLigado(), relogio(), contasCertas()], [false, 'solto', true])

  contador.em('relógio de propósito')
  await fixar()
  let vista
  try {
    igual('relógio fixado antes: a prova parte da hora real e não reprova', [(await rodarPartes(criarConferencia(), { hora() { vista = relogio() } })).falhas, vista], [[], 'solto'])
    igual('relógio fixado antes: volta a ficar fixado', relogio(), AGORA_FIXA)
    guardarFichas()
    await soltar()
    igual('relógio fixado antes, prova morta: a seguinte recupera', (await nada(null)).falhas, [])
    igual('relógio fixado antes, prova morta: volta a ficar fixado', relogio(), AGORA_FIXA)
    igual('relógio fixado antes: a prova com cenário também o devolve', [(await nada(CENARIO)).falhas, relogio()], [[], AGORA_FIXA])
  } finally { await soltar() }
  const m = filho('morrer')
  igual('morta com o relógio fixado por ela: ele ficou fixo', [m.status === 0, relogio()], [false, AGORA_FIXA])
  igual('morta com o relógio fixado por ela: a seguinte o solta', [(await nada(null)).falhas, relogio()], [[], 'solto'])
  marcarRelogio(horaDeAntes) // a morta deixou a marca dela no lugar da nossa

  contador.em('uma por vez')
  await CENARIO.criar()
  try {
    for (const [nome, c] of [['sem cenário', null], ['com cenário', CENARIO]]) {
      igual(`cenário ligado à mão, prova ${nome}: recusa`, await erroDe(nada(c)), 'O cenário da Moderação está ligado: rode admin-v1:casos-moderacao -- apagar antes.')
      igual(`cenário ligado à mão, prova ${nome}: ele continua, com o relógio dele`, [cenarioLigado(), relogio()], [true, AGORA_FIXA])
    }
  } finally { await CENARIO.apagar() }
  const outra = spawnSync(process.execPath, [fileURLToPath(import.meta.url), 'outra'], { encoding: 'utf8' })
  igual('duas ao mesmo tempo: a segunda recusa', [outra.status, outra.stderr.trim()], [1, 'Outra prova está usando a pilha descartável: espere ela acabar.'])
}
const filho = (qual) => spawnSync(process.execPath, [fileURLToPath(import.meta.url), qual], { encoding: 'utf8', env: ambienteDoFilho() })
// O processo filho da prova 9: fixa o relógio como a parte de cima, e morre.
async function morrer() {
  marcarRelogio(relogio())
  await fixar()
  process.kill(process.pid, 'SIGKILL')
}

// O processo filho da prova 7: a parte recebe um Ctrl+C, e o apagar do fim falha.
const interrompida = () => rodarPartes(criarConferencia(), {
  async parte() {
    porFalha('delete')
    process.emit('SIGINT')
    await new Promise((r) => setTimeout(r, 200))
    throw new ErroCurto('interrompida')
  },
}, undefined, CENARIO)

if (ehPrincipal(import.meta.url)) {
  rodar(async () => {
    if (process.argv[2] === 'interrompida') return interrompida()
    if (process.argv[2] === 'morrer') return morrer()
    if (process.argv[2] === 'outra') return nada(null)
    await comTrava(async () => {
      await recuperar()
      horaDeAntes = relogio()
      marcarRelogio(horaDeAntes)
      await soltar()
      try { await limpeza() } finally { await porRelogio(horaDeAntes); desmarcarRelogio() }
    })
    console.log(`Limpeza: ${contador.total} conferências, ${contador.falhas.length} falhas.`)
    if (contador.falhas.length) throw new ErroCurto('A prova da limpeza reprovou.')
  })
}
