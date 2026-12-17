// טוען תמיד את הגרסה החדשה מהשרת, ושומר עותק לשימוש בלי אינטרנט
const C='seating-rt-v2';
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET'||u.origin!==location.origin||u.pathname.startsWith('/api/')||u.pathname.endsWith('version.json'))return;
  e.respondWith(fetch(e.request).then(r=>{const cp=r.clone();caches.open(C).then(c=>c.put(e.request,cp));return r}).catch(()=>caches.match(e.request,{ignoreSearch:true})));
});
// התראות לטלפון: מציגים את ההודעה, ולחיצה פותחת את האפליקציה
self.addEventListener('push',e=>{let d={};try{d=e.data?e.data.json():{}}catch(x){d={title:'עדכון',body:e.data&&e.data.text()}}
  e.waitUntil(self.registration.showNotification(d.title||'עדכון',{body:d.body||'',icon:'/icon-192.png',badge:'/icon-192.png',dir:'rtl',lang:'he',tag:d.tag||undefined,renotify:!!d.tag,data:{url:d.url||'/'}}))});
self.addEventListener('notificationclick',e=>{e.notification.close();const url=new URL((e.notification.data&&e.notification.data.url)||'/',location.origin).href;
  e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(L=>{for(const c of L){if(new URL(c.url).origin===location.origin){c.focus();c.postMessage({push:url});return}}return self.clients.openWindow(url)}))});
