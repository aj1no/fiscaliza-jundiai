// admin-v1:semear [--aplicar] — dados de prova do painel, tirados do próprio gerador do kit.
// 1. Abre $KIT/referencia/painel/index.html (servido pelo servir.mjs do kit, importado: porta livre)
//    no Playwright de web/node_modules, com o relógio do navegador fixo em 22/12/2026 15h30 e o
//    fuso America/Sao_Paulo. O dash.js é servido por page.route com ";window.__db=db…" no fim:
//    o kit não muda no disco. O gerador é o do kit (semente 2026, LCG de Lehmer).
// 2. Traduz os registros para linhas do esquema real, com uuids derivados (uuid v5 sobre
//    "jdo-admin-v1:<tipo>:<id>"), protocolos iguais aos do kit e horários absolutos.
// 3. Grava scripts/admin-v1/semente.sql (git-ignorado) e o SHA-256. Duas execuções dão o mesmo hash.
// 4. Com --aplicar, roda a semente na pilha descartável (nunca na pilha de uso) e envia as fotos sintéticas
//    (fotos-prova.mjs), uma por categoria, para o bucket privado dela.
// As diferenças forçadas pelas regras reais estão em docs/admin-v1/divergencias.md.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { FOTO_DA_CATEGORIA, enviarFotos } from './fotos-prova.mjs'
import { AQUI, ehPrincipal, ErroCurto, exigirKit, lerAmbiente, portaProibida, rodar, sqlDescartavel, WEB } from './comum.mjs'

export const ARQUIVO_SEMENTE = join(AQUI, 'semente.sql')
export const ARQUIVO_HASH = join(AQUI, 'semente.sql.sha256')

// ===== relógio e calendário =====
export const AGORA_ISO = '2026-12-22T15:30:00-03:00'
export const AGORA_MS = Date.parse(AGORA_ISO)
const MIN = 60000
const HORA = 60 * MIN
const DIA = 24 * HORA
// Meia-noite de 22/12/2026 em São Paulo (UTC-3, sem horário de verão).
const MEIA_NOITE_HOJE = Date.parse('2026-12-22T00:00:00-03:00')
const MINUTOS_AGORA = 15 * 60 + 30
// Data (AAAA-MM-DD) em São Paulo de um instante.
export const diaSp = (ms) => new Date(ms - 3 * HORA).toISOString().slice(0, 10)
export const isoUtc = (ms) => new Date(ms).toISOString()

// ===== regras reais usadas na tradução (valores da config local; nenhuma é alterada) =====
export const REGRAS = Object.freeze({
  dias_expirar_pendente: 60, // 20261210000100_base.sql; app.expirar_pendentes() às 06h20 (pg_cron)
  pontos_relato: 10, // 20261210000400_relatar.sql
  pontos_pioneiro: 5,
  relatos_para_publicar: 3,
  confirmacoes_para_resolver: 3,
})

// Catálogo real (enum public.categoria), na mesma ordem das categorias do kit (dash.js:13).
export const CATEGORIAS = ['buraco', 'mato_alto', 'iluminacao', 'lixo_entulho', 'calcada', 'sinalizacao', 'arvore', 'vazamento_esgoto', 'outros']
// Regras de observação reais para os três motivos de "Contas suspeitas" do kit (dash.js:614, user % 3).
export const REGRAS_SUSPEITA = ['rajada', 'confirmacao_em_massa', 'grupinho']
// Bairros de teste: ids fora da faixa da carga OSM (1–447), só na pilha descartável (D4).
export const BAIRRO_BASE = 9001
// Contas do diretório do kit: 1–1850 (dash.js:1355) mais as das penalidades de exemplo.
export const CONTAS_KIT = 1850

