// Android back button: close the top screen first. Only on the main screen does it ask to exit.
// Called by MainActivity; returns 'done' when it closed something, 'exit' when you're on the main screen.
{
const $ = id => document.getElementById(id);
// top-most first: [screen, its close button]
const SCREENS = [['upsell', 'up-close'], ['wxsheet', 'wx-close'], ['magsheet', 'mag-close'], ['picker', 'pick-cancel'],
  ['offmap', 'om-exit'], ['sheet', 'sheet-close'], ['qs', 'qs-close'], ['offsheet', 'off-close'], ['settings', 'set-close'], ['drive', 'd-exit']];
// screens opened from Settings go back to Settings
let fromSettings = null;
['magbtn', 'offbtn'].forEach(id => $(id) && $(id).addEventListener('click', () => { fromSettings = id === 'magbtn' ? 'magsheet' : 'offsheet'; }));
window.__back = () => {
  const ae = document.activeElement;
  if (ae && ae.tagName === 'INPUT' && ae.value && /search/.test(ae.type)) { ae.value = ''; ae.dispatchEvent(new Event('input')); return 'done'; } // clear a search first
  for (const [s, b] of SCREENS) {
    const el = $(s);
    if (el && !el.hidden) {
      const btn = $(b); if (btn) btn.click(); else el.hidden = true;
      if (fromSettings === s) { fromSettings = null; $('setbtn').click(); }
      return 'done';
    }
  }
  return 'exit';
};
}
