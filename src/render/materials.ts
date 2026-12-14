import * as THREE from 'three';
import type { Building, LightingMode } from '../types';
import { architectureFor } from './neighborhood-profiles.ts';
import { applyWindowInteriors, interiorLighting, setInteriorLighting, windowGrid, windowRowFits } from './window-interiors.ts';
import { isReligiousBuilding } from '../simulation/building-identities.ts';
import { createHouseMaterials, type HouseMaterials } from './house-materials.ts';
import { createZakimLighting } from './zakim-lighting.ts';
import { createRoadMaterials } from './road-materials.ts';

export interface FacadeStyle {
  id:string; base:string; kind:'brick'|'stone'|'panel'|'wood'; detail:'brick'|'arched'|'brownstone'|'classical'|'terracotta'|'loft'|'office'|'modern'|'gothic'|'clapboard';
  columns:number; windowWidth:number; windowHeight:number; trim:string; frame:string;
}
/** Interpreted material families: semantic identity first, then massing as a
 * fallback, not an address-specific facade survey. Every grid is six metres wide/high. */
export const FACADE_STYLES:FacadeStyle[]=[
  {id:'red-brick-sash',base:'#785044',kind:'brick',detail:'brick',columns:3,windowWidth:1.08,windowHeight:1.86,trim:'#b5a58b',frame:'#b8b4a4'},
  {id:'burgundy-arched-brick',base:'#65453f',kind:'brick',detail:'arched',columns:3,windowWidth:1.14,windowHeight:2.05,trim:'#a38166',frame:'#575447'},
  {id:'warm-brownstone',base:'#8a6d56',kind:'stone',detail:'brownstone',columns:2,windowWidth:1.30,windowHeight:2.12,trim:'#a88c6a',frame:'#303b35'},
  {id:'buff-limestone',base:'#b2a894',kind:'stone',detail:'classical',columns:3,windowWidth:1.30,windowHeight:1.98,trim:'#d0c5ad',frame:'#6b7168'},
  {id:'gray-granite',base:'#92928a',kind:'stone',detail:'classical',columns:3,windowWidth:1.28,windowHeight:1.82,trim:'#bebdb1',frame:'#414d4c'},
  {id:'cream-terracotta',base:'#b8a184',kind:'stone',detail:'terracotta',columns:3,windowWidth:1.20,windowHeight:2.04,trim:'#d3bea0',frame:'#4e635b'},
  {id:'brick-loft',base:'#8b634f',kind:'brick',detail:'loft',columns:2,windowWidth:2.22,windowHeight:2.10,trim:'#9b8b72',frame:'#394745'},
  {id:'masonry-office',base:'#9a9283',kind:'stone',detail:'office',columns:3,windowWidth:1.58,windowHeight:1.66,trim:'#b9b2a0',frame:'#3c464a'},
  {id:'concrete-ribbon-office',base:'#9b9f97',kind:'panel',detail:'office',columns:2,windowWidth:2.48,windowHeight:1.75,trim:'#b5bab2',frame:'#37484d'},
  {id:'bronze-and-glass-panels',base:'#4f5a5b',kind:'panel',detail:'modern',columns:3,windowWidth:1.86,windowHeight:2.48,trim:'#8c938a',frame:'#8a918b'},
  {id:'church-stone-lancets',base:'#89745f',kind:'stone',detail:'gothic',columns:2,windowWidth:1.16,windowHeight:2.34,trim:'#c1ad89',frame:'#474c45'},
  ...['#a8b5a2','#b5b5ad','#9baeb5','#d2c5aa','#afaaa5'].map((base,i)=>({id:`triple-decker-clapboard-${i}`,base,kind:'wood' as const,detail:'clapboard' as const,columns:2,windowWidth:1.24,windowHeight:1.86,trim:'#e1dfd1',frame:'#e1e3d8'})),
];
/** facadeStyleIndex of every generated northern house: they share the palette-tinted house material (house-materials.ts), not a FACADE_STYLES entry. */
export const HOUSE_FACADE=FACADE_STYLES.length;
function footprintArea(p:Building['footprint']){
  return Math.abs(p.reduce((sum,a,i)=>{const b=p[(i+1)%p.length];return sum+a[0]*b[1]-b[0]*a[1];},0))/2;
}
export function facadeStyleIndex(building?:Building):number {
  if(!building)return 0;
  if(building.houseStyle)return HOUSE_FACADE;
  // Reviewed identities, use tags and names take precedence over height.
  // Landmark Trinity is separately assigned its authored masonry.
  if(isReligiousBuilding(building))return 10;
  const profile=architectureFor(building);if(profile)return 11+profile.palette;
  const area=footprintArea(building.footprint);
  const n=hash(building.id);
  if(building.height>65)return [7,8,9][n%3];
  if(building.height>36)return [3,4,7,8,7][n%5];
  if(area>1500)return [0,3,4,5,6,7][n%6];
  if(building.height<12)return [0,1,2,6][n%4];
  return [0,0,1,2,3,5][n%6];
}
export const facadeStyleFor=(building:Building)=>FACADE_STYLES[facadeStyleIndex(building)]??FACADE_STYLES[11];

