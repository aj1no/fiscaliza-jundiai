// As falhas que admin-v1:limpeza provoca no banco da pilha descartável, e como saem. Morta no meio, ela as deixa: toda prova
// que devolve o banco (comBancoDeVolta) começa por recuperarFalhas().
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { ULTIMO_PROTOCOLO } from '../casos-moderacao.mjs'
import { DIR_TRABALHO, ErroCurto, PORTAS, sqlDescartavel } from '../comum.mjs'
import { porRelogio } from '../relogio.mjs'
import { pilhaAtual } from './guarda.mjs'

// ===== uma prova por vez =====
// Duas ao mesmo tempo mudariam o mesmo banco e o mesmo arquivo da guarda. A trava é uma porta ocupada em 127.0.0.1: o
// sistema a solta quando o processo acaba, também morto à força. O filho que a própria prova abre (FILHO) entra com ela.
const FILHO = 'JDO_PROVA_DE'
export const ambienteDoFilho = () => ({ ...process.env, [FILHO]: String(process.pid) })
let travas = 0
let porta = null
export async function comTrava(fazer) {
  if (!travas && process.env[FILHO] !== String(process.ppid)) {
    const s = createServer()
    await new Promise((ok, erro) => {
      s.once('error', (e) => erro(new ErroCurto(e.code === 'EADDRINUSE' ? 'Outra prova está usando a pilha descartável: espere ela acabar.' : `trava das provas (porta ${PORTAS.provas}): ${e.message}`)))
      s.listen({ port: PORTAS.provas, host: '127.0.0.1', exclusive: true }, ok)
    })
    s.unref()
    porta = s
  }
  travas++
  try { return await fazer() } finally {
    if (!--travas && porta) { const s = porta; porta = null; await new Promise((ok) => s.close(ok)) }
  }
}

// ===== o relógio que a própria prova da limpeza fixa =====
// Ele imita alguém que o fixou de propósito, e a guarda o devolveria assim. A marca diz como ele estava antes: a execução
// seguinte a uma morte o acerta por ela. A desta execução não conta.
const ARQUIVO_RELOGIO = join(DIR_TRABALHO, 'relogio-da-prova.json')
const EU = randomUUID()
export const marcarRelogio = (hora) => writeFileSync(ARQUIVO_RELOGIO, JSON.stringify({ hora, de: EU, pilha: pilhaAtual() }) + '\n')
export const desmarcarRelogio = () => rmSync(ARQUIVO_RELOGIO, { force: true })
export async function recuperarRelogio() {
  if (!existsSync(ARQUIVO_RELOGIO)) return
  const { hora, de, pilha } = JSON.parse(readFileSync(ARQUIVO_RELOGIO, 'utf8'))
  if (de === EU) return
  if (pilha === pilhaAtual()) await porRelogio(hora)
  desmarcarRelogio()
  console.log('A prova da limpeza foi interrompida: o relógio voltou a ficar como antes dela.')
}

// Recusa toda inserção ou exclusão em public.problemas, com esta mensagem.
export const tirarFalha = () => sqlDescartavel('drop trigger if exists prova_falha on public.problemas; drop function if exists public.prova_falha();')
export const porFalha = (quando) => sqlDescartavel(`create or replace function public.prova_falha() returns trigger language plpgsql as $$ begin raise exception 'falha provocada (${quando})'; end $$;
create or replace trigger prova_falha before ${quando} on public.problemas for each statement execute function public.prova_falha();`)

// A semente "some" para quem a procura pelo último protocolo. O protocolo é imutável: os gatilhos ficam de fora, só aqui.
const trocarProtocolo = (de, para) => sqlDescartavel(`begin; set local session_replication_role = replica; update public.problemas set protocolo = ${para} where protocolo = ${de}; commit;`, { usuario: 'supabase_admin' })
export const esconderSemente = () => trocarProtocolo(ULTIMO_PROTOCOLO, -1)
export const mostrarSemente = () => trocarProtocolo(-1, ULTIMO_PROTOCOLO)

export function recuperarFalhas() {
  const [falha, escondida] = sqlDescartavel("select (select count(*) from pg_proc where proname = 'prova_falha') || '/' || (select count(*) from public.problemas where protocolo = -1)").split('/')
  if (falha !== '0') tirarFalha()
  if (escondida !== '0') {
    mostrarSemente()
    // Um `apagar` nesse meio-tempo teria acertado a sequência pelo protocolo anterior.
    sqlDescartavel("select setval('public.problemas_protocolo_seq', (select max(protocolo) from public.problemas))")
  }
  if (falha !== '0' || escondida !== '0') console.log('A prova da limpeza foi interrompida: a falha provocada saiu, e o último protocolo da semente está no lugar.')
}
