/* Niyyah planner: reminders.
   Salah reminders from prayer times worked out on the device (no server), your own reminders
   (daily, chosen days or once), notifications while the app is open or in the background,
   and a calendar file (.ics) so the phone's own calendar can remind you even when the app is closed.
   Uses get/edit/render/esc/today from app.js at call time. Plain browser script, no build step. */
'use strict';

/* ---------- prayer times (standard sun-position formulas) ---------- */
const PT_METHODS = {
  karachi: { name: 'করাচি (বাংলাদেশ, ভারত, পাকিস্তান)', fajr: 18, isha: 18 },
  mwl: { name: 'মুসলিম ওয়ার্ল্ড লীগ (ইউরোপ)', fajr: 18, isha: 17 },
  isna: { name: 'ISNA (উত্তর আমেরিকা)', fajr: 15, isha: 15 },
  makkah: { name: 'উম্মুল কুরা (মক্কা)', fajr: 18.5, ishaMin: 90 },
};
const PT_CITIES = [
  ['ঢাকা', 23.8103, 90.4125], ['চট্টগ্রাম', 22.3569, 91.7832], ['সিলেট', 24.8949, 91.8687], ['খুলনা', 22.8456, 89.5403],
  ['রাজশাহী', 24.3745, 88.6042], ['বরিশাল', 22.701, 90.3535], ['রংপুর', 25.7439, 89.2752], ['ময়মনসিংহ', 24.7471, 90.4203],
  ['কুমিল্লা', 23.4607, 91.1809], ['লন্ডন', 51.5072, -0.1276], ['বার্মিংহাম', 52.4862, -1.8904], ['ম্যানচেস্টার', 53.4808, -2.2426],
  ['দুবাই', 25.2048, 55.2708], ['রিয়াদ', 24.7136, 46.6753], ['কুয়ালালামপুর', 3.139, 101.6869], ['নিউ ইয়র্ক', 40.7128, -74.006],
];
const rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;
const fixH = h => ((h % 24) + 24) % 24;
function sunPos(jd) {
  const d = jd - 2451545.0;
  const g = rad((357.529 + 0.98560028 * d) % 360), q = (280.459 + 0.98564736 * d) % 360;
  const L = rad(q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)), e = rad(23.439 - 0.00000036 * d);
  const ra = fixH(deg(Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L))) / 15);
  return { decl: Math.asin(Math.sin(e) * Math.sin(L)), eqt: q / 15 - ra };
}
function julian(y, m, d) { if (m <= 2) { y--; m += 12; } const A = Math.floor(y / 100), B = 2 - A + Math.floor(A / 4); return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + d + B - 1524.5; }
/* Returns prayer times for one day as hours since local midnight (device time zone). */
function prayerTimes(dateStr, lat, lng, methodId, asrFactor) {
  const [y, m, dd] = dateStr.split('-').map(Number), M = PT_METHODS[methodId] || PT_METHODS.karachi;
  const tz = -new Date(y, m - 1, dd, 12).getTimezoneOffset() / 60;
  const { decl, eqt } = sunPos(julian(y, m, dd) + 0.5 - lng / 360); // the sun at local solar noon
  const phi = rad(lat);
  const noon = fixH(12 + tz - lng / 15 - eqt);
  const span = a => deg(Math.acos((-Math.sin(rad(a)) - Math.sin(decl) * Math.sin(phi)) / (Math.cos(decl) * Math.cos(phi)))) / 15;
  const sun = span(0.833), rise = noon - sun, set = noon + sun, night = 24 - (set - rise);
  // far north in summer the sun may not go deep enough: fall back to a share of the night
  const below = (a, side) => { const s = span(a); return isFinite(s) ? noon + side * s : (side < 0 ? rise - night * a / 60 : set + night * a / 60); };
  const asrA = deg(Math.atan(1 / (asrFactor + Math.tan(Math.abs(phi - decl)))));
  const asrS = deg(Math.acos((Math.sin(rad(asrA)) - Math.sin(decl) * Math.sin(phi)) / (Math.cos(decl) * Math.cos(phi)))) / 15;
  return {
    f: below(M.fajr, -1), sunrise: rise, d: noon + 2 / 60, a: noon + asrS, m: set,
    i: M.ishaMin ? set + M.ishaMin / 60 : below(M.isha, 1),
  };
}

