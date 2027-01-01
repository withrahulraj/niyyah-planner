/* Niyyah planner: reading.
   Qur'an (Arabic + Bangla translation + Bangla tafsir per ayah), hadith collections,
   duas with a tasbih counter, and "My library" for the user's own PDF books.

   Everything read here is ticked into the day's page, so the dashboard and the
   streaks pick it up:
     day.quran  Qur'an pages read     (one per page marked as read)
     day.read   book pages read       (one per PDF page marked as read)
     day.hadith hadith read           (one per hadith ticked)
     day.duas   {duaId: true}         (duas ticked today)
     day.dhikr  tasbih count today
   Logs: qlog.pages {page: date}, hlog.read {"book:number": date}, lib.books [...].

   Texts are loaded on demand from free public sources (see SRC) and cached by the
   service worker, so anything opened once also works offline. PDF files stay in
   this device's IndexedDB and never leave it. */
'use strict';

const SRC = {
  quran: 'https://cdn.jsdelivr.net/gh/fawazahmed0/quran-api@1',
  hadith: 'https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1',
  tafsir: 'https://raw.githubusercontent.com/spa5k/tafsir_api/main/tafsir',
  pdfjs: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/',
};
const ARABIC_ED = 'ara-quranuthmanihaf'; // Uthmani script, Hafs
const TRANS_PREF = ['taisir', 'zakaria', 'muhiuddin'];
const TAFSIRS = [
  ['bn-tafsir-abu-bakr-zakaria', 'তাফসীর আবু বকর যাকারিয়া (বিস্তারিত)'],
  ['bn-tafsir-ahsanul-bayaan', 'তাফসীর আহসানুল বায়ান (সংক্ষিপ্ত)'],
  ['bn-tafseer-ibn-e-kaseer', 'তাফসীর ইবনে কাসীর'],
  ['bn-tafisr-fathul-majid', 'তাফসীর ফাতহুল মাজীদ'],
];
const HBOOKS = [
  ['nawawi', '৪০ হাদীস (ইমাম নববী)'],
  ['bukhari', 'সহীহ বুখারী'],
  ['muslim', 'সহীহ মুসলিম'],
  ['abudawud', 'সুনান আবু দাউদ'],
  ['tirmidhi', 'জামে আত-তিরমিযী'],
  ['nasai', 'সুনান আন-নাসায়ী'],
  ['ibnmajah', 'সুনান ইবনে মাজাহ'],
  ['malik', 'মুয়াত্তা ইমাম মালিক'],
];
const FREE_LIBS = [
  ['Quran.com (বাংলা)', 'https://quran.com/bn', 'কুরআন, অনুবাদ ও তাফসীর'],
  ['IslamHouse বাংলা', 'https://islamhouse.com/bn/', 'বিনামূল্যে ইসলামী বই ও প্রবন্ধ (PDF)'],
  ['Sunnah.com', 'https://sunnah.com', 'হাদীস সংকলন (আরবি ও ইংরেজি)'],
];

/* reader state, remembered on this device */
const RK = 'niyyah-reader.v1';
const RS = Object.assign(
  { qPage: 1, tafsir: TAFSIRS[0][0], trans: '', fs: 1, hBook: '', hSec: 1, hAr: false, duaCat: 'all', pdf: '', pdfPage: 1, pdfZoom: 1, tTarget: 33, tNow: 0 },
  (() => { try { return JSON.parse(localStorage.getItem(RK) || '{}'); } catch (e) { return {}; } })()
);
const saveRS = () => { try { localStorage.setItem(RK, JSON.stringify(RS)); } catch (e) { /* storage blocked */ } };

/* fetch JSON once per session; the service worker keeps a copy for offline use.
   jsDelivr refuses files it has not cached yet for very large repositories, so any
   jsDelivr GitHub address falls back to the same file on raw.githubusercontent.com. */
const _jc = new Map();
const rawMirror = url => { const m = url.match(/^https:\/\/cdn\.jsdelivr\.net\/gh\/([^/]+)\/([^@/]+)@([^/]+)\/(.+)$/); return m ? `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}/${m[4]}` : null; };
async function fetchJSON(url) {
  const r = await fetch(url);
  if (!r.ok) { const e = new Error('HTTP ' + r.status); e.status = r.status; throw e; }
  return r.json();
}
function getJSON(url) {
  if (_jc.has(url)) return _jc.get(url);
  const once = () => fetchJSON(url).catch(e => { const alt = rawMirror(url); if (!alt) throw e; return fetchJSON(alt); });
  // One retry after a short pause: free CDNs sometimes refuse a burst of requests.
  const p = once().catch(e => { if (e && e.status === 404) throw e; return new Promise(r => setTimeout(r, 900)).then(once); });
  _jc.set(url, p);
  p.catch(() => _jc.delete(url));
  return p;
}
const arNum = n => '﴿' + String(n).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d]) + '﴾';
const bnNum = n => String(n).replace(/\d/g, d => '০১২৩৪৫৬৭৮৯'[d]);
function bumpDay(field, by) { edit('day-' + today(), d => { d[field] = Math.max(0, num(d[field]) + by); }); }
const offlineMsg = 'লোড করা যায়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন। একবার খোলা পাতা পরে অফলাইনেও খোলে।';

