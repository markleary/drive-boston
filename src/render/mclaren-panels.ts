import * as THREE from 'three';
import { geometryParts, type VehicleSurface } from './car.ts';
import { ellipsoid, patch, type P, type Parts } from './sports-car-shapes.ts';
import { PLAYER_CARS } from '../simulation/player-cars.ts';

type Model = 'mclaren-gt' | 'mclaren-720s';
const { lerp, smoothstep } = THREE.MathUtils;
const circle = 2 * Math.PI;

// Interpolate dimensions against longitudinal station, so body panels, window
// edges and fittings can sample the identical surface at arbitrary points.
function profile(rows: number[][], col: number) {
  const slope = rows.map((_, i) => {
    const a = rows[Math.max(i - 1, 0)], b = rows[Math.min(i + 1, rows.length - 1)];
    return (b[col] - a[col]) / (b[0] - a[0]);
  });
  return (z: number) => {
    let i = 1;
    while (i < rows.length - 1 && z > rows[i][0]) i++;
    const a = rows[i - 1], b = rows[i], h = b[0] - a[0], t = THREE.MathUtils.clamp((z - a[0]) / h, 0, 1);
    return lerp(a[col], b[col], t * t * (3 - 2 * t)) + h * t * (1 - t) * ((1 - t) * slope[i - 1] - t * slope[i]);
  };
}

/** Sections [station, half width, centre height, fender height] in chassis
 * coordinates. The top rolls over a rounded shoulder onto a sculpted flank.
 * +Z points towards the nose. */
