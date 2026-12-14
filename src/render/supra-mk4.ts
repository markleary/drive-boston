import * as THREE from 'three';
import {geometryParts, type VehicleSurface} from './car.ts';
import {ellipsoid, exhaust, patch, type P, type Parts} from './sports-car-shapes.ts';

const {lerp,smoothstep}=THREE.MathUtils;
const end=2.254, axle=1.275, sill=-.43, wheelY=-.29, arch=.358;
const deck=(z:number)=>.315-.078*smoothstep(z,-1.3,.85)-.146*smoothstep(z,.87,2.27);
function width(y:number,z:number){
  const shoulder=1-smoothstep(deck(z)-y,0,.15);
  const flare=1-smoothstep(Math.abs(Math.abs(z)-axle),0,.68);
  return .865+.042*flare-.042*smoothstep(Math.abs(z),1.7,end)
    -.071*shoulder**2-.038*smoothstep(-y,.13,.38)+.011*smoothstep(-y,.38,.43);
}
// Wrap all the lens and trim vertices around the same bumper corners as the shell.
// The tail kicks out below the light banks, the nose slopes back above the vents.
function skin(x:number,y:number,z:number):P{
  const bend=.045*x*x+.92*x**8;
  const nose=.185*smoothstep(y,-.12,.15)+.038*smoothstep(-y,.31,.44);
  const pocket=.025*(1-smoothstep(Math.abs(x),.224,.316))*smoothstep(y,-.253,-.19)*(1-smoothstep(y,.014,.048));
  const tail=.013*smoothstep(y,.012,.06)+.015*smoothstep(y,.256,.315)+.081*smoothstep(-y,.28,.44)+pocket;
  return [x,y,z-Math.sign(z)*(bend+(z>0?nose:tail))*smoothstep(Math.abs(z),1.73,end)];
}
const side=(s:number,y:number,z:number,d=0):P=>skin(s*(width(y,z)+d),y,z);
const face=(s:number,x:number,y:number,d=0):P=>[x,y,skin(x,y,s*end)[2]+s*d];

function body(p:Parts){
  const stations:number[]=[];
  const span=(a:number,b:number,n:number)=>{for(let j=0;j<n;j++)stations.push(lerp(a,b,j/n));};
  let start=-end;
  for(const z of [-axle,axle]){
    span(start,z-arch-.002,z>0?12:10);stations.push(z-arch-.002);
    for(let i=0;i<=18;i++)stations.push(z-arch*Math.cos(i*Math.PI/18));
    start=z+arch+.002;
  }
  span(start,end,10);stations.push(end);
  const steps=stations.length-1,rows=14,across=15;
  const bottom=(z:number)=>{
    const d=Math.abs(Math.abs(z)-axle);
    return d>arch+1e-6?sill:wheelY+Math.sqrt(Math.max(0,arch**2-d**2));
  };
  for(const s of [-1,1]){
    // Keep the top five horizontal rings at fixed heights over the wheel
    // openings so the curved shoulder does not kink at the arch ends.
    const height=(v:number,z:number)=>v<9/rows?lerp(bottom(z),.083,rows*v/9):lerp(.083,deck(z),(rows*v-9)/5);
    patch(p,'paint',steps,rows,(u,v)=>{
      const z=stations[Math.round(u*steps)];
      return side(s,height(v,z),z);
    },s>0);
    patch(p,'trim',steps,1,(u,v)=>{
      const z=stations[Math.round(u*steps)],y=bottom(z);
      return skin(s*lerp(.55,width(y,z),v),y,z);
    });
    for(const z of [-axle,axle]){
      const liner=new THREE.CircleGeometry(.39,18,-.42,Math.PI+.84);
      liner.rotateY(s*Math.PI/2);liner.translate(s*.55,wheelY,z);p.add('trim',liner);
    }
    // Matching row and column counts weld the bumper corners to the flanks
    // and bonnet even where the surfaces roll sharply back around a lamp.
    patch(p,'paint',2*across,rows,(u,v)=>{
      const y=height(v,s*end);
      return face(s,(2*u-1)*width(y,s*end),y);
    },s<0);
    // Leave the centre of the belt open under the transparent windows.
    patch(p,'paint',steps,across,(u,v)=>{
      const z=stations[Math.round(u*steps)],y=deck(z);
      const opening=.695*smoothstep(z,-1.64,-1.47)*(1-smoothstep(z,.75,.85));
      return skin(s*lerp(opening,width(y,z),v),y,z);
    },s>0);
    const door:P[]=[];
    for(let i=0;i<=12;i++)door.push(side(s,lerp(deck(.77)-.012,-.30,i/12),.77-.083*(i/12)**2,.005));
    for(let i=1;i<=9;i++)door.push(side(s,-.30,lerp(.687,-.562,i/9),.005));
    for(let i=1;i<=12;i++)door.push(side(s,lerp(-.30,deck(-.66)-.009,i/12),-.562-.098*i/12,.005));
    p.path('trim',door,.0027);
    ellipsoid(p,'trim',side(s,.18,-.516,.004),[.008,.024,.094],12,6);
    ellipsoid(p,'paint',side(s,.183,-.516,.009),[.013,.017,.089],12,6);
    // Shallow brake duct swept up into the rear haunch. The lower crease
    // continues forward into the door rather than ending in an isolated slot.
    patch(p,'trim',8,5,(u,v)=>side(s,-.262+.167*v,-.71+.069*(2*u-1)*Math.sqrt(1-(2*v-1)**2)-.033*v,.009),s<0);
    patch(p,'paint',18,4,(u,v)=>side(s,-.317+v*(.025+.058*(1-u)),-.75+1.39*u,.006+.026*(1-u)*Math.sin(Math.PI*v)),s>0);
    for(const [z,mat] of [[-1.94,'taillight'],[1.92,'amber']] as const){
      patch(p,mat,10,2,(u,v)=>side(s,-.157+.018*(2*v-1)*Math.sqrt(1-(2*u-1)**2),z+.083*(2*u-1),.011),s>0);
    }
    const bonnet:P[]=[];
    for(let i=0;i<=14;i++){
      const z=.87+i*.095;
      bonnet.push(skin(s*(.71-.18*smoothstep(z,.91,2.2)),deck(z)+.002,z));
    }
    p.path('trim',bonnet,.0027);
    p.path('trim',Array.from({length:8},(_,i)=>{
      const z=lerp(-1.807,-2.254,i/7);
      return skin(s*(.782-.048*i/7),deck(z)+.002,z);
    }),.0027);
  }
  p.box('trim',[1.15,.10,4.10],[0,-.391,0]);
}

