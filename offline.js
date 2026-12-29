// Offline street maps: download a country's map before a trip, then see it with no signal.
// Map data © OpenStreetMap contributors (ODbL), cut from Protomaps builds by .github/workflows/maps.yml.
{
const HC = window.HC, $ = id => document.getElementById(id);
const OFFLINE_MAPS_NEED_PRO = true; // set to false to give offline maps to everyone
const BASE = 'https://github.com/albiejacobs4-droid/Home-Compass/releases/download/maps-v1/';
const cap = window.Capacitor;
const native = !!(cap && cap.isNativePlatform && cap.isNativePlatform());
const OM = native ? ((cap.Plugins && cap.Plugins.OfflineMaps) || (cap.registerPlugin && cap.registerPlugin('OfflineMaps')) || null) : null;
const CKEY = 'homecompass.mapcatalog.v1';
const allowed = () => !OFFLINE_MAPS_NEED_PRO || HC.isPro();
const mb = b => b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : Math.max(1, Math.round(b / 1e6)) + ' MB';
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let catalog = null, files = [], freeBytes = 0, busy = {}, problem = '';
try { catalog = JSON.parse(localStorage.getItem(CKEY)); } catch (e) {}
const timeout = (pr, ms, what) => Promise.race([pr, new Promise((_, no) => setTimeout(() => no(new Error(what + ' took too long')), ms))]);
const errText = e => (e && (e.message || e.code)) || String(e);

async function refreshFiles() {
  if (!OM) return;
  try { const r = await timeout(OM.list(), 8000, 'Reading saved maps'); files = r.files || []; freeBytes = r.freeBytes || 0; problem = ''; }
  catch (e) { files = []; problem = 'Saved maps: ' + errText(e); }
}
const useCatalog = c => { if (c && c.regions && (!catalog || !catalog.built || c.built >= catalog.built)) { catalog = c; try { localStorage.setItem(CKEY, JSON.stringify(c)); } catch (e) {} } };
async function loadCatalog() {
  // 1) the copy built into the app, so the list always shows
  try { useCatalog(await (await fetch('maps/catalog.json')).json()); } catch (e) {}
  // 2) the newest list from GitHub (Pages allows the app to read it)
  try { useCatalog(await (await timeout(fetch('https://albiejacobs4-droid.github.io/Home-Compass/maps/catalog.json', { cache: 'no-store' }), 10000, 'Map list')).json()); } catch (e) {}
  return catalog;
}
const have = id => files.find(f => f.name === id + '.pmtiles');
const regionInfo = id => (catalog && catalog.regions.find(r => r.id === id)) || { id, name: id, bbox: null };
const inBox = (b, p) => b && p && p.lng >= b[0] && p.lng <= b[2] && p.lat >= b[1] && p.lat <= b[3];

// ---------- manage sheet
async function openSheet() {
  if (!native) return HC.toast('Offline maps work in the Android app.');
  if (!allowed()) return HC.upsell('Offline maps come with Pro: download a country before your trip and see the map with no signal.');
  $('settings').hidden = true;
  $('offsheet').hidden = false;
  render();
  await Promise.all([refreshFiles().then(render), loadCatalog().then(render)]);
}
const inAny = (u, p) => p && (u.b ? u.b.some(x => inBox(x, p)) : inBox(u.bbox, p));
let query = '', openGroup = null;
function row(r, label) {
  const f = have(r.id), b = busy[r.id];
  const right = b ? `<button class="ghost small" data-cancel="${esc(r.id)}">Cancel</button>`
    : f ? `<div class="hbtns"><button class="small" data-open="${esc(r.id)}">Open</button><button class="ghost small danger" data-del="${esc(r.id)}">Delete</button></div>`
    : `<button class="ghost small" data-get="${esc(r.id)}">Download</button>`;
  const meta = b ? `Downloading ${b.total ? Math.round(b.got / b.total * 100) + '%' : mb(b.got)}`
    : f ? `Downloaded · ${mb(f.bytes)}` : mb(r.bytes);
  const bar = b && b.total ? `<div class="bar"><i style="width:${(b.got / b.total * 100).toFixed(1)}%"></i></div>` : '';
  return `<li><div><div class="pname">${esc(label || r.name)}</div><div class="pmeta">${meta}</div>${bar}</div>${right}</li>`;
}
const full = r => r.parent ? r.name + ', ' + r.parent : r.name;
function groupRow(name, parts) {
  const open = openGroup === name, got = parts.filter(r => have(r.id)).length;
  const meta = `In ${parts.length} parts, download the ones you need${got ? ` · ${got} downloaded` : ''}`;
  return `<li class="grp" data-grp="${esc(name)}"><div><div class="pname">${esc(name)}</div><div class="pmeta">${meta}</div></div><span class="chev">${open ? '▾' : '▸'}</span></li>`
    + (open ? parts.map(r => row(r)).join('') : '');
}
function render() {
  const list = $('offlist');
  if (!catalog) {
    list.innerHTML = `<li class="mute">${navigator.onLine ? 'Loading the list of maps…' : 'Connect to the internet once to see the maps you can download.'}</li>`;
  } else {
    const all = catalog.regions, html = [];
    const q = query.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const norm = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (q) {
      const hits = all.filter(r => norm(full(r)).includes(q) || (r.cc && r.cc.toLowerCase() === q));
      html.push(hits.length ? hits.slice(0, 60).map(r => row(r, full(r))).join('') : `<li class="mute">No map called "${esc(query)}". Try the country's name in English.</li>`);
    } else {
      const mine = all.filter(r => have(r.id) || busy[r.id]);
      if (mine.length) html.push('<li class="sec">On your phone</li>', ...mine.map(r => row(r, full(r))));
      const where = [HC.me, HC.target && HC.target()].filter(Boolean);
      const near = all.filter(r => !have(r.id) && !busy[r.id] && where.some(p => inAny(r, p)));
      if (near.length) html.push('<li class="sec">Near you</li>', ...near.slice(0, 6).map(r => row(r, full(r))));
      html.push('<li class="sec">All countries</li>');
      const groups = new Map();
      for (const r of all) { const k = r.parent || r.name; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
      for (const [name, rs] of [...groups].sort((x, y) => x[0].localeCompare(y[0]))) html.push(rs[0].parent ? groupRow(name, rs) : row(rs[0]));
    }
    list.innerHTML = html.join('');
  }
  $('offfree').textContent = problem ? 'Problem: ' + problem : freeBytes ? `Free space on your phone: ${mb(freeBytes)}` : '';
  $('offdate').textContent = catalog ? `${catalog.regions.length} maps. Map data from ${catalog.built}. © OpenStreetMap contributors.` : '';
}
$('offq').addEventListener('input', e => { query = e.target.value; render(); });
$('offlist').addEventListener('click', async e => {
  const grp = e.target.closest('[data-grp]');
  if (grp) { openGroup = openGroup === grp.dataset.grp ? null : grp.dataset.grp; render(); return; }
  const g = e.target.closest('[data-get]'), d = e.target.closest('[data-del]'), o = e.target.closest('[data-open]'), c = e.target.closest('[data-cancel]');
  if (g) {
    const r = regionInfo(g.dataset.get);
    if (freeBytes && r.bytes > freeBytes - 200e6) return HC.toast('Not enough free space on your phone for this map.');
    if (!navigator.onLine) return HC.toast('Connect to the internet (Wi-Fi is best) to download maps.');
    if (!OM) return HC.toast('Offline maps need the newest app version.');
    busy[r.id] = { got: 0, total: r.bytes }; render();
    try { await OM.download({ url: BASE + r.file, name: r.id + '.pmtiles' }); HC.toast(`${r.name} map is ready to use offline.`); }
    catch (err) { if (!/cancel/i.test(errText(err))) { problem = 'Download: ' + errText(err); HC.toast('The download stopped: ' + errText(err)); } }
    delete busy[r.id]; await refreshFiles(); render();
  }
  if (c) { OM.cancel({ name: c.dataset.cancel + '.pmtiles' }); }
  if (d) { await OM.remove({ name: d.dataset.del + '.pmtiles' }); await refreshFiles(); render(); }
  if (o) { $('offsheet').hidden = true; openMap(o.dataset.open); }
});
if (OM) OM.addListener('progress', p => {
  const id = p.name.replace('.pmtiles', '');
  if (busy[id]) { busy[id] = { got: p.got, total: p.total > 0 ? p.total : busy[id].total }; render(); }
});
$('off-close').addEventListener('click', () => $('offsheet').hidden = true);
$('offsheet').addEventListener('click', e => { if (e.target === $('offsheet')) $('offsheet').hidden = true; });
$('offbtn').addEventListener('click', openSheet);

// ---------- reading the downloaded file through the app (no internet)
class NativeSource {
  constructor(name) { this.name = name; }
  getKey() { return this.name; }
  async getBytes(offset, length) {
    const r = await OM.read({ name: this.name, offset, length });
    const bin = atob(r.data), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return { data: u.buffer };
  }
}
let protocol = null;
function source(name) {
  if (!protocol) { protocol = new pmtiles.Protocol(); maplibregl.addProtocol('pmtiles', protocol.tile); }
  if (!protocol.get(name)) protocol.add(new pmtiles.PMTiles(new NativeSource(name)));
  return 'pmtiles://' + name;
}

// ---------- offline map screen
let map = null, mapRegion = null, markers = [];
const theme = () => document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
function style(name) {
  const flavor = theme();
  const assets = new URL('vendor/offline/assets/', location.href).href;
  return {
    version: 8,
    glyphs: assets + 'fonts/{fontstack}/{range}.pbf',
    sprite: assets + 'sprites/v4/' + flavor,
    sources: { protomaps: { type: 'vector', url: source(name), attribution: '© OpenStreetMap contributors' } },
    layers: basemaps.layers('protomaps', basemaps.namedFlavor(flavor), { lang: 'en' })
  };
}
function pickRegion(prefer) {
  const ids = files.map(f => f.name.replace('.pmtiles', ''));
  if (prefer && ids.includes(prefer)) return prefer;
  const at = HC.me || HC.target();
  return ids.find(id => inAny(regionInfo(id), at)) || ids[0] || null;
}
// Called by the Map buttons when there's no signal. Returns false if no map is downloaded.
HC.openOfflineMap = (prefer) => {
  if (!native || !files.length || !allowed()) return false;
  openMap(prefer);
  return true;
};
// The map drawing code is large, so it loads only when first needed (from the app itself, not the internet)
let libs = null;
function loadLibs() {
  if (window.maplibregl && window.pmtiles && window.basemaps) return Promise.resolve();
  if (libs) return libs;
  const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'vendor/offline/maplibre-gl.css'; document.head.appendChild(css);
  const js = f => new Promise((ok, bad) => { const s = document.createElement('script'); s.src = 'vendor/offline/' + f; s.onload = ok; s.onerror = bad; document.body.appendChild(s); });
  return libs = Promise.all([js('maplibre-gl.js'), js('pmtiles.js'), js('basemaps.js')]);
}
async function openMap(prefer) {
  const id = pickRegion(prefer);
  if (!id) return HC.toast('Download a map first: Settings, Offline maps.');
  try { await loadLibs(); } catch (e) { libs = null; }
  if (!window.maplibregl) return HC.toast('The offline map could not start on this phone.');
  $('offmap').hidden = false;
  const name = id + '.pmtiles', info = regionInfo(id);
  $('om-region').textContent = full(info);
  const at = HC.me && inAny(info, HC.me) ? HC.me : null;
  const center = at ? [at.lng, at.lat] : info.c ? info.c : info.bbox ? [(info.bbox[0] + info.bbox[2]) / 2, (info.bbox[1] + info.bbox[3]) / 2] : [0, 0];
  if (!map || mapRegion !== id) {
    if (map) map.remove();
    map = new maplibregl.Map({ container: 'om', style: style(name), center, zoom: at ? 13 : 5, maxZoom: 18, attributionControl: { compact: true } });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left');
    mapRegion = id;
    map.on('load', drawOverlays);
    map.on('moveend', () => { const c = map.getCenter(); $('om-addr').textContent = c.lat.toFixed(5) + ', ' + c.lng.toFixed(5); });
  } else { map.resize(); map.jumpTo({ center }); drawOverlays(); }
  if (!at && HC.me) HC.toast("You're outside this map's area.");
}
function dot(cls, title) { const el = document.createElement('div'); el.className = cls; el.title = title; return el; }
function drawOverlays() {
  if (!map || !map.isStyleLoaded()) return;
  markers.forEach(m => m.remove()); markers = [];
  HC.places().forEach(p => markers.push(new maplibregl.Marker({ element: dot('pl-dot', p.name) }).setLngLat([p.lng, p.lat]).addTo(map)));
  const me = HC.me, t = HC.target();
  if (me) markers.push(new maplibregl.Marker({ element: dot('me-dot', 'You') }).setLngLat([me.lng, me.lat]).addTo(map));
  const line = me && t ? HC.greatCircle(me, t).map(([la, ln]) => [ln, la]) : [];
  const data = { type: 'Feature', geometry: { type: 'LineString', coordinates: line }, properties: {} };
  if (map.getSource('route')) map.getSource('route').setData(data);
  else {
    map.addSource('route', { type: 'geojson', data });
    map.addLayer({ id: 'route', type: 'line', source: 'route', paint: { 'line-color': '#ff6b4a', 'line-width': 4, 'line-dasharray': [2, 2] } });
  }
  // the route travelled on the current trip
  const tr = HC.tripRoute && HC.tripRoute();
  const rdata = { type: 'Feature', geometry: { type: 'LineString', coordinates: tr ? tr.pts.map(([la, ln]) => [ln, la]) : [] }, properties: {} };
  if (map.getSource('trip')) map.getSource('trip').setData(rdata);
  else {
    map.addSource('trip', { type: 'geojson', data: rdata });
    map.addLayer({ id: 'trip-casing', type: 'line', source: 'trip', paint: { 'line-color': '#ffffff', 'line-width': 8, 'line-opacity': 0.8 }, layout: { 'line-join': 'round', 'line-cap': 'round' } });
    map.addLayer({ id: 'trip', type: 'line', source: 'trip', paint: { 'line-color': '#2f7cf6', 'line-width': 5 }, layout: { 'line-join': 'round', 'line-cap': 'round' } });
  }
  $('om-info').textContent = me && t ? `${t.name}: ${HC.fmtD(HC.dist(me, t))} ${HC.dirName(HC.bearing(me, t))}` : 'Drag the map to choose a spot';
}
let lastDraw = 0;
HC.onTick.push(() => { if (!$('offmap').hidden && Date.now() - lastDraw > 5000) { lastDraw = Date.now(); drawOverlays(); } });
$('om-exit').addEventListener('click', () => $('offmap').hidden = true);
$('om-me').addEventListener('click', () => { if (HC.me && map) map.easeTo({ center: [HC.me.lng, HC.me.lat], zoom: Math.max(map.getZoom(), 14) }); });
$('om-point').addEventListener('click', () => {
  const c = map.getCenter(); HC.pointTo('Map pin', c.lat, c.lng); $('offmap').hidden = true; scrollTo({ top: 0, behavior: 'smooth' });
});
$('om-save').addEventListener('click', () => {
  const c = map.getCenter(); if (HC.saveSpot('Map pin', c.lat, c.lng)) { HC.toast('Saved Map pin. Tap Edit to rename it.'); drawOverlays(); }
});

refreshFiles();
$('offrow').hidden = !native;
}
