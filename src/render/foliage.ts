import {inLongfellowCorridor} from '../simulation/longfellow.ts';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { canvasTexture, hash, seeded } from './materials.ts';

const windTime={value:0};
/** Detail levels by distance from the observer, on Detailed and on Balanced: the nearest out to the first distance,
 * the middle one out to the second, the coarsest beyond. Each level has its own arrangement of leaf cards (48 small,
 * 24 medium, 12 large), so a tree that swapped whole from one to the next changed shape: from a helicopter 160 m up
 * the second boundary is a ring 277 m out, sweeping across the middle of the view four times a second. Instead a
 * level's cards shrink and the next level's grow, inside the nearer level's range, over `treeLodBands`; the swap
 * of instance pools that follows changes nothing on screen. */
const LOD_DISTANCE={high:[100,320],balanced:[60,210]} as const;
/** The pools are refreshed four times a second (or after 25 m), so the observer may have moved this far since a
 * tree was last sorted: the blend is complete this far short of the level's edge. */
const LOD_LAG=15;
/** Start and end (metres from the observer) of the blend from the first level to the second, then the second to the third. */
export function treeLodBands(high:boolean):[number,number,number,number]{
  const [near,mid]=LOD_DISTANCE[high?'high':'balanced'];
  return [near-LOD_LAG-near*.3,near-LOD_LAG,mid-LOD_LAG-mid*.28,mid-LOD_LAG];
}
const treeLod={value:new THREE.Vector4(...treeLodBands(true))},treeObserver={value:new THREE.Vector3()};
interface TreeSpecies {
  name:string; height:number; spread:number; tall:number; hue:number; color:string;
  taper?:number; cardWidth?:number; parkOnly?:boolean;
  autumn?:{ family:number; count:number; brightness:number; };
}
const BASE_SPECIES:TreeSpecies[]=[
  {name:'maple',height:7.8,spread:3.1,tall:2.5,hue:70,color:'#aabf85'},
  {name:'elm',height:9.4,spread:3.4,tall:3.7,hue:79,color:'#9fb484'},
  {name:'honey locust',height:7.2,spread:3.5,tall:2.0,hue:88,color:'#b7c78c'},
  {name:'white pine',height:10.8,spread:2.7,tall:4.4,hue:97,color:'#9ab396',parkOnly:true},
  {name:'ginkgo',height:9.55,spread:1.9,tall:3.8,hue:60,color:'#c1cd79',taper:.36,cardWidth:.78},
  {name:'red oak',height:7.7,spread:3.55,tall:2.65,hue:93,color:'#9db381',taper:-.22},
];
// Only explicitly planted trees use these late-season crowns. The leaves, branches
// and instance pools are created on the first tile that asks for a variety.
const AUTUMN_SPECIES:TreeSpecies[]=[
  {name:'October elm',height:8.05,spread:3.8,tall:2.75,hue:53,color:'#fff2ce',cardWidth:.86,taper:-.22,autumn:{family:1,count:97,brightness:59}},
  {name:'October honey locust',height:6.4,spread:2.85,tall:1.95,hue:61,color:'#f7edc1',cardWidth:.82,autumn:{family:2,count:125,brightness:57}},
  {name:'October maple',height:6.35,spread:3.1,tall:2.3,hue:35,color:'#fff0c7',cardWidth:.78,autumn:{family:0,count:77,brightness:58}},
];
const SPECIES=[...BASE_SPECIES,...AUTUMN_SPECIES];
const STREET_SPECIES=BASE_SPECIES.flatMap((s,i)=>s.parkOnly?[]:[i]);
const PARK_SPECIES=BASE_SPECIES.map((_,i)=>i);
const explicitSpecies=new Map(AUTUMN_SPECIES.map((s,i)=>[s.name,i+BASE_SPECIES.length]));
const LODS=[0,1,2];
let resources:{bark:THREE.MeshStandardMaterial;leaves:{material:THREE.MeshStandardMaterial;depth:THREE.MeshDepthMaterial}[];geometries:{wood:THREE.BufferGeometry;leaves:THREE.BufferGeometry}[][]}|undefined;
/** `flutter`: a leaf material. Its cards carry `cardCentre` and `cardFade` (see `geometryFor`) and are scaled about
 * their centres by the blend between detail levels at the tree's distance from the observer; areas, not sides, are
 * blended, so the crown keeps its cover half way. The shadow pass draws with the same uniforms (its own camera is
 * the sun's, not the observer). */
