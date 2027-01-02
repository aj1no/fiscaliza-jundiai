// A aba Notas da ficha. O texto por salvar, a operação dele e as notas salvas daqui ficam com a ocorrência (pelo
// id), em memória, até a troca de conta: a resposta pode chegar com a ficha fechada, reaberta, em outra aba ou
// em outra ocorrência.
import { no } from '../../dom.js'
import { protocoloTexto } from '../formato.js'
import { registrarCache, sinalGlobal } from '../sessao.js'
import { quando } from './ficha-linha.js'

const rascunhos = registrarCache(new Map())
const salvas = registrarCache(new Map())
const rascunhoDe = (dados, id) => {
  if (!rascunhos.has(id)) rascunhos.set(id, { texto: '', intencao: dados.intencao(), enviando: false, falha: '' })
  return rascunhos.get(id)
}
export const temRascunho = (id) => Boolean(rascunhos.get(id)?.texto)
// O que a última tentativa disse, enquanto a nota não for salva nem o texto dela apagado.
export const falhaDaNota = (id) => rascunhos.get(id)?.falha ?? ''

// Junta à ficha as notas salvas daqui que a leitura dela não trouxe (saiu antes da gravação), uma vez cada.
export function juntarNotas(id, ficha) {
  for (const nota of salvas.get(id) ?? []) {
    if (!ficha.notas.some((n) => n.criado_em === nota.criado_em && n.texto === nota.texto)) ficha.notas.unshift(nota)
  }
}

// naTela(): este desenho ainda é o que está à vista. aoSalvar(id): entrega à ficha aberta, seja qual for a aba.
// aoFalhar(id, protocolo): diz a falha onde a pessoa está. aoDesistir(falha): o texto que falhou foi apagado.
// avisar(texto): a linha de aviso desta ficha.
export function pintarNotas({ dados, id, ficha, altera, naTela, avisar, aoSalvar, aoFalhar, aoDesistir }) {
  const daConta = sinalGlobal()
  const log = no('div')
  log.id = 'log'
  const pintarLog = () => log.replaceChildren(...(ficha.notas.length ? ficha.notas.map((n) => {
    const a = no('article')
    a.append(no('small', null, `${n.autor_nome ?? 'Administrador anterior'} · ${quando(n.criado_em)}`), no('p', 'descricao', n.texto))
    return a
  }) : [no('p', null, 'Nenhuma nota ainda.')]))
  pintarLog()
  const partes = [no('h3', null, 'Notas de acompanhamento'), no('p', null, 'Só a equipe vê. Uma nota salva não pode ser editada nem apagada.')]
  if (altera) partes.push(formulario())
  return [...partes, log]

  function formulario() {
    const rascunho = rascunhoDe(dados, id)
    const form = no('form')
    form.id = 'draft'
    const campo = no('textarea')
    campo.required = true
    campo.maxLength = 600
    campo.placeholder = 'Escreva uma observação…'
    campo.setAttribute('aria-label', 'Observação')
    const salvar = no('button', 'primary', 'Salvar nota')
    const pintarEnvio = () => {
      campo.value = rascunho.texto
      salvar.disabled = campo.readOnly = rascunho.enviando
      if (rascunho.enviando) salvar.setAttribute('aria-busy', 'true')
      else salvar.removeAttribute('aria-busy')
    }
    rascunho.repintar = () => { if (naTela()) { pintarLog(); pintarEnvio() } }
    pintarEnvio()
    campo.addEventListener('input', () => {
      rascunho.texto = campo.value
      if (!rascunho.falha || campo.value.trim()) return
      const falha = rascunho.falha
      rascunho.falha = ''
      aoDesistir(falha)
    })
    form.addEventListener('submit', async (e) => {
      e.preventDefault()
      const texto = rascunho.texto.trim()
      if (rascunho.enviando) return
      if (!texto) { avisar('Escreva a nota antes de salvar.'); return campo.focus() }
      rascunho.enviando = true
      rascunho.falha = ''
      avisar('')
      pintarEnvio()
      try {
        const nota = await dados.rpc('admin_nota_adicionar', { p_problema: id, p_texto: texto }, { escrita: true, operacao: rascunho.intencao.operacao(texto) })
        if (daConta.aborted) return
        rascunho.intencao.concluir()
        // Primeiro a nota fica guardada e entra na ficha aberta; só depois o rascunho se esvazia.
        salvas.set(id, [...(salvas.get(id) ?? []), nota])
        aoSalvar(id)
        rascunho.texto = ''
      } catch (erro) {
        if (daConta.aborted || erro.codigo === 'abortado') return
        if (erro.codigo === 'operacao_reutilizada') rascunho.intencao.concluir()
        rascunho.falha = `A nota não foi salva. ${erro.message}`
        aoFalhar(id, protocoloTexto(ficha.protocolo))
      } finally {
        rascunho.enviando = false
      }
      rascunho.repintar()
      if (naTela()) campo.focus({ preventScroll: true })
    })
    form.append(campo, salvar)
    return form
  }
}