/* ---------- reminder data ---------- */
const REM_SALAH = [['f', 'ফজর'], ['d', 'যোহর'], ['a', 'আসর'], ['m', 'মাগরিব'], ['i', 'ইশা']];
const BN_DAYS = ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহঃ', 'শুক্র', 'শনি'];
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
const inDhaka = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone === 'Asia/Dhaka'; } catch (e) { return false; } })();
function defRem() {
  return {
    salah: { on: inDhaka, place: inDhaka ? 'ঢাকা' : '', lat: inDhaka ? 23.8103 : null, lng: inDhaka ? 90.4125 : null, method: 'karachi', asr: 2, offset: 0, which: { f: true, d: true, a: true, m: true, i: true } },
    items: [
      { id: 'r-plan', title: 'আগামীকালের প্ল্যান করুন', time: '22:00', days: ALL_DAYS.slice(), on: true, link: 'today', plan: true },
      { id: 'r-quran', title: 'আজকের কুরআন পড়া', time: '06:30', days: ALL_DAYS.slice(), on: true, link: 'quran' },
      { id: 'r-adhkar', title: 'সকাল-সন্ধ্যার যিকির', time: '17:00', days: ALL_DAYS.slice(), on: false, link: 'duas' },
      { id: 'r-kahf', title: 'সূরা কাহফ (জুমার দিন)', time: '10:00', days: [5], on: true, link: 'quran', page: 293 },
    ],
  };
}
const rem = () => { const r = get('rem'); return r && r.items ? r : defRem(); };
const FIRED_KEY = 'niyyah-rem-fired.v1';
let fired = {};
try { fired = JSON.parse(localStorage.getItem(FIRED_KEY) || '{}') || {}; } catch (e) { fired = {}; }
const saveFired = () => { const cut = addD(today(), -3); for (const k of Object.keys(fired)) if (k.slice(-10) < cut) delete fired[k]; try { localStorage.setItem(FIRED_KEY, JSON.stringify(fired)); } catch (e) { /* storage full */ } };
const hm = h => { const t = Math.round(fixH(h) * 60); return pad(Math.floor(t / 60) % 24) + ':' + pad(t % 60); };
const toMin = s => { const [a, b] = String(s || '0:0').split(':').map(Number); return (a || 0) * 60 + (b || 0); };
const showTime = s => { const [h, m] = s.split(':').map(Number); const d = new Date(2000, 0, 1, h, m); try { return d.toLocaleTimeString('bn-BD', { hour: 'numeric', minute: '2-digit' }); } catch (e) { return s; } };

/* Everything due on one date: [{key,title,time:'HH:MM',link,body}] sorted by time. */
function dueOn(dateStr) {
  const r = rem(), out = [], dow = parse(dateStr).getDay(), s = r.salah || {};
  if (s.on && s.lat != null && s.lng != null) {
    const pt = prayerTimes(dateStr, +s.lat, +s.lng, s.method, +s.asr || 1);
    for (const [k, n] of REM_SALAH) {
      if (!(s.which || {})[k] || !isFinite(pt[k])) continue;
      const t = hm(pt[k] + (+s.offset || 0) / 60);
      out.push({ key: 's' + k + '-' + dateStr, title: n + ' নামাজ', time: t, link: 'dashboard', body: (+s.offset ? `আজান ${showTime(hm(pt[k]))}` : 'নামাজের সময় হয়েছে') + ' · হয়ে গেলে অ্যাপে টিক দিন', salah: k });
    }
  }
  for (const it of r.items || []) {
    if (!it || !it.on || !it.time) continue;
    const hit = it.date ? it.date === dateStr : (it.days || []).includes(dow);
    if (hit) out.push({ key: it.id + '-' + dateStr, title: it.title || 'রিমাইন্ডার', time: it.time, link: it.link || 'today', body: it.note || 'Niyyah রিমাইন্ডার', plan: it.plan, page: it.page });
  }
  for (const z of snoozes()) if (z.date === dateStr) out.push(z);
  return out.sort((a, b) => toMin(a.time) - toMin(b.time));
}
const SNOOZE_KEY = 'niyyah-rem-snooze.v1';
const snoozes = () => { try { return JSON.parse(localStorage.getItem(SNOOZE_KEY) || '[]'); } catch (e) { return []; } };
function snooze(item, mins) {
  const d = new Date(Date.now() + mins * 60000), list = snoozes().filter(z => z.date >= today());
  list.push({ key: 'z' + Date.now().toString(36) + '-' + ymd(d), title: item.title, time: pad(d.getHours()) + ':' + pad(d.getMinutes()), link: item.link, body: 'আবার মনে করিয়ে দিচ্ছি', date: ymd(d) });
  try { localStorage.setItem(SNOOZE_KEY, JSON.stringify(list)); } catch (e) { /* storage full */ }
}
function nextDue() {
  const now = new Date(), nm = now.getHours() * 60 + now.getMinutes(), t = today();
  const a = dueOn(t).find(x => toMin(x.time) > nm && !fired[x.key]);
  if (a) return Object.assign({ date: t }, a);
  const b = dueOn(addD(t, 1))[0];
  return b ? Object.assign({ date: addD(t, 1) }, b) : null;
}

