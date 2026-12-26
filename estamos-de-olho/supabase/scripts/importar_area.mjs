// Gera a migration de dados da área atendida (contorno de Jundiaí) a partir do OpenStreetMap (Overpass API).
// Uso: node supabase/scripts/importar_area.mjs > supabase/migrations/20261217000110_area_atendida_dados.sql
// Dados: © colaboradores do OpenStreetMap, licença ODbL (exige atribuição).
const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
const UA = 'estamos-de-olho-import';
const log = (m) => process.stderr.write(m + '\n');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const QUERY = `[out:json][timeout:180];
relation["boundary"="administrative"]["admin_level"="8"]["name"="Jundiaí"];
out geom;`;

async function consultar() {
  let espera = 5000;
  for (let tentativa = 1; tentativa <= 6; tentativa++) {
    for (const url of ENDPOINTS) {
      try {
        const r = await fetch(url, {
          method: 'POST',
          headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'data=' + encodeURIComponent(QUERY),
          signal: AbortSignal.timeout(200000),
        });
        if (r.ok) {
          const j = await r.json();
          log(`Overpass ok: ${url} (${j.elements.length} relação)`);
          return j.elements;
        }
        log(`Overpass ${url}: HTTP ${r.status}`);
      } catch (e) {
        log(`Overpass ${url}: ${e.message}`);
      }
    }
    log(`nova tentativa em ${espera / 1000}s`);
    await sleep(espera);
    espera *= 2;
  }
  throw new Error('Overpass indisponível');
}

const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";

async function main() {
  const rels = (await consultar()).filter((e) => e.type === 'relation' && e.members);
  if (rels.length !== 1) throw new Error(`esperava 1 relação de Jundiaí, vieram ${rels.length}`);
  const rel = rels[0];
  const ways = rel.members.filter((m) => m.type === 'way' && m.geometry && (m.role === 'outer' || m.role === 'inner' || m.role === ''));
  if (!ways.length) throw new Error('relação sem geometria');

  let s = 90, w = 180, n = -90, e = -180, nPts = 0;
  for (const m of ways) for (const p of m.geometry) {
    s = Math.min(s, p.lat); n = Math.max(n, p.lat); w = Math.min(w, p.lon); e = Math.max(e, p.lon); nPts++;
  }
  log(`membros: ${ways.length}, pontos: ${nPts}`);

  const linhas = ways.map((m) => {
    const gj = { type: 'LineString', coordinates: m.geometry.map((p) => [p.lon, p.lat]) };
    return `    ST_SetSRID(ST_GeomFromGeoJSON(${q(JSON.stringify(gj))}), 4326)`;
  });

  const f = (x) => x.toFixed(4);
  const out = [];
  out.push('-- GERADO por supabase/scripts/importar_area.mjs — não editar à mão.');
  out.push('-- Fonte: OpenStreetMap, © colaboradores do OpenStreetMap, licença ODbL (https://www.openstreetmap.org/copyright).');
  out.push(`-- bbox: ${f(s)},${f(w)},${f(n)},${f(e)}`);
  out.push('insert into public.areas_atendidas (nome, geom)');
  out.push(`select ${q(rel.tags?.name ?? 'Jundiaí')},`);
  out.push('  ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_BuildArea(ST_Collect(array[');
  out.push(linhas.join(',\n'));
  out.push('  ]))), 3));');
  process.stdout.write(out.join('\n') + '\n');
}
main().catch((e) => { log(String(e)); process.exit(1); });