/** A few compact pavilions have a raised wall above the first sill and a
 * full two storeys of wall above that. Start the bays at the actual wall,
 * and fit both floors to it. Never stretch a single storey into two. */
function fitRaisedBays(b:Building,geometry:THREE.BufferGeometry){
  if(b.height>8||b.height<5.4||b.landmark||b.houseStyle||b.kind||b.amenity)return;
  const area=footprintArea(b.footprint);
  if(area>36)return;
  const style=facadeStyleFor(b),grid=windowGrid(style);
  if(style.detail==='gothic'||area<grid.spacing**2)return;
  const {position:p,uv,facadeTop}=geometry.attributes;
  let bottom=Infinity,top=-Infinity;
  for(let i=0;i<p.count;i++){bottom=Math.min(bottom,p.getY(i));top=Math.max(top,p.getY(i));}
  const h=top-bottom;
  if(h<5.4||windowRowFits(grid,grid.rows[1],h)||bottom-(b.baseElevation??0)<=grid.rows[0]-grid.height/2)return;
  // Only extruded quads: each triangle must span both levels and have two
  // horizontal coordinates. Keep the ordinary mapping on complex shells.
  for(let i=0;i<p.count;i+=3){
    const u=[uv.getX(i),uv.getX(i+1),uv.getX(i+2)],y=[p.getY(i),p.getY(i+1),p.getY(i+2)];
    if(new Set(u).size!==2||Math.min(...y)!==bottom||Math.max(...y)!==top||new Set(y).size!==2)return;
  }
  for(let i=0;i<p.count;i+=3){
    const u0=uv.getX(i),u1=uv.getX(i+1),u2=uv.getX(i+2),lo=Math.min(u0,u1,u2),span=Math.max(u0,u1,u2)-lo;
    const bays=span*6<grid.width+.3?0:Math.round(span*grid.columns);
    // A short return uses the plain wall finish with continuous masonry UVs.
    for(let j=i;j<i+3;j++){
      const u=uv.getX(j);
      uv.setXY(j,bays?(u-lo)/span*bays/grid.columns:u,(p.getY(j)-bottom)/h);
      facadeTop.setX(j,bays?6:0);
    }
  }
}

/** Re-project each coherent wall orientation from a local building origin.
 * The source GLB used each triangle's normal with absolute district coordinates;
 * survey noise then changed UV phase between adjacent triangles. This changes
 * only UVs, preserving every measured position and normal. */
