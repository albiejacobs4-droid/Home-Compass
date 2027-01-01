// Home Compass: points to your saved places.
{
const KEY = 'homecompass.places.v1', SEL = 'homecompass.sel.v1';
const COLORS = ['#ff6b4a', '#ffd84a', '#6be3c9', '#9db7ff', '#f59ad6', '#c8f07a'];
const QUICK = ['Home', 'Work', 'Family', 'Friend', 'Holiday'];
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());

let places = [], temp = null, sel = null, me = null, heading = null, hasCompass = false;
try { places = JSON.parse(localStorage.getItem(KEY)) || []; sel = localStorage.getItem(SEL) || null; } catch (e) {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(places)); localStorage.setItem(SEL, sel || ''); } catch (e) {} };

// ---------- maths
const rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;
function bearing(a, b) {
  const p1 = rad(a.lat), p2 = rad(b.lat), dl = rad(b.lng - a.lng);
  const y = Math.sin(dl) * Math.cos(p2), x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return (deg(Math.atan2(y, x)) + 360) % 360;
}
function dist(a, b) {
  const dp = rad(b.lat - a.lat), dl = rad(b.lng - a.lng);
  const h = Math.sin(dp / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dl / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}
const UKEY = 'homecompass.units.v1';
let units = 'metric';
try { units = localStorage.getItem(UKEY) || (/^en-(US|LR)|^my/i.test(navigator.language || '') ? 'imperial' : 'metric'); } catch (e) {}
const fmtD = km => {
  if (units === 'imperial') {
    const mi = km / 1.609344;
    return mi < 0.1 ? Math.round(mi * 5280) + ' ft' : mi < 100 ? mi.toFixed(1) + ' mi' : Math.round(mi).toLocaleString() + ' mi';
  }
  return km < 1 ? Math.round(km * 1000) + ' m' : km < 100 ? km.toFixed(1) + ' km' : Math.round(km).toLocaleString() + ' km';
};
const DIRS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
const WORDS = { N: 'north', S: 'south', E: 'east', W: 'west' };
const dirName = b => DIRS[Math.round(b / 22.5) % 16];
const dirWords = b => dirName(b).split('').map(c => WORDS[c]).join('-');

// ---------- reading coordinates and Google Maps links
function parseLoc(t) {
  t = String(t || '').trim(); let m;
  try { t = decodeURIComponent(t); } catch (e) {}
  const ok = (a, b) => { a = +a; b = +b; return Math.abs(a) <= 90 && Math.abs(b) <= 180 ? { lat: a, lng: b } : null; };
  const N = '(-?\\d{1,3}(?:\\.\\d+)?)';
  if (m = t.match(new RegExp('!3d' + N + '!4d' + N))) return ok(m[1], m[2]);
  if (m = t.match(new RegExp('[?&](?:q|query|ll|destination|center|daddr)=' + N + '\\s*,\\s*' + N))) return ok(m[1], m[2]);
  if (m = t.match(new RegExp('@' + N + ',' + N))) return ok(m[1], m[2]);
  if (m = t.match(new RegExp('/(?:place|search|dir)/' + N + '\\s*,\\s*\\+?' + N))) return ok(m[1], m[2]);
  if (m = t.match(new RegExp('^' + N + '°?\\s*[, ]\\s*' + N + '°?$'))) return ok(m[1], m[2]);
  return null;
}
function nameFromLink(t) {
  const m = String(t).match(/\/place\/([^/@?]+)/);
  if (!m) return '';
  try { return decodeURIComponent(m[1].replace(/\+/g, ' ')).split(',')[0]; } catch (e) { return ''; }
}
const isShortLink = t => /(maps\.app\.goo\.gl|goo\.gl\/maps)\/\S+/.test(t);
async function resolveShortLink(t) {
  const url = t.match(/https?:\/\/\S+/)?.[0];
  const http = window.Capacitor?.Plugins?.CapacitorHttp || window.Capacitor?.registerPlugin?.('CapacitorHttp');
  if (!url || !http) return null;
  const r = await http.get({ url, headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) Mobile' } });
  const c = parseLoc(r.url || '') || parseLoc(String(r.data || '').match(/https:\/\/www\.google\.[a-z.]+\/maps\/[^"'\s\\]+/)?.[0] || '');
  return c ? { ...c, name: nameFromLink(r.url || '') } : null;
}

// ---------- address search (Photon, OpenStreetMap data)
function label(f) {
  const p = f.properties || {};
  const street = [p.housenumber, p.street].filter(Boolean).join(' ');
  const title = p.name || street || p.city || p.county || p.state || p.country || 'Place';
  const rest = [p.name && street ? street : '', p.district, p.city, p.state, p.country].filter(x => x && x !== title);
  return { title, sub: [...new Set(rest)].join(', ') };
}
// Search stays in the country you're in. The country comes from your GPS position.
const CKEY = 'homecompass.country.v1';
let country = localStorage.getItem(CKEY), countryAt = null;
function countryName(cc) { try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(cc); } catch (e) { return cc; } }
async function detectCountry(c) {
  if (countryAt && dist(countryAt, c) < 20000) return;
  countryAt = c;
  try {
    const r = await fetch(`https://photon.komoot.io/reverse?lat=${c.lat}&lon=${c.lng}&limit=1`);
    const cc = (await r.json()).features[0]?.properties?.countrycode;
    if (cc) { country = cc.toUpperCase(); localStorage.setItem(CKEY, country); }
  } catch (e) { countryAt = null; }
}
async function search(q, near, everywhere) {
  const cc = everywhere ? null : country;
  let u = `https://photon.komoot.io/api/?limit=${cc ? 25 : 6}&q=` + encodeURIComponent(q);
  const lang = (navigator.language || 'en').slice(0, 2);
  if (['en', 'de', 'fr', 'it'].includes(lang)) u += '&lang=' + lang;
  if (near) u += `&lat=${near.lat.toFixed(3)}&lon=${near.lng.toFixed(3)}`;
  try {
    const r = await fetch(u); if (!r.ok) throw 0;
    let fs = (await r.json()).features;
    if (cc) fs = fs.filter(f => (f.properties?.countrycode || '').toUpperCase() === cc);
    return fs.slice(0, 6).map(f => ({ ...label(f), lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] }));
  } catch (e) {
    const r = await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&q=' + encodeURIComponent(q) + (cc ? '&countrycodes=' + cc.toLowerCase() : ''));
    return (await r.json()).map(f => { const parts = f.display_name.split(', '); return { title: parts[0], sub: parts.slice(1).join(', '), lat: +f.lat, lng: +f.lon }; });
  }
}
// Height above sea level from free open terrain data (AWS Terrain Tiles, Terrarium format, about 30 m detail).
const elevTiles = new Map();
function elevation(c) {
  const z = 12, n = 2 ** z, lat = c.lat * Math.PI / 180;
  const fx = (c.lng + 180) / 360 * n, fy = (1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2 * n;
  const x = Math.floor(fx), y = Math.floor(fy), key = x + '/' + y;
  if (!elevTiles.has(key)) elevTiles.set(key, new Promise((ok, bad) => {
    const img = new Image(); img.crossOrigin = 'anonymous';
    img.onload = () => { const cv = document.createElement('canvas'); cv.width = cv.height = 256; const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0); ok(g); };
    img.onerror = () => { elevTiles.delete(key); bad(new Error('no elevation')); };
    img.src = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
  }));
  return elevTiles.get(key).then(g => {
    const d = g.getImageData(Math.min(255, Math.floor((fx - x) * 256)), Math.min(255, Math.floor((fy - y) * 256)), 1, 1).data;
    return Math.round(d[0] * 256 + d[1] + d[2] / 256 - 32768);
  });
}
const fmtAlt = m => units === 'imperial' ? Math.round(m * 3.28084).toLocaleString() + ' ft' : Math.round(m).toLocaleString() + ' m';
// Fill in the height of saved places that don't have one yet (needs internet once).
const altAsked = new Set();
function fillAltitudes() {
  if (!navigator.onLine) return;
  for (const p of [...places, ...(temp ? [temp] : [])]) {
    if (p.alt != null || altAsked.has(p)) continue;
    altAsked.add(p);
    elevation(p).then(a => { p.alt = a; if (p !== temp) save(); renderList(); }).catch(() => altAsked.delete(p));
  }
}
async function reverse(c) {
  try {
    const r = await fetch(`https://photon.komoot.io/reverse?lat=${c.lat}&lon=${c.lng}&limit=1`);
    const f = (await r.json()).features[0];
    if (f) { const l = label(f); return l.sub ? l.title + ', ' + l.sub : l.title; }
  } catch (e) {}
  return c.lat.toFixed(5) + ', ' + c.lng.toFixed(5);
}

// Search box with suggestions as you type
function attachSearch(input, list, onPick) {
  let timer = null, seq = 0, items = [], everywhere = false, lastQ = '';
  const show = arr => {
    items = arr;
    list.innerHTML = arr.map((x, i) => `<li><button type="button" data-i="${i}"><div class="t">${esc(x.title)}</div>${x.sub ? `<div class="s">${esc(x.sub)}</div>` : ''}</button></li>`).join('');
  };
  input.addEventListener('input', () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (!q) return show([]);
    const c = parseLoc(q);
    if (c) return show([{ title: nameFromLink(q) || 'Pinned spot', sub: c.lat.toFixed(5) + ', ' + c.lng.toFixed(5), ...c }]);
    if (isShortLink(q)) {
      if (!isNative) return show([{ title: 'Short Google link', sub: 'Open it in your browser and paste the long address, or type the address instead', none: true }]);
      const my = ++seq;
      show([{ title: 'Reading Google Maps link…', none: true }]);
      resolveShortLink(q).then(r => { if (my !== seq) return; show(r ? [{ title: r.name || 'Place from Google Maps', sub: r.lat.toFixed(5) + ', ' + r.lng.toFixed(5), ...r }] : [{ title: "Couldn't read that link", sub: 'Try typing the address instead', none: true }]); })
        .catch(() => my === seq && show([{ title: "Couldn't read that link", sub: 'Check your connection', none: true }]));
      return;
    }
    if (q.length < 3) return show([]);
    if (q !== lastQ && !q.startsWith(lastQ)) everywhere = false;
    lastQ = q;
    timer = setTimeout(async () => {
      const my = ++seq;
      try {
        const local = country && !everywhere, r = await search(q, me, !local);
        if (my !== seq) return;
        const out = r.length ? r : [{ title: local ? 'Nothing found in ' + countryName(country) : 'Nothing found', sub: 'Try adding the town or postcode', none: true }];
        if (local) out.push({ title: '🌍 Search all countries', sub: 'Showing places in ' + countryName(country) + ' only', all: true });
        show(out);
      }
      catch (e) { if (my === seq) show([{ title: navigator.onLine ? 'Search is not responding' : "You're offline, so search can't look up addresses", sub: 'Type coordinates like -26.2, 28.04, use your saved places, or Mark this spot', none: true }]); }
    }, 350);
  });
  list.addEventListener('click', e => {
    const b = e.target.closest('[data-i]'); if (!b) return;
    const x = items[+b.dataset.i]; if (x.none) return;
    if (x.all) { everywhere = true; input.dispatchEvent(new Event('input')); return; }
    show([]); onPick(x);
  });
  return { clear: () => { input.value = ''; show([]); } };
}

// ---------- compass drawing
function drawRose() {
  let s = '<circle r="190" style="fill:var(--card);stroke:var(--line)" stroke-width="2"/>';
  for (let i = 0; i < 72; i++) {
    const a = i * 5, big = a % 30 === 0;
    s += `<line x1="0" y1="-${big ? 168 : 178}" x2="0" y2="-188" style="stroke:var(${a === 0 ? '--accent' : '--mute'})" stroke-width="${big ? 3 : 1.2}" transform="rotate(${a})"/>`;
  }
  const letter = (l, a, r, size, fill, w) => `<g transform="rotate(${a}) translate(0,-${r})"><text class="cl" data-a="${a}" text-anchor="middle" dominant-baseline="central" font-size="${size}" font-weight="${w}" style="fill:${fill}">${l}</text></g>`;
  [['N', 0], ['E', 90], ['S', 180], ['W', 270]].forEach(([l, a]) => s += letter(l, a, 142, l === 'N' ? 34 : 28, l === 'N' ? 'var(--accent)' : 'var(--ink)', 800));
  [['NE', 45], ['SE', 135], ['SW', 225], ['NW', 315]].forEach(([l, a]) => s += letter(l, a, 146, 15, 'var(--mute)', 600));
  if (me) [...places, ...(temp ? [temp] : [])].forEach((p, i) => {
    const b = bearing(me, p), c = p === temp ? 'var(--ink)' : COLORS[i % COLORS.length];
    s += p.id === sel
      ? `<g transform="rotate(${b})"><path d="M0,-122 L-24,-60 L-8,-66 L-8,40 L8,40 L8,-66 L24,-60 Z" style="fill:${c};stroke:var(--bg)" stroke-width="3"/></g>`
      : `<g transform="rotate(${b}) translate(0,-112)"><circle r="9" style="fill:${c};stroke:var(--bg)" stroke-width="3"/></g>`;
  });
  if (window.HC && window.HC.roseExtra) s += window.HC.roseExtra(); // e.g. the wind marker (Pro)
  s += '<circle r="10" style="fill:var(--ink)"/>';
  $('rose').innerHTML = s; turn();
}
function turn() {
  const h = heading ?? 0;
  $('rose').style.transform = `rotate(${-h}deg)`;
  document.querySelectorAll('.cl').forEach(t => t.setAttribute('transform', `rotate(${h - (+t.dataset.a)})`));
  readout();
}
function readout() {
  const p = sel === 'temp' ? temp : places.find(x => x.id === sel);
  if (!me) { $('big').textContent = '–'; $('sub').textContent = places.length ? 'Tap Start to find you' : 'Add a place, then tap Start compass'; return; }
  if (!p) { $('big').textContent = heading == null ? '–' : Math.round(heading) + '° ' + dirName(heading); $('sub').textContent = 'Add a place to point to it'; return; }
  const b = bearing(me, p);
  $('big').textContent = fmtD(dist(me, p));
  let t = `${p.name} is ${dirWords(b)} of you (${Math.round(b)}°)`;
  if (heading != null) {
    const r = ((b - heading + 540) % 360) - 180;
    t += Math.abs(r) < 8 ? '. Straight ahead.' : `. Turn ${Math.round(Math.abs(r))}° ${r > 0 ? 'right' : 'left'}.`;
  }
  $('sub').textContent = t;
}

// ---------- list
function renderList() {
  if (!sel || (sel !== 'temp' && !places.some(x => x.id === sel))) sel = places[0]?.id || (temp ? 'temp' : null);
  const tmp = temp ? `<li class="temp ${sel === 'temp' ? 'on' : ''}"><span class="dot" style="background:#fff"></span>
      <button class="pick" data-pick="temp" aria-label="Point to ${esc(temp.name)}"><div class="pname">${esc(temp.name)}</div><div class="pmeta">${me ? `${fmtD(dist(me, temp))} · ${dirName(bearing(me, temp))} ${Math.round(bearing(me, temp))}°` : 'Search result'}${temp.alt != null ? ` · altitude ${fmtAlt(temp.alt)}` : ''}${HC.wxBadge ? HC.wxBadge(temp) : ''}</div></button>
      <div class="hbtns"><button class="ghost small" data-map="temp" aria-label="Show on a map">Map</button><button class="small" data-savetemp>Save</button><button class="ghost small" data-cleartemp aria-label="Remove search result">✕</button></div></li>` : '';
  $('list').innerHTML = tmp + ((places.length || temp) ? places.map((p, i) => {
    const meta = (me ? `${fmtD(dist(me, p))} · ${dirName(bearing(me, p))} ${Math.round(bearing(me, p))}°` : esc(p.addr || `${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}`)) + (p.alt != null ? ` · altitude ${fmtAlt(p.alt)}` : '') + (window.HC && HC.wxBadge ? HC.wxBadge(p) : '');
    return `<li class="${p.id === sel ? 'on' : ''}"><span class="dot" style="background:${COLORS[i % COLORS.length]}"></span>
      <button class="pick" data-pick="${p.id}" aria-label="Point to ${esc(p.name)}"><div class="pname">${esc(p.name)}</div><div class="pmeta">${meta}</div></button>
      <div class="hbtns"><button class="ghost small" data-map="${p.id}" aria-label="Show ${esc(p.name)} on a map">Map</button><button class="ghost small" data-edit="${p.id}" aria-label="Edit ${esc(p.name)}">Edit</button></div></li>`;
  }).join('') : '<li class="empty"><span>No places yet. Tap <b>+ Add place</b> or <b>Add on map</b> to save your Home.</span></li>');
  drawRose();
  fillAltitudes();
}
$('list').addEventListener('click', e => {
  const pk = e.target.closest('[data-pick]'), ed = e.target.closest('[data-edit]');
  if (pk) { sel = pk.dataset.pick; save(); renderList(); }
  if (ed) openSheet(places.find(p => p.id === ed.dataset.edit));
  const mp = e.target.closest('[data-map]');
  if (mp) { sel = mp.dataset.map; save(); renderList(); HC.openMap(); }
  if (e.target.closest('[data-cleartemp]')) { temp = null; if (sel === 'temp') sel = places[0]?.id || null; save(); renderList(); }
  if (e.target.closest('[data-savetemp]') && HC.canAddPlace()) openSheet(null, temp);
});

// ---------- quick search
const quick = attachSearch($('qsq'), $('qssugg'), x => {
  temp = { id: 'temp', name: x.name || x.title, lat: x.lat, lng: x.lng, addr: x.sub ? x.title + ', ' + x.sub : x.title };
  sel = 'temp'; renderList(); closeQuick();
  if (!started) start();
  scrollTo({ top: 0, behavior: 'smooth' });
});
const closeQuick = () => { $('qs').hidden = true; quick.clear(); };
$('qs-map').addEventListener('click', () => openPicker('quick'));
$('qmapbtn').addEventListener('click', () => { if (!navigator.onLine && HC.openOfflineMap && HC.openOfflineMap()) return; openPicker('quick'); });
$('qsbtn').addEventListener('click', () => { $('qs').hidden = false; setTimeout(() => $('qsq').focus(), 50); });
$('qs-close').addEventListener('click', closeQuick);
$('qs').addEventListener('click', e => { if (e.target === $('qs')) closeQuick(); });

// ---------- add / edit sheet
let editing = null, draft = null, fromTemp = false, pickAlt = null;
$('chips').innerHTML = QUICK.map(n => `<button type="button" class="ghost" data-n="${n}" aria-pressed="false">${n}</button>`).join('');
const syncChips = () => $('chips').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.n === $('pname').value.trim())));
$('chips').addEventListener('click', e => { const b = e.target.closest('[data-n]'); if (!b) return; $('pname').value = b.dataset.n; syncChips(); check(); });
$('pname').addEventListener('input', () => { syncChips(); check(); });
const check = () => { $('savebtn').disabled = !draft; };
function setDraft(c, addr) {
  draft = { lat: c.lat, lng: c.lng, addr: addr || '' };
  $('chosen').hidden = false;
  $('chosen-txt').textContent = (addr ? addr + ' · ' : '') + c.lat.toFixed(5) + ', ' + c.lng.toFixed(5);
  $('sheetmsg').textContent = '';
  check();
}
const sheetSearch = attachSearch($('q'), $('sugg'), x => {
  setDraft(x, x.sub ? x.title + ', ' + x.sub : x.title);
  if (!$('pname').value.trim() && x.name) $('pname').value = x.name;
});
function openSheet(p, from, noFocus) {
  editing = p || null;
  const usedHome = places.some(x => x.name === 'Home' && x !== p);
  $('sheet-title').textContent = p ? 'Edit place' : 'Add a place';
  $('pname').value = p ? p.name : (usedHome ? '' : 'Home');
  sheetSearch.clear(); $('sheetmsg').textContent = '';
  draft = null; $('chosen').hidden = true;
  if (p) setDraft(p, p.addr);
  if (from) { setDraft(from, from.addr); $('pname').value = from.name; }
  fromTemp = !!from;
  $('delbtn').hidden = !p;
  syncChips(); check();
  $('sheet').hidden = false;
  if (!noFocus) setTimeout(() => (p ? $('pname') : $('q')).focus(), 50);
}
const closeSheet = () => { $('sheet').hidden = true; editing = null; };
$('addbtn').addEventListener('click', () => { if (HC.canAddPlace()) openSheet(); });
$('sheet-close').addEventListener('click', closeSheet);
$('sheet').addEventListener('click', e => { if (e.target === $('sheet')) closeSheet(); });
$('savebtn').addEventListener('click', () => {
  if (!draft) return;
  const name = $('pname').value.trim() || 'Place';
  if (editing) { if (editing.lat !== draft.lat || editing.lng !== draft.lng) delete editing.alt; Object.assign(editing, { name, ...draft }); }
  else { const p = { id: Date.now().toString(36), name, ...draft }; places.push(p); sel = p.id; if (fromTemp) temp = null; }
  save(); renderList(); closeSheet();
  toast(`Saved ${name}`);
});
$('delbtn').addEventListener('click', () => {
  const p = editing, i = places.indexOf(p);
  places.splice(i, 1);
  const wasSel = sel === p.id;
  if (wasSel) sel = places[0]?.id || null;
  save(); renderList(); closeSheet();
  toast(`Deleted ${p.name}`, () => { places.splice(i, 0, p); if (wasSel) sel = p.id; save(); renderList(); });
});
$('usehere').addEventListener('click', () => {
  $('sheetmsg').textContent = 'Finding you…';
  locateOnce(c => { setDraft(c, ''); reverse(c).then(a => draft && draft.lat === c.lat && setDraft(c, a)); },
    err => $('sheetmsg').textContent = err.code === 1 ? 'Location is off. Allow location for Home Compass in your phone settings.' : 'No GPS fix yet. Move to where you can see the open sky and try again.',
    () => $('sheetmsg').textContent = 'Still finding you… Without mobile signal this can take a few minutes. Stand where you can see the sky.');
});
function locateOnce(ok, bad, slow) {
  if (!navigator.geolocation) return bad({ message: 'not available on this device' });
  if (me && Date.now() - lastFixAt < 15000) return ok(me); // the compass already knows where you are
  // With no mobile signal the phone needs a GPS fix from satellites alone, which can take a few minutes
  const t = setTimeout(() => slow && slow(), 8000);
  navigator.geolocation.getCurrentPosition(p => { clearTimeout(t); me = { lat: p.coords.latitude, lng: p.coords.longitude }; lastFixAt = Date.now(); detectCountry(me); ok(me); },
    e => { clearTimeout(t); bad(e); }, { enableHighAccuracy: true, timeout: 180000, maximumAge: 15000 });
}

