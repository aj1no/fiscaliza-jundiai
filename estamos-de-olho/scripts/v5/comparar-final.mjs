// v5:final — prova visual do app contra as capturas da referência final (18/12): $KIT/capturas/.
// Cada par abre uma rota do app, fotografa, tira da imagem o que é dinâmico ou só da prévia
// (máscaras) e compara com a captura do kit. Grava em docs/v5/final/{app,lado,diff}/.
// Viewports fixos: 390x844 com colorScheme escuro e 1440x960 com colorScheme claro.
// Uso (em web/, depois de `npm run build`): KIT=<pasta do kit> npm run v5:final -- --pares 01,05,14
// O kit é só leitura. Sem --pares, roda todos os pares definidos.
// As tarefas seguintes acrescentam seus pares a PARES.
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium, subirPreview, compararImagens, sqlLocal, SEM_FIXTURE_RODOLFO } from './comum.mjs'
import { ambienteLocal, cliente, sql as sqlTeste, lit } from '../teste/comum.mjs'
import { FESTAS, prepararFesta } from '../teste/rodolfo.mjs'
import { contaAdminMfa, contaSemApelido } from '../teste/admin-mfa.mjs'

const RAIZ = fileURLToPath(new URL('../../', import.meta.url))
const SAIDA = join(RAIZ, 'docs/v5/final/')
const TOLERANCIA = 16 // por canal, como nas outras provas da v5
const ARGS = ['--enable-unsafe-swiftshader']

export const VIEWPORTS = [
  { largura: 390, altura: 844, tema: 'dark' },
  { largura: 1440, altura: 960, tema: 'light' },
]

// Pedaços da captura do kit que só existem na prévia (menu Explorar e aviso de GPS simulado), por
// largura, em px da captura. Saem das duas imagens.
const SO_DA_PREVIA = {
  mapa: { 390: [[10, 88, 160, 32]], 1440: [[632, 16, 176, 32]] },
  menu: { 390: [[266, 8, 110, 54]], 1440: [[1156, 14, 120, 56]] },
}

// Pares de diálogo (08, 10, 11): o kit fotografa o app dentro de um iframe que começa abaixo do cabeçalho da
// prévia (medido nas capturas: 68 px a 390 e 84 px a 1440, a primeira linha da cortina escura do modal).
// O app roda nessa viewport (390x776 e 1440x876) e o kit é cortado nesse ponto; só o interior do diálogo
// de cima entra na porcentagem. A página inteira fica só como informação.
const IFRAME_KIT = { 390: 68, 1440: 84 }
// Pares sem diálogo: acima de 0,5% de pixels diferentes, o par precisa de { teto: { 390, 1440 }, explicacao } aqui.
const TETO_SEM_EXPLICACAO = 0.5
const EXPLICACOES = JSON.parse(readFileSync(new URL('./comparar-final-explicacoes.json', import.meta.url), 'utf8'))
const TETO_MODAL = 3 // % de pixels dentro do diálogo

// Centro de Jundiaí (o mesmo ponto dos testes do banco): dentro da área e do recorte do mapa.
const CENTRO = { latitude: -23.1857, longitude: -46.8978 }

// Sessão de uma conta de teste (`teste:criar`) do Supabase local, gravada no localStorage antes da
// carga: o relato e as ações do detalhe exigem login. A senha fica em scripts/teste/.contas.json
// (fora do git) e nunca é impressa.
const sessaoCache = {}
// `quem`: 'conta' (a primeira de teste:criar) ou 'rodolfo' (o perfil sintético de teste:rodolfo).
// 'admin-aal1', 'admin-aal2' e 'sem-apelido' são contas sintéticas de scripts/teste/admin-mfa.mjs (pares 16 a 18),
// apagadas no fim da execução (apagarContasSinteticas).
const contasSinteticas = {}
async function sessaoSintetica(quem) {
  const env = ambienteLocal()
  const chave = `sb-${new URL(env.url).hostname.split('.')[0]}-auth-token`
  if (quem === 'sem-apelido') {
    contasSinteticas.semApelido ??= await contaSemApelido()
    return { chave, valor: JSON.stringify(contasSinteticas.semApelido.sessao) }
  }
  contasSinteticas.admin ??= await contaAdminMfa()
  return { chave, valor: JSON.stringify(quem === 'admin-aal2' ? contasSinteticas.admin.aal2 : contasSinteticas.admin.aal1) }
}
function apagarContasSinteticas() {
  for (const k of Object.keys(contasSinteticas)) { contasSinteticas[k].apagar(); delete contasSinteticas[k] }
}

async function sessaoDeTeste(quem = 'conta') {
  if (sessaoCache[quem]) return sessaoCache[quem]
  if (['admin-aal1', 'admin-aal2', 'sem-apelido'].includes(quem)) return (sessaoCache[quem] = await sessaoSintetica(quem))
  const env = ambienteLocal()
  const arquivo = JSON.parse(readFileSync(new URL('../teste/.contas.json', import.meta.url), 'utf8'))
  const { email, senha } = quem === 'rodolfo' ? (arquivo.rodolfo ?? {}) : { email: arquivo.contas[0].email, senha: arquivo.senha }
  const { data, error } = await cliente(env.url, env.anon).auth.signInWithPassword({ email, password: senha })
  if (error || !data.session) throw new Error(quem === 'rodolfo' ? 'Login de Rodolfo falhou: rode `npm run teste:rodolfo`.' : 'Login da conta de teste falhou: rode `npm run teste:criar`.')
  sessaoCache[quem] = { chave: `sb-${new URL(env.url).hostname.split('.')[0]}-auth-token`, valor: JSON.stringify(data.session) }
  return sessaoCache[quem]
}

async function contextoComSessao(browser, opcoes, quem = 'conta') {
  const ctx = await browser.newContext({ locale: 'pt-BR', ...opcoes })
  await ctx.addInitScript(({ chave, valor }) => { if (!localStorage.getItem(chave)) localStorage.setItem(chave, valor) }, await sessaoDeTeste(quem))
  return ctx
}

// Um buraco aberto de teste:criar (o par 13 e a prova da presença no detalhe).
const buracoAberto = () => {
  const l = sqlLocal("select id || ' ' || ST_Y(ponto::geometry) || ' ' || ST_X(ponto::geometry) from problemas where status = 'aberto' and categoria = 'buraco' and " + SEM_FIXTURE_RODOLFO + " order by id limit 1")
  if (!l) throw new Error('Nenhum buraco aberto: rode `npm run teste:criar`.')
  const [id, lat, lng] = l.split(' ')
  return { id, latitude: Number(lat), longitude: Number(lng) }
}

// O id (uuid) da conta sintética de teste:rodolfo, para abrir o perfil público dela.
const idDeRodolfo = () => {
  const id = sqlLocal("select id from auth.users where email = 'rodolfo@teste.local'")
  if (!id) throw new Error('Rodolfo não existe: rode `npm run teste:rodolfo`.')
  return id
}

// A festa de Rodolfo pela fixture local (teste:rodolfo --festa): reabre a conquista de `codigo` na fila do
// servidor (apaga a linha de exibição do nível mais alto) ou, sem código, marca tudo como exibido. Nenhum
// ponto é concedido: os níveis já existem na fixture.
const reabrirFesta = (codigo = null) => prepararFesta(idDeRodolfo(), codigo)
// O que cada festa de Rodolfo mostra (níveis da fixture: primeiro relato, caçador II, rua limpa III).
const FESTA_ESPERADA = {
  primeiro_relato: { titulo: 'Nova conquista!', faixa: 'Conquista única', nome: 'Primeiro relato',
    motivo: 'Seu primeiro relato foi publicado! Agora seus vizinhos podem acompanhar o problema com você.' },
  cacador_buracos: { titulo: 'Você chegou à prata!', faixa: 'Nível II · Prata', nome: 'Caçador de buracos',
    motivo: 'Você ajudou a colocar 10 buracos no mapa, com relatos em 3 semanas diferentes.' },
  rua_limpa: { titulo: 'Você chegou ao ouro!', faixa: 'Nível III · Ouro', nome: 'Rua limpa',
    motivo: 'Você registrou 30 pontos de lixo ou entulho ao longo de 8 semanas.' },
}

const esperarEstavel = async (pagina) => {
  await pagina.evaluate(() => document.fonts.ready)
  await pagina.waitForLoadState('networkidle').catch(() => {})
  await pagina.waitForTimeout(500)
}

