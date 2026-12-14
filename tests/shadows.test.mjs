import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {updateSunShadow} from '../src/render/shadows.ts';
import {LIGHTING} from '../src/render/atmosphere.ts';
import {createTreeField,updateFoliage} from '../src/render/foliage.ts';

test('flight shadows contain ground and tall casters throughout the visible district in every light mode',()=>{
  const sun=new THREE.DirectionalLight(),position=new THREE.Vector3(2400,350,-1700),groundY=40;
  sun.shadow.camera.near=1;
  for(const preset of Object.values(LIGHTING)){
    const direction=new THREE.Vector3(...preset.direction);
    updateSunShadow(sun,position,groundY,direction,true);
    sun.updateMatrixWorld();sun.target.updateMatrixWorld();sun.shadow.updateMatrices(sun);
    for(const [radius,height] of [[1000,0],[900,-40],[900,300]])for(let i=0;i<72;i++){
      const angle=i*Math.PI/36,point=new THREE.Vector3(position.x+Math.cos(angle)*radius,groundY+height,position.z+Math.sin(angle)*radius);
      assert.ok(sun.shadow.getFrustum().containsPoint(point),`shadow camera clips ${point.toArray()} with sun ${direction.toArray()}`);
      const uv=point.applyMatrix4(sun.shadow.matrix);
      assert.ok(uv.x>0&&uv.x<1&&uv.y>0&&uv.y<1&&uv.z>0&&uv.z<1,'receiver and caster must both fit the shadow texture and depth interval');
    }
    assert.ok(sun.position.clone().sub(sun.target.position).normalize().distanceTo(direction.clone().normalize())<1e-12,'coverage must preserve the lighting direction');
  }
});

test('leaving detailed flight restores the compact shadow camera and its depth range',()=>{
  const sun=new THREE.DirectionalLight(),direction=new THREE.Vector3(-270,255,330),position=new THREE.Vector3(100,180,200);
  updateSunShadow(sun,position,10,direction,true);
  updateSunShadow(sun,position,10,direction,false);
  assert.equal(sun.shadow.camera.right,105+170*.72);
  assert.equal(sun.shadow.camera.far,1100);
  assert.deepEqual(sun.position.toArray(),[-170,265,530]);
  position.y=11;updateSunShadow(sun,position,10,direction,false);
  assert.equal(sun.shadow.camera.right,105.72,'ground vehicles retain the original coverage');
});

test('flight shadows retain distant tree silhouettes and switch immediately while paused',()=>{
  // Texture painting is irrelevant to this scene-graph test; keep the real
  // tree geometry, instance pools, LOD selection and custom shadow materials.
  const saved=Object.getOwnPropertyDescriptor(globalThis,'document');
  const context=Object.fromEntries(['save','restore','translate','rotate','beginPath','lineTo','moveTo','ellipse','fill','stroke'].map(name=>[name,()=>{}]));
  globalThis.document={createElement:()=>({getContext:()=>context})};
  try{
    const scene=new THREE.Scene(),field=createTreeField({grates:false}),observer=new THREE.Vector3(0,2,5000);
    scene.add(field.group);
    field.add('fixture',[80,250,...Array.from({length:36},(_,i)=>500+i*8),940].map(x=>new THREE.Vector3(x,0,5000)));
    const meshes=()=>field.group.children.filter(m=>m instanceof THREE.InstancedMesh&&m.count>0);
    updateFoliage(scene,observer,0,true,false);
    assert.equal(meshes().filter(m=>/LOD2/.test(m.name)).reduce((n,m)=>n+m.count,0),72,'distant trees remain visible; sites beyond 900 m stay excluded');
    assert.ok(meshes().filter(m=>/LOD2/.test(m.name)).every(m=>!m.castShadow));
    updateFoliage(scene,observer,0,true,true);
    assert.ok(meshes().every(m=>m.castShadow),'distant trees cast even when instance pools grow beyond their initial capacity');
    for(const mesh of meshes().filter(m=>/foliage/.test(m.name))){
      assert.equal(mesh.customDepthMaterial.map,mesh.material.map);
      assert.equal(mesh.customDepthMaterial.alphaTest,mesh.material.alphaTest,'leaf shadows retain their cutout silhouette');
      assert.equal(mesh.material.alphaToCoverage,false,'all leaf cards use opaque cutouts, including shrinking cards in the nearest pool');
    }
    assert.ok(meshes().some(m=>m.name.endsWith('LOD0')));
    observer.y=440;
    updateFoliage(scene,observer,0,true,true);
    assert.equal(meshes().reduce((n,m)=>n+m.count,0),76,'altitude does not reduce horizontal foliage coverage');
    assert.ok(meshes().every(m=>m.name.endsWith('LOD2')&&m.castShadow),'a climb immediately uses distant foliage even directly below the camera');
    updateFoliage(scene,observer,0,false,true);
    assert.ok(meshes().filter(m=>/LOD2/.test(m.name)).every(m=>!m.castShadow),'Balanced keeps its bounded tree shadow budget');
    updateFoliage(scene,observer,0,true,true);
    updateFoliage(scene,observer,0,true,false);
    assert.ok(meshes().filter(m=>/LOD2/.test(m.name)).every(m=>!m.castShadow),'leaving flight restores tree shadow limits without advancing time');
  }finally{
    if(saved)Object.defineProperty(globalThis,'document',saved);else delete globalThis.document;
  }
});

test('a fixed point stays on the same sub-texel grid during travel and climbs at all shadow resolutions',()=>{
  const sun=new THREE.DirectionalLight(),point=new THREE.Vector3(3256,48,-468.25);
  for(const {direction} of Object.values(LIGHTING))for(const size of [1024,2048,4096])for(const flight of [false,true]){
    sun.shadow.mapSize.set(size,size);
    const project=(x,z,y)=>{
      updateSunShadow(sun,new THREE.Vector3(x,y+(flight?210:1),z),y,new THREE.Vector3(...direction),flight);
      sun.updateMatrixWorld();sun.target.updateMatrixWorld();sun.shadow.updateMatrices(sun);
      return point.clone().applyMatrix4(sun.shadow.matrix).multiplyScalar(size);
    };
    const start=project(3250,-470,40);
    for(const offset of [.005,.061,1.14,20.521]){
      const shift=project(3250+offset,-470+offset*.33,40+offset*.07).sub(start);
      for(const delta of [shift.x,shift.y])assert.ok(Math.abs(delta-Math.round(delta))<1e-7,`fractional drift ${delta} at ${size}`);
    }
  }
});