// ---------- map styles: street map or satellite, shared by every map in the app
// Satellite photos come from Esri World Imagery. Before going public, add a free ArcGIS Location Platform API key here.
const ESRI_KEY = '';
const MKEY = 'homecompass.mapstyle.v1';
let mapStyle = 'map';
try { mapStyle = localStorage.getItem(MKEY) || 'map'; } catch (e) {}
const esri = svc => ESRI_KEY
  ? `https://ibasemaps-api.arcgis.com/arcgis/rest/services/${svc}/MapServer/tile/{z}/{y}/{x}?token=${ESRI_KEY}`
  : `https://server.arcgisonline.com/ArcGIS/rest/services/${svc}/MapServer/tile/{z}/{y}/{x}`;
const styledMaps = [];
function styleMap(m) {
  const street = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' });
  const sat = L.layerGroup([
    L.tileLayer(esri('World_Imagery'), { maxZoom: 19, maxNativeZoom: 18, attribution: 'Imagery © Esri, Maxar, Earthstar Geographics' }),
    L.tileLayer(esri('Reference/World_Boundaries_and_Places'), { maxZoom: 19, maxNativeZoom: 18 }),
    L.tileLayer(esri('Reference/World_Transportation'), { maxZoom: 19, maxNativeZoom: 18, opacity: 0.8 })
  ]);
  const entry = { m, street, sat, apply() { if (mapStyle === 'sat') { street.remove(); sat.addTo(m); } else { sat.remove(); street.addTo(m); } } };
  styledMaps.push(entry); entry.apply();
  return street; // street layer reports tile errors
}
function setMapStyle(st) {
  mapStyle = st;
  try { localStorage.setItem(MKEY, st); } catch (e) {}
  styledMaps.forEach(e => e.apply());
  document.querySelectorAll('.stylebtn').forEach(b => b.textContent = st === 'sat' ? 'Map' : 'Satellite');
}
document.addEventListener('click', e => { if (e.target.closest('.stylebtn')) setMapStyle(mapStyle === 'sat' ? 'map' : 'sat'); });