// id: prefixo numérico da captura; captura: nome do arquivo em $KIT/capturas/ sem a largura;
// rota: hash (ou '' para a home); mascaras: seletores cujo retângulo sai das duas imagens;
// desvios: o que o teste faz de diferente da captura do kit de propósito (impresso na saída);
// inteira: fotografa a página inteira mesmo sem corte; somente: se houver, só o que está dentro desses seletores é comparado; corte: seletor cujo topo
// limita a altura comparada; fixas: retângulos [x,y,l,a] por largura que saem das duas imagens;
// preparar(pagina): espera a tela ficar pronta.
const NOTA_MODAL = 'geometria do kit: o app roda em 390x776 / 1440x876 (a viewport do iframe do kit) e o kit é cortado abaixo do cabeçalho da prévia (68 px / 84 px); a medida é só o interior do diálogo de cima (getBoundingClientRect), sem máscaras; a página inteira sai como informação (campo "página")'
const NOTA_FAIXA = 'faixa "Acesso de demonstração" (só da prévia, previa.css): a prova aplica a mesma regra do kit à página do app e mascara a faixa nas duas imagens, para o formulário ficar na mesma altura'
export const PARES = [
  {
    id: '01', captura: '01-home', rota: '', corte: '#cidade', mascaras: ['#cidade'], fixas: {},
    nota: 'Cabeçalho e chamada. Os Números da cidade ficam de fora (dados do banco, texto e botão diferentes).',
    preparar: async (p) => { await p.waitForSelector('#capa #eu-home'); await esperarEstavel(p) },
  },
  {
    id: '05', captura: '05-mapa', rota: '#mapa', fixas: SO_DA_PREVIA.mapa,
    somente: ['#painel', '#topo', '#baixo', '#barra-fiscal'], mascaras: [],
    desvios: ['#gps recebe a classe ativo (a captura do kit foi feita com GPS ativo)', 'o foco do teclado é tirado do elemento ativo (contorno de foco)'],
    nota: 'Só os controles (painel, ferramentas, GPS, barra de relatar). O mapa e os pinos são dados vivos. A captura do kit foi feita com o GPS ativo: o botão ganha a classe ativo, que é o estado dele com GPS concedido.',
    preparar: async (p) => { await p.waitForSelector('#atlas #painel'); await p.waitForSelector('canvas.maplibregl-canvas'); await esperarEstavel(p); await p.waitForTimeout(1500); await p.evaluate(() => { document.activeElement?.blur(); document.querySelector('#gps')?.classList.add('ativo') }) },
  },
  {
    id: '06', captura: '06-relato', rota: '#mapa/relatar', somente: ['.relatar-folha'], mascaras: [],
    sessao: true, contexto: { permissions: ['geolocation'], geolocation: { ...CENTRO, accuracy: 12 } },
    desvios: ['só a folha "O que você quer relatar?" é comparada: o mapa embaixo é dado vivo (posição do GPS e tiles)'],
    nota: 'Escolha do problema com login de teste e GPS concedido no Centro (precisão 12 m).',
    preparar: async (p) => {
      await p.waitForFunction(() => document.querySelectorAll('.relatar-categorias .mascote-categoria').length === 9 &&
        [...document.querySelectorAll('.mascote-categoria')].every((i) => i.complete), null, { timeout: 15000 })
      await esperarEstavel(p)
      await p.evaluate(() => document.activeElement?.blur())
    },
  },
  {
    id: '13', captura: '13-ocorrencia', rota: () => `#/p/${buracoAberto().id}`, inteira: true, fixas: SO_DA_PREVIA.menu,
    mascaras: ['.detalhe-situacao', '.detalhe-sub', '.detalhe-historico'],
    sessao: true, contexto: () => { const b = buracoAberto(); return { permissions: ['geolocation'], geolocation: { latitude: b.latitude, longitude: b.longitude, accuracy: 12 } } },
    desvios: ['situação, bairro e histórico mascarados: o problema é um buraco aberto de teste:criar, com tempo, contagens e bairro do banco local',
      'faixa do ícone da conta + menu Explorar mascarada nas duas imagens, como no par 14 (o menu é só da prévia)'],
    nota: 'Detalhe de um buraco aberto, com login de teste e GPS no ponto do problema (precisão 12 m).',
    preparar: async (p) => { await p.waitForSelector('.detalhe-acoes button'); await esperarEstavel(p); await p.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0) }) },
  },
  {
    id: '14', captura: '14-e-agora', rota: '#/e-agora', fixas: SO_DA_PREVIA.menu, mascaras: [],
    desvios: ['faixa do ícone da conta + menu Explorar mascarada nas duas imagens: o kit põe o menu (só da prévia) ao lado do ícone da conta e o app não tem esse menu, então o ícone muda de lugar e não existe par equivalente para compará-lo no mesmo ponto'],
    nota: 'A prévia tem o botão do menu Explorar ao lado do ícone da conta; o app não tem esse menu e o ícone da conta fica no canto. A faixa dos dois sai das imagens.',
    preparar: async (p) => { await p.waitForSelector('#tela h1'); await esperarEstavel(p) },
  },
  {
    id: '07', captura: '07-eu', rota: '#/eu', sessao: 'rodolfo', fixas: SO_DA_PREVIA.menu,
    mascaras: ['.conta-v5 .assunto small'],
    desvios: ['tempos relativos ("Há 2 horas", "Ontem"…) mascarados nas duas imagens (dependem da hora da execução)',
      'faixa do ícone da conta + menu Explorar mascarada nas duas imagens, como nos pares 13 e 14 (o menu é só da prévia)'],
    desviosAceitos: ['ordem das conquistas recentes (dados sintéticos)'],
    nota: 'Eu de Rodolfo (teste:rodolfo): 71 relatos, 45 resolvidos, 8 de 13 emblemas. Os destaques seguem a regra real (conquistas mais recentes primeiro): rua_limpa, cacador_buracos, olho_no_mato; a referência mostra o caçador primeiro.',
    preparar: async (p) => {
      await p.waitForSelector('.conta-v5 #historico a')
      await p.waitForFunction(() => [...document.querySelectorAll('.conta-v5 img')].every((i) => i.complete), null, { timeout: 15000 })
      await esperarEstavel(p)
      await p.evaluate(() => { document.activeElement?.blur(); document.querySelector('#tela').scrollTop = 0 })
    },
  },
  {
    id: '08', captura: '08-insignia', rota: '#/eu', sessao: 'rodolfo', modal: true, fixas: {}, teto: TETO_MODAL,
    mascaras: [],
    desvios: [NOTA_MODAL,
      'a vitrine atrás da ficha não entra na medida (só o interior do diálogo); fora do diálogo a página segue a ordem real das conquistas (dados sintéticos)'],
    desviosAceitos: ['ordem das conquistas recentes (dados sintéticos)'],
    nota: 'Ficha do Caçador de buracos (23 buracos, 6 semanas: nível II) aberta pela vitrine da página Eu de Rodolfo.',
    preparar: async (p) => {
      await p.waitForSelector('.conta-v5 #destaques button')
      await p.locator('#destaques button[aria-label^="Caçador de buracos"]').click()
      await p.waitForSelector('dialog#ficha[open] .degraus')
      await p.waitForFunction(() => [...document.querySelectorAll('.conta-v5 img')].every((i) => i.complete), null, { timeout: 15000 })
      await p.mouse.move(0, 0) // o ponteiro parado sobre o botão do diálogo ativaria o :hover (brilho)
      await esperarEstavel(p)
    },
  },
  {
    id: '09', captura: '09-colecao', rota: '#/eu?emblemas', sessao: 'rodolfo', fixas: SO_DA_PREVIA.menu,
    mascaras: [],
    desvios: ['faixa do ícone da conta + menu Explorar mascarada nas duas imagens, como no par 07'],
    nota: 'Coleção "Meus emblemas" de Rodolfo: 13 cartões com os níveis e as barras reais do servidor.',
    preparar: async (p) => {
      await p.waitForSelector('.conta-v5 #lista .selo')
      await p.waitForFunction(() => [...document.querySelectorAll('.conta-v5 img')].every((i) => i.complete), null, { timeout: 15000 })
      await esperarEstavel(p)
      await p.evaluate(() => { document.activeElement?.blur(); document.querySelector('#tela').scrollTop = 0 })
    },
  },
  {
    id: '12', captura: '12-publico', rota: () => `#/u/${idDeRodolfo()}`, fixas: SO_DA_PREVIA.menu, mascaras: [],
    desvios: ['faixa do ícone da conta + menu Explorar mascarada nas duas imagens, como no par 07',
      'visitante anônimo, sem sessão (como pede a prova do perfil público)'],
    nota: 'Perfil público de Rodolfo visto por quem não entrou: faixa com "Juntos de Olho · Jundiaí" e os 8 emblemas conquistados.',
    preparar: async (p) => {
      await p.waitForSelector('.conta-v5 #lista .selo')
      await p.waitForFunction(() => [...document.querySelectorAll('.conta-v5 img')].every((i) => i.complete), null, { timeout: 15000 })
      await esperarEstavel(p)
      await p.evaluate(() => { document.activeElement?.blur(); document.querySelector('#tela').scrollTop = 0 })
    },
  },
  ...FESTAS.map((codigo) => ({
    id: `10-${codigo}`, grupo: '10', captura: `10-${codigo}`, rota: '#/eu', sessao: 'rodolfo', modal: true, fixas: {}, teto: TETO_MODAL,
    contexto: { reducedMotion: 'reduce' },
    mascaras: [],
    desvios: [NOTA_MODAL, 'movimento reduzido (reducedMotion: reduce) no app: os confetes ficam parados na posição final, como na captura do kit',
      'a página Eu atrás da festa não entra na medida (só o interior do diálogo)'],
    desviosAceitos: ['ordem das conquistas recentes (dados sintéticos)'],
    nota: `Festa de ${codigo} de Rodolfo: teste:rodolfo --festa ${codigo} (fixture local) reabre a conquista na fila do servidor e a página Eu, aberta logada, comemora sozinha.`,
    antes: () => reabrirFesta(codigo),
    depois: () => reabrirFesta(),
    preparar: async (p) => {
      await p.waitForSelector('#camada-conta dialog.festa[open]', { timeout: 15000 })
      await p.waitForFunction(() => [...document.querySelectorAll('.conta-v5 img')].every((i) => i.complete), null, { timeout: 15000 })
      await esperarEstavel(p)
      await p.evaluate(() => { document.activeElement?.blur(); document.querySelector('#tela').scrollTop = 0 })
    },
  })),
  // Prévia do Story aberta por cima da festa (kit: validar.mjs, `.festa .story-action` e depois a captura 11).
  ...FESTAS.map((codigo) => ({
    id: `11-${codigo}`, grupo: '11', captura: `11-${codigo}`, rota: '#/eu', sessao: 'rodolfo', modal: true, fixas: {}, teto: TETO_MODAL,
    contexto: { reducedMotion: 'reduce' },
    mascaras: [],
    desvios: [NOTA_MODAL, 'movimento reduzido (reducedMotion: reduce) no app, como no kit',
      'a página Eu atrás da festa e da prévia não entra na medida (só o interior do diálogo de cima, a prévia)',
      'o kit mostra a prévia dentro de um iframe de ~776 px de altura (abaixo do cabeçalho da prévia): 32dvh dá uma miniatura de 248 x 442 e o diálogo centra mais abaixo; o app tem a viewport inteira (844 px): miniatura de 270 x 480 e diálogo centrado na tela. É a mesma regra de CSS (perfil.css, byte a byte)',
      'o foco do teclado é tirado do elemento ativo (contorno de foco do botão fechar)',
      'os PNGs inteiros são medidos à parte (linhas STORY)'],
    desviosAceitos: ['ordem das conquistas recentes (dados sintéticos)'],
    nota: `Prévia do Story de ${codigo} sobre a festa de Rodolfo (teste:rodolfo --festa ${codigo}): "Compartilhar nos Stories" abre "Sua conquista" por cima da festa.`,
    antes: () => reabrirFesta(codigo),
    depois: () => reabrirFesta(),
    preparar: async (p) => {
      await p.waitForSelector('#camada-conta dialog.festa[open]', { timeout: 15000 })
      await p.waitForFunction(() => [...document.querySelectorAll('.conta-v5 img')].every((i) => i.complete), null, { timeout: 15000 })
      await p.locator('#camada-conta dialog.festa[open] .story-action').click()
      await p.waitForSelector('#camada-conta dialog.story-preview[open] a.story-action:not([hidden])', { timeout: 20000 })
      await p.waitForFunction(() => { const i = document.querySelector('dialog.story-preview img'); return i && i.complete && i.naturalWidth > 0 }, null, { timeout: 15000 })
      await p.mouse.move(0, 0)
      await esperarEstavel(p)
      await p.evaluate(() => { document.activeElement?.blur(); document.querySelector('#tela').scrollTop = 0 })
    },
  })),
  {
    id: '02', captura: '02-detalhes', rota: '', inteira: true,
    mascaras: ['#cidade dd', '#cidade .periodo-cidade', '#cidade .participacao', '#detalhes-cidade .numeros-trilho', '#detalhes-cidade .numeros-item.sem-icone .numeros-linha', '#detalhes-cidade .numeros-resolvidos'],
    desvios: ['os nomes e a ordem dos tipos, os bairros e as barras vêm do banco local (dados do teste:criar), então a altura e o conteúdo das listas diferem da captura do kit (dados de exemplo)'],
    nota: 'Home com os detalhes abertos. Valores dos números, período, moradores, barras, resolvidos e nomes dos bairros saem das duas imagens (dados do banco local). Como as listas têm dados diferentes, o par mede o desenho (cores, ondas, tipografia, mascotes) e não o texto.',
    preparar: async (p) => {
      await p.waitForSelector('#capa #eu-home')
      await p.waitForSelector('#ver-numeros:not([disabled])')
      await p.click('#ver-numeros')
      await p.waitForSelector('#detalhes-cidade:not([hidden]) .numeros-corpo')
      await esperarEstavel(p)
      await p.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0) })
    },
  },
  {
    id: '03', captura: '03-projeto', rota: '#sobre', inteira: true, mascaras: [],
    nota: 'Sobre o projeto, com "Licenças e créditos" fechado.',
    preparar: async (p) => { await p.waitForSelector('#pagina-projeto .autor-app'); await esperarEstavel(p); await p.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0) }) },
  },
  {
    id: '04', captura: '04-licencas', rota: '#sobre', inteira: true, mascaras: [],
    nota: 'Sobre o projeto com "Licenças e créditos" aberto e a lista carregada (grupos fechados).',
    preparar: async (p) => {
      await p.waitForSelector('#licencas-app')
      await p.click('#licencas-app > summary')
      await p.waitForSelector('#lista-creditos .lic-grupo')
      await esperarEstavel(p)
      await p.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0) })
    },
  },
  {
    id: '15', captura: '15-entrar', rota: '#/entrar', fixas: SO_DA_PREVIA.menu, mascaras: ['.faixa-previa-prova'],
    desvios: [NOTA_FAIXA, 'faixa do ícone da conta + menu Explorar mascarada nas duas imagens, como no par 14',
      'o foco do teclado é tirado do elemento ativo (contorno de foco)'],
    nota: 'Entrar, como visitante (sem sessão), na aba "Entrar".',
    preparar: async (p) => { await p.waitForSelector('.cartao-form form'); await faixaDaPrevia(p); await esperarEstavel(p); await p.evaluate(() => document.activeElement?.blur()) },
  },
  {
    id: '16', captura: '16-apelido', rota: '#/apelido', sessao: 'sem-apelido', fixas: SO_DA_PREVIA.menu, mascaras: ['.faixa-previa-prova'],
    desvios: [NOTA_FAIXA, 'faixa do ícone da conta + menu Explorar mascarada nas duas imagens, como no par 14',
      'o foco do teclado é tirado do elemento ativo (contorno de foco)'],
    nota: 'Escolha do apelido com uma conta sintética que entrou e ainda não tem apelido (scripts/teste/admin-mfa.mjs, apagada no fim).',
    preparar: async (p) => { await p.waitForSelector('.cartao-form #apelido'); await faixaDaPrevia(p); await esperarEstavel(p); await p.evaluate(() => document.activeElement?.blur()) },
  },
  {
    id: '17', captura: '17-moderacao', rota: '#/admin?antigo', sessao: 'admin-aal2', fixas: SO_DA_PREVIA.menu,
    mascaras: ['#tela section .admin-lista', '#tela section > p.dica'],
    desvios: ['faixa do ícone da conta + menu Explorar mascarada nas duas imagens, como no par 14',
      'o conteúdo das listas (contas, problemas e denúncias) é mascarado: vem do banco local de teste:criar, com outros itens e outra altura que os da prévia',
      'admin sintético com o TOTP confirmado pela API do Supabase local (sessão em aal2, scripts/teste/admin-mfa.mjs, apagado no fim)'],
    nota: 'Administração com a sessão em aal2: os cartões e títulos das seções. As listas são dados vivos.',
    preparar: async (p) => {
      await p.waitForFunction(() => document.querySelectorAll('#tela section h2').length >= 3 && !/Carregando/.test(document.querySelector('#tela').innerText), null, { timeout: 15000 })
      await esperarEstavel(p); await p.evaluate(() => { document.activeElement?.blur(); document.querySelector('#tela').scrollTop = 0; window.scrollTo(0, 0) })
    },
  },
  {
    id: '18', captura: '18-mfa', rota: '#/admin?antigo', sessao: 'admin-aal1', fixas: SO_DA_PREVIA.menu, mascaras: [],
    desvios: ['faixa do ícone da conta + menu Explorar mascarada nas duas imagens, como no par 14',
      'admin sintético com o TOTP já confirmado e uma sessão nova em aal1: a administração pede o código (o foco fica no campo, como no kit)'],
    nota: 'Verificação em duas etapas de um admin com o aplicativo já cadastrado.',
    preparar: async (p) => { await p.waitForSelector('#mfa-codigo'); await esperarEstavel(p) },
  },
]

// Pares 15 e 16: a prévia põe "Acesso de demonstração · Use dados fictícios." acima de todo .cartao-form (regra
// de previa.css, só da prévia). Na prova, o app recebe a mesma regra (só nesta página do navegador de teste)
// para a página ficar com a mesma geometria; a faixa sai das duas imagens.
async function faixaDaPrevia(p) {
  await p.addStyleTag({ content: '#tela:has(.cartao-form):before{content:"Acesso de demonstração · Use dados fictícios.";display:block;text-align:center;font-size:14px;margin:0 auto 16px}' })
  await p.evaluate(() => {
    const tela = document.querySelector('#tela')
    const form = document.querySelector('#tela .cartao-form')
    const t = tela.getBoundingClientRect()
    const topo = t.top + parseFloat(getComputedStyle(tela).paddingTop)
    const m = document.createElement('div')
    m.className = 'faixa-previa-prova'
    Object.assign(m.style, { position: 'absolute', left: '0px', width: '100%', top: `${topo + scrollY}px`, height: `${form.getBoundingClientRect().top - topo}px`, pointerEvents: 'none' })
    document.body.append(m)
  })
}

const nomeArq = (par, vp) => `${vp.largura}-${par.id}`

// Retângulos [x,y,l,a] (px da página) dos seletores. Elementos ocultos não entram.
async function retangulos(pagina, seletores) {
  return pagina.evaluate((sels) => {
    const r = []
    for (const s of sels) for (const e of document.querySelectorAll(s)) {
      const b = e.getBoundingClientRect()
      if (b.width > 0 && b.height > 0) r.push([b.left + scrollX, b.top + scrollY, b.width, b.height])
    }
    return r
  }, seletores)
}

// Corta a imagem em `altura` px (se houver), pinta `cobrir` (retângulos) e, se houver `somente`,
// tudo fora deles, de uma cor lisa. Usa um canvas de uma página qualquer.
async function mascarar(pagina, png, { altura, cobrir, somente }) {
  const b64 = await pagina.evaluate(async ({ b64, altura, cobrir, somente }) => {
    const img = await new Promise((ok, falha) => { const i = new Image(); i.onload = () => ok(i); i.onerror = falha; i.src = 'data:image/png;base64,' + b64 })
    const h = altura ? Math.min(altura, img.height) : img.height
    const c = document.createElement('canvas'); c.width = img.width; c.height = h
    const x = c.getContext('2d')
    x.drawImage(img, 0, 0)
    x.fillStyle = '#ff00ff'
    if (somente) {
      const m = document.createElement('canvas'); m.width = img.width; m.height = h
      const mx = m.getContext('2d'); mx.fillStyle = '#000'
      for (const [rx, ry, rw, rh] of somente) mx.fillRect(Math.floor(rx), Math.floor(ry), Math.ceil(rw), Math.ceil(rh))
      x.globalCompositeOperation = 'destination-in'; x.drawImage(m, 0, 0)
      x.globalCompositeOperation = 'destination-over'; x.fillRect(0, 0, img.width, h)
      x.globalCompositeOperation = 'source-over'
    }
    for (const [rx, ry, rw, rh] of cobrir) x.fillRect(Math.floor(rx), Math.floor(ry), Math.ceil(rw), Math.ceil(rh))
    return c.toDataURL('image/png').split(',')[1]
  }, { b64: png.toString('base64'), altura, cobrir, somente })
  return Buffer.from(b64, 'base64')
}

// Fotografa a página aberta na rota do par. Grava docs/v5/final/app/<largura>-<id>.png já com as
// máscaras e um .json com o que a comparação precisa (altura e retângulos). Devolve o caminho.
export async function capturar(pagina, par, vp) {
  mkdirSync(SAIDA + 'app', { recursive: true })
  const nome = nomeArq(par, vp)
  const corte = par.corte ? (await retangulos(pagina, [par.corte]))[0] : null
  const altura = corte ? Math.round(corte[1]) : null
  const cobrir = [...(await retangulos(pagina, par.mascaras)), ...(par.fixas?.[vp.largura] ?? [])]
  const somente = par.somente ? await retangulos(pagina, par.somente) : null
  // Pares de diálogo: a caixa do diálogo de cima (o último aberto no documento; a prévia vem depois da festa).
  const caixa = par.modal ? await pagina.evaluate(() => {
    const abertos = [...document.querySelectorAll('dialog[open]')]
    const d = abertos[abertos.length - 1]
    if (!d) return null
    const b = d.getBoundingClientRect()
    return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)]
  }) : null
  if (par.modal && !caixa) throw new Error(`par ${par.id}: nenhum diálogo aberto`)
  const bruto = await pagina.screenshot({ fullPage: !!(par.corte || par.inteira), type: 'png' })
  const png = await mascarar(pagina, bruto, { altura, cobrir, somente })
  const arquivo = SAIDA + `app/${nome}.png`
  writeFileSync(arquivo, png)
  writeFileSync(SAIDA + `app/${nome}.json`, JSON.stringify({ altura, cobrir, somente, caixa }))
  return arquivo
}

// Recorta [x,y,l,a] de um PNG (canvas de uma página qualquer).
async function recortar(pagina, png, [x, y, l, a]) {
  const b64 = await pagina.evaluate(async ({ b64, x, y, l, a }) => {
    const img = await new Promise((ok, falha) => { const i = new Image(); i.onload = () => ok(i); i.onerror = falha; i.src = 'data:image/png;base64,' + b64 })
    const c = document.createElement('canvas'); c.width = l; c.height = a
    c.getContext('2d').drawImage(img, x, y, l, a, 0, 0, l, a)
    return c.toDataURL('image/png').split(',')[1]
  }, { b64: png.toString('base64'), x, y, l, a })
  return Buffer.from(b64, 'base64')
}

// Compara a captura do app com a do kit (mesmas máscaras e corte nas duas). Grava lado/<nome>.png
// (kit à esquerda, app à direita) e diff/<nome>.png. `pagina` é uma página qualquer, só para o canvas.
export async function compararComKit(par, vp, pagina) {
  const kit = process.env.KIT
  if (!kit) throw new Error('Defina KIT com a pasta do kit da referência final (Juntos-de-Olho-Claude-Final).')
  mkdirSync(SAIDA + 'lado', { recursive: true }); mkdirSync(SAIDA + 'diff', { recursive: true })
  const nome = nomeArq(par, vp)
  const extra = JSON.parse(readFileSync(SAIDA + `app/${nome}.json`, 'utf8'))
  const arquivoKit = join(kit, 'capturas', `${vp.largura}-${par.captura}.png`)
  const app = SAIDA + `app/${nome}.png`
  let mascaradoKit
  let r
  let pagina_ = null // % da página inteira (só informação nos pares de diálogo)
  if (extra.caixa) {
    // O kit sem o cabeçalho da prévia = a viewport do app; os dois recortados na caixa do diálogo.
    const corte = IFRAME_KIT[vp.largura]
    const kitPng = readFileSync(arquivoKit)
    mascaradoKit = await recortar(pagina, kitPng, [0, corte, vp.largura, vp.altura - corte])
    const tmpKit = join(tmpdir(), `v5final-kit-${nome}.png`)
    writeFileSync(tmpKit, mascaradoKit)
    const inteira = await compararImagens(pagina, tmpKit, app, TOLERANCIA)
    pagina_ = (inteira.pixels / inteira.area) * 100
    const tmpA = join(tmpdir(), `v5final-kit-caixa-${nome}.png`)
    const tmpB = join(tmpdir(), `v5final-app-caixa-${nome}.png`)
    writeFileSync(tmpA, await recortar(pagina, mascaradoKit, extra.caixa))
    writeFileSync(tmpB, await recortar(pagina, readFileSync(app), extra.caixa))
    r = await compararImagens(pagina, tmpA, tmpB, TOLERANCIA)
  } else {
    mascaradoKit = await mascarar(pagina, readFileSync(arquivoKit), extra)
    const tmp = join(tmpdir(), `v5final-kit-${nome}.png`)
    writeFileSync(tmp, mascaradoKit)
    r = await compararImagens(pagina, tmp, app, TOLERANCIA)
  }
  writeFileSync(SAIDA + `diff/${nome}.png`, Buffer.from(r.mapa, 'base64'))
  const lado = await pagina.evaluate(async ({ a, b }) => {
    const carregar = (s) => new Promise((ok, falha) => { const i = new Image(); i.onload = () => ok(i); i.onerror = falha; i.src = 'data:image/png;base64,' + s })
    const [ia, ib] = await Promise.all([carregar(a), carregar(b)])
    const c = document.createElement('canvas'); c.width = ia.width + ib.width + 12; c.height = Math.max(ia.height, ib.height)
    const x = c.getContext('2d'); x.fillStyle = '#888'; x.fillRect(0, 0, c.width, c.height)
    x.drawImage(ia, 0, 0); x.drawImage(ib, ia.width + 12, 0)
    return c.toDataURL('image/png').split(',')[1]
  }, { a: mascaradoKit.toString('base64'), b: readFileSync(app).toString('base64') })
  writeFileSync(SAIDA + `lado/${nome}.png`, Buffer.from(lado, 'base64'))
  return { diferenca: (r.pixels / r.area) * 100, pagina: pagina_, caixa: extra.caixa, lado: SAIDA + `lado/${nome}.png`, diff: SAIDA + `diff/${nome}.png`, medidas: r }
}

