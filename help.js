// In-app Help: what every feature does, and whether it's free or in Pro.
// RULE: whenever a feature is added, changed or removed, update this list in the same change (see CLAUDE.md).
{
const $ = id => document.getElementById(id), HC = window.HC;
const FREE = [
  ['Compass to your places', 'The big arrow points straight at the place you pick, with the distance and which way to turn. It corrects for magnetic north, so it points the true way.'],
  ['Save places (up to 3)', 'Add Home or any place with + Add place: type an address, paste a Google Maps link, pick it on the map with Add on map, or tap Mark this spot to save where you are.'],
  ['Where to? and Map', 'Search any address, or tap Map and drag the pin, then Point here to go there without saving it. Search shows places in your own country first, and you can tap "Search all countries".'],
  ['Map or Satellite', 'Every map has a button to switch between the street map and satellite photos. Satellite needs signal.'],
  ['Speed', 'Your speed from GPS, in km/h or mph. Tap km or miles to switch, and distances change too.'],
  ['Altitude', 'The map pin and every saved place show their height above sea level. Under your position you also see your GPS altitude.'],
  ['Weather', 'The map pin shows the weather there: temperature, rain in the next hour and wind. Your saved places show an icon and the temperature. Weather data comes from MET Norway.'],
  ['With no signal', 'The compass, speed, GPS position and Mark this spot all work without signal. You can also type coordinates in the search, like -33.9, 18.4.'],
  ['Calibrate', 'Tap Calibrate under the compass and slowly draw a figure of eight with the phone, turning it over on all sides. A bar shows your progress, and it stops by itself when the compass is calibrated. Then it checks the readings against Earth\u2019s field and tells you if it worked, or if metal or a magnet nearby (like a car or a metal table) is in the way. The phone has to move: no app can calibrate a compass without that.'],
  ['Compass sensor check', 'Settings, then Check compass sensor. It shows how well the compass is calibrated (0 to 3), your phone\u2019s sensor details, and whether something magnetic nearby is upsetting it. If it says to calibrate, move the phone slowly in a figure of eight.'],
  ['Back button', 'Back closes the screen you\u2019re on. On the main screen, it asks before closing the app.']
];
const PRO = [
  ['Unlimited places', 'Save as many places as you like. Free keeps 3.'],
  ['Map view', 'Tap Map next to a place to see it on a map with a line from you to it.'],
  ['Drive mode', 'Big speed, the screen stays on, and the arrow follows your direction of travel from GPS. Under the speed, one row of three readings: tap one to switch it (altitude, distance driven, temperature, driving time, average, arrival time, wind, climbed, top speed, clock, battery). A rain warning shows only when rain is coming. Red turns the screen red for night driving.'],
  ['Speed alert', 'Beeps when you go over the speed you set in Settings.'],
  ['Themes', 'The dark theme is free. Pro adds Auto, which switches between light and dark at sunrise and sunset where you are, plus light and night red.'],
  ['Route travelled', 'Tap Point here and the app records your trip. The Trip card shows your route in blue on the map or satellite, with distance, time, average speed, distance to go and weather on arrival. At the start it checks the compass calibration and sets the barometer, so your altitude and metres climbed stay accurate. On Android it keeps recording with the screen off or another app open, and a notification shows the distance and speed. The trip ends when you close the app.'],
  ['On your smart watch', 'During a trip, your watch shows an arrow to where you\u2019re going, the distance and your speed, like any phone notification. It\u2019s silent, so your watch never buzzes for it. It works with Galaxy Watch, Garmin and most other watches. The arrow shows the way to turn compared with the way you\u2019re driving. Make sure Home Compass notifications are allowed in your watch app (Galaxy Wearable or Garmin Connect). You can turn it off in Settings.'],
  ['My trips', 'Every trip is saved here when it ends or when you close the app. Open one to see its route again, or delete it. Settings, then See my past trips.'],
  ['Full weather forecast', 'Tap the weather card or a place\u2019s weather icon for the next 24 hours and the coming days.'],
  ['Wind on the compass', 'A blue arrow marked "wind" on the rim of the dial points the way the wind is blowing, and the line under the compass gives its speed and direction.'],
  ['Offline maps', 'Download a map of any country, state or province in Settings, on Wi-Fi before you go. With no signal, the Map buttons open it, and your trip route shows on it too.']
];
const li = ([t, d]) => `<li><b>${t}</b><span class="mute">${d}</span></li>`;
function render() {
  const pro = HC.isPro && HC.isPro();
  $('helpbody').innerHTML =
    `<p class="mute">${pro ? 'You have Pro, so everything below is yours.' : 'Home Compass is free to use. Home Compass Pro is a one-off purchase that adds the extras below.'}</p>`
    + `<h3>Free</h3><ul>${FREE.map(li).join('')}</ul>`
    + `<h3>Pro <span class="tag">Pro</span></h3><ul>${PRO.map(li).join('')}</ul>`
    + `<h3>Good to know</h3><ul>${li(['Your privacy', 'Your places and trips stay on your phone. There are no ads and no account. See the privacy policy at the bottom of the main screen.'])}</ul>`;
}
$('helpbtn').addEventListener('click', () => { render(); $('helpsheet').hidden = false; $('helpsheet').querySelector('.sheet-body').scrollTop = 0; });
$('help-close').addEventListener('click', () => $('helpsheet').hidden = true);
$('helpsheet').addEventListener('click', e => { if (e.target === $('helpsheet')) $('helpsheet').hidden = true; });
}
