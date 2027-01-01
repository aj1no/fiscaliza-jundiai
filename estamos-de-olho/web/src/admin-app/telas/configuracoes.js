// Tela I · Central de Configurações (kit: configuracoes.js; capturas 26, 27, 28 e 37): as 13 regras, as metas dos emblemas e o
// histórico. O que a pessoa muda fica num rascunho na memória, e o simulador usa esse rascunho. Só "Revisar alterações" grava, com
// a versão lida ao abrir: se outra pessoa salvou antes, o servidor recusa. Depois de mudar metas, os níveis são recalculados aos
// poucos no servidor, e a tela acompanha.
import { no } from '../../dom.js'
import { unidadeSegundoCriterio } from '../../eu-regras.js'
import { SELOS, arteDe } from '../../selos.js'
import { criarBloco, criarConsulta } from '../bloco.js'
import { abrirDialogo } from '../dialogo.js'
import { ErroPainel, mensagemDe } from '../erros.js'
import { montarEstado } from '../estados.js'
import { contagem, data, hora, numero, plural } from '../formato.js'
import { svg } from '../graficos.js'
import { icone } from '../icones.js'
import { METAS_PADRAO, ORDEM_DO_PAINEL, chaveDaMeta, comUnidade, diferencas, emblemaDa, errosDoRascunho, metasPadraoDe, niveisDe, nomeDaChave, padroes, pedidoDe, planificar, rebasear } from '../metas.js'
import { botao, estadoDoErro } from '../pecas.js'
import { registrarCache } from '../sessao.js'
import { agrupa, chances, consertado, decisaoDaPendencia, motivosDaRecusa, nivelDe, perguntaVenceu, podeReceber, publicadoVaiParaAnalise } from '../simulador.js'

const ABAS = [['shield-check', 'Validação'], ['award', 'Emblemas'], ['history', 'Histórico']]
const GRUPOS = [
  ['locate-fixed', 'Localização e presença', {
    raio_presenca_m: 'Distância máxima entre o morador e o problema.',
    precisao_max_m: 'Margem de erro máxima aceita na leitura.',
    idade_max_s: 'Após esse tempo, solicite uma nova leitura.',
    raio_agrupamento_m: 'Una registros próximos da mesma categoria.',
  }],
  ['shuffle', 'Sorteio de validação', {
    sorteio_chance_pct: 'Probabilidade inicial de receber uma pergunta.',
    sorteio_chance_max_pct: 'Teto da chance dobrada: contas com mais de 30 dias e relato que já deu pontos.',
    dias_ampliar_sorteio: 'Espera para a pendência ter 100% de chance e para perguntar de novo sobre um caso no mapa.',
    sorteio_validade_min: 'Validade da pergunta sorteada.',
    sorteio_max_dia: 'Máximo de perguntas sorteadas em 24 horas.',
  }],
  ['users', 'Decisões da comunidade', {
    confirmacoes_sorteadas_publicar: 'Respostas positivas de pessoas sorteadas.',
    nao_para_descartar: 'Respostas negativas sem nenhum voto positivo.',
    nao_para_analise: 'Negativas seguidas em ocorrência já publicada.',
    confirmacoes_para_resolver: 'Confirmações necessárias para marcar como resolvido.',
  }],
]
const REGRAS_DE_VOTO = ['confirmacoes_sorteadas_publicar', 'nao_para_descartar', 'nao_para_analise']
const SEM_ALTERAR = 'Seu acesso não inclui alterar as Configurações.'
const CONFLITO = 'Outra aba salvou alterações. Recarregue antes de editar.'
const SO_NOVAS = ' Só com contas novas, iria antes para análise.'
const MOTIVO_MAXIMO = 180
const AMOSTRA = { distance: 120, error: 35, seconds: 12, near: 65, votes: 1, days: 2, negative: 0, repairs: 2, elapsed: 4, received: 1, amount: 12, spread: 4 }
const maiuscula = (t) => t[0].toUpperCase() + t.slice(1)
const comId = (e, id) => { e.id = id; return e }

// Vale enquanto o painel está aberto, como no kit, e some na troca de conta. atual e versao: o que o servidor tinha quando o
// rascunho começou.
const guardado = registrarCache({ clear() { Object.assign(this, { atual: null, rascunho: null, versao: null, aba: 0, emblema: ORDEM_DO_PAINEL[0], amostra: { ...AMOSTRA } }) } })
guardado.clear()