// Os ids de --pares (ou null sem a opção). 'story' pede só as provas dos Stories.
const pedidos = () => {
  const i = process.argv.indexOf('--pares')
  return i < 0 ? null : process.argv[i + 1].split(',').map((s) => s.trim())
}

function escolher() {
  const ids = pedidos()
  if (!ids) return PARES
  const faltam = ids.filter((id) => id !== 'story' && !PARES.some((p) => p.id === id || p.grupo === id))
  if (faltam.length) throw new Error(`Par desconhecido: ${faltam.join(', ')}`)
  return PARES.filter((p) => ids.includes(p.id) || ids.includes(p.grupo))
}

// Comportamento dos detalhes dos números (par 02): roda no navegador, conta chamadas de rede.
async function provarDetalhes(browser, base) {
  const falhas = []
  const checar = (nome, ok, detalhe = '') => { console.log(`${ok ? 'OK   ' : 'FALHA'} ${nome}${detalhe ? ' — ' + detalhe : ''}`); if (!ok) falhas.push(nome) }
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'pt-BR' })
  const p = await ctx.newPage()
  let chamadas = 0
  p.on('request', (r) => { if (r.url().includes('rpc/estatisticas')) chamadas++ })
  await p.goto(base, { waitUntil: 'load' })
  await p.waitForSelector('#ver-numeros:not([disabled])')
  const exp = () => p.getAttribute('#ver-numeros', 'aria-expanded')
  const hash = () => p.evaluate(() => location.hash)
  const antes = await hash()
  checar('Fechado ao carregar: aria-expanded=false e área escondida', (await exp()) === 'false' && (await p.locator('#detalhes-cidade').isHidden()))
  await p.click('#ver-numeros')
  await p.waitForSelector('#detalhes-cidade:not([hidden]) .numeros-corpo')
  checar('"Ver detalhes" abre: aria-expanded=true, rótulo "Recolher detalhes"', (await exp()) === 'true' && /Recolher detalhes/.test(await p.textContent('#ver-numeros')))
  checar('Clique não muda location.hash', (await hash()) === antes, `${antes} -> ${await hash()}`)
  checar('Exatamente uma chamada rpc/estatisticas (a da home)', chamadas === 1, `${chamadas}`)
  const tipos = await p.locator('#detalhes-cidade section').first().locator('li').count()
  const temMais = await p.locator('#detalhes-cidade .btn-texto').count()
  if (temMais) {
    await p.click('#detalhes-cidade .btn-texto')
    checar('"Ver todos os tipos" alterna aria-expanded e mostra mais de 3', (await p.getAttribute('#detalhes-cidade .btn-texto', 'aria-expanded')) === 'true' && (await p.locator('#detalhes-cidade section').first().locator('li').count()) > tipos)
  }
  await p.click('#ver-numeros')
  checar('Clicar de novo fecha', (await exp()) === 'false' && (await p.locator('#detalhes-cidade').isHidden()))
  await p.click('#ver-numeros')
  await p.focus('#fim-detalhes')
  await p.keyboard.press('Escape')
  checar('Escape dentro da área fecha e o foco volta a #ver-numeros', (await exp()) === 'false' && (await p.evaluate(() => document.activeElement?.id)) === 'ver-numeros')
  await p.click('#ver-numeros')
  await p.click('#fim-detalhes')
  checar('"Recolher detalhes" do fim fecha', (await exp()) === 'false')
  checar('Ainda uma só chamada rpc/estatisticas depois de abrir e fechar várias vezes', chamadas === 1, `${chamadas}`)
  await p.close()

  // Rede bloqueada: "Tentar novamente" aparece e o clique recarrega.
  const q = await ctx.newPage()
  let bloquear = true
  await q.route('**/rpc/estatisticas*', (r) => (bloquear ? r.abort() : r.continue()))
  await q.goto(base, { waitUntil: 'load' })
  await q.waitForSelector('#cidade .tentar-cidade')
  checar('Rede bloqueada: aparece "Tentar novamente" e o botão fica desabilitado', /Tentar novamente/.test(await q.textContent('#cidade .tentar-cidade')) && (await q.isDisabled('#ver-numeros')))
  bloquear = false
  await q.click('#cidade .tentar-cidade')
  await q.waitForSelector('#cidade .metricas-cidade')
  await q.waitForSelector('#ver-numeros:not([disabled])')
  await q.click('#ver-numeros')
  await q.waitForSelector('#detalhes-cidade:not([hidden]) .numeros-corpo', { timeout: 10000 }).catch(() => {})
  const recarregado = await q.evaluate(() => ({
    metricas: !!document.querySelector('#cidade .metricas-cidade'),
    tentar: document.querySelectorAll('#cidade .tentar-cidade').length,
    aberto: document.querySelector('#ver-numeros')?.getAttribute('aria-expanded'),
    corpo: !!document.querySelector('#detalhes-cidade:not([hidden]) .numeros-corpo'),
  }))
  checar('O clique em "Tentar novamente" recarrega e os detalhes abrem',
    recarregado.metricas && recarregado.tentar === 0 && recarregado.aberto === 'true' && recarregado.corpo, JSON.stringify(recarregado))
  await q.close()

  // #/numeros e #/ranking abrem a home com os detalhes abertos (C6).
  for (const rota of ['#/numeros', '#/ranking']) {
    const r = await ctx.newPage()
    await r.goto(base + rota, { waitUntil: 'load' })
    await r.waitForSelector('#capa #eu-home')
    await r.waitForSelector('#detalhes-cidade:not([hidden]) .numeros-corpo')
    checar(`${rota} abre a home com os detalhes abertos`, (await r.getAttribute('#ver-numeros', 'aria-expanded')) === 'true')
    await r.close()
  }
  await ctx.close()

  // 320 px: sem rolagem horizontal, com os detalhes abertos.
  const cel = await browser.newContext({ viewport: { width: 320, height: 700 }, locale: 'pt-BR' })
  const c = await cel.newPage()
  await c.goto(base + '#/numeros', { waitUntil: 'load' })
  await c.waitForSelector('#detalhes-cidade:not([hidden]) .numeros-corpo')
  await esperarEstavel(c)
  const larg = await c.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth }))
  checar('A 320 px não há rolagem horizontal', larg.sw <= larg.iw, `${larg.sw} <= ${larg.iw}`)
  await cel.close()
  if (falhas.length) throw new Error(`${falhas.length} prova(s) de comportamento falharam`)
}

// Comportamento do Sobre (pares 03 e 04): marca, licenças, teclado, 320 px, falha de rede, download, assinatura.
async function provarSobre(browser, base) {
  const falhas = []
  const checar = (nome, ok, detalhe = '') => { console.log(`${ok ? 'OK   ' : 'FALHA'} ${nome}${detalhe ? ' — ' + detalhe : ''}`); if (!ok) falhas.push(nome) }
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 900 }, locale: 'pt-BR', acceptDownloads: true, serviceWorkers: 'block' })
  const p = await ctx.newPage()
  await p.goto(base + '#sobre', { waitUntil: 'load' })
  await p.waitForSelector('#pagina-projeto .autor-app')
  const marca = p.locator('#pagina-projeto a.assinatura')
  checar('A marca é um link para #inicio-site, sem texto "Voltar ao início" visível',
    (await marca.getAttribute('href')) === '#inicio-site' && !/Voltar ao início/.test(await p.locator('#pagina-projeto').innerText()))
  checar('#licencas-app começa fechado', !(await p.evaluate(() => document.querySelector('#licencas-app').open)))
  const a = await p.evaluate(() => {
    const todos = document.querySelectorAll('.autor-app')
    const e = todos[0]; const c = getComputedStyle(e)
    const pagina = document.querySelector('#pagina-projeto')
    const r = e.getBoundingClientRect()
    return { n: todos.length, ultimo: pagina.lastElementChild === e, tam: c.fontSize, alin: c.textAlign, b: e.querySelector('b').textContent, visivel: r.width > 0 && r.height > 0 && c.visibility !== 'hidden', total: document.body.innerText.split('Aj1no').length - 1 }
  })
  checar('.autor-app: único, último de #pagina-projeto, visível, 11px, centrado, b = Aj1no', a.n === 1 && a.ultimo && a.visivel && a.tam === '11px' && a.alin === 'center' && a.b === 'Aj1no', JSON.stringify(a))
  // Teclado: Enter abre a seção, Space abre um item.
  await p.focus('#licencas-app > summary')
  await p.keyboard.press('Enter')
  await p.waitForSelector('#lista-creditos .lic-grupo')
  checar('Enter abre "Licenças e créditos" e a lista carrega', await p.evaluate(() => document.querySelector('#licencas-app').open))
  await p.focus('#lista-creditos .lic-grupo:nth-of-type(1) > summary')
  await p.keyboard.press('Space')
  const item = p.locator('#lista-creditos .lic-grupo[open] .lic-item > summary').first()
  await item.focus()
  await p.keyboard.press('Enter')
  const pre = p.locator('#lista-creditos .lic-item[open] pre').first()
  checar('Teclado abre grupo e item e mostra o texto da licença', (await pre.isVisible()) && (await pre.innerText()).trim().length > 20)
  checar('Em itens, aria-label do pre cita o pacote', /^Licença de /.test((await pre.getAttribute('aria-label')) ?? ''))
  // Item de texto mais longo, a 320 px.
  const maior = await p.evaluate(async () => (await (await fetch('licencas.json')).json()).grupos.flatMap((g) => g.itens.map((i) => [g.nome, i])).sort((x, y) => y[1].texto.length - x[1].texto.length)[0].map((v, k) => (k ? v.nome : v)))
  const cel = await browser.newContext({ viewport: { width: 320, height: 700 }, locale: 'pt-BR' })
  const c = await cel.newPage()
  await c.goto(base + '#sobre', { waitUntil: 'load' })
  await c.waitForSelector('#licencas-app')
  await c.click('#licencas-app > summary')
  await c.waitForSelector('#lista-creditos .lic-grupo')
  await c.evaluate(([g, n]) => {
    for (const gr of document.querySelectorAll('#lista-creditos .lic-grupo')) if (gr.firstElementChild.textContent === g) { gr.open = true; for (const it of gr.querySelectorAll('.lic-item')) if (it.firstElementChild.textContent.startsWith(n + ' ')) it.open = true }
  }, maior)
  await esperarEstavel(c)
  const larg = await c.evaluate(() => { const pre = document.querySelector('#lista-creditos .lic-item[open] pre'); return { sw: document.documentElement.scrollWidth, iw: innerWidth, pre: pre ? pre.scrollWidth <= pre.clientWidth : false } })
  checar(`A 320 px o texto mais longo (${maior[1]}) não cria rolagem horizontal`, larg.sw <= larg.iw && larg.pre, JSON.stringify(larg))
  await cel.close()
  // Falha de rede e nova tentativa.
  const q = await ctx.newPage()
  let bloquear = true
  await q.route('**/licencas.json', (r) => (bloquear ? r.abort() : r.continue()))
  await q.goto(base + '#sobre', { waitUntil: 'load' })
  await q.waitForSelector('#licencas-app')
  await q.click('#licencas-app > summary')
  await q.waitForFunction(() => /Não foi possível carregar a lista/.test(document.querySelector('#lista-creditos').textContent))
  checar('Com licencas.json bloqueado aparece a mensagem de erro e não há grupos', (await q.locator('#lista-creditos .lic-grupo').count()) === 0
    && /Não foi possível carregar a lista\. Tente abrir a seção novamente ou baixe o arquivo abaixo\./.test(await q.textContent('#lista-creditos')))
  await q.click('#licencas-app > summary'); bloquear = false
  await q.click('#licencas-app > summary')
  await q.waitForSelector('#lista-creditos .lic-grupo')
  checar('Ao reabrir com a rede liberada a lista carrega, sem a mensagem de erro', (await q.locator('#lista-creditos .lic-grupo').count()) >= 5 && !/Não foi possível/.test(await q.textContent('#lista-creditos')))
  // Download do TXT.
  const [dl] = await Promise.all([q.waitForEvent('download'), q.click('.baixar-creditos')])
  const caminho = await dl.path()
  const sha = (b) => createHash('sha256').update(b).digest('hex')
  const baixado = sha(readFileSync(caminho))
  const emDist = sha(readFileSync(join(RAIZ, 'web/dist/licencas.txt')))
  checar('O TXT baixado tem o mesmo SHA-256 de dist/licencas.txt', baixado === emDist, baixado.slice(0, 12))
  // Outras telas não têm "Aj1no".
  for (const rota of ['', '#mapa', '#/e-agora', '#/eu', '#/entrar']) {
    const o = await ctx.newPage()
    await o.goto(base + rota, { waitUntil: 'load' }); await esperarEstavel(o)
    checar(`Nenhum "Aj1no" em ${rota || 'home'}`, !(await o.evaluate(() => document.body.innerText.includes('Aj1no'))))
    await o.close()
  }
  await ctx.close()
  if (falhas.length) throw new Error(`${falhas.length} prova(s) do Sobre falharam`)
}

