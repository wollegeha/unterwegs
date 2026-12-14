'use strict';
/* Unterwegs – Reisetagebuch fürs Wohnmobil. Alle Daten bleiben im Browser (IndexedDB). */
{
const APP = 'Unterwegs';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const pad = n => String(n).padStart(2, '0');
const isoDate = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const today = () => isoDate(new Date());
const addDays = (s, n) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return isoDate(d); };
const fmtDate = s => { if (!s) return ''; const [y,m,d] = s.split('-'); return `${d}.${m}.${y}`; };
const WD = ['So','Mo','Di','Mi','Do','Fr','Sa'];
const WDL = ['Sonntag','Montag','Dienstag','Mittwoch','Donnerstag','Freitag','Samstag'];
const wd = s => WD[new Date(s + 'T12:00:00').getDay()];
const fmtDay = s => s ? `${wd(s)}, ${fmtDate(s)}` : '';
const fmtDayLong = s => s ? `${WDL[new Date(s + 'T12:00:00').getDay()]}, ${fmtDate(s)}` : '';
const num = v => { const n = parseFloat(String(v ?? '').replace(/\s/g, '').replace(',', '.')); return isFinite(n) ? n : 0; };
const hasNum = v => String(v ?? '').trim() !== '' && isFinite(parseFloat(String(v).replace(',', '.')));
const eur = n => n.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
const eurIn = v => hasNum(v) ? eur(num(v)) : '';
const km = n => Math.round(n).toLocaleString('de-DE') + ' km';
const dist = (a, b) => { const R = 6371, r = Math.PI / 180, dLa = (b.lat - a.lat) * r, dLo = (b.lon - a.lon) * r; const h = Math.sin(dLa/2)**2 + Math.cos(a.lat*r) * Math.cos(b.lat*r) * Math.sin(dLo/2)**2; return 2 * R * Math.asin(Math.sqrt(h)); };

/* ---------- Kataloge ---------- */
const SPOT_TYPES = { camping: 'Campingplatz', stellplatz: 'Stellplatz', hafen: 'Wohnmobilhafen', bauer: 'Bauernhof / Winzer', parkplatz: 'Parkplatz', frei: 'Frei stehen' };
const RATINGS = [['gesamt', 'Platz allgemein'], ['sanitaer', 'Sanitäranlagen'], ['groesse', 'Stellplatzgröße'], ['anbindung', 'Anbindung Straße'], ['lage', 'Lage / Umgebung']];
const NOISE = { 1: 'sehr laut', 2: 'laut', 3: 'mittel', 4: 'leise', 5: 'sehr leise' };
const VE = [['frisch', 'Frischwasser'], ['grau', 'Grauwasser'], ['kassette', 'Kassette / WC'], ['strom', 'Strom']];
const FEATURES = [['hunde', 'Hunde erlaubt'], ['wlan', 'WLAN'], ['broetchen', 'Brötchenservice'], ['restaurant', 'Restaurant'], ['laden', 'Einkaufen nah'], ['oepnv', 'ÖPNV in die Stadt'], ['rad', 'Radweg'], ['see', 'Wasser / Strand']];
const GROUND = ['', 'Asphalt', 'Pflaster / Rasengitter', 'Schotter', 'Rasen / Wiese', 'Sand', 'gemischt'];
const LEVEL = { eben: 'eben', keile: 'Keile nötig', schraeg: 'stark schräg' };
const COST_CATS = { diesel: 'Diesel', maut: 'Maut / Vignette', faehre: 'Fähre', gas: 'Gas', stellplatz: 'Stellplatz extra (Dusche, Strom …)', eintritt: 'Eintritt / Ausflug', essen: 'Essen gehen', einkauf: 'Einkauf', sonstiges: 'Sonstiges' };

/* ---------- Speicher ---------- */
const DB = {
  db: null,
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('unterwegs', 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        d.createObjectStore('trips', { keyPath: 'id' });
        d.createObjectStore('days', { keyPath: 'id' }).createIndex('trip', 'tripId');
        d.createObjectStore('spots', { keyPath: 'id' });
        d.createObjectStore('photos', { keyPath: 'id' });
        d.createObjectStore('settings', { keyPath: 'key' });
      };
      r.onsuccess = () => { this.db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  },
  tx(store, mode, fn) {
    return new Promise((res, rej) => {
      const t = this.db.transaction(store, mode); const s = t.objectStore(store);
      const q = fn(s); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error);
    });
  },
  get: (st, id) => DB.tx(st, 'readonly', s => s.get(id)),
  all: st => DB.tx(st, 'readonly', s => s.getAll()),
  put: (st, v) => DB.tx(st, 'readwrite', s => s.put(v)),
  del: (st, id) => DB.tx(st, 'readwrite', s => s.delete(id)),
  byTrip: id => DB.tx('days', 'readonly', s => s.index('trip').getAll(id)),
};
async function getSettings() { return (await DB.get('settings', 'me')) || { key: 'me', lastBackup: 0 }; }
const sortDays = ds => ds.sort((a, b) => a.date.localeCompare(b.date) || (a.created || 0) - (b.created || 0));

/* ---------- Hilfen ---------- */
let toastT;
function toast(msg, ms = 2600) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms); }
const timers = {};
function debounce(key, fn, ms = 400) { clearTimeout(timers[key]); timers[key] = setTimeout(() => { delete timers[key]; fn(); }, ms); }
const pending = {};
function later(key, fn, ms = 400) { pending[key] = fn; debounce(key, () => { const f = pending[key]; delete pending[key]; f && f(); }, ms); }
async function flushAll() { for (const k of Object.keys(pending)) { clearTimeout(timers[k]); const f = pending[k]; delete pending[k]; await f(); } }
const urls = new Map();
function photoURL(ph) { if (!urls.has(ph.id)) urls.set(ph.id, URL.createObjectURL(ph.blob)); return urls.get(ph.id); }
function blobToDataURL(b) { return new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); }); }
function loadImg(src) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; }); }
async function shrink(blob, max, q = 0.84) {
  const src = URL.createObjectURL(blob);
  try {
    const img = await loadImg(src);
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const out = await new Promise(r => c.toBlob(r, 'image/jpeg', q));
    return { blob: out, w: c.width, h: c.height };
  } finally { URL.revokeObjectURL(src); }
}
const STAR = '<svg viewBox="0 0 24 24"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6L2.5 9.4l6.6-.8z"/></svg>';
const mini = v => v ? `<span class="mini">${'★'.repeat(v)}<i>${'★'.repeat(5 - v)}</i></span>` : '';
const starsHTML = (key, v) => `<div class="stars" data-stars="${key}" role="radiogroup">${[1,2,3,4,5].map(i => `<button type="button" class="${i <= v ? 'on' : ''}" data-v="${i}" aria-label="${i} von 5 Sternen">${STAR}</button>`).join('')}</div>`;
function bindStars(root, get, set) {
  $$('[data-stars]', root).forEach(g => g.onclick = e => {
    const b = e.target.closest('[data-v]'); if (!b) return;
    let v = +b.dataset.v; if (get(g.dataset.stars) === v) v = 0; // gleicher Stern nochmal = löschen
    set(g.dataset.stars, v); $$('button', g).forEach(x => x.classList.toggle('on', +x.dataset.v <= v));
  });
}
function bindSeg(el, get, set) {
  el.onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; let v = b.dataset.v; if (String(get()) === v) v = ''; set(v); $$('[data-v]', el).forEach(x => x.classList.toggle('on', x.dataset.v === String(v))); };
}

