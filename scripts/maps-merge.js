// Joins the jobs' catalog parts into out/catalog.json, and lists release files no longer in it.
const fs = require('fs');
const [partsDir, src, maxzoom] = process.argv.slice(2);
const regions = [], skipped = [];
for (const f of fs.readdirSync(partsDir, { recursive: true }).filter(f => /catalog-\d+\.json$/.test(f))) {
  const j = JSON.parse(fs.readFileSync(partsDir + '/' + f, 'utf8')); regions.push(...j.regions); skipped.push(...j.skipped);
}
regions.sort((a, b) => (a.parent || a.name).localeCompare(b.parent || b.name) || a.name.localeCompare(b.name));
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/catalog.json', JSON.stringify({ built: new Date().toISOString().slice(0, 10), source: src, maxzoom: +maxzoom, regions }));
fs.writeFileSync('out/keep.txt', regions.map(r => r.file).join('\n') + '\ncatalog.json\n');
console.log(regions.length, 'maps,', (regions.reduce((s, r) => s + r.bytes, 0) / 1e9).toFixed(1), 'GB; skipped:', skipped.join(' ') || 'none');
