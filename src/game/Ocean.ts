import * as THREE from 'three';
import { WAVE_COUNT, WaveField, type WaveComponent } from './waves';
import { makeSprayTexture } from './boats/boatTextures';

const VERT = /* glsl */ `
precision highp float;
uniform float uTime;
uniform vec2 uCenter;
uniform vec4 uWaveA[${WAVE_COUNT}]; // dirX, dirZ, amplitude, length
uniform vec4 uWaveB[${WAVE_COUNT}]; // phase, chop, omega, unused

varying vec3 vWorldPos;
varying vec2 vBaseXZ;
varying float vWaveH;

const float TWO_PI = 6.28318530718;

float harborAtt(vec2 p) {
  float insideZ = smoothstep(25.0, 135.0, p.y);
  float outsideX = smoothstep(90.0, 155.0, abs(p.x)) * 0.35;
  return mix(0.36, 1.0, clamp(insideZ + outsideX, 0.0, 1.0));
}

void main() {
  vec2 base = position.xz + uCenter;
  vec2 disp = vec2(0.0);
  float y = 0.0;
  float distFromCenter = length(position.xz);
  float fade = (1.0 - smoothstep(2300.0, 7200.0, distFromCenter)) * harborAtt(base);
  for (int i = 0; i < ${WAVE_COUNT}; i++) {
    vec2 d = uWaveA[i].xy;
    float amp = uWaveA[i].z;
    float len = uWaveA[i].w;
    float k = TWO_PI / len;
    float th = k * dot(d, base) - uWaveB[i].z * uTime + uWaveB[i].x;
    float s = sin(th);
    float c = cos(th);
    y += amp * s * fade;
    disp += d * (uWaveB[i].y * amp * c * fade);
  }
  vec3 wp = vec3(base.x + disp.x, y, base.y + disp.y);
  vWorldPos = wp;
  vBaseXZ = base;
  vWaveH = y;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform sampler2D uSkyMap;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uDeepColor;
uniform vec3 uShallowColor;
uniform vec3 uScatterColor;
uniform float uWhitecap;
uniform float uTotalAmp;
uniform float uReflectivity;
uniform vec2 uWindDir;
uniform vec2 uHullPos;
uniform vec2 uHullFwd;
uniform vec2 uHullRight;
uniform vec2 uHullDims;
uniform float uHullSpeed;
uniform vec4 uWaveA[${WAVE_COUNT}];
uniform vec4 uWaveB[${WAVE_COUNT}]; // phase, chop, omega, unused
uniform vec3 uFogColor;
uniform float uFogDensity;

varying vec3 vWorldPos;
varying vec2 vBaseXZ;
varying float vWaveH;

const float TWO_PI = 6.28318530718;
const float PI = 3.14159265359;

float harborAtt(vec2 p) {
  float insideZ = smoothstep(25.0, 135.0, p.y);
  float outsideX = smoothstep(90.0, 155.0, abs(p.x)) * 0.35;
  return mix(0.36, 1.0, clamp(insideZ + outsideX, 0.0, 1.0));
}

vec2 equirectUv(vec3 dir) {
  float u = atan(dir.z, dir.x) * 0.15915494309 + 0.5;
  float v = asin(clamp(dir.y, -1.0, 1.0)) * 0.31830988618 + 0.5;
  return vec2(u, v);
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p = p * 2.03 + vec2(17.1, 9.2);
    a *= 0.5;
  }
  return v;
}

// Short wind ripples: analytic gradients of a small packet of travelling waves
// plus a little noise so the surface never looks tiled.
vec2 microGradient(vec2 p, float t, float fade) {
  vec2 g = vec2(0.0);
  vec2 d1 = normalize(uWindDir + vec2(0.0001, 0.0002));
  vec2 d2 = vec2(-d1.y, d1.x);
  float sp = 0.86 + 0.11 * uWhitecap;

  vec2 dd = d1;
  float k = TWO_PI / 2.35;
  g += dd * (0.019 * k * cos(k * dot(dd, p) * sp - sqrt(9.81 * k) * 1.25 * t + 0.3));

  dd = normalize(d1 + d2 * 0.68);
  k = TWO_PI / 1.41;
  g += dd * (0.012 * k * cos(k * dot(dd, p) * sp - sqrt(9.81 * k) * 1.25 * t + 1.7));

  dd = normalize(d1 - d2 * 0.85);
  k = TWO_PI / 0.86;
  g += dd * (0.0072 * k * cos(k * dot(dd, p) * sp - sqrt(9.81 * k) * 1.25 * t + 4.1));

  dd = normalize(d1 * 0.55 + d2);
  k = TWO_PI / 0.52;
  g += dd * (0.0042 * k * cos(k * dot(dd, p) * (sp + 0.08) - sqrt(9.81 * k) * 1.25 * t + 2.2));

  dd = normalize(d1 * 0.4 - d2);
  k = TWO_PI / 0.33;
  g += dd * (0.0026 * k * cos(k * dot(dd, p) * (sp + 0.14) - sqrt(9.81 * k) * 1.25 * t + 5.0));

  vec2 np = p * 1.7 + vec2(t * 0.11, -t * 0.07);
  g += (vec2(vnoise(np), vnoise(np + 31.7)) - 0.5) * 0.024;
  return g * fade * 1.1;
}

void main() {
  float att = harborAtt(vBaseXZ);
  float fade = (1.0 - smoothstep(2300.0, 7200.0, length(cameraPosition.xz - vWorldPos.xz))) * att;

  // Analytic normal from the same six Gerstner components as the vertex stage.
  float dhdx = 0.0;
  float dhdz = 0.0;
  for (int i = 0; i < ${WAVE_COUNT}; i++) {
    vec2 d = uWaveA[i].xy;
    float amp = uWaveA[i].z;
    float len = uWaveA[i].w;
    float k = TWO_PI / len;
    float th = k * dot(d, vBaseXZ) - uWaveB[i].z * uTime + uWaveB[i].x;
    float steep = amp * k * cos(th) * fade;
    dhdx += d.x * steep;
    dhdz += d.y * steep;
  }

  float dist = length(cameraPosition - vWorldPos);
  float detailFade = 1.0 - smoothstep(30.0, 520.0, dist);
  vec2 micro = microGradient(vBaseXZ, uTime, detailFade);
  // Low-frequency slopes are slightly exaggerated in the shading normal. This is the
  // classic "normal exaggeration" trick: geometry stays physical, light responds richly.
  vec3 N = normalize(vec3(-(dhdx * 1.36 + micro.x), 1.0, -(dhdz * 1.36 + micro.y)));
  vec3 V = normalize(cameraPosition - vWorldPos);
  float NdotV = max(dot(N, V), 0.0);
  vec3 L = normalize(uSunDir);
  float sunDiff = max(dot(N, L), 0.0);

  float crestNorm = clamp(vWaveH / max(uTotalAmp, 0.05) * 0.5 + 0.5, 0.0, 1.0);
  float slope = length(vec2(dhdx, dhdz));
  float steepNorm = smoothstep(0.055, 0.4, slope);
  float hueShift = 0.5 + 0.5 * sin(vBaseXZ.x * 0.045 + vBaseXZ.y * 0.038 + uTime * 0.07 + sin(vBaseXZ.y * 0.021) * 2.0);

  // Fresnel reflection of the real HDRI sky.
  float fres = 0.026 + 0.78 * pow(1.0 - NdotV, 4.6);
  vec3 R = reflect(-V, N);
  R.y = max(R.y, 0.012);
  R = normalize(R);
  float lod = 0.85 + 1.05 * (1.0 - NdotV) + 0.3 * smoothstep(80.0, 1200.0, dist);
  vec3 skyRefl = textureLod(uSkyMap, equirectUv(R), lod).rgb * vec3(0.8, 0.9, 1.0);

  // Water body: depth colour lit by the sun-facing wave slopes and translucent crests.
  vec3 zenith = textureLod(uSkyMap, equirectUv(vec3(0.0, 1.0, 0.0)), 5.0).rgb;
  float ambient = clamp(dot(zenith, vec3(0.299, 0.587, 0.114)), 0.25, 1.5);
  float lightMix = clamp(0.22 + 0.58 * sunDiff + 0.34 * crestNorm, 0.0, 1.0);
  vec3 body = mix(uDeepColor, uShallowColor, lightMix * (0.62 + 0.38 * hueShift));
  body *= 0.5 + 0.85 * sunDiff + 0.24 * ambient;

  float towardSun = pow(clamp(dot(V, L) * 0.5 + 0.5, 0.0, 1.0), 3.2);
  float crestLight = smoothstep(0.46, 0.95, crestNorm);
  float sss = towardSun * crestLight * (0.48 + 0.42 * steepNorm) + crestLight * 0.075 + (1.0 - NdotV) * crestLight * 0.06;
  body += uScatterColor * sss;

  vec3 col = body * (1.0 - fres) + skyRefl * fres;

  // Sun sheen, tight wave-facet glints and a broader reflection path toward the sun.
  vec3 H = normalize(V + L);
  float NdotH = max(dot(N, H), 0.0);
  float sheen = pow(NdotH, 18.0) * 0.1 + pow(NdotH, 90.0) * 0.65;
  float glint = pow(NdotH, 700.0) * 7.0 + pow(NdotH, 1600.0) * 26.0;
  float sunSide = smoothstep(-0.08, 0.28, dot(R, L));
  col += uSunColor * (sheen * 0.42 + glint * (0.32 + 0.68 * hueShift)) * (0.5 + 0.5 * sunSide);
  float path = pow(max(dot(R, L), 0.0), 90.0);
  col += uSunColor * path * (0.5 + 0.7 * hueShift) * 0.5;

  // Whitecaps: breaking, steep crests inside moving gust patches.
  vec2 foamUV = vBaseXZ * vec2(0.26, 0.31) + vec2(uTime * 0.04, -uTime * 0.028);
  float foamNoise = fbm(foamUV + fbm(foamUV * 2.2 + 3.1) * 0.5);
  float patchMask = smoothstep(0.3, 0.62, fbm(foamUV * 0.42 + vec2(11.3, 4.7) - vec2(uTime * 0.008, 0.0)));
  float capDrive = crestNorm * 0.36 + steepNorm * 0.24 + foamNoise * 0.54 - 0.33;
  float cap = smoothstep(0.43, 0.68, capDrive) * patchMask * uWhitecap * 0.85;
  cap += smoothstep(0.6, 0.8, capDrive + 0.1 * fbm(foamUV * 3.2)) * uWhitecap * 0.24;
  float fine = fbm(foamUV * 5.2 + vec2(uTime * 0.075, -uTime * 0.055));
  cap *= smoothstep(0.18, 0.62, fine * 1.45 - 0.12);
  float grain = vnoise(vBaseXZ * 7.0 + vec2(uTime * 0.25, -uTime * 0.18));
  cap *= 0.62 + 0.38 * smoothstep(0.25, 0.75, grain);
  cap = clamp(cap, 0.0, 1.0);
  vec3 foamColor = vec3(0.87, 0.92, 0.94) * (0.45 + 0.55 * sunDiff + 0.2 * ambient);
  col = mix(col, foamColor, cap);

  // Near-hull aeration: an ellipse hug plus a bow wave crest.
  vec2 rel = vWorldPos.xz - uHullPos;
  float along = dot(rel, uHullFwd);
  float across = dot(rel, uHullRight);
  float ell = length(vec2(along / (uHullDims.x + 0.34), across / (uHullDims.y + 0.16)));
  float hullDrive = smoothstep(0.7, 3.0, uHullSpeed);
  float hullFoam = smoothstep(1.0, 0.72, ell) * (0.28 + 0.72 * foamNoise) * hullDrive * 0.3;
  float bowWave = exp(-pow((along + uHullDims.x + 0.1) / 0.46, 2.0)) * exp(-pow(across / (uHullDims.y * 0.86), 2.0));
  hullFoam += bowWave * hullDrive * (0.28 + 0.72 * fbm(foamUV * 2.4 + vec2(3.1, 7.7))) * 0.42;
  col = mix(col, foamColor, clamp(hullFoam, 0.0, 0.72));

  // Aerial perspective into the horizon sky, with the far rim fully dissolved.
  float haze = 1.0 - exp(-dist * uFogDensity);
  haze = max(haze, smoothstep(6800.0, 9300.0, dist));
  vec3 hazeDir = normalize(vec3(-V.x, 0.022, -V.z));
  vec3 horizonCol = textureLod(uSkyMap, equirectUv(hazeDir), 4.5).rgb;
  vec3 fogCol = mix(uFogColor, horizonCol, 0.86);
  col = mix(col, fogCol, clamp(haze, 0.0, 1.0));

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export interface OceanUpdateParams {
  camera: THREE.Camera;
  time: number;
  whitecap: number;
  hullPos: THREE.Vector2;
  hullFwd: THREE.Vector2;
  hullRight: THREE.Vector2;
  hullDims: THREE.Vector2;
  hullSpeed: number;
}

export class Ocean {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  private waveA: THREE.Vector4[] = [];
  private waveB: THREE.Vector4[] = [];
  private geometry: THREE.BufferGeometry;

  constructor(waves: WaveField, skyTexture: THREE.Texture, quality: 'high' | 'medium' | 'low') {
    const rings = quality === 'high' ? 152 : quality === 'medium' ? 112 : 84;
    const segs = quality === 'high' ? 256 : quality === 'medium' ? 192 : 128;
    this.geometry = Ocean.buildRadialGrid(rings, segs, 1.05, 9400);
    for (let i = 0; i < WAVE_COUNT; i++) {
      this.waveA.push(new THREE.Vector4());
      this.waveB.push(new THREE.Vector4());
    }
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uTime: { value: 0 },
        uCenter: { value: new THREE.Vector2() },
        uSkyMap: { value: skyTexture },
        uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.3).normalize() },
        uSunColor: { value: new THREE.Color(1.0, 0.95, 0.84) },
        uDeepColor: { value: new THREE.Color(0.0016, 0.014, 0.036) },
        uShallowColor: { value: new THREE.Color(0.0055, 0.052, 0.08) },
        uScatterColor: { value: new THREE.Color(0.02, 0.155, 0.16) },
        uWhitecap: { value: 0.45 },
        uTotalAmp: { value: 0.5 },
        uReflectivity: { value: 1.0 },
        uWindDir: { value: new THREE.Vector2(0.3, -0.9) },
        uHullPos: { value: new THREE.Vector2() },
        uHullFwd: { value: new THREE.Vector2(0, 1) },
        uHullRight: { value: new THREE.Vector2(1, 0) },
        uHullDims: { value: new THREE.Vector2(2.3, 0.7) },
        uHullSpeed: { value: 0 },
        uWaveA: { value: this.waveA },
        uWaveB: { value: this.waveB },
        uFogColor: { value: new THREE.Color(0.68, 0.76, 0.84) },
        uFogDensity: { value: 0.00034 },
      },
      depthWrite: true,
      depthTest: true,
      side: THREE.FrontSide,
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 0;
    this.mesh.name = 'ocean';
    this.syncWaves(waves);
  }

  /**
   * Exponential radial grid: sub-metre vertex spacing near the camera and an
   * 9 km horizon for a seamless sea without LOD seams.
   */
  private static buildRadialGrid(rings: number, segs: number, nearA: number, maxR: number): THREE.BufferGeometry {
    const b = Math.log(maxR / nearA + 1) / rings;
    const positions: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i <= rings; i++) {
      const r = nearA * (Math.exp(b * i) - 1);
      for (let j = 0; j <= segs; j++) {
        const a = (j / segs) * Math.PI * 2;
        positions.push(Math.cos(a) * r, 0, Math.sin(a) * r);
      }
    }
    for (let i = 0; i < rings; i++) {
      for (let j = 0; j < segs; j++) {
        const a = i * (segs + 1) + j;
        const b2 = a + 1;
        const c = a + (segs + 1);
        const d = c + 1;
        // Counter-clockwise seen from above so the sea surface faces the sky (+Y).
        indices.push(a, b2, c, b2, d, c);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    return geo;
  }

  syncWaves(waves: WaveField): void {
    let total = 0;
    for (let i = 0; i < WAVE_COUNT; i++) {
      const w: WaveComponent = waves.components[Math.min(i, waves.components.length - 1)];
      this.waveA[i].set(w.dirX, w.dirZ, w.amplitude, w.length);
      this.waveB[i].set(w.phase, w.chop, w.omega, 0);
      total += w.amplitude;
    }
    this.material.uniforms.uTotalAmp.value = total;
    this.material.uniforms.uFogDensity.value = 0.00034;
  }

  setSun(sunDir: THREE.Vector3, sunColor: THREE.Color): void {
    (this.material.uniforms.uSunDir.value as THREE.Vector3).copy(sunDir).normalize();
    (this.material.uniforms.uSunColor.value as THREE.Color).copy(sunColor);
  }

  setWind(flowX: number, flowZ: number): void {
    (this.material.uniforms.uWindDir.value as THREE.Vector2).set(flowX, flowZ);
  }

  setHaze(color: THREE.Color, density: number): void {
    (this.material.uniforms.uFogColor.value as THREE.Color).copy(color);
    this.material.uniforms.uFogDensity.value = density;
  }

  update(params: OceanUpdateParams): void {
    const u = this.material.uniforms;
    u.uTime.value = params.time;
    const camPos = new THREE.Vector3();
    params.camera.getWorldPosition(camPos);
    (u.uCenter.value as THREE.Vector2).set(camPos.x, camPos.z);
    u.uWhitecap.value = params.whitecap;
    (u.uHullPos.value as THREE.Vector2).copy(params.hullPos);
    (u.uHullFwd.value as THREE.Vector2).copy(params.hullFwd);
    (u.uHullRight.value as THREE.Vector2).copy(params.hullRight);
    (u.uHullDims.value as THREE.Vector2).copy(params.hullDims);
    u.uHullSpeed.value = params.hullSpeed;
  }
}

// ---------------------------------------------------------------------------
// Wake ribbon
// ---------------------------------------------------------------------------

interface WakeSample {
  x: number;
  z: number;
  px: number;
  pz: number; // half-width direction (perp)
  age: number;
  time: number;
  speed: number;
  halfWidth: number;
}

const WAKE_VERT = /* glsl */ `
attribute float aFade;
attribute float aSide;
varying vec2 vUv;
varying float vFade;
varying float vSide;
void main() {
  vUv = uv;
  vFade = aFade;
  vSide = aSide;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}
