# Home Compass: rules for changes

- **Help must match the app.** Whenever a feature is added, changed or removed, update `help.js` (the FREE and PRO lists) in the same commit and build. Albie asked for this on 1 Jan 2027.
- Keep the privacy policy (`privacy.html`) in step too when a change sends data to a new service.
- Bump the cache name in `sw.js` and add any new web file to `scripts/build-www.js` and `sw.js`.
- Native plugins are reached through `window.Capacitor.Plugins.X` (registerPlugin is missing in the native WebView).
- Ads are off (`ADS_ON = false` in `ads.js`). See the note there before turning them back on.

## How changes go in (agreed with Albie, 1 Jan 2027)

1. **Every change is made on its own branch** (for example `claude/drive-tiles`) and goes into `main` through a pull request, only after the **Test** workflow (`npm test`, the smoke tests in `tests/smoke.js`) and the Android build pass on that pull request. Add or update a smoke test when you add a feature.
2. **Bigger changes** (new features, native Android code, anything touching purchases, storage or the build) also get an **independent review** before merging: a fresh reviewer that did not write the code reads the diff and checks it for bugs. Small fixes such as a label or wording don't need it.
3. Merging to `main` is what publishes: the Android workflow makes the `build-N` release and GitHub Pages updates the website.
