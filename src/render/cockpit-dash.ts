import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { isElectricCar, type PlayerCarId } from '../simulation/player-cars.ts';
import { createCenterScreen, createCluster } from './cockpit-instruments.ts';

type Point = [number,number,number];
const paint:Record<PlayerCarId,number>={
  'harbor-s4':0xc8c5b0,'subaru-wrx':0x1767d9,'maserati-gt2-stradale':0xfcd015,
  'mclaren-gt':0xc87935,'mclaren-720s':0x176bc1,'supra-mk4':0xb91823,
  'tesla-model-3-performance':0xc11122,'moving-truck':0xf2eee1,
};

/** Millimetre-scale grain, in vehicle space so it continues round the dash. */
function grain(){
  const n=128,data=new Uint8Array(n*n*4);
  let seed=112;
  for(let i=0;i<data.length;i+=4){
    seed=Math.imul(1664525,seed)+1013904223|0;
    data[i]=data[i+1]=data[i+2]=188+(seed>>>26);data[i+3]=255;
  }
  const t=new THREE.DataTexture(data,n,n);t.wrapS=t.wrapT=THREE.RepeatWrapping;
  t.generateMipmaps=true;t.minFilter=THREE.LinearMipmapLinearFilter;t.needsUpdate=true;
  return t;
}

/** Driver-relative metres, +X to the right, -Z towards the windscreen.
 * Bake the static cabin into one mesh per finish. */
