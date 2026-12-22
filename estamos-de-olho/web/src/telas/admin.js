import { numero } from '../plural.js'
import { no } from '../dom.js'
import { supabase } from '../supabase.js'
import {
  adminResumo, adminListarObservacao, adminLiberar, adminBanir,
  adminListarEmAnalise, adminDecidirAnalise, adminDecidirVerificacao,
  adminListarDenuncias, adminDecidirDenuncia, adminMetricasPerguntas,
} from '../api.js'
import { categoria } from '../categorias.js'
import { textoMotivoAnalise, textoSinal, textoConta, agruparSinais, textoDenuncia } from '../admin.js'
import { ErroApp, mensagemDe } from '../erros.js'
import { urlsAssinadas } from '../fotos.js'
import { montarSegundaEtapa } from './segunda-etapa.js'

const codigoDe = (err) => (err instanceof ErroApp ? err.codigo : 'desconhecido')

function secao(titulo, ...filhos) {
  const s = no('div', 'detalhe-secao')
  s.append(no('h2', null, titulo), ...filhos)
  return s
}

export function montar(el) {
  let ativo = true
  let seq = 0
  const raiz = no('section', 'admin')
  el.replaceChildren(raiz)

  const aviso = (texto, tipo = 'erro') => {
    const p = no('p', `detalhe-msg ${tipo}`, texto)
    p.setAttribute('role', tipo === 'erro' ? 'alert' : 'status')
    return p
  }

  // Botão que pede "Tem certeza?" antes de chamar; desabilitado durante a chamada.
  function botaoConfirmado(rotulo, acao, classe, aoFalhar, pergunta = null) {
    const caixa = no('span', 'admin-acao')
    const abrir = no('button', classe, rotulo)
    abrir.type = 'button'
    caixa.append(abrir)
    abrir.addEventListener('click', () => {
      const sim = no('button', classe, 'Confirmar')
      sim.type = 'button'
      const nao = no('button', 'secundario', 'Cancelar')
      nao.type = 'button'
      nao.addEventListener('click', () => { caixa.replaceChildren(abrir); abrir.focus() })
      sim.addEventListener('click', () => executar(sim, nao, acao, aoFalhar))
      const aviso = no('strong', null, pergunta || ('Confirmar a ação “' + rotulo + '”?'))
      aviso.setAttribute('role', 'alert')
      caixa.replaceChildren(aviso, sim, nao)
      nao.focus()
    })
    return caixa
  }

  async function executar(sim, nao, acao, aoFalhar) {
    sim.disabled = true
    nao.disabled = true
    try {
      await acao()
      if (!ativo) return
      carregar()
    } catch (err) {
      if (!ativo) return
      aoFalhar(mensagemDe(codigoDe(err)))
      sim.disabled = false
      nao.disabled = false
    }
  }

  // Com pergunta, só age se a pessoa confirmar.
  function botaoDireto(rotulo, acao, classe, aoFalhar, pergunta = null) {
    if (pergunta) return botaoConfirmado(rotulo, acao, classe, aoFalhar, pergunta)
    const b = no('button', classe, rotulo)
    b.type = 'button'
    b.addEventListener('click', async () => {
      b.disabled = true
      try {
        await acao()
        if (!ativo) return
        carregar()
      } catch (err) {
        if (!ativo) return
        aoFalhar(mensagemDe(codigoDe(err)))
        b.disabled = false
      }
    })
    return b
  }

  function itemObservacao(c) {
    const li = no('li', 'admin-item')
    const erro = no('p', 'erro')
    erro.setAttribute('role', 'alert')
    li.append(no('strong', null, c.apelido ?? 'Sem apelido'), no('span', 'dica', textoConta(c.conta_criada_em)))
    const sinais = no('ul', 'admin-sinais')
    for (const s of agruparSinais(c.sinais)) sinais.append(no('li', null, textoSinal(s)))
    const falhou = (t) => { erro.textContent = t }
    li.append(
      sinais,
      no('div', 'admin-botoes'),
      erro,
    )
    li.querySelector('.admin-botoes').append(
      botaoConfirmado('Liberar', () => adminLiberar(c.usuario_id), null, falhou),
      botaoConfirmado('Banir', () => adminBanir(c.usuario_id), 'secundario', falhou),
    )
    return li
  }

  function itemAnalise(p) {
    const li = no('li', 'admin-item')
    const erro = no('p', 'erro')
    erro.setAttribute('role', 'alert')
    const link = no('a', null, categoria(p.categoria)?.rotulo ?? 'Problema')
    link.href = `#/p/${encodeURIComponent(p.problema_id)}`
    const publicar = p.motivo === 'publicacao'
    li.append(
      link,
      no('span', 'dica', `${p.bairro ?? 'Sem bairro'} · ${textoMotivoAnalise(p.motivo)}`),
    )
    const botoes = no('div', 'admin-botoes')
    const falhou = (t) => { erro.textContent = t }
    if (p.motivo === 'verificacao') {
      botoes.append(
        botaoDireto('Continua no mapa', () => adminDecidirVerificacao(p.problema_id, 'continua'), null, falhou),
        botaoDireto('Foi consertado', () => adminDecidirVerificacao(p.problema_id, 'resolvido'), 'secundario', falhou),
        botaoDireto('Era falso', () => adminDecidirVerificacao(p.problema_id, 'falso'), 'secundario', falhou),
      )
      li.append(botoes, erro)
      return li
    }
    botoes.append(
      botaoDireto(publicar ? 'Publicar' : 'Resolver', () => adminDecidirAnalise(p.problema_id, true), null, falhou),
      botaoDireto('Recusar', () => adminDecidirAnalise(p.problema_id, false), 'secundario', falhou),
    )
    li.append(botoes, erro)
    return li
  }

  function itemDenuncia(d, urlFoto) {
    const li = no('li', 'admin-item')
    const erro = no('p', 'erro')
    erro.setAttribute('role', 'alert')
    const link = no('a', null, categoria(d.categoria)?.rotulo ?? 'Relato')
    link.href = `#/p/${encodeURIComponent(d.problema_id)}`
    li.append(link, no('span', 'dica', textoDenuncia(d)))
    if (d.descricao) li.append(no('p', null, d.descricao))
    if (urlFoto) {
      const img = no('img', 'admin-foto')
      img.src = urlFoto
      img.alt = 'Foto do relato'
      li.append(img)
    }
    const motivos = no('ul', 'admin-sinais')
    for (const m of d.motivos ?? []) motivos.append(no('li', null, m))
    const falhou = (t) => { erro.textContent = t }
    const botoes = no('div', 'admin-botoes')
    botoes.append(
      botaoDireto('Ocultar', () => adminDecidirDenuncia(d.relato_id, 'ocultar'), null, falhou,
        'Ocultar este relato? Isso não pode ser desfeito pelo app.'),
      botaoDireto('Dispensar', () => adminDecidirDenuncia(d.relato_id, 'dispensar'), 'secundario', falhou),
    )
    li.append(motivos, botoes, erro)
    return li
  }

  // As fotos são privadas: uma só chamada assina todas (600 s). Sem assinatura, o item aparece
  // sem foto. A seção mostra "Carregando..." até lá; as outras já estão na tela.
  async function preencherDenuncias(marcador, r, minha) {
    let bloco
    if (r.status !== 'fulfilled') bloco = aviso(mensagemDe(codigoDe(r.reason)))
    else if (!(r.value ?? []).length) bloco = no('p', 'dica', 'Nada para revisar agora.')
    else {
      const itens = r.value
      const urls = await urlsAssinadas(supabase, itens.map((d) => d.foto_path).filter(Boolean))
      if (!ativo || minha !== seq) return
      bloco = no('ul', 'admin-lista')
      for (const d of itens) bloco.append(itemDenuncia(d, d.foto_path ? urls.get(d.foto_path) ?? null : null))
    }
    marcador.replaceWith(bloco)
  }

  // Métricas das perguntas: chegam depois das listas, sem segurar a primeira pintura. Sem taxa:
  // "exibidas" só conta a partir desta versão do app.
  async function preencherPerguntas(marcador, minha) {
    let bloco
    try {
      const m = await adminMetricasPerguntas(30)
      if (!ativo || minha !== seq) return
      bloco = no('div')
      const ul = no('ul', 'admin-lista')
      for (const [rotulo, chave] of [
        ['Geradas', 'geradas'], ['Exibidas', 'exibidas'], ['Respondidas', 'respondidas'],
        ['Dispensadas', 'dispensadas'], ['Vencidas', 'vencidas'],
      ]) {
        ul.append(no('li', 'admin-item', `${rotulo}: ${numero(m?.[chave] ?? 0)}`))
      }
      bloco.append(ul, no('p', 'dica', 'Exibidas: contadas a partir desta versão do app.'))
    } catch (err) {
      if (!ativo || minha !== seq) return
      bloco = aviso(mensagemDe(codigoDe(err)))
    }
    marcador.replaceWith(bloco)
  }

  const lista = (itens, fazer) => {
    if (!itens.length) return no('p', 'dica', 'Nada para revisar agora.')
    const ul = no('ul', 'admin-lista')
    for (const i of itens) ul.append(fazer(i))
    return ul
  }

  async function carregar() {
    const minha = ++seq
    try {
      const resumo = await adminResumo()
      if (!ativo || minha !== seq) return
      if (resumo == null) {
        const voltar = no('a', 'btn secundario', 'Ir para o mapa')
        voltar.href = '#/mapa'
        raiz.replaceChildren(no('p', null, 'Esta página é só para administradores.'), voltar)
        return
      }
      if (resumo.precisa_mfa) {
        await montarSegundaEtapa(raiz, {
          estaAtivo: () => ativo && minha === seq,
          aoConcluir: () => carregar(),
        })
        return
      }
      // uma lista que falha não derruba a outra
      const [obs, analise, den] = await Promise.allSettled([adminListarObservacao(), adminListarEmAnalise(), adminListarDenuncias()])
      if (!ativo || minha !== seq) return
      const conteudo = (r, fazer) =>
        (r.status === 'fulfilled' ? lista(r.value ?? [], fazer) : aviso(mensagemDe(codigoDe(r.reason))))
      const marcador = no('p', 'dica', 'Carregando...')
      const marcadorPerguntas = no('p', 'dica', 'Carregando...')
      raiz.replaceChildren(
        no('h1', null, 'Administração'),
        secao('Contas em observação', conteudo(obs, itemObservacao)),
        secao('Problemas em análise', conteudo(analise, itemAnalise)),
        secao('Denúncias', marcador),
        secao('Perguntas (30 dias)', marcadorPerguntas),
      )
      preencherDenuncias(marcador, den, minha)
      preencherPerguntas(marcadorPerguntas, minha)
    } catch (err) {
      if (!ativo || minha !== seq) return
      raiz.replaceChildren(aviso(mensagemDe(codigoDe(err))))
    }
  }

  raiz.append(no('p', 'dica', 'Carregando...'))
  carregar()
  return () => { ativo = false }
}
