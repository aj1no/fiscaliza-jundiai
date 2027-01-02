// teste:emblemas — prova por HTTP a exposição dos emblemas com o perfil sintético de Rodolfo
// (npm run teste:rodolfo antes; ele vem depois de teste:criar, que fornece as outras contas).
// As senhas vêm de scripts/teste/.contas.json e nunca são impressas. Cada passo imprime "OK";
// na primeira falha, sai com código 1. Só lê: não grava nada no banco.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { ambienteLocal, cliente, ErroCurto, rodar } from './comum.mjs'
import { horasAtrasDoMaisNovo } from './rodolfo.mjs'

const ARQUIVO_CONTAS = new URL('./.contas.json', import.meta.url)
const OUTRA = 'bia_teste@teste.local'
const ADMIN = 'ana_teste@teste.local'

// Níveis esperados de Rodolfo, na ordem do catálogo (§7 do MD e exemplos de conta/perfil.js).
const NIVEIS = [
  ['cacador_buracos', 2], ['olho_no_mato', 1], ['luz_na_rua', 0], ['primeiro_relato', 1],
  ['rua_limpa', 3], ['passo_seguro', 0], ['fiscal_do_bairro', 2], ['olho_na_agua', 1],
  ['guardiao_das_arvores', 0], ['confirmador', 2], ['pioneiro', 1], ['direcao_certa', 0],
  ['olhar_atento', 0],
]
// Totais e variedade (semanas; no fiscal, categorias) dos exemplos. primeiro_relato fica fora: é
// conquista única e o servidor conta nele todos os relatos publicados (68), não o 1/0 da prévia.
const EXEMPLOS = {
  cacador_buracos: [23, 6], olho_no_mato: [8, 4], luz_na_rua: [2, 1], rua_limpa: [30, 8],
  passo_seguro: [1, 1], direcao_certa: [0, 0], guardiao_das_arvores: [0, 0], olho_na_agua: [3, 2],
  olhar_atento: [1, 1], fiscal_do_bairro: [21, 4], confirmador: [10, 3], pioneiro: [6, 3],
}

function lerContas() {
  if (!existsSync(ARQUIVO_CONTAS)) {
    throw new ErroCurto('Faltam as contas de teste. Rode antes: npm run teste:criar e npm run teste:rodolfo')
  }
  const contas = JSON.parse(readFileSync(ARQUIVO_CONTAS, 'utf8'))
  if (!contas.rodolfo?.senha) throw new ErroCurto('Rodolfo não está em scripts/teste/.contas.json. Rode: npm run teste:rodolfo')
  for (const email of [OUTRA, ADMIN]) {
    if (!contas.senha || !contas.contas?.some((c) => c.email === email)) {
      throw new ErroCurto(`A conta ${email} não está em scripts/teste/.contas.json. Rode: npm run teste:criar e depois npm run teste:rodolfo`)
    }
  }
  return contas
}

async function entrar(env, email, senha) {
  const c = cliente(env.url, env.anon)
  const login = await c.auth.signInWithPassword({ email, password: senha })
  if (login.error) throw new ErroCurto(`entrar ${email}: ${login.error.message}`)
  return { c, id: login.data.user.id }
}