export function stabilizeFacadeUVs(geometry:THREE.BufferGeometry,building?:Building){
  const p=geometry.getAttribute('position'),uv=geometry.getAttribute('uv');
  if(!p||!uv||geometry.index)throw new Error('Facade UV stabilization requires non-indexed positions and UVs');
  const triangles:{i:number;nx:number;nz:number;area:number}[]=[];
  const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3(),normal=new THREE.Vector3();
  for(let i=0;i<p.count;i+=3){
    a.fromBufferAttribute(p,i);b.fromBufferAttribute(p,i+1);c.fromBufferAttribute(p,i+2);
    normal.crossVectors(b.sub(a),c.sub(a));const area=normal.length(),h=Math.hypot(normal.x,normal.z);
    if(h<1e-8||Math.abs(normal.y)/area>.72)continue;
    triangles.push({i,nx:normal.x/h,nz:normal.z/h,area});
  }
  // Largest faces establish the stable direction. Small survey facets within
  // five degrees share that projection (under .4% scale error); actual bay
  // returns and perpendicular walls retain their own mapping direction.
  triangles.sort((a,b)=>b.area-a.area);
  const orientations:{nx:number;nz:number}[]=[],cosTolerance=Math.cos(Math.PI/36);
  const origin=building?.center??[0,0];
  const profile=architectureFor(building),verticalScale=profile?profile.floorHeight*2:6;
  // A generated garage shows plain siding: no window row fits under its wall top.
  const wallTop=building?.houseStyle==='garage'?0:((building?.eaveHeight??building?.height??1e6)-(profile?.raisedBase??0))/verticalScale*6;
  // Carried per vertex so batched houses can share a material while retaining
  // their own eaves. The shader omits a whole row if its head/trim cannot fit.
  geometry.setAttribute('facadeTop',new THREE.BufferAttribute(new Float32Array(p.count).fill(wallTop),1));
  for(const t of triangles){
    let orientation=orientations.find(n=>n.nx*t.nx+n.nz*t.nz>cosTolerance);
    if(!orientation){orientation={nx:t.nx,nz:t.nz};orientations.push(orientation);}
    for(let j=0;j<3;j++){
      const i=t.i+j;
      uv.setXY(i,((p.getX(i)-origin[0])*orientation.nz-(p.getZ(i)-origin[1])*orientation.nx)/6,(p.getY(i)-(building?.baseElevation??0)-(profile?.raisedBase??0))/verticalScale);
    }
  }
  if(building&&!profile)fitRaisedBays(building,geometry);
  uv.needsUpdate=true;geometry.userData.facadeUV={orientations:orientations.length,triangles:triangles.length,origin};
  return geometry;
}

export function seeded(seed: number) {
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return (seed >>> 0) / 4294967296; };
}
export function hash(text: string) { let n = 0; for (const c of text) n = Math.imul(n, 31) + c.charCodeAt(0) | 0; return Math.abs(n); }

export function canvasTexture(canvas: HTMLCanvasElement, repeat = false) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

function makeCanvas(size = 512) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  return { canvas, ctx: canvas.getContext('2d')! };
}

function reliefTexture(canvas: HTMLCanvasElement) {
  const texture = canvasTexture(canvas, true);
  texture.colorSpace = THREE.NoColorSpace;
  return texture;
}

function landmarkMasonry(base:string,seed:number,course:number){
  const {canvas,ctx:c}=makeCanvas(),{canvas:relief,ctx:b}=makeCanvas(),random=seeded(seed);
  c.fillStyle=base;c.fillRect(0,0,512,512);b.fillStyle='#808080';b.fillRect(0,0,512,512);
  for(let y=0;y<512;y+=course){
    const block=96,offset=(Math.floor(y/course)%2)*48;
    for(let col=-1;col<6;col++){
      const x=col*block+offset,v=126+Math.floor(random()*5);
      c.fillStyle=random()>.5?'#e8dac021':'#2d27201c';c.fillRect(x+1,y+1,block-1,course-1);
      c.fillStyle='#39362f39';c.fillRect(x,y,block,1);c.fillRect(x,y,1,course);
      c.fillStyle='#e9dabc20';c.fillRect(x+1,y+1,block-2,1);
      b.fillStyle=`rgb(${v},${v},${v})`;b.fillRect(x+1,y+1,block-1,course-1);
      b.fillStyle='#797979';b.fillRect(x,y,block,.8);b.fillRect(x,y,.8,course);
    }
  }
  for(let i=0;i<12000;i++){
    c.fillStyle=random()>.5?'#e9dcc414':'#2a251d10';c.fillRect(random()*512,random()*512,1,1);
  }
  return new THREE.MeshStandardMaterial({map:canvasTexture(canvas,true),bumpMap:reliefTexture(relief),bumpScale:.006,roughness:.92,metalness:0});
}

