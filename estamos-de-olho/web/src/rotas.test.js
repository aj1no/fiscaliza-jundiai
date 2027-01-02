import { describe, it, expect } from 'vitest'
import { proximaRota, decidirRetorno, VALIDADE_RETORNO_MS } from './rotas.js'

const anonimo = { usuario: null, perfil: null }
const semApelido = { usuario: { id: 'u1' }, perfil: { apelido: null } }
const completo = { usuario: { id: 'u1' }, perfil: { apelido: 'ana' } }
const bloqueado = { usuario: { id: 'u1' }, perfil: null } // banido/excluido: perfil some da view

describe('proximaRota', () => {
  it('sem usuario, apelido vai para entrar', () => {
    expect(proximaRota(anonimo, 'apelido')).toBe('#/entrar')
  })
  it('deslogado pode abrir #/eu', () => {
    expect(proximaRota(anonimo, '#/eu')).toBe('#/eu')
  })
  it('deslogado em #/relatar vai para #/eu', () => {
    expect(proximaRota(anonimo, 'relatar')).toBe('#/eu')
    expect(proximaRota(anonimo, '#/relatar')).toBe('#/eu')
  })
  it('sem usuario, rotas publicas passam', () => {
    expect(proximaRota(anonimo, 'mapa')).toBe('#/mapa')
    expect(proximaRota(anonimo, '#/p/abc')).toBe('#/p/abc')
    expect(proximaRota(anonimo, '#/entrar')).toBe('#/entrar')
    expect(proximaRota(anonimo, '#/ranking/cidadaos')).toBe('#/ranking/cidadaos')
  })
  it('usuario sem apelido vai para apelido', () => {
    expect(proximaRota(semApelido, 'mapa')).toBe('#/apelido')
    expect(proximaRota(semApelido, '#/relatar')).toBe('#/apelido')
    expect(proximaRota(semApelido, '#/entrar')).toBe('#/apelido')
    expect(proximaRota(semApelido, '#/apelido')).toBe('#/apelido')
  })
  it('usuario completo segue a rota pedida', () => {
    expect(proximaRota(completo, 'eu')).toBe('#/eu')
    expect(proximaRota(completo, '#/relatar')).toBe('#/relatar')
  })
  it('usuario completo nao fica em entrar nem em apelido', () => {
    expect(proximaRota(completo, '#/entrar')).toBe('#/eu')
    expect(proximaRota(completo, '#/apelido')).toBe('#/eu')
  })
  it('usuario logado com perfil nulo (banido/excluido) conta como logado', () => {
    expect(proximaRota(bloqueado, 'eu')).toBe('#/eu')
    expect(proximaRota(bloqueado, 'mapa')).toBe('#/mapa')
    expect(proximaRota(bloqueado, '#/relatar')).toBe('#/relatar')
  })
})

