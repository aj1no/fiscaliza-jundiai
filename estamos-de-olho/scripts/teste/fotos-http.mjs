// teste:fotos — prova por HTTP o comportamento do Storage local com o bucket `fotos` privado.
// Usa as contas de teste:criar (scripts/teste/.contas.json; a senha nunca é impressa).
// Cada passo imprime "OK"; na primeira falha, limpa o que criou e sai com código 1.
// No fim apaga tudo o que criou (objetos pela API do Storage, linhas pelo psql): é repetível.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { ambienteLocal, cliente, ErroCurto, lit, rodar, sql } from './comum.mjs'

const ARQUIVO_CONTAS = new URL('./.contas.json', import.meta.url)
const CONTA_A = 'bia_teste@teste.local'
// marca nos relatos deste teste, para achar sobras de uma execução interrompida
const MARCA = 'teste:fotos (prova HTTP do Storage)'
// JPEG 8x8 válido (632 bytes), gerado uma vez e fixo aqui: sem dependência nova
const JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1R'
  + 'V19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2Nj'
  + 'Y2NjY2NjY2NjY2NjY2P/wAARCAAIAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAA'
  + 'AgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6'
  + 'Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXG'
  + 'x8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREA'
  + 'AgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5'
  + 'OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPE'
  + 'xcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwCSiiivGPWP/9k=',
  'base64',
)

// recusa pela política de envio (e não por outro erro qualquer)
const RECUSA_RLS = /row-level security/i

function lerConta(email) {
  if (!existsSync(ARQUIVO_CONTAS)) {
    throw new ErroCurto('Faltam as contas de teste. Rode antes: npm run teste:criar')
  }
  const { senha, contas } = JSON.parse(readFileSync(ARQUIVO_CONTAS, 'utf8'))
  if (!senha || !contas?.some((c) => c.email === email)) {
    throw new ErroCurto(`A conta ${email} não está em scripts/teste/.contas.json. Rode: npm run teste:criar`)
  }
  return { email, senha }
}

// Centro de um bairro dentro de Jundiaí sem nenhum problema a menos de 1 km
// (longe dos dados de teste e de qualquer outro relato).
function pontoLivre() {
  const l = sql(`
select ST_Y(b.centro::geometry) || ' ' || ST_X(b.centro::geometry)
  from public.bairros b
 where b.centro is not null and app.dentro_da_area(b.centro)
   and not exists (select 1 from public.problemas p where ST_DWithin(p.ponto, b.centro, 1000))
 order by b.id desc
 limit 1`)
  if (!l) throw new ErroCurto('Nenhum bairro livre dentro da área para o teste de fotos.')
  const [lat, lng] = l.split(' ').map(Number)
  return { lat, lng }
}

// Apaga sobras de uma execução interrompida: problemas com relato marcado da conta A e os
// arquivos da conta A que nenhum relato usa.
async function limparSobras(servico, uid) {
  sql(`
begin;
delete from public.problemas pr
 where exists (select 1 from public.relatos r
                where r.problema_id = pr.id and r.usuario_id = ${lit(uid)}::uuid and r.descricao = ${lit(MARCA)});
commit;`)
  const sobras = sql(`
select o.name from storage.objects o
 where o.bucket_id = 'fotos' and o.owner_id = ${lit(uid)}
   and not exists (select 1 from public.relatos r where r.foto_path = o.name)`)
    .split(/\r?\n/).filter(Boolean)
  await remover(servico, sobras)
  return sobras.length
}

async function remover(servico, paths) {
  for (let i = 0; i < paths.length; i += 100) {
    const lote = paths.slice(i, i + 100)
    const { error } = await servico.storage.from('fotos').remove(lote)
    if (error) throw new ErroCurto(`Storage remove: ${error.message}`)
  }
  if (paths.length) {
    sql(`delete from public.fotos_retencao where path in (${paths.map(lit).join(', ')});`)
  }
}