/* ---------- Qur'an data ---------- */
let QINFO = null;
async function qInfo() {
  if (QINFO) return QINFO;
  let j;
  try { j = await getJSON(SRC.quran + '/info.min.json'); } catch (e) { j = await getJSON(SRC.quran + '/info.json'); }
  const ch = [], juz = {}, pageJuz = {};
  for (const c of j.chapters) {
    ch.push({ n: c.chapter, name: c.name, ar: c.arabicname, en: c.englishname, count: c.verses.length, start: c.verses[0].page });
    for (const v of c.verses) { if (!(v.juz in juz)) juz[v.juz] = v.page; if (!pageJuz[v.page]) pageJuz[v.page] = v.juz; }
  }
  QINFO = { ch, juz, pageJuz };
  return QINFO;
}
let TRANS = null;
async function transEditions() {
  if (TRANS) return TRANS;
  const j = await getJSON(SRC.quran + '/editions.min.json');
  const all = Array.isArray(j) ? j : Object.keys(j).map(k => Object.assign({ name: k }, j[k]));
  TRANS = all.filter(e => /bengali|bangla/i.test(e.language || '') && !/-la(d)?$/.test(e.name)).map(e => ({ id: e.name, author: e.author || e.name }));
  if (!TRANS.length) TRANS = [{ id: 'ben-muhiuddinkhan', author: 'Muhiuddin Khan' }];
  return TRANS;
}
async function transId() {
  const list = await transEditions();
  if (RS.trans && list.some(e => e.id === RS.trans)) return RS.trans;
  for (const k of TRANS_PREF) { const e = list.find(x => x.id.includes(k)); if (e) return e.id; }
  return list[0].id;
}

/* ---------- Read hub ---------- */
function readStats() {
  const x = get('day-' + today()), ql = get('qlog'), hl = get('hlog'), L = get('lib');
  const qRead = Object.keys(ql.pages || {}).length;
  return {
    qToday: num(x.quran), qRead, hToday: num(x.hadith), hRead: Object.keys(hl.read || {}).length,
    dToday: Object.values(x.duas || {}).filter(Boolean).length, dhikr: num(x.dhikr), rToday: num(x.read),
    books: (L.books || []).length,
  };
}
function readCard() {
  const s = readStats();
  return `<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));margin-bottom:14px">
  <a class="card mint tile" href="#quran"><h2>আল-কুরআন</h2><div class="big-num">${s.qToday}<small> পৃষ্ঠা আজ</small></div><div class="hbar" style="grid-template-columns:minmax(0,1fr) 4em"><div class="track"><i style="width:${Math.round(s.qRead / 604 * 100)}%"></i></div><b>${s.qRead}/604</b></div><span class="note">পৃষ্ঠা ${RS.qPage} থেকে পড়া চালিয়ে যান</span></a>
  <a class="card peach tile" href="#hadith"><h2>হাদীস</h2><div class="big-num">${s.hToday}<small> আজ পড়েছেন</small></div><span class="note">মোট ${s.hRead}টি হাদীস পড়া হয়েছে</span></a>
  <a class="card rose tile" href="#duas"><h2>দোয়া ও জিকির</h2><div class="big-num">${s.dToday}<small> দোয়া · ${s.dhikr} জিকির</small></div><span class="note">তাসবীহ কাউন্টার সহ</span></a>
  <a class="card sand tile" href="#library"><h2>আমার লাইব্রেরি</h2><div class="big-num">${s.rToday}<small> বইয়ের পৃষ্ঠা আজ</small></div><span class="note">${s.books}টি PDF বই</span></a>
  </div>`;
}
function hotdCard() {
  return `<section class="card" id="hotd"><h2>আজকের হাদীস</h2><p class="note">লোড হচ্ছে…</p></section>`;
}
function vRead() {
  return `<div class="bar"><h1>পড়া<small>যা পড়বেন টিক দিন, আজকের হিসাব আর স্ট্রিকে যোগ হবে</small></h1></div>
  ${readCard()}${hotdCard()}
  <h2 class="sec">উৎস</h2>
  ${card('SOURCES', `<ul class="steps">
  <li>কুরআনের আরবি (উসমানী লিপি) ও বাংলা অনুবাদ: fawazahmed0/quran-api (বিনামূল্যে, খোলা)</li>
  <li>বাংলা তাফসীর (আবু বকর যাকারিয়া, আহসানুল বায়ান, ইবনে কাসীর, ফাতহুল মাজীদ): spa5k/tafsir_api (MIT), মূল উৎস QUL/Quran.com</li>
  <li>হাদীস (বাংলা ও আরবি): fawazahmed0/hadith-api (বিনামূল্যে, খোলা)</li>
  <li>দোয়া: কুরআন ও সহীহ হাদীস থেকে, প্রতিটির সূত্র দেওয়া আছে</li></ul>
  <p class="note">কপিরাইটযুক্ত বই (যেমন তাফসীরে সাঈদী, মাওদূদীর বই) অ্যাপে দেওয়া হয়নি। আপনার কাছে থাকা PDF "আমার লাইব্রেরি"তে যোগ করে পড়তে পারেন।</p>`, 'mint')}`;
}
async function loadHotd() {
  const box = $('#hotd'); if (!box) return;
  try {
    const j = await getJSON(SRC.hadith + '/editions/ben-nawawi.min.json');
    const hs = (j.hadiths || []).filter(h => h.text && h.text.trim());
    if (!hs.length) throw new Error('empty');
    const d = parse(today()), day = Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 864e5);
    const h = hs[day % hs.length], key = 'nawawi:' + h.hadithnumber, read = !!(get('hlog').read || {})[key];
    box.innerHTML = `<h2>আজকের হাদীস · ৪০ হাদীস (নববী) নং ${bnNum(h.hadithnumber)}</h2><p class="bn clamp">${esc(h.text)}</p>
      <label class="row" style="margin-top:8px"><input type="checkbox" data-hread="${esc(key)}" ${read ? 'checked' : ''}> পড়েছি</label>`;
  } catch (e) { box.innerHTML = `<h2>আজকের হাদীস</h2><p class="note">${offlineMsg}</p>`; }
}

