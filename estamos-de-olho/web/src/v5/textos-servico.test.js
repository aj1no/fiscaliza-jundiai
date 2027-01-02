import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { PRIVACIDADE, TEXTO_SERVICO } from './textos-servico.js'

const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8')
const norm = (t) => t.replace(/\s+/g, ' ')

describe('Privacidade ("Dados do mapa"): só afirma o que o servidor faz', () => {
  it('textos exatos aprovados na auditoria (I-04, I-19, F-01, I-16)', () => {
    expect(PRIVACIDADE[0]).toBe('É público: seu apelido, seus emblemas, a marca de conta com muitos relatos publicados (quando houver), a data de criação da conta e os relatos, agregados por problema. As descrições que você escreve aparecem com seu apelido, a data e a hora. Seu e-mail e o nome da sua conta Google nunca aparecem.')
    expect(PRIVACIDADE[1]).toContain('Ao relatar, confirmar, contestar ou responder uma pergunta, o app envia sua localização (GPS) para conferir se você está perto do problema; em “Quero avisar a prefeitura”, ela serve para mostrar o ponto exato. Ela não fica guardada junto com o relato.')
    expect(PRIVACIDADE[2]).toContain('Essa posição não fica guardada. Fica registrado perto de quais problemas você passou, com data e hora, e, quando há pergunta, a sua resposta.')
    expect(PRIVACIDADE[3]).toBe('A checagem de GPS usa a posição informada pelo seu navegador e pode ser burlada. Ela é uma barreira contra trotes casuais, não uma garantia: a proteção principal vem de exigir a confirmação de várias contas diferentes.')
  })
  it('as frases falsas antigas sumiram, no módulo e no markup de index.html', () => {
    const tudo = PRIVACIDADE.join('\n') + '\n' + norm(html)
    for (const velha of [
      'o que fica registrado de uma pergunta sorteada é só qual problema foi perguntado',
      'essa posição não é guardada',
      'a garantia real',
      'só para conferir se você está perto',
      'Conta verificada',
      'seus emblemas e os relatos, agregados',
    ]) expect(tudo, velha).not.toContain(velha)
  })
  it('"Dados do mapa" no markup também registra por onde a pessoa passou', () => {
    expect(norm(html)).toContain('Essa posição não fica guardada. Fica registrado perto de quais problemas você passou, com data e hora, e, quando há pergunta, a sua resposta.')
  })
})

describe('Sobre', () => {
  it('relatos e fotos só aparecem depois de publicado (I-31), no módulo e no markup', () => {
    expect(TEXTO_SERVICO).toContain('Depois que o problema é publicado, os relatos e as fotos aparecem para qualquer pessoa no mapa.')
    expect(TEXTO_SERVICO).not.toContain('aparecem para os outros moradores')
    expect(norm(html)).not.toContain('aparecem para os outros moradores')
  })
  it('"Todos acompanham" não manda anotar o que o app não guarda e limita a reabertura (I-10)', () => {
    const i = html.indexOf('<template id="v5-projeto">')
    const pagina = norm(html.slice(i, html.indexOf('</template>', i)))
    expect(pagina).toContain('Guarde o número do protocolo que a Prefeitura informar. Confira o conserto no local. Se o problema voltar pouco depois do conserto, reabra a ocorrência sem perder o histórico.')
    expect(pagina).not.toContain('Anote o protocolo')
  })
  it('Licenças diz que bairros e área atendida vêm do OpenStreetMap (I-14), sem apagar o resto', () => {
    const i = html.indexOf('<template id="v5-projeto">')
    const pagina = norm(html.slice(i, html.indexOf('</template>', i)))
    expect(pagina).toContain('Ruas, bairros, áreas verdes e equipamentos públicos vêm do <a')
    expect(pagina).toContain('foram consultadas no <a href="https://situ.jundiai.sp.gov.br/" target="_blank" rel="noopener">SITU</a>. Os bairros usados nos relatos e nos números, e o limite da área atendida, vêm do OpenStreetMap.</p>')
  })
})
