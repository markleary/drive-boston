import * as THREE from 'three';
import {geometryParts, type VehicleSurface} from './car.ts';
export type P=[number,number,number];
export type Parts=ReturnType<typeof geometryParts>;

/** A curved panel with shared normals. Mirrored bodywork needs reversed winding. */
export function patch(parts:Parts, material:VehicleSurface, columns:number, rows:number, point:(u:number,v:number)=>P, reverse=false) {
  const vertices:number[] = [], indices:number[] = [];
  for (let j=0;j<=rows;j++) for (let i=0;i<=columns;i++) vertices.push(...point(i/columns,j/rows));
  for (let j=0;j<rows;j++) for (let i=0;i<columns;i++) {
    const a=j*(columns+1)+i, b=a+columns+1;
    if (reverse) indices.push(a,b,a+1,a+1,b,b+1);
    else indices.push(a,a+1,b,a+1,b+1,b);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  g.setIndex(indices); g.computeVertexNormals(); parts.add(material,g);
}

export function ellipsoid(p:Parts,surface:VehicleSurface,center:P,size:P,columns=16,rows=8){const g=new THREE.SphereGeometry(1,columns,rows);g.scale(...size);g.translate(...center);p.add(surface,g);}
export function exhaust(p:Parts,x:number,y:number,z:number,r=.065){
  const tube=new THREE.CylinderGeometry(r,r,.15,24,1,true);tube.rotateX(Math.PI/2);tube.translate(x,y,z);p.add('chrome',tube);
  const hole=new THREE.CircleGeometry(r*.84,24);hole.rotateY(Math.PI);hole.translate(x,y,z-.078);p.add('trim',hole);
}