/* ---------- Qur'an reader ---------- */
function vQuran() {
  const p = RS.qPage, ql = get('qlog'), read = Object.keys(ql.pages || {}).length, done = (ql.pages || {})[p];
  const x = get('day-' + today());
  return `<div class="bar"><h1>আল-কুরআন<small id="qsub">পৃষ্ঠা ${bnNum(p)} / ৬০৪</small></h1><a class="btn" href="#read">পড়ার পাতা</a></div>
  <section class="card qtools">
    <div class="row wrap"><button class="btn" data-qgo="-1" aria-label="আগের পৃষ্ঠা">‹ আগের</button><input class="num" id="qpage" type="number" min="1" max="604" inputmode="numeric" value="${p}" aria-label="পৃষ্ঠা নম্বর"><button class="btn" data-qgo="1" aria-label="পরের পৃষ্ঠা">পরের ›</button>
    <select class="btn" id="qsurah" aria-label="সূরা"><option>সূরা…</option></select><select class="btn" id="qjuz" aria-label="পারা"><option>পারা…</option></select></div>
    <div class="row wrap" style="margin-top:8px"><select class="btn" id="qtrans" aria-label="অনুবাদ"><option>অনুবাদ…</option></select>
    <select class="btn" id="qtaf" aria-label="তাফসীর">${TAFSIRS.map(([id, n]) => `<option value="${id}" ${id === RS.tafsir ? 'selected' : ''}>${n}</option>`).join('')}</select>
    <button class="btn sm" data-fs="-1" aria-label="ছোট লেখা">A−</button><button class="btn sm" data-fs="1" aria-label="বড় লেখা">A+</button></div>
    <div class="hbar" style="grid-template-columns:minmax(0,7em) minmax(0,1fr) 5em;margin-top:10px"><span>খতম</span><div class="track"><i id="qbar" style="width:${Math.round(read / 604 * 100)}%"></i></div><b id="qread">${read}/604</b></div>
    <p class="note" style="margin:0">আজ <b id="qtoday">${num(x.quran)}</b> পৃষ্ঠা পড়েছেন। বাম-ডানে সোয়াইপ করে পৃষ্ঠা বদলান।</p>
  </section>
  <div id="qbody" style="--qfs:${RS.fs}"><p class="note">লোড হচ্ছে…</p></div>
  <div class="row wrap qfoot"><button class="btn ${done ? '' : 'pri'}" id="qmark">${done ? 'পৃষ্ঠা ' + bnNum(p) + ' পড়া হয়েছে ✓ (বাতিল)' : 'পৃষ্ঠা ' + bnNum(p) + ' পড়া শেষ'}</button><button class="btn" data-qgo="1">পরের পৃষ্ঠা ›</button></div>`;
}
async function loadQuran() {
  const body = $('#qbody'); if (!body) return;
  const p = RS.qPage;
  try {
    const [info, tid, tlist] = await Promise.all([qInfo(), transId(), transEditions()]);
    const sel = (id, html) => { const e = $('#' + id); if (e) e.innerHTML = html; };
    sel('qsurah', '<option value="">সূরা…</option>' + info.ch.map(c => `<option value="${c.start}">${c.n}. ${esc(c.name)} (${esc(c.ar)})</option>`).join(''));
    sel('qjuz', '<option value="">পারা…</option>' + Object.keys(info.juz).map(j => `<option value="${info.juz[j]}">পারা ${bnNum(j)}</option>`).join(''));
    sel('qtrans', tlist.map(e => `<option value="${esc(e.id)}" ${e.id === tid ? 'selected' : ''}>অনুবাদ: ${esc(e.author)}</option>`).join(''));
    const [ar, bn] = await Promise.all([
      getJSON(`${SRC.quran}/editions/${ARABIC_ED}/pages/${p}.min.json`),
      getJSON(`${SRC.quran}/editions/${tid}/pages/${p}.min.json`),
    ]);
    if (RS.qPage !== p || !document.body.contains(body)) return;
    const bnMap = new Map((bn.pages || []).map(v => [v.chapter + ':' + v.verse, v.text]));
    const surahs = new Set();
    let html = '';
    for (const v of ar.pages || []) {
      surahs.add(v.chapter);
      if (v.verse === 1) {
        const c = info.ch[v.chapter - 1];
        html += `<div class="surah-head"><div class="ar">${esc(c.ar)}</div><div>${c.n}. ${esc(c.name)} · ${esc(c.en)} · ${bnNum(c.count)} আয়াত</div></div>`;
        if (v.chapter !== 1 && v.chapter !== 9) html += `<p class="ar bism" lang="ar" dir="rtl">بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ</p>`;
      }
      const k = v.chapter + '-' + v.verse;
      html += `<article class="ayah"><div class="ar" lang="ar" dir="rtl">${esc(v.text)} <span class="ayn">${arNum(v.verse)}</span></div>
        <p class="bn">${esc(bnMap.get(v.chapter + ':' + v.verse) || '')}</p>
        <div class="row"><span class="note">${v.chapter}:${v.verse}</span><button class="btn sm" data-taf="${v.chapter}:${v.verse}" aria-expanded="false">তাফসীর</button></div>
        <div class="taf hide" id="t${k}"></div></article>`;
    }
    body.innerHTML = html || `<p class="note">এই পৃষ্ঠায় কিছু পাওয়া যায়নি।</p>`;
    const names = [...surahs].map(n => info.ch[n - 1].name).join(', ');
    const sub = $('#qsub'); if (sub) sub.textContent = `পৃষ্ঠা ${bnNum(p)} / ৬০৪ · পারা ${bnNum(info.pageJuz[p] || '')} · ${names}`;
  } catch (e) {
    body.innerHTML = `<p class="note">${offlineMsg}</p><button class="btn" data-qretry>আবার চেষ্টা</button>`;
  }
}
async function toggleTafsir(key, btn) {
  const [s, a] = key.split(':').map(Number), box = $('#t' + s + '-' + a);
  if (!box) return;
  if (!box.classList.contains('hide')) { box.classList.add('hide'); btn.setAttribute('aria-expanded', 'false'); return; }
  box.classList.remove('hide'); btn.setAttribute('aria-expanded', 'true');
  box.textContent = 'তাফসীর লোড হচ্ছে…';
  const ed = RS.tafsir, label = (TAFSIRS.find(t => t[0] === ed) || ['', ''])[1];
  try {
    const j = await getJSON(`${SRC.tafsir}/${ed}/${s}.json`);
    const list = Array.isArray(j) ? j : (j.ayahs || []);
    const it = list.find(x => +x.ayah === a);
    box.textContent = it && it.text && it.text.trim() ? it.text : 'এই আয়াতের আলাদা তাফসীর নেই। আগের বা পরের আয়াতের তাফসীরে একসাথে আলোচনা থাকতে পারে।';
    const src = document.createElement('div'); src.className = 'note'; src.style.marginTop = '8px'; src.textContent = '— ' + label;
    box.appendChild(src);
  } catch (e) { box.textContent = offlineMsg; }
}
function qGo(p) {
  p = Math.max(1, Math.min(604, Math.round(p) || 1));
  if (p === RS.qPage) return;
  anim = p > RS.qPage ? 'slide-r' : 'slide-l';
  RS.qPage = p; saveRS(); render(); scrollTo(0, 0);
}
function toggleQPage() {
  const p = RS.qPage, t = today(), was = (get('qlog').pages || {})[p];
  if (was) { edit('qlog', d => { if (d.pages) delete d.pages[p]; }); if (was === t) bumpDay('quran', -1); }
  else { edit('qlog', d => { d.pages = d.pages || {}; d.pages[p] = t; d.last = p; }); bumpDay('quran', 1); }
  const done = !was, read = Object.keys(get('qlog').pages || {}).length, b = $('#qmark');
  if (b) { b.textContent = done ? `পৃষ্ঠা ${bnNum(p)} পড়া হয়েছে ✓ (বাতিল)` : `পৃষ্ঠা ${bnNum(p)} পড়া শেষ`; b.classList.toggle('pri', !done); }
  const bar = $('#qbar'); if (bar) bar.style.width = Math.round(read / 604 * 100) + '%';
  const r = $('#qread'); if (r) r.textContent = read + '/604';
  const td = $('#qtoday'); if (td) td.textContent = num(get('day-' + t).quran);
}