async function main() {
  const env = ambienteLocal()
  const contas = lerContas()
  const rodolfo = await entrar(env, contas.rodolfo.email, contas.rodolfo.senha)
  const outra = await entrar(env, OUTRA, contas.senha)
  const admin = await entrar(env, ADMIN, contas.senha)
  const anon = cliente(env.url, env.anon)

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

  let meus = null
  await passo('Rodolfo: meus_emblemas devolve os 13 níveis esperados, na ordem do catálogo', async () => {
    const { data, error } = await rodolfo.c.rpc('meus_emblemas')
    assert.equal(error, null, `meus_emblemas: ${error?.message}`)
    meus = data
    assert.deepEqual(data.map((e) => [e.codigo, e.nivel]), NIVEIS)
  })

  await passo('Rodolfo: 8 de 13, com totais e variedade dos exemplos (buraco 23/6, lixo 30/8, fiscal 21/4...)', async () => {
    assert.equal(meus.filter((e) => e.nivel >= 1).length, 8)
    const obtido = Object.fromEntries(meus.filter((e) => e.codigo !== 'primeiro_relato')
      .map((e) => [e.codigo, [e.total, e.variedade]]))
    assert.deepEqual(obtido, EXEMPLOS)
    const cacador = meus.find((e) => e.codigo === 'cacador_buracos')
    assert.deepEqual([cacador.prox_quantidade, cacador.prox_variedade], [30, 8])
    assert.deepEqual(cacador.metas, [[3, 0], [10, 3], [30, 8]])
  })

  await passo('Rodolfo: as 3 conquistas mais recentes são rua_limpa, cacador_buracos e olho_no_mato', async () => {
    const recentes = meus.filter((e) => e.nivel >= 1)
      .sort((a, b) => Date.parse(b.conquistado_em) - Date.parse(a.conquistado_em))
      .slice(0, 3).map((e) => e.codigo)
    assert.deepEqual(recentes, ['rua_limpa', 'cacador_buracos', 'olho_no_mato'])
  })

  await passo('Rodolfo: meus_relatos tem 71 relatos, 45 resolvidos, e os 4 primeiros da referência', async () => {
    const { data, error } = await rodolfo.c.rpc('meus_relatos')
    assert.equal(error, null, `meus_relatos: ${error?.message}`)
    assert.equal(data.length, 71)
    assert.equal(data.filter((r) => r.status === 'resolvido').length, 45)
    assert.deepEqual(data.slice(0, 4).map((r) => `${r.categoria}/${r.status}`),
      ['buraco/aberto', 'iluminacao/pendente', 'mato_alto/resolvido', 'lixo_entulho/resolvido'])
    // Feitos 2, 24, 72 e 120 horas antes de teste:rodolfo, que pode ter rodado há dias.
    assert.deepEqual(horasAtrasDoMaisNovo(data.slice(0, 4).map((r) => r.relatado_em)), [0, 22, 70, 118])
    assert.deepEqual(data.filter((r) => r.status === 'pendente').map((r) => r.categoria),
      ['iluminacao', 'arvore', 'sinalizacao'])
  })

  await passo('anon: perfil_publico de Rodolfo tem só id, apelido, criado_em, verificado, selos e emblemas', async () => {
    const { data, error } = await anon.from('perfil_publico').select('*').eq('id', rodolfo.id)
    assert.equal(error, null, `perfil_publico: ${error?.message}`)
    assert.equal(data.length, 1)
    const p = data[0]
    assert.deepEqual(Object.keys(p).sort(), ['apelido', 'criado_em', 'emblemas', 'id', 'selos', 'verificado'])
    assert.equal(p.apelido, 'Rodolfo')
    assert.equal(p.verificado, true)
    for (const e of p.emblemas) assert.deepEqual(Object.keys(e).sort(), ['codigo', 'nivel'])
    assert.deepEqual(p.emblemas.map((e) => [e.codigo, e.nivel]), NIVEIS.filter(([, nivel]) => nivel >= 1))
    assert.deepEqual(p.selos, NIVEIS.filter(([, nivel]) => nivel >= 1).map(([c]) => c).sort())
  })

  await passo('outra conta (bia_teste): meus_emblemas devolve os níveis dela (primeiro relato e confirmador 1), nunca os de Rodolfo', async () => {
    const { data, error } = await outra.c.rpc('meus_emblemas')
    assert.equal(error, null, `meus_emblemas (outra): ${error?.message}`)
    // bia_teste em teste:criar: relatos publicados em 5 problemas de bairros diferentes (primeiro
    // relato), 3 confirmações em problemas resolvidos (confirmador menta) e 1 pioneirismo.
    assert.deepEqual(data.map((e) => [e.codigo, e.nivel]), NIVEIS.map(([c]) => [c,
      c === 'primeiro_relato' || c === 'confirmador' ? 1 : 0]))
    assert.deepEqual(Object.fromEntries(data.filter((e) => ['confirmador', 'pioneiro', 'fiscal_do_bairro'].includes(e.codigo))
      .map((e) => [e.codigo, e.total])), { fiscal_do_bairro: 1, confirmador: 3, pioneiro: 1 })
    const comId = await outra.c.rpc('meus_emblemas', { p_usuario: rodolfo.id })
    assert.notEqual(comId.error, null, 'meus_emblemas não aceita escolher a pessoa')
  })

  await passo('anon: meus_emblemas é recusado', async () => {
    const { data, error } = await anon.rpc('meus_emblemas')
    assert.equal(data, null)
    assert.notEqual(error, null)
  })

  await passo('admin_distribuicao_emblemas: conta comum recebe sem_permissao; admin sem MFA, mfa_necessario', async () => {
    const comum = await outra.c.rpc('admin_distribuicao_emblemas')
    assert.equal(comum.error?.message, 'sem_permissao')
    const semMfa = await admin.c.rpc('admin_distribuicao_emblemas')
    assert.equal(semMfa.error?.message, 'mfa_necessario')
    const visitante = await anon.rpc('admin_distribuicao_emblemas')
    assert.notEqual(visitante.error, null)
  })
}

rodar(main)