// ---------- full screen map picker
let map = null, revTimer = null, revSeq = 0;
let pickMode = 'save';
function openPicker(mode) {
  pickMode = mode === 'quick' ? 'quick' : 'save';
  $('pick-ok').textContent = pickMode === 'quick' ? 'Point here' : 'Use this spot';
  if (!window.L) { $('sheetmsg').textContent = 'The map needs an internet connection.'; return; }
  $('picker').hidden = false; $('toast').hidden = true;
  const start = (pickMode === 'quick' ? null : draft) || me;
  if (!map) {
    map = L.map('map', { zoomControl: false, attributionControl: false }).setView(start ? [start.lat, start.lng] : [20, 10], start ? 17 : 2);
    L.control.attribution({ position: 'topright', prefix: false }).addTo(map); // map credits go at the top, under the search, away from the pin
    styleMap(map);
    map.on('moveend', () => {
      clearTimeout(revTimer);
      $('pick-addr').textContent = '…'; $('pick-alt').textContent = ''; pickAlt = null;
      const c = map.getCenter(), my = ++revSeq;
      $('pick-wx').hidden = true; if (window.HC && HC.pickWeather) HC.pickWeather({ lat: c.lat, lng: c.lng });
      if (navigator.onLine) elevation({ lat: c.lat, lng: c.lng }).then(a => { if (my === revSeq) { pickAlt = a; $('pick-alt').textContent = 'Altitude ' + fmtAlt(a); } }).catch(() => {});
      revTimer = setTimeout(() => reverse({ lat: c.lat, lng: c.lng }).then(a => { if (my === revSeq) $('pick-addr').textContent = a; }), 500);
    });
  } else if (start) map.setView([start.lat, start.lng], 17);
  setTimeout(() => { map.invalidateSize(); map.fire('moveend'); }, 60);
  if (!navigator.onLine) setTimeout(() => $('pick-addr').textContent = "You're offline, so the map can't load. You can still use Mark this spot, or type coordinates in the search.", 700);
  if (!start) locateOnce(c => map.setView([c.lat, c.lng], 17), () => {}); // start the map where you are
}
const mapSearch = attachSearch($('mq'), $('msugg'), x => { map.setView([x.lat, x.lng], 18); $('mq').blur(); });
$('openmap').addEventListener('click', () => openPicker());
// Straight to the map: pick the spot first, then name it
$('addmapbtn').addEventListener('click', () => { if (!HC.canAddPlace()) return; openSheet(null, null, true); openPicker(); });
$('pick-cancel').addEventListener('click', () => { $('picker').hidden = true; mapSearch.clear(); });
$('pick-ok').addEventListener('click', () => {
  const c = map.getCenter(), a = $('pick-addr').textContent, addr = a === '…' ? '' : a;
  if (pickMode === 'quick') {
    // Point to this spot without saving it
    const name = addr && !/^-?\d/.test(addr) ? addr.split(',')[0] : 'Map pin';
    temp = { id: 'temp', name, lat: c.lat, lng: c.lng, addr, ...(pickAlt != null ? { alt: pickAlt } : {}) };
    sel = 'temp'; renderList(); if (!started) start();
    HC.onPointHere(temp);
    $('picker').hidden = true; mapSearch.clear(); closeQuick();
    scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  setDraft({ lat: c.lat, lng: c.lng }, addr);
  $('picker').hidden = true; mapSearch.clear();
});
$('locate').addEventListener('click', () => locateOnce(c => map.setView([c.lat, c.lng], 18), () => {}));
addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (!$('picker').hidden) $('pick-cancel').click(); else if (!$('sheet').hidden) closeSheet(); else if (!$('qs').hidden) closeQuick();
});

