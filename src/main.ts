import {DEFAULT_CAR, type PlayerCarId} from './simulation/player-cars';
import '@fontsource/bebas-neue/latin-400.css';import '@fontsource/barlow/latin-400.css';import '@fontsource/barlow/latin-700.css';import '@fontsource/jetbrains-mono/latin-400.css';
import './style.css';
import * as THREE from 'three';
import { Ray } from '@dimforge/rapier3d-compat';
import { DrivingPhysics } from './physics/vehicle';
import { createCar } from './render/car';
import { createCockpit } from './render/cockpit';
import { createBike } from './render/bike';
import { createHelicopter } from './render/helicopter';
import { createHelicopterFlight, type FlightInput } from './simulation/helicopter';
import { createWalker, type WalkInput } from './simulation/walker';
import { createPlayerModel } from './render/player-model';
import { sampleElevation, terrainRange } from './simulation/terrain';
import { prepareRoadTerrain, type RoadGradingStats } from './simulation/road-grading.ts';
import { buildingAt, isMetroCity, resolveCity } from './simulation/city-tiles.ts';
import { drawnStreets } from './simulation/drawn-streets.ts';
import { addMetroLandmarkDetails } from './render/metro-landmarks';
import { sampleDriveSurface, sampleVehicleSurface } from './simulation/road-surfaces';
import { tunnelAt } from './simulation/tunnels';
import { createWorld } from './render/world';
import { addLandmarkDetails } from './render/landmarks';
import { addStreetscape } from './render/streetscape';
import { createGraphics, type QualityMode } from './render/graphics';
import { releaseSceneContext } from './render/context-resources';
import { createContextGate } from './render/context-gate';
import {applyChaseViewOffset,boomCeiling,groundChaseFraming,portraitChaseInset,vehicleScreenBounds} from './render/chase-framing';
import { sceneAttributeBytes } from './render/scene-memory';
import { createSessionJournal } from './simulation/session-journal';
import { addFacadeDetails } from './render/facade-details';
import { addParkDetails } from './render/park-details';
import { addCityParkDetails } from './render/city-parks';
import { addCityLandmarkDetails } from './render/city-landmarks';
import { addTheEmbrace } from './render/the-embrace';
import { addPrudentialCrown } from './render/prudential';
import { addTdGardenDetails } from './render/td-garden';
import { setMelroseNight } from './render/melrose-landmarks';
import { setSiteNight } from './render/site-kit';
import { setMuseumNight } from './render/museum-of-science';
import { addNeighborhoodDetails } from './render/neighborhood-architecture';
import { updateFoliage } from './render/foliage';
import { createGroundCover } from './render/ground-cover';
import {createTireTracks} from './render/tire-tracks';
import {createTireSurfaceSampler} from './simulation/tire-tracks';
import { addRooftopDetails } from './render/rooftops';
import { createStreetLife } from './render/street-life';
import { createParkingLots } from './render/parking-lots';
import { createInterface } from './ui/interface';
import { createGamepadReader, padDriveInput,padWalkInput, padFlightInput } from './ui/gamepad';
import { closestRoad } from './simulation/roads';
import { routeGraph } from './simulation/navigation';
import { createTraffic } from './simulation/traffic';
import { DEFAULT_PEDESTRIAN_DENSITY, DEFAULT_TRAFFIC_DENSITY, PEDESTRIAN_DENSITY, TRAFFIC_DENSITY, type DensityLevel } from './simulation/npc-density';
import {createConstruction} from './simulation/construction';
import {planConstructionZones} from './simulation/construction-zones';
import {prepareNPCVehicles} from './render/npc-vehicles';
import { createTransit, type TransitData } from './simulation/transit';
import { createRailTracks, loadRailData } from './render/rail-tracks';
import { loadAirfieldData } from './render/logan-airfield';
import { meshBuildingIds, usesExactBuildingCollision } from './simulation/building-collisions';
import { reserveTransitCorridors } from './simulation/transit-corridors';
import { DriveAudio, type ImpactKind } from './simulation/audio';
import type { Impact } from './physics/vehicle';
import type { CameraMode, CityData, DriveInput, LightingMode, TravelMode } from './types';

