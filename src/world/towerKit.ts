import * as THREE from 'three';
import type { CityData, Flat } from '../types';
import { MeshBuilder, flatPolygon } from './geom';

// Building blocks for the hand-made skyscrapers in towers.ts: boxes and walls placed in a local frame, and
// facades drawn in the shader. Every facade line is averaged over the pixel it covers, so from across the
// city a wall settles into its mean colour instead of shimmering.

/** a wall's own axes: u runs along it, d straight out of it, y up */
export interface Frame { ox: number; oz: number; ux: number; uz: number; dx: number; dz: number }

export const frame = (ox: number, oz: number, ux: number, uz: number, dx: number, dz: number): Frame => ({ ox, oz, ux, uz, dx, dz });
export const px = (f: Frame, u: number, d: number) => f.ox + f.ux * u + f.dx * d;
export const pz = (f: Frame, u: number, d: number) => f.oz + f.uz * u + f.dz * d;

/** frames of the four walls of a mapped rectangle, with their lengths; coordinates relative to (cx, cz) */
export function rectFrames(p: Flat, cx: number, cz: number) {
  const n = p.length / 2, out: { f: Frame; w: number }[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, ax = p[i * 2] - cx, az = p[i * 2 + 1] - cz, ex = p[j * 2] - cx - ax, ez = p[j * 2 + 1] - cz - az, w = Math.hypot(ex, ez);
    out.push({ f: frame(ax, az, ex / w, ez / w, ez / w, -ex / w), w });
  }
  return out;
}

export const solidBuilder = () => new MeshBuilder(true);
export const wallBuilder = () => new MeshBuilder(false, { aU: 1 });

/** four corners in order; the face is turned to look along n */
export function face(mb: MeshBuilder, c: [number, number, number][], n: [number, number, number], col?: THREE.Color, us?: number[]) {
  const b = mb.count;
  c.forEach((v, i) => mb.vert(v[0], v[1], v[2], n[0], n[1], n[2], col, us ? { aU: [us[i]] } : undefined));
  mb.triFacing(b, b + 1, b + 2, ...n);
  mb.triFacing(b, b + 2, b + 3, ...n);
}

/** solid box between two values on each axis of a frame */
export function box(mb: MeshBuilder, f: Frame, u0: number, u1: number, y0: number, y1: number, d0: number, d1: number, col: THREE.Color, bottom = true) {
  const P = (u: number, y: number, d: number): [number, number, number] => [px(f, u, d), y, pz(f, u, d)];
  face(mb, [P(u0, y0, d1), P(u1, y0, d1), P(u1, y1, d1), P(u0, y1, d1)], [f.dx, 0, f.dz], col);
  face(mb, [P(u0, y0, d0), P(u1, y0, d0), P(u1, y1, d0), P(u0, y1, d0)], [-f.dx, 0, -f.dz], col);
  face(mb, [P(u0, y0, d0), P(u0, y0, d1), P(u0, y1, d1), P(u0, y1, d0)], [-f.ux, 0, -f.uz], col);
  face(mb, [P(u1, y0, d0), P(u1, y0, d1), P(u1, y1, d1), P(u1, y1, d0)], [f.ux, 0, f.uz], col);
  face(mb, [P(u0, y1, d0), P(u1, y1, d0), P(u1, y1, d1), P(u0, y1, d1)], [0, 1, 0], col);
  if (bottom) face(mb, [P(u0, y0, d0), P(u1, y0, d0), P(u1, y0, d1), P(u0, y0, d1)], [0, -1, 0], col);
}

/**
 * Four facade walls around a box, with roof and underside in the solid mesh. flare pushes the top edge
 * outwards by that many metres on every side.
 */
export function wallBox(walls: MeshBuilder, solid: MeshBuilder, f: Frame, u0: number, u1: number, y0: number, y1: number, d0: number, d1: number, roof: THREE.Color, under = roof, flare = 0) {
  const corners = (y: number, e: number): [number, number, number][] => ([[u0 - e, d0 - e], [u1 + e, d0 - e], [u1 + e, d1 + e], [u0 - e, d1 + e]] as const).map(([u, d]) => [px(f, u, d), y, pz(f, u, d)]);
  const lo = corners(y0, 0), hi = corners(y1, flare);
  const n: [number, number][] = [[-f.dx, -f.dz], [f.ux, f.uz], [f.dx, f.dz], [-f.ux, -f.uz]];
  const len = [u1 - u0, d1 - d0, u1 - u0, d1 - d0];
  const tilt = -flare / (y1 - y0), nl = Math.hypot(1, tilt);
  let u = 0;
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    face(walls, [lo[i], lo[j], hi[j], hi[i]], [n[i][0] / nl, tilt / nl, n[i][1] / nl], undefined, [u, u + len[i], u + len[i], u]);
    u += len[i];
  }
  face(solid, hi, [0, 1, 0], roof);
  face(solid, lo, [0, -1, 0], under);
}

