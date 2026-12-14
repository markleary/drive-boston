import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {seeded} from '../src/render/materials.ts';
import {createRoadHeadlights} from '../src/render/road-headlights.ts';
import {createRoadMaterials,highwayMaterial} from '../src/render/road-materials.ts';
import {addSurveyDeckSurface} from '../src/render/survey-deck-surface.ts';

test('mobile roads use one small asphalt texture and share the paint texture in either quality mode',()=>{
  const {asphalt,curb,paint,yellow,setRoadDetail}=createRoadMaterials(true,seeded(17));
  const version=asphalt.version;
  for(const high of [false,true,false]){
    setRoadDetail(high);
    assert.equal(asphalt.version,version);
    assert.equal(asphalt.roughnessMap,null);
    assert.equal(curb.map,null);
    assert.equal(paint.map,yellow.map);
    assert.ok(asphalt.map.image.data.byteLength+paint.map.image.data.byteLength<=320*1024);
    for(const map of [asphalt.map,paint.map]){
      assert.equal(map.colorSpace,THREE.SRGBColorSpace);
      assert.equal(map.wrapS,THREE.RepeatWrapping);
      assert.equal(map.wrapT,THREE.RepeatWrapping);
      assert.ok(map.generateMipmaps);
    }
  }
});

test('switching quality also updates a resident deck overlay without replacing the headlight shader',()=>{
  const roads=createRoadMaterials(false,seeded(17)),lights=createRoadHeadlights(1);
  lights.apply(roads.asphalt);
  const highway=highwayMaterial(roads.asphalt);
  assert.equal(highwayMaterial(roads.asphalt),highway);
  assert.equal(highway.map,roads.asphalt.map);
  const stations=Array.from({length:21},(_,i)=>({x:0,z:i*2,tx:0,tz:1,y:10,yLeft:10,yRight:10,half:4.1,lanes:2}));
  const geometry={positions:Float32Array.from([[-12,-2],[12,-2],[-12,42],[12,42]].flatMap(([x,z])=>[x,10,z])),roof:new Uint16Array([0,2,1,1,2,3]),facade:new Uint16Array()};
  const group=addSurveyDeckSurface(new THREE.Group(),{roads:[]},geometry,roads,{carriageways:[{stations}],surface:()=>10,onDeck:()=>true});
  const deck=group.children.find(mesh=>mesh.material.map===roads.asphalt.map).material;
  assert.notEqual(deck,roads.asphalt);
  assert.equal(deck.roughnessMap,null);
  roads.setRoadDetail(true);
  const detail=roads.asphalt.roughnessMap;
  assert.equal(detail.colorSpace,THREE.NoColorSpace);
  assert.equal(deck.roughnessMap,detail);
  assert.equal(highway.roughnessMap,detail);
  const version=deck.version;
  roads.setRoadDetail(true);
  assert.equal(deck.version,version);
  let releases=0;detail.addEventListener('dispose',()=>releases++);
  roads.setRoadDetail(false);
  assert.equal(releases,1);
  assert.equal(deck.roughnessMap,null);
  assert.equal(highway.roughnessMap,null);
  assert.equal(roads.asphalt.roughnessMap,null);
  roads.setRoadDetail(true);
  assert.equal(deck.roughnessMap,detail);
  for(const material of [deck,highway,roads.asphalt]){
    const shader={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader};
    material.onBeforeCompile(shader);
    assert.equal(shader.uniforms.highwayFill.value>0,material!==roads.asphalt,'only highway and survey decks get the extra night lighting');
    lights.setNight(true);
    assert.equal(shader.uniforms.roadHeadlightsEnabled.value,true);
    lights.setNight(false);
    assert.equal(shader.uniforms.roadHeadlightsEnabled.value,false);
  }
});