// Presença (pares 05, 06 e 13): GPS concedido, impreciso, negado, fora da cidade, aba oculta e
// leitura vencida com a descrição e a foto já preenchidas. Nenhum relato é gravado.
async function provarPresenca(browser, base) {
  const falhas = []
  const checar = (nome, ok, detalhe = '') => { console.log(`${ok ? 'OK   ' : 'FALHA'} ${nome}${detalhe ? ' — ' + detalhe : ''}`); if (!ok) falhas.push(nome) }
  const vp = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 }
  const relatos = []
  const espiarRelatos = (p) => p.on('request', (r) => { if (/\/rest\/v1\/rpc\/relatar\b/.test(r.url())) relatos.push(r.url()) })
  const texto = (p) => p.evaluate(() => document.body.innerText)

  // Da escolha da categoria até o passo "Onde?", com "Confirmar este ponto" (ou "Não, é outro
  // problema", se já houver um parecido perto) clicado quando estiver pronto.
  async function ateConfirmar(p) {
    await p.goto(base + '#mapa/relatar', { waitUntil: 'load' })
    await p.waitForSelector('.relatar-categorias .relatar-categoria')
    await p.click('.relatar-categorias .relatar-categoria:has-text("Outro")')
    const pronto = p.locator('.relatar-folha button:not([disabled])', { hasText: /Confirmar este ponto|Não, é outro problema/ })
    await pronto.first().waitFor({ timeout: 20000 })
    await pronto.first().click()
  }

  // 1. concedida no Centro, precisão 12: chega ao passo da foto e da descrição
  let ctx = await contextoComSessao(browser, { ...vp, permissions: ['geolocation'], geolocation: { ...CENTRO, accuracy: 12 } })
  let p = await ctx.newPage(); espiarRelatos(p)
  await ateConfirmar(p)
  await p.waitForSelector('#relatar-descricao', { timeout: 10000 }).catch(() => {})
  checar('GPS concedido no Centro (12 m): o relato chega ao passo da descrição', await p.locator('#relatar-descricao').isVisible())

  // 6. relógio avançado 31 s com a descrição escrita e a foto anexada: o envio pede atualização
  await p.fill('#relatar-descricao', 'descrição da prova de presença')
  await p.setInputFiles('#relatar-foto', { name: 'prova.jpg', mimeType: 'image/jpeg', buffer: JPEG_PROVA })
  await p.waitForSelector('.relatar-previa img', { timeout: 10000 }).catch(() => {})
  const fotoAntes = await p.locator('.relatar-previa img').count()
  await p.evaluate(() => {
    // todo texto que a mensagem do passo da foto mostra, em ordem
    window.__avisos = []
    const msg = document.querySelector('.relatar .detalhe-msg')
    new MutationObserver(() => { const t = msg.textContent; if (t && window.__avisos.at(-1) !== t) window.__avisos.push(t) })
      .observe(msg, { childList: true, characterData: true, subtree: true })
  })
  await p.clock.install()
  await p.clock.fastForward(31000)
  await p.click('button:has-text("Enviar relato")')
  await p.waitForFunction(() => /Localização atualizada\. Toque em enviar\./.test(document.body.innerText), null, { timeout: 5000 }).catch(() => {})
  const avisos = await p.evaluate(() => window.__avisos)
  const depois = await p.evaluate(() => ({
    descricao: document.querySelector('#relatar-descricao')?.value,
    foto: document.querySelectorAll('.relatar-previa img').length,
    passo: document.querySelector('.relatar h1')?.textContent,
  }))
  checar('Relógio +31 s: o envio pede "Atualize sua localização para relatar.", renova e termina em "Localização atualizada. Toque em enviar."; não chama relatar',
    avisos[0] === 'Atualize sua localização para relatar.' && avisos.at(-1) === 'Localização atualizada. Toque em enviar.' && relatos.length === 0, `avisos ${JSON.stringify(avisos)}; relatar chamado ${relatos.length}x`)
  checar('Relógio +31 s: o aviso de sucesso é status (não alerta) e a pessoa não é reenviada sozinha',
    (await p.locator('.relatar .detalhe-msg').getAttribute('role')) === 'status' && relatos.length === 0)
  checar('Relógio +31 s: a descrição e a foto continuam lá, no mesmo passo',
    depois.descricao === 'descrição da prova de presença' && fotoAntes === 1 && depois.foto === 1 && depois.passo === 'Quer mandar uma foto?', JSON.stringify(depois))
  await ctx.close()

  // 2. precisão 150: aviso de GPS impreciso, "Tentar de novo" e envio bloqueado
  ctx = await contextoComSessao(browser, { ...vp, permissions: ['geolocation'], geolocation: { ...CENTRO, accuracy: 150 } })
  p = await ctx.newPage(); espiarRelatos(p)
  await ateConfirmar(p)
  await p.waitForFunction(() => /GPS impreciso\./.test(document.body.innerText), null, { timeout: 5000 }).catch(() => {})
  const t2 = await texto(p)
  checar('Precisão 150 m: "GPS impreciso. Margem de erro de 150 m. Aguarde até cair para 100 m ou menos." e "Tentar de novo"',
    t2.includes('GPS impreciso. Margem de erro de 150 m. Aguarde até cair para 100 m ou menos.') && (await p.locator('.relatar-folha button', { hasText: 'Tentar de novo' }).count()) === 1)
  checar('Precisão 150 m: o envio fica bloqueado (sem passo da foto e sem chamar relatar)',
    (await p.locator('#relatar-descricao').count()) === 0 && relatos.length === 0, `relatar chamado ${relatos.length}x`)
  await ctx.close()

  // 3. negada: o mapa continua consultável e aparece o pedido de permissão
  ctx = await browser.newContext({ ...vp, locale: 'pt-BR', permissions: [] })
  p = await ctx.newPage()
  await p.goto(base + '#mapa', { waitUntil: 'load' })
  await p.waitForSelector('canvas.maplibregl-canvas')
  await p.waitForFunction(() => /Permita a localização no navegador para relatar\./.test(document.body.innerText), null, { timeout: 10000 }).catch(() => {})
  const consultavel = await p.evaluate(() => !!document.querySelector('#atlas #painel') && !!document.querySelector('canvas.maplibregl-canvas'))
  checar('GPS negado: o mapa continua consultável e aparece "Permita a localização no navegador para relatar."',
    consultavel && /Permita a localização no navegador para relatar\./.test(await texto(p)))
  await ctx.close()

  // 4. fora da cidade (Praça da Sé, São Paulo)
  ctx = await browser.newContext({ ...vp, locale: 'pt-BR', permissions: ['geolocation'], geolocation: { latitude: -23.5503, longitude: -46.6339, accuracy: 12 } })
  p = await ctx.newPage()
  await p.goto(base + '#mapa', { waitUntil: 'load' })
  await p.waitForFunction(() => /Você está fora da área deste mapa de Jundiaí\./.test(document.body.innerText), null, { timeout: 10000 }).catch(() => {})
  checar('Fora da cidade: "Você está fora da área deste mapa de Jundiaí."', /Você está fora da área deste mapa de Jundiaí\./.test(await texto(p)))
  await ctx.close()

  // 5. aba oculta e depois visível: o GPS pausa e retoma
  ctx = await browser.newContext({ ...vp, locale: 'pt-BR', permissions: ['geolocation'], geolocation: { ...CENTRO, accuracy: 12 } })
  p = await ctx.newPage()
  await p.goto(base + '#mapa', { waitUntil: 'load' })
  await p.waitForSelector('#gps.ativo', { timeout: 15000 }).catch(() => {})
  const ativoAntes = await p.locator('#gps.ativo').count()
  const visibilidade = (oculta) => p.evaluate((o) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => o })
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (o ? 'hidden' : 'visible') })
    document.dispatchEvent(new Event('visibilitychange'))
  }, oculta)
  await visibilidade(true)
  const pausado = await p.locator('#gps.ativo').count()
  await visibilidade(false)
  await p.waitForSelector('#gps.ativo', { timeout: 15000 }).catch(() => {})
  checar('Aba oculta e depois visível: o GPS pausa e retoma', ativoAntes === 1 && pausado === 0 && (await p.locator('#gps.ativo').count()) === 1,
    `antes ${ativoAntes}, oculta ${pausado}`)
  await ctx.close()

  if (falhas.length) throw new Error(`${falhas.length} prova(s) da presença falharam`)
}

// Página Eu (par 07): quantos relatos aparecem, "Ver histórico"/"Mostrar mais"/"Recolher", filtro, Voltar da
// ocorrência, apelido de 40 caracteres a 320 px e texto a 200 %. Usa o Rodolfo de teste:rodolfo. Nada é gravado.
async function provarEu(browser, base) {
  const falhas = []
  const checar = (nome, ok, detalhe = '') => { console.log(`${ok ? 'OK   ' : 'FALHA'} ${nome}${detalhe ? ' — ' + detalhe : ''}`); if (!ok) falhas.push(nome) }
  const abrir = async (largura, altura = 844, { rota = '#/eu', escala = 1, antes } = {}) => {
    const ctx = await contextoComSessao(browser, { viewport: { width: largura, height: altura }, deviceScaleFactor: escala, colorScheme: 'light', serviceWorkers: 'block' }, 'rodolfo')
    const p = await ctx.newPage()
    await antes?.(p)
    await p.goto(base + rota, { waitUntil: 'load' })
    await p.waitForSelector('.conta-v5 #historico a, .conta-v5 #historico:not(:has(a))')
    await esperarEstavel(p)
    return { ctx, p }
  }
  const n = (p) => p.locator('#historico > a.relato').count()
  const rotulo = (p) => p.locator('#maisRelatos').innerText()
  const hash = (p) => p.evaluate(() => location.hash)
  const focoNoIndice = (p) => p.evaluate(() => [...document.querySelectorAll('#historico > *')].indexOf(document.activeElement))

  // 3 itens a 390 e 4 a 1440
  let { ctx, p } = await abrir(390)
  checar('390 px: 3 relatos e "Ver histórico (71)"', (await n(p)) === 3 && (await rotulo(p)) === 'Ver histórico (71)', `${await n(p)} / ${await rotulo(p)}`)
  checar('Cabeçalho: "Olá, Rodolfo", 71 relatos enviados, 45 resolvidos, 8 de 13',
    (await p.locator('#nome').innerText()) === 'Olá, Rodolfo' && (await p.locator('#impacto').innerText()).replace(/\s+/g, ' ').trim() === '71 relatos enviados 45 resolvidos' && (await p.locator('#qtd').innerText()) === '8 de 13',
    (await p.locator('#impacto').innerText()).replace(/\s+/g, ' '))
  // Celular: 3 itens + 8 = 11 (proximoLimite soma 8 ao que aparece), foco no 4º, que é o primeiro novo
  await p.click('#maisRelatos')
  checar('390 px: "Ver histórico (71)" leva a 11 itens (3 + 8) e o foco vai para o primeiro novo (4º)', (await n(p)) === 11 && (await focoNoIndice(p)) === 3 && (await rotulo(p)) === 'Mostrar mais (60)' && (await hash(p)) === '#/eu?n=11', `${await n(p)} itens, foco ${await focoNoIndice(p)}, ${await rotulo(p)} ${await hash(p)}`)
  await p.click('#recolher')
  // filtro Resolvidos
  await p.selectOption('#situacao', 'resolvido')
  const soResolvidos = () => p.evaluate(() => { const e = [...document.querySelectorAll('#historico .estado')]; return e.length > 0 && e.every((x) => x.classList.contains('resolvido') && x.textContent === 'Resolvido') })
  checar('Filtro "Resolvidos": só resolvidos, "Ver histórico (45)" e f=resolvido na rota', (await soResolvidos()) && (await rotulo(p)) === 'Ver histórico (45)' && (await hash(p)) === '#/eu?f=resolvido', `${await rotulo(p)} ${await hash(p)}`)
  await p.click('#maisRelatos')
  checar('Resolvidos com 11 itens: todos resolvidos', (await n(p)) === 11 && (await soResolvidos()))
  // abrir um item e voltar
  await p.locator('#historico > a.relato').nth(9).scrollIntoViewIfNeeded()
  await p.evaluate(() => { const t = document.querySelector('#tela'); t.scrollTop += 120 })
  const rolagemAntes = await p.evaluate(() => document.querySelector('#tela').scrollTop)
  const destino = await p.locator('#historico > a.relato').nth(9).getAttribute('href')
  await p.locator('#historico > a.relato').nth(9).click()
  await p.waitForFunction((d) => location.hash === d && !document.querySelector('#tela .conta-v5'), destino, { timeout: 15000 })
  checar('Um item abre #/p/<id>', /^#\/p\/[0-9a-f-]{36}$/.test(await hash(p)), await hash(p))
  await p.goBack()
  await p.waitForSelector('.conta-v5 #historico a')
  await esperarEstavel(p)
  const depois = await p.evaluate(() => ({ filtro: document.querySelector('#situacao').value, itens: document.querySelectorAll('#historico > a.relato').length, rolagem: document.querySelector('#tela').scrollTop, hash: location.hash }))
  checar('Voltar restaura filtro, limite e rolagem', depois.filtro === 'resolvido' && depois.itens === 11 && Math.abs(depois.rolagem - rolagemAntes) <= 2 && depois.hash === '#/eu?f=resolvido&n=11', `${JSON.stringify(depois)} (rolagem antes ${rolagemAntes})`)
  await ctx.close()

  // 1440: 4 itens; Ver histórico -> 12 itens com o foco no 5º; Mostrar mais -> 20; Recolher -> 4
  ;({ ctx, p } = await abrir(1440, 960))
  checar('1440 px: 4 relatos e "Ver histórico (71)"', (await n(p)) === 4 && (await rotulo(p)) === 'Ver histórico (71)', `${await n(p)} / ${await rotulo(p)}`)
  await p.click('#maisRelatos')
  checar('1440 px: "Ver histórico (71)" leva a 12 itens e o foco vai para o 5º', (await n(p)) === 12 && (await focoNoIndice(p)) === 4, `${await n(p)} itens, foco no índice ${await focoNoIndice(p)}`)
  checar('Com 12 itens o botão vira "Mostrar mais (59)", "Recolher" aparece e a rota guarda n=12', (await rotulo(p)) === 'Mostrar mais (59)' && (await p.locator('#recolher').isVisible()) && (await hash(p)) === '#/eu?n=12', `${await rotulo(p)} ${await hash(p)}`)
  await p.click('#maisRelatos')
  checar('"Mostrar mais (59)" soma 8: 20 itens e "Mostrar mais (51)"', (await n(p)) === 20 && (await rotulo(p)) === 'Mostrar mais (51)', `${await n(p)} / ${await rotulo(p)}`)
  await p.click('#recolher')
  checar('"Recolher" volta a 4 itens, o foco vai para o filtro e a rota limpa', (await n(p)) === 4 && (await p.evaluate(() => document.activeElement?.id)) === 'situacao' && (await hash(p)) === '#/eu', `${await n(p)} / ${await hash(p)}`)
  await ctx.close()

  // Rota de entrada com filtro e limite
  ;({ ctx, p } = await abrir(1440, 960, { rota: '#/eu?f=aberto&n=12' }))
  checar('#/eu?f=aberto&n=12 abre o filtro Em aberto com 12 itens', (await p.locator('#situacao').inputValue()) === 'aberto' && (await n(p)) === 12, `${await p.locator('#situacao').inputValue()} ${await n(p)}`)
  await ctx.close()

  // Estados vazios (a resposta de meus_relatos é trocada)
  const comRelatos = (lista) => async (pg) => pg.route('**/rest/v1/rpc/meus_relatos*', async (r) => {
    const resp = await r.fetch()
    const todos = await resp.json()
    await r.fulfill({ response: resp, json: lista(todos) })
  })
  ;({ ctx, p } = await abrir(390, 844, { antes: comRelatos((t) => t.filter((x) => x.status === 'aberto').slice(0, 2)) }))
  await p.selectOption('#situacao', 'resolvido')
  checar('Filtro sem resultado: "Nenhum relato nesta situação."', (await p.locator('#historico').innerText()) === 'Nenhum relato nesta situação.' && (await p.locator('#rodapeRelatos').isHidden()))
  await ctx.close()
  ;({ ctx, p } = await abrir(390, 844, { antes: comRelatos(() => []) }))
  checar('Sem relatos: "Você ainda não fez nenhum relato."', (await p.locator('#historico').innerText()) === 'Você ainda não fez nenhum relato.' && (await p.locator('#impacto').innerText()).replace(/\s+/g, ' ').trim() === '0 relatos enviados 0 resolvidos')
  await ctx.close()

  // meus_emblemas vazio ou com erro: aviso com "Tentar de novo", nunca a mensagem de tudo completo
  for (const [nome, resposta] of [['vazio', (r) => r.fulfill({ json: [] })], ['com erro', (r) => r.abort()]]) {
    const c = await contextoComSessao(browser, { viewport: { width: 390, height: 844 }, serviceWorkers: 'block' }, 'rodolfo')
    const pg = await c.newPage()
    await pg.route('**/rest/v1/rpc/meus_emblemas*', resposta)
    await pg.goto(base + '#/eu', { waitUntil: 'load' })
    await pg.waitForSelector('#tela .detalhe-msg.erro')
    checar(`meus_emblemas ${nome}: aviso com "Tentar de novo", sem a página e sem "tudo completo"`, (await pg.locator('#tela button', { hasText: 'Tentar de novo' }).count()) === 1 && (await pg.locator('#tela .conta-v5').count()) === 0 && !(await pg.evaluate(() => document.body.innerText)).includes('nível máximo em todos os emblemas'))
    await c.close()
  }

  // Todos os 13 no nível máximo (a resposta de meus_emblemas é trocada): a conclusão aprovada pelo dono e o filtro "A conquistar" vazio
  {
    const c = await contextoComSessao(browser, { viewport: { width: 390, height: 844 }, serviceWorkers: 'block' }, 'rodolfo')
    const pg = await c.newPage()
    await pg.route('**/rest/v1/rpc/meus_emblemas*', async (r) => {
      const resp = await r.fetch()
      const todos = await resp.json()
      await r.fulfill({ response: resp, json: todos.map((e) => ({ ...e, nivel: 3, prox_quantidade: null, prox_variedade: null })) })
    })
    await pg.goto(base + '#/eu', { waitUntil: 'load' })
    await pg.waitForSelector('.conta-v5 #caminho')
    checar('Tudo no nível máximo: "Parabéns! Você alcançou o nível máximo em todos os emblemas!"', (await pg.locator('#caminho').innerText()).trim() === 'Parabéns! Você alcançou o nível máximo em todos os emblemas!', await pg.locator('#caminho').innerText())
    await pg.goto(base + '#/eu?emblemas&ver=a_conquistar', { waitUntil: 'load' })
    await pg.waitForSelector('.conta-v5 #lista')
    checar('Coleção "A conquistar" sem nenhum: "Nenhum emblema nesta situação."', (await pg.locator('#lista').innerText()).trim() === 'Nenhum emblema nesta situação.' && (await pg.locator('#aviso').innerText()).trim() === '0 emblemas. A conquistar', `${await pg.locator('#lista').innerText()} | ${await pg.locator('#aviso').innerText()}`)
    await c.close()
  }

  // Apelido de 40 caracteres com acentos, a 320 px, e o texto a 200 % (1440 → 720 px; 320 px)
  const apelidoLongo = 'ÁéíóúÇãõÂêÁéíóúÇãõÂêÁéíóúÇãõÂêÁéíóúÇãõÂê'.slice(0, 40)
  const trocarApelido = async (pg) => pg.route('**/rest/v1/perfil_publico*', async (r) => {
    const resp = await r.fetch()
    const corpo = await resp.json()
    const trocar = (o) => ({ ...o, apelido: apelidoLongo })
    await r.fulfill({ response: resp, json: Array.isArray(corpo) ? corpo.map(trocar) : trocar(corpo) })
  })
  const medidas = (pg) => pg.evaluate(() => {
    const tela = document.querySelector('#tela')
    const raiz = document.querySelector('#tela .conta-v5')
    const cortados = []
    for (const e of raiz.querySelectorAll('*')) {
      const c = getComputedStyle(e)
      if (e.closest('dialog:not([open])') || e.closest('svg')) continue
      if ((c.overflowX !== 'visible' || c.overflowY !== 'visible') && c.display !== 'inline' && e.tagName !== 'SELECT' && !e.classList.contains('sr') && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1)) cortados.push(`${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}.${e.className}`)
    }
    const h1 = document.querySelector('#nome').getBoundingClientRect()
    const cabeca = document.querySelector('.cabeca').getBoundingClientRect()
    const fora = [...raiz.querySelectorAll('main *')].filter((e) => !e.closest('.cabeca') || e.matches('h1, h1 *, #impacto, #impacto *')).filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 0.5 }).map((e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + '.' + e.className)
    return { docLargura: document.documentElement.scrollWidth, janela: innerWidth, telaRolaLado: tela.scrollWidth > tela.clientWidth, h1DentroDaFaixa: h1.right <= cabeca.right + 0.5, cortados, fora }
  })
  for (const [largura, altura, escala, nome] of [[320, 700, 1, 'A 320 px'], [720, 600, 2, 'Texto a 200 % (1440 → 720 px)'], [320, 700, 2, 'Texto a 200 % em 320 px']]) {
    ;({ ctx, p } = await abrir(largura, altura, { escala, antes: trocarApelido }))
    const m = await medidas(p)
    checar(`${nome}: apelido de 40 caracteres com acentos, sem rolagem horizontal e sem corte`,
      (await p.locator('#nome').innerText()) === `Olá, ${apelidoLongo}` && m.docLargura <= m.janela && !m.telaRolaLado && m.h1DentroDaFaixa && m.cortados.length === 0 && m.fora.length === 0, JSON.stringify(m))
    if (largura === 320) {
      await p.click('#maisRelatos')
      await p.locator('summary').click()
      const m2 = await medidas(p)
      checar(`${nome}: com 12 relatos e Minha conta aberta, sem rolagem horizontal e sem corte`, m2.docLargura <= m2.janela && !m2.telaRolaLado && m2.cortados.length === 0 && m2.fora.length === 0, JSON.stringify(m2))
    }
    await ctx.close()
  }
  // Sair em outra aba: a página da conta some antes de qualquer outra coisa aparecer (usa a 3ª conta de teste:criar,
  // para o Sair, que revoga as sessões, não tocar nas contas das outras provas)
  {
    const env = ambienteLocal()
    const arquivo = JSON.parse(readFileSync(new URL('../teste/.contas.json', import.meta.url), 'utf8'))
    const { data, error } = await cliente(env.url, env.anon).auth.signInWithPassword({ email: arquivo.contas[2].email, password: arquivo.senha })
    if (error || !data.session) throw new Error('Login da 3ª conta de teste falhou: rode `npm run teste:criar`.')
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light', locale: 'pt-BR', serviceWorkers: 'block' })
    await c.addInitScript(({ chave, valor }) => { if (!localStorage.getItem(chave)) localStorage.setItem(chave, valor) }, { chave: `sb-${new URL(env.url).hostname.split('.')[0]}-auth-token`, valor: JSON.stringify(data.session) })
    const a = await c.newPage()
    await a.goto(base + '#/eu', { waitUntil: 'load' })
    await a.waitForSelector('.conta-v5 #nome')
    const nome = await a.locator('#nome').innerText()
    const b = await c.newPage()
    await b.goto(base + '#/eu', { waitUntil: 'load' })
    await b.waitForSelector('.conta-v5 #sair', { state: 'attached' })
    await b.locator('summary').click()
    await b.click('#sair')
    await a.waitForSelector('.eu-entrada', { timeout: 15000 }).catch(() => {})
    const texto = await a.evaluate(() => document.querySelector('#tela').innerText)
    checar('Sair em outra aba: a página da conta some e a entrada aparece, sem nada da conta anterior',
      (await a.locator('.eu-entrada').count()) === 1 && (await a.locator('#tela .conta-v5').count()) === 0 && !texto.includes(nome.replace('Olá, ', '')), nome.replace(/./g, '*'))
    await c.close()
  }
  if (falhas.length) throw new Error(`${falhas.length} prova(s) da página Eu falharam`)
}