function architecturalFacade(style:FacadeStyle,seed:number,mobile=false){
  const {canvas,ctx:c}=makeCanvas(),{canvas:glow,ctx:e}=makeCanvas(),{canvas:relief,ctx:b}=makeCanvas(),{canvas:rough,ctx:r}=makeCanvas();
  const random=seeded(seed),S=512/6,grid=windowGrid(style),spacing=grid.spacing;
  c.fillStyle=style.base;c.fillRect(0,0,512,512);
  e.fillStyle='#000';e.fillRect(0,0,512,512);
  b.fillStyle='#808080';b.fillRect(0,0,512,512);
  r.fillStyle='#f4f4f4';r.fillRect(0,0,512,512);
  if(style.kind==='wood'){
    // Narrow overlapping clapboards: continuous horizontal courses, without
    // masonry's vertical mortar joints or broad waviness in the relief map.
    for(let y=0;y<512;y+=13){
      c.fillStyle='#e9e6d818';c.fillRect(0,y,512,10);
      c.fillStyle='#293d3938';c.fillRect(0,y+11,512,1);
      c.fillStyle='#f2efde3b';c.fillRect(0,y+12,512,1);
      b.fillStyle='#838383';b.fillRect(0,y,512,10);b.fillStyle='#7c7c7c';b.fillRect(0,y+11,512,1);
    }
  }else if(style.kind!=='panel'){
    const course=style.kind==='brick'?8:style.detail==='gothic'?16:style.detail==='brownstone'?24:32;
    const block=style.kind==='brick'?512/24:style.detail==='terracotta'?64:96;
    for(let y=0;y<512;y+=course)for(let col=-1;col<Math.ceil(512/block);col++){
      const x=col*block+(Math.floor(y/course)%2)*block/2,v=Math.floor(123+random()*10);
      c.fillStyle=random()>.5?`rgba(235,209,177,${.025+random()*.095})`:`rgba(35,24,20,${.025+random()*.13})`;
      c.fillRect(x+1,y+1,block-1,course-1);
      // Recessed mortar with a thin light-catching arris on each block.
      c.fillStyle=style.kind==='brick'?'#d2c2a548':'#463f374d';c.fillRect(x,y,block,.95);c.fillRect(x,y,.8,course);
      c.fillStyle=style.kind==='brick'?'#261a1940':'#fdf4d932';c.fillRect(x+1,y+1,block-1,1);
      b.fillStyle=`rgb(${v},${v},${v})`;b.fillRect(x+1,y+1,block-1,course-1);
      b.fillStyle='#4e4e4e';b.fillRect(x,y,block,1);b.fillRect(x,y,1,course);
    }
  }else{
    for(let row=0;row<2;row++){
      const y=row*256;c.fillStyle=style.detail==='modern'?'#303d42':'#737d7977';c.fillRect(0,y+219,512,35);
      c.fillStyle='#d6d9cf66';c.fillRect(0,y+252,512,3);c.fillStyle='#202c3044';c.fillRect(0,y+255,512,1);
    }
  }
  // A few low-contrast stone/brick grains; no broad height-map clouds that
  // would make an otherwise planar wall look inflated in reflected light.
  for(let i=0;i<10000;i++){
    c.fillStyle=random()>.5?'#ede6d00c':'#201e1a0d';c.fillRect(random()*512,random()*512,1,1);
  }
  if(style.detail==='office'||style.detail==='terracotta')for(let row=0;row<2;row++){
    const y=row*256+231;
    c.fillStyle=style.detail==='office'?'#565e5b':'#978068';c.fillRect(0,y,512,9);
    c.fillStyle='#e0d5bd66';c.fillRect(0,y+9,512,3);
  }
  if(style.detail==='gothic')for(let row=0;row<2;row++){
    c.fillStyle='#c5af8b50';c.fillRect(0,row*256+242,512,9);
    c.fillStyle='#483f3433';c.fillRect(0,row*256+251,512,2);
  }
  if(style.detail==='terracotta')for(let col=0;col<style.columns;col++){
    const x=(col*spacing+.05)*S;c.fillStyle='#d9c2a06b';c.fillRect(x,0,9,512);c.fillStyle='#76614b55';c.fillRect(x+9,0,3,512);
  }
  // Preserve the same wall finish before painting windows. Incomplete rows
  // and gables use this map, including at night and beyond interior-map range.
  const {canvas:wallCanvas,ctx:wallContext}=makeCanvas();wallContext.drawImage(canvas,0,0);
  for(let row=0;row<2;row++)for(let col=0;col<style.columns;col++){
    // The interior-mapping shader derives every opening from the same grid.
    const w=grid.width*S,h=grid.height*S,x=(spacing*(col+.5))*S-w/2,y=(6-grid.rows[row])*S-h/2;
    const arched=grid.head===1,pointed=grid.head===2,head=pointed?w*.82:arched?w/2:0;
    const opening=(ctx:CanvasRenderingContext2D)=>{
      ctx.beginPath();ctx.moveTo(x,y+h);ctx.lineTo(x+w,y+h);ctx.lineTo(x+w,y+head);
      if(pointed){ctx.quadraticCurveTo(x+w,y+head*.35,x+w/2,y);ctx.quadraticCurveTo(x,y+head*.35,x,y+head);}
      else if(arched)ctx.arc(x+w/2,y+head,w/2,0,Math.PI,true);else ctx.lineTo(x+w,y);
      ctx.lineTo(x,y+head);ctx.closePath();
    };
    // Masonry depth is real geometry. The relief map stays flat across panes
    // and surrounds so glossy windows retain a stable, planar reflection.
    b.fillStyle='#808080';b.fillRect(x-13,y-15,w+26,h+30);
    if(arched||pointed){
      // Segmented stone archivolt and a keystone. The inner half of the
      // stroke will be covered by the glass, leaving the grid unchanged.
      c.save();c.lineJoin='round';opening(c);
      c.strokeStyle='#231e1bb0';c.lineWidth=22;c.stroke();
      c.strokeStyle=style.trim;c.lineWidth=19;c.stroke();
      c.setLineDash([1.25,16]);c.strokeStyle='#3d352e9c';c.stroke();c.restore();
      c.fillStyle='#e5d9bb';c.fillRect(x+w/2-6,y-14,12,16);
    }else{
      c.fillStyle='#1c2424';c.fillRect(x-4,y-4,w+8,h+9);
      if(style.detail!=='modern'){
        c.fillStyle=style.trim;c.fillRect(x-7,y-11,w+14,8);
        c.fillStyle='#ffefd888';c.fillRect(x-7,y-11,w+14,1.5);
      }
    }
    if(style.detail!=='modern'){
      // Sill contact shade and rain streaks stay visible on streets beyond
      // the budget for projecting trim. Kept out of the plain gable map.
      c.fillStyle=style.trim;c.fillRect(x-10,y+h+3,w+20,8);
      c.fillStyle='#ffefd88a';c.fillRect(x-10,y+h+3,w+20,2);
      const shade=c.createLinearGradient(0,y+h+11,0,y+h+24);
      shade.addColorStop(0,'#1c1714af');shade.addColorStop(.28,'#2c231d55');shade.addColorStop(1,'#382f2500');
      c.fillStyle=shade;c.fillRect(x-9,y+h+11,w+18,13);
      c.fillStyle='#473a2a20';c.fillRect(x-6,y+h+12,4,23);c.fillRect(x+w+2,y+h+12,3,18);
    }
    for(const ctx of [c,e,r]){ctx.save();opening(ctx);ctx.clip();}
    const sky=c.createLinearGradient(x,y,x+w*.08,y+h);
    const modern=style.detail==='modern'||style.detail==='office';
    sky.addColorStop(0,modern?'#617c87':'#566f79');sky.addColorStop(.45,modern?'#344d59':'#334b52');sky.addColorStop(1,'#192a30');
    c.fillStyle=sky;c.fillRect(x,y,w,h);
    // Subdued reflected skyline, with straight pane geometry and varied interiors.
    for(let k=0;k<4;k++){
      const top=y+h*(.52+random()*.2);c.fillStyle=k%2?'#7b80721f':'#111c2b3d';c.fillRect(x+k*w/4,top,w/4+1,y+h-top);
    }
    c.fillStyle='#d6e4df16';c.fillRect(x+2,y+5,w-4,h*.11);
    r.fillStyle=modern?'#414141':'#565656';r.fillRect(x,y,w,h);
    // Every opening carries its glow; the shader switches rooms on per window
    // so the lit share does not repeat with the six-metre tile.
    e.fillStyle=['#b18d60','#dbc09a','#caad81','#809497'][Math.floor(random()*4)];e.fillRect(x,y,w,h);
    e.fillStyle='#292b27';e.fillRect(x+w*.12,y+h*.78,w*.72,h*.22);
    if(!modern&&style.detail!=='loft'&&random()>.4){
      const cw=w*(.15+random()*.12);
      for(const xx of [x,x+w-cw]){
        c.fillStyle='#d1c7b073';c.fillRect(xx,y,cw,h);
        e.fillStyle='#7e6c50';e.fillRect(xx,y,cw,h);
        for(let j=3;j<cw;j+=5){c.fillStyle='#2c302a22';c.fillRect(xx+j,y,1,h);}
      }
    }
    if(random()>.66){
      const bh=h*(.15+random()*.39);c.fillStyle=modern?'#989c9088':'#a49b8488';c.fillRect(x,y,w,bh);
      e.fillStyle='#625b47';e.fillRect(x,y,w,bh);
    }
    const [gx,gy]=grid.bars;
    c.strokeStyle=style.frame;c.lineWidth=style.detail==='modern'?2.3:3.5;opening(c);c.stroke();
    c.fillStyle=style.frame;e.fillStyle='#000';r.fillStyle='#d0d0d0';
    for(let i=1;i<gx;i++)for(const ctx of [c,e,r])ctx.fillRect(x+i*w/gx-1.5,y,3,h);
    for(let i=1;i<gy;i++)for(const ctx of [c,e,r])ctx.fillRect(x,y+i*h/gy-1.5,w,3);
    for(const ctx of [c,e,r])ctx.restore();
    if(arched||pointed){c.strokeStyle='#28231e';c.lineWidth=4;opening(c);c.stroke();}
  }
  // Paint every facade with the same grid, then keep smaller sources on mobile.
  // Resizing the actual canvases saves both source pixels and GPU mip storage;
  // limiting texture upload size alone would retain all the 512px CPU copies.
  if(mobile)for(const source of [canvas,glow,relief,rough,wallCanvas]){
    const reduced=makeCanvas(256);reduced.ctx.drawImage(source,0,0,256,256);
    source.width=source.height=256;source.getContext('2d')!.drawImage(reduced.canvas,0,0);
  }
  const material=new THREE.MeshStandardMaterial({map:canvasTexture(canvas,true),bumpMap:reliefTexture(relief),bumpScale:style.kind==='panel'?0:.18,roughnessMap:reliefTexture(rough),roughness:.94,metalness:0,envMapIntensity:1.5,emissiveMap:canvasTexture(glow,true),emissive:0xffffff,emissiveIntensity:.008});
  material.name=style.id;material.userData.facadeStyle=style;
  // Rooms behind the glass up close; the painted glazing and night glow remain
  // the filtered far-distance look.
  return applyWindowInteriors(material,grid,seed,style.kind==='panel'?.55:.8,canvasTexture(wallCanvas,true));
}

