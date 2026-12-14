import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createCar } from '../src/render/car.ts';
import { PLAYER_CARS } from '../src/simulation/player-cars.ts';

for (const id of ['mclaren-gt', 'mclaren-720s']) {
  test(`${id} glazing meets the doors, both headlights show and the plates are clear`, () => {
    const car = createCar(id);
    try {
      car.group.updateMatrixWorld(true);
      const panels = car.group.children.filter(o => o.isMesh);
      const ray = new THREE.Raycaster();
      const hit = (origin, direction) => {
        ray.set(new THREE.Vector3(...origin), new THREE.Vector3(...direction));
        return ray.intersectObjects(panels, false)[0];
      };
      for (const s of [-1, 1]) {
        // The old glazing was several centimetres above the door in profile.
        // Check both sides and ensure we don't just hit the far window.
        for (const z of [-.25, 0, .32, .58]) for (let i = 0; i < 16; i++) {
          const y = .12 + i * .014;
          const contact = hit([s * 3, y, z], [-s, 0, 0]);
          assert.ok(contact && s * contact.point.x > .56, `gap at ${y}, ${z}`);
        }
        let visible = 0;
        for (const x of [.56, .62, .68, .74]) for (let i = 0; i < 80; i++) {
          const contact = hit([s * x, -.1 + .003 * i, 3], [0, 0, -1]);
          if (contact?.object.material.emissive.getHex() === 0xffedce) visible++;
        }
        assert.ok(visible > 3, `missing LED strip on side ${s}`);
        const plate = car.group.getObjectByName('PlayerMassachusettsPlates');
        const pos = plate.geometry.attributes.position;
        const center = [0, 1, 2, 3, 4, 5, 6, 7].filter(i => pos.getZ(i) * s > 0)
          .reduce((sum, i) => sum + pos.getY(i) / 4, 0);
        for (const x of [-.14, 0, .14]) for (const y of [-.07, 0, .07]) {
          const contact = hit([x, center + y, s * 3], [0, 0, -s]);
          assert.equal(contact?.object, plate, `obstructed plate at ${x}, ${y}, end ${s}`);
        }
      }
    } finally { car.dispose(); }
  });
}

for (const id of ['mclaren-gt', 'mclaren-720s', 'maserati-gt2-stradale']) {
  test(`${id} fenders clear the tires and the wells have inner liners`, () => {
    const car = createCar(id), spec = PLAYER_CARS[id];
    try {
      car.group.updateMatrixWorld(true);
      const panels = car.group.children.filter(o => o.isMesh);
      const ray = new THREE.Raycaster();
      for (const s of [-1, 1]) for (const axle of [-1, 1]) {
        const radius = axle > 0 ? spec.wheelRadius : spec.rearWheelRadius;
        const z = axle * spec.wheelbase / 2;
        ray.set(new THREE.Vector3(s * 2, -.238 + radius + .012, z), new THREE.Vector3(-s, 0, 0));
        const hit = ray.intersectObjects(panels, false)[0];
        assert.ok(hit && hit.point.x * s > .48 && hit.point.x * s < .75, `liner inside wheel at ${s}, ${z}`);
      }
    } finally { car.dispose(); }
  });
}
