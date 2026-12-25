// admin-v1:limpeza — a limpeza do cenário e das provas quando algo falha no meio, com falhas de verdade no banco da pilha
// descartável (um gatilho que recusa a escrita). Em cada caso: chega a quem chamou o erro certo, e o relógio fica solto.
// 1. `criar` sem a semente. 2. `criar` com erro no SQL. 3. `apagar` com erro no SQL.
// 4. A parte de uma prova falha, e depois o `apagar` também: o erro que aparece é o da parte, e guarda.desfazer() roda.
// 5. Só o `apagar` falha dentro de desfazer: o erro que aparece é o dele, e guarda.desfazer() roda.
// 6. Uma espera que ninguém aguarda falha solta: não derruba o processo antes da limpeza, e reprova a prova.
// Depois de cada um, sem a falha, a execução seguinte recupera e confere o banco inteiro.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { CENARIO, ULTIMO_PROTOCOLO } from '../casos-moderacao.mjs'
import { ehPrincipal, ErroCurto, rodar, sqlDescartavel } from '../comum.mjs'
import { criarConferencia, rodarPartes } from './apoio.mjs'

const contador = criarConferencia()
const { conferir, igual } = contador
const relogio = () => sqlDescartavel("select coalesce(nullif(current_setting('app.agora_teste', true), ''), 'solto')")
const erroDe = (promessa) => promessa.then(() => 'nenhum erro', (e) => e.message)

// Recusa toda inserção ou exclusão em public.problemas, com esta mensagem.
const tirarFalha = () => sqlDescartavel('drop trigger if exists prova_falha on public.problemas; drop function if exists public.prova_falha();')
const porFalha = (quando) => sqlDescartavel(`create or replace function public.prova_falha() returns trigger language plpgsql as $$ begin raise exception 'falha provocada (${quando})'; end $$;
create or replace trigger prova_falha before ${quando} on public.problemas for each statement execute function public.prova_falha();`)
const PROVOCADA = (quando) => `Erro no banco descartável: ERROR:  falha provocada (${quando})`

// A semente "some" para quem a procura pelo último protocolo. O protocolo é imutável: os gatilhos ficam de fora, só aqui.
const trocarProtocolo = (de, para) => sqlDescartavel(`begin; set local session_replication_role = replica; update public.problemas set protocolo = ${para} where protocolo = ${de}; commit;`, { usuario: 'supabase_admin' })

async function limpeza() {
  contador.em('criar')
  trocarProtocolo(ULTIMO_PROTOCOLO, -1)
  try {
    conferir('sem a semente: o erro diz o que falta', (await erroDe(CENARIO.criar())).startsWith('Faltam a semente ou as contas de teste'))
    igual('sem a semente: relógio solto', relogio(), 'solto')
    const r = spawnSync(process.execPath, [fileURLToPath(new URL('../casos-moderacao.mjs', import.meta.url)), 'criar'], { encoding: 'utf8' })
    igual('sem a semente, pelo comando: sai com erro, e relógio solto', [r.status, relogio()], [1, 'solto'])
  } finally { trocarProtocolo(-1, ULTIMO_PROTOCOLO) }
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
    const r = await rodarPartes(criarConferencia(), { nada() {} }, undefined, CENARIO)
    igual(`${nome}: a execução seguinte recupera e confere tudo`, r.falhas, [])
    igual(`${nome}: nada do cenário fica`, sqlDescartavel(`select count(*) from public.problemas where protocolo > ${ULTIMO_PROTOCOLO}`), '0')
  }
  contador.em('espera solta')
  igual('espera solta: o erro dela chega', await erroDe(prova('ninguém esperou', { solta: true })), 'ninguém esperou')
  igual('espera solta: relógio solto e guarda.desfazer() rodou', [relogio(), texto()], ['solto', original])
}

if (ehPrincipal(import.meta.url)) {
  rodar(async () => {
    tirarFalha()
    await rodarPartes(criarConferencia(), { nada() {} }) // recupera o que uma prova interrompida deixou, e a equipe
    await limpeza()
    console.log(`Limpeza: ${contador.total} conferências, ${contador.falhas.length} falhas.`)
    if (contador.falhas.length) throw new ErroCurto('A prova da limpeza reprovou.')
  })
}
