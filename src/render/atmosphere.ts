import * as THREE from 'three';
import type { LightingMode } from '../types';
import { seeded } from './materials.ts';

// One light rig per time of day. The horizon is also the colour the city
// fades to, including in the water and vehicle reflection captures.
export const LIGHTING = {
  golden: {
    direction: [-410, 168, 239], direct: 0xffcb8d, sun: 4.05,
    sky: 0xc2ddff, ground: 0xb79681, fill: 1.55, environment: .34, exposure: 1,
    horizon: 0xd7b69d, zenith: 0x2364ac, cloud: 0xffc99d, shade: 0x9c99ad,
  },
  day: {
    direction: [-200, 570, -240], direct: 0xfff5e7, sun: 3.42,
    sky: 0xc5dfff, ground: 0xb6a898, fill: 1.65, environment: .36, exposure: .97,
    horizon: 0xa9c4dd, zenith: 0x185ba4, cloud: 0xfffbf0, shade: 0x91afce,
  },
  night: {
    direction: [364, 148, -230], direct: 0x94baff, sun: .31,
    sky: 0x9bc2ff, ground: 0xb88b7b, fill: .42, environment: .38, exposure: 1.12,
    horizon: 0x383747, zenith: 0x0a142a, cloud: 0x455574, shade: 0x262a43,
  },
} as const;

/** A periodic density field baked once. Mip filtering keeps small clouds
 * stable near the horizon. No per-frame noise generation or cloud geometry. */
function cloudTexture(mobile: boolean) {
  const size = mobile ? 256 : 512, random = seeded(8597);
  const density = new Float32Array(size * size);
  const fade = (t: number) => t * t * (3 - 2 * t);
  let weight = .5;
  for (let cells = 5; cells < size; cells *= 2) {
    const lattice = Float32Array.from({ length: cells * cells }, () => random() - .5);
    for (let y = 0; y < size; y++) {
      const v = y * cells / size, row = Math.floor(v), fy = fade(v - row);
      const a = row * cells, b = ((row + 1) % cells) * cells;
      for (let x = 0; x < size; x++) {
        const u = x * cells / size, col = Math.floor(u), right = (col + 1) % cells, fx = fade(u - col);
        const lo = lattice[a + col] * (1 - fx) + lattice[a + right] * fx;
        const hi = lattice[b + col] * (1 - fx) + lattice[b + right] * fx;
        density[y * size + x] += (lo * (1 - fy) + hi * fy) * weight;
      }
    }
    weight *= .61;
  }
  const bytes = Uint8ClampedArray.from(density, v => (v + .5) * 255);
  const texture = new THREE.DataTexture(new Uint8Array(bytes.buffer), size, size, THREE.RedFormat);
  texture.name = 'Cloud density';
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

export function createAtmosphere(mobile = false) {
  const uniforms = {
    horizon: { value: new THREE.Color() }, zenith: { value: new THREE.Color() },
    cloudLight: { value: new THREE.Color() }, cloudShade: { value: new THREE.Color() },
    sunDirection: { value: new THREE.Vector3() }, night: { value: false },
    showDisc: { value: true }, time: { value: 0 }, clouds: { value: cloudTexture(mobile) },
    detailed: { value: !mobile },
  };
  const material = new THREE.ShaderMaterial({
    name: 'Harbor sky', uniforms, side: THREE.BackSide, depthWrite: false,
    // Use rotation only so the view and all six probe faces see the same sky.
    vertexShader: /* glsl */`
      varying vec3 ray;
      void main() {
        ray = position;
        gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0)).xyww;
      }`,
    fragmentShader: /* glsl */`
      varying vec3 ray;
      uniform vec3 horizon, zenith, cloudLight, cloudShade, sunDirection;
      uniform sampler2D clouds;
      uniform float time;
      uniform bool night, showDisc, detailed;
      void main() {
        vec3 dir = normalize(ray);
        float height = max(dir.y, 0.0);
        float angle = length(dir - sunDirection);
        float haze = exp(-height * 5.0);
        vec3 sky = mix(zenith, horizon, haze);
        vec3 light = cloudLight * (night ? 0.85 : 1.55);
        sky += light * (0.52 * exp(-angle * 3.6) + 0.75 * exp(-angle * 18.0));

        // Project onto a low bank and a higher, wind-stretched layer. A
        // second sample towards the sun picks out sunlit cloud edges.
        vec2 wind = time * vec2(0.00041, -0.00021);
        vec2 uv = dir.xz * 0.17 / (height + 0.065) + wind;
        float density = texture2D(clouds, uv).r;
        float upSun = texture2D(clouds, uv + sunDirection.xz * 0.037).r;
        if (detailed) {
          density += 0.32 * (texture2D(clouds, uv.yx * 3.7 + wind).r - 0.5);
          float cirrus = texture2D(clouds, uv * vec2(0.6, 2.4) - 0.8 * wind).r;
          sky = mix(sky, light, smoothstep(0.46, 0.78, cirrus) * 0.23 * (1.0 - haze));
        }
        float cloud = smoothstep(0.52, 0.72, density) * smoothstep(0.015, 0.22, height);
        float bright = clamp(0.92 - upSun * 0.95 + (density - upSun) * 1.7, 0.0, 1.0);
        vec3 bank = mix(cloudShade, light, bright) + light * exp(-angle * 4.0) * (1.0 - cloud);
        sky = mix(sky, bank, cloud * 0.9);

        // Keep the disc out of PMREM. Radiance in the main view is bounded
        // so a low sun never blooms across an entire street.
        float radius = night ? 0.011 : 0.008;
        float edge = max(fwidth(angle), 0.0007);
        float disc = 1.0 - smoothstep(radius - edge, radius + edge, angle);
        if (showDisc) {
          vec3 discLight = vec3(5.0, 4.2, 3.2);
          if (night) {
            vec2 lunar = (dir.xy - sunDirection.xy) / radius;
            float albedo = texture2D(clouds, vec2(0.24, 0.12) + lunar * 0.21).r;
            float limb = 1.0 - 0.52 * smoothstep(0.61, 1.0, angle / radius);
            discLight = vec3(1.4, 1.6, 1.9) * limb * (0.38 + 1.45 * albedo);
          }
          sky += discLight * disc * (1.0 - cloud);
        }
        // The mobile sky-only environment needs a dim lower hemisphere.
        sky *= mix(1.0, 0.16, smoothstep(0.0, 0.28, -dir.y));
        gl_FragColor = vec4(sky, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.BoxGeometry(), material);
  sky.name = 'Harbor sky';
  sky.userData.noAO = true;
  sky.frustumCulled = false;
  sky.renderOrder = 1000; // shade only pixels left uncovered by opaque scenery
  function setLighting(mode: LightingMode, direction: THREE.Vector3) {
    const p = LIGHTING[mode];
    uniforms.horizon.value.set(p.horizon);
    uniforms.zenith.value.set(p.zenith);
    uniforms.cloudLight.value.set(p.cloud);
    uniforms.cloudShade.value.set(p.shade);
    uniforms.sunDirection.value.copy(direction).normalize();
    uniforms.night.value = mode === 'night';
  }
  return { sky, uniforms, setLighting };
}