/* ---------- Standort, Ort, Wetter ---------- */
function getPos() {
  return new Promise(res => {
    if (!navigator.geolocation) return res(null);
    navigator.geolocation.getCurrentPosition(p => res({ lat: p.coords.latitude, lon: p.coords.longitude, acc: Math.round(p.coords.accuracy) }),
      () => res(null), { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  });
}
async function reverseGeo(lat, lon) {
  const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&zoom=18&addressdetails=1&accept-language=de`);
  if (!r.ok) throw new Error('Adresse nicht gefunden');
  const a = (await r.json()).address || {};
  const street = a.road || a.pedestrian || a.footway || a.path || a.square || '';
  const city = a.city || a.town || a.village || a.municipality || a.hamlet || '';
  const country = a.country_code && a.country_code !== 'de' ? a.country : '';
  const address = [[street, a.house_number].filter(Boolean).join(' '), [a.postcode, city].filter(Boolean).join(' '), country].filter(Boolean).join(', ');
  return { address, place: [city || a.county || '', country].filter(Boolean).join(', ') };
}
const WMO = {0:['☀️','klar'],1:['🌤️','überwiegend klar'],2:['⛅','teilweise bewölkt'],3:['☁️','bedeckt'],45:['🌫️','Nebel'],48:['🌫️','Nebel mit Reif'],51:['🌦️','leichter Nieselregen'],53:['🌦️','Nieselregen'],55:['🌧️','starker Nieselregen'],56:['🌧️','gefrierender Niesel'],57:['🌧️','gefrierender Niesel'],61:['🌦️','leichter Regen'],63:['🌧️','Regen'],65:['🌧️','starker Regen'],66:['🌧️','gefrierender Regen'],67:['🌧️','gefrierender Regen'],71:['🌨️','leichter Schneefall'],73:['🌨️','Schneefall'],75:['❄️','starker Schneefall'],77:['🌨️','Schneegriesel'],80:['🌦️','leichte Schauer'],81:['🌧️','Regenschauer'],82:['⛈️','heftige Schauer'],85:['🌨️','Schneeschauer'],86:['❄️','starke Schneeschauer'],95:['⛈️','Gewitter'],96:['⛈️','Gewitter mit Hagel'],99:['⛈️','schweres Gewitter']};
const wIcon = w => w && WMO[w.code] ? WMO[w.code][0] : '🌡️';
const wShort = w => w && hasNum(w.tmax) ? `${Math.round(w.tmin)}–${Math.round(w.tmax)} °C` : '';
function wLine(w) {
  if (!w) return '';
  const p = [];
  if (WMO[w.code]) p.push(WMO[w.code][1]);
  if (hasNum(w.tmax)) p.push(`${Math.round(w.tmin)} bis ${Math.round(w.tmax)} °C`);
  if (hasNum(w.rain)) p.push(w.rain >= 0.1 ? `${String(Math.round(w.rain * 10) / 10).replace('.', ',')} mm Regen` : 'trocken');
  if (hasNum(w.wind)) p.push(`Wind bis ${Math.round(w.wind)} km/h`);
  if (hasNum(w.sun) && w.sun > 0) p.push(`${String(Math.round(w.sun * 10) / 10).replace('.', ',')} h Sonne`);
  return p.join(', ');
}
async function fetchDayWeather(lat, lon, date) {
  const q = `latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max,sunshine_duration&timezone=auto&start_date=${date}&end_date=${date}`;
  const old = date < addDays(today(), -60);
  const urlsW = old ? [`https://archive-api.open-meteo.com/v1/archive?${q}`, `https://api.open-meteo.com/v1/forecast?${q}`] : [`https://api.open-meteo.com/v1/forecast?${q}`, `https://archive-api.open-meteo.com/v1/archive?${q}`];
  let last;
  for (const u of urlsW) {
    try {
      const r = await fetch(u); if (!r.ok) throw new Error('HTTP ' + r.status);
      const d = (await r.json()).daily;
      if (!d || d.temperature_2m_max?.[0] == null) throw new Error('keine Daten');
      return { code: d.weather_code[0], tmax: d.temperature_2m_max[0], tmin: d.temperature_2m_min[0], rain: d.precipitation_sum[0], wind: d.wind_speed_10m_max[0], sun: d.sunshine_duration[0] != null ? d.sunshine_duration[0] / 3600 : null,
        forecast: date >= today(), fetched: Date.now(), auto: true };
    } catch (e) { last = e; }
  }
  throw last || new Error('Wetter nicht verfügbar');
}

/* ---------- Routing ---------- */
const view = $('#view');
let mapObj = null;
function go(h) { location.hash = h; }
function setHead(title, back, tab) {
  $('#title').textContent = title; $('#back').hidden = !back; $('#back').onclick = () => go(back);
  $('#tabs').hidden = !tab; $$('#tabs a').forEach(a => a.classList.toggle('on', a.dataset.tab === tab));
}
async function route() {
  await flushAll();
  if (mapObj) { mapObj.remove(); mapObj = null; }
  const [path, query] = location.hash.replace(/^#\/?/, '').split('?');
  const p = path.split('/'); const qs = new URLSearchParams(query || '');
  window.scrollTo(0, 0);
  try {
    if (p[0] === 't' && p[2] === 'edit') return await viewTripEdit(p[1]);
    if (p[0] === 't' && p[2] === 'map') return await viewMap(p[1]);
    if (p[0] === 't' && p[2] === 'pdf') return await viewPdf(p[1]);
    if (p[0] === 't' && p[1]) return await viewTrip(p[1]);
    if (p[0] === 'd' && p[1]) return await viewDay(p[1]);
    if (p[0] === 'pick' && p[1]) return await viewPick(p[1]);
    if (p[0] === 's' && p[1]) return await viewSpot(p[1], qs.get('from'));
    if (p[0] === 'ph' && p[3]) return await viewPhoto(p[1], p[2], p[3]);
    if (p[0] === 'places') return await viewPlaces(qs);
    if (p[0] === 'map') return await viewMap(null);
    if (p[0] === 'settings') return await viewSettings();
    return await viewHome();
  } catch (e) { console.error(e); view.innerHTML = `<div class="empty">Fehler: ${esc(e.message)}</div>`; }
}
window.addEventListener('hashchange', route);
$('#menu').onclick = () => go('#/settings');
window.addEventListener('pagehide', () => { flushAll(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushAll(); });

const ICON = {
  cam: '<svg viewBox="0 0 24 24"><path d="M3 8h4l2-3h6l2 3h4v11H3z"/><circle cx="12" cy="13" r="4"/></svg>',
  pdf: '<svg viewBox="0 0 24 24"><path d="M6 2h9l5 5v15H6z"/><path d="M14 2v6h6M9 14h6M9 18h6"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  share: '<svg viewBox="0 0 24 24"><path d="M12 3v12M7 8l5-5 5 5M5 13v8h14v-8"/></svg>',
  img: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 17l-6-6-9 9"/></svg>',
  loc: '<svg viewBox="0 0 24 24"><path d="M12 21s7-7 7-12a7 7 0 10-14 0c0 5 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/></svg>',
  map: '<svg viewBox="0 0 24 24"><path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/></svg>',
  refresh: '<svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 10-2.3 5.7M20 4v7h-7"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
};

/* ---------- Reisen ---------- */
function tripStats(t, days) {
  const nights = days.filter(d => d.stay?.spotId).length;
  const stay = days.reduce((s, d) => s + num(d.stay?.price), 0);
  const costs = t.costs || [];
  const byCat = {};
  for (const c of costs) byCat[c.cat] = (byCat[c.cat] || 0) + num(c.amount);
  const total = stay + costs.reduce((s, c) => s + num(c.amount), 0);
  const dist = hasNum(t.kmEnd) && hasNum(t.kmStart) ? num(t.kmEnd) - num(t.kmStart) : 0;
  const liters = costs.filter(c => c.cat === 'diesel').reduce((s, c) => s + num(c.liters), 0);
  const start = t.start || days[0]?.date || '', end = t.end || days[days.length - 1]?.date || '';
  return { nights, stay, byCat, total, dist, liters, cons: dist > 0 && liters > 0 ? liters / dist * 100 : 0, start, end };
}
const range = (a, b) => !a ? '' : (!b || a === b ? fmtDate(a) : `${fmtDate(a)} – ${fmtDate(b)}`);

async function viewHome() {
  setHead(APP, null, 'trips');
  const trips = await DB.all('trips');
  const rows = [];
  for (const t of trips) {
    const days = sortDays(await DB.byTrip(t.id));
    const st = tripStats(t, days);
    let thumb = '';
    const first = days.find(d => d.photos?.length);
    if (first) { const ph = await DB.get('photos', first.photos[0].id); if (ph) thumb = photoURL(ph); }
    rows.push({ t, days, st, thumb });
  }
  rows.sort((a, b) => (b.st.start || '9').localeCompare(a.st.start || '9') || (b.t.created || 0) - (a.t.created || 0));
  const s = await getSettings();
  const needBackup = trips.length && (!s.lastBackup || Date.now() - s.lastBackup > 30 * 864e5);
  view.innerHTML = `
    ${needBackup ? `<a class="card warn" href="#/settings" style="display:block;text-decoration:none;color:inherit"><b>Datensicherung</b><div class="muted">${s.lastBackup ? `Letzte Sicherung vor ${Math.floor((Date.now() - s.lastBackup) / 864e5)} Tagen.` : 'Noch keine Sicherung erstellt.'} Deine Reisen liegen nur auf diesem Handy – tippe hier, um sie zu sichern.</div></a>` : ''}
    ${rows.length ? `<div class="list">${rows.map(({ t, days, st, thumb }) => `
      <a class="item" href="#/t/${esc(t.id)}">${thumb ? `<img class="thumb" src="${thumb}" alt="">` : '<span class="thumb">🚐</span>'}
      <div class="grow"><div class="t">${esc(t.name || 'Ohne Namen')}</div>
      <div class="s">${esc(range(st.start, st.end))}</div>
      <div class="s">${days.length} ${days.length === 1 ? 'Tag' : 'Tage'}${st.nights ? ` · ${st.nights} ${st.nights === 1 ? 'Nacht' : 'Nächte'}` : ''}${st.dist ? ' · ' + km(st.dist) : ''}${st.total ? ' · ' + eur(st.total) : ''}</div></div></a>`).join('')}</div>`
    : `<div class="empty"><div style="font-size:54px">🚐</div><p><b>Noch keine Reise.</b></p><p>Leg eine Reise an – egal ob drei Wochen Urlaub oder ein Wochenende. Jeden Tag schreibst du ein paar Zeilen, machst Fotos und bewertest den Stellplatz. Das Wetter trägt die App selbst ein.</p></div>`}
    <div class="actions"><button class="btn primary" id="newT">${ICON.plus}Neue Reise</button></div>`;
  $('#newT').onclick = async () => {
    const all = await DB.all('trips');
    const lastKm = all.filter(x => hasNum(x.kmEnd)).sort((a, b) => num(b.kmEnd) - num(a.kmEnd))[0]?.kmEnd || '';
    const t = { id: uid(), name: '', start: today(), end: '', kmStart: lastKm, kmEnd: '', notes: '', costs: [], created: Date.now() };
    await DB.put('trips', t); go(`#/t/${t.id}/edit?neu=1`);
  };
}

async function viewTripEdit(id) {
  const t = await DB.get('trips', id); if (!t) return go('#/');
  const isNew = location.hash.includes('neu=1');
  setHead(t.name || 'Neue Reise', `#/t/${id}`);
  view.innerHTML = `
    <div class="card">
      <label for="tName">Name der Reise</label><input id="tName" value="${esc(t.name)}" placeholder="z. B. Ostern an der Mosel">
      <div class="row"><div><label for="tStart">Start</label><input id="tStart" type="date" value="${esc(t.start)}"></div>
      <div><label for="tEnd">Ende</label><input id="tEnd" type="date" value="${esc(t.end)}"></div></div>
      <div class="row"><div><label for="tKs">km-Stand Abfahrt</label><input id="tKs" inputmode="numeric" value="${esc(t.kmStart)}"></div>
      <div><label for="tKe">km-Stand Ankunft</label><input id="tKe" inputmode="numeric" value="${esc(t.kmEnd)}"></div></div>
      <label for="tNotes">Notiz zur Reise</label><textarea id="tNotes" style="min-height:90px" placeholder="z. B. Mitreisende, Ziel, Route">${esc(t.notes)}</textarea>
      <p class="muted" style="margin-bottom:0">Den km-Stand bei Abfahrt übernimmt die App von der letzten Reise. Ende und Ankunft kannst du nachtragen.</p>
    </div>
    ${isNew ? '' : '<div style="margin-top:20px"><button class="btn danger wide" id="delT">Reise löschen</button></div>'}
    <div class="actions"><button class="btn primary" id="done">${isNew ? 'Reise anlegen' : 'Fertig'}</button></div>`;
  const save = () => later('t' + id, () => DB.put('trips', t));
  const bind = (sel, k) => $(sel).oninput = e => { t[k] = e.target.value; if (k === 'name') $('#title').textContent = t.name || 'Neue Reise'; save(); };
  bind('#tName', 'name'); bind('#tStart', 'start'); bind('#tEnd', 'end'); bind('#tKs', 'kmStart'); bind('#tKe', 'kmEnd'); bind('#tNotes', 'notes');
  if (isNew) $('#tName').focus();
  if ($('#delT')) $('#delT').onclick = async () => {
    if (!confirm('Reise mit allen Tagen und Fotos löschen? Die Stellplätze bleiben in der Platzliste erhalten.')) return;
    for (const d of await DB.byTrip(id)) await deleteDay(d);
    await DB.del('trips', id); go('#/');
  };
  $('#done').onclick = async () => { await flushAll(); go(`#/t/${id}`); };
}

async function viewTrip(id) {
  const t = await DB.get('trips', id); if (!t) return go('#/');
  setHead(t.name || 'Reise', '#/');
  const days = sortDays(await DB.byTrip(id));
  const st = tripStats(t, days);
  const spots = Object.fromEntries((await DB.all('spots')).map(s => [s.id, s]));
  const thumbs = {};
  for (const d of days) if (d.photos?.length) { const ph = await DB.get('photos', d.photos[0].id); if (ph) thumbs[d.id] = photoURL(ph); }
  const costs = (t.costs || []).slice().sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  view.innerHTML = `
    <div class="card">
      <div style="font-weight:750;font-size:19px">${esc(t.name || 'Ohne Namen')}</div>
      <div class="muted">${esc(range(st.start, st.end))}</div>
      ${t.notes ? `<div style="margin-top:6px;white-space:pre-wrap">${esc(t.notes)}</div>` : ''}
      <div class="stats"><div><b>${days.length}</b><span>Tage</span></div><div><b>${st.nights}</b><span>Nächte</span></div>
      <div><b>${st.dist ? Math.round(st.dist).toLocaleString('de-DE') : '–'}</b><span>km</span></div><div><b>${st.total ? Math.round(st.total).toLocaleString('de-DE') : '–'}</b><span>Euro</span></div></div>
      <div class="flex" style="margin-top:12px"><a class="btn small" href="#/t/${esc(id)}/edit">${ICON.edit}Bearbeiten</a><a class="btn small" href="#/t/${esc(id)}/map">${ICON.map}Karte</a></div>
    </div>
    <h2>Tage</h2>
    ${days.length ? `<div class="list">${days.map(d => { const sp = spots[d.stay?.spotId]; return `
      <a class="item" href="#/d/${esc(d.id)}">${thumbs[d.id] ? `<img class="thumb" src="${thumbs[d.id]}" alt="">` : `<span class="thumb">${wIcon(d.weather)}</span>`}
      <div class="grow"><div class="t">${esc(fmtDay(d.date))}${d.place ? ' · ' + esc(d.place) : ''}</div>
      <div class="s">${d.weather ? `${wIcon(d.weather)} ${esc(wShort(d.weather))}` : ''}${sp ? ` · ${esc(sp.name || 'Platz')} ${mini(sp.r?.gesamt)}` : ''}</div>
      <div class="s">${esc((d.text || '').slice(0, 90))}${(d.photos?.length) ? ` · ${d.photos.length} Foto${d.photos.length > 1 ? 's' : ''}` : ''}</div></div></a>`; }).join('')}</div>`
    : '<div class="empty">Noch keine Tage. Tippe auf „Heute“, um den ersten Tag anzulegen – Ort und Wetter holt die App selbst.</div>'}
    <h2>Kosten</h2>
    <div class="card">
      ${st.stay ? `<div class="cost"><div class="grow">Übernachtungen<div class="muted">${st.nights} ${st.nights === 1 ? 'Nacht' : 'Nächte'}, aus den Tagen</div></div><b>${eur(st.stay)}</b></div>` : ''}
      ${costs.map(c => `<div class="cost" data-cost="${esc(c.id)}"><div class="grow">${esc(COST_CATS[c.cat] || c.cat)}${c.note ? ` – ${esc(c.note)}` : ''}
        <div class="muted">${esc(fmtDate(c.date))}${c.cat === 'diesel' && hasNum(c.liters) ? ` · ${esc(String(c.liters).replace('.', ','))} l` : ''}</div></div><b>${eur(num(c.amount))}</b>
        <button class="iconbtn" data-delc="${esc(c.id)}" aria-label="Eintrag löschen" style="color:var(--mute)"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>`).join('')}
      ${!costs.length && !st.stay ? '<div class="muted">Noch keine Kosten erfasst.</div>' : ''}
      <details style="margin-top:10px" id="costForm"><summary class="btn small" style="list-style:none">${ICON.plus}Kosten erfassen</summary>
        <div class="row"><div><label for="cCat">Art</label><select id="cCat">${Object.entries(COST_CATS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></div>
        <div><label for="cAmt">Betrag €</label><input id="cAmt" inputmode="decimal" placeholder="0,00"></div></div>
        <div class="row"><div><label for="cDate">Datum</label><input id="cDate" type="date" value="${esc(today() <= (st.end || today()) ? today() : st.end)}"></div>
        <div id="litWrap"><label for="cLit">Liter</label><input id="cLit" inputmode="decimal"></div></div>
        <label for="cNote">Notiz</label><input id="cNote" placeholder="z. B. Tankstelle, Strecke">
        <div style="margin-top:10px"><button class="btn dark wide" id="cAdd">Hinzufügen</button></div>
      </details>
      ${(st.total || st.dist) ? `<div style="margin-top:12px">
        ${Object.entries(st.byCat).map(([k, v]) => `<div class="sum"><span>${esc(COST_CATS[k] || k)}</span><span>${eur(v)}</span></div>`).join('')}
        ${st.stay ? `<div class="sum"><span>Übernachtungen</span><span>${eur(st.stay)}</span></div>` : ''}
        <div class="sum total"><span>Gesamt</span><span>${eur(st.total)}</span></div>
        ${st.nights && st.total ? `<div class="sum muted"><span>je Nacht</span><span>${eur(st.total / st.nights)}</span></div>` : ''}
        ${st.dist && st.total ? `<div class="sum muted"><span>je km</span><span>${eur(st.total / st.dist)}</span></div>` : ''}
        ${st.cons ? `<div class="sum muted"><span>Verbrauch</span><span>${st.cons.toFixed(1).replace('.', ',')} l / 100 km</span></div>` : ''}
      </div>` : ''}
    </div>
    <div class="actions"><button class="btn dark" id="pdf">${ICON.pdf}PDF</button><button class="btn primary" id="newD">${ICON.plus}Heute</button></div>`;
  const litWrap = $('#litWrap'); const syncLit = () => litWrap.style.visibility = $('#cCat').value === 'diesel' ? 'visible' : 'hidden'; syncLit();
  $('#cCat').onchange = syncLit;
  $('#cAdd').onclick = async () => {
    if (!hasNum($('#cAmt').value)) { toast('Bitte einen Betrag eintragen'); $('#cAmt').focus(); return; }
    const cur = await DB.get('trips', id); cur.costs = cur.costs || [];
    cur.costs.push({ id: uid(), cat: $('#cCat').value, amount: $('#cAmt').value, date: $('#cDate').value, liters: $('#cCat').value === 'diesel' ? $('#cLit').value : '', note: $('#cNote').value });
    await DB.put('trips', cur); await viewTrip(id); $('#costForm')?.scrollIntoView({ block: 'center' }); toast('Kosten gespeichert');
  };
  $$('[data-delc]').forEach(b => b.onclick = async () => {
    if (!confirm('Diesen Kosteneintrag löschen?')) return;
    const cur = await DB.get('trips', id); cur.costs = (cur.costs || []).filter(c => c.id !== b.dataset.delc); await DB.put('trips', cur); viewTrip(id);
  });
  $('#pdf').onclick = () => go(`#/t/${id}/pdf`);
  // Reise schon vorbei (Nachtragen zu Hause): nächster freier Tag statt heute
  const past = t.end && t.end < today();
  const nextDate = past ? (days.length ? addDays(days[days.length - 1].date, 1) : (t.start || t.end)) : today();
  if (past) $('#newD').innerHTML = `${ICON.plus}Tag ${esc(fmtDay(nextDate).slice(0, 2))}, ${esc(fmtDate(nextDate).slice(0, 6))}`;
  else if (days.find(d => d.date === today())) $('#newD').innerHTML = `${ICON.edit}Heute öffnen`;
  $('#newD').onclick = () => newDay(t, days, nextDate, past);
}

/* ---------- Tag ---------- */
async function newDay(t, days, date, past) {
  const ex = days.find(d => d.date === date); if (ex) return go(`#/d/${ex.id}`);
  const prev = days.filter(d => d.date < date).pop();
  const d = { id: uid(), tripId: t.id, date, text: '', place: '', lat: null, lon: null, weather: null, stay: { spotId: null, price: '' }, photos: [], created: Date.now() };
  await DB.put('days', d);
  go(`#/d/${d.id}`);
  if (!past) locateDay(d.id, prev, false);
  else if (prev?.stay?.spotId) toast('Ort und Wetter folgen, sobald du den Platz wählst');
}
async function patchDay(id, patch) { const d = await DB.get('days', id); if (!d) return null; Object.assign(d, patch); await DB.put('days', d); return d; }
async function locateDay(id, prev, force) {
  toast('Standort und Wetter werden geholt …');
  const pos = await getPos();
  if (!pos) { toast('Kein Standort – Ort bitte von Hand eintragen. Wetter folgt, sobald ein Stellplatz gewählt ist.', 4500); return; }
  await patchDay(id, { lat: pos.lat, lon: pos.lon });
  try { const g = await reverseGeo(pos.lat, pos.lon); const d = await DB.get('days', id); if (!d.place || force) await patchDay(id, { place: g.place }); } catch {}
  await refreshWeather(id, true);
  if (location.hash === `#/d/${id}`) viewDay(id, true);
}
async function refreshWeather(id, silent) {
  const d = await DB.get('days', id); if (!d) return;
  let pos = d.lat != null ? { lat: d.lat, lon: d.lon } : null;
  if (!pos && d.stay?.spotId) { const sp = await DB.get('spots', d.stay.spotId); if (sp?.lat != null) pos = { lat: sp.lat, lon: sp.lon }; }
  if (!pos) { if (!silent) toast('Kein Ort bekannt – erst Standort holen oder Stellplatz wählen'); return; }
  if (d.date > addDays(today(), 15)) { if (!silent) toast('Für dieses Datum gibt es noch keine Vorhersage'); return; }
  try {
    const w = await fetchDayWeather(pos.lat, pos.lon, d.date);
    await patchDay(id, { weather: w });
    if (!silent) toast('Wetter aktualisiert');
    if (location.hash === `#/d/${id}`) renderWeather(w);
  } catch { if (!silent) toast('Wetter konnte nicht geladen werden – kein Netz?'); }
}
function renderWeather(w) {
  const box = $('#wx'); if (!box) return;
  box.innerHTML = w ? `<div class="wx"><div class="ico">${wIcon(w)}</div><div class="grow"><div class="big">${esc(wShort(w))}</div><div>${esc(wLine(w))}</div>
    ${w.forecast ? '<div class="muted">Vorhersage – wird nach dem Tag automatisch durch die Messwerte ersetzt.</div>' : ''}${w.auto === false ? '<div class="muted">von Hand eingetragen</div>' : ''}</div></div>`
    : '<div class="muted">Noch kein Wetter. Es wird automatisch geholt, sobald ein Standort bekannt ist und Netz da ist.</div>';
}

async function viewDay(id, keepScroll) {
  const d = await DB.get('days', id); if (!d) return go('#/');
  const t = await DB.get('trips', d.tripId);
  const sp = d.stay?.spotId ? await DB.get('spots', d.stay.spotId) : null;
  const y = window.scrollY;
  setHead(fmtDay(d.date), `#/t/${d.tripId}`);
  const phs = [];
  for (const x of d.photos || []) { const ph = await DB.get('photos', x.id); if (ph) phs.push({ ...x, url: photoURL(ph) }); }
  view.innerHTML = `
    <div class="card">
      <div class="row"><div><label for="dDate">Datum</label><input id="dDate" type="date" value="${esc(d.date)}"></div>
      <div><label for="dPlace">Ort</label><input id="dPlace" value="${esc(d.place)}" placeholder="wird ermittelt"></div></div>
      <div class="muted" style="margin-top:6px">${esc(fmtDayLong(d.date))}${t?.name ? ' · ' + esc(t.name) : ''}</div>
    </div>
    <h2>Wetter</h2>
    <div class="card"><div id="wx"></div>
      <div class="flex" style="margin-top:10px"><button class="btn small" id="wRef">${ICON.refresh}Wetter neu holen</button><button class="btn small" id="locRef">${ICON.loc}Standort neu</button></div></div>
    <h2>Tagebuch</h2>
    <div class="card"><textarea id="dText" style="min-height:180px" placeholder="Was habt ihr erlebt? Wie war die Fahrt, das Essen, die Stimmung?">${esc(d.text)}</textarea></div>
    <h2>Fotos (${phs.length})</h2>
    ${phs.length ? `<div class="grid">${phs.map(x => `<a href="#/ph/d/${esc(id)}/${esc(x.id)}"><img src="${x.url}" alt="${esc(x.comment || 'Foto')}" loading="lazy">${x.comment ? `<span class="cm">${esc(x.comment)}</span>` : ''}</a>`).join('')}</div>` : ''}
    <div class="flex" style="margin-top:10px"><button class="btn" id="gal2">${ICON.img}Aus Galerie</button></div>
    <h2>Übernachtung</h2>
    <div class="card">
      ${sp ? `<a class="item" href="#/s/${esc(sp.id)}?from=d/${esc(id)}" style="padding:0;border:0"><div class="grow"><div class="t">${esc(sp.name || 'Platz ohne Namen')}</div>
        <div class="s">${esc(SPOT_TYPES[sp.type] || '')}${sp.address ? ' · ' + esc(sp.address) : ''}</div><div class="s">${mini(sp.r?.gesamt)} ${sp.noise ? ' · ' + esc(NOISE[sp.noise]) : ''}</div></div>
        <span class="btn small">Bewerten</span></a>
        <div class="row3" style="margin-top:6px"><div><label for="dPrice">Preis dieser Nacht €</label><input id="dPrice" inputmode="decimal" value="${esc(d.stay.price)}" placeholder="${esc(sp.price ? String(sp.price) : '0,00')}"></div>
        <div style="align-self:end"><button class="btn small wide" id="chSpot" style="min-height:46px">Ändern</button></div></div>
        <p class="muted" style="margin-bottom:0">Dusche, Strom und Ähnliches kannst du bei der Reise unter „Kosten“ erfassen.</p>`
      : `<div class="muted">Wo steht ihr heute Nacht?</div>
        <div class="flex" style="margin-top:10px"><button class="btn dark" id="chSpot">${ICON.loc}Platz wählen oder anlegen</button><button class="btn small" id="noSpot">Keine Übernachtung</button></div>
        ${d.stay?.none ? '<div class="muted" style="margin-top:8px">Als „keine Übernachtung“ markiert (z. B. Heimfahrt).</div>' : ''}`}
    </div>
    <div style="margin-top:24px"><button class="btn danger wide" id="delD">Tag löschen</button></div>
    <div class="actions"><button class="btn dark" id="done">Fertig</button><button class="btn primary" id="shoot">${ICON.cam}Foto</button></div>`;
  renderWeather(d.weather);
  if (keepScroll) window.scrollTo(0, y);
  const save = (patch, now) => { Object.assign(d, patch); const f = () => patchDay(id, patch); now ? f() : later('d' + id + Object.keys(patch)[0], f); };
  $('#dText').oninput = e => save({ text: e.target.value });
  $('#dPlace').oninput = e => save({ place: e.target.value });
  $('#dDate').onchange = async e => {
    if (!e.target.value) return;
    await patchDay(id, { date: e.target.value }); d.date = e.target.value; setHead(fmtDay(d.date), `#/t/${d.tripId}`);
    if (!d.weather || d.weather.auto !== false) refreshWeather(id, false);
  };
  if ($('#dPrice')) $('#dPrice').oninput = e => save({ stay: { ...d.stay, price: e.target.value } });
  $('#wRef').onclick = () => { toast('Wetter wird geladen …'); refreshWeather(id, false); };
  $('#locRef').onclick = () => locateDay(id, null, true);
  $('#chSpot').onclick = async () => { await flushAll(); go(`#/pick/${id}`); };
  if ($('#noSpot')) $('#noSpot').onclick = async () => { await patchDay(id, { stay: { spotId: null, price: '', none: true } }); viewDay(id, true); };
  $('#gal2').onclick = () => pickPhotos({ kind: 'd', id }, false);
  $('#shoot').onclick = () => pickPhotos({ kind: 'd', id }, true);
  $('#done').onclick = async () => { await flushAll(); go(`#/t/${d.tripId}`); };
  $('#delD').onclick = async () => { if (!confirm('Diesen Tag mit Text und Fotos löschen?')) return; await deleteDay(await DB.get('days', id)); go(`#/t/${d.tripId}`); };
  // Vorhersage nach Ablauf des Tages durch Messwerte ersetzen, fehlendes Wetter nachholen
  if (navigator.onLine && (d.weather?.forecast && d.date < today() || !d.weather && (d.lat != null || sp?.lat != null))) refreshWeather(id, true);
}
async function deleteDay(d) { if (!d) return; for (const x of d.photos || []) await DB.del('photos', x.id); await DB.del('days', d.id); }

/* ---------- Fotos ---------- */
let photoTarget = null;
function pickPhotos(target, camera) { photoTarget = target; const inp = camera ? $('#cam') : $('#gal'); inp.value = ''; inp.click(); }
for (const sel of ['#cam', '#gal']) $(sel).addEventListener('change', async e => {
  const files = [...e.target.files]; const tg = photoTarget; if (!files.length || !tg) return;
  toast(files.length > 1 ? `${files.length} Fotos werden gespeichert …` : 'Foto wird gespeichert …', 1500);
  const store = tg.kind === 'd' ? 'days' : 'spots';
  let gps = null; const added = [];
  for (const f of files) {
    if (!gps) { try { const g = await exifr.gps(f); if (g && isFinite(g.latitude)) gps = { lat: g.latitude, lon: g.longitude }; } catch {} }
    const { blob, w, h } = await shrink(f, 2000);
    const pid = uid(); await DB.put('photos', { id: pid, blob, w, h });
    added.push({ id: pid, comment: '' });
  }
  await flushAll();
  const owner = await DB.get(store, tg.id); // frisch lesen, damit parallel gespeicherte Änderungen erhalten bleiben
  owner.photos = (owner.photos || []).concat(added);
  if (tg.kind === 'd' && owner.lat == null && gps) { owner.lat = gps.lat; owner.lon = gps.lon; }
  await DB.put(store, owner);
  if (tg.kind === 'd' && gps && !owner.weather) refreshWeather(owner.id, true);
  if (files.length === 1 && e.target.id === 'cam') go(`#/ph/${tg.kind}/${tg.id}/${owner.photos[owner.photos.length - 1].id}?neu=1`);
  else { toast(`${files.length} Foto${files.length > 1 ? 's' : ''} gespeichert`); route(); }
});
async function viewPhoto(kind, ownerId, pid) {
  const store = kind === 'd' ? 'days' : 'spots';
  const o = await DB.get(store, ownerId); if (!o) return go('#/');
  const back = kind === 'd' ? `#/d/${ownerId}` : `#/s/${ownerId}`;
  const i = (o.photos || []).findIndex(x => x.id === pid); if (i < 0) return go(back);
  const x = o.photos[i]; const ph = await DB.get('photos', pid);
  setHead(`Foto ${i + 1} von ${o.photos.length}`, back);
  view.innerHTML = `
    ${ph ? `<img class="photo" src="${photoURL(ph)}" alt="Foto">` : '<div class="empty">Foto fehlt</div>'}
    <h2>Kommentar (optional)</h2>
    <div class="card"><textarea id="pCm" style="min-height:90px" placeholder="Was ist auf dem Bild zu sehen?">${esc(x.comment)}</textarea></div>
    <div class="flex" style="justify-content:space-between">
      <button class="btn small" id="prev" ${i ? '' : 'disabled'}>‹ Voriges</button>
      <button class="btn small" id="cover" ${i ? '' : 'disabled'}>Als Titelbild</button>
      <button class="btn small" id="next" ${i < o.photos.length - 1 ? '' : 'disabled'}>Nächstes ›</button></div>
    <div style="margin-top:20px"><button class="btn danger wide" id="delPh">Foto löschen</button></div>
    <div class="actions">${kind === 'd' ? `<button class="btn dark" id="more">${ICON.cam}Noch ein Foto</button>` : ''}<button class="btn primary" id="ok">Fertig</button></div>`;
  const saveCm = () => later('ph' + pid, async () => { const cur = await DB.get(store, ownerId); const y = cur.photos.find(z => z.id === pid); if (y) { y.comment = $('#pCm')?.value ?? y.comment; await DB.put(store, cur); } });
  $('#pCm').oninput = saveCm;
  if (location.hash.includes('neu=1')) $('#pCm').focus();
  const nav = async j => { await flushAll(); go(`#/ph/${kind}/${ownerId}/${o.photos[j].id}`); };
  $('#prev').onclick = () => i && nav(i - 1);
  $('#next').onclick = () => i < o.photos.length - 1 && nav(i + 1);
  $('#cover').onclick = async () => { await flushAll(); const cur = await DB.get(store, ownerId); const [y] = cur.photos.splice(i, 1); cur.photos.unshift(y); await DB.put(store, cur); toast('Ist jetzt das erste Foto'); go(`#/ph/${kind}/${ownerId}/${pid}`); };
  $('#delPh').onclick = async () => { if (!confirm('Foto löschen?')) return; clearTimeout(timers['ph' + pid]); delete pending['ph' + pid]; const cur = await DB.get(store, ownerId); cur.photos = cur.photos.filter(z => z.id !== pid); await DB.put(store, cur); await DB.del('photos', pid); go(back); };
  $('#ok').onclick = async () => { await flushAll(); go(back); };
  if ($('#more')) $('#more').onclick = async () => { await flushAll(); pickPhotos({ kind, id: ownerId }, true); };
}

/* ---------- Platz wählen ---------- */
async function viewPick(dayId) {
  const d = await DB.get('days', dayId); if (!d) return go('#/');
  setHead('Platz wählen', `#/d/${dayId}`);
  const spots = await DB.all('spots');
  view.innerHTML = `<div class="card"><button class="btn primary wide" id="newS">${ICON.plus}Neuer Platz am aktuellen Standort</button>
    <p class="muted" style="margin-bottom:0">Oder wähle einen Platz, auf dem ihr schon einmal wart:</p></div>
    <input id="q" type="search" placeholder="Suchen nach Name oder Ort" style="margin-bottom:10px">
    <div id="lst" class="list"></div>`;
  let here = d.lat != null ? { lat: d.lat, lon: d.lon } : null;
  const draw = () => {
    const q = $('#q').value.trim().toLowerCase();
    const list = spots.filter(s => !q || `${s.name} ${s.address}`.toLowerCase().includes(q))
      .map(s => ({ s, km: here && s.lat != null ? dist(here, s) : null }))
      .sort((a, b) => (a.km ?? 1e9) - (b.km ?? 1e9) || (a.s.name || '').localeCompare(b.s.name || ''));
    $('#lst').innerHTML = list.length ? list.map(({ s, km: k }) => `<button class="item" data-sp="${esc(s.id)}"><div class="grow"><div class="t">${esc(s.name || 'Ohne Namen')}</div>
      <div class="s">${esc(SPOT_TYPES[s.type] || '')}${s.address ? ' · ' + esc(s.address) : ''}</div><div class="s">${mini(s.r?.gesamt)}${k != null ? ` · ${k < 1 ? Math.round(k * 1000) + ' m' : k.toFixed(k < 10 ? 1 : 0).replace('.', ',') + ' km'} entfernt` : ''}</div></div></button>`).join('')
      : `<div class="empty">${spots.length ? 'Nichts gefunden.' : 'Noch keine Plätze gespeichert.'}</div>`;
    $$('[data-sp]').forEach(b => b.onclick = () => choose(b.dataset.sp));
  };
  draw(); $('#q').oninput = draw;
  if (!here) getPos().then(p => { if (p) { here = p; draw(); } });
  const choose = async spId => {
    const s = spots.find(x => x.id === spId) || await DB.get('spots', spId);
    await patchDay(dayId, { stay: { spotId: spId, price: s?.price ?? '' } });
    const cur = await DB.get('days', dayId);
    if (cur.lat == null && s?.lat != null) { await patchDay(dayId, { lat: s.lat, lon: s.lon }); if (!cur.weather) refreshWeather(dayId, true); }
    if (!cur.place && s?.lat != null) reverseGeo(s.lat, s.lon).then(g => patchDay(dayId, { place: g.place }).then(() => { const i = $('#dPlace'); if (i && !i.value) i.value = g.place; })).catch(() => {});
    go(`#/d/${dayId}`);
  };
  $('#newS').onclick = async () => {
    toast('Standort wird bestimmt …');
    const pos = await getPos() || here;
    const s = newSpotObj(pos);
    await DB.put('spots', s);
    await patchDay(dayId, { stay: { spotId: s.id, price: '' } });
    const cur = await DB.get('days', dayId);
    if (cur.lat == null && pos) { await patchDay(dayId, { lat: pos.lat, lon: pos.lon }); refreshWeather(dayId, true); }
    go(`#/s/${s.id}?from=d/${dayId}&neu=1`);
    if (pos) fillAddress(s.id, pos);
  };
}
function newSpotObj(pos) {
  return { id: uid(), name: '', type: 'stellplatz', address: '', lat: pos?.lat ?? null, lon: pos?.lon ?? null, phone: '', web: '',
    r: {}, noise: '', price: '', shower: '', ve: {}, ground: '', level: '', f: {}, oepnvNote: '', again: '', notes: '', photos: [], created: Date.now() };
}
async function fillAddress(spotId, pos) {
  try {
    const g = await reverseGeo(pos.lat, pos.lon);
    const s = await DB.get('spots', spotId); if (!s || s.address) return;
    s.address = g.address; await DB.put('spots', s);
    const inp = $('#sAddr'); if (inp && !inp.value) inp.value = g.address;
  } catch {}
}

/* ---------- Platz ---------- */
async function viewSpot(id, from) {
  const s = await DB.get('spots', id); if (!s) return go('#/places');
  s.r = s.r || {}; s.ve = s.ve || {}; s.f = s.f || {};
  const back = from ? `#/${from}` : '#/places';
  setHead(s.name || 'Neuer Platz', back);
  const phs = [];
  for (const x of s.photos || []) { const ph = await DB.get('photos', x.id); if (ph) phs.push({ ...x, url: photoURL(ph) }); }
  const visits = sortDays((await DB.all('days')).filter(d => d.stay?.spotId === id));
  const trips = Object.fromEntries((await DB.all('trips')).map(t => [t.id, t]));
  view.innerHTML = `
    <div class="card">
      <label for="sName">Name</label><input id="sName" value="${esc(s.name)}" placeholder="z. B. Reisemobilhafen Bernkastel">
      <label for="sType">Art</label><select id="sType">${Object.entries(SPOT_TYPES).map(([k, v]) => `<option value="${k}" ${s.type === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>
      <label for="sAddr">Adresse</label><input id="sAddr" value="${esc(s.address)}" placeholder="wird aus dem Standort ermittelt">
      <div class="muted" style="margin-top:6px" id="sPos">${s.lat != null ? `GPS ${s.lat.toFixed(5)}, ${s.lon.toFixed(5)}` : 'Kein GPS-Standort'}</div>
      <div class="flex" style="margin-top:8px"><button class="btn small" id="sLoc">${ICON.loc}Aktuellen Standort übernehmen</button>
      ${s.lat != null ? `<a class="btn small" href="https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lon}" target="_blank" rel="noopener">Navigation</a>` : ''}</div>
      <div class="row"><div><label for="sPhone">Telefon</label><input id="sPhone" type="tel" value="${esc(s.phone)}"></div>
      <div><label for="sWeb">Internet</label><input id="sWeb" type="url" inputmode="url" value="${esc(s.web)}" placeholder="www…"></div></div>
    </div>
    <h2>Bewertung</h2>
    <div class="card">${RATINGS.map(([k, v]) => `<div class="rate"><span class="lbl">${esc(v)}</span>${starsHTML(k, s.r[k] || 0)}</div>`).join('')}</div>
    <h2>Lautstärke durch Verkehr</h2>
    <div class="seg noise" id="sNoise">${Object.entries(NOISE).map(([k, v]) => `<button type="button" data-v="${k}" class="${String(s.noise) === k ? 'on' : ''}">${esc(v)}</button>`).join('')}</div>
    <h2>Preise</h2>
    <div class="card"><div class="row"><div><label for="sPrice">Preis pro Nacht €</label><input id="sPrice" inputmode="decimal" value="${esc(s.price)}"></div>
      <div><label for="sShower">Dusche €</label><input id="sShower" inputmode="decimal" value="${esc(s.shower)}" placeholder="z. B. 1,00 oder 0"></div></div>
      <label for="sPriceNote">Was ist im Preis enthalten?</label><input id="sPriceNote" value="${esc(s.priceNote)}" placeholder="z. B. inkl. Strom und 2 Personen"></div>
    <h2>Ver- und Entsorgung</h2>
    <div class="card">${VE.map(([k, v]) => `<div class="ve"><button type="button" class="chip ${s.ve[k]?.has ? 'on' : ''}" data-ve="${k}">${esc(v)}</button>
      <input data-vec="${k}" inputmode="decimal" value="${esc(s.ve[k]?.cost)}" placeholder="Kosten €" aria-label="Kosten ${esc(v)}"></div>`).join('')}
      <p class="muted" style="margin-bottom:0">Antippen = vorhanden. Kosten leer lassen, wenn inklusive.</p></div>
    <h2>Stellfläche</h2>
    <div class="card"><label for="sGround" style="margin-top:0">Untergrund</label><select id="sGround">${GROUND.map(g => `<option ${s.ground === g ? 'selected' : ''} value="${esc(g)}">${esc(g || '–')}</option>`).join('')}</select>
      <label>Neigung</label><div class="seg c3" id="sLevel">${Object.entries(LEVEL).map(([k, v]) => `<button type="button" data-v="${k}" class="${s.level === k ? 'on' : ''}">${esc(v)}</button>`).join('')}</div></div>
    <h2>Ausstattung und Umgebung</h2>
    <div class="card"><div class="chips">${FEATURES.map(([k, v]) => `<button type="button" class="chip ${s.f[k] ? 'on' : ''}" data-f="${k}">${esc(v)}</button>`).join('')}</div>
      <label for="sOepnv">Hinweis ÖPNV / Weg in die Stadt</label><input id="sOepnv" value="${esc(s.oepnvNote)}" placeholder="z. B. Bus 5 alle 20 min, 15 min zu Fuß"></div>
    <h2>Wiederkommen?</h2>
    <div class="seg c3 yn" id="sAgain"><button type="button" data-v="ja" class="${s.again === 'ja' ? 'on' : ''}">👍 Ja, gerne</button><button type="button" data-v="vielleicht" class="${s.again === 'vielleicht' ? 'on' : ''}">Vielleicht</button><button type="button" data-v="nein" class="${s.again === 'nein' ? 'on' : ''}">👎 Nein</button></div>
    <h2>Notizen</h2>
    <div class="card"><textarea id="sNotes" placeholder="Tipps, Besonderheiten, Stellplatz-Nr., Schranke, Bezahlung …">${esc(s.notes)}</textarea></div>
    <h2>Fotos vom Platz (${phs.length})</h2>
    ${phs.length ? `<div class="grid">${phs.map(x => `<a href="#/ph/s/${esc(id)}/${esc(x.id)}"><img src="${x.url}" alt="${esc(x.comment || 'Foto')}" loading="lazy">${x.comment ? `<span class="cm">${esc(x.comment)}</span>` : ''}</a>`).join('')}</div>` : ''}
    <div class="flex" style="margin-top:10px"><button class="btn" id="sCam">${ICON.cam}Foto</button><button class="btn" id="sGal">${ICON.img}Aus Galerie</button></div>
    ${visits.length ? `<h2>Hier übernachtet (${visits.length}×)</h2><div class="list">${visits.map(v => `<a class="item" href="#/d/${esc(v.id)}"><div class="grow"><div class="t">${esc(fmtDay(v.date))}</div><div class="s">${esc(trips[v.tripId]?.name || '')}${hasNum(v.stay.price) ? ' · ' + eur(num(v.stay.price)) : ''}</div></div></a>`).join('')}</div>` : ''}
    <div style="margin-top:24px"><button class="btn danger wide" id="delS">Platz löschen</button></div>
    <div class="actions"><button class="btn primary" id="done">Fertig</button></div>`;
  const save = () => later('s' + id, async () => { const cur = await DB.get('spots', id); if (cur) s.photos = cur.photos; await DB.put('spots', s); });
  const bind = (sel, k) => $(sel).oninput = $(sel).onchange = e => { s[k] = e.target.value; if (k === 'name') $('#title').textContent = s.name || 'Neuer Platz'; save(); };
  [['#sName', 'name'], ['#sType', 'type'], ['#sAddr', 'address'], ['#sPhone', 'phone'], ['#sWeb', 'web'], ['#sPrice', 'price'], ['#sShower', 'shower'], ['#sPriceNote', 'priceNote'], ['#sGround', 'ground'], ['#sOepnv', 'oepnvNote'], ['#sNotes', 'notes']].forEach(([a, b]) => bind(a, b));
  bindStars(view, k => s.r[k] || 0, (k, v) => { s.r[k] = v; save(); });
  bindSeg($('#sNoise'), () => s.noise, v => { s.noise = v; save(); });
  bindSeg($('#sLevel'), () => s.level, v => { s.level = v; save(); });
  bindSeg($('#sAgain'), () => s.again, v => { s.again = v; save(); });
  $$('[data-ve]').forEach(b => b.onclick = () => { const k = b.dataset.ve; s.ve[k] = { ...s.ve[k], has: !s.ve[k]?.has }; b.classList.toggle('on', s.ve[k].has); save(); });
  $$('[data-vec]').forEach(i => i.oninput = () => { const k = i.dataset.vec; s.ve[k] = { ...s.ve[k], cost: i.value }; if (i.value && !s.ve[k].has) { s.ve[k].has = true; $(`[data-ve="${k}"]`).classList.add('on'); } save(); });
  $$('[data-f]').forEach(b => b.onclick = () => { const k = b.dataset.f; s.f[k] = !s.f[k]; b.classList.toggle('on', s.f[k]); save(); });
  $('#sLoc').onclick = async () => {
    toast('Standort wird bestimmt …'); const pos = await getPos(); if (!pos) return toast('Kein Standort verfügbar');
    s.lat = pos.lat; s.lon = pos.lon; save(); $('#sPos').textContent = `GPS ${pos.lat.toFixed(5)}, ${pos.lon.toFixed(5)} (± ${pos.acc} m)`;
    try { const g = await reverseGeo(pos.lat, pos.lon); if (!s.address || confirm(`Adresse ersetzen durch „${g.address}“?`)) { s.address = g.address; $('#sAddr').value = g.address; save(); } } catch {}
  };
  $('#sCam').onclick = async () => { await flushAll(); pickPhotos({ kind: 's', id }, true); };
  $('#sGal').onclick = async () => { await flushAll(); pickPhotos({ kind: 's', id }, false); };
  $('#delS').onclick = async () => {
    if (!confirm(visits.length ? `Platz löschen? Er ist bei ${visits.length} Übernachtung(en) eingetragen – dort wird er entfernt, die Tage bleiben erhalten.` : 'Platz löschen?')) return;
    clearTimeout(timers['s' + id]); delete pending['s' + id];
    for (const v of visits) await patchDay(v.id, { stay: { spotId: null, price: v.stay.price } });
    for (const x of s.photos || []) await DB.del('photos', x.id);
    await DB.del('spots', id); go(back);
  };
  $('#done').onclick = async () => { await flushAll(); go(back); };
  if (location.hash.includes('neu=1') && !s.name) $('#sName').focus();
}

/* ---------- Plätze ---------- */
async function viewPlaces(qs) {
  setHead(APP, null, 'places');
  const spots = await DB.all('spots');
  const lastVisit = {};
  for (const d of await DB.all('days')) if (d.stay?.spotId && (!lastVisit[d.stay.spotId] || d.date > lastVisit[d.stay.spotId])) lastVisit[d.stay.spotId] = d.date;
  const thumbs = {};
  for (const s of spots) if (s.photos?.length) { const ph = await DB.get('photos', s.photos[0].id); if (ph) thumbs[s.id] = photoURL(ph); }
  const st = { q: '', f: '', sort: 'zuletzt' };
  view.innerHTML = `
    <input id="q" type="search" placeholder="Suchen nach Name, Ort, Notiz">
    <div class="chips" style="margin-top:10px" id="flt">
      <button class="chip on" data-fl="">Alle (${spots.length})</button><button class="chip" data-fl="again">👍 Gerne wieder</button>
      <button class="chip" data-fl="camping">Campingplätze</button><button class="chip" data-fl="stell">Stellplätze</button><button class="chip" data-fl="leise">Leise</button></div>
    <div class="flex" style="margin:12px 2px 6px"><span class="muted">Sortieren:</span><select id="sort" style="width:auto;min-height:40px;padding:6px 10px">
      <option value="zuletzt">zuletzt besucht</option><option value="bewertung">beste Bewertung</option><option value="preis">günstigster Preis</option><option value="name">Name</option></select></div>
    <div id="lst" class="list"></div>
    <div class="actions"><button class="btn primary" id="newS">${ICON.plus}Platz merken</button></div>`;
  const draw = () => {
    const q = st.q.toLowerCase();
    let list = spots.filter(s => !q || `${s.name} ${s.address} ${s.notes}`.toLowerCase().includes(q));
    if (st.f === 'again') list = list.filter(s => s.again === 'ja');
    if (st.f === 'camping') list = list.filter(s => s.type === 'camping');
    if (st.f === 'stell') list = list.filter(s => s.type !== 'camping');
    if (st.f === 'leise') list = list.filter(s => +s.noise >= 4);
    const cmp = { zuletzt: (a, b) => (lastVisit[b.id] || '').localeCompare(lastVisit[a.id] || '') || (b.created || 0) - (a.created || 0),
      bewertung: (a, b) => (b.r?.gesamt || 0) - (a.r?.gesamt || 0), preis: (a, b) => (hasNum(a.price) ? num(a.price) : 1e9) - (hasNum(b.price) ? num(b.price) : 1e9),
      name: (a, b) => (a.name || '').localeCompare(b.name || '') }[st.sort];
    list.sort(cmp);
    $('#lst').innerHTML = list.length ? list.map(s => `<a class="item" href="#/s/${esc(s.id)}">${thumbs[s.id] ? `<img class="thumb" src="${thumbs[s.id]}" alt="">` : `<span class="thumb">${s.type === 'camping' ? '⛺' : '🅿️'}</span>`}
      <div class="grow"><div class="t">${esc(s.name || 'Ohne Namen')} ${s.again === 'ja' ? '<span class="badge ok">gerne wieder</span>' : s.again === 'nein' ? '<span class="badge bad">nicht wieder</span>' : ''}</div>
      <div class="s">${esc(SPOT_TYPES[s.type] || '')}${s.address ? ' · ' + esc(s.address) : ''}</div>
      <div class="s">${mini(s.r?.gesamt)}${s.noise ? ' · ' + esc(NOISE[s.noise]) : ''}${hasNum(s.price) ? ' · ' + eur(num(s.price)) : ''}${lastVisit[s.id] ? ' · zuletzt ' + esc(fmtDate(lastVisit[s.id])) : ''}</div></div></a>`).join('')
      : `<div class="empty">${spots.length ? 'Keine Plätze für diese Auswahl.' : 'Noch keine Plätze. Plätze entstehen automatisch, wenn du bei einem Tag die Übernachtung einträgst. Mit „Platz merken“ kannst du auch einen Tipp für später speichern.'}</div>`;
  };
  draw();
  $('#q').oninput = e => { st.q = e.target.value; draw(); };
  $('#sort').onchange = e => { st.sort = e.target.value; draw(); };
  $('#flt').onclick = e => { const b = e.target.closest('[data-fl]'); if (!b) return; st.f = b.dataset.fl; $$('#flt .chip').forEach(x => x.classList.toggle('on', x === b)); draw(); };
  $('#newS').onclick = async () => {
    const here = confirm('Bist du gerade an dem Platz? „OK“ übernimmt den aktuellen Standort, „Abbrechen“ legt ihn ohne Standort an.');
    const pos = here ? await getPos() : null;
    const s = newSpotObj(pos); await DB.put('spots', s); go(`#/s/${s.id}?neu=1`);
    if (pos) fillAddress(s.id, pos);
  };
}

/* ---------- Karte ---------- */
const pinColor = s => s.again === 'nein' ? '#c8402e' : s.again === 'ja' ? '#2e8b57' : (s.r?.gesamt || 0) >= 4 ? '#2e8b57' : (s.r?.gesamt || 0) >= 3 ? '#d9a514' : s.r?.gesamt ? '#e0712b' : '#0f4c5c';
async function viewMap(tripId) {
  const t = tripId ? await DB.get('trips', tripId) : null;
  setHead(t ? (t.name || 'Reise') + ' – Karte' : APP, t ? `#/t/${tripId}` : null, t ? null : 'map');
  let spots = await DB.all('spots');
  let line = [];
  if (t) {
    const days = sortDays(await DB.byTrip(tripId));
    const ids = [];
    for (const d of days) {
      const sp = spots.find(s => s.id === d.stay?.spotId);
      const pt = sp?.lat != null ? [sp.lat, sp.lon] : d.lat != null ? [d.lat, d.lon] : null;
      if (pt) line.push(pt);
      if (sp && !ids.includes(sp.id)) ids.push(sp.id);
    }
    spots = spots.filter(s => ids.includes(s.id));
  }
  const pts = spots.filter(s => s.lat != null);
  view.innerHTML = `<div id="map"></div>
    <div class="muted" style="margin-top:8px">${pts.length} ${pts.length === 1 ? 'Platz' : 'Plätze'} · Farbe: grün = gut / gerne wieder, gelb = mittel, orange = schwach, rot = nicht wieder, blau = noch nicht bewertet</div>`;
  if (typeof L === 'undefined') { $('#map').innerHTML = '<div class="empty">Karte nicht verfügbar.</div>'; return; }
  mapObj = L.map('map', { zoomControl: true });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap-Mitwirkende' }).addTo(mapObj);
  const bounds = [];
  if (line.length > 1) L.polyline(line, { color: '#f28c28', weight: 4, opacity: .85, dashArray: '8 8' }).addTo(mapObj);
  for (const s of pts) {
    L.circleMarker([s.lat, s.lon], { radius: 10, color: '#fff', weight: 3, fillColor: pinColor(s), fillOpacity: 1 }).addTo(mapObj)
      .bindPopup(`<b>${esc(s.name || 'Ohne Namen')}</b><br>${esc(SPOT_TYPES[s.type] || '')}${s.r?.gesamt ? '<br>' + '★'.repeat(s.r.gesamt) + '☆'.repeat(5 - s.r.gesamt) : ''}${hasNum(s.price) ? '<br>' + eur(num(s.price)) + ' / Nacht' : ''}<br><a href="#/s/${esc(s.id)}${t ? `?from=t/${esc(tripId)}/map` : '?from=map'}">Öffnen</a>`);
    bounds.push([s.lat, s.lon]);
  }
  line.forEach(p => bounds.push(p));
  if (bounds.length) mapObj.fitBounds(bounds, { padding: [30, 30], maxZoom: 13 });
  else { mapObj.setView([50.6, 7.5], 6); getPos().then(p => p && mapObj?.setView([p.lat, p.lon], 10)); }
}

/* ---------- PDF ---------- */
async function viewPdf(tripId) {
  const t = await DB.get('trips', tripId); if (!t) return go('#/');
  setHead('Reisetagebuch als PDF', `#/t/${tripId}`);
  view.innerHTML = `<div class="card"><b>${esc(t.name || 'Reise')}</b><div class="muted">Alle Tage mit Wetter, Text, Fotos und Kommentaren, dazu die Plätze mit Bewertung und die Kostenübersicht.</div>
    <label class="flex" style="margin-top:12px;color:var(--ink)"><input type="checkbox" id="optCost" checked style="width:24px;min-height:0;height:24px">Kosten aufnehmen</label>
    <label class="flex" style="color:var(--ink)"><input type="checkbox" id="optBig" style="width:24px;min-height:0;height:24px">Fotos groß (eins pro Zeile)</label>
    <div style="margin-top:12px"><button class="btn primary wide" id="mk">${ICON.pdf}PDF erstellen</button></div>
    <div id="pdfState" style="margin-top:12px"></div></div>`;
  $('#mk').onclick = async () => {
    $('#mk').disabled = true; $('#pdfState').textContent = 'PDF wird erstellt … das kann bei vielen Fotos etwas dauern.';
    let blob;
    try { blob = await buildPdf(t, { costs: $('#optCost').checked, big: $('#optBig').checked }); }
    catch (err) { console.error(err); $('#pdfState').textContent = 'Fehler beim Erstellen: ' + err.message; $('#mk').disabled = false; return; }
    $('#mk').disabled = false;
    const name = `Reisetagebuch_${(t.name || 'Reise').replace(/[^\wäöüÄÖÜß-]+/g, '_')}.pdf`;
    const file = new File([blob], name, { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    $('#pdfState').innerHTML = `<div class="muted">${esc(name)} · ${(blob.size / 1024 / 1024).toFixed(1)} MB</div>
      <div class="flex" style="margin-top:10px"><a class="btn" href="${url}" target="_blank" rel="noopener">${ICON.pdf}Ansehen</a><a class="btn" href="${url}" download="${esc(name)}">Speichern</a><button class="btn primary" id="share">${ICON.share}Teilen</button></div>`;
    $('#share').onclick = async () => {
      if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: name }); } catch {} }
      else { const a = document.createElement('a'); a.href = url; a.download = name; a.click(); }
    };
  };
}

async function buildPdf(t, opt) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const M = 16, W = 210 - 2 * M, BOTTOM = 280;
  const PET = [15, 76, 92], ORA = [242, 140, 40], STARC = [242, 168, 29], GREY = [110, 118, 122];
  const days = sortDays(await DB.byTrip(t.id));
  const st = tripStats(t, days);
  const spots = Object.fromEntries((await DB.all('spots')).map(s => [s.id, s]));
  let y = M;
  const page = () => { doc.addPage(); y = 18; };
  const ensure = h => { if (y + h > BOTTOM) page(); };
  const text = (s, size = 10, style = 'normal', color = [25, 30, 32]) => { doc.setFont('helvetica', style); doc.setFontSize(size); doc.setTextColor(...color); };
  // PDF-Standardschrift kennt keine Emojis: Sonderzeichen entfernen, Anführungszeichen vereinfachen
  const clean = s => String(s || '').replace(/[„“”]/g, '"').replace(/[‚‘’]/g, "'").replace(/[–—]/g, '-').replace(/…/g, '...').replace(/[^\x09\x0a\x0d\x20-\x7e\xa0-\xff€]/g, '').replace(/[ \t]+\n/g, '\n');
  const starsAt = (x, yy, v, sz = 3.2) => {
    for (let i = 0; i < 5; i++) {
      const cx = x + i * (sz + 1) + sz / 2, cy = yy - sz / 2 + 0.3, R = sz / 2, r = R * 0.45, pts = [];
      for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, rr = k % 2 ? r : R; pts.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a)]); }
      const lines = pts.slice(1).map((p, k) => [p[0] - pts[k][0], p[1] - pts[k][1]]);
      doc.setFillColor(...(i < v ? STARC : [222, 222, 222])); doc.lines(lines, pts[0][0], pts[0][1], [1, 1], 'F', true);
    }
  };

  // Titel
  doc.setFillColor(...PET); doc.rect(0, 0, 210, 44, 'F'); doc.setFillColor(...ORA); doc.rect(0, 44, 210, 2, 'F');
  text('', 9, 'normal', [200, 225, 230]); doc.text('REISETAGEBUCH', M, 14);
  text('', 22, 'bold', [255, 255, 255]); doc.text(doc.splitTextToSize(clean(t.name || 'Reise'), W)[0], M, 26);
  text('', 11, 'normal', [255, 255, 255]); doc.text(clean(range(st.start, st.end)), M, 35);
  y = 56;
  const facts = [[`${days.length}`, days.length === 1 ? 'Tag' : 'Tage'], [`${st.nights}`, st.nights === 1 ? 'Nacht' : 'Nächte'], [st.dist ? Math.round(st.dist).toLocaleString('de-DE') : '-', 'km'], [opt.costs && st.total ? eur(st.total) : '-', 'Kosten']];
  const fw = (W - 9) / 4;
  facts.forEach(([v, l], i) => { const x = M + i * (fw + 3); doc.setFillColor(244, 239, 230); doc.roundedRect(x, y, fw, 18, 2, 2, 'F'); text('', 14, 'bold', PET); doc.text(clean(v), x + fw / 2, y + 9, { align: 'center' }); text('', 8.5, 'normal', GREY); doc.text(l, x + fw / 2, y + 14.5, { align: 'center' }); });
  y += 26;
  if (t.notes) { text('', 10, 'italic'); const l = doc.splitTextToSize(clean(t.notes), W); doc.text(l, M, y); y += l.length * 4.6 + 4; }

  if (opt.costs && (st.total || st.dist)) {
    ensure(30); text('', 12, 'bold', PET); doc.text('Kosten', M, y); y += 6;
    const rows = Object.entries(st.byCat).map(([k, v]) => [COST_CATS[k] || k, eur(v)]);
    if (st.stay) rows.push(['Übernachtungen', eur(st.stay)]);
    text('', 10);
    for (const [k, v] of rows) { ensure(6); doc.text(clean(k), M, y); doc.text(clean(v), M + 90, y, { align: 'right' }); y += 5; }
    doc.setDrawColor(200); doc.line(M, y - 3, M + 90, y - 3); text('', 10, 'bold'); doc.text('Gesamt', M, y + 1); doc.text(clean(eur(st.total)), M + 90, y + 1, { align: 'right' }); y += 7;
    text('', 9, 'normal', GREY);
    const extra = [st.nights && st.total ? `je Nacht ${eur(st.total / st.nights)}` : '', st.dist && st.total ? `je km ${eur(st.total / st.dist)}` : '', st.cons ? `Verbrauch ${st.cons.toFixed(1).replace('.', ',')} l/100 km` : '', hasNum(t.kmStart) && hasNum(t.kmEnd) ? `km-Stand ${num(t.kmStart).toLocaleString('de-DE')} bis ${num(t.kmEnd).toLocaleString('de-DE')}` : ''].filter(Boolean);
    if (extra.length) { doc.text(clean(extra.join('   ·   ')), M, y); y += 6; }
  }

  // Tage
  const shown = new Set();
  for (const d of days) {
    page();
    doc.setFillColor(...ORA); doc.rect(M, y - 5, 2, 9, 'F');
    text('', 15, 'bold', PET); doc.text(clean(fmtDayLong(d.date)), M + 5, y + 1);
    if (d.place) { text('', 11, 'normal', GREY); doc.text(clean(d.place), M + W, y + 1, { align: 'right' }); }
    y += 9;
    if (d.weather) { text('', 9.5, 'normal', GREY); const l = doc.splitTextToSize('Wetter: ' + clean(wLine(d.weather)), W); doc.text(l, M, y); y += l.length * 4.4 + 3; }
    if (d.text) {
      text('', 10.5);
      for (const para of clean(d.text).split('\n')) {
        const l = doc.splitTextToSize(para || ' ', W);
        for (const line of l) { ensure(6); doc.text(line, M, y); y += 5; }
      }
      y += 3;
    }
    // Fotos
    const list = d.photos || [];
    const cols = opt.big ? 1 : 2, gap = 5, cw = (W - gap * (cols - 1)) / cols, maxH = opt.big ? 120 : 68;
    for (let i = 0; i < list.length; i += cols) {
      const row = [];
      for (let k = 0; k < cols && i + k < list.length; k++) {
        const x = list[i + k]; const ph = await DB.get('photos', x.id); if (!ph) continue;
        const { blob, w, h } = await shrink(ph.blob, opt.big ? 1600 : 1100, 0.8);
        const sc = Math.min(cw / w, maxH / h);
        const cm = x.comment ? doc.splitTextToSize(clean(x.comment), cw) : [];
        row.push({ data: await blobToDataURL(blob), iw: w * sc, ih: h * sc, cm });
      }
      if (!row.length) continue;
      const rh = Math.max(...row.map(r => r.ih + (r.cm.length ? r.cm.length * 3.8 + 2 : 0))) + 5;
      ensure(rh);
      row.forEach((r, k) => {
        const x0 = M + k * (cw + gap);
        doc.addImage(r.data, 'JPEG', x0 + (cw - r.iw) / 2, y, r.iw, r.ih);
        if (r.cm.length) { text('', 8.5, 'italic', GREY); doc.text(r.cm, x0 + (cw - r.iw) / 2, y + r.ih + 4); }
      });
      y += rh;
    }
    // Übernachtung
    const sp = spots[d.stay?.spotId];
    if (sp) {
      const first = !shown.has(sp.id); shown.add(sp.id);
      const lines = [];
      lines.push([SPOT_TYPES[sp.type] || '', [sp.address, hasNum(d.stay.price) ? `${eur(num(d.stay.price))} diese Nacht` : ''].filter(Boolean).join(' · ')]);
      if (first) {
        const ve = VE.filter(([k]) => sp.ve?.[k]?.has).map(([k, v]) => v + (hasNum(sp.ve[k].cost) ? ` ${eur(num(sp.ve[k].cost))}` : ''));
        const f = FEATURES.filter(([k]) => sp.f?.[k]).map(([, v]) => v);
        const info = [
          sp.noise && ['Lautstärke', NOISE[sp.noise]],
          hasNum(sp.shower) && ['Dusche', num(sp.shower) ? eur(num(sp.shower)) : 'kostenlos'],
          sp.priceNote && ['Im Preis', sp.priceNote],
          ve.length && ['Ver-/Entsorgung', ve.join(', ')],
          (sp.ground || sp.level) && ['Stellfläche', [sp.ground, LEVEL[sp.level]].filter(Boolean).join(', ')],
          f.length && ['Ausstattung', f.join(', ')],
          sp.oepnvNote && ['ÖPNV', sp.oepnvNote],
          sp.again && ['Wiederkommen', { ja: 'ja, gerne', vielleicht: 'vielleicht', nein: 'nein' }[sp.again]],
          sp.notes && ['Notiz', sp.notes],
        ].filter(Boolean);
        sp._info = info;
      }
      const rated = first ? RATINGS.filter(([k]) => sp.r?.[k]) : RATINGS.filter(([k]) => k === 'gesamt' && sp.r?.[k]);
      const info = first ? sp._info : [];
      text('', 9);
      const infoL = info.map(([k, v]) => [k, doc.splitTextToSize(clean(v), W - 48)]);
      const h = 14 + rated.length * 5 + infoL.reduce((s, [, l]) => s + l.length * 4.2 + 0.8, 0) + (first ? 0 : 0);
      ensure(h + 4);
      doc.setFillColor(244, 239, 230); doc.roundedRect(M, y, W, h, 2, 2, 'F');
      let yy = y + 6;
      text('', 11, 'bold', PET); doc.text(clean('Übernachtung: ' + (sp.name || 'Platz')), M + 4, yy);
      if (!first) { text('', 8.5, 'italic', GREY); doc.text('(Details siehe weiter oben)', M + W - 4, yy, { align: 'right' }); }
      yy += 5; text('', 9, 'normal', GREY); doc.text(doc.splitTextToSize(clean(lines[0].filter(Boolean).join(' · ')), W - 8)[0], M + 4, yy); yy += 5;
      for (const [k, v] of rated) { text('', 9); doc.text(clean(v), M + 4, yy); starsAt(M + 44, yy, sp.r[k]); yy += 5; }
      for (const [k, l] of infoL) { text('', 9, 'bold'); doc.text(clean(k), M + 4, yy); text('', 9); doc.text(l, M + 44, yy); yy += l.length * 4.2 + 0.8; }
      y += h + 4;
    }
  }
  // Fußzeile
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) { doc.setPage(i); text('', 8, 'normal', GREY); doc.text(clean(`${t.name || 'Reise'} · Seite ${i} von ${n}`), 105, 290, { align: 'center' }); }
  return doc.output('blob');
}