// ---------- toast with undo
let toastTimer = null, undoFn = null;
function toast(msg, undo) {
  $('toast-txt').textContent = msg; undoFn = undo || null;
  $('toast-undo').hidden = !undo; $('toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').hidden = true, 5000);
}
$('toast-undo').addEventListener('click', () => { if (undoFn) undoFn(); $('toast').hidden = true; });

// ---------- position readout, works without signal
let lastFixAt = 0, lastCoords = null;
const fmtCoord = (v, pos, neg) => Math.abs(v).toFixed(5) + '° ' + (v >= 0 ? pos : neg);
function showPos(c) {
  lastCoords = c;
  $('pos').textContent = fmtCoord(c.latitude, 'N', 'S') + ', ' + fmtCoord(c.longitude, 'E', 'W');
  const imp = units === 'imperial', bits = [];
  if (c.accuracy) bits.push('±' + (imp ? Math.round(c.accuracy * 3.28084) + ' ft' : Math.round(c.accuracy) + ' m'));
  if (c.altitude != null && !isNaN(c.altitude)) bits.push((imp ? Math.round(c.altitude * 3.28084).toLocaleString() + ' ft' : Math.round(c.altitude).toLocaleString() + ' m') + ' altitude');
  $('posx').textContent = bits.join(' · ') + ' · tap to copy';
}
$('poscopy').addEventListener('click', async () => {
  if (!me) { start(); return; }
  const txt = me.lat.toFixed(6) + ', ' + me.lng.toFixed(6);
  try { await navigator.clipboard.writeText(txt); toast('Copied ' + txt); } catch (e) { toast(txt); }
});
// Mark this spot: save where you are with one tap (no internet needed)
$('markbtn').addEventListener('click', () => {
  if (!HC.canAddPlace()) return;
  toast('Finding you…');
  locateOnce(c => {
    const d = new Date(), name = 'Spot ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    const ga = lastCoords && lastCoords.altitude;
    const p = { id: Date.now().toString(36), name, lat: c.lat, lng: c.lng, addr: '', ...(ga != null && !isNaN(ga) && !navigator.onLine ? { alt: Math.round(ga) } : {}) };
    places.push(p); sel = p.id; save(); renderList();
    toast(`Saved ${name}. Tap Edit to rename it.`);
    if (navigator.onLine) reverse(c).then(a => { if (!/^-?\d/.test(a)) { p.addr = a; save(); } });
    if (!started) start();
  }, e => toast(e.code === 1 ? 'Location is off for Home Compass.' : 'No GPS fix yet. Try where you can see the sky.'),
  () => toast('Still finding you… without signal this can take a few minutes.'));
});
// Offline notice
const net = () => { $('offtag').hidden = navigator.onLine; };
addEventListener('online', net); addEventListener('offline', net); net();

