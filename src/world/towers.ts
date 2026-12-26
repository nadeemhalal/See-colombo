import * as THREE from 'three';
import type { CityData, Flat } from '../types';
import type { Collision } from './collision';
import {
  type Frame, frame, px, pz, rectFrames, rectOf, relative, solidBuilder, wallBuilder, face, box, wallBox, outlineWalls, lid, facade, lettering, claimSite,
} from './towerKit';

// Hand-made models of Altair, Cinnamon Life at City of Dreams and One Galle Face, standing on their
// OpenStreetMap footprints. Heights and storeys are published figures; everything else is judged from photos.

const c3 = (hex: number) => new THREE.Color(hex);
const WHITE = c3(0xd6d6d2), CREAM = c3(0xd3cdbf), CHARCOAL = c3(0x3a3e42), STONE = c3(0xc3b59d), ROOF = c3(0x9b9a95), GREEN = c3(0x47702f), POOL = c3(0x39b5bd), DECK = c3(0xa58a6a), SOFFIT = c3(0xbdb8aa);

const sites = new Map<string, Flat>();

/** Call right after loading the city, before anything is built from it. */
export function prepareTowerSites(city: CityData) {
  const claim = (names: RegExp, x: number, z: number, r: number, clear: (x: number, z: number) => boolean) => {
    for (const [n, p] of claimSite(city, names, x, z, r, clear)) sites.set(n.toLowerCase(), p);
  };
  // filler houses on Altair's forecourt, along the road north of it and at its corner
  claim(/^altair building/i, 1302, 1746, 130, (x, z) => x > 1228 && x < 1310 && z > 1700 && z < 1722);
  claim(/cinnamon life/i, 560, 1070, 260, (x, z) => x > 455 && x < 640 && z > 960 && z < 1155);
  // and those between the mall and Galle Road
  claim(/^one galle face|^shangri-la hotel/i, 230, 805, 200, (x, z) => x > 160 && x < 205 && z > 825 && z < 890);
}
const site = (name: string) => sites.get(name.toLowerCase());

interface Tower { group: THREE.Group; signs: THREE.Mesh[] }
type Night = { value: number };

function start(name: string, x: number, z: number) {
  const group = new THREE.Group();
  group.name = name;
  group.position.set(x, 0, z);
  return group;
}
function put(group: THREE.Group, mb: ReturnType<typeof solidBuilder>, mat: THREE.Material) {
  if (!mb.count) return;
  const m = new THREE.Mesh(mb.build(), mat);
  m.castShadow = m.receiveShadow = true;
  group.add(m);
}
const painted = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });

// ---------- Altair ----------

