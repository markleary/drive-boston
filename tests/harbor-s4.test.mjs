import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {createCar} from '../src/render/car.ts';
import {createRoadHeadlights,inheritRoadHeadlights} from '../src/render/road-headlights.ts';
import {PLAYER_CARS} from '../src/simulation/player-cars.ts';

test('the Harbor S4 has open wheel wells, visible lenses and plates, and merged geometry',()=>{
  const car=createCar(),group=car.group;
  try{
    car.update({x:0,y:0,z:0,yaw:0,speed:0,steering:0,suspension:Array(4).fill(.249)},false);
    group.updateMatrixWorld();
    let meshes=0,triangles=0;
    group.traverse(o=>{
      if(!o.isMesh)return;
      meshes++;
      const {position,normal}=o.geometry.attributes;
      triangles+=(o.geometry.index?.count??position.count)/3;
      assert.ok(position.array.every(Number.isFinite)&&normal.array.every(Number.isFinite));
    });
    assert.ok(meshes<=24&&triangles<36000,`${meshes} meshes, ${triangles} triangles`);
    const hit=(point,dir)=>new THREE.Raycaster(new THREE.Vector3(...point),new THREE.Vector3(...dir)).intersectObject(group,true)[0]?.object;
    const plates=group.getObjectByName('PlayerMassachusettsPlates');
    for(const sign of [-1,1]){
      for(const axle of [-1.33,1.33]){
        const tyre=hit([sign*2,-.016,axle],[-sign,0,0]);
        assert.equal(tyre?.material.color.getHex(),0x171a1b,'paint must not cover the top of the tyre');
      }
      for(const x of [-.139,0,.139])for(const dy of [-.069,.069]){
        assert.equal(hit([x,(sign>0?-.168:.008)+dy,sign*3],[0,0,-sign]),plates);
      }
      assert.equal(hit([sign*.506,-.008,3],[0,0,-1])?.name,'HarborBody-headlight');
      assert.equal(hit([sign*.498,.178,-3],[0,0,1])?.name,'HarborBody-taillight');
    }
    const glass=group.getObjectByName('HarborBody-cabinGlass');
    assert.ok(glass.material.transparent&&!glass.material.depthWrite&&!glass.castShadow&&glass.receiveShadow);
  }finally{car.dispose();}
});

test('road lighting follows the tilted contact plane on all cars and deactivates for a bike or rollover',()=>{
  const lights=createRoadHeadlights(1),asphalt=new THREE.MeshStandardMaterial(),deck=asphalt.clone();
  lights.apply(asphalt);inheritRoadHeadlights(asphalt,deck);
  const compile=material=>{
    const shader={...THREE.ShaderLib.standard,uniforms:{}};
    material.onBeforeCompile(shader);
    return shader.uniforms;
  };
  const uniforms=compile(asphalt),overlay=compile(deck);
  const origin=uniforms.playerOrigin.value;
  assert.equal(origin,overlay.playerOrigin.value);
  assert.ok(origin.w<0);
  const q=new THREE.Quaternion().setFromEuler(new THREE.Euler(.16,-1.18,.07));
  const tilt=(x,y,z)=>new THREE.Vector3(x,y,z).applyQuaternion(q);
  for(const [carId,car] of Object.entries(PLAYER_CARS)){
    const ground=new THREE.Vector3(154,12,-575);
    const height=.08+(car.wheelRadius+car.rearWheelRadius)/2+car.suspensionRest;
    const {x,y,z}=ground.clone().add(tilt(0,height,0));
    const state={x,y,z,rotation:q,carId,suspension:Array(4).fill(car.suspensionRest),...car};
    lights.setPlayer(state);
    assert.ok(new THREE.Vector3().copy(origin).distanceTo(ground)<1e-9);
    assert.ok(new THREE.Vector3().copy(uniforms.playerForward.value).distanceTo(tilt(0,0,1))<1e-9);
    assert.equal(uniforms.playerRight.value.w,car.halfWidth);
    assert.equal(uniforms.playerForward.value.w,car.halfLength);
    const running=origin.w;
    lights.setPlayer({...state,braking:true},true);
    assert.ok(origin.w>running&&overlay.playerCovered.value);
    lights.setPlayer({...state,rotation:new THREE.Quaternion(1,0,0,0)});
    assert.ok(origin.w<0);
    lights.setPlayer(state);
    lights.setPlayer(null);
    assert.ok(origin.w<0&&!overlay.playerCovered.value);
  }
  asphalt.dispose();deck.dispose();
});