// ---------- speed
let lastFix = null, speedMs = null, speedAt = 0;
function updateSpeed(p) {
  const t = p.timestamp || Date.now(), c = p.coords;
  let v = c.speed;
  // Some phones don't report speed: work it out from the last two positions
  if ((v == null || isNaN(v)) && lastFix && t - lastFix.t >= 1000) {
    const d = dist(lastFix, { lat: c.latitude, lng: c.longitude }) * 1000;
    v = d > (c.accuracy || 0) / 2 ? d / ((t - lastFix.t) / 1000) : 0;
  }
  lastFix = { lat: c.latitude, lng: c.longitude, t };
  if (v == null || isNaN(v)) return;
  speedMs = speedMs == null ? v : speedMs * 0.4 + v * 0.6;
  speedAt = Date.now();
  showSpeed();
}
function showSpeed() {
  const imp = units === 'imperial';
  $('spdu').textContent = imp ? 'mph' : 'km/h';
  if (speedMs == null || Date.now() - speedAt > 15000) { $('spd').textContent = me ? '0' : '–'; return; }
  const v = speedMs * (imp ? 2.236936 : 3.6);
  $('spd').textContent = v < 1 ? '0' : Math.round(v);
}
setInterval(showSpeed, 5000); // drop to 0 if updates stop while standing still
function setUnits(u) {
  units = u;
  try { localStorage.setItem(UKEY, u); } catch (e) {}
  $('u-metric').setAttribute('aria-pressed', String(u === 'metric'));
  $('u-imperial').setAttribute('aria-pressed', String(u === 'imperial'));
  showSpeed(); renderList(); if (lastCoords) showPos(lastCoords);
}
$('u-metric').addEventListener('click', () => setUnits('metric'));
$('u-imperial').addEventListener('click', () => setUnits('imperial'));

