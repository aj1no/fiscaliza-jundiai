import { describe, it, expect } from 'vitest'
import { proximaRota } from './rotas.js'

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