function curtainWall(){
  const {canvas,ctx}=makeCanvas();const sky=ctx.createLinearGradient(0,0,100,512);
  sky.addColorStop(0,'#496671');sky.addColorStop(.18,'#618598');sky.addColorStop(.65,'#456778');sky.addColorStop(1,'#324d61');ctx.fillStyle=sky;ctx.fillRect(0,0,512,512);
  // The dark spandrel glass hides each floor slab behind the curtain wall.
  ctx.fillStyle='#1024364d';ctx.fillRect(0,0,512,63);ctx.fillRect(0,487,512,25);
  ctx.fillStyle='#16283299';ctx.fillRect(0,62,512,3);
  ctx.fillStyle='#bed2dd66';ctx.fillRect(0,65,512,2);
  ctx.fillStyle='#98afba';ctx.fillRect(0,0,2,512);ctx.fillRect(0,0,512,2);
  ctx.fillStyle='#1e3445';ctx.fillRect(510,0,2,512);ctx.fillRect(0,510,512,2);
  const map=canvasTexture(canvas,true);map.repeat.set(6/3.1,6/4.05);
  return new THREE.MeshPhysicalMaterial({map,roughness:.16,metalness:.55,clearcoat:1,clearcoatRoughness:.08,envMapIntensity:2.4});
}

