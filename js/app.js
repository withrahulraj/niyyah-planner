/* Niyyah planner: core app.
   Storage, planner pages (dashboard, today, week, goals, year, history, backup),
   rendering and events. Reading features live in js/reader.js, dua texts in js/duas.js.
   Plain browser script (no build step). Top-level names are shared with the other scripts. */
'use strict';
const P=[['f','Fajr'],['d','Dhuhr'],['a','Asr'],['m','Maghrib'],['i','Isha']];
const BAL=[['body','Move my body'],['family','Strengthen family ties'],['help','Help someone'],['rest','Make time to rest']];
const DEF_HABITS=[{id:'h1',name:'Morning & evening adhkar',target:7},{id:'h2',name:'Read Qur\'an',target:7},{id:'h3',name:'Exercise',target:4},{id:'h4',name:'No phone after Isha',target:5}];
const DN=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const LS='niyyah-planner.v1',VERSION='3.1.0';
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad=n=>String(n).padStart(2,'0');
const ymd=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const parse=s=>{const[y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d)};
const addD=(s,n)=>{const d=parse(s);d.setDate(d.getDate()+n);return ymd(d)};
const today=()=>ymd(new Date());
const clone=o=>JSON.parse(JSON.stringify(o));
const fmt=(s,o)=>parse(s).toLocaleDateString('en-GB',o||{weekday:'long',day:'numeric',month:'long',year:'numeric'});
let hijriF=null;try{hijriF=new Intl.DateTimeFormat('en-GB-u-ca-islamic-umalqura',{day:'numeric',month:'long',year:'numeric'})}catch(e){}
const hijri=s=>{try{return hijriF?hijriF.format(parse(s)):''}catch(e){return ''}};

/* ---------- local state ---------- */
let S={docs:{},dirty:{},lastExport:0};
try{const r=JSON.parse(localStorage.getItem(LS)||'null');if(r&&r.docs)S=Object.assign(S,r)}catch(e){}
let lsOk=true;
function saveLocal(){try{localStorage.setItem(LS,JSON.stringify(S));lsOk=true}catch(e){lsOk=false}}
function defDoc(id){
  if(id==='settings')return{habits:clone(DEF_HABITS),weekStart:0};
  if(id==='qlog')return{pages:{},last:0};
  if(id==='hlog')return{read:{}};
  if(id==='lib')return{books:[]};
  if(id==='rem')return defRem();
  if(id==='goals')return{booksTarget:12,books:[],readDaily:'',quranDaily:'',custom:[]};
  if(id.startsWith('year-'))return{intention:'',word:'',areas:{},months:{}};
  if(id.startsWith('day-'))return{intention:'',salah:{},quran:'',read:'',tasks:[],habits:{},balance:{},jumuah:{},grateful:'',win:'',improve:'',notes:''};
  return{intention:'',deen:'',quran:'',top:[],second:[],todo:[],follow:[],notes:'',win:'',improve:''};
}
const get=id=>S.docs[id]||defDoc(id);
const settings=()=>get('settings');
const habits=()=>(settings().habits||[]).filter(h=>h&&h.id);
function setPath(o,path,v){const k=path.split('.');let c=o;for(let i=0;i<k.length-1;i++){const n=k[i+1];if(c[k[i]]==null||typeof c[k[i]]!=='object')c[k[i]]=/^\d+$/.test(n)?[]:{};c=c[k[i]]}c[k[k.length-1]]=v}
function getPath(o,path){return path.split('.').reduce((c,k)=>c==null?undefined:c[k],o)}
function edit(id,fn){const d=clone(get(id));fn(d);d.t=Date.now();S.docs[id]=d;S.dirty[id]=1;saveLocal();schedule(id);setSync()}
const wkStart=s=>{const ws=+settings().weekStart||0;const d=parse(s);d.setDate(d.getDate()-((d.getDay()-ws+7)%7));return ymd(d)};

/* ---------- storage: this device + optional auto-backup folder ---------- */
let col=null,ready=true;
try{navigator.storage&&navigator.storage.persist&&navigator.storage.persist().then(v=>{S.persisted=v;saveLocal()})}catch(e){}
function setSync(){const el=$('#sync');if(!el)return;
  el.textContent=!lsOk?'Not saving: storage blocked':abState==='on'?'Saved · auto-backup on':abState==='paused'?'Saved · auto-backup paused':'Saved on this device'}
