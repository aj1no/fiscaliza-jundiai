// A fila, as contas e as penalidades que o painel mostra com o cenário ligado, no formato que o código do kit usa: a referência
// dos pares 10 a 15 é o kit desenhando os mesmos dados (ajustes `dados-do-servidor` de divergencias.json). O que se compara é o
// desenho. Os dados saem das mesmas funções que a tela chama, com a sessão do dono, numa transação desfeita (sem consulta na
// auditoria): que eles estão certos é o que provam o pgTAP (51, 53 e 54), o E2 e o E3, e não estes pares.
import { ErroCurto, sqlDescartavel } from './comum.mjs'

const CATEGORIAS = ['buraco', 'mato_alto', 'iluminacao', 'lixo_entulho', 'calcada', 'sinalizacao', 'arvore', 'vazamento_esgoto', 'outros']
const BAIRROS = ['Centro', 'Ponte São João', 'Vila Arens', 'Anhangabaú', 'Vianelo', 'Vila Municipal', 'Vila Progresso', 'Retiro', 'Jardim Botânico', 'Colônia', 'Hortolândia', 'Jardim Pacaembu']
const SITUACOES = ['aberto', 'validacao', 'resolvido', 'recusado']
const TIPOS = ['validacao', 'conta', 'denuncia', 'fraude']
const EVENTOS = ['relato', 'apoio', 'conserto']
const HOJE = Date.UTC(2026, 11, 22)

const SQL = `begin;
do $$ begin perform set_config('request.jwt.claims', json_build_object('sub', (select usuario_id from app.admin_equipe where proprietario), 'role', 'authenticated', 'aal', 'aal2')::text, true); end $$;
create temp table f on commit drop as select admin_fila_listar('{}', 'pendentes', null, 'recentes', 1) j;
create temp table i on commit drop as select p, o, x from generate_series(1, (select ceil((j->>'total')::numeric / 10)::int from f)) p,
  lateral jsonb_array_elements(admin_fila_listar('{}', 'pendentes', null, 'recentes', p)->'itens') with ordinality t(x, o);
select jsonb_build_object('total', (select j->'total' from f), 'contagens', (select j->'contagens' from f),
  'fila', (select jsonb_agg(x || jsonb_build_object('ocorrencia', (select jsonb_build_object('criado_em', pr.criado_em, 'lat', st_y(pr.ponto::extensions.geometry), 'lng', st_x(pr.ponto::extensions.geometry),
      'apoios', (select count(*) from public.vistos v where v.problema_id = pr.id),
      'primeiro', (select jsonb_build_object('descricao', r.descricao, 'foto', r.foto_path is not null) from public.relatos r where r.problema_id = pr.id order by r.criado_em, r.ordem limit 1))
    from public.problemas pr where pr.id = (x->'problema'->>'problema_id')::uuid)) order by p, o) from i),
  'atividades', (select jsonb_object_agg(x->'conta'->>'conta_id', admin_conta_atividade((x->'conta'->>'conta_id')::uuid, 'tudo', 365) || jsonb_build_object('trechos', admin_conta_trechos((x->'conta'->>'conta_id')::uuid, (x->'deslocamento'->>'dia')::date)->'trechos')) from i where x ? 'deslocamento'),
  'ativas', admin_penalidades_listar('{"aba":"ativas"}', 1), 'encerradas', admin_penalidades_listar('{"aba":"encerradas"}', 1));
rollback;`

const local = (t) => { // 'AAAA-MM-DDTHH:MM' de Jundiaí
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(t)).map((x) => [x.type, x.value]))
  return { dia: `${p.year}-${p.month}-${p.day}`, minuto: Number(p.hour) * 60 + Number(p.minute) }
}
const diasAte = (dia) => Math.round((HOJE - Date.parse(dia + 'T00:00:00Z')) / 86400000)
const numeroDe = (id) => id.slice(0, 8)
const indice = (lista, v) => { const i = lista.indexOf(v); if (i < 0) throw new ErroCurto(`Sem lugar no kit para "${v}".`); return i }

