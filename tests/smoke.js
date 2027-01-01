// Smoke tests for Home Compass, run by .github/workflows/test.yml on every branch and pull request.
// Usage: node tests/smoke.js   (set CHROME_PATH to use an installed Chrome instead of Playwright's)
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, r) => {
  let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]));
  if (f.endsWith('/')) f += 'index.html';
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
});
const results = [];
async function test(name, fn) {
  try { await fn(); results.push(['ok', name]); console.log('ok   ', name); }
  catch (e) { results.push(['FAIL', name]); console.log('FAIL ', name, '\n     ', e.message.split('\n')[0]); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const now = Date.now(), weather = { properties: { timeseries: Array.from({ length: 30 }, (_, i) => ({ time: new Date(Math.floor(now / 3600e3) * 3600e3 + i * 3600e3).toISOString(),
  data: { instant: { details: { air_temperature: 21, wind_speed: 6, wind_from_direction: 200, air_pressure_at_sea_level: 1015 } }, next_1_hours: { summary: { symbol_code: 'rain' }, details: { precipitation_amount: 1.2 } } } })) } };
const F = (n, cc) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [28, -26] }, properties: { name: n, countrycode: cc, country: cc } });

(async () => {
  await new Promise(ok => server.listen(0, ok));
  const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  // A fresh "phone": Pro on, metric, a saved Home, no real internet
  async function phone({ native = false, pro = true, places = [{ id: 'a', name: 'Home', lat: -33.93, lng: 18.42 }] } = {}) {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, geolocation: { latitude: -33.80, longitude: 18.90, accuracy: 6 }, permissions: ['geolocation'] });
    await ctx.route(/met\.no/, r => r.fulfill({ json: weather }));
    await ctx.route(/photon.*reverse/, r => r.fulfill({ json: { features: [F('x', 'ZA')] } }));
    await ctx.route(/photon.*api/, r => r.fulfill({ json: { features: [F('Pretoria Street, London', 'GB'), F('Pretoria', 'ZA')] } }));
    await ctx.route(/arcgisonline|openstreetmap\.org|amazonaws|nominatim|github\.io/, r => r.fulfill({ status: 404, body: '' }));
    await ctx.addInitScript(([native, pro, places]) => {
      localStorage.setItem('homecompass.units.v1', 'metric');
      if (pro) localStorage.setItem('homecompass.testpro', 'true');
      if (places && !localStorage.getItem('homecompass.places.v1')) localStorage.setItem('homecompass.places.v1', JSON.stringify(places));
      if (native) {
        const plugins = { OfflineMaps: { list: async () => ({ files: [], freeBytes: 5e9 }), addListener() {}, read: async () => ({ data: '' }) },
          NativePurchases: { getPurchases: async () => ({ purchases: [] }), getProduct: async () => { throw 0; } }, KeepAwake: { keepAwake: async () => {}, allowSleep: async () => {} },
          DriveWatch: { calls: [], pending: [], start: async o => { plugins.DriveWatch.calls.push(['start', o]); }, stop: async () => { plugins.DriveWatch.calls.push(['stop']); },
            take: async () => { const pts = plugins.DriveWatch.pending; plugins.DriveWatch.pending = []; return { points: pts, running: true, arrived: 0 }; } } };
        window.Capacitor = { isNativePlatform: () => true, Plugins: plugins };
      }
    }, [native, pro, places]);
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    return { ctx, page, errors, open: async () => { await page.goto(base); await page.waitForTimeout(1200); } };
  }

  await test('all JavaScript files parse', async () => {
    for (const f of fs.readdirSync(ROOT).filter(f => f.endsWith('.js'))) new Function(fs.readFileSync(path.join(ROOT, f), 'utf8'));
  });
  await test('every web file is in the build and the offline cache', async () => {
    const build = fs.readFileSync(path.join(ROOT, 'scripts/build-www.js'), 'utf8'), sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    for (const [, src] of html.matchAll(/<script src="([a-z]+\.js)"/g)) { assert(build.includes(`'${src}'`), src + ' missing from build-www.js'); assert(sw.includes(`'${src}'`), src + ' missing from sw.js'); }
  });
  await test('app opens without errors (web)', async () => {
    const p = await phone(); await p.open();
    assert(await p.page.isVisible('#rose'), 'compass not shown'); assert(!p.errors.length, p.errors.join('; ')); await p.ctx.close();
  });
  await test('app opens without errors (Android)', async () => {
    const p = await phone({ native: true }); await p.open(); assert(!p.errors.length, p.errors.join('; ')); await p.ctx.close();
  });
  await test('help lists free and Pro features', async () => {
    const p = await phone(); await p.open(); await p.page.click('#helpbtn');
    const t = await p.page.textContent('#helpbody');
    for (const w of ['Free', 'Pro', 'Drive mode', 'Offline maps', 'My trips', 'Weather', 'smart watch', 'Calibrate']) assert(t.includes(w), 'help is missing ' + w);
    assert(!p.errors.length, p.errors.join('; ')); await p.ctx.close();
  });
  await test('search shows your own country first', async () => {
    const p = await phone(); await p.open(); await p.page.evaluate(() => HC.start()); await p.page.waitForTimeout(1500);
    await p.page.click('#qsbtn'); await p.page.fill('#qsq', 'Pretoria'); await p.page.waitForTimeout(1000);
    const items = await p.page.$$eval('li .t', els => els.filter(e => e.offsetParent).map(e => e.textContent));
    assert(items.includes('Pretoria') && !items.includes('Pretoria Street, London'), 'got ' + items.join(', '));
    assert(items.some(t => /all countries/.test(t)), 'no "Search all countries"'); await p.ctx.close();
  });
  await test('back button closes screens, then asks to exit', async () => {
    const p = await phone(); await p.open();
    await p.page.click('#setbtn'); await p.page.click('#magbtn');
    assert(await p.page.evaluate(() => __back()) === 'done', 'sensor screen not closed');
    assert(await p.page.isVisible('#settings'), 'did not return to Settings');
    assert(await p.page.evaluate(() => __back()) === 'done', 'settings not closed');
    assert(await p.page.evaluate(() => __back()) === 'exit', 'main screen should ask to exit'); await p.ctx.close();
  });
  await test('offline maps list shows (Android)', async () => {
    const p = await phone({ native: true }); await p.open(); await p.page.click('#setbtn'); await p.page.click('#offbtn'); await p.page.waitForTimeout(800);
    const t = await p.page.textContent('#offlist'); assert(/South Africa/.test(t) && /Germany/.test(t), 'list: ' + t.slice(0, 80)); await p.ctx.close();
  });
  await test('trip records, and is saved to My trips after the app closes', async () => {
    const p = await phone(); await p.open();
    await p.page.evaluate(() => HC.pointTo('Paarl', -33.73, 18.96)); await p.page.waitForTimeout(800);
    for (let i = 1; i <= 4; i++) { await p.ctx.setGeolocation({ latitude: -33.80 + i * 0.008, longitude: 18.90 + i * 0.006, accuracy: 6 }); await p.page.waitForTimeout(1100); }
    assert(await p.page.evaluate(() => HC.tripRoute().pts.length) >= 3, 'route not recorded');
    await p.page.close();
    const page = await p.ctx.newPage(); await page.goto(base); await page.waitForTimeout(1200);
    assert(!(await page.isVisible('#trip')), 'trip should be cleared on a fresh start');
    const h = await page.evaluate(() => HC.tripHistory()); assert(h.length === 1 && h[0].target.name === 'Paarl', 'history: ' + JSON.stringify(h).slice(0, 80));
    await p.ctx.close();
  });
  await test('trip on Android: watch card starts, screen-off route is added, and it stops at the end', async () => {
    const p = await phone({ native: true }); await p.open();
    await p.page.evaluate(() => HC.pointTo('Paarl', -33.73, 18.96)); await p.page.waitForTimeout(800);
    const calls = () => p.page.evaluate(() => Capacitor.Plugins.DriveWatch.calls);
    let c = await calls(); assert(c.some(x => x[0] === 'start' && x[1].name === 'Paarl' && x[1].watch === true), 'not started: ' + JSON.stringify(c));
    const n0 = await p.page.evaluate(() => HC.tripRoute().pts.length);
    await p.page.evaluate(() => { const t = Date.now(); Capacitor.Plugins.DriveWatch.pending = [[-33.78, 18.91, t + 1000], [-33.77, 18.92, t + 2000]]; document.dispatchEvent(new Event('visibilitychange')); });
    await p.page.waitForTimeout(300);
    assert(await p.page.evaluate(() => HC.tripRoute().pts.length) === n0 + 2, 'screen-off points not added');
    await p.page.click('#setbtn'); assert(await p.page.isVisible('#watch-on'), 'no watch switch in Settings'); await p.page.click('#set-close');
    await p.page.click('#trip-end'); await p.page.waitForTimeout(200);
    c = await calls(); assert(c[c.length - 1][0] === 'stop', 'not stopped: ' + JSON.stringify(c.slice(-2)));
    assert(!p.errors.length, p.errors.join('; ')); await p.ctx.close();
  });
  await test('Calibrate runs a guided calibration, says if it worked, and Back returns to the compass', async () => {
    const p = await phone({ native: true }); await p.open();
    const feed = (cx, acc) => p.page.evaluate(([cx, acc]) => { // readings on a 48 µT sphere, turned through every direction
      for (let i = 0; i < 200; i++) { const th = Math.acos(1 - 2 * ((i + .5) / 200)), ph = i * 2.39996;
        const c = i < 100 ? 30 : cx; __nativeMag(c + 48 * Math.sin(th) * Math.cos(ph), 48 * Math.sin(th) * Math.sin(ph), 48 * Math.cos(th), i < 100 ? 1 : acc, 48); } }, [cx, acc]); // before Android settles the readings are off-centre
    await p.page.click('#calbtn'); assert(await p.page.isVisible('#calrun'), 'calibration run not opened');
    await feed(0, 3); let r = await p.page.textContent('#cal-res');
    assert(/Calibrated/.test(r) && await p.page.isVisible('#cal-res'), 'expected calibrated, got: ' + r);
    await p.page.click('#cal-again'); await p.page.evaluate(() => { for (let i = 0; i < 200; i++) { const th = Math.acos(1 - 2 * ((i + .5) / 200)), ph = i * 2.39996; __nativeMag(80 * Math.sin(th) * Math.cos(ph), 80 * Math.sin(th) * Math.sin(ph), 80 * Math.cos(th), 3, 48); } });
    r = await p.page.textContent('#cal-res'); assert(/magnetic nearby/.test(r), 'expected magnet warning, got: ' + r);
    assert(await p.page.evaluate(() => __back()) === 'done', 'not closed');
    assert(!(await p.page.isVisible('#calrun')) && !(await p.page.isVisible('#settings')), 'should be back on the compass');
    assert(!p.errors.length, p.errors.join('; ')); await p.ctx.close();
  });
  await test('drive mode tiles fit and switch', async () => {
    const p = await phone(); await p.open(); await p.page.evaluate(() => HC.start()); await p.page.waitForTimeout(1200);
    await p.page.click('#drivebtn'); await p.page.waitForTimeout(800);
    for (let k = 0; k < 11; k++) {
      await p.page.click('[data-slot="2"]');
      const over = await p.page.evaluate(() => [...document.querySelectorAll('#d-stats [data-slot]')].some(b => [...b.children].some(c => c.scrollWidth > c.clientWidth + 1)));
      assert(!over, 'a tile overflows at ' + await p.page.textContent('[data-slot="2"]'));
    }
    assert(!p.errors.length, p.errors.join('; ')); await p.ctx.close();
  });
  await test('weather card shows on the map picker', async () => {
    const p = await phone(); await p.open(); await p.page.click('#qmapbtn'); await p.page.waitForTimeout(2500);
    assert(/21°C/.test(await p.page.textContent('#pick-wx')), 'no weather on the picker'); await p.ctx.close();
  });

  await browser.close(); server.close();
  const failed = results.filter(r => r[0] === 'FAIL').length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