/* ---------- firing: notification + in-app banner ---------- */
const notifOk = () => 'Notification' in window && Notification.permission === 'granted';
async function notify(x) {
  if (!notifOk()) return;
  const opts = { body: x.body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: x.key, renotify: true, vibrate: [120, 60, 120], data: { url: './#' + (x.link || 'today') } };
  try { const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration(); if (reg) { await reg.showNotification(x.title, opts); return; } } catch (e) { /* fall through */ }
  try { new Notification(x.title, opts); } catch (e) { /* not allowed here */ }
}
let shown = null;
function remBanner(x) {
  shown = x;
  let el = document.getElementById('rembanner');
  if (!el) { el = document.createElement('div'); el.id = 'rembanner'; el.className = 'rembanner'; el.setAttribute('role', 'alert'); document.body.appendChild(el); }
  el.innerHTML = `<div class="rb-t"><b>${esc(x.title)}</b><span>${esc(showTime(x.time))} · ${esc(x.body)}</span></div><div class="row"><button class="btn sm pri" data-rbgo>খুলুন</button><button class="btn sm" data-rbsnooze>১০ মিনিট পরে</button><button class="btn sm" data-rbclose aria-label="বন্ধ করুন">✕</button></div>`;
  el.classList.add('on');
}
function closeBanner() { const el = document.getElementById('rembanner'); if (el) el.classList.remove('on'); shown = null; }
function fire(x) {
  fired[x.key] = 1; saveFired();
  notify(x);
  remBanner(x);
  try { if (navigator.vibrate) navigator.vibrate([120, 60, 120]); } catch (e) { /* no vibration */ }
}
/* Runs every 20 seconds while the app is open (also in a background tab on most computers). */
function remTick() {
  const now = new Date(), nm = now.getHours() * 60 + now.getMinutes(), t = today();
  for (const x of dueOn(t)) {
    const m = toMin(x.time);
    if (fired[x.key] || nm < m) continue;
    if (nm - m <= 15) { fire(x); break; } // fire one at a time
    fired[x.key] = 1; saveFired(); // missed while the app was closed: listed, not announced
  }
}
function missedToday() {
  const now = new Date(), nm = now.getHours() * 60 + now.getMinutes(), t = today(), day = get('day-' + t);
  return dueOn(t).filter(x => toMin(x.time) < nm && (x.salah ? !(day.salah || {})[x.salah] : false));
}