// ===== uuid v5 (RFC 4122/9562) =====
// Espaço próprio das provas: uuid v5 de "jdo-admin-v1" no espaço URL.
const ESPACO_URL = '6ba7b811-9dad-11d1-80b4-00c04fd430c8'
export function uuidV5(nome, espaco) {
  const ns = Buffer.from(espaco.replaceAll('-', ''), 'hex')
  const h = createHash('sha1').update(ns).update(Buffer.from(String(nome), 'utf8')).digest()
  h[6] = (h[6] & 0x0f) | 0x50
  h[8] = (h[8] & 0x3f) | 0x80
  const x = h.subarray(0, 16).toString('hex')
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`
}
export const ESPACO = uuidV5('jdo-admin-v1', ESPACO_URL)
export const idDe = (tipo, id) => uuidV5(`jdo-admin-v1:${tipo}:${id}`, ESPACO)

// ===== leitura do kit (Playwright) =====
const requireWeb = createRequire(join(WEB, 'package.json'))

export function versaoPlaywright() {
  return requireWeb('playwright/package.json').version
}

// Servidor do próprio kit (servir.mjs importado escuta numa porta escolhida pelo sistema). Cada
// chamada importa uma instância nova; uma porta da lista proibida é descartada e trocada.
let instancias = 0
export async function servirKit(kit) {
  for (let i = 0; i < 10; i++) {
    const s = await import(`${pathToFileURL(join(kit, 'servir.mjs')).href}?instancia=${++instancias}`)
    if (!portaProibida(new URL(s.url).port)) return s
    s.stop()
  }
  throw new ErroCurto('O servidor do kit só pegou portas proibidas.')
}

// Abre o painel do kit e devolve o banco gerado. O kit é só lido.
export async function extrairKit(kit = exigirKit()) {
  const { chromium } = requireWeb('playwright')
  const servidor = await servirKit(kit)
  let navegador
  try {
    for (const channel of ['chrome', 'msedge']) {
      try { navegador = await chromium.launch({ channel, headless: true }); break } catch { /* tenta o próximo */ }
    }
    if (!navegador) throw new ErroCurto('Nem Chrome nem Edge abriram pelo Playwright.')
    const ctx = await navegador.newContext({
      locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block',
    })
    const page = await ctx.newPage()
    const erros = []
    page.on('pageerror', (e) => erros.push(String(e?.message ?? e)))
    await page.clock.setFixedTime(AGORA_ISO)
    await page.route('**/painel/dash.js', async (route) => {
      const resposta = await route.fetch()
      const corpo = await resposta.text()
      await route.fulfill({ response: resposta, body: corpo + '\n;window.__db=db;window.__kit={examplePenalties,exampleBase,descriptions,bairros,cats,coords}\n' })
    })
    await page.goto(servidor.url + 'index.html#geral')
    await page.waitForFunction(() => Array.isArray(window.__db) && window.__kit, null, { timeout: 60000 })
    const dados = await page.evaluate(() => ({
      agora: Date.now(),
      db: window.__db.map((x) => ({
        id: x.id, i: x.i, b: x.b, c: x.c, s: x.s, days: x.days, user: x.user, kind: x.kind,
        initial: x.initial, travel: Boolean(x.travel), pt: x.pt,
      })),
      penalidades: Object.values(window.__kit.examplePenalties).flat()
        .map(({ user, stamp, period, reason, action, until }) => ({ user, stamp, period, reason, action, until })),
      exampleBase: window.__kit.exampleBase,
      descricoes: window.__kit.descriptions,
      bairros: window.__kit.bairros,
      categorias: window.__kit.cats,
      centros: window.__kit.coords,
    }))
    if (erros.length) throw new ErroCurto('Erros na página do kit: ' + erros.slice(0, 3).join(' | '))
    if (dados.agora !== AGORA_MS) throw new ErroCurto('O relógio do navegador não ficou fixo.')
    const geo = JSON.parse(readFileSync(join(kit, 'referencia', 'painel', 'bairros.json'), 'utf8'))
    dados.contornos = dados.bairros.map((nome) => {
      const f = geo.features.find((g) => g.properties.nmbairro === nome.toUpperCase())
      if (!f) throw new ErroCurto(`bairros.json sem o bairro ${nome}`)
      return f.geometry
    })
    const usados = new Set(dados.bairros.map((nome) => nome.toUpperCase()))
    dados.outros = geo.features.filter((g) => !usados.has(g.properties.nmbairro)).map((g) => ({ nome: g.properties.nmbairro, contorno: g.geometry }))
    return dados
  } finally {
    await navegador?.close()
    servidor.stop()
  }
}

// ===== tradução =====
const q = (v) => (v === null || v === undefined ? 'null' : `'${String(v).replaceAll("'", "''")}'`)
const ts = (ms) => (ms === null || ms === undefined ? 'null' : `'${isoUtc(ms)}'`)
const ponto = ([x, y]) => `'SRID=4326;POINT(${x.toFixed(7)} ${y.toFixed(7)})'`
const numeroDe = (x) => Number(x.id.slice(3))

// Hora do registro igual à do kit (dash.js:519): minutos do dia derivados do número.
export const minutosDoRegistro = (x) => (numeroDe(x) * 17) % Math.max(1, x.i ? 1440 : MINUTOS_AGORA)
export const criadoEm = (x) => MEIA_NOITE_HOJE - x.i * DIA + minutosDoRegistro(x) * MIN
// Quem tem foto no kit (dash.js:515): três em cada quatro.
export const temFotoNoKit = (x) => numeroDe(x) % 4 !== 0
// Apoios ("Eu também vi") do kit (dash.js:516), com a situação inicial.
export const apoiosDoKit = (x) => (numeroDe(x) * 7 % 13) + (x.initial?.s === 1 ? 0 : 1)
// Primeira execução do app.expirar_pendentes() (06h20 em São Paulo) depois do prazo.
export function expiraEm(criado) {
  const limite = criado + REGRAS.dias_expirar_pendente * DIA
  let dia = Date.parse(diaSp(limite) + 'T06:20:00-03:00')
  if (dia <= limite) dia += DIA
  return dia
}

// Linha a linha, na ordem do kit invertida (do mais antigo ao mais novo): saída estável.
export function traduzir(dados) {
  const agora = AGORA_MS
  const registros = [...dados.db].sort((a, b) => numeroDe(a) - numeroDe(b))
  const t = { bairros: [], perfis: [], problemas: [], ciclos: [], relatos: [], eventos: [], pontos: [], vistos: [], denuncias: [], sinais: [], banidos: [] }
  const contagem = { aberto: 0, pendente: 0, resolvido: 0, expirado: 0, em_analise: 0, observacao: 0, denuncias: 0, sem_par: { duplicidade: 0, deslocamento: 0, suspensao: 0 } }
  const primeiraAcao = new Map()
  const marcar = (u, ms) => { if (!primeiraAcao.has(u) || primeiraAcao.get(u) > ms) primeiraAcao.set(u, ms) }
  const perfil = (u) => idDe('perfil', u)

  const geom = (g) => `extensions.st_multi(extensions.st_setsrid(extensions.st_geomfromgeojson(${q(JSON.stringify(g))}), 4326))`
  dados.bairros.forEach((nome, i) => {
    t.bairros.push(`(${BAIRRO_BASE + i}, ${q(nome)}, ${geom(dados.contornos[i])}, ${ponto(dados.centros[i])}, 'geojundiai')`)
  })
  // Os outros contornos que o mapa do kit pinta de "Sem dados". O kit não tem centro (nem nome no mapa) para eles.
  dados.outros.forEach(({ nome, contorno }, i) => {
    t.bairros.push(`(${BAIRRO_BASE + dados.bairros.length + i}, ${q(nome)}, ${geom(contorno)}, null, 'geojundiai')`)
  })

  for (const x of registros) {
    const n = numeroDe(x)
    const pid = idDe('problema', x.id)
    const criado = criadoEm(x)
    const cat = CATEGORIAS[x.c]
    let status = ['aberto', 'pendente', 'resolvido'][x.s]
    if (!status) throw new ErroCurto(`situação do kit desconhecida: ${x.s} em ${x.id}`)
    let expirado = null
    if (status === 'pendente' && expiraEm(criado) <= agora) { status = 'expirado'; expirado = expiraEm(criado) }
    const resolvido = status === 'resolvido' ? Math.min(criado + x.days * DIA, agora) : null
    const publicado = ['aberto', 'resolvido'].includes(status)
      ? Math.min(criado + (30 + (n % 90)) * MIN, resolvido ?? agora, agora) : null
    const analise = status === 'pendente' && x.kind === 0
    contagem[status]++
    if (analise) contagem.em_analise++
    t.problemas.push(`(${q(pid)}, ${n}, ${q(cat)}, ${ponto(x.pt)}, ${BAIRRO_BASE + x.b}, ${q(status)}, ${ts(criado)}, ${ts(publicado)}, ${ts(resolvido)}, ${analise}, ${analise ? q('publicacao') : 'null'})`)
    t.ciclos.push(`(${q(pid)}, 1, ${ts(criado)}, ${ts(resolvido)}, ${resolvido ? REGRAS.confirmacoes_para_resolver : 'null'})`)
    const rid = idDe('relato', x.id)
    t.relatos.push(`(${q(rid)}, ${q(pid)}, 1, ${q(perfil(x.user))}, ${q(cat)}, ${ponto(x.pt)}, ${q(dados.descricoes[x.c])}, ${temFotoNoKit(x) ? q(FOTO_DA_CATEGORIA(cat)) : 'null'}, ${ts(criado)})`)
    marcar(x.user, criado)
    t.eventos.push(`(${q(pid)}, 1, 'relatado', ${ts(criado)})`)
    if (publicado) {
      t.eventos.push(`(${q(pid)}, 1, 'publicado', ${ts(publicado)})`)
      t.pontos.push(`(${q(idDe('ponto-relato', x.id))}, ${q(perfil(x.user))}, ${q(pid)}, 1, 'relato', ${REGRAS.pontos_relato}, ${ts(publicado)})`)
      t.pontos.push(`(${q(idDe('ponto-pioneiro', x.id))}, ${q(perfil(x.user))}, ${q(pid)}, 1, 'pioneiro', ${REGRAS.pontos_pioneiro}, ${ts(publicado)})`)
    }
    if (resolvido) t.eventos.push(`(${q(pid)}, 1, 'resolvido', ${ts(resolvido)})`)
    if (expirado) t.eventos.push(`(${q(pid)}, 1, 'expirado', ${ts(expirado)})`)

    // apoios: contas do diretório escolhidas pelo número, uma por dia, antes de agora (e da expiração)
    const fim = Math.min(agora, expirado ?? agora)
    const usados = new Set([x.user])
    for (let k = 0; k < apoiosDoKit(x); k++) {
      let u = 1 + ((n * 31 + k * 197) % CONTAS_KIT)
      while (usados.has(u)) u = (u % CONTAS_KIT) + 1
      usados.add(u)
      const quando = criado + (k + 1) * 97 * MIN
      if (quando >= fim) break
      t.vistos.push(`(${q(idDe('visto', `${x.id}:${u}`))}, ${q(pid)}, ${q(perfil(u))}, '${diaSp(quando)}', ${ts(quando)})`)
      marcar(u, quando)
    }

    // fila do kit (dash.js:607): 1 contas suspeitas, 2 denúncias, 3 duplicidades
    if (x.kind === 1) {
      contagem.observacao++
      const desde = Math.min(criado + 2 * HORA, agora)
      t.sinais.push(`(${q(idDe('sinal', x.id))}, ${q(perfil(x.user))}, ${q(REGRAS_SUSPEITA[x.user % 3])}, ${q(JSON.stringify({ origem: 'semente', protocolo: n }))}, ${ts(desde)})`)
      t.observacao ??= new Map()
      if (!t.observacao.has(x.user) || t.observacao.get(x.user) > desde) t.observacao.set(x.user, desde)
    }
    if (x.kind === 2) {
      contagem.denuncias++
      let u = 1 + ((n * 13) % CONTAS_KIT)
      if (u === x.user) u = (u % CONTAS_KIT) + 1
      const quando = Math.min(criado + 3 * HORA, agora)
      t.denuncias.push(`(${q(idDe('denuncia', x.id))}, ${q(rid)}, ${q(perfil(u))}, ${q('Moradores indicaram que a descrição não corresponde ao local.')}, ${ts(quando)})`)
      marcar(u, quando)
    }
    if (x.kind === 3) contagem.sem_par.duplicidade++
    if (x.travel) contagem.sem_par.deslocamento++
  }

  // penalidades de exemplo: banimento vira perfis.banido; suspensão espera a tabela do lote de penalidades
  const banidos = new Set()
  for (const p of dados.penalidades) {
    if (p.action === 'ban') banidos.add(p.user)
    else contagem.sem_par.suspensao++
  }
  const contas = new Set([...Array.from({ length: CONTAS_KIT }, (_, i) => i + 1), ...dados.penalidades.map((p) => p.user)])
  for (const u of [...contas].sort((a, b) => a - b)) {
    const base = primeiraAcao.get(u) ?? (agora - (31 + (u % 55)) * DIA)
    const criada = base - ((u % 55) + 1) * DIA
    const obs = t.observacao?.get(u)
    t.perfis.push(`(${q(perfil(u))}, ${q(`conta_${u}`)}, ${ts(criada)}, ${banidos.has(u)}, ${obs !== undefined}, ${ts(obs ?? null)})`)
  }

  const lote = (cabeca, linhas, tamanho = 1000) => {
    const out = []
    for (let i = 0; i < linhas.length; i += tamanho) out.push(`${cabeca}\n${linhas.slice(i, i + tamanho).join(',\n')};`)
    return out.join('\n')
  }
  const maxProtocolo = Math.max(...registros.map(numeroDe))
  const sql = [
    '-- Semente das provas do painel (Kit V1), gerada por scripts/admin-v1/semear.mjs a partir do',
    '-- gerador do kit (semente 2026, relógio 22/12/2026 15h30 America/Sao_Paulo). Só na pilha descartável.',
    'begin;',
    "set local search_path = public, extensions, app, pg_temp;",
    '-- bairros de teste (D4), ids a partir de 9001: os 12 do kit, com o contorno de bairros.json e o centro de',
    '-- busca.json, e os outros contornos do mesmo arquivo, sem ocorrências. A fonte deles é o GeoJundiaí',
    lote('insert into public.bairros (id, nome, geom, centro, fonte) values', t.bairros),
    lote('insert into public.perfis (id, apelido, criado_em, banido, em_observacao, observacao_desde) values', t.perfis),
    lote('insert into public.problemas (id, protocolo, categoria, ponto, bairro_id, status, criado_em, publicado_em, resolvido_em, em_analise, analise_motivo) values', t.problemas),
    `select setval('public.problemas_protocolo_seq', ${maxProtocolo});`,
    lote('insert into public.ciclos (problema_id, numero, inicio, fim, limiar_resolucao) values', t.ciclos),
    lote('insert into public.relatos (id, problema_id, ciclo, usuario_id, categoria, ponto, descricao, foto_path, criado_em) values', t.relatos),
    lote('insert into public.eventos (problema_id, ciclo, tipo, criado_em) values', t.eventos),
    lote('insert into public.pontos_lancamentos (id, usuario_id, problema_id, ciclo, tipo, pontos, criado_em) values', t.pontos),
    lote('insert into public.vistos (id, problema_id, usuario_id, dia, criado_em) values', t.vistos),
    lote('insert into public.denuncias (id, relato_id, usuario_id, motivo, criado_em) values', t.denuncias),
    lote('insert into public.sinais_suspeita (id, usuario_id, regra, detalhe, criado_em) values', t.sinais),
    'commit;',
    '',
  ].join('\n')
  const resumo = {
    registros: registros.length,
    ultimos30: registros.filter((x) => x.i <= 29).length,
    bairros: t.bairros.length, perfis: t.perfis.length, problemas: t.problemas.length, relatos: t.relatos.length, com_foto: registros.filter(temFotoNoKit).length,
    eventos: t.eventos.length, pontos: t.pontos.length, vistos: t.vistos.length, denuncias: t.denuncias.length,
    sinais: t.sinais.length, banidos: banidos.size, ...contagem,
  }
  return { sql, resumo }
}

export const sha256 = (texto) => createHash('sha256').update(texto).digest('hex')

export async function gerar({ kit = exigirKit(), gravar = true } = {}) {
  const dados = await extrairKit(kit)
  const { sql, resumo } = traduzir(dados)
  const hash = sha256(sql)
  if (gravar) {
    writeFileSync(ARQUIVO_SEMENTE, sql)
    writeFileSync(ARQUIVO_HASH, `${hash}  semente.sql\n`)
  }
  return { hash, resumo, bytes: Buffer.byteLength(sql) }
}

// Aplica a semente na pilha descartável. Recusa se ela já tiver problemas (use "recriar").
export function aplicar(sql = readFileSync(ARQUIVO_SEMENTE, 'utf8')) {
  lerAmbiente()
  const ja = Number(sqlDescartavel('select count(*) from public.problemas'))
  if (ja > 0) throw new ErroCurto(`A pilha descartável já tem ${ja} problemas. Rode "admin-v1:ambiente recriar" antes.`)
  const inicio = Date.now()
  sqlDescartavel(sql)
  const conferencia = sqlDescartavel(`select json_build_object(
    'problemas', (select count(*) from public.problemas),
    'ultimos30', (select count(*) from public.problemas where criado_em >= timestamptz '2026-12-22 00:00-03' - interval '29 days'),
    'por_status', (select json_object_agg(status, n) from (select status, count(*) n from public.problemas group by 1 order by 1) s),
    'em_analise', (select count(*) from public.problemas where em_analise),
    'fora_da_area', (select count(*) from public.problemas where not app.dentro_da_area(ponto)),
    'fora_do_bairro', (select count(*) from public.problemas p join public.bairros b on b.id = p.bairro_id where not extensions.st_covers(b.geom, p.ponto::extensions.geometry)),
    'relatos', (select count(*) from public.relatos), 'com_foto', (select count(foto_path) from public.relatos), 'vistos', (select count(*) from public.vistos),
    'perfis', (select count(*) from public.perfis), 'denuncias', (select count(*) from public.denuncias),
    'sinais', (select count(*) from public.sinais_suspeita), 'em_observacao', (select count(*) from public.perfis where em_observacao),
    'banidos', (select count(*) from public.perfis where banido),
    'protocolos', (select min(protocolo) || '-' || max(protocolo) from public.problemas),
    'proximo_protocolo', (select last_value + 1 from public.problemas_protocolo_seq))`)
  return { segundos: Math.round((Date.now() - inicio) / 1000), conferencia: JSON.parse(conferencia) }
}

if (ehPrincipal(import.meta.url)) {
  rodar(async () => {
    const aplicarTambem = process.argv.includes('--aplicar')
    if (aplicarTambem) lerAmbiente()
    console.log(`Playwright ${versaoPlaywright()}`)
    const { hash, resumo, bytes } = await gerar()
    console.log(`semente.sql: ${bytes} bytes, SHA-256 ${hash}`)
    console.log(JSON.stringify(resumo))
    if (aplicarTambem) {
      // As fotos vão primeiro: se o envio falhar, o banco ainda está vazio, e basta repetir o comando.
      await enviarFotos(CATEGORIAS)
      const r = aplicar()
      console.log(`Aplicada na pilha descartável em ${r.segundos} s: ${JSON.stringify(r.conferencia)}`)
    }
  })
}
