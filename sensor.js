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
window.__nativeMag = (x, y, z, acc, expected) => { last = { x, y, z, acc, expected }; HC.magAcc = acc; render(); };
let hpa = null;
window.__nativePressure = p => { hpa = p; HC.pressure = p; HC.onPressure.forEach(f => f(p)); };
HC.onPressure = HC.onPressure || [];
HC.openSensor = () => show();
function show() { open = true; $('settings').hidden = true; $('magsheet').hidden = false; render(); }
function hide() { open = false; $('magsheet').hidden = true; }
$('magbtn').addEventListener('click', show);
$('calbtn').addEventListener('click', show); // the Calibrate button on the main screen
$('mag-close').addEventListener('click', hide);
$('magsheet').addEventListener('click', e => { if (e.target === $('magsheet')) hide(); });
// Tapping the "needs calibrating" message opens this screen too
const st = $('status');
st.addEventListener('click', () => { if (/calibrat/i.test(st.textContent)) show(); });
new MutationObserver(() => st.classList.toggle('tap', /calibrat/i.test(st.textContent))).observe(st, { childList: true, characterData: true, subtree: true });
}
