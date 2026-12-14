import { MathUtils } from 'three';
import { geometryParts } from './car.ts';
import { mclarenPanels, mclarenWheel, outlet } from './mclaren-panels.ts';
import { ellipsoid, patch, type P } from './sports-car-shapes.ts';

const { lerp, smoothstep } = MathUtils;

/** 720S coupe. The cabin ends well ahead of the wing, with open channels
 * between the engine cover and flying buttresses. */
export function create720SGeometry() {
  const p = geometryParts();
  const { top, side, front, rear } = mclarenPanels(p, 'mclaren-720s', [
    [-2.2715, .858, .209, .251], [-2.03, .938, .22, .287], [-1.47, .976, .256, .334],
    [-1.0, .958, .30, .35], [-.64, .922, .285, .313], [-.17, .90, .247, .251],
    [.58, .905, .186, .237], [1, .952, .188, .251], [1.34, .965, .136, .243],
    [1.7, .954, .078, .184], [2.04, .922, -.022, .072], [2.2715, .829, -.113, -.084],
  ], [
    [-1.57, .50, .28], [-1.17, .62, .405], [-.80, .67, .514], [-.38, .714, .601],
    [-.06, .718, .62], [.28, .697, .553], [.73, .696, .339], [1.031, .65, .209],
  ]);

  for (const s of [-1, 1]) {
    // The upper door skin carries air over the main side channel.
    patch(p, 'trim', 20, 4, (u, v) => {
      const z = lerp(-.91, .45, u);
      return top(s * (.72 + .129 * Math.sin(Math.PI * u) ** .65 * v), z, .007);
    });
    patch(p, 'paint', 20, 4, (u, v) => {
      const z = lerp(-.91, .45, u), k = Math.sin(Math.PI * u) ** .65;
      return top(s * (.72 + (.125 + .043 * v) * k), z, .003 + .021 * k * (1 - v));
    });
    patch(p, 'trim', 14, 4, (u, v) => side(s, -.355 + u * u * .08 * v, -.24 - .61 * u, .006));

    // The eye is a deep air opening, divided by a narrow blade. Taper it
    // to a point at the nose and blend its outer edge into the front wing.
    const eye = (u: number, v: number, off: number): P => {
      const x = .363 + .486 * u;
      const z = 2.169 - .176 * u - .033 * u * u + (.41 - v) * .386 * Math.sin(Math.PI * u) ** .57;
      return top(s * x, z, off);
    };
    patch(p, 'trim', 23, 10, (u, v) => eye(u, v, .006));
    patch(p, 'glass', 20, 4, (u, v) => eye(u, .56 + .42 * v, .010));
    patch(p, 'chrome', 20, 2, (u, v) => eye(u, .38 + .142 * v, .015), s < 0);
    patch(p, 'headlight', 20, 2, (u, v) => eye(u, .409 + .067 * v, .020), s < 0);
    for (const u of [.69, .79]) ellipsoid(p, 'headlight', eye(u, .77, .014), [.019, .009, .029], 10, 6);
    patch(p, 'trim', 1, 28, (u, v) => top(s * (.62 * Math.sqrt(1 - v ** 3) + .005 * u), 1.02 + 1.098 * v, .007));
    patch(p, 'trim', 6, 8, (u, v) => side(s, -.233 + .193 * v, 1.735 + .114 * u * (1 - v ** 3) - .034 * v, .006));
    patch(p, 'amber', 6, 2, (u, v) => side(s, -.048 + .037 * v - .013 * u, 1.68 + .154 * u, .010), s > 0);
    // Twin nose inlets and their dividing strakes.
    patch(p, 'trim', 18, 5, (u, v) => front(s * .731 * u, -.412 + .148 * v - .044 * u ** 6 + .039 * Math.sin(Math.PI * u), .006));
    patch(p, 'trim', 22, 2, (u, v) => front(s * .839 * u, -.39 + .016 * u ** 4 - .044 * v, .014 + .018 * v));
    patch(p, 'glass', 12, 2, (u, v) => front(s * (.28 + .419 * u), -.382 + .033 * u - .018 * v, .022));
    patch(p, 'trim', 4, 4, (u, v) => front(s * (.281 + .081 * v + .023 * u), -.389 + .162 * v, .019));

    // Dark engine cover with a raised, tapered buttress on either side.
    patch(p, 'glass', 12, 14, (u, v) => top(s * u * lerp(.592, .43, v), -1.21 - .803 * v, .008));
    patch(p, 'paint', 8, 20, (u, v) => {
      const x = lerp(.479, .739, v) + .114 * u;
      return top(s * x, -.862 - 1.079 * v, .003 + .152 * (1 - v) ** 2 * Math.sin(Math.PI * u));
    });
    for (let i = 0; i < 7; i++) patch(p, 'trim', 6, 1, (u, v) => top(s * .35 * u, -1.55 - i * .061 - .028 * v, .011 + .014 * v));

    // The tail lamps sweep out over the air outlets. Their surrounding mesh
    // follows the same wrap as the rear apron, right through to the corners.
    const lamp = (u: number) => .141 + .045 * Math.sin(Math.PI * u * .87) - .024 * u ** 4;
    const vent = (u: number, v: number, off: number) => {
      const x = .84 * u;
      const low = -.065 + .031 * Math.cos(2 * Math.PI * u) + .12 * u ** 6;
      return rear(s * x, lerp(low, lamp(u) + .018, v), off);
    };
    patch(p, 'trim', 26, 6, (u, v) => vent(u, v, .006));
    for (let i = 0; i < 17; i++) for (const skew of [-1, 1]) {
      patch(p, 'rubber', 1, 5, (u, v) => vent(.047 + .056 * i + .005 * u + skew * .044 * (2 * v - 1), v, .009), s > 0);
    }
    patch(p, 'taillight', 24, 2, (u, v) => {
      const t = .26 + .717 * u;
      return rear(s * .84 * t, lamp(t) + .022 * (v - .5), .014);
    }, s > 0);
    outlet(p, rear(s * .377, .041, .031), .074);
    patch(p, 'trim', 24, 6, (u, v) => rear(s * .854 * u, -.432 + v * (.311 - .061 * u * u) + .036 * u ** 6, .007));
    patch(p, 'glass', 18, 2, (u, v) => rear(s * .746 * u, -.274 + .032 * v - .011 * u, .013));
    patch(p, 'taillight', 12, 2, (u, v) => rear(s * (.403 + .226 * u), -.239 + .034 * v - .012 * u, .014), s > 0);
    for (const x of [.189, .422, .668]) p.box('trim', [.017, .126, .407], [s * x, -.394, rear(x, -.38)[2] + .168]);
  }

  // Airbrake, in its low deployed position, with a curved trailing edge.
  const wing = (u: number, v: number, off: number): P => {
    const x = 2 * u - 1;
    return [.875 * x, .338 + .031 * x * x + .024 * v - off, -1.924 - .327 * v + .123 * x ** 4];
  };
  for (const off of [0, .027]) patch(p, off ? 'trim' : 'paint', 32, 2, (u, v) => wing(u, v, off));
  for (const edge of [0, 1]) {
    patch(p, 'paint', 32, 1, (u, v) => wing(u, edge, .027 * v));
    patch(p, 'paint', 2, 1, (u, v) => wing(edge, u, .027 * v));
    // The support meets the underside without projecting through the wing.
    const x = edge ? .52 : -.52;
    const support = (px: number, chord: number, v: number): P => {
      const [, h, z] = wing(.5 + px / 1.75, chord, .025);
      return [px, lerp(top(px, z + .04)[1] - .005, h, v), z + .04 * (1 - v)];
    };
    for (const sign of [-1, 1]) {
      patch(p, 'trim', 4, 1, (u, v) => support(x + sign * .019, .18 + .37 * u, v));
      patch(p, 'trim', 1, 1, (u, v) => support(x + .038 * (u - .5), .365 + .185 * sign, v));
    }
  }
  p.box('taillight', [.264, .014, .012], [0, .35, -2.252]);
  p.box('trim', [.324, .075, .017], [0, .111, -2.284]);
  p.box('trim', [.34, .18, .128], [0, -.23, -2.241]);
  p.box('trim', [.335, .178, .070], [0, -.27, 2.26]);
  ellipsoid(p, 'chrome', top(0, 2.078, .008), [.054, .009, .029], 12, 5);
  return p.finish();
}

export const create720SWheelGeometry = (side: number, front: boolean) => mclarenWheel('mclaren-720s', side, front);
