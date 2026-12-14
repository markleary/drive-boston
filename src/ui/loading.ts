// The title lives in index.html, so it can paint before the game module arrives.
const tips=[
  'Storrow Drive overpasses are low. Box trucks get “Storrowed” every September.',
  'Rotaries: traffic already in the circle has the right of way. In theory.',
  'The Big Dig put I-93 underground. Follow the overhead signs in the tunnels.',
  'Park in the Seaport and walk to the North End. There are no spots on Hanover Street.',
  'The Harvard Bridge on Mass Ave is 364.4 smoots long, plus or minus one ear.',
];
const el=(id:string)=>document.getElementById(id)!;
let tipTimer:number|undefined,shown=0,failed=false;
function begin(){
  let tip=Math.floor(Math.random()*tips.length);
  function showTip(){
    el('welcome-tip').textContent=tips[tip];
    el('welcome-tip-count').textContent=`TIP ${String(tip+1).padStart(2,'0')} / ${String(tips.length).padStart(2,'0')}`;
    tip=(tip+1)%tips.length;
  }
  showTip();
  tipTimer=window.setInterval(showTip,6000);
}
function stage(message:string,progress:number){
  if(failed||progress<shown)return;
  shown=progress;
  const pct=Math.floor(progress*100);
  if(el('loading-copy').textContent===message&&el('loading-pct').textContent===pct+'%')return;
  el('loading-progress').style.width=(progress*100).toFixed(1)+'%';
  el('loading-pct').textContent=pct+'%';
  el('loading-track').setAttribute('aria-valuenow',String(pct));
  el('loading-track').setAttribute('aria-valuetext',message+' · '+pct+'%');
  el('loading-copy').textContent=message;
  el('welcome-veil').style.opacity=(.70-.30*progress).toFixed(3);
}
export const loading={
  begin,stage,
  // The first 70% is the fraction of the city package actually read. Count
  // bytes after HTTP decoding so both cached and gzip responses work.
  data(_path:string,loaded:number,total:number){
    if(!total)return;
    stage(`City data · ${(loaded/1e6).toFixed(1)} / ${(total/1e6).toFixed(1)} MB`,.7*loaded/total);
  },
  fail(message:string){
    failed=true;clearInterval(tipTimer);
    el('loading-copy').textContent=message;
    el('loading-copy').style.color='#ffd1ad';
    el('loading-retry').hidden=false;
  },
  finish(){clearInterval(tipTimer);},
};
