import * as THREE from 'three';
import type { CityData } from '../types';
import type { Collision } from './collision';
import { MeshBuilder } from './geom';
import { box, facade, frame, solidBuilder, wallBuilder, face } from './towerKit';

// The Lotus Tower, modelled from photographs: a round glass podium with a deck on top, a tapering green
// shaft, a bud of overlapping glass petals with lines of LEDs fanning up each one, and a stepped mast.
// Heights are metres above the ground; the podium's 41 m radius is the mapped footprint.

const GROUND = 0.1, DECK = 15, TIP = 350, RIM = 41;
const PETALS = 10; // in each row

const c = (h: number) => new THREE.Color(h);
const GREEN = c(0x2c8a5c), NECK = c(0x22604e), COLLAR = c(0x2f6a5a), CAP = c(0x9d9a98), MAST = c(0x8f7a63);
const CORE = c(0x4a2147), PALE = c(0xdedbd6), SLAB = c(0xc4c1bc), PAVING = c(0xa9a298), PLANT = c(0x3f6b34), POST = c(0x55595c);

/** [radius, height] of the bud from the upper collar to the cap */
const BUD: [number, number][] = [[8.7, 198], [8.9, 203], [10.4, 208.5], [13, 213.5], [15.6, 219], [18, 226.5], [19, 235], [18.3, 243], [15.9, 249], [12.6, 253], [9, 256]];
const budR = (y: number) => {
  let i = 0;
  while (i < BUD.length - 2 && BUD[i + 1][1] < y) i++;
  const at = (k: number) => BUD[Math.max(0, Math.min(BUD.length - 1, k))][0];
  const t = THREE.MathUtils.clamp((y - BUD[i][1]) / (BUD[i + 1][1] - BUD[i][1]), 0, 1);
  // smooth through the neighbours, so the outline has no corners
  const a = at(i - 1), b = at(i), d = at(i + 1), e = at(i + 2);
  return 0.5 * (2 * b + (d - a) * t + (2 * a - 5 * b + 4 * d - e) * t * t + (3 * b - a - 3 * d + e) * t * t * t);
};

/** how much of the green, golden and white lighting a surface gives off at night */
type Glow = [number, number, number];
const DARK: Glow = [0, 0, 0];

/** a turned shape: outline from bottom to top as [radius, height] */
function turned(mb: MeshBuilder, outline: [number, number][], seg: number, col: (y: number) => THREE.Color, glow: (y: number) => Glow, smooth = false) {
  for (let i = 0; i + 1 < outline.length; i++) {
    const row = [i, i + 1].map((k) => {
      const [r, y] = outline[k];
      const p = outline[smooth ? Math.max(0, k - 1) : i], q = outline[smooth ? Math.min(outline.length - 1, k + 1) : i + 1];
      const L = Math.hypot(q[1] - p[1], q[0] - p[0]) || 1, nr = (q[1] - p[1]) / L, ny = -(q[0] - p[0]) / L;
      const first = mb.count;
      for (let s = 0; s <= seg; s++) {
        const a = (s / seg) * Math.PI * 2, x = Math.cos(a), z = Math.sin(a);
        mb.vert(x * r, y, z * r, x * nr, ny, z * nr, col(y), { aGlow: glow(y), aFan: [0, 0, 0] });
      }
      return { first, nr, ny };
    });
    for (let s = 0; s < seg; s++) {
      const a = ((s + 0.5) / seg) * Math.PI * 2, n: [number, number, number] = [Math.cos(a) * row[0].nr, row[0].ny, Math.sin(a) * row[0].nr];
      const [p, q] = [row[0].first + s, row[1].first + s];
      if (outline[i][0] > 0) mb.triFacing(p, p + 1, q, ...n);
      if (outline[i + 1][0] > 0) mb.triFacing(p + 1, q + 1, q, ...n);
    }
  }
}

