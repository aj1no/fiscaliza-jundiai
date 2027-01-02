import { describe, expect, it } from 'vitest'
import { comCamada, semMedida, lerRota, decidirRota, TELAS, MENU, tituloDe, AVISO_AREA, semParametros } from './rotas.js'

const so = (...permitidas) => (tela) => permitidas.includes(tela)

describe('lerRota', () => {
  it('lê as telas do kit pelo hash', () => {
    for (const t of TELAS) expect(lerRota({ hash: '#' + t, search: '' }).tela).toBe(t)
  })
  it('tela desconhecida ou vazia vira geral', () => {
    for (const h of ['', '#', '#xyz', '#/admin', '#geral/1', '#__proto__', '#constructor']) {
      expect(lerRota({ hash: h, search: '' }).tela, h).toBe('geral')
    }
  })
  it('#historico vive dentro de administradores, com ?admin=', () => {
    expect(lerRota({ hash: '#historico', search: '' })).toMatchObject({ tela: 'administradores', historico: true, params: {} })
    expect(lerRota({ hash: '#historico?admin=abc', search: '' })).toMatchObject({ tela: 'administradores', historico: true, params: { admin: 'abc' } })
    expect(lerRota({ hash: '#administradores', search: '' }).historico).toBe(false)
  })
  it('a busca antes do # (admin.html?camada=calor#mapa) vai em consulta', () => {
    expect(lerRota({ hash: '#mapa', search: '?camada=calor' })).toMatchObject({ tela: 'mapa', consulta: { camada: 'calor' } })
  })
})

describe('decidirRota', () => {
  it('tela permitida fica', () => {
    expect(decidirRota(lerRota({ hash: '#lista', search: '' }), so('geral', 'lista'))).toEqual({ tela: 'lista', historico: false, destino: null, aviso: null })
  })
  it('tela sem permissão troca para a primeira permitida, na ordem do menu, com o aviso', () => {
    const d = decidirRota(lerRota({ hash: '#configuracoes', search: '' }), so('lista', 'estatisticas'))
    expect(d).toEqual({ tela: 'lista', historico: false, destino: '#lista', aviso: 'Área indisponível para este perfil' })
    expect(AVISO_AREA).toBe('Área indisponível para este perfil')
  })
  it('sem tela no endereço (a chegada por #/admin): vai à primeira que a pessoa tem, sem aviso', () => {
    expect(decidirRota(lerRota({ hash: '', search: '' }), so('lista', 'mapa'))).toEqual({ tela: 'mapa', historico: false, destino: '#mapa', aviso: null })
    expect(decidirRota(lerRota({ hash: '', search: '' }), so('geral', 'lista'))).toEqual({ tela: 'geral', historico: false, destino: '#geral', aviso: null })
  })
  it('administradores e histórico exigem o dono', () => {
    expect(decidirRota(lerRota({ hash: '#administradores', search: '' }), so('geral')).destino).toBe('#geral')
    expect(decidirRota(lerRota({ hash: '#historico', search: '' }), so('geral', 'administradores')).destino).toBe('#geral')
    expect(decidirRota(lerRota({ hash: '#historico', search: '' }), so('geral', 'administradores', 'historico')))
      .toEqual({ tela: 'administradores', historico: true, destino: null, aviso: null })
  })
  it('sem nenhuma área permitida, tela nula', () => {
    expect(decidirRota(lerRota({ hash: '#geral', search: '' }), so()).tela).toBeNull()
  })
})

describe('menu e títulos', () => {
  it('menu na ordem do kit, em dois grupos', () => {
    expect(MENU.map((m) => m.tela)).toEqual(TELAS)
    expect(MENU.filter((m) => m.grupo === 'Monitoramento').map((m) => m.tela)).toEqual(['geral', 'mapa', 'lista', 'moderacao', 'penalidades', 'comunidade'])
    expect(MENU.filter((m) => m.grupo === 'Análise').map((m) => m.tela)).toEqual(['estatisticas', 'relatorios', 'configuracoes', 'administradores'])
    expect(MENU.find((m) => m.tela === 'administradores')).toMatchObject({ rotulo: 'Administradores', icone: 'users-round' })
  })
  it('títulos do kit (dash.js:431)', () => {
    expect(tituloDe('administradores', true)).toBe('Histórico de atividades')
    expect(tituloDe('administradores', false)).toBe('Administradores')
    expect(tituloDe('geral')).toBe('Visão geral')
    expect(tituloDe('lista')).toBe('Central de ocorrências')
    expect(tituloDe('configuracoes')).toBe('Central de Configurações')
  })
})

describe('troca de conta', () => {
  it('o endereço perde os filtros e a ficha de quem saiu, e fica na mesma tela', () => {
    expect(semParametros('#lista?de=2026-12-01&ate=2026-12-22&bairro=3&protocolo=12')).toBe('#lista')
    expect(semParametros('#geral')).toBe('#geral')
    expect(semParametros('')).toBe('')
  })
})

describe('modo do mapa no endereço', () => {
  it('troca só a camada e guarda o resto', () => {
    expect(comCamada('', 'calor')).toBe('?camada=calor')
    expect(comCamada('?camada=calor&x=1', 'bairros')).toBe('?camada=bairros&x=1')
    expect(comCamada('?camada=calor', null)).toBe('')
  })
  it('a medida sai e os filtros ficam', () => {
    expect(semMedida('#mapa?de=2026-12-01&ate=2026-12-22&medida=taxa')).toBe('#mapa?de=2026-12-01&ate=2026-12-22')
    expect(semMedida('#mapa?medida=taxa')).toBe('#mapa')
    expect(semMedida('#mapa')).toBe('#mapa')
  })
})