function glasshouse(p:Parts){
  const span=(v:number)=>.787-.191*v+.017*Math.sin(Math.PI*v);
  const back=(v:number)=>lerp(-1.78,-.60,v)+.074*Math.sin(Math.PI*v);
  const front=(v:number)=>lerp(.917,.16,v);
  const rail=(s:number,u:number,v:number):P=>{
    const z=lerp(back(v),front(v),u);
    return [s*span(v),lerp(deck(z)-.022,.642,v)+.028*Math.sin(Math.PI*u)*v,z];
  };
  const glass=(s:number,u:number,v:number):P=>{
    const [w,y,z]=rail(1,s<0?0:1,v),a=u*2-1;
    return [w*a,y+.041*(1-a*a)*v,z+s*(1-a*a)*(.025+.035*Math.sin(Math.PI*v))];
  };
  for(const s of [-1,1]){
    patch(p,'cabinGlass',16,8,(u,v)=>glass(s,u,v),s<0);
    for(const v of [0,1])p.path('trim',Array.from({length:17},(_,i)=>glass(s,i/16,v)),.013);
    patch(p,'cabinGlass',14,8,(u,v)=>rail(s,u,v),s>0);
    for(const rear of [true,false]){
      const pillar=(u:number,v:number):P=>{
        const t=rear?u*lerp(.263,.155,v):1-.033*u;
        const [x,y,z]=rail(s,t,v);
        return [x+s*.013,y,z];
      };
      patch(p,'paint',5,8,pillar,rear?s>0:s<0);
      p.path('paint',Array.from({length:9},(_,i)=>pillar(0,i/8)),rear?.031:.023);
      p.path('trim',Array.from({length:9},(_,i)=>pillar(1,i/8)),.012);
    }
    p.path('trim',Array.from({length:9},(_,i)=>rail(s,lerp(.415,.331,i/8),i/8)),.019);
    p.path('trim',Array.from({length:15},(_,i)=>rail(s,i/14,.05)),.012);
    p.path('paint',Array.from({length:15},(_,i)=>rail(s,i/14,1)),.032);
    p.beam('paint',[s*.774,.283,.66],[s*.926,.342,.59],.03);
    ellipsoid(p,'paint',[s*.933,.363,.606],[.106,.063,.082],12,6);
    ellipsoid(p,'glass',[s*.933,.359,.55],[.088,.051,.029],12,6);
    ellipsoid(p,'rubber',[s*.37,.171,-.385],[.252,.345,.103],12,7);
    ellipsoid(p,'trim',[s*.37,.468,-.425],[.148,.106,.085],10,6);
    p.path('trim',[glass(1,.5+.41*s,.106),glass(1,.5+.21*s,.084),glass(1,.5+.012*s,.088)],.006);
  }
  patch(p,'paint',14,12,(u,v)=>{
    const [x,y,z]=rail(1,u,1),a=2*v-1;
    return [a*x,y+.041*(1-a*a),z+.025*(1-a*a)*(2*u-1)];
  });
  p.box('rubber',[1.416,.18,.42],[0,.14,.595]);
  p.box('trim',[1.46,.125,.87],[0,.244,-1.296]);
  const wheel=new THREE.TorusGeometry(.17,.02,6,24);wheel.rotateX(-.35);wheel.translate(.37,.25,.302);p.add('trim',wheel);
  for(let i=0;i<8;i++){
    const v=.14+i*.091;
    p.path('trim',Array.from({length:7},(_,j)=>glass(-1,.1+j*.8/6,v)),.0016);
  }
  p.path('trim',[glass(-1,.66,.07),glass(-1,.47,.19),glass(-1,.297,.31)],.009);
}