function wind(material:THREE.Material,flutter=false){
  material.onBeforeCompile=shader=>{
    shader.uniforms.treeTime=windTime;shader.uniforms.treeLod=treeLod;shader.uniforms.treeObserver=treeObserver;
    shader.vertexShader=`uniform float treeTime;${flutter?'uniform vec4 treeLod;uniform vec3 treeObserver;attribute vec3 cardCentre;attribute float cardFade;':''}\n`+shader.vertexShader;shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
    ${flutter?`float cardLevel=abs(cardFade);
    if(cardLevel>.5){
      vec2 band=cardLevel>1.5?treeLod.zw:treeLod.xy;
      float blend=smoothstep(band.x,band.y,distance(treeObserver,(modelMatrix*vec4(instanceMatrix[3].xyz,1.)).xyz));
      transformed=cardCentre+(transformed-cardCentre)*sqrt(cardFade>0.?1.-blend:blend);
    }`:''}
    float windPhase=instanceMatrix[3].x*.041+instanceMatrix[3].z*.037;
    float windWeight=pow(clamp(position.y/11.,0.,1.),2.);
    transformed.x+=sin(treeTime*.85+windPhase)*windWeight*.12;
    transformed.z+=cos(treeTime*.61+windPhase)*windWeight*.065;
    ${flutter?'transformed.y+=sin(treeTime*2.4+position.x*1.7+position.z)*windWeight*.035;':''}`);};
  material.customProgramCacheKey=()=>`boston-trees-3-${flutter}`;
}
function leafTexture(species:number){
  const canvas=document.createElement('canvas');canvas.width=canvas.height=256;const c=canvas.getContext('2d')!,random=seeded(1207+species*391);
  // Small individual leaves form a dense, irregular branch silhouette rather
  // than an opaque geometric crown. Species share no copied bitmap artwork.
  const fall=SPECIES[species].autumn,family=fall?.family??species;
  // Break up the edge of each spray, keeping its existing cutout and size.
  const phase=species*2.37;
  for(let i=0;i<(fall?.count??(family===2?260:170));i++){
    const angle=random()*Math.PI*2,r=Math.sqrt(random())*(99+10*Math.sin(5*angle+phase)+7*Math.cos(3*angle-phase)),x=128+Math.cos(angle)*r,y=128+Math.sin(angle)*r;
    const size=family===2?4+random()*5:8+random()*10;
    c.save();c.translate(x,y);c.rotate(random()*Math.PI*2);
    c.fillStyle=`hsl(${SPECIES[species].hue+random()*22},${29+random()*24}%,${(fall?.brightness??30)+random()*23}%)`;
    c.beginPath();
    if(family===0){for(let j=0;j<10;j++){const a=j*Math.PI/5,radius=size*(j%2?.48:1);c.lineTo(Math.cos(a)*radius,Math.sin(a)*radius);}}
    else if(family===3){c.moveTo(0,-size*1.3);c.lineTo(size*.25,size);c.lineTo(-size*.25,size);}
    else if(family===4){
      c.moveTo(0,size*.75);
      for(let j=0;j<=8;j++){
        const a=-Math.PI*.95+j*Math.PI*.9/8;
        c.lineTo(Math.cos(a)*size,Math.sin(a)*size*(j===4?.72:1));
      }
    }
    else if(family===5){
      for(let j=0;j<16;j++){
        const a=j*Math.PI/8,radius=j%2?.64:1;
        c.lineTo(Math.cos(a)*size*.63*radius,Math.sin(a)*size*radius);
      }
    }
    else c.ellipse(0,0,size*(family===2?.5:.57),size,0,0,Math.PI*2);
    c.fill();
    // The shaded half and the midrib stay inside the leaf at every LOD.
    c.fillStyle='#26302433';c.beginPath();c.ellipse(-size*.14,0,size*.15,size*.62,0,0,Math.PI*2);c.fill();
    c.strokeStyle='#e0e7a96b';c.lineWidth=.8;c.beginPath();c.moveTo(0,-size*.7);c.lineTo(0,size*.7);c.stroke();c.restore();
  }
  return canvasTexture(canvas);
}
/** The leaf cards of one detail level, each with the point it is placed at. */
function leafCards(species:number,lod:number){
  const s=SPECIES[species],random=seeded(5103+species*713),cards:{card:THREE.BufferGeometry;centre:THREE.Vector3}[]=[],matrix=new THREE.Matrix4(),q=new THREE.Quaternion();
  const count=[48,24,12][lod];
  for(let j=0;j<count;j++){
    const a=j*2.399963,unit=(j+.5)/count,vertical=1-2*unit,radius=Math.sqrt(Math.max(0,1-vertical*vertical));
    const spread=s.spread*(species===3?.25+.75*unit:1-(s.taper??0)*vertical);
    const x=Math.cos(a)*radius*spread,z=Math.sin(a)*radius*spread,y=s.height+vertical*s.tall-(species===3?1.2:0);
    const width=[2.6,3.8,5.1][lod]*(s.cardWidth??(species===2?.85:1));
    const height=[2.4,3.5,4.8][lod]*(s.autumn?.family === 2 ? .77 : 1);
    const card=new THREE.PlaneGeometry(width,height),centre=new THREE.Vector3(x,y,z);
    const euler=new THREE.Euler((random()-.5)*1.9,a,(random()-.5)*1.2);q.setFromEuler(euler);matrix.compose(centre,q,new THREE.Vector3(1,1,1));card.applyMatrix4(matrix);
    // Dappled light at the crown, cooler and darker under the canopy. Bake
    // it into the shared vertices, including the matching cards in both LODs.
    const pos=card.getAttribute('position'),tint=new Uint8Array(pos.count*3);
    for(let k=0;k<pos.count;k++){
      const h=THREE.MathUtils.clamp(.5+.5*(pos.getY(k)-s.height)/s.tall,0,1);
      tint[3*k]=136+119*h;tint[3*k+1]=160+95*h;tint[3*k+2]=190+57*h;
    }
    card.setAttribute('color',new THREE.BufferAttribute(tint,3,true));
    cards.push({card,centre});
  }
  return cards;
}
function geometryFor(species:number,lod:number){
  const s=SPECIES[species],wood:THREE.BufferGeometry[]=[],leaves:THREE.BufferGeometry[]=[];
  const matrix=new THREE.Matrix4(),q=new THREE.Quaternion(),up=new THREE.Vector3(0,1,0);
  function branch(a:THREE.Vector3,b:THREE.Vector3,r:number){const d=b.clone().sub(a);q.setFromUnitVectors(up,d.clone().normalize());matrix.compose(a.clone().add(b).multiplyScalar(.5),q,new THREE.Vector3(1,1,1));wood.push(new THREE.CylinderGeometry(r*.5,r,d.length(),lod===0?7:5).applyMatrix4(matrix));}
  const elm=(s.autumn?.family??species)===1;
  branch(new THREE.Vector3(),new THREE.Vector3(.12,s.height,0),elm ? .24 : .19);
  if(lod<2)for(let j=0;j<(lod===0?8:5);j++){
    const angle=j*2.39996,startY=s.height*(elm ? .35 : .5),endY=s.height+Math.sin(j)*.5;
    const a=new THREE.Vector3(.08,startY+j*.23,0),b=new THREE.Vector3(Math.cos(angle)*s.spread*.6,endY,Math.sin(angle)*s.spread*.6);
    branch(a,b,.075);
    if(lod===0){
      const end=b.clone().add(new THREE.Vector3(Math.cos(angle+.4)*s.spread*.35,s.autumn ? .65 : -.3,Math.sin(angle+.4)*s.spread*.35));
      branch(b,end,.032);
    }
    if(s.autumn){
      const fork=b.clone().add(new THREE.Vector3(Math.cos(angle-.53)*s.spread*.35,.85+Math.sin(j)*.4,Math.sin(angle-.53)*s.spread*.35));
      branch(b,fork,.035);
      if(lod===0)branch(fork,fork.clone().add(new THREE.Vector3(Math.cos(angle)*.4,.55,Math.sin(angle)*.4)),.018);
    }
  }
  // The level's own cards, which give way toward its far edge (`cardFade` +1 in the first level, +2 in the second,
  // 0 in the last, which has no further level), then the next level's, which take over there (-1, -2): exactly the
  // cards that level draws, so the two pools show the same tree where one hands over to the other.
  const tag=(card:THREE.BufferGeometry,centre:THREE.Vector3,fade:number)=>{
    const n=card.getAttribute('position').count,centres=new Float32Array(n*3);for(let i=0;i<n;i++)centre.toArray(centres,i*3);
    card.setAttribute('cardCentre',new THREE.BufferAttribute(centres,3));card.setAttribute('cardFade',new THREE.BufferAttribute(new Float32Array(n).fill(fade),1));leaves.push(card);
  };
  for(const {card,centre} of leafCards(species,lod))tag(card,centre,lod<2?lod+1:0);
  if(lod<2)for(const {card,centre} of leafCards(species,lod+1))tag(card,centre,-(lod+1));
  const result={wood:mergeGeometries(wood,false)!,leaves:mergeGeometries(leaves,false)!};for(const g of [...wood,...leaves])g.dispose();return result;
}
function leafMaterials(species:number){
  // Alpha-test cutouts keep subpixel leaves free of pale fringes at distance.
  const material=new THREE.MeshStandardMaterial({map:leafTexture(species),color:SPECIES[species].color,vertexColors:true,roughness:.92,alphaTest:.42,side:THREE.DoubleSide});
  material.forceSinglePass=true;
  const depth=new THREE.MeshDepthMaterial({map:material.map,alphaTest:material.alphaTest,side:THREE.DoubleSide,depthPacking:THREE.RGBADepthPacking});
  wind(material,true);wind(depth,true);
  return{material,depth};
}
/** Fine vertical fissures follow the UVs of both trunks and branches. */
function barkTexture(){
  const size=128,pixels=new Uint8Array(size*size*4),random=seeded(124);
  const ridges=Float32Array.from({length:size},()=>random());
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const v=y/size*Math.PI*2,offset=Math.sin(v*2+x*.2)+.7*Math.sin(v*5+x*.1);
    const u=x+offset,i=Math.floor(u),f=u-i;
    const ridge=ridges[(i+size)%size]*(1-f)+ridges[(i+size+1)%size]*f;
    const value=63+ridge*52+random()*20;
    pixels.set([value+11,value,value-12,255],(y*size+x)*4);
  }
  const map=new THREE.DataTexture(pixels,size,size);
  map.name='Bark';map.colorSpace=THREE.SRGBColorSpace;map.wrapT=map.wrapS=THREE.RepeatWrapping;
  map.repeat.y=3;map.generateMipmaps=true;map.minFilter=THREE.LinearMipmapLinearFilter;map.magFilter=THREE.LinearFilter;
  map.needsUpdate=true;return map;
}
function assets(){
  if(resources)return resources;
  const bark=new THREE.MeshStandardMaterial({map:barkTexture(),roughness:.98});wind(bark);
  resources={bark,leaves:[],geometries:[]};return resources;
}

/** Instance scale range applied to every site (see TreeField.add). */
export const TREE_SCALE_RANGE=[.82,1.12] as const;
/** Widest horizontal reach from the trunk and highest point of the drawn tree
 * geometry at scale 1, over the given species and distance levels: what
 * src/simulation/deck-canopy.ts must keep clear of raised decks. */
export function crownExtent(park:boolean){
  let reach=0,top=0;
  for(const i of park?PARK_SPECIES:STREET_SPECIES)for(const lod of LODS){const g=geometryFor(i,lod);for(const part of [g.wood,g.leaves]){const p=part.getAttribute('position');for(let k=0;k<p.count;k++){reach=Math.max(reach,Math.hypot(p.getX(k),p.getZ(k)));top=Math.max(top,p.getY(k));}part.dispose();}}
  return{reach,top};
}
export interface TreePlanting { position:THREE.Vector3; species:string; scale:number; }
export interface TreeField { group:THREE.Group; add(owner:string,positions:(THREE.Vector3|TreePlanting)[]):void; remove(owner:string):void; readonly count:number; }
type Site={p:THREE.Vector3;species:number;scale:number;yaw:number;owner:string};
let grateMaterial:THREE.Material|undefined,grateGeometry:THREE.BufferGeometry|undefined;

/** Species silhouettes and three distance levels share geometry/materials.
 * A bounded active field keeps city-wide foliage out of distant shadow passes;
 * high-quality flight also shadows the distant, low-detail silhouettes.
 * Owners (streamed tiles) add and remove their sites; the instanced batches
 * grow to fit and shrink only on disposal. */
export function createTreeField(options:{scale?:number;grates?:boolean}={}):TreeField{
  const group=new THREE.Group();group.name='Boston varied trees';const shared=assets(),scale=options.scale??1;
  const palette=options.grates===false?PARK_SPECIES:STREET_SPECIES;
  let sites:Site[]=[];
  const make=(species:number,lod:number,capacity:number)=>{
    const {material,depth}=shared.leaves[species]??=leafMaterials(species);
    shared.geometries[species]??=LODS.map(level=>geometryFor(species,level));
    const wood=new THREE.InstancedMesh(shared.geometries[species][lod].wood,shared.bark,capacity),leaf=new THREE.InstancedMesh(shared.geometries[species][lod].leaves,material,capacity);
    wood.name=`${SPECIES[species].name} branches LOD${lod}`;leaf.name=`${SPECIES[species].name} foliage LOD${lod}`;
    leaf.customDepthMaterial=depth;leaf.userData.noAO=true;
    for(const mesh of [wood,leaf]){mesh.castShadow=lod<2;mesh.receiveShadow=true;mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);mesh.frustumCulled=false;mesh.count=0;group.add(mesh);}
    return{wood,leaf,count:0,capacity};
  };
  const batches=BASE_SPECIES.map((_,species)=>LODS.map(lod=>make(species,lod,8)));
  const ensure=(species:number,lod:number,needed:number)=>{
    const b=batches[species][lod];if(needed<=b.capacity)return b;
    group.remove(b.wood,b.leaf);b.wood.dispose();b.leaf.dispose();
    return batches[species][lod]=make(species,lod,Math.max(needed,Math.ceil(b.capacity*1.6)));
  };
  const dummy=new THREE.Object3D(),lastObserver=new THREE.Vector3(Infinity,Infinity,Infinity);let last=-Infinity,lastHigh=true,lastFlightShadows=false,dirty=true;
  const pending:Site[][][]=SPECIES.map(()=>[[],[],[]]);
  group.userData.updateFoliage=(observer:THREE.Vector3,time:number,high=true,flightShadows=false)=>{
    if(!dirty&&high===lastHigh&&flightShadows===lastFlightShadows&&time-last<.25&&observer.distanceToSquared(lastObserver)<25**2)return;
    last=time;lastObserver.copy(observer);lastHigh=high;lastFlightShadows=flightShadows;dirty=false;
    for(const row of pending)for(const list of row)list.length=0;
    const [near,mid]=LOD_DISTANCE[high?'high':'balanced'];
    for(const site of sites){
      const dx=site.p.x-observer.x,dz=site.p.z-observer.z,horizontal=dx*dx+dz*dz;
      if(horizontal>900**2)continue;
      const d2=horizontal+(site.p.y-observer.y)**2;
      pending[site.species][d2<near**2?0:d2<mid**2?1:2].push(site);
    }
    pending.forEach((row,species)=>row.forEach((list,lod)=>{
      if(!batches[species])return;
      const b=ensure(species,lod,list.length);
      list.forEach((site,i)=>{dummy.position.copy(site.p);dummy.rotation.set(0,site.yaw,0);dummy.scale.setScalar(site.scale);dummy.updateMatrix();b.wood.setMatrixAt(i,dummy.matrix);b.leaf.setMatrixAt(i,dummy.matrix);});
      b.count=list.length;for(const mesh of [b.wood,b.leaf]){mesh.count=b.count;mesh.visible=b.count>0;mesh.castShadow=lod<2||(high&&flightShadows);mesh.instanceMatrix.needsUpdate=true;}
    }));
  };
  let grates:THREE.InstancedMesh|undefined;
  const refreshGrates=()=>{
    if(options.grates===false)return;
    if(!grates||grates.instanceMatrix.count<sites.length){
      if(grates){group.remove(grates);grates.dispose();}
      grateGeometry??=new THREE.BoxGeometry(1.7,.035,1.7);grateMaterial??=new THREE.MeshStandardMaterial({color:'#45483c',roughness:.9});
      grates=new THREE.InstancedMesh(grateGeometry,grateMaterial,Math.max(8,Math.ceil(sites.length*1.5)));grates.name='Tree grates';grates.receiveShadow=true;grates.frustumCulled=false;group.add(grates);
    }
    sites.forEach((site,i)=>{dummy.position.copy(site.p);dummy.position.y+=.035;dummy.rotation.set(0,.3,0);dummy.scale.setScalar(1);dummy.updateMatrix();grates!.setMatrixAt(i,dummy.matrix);});
    grates.count=sites.length;grates.visible=sites.length>0;grates.instanceMatrix.needsUpdate=true;
  };
  const field:TreeField={group,
    add(owner,positions){
      const random=seeded(owner==='all'?9311:9311+hash(owner)%100000);
      for(const tree of positions){
        const planting=tree instanceof THREE.Vector3?undefined:tree;
        const p=tree instanceof THREE.Vector3?tree:tree.position;
        if(inLongfellowCorridor(p.x,p.z))continue;
        const chosen=planting && (explicitSpecies.get(planting.species) ?? palette.find(i=>SPECIES[i].name===planting.species));
        const species=chosen ?? palette[Math.floor(random()*palette.length)];
        if(!batches[species])batches[species]=LODS.map(lod=>make(species,lod,8));
        const size=planting?.scale??(TREE_SCALE_RANGE[0]+random()*(TREE_SCALE_RANGE[1]-TREE_SCALE_RANGE[0]));
        sites.push({p,species,scale:scale*size,yaw:random()*Math.PI*2,owner});
      }
      dirty=true;refreshGrates();group.userData.treeCount=sites.length;
    },
    remove(owner){sites=sites.filter(s=>s.owner!==owner);dirty=true;refreshGrates();group.userData.treeCount=sites.length;},
    get count(){return sites.length;},
  };
  group.userData.treeCount=0;group.userData.species=palette.map(i=>SPECIES[i].name);return field;
}
export function createStreetTrees(positions:(THREE.Vector3|TreePlanting)[],options:{scale?:number;grates?:boolean}={}){
  const field=createTreeField(options);field.add('all',positions);return field.group;
}
const fields=new WeakMap<THREE.Scene,{list:THREE.Group[];version:unknown}>();
/** Fields are found by one scene scan, repeated whenever `scene.userData.version` changes (streamed tiles). */
export function updateFoliage(scene:THREE.Scene,observer:THREE.Vector3,time:number,high=true,flightShadows=false){
  windTime.value=time;treeObserver.value.copy(observer);treeLod.value.set(...treeLodBands(high));let cached=fields.get(scene);
  if(!cached||cached.version!==scene.userData.version){const list:THREE.Group[]=[];scene.traverse(o=>{if(o instanceof THREE.Group&&o.userData.updateFoliage)list.push(o);});cached={list,version:scene.userData.version};fields.set(scene,cached);}
  for(const field of cached.list)field.userData.updateFoliage(observer,time,high,flightShadows);
}
