import * as THREE from 'three';
import {TriangleWriter} from './geometry-writer.ts';

interface LongfellowArches {
  mobile:boolean;
  span:number;
  height:(d:number)=>number;
  lastBearing:(side:number)=>number;
  position:(d:number,side:number,y:number)=>THREE.Vector3;
  add:(g:THREE.BufferGeometry,m:THREE.Material)=>void;
  steel:THREE.Material;
  dark:THREE.Material;
  blue:THREE.Material;
}

type Point = THREE.Vector3;
type Section = [Point,Point,Point,Point];

function quad(out:TriangleWriter,a:Point,b:Point,c:Point,d:Point){
  out.triangle(a.x,a.y,a.z,b.x,b.y,b.z,c.x,c.y,c.z);
  out.triangle(a.x,a.y,a.z,c.x,c.y,c.z,d.x,d.y,d.z);
}

/** Sections are wound around the member axis. Its ends sit inside the
 * bearings or intersect the steelwork, so only the four sides need faces. */
function join(out:TriangleWriter,a:Section,b:Section){
  for(let i=0;i<4;i++){
    const j=(i+1)%4;
    quad(out,a[i],a[j],b[j],b[i]);
  }
}

/** Eleven river spans with open steel spandrels. The outer pair supports
 * the sidewalks. Only the three main ribs cross to the Boston portal. */
export function addLongfellowArches({mobile,span,height,lastBearing,position,add,steel,dark,blue}:LongfellowArches){
  const ribs=new TriangleWriter(),braces=new TriangleWriter(),lights=new TriangleWriter();
  const up=new THREE.Vector3(0,1,0),across=position(0,1,0).sub(position(0,0,0));
  const steps=mobile?12:16;

  function beam(a:Point,b:Point,depth:number,width:number,vertical=false){
    const axis=b.clone().sub(a).normalize();
    const v=new THREE.Vector3().crossVectors(axis,vertical?across:up).setLength(width/2);
    const u=new THREE.Vector3().crossVectors(v,axis).setLength(depth/2);
    const section=(p:Point):Section=>[
      p.clone().sub(u).sub(v),p.clone().add(u).sub(v),
      p.clone().add(u).add(v),p.clone().sub(u).add(v),
    ];
    join(braces,section(a),section(b));
  }

  const bearings=[-12,0,12].map(lastBearing);
  for(let i=0;i<11;i++){
    const last=i===10,start=i*span,outer=last?12:14;
    // The portal is slightly skew to the river frame. Interpolate each
    // station to its own bearing, including both ends of every floor beam.
    const stations=(end:number)=>Array.from({length:steps+1},(_,j)=>{
      const t=j/steps,d=THREE.MathUtils.lerp(start,end,t),deck=height(d);
      return {d,deck,y:deck-5+4.05*Math.sin(Math.PI*t)};
    });
    const rows=last?bearings.map(stations):[stations(start+span)];
    const row=(side:number)=>rows[last?Math.sign(side)+1:0];
    for(const side of last?[-12,0,12]:[-14,-12,0,12,14]){
      const outside=Math.abs(side)===outer,half=outside?.31:.23;
      const stride=outside?1:2;
      let previous:Section|undefined,lip:Point|undefined,foot:Point|undefined;
      for(let j=0;j<=steps;j+=stride){
        const {d,y,deck}=row(side)[j];
        const point=(x:number,dy:number)=>position(d,side+x,y+dy);
        // Adjacent segments share a vertical cut through the curved web.
        // This leaves no light leaks or overlapping box ends at the bends.
        const section:Section=[
          point(-half,-.325),point(-half,.325),point(half,.325),point(half,-.325),
        ];
        if(previous)join(ribs,previous,section);
        if(outside){
          // The narrow underside strip turns up just over the outward
          // edge, so it also reads from the opposite bank at water level.
          const sign=Math.sign(side),low=side>0?3:0;
          // A phone renders at one sample per CSS pixel. Broaden the
          // illuminated web there so the strip survives at river distance.
          const nextLip=point(sign*(half+.018),mobile?-.036:-.205);
          const nextFoot=point(sign*(half+.018),-.361);
          if(previous&&lip&&foot){
            if(sign>0){
              quad(lights,lip,foot,nextFoot,nextLip);
              quad(lights,foot,previous[low],section[low],nextFoot);
            }else{
              quad(lights,foot,lip,nextLip,nextFoot);
              quad(lights,previous[low],foot,nextFoot,section[low]);
            }
          }
          lip=nextLip;foot=nextFoot;
        }else if(previous&&!mobile){
          // Recessed ribbon on the soffit of each inner web. Keep the
          // luminous face just below the steel to prevent z-fighting.
          const lower=(cut:Section,t:number)=>cut[0].clone().lerp(cut[3],t).addScaledVector(up,-.009);
          quad(lights,lower(previous,.62),lower(previous,.38),lower(section,.38),lower(section,.62));
        }
        if(j>0&&j<steps)beam(position(d,side,y+.23),position(d,side,deck-.26),.22,.19,true);
        previous=section;
      }
    }

    const support=(j:number,side:number,drop:number)=>{
      const {d,deck}=row(side)[j];
      return position(d,side,deck-drop);
    };
    for(let j=mobile?2:1;j<steps;j+=mobile?2:1){
      beam(support(j,-outer,.41),support(j,outer,.41),.30,.24);
      // A transverse tie at every second floor beam locks the interior
      // ribs to the same line of posts under the two sidewalks.
      if(!mobile&&j%2===0){
        const tie=(side:number)=>{
          const {d,y}=row(side)[j];return position(d,side,y+.13);
        };
        beam(tie(-outer),tie(outer),.21,.19);
      }
    }
    // Diagonal bracing beneath the approach bays. On touch devices keep
    // a single cross beneath the crown, between the same floor beams.
    for(const j of mobile?[4]:[2,10]){
      const n=j+4;
      for(const side of [-12,12]){
        beam(support(j,side,.55),support(n,mobile?-side:0,.55),.15,.18);
        if(!mobile)beam(support(n,side,.55),support(j,0,.55),.15,.18);
      }
    }
  }
  for(const [writer,material] of [[ribs,steel],[braces,dark],[lights,blue]] as const){
    const geometry=writer.geometry();geometry.deleteAttribute('uv');add(geometry,material);
  }
}
