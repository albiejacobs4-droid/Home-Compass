// Route travelled (Pro): records your GPS track from the moment you tap "Point here",
// and shows it on a map (street or satellite) with the line to where you're going.
// The trip is kept on the phone, so it survives closing the app, until you end it or start a new one.
{
const $ = id => document.getElementById(id), HC = window.HC;
const KEY = 'homecompass.trip.v1', MAX_PTS = 20000;
let trip = null;
try { trip = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(trip)); } catch (e) {} };
const imp = () => HC.units === 'imperial';
const routeColor = '#2f7cf6';

function length(pts) { let d = 0; for (let i = 1; i < pts.length; i++) d += HC.dist({ lat: pts[i - 1][0], lng: pts[i - 1][1] }, { lat: pts[i][0], lng: pts[i][1] }); return d; } // km
function fmtTime(ms) { const m = Math.round(ms / 60000); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0'); }

function startTrip(t) {
  if (!HC.isPro || !HC.isPro()) return;
  trip = { target: { name: t.name, lat: t.lat, lng: t.lng }, start: Date.now(), pts: [], active: true };
  if (HC.me) trip.pts.push([+HC.me.lat.toFixed(6), +HC.me.lng.toFixed(6), Date.now()]);
  save(); $('trip-end').textContent = 'End trip'; show(true);
  HC.toast('Recording your route to ' + t.name + '.');
}
HC.onPointHere = startTrip;

HC.onFix.push((c, ts) => {
  if (!trip || !trip.active) return;
  if (c.accuracy && c.accuracy > 50) return; // too rough to draw
  const p = [+c.latitude.toFixed(6), +c.longitude.toFixed(6), ts || Date.now()], last = trip.pts[trip.pts.length - 1];
  if (last && HC.dist({ lat: last[0], lng: last[1] }, { lat: p[0], lng: p[1] }) * 1000 < Math.max(10, (c.accuracy || 0) / 2)) return;
  trip.pts.push(p);
  if (trip.pts.length > MAX_PTS) trip.pts = trip.pts.filter((_, i) => i % 2 === 0); // keep long trips light
  if (HC.dist({ lat: p[0], lng: p[1] }, trip.target) * 1000 < 30) { trip.active = false; trip.arrived = Date.now(); HC.toast('You have arrived at ' + trip.target.name + '.'); }
  save();
  if (!$('trip').hidden) draw();
});
HC.tripRoute = () => trip ? { pts: trip.pts.map(p => [p[0], p[1]]), target: trip.target } : null;

// ---------- trip card with the map
let tm = null, tmLayer = null, fitted = false, lastDraw = 0, userMoved = false;
function stats() {
  const km = length(trip.pts), end = trip.arrived || (trip.pts.length ? Math.max(Date.now(), trip.pts[trip.pts.length - 1][2]) : Date.now());
  const ms = end - trip.start, avg = ms > 60000 ? km / (ms / 3600000) : 0;
  const left = HC.me ? HC.dist(HC.me, trip.target) : null;
  const sp = imp() ? Math.round(avg * 0.621371) + ' mph' : Math.round(avg) + ' km/h';
  const cells = [[HC.fmtD(km), 'travelled'], [fmtTime(ms), 'time'], [sp, 'average'], [trip.arrived ? 'Arrived' : left != null ? HC.fmtD(left) : '–', trip.arrived ? '' : 'to go']];
  $('trip-stats').innerHTML = cells.map(([v, l]) => `<div><b>${v}</b><span>${l}</span></div>`).join('');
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
  trip = null; localStorage.removeItem(KEY); $('trip').hidden = true; $('trip-end').textContent = 'End trip';
});
$('trip-offline').addEventListener('click', () => HC.openOfflineMap && HC.openOfflineMap());
if (trip && !trip.active) $('trip-end').textContent = 'Close';
HC.onTick.push(() => { if (trip && !$('trip').hidden && Date.now() - lastDraw > 5000) draw(); });
addEventListener('online', draw); addEventListener('offline', draw);
// Pro only: hide an old trip if Pro is gone
setTimeout(() => { if (trip && HC.isPro && HC.isPro()) show(false); }, 500);
}