/* ---------- Einstellungen / Sicherung ---------- */
async function viewSettings() {
  setHead('Einstellungen', '#/');
  const s = await getSettings();
  let used = '';
  try { const e = await navigator.storage.estimate(); used = `${(e.usage / 1024 / 1024).toFixed(0)} MB belegt`; } catch {}
  const persisted = await navigator.storage?.persisted?.().catch(() => false);
  view.innerHTML = `
    <h2>Datensicherung</h2>
    <div class="card"><p style="margin-top:0">Alle Reisen, Plätze und Fotos liegen <b>nur auf diesem Handy</b>. Sichere sie regelmäßig als Datei, z. B. in Google Drive oder per Mail an dich selbst – spätestens vor einem Handywechsel.</p>
      <div class="muted">${s.lastBackup ? `Letzte Sicherung: ${new Date(s.lastBackup).toLocaleDateString('de-DE')}` : 'Noch keine Sicherung erstellt.'}${used ? ' · ' + used : ''}${persisted ? ' · Speicher geschützt' : ''}</div>
      <div class="flex" style="margin-top:12px"><button class="btn primary" id="exp">Sicherung erstellen</button><button class="btn" id="impB">Sicherung einspielen</button></div></div>
    <h2>Über die App</h2>
    <div class="card muted">Unterwegs · Reisetagebuch fürs Wohnmobil<br>Wetter: Open-Meteo.com · Karten und Adressen: © OpenStreetMap-Mitwirkende<br>
      Tipp: Im Chrome-Menü „Zum Startbildschirm hinzufügen“ bzw. „App installieren“ – dann startet die App wie jede andere und funktioniert auch ohne Netz.</div>`;
  $('#exp').onclick = async () => {
    await flushAll(); toast('Sicherung wird erstellt …', 4000);
    const photos = [];
    for (const ph of await DB.all('photos')) photos.push({ id: ph.id, w: ph.w, h: ph.h, data: await blobToDataURL(ph.blob) });
    const data = { app: 'unterwegs', version: 1, exported: new Date().toISOString(), trips: await DB.all('trips'), days: await DB.all('days'), spots: await DB.all('spots'), photos };
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const name = `unterwegs-sicherung-${today()}.json`; const file = new File([blob], name, { type: 'application/json' });
    const mark = async () => { s.lastBackup = Date.now(); await DB.put('settings', s); };
    if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: name }); await mark(); toast('Sicherung erstellt'); viewSettings(); return; } catch (e) { if (e.name === 'AbortError') return; } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); await mark(); toast('Sicherung gespeichert (Downloads)');
  };
  $('#impB').onclick = () => { $('#imp').value = ''; $('#imp').click(); };
}
$('#imp').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const d = JSON.parse(await f.text()); if (d.app !== 'unterwegs') throw new Error('Keine Unterwegs-Sicherung');
    if (!confirm(`${d.trips.length} Reisen, ${d.spots.length} Plätze und ${d.photos.length} Fotos einspielen? Gleiche Einträge werden überschrieben, alles andere bleibt.`)) return;
    toast('Wird eingespielt …', 4000);
    for (const x of d.trips) await DB.put('trips', x);
    for (const x of d.days) await DB.put('days', x);
    for (const x of d.spots) await DB.put('spots', x);
    for (const ph of d.photos) await DB.put('photos', { id: ph.id, w: ph.w, h: ph.h, blob: await (await fetch(ph.data)).blob() });
    toast('Sicherung eingespielt'); go('#/');
  } catch (err) { toast('Einspielen fehlgeschlagen: ' + err.message, 4000); }
});

/* ---------- Start ---------- */
(async () => {
  try { await DB.open(); } catch { view.innerHTML = '<div class="empty">Speicher nicht verfügbar. Bitte im normalen Browserfenster öffnen (nicht im privaten Modus).</div>'; return; }
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  route();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
}