async function main() {
  const env = ambienteLocal()
  const { email, senha } = lerConta(CONTA_A)
  const anon = cliente(env.url, env.anon)
  const servico = cliente(env.url, env.service)
  const a = cliente(env.url, env.anon)
  const login = await a.auth.signInWithPassword({ email, password: senha })
  if (login.error) throw new ErroCurto(`entrar ${email}: ${login.error.message}`)
  const uid = login.data.user.id

  const sobras = await limparSobras(servico, uid)
  if (sobras) console.log(`Sobras de uma execução anterior apagadas: ${sobras} arquivo(s).`)

  const criados = [] // paths enviados com sucesso, para apagar no fim
  let problema = null
  const subir = async (path) => {
    // as mesmas opções do app (telas/relatar.js): cache de no máximo 600 s, a validade da URL
    const r = await a.storage.from('fotos').upload(path, JPEG, { contentType: 'image/jpeg', cacheControl: '600', upsert: false })
    if (!r.error) criados.push(path)
    return r
  }
  const assinarAnon = (path) => anon.storage.from('fotos').createSignedUrl(path, 600)
  const semUrl = (r) => Boolean(r.error) || !r.data?.signedUrl

  let n = 0
  const passo = async (nome, fn) => {
    n++
    try {
      await fn()
    } catch (e) {
      throw new ErroCurto(`FALHOU ${n}. ${nome}: ${e?.message ?? e}`)
    }
    console.log(`OK ${n}. ${nome}`)
  }

  try {
    const foto = `${randomUUID()}.jpg`
    let urlAntesDeOcultar = null

    await passo('conta A sobe <uuid>.jpg e relata com a foto (pendente)', async () => {
      const up = await subir(foto)
      assert.equal(up.error, null, `upload: ${up.error?.message}`)
      const p = pontoLivre()
      const { data, error } = await a.rpc('relatar', {
        p_categoria: 'buraco', p_lat: p.lat, p_lng: p.lng, p_user_lat: p.lat, p_user_lng: p.lng,
        p_descricao: MARCA, p_foto_path: foto, p_problema_id: null, p_precisao_m: 12,
      })
      assert.equal(error, null, `relatar: ${error?.message}`)
      problema = data
      const status = sql(`select status from public.problemas where id = ${lit(problema)}::uuid`)
      assert.equal(status, 'pendente')
    })

    await passo('anon não consegue assinar a foto de um pendente', async () => {
      assert.ok(semUrl(await assinarAnon(foto)), 'anon recebeu URL de foto pendente')
    })

    await passo('publicado: anon assina e o GET dá 200 image/jpeg, com cache de até 600 s', async () => {
      sql(`update public.problemas set status = 'aberto', publicado_em = now() where id = ${lit(problema)}::uuid;`)
      const r = await assinarAnon(foto)
      assert.equal(r.error, null, `assinar: ${r.error?.message}`)
      assert.ok(r.data?.signedUrl, 'sem URL assinada')
      const res = await fetch(r.data.signedUrl)
      assert.equal(res.status, 200)
      assert.match(res.headers.get('content-type') ?? '', /^image\/jpeg/)
      const corpo = Buffer.from(await res.arrayBuffer())
      assert.ok(corpo.equals(JPEG), 'conteúdo diferente do enviado')
      // O arquivo guarda o cache pedido no envio. O Storage local (arquivo em disco) não repete o
      // cache-control na resposta assinada e manda só expires (o fim da URL); o hospedado repete.
      // Com cache-control, max-age não passa de 600; sem ele, expires não passa de 600 s.
      const meta = sql(`select metadata ->> 'cacheControl' from storage.objects where bucket_id = 'fotos' and name = ${lit(foto)}`)
      assert.equal(meta, 'max-age=600', `cacheControl gravado: "${meta}"`)
      const cache = res.headers.get('cache-control')
      if (cache) {
        const maxAge = /max-age=(\d+)/.exec(cache)
        assert.ok(maxAge, `cache-control sem max-age: "${cache}"`)
        assert.ok(Number(maxAge[1]) <= 600, `cache-control com max-age acima de 600: "${cache}"`)
      } else {
        const expira = Date.parse(res.headers.get('expires') ?? '')
        const agora = Date.parse(res.headers.get('date') ?? '')
        assert.ok(Number.isFinite(expira) && Number.isFinite(agora), 'resposta sem cache-control e sem expires/date')
        assert.ok(expira - agora <= 600_000, `expires ${expira - agora} ms depois de date`)
      }
      urlAntesDeOcultar = r.data.signedUrl
    })

    await passo('URL assinada por 1 s deixa de abrir depois de expirar', async () => {
      const r = await anon.storage.from('fotos').createSignedUrl(foto, 1)
      assert.equal(r.error, null, `assinar: ${r.error?.message}`)
      assert.ok(r.data?.signedUrl, 'sem URL assinada')
      await new Promise((ok) => setTimeout(ok, 2500))
      const res = await fetch(r.data.signedUrl)
      await res.arrayBuffer()
      assert.notEqual(res.status, 200, 'URL vencida ainda abriu')
    })

    await passo('o endereço público antigo não abre', async () => {
      const res = await fetch(`${env.url}/storage/v1/object/public/fotos/${foto}`)
      await res.arrayBuffer()
      assert.notEqual(res.status, 200)
    })

    await passo('relato ocultado: nova assinatura de anon falha; a URL já emitida segue abrindo até vencer (janela de 10 min)', async () => {
      // equivalente ao admin_ocultar para a política (as RPCs de admin pedem aal2)
      sql(`update public.relatos set oculto = true where foto_path = ${lit(foto)};`)
      assert.ok(semUrl(await assinarAnon(foto)), 'anon recebeu URL de foto oculta')
      // Risco registrado no desenho: a URL assinada antes de ocultar vale até expirar (600 s).
      // Este GET documenta essa janela; não é o comportamento desejado, é o limite conhecido.
      const res = await fetch(urlAntesDeOcultar)
      await res.arrayBuffer()
      assert.equal(res.status, 200, 'a URL emitida antes de ocultar parou de abrir (a janela mudou?)')
    })

    await passo('upload em <uid-da-conta>/<uuid>.jpg é recusado', async () => {
      const up = await subir(`${uid}/${randomUUID()}.jpg`)
      assert.ok(up.error, 'upload na pasta da conta foi aceito')
      assert.match(up.error.message, RECUSA_RLS)
    })

    await passo('órfã (upload sem relato) não é assinável por anon', async () => {
      const orfa = `${randomUUID()}.jpg`
      const up = await subir(orfa)
      assert.equal(up.error, null, `upload: ${up.error?.message}`)
      assert.ok(semUrl(await assinarAnon(orfa)), 'anon recebeu URL de órfã')
    })

    await passo('limite diário: completa o dia e o upload seguinte é recusado', async () => {
      const limite = Number(sql(`select valor from public.config where chave = 'fotos_por_dia'`))
      assert.equal(limite, 20)
      const existentes = Number(sql(`
select count(*) from storage.objects
 where bucket_id = 'fotos' and owner_id = ${lit(uid)} and created_at > now() - interval '24 hours'`))
      for (let i = existentes; i < limite; i++) {
        const up = await subir(`${randomUUID()}.jpg`)
        assert.equal(up.error, null, `upload ${i + 1} de ${limite}: ${up.error?.message}`)
      }
      const excedente = await subir(`${randomUUID()}.jpg`)
      assert.ok(excedente.error, `o upload ${limite + 1} do dia foi aceito`)
      assert.match(excedente.error.message, RECUSA_RLS)
    })
  } finally {
    // linhas pelo psql (o problema leva relatos, ciclos e eventos), objetos pela API
    if (problema) {
      sql(`
begin;
delete from public.pontos_lancamentos where problema_id = ${lit(problema)}::uuid;
delete from public.problemas where id = ${lit(problema)}::uuid;
commit;`)
    }
    await remover(servico, criados)
  }
  const resto = Number(sql(`select count(*) from storage.objects where bucket_id = 'fotos' and name in (${
    criados.length ? criados.map(lit).join(', ') : "''"})`))
  assert.equal(resto, 0, 'sobrou arquivo do teste no Storage')
  console.log(`OK ${n + 1}. limpeza: ${criados.length} arquivo(s) e o problema do teste apagados`)
}

rodar(main)