function altair(uNight: Night, collision: Collision): Tower | null {
  const plot = site('Altair Building');
  if (!plot) return null;
  const X = 1302, Z = 1746, group = start('altair', X, Z);
  // u runs east along the plot's southern edge, d towards the park in the south
  const F = frame(1267.6 - X, 1789.7 - Z, 0.9305, -0.3664, 0.3664, 0.9305);
  const D0 = -46, D1 = -20, POD = 18, JOIN = 136, TOP = 209, HIGH = 236;
  const FL = 3.42;
  const solid = solidBuilder(), grid = wallBuilder(), lattice = wallBuilder(), plain = wallBuilder(), glass = wallBuilder(), podium = wallBuilder();
  const P = (u: number, y: number, d: number): [number, number, number] => [px(F, u, d), y, pz(F, u, d)];

  // the leaning tower: 13.8 degrees up to the 39th floor, where it meets the straight one, then upright
  const lean = (y: number) => THREE.MathUtils.clamp((y - POD) / (JOIN - POD), 0, 1) * 28;
  const east = (y: number) => 40 + lean(y);
  const west = (y: number) => (y <= JOIN ? 2 + lean(y) : 30 + ((y - JOIN) / (TOP - JOIN)) * 16);
  const levels: number[] = [];
  for (let i = 0; i <= 14; i++) levels.push(POD + ((JOIN - POD) * i) / 14);
  for (let i = 1; i <= 5; i++) levels.push(JOIN + ((TOP - JOIN) * i) / 5);
  for (let i = 0; i + 1 < levels.length; i++) {
    const a = levels[i], b = levels[i + 1], w = west(a), next = i + 2 < levels.length ? west(b) : east(b);
    const e0 = east(a), e1 = east(b);
    for (const [d, s] of [[D1, 1], [D0, -1]]) {
      face(lattice, [P(w, a, d), P(e0, a, d), P(e1, b, d), P(w, b, d)], [F.dx * s, 0, F.dz * s], undefined, [w, e0, e1, w]);
    }
    // glass end towards the lake, a planted terrace on top of every step
    face(glass, [P(w, a, D0), P(w, a, D1), P(w, b, D1), P(w, b, D0)], [-F.ux, 0, -F.uz], undefined, [0, D1 - D0, D1 - D0, 0]);
    const slope = (e1 - e0) / (b - a), l = Math.hypot(1, slope);
    face(plain, [P(e0, a, D0), P(e0, a, D1), P(e1, b, D1), P(e1, b, D0)], [F.ux / l, -slope / l, F.uz / l], undefined, [0, D1 - D0, D1 - D0, 0]);
    face(solid, [P(w, b, D0), P(next, b, D0), P(next, b, D1), P(w, b, D1)], [0, 1, 0], CREAM);
    box(solid, F, w - 0.25, w + 0.35, b - 0.5, b + 0.75, D0 - 0.2, D1 + 0.2, CREAM);
    if (i % 2 === 0 || a >= JOIN) box(solid, F, w + 0.4, w + 1.3, b, b + 1.5, D0 + 3, D1 - 3, GREEN, false);
    for (let y = a + FL; y < b - 1.5; y += FL) box(solid, F, w - 1, w, y - 0.3, y, D0 + 1.5, D1 - 1.5, CREAM);
  }

  // the straight tower: a plain grid of square windows, open at the very top
  const U0 = 68, U1 = 100;
  wallBox(grid, solid, F, U0, U1, POD, HIGH, D0, D1, ROOF);
  face(plain, [P(U0 - 0.15, POD, D0), P(U0 - 0.15, POD, D1), P(U0 - 0.15, HIGH, D1), P(U0 - 0.15, HIGH, D0)], [-F.ux, 0, -F.uz], undefined, [0, D1 - D0, D1 - D0, 0]);
  const south = frame(px(F, U0, D1), pz(F, U0, D1), F.ux, F.uz, F.dx, F.dz);
  const north = frame(px(F, U1, D0), pz(F, U1, D0), -F.ux, -F.uz, -F.dx, -F.dz);
  const right = frame(px(F, U1, D1), pz(F, U1, D1), -F.dx, -F.dz, F.ux, F.uz);
  const left = frame(px(F, U0, D0), pz(F, U0, D0), F.dx, F.dz, -F.ux, -F.uz);
  for (const [f, w] of [[south, 32], [north, 32], [right, 26], [left, 26]] as [Frame, number][]) {
    const n = Math.round(w / 3.2);
    for (let i = 0; i <= n; i++) { const u = (i / n) * (w - 0.9); box(solid, f, u, u + 0.9, HIGH, 239.2, -0.8, 0, CREAM, false); }
    box(solid, f, 0, w, 239.1, 240, -0.9, 0, CREAM);
    box(solid, f, 0, w, HIGH - 0.4, HIGH + 0.3, -0.5, 0, CREAM);
  }
  box(solid, F, 86, 97, HIGH, 239, -44.6, -39.4, SOFFIT);
  // balconies in zigzag chains
  const balcony = (f: Frame, u: number, y: number) => {
    box(solid, f, u, u + 3, y - 0.35, y + 0.35, 0, 2.1, CREAM);
    box(solid, f, u, u + 3, y + 0.35, y + 1.05, 1.98, 2.06, c3(0x6d7f80), false);
  };
  for (let k = 3; k < 57; k++) {
    if (k > 26 && k < 30) continue;
    const y = POD + k * 3.46, z = k % 2 ? 3.2 : 0;
    balcony(south, 5 + z, y); balcony(right, 3 + z, y); balcony(north, 20 + z, y);
    if (k < 38 && k > 7) balcony(F0(F, D1), Math.min(26 + lean(y) * (k < 20 ? 0.55 : 1), east(y) - 8), POD + k * FL);
  }

  // podium: pale louvres over the whole plot with a garden on top
  const rel = relative(plot, X, Z);
  outlineWalls(podium, rel, 0, POD);
  lid(solid, rel, POD, c3(0xaeb092));
  for (const { f, w } of rectFrames(plot, X, Z)) if (w > 3) { box(solid, f, 0, w, POD, POD + 1.3, -1.3, -0.3, GREEN, false); box(solid, f, 0, w, POD - 0.6, POD + 0.3, -0.3, 0.3, CREAM); }
  collision.addPolygon(plot, undefined, POD);
  collision.addPolygon(rectOf(F, U0, U1, D0, D1, X, Z), undefined, HIGH);
  collision.addPolygon(rectOf(F, 86, 97, -44.6, -39.4, X, Z), undefined, 239);
  // the leaning tower floor by floor, so that the air under and above the lean is free
  for (let i = 0; i + 1 < levels.length; i++) for (let k = 0; k < 2; k++) {
    const a = levels[i] + ((levels[i + 1] - levels[i]) * k) / 2, b = levels[i] + ((levels[i + 1] - levels[i]) * (k + 1)) / 2;
    collision.addPolygon(rectOf(F, west(levels[i]), east((a + b) / 2), D0, D1, X, Z), undefined, b, a);
  }

  const stone = 'vec3(0.66, 0.62, 0.54)', pane = 'mix(vec3(0.07, 0.10, 0.13), vec3(0.20, 0.23, 0.24), mix(th(room + 3.0), 0.4, far))';
  // after dark the pale concrete is lit from below
  const wash = 'glow += col * vec3(1.0, 0.72, 0.42) * (1.0 - glass) * 0.16;';
  put(group, lattice, facade(uNight, 'altair-lattice', 0.2, `
    float q = p.y - 18.0, k = 0.2456, wd = w.x + w.y * k;
    float a = lines(p.x - q * k, 3.5, 0.32, wd), b = lines(p.x + q * k, 3.5, 0.32, wd), s = lines(q, ${FL}, 0.45, w.y);
    float solidity = 1.0 - (1.0 - a) * (1.0 - b) * (1.0 - s);
    room = floor(vec2(p.x / 3.5, q / ${FL})); glass = 1.0 - solidity;
    float under = fract(q / ${FL});
    col = mix(${pane} * mix(1.0 - 0.45 * smoothstep(0.5, 0.9, under), 0.8, far), ${stone}, solidity); ${wash}`));
  put(group, grid, facade(uNight, 'altair-grid', 0.2, `
    float q = p.y - 18.0;
    float solidity = 1.0 - (1.0 - lines(p.x, 3.2, 0.62, w.x)) * (1.0 - lines(q, 3.46, 0.8, w.y));
    room = floor(vec2(p.x / 3.2, q / 3.46)); glass = 1.0 - solidity;
    col = mix(${pane} * mix(1.0 - 0.45 * smoothstep(0.45, 0.8, fract(q / 3.46)), 0.8, far), ${stone}, solidity); ${wash}`));
  put(group, plain, facade(uNight, 'altair-plain', 0.15, `
    float win = lines(p.x - 4.0, 6.0, 0.4, w.x) * lines(p.y - 1.7, 3.46, 0.6, w.y);
    room = floor(vec2(p.x / 6.0, p.y / 3.46)); glass = win;
    col = mix(${stone}, vec3(0.09, 0.11, 0.13), win); ${wash}`));
  put(group, glass, facade(uNight, 'altair-end', 0.3, `
    float bar = 1.0 - (1.0 - lines(p.x, 2.4, 0.06, w.x)) * (1.0 - lines(p.y - 18.0, ${FL}, 0.2, w.y));
    room = floor(vec2(p.x / 4.8, (p.y - 18.0) / ${FL})); glass = 1.0 - bar;
    col = mix(vec3(0.13, 0.19, 0.21), ${stone}, bar);`));
  put(group, podium, facade(uNight, 'altair-podium', 0.8, `
    float shop = 1.0 - smoothstep(4.6 - w.y, 4.6 + w.y, p.y);
    float band = lines(p.y - 6.0, 1.5, 0.5, w.y);
    float post = lines(p.x, 6.0, 0.35, w.x);
    room = vec2(floor(p.x / 6.0), 0.0); glass = shop * (1.0 - post);
    col = mix(mix(vec3(0.10, 0.10, 0.10), ${stone}, max(band, post)), mix(vec3(0.10, 0.14, 0.15), ${stone}, post), shop);`));
  put(group, solid, painted());
  return { group, signs: [] };
}
/** the same frame moved out by d */
function F0(f: Frame, d: number): Frame { return frame(px(f, 0, d), pz(f, 0, d), f.ux, f.uz, f.dx, f.dz); }

