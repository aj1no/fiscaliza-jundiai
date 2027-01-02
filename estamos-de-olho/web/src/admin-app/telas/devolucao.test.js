// Devolver às outras pessoas o que caiu com o banimento de uma conta excluída: o que a tela diz, as duas etapas, o envio e
// as falhas.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { assentar, comTexto, instalarDom } from '../../teste/dom-painel.js'
import { criarDados } from '../dados.js'
import { desmontarTudo } from '../sessao.js'
import { deixarLugar, fichaAberta, tomarLugar } from './ficha-aberta.js'

vi.mock('../icones.js', () => ({ icone: (n) => { const e = document.createElement('svg'); e.dataset.icone = n; return e } }))
const { pintarDevolucao, resultadoDaDevolucao, temDevolucaoPorEnviar, textosDoCaso } = await import('./devolucao.js')

const caso = (extra = {}) => ({ caso: 'c1', estado: 'e1', publicacao: true, conserto: false, pessoas: 2, pontos: 25, outras: true, outro_banimento: false, ...extra })
const FEITO = { protocolo: 123, situacao_antes: 'validacao', situacao: 'aberto', ocorrencias_mudaram: 2, pessoas: 2, pontos: 35 }
let pedidos, ler, devolver, caixa, avisar, devolveu, vivo

async function abrir(o = {}) {
  const cliente = { rpc: (nome, args) => {
    pedidos.push({ nome, args })
    return Promise.resolve().then(() => (nome === 'admin_devolucao_ocorrencia' ? ler() : devolver(args))).then((data) => ({ data }), (e) => ({ error: { message: e.message } }))
  } }
  tomarLugar({ id: () => 'p1', devolveu: (r, texto) => devolveu(r, texto), avisar, esvaziar() {} })
  caixa = pintarDevolucao({ problema: 'p1', nome: 'JO-00123', situacao: 'validacao', dados: criarDados({ cliente }), avisar, naTela: () => vivo, ...o })
  document.body.append(caixa)
  await assentar()
}
const envios = () => pedidos.filter((p) => p.nome === 'admin_devolver_banimento').map((p) => p.args)
const form = () => caixa.querySelector('form')
const clicar = (t) => comTexto(caixa, 'button', t).click()
const submeter = async () => { form().disparar('submit', { preventDefault() {} }); await assentar() }
const escrever = (t) => { const c = caixa.querySelector('textarea'); c.value = t; c.disparar('input') }
async function confirmar(motivo = 'Engano') { clicar('Devolver aos moradores'); escrever(motivo); await submeter(); await submeter() }

