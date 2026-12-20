// Wires the "Remove ads" card to ads.js
{
const A = window.HomeCompassAds, $ = id => document.getElementById(id);
const card = $('adfree'), txt = $('adfree-txt');
function refresh() {
  card.hidden = !A.native || A.adFree;
  $('privacy-choices').hidden = !A.privacyNeeded;
  if (A.native && A.adFree) { card.hidden = false; card.querySelector('h2').textContent = 'Thanks for your support'; txt.textContent = 'Ads are switched off.'; $('buy').hidden = true; $('restore').hidden = true; }
}
$('buy').addEventListener('click', async () => {
  $('buy').disabled = true; txt.textContent = 'Opening Google Play…';
  try {
    const r = await A.buy();
    txt.textContent = r === 'pending' ? 'Payment is pending. Ads will go once Google Play confirms it.' : 'Done! Ads are switched off.';
  } catch (e) {
    txt.textContent = /cancel/i.test(e.message || '') ? 'Purchase cancelled.' : 'The purchase did not go through: ' + (e.message || 'try again later') + '.';
  }
  $('buy').disabled = false; refresh();
});
$('restore').addEventListener('click', async () => {
  txt.textContent = 'Checking with Google Play…';
  txt.textContent = await A.restore() ? 'Restored. Ads are switched off.' : 'No purchase found on this Google account.';
  refresh();
});
$('privacy-choices').addEventListener('click', () => A.privacyOptions());
// Hide the banner while search, edit or the map is open, so it never covers buttons
const overlays = ['sheet', 'picker', 'qs'].map($);
new MutationObserver(() => A.cover(overlays.some(o => !o.hidden))).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['hidden'] });
A.price().then(p => { if (p && !A.adFree) { $('buy').textContent = 'Remove ads · ' + p; } });
refresh();
A.start(refresh);
}