export function paving() {
  const { canvas, ctx } = makeCanvas();
  const random = seeded(311);
  ctx.fillStyle = '#686761'; ctx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 128) for (let x = 0; x < 512; x += 128) {
    const v = Math.floor(149 + random() * 18);
    ctx.fillStyle = `rgb(${v + 6},${v + 3},${v - 5})`;
    ctx.fillRect(x + .7, y + .7, 126.6, 126.6);
    // Smooth trowelled border around a broom-finished centre.
    ctx.fillStyle = '#e7dfc439'; ctx.fillRect(x+2,y+2,124,124);
    ctx.fillStyle = '#49494528'; ctx.fillRect(x+5,y+5,118,118);
    for (let line = 6; line < 122; line += 2) {
      ctx.fillStyle = random() > .5 ? '#faf3dd0c' : '#45443a0b';
      ctx.fillRect(x+6,y+line,116,1);
    }
  }
  for (let i = 0; i < 18000; i++) {
    ctx.fillStyle = random() > .5 ? '#f2e9ce2a' : '#333a3026';
    ctx.fillRect(random() * 512, random() * 512, 1 + random(), 1);
  }
  const map = canvasTexture(canvas, true);
  // The sidewalk underlay has normalized UVs across the 827 by 670 m district.
  map.repeat.set(207, 168);
  return new THREE.MeshStandardMaterial({ map, roughness: .98 });
}