`;

const WAKE_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uStrength;
varying vec2 vUv;
varying float vFade;
varying float vSide;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * vnoise(p); p = p * 2.1 + vec2(11.3, 5.7); a *= 0.5; }
  return v;
}

void main() {
  float u = vUv.x; // 0..1 from one edge to the other
  float v = vUv.y; // 0 at stern, 1 far behind
  // Two braided turbulent cores with a brighter central streak.
  float across = abs(u - 0.5) * 2.0;
  float edgeFade = smoothstep(1.0, 0.45, across);
  float n = fbm(vec2(u * 5.0, v * 17.0 - uTime * 0.18));
  float n2 = fbm(vec2(u * 13.0 + 4.2, v * 34.0 + uTime * 0.11));
  float streaks = smoothstep(0.42, 0.74, n * 0.72 + n2 * 0.34);
  float core = smoothstep(0.22, 0.85, n2 + (1.0 - across) * 0.42);
  float alpha = edgeFade * (streaks * 0.6 + core * 0.55) * vFade * uStrength;
  // Dissolve into scattered foam patches toward the tail.
  alpha *= smoothstep(0.0, 0.06, v) * (1.0 - smoothstep(0.82, 1.0, v) * 0.8);
  vec3 col = vec3(0.82, 0.9, 0.94) * (0.82 + 0.25 * n);
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.92));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export class WakeTrail {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  private samples: WakeSample[] = [];
  private maxSamples = 74;
  private positions: Float32Array;
  private uvs: Float32Array;
  private fades: Float32Array;
  private sides: Float32Array;
  private geometry: THREE.BufferGeometry;
  private spawnTimer = 0;
  private elapsed = 0;

  constructor() {
    const n = this.maxSamples;
    this.positions = new Float32Array(n * 2 * 3);
    this.uvs = new Float32Array(n * 2 * 2);
    this.fades = new Float32Array(n * 2);
    this.sides = new Float32Array(n * 2);
    const indices: number[] = [];
    for (let i = 0; i < n - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(this.uvs, 2));
    this.geometry.setAttribute('aFade', new THREE.BufferAttribute(this.fades, 1));
    this.geometry.setAttribute('aSide', new THREE.BufferAttribute(this.sides, 1));
    this.geometry.setIndex(indices);
    this.geometry.setDrawRange(0, 0);
    this.material = new THREE.ShaderMaterial({
      vertexShader: WAKE_VERT,
      fragmentShader: WAKE_FRAG,
      uniforms: { uTime: { value: 0 }, uStrength: { value: 1 } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.name = 'wake';
  }

  clear(): void {
    this.samples.length = 0;
    this.spawnTimer = 0;
    this.geometry.setDrawRange(0, 0);
  }

  /**
   * Advance the trail. `stern` is the world position where the wake is born,
   * `fwd` the boat's forward unit vector (XZ), `speed` in m/s.
   */
  update(
    dt: number,
    time: number,
    sternX: number,
    sternZ: number,
    fwdX: number,
    fwdZ: number,
    speed: number,
    waves: WaveField,
    waveTime: number,
  ): void {
    this.elapsed = time;
    this.material.uniforms.uTime.value = time;
    // Wake lives ~5.5 s.
    const lifetime = 5.5;
    for (const s of this.samples) s.age += dt;
    while (this.samples.length && this.samples[this.samples.length - 1].age > lifetime) {
      this.samples.pop();
    }
    this.spawnTimer -= dt;
    if (speed > 0.35 && this.spawnTimer <= 0) {
      this.spawnTimer = 0.065;
      const px = -fwdZ;
      const pz = fwdX;
      const strength = Math.min(1, (speed - 0.35) / 3.5);
      this.samples.unshift({
        x: sternX,
        z: sternZ,
        px,
        pz,
        age: 0,
        time: 0,
        speed,
        halfWidth: 0.12 + 0.16 * strength,
      });
      if (this.samples.length > this.maxSamples) this.samples.pop();
    }

    const n = this.samples.length;
    if (n < 2) {
      this.geometry.setDrawRange(0, 0);
      return;
    }
    for (let i = 0; i < n; i++) {
      // Oldest sample goes at v=1; newest at v=0.
      const s = this.samples[n - 1 - i];
      const tAge = s.age / lifetime;
      const fade = Math.pow(1 - tAge, 1.35) * Math.min(1, s.speed / 2.2) * (1 - Math.min(0.55, tAge * 0.55));
      // Slight meander and widening as the wake ages.
      const wobble = Math.sin(s.age * 2.1 + i * 0.7) * 0.09 * tAge;
      const cx = s.x + s.px * wobble;
      const cz = s.z + s.pz * wobble;
      const halfW = s.halfWidth + tAge * 0.95 + tAge * tAge * 0.75;
      for (let side = 0; side < 2; side++) {
        const k = (i * 2 + side) * 3;
        const sign = side === 0 ? -1 : 1;
        const x = cx + s.px * halfW * sign;
        const z = cz + s.pz * halfW * sign;
        const y = waves.heightAt(x, z, waveTime) + 0.035 + 0.025 * (1 - tAge);
        this.positions[k] = x;
        this.positions[k + 1] = y;
        this.positions[k + 2] = z;
        const ui = i * 2 + side;
        this.uvs[ui * 2] = side;
        this.uvs[ui * 2 + 1] = tAge; // 0 newest -> 1 oldest
        this.fades[ui] = fade;
        this.sides[ui] = side === 0 ? -1 : 1;
      }
    }
    const attrP = this.geometry.attributes.position as THREE.BufferAttribute;
    const attrUv = this.geometry.attributes.uv as THREE.BufferAttribute;
    const attrF = this.geometry.attributes.aFade as THREE.BufferAttribute;
    const attrS = this.geometry.attributes.aSide as THREE.BufferAttribute;
    attrP.needsUpdate = true;
    attrUv.needsUpdate = true;
    attrF.needsUpdate = true;
    attrS.needsUpdate = true;
    this.geometry.setDrawRange(0, Math.max(0, (n - 1) * 6));
  }
}

// ---------------------------------------------------------------------------
// Bow spray particles
// ---------------------------------------------------------------------------

const SPRAY_VERT = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
uniform float uPixelScale;
varying float vAlpha;
void main() {
  vAlpha = aAlpha;
  vec4 mv = viewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(aSize * uPixelScale / max(1.0, -mv.z), 1.0, 96.0);
  gl_Position = projectionMatrix * mv;
}
`;
const SPRAY_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uMap;
uniform vec3 uColor;
varying float vAlpha;
void main() {
  vec4 t = texture2D(uMap, gl_PointCoord);
  float a = t.a * vAlpha;
  if (a < 0.005) discard;
  gl_FragColor = vec4(uColor * (0.86 + 0.14 * t.r), a);
}
`;

interface SprayParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
}

export class SpraySystem {
  points: THREE.Points;
  material: THREE.ShaderMaterial;
  private particles: SprayParticle[] = [];
  private max: number;
  private positions: Float32Array;
  private sizes: Float32Array;
  private alphas: Float32Array;
  private geometry: THREE.BufferGeometry;
  private emitAccum = 0;
  private randSeed = 1234567;

  constructor(max = 220) {
    this.max = max;
    this.positions = new Float32Array(max * 3);
    this.sizes = new Float32Array(max);
    this.alphas = new Float32Array(max);
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1));
    this.geometry.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));
    const tex = makeSprayTexture();
    this.material = new THREE.ShaderMaterial({
      vertexShader: SPRAY_VERT,
      fragmentShader: SPRAY_FRAG,
      uniforms: {
        uMap: { value: tex },
        uColor: { value: new THREE.Color(0.93, 0.97, 1.0) },
        uPixelScale: { value: 600 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    this.points.name = 'spray';
  }

  setPixelScale(v: number): void {
    this.material.uniforms.uPixelScale.value = v;
  }

  clear(): void {
    this.particles.length = 0;
    this.emitAccum = 0;
  }

  private rnd(): number {
    this.randSeed = (this.randSeed * 1664525 + 1013904223) >>> 0;
    return this.randSeed / 4294967296;
  }

  update(
    dt: number,
    boatX: number,
    boatZ: number,
    fx: number,
    fz: number,
    sx: number,
    sz: number,
    speed: number,
    length: number,
    beam: number,
    waveField: WaveField,
    waveTime: number,
    vx: number,
    vz: number,
  ): void {
    const emitRate = speed > 1.0 ? (speed - 1.0) * 64 + 8 : 0;
    this.emitAccum += emitRate * dt;
    while (this.emitAccum >= 1 && this.particles.length < this.max) {
      this.emitAccum -= 1;
      const side = this.rnd() < 0.5 ? -1 : 1;
      const along = length * (0.28 + 0.16 * this.rnd()); // metres forward of centre
      const lateral = side * (beam * 0.32 + 0.08 * this.rnd());
      const x = boatX + fx * along + sx * lateral;
      const z = boatZ + fz * along + sz * lateral;
      const y = waveField.heightAt(x, z, waveTime) + 0.06;
      const strength = Math.min(1.4, speed / 3.2) * (0.7 + 0.5 * this.rnd());
      this.particles.push({
        x,
        y,
        z,
        vx: vx * 0.35 + sx * side * (0.7 + 0.9 * this.rnd()) + fx * (0.4 + 0.7 * this.rnd()),
        vy: (1.15 + 1.5 * this.rnd()) * strength,
        vz: vz * 0.35 + sz * side * (0.7 + 0.9 * this.rnd()) + fz * (0.4 + 0.7 * this.rnd()),
        life: 0,
        maxLife: 0.5 + 0.7 * this.rnd(),
        size: (0.035 + 0.085 * this.rnd()) * (0.8 + 0.4 * speed / 3.2),
      });
    }
    let n = 0;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= 8.5 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
    }
    for (let i = 0; i < this.particles.length && n < this.max; i++, n++) {
      const p = this.particles[i];
      const t = p.life / p.maxLife;
      this.positions[n * 3] = p.x;
      this.positions[n * 3 + 1] = p.y;
      this.positions[n * 3 + 2] = p.z;
      this.sizes[n] = p.size * (1 + t * 1.3);
      this.alphas[n] = (1 - t) * (1 - t) * 0.62;
    }
    this.geometry.setDrawRange(0, n);
    (this.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
  }
}
