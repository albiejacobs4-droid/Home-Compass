// Weather from MET Norway (api.met.no Locationforecast, free open data, CC BY 4.0), with their MIT-licensed icons.
// Free: weather for the spot you pick on the map, and for each saved place.
// Pro: 24-hour and coming days forecast, the wind marker on the compass, and weather on arrival.
// Follows MET Norway's rules: identifying User-Agent, at most 4 decimals, cache until "Expires", If-Modified-Since.
{
const $ = id => document.getElementById(id), HC = window.HC;
const cap = window.Capacitor, Http = cap && cap.Plugins && cap.Plugins.CapacitorHttp;
const UA = 'HomeCompass/1.0 github.com/albiejacobs4-droid/Home-Compass';
const CKEY = 'homecompass.wx.v1', MAX_CACHE = 40;
const pro = () => HC.isPro && HC.isPro();
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- fetching and caching (about 1 km grid, so nearby spots share one forecast)
let cache = {};
try { cache = JSON.parse(localStorage.getItem(CKEY)) || {}; } catch (e) {}
const keyOf = c => c.lat.toFixed(2) + ',' + c.lng.toFixed(2);
function saveCache() {
  const ks = Object.keys(cache);
  if (ks.length > MAX_CACHE) ks.sort((a, b) => cache[a].fetched - cache[b].fetched).slice(0, ks.length - MAX_CACHE).forEach(k => delete cache[k]);
  try { localStorage.setItem(CKEY, JSON.stringify(cache)); } catch (e) { cache = {}; }
}
const inflight = new Map();
async function request(url, since) {
  if (Http) {
    const headers = { 'User-Agent': UA }; if (since) headers['If-Modified-Since'] = since;
    const r = await Http.get({ url, headers });
    const h = {}; Object.keys(r.headers || {}).forEach(k => h[k.toLowerCase()] = r.headers[k]);
    return { status: r.status, data: r.status === 200 ? (typeof r.data === 'string' ? JSON.parse(r.data) : r.data) : null, expires: h.expires, modified: h['last-modified'] };
  }
  const r = await fetch(url); // browsers identify themselves with Origin/Referer
  return { status: r.status, data: r.ok ? await r.json() : null, expires: r.headers.get('expires'), modified: r.headers.get('last-modified') };
}
// Returns { ts: timeseries, fetched, stale } or throws when nothing is available.
async function forecast(c) {
  const k = keyOf(c), hit = cache[k];
  if (hit && Date.now() < hit.expires) return { ...hit, stale: false };
  if (!navigator.onLine) { if (hit) return { ...hit, stale: true }; throw new Error('offline'); }
  if (inflight.has(k)) return inflight.get(k);
  const [la, ln] = k.split(',');
  const pr = (async () => {
    try {
      const r = await request(`https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${la}&lon=${ln}`, hit && hit.modified);
      const exp = r.expires ? Date.parse(r.expires) : Date.now() + 30 * 60000;
      if (r.status === 304 && hit) { hit.expires = exp; saveCache(); return { ...hit, stale: false }; }
      if (r.status !== 200 || !r.data) throw new Error('status ' + r.status);
      cache[k] = { ts: slim(r.data.properties.timeseries), fetched: Date.now(), expires: exp, modified: r.modified };
      saveCache();
      return { ...cache[k], stale: false };
    } catch (e) { if (hit) return { ...hit, stale: true }; throw e; }
    finally { inflight.delete(k); }
  })();
  inflight.set(k, pr);
  return pr;
}
// Keep only what the app shows
function slim(ts) {
  return ts.map(t => {
    const d = t.data.instant.details, n1 = t.data.next_1_hours, n6 = t.data.next_6_hours, n12 = t.data.next_12_hours;
    return { t: Date.parse(t.time), T: d.air_temperature, ws: d.wind_speed, wd: d.wind_from_direction,
      s1: n1 && n1.summary.symbol_code, r1: n1 && n1.details.precipitation_amount,
      s6: n6 && n6.summary.symbol_code, r6: n6 && n6.details.precipitation_amount, s12: n12 && n12.summary.symbol_code };
  });
}
const nearest = (ts, when) => ts.reduce((a, b) => Math.abs(b.t - when) < Math.abs(a.t - when) ? b : a);

// ---------- words and units
const NAMES = { clearsky: 'Clear sky', fair: 'Fair', partlycloudy: 'Partly cloudy', cloudy: 'Cloudy', fog: 'Fog',
  lightrainshowers: 'Light rain showers', rainshowers: 'Rain showers', heavyrainshowers: 'Heavy rain showers',
  lightrain: 'Light rain', rain: 'Rain', heavyrain: 'Heavy rain', lightsleet: 'Light sleet', sleet: 'Sleet', heavysleet: 'Heavy sleet',
  lightsleetshowers: 'Light sleet showers', sleetshowers: 'Sleet showers', heavysleetshowers: 'Heavy sleet showers',
  lightsnow: 'Light snow', snow: 'Snow', heavysnow: 'Heavy snow', lightsnowshowers: 'Light snow showers', snowshowers: 'Snow showers', heavysnowshowers: 'Heavy snow showers' };
function words(code) {
  if (!code) return '';
  const base = code.split('_')[0], thunder = /andthunder$/.test(base), b = base.replace(/andthunder$/, '');
  return (NAMES[b] || b) + (thunder ? ' and thunder' : '');
}
const icon = code => code ? `vendor/wx/${code}.svg` : '';
const imp = () => HC.units === 'imperial';
const temp = c => c == null ? '–' : imp() ? Math.round(c * 9 / 5 + 32) + '°F' : Math.round(c) + '°C';
const wind = ms => imp() ? Math.round(ms * 2.23694) + ' mph' : Math.round(ms * 3.6) + ' km/h';
const rain = mm => mm == null ? '' : imp() ? (mm / 25.4).toFixed(2) + ' in' : (mm < 10 ? mm.toFixed(1) : Math.round(mm)) + ' mm';
const DIR8 = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const from = d => DIR8[Math.round(d / 45) % 8];
function age(ms) { const m = Math.round((Date.now() - ms) / 60000); return m < 2 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago'; }
function summary(f, when) {
  const n = nearest(f.ts, when || Date.now());
  const code = n.s1 || n.s6 || n.s12;
  const r = n.r1 != null ? `rain ${rain(n.r1)} next hour` : n.r6 != null ? `rain ${rain(n.r6)} next 6 h` : '';
  return { n, code, line1: `${temp(n.T)} ${words(code)}`, line2: [r, `wind ${wind(n.ws)} from ${from(n.wd)}`].filter(Boolean).join(' · ') + (f.stale ? ` · from ${age(f.fetched)}` : '') };
}
const card = (s, more) => `<img src="${icon(s.code)}" alt=""><div><b>${esc(temp(s.n.T))}</b> ${esc(words(s.code))}<div class="wxs">${esc(s.line2)}</div></div>`;
const credit = 'Weather data from MET Norway (CC BY 4.0).';

// ---------- 1 (free): the spot you pick on the map
let pickSeq = 0, pickTimer = null, pickAt = null;
function pickWeather(c) {
  const el = $('pick-wx'), my = ++pickSeq;
  clearTimeout(pickTimer);
  pickTimer = setTimeout(async () => { // wait until the map stops moving
    try {
      const f = await forecast(c); if (my !== pickSeq) return;
      pickAt = { lat: c.lat, lng: c.lng, name: '' };
      el.innerHTML = card(summary(f)); el.hidden = false; el.classList.add('more');
    } catch (e) { if (my === pickSeq) el.hidden = true; }
  }, 900);
}
HC.pickWeather = pickWeather;
$('pick-wx').addEventListener('click', () => {
  if (!pickAt) return;
  const addr = $('pick-addr').textContent;
  openForecast({ ...pickAt, name: addr && addr !== '…' && !/^-?\d/.test(addr) ? addr.split(',')[0] : 'This spot' });
});

// ---------- 3 (free): saved places get an icon and temperature
const placeWx = {};
HC.wxBadge = p => {
  const f = placeWx[keyOf(p)];
  if (!f) { loadPlace(p); return ''; }
  const s = summary(f);
  return ` · <img class="wxi" src="${icon(s.code)}" alt="">${esc(temp(s.n.T))}`;
};
const asking = new Set();
function loadPlace(p) {
  const k = keyOf(p);
  if (asking.has(k)) return;
  asking.add(k);
  forecast(p).then(f => { placeWx[k] = f; if (HC.renderList) HC.renderList(); }).catch(() => {}).finally(() => setTimeout(() => asking.delete(k), 10 * 60000));
}
// Refresh saved places' weather every 30 minutes while the app is open
setInterval(() => { Object.keys(placeWx).forEach(k => delete placeWx[k]); asking.clear(); HC.renderList && HC.renderList(); }, 30 * 60000);

// ---------- 2 (Pro): forecast sheet
async function openForecast(c) {
  if (!pro()) return HC.upsell('The full forecast comes with Pro: the next 24 hours and the coming days for any spot.');
  let f; try { f = await forecast(c); } catch (e) { return HC.toast("You're offline and there's no saved forecast for this spot yet."); }
  $('wx-title').textContent = 'Weather · ' + (c.name || 'This spot');
  $('wx-where').textContent = `${c.lat.toFixed(4)}, ${c.lng.toFixed(4)}`;
  const now = Date.now(), hrs = f.ts.filter(t => t.t >= now - 30 * 60000 && t.s1).slice(0, 24);
  $('wx-hours').innerHTML = hrs.map(t => `<div>${new Date(t.t).getHours()}:00<img src="${icon(t.s1)}" alt="${esc(words(t.s1))}"><b>${esc(temp(t.T))}</b><br><span class="r">${t.r1 ? esc(rain(t.r1)) : ''}</span></div>`).join('') || '<p class="mute">No hourly forecast.</p>';
  const days = new Map();
  f.ts.forEach(t => { const d = new Date(t.t), key = d.toDateString(); if (!days.has(key)) days.set(key, { d, T: [], r: 0, ws: 0, code: null, best: 1e9 }); const x = days.get(key);
    x.T.push(t.T); x.ws = Math.max(x.ws, t.ws); if (t.r1 != null) x.r += t.r1; else if (t.r6 != null && d.getHours() % 6 === 0) x.r += t.r6;
    const dm = Math.abs(d.getHours() - 13), code = t.s1 || t.s6 || t.s12; if (code && dm < x.best) { x.best = dm; x.code = code; } });
  const fmtDay = d => d.toDateString() === new Date().toDateString() ? 'Today' : d.toLocaleDateString('en', { weekday: 'short', day: 'numeric' });
  $('wx-days').innerHTML = [...days.values()].slice(0, 9).map(x => `<li><span>${fmtDay(x.d)}</span><img src="${icon(x.code)}" alt=""><span>${esc(words(x.code))}<br><span class="r">${x.r >= 0.1 ? 'rain ' + esc(rain(x.r)) + ' · ' : ''}wind up to ${esc(wind(x.ws))}</span></span><span>${esc(temp(Math.max(...x.T)))} <span class="r">${esc(temp(Math.min(...x.T)))}</span></span></li>`).join('');
  $('wx-age').textContent = `Updated ${age(f.fetched)}${f.stale ? " (you're offline, so this is the last forecast saved)" : ''}. ${credit}`;
  $('settings').hidden = true; $('wxsheet').hidden = false;
}
HC.openForecast = openForecast;
$('wx-close').addEventListener('click', () => $('wxsheet').hidden = true);
$('wxsheet').addEventListener('click', e => { if (e.target === $('wxsheet')) $('wxsheet').hidden = true; });
// tapping a saved place's weather icon opens its forecast
$('list').addEventListener('click', e => {
  if (!e.target.closest('.wxi')) return;
  const b = e.target.closest('[data-pick]'); if (!b) return;
  const p = b.dataset.pick === 'temp' ? HC.target() : HC.places().find(x => x.id === b.dataset.pick);
  if (p) { e.stopPropagation(); openForecast(p); }
}, true);

// ---------- 4 (Pro): wind marker on the compass, from the weather where you are
let windHere = null, windAt = 0;
HC.roseExtra = () => {
  if (!pro() || !windHere) return '';
  const d = windHere.wd;
  // blue arrow on the rim pointing in the way the wind blows, with an upright "wind" label that turns with it
  return `<g transform="rotate(${d})"><g transform="translate(0,-160)"><path d="M0,22 L-9,0 L-3,0 L-3,-14 L3,-14 L3,0 L9,0 Z" style="fill:#4aa3df;stroke:var(--bg)" stroke-width="2"/></g></g>`
    + `<g transform="rotate(${d}) translate(0,-124)"><text class="cl" data-a="${d}" text-anchor="middle" dominant-baseline="central" font-size="14" font-weight="800" style="fill:#4aa3df;paint-order:stroke;stroke:var(--card);stroke-width:4px">💨 wind</text></g>`;
};
async function updateWind() {
  if (!pro() || !HC.me || Date.now() - windAt < 15 * 60000) return;
  windAt = Date.now();
  try {
    const f = await forecast(HC.me), n = nearest(f.ts, Date.now());
    const soon = f.ts.filter(t => t.t >= Date.now() - 30 * 60000 && t.t < Date.now() + 3 * 3600000).reduce((a, t) => a + (t.r1 || 0), 0);
    windHere = { wd: n.wd, ws: n.ws, T: n.T, rainSoon: soon, at: f.fetched }; HC.drawRose && HC.drawRose();
    $('windline').textContent = `💨 Wind ${wind(n.ws)} blowing from the ${from(n.wd)}: the blue arrow on the dial · ${temp(n.T)}`;
  } catch (e) { windAt = Date.now() - 10 * 60000; }
}
HC.onFix.push(() => updateWind());
// For drive mode: weather where you are, already formatted
HC.wxHere = () => windHere && { temp: temp(windHere.T), wind: `${wind(windHere.ws)} ${from(windHere.wd)}`, rain: windHere.rainSoon >= 0.3 ? rain(windHere.rainSoon) : null };

// ---------- 5 (Pro): weather on arrival, shown on the trip card
let arriveSeq = 0;
async function arrival() {
  const el = $('trip-wx'), tr = HC.tripRoute && HC.tripRoute();
  if (!pro() || !tr || tr.arrived || !HC.me) { el.hidden = true; return; }
  const left = HC.dist(HC.me, tr.target) * 1.3; // roads are longer than the straight line
  const hours = (Date.now() - tr.start) / 3600000, avg = hours > 0.1 && tr.km > 1 ? tr.km / hours : 60;
  const eta = Date.now() + left / Math.max(5, avg) * 3600000, my = ++arriveSeq;
  try {
    const f = await forecast(tr.target); if (my !== arriveSeq) return;
    const s = summary(f, eta), at = new Date(eta);
    el.innerHTML = card(s).replace('<div><b>', `<div><span class="wxs">At ${esc(tr.target.name)} around ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}</span><br><b>`);
    el.hidden = false; el.classList.add('more');
    el.onclick = () => openForecast(tr.target);
  } catch (e) { el.hidden = true; }
}
HC.onTripDraw && HC.onTripDraw.push(() => { if (Date.now() - (arrival.at || 0) > 60000) { arrival.at = Date.now(); arrival(); } });
}