/** Running-bond brick paving (Boston sidewalk inventory material BR): about
 * 20 by 10 cm bricks at the seven-metre repeat of parkSurface UVs. */
export function brickPaving(){
  const {canvas,ctx}=makeCanvas(),random=seeded(523),bw=512/35,bh=bw/2;
  ctx.fillStyle='#63564b';ctx.fillRect(0,0,512,512);
  for(let row=0;row<70;row++)for(let col=0;col<35;col++){
    const x=col*bw+(row%2?bw/2:0),y=row*bh,v=random(),oxide=random();
    const clay=`rgb(${Math.round(127+v*48+oxide*8)},${Math.round(75+v*32+oxide*14)},${Math.round(59+v*21+oxide*10)})`;
    // A bond crossing the UV seam keeps its colour on both halves.
    for(let left=x;left+bw>0;left-=512){
      ctx.fillStyle=clay;ctx.fillRect(left+.36,y+.36,bw-.72,bh-.72);
      ctx.fillStyle='#f0ccaa50';ctx.fillRect(left+.7,y+.36,bw-1.4,.75);
    }
  }
  for(let i=0;i<6000;i++){ctx.fillStyle=random()>.5?'#f0e3c814':'#2a201c16';ctx.fillRect(random()*512,random()*512,1,1);}
  return new THREE.MeshStandardMaterial({map:canvasTexture(canvas,true),roughness:.95});
}