export function paraOKit(r) {
  if (r.fila.length !== r.total || [r.ativas, r.encerradas].some((x) => x.itens.length !== x.total)) throw new ErroCurto('A leitura da fila ou das penalidades não veio inteira.')
  const fila = r.fila.map((x, ordem) => {
    const { problema: p, ocorrencia: o, deslocamento: d, conta } = x
    const s = p ? SITUACOES.indexOf(p.situacao) : -1
    const quando = o && local(o.criado_em)
    const linha = {
      id: p ? 'JO-' + p.protocolo : '', c: p ? CATEGORIAS.indexOf(p.categoria) : -1, b: p ? BAIRROS.indexOf(p.bairro) : -1, s, i: diasAte(local(x.data_fila).dia), ordem,
      user: conta ? numeroDe(conta.conta_id) : null, apelido: conta?.apelido ?? null, kind: indice(TIPOS, x.tipo), causa: x.causa_detalhe_rotulo ?? x.causa_rotulo, flag: true, accountKey: x.item,
      days: null, closed: null, initial: { s, days: null, flag: true },
      ...(o ? { registro: diasAte(quando.dia), minuto: quando.minuto, pt: [o.lng, o.lat], apoios: o.apoios, foto: o.primeiro.foto, descricao: o.primeiro.descricao ?? 'Sem descrição.' } : {}),
    }
    if (!d) return linha
    const a = r.atividades[conta.conta_id]
    const eventos = a.itens.map((e) => {
      const t = local(e.criado_em)
      return { y: { id: 'JO-' + e.protocolo, c: indice(CATEGORIAS, e.categoria), b: BAIRROS.indexOf(e.bairro), pt: e.ponto && [e.ponto.lng, e.ponto.lat] }, type: indice(EVENTOS, e.tipo), i: diasAte(t.dia), m: t.minuto, alert: e.alerta, evento: e.evento }
    })
    // A média da tela é a do servidor, que a calcula antes de arredondar os metros.
    for (const t of a.trechos.filter((y) => y.alerta)) {
      Object.assign(eventos.find((e) => e.evento === t.ate_evento), { anterior: eventos.findIndex((e) => e.evento === t.de_evento), stats: { meters: t.minutos ? (t.kmh * t.minutos) / 0.06 : t.metros, minutes: t.minutos, lower: t.kmh_margem } })
    }
    return { ...linha, atividade: eventos, trecho: eventos.findIndex((e) => e.evento === d.ate_evento), tambem: d.tambem.join(', ') }
  })
  // O que aparece nas imagens (a primeira página de tudo e a das contas) tem de caber no kit; o resto só conta.
  const visiveis = [fila, fila.filter((x) => x.kind === 1)].flatMap((l) => l.slice(0, 10))
  const semLugar = visiveis.find((x) => Math.min(x.b, x.c, x.s) < 0)
  if (semLugar) throw new ErroCurto(`O kit não tem como mostrar ${semLugar.accountKey}.`)
  const penalidades = Object.fromEntries([...r.ativas.itens, ...r.encerradas.itens].map((p) => {
    const quem = { user: numeroDe(p.conta.conta_id) }
    return ['p' + p.penalidade_id, [
      { ...quem, stamp: Date.parse(p.inicio), period: p.dias, reason: p.motivo, action: p.tipo === 'banimento' ? 'ban' : 'suspend', until: p.termina_em && Date.parse(p.termina_em), fim: p.situacao !== 'ativa', autor: p.aplicada_por_nome },
      ...(p.revertida_em ? [{ ...quem, action: 'revoke', stamp: Date.parse(p.revertida_em), reason: p.motivo_reversao }] : []),
    ]]
  }))
  return { total: r.total, fila, penalidades }
}

export const moderacaoDoBanco = () => JSON.stringify(paraOKit(JSON.parse(sqlDescartavel(SQL))))
