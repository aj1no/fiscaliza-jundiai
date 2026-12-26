// Gera a migration de dados dos bairros de Jundiaí a partir do OpenStreetMap (Overpass API).
// Uso: node supabase/scripts/importar_bairros.mjs > supabase/migrations/20261210000310_bairros_dados.sql
// Com um arquivo: node importar_bairros.mjs arquivo.geojson <osm|geojundiai> > migração nova, depois da 20261222000555
//   (GeoJSON local, propriedade "nome"/"name"/"NOME"). A fonte é obrigatória: é ela que o painel credita.
// Os dados do OpenStreetMap são © dos colaboradores dele, licença ODbL (exige atribuição).
import { readFileSync } from 'node:fs';

const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
const UA = 'estamos-de-olho-import';
// Como a 0555 (public.bairros.fonte). Só diz de onde o dado vem: não afirma licença nem permissão.
const CREDITOS = {
  osm: 'OpenStreetMap, © colaboradores do OpenStreetMap, licença ODbL (https://www.openstreetmap.org/copyright)',
  geojundiai: 'GeoJundiaí (Prefeitura de Jundiaí)',
};
const log = (m) => process.stderr.write(m + '\n');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const QUERY = `[out:json][timeout:180];
area["boundary"="administrative"]["name"="Jundiaí"]["admin_level"="8"]->.a;
(
  relation(area.a)["boundary"="administrative"]["admin_level"="10"];
  relation(area.a)["place"~"^(neighbourhood|suburb)$"];
  way(area.a)["place"~"^(neighbourhood|suburb)$"];
  node(area.a)["place"~"^(neighbourhood|suburb)$"];
);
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
          const c = {}; for (const e of j.elements) c[e.type] = (c[e.type] || 0) + 1;
          log(`Overpass ok: ${url} (${JSON.stringify(c)})`);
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

const key = (p) => `${p.lon},${p.lat}`;

// Junta segmentos (arrays de [lon,lat]) em anéis fechados.
function montarAneis(segmentos) {
  const restantes = segmentos.filter((s) => s.length > 1).map((s) => s.slice());
  const aneis = [];
  while (restantes.length) {
    let anel = restantes.pop();
    let progresso = true;
    while (progresso && key2(anel[0]) !== key2(anel[anel.length - 1])) {
      progresso = false;
      for (let i = 0; i < restantes.length; i++) {
        const s = restantes[i];
        const ini = key2(anel[0]), fim = key2(anel[anel.length - 1]);
        if (key2(s[0]) === fim) anel = anel.concat(s.slice(1));
        else if (key2(s[s.length - 1]) === fim) anel = anel.concat(s.slice(0, -1).reverse());
        else if (key2(s[s.length - 1]) === ini) anel = s.concat(anel.slice(1));
        else if (key2(s[0]) === ini) anel = s.slice().reverse().concat(anel.slice(1));
        else continue;
        restantes.splice(i, 1);
        progresso = true;
        break;
      }
    }
    if (anel.length >= 4 && key2(anel[0]) === key2(anel[anel.length - 1])) aneis.push(anel);
  }
  return aneis;
}
const key2 = (c) => `${c[0]},${c[1]}`;
const pts = (g) => g.map((p) => [p.lon, p.lat]);

function area(anel) {
  let s = 0;
  for (let i = 0; i < anel.length - 1; i++) s += anel[i][0] * anel[i + 1][1] - anel[i + 1][0] * anel[i][1];
  return s / 2;
}
function dentro(pt, anel) {
  let d = false;
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const [xi, yi] = anel[i], [xj, yj] = anel[j];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) d = !d;
  }
  return d;
}

// Monta MultiPolygon a partir de anéis externos e internos.
function multipolygon(outers, inners) {
  const polys = outers.map((o) => ({ o: area(o) < 0 ? o : o.slice().reverse(), furos: [] }));
  for (const i of inners) {
    const dono = polys.find((p) => dentro(i[0], p.o));
    if (dono) dono.furos.push(area(i) > 0 ? i : i.slice().reverse());
  }
  // GeoJSON: externo anti-horário (área > 0 nesta fórmula), furos horários.
  return {
    type: 'MultiPolygon',
    coordinates: polys.map((p) => [p.o.slice().reverse(), ...p.furos.map((f) => f.slice().reverse())]),
  };
}

function geomDe(el) {
  if (el.type === 'way' && el.geometry) {
    const a = pts(el.geometry);
    if (a.length >= 4 && key2(a[0]) === key2(a[a.length - 1])) return multipolygon([a], []);
    return null;
  }
  if (el.type === 'relation' && el.members) {
    const mk = (role) => montarAneis(el.members.filter((m) => m.type === 'way' && m.geometry && m.role === role).map((m) => pts(m.geometry)));
    const outers = mk('outer').concat(mk(''));
    if (!outers.length) return null;
    return multipolygon(outers, mk('inner'));
  }
  return null;
}

function lerGeoJSON(arquivo) {
  const gj = JSON.parse(readFileSync(arquivo, 'utf8'));
  const poligonos = [];
  for (const f of gj.features) {
    const nome = f.properties?.nome ?? f.properties?.name ?? f.properties?.NOME;
    if (!nome || !f.geometry) continue;
    const geom = f.geometry.type === 'Polygon' ? { type: 'MultiPolygon', coordinates: [f.geometry.coordinates] } : f.geometry;
    if (geom.type === 'MultiPolygon') poligonos.push({ nome, geom });
  }
  return { poligonos, pontos: [] };
}

const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";

async function main() {
  let poligonos = [], pontos = [];
  const [arquivo, fonte] = process.argv.slice(2);
  if (arquivo) {
    if (!Object.hasOwn(CREDITOS, fonte ?? '')) throw new Error('diga a fonte do arquivo: osm ou geojundiai');
    ({ poligonos, pontos } = lerGeoJSON(arquivo));
  } else {
    const els = await consultar();
    for (const el of els) {
      const nome = el.tags?.name;
      if (!nome) continue;
      if (el.type === 'node') pontos.push({ nome, lon: el.lon, lat: el.lat });
      else {
        const geom = geomDe(el);
        if (geom && geom.coordinates.length) poligonos.push({ nome, geom });
      }
    }
  }
  // Remove duplicados por nome (mantém o primeiro polígono); pontos só se o nome não tiver polígono.
  const vistos = new Set();
  const polFinal = poligonos.filter((p) => !vistos.has(p.nome.toLowerCase()) && vistos.add(p.nome.toLowerCase()));
  const ptsFinal = pontos.filter((p) => !vistos.has(p.nome.toLowerCase()) && vistos.add(p.nome.toLowerCase()));
  log(`polígonos: ${polFinal.length}`);
  log(`pontos (reserva): ${ptsFinal.length}`);
  log(`total de bairros: ${polFinal.length + ptsFinal.length}`);

  const out = [];
  out.push('-- GERADO por supabase/scripts/importar_bairros.mjs — não editar à mão.');
  out.push(`-- Fonte: ${CREDITOS[fonte ?? 'osm']}.`);
  // A 0310 é anterior à coluna `fonte`, e a 0555 marca os bairros dela como do OpenStreetMap.
  out.push(`insert into public.bairros (nome, geom, centro${arquivo ? ', fonte' : ''}) values`);
  const fim = arquivo ? `, ${q(fonte)}` : '';
  const linhas = [];
  for (const p of polFinal) {
    const gj = q(JSON.stringify(p.geom));
    const g = `ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(${gj}), 4326)), 3))`;
    linhas.push(`  (${q(p.nome)}, ${g}, ST_PointOnSurface(${g})::geography${fim})`);
  }
  for (const p of ptsFinal) {
    linhas.push(`  (${q(p.nome)}, null, ST_SetSRID(ST_MakePoint(${p.lon}, ${p.lat}), 4326)::geography${fim})`);
  }
  if (!linhas.length) throw new Error("nenhum bairro obtido");
  out.push(linhas.join(',\n') + ';');
  process.stdout.write(out.join('\n') + '\n');
}
main().catch((e) => { log(String(e)); process.exit(1); });
