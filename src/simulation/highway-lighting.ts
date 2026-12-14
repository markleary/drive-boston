import type {CityData,Road} from '../types';
import {inOpenSkyClearance,tunnelPointAt,tunnelStations} from './tunnels.ts';
import {isTunnelPassageFar} from './tunnel-passages.ts';
import {clearRoadside,laneHeightAt,POST_LEVEL,roadsidePoint} from './highway-signs.ts';
import {roadCells,type RoadCells} from './road-cells.ts';
import {deckUndersideAt} from './road-surfaces.ts';
import {isMetroCity} from './city-tiles.ts';

/** Metres between lighting masts along each carriageway. */
export const MAST_SPACING=40;
/** Height of the luminaire over the roadway and how far its arm reaches in from the mast. */
export const MAST_HEIGHT=10.5,MAST_ARM=2.6;
/** A lighting mast at the right edge of a carriageway: its foot, the road surface there and the heading of traffic. */
export interface HighwayMast {x:number;y:number;z:number;yaw:number}
/** A mast's foot stands this far beyond the carriageway's pavement. */
export const MAST_OUT=.55;
/** How far the middle of the luminaire's head hangs under the mast's nominal height. */
const HEAD_DROP=.43;
/** The luminaire of a mast: the middle of its head, at the end of the arm over the lanes. */
export function mastHead(mast:HighwayMast){return {x:mast.x+Math.cos(mast.yaw)*MAST_ARM,y:mast.y+MAST_HEIGHT-HEAD_DROP,z:mast.z-Math.sin(mast.yaw)*MAST_ARM};}

/** What a pooled night light takes from the lamp it stands in for (world.ts moves a few point lights to the lamps nearest
 * the player): how high it hangs over the lamp's position on the ground, its intensity and its reach. */
export interface LampLight {rise:number;intensity:number;distance:number}
/** A street lamp's light, inside the globe on its 5.7 m pole. */
export const STREET_LIGHT:LampLight={rise:5.6,intensity:70,distance:21};
/** A highway luminaire's light: in the middle of the head (`mastHead`), as a street lamp's is in its globe, so the fixture
 * glows by its own material and is not lit by the light it holds. It hangs 4.5 m higher than a street lamp's, so it is
 * stronger and reaches farther: the road right under it is lit about 0.6 times as brightly as under a street lamp, in a wider pool. */
export const MAST_LIGHT:LampLight={rise:MAST_HEIGHT-HEAD_DROP,intensity:135,distance:30};

const motorway=(road:Road)=>road.kind==='motorway'||road.kind==='motorway_link';
// Three crossing ramps in the Zakim survey shell have no road records. Measured along the Leverett
// shoulders on tile 0_-3, the low slabs span stations 825–874.5 m northbound and 556.5–600.5 m
// southbound. Keep the fixtures a metre clear even when the survey tile hasn't streamed in.
const leverettCrossings=new Map<string,[number,number]>([
  ['leverett-connector-north',[824,876]],['leverett-connector-south',[555,602]],
]);

/** A centred row along each highway deck and open cut, including ramps. Even a short link gets a light at
 * its midpoint. The Tobin and the surveyed Zakim have their own lighting, and tunnels their own fixtures. */
export function highwayMasts(road:Road,overhead?:(x:number,z:number,above:number)=>number,blocked?:(x:number,z:number,y:number)=>boolean):HighwayMast[]{
  if(!motorway(road)||!road.elevations||road.points.length<2||road.surveyDeck||road.bridge?.id==='tobin')return[];
  const total=tunnelStations(road).at(-1)!,crossing=leverettCrossings.get(road.id),out:HighwayMast[]=[];
  const count=Math.max(1,Math.round(total/MAST_SPACING)),start=(total-(count-1)*MAST_SPACING)/2;
  for(let s=start;s<total;s+=MAST_SPACING){
    if(crossing&&s>=crossing[0]&&s<=crossing[1])continue;
    // Leave half a spacing at both ends of every roof, even a short roof between two stations.
    if(road.tunnel&&(!road.tunnel.covered||road.tunnel.covered.some(([a,b])=>s>=a-MAST_SPACING/2&&s<=b+MAST_SPACING/2)))continue;
    const p=tunnelPointAt(road,s),place=blocked?clearRoadside({...p,edge:p.width/2},MAST_OUT,(x,z)=>blocked(x,z,p.y)):{post:p.width/2+MAST_OUT};
    if(!place)continue;
    const mast={...roadsidePoint(p,place.post),y:p.y,yaw:p.yaw};
    // The pole can meet a footbridge ramp all the way down to its landing. Over the lanes
    // look above the mast's own road for a second deck in the way of its arm.
    const head=mastHead(mast),limit=p.y+MAST_HEIGHT+.5;
    if(overhead&&(overhead(mast.x,mast.z,p.y-.3)<limit||overhead(head.x,head.z,p.y+2.5)<limit))continue;
    out.push(mast);
  }
  return out;
}