export function createDashboard(scene:THREE.Scene,id:PlayerCarId){
  const ev=isElectricCar(id),wrx=id==='subaru-wrx',supra=id==='supra-mk4',truck=id==='moving-truck';
  const gt=id==='mclaren-gt',s=id==='mclaren-720s',gt2=id==='maserati-gt2-stradale',harbor=id==='harbor-s4';
  const sports=gt||s||gt2;
  const surface=(color:number,roughness=.68,metalness=.08)=>new THREE.MeshStandardMaterial({color,roughness,metalness,side:THREE.DoubleSide});
  const black=surface(0x0e1013),plastic=surface(0x25272c,.46),piano=surface(0x12151a,.22,.36);
  const leather=surface(gt?0x4c423b:gt2?0x343742:truck?0x504e49:0x33363b,.84);
  const insert=surface(ev?0xc1c4c8:gt?0x71503d:harbor?0x856146:truck?0x736f66:0x494c51,.65);
  leather.map=grain();insert.map=leather.map;
  const metal=surface(0xb6bdc5,.32,.45),gunmetal=surface(0x626971,.33,.42);
  const accent=surface(wrx?0xd32727:gt2?0x237bd7:gt?0xf4bd56:s?0xf06913:0xc7c6b8);
  const body=surface(paint[id],.27,.2),batches=new Map<THREE.Material,THREE.BufferGeometry[]>();
  type Material=THREE.Material;
  function add(mat:Material,g:THREE.BufferGeometry){
    const geo=g.index?g.toNonIndexed():g;
    if(geo!==g)g.dispose();
    geo.deleteAttribute('uv');
    if(mat===leather||mat===insert){
      const p=geo.getAttribute('position'),uv=[];
      for(let i=0;i<p.count;i++)uv.push((p.getX(i)+p.getZ(i)*.46)*7,(p.getY(i)-p.getZ(i)*.86)*7);
      geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    }
    if(!batches.has(mat))batches.set(mat,[]);
    batches.get(mat)!.push(geo);
  }
  function box(mat:Material,pos:Point,size:Point,r=0,pitch=0,yaw=0,roll=0){
    const g=r?new RoundedBoxGeometry(...size,2,r):new THREE.BoxGeometry(...size);
    add(mat,g.rotateZ(roll).rotateX(pitch).rotateY(yaw).translate(...pos));
  }
  function pipe(mat:Material,points:Point[],r:number,segments=16){
    const path=new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p)));
    add(mat,new THREE.TubeGeometry(path,segments,r,8,false));
  }
  function disc(mat:Material,x:number,y:number,z:number,r:number,d:number){
    add(mat,new THREE.CylinderGeometry(r,r,d,32).rotateX(Math.PI/2).translate(x,y,z));
  }
  function ring(mat:Material,x:number,y:number,z:number,r:number,t:number){
    add(mat,new THREE.TorusGeometry(r,t,8,40).translate(x,y,z));
  }
  function vent(x:number,y:number,z:number,w=.121,h=.06,vertical=false){
    box(black,[x,y,z-.043],[w-.003,h-.004,.112],.013);
    box(gunmetal,[x,y,z],[w,h,.043],.011);
    box(black,[x,y,z+.009],[w-.009,h-.009,.029],.008);
    for(let i=-2;i<=2;i++){
      if(vertical)box(plastic,[x+i*w*.142,y,z+.024],[.003,h-.02,.007]);
      else box(plastic,[x,y+i*h*.145,z+.024],[w-.018,.003,.007]);
    }
    box(metal,[x,y,z+.029],vertical?[.006,h*.72,.007]:[w*.74,.004,.007],.002);
    box(gunmetal,[x,y,z+.033],[.019,.01,.012],.004);
  }
  function roundVent(x:number,y:number,z:number,r=.048){
    disc(plastic,x,y,z-.044,r+.004,.131);disc(black,x,y,z+.021,r,.005);
    ring(gt?metal:gunmetal,x,y,z+.025,r,.003);
    for(let i=0;i<6;i++)box(plastic,[x,y,z+.025],[r*1.75,.002,.008],0,0,0,i*Math.PI/6);
    if(gt){
      disc(gunmetal,x,y,z+.034,.016,.022);ring(metal,x,y,z+.046,.014,.002);
    }else box(metal,[x,y,z+.032],[r*1.6,.005,.006],.002);
    disc(metal,x,y,z+.037,.006,.009);
  }
  function knob(x:number,y:number,z:number,r=.018){
    disc(black,x,y,z,r*1.17,.024);disc(gunmetal,x,y,z+.014,r,.022);
    ring(metal,x,y,z+.024,r,.0017);disc(piano,x,y,z+.026,r*.82,.005);
    box(metal,[x,y+r*.62,z+.03],[.002,r*.32,.002]);
  }
  function screen(name:string,map:THREE.Texture,pos:Point,w:number,h:number,pitch:number,yaw=0){
    const mesh=new THREE.Mesh(new THREE.PlaneGeometry(w,h),new THREE.MeshBasicMaterial({map,toneMapped:false}));
    mesh.name=name;mesh.position.set(...pos);mesh.rotation.set(pitch,yaw,0,'YXZ');scene.add(mesh);
    return mesh.material;
  }

  // Deep fascia and scuttle. The top rolls down towards the windscreen seal.
  const left=truck?-.53:-.425,right=truck?1.52:1.19,mid=(left+right)/2,width=right-left;
  box(black,[mid,-.64,-.938],[width,.77,.30],.04);
  box(leather,[mid,-.266,ev?-.915:-.95],[width,.163,ev?.41:.36],.057,.06);
  box(insert,[mid,-.337,ev?-.856:-.899],[width-.018,.146,ev?.281:.237],.032);
  box(black,[mid,-.519,-.824],[width,.246,.243],.042);
  box(black,[mid,-.19,-1.083],[width,.02,.048],.009);
  for(const x of [0,mid*2]){
    box(black,[x,-.18,-1.002],[.43,.014,.047],.007);
    for(let i=-1;i<=1;i++)box(plastic,[x,-.173,-1.002+i*.011],[.407,.003,.003]);
  }
  // A narrow sight of the hood, with the WRX's raised intercooler scoop.
  box(body,[mid,-.309,-1.51],[width+.06,.173,1.09],.074,-.107);
  for(const x of [left+.118,right-.118])box(body,[x,-.291,-1.52],[.21,.19,1.07],.091,-.115);
  if(wrx){
    box(body,[mid,-.237,-1.437],[.53,.096,.558],.047,-.134);
    box(body,[mid,-.207,-1.577],[.429,.078,.31],.036,-.032);
  }
  for(const x of [-.016,.667]){
    pipe(black,[[x-.24,-.169,-1.125],[x,-.162,-1.17],[x+.26,-.17,-1.16]],.005);
    pipe(plastic,[[x-.34,-.195,-1.083],[x-.18,-.171,-1.128],[x,-.161,-1.16]],.005);
  }
  // The mirror glass shares the car's environment capture, so the frame
  // doesn't need a second city render for the sliver visible past the pillar.
  const mirror=surface(0xe0f1ff,.058,.93);
  const my=truck?-.059:-.119,mz=truck?-.87:-.691;
  const mw=truck?.158:.218,mh=truck?.335:.117;
  // Glazing surrounds, inner door skins, sill cap and door pulls.
  const top=sports?.198:truck?.33:.236,header=truck?-.667:sports?-.426:-.488;
  for(const [side,x] of [[-1,left],[1,right]]){
    const cap=x-side*.084;
    const mx=x+side*(truck?.28:.175),turn=side<0?.37:-.56;
    pipe(black,[[x,-.218,-.737],[mx-side*.08,my-.057,mz-.017],[mx,my-.036,mz-.023]],.021);
    box(truck?plastic:body,[mx,my,mz-.041],[mw+.022,mh+.022,.094],.047,-.1,turn);
    box(black,[mx-side*.01,my,mz-.003],[mw+.009,mh+.01,.042],.021,-.1,turn);
    box(mirror,[mx-side*.016,my,mz+.007],[mw-.007,mh-.007,.028],.014,-.1,turn);
    // Return the dash around the corner into the door card.
    box(leather,[x-side*.106,-.271,ev?-.842:-.785],[.18,.166,.19],.051);
    box(insert,[x-side*.103,-.339,-.778],[.173,.118,.167],.026);
    const edge:Point[]=[[x,-.239,-.972],[x-side*.019,.01,truck?-.844:-.729],[cap,top,header],[cap,top,.49]];
    pipe(black,edge,.043);pipe(leather,edge.map(([a,b,c])=>[a-side*.006,b,c+.01]),.041);
    pipe(plastic,edge.map(([a,b,c])=>[a-side*.033,b,c-.017]),.009);
    box(black,[x-side*.036,-.34,.615],[.124,1.38,.43],.024);
    box(leather,[cap,-.109,.425],[.096,top*2+.51,.141],.028,-.14);
    box(plastic,[cap-side*.046,-.084,.42],[.033,.116,.062],.011);
    box(black,[cap-side*.065,-.339,.42],[.01,.52,.044],0,0,0,-side*.047);
    box(black,[x+side*.012,-.543,-.124],[.106,.693,1.91],.036);
    box(leather,[x,-.237,-.113],[.116,.123,1.85],.04);
    box(insert,[x-side*.014,-.347,-.111],[.122,.137,1.79],.03);
    box(plastic,[x-side*.056,-.443,-.092],[.115,.091,1.32],.033);
    box(piano,[x-side*.075,-.331,-.465],[.038,.072,.226],.018);
    pipe(metal,[[x-side*.09,-.33,-.559],[x-side*.11,-.343,-.511],[x-side*.105,-.334,-.405]],.009);
    pipe(ev?accent:gunmetal,[[x-side*.057,-.257,-.585],[x-side*.061,-.259,-.49],[x-side*.063,-.26,.42]],.002);
    // Perforated sail speaker with concentric trim.
    box(leather,[x-side*.065,-.196,-.875],[.125,.106,.13],.045);
    disc(black,x-side*.078,-.174,-.818,.032,.025);
    ring(gunmetal,x-side*.078,-.174,-.804,.031,.001);
    for(let j=-3;j<=3;j++)box(plastic,[x-side*.078,-.174+j*.006,-.805],[.053-Math.abs(j)*.006,.003,.003]);
  }
  box(leather,[mid,top+.039,.052],[width,.136,Math.abs(header)*2+.1],.036);
  pipe(black,[[left+.068,top-.033,header],[mid,top-.004,header-.023],[right-.068,top-.033,header]],.021);
  // A head turn across the cabin exposes the passenger seat and rear bulkhead.
  box(black,[mid,-.31,.755],[width,1.32,.12]);
  const seatX=2*mid;
  box(leather,[seatX,-.695,-.1],[.506,.155,.527],.07);
  box(leather,[seatX,-.359,.192],[.456,.647,.156],.068,.215);
  box(insert,[seatX,-.357,.13],[.314,.54,.08],.04,.215);
  if(!sports)for(const dx of [-.063,.063])box(gunmetal,[seatX+dx,-.062,.254],[.012,.126,.012]);
  box(leather,[seatX,.012,.246],[sports?.281:.237,sports?.255:.194,.168],.067,.12);
  for(const side of [-1,1]){
    const x=seatX+side*.187;
    box(leather,[x,-.362,.109],[.103,.553,sports?.237:.169],.05,.22,-side*.23);
    pipe(sports||wrx?accent:insert,[[x,-.601,-.039],[x,-.366,sports?-.009:.025],[x,-.112,.094]],.002,8);
  }
  // The footwell and shroud stop the scenery showing below a turned wheel.
  box(black,[mid,-.956,0],[width,.16,1.64]);box(plastic,[0,-.389,-.667],[.146,.134,.236],.042,-.21);
  if(!ev){
    box(plastic,[mid,-.422,-.794],[width-.154,.25,.084],.034);
    box(leather,[mid+.015,-.53,-.722],[.328,.422,.155],.049,-.204);
    for(const side of [-1,1])box(gunmetal,[mid+side*.15,-.518,-.65],[.012,.365,.019],.006,-.204);
  }
  if(!ev)for(const side of [-1,1]){
    pipe(black,[[side*.04,-.351,-.61],[side*.156,-.315,-.625]],.009,2);
    box(plastic,[side*.186,-.312,-.625],[.082,.036,.036],.014,0,0,side*.095);
    for(let i=0;i<3;i++)box(gunmetal,[side*(.192+i*.006),-.312,-.625],[.002,.037,.037],.0015);
  }

  const cluster=ev?undefined:createCluster(id);
  if(cluster){
    const y=truck?-.253:-.232,z=truck?-.77:-.755;
    const w=supra?.386:wrx?.366:truck?.412:.352,h=w*.36;
    const podTop=y+h/2+.018;
    // Recessed cluster and projecting brow, flatter on the folding 720S display.
    box(piano,[0,y,z-.032],[w+.07,h+.044,.106],s?.021:.043,-.218);
    box(black,[0,y,z+.016],[w+.031,h+.026,.04],.017,-.218);
    const lip:Point[]=[[-w*.64,y-.03,z+.026],[-w*.59,y+.043,z+.035],[-w*.48,y+h*.54,z+.058],
      [0,y+h*.60+(s?.006:.018),z+.063],[w*.48,y+h*.54,z+.058],[w*.59,y+.043,z+.035],[w*.64,y-.03,z+.026]];
    if(!s){
      box(leather,[0,podTop-.055,z-.094],[w+.087,.108,.214],.048,-.16);
      pipe(leather,lip,.016,40);
      pipe(accent,lip.map(([x,y,z])=>[x,y+.004,z+.015]),.001,40);
    }else pipe(gunmetal,lip,.006,40);
    screen('Driver instruments',cluster.map,[0,y,z+.039],w,h,-.218);
  }

  const center=supra||truck?undefined:createCenterScreen(id);
  let display:THREE.MeshBasicMaterial|undefined,updateClock:(()=>void)|undefined;
  if(ev&&center){
    // Highland's uninterrupted vent, light band and landscape tablet.
    accent.emissive.setHex(0xff421d);accent.color.setHex(0xff5824);
    box(piano,[mid,-.24,-.702],[width,.077,.051],.013);
    box(gunmetal,[mid,-.216,-.683],[width,.024,.046],.008);
    box(accent,[mid,-.196,-.706],[width-.266,.003,.013],.001);
    for(const [side,x] of [[-1,left],[1,right]]){
      pipe(accent,[[x-side*.135,-.196,-.706],[x-side*.109,-.198,-.698],[x-side*.108,-.205,-.678],[x-side*.058,-.257,-.585]],.002);
    }
    box(insert,[mid,-.308,-.71],[width,.079,.069],.017);
    box(piano,[.396,-.277,-.646],[.365,.228,.029],.013,-.162);
    display=screen('Center touchscreen',center.map,[.396,-.274,-.63],.348,.202,-.162);
  }else if((gt||s)&&center){
    const cx=s?.406:.365;
    roundVent(-.312,-.239,-.709);
    box(leather,[.359,-.346,-.72],[.3,.41,.13],.059,-.115);
    box(metal,[.355,-.366,-.654],[s?.279:.225,.375,.052],.025,-.115);
    box(piano,[.355,-.369,-.643],[s?.261:.205,.358,.051],.024,-.115);
    roundVent(s?.268:.312,-.215,-.622,.04);
    if(gt)roundVent(.41,-.215,-.622,.04);
    else{
      vent(.409,-.221,-.621,.161,.052);
      for(let i=0;i<3;i++)knob(.264,-.295-.065*i,-.597,.021);
    }
    display=screen('IRIS navigation',center.map,[cx,-.37,-.607],.155,.198,-.115);
    knob(cx,-.499,-.589,.019);
    for(const side of [-1,1])box(gunmetal,[cx+.047*side,-.496,-.587],[.032,.016,.012],.005);
    if(s){disc(metal,.395,-.554,-.581,.021,.022);disc(accent,.395,-.554,-.567,.017,.01);}
    pipe(leather,[[-.39,-.265,-.731],[-.361,-.204,-.721],[-.312,-.181,-.721],[-.241,-.18,-.734],[-.12,-.152,-.771]],.016);
  }else if(gt2&&center){
    for(const x of [-.313,.313])vent(x,-.222,-.688,.143,.069);
    box(black,[.468,-.346,-.647],[.286,.151,.029],.014,-.092,-.14);
    display=screen('Maserati central display',center.map,[.465,-.344,-.629],.272,.135,-.092,-.14);
    vent(.877,-.317,-.69,.506,.041);
    for(const [i,color] of [0x0ea363,0xffffff,0xdf2031].entries())box(surface(color),[.799+i*.046,-.317,-.654],[.046,.005,.004]);
    box(body,[.422,-.515,-.516],[.184,.038,.28],.018,.63);
    box(piano,[.422,-.504,-.509],[.17,.038,.263],.018,.63);
    knob(.422,-.462,-.57,.042);
  }else if(wrx&&center){
    vent(-.321,-.243,-.704,.123,.067);
    box(gunmetal,[.391,-.335,-.71],[.345,.361,.105],.051,-.179);
    box(piano,[.391,-.335,-.691],[.327,.343,.094],.046,-.179);
    display=screen('STARLINK navigation',center.map,[.391,-.329,-.636],.164,.264,-.179);
    for(const side of [-1,1]){
      vent(.391+side*.14,-.264,-.668,.049,.134,true);
      knob(.391+side*.108,-.331,-.63,.013);
      for(let i=0;i<3;i++)box(plastic,[.391+side*.108,-.364-i*.027,-.629+i*.005],[.028,.022,.013],.006);
    }
    pipe(accent,[[.561,-.369,-.709],[.73,-.343,-.708],[1.1,-.33,-.712]],.0015);
  }else if(supra){
    // A80: wrap the center stack towards the driver. Vents, two rows of
    // climate switches and a double-DIN cassette deck predate touchscreens.
    box(plastic,[.361,-.37,-.706],[.282,.429,.119],.058,-.22,-.157);
    pipe(leather,[[.075,-.142,-.709],[.265,-.149,-.696],[.414,-.187,-.663],[.497,-.345,-.595],[.533,-.595,-.428]],.015,32);
    roundVent(-.317,-.251,-.697,.039);roundVent(.413,-.241,-.642,.039);
    const lcd=surface(0x101c13);lcd.emissive.setHex(0x0f3213);
    box(black,[.311,-.231,-.656],[.081,.032,.028],.009);
    const clock=document.createElement('canvas');clock.width=256;clock.height=80;
    const clockFace=clock.getContext('2d')!;
    const clockMap=new THREE.CanvasTexture(clock);clockMap.colorSpace=THREE.SRGBColorSpace;
    screen('Supra digital clock',clockMap,[.311,-.231,-.64],.067,.021,0);
    let previous='';
    updateClock=()=>{
      const time=new Date(),text=(time.getHours()%12||12)+':'+String(time.getMinutes()).padStart(2,'0');
      if(text===previous)return;
      previous=text;clockFace.fillStyle='#111e16';clockFace.fillRect(0,0,256,80);
      clockFace.fillStyle='#beff93';clockFace.font='bold 69px monospace';clockFace.textAlign='center';clockFace.fillText(text,128,64);
      clockMap.needsUpdate=true;
    };
    for(let row=0;row<2;row++){
      knob(.443,-.312-row*.058,-.594+.013*row,.019);
      for(let j=0;j<5;j++){
        const x=.274+j*.031,y=-.312-row*.058,z=-.632+j*.005+row*.013;
        box(black,[x,y,z],[.03,.023,.024],.004,-.22,-.16);box(metal,[x,y+.003,z+.013],[.012,.002,.001]);
      }
    }
    box(black,[.372,-.456,-.579],[.197,.104,.042],.01,-.22,-.16);
    knob(.306,-.438,-.558,.014);
    box(lcd,[.398,-.428,-.556],[.091,.016,.006],0,-.22,-.16);
    box(plastic,[.39,-.456,-.552],[.122,.01,.009],0,-.22,-.16);
    for(let i=0;i<7;i++)box(gunmetal,[.311+i*.023,-.482,-.56+i*.004],[.018,.009,.008],.002);
    vent(.568,-.244,-.757,.074,.111);
  }else if(truck){
    vent(-.376,-.287,-.692,.134,.1);
    box(insert,[.48,-.383,-.69],[.383,.413,.147],.022);
    for(const x of [.394,.565])vent(x,-.243,-.603,.149,.079);
    box(black,[.482,-.353,-.61],[.31,.094,.027],.008);
    for(const x of [.361,.604])knob(x,-.352,-.592,.024);
    for(let i=0;i<6;i++)box(plastic,[.407+i*.03,-.376,-.586],[.023,.015,.011],.003);
    for(let i=0;i<3;i++)knob(.382+i*.103,-.463,-.592,.033);
    const c=document.createElement('canvas');c.width=512;c.height=96;
    const ctx=c.getContext('2d')!;ctx.fillStyle='#ffcc35';ctx.fillRect(0,0,512,96);
    ctx.fillStyle='#15130e';ctx.font='900 54px Arial';ctx.textAlign='center';ctx.fillText('HEIGHT   12 FT  0 IN',256,69,476);
    const map=new THREE.CanvasTexture(c);map.colorSpace=THREE.SRGBColorSpace;
    screen('Truck clearance label',map,[.421,-.151,-.671],.245,.045,0);
    box(black,[.421,-.156,-.687],[.26,.064,.026],.01);
  }else if(harbor&&center){
    vent(-.323,-.248,-.704);
    box(plastic,[.378,-.383,-.72],[.31,.349,.109],.047,-.083);
    box(piano,[.378,-.271,-.687],[.267,.172,.051],.022,-.111);
    display=screen('Harbor navigation',center.map,[.378,-.268,-.66],.237,.136,-.111);
    for(const x of [.309,.447])vent(x,-.391,-.681,.13,.052);
    for(const x of [.301,.378,.455])knob(x,-.469,-.642,.025);
    for(const x of [-.30,.82])box(metal,[x,-.313,-.705],[x<0?.178:.634,.009,.019],.004);
  }
  for(const [material,parts] of batches){
    const mesh=new THREE.Mesh(mergeGeometries(parts)!,material);
    mesh.name='Cabin trim';scene.add(mesh);parts.forEach(g=>g.dispose());
  }
  return {cluster,center,display,updateClock};
}