async function boot(){
  const mobile=matchMedia('(pointer: coarse)').matches;
  const response=await fetch(`${import.meta.env.BASE_URL}data/city.json`);if(!response.ok)throw new Error('The neighborhood data could not be loaded. Please reload.');
  const read=async(name:string)=>{const r=await fetch(`${import.meta.env.BASE_URL}data/${name}`);if(!r.ok)throw new Error(`City data file ${name} could not be loaded. Please reload.`);return r.arrayBuffer();};
  const city:CityData=await resolveCity(await response.json(),read,mobile);
  const metro=isMetroCity(city);
  let cameraMode:CameraMode='chase',lighting:LightingMode='golden';
  let travelMode:TravelMode='drive';
  let carId:PlayerCarId=DEFAULT_CAR,playerCar:ReturnType<typeof createCar>|undefined;
  let cockpit:ReturnType<typeof createCockpit>|undefined;
  function releaseCockpit(){cockpit?.dispose();cockpit=undefined;}
  let flight:ReturnType<typeof createHelicopterFlight>|undefined;let walker:ReturnType<typeof createWalker>|undefined;
  /** Whoever the world follows: the aircraft, the player on foot, or the vehicle. */
  const observerState=()=>travelMode==='helicopter'?flight?.state:travelMode==='walk'?walker?.state:physics?.getState();
  let quality:QualityMode=mobile?'balanced':'high';
  let graphics:ReturnType<typeof createGraphics>|undefined;
  let physics:DrivingPhysics|undefined;let world:Awaited<ReturnType<typeof createWorld>>|undefined;let traffic:ReturnType<typeof createTraffic>|undefined;
  let transit:ReturnType<typeof createTransit>|undefined;
  let prudential:ReturnType<typeof addPrudentialCrown>|undefined;let metroLandmarks:ReturnType<typeof addMetroLandmarkDetails>|undefined;let tdGarden:ReturnType<typeof addTdGardenDetails>;
  let populateNeighborhood=()=>{};let setParkedNight=(_night:boolean)=>{};
  // Ambient population settings; the interface hands over the stored ones while it is created, before the fleet exists.
  let trafficDensity:DensityLevel=DEFAULT_TRAFFIC_DENSITY,pedestrianDensity:DensityLevel=DEFAULT_PEDESTRIAN_DENSITY,setWalkerDensity=(_factor:number)=>{};
  // A resized pool rebuilds its instanced meshes: the renderer's scans of the scene look again (a half step never meets the tile streamer's whole ones).
  const resized=()=>{const version=scene.userData.version;scene.userData.version=(typeof version==='number'?version:0)+.5;populateNeighborhood();};
  const keys=new Set<string>(),audio=new DriveAudio(mobile);let cameraSnap=true,lookOffset=0,orbitPitch=.3,zoom=1;
  // One poll per frame: the interface takes menu presses first, then driving, flight and camera read the same frame.
  const gamepad=createGamepadReader();let pad=gamepad.idle(),padLook=0,padLookBack=false;
  const readGamepads=()=>{try{return navigator.getGamepads?.()??null;}catch{return null;}};
  let cancelCameraDrag=()=>{};
  const journal=createSessionJournal((()=>{try{return localStorage;}catch{try{return sessionStorage;}catch{return undefined;}}})());
  let captureSession=()=>{};
  const camera=new THREE.PerspectiveCamera(55,innerWidth/innerHeight,.15,2200);
  const scene=new THREE.Scene();
  // Every render of the scene would walk it to refresh world matrices: the view, the
  // ambient-occlusion normals and each reflection probe face. The frame does it once instead.
  scene.matrixWorldAutoUpdate=false;
  // Streamed tiles around a destination must exist before the car lands there;
  // the simulation keeps running at the old place meanwhile.
  let teleport=0;
  const travelTo=async(x:number,z:number,place:()=>void)=>{
    const ticket=++teleport;
    if(world?.streamer){ui.toast('Loading the neighborhood');await world.streamer.ensureAround(x,z);if(ticket!==teleport)return;}
    place();populateNeighborhood();cameraSnap=true;lookOffset=0;
  };
  const ui=createInterface(city,{
    onReset(){if(!physics)return;++teleport;// a reset cancels any destination still streaming in
    if(travelMode==='helicopter'){flight?.reset();populateNeighborhood();cameraSnap=true;lookOffset=0;}else if(travelMode==='walk'){walker?.resetToSidewalk();populateNeighborhood();cameraSnap=true;lookOffset=0;}else{const result=physics.resetToRoad();cameraSnap=true;lookOffset=0;return result;}},
    onCar(id){
      if(id===carId)return;releaseCockpit();carId=id;physics?.setCar(id);audio.setCar(id);
      if(playerCar){scene.remove(playerCar.group);playerCar.dispose();playerCar=createCar(id);scene.add(playerCar.group);}
      keys.clear();cameraSnap=true;
    },
    onCamera(mode){if(mode!=='cockpit')releaseCockpit();cancelCameraDrag();cameraMode=mode;cameraSnap=true;lookOffset=0;},
    onTravelMode(mode){
      if(!flight||!physics||!walker||mode===travelMode)return;
      const from=travelMode,afoot=walker.state;
      if(mode==='helicopter'){const at=from==='walk'?afoot:physics.getState();flight.reset({x:at.x,y:Math.max(20,at.y+18),z:at.z},at.yaw);}
      // Stepping out leaves the vehicle where it stands; from the air the walker lands on the sidewalk below.
      else if(mode==='walk'){if(from==='helicopter'){if(!walker.resetToSidewalk(flight.state.x,flight.state.z))walker.placeBeside(physics.getState());}else walker.placeBeside(physics.getState());}
      else{
        physics.setVehicleType(mode==='bike'?'ultrabee':'car');
        // Having walked away from it, the vehicle is brought to the nearest street instead of the walk back.
        if(from==='walk'){const car=physics.getState();if(Math.hypot(car.x-afoot.x,car.z-afoot.z)>12||Math.abs(car.y-afoot.y)>4)physics.resetNear(afoot);}
      }
      releaseCockpit();travelMode=mode;if(from==='walk'||mode==='walk')populateNeighborhood();keys.clear();cancelCameraDrag();audio.setMode(mode);cameraMode='chase';ui.setCamera(cameraMode);cameraSnap=true;lookOffset=0;orbitPitch=.3;zoom=1;
    },
    onLighting(mode){lighting=mode;world?.setLighting(mode);traffic?.setNight(mode==='night');setParkedNight(mode==='night');transit?.setNight(mode==='night');prudential?.setNight(mode==='night');metroLandmarks?.setNight(mode==='night');tdGarden?.setNight(mode==='night');setMelroseNight(mode==='night');setSiteNight(mode==='night');setMuseumNight(mode==='night');},
    onPause(){keys.clear();cancelCameraDrag();},
    onStart(){audio.start();journal.start();captureSession();},
    onSound(enabled){audio.enabled=enabled;},
    onQuality(mode){quality=mode;graphics?.setQuality(mode);world?.setQuality(mode==='high');},
    onTrafficDensity(level){if(level===trafficDensity)return;trafficDensity=level;if(traffic){traffic.setDensity(TRAFFIC_DENSITY[level]);resized();}},
    onPedestrianDensity(level){if(level===pedestrianDensity)return;pedestrianDensity=level;setWalkerDensity(PEDESTRIAN_DENSITY[level]);resized();},
    onDestination(id){
      const landmark=city.landmarks.find(l=>l.id===id);if(!landmark||!physics)return;
      if(travelMode!=='helicopter'&&landmark.driveStart){const start=landmark.driveStart;void travelTo(start.x,start.z,()=>{physics!.reset(start.x,start.z,start.yaw,start.roadId);if(travelMode==='walk')walker!.placeBeside(physics!.getState());});return;}
      const arrival:Record<string,[number,number]>={library:[-195,57],trinity:[-155,52]};
      const destination=arrival[id]??landmark.position;
      const road=closestRoad(city,...destination,true,{height:sampleElevation(city,...destination),accept:p=>!p.road.tunnel});
      const rightX=-Math.cos(road.yaw),rightZ=Math.sin(road.yaw);
      let x=road.x+rightX*1.7,z=road.z+rightZ*1.7;
      if(buildingAt(city,x,z)){x=road.x;z=road.z;}
      if(travelMode==='helicopter'){flight?.reset({x,y:sampleElevation(city,x,z)+Math.max(45,flight.state.y-sampleElevation(city,flight.state.x,flight.state.z)),z},road.yaw);populateNeighborhood();cameraSnap=true;lookOffset=0;}
      else void travelTo(x,z,()=>{physics!.reset(x,z,road.yaw,road.road.elevations?road.road.id:undefined);if(travelMode==='walk')walker!.placeBeside(physics!.getState());});
    },
  });
  ui.setPreviousSessionReport(journal.previousReport);
  ui.setQuality(quality);
  ui.setLoading('Preparing the streets',.06);
  // Paint the welcome screen before the one-time roadbed preparation. Complete
  // grading before either world rendering or physics caches the ground mesh.
  await new Promise<void>(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
  // Metro builds ship the roadbed already graded (scripts/grade-terrain.mjs).
  const roadGrading:RoadGradingStats&{offline?:boolean}=city.elevation?.graded?{roads:0,changedVertices:0,maxCut:0,maxFill:0,elapsedMs:0,...(city.elevation.grading as Partial<RoadGradingStats>),offline:true}:prepareRoadTerrain(city);
  ui.setLoading('Preparing the neighborhood',.12);
  // Desktop antialiasing comes from its HDR target; mobile renders directly without MSAA.
  const renderer=new THREE.WebGLRenderer({antialias:false,powerPreference:mobile?'default':'high-performance'});
  renderer.setPixelRatio(mobile?1:Math.min(devicePixelRatio,1.65));renderer.setSize(innerWidth,innerHeight);renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.outputColorSpace=THREE.SRGBColorSpace;
  renderer.info.autoReset=false;
  const container=document.querySelector('#scene')!;container.appendChild(renderer.domElement);renderer.domElement.setAttribute('aria-label','3D driving view');
  let contextLost=false,contextLosses=0,initialGraphicsReady=false,environmentDirty=false,graphicsBuilds=0;
  let startupTarget:THREE.WebGLRenderTarget|undefined,tileRebuild=Promise.resolve(),tileRebuilds=0;
  const contextGate=createContextGate(()=>renderer.getContext().isContextLost());
  const ensureGraphics=()=>{
    if(environmentDirty&&world){world.setLighting(lighting);environmentDirty=false;}
    if(!graphics){graphics=createGraphics(renderer,scene,camera,quality,mobile);graphicsBuilds++;}
  };
  renderer.domElement.addEventListener('webglcontextlost',event=>{
    event.preventDefault();contextLost=true;contextLosses++;keys.clear();audio.update(0,0,true);
    contextGate.lose();
    const state=observerState();
    ui.setGraphicsInterrupted([
      'Drive Boston graphics interruption',`Captured: ${new Date().toISOString()}`,
      `Page: ${location.href}`,`Bundle: ${Array.from(document.scripts).find(script=>script.type==='module')?.src??'unknown'}`,
      `Page age: ${Math.round(performance.now()/1000)} seconds`,
      `Browser: ${navigator.userAgent}`,`Context losses this page: ${contextLosses}`,
      `Vehicle: ${travelMode} / view: ${cameraMode} / lighting: ${lighting}`,
      `Position: ${state?JSON.stringify({x:state.x,y:state.y,z:state.z,yaw:state.yaw}):'initializing'}`,
      `Resources at loss: ${renderer.info.memory.geometries} geometries / ${renderer.info.memory.textures} textures`,
      `Detailed tiles: ${JSON.stringify(world?.streamer?.stats().keys??[])}`,
      `Physics colliders: ${physics?.world.colliders.len()??0}`,
      `Mobile: ${mobile} / pixel ratio: ${renderer.getPixelRatio()}`,
      'A graphics context loss does not identify its underlying cause.',
    ].join('\n'));
    captureSession();startupTarget?.dispose();startupTarget=undefined;
    graphics?.dispose();graphics=undefined;world?.releaseGraphicsTargets();releaseCockpit();releaseSceneContext(scene);environmentDirty=true;
  });
  // Three.js restores its WebGL state first; retain the existing scene, physics
  // and vehicle instead of booting a second world or resetting to the title.
  renderer.domElement.addEventListener('webglcontextrestored',()=>{
    // Render-target contents cannot be re-uploaded from a source image. Rebuild
    // the sky environment and mark the desktop reflection probe dirty too.
    contextLost=false;cameraSnap=true;
    const resume=()=>{
      // Startup owns its first graphics instance and warm-up. Restoring during
      // tile downloads must not create a composer that startup then overwrites.
      if(initialGraphicsReady){ensureGraphics();ui.setGraphicsRestored();}
      contextGate.restore();
    };
    // Phones free streamed tiles' vertex arrays after upload, so the new
    // context has nothing to re-upload them from: rebuild those tiles in place
    // first. The frame loop stays idle until then because graphics is unset.
    const streamer=world?.streamer;
    if(!streamer?.needsRebuildAfterRestore){resume();return;}
    const ticket=++tileRebuilds,at=observerState()!;
    tileRebuild=tileRebuild.then(()=>streamer.rebuild(at.x,at.z)).catch(error=>console.error('Tile rebuild after context restore failed',error)).then(()=>{if(ticket===tileRebuilds&&!contextLost)resume();});
  });
  try{
    // Screen storage before streaming. Exact hulls are only candidates; check
    // their actual colliders after loading before accepting a saved arrival.
    const saved=(()=>{
      try{
        const saved=JSON.parse(localStorage.getItem('backbay-drive-v1')??'null');
        if(!saved||![saved.x,saved.z,saved.yaw].every(Number.isFinite))return;
        const occupant=buildingAt(city,saved.x,saved.z);
        const tunnel=typeof saved.roadId==='string'&&!!sampleDriveSurface(city,saved.x,saved.z,undefined,saved.roadId).road?.tunnel;
        // A survey trace (the Zakim deck) runs over the hulls beneath it, as a tunnel runs under them.
        const survey=typeof saved.roadId==='string'&&!!city.surveyRoads?.some(r=>r.id===saved.roadId);
        const blocked=!tunnel&&!survey&&occupant&&('id' in occupant?!usesExactBuildingCollision(occupant):!occupant.exactMesh);
        const footbridge=typeof saved.roadId==='string'&&saved.roadId.startsWith('footbridge:');
        if(saved.x>city.bounds.minX+10&&saved.x<city.bounds.maxX-10&&saved.z>city.bounds.minZ+10&&saved.z<city.bounds.maxZ-10&&(tunnel||survey||footbridge||closestRoad(city,saved.x,saved.z).distance<10)&&!blocked)
          return {x:saved.x as number,z:saved.z as number,yaw:saved.yaw as number,roadId:typeof saved.roadId==='string'?saved.roadId:undefined};
      }catch{/* Storage is optional. */}
    })();
    // Optional: a package without rail.json simply has no railway track.
    const railRequest=loadRailData(`${import.meta.env.BASE_URL}data/rail.json`);
    // Optional as well: without airfield.json Logan's airfield is the bare ground of the survey.
    const airfieldRequest=loadAirfieldData(`${import.meta.env.BASE_URL}data/airfield.json`);
    const transitResponse=await fetch(`${import.meta.env.BASE_URL}data/transit.json`);if(!transitResponse.ok)throw new Error('Transit data could not be loaded. Please reload.');
    const transitData:TransitData=await transitResponse.json();reserveTransitCorridors(city,transitData.routes);
    const fleetResponse=await fetch(`${import.meta.env.BASE_URL}models/traffic-fleet.glb`);if(!fleetResponse.ok)throw new Error('The traffic models could not be loaded. Please reload.');await prepareNPCVehicles(await fleetResponse.arrayBuffer());
    city.airfield=await airfieldRequest;
    await contextGate.wait();
    if(metro){physics=await DrivingPhysics.create(city,{meshBuildingIds,streaming:true,streamTunnels:mobile});await contextGate.wait();world=await createWorld(renderer,scene,city,{physics,read,mobile,waitForContext:contextGate.wait,warm:mesh=>graphics?.warm(mesh)??(()=>true),upload:mobile?undefined:function*(meshes,pace){if(graphics?.upload)yield* graphics.upload(meshes,pace);}});}
    else{const results=await Promise.all([DrivingPhysics.create(city,{meshBuildingIds}),createWorld(renderer,scene,city,{mobile,waitForContext:contextGate.wait})]);physics=results[0];world=results[1];}
    const streamer=world.streamer;
    const tireTracks=createTireTracks(scene,city,createTireSurfaceSampler(city,()=>Array.from(streamer?.loaded.values()??[],entry=>entry.tile)));
    if(streamer){const arrival=mobile&&saved?saved:city.spawn;ui.setLoading('Streaming the neighborhood',.4);await streamer.ensureAround(arrival.x,arrival.z);}
    await contextGate.wait();
    for(const mesh of world.buildingCollisions)physics.addStaticMesh(mesh.vertices,mesh.indices);
    physics.setCar(carId);
    const embrace=addTheEmbrace(scene,city);physics.addStaticMesh(embrace.collision.vertices,embrace.collision.indices);
    metroLandmarks=metro?addMetroLandmarkDetails(scene,city):undefined;for(const mesh of metroLandmarks?.collisions??[])physics.addStaticMesh(mesh.vertices,mesh.indices);
    tdGarden=addTdGardenDetails(scene,city,mobile);tdGarden?.setNight((lighting as LightingMode)==='night');setMelroseNight((lighting as LightingMode)==='night');setSiteNight((lighting as LightingMode)==='night');setMuseumNight((lighting as LightingMode)==='night');for(const mesh of tdGarden?.collisions??[])physics.addStaticMesh(mesh.vertices,mesh.indices);
    let restored=false;
    if(saved){
      let loaded=true;
      if(streamer){
        loaded=await streamer.ensureAround(saved.x,saved.z);
        if(isMetroCity(city)){
          // A large source building can reach into the arrival tile from a
          // distant owner tile. Load every hull touching the chassis envelope.
          const size=city.tiles.size,owners=new Map<string,{tx:number;tz:number}>();
          for(const hull of city.index.query(saved.x-3,saved.x+3,saved.z-3,saved.z+3))owners.set(`${hull.tx}_${hull.tz}`,hull);
          const tx=Math.floor(saved.x/size),tz=Math.floor(saved.z/size);owners.set(`${tx}_${tz}`,{tx,tz});
          for(const [key,owner]of owners){
            if(!streamer.loaded.has(key))loaded=await streamer.ensureAround((owner.tx+.5)*size,(owner.tz+.5)*size,0)&&loaded;
            if(!streamer.loaded.has(key))loaded=false;
          }
          // Retain the player's neighborhood as the streaming focus after
          // fetching distant source owners, including its road/deck owners.
          loaded=await streamer.ensureAround(saved.x,saved.z)&&loaded;
        }
      }
      // Footbridges are outside the road graph. Accept their saved layer only
      // after its streamed physical deck registered a matching support here.
      const bridgeValid=!saved.roadId?.startsWith('footbridge:')||sampleDriveSurface(city,saved.x,saved.z,undefined,saved.roadId).road?.id===saved.roadId;
      if(loaded&&bridgeValid&&physics.canResetAt(saved.x,saved.z,saved.yaw,saved.roadId)){physics.reset(saved.x,saved.z,saved.yaw,saved.roadId);restored=true;}
    }
    if(!restored){
      if(streamer&&!await streamer.ensureAround(city.spawn.x,city.spawn.z))throw new Error('The starting neighborhood could not be loaded. Please reload.');
      physics.reset(city.spawn.x,city.spawn.z,city.spawn.yaw);
    }
    // Populate Rapier's query structures before aircraft spawn/clearance checks.
    physics.world.step();
    // Desktop prewarms the metro GPS graph. Phones build it when a destination is selected.
    if(!mobile)routeGraph(city);
    ui.setLoading('Opening the streets',.82);addLandmarkDetails(scene,city);const cityLandmarks=addCityLandmarkDetails(scene,city,(vertices,indices,boundary)=>physics!.addPlayingField(vertices,indices,boundary));prudential=addPrudentialCrown(scene,city);
    // Streamed tiles carry their own storefronts, facade depth, porches, parks and rooftops.
    const streetscape=metro?undefined:addStreetscape(scene,city);const facadeDetails=metro?undefined:addFacadeDetails(scene,city);const neighborhoodDetails=metro?undefined:addNeighborhoodDetails(scene,city);const park=addParkDetails(scene,city);const cityParks=metro?undefined:addCityParkDetails(scene,city,{mobile,detailed:()=>quality==='high',onShore:(vertices,indices)=>physics!.addStaticMesh(vertices,indices),onSolids:boxes=>{physics!.addParapets(boxes);}});const groundCover=createGroundCover(scene,city,world.streamer);const rooftops=metro?undefined:addRooftopDetails(scene,city);
    const constructionZones=planConstructionZones(city,{seed:crypto.getRandomValues(new Uint32Array(1))[0],transitRoutes:transitData.routes});
    const construction=createConstruction(scene,city,physics,constructionZones,{hasGround:(x,z)=>!streamer||streamer.loaded.has(`${Math.floor(x/city.tiles!.size)}_${Math.floor(z/city.tiles!.size)}`)});
    construction.update(physics.getState());
    physics.setCar(carId);playerCar=createCar(carId);scene.add(playerCar.group);const bike=createBike();scene.add(bike.group);bike.group.visible=false;
    traffic=createTraffic(scene,city,physics,constructionZones,{deckDrawn:streamer?.deckDrawn,mobile,headlights:world.roadHeadlights,density:TRAFFIC_DENSITY[trafficDensity]});
    transit=createTransit(scene,city,physics,transitData,mobile);
    const railData=await railRequest,rail=railData?createRailTracks(scene,city,physics,railData,{mobile}):undefined;
    flight=createHelicopterFlight(city,physics);const helicopter=createHelicopter();scene.add(helicopter.group);helicopter.group.visible=false;
    walker=createWalker(city,physics);const player=createPlayerModel(scene);player.group.visible=false;
    const streetLife=createStreetLife(scene,city,physics,constructionZones,{camera,poseHidden:!mobile,tiles:world.streamer,mobile,density:PEDESTRIAN_DENSITY[pedestrianDensity]});
    setWalkerDensity=factor=>streetLife.setDensity(factor);
    // cars standing in the surface lots near the player (the stalls of the resident tiles); their lamps follow the lighting with the kerbside cars'
    const parkingLots=createParkingLots(scene,city,physics,{tiles:world.streamer,mobile});
    setParkedNight=night=>{streetLife.setNight(night);parkingLots.setNight(night);};setParkedNight((lighting as LightingMode)==='night');
    // What the chassis was touching when it was knocked: a car outranks a bus,
    // which outranks a wall; only the bare ground counts as a landing.
    const classifyImpact=(impact:Impact):ImpactKind=>{
      let kind:ImpactKind='ground';
      for(const handle of impact.colliders){
        if(traffic!.colliders.has(handle)||streetLife.parkedColliders.has(handle)||parkingLots.colliders.has(handle))return 'vehicle';
        if(transit!.colliders.has(handle)||construction.equipmentColliders.has(handle))kind='heavy';else if(kind==='ground'&&!physics!.terrainColliders.has(handle))kind='static';
      }
      return kind;
    };
    await contextGate.run(()=>{ensureGraphics();world!.setQuality(quality==='high');});
    populateNeighborhood=()=>{
      const player=physics!.getState(),observer=observerState()!;
      construction.update(observer,player);
      traffic!.populateAt(observer,player,transit!.obstacles());streetLife.populateAt(observer,player);
    };
    populateNeighborhood();
    const save=()=>{if(!physics)return;const s=physics.getState();try{localStorage.setItem('backbay-drive-v1',JSON.stringify({x:s.x,z:s.z,yaw:s.yaw,roadId:sampleVehicleSurface(city,s.x,s.z,s.y).road?.id}));}catch{/* Optional. */}};
    window.addEventListener('pagehide',()=>{save();captureSession();journal.close();});
    // A bfcache restoration resumes this document and its existing journal.
    // Persist the active state immediately, before a possible renderer exit.
    window.addEventListener('pageshow',event=>{if(event.persisted)captureSession();});
    window.addEventListener('keydown',event=>{
      if(event.target instanceof HTMLSelectElement)return;
      if(event.target instanceof HTMLInputElement||event.target instanceof HTMLTextAreaElement)return;
      if(['KeyW','KeyA','KeyS','KeyD','KeyQ','KeyE','ShiftLeft','ShiftRight','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space','KeyF','KeyX'].includes(event.code)){
        event.preventDefault();if(ui.isPaused())return;keys.add(event.code);if(event.code==='KeyF'&&!event.repeat&&travelMode==='drive')audio.horn();
      }
    });
    window.addEventListener('keyup',event=>keys.delete(event.code));window.addEventListener('blur',()=>{keys.clear();cancelCameraDrag();});
    document.addEventListener('visibilitychange',()=>{keys.clear();cancelCameraDrag();if(document.hidden)save();});
    let dragPointer:number|null=null,lastX=0,lastY=0;
    cancelCameraDrag=()=>{const pointer=dragPointer;dragPointer=null;if(pointer!==null&&renderer.domElement.hasPointerCapture(pointer))renderer.domElement.releasePointerCapture(pointer);};
    renderer.domElement.style.touchAction='none';
    renderer.domElement.addEventListener('pointerdown',event=>{
      if(ui.isPaused()||event.button!==0||dragPointer!==null)return;
      event.preventDefault();dragPointer=event.pointerId;lastX=event.clientX;lastY=event.clientY;renderer.domElement.setPointerCapture(event.pointerId);
    });
    renderer.domElement.addEventListener('pointermove',event=>{
      if(event.pointerId!==dragPointer||ui.isPaused())return;
      event.preventDefault();lookOffset-=(event.clientX-lastX)*.005;if(travelMode==='helicopter'||travelMode==='walk')orbitPitch=THREE.MathUtils.clamp(orbitPitch+(event.clientY-lastY)*.005,-.15,1.4);lastX=event.clientX;lastY=event.clientY;
    });
    for(const type of ['pointerup','pointercancel','lostpointercapture'])renderer.domElement.addEventListener(type,event=>{if((event as PointerEvent).pointerId===dragPointer)cancelCameraDrag();});
    renderer.domElement.addEventListener('wheel',event=>{if(!ui.isPaused()){event.preventDefault();zoom=THREE.MathUtils.clamp(zoom+event.deltaY*.001,.65,2);}}, {passive:false});
    function input():DriveInput{
      const touch=ui.getTouchInput();let throttle=(keys.has('KeyW')||keys.has('ArrowUp')?1:0)-(keys.has('KeyS')||keys.has('ArrowDown')?1:0)+touch.throttle;
      let steer=(keys.has('KeyA')||keys.has('ArrowLeft')?1:0)-(keys.has('KeyD')||keys.has('ArrowRight')?1:0)+touch.steer;
      let brake=touch.brake,handbrake=keys.has('Space')||touch.handbrake,wheelie=keys.has('KeyX')||!!touch.wheelie;
      const gamepadInput=padDriveInput(pad,pad.connected?physics!.getMotionState().speed:0);throttle+=gamepadInput.throttle;steer+=gamepadInput.steer;brake=Math.max(brake,gamepadInput.brake);handbrake||=gamepadInput.handbrake;wheelie||=!!gamepadInput.wheelie;
      return {throttle:THREE.MathUtils.clamp(throttle,-1,1),steer:THREE.MathUtils.clamp(steer,-1,1),brake,handbrake,wheelie};
    }
    function flightInput():FlightInput{
      const touch=ui.getFlightTouchInput();
      let forward=Number(keys.has('KeyW')||keys.has('ArrowUp'))-Number(keys.has('KeyS')||keys.has('ArrowDown'))+touch.forward;
      let strafe=Number(keys.has('KeyD')||keys.has('ArrowRight'))-Number(keys.has('KeyA')||keys.has('ArrowLeft'))+touch.strafe;
      let turn=Number(keys.has('KeyE'))-Number(keys.has('KeyQ'))+touch.yaw;
      let lift=Number(keys.has('Space'))-Number(keys.has('ShiftLeft')||keys.has('ShiftRight'))+touch.lift;
      const gamepadInput=padFlightInput(pad);forward+=gamepadInput.forward;strafe+=gamepadInput.strafe;turn+=gamepadInput.turn;lift+=gamepadInput.lift;
      const clamp=(n:number)=>THREE.MathUtils.clamp(n,-1,1);
      return{forward:clamp(forward),strafe:clamp(strafe),turn:clamp(turn),lift:clamp(lift)};
    }
    function walkInput():WalkInput{
      const touch=ui.getFlightTouchInput(),gamepadInput=padWalkInput(pad),clamp=(n:number)=>THREE.MathUtils.clamp(n,-1,1);
      return{forward:clamp(Number(keys.has('KeyW')||keys.has('ArrowUp'))-Number(keys.has('KeyS')||keys.has('ArrowDown'))+touch.forward+gamepadInput.forward),
        strafe:clamp(Number(keys.has('KeyD')||keys.has('ArrowRight'))-Number(keys.has('KeyA')||keys.has('ArrowLeft'))+touch.strafe+gamepadInput.strafe),
        turn:clamp(Number(keys.has('KeyE'))-Number(keys.has('KeyQ'))+touch.yaw+gamepadInput.turn),
        // The touch pad's lower-right pair is Run (held) and Jump on foot.
        run:keys.has('ShiftLeft')||keys.has('ShiftRight')||touch.lift<0||gamepadInput.run,jump:keys.has('Space')||touch.lift>0||gamepadInput.jump};
    }
    const target=new THREE.Vector3(),desired=new THREE.Vector3(),look=new THREE.Vector3(),cameraDirection=new THREE.Vector3();
    // A chase boom keeps under a tunnel roof lower than it reaches (Storrow Drive's): `vehicle` is the tunnel record the vehicle or the walker is in.
    const underRoof=(vehicle:ReturnType<typeof tunnelAt>)=>{const limit=boomCeiling(tunnelAt(city,desired.x,desired.z,target.y),vehicle);if(limit!==undefined)desired.y=Math.min(desired.y,limit);};
    const cameraRay=new Ray(target,cameraDirection);
    let warmNightPasses=false;
    let previous=performance.now(),accumulator=0,elapsed=0,saveTimer=0,frameCount=0,fpsTimer=0,fps=0,distance=0,frameMs=0,averageFrameMs=0;
    let lastSessionCapture=-Infinity;
    captureSession=()=>{
      lastSessionCapture=performance.now();const active=observerState()!;
      const heap=(performance as Performance&{memory?:{usedJSHeapSize:number}}).memory;
      const tiles=world!.streamer?.stats();
      journal.capture([
        'Drive Boston saved session snapshot',`Bundle: ${Array.from(document.scripts).find(s=>s.type==='module')?.src??'unknown'}`,
        `Browser: ${navigator.userAgent}`,`Session seconds: ${journal.startedAt?Math.round((Date.now()-journal.startedAt)/1000):0}`,
        `Simulation seconds: ${Math.round(elapsed)} / paused: ${ui.isPaused()} / hidden: ${document.hidden}`,
        `Vehicle: ${travelMode} / camera: ${cameraMode} / lighting: ${lighting}`,
        `Position: ${JSON.stringify({x:active.x,y:active.y,z:active.z,yaw:active.yaw})}`,
        `FPS: ${fps} / geometries: ${renderer.info.memory.geometries} / textures: ${renderer.info.memory.textures}`,
        `Resident scene attribute bytes: ${sceneAttributeBytes(scene)} (CPU arrays; not total process memory) / released after upload: ${tiles?.releasedBytes??0}`,
        `Detailed tiles: ${JSON.stringify(tiles?.keys??[])}`,
        `Resident tile groups: ${tiles?.residentGroups??0} / tracked tiles: ${tiles?.loaded??0} / building: ${tiles?.building??'none'}`,
        `Physics colliders: ${physics!.world.colliders.len()} / context losses: ${contextLosses}`,
        `Audio: ${JSON.stringify(audio.getStatus())}`,
        `JavaScript heap estimate: ${heap?.usedJSHeapSize??'unavailable'} (not total process memory)`,
      ].join('\n'));
    };
    const tick=(now:number,scheduleNext=true)=>{
      const raw=(now-previous)/1000;previous=now;const dt=Math.min(.05,Math.max(0,raw));
      if(!document.hidden){pad=gamepad.poll(now,readGamepads());ui.handleGamepad(pad);}
      const paused=ui.isPaused()||document.hidden;
      if(contextLost||!graphics){accumulator=0;if(scheduleNext)requestAnimationFrame(tick);return;}
      // Mobile background tabs should not rebuild foliage or draw frames. The
      // one-shot startup renders still run so opening a background tab can finish loading.
      if(document.hidden&&scheduleNext){accumulator=0;requestAnimationFrame(tick);return;}
      const flying=travelMode==='helicopter',walking=travelMode==='walk',away=flying||walking,afoot=walker!.state;
      if(!paused&&travelMode==='drive'&&pad.pressed.has('LS'))audio.horn();
      // The vehicle left behind stands on its brakes.
      const controls=paused||away?{throttle:0,brake:away?1:0,steer:0,handbrake:away}:input();
      const flightControls=paused||!flying?{forward:0,strafe:0,turn:0,lift:0}:flightInput();
      const walkControls=paused||!walking?{forward:0,strafe:0,turn:0,run:false,jump:false}:walkInput();
      // A dragged view turns the walker's own heading rather than orbiting a fixed one.
      if(walking&&lookOffset){afoot.viewYaw+=lookOffset;lookOffset=0;}
      if(!paused){accumulator+=dt;while(accumulator>=1/60){
        const before=physics!.getMotionState(),observer=flying?flight!.state:walking?afoot:before;
        // Traffic and buses treat the player on foot as something in the lane; one that still reaches them at speed knocks them down.
        const cars=traffic!.obstacles(),buses=transit!.obstacles();if(walking){const body=walker!.obstacle();cars.push(body);buses.push(body);}
        transit!.update(1/60,before,observer,cars);traffic!.update(1/60,before,observer,buses);
        if(walking){walker!.update(1/60,walkControls,cameraMode==='hood');const hit=walker!.strike([...traffic!.obstacles(),...transit!.obstacles()]);if(hit!==undefined)audio.impact('pedestrian',hit);}
        physics!.step(controls,1/60);elapsed+=1/60;tireTracks.update(away?[]:physics!.getTireContacts(controls),elapsed,physics!.poseRevision);accumulator-=1/60;
        if(walking)distance+=afoot.speed/60;else if(!flying)distance+=Math.abs(before.speed)/60;
      }}else accumulator=0;
      // Flight already substeps at <= 1/120 s and sweeps its full movement for
      // clearance. Advance it on the camera's clock: quantizing it to Rapier's
      // 60 Hz ticks makes a moving aircraft bob against the smoothed camera.
      if(flying&&!paused){flight!.update(dt,flightControls);distance+=flight!.state.speed*dt;}
      const carState=physics!.getState(),riding=carState.vehicle==='ultrabee',movingTruck=!riding&&carState.carId==='moving-truck';
      const interior=flying?undefined:walking?tunnelAt(city,afoot.x,afoot.z,afoot.y+1):tunnelAt(city,carState.x,carState.z,carState.y);
      world!.roadHeadlights.setPlayer(riding?null:carState,!walking&&!!interior?.covered);
      // First person on foot sees through the walker's eyes, except while lying knocked down.
      const firstPerson=walking&&cameraMode==='hood'&&!afoot.knocked;
      const seated=travelMode==='drive'&&cameraMode==='cockpit';
      if(!riding)playerCar!.update(carState,lighting==='night'||!!interior?.covered,paused?0:dt);playerCar!.group.visible=!riding&&(away||cameraMode!=='hood');
      if(riding)bike.update(carState,lighting==='night'||!!interior?.covered,cameraMode==='hood'&&!away);bike.group.visible=riding;bike.rider.visible=!walking;
      helicopter.update(flight!.state,paused?0:dt,flying);helicopter.group.visible=flying&&cameraMode!=='hood';
      if(walking){player.update(afoot,paused?0:dt);if(!paused&&afoot.grounded)for(let steps=player.takeSteps();steps>0;steps--)audio.footstep(afoot.run);}
      player.group.visible=walking&&!firstPerson;
      const state=flying?{...flight!.state,steering:0}:walking?{x:afoot.x,y:afoot.y,z:afoot.z,yaw:afoot.yaw,speed:afoot.speed,steering:0}:carState;
      // Right stick: look around while driving (eases back when released), press it to look back; in flight it tilts the orbit.
      if(!paused){
        const back=!away&&pad.held.has('RS');if(back!==padLookBack){padLookBack=back;cameraSnap=true;}
        padLook+=((away||back?0:-pad.rx*1.4)-padLook)*(1-Math.exp(-9*dt));
        if(away)orbitPitch=THREE.MathUtils.clamp(orbitPitch+pad.ry*dt*1.3,-.15,1.4);
      }
      if(seated){
        lookOffset=THREE.MathUtils.clamp(lookOffset,-1.45,1.45);
        if(dragPointer===null&&!paused)lookOffset*=Math.exp(-7*dt);
      }
      const turned=padLookBack?Math.PI:0,heading=(walking?afoot.viewYaw:state.yaw)+turned,viewOffset=lookOffset+padLook;
      const yaw=heading+viewOffset;target.set(state.x,state.y+(walking?1.4:movingTruck&&!away?1.35:.5),state.z);
      const portraitInset=cameraMode==='chase'?portraitChaseInset(ui.isTouchEnabled(),innerWidth,innerHeight):0;
      if(!seated)applyChaseViewOffset(camera,innerWidth,innerHeight,portraitInset);
      camera.up.set(0,1,0);
      if(seated){
        cockpit??=createCockpit(carId);
        cockpit.aim(playerCar!.group,camera,desired,look,padLookBack?Math.PI:THREE.MathUtils.clamp(viewOffset,-1.45,1.45));
      }else if(firstPerson){
        // Eye level, a little ahead of the face; dragging or the right stick tilts the gaze.
        const tilt=(.3-orbitPitch)*1.05;desired.set(state.x+Math.sin(yaw)*.1,state.y+1.64,state.z+Math.cos(yaw)*.1);
        look.set(desired.x+Math.sin(yaw)*Math.cos(tilt)*20,desired.y+Math.sin(tilt)*20,desired.z+Math.cos(yaw)*Math.cos(tilt)*20);camera.fov=70;
      }else if(cameraMode==='hood'&&!walking){
        desired.set(state.x+Math.sin(yaw)*.5,state.y+(riding&&!flying?1.02:.9),state.z+Math.cos(yaw)*.5);look.set(state.x+Math.sin(yaw)*40,state.y+(flying?-7-(orbitPitch-.3)*35:.7),state.z+Math.cos(yaw)*40);camera.fov=65;
        if(riding&&!flying){desired.set(0,1.02,-.15).applyQuaternion(bike.group.quaternion).add(bike.group.position);look.set(Math.sin(viewOffset+turned),-.22,Math.cos(viewOffset+turned)).applyQuaternion(bike.group.quaternion).multiplyScalar(40).add(desired);camera.up.applyQuaternion(bike.group.quaternion);camera.fov=78;}
        if(movingTruck&&!flying){desired.set(0,1.22,2.6).applyQuaternion(playerCar!.group.quaternion).add(playerCar!.group.position);look.set(Math.sin(viewOffset+turned),-.02,Math.cos(viewOffset+turned)).applyQuaternion(playerCar!.group.quaternion).multiplyScalar(40).add(desired);camera.up.applyQuaternion(playerCar!.group.quaternion);}
      }else if(cameraMode==='aerial'&&!interior?.covered){
        desired.set(state.x,state.y+(flying?65:150)*zoom,state.z+(flying?.01:20*zoom));look.copy(target);camera.fov=52;
        cameraDirection.subVectors(desired,target);const aerialDistance=cameraDirection.length();cameraDirection.normalize();
        if(physics!.world.castRay(cameraRay,aerialDistance,true,undefined,undefined,physics!.chassisCollider,physics!.body,collider=>collider.parent()===null))desired.set(state.x,state.y+150*zoom,state.z+.01);
      }else if(flying){
        const follow=(19+Math.min(8,Math.abs(state.speed)*.2))*zoom;
        desired.set(state.x-Math.sin(yaw)*Math.cos(orbitPitch)*follow,state.y+Math.sin(orbitPitch)*follow+2,state.z-Math.cos(yaw)*Math.cos(orbitPitch)*follow);
        look.set(state.x+Math.sin(state.yaw)*3,state.y+.3,state.z+Math.cos(state.yaw)*3);camera.fov=58;
      }else if(walking){
        // Over the shoulder, orbiting with the view; the boom lengthens a little at a run.
        const follow=(3.4+Math.min(1.4,state.speed*.24))*zoom;
        desired.set(state.x-Math.sin(yaw)*Math.cos(orbitPitch)*follow,state.y+1.75+Math.sin(orbitPitch)*follow,state.z-Math.cos(yaw)*Math.cos(orbitPitch)*follow);
        // Aim at the head, so the whole walker stands just below the middle of the view with the street open ahead.
        look.set(state.x,state.y+1.65,state.z);camera.fov=58;underRoof(interior);
      }else{
        const framing=groundChaseFraming(riding,state.speed,zoom,viewOffset,portraitInset>0);
        if(movingTruck){framing.follow*=1.4;framing.height+=1.35;framing.lookHeight+=.6;}
        const lookYaw=portraitInset>0?yaw:heading;
        desired.set(state.x-Math.sin(yaw)*framing.follow,state.y+framing.height,state.z-Math.cos(yaw)*framing.follow);look.set(state.x+Math.sin(lookYaw)*framing.ahead,state.y+framing.lookHeight,state.z+Math.cos(lookYaw)*framing.ahead);camera.fov=55+Math.min(5,Math.abs(state.speed)*.13);underRoof(interior);
      }
      // First person is attached to the rider. Chase smoothing would leave the
      // camera meters behind the bike as speed increases.
      camera.position.lerp(desired,cameraSnap||firstPerson||seated||(riding&&!away&&cameraMode==='hood')?1:1-Math.exp(-(walking?10:7)*dt));
      // Pull the chase camera forward when a façade blocks its view. Query the
      // static collision world so orbiting alongside buildings stays readable.
      if((cameraMode==='chase'||interior?.covered)&&!firstPerson&&!seated){
        cameraDirection.subVectors(camera.position,target);const cameraDistance=cameraDirection.length();cameraDirection.normalize();
        const obstruction=physics!.world.castRay(cameraRay,cameraDistance,true,undefined,undefined,physics!.chassisCollider,physics!.body,collider=>collider.parent()===null);
        if(obstruction)camera.position.copy(target).addScaledVector(cameraDirection,Math.max(.6,obstruction.timeOfImpact-.4));
      }
      // A meter-scale near plane preserves ground-layer depth precision from
      // above; the close driving view retains its dashboard-friendly near plane.
      camera.near=flying?1:.15;camera.lookAt(look);camera.updateProjectionMatrix();cameraSnap=false;
      playerCar!.setCameraPosition(camera.position);
      const flightShadows=flying&&quality==='high'&&!mobile;
      world!.update(target,elapsed,!mobile||!paused,flightShadows,camera,flying);rail?.update(target.x,target.z);construction.update(state,carState);park.update(elapsed);streetLife.update(paused?0:dt,elapsed,state,flying?undefined:carState);parkingLots.update(dt,state);updateFoliage(scene,camera.position,elapsed,quality==='high',flightShadows);groundCover.update(target,elapsed,quality==='high');
      audio.update(state.speed,flying?flightControls.forward:controls.throttle,paused,{...controls,gear:carState.gear,rpm:carState.rpm,turboBoost:carState.turboBoost,wheelspin:riding?0:carState.wheelspin,storrowed:carState.storrowed,lift:flightControls.lift,verticalSpeed:flying?flight!.state.verticalSpeed:0},state);
      for(const strike of physics!.takeStorrowStrikes())if(!paused){ui.showStorrowed();audio.storrowed(strike.severity);}
      for(const impact of physics!.takeImpacts())if(!paused&&!carState.storrowed)audio.impact(classifyImpact(impact),impact.severity);
      for(const speed of streetLife.takeHits())if(!paused)audio.impact('pedestrian',speed);
      scene.updateMatrixWorld();renderer.info.reset();world!.updateReflections(target,elapsed,flying?helicopter.group:walking?player.group:riding?bike.group:playerCar!.group);
      if(warmNightPasses){const shown=switchedLights.map(light=>light.visible);for(const lampsOnly of [false,true]){switchedLights.forEach(light=>{light.visible=!lampsOnly||light instanceof THREE.PointLight;});graphics!.render(0);}switchedLights.forEach((light,i)=>{light.visible=shown[i];});warmNightPasses=false;}
      graphics!.render(dt);
      if(seated&&!padLookBack)cockpit!.render(renderer,carState,lighting,!!interior?.covered,ui.minimap,now,controls.throttle,scene.environment);
      frameCount++;fpsTimer+=raw;frameMs=raw*1000;if(fpsTimer>=.5){fps=Math.round(frameCount/fpsTimer);averageFrameMs=fpsTimer/frameCount*1000;frameCount=0;fpsTimer=0;}
      const groundHeight=sampleElevation(city,state.x,state.z);
      ui.update(state,{fps,distance,travelMode,quality,groundHeight,performance:{fps,frameMs:averageFrameMs,drawCalls:renderer.info.render.calls,triangles:renderer.info.render.triangles,geometries:renderer.info.memory.geometries,textures:renderer.info.memory.textures,traffic:traffic!.count,transit:transit!.count,pedestrians:streetLife.count},gear:carState.gear,rpm:carState.rpm,wheelieRemaining:carState.wheelieRemaining,storrowed:carState.storrowed,altitude:flying?state.y-groundHeight:0,verticalSpeed:flying?flight!.state.verticalSpeed:0});saveTimer+=dt;if(saveTimer>5){saveTimer=0;save();}
      if(journal.startedAt&&now-lastSessionCapture>=15000)captureSession();
      if(scheduleNext)requestAnimationFrame(tick);
    };
    window.addEventListener('resize',()=>{cancelCameraDrag();graphics?.resize();camera.aspect=innerWidth/innerHeight;applyChaseViewOffset(camera,innerWidth,innerHeight,cameraMode==='chase'?portraitChaseInset(ui.isTouchEnabled(),innerWidth,innerHeight):0);camera.updateProjectionMatrix();cameraSnap=true;});
    const population=()=>{
      const observer=observerState()!;
      return {traffic:traffic!.population(observer),pedestrians:streetLife.population(observer)};
    };
    const diagnostic={get ready(){return true;},snapshot:()=>({carId,state:physics!.getState(),flight:flight!.state,walker:{...walker!.state,knocked:walker!.state.knocked?.phase??null},terrain:terrainRange(city),groundHeight:sampleElevation(city,physics!.getState().x,physics!.getState().z),roadGrading,flightGroundHeight:sampleElevation(city,flight!.state.x,flight!.state.z),travelMode,paused:ui.isPaused(),touchInput:ui.getTouchInput(),flightTouchInput:ui.getFlightTouchInput(),camera:cameraMode,cockpit:cockpit?{car:cockpit.id,wheelAngle:cockpit.wheelAngle}:null,carBodyVisible:playerCar!.bodyVisible,vehicleScreenBounds:cameraMode==='hood'||(travelMode==='drive'&&!playerCar!.bodyVisible)?null:vehicleScreenBounds(travelMode==='helicopter'?helicopter.group:travelMode==='walk'?player.group:travelMode==='bike'?bike.group:playerCar!.group,camera,innerWidth,innerHeight),cameraPosition:{x:camera.position.x,y:camera.position.y,z:camera.position.z},lighting,quality,mobile,rendering:{postprocessing:!mobile,dynamicReflections:!mobile,shadowMapSize:world!.shadowMapSize,pixelRatio:renderer.getPixelRatio()},shadows:world!.shadowCoverage,farCity:world!.far?.stats(),fps,frameMs,drawCalls:renderer.info.render.calls,triangles:renderer.info.render.triangles,geometries:renderer.info.memory.geometries,textures:renderer.info.memory.textures,graphicsContext:{lost:contextLost,losses:contextLosses,builds:graphicsBuilds},physicsColliders:physics!.world.colliders.len(),sceneObjects:(()=>{let n=0;scene.traverse(()=>n++);return n;})(),buildings:city.buildings.length,roads:city.roads.length,landmarks:city.landmarks.length,neighborhoods:city.neighborhoods?.length??0,storefronts:streetscape?.userData.storefrontCount??streamer?.stats().storefronts,facades:facadeDetails?.userData??{facades:streamer?.stats().facades},rooftops:rooftops?.userData??{units:streamer?.stats().rooftops},park:park.group.userData,cityParks:cityParks?.userData??{trees:streamer?.stats().parkTrees},cityLandmarks:cityLandmarks.userData,metroLandmarks:metroLandmarks?.group.userData,tdGarden:tdGarden?.group.userData,embrace:embrace.group.userData,prudential:prudential?.group.userData,neighborhoodArchitecture:neighborhoodDetails?.userData??{porches:streamer?.stats().porches},groundCover:groundCover.group.userData,signalCount:world!.signals.length,tiles:streamer?.stats(),metro,windowInteriors:world!.materials.interiors(),bridges:world!.roadStructures.userData,transit:transit!.snapshot(),transitCount:transit!.count,construction:construction.snapshot(),trafficCount:traffic!.count,traffic:traffic!.snapshot(),population:population(),exactBuildingColliders:world!.buildingCollisions.length+(world!.streamer?.stats().exactMeshes??0),pedestrians:streetLife.count,pedestrianRelocations:streetLife.relocations,parkedCars:streetLife.parkedCount,parkingLots:{cars:parkingLots.count,stalls:parkingLots.stalls,solid:parkingLots.colliders.size,placed:parkingLots.cars},parkedVehicles:streetLife.parked.map(v=>({...v})),walkers:streetLife.pedestrians.map(p=>({x:p.position.x,y:p.position.y,z:p.position.z,yaw:p.yaw,knocked:p.knocked?.phase??null})),audio:audio.getStatus(),distance}),city,
      /** Browser specs: stream the tiles around a point and place the car there, as a map destination does. */
      travelTo:(x:number,z:number,yaw=0,roadId?:string)=>travelTo(x,z,()=>physics!.reset(x,z,yaw,roadId)),
      /** Browser specs: the GPS destination, route and turn-by-turn HUD (see `gps` in ui/interface.ts). */
      gps:ui.gps,
      /** Browser specs: stream the tiles around a point and stand the player on foot there (walk mode). */
      walkTo:(x:number,z:number,yaw=0,y?:number)=>travelTo(x,z,()=>walker!.place(x,y??sampleVehicleSurface(city,x,z).height,z,yaw)),
      // What the resident tiles have drawn of the Commonwealth Avenue Mall (commonwealth-mall.ts), summed over their park
      // groups; `tiles` lists each one's Mall benches beside the benches and lamps it set along its other parks' paths.
      commonwealthMall:()=>{
        const total={trees:0,benches:0,fencePanels:0,walks:0,monuments:[] as string[],tiles:[] as {key:string;mallBenches:number;parkBenches:number;parkLamps:number}[]};
        scene.traverse(o=>{
          const m=o.userData.mall as {trees:number;benches:number;fencePanels:number;walks:number;monuments:string[]}|undefined;if(!m)return;
          total.trees+=m.trees;total.benches+=m.benches;total.fencePanels+=m.fencePanels;total.walks+=m.walks;total.monuments.push(...m.monuments);
          let tile=o.parent;while(tile&&!/^Tile -?\d+_-?\d+$/.test(tile.name))tile=tile.parent; // past the tile's `Tile scenery` group
          total.tiles.push({key:tile?.name.slice(5)??'',mallBenches:m.benches,parkBenches:o.userData.benches??0,parkLamps:o.userData.lamps??0});
        });
        return total;
      },
      // What stands and walks beside the streets of the resident tiles, each held against the pavement its tile draws
      // (drawn-streets.ts): the posts a tile planted (street trees, lamps, name signs, signal masts), its street lamps (a
      // highway mast's lamp is the road under it), its signal masts, the walkers on a walk (those of the pool still
      // waiting for a neighbourhood are counted apart) and the kerbside cars. A walker or a car in a tile that has streamed out is listed unjudged.
      streetside:()=>{
        const loaded=streamer?.loaded,size=isMetroCity(city)?city.tiles.size:1000;
        const roadway=(x:number,z:number,room:number)=>{const built=loaded?.get(`${Math.floor(x/size)}_${Math.floor(z/size)}`);return built&&drawnStreets(built.tile).near(x,z,room);};
        return {
          tiles:[...(loaded?.values()??[])].map(built=>({key:built.key,trees:built.stats.trees,lamps:built.stats.lamps,signs:built.stats.signs,posts:built.posts.length,postsInRoadway:built.posts.filter(p=>roadway(p[0],p[1],.3)).length,lampsInRoadway:built.lamps.filter(p=>!p.light&&roadway(p.x,p.z,.3)).length,masts:built.signals.length,mastsInRoadway:built.signals.filter(s=>roadway(s.position[0],s.position[1],.3)).length})),
          walkers:streetLife.pedestrians.filter(p=>!p.route.waiting).map(p=>({x:p.position.x,z:p.position.z,road:p.road,park:!!p.route.park,inRoadway:roadway(p.position.x,p.position.z,.2)})),
          waiting:streetLife.pedestrians.filter(p=>p.route.waiting).length,
          parked:streetLife.parked.map(v=>({x:v.x,z:v.z,road:v.road,onRoadway:roadway(v.x,v.z,0),meterInRoadway:v.meter?roadway(v.meter[0],v.meter[1],.2):false})),
        };
      },
      /** Browser specs: the player on foot (`strike` knocks them down as a vehicle would). */
      walker,
      /** Browser specs: use the aircraft's normal safe reset at an explicit altitude. */
      flyTo:(x:number,y:number,z:number,yaw=0)=>travelTo(x,z,()=>flight!.reset({x,y,z},yaw)),
      /** Browser specs: the live scene graph and renderer, for attributing resource growth to its owner group. */
      scene,renderer,tireTracks,construction,residentAttributeBytes:()=>sceneAttributeBytes(scene),
      /** Browser specs: built rail cells and colliders, and the nearest drawn track to (x, z). */
      railTracks:(x?:number,z?:number)=>rail?.snapshot(x,z),
      /** Browser specs: Logan's airfield as built (runways, parked aircraft by type, jet bridges, draped tiles and their triangles). */
      airfield:()=>world!.airfield(),
      /** Browser specs: draw every resident object once, with frustum culling off and distance-hidden objects shown (lights stay as they are so no shader variant recompiles). three.js uploads a geometry's GL buffers on its first draw, so without this the renderer's geometry count and buffer bytes track what the camera has happened to see rather than what the scene holds. */
      drawResident:()=>{const culled:THREE.Object3D[]=[],hidden:THREE.Object3D[]=[];scene.traverse(o=>{if(o.frustumCulled){o.frustumCulled=false;culled.push(o);}if(!o.visible&&!(o as THREE.Light).isLight){o.visible=true;hidden.push(o);}});try{scene.updateMatrixWorld();renderer.render(scene,camera);}finally{for(const o of culled)o.frustumCulled=true;for(const o of hidden)o.visible=false;}}};
    Object.assign(window,{__backbay:diagnostic});
    // Lamp and headlight lights are hidden outside night mode, which changes the
    // light count compiled into every lit shader. Compile the night, night with
    // the car hidden (hood camera, reflection probe) and daytime variants now so
    // the lighting toggle never waits on shader compilation. An offscreen target
    // selects the same tone-mapping and color-space variants as the passes use.
    const switchedLights:THREE.Light[]=[];
    if(!mobile){
      scene.traverse(object=>{if(object instanceof THREE.PointLight||object instanceof THREE.SpotLight)switchedLights.push(object);});
      // compileAsync waits on each material's current program, so run the variants one at a time.
      for(const shown of [(_:THREE.Light)=>true,(light:THREE.Light)=>light instanceof THREE.PointLight,()=>false]){
        await contextGate.run(()=>{
          ensureGraphics();switchedLights.forEach(light=>{light.visible=shown(light);});
          const warmTarget=new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType});startupTarget=warmTarget;
          const previousTarget=renderer.getRenderTarget();renderer.setRenderTarget(warmTarget);
          let compiled:Promise<unknown>;
          // With the same lights showing, the shadow and normal pass variants of everything in the scene (graphics.ts).
          try{compiled=renderer.compileAsync(scene,camera);graphics!.warmPasses(scene);}
          catch(error){warmTarget.dispose();startupTarget=undefined;throw error;}
          finally{renderer.setRenderTarget(previousTarget);}
          return compiled.finally(()=>{warmTarget.dispose();if(startupTarget===warmTarget)startupTarget=undefined;});
        });
      }
    }
    // Textures and vertex arrays of everything built so far go to the GPU now, not in the frame that first sees each (graphics.ts).
    if(!mobile)await contextGate.run(()=>{ensureGraphics();graphics!.prepare(scene);return graphics!.settlePrograms();});
    // Only start the persistent RAF loop after a valid first frame. A lost
    // context retries this frame without leaving a second animation loop behind.
    await contextGate.run(()=>new Promise<void>((resolve,reject)=>requestAnimationFrame(now=>{
      if(contextLost||renderer.getContext().isContextLost()){resolve();return;}
      try{ensureGraphics();warmNightPasses=!mobile;tick(now,false);resolve();}catch(error){reject(error);}
    })));
    initialGraphicsReady=true;
    ui.setReady();if(contextLosses)ui.setGraphicsRestored();requestAnimationFrame(tick);
  }catch(error){console.error(error);ui.setError(error instanceof Error?error.message:'Unable to prepare the drive. Reload to try again.');}
}
boot().catch(error=>{console.error(error);const host=document.querySelector('#interface');if(host)host.textContent='Unable to load Boston. Check your connection and reload.';});