// ---------- sensors
const screenAngle = () => (screen.orientation && screen.orientation.angle) || window.orientation || 0;
let smooth = null, nativeCompass = false, useGps = false, gpsActive = false;
// Direction of travel from GPS: the phone's own reading if it gives one, otherwise from the last positions
let anchor = null, course = null, courseAt = 0;
function updateCourse(p) {
  const c = p.coords, pt = { lat: c.latitude, lng: c.longitude };
  if (c.heading != null && !isNaN(c.heading) && c.speed > 2) { course = c.heading; courseAt = Date.now(); anchor = pt; return; }
  if (!anchor) { anchor = pt; return; }
  const d = dist(anchor, pt) * 1000;
  if (d >= Math.max(12, (c.accuracy || 10) * 1.5)) { course = bearing(anchor, pt); courseAt = Date.now(); anchor = pt; }
  else if (d > 200) anchor = pt;
}
function showSource() {
  if (gpsActive) $('status').textContent = 'Moving: direction from GPS. Keep the top of the phone facing the way you drive.';
  else if ($('status').textContent.startsWith('Moving:')) $('status').textContent = '';
}
// The Android app sends readings straight from the phone's compass sensor (true north)
window.__nativeHeading = (h, acc) => {
  if (!nativeCompass) { nativeCompass = true; removeEventListener('deviceorientationabsolute', onAbs, true); }
  setHeading(h, true);
  const warn = acc <= 1 ? 'Compass needs calibrating: wave your phone in a figure of eight. Tap for details.' : '';
  if (!gpsActive && $('status').textContent !== warn) $('status').textContent = warn;
};
function setHeading(h, raw, src) {
  if (gpsActive && src !== 'gps') return;
  if (nativeCompass && !raw) return;
  if (!raw) h = (h + screenAngle() + 360) % 360;
  const k = src === 'gps' ? 0.7 : 0.25; // GPS updates once a second, so follow it more quickly
  if (smooth == null) smooth = h; else { const d = ((h - smooth + 540) % 360) - 180; smooth = (smooth + d * k + 360) % 360; }
  heading = smooth; hasCompass = true; turn();
}
const onAbs = e => { if (e.alpha != null) setHeading(360 - e.alpha); };
const onIOS = e => { if (e.webkitCompassHeading != null) setHeading(e.webkitCompassHeading); };
let started = false;
async function start() {
  if (started) return; started = true;
  $('status').textContent = 'Finding your location…';
  if (navigator.geolocation) {
    navigator.geolocation.watchPosition(p => {
      me = { lat: p.coords.latitude, lng: p.coords.longitude }; lastFixAt = Date.now(); detectCountry(me);
      showPos(p.coords);
      updateSpeed(p);
      HC.onFix.forEach(f => { try { f(p.coords, p.timestamp); } catch (e) {} });
      // While moving, follow the GPS direction of travel: inside a car the phone's compass is thrown off by metal and electronics
      updateCourse(p);
      const fast = useGps ? 2.8 : 4.2, slow = useGps ? 1.9 : 2.5; // 10/15 km/h on, 7/9 km/h off
      const fresh = course != null && Date.now() - courseAt < 8000;
      const was = gpsActive;
      gpsActive = fresh && speedMs != null && (was ? speedMs > slow : speedMs > fast);
      if (gpsActive) setHeading(course, true, 'gps');
      if (gpsActive !== was) { if (!gpsActive) smooth = null; showSource(); }
      if (!hasCompass) $('status').textContent = 'Waiting for compass…'; else if (!nativeCompass && !gpsActive) $('status').textContent = '';
      renderList();
    }, err => {
      if (err.code !== 1) { if (!me) $('status').textContent = 'Looking for GPS… With no mobile signal the first fix can take a few minutes. Stand where you can see the sky.'; return; } // keep trying
      $('status').textContent = 'Location is off. Allow location for Home Compass in your phone settings.'; started = false;
    },
    { enableHighAccuracy: true, maximumAge: 1000, timeout: 120000 });
  } else $('status').textContent = 'This device has no location support.';
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      if (await DeviceOrientationEvent.requestPermission() === 'granted') addEventListener('deviceorientation', onIOS, true);
    } else if ('ondeviceorientationabsolute' in window) addEventListener('deviceorientationabsolute', onAbs, true);
    else addEventListener('deviceorientation', e => { if (e.absolute) onAbs(e); }, true);
  } catch (e) {}
  setTimeout(() => { if (!hasCompass && me) $('status').textContent = 'No compass found on this device, so north is shown at the top.'; }, 4000);
  $('go').hidden = true;
}
$('go').addEventListener('click', start);
// In the installed app, start straight away
if (isNative) start();

