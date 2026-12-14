import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { GT2 } from '../simulation/gt2-powertrain.ts';
import type { PlayerCarId } from '../simulation/player-cars.ts';

type Point = [number, number];
const tau = 2 * Math.PI;
const black = 0x14171b, graphite = 0x303338, alloy = 0xa6abb1, shadow = 0x0b0c0e;

/** One atlas: lettering and inlays are projected on the wheel face in mm, the
 * last strip wraps around the handgrip. The same material covers every part. */
function wheelFinish(id: PlayerCarId) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 1024; canvas.height = 768;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#fff'; c.fillRect(0, 0, canvas.width, canvas.height);
  c.save(); c.translate(512, 192); c.scale(2, 2);
  const label = (text: string, x: number, y: number, font: string, color = '#e8ebef') => {
    c.font = font; c.fillStyle = color; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, x, -y);
  };
  const oval = (x: number, y: number, w: number, h: number) => {
    c.beginPath(); c.ellipse(x, y, w, h, 0, 0, tau); c.stroke();
  };
  const line = (points: Point[]) => {
    c.beginPath(); for (const [x, y] of points) c.lineTo(x, y); c.stroke();
  };

  const mclaren = id === 'mclaren-gt' || id === 'mclaren-720s', gt2 = id === 'maserati-gt2-stradale';
  const wrx = id === 'subaru-wrx', tesla = id === 'tesla-model-3-performance', supra = id === 'supra-mk4';
  c.fillStyle = '#282b2f'; c.fillRect(-205,-90,410,293);
  // Twill weave visible through the spoke cutouts.
  if (mclaren || gt2 || wrx) {
    c.fillStyle = '#181a1e';
    for (let x=-204;x<204;x+=3) for (let y=(x%6)-48;y<184;y+=6) c.fillRect(x,y,2,3);
  }
  c.fillStyle = '#15171a'; c.fillRect(-33,-30,66,69);
  c.strokeStyle = c.fillStyle = '#d7dce1';
  if (mclaren) {
    const gt = id === 'mclaren-gt';
    if (!gt) label('McLaren',-3,-6,'italic bold 11px Arial');
    c.save(); c.translate(gt ? 0 : 18, gt ? 5 : 3); if (!gt) c.scale(.25,.25);
    c.fillStyle = gt ? '#edeff0' : '#ff5427';
    c.beginPath(); c.moveTo(-17,5); c.bezierCurveTo(16,-15,28,-11,3,11); c.quadraticCurveTo(11,-2,-17,5); c.fill(); c.restore();
  } else if (gt2) {
    c.lineWidth = 2;
    for (const s of [-1,1]) line([[0,11],[s*8,5],[s*12,-5],[s*8,-2]]);
    line([[0,21],[0,-9]]); line([[-3,-4],[0,-10],[3,-4]]);
    for (const y of [9,12,15]) line([[-9,y],[9,y]]);
    c.fillStyle='#1b3b79'; c.fillRect(-99,52,34,34);
    label('START',-82,-65,'bold 4px Arial'); label('STOP',-82,-70,'bold 4px Arial');
    label('LAUNCH',82,-68,'bold 4px Arial');
  } else if (wrx) {
    const blue = c.createLinearGradient(-26,0,25,10);
    blue.addColorStop(0,'#4e77c1'); blue.addColorStop(1,'#091536');
    c.fillStyle=blue; c.fillRect(-36,-16,72,44);
    c.fillStyle='#fff';
    for (const [x,y,r] of [[-13,0,9],[5,-3,5],[16,0,5],[-6,10,5],[5,7,5],[16,11,5]]) {
      c.beginPath();
      for (let i=0;i<8;i++) {
        const a = tau*i/8, d = i%2 ? r*.22 : r;
        c.lineTo(x+Math.cos(a)*d,y+Math.sin(a)*d*.72);
      }
      c.fill();
    }
    label('WRX',0,-130,'italic bold 9px Arial');
  } else if (tesla) {
    const pad=c.createLinearGradient(0,-30,0,60);
    pad.addColorStop(0,'#55575c'); pad.addColorStop(1,'#292b30');
    c.fillStyle=pad; c.fillRect(-65,-38,130,110);
    label('T  E  S  L  A',0,5,'bold 13px Arial','#0a0d10');
    label('←',-120,5,'13px Arial'); label('→',-120,-8,'13px Arial');
    label('◀',-86,0,'7px Arial'); label('▶',86,0,'7px Arial'); label('◉',120,5,'8px Arial'); label('♫',120,-8,'8px Arial');
  } else if (supra) {
    const pad=c.createRadialGradient(-30,-28,25,0,0,95);
    pad.addColorStop(0,'#35363b'); pad.addColorStop(1,'#1e1e22');
    c.fillStyle=pad; c.fillRect(-110,-45,220,149);
    c.strokeStyle='#848489'; c.lineWidth=2.5;
    oval(0,10,23,16); oval(0,10,6,15); oval(0,4,19,7);
    line([[-75,10],[-23,10]]); line([[23,10],[75,10]]);
    label('SRS  AIRBAG',0,-59,'bold 6px Arial','#64666b');
  } else if (id === 'moving-truck') {
    c.fillStyle='#333234'; c.fillRect(-87,-37,174,92);
    label('STORROW',0,-3,'bold 17px Arial','#edd6a4'); label('M O V E R S',0,-18,'bold 7px Arial');
  } else {
    label('S4',0,-6,'italic bold 27px Arial','#f5e4c9');
  }
  if (wrx || gt2 || id === 'harbor-s4') {
    for (const s of [-1,1]) {
      c.fillStyle='#17191c'; c.fillRect(s*106-41,-27,82,64);
      label(s<0?'VOL':'RES',s*102,6,'bold 6px Arial');
      label(s<0?'MODE':'SET',s*102,-20,'bold 6px Arial');
      label('＋',s*123,1,'9px Arial'); label('−',s*123,-15,'10px Arial');
    }
  }
  c.restore();
  // Inner seam and crossover stitching. Cross-seams separate the side grips.
  c.fillStyle=gt2?'#35373b':supra?'#252629':'#2e3034'; c.fillRect(0,640,1024,128);
  // The lower handgrip is carbon, continuous with the lower spokes.
  if (mclaren||gt2) {
    c.fillStyle='#202124'; c.fillRect(363,640,298,128);
    c.fillStyle='#36373a';
    for (let x=363;x<659;x+=3) for (let y=640+x%6;y<768;y+=6) c.fillRect(x,y,2.5,3.5);
  }
  c.fillStyle='#121316'; c.fillRect(0,688,1024,4);
  c.strokeStyle=wrx?'#cb3b35':gt2?'#3173b2':id==='mclaren-720s'?'#e8872f':id==='mclaren-gt'?'#dbc266':'#787779';
  c.beginPath();
  for (let x=0;x<1024;x+=6) {
    if ((mclaren||gt2) && x>362 && x<662) continue;
    c.moveTo(x,687); c.lineTo(x+3,693);
  }
  c.stroke();
  for (const x of [128,362,662,896]) { c.fillStyle='#101114'; c.fillRect(x,640,2,128); c.fillStyle='#4b4c4e'; c.fillRect(x+2,640,1,128); }
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