// ---------- Cinnamon Life ----------

/** skyline of the hotel slab as (metres from its north end, height) */
const HOTEL: [number, number][] = [
  [0, 21.5], [0, 62], [4, 84], [10, 89], [10, 104], [20, 118], [27, 126], [36, 129], [60, 140], [77, 140], [81, 130], [92, 128], [97, 119], [118, 118],
  [124, 108], [130, 105], [133, 88], [138, 83], [140, 66], [135, 52], [139, 41], [138, 21.5],
];

function cinnamonLife(uNight: Night, collision: Collision): Tower | null {
  const plot = site('Cinnamon Life at City of Dreams');
  if (!plot) return null;
  const X = 548, Z = 1060, group = start('cinnamon-life', X, Z);
  // u runs south along the plot's eastern edge, d west towards the lake
  const F = frame(592.8 - X, 963.8 - Z, 0.2247, 0.9744, -0.9744, 0.2247);
  const POD = 22;
  const solid = solidBuilder(), maze = wallBuilder(), curtain = wallBuilder(), lattice = wallBuilder(), patch = wallBuilder(), stone = wallBuilder(), flats = wallBuilder();
  const P = (u: number, y: number, d: number): [number, number, number] => [px(F, u, d), y, pz(F, u, d)];
  const signs: THREE.Mesh[] = [];

  // the hotel: one broad slab with a broken outline
  const H0 = 12, DB = 18, DF = 48;
  const tris = THREE.ShapeUtils.triangulateShape(HOTEL.map(([u, y]) => new THREE.Vector2(u, y)), []);
  for (const [d, s] of [[DF, 1], [DB, -1]]) {
    const b = maze.count;
    for (const [u, y] of HOTEL) { const v = P(H0 + u, y, d); maze.vert(v[0], v[1], v[2], F.dx * s, 0, F.dz * s, undefined, { aU: [u] }); }
    for (const t of tris) maze.triFacing(b + t[0], b + t[1], b + t[2], F.dx * s, 0, F.dz * s);
  }
  for (let i = 0; i + 1 < HOTEL.length; i++) {
    const [u0, y0] = HOTEL[i], [u1, y1] = HOTEL[i + 1], L = Math.hypot(u1 - u0, y1 - y0), nu = -(y1 - y0) / L, ny = (u1 - u0) / L;
    const top = ny > 0.6;
    const strip: [number, number, number][] = [P(H0 + u0, y0, DB), P(H0 + u1, y1, DB), P(H0 + u1, y1, DF), P(H0 + u0, y0, DF)];
    if (top) face(solid, strip, [F.ux * nu, ny, F.uz * nu], c3(0x4b5258));
    else face(maze, strip, [F.ux * nu, ny, F.uz * nu], undefined, [DB, DB, DF, DF]);
    // a white edge folds around the outline
    const e = 0.9, q = (u: number, y: number, k: number, d: number) => P(H0 + u - nu * k, y - ny * k, d);
    face(solid, [q(u0, y0, 0, DF + 0.25), q(u1, y1, 0, DF + 0.25), q(u1, y1, e, DF + 0.25), q(u0, y0, e, DF + 0.25)], [F.dx, 0, F.dz], WHITE);
  }
  // glass boxes hanging out of the front, the biggest one on a tall white column
  const hang = (u0: number, u1: number, y0: number, y1: number, d1: number, flare: number) => wallBox(curtain, solid, F, u0, u1, y0, y1, DF - 1, d1, c3(0x59676b), SOFFIT, flare);
  hang(36, 66, 83, 106, 80, 0.8);
  hang(15, 37, 86, 107, 64, 0.6);
  hang(86, 118, 101, 123, 61, 0.6);
  box(solid, F, 45, 51, POD, 83, 67, 76, WHITE);
  box(solid, F, 44.9, 45.6, POD, 83, 69.5, 73.5, c3(0x33454b), false);
  box(solid, F, 46.8, 49.2, POD, 83, 75.6, 76.1, c3(0x33454b), false);

  // offices: a plain glass tower behind the hotel
  wallBox(curtain, solid, F, 118, 160, 21.5, 132, 0.5, 16, ROOF);
  box(solid, F, 126, 150, 132, 136, 4, 13, SOFFIT, false);

  // podium: patchwork cladding, a stone tier with three lattice pavilions, and the pool on its own stone box
  const rel = relative(plot, X, Z);
  outlineWalls(patch, rel, 0, POD);
  lid(solid, rel, POD, c3(0xb8ab98));
  for (const { f, w } of rectFrames(plot, X, Z)) box(solid, f, 0, w, POD - 0.3, POD + 1, -0.3, 0.2, c3(0x8f8c86));
  wallBox(stone, solid, F, 12, 82, POD, 33, 80, 132, c3(0xb8ab98));
  for (const [u0, u1, d0, d1, y] of [[15, 39, 106, 129, 46], [47, 74, 104, 129, 47], [17, 62, 81, 101, 51]]) wallBox(lattice, solid, F, u0, u1, 33, y, d0, d1, c3(0xb39d87), SOFFIT, 2.2);
  wallBox(stone, solid, F, 121, 157, 25, 39, 64, 97, DECK, SOFFIT, 3);
  box(solid, F, 126, 152, POD, 25, 68, 92, c3(0x4a4c4c), false);
  box(solid, F, 122, 156, 39, 39.25, 84, 97, POOL, false);
  box(solid, F, 126, 131, 39, 43, 67, 73, c3(0x5a8a80), false);
  box(solid, F, 143, 151, 39, 43, 66, 72, c3(0x9a7c5c), false);
  // the car park ramp curls round the south-west corner behind white rings
  {
    const cx = 156, cd = 101;
    for (let k = 0; k < 6; k++) {
      const m = new THREE.CylinderGeometry(9, 9, 2.1, 28, 1).toNonIndexed(), pos = m.getAttribute('position'), nor = m.getAttribute('normal');
      const b = solid.count;
      for (let i = 0; i < pos.count; i++) solid.vert(pos.getX(i) + px(F, cx, cd), pos.getY(i) + 1.6 + k * 3.8, pos.getZ(i) + pz(F, cx, cd), nor.getX(i), nor.getY(i), nor.getZ(i), WHITE);
      for (let i = 0; i < pos.count; i += 3) solid.tri(b + i, b + i + 1, b + i + 2);
    }
    const f = rectFrames(plot, X, Z);
    // the name on the longest stretch facing the lake in the south-west
    const s = f.filter(({ f: g, w }) => w > 25 && g.dx < 0 && g.dz > 0.3).sort((a, b) => b.w - a.w)[0];
    if (s) signs.push(lettering('CITY OF DREAMS', 4.2, 0xf2efe6, s.f, s.w / 2, 15.5, 0.35), lettering('SRI LANKA', 2.2, 0xf2efe6, s.f, s.w / 2, 11.4, 0.35));
  }
  collision.addPolygon(plot, undefined, POD);
  // the slab's roof in steps, as its outline goes
  const skyline = HOTEL.slice(1, HOTEL.findIndex(([, y]) => y === 66) + 1);
  for (let i = 0; i + 1 < skyline.length; i++) {
    const [u0, y0] = skyline[i], [u1, y1] = skyline[i + 1], n = Math.ceil((u1 - u0) / 2);
    for (let k = 0; k < n; k++) collision.addPolygon(rectOf(F, H0 + u0 + ((u1 - u0) * k) / n, H0 + u0 + ((u1 - u0) * (k + 1)) / n, DB, DF, X, Z), undefined, y0 + ((y1 - y0) * (k + (y1 > y0 ? 0 : 1))) / n);
  }
  for (const [a, b, c, d, e] of [[36, 66, 83, 106, 80], [15, 37, 86, 107, 64], [86, 118, 101, 123, 61]]) collision.addPolygon(rectOf(F, a, b, DF, e, X, Z), undefined, d, c);
  collision.addPolygon(rectOf(F, 45, 51, 67, 76, X, Z), undefined, 83);
  collision.addPolygon(rectOf(F, 12, 82, 80, 132, X, Z), undefined, 33);
  for (const [a, b, c, d, h] of [[15, 39, 106, 129, 46], [47, 74, 104, 129, 47], [17, 62, 81, 101, 51], [121, 157, 64, 97, 39]]) collision.addPolygon(rectOf(F, a, b, c, d, X, Z), undefined, h);
  collision.addPolygon(rectOf(F, 118, 160, 0.5, 16, X, Z), undefined, 132);

  // the two apartment towers beside it
  for (const [name, h] of [['The Residence at Cinnamon Life', 154], ['The Suites at Cinnamon Life', 134]] as const) {
    const p = site(name);
    if (!p) continue;
    const r = relative(p, X, Z), fr = rectFrames(p, X, Z);
    outlineWalls(flats, r, 0, h);
    lid(solid, r, h, ROOF);
    for (const { f, w } of fr) {
      box(solid, f, 0, w, h - 0.5, h + 1.2, -0.4, 0.3, WHITE);
      for (const a of [0, w - 1]) box(solid, f, a, a + 1, 0, h, -0.6, 0.4, WHITE, false);
      if (w > 30) box(solid, f, w * 0.3, w * 0.7, h, h + 6, -18, -7, WHITE, false);
    }
    collision.addPolygon(p, undefined, h);
  }

  put(group, maze, facade(uNight, 'cl-maze', 0.15, `
    // dark glass crossed by white lines that follow a coarse grid but miss out many of its edges
    vec2 g = vec2(p.x / 5.6, p.y / 7.4), id = floor(g), near_ = floor(g + 0.5);
    float v = lines(p.x, 5.6, 0.24, w.x) * step(th(vec2(near_.x, id.y) + 5.0), 0.46);
    float h = lines(p.y, 7.4, 0.24, w.y) * step(th(vec2(id.x, near_.y) + 27.0), 0.5);
    float line = max(v, h);
    float thin = 1.0 - (1.0 - lines(p.x, 1.4, 0.05, w.x)) * (1.0 - lines(p.y, 3.7, 0.14, w.y));
    room = floor(vec2(p.x / 2.8, p.y / 3.7));
    float tone = mix(th(vec2(id.x, id.y) + 2.0), 0.5, far);
    col = mix(mix(vec3(0.035, 0.055, 0.075), vec3(0.09, 0.13, 0.155), tone), vec3(0.02), thin * 0.6);
    col = mix(col, vec3(0.66, 0.68, 0.68), line);
    glass = (1.0 - line) * (1.0 - thin * 0.5);
    glow = vec3(0.75, 0.85, 1.0) * line * 0.38;`));
  put(group, curtain, facade(uNight, 'cl-curtain', 0.2, `
    float bar = 1.0 - (1.0 - lines(p.x, 2.0, 0.07, w.x)) * (1.0 - lines(p.y, 3.8, 0.1, w.y));
    room = floor(vec2(p.x / 4.0, p.y / 3.8)); glass = 1.0 - bar;
    col = mix(vec3(0.08, 0.17, 0.185) * (0.8 + 0.5 * mix(th(room + 4.0), 0.5, far)), vec3(0.52, 0.60, 0.58), bar);`));
  put(group, lattice, facade(uNight, 'cl-lattice', 0.45, `
    float k = 0.75, wd = w.x + w.y * k;
    float bar = 1.0 - (1.0 - lines(p.x - p.y * k, 3.0, 0.13, wd)) * (1.0 - lines(p.x + p.y * k, 3.0, 0.13, wd));
    room = floor(p / 4.0); glass = 1.0 - bar;
    col = mix(vec3(0.10, 0.20, 0.20), vec3(0.66, 0.68, 0.66), bar);`));
  put(group, stone, facade(uNight, 'cl-stone', 0.5, `
    float slot = lines(p.x + p.y * 0.5, 4.4, 0.35, w.x) * step(0.45, th(vec2(floor((p.x + p.y * 0.5) / 4.4 + 0.5), floor(p.y / 3.6)))) * (1.0 - lines(p.y, 3.6, 0.7, w.y));
    float joint = max(lines(p.x, 1.6, 0.02, w.x), lines(p.y, 0.9, 0.02, w.y));
    vec2 slab = floor(p / vec2(1.6, 0.9));
    room = floor(p / 4.0); glass = slot;
    col = mix(vec3(0.56, 0.49, 0.40) * (0.88 + 0.22 * mix(th(slab), 0.5, far)) * (1.0 - 0.35 * joint), vec3(0.06, 0.07, 0.08), slot);`));
  put(group, patch, facade(uNight, 'cl-patch', 0.5, `
    vec2 cell = floor(p / vec2(4.6, 2.3));
    float t = mix(th(cell), 0.5, far), t2 = th(cell + 9.0);
    vec3 a = mix(vec3(0.13, 0.10, 0.07), vec3(0.27, 0.25, 0.215), step(0.42, t));
    a = mix(a, vec3(0.075, 0.095, 0.12), step(0.7, t));
    col = mix(a, vec3(0.16, 0.15, 0.135), far * 0.6) * (0.92 + 0.12 * t2) * (1.0 - 0.3 * max(lines(p.x, 4.6, 0.03, w.x), lines(p.y, 2.3, 0.03, w.y)));
    float shop = 1.0 - smoothstep(3.6 - w.y, 3.6 + w.y, p.y);
    float post = lines(p.x, 4.6, 0.25, w.x);
    room = vec2(floor(p.x / 9.2), 0.0); glass = shop * (1.0 - post);
    col = mix(col, mix(vec3(0.08, 0.10, 0.11), vec3(0.3), post), shop);`));
  put(group, flats, facade(uNight, 'cl-flats', 0.28, `
    float band = lines(p.y, 3.45, 0.55, w.y), pier = lines(p.x, 5.2, 0.55, w.x), mull = lines(p.x, 1.3, 0.05, w.x);
    float solidity = 1.0 - (1.0 - band) * (1.0 - pier);
    room = floor(vec2(p.x / 5.2, p.y / 3.45)); glass = (1.0 - solidity) * (1.0 - mull);
    col = mix(mix(vec3(0.10, 0.15, 0.21) * (0.75 + 0.6 * mix(th(room + 2.0), 0.5, far)), vec3(0.4), mull), vec3(0.64, 0.65, 0.66), solidity);`));
  put(group, solid, painted());
  signs.forEach((s) => group.add(s));
  return { group, signs };
}

