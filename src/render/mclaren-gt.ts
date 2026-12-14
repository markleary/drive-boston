import { MathUtils } from 'three';
import { geometryParts } from './car.ts';
import { mclarenPanels, mclarenWheel, outlet } from './mclaren-panels.ts';
import { ellipsoid, patch, type P } from './sports-car-shapes.ts';

const { lerp, smoothstep } = MathUtils;

/** McLaren GT launch car. The long rear hatch slopes gently into the kicked-up
 * lip over the lights. See the front, side and tail photos in PLAYER_CARS.md. */
export function createMcLarenGeometry() {
  const p = geometryParts();
  const { top, side, front, rear, belt } = mclarenPanels(p, 'mclaren-gt', [
    [-2.3415, .86, .298, .32], [-2.11, .947, .272, .325], [-1.55, .984, .30, .378],
    [-1.20, .982, .31, .383], [-.73, .949, .282, .339], [-.20, .902, .242, .281],
    [.50, .91, .207, .244], [1.0, .949, .223, .262], [1.34, .965, .193, .262],
    [1.67, .952, .133, .216], [2.00, .928, .062, .129], [2.3415, .846, -.03, .003],
  ], [
    [-1.93, .54, .311], [-1.53, .638, .393], [-.83, .705, .547], [-.30, .73, .628],
    [.05, .732, .631], [.37, .726, .570], [.79, .724, .376], [1.095, .699, .246],
  ]);

  for (const s of [-1, 1]) {
    // The side intake flares out behind the handle and tapers to a point
    // where the channel meets the lower door crease.
    const inlet = (u: number, v: number, off: number): P => {
      const z = -.48 - .132 * v - .143 * v * Math.sqrt(1 - v ** 10) * u;
      return side(s, lerp(-.21, belt(z) - .008, v), z, off);
    };
    patch(p, 'trim', 6, 14, (u, v) => inlet(u, v, .007));
    patch(p, 'paint', 3, 14, (u, v) => inlet(1 + u * .12, v, .006 + .014 * Math.sin(u * Math.PI)), s < 0);
    patch(p, 'trim', 6, 2, (u, v) => side(s, .114 + .022 * v, -.51 + .093 * u, .006));

    // Curved triangular lamps. The white strip follows the upper edge,
    // turns down at the outer corner and leaves the dark lens visible.
    const eye = (u: number, v: number, off: number): P => {
      const x = lerp(.48, .837, u), z = 2.292 - .202 * u - .243 * v * Math.sin(Math.PI * .848 * u) ** .77;
      return top(s * x, z, off);
    };
    patch(p, 'glass', 16, 6, (u, v) => eye(u, v, .007));
    patch(p, 'headlight', 16, 2, (u, v) => eye(u, .80 + .16 * v, .011), s < 0);
    patch(p, 'headlight', 3, 4, (u, v) => eye(.966 + .03 * u, .06 + .78 * v, .012), s < 0);
    for (const u of [.69, .84]) ellipsoid(p, 'chrome', eye(u, .49, .010), [.021, .010, .031], 10, 6);
    patch(p, 'trim', 1, 30, (u, v) => top(s * (.648 * Math.sqrt(1 - v ** 4) + .005 * u), 1.10 + 1.095 * v, .005));
    // The dark side openings sweep towards the lower grille. The splitter
    // wraps around both corners under the two painted arches.
    patch(p, 'trim', 8, 8, (u, v) => {
      const x = .566 + .17 * v + .157 * u - .103 * v ** 3;
      return front(s * x, -.092 - .21 * v + .018 * (2 * u - 1) ** 2 * (2 * v - 1), .007);
    });
    patch(p, 'trim', 16, 4, (u, v) => front(s * (.48 + .101 * v) * u, -.158 + .021 * u * u - .258 * v, .007));
    patch(p, 'glass', 16, 1, (u, v) => front(s * .472 * u, -.172 + .021 * u * u - .034 * v, .012));
    for (let i = 0; i < 4; i++) patch(p, 'trim', 8, 1, (u, v) => front(s * lerp(.18, .488, u), -.23 - .045 * i - .01 * v, .016));
    patch(p, 'trim', 24, 2, (u, v) => front(s * .853 * u, -.39 + .030 * u ** 5 - .048 * v, .008 + .023 * v));

    // Recessed mesh band, separated by the centre badge. The LED blades
    // follow the narrowing lamp aperture as it sweeps around each corner.
    const lamp = (u: number, v: number, off: number): P => {
      const x = .831 * u, arch = .051 * smoothstep(x, .245, .486) * (1 - smoothstep(x, .49, .807));
      const half = (.055 + arch) * Math.sqrt(Math.max(0, 1 - u ** 8));
      return rear(s * x, .163 + .021 * u * u + (2 * v - 1) * half, off);
    };
    patch(p, 'trim', 26, 4, (u, v) => lamp(u, v, .006));
    for (let i = 0; i < 20; i++) for (const direction of [-1, 1]) {
      patch(p, 'rubber', 1, 4, (u, v) => lamp(.26 + i * .033 + .004 * u + .048 * v * direction, .05 + .90 * v, .009), direction * s > 0);
    }
    const blade = (u: number, v: number, off: number) => {
      const x = lerp(.334, .79, u);
      return rear(s * x, .151 + .028 * u ** 1.65 + (2 * v - 1) * .013, off);
    };
    patch(p, 'taillight', 18, 2, (u, v) => blade(u, v, .014), s > 0);
    // Rear air outlets and diffuser.
    patch(p, 'trim', 8, 8, (u, v) => rear(s * (.677 + .131 * u - .067 * v), -.191 + .218 * v - .034 * (2 * u - 1) ** 4, .007));
    patch(p, 'trim', 26, 6, (u, v) => rear(s * .86 * u, -.171 - .254 * v - .013 * Math.sin(Math.PI * u), .009));
    patch(p, 'glass', 24, 1, (u, v) => rear(s * .834 * u, -.183 - .022 * v - .009 * Math.sin(Math.PI * u), .014));
    patch(p, 'taillight', 8, 1, (u, v) => rear(s * (.642 + .158 * u), -.254 + .013 * u + .012 * v, .016), s > 0);
    outlet(p, rear(s * .516, -.306, .027), .060);
    for (const x of [.16, .358, .697]) p.box('trim', [.015, .097, .375], [s * x, -.422, rear(x, -.416)[2] + .166]);
    patch(p, 'trim', 1, 18, (u, v) => top(s * (.447 + .11 * v + .004 * u), lerp(-2.3415, -1.92, v), .003));
  }
  // Stop lamp and script backing on the upper lip, and US plate brackets.
  p.box('trim', [.31, .040, .018], [0, .263, -2.32]);
  p.box('taillight', [.258, .015, .015], [0, .262, -2.326]);
  p.box('trim', [.325, .083, .062], [0, .193, -2.348]);
  p.box('trim', [.34, .178, .069], [0, -.08, -2.327]);
  p.box('trim', [.335, .178, .074], [0, -.215, 2.342]);
  ellipsoid(p, 'trim', top(0, 2.13, .006), [.061, .008, .026], 12, 5);
  return p.finish();
}

export const createMcLarenWheelGeometry = (side: number, front: boolean) => mclarenWheel('mclaren-gt', side, front);
