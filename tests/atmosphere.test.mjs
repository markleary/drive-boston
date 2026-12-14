import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createAtmosphere, LIGHTING } from '../src/render/atmosphere.ts';
import { releaseSceneContext } from '../src/render/context-resources.ts';
import { streetLamps } from '../src/render/street-lamps.ts';
import { STREET_LIGHT } from '../src/simulation/highway-lighting.ts';

for (const mobile of [false, true]) {
  const device = mobile ? 'mobile' : 'desktop';
  test(`${device} sky and reflection probe share one cloud texture across lighting changes`, () => {
    const {sky, uniforms, setLighting} = createAtmosphere(mobile);
    const probe = sky.clone(), clouds = uniforms.clouds.value;
    assert.equal(clouds.image.data.byteLength, (mobile ? 256 : 512) ** 2);
    assert.equal(clouds.format, THREE.RedFormat);
    assert.ok(clouds.generateMipmaps);
    assert.equal(uniforms.detailed.value, !mobile);
    for (const [mode, preset] of Object.entries(LIGHTING)) {
      const direction = new THREE.Vector3(...preset.direction);
      setLighting(mode, direction);
      const capture = probe.material.uniforms;
      assert.equal(capture.clouds.value, clouds);
      assert.equal(capture.horizon.value.getHex(), preset.horizon);
      assert.equal(capture.night.value, mode === 'night');
      assert.ok(capture.sunDirection.value.equals(direction.normalize()));
    }
    let releases = 0;
    clouds.addEventListener('dispose', () => releases++);
    releaseSceneContext(new THREE.Scene().add(sky, probe));
    assert.equal(releases, 1);
  });

  test(`${device} streetlamps keep two batches per cell and enclose each light`, () => {
    const positions = [10, 20, 600].map(x => new THREE.Vector3(x, 8, 5));
    const iron = new THREE.MeshStandardMaterial(), glass = new THREE.MeshStandardMaterial();
    const meshes = streetLamps(positions, iron, glass, mobile);
    assert.deepEqual(meshes.map(m => m.count), [2, 1, 2, 1]);
    const [pole, , globe] = meshes;
    assert.ok(pole.castShadow && pole.receiveShadow);
    const triangles = (pole.geometry.index.count + globe.geometry.index.count) / 3;
    assert.ok(triangles <= (mobile ? 104 : 160));
    for (const position of positions) {
      const center = position.clone();
      center.y += STREET_LIGHT.rise;
      assert.ok(meshes.some(m => m.material === glass && m.boundingBox.containsPoint(center)));
    }
  });
}
