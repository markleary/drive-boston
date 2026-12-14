import * as THREE from 'three';
import { createHarborGeometry, harborPlates } from './harbor-s4.ts';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DEFAULT_CAR, PLAYER_CARS, type PlayerCarId } from '../simulation/player-cars.ts';
import { createMcLarenGeometry, createMcLarenWheelGeometry } from './mclaren-gt.ts';
import {create720SGeometry,create720SWheelGeometry} from './mclaren-720s.ts';
import {createSupraGeometry,createSupraWheelGeometry} from './supra-mk4.ts';
import {createMovingTruck} from './moving-truck.ts';
import {createWrxGeometry,createWrxWheelGeometry,wrxPlatePositions} from './subaru-wrx.ts';
import {createGt2StradaleParts,createGt2StradaleWheelGeometry,createGt2StradaleCaliperGeometry,GT2_STRADALE} from './maserati-gt2-stradale.ts';
import {createTeslaGeometry,createTeslaWheelGeometry,createTeslaCaliperGeometry,createTeslaWordmarkGeometry,createTeslaCarbonTexture} from './tesla-model-3.ts';
import {teslaRearSurfaceZ,teslaFrontSurfaceZ} from './tesla-body.ts';
import type { VehicleState } from '../types';

export type VehicleSurface = 'paint' | 'trim' | 'carbon' | 'rubber' | 'chrome' | 'glass' | 'cabinGlass' | 'roofGlass' | 'headlight' | 'taillight' | 'amber' | 'plate';
type Point3 = [number, number, number];
type RenderState = VehicleState & {
  rotation?: { x: number; y: number; z: number; w: number };
  wheelAngles?: number[]; suspension?: number[]; braking?: boolean;
};

export function geometryParts() {
  const buckets = new Map<VehicleSurface, THREE.BufferGeometry[]>();
  const add = (surface: VehicleSurface, geometry: THREE.BufferGeometry) => {
    const normalized = geometry.index ? geometry.toNonIndexed() : geometry;
    if (normalized !== geometry) geometry.dispose();
    // Colored primitives share position/normal attributes. The carbon shell
    // retains UVs for its small repeating weave texture.
    if (surface!=='carbon'&&normalized.hasAttribute('uv')) normalized.deleteAttribute('uv');
    const list = buckets.get(surface) ?? []; list.push(normalized); buckets.set(surface, list);
  };
  const box = (surface: VehicleSurface, size: Point3, position: Point3, rotation?: Point3) => {
    const geometry = new THREE.BoxGeometry(...size);
    if (rotation) geometry.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rotation)));
    geometry.translate(...position); add(surface, geometry);
  };
  const beam = (surface: VehicleSurface, start: Point3, end: Point3, radius = .015, sides = 6) => {
    const a = new THREE.Vector3(...start), b = new THREE.Vector3(...end), direction = b.clone().sub(a);
    const geometry = new THREE.CylinderGeometry(radius, radius, direction.length(), sides);
    geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(THREE.Object3D.DEFAULT_UP, direction.normalize()));
    geometry.translate(...a.add(b).multiplyScalar(.5).toArray() as Point3); add(surface, geometry);
  };
  const path = (surface: VehicleSurface, points: Point3[], radius = .008) => {
    for (let i = 1; i < points.length; i++) beam(surface, points[i - 1], points[i], radius, 5);
  };
  const quad = (surface: VehicleSurface, points: Point3[]) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 1, 2, 0, 2, 3].flatMap(i => points[i]), 3));
    geometry.computeVertexNormals(); add(surface, geometry);
  };
  const finish = () => {
    const result = new Map<VehicleSurface, THREE.BufferGeometry>();
    for (const [surface, geometries] of buckets) {
      const merged = mergeGeometries(geometries, false);
      if (merged) result.set(surface, merged);
      geometries.forEach(geometry => geometry.dispose());
    }
    return result;
  };
  return { add, box, beam, path, quad, finish };
}

