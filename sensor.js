// Compass sensor screen: the phone's magnetometer details and calibration level (0 to 3), read natively on Android.
{
const $ = id => document.getElementById(id), HC = window.HC;
let info = null, last = null, open = false;
const LEVELS = [
  ['Not calibrated (0 of 3)', 'Hold the phone away from metal and magnets, then slowly turn it over on all three sides, like drawing a figure of eight, until the bars go green.'],
  ['Low (1 of 3)', 'Keep turning the phone slowly on all three sides, like a figure of eight.'],
  ['Medium (2 of 3)', 'Nearly there. A few more slow figure-of-eight turns.'],
  ['High (3 of 3)', 'Fully calibrated. The compass is as accurate as this phone allows.']
];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r1 = x => (Math.round(x * 10) / 10).toFixed(1);
function render() {
  if (!open) return;
  const native = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  if (!last) {
    $('maglevel').textContent = native ? 'Waiting for the sensor…' : 'Available in the Android app';
    $('maghint').textContent = native ? 'If nothing shows, this phone may not have a compass sensor.' : 'A web browser cannot read the compass hardware.';
    $('magbars').dataset.l = 0; $('magdl').innerHTML = ''; return;
  }
  const { x, y, z, acc, expected } = last, total = Math.hypot(x, y, z);
  const lvl = Math.max(0, Math.min(3, acc));
  $('magbars').dataset.l = lvl;
  $('maglevel').textContent = 'Calibration: ' + LEVELS[lvl][0];
  $('maghint').textContent = LEVELS[lvl][1];
  const rows = [];
  rows.push(['Field strength', r1(total) + ' µT']);
  if (expected > 0) rows.push(["Earth's field here", r1(expected) + ' µT']);
  rows.push(['X / Y / Z', `${r1(x)} / ${r1(y)} / ${r1(z)} µT`]);
  if (info) {
    rows.push(['Sensor', info.name], ['Maker', info.vendor], ['Version', info.version]);
    rows.push(['Range', '±' + Math.round(info.range) + ' µT'], ['Resolution', info.resolution.toFixed(3) + ' µT']);
    if (info.rate) rows.push(['Fastest rate', info.rate + ' readings a second']);
    rows.push(['Power use', info.power.toFixed(2) + ' mA'], ['Heading from', info.fusion]);
    rows.push(['Barometer', info.barometer || 'None in this phone']);
    if (hpa) rows.push(['Air pressure', hpa.toFixed(1) + ' hPa']);
  }
  $('magdl').innerHTML = rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
  let note = '';
  if (expected > 0) {
    const off = Math.abs(total - expected) / expected;
    note = off > 0.25 ? `The field is ${Math.round(off * 100)}% different from Earth's field here. Something magnetic nearby (a car, speaker, phone cover magnet or metal table) is upsetting the compass. Move away from it and calibrate again.`
      : 'The field matches Earth\u2019s field here, so nothing magnetic nearby is upsetting the compass.';
  } else note = 'Earth\u2019s field is normally between 25 and 65 µT. A much higher reading means something magnetic is nearby.';
  $('magnote').textContent = note;
}
window.__nativeSensorInfo = i => { info = i; render(); };
window.__nativeMag = (x, y, z, acc, expected) => { last = { x, y, z, acc, expected }; HC.magAcc = acc; render(); runSample(last); };
let hpa = null;
window.__nativePressure = p => { hpa = p; HC.pressure = p; HC.onPressure.forEach(f => f(p)); };
HC.onPressure = HC.onPressure || [];
HC.openSensor = () => startRun();

// ---------- Calibration run (the Calibrate button)
// Android calibrates the compass itself from the readings it gets while the phone is turned in every direction;
// no app can skip that. This run makes it happen and checks it: it guides the movement, tracks how many directions
// the phone has been turned through, waits for Android's level to reach 3 of 3, and then checks the readings
// against a sphere. A well calibrated compass gives readings that sit on a sphere centred on zero, as big as
// Earth's field here. An off-centre sphere means a magnet or metal nearby (a phone cover, a car mount).
let run = null;
const NEED = 14; // directions out of 26 to cover (the rest are hard to reach by hand)
function dirBin(x, y, z) { // 26 directions: the faces, edges and corners of a cube
  const m = Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) || 1, q = v => (v / m > 0.5 ? 1 : v / m < -0.5 ? -1 : 0);
  return q(x) + ',' + q(y) + ',' + q(z);
}
function sphereFit(s) { // least squares: x²+y²+z² = 2ax + 2by + 2cz + d
  const A = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], B = [0, 0, 0, 0];
  for (const [x, y, z] of s) { const r = [2 * x, 2 * y, 2 * z, 1], w = x * x + y * y + z * z; for (let i = 0; i < 4; i++) { B[i] += r[i] * w; for (let j = 0; j < 4; j++) A[i][j] += r[i] * r[j]; } }
  for (let i = 0; i < 4; i++) { // Gaussian elimination
    let p = i; for (let k = i + 1; k < 4; k++) if (Math.abs(A[k][i]) > Math.abs(A[p][i])) p = k;
    [A[i], A[p]] = [A[p], A[i]]; [B[i], B[p]] = [B[p], B[i]];
    if (Math.abs(A[i][i]) < 1e-9) return null;
    for (let k = i + 1; k < 4; k++) { const f = A[k][i] / A[i][i]; for (let j = i; j < 4; j++) A[k][j] -= f * A[i][j]; B[k] -= f * B[i]; }
  }
  const v = [0, 0, 0, 0];
  for (let i = 3; i >= 0; i--) { let t = B[i]; for (let j = i + 1; j < 4; j++) t -= A[i][j] * v[j]; v[i] = t / A[i][i]; }
  const [a, b, c, d] = v, R = Math.sqrt(Math.max(0, d + a * a + b * b + c * c));
  return { off: Math.hypot(a, b, c), R };
}
function startRun() {
  if (run) { clearTimeout(run.timer); clearTimeout(run.check); }
  $('settings').hidden = true; $('magsheet').hidden = true; open = false;
  $('calrun').hidden = false;
  // samples: readings at the current Android level only (Android moves its correction when the level changes)
  run = { bins: new Set(), samples: [], acc: HC.magAcc == null ? 0 : HC.magAcc, done: false, gotData: false, checking: 0 };
  $('cal-res').hidden = true; $('cal-again').hidden = true; $('cal-done').hidden = true; $('cal-fill').style.width = '0';
  $('cal-step').textContent = 'Hold the phone away from metal, then slowly draw a figure of eight in the air, turning the phone over on all sides.';
  const native = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  $('cal-pct').textContent = native ? 'Starting…' : 'Calibration works in the Android app. A web browser cannot read the compass hardware.';
  run.timer = setTimeout(() => finish(true), 75000);
  run.check = setTimeout(() => { if (run && !run.gotData && !run.done && native) $('cal-pct').textContent = 'No readings from the compass sensor yet. This phone may not have one.'; }, 4000);
}
const lvl3 = a => Math.max(0, Math.min(3, a));
function progress() {
  const cover = Math.min(1, run.bins.size / NEED);
  return Math.round(100 * (0.6 * cover + 0.3 * lvl3(run.acc) / 3 + 0.1 * Math.min(1, run.checking / 20)));
}
function runSample(s) {
  if (!run || run.done || $('calrun').hidden) return;
  run.gotData = true; run.expected = s.expected;
  if (s.acc !== run.acc) { run.acc = s.acc; run.samples = []; run.checking = 0; } // Android changed its correction: judge only the new readings
  run.samples.push([s.x, s.y, s.z]); if (run.samples.length > 2000) run.samples.shift();
  run.bins.add(dirBin(s.x, s.y, s.z));
  const ready = run.bins.size >= NEED && s.acc >= 3;
  if (ready) run.checking++; // a few more seconds of turning at 3 of 3, to check the result
  const pct = progress();
  $('cal-fill').style.width = pct + '%';
  $('cal-pct').textContent = pct + '% · Android\u2019s level ' + lvl3(s.acc) + ' of 3'
    + (run.bins.size < NEED ? ' · keep turning the phone other ways' : s.acc < 3 ? ' · a few more slow turns' : ' · checking, keep turning');
  if (ready && run.checking >= 20) finish(false);
}
function finish(timedOut) {
  if (!run || run.done) return;
  run.done = true; clearTimeout(run.timer); clearTimeout(run.check);
  const S = run.samples, exp = run.expected > 0 ? run.expected : null;
  const sBins = new Set(S.map(v => dirBin(...v))).size;
  const fit = S.length >= 15 && sBins >= 8 ? sphereFit(S) : null;
  const mags = S.map(v => Math.hypot(...v)).sort((a, b) => a - b), med = mags.length ? mags[mags.length >> 1] : 0;
  const strengthOff = exp && S.length >= 5 && Math.abs(med - exp) / exp > 0.25;
  const offCentre = fit && fit.off > 0.15 * fit.R;
  let cls, head, text;
  if (!run.gotData) { cls = 'bad'; head = 'No compass readings'; text = 'The compass sensor sent nothing. This phone may not have one, or it only works in the Android app.'; }
  else if (strengthOff) { cls = 'bad'; head = 'Something magnetic nearby'; text = `The field the phone measures is ${Math.round(Math.abs(med - exp) / exp * 100)}% off Earth\u2019s field here, so metal or a magnet nearby is pulling the compass (a car, speakers, a metal table or steel in the building). Move away from it, outside if you can, and calibrate again.`; }
  else if (run.acc >= 3 && fit && !offCentre) { cls = 'good'; head = '✓ Calibrated'; text = 'Android reports 3 of 3 and the readings check out against Earth\u2019s field here. The compass is as accurate as this phone allows.'; }
  else if (run.acc >= 3 && !fit) { cls = 'good'; head = '✓ Calibrated (3 of 3)'; text = 'Android reports the compass fully calibrated. The phone wasn\u2019t turned enough for the app to double-check it, but the arrow will be accurate.'; }
  else if (run.acc >= 3) { cls = 'ok'; head = 'Not quite settled'; text = 'Android says 3 of 3, but the readings are still shifting. Calibrate again, turning the phone slowly on every side.'; }
  else if (run.acc >= 2) { cls = 'ok'; head = 'Nearly calibrated (2 of 3)'; text = 'Good enough for the arrow, but a few degrees out. Calibrate again and turn the phone over on every side.'; }
  else { cls = 'bad'; head = timedOut ? 'Not finished' : 'Not calibrated'; text = 'The phone wasn\u2019t turned through enough directions. Calibrate again: slowly draw a big figure of eight, turning the phone face up, on its side and upside down.'; }
  $('cal-res').className = 'calres ' + cls; $('cal-res').innerHTML = `<b>${head}</b><span class="mute">${text}</span>`;
  $('cal-res').hidden = false; $('cal-again').hidden = false; $('cal-done').hidden = false;
  $('cal-step').textContent = cls === 'good' ? 'All done.' : 'Calibration finished.';
  if (cls === 'good') $('cal-fill').style.width = '100%';
  HC.lastCal = { ok: cls === 'good', at: Date.now() };
}
function closeRun() { if (run) { clearTimeout(run.timer); clearTimeout(run.check); run = null; } $('calrun').hidden = true; }
$('calbtn').addEventListener('click', startRun);
$('magcalbtn').addEventListener('click', startRun);
$('cal-again').addEventListener('click', startRun);
$('cal-done').addEventListener('click', closeRun);
$('cal-close').addEventListener('click', closeRun);
$('calrun').addEventListener('click', e => { if (e.target === $('calrun')) closeRun(); });
function show() { open = true; $('settings').hidden = true; $('magsheet').hidden = false; render(); }
function hide() { open = false; $('magsheet').hidden = true; }
$('magbtn').addEventListener('click', show);
$('mag-close').addEventListener('click', hide);
$('magsheet').addEventListener('click', e => { if (e.target === $('magsheet')) hide(); });
// Tapping the "needs calibrating" message starts a calibration run
const st = $('status');
st.addEventListener('click', () => { if (/calibrat/i.test(st.textContent)) startRun(); });
new MutationObserver(() => st.classList.toggle('tap', /calibrat/i.test(st.textContent))).observe(st, { childList: true, characterData: true, subtree: true });
}