beforeEach(() => {
  pedidos = []; vivo = true; avisar = vi.fn(); devolveu = vi.fn()
  ler = () => ({ pode_devolver: true, casos: [caso()] })
  devolver = () => FEITO
  instalarDom()
})
afterEach(async () => { desmontarTudo(); await assentar(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('o que a tela diz', () => {
  it('sem caso, nada aparece', async () => {
    ler = () => ({ pode_devolver: true, casos: [] })
    await abrir()
    expect(caixa.textContent).toBe('')
  })
  it('o que houve com a ocorrência, sem data e sem culpar um banimento só', async () => {
    await abrir()
    expect(caixa.textContent).toContain('Uma conta que participou desta ocorrência foi banida e, depois, excluída. A ocorrência deixou de estar publicada e voltou a aguardar validação.')
    expect(caixa.textContent).toContain('2 pessoas perderam 25 pontos aqui.')
    expect(caixa.textContent).not.toMatch(/mapa|\d\d\/\d\d/)
  })
  it.each([
    [{ publicacao: false, conserto: true }, 'aberto', 'Uma conta que participou desta ocorrência foi banida e, depois, excluída. O conserto deixou de valer.'],
    [{ conserto: true }, 'validacao', 'Uma conta que participou desta ocorrência foi banida e, depois, excluída. O conserto deixou de valer, e a ocorrência voltou a aguardar validação.'],
  ])('conserto (%j)', (extra, situacao, texto) => { expect(textosDoCaso(caso(extra), situacao).explica).toBe(texto) })
  it.each([
    [{}, 'aberto', 'A ocorrência deixou de estar publicada na época. A situação atual dela é Em aberto.', 'Se com ela houver o mínimo exigido, voltam os pontos que ainda faltarem às outras pessoas.'],
    [{}, 'expirado', 'A ocorrência deixou de estar publicada na época. A situação atual dela é Expirado.', 'Se com ela houver o mínimo exigido, voltam a publicação e os pontos das outras pessoas.'],
    [{ conserto: true }, 'aberto', 'O conserto deixou de valer, e a ocorrência deixou de estar publicada na época. A situação atual dela é Em aberto.', 'Se com ela houver o mínimo exigido, voltam o conserto e os pontos que ainda faltarem às outras pessoas.'],
    [{ publicacao: false, conserto: true }, 'resolvido', 'O conserto deixou de valer na época. A situação atual da ocorrência é Resolvido.', 'Se com ela houver o mínimo exigido, voltam os pontos que ainda faltarem às outras pessoas.'],
  ])('já voltou ou mudou por outro caminho (%j, %s): não diz que ainda está como caiu', (extra, situacao, houve, volta) => {
    const t = textosDoCaso(caso(extra), situacao)
    expect(t.explica).toBe(`Uma conta que participou desta ocorrência foi banida e, depois, excluída. ${houve}`)
    expect(t.volta[0]).toBe(`A contribuição da conta excluída volta a contar. ${volta}`)
  })
  it.each([
    [{}, 'validacao', ''], [{ conserto: true }, 'validacao', ''], [{ publicacao: false, conserto: true }, 'aberto', ''],
    [{}, 'aberto', ' na época'], [{}, 'expirado', ' na época'], [{ conserto: true }, 'aberto', ' na época'], [{ publicacao: false, conserto: true }, 'resolvido', ' na época'],
  ])('pontos perdidos (%j, %s): só diz "na época" quando a situação já é outra', (extra, situacao, epoca) => {
    expect(textosDoCaso(caso(extra), situacao).perderam).toBe(`2 pessoas perderam 25 pontos aqui${epoca}.`)
    expect(textosDoCaso(caso({ ...extra, pessoas: 1, pontos: 1 }), situacao).perderam).toBe(`1 pessoa perdeu 1 ponto aqui${epoca}.`)
    expect(textosDoCaso(caso({ ...extra, pessoas: 0, pontos: 0 }), situacao).perderam).toBe('Não há pontos de outras pessoas a devolver aqui.')
  })
  it('já voltou e não há pontos: só diz que a contribuição conta', () => {
    expect(textosDoCaso(caso({ pontos: 0, pessoas: 0 }), 'aberto').volta[0]).toBe('A contribuição da conta excluída volta a contar.')
  })
  it('o que volta depende do mínimo, e só entra o que há', () => {
    const t = textosDoCaso(caso(), 'validacao')
    expect(t.volta).toEqual(['A contribuição da conta excluída volta a contar. Se com ela houver o mínimo exigido, voltam a publicação e os pontos das outras pessoas.', 'O mesmo vale para outras ocorrências de que essa conta participou.'])
    expect(t.naoVolta).toEqual(['A conta excluída, os pontos e as fotos dela.'])
    expect(t.depois).toBe('O que a equipe ou os moradores decidiram depois continua valendo.')
    const so = textosDoCaso(caso({ publicacao: false, conserto: true, pontos: 0, pessoas: 0, outras: false }), 'aberto')
    expect(so.volta).toEqual(['A contribuição da conta excluída volta a contar. Se com ela houver o mínimo exigido, volta o conserto.'])
    expect(so.perderam).toBe('Não há pontos de outras pessoas a devolver aqui.')
    expect(textosDoCaso(caso({ conserto: true }), 'validacao').volta[0]).toContain('voltam a publicação, o conserto e os pontos das outras pessoas.')
  })
  it.each([
    [{}, 'aberto', true], [{}, 'resolvido', true], [{ conserto: true }, 'aberto', true],
    [{}, 'validacao', false], [{}, 'expirado', false], [{}, 'recusado', false], [{ publicacao: false, conserto: true }, 'aberto', false], [{ publicacao: false, conserto: true }, 'resolvido', false],
  ])('os pontos das respostas (%j, %s): só avisa se a publicação caiu e a ocorrência já voltou ao mapa', async (extra, situacao, avisa) => {
    const texto = 'Se a ocorrência voltou pelas respostas dos moradores e agora passar a valer pelos relatos, os pontos dessas respostas saem.'
    expect(textosDoCaso(caso(extra), situacao).naoVolta).toEqual(['A conta excluída, os pontos e as fotos dela.', ...(avisa ? [texto] : [])])
    ler = () => ({ pode_devolver: true, casos: [caso(extra)] })
    await abrir({ situacao })
    expect(caixa.textContent).not.toContain(texto) // só no formulário
    clicar('Devolver aos moradores')
    expect(form().querySelectorAll('.evidencia')[1].textContent.includes(texto)).toBe(avisa)
  })
  it('com outro banimento, diz antes que pode não bastar', async () => {
    const outro = 'Outra conta banida também participou desta ocorrência. Só esta devolução pode não bastar.'
    expect(textosDoCaso(caso(), 'validacao').outro).toBe(null)
    ler = () => ({ pode_devolver: true, casos: [caso({ outro_banimento: true })] })
    await abrir()
    expect(caixa.textContent).toContain(outro)
    clicar('Devolver aos moradores')
    expect(form().textContent).toContain(outro)
  })
  it('quem só lê Penalidades vê o caso, sem o botão', async () => {
    ler = () => ({ pode_devolver: false, casos: [caso()] })
    await abrir()
    expect(caixa.textContent).toContain('deixou de estar publicada')
    expect(caixa.querySelectorAll('button')).toHaveLength(0)
  })
  it('a leitura que falha diz isso e oferece nova tentativa', async () => {
    ler = () => { throw new Error('xx') }
    await abrir()
    expect(caixa.textContent).toContain('Não foi possível conferir se há algo a devolver.')
    ler = () => ({ pode_devolver: true, casos: [caso()] })
    clicar('Tentar novamente')
    await assentar()
    expect(caixa.textContent).toContain('deixou de estar publicada')
  })
})

describe('devolver', () => {
  it('pede o motivo, revisa e só então envia, com o caso e o estado lidos', async () => {
    await abrir()
    clicar('Devolver aos moradores')
    await submeter()
    expect(form().querySelector('.edit-fields').hidden).toBe(false) // sem motivo não avança
    escrever('  Engano  ')
    await submeter()
    expect(envios()).toEqual([])
    expect(form().textContent).toContain('Vale uma vez só e não pode ser desfeito.')
    await submeter()
    expect(envios()).toEqual([expect.objectContaining({ p_problema: 'p1', p_caso: 'c1', p_motivo: 'Engano', p_estado: 'e1' })])
    expect(devolveu).toHaveBeenCalledWith({ titulo: 'Devolução registrada', efeito: 'Esta ocorrência passou de Em validação para Em aberto. No total, 2 ocorrências mudaram de situação e 2 pessoas receberam 35 pontos.', motivo: 'Engano' }, expect.any(String))
  })
  it('o resultado quando nada muda: não diz que não havia pontos', () => {
    const nada = { ...FEITO, situacao: 'validacao', ocorrencias_mudaram: 0, pessoas: 0, pontos: 0 }
    expect(resultadoDaDevolucao(nada, caso()).efeito).toBe('Esta ocorrência continua Em validação. No total, nenhuma ocorrência mudou de situação e nenhum ponto voltou agora.')
    expect(resultadoDaDevolucao(nada, caso({ outro_banimento: true })).efeito)
      .toBe('Esta ocorrência continua Em validação. Outra conta banida também participou dela: se esse banimento for desfeito, a ocorrência será reavaliada. No total, nenhuma ocorrência mudou de situação e nenhum ponto voltou agora.')
  })
  it.each([
    ['de pé', {}, 'aberto', false],
    ['de pé, resolvida', {}, 'resolvido', false],
    ['ainda em validação', {}, 'validacao', true],
    ['publicada, com o conserto por refazer', { conserto: true }, 'aberto', true],
    ['só o conserto, por refazer', { publicacao: false, conserto: true }, 'aberto', true],
    ['só o conserto, de pé', { publicacao: false, conserto: true }, 'resolvido', false],
    ['publicação e conserto, de pé', { conserto: true }, 'resolvido', false],
    ['publicação e conserto, ainda em validação', { conserto: true }, 'validacao', true],
  ])('o outro banimento, no resultado (%s): só com algo por voltar', (_, extra, situacao, diz) => {
    const { efeito } = resultadoDaDevolucao({ ...FEITO, situacao_antes: situacao, situacao }, caso({ outro_banimento: true, ...extra }))
    expect(efeito.includes('Outra conta banida também participou dela: se esse banimento for desfeito, a ocorrência será reavaliada.')).toBe(diz)
    expect(efeito).toContain('Esta ocorrência continua ')
  })
  it('logo depois de revisar, Confirmar aparece desligado; Editar vale já; Cancelar, na volta, espera', async () => {
    const espera = (t) => comTexto(caixa, 'button', t).getAttribute('aria-disabled')
    await abrir()
    clicar('Devolver aos moradores')
    escrever('Engano')
    await submeter()
    expect([espera('Confirmar devolução'), espera('Editar')]).toEqual(['true', null])
    clicar('Editar')
    expect(form().querySelector('.edit-fields').hidden).toBe(false)
    expect(espera('Cancelar')).toBe('true')
    clicar('Cancelar')
    expect(caixa.querySelector('textarea').value).toBe('Engano') // o clique da troca de etapa não apaga o motivo
  })
  it('sem resposta certa, repetir leva a mesma operação', async () => {
    devolver = () => { throw new Error('Failed to fetch') }
    await abrir()
    await confirmar()
    expect(form().textContent).toContain('Não foi possível confirmar se a devolução foi registrada.')
    devolver = () => FEITO
    await submeter()
    const [a, b] = envios()
    expect(b.p_operacao).toBe(a.p_operacao)
  })
  it('o caso mudou: pede a ficha inteira de novo; o motivo fica, na primeira etapa, com o foco', async () => {
    devolver = () => { throw new Error('estado_mudou') }
    await abrir()
    await confirmar('Meu motivo')
    expect(devolveu).toHaveBeenCalledWith(null, expect.stringContaining('A devolução não foi registrada.'))
    // a ficha relida desenha a caixa outra vez
    ler = () => ({ pode_devolver: true, casos: [caso({ estado: 'e2' })] })
    caixa.remove()
    await abrir({ focar: () => true })
    expect(caixa.querySelector('textarea').value).toBe('Meu motivo')
    expect(document.activeElement).toBe(caixa.querySelector('textarea'))
    expect(form().querySelector('.edit-fields').hidden).toBe(false)
    expect(form().textContent).toContain('A devolução não foi registrada.')
    devolver = () => FEITO
    await submeter(); await submeter()
    expect(envios().at(-1).p_estado).toBe('e2')
    expect(envios()[1].p_operacao).not.toBe(envios()[0].p_operacao)
  })
  it('outra pessoa devolveu antes: diz isso, com o motivo que ficou escrito e o foco', async () => {
    devolver = () => { throw new Error('estado_mudou') }
    await abrir()
    await confirmar('Meu motivo')
    ler = () => ({ pode_devolver: true, casos: [] })
    caixa.remove()
    await abrir({ focar: () => true })
    expect(caixa.textContent).toContain('Não há mais o que devolver aqui')
    expect(caixa.textContent).toContain('Meu motivo')
    expect(document.activeElement).toBe(caixa.querySelector('.last-review'))
  })
  // A primeira resposta se perdeu depois de gravar. Com outro motivo é outra operação, e o servidor responde que o caso mudou.
  it('depois de uma resposta perdida, uma recusa não diz que a devolução não foi registrada', async () => {
    devolver = () => { throw new Error('Failed to fetch') }
    await abrir()
    await confirmar('Primeiro motivo')
    clicar('Editar')
    escrever('Segundo motivo')
    devolver = () => { throw new Error('estado_mudou') }
    await submeter(); await submeter()
    expect(envios()[1].p_operacao).not.toBe(envios()[0].p_operacao)
    expect(devolveu).toHaveBeenCalledWith(null, 'Não foi possível confirmar se a devolução foi registrada. Este caso mudou enquanto você decidia. Confira a ficha atualizada antes de decidir.')
    ler = () => ({ pode_devolver: true, casos: [] })
    caixa.remove()
    await abrir()
    expect(caixa.textContent).toContain('Não há mais o que devolver aqui')
    expect(caixa.textContent).toContain('Não foi possível confirmar se a devolução foi registrada.')
    expect(caixa.textContent).toContain('Segundo motivo')
    expect(caixa.textContent).not.toContain('não foi registrada')
  })
  it('se, relida a ficha, o caso ainda está lá, a perdida não valeu: a próxima recusa volta a ser certa', async () => {
    devolver = () => { throw new Error('Failed to fetch') }
    await abrir()
    await confirmar()
    devolver = () => { throw new Error('estado_mudou') }
    await submeter()
    caixa.remove()
    await abrir()
    await submeter(); await submeter()
    expect(devolveu).toHaveBeenLastCalledWith(null, expect.stringContaining('A devolução não foi registrada.'))
  })
  it('resposta perdida, Editar e a ficha relida sem o caso: o motivo escrito não some calado', async () => {
    devolver = () => { throw new Error('Failed to fetch') }
    await abrir()
    await confirmar('Meu motivo')
    clicar('Editar')
    ler = () => ({ pode_devolver: true, casos: [] })
    caixa.remove()
    await abrir()
    expect(caixa.textContent).toContain('Não foi possível confirmar se a devolução foi registrada.')
    expect(caixa.textContent).toContain('Meu motivo')
  })
  // Só a releitura prova que nada foi gravado: com o caso ainda lá, a frase de incerteza sai.
  it.each([['a mesma operação', false], ['outro motivo', true]])('resposta perdida, "o caso mudou" com %s, e o caso ainda na ficha: a frase passa a ser a certa', async (_, outro) => {
    devolver = () => { throw new Error('Failed to fetch') }
    await abrir()
    await confirmar('Meu motivo')
    devolver = () => { throw new Error('estado_mudou') }
    if (outro) { clicar('Editar'); escrever('Outro motivo'); await submeter() }
    await submeter()
    const antes = devolveu.mock.calls.at(-1)[1]
    expect(antes).toContain('Não foi possível confirmar')
    const desdizer = vi.fn()
    ler = () => ({ pode_devolver: true, casos: [caso({ estado: 'e2' })] })
    caixa.remove()
    await abrir({ desdizer })
    const certa = 'A devolução não foi registrada. Este caso mudou enquanto você decidia. Confira a ficha atualizada antes de decidir.'
    expect(form().querySelector('.exp-erro').textContent).toBe(certa)
    expect(desdizer).toHaveBeenCalledWith(antes, certa)
  })
  it('resposta perdida e só a ficha relida, com o caso ainda lá: continua incerto, o pedido ainda pode chegar', async () => {
    devolver = () => { throw new Error('Failed to fetch') }
    await abrir()
    await confirmar()
    caixa.remove()
    await abrir()
    expect(form().querySelector('.exp-erro').textContent).toContain('Não foi possível confirmar')
  })
  it('outra pessoa devolveu, e o motivo daqui nunca foi enviado: ele fica à vista e solta a ficha', async () => {
    await abrir()
    clicar('Devolver aos moradores')
    escrever('Meu motivo')
    expect(temDevolucaoPorEnviar('p1')).toBe(true)
    ler = () => ({ pode_devolver: true, casos: [] })
    caixa.remove()
    await abrir()
    expect(caixa.querySelector('.last-review').textContent).toBe('Não há mais o que devolver aquiMotivo que você escreveu: Meu motivo')
    expect(temDevolucaoPorEnviar('p1')).toBe(false)
  })
  // Uma ocorrência pode ter um caso por banimento: devolvido um, o outro continua à espera.
  it.each([['o motivo não enviado', false], ['a recusa', true]])('um caso some e o outro fica, com %s: o que foi escrito aparece, sem dizer que não há mais o que devolver', async (_, recusa) => {
    ler = () => ({ pode_devolver: true, casos: [caso(), caso({ caso: 'c2' })] })
    devolver = () => { throw new Error('estado_mudou') }
    await abrir()
    if (recusa) await confirmar('Meu motivo')
    else { clicar('Devolver aos moradores'); escrever('Meu motivo') }
    ler = () => ({ pode_devolver: true, casos: [caso({ caso: 'c2' })] })
    caixa.remove()
    await abrir()
    expect(caixa.querySelectorAll('.signal')).toHaveLength(1)
    expect(caixa.textContent).not.toContain('Não há mais o que devolver aqui')
    expect(caixa.querySelector('.last-review').querySelectorAll('b')).toHaveLength(0)
    expect(caixa.querySelector('.last-review').textContent)
      .toBe((recusa ? 'A devolução não foi registrada. Este caso mudou enquanto você decidia. Confira a ficha atualizada antes de decidir.' : '') + 'Motivo que você escreveu: Meu motivo')
    expect(temDevolucaoPorEnviar('p1')).toBe(false)
  })
  it('com o envio no caminho, a ficha relida sem o caso não diz que não há o que devolver', async () => {
    let responder
    devolver = () => new Promise((ok) => { responder = ok })
    await abrir()
    await confirmar()
    ler = () => ({ pode_devolver: true, casos: [] })
    caixa.remove()
    await abrir()
    expect(caixa.textContent).toBe('')
    expect(temDevolucaoPorEnviar('p1')).toBe(true)
    responder(FEITO)
    await assentar()
    expect(devolveu).toHaveBeenCalledWith(expect.objectContaining({ titulo: 'Devolução registrada' }), expect.any(String))
    expect(temDevolucaoPorEnviar('p1')).toBe(false)
  })
  it('ids únicos com a Moderação aberta e com dois casos; cada motivo fica ligado ao seu aviso', async () => {
    ler = () => ({ pode_devolver: true, casos: [caso(), caso({ caso: 'c2' })] })
    const daModeracao = document.createElement('form')
    daModeracao.id = 'decision'
    const ajuda = document.createElement('small')
    ajuda.id = 'decision-help'
    daModeracao.append(ajuda)
    document.body.append(daModeracao)
    await abrir()
    for (const b of caixa.querySelectorAll('button').filter((x) => x.textContent === 'Devolver aos moradores')) b.click()
    const todos = (e) => [e, ...[...(e.children ?? [])].flatMap(todos)]
    const ids = todos(document.body).map((e) => e.id).filter(Boolean)
    expect(caixa.querySelectorAll('form')).toHaveLength(2)
    expect(ids).toHaveLength(new Set(ids).size)
    for (const f of caixa.querySelectorAll('form')) {
      const id = f.querySelector('textarea').getAttribute('aria-describedby')
      expect(f.querySelectorAll('small').find((s) => s.id === id).textContent).toContain('Não diga de quem era a conta.')
    }
    expect(ids.join()).not.toMatch(/c1|c2/) // o código do caso não vai para a tela
  })
  it('a ficha já não está à vista: o resultado sai no aviso', async () => {
    devolver = () => { deixarLugar(fichaAberta()); return FEITO }
    await abrir()
    await confirmar()
    expect(devolveu).not.toHaveBeenCalled()
    expect(avisar).toHaveBeenCalledWith(expect.stringContaining('Devolução registrada: JO-00123.'))
  })
})
