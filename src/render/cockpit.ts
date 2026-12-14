import * as THREE from 'three';
import type { PhysicsVehicleState } from '../physics/vehicle.ts';
import type { LightingMode } from '../types.ts';
import { isElectricCar, type PlayerCarId } from '../simulation/player-cars.ts';
import { createCockpitWheel } from './cockpit-wheel.ts';
import { createDashboard } from './cockpit-dash.ts';
import { releaseSceneContext } from './context-resources.ts';

// The vehicle faces +Z, so the US driver's left is +X. Eye locations are
// relative to the sprung chassis, not the road. Ratios approximate handwheel
// travel, while instantaneous road-wheel angle comes from the controller.
const seats:Record<PlayerCarId,{eye:[number,number,number];ratio:number}>={
  'harbor-s4':{eye:[.383,.61,-.13],ratio:15},
  'mclaren-gt':{eye:[.384,.455,.016],ratio:12},
  'mclaren-720s':{eye:[.389,.46,.017],ratio:12},
  'maserati-gt2-stradale':{eye:[.37,.48,.04],ratio:12},
  'subaru-wrx':{eye:[.383,.615,-.135],ratio:13.5},
  'supra-mk4':{eye:[.37,.497,-.259],ratio:15},
  'tesla-model-3-performance':{eye:[.395,.613,-.123],ratio:12},
  'moving-truck':{eye:[.5,1.243,1.853],ratio:19},
};

/** Separate depth range keeps the nearby trim out of the city's depth, AO,
 * bloom, shadow and reflection passes. Both cameras turn about the same eye. */
export function createCockpit(id:PlayerCarId){
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(56,1,.025,4);
  const dash=createDashboard(scene,id),truck=id==='moving-truck';
  const wheel=createCockpitWheel(id),column=new THREE.Group();
  column.position.set(0,truck?-.311:-.266,truck?-.566:-.52);
  column.rotation.x=truck?-.49:-.29;column.add(wheel);scene.add(column);
  const fill=new THREE.HemisphereLight(0xe3edff,0xa1938c,1.45),sun=new THREE.DirectionalLight(0xfff4e7,2.2);
  sun.position.set(-.86,1,.6);scene.add(fill,sun);
  const seat=seats[id],gaze=new THREE.Vector3(),cabinOrientation=new THREE.Quaternion();
  function aim(car:THREE.Group,worldCamera:THREE.PerspectiveCamera,eye:THREE.Vector3,look:THREE.Vector3,yaw:number){
    const aspect=worldCamera.aspect;
    const compact=THREE.MathUtils.clamp((.78-aspect)*3,0,1);
    // Sit a little further back on narrow screens. Bias the Model 3 crop
    // towards the center tablet so its speed and selector stay in frame.
    camera.position.z=(isElectricCar(id)?.15:.045)*compact;
    eye.set(...seat.eye);eye.z-=camera.position.z;
    eye.applyQuaternion(car.quaternion).add(car.position);
    camera.aspect=aspect;camera.fov=worldCamera.fov=THREE.MathUtils.clamp(62/Math.min(1,aspect),62,78);
    const offset=isElectricCar(id)?Math.max(0,.303-aspect/2)*Math.max(0,Math.cos(yaw)):0;
    for(const lens of [camera,worldCamera]){
      if(offset>0)lens.setViewOffset(aspect,1,offset,0,aspect,1);
      else if(lens.view?.enabled)lens.clearViewOffset();
    }
    camera.rotation.set(-.116-.041*compact,yaw,0,'YXZ');camera.updateProjectionMatrix();
    cabinOrientation.copy(car.quaternion).invert();
    scene.environmentRotation.setFromQuaternion(cabinOrientation,'YXZ');
    scene.environmentRotation.y+=Math.PI;
    // Convert the local camera's -Z forward to the car's +Z forward.
    gaze.set(0,0,-1).applyQuaternion(camera.quaternion);
    look.set(-gaze.x,gaze.y,-gaze.z).applyQuaternion(car.quaternion).multiplyScalar(40).add(eye);
    worldCamera.up.applyQuaternion(car.quaternion);
  }
  function render(renderer:THREE.WebGLRenderer,state:PhysicsVehicleState,lighting:LightingMode,tunnel:boolean,
                  nav:HTMLCanvasElement,now:number,throttle:number,environment:THREE.Texture|null){
    const dark=lighting==='night'||tunnel;
    // Borrow the existing sky/city reflection. Never dispose the world's
    // texture when a player changes views or selects a new car.
    scene.environment=environment;scene.environmentIntensity=dark?.13:.24;
    fill.intensity=dark?.8:1.85;sun.intensity=dark?.85:2.55;
    sun.color.setHex(dark?0xa8beed:lighting==='golden'?0xffdfb1:0xfff4e7);
    wheel.rotation.z=state.steering*seat.ratio;wheel.userData.updateRpm?.(state.rpm);
    dash.cluster?.update(state);dash.updateClock?.();
    dash.center?.update(state,nav,now,dark,throttle);
    if(dash.display)dash.display.color.setScalar(dark?.65:1);
    const clear=renderer.autoClear;renderer.autoClear=false;
    try{renderer.clearDepth();renderer.render(scene,camera);}
    finally{renderer.autoClear=clear;scene.environment=null;}
  }
  return {id,aim,render,get wheelAngle(){return wheel.rotation.z;},dispose(){releaseSceneContext(scene);}};
}
