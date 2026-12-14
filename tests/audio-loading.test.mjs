import assert from 'node:assert/strict';
import test from 'node:test';
import {DriveAudio} from '../src/simulation/audio.ts';

// Tiny Web Audio graph so tests can hold individual requests, fail decodes,
// and observe which recording is attached to a source at the Start gesture.
function setup(t,mobile=false){
  const audio=new DriveAudio(mobile), requests=[],sources=[];
  let live=0,active=0,peak=0;
  const param=()=>({value:0,setTargetAtTime(v){this.value=v;},setValueAtTime(){},linearRampToValueAtTime(){}});
  const node=()=>({connect(){},disconnect(){},stop(){},start(){},frequency:param(),gain:param(),playbackRate:param(),Q:param()});
  class Decoder{
    sampleRate=44100;
    async decodeAudioData(name){
      peak=Math.max(peak,++active);
      await Promise.resolve();
      active--;
      if(name==='corrupt')throw new Error('bad audio');
      return {...this.createBuffer(1,this.sampleRate,this.sampleRate),name};
    }
    createBuffer(channels,length,sampleRate){
      const samples=new Float32Array(length);
      return{length,numberOfChannels:channels,sampleRate,duration:length/sampleRate,getChannelData:()=>samples};
    }
  }
  class Context extends Decoder{
    sampleRate=48000;
    currentTime=1;
    state='suspended';
    constructor(){super();live++;}
    async resume(){this.state='running';}
    async close(){this.state='closed';}
    createGain=node;createBiquadFilter=node;createOscillator=node;
    createDynamicsCompressor(){return{...node(),attack:param(),release:param(),threshold:param(),knee:param(),ratio:param()};}
    createBufferSource(){const source=node();sources.push(source);return source;}
  }
  const response=(name,status=200)=>({ok:status===200,status,arrayBuffer:async()=>name});
  const fixture={audio,sources,requests,response,fetch:name=>response(name),get live(){return live;},get peak(){return peak;}};
  const globals={document:Object.assign(new EventTarget(),{hidden:false}),window:new EventTarget(),AudioContext:Context,OfflineAudioContext:Decoder,
    fetch:async(url,options)=>{
      const name=url.split('/').at(-1).split('.')[0];
      requests.push({name,url,...options});
      return fixture.fetch(name,options);
    }};
  t.after(()=>audio.dispose());
  for(const [key,value] of Object.entries(globals)){
    const saved=globalThis[key];
    globalThis[key]=value;
    t.after(()=>{if(saved===undefined)delete globalThis[key];else globalThis[key]=saved;});
  }
  return fixture;
}

async function settle(audio){
  while(audio.pending.size)await Promise.all([...audio.pending.values()].map(p=>p.task));
}

test('Start immediately has the selected engine and truck horn, before the rest of the fleet',async t=>{
  const f=setup(t),{audio,requests,sources}=f;
  audio.setCar('moving-truck');
  await Promise.all([audio.warmup(),audio.warmup()]);
  assert.equal(f.live,0);
  assert.deepEqual(requests.map(r=>r.name),['moving-truck-horn','moving-truck-idle','moving-truck-drive','moving-truck-high']);
  assert.equal(audio.getStatus().activeLoops,0);
  audio.start();audio.start();
  assert.equal(f.live,1);assert.equal(audio.getStatus().engineProfile,'moving-truck');
  audio.horn();
  assert.equal(sources.at(-1).buffer.name,'moving-truck-horn');
  await settle(audio);
  assert.equal(audio.getStatus().loadedCount,audio.getStatus().expectedCount);
  assert.equal(requests.length,new Set(requests.map(r=>r.name)).size);
  assert.ok(!requests.some(r=>r.name==='pond-fountain'));
});

test('slow warmup is bounded, a pending horn responds and timed-out downloads retry once',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const f=setup(t),{audio,requests,response}=f;
  f.fetch=(name,{signal,cache})=>{
    if(name!=='horn'||cache==='reload')return response(name);
    return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(new Error('timeout'))));
  };
  const warm=audio.warmup();t.mock.timers.tick(5001);await warm;
  audio.start();audio.horn();
  assert.equal(audio.getStatus().activeOneShots,2,'two-tone fallback while loading');
  audio.enabled=false;assert.equal(audio.getStatus().activeOneShots,0);
  t.mock.timers.tick(25000);await settle(audio);
  assert.equal(requests.filter(r=>r.name==='horn'&&r.cache==='reload').length,1);
  assert.deepEqual(audio.getStatus().failed,[]);
  assert.equal(audio.buffers.get('horn').name,'horn');
});

