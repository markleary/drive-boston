import * as THREE from 'three';
import {registerContextTexture} from './context-resources.ts';
import type {PhysicsVehicleState} from '../physics/vehicle.ts';
import {PLAYER_CARS} from '../simulation/player-cars.ts';

// Cover the local fleet and most of the fog range around the observer.
const CELL_SIZE=24, GRID_SIZE=80, SLOTS=16;
const BEAM_LENGTH=36, BEAM_SPREAD=.115, BEAM_EDGE=.8, BEAM_HEIGHT=1.4;
const headlightShaders=new WeakMap<THREE.Material,(material:THREE.Material,highway?:boolean)=>void>();

/** Keep the same lighting on alternate finishes and polygon-offset deck materials. */
export function inheritRoadHeadlights(source:THREE.Material|undefined,target:THREE.Material,highway=false){
  if(source)headlightShaders.get(source)?.(target,highway);
}

/** Project the fleet's low beams onto the visible pavement. Each fragment
 * checks only beams crossing its cell, with no extra scene lights or draws. */
export function createRoadHeadlights(fleet:number){
  // Cell texels hold one-based ids in a byte, so at most 255 beams are drawn a frame: the cars added first (the fleet
  // adds them in its own order), each given the next id. A beam that reaches no cell of the grid takes none.
  const capacity=Math.min(255,fleet);let next=0;
  const cells=new Uint8Array(GRID_SIZE*GRID_SIZE*SLOTS);
  const counts=new Uint8Array(GRID_SIZE*GRID_SIZE);
  const poses=new Float32Array(capacity*3*4);
  // Cell texels pack four one-based fleet indices. Zero ends the list.
  const cellTexture=new THREE.DataTexture(cells,GRID_SIZE*SLOTS/4,GRID_SIZE);
  const poseTexture=new THREE.DataTexture(poses,3,capacity,THREE.RGBAFormat,THREE.FloatType);
  const origin=new THREE.Vector2();
  const enabled={value:false};
  // The player's tyre contact plane, with the footprint in the two axes' w
  // components. A negative origin.w disables it when riding or overturned.
  const playerOrigin=new THREE.Vector4(0,0,0,-1),playerRight=new THREE.Vector4(),playerForward=new THREE.Vector4();
  const playerCovered={value:false};
  const orientation=new THREE.Matrix4(),rotation=new THREE.Quaternion();
  const upload=()=>{cellTexture.needsUpdate=true;poseTexture.needsUpdate=true;};
  upload();

  function apply(material:THREE.Material,highway=false){
    headlightShaders.set(material,apply);
    registerContextTexture(material,cellTexture);
    registerContextTexture(material,poseTexture);
    material.onBeforeCompile=shader=>{
      shader.uniforms.roadHeadlightsEnabled=enabled;
      // The eight nearest lights shade the car, rails and individual pools.
      // Keep the lanes legible between masts and beyond those pools.
      shader.uniforms.highwayFill={value:highway ? .22 : 0};
      shader.uniforms.roadHeadlightCells={value:cellTexture};
      shader.uniforms.roadHeadlightPoses={value:poseTexture};
      shader.uniforms.roadHeadlightOrigin={value:origin};
      shader.uniforms.playerOrigin={value:playerOrigin};
      shader.uniforms.playerRight={value:playerRight};
      shader.uniforms.playerForward={value:playerForward};
      shader.uniforms.playerCovered=playerCovered;
      shader.vertexShader='varying vec3 vHeadlightRoadPosition;\n'+shader.vertexShader.replace('#include <project_vertex>',`
        #include <project_vertex>
        vec4 roadPosition=vec4(transformed,1.0);
        #ifdef USE_BATCHING
          roadPosition=batchingMatrix*roadPosition;
        #endif
        #ifdef USE_INSTANCING
          roadPosition=instanceMatrix*roadPosition;
        #endif
        vHeadlightRoadPosition=(modelMatrix*roadPosition).xyz;
      `);
      shader.fragmentShader=`
        varying vec3 vHeadlightRoadPosition;
        uniform bool roadHeadlightsEnabled;
        uniform float highwayFill;
        uniform sampler2D roadHeadlightCells;
        uniform highp sampler2D roadHeadlightPoses;
        uniform vec2 roadHeadlightOrigin;
        uniform vec4 playerOrigin, playerRight, playerForward;
        uniform bool playerCovered;

        float lowBeam(float along,float across,float height){
          float edge=${BEAM_EDGE}+along*${BEAM_SPREAD};
          float beam=1.0-smoothstep(edge*0.25,edge,across);
          float falloff=smoothstep(0.0,4.0,along)*(1.0-smoothstep(8.0,${BEAM_LENGTH}.0,along));
          return beam*falloff*(1.0-smoothstep(0.35,${BEAM_HEIGHT},height));
        }

        float roadHeadlightIrradiance(vec3 position) {
          ivec2 cell=ivec2(floor(position.xz/${CELL_SIZE}.0-roadHeadlightOrigin));
          if(any(lessThan(cell,ivec2(0)))||any(greaterThanEqual(cell,ivec2(${GRID_SIZE})))) return 0.0;
          float light=0.0;
          ivec4 ids;
          for(int slot=0;slot<${SLOTS};slot++){
            if(slot%4==0) ids=ivec4(texelFetch(roadHeadlightCells,ivec2(cell.x*${SLOTS/4}+slot/4,cell.y),0)*255.0+0.5);
            int id=ids[slot%4]-1;
            if(id<0) break;
            vec4 nose=texelFetch(roadHeadlightPoses,ivec2(0,id),0);
            vec3 forward=texelFetch(roadHeadlightPoses,ivec2(1,id),0).xyz;
            vec3 right=texelFetch(roadHeadlightPoses,ivec2(2,id),0).xyz;
            vec3 delta=position-nose.xyz;
            float along=dot(delta,forward);
            if(along<=0.0||along>=${BEAM_LENGTH}.0) continue;
            // The footprint follows the car's road plane. A stacked road
            // or tunnel ceiling must not pick up the beam through the deck.
            float height=abs(dot(delta,cross(forward,right)));
            if(height>=${BEAM_HEIGHT}) continue;
            float across=abs(abs(dot(delta,right))-nose.w);
            light+=lowBeam(along,across,height);
          }
          return light;
        }
      `+shader.fragmentShader.replace('#include <opaque_fragment>',`
        if(roadHeadlightsEnabled){
          float headlight=roadHeadlightIrradiance(vHeadlightRoadPosition);
          outgoingLight+=diffuseColor.rgb*(vec3(2.5,2.32,2.02)*headlight+vec3(1.0,0.82,0.63)*highwayFill);
        }
        // Project onto the pavement itself. A shadow card could clip the
        // crown, float beside a crest or follow the car through a jump.
        vec3 toRoad=vHeadlightRoadPosition-playerOrigin.xyz;
        bool lampsOn=roadHeadlightsEnabled || playerCovered;
        if(playerOrigin.w>=0.0 && dot(toRoad,toRoad)<(lampsOn?1681.0:36.0)){
          float x=abs(dot(toRoad,playerRight.xyz)), z=dot(toRoad,playerForward.xyz);
          float height=abs(dot(toRoad,cross(playerForward.xyz,playerRight.xyz)));
          if(lampsOn && z>playerForward.w){
            // The player also has real spots for nearby objects. Carry their
            // footprint down the road and keep it visible in hood view.
            float light=lowBeam(z-playerForward.w,abs(x-0.68*playerRight.w),height);
            outgoingLight+=diffuseColor.rgb*vec3(1.85,1.73,1.52)*light;
          }
          if(abs(z)<playerForward.w+1.4 && x<2.0){
            float contact=1.0-smoothstep(0.07,0.52,height);
            vec2 edge=vec2(x,abs(z))-vec2(playerRight.w,playerForward.w);
            float rim=length(max(edge+0.32,vec2(0.0)));
            outgoingLight*=1.0-0.56*contact*(1.0-smoothstep(0.0,0.72,rim));
            if(lampsOn && z < -playerForward.w){
              vec2 spill=vec2((x-0.68*playerRight.w)*1.4, -z-playerForward.w-0.32);
              float tail=1.0-smoothstep(0.0,1.0,dot(spill,spill));
              outgoingLight+=diffuseColor.rgb*vec3(0.48,0.014,0.007)*tail*contact*playerOrigin.w;
            }
          }
        }
        #include <opaque_fragment>
      `);
    };
  }

  return {
    apply,
    setPlayer(state:PhysicsVehicleState|null,covered=false){
      playerOrigin.w=-1;
      playerCovered.value=covered;
      if(!state)return;
      const e=orientation.makeRotationFromQuaternion(rotation.copy(state.rotation)).elements;
      if(e[5]<.7)return;
      const car=PLAYER_CARS[state.carId];
      const drop=.08+(car.wheelRadius+car.rearWheelRadius)*.5+
        (state.suspension[0]+state.suspension[1]+state.suspension[2]+state.suspension[3])*.25;
      playerOrigin.set(state.x-drop*e[4],state.y-drop*e[5],state.z-drop*e[6],state.braking?1:.18);
      playerRight.set(e[0],e[1],e[2],state.halfWidth);
      playerForward.set(e[8],e[9],e[10],state.halfLength);
    },
    setNight(night:boolean){
      // Publish the last simulation step even when the settings menu is paused.
      if(night&&!enabled.value)upload();
      enabled.value=night;
    },
    beginFrame(x:number,z:number){
      origin.set(Math.floor(x/CELL_SIZE)-GRID_SIZE/2,Math.floor(z/CELL_SIZE)-GRID_SIZE/2);
      counts.fill(0);
      cells.fill(0);
      next=0;
    },
    add(matrix:THREE.Matrix4,halfLength:number,width:number){
      const [rx,ry,rz,,ux,uy,uz,,fx,fy,fz,,x,y,z]=matrix.elements;
      if(uy<.7)return; // overturned cars aren't aimed at the pavement
      const noseX=x+fx*halfLength,noseZ=z+fz*halfLength,spacing=width*.35;

      const nearWidth=spacing+BEAM_EDGE,farWidth=nearWidth+BEAM_LENGTH*BEAM_SPREAD;
      const tipX=noseX+fx*BEAM_LENGTH,tipZ=noseZ+fz*BEAM_LENGTH;
      const paddingX=Math.abs(ux)*BEAM_HEIGHT,paddingZ=Math.abs(uz)*BEAM_HEIGHT;
      const nearX=Math.abs(rx)*nearWidth+paddingX,nearZ=Math.abs(rz)*nearWidth+paddingZ;
      const farX=Math.abs(rx)*farWidth+paddingX,farZ=Math.abs(rz)*farWidth+paddingZ;
      const left=Math.max(0,Math.floor(Math.min(noseX-nearX,tipX-farX)/CELL_SIZE)-origin.x);
      const right=Math.min(GRID_SIZE-1,Math.floor(Math.max(noseX+nearX,tipX+farX)/CELL_SIZE)-origin.x);
      const top=Math.max(0,Math.floor(Math.min(noseZ-nearZ,tipZ-farZ)/CELL_SIZE)-origin.y);
      const bottom=Math.min(GRID_SIZE-1,Math.floor(Math.max(noseZ+nearZ,tipZ+farZ)/CELL_SIZE)-origin.y);
      if(left>right||top>bottom||next>=capacity)return;
      const id=next++;
      poses.set([noseX,y+fy*halfLength,noseZ,spacing,fx,fy,fz,0,rx,ry,rz,0],id*12);
      for(let row=top;row<=bottom;row++)for(let col=left;col<=right;col++){
        const cell=row*GRID_SIZE+col,slot=counts[cell];
        if(slot===SLOTS)continue;
        cells[cell*SLOTS+slot]=id+1;
        counts[cell]++;
      }
    },
    endFrame(){if(enabled.value)upload();},
  };
}

export type RoadHeadlights=ReturnType<typeof createRoadHeadlights>;
