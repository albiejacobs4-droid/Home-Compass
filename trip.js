// Route travelled (Pro): records your GPS track from the moment you tap "Point here",
// and shows it on a map (street or satellite) with the line to where you're going.
// The trip lasts while the app is running (on Android it keeps recording with the screen off), and is cleared when you exit the app.
// Every finished trip is saved in "My trips": when you end it, start another, or the app is exited or closed by Android.
{
const $ = id => document.getElementById(id), HC = window.HC;
const KEY = 'homecompass.trip.v1', MAX_PTS = 20000;
let trip = null;
// sessionStorage lives as long as the app's screen: it is gone once the app is exited or closed.
// A copy in localStorage (OPEN) lets the next start save a trip that was cut off into My trips.
const OPEN = 'homecompass.trip.open.v1', HIST = 'homecompass.trips.v1', SESS = 'homecompass.session';
function climbOf(pts) { const alts = pts.map(p => p[3]).filter(a => a != null); let c = 0, ref = alts[0]; for (const a of alts) { if (a - ref > 3) { c += a - ref; ref = a; } else if (a < ref) ref = a; } return Math.round(c); }
function history() { try { return JSON.parse(localStorage.getItem(HIST)) || []; } catch (e) { return []; } }
function setHistory(h) {
  for (;;) { try { localStorage.setItem(HIST, JSON.stringify(h)); return; } catch (e) { if (!h.length) return; h.pop(); } } // phone storage full: drop the oldest
}
function archive(t) {
  if (!t || t.saved || !t.pts || t.pts.length < 2) return;
  const km = length(t.pts);
  if (km < 0.05) return; // didn't go anywhere
  let pts = t.pts; const step = Math.ceil(pts.length / 1500); if (step > 1) pts = pts.filter((_, i) => i % step === 0 || i === t.pts.length - 1);
  const end = t.arrived || t.pts[t.pts.length - 1][2] || Date.now();
  const h = history();
  h.unshift({ id: String(t.start), start: t.start, end, target: { name: t.target.name, lat: t.target.lat, lng: t.target.lng }, arrived: !!t.arrived,
    km, climb: climbOf(t.pts), alt0: t.base && t.base.alt != null ? t.base.alt : null, pts: pts.map(p => [p[0], p[1]]) });
  if (h.length > 100) h.length = 100;
  setHistory(h);
  t.saved = true;
}
try {
  if (!sessionStorage.getItem(SESS)) { // a fresh start of the app: save what was left from last time, then start clean
    const left = JSON.parse(localStorage.getItem(OPEN) || 'null');
    if (left) archive(left);
    localStorage.removeItem(OPEN); localStorage.removeItem(KEY);
    sessionStorage.setItem(SESS, '1');
  }
  trip = JSON.parse(sessionStorage.getItem(KEY));
} catch (e) {}
const save = () => { syncWatch(); try { const j = JSON.stringify(trip); sessionStorage.setItem(KEY, j); localStorage.setItem(OPEN, j); } catch (e) {} };
// Android: a small phone service keeps recording with the screen off, and shows the arrow, distance and speed
// in a notification that smart watches show too (DriveService.java). It runs only while a trip is recording.
const DW = (() => { const c = window.Capacitor; return c && c.isNativePlatform && c.isNativePlatform() ? (c.Plugins && c.Plugins.DriveWatch) || null : null; })();
const WKEY = 'homecompass.watch';
let dwSig = null; // null: the first check always starts or stops the service (a restarted app stops a leftover one)
let paused = false; // while the app is hidden the phone service records; the app adds its points back on return
function syncWatch() {
  if (!DW) return;
  const on = trip && trip.active;
  const sig = on ? [trip.start, trip.target.name, trip.target.lat, trip.target.lng, HC.units, localStorage.getItem(WKEY) !== 'off'].join('|') : '';
  if (sig === dwSig) return;
  dwSig = sig;
  if (on) DW.start({ id: String(trip.start), name: trip.target.name, lat: trip.target.lat, lng: trip.target.lng, imperial: HC.units === 'imperial', watch: localStorage.getItem(WKEY) !== 'off' }).catch(() => {});
  else DW.stop().catch(() => {});
}
// Coming back to the app: add the route recorded while the screen was off
async function collect() {
  if (!DW || !trip || !trip.active) return;
  try {
    const last = trip.pts.length ? trip.pts[trip.pts.length - 1][2] : trip.start;
    const r = await DW.take({ since: last });
    for (const q of r.points || []) addPoint([+q[0].toFixed(6), +q[1].toFixed(6), q[2], null], 0);
    if (trip && trip.active && r.arrived) arrive(r.arrived);
    save(); if (!$('trip').hidden) draw();
  } catch (e) {}
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (DW && trip && trip.active) paused = true; return; }
  collect().finally(() => { paused = false; syncWatch(); });
});
setInterval(syncWatch, 5000); // follows the units and the watch switch
if ($('watchrow')) {
  $('watchrow').hidden = !DW;
  $('watch-on').checked = localStorage.getItem(WKEY) !== 'off';
  $('watch-on').addEventListener('change', e => {
    localStorage.setItem(WKEY, e.target.checked ? 'on' : 'off'); syncWatch();
  });
}
HC.tripHistory = history;
HC.deleteTrip = id => setHistory(history().filter(t => t.id !== id));
const imp = () => HC.units === 'imperial';
const routeColor = '#2f7cf6';

