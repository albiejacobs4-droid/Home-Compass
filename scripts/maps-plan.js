// Plans the world's offline maps from Natural Earth borders (public domain):
// one map per country, plus a split into states or provinces for countries whose map is big.
// Usage: node scripts/maps-plan.js <admin0.geojson> <admin1.geojson> <outdir>
// Writes <outdir>/plan.json and <outdir>/regions/<id>.geojson (the shapes pmtiles extract cuts out).
const fs = require('fs'), path = require('path');
const [a0f, a1f, outdir] = process.argv.slice(2);
const read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const slug = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'x';
const polys = g => !g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
const r2 = x => Math.round(x * 100) / 100;
function partInfo(poly) {
  let x0 = 180, y0 = 90, x1 = -180, y1 = -90, a = 0; const ring = poly[0];
  for (let i = 0; i < ring.length; i++) {
    const [x, y] = ring[i]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    const [px, py] = ring[(i + 1) % ring.length]; a += (x * py - px * y);
  }
  const lat = (y0 + y1) / 2;
  return { box: [r2(x0 - 0.05), r2(y0 - 0.05), r2(x1 + 0.05), r2(y1 + 0.05)], area: Math.abs(a / 2) * Math.cos(lat * Math.PI / 180) };
}
// Boxes of the biggest pieces (mainland and main islands), used by the app to tell which map you're in.
function boxes(ps) {
  const info = ps.map(partInfo).sort((p, q) => q.area - p.area);
  const keep = info.filter((p, i) => i === 0 || p.area > info[0].area * 0.002).slice(0, 8);
  return { b: keep.map(p => p.box), area: info.reduce((s, p) => s + p.area, 0) };
}
fs.mkdirSync(path.join(outdir, 'regions'), { recursive: true });
const write = (id, ps) => fs.writeFileSync(path.join(outdir, 'regions', id + '.geojson'), JSON.stringify({ type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: ps } }));

const RENAME = { 'Russian Federation': 'Russia', 'Lao PDR': 'Laos', 'Republic of Korea': 'South Korea', 'Dem. Rep. Korea': 'North Korea', 'Republic of Cabo Verde': 'Cabo Verde', 'Heard I. and McDonald Islands': 'Heard Island and McDonald Islands', 'Cyprus U.N. Buffer Zone': 'Cyprus UN Buffer Zone' };
const a0 = read(a0f).features, a1 = read(a1f).features;
const used = new Set(), uniq = s => { let id = s, n = 2; while (used.has(id)) id = s + '-' + n++; used.add(id); return id; };
const countries = [];
for (const f of a0) {
  const p = f.properties, ps = polys(f.geometry);
  if (!ps.length) continue;
  const name = RENAME[p.NAME_LONG] || p.NAME_LONG || p.NAME_EN || p.ADMIN; // plain English name, e.g. "China"
  const id = uniq(slug(p.NAME_EN || name));
  const { b, area } = boxes(ps);
  write(id, ps);
  // States or provinces, used only if the country's map turns out big.
  const units = a1.filter(u => u.properties.adm0_a3 === p.ADM0_A3 && polys(u.geometry).length);
  let groups = units.map(u => ({ name: u.properties.name_en || u.properties.name || u.properties.gn_name || 'Area', ps: polys(u.geometry), c: [u.properties.longitude, u.properties.latitude] }));
  const seen = {}; groups.forEach(g => seen[g.name] = (seen[g.name] || 0) + 1);
  groups.forEach((g, i) => { if (seen[g.name] > 1 && units[i].properties.name) g.name = units[i].properties.name; });
  const regions = [...new Set(units.map(u => u.properties.region).filter(Boolean))];
  if (groups.length > 40 && regions.length >= 8 && regions.length <= 40) {
    groups = regions.map(rg => {
      const us = units.filter(u => u.properties.region === rg);
      const big = us.map(u => ({ u, a: boxes(polys(u.geometry)).area })).sort((x, y) => y.a - x.a)[0].u;
      return { name: rg, ps: us.flatMap(u => polys(u.geometry)), c: [big.properties.longitude, big.properties.latitude] };
    });
  }
  const parts = groups.length > 1 ? groups.sort((x, y) => x.name.localeCompare(y.name)).map(g => {
    const pid = uniq(id + '-' + slug(g.name)); write(pid, g.ps);
    return { id: pid, name: g.name, c: g.c.map(r2), b: boxes(g.ps).b };
  }) : [];
  countries.push({ id, name, cc: p.ISO_A2_EH !== '-99' ? p.ISO_A2_EH : null, c: [r2(p.LABEL_X), r2(p.LABEL_Y)], b, area, parts });
}
countries.sort((x, y) => y.area - x.area);
fs.writeFileSync(path.join(outdir, 'plan.json'), JSON.stringify(countries));
console.log(countries.length, 'countries,', countries.reduce((s, c) => s + c.parts.length, 0), 'possible parts');
