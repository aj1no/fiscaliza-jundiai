import { describe, it, expect } from 'vitest'
import { proximaRota, intencaoParaGuardar, aplicarRetorno } from './rotas.js'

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
  it('intencaoParaGuardar so para deslogado em rota de retorno', () => {
    expect(intencaoParaGuardar(anonimo, '#mapa/lista-aberto')).toBe('#mapa/lista-aberto')
    expect(intencaoParaGuardar(anonimo, '#mapa/relatar-buraco')).toBe('#mapa/relatar-buraco')
    expect(intencaoParaGuardar(anonimo, 'relatar')).toBe('#/relatar')
    expect(intencaoParaGuardar(anonimo, '#/mapa')).toBeNull()
    expect(intencaoParaGuardar(anonimo, '#/eu')).toBeNull()
    expect(intencaoParaGuardar(completo, '#mapa/lista-aberto')).toBeNull()
  })
  it('aplicarRetorno consome o retorno ao sair de entrar/apelido', () => {
    expect(aplicarRetorno(completo, '#/entrar', '#/eu', '#mapa/lista-aberto'))
      .toEqual({ destino: '#mapa/lista-aberto', limpar: true })
    expect(aplicarRetorno(completo, '#/apelido', '#/eu', '#/relatar'))
      .toEqual({ destino: '#/relatar', limpar: true })
  })
  it('aplicarRetorno ignora sem retorno, retorno invalido ou outras rotas', () => {
    expect(aplicarRetorno(completo, '#/entrar', '#/eu', null)).toEqual({ destino: '#/eu', limpar: false })
    expect(aplicarRetorno(completo, '#/entrar', '#/eu', 'https://x.com')).toEqual({ destino: '#/eu', limpar: false })
    expect(aplicarRetorno(completo, '#/eu', '#/eu', '#/relatar')).toEqual({ destino: '#/eu', limpar: false })
    expect(aplicarRetorno(semApelido, '#/entrar', '#/apelido', '#/relatar')).toEqual({ destino: '#/apelido', limpar: false })
    expect(aplicarRetorno(anonimo, '#/entrar', '#/entrar', '#/relatar')).toEqual({ destino: '#/entrar', limpar: false })
  })
})
