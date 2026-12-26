import * as THREE from 'three';
import type { CityData } from '../types';
import { buildLandMask, type LandMask } from './landmask';

// The sea, harbour, river and lakes. One sheet of water that follows the camera, fine-meshed close by. Where the
// shore is open to the ocean, swells rise as they come in, break, and wash up the beach; sheltered water stays calm.

const RES = 5, REACH = 127, INLAND = 17; // metres: size of a shore cell, range of distances kept, share of it on land
export const WATER_Y = -0.4;
/** how far the water stands above its usual level right at an open shore, to cover the foot of the beach */
const LIFT = 0.55;

/** for every 5 m of the map: distance from the shore, how open to the ocean it is, and where piers and bridges stand */
function shoreMap(city: CityData, full: LandMask) {
  const b = { minX: full.minX, minZ: full.minZ, maxX: full.minX + full.w * full.res, maxZ: full.minZ + full.h * full.res };
  // the natural shore: swells run on past the piers
  const m = buildLandMask(b, RES, city.coast, city.water, [], city.land), { w, h } = m, N = w * h, k = RES / full.res;
  const solid = new Uint8Array(N);
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) solid[r * w + c] = full.data[Math.min(full.h - 1, Math.floor((r + 0.5) * k)) * full.w + Math.min(full.w - 1, Math.floor((c + 0.5) * k))] > 127 ? 1 : 0;

  // chamfer distances, to land and to water
  const far = 200, dist = (land: boolean) => {
    const d = new Float32Array(N);
    for (let i = 0; i < N; i++) d[i] = m.data[i] > 127 === land ? 0 : far;
    const D = RES * 1.4142;
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
      const i = r * w + c;
      let v = d[i];
      if (!v) continue;
      if (c) v = Math.min(v, d[i - 1] + RES);
      if (r) { v = Math.min(v, d[i - w] + RES); if (c) v = Math.min(v, d[i - w - 1] + D); if (c < w - 1) v = Math.min(v, d[i - w + 1] + D); }
      d[i] = v;
    }
    for (let r = h - 1; r >= 0; r--) for (let c = w - 1; c >= 0; c--) {
      const i = r * w + c;
      let v = d[i];
      if (!v) continue;
      if (c < w - 1) v = Math.min(v, d[i + 1] + RES);
      if (r < h - 1) { v = Math.min(v, d[i + w] + RES); if (c < w - 1) v = Math.min(v, d[i + w + 1] + D); if (c) v = Math.min(v, d[i + w - 1] + D); }
      d[i] = v;
    }
    return d;
  };
  const toLand = dist(true), toWater = dist(false);
  let sd = new Float32Array(N);
  for (let i = 0; i < N; i++) sd[i] = toLand[i] ? toLand[i] - RES / 2 : -(toWater[i] - RES / 2);
  // round off the steps of the cells
  for (let pass = 0; pass < 2; pass++) {
    const o = sd.slice();
    for (let r = 1; r < h - 1; r++) for (let c = 1; c < w - 1; c++) {
      const i = r * w + c;
      if (sd[i] > REACH + 10 || sd[i] < -INLAND - 10) continue;
      o[i] = (sd[i] * 4 + (sd[i - 1] + sd[i + 1] + sd[i - w] + sd[i + w]) * 2 + sd[i - w - 1] + sd[i - w + 1] + sd[i + w - 1] + sd[i + w + 1]) / 16;
    }
    sd = o;
  }

  // open to the ocean: nothing in the way to the west, south-west or north-west, as far as the map goes
  const walls = buildLandMask(b, RES, city.coast, city.water, city.piers.filter((q) => !q.open).concat(city.roads).map((q) => ({ w: Math.max(12, q.w), p: q.p })), city.land).data;
  const ways = new Uint8Array(N), sweep = (dr: number) => {
    const f = new Uint8Array(N);
    for (let c = 0; c < w; c++) for (let r = 0; r < h; r++) {
      const i = r * w + c, q = r + dr;
      f[i] = walls[i] > 127 ? 0 : c === 0 || q < 0 || q >= h ? 1 : f[q * w + c - 1];
      ways[i] += f[i];
    }
  };
  sweep(0); sweep(1); sweep(-1);
  let ex = new Float32Array(N);
  for (let i = 0; i < N; i++) ex[i] = Math.min(1, ways[i] / 1.5);
  // carry it a few steps inland and no further (lake banks stay quiet), for the wash up the beach, and soften it
  for (let pass = 0; pass < 5; pass++) {
    const o = ex.slice();
    for (let r = 1; r < h - 1; r++) for (let c = 1; c < w - 1; c++) {
      const i = r * w + c;
      if (sd[i] > REACH) continue;
      o[i] = m.data[i] > 127 || solid[i] ? Math.max(ex[i], ex[i - 1], ex[i + 1], ex[i - w], ex[i + w]) : (ex[i] * 2 + ex[i - 1] + ex[i + 1] + ex[i - w] + ex[i + w]) / 6;
    }
    ex = o;
  }
  const data = new Uint8Array(N * 4);
  for (let i = 0; i < N; i++) {
    data[i * 4] = THREE.MathUtils.clamp(Math.round(((sd[i] + INLAND) / REACH) * 255), 0, 255);
    data[i * 4 + 1] = Math.round(ex[i] * 255);
    data[i * 4 + 2] = solid[i] && m.data[i] < 128 && sd[i] > 6 ? 255 : 0;
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, w, h);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return { tex, data, w, h, box: new THREE.Vector4(b.minX, b.minZ, w * RES, h * RES) };
}

