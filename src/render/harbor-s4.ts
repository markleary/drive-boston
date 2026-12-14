import * as THREE from 'three';
import { geometryParts, type VehicleSurface } from './car.ts';
import { ellipsoid, exhaust, patch, type P, type Parts } from './sports-car-shapes.ts';
import { PLAYER_CARS } from '../simulation/player-cars.ts';

/** The original two-door Harbor. Chassis-local metres, +Z forward. Each end
 * wraps onto the fenders, taking the lamps, grille and bumper trim with it. */
const axle = PLAYER_CARS['harbor-s4'].wheelbase / 2, arch = .388;
const { lerp, smoothstep } = THREE.MathUtils;
const end = 2.14, sill = -.443, wheelY = -.329;
const deck = (z:number) => .325 - .045*smoothstep(z,-1.3,.9) - .16*smoothstep(z,.85,2.32) - .043*smoothstep(-z,1.98,end);
function width(y:number,z:number) {
  const haunch = 1-smoothstep(Math.abs(Math.abs(z)-axle),0,.59);
  const shoulder = Math.max(0,1-(deck(z)-y)/.115);
  return .924 + .055*haunch - .042*smoothstep(Math.abs(z),1.72,end)
    - .096*shoulder**3 - .032*smoothstep(-y,-.1,.31) + .012*smoothstep(-y,.31,.42);
}
function skin(x:number,y:number,z:number):P {
  const bumper = .047*smoothstep(-y,.05,.19) - .077*smoothstep(-y,.255,.455);
  const turn = .046*x*x + .37*x**8 + .048*smoothstep(y,deck(z)-.055,deck(z));
  return [x,y,z+Math.sign(z)*smoothstep(Math.abs(z),1.74,end)*(bumper-turn)];
}
const flank = (s:number,y:number,z:number,offset=0) => skin(s*(width(y,z)+offset),y,z);
const face = (s:number,x:number,y:number,offset=0):P => [x,y,skin(x,y,s*end)[2]+s*offset];
export const harborPlates = { front:face(1,0,-.168,.022), rear:face(-1,0,.008,.021) };

function body(p:Parts){
  // Pin samples to the arch ends so even the lower vertical returns are
  // cut out. Inside each curved lip a dark liner runs behind the tyre.
  const stations:number[]=[];
  function run(n:number,f:(i:number)=>number){for(let i=0;i<n;i++)stations.push(f(i/n));}
  let start=-end;
  for(const z of [-axle,axle]){
    run(z<0?9:14,t=>lerp(start,z-arch-.002,t));
    stations.push(z-arch-.002);
    run(20,t=>z-arch*Math.cos(t*Math.PI));stations.push(z+arch);
    start=z+arch+.002;
  }
  run(9,t=>lerp(start,end,t));stations.push(end);
  const station=(u:number)=>stations[Math.round(u*(stations.length-1))];
  const low=(z:number)=>{
    const d=Math.abs(Math.abs(z)-axle);
    return d>arch+1e-6?sill:wheelY+Math.sqrt(Math.max(0,arch**2-d**2));
  };
  for(const s of [-1,1]){
    patch(p,'paint',stations.length-1,12,(u,v)=>{
      const z=station(u);
      return flank(s,lerp(low(z),deck(z),v),z);
    },s>0);
    patch(p,'trim',stations.length-1,1,(u,v)=>{
      const z=station(u),y=low(z);
      return skin(s*lerp(.565,width(y,z),v),y,z);
    });
    for(const z of [-axle,axle]){
      const liner=new THREE.CircleGeometry(.4,18,-.26,Math.PI+.52);liner.rotateY(s*Math.PI/2);liner.translate(s*.567,wheelY,z);p.add('trim',liner);
    }
    // A single curved face from the valance to the edge of the bonnet/lid.
    patch(p,'paint',32,12,(u,v)=>{
      const y=lerp(sill,deck(s*end),v);
      return face(s,(2*u-1)*width(y,s*end),y);
    },s<0);
    const door:P[]=[];
    for(let i=0;i<=12;i++){
      const y=lerp(.257,-.333,i/12);door.push(flank(s,y,.818-.068*(i/12)**2,.003));
    }
    for(let i=1;i<=16;i++)door.push(flank(s,-.333,lerp(.75,-.79,i/16),.003));
    for(let i=1;i<=12;i++)door.push(flank(s,lerp(-.333,.276,i/12),-.79-.064*i/12,.003));
    p.path('trim',door,.003);
    ellipsoid(p,'trim',flank(s,.173,-.666,.002),[.006,.024,.113],10,6);
    ellipsoid(p,'chrome',flank(s,.173,-.666,.009),[.012,.014,.102],10,6);
    p.beam('trim',[s*.894,-.425,-.927],[s*.894,-.425,.927],.032);
    for(const [z0,z1] of [[-end,-1.43],[.958,end]]){
      const seam:P[]=[];
      for(let i=0;i<=12;i++){
        const z=lerp(z0,z1,i/12);
        seam.push(skin(s*(.717-.139*smoothstep(Math.abs(z),1.2,end)),deck(z)+.001,z));
      }
      p.path('trim',seam,.003);
    }
  }
  // Match the panels' edge samples at both ends. Between the arches
  // the profile is straight across, needing only a single strip.
  const last=stations.length-1;
  for(const [first,stop,steps] of [[0,10,32],[10,last-10,1],[last-10,last,32]]){
    patch(p,'paint',stop-first,steps,(u,v)=>{
      const z=stations[Math.round(lerp(first,stop,u))],y=deck(z);
      return skin((2*v-1)*width(y,z),y,z);
    });
  }
  p.box('trim',[1.19,.105,4.09],[0,-.393,0]);
  // Lower skirts tuck behind each bumper and turn up around the wheels.
  for(const s of [-1,1])patch(p,'trim',36,3,(u,v)=>{
    const y=lerp(-.47,-.403,v);
    return face(s,(2*u-1)*(.828+.031*v),y,.008);
  });
}