/* ---------- calendar file (.ics) ---------- */
const icsEsc = s => String(s || '').replace(/[\\;,]/g, m => '\\' + m).replace(/\n/g, '\\n');
const icsDate = (dateStr, time) => dateStr.replace(/-/g, '') + 'T' + time.replace(':', '') + '00';
const ICS_DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
function vevent(uid, start, title, body, rrule) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  return ['BEGIN:VEVENT', 'UID:' + uid + '@niyyah-planner', 'DTSTAMP:' + stamp, 'DTSTART:' + start, 'DURATION:PT10M', 'SUMMARY:' + icsEsc(title), 'DESCRIPTION:' + icsEsc(body),
    rrule ? 'RRULE:' + rrule : '', 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsEsc(title), 'TRIGGER:-PT0M', 'END:VALARM', 'END:VEVENT'].filter(Boolean);
}
function buildIcs(onlyId) {
  const r = rem(), t = today(), L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Niyyah planner//Reminders//BN', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Niyyah'];
  if (!onlyId || onlyId === 'salah') {
    const s = r.salah || {};
    if (s.on && s.lat != null) for (let i = 0; i < 30; i++) { // salah times move every day, so one event per prayer per day for 30 days
      const d = addD(t, i);
      for (const x of dueOn(d).filter(y => y.salah)) L.push(...vevent('salah-' + x.salah + '-' + d, icsDate(d, x.time), x.title, 'Niyyah · ' + (s.place || ''), ''));
    }
  }
  for (const it of r.items || []) {
    if (!it || !it.on || !it.time || (onlyId && onlyId !== 'items' && onlyId !== it.id)) continue;
    if (onlyId === 'salah') continue;
    if (it.date) { L.push(...vevent(it.id, icsDate(it.date, it.time), it.title, it.note || 'Niyyah', '')); continue; }
    const days = (it.days || []).slice().sort();
    if (!days.length) continue;
    let start = t; for (let i = 0; i < 7; i++) { if (days.includes(parse(addD(t, i)).getDay())) { start = addD(t, i); break; } }
    L.push(...vevent(it.id, icsDate(start, it.time), it.title, it.note || 'Niyyah', 'FREQ=WEEKLY;BYDAY=' + days.map(x => ICS_DAYS[x]).join(',')));
  }
  L.push('END:VCALENDAR');
  return L.join('\r\n') + '\r\n';
}
const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function downloadIcs(onlyId) {
  const text = buildIcs(onlyId), n = (text.match(/BEGIN:VEVENT/g) || []).length;
  if (!n) { remMsg('ক্যালেন্ডারে পাঠানোর মতো চালু কোনো রিমাইন্ডার নেই।'); return; }
  const blob = new Blob([text], { type: 'text/calendar;charset=utf-8' }), url = URL.createObjectURL(blob);
  if (isIOS()) { location.href = url; } // Safari opens its own "Add to Calendar" screen for calendar files
  else { const a = document.createElement('a'); a.href = url; a.download = 'niyyah-reminders.ics'; document.body.appendChild(a); a.click(); a.remove(); }
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  remMsg(`${bnNum(n)}টি রিমাইন্ডারের ক্যালেন্ডার ফাইল তৈরি হয়েছে। ফাইলটি খুললে ফোনের ক্যালেন্ডার যোগ করতে বলবে।`);
}
function googleCalUrl(it) {
  let start = today();
  if (it.date) start = it.date; else for (let i = 0; i < 7; i++) { if ((it.days || []).includes(parse(addD(today(), i)).getDay())) { start = addD(today(), i); break; } }
  const a = icsDate(start, it.time), end = new Date(parse(start).getTime()); end.setHours(+it.time.slice(0, 2), +it.time.slice(3) + 10);
  const b = ymd(end).replace(/-/g, '') + 'T' + pad(end.getHours()) + pad(end.getMinutes()) + '00';
  const p = new URLSearchParams({ action: 'TEMPLATE', text: it.title, dates: a + '/' + b, details: 'Niyyah planner' });
  if (!it.date) p.set('recur', 'RRULE:FREQ=WEEKLY;BYDAY=' + (it.days || []).map(x => ICS_DAYS[x]).join(','));
  return 'https://calendar.google.com/calendar/render?' + p.toString();
}

