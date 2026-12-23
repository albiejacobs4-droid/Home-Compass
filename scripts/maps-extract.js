// Cuts this job's share of the world's countries out of the Protomaps daily build (OpenStreetMap data, ODbL),
// uploads each map to the maps-v1 release, and writes out/catalog-<job>.json.
// A country whose map is bigger than SPLIT_MB is cut again as states or provinces instead.
// Usage: node scripts/maps-extract.js <plan dir> <job> <jobs>   (env SRC, MAXZOOM, SPLIT_MB)
const { execFileSync } = require('child_process');
const fs = require('fs'), path = require('path');
const [dir, job, jobs] = [process.argv[2], +process.argv[3], +process.argv[4]];
const src = process.env.SRC, maxzoom = process.env.MAXZOOM || '13', split = (+process.env.SPLIT_MB || 1000) * 1e6;
const MAX_ASSET = 2e9; // GitHub's limit is 2 GiB a file
const plan = JSON.parse(fs.readFileSync(path.join(dir, 'plan.json'), 'utf8'));
fs.mkdirSync('out', { recursive: true });
const mine = plan.filter((c, i) => i % jobs === job);
const out = [], skipped = [];
function cut(id) {
  const file = `out/${id}.pmtiles`;
  for (let tries = 0; ; tries++) {
    try {
      execFileSync('pmtiles', ['extract', src, file, '--region=' + path.join(dir, 'regions', id + '.geojson'), '--maxzoom=' + maxzoom, '--download-threads=4'], { stdio: ['ignore', 'ignore', 'inherit'] });
      return file;
    } catch (e) { if (tries >= 2) throw e; console.log('retrying', id); }
  }
}
function publish(file) {
  for (let tries = 0; ; tries++) {
    try { execFileSync('gh', ['release', 'upload', 'maps-v1', file, '--clobber'], { stdio: 'inherit' }); break; }
    catch (e) { if (tries >= 3) throw e; execFileSync('sleep', [String(10 * (tries + 1))]); }
  }
  const bytes = fs.statSync(file).size; fs.unlinkSync(file); return bytes;
}
const entry = (u, parent, cc, bytes) => ({ id: u.id, name: u.name, ...(parent ? { parent } : {}), cc, c: u.c, b: u.b, bbox: u.b[0], file: u.id + '.pmtiles', bytes });
for (const c of mine) {
  console.log('country', c.id);
  let file;
  try { file = cut(c.id); } catch (e) { skipped.push(c.id); continue; }
  const size = fs.statSync(file).size;
  if ((size > split && c.parts.length) || (size > MAX_ASSET && c.parts.length)) {
    fs.unlinkSync(file);
    console.log(`  ${c.id} is ${Math.round(size / 1e6)} MB, cutting ${c.parts.length} parts`);
    for (const p of c.parts) {
      try {
        const f = cut(p.id), s = fs.statSync(f).size;
        if (s > MAX_ASSET) { fs.unlinkSync(f); skipped.push(p.id); continue; }
        out.push(entry(p, c.name, c.cc, publish(f)));
      } catch (e) { skipped.push(p.id); }
    }
  } else if (size > MAX_ASSET) { fs.unlinkSync(file); skipped.push(c.id); }
  else out.push(entry(c, null, c.cc, publish(file)));
}
fs.writeFileSync(`out/catalog-${job}.json`, JSON.stringify({ regions: out, skipped }));
console.log('done', out.length, 'maps, skipped', skipped.join(' ') || 'none');