export function mclarenPanels(p: Parts, id: Model, sections: number[][], canopy: P[]) {
  const gt = id === 'mclaren-gt', spec = PLAYER_CARS[id], axle = spec.wheelbase / 2, end = spec.halfLength;
  const width = profile(sections, 1), deck = profile(sections, 2), crown = profile(sections, 3);
  const floor = -.398, belt = (z: number) => crown(z) - .088;
  const warp = (x: number, y: number, z: number) => {
    const u = Math.abs(x / width(z)), front = z > 0;
    const setback = (front ? .135 : .056) * u ** 2 + (front ? .18 : .14) * u ** 6
      + (front ? .84 : .60) * (y + (front ? .134 : -.08)) ** 2;
    return z - Math.sign(z) * setback * smoothstep(Math.abs(z), 1.76, end);
  };
  const top = (x: number, z: number, off = 0): P => {
    const u = Math.min(1, Math.abs(x) / width(z)), t = u / .79;
    const y = t < 1 ? lerp(deck(z), crown(z), t * t * (3 - 2 * t))
      : belt(z) + .088 * Math.sqrt(Math.max(0, 1 - ((u - .79) / .21) ** 2));
    return [x, y + off, warp(x, y, z)];
  };
  const side = (s: number, y: number, z: number, off = 0): P => {
    const f = smoothstep(z, -.99, -.65) * (1 - smoothstep(z, .70, .97));
    // A shallow waist on the GT. The 720S has a deep channel above a
    // pronounced rising sill, swept up to the leading edge of the rear wing.
    const t = THREE.MathUtils.clamp((belt(z) - y) / (belt(z) - floor), 0, 1);
    const hollow = gt ? .046 * Math.sin(t * Math.PI) ** 2
      : .124 * Math.exp(-(((t - .54 - .23 * z) / .25) ** 2));
    const x = width(z) - f * (hollow + .023 * t);
    return [s * (x + off), y, warp(x, y, z)];
  };
  const face = (sign: number, x: number, y: number, off = 0): P => [x, y, warp(x, y, sign * end) + sign * off];
  const front = (x: number, y: number, off = 0) => face(1, x, y, off);
  const rear = (x: number, y: number, off = 0) => face(-1, x, y, off);
  const base = profile(canopy, 1), roof = profile(canopy, 2);
  const rearGlass = canopy[0][0], frontGlass = canopy[canopy.length - 1][0];
  const open = (z: number) => .93 * base(z) * smoothstep(z, rearGlass, rearGlass + .14) * (1 - smoothstep(z, frontGlass - .12, frontGlass));
  const wheels = [[axle, spec.wheelRadius + .036], [-axle, spec.rearWheelRadius + .036]];
  const low = (z: number) => {
    for (const [at, r] of wheels) {
      const d = Math.abs(z - at);
      if (d < r) return -.237 + Math.sqrt(r * r - d * d);
    }
    return floor;
  };
  for (const s of [-1, 1]) {
    patch(p, 'paint', 10, 96, (u, v) => {
      const z = (2 * v - 1) * end;
      return top(s * lerp(open(z), .79 * width(z), u), z);
    }, s > 0);
    patch(p, 'paint', 6, 96, (u, v) => {
      const z = (2 * v - 1) * end;
      return top(s * width(z) * (.79 + .21 * Math.sin(u * Math.PI / 2)), z);
    }, s > 0);
    patch(p, 'paint', 9, 150, (u, v) => {
      const z = (2 * v - 1) * end;
      return side(s, lerp(belt(z), low(z), u), z);
    }, s > 0);
    // The wheel wells turn inward and close on the inner tub. They stay
    // dark under the arches even when the wheels steer away from the camera.
    for (const [at, r] of wheels) {
      const arc = (u: number) => Math.PI * u;
      const arch = (u: number) => side(s, -.237 + r * Math.sin(arc(u)), at + r * Math.cos(arc(u)));
      patch(p, 'trim', 32, 1, (u, v) => {
        const [x, y, z] = arch(u);
        return [lerp(x - s * .002, s * .62, v), y, z];
      });
      patch(p, 'trim', 32, 1, (u, v) => {
        const [, y, z] = arch(u);
        return [s * .62, lerp(floor, y, v), z];
      });
    }
    patch(p, 'trim', 36, 2, (u, v) => side(s, -.39 - .046 * v, lerp(-.96, .985, u), .007 + .012 * v));
    patch(p, 'trim', 36, 1, (u, v) => {
      const [x, y, z] = side(s, -.436, lerp(-.96, .985, u), .019);
      return [lerp(x, .56 * s, v), y, z];
    });
    // Door seams follow the hollow in the side even at grazing angles.
    for (const edge of [-1, 1]) {
      patch(p, 'trim', 1, 18, (u, v) => {
        const z = edge === 1 ? .84 - .08 * v : gt ? -.38 + .24 * v - .09 * Math.sin(v * Math.PI) : -.38 - .08 * v;
        return side(s, lerp(belt(z), floor, v), z + .006 * u, .004);
      });
    }
  }
  p.box('trim', [1.31, .018, 4.24], [0, -.414, 0]);
  for (const sign of [-1, 1]) {
    const z = sign * end;
    // Match the longitudinal shell's samples exactly around the corners.
    patch(p, 'paint', 32, 10, (u, v) => {
      const k = Math.abs(2 * u - 1) * 16;
      const x = Math.sign(u - .5) * width(z) * (k <= 10 ? .79 * k / 10 : .79 + .21 * Math.sin((k - 10) * Math.PI / 12));
      return face(sign, x, lerp(floor, top(x, z)[1], v));
    }, sign < 0);
    patch(p, 'trim', 48, 1, (u, v) => {
      const [x, y, depth] = face(sign, (2 * u - 1) * width(z), floor);
      return [x, y, lerp(depth, sign * 1.72, v)];
    });
    for (const s of [-1, 1]) {
      patch(p, 'trim', 13, 1, (u, v) => {
        const [x, y, depth] = side(s, floor, lerp(sign * 1.72, z, u));
        return [x + s * (.003 + .006 * v), y + .005 - .043 * v, depth + sign * .01 * v];
      });
      patch(p, 'trim', 13, 1, (u, v) => {
        const [x, y, depth] = side(s, floor, lerp(sign * 1.72, z, u));
        return [lerp(x + s * .009, s * .6, v), y - .038, depth + sign * .01];
      });
    }
  }

  // The side glass lands directly on the fender loft. The bands follow one
  // cross section from the door up the pillar and over the curved roof.
  for (const s of [-1, 1]) {
    const windowPoint = (z: number, q: number): P => {
      const w = base(z), h = roof(z), sill = top(w, z)[1] - .014;
      const rise = Math.max(.015, h - sill), shoulder = Math.min(.064, .33 * rise);
      const rail = w - .018 - .45 * rise;
      if (q <= 1) return [s * lerp(w, rail, q), lerp(sill, h - shoulder, q) + .009 * Math.sin(Math.PI * q), z];
      const angle = Math.PI * .5 * (q - 1);
      return [s * rail * Math.cos(angle), h - shoulder * (1 - Math.sin(angle)), z];
    };
    const band = (material: VehicleSurface, z0: number, z1: number, q0: number, q1: number, columns: number) =>
      patch(p, material, columns, Math.ceil((z1 - z0) / .055), (u, v) => windowPoint(lerp(z0, z1, v), lerp(q0, q1, u)), s < 0);
    band('paint', rearGlass, -.76, 0, 1, 5);
    band('glass', -.76, -.36, 0, 1, 5);
    band('cabinGlass', -.36, .83, 0, 1, 5);
    band('trim', .83, frontGlass, 0, 1, 5);
    band('glass', rearGlass, -.45, 1, 2, 11);
    band('roofGlass', -.45, .32, 1, 2, 11);
    band('cabinGlass', .32, frontGlass, 1, 2, 11);
    for (const z of [rearGlass, frontGlass]) patch(p, 'trim', 20, 1, (u, v) => {
      const [x, y] = windowPoint(z, 2 * u);
      return [x, lerp(y, top(x, z)[1] - .01, v), z];
    });
    for (const z of [-.36, .83]) p.beam('trim', windowPoint(z, 0), windowPoint(z, 1), .013);
    const rail = Array.from({ length: 29 }, (_, i) => windowPoint(lerp(rearGlass, frontGlass, i / 28), 1.05));
    p.path('trim', rail, .021);
    p.path('chrome', rail.map(([x, y, z]) => [x + s * .016, y + .013, z]), .006);
    const foot = top(s * .758, .67);
    p.beam('trim', foot, [s * .952, foot[1] + .091, .62], .024);
    const mirror = gt ? .96 : .975;
    ellipsoid(p, 'paint', [s * mirror, foot[1] + .12, .62], [.087, .055, .096]);
    ellipsoid(p, 'glass', [s * mirror, foot[1] + .12, .546], [.078, .046, .022], 12, 6);
    ellipsoid(p, 'chrome', [s * mirror, foot[1] + .12, .536], [.071, .038, .018], 12, 6);
    // Shapes visible through the tinted windscreen from outside the car.
    ellipsoid(p, 'trim', [s * .34, .232, -.24], [.22, .298, .092], 12, 8);
    ellipsoid(p, 'rubber', [s * .34, .435, -.29], [.139, .111, .060], 12, 6);
    p.box('trim', [.045, .51, 1.33], [s * .692, -.035, .07]);
  }
  p.box('trim', [1.31, .15, .36], [0, .128, .76]);
  p.box('trim', [1.25, .44, .075], [0, .15, -.63]);
  p.box('trim', [1.34, .045, 1.89], [0, -.19, .065]);
  const wheel = new THREE.TorusGeometry(.157, .016, 5, 24);
  wheel.rotateX(-.34); wheel.translate(.34, .247, .48); p.add('rubber', wheel);
  return { top, side, front, rear, belt };
}

