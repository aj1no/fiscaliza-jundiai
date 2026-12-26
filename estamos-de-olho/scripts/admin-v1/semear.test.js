// Semente das provas do painel: tradução determinística e, com KIT definido, o gerador do kit
// lido duas vezes pelo Playwright (mesmo SHA-256 e 1.336 registros nos 30 dias do Panorama).
import { describe, expect, it } from 'vitest'
import {
  AGORA_MS, apoiosDoKit, BAIRRO_BASE, criadoEm, diaSp, expiraEm, extrairKit, idDe, minutosDoRegistro, sha256, traduzir, uuidV5,
} from './semear.mjs'

const DIA = 86400000
const quadrado = { type: 'MultiPolygon', coordinates: [[[[-46.9, -23.2], [-46.8, -23.2], [-46.8, -23.1], [-46.9, -23.1], [-46.9, -23.2]]]] }
const registro = (id, extra = {}) => ({
  id: 'JO-' + id, i: 0, b: 0, c: 0, s: 0, days: null, user: 7, kind: -1, initial: { s: 0 }, travel: false, pt: [-46.85, -23.15], ...extra,
})
const dados = (db, penalidades = []) => ({
  db, penalidades, descricoes: Array(9).fill("Descrição d'exemplo"), bairros: ['Centro'], categorias: [], contornos: [quadrado],
  centros: [[-46.85, -23.15]], outros: [{ nome: 'ALVORADA', contorno: quadrado }],
})

describe('uuid v5', () => {
  it('segue a RFC (vetor www.example.com no espaço DNS)', () => {
    expect(uuidV5('www.example.com', '6ba7b810-9dad-11d1-80b4-00c04fd430c8')).toBe('2ed6657d-e927-568b-95e1-2665a8aea6a2')
  })
  it('deriva ids estáveis e distintos por tipo', () => {
    expect(idDe('problema', 'JO-31000')).toBe(idDe('problema', 'JO-31000'))
    expect(idDe('problema', 'JO-31000')).not.toBe(idDe('relato', 'JO-31000'))
    expect(idDe('perfil', 1)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })
})

describe('calendário do kit', () => {
  it('usa a hora do kit: minutos = número × 17, limitado a 15h30 no dia de hoje', () => {
    const x = registro(31000)
    expect(minutosDoRegistro(x)).toBe((31000 * 17) % 930)
    expect(criadoEm(x)).toBeLessThanOrEqual(AGORA_MS)
    expect(diaSp(criadoEm(registro(31000, { i: 3 })))).toBe('2026-12-19')
  })
  it('apoios seguem a fórmula do kit', () => {
    expect(apoiosDoKit(registro(31007, { initial: { s: 1 } }))).toBe(31007 * 7 % 13)
    expect(apoiosDoKit(registro(31007))).toBe(31007 * 7 % 13 + 1)
  })
  it('a expiração cai na primeira execução das 06h20 depois de 60 dias', () => {
    const criado = Date.parse('2026-10-01T10:00:00-03:00')
    expect(new Date(expiraEm(criado)).toISOString()).toBe('2026-12-01T09:20:00.000Z')
  })
})

describe('traduzir', () => {
  const db = [
    registro(31000, { i: 100, s: 1, initial: { s: 1 } }),
    registro(31001, { i: 10, s: 1, kind: 0, initial: { s: 1 } }),
    registro(31002, { i: 5, s: 2, days: 5, initial: { s: 2 } }),
    registro(31003, { i: 2, s: 0, kind: 1, user: 9 }),
    registro(31004, { i: 1, s: 0, kind: 2 }),
  ]
  const r = traduzir(dados(db, [{ user: 2042, action: 'ban' }, { user: 2018, action: 'suspend', period: 7 }]))

  it('é determinística e não depende da ordem de entrada', () => {
    expect(sha256(r.sql)).toBe(sha256(traduzir(dados([...db].reverse(), [{ user: 2042, action: 'ban' }, { user: 2018, action: 'suspend', period: 7 }])).sql))
  })
  it('mapeia as situações e aplica a expiração real de pendentes', () => {
    expect(r.resumo).toMatchObject({ problemas: 5, aberto: 2, pendente: 1, resolvido: 1, expirado: 1, em_analise: 1, denuncias: 1, observacao: 1, banidos: 1 })
    expect(r.resumo.sem_par.suspensao).toBe(1)
  })
  it('fotos: três em cada quatro, como no kit, com a da categoria', () => {
    expect(r.resumo.com_foto).toBe(3)
    expect(r.sql.match(/'semente-buraco\.jpg'/g)).toHaveLength(3)
  })
  it('protocolos iguais aos do kit e sequência adiante', () => {
    expect(r.sql).toContain(`('${idDe('problema', 'JO-31000')}', 31000, 'buraco'`)
    expect(r.sql).toContain("select setval('public.problemas_protocolo_seq', 31004);")
  })
  it('resolução nunca passa de agora e o bairro é o de teste', () => {
    expect(r.sql).toContain(`'${new Date(Math.min(criadoEm(db[2]) + 5 * DIA, AGORA_MS)).toISOString()}'`)
    expect(r.sql).toContain(`(${BAIRRO_BASE}, 'Centro', `)
    expect(r.sql).toContain("Descrição d''exemplo")
  })
  it('bairros: os do kit com o centro do kit; os outros contornos sem centro nem ocorrência', () => {
    expect(r.sql).toMatch(new RegExp(`\\(${BAIRRO_BASE}, 'Centro', .*'SRID=4326;POINT\\(-46\\.8500000 -23\\.1500000\\)', 'geojundiai'\\)`))
    expect(r.sql).toMatch(new RegExp(`\\(${BAIRRO_BASE + 1}, 'ALVORADA', .*, null, 'geojundiai'\\)`))
    expect(r.resumo.bairros).toBe(2)
  })
  it('cria perfis para o diretório do kit e para as contas das penalidades', () => {
    expect(r.resumo.perfis).toBe(1852)
    expect(r.sql).toContain(`'conta_2042'`)
  })
})

describe.skipIf(!process.env.KIT)('gerador do kit (Playwright, KIT definido)', () => {
  it('duas leituras dão o mesmo SHA-256 e 1.336 registros nos últimos 30 dias', async () => {
    const a = traduzir(await extrairKit())
    const b = traduzir(await extrairKit())
    expect(sha256(a.sql)).toBe(sha256(b.sql))
    expect(a.resumo.ultimos30).toBe(1336)
    expect(a.resumo.registros).toBe(12818)
  }, 180000)
})
