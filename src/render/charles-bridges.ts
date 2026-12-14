import * as THREE from 'three';
import type {CityData} from '../types';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {sampleElevation} from '../simulation/terrain.ts';
import {roadSlabGeometry,roadProjection} from '../simulation/road-surfaces.ts';
import {LONGFELLOW_LENGTH,LONGFELLOW_YAW,longfellowPoint,longfellowProfile} from '../simulation/longfellow.ts';
import {lowClearanceCrossings,longfellowPortalLayout} from '../simulation/low-clearance.ts';
import {TriangleWriter} from './geometry-writer.ts';
import {addLongfellowArches} from './longfellow-arches.ts';
import {longfellowGranite,graniteUV,towerLighting,towerLightingUV} from './longfellow-granite.ts';
import {addLongfellowTower} from './longfellow-towers.ts';

/** Original procedural interpretation on the retained Longfellow alignment.
 * Four granite towers flank the central arch; engineering dimensions are estimated.
 * Restoration views: https://bostonpreservation.org/advocacy-project/longfellow-bridge */
export function addCharlesBridgeDetails(scene:THREE.Object3D,city:CityData,mobile=false){
  const group=new THREE.Group();group.name='Longfellow granite towers and steel arches';
  const collisions:{id:string;vertices:Float32Array;indices:Uint32Array}[]=[];
  const lamps:THREE.Vector3[]=[];
  const roads=city.roads.filter(r=>r.name==='Longfellow Bridge');
  if(!roads.length)return{group,collisions,lamps,setLighting:(_night:boolean)=>{}};
  const lighting=towerLighting();
  const stone=new THREE.MeshStandardMaterial({map:longfellowGranite(mobile),roughness:.95,vertexColors:true,lightMap:lighting,lightMapIntensity:0});
  const trim=new THREE.MeshStandardMaterial({color:'#b3ada5',roughness:.9,lightMap:lighting,lightMapIntensity:0});
  const steel=new THREE.MeshStandardMaterial({color:'#465e55',metalness:.5,roughness:.65});
  const dark=new THREE.MeshStandardMaterial({color:'#303d39',roughness:.8});
  const ballast=new THREE.MeshStandardMaterial({color:'#79766d',roughness:1});
  const glass=new THREE.MeshStandardMaterial({color:'#fff3cd',emissive:'#ffbf72',emissiveIntensity:.08});
  const blue=new THREE.MeshBasicMaterial({color:new THREE.Color(.026,.36,mobile?2:4.8)});
  const batches=new Map<THREE.Material,THREE.BufferGeometry[]>();
  const length=LONGFELLOW_LENGTH,yaw=LONGFELLOW_YAW,height=longfellowProfile(city);
  const bostonPortal=lowClearanceCrossings(city).find(site=>site.roadId==='13519-0-0');
  const bostonBearings:{x:number;y:number;z:number;side:number}[]=[];
  // The retained river frame stops at the road-name seam, short of the Boston
  // bank. Its last ribs must reach the actual portal pier, whose other face
  // supports the Storrow arch while leaving the riverside path open.
  const lastBearing=(side:number)=>{
    if(!bostonPortal)return length;
    const {left,pierOffset,pierWidth}=longfellowPortalLayout(bostonPortal),target=-(left+pierOffset)-pierWidth/2+.15;
    const origin=longfellowPoint(0,side),unit=longfellowPoint(1,side),cos=Math.cos(bostonPortal.yaw),sin=Math.sin(bostonPortal.yaw);
    const start=(origin[0]-bostonPortal.x)*cos-(origin[1]-bostonPortal.z)*sin,direction=(unit[0]-origin[0])*cos-(unit[1]-origin[1])*sin;
    return(target-start)/direction;
  };
  const position=(along:number,across:number,y:number)=>{const p=longfellowPoint(along,across);return new THREE.Vector3(p[0],y,p[1]);};
  const collider=(g:THREE.BufferGeometry)=>{
    const p=g.getAttribute('position');
    collisions.push({id:'longfellow-detail',vertices:new Float32Array(p.array),indices:g.index?new Uint32Array(g.index.array):Uint32Array.from({length:p.count},(_,i)=>i)});
  };
  const add=(g:THREE.BufferGeometry,m:THREE.Material,solid=false,towerDeck?:number)=>{
    if(m===stone||m===trim)towerLightingUV(g,towerDeck);
    const list=batches.get(m)??[];list.push(g);batches.set(m,list);
    if(solid)collider(g);
  };
  const box=(w:number,h:number,d:number,along:number,across:number,y:number,m:THREE.Material,solid=false)=>add(new THREE.BoxGeometry(w,h,d).rotateY(yaw).translate(...position(along,across,y).toArray()),m,solid);
  // The north carriageway bends almost five metres toward the river at
  // the Boston end. Follow its paved edge so the walk never covers a lane.
  const walk=(side:number,d:number)=>{
    const [x,z]=longfellowPoint(d,18*side);
    let distance=Infinity,edge=0;
    for(const road of roads){
      const hit=roadProjection(road,x,z);
      if(hit.distance>=distance)continue;
      distance=hit.distance;
      edge=18+side*((hit.z-z)*Math.sin(yaw)-(hit.x-x)*Math.cos(yaw))+road.width/2;
    }
    const inside=edge+.07,outside=Math.max(14.87,inside+1.55);
    return {inside,outside};
  };
  const strip=(width:number,thickness:number,across:number,start:number,end:number,offset:number,m:THREE.Material,
    side=0,piece?:'walk'|'curb'|'rail'|'backing')=>{
    const solid=piece==='walk'||piece==='curb';
    const count=Math.ceil((end-start)/(solid?2:6)),points=[],elevations=[],deckWidths=[];
    for(let i=0;i<=count;i++){
      const d=start+(end-start)*i/count;
      let center=across,w=width;
      if(piece==='backing'){
        // Carry the backing under the north walk as it bends out past the
        // sixth pier. Keep the opposite edge fixed under the south curb.
        const extra=Math.max(0,walk(-1,d).outside-.22-width/2);
        center-=extra/2;w+=extra;
      }else if(side){
        const {inside,outside}=walk(side,d);
        if(piece==='walk'){center=side*(inside+outside)/2;w=outside-inside;}
        else center=side*(outside-.12);
      }
      points.push(longfellowPoint(d,center));elevations.push(height(d)+offset);deckWidths.push(w);
    }
    const slab=roadSlabGeometry(city,{id:'longfellow-detail',name:'Longfellow detail',points,elevations,width,deckWidths,oneway:0,bridge:{id:'longfellow-detail',thickness,clearanceEstimated:true}});
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(slab.vertices,3));g.setIndex(new THREE.BufferAttribute(slab.indices,1));g.computeVertexNormals();
    // One simple full-height collision wall behind the open iron balustrade.
    if(piece==='curb'){
      const rail=g.clone(),p=rail.getAttribute('position');
      for(let i=0;i<p.count/2;i++)p.setY(i,p.getY(i)+.81);
      collider(rail);rail.dispose();
    }
    add(g,m,piece==='walk');
  };
  const spans=11,span=length/spans;
  // Close the seams under the independently curved roads and track bed.
  strip(29.3,.25,0,17.5,length-17.5,-.19,dark,0,'backing');
  strip(5.1,.28,0,20,length-20,-.04,ballast);
  const ironwork=new TriangleWriter(),frame=new THREE.Matrix4().makeRotationY(yaw);
  for(const side of [-1,1]){
    strip(2.6,.42,0,17.5,length-17.5,.03,stone,side,'walk');
    strip(.24,.36,0,17.5,length-17.5,.36,stone,side,'curb');
    strip(.19,.14,0,17.5,length-17.5,1.17,dark,side,'rail');
    strip(.1,.09,0,17.5,length-17.5,.72,dark,side,'rail');
    const count=Math.ceil((length-35)/(mobile?4:2.8));
    for(let i=0;i<=count;i++){
      const d=17.5+(length-35)*i/count;
      ironwork.box({w:.14,h:.86,d:.13},frame.setPosition(position(d,side*(walk(side,d).outside-.12),height(d)+.74)));
    }
    for(const rail of [-.72,.72])strip(.07,.12,side*1.35+rail,20,length-20,.08,steel);
    // Cast-iron standards and faceted globes use a shared emissive batch.
    for(let i=1;i<spans*2;i++){
      if(i===10||i===12)continue;
      const d=i*span/2,base=height(d),across=side*(walk(side,d).outside-.38);
      lamps.push(position(d,across,base));
      const post=(top:number,foot:number,h:number,y:number,m:THREE.Material)=>
        add(new THREE.CylinderGeometry(top,foot,h,mobile?5:8,1,true).translate(...position(d,across,base+y).toArray()),m);
      post(.15,.24,1.24,.65,dark);post(.073,.125,3.83,3.1,dark);
      post(.25,.1,.33,5.13,dark);post(.28,.21,.68,5.62,glass);
      post(.045,.37,.25,6.06,dark);
    }
  }
  for(let d=22;d<length-20;d+=1.8)ironwork.box({w:4.7,h:.1,d:.18},frame.setPosition(position(d,0,height(d)-.03)));
  add(ironwork.geometry(),dark);

  for(let i=1;i<spans;i++){
    const d=i*span,deck=height(d),p=position(d,0,0),bottom=sampleElevation(city,p.x,p.z)-.6;
    const towers=i===5||i===6;
    box(towers?30:27.6,deck-bottom-1.2,4.4,d,0,(bottom+deck-1.2)/2,stone,true);
    box(towers?31:27.6,.7,5.2,d,0,deck-1.15,trim);
    for(const side of [-1,1]){
      if(towers){
        addLongfellowTower({origin:position(d,side*17.85,deck),side,bottom,mobile,stone,trim,dark,iron:steel,glass,
          add:(g,m,solid)=>add(g,m,solid,deck)});
      }else{
        const end=(rt:number,rb:number,y0:number,y1:number,m:THREE.Material,solid=false)=>
          add(new THREE.CylinderGeometry(rt,rb,y1-y0,mobile?10:16).rotateY(yaw)
            .translate(...position(d,side*13.8,(y0+y1)/2).toArray()),m,solid);
        end(2.22,2.44,bottom,deck-1.14,stone,true);
        end(2.36,2.79,bottom,bottom+1.13,stone);
        end(2.61,2.61,deck-1.5,deck-.8,trim);
      }
    }
  }
  addLongfellowArches({mobile,span,height,lastBearing,position,add,steel,dark,blue});
  if(bostonPortal)for(const side of [-12,0,12]){
    const end=lastBearing(side);
    const y=height(end)-5,p=position(end,side,y);bostonBearings.push({x:p.x,y:p.y,z:p.z,side});
    // A granite corbel overlaps the pier body. The bottom plate and web shoe
    // carry the rib end into that masonry rather than leaving a cut-off beam.
    box(1.6,.65,1.6,end-.25,side,y-.82,stone,true);
    box(1.1,.16,1.3,end-.25,side,y-.415,steel);
    box(.68,.25,.65,end-.1,side,y-.21,steel);
    box(.78,.7,.14,end+.08,side,y-.02,steel);
  }
  let lightStrip:THREE.Mesh|undefined;
  for(const [m,parts]of batches){
    const normalized=parts.map(g=>{const n=g.index?g.toNonIndexed():g;n.deleteAttribute('uv');return n;});
    const geometry=mergeGeometries(normalized,false)!;
    new Set([...parts,...normalized]).forEach(g=>g.dispose());
    if(m===stone){
      graniteUV(geometry);
      // Darken the splash zone just above the river surface.
      const vertices=geometry.getAttribute('position'),colors=new Uint8Array(vertices.count*3);
      const water=sampleElevation(city,...longfellowPoint(length/2));
      for(let i=0;i<vertices.count;i++){
        const wet=THREE.MathUtils.smoothstep(vertices.getY(i)-water,-.08,.65);
        colors.fill(110+145*wet,3*i,3*i+3);
      }
      geometry.setAttribute('color',new THREE.BufferAttribute(colors,3,true));
    }
    const mesh=new THREE.Mesh(geometry,m);
    if(m===blue){
      mesh.name='Longfellow arch lights';mesh.visible=false;mesh.userData.noAO=true;lightStrip=mesh;
    }else if(m!==glass){mesh.castShadow=true;mesh.receiveShadow=true;}
    group.add(mesh);
  }
  function setLighting(night:boolean){
    if(lightStrip)lightStrip.visible=night;
    glass.emissiveIntensity=night?4:.08;
    stone.lightMapIntensity=trim.lightMapIntensity=night?2.7:0;
  }
  group.userData={towers:4,archSpans:spans,bostonBearings,accuracy:'Procedural granite towers, piers, steel arches and central rail reservation on source road alignments'};
  scene.add(group);
  return{group,collisions,lamps,setLighting};
}
