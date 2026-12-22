// Cuts each region in maps/regions.json out of the Protomaps daily build (OpenStreetMap data, ODbL)
// and writes out/<id>.pmtiles plus out/catalog.json with sizes. Runs in GitHub Actions.
const { execFileSync } = require('child_process');
const fs = require('fs'), path = require('path');
const src = process.env.SRC, maxzoom = process.env.MAXZOOM || '13';
const regions = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'maps', 'regions.json'), 'utf8'));
fs.mkdirSync('out', { recursive: true });
const catalog = { built: new Date().toISOString().slice(0, 10), source: src, maxzoom: +maxzoom, regions: [] };
for (const r of regions) {
  const file = `out/${r.id}.pmtiles`;
  console.log('extracting', r.id);
  execFileSync('pmtiles', ['extract', src, file, '--bbox=' + r.bbox.join(','), '--maxzoom=' + maxzoom, '--download-threads=8'], { stdio: 'inherit' });
  catalog.regions.push({ ...r, file: `${r.id}.pmtiles`, bytes: fs.statSync(file).size });
}
fs.writeFileSync('out/catalog.json', JSON.stringify(catalog, null, 2));
console.log(JSON.stringify(catalog, null, 2));