// ---------- One Galle Face ----------

function oneGalleFace(uNight: Night, collision: Collision): Tower | null {
  const mall = site('One Galle Face');
  if (!mall) return null;
  const X = 230, Z = 805, group = start('one-galle-face', X, Z);
  const POD = 28;
  const solid = solidBuilder(), dark = wallBuilder(), office = wallBuilder(), hotel = wallBuilder(), stone = wallBuilder();
  const signs: THREE.Mesh[] = [];

  // the mall
  const rel = relative(mall, X, Z);
  outlineWalls(stone, rel, 0, POD);
  lid(solid, rel, POD, c3(0xb3b1aa));
  for (const { f, w } of rectFrames(mall, X, Z)) {
    box(solid, f, 0, w, POD - 0.8, POD + 1.1, -0.4, 0.35, c3(0xd0c8b6));
    if (w > 40) box(solid, f, w * 0.12, w * 0.88, POD, POD + 1.6, -2.4, -0.9, GREEN, false);
  }
  collision.addPolygon(mall, undefined, POD);
  // plant and skylights on its roof
  for (const [x, z, a, b, h, c] of [[232, 815, 11, 7, 5, 0x3b3f44], [252, 800, 8, 8, 3, 0xc9c8c2], [262, 822, 9, 6, 2.5, 0xc9c8c2], [218, 812, 6, 4, 3, 0xc9c8c2], [240, 838, 12, 5, 2, 0xb9b8b2], [225, 700, 10, 8, 3, 0xdadada]] as const) {
    box(solid, frame(x - X, z - Z, 0.254, 0.967, 0.967, -0.254), -a, a, POD, POD + h, -b, b, c3(c), false);
  }

  // the two residential towers: charcoal and glass in white frames, 194 m
  for (const name of ['One Galle Face Tower 1', 'One Galle Face Tower 2']) {
    const p = site(name);
    if (!p) continue;
    const TOP = 186, FL = 3.75, fr = rectFrames(p, X, Z);
    // plan with a balcony bay on the sea and city sides and a deep slot in the other two
    const plan: number[] = [];
    const bays = fr.map(({ w }, i) => (i % 2 ? { a: w * 0.42, b: w * 0.55, d: 7 } : { a: w * 0.35, b: w * 0.65, d: 2.2 }));
    fr.forEach(({ f }, i) => {
      const { a, b, d } = bays[i];
      for (const [u, dd] of [[0, 0], [a, 0], [a, -d], [b, -d], [b, 0]]) plan.push(px(f, u, dd), pz(f, u, dd));
    });
    outlineWalls(dark, plan, POD, TOP);
    lid(solid, plan, TOP, ROOF);
    fr.forEach(({ f, w }, i) => {
      const { a, b } = bays[i];
      const bar = (u0: number, u1: number, y0: number, y1: number, d = 0.35) => box(solid, f, u0, u1, y0, y1, -0.3, d, WHITE);
      if (i % 2 === 0) {
        for (const u of [a - 1, b]) bar(u, u + 1, POD, 193.4, 0.7);
        for (let y = POD + FL; y < TOP - 6; y += FL) {
          box(solid, f, a, b, y - 0.3, y, -2.2, -0.2, c3(0x8c8f90));
          box(solid, f, a, b, y, y + 0.95, -0.35, -0.25, c3(0x5d686b), false);
        }
      } else {
        // a strip of small windows in a white grid beside the slot
        for (const u of [a - 7, a - 1]) bar(u, u + 0.8, POD, 163);
        bar(a - 4, a - 3.6, POD, 163);
        for (let y = POD + FL; y < 163; y += FL) bar(a - 7, a - 0.2, y - 0.5, y + 0.35, 0.25);
      }
      for (let k = 1; k < 9; k++) {
        const y = POD + k * FL * 4.5 - (i % 2) * FL;
        if (y < 172) { bar(0, a, y, y + 0.75); bar(b, w, y + FL * 1.5 * ((k + i) % 2), y + 0.75 + FL * 1.5 * ((k + i) % 2)); }
      }
      // white canopy frame over the roof terrace
      box(solid, f, -0.6, w + 0.6, 193.2, 194, -1.4, 0.6, WHITE);
      for (const u of [0, w * 0.2, w * 0.8]) box(solid, f, u, u + 0.7, TOP, 193.3, -0.8, 0, WHITE, false);
    });
    const { f, w } = fr[0], depth = fr[1].w;
    for (const u of [a4(w, 0.35), a4(w, 0.65)]) box(solid, f, u, u + 0.8, 193.2, 194, -depth, 0, WHITE);
    box(solid, f, w * 0.3, w * 0.7, TOP, 194.5, -depth * 0.68, -depth * 0.32, CHARCOAL, false);
    collision.addPolygon(plan.map((v, i) => v + (i % 2 ? Z : X)), undefined, 194); // with its slots
  }

  // the office tower: white bands between two white piers on its long sides, 158 m
  const op = site('One Galle Face Tower');
  if (op) {
    const fr = rectFrames(op, X, Z), LOW = 146, TOP = 156, FL = 3.9;
    const long = fr[1], depth = fr[0].w, L = long.w;
    wallBox(office, solid, long.f, 0, L, POD, LOW, -depth, 0, ROOF);
    wallBox(office, solid, long.f, L * 0.24, L * 0.76, LOW, TOP, -depth, 0, ROOF);
    fr.forEach(({ f, w }, i) => {
      box(solid, f, -0.3, w + 0.3, 0, POD + 1.5, -1, 0.5, c3(0xcfc4ae), false);
      for (let k = 0; k < 4; k++) box(solid, f, w * (0.06 + k * 0.24), w * (0.22 + k * 0.24), 8, POD - 2, 0, 0.7, STONE, false);
      box(solid, f, w * 0.1, w * 0.9, 0, 5.4, 0, 0.72, c3(0x2c3236), false);
      if (i % 2) {
        for (const u of [0.24, 0.76]) box(solid, f, w * u - 0.8, w * u + 0.8, 0, TOP + 1.2, -0.3, 1, WHITE, false);
        for (let y = POD + FL; y < LOW + 1; y += FL) box(solid, f, w * 0.24, w * 0.76, y - 1.1, y, -0.2, 0.4, WHITE);
        signs.push(lettering('ONE GALLE FACE', 3, 0xf4f4f0, f, w / 2, 151, 0.4));
      } else for (let y = POD + FL; y < LOW; y += FL) box(solid, f, 0, w, y - 0.25, y, -0.2, 0.15, c3(0xa9adaf), false);
    });
    for (const [a, b] of [[-0.8, 0.24], [0.76, 1]]) {
      const u0 = a < 0 ? -0.8 : L * a, u1 = b === 1 ? L + 0.8 : L * b;
      box(solid, long.f, u0, u1, 151, 152, -depth - 0.8, 0.8, WHITE);
      for (const d of [-depth, -depth / 2, -0.8]) { const u = a < 0 ? 0 : L - 0.8; box(solid, long.f, u, u + 0.8, LOW, 151, d, d + 0.8, WHITE, false); }
    }
    box(solid, long.f, L * 0.22, L * 0.78, TOP + 0.6, TOP + 1.6, -depth - 0.8, 0.8, WHITE);
    collision.addPolygon(op, undefined, 152); // lower at both ends
    collision.addPolygon(rectOf(long.f, L * 0.22, L * 0.78, -depth - 0.8, 0.8, X, Z), undefined, 158);
  }

  // the Shangri-La hotel: dark bronze glass between white piers, 134 m
  const sp = site('Shangri-La Hotel Colombo');
  if (sp) {
    const rect = sp.slice(0, 8), fr = rectFrames(rect, X, Z), CAP = 125, TOP = 134, FL = 3.6;
    outlineWalls(hotel, relative(rect, X, Z), POD - 0.5, CAP); // below that it stands inside the mall block
    outlineWalls(hotel, relative(rect, X, Z), CAP, TOP - 1.5);
    lid(solid, relative(rect, X, Z), TOP - 0.05, ROOF);
    fr.forEach(({ f, w }, i) => {
      const pier = (a: number, b: number) => box(solid, f, w * a, w * b, POD - 0.5, CAP, -0.4, 0.8, WHITE, false);
      box(solid, f, -0.2, w + 0.2, CAP + 1, TOP, -0.6, 0.5, c3(0x55524d));
      box(solid, f, -0.8, w + 0.8, CAP - 0.2, CAP + 1, -0.6, 0.85, WHITE);
      if (i % 2) {
        pier(0, 0.06); pier(0.27, 0.31); pier(0.94, 1);
        for (let y = POD + 2 + FL * 0.9; y < CAP; y += FL) box(solid, f, w * 0.31, w * 0.94, y - 1.5, y, -0.2, 0.5, WHITE);
      } else { pier(0, 0.05); pier(0.2, 0.31); pier(0.69, 0.8); pier(0.95, 1); }
      for (let y = POD + 2 + FL * 0.9; y < CAP; y += FL) if (i % 2 === 0) { box(solid, f, w * 0.05, w * 0.2, y - 1.3, y, -0.2, 0.4, WHITE); box(solid, f, w * 0.8, w * 0.95, y - 1.3, y, -0.2, 0.4, WHITE); }
      signs.push(lettering('Shangri-La', 5.6, 0xf2b338, f, w / 2, 129.6, 0.62));
    });
    collision.addPolygon(rect, undefined, TOP);
  }

  put(group, dark, facade(uNight, 'ogf-dark', 0.17, `
    float q = p.y - ${POD}.0, crown = smoothstep(143.0, 143.5, q);
    float wall = lines(q, 3.75, 0.62, w.y) * (1.0 - 0.8 * crown), mull = lines(p.x, 1.5, 0.07, w.x);
    room = floor(vec2(p.x / 3.0, q / 3.75 + 0.5)); glass = (1.0 - wall) * (1.0 - mull);
    col = mix(vec3(0.045, 0.07, 0.085) * (0.8 + 0.7 * mix(th(room + 2.0), 0.5, far)), vec3(0.075, 0.08, 0.085), max(wall, mull));
    col = mix(col, vec3(0.10, 0.15, 0.17) * (1.0 - 0.4 * max(wall, mull)), crown);`));
  put(group, office, facade(uNight, 'ogf-office', 0.2, `
    float q = p.y - ${POD}.0, bar = 1.0 - (1.0 - lines(p.x, 1.5, 0.06, w.x)) * (1.0 - lines(q, 3.9, 0.35, w.y));
    room = floor(vec2(p.x / 6.0, q / 3.9)); glass = 1.0 - bar;
    col = mix(vec3(0.05, 0.07, 0.08) * (0.85 + 0.4 * mix(th(room + 1.0), 0.5, far)), vec3(0.09, 0.095, 0.10), bar);`));
  put(group, hotel, facade(uNight, 'ogf-hotel', 0.24, `
    float q = p.y - 14.0, wall = lines(q, 3.6, 0.5, w.y), mull = lines(p.x, 1.7, 0.12, w.x);
    room = floor(vec2(p.x / 3.4, q / 3.6)); glass = (1.0 - wall) * (1.0 - mull);
    col = mix(vec3(0.07, 0.07, 0.06) * (0.8 + 0.6 * mix(th(room + 2.0), 0.5, far)), vec3(0.15, 0.13, 0.10), max(wall, mull));`));
  put(group, stone, facade(uNight, 'ogf-mall', 0.85, `
    float bay = floor(p.x / 11.0), kind = th(vec2(bay, 3.0)), fx = fract(p.x / 11.0);
    vec3 cream = vec3(0.60, 0.54, 0.44) * (0.94 + 0.1 * mix(th(floor(p / vec2(2.75, 1.8))), 0.5, far));
    cream *= 1.0 - 0.22 * max(lines(p.x, 2.75, 0.03, w.x), lines(p.y, 1.8, 0.03, w.y));
    float inset = smoothstep(0.08, 0.08 + w.x / 11.0, fx) * smoothstep(0.92, 0.92 - w.x / 11.0, fx) * smoothstep(8.5, 8.5 + w.y, p.y) * smoothstep(24.5, 24.5 - w.y, p.y);
    float louvre = lines(p.y, 2.6, 0.75, w.y);
    vec3 panel = kind > 0.74 ? vec3(0.085, 0.05, 0.045) : kind > 0.45 ? mix(vec3(0.07, 0.08, 0.085), vec3(0.64, 0.63, 0.60), louvre) : cream;
    col = mix(cream, panel, inset);
    float shop = 1.0 - smoothstep(5.6 - w.y, 5.6 + w.y, p.y), post = lines(p.x, 5.5, 0.45, w.x);
    room = vec2(floor(p.x / 5.5), 0.0); glass = shop * (1.0 - post);
    col = mix(col, mix(vec3(0.09, 0.11, 0.12), cream, post), shop);`));
  put(group, solid, painted());
  signs.forEach((s) => group.add(s));
  return { group, signs };
}
const a4 = (w: number, k: number) => w * k - 0.4;

/** All three, in one group. */
export function buildTowers(collision: Collision) {
  const group = new THREE.Group();
  group.name = 'towers';
  const uNight: Night = { value: 0 };
  const all = [altair(uNight, collision), cinnamonLife(uNight, collision), oneGalleFace(uNight, collision)].filter((t): t is Tower => !!t);
  for (const t of all) group.add(t.group);
  const signs = all.flatMap((t) => t.signs).map((s) => s.material as THREE.MeshStandardMaterial);
  return {
    group,
    update(night: number) {
      uNight.value = night;
      for (const m of signs) m.emissiveIntensity = 0.25 + night * 0.65;
    },
  };
}
