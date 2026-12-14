import {test,expect} from '@playwright/test';

const cityFile=/\/data\/city\.json(?:\?.*)?$/;
const file=(url:string)=>new URL(url).pathname.split('/').at(-1)!;

for(const chunk of ['index','main'])test(`a missing ${chunk} script offers a retry on the welcome screen`,async({page})=>{
  await page.route(`**/assets/${chunk}-*.js`,route=>route.abort());
  await page.goto('/');
  await expect(page.locator('#loading-retry')).toBeVisible();
  await expect(page.locator('#loading-copy')).toContainText('Game download interrupted');
  await expect(page.getByTestId('start-drive')).toBeDisabled();
});

test('welcome paints before the first city byte, recovers a failed download, and reuses verified data',async({page},info)=>{
  test.setTimeout(160000);
  let release!:()=>void,attempts=0;
  const gate=new Promise<void>(done=>{release=done;});
  await page.route(cityFile,async route=>{
    attempts++;
    if(attempts<=2){await gate;await route.abort();}else await route.continue();
  });
  const reads:string[]=[];
  page.on('request',r=>{if(/\/(data|models)\//.test(r.url()))reads.push(file(r.url()));});
  await page.goto('/',{waitUntil:'domcontentloaded'});
  try{
    await expect(page.locator('#loading-track')).toBeVisible();
    await expect.poll(()=>attempts).toBe(1);
    await expect(page.locator('#loading-pct')).toHaveText('0%');
    await expect(page.getByTestId('start-drive')).toBeDisabled();
    await page.screenshot({path:info.outputPath('waiting-for-first-byte.png')});
  }finally{release();}
  const retry=page.locator('#loading-retry');
  await expect(retry).toBeVisible();
  await expect(page.locator('#loading-copy')).toContainText('city.json');
  expect(attempts).toBe(2);
  await retry.click();
  await expect(page.getByTestId('start-drive')).toBeEnabled({timeout:70000});
  expect(reads).toContain('terrain-v1.bin');
  expect(reads).not.toContain('elevation.bin');
  // Request interception disables Chrome's own HTTP cache. Preserve the city
  // cache but corrupt a single entry, exactly the same size as the original.
  const keys=await page.evaluate(async()=>{
    const name=(await caches.keys()).find(k=>k.startsWith('drive-boston-city-v1:'))!;
    const cache=await caches.open(name);
    const keys=await cache.keys(),request=keys.find(r=>r.url.includes('transit.json'))!;
    const bytes=new Uint8Array(await (await cache.match(request))!.arrayBuffer());
    bytes[0]^=1;
    await cache.put(request,new Response(bytes));
    return keys.map(r=>r.url);
  });
  expect(keys.some(url=>url.includes('terrain-v1.bin?v='))).toBe(true);
  reads.length=0;
  await page.reload({waitUntil:'domcontentloaded'});
  await expect(page.getByTestId('start-drive')).toBeEnabled({timeout:70000});
  expect(reads.filter(n=>!n.startsWith('t_'))).toEqual(['transit.json']);
  expect(attempts).toBe(3);
});

test('city downloads still work without storage and a delayed engine bank cannot block the horn',async({page})=>{
  test.setTimeout(100000);
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
    Object.defineProperty(window,'caches',{get(){throw new DOMException('Blocked','SecurityError');}});
    const shots:number[]=[];Object.assign(window,{shots});
    const start=AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start=function(...args){
      if(!this.loop&&this.buffer)shots.push(this.buffer.duration);
      return start.apply(this,args);
    };
  });
  let release!:()=>void;
  const gate=new Promise<void>(done=>{release=done;});
  await page.route('**/audio/mclaren-gt-*.mp3*',async route=>{await gate;await route.continue();});
  try{
    await page.goto('/');
    const start=page.getByTestId('start-drive');
    await expect(start).toBeEnabled({timeout:75000});
    const sound=()=>page.evaluate(()=>(window as any).__backbay.snapshot().audio);
    expect((await sound()).context).toBe('not-started');
    await start.click();
    await expect.poll(async()=>(await sound()).paused).toBe(false);
    expect((await sound()).engineProfile).toBe('generic');
    await page.keyboard.press('f');
    await expect.poll(()=>page.evaluate(()=>(window as any).shots)).toContain(2);
    expect(errors).toEqual([]);
  }finally{release();}
});