// Coleção, ficha e perfil público (pares 08, 09 e 12). Usa o Rodolfo de teste:rodolfo. Nada é gravado.
async function provarColecao(browser, base) {
  const falhas = []
  const checar = (nome, ok, detalhe = '') => { console.log(`${ok ? 'OK   ' : 'FALHA'} ${nome}${detalhe ? ' — ' + detalhe : ''}`); if (!ok) falhas.push(nome) }
  const abrirEu = async (rota, largura = 1440, altura = 960) => {
    const ctx = await contextoComSessao(browser, { viewport: { width: largura, height: altura }, colorScheme: 'light', serviceWorkers: 'block' }, 'rodolfo')
    const p = await ctx.newPage()
    await p.goto(base + rota, { waitUntil: 'load' })
    await p.waitForSelector(rota.includes('emblemas') ? '.conta-v5 #lista .selo' : '.conta-v5 #destaques button')
    await esperarEstavel(p)
    return { ctx, p }
  }
  const hash = (p) => p.evaluate(() => location.hash)
  const foco = (p) => p.evaluate(() => document.activeElement?.className + '|' + (document.activeElement?.querySelector('.nomeSelo')?.textContent ?? document.activeElement?.textContent))
  const pressionados = (p) => p.evaluate(() => [...document.querySelectorAll('#filtros button')].filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent.replace(/\s+/g, ' ').trim()))

  // ----- coleção de Rodolfo -----
  let { ctx, p } = await abrirEu('#/eu?emblemas')
  checar('Coleção: título "Meus emblemas", retorno ao perfil e aviso role=status', (await p.locator('#titulo').innerText()) === 'Meus emblemas'
    && (await p.locator('#retorno').getAttribute('href')) === '#/eu' && (await p.locator('#aviso').getAttribute('role')) === 'status', await p.locator('#aviso').innerText())
  checar('Filtros com contagem "Todos 13", "Conquistados 8", "A conquistar 5" e Todos pressionado',
    JSON.stringify(await p.locator('#filtros button').allInnerTexts().then((t) => t.map((x) => x.replace(/\s+/g, ' ').trim()))) === JSON.stringify(['Todos 13', 'Conquistados 8', 'A conquistar 5'])
    && JSON.stringify(await pressionados(p)) === JSON.stringify(['Todos 13']))
  const cartoes = await p.evaluate(() => [...document.querySelectorAll('#lista .selo')].map((b) => ({
    nome: b.querySelector('.nomeSelo').textContent, tag: b.querySelector('.tag').textContent,
    cadeado: !!b.querySelector('.arte.bloqueado .cadeado'), barras: b.querySelectorAll('.trilho').length,
  })))
  const ganhos = cartoes.filter((c) => !c.cadeado)
  checar('13 cartões: 8 em cor com o nível e 5 em cinza com cadeado e "A conquistar"',
    cartoes.length === 13 && ganhos.length === 8 && cartoes.filter((c) => c.cadeado && c.tag === 'A conquistar').length === 5 && ganhos.every((c) => /^(Nível|Conquista única)/.test(c.tag)), `${ganhos.length}/${cartoes.length}`)
  checar('"Primeiro relato" mostra "Conquista única" e as barras por critério vêm do servidor (caçador: 2 barras)',
    cartoes.find((c) => c.nome === 'Primeiro relato')?.tag === 'Conquista única' && cartoes.find((c) => c.nome === 'Caçador de buracos')?.barras === 2)
  const pagina = await p.evaluate(() => document.body.innerText)
  checar('Sem "Dados de exemplo" na coleção', !/Dados de exemplo/.test(pagina))

  // filtro mantém o estado ao voltar da ficha; Escape fecha e o foco volta ao cartão
  await p.locator('#filtros button', { hasText: 'Conquistados' }).click()
  checar('Filtro "Conquistados": 8 cartões, aria-pressed e ver=conquistados na rota', (await p.locator('#lista .selo').count()) === 8
    && JSON.stringify(await pressionados(p)) === JSON.stringify(['Conquistados 8']) && (await hash(p)) === '#/eu?emblemas&ver=conquistados')
  const cartao = p.locator('#lista .selo', { hasText: 'Caçador de buracos' })
  await cartao.click()
  await p.waitForSelector('dialog#ficha[open] .degraus')
  const ficha = await p.evaluate(() => {
    const d = document.querySelector('#ficha')
    return {
      titulo: d.querySelector('#tituloFicha')?.textContent,
      acao: d.querySelector('#conteudo > p')?.textContent,
      estados: [...d.querySelectorAll('.degraus b')].map((b) => b.textContent),
      requisitos: [...d.querySelectorAll('.degraus li')].map((li) => [...li.querySelectorAll('span:not(.arte):not(.cadeado)')].map((s) => s.textContent).join(' ')),
      falta: d.querySelector('.resumo h3')?.textContent,
      barras: d.querySelectorAll('.resumo .trilho').length,
      nota: d.querySelector('.nota')?.textContent,
      compartilhar: /Compartilhar/.test(d.textContent),
      rotulado: d.getAttribute('aria-labelledby') === 'tituloFicha',
    }
  })
  checar('Ficha do caçador: ação, 3 degraus (Conquistado, Seu nível, Próxima meta) e os requisitos',
    ficha.titulo === 'Caçador de buracos' && ficha.acao === 'Registre buracos diferentes que sejam publicados no mapa.'
    && JSON.stringify(ficha.estados) === JSON.stringify(['Conquistado', 'Seu nível', 'Próxima meta'])
    && JSON.stringify(ficha.requisitos) === JSON.stringify(['3 buracos', '10 buracos + 3 semanas', '30 buracos + 8 semanas']), JSON.stringify(ficha))
  checar('Ficha: "Faltam 7 buracos e 2 semanas para chegar ao ouro.", 2 barras e a nota das semanas e o botão "Compartilhar conquista" (titular, nível II)',
    ficha.falta === 'Faltam 7 buracos e 2 semanas para chegar ao ouro.' && ficha.barras === 2 && ficha.nota === 'Cada problema conta uma vez. As semanas com atividade podem ser alternadas.' && ficha.compartilhar, JSON.stringify(ficha))
  await p.keyboard.press('Escape')
  await p.waitForFunction(() => !document.querySelector('#ficha').open)
  checar('Escape fecha a ficha e o foco volta ao cartão que a abriu', (await foco(p)) === 'selo|Caçador de buracos', await foco(p))
  checar('O filtro e a rota continuam ao voltar da ficha', (await p.locator('#lista .selo').count()) === 8 && JSON.stringify(await pressionados(p)) === JSON.stringify(['Conquistados 8']) && (await hash(p)) === '#/eu?emblemas&ver=conquistados')
  // clique no X e clique fora também fecham
  await cartao.click()
  await p.waitForSelector('dialog#ficha[open]')
  await p.click('#fechar')
  checar('O X fecha a ficha e o foco volta ao cartão', !(await p.evaluate(() => document.querySelector('#ficha').open)) && (await foco(p)) === 'selo|Caçador de buracos')
  await cartao.click()
  await p.waitForSelector('dialog#ficha[open]')
  await p.mouse.click(5, 5)
  checar('Clique fora da caixa fecha a ficha', !(await p.evaluate(() => document.querySelector('#ficha').open)))
  // conquista única
  await p.locator('#filtros button', { hasText: 'Todos' }).click()
  await p.locator('#lista .selo', { hasText: 'Primeiro relato' }).click()
  await p.waitForSelector('dialog#ficha[open]')
  const unica = await p.evaluate(() => ({ tag: document.querySelector('#ficha .tag')?.textContent, degraus: document.querySelectorAll('#ficha .degraus').length, largura: Math.round(document.querySelector('#conteudo > .arte').getBoundingClientRect().width) }))
  checar('Ficha do primeiro relato: "Conquista única", sem degraus, arte de 160 px', unica.tag === 'Conquista única' && unica.degraus === 0 && unica.largura === 160, JSON.stringify(unica))
  await p.keyboard.press('Escape')
  // filtro A conquistar
  await p.locator('#filtros button', { hasText: 'A conquistar' }).click()
  checar('Filtro "A conquistar": 5 cartões, todos com cadeado', (await p.locator('#lista .selo').count()) === 5 && (await p.locator('#lista .arte.bloqueado').count()) === 5)
  // recarregar com ver= na rota
  await p.goto(base + '#/eu?emblemas&ver=a_conquistar', { waitUntil: 'load' })
  await p.waitForSelector('.conta-v5 #lista .selo')
  checar('#/eu?emblemas&ver=a_conquistar abre o filtro "A conquistar"', (await p.locator('#lista .selo').count()) === 5 && JSON.stringify(await pressionados(p)) === JSON.stringify(['A conquistar 5']))
  // voltar ao perfil: o foco vai ao link "Ver todos os emblemas"
  await p.click('#retorno')
  await p.waitForSelector('.conta-v5 #painelEu:not([hidden]) #todosSelos')
  await p.waitForFunction(() => document.activeElement?.id === 'todosSelos', null, { timeout: 5000 }).catch(() => {})
  checar('"Voltar ao meu perfil" leva ao perfil e põe o foco em "Ver todos os emblemas"', (await hash(p)) === '#/eu' && (await p.evaluate(() => document.activeElement?.id)) === 'todosSelos')
  // ficha pela vitrine do perfil: Escape devolve o foco ao botão
  await p.locator('#destaques button').first().click()
  await p.waitForSelector('dialog#ficha[open]')
  await p.keyboard.press('Escape')
  checar('Ficha aberta pela vitrine do perfil: Escape fecha e o foco volta ao botão', (await p.evaluate(() => document.activeElement?.parentElement?.id)) === 'destaques')
  await ctx.close()

  // 320 px: sem rolagem horizontal na coleção e com a ficha aberta
  ;({ ctx, p } = await abrirEu('#/eu?emblemas', 320, 700))
  await p.locator('#lista .selo').first().click()
  await p.waitForSelector('dialog#ficha[open] .degraus')
  const m = await p.evaluate(() => ({ doc: document.documentElement.scrollWidth, janela: innerWidth, dialogo: document.querySelector('#ficha').scrollWidth <= document.querySelector('#ficha').clientWidth }))
  checar('A 320 px a coleção com a ficha aberta não tem rolagem horizontal', m.doc <= m.janela && m.dialogo, JSON.stringify(m))
  await ctx.close()

  // ----- perfil público, como visitante anônimo -----
  const id = idDeRodolfo()
  const anonimo = async (rota, antes, largura = 1440) => {
    const c = await browser.newContext({ viewport: { width: largura, height: 960 }, colorScheme: 'light', locale: 'pt-BR', serviceWorkers: 'block' })
    const pg = await c.newPage()
    const rpcs = []
    pg.on('request', (r) => { const u = r.url(); if (u.includes('/rest/v1/')) rpcs.push(u.split('/rest/v1/')[1].split('?')[0]) })
    await antes?.(pg)
    await pg.goto(base + rota, { waitUntil: 'load' })
    await pg.waitForSelector('.conta-v5 #lista')
    await esperarEstavel(pg)
    return { c, pg, rpcs }
  }
  let r = await anonimo(`#/u/${id}`)
  const nomes = await r.pg.locator('#lista .selo .nomeSelo').allInnerTexts()
  const corpo = await r.pg.evaluate(() => document.querySelector('#tela').innerText)
  checar('Público (anônimo): 8 emblemas, na ordem do catálogo, só os conquistados',
    JSON.stringify(nomes) === JSON.stringify(['Caçador de buracos', 'Olho no mato', 'Primeiro relato', 'Rua limpa', 'Fiscal do bairro', 'De olho na água', 'Confirmador', 'Pioneiro']), nomes.join(', '))
  checar('Público: "Rodolfo" verificada, "Juntos de Olho · Jundiaí", "Emblemas conquistados", sem "Dados de exemplo"',
    (await r.pg.locator('#nome').innerText()) === 'Rodolfo' && (await r.pg.locator('#verificada[aria-label="Conta com muitos relatos publicados"]').count()) === 1
    && (await r.pg.locator('#impacto').innerText()) === 'Juntos de Olho · Jundiaí' && (await r.pg.locator('#titulo').innerText()) === 'Emblemas conquistados' && !/Dados de exemplo/.test(corpo))
  checar('Público: nenhum "Faltam", "meta", "Compartilhar" nem "relatos enviados"; sem barras, filtros, retorno nem relatos',
    !/Faltam|\bmeta\b|Compartilhar|relatos enviados/i.test(corpo) && (await r.pg.locator('.trilho, .progresso, #filtros, #retorno, #historico, .relato').count()) === 0)
  checar('Público: a rede chama perfil_publico e nunca meus_emblemas', r.rpcs.includes('perfil_publico') && !r.rpcs.some((u) => /meus_emblemas|meus_relatos/.test(u)), [...new Set(r.rpcs)].join(', '))
  await r.pg.locator('#lista .selo', { hasText: 'Caçador de buracos' }).click()
  await r.pg.waitForSelector('dialog#ficha[open]')
  const pub = await r.pg.evaluate(() => {
    const d = document.querySelector('#ficha')
    return { nome: d.querySelector('#tituloFicha')?.textContent, tag: d.querySelector('.tag')?.textContent, texto: d.querySelector('#conteudo > p')?.textContent, extra: d.querySelectorAll('.degraus, .resumo, .trilho, .nota, button:not(#fechar)').length, largura: Math.round(d.querySelector('#conteudo > .arte').getBoundingClientRect().width), texto2: d.textContent }
  })
  checar('Ficha pública: arte de 160 px, nome, etiqueta e "Buracos na via"; sem degraus, progresso nem compartilhar',
    pub.nome === 'Caçador de buracos' && pub.tag === 'Nível II · Prata' && pub.texto === 'Buracos na via' && pub.extra === 0 && pub.largura === 160 && !/Faltam|Compartilhar/.test(pub.texto2), JSON.stringify(pub))
  await r.pg.keyboard.press('Escape')
  checar('Ficha pública: Escape fecha e o foco volta ao cartão', (await r.pg.evaluate(() => document.activeElement?.querySelector('.nomeSelo')?.textContent)) === 'Caçador de buracos')
  await r.c.close()

  // Sem emblemas: estado vazio, nada de cartões
  r = await anonimo(`#/u/${id}`, (pg) => pg.route('**/rest/v1/perfil_publico*', async (rt) => {
    const resp = await rt.fetch(); const corpo = await resp.json()
    const sem = (o) => ({ ...o, emblemas: [], selos: [] })
    await rt.fulfill({ response: resp, json: Array.isArray(corpo) ? corpo.map(sem) : sem(corpo) })
  }))
  checar('Público sem emblemas: estado vazio "Nenhum emblema conquistado ainda." e nenhum cartão', (await r.pg.locator('#lista .selo').count()) === 0 && (await r.pg.locator('#lista').innerText()).trim() === 'Nenhum emblema conquistado ainda.' && !/selo/i.test(await r.pg.locator('#lista').innerText()))
  await r.c.close()
  // 320 px sem rolagem horizontal
  r = await anonimo(`#/u/${id}`, null, 320)
  const larg = await r.pg.evaluate(() => ({ doc: document.documentElement.scrollWidth, janela: innerWidth }))
  checar('Público a 320 px: sem rolagem horizontal', larg.doc <= larg.janela, JSON.stringify(larg))
  await r.c.close()
  // Id que não existe e id que nem é uuid (este não chama o servidor)
  for (const [rota, chama] of [['#/u/00000000-0000-0000-0000-000000000000', true], ['#/u/abc', false]]) {
    const c = await browser.newContext({ locale: 'pt-BR', serviceWorkers: 'block' })
    const pg = await c.newPage()
    let n = 0
    pg.on('request', (q) => { if (q.url().includes('/rest/v1/perfil_publico')) n++ })
    await pg.goto(base + rota, { waitUntil: 'load' })
    await pg.waitForSelector('#tela a.btn')
    checar(`${rota}: "Perfil não encontrado." ${chama ? 'depois de consultar' : 'sem chamar'} perfil_publico`, /Perfil não encontrado\./.test(await pg.locator('#tela').innerText()) && (chama ? n >= 1 : n === 0), `${n} chamada(s)`)
    await c.close()
  }
  // Falha de rede: "Tentar de novo" recarrega
  {
    const c = await browser.newContext({ locale: 'pt-BR', serviceWorkers: 'block' })
    const pg = await c.newPage()
    let bloquear = true
    await pg.route('**/rest/v1/perfil_publico*', (rt) => (bloquear ? rt.abort() : rt.continue()))
    await pg.goto(base + `#/u/${id}`, { waitUntil: 'load' })
    await pg.waitForSelector('#tela .detalhe-msg.erro')
    bloquear = false
    await pg.click('#tela button:has-text("Tentar de novo")')
    await pg.waitForSelector('.conta-v5 #lista .selo')
    checar('Público com falha de rede: "Tentar de novo" carrega os emblemas e o título é "Perfil público · Juntos de Olho"', (await pg.locator('#lista .selo').count()) === 8 && (await pg.title()) === 'Perfil público · Juntos de Olho')
    await pg.locator('#lista .selo').first().click()
    await pg.waitForSelector('dialog#ficha[open]')
    await pg.evaluate(() => { location.hash = '#/mapa' })
    await pg.waitForFunction(() => !document.querySelector('#tela .conta-v5'))
    checar('Sair da página com a ficha aberta fecha o diálogo (nenhum <dialog> aberto fica na tela)', (await pg.locator('dialog[open]').count()) === 0)
    await c.close()
  }
  if (falhas.length) throw new Error(`${falhas.length} prova(s) da coleção e do perfil público falharam`)
}