function schedule(){S.dirty={};clearTimeout(abTimer);abTimer=setTimeout(autoBackup,4000)}
/* IndexedDB keeps the chosen backup folder between visits (Chrome/Edge on computers) */
const idb=()=>new Promise((ok,no)=>{const r=indexedDB.open('niyyah-planner',2);r.onupgradeneeded=()=>{const d=r.result;if(!d.objectStoreNames.contains('kv'))d.createObjectStore('kv');if(!d.objectStoreNames.contains('files'))d.createObjectStore('files')};r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
const kv=async(k,v)=>{const d=await idb();return new Promise((ok,no)=>{const t=d.transaction('kv',v===undefined?'readonly':'readwrite'),st=t.objectStore('kv'),r=v===undefined?st.get(k):v===null?st.delete(k):st.put(v,k);r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)})};
let abDir=null,abState='off',abTimer=0,abLast=0;
const abSupported='showDirectoryPicker' in window;
async function abInit(){if(!abSupported)return;try{abDir=await kv('backupDir');if(!abDir)return;const p=await abDir.queryPermission({mode:'readwrite'});abState=p==='granted'?'on':'paused';if(abState==='on')autoBackup()}catch(e){abDir=null;abState='off'}setSync();if(route()==='backup')render()}
async function writeFile(dir,name,text){const fh=await dir.getFileHandle(name,{create:true});const w=await fh.createWritable();await w.write(text);await w.close()}
async function autoBackup(){if(!abDir||abState!=='on')return;try{const t=backupText();await writeFile(abDir,'niyyah-backup-latest.json',t);await writeFile(abDir,'niyyah-backup-'+today()+'.json',t);abLast=Date.now();S.lastAuto=abLast;S.lastExport=abLast;saveLocal()}catch(e){abState='paused'}setSync()}
async function abPick(){try{const d=await window.showDirectoryPicker({id:'niyyah-backup',mode:'readwrite'});abDir=d;await kv('backupDir',d);abState='on';await autoBackup();render();msg('Auto-backup is on. A fresh copy is written to that folder every time you make changes.')}catch(e){if(e&&e.name!=='AbortError')msg('Could not use that folder: '+(e.message||e))}}
async function abResume(){try{const p=await abDir.requestPermission({mode:'readwrite'});abState=p==='granted'?'on':'paused';if(abState==='on')await autoBackup();render()}catch(e){}}
async function abStop(){abDir=null;abState='off';try{await kv('backupDir',null)}catch(e){}render()}
let pendingRender=false;
const typing=()=>{const a=document.activeElement;return a&&(a.tagName==='TEXTAREA'||(a.tagName==='INPUT'&&!/checkbox|radio|button|date|file/.test(a.type)))};
/* another open tab or window of the app saved something */
addEventListener('storage',e=>{if(e.key!==LS||!e.newValue)return;try{const r=JSON.parse(e.newValue);if(r&&r.docs){S=Object.assign(S,r);if(typing())pendingRender=true;else render()}}catch(_){}});
document.addEventListener('focusout',()=>setTimeout(()=>{if(pendingRender&&!typing()){pendingRender=false;render()}},50));

/* ---------- view state ---------- */
let cur=today(),range=30,hq='';
const ROUTES=['dashboard','today','week','goals','year','history','backup','read','quran','hadith','duas','library','pdf','reminders'];
const route=()=>{const h=location.hash.slice(1);return ROUTES.includes(h)?h:'dashboard'};

/* ---------- building blocks ---------- */
const fid=(doc,path)=>'f_'+doc+'_'+path.replace(/\./g,'_');
const inp=(doc,path,ph,cls='line')=>`<input class="${cls}" id="${fid(doc,path)}" data-doc="${doc}" data-path="${path}" value="${esc(getPath(get(doc),path))}" placeholder="${esc(ph)}" aria-label="${esc(ph)}">`;
const ta=(doc,path,ph)=>`<textarea id="${fid(doc,path)}" data-doc="${doc}" data-path="${path}" placeholder="${esc(ph)}" aria-label="${esc(ph)}">${esc(getPath(get(doc),path))}</textarea>`;
const cb=(doc,path,label)=>`<input type="checkbox" id="${fid(doc,path)}" data-doc="${doc}" data-path="${path}" ${getPath(get(doc),path)?'checked':''} aria-label="${esc(label)}">`;
function list(doc,field,ph,min=0){
  const arr=getPath(get(doc),field)||[];let rows='';
  const n=Math.max(arr.length,min);
  for(let i=0;i<n;i++){const it=arr[i]||{};rows+=`<div class="row ${it.done?'done':''}">${cb(doc,field+'.'+i+'.done','Done')}${inp(doc,field+'.'+i+'.text',ph)}${i<arr.length&&i>=min?`<button class="x" data-del="${field}.${i}" data-doc="${doc}" aria-label="Remove">×</button>`:''}</div>`}
  return rows+`<div class="row"><span style="width:22px;text-align:center;color:var(--mute)">+</span><input class="line" id="${fid(doc,field+'.add')}" data-add="${field}" data-doc="${doc}" placeholder="Add and press Enter" aria-label="Add to ${esc(ph)}"></div>`;
}
const card=(title,body,cls='')=>`<section class="card ${cls}"><h2>${title}</h2>${body}</section>`;
function dayStat(d){const x=S.docs['day-'+d];if(!x)return null;
  const sal=P.filter(p=>x.salah&&x.salah[p[0]]).length;const t=(x.tasks||[]).filter(t=>t&&(t.text||'').trim());const td=t.filter(t=>t.done).length;
  const H=habits();const hb=H.filter(h=>x.habits&&x.habits[h.id]).length;const bal=BAL.filter(b=>x.balance&&x.balance[b[0]]).length;
  const parts=[sal/5];if(t.length)parts.push(td/t.length);if(H.length)parts.push(hb/H.length);
  return{sal,td,tt:t.length,hb,hn:H.length,bal,quran:parseFloat(x.quran)||0,score:Math.round(100*parts.reduce((a,b)=>a+b,0)/parts.length),x}}
const dots=n=>`<span class="dots" aria-label="${n} of 5 prayers">${P.map((p,i)=>`<i class="${i<n?'on':''}"></i>`).join('')}</span>`;

/* ---------- views ---------- */
function vToday(){
  const d=cur,id='day-'+d,x=get(id),isFri=parse(d).getDay()===5,st=dayStat(d),wid='week-'+wkStart(d),w=get(wid);
  const daysSince=S.lastExport?Math.floor((Date.now()-S.lastExport)/864e5):null;
  const hasData=Object.keys(S.docs).some(k=>k.startsWith('day-'));
  const banner=hasData&&(daysSince===null||daysSince>=7)?`<div class="banner"><span>${daysSince===null?'You haven\'t saved a backup file yet.':'Your last backup file is '+daysSince+' days old.'} A file copy keeps your planner safe even if you lose access to your account.</span><a class="btn pri" href="#backup" style="display:inline-grid;place-items:center;text-decoration:none">Back up now</a></div>`:'';
  const H=habits();
  return `${banner}<div class="bar"><h1>${esc(fmt(d))}<small>${esc(hijri(d))}${d===today()?' · Today':d===addD(today(),1)?' · Tomorrow':d>today()?' · Planning ahead':''}</small></h1>
  <button class="btn" data-go="-1" aria-label="Previous day">‹</button><input type="date" class="btn" id="pick" value="${d}" aria-label="Pick a day"><button class="btn" data-go="1" aria-label="Next day">›</button>${d!==today()?'<button class="btn" data-go="0">Today</button>':''}<button class="btn pri" data-go="1">${d===today()?'Plan tomorrow':'Next day'}</button></div><p class="note" style="margin:-8px 0 12px">Swipe left or right to move between days.</p>
  <div class="summary"><span class="chip">Salah <b>${st?st.sal:0}/5</b></span><span class="chip">Tasks <b>${st?st.td:0}/${st?st.tt:0}</b></span><span class="chip">Habits <b>${st?st.hb:0}/${H.length}</b></span><span class="chip">Day score <b>${st?st.score:0}%</b></span></div>
  <div class="cols"><div class="stack">
    ${card('INTENTION FOR TODAY',inp(id,'intention','What is my niyyah for today?'),'mint')}
    <section class="card band"><h2>SALAH</h2><div class="in"><div class="salah">${P.map(([k,n])=>`<label class="pill"><input type="checkbox" id="${fid(id,'salah.'+k)}" data-doc="${id}" data-path="salah.${k}" ${x.salah&&x.salah[k]?'checked':''}><span class="dot"></span>${n}</label>`).join('')}</div>
    <div class="row" style="margin-top:10px;flex-wrap:wrap"><label for="${fid(id,'quran')}" style="font-weight:600">Qur'an (pages)</label><input class="num" type="number" min="0" inputmode="decimal" id="${fid(id,'quran')}" data-doc="${id}" data-path="quran" value="${esc(x.quran)}"><label for="${fid(id,'read')}" style="font-weight:600;margin-left:8px">Book reading (pages)</label><input class="num" type="number" min="0" inputmode="decimal" id="${fid(id,'read')}" data-doc="${id}" data-path="read" value="${esc(x.read)}"></div></div></section>
    ${card(d===today()?'TO DO TODAY':'TO DO',list(id,'tasks','Task',3)+((x.tasks||[]).some(t=>t&&!t.done&&(t.text||'').trim())?`<button class="btn sm" id="movetasks" style="margin-top:10px">Move unfinished to ${esc(fmt(addD(d,1),{weekday:'long'}))}</button>`:''),'rose')}
    ${card('TODAY\'S READING',`<div class="summary" style="margin:0"><a class="chip" href="#quran">Qur'an <b>${num(x.quran)}</b> pages</a><a class="chip" href="#library">Books <b>${num(x.read)}</b> pages</a><a class="chip" href="#hadith">Hadith <b>${num(x.hadith)}</b></a><a class="chip" href="#duas">Duas <b>${Object.values(x.duas||{}).filter(Boolean).length}</b> · dhikr <b>${num(x.dhikr)}</b></a></div><p class="note" style="margin:8px 0 0">These fill in by themselves when you tick what you read in the Read section.</p>`,'mint')}
    ${card('HABITS',H.length?`<div class="checks">${H.map(h=>`<label>${cb(id,'habits.'+h.id,h.name)}${esc(h.name||'Untitled habit')}</label>`).join('')}</div>`:'<p class="note">Add habits in Backup &amp; settings.</p>','peach')}
    ${card('LIFE IN BALANCE',`<div class="checks">${BAL.map(([k,n])=>`<label>${cb(id,'balance.'+k,n)}${n}</label>`).join('')}</div>`)}
  </div><div class="stack">
    ${isFri?`<section class="card band fri"><h2>FRIDAY (JUMU'AH)</h2><div class="in"><div class="checks"><label>${cb(id,'jumuah.kahf','Read Surah Al-Kahf')}Read Surah Al-Kahf</label><label>${cb(id,'jumuah.prayer',"Jumu'ah prayer")}Jumu'ah prayer</label></div>${inp(id,'jumuah.salawat','Salawat goal (e.g. 100)')}${inp(id,'jumuah.dua','Personal dua')}</div></section>`:''}
    ${card('REFLECTION',inp(id,'grateful','Alhamdulillah for…')+inp(id,'win','Win of the day')+inp(id,'improve','Improve tomorrow'),'sand')}
    ${card('NOTES',ta(id,'notes','Notes for today'))}
    ${card('THIS WEEK <a href="#week" style="float:right;font-weight:600;color:var(--sage-d)">Open week</a>',`<p style="margin:0 0 6px">${w.intention?esc(w.intention):'<span class="note">No weekly intention yet.</span>'}</p>${(w.top||[]).filter(t=>t&&t.text).map(t=>`<div class="row ${t.done?'done':''}" style="font-size:15px">${t.done?'✓':'○'} ${esc(t.text)}</div>`).join('')}`,'mint')}
  </div></div>`;
}
function vWeek(){
  const s=wkStart(cur),id='week-'+s,days=[...Array(7)].map((_,i)=>addD(s,i)),H=habits(),t=today();
  const sal=P.map(([k,n])=>`<tr><td>${n}</td>${days.map(d=>`<td>${cb('day-'+d,'salah.'+k,n+' '+d)}</td>`).join('')}<td><b>${days.filter(d=>{const x=S.docs['day-'+d];return x&&x.salah&&x.salah[k]}).length}</b></td></tr>`).join('');
  const hab=H.map(h=>{const c=days.filter(d=>{const x=S.docs['day-'+d];return x&&x.habits&&x.habits[h.id]}).length;return`<tr><td>${esc(h.name||'Untitled')}</td>${days.map(d=>`<td>${cb('day-'+d,'habits.'+h.id,h.name+' '+d)}</td>`).join('')}<td><b class="${c>=(+h.target||7)?'up':''}">${c}/${esc(h.target||7)}</b></td></tr>`}).join('');
  const head=`<tr><th></th>${days.map(d=>`<th>${DN[parse(d).getDay()][0]}</th>`).join('')}<th>Total</th></tr>`;
  return `<div class="bar"><h1>Week of ${esc(fmt(s,{day:'numeric',month:'long',year:'numeric'}))}<small>${esc(hijri(s))} – ${esc(hijri(days[6]))}</small></h1>
  <a class="btn" href="#year">Year plan</a><button class="btn" data-go="-7" aria-label="Previous week">‹</button><button class="btn" data-go="7" aria-label="Next week">›</button>${s!==wkStart(t)?'<button class="btn" data-go="0">This week</button>':''}</div>
  <div class="cols"><div class="stack">
  ${card('INTENTION FOR THE WEEK',inp(id,'intention','My intention for this week'),'mint')}
  <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr))">${card('DEEN GOAL',inp(id,'deen','Deen goal'),'mint')}${card("QUR'AN GOAL",inp(id,'quran',"Qur'an goal"),'mint')}</div>
  <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr))">${card('TOP PRIORITIES',list(id,'top','Top priority',4),'rose')}${card('TO DO',list(id,'todo','To do',4),'mint')}${card('SECONDARY PRIORITIES',list(id,'second','Secondary priority',4),'peach')}${card('FOLLOW UP',list(id,'follow','Follow up',4),'peach')}</div>
  ${card('NOTES',ta(id,'notes','Notes for the week'))}
  </div><div class="stack">
  <section class="card band"><h2>SALAH TRACKER</h2><div class="in scroll"><table>${head}${sal}</table></div></section>
  <section class="card band"><h2>HABIT TRACKER</h2><div class="in scroll">${H.length?`<table>${head.replace('Total','Target')}${hab}</table>`:'<p class="note">Add habits in Backup &amp; settings.</p>'}</div></section>
  <section class="card band"><h2>WEEKLY REFLECTION</h2><div class="in">${inp(id,'win','Win of the week')}${inp(id,'improve','Improve next week')}</div></section>
  </div></div>
  <h2 style="font-size:20px;margin:22px 0 10px">Day by day</h2>
  <div class="days">${days.map(d=>{const st=dayStat(d),x=S.docs['day-'+d]||{},tasks=(x.tasks||[]).filter(t=>t&&t.text),fri=parse(d).getDay()===5;
    return `<section class="card band dayc ${fri?'fri':''} ${d===t?'today-ring':''}"><h2><a href="#today" data-day="${d}">${DN[parse(d).getDay()].toUpperCase()}${fri?" (JUMU'AH)":''} · ${parse(d).getDate()}</a></h2><div class="in">
    <div class="row" style="justify-content:space-between;margin-bottom:6px">${dots(st?st.sal:0)}<span class="note">${st?st.score+'%':'Not started'}</span></div>
    ${tasks.length?tasks.slice(0,6).map(tk=>`<div class="row ${tk.done?'done':''}" style="font-size:14px">${tk.done?'✓':'○'} <span>${esc(tk.text)}</span></div>`).join(''):'<p class="note" style="margin:4px 0">No tasks</p>'}
    ${fri?`<p class="note" style="margin:6px 0 0">Al-Kahf ${x.jumuah&&x.jumuah.kahf?'✓':'○'} · Jumu'ah ${x.jumuah&&x.jumuah.prayer?'✓':'○'}</p>`:''}
    <a href="#today" data-day="${d}" class="note" style="color:var(--sage-d);font-weight:700">Open day</a></div></section>`}).join('')}</div>`;
}
const AREAS=[['deen','Deen & akhirah','mint'],['health','Health & body','peach'],['family','Family & friends','rose'],['work','Work & business','sand'],['learn','Learning & skills','mint'],['self','Personal & finances','peach']];
const MN=['January','February','March','April','May','June','July','August','September','October','November','December'];
function monthStat(y,m){const L=[];const days=new Date(y,m,0).getDate();for(let d=1;d<=days;d++){const s=dayStat(y+'-'+pad(m)+'-'+pad(d));if(s)L.push(s)}
  return{n:L.length,days,sal:L.length?L.reduce((a,s)=>a+s.sal,0)/(5*L.length):0,score:L.length?Math.round(L.reduce((a,s)=>a+s.score,0)/L.length):0}}
function vYear(){
  const y=+cur.slice(0,4),id='year-'+y,x=get(id),ty=+today().slice(0,4),tm=+today().slice(5,7);
  const all=AREAS.flatMap(([k])=>((x.areas||{})[k]||[]).filter(g=>g&&(g.text||'').trim()));const done=all.filter(g=>g.done).length;
  const start=new Date(y,0,1),end=new Date(y+1,0,1),elapsed=Math.min(1,Math.max(0,(Date.now()-start)/(end-start)));
  return `<div class="bar"><h1>${y} plan<small>${all.length?`${done} of ${all.length} yearly goals done · `:''}${Math.round(elapsed*100)}% of the year gone</small></h1>
  <button class="btn" data-year="-1" aria-label="Previous year">‹</button><button class="btn" data-year="1" aria-label="Next year">›</button>${y!==ty?'<button class="btn" data-year="0">This year</button>':''}</div>
  <div class="cols"><div class="stack">
  ${card('INTENTION FOR THE YEAR',inp(id,'intention','Why does this year matter? What do I want to become?')+inp(id,'word','One word for the year'),'mint')}
  </div><div class="stack">
  ${card('YEAR PROGRESS',`<div class="hbar"><span>Year gone</span><div class="track"><i style="width:${Math.round(elapsed*100)}%"></i></div><b>${Math.round(elapsed*100)}%</b></div><div class="hbar"><span>Goals done</span><div class="track"><i style="width:${all.length?Math.round(done/all.length*100):0}%"></i></div><b>${done}/${all.length}</b></div>`)}
  </div></div>
  <h2 style="font-size:20px;margin:22px 0 10px">Goals for the year</h2>
  <div class="grid">${AREAS.map(([k,n,c])=>card(n.toUpperCase(),list(id,'areas.'+k,n+' goal',2),c)).join('')}</div>
  <h2 style="font-size:20px;margin:22px 0 10px">Month by month</h2>
  <div class="days">${MN.map((mn,i)=>{const m=i+1,ms=monthStat(y,m),cl=y===ty&&m===tm?'today-ring':'';
    return `<section class="card band ${cl}"><h2>${mn.toUpperCase()}</h2><div class="in">${inp(id,'months.'+m+'.focus','Focus for '+mn)}${list(id,'months.'+m+'.goals','Goal',2)}
    ${ms.n?`<div class="hbar" style="grid-template-columns:minmax(0,5em) minmax(0,1fr) 3.5em"><span>Salah</span><div class="track"><i style="width:${Math.round(ms.sal*100)}%"></i></div><b>${Math.round(ms.sal*100)}%</b></div><p class="note" style="margin:0">${ms.n} of ${ms.days} days logged · score ${ms.score}%</p>`:'<p class="note" style="margin:6px 0 0">No days logged</p>'}
    ${inp(id,'months.'+m+'.review','Month review: what went well?')}</div></section>`}).join('')}</div>`;
}
function stats(n,end){
  const days=[...Array(n)].map((_,i)=>addD(end,i-n+1)),S1=days.map(dayStat),L=S1.filter(Boolean),H=habits();
  const sum=f=>L.reduce((a,s)=>a+f(s),0);
  const tt=sum(s=>s.tt),td=sum(s=>s.td);
  const perP=P.map(([k,nm])=>[nm,L.length?L.filter(s=>s.x.salah&&s.x.salah[k]).length/L.length:0]);
  const perH=H.map(h=>{const c=days.filter(d=>{const x=S.docs['day-'+d];return x&&x.habits&&x.habits[h.id]}).length;const goal=(+h.target||7)*n/7;return[h.name||'Untitled',Math.min(1,c/goal),c,Math.round(goal)]});
  const weeks=[...new Set(days.map(wkStart))].map(w=>S.docs['week-'+w]).filter(Boolean);
  const pri=weeks.flatMap(w=>(w.top||[]).concat(w.second||[])).filter(t=>t&&t.text);
  return{days,S1,L,logged:L.length,salah:L.length?sum(s=>s.sal)/(5*L.length):0,tasks:tt?td/tt:null,td,tt,score:L.length?Math.round(sum(s=>s.score)/L.length):0,
    quran:sum(s=>s.quran),bal:L.length?sum(s=>s.bal)/(4*L.length):0,perP,perH,priDone:pri.filter(t=>t.done).length,priN:pri.length}
}
const DX=d=>S.docs['day-'+d];
const num=v=>parseFloat(v)||0;
const predSalah=d=>{const x=DX(d);return !!x&&P.every(p=>x.salah&&x.salah[p[0]])};
const predQuran=d=>{const x=DX(d),t=num(get('goals').quranDaily);return !!x&&num(x.quran)>=(t||0.01)};
const predRead=d=>{const x=DX(d),t=num(get('goals').readDaily);return !!x&&num(x.read)>=(t||0.01)};
const predTasks=d=>{const s=dayStat(d);return !!s&&s.tt>0&&s.td===s.tt};
const predHabit=id=>d=>{const x=DX(d);return !!x&&!!(x.habits&&x.habits[id])};
const predHadith=d=>{const x=DX(d);return !!x&&num(x.hadith)>0};
const predDua=d=>{const x=DX(d);return !!x&&(Object.values(x.duas||{}).some(Boolean)||num(x.dhikr)>=33)};
const predPerfect=d=>{const s=dayStat(d);return !!s&&s.sal===5&&s.td===s.tt&&s.hb===s.hn};
function streak(pred){const t=today();const todayDone=pred(t);let n=todayDone?1:0,d=addD(t,-1),g=0;while(pred(d)&&g++<4000){n++;d=addD(d,-1)}
  const ks=Object.keys(S.docs).filter(k=>k.startsWith('day-')).sort();let best=n,run=0;if(ks.length){let x=ks[0].slice(4);g=0;while(x<=t&&g++<4000){if(pred(x)){run++;if(run>best)best=run}else if(x!==t)run=0;x=addD(x,1)}}
  return{cur:n,best,todayDone}}
const pct=v=>v==null?'–':Math.round(v*100)+'%';
function streakTile(name,sub,st){const lost=!st.todayDone&&st.cur===0;
  return `<div class="kpi streak ${st.cur>=3?'hot':''}"><div class="l">${st.cur>=3?'<span class="flame"></span>':''}${esc(name)}</div><div class="v">${st.cur}<small>day${st.cur===1?'':'s'}</small></div><div class="d">${st.todayDone?'Today counted':lost?'Start today':'Do it today to reach '+(st.cur+1)} · best ${st.best}</div><div class="note" style="margin-top:2px;${st.cur>=3?'color:rgb(255 255 255/.75)':''}">${esc(sub)}</div></div>`}
function goalBars(){const g=get('goals'),bd=(g.books||[]).filter(b=>b&&b.done&&(b.text||'').trim()).length,bt=num(g.booksTarget);
  const hb=(l,v,r)=>`<div class="hbar"><span>${esc(l)}</span><div class="track"><i style="width:${Math.round(Math.min(1,v)*100)}%"></i></div><b>${esc(r)}</b></div>`;
  return (bt?hb('Books this year',bd/bt,bd+'/'+bt):'')+(g.custom||[]).filter(c=>c&&c.name).map(c=>hb(c.name,num(c.target)?num(c.current)/num(c.target):0,num(c.current)+'/'+num(c.target)+(c.unit?' '+c.unit:''))).join('')}
function vDash(){
  const t=today(),tid='day-'+t,x=get(tid),st=dayStat(t),g=get('goals'),H=habits();
  const sS=streak(predSalah),sP=streak(predPerfect),sQ=streak(predQuran),sR=streak(predRead),sT=streak(predTasks),sH=streak(predHadith),sD=streak(predDua);
  const a=stats(range,t),b=stats(range,addD(t,-range)),diff=a.score-b.score;
  const hb=(l,v,r)=>`<div class="hbar"><span>${esc(l)}</span><div class="track"><i style="width:${Math.round(v*100)}%"></i></div><b>${esc(r)}</b></div>`;
  const best=a.L.slice().sort((p,q)=>q.score-p.score)[0];
  const gb=goalBars();
  return `<div class="bar"><h1>${sS.cur} day salah streak<small>${esc(fmt(t))} · ${esc(hijri(t))}</small></h1><a class="btn" href="#today">Open today</a><a class="btn pri" href="#today" data-day="${addD(t,1)}">Plan tomorrow</a></div>
  <section class="card band" style="margin-bottom:14px"><h2>TODAY'S SALAH</h2><div class="in"><div class="salah">${P.map(([k,n])=>`<label class="pill"><input type="checkbox" id="${fid(tid,'salah.'+k)}" data-doc="${tid}" data-path="salah.${k}" ${x.salah&&x.salah[k]?'checked':''}><span class="dot"></span>${n}</label>`).join('')}</div>
  <div class="summary" style="margin:10px 0 0"><span class="chip">Tasks <b>${st?st.td:0}/${st?st.tt:0}</b></span><span class="chip">Habits <b>${st?st.hb:0}/${H.length}</b></span><span class="chip">Qur'an <b>${st?st.quran:0}</b> pages</span><span class="chip">Reading <b>${num(x.read)}</b> pages</span><span class="chip">Hadith <b>${num(x.hadith)}</b></span><span class="chip">Dhikr <b>${num(x.dhikr)}</b></span><span class="chip">Day score <b>${st?st.score:0}%</b></span></div></div></section>
  ${remCard()}
  <h2 class="sec">Reading</h2>${readCard()}${hotdCard()}
  <h2 class="sec">Streaks</h2><p class="note" style="margin:-6px 0 10px">Each day you complete a section adds 1. Miss a day and that streak goes back to 0.</p>
  <div class="streaks">${streakTile('Salah','All five prayers',sS)}${streakTile('Perfect day','Salah, every task and every habit',sP)}${streakTile("Qur'an",num(g.quranDaily)?'At least '+num(g.quranDaily)+' pages a day':'Any reading each day',sQ)}${streakTile('Reading',num(g.readDaily)?'At least '+num(g.readDaily)+' pages a day':'Any book pages each day',sR)}${streakTile('Tasks','Every task on the day done',sT)}${streakTile('Hadith','At least one hadith a day',sH)}${streakTile('Dua & dhikr','A dua ticked or 33 dhikr',sD)}</div>
  ${H.length?card('HABIT STREAKS',H.map(h=>{const s=streak(predHabit(h.id));return `<div class="hbar"><span>${esc(h.name||'Untitled')}</span><div class="track"><i style="width:${Math.min(100,Math.round(s.cur/Math.max(7,s.best)*100))}%"></i></div><b>${s.cur} day${s.cur===1?'':'s'}</b></div>`}).join('')+'<p class="note" style="margin:4px 0 0">Bar shows the current run against your best (at least a week).</p>','peach'):''}
  <h2 class="sec">Goals <a href="#goals" class="note" style="color:var(--sage-d);font-weight:700;margin-left:8px">Set goals</a></h2>
  ${card('PROGRESS',gb||'<p class="note" style="margin:0">No goals yet. Set a books target or your own goals on the Goals page.</p>','mint')}
  <div class="bar" style="margin-top:22px"><h2 class="sec" style="margin:0 auto 0 0">Performance: ${a.logged?a.score+'%':'no days yet'}</h2><div class="seg" role="group" aria-label="Period">${[7,30,90].map(n=>`<button data-range="${n}" aria-pressed="${n===range}">${n} days</button>`).join('')}</div></div>
  <div class="big">
  <div class="kpi"><div class="l">Day score</div><div class="v">${a.score}%</div><div class="d ${diff>=0?'up':'down'}">${b.logged?(diff>=0?'▲ ':'▼ ')+Math.abs(diff)+' vs previous '+range+' days':a.logged+' of '+range+' days logged'}</div></div>
  <div class="kpi"><div class="l">Salah prayed</div><div class="v">${pct(a.salah)}</div><div class="d">of prayers on days logged</div></div>
  <div class="kpi"><div class="l">Tasks done</div><div class="v">${pct(a.tasks)}</div><div class="d">${a.td} of ${a.tt}</div></div>
  <div class="kpi"><div class="l">Priorities done</div><div class="v">${a.priN?pct(a.priDone/a.priN):'–'}</div><div class="d">${a.priDone} of ${a.priN} weekly</div></div>
  <div class="kpi"><div class="l">Qur'an pages</div><div class="v">${Math.round(a.quran*10)/10}</div><div class="d">${a.logged?Math.round(a.quran/a.logged*10)/10+' a day logged':''}</div></div>
  </div>
  <div class="cols"><div class="stack">
  ${card('DAY SCORE, DAY BY DAY',`<div class="chart" role="img" aria-label="Daily score bars">${a.days.map((d,i)=>{const s=a.S1[i];return`<div class="${s?'':'empty'} ${d===t?'tod':''}" style="height:${s?Math.max(2,s.score):2}%" title="${esc(fmt(d,{day:'numeric',month:'short'}))}: ${s?s.score+'%':'not logged'}"></div>`}).join('')}</div><div class="axis"><span>${esc(fmt(a.days[0],{day:'numeric',month:'short'}))}</span><span>Today</span></div><p class="note">Day score averages salah, tasks done and habits ticked. Grey bars are days you didn't fill in.${best?` Best day: ${esc(fmt(a.days[a.S1.indexOf(best)],{weekday:'short',day:'numeric',month:'short'}))} at ${best.score}%.`:''}</p>`)}
  ${card('HABITS AGAINST WEEKLY TARGET',a.perH.length?a.perH.map(([n,v,c,gl])=>hb(n,v,c+'/'+gl)).join(''):'<p class="note">No habits set.</p>','peach')}
  </div><div class="stack">
  ${card('EACH PRAYER (DAYS LOGGED)',a.perP.map(([n,v])=>hb(n,v,pct(v))).join(''),'mint')}
  ${card('LIFE IN BALANCE',hb('All four areas',a.bal,pct(a.bal)))}
  <p class="note"><a href="#history" style="color:var(--sage-d);font-weight:700">See every past day in History</a></p>
  </div></div>`;
}
function vGoals(){
  const id='goals',g=get(id),bd=(g.books||[]).filter(b=>b&&b.done&&(b.text||'').trim()).length,bt=num(g.booksTarget),H=settings().habits||[];
  const y=today().slice(0,4),mon=today().slice(0,7);let qm=0,rm=0;for(const k in S.docs)if(k.startsWith('day-'+mon)){qm+=num(S.docs[k].quran);rm+=num(S.docs[k].read)}
  const sS=streak(predSalah);
  return `<div class="bar"><h1>Goals<small>Set your targets here. Streaks and the dashboard follow them.</small></h1></div>
  <div class="cols"><div class="stack">
  ${card('BOOKS '+y,`<div class="row" style="flex-wrap:wrap;margin-bottom:6px"><label for="${fid(id,'booksTarget')}" style="font-weight:600">Books to finish this year</label><input class="num" type="number" min="0" inputmode="numeric" id="${fid(id,'booksTarget')}" data-doc="${id}" data-path="booksTarget" value="${esc(g.booksTarget)}"></div>
  <div class="hbar"><span>Finished</span><div class="track"><i style="width:${bt?Math.round(Math.min(1,bd/bt)*100):0}%"></i></div><b>${bd}/${bt||0}</b></div>
  <p class="note" style="margin:4px 0">Add each book; tick it when you finish.</p>${list(id,'books','Book title',0)}`,'mint')}
  ${card('DAILY READING',`<div class="row" style="flex-wrap:wrap"><label for="${fid(id,'readDaily')}" style="font-weight:600;flex:1">Book pages a day</label><input class="num" type="number" min="0" inputmode="decimal" id="${fid(id,'readDaily')}" data-doc="${id}" data-path="readDaily" value="${esc(g.readDaily)}" placeholder="e.g. 10"></div>
  <div class="row" style="flex-wrap:wrap;margin-top:8px"><label for="${fid(id,'quranDaily')}" style="font-weight:600;flex:1">Qur'an pages a day</label><input class="num" type="number" min="0" inputmode="decimal" id="${fid(id,'quranDaily')}" data-doc="${id}" data-path="quranDaily" value="${esc(g.quranDaily)}" placeholder="e.g. 4"></div>
  <p class="note" style="margin:8px 0 0">A day counts for the streak when you reach the target. This month so far: ${Math.round(qm*10)/10} Qur'an pages, ${Math.round(rm*10)/10} book pages.</p>`,'peach')}
  ${card('SALAH',`<p style="margin:0">Goal: all five prayers, every day. One missed prayer sets the salah streak back to 0.</p><p class="note" style="margin:6px 0 0">Current streak ${sS.cur} day${sS.cur===1?'':'s'} · best ${sS.best}</p>`,'sand')}
  </div><div class="stack">
  ${card('MY GOALS',`${(g.custom||[]).map((c,i)=>{if(!c)return '';const v=num(c.target)?Math.min(1,num(c.current)/num(c.target)):0;return `<div class="goal"><div class="row">${inp(id,'custom.'+i+'.name','Goal name')}<button class="x" data-del="custom.${i}" data-doc="${id}" aria-label="Remove goal">×</button></div>
    <div class="row" style="margin-top:6px"><button class="btn sm" data-inc="custom.${i}" data-by="-1" aria-label="Minus one">−</button><input class="num" type="number" inputmode="decimal" id="${fid(id,'custom.'+i+'.current')}" data-doc="${id}" data-path="custom.${i}.current" value="${esc(c.current)}" aria-label="Done so far"><span class="note">of</span><input class="num" type="number" inputmode="decimal" id="${fid(id,'custom.'+i+'.target')}" data-doc="${id}" data-path="custom.${i}.target" value="${esc(c.target)}" aria-label="Target"><input class="num" style="width:6.5em" id="${fid(id,'custom.'+i+'.unit')}" data-doc="${id}" data-path="custom.${i}.unit" value="${esc(c.unit)}" placeholder="unit" aria-label="Unit"><button class="btn sm pri" data-inc="custom.${i}" data-by="1" aria-label="Plus one">+1</button></div>
    <div class="hbar" style="grid-template-columns:minmax(0,1fr) 3.4em"><div class="track"><i style="width:${Math.round(v*100)}%"></i></div><b>${Math.round(v*100)}%</b></div></div>`}).join('')}
  <div class="row"><span style="width:24px;text-align:center;color:var(--mute)">+</span><input class="line" id="${fid(id,'custom.add')}" data-add="custom" data-doc="${id}" placeholder="New goal, e.g. Save 50,000 taka or Walk 100 km" aria-label="New goal"></div>`,'rose')}
  ${card('HABITS',`${H.map((h,i)=>`<div class="row">${inp('settings','habits.'+i+'.name','Habit name')}<label class="note" for="${fid('settings','habits.'+i+'.target')}">per week</label><input class="num" type="number" min="1" max="7" id="${fid('settings','habits.'+i+'.target')}" data-doc="settings" data-path="habits.${i}.target" value="${esc(h.target)}"><button class="x" data-del="habits.${i}" data-doc="settings" aria-label="Remove habit">×</button></div>`).join('')}<div class="row"><span style="width:24px;text-align:center;color:var(--mute)">+</span><input class="line" id="addhabit" data-add="habits" data-doc="settings" placeholder="New habit, press Enter" aria-label="New habit"></div><p class="note">Each habit gets its own streak on the dashboard. Removing a habit hides it; ticks already saved stay.</p>`,'sand')}
  </div></div>`;
}
function vHist(){
  const ids=Object.keys(S.docs).filter(k=>k.startsWith('day-')).sort().reverse();
  const q=hq.toLowerCase();
  const rows=ids.map(k=>{const d=k.slice(4),s=dayStat(d);const txt=[s.x.intention,s.x.win,s.x.notes,...(s.x.tasks||[]).map(t=>t&&t.text)].filter(Boolean).join(' · ');return{d,s,txt}}).filter(r=>!q||r.txt.toLowerCase().includes(q)||r.d.includes(q));
  return `<div class="bar"><h1>History<small>${ids.length} day${ids.length===1?'':'s'} saved</small></h1><input class="btn" id="hq" placeholder="Search notes and tasks" value="${esc(hq)}" style="min-width:min(100%,260px)" aria-label="Search history"></div>
  <section class="card hist">${rows.length?rows.map(r=>`<a href="#today" data-day="${r.d}"><span><b>${esc(fmt(r.d,{weekday:'short',day:'numeric',month:'short'}))}</b><br><span class="note">${r.s.score}% · ${r.s.td}/${r.s.tt} tasks</span></span>${dots(r.s.sal)}<span class="t">${esc(r.txt)||'<span class="note">No notes</span>'}</span></a>`).join(''):'<p class="note">Nothing here yet. Every day you fill in shows up here.</p>'}</section>`;
}
function vBackup(){
  const n=Object.keys(S.docs).length,st=settings(),H=st.habits||[];
  const last=S.lastExport?esc(new Date(S.lastExport).toLocaleString('en-GB',{day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit'})):'';
  const canShare=(()=>{try{return !!(navigator.canShare&&navigator.canShare({files:[new File(['x'],'x.json',{type:'application/json'})]}))}catch(e){return false}})();
  const ios=/iP(hone|ad|od)/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  const standalone=matchMedia('(display-mode: standalone)').matches||navigator.standalone;
  return `<div class="bar"><h1>Backup &amp; settings<small>${n} page${n===1?'':'s'} saved on this device · ${last?'last backup '+last:'no backup yet'}</small></h1></div>
  <div class="cols"><div class="stack">
  ${card('WHERE YOUR DATA LIVES',`<p style="margin:0 0 8px">Everything you write stays <b>only on this device</b>, inside this app. Nobody else can see it, and it needs no account or internet. ${S.persisted?'This device has agreed to keep the app\'s data permanently.':''}</p><p style="margin:0">Because it lives on one device, <b>keep a backup</b>: if the phone is lost or the app is deleted, the backup is how you get your days back. To move to a new phone, back up on the old one and restore on the new one.</p>`,'mint')}
  ${card('BACK UP NOW',`<div class="row" style="flex-wrap:wrap">${canShare?'<button class="btn pri" id="share">Save to Google Drive or share</button>':''}<button class="btn ${canShare?'':'pri'}" id="exp">Download backup file</button><button class="btn" id="copy">Copy backup text</button></div><p class="note">${canShare?'"Save to Google Drive" opens your phone\'s share menu: pick Drive (or Files, WhatsApp to yourself, email).':'The file goes to your Downloads folder. Move it to Google Drive or email it to yourself.'}</p><textarea id="btext" class="hide" readonly aria-label="Backup text"></textarea>`,'peach')}
  ${abSupported?card('AUTOMATIC BACKUP (COMPUTER)',abState==='on'?`<p style="margin:0 0 8px">On. After every change the app writes <b>niyyah-backup-latest.json</b> and one file per day into the folder you chose${S.lastAuto?', last at '+esc(new Date(S.lastAuto).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})):''}.</p><button class="btn sm" id="abstop">Turn off</button>`:abState==='paused'?`<p style="margin:0 0 8px">Paused until you allow the folder again (the browser asks once per session).</p><button class="btn pri" id="abres">Resume auto-backup</button> <button class="btn sm" id="abstop">Turn off</button>`:`<p style="margin:0 0 8px">Pick a folder once and the app keeps a fresh backup there by itself. Pick your <b>Google Drive</b> folder (from the free Google Drive for desktop app) and every backup also goes to Drive.</p><button class="btn pri" id="abpick">Choose backup folder</button>`,'sand'):''}
  ${card('RESTORE',`<label class="btn" style="display:inline-grid;place-items:center">Restore from backup file<input type="file" id="imp" accept=".json,application/json" class="hide"></label><p class="note" id="bmsg">Restoring adds the file's days to this device. Where the same day exists in both, the file's version is kept.</p>`)}
  ${card('INSTALL &amp; SHARE',`${standalone?'<p style="margin:0 0 8px"><b>Installed.</b> You are using the app.</p>':''}<ol class="steps"><li><b>Android:</b> open the link in Chrome, tap <b>Install app</b> (or ⋮ › Add to Home screen › Install).</li><li><b>iPhone:</b> open the link in Safari, tap Share › <b>Add to Home Screen</b>.</li><li><b>Windows or Mac:</b> open the link in Chrome or Edge and click the install icon in the address bar (or ⋮ › Cast, save and share › Install page as app).</li></ol><p class="note">To share with a friend, send them the same link. Each person's planner is separate and private on their own phone.${ios&&!standalone?' On iPhone, add it to your Home Screen before you start: Safari can clear data of sites you don\'t open for a few weeks, but not of installed apps.':''}</p><div class="row" style="flex-wrap:wrap"><button class="btn" id="copylink">Copy app link</button></div>`)}
  </div><div class="stack">
  ${card('HABITS &amp; GOALS','<p style="margin:0">Habits, books, reading targets and your own goals are set on the <a href="#goals" style="color:var(--sage-d);font-weight:700">Goals</a> page.</p>','sand')}
  ${card('WEEK STARTS ON',`<select class="btn" id="ws" aria-label="Week starts on">${[[6,'Saturday'],[0,'Sunday'],[1,'Monday']].map(([v,n])=>`<option value="${v}" ${(+st.weekStart||0)===v?'selected':''}>${n}</option>`).join('')}</select>`)}
  <p class="note">Niyyah planner · version ${VERSION}</p>
  </div></div>`;
}

/* ---------- render ---------- */
let anim='';
function render(){
  const r=route(),a=document.activeElement,aid=a&&a.id,sel=a&&typeof a.selectionStart==='number'?[a.selectionStart,a.selectionEnd]:null;
  const navr=['quran','hadith','duas','library','pdf'].includes(r)?'read':r==='year'?'week':r;
  document.querySelectorAll('.topnav a,.tabbar a').forEach(x=>x.getAttribute('href')==='#'+navr?x.setAttribute('aria-current','page'):x.removeAttribute('aria-current'));
  $('#main').innerHTML=r==='week'?vWeek():r==='year'?vYear():r==='goals'?vGoals():r==='today'?vToday():r==='dashboard'?vDash():r==='history'?vHist():r==='backup'?vBackup():r==='read'?vRead():r==='quran'?vQuran():r==='hadith'?vHadith():r==='duas'?vDuas():r==='library'?vLibrary():r==='pdf'?vPdf():r==='reminders'?vReminders():vDash();
  $('#hijri').textContent=hijri(today());
  const M=$('#main');M.className='';if(anim){void M.offsetWidth;M.className=anim;anim=''}
  if(typeof afterRender==='function')afterRender(r);
  if(aid){const e=document.getElementById(aid);if(e){e.focus({preventScroll:true});if(sel&&e.setSelectionRange)try{e.setSelectionRange(sel[0],sel[1])}catch(_){}}}
  setSync();
}
addEventListener('hashchange',()=>{anim='anim';render();scrollTo(0,0)});

/* ---------- events ---------- */
const main=$('#main');
main.addEventListener('input',e=>{const t=e.target;
  if(t.id==='hq'){hq=t.value;render();return}
  if(!t.dataset.doc||!t.dataset.path||t.type==='checkbox')return;
  let v=t.value;if(t.type==='number')v=/^habits\.\d+\.target$/.test(t.dataset.path)?Math.max(1,Math.min(7,parseInt(v)||1)):v;
  const path=t.dataset.path;
  edit(t.dataset.doc,d=>{setPath(d,path,v);const m=path.match(/^(\w+)\.(\d+)\.text$/);if(m){const it=d[m[1]][+m[2]];if(it&&it.done===undefined)it.done=false}});
});
main.addEventListener('change',e=>{const t=e.target;
  if(readerChange(t)||remChange(t))return;
  if(t.type==='checkbox'&&t.dataset.doc){edit(t.dataset.doc,d=>setPath(d,t.dataset.path,t.checked));render();return}
  if(t.id==='pick'&&t.value){cur=t.value;render();return}
  if(t.id==='ws'){edit('settings',d=>{d.weekStart=+t.value});render();return}
  if(t.id==='imp'&&t.files&&t.files[0])importFile(t.files[0]);
  if(t.type==='number'&&t.dataset.doc)render();
});
function addItem(t){const v=t.value.trim();if(!v)return;const f=t.dataset.add,id=t.dataset.doc,keep=t.id;
  edit(id,d=>{if(!Array.isArray(getPath(d,f)))setPath(d,f,[]);const arr=getPath(d,f);if(f==='habits')arr.push({id:'h'+Date.now().toString(36),name:v,target:7});else if(f==='custom')arr.push({id:'g'+Date.now().toString(36),name:v,current:0,target:10,unit:''});else{let slot=arr.findIndex(x=>!x||!(x.text||'').trim());if(slot<0)arr.push({text:v,done:false});else arr[slot]={text:v,done:false}}});
  t.value='';render();const e=document.getElementById(keep);if(e)e.focus();}
let tx0=null,ty0=0;
main.addEventListener('touchstart',e=>{if(!['today','week','quran','pdf'].includes(route())||e.touches.length>1){tx0=null;return}tx0=e.touches[0].clientX;ty0=e.touches[0].clientY},{passive:true});
main.addEventListener('touchend',e=>{if(tx0===null)return;const dx=e.changedTouches[0].clientX-tx0,dy=e.changedTouches[0].clientY-ty0;tx0=null;
  if(Math.abs(dx)<70||Math.abs(dy)>Math.abs(dx)*0.6)return;if(typing())document.activeElement.blur();if(onSwipe(route(),dx<0))return;const step=route()==='week'?7:1;
  cur=addD(cur,dx<0?step:-step);anim=dx<0?'slide-l':'slide-r';render()},{passive:true});
main.addEventListener('keydown',e=>{const t=e.target;if(e.key==='Enter'&&t.dataset&&t.dataset.add){e.preventDefault();addItem(t)}});
main.addEventListener('focusout',e=>{const t=e.target;if(t.dataset&&t.dataset.add&&t.value.trim())setTimeout(()=>addItem(t),0)});
main.addEventListener('click',e=>{const t=e.target.closest('button,a');if(!t)return;
  if(readerClick(t)||remClick(t))return;
  if(t.dataset.go!==undefined){const n=+t.dataset.go;anim=n>0?'slide-l':n<0?'slide-r':'anim';cur=n===0?today():addD(cur,n);render();return}
  if(t.dataset.day){cur=t.dataset.day}
  if(t.dataset.range){range=+t.dataset.range;render();return}
  if(t.dataset.inc){const by=+t.dataset.by,p=t.dataset.inc+'.current';edit('goals',d=>{setPath(d,p,Math.max(0,Math.round((num(getPath(d,p))+by)*100)/100))});render();return}
  if(t.id==='movetasks'){const from='day-'+cur,to='day-'+addD(cur,1);const open=(get(from).tasks||[]).filter(x=>x&&!x.done&&(x.text||'').trim());if(!open.length)return;
    edit(to,d=>{d.tasks=(d.tasks||[]).filter(x=>x&&(x.text||'').trim()).concat(open.map(x=>({text:x.text,done:false})))});
    edit(from,d=>{d.tasks=(d.tasks||[]).filter(x=>!(x&&!x.done&&(x.text||'').trim()))});cur=addD(cur,1);anim='slide-l';render();return}
  if(t.dataset.del){const k=t.dataset.del.split('.'),i=+k.pop(),f=k.join('.');edit(t.dataset.doc,d=>{const a=getPath(d,f);if(Array.isArray(a))a.splice(i,1)});render();return}
  if(t.dataset.year){cur=(+cur.slice(0,4)+(+t.dataset.year))+cur.slice(4);if(t.dataset.year==='0')cur=today();render();return}
  if(t.id==='exp')exportFile();
  if(t.id==='copy')copyBackup();
  if(t.id==='share')shareFile();
  if(t.id==='abpick')abPick();
  if(t.id==='abres')abResume();
  if(t.id==='abstop')abStop();
  if(t.id==='copylink')navigator.clipboard.writeText(location.origin+location.pathname).then(()=>{t.textContent='Link copied'},()=>{t.textContent=location.origin+location.pathname});
});

/* ---------- backup ---------- */
const backupText=()=>JSON.stringify({app:'niyyah-planner',version:1,exported:new Date().toISOString(),docs:S.docs},null,1);
const msg=m=>{const e=$('#bmsg');if(e)e.textContent=m};
const fileName=()=>'niyyah-planner-backup-'+today()+'.json';
function exportFile(){
  try{const b=new Blob([backupText()],{type:'application/json'}),u=URL.createObjectURL(b),a=document.createElement('a');a.href=u;a.download=fileName();document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),4000);
    S.lastExport=Date.now();saveLocal();render();msg('Backup file saved as '+fileName()+'. Keep a copy in Google Drive or email it to yourself.')}
  catch(e){const tx=$('#btext');if(tx){tx.value=backupText();tx.classList.remove('hide')}msg('Download was blocked. Copy the text below into a note instead.')}
}
async function shareFile(){
  const f=new File([backupText()],fileName(),{type:'application/json'});
  try{await navigator.share({files:[f],title:'Niyyah planner backup'});S.lastExport=Date.now();saveLocal();render();msg('Backup shared. If you picked Google Drive, it is saved there.')}
  catch(e){if(e&&e.name==='AbortError')msg('Sharing cancelled.');else exportFile()}
}
async function copyBackup(){const data=backupText();try{await navigator.clipboard.writeText(data);S.lastExport=Date.now();saveLocal();render();msg('Backup text copied. Paste it into a note, email or Google Doc to keep it.')}catch(e){const tx=$('#btext');if(tx){tx.value=data;tx.classList.remove('hide');tx.select()}msg('Copy was blocked. Select the text below and copy it yourself.')}}
const okId=k=>/^(day|week)-\d{4}-\d\d-\d\d$/.test(k)||/^year-\d{4}$/.test(k)||['settings','goals','qlog','hlog','lib','rem'].includes(k);
async function importFile(f){
  try{const txt=f.text?await f.text():await new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=no;r.readAsText(f)});const j=JSON.parse(txt);if(!j||j.app!=='niyyah-planner'||typeof j.docs!=='object')throw 0;
    let n=0;const now=Date.now();
    for(const[k,v]of Object.entries(j.docs)){if(!okId(k)||!v||typeof v!=='object'||Array.isArray(v))continue;const d=clone(v);d.t=now+n;S.docs[k]=d;S.dirty[k]=1;n++}
    saveLocal();render();schedule();msg('Restored '+n+' page'+(n===1?'':'s')+' from the file.');
  }catch(e){msg('That file isn\'t a Niyyah planner backup. Nothing was changed.')}
}

/* ---------- install + offline ---------- */
let deferred=null;const ib=$('#inst');
addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferred=e;ib.classList.remove('hide')});
ib.onclick=async()=>{if(!deferred)return;deferred.prompt();try{await deferred.userChoice}catch(e){}deferred=null;ib.classList.add('hide')};
addEventListener('appinstalled',()=>ib.classList.add('hide'));
if('serviceWorker' in navigator&&location.protocol==='https:')navigator.serviceWorker.register('sw.js').catch(()=>{});
abInit();

render();
setInterval(()=>{const h=$('#hijri');if(h&&h.textContent!==hijri(today()))render()},60000);
remStart();