/** one pointed glass petal lying over the bud, folded into facets */
function petal(mb: MeshBuilder, turn: number, y0: number, y1: number, lift: number, seed: number) {
  const NU = 6, NV = 10, half = (Math.PI / PETALS) * 1.06;
  const wide = (v: number) => (v < 0.5 ? 0.34 + 0.66 * Math.sin((v / 0.5) * Math.PI * 0.5) : 1 - Math.pow((v - 0.5) / 0.5, 1.8));
  const at = (i: number, j: number) => {
    const v = j / NV, u = (i / NU) * 2 - 1, y = y0 + (y1 - y0) * v, a = turn + u * wide(v) * half;
    const r = budR(y) + lift + 1.1 * v * v * v - 0.55 * u * u * wide(v);
    return { p: [Math.cos(a) * r, y, Math.sin(a) * r] as const, u, v };
  };
  const tone = c(0xffffff);
  for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
    const q = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
    // alternate the fold, for a pattern of diamonds
    const tris = (i + j) % 2 ? [[0, 1, 2], [0, 2, 3]] : [[0, 1, 3], [1, 2, 3]];
    tris.forEach((t, k) => {
      const [A, B, C] = t.map((n) => q[n]);
      const e = [B.p[0] - A.p[0], B.p[1] - A.p[1], B.p[2] - A.p[2]], f = [C.p[0] - A.p[0], C.p[1] - A.p[1], C.p[2] - A.p[2]];
      const n = new THREE.Vector3(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]);
      if (n.lengthSq() < 1e-6) return; // the two halves meet in the tip
      n.normalize();
      if (n.x * A.p[0] + n.z * A.p[2] < 0) n.negate();
      const r = Math.abs(Math.sin((seed * 131 + j * 17 + i * 7 + k * 3) * 12.9898) * 43758.5453) % 1;
      tone.setHSL(0.885 + 0.05 * r - 0.075 * A.v, 0.55 + 0.15 * r, 0.17 + 0.13 * r + 0.05 * A.v);
      const s = mb.count;
      for (const w of [A, B, C]) mb.vert(w.p[0], w.p[1], w.p[2], n.x, n.y, n.z, tone, { aGlow: DARK, aFan: [w.u, w.v, 1] });
      mb.triFacing(s, s + 1, s + 2, n.x, n.y, n.z);
    });
  }
}