/* ---------- Hadith ---------- */
function vHadith() {
  const hl = get('hlog').read || {};
  if (!RS.hBook) {
    const counts = {}; for (const k in hl) { const b = k.split(':')[0]; counts[b] = (counts[b] || 0) + 1; }
    return `<div class="bar"><h1>হাদীস<small>আজ ${num(get('day-' + today()).hadith)}টি পড়েছেন · মোট ${Object.keys(hl).length}টি</small></h1><a class="btn" href="#read">পড়ার পাতা</a></div>
    ${hotdCard()}<h2 class="sec">সংকলন</h2>
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr))">${HBOOKS.map(([id, n]) => `<button class="card tile book" data-hbook="${id}"><h2>${n}</h2><span class="note">${counts[id] ? counts[id] + 'টি পড়েছেন' : 'শুরু করুন'}</span></button>`).join('')}</div>
    <p class="note" style="margin-top:12px">বাংলা অনুবাদ ও আরবি: fawazahmed0/hadith-api। বুখারীর বাংলা লেখায় কখনো অনুচ্ছেদের আরবি শিরোনামও থাকে।</p>`;
  }
  const bn = (HBOOKS.find(b => b[0] === RS.hBook) || ['', RS.hBook])[1];
  return `<div class="bar"><h1>${esc(bn)}<small id="hsecname">অধ্যায় ${bnNum(RS.hSec)}</small></h1><button class="btn" data-hbook="">সব সংকলন</button></div>
  <section class="card qtools"><div class="row wrap"><button class="btn" data-hsec="-1">‹ আগের অধ্যায়</button><input class="num" id="hsec" type="number" min="0" inputmode="numeric" value="${RS.hSec}" aria-label="অধ্যায় নম্বর"><button class="btn" data-hsec="1">পরের অধ্যায় ›</button>
  <label class="row" style="margin-left:6px"><input type="checkbox" id="har" ${RS.hAr ? 'checked' : ''}> আরবি দেখান</label></div></section>
  <div id="hbody"><p class="note">লোড হচ্ছে…</p></div>
  <div class="row wrap qfoot"><button class="btn pri" data-hsec="1">পরের অধ্যায় ›</button></div>`;
}
async function loadHadith() {
  const body = $('#hbody'); if (!body) return;
  const b = RS.hBook, s = RS.hSec;
  try {
    const j = await getJSON(`${SRC.hadith}/editions/ben-${b}/sections/${s}.min.json`);
    let arMap = null;
    if (RS.hAr) { try { const a = await getJSON(`${SRC.hadith}/editions/ara-${b}/sections/${s}.min.json`); arMap = new Map((a.hadiths || []).map(h => [h.hadithnumber, h.text])); } catch (e) { arMap = null; } }
    if (RS.hBook !== b || RS.hSec !== s || !document.body.contains(body)) return;
    const name = Object.values((j.metadata && j.metadata.section) || {})[0] || '';
    const sn = $('#hsecname'); if (sn) sn.textContent = `অধ্যায় ${bnNum(s)}${name ? ' · ' + name : ''}`;
    const hl = get('hlog').read || {};
    const hs = (j.hadiths || []).filter(h => h.text && h.text.trim());
    body.innerHTML = hs.length ? hs.map(h => {
      const key = b + ':' + h.hadithnumber, g = (h.grades || []).map(x => x.grade).filter(Boolean).join(', ');
      const ar = arMap && arMap.get(h.hadithnumber);
      return `<article class="card hadith"><div class="row" style="justify-content:space-between"><b>হাদীস নং ${bnNum(h.hadithnumber)}</b>${g ? `<span class="chip">${esc(g)}</span>` : ''}</div>
      ${ar ? `<div class="ar small" lang="ar" dir="rtl">${esc(ar)}</div>` : ''}<p class="bn">${esc(h.text)}</p>
      <label class="row"><input type="checkbox" data-hread="${esc(key)}" ${hl[key] ? 'checked' : ''}> পড়েছি</label></article>`;
    }).join('') : `<p class="note">এই অধ্যায়ে কোনো হাদীস নেই। পরের অধ্যায়ে যান।</p>`;
  } catch (e) {
    body.innerHTML = e && e.status === 404
      ? `<p class="note">অধ্যায় ${bnNum(s)} পাওয়া যায়নি। এটি হয়তো বইয়ের শেষ, অথবা এই নম্বরের অধ্যায় নেই।</p><button class="btn" data-hsec="-1">‹ আগের অধ্যায়</button>`
      : `<p class="note">${offlineMsg}</p><button class="btn" data-hretry>আবার চেষ্টা</button>`;
  }
}
function toggleHadith(key, on) {
  const t = today(), was = (get('hlog').read || {})[key];
  if (on && !was) { edit('hlog', d => { d.read = d.read || {}; d.read[key] = t; }); bumpDay('hadith', 1); }
  else if (!on && was) { edit('hlog', d => { if (d.read) delete d.read[key]; }); if (was === t) bumpDay('hadith', -1); }
  document.querySelectorAll('[data-hread]').forEach(c => { if (c.dataset.hread === key) c.checked = on; });
}

