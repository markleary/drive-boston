import * as THREE from 'three';
import { STREET_LIGHT } from '../simulation/highway-lighting.ts';
import { spatialInstances } from './spatial-batches.ts';

/** Cast metal and opal glass each use one instanced draw per cell. Profiles
 * are in metres above the foot, with the light inside the glass envelope. */
export function streetLamps(positions: THREE.Vector3[], iron: THREE.Material, glass: THREE.Material, mobile = false) {
  if (!positions.length) return [];
  const profile = (points: [number,number][], sides: number) =>
    new THREE.LatheGeometry(points.map(([r,y]) => new THREE.Vector2(r,y)), sides);
  const post = profile(mobile ? [
    [.16,0], [.14,.55], [.085,.66], [.053,5.14], [.15,5.25], [.15,5.32],
  ] : [
    [.18,0], [.18,.21], [.135,.25], [.135,.7], [.084,.81],
    [.054,5.03], [.086,5.15], [.17,5.24], [.17,5.33],
  ], mobile ? 5 : 6);
  const y = STREET_LIGHT.rise;
  const lantern = profile(mobile ? [
    [.125,y-.3], [.24,y-.05], [.195,y+.14], [0,y+.22],
  ] : [
    [.125,y-.3], [.225,y-.105], [.24,y+.025], [.195,y+.14], [0,y+.22],
  ], mobile ? 7 : 8);
  const poles = new THREE.InstancedMesh(post,iron,positions.length);
  const bulbs = new THREE.InstancedMesh(lantern,glass,positions.length);
  const matrix = new THREE.Matrix4();
  positions.forEach((p,i) => {
    matrix.makeTranslation(p.x,p.y,p.z);
    poles.setMatrixAt(i,matrix); bulbs.setMatrixAt(i,matrix);
  });
  poles.castShadow = true; poles.receiveShadow = bulbs.receiveShadow = true;
  poles.name = 'Lamp poles'; bulbs.name = 'Lamp globes';
  return [...spatialInstances(poles,500), ...spatialInstances(bulbs,500)];
}
