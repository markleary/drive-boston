import assert from 'node:assert/strict';
import test from 'node:test';
import { drawnStreets } from '../src/simulation/drawn-streets.ts';
import { busPoint, routeLanes } from '../src/simulation/transit.ts';
import { loadTileHeaders, readJson } from './helpers/metro-city.mjs';

test('the 131 turns smoothly onto Main in Melrose and off Main in Malden within the drawn curbs', () => {
  const city = readJson('city.json'), { routes } = readJson('transit.json');
  for (const [id, tile, x, z] of [
    ['1310098', '0_-12', 775.88, -11779.161], // Upham to Main
    ['1310097', '0_-9', 542.352, -8355.588], // Main to Centre
  ]) {
    const streets = drawnStreets(loadTileHeaders(city, [tile]).get(tile));
    const { points } = routes.find(route => route.id === id);
    const distances = [0];
    for (let i = 1; i < points.length; i++) {
      distances.push(distances[i-1] + Math.hypot(points[i][0]-points[i-1][0], points[i][1]-points[i-1][1]));
    }
    const route = { points, distances, length: distances.at(-1), decks: [] };
    route.lanes = routeLanes(city, route);
    const turn = distances[points.findIndex(([px, pz]) => Math.hypot(px-x, pz-z) < 1)];
    assert.ok(Number.isFinite(turn), `missing junction on ${id}`);
    // Use the same two-metre heading as the rendered bus and its kinematic collider.
    const heading = s => {
      const a = busPoint(route, s-1), b = busPoint(route, s+1);
      return Math.atan2(b[0]-a[0], b[1]-a[1]);
    };
    for (let s = turn-26; s <= turn+26; s += .25) {
      const [px, pz] = busPoint(route, s), yaw = heading(s);
      assert.ok(Math.cos(yaw-heading(s+1)) > Math.cos(Math.PI/18), `${id} spins at ${s} m`);
      for (const side of [-1.3, 1.3]) for (const along of [-6, -3, 0, 3, 6]) {
        const bx = px + side*Math.cos(yaw) + along*Math.sin(yaw);
        const bz = pz - side*Math.sin(yaw) + along*Math.cos(yaw);
        assert.ok(streets.paved(bx, bz), `${id} crosses the curb at ${s} m`);
      }
    }
  }
});