function cabin(p:Parts){
  // All four windows terminate on the same pair of curved roof rails.
  // Inset corner bounds leave room for wide painted C pillars.
  const span=(v:number)=>.822-.176*v+.018*Math.sin(Math.PI*v);
  const base=(s:number,v:number)=>s>0?lerp(1.036,.201,v):lerp(-1.55,-.682,v);
  const glass=(s:number,u:number,v:number):P=>{
    const a=2*u-1,z=base(s,v),bulge=1-a*a;
    return [a*span(v),lerp(deck(base(s,0))-.015,.736,v)+.039*v*bulge,z+s*bulge*(.036+.046*Math.sin(Math.PI*v))];
  };
  for(const s of [-1,1]){
    patch(p,'cabinGlass',14,6,(u,v)=>glass(s,u,v),s<0);
    for(const v of [0,1])p.path('trim',Array.from({length:17},(_,i)=>glass(s,i/16,v)),.016);
    const side=(u:number,v:number):P=>{
      const z=lerp(base(-1,v),base(1,v),u);
      return [s*span(v),lerp(deck(z)-.015,.736,v)+.035*v*Math.sin(Math.PI*u),z];
    };
    patch(p,'cabinGlass',14,6,side,s>0);
    for(const v of [0,1])p.path('trim',Array.from({length:21},(_,i)=>side(i/20,v)),.025);
    p.path('chrome',Array.from({length:21},(_,i)=>side(i/20,.045)),.006);
    for(const back of [false,true]){
      const pillar=(u:number,v:number):P=>{
        const [x,y,z]=side(back?u*lerp(.139,.093,v):1-u*.042,v);
        return [x+s*.012,y,z];
      };
      patch(p,'paint',4,8,pillar,back?s>0:s<0);
      p.path('paint',Array.from({length:9},(_,i)=>pillar(0,i/8)),.03);
      p.path('trim',Array.from({length:9},(_,i)=>pillar(1,i/8)),.012);
    }
    p.path('trim',Array.from({length:9},(_,i)=>side(.349,i/8)),.033);
    p.beam('trim',[s*.79,.322,.763],[s*.954,.386,.696],.029);
    ellipsoid(p,'paint',[s*.999,.398,.677],[.109,.061,.084],10,6);
    ellipsoid(p,'trim',[s*.999,.382,.648],[.108,.053,.068],10,6);
    ellipsoid(p,'glass',[s*.999,.39,.598],[.091,.043,.018],10,6);
    // Seat backs and head restraints show through the smoked glass.
    ellipsoid(p,'trim',[s*.384,.37,-.389],[.263,.231,.093],10,6);
    ellipsoid(p,'trim',[s*.384,.568,-.423],[.142,.106,.077],10,6);
    p.beam('trim',[s*.384,.37,-.389],[s*.384,.568,-.423],.031);
  }
  patch(p,'glass',14,8,(u,v)=>{
    const [x,y,z]=glass(-1,u,1);
    return [x,y+.035*Math.sin(Math.PI*v),lerp(z,glass(1,u,1)[2],v)];
  },true);
  p.box('trim',[1.4,.083,.291],[0,.312,.778]);
  p.box('trim',[1.52,.046,2.175],[0,.308,-.113]);
  const wheel=new THREE.TorusGeometry(.154,.015,6,22);wheel.rotateX(.48);wheel.translate(.383,.376,.391);p.add('trim',wheel);
  p.beam('trim',[.383,.376,.391],[.383,.311,.708],.041);
  for(const x of [-.634,.083])p.beam('trim',[x,.303,.977],[x+.52,.312,.97],.008);
  p.box('trim',[1.54,.048,.563],[0,.324,-1.195]);
  for(let i=1;i<=7;i++){
    p.path('trim',Array.from({length:9},(_,j)=>{
      const [x,y,z]=glass(-1,.064+.872*j/8,i/8);return [x,y+.002,z-.002] as P;
    }),.0018);
  }
  p.box('taillight',[.335,.017,.044],[0,.367,-1.48]);
}

