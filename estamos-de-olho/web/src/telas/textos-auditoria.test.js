// Telas montadas com DOM que os testes de unidade (ambiente node) não renderizam: confere o texto no código-fonte.
// Cada item vem de docs/v5/final/auditoria-textos.md.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

const fonte = (f) => readFileSync(new URL(f, import.meta.url), 'utf8')

describe('textos das telas (auditoria de veracidade)', () => {
  it('C-28: a verificação em duas etapas não diz "senha" (o acesso pode ser pelo Google)', () => {
    const t = fonte('./segunda-etapa.js')
    expect(t).toContain('ela pede um código do celular além do login. ')
    expect(t).not.toContain('além da senha')
  })
  it('I-32: o detalhe não promete comentários (só há descrições)', () => {
    const t = fonte('./detalhe.js')
    expect(t).toContain("'Ver histórico e descrições'")
    expect(t).not.toContain('comentários')
  })
  it('I-23: problema resolvido em "Quero avisar a prefeitura" diz quem confirmou', () => {
    const t = fonte('./e-agora.js')
    expect(t).toContain("'Moradores confirmaram que este problema foi resolvido. Não há pedido a fazer.'")
    expect(t).not.toContain("'Este problema já foi consertado.")
  })
  it('I-33: situação sem detalhe (Expirado) não desenha parágrafo nem span vazio', () => {
    expect(fonte('./cartao.js')).toContain("if (sit.detalhe) filhos.push(no('p', null, sit.detalhe))")
    expect(fonte('./cartao.js')).not.toContain("no('p', null, sit.detalhe),")
    expect(fonte('./detalhe.js')).toContain("if (sit.detalhe) bloco.append(no('span', null, sit.detalhe))")
  })
})