export function createVehicleWheelGeometry(side: number) {
  const parts = geometryParts();
  const tire = new THREE.LatheGeometry([
    new THREE.Vector2(.232, -.12), new THREE.Vector2(.285, -.14), new THREE.Vector2(.325, -.115),
    new THREE.Vector2(.34, -.065), new THREE.Vector2(.34, .065), new THREE.Vector2(.325, .115),
    new THREE.Vector2(.285, .14), new THREE.Vector2(.232, .12),
  ], 32);
  tire.rotateZ(Math.PI / 2); parts.add('rubber', tire);
  for (const x of [-.055, .055]) {
    const groove = new THREE.TorusGeometry(.339, .004, 4, 40);
    groove.rotateY(Math.PI / 2); groove.translate(x, 0, 0); parts.add('trim', groove);
  }
  // Small raised tread blocks catch moving highlights without a texture lookup.
  for (let i = 0; i < 32; i++) {
    const angle = i * Math.PI * 2 / 32;
    parts.box('rubber', [.16, .008, .018], [0, Math.cos(angle) * .339, Math.sin(angle) * .339], [angle, .16 * side, 0]);
  }
  const face = side * .145;
  const brake = new THREE.CylinderGeometry(.205, .205, .018, 32); brake.rotateZ(Math.PI / 2);
  brake.translate(side * .098, 0, 0); parts.add('trim', brake);
  const rotor = new THREE.TorusGeometry(.174, .013, 5, 28); rotor.rotateY(Math.PI / 2);
  rotor.translate(side * .111, 0, 0); parts.add('chrome', rotor);
  const lip = new THREE.TorusGeometry(.232, .013, 6, 32); lip.rotateY(Math.PI / 2);
  lip.translate(face, 0, 0); parts.add('chrome', lip);
  const hub = new THREE.CylinderGeometry(.055, .055, .045, 16); hub.rotateZ(Math.PI / 2);
  hub.translate(face, 0, 0); parts.add('chrome', hub);
  for (let i = 0; i < 10; i++) {
    const angle = i * Math.PI * 2 / 10;
    parts.beam('chrome', [face, Math.cos(angle) * .047, Math.sin(angle) * .047],
      [face - side * .012, Math.cos(angle + .13) * .223, Math.sin(angle + .13) * .223], .014, 5);
  }
  for (let i = 0; i < 5; i++) {
    const angle = i * Math.PI * 2 / 5;
    const bolt = new THREE.SphereGeometry(.007, 5, 4);
    bolt.translate(face + side * .025, Math.cos(angle) * .035, Math.sin(angle) * .035);
    parts.add('trim', bolt);
  }
  return parts.finish();
}

/** Front and rear US-size plates, facing outwards so lettering never reverses. */
function createVehiclePlateGeometry(positions: { front: Point3; rear: Point3 }) {
  const front = new THREE.PlaneGeometry(.305, .1524).translate(...positions.front);
  const rear = new THREE.PlaneGeometry(.305, .1524).rotateY(Math.PI).translate(...positions.rear);
  const geometry = mergeGeometries([front, rear], false)!;
  front.dispose(); rear.dispose();
  return geometry;
}