function lighting(p:Parts){
  // The rear light guide, front running lights and grille bars share their
  // housings' curvature. The small offsets stack layers from gasket to lens.
  function band(s:number,finish:VehicleSurface,x0:number,x1:number,y0:number,y1:number,h:number,offset:number) {
    patch(p,finish,Math.max(1,Math.ceil(Math.abs(x1-x0)*24)),Math.ceil(h/.048),(u,v)=>face(s,lerp(x0,x1,u),lerp(y0,y1,u)+h*v,offset),s*(x1-x0)<0);
  }
  // A folded crease under the deck lid continues down to the bumper.
  band(-1,'trim',-.681,.681,-.105,-.105,.006,.006);
  for(const s of [-1,1]){
    p.path('trim',Array.from({length:9},(_,i)=>face(-1,s*.681,lerp(-.105,.064,i/8),.005)),.003);
    p.path('trim',Array.from({length:7},(_,i)=>face(-1,s*.588,lerp(.218,deck(-end),i/6),.005)),.003);
  }
  band(1,'trim',-.405,.405,-.116,-.116,.185,.008);
  for(let i=0;i<4;i++)band(1,'chrome',-.391,.391,-.091+i*.042,-.091+i*.042,.008,.013);
  band(1,'trim',-.565,.565,-.385,-.385,.148,.011);
  band(-1,'trim',-.76,.76,-.403,-.403,.116,.009);
  for(const s of [-1,1]){
    const strip=(finish:VehicleSurface,x0:number,x1:number,y0:number,y1:number,h:number,offset:number)=>
      band(-1,finish,x0*s,x1*s,y0,y1,h,offset);
    strip('trim',.244,.841,.061,.085,.135,.008);
    strip('taillight',.258,.821,.156,.181,.026,.016);
    strip('taillight',.31,.803,.089,.118,.016,.017);
    strip('plate',.329,.456,.113,.12,.021,.016);
    strip('amber',.732,.805,.148,.15,.017,.019);
    for(let i=0;i<5;i++){
      const x=.491+.045*i;
      strip('taillight',x,x+.026,.111+i*.003,.113+i*.003,.034,.019);
    }
    strip('taillight',.571,.799,-.255,-.241,.018,.01);
    exhaust(p,s*.578,-.365,-2.117,.063);
    band(1,'trim',s*.414,s*.836,-.063,-.05,.138,.009);
    band(1,'headlight',s*.433,s*.803,.034,.052,.016,.015);
    band(1,'amber',s*.79,s*.823,-.028,-.023,.063,.017);
    for(const x of [.506,.664]){
      const lens=face(1,s*x,-.008,.017);
      ellipsoid(p,'chrome',lens,[.055,.046,.018],10,6);
      lens[2]+=.012;ellipsoid(p,'headlight',lens,[.038,.031,.016],10,6);
    }
    band(1,'trim',s*.608,s*.795,-.352,-.321,.14,.009);
    for(let i=0;i<3;i++)band(1,'chrome',s*.626,s*.757,-.327+i*.039,-.304+i*.039,.008,.016);
    // Two swept chrome bars form the Harbor emblem above the plate.
    p.path('chrome',[[s*.074,.177,-2.151],[s*.026,.151,-2.151],[0,.175,-2.151]],.009);
  }
  for(const [s,center] of [[1,harborPlates.front],[-1,harborPlates.rear]] as const){
    p.box('trim',[.334,.178,.026],[0,center[1],center[2]-s*.015]);
  }
}

export function createHarborGeometry(){
  const parts=geometryParts();body(parts);cabin(parts);lighting(parts);
  return parts.finish();
}