/* ---------- Duas and tasbih ---------- */
function vDuas() {
  const x = get('day-' + today()), done = x.duas || {}, cats = [['all', 'সব'], ...DUA_CATS];
  const list = DUAS.filter(d => RS.duaCat === 'all' || d.c === RS.duaCat);
  const pct = Math.min(100, Math.round(RS.tNow / RS.tTarget * 100));
  return `<div class="bar"><h1>দোয়া ও জিকির<small>আজ ${Object.values(done).filter(Boolean).length}টি দোয়া পড়েছেন · জিকির ${num(x.dhikr)}</small></h1><a class="btn" href="#read">পড়ার পাতা</a></div>
  <section class="card tasbih"><h2>তাসবীহ কাউন্টার</h2>
    <button class="tap" id="ttap" style="--p:${pct}%" aria-label="গণনা করুন"><span id="tnow">${RS.tNow}</span><small>/ ${RS.tTarget}</small></button>
    <div class="row wrap" style="justify-content:center;margin-top:10px">${[33, 99, 100, 1000].map(n => `<button class="btn sm ${n === RS.tTarget ? 'pri' : ''}" data-ttarget="${n}">${bnNum(n)}</button>`).join('')}<button class="btn sm" id="treset">আবার শুরু</button></div>
    <p class="note" style="text-align:center;margin:8px 0 0">আজ মোট জিকির: <b id="tday">${num(x.dhikr)}</b></p></section>
  <div class="row wrap" style="margin:14px 0">${cats.map(([id, n]) => `<button class="btn sm ${RS.duaCat === id ? 'pri' : ''}" data-dcat="${id}">${n}</button>`).join('')}</div>
  <div class="stack">${list.map(d => `<article class="card dua"><div class="row" style="justify-content:space-between"><h2 style="margin:0">${esc(d.t)}</h2><label class="row note"><input type="checkbox" data-dua="${d.id}" ${done[d.id] ? 'checked' : ''}> আজ পড়েছি</label></div>
    ${d.q ? `<div class="ar" lang="ar" dir="rtl" data-q="${d.q.join(',')}">…</div><p class="bn" data-qbn="${d.q.join(',')}"></p>` : `<div class="ar" lang="ar" dir="rtl">${esc(d.ar)}</div><p class="bn">${esc(d.bn)}</p>`}
    <p class="note" style="margin:0">সূত্র: ${esc(d.ref)}</p></article>`).join('')}</div>`;
}
async function loadDuaVerses() {
  const els = [...document.querySelectorAll('[data-q]')];
  if (!els.length) return;
  let tid; try { tid = await transId(); } catch (e) { tid = 'ben-muhiuddinkhan'; }
  const verse = async (ed, s, a) => { const j = await getJSON(`${SRC.quran}/editions/${ed}/${s}/${a}.min.json`); return j.text || (j.chapter && j.chapter[0] && j.chapter[0].text) || ''; };
  // Short surahs (50 onward) come as one small file, so a whole surah is one request, not one per ayah.
  const range = async (ed, s, ayat) => {
    if (ayat.length > 1 && s >= 50) {
      const j = await getJSON(`${SRC.quran}/editions/${ed}/${s}.min.json`);
      const by = {}; (j.chapter || []).forEach(v => { by[v.verse] = v.text; });
      return ayat.map(i => by[i] || '');
    }
    const out = [];
    for (const i of ayat) out.push(await verse(ed, s, i));
    return out;
  };
  const one = async el => {
    const [s, a, b] = el.dataset.q.split(',').map(Number), ayat = [];
    for (let i = a; i <= b; i++) ayat.push(i);
    try {
      const ar = await range(ARABIC_ED, s, ayat);
      el.innerHTML = ayat.map((i, k) => `${esc(ar[k])} <span class="ayn">${arNum(i)}</span>`).join(' ');
      const bn = await range(tid, s, ayat);
      const p = document.querySelector(`[data-qbn="${el.dataset.q}"]`); if (p) p.textContent = bn.join(' ');
    } catch (e) { el.textContent = offlineMsg; el.removeAttribute('dir'); }
  };
  // A few at a time, so the free sources are not hit with dozens of requests at once.
  const queue = els.slice();
  await Promise.all([0, 1, 2, 3].map(async () => { while (queue.length) await one(queue.shift()); }));
}
function tasbihTap() {
  RS.tNow++; saveRS(); bumpDay('dhikr', 1);
  const n = $('#tnow'); if (n) n.textContent = RS.tNow;
  const d = $('#tday'); if (d) d.textContent = num(get('day-' + today()).dhikr);
  const b = $('#ttap'); if (b) b.style.setProperty('--p', Math.min(100, Math.round(RS.tNow / RS.tTarget * 100)) + '%');
  try { if (navigator.vibrate) navigator.vibrate(RS.tNow === RS.tTarget ? [60, 40, 60] : 8); } catch (e) { /* no vibration */ }
  if (RS.tNow === RS.tTarget && b) b.classList.add('full');
}

