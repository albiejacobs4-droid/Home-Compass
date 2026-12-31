// Route travelled (Pro): records your GPS track from the moment you tap "Point here",
// and shows it on a map (street or satellite) with the line to where you're going.
// The trip lasts while the app is running (switching apps or a phone call is fine), and is cleared when you exit the app.
{
const $ = id => document.getElementById(id), HC = window.HC;
const KEY = 'homecompass.trip.v1', MAX_PTS = 20000;
let trip = null;
// sessionStorage lives as long as the app's screen: it is gone once the app is exited or closed
try { localStorage.removeItem(KEY); trip = JSON.parse(sessionStorage.getItem(KEY)); } catch (e) {}
const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify(trip)); } catch (e) {} };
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
  trip = { target: { name: t.name, lat: t.lat, lng: t.lng }, start: Date.now(), pts: [], active: true, base: { t: Date.now() } };
  fillBase();
  // Calibrate at the start of the journey: the compass needs a figure-of-eight if it isn't at 3 of 3
  if (HC.magAcc != null && HC.magAcc < 3 && HC.openSensor) setTimeout(() => HC.openSensor(), 800);
  if (HC.me) trip.pts.push([+HC.me.lat.toFixed(6), +HC.me.lng.toFixed(6), Date.now()]);
  save(); $('trip-end').textContent = 'End trip'; show(true);
  HC.toast('Recording your route to ' + t.name + '.');
}
HC.onPointHere = startTrip;

HC.onFix.push((c, ts) => {
  if (!trip || !trip.active) return;
  if (c.accuracy && c.accuracy > 50) return; // too rough to draw
  if (trip.base && !trip.base.ready) fillBase();
  refreshWeather(false);
  const an = altNow();
  const p = [+c.latitude.toFixed(6), +c.longitude.toFixed(6), ts || Date.now(), an ? Math.round(an.m) : null], last = trip.pts[trip.pts.length - 1];
  if (last && HC.dist({ lat: last[0], lng: last[1] }, { lat: p[0], lng: p[1] }) * 1000 < Math.max(10, (c.accuracy || 0) / 2)) return;
  trip.pts.push(p);
  if (trip.pts.length > MAX_PTS) trip.pts = trip.pts.filter((_, i) => i % 2 === 0); // keep long trips light
  if (HC.dist({ lat: p[0], lng: p[1] }, trip.target) * 1000 < 30) { trip.active = false; trip.arrived = Date.now(); HC.toast('You have arrived at ' + trip.target.name + '.'); }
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
  if (trip.active) { trip.active = false; save(); HC.toast('Trip ended. The route stays here until you close it.'); $('trip-end').textContent = 'Close'; draw(); return; }
  trip = null; sessionStorage.removeItem(KEY); $('trip').hidden = true; $('trip-end').textContent = 'End trip';
});
$('trip-offline').addEventListener('click', () => HC.openOfflineMap && HC.openOfflineMap());
if (trip && !trip.active) $('trip-end').textContent = 'Close';
HC.onTick.push(() => { if (trip && !$('trip').hidden && Date.now() - lastDraw > 5000) draw(); });
addEventListener('online', draw); addEventListener('offline', draw);
// Pro only: hide an old trip if Pro is gone
setTimeout(() => { if (trip && HC.isPro && HC.isPro()) show(false); }, 500);
}
