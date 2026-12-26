// A Comunidade que o painel mostra com a semente, no formato que o código do kit usa: a referência dos pares 16 a 19 é o kit
// desenhando as mesmas contas (ajustes do grupo `comunidade` de divergencias.json). Os dados saem das mesmas funções que a tela
// chama, com a sessão do dono e o relógio fixo, numa transação desfeita (sem consulta na auditoria): que eles estão certos é o que
// provam o pgTAP (59) e o E4, e não estes pares. Do servidor vêm só as contas, o que cada uma fez e o progresso dos emblemas.
// Continuam do kit, e por isso comparados: a ocorrência (categoria, bairro, situação, foto, apoios, ponto), as metas e a ordem dos
// emblemas, quais aparecem no resumo, as contagens somadas das atividades e os textos.
import { ErroCurto, sqlDescartavel } from './comum.mjs'
import { AGORA_ISO, AGORA_MS, diaSp } from './semear.mjs'

const SITUACOES = { regular: 'Regular', em_analise: 'Em análise', em_observacao: 'Em observação', suspensa: 'Suspensa', banida: 'Banida' }
const TIPOS = ['relato', 'apoio', 'confirmacao']

const SQL = `begin;
do $$ begin perform set_config('request.jwt.claims', json_build_object('sub', (select usuario_id from app.admin_equipe where proprietario), 'role', 'authenticated', 'aal', 'aal2')::text, true); end $$;
create temp table l on commit drop as select admin_comunidade_listar('{}', 'recente', 1) j;
create temp table c on commit drop as select o, x, (x->>'conta_id')::uuid id from l, lateral jsonb_array_elements(l.j->'itens') with ordinality t(x, o);
create temp table a on commit drop as select c.id, p, k, y from c, lateral (select admin_perfil_atividades(c.id, 'tudo', 1)->'total' n) t, lateral generate_series(1, ceil(t.n::numeric / 20)::int) p,
  lateral jsonb_array_elements(admin_perfil_atividades(c.id, 'tudo', p)->'itens') with ordinality z(y, k);
select jsonb_build_object('agora', app.agora(), 'total', l.j->'total', 'resumo', admin_comunidade_resumo(), 'perfil', admin_perfil((select id from c where o = 1)),
  'contas', (select jsonb_agg(x || jsonb_build_object('livro', admin_perfil_emblemas(id), 'atividades', (select jsonb_agg(y order by p, k) from a where a.id = c.id)) order by o) from c),
  'autores', (select jsonb_object_agg('JO-' || pr.protocolo, r.usuario_id) from public.problemas pr, lateral (select usuario_id from public.relatos where problema_id = pr.id order by criado_em, ordem limit 1) r
    where pr.protocolo in (select (y->>'protocolo')::int from a))) from l;
rollback;`

const diasAte = (ms) => Math.round((Date.parse(diaSp(AGORA_MS)) - Date.parse(diaSp(ms))) / 86400000)
const minutoDe = (ms) => Math.floor(((ms - 3 * 3600000) % 86400000) / 60000)
const numeroDe = (id) => id.slice(0, 8)

export function comunidadeParaOKit(r) {
  if (Date.parse(r.agora) !== Date.parse(AGORA_ISO)) throw new ErroCurto('A Comunidade foi lida fora da hora das capturas.')
  const contas = r.contas.map((c) => {
    if (!c.apelido || !SITUACOES[c.situacao] || c.emblemas == null || !c.atividades) throw new ErroCurto(`O kit não tem como mostrar a conta #${numeroDe(c.conta_id)}.`)
    // A lista e o livro são duas leituras do servidor: o kit desenha pelo livro, e a lista tem de contar o mesmo.
    if (c.livro.filter((e) => e.nivel).length !== c.emblemas) throw new ErroCurto(`A lista e o livro de emblemas da conta #${numeroDe(c.conta_id)} não batem.`)
    return {
      user: numeroDe(c.conta_id), cor: parseInt(numeroDe(c.conta_id), 16) % 5, iniciais: c.apelido[0].toUpperCase(), name: c.apelido, state: SITUACOES[c.situacao], penalties: c.penalidades, since: diasAte(Date.parse(c.criado_em)),
      events: c.atividades.map((a) => ({ id: 'JO-' + a.protocolo, type: TIPOS.indexOf(a.tipo), i: diasAte(Date.parse(a.criado_em)), m: minutoDe(Date.parse(a.criado_em)) })),
      badges: c.livro.map((e) => ({ codigo: e.codigo, nivel: e.nivel, count: e.total, diversity: e.variedade })),
    }
  })
  // Só o perfil da primeira conta aparece, e o kit ajustado não leva penalidade nem alerta para dentro dele.
  const { moderacao: m, penalidades: p } = r.perfil
  if (p.total || m.alertas.length || m.item_fila) throw new ErroCurto('A primeira conta tem moderação, e o kit ajustado não a mostra.')
  return { total: r.total, resumo: r.resumo, contas, autores: Object.fromEntries(Object.entries(r.autores).map(([k, v]) => [k, numeroDe(v)])) }
}

export const comunidadeDoBanco = () => JSON.stringify(comunidadeParaOKit(JSON.parse(sqlDescartavel(SQL))))
