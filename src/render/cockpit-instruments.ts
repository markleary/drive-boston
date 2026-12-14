import * as THREE from 'three';
import type { PhysicsVehicleState } from '../physics/vehicle.ts';
import { ENGINES, isElectricCar, type PlayerCarId } from '../simulation/player-cars.ts';

type Context = CanvasRenderingContext2D;
type Dial = { x:number; y:number; r:number; max:number; step:number; unit:string; red?:number };
const white='#f5f9ff', red='#ff4737', ice='#83dfff', gold='#ffad39', steel='#a2b1c2';
function panel(width:number,height:number){
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
  return canvas.getContext('2d')!;
}
function texture(c:Context){
  const t=new THREE.CanvasTexture(c.canvas);
  t.colorSpace=THREE.SRGBColorSpace;t.generateMipmaps=false;t.minFilter=THREE.LinearFilter;
  return t;
}
function label(c:Context,text:string|number,x:number,y:number,size:number,color=white,weight=500){
  c.fillStyle=color;c.font=weight+' '+size+'px Arial, sans-serif';
  c.textAlign='center';c.textBaseline='middle';c.fillText(String(text),x,y);
}
function rect(c:Context,x:number,y:number,w:number,h:number,color:string){
  c.fillStyle=color;c.fillRect(x,y,w,h);
}
function arc(c:Context,x:number,y:number,r:number,start:number,end:number,width:number,color:string){
  c.beginPath();c.arc(x,y,r,start,end);c.lineWidth=width;c.strokeStyle=color;c.stroke();
}
const angle=(v:number)=>Math.PI*(.75+1.5*THREE.MathUtils.clamp(v,0,1));
function dial(c:Context,{x,y,r,max,step,unit,red:limit}:Dial,color:string,ring:string){
  const face=c.createRadialGradient(x,y,0,x,y,r);
  face.addColorStop(0,'#232734');face.addColorStop(.9,'#090d14');face.addColorStop(1,'#000');
  c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fillStyle=face;c.fill();
  arc(c,x,y,r+3,0,2*Math.PI,6,'#14161c');
  arc(c,x,y,r,0,Math.PI*2,2.5,ring);
  if(limit)arc(c,x,y,r*.885,angle(limit/max),angle(1),r*.12,'#ca2923');
  for(let i=0;i<=max/step*4;i++){
    const major=i%4===0,a=angle(i*step/(max*4)),dx=Math.cos(a)*r,dy=Math.sin(a)*r;
    const len=major?.79:.87;
    c.beginPath();c.moveTo(x+dx*.95,y+dy*.95);c.lineTo(x+dx*len,y+dy*len);
    c.strokeStyle=color;c.lineWidth=major?4:1.5;c.stroke();
    if(major)label(c,i*step/4,x+dx*.635,y+dy*.635,r*(max>=100?.183:.231),color,600);
  }
  label(c,unit,x,y+r*.48,r*.138,color);
}
function needle(c:Context,{x,y,r,max}:Dial,v:number){
  c.save();c.translate(x,y);c.rotate(angle(v/max));
  c.fillStyle=red;c.beginPath();c.moveTo(-r*.18,-5);c.lineTo(r*.91,-1.5);c.lineTo(r*.91,1.5);c.lineTo(-r*.18,5);c.fill();
  rect(c,0,-1,r*.88,2,'#ffb27a');
  arc(c,0,0,6,0,2*Math.PI,12,'#11141a');arc(c,0,0,11,0,2*Math.PI,2,'#88888c');
  c.restore();
}

/** The dial artwork is immutable. Repaint just the moving instrument layer
 * when the needle or a readout moves, even with the game's HUD hidden. */
