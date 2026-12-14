import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {cityAssets} from '../src/city-assets.ts';

const base=new URL('https://example.org/drive-boston/');
const entry=value=>({hash:createHash('sha256').update(value).digest('hex'),size:value.length});
const text=body=>new TextDecoder().decode(body);
const quiet=()=>{};

function browser(t,store=new Map()){
  const cache={
    match:async key=>store.get(key)?.clone(),
    put:async(key,response)=>{store.set(key,response);},
    keys:async()=>Array.from(store.keys(),url=>new Request(url)),
    delete:async request=>store.delete(request.url??request),
  };
  t.mock.method(globalThis,'fetch',async()=>{throw new Error('Unexpected request');});
  globalThis.window=globalThis;
  globalThis.caches={open:async name=>{assert.equal(name,'drive-boston-city-v1:/drive-boston/');return cache;}};
  t.after(()=>{delete globalThis.window;delete globalThis.caches;});
  return cache;
}

test('a new release reuses unchanged data and replaces only the changed file',async t=>{
  const saved=new Map();
  browser(t,saved);
  const first={'data/city.json':entry('A'),'data/tiles/t_0_0.bin':entry('tile')};
  const calls=[];
  globalThis.fetch=async url=>{
    calls.push(url);
    const file=new URL(url);
    assert.equal(file.origin,base.origin);
    assert.ok(file.pathname.startsWith(base.pathname));
    const value=file.pathname.includes('/tiles/')?'tile':file.searchParams.get('v')===entry('A').hash?'A':'B';
    return new Response(value);
  };
  const a=cityAssets(base,first,quiet);
  for(const path in first)await a.read(path);
  assert.equal(saved.size,2);
  const b=cityAssets(base,{...first,'data/city.json':entry('B')},quiet);
  assert.equal(text(await b.read('data/tiles/t_0_0.bin')),'tile');
  assert.equal(text(await b.read('data/city.json')),'B');
  assert.equal(calls.length,3);
  assert.equal(saved.size,3);
  await b.prune();
  assert.equal(saved.size,2);
  assert.ok(!saved.has(calls[0]));
});

test('progress counts actual chunks after HTTP decoding and ignores tile traffic',async t=>{
  browser(t);
  const seen=[];
  const files={'data/map':entry('abcde'),'data/tiles/a.bin':entry('xyz')};
  const assets=cityAssets(base,files,(path,n,total)=>seen.push([path,n,total]));
  globalThis.fetch=async url=>new Response(new ReadableStream({
    start(c){
      for(const s of (url.includes('/tiles/')?['xyz']:['ab','c','de']))c.enqueue(new TextEncoder().encode(s));
      c.close();
    },
  }),{headers:{'content-length':'2','content-encoding':'gzip'}});
  await assets.read('data/map');
  await assets.read('data/tiles/a.bin');
  assert.deepEqual(seen.slice(0,3),[2,3,5].map(n=>['data/map',n,5]));
  assert.ok(seen.every(([path,n,total])=>path==='data/map'&&n<=5&&total===5));
});

test('a stale HTTP response retries with cache reload and a quota error still allows play',async t=>{
  const cache=browser(t);
  let writes=0;
  cache.put=async()=>{writes++;throw new DOMException('full','QuotaExceededError');};
  const files={'data/map':entry('new')},requests=[];
  globalThis.fetch=async(_,options)=>{
    requests.push(options.cache);
    return new Response(options.cache==='reload'?'new':'old');
  };
  const assets=cityAssets(base,files,quiet);
  assert.equal(text(await assets.read('data/map')),'new');
  assert.deepEqual(requests,['default','reload']);
  assert.equal(writes,1);
});