/** painted surfaces, petals and lamps in one material: aGlow and aFan say what each part does at night */
function towerMaterial(u: { uNight: { value: number }; uLed: { value: THREE.Color }; uWall: { value: THREE.Color } }) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aGlow; attribute vec3 aFan; varying vec3 vGlow; varying vec3 vFan;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aGlow; vFan = aFan;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vGlow; varying vec3 vFan; uniform float uNight; uniform vec3 uLed, uWall;
      float runs(float x, float h) { x += h; float n = floor(x); return n * 2.0 * h + min(x - n, 2.0 * h); }
      float lines(float x, float h, float w) { return clamp((runs(x + w * 0.5, h) - runs(x - w * 0.5, h)) / w, 0.0, 1.0); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        // by day the unlit ribs and the rim show as fine dark lines on the glass
        diffuseColor.rgb *= 1.0 - vFan.z * max(0.3 * lines(vFan.x * 5.5, 0.1, max(fwidth(vFan.x * 5.5), 0.002)), 0.45 * smoothstep(0.88, 0.97, abs(vFan.x)));
        diffuseColor.rgb *= 1.0 - 0.35 * vFan.z * uNight;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.24, vFan.z);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = 0.35 * vFan.z;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        // LEDs run up each petal like the ribs of a fan and close up into a solid tip
        float rib = lines(vFan.x * 5.5, 0.17, max(fwidth(vFan.x * 5.5), 0.002));
        float tip = smoothstep(0.6, 0.78, vFan.y + 0.16 * vFan.x * vFan.x);
        float led = vFan.z * max(rib * smoothstep(0.0, 0.12, vFan.y), tip);
        // floodlit walls keep their roundness: brightest where they face you, and paler than the LEDs
        float facing = 0.35 + 0.65 * abs(dot(normalize(vNormal), normalize(vViewPosition)));
        vec3 flood = mix(uWall, vec3(dot(uWall, vec3(0.3, 0.5, 0.2))), 0.35);
        totalEmissiveRadiance += (flood * vGlow.x * facing + uLed * led * 0.95 + vec3(1.0, 0.4, 0.03) * vGlow.y + vec3(1.0, 0.95, 0.86) * vGlow.z) * uNight;`);
  };
  m.customProgramCacheKey = () => 'lotus-tower';
  return m;
}

/** Hand-built model for a landmark whose mapped outline isn't enough: the Lotus Tower. */
export function buildLandmarks(city: CityData, collision: Collision) {
  const group = new THREE.Group();
  group.name = 'landmarks';
  const lotus = city.landmarks.find((l) => l.id === 'lotus');
  const uNight = { value: 0 }, uLed = { value: new THREE.Color(0.05, 1, 0.16) }, uWall = { value: new THREE.Color(0.05, 1, 0.16) };
  if (!lotus) return { group, update(_time: number, _night: number, _eye?: THREE.Vector3) {} };

  const X = lotus.x, Z = lotus.z;
  const mb = new MeshBuilder(true, { aGlow: 3, aFan: 3 });
  const plain = (col: THREE.Color) => () => col;
  const dark = () => DARK;
  const ring = (r0: number, r1: number, y: number, col: THREE.Color, seg = 64) => turned(mb, [[r1, y], [r0, y]], seg, plain(col), dark);
  /** a small lit or unlit block standing on the tower's circle */
  const block = (a: number, r: number, w: number, d: number, y0: number, y1: number, col: THREE.Color, glow: Glow = DARK) => {
    const tmp = solidBuilder(), f = frame(Math.cos(a) * r, Math.sin(a) * r, -Math.sin(a), Math.cos(a), Math.cos(a), Math.sin(a));
    box(tmp, f, -w / 2, w / 2, y0, y1, -d / 2, d / 2, col);
    const base = mb.count, col3 = tmp.col!;
    for (let i = 0; i < tmp.count; i++) mb.vert(tmp.pos[i * 3], tmp.pos[i * 3 + 1], tmp.pos[i * 3 + 2], tmp.nor[i * 3], tmp.nor[i * 3 + 1], tmp.nor[i * 3 + 2], new THREE.Color(col3[i * 3], col3[i * 3 + 1], col3[i * 3 + 2]), { aGlow: glow, aFan: [0, 0, 0] });
    for (const i of tmp.idx) mb.idx.push(base + i);
  };

  // ---------- podium: two glass storeys under a wide round deck ----------
  ring(33, 46, GROUND, PAVING, 72);
  turned(mb, [[34.6, 0], [34.6, 0.5]], 72, plain(SLAB), dark);
  turned(mb, [[34.5, 6.6], [37.6, 6.6], [37.6, 7.3], [36, 7.3]], 72, plain(PALE), dark); // floor edge between the storeys
  turned(mb, [[37.4, 13.4], [40.2, 13.7], [RIM, 14.2], [RIM, 14.9], [40.6, 15.2], [40.6, 15.9], [40.35, 15.9], [40.35, DECK]], 96, plain(PALE), dark);
  ring(0, 40.4, DECK, c(0xbdb7ad), 72);
  for (let i = 0; i < 72; i++) block((i / 72) * Math.PI * 2, RIM + 0.02, 1.7, 0.25, 14.3, 14.8, c(0xf4efe4), [0, 0, 1.5]); // rim lights
  const walls = wallBuilder();
  const glassRing = (r0: number, r1: number, y0: number, y1: number) => {
    const n = 72, P = (r: number, a: number, y: number): [number, number, number] => [Math.cos(a) * r, y, Math.sin(a) * r];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, b = ((i + 1) / n) * Math.PI * 2, m = (a + b) / 2, L = ((b - a) * (r0 + r1)) / 2;
      face(walls, [P(r0, a, y0), P(r0, b, y0), P(r1, b, y1), P(r1, a, y1)], [Math.cos(m), 0, Math.sin(m)], undefined, [i * L, (i + 1) * L, (i + 1) * L, i * L]);
    }
  };
  glassRing(34.4, 34.4, 0.5, 6.6);
  glassRing(36.2, 37.8, 7.3, 13.5);

  // entrances where the mapped paths come in: a canopy on two legs over the doors
  for (const a of [Math.atan2(-73, -145), Math.atan2(-140, 80), Math.atan2(103, 180)]) {
    const big = a < -2 ? 1.5 : 1;
    block(a, 38.2, 11 * big, 8.4, 4.5, 5.1, PALE, DARK);
    block(a, 38.2, 10 * big, 7.4, 4.44, 4.5, c(0xf4efe4), [0, 0, 0.7]);
    block(a, 34.5, 7 * big, 0.5, 0.1, 4.4, c(0x1c2a33), [0, 0, 0.1]);
    for (const s of [-1, 1]) {
      const b = a + (s * 3.6 * big) / 41;
      block(b, 41, 0.6, 0.6, 0, 4.5, PALE);
      collision.addCircle(X + Math.cos(b) * 41, Z + Math.sin(b) * 41, 0.4, 4.5);
    }
  }
  // lift shaft up the outside of the podium, on the south-west side
  const lift = Math.atan2(1, -0.35);
  block(lift, 38.6, 7, 6, 0, 18.6, c(0xc9cbd8));
  block(lift, 38.6, 7.5, 6.5, 18.6, 19, PALE);

  // the deck: planters, a low pavilion round the shaft, lamps
  turned(mb, [[17.5, DECK], [17.5, 18.2], [18.6, 18.2], [18.6, 18.7], [12, 18.9]], 48, (y) => (y < 18.1 ? c(0x3a4a52) : PALE), (y) => (y < 18.1 ? [0, 0, 0.1] : DARK));
  for (let i = 0; i < 18; i++) {
    const a = ((i + 0.5) / 18) * Math.PI * 2;
    block(a, 27, 4.6, 2.2, DECK, DECK + 0.6, SLAB);
    block(a, 27, 4.1, 1.7, DECK + 0.6, DECK + 1.3, PLANT);
  }
  for (const [n, r, off] of [[20, 37.5, 0], [12, 22.5, 0.13]]) for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + off;
    block(a, r, 0.14, 0.14, DECK, DECK + 3.4, POST);
    block(a, r, 0.62, 0.62, DECK + 3.4, DECK + 4.3, c(0xf4efe4), [0, 0, 2]);
  }

  // ---------- shaft ----------
  const shaft: [number, number][] = [];
  for (let y = DECK; y <= 200; y += 5) {
    const t = (y - DECK) / 185;
    shaft.push([8.5 + 4.1 * Math.pow(1 - t, 2.1), y]);
  }
  const tone = new THREE.Color();
  // lit from the deck and from the collar, a little dimmer between
  turned(mb, shaft, 48, (y) => tone.copy(GREEN).multiplyScalar(0.94 + 0.06 * Math.sin(y * 1.7)).clone(), (y) => [0.13 + 0.12 * Math.exp(-(y - DECK) / 45) + 0.1 * Math.exp(-(200 - y) / 12), 0, 0], true);
  for (const y of [190, 197.6]) {
    turned(mb, [[8.4, y - 0.5], [10, y - 0.3], [10, y + 0.4], [8.4, y + 0.6]], 48, plain(COLLAR), dark);
    for (let i = 0; i < 24; i++) block((i / 24) * Math.PI * 2, 9.6, 0.5, 0.5, y + 0.4, y + 0.9, c(0xd8e8dc), y > 195 ? [1.6, 0, 0.2] : [0, 0, 1]);
  }

  // ---------- bud ----------
  const bud: [number, number][] = [];
  for (let y = 198; y <= 256; y += 1.45) bud.push([budR(y), y]);
  // a mesh of its own: it is hidden while you stand on the observation deck inside it, so that you can see out
  const shell = new MeshBuilder(true, { aGlow: 3, aFan: 3 });
  turned(shell, bud, 60, (y) => (y < 214 ? NECK : CORE), (y) => (y < 214 ? [0.12 + 0.55 * Math.exp(-(y - 198) / 2.5), 0, 0] : DARK), true);
  const rows: [number, number, number][] = [[209.5, 230, 1.1], [218, 240, 0.8], [227.5, 249, 0.5], [238, 254.5, 0.2]]; // foot, tip, distance off the bud
  rows.forEach(([y0, y1, lift_], r) => {
    for (let i = 0; i < PETALS; i++) petal(shell, ((i + (r % 2) / 2) / PETALS) * Math.PI * 2, y0, y1, lift_, r * PETALS + i);
  });

  // ---------- cap and mast ----------
  const gold = (y: number): Glow => [0, y < 268 ? 0.95 : y < 293 ? 0.75 : 0.3, 0];
  turned(mb, [[9.2, 254.5], [9.2, 256.5], [8.5, 257], [8.5, 262], [7.2, 262.4], [7.2, 267], [6.4, 267.5], [0, 267.8]], 40, plain(CAP), gold);
  turned(mb, [[2.9, 267], [2.6, 293], [2, 293.6], [1.7, 316], [1.2, 316.5], [1, 335], [0.55, 335.5], [0.3, TIP - 0.4], [0, TIP]], 16, plain(MAST), gold);
  for (const [y, r] of [[293, 3.1], [316, 2.1], [335, 1.4]]) turned(mb, [[r * 0.6, y - 0.6], [r, y - 0.5], [r, y + 0.4], [r * 0.6, y + 0.6]], 16, plain(MAST), () => [0, 1.6, 0]);

  const paint = towerMaterial({ uNight, uLed, uWall });
  const body = new THREE.Mesh(mb.build(), paint), petals = new THREE.Mesh(shell.build(), paint);
  const glassMat = facade(uNight, 'lotus', 0.55, `
    float frameX = lines(p.x, 1.55, 0.05, w.x), bay = lines(p.x, 9.3, 0.16, w.x), bar = lines(p.y - 0.5, 3.2, 0.06, w.y);
    float f = max(max(frameX, bay), bar);
    glass = 1.0 - f;
    room = vec2(floor(p.x / 4.65), floor(p.y / 7.0));
    float pane = th(vec2(floor(p.x / 1.55), floor((p.y - 0.5) / 3.2)));
    col = mix(mix(vec3(0.05, 0.13, 0.27), vec3(0.08, 0.22, 0.42), mix(pane, 0.5, far)), vec3(0.6, 0.64, 0.68), f);`);
  glassMat.color.set(0x1d3f6b); // only used by the poster export; the shader draws its own colours
  const glass = new THREE.Mesh(walls.build(), glassMat);
  const t = new THREE.Group();
  t.position.set(X, 0, Z);
  for (const m of [body, petals, glass]) { m.castShadow = m.receiveShadow = true; t.add(m); }
  group.add(t);

  const circle = (r: number) => {
    const p: number[] = [];
    for (let i = 0; i < 36; i++) { const a = (i / 36) * Math.PI * 2; p.push(X + Math.cos(a) * r, Z + Math.sin(a) * r); }
    return p;
  };
  collision.addPolygon(circle(37.4), undefined, DECK);
  collision.addPolygon(circle(17.6), undefined, 18.7);
  // shaft, bud and mast in slices, each as wide as what you see
  for (let y = 0; y < 200; y += 10) collision.addPolygon(circle(8.5 + 4.1 * Math.pow(1 - THREE.MathUtils.clamp((y - DECK) / 185, 0, 1), 2.1)), undefined, y + 10, y);
  for (let y = 200; y < 254; y += 3) collision.addPolygon(circle(budR(y + 1.5) + (y > 210 ? 1 : 0)), undefined, y + 3, y);
  for (const [r, a, b] of [[9.2, 254, 262], [7.2, 262, 268], [2.8, 268, 293], [1.9, 293, 316], [1.2, 316, 335], [0.5, 335, TIP]]) collision.addPolygon(circle(r), undefined, b, a);
  const lx = Math.cos(lift), lz = Math.sin(lift);
  const corner = (r: number, s: number) => [X + lx * r - lz * s, Z + lz * r + lx * s];
  collision.addPolygon([...corner(35.6, -3.5), ...corner(41.6, -3.5), ...corner(41.6, 3.5), ...corner(35.6, 3.5)], undefined, 19);

  // the light show: always changing, 6 s on each colour and 3 s fading to the next; the shaft is one colour behind the petals
  const SHOW = [[0.05, 1, 0.16], [0.05, 0.85, 0.9], [0.12, 0.35, 1], [0.6, 0.15, 1], [1, 0.12, 0.62], [1, 0.1, 0.08], [1, 0.55, 0.05]].map(([r, g, b]) => new THREE.Color(r, g, b));
  const shade = (out: THREE.Color, s: number) => {
    const k = Math.floor(s / 9) % SHOW.length;
    out.copy(SHOW[k]).lerp(SHOW[(k + 1) % SHOW.length], THREE.MathUtils.smoothstep(s % 9, 6, 9));
  };
  return {
    group,
    update(time: number, night: number, eye?: THREE.Vector3) {
      petals.visible = !eye || eye.y < 200 || eye.y > 254 || Math.hypot(eye.x - X, eye.z - Z) > 17.4;
      uNight.value = night;
      shade(uLed.value, time + 9);
      shade(uWall.value, time);
    },
  };
}
