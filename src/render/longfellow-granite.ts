import * as THREE from 'three';
import {LONGFELLOW_YAW,longfellowPoint} from '../simulation/longfellow.ts';

/** Eight metres by four. Vary the length and tint of each stone, keeping
 * the courses level and the two halves of a block at the wrap identical. */
export function longfellowGranite(mobile:boolean):THREE.DataTexture{
  const width=mobile?256:512,height=width/2,scale=width/8;
  const pixels=new Uint8ClampedArray(width*height*4);
  let seed=1906;
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  // A periodic, low-contrast wash below the salt and pepper mineral grain.
  const wash=Float32Array.from({length:32*16},()=>random()-.5);
  const sample=(x:number,y:number)=>wash[(y&15)*32+(x&31)];
  const stones=Array.from({length:8},(_,row)=>Array.from({length:6},(_,col)=>({
    joint:(col+(row%2)*.5+(random()-.5)*.28)*width/6,
    tone:(random()-.5)*22,warmth:(random()-.5)*6,
  })));
  for(let y=0;y<height;y++){
    const course=height/8,row=Math.floor(y/course),blocks=stones[row],v=y+.5-row*course;
    const iy=Math.floor(y*16/height),fy=(y+.5)*16/height-iy;
    for(let x=0;x<width;x++){
      // Include the last block of the preceding repeat, even where the
      // staggered joint wanders just past the left edge of the texture.
      const u=x+.5+(x+.5<blocks[0].joint?width:0);
      let col=0;
      while(col<5&&blocks[col+1].joint<=u)col++;
      const stone=blocks[col],left=u-stone.joint,right=(blocks[col+1]?.joint??blocks[0].joint+width)-u;
      const ix=Math.floor(x*32/width),fx=(x+.5)*32/width-ix;
      const a=sample(ix,iy)*(1-fx)+sample(ix+1,iy)*fx,b=sample(ix,iy+1)*(1-fx)+sample(ix+1,iy+1)*fx;
      const stain=(a+(b-a)*fy)*14;
      const mineral=random(),grain=(random()-.5)*21+(mineral<.058?-42:mineral>.96?38:0);
      // A narrow mortar recess and a worn upper arris. Filter the recess
      // over a texel so the mobile version keeps the same joint weight.
      const edge=Math.min(left,right,v,course-v)+(random()-.5)*scale*.009;
      const mortar=Math.max(0,Math.min(1,.5+scale*.014-edge));
      const bevel=course-v<scale*.044?13:v<scale*.052?-10:left<scale*.035?6:0;
      const tone=158+stain+grain*(mobile?.65:1)+(stone.tone+bevel)*(1-mortar)-38*mortar;
      const i=(width*y+x)*4;
      pixels[i]=tone+stone.warmth;pixels[i+1]=tone-2;pixels[i+2]=tone-3-stone.warmth;pixels[i+3]=255;
    }
  }
  const map=new THREE.DataTexture(new Uint8Array(pixels.buffer),width,height,THREE.RGBAFormat);
  map.name='Longfellow coursed granite';map.colorSpace=THREE.SRGBColorSpace;
  map.wrapS=map.wrapT=THREE.RepeatWrapping;
  map.magFilter=THREE.LinearFilter;map.minFilter=THREE.LinearMipmapLinearFilter;
  map.generateMipmaps=true;map.anisotropy=mobile?2:4;map.needsUpdate=true;
  return map;
}

/** Project the merged world-space triangles in the bridge frame. Select
 * one plane per face, including on bevels with interpolated vertex normals.
 * The same world elevation always lands on the same course on verticals. */
export function graniteUV(geometry:THREE.BufferGeometry){
  const p=geometry.getAttribute('position'),uv=new Float32Array(p.count*2);
  const [x0,z0]=longfellowPoint(0),dx=Math.sin(LONGFELLOW_YAW),dz=Math.cos(LONGFELLOW_YAW);
  const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
  for(let i=0;i<p.count;i+=3){
    a.fromBufferAttribute(p,i);b.fromBufferAttribute(p,i+1);c.fromBufferAttribute(p,i+2);
    const n=b.sub(a).cross(c.sub(a));
    const along=Math.abs(n.x*dx+n.z*dz),across=Math.abs(n.z*dx-n.x*dz);
    const horizontal=Math.abs(n.y)>Math.max(along,across);
    for(let j=i;j<i+3;j++){
      const x=p.getX(j)-x0,z=p.getZ(j)-z0,s=x*dx+z*dz,t=z*dx-x*dz;
      uv[j*2]=(horizontal||across>=along?s:t)/8;
      uv[j*2+1]=(horizontal?t:p.getY(j))/4;
    }
  }
  geometry.setAttribute('uv',new THREE.BufferAttribute(uv,2));
}

/** Baked architectural uplighting. The left column is unlit (ordinary piers
 * and paving), the right is the light level at each height on a tower.
 * Across each facet, uv1.x modulates the wash by the angle of the stone. */
export function towerLighting(){
  const rows=64,data=new Uint8Array(2*rows*4);
  for(let i=0;i<rows;i++){
    const y=(i+.5)/rows*21-7;
    const wash=(height:number,spread:number)=>Math.exp(-(((y-height)/spread)**2));
    const glow=.24*wash(-1.5,3)+.87*wash(3.65,2.7)+.43*wash(8,2.9)+.85*wash(10.4,1.15)+.34*wash(12,1.15);
    const v=Math.min(255,Math.round(glow*244));
    data.set([0,0,0,255,v,v*.62,v*.29,255],i*8);
  }
  const map=new THREE.DataTexture(data,2,rows);
  map.name='Longfellow architectural lighting';map.channel=1;
  map.magFilter=map.minFilter=THREE.LinearFilter;map.needsUpdate=true;
  return map;
}

export function towerLightingUV(g:THREE.BufferGeometry,deck?:number){
  const p=g.getAttribute('position'),n=g.getAttribute('normal'),uv=new Float32Array(p.count*2);
  if(deck!==undefined)for(let i=0;i<p.count;i++){
    const facing=Math.abs(n.getZ(i)*Math.sin(LONGFELLOW_YAW)-n.getX(i)*Math.cos(LONGFELLOW_YAW));
    uv[i*2]=.25+.5*(.36+.64*facing*facing);
    uv[i*2+1]=(p.getY(i)-deck+7)/21;
  }
  g.setAttribute('uv1',new THREE.BufferAttribute(uv,2));
}