/* ---------- page ---------- */
// the chosen place is far from this device's time zone (e.g. London chosen on a phone set to Dhaka time)
const tzOff = s => s.lng != null && Math.abs(-new Date().getTimezoneOffset() / 60 - s.lng / 15) > 2.5;
let remEditing = null;
const remMsg = m => { const e = document.getElementById('remmsg'); if (e) e.textContent = m; };
function notifState() {
  if (!('Notification' in window)) return 'none';
  return Notification.permission; // granted | denied | default
}
function vReminders() {
  const r = rem(), s = r.salah || {}, t = today(), pt = s.lat != null ? prayerTimes(t, +s.lat, +s.lng, s.method, +s.asr || 1) : null;
  const ns = notifState(), nx = nextDue(), standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const nCard = ns === 'granted'
    ? `<p style="margin:0 0 8px"><b>নোটিফিকেশন চালু আছে।</b> অ্যাপ খোলা থাকলে বা পেছনে চালু থাকলে সময়মতো ফোন/কম্পিউটারে নোটিফিকেশন আসবে।</p><button class="btn sm" id="remtest">একটা পরীক্ষা নোটিফিকেশন পাঠান</button>`
    : ns === 'denied' ? `<p style="margin:0">এই ব্রাউজারে নোটিফিকেশন বন্ধ করা আছে। চালু করতে ব্রাউজারের সাইট সেটিংস থেকে Notifications → Allow করুন। ততক্ষণ অ্যাপ খোলা থাকলে পর্দায় রিমাইন্ডার দেখাবে।</p>`
    : ns === 'none' ? `<p style="margin:0">${isIOS() && !standalone ? 'iPhone-এ নোটিফিকেশন পেতে আগে Safari-তে Share › <b>Add to Home Screen</b> করে অ্যাপটি হোম স্ক্রিন থেকে খুলুন।' : 'এই ব্রাউজার নোটিফিকেশন সমর্থন করে না।'} অ্যাপ খোলা থাকলে পর্দায় রিমাইন্ডার দেখাবে।</p>`
    : `<p style="margin:0 0 8px">সময় হলে ফোন বা কম্পিউটারে নোটিফিকেশন পেতে একবার অনুমতি দিন।</p><button class="btn pri" id="remperm">নোটিফিকেশন চালু করুন</button>`;
  const cityOpts = PT_CITIES.map(([n]) => `<option value="${esc(n)}" ${s.place === n ? 'selected' : ''}>${esc(n)}</option>`).join('') + (s.place && !PT_CITIES.some(c => c[0] === s.place) ? `<option selected>${esc(s.place)}</option>` : '');
  const salahCard = `<label class="row" style="min-height:42px;cursor:pointer"><input type="checkbox" id="rsalon" ${s.on ? 'checked' : ''}> <b>নামাজের ওয়াক্তে মনে করিয়ে দিন</b></label>
    <div class="qtools" style="margin:8px 0"><select class="btn" id="rsplace" aria-label="শহর"><option value="">শহর বাছুন…</option>${cityOpts}</select><button class="btn sm" id="rsgeo">আমার লোকেশন</button>
    <select class="btn" id="rsmethod" aria-label="হিসাবের পদ্ধতি">${Object.entries(PT_METHODS).map(([k, v]) => `<option value="${k}" ${s.method === k ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select>
    <select class="btn" id="rsasr" aria-label="আসরের মাযহাব"><option value="2" ${+s.asr === 2 ? 'selected' : ''}>আসর: হানাফী</option><option value="1" ${+s.asr === 1 ? 'selected' : ''}>আসর: শাফেয়ী ও অন্যান্য</option></select>
    <select class="btn" id="rsoff" aria-label="কখন মনে করাবে">${[0, 5, 10, 15, 20, 30].map(m => `<option value="${m}" ${(+s.offset || 0) === m ? 'selected' : ''}>${m ? 'আজানের ' + bnNum(m) + ' মিনিট পরে' : 'আজানের সময়ে'}</option>`).join('')}</select></div>
    ${pt ? `<div class="salah">${REM_SALAH.map(([k, n]) => `<label class="pill"><input type="checkbox" data-rsw="${k}" ${(s.which || {})[k] ? 'checked' : ''}><span class="dot"></span>${n}<small style="font-weight:600">${esc(showTime(hm(pt[k])))}</small></label>`).join('')}</div>
    <p class="note" style="margin:8px 0 0">আজকের সময় (${esc(s.place || 'আপনার লোকেশন')}), সূর্যোদয় ${esc(showTime(hm(pt.sunrise)))}। সময় প্রতিদিন নিজে থেকে বদলায়। আপনার মসজিদের সময় থেকে কয়েক মিনিট আগে-পরে হতে পারে।</p>${tzOff(s) ? '<p class="note" style="margin:6px 0 0;color:var(--red)">এই ডিভাইসের ঘড়ি অন্য টাইম জোনে চলছে, তাই সময়গুলো এই ঘড়ি অনুযায়ী দেখাচ্ছে। যে শহরে আছেন সেটাই বাছুন।</p>' : ''}`
      : '<p class="note" style="margin:0">নামাজের সময় হিসাব করতে শহর বাছুন বা "আমার লোকেশন" চাপুন। লোকেশন শুধু এই ডিভাইসে থাকে।</p>'}`;
  const items = (r.items || []).map((it, i) => {
    const when = it.date ? esc(fmt(it.date, { day: 'numeric', month: 'short' })) + ' (একবার)' : (it.days || []).length === 7 ? 'প্রতিদিন' : (it.days || []).map(x => BN_DAYS[x]).join(', ') || 'কোনো দিন বাছা হয়নি';
    if (remEditing === it.id) return remForm(it, i);
    return `<div class="remrow"><input type="checkbox" data-ron="${i}" ${it.on ? 'checked' : ''} aria-label="${esc(it.title)} চালু"><div class="remt"><b>${esc(it.title || 'রিমাইন্ডার')}</b><span class="note">${esc(showTime(it.time))} · ${when}</span></div><button class="btn sm" data-redit="${esc(it.id)}">বদলান</button></div>`;
  }).join('');
  return `<div class="bar"><h1>রিমাইন্ডার<small>${nx ? 'পরেরটি: ' + esc(nx.title) + ' · ' + (nx.date === t ? 'আজ ' : 'আগামীকাল ') + esc(showTime(nx.time)) : 'কোনো রিমাইন্ডার চালু নেই'}</small></h1><a class="btn" href="#dashboard">ড্যাশবোর্ড</a></div>
  <div class="cols"><div class="stack">
  ${card('নোটিফিকেশন', nCard, 'mint')}
  ${card('নামাজের রিমাইন্ডার', salahCard)}
  ${card('আমার রিমাইন্ডার', (items || '<p class="note">কোনো রিমাইন্ডার নেই।</p>') + (remEditing === 'new' ? remForm({ id: 'new', title: '', time: '09:00', days: ALL_DAYS.slice(), on: true, link: 'today' }, -1) : `<button class="btn pri" id="remadd" style="margin-top:10px">+ নতুন রিমাইন্ডার</button>`), 'peach')}
  </div><div class="stack">
  ${card('অ্যাপ বন্ধ থাকলেও রিমাইন্ডার', `<p style="margin:0 0 8px">কোনো সার্ভার ছাড়া ওয়েব অ্যাপ পুরোপুরি বন্ধ থাকলে নিজে নোটিফিকেশন পাঠাতে পারে না। তাই সবচেয়ে নির্ভরযোগ্য উপায়: রিমাইন্ডারগুলো ফোনের <b>ক্যালেন্ডারে</b> যোগ করুন। তখন অ্যাপ বন্ধ থাকলেও ক্যালেন্ডার ঠিক সময়ে বাজাবে।</p>
    <div class="row" style="flex-wrap:wrap"><button class="btn pri" id="remics">সব রিমাইন্ডার ক্যালেন্ডারে যোগ করুন</button><button class="btn" data-remics="salah">শুধু নামাজ (৩০ দিন)</button></div>
    <p class="note" id="remmsg">iPhone: ফাইল খুললে "Add All" চাপুন। Android/কম্পিউটার: ডাউনলোড হওয়া ফাইলটি খুলে Google Calendar বা ক্যালেন্ডার অ্যাপ বাছুন। নামাজের সময় প্রতিদিন বদলায়, তাই ৩০ দিন পর আবার যোগ করুন। রিমাইন্ডার বদলালে আবার যোগ করুন (আগেরগুলো একই নামে থাকলে বদলে যায়)।</p>`, 'sand')}
  ${card('কোথায় কীভাবে কাজ করে', `<ul class="steps" style="margin:0;padding-left:18px"><li><b>Android (Chrome, ইনস্টল করা অ্যাপ):</b> অ্যাপ খোলা বা সম্প্রতি ব্যবহৃত থাকলে নোটিফিকেশন আসে। ফোন অনেকক্ষণ ঘুমালে দেরি হতে পারে, তাই জরুরি রিমাইন্ডার ক্যালেন্ডারে রাখুন।</li><li><b>কম্পিউটার (Chrome/Edge):</b> অ্যাপের ট্যাব বা উইন্ডো খোলা থাকলে (ছোট করে রাখলেও) নোটিফিকেশন আসে।</li><li><b>iPhone:</b> হোম স্ক্রিনে যোগ করা অ্যাপ খোলা থাকলে পর্দায় ও নোটিফিকেশনে দেখায়। অ্যাপ বন্ধ থাকলে শুধু ক্যালেন্ডারের রিমাইন্ডার কাজ করে।</li></ul><p class="note" style="margin:8px 0 0">যে রিমাইন্ডার অ্যাপ বন্ধ থাকায় বাজেনি, অ্যাপ খুললে ড্যাশবোর্ডে দেখাবে (যেমন বাকি নামাজ)।</p>`)}
  </div></div>`;
}
function remForm(it, i) {
  const once = !!it.date;
  return `<div class="remform" data-rform="${esc(it.id)}"><input class="line" id="rtitle" value="${esc(it.title)}" placeholder="কী মনে করাবে? (যেমন: ওষুধ, মিটিং, তাহাজ্জুদ)" aria-label="রিমাইন্ডারের নাম">
    <div class="row" style="flex-wrap:wrap;margin:8px 0"><input type="time" class="btn" id="rtime" value="${esc(it.time)}" aria-label="সময়">
    <div class="seg" role="group" aria-label="কবে"><button data-rrep="days" aria-pressed="${!once}">নির্দিষ্ট দিনে</button><button data-rrep="once" aria-pressed="${once}">একবার</button></div>
    ${once ? `<input type="date" class="btn" id="rdate" value="${esc(it.date)}" aria-label="তারিখ">` : ''}</div>
    ${once ? '' : `<div class="row" style="flex-wrap:wrap;gap:6px">${ALL_DAYS.map(d => `<label class="daychip"><input type="checkbox" data-rday="${d}" ${(it.days || []).includes(d) ? 'checked' : ''}>${BN_DAYS[d]}</label>`).join('')}</div>`}
    <label class="row" style="margin-top:8px;gap:8px"><span class="note">খুললে যাবে</span><select class="btn sm" id="rlink" aria-label="খুললে কোন পাতা">${[['today', 'আজকের পাতা'], ['dashboard', 'ড্যাশবোর্ড'], ['quran', 'কুরআন'], ['hadith', 'হাদীস'], ['duas', 'দোয়া'], ['library', 'লাইব্রেরি'], ['week', 'সপ্তাহ']].map(([v, n]) => `<option value="${v}" ${it.link === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <div class="row" style="flex-wrap:wrap;margin-top:10px"><button class="btn pri" data-rsave="${i}">সেভ করুন</button><button class="btn" data-rcancel>বাতিল</button>${i >= 0 ? `<a class="btn sm" target="_blank" rel="noopener" href="${esc(googleCalUrl(it))}">Google Calendar-এ যোগ</a><button class="btn sm" data-remics="${esc(it.id)}">ক্যালেন্ডার ফাইল</button><button class="btn sm danger" data-rdel="${i}">মুছুন</button>` : ''}</div></div>`;
}
let remRep = null;
function saveForm(i) {
  const f = document.querySelector('[data-rform]'); if (!f) return;
  const title = ($('#rtitle').value || '').trim(), time = $('#rtime').value;
  if (!title || !time) { $('#rtitle').focus(); return; }
  const once = document.querySelector('[data-rrep="once"]').getAttribute('aria-pressed') === 'true';
  const days = [...f.querySelectorAll('[data-rday]')].filter(x => x.checked).map(x => +x.dataset.rday);
  const date = once ? (($('#rdate') || {}).value || today()) : '';
  if (!once && !days.length) { remMsgForm('অন্তত একটি দিন বাছুন'); return; }
  const link = $('#rlink').value;
  edit('rem', d => {
    if (!d.items) Object.assign(d, defRem());
    const base = i >= 0 ? d.items[i] : { id: 'r' + Date.now().toString(36), on: true };
    Object.assign(base, { title, time, link, days: once ? [] : days, on: true });
    if (once) base.date = date; else delete base.date;
    if (i < 0) d.items.push(base);
  });
  remEditing = null; remRep = null; render();
  askPermOnce();
}
const remMsgForm = m => { const b = document.querySelector('[data-rsave]'); if (b) { b.textContent = m; setTimeout(() => { b.textContent = 'সেভ করুন'; }, 2000); } };
function editRem(fn) { edit('rem', d => { if (!d.items) Object.assign(d, defRem()); fn(d); }); }
async function askPerm() {
  if (!('Notification' in window)) return;
  try { await Notification.requestPermission(); } catch (e) { /* old Safari */ }
  render();
  if (notifOk()) notify({ key: 'welcome', title: 'Niyyah রিমাইন্ডার চালু হয়েছে', body: 'সময় হলে এভাবে মনে করিয়ে দেব।', time: '00:00', link: 'reminders' });
}
function askPermOnce() { if ('Notification' in window && Notification.permission === 'default' && !S.remAsked) { S.remAsked = 1; saveLocal(); askPerm(); } }
function useGeo(btn) {
  if (!navigator.geolocation) { btn.textContent = 'লোকেশন পাওয়া যায়নি'; return; }
  btn.textContent = 'খুঁজছি…';
  navigator.geolocation.getCurrentPosition(p => {
    editRem(d => { d.salah = Object.assign(d.salah || {}, { lat: Math.round(p.coords.latitude * 1000) / 1000, lng: Math.round(p.coords.longitude * 1000) / 1000, place: 'আমার লোকেশন', on: true }); });
    render();
  }, () => { btn.textContent = 'লোকেশন পাওয়া যায়নি, শহর বাছুন'; }, { timeout: 15000, maximumAge: 86400000 });
}

/* dashboard card: next reminder and prayers the notification couldn't reach */
function remCard() {
  const nx = nextDue(), miss = missedToday(), r = rem();
  const anyOn = (r.salah && r.salah.on) || (r.items || []).some(x => x && x.on);
  return `<a class="card remcard" href="#reminders"><div><h2>রিমাইন্ডার</h2>${anyOn && nx ? `<b>${esc(nx.title)}</b> <span class="note">${nx.date === today() ? 'আজ' : 'আগামীকাল'} ${esc(showTime(nx.time))}</span>` : '<span class="note">নামাজ, কুরআন আর পরের দিনের প্ল্যানের রিমাইন্ডার সেট করুন</span>'}${miss.length ? `<div class="note" style="color:var(--red);margin-top:4px">টিক বাকি: ${miss.map(x => esc(x.title.replace(' নামাজ', ''))).join(', ')}</div>` : ''}</div><span class="btn sm">${notifOk() ? 'সেটিংস' : 'চালু করুন'}</span></a>`;
}

/* ---------- hooks called by app.js ---------- */
function remClick(t) {
  if (t.hasAttribute('data-rbgo')) { const x = shown; closeBanner(); if (x) { if (x.plan) cur = addD(today(), 1); if (x.page && typeof RS !== 'undefined') { RS.qPage = x.page; saveRS(); } location.hash = x.link || 'today'; } return true; }
  if (t.hasAttribute('data-rbsnooze')) { if (shown) snooze(shown, 10); closeBanner(); return true; }
  if (t.hasAttribute('data-rbclose')) { closeBanner(); return true; }
  if (t.id === 'remperm') { askPerm(); return true; }
  if (t.id === 'remtest') { notify({ key: 'test', title: 'পরীক্ষা: Niyyah রিমাইন্ডার', body: 'নোটিফিকেশন ঠিকমতো কাজ করছে।', time: '00:00', link: 'reminders' }); return true; }
  if (t.id === 'remadd') { remEditing = 'new'; render(); const e = $('#rtitle'); if (e) e.focus(); return true; }
  if (t.dataset.redit) { remEditing = t.dataset.redit; render(); return true; }
  if (t.hasAttribute('data-rcancel')) { remEditing = null; render(); return true; }
  if (t.dataset.rsave !== undefined) { saveForm(+t.dataset.rsave); return true; }
  if (t.dataset.rdel !== undefined) {
    if (t.dataset.sure) { const i = +t.dataset.rdel; editRem(d => { d.items.splice(i, 1); }); remEditing = null; render(); }
    else { t.dataset.sure = '1'; t.textContent = 'আবার চাপলে মুছে যাবে'; }
    return true;
  }
  if (t.dataset.rrep) {
    const once = t.dataset.rrep === 'once', f = document.querySelector('[data-rform]'); if (!f) return true;
    const id = f.dataset.rform, r = rem(), i = (r.items || []).findIndex(x => x.id === id);
    const draft = { id, title: $('#rtitle').value, time: $('#rtime').value, link: $('#rlink').value, days: [...f.querySelectorAll('[data-rday]')].filter(x => x.checked).map(x => +x.dataset.rday), date: once ? today() : '' };
    if (!once && !draft.days.length) draft.days = ALL_DAYS.slice();
    f.outerHTML = remForm(draft, i);
    return true;
  }
  if (t.id === 'remics') { downloadIcs(); return true; }
  if (t.dataset.remics) { downloadIcs(t.dataset.remics); return true; }
  if (t.id === 'rsgeo') { useGeo(t); return true; }
  return false;
}
function remChange(t) {
  if (t.dataset.ron !== undefined) { const i = +t.dataset.ron; editRem(d => { if (d.items[i]) d.items[i].on = t.checked; }); if (t.checked) askPermOnce(); render(); return true; }
  if (t.id === 'rsalon') { editRem(d => { d.salah.on = t.checked; }); if (t.checked) askPermOnce(); render(); return true; }
  if (t.dataset.rsw) { const k = t.dataset.rsw; editRem(d => { d.salah.which = d.salah.which || {}; d.salah.which[k] = t.checked; }); return true; }
  if (t.id === 'rsplace') { const c = PT_CITIES.find(x => x[0] === t.value); if (c) { editRem(d => { Object.assign(d.salah, { place: c[0], lat: c[1], lng: c[2], on: true }); }); askPermOnce(); render(); } return true; }
  if (t.id === 'rsmethod') { editRem(d => { d.salah.method = t.value; }); render(); return true; }
  if (t.id === 'rsasr') { editRem(d => { d.salah.asr = +t.value; }); render(); return true; }
  if (t.id === 'rsoff') { editRem(d => { d.salah.offset = +t.value; }); render(); return true; }
  if (t.dataset.rday !== undefined || ['rtitle', 'rtime', 'rdate', 'rlink'].includes(t.id)) return true; // the form is read when saved
  return false;
}
function remStart() {
  remTick();
  setInterval(remTick, 20000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) remTick(); });
  document.addEventListener('click', e => { const t = e.target.closest('#rembanner button'); if (t) remClick(t); });
}