describe('acompanhar e retorno pos-login', () => {
  it('deslogado em acompanhar vai para entrar', () => {
    expect(proximaRota(anonimo, '#mapa/lista-aberto')).toBe('#/entrar')
  })
  it('logado completo abre acompanhar; sem apelido vai para apelido', () => {
    expect(proximaRota(completo, '#mapa/lista-aberto')).toBe('#mapa/lista-aberto')
    expect(proximaRota(semApelido, '#mapa/lista-aberto')).toBe('#/apelido')
  })
  const T = 1_000_000
  const g = (hash, ts = T) => ({ hash, ts })
  it('deslogado em rota de retorno guarda hash e hora', () => {
    expect(decidirRetorno(anonimo, '#mapa/lista-aberto', '#/entrar', null, T))
      .toMatchObject({ guardar: g('#mapa/lista-aberto'), limpar: false, destino: '#/entrar' })
    expect(decidirRetorno(anonimo, 'relatar', '#/eu', null, T).guardar).toEqual(g('#/relatar'))
  })
  it('deslogado em entrar/apelido mantem a intencao', () => {
    expect(decidirRetorno(anonimo, '#/entrar', '#/entrar', g('#/relatar'), T + 1000).limpar).toBe(false)
  })
  it('intencao abandonada: ir a rota alheia limpa; login depois nao redireciona', () => {
    const r = decidirRetorno(anonimo, '#/mapa', '#/mapa', g('#/relatar'), T + 1000)
    expect(r.limpar).toBe(true)
    expect(decidirRetorno(completo, '#/entrar', '#/eu', null, T + 2000).destino).toBe('#/eu')
  })
  it('intencao expirada nao redireciona e e limpa', () => {
    const r = decidirRetorno(completo, '#/entrar', '#/eu', g('#/relatar'), T + VALIDADE_RETORNO_MS + 1)
    expect(r).toMatchObject({ guardar: null, limpar: true, destino: '#/eu' })
  })
  it('intencao valida redireciona uma vez', () => {
    const r = decidirRetorno(completo, '#/entrar', '#/eu', g('#mapa/lista-aberto'), T + 1000)
    expect(r).toMatchObject({ guardar: null, limpar: true, destino: '#mapa/lista-aberto' })
    expect(decidirRetorno(completo, '#/entrar', '#/eu', null, T + 2000).destino).toBe('#/eu')
    expect(decidirRetorno(completo, '#/apelido', '#/eu', g('#/relatar'), T).destino).toBe('#/relatar')
  })
  it('retorno de login do Google (recarrega na home) dispara uma vez', () => {
    const r = decidirRetorno(completo, '', '#/', g('#/relatar'), T + 1000, true)
    expect(r.destino).toBe('#/relatar')
    expect(r.limpar).toBe(true)
  })
  it('retorno invalido (sem #, externo, nao retornavel) e ignorado e limpo', () => {
    for (const h of ['https://x.com', 'relatar', '#/eu', 5]) {
      const r = decidirRetorno(completo, '#/entrar', '#/eu', g(h), T)
      expect(r).toMatchObject({ guardar: null, limpar: true, destino: '#/eu' })
    }
  })
  it('sem apelido nao consome; sem login nao dispara', () => {
    expect(decidirRetorno(semApelido, '#/entrar', '#/apelido', g('#/relatar'), T).destino).toBe('#/apelido')
    expect(decidirRetorno(semApelido, '#/entrar', '#/apelido', g('#/relatar'), T).limpar).toBe(false)
    expect(decidirRetorno(anonimo, '#/entrar', '#/entrar', g('#/relatar'), T).destino).toBe('#/entrar')
  })
  it('inicio sem a marca do OAuth nao dispara e consome a marca', () => {
    const r = decidirRetorno(completo, '', '#/', g('#/relatar'), T + 1000, false)
    expect(r.destino).toBe('#/')
    expect(r.limpar).toBe(false)
    expect(decidirRetorno(completo, '', '#/', g('#/relatar'), T, true).consumirOAuth).toBe(true)
  })
  it('cadeia completa: relatar deslogado -> eu -> entrar -> relatar uma vez', () => {
    const r1 = decidirRetorno(anonimo, '#/relatar', '#/eu', null, T)
    expect(r1.guardar).toEqual(g('#/relatar'))
    const r2 = decidirRetorno(anonimo, '#/eu', '#/eu', r1.guardar, T + 1000)
    expect(r2.limpar).toBe(false)
    const r3 = decidirRetorno(anonimo, '#/entrar', '#/entrar', r1.guardar, T + 2000)
    expect(r3.limpar).toBe(false)
    const r4 = decidirRetorno(completo, '#/entrar', '#/eu', r1.guardar, T + 3000)
    expect(r4).toMatchObject({ destino: '#/relatar', limpar: true })
    expect(decidirRetorno(completo, '#/entrar', '#/eu', null, T + 4000).destino).toBe('#/eu')
  })
  it('cadeia com OAuth: relatar -> eu -> reabre na home com marca -> relatar', () => {
    const r1 = decidirRetorno(anonimo, '#/relatar', '#/eu', null, T)
    const r2 = decidirRetorno(anonimo, '#/eu', '#/eu', r1.guardar, T + 1000)
    expect(r2.limpar).toBe(false)
    const r3 = decidirRetorno(completo, '', '#/', r1.guardar, T + 5000, true)
    expect(r3).toMatchObject({ destino: '#/relatar', limpar: true, consumirOAuth: true })
  })
})
