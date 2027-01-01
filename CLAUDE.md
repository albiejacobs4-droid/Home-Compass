# Home Compass: rules for changes

- **Help must match the app.** Whenever a feature is added, changed or removed, update `help.js` (the FREE and PRO lists) in the same commit and build. Albie asked for this on 1 Jan 2027.
- Keep the privacy policy (`privacy.html`) in step too when a change sends data to a new service.
- Bump the cache name in `sw.js` and add any new web file to `scripts/build-www.js` and `sw.js`.
- Native plugins are reached through `window.Capacitor.Plugins.X` (registerPlugin is missing in the native WebView).
- Ads are off (`ADS_ON = false` in `ads.js`). See the note there before turning them back on.
