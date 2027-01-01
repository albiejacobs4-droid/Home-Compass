// Home Compass Pro: purchase card, place limit, driving mode, speed alert, themes and settings.
{
const A = window.HomeCompassAds, HC = window.HC, $ = id => document.getElementById(id);
const FREE_PLACES = 3;
const store = {
  get: (k, d) => { try { const v = localStorage.getItem('homecompass.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set: (k, v) => { try { localStorage.setItem('homecompass.' + k, JSON.stringify(v)); } catch (e) {} }
};
const testBuild = !window.HC_RELEASE;
const isPro = () => A.adFree || (testBuild && store.get('testpro', false));

// ---------- upsell
function upsell(why) {
  $('up-why').textContent = why;
  $('settings').hidden = true;
  $('upsell').hidden = false;
}
$('up-close').addEventListener('click', () => $('upsell').hidden = true);
$('upsell').addEventListener('click', e => { if (e.target === $('upsell')) $('upsell').hidden = true; });
$('up-buy').addEventListener('click', () => { $('upsell').hidden = true; buy(); });

HC.canAddPlace = () => {
  if (isPro() || HC.placeCount < FREE_PLACES) return true;
  upsell(`The free version keeps up to ${FREE_PLACES} places. Pro lets you save as many as you like.`);
  return false;
};

// ---------- purchase card
const txt = $('pro-txt');
async function buy() {
  if (!A.native) { upsell('Pro is available in the Android app from Google Play.'); return; }
  $('buy').disabled = true; txt.textContent = 'Opening Google Play…';
  try {
    const r = await A.buy();
    txt.textContent = r === 'pending' ? 'Payment is pending. Pro switches on once Google Play confirms it.' : 'Thank you! Pro is switched on.';
  } catch (e) {
    txt.textContent = /cancel/i.test(e.message || '') ? 'Purchase cancelled.' : 'The purchase did not go through: ' + (e.message || 'try again later') + '.';
  }
  $('buy').disabled = false; refresh();
}
$('buy').addEventListener('click', buy);
$('restore').addEventListener('click', async () => {
  txt.textContent = 'Checking with Google Play…';
  txt.textContent = await A.restore() ? 'Restored. Pro is switched on.' : 'No purchase found on this Google account.';
  refresh();
});
A.price().then(p => { if (p) { $('buy').textContent = 'Get Pro · ' + p; $('up-buy').textContent = 'Get Pro · ' + p; } });

// ---------- themes
// Sun height above the horizon (degrees) at a place and time, NOAA approximation
function sunElevation(lat, lng, d = new Date()) {
  const rad = Math.PI / 180, day = (Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5;
  const hr = d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600;
  const g = 2 * Math.PI / 365 * (day - 1 + (hr - 12) / 24);
  const eqt = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const ha = ((hr * 60 + eqt + 4 * lng) / 4 - 180) * rad;
  const cz = Math.sin(lat * rad) * Math.sin(decl) + Math.cos(lat * rad) * Math.cos(decl) * Math.cos(ha);
  return 90 - Math.acos(Math.max(-1, Math.min(1, cz))) / rad;
}
const isDay = () => {
  const m = HC.me;
  if (m) return sunElevation(m.lat, m.lng) > -0.833;
  const h = new Date().getHours(); return h >= 6 && h < 18; // until we know where you are
};
let shown = null;
function applyTheme(choice) {
  if (!isPro()) choice = 'dark';
  const red = isPro() && store.get('red', false);
  const t = red ? 'night' : choice === 'auto' ? (isDay() ? 'light' : 'dark') : choice;
  if (t !== shown) {
    shown = t;
    if (t === 'dark') document.documentElement.removeAttribute('data-theme'); else document.documentElement.dataset.theme = t;
    document.querySelector('meta[name=theme-color]').content = t === 'light' ? '#ffffff' : t === 'night' ? '#000000' : '#0f2a2e';
  }
  const pick = red ? 'night' : choice;
  document.querySelectorAll('[data-theme-pick]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.themePick === pick)));
  $('d-red').setAttribute('aria-pressed', String(red));
}
const themeChoice = () => store.get('theme', 'auto');
$('themes').addEventListener('click', e => {
  const b = e.target.closest('[data-theme-pick]'); if (!b) return;
  const t = b.dataset.themePick;
  if (t !== 'dark' && !isPro()) return upsell('Automatic, light and night red themes come with Pro.');
  if (t === 'night') store.set('red', true); else { store.set('red', false); store.set('theme', t); }
  applyTheme(themeChoice());
});
// Quick red switch on the driving screen
$('d-red').addEventListener('click', () => { store.set('red', !store.get('red', false)); applyTheme(themeChoice()); });
setInterval(() => applyTheme(themeChoice()), 60000); // follow sunrise and sunset
let hadLoc = false;
HC.onTick.push(() => { if (HC.me && !hadLoc) { hadLoc = true; applyTheme(themeChoice()); } });

// ---------- speed alert
let audio = null, over = false, lastBeep = 0;
const toUnit = ms => ms * (HC.units === 'imperial' ? 2.236936 : 3.6);
function beep() {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
    [0, 0.25].forEach(t0 => {
      const o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = 1320; o.connect(g); g.connect(audio.destination);
      const t = audio.currentTime + t0;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.6, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      o.start(t); o.stop(t + 0.2);
    });
  } catch (e) {}
  try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch (e) {}
}
function alertSettings() {
  $('alert-on').checked = store.get('alert', false) && isPro();
  $('alert-limit').value = store.get('alertLimit', 120);
  $('alert-unit').textContent = HC.units === 'imperial' ? 'mph' : 'km/h';
}
$('alert-on').addEventListener('change', e => {
  if (e.target.checked && !isPro()) { e.target.checked = false; return upsell('Speed alerts come with Pro.'); }
  store.set('alert', e.target.checked);
  if (e.target.checked) beep(); // also unlocks sound on Android
});
$('alert-limit').addEventListener('change', e => {
  const v = Math.max(5, Math.min(300, Math.round(+e.target.value || 120)));
  e.target.value = v; store.set('alertLimit', v);
});
function checkAlert() {
  const on = isPro() && store.get('alert', false), v = HC.speed;
  const limit = store.get('alertLimit', 120);
  const now = v != null && toUnit(v) > limit;
  if (!on || v == null) over = false;
  else if (now) { if (!over || Date.now() - lastBeep > 8000) { beep(); lastBeep = Date.now(); } over = true; }
  else if (toUnit(v) < limit - 3) over = false;
  $('drive').classList.toggle('over', over);
  $('d-alert').hidden = !over;
}
setInterval(checkAlert, 1000);

// ---------- driving mode
let wake = null;
const KeepAwake = A.native ? ((window.Capacitor.Plugins && window.Capacitor.Plugins.KeepAwake) || (window.Capacitor.registerPlugin && window.Capacitor.registerPlugin('KeepAwake')) || null) : null;
async function stayAwake(on) {
  try {
    if (KeepAwake) { on ? await KeepAwake.keepAwake() : await KeepAwake.allowSleep(); return; }
    if (on && navigator.wakeLock) wake = await navigator.wakeLock.request('screen');
    else if (wake) { await wake.release(); wake = null; }
  } catch (e) {}
}
function openDrive() {
  if (!isPro()) return upsell('Driving mode comes with Pro: a big speed display, the screen stays on, and the arrow follows the road.');
  $('settings').hidden = true;
  $('drive').hidden = false;
  resetDrive(); HC.start(); HC.setUseGps(true); stayAwake(true); drawDrive();
}
function closeDrive() { $('drive').hidden = true; HC.setUseGps(false); stayAwake(false); }
$('drivebtn').addEventListener('click', openDrive);
$('drivebtn2').addEventListener('click', openDrive);
$('d-exit').addEventListener('click', closeDrive);
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('drive').hidden) stayAwake(true); });
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('drive').hidden) closeDrive(); });
function drawDrive() {
  if ($('drive').hidden) return;
  const v = HC.speed, imp = HC.units === 'imperial';
  $('d-spd').textContent = v == null ? '–' : Math.round(toUnit(v) < 1 ? 0 : toUnit(v));
  $('d-unit').textContent = imp ? 'mph' : 'km/h';
  $('d-src').textContent = HC.gpsActive ? 'Direction from GPS' : 'Direction from compass';
  driveStats();
  const t = HC.target(), me = HC.me;
  if (t && me) {
    const b = HC.bearing(me, t);
    $('d-arrow').style.transform = `rotate(${b - (HC.heading ?? 0)}deg)`;
    $('d-dist').textContent = HC.fmtD(HC.dist(me, t));
    $('d-name').textContent = `${t.name} · ${HC.dirName(b)}`;
  } else { $('d-dist').textContent = '–'; $('d-name').textContent = 'Pick a place to see its direction'; }
}
// ---------- drive mode readings: one row of three, tap one to switch it to the next reading
let terr = null, terrAt = null, terrBusy = false;
function altitude() { // barometer during a trip, otherwise terrain data where you are (online), otherwise GPS
  const me = HC.me, baro = HC.altNow && HC.altNow();
  if (me && navigator.onLine && HC.elevation && !terrBusy && (!terrAt || HC.dist(terrAt, me) > 0.2)) {
    terrBusy = true; const at = { ...me };
    HC.elevation(at).then(a => { terr = a; terrAt = at; }).catch(() => {}).finally(() => { terrBusy = false; });
  }
  if (baro) return { m: baro.m, src: baro.from };
  if (terr != null && terrAt && me && HC.dist(terrAt, me) < 0.5) return { m: terr, src: '' };
  if (HC.gpsAlt != null) return { m: HC.gpsAlt, src: 'GPS' };
  return null;
}
// This drive (since you opened drive mode)
let ds = null;
function resetDrive() { ds = { start: Date.now(), km: 0, top: 0, climb: 0, last: null, altRef: null }; }
HC.onFix.push(c => {
  if (!ds || $('drive').hidden) return;
  const p = { lat: c.latitude, lng: c.longitude };
  if ((c.accuracy || 0) < 50) {
    if (ds.last) { const d = HC.dist(ds.last, p); if (d * 1000 >= Math.max(10, (c.accuracy || 0) / 2)) { ds.km += d; ds.last = p; } } else ds.last = p;
  }
  if (HC.speed != null) ds.top = Math.max(ds.top, HC.speed);
  const a = altitude();
  if (a) { if (ds.altRef == null) ds.altRef = a.m; else if (a.m - ds.altRef > 3) { ds.climb += a.m - ds.altRef; ds.altRef = a.m; } else if (a.m < ds.altRef) ds.altRef = a.m; }
});
const hm = ms => { const m = Math.round(ms / 60000); return m < 60 ? m + ' min' : Math.floor(m / 60) + 'h ' + String(m % 60).padStart(2, '0'); };
const clock = d => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
let battery = null;
if (navigator.getBattery) navigator.getBattery().then(b => { battery = b; }).catch(() => {});
const spd = kmh => HC.units === 'imperial' ? Math.round(kmh * 0.621371) + ' mph' : Math.round(kmh) + ' km/h';
const READINGS = {
  alt: () => { const a = altitude(); return [a ? HC.fmtAlt(a.m) : '–', 'Altitude' + (a && a.src ? ' · ' + (a.src === 'barometer' ? 'Baro' : a.src) : '')]; },
  dist: () => [ds ? HC.fmtD(ds.km) : '–', 'Driven'],
  temp: () => { const w = HC.wxHere && HC.wxHere(); return [w ? w.temp : '–', 'Outside']; },
  time: () => [ds ? hm(Date.now() - ds.start) : '–', 'Driving time'],
  avg: () => { const h = ds ? (Date.now() - ds.start) / 3600000 : 0; return [h > 0.02 ? spd(ds.km / h) : '–', 'Average']; },
  eta: () => {
    const t = HC.target(), me = HC.me; if (!t || !me || !ds) return ['–', 'Arrival (rough)'];
    const h = (Date.now() - ds.start) / 3600000, avg = h > 0.05 && ds.km > 1 ? ds.km / h : (HC.speed || 0) * 3.6;
    if (avg < 5) return ['–', 'Arrival (rough)'];
    return ['≈' + clock(new Date(Date.now() + HC.dist(me, t) * 1.3 / avg * 3600000)), 'Arrival (rough)'];
  },
  wind: () => { const w = HC.wxHere && HC.wxHere(); return [w ? w.wind.replace(/ \S+$/, '') : '–', 'Wind' + (w ? ' · from ' + w.wind.split(' ').pop() : '')]; },
  climb: () => [ds && ds.climb ? HC.fmtAlt(ds.climb) : '–', 'Climbed'],
  top: () => [ds && ds.top ? spd(ds.top * 3.6) : '–', 'Top speed'],
  clock: () => [clock(new Date()), 'Time now'],
  battery: () => [battery ? Math.round(battery.level * 100) + '%' + (battery.charging ? ' ⚡' : '') : '–', 'Battery']
};
const ORDER = Object.keys(READINGS);
let slots = store.get('driveslots', ['alt', 'dist', 'temp']);
if (!Array.isArray(slots) || slots.length !== 3 || slots.some(k => !READINGS[k])) slots = ['alt', 'dist', 'temp'];
function driveStats() {
  document.querySelectorAll('#d-stats [data-slot]').forEach(b => {
    const [v, l] = READINGS[slots[+b.dataset.slot]]();
    const el = b.querySelector('b');
    el.textContent = v; b.querySelector('span').textContent = l;
    // shrink long values so they always fit inside their tile
    let f = 24; el.style.fontSize = f + 'px';
    while (el.scrollWidth > el.clientWidth + 1 && f > 13) el.style.fontSize = (--f) + 'px';
  });
  const w = HC.wxHere && HC.wxHere();
  $('d-rain').hidden = !(w && w.rain);
  if (w && w.rain) $('d-rain').textContent = `🌧 Rain expected within 3 hours · ${w.rain}`;
}
$('d-stats').addEventListener('click', e => {
  const b = e.target.closest('[data-slot]'); if (!b) return;
  const i = +b.dataset.slot;
  let k = ORDER.indexOf(slots[i]);
  do { k = (k + 1) % ORDER.length; } while (slots.includes(ORDER[k]));
  slots[i] = ORDER[k]; store.set('driveslots', slots); driveStats();
});
HC.onTick.push(drawDrive);
setInterval(drawDrive, 1000);