export function createCluster(id:Exclude<PlayerCarId,'tesla-model-3-performance'>){
  const base=panel(800,288),c=panel(800,288),map=texture(c);
  const supra=id==='supra-mk4',truck=id==='moving-truck',wrx=id==='subaru-wrx',gt=id==='mclaren-gt',maserati=id==='maserati-gt2-stradale';
  const digital=gt||maserati||id==='mclaren-720s',accent=maserati?ice:gt?gold:'#ff7035';
  const limit=ENGINES[id].redline/1000;
  const tach={x:supra?400:241,y:144,r:supra?133:121,max:truck?4:8,step:truck?.5:1,unit:'×1000 r/min',red:limit};
  const speed={x:supra?652:559,y:144,r:supra?109:121,max:truck?80:wrx?180:supra?180:120,step:truck?10:20,unit:'MPH'};
  const ivory=supra?'#eff7bb':white,ring=supra?'#454339':wrx?'#cb3b39':steel;
  rect(base,0,0,800,288,'#07090e');
  if(digital){
    const shade=base.createLinearGradient(0,0,0,288);
    shade.addColorStop(0,'#101d31');shade.addColorStop(.52,'#222837');shade.addColorStop(1,'#070c15');
    const r=127;
    base.fillStyle=shade;base.fillRect(0,0,800,288);
    arc(base,400,144,r,angle(0),angle(1),9,'#596173');
    arc(base,400,144,r,angle((limit-.8)/9),angle(1),10,red);
    for(let i=0;i<=36;i++){
      const a=angle(i/36),dx=Math.cos(a),dy=Math.sin(a);
      base.beginPath();base.moveTo(400+dx*123,144+dy*123);base.lineTo(400+dx*(i%4?119:111),144+dy*(i%4?119:111));
      base.strokeStyle=white;base.lineWidth=2;base.stroke();
      if(i%4===0)label(base,i/4,400+dx*99,144+dy*99,22,i>=32?red:white);
    }
    label(base,'MPH',400,164,18);label(base,'RPM × 1000',400,265,15,steel);
    label(base,maserati?'GT2':gt?'GT':'720S',178,68,24,white,700);
    label(base,'ENGINE',171,115,16,steel);label(base,maserati?'BOOST':'TRANSMISSION',643,121,16,steel);
    label(base,maserati?'SPORT':'COMFORT',626,68,20,accent,700);
    for(const x of [64,550])for(const y of [93,204])rect(base,x,y,185,2,'#7a8698');
  }else{
    dial(base,tach,ivory,ring);dial(base,speed,ivory,ring);
    if(supra){
      // The US A80's small left instrument, large central tach and right speedo.
      arc(base,150,144,106,0,Math.PI*2,4,ring);
      label(base,'MPH',150,158,17,ivory);rect(base,91,182,118,1,ivory);
    }else{
      for(const x of [66,734]){
        // Printed side scales. The lit segments follow speed and engine speed.
        for(let i=0;i<15;i++)rect(base,x-15,220-i*11,30,6,'#30353c');
        label(base,x<400?'RPM':'MPH',x,247,14,steel);
      }
      label(base,'MPH',400,154,16,white);rect(base,363,176,74,2,ring);
    }
  }
  let lastSpeed=-1,lastRpm=-1,lastGear=0,lastBoost=-1;
  function update(s:PhysicsVehicleState){
    const mph=Math.round(Math.abs(s.speed)*2.236936),rpm=Math.round(s.rpm/10)*10,boost=maserati?Math.round(s.turboBoost*100):0;
    if(mph===lastSpeed&&rpm===lastRpm&&s.gear===lastGear&&boost===lastBoost)return;
    lastSpeed=mph;lastRpm=rpm;lastGear=s.gear;lastBoost=boost;
    c.drawImage(base.canvas,0,0);
    const gear=s.gear<0?'R':String(s.gear);
    if(digital){
      const end=angle(rpm/9000);
      arc(c,400,144,127,angle(0),end,9,rpm>=(limit-.8)*1000?red:accent);
      arc(c,400,144,121,end-.018,end+.018,28,white);
      label(c,mph,400,115,76,white,600);label(c,gear,400,211,55,accent,700);
      label(c,rpm+' rpm',171,153,24);
      if(maserati){
        rect(c,568,152,151,14,'#383f47');rect(c,568,152,1.51*boost,14,ice);
      }else label(c,s.gear<0?'REVERSE':'AUTO',643,162,25);
    }else{
      needle(c,tach,rpm/1000);needle(c,speed,mph);
      const x=supra?150:400;
      label(c,mph,x,110,supra?64:51,ivory,600);
      label(c,gear,x,207,37,truck?gold:ivory,700);
      if(!supra)for(let i=0;i<15;i++){
        if(i<15*rpm/(1000*limit))rect(c,51,220-i*11,30,6,i>=13?red:wrx?white:gold);
        if(i<15*mph/speed.max)rect(c,719,220-i*11,30,6,wrx?white:ice);
      }
    }
    map.needsUpdate=true;
  }
  return {map,update};
}