/** Model in millimetres facing +Z. The group rotates about the column axis,
 * independently of the fixed instruments, shroud and steering column. */
export function createCockpitWheel(id: PlayerCarId) {
  const wheel = new THREE.Group(); wheel.name='CockpitWheel'; wheel.scale.setScalar(.001);
  const truck=id==='moving-truck', tesla=id==='tesla-model-3-performance', supra=id==='supra-mk4', wrx=id==='subaru-wrx';
  const mclaren=id==='mclaren-gt'||id==='mclaren-720s', gt2=id==='maserati-gt2-stradale';
  const parts: THREE.BufferGeometry[] = [];
  const mapped = -1;
  function part(geometry: THREE.BufferGeometry, color: number, grip=false) {
    const g=geometry.index ? geometry.toNonIndexed() : geometry;
    if (geometry !== g) geometry.dispose();
    const { position, uv }=g.attributes, rgb=new THREE.Color(color===mapped?0xffffff:color);
    const values=new THREE.BufferAttribute(new Float32Array(position.count*3),3);
    for (let i=0;i<position.count;i++) {
      values.setXYZ(i,rgb.r,rgb.g,rgb.b);
      if (!grip) {
        if (color===mapped) uv.setXY(i,.5+position.getX(i)/512,.75+position.getY(i)/384);
        else uv.setXY(i,.025,.75);
      }
    }
    g.setAttribute('color',values); parts.push(g);
  }
  // Sweep an elliptical grip around a rounded D, with thumb rests at 10 and 2.
  const vertices:number[]=[], uvs:number[]=[], indices:number[]=[];
  const radius=truck?203:174, thickness=truck||supra?17:19, around=144, sections=16;
  const flatBottom=truck||supra?0:wrx?19:tesla||gt2?16:11;
  for (let i=0;i<=around;i++) {
    const a=i*tau/around, x=Math.sin(a), y=Math.cos(a);
    const flatten=y<0 ? flatBottom : gt2?13:0;
    const thumb=truck||supra?0:Math.exp(-((y-.31)**2)/.012);
    for (let j=0;j<=sections;j++) {
      const b=j*tau/sections, r=radius-4*thumb+(thickness+4*thumb)*Math.cos(b);
      vertices.push(x*r,y*r-Math.sign(y)*flatten*y**10,(thickness+2*thumb)*Math.sin(b));
      uvs.push(i/around,(127-126*j/sections)/768);
      if (i<around&&j<sections) {
        const k=i*(sections+1)+j, p=k+sections+1;
        indices.push(k,k+1,p,p,k+1,p+1);
      }
    }
  }
  const rim=new THREE.BufferGeometry();
  rim.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  rim.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2)); rim.setIndex(indices); rim.computeVertexNormals();
  // Preserve a seamless highlight across the wrap in both UV directions.
  const normals=rim.attributes.normal, average=new THREE.Vector3();
  function weld(a:number,b:number) {
    average.fromBufferAttribute(normals,a).add(new THREE.Vector3().fromBufferAttribute(normals,b)).normalize();
    normals.setXYZ(a,average.x,average.y,average.z); normals.setXYZ(b,average.x,average.y,average.z);
  }
  for(let i=0;i<=around;i++) weld(i*(sections+1),i*(sections+1)+sections);
  for(let j=0;j<=sections;j++) weld(j,around*(sections+1)+j);
  part(rim,0xffffff,true);

  function panel(points: Point[], front:number, depth:number, bevel:number, color:number, side=1) {
    const outline=new THREE.Shape(), corners=points.map(([x,y])=>new THREE.Vector2(side*x,y));
    // Roll the edges of the castings and leather pads into the spokes.
    const inset=(p:THREE.Vector2,q:THREE.Vector2)=>p.clone().lerp(q,Math.min(.38,2*bevel/p.distanceTo(q)));
    corners.forEach((p,i)=>{
      const before=inset(p,corners.at(i-1)!), after=inset(p,corners[(i+1)%corners.length]);
      if(i===0)outline.moveTo(before.x,before.y); else outline.lineTo(before.x,before.y);
      outline.quadraticCurveTo(p.x,p.y,after.x,after.y);
    });
    const g=new THREE.ExtrudeGeometry(outline,{depth,bevelSize:bevel,bevelThickness:bevel,bevelSegments:2,curveSegments:3});
    g.translate(0,0,front-depth-bevel); part(toCreasedNormals(g),color);
  }
  function disc(x:number,y:number,z:number,r:number,color:number,aspect=1) {
    const g=new THREE.CylinderGeometry(r,r+1.2,3,r>21?48:24).rotateX(Math.PI/2);
    g.scale(1,aspect,1).translate(x,y,z-1.5); part(g,color);
  }
  const mirror=(points: Point[]):Point[]=>[...points,...points.slice().reverse().map(([x,y]):Point=>[-x,y])];
  disc(0,-10,-17,48,black);
  for (const s of [-1,1]) {
    const spoke=(points:Point[],z:number,d:number,b:number,color:number)=>panel(points,z,d,b,color,s);
    if (truck) {
      spoke([[55,8],[197,18],[195,-18],[66,-38]],3,24,7,graphite);
      spoke([[63,3],[165,9],[165,5],[63,-4]],5,3,1,alloy);
    } else if (supra) {
      spoke([[73,18],[164,21],[168,1],[95,-24],[65,-43]],5,25,8,black);
      spoke([[54,-58],[77,-47],[133,-97],[107,-129],[50,-86]],5,23,7,black);
    } else if (mclaren) {
      spoke([[41,20],[123,-8],[146,-9],[166,15],[160,-46],[135,-68],[100,-48],[45,-42]],5,18,8,graphite);
      spoke([[49,15],[134,-28],[157,-54],[146,-79],[121,-56],[85,-44],[44,-38]],10,10,4,mapped);
      spoke([[38,-46],[54,-45],[32,-161],[15,-162]],7,23,4,mapped);
    } else {
      spoke([[41,22],[tesla?133:142,11],[165,-25],[154,-39],[41,-47]],6,24,7,gt2?mapped:black);
      spoke([[46,20],[130,11],[148,-22],[45,-34]],9,5,2,tesla||wrx?alloy:graphite);
      spoke([[46,18],[128,9],[144,-20],[46,-30]],11,5,2,mapped);
      const y=tesla?0:-6;
      disc(s*103,y,14,10,shadow);
      const roller=new THREE.CylinderGeometry(6,6,11,14);
      if(!tesla)roller.rotateZ(Math.PI/2);
      part(roller.translate(s*103,y,13),0x888b8e);
      if (tesla||gt2) spoke([[39,-52],[56,-55],[26,-155],[12,-156]],6,20,4,gt2?mapped:alloy);
      if (gt2) {
        spoke([[34,-23],[101,-27],[94,-67],[79,-80],[50,-70]],3,19,4,black);
        disc(s*82,-68,7,18,alloy); disc(s*82,-68,10,15,mapped);
      }
    }
    if (mclaren||gt2) {
      spoke([[48,9],[105,35],[113,82],[125,86],[137,54],[127,-75],[110,-80],[100,-42],[40,-29]],-41,8,3,gt2?graphite:0x474b4f);
      spoke([[114,61],[126,61],[126,59],[114,59]],-40,2,.25,alloy);
      if (s>0) spoke([[119,66],[121,66],[121,54],[119,54]],-39,2,.25,alloy);
    }
  }
  if (truck) {
    panel(mirror([[85,26],[91,10],[81,-40],[70,-47]]),12,34,9,black);
    panel(mirror([[70,18],[76,12],[72,-31],[63,-35]]),18,9,5,mapped);
  } else if (supra) {
    panel(mirror([[44,34],[72,25],[87,11],[73,-74],[62,-83]]),20,36,10,mapped);
  } else if (tesla) {
    panel(mirror([[59,35],[66,27],[47,-60],[34,-73]]),18,35,8,graphite);
    panel(mirror([[45,27],[49,22],[34,-44],[28,-50]]),21,8,3,shadow);
    panel(mirror([[43,25],[47,20],[32,-42],[26,-48]]),23,8,3,mapped);
  } else {
    if (!mclaren&&!gt2) {
      panel(mirror([[56,-37],[30,-154]]),7,21,4,black);
      panel(mirror([[51,-41],[26,-151]]),10,5,2,alloy);
      panel(mirror([[42,-52],[21,-139]]),13,5,2,wrx?mapped:graphite);
    }
    const contour=[[42,-29],[55,-24],[59,-10],[59,6],[57,12],[54,16],[51,17],[49,15],[47,17],[41,19],[30,21],[0,21]];
    const pad=new THREE.LatheGeometry(contour.map(([r,z])=>new THREE.Vector2(r,z)),56);
    pad.rotateX(Math.PI/2).scale(1,.91,1).translate(0,-11,0);
    part(pad,gt2?0x25272a:graphite);
    const width=wrx?34:gt2?27:29, aspect=wrx?.53:1;
    disc(0,-5,23,width,alloy,aspect); disc(0,-5,25,width-2,mapped,aspect);
  }
  const joined=mergeGeometries(parts);
  parts.forEach(g=>g.dispose());
  wheel.add(new THREE.Mesh(joined,new THREE.MeshStandardMaterial({vertexColors:true,map:wheelFinish(id),roughness:supra?.42:.58})));
  if (gt2) shiftLights(wheel);
  return wheel;
}

