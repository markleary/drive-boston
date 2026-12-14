import * as THREE from 'three';

const across=new THREE.Vector3(),up=new THREE.Vector3();

/** Cover the detailed city out to the fog line during high-quality flight.
 * Moving the light back is essential: widening only the orthographic bounds
 * leaves part of that ground behind the shadow camera's near plane. */
export function updateSunShadow(sun:THREE.DirectionalLight,position:THREE.Vector3,groundY:number,direction:THREE.Vector3,flightShadows=false){
  const altitude=Math.max(0,position.y-groundY);
  const extent=flightShadows?1100:Math.max(105,Math.min(330,105+altitude*.72));
  const far=flightShadows?3600:1100;
  sun.target.position.set(position.x,groundY,position.z);
  sun.position.copy(direction);
  if(flightShadows)sun.position.setLength(1800);
  sun.position.add(sun.target.position);
  const camera=sun.shadow.camera;
  if(Math.abs(camera.right-extent)>2||camera.far!==far){
    camera.left=camera.bottom=-extent;camera.right=camera.top=extent;camera.far=far;
  }
  // Snap in the two axes of the shadow camera, not world X/Z. A static
  // kerb or window then always covers the same fractions of its texels
  // as the car moves, even up a hill. Leave the sunlight direction and
  // the flight frustum intact. View offsets are measured from the top left.
  const {x:width,y:height}=sun.shadow.mapSize;
  across.crossVectors(camera.up,direction).normalize();
  up.crossVectors(direction,across).normalize();
  const x=sun.target.position.dot(across)*width/(camera.right-camera.left);
  const y=sun.target.position.dot(up)*height/(camera.top-camera.bottom);
  camera.setViewOffset(width,height,Math.round(x)-x,y-Math.round(y),width,height);
}
