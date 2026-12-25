// As falhas que admin-v1:limpeza provoca no banco da pilha descartável, e como saem. Morta no meio, ela as deixa: toda prova
// que devolve o banco (comBancoDeVolta) começa por recuperarFalhas().
import { ULTIMO_PROTOCOLO } from '../casos-moderacao.mjs'
import { sqlDescartavel } from '../comum.mjs'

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
