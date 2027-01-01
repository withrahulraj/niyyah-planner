// Niyyah planner service worker: keeps the app and everything you have opened working offline.
// Your planner data never goes through here; it stays in the app's own storage.
const CACHE='niyyah-v3.1.0';
const RUNTIME='niyyah-runtime-v1';
const FILES=['./','./index.html','./css/app.css','./js/duas.js','./js/reader.js','./js/remind.js','./js/app.js','./manifest.webmanifest','./icons/icon-192.png','./icons/icon-512.png','./icons/maskable-512.png','./icons/apple-touch-icon.png'];
// free public sources the reading section uses; cached on first use
const CDN=['cdn.jsdelivr.net','raw.githubusercontent.com','cdnjs.cloudflare.com','fonts.googleapis.com','fonts.gstatic.com'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE&&k!==RUNTIME).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const r=e.request;if(r.method!=='GET')return;
  const u=new URL(r.url);
  if(u.origin===location.origin){
    // app files: newest when online, saved copy when offline
    e.respondWith(fetch(r).then(res=>{if(res.ok){const c=res.clone();caches.open(CACHE).then(x=>x.put(r.mode==='navigate'?'./index.html':r,c))}return res})
      .catch(()=>caches.match(r.mode==='navigate'?'./index.html':r).then(m=>m||caches.match('./index.html'))));
    return;
  }
  if(CDN.includes(u.hostname)){
    // texts and libraries: saved copy first (they don't change), otherwise fetch and save
    e.respondWith(caches.open(RUNTIME).then(c=>c.match(r).then(m=>m||fetch(r).then(res=>{if(res.ok||res.type==='opaque')c.put(r,res.clone());return res}))));
  }
});
// tapping a reminder notification opens (or brings forward) the app on the right page
self.addEventListener('notificationclick',e=>{e.notification.close();const url=new URL((e.notification.data&&e.notification.data.url)||'./',self.registration.scope).href;
  e.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>{for(const c of list){if(c.url.startsWith(self.registration.scope)&&'focus' in c){c.navigate(url).catch(()=>{});return c.focus()}}return clients.openWindow(url)}))});