/** The existing navigation canvas supplies the roads, route and car marker,
 * including when the freestanding HUD is hidden. */
export function createCenterScreen(id:PlayerCarId){
  const ev=isElectricCar(id),tall=id==='mclaren-gt'||id==='mclaren-720s'||id==='subaru-wrx';
  const w=tall?288:512,h=tall?432:288,c=panel(w,h),map=texture(c);
  let lastUpdate=-Infinity,lastSpeed=-1,lastGear=0,lastDark=false,lastPower=0,lastBraking=false;
  function update(s:PhysicsVehicleState,nav:HTMLCanvasElement,now:number,dark:boolean,throttle:number){
    const mph=Math.round(Math.abs(s.speed)*2.236936);
    // The Tesla's drive bar represents demand and lift-off regeneration.
    const power=Math.round(s.braking||Math.abs(throttle)<.05?(mph>0?-Math.min(32,mph*4):0):Math.abs(throttle)*88);
    if(now-lastUpdate<120&&dark===lastDark&&(!ev||(mph===lastSpeed&&lastGear===s.gear&&power===lastPower&&s.braking===lastBraking)))return;
    lastUpdate=now;lastSpeed=mph;lastGear=s.gear;lastDark=dark;lastPower=power;lastBraking=s.braking;
    const light=ev&&!dark,fg=light?'#141d26':white;
    rect(c,0,0,w,h,light?'#eef0f2':'#101822');
    const x=ev?188:0,y=ev?0:36,bottom=tall?54:32;
    const nw=w-x,nh=h-y-bottom;
    if(nav.width&&nav.height){
      const scale=Math.min(nav.width/nw,nav.height/nh);
      c.globalAlpha=dark?.48:1;
      c.drawImage(nav,(nav.width-nw*scale)/2,(nav.height-nh*scale)/2,nw*scale,nh*scale,x,y,nw,nh);
      c.globalAlpha=1;
    }
    if(ev){
      label(c,mph,70,54,72,fg,600);label(c,'MPH',70,103,17,fg,600);
      for(const [i,letter] of Array.from('PRND').entries())label(c,letter,31+i*23,149,18,letter===(s.gear<0?'R':'D')?fg:'#969da3',700);
      rect(c,19,128,148,3,'#adb3b8');rect(c,78,127,power,5,power<0?'#00ae6c':fg);
      // Plan view of the red car between lane lines.
      for(const side of [-1,1]){
        c.beginPath();c.moveTo(95+side*29,150);c.lineTo(95+side*75,255);c.lineWidth=3;c.strokeStyle=steel;c.stroke();
      }
      c.beginPath();c.roundRect(74,161,42,83,13);c.fillStyle='#b81925';c.fill();
      c.beginPath();c.roundRect(78,178,34,46,8);c.fillStyle='#24303c';c.fill();
      if(s.braking)for(const i of [76,101])rect(c,i,232,13,5,'#ff6b56');
    }else{
      label(c,'NAVIGATION',w/2,18,15);label(c,'N',w-24,18,16,ice,700);
    }
    rect(c,0,h-bottom,w,bottom,'#151b23');
    label(c,'68°',36,h-bottom/2,19);label(c,'68°',w-36,h-bottom/2,19);
    label(c,'AUTO',w/2,h-bottom/2,14,steel);
    map.needsUpdate=true;
  }
  return {map,update};
}
