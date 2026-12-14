import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {createCar} from '../src/render/car.ts';

function probe(car,x,y,end=-1){
  const ray=new THREE.Raycaster(new THREE.Vector3(x,y,end*5),new THREE.Vector3(0,0,-end));
  return ray.intersectObject(car.group,true);
}

test('Supra projectors and all eight rear lenses sit just outside their curved body panels',()=>{
  const car=createCar('supra-mk4');
  try{
    car.group.updateMatrixWorld(true);
    const check=(x,y,end,color)=>{
      const hits=probe(car,x,y,end);
      assert.equal(hits[0].object.material.color.getHex(),color,`lamp obscured at ${x}, ${y}`);
      const paint=hits.find(hit=>hit.object.material.color.getHex()===0xb91823);
      assert.ok(paint&&paint.distance-hits[0].distance<.04,`lamp floating at ${x}, ${y}`);
    };
    for(const s of [-1,1]){
      for(const [x,y] of [[.41,-.017],[.53,-.004],[.64,.012]])check(s*x,y,1,0xdde5df);
      for(const [x,color] of [[.303,0xdadacb],[.425,0x8e1d16],[.547,0x8e1d16],[.669,0xb0651d]])check(s*x,.133,-1,color);
    }
  }finally{car.dispose();}
});

test('WRX angular light guides leave the clear inner lenses and lower reverse lamp exposed',()=>{
  const car=createCar('subaru-wrx');
  try{
    car.group.updateMatrixWorld(true);
    for(const s of [-1,1]){
      for(const [x,y,color] of [[.61,.215,0x8e1d16],[.65,.165,0xdadacb],[.65,.125,0x8e1d16],[.70,-.16,0x8e1d16]]){
        assert.equal(probe(car,s*x,y)[0].object.material.color.getHex(),color);
      }
    }
    assert.equal(probe(car,0,-.344)[0].object.material.color.getHex(),0xdadacb);
  }finally{car.dispose();}
});

test('moving truck has matching inboard brake lights and independent roof clearance lights',()=>{
  const car=createCar('moving-truck');
  try{
    const update=(braking,night)=>car.update({x:0,y:0,z:0,yaw:0,speed:0,steering:0,braking},night);
    update(false,false);car.group.updateMatrixWorld(true);
    const marker=probe(car,0,2.646)[0].object.material;
    const brake=probe(car,.81,.12)[0].object.material;
    assert.equal(probe(car,-.81,.12)[0].object.material,brake);
    for(const s of [-1,1])assert.equal(probe(car,s*1.01,.12)[0].object.material.color.getHex(),0xbd7929);
    const dayMarker=marker.emissiveIntensity,dayBrake=brake.emissiveIntensity;
    update(true,false);
    assert.ok(brake.emissiveIntensity>dayBrake);
    assert.equal(marker.emissiveIntensity,dayMarker);
    update(false,true);
    assert.ok(marker.emissiveIntensity>dayMarker);
  }finally{car.dispose();}
});
