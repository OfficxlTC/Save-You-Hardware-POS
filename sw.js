const CACHE='swy-hardware-pos-v11';
const CORE=['./','./index.html','./styles.css','./app.js','./features.js','./import.js','./icon-192.png','./icon-512.png','./manifest.json','./icon.svg','./config.js'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(CORE)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET')return;
  const url=new URL(request.url);
  if(url.origin!==self.location.origin)return;
  if(request.mode==='navigate'){
    event.respondWith(fetch(request).then(response=>{const copy=response.clone();caches.open(CACHE).then(cache=>cache.put(request,copy));return response}).catch(()=>caches.match(request).then(hit=>hit||caches.match('./index.html'))));
    return;
  }
  // Newest files first; the saved copy is used when offline or the network takes over 3 seconds.
  const fresh=fetch(request,{cache:'no-cache'}).then(async response=>{if(response.ok){const cache=await caches.open(CACHE);await cache.put(request,response.clone())}return response});
  event.waitUntil(fresh.catch(()=>{}));
  const slow=new Promise(resolve=>setTimeout(resolve,3000)).then(()=>caches.match(request)).then(hit=>hit||fresh);
  event.respondWith(Promise.race([fresh,slow]).catch(()=>caches.match(request)));
});