/* ---------- My library (PDF) ---------- */
const fileDB = async (mode, fn) => { const d = await idb(); return new Promise((ok, no) => { const t = d.transaction('files', mode), r = fn(t.objectStore('files')); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); };
const filePut = (id, blob) => fileDB('readwrite', s => s.put(blob, id));
const fileGet = id => fileDB('readonly', s => s.get(id));
const fileDel = id => fileDB('readwrite', s => s.delete(id));
let pdfjsP = null;
function loadPdfJs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  if (pdfjsP) return pdfjsP;
  pdfjsP = new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = SRC.pdfjs + 'pdf.min.js';
    s.onload = async () => {
      try {
        const w = await fetch(SRC.pdfjs + 'pdf.worker.min.js').then(r => r.text());
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([w], { type: 'text/javascript' }));
      } catch (e) { window.pdfjsLib.GlobalWorkerOptions.workerSrc = SRC.pdfjs + 'pdf.worker.min.js'; }
      ok(window.pdfjsLib);
    };
    s.onerror = () => { pdfjsP = null; no(new Error('pdf.js did not load')); };
    document.head.appendChild(s);
  });
  return pdfjsP;
}
const libBook = id => (get('lib').books || []).find(b => b.id === id);
function vLibrary() {
  const books = get('lib').books || [];
  return `<div class="bar"><h1>আমার লাইব্রেরি<small>আপনার নিজের PDF বই, শুধু এই ডিভাইসে থাকে</small></h1><a class="btn" href="#read">পড়ার পাতা</a></div>
  <section class="card mint"><div class="row wrap"><label class="btn pri" style="display:inline-grid;place-items:center">PDF বই যোগ করুন<input type="file" id="pdfadd" accept="application/pdf,.pdf" multiple class="hide"></label><span class="note" id="libmsg">বইয়ের প্রতিটি পাতা পড়ে টিক দিলে আজকের "বই পড়া" হিসাবে যোগ হবে।</span></div></section>
  <div class="stack" style="margin-top:14px">${books.length ? books.map(b => {
    const r = Object.keys(b.read || {}).length, p = num(b.pages);
    return `<article class="card"><div class="row" style="justify-content:space-between;flex-wrap:wrap"><h2 style="margin:0;font-size:16px;letter-spacing:0">${esc(b.name)}${b.done ? ' ✓' : ''}</h2><span class="note">${p ? p + ' পৃষ্ঠা' : ''}</span></div>
      <div class="hbar" style="grid-template-columns:minmax(0,1fr) 5.5em"><div class="track"><i style="width:${p ? Math.round(r / p * 100) : 0}%"></i></div><b>${r}/${p || '?'}</b></div>
      <div class="row wrap"><button class="btn sm pri" data-popen="${b.id}">${r ? 'পৃষ্ঠা ' + bnNum(b.last || 1) + ' থেকে পড়ুন' : 'পড়া শুরু করুন'}</button><button class="btn sm" data-pdel="${b.id}">মুছে ফেলুন</button></div></article>`;
  }).join('') : '<p class="note">এখনো কোনো বই নেই। আপনার কাছে থাকা PDF যোগ করুন, যেমন তাফসীর বা অন্য কোনো বই।</p>'}</div>
  <h2 class="sec">বিনামূল্যের অনলাইন লাইব্রেরি</h2>
  <section class="card">${FREE_LIBS.map(([n, u, d]) => `<p style="margin:6px 0"><a href="${u}" target="_blank" rel="noopener" style="color:var(--sage-d);font-weight:700">${esc(n)}</a> <span class="note">· ${esc(d)}</span></p>`).join('')}
  <p class="note">এসব সাইট থেকে ডাউনলোড করা PDF এখানে যোগ করে পড়তে পারেন। কপিরাইটযুক্ত বই (যেমন তাফসীরে সাঈদী বা মাওদূদীর বই) শুধু আপনার নিজের বৈধ কপি যোগ করুন। ব্যাকআপ ফাইলে PDF থাকে না, শুধু পড়ার হিসাব থাকে।</p></section>`;
}
async function addPdfs(files) {
  const msg = t => { const m = $('#libmsg'); if (m) m.textContent = t; };
  let added = 0;
  for (const f of files) {
    if (!/pdf/i.test(f.type) && !/\.pdf$/i.test(f.name)) continue;
    const id = 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    try {
      msg('যোগ হচ্ছে: ' + f.name);
      await filePut(id, f);
      let pages = 0;
      try { const lib = await loadPdfJs(); const doc = await lib.getDocument({ data: await f.arrayBuffer() }).promise; pages = doc.numPages; doc.destroy(); } catch (e) { pages = 0; }
      edit('lib', d => { d.books = d.books || []; d.books.push({ id, name: f.name.replace(/\.pdf$/i, ''), size: f.size, pages, read: {}, last: 1, added: today() }); });
      added++;
    } catch (e) { msg('এই ফাইল রাখা যায়নি: ' + f.name + ' (ডিভাইসে জায়গা কম থাকতে পারে)'); }
  }
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) { /* optional */ }
  if (added) { render(); const m = $('#libmsg'); if (m) m.textContent = added + 'টি বই যোগ হয়েছে।'; }
}
async function deleteBook(id, btn) {
  if (btn.dataset.sure !== '1') { btn.dataset.sure = '1'; btn.textContent = 'নিশ্চিত? আবার চাপুন'; btn.classList.add('danger'); return; }
  try { await fileDel(id); } catch (e) { /* file may already be gone */ }
  edit('lib', d => { d.books = (d.books || []).filter(b => b.id !== id); });
  render();
}
function vPdf() {
  const b = libBook(RS.pdf);
  if (!b) return `<div class="bar"><h1>বইটি পাওয়া যায়নি</h1><a class="btn" href="#library">লাইব্রেরি</a></div>`;
  const p = RS.pdfPage, done = (b.read || {})[p];
  return `<div class="bar"><h1 style="font-size:clamp(22px,3.4vw,32px)">${esc(b.name)}<small id="psub">পৃষ্ঠা ${bnNum(p)}${b.pages ? ' / ' + bnNum(b.pages) : ''}</small></h1><a class="btn" href="#library">লাইব্রেরি</a></div>
  <section class="card qtools"><div class="row wrap"><button class="btn" data-pgo="-1">‹ আগের</button><input class="num" id="ppage" type="number" min="1" max="${b.pages || 9999}" value="${p}" aria-label="পৃষ্ঠা নম্বর"><button class="btn" data-pgo="1">পরের ›</button>
  <button class="btn sm" data-pzoom="-1" aria-label="ছোট করুন">−</button><button class="btn sm" data-pzoom="1" aria-label="বড় করুন">+</button></div></section>
  <div id="pwrap" class="pdfwrap"><p class="note">বই খোলা হচ্ছে…</p></div>
  <div class="row wrap qfoot"><button class="btn ${done ? '' : 'pri'}" id="pmark">${done ? 'পৃষ্ঠা ' + bnNum(p) + ' পড়া হয়েছে ✓ (বাতিল)' : 'পৃষ্ঠা ' + bnNum(p) + ' পড়া শেষ'}</button><button class="btn" data-pgo="1">পরের পৃষ্ঠা ›</button><button class="btn sm" id="pfinish">${b.done ? 'বই শেষ ✓' : 'পুরো বই শেষ করেছি'}</button></div>`;
}
let _pdfDoc = null, _pdfId = '', _pdfTask = null;
async function loadPdf() {
  const wrap = $('#pwrap'), b = libBook(RS.pdf); if (!wrap || !b) return;
  try {
    const lib = await loadPdfJs();
    if (_pdfId !== b.id || !_pdfDoc) {
      const blob = await fileGet(b.id);
      if (!blob) { wrap.innerHTML = '<p class="note">এই ডিভাইসে বইয়ের ফাইলটি নেই। লাইব্রেরি থেকে মুছে আবার যোগ করুন।</p>'; return; }
      if (_pdfDoc) { try { _pdfDoc.destroy(); } catch (e) { /* ignore */ } }
      _pdfDoc = await lib.getDocument({ data: await blob.arrayBuffer() }).promise; _pdfId = b.id;
      if (!b.pages) edit('lib', d => { const x = (d.books || []).find(y => y.id === b.id); if (x) x.pages = _pdfDoc.numPages; });
    }
    const n = Math.max(1, Math.min(_pdfDoc.numPages, RS.pdfPage));
    const page = await _pdfDoc.getPage(n);
    if (!document.body.contains(wrap)) return;
    const w = Math.max(280, wrap.clientWidth), base = page.getViewport({ scale: 1 });
    const cssScale = (w / base.width) * RS.pdfZoom, dpr = Math.min(3, window.devicePixelRatio || 1);
    const vp = page.getViewport({ scale: cssScale * dpr });
    const c = document.createElement('canvas'); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
    c.style.width = Math.floor(vp.width / dpr) + 'px'; c.style.height = Math.floor(vp.height / dpr) + 'px';
    if (_pdfTask) { try { _pdfTask.cancel(); } catch (e) { /* ignore */ } }
    _pdfTask = page.render({ canvasContext: c.getContext('2d'), viewport: vp });
    await _pdfTask.promise; _pdfTask = null;
    wrap.replaceChildren(c);
    if (b.last !== n) edit('lib', d => { const x = (d.books || []).find(y => y.id === b.id); if (x) x.last = n; });
  } catch (e) {
    if (e && e.name === 'RenderingCancelledException') return;
    wrap.innerHTML = `<p class="note">বইটি খোলা যায়নি। প্রথমবার খুলতে ইন্টারনেট লাগে (PDF দেখার টুল নামাতে), পরে অফলাইনেও চলে।</p><button class="btn" data-pretry>আবার চেষ্টা</button>`;
  }
}
function pGo(p) {
  const b = libBook(RS.pdf); if (!b) return;
  p = Math.max(1, Math.min(b.pages || 9999, Math.round(p) || 1));
  if (p === RS.pdfPage) return;
  anim = p > RS.pdfPage ? 'slide-l' : 'slide-r';
  RS.pdfPage = p; saveRS(); render(); scrollTo(0, 0);
}
function togglePdfPage() {
  const b = libBook(RS.pdf); if (!b) return;
  const p = RS.pdfPage, t = today(), was = (b.read || {})[p];
  edit('lib', d => { const x = (d.books || []).find(y => y.id === b.id); if (!x) return; x.read = x.read || {}; if (was) delete x.read[p]; else x.read[p] = t; });
  if (was) { if (was === t) bumpDay('read', -1); } else bumpDay('read', 1);
  const btn = $('#pmark'); if (btn) { btn.textContent = !was ? `পৃষ্ঠা ${bnNum(p)} পড়া হয়েছে ✓ (বাতিল)` : `পৃষ্ঠা ${bnNum(p)} পড়া শেষ`; btn.classList.toggle('pri', !!was); }
}
function finishBook() {
  const b = libBook(RS.pdf); if (!b || b.done) return;
  edit('lib', d => { const x = (d.books || []).find(y => y.id === b.id); if (x) x.done = today(); });
  edit('goals', d => { d.books = (d.books || []).filter(x => x && (x.text || '').trim()); const have = d.books.find(x => x.text === b.name); if (have) have.done = true; else d.books.push({ text: b.name, done: true }); });
  const btn = $('#pfinish'); if (btn) btn.textContent = 'বই শেষ ✓ (লক্ষ্যে যোগ হয়েছে)';
}