if (!isNative && 'serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
// Shared with pro.js
window.HC = {
  get me() { return me; },
  get speed() { return speedMs != null && Date.now() - speedAt < 15000 ? speedMs : (me ? 0 : null); },
  get units() { return units; },
  get heading() { return heading; },
  get gpsActive() { return gpsActive; },
  get placeCount() { return places.length; },
  target: () => sel === 'temp' ? temp : places.find(x => x.id === sel),
  setUseGps: v => { useGps = v; },
  start: () => start(),
  places: () => places,
  pointTo: (name, lat, lng) => { temp = { id: 'temp', name, lat, lng, addr: '' }; sel = 'temp'; renderList(); if (!started) start(); HC.onPointHere(temp); },
  saveSpot: (name, lat, lng) => { if (!HC.canAddPlace()) return false; const p = { id: Date.now().toString(36), name, lat, lng, addr: '' }; places.push(p); sel = p.id; save(); renderList(); return true; },
  toast: (m, u) => toast(m, u),
  canAddPlace: () => true, // replaced by pro.js
  openMap: () => {}, // replaced by pro.js
  drawRose: () => drawRose(), renderList: () => renderList(),
  get gpsAlt() { return lastCoords && lastCoords.altitude != null && !isNaN(lastCoords.altitude) ? lastCoords.altitude : null; },
  elevation, fmtAlt: m => fmtAlt(m),
  fmtD, bearing, dist, dirName, styleMap, onTick: [], onFix: [],
  onPointHere: () => {} // replaced by trip.js: starts recording the route
};
const _turn = turn;
turn = function () { _turn(); HC.onTick.forEach(f => f()); };
setUnits(units);
setMapStyle(mapStyle);
}
