// Copies the web app into www/ for the Android build.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = path.join(root, 'www');
fs.rmSync(out, { recursive: true, force: true });
for (const f of ['index.html', 'app.js', 'ads.js', 'pro.js', 'offline.js', 'sensor.js', 'trip.js', 'weather.js', 'help.js', 'back.js', 'app.css', 'privacy.html', 'manifest.webmanifest', 'vendor', 'icons', 'maps'])
  fs.cpSync(path.join(root, f), path.join(out, f), { recursive: true });
if (process.env.RELEASE === '1') {
  const f = path.join(out, 'ads.js');
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('window.HC_RELEASE = false;', 'window.HC_RELEASE = true;'));
  console.log('release build: real ads');
}
console.log('www ready');