/** Original artwork based on the RMV passenger plate layout; registrations are fictional. */
export function massachusettsPlateTexture(registration = '4BK 026') {
  if (typeof document === 'undefined') return undefined;
  const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f1f1e8'; ctx.fillRect(0, 0, 512, 256);
  ctx.strokeStyle = '#bac0bb'; ctx.lineWidth = 4; ctx.strokeRect(7, 7, 498, 242);
  ctx.textAlign = 'center'; ctx.fillStyle = '#233b72';
  ctx.font = 'italic bold 35px Georgia'; ctx.fillText('Massachusetts', 256, 49, 350);
  ctx.font = 'italic 24px Georgia'; ctx.fillText('The Spirit of America', 256, 230, 390);
  ctx.font = 'bold 18px Arial'; ctx.fillText('OCT', 43, 39);
  ctx.fillStyle = '#b58f4b'; ctx.fillRect(449, 20, 41, 33);
  ctx.fillStyle = '#28343f'; ctx.font = 'bold 18px Arial'; ctx.fillText('26', 469, 44);
  // Independently positioned glyphs keep the centered registration readable.
  const serial = registration.replace(/\s/g, '').slice(0, 6);
  const spacing = 60, start = 256 - (serial.length - 1) * spacing / 2;
  ctx.font = 'bold 112px Arial Narrow, monospace'; ctx.fillStyle = '#a32632';
  for (let i = 0; i < serial.length; i++) ctx.fillText(serial[i], start + i * spacing, 177, 57);
  ctx.fillStyle = '#6b7379';
  for (const x of [78, 434]) { ctx.beginPath(); ctx.ellipse(x, 16, 9, 4, 0, 0, Math.PI * 2); ctx.fill(); }
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export function createMassachusettsPlateMaterial(registration = '4BK 026') {
  return new THREE.MeshStandardMaterial({ map: massachusettsPlateTexture(registration) ?? null, color: 0xffffff, roughness: .49, metalness: .04 });
}

export function createCar(id:PlayerCarId=DEFAULT_CAR) {
  if(id==='moving-truck')return createMovingTruck();
  const gt=id==='mclaren-gt',m720=id==='mclaren-720s',supra=id==='supra-mk4',wrx=id==='subaru-wrx',gt2=id==='maserati-gt2-stradale',tesla=id==='tesla-model-3-performance',stock=id===DEFAULT_CAR,spec=PLAYER_CARS[id];
  const group = new THREE.Group(); group.name = gt?'PlayerMcLarenGT':m720?'PlayerMcLaren720S':supra?'PlayerSupraMk4':wrx?'PlayerSubaruWRX':gt2?'PlayerMaseratiGT2Stradale':tesla?'PlayerTeslaModel3Performance':'PlayerCoupe';group.userData.carId=id;
  const carbonTexture=tesla||gt2?createTeslaCarbonTexture():null;
  const materials: Record<VehicleSurface, THREE.MeshStandardMaterial> = {
    paint: new THREE.MeshPhysicalMaterial({ color: gt?0xc87935:m720?0x176bc1:supra?0xb91823:wrx?0x1767d9:gt2?GT2_STRADALE.paint:tesla?0xc11122:0xc8c5b0, metalness: gt||m720?.62:wrx?.30:gt2?.06:tesla?.32:supra?.28:.38, roughness: wrx?.31:gt2?.30:tesla?.27:.23, clearcoat: 1, clearcoatRoughness: wrx?.20:gt2?.07:tesla?.12:.13, side: stock||gt?THREE.FrontSide:THREE.DoubleSide }),
    trim: new THREE.MeshStandardMaterial({ color: 0x151b1e, metalness: .24, roughness: .48, side: THREE.DoubleSide }),
    carbon: new THREE.MeshPhysicalMaterial({color:0x4a4d50,map:carbonTexture,bumpMap:carbonTexture,bumpScale:.00012,metalness:.5,roughness:.32,clearcoat:.7,clearcoatRoughness:.2,side:THREE.DoubleSide}),
    rubber: new THREE.MeshStandardMaterial({ color: 0x171a1b, roughness: .94 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xcbd2d5, metalness: .77, roughness: .19 }),
    glass: new THREE.MeshPhysicalMaterial({ color: tesla?0x111a20:0x213240, metalness: tesla?.12:.36, roughness: tesla?.22:.11, clearcoat: 1, clearcoatRoughness: .09, side: THREE.DoubleSide }),
    cabinGlass: new THREE.MeshPhysicalMaterial({color:0x182429,opacity:stock?.82:.75,transparent:true,depthWrite:false,metalness:.05,roughness:.09,clearcoat:1,clearcoatRoughness:.06,side:THREE.DoubleSide}),
    roofGlass: new THREE.MeshPhysicalMaterial({color:0x10191d,opacity:.94,transparent:true,depthWrite:false,metalness:.12,roughness:.09,clearcoat:1,clearcoatRoughness:.06,side:THREE.DoubleSide}),
    headlight: new THREE.MeshStandardMaterial({ color: 0xdde5df, emissive: 0xffedce, emissiveIntensity: .45, roughness: .2 }),
    taillight: new THREE.MeshStandardMaterial({ color: 0x8e1d16, emissive: 0xe5281d, emissiveIntensity: .35, roughness: .27, metalness: .15 }),
    amber: new THREE.MeshStandardMaterial({ color: 0xb0651d, emissive: 0xd37817, emissiveIntensity: .15, roughness: .3 }),
    plate: new THREE.MeshStandardMaterial({ color: 0xdadacb, roughness: .48 }),
  };
  const gt2Parts=gt2?createGt2StradaleParts():null;
  if(gt2Parts){
    // Gloss yellow with a blue mica that shows at a glancing angle, matt carbon, and the details in colours of their own.
    const paint=materials.paint as THREE.MeshPhysicalMaterial;paint.sheen=.12;paint.sheenColor.setHex(GT2_STRADALE.sheen);paint.sheenRoughness=.3;materials.carbon.color.setHex(0x1d1e21);materials.carbon.metalness=.2;materials.carbon.roughness=.58;(materials.carbon as THREE.MeshPhysicalMaterial).clearcoat=0;materials.glass.color.setHex(0x0d1013);materials.glass.metalness=.3;
    const detail=(name:string,geometry:THREE.BufferGeometry,color:number,metalness:number,roughness:number)=>{const mesh=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({color,metalness,roughness,side:THREE.DoubleSide}));mesh.name=name;mesh.castShadow=true;group.add(mesh);};
    detail('Gt2Graphite',gt2Parts.accents.graphite,GT2_STRADALE.graphite,.4,.52);detail('Gt2Satin',gt2Parts.accents.satin,GT2_STRADALE.satin,.55,.42);detail('Gt2Tridents',gt2Parts.accents.blue,GT2_STRADALE.blue,.65,.3);detail('Gt2ExhaustTips',gt2Parts.accents.tips,GT2_STRADALE.tips,.9,.32);
  }
  const accentBlue=gt2?new THREE.MeshStandardMaterial({color:GT2_STRADALE.blue,metalness:.7,roughness:.32}):undefined;
  for (const [surface, geometry] of gt?createMcLarenGeometry():m720?create720SGeometry():supra?createSupraGeometry():wrx?createWrxGeometry():gt2Parts?gt2Parts.body:tesla?createTeslaGeometry():createHarborGeometry()) {
    const mesh = new THREE.Mesh(geometry, materials[surface]);
    mesh.castShadow = surface!=='cabinGlass'&&surface!=='roofGlass';
    mesh.receiveShadow = true;
    if(stock)mesh.name=`HarborBody-${surface}`;
    if(tesla)mesh.name=`TeslaBody-${surface}`;
    group.add(mesh);
  }
  // Keep plate UVs separate from merged geometry so the tiny lettering stays crisp.
  const plateMaterial = createMassachusettsPlateMaterial(m720?'7MS 720':supra?'2JZ 094':wrx?'4VB 024':gt2?'6MC 020':tesla?'3EV 024':'4BK 026');
  const plateGeometry=createVehiclePlateGeometry(stock?harborPlates:wrx?wrxPlatePositions:gt2?GT2_STRADALE.plates:{
    front:[0,gt?-.215:m720?-.27:tesla?-.27:-.13,gt?2.385:m720?2.30:tesla?teslaFrontSurfaceZ(0,-.27)+.014:2.298],
    rear:[0,gt?-.08:m720?-.23:tesla?-.03:-.09,gt?-2.367:m720?-2.31:tesla?teslaRearSurfaceZ(0,-.03)-.014:-2.296],
  });
  const plates=new THREE.Mesh(plateGeometry,plateMaterial);plates.name='PlayerMassachusettsPlates';plates.receiveShadow=true;group.add(plates);
  if(!stock&&typeof document!=='undefined'){
    const canvas=document.createElement('canvas');canvas.width=512;canvas.height=96;
    const context=canvas.getContext('2d')!;context.fillStyle='#d5d8da';context.textAlign='center';context.font=tesla?'52px Arial':gt2?'500 46px Georgia':'italic bold 68px Arial';if(gt2)(context as CanvasRenderingContext2D&{letterSpacing:string}).letterSpacing='14px';context.fillText(tesla?'T  E  S  L  A':supra?'Supra':wrx?'WRX':gt2?'MASERATI':'McLaren',256,72);
    const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
    const badge=new THREE.MeshStandardMaterial({map:texture,transparent:true,depthWrite:false,metalness:.4,roughness:.3});
    const geometry=tesla?createTeslaWordmarkGeometry():new THREE.PlaneGeometry(.25,.047);
    if(wrx){geometry.scale(.79,.79,1);geometry.rotateY(Math.PI);geometry.translate(...wrxPlatePositions.wordmark);}
    else if(gt2){geometry.scale(1.5,1.5,1);geometry.rotateY(Math.PI);geometry.translate(...GT2_STRADALE.plates.wordmark);}
    else if(!tesla){geometry.rotateY(Math.PI+(supra?.061:0));geometry.translate(supra?-.417:0,gt?.20:supra?.263:.115,gt?-2.381:supra?-2.241:-2.296);}
    const wordmark=new THREE.Mesh(geometry,badge);if(tesla)wordmark.name='TeslaRearWordmark';group.add(wordmark);
  }
  const caliperMaterial=tesla||gt2?new THREE.MeshStandardMaterial({color:gt2?GT2_STRADALE.caliper:0xe22b25,metalness:.28,roughness:.29}):undefined;
  const wheelTrim=tesla||wrx||gt2?new THREE.MeshStandardMaterial({color:wrx?0x48494e:gt2?GT2_STRADALE.wheel:0x33373c,metalness:wrx?.58:gt2?.7:.85,roughness:gt2?.42:.28,side:THREE.DoubleSide}):undefined;
  const wheels: { pivot: THREE.Group; spin: THREE.Group }[] = [];
  for (const z of [spec.wheelbase/2, -spec.wheelbase/2]) for (const side of [-1, 1]) {
    const pivot = new THREE.Group(); pivot.position.set(side * (z>0?spec.track:spec.rearTrack)/2, -.08-spec.suspensionRest, z); group.add(pivot);
    const spin = new THREE.Group(); pivot.add(spin);
    if(wrx){pivot.name=`WrxWheelPivot${wheels.length}`;spin.name=`WrxWheelSpin${wheels.length}`;}
    if(gt2){pivot.name=`Gt2WheelPivot${wheels.length}`;spin.name=`Gt2WheelSpin${wheels.length}`;}
    for (const [surface, geometry] of gt?createMcLarenWheelGeometry(side,z>0):m720?create720SWheelGeometry(side,z>0):supra?createSupraWheelGeometry(side,z>0):wrx?createWrxWheelGeometry(side):gt2?createGt2StradaleWheelGeometry(side,z>0):tesla?createTeslaWheelGeometry(side,z>0):createVehicleWheelGeometry(side)) {
      // Narrow the shared 280 mm tyre to fit inside the Harbor's arches.
      if(stock)geometry.scale(.72,1,1);
      const mesh = new THREE.Mesh(geometry, surface==='trim'&&wheelTrim?wheelTrim:surface==='amber'&&accentBlue?accentBlue:materials[surface]); mesh.castShadow = true; mesh.receiveShadow = true; spin.add(mesh);
    }
    if(gt2){
      const caliper=new THREE.Mesh(createGt2StradaleCaliperGeometry(side,z>0),caliperMaterial);
      caliper.name=`Gt2BrakeCaliper${wheels.length}`;caliper.castShadow=true;pivot.add(caliper);
    }
    if(tesla){
      pivot.name=`TeslaWheelPivot${wheels.length}`;spin.name=`TeslaWheelSpin${wheels.length}`;
      const caliper=new THREE.Mesh(createTeslaCaliperGeometry(side,z>0),caliperMaterial);
      caliper.name=`TeslaRedBrakeCaliper${wheels.length}`;caliper.castShadow=true;pivot.add(caliper);
    }
    wheels.push({ pivot, spin });
  }
  const lights: THREE.SpotLight[] = [];
  for (const x of [-.55, .55]) {
    const light = new THREE.SpotLight(0xffedc4, 0, 45, .42, .65, 1.5); light.visible = false;
    light.position.set(x, stock?-.008:gt?.18:tesla?.24:.08, stock?2.18:gt?2.35:tesla?2.25:spec.halfLength+.02); light.target.position.set(x, -.4, 24);
    group.add(light, light.target); lights.push(light);
  }
  // A short chase boom can end inside the coupe when a wall/parked vehicle
  // blocks it. Hide bodywork at that distance, keeping the headlight objects
  // active so avoiding a beige near-plane flash does not change light counts.
  const bodyParts=group.children.filter(object=>!(object instanceof THREE.Light)&&!lights.some(light=>light.target===object));
  const bodyBounds=new THREE.Box3().setFromObject(group).expandByScalar(.25),localCamera=new THREE.Vector3();
  let bodyVisible=true;
  function setCameraPosition(position:THREE.Vector3){
    const visible=!bodyBounds.containsPoint(group.worldToLocal(localCamera.copy(position)));
    if(visible===bodyVisible)return;bodyVisible=visible;for(const part of bodyParts)part.visible=visible;
  }
  let fallbackWheelAngle = 0;
  return {
    group,setCameraPosition,setDamage(_amount:number,_direction=1){},get bodyVisible(){return bodyVisible;},
    update(state: VehicleState, night: boolean, dt = 1 / 60) {
      const s = state as RenderState;
      group.position.set(s.x, s.y, s.z);
      if (s.rotation) group.quaternion.set(s.rotation.x, s.rotation.y, s.rotation.z, s.rotation.w);
      else group.rotation.set(0, s.yaw, 0);
      fallbackWheelAngle += s.speed * Math.min(dt, .1) / spec.wheelRadius;
      wheels.forEach((wheel, i) => {
        wheel.pivot.rotation.y = i < 2 ? s.steering : 0;
        wheel.pivot.position.y = -.08 - (s.suspension?.[i] ?? spec.suspensionRest);
        wheel.spin.rotation.x = s.wheelAngles?.[i] ?? fallbackWheelAngle;
      });
      materials.headlight.emissiveIntensity = night ? 3 : .45;
      materials.taillight.emissiveIntensity = s.braking ? 4 : night ? 1.8 : .35;
      materials.amber.emissiveIntensity = night ? .45 : .12;
      for (const light of lights) { light.intensity = night ? 38 : 0; light.visible = night; }
    },
    dispose() {
      const ownedMaterials = new Set<THREE.Material>();
      group.traverse(object => {
        if (object instanceof THREE.Mesh) {
          object.geometry.dispose();
          (Array.isArray(object.material) ? object.material : [object.material]).forEach(material => ownedMaterials.add(material));
        }
      });
      const textures=new Set<THREE.Texture>();
      for(const material of ownedMaterials){const map=(material as THREE.MeshStandardMaterial).map;if(map)textures.add(map);material.dispose();}
      textures.forEach(texture=>texture.dispose());
    },
  };
}
