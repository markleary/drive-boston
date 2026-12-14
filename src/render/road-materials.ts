import * as THREE from 'three';
import {inheritRoadHeadlights} from './road-headlights.ts';

type Random = () => number;

/** Interpolate a wrapping lattice so a stain or crack can cross a UV seam. */
function field(random:Random, size:number, cells:number) {
  const values=Float32Array.from({length:cells*cells},()=>random()-.5);
  return (x:number,y:number)=>{
    const u=x*cells/size,v=y*cells/size,i=Math.floor(u),j=Math.floor(v),next=(i+1)%cells;
    const row=j*cells,below=((j+1)%cells)*cells;
    const a=values[row+i]+(values[row+next]-values[row+i])*(u-i);
    const b=values[below+i]+(values[below+next]-values[below+i])*(u-i);
    return a+(b-a)*(v-j);
  };
}

function surface(name:string,size:number,paint:(x:number,y:number,pixels:Uint8ClampedArray,i:number)=>void,linear=false){
  const pixels=new Uint8ClampedArray(size*size*4);
  for(let y=0,i=0;y<size;y++)for(let x=0;x<size;x++,i+=4){
    paint(x,y,pixels,i);pixels[i+3]=255;
  }
  const map=new THREE.DataTexture(new Uint8Array(pixels.buffer),size,size);
  map.name=name;map.colorSpace=linear?THREE.NoColorSpace:THREE.SRGBColorSpace;
  map.wrapS=map.wrapT=THREE.RepeatWrapping;map.generateMipmaps=true;
  map.magFilter=THREE.LinearFilter;map.minFilter=THREE.LinearMipmapLinearFilter;map.anisotropy=linear?2:8;
  map.needsUpdate=true;return map;
}

/** Seven metres per street repeat, five on bridge decks. Bake aggregate, old
 * binder and fine branching cracks into the single diffuse lookup. */
function asphaltMap(random:Random,size:number){
  const age=field(random,size,5),wear=field(random,size,22),grit=field(random,size,96);
  return surface('Weathered asphalt',size,(x,y,data,i)=>{
    const a=age(x,y),w=wear(x,y),g=grit(x,y),stone=random();
    const seam=Math.abs(a+.19*w+.054*g);
    const crack=Math.max(0,1-seam*size/8)*Math.max(0,.43+w*2);
    const grain=(stone-.5)*30+(stone>.96?18:stone<.06?-11:0);
    const v=77+grain+a*17+w*15+g*18-crack*30;
    data[i]=v+a*6;data[i+1]=v+2;data[i+2]=v+4-a*5;
  });
}

/** A second scale of polished and chalky patches. Rotate it away from the
 * repeating aggregate pattern so the two don't line up down a long street. */
function asphaltRoughness(random:Random){
  const size=128,wear=field(random,size,9),grain=field(random,size,43);
  const map=surface('Asphalt roughness',size,(x,y,data,i)=>{
    data[i+1]=218+wear(x,y)*83+grain(x,y)*46+(random()-.5)*25;
  },true);
  map.repeat.setScalar(.37);map.rotation=.31;
  return map;
}

/** Both line colours use the same chipped thermoplastic. Keep the wear opaque
 * so the stripes retain their depth ordering over the draped street. */
function paintMap(random:Random,size:number){
  const wear=field(random,size,13),pitting=field(random,size,64);
  const map=surface('Worn road paint',size,(x,y,data,i)=>{
    const pit=pitting(x,y),fleck=random(),age=wear(x,y);
    const chip=pit+.45*age+.4*fleck>.61;
    data[i]=data[i+1]=data[i+2]=chip?108+32*fleck:237+age*33+pit*35+fleck*20;
  });
  map.repeat.setScalar(2);return map;
}

function graniteMap(random:Random){
  const size=128,speckle=field(random,size,51);
  return surface('Granite curbing',size,(x,y,data,i)=>{
    // Each merged curb box retains its own 0..1 UVs. Darken the joint and
    // catch a narrow rim of light on the dressed edge of each stone.
    const edge=Math.min(x,y,size-1-x,size-1-y),fleck=random();
    const v=160+speckle(x,y)*54+(fleck-.5)*40+(fleck<.05?-32:0)+(edge===0?-54:edge<3?18:0);
    data[i]=v+5;data[i+1]=v+3;data[i+2]=v-5;
  });
}

// Dedicated highway finish so streets in the same tile keep their own lighting.
const highways=new WeakMap<THREE.Material,THREE.Material>();
export function highwayMaterial(material:THREE.Material){
  let highway=highways.get(material);
  if(!highway){
    highway=material.clone();inheritRoadHeadlights(material,highway,true);
    highways.set(material,highway);
  }
  return highway;
}

// The overlay lies a few centimetres above the survey deck. A bias toward the
// camera keeps it, and the paint above it, from flickering with the deck at range.
const overlays=new WeakMap<THREE.Material,THREE.Material>();
export function deckOverlayMaterial(material:THREE.Material,units:number){
  let overlay=overlays.get(material);
  if(!overlay){
    overlay=material.clone();inheritRoadHeadlights(material,overlay,true);
    overlay.polygonOffset=true;overlay.polygonOffsetFactor=-1;overlay.polygonOffsetUnits=units;
    overlays.set(material,overlay);
  }
  return overlay;
}

export function createRoadMaterials(mobile:boolean,random:Random){
  const asphalt=new THREE.MeshStandardMaterial({map:asphaltMap(random,mobile?256:512),roughness:.94});
  const curb=new THREE.MeshStandardMaterial({map:mobile?null:graniteMap(random),color:mobile?'#a9a89b':'#ffffff',roughness:.89});
  const map=paintMap(random,mobile?128:256);
  const paint=new THREE.MeshStandardMaterial({map,color:'#e7e4d7',roughness:.76});
  const yellow=new THREE.MeshStandardMaterial({map,color:'#e2b648',roughness:.76});
  let roughness:THREE.DataTexture|undefined;
  function setRoadDetail(high:boolean){
    if(mobile||high===!!asphalt.roughnessMap)return;
    const detail=high?(roughness??=asphaltRoughness(random)):null;
    for(const material of [asphalt,highways.get(asphalt),overlays.get(asphalt)])if(material instanceof THREE.MeshStandardMaterial){
      material.roughnessMap=detail;material.needsUpdate=true;
    }
    if(!high)roughness?.dispose();
  }
  return {asphalt,curb,paint,yellow,setRoadDetail};
}