// Comemoração automática (pares 10). Usa o Rodolfo de teste:rodolfo e reabre cada festa pela fixture local
// (reabrirFesta = teste:rodolfo --festa). Nenhum relato, voto ou ponto é gravado: o relato da prova
// "enviando" é respondido pela própria prova com um erro, sem chegar ao servidor.
async function provarFesta(browser, base) {
  const falhas = []
  const checar = (nome, ok, detalhe = '') => { console.log(`${ok ? 'OK   ' : 'FALHA'} ${nome}${detalhe ? ' — ' + detalhe : ''}`); if (!ok) falhas.push(nome) }
  const vp = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, colorScheme: 'light', serviceWorkers: 'block' }
  const SELETOR = '#camada-conta dialog.festa[open]'
  const festaAberta = (p) => p.locator(SELETOR).count()
  // Espera a festa (até `ms`); devolve se apareceu.
  const esperarFesta = (p, ms = 15000) => p.waitForSelector(SELETOR, { timeout: ms }).then(() => true, () => false)
  // Espera a página assentar (a sessão, a primeira verificação e a resposta do servidor).
  const assentar = async (p) => { await p.waitForLoadState('networkidle').catch(() => {}); await p.waitForTimeout(1500) }
  const fecharComContinuar = async (p) => {
    const marcou = p.waitForResponse((r) => /\/rpc\/marcar_conquista_exibida\b/.test(r.url()), { timeout: 10000 }).then((r) => r.ok(), () => false)
    await p.locator(`${SELETOR} button.seguir`).click()
    return marcou
  }

  // 1. Para cada festa: aparece sozinha no #/eu (sem abrir a coleção), com o texto da referência; Continuar
  //    fecha e marca; recarregar não traz outra festa.
  for (const codigo of FESTAS) {
    reabrirFesta(codigo)
    const ctx = await contextoComSessao(browser, vp, 'rodolfo')
    const p = await ctx.newPage()
    await p.goto(base + '#/eu', { waitUntil: 'load' })
    const veio = await esperarFesta(p)
    const e = FESTA_ESPERADA[codigo]
    const lido = veio ? await p.evaluate((sel) => {
      const d = document.querySelector(sel)
      return { titulo: d.querySelector('#tituloFesta')?.textContent, faixa: d.querySelector('.faixa')?.textContent,
        nome: d.querySelector('.premio strong')?.textContent, motivo: d.querySelector('#motivoFesta')?.textContent,
        confetes: d.querySelectorAll('.brilhos i').length, nivel: d.dataset.nivel, rotulo: d.getAttribute('aria-labelledby'),
        descricao: d.getAttribute('aria-describedby'), colecao: location.hash }
    }, SELETOR) : null
    checar(`${codigo}: a festa aparece no #/eu sem abrir a coleção`, veio && lido.colecao === '#/eu', JSON.stringify(lido?.colecao))
    checar(`${codigo}: título, faixa, nome e motivo da referência; 26 confetes; aria-labelledby/describedby`,
      veio && lido.titulo === e.titulo && lido.faixa === e.faixa && lido.nome === e.nome && lido.motivo === e.motivo &&
      lido.confetes === 26 && lido.rotulo === 'tituloFesta' && lido.descricao === 'motivoFesta', JSON.stringify(lido))
    const marcou = veio ? await fecharComContinuar(p) : false
    checar(`${codigo}: "Continuar" fecha a festa e marca a conquista como exibida`, marcou && (await festaAberta(p)) === 0)
    await p.reload({ waitUntil: 'load' })
    await assentar(p)
    checar(`${codigo}: ao recarregar, não há festa`, !(await esperarFesta(p, 3000)))
    await ctx.close()
  }

  // 2. Escape também fecha e marca; sem temporizador (a festa continua aberta depois de 6 s).
  reabrirFesta('cacador_buracos')
  {
    const ctx = await contextoComSessao(browser, vp, 'rodolfo')
    const p = await ctx.newPage()
    await p.goto(base + '#/eu', { waitUntil: 'load' })
    await esperarFesta(p)
    await p.waitForTimeout(6000)
    checar('Sem temporizador: a festa continua aberta depois de 6 s', (await festaAberta(p)) === 1)
    const marcou = p.waitForResponse((r) => /\/rpc\/marcar_conquista_exibida\b/.test(r.url()), { timeout: 10000 }).then((r) => r.ok(), () => false)
    await p.keyboard.press('Escape')
    checar('Escape fecha a festa e marca como exibida', (await marcou) && (await festaAberta(p)) === 0)
    await ctx.close()
  }

  // 3. Duas abas no mesmo contexto (mesma conta): só uma mostra; recarregar as duas não traz festa.
  reabrirFesta('rua_limpa')
  {
    const ctx = await contextoComSessao(browser, vp, 'rodolfo')
    const [a, b] = [await ctx.newPage(), await ctx.newPage()]
    await Promise.all([a.goto(base + '#/eu', { waitUntil: 'load' }), b.goto(base + '#/eu', { waitUntil: 'load' })])
    await Promise.all([assentar(a), assentar(b)])
    await Promise.race([esperarFesta(a, 10000), esperarFesta(b, 10000)])
    await a.waitForTimeout(1500)
    const [fa, fb] = [await festaAberta(a), await festaAberta(b)]
    checar('Duas abas: a festa aparece em uma só', fa + fb === 1, `aba A ${fa}, aba B ${fb}`)
    const comFesta = fa ? a : b
    if (fa + fb) await fecharComContinuar(comFesta)
    await Promise.all([a.reload({ waitUntil: 'load' }), b.reload({ waitUntil: 'load' })])
    await Promise.all([assentar(a), assentar(b)])
    checar('Duas abas: recarregar as duas não traz outra festa', (await festaAberta(a)) + (await festaAberta(b)) === 0)
    await ctx.close()
  }

  // 4. Fora do ar: a conquista chega com o app fechado e aparece na próxima abertura autenticada, em
  //    qualquer página (aqui, "E agora?").
  {
    const ctx = await contextoComSessao(browser, vp, 'rodolfo')
    let p = await ctx.newPage()
    await p.goto(base + '#/e-agora', { waitUntil: 'load' })
    await assentar(p)
    const antes = await festaAberta(p)
    await p.close()
    reabrirFesta('primeiro_relato')
    p = await ctx.newPage()
    await p.goto(base + '#/e-agora', { waitUntil: 'load' })
    const veio = await esperarFesta(p)
    checar('Fora do ar: a conquista que chegou com o app fechado aparece na próxima abertura (em "E agora?")', antes === 0 && veio, `antes ${antes}`)
    if (veio) await fecharComContinuar(p)
    await ctx.close()
  }

  // 5. Enviando: com o relato em envio, a festa espera; quando o envio termina, ela aparece.
  {
    reabrirFesta()
    const ctx = await contextoComSessao(browser, { ...vp, permissions: ['geolocation'], geolocation: { ...CENTRO, accuracy: 12 } }, 'rodolfo')
    const p = await ctx.newPage()
    let soltar
    const segurado = new Promise((r) => { soltar = r })
    let pedidoRelatar = false
    // O relato não chega ao servidor: a prova segura o pedido e depois responde com um erro.
    await p.route(/\/rest\/v1\/rpc\/relatar\b/, async (rota) => {
      pedidoRelatar = true
      await segurado
      await rota.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message: 'desconhecido' }) })
    })
    const buscas = []
    p.on('response', (r) => { if (/\/rpc\/minhas_conquistas_novas\b/.test(r.url())) buscas.push(r) })
    await p.goto(base + '#mapa/relatar', { waitUntil: 'load' })
    await p.waitForSelector('.relatar-categorias .relatar-categoria')
    await p.click('.relatar-categorias .relatar-categoria:has-text("Outro")')
    const pronto = p.locator('.relatar-folha button:not([disabled])', { hasText: /Confirmar este ponto|Não, é outro problema/ })
    await pronto.first().waitFor({ timeout: 20000 })
    await pronto.first().click()
    await p.waitForSelector('button:has-text("Enviar sem foto")', { timeout: 10000 })
    await assentar(p)
    await p.click('button:has-text("Enviar sem foto")')
    await p.waitForFunction(() => /Enviando/.test(document.body.innerText), null, { timeout: 5000 }).catch(() => {})
    // a conquista chega durante o envio e o app pergunta (o evento que o próprio app usa depois de um sucesso)
    reabrirFesta('rua_limpa')
    const nBuscas = buscas.length
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('conquistas-verificar')))
    await p.waitForTimeout(2500)
    const recebeu = buscas.length > nBuscas
    const duranteEnvio = await festaAberta(p)
    checar('Enviando: a conquista já veio do servidor, mas a festa espera o envio terminar', pedidoRelatar && recebeu && duranteEnvio === 0,
      `relatar segurado ${pedidoRelatar}, busca ${recebeu}, festa ${duranteEnvio}`)
    soltar()
    const depois = await esperarFesta(p, 10000)
    checar('Enviando: quando o envio termina, a festa aparece', depois)
    if (depois) await fecharComContinuar(p)
    await ctx.close()
  }

  // 6. Movimento reduzido: nenhuma animação nos confetes nem na arte; com movimento, há animação.
  for (const reducedMotion of ['reduce', 'no-preference']) {
    reabrirFesta('cacador_buracos')
    const ctx = await contextoComSessao(browser, { ...vp, reducedMotion }, 'rodolfo')
    const p = await ctx.newPage()
    await p.goto(base + '#/eu', { waitUntil: 'load' })
    const veio = await esperarFesta(p)
    const n = veio ? await p.evaluate((sel) => document.querySelector(sel).getAnimations({ subtree: true }).length, SELETOR) : -1
    if (reducedMotion === 'reduce') checar('Movimento reduzido: getAnimations().length === 0 na festa', veio && n === 0, `${n} animações`)
    else checar('Sem pedido de menos movimento: a festa anima (confetes e arte)', veio && n > 0, `${n} animações`)
    if (veio) await fecharComContinuar(p)
    await ctx.close()
  }

  // 7. O build final não lê ?celebrar= nem ?caso=: com eles na URL, nada aparece.
  reabrirFesta()
  {
    const ctx = await contextoComSessao(browser, vp, 'rodolfo')
    const p = await ctx.newPage()
    await p.goto(base + '?celebrar=rua_limpa&caso=1#/eu', { waitUntil: 'load' })
    await assentar(p)
    checar('?celebrar= e ?caso= não comemoram nada', !(await esperarFesta(p, 3000)))
    await ctx.close()
  }

  // 8. A pergunta sorteada do mapa aberta: a festa espera a pergunta fechar. A pergunta é uma resposta
  //    falsa da prova (sortear, marcar exibida e dispensar não chegam ao servidor).
  {
    reabrirFesta()
    const ctx = await contextoComSessao(browser, { ...vp, permissions: ['geolocation'], geolocation: { ...CENTRO, accuracy: 12 } }, 'rodolfo')
    const p = await ctx.newPage()
    const falsa = { id: '00000000-0000-4000-8000-000000000009', tipo: 'confirma', categoria: 'buraco' }
    await p.route(/\/rest\/v1\/rpc\/sortear_pergunta\b/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(falsa) }))
    await p.route(/\/rest\/v1\/rpc\/(marcar_pergunta_exibida|dispensar_pergunta)\b/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: 'null' }))
    const buscas = []
    p.on('response', (r) => { if (/\/rpc\/minhas_conquistas_novas\b/.test(r.url())) buscas.push(r) })
    await p.goto(base + '#mapa', { waitUntil: 'load' })
    const comPergunta = await p.waitForSelector('#pergunta-titulo', { timeout: 20000 }).then(() => true, () => false)
    await assentar(p)
    reabrirFesta('cacador_buracos')
    const n = buscas.length
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('conquistas-verificar')))
    await p.waitForTimeout(2500)
    const durante = await festaAberta(p)
    checar('Pergunta do mapa aberta: a conquista veio do servidor, mas a festa espera', comPergunta && buscas.length > n && durante === 0,
      `pergunta ${comPergunta}, busca ${buscas.length > n}, festa ${durante}`)
    if (comPergunta) await p.click('button[aria-label="Fechar pergunta"]')
    const depois = await esperarFesta(p, 10000)
    checar('Pergunta fechada: a festa aparece', depois)
    if (depois) await fecharComContinuar(p)
    await ctx.close()
  }

  // 9. Ponta a ponta: uma conta nova, sem nada comemorado, soma um relato de verdade a um buraco aberto de
  //    teste:criar e só vê a festa do primeiro relato depois da tela de sucesso. A conta é apagada no fim.
  {
    reabrirFesta()
    const EMAIL = 'festa_ponta_teste@teste.local'
    const apagar = () => sqlTeste(`
begin;
create temp table _c on commit drop as select id from auth.users where lower(email) = ${lit(EMAIL)};
delete from public.pontos_lancamentos where usuario_id in (select id from _c);
delete from public.relatos where usuario_id in (select id from _c);
delete from public.sinais_suspeita where usuario_id in (select id from _c);
delete from public.vistos where usuario_id in (select id from _c);
delete from public.sorteios where usuario_id in (select id from _c);
delete from public.perfis where id in (select id from _c);
delete from auth.users where id in (select id from _c);
commit;`)
    apagar()
    const env = ambienteLocal()
    const senha = randomBytes(18).toString('base64url') + 'aA1!'
    try {
      const criada = await cliente(env.url, env.service).auth.admin.createUser({ email: EMAIL, password: senha, email_confirm: true })
      if (criada.error) throw new Error(`criar a conta da prova: ${criada.error.message}`)
      const c = cliente(env.url, env.anon)
      const { data, error } = await c.auth.signInWithPassword({ email: EMAIL, password: senha })
      if (error) throw new Error(`entrar com a conta da prova: ${error.message}`)
      const ap = await c.rpc('definir_apelido', { p_apelido: 'festa_ponta' })
      if (ap.error) throw new Error(`definir_apelido: ${ap.error.message}`)
      const b = buracoAberto()
      const ctx = await browser.newContext({ ...vp, locale: 'pt-BR', permissions: ['geolocation'], geolocation: { latitude: b.latitude, longitude: b.longitude, accuracy: 12 } })
      await ctx.addInitScript(({ chave, valor }) => {
        if (!localStorage.getItem(chave)) localStorage.setItem(chave, valor)
        // Instrumento da prova: quando a festa entra na página, a tela de sucesso do relato já estava lá?
        new MutationObserver(() => {
          if (window.__festa === undefined && document.querySelector('#camada-conta dialog.festa')) {
            window.__festa = { comSucesso: !!document.querySelector('.relatar-ok'), titulo: document.querySelector('#tituloFesta')?.textContent }
          }
        }).observe(document, { childList: true, subtree: true })
      }, { chave: `sb-${new URL(env.url).hostname.split('.')[0]}-auth-token`, valor: JSON.stringify(data.session) })
      const p = await ctx.newPage()
      await p.goto(base + '#mapa/relatar', { waitUntil: 'load' })
      await p.waitForSelector('.relatar-categorias .relatar-categoria')
      await assentar(p)
      const antes = await festaAberta(p)
      await p.click('.relatar-categorias .relatar-categoria:has-text("Buraco")')
      const sim = p.locator('.relatar-folha button:not([disabled])', { hasText: 'Sim, é esse' })
      await sim.waitFor({ timeout: 20000 })
      await sim.click()
      await p.waitForSelector('button:has-text("Enviar sem foto")', { timeout: 10000 })
      await p.click('button:has-text("Enviar sem foto")')
      const veio = await esperarFesta(p, 20000)
      const registro = await p.evaluate(() => window.__festa ?? null)
      const credito = Number(sqlTeste(`select count(*) from public.pontos_lancamentos pl join auth.users u on u.id = pl.usuario_id
 where lower(u.email) = ${lit(EMAIL)} and pl.tipo = 'relato'`))
      checar('Ponta a ponta: conta nova sem festa antes; o relato real dá o crédito e a festa "Nova conquista!" só aparece depois da tela de sucesso',
        antes === 0 && veio && credito === 1 && registro?.comSucesso === true && registro?.titulo === 'Nova conquista!',
        `antes ${antes}, festa ${veio}, crédito ${credito}, ${JSON.stringify(registro)}`)
      if (veio) await fecharComContinuar(p)
      await ctx.close()
    } finally {
      apagar()
    }
  }

  reabrirFesta()
  if (falhas.length) throw new Error(`${falhas.length} prova(s) da comemoração falharam`)
}