function lights(p:Parts){
  // Rounded grille and the two smaller intakes under the amber indicators.
  patch(p,'trim',20,6,(u,v)=>face(1,(2*u-1)*(.491-.038*(2*v-1)**6),-.367+.147*v,.007));
  for(let i=0;i<4;i++)p.box('rubber',[.86,.007,.009],[0,-.252-i*.028,2.26]);
  patch(p,'trim',32,2,(u,v)=>face(1,(u*2-1)*.79,-.466+.052*v,.01));
  for(const s of [-1,1]){
    patch(p,'trim',8,8,(u,v)=>face(1,s*(.617+.084*(2*u-1)*Math.sqrt(1-(2*v-1)**2)+.049*v),-.338+.188*v,.01),s<0);
    patch(p,'amber',10,3,(u,v)=>face(1,s*(.674+.072*(2*u-1)*(1-.13*(2*v-1)**6)),-.209+.055*v,.015),s<0);
    const lens=(u:number,v:number,d:number)=>{
      const inset=.035*(2*v-1)**6;
      const x=lerp(.322+.038*v+inset,.735-.017*v-inset,u),y=-.08+.018*u+v*(.116+.045*u);
      return face(1,s*x,y,d);
    };
    patch(p,'trim',16,6,(u,v)=>lens(u,v,.008),s<0);
    patch(p,'glass',16,6,(u,v)=>lens(.016+.968*u,.065+.87*v,.011),s<0);
    for(let i=0;i<3;i++){
      const [x,y]=lens(.195+i*.298,.495,0);
      for(const [r,mat,d] of [[.053,'chrome',.016],[.044,'trim',.021],[.035,'headlight',.026]] as const){
        patch(p,mat,16,1,(u,v)=>face(1,x+r*v*Math.cos(2*Math.PI*u),y+r*v*.86*Math.sin(2*Math.PI*u),d+.007*(1-v)),true);
      }
    }
    // Four separate, slightly convex optics in a smoked bank. Keep the
    // reversing lamp inboard and the indicator at the outer end.
    patch(p,'glass',22,6,(u,v)=>{
      const cap=Math.sqrt(1-(2*v-1)**2);
      return face(-1,s*(.473+(2*u-1)*(.188+.073*cap)+.028*(1-v)),.054+.158*v,.006);
    },s>0);
    for(const [i,x] of [.303,.425,.547,.669].entries()){
      const material:VehicleSurface=i===0?'plate':i===3?'amber':'taillight';
      const ring=(mat:VehicleSurface,r0:number,r1:number,d0:number,d1:number)=>{
        patch(p,mat,20,1,(u,v)=>{
          const r=lerp(r0,r1,v);
          return face(-1,s*x+r*Math.cos(Math.PI*2*u),.133+r*Math.sin(Math.PI*2*u),lerp(d0,d1,v));
        });
      };
      ring('trim',.053,.060,.016,.009);
      ring(material,.043,.053,.021,.016);
      ring('glass',.040,.043,.020,.021);
      ring(material,.019,.040,.024,.020);
      ring(material,0,.019,.021,.024);
    }
  }
  p.box('trim',[.335,.178,.032],[0,-.13,2.272]);
  p.box('trim',[.34,.18,.061],[0,-.09,-2.256]);
  for(const s of [-1,1]) {
    const y=s>0?-.026:.153;
    for(const [w,h,dy] of [[.047,.030,0],[.014,.028,0],[.036,.012,.011]]){
      const oval=new THREE.TorusGeometry(1,.062,4,18),attr=oval.getAttribute('position');
      for(let j=0;j<attr.count;j++){
        const x=attr.getX(j)*w,height=y+dy+attr.getY(j)*h;
        attr.setXYZ(j,...face(s,x,height,.010+.044*attr.getZ(j)));
      }
      oval.computeVertexNormals();p.add('chrome',oval);
    }
  }
  patch(p,'taillight',12,2,(u,v)=>face(-1,(2*u-1)*.169,.249+.029*v,.006),true);
  patch(p,'trim',24,2,(u,v)=>face(-1,(2*u-1)*.755,-.446+.044*v,.01),true);
  exhaust(p,-.58,-.393,-2.178,.064);
  const lip=new THREE.TorusGeometry(.059,.006,5,24);
  lip.translate(-.58,-.393,-2.255);p.add('chrome',lip);
}

