import * as THREE from 'three';

/** Coordinates in the survey shell are already world metres. The north
 * pylon is the origin, the south pylon 222.8 m along the span. The same
 * shell extends another two kilometres up the Charlestown viaduct. */
function zakimFinish(source:THREE.Material,night:THREE.IUniform<boolean>){
  const finish=source.clone();
  finish.name='Zakim architectural lighting';
  // Cloning a material doesn't copy its shader hooks (the roof's gravel).
  finish.customProgramCacheKey=()=>source.customProgramCacheKey()+'-zakim';
  finish.onBeforeCompile=(shader,renderer)=>{
    source.onBeforeCompile(shader,renderer);
    shader.uniforms.zakimNight=night;
    shader.vertexShader='varying vec4 vZakim;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vec2 delta=position.xz-vec2(868.5,-2156.0);
      vec2 axis=vec2(0.662467,0.749091);
      vZakim=vec4(dot(delta,axis),dot(delta,vec2(axis.y,-axis.x)),position.y,abs(dot(normal.xz,axis)));
    `);
    // The soffit has faces over 150 m long. Evaluate the light between
    // vertices so the pools follow the fixtures, not the triangulation.
    shader.fragmentShader=`
      uniform bool zakimNight;
      varying vec4 vZakim;
      vec3 zakimLight(){
        float along=vZakim.x, across=vZakim.y, h=vZakim.z;
        float span=1.0-smoothstep(205.0,226.0,abs(along-111.4));
        if(span<=0.0 || across < -28.0 || across > 39.0) return vec3(0.0);
        // The deck falls gently, then drops steeply to the tunnel. Relate
        // the anchors and light wells to its surface on both approaches.
        float deck=32.4-0.004*max(0.0,along-60.0)-0.079*max(0.0,along-230.0);
        float rise=h-deck;
        float tower=min(abs(along),abs(along-222.8));
        float pier=1.0-smoothstep(3.0,5.0,tower);
        // Soft violet cones on the soffit. The cantilever's outer girder
        // stands a full deck depth above the main girders.
        float lamp=abs(mod(along+9.0,18.0)-9.0);
        float pool=1.0-smoothstep(0.0,8.0,lamp);
        float rim=smoothstep(9.0,20.0,abs(across-1.8));
        float girder=rise-(across>27.0?3.6:0.0);
        float wash=smoothstep(-6.0,-3.8,girder)*(1.0-smoothstep(-3.8,0.5,girder));
        float edge=(0.12+0.88*rim)*(0.17+0.83*pool);
        vec3 light=vec3(0.21,0.003,1.25)*wash*edge;
        // The tower legs and obelisks each have their own upward falloff.
        // Leave the side faces in shadow to keep the A shape in relief.
        float leg=1.0-smoothstep(27.0,59.0,h);
        float crown=smoothstep(60.0,71.0,h)*(1.0-smoothstep(71.0,101.0,h));
        float face=0.18+0.82*vZakim.w;
        vec3 concrete=vec3(0.18,0.006,1.1)*(0.13+leg+0.72*crown)*face;
        concrete+=vec3(0.12,0.04,0.26)*face*(leg*leg+crown*crown);
        light+=concrete*pier*smoothstep(7.0,24.0,h);
        // The stays pick up the strongest violet at their deck anchors.
        float stay=smoothstep(0.6,2.5,rise)*(1.0-pier)*(1.0-smoothstep(24.0,27.0,across));
        light+=vec3(0.155,0.01,0.86)*stay*(0.34+0.66*vZakim.w)*(1.0-0.85*smoothstep(32.0,82.0,h));
        // Recessed lights on the faces of the barriers, below the cables.
        float rail=1.0-smoothstep(0.1,0.35,vZakim.w);
        float lens=1.0-smoothstep(0.3,0.55,lamp);
        float glow=1.0-smoothstep(0.0,3.0,lamp);
        light+=rail*vec3(1.0,0.71,0.41)*(2.2*lens*(1.0-smoothstep(0.045,0.10,abs(rise-0.72)))
          +0.13*glow*(1.0-smoothstep(0.0,1.0,abs(rise-0.45))));
        return light*span;
      }
    `+shader.fragmentShader.replace('#include <opaque_fragment>',`
      if(zakimNight) outgoingLight+=zakimLight();
      #include <opaque_fragment>
    `);
  };
  return finish;
}

/** Share both finishes across tile evictions. The same switch also reaches a
 * shell that first streams in after the player has already selected Night. */
export function createZakimLighting(){
  const night={value:false},finishes=new Map<THREE.Material,THREE.Material>();
  return {
    setNight(on:boolean){night.value=on;},
    finish(source:THREE.Material){
      let material=finishes.get(source);
      if(!material){material=zakimFinish(source,night);finishes.set(source,material);}
      return material;
    },
  };
}