function roofFinish(){
  const {canvas,ctx:c}=makeCanvas(),{canvas:relief,ctx:b}=makeCanvas(),random=seeded(861);
  c.fillStyle='#62635d';c.fillRect(0,0,512,512);b.fillStyle='#808080';b.fillRect(0,0,512,512);
  // Fine gravel over weathered bituminous courses. Source roof UVs are already
  // six metres per repeat, so this does not alter measured roof shape or scale.
  for(let row=0;row<4;row++){
    const y=row*128,joint=48+Math.floor(random()*416);
    c.fillStyle=row%2?'#343b3812':'#dbd4b40b';c.fillRect(0,y,512,128);
    c.fillStyle='#20241d73';c.fillRect(0,y,512,2);c.fillRect(joint,y,2,128);
    c.fillStyle='#d5cdb636';c.fillRect(0,y+2,512,1);c.fillRect(joint+2,y,1,128);
    b.fillStyle='#565656';b.fillRect(0,y,512,2);b.fillRect(joint,y,2,128);
  }
  for(let i=0;i<24000;i++){
    const x=random()*512,y=random()*512,v=95+Math.floor(random()*50),size=random()>.93?2:1;
    c.fillStyle=`rgba(${v+5},${v+5},${v},.24)`;c.fillRect(x,y,size,size);
    b.fillStyle=random()>.5?'#858585':'#7b7b7b';b.fillRect(x,y,size,size);
  }
  const roof=new THREE.MeshStandardMaterial({map:canvasTexture(canvas,true),roughness:.96,bumpMap:reliefTexture(relief),bumpScale:.15});
  // Vary gravel age from one roof deck to the next, even in helicopter views
  // too far away to resolve the aggregate. Shared vertices on adjoining survey
  // triangles agree at each elevation without adding attributes to the tiles.
  roof.onBeforeCompile=shader=>{
    const pars='#include <common>\nvarying float vRoofTone;';
    shader.vertexShader=shader.vertexShader.replace('#include <common>',pars).replace('#include <begin_vertex>',`#include <begin_vertex>
      vec2 age=abs(fract(position.y*vec2(0.107,0.239))-0.5);
      vRoofTone=0.64+dot(age,vec2(0.92,0.52));`);
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>',pars).replace('#include <map_fragment>','#include <map_fragment>\ndiffuseColor.rgb*=vRoofTone;');
  };
  return roof;
}

export function createMaterials(mobile=false) {
  const facades = FACADE_STYLES.map((style,i)=>architecturalFacade(style,139+i*73,mobile));
  const glass = curtainWall();
  const library = landmarkMasonry('#a99b83',25,32);
  const church = landmarkMasonry('#907258',22,24);
  const roof = roofFinish();
  const roads = createRoadMaterials(mobile,seeded(17));
  const zakim = createZakimLighting();
  const sidewalk = paving();
  const brick = brickPaving();
  // Northern house paint and roofs are painted on first use (a northern tile streaming in).
  let houseMaterials: HouseMaterials | undefined, lighting: LightingMode = 'golden';
  return { facades, glass, library, church, roof, ...roads, sidewalk, brick, zakim,
    houses() { if (!houseMaterials) { houseMaterials = createHouseMaterials(mobile); houseMaterials.facade.emissiveIntensity = lighting === 'night' ? .78 : .008; } return houseMaterials; },
    setLighting(mode: LightingMode) { lighting = mode; zakim.setNight(mode === 'night'); setInteriorLighting(mode); for (const m of facades) m.emissiveIntensity = mode === 'night' ? .78 : .008; if (houseMaterials) houseMaterials.facade.emissiveIntensity = mode === 'night' ? .78 : .008; },
    interiors() { const v = interiorLighting.value; return { styles: facades.filter(m => m.userData.windowInteriors).length, glow: v.x, litFraction: v.y, daylight: v.z }; },
  };
}

export function textSign(text: string, { color = '#e9e1ca', background = '#254539', width = 512, height = 96, scale = 1 } = {}) {
  const c = document.createElement('canvas'); c.width=width*scale;c.height=height*scale;
  const ctx=c.getContext('2d')!;ctx.scale(scale,scale);ctx.fillStyle=background;ctx.fillRect(0,0,width,height);
  ctx.strokeStyle=color;ctx.lineWidth=3;ctx.strokeRect(5,5,width-10,height-10);
  ctx.fillStyle=color;ctx.font=`600 ${Math.min(43, width/text.length*1.5)}px Arial`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(text,width/2,height/2,width-24);
  return new THREE.MeshStandardMaterial({map:canvasTexture(c),roughness:.85,side:THREE.DoubleSide});
}
