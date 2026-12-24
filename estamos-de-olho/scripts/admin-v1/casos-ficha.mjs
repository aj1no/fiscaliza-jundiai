// admin-v1:casos-ficha — o que a semente não tem e a ficha precisa mostrar, só na pilha descartável: fotos
// (imagens sintéticas), dois relatos, relato oculto, foto que falta no bucket, conta excluída, recusada, expirada,
// nota e acompanhamento. Recusa, nota e acompanhamento passam pelas RPCs, com a sessão da conta de teste, para a
// auditoria registrar. Pode repetir: cada caso é regravado no mesmo lugar. Para voltar à semente limpa, recrie a
// pilha (admin-v1:ambiente -- recriar).
import { randomUUID } from 'node:crypto'
import { cliente, ehPrincipal, ErroCurto, lit, rodar, sqlDescartavel, statusDescartavel } from './comum.mjs'
import { abrirNavegador, entrar, lerContas } from './previa.mjs'

// Protocolos do dia da captura 07 (página 1 da lista), um caso em cada. A recusada e a expirada ficam nas páginas seguintes.
export const CASOS = Object.freeze({
  foto: 43817, // o da captura 08: em validação, uma foto
  doisRelatos: 43815,
  oculto: 43814,
  contaExcluida: 43813,
  fotoAusente: 43811,
  comNota: 43810,
  recusada: 43799, // na fila de análise: a recusa passa por admin_decidir_analise
  expirada: 43805,
})

// JPEG desenhado aqui, sem nenhuma foto de verdade: chão com um buraco e a palavra TESTE.
async function desenhar(quantas) {
  const nav = await abrirNavegador('chrome')
  try {
    const page = await nav.newPage()
    const urls = await page.evaluate((n) => Array.from({ length: n }, (_, i) => {
      const c = Object.assign(document.createElement('canvas'), { width: 1200, height: 900 })
      const x = c.getContext('2d')
      x.fillStyle = ['#8b9296', '#a3967f'][i % 2]; x.fillRect(0, 0, 1200, 900)
      x.fillStyle = '#e9e4d8'; x.fillRect(0, 700, 1200, 40)
      x.fillStyle = '#3f3a36'; x.beginPath(); x.ellipse(600, 420, 330, 170, 0.1, 0, 7); x.fill()
      x.fillStyle = '#fff'; x.font = 'bold 90px sans-serif'; x.textAlign = 'center'; x.fillText('TESTE ' + (i + 1), 600, 450)
      return c.toDataURL('image/jpeg', 0.85)
    }), quantas)
    return urls.map((u) => Buffer.from(u.split(',')[1], 'base64'))
  } finally { await nav.close() }
}

const doProblema = (n) => `(select id from public.problemas where protocolo = ${n})`
const primeiroRelato = (n) => `(select id from public.relatos where problema_id = ${doProblema(n)} order by criado_em, ordem limit 1)`

export async function criarCasos() {
  const s = statusDescartavel()
  const servico = cliente(s.url, s.service)
  const C = CASOS
  const fotos = await desenhar(2)
  const nome = (n, i = 0) => `caso-${n}-${i}.jpg`
  for (const [caminho, bytes] of [[nome(C.foto), fotos[0]], [nome(C.doisRelatos), fotos[0]], [nome(C.doisRelatos, 1), fotos[1]], [nome(C.oculto), fotos[1]], [nome(C.contaExcluida), fotos[0]], [nome(C.comNota), fotos[1]]]) {
    const { error } = await servico.storage.from('fotos').upload(caminho, bytes, { contentType: 'image/jpeg', upsert: true })
    if (error) throw new ErroCurto(`foto ${caminho}: ${error.message}`)
  }
  const comFoto = (n) => `update public.relatos set foto_path = ${lit(nome(n))} where id = ${primeiroRelato(n)};`
  sqlDescartavel(`begin;
${[C.foto, C.doisRelatos, C.oculto, C.contaExcluida, C.fotoAusente, C.comNota].map(comFoto).join('\n')}
update public.relatos set oculto = true where id = ${primeiroRelato(C.oculto)};
update public.perfis set excluido = true, apelido = null where id = (select usuario_id from public.relatos where id = ${primeiroRelato(C.contaExcluida)});
insert into public.relatos (problema_id, ciclo, usuario_id, categoria, ponto, descricao, foto_path, criado_em)
  select r.problema_id, r.ciclo, (select p.id from public.perfis p where p.apelido like 'conta_%' and not p.excluido and p.id <> r.usuario_id order by p.id limit 1),
         r.categoria, r.ponto, 'Passei hoje e continua igual.', ${lit(nome(C.doisRelatos, 1))}, r.criado_em + interval '20 minutes'
    from public.relatos r where r.id = ${primeiroRelato(C.doisRelatos)} on conflict do nothing;
insert into public.eventos (problema_id, ciclo, tipo, criado_em)
  select id, ciclo_atual, 'expirado', criado_em + interval '1 hour' from public.problemas where protocolo = ${C.expirada} and status <> 'expirado';
update public.problemas set status = 'expirado', em_analise = false, analise_motivo = null where protocolo = ${C.expirada};
commit;`)

  const contas = lerContas()
  const sessao = await entrar(contas.gestao_teste)
  const membro = cliente(s.url, s.anon)
  await membro.auth.setSession({ access_token: sessao.access_token, refresh_token: sessao.refresh_token })
  const chamar = async (rpc, args) => {
    const { error } = await membro.rpc(rpc, args)
    if (error) throw new ErroCurto(`${rpc}: ${error.message}`)
  }
  const id = (n) => sqlDescartavel(`select id from public.problemas where protocolo = ${n}`)
  if (sqlDescartavel(`select em_analise from public.problemas where protocolo = ${C.recusada}`) === 't') {
    await chamar('admin_decidir_analise', { p_problema: id(C.recusada), p_aprovar: false })
  }
  if (sqlDescartavel(`select count(*) from app.admin_notas where problema_id = ${doProblema(C.comNota)}`) === '0') {
    await chamar('admin_nota_adicionar', { p_problema: id(C.comNota), p_texto: 'Pedir confirmação do local.\nConferir na próxima ronda.', p_operacao: randomUUID() })
  }
  await chamar('admin_acompanhar', { p_problema: id(C.comNota), p_ligado: true, p_operacao: randomUUID() })
  return C
}

if (ehPrincipal(import.meta.url)) {
  rodar(async () => {
    for (const [caso, n] of Object.entries(await criarCasos())) console.log(`${caso}: JO-${n}`)
  })
}