test('a selected bank jumps ahead of the desktop queue and recovers from transient or cached failures',async t=>{
  const f=setup(t),{audio,requests,response}=f;
  await audio.warmup();
  const gate=Promise.withResolvers();
  f.fetch=async(name,{cache})=>{
    if(!name.startsWith('subaru-wrx-'))await gate.promise;
    if(cache!=='reload'&&name==='subaru-wrx-idle')return response(name,503);
    if(cache!=='reload'&&name==='subaru-wrx-high')return response('corrupt');
    return response(name);
  };
  audio.start();audio.setCar('subaru-wrx');
  await Promise.all(['idle','drive','high'].map(layer=>audio.pending.get('subaru-wrx-'+layer).task));
  assert.equal(audio.getStatus().engineProfile,'subaru-wrx');
  assert.deepEqual(requests.filter(r=>r.cache==='reload').map(r=>r.name).sort(),['subaru-wrx-high','subaru-wrx-idle']);
  gate.resolve();await settle(audio);
  assert.deepEqual(audio.getStatus().failed,[]);
});

test('mobile switches cancel stale work, serialize decodes and release the old bank',async t=>{
  const f=setup(t,true),{audio,requests,response}=f;
  audio.setCar('supra-mk4');await audio.warmup();
  audio.start();await settle(audio);
  assert.equal(requests.filter(r=>r.name.startsWith('supra-')).length,5);
  const bytes=audio.getStatus().decodedBytes;
  f.fetch=(name,{signal})=>name.startsWith('moving-truck-')?
    new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(new Error('cancelled')))):response(name);
  audio.setCar('moving-truck');audio.setCar('tesla-model-3-performance');await settle(audio);
  assert.ok(requests.some(r=>r.name==='moving-truck-horn'&&r.signal.aborted));
  assert.equal(audio.getStatus().engineProfile,'tesla-model-3-performance');
  assert.equal(audio.getStatus().loadedCount,13);
  assert.equal(requests.filter(r=>r.name.startsWith('tesla-')).length,2);
  assert.ok(requests.some(r=>r.url.endsWith('reverse.wav?v=ufo-pws-3')));
  audio.setCar('supra-mk4');await settle(audio);
  assert.equal(audio.getStatus().decodedBytes,bytes);
  assert.equal(f.peak,1);assert.deepEqual(audio.getStatus().failed,[]);
  assert.ok(!requests.some(r=>r.name.startsWith('mclaren-')));
});

test('reconnecting replaces the fallback engine and restores the horn without reloading healthy clips',async t=>{
  const f=setup(t,true),{audio,requests,response,sources}=f;
  const missing=['horn','engine-idle','engine-drive'];
  f.fetch=name=>response(name,missing.includes(name)?404:200);
  await audio.warmup();audio.start();await settle(audio);
  assert.equal(audio.getStatus().engineProfile,'synthesized');
  assert.equal(audio.getStatus().fallback,true);
  const before=requests.length;
  f.fetch=name=>response(name);
  window.dispatchEvent(new Event('online'));await settle(audio);
  assert.deepEqual(requests.slice(before).map(r=>r.name),missing);
  assert.equal(audio.getStatus().engineProfile,'generic');
  assert.equal(audio.getStatus().fallback,false);
  assert.deepEqual(audio.getStatus().failed,[]);
  audio.horn();
  assert.equal(sources.at(-1).buffer.name,'horn');
});

test('a failed background bank is retried when selected, without bypassing the mute gate',async t=>{
  const f=setup(t),{audio,requests,response}=f;
  audio.enabled=false;
  await audio.warmup();
  assert.equal(requests.length,0);
  f.fetch=name=>response(name,name==='mclaren-gt-high'?404:200);
  audio.start();await settle(audio);
  assert.deepEqual(audio.getStatus().failed,['mclaren-gt-high']);
  const before=requests.length;
  f.fetch=name=>response(name);
  audio.setCar('mclaren-gt');await settle(audio);
  assert.deepEqual(requests.slice(before).map(r=>r.name),['mclaren-gt-high']);
  assert.equal(audio.getStatus().engineProfile,'mclaren-gt');
  audio.horn();
  assert.equal(audio.getStatus().activeOneShots,0);
  assert.equal(audio.getStatus().masterGain,0);
});