/** A pole must clear the whole stack of roads beside a cut or under a viaduct. The survey traces are
 * absent from the street index but carry the upper deck over the southbound Charlestown lanes. */
export function createHighwayMastPlanner(city:CityData,roadsNear:RoadCells['near']){
  const surveyNear=roadCells(city.surveyRoads??[]).near;
  const bounds=(x:number,z:number)=>({minX:x-30,maxX:x+30,minZ:z-30,maxZ:z+30});
  const overhead=(x:number,z:number,above:number)=>{
    let underside=deckUndersideAt(city,x,z,above);
    for(const road of surveyNear(bounds(x,z))){
      // The surveyed shoulder and parapet extend up to 2.21 m beyond the traffic trace at the lower deck.
      const height=laneHeightAt(city,road,x,z,2.6);
      if(height!==undefined&&height>above)underside=Math.min(underside,height-(road.bridge?.thickness??.75));
    }
    return underside;
  };
  const blocked=(x:number,z:number,y:number)=>{
    const box=bounds(x,z);
    for(const road of roadsNear(box).concat(surveyNear(box))){
      const height=laneHeightAt(city,road,x,z);
      if(height!==undefined&&height>=y-POST_LEVEL&&height<=y+MAST_HEIGHT+POST_LEVEL)return true;
    }
    return false;
  };
  const canStand=(m:HighwayMast)=>{
    // The all-city hulls are available even when the buildings above a cut
    // (notably at South Station) haven't streamed in yet.
    if(isMetroCity(city)&&[m,mastHead(m)].some(p=>{
      const b=city.index.at(p.x,p.z);
      if(!b||b.base>=m.y+MAST_HEIGHT||b.base+b.height<=p.y-.3)return false;
      // Only the two passage buildings at the Zakim portal have the open
      // ramp removed through their full height in the rendered shell.
      return !(isTunnelPassageFar(`${b.tx}_${b.tz}`,b)&&inOpenSkyClearance(city,p.x,p.z));
    }))return false;
    // A mast shifted out past an adjoining ramp still needs pavement at its mounting bracket.
    const {x,z}=roadsidePoint(m,-1);
    return roadsNear(bounds(x,z)).some(r=>{
      const height=laneHeightAt(city,r,x,z,0);
      return height!==undefined&&Math.abs(height-m.y)<.2;
    });
  };
  const cache=new WeakMap<Road,HighwayMast[]>();
  function candidates(road:Road){
    if(!motorway(road))return [];
    let list=cache.get(road);
    if(!list)cache.set(road,list=highwayMasts(road,overhead,blocked).filter(canStand));
    return list;
  }
  // Where two roads share a shoulder, keep just one row. Mainline first, then stable ramp id,
  // so the same poles stand whichever tile is streamed first.
  return (road:Road)=>road.kind!=='motorway_link'?candidates(road):candidates(road).filter(m=>{
    return !roadsNear(bounds(m.x,m.z)).some(r=>
      (r.kind==='motorway'||(r.kind==='motorway_link'&&r.id<road.id))&&
      candidates(r).some(p=>Math.abs(p.y-m.y)<3&&Math.hypot(p.x-m.x,p.z-m.z)<MAST_SPACING/4));
  });
}