// Arte para Stories (pares 11 e os PNGs): o PNG baixado tem 1080x1920 e se parece com $KIT/capturas/story-*.png;
// Compartilhar usa navigator.share com arquivo (stubado: o seletor nativo não roda no navegador de teste);
// Escape na prévia aninhada fecha só a prévia; abrir e fechar não vaza URL nem diálogo; falha da arte avisa;
// visitante e emblema bloqueado não têm o botão; a CSP não registra violação. Usa Rodolfo; nada é gravado.
// Teto da diferença do PNG inteiro contra o do kit, em % de pixels. Medido: 0,000% nos três (mesmas fontes, mesmas coordenadas);
// o teto só dá folga para uma troca de versão das fontes, não para erro de desenho.
const TETO_STORY = 0.5
async function provarStory(browser, base, utilitaria) {
  const falhas = []
  const checar = (nome, ok, detalhe = '') => { console.log(`${ok ? 'OK   ' : 'FALHA'} ${nome}${detalhe ? ' — ' + detalhe : ''}`); if (!ok) falhas.push(nome) }
  const kit = process.env.KIT
  const vp = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, colorScheme: 'light', serviceWorkers: 'block', reducedMotion: 'reduce', acceptDownloads: true }
  const FESTA = '#camada-conta dialog.festa[open]'
  const PREVIA = '#camada-conta dialog.story-preview[open]'
  const esperarFesta = (p, ms = 15000) => p.waitForSelector(FESTA, { timeout: ms }).then(() => true, () => false)
  const msg = (p) => p.locator(`${PREVIA} p[role=status]`).innerText()
  const previaPronta = (p) => p.waitForSelector(`${PREVIA} a.story-action:not([hidden])`, { timeout: 20000 })
  const marcou = (p) => p.waitForResponse((r) => /\/rpc\/marcar_conquista_exibida\b/.test(r.url()), { timeout: 10000 }).then((r) => r.ok(), () => false)
  // Contexto de Rodolfo com espiões: URLs de blob criadas/revogadas, violações de CSP e o stub do Web Share.
  const contexto = async (modo = null, extra = {}) => {
    const ctx = await contextoComSessao(browser, { ...vp, ...extra }, 'rodolfo')
    await ctx.addInitScript((m) => {
      window.__urls = { criadas: 0, revogadas: 0 }
      const criar = URL.createObjectURL.bind(URL)
      const revogar = URL.revokeObjectURL.bind(URL)
      URL.createObjectURL = (o) => { window.__urls.criadas++; return criar(o) }
      URL.revokeObjectURL = (u) => { window.__urls.revogadas++; return revogar(u) }
      window.__csp = []
      document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`))
      window.__compartilhados = []
      if (m) {
        const def = (k, v) => Object.defineProperty(navigator, k, { value: v, configurable: true })
        if (m === 'sem') { def('share', undefined); def('canShare', undefined) } else {
          def('canShare', (d) => !!d?.files?.length && d.files.every((f) => f.type === 'image/png'))
          def('share', async (d) => {
            window.__compartilhados.push(d.files.map((f) => ({ nome: f.name, tipo: f.type, tamanho: f.size })))
            if (m === 'abort') throw new DOMException('cancelado', 'AbortError')
            if (m === 'falha') throw new Error('falha de teste')
          })
        }
      }
    }, modo)
    const erros = []
    ctx.on('page', (pg) => pg.on('console', (m) => { if (m.type() === 'error') erros.push(m.text()) }))
    return { ctx, erros }
  }
  const abrirFicha = async (p, nome) => {
    await p.waitForSelector('.conta-v5 #destaques button')
    await p.locator(`#destaques button[aria-label^="${nome}"]`).click()
    await p.waitForSelector('dialog#ficha[open] .degraus, dialog#ficha[open] #tituloFicha')
  }

  // 1. PNG baixado: 1080x1920 e comparação com o story do kit (3 conquistas).
  mkdirSync(SAIDA + 'story', { recursive: true })
  for (const codigo of FESTAS) {
    reabrirFesta(codigo)
    const { ctx } = await contexto()
    const p = await ctx.newPage()
    await p.goto(base + '#/eu', { waitUntil: 'load' })
    const veio = await esperarFesta(p)
    await p.locator(`${FESTA} .story-action`).click()
    await previaPronta(p)
    const dl = p.waitForEvent('download')
    await p.locator(`${PREVIA} a.story-action`).click()
    const arquivo = await dl
    const buf = readFileSync(await arquivo.path())
    const ihdr = buf.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? [buf.readUInt32BE(16), buf.readUInt32BE(20)] : null
    checar(`${codigo}: o download é um PNG de 1080 x 1920 (IHDR) chamado juntos-de-olho-${codigo}-N.png`,
      veio && ihdr?.[0] === 1080 && ihdr?.[1] === 1920 && new RegExp(`^juntos-de-olho-${codigo}-[123]\\.png$`).test(arquivo.suggestedFilename()), `${ihdr} ${arquivo.suggestedFilename()}`)
    const meu = SAIDA + `story/story-${codigo}.png`
    writeFileSync(meu, buf)
    const r = await compararImagens(utilitaria, join(kit, 'capturas', `story-${codigo}.png`), meu, TOLERANCIA)
    writeFileSync(SAIDA + `story/diff-${codigo}.png`, Buffer.from(r.mapa, 'base64'))
    const pct = (r.pixels / r.area) * 100
    console.log(`STORY ${codigo} 1080x1920: ${pct.toFixed(3)}%  (${r.larguraA}x${r.alturaA} kit, ${r.larguraB}x${r.alturaB} app)`)
    checar(`${codigo}: o PNG do app tem as mesmas medidas do story do kit e a diferença fica no teto de ${TETO_STORY}%`,
      r.larguraA === r.larguraB && r.alturaA === r.alturaB && pct <= TETO_STORY, `${pct.toFixed(3)}%`)
    await p.locator(`${PREVIA} .story-close`).click()
    const m = marcou(p)
    await p.locator(`${FESTA} button.seguir`).click()
    await m
    await ctx.close()
  }

  // 2. Escape na prévia aninhada fecha só a prévia: a festa continua aberta e nada é marcado.
  reabrirFesta('cacador_buracos')
  {
    const { ctx } = await contexto()
    const p = await ctx.newPage()
    let marcadas = 0
    p.on('request', (r) => { if (/\/rpc\/marcar_conquista_exibida\b/.test(r.url())) marcadas++ })
    await p.goto(base + '#/eu', { waitUntil: 'load' })
    await esperarFesta(p)
    await p.locator(`${FESTA} .story-action`).click()
    await previaPronta(p)
    const aberto = await p.evaluate(() => ({ dialogos: document.querySelectorAll('dialog[open]').length, foco: document.activeElement?.className }))
    checar('Prévia sobre a festa: dois diálogos abertos e o foco entra na prévia (botão fechar)', aberto.dialogos === 2 && aberto.foco === 'story-close', JSON.stringify(aberto))
    await p.keyboard.press('Escape')
    await p.waitForFunction(() => !document.querySelector('.story-preview'))
    const dep = await p.evaluate(() => ({ previas: document.querySelectorAll('.story-preview').length, festa: document.querySelectorAll('dialog.festa[open]').length,
      foco: document.activeElement?.textContent }))
    checar('Escape na prévia fecha só a prévia: a festa continua aberta e o foco volta a "Compartilhar nos Stories"',
      dep.previas === 0 && dep.festa === 1 && dep.foco === 'Compartilhar nos Stories', JSON.stringify(dep))
    await p.waitForTimeout(1500)
    checar('Fechar a prévia não marca a conquista como exibida (nenhuma chamada a marcar_conquista_exibida)', marcadas === 0, `${marcadas}`)
    // o X também só fecha a prévia
    await p.locator(`${FESTA} .story-action`).click()
    await previaPronta(p)
    await p.locator(`${PREVIA} .story-close`).click()
    await p.waitForFunction(() => !document.querySelector('.story-preview'))
    checar('O X da prévia também devolve à festa sem marcar', (await p.locator(FESTA).count()) === 1 && (await p.locator('.story-preview').count()) === 0 && marcadas === 0)
    // sem a prévia, Escape fecha a festa e marca
    const m = marcou(p)
    await p.keyboard.press('Escape')
    checar('Depois, Escape na festa fecha e marca como exibida', (await m) && (await p.locator(FESTA).count()) === 0)
    await ctx.close()
  }

  // 3. Compartilhar (Web Share com arquivo), pela ficha do Caçador de buracos (nível II).
  reabrirFesta()
  const verficha = async (modo) => {
    const { ctx } = await contexto(modo)
    const p = await ctx.newPage()
    await p.goto(base + '#/eu', { waitUntil: 'load' })
    await abrirFicha(p, 'Caçador de buracos')
    await p.locator('dialog#ficha .story-action', { hasText: 'Compartilhar conquista' }).click()
    await previaPronta(p)
    return { ctx, p }
  }
  {
    const { ctx, p } = await verficha('ok')
    const botao = p.locator(`${PREVIA} button.story-action`)
    checar('Com suporte a arquivos: o botão "Compartilhar" aparece e a mensagem é a do seletor', (await botao.isVisible()) && /^Escolha o Instagram ao compartilhar/.test(await msg(p)), await msg(p))
    await botao.click()
    await p.waitForFunction(() => window.__compartilhados.length === 1)
    const dados = await p.evaluate(() => window.__compartilhados)
    checar('share recebe 1 arquivo image/png com o nome e o tamanho do PNG', dados.length === 1 && dados[0].length === 1 && dados[0][0].tipo === 'image/png'
      && dados[0][0].nome === 'juntos-de-olho-cacador_buracos-2.png' && dados[0][0].tamanho > 10000, JSON.stringify(dados))
    await ctx.close()
  }
  {
    const { ctx, p } = await verficha('sem')
    checar('Sem suporte: o botão "Compartilhar" fica oculto e a mensagem manda usar a galeria',
      (await p.locator(`${PREVIA} button.story-action`).isHidden()) && (await msg(p)) === 'Salve a imagem e selecione o arquivo na galeria ao criar um Story no Instagram.', await msg(p))
    checar('Sem suporte: "Salvar imagem" continua disponível', await p.locator(`${PREVIA} a.story-action`).isVisible())
    await ctx.close()
  }
  {
    const { ctx, p } = await verficha('abort')
    const antes = await msg(p)
    await p.locator(`${PREVIA} button.story-action`).click()
    await p.waitForFunction(() => window.__compartilhados.length === 1)
    await p.waitForFunction(() => !document.querySelector('dialog.story-preview button.story-action')?.disabled)
    checar('AbortError (a pessoa cancelou): nenhuma mensagem de erro e o botão volta a funcionar', (await msg(p)) === antes && !/Não foi possível/.test(await msg(p))
      && (await p.locator(`${PREVIA} button.story-action`).isEnabled()), await msg(p))
    await ctx.close()
  }
  {
    const { ctx, p } = await verficha('falha')
    await p.locator(`${PREVIA} button.story-action`).click()
    await p.waitForFunction(() => window.__compartilhados.length === 1)
    await p.waitForFunction(() => /Não foi possível compartilhar/.test(document.querySelector('dialog.story-preview p')?.textContent ?? ''))
    checar('Outra falha do share: "Não foi possível compartilhar. Salve a imagem para publicar nos Stories."', (await msg(p)) === 'Não foi possível compartilhar. Salve a imagem para publicar nos Stories.', await msg(p))
    await ctx.close()
  }

  // 4. Ciclo de vida: abrir e fechar 10 vezes; arte em 404; CSP e console limpos.
  {
    const { ctx, erros } = await contexto('ok')
    const p = await ctx.newPage()
    await p.goto(base + '#/eu', { waitUntil: 'load' })
    await abrirFicha(p, 'Caçador de buracos')
    const botaoFicha = p.locator('dialog#ficha .story-action', { hasText: 'Compartilhar conquista' })
    const antes = await p.evaluate(() => ({ ...window.__urls }))
    let focoVoltou = true
    for (let i = 0; i < 10; i++) {
      await botaoFicha.click()
      await previaPronta(p)
      if (i % 2) await p.locator(`${PREVIA} .story-close`).click(); else await p.keyboard.press('Escape')
      await p.waitForFunction(() => !document.querySelector('.story-preview'))
      focoVoltou &&= await p.evaluate(() => document.activeElement?.textContent === 'Compartilhar conquista')
    }
    const dep = await p.evaluate(() => ({ ...window.__urls, previas: document.querySelectorAll('.story-preview').length, ficha: !!document.querySelector('dialog#ficha[open]') }))
    const criadas = dep.criadas - antes.criadas
    const revogadas = dep.revogadas - antes.revogadas
    checar('Abrir e fechar 10 vezes: 0 diálogos .story-preview, a ficha segue aberta e o foco volta ao botão', dep.previas === 0 && dep.ficha && focoVoltou, JSON.stringify(dep))
    checar('Abrir e fechar 10 vezes: revokeObjectURL tantas vezes quanto createObjectURL', criadas > 0 && criadas === revogadas, `${criadas} criadas, ${revogadas} revogadas`)
    const csp = await p.evaluate(() => window.__csp)
    checar('A CSP do build não registra violação (img blob:, fetch do SVG) e o console não tem erro', csp.length === 0 && erros.length === 0, JSON.stringify({ csp, erros }))
    await ctx.close()
  }
  {
    const { ctx } = await contexto('ok')
    const p = await ctx.newPage()
    await p.route('**/juntos/emblemas/niveis/cacador_buracos-2.svg', (r) => r.fulfill({ status: 404, body: 'não existe' }))
    await p.goto(base + '#/eu', { waitUntil: 'load' })
    await abrirFicha(p, 'Caçador de buracos')
    await p.locator('dialog#ficha .story-action', { hasText: 'Compartilhar conquista' }).click()
    await p.waitForFunction(() => /Não foi possível preparar a imagem/.test(document.querySelector('dialog.story-preview p')?.textContent ?? ''), null, { timeout: 15000 })
    checar('Arte em 404: "Não foi possível preparar a imagem. Feche a prévia e tente novamente." e nenhuma imagem nem botão de salvar',
      (await msg(p)) === 'Não foi possível preparar a imagem. Feche a prévia e tente novamente.' && (await p.locator(`${PREVIA} img`).isHidden()) && (await p.locator(`${PREVIA} a.story-action`).isHidden()))
    await p.keyboard.press('Escape')
    await ctx.close()
  }

  // 5. Onde aparece: ficha do titular (ganho) sim; bloqueado e visitante não.
  {
    const { ctx } = await contexto()
    const p = await ctx.newPage()
    await p.goto(base + '#/eu?emblemas', { waitUntil: 'load' })
    await p.waitForSelector('.conta-v5 #lista .selo')
    await p.locator('#lista .selo:has(.arte.bloqueado)').first().click()
    await p.waitForSelector('dialog#ficha[open]')
    checar('Emblema bloqueado: a ficha não tem "Compartilhar conquista"', (await p.locator('dialog#ficha .story-action').count()) === 0)
    await p.keyboard.press('Escape')
    await p.locator('#lista .selo', { hasText: 'Primeiro relato' }).click()
    await p.waitForSelector('dialog#ficha[open]')
    checar('Conquista única (Primeiro relato): a ficha tem "Compartilhar conquista"', (await p.locator('dialog#ficha .story-action', { hasText: 'Compartilhar conquista' }).count()) === 1)
    await p.keyboard.press('Escape')
    await p.locator('#lista .selo', { hasText: 'Rua limpa' }).click()
    await p.waitForSelector('dialog#ficha[open]')
    checar('Nível III (Rua limpa): a ficha tem "Compartilhar conquista"', (await p.locator('dialog#ficha .story-action', { hasText: 'Compartilhar conquista' }).count()) === 1)
    await ctx.close()
  }
  {
    const ctx = await browser.newContext({ ...vp })
    const p = await ctx.newPage()
    await p.goto(base + `#/u/${idDeRodolfo()}`, { waitUntil: 'load' })
    await p.waitForSelector('.conta-v5 #lista .selo')
    await p.locator('#lista .selo').first().click()
    await p.waitForSelector('dialog#ficha[open]')
    checar('Visitante no perfil público: nenhuma ficha tem "Compartilhar conquista"', (await p.locator('.story-action').count()) === 0 && !/Compartilhar/.test(await p.locator('dialog#ficha').innerText()))
    await ctx.close()
  }

  reabrirFesta()
  if (falhas.length) throw new Error(`${falhas.length} prova(s) dos Stories falharam`)
}

// --tudo (ou sem --pares): cada tela dos pares sem diálogo, nos dois temas, nas larguras 320, 360, 390, 430, 768, 1280 e
// 1440: sem rolagem horizontal (scrollWidth <= innerWidth) e sem controles principais sobrepostos (caixas de botões,
// links-botão, campos e selects visíveis que se cruzam, sem um conter o outro). Grava os temas invertidos (390 claro e
// 1440 escuro) em docs/v5/final/invertido/ para conferência a olho: o kit não tem essas capturas.
export const LARGURAS = [320, 360, 390, 430, 768, 1280, 1440]
async function provarLarguras(browser, base, pares) {
  const falhas = []
  const checar = (nome, ok, detalhe = '') => { if (!ok) { console.log(`FALHA ${nome}${detalhe ? ' — ' + detalhe : ''}`); falhas.push(nome) } }
  mkdirSync(SAIDA + 'invertido', { recursive: true })
  let n = 0
  for (const par of pares.filter((x) => !x.modal)) {
    for (const tema of ['dark', 'light']) {
      for (const largura of LARGURAS) {
        const extra = typeof par.contexto === 'function' ? par.contexto() : par.contexto
        const opcoes = { viewport: { width: largura, height: largura < 768 ? 844 : 960 }, deviceScaleFactor: 1, colorScheme: tema, locale: 'pt-BR', serviceWorkers: 'block', ...extra }
        const ctx = par.sessao ? await contextoComSessao(browser, opcoes, par.sessao === true ? 'conta' : par.sessao) : await browser.newContext(opcoes)
        const p = await ctx.newPage()
        await par.antes?.()
        await p.goto(base + ((typeof par.rota === 'function' ? par.rota() : par.rota) || ''), { waitUntil: 'load' })
        await par.preparar?.(p)
        const m = await p.evaluate(() => {
          const visivel = (e) => { const r = e.getBoundingClientRect(); const c = getComputedStyle(e); return r.width > 1 && r.height > 1 && c.visibility !== 'hidden' && !e.closest('[hidden], dialog:not([open]), .sr, .maplibregl-ctrl-attrib-inner') }
          const ctl = [...document.querySelectorAll('#tela button, #tela a.btn, #tela input:not([type=hidden]):not([type=file]), #tela select, header button, header a')].filter(visivel)
          const cruzam = []
          for (let i = 0; i < ctl.length; i++) for (let j = i + 1; j < ctl.length; j++) {
            const a = ctl[i]; const b = ctl[j]
            if (a.contains(b) || b.contains(a) || a.closest('label') === b.closest('label') && a.closest('label')) continue
            const ra = a.getBoundingClientRect(); const rb = b.getBoundingClientRect()
            const l = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left)
            const h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top)
            if (l > 2 && h > 2) cruzam.push(`${a.tagName.toLowerCase()}.${a.className || a.id}|${b.tagName.toLowerCase()}.${b.className || b.id}`)
          }
          return { sw: document.documentElement.scrollWidth, iw: innerWidth, cruzam }
        })
        n++
        checar(`${par.id} ${largura} ${tema}: sem rolagem horizontal`, m.sw <= m.iw, `${m.sw} > ${m.iw}`)
        checar(`${par.id} ${largura} ${tema}: controles sem sobreposição`, m.cruzam.length === 0, m.cruzam.slice(0, 4).join('; '))
        if ((largura === 390 && tema === 'light') || (largura === 1440 && tema === 'dark')) await p.screenshot({ path: SAIDA + `invertido/${largura}-${tema}-${par.id}.png` })
        await p.close()
        await par.depois?.()
        await ctx.close()
      }
    }
  }
  console.log(`${falhas.length ? 'FALHA' : 'OK   '} Larguras ${LARGURAS.join(', ')} nos dois temas: ${n} telas, ${falhas.length} falha(s)`)
  if (falhas.length) throw new Error(`${falhas.length} prova(s) de largura falharam`)
}