/** walls along a closed outline (relative coordinates, positive area) */
export function outlineWalls(mb: MeshBuilder, p: Flat, y0: number, y1: number) {
  const n = p.length / 2;
  let u = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, ax = p[i * 2], az = p[i * 2 + 1], bx = p[j * 2], bz = p[j * 2 + 1], L = Math.hypot(bx - ax, bz - az);
    if (L < 0.01) continue;
    face(mb, [[ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az]], [(bz - az) / L, 0, -(bx - ax) / L], undefined, [u, u + L, u + L, u]);
    u += L;
  }
}

export const lid = (mb: MeshBuilder, p: Flat, y: number, col: THREE.Color) => flatPolygon(mb, p, undefined, y, col);
export const relative = (p: Flat, cx: number, cz: number): Flat => p.map((v, i) => v - (i % 2 ? cz : cx));
export const rectOf = (f: Frame, u0: number, u1: number, d0: number, d1: number, cx: number, cz: number): Flat =>
  [px(f, u0, d0) + cx, pz(f, u0, d0) + cz, px(f, u1, d0) + cx, pz(f, u1, d0) + cz, px(f, u1, d1) + cx, pz(f, u1, d1) + cz, px(f, u0, d1) + cx, pz(f, u0, d1) + cz];

/**
 * A facade drawn in the fragment shader. The body gets p = (metres along the wall, height) and w = pixel size
 * in metres, and sets col (colour), glass (0 wall .. 1 window), room (id of the room behind) and may add glow.
 * lines(x, period, halfWidth, w) = how much of the pixel is covered by a line every `period` metres.
 */
export function facade(uNight: { value: number }, key: string, lit: number, body: string, side: THREE.Side = THREE.FrontSide) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, side });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = uNight;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aU; varying vec2 vWall;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWall = vec2(aU, position.y);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 vWall; uniform float uNight; vec3 gGlow; float gGlass;
      float th(vec2 q) { return fract(sin(dot(q, vec2(41.3, 289.1))) * 43758.5453); }
      float runs(float x, float P, float h) { x += h; float n = floor(x / P); return n * 2.0 * h + min(x - n * P, 2.0 * h); }
      float lines(float x, float P, float h, float w) { return clamp((runs(x + w * 0.5, P, h) - runs(x - w * 0.5, P, h)) / w, 0.0, 1.0); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      {
        vec2 p = vWall, w = max(fwidth(vWall), vec2(0.002)), room = vec2(0.0);
        float far = smoothstep(0.5, 2.2, max(w.x, w.y)), glass = 0.0, shade = 1.0;
        vec3 col = vec3(0.5), glow = vec3(0.0);
        ${body}
        diffuseColor.rgb = col * shade;
        gGlass = glass;
        float r = th(room), r2 = th(room + 11.0);
        float on = mix(step(1.0 - ${lit.toFixed(2)}, r) * (0.4 + 0.6 * r2), ${(lit * 0.7).toFixed(3)}, far);
        gGlow = (mix(vec3(1.0, 0.66, 0.34), vec3(1.0, 0.86, 0.66), r2) * on * glass * 0.42 + glow) * uNight;
      }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.85, 0.16, gGlass);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = 0.3 * gGlass;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += gGlow;');
  };
  m.customProgramCacheKey = () => `tower-${key}`;
  return m;
}

/** lettering on a building: a flat plate centred at (u, y) on the frame's plane, d metres out */
export function lettering(text: string, height: number, color: number, f: Frame, u: number, y: number, d: number) {
  const c = document.createElement('canvas');
  c.height = 96;
  let g = c.getContext('2d')!;
  const font = '600 72px "Segoe UI", Arial, sans-serif';
  g.font = font;
  c.width = Math.ceil(g.measureText(text).width) + 16;
  g = c.getContext('2d')!;
  g.font = font; g.fillStyle = '#fff'; g.textBaseline = 'middle';
  g.fillText(text, 8, 50);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  const mat = new THREE.MeshStandardMaterial({ color, alphaMap: t, transparent: true, depthWrite: false, roughness: 0.5, emissive: color, emissiveIntensity: 0 });
  const m = new THREE.Mesh(new THREE.PlaneGeometry((height * c.width) / c.height, height), mat);
  m.position.set(px(f, u, d), y, pz(f, u, d));
  m.rotation.y = Math.atan2(f.dx, f.dz);
  return m;
}

/** hand real buildings over to a model (they stay on the map), and take away made-up filler standing in the way */
export function claimSite(city: CityData, names: RegExp, x: number, z: number, radius: number, clear: (x: number, z: number) => boolean) {
  const found = new Map<string, Flat>();
  const fillers = city.buildings.length - city.fillerCount;
  city.buildings.forEach((b, i) => {
    if (!b.p.length || Math.hypot(b.p[0] - x, b.p[1] - z) > radius) return;
    if (names.test(b.n ?? '')) { b.model = true; found.set(b.n!, b.p); return; }
    if (i < fillers) return;
    let cx = 0, cz = 0;
    for (let k = 0; k < b.p.length; k += 2) { cx += b.p[k]; cz += b.p[k + 1]; }
    if (clear((cx * 2) / b.p.length, (cz * 2) / b.p.length)) { b.model = true; b.p = []; }
  });
  return found;
}
