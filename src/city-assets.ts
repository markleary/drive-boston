/** Sizes describe the body exposed to fetch, after HTTP content decoding. */
export type CityFiles=Record<string,{size:number;hash?:string}>;
type Progress=(path:string,loaded:number,total:number)=>void;

async function matches(body:ArrayBuffer,entry:CityFiles[string]){
  if(body.byteLength!==entry.size)return false;
  const digest=await crypto.subtle.digest('SHA-256',body);
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')===entry.hash;
}

/** A stalled connection should offer a retry. A slow transfer that keeps
 * delivering data may legitimately take minutes on the first visit. */
async function download(url:string,reload:boolean,progress?:(bytes:number)=>void){
  const controller=new AbortController();
  let timer:number;
  function reset(){
    clearTimeout(timer);
    timer=window.setTimeout(()=>controller.abort(),30000);
  }
  reset();
  try{
    const response=await fetch(url,{signal:controller.signal,cache:reload?'reload':'default'});
    if(!response.ok)throw new Error('HTTP '+response.status);
    if(!response.body)return await response.arrayBuffer();
    let loaded=0;
    const stream=response.body.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
      transform(chunk,out){
        reset();loaded+=chunk.byteLength;progress?.(loaded);out.enqueue(chunk);
      },
    }));
    return await new Response(stream).arrayBuffer();
  }finally{clearTimeout(timer!);}
}

/** Reuse individual map files across game builds. Never cache HTML, JS or
 * failed responses, and avoid touching other games on the same Pages host. */
export function cityAssets(base:URL,files:CityFiles,report:Progress){
  const total=Object.entries(files).reduce((n,[path,file])=>n+(path.startsWith('data/tiles/')?0:file.size),0);
  const amounts=new Map<string,number>();
  const urlFor=(path:string)=>{
    const url=new URL(path,base);
    const hash=files[path]?.hash;
    if(hash)url.searchParams.set('v',hash);
    return url.href;
  };
  const storage=(async()=>{
    try{
      if(globalThis.crypto?.subtle&&Object.values(files).some(f=>f.hash)){
        return await caches.open('drive-boston-city-v1:'+base.pathname);
      }
    }catch{/* Private browsing and restricted storage must still allow play. */}
  })();

  async function read(path:string):Promise<ArrayBuffer>{
    const file=files[path],url=urlFor(path);
    const tracked=!!file&&!path.startsWith('data/tiles/');
    const progress=tracked?(n:number)=>{
      amounts.set(path,Math.min(n,file.size));
      let loaded=0;for(const value of amounts.values())loaded+=value;
      report(path,loaded,total);
    }:undefined;
    const verify=file?.hash&&globalThis.crypto?.subtle;
    const cache=verify?await storage:undefined;
    if(cache){
      try{
        const hit=await cache.match(url);
        if(hit){
          const body=await hit.arrayBuffer();
          if(await matches(body,file)){progress?.(body.byteLength);return body;}
          await cache.delete(url);
        }
      }catch{/* A broken cache entry is recoverable over the network. */}
    }
    for(let attempt=0;attempt<2;attempt++){
      try{
        const body=await download(url,attempt>0,progress);
        if(verify&&!await matches(body,file))throw new Error('City file version mismatch');
        progress?.(body.byteLength);
        if(cache)void cache.put(url,new Response(body)).catch(()=>{ /* Cache quota is optional. */ });
        return body;
      }catch(cause){
        if(attempt)throw new Error('Could not load '+path.split('/').pop()+'. Check your connection and retry.',{cause});
      }
    }
    throw new Error('Download failed');
  }

  async function prune(){
    try{
      const cache=await storage;if(!cache)return;
      const current=new Set(Object.keys(files).map(urlFor));
      for(const request of await cache.keys())if(!current.has(request.url))await cache.delete(request);
    }catch{/* Best effort, after a successful launch. */}
  }
  return {read,prune,packed:!!files['data/terrain-v1.bin']};
}
export type CityAssets=ReturnType<typeof cityAssets>;