// --tudo (ou sem --pares): o build servido. Os 27 pinos, os 9 mascotes das categorias, as fontes e os ícones de dist/
// respondem 200; o PMTiles responde 206 a Range: bytes=0-15; o sw.js do build barra Range e /rest/; axe sem violação
// séria ou crítica em cada tela dos pares sem diálogo, nos dois temas (CSP contornada só aqui, para injetar o axe);
// Tab põe o foco num controle com contorno visível.
async function provarBuild(browser, base, pares) {
  const falhas = []
  const checar = (nome, ok, detalhe = '') => { console.log(`${ok ? 'OK   ' : 'FALHA'} ${nome}${detalhe ? ' — ' + detalhe : ''}`); if (!ok) falhas.push(nome) }
  const { readdirSync } = await import('node:fs')
  const { CATEGORIAS } = await import(pathToFileURL(join(RAIZ, 'web/src/categorias.js')).href)
  const DIST = join(RAIZ, 'web/dist/')
  const listar = (pasta, ext) => readdirSync(DIST + pasta, { recursive: true }).map(String).filter((f) => f.endsWith(ext)).map((f) => pasta + '/' + f.replaceAll('\\', '/'))
  const pinos = listar('juntos/pinos', '.svg')
  const mascotes = [...new Set(CATEGORIAS.map((c) => `juntos/emblemas/${c.mascote}.svg`))]
  const fontes = listar('assets', '.woff2')
  const icones = listar('icons', '.png').concat(listar('icones', '.svg'))
  const status = async (u) => (await fetch(base + u)).status
  const ruins = async (lista) => (await Promise.all(lista.map(async (u) => [u, await status(u)]))).filter(([, st]) => st !== 200)
  checar(`27 pinos sem 404 (${pinos.length} em dist/juntos/pinos)`, pinos.length === 27 && (await ruins(pinos)).length === 0, JSON.stringify(await ruins(pinos)))
  checar(`9 mascotes das categorias sem 404 (${mascotes.length})`, mascotes.length === 9 && (await ruins(mascotes)).length === 0, JSON.stringify(await ruins(mascotes)))
  checar(`Fontes (${fontes.length}) e ícones (${icones.length}) do build sem 404`, fontes.length > 0 && icones.length > 0 && (await ruins([...fontes, ...icones])).length === 0)
  const r = await fetch(base + 'juntos/jundiai.pmtiles', { headers: { Range: 'bytes=0-15' } })
  const corpo = Buffer.from(await r.arrayBuffer())
  checar('PMTiles: Range bytes=0-15 dá 206 com 16 bytes (cabeçalho PMTiles)', r.status === 206 && corpo.length === 16 && corpo.subarray(0, 7).toString() === 'PMTiles', `${r.status}, ${corpo.length} bytes`)
  const sw = readFileSync(DIST + 'sw.js', 'utf8')
  checar('sw.js do build: requisições com Range e caminhos rest/ nunca passam pelo cache', /headers\.has\('range'\)\) return false/.test(sw) && sw.includes("'rest/'"))

  const resumo = []
  for (const par of pares.filter((x) => !x.modal)) {
    for (const [largura, tema] of [[390, 'dark'], [1440, 'light'], [390, 'light'], [1440, 'dark']]) {
      const extra = typeof par.contexto === 'function' ? par.contexto() : par.contexto
      const opcoes = { viewport: { width: largura, height: largura < 768 ? 844 : 960 }, deviceScaleFactor: 1, colorScheme: tema, locale: 'pt-BR', serviceWorkers: 'block', bypassCSP: true, ...extra }
      const ctx = par.sessao ? await contextoComSessao(browser, opcoes, par.sessao === true ? 'conta' : par.sessao) : await browser.newContext(opcoes)
      const p = await ctx.newPage()
      await par.antes?.()
      await p.goto(base + ((typeof par.rota === 'function' ? par.rota() : par.rota) || ''), { waitUntil: 'load' })
      await par.preparar?.(p)
      await p.evaluate(() => document.querySelector('.faixa-previa-prova')?.remove())
      await p.addScriptTag({ path: join(RAIZ, 'web/node_modules/axe-core/axe.min.js') })
      const res = await p.evaluate(() => axe.run(document, { resultTypes: ['violations'] }))
      const graves = res.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
      resumo.push(`${par.id} ${largura} ${tema}: ${res.violations.length} violação(ões), ${graves.length} grave(s)`)
      checar(`axe ${par.id} ${largura} ${tema}: sem violação séria ou crítica`, graves.length === 0, graves.map((v) => `${v.id} (${v.nodes.length})`).join(', '))
      // Foco visível: Tab a partir do topo chega a um controle com contorno (outline ou box-shadow).
      await p.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0) })
      await p.keyboard.press('Tab')
      const foco = await p.evaluate(() => {
        const e = document.activeElement
        if (!e || e === document.body) return { ok: false, alvo: 'body' }
        const c = getComputedStyle(e)
        const contorno = (c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) > 0) || (c.boxShadow && c.boxShadow !== 'none')
        return { ok: contorno, alvo: `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}`, outline: `${c.outlineStyle} ${c.outlineWidth}`, sombra: c.boxShadow }
      })
      checar(`Foco visível ${par.id} ${largura} ${tema}: Tab leva a um controle com contorno`, foco.ok, JSON.stringify(foco))
      await p.close()
      await par.depois?.()
      await ctx.close()
    }
  }
  console.log(`AXE ${resumo.length} telas: ${resumo.filter((x) => !x.endsWith(' 0 grave(s)')).length} com violação grave`)
  if (falhas.length) throw new Error(`${falhas.length} prova(s) do build falharam`)
}

// JPEG 8x8 válido (o mesmo de scripts/teste/fotos-http.mjs), para anexar na prova.
const JPEG_PROVA = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1R'
  + 'V19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2Nj'
  + 'Y2NjY2NjY2NjY2NjY2P/wAARCAAIAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAA'
  + 'AgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6'
  + 'Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXG'
  + 'x8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREA'
  + 'AgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5'
  + 'OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPE'
  + 'xcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwCSiiivGPWP/9k=',
  'base64',
)

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.env.KIT) { console.error('Defina KIT com a pasta do kit da referência final (Juntos-de-Olho-Claude-Final).'); process.exit(1) }
  const pares = escolher()
  const { base, parar } = await subirPreview()
  let browser
  try {
    browser = await chromium.launch({ channel: 'chrome', args: ARGS })
    const utilitaria = await browser.newPage()
    const excedidos = []
    // Rodolfo sem festa pendente (um `teste:rodolfo --festa` anterior cobriria os pares 07 a 09).
    if (pares.some((x) => x.sessao === 'rodolfo')) reabrirFesta()
    if (pares.some((x) => x.id === '02')) await provarDetalhes(browser, base)
    if (pares.some((x) => x.id === '03' || x.id === '04')) await provarSobre(browser, base)
    if (pares.some((x) => ['05', '06', '13'].includes(x.id))) await provarPresenca(browser, base)
    if (pares.some((x) => x.id === '07')) await provarEu(browser, base)
    if (pares.some((x) => ['08', '09', '12'].includes(x.id))) await provarColecao(browser, base)
    if (pares.some((x) => x.grupo === '10')) await provarFesta(browser, base)
    const ids = pedidos()
    if (!ids || pares.some((x) => x.grupo === '11') || ids.includes('story')) await provarStory(browser, base, utilitaria)
    if (!ids || process.argv.includes('--tudo')) { await provarLarguras(browser, base, pares); await provarBuild(browser, base, pares) }
    for (const vp of VIEWPORTS) {
      const ctx = await browser.newContext({ viewport: { width: vp.largura, height: vp.altura }, deviceScaleFactor: 1, colorScheme: vp.tema, locale: 'pt-BR' })
      for (const par of pares) {
        // Pares com login ou GPS abrem num contexto próprio, com o mesmo viewport e tema.
        const extra = typeof par.contexto === 'function' ? par.contexto() : par.contexto
        const altura = par.modal ? vp.altura - IFRAME_KIT[vp.largura] : vp.altura
        const opcoes = { viewport: { width: vp.largura, height: altura }, deviceScaleFactor: 1, colorScheme: vp.tema, locale: 'pt-BR', ...extra }
        const ctxPar = par.sessao ? await contextoComSessao(browser, opcoes, par.sessao === true ? 'conta' : par.sessao) : extra ? await browser.newContext(opcoes) : ctx
        const pagina = await ctxPar.newPage()
        const rota = typeof par.rota === 'function' ? par.rota() : par.rota
        await par.antes?.()
        await pagina.goto(base + (rota || ''), { waitUntil: 'load' })
        await par.preparar?.(pagina)
        await capturar(pagina, par, vp)
        await pagina.close()
        await par.depois?.()
        if (ctxPar !== ctx) await ctxPar.close()
        const r = await compararComKit(par, vp, utilitaria)
        for (const d of par.desvios ?? []) console.log(`   DESVIO DELIBERADO (${par.id}): ${d}`)
        for (const d of par.desviosAceitos ?? []) console.log(`   DESVIO ACEITO: ${d}`)
        if (r.caixa) {
          console.log(`${par.id} ${par.captura} ${vp.largura}x${vp.altura - IFRAME_KIT[vp.largura]} ${vp.tema}: ${r.diferenca.toFixed(3)}% no diálogo ${r.caixa.join(',')} (teto ${par.teto}%; página inteira, só informação: ${r.pagina.toFixed(3)}%)`)
          if (r.diferenca > par.teto) excedidos.push(`${par.id} ${vp.largura}: ${r.diferenca.toFixed(3)}% > ${par.teto}%`)
        } else {
          console.log(`${par.id} ${par.captura} ${vp.largura}x${vp.altura} ${vp.tema}: ${r.diferenca.toFixed(3)}%  (${r.medidas.larguraA}x${r.medidas.alturaA} kit, ${r.medidas.larguraB}x${r.medidas.alturaB} app)`)
          // Acima de TETO_SEM_EXPLICACAO, a diferença precisa de explicação e teto em comparar-final-explicacoes.json.
          // Largura sem teto próprio na explicação: vale TETO_SEM_EXPLICACAO.
          const ex = EXPLICACOES[par.id]
          const teto = ex?.teto?.[vp.largura] ?? TETO_SEM_EXPLICACAO
          if (r.diferenca > teto) excedidos.push(`${par.id} ${vp.largura}: ${r.diferenca.toFixed(3)}% > teto ${teto}%${ex?.teto?.[vp.largura] == null ? ' (sem explicação para esta largura)' : ''}`)
          if (ex) console.log(`   EXPLICAÇÃO (${par.id}): ${ex.explicacao}`)
        }
      }
      await ctx.close()
    }
    if (excedidos.length) throw new Error(`Teto excedido: ${excedidos.join('; ')}`)
  } finally {
    await browser?.close()
    parar()
    apagarContasSinteticas()
  }
}