/** tiling noise: slopes of small waves (rg), a lace of foam (b), broad blotches (a) */
function rippleTexture() {
  const N = 256, H = new Float32Array(N * N), B = new Float32Array(N * N), lace = new Float32Array(N * N).fill(9);
  let seed = 4211;
  const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const add = (o: Float32Array, cells: number, amp: number) => {
    const g = Array.from({ length: cells * cells }, R), s = N / cells;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u = x / s, v = y / s, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, p = a * a * (3 - 2 * a), q = b * b * (3 - 2 * b);
      const at = (m: number, n: number) => g[((j + n) % cells) * cells + ((i + m) % cells)];
      o[y * N + x] += amp * ((at(0, 0) * (1 - p) + at(1, 0) * p) * (1 - q) + (at(0, 1) * (1 - p) + at(1, 1) * p) * q);
    }
  };
  add(H, 8, 1); add(H, 16, 0.6); add(H, 32, 0.34); add(H, 64, 0.16);
  add(B, 4, 0.6); add(B, 8, 0.4);
  // foam gathers in a net: the edges between cells
  const P = Array.from({ length: 90 }, () => [R() * N, R() * N]);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let a = 1e9, b = 1e9;
    for (const [px, py] of P) {
      const dx = Math.abs(px - x), dy = Math.abs(py - y), d = Math.hypot(Math.min(dx, N - dx), Math.min(dy, N - dy));
      if (d < a) { b = a; a = d; } else if (d < b) b = d;
    }
    lace[y * N + x] = Math.max(0, 1 - (b - a) / 7) ** 1.4;
  }
  const data = new Uint8Array(N * N * 4), c8 = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, r = y * N + ((x + 1) % N), d = ((y + 1) % N) * N + x;
    data[i * 4] = c8(0.5 + (H[r] - H[i]) * 3.2); data[i * 4 + 1] = c8(0.5 + (H[d] - H[i]) * 3.2);
    data[i * 4 + 2] = c8(lace[i] * 0.75 + (H[i] / 2.1) * 0.35); data[i * 4 + 3] = c8(B[i]);
  }
  const t = new THREE.DataTexture(data, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

const SURF = /* glsl */ `
  uniform sampler2D uShore, uRipple;
  uniform vec4 uBox;
  uniform float uTime;
  uniform vec3 uCalm[4];
  /** x: metres out from the shore (negative on land), y: open to the ocean, z: a pier or bridge */
  vec3 shoreAt(vec2 p) {
    vec3 s = textureLod(uShore, (p - uBox.xy) / uBox.zw, 0.0).xyz;
    return vec3(s.x * ${REACH}.0 - ${INLAND}.0, s.y, s.z);
  }
  /** place in the train of waves: whole part = which wave, fraction = 0 at its foot, front face first */
  float train(vec2 p, float sd) {
    float wob = textureLod(uRipple, p / 900.0, 0.0).a - 0.5;
    return (sd + wob * 46.0) / 27.0 + uTime * 0.125;
  }
  /** each wave is taller in some places than in others */
  float strength(vec2 p, float n) {
    return 0.25 + 0.75 * smoothstep(0.32, 0.62, textureLod(uRipple, p / 420.0 + vec2(n * 0.137, n * 0.071), 0.0).a);
  }
  float shape(float f) { return f < 0.2 ? smoothstep(0.0, 0.2, f) : pow(1.0 - (f - 0.2) / 0.8, 2.6); }
  float swell(vec2 p, vec3 s) {
    if (s.y < 0.02 || s.x > 108.0 || s.x < -8.0) return 0.0;
    float x = train(p, s.x);
    float rise = smoothstep(108.0, 40.0, s.x) * smoothstep(-2.0, 24.0, s.x);
    return rise * s.y * strength(p, floor(x)) * shape(fract(x)) * 1.3;
  }
  /** no breakers through the decks of boats */
  float calm(vec2 p) {
    float k = 1.0;
    for (int i = 0; i < 4; i++) k *= smoothstep(uCalm[i].z, uCalm[i].z * 2.2 + 1.0, distance(p, uCalm[i].xy));
    return k;
  }
  float lift(vec3 s) { return ${LIFT.toFixed(2)} * s.y * smoothstep(20.0, 1.0, s.x); }
`;

/** offsets of the grid lines from the middle: 2 m steps close by, then ever wider out to the horizon */
function gridLines() {
  const half: number[] = [];
  let x = 0, step = 2;
  while (x < 20000) { half.push(x); if (x >= 130) step *= 1.28; x += step; }
  half.push(20000);
  return [...half.slice(1).reverse().map((v) => -v), ...half];
}

/** ground: the picture the land is cut out by, so that the water knows where there is sand under it */
export function buildWater(city: CityData, mask: LandMask, ground: THREE.Texture) {
  const shore = shoreMap(city, mask), ripple = rippleTexture();
  const uniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunColor: { value: new THREE.Color(1, 1, 1) },
    uSkyColor: { value: new THREE.Color(0.6, 0.75, 0.9) },
    uDeep: { value: new THREE.Color(0x0e3a4a) },
    uShallow: { value: new THREE.Color(0x3f8f86) },
    uSand: { value: new THREE.Color(0xa8946a) },
    uFogColor: { value: new THREE.Color(0.8, 0.85, 0.9) },
    uFogDensity: { value: 0.0003 },
    uShore: { value: shore.tex }, uRipple: { value: ripple }, uBox: { value: shore.box },
    uGround: { value: ground }, uGroundSize: { value: new THREE.Vector2(mask.w * mask.res, mask.h * mask.res) },
    uCalm: { value: [0, 1, 2, 3].map(() => new THREE.Vector3(1e6, 1e6, 1)) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true,
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 vWorld;
      ${SURF}
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float near = 1.0 - smoothstep(95.0, 128.0, max(abs(position.x), abs(position.z)));
        vec3 s = shoreAt(wp.xz);
        // under piers and bridges it keeps its usual level
        float under = 1.0 - smoothstep(0.02, 0.3, s.z);
        wp.y += lift(s) * under;
        if (near > 0.0) wp.y += near * swell(wp.xz, s) * calm(wp.xz) * under;
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform vec3 uSunDir, uSunColor, uSkyColor, uDeep, uShallow, uSand, uFogColor;
      uniform float uFogDensity;
      uniform sampler2D uGround;
      uniform vec2 uGroundSize;
      varying vec3 vWorld;
      ${SURF}
      vec2 wave(vec2 p, vec2 d, float k, float a, float s) {
        float ph = dot(p, d) * k + uTime * s;
        return d * (a * k * cos(ph));
      }
      void main() {
        #include <logdepthbuf_fragment>
        vec2 p = vWorld.xz;
        vec3 s = shoreAt(p);
        float sd = s.x, ex = s.y;
        float f = 0.0, n0 = 0.0, st = 0.0, run = 0.0;
        // the tongue of water running up the beach and draining back
        if (ex > 0.02 && sd < 30.0) {
          float x0 = train(p, 0.0), g0 = fract(x0);
          run = ex * (0.4 + 3.6 * strength(p, floor(x0)) * smoothstep(0.02, 0.3, g0) * (1.0 - smoothstep(0.34, 1.0, g0)));
          run += (texture2D(uRipple, p / 23.0).a - 0.5) * 1.6 * ex;
        }
        bool sand = sd < 0.0 && textureLod(uGround, (p - uBox.xy) / uGroundSize, 0.0).g > 0.5;
        if (sd < -5.0 && sand) discard;
        // the film stands a little above the sand: where one would look through it past the edge of the beach, it is solid
        vec3 ray = vWorld - cameraPosition;
        vec2 seen = p + ray.xz * min(max(vWorld.y, 0.0) / max(-ray.y, 0.01), 4.0 / max(length(ray.xz), 0.01));
        sand = sand && textureLod(uGround, (seen - uBox.xy) / uGroundSize, 0.0).g > 0.55;

        float dist = length(cameraPosition - vWorld);
        float open = 0.22 + 0.78 * ex;
        vec2 g = vec2(0.0);
        g += wave(p, normalize(vec2(1.0, 0.3)), 0.06, 0.35, 1.1) * open;
        g += wave(p, normalize(vec2(0.8, -0.6)), 0.11, 0.18, 1.6) * open;
        g += wave(p, normalize(vec2(-0.3, 1.0)), 0.23, 0.06, 2.3) * open;
        // chop: small waves of many sizes, sliding over each other
        vec4 r1 = texture2D(uRipple, p / 61.0 + vec2(0.012, 0.008) * uTime);
        vec4 r2 = texture2D(uRipple, p.yx / 23.0 + vec2(-0.021, 0.017) * uTime);
        vec4 r3 = texture2D(uRipple, p / 7.3 + vec2(0.05, -0.04) * uTime);
        float patchy = texture2D(uRipple, p / 1700.0 + uTime * 0.0006).a;
        float chop = (0.45 + 0.9 * patchy) * mix(0.55, 1.0, ex);
        g += ((r1.rg - 0.5) * 0.3 + (r2.gr - 0.5) * 0.34 + (r3.rg - 0.5) * 0.3) * chop;

        float foam = 0.0, front = 0.0;
        if (ex > 0.02 && sd < 108.0) {
          // slope of the incoming swells
          float h = swell(p, s), e = 0.9;
          vec2 px = p + vec2(e, 0.0), pz = p + vec2(0.0, e);
          g += vec2(swell(px, shoreAt(px)) - h, swell(pz, shoreAt(pz)) - h) / e;
          float x = train(p, sd);
          f = fract(x); n0 = floor(x); st = strength(p, n0);
          float broken = smoothstep(70.0, 42.0, sd + (r1.a - 0.5) * 34.0) * ex * smoothstep(0.28, 0.62, st);
          // white water on the breaking face, a torn trail behind it, and lace left floating near the beach
          front = broken * smoothstep(0.02, 0.1, f) * (1.0 - smoothstep(0.2, 0.3, f)) * smoothstep(3.0, 14.0, sd);
          float trail = broken * step(0.1, f) * pow(1.0 - f, 2.2);
          // stretched and torn by the chop, so that it never looks like a pattern
          vec2 q = p + (r1.rg - 0.5) * 7.0 + (r2.rg - 0.5) * 4.0 + (r3.rg - 0.5) * 0.9;
          float fine = texture2D(uRipple, q / 5.1 + vec2(0.006, -0.004) * uTime).b;
          float net = texture2D(uRipple, q / 14.0 + vec2(0.004, 0.006) * uTime).b * (0.55 + 0.9 * texture2D(uRipple, p / 37.0 - 0.003 * uTime).a);
          foam = front * (0.3 + 0.8 * fine + 0.5 * net) + smoothstep(1.0 - trail * 0.9, 1.25 - trail * 0.9, net * 0.6 + fine * 0.55);
          float wash = ex * smoothstep(17.0, 1.0, sd);
          foam += smoothstep(1.02 - wash * 0.55, 1.3 - wash * 0.55, net * 0.55 + fine * 0.5);
          foam += 0.9 * smoothstep(1.3, 0.2, abs(sd + run - 0.5)) * smoothstep(0.25, 0.7, fine + net * 0.4) * step(sd, 6.0);
        }
        // a few white horses further out
        foam += smoothstep(0.75, 0.95, r1.b * 0.6 + patchy * 0.6) * smoothstep(0.55, 0.8, r3.b) * 0.35 * smoothstep(60.0, 110.0, sd) * ex * (1.0 - smoothstep(300.0, 1200.0, dist));
        foam = clamp(foam, 0.0, 1.0);

        vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
        vec3 v = normalize(cameraPosition - vWorld);
        n = normalize(mix(n, vec3(0.0, 1.0, 0.0), clamp(dist / 5000.0, 0.0, 0.8)));
        float fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
        vec3 r = reflect(-v, n);
        float day = 0.35 + 0.65 * max(uSunDir.y, 0.05);
        float spec = pow(max(dot(r, normalize(uSunDir)), 0.0), 180.0) * step(0.0, uSunDir.y);
        // paler over the shallows, sandy at the very edge; the face of a wave glows green
        vec3 body = mix(uDeep, uShallow, ex * exp(-max(sd, 0.0) / 42.0) * (0.8 + 0.4 * patchy));
        body = mix(body, uSand, ex * 0.75 * smoothstep(9.0, -1.0, sd));
        body *= 0.85 + 0.3 * patchy;
        float light = clamp(dot(uSkyColor, vec3(0.333)) * 0.75 + max(uSunDir.y, 0.0) * 0.45, 0.02, 1.1);
        body += uShallow * front * 0.25 * light;
        vec3 col = mix(body * day * clamp(light * 1.6, 0.05, 1.0), uSkyColor, fres * (1.0 - 0.5 * smoothstep(6.0, -1.0, sd) * ex)) + uSunColor * spec * 2.5;
        col = mix(col, vec3(0.93, 0.97, 0.98) * light * (0.82 + 0.18 * n.y + 0.25 * g.x), foam * 0.92);
        float fog = 1.0 - exp(-pow(uFogDensity * dist, 2.0));
        col = mix(col, uFogColor, fog);
        // a thin film on the sand, and the dark wet mark it leaves
        float a = 1.0;
        if (ex > 0.02 && sand) {
          float film = smoothstep(0.0, 0.6, sd + run), wet = 0.32 * smoothstep(-4.6, -2.0, sd);
          a = mix(1.0, max(film * mix(0.55, 1.0, foam), wet * ex), smoothstep(0.0, -1.6, sd));
          if (film < 0.5) col = mix(col, uSand * 0.35 * light, (1.0 - film) * smoothstep(0.0, -1.6, sd));
        }
        if (a < 0.01) discard;
        gl_FragColor = vec4(col, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const L = gridLines(), n = L.length, pos = new Float32Array(n * n * 3), idx = new Uint32Array((n - 1) * (n - 1) * 6);
  for (let j = 0, o = 0; j < n; j++) for (let i = 0; i < n; i++, o += 3) { pos[o] = L[i]; pos[o + 2] = L[j]; }
  for (let j = 0, o = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const a = j * n + i, b = a + n; idx.set([a, b, a + 1, a + 1, b, b + 1], o); o += 6; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = WATER_Y;
  mesh.frustumCulled = false;
  mesh.renderOrder = -1; // before everything else see-through
  mesh.name = 'water';

  /** how far the water stands above its usual level here (without the waves), for things afloat */
  const lift = (x: number, z: number) => {
    const c = Math.floor((x - shore.box.x) / RES), r = Math.floor((z - shore.box.y) / RES);
    if (c < 0 || r < 0 || c >= shore.w || r >= shore.h) return 0;
    const i = (r * shore.w + c) * 4, sd = (shore.data[i] / 255) * REACH - INLAND;
    return LIFT * (shore.data[i + 1] / 255) * (1 - THREE.MathUtils.smoothstep(sd, 1, 20));
  };
  // the same waves as in the shader above, for a swimmer to ride on
  const blot = (u: number, v: number) => {
    const d = ripple.image.data as Uint8Array, x = u * 256 - 0.5, y = v * 256 - 0.5, i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j;
    const q = (m: number, n: number) => d[(((j + n) & 255) * 256 + ((i + m) & 255)) * 4 + 3] / 255;
    return (q(0, 0) * (1 - a) + q(1, 0) * a) * (1 - b) + (q(0, 1) * (1 - a) + q(1, 1) * a) * b;
  };
  const level = (x: number, z: number) => {
    const X = (x - shore.box.x) / RES - 0.5, Z = (z - shore.box.y) / RES - 0.5, c = Math.floor(X), r = Math.floor(Z), a = X - c, b = Z - r;
    if (c < 0 || r < 0 || c + 1 >= shore.w || r + 1 >= shore.h) return 0;
    const q = (k: number) => { const at = (m: number, n: number) => shore.data[((r + n) * shore.w + c + m) * 4 + k] / 255; return (at(0, 0) * (1 - a) + at(1, 0) * a) * (1 - b) + (at(0, 1) * (1 - a) + at(1, 1) * a) * b; };
    const S = THREE.MathUtils.smoothstep, sd = q(0) * REACH - INLAND, open = q(1), under = 1 - S(q(2), 0.02, 0.3);
    let y = LIFT * open * (1 - S(sd, 1, 20));
    if (open >= 0.02 && sd <= 108 && sd >= -8) {
      const n = (sd + (blot(x / 900, z / 900) - 0.5) * 46) / 27 + uniforms.uTime.value * 0.125, w = Math.floor(n), f = n - w;
      const calm = uniforms.uCalm.value.reduce((k, v) => k * S(Math.hypot(x - v.x, z - v.y), v.z, v.z * 2.2 + 1), 1);
      y += (1 - S(sd, 40, 108)) * S(sd, -2, 24) * open * (0.25 + 0.75 * S(blot(x / 420 + w * 0.137, z / 420 + w * 0.071), 0.32, 0.62)) * (f < 0.2 ? S(f, 0, 0.2) : (1 - (f - 0.2) / 0.8) ** 2.6) * 1.3 * calm;
    }
    return y * under;
  };
  /** keep the fine part of the sheet round the camera; `afloat`: hulls near it as x, z, radius */
  const follow = (cam: THREE.Vector3, afloat: { x: number; z: number; r: number }[]) => {
    mesh.position.x = Math.round(cam.x / 2) * 2; mesh.position.z = Math.round(cam.z / 2) * 2;
    const near = afloat.sort((a, b) => (a.x - cam.x) ** 2 + (a.z - cam.z) ** 2 - (b.x - cam.x) ** 2 - (b.z - cam.z) ** 2);
    uniforms.uCalm.value.forEach((v, i) => { const q = near[i]; if (q) v.set(q.x, q.z, q.r); else v.set(1e6, 1e6, 1); });
  };
  return { mesh, uniforms, lift, level, follow };
}