function length(pts) { let d = 0; for (let i = 1; i < pts.length; i++) d += HC.dist({ lat: pts[i - 1][0], lng: pts[i - 1][1] }, { lat: pts[i][0], lng: pts[i][1] }); return d; } // km
function fmtTime(ms) { const m = Math.round(ms / 60000); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0'); }

// ---------- starting point: altitude and air pressure, so the barometer can measure height during the trip
const cap = window.Capacitor, Http = cap && cap.Plugins && cap.Plugins.CapacitorHttp;
// Sea-level air pressure from the Norwegian Meteorological Institute (free, open data, CC BY 4.0).
async function weatherPressure(c) {
  const url = `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${c.lat.toFixed(2)}&lon=${c.lng.toFixed(2)}`;
  let j;
  if (Http) { const r = await Http.get({ url, headers: { 'User-Agent': 'HomeCompass/1.0 github.com/albiejacobs4-droid/Home-Compass' } }); j = typeof r.data === 'string' ? JSON.parse(r.data) : r.data; }
  else j = await (await fetch(url)).json();
  const now = Date.now(), ts = j.properties.timeseries;
  const best = ts.reduce((a, b) => Math.abs(Date.parse(b.time) - now) < Math.abs(Date.parse(a.time) - now) ? b : a);
  return best.data.instant.details.air_pressure_at_sea_level;
}
let weatherAt = 0;
async function refreshWeather(first) {
  if (!trip || !trip.base || !navigator.onLine || !HC.me) return;
  if (!first && Date.now() - weatherAt < 15 * 60000) return;
  weatherAt = Date.now();
  try {
    const slp = await weatherPressure(HC.me);
    if (!trip || !trip.base) return;
    if (trip.base.slp0 == null) trip.base.slp0 = slp;
    trip.base.slp = slp; save();
  } catch (e) { weatherAt = Date.now() - 10 * 60000; } // try again in 5 minutes
}
async function fillBase() {
  const b = trip && trip.base;
  if (!b || b.ready || !HC.me) return;
  b.lat = HC.me.lat; b.lng = HC.me.lng;
  if (b.p0 == null && HC.pressure) b.p0 = HC.pressure;
  if (b.alt == null) {
    try { if (navigator.onLine) { b.alt = await HC.elevation(HC.me); b.altFrom = 'terrain data'; } } catch (e) {}
    if (b.alt == null && HC.gpsAlt != null) { b.alt = Math.round(HC.gpsAlt); b.altFrom = 'GPS'; }
  }
  if (b.alt != null && (b.p0 != null || !hasBaro())) b.ready = true;
  save(); refreshWeather(true);
}
const hasBaro = () => HC.pressure != null;
// Height from the barometer: start altitude plus the change in air pressure since the start,
// with the weather's own pressure change (from the forecast) taken out.
function baroAlt(p) {
  const b = trip && trip.base;
  if (!b || b.alt == null || b.p0 == null || p == null) return null;
  const drift = b.slp && b.slp0 ? b.slp / b.slp0 : 1;
  return b.alt + 44330.8 * (1 - Math.pow(p / (b.p0 * drift), 0.190263));
}
function altNow() {
  const a = baroAlt(HC.pressure);
  if (a != null) return { m: a, from: 'barometer' };
  if (HC.gpsAlt != null) return { m: HC.gpsAlt, from: 'GPS' };
  return null;
}
// For other screens (drive mode): the best altitude right now, barometer during a trip, otherwise none
HC.altNow = () => (trip && trip.active ? altNow() : null);
HC.onPressure && HC.onPressure.push(() => { if (trip && trip.base && !trip.base.ready) fillBase(); });

function startTrip(t) {
  if (!HC.isPro || !HC.isPro()) return;
  if (trip) archive(trip); // the previous trip goes into My trips
  trip = { target: { name: t.name, lat: t.lat, lng: t.lng }, start: Date.now(), pts: [], active: true, base: { t: Date.now() } };
  fillBase();
  // Calibrate at the start of the journey: the compass needs a figure-of-eight if it isn't at 3 of 3
  if (HC.magAcc != null && HC.magAcc < 3 && HC.openSensor) setTimeout(() => HC.openSensor(), 800);
  if (HC.me) trip.pts.push([+HC.me.lat.toFixed(6), +HC.me.lng.toFixed(6), Date.now()]);
  save(); $('trip-end').textContent = 'End trip'; show(true);
  HC.toast('Recording your route to ' + t.name + '.');
}
HC.onPointHere = startTrip;

function arrive(when) { trip.active = false; trip.arrived = when || Date.now(); archive(trip); HC.toast('You have arrived at ' + trip.target.name + '.'); }
function addPoint(p, acc) {
  if (!trip || !trip.active) return false;
  const last = trip.pts[trip.pts.length - 1];
  if (last && p[2] <= last[2]) return false;
  if (last && HC.dist({ lat: last[0], lng: last[1] }, { lat: p[0], lng: p[1] }) * 1000 < Math.max(10, (acc || 0) / 2)) return false;
  trip.pts.push(p);
  if (trip.pts.length > MAX_PTS) trip.pts = trip.pts.filter((_, i) => i % 2 === 0); // keep long trips light
  if (HC.dist({ lat: p[0], lng: p[1] }, trip.target) * 1000 < 30) arrive(p[2]);
  return true;
}
HC.onFix.push((c, ts) => {
  if (!trip || !trip.active || paused) return;
  if (c.accuracy && c.accuracy > 50) return; // too rough to draw
  if (trip.base && !trip.base.ready) fillBase();
  refreshWeather(false);
  const an = altNow();
  if (!addPoint([+c.latitude.toFixed(6), +c.longitude.toFixed(6), ts || Date.now(), an ? Math.round(an.m) : null], c.accuracy)) return;
  save();
  if (!$('trip').hidden) draw();
});
HC.tripRoute = () => trip ? { pts: trip.pts.map(p => [p[0], p[1]]), target: trip.target, active: trip.active, arrived: trip.arrived, start: trip.start, km: length(trip.pts) } : null;
HC.onTripDraw = [];

// ---------- trip card with the map
let tm = null, tmLayer = null, fitted = false, lastDraw = 0, userMoved = false;
function stats() {
  const km = length(trip.pts), end = trip.arrived || (trip.pts.length ? Math.max(Date.now(), trip.pts[trip.pts.length - 1][2]) : Date.now());
  const ms = end - trip.start, avg = ms > 60000 ? km / (ms / 3600000) : 0;
  const left = HC.me ? HC.dist(HC.me, trip.target) : null;
  const sp = imp() ? Math.round(avg * 0.621371) + ' mph' : Math.round(avg) + ' km/h';
  const cells = [[HC.fmtD(km), 'travelled'], [fmtTime(ms), 'time'], [sp, 'average'], [trip.arrived ? 'Arrived' : left != null ? HC.fmtD(left) : '–', trip.arrived ? '' : 'to go']];
  const an = trip.active ? altNow() : null, b = trip.base || {};
  const alts = trip.pts.map(p => p[3]).filter(a => a != null);
  let climb = 0, ref = alts[0]; for (const a of alts) { if (a - ref > 3) { climb += a - ref; ref = a; } else if (a < ref) ref = a; } // ignore small wobbles
  const fa = m => m == null ? '–' : HC.fmtAlt(m);
  cells.push([fa(an ? an.m : alts[alts.length - 1]), 'altitude' + (an ? ' (' + an.from + ')' : '')], [fa(b.alt), 'at start'], [fa(alts.length > 1 ? climb : null), 'climbed'],
    [b.p0 ? b.p0.toFixed(0) + ' hPa' : '–', b.p0 ? 'start pressure' : 'no barometer']);
  $('trip-stats').innerHTML = cells.map(([v, l]) => `<div><b>${v}</b><span>${l}</span></div>`).join('');
  const notes = [];
  if (b.p0) notes.push(b.slp0 ? `Barometer set at the start (${b.alt != null ? HC.fmtAlt(b.alt) + ' from ' + b.altFrom : 'altitude pending'}), corrected for weather pressure changes from met.no.` : 'Barometer set at the start. Weather correction needs internet, so long trips may drift a little.');
  $('trip-baro').textContent = notes.join(' ');
  HC.onTripDraw.forEach(f => { try { f(); } catch (e) {} });
}
function draw() {
  if (!trip || $('trip').hidden) return;
  lastDraw = Date.now();
  $('trip-title').textContent = 'Trip to ' + trip.target.name + (trip.active ? ' · recording' : '');
  stats();
  const off = !navigator.onLine;
  $('trip-offrow').style.display = off && HC.openOfflineMap ? '' : 'none';
  if (!window.L) { $('trip-msg').textContent = 'The map needs an internet connection. Your route is still being recorded.'; return; }
  if (!tm) {
    tm = L.map('tripmap', { zoomControl: true, attributionControl: true }); HC.styleMap(tm);
    tm.on('dragstart', () => { userMoved = true; }); // stop following once you move the map yourself
    tm.getContainer().addEventListener('touchstart', e => { if (e.touches.length > 1) userMoved = true; }, { passive: true });
  }
  if (tmLayer) tmLayer.remove();
  tmLayer = L.layerGroup().addTo(tm);
  const icon = cls => L.divIcon({ className: '', html: `<div class="${cls}"></div>`, iconSize: [22, 22], iconAnchor: [11, 11] });
  const pts = trip.pts.map(p => [p[0], p[1]]), me = HC.me, t = trip.target;
  L.marker([t.lat, t.lng], { icon: icon('pl-dot'), title: t.name }).addTo(tmLayer);
  if (pts.length) L.marker(pts[0], { icon: L.divIcon({ className: '', html: '<div class="start-dot"></div>', iconSize: [16, 16], iconAnchor: [8, 8] }), title: 'Start' }).addTo(tmLayer);
  let route = null;
  if (pts.length > 1) {
    L.polyline(pts, { color: '#fff', weight: 8, opacity: 0.8 }).addTo(tmLayer);
    route = L.polyline(pts, { color: routeColor, weight: 5 }).addTo(tmLayer);
  }
  if (me) {
    L.marker([me.lat, me.lng], { icon: icon('me-dot'), title: 'You' }).addTo(tmLayer);
    if (!trip.arrived) L.polyline(HC.greatCircle(me, t), { color: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#ff6b4a', weight: 3, dashArray: '8 8' }).addTo(tmLayer);
  }
  if (!fitted || !userMoved) {
    const b = L.latLngBounds([[t.lat, t.lng], ...pts, ...(me ? [[me.lat, me.lng]] : [])]);
    tm.fitBounds(b, { padding: [30, 30], maxZoom: 16 }); fitted = true;
  }
  $('trip-msg').textContent = off ? "You're offline, so the map can't load here. Your route is still being recorded, and it shows on your downloaded offline map."
    : pts.length < 2 ? (trip.active ? 'The blue line will show the route you travel. Keep the app open while you go.' : '')
    : 'Blue: the route you travelled. Dashed: straight line to ' + t.name + '.' + (trip.active ? ' Keep the app open to keep recording.' : '');
  setTimeout(() => tm.invalidateSize(), 50);
}
function show(scroll) {
  if (!trip) { $('trip').hidden = true; return; }
  $('trip').hidden = false; fitted = false; userMoved = false; draw();
  if (scroll) setTimeout(() => $('trip').scrollIntoView({ behavior: 'smooth', block: 'center' }), 300);
}
$('trip-end').addEventListener('click', () => {
  if (!trip) return;
  if (trip.active) { trip.active = false; archive(trip); save(); HC.toast('Trip ended and saved in My trips.'); $('trip-end').textContent = 'Close'; draw(); return; }
  archive(trip); trip = null; sessionStorage.removeItem(KEY); localStorage.removeItem(OPEN); $('trip').hidden = true; $('trip-end').textContent = 'End trip';
});
$('trip-offline').addEventListener('click', () => HC.openOfflineMap && HC.openOfflineMap());
if (trip && !trip.active) $('trip-end').textContent = 'Close';
HC.onTick.push(() => { if (trip && !$('trip').hidden && Date.now() - lastDraw > 5000) draw(); });
addEventListener('online', draw); addEventListener('offline', draw);
// Pro only: hide an old trip if Pro is gone
setTimeout(() => { if (trip && HC.isPro && HC.isPro()) show(false); }, 500);

// ---------- My trips (Pro)
const when = ms => new Date(ms).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) + ', ' + new Date(ms).toTimeString().slice(0, 5);
const esc = x => String(x).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function renderTrips() {
  const h = history();
  $('tripslist').innerHTML = h.length ? h.map(t => `<li><button class="pick" data-trip="${esc(t.id)}"><div class="pname">${esc(t.target.name)}</div><div class="pmeta">${esc(when(t.start))} · ${esc(HC.fmtD(t.km))} · ${esc(fmtTime(t.end - t.start))}</div></button><button class="ghost small" data-deltrip="${esc(t.id)}" aria-label="Delete trip">✕</button></li>`).join('')
    : '<li class="mute">No trips yet. Tap a spot on the map and then Point here to start one.</li>';
}
$('tripsbtn').addEventListener('click', () => {
  if (!HC.isPro || !HC.isPro()) return HC.upsell('My trips comes with Pro: every trip you make is saved, so you can see its route again on the map.');
  renderTrips(); $('settings').hidden = true; $('tripsheet').hidden = false;
});
$('trips-close').addEventListener('click', () => $('tripsheet').hidden = true);
$('tripsheet').addEventListener('click', e => { if (e.target === $('tripsheet')) $('tripsheet').hidden = true; });
$('tripslist').addEventListener('click', e => {
  const d = e.target.closest('[data-deltrip]'), o = e.target.closest('[data-trip]');
  if (d) { const gone = history().find(t => t.id === d.dataset.deltrip); HC.deleteTrip(d.dataset.deltrip); renderTrips();
    HC.toast('Trip deleted', () => { const h = history(); h.push(gone); h.sort((a, b) => b.start - a.start); setHistory(h); renderTrips(); }); return; }
  if (o) viewTrip(o.dataset.trip);
});
let tv = null, tvLayer = null, tvId = null;
function viewTrip(id) {
  const t = history().find(x => x.id === id); if (!t) return;
  tvId = id;
  $('tv-title').textContent = 'Trip to ' + t.target.name;
  $('tv-date').textContent = when(t.start) + (t.arrived ? ' · arrived' : '');
  const ms = t.end - t.start, avg = ms > 60000 ? t.km / (ms / 3600000) : 0;
  const sp = imp() ? Math.round(avg * 0.621371) + ' mph' : Math.round(avg) + ' km/h';
  $('tv-stats').innerHTML = [[HC.fmtD(t.km), 'Distance'], [fmtTime(ms), 'Time'], [sp, 'Average'], [t.climb ? HC.fmtAlt(t.climb) : '–', 'Climbed']]
    .map(([v, l]) => `<div><b>${esc(v)}</b><span>${l}</span></div>`).join('');
  $('tripsheet').hidden = true; $('tripview').hidden = false;
  if (!window.L) return;
  if (!tv) { tv = L.map('tvmap', { zoomControl: false, attributionControl: true }); HC.styleMap(tv); }
  if (tvLayer) tvLayer.remove();
  tvLayer = L.layerGroup().addTo(tv);
  const pts = t.pts;
  L.polyline(pts, { color: '#fff', weight: 8, opacity: 0.8 }).addTo(tvLayer);
  const line = L.polyline(pts, { color: routeColor, weight: 5 }).addTo(tvLayer);
  L.marker(pts[0], { icon: L.divIcon({ className: '', html: '<div class="start-dot"></div>', iconSize: [16, 16], iconAnchor: [8, 8] }), title: 'Start' }).addTo(tvLayer);
  L.marker([t.target.lat, t.target.lng], { icon: L.divIcon({ className: '', html: '<div class="pl-dot"></div>', iconSize: [22, 22], iconAnchor: [11, 11] }), title: t.target.name }).addTo(tvLayer);
  setTimeout(() => { tv.invalidateSize(); tv.fitBounds(line.getBounds().extend([t.target.lat, t.target.lng]), { padding: [60, 60], maxZoom: 16 }); }, 60);
}
$('tv-close').addEventListener('click', () => { $('tripview').hidden = true; renderTrips(); $('tripsheet').hidden = false; });
$('tv-del').addEventListener('click', () => { if (tvId) HC.deleteTrip(tvId); $('tripview').hidden = true; renderTrips(); $('tripsheet').hidden = false; HC.toast('Trip deleted'); });
}