function wing(p:Parts){
  // A single surface definition anchors the panel and both supports.
  const point=(x:number,v:number):P=>[x,.68+.055*(1-(x/.80)**2)+.007*v,-1.91-.19*v];
  for(const s of [-1,1]){
    const fin=(u:number,v:number):P=>{
      const [x,y,z]=point(s*.76,u);
      return [lerp(s*(.67+.041*(1-u)),x,v)+s*.029*Math.sin(Math.PI*v),lerp(.292,y,v),
        lerp(lerp(-1.56,-2.103,u),z,v)-.078*Math.sin(Math.PI*v)*(1-u)];
    };
    patch(p,'paint',5,12,fin,s<0);
    for(const u of [0,1])p.path('paint',Array.from({length:13},(_,i)=>fin(u,i/12)),.019);
    patch(p,'paint',4,1,(u,v)=>{
      const [x,y,z]=point(s*.8,u);
      return [x,y-.02*v,z];
    });
  }
  for(const v of [0,1]){
    patch(p,'paint',36,4,(u,t)=>{
      const [x,y,z]=point(.8*(2*u-1),t);
      return [x,y-.02*v+.004*Math.sin(Math.PI*t),z];
    },v===1);
    patch(p,'paint',36,1,(u,t)=>{
      const [x,y,z]=point(.8*(2*u-1),v);
      return [x,y-.02*t,z];
    },v===0);
    p.path('paint',Array.from({length:19},(_,i)=>point(.8*(2*i/18-1),v)),.014);
  }
}

/** Stock A80 twin-turbo coupe, in chassis-local metres with +Z forward. */
export function createSupraGeometry(){
  const p=geometryParts();
  body(p);glasshouse(p);lights(p);wing(p);
  return p.finish();
}

/** Stock cast 17-inch wheels. Each spoke flares smoothly from the recessed
 * hub to the rim, leaving five rounded triangular openings over the disc. */
export function createSupraWheelGeometry(side:number,front:boolean){
  const p=geometryParts(),radius=front?.32165:.3179,half=front?.1175:.1275,rim=.2159;
  const tire=new THREE.LatheGeometry([[rim,-half+.009],[radius-.037,-half],[radius-.009,-half+.011],[radius,-half+.035],
    [radius,half-.035],[radius-.009,half-.011],[radius-.037,half],[rim,half-.009]].map(([r,x])=>new THREE.Vector2(r,x)),40);
  tire.rotateZ(Math.PI/2);p.add('rubber',tire);
  const radial=(a:number,r:number,d:number):P=>[side*(half+d),r*Math.cos(a),r*Math.sin(a)];
  const ring=(r:number,depth:number,thickness:number)=>{
    const lip=new THREE.TorusGeometry(r,thickness,5,40);
    lip.rotateY(Math.PI/2);lip.translate(side*(half+depth),0,0);p.add('chrome',lip);
  };
  ring(rim-.007,-.008,.01);
  const barrel=new THREE.CylinderGeometry(.204,.204,2*half-.03,40,1,true);
  barrel.rotateZ(Math.PI/2);p.add('trim',barrel);
  const disc=new THREE.CylinderGeometry(.159,.159,.015,32);
  disc.rotateZ(Math.PI/2);disc.translate(side*(half-.064),0,0);p.add('chrome',disc);
  const hub=new THREE.CylinderGeometry(.093,.093,.044,40);
  hub.rotateZ(Math.PI/2);hub.translate(side*(half-.017),0,0);p.add('chrome',hub);
  for(let i=0;i<5;i++){
    const a=i*2*Math.PI/5;
    const point=(u:number,v:number):P=>{
      const opening=.35*(1-Math.abs(v*2-1)**2)**.44;
      return radial(a+(Math.PI/5-opening)*u,.092+.112*v,.005-.009*v+.005*Math.sin(Math.PI*v)-.007*u**4);
    };
    patch(p,'chrome',6,10,(u,v)=>point(2*u-1,v),side>0);
    for(const edge of [-1,1])patch(p,'chrome',1,10,(u,v)=>{
      const [x,y,z]=point(edge,v);return [x-u*side*.028,y,z];
    },side*edge>0);
    const lug=new THREE.CylinderGeometry(.011,.011,.005,8);
    lug.rotateZ(Math.PI/2);lug.translate(...radial(a,.056,.006));p.add('trim',lug);
    const bolt=new THREE.CylinderGeometry(.007,.007,.008,6);
    bolt.rotateZ(Math.PI/2);bolt.translate(...radial(a,.056,.009));p.add('chrome',bolt);
  }
  return p.finish();
}
