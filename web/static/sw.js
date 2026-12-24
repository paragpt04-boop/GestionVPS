/* Keeps only the page shell. API answers and VPN profiles are never stored. */
const CACHE='gestionvps-shell-1';
const SHELL=['app.css','app.js','qrcode.js','icons/icon-192.png'].map(p=>new URL(p,registration.scope).href);
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)).then(()=>skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n.startsWith('gestionvps-')&&n!==CACHE).map(n=>caches.delete(n)))).then(()=>clients.claim())));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  if(e.request.mode==='navigate'&&e.request.url.startsWith(registration.scope)){
    e.respondWith(fetch(e.request).catch(()=>new Response('<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Sin conexión</title><body style="font:16px system-ui;background:#0a101b;color:#edf4fc;padding:24px"><h1>Sin conexión</h1><p>GestiónVPS necesita conexión con el servidor. Vuelve a intentarlo.</p>',{headers:{'Content-Type':'text/html; charset=utf-8'}})));
    return;
  }
  if(!SHELL.includes(e.request.url))return;
  e.respondWith(fetch(e.request).then(r=>{if(r.ok&&!r.redirected){const copy=r.clone();e.waitUntil(caches.open(CACHE).then(c=>c.put(e.request,copy)))}return r}).catch(()=>caches.match(e.request)));
});
