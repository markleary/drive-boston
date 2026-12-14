import * as THREE from 'three';
import {LONGFELLOW_YAW} from '../simulation/longfellow.ts';

type Point=[number,number];
type Course=[height:number,width:number,reach:number];
type TowerOptions={
  origin:THREE.Vector3;side:number;bottom:number;mobile:boolean;
  add:(geometry:THREE.BufferGeometry,material:THREE.Material,solid?:boolean)=>void;
  stone:THREE.Material;trim:THREE.Material;dark:THREE.Material;iron:THREE.Material;glass:THREE.Material;
};

// Successive horizontal sections, wound counterclockwise in the x,z plane.
// Keep the chamfers flat shaded. The same closed shell supports collisions.
function masonry(courses:Course[],outline:(width:number,reach:number)=>Point[]){
  const coords:number[]=[];
  const rings=courses.map(([y,w,r])=>outline(w,r).map(([x,z])=>[x,y,z]));
  const first=rings[0],last=rings[rings.length-1];
  for(let i=1;i<rings.length;i++){
    const a=rings[i-1],b=rings[i];
    for(let j=0;j<a.length;j++){
      const k=(j+1)%a.length;
      coords.push(...a[j],...b[j],...a[k],...a[k],...b[j],...b[k]);
    }
  }
  for(let i=2;i<first.length;i++)coords.push(...first[0],...first[i-1],...first[i],...last[0],...last[i],...last[i-1]);
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(coords,3));
  g.computeVertexNormals();
  return g;
}

const cutwater=(w:number,r:number):Point[]=>[
  [-w,-3.85],[w,-3.85],[w,r*.42],[w*.54,r],[-w*.54,r],[-w,r*.42],
];
const octagon=(w:number):Point[]=>{
  const c=w*.55;
  return [[-c,-w],[c,-w],[w,-c],[w,c],[c,w],[-c,w],[-w,c],[-w,-c]];
};

/** Local +z faces the river on either side, y=0 at sidewalk level.
 * Silhouette and relief reference: https://www.flickr.com/photos/128284998@N06/52362475690 */