/** Ten shift lights share one draw call. Only update the vertex colours when
 * a threshold is crossed, with all lamps lit just before an assisted shift. */
function shiftLights(wheel: THREE.Group) {
  const dots: THREE.BufferGeometry[]=[];
  for (let i=0;i<10;i++) dots.push(new THREE.CircleGeometry(2.4,10).translate((i-4.5)*8,160,20));
  const row=mergeGeometries(dots); dots.forEach(g=>g.dispose());
  const colors=new THREE.BufferAttribute(new Float32Array(row.attributes.position.count*3),3);
  row.setAttribute('color',colors);
  wheel.add(new THREE.Mesh(row,new THREE.MeshBasicMaterial({vertexColors:true,toneMapped:false})));
  let previous=-1;
  const off=new THREE.Color(0x5a6066), blue=new THREE.Color(0x72d8ff), red=new THREE.Color(0xff402c);
  wheel.userData.updateRpm=(rpm:number)=>{
    const lit=THREE.MathUtils.clamp(Math.floor((rpm-GT2.shiftRpm+2750)/250),0,10);
    if (lit===previous) return;
    previous=lit;
    for (let i=0;i<colors.count;i++) {
      const dot=Math.floor(i*10/colors.count), color=dot>=lit?off:dot>=7?red:blue;
      colors.setXYZ(i,color.r,color.g,color.b);
    }
    colors.needsUpdate=true;
  };
  wheel.userData.updateRpm(0);
}
