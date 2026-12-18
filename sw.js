// 화면 파일만 저장한다. 공유판 요청·원장·비공개 데이터는 캐시하지 않는다.
const prefix='bamsori-static-'+self.registration.scope+'-';
const cacheId=prefix+'20261219-1';
const files=['index.html','merchant.html','resident.html','app.webmanifest','app-192.png','app-512.png','mark.svg','seoul.png','common.css','easy.css','style.css','ui.js','engine.js','data.js','net.js','qr.js','app.js','store.js','easy.js','merchant.js','resident.js'];
const assets=new Set(files.map(name=>new URL(name,self.registration.scope).href));
self.addEventListener('install',e=>e.waitUntil(caches.open(cacheId).then(c=>c.addAll([...assets])).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const key of await caches.keys()) if(key.startsWith(prefix)&&key!==cacheId) await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const url=new URL(e.request.url);
  url.search='';
  if(url.href===self.registration.scope)url.pathname+='index.html';
  if(!assets.has(url.href))return;
  e.respondWith((async()=>{
    const cache=await caches.open(cacheId);
    try{
      const response=await fetch(e.request);
      if(response.ok&&!response.redirected)await cache.put(url.href,response.clone()).catch(()=>{});
      return response;
    }catch(err){return (await cache.match(url.href))||Response.error()}
  })());
});