export function addLongfellowTower({origin,side,bottom,mobile,add,stone,trim,dark,iron,glass}:TowerOptions){
  const yaw=LONGFELLOW_YAW-Math.PI/2+(side<0?Math.PI:0);
  const place=(g:THREE.BufferGeometry,m:THREE.Material,solid=false)=>
    add(g.rotateY(yaw).translate(origin.x,origin.y,origin.z),m,solid);
  const block=(w:number,h:number,depth:number,x:number,y:number,z:number,m:THREE.Material,angle=0,tilt=0)=>
    place(new THREE.BoxGeometry(w,h,depth).rotateX(tilt).translate(x,y,z).rotateY(angle),m);
  const ring=(profile:Point[],mat:THREE.Material,solid=false)=>
    place(masonry(profile.map(([y,r])=>[y,r,r]),octagon),mat,solid);
  // Each pier flares into the river from a projecting terrace. The back of
  // the pier overlaps the crosshead, well outside both driving lanes.
  const foot=bottom-origin.y;
  place(masonry([[foot,4.72,4.58],[foot+1,4.72,4.58],[foot+1.85,4.14,3.92],
    [-.65,3.99,3.77],[-.28,4.18,3.96],[.08,4.18,3.96]],cutwater),stone,true);
  place(masonry([[foot+.91,4.81,4.68],[foot+1.1,4.81,4.68],[foot+1.24,4.62,4.46]],cutwater),trim);
  place(masonry([[-.4,4.29,4.07],[-.13,4.29,4.07],[.03,4.21,3.99]],cutwater),trim);

  // Stone parapet follows the prow, leaving the walk behind the tower open.
  const terrace=cutwater(4,3.76);
  for(let i=1;i<terrace.length;i++){
    const [x,z]=terrace[i],[u,v]=terrace[(i+1)%terrace.length];
    const w=Math.hypot(u-x,v-z),angle=Math.atan2(z-v,u-x);
    const wall=(h:number,t:number,y:number,m:THREE.Material)=>
      place(new THREE.BoxGeometry(w+.2,h,t).rotateY(angle).translate((x+u)/2,y,(z+v)/2),m);
    wall(.78,.34,.45,stone);wall(.16,.47,.91,trim);
  }

  // The carved hull rises toward the projecting prow. Two round shields
  // sit on each side, with a rolled stem below the oval granite cartouche.
  const disk=(x:number,y:number,z:number,r:number,depth:number,m:THREE.Material,angle=0,stretch=1)=>{
    const relief=new THREE.CylinderGeometry(r,r,depth,mobile?8:14);
    place(relief.rotateX(Math.PI/2).scale(1,stretch,1).rotateY(angle).translate(x,y,z),m);
  };
  const bow=new THREE.Shape();
  bow.moveTo(0,3.66);bow.lineTo(0,4.71);bow.lineTo(1.55,5.16);
  bow.lineTo(1.71,4.96);bow.lineTo(1.09,4.49);bow.lineTo(.9,3.66);bow.closePath();
  place(new THREE.ExtrudeGeometry(bow,{depth:.37,bevelEnabled:false})
    .rotateX(Math.PI/2).rotateZ(Math.PI/2).translate(-.185,-4.08,0),trim);
  disk(0,-2.42,5.05,.235,.58,trim,Math.PI/2);
  disk(0,-1.17,3.95,.94,.47,trim,0,1.14);
  disk(0,-1.17,4.21,.79,.14,stone,0,1.14);
  // A shallow raised escutcheon inside the stone frame.
  const shield=new THREE.Shape();
  shield.moveTo(-.46,.41);shield.lineTo(0,.49);shield.lineTo(.46,.41);
  shield.lineTo(.38,-.18);shield.lineTo(0,-.57);shield.lineTo(-.38,-.18);shield.closePath();
  place(new THREE.ExtrudeGeometry(shield,{depth:.1,bevelEnabled:false}).translate(0,-1.17,4.25),trim);
  if(!mobile){
    block(.72,.11,.085,0,-1.04,4.37,stone);
    for(const s of [-1,0,1])block(.094,.44,.09,.185*s,-1.26,4.36,stone);
  }
  block(.68,.38,.81,0,-.12,4.14,trim);
  for(const sign of [-1,1]){
    const angle=sign*.43;
    for(let j=0;j<4;j++){
      // Successive planks project farther and tilt as they rise.
      const plank=new THREE.BoxGeometry(2.05,.3,.42);
      plank.rotateZ(-sign*(.02+.054*j)).rotateY(angle);
      place(plank.translate(sign*1.02,-3.93+j*.276,4.26+j*.052),j%2===0?stone:trim);
    }
    for(const x of [.83,1.59]){
      const z=5.16-x*.46;
      disk(sign*x,-3.13,z,.375,.22,trim,angle);
      if(!mobile){
        disk(sign*x,-3.13,z+.125,.298,.09,stone,angle);
        disk(sign*x,-3.13,z+.2,.112,.12,trim,angle);
      }
    }
    disk(sign*.95,-.56,4.04,.246,.37,trim);
    if(!mobile){
      disk(sign*.312,-2.42,5.05,.138,.075,stone,Math.PI/2);
      block(.22,1.84,.39,sign*.95,-1.58,4,trim);
      disk(sign*.98,-2.36,4.1,.27,.49,trim);
      for(let i=0;i<4;i++)disk(sign*(.42+.415*i),-4.02,4.73-.2*i,.1,.21,trim,angle);
    }
  }

  // Battered shaft with plinth, dressed lintels, and narrow upper lights.
  ring([[.06,2.67],[.47,2.67],[.83,2.39],[1,2.39]],trim,true);
  ring([[.98,2.32],[8.32,1.9]],stone,true);
  ring([[7.53,2.04],[7.69,2.04],[7.81,1.94]],trim);
  ring([[8.2,1.97],[8.54,2.31],[8.8,2.31],[8.96,2.1]],trim,true);
  const lean=-Math.atan(.42/7.34);
  for(let i=0;i<4;i++){
    const a=i*Math.PI/2;
    block(1.17,2.31,.12,0,2.13,2.25,dark,a,lean);
    if(!mobile){
      block(.055,2.28,.075,0,2.13,2.34,iron,a,lean);
      block(1.07,.055,.075,0,2.82,2.3,iron,a,lean);
    }
    block(1.86,.24,.52,0,3.44,2.25,trim,a);
    block(.38,1.04,.12,0,6.45,2.01,dark,a,lean);
    block(.7,.14,.26,0,5.88,2.08,trim,a);
    for(const s of [-1,1]){
      block(.17,2.36,.21,s*.67,2.14,2.29,trim,a,lean);
      if(i%2===0){
        block(.12,.18,.64,s*.88,3.81,2.37,iron,a);
        block(.23,.48,.23,s*.88,4.08,2.57,glass,a);
        block(.35,.13,.35,s*.88,4.37,2.57,iron,a);
      }
    }
  }

  // Open lantern. Pillars stand at the corners of the octagonal drum so
  // the sky can be seen through it from both the river and the roadway.
  ring([[8.94,1.83],[9.27,1.83],[9.39,1.7]],stone,true);
  for(let i=0;i<8;i++){
    const a=(i+.5)*Math.PI/4;
    block(.84,1.72,.73,0,10.21,1.57,stone,a);
    block(.97,.27,.84,0,9.47,1.57,trim,a);
    block(.99,.22,.83,0,10.99,1.57,trim,a);
  }
  ring([[11.04,1.84],[11.28,2.06],[11.52,2.06],[11.6,1.87]],trim,true);
  const dome=new THREE.SphereGeometry(1.87,mobile?12:24,mobile?4:7,0,Math.PI*2,0,Math.PI/2);
  place(dome.scale(1,.71,1).translate(0,11.57,0),stone,true);
  if(!mobile)for(let i=0;i<8;i++){
    const rib=new THREE.TorusGeometry(1.87,.052,4,6,Math.PI/2);
    place(rib.scale(1,.71,1).translate(0,11.57,0).rotateY(i*Math.PI/4),trim);
  }
  ring([[12.8,.41],[12.97,.41],[13.15,.2]],trim);
  place(new THREE.SphereGeometry(.235,8,5).translate(0,13.28,0),trim);
}
