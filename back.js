// Android back button: close the top screen first. Only on the main screen does it ask to exit.
// Called by MainActivity; returns 'done' when it closed something, 'exit' when you're on the main screen.
{
const $ = id => document.getElementById(id);
// top-most first: [screen, its close button]
const SCREENS = [['upsell', 'up-close'], ['helpsheet', 'help-close'], ['wxsheet', 'wx-close'], ['calrun', 'cal-close'], ['magsheet', 'mag-close'], ['tripview', 'tv-close'], ['picker', 'pick-cancel'], ['tripsheet', 'trips-close'],
  ['offmap', 'om-exit'], ['sheet', 'sheet-close'], ['qs', 'qs-close'], ['offsheet', 'off-close'], ['settings', 'set-close'], ['drive', 'd-exit']];
// screens opened from Settings go back to Settings
let fromSettings = null;
const SUB = { magbtn: 'magsheet', offbtn: 'offsheet', tripsbtn: 'tripsheet' };
Object.keys(SUB).forEach(id => $(id) && $(id).addEventListener('click', () => { fromSettings = SUB[id]; }));
$('calbtn') && $('calbtn').addEventListener('click', () => { fromSettings = null; });
$('magcalbtn') && $('magcalbtn').addEventListener('click', () => { fromSettings = 'calrun'; }); // from the sensor screen: Back returns to Settings // opened from the main screen: Back returns there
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
