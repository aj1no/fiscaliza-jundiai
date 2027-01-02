-- Gamificação sem competição: some o ranking de pessoas e a RPC pública da aba Números ganha
-- 'moradores', a contagem coletiva (sem nomes) de contas ativas com saldo de pontos > 0 no período.
-- Quem teve tudo estornado (saldo 0) não conta; banido e excluído também não. O extrato continua.
drop view public.ranking_cidadaos;

-- RPC pública da aba Números (spec 5.5 e 7.5). Cada número é contado pela data do próprio evento.
-- Só problemas publicados (aberto ou resolvido) entram, o mesmo critério de problemas_no_mapa e dos
-- rankings: pendentes e expirados ficam de fora. Problemas em análise (contas em observação) continuam
-- visíveis no mapa, então também contam aqui.
create or replace function public.estatisticas(p_periodo text) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_inicio timestamptz;
  v_res jsonb;
begin
  v_inicio := case p_periodo
    when '30d' then app.agora() - interval '30 days'
    when '12m' then app.agora() - interval '12 months'
    when 'tudo' then null
    else null
  end;
  if p_periodo is null or p_periodo not in ('30d', '12m', 'tudo') then
    raise exception 'periodo_invalido';
  end if;

  with pub as (
    select p.id, p.categoria, p.status, p.bairro_id, p.publicado_em
      from public.problemas p
     where p.status in ('aberto', 'resolvido')
  ),
  fechados as (
    select pub.categoria, extract(epoch from c.fim - c.inicio) / 86400 as dias
      from public.ciclos c
      join pub on pub.id = c.problema_id
     where c.fim is not null and (v_inicio is null or c.fim >= v_inicio)
  ),
  cat as (
    select e.categoria,
           (select count(*) from pub where pub.categoria = e.categoria
               and (v_inicio is null or pub.publicado_em >= v_inicio))::int as relatados,
           (select count(*) from fechados f where f.categoria = e.categoria)::int as consertados,
           (select count(*) from pub where pub.categoria = e.categoria and pub.status = 'aberto')::int as abertos,
           (select round(avg(f.dias)::numeric, 1) from fechados f where f.categoria = e.categoria) as tempo
      from unnest(enum_range(null::public.categoria)) as e(categoria)
  ),
  bai as (
    select coalesce(b.nome, 'Sem bairro') as bairro, count(*)::int as abertos
      from pub
      left join public.bairros b on b.id = pub.bairro_id
     where pub.status = 'aberto'
     group by 1
     order by 2 desc, 1
     limit 5
  )
  select jsonb_build_object(
    'relatados', (select count(*) from pub where v_inicio is null or pub.publicado_em >= v_inicio)::int,
    'consertados', (select count(*) from fechados)::int,
    'abertos', (select count(*) from pub where pub.status = 'aberto')::int,
    'tempo_medio_dias', (select round(avg(dias)::numeric, 1) from fechados),
    'por_categoria', (select coalesce(jsonb_agg(jsonb_build_object(
                         'categoria', cat.categoria, 'relatados', cat.relatados,
                         'consertados', cat.consertados, 'abertos', cat.abertos,
                         'tempo_medio_dias', cat.tempo)
                       order by cat.relatados desc, cat.categoria::text), '[]'::jsonb) from cat),
    'bairros', (select coalesce(jsonb_agg(jsonb_build_object('bairro', bai.bairro, 'abertos', bai.abertos)
                       order by bai.abertos desc, bai.bairro), '[]'::jsonb) from bai),
    'moradores', (select count(*) from (
                    select pl.usuario_id
                      from public.pontos_lancamentos pl
                      join public.perfis pf on pf.id = pl.usuario_id
                     where not pf.banido and not pf.excluido
                       and (v_inicio is null or pl.criado_em >= v_inicio)
                     group by pl.usuario_id
                    having sum(pl.pontos) > 0) m)::int
  ) into v_res;
  return v_res;
end;
$$;

revoke all on function public.estatisticas(text) from public;
grant execute on function public.estatisticas(text) to anon, authenticated;
