// Copies the web app into www/ for the Android build.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = path.join(root, 'www');
fs.rmSync(out, { recursive: true, force: true });
for (const f of ['index.html', 'app.js', 'ads.js', 'store.js', 'app.css', 'privacy.html', 'manifest.webmanifest', 'vendor', 'icons'])
  fs.cpSync(path.join(root, f), path.join(out, f), { recursive: true });
console.log('www ready');
