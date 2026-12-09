import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { DrivingPhysics } from '../src/physics/vehicle.ts';
import { createTransit } from '../src/simulation/transit.ts';
import { drawnStreets } from '../src/simulation/drawn-streets.ts';
import { mainStreetParking } from '../src/simulation/melrose-parking.ts';
import { MAIN_STREET_TILE, MAIN_STREET_HEADING, MAIN_STREET_PARKLET, mainStreetEast, mainStreetStation } from '../src/simulation/melrose-main-street.ts';
import { parkedCar } from '../src/simulation/parking-lots.ts';
import { loadMetroCity, loadTileHeaders, readJson, windowCity } from './helpers/metro-city.mjs';

test('Main Street parallel parking fits the widened asphalt and faces with traffic on each side', () => {
  const tile = loadTileHeaders(readJson('city.json'), [MAIN_STREET_TILE]).get(MAIN_STREET_TILE);
  const drawn = drawnStreets(tile), { stalls, white } = mainStreetParking();
  assert.ok(stalls.length >= 24);
  const occupied = stalls.map(parkedCar).filter(Boolean);
  assert.ok(occupied.length >= 14 && occupied.length < stalls.length);
  for (const { x, z, yaw, spec } of occupied) {
    const side = Math.sign(mainStreetEast(x, z)), s = mainStreetStation(x, z);
    assert.ok(Math.cos(yaw - MAIN_STREET_HEADING) * side > .99);
    if (side === 1) assert.ok(s < MAIN_STREET_PARKLET[0] - 3 || s > MAIN_STREET_PARKLET[1] + 3);
    for (const halfWidth of [-spec.width / 2, spec.width / 2]) {
      for (const halfLength of [-spec.length / 2, spec.length / 2]) {
        const px = x + Math.cos(yaw) * halfWidth + Math.sin(yaw) * halfLength;
        const pz = z - Math.sin(yaw) * halfWidth + Math.cos(yaw) * halfLength;
        assert.ok(drawn.paved(px, pz), 'wheel and body clear the curb');
        assert.ok(Math.abs(mainStreetEast(px, pz)) > 3.8, 'the through lane stays clear');
      }
    }
  }
  for (const line of white) for (const p of line) assert.ok(drawn.paved(...p), 'T marks lie on asphalt');
});

test('the 137 serves both sides of Melrose Square and clears the parked cars in both directions', async () => {
  const city = await loadMetroCity({ tiles: [MAIN_STREET_TILE] });
  const drawn = drawnStreets(city.loadedTiles.get(MAIN_STREET_TILE));
  const routes = readJson('transit.json').routes.filter(r => r.line === '137');
  const downtown = new Set(['9227', '9228', '9201', '9202']);
  assert.deepEqual(routes.map(r => r.stops.map(s => s.id).filter(id => downtown.has(id))), [
    ['9227', '9228'], // East Foster to Upham
    ['9201', '9202'], // Essex to West Foster
  ]);
  const physics = await DrivingPhysics.create(windowCity(city, {
    minX: 650, maxX: 850, minZ: -11900, maxZ: -11550,
  }), { buildingColliders: false });
  const transit = createTransit(new THREE.Scene(), city, physics, { routes });
  const observer = { x: 745, y: 20, z: -11700 }, player = { x: 0, y: 0, z: 0, speed: 0, yaw: 0 };
  const served = new Set(), crossed = new Set();
  try {
    for (let i = 0; i < 330 * 30 && crossed.size < 2; i++) {
      transit.update(1/30, player, observer);
      for (const bus of transit.snapshot()) {
        const { x, z, yaw } = bus, s = mainStreetStation(x, z);
        if (s < -30 || s > 210 || Math.abs(mainStreetEast(x, z)) > 10) continue;
        const north = bus.route === routes[0].id, side = north ? 1 : -1;
        if (bus.dwell > 0) served.add(bus.lastStop);
        if (north ? s > 190 : s < -15) crossed.add(bus.route);
        if (s < 0 || s > 170) continue;
        assert.ok(Math.cos(yaw - MAIN_STREET_HEADING) * side > .99, 'continues along Main');
        for (const w of [-1.3, 1.3]) for (const l of [-6, 6]) {
          const px = x + w * Math.cos(yaw) + l * Math.sin(yaw);
          const pz = z - w * Math.sin(yaw) + l * Math.cos(yaw);
          const lateral = side * mainStreetEast(px, pz);
          assert.ok(drawn.paved(px, pz), 'bus stays on the asphalt at the curb extensions');
          assert.ok(lateral > 0 && lateral < 3.8, 'body stays between centerline and parking');
        }
      }
    }
    assert.equal(crossed.size, 2, 'both buses leave the far end of the block');
    for (const route of routes) for (const stop of route.stops) {
      if (downtown.has(stop.id)) assert.ok(served.has(stop.name), `missed ${stop.name}`);
    }
  } finally {
    transit.dispose();
    physics.dispose();
  }
});