/** Outward-facing stainless exhaust lip, inner sleeve and dark bore. */
export function outlet(p: Parts, [x, y, z]: P, radius: number) {
  const lip = new THREE.TorusGeometry(radius, .007, 5, 24); lip.translate(x, y, z - .032); p.add('chrome', lip);
  const sleeve = new THREE.CylinderGeometry(radius, radius, .075, 24, 1, true);
  sleeve.rotateX(Math.PI / 2); sleeve.translate(x, y, z + .006); p.add('trim', sleeve);
  const bore = new THREE.CircleGeometry(radius - .005, 24); bore.rotateY(Math.PI); bore.translate(x, y, z - .024); p.add('rubber', bore);
}

/** Dished split spokes, visible over a dark drilled rotor. */
export function mclarenWheel(id: Model, side: number, front: boolean) {
  const gt = id === 'mclaren-gt', p = geometryParts(), spec = PLAYER_CARS[id];
  const half = (gt ? front ? .225 : .295 : front ? .245 : .305) / 2;
  const radius = front ? spec.wheelRadius : spec.rearWheelRadius, rim = (gt ? front ? 20 : 21 : front ? 19 : 20) * .0127;
  const tyre = new THREE.LatheGeometry([
    [rim, -half * .92], [radius - .035, -half], [radius - .01, -half * .92], [radius, -half * .7],
    [radius, half * .7], [radius - .01, half * .92], [radius - .035, half], [rim, half * .92],
  ].map(([r, x]) => new THREE.Vector2(r, x)), 48);
  tyre.rotateZ(Math.PI / 2); p.add('rubber', tyre);
  const radial = (x: number, r: number, a: number): P => [side * x, Math.cos(a) * r, Math.sin(a) * r];
  const ring = new THREE.TorusGeometry(rim, .009, 5, 48);
  ring.rotateY(Math.PI / 2); ring.translate(side * (half - .008), 0, 0); p.add('chrome', ring);
  const barrel = new THREE.CylinderGeometry(rim, rim, half * 1.83, 40, 1, true);
  barrel.rotateZ(Math.PI / 2); p.add('trim', barrel);
  const rotor = new THREE.CylinderGeometry(.19, .19, .016, 40);
  rotor.rotateZ(Math.PI / 2); rotor.translate(side * (half - .08), 0, 0); p.add('trim', rotor);
  for (let i = 0; i < 28; i++) {
    const hole = new THREE.CircleGeometry(.006, 5);
    hole.rotateY(side * Math.PI / 2); hole.translate(...radial(half - .071, i % 2 ? .157 : .137, circle * i / 28)); p.add('rubber', hole);
  }
  const spokes = gt ? 7 : 5;
  for (let i = 0; i < spokes; i++) for (const split of [-1, 1]) {
    const a = circle * i / spokes;
    p.beam('chrome', radial(half - .037, .04, a), radial(half - .009, rim, a + split * (gt ? .155 : .18)), gt ? .011 : .014, 5);
  }
  const hub = new THREE.CylinderGeometry(.053, .053, .034, 20);
  hub.rotateZ(Math.PI / 2); hub.translate(side * (half - .038), 0, 0); p.add('trim', hub);
  for (let i = 0; i < 5; i++) p.beam('chrome', radial(half - .025, .034, circle * i / 5), radial(half - .014, .034, circle * i / 5), .007, 6);
  return p.finish();
}