export function montarConfiguracoes({ raiz: pagina, cabecalho, dados, can, avisar, aoDecidir, intervalo = 5000 }) {
  const controle = new AbortController()
  const sinal = controle.signal
  const altera = can('configuracoes', 'w')
  const vePessoas = can('comunidade', 'r')
  const operacao = dados.intencao()
  const g = guardado
  let config = null // admin_config_ler: as faixas e a chave do sorteio
  let conflito = false
  let pessoas = null // admin_distribuicao_emblemas, ou 'erro'
  let espera // a próxima consulta do recálculo
  let enviando = false

  // ===== moldura =====
  const raiz = comId(no('div'), 'settings')
  const acoes = no('div', 'cfg-actions')
  const restaurar = comId(botao('btn', icone('rotate-ccw'), 'Restaurar padrões'), 'cfg-reset')
  const salvar = comId(botao('primary', icone('save'), 'Salvar alterações'), 'cfg-save')
  restaurar.disabled = salvar.disabled = true
  if (altera) {
    acoes.append(restaurar, salvar)
    cabecalho.append(acoes)
  }
  document.body.classList.add('settings-mode')
  const barra = no('div', 'cfg-bar')
  const abas = no('div', 'cfg-tabs')
  const botoesDasAbas = ABAS.map(([desenho, rotulo], i) => {
    const b = botao('', icone(desenho), rotulo)
    b.dataset.tab = String(i)
    b.addEventListener('click', () => { g.aba = i; mostrar() })
    return b
  })
  abas.append(...botoesDasAbas)
  const situacao = comId(no('div'), 'cfg-state')
  barra.append(abas, situacao)
  const falha = comId(no('div'), 'cfg-error')
  falha.setAttribute('role', 'alert')
  const recalculo = comId(no('div'), 'cfg-recalculo')
  recalculo.setAttribute('role', 'status')
  const corpo = no('div')
  pagina.replaceChildren(raiz)

  const $ = (id) => raiz.querySelector('#' + id)
  const marcados = (chave) => [...raiz.querySelectorAll('input')].filter((e) => chave in e.dataset)
  const erros = () => errosDoRascunho(g.rascunho, config.faixas)
  const nome = (chave) => nomeDaChave(chave, config.faixas)
  const arte = (codigo, nivel = 1) => { const i = no('img'); i.alt = ''; i.src = arteDe(codigo, nivel); return i }
  const titulo = (desenho, texto) => {
    const h = no('h2')
    const s = no('span', 'cfg-ic')
    s.append(icone(desenho))
    h.append(s, texto)
    return h
  }

  // ===== campos e réguas =====
  function campo(chave, rotulo, { unidade, minimo = 1, maximo = 2147483647 } = {}) {
    const s = no('span', 'cfg-input')
    const i = no('input')
    i.type = 'number'
    for (const [k, v] of Object.entries({ step: 1, min: minimo, max: maximo, 'aria-label': rotulo })) i.setAttribute(k, v)
    i.dataset.val = chave
    i.disabled = !altera
    i.addEventListener('input', () => { g.rascunho[chave] = i.value === '' ? null : Number(i.value); atualizar() })
    s.append(i)
    if (unidade) { const u = no('span'); u.dataset.unidade = unidade; s.append(u) }
    return s
  }
  function regua(chave, texto, maximo, unidade = '') {
    const l = no('label', 'cfg-slider')
    const i = no('input')
    i.type = 'range'
    for (const [k, v] of Object.entries({ 'aria-label': texto, min: chave === 'error' ? 1 : 0, max: maximo })) i.setAttribute(k, v)
    i.dataset.test = chave
    i.dataset.unit = unidade
    i.value = String(g.amostra[chave])
    i.addEventListener('input', atualizar)
    l.append(texto, comId(no('output'), 'out-' + chave), i)
    return l
  }
  function dobra(rotulo, ...filhos) {
    const d = no('details')
    d.append(no('summary', null, rotulo), ...filhos)
    return d
  }

  // ===== validação =====
  function validacao() {
    const pilha = no('div', 'cfg-stack')
    for (const [desenho, rotulo, ajudas] of GRUPOS) {
      const s = no('section', 'box')
      s.append(titulo(desenho, rotulo))
      if (desenho === 'shuffle' && !config.sorteio_ativo) s.append(no('small', null, 'O sorteio está desligado. Estas regras só valem quando ele for ligado, e isso não é feito pelo painel.'))
      for (const [chave, ajuda] of Object.entries(ajudas)) {
        const f = config.faixas.find((x) => x.chave === chave)
        const l = no('label', 'cfg-field')
        const t = no('span')
        t.append(no('strong', null, f.rotulo), no('small', null, ajuda))
        l.append(t, campo(chave, f.rotulo, f))
        s.append(l)
      }
      pilha.append(s)
    }
    const sim = no('div', 'cfg-sim box')
    const topo = no('div', 'cfg-top')
    const linha = no('div', 'row')
    linha.append(no('h2', null, 'Simular um relato'), icone('flask-conical'))
    topo.append(linha, comId(no('div'), 'cfg-geo'))
    const resposta = comId(no('div'), 'cfg-answer')
    resposta.setAttribute('role', 'status')
    const teste = no('div', 'cfg-pad')
    teste.append(resposta,
      regua('distance', 'Distância até o problema', 500, 'm'), regua('error', 'Margem de erro do GPS', 250, 'm'), regua('seconds', 'Idade da leitura', 180, 's'),
      dobra('Testar agrupamento e publicação', regua('near', 'Outro caso do mesmo tipo', 300, 'm'), regua('votes', 'Votos positivos', 15, 'votos'), regua('days', 'Tempo em validação', 30, 'dias'), comId(no('p'), 'cfg-votes')),
      dobra('Testar perguntas e decisões', regua('received', 'Sorteios nas últimas 24 h', 20), regua('elapsed', 'Tempo para responder', 60, 'min'), regua('negative', 'Negativas seguidas', 15), regua('repairs', 'Confirmações de conserto', 15), comId(no('p'), 'cfg-decisions')),
      no('small', null, 'Teste local com as regras em edição. Nenhum relato será criado.'))
    sim.append(topo, teste)
    const lado = no('div', 'cfg-side')
    lado.append(sim, perguntas())
    const grade = no('div', 'cfg-grid')
    grade.append(pilha, lado)
    return grade
  }

  function pintarSimulacao(valido) {
    const { distance: distancia, error: precisao, seconds: idade, near, votes, days, received, elapsed, negative, repairs } = g.amostra
    const r = g.rascunho
    const motivos = motivosDaRecusa({ distancia, precisao, idade }, r)
    const ok = valido && !motivos.length
    const raio = Math.max(0, r.raio_presenca_m || 0)
    const escala = 105 / Math.max(200, raio, distancia)
    const x = 137 + distancia * escala
    const desenho = svg('svg', { viewBox: '0 0 340 165', 'aria-hidden': 'true' })
    const pino = svg('g', { transform: `translate(${x},88)` })
    pino.append(svg('path', { d: 'M0 0Q-16 -16 -16 -26A16 16 0 1 1 16 -26Q16 -16 0 0', fill: ok ? '#82eda6' : '#ffb091' }), svg('circle', { cy: -26, r: 6, fill: '#073c34' }))
    desenho.append(
      svg('path', { d: 'M-10 31L350 131M-15 128L236 -8M39 -5L101 178M300 -12L235 176M-10 80L350 180M182 -10L253 181M-10 160L350 61M98 -15L161 185', stroke: '#316257', 'stroke-width': 7, fill: 'none' }),
      svg('circle', { cx: 137, cy: 88, r: raio * escala, fill: '#82eda631', stroke: '#82eda6', 'stroke-width': 1.5, 'stroke-dasharray': '5 4' }),
      svg('path', { d: `M137 88H${x}`, stroke: 'white', 'stroke-width': 2, 'stroke-dasharray': '4 4' }),
      svg('circle', { cx: 137, cy: 88, r: 13, fill: '#82eda64d' }),
      svg('circle', { cx: 137, cy: 88, r: 6, fill: '#82eda6', stroke: 'white', 'stroke-width': 2 }),
      pino,
      svg('text', { x: 137, y: 119, 'font-family': 'M', 'font-weight': 800, 'font-size': 12, fill: 'white', 'text-anchor': 'middle' }, 'Você'),
    )
    $('cfg-geo').replaceChildren(desenho)
    const resposta = $('cfg-answer')
    resposta.className = ok ? 'cfg-ok' : 'cfg-no'
    resposta.replaceChildren(icone(ok ? 'circle-check' : 'circle-alert'), document.createTextNode(!valido ? 'Revise os valores' : ok ? 'Localização aceita' : 'Recusada · ' + motivos.join(', ')))
    $('cfg-votes').textContent = valido ? (agrupa(near, r) ? 'Agrupar no caso próximo. ' : 'Criar um novo caso. ') + publicacao(votes, days, r) : 'Revise os valores.'
    $('cfg-decisions').textContent = valido ? [
      ...(config.sorteio_ativo ? [
        podeReceber(received, r) ? 'Pode receber outra pergunta.' : 'Limite diário atingido.',
        perguntaVenceu(elapsed, r) ? 'Pergunta expirada.' : 'Resposta dentro do prazo.',
        decisaoDaPendencia({ sim: 0, nao: negative }, r) === 'descartar' ? 'Sem votos positivos, a pendência seria descartada.' : 'Sem votos positivos, o caso continuaria pendente.',
        publicadoVaiParaAnalise(negative, r) ? 'Caso publicado iria para análise.' : 'Caso publicado seguiria no mapa.',
      ] : ['O sorteio está desligado: não há perguntas nem votos.']),
      consertado(repairs, r) ? 'Conserto confirmado.' + SO_NOVAS : 'Faltam confirmações de conserto.',
    ].join(' ') : 'Revise os valores.'
  }
  function publicacao(votos, dias, r) {
    if (!config.sorteio_ativo) return `O sorteio está desligado: o caso é publicado com ${contagem(config.relatos_para_publicar, 'relato', 'relatos')}.`
    if (decisaoDaPendencia({ sim: votos, nao: 0 }, r) === 'publicar') return 'Sem respostas negativas, o caso seria publicado.' + SO_NOVAS
    const { inicial, ampliada } = chances(dias, r)
    return `Em validação. Chance de sorteio de ${inicial}%${ampliada === inicial ? '' : `, ou de ${ampliada}% para contas com mais de 30 dias e relato que já deu pontos`}.`
  }

  // D21: as métricas da tela anterior, lidas só quando alguém abre o bloco.
  function perguntas() {
    const lugar = no('div')
    const d = comId(dobra('Como as perguntas estão funcionando', lugar), 'cfg-questions')
    d.className = 'box cfg-questions'
    const antiga = no('a', 'btn', 'Métricas das perguntas (tela anterior)')
    antiga.href = './#/admin?antigo'
    d.append(antiga)
    const bloco = criarBloco({
      alvos: [lugar], sinal,
      pedir: (s) => dados.rpc('admin_metricas_perguntas', { p_dias: 30 }, { sinal: s }),
      pintar: (m) => lugar.replaceChildren(
        no('small', null, `Sorteio ${config.sorteio_ativo ? 'ligado' : 'desligado'}. Perguntas dos últimos 30 dias.`),
        ...[['Geradas', m.geradas], ['Exibidas', m.exibidas], ['Respondidas', m.respondidas], ['Dispensadas', m.dispensadas], ['Vencidas', m.vencidas]].map(([t, n]) => linhaDaMudanca(t, numero(n))),
        no('small', null, 'Exibidas: contadas a partir desta versão do app.')),
      aoFalhar: (e, outra) => lugar.replaceChildren(estadoDoErro(e, outra)),
    })
    let pediu = false
    d.addEventListener('toggle', () => {
      if (!d.open || pediu) return
      pediu = true
      lugar.replaceChildren(no('small', null, 'Carregando…'))
      bloco.carregar()
    })
    return d
  }

  // ===== emblemas =====
  function emblemas() {
    const lista = no('section', 'box cfg-list')
    const topo = no('div', 'row')
    topo.append(no('h2', null, 'Especialidades'), no('b', null, String(ORDEM_DO_PAINEL.length)))
    const detalhe = no('section', 'box cfg-detail')
    const botoes = ORDEM_DO_PAINEL.map((codigo) => {
      const b = botao('', arte(codigo))
      const t = no('span', null, SELOS[codigo].nome)
      t.append(no('small', null, SELOS[codigo].unica ? 'Conquista única' : '3 níveis'))
      b.append(t, icone('chevron-right'))
      b.dataset.badge = codigo
      b.addEventListener('click', () => {
        g.emblema = codigo
        abrirEmblema()
        if (window.innerWidth < 900) detalhe.scrollIntoView()
      })
      return b
    })
    function abrirEmblema() {
      for (const b of botoes) b.setAttribute('aria-pressed', String(b.dataset.badge === g.emblema))
      detalhe.replaceChildren(...metasDoEmblema(g.emblema))
      preencher()
    }
    lista.append(topo, ...botoes)
    const grade = no('div', 'cfg-grid cfg-badges')
    grade.append(lista, detalhe)
    if (vePessoas && !pessoas) lerPessoas.carregar()
    return [grade, abrirEmblema]
  }

  function metasDoEmblema(codigo) {
    const s = SELOS[codigo]
    const capa = no('div', 'cfg-banner')
    const textos = no('div')
    textos.append(no('h2', null, s.nome), no('p', null, s.unica ? 'Conquistado ao publicar o primeiro relato. Esta conquista tem uma única etapa fixa.' : s.acao))
    capa.append(arte(codigo, 3), textos)
    const quantas = vePessoas ? [comId(no('small'), 'cfg-people')] : []
    const miolo = no('div', 'cfg-pad')
    if (s.unica) {
      miolo.append(...quantas)
      return quantas.length ? [capa, miolo] : [capa]
    }
    const unidade = maiuscula(s.unidade[1])
    const variedade = maiuscula(unidadeSegundoCriterio(codigo)[1])
    const topo = no('div', 'row')
    topo.append(no('h3', null, 'Metas por nível'))
    if (altera) {
      const b = comId(botao('', icone('rotate-ccw'), 'Restaurar metas'), 'cfg-original')
      b.addEventListener('click', () => { Object.assign(g.rascunho, metasPadraoDe(codigo)); preencher() })
      topo.append(b)
    }
    const cabeca = no('div', 'cfg-level')
    cabeca.append(no('span', null, 'Nível'), no('span', null, unidade), no('span', null, `${variedade} distintas`))
    const niveis = METAS_PADRAO[codigo].map((_, i) => {
      const l = no('div', 'cfg-level')
      const b = no('b')
      b.append(arte(codigo, i + 1), `Nível ${i + 1}`)
      l.append(b, campo(chaveDaMeta(codigo, i, 0), `${unidade} do nível ${i + 1}`),
        campo(chaveDaMeta(codigo, i, 1), `${variedade} do nível ${i + 1}`, { minimo: 0, ...(s.bairro ? { maximo: 9 } : {}) }))
      return l
    })
    const teste = no('div', 'cfg-test')
    const premio = comId(no('div'), 'cfg-prize')
    premio.setAttribute('role', 'status')
    teste.append(no('h3', null, 'Simular progresso'), regua('amount', unidade, 50), regua('spread', `${variedade} distintas`, s.bairro ? 9 : 52), premio)
    miolo.append(topo, cabeca, ...niveis, no('small', null, `Os dois critérios valem juntos. Use 0 para dispensar a exigência de ${variedade.toLowerCase()} distintas.`), ...quantas, teste)
    return [capa, miolo]
  }

  function pintarProgresso(comErro) {
    const premio = $('cfg-prize')
    if (!premio) return
    const { amount, spread } = g.amostra
    const nivel = nivelDe(amount, spread, niveisDe(g.emblema, g.rascunho))
    if (comErro.some((k) => emblemaDa(k) === g.emblema)) premio.textContent = 'Confira as metas acima.'
    else if (spread > amount) premio.textContent = 'A variedade não pode superar a quantidade.'
    else if (!nivel) premio.textContent = 'Em progresso para o nível 1'
    else premio.replaceChildren(arte(g.emblema, nivel), document.createTextNode(`Nível ${nivel} conquistado`))
  }

  // D21: só para quem vê a Comunidade, que é o portão da RPC.
  const lerPessoas = criarBloco({
    alvos: [], sinal,
    pedir: (s) => dados.rpc('admin_distribuicao_emblemas', {}, { sinal: s }),
    pintar: (r) => { pessoas = r.niveis; pintarPessoas() },
    aoFalhar: () => { pessoas = 'erro'; pintarPessoas() },
  })
  function pintarPessoas() {
    const linha = $('cfg-people')
    if (!linha) return
    const n = Array.isArray(pessoas) ? pessoas.filter((x) => x.codigo === g.emblema).sort((a, b) => a.nivel - b.nivel).map((x) => numero(x.pessoas)) : null
    linha.textContent = 'Pessoas em cada nível: ' + (!n ? (pessoas ? 'indisponível agora.' : 'carregando…')
      : SELOS[g.emblema].unica ? `${n[0]} sem a conquista e ${n[1]} com ela.`
        : `${n[0]} sem nível, ${n[1]} no nível 1, ${n[2]} no nível 2 e ${n[3]} no nível 3.`)
  }

  // ===== histórico =====
  function linhaDaMudanca(rotulo, valor) {
    const d = no('div', 'cfg-diff')
    d.append(no('span', null, rotulo), no('b', null, valor))
    return d
  }
  function historico() {
    const s = no('section', 'box cfg-history')
    const lugar = no('div')
    s.append(titulo('history', 'Histórico de alterações'), no('p', null, 'Últimas 30 versões salvas.'), lugar)
    lugar.replaceChildren(montarEstado('carregando'))
    criarBloco({
      alvos: [lugar], sinal: lugarAtual.signal,
      pedir: (sinalDaLeitura) => dados.rpc('admin_config_historico', { p_limite: 30 }, { sinal: sinalDaLeitura }),
      pintar: ({ itens }) => lugar.replaceChildren(...(itens.some((i) => !i.inicial) ? itens.map(versaoSalva) : [semHistorico()])),
      aoFalhar: (e, outra) => lugar.replaceChildren(estadoDoErro(e, outra)),
    }).carregar()
    return s
  }
  function semHistorico() {
    const d = no('div', 'cfg-empty')
    d.append(icone('history'), no('h3', null, 'Nenhuma alteração salva'), no('p', null, 'Ao salvar, você poderá consultar os valores anteriores e recuperá-los aqui.'))
    return d
  }
  function versaoSalva(v, i) {
    const d = dobra([`${data(v.criado_em)}, ${hora(v.criado_em)}`, v.inicial ? 'Valores iniciais' : v.ator_nome, v.atual && 'Atual'].filter(Boolean).join(' · '))
    d.open = i === 0
    if (v.motivo) d.append(no('p', null, v.motivo))
    d.append(...v.mudancas.map((m) => linhaDaMudanca(m.rotulo, `${numero(m.antes)} → ${numero(m.depois)}`)))
    if (altera && !v.atual) {
      const b = botao('btn', icone('undo-2'), 'Recuperar versão anterior')
      b.dataset.revert = String(v.versao)
      b.addEventListener('click', () => substituir(planificar(v.valores, v.metas)))
      d.append(b)
    }
    return d
  }

  // ===== a tela =====
  let lugarAtual = new AbortController() // as leituras de uma aba acabam quando ela sai
  sinal.addEventListener('abort', () => lugarAtual.abort())
  function mostrar() {
    lugarAtual.abort()
    lugarAtual = new AbortController()
    botoesDasAbas.forEach((b, i) => b.setAttribute('aria-pressed', String(g.aba === i)))
    if (g.aba === 1) {
      const [grade, abrirEmblema] = emblemas()
      corpo.replaceChildren(grade)
      return abrirEmblema()
    }
    corpo.replaceChildren(g.aba ? historico() : validacao())
    preencher()
  }
  // Os valores do rascunho nos campos: ao desenhar, descartar e restaurar.
  function preencher() {
    for (const c of marcados('val')) c.value = String(g.rascunho[c.dataset.val] ?? '')
    const quantia = marcados('test').find((e) => e.dataset.test === 'amount')
    quantia?.setAttribute('max', Math.max(50, g.amostra.amount, Math.min(10000, g.rascunho[chaveDaMeta(g.emblema, 2, 0)] || 0)))
    if (quantia) quantia.value = String(g.amostra.amount)
    pintarPessoas()
    atualizar()
  }
  function atualizar() {
    const comErro = erros()
    const ruins = Object.keys(comErro)
    const mudam = diferencas(g.atual, g.rascunho).length
    salvar.disabled = !mudam || ruins.length > 0 || conflito || enviando
    if (mudam) {
      const b = comId(botao('', `Descartar ${contagem(mudam, 'alteração', 'alterações')}`), 'cfg-discard')
      b.addEventListener('click', () => { g.rascunho = { ...g.atual }; preencher(); botoesDasAbas[g.aba].focus() })
      situacao.replaceChildren(b)
    } else situacao.replaceChildren(icone(altera ? 'hard-drive' : 'lock-keyhole'), document.createTextNode(altera ? 'Salvo no servidor' : SEM_ALTERAR))
    if (conflito) {
      const b = comId(botao('', 'Recarregar'), 'cfg-reload')
      b.addEventListener('click', () => { b.disabled = true; carregar({ porCima: true }) })
      falha.replaceChildren(document.createTextNode(CONFLITO + ' '), b)
    } else if (ruins.length) {
      const b = comId(botao('', `${nome(ruins[0])} · ${comErro[ruins[0]]}`), 'cfg-find')
      b.addEventListener('click', () => irPara(ruins[0]))
      falha.replaceChildren(b)
    } else falha.replaceChildren()
    for (const c of marcados('val')) {
      c.setAttribute('aria-invalid', String(c.dataset.val in comErro))
      const u = c.closest('.cfg-input').querySelector('span')
      if (u) u.textContent = comUnidade(g.rascunho[c.dataset.val], u.dataset.unidade)
    }
    for (const c of marcados('test')) {
      const v = g.amostra[c.dataset.test] = Number(c.value)
      $('out-' + c.dataset.test).textContent = `${numero(v)} ${comUnidade(v, c.dataset.unit)}`.trim()
      const [menor, maior] = [Number(c.getAttribute('min')), Number(c.getAttribute('max'))]
      c.style.setProperty('--fill', (100 * (v - menor)) / (maior - menor) + '%')
    }
    if (g.aba === 0) pintarSimulacao(!ruins.some((k) => !emblemaDa(k)))
    else if (g.aba === 1) pintarProgresso(ruins)
  }
  function irPara(chave) {
    const codigo = emblemaDa(chave)
    g.aba = codigo ? 1 : 0
    if (codigo) g.emblema = codigo
    mostrar()
    marcados('val').find((c) => c.dataset.val === chave).focus()
  }

  // ===== substituir, revisar e salvar =====
  function paragrafo(texto) { return no('p', null, texto) }
  function substituir(valores) {
    const d = no('div', 'cfg-review')
    const b = comId(botao('primary', 'Carregar no editor'), 'cfg-recover')
    d.append(paragrafo('Seu rascunho será substituído. Você poderá revisar os valores antes de salvar.'), b)
    const { fechar } = abrirDialogo({ titulo: 'Substituir as regras em edição?', corpo: [d], reserva: () => botoesDasAbas[0] })
    b.addEventListener('click', () => {
      g.rascunho = { ...valores }
      g.aba = 0
      fechar()
      mostrar()
      window.scrollTo(0, 0)
    })
  }

  // A conta de uma consequência, no lugar dela. Fechada a revisão, a resposta que chegar não vale mais.
  function consequencia(id, { esperando, indisponivel, pedir, dizer }, sinalDaRevisao) {
    const lugar = comId(no('div', 'cfg-impacto'), id)
    lugar.setAttribute('role', 'status')
    lugar.append(paragrafo(esperando))
    criarConsulta(sinalDaRevisao)(pedir).then((r) => { if (!r.velha) lugar.replaceChildren(...dizer(r.dados)) },
      (e) => lugar.replaceChildren(paragrafo(`${indisponivel}${e.codigo === 'tempo_esgotado' ? ': a conta demorou demais' : ''}. Você pode salvar mesmo assim.`)))
    return lugar
  }
  const impacto = (p_metas, s) => consequencia('cfg-impact', {
    esperando: 'Calculando o impacto…', indisponivel: 'Impacto indisponível',
    pedir: (sinalDaConta) => dados.rpc('admin_config_impacto', { p_metas }, { sinal: sinalDaConta }),
    dizer: (linhas) => {
      const mudam = linhas.filter((l) => l.ganham || l.perdem)
      if (!mudam.length) return [paragrafo('Ninguém ganha nem perde nível agora.')]
      const pessoasQue = (n, verbo, verbos) => (n ? [`${contagem(n, 'pessoa', 'pessoas')} ${plural(n, verbo, verbos)}`] : [])
      return mudam.map((l) => linhaDaMudanca(`${SELOS[l.codigo].nome} · Nível ${l.nivel}`, [...pessoasQue(l.ganham, 'ganha', 'ganham'), ...pessoasQue(l.perdem, 'perde', 'perdem')].join(' · ')))
    },
  }, s)
  const conserto = (p_valor, s) => consequencia('cfg-repair', {
    esperando: 'Contando os consertos…', indisponivel: 'Prévia do conserto indisponível',
    pedir: (sinalDaConta) => dados.rpc('admin_config_previa_conserto', { p_valor }, { sinal: sinalDaConta }),
    dizer: ({ resolvidos: r, em_analise: a }) => [paragrafo(!r && !a ? 'Ao salvar, nenhuma ocorrência de hoje muda de situação.'
      : `Ao salvar, ${[r && `${contagem(r, 'ocorrência é resolvida', 'ocorrências são resolvidas')}`, a && `${r ? numero(a) : contagem(a, 'ocorrência', 'ocorrências')} ${plural(a, 'vai', 'vão')} para análise`].filter(Boolean).join(' e ')}.`)],
  }, s)

  function revisar() {
    const mudam = diferencas(g.atual, g.rascunho)
    if (!mudam.length || conflito || enviando || Object.keys(erros()).length) return
    const daRevisao = new AbortController()
    sinal.addEventListener('abort', () => daRevisao.abort(), { signal: daRevisao.signal })
    const pedido = pedidoDe(g.atual, g.rascunho)
    const d = no('div', 'cfg-review')
    const motivo = comId(no('input'), 'cfg-reason')
    motivo.setAttribute('maxlength', MOTIVO_MAXIMO)
    motivo.placeholder = 'Por que mudar essas regras?'
    const rotulo = no('label', null, 'Motivo (opcional)')
    rotulo.append(motivo)
    const enviar = comId(botao('primary', 'Salvar alterações'), 'cfg-confirm')
    const recusa = no('p', 'exp-erro')
    recusa.setAttribute('role', 'alert')
    d.append(
      paragrafo('As regras valem para todo o app assim que forem salvas. Os níveis dos emblemas são recalculados aos poucos.'),
      ...mudam.map((k) => linhaDaMudanca(nome(k), `${numero(g.atual[k])} → ${numero(g.rascunho[k])}`)),
      ...(mudam.some((k) => REGRAS_DE_VOTO.includes(k)) ? [paragrafo('Os casos de hoje não são reavaliados: a regra de votos vale a partir da próxima resposta.')] : []),
      ...(pedido.p_metas ? [impacto(pedido.p_metas, daRevisao.signal)] : []),
      ...(mudam.includes('confirmacoes_para_resolver') ? [conserto(g.rascunho.confirmacoes_para_resolver, daRevisao.signal)] : []),
      rotulo, recusa, enviar)
    const { fechar } = abrirDialogo({ titulo: 'Revisar alterações', corpo: [d], aoFechar: () => { daRevisao.abort(); aberta = false }, reserva: () => botoesDasAbas[g.aba] })
    let aberta = true
    enviar.addEventListener('click', async () => {
      if (enviando) return
      enviando = enviar.disabled = true
      enviar.setAttribute('aria-busy', 'true')
      recusa.textContent = ''
      const rascunho = { ...g.rascunho }
      const args = { ...pedido, p_motivo: motivo.value?.trim() || null, p_versao_esperada: g.versao }
      try {
        const r = await dados.rpc('admin_config_salvar', args, { sinal, escrita: true, operacao: operacao.operacao(JSON.stringify(args)) })
        operacao.concluir()
        enviando = false
        if (sinal.aborted) return
        // Fechado no meio, o salvamento segue: o que foi mexido depois continua no rascunho.
        Object.assign(g, { rascunho: rebasear(rascunho, g.rascunho, rascunho), atual: rascunho, versao: r.versao })
        fechar()
        mostrar()
        const casos = [r.resolvidos && `${contagem(r.resolvidos, 'ocorrência resolvida', 'ocorrências resolvidas')}`, r.em_analise && (r.resolvidos ? contagem(r.em_analise, 'enviada', 'enviadas') : contagem(r.em_analise, 'ocorrência enviada', 'ocorrências enviadas')) + ' para análise'].filter(Boolean)
        avisar('Configurações salvas' + (casos.length ? `. ${casos.join(' e ')}.` : ''))
        aoDecidir()
        if (r.recalculo_id) acompanhar(r.recalculo_id)
      } catch (e) {
        enviando = false
        if (sinal.aborted || e.codigo === 'abortado') return
        conflito = e.codigo === 'versao_conflito'
        atualizar()
        if (conflito) {
          fechar()
          return avisar(CONFLITO)
        }
        enviar.disabled = false
        enviar.removeAttribute('aria-busy')
        const texto = e instanceof ErroPainel ? e.message : mensagemDe('desconhecido')
        if (aberta) recusa.textContent = texto
        else avisar(texto)
      }
    })
  }

  // ===== o recálculo dos níveis =====
  let rodada = 0 // um salvamento novo troca quem é acompanhado
  let seguindo = false // só conta que acabou a quem viu começar
  function pintarRecalculo(r) {
    const contas = r.total == null ? '' : `${numero(r.feitos)} de ${contagem(r.total, 'conta', 'contas')}`
    const texto = {
      rodando: `Recalculando os níveis dos emblemas: ${contas} ${plural(r.total, 'conferida', 'conferidas')}.`,
      falhou: `O recálculo dos níveis parou em ${contas}. O servidor tenta de novo a cada minuto.`,
      concluido: `Níveis dos emblemas recalculados: ${contagem(r.total ?? 0, 'conta conferida', 'contas conferidas')}.`,
    }[r.estado] ?? 'Os níveis dos emblemas começam a ser recalculados em até 1 minuto.'
    const t = no('span', null, texto)
    recalculo.className = 'info'
    recalculo.replaceChildren(icone(r.estado === 'concluido' ? 'circle-check' : 'refresh-cw'), t)
  }
  async function acompanhar(qual = null) {
    clearTimeout(espera)
    const minha = ++rodada
    const vale = () => !sinal.aborted && minha === rodada
    let r
    try { r = await dados.rpc('admin_recalculo_situacao', { p_recalculo: qual }, { sinal }) } catch (e) {
      if (!vale() || !['rede', 'tempo_esgotado'].includes(e.codigo)) return
      r = { id: qual, estado: null }
    }
    if (!vale() || !r) return
    if (r.estado === 'concluido') {
      if (!seguindo) return
      seguindo = false
      pintarRecalculo(r)
      if (vePessoas && pessoas) lerPessoas.carregar()
      return
    }
    if (r.estado) { seguindo = true; pintarRecalculo(r) }
    espera = setTimeout(() => acompanhar(r.estado === 'substituido' ? null : r.id), intervalo)
  }

  // ===== leitura =====
  // porCima: depois de um conflito, o que a pessoa mudou fica sobre os valores novos.
  async function carregar({ porCima = false } = {}) {
    let metas
    try {
      const lidos = await Promise.all([dados.rpc('admin_config_ler', {}, { sinal }), dados.rpc('admin_metas_ler', {}, { sinal })])
      if (sinal.aborted) return
      ;[config, metas] = lidos
    } catch (e) {
      if (sinal.aborted || e.codigo === 'abortado') return
      if (porCima) { avisar(e.message); return atualizar() }
      raiz.replaceChildren(estadoDoErro(e, () => { raiz.replaceChildren(montarEstado('carregando')); carregar() }))
      return
    }
    const novo = planificar(config.valores, metas.metas)
    // Alguém salvou entre as duas leituras: fica a versão menor, e o servidor recusa o salvamento.
    const versao = Math.min(config.versao, metas.versao)
    const pendente = g.rascunho && altera && diferencas(g.atual, g.rascunho).length > 0
    conflito = Boolean(pendente) && !porCima && g.versao !== versao
    if (!conflito) Object.assign(g, { rascunho: pendente ? rebasear(g.atual, g.rascunho, novo) : { ...novo }, atual: novo, versao })
    raiz.replaceChildren(barra, falha, recalculo, corpo)
    restaurar.disabled = false
    mostrar()
  }

  restaurar.addEventListener('click', () => substituir(padroes()))
  salvar.addEventListener('click', revisar)
  raiz.append(montarEstado('carregando'))
  carregar().then(() => { if (config && !sinal.aborted) acompanhar() })

  return {
    dispose() {
      controle.abort()
      clearTimeout(espera)
      acoes.remove()
      document.body.classList.remove('settings-mode')
    },
  }
}