/* ---------- hooks called by app.js ---------- */
function afterRender(r) {
  if (r === 'quran') loadQuran();
  else if (r === 'hadith') { if (RS.hBook) loadHadith(); else loadHotd(); }
  else if (r === 'duas') loadDuaVerses();
  else if (r === 'pdf') loadPdf();
  else if (r === 'read' || r === 'dashboard') loadHotd();
}
function onSwipe(r, left) {
  if (r === 'quran') { qGo(RS.qPage + (left ? -1 : 1)); return true; } // right-to-left book: swipe right for the next page
  if (r === 'pdf') { pGo(RS.pdfPage + (left ? 1 : -1)); return true; }
  return false;
}
function readerClick(t) {
  if (t.dataset.qgo) { qGo(RS.qPage + +t.dataset.qgo); return true; }
  if (t.id === 'qmark') { toggleQPage(); return true; }
  if (t.dataset.taf) { toggleTafsir(t.dataset.taf, t); return true; }
  if (t.dataset.fs) { RS.fs = Math.max(0.8, Math.min(1.8, Math.round((RS.fs + 0.1 * t.dataset.fs) * 10) / 10)); saveRS(); const q = $('#qbody'); if (q) q.style.setProperty('--qfs', RS.fs); return true; }
  if (t.hasAttribute('data-qretry')) { loadQuran(); return true; }
  if (t.dataset.hbook !== undefined) { RS.hBook = t.dataset.hbook; RS.hSec = 1; saveRS(); anim = 'anim'; render(); scrollTo(0, 0); return true; }
  if (t.dataset.hsec) { RS.hSec = Math.max(0, RS.hSec + +t.dataset.hsec); saveRS(); render(); scrollTo(0, 0); return true; }
  if (t.hasAttribute('data-hretry')) { loadHadith(); return true; }
  if (t.dataset.dcat) { RS.duaCat = t.dataset.dcat; saveRS(); render(); return true; }
  if (t.id === 'ttap') { tasbihTap(); return true; }
  if (t.dataset.ttarget) { RS.tTarget = +t.dataset.ttarget; RS.tNow = 0; saveRS(); render(); return true; }
  if (t.id === 'treset') { RS.tNow = 0; saveRS(); render(); return true; }
  if (t.dataset.popen) { RS.pdf = t.dataset.popen; const b = libBook(RS.pdf); RS.pdfPage = (b && b.last) || 1; RS.pdfZoom = 1; saveRS(); location.hash = 'pdf'; return true; }
  if (t.dataset.pdel) { deleteBook(t.dataset.pdel, t); return true; }
  if (t.dataset.pgo) { pGo(RS.pdfPage + +t.dataset.pgo); return true; }
  if (t.dataset.pzoom) { RS.pdfZoom = Math.max(0.6, Math.min(3, Math.round((RS.pdfZoom + 0.25 * t.dataset.pzoom) * 100) / 100)); saveRS(); loadPdf(); return true; }
  if (t.id === 'pmark') { togglePdfPage(); return true; }
  if (t.id === 'pfinish') { finishBook(); return true; }
  if (t.hasAttribute('data-pretry')) { pdfjsP = null; loadPdf(); return true; }
  return false;
}
function readerChange(t) {
  if (t.dataset.hread) { toggleHadith(t.dataset.hread, t.checked); return true; }
  if (t.dataset.dua) { const id = t.dataset.dua; edit('day-' + today(), d => { d.duas = d.duas || {}; if (t.checked) d.duas[id] = true; else delete d.duas[id]; }); return true; }
  if (t.id === 'qpage') { qGo(+t.value); return true; }
  if (t.id === 'qsurah' || t.id === 'qjuz') { if (t.value) qGo(+t.value); return true; }
  if (t.id === 'qtrans') { RS.trans = t.value; saveRS(); loadQuran(); return true; }
  if (t.id === 'qtaf') { RS.tafsir = t.value; saveRS(); document.querySelectorAll('.taf').forEach(x => { x.classList.add('hide'); x.textContent = ''; }); document.querySelectorAll('[data-taf]').forEach(x => x.setAttribute('aria-expanded', 'false')); return true; }
  if (t.id === 'hsec') { RS.hSec = Math.max(0, Math.round(+t.value) || 1); saveRS(); render(); return true; }
  if (t.id === 'har') { RS.hAr = t.checked; saveRS(); loadHadith(); return true; }
  if (t.id === 'pdfadd' && t.files && t.files.length) { addPdfs([...t.files]); return true; }
  if (t.id === 'ppage') { pGo(+t.value); return true; }
  return false;
}