// ---------- mini map (OpenStreetMap)
let mm = null, mmLayer = null, mmTiles = null, tileFails = 0;
function greatCircle(a, b, n = 64) {
  const r = Math.PI / 180, p1 = a.lat * r, l1 = a.lng * r, p2 = b.lat * r, l2 = b.lng * r;
  const d = 2 * Math.asin(Math.sqrt(Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin((l2 - l1) / 2) ** 2));
  if (d < 1e-6) return [[a.lat, a.lng], [b.lat, b.lng]];
  const pts = [];
  let prev = null;
  for (let i = 0; i <= n; i++) {
    const f = i / n, A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d);
    const x = A * Math.cos(p1) * Math.cos(l1) + B * Math.cos(p2) * Math.cos(l2);
    const y = A * Math.cos(p1) * Math.sin(l1) + B * Math.cos(p2) * Math.sin(l2);
    const z = A * Math.sin(p1) + B * Math.sin(p2);
    let lng = Math.atan2(y, x) / r;
    if (prev != null) while (lng - prev > 180) lng -= 360;
    if (prev != null) while (prev - lng > 180) lng += 360;
    prev = lng;
    pts.push([Math.atan2(z, Math.sqrt(x * x + y * y)) / r, lng]);
  }
  return pts;
}
function drawMap() {
  const t = HC.target(), me = HC.me;
  if (!t || $('minimap').hidden) return;
  $('mm-title').textContent = t.name;
  if (!window.L) { $('mm-msg').textContent = 'The map needs an internet connection. The compass still works without it.'; return; }
  if (!mm) {
    mm = L.map('mm', { zoomControl: true, attributionControl: true });
    mmTiles = HC.styleMap(mm);
    mmTiles.on('tileerror', () => { if (++tileFails > 3) $('mm-msg').textContent = navigator.onLine ? 'Some map tiles could not load. Try again in a moment.' : "You're offline, so the map can't load. The compass still works."; });
    mmTiles.on('tileload', () => { tileFails = 0; $('mm-msg').textContent = mmMsg; });
  }
  if (mmLayer) mmLayer.remove();
  mmLayer = L.layerGroup().addTo(mm);
  const icon = cls => L.divIcon({ className: '', html: `<div class="${cls}"></div>`, iconSize: [22, 22], iconAnchor: [11, 11] });
  L.marker([t.lat, t.lng], { icon: icon('pl-dot'), title: t.name }).addTo(mmLayer);
  if (me) {
    L.marker([me.lat, me.lng], { icon: icon('me-dot'), title: 'You' }).addTo(mmLayer);
    const line = L.polyline(greatCircle(me, t), { color: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#ff6b4a', weight: 4, dashArray: '8 8' }).addTo(mmLayer);
    if (!mmFitted) { mm.fitBounds(line.getBounds(), { padding: [30, 30], maxZoom: 16 }); mmFitted = true; }
    mmMsg = `${HC.fmtD(HC.dist(me, t))} in a straight line, ${HC.dirName(HC.bearing(me, t))} of you. The dashed line is the direction the arrow points.`;
  } else {
    if (!mmFitted) mm.setView([t.lat, t.lng], 14);
    mmMsg = 'Tap Start to see yourself on the map too.';
  }
  $('mm-msg').textContent = navigator.onLine ? mmMsg : "You're offline, so the map can't load. The compass still works.";
  setTimeout(() => mm.invalidateSize(), 50);
}
let mmMsg = '', mmFitted = false;
HC.greatCircle = greatCircle; HC.isPro = isPro; HC.upsell = upsell;
HC.openMap = () => {
  if (!isPro()) return upsell('The map view comes with Pro: see where a place is, with a line from you to it.');
  if (!navigator.onLine && HC.openOfflineMap && HC.openOfflineMap()) return; // no signal: use a downloaded map
  $('minimap').hidden = false;
  mmFitted = false;
  drawMap();
  $('minimap').scrollIntoView({ behavior: 'smooth', block: 'center' });
};
$('mm-close').addEventListener('click', () => $('minimap').hidden = true);
addEventListener('online', drawMap);
// Keep the map up to date as you move (at most every 20 s)
let mmLast = 0;
HC.onTick.push(() => { if (!$('minimap').hidden && Date.now() - mmLast > 20000) { mmLast = Date.now(); drawMap(); } });

// ---------- settings sheet
$('setbtn').addEventListener('click', () => { alertSettings(); refresh(); $('settings').hidden = false; });
$('set-close').addEventListener('click', () => $('settings').hidden = true);
$('settings').addEventListener('click', e => { if (e.target === $('settings')) $('settings').hidden = true; });
$('privacy-choices').addEventListener('click', () => A.privacyOptions());
$('testpro').addEventListener('change', e => { store.set('testpro', e.target.checked); refresh(); });

// Hide the banner while any overlay is open, so it never covers buttons
const overlays = ['sheet', 'picker', 'qs', 'settings', 'upsell', 'drive', 'offsheet', 'offmap', 'magsheet', 'calrun', 'wxsheet', 'tripsheet', 'tripview', 'helpsheet'].map($);
new MutationObserver(() => A.cover(overlays.some(o => !o.hidden))).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['hidden'] });

function refresh() {
  const pro = isPro();
  $('procard').hidden = pro && !A.adFree;
  if (A.adFree) {
    $('pro-title').textContent = 'You have Pro'; txt.textContent = 'Thanks for your support!';
    $('procard').querySelector('.perks').hidden = true; $('buy').hidden = true; $('restore').hidden = true;
  }
  document.querySelectorAll('[data-pro]').forEach(t => t.hidden = pro);
  $('privacy-row').hidden = !A.privacyNeeded;
  $('testpro-row').hidden = !testBuild;
  $('testpro').checked = store.get('testpro', false);
  applyTheme(themeChoice());
}
refresh();
A.start(refresh);
}
