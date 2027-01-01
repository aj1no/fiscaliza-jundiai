// admin-v1:arquivos — baixa pela tela o PDF e o Excel dos relatórios, com a resposta do servidor que o Excel usou, e passa cada trio por
// conferir-arquivos.py. Os arquivos mostram o mapa: ficam na pasta temporária da pilha, nunca no repositório.
// Python com pypdf; outro executável em PYTHON. Com KIT, a estrutura também é comparada com a do kit.
import { spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { AQUI, DIR_TRABALHO, ehPrincipal, ErroCurto, lit, rodar, sqlDescartavel } from './comum.mjs'
import { abrir, baixarRelatorio, contasDeTeste, previaPronta } from './e2e/apoio.mjs'
import { comTrava } from './e2e/falhas.mjs'
import { abrirNavegador, armazenamentoCom, entrar, subirPrevia } from './previa.mjs'

export const PASTA = join(DIR_TRABALHO, 'arquivos')
const [DE, ATE] = ['2026-09-24', '2026-12-20']
const SECOES = ['overview', 'map', 'trend', 'categories', 'districts', 'compare', 'hours']
const MUITOS = 60
const TITULO = '=Acompanhamento de consertos de iluminação pública na região do Jardim São Camil'
const NOTA = '- Reunião dia 5: levar à associação de moradores. A região tem obras desde outubro, e parte dos registros pode já estar resolvida sem que alguém tenha confirmado. Conferir antes com quem registrou, rua a rua, e só então cobrar a prefeitura.'

// preparar(page): o que muda no editor. muitos: as ocorrências espalhadas por 60 bairros enquanto o caso roda.
const CASOS = {
  completo: { titulo: 'Panorama de Jundiaí', nota: '' },
  'muitos-bairros': { titulo: '+ Bairros', nota: '@todos', muitos: true },
  limite: { titulo: TITULO.padEnd(80, 'o'), nota: NOTA.padEnd(240, '.') },
  filtrado: {
    titulo: 'Só os resolvidos', nota: 'um\ndois\n\ntrês',
    async preparar(page) {
      const dois = sqlDescartavel(`select bairro_id from public.problemas where status = 'resolvido' and categoria = 'buraco' and criado_em > '${DE}' and bairro_id is not null group by 1 order by count(*) desc, 1 limit 2`).split(/\r?\n/)
      for (const [i, ids] of [[0, dois.map((b) => `sel-bairros-${b}`)], [1, ['sel-categorias-buraco']]]) {
        await page.locator('.r-choose').nth(i).locator('summary').click()
        for (const id of ids) await page.locator('#' + id).check()
        await page.keyboard.press('Escape')
      }
      await page.locator('#r-status').selectOption('resolvido')
    },
  },
  'sem-bairros': { titulo: 'Acompanhamento de consertos', nota: '', secoes: ['overview', 'map', 'compare'] }, // o mapa pede os bairros, que não aparecem
  resolucao: { titulo: 'Resolução', nota: '', secoes: ['overview', 'map', 'districts'], modo: 'resolution' },
  pontos: { titulo: 'Pontos', nota: '', secoes: ['overview', 'map'], modo: 'points' },
  calor: { titulo: 'Calor', nota: '', secoes: ['overview', 'map'], modo: 'heat' },
  'um-dia': { titulo: 'Um dia', nota: '', de: ATE },
}

async function espalhado(fazer) {
  const antes = sqlDescartavel(`select json_agg(json_build_object('id', id, 'b', bairro_id)) from public.problemas where criado_em >= '${DE} 00:00-03' and criado_em < '${ATE}'::date + interval '1 day 3 hours'`)
  try {
    sqlDescartavel(`with b as (select id, row_number() over (order by nome, id) - 1 as n from public.bairros order by nome, id limit ${MUITOS}),
      p as (select id, row_number() over (order by protocolo) as n from public.problemas where criado_em >= '${DE} 00:00-03' and criado_em < '${ATE}'::date + interval '1 day 3 hours')
      update public.problemas x set bairro_id = b.id from p join b on b.n = (p.n * p.n) % ${MUITOS + 1} where x.id = p.id`)
    return await fazer()
  } finally {
    sqlDescartavel(`update public.problemas x set bairro_id = v.b from json_to_recordset(${lit(antes)}) v(id uuid, b int) where x.id = v.id and x.bairro_id is distinct from v.b`)
  }
}

async function gerar(page, base, nome, { titulo, nota, secoes = SECOES, de = DE, modo = 'districts', muitos, preparar }) {
  await abrir(page, base, 'relatorios')
  await page.locator('#r-reset').click()
  await page.locator('#r-period').selectOption('0')
  await page.locator('#r-first').fill(de)
  await page.locator('#r-last').fill(ATE)
  for (const s of SECOES) await page.locator(`#r-part-${s}`).setChecked(secoes.includes(s))
  if (secoes.includes('map')) await page.locator('#r-map').selectOption(modo)
  await preparar?.(page)
  await page.locator('#r-title').fill(titulo)
  await page.locator('#r-note').fill(nota)
  if (await page.locator('#r-title').inputValue() !== titulo || await page.locator('#r-note').inputValue() !== nota) throw new ErroCurto(`${nome}: o texto não cabe no campo`)
  await previaPronta(page)
  // A última leitura dos números antes do arquivo é a dele.
  const baixar = async (formato) => {
    let resposta
    const ouvir = (r) => { if (r.url().endsWith('/rpc/admin_relatorio_dados') && r.ok()) resposta = r.text() }
    page.on('response', ouvir)
    const { bytes } = await baixarRelatorio(page, formato)
    page.off('response', ouvir)
    return { bytes, resposta: await resposta }
  }
  // A folha diz o minuto em que foi gerada: para as imagens serem as mesmas, o PDF e o Excel têm de sair no mesmo.
  const minuto = (a) => Math.floor(Date.parse(JSON.parse(a.resposta).gerado_em) / 60000)
  let pdf
  let excel
  for (let i = 0; i < 3 && (!pdf || minuto(pdf) !== minuto(excel)); i++) [pdf, excel] = [await baixar('pdf'), await baixar('xlsx')]
  const caminhos = [['pdf', pdf.bytes], ['xlsx', excel.bytes], ['json', excel.resposta]].map(([tipo, conteudo]) => { const c = join(PASTA, `${nome}.${tipo}`); writeFileSync(c, conteudo); return c })
  if (muitos && JSON.parse(excel.resposta).por_bairro.length <= 35) throw new ErroCurto(`${nome}: a tabela de bairros coube numa folha`)
  return [...caminhos, `--titulo=${titulo}`, `--nota=${nota}`, ...(secoes.includes('districts') ? [] : ['--sem-bairros'])]
}

export async function arquivos() {
  const contas = await contasDeTeste()
  rmSync(PASTA, { recursive: true, force: true })
  mkdirSync(PASTA, { recursive: true })
  const previa = await subirPrevia()
  let navegador
  const falhas = []
  try {
    navegador = await abrirNavegador('chrome')
    const ctx = await navegador.newContext({ locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block', acceptDownloads: true, storageState: armazenamentoCom(previa.base, await entrar(contas.analise_teste)) })
    const page = await ctx.newPage()
    page.setDefaultTimeout(30000)
    for (const [nome, caso] of Object.entries(CASOS)) {
      const args = await (caso.muitos ? espalhado(() => gerar(page, previa.base, nome, caso)) : gerar(page, previa.base, nome, caso))
      const r = spawnSync(process.env.PYTHON || 'python', [join(AQUI, 'conferir-arquivos.py'), ...args, ...(['completo', 'filtrado'].includes(nome) ? ['--autoteste'] : [])], { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } })
      if (r.error) throw new ErroCurto('python não encontrado: defina PYTHON.')
      console.log(`${nome}: ${(r.stdout + r.stderr).trim()}`)
      if (r.status !== 0) falhas.push(nome)
    }
  } finally {
    await navegador?.close()
    previa.parar()
  }
  return falhas
}

if (ehPrincipal(import.meta.url)) {
  rodar(async () => {
    const falhas = await comTrava(arquivos)
    console.log(`Arquivos: ${Object.keys(CASOS).length} casos, ${falhas.length} reprovados.`)
    if (falhas.length) throw new ErroCurto('A conferência dos arquivos reprovou.')
  })
}
