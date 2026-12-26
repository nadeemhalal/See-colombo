import * as THREE from 'three';
import { BUILDING_STYLES, ROAD_TYPES, type CityData, type Flat } from '../types';
import type { Collision } from './collision';
import { frame, type Frame } from './towerKit';
import { Interior, Kit, addIndoorLight, indoor, finishFittings, hex, PALETTE, type Lift, type RGB, type Stop } from './interiorKit';
import { DETAIL_LEVELS, personGeometry, personMaterial } from '../people/models';
import { dress, looks, soloLook } from '../people/looks';

// The places you can walk into: One Galle Face, Altair, the Lotus Tower, ITC Ratnadipa and the big hotels.
// Lobbies, shops and lounges are imagined; only the buildings around them follow the map.

const F0 = 0.16; // ground floor, just clear of the paving outside

const UP = new THREE.Vector3(0, 1, 0);

type Rect = [number, number, number, number]; // u0, u1, d0, d1
type Kind = 'lobby' | 'dining' | 'lounge' | 'suite' | 'gallery' | 'bare';
interface Style { stone: RGB; wall: RGB; accent: RGB; wood: RGB; seat: RGB }
interface Level { name: string; y: number; h: number; r: Rect; kind: Kind; glass?: string; door?: number; doorH?: number; holes?: number[][]; keep?: Rect[]; open?: boolean; gap?: [number, number, number] }

const STYLE: Record<string, Style> = {
  gold: { stone: hex(0xd8cbb4), wall: hex(0xe9dfcc), accent: hex(0x9c6a2c), wood: hex(0x7a5233), seat: hex(0x8a3b32) },
  sea: { stone: hex(0xd5d8d6), wall: hex(0xe8ebe9), accent: hex(0x2f6f7a), wood: hex(0x9a7a55), seat: hex(0x2f5f72) },
  dark: { stone: hex(0xb9b2a6), wall: hex(0xcfc6b8), accent: hex(0x5a3b28), wood: hex(0x5b4030), seat: hex(0x4b5a4a) },
  colonial: { stone: hex(0xcbb99a), wall: hex(0xf3ecdc), accent: hex(0x6b4a2c), wood: hex(0x5a3a22), seat: hex(0xb58a4a) },
  lotus: { stone: hex(0xcfd0d6), wall: hex(0xe7e4ea), accent: hex(0x7a2f62), wood: hex(0x8a6a7a), seat: hex(0x6d3a66) },
};

const overlaps = (r: Rect, u: number, d: number, m: number) => u > r[0] - m && u < r[1] + m && d > r[2] - m && d < r[3] + m;
/** footprint of a part placed at (u, d) and turned, in the kit's own axes */
const turned = (k: Kit, u: number, d: number, rot: number, r: Rect): Rect => {
  const t = new Kit(k.b, u, d, rot), [a, b] = t.map(r[0], r[2]), [c, e] = t.map(r[1], r[3]);
  return [Math.min(a, c), Math.max(a, c), Math.min(b, e), Math.max(b, e)];
};
const LIFT: Rect = [-1.45, 1.45, -1.35, 1.35];
const at = (r: Rect, u: number, d: number): Rect => [r[0] + u, r[1] + u, r[2] + d, r[3] + d];

/** an up and a down escalator side by side; returns the opening they need in the floor above */
function escalators(k: Kit, u: number, d: number, rot: number, y0: number, y1: number): Rect {
  const s = k.sub(u, d, rot);
  s.sub(-0.9, 0).escalator(y0, y1, true);
  const run = s.sub(0.9, 0).escalator(y0, y1, false);
  return turned(k, u, d, rot, [-1.75, 1.75, 0, run]);
}
/** railings round an opening, left open on the sides named (l, r = low and high u; f, b = low and high d) */
function railing(k: Kit, h: Rect, y: number, open: string) {
  const [a, b, c, d] = h;
  if (!open.includes('l')) k.rail(a, c, a, d, y);
  if (!open.includes('r')) k.rail(b, c, b, d, y);
  if (!open.includes('f')) k.rail(a, c, b, c, y);
  if (!open.includes('b')) k.rail(a, d, b, d, y);
}

/** one storey: floor, walls or windows, ceiling, lights and furniture */
function storey(k: Kit, L: Level, lifts: Rect[], st: Style) {
  const [u0, u1, d0, d1] = L.r, { y, h } = L, holes = [...lifts, ...(L.holes ?? [])], W = u1 - u0, D = d1 - d0;
  const keep: Rect[] = [...lifts.map((r): Rect => [r[0], r[1], r[2] - 2.6, r[3]]), ...(L.holes ?? []).map((r) => [r[0] - 1.6, r[1] + 1.6, r[2] - 1.6, r[3] + 1.6] as Rect), ...(L.keep ?? [])];
  if (L.door) keep.push([-L.door / 2 - 0.6, L.door / 2 + 0.6, d0, d0 + 5]);
  k.room(u0 - 0.3, u1 + 0.3, y - 0.6, y + h + 0.35, d0 - 0.3, d1 + 0.3);
  k.ceilingLights(u0 + 0.8, u1 - 0.8, d0 + 0.8, d1 - 0.8, y + h, y, 5, 0.5);
  k.floor(u0, u1, d0, d1, y, st.stone, { holes, tile: 1.2 });
  if (!L.open) k.floor(u0, u1, d0, d1, y + h + 0.4, st.wall, { holes: lifts, tile: 0 });
  // walls; glazed ones look straight out at the city
  const cu = (u0 + u1) / 2, cd = (d0 + d1) / 2;
  const side = (name: string, s: Kit, a: number, b: number) => {
    if (name === 'l' && L.gap) {
      // a wide opening on the low-u side
      const [ga, gb, gh] = L.gap;
      s.box(a, ga - cd, y, y + h, -0.02, 0.25, st.wall); s.box(gb - cd, b, y, y + h, -0.02, 0.25, st.wall); s.box(ga - cd, gb - cd, y + gh, y + h, -0.02, 0.25, st.wall);
      return;
    }
    if (!L.glass?.includes(name)) { s.box(a, b, y, y + h, -0.02, 0.25, st.wall); s.deco(a, b, y, y + 0.14, -0.05, -0.02, st.wood); return; }
    if (h > 5.2) s.box(a, b, y + 4.6, y + h, -0.02, 0.25, st.wall);
    s.window(a, b, y, y + Math.min(h, 4.6), 0);
  };
  if (L.door) {
    const w = L.door / 2, f = k.sub(0, d0, 2);
    side('f', f, -u1, -w - 0.12); side('f', f, w + 0.12, -u0);
    const top = L.doorH ?? 3.2;
    if (h > top) f.box(-w - 0.12, w + 0.12, y + top, y + h, -0.02, 0.25, st.wall);
  } else side('f', k.sub(cu, d0, 2), -W / 2, W / 2);
  side('b', k.sub(cu, d1, 0), -W / 2, W / 2);
  side('l', k.sub(u0, cd, 1), -D / 2, D / 2);
  side('r', k.sub(u1, cd, 3), -D / 2, D / 2);
  furnish(k, L, keep, st);
}

function furnish(k: Kit, L: Level, keep: Rect[], st: Style) {
  const [u0, u1, d0, d1] = L.r, { y, h } = L, cu = (u0 + u1) / 2, W = u1 - u0;
  const ok = (u: number, d: number, m: number) => u - m > u0 && u + m < u1 && d - m > d0 && d + m < d1 && !keep.some((r) => overlaps(r, u, d, m));
  const claim = (u: number, d: number, m: number) => { if (!ok(u, d, m)) return false; keep.push([u - m, u + m, d - m, d + m]); return true; };
  /** a sitting group: two sofas facing over a low table on a rug */
  const seats = (u: number, d: number) => {
    if (!claim(u, d, 1.9)) return;
    k.deco(u - 1.7, u + 1.7, y + 0.005, y + 0.02, d - 1.8, d + 1.8, st.accent.clone().lerp(PALETTE.WHITE, 0.25));
    k.sofa(u, y + 0.02, d + 1.25, 0, st.seat); k.sofa(u, y + 0.02, d - 1.25, 2, st.seat); k.lowTable(u, y + 0.02, d, st.wood);
  };
  const counter = (u: number, d: number, w: number, rot: number, back: boolean, title: string) => {
    const r = turned(k, u, d, rot, [-w / 2 - 0.3, w / 2 + 0.3, -2, 1.6]);
    if (keep.some((q) => r[0] < q[1] && r[1] > q[0] && r[2] < q[3] && r[3] > q[2]) || r[0] < u0 - 0.1 || r[1] > u1 + 0.1 || r[2] < d0 - 0.1 || r[3] > d1 + 0.1) return;
    keep.push(r);
    const s = k.sub(u, d, rot);
    s.box(-w / 2, w / 2, y, y + 1.05, -0.35, 0.35, st.wood); s.deco(-w / 2 - 0.06, w / 2 + 0.06, y + 1.05, y + 1.12, -0.42, 0.42, hex(0xf0ebe0));
    s.deco(-w / 2, w / 2, y + 0.08, y + 0.12, -0.38, -0.35, hex(0xffd9a0), 1.4);
    if (title) s.text(title, -w / 2, w / 2, y + 0.4, y + 0.8, -0.37, '#ffe9b8');
    if (back) for (let i = 0; i < Math.floor(w / 0.24); i++) if (i % 5) s.deco(-w / 2 + i * 0.24, -w / 2 + i * 0.24 + 0.08, y + 1.5 + (i % 3) * 0.36, y + 1.78 + (i % 3) * 0.36, 1.38, 1.46, hex([0x4f7a3a, 0x9a5a22, 0xb8c4c8, 0x7a2430][i % 4]));
    for (let i = 0; i < Math.max(1, Math.floor(w / 3.4)); i++) s.person(-w / 2 + 1.4 + i * 3.2, y, 0.85, 0, -1);
  };
  const plants = () => { for (const u of [u0 + 0.7, u1 - 0.7]) for (const d of [d0 + 0.8, d1 - 0.8]) if (claim(u, d, 0.3)) k.plant(u, y, d, 1.9); };

  if (L.kind === 'lobby') {
    counter(u1 - 2, (d0 + d1) / 2, Math.min(7, d1 - d0 - 4), 3, false, 'Reception');
    k.chandelier(0, y + h, d0 + 7.5, 1.5, 1.3);
    // big hotels put a pair of columns either side of the way in
    for (const d of [d0 + 5.4, d0 + 10.4]) for (const s of [-1, 1]) if (claim(s * 4.4, d, 0.5)) k.column(s * 4.4, y, y + h, d, st.wall.clone().multiplyScalar(0.92));
    for (const d of [d0 + 2.6, d0 + 7.9, d0 + 13]) for (const u of [cu - W * 0.33, cu + W * 0.22]) seats(u, d);
    for (const u of [-3.2, 3.2]) if (claim(u, d0 + 0.8, 0.35)) k.plant(u, y, d0 + 0.8, 2.1);
    plants();
    for (const [i, u] of [u0 + 3, u0 + 6.4, u1 - 6.4].entries()) if (!keep.some((r) => overlaps(r, u, d1 - 0.3, 1.2))) k.painting(u, y + 2.1, d1 - 0.02, 2.2, 1.4, i + 1);
    k.person(-2.6, y, d0 + 6.2, 0, -1); k.person(2.4, y, d0 + 9, 0.4, -1, [1.6, d0 + 13]);
  } else if (L.kind === 'dining') {
    counter(cu + W * 0.16, d1 - 1.7, Math.min(9, W * 0.4), 0, false, 'Buffet');
    let n = 0;
    for (let d = d0 + 2; d < d1 - 2; d += 3.1) for (let u = u0 + 2; u < u1 - 1.6; u += 3.1) if (claim(u, d, 1.15)) { k.dining(u, y, d, hex(0xf3eee2), st.seat); if (n++ % 6 === 2) k.person(u + 1.45, y, d, -1, 0); }
    plants();
  } else if (L.kind === 'lounge') {
    counter(u1 - 2, (d0 + d1) / 2, Math.min(8, d1 - d0 - 3), 3, true, 'Bar');
    for (let d = d0 + 2.4; d < d1 - 2; d += 4.6) for (let u = u0 + 2.3; u < u1 - 2; u += 4.6) seats(u, d);
    k.person(cu, y, d0 + 0.9, 0, -1); k.person(cu - 1.1, y, d0 + 1, 0.2, -1);
    plants();
  } else if (L.kind === 'suite') {
    // bed against the side wall, desk, wardrobe, armchairs by the window
    const s = k.sub(u0 + 0.1, (d0 + d1) / 2, 1);
    s.box(-1.1, 1.1, y, y + 0.55, -2.3, -0.1, hex(0xf4f1ea)); s.deco(-1.15, 1.15, y + 0.55, y + 0.6, -2.35, -1, st.seat); s.deco(-1.5, 1.5, y, y + 1.35, -0.12, 0, st.wood);
    for (const a of [-0.55, 0.55]) s.deco(a - 0.38, a + 0.38, y + 0.55, y + 0.7, -0.7, -0.25, PALETTE.WHITE);
    for (const a of [-1.55, 1.55]) { s.box(a - 0.25, a + 0.25, y, y + 0.5, -0.6, -0.12, st.wood); s.deco(a - 0.12, a + 0.12, y + 0.65, y + 0.95, -0.45, -0.22, hex(0xffe0ac), 1.5); }
    keep.push([u0, u0 + 3, (d0 + d1) / 2 - 2, (d0 + d1) / 2 + 2]);
    if (claim(u1 - 2.4, d0 + 2.4, 1.5)) { k.sofa(u1 - 2.4, y, d0 + 2.9, 0, st.seat); k.lowTable(u1 - 2.4, y, d0 + 1.6, st.wood, 0.4); }
    k.box(u1 - 0.7, u1 - 0.1, y, y + 0.75, d1 - 4.6, d1 - 3, st.wood); k.deco(u1 - 0.14, u1 - 0.06, y + 1, y + 1.9, d1 - 4.6, d1 - 3, PALETTE.BLACK);
    plants();
  } else if (L.kind === 'gallery') {
    for (let d = d0 + 3; d < d1 - 2; d += 4.2) for (let u = u0 + 3; u < u1 - 2; u += 4.6) if (claim(u, d, 1.3)) {
      const s = k.sub(u, d, 0);
      s.box(-1.2, 1.2, y, y + 2.5, -0.08, 0.08, st.wall); s.painting(0, y + 1.55, -0.08, 1.7, 1.2, Math.round(u * 3 + d)); s.sub(0, 0, 2).painting(0, y + 1.55, -0.08, 1.7, 1.2, Math.round(u + d * 5) + 40);
    }
    k.person(cu + 2.4, y, d0 + 1.8, 0, 1); k.person(cu - 2.6, y, d0 + 1.6, 0, 1);
    plants();
  }
}

/** made-up shop names */
const SHOPS = ['Ceylon Thread', 'Cinnamon & Co', 'Kopi Kade', 'Batik House', 'Leaf & Lotus Tea', 'Isle Roasters', 'Monsoon Wear', 'Page & Palm Books', 'Juice Junction', 'Indigo Loom', 'Spice Route', 'Harbour Bakery',
  'Little Lanka Toys', 'Gem & Tide', 'Hopper Hut', 'Coast Outfitters', 'Paper Boat', 'Mango Tree Cafe', 'Saree Street', 'Tuk Tuk Gifts', 'Island Scoops', 'Sole Mates', 'Pixel Bay', 'Noodle Bar'];

export interface Plan { name: string; f: Frame; roof?: number; draw(k: Kit): void; signs?: string }

/** the mall: four floors of shops round an atrium, with escalators crossing it */
function mall(k: Kit, roof: number) {
  const st = STYLE.gold, Y = [F0, 6.4, 12.64, 18.88], H = 5.84, RUN = (Y[1] - Y[0]) * 1.732;
  const R: Rect = [-26, 26, 0.35, 44], V0 = 17, V1 = V0 + RUN, well: Rect = [-11, 11, V0, V1], L: [number, number] = [0, V1 + 4.6], lift = at(LIFT, ...L);
  k.entrance('ONE GALLE FACE', 7, 4.2, 1.2, F0);
  k.b.light(k.map(0, 0)[0], 23.5, k.map(0, (V0 + V1) / 2)[1], 2.2, 0, 26);
  let shop = 0;
  Y.forEach((y, i) => {
    k.room(R[0] - 0.3, R[1] + 0.3, y - 0.6, y + H + 0.35, R[2] - 0.3, R[3] + 0.3);
    const holes: number[][] = [lift, ...(i ? [well] : [])];
    k.ceilingLights(-25, -11.5, 1, 43, y + (i === 3 ? 5.4 : H), y, 6, 0.55); k.ceilingLights(11.5, 25, 1, 43, y + (i === 3 ? 5.4 : H), y, 6, 0.55);
    k.ceilingLights(-11, 11, 1, V0 - 0.5, y + (i === 3 ? 5.4 : H), y, 5.4, 0.55); k.ceilingLights(-11, 11, V1 + 0.5, 36, y + (i === 3 ? 5.4 : H), y, 5.4, 0.55);
    k.floor(R[0], R[1], R[2], R[3], y, st.stone, { holes, tile: 1.2 });
    // outer walls: glass to the street in front
    const f = k.sub(0, R[2], 2);
    if (i === 0) { f.window(-26, -3.7, y, y + 4.4, 0, 3); f.window(3.7, 26, y, y + 4.4, 0, 3); f.box(-26, 26, y + 4.4, y + H, -0.02, 0.25, st.wall); } else f.window(-26, 26, y, y + H - 0.4, 0, 3);
    k.sub(0, R[3], 0).box(-26, 26, y, y + H, -0.02, 0.25, st.wall); k.sub(R[0], 22, 1).box(-22, 22, y, y + H, -0.02, 0.25, st.wall); k.sub(R[1], 22, 3).box(-22, 22, y, y + H, -0.02, 0.25, st.wall);
    const acc = () => hex([0x7a3b2e, 0x2f5a66, 0x6b5a2a, 0x4a3a66, 0x2f6a4a, 0x8a4a5a][shop % 6]);
    const put = (u: number, d: number, rot: number, w: number, deep: number) => { k.sub(u, d, rot).shop(w, deep, y, 4.2, SHOPS[shop % SHOPS.length], shop, acc()); shop++; };
    for (let j = 0; j < 4; j++) { put(16.5, 10 + j * 8.2, 3, 8, 9); put(-16.5, 10 + j * 8.2, 1, 8, 9); }
    for (const u of [-10.5, 0, 10.5]) put(u, 36.4, 0, 9, 7.2);
    // bulkhead over the shopfronts
    for (const [u, r] of [[16.5, 3], [-16.5, 1]]) k.sub(u, 22.3, r).box(-16.4, 16.4, y + 4.2, y + H, 0, 0.3, st.wall, { sub: 4 });
    k.box(-15.2, 15.2, y + 4.2, y + H, 36.4, 36.7, st.wall, { sub: 4 });
    if (i) {
      // which edges of the well an escalator meets on this floor
      const gapsF = i === 2 ? [-5, 5] : [], gapsB = i === 1 ? [-5, 5] : i === 3 ? [-5] : [];
      const edge = (d: number, gaps: number[]) => { let u = -11; for (const g of gaps) { k.rail(u, d, g - 1.8, d, y); u = g + 1.8; } k.rail(u, d, 11, d, y); };
      edge(V0, gapsF); edge(V1, gapsB); k.rail(-11, V0, -11, V1, y); k.rail(11, V0, 11, V1, y);
    }
    if (i === 3) for (let d = 3; d < 15; d += 3.2) for (let u = -9.6; u < 10; u += 3.2) if (Math.abs(u) > 1.5) k.dining(u, y, d, hex(0xe9e2d4), hex([0xc8623a, 0x2f7a6a, 0xd9a441][Math.abs(Math.round(u + d)) % 3]));
    if (i === 0) {
      for (const u of [-8, 8]) { k.box(u - 1.4, u + 1.4, y, y + 0.5, 8.6, 11.4, st.wood); k.plant(u, y + 0.1, 10, 3.2); k.sofa(u, y, 7.8, 2, st.seat); }
      k.sub(0, 13.5, 0).box(-0.9, 0.9, y, y + 1.7, -0.1, 0.1, PALETTE.DARK); k.sub(0, 13.5, 0).text('WELCOME', -0.8, 0.8, y + 1.2, y + 1.55, -0.12, '#ffe9b8');
      ['1  Fashion', '2  Books and gifts', '3  Food court'].forEach((t, n) => k.sub(0, 13.5, 0).text(t, -0.8, 0.8, y + 0.85 - n * 0.27, y + 1.07 - n * 0.27, -0.12));
    }
    for (const [u, d, a, b] of [[13.6, 14, 13.8, 34], [-13.4, 30, -13.7, 8], [4, 33.6 - (i % 2) * 2, 12.5, 32], [-3, 4.6 + i, 8, 5]]) if (i !== 3 || d > 18) k.person(u, y, d, 0, 1, [a, b]);
    k.person(9.5, y, V0 - 0.7, 0, 1); k.person(8.6, y, V0 - 0.7, 0.2, 1);
  });
  k.floor(R[0], R[1], R[2], R[3], Y[3] + 5.8, st.wall, { holes: [lift], tile: 0 });
  k.deco(-10, 10, Y[3] + 5.32, Y[3] + 5.38, V0 + 0.5, V1 - 0.5, hex(0xdff0ff), 1.5); // skylight
  escalators(k, -5, V0, 0, Y[0], Y[1]); escalators(k, 5, V1, 2, Y[1], Y[2]); escalators(k, -5, V0, 0, Y[2], Y[3]);
  k.sub(...L).lift([{ y: Y[0], name: 'Ground floor' }, { y: Y[1], name: 'Level 1 · Fashion' }, { y: Y[2], name: 'Level 2 · Books and gifts' }, { y: Y[3], name: 'Level 3 · Food court' }, { y: roof, name: 'Roof · Helipad' }], { glass: true, heights: [H, H, H, 5.4, 3.2] });
  k.sub(...L).roofHut(roof);
}

interface Tower { sign: string; style: keyof typeof STYLE; lobby: Rect; lobbyH?: number; dep?: number; into?: number; canopy?: boolean; back?: number; doorH?: number; doorW?: number; lift: [number, number]; up?: Level[]; roof?: number; mezzanine?: boolean }
/** a hotel or tower: lobby, escalators to a restaurant, a lift to the floors above and the roof */
function tower(k: Kit, t: Tower) {
  const st = STYLE[t.style], h = t.lobbyH ?? 4.6, y1 = F0 + h + 0.4, w = t.doorW ?? 5, [u0, , d0, d1] = t.lobby;
  const lift = at(LIFT, ...t.lift), stops: Stop[] = [{ y: F0, name: 'Lobby' }], heights = [h];
  k.entrance(t.sign, w, t.doorH ?? 3.2, t.dep ?? 1.2, F0, { canopy: t.canopy, back: t.back, into: t.into ?? d0 });
  let hole: Rect | null = null;
  if (t.mezzanine) {
    // along the wall on the left of the way in
    const run = (y1 - F0) * 1.732;
    hole = escalators(k, u0 + 2.6, d0 + 3, 0, F0, y1);
    if (d0 + 3 + run > d1 - 2) throw new Error(`${t.sign}: no room for the escalators`);
  }
  storey(k, { name: 'Lobby', y: F0, h, r: t.lobby, kind: 'lobby', glass: 'f', door: w, doorH: t.doorH ?? 3.2, keep: hole ? [[hole[0] - 0.3, hole[1] + 0.3, hole[2] - 2.4, hole[3]]] : [], open: !!hole }, [lift], st);
  if (hole) {
    storey(k, { name: 'Restaurant', y: y1, h: 3.8, r: t.lobby, kind: 'dining', glass: 'f', holes: [hole] }, [lift], st);
    railing(k, hole, y1, 'b');
    stops.push({ y: y1, name: 'Restaurant' }); heights.push(3.8);
  }
  for (const l of t.up ?? []) { storey(k, l, [lift], st); stops.push({ y: l.y, name: l.name }); heights.push(l.h); }
  if (t.roof) { stops.push({ y: t.roof, name: 'Roof' }); heights.push(3.2); const hut = k.sub(...t.lift); hut.roofHut(t.roof); if ((t.up ?? []).some((l) => t.lift[1] - l.r[2] < 9)) hut.rail(-3.9, -4.6, 3.9, -4.6, t.roof); }
  k.sub(...t.lift).lift(stops, { heights, wall: st.accent.clone().lerp(PALETTE.WHITE, 0.35) });
}

/** the Lotus Tower: a round hall in the podium, and two round floors up in the bud */
function lotus(k: Kit) {
  const st = STYLE.lotus, C = 34.4, stops: Stop[] = [], heights: number[] = [], lift = at(LIFT, 0, C - 6);
  const disc = (name: string, y: number, h: number, r: number, kind: Kind, door = 0) => {
    // strips of floor cut to the circle
    const N = Math.round(r * 1.2), step = (2 * r) / N;
    for (let y_ = 0; y_ < 2; y_++) for (let i = 0; i < N; i++) {
      const a = -r + i * step, half = Math.sqrt(Math.max(0, r * r - (a + step / 2) ** 2));
      if (half > 0.6) k.floor(a, a + step, C - half, C + half, y_ ? y + h + 0.4 : y, y_ ? st.wall : st.stone, { holes: [lift], tile: y_ ? 0 : 1.2 });
    }
    k.room(-r, r, y - 0.6, y + h + 0.35, C - r, C + r);
    k.b.space.round.push({ u: k.map(0, C)[0], d: k.map(0, C)[1], r: r - 0.3, y0: y - 0.6, y1: y + h + 0.5 });
    for (const q of [0.35, 0.75]) for (let i = 0; i < (q < 0.5 ? 6 : 14); i++) { const a = (i / (q < 0.5 ? 6 : 14)) * Math.PI * 2, u = Math.sin(a) * r * q, d = C + Math.cos(a) * r * q; k.ceilingLights(u - 0.5, u + 0.5, d - 0.5, d + 0.5, y + h, y, 9, 0.6); }
    // glass all the way round, with posts and a rail to lean on
    const P = 40, p = (i: number, q: number): [number, number] => [Math.sin(((i + 0.5) / P) * Math.PI * 2) * q, C - Math.cos(((i + 0.5) / P) * Math.PI * 2) * q];
    for (let i = 0; i < P; i++) {
      const [a, b] = p(i, r - 0.15), [c, e] = p(i + 1, r - 0.15);
      if (door && b < C && Math.abs((a + c) / 2) < door / 2 + 0.6) continue;
      k.pane(a, c, y, y + h, b, e); k.deco(a - 0.07, a + 0.07, y, y + h, b - 0.07, b + 0.07, PALETTE.DARK);
    }
    const keep: Rect[] = [[lift[0] - 0.5, lift[1] + 0.5, lift[2] - 3, lift[3] + 0.4], [-3.2, 3.2, C - r, C - 9]];
    const q = r * 0.7; // furniture in the square that fits the circle
    furnish(k, { name, y, h, r: [-q, q, C - q, C + q], kind }, keep, st);
    stops.push({ y, name }); heights.push(h);
  };
  k.entrance('LOTUS TOWER', 6, 3.9, 1.6, F0, { canopy: false, into: 1.4, apron: 2.6, frame: hex(0xdedbd6) });
  k.text('LOTUS TOWER', -4, 4, 5.14, 6.2, -7.9, '#ffe3f4', '#4a2147');
  disc('Ground hall', F0, 5.8, 33.6, 'gallery', 6);
  k.chandelier(0, F0 + 5.8, C - 22, 2.2, 1.4);
  disc('Sky restaurant', 226, 4.4, 15.6, 'dining');
  disc('Observation deck', 236, 5, 17.2, 'bare');
  for (let i = 0; i < 10; i++) { const a = ((i + 0.5) / 10) * Math.PI * 2, u = Math.sin(a) * 15.4, d = C + Math.cos(a) * 15.4; k.box(u - 0.1, u + 0.1, 236, 237.15, d - 0.1, d + 0.1, PALETTE.METAL, { sub: 6 }); k.deco(u - 0.16, u + 0.16, 237.15, 237.42, d - 0.16, d + 0.16, PALETTE.DARK); }
  for (const s of [-1, 1]) { k.sofa(s * 6, 236, C - 1.5, s < 0 ? 1 : 3, st.seat, 3); k.plant(s * 6, 236, C + 2.4, 2); k.person(s * 4 + 1, 236, C - 14.4, 0, -1); k.person(s * 13.6, 236, C + 5, s, 0); }
  k.sub(0, C - 6).lift(stops, { heights, wall: hex(0x8a5a7c) });
}

/** ITC Ratnadipa: lobby in the hotel tower, and the bridge in the sky to the residences */
function itc(k: Kit) {
  // the plan is square with the bridge, which runs towards low u along d = 31.8 from u = -18 to -73
  const st = STYLE.gold, LU = -2, LD = 31.8, lift = at(LIFT, LU, LD), Y = 95.35, ROOF = 135.6, A = LD - 4.1, B = LD + 4.1;
  k.entrance('ITC RATNADIPA', 5, 3.6, 1.4, F0, { into: 8 });
  storey(k, { name: 'Lobby', y: F0, h: 7, r: [-8.5, 6, 8, LD + 1.4], kind: 'lobby', glass: 'f', door: 5, doorH: 3.6 }, [lift], st);
  storey(k, { name: 'Sky lounge', y: Y, h: 3.8, r: [-17, 5, LD - 7, LD + 6.6], kind: 'lounge', glass: 'fb', gap: [A, B, 2.1], keep: [[-17, -3, A, B]] }, [lift], st);
  // through the tower's outer wall, then the glass tube
  k.room(-22.4, -16.9, Y - 0.6, Y + 2.2, A, B); k.room(-71, -22.2, Y - 0.6, Y + 5, A - 0.6, B + 0.6);
  k.ceilingLights(-70, -23, LD - 0.6, LD + 0.6, Y + 4.7, Y, 5, 0.8, hex(0xffe6bd));
  k.floor(-71, -17, A, B, Y, hex(0xc9b28e), { tile: 0.6, thick: 0.2 });
  k.box(-22.3, -17, Y + 2.02, Y + 2.8, A, B, st.wall); for (const d of [A, B - 0.12]) k.box(-22.3, -17, Y, Y + 2.1, d, d + 0.12, st.wall);
  k.sub(-22.35, LD, 3).mask(-5.6, 5.6, Y - 0.05, Y + 5.4, 0, 0.6);
  for (const [d, r] of [[A, 2], [B, 0]] as const) {
    const s = k.sub(-46.6, d, r);
    s.pane(-24.3, 24.3, Y, Y + 3.6, 0, 0); s.col(-24.3, 24.3, Y - 0.2, Y + 5, -0.05, 0.4); s.deco(-24.3, 24.3, Y + 1, Y + 1.07, -0.2, -0.12, PALETTE.METAL);
    for (let u = -24; u <= 24; u += 4) s.deco(u - 0.06, u + 0.06, Y, Y + 4.4, -0.02, 0.1, PALETTE.DARK);
  }
  k.deco(-71, -22.4, Y + 4.8, Y + 4.9, LD - 0.9, LD + 0.9, st.wood);
  k.box(-71.2, -71, Y, Y + 5, A - 1, B + 1, st.wall); k.sub(-70.98, LD, 1).painting(0, Y + 1.8, 0, 3.4, 1.8, 5);
  for (const u of [-34, -46, -58]) { k.sofa(u, Y, B - 0.7, 0, st.seat); k.plant(u + 2.2, Y, B - 0.5, 1.6); }
  k.person(-40, Y, A + 0.7, 0, -1); k.person(-41, Y, A + 0.7, 0, -1); k.person(-28, Y, LD - 1, -1, 0, [-66, LD - 1]);
  k.sub(LU, LD).lift([{ y: F0, name: 'Lobby' }, { y: Y, name: 'Sky bridge' }, { y: ROOF, name: 'Roof · Helipad' }], { heights: [7, 3.8, 3.2], wall: hex(0xb08a55) });
  k.sub(LU, LD).roofHut(ROOF);
}

// ---------- finding the front door ----------

const insideRing = (x: number, z: number, p: Flat) => {
  let r = false;
  for (let i = 0, n = p.length / 2, j = n - 1; i < n; j = i++) {
    const a = p[i * 2], b = p[i * 2 + 1], c = p[j * 2], e = p[j * 2 + 1];
    if (b > z !== e > z && x < ((c - a) * (z - b)) / (e - b) + a) r = !r;
  }
  return r;
};

/** the best wall of an outline for a front door: near a street, clear outside, and with room for the lobby inside */
function frontDoor(p: Flat, w: number, deep: number, roads: Flat[], collision: Collision, want?: [number, number]): Frame | null {
  let best: Frame | null = null, score = Infinity, area = 0;
  const n = p.length / 2;
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; area += p[i * 2] * p[j * 2 + 1] - p[j * 2] * p[i * 2 + 1]; }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, ax = p[i * 2], az = p[i * 2 + 1], ex = p[j * 2] - ax, ez = p[j * 2 + 1] - az, L = Math.hypot(ex, ez);
    if (L < 9) continue;
    const s = Math.sign(area), dx = (-ez / L) * s, dz = (ex / L) * s; // inwards
    for (let t = 4; t <= L - 4; t += 2) {
      const ox = ax + (ex * t) / L, oz = az + (ez * t) / L, f = frame(ox, oz, dz, -dx, dx, dz);
      const X = (u: number, d: number) => ox + f.ux * u + dx * d, Z = (u: number, d: number) => oz + f.uz * u + dz * d;
      let ok = true;
      for (let u = -w / 2 - 0.5; ok && u <= w / 2 + 0.6; u += w / 8) for (let d = 0.8; d <= deep + 0.5; d += deep / 6) if (!insideRing(X(u, d), Z(u, d), p)) { ok = false; break; }
      for (let d = 1.5; ok && d <= 9; d += 1.5) for (const u of [-3, 0, 3]) if (collision.pointBlocked(X(u, -d), 0.5, Z(u, -d))) { ok = false; break; }
      if (!ok) continue;
      let q = 1e9;
      const x = X(0, -5), z = Z(0, -5);
      for (const r of roads) for (let k = 0; k + 3 < r.length; k += 2) {
        const vx = r[k + 2] - r[k], vz = r[k + 3] - r[k + 1], m = Math.max(0, Math.min(1, ((x - r[k]) * vx + (z - r[k + 1]) * vz) / (vx * vx + vz * vz || 1)));
        q = Math.min(q, Math.hypot(x - r[k] - vx * m, z - r[k + 1] - vz * m));
      }
      if (want) q = Math.hypot(x - want[0], z - want[1]);
      q += Math.abs(t - L / 2) * 0.15;
      if (q < score) { score = q; best = f; }
    }
  }
  return best;
}

/** Call before the buildings are built: hotels get hotel fronts, without shops or a verandah across the door. */
export function prepareHotels(city: CityData) {
  const S = (n: string) => BUILDING_STYLES.indexOf(n as (typeof BUILDING_STYLES)[number]);
  const set = (n: string, s: string) => { const b = city.buildings.find((q) => q.n === n); if (b) { b.s = S(s); b.hotel = true; } };
  set('Hilton Colombo', 'glass'); set('Cinnamon Grand Colombo', 'plain'); set('Grand Oriental Hotel', 'colonial');
  const gf = city.landmarks.find((l) => l.id === 'gallefacehotel');
  if (gf) for (const b of city.buildings) if (!b.n && b.h > 7 && Math.hypot(b.p[0] - gf.x, b.p[1] - gf.z) < 75) { b.s = S('colonial'); b.hotel = true; }
}

export interface Doorway { name: string; x: number; z: number; facing: number }

export class Interiors {
  group = new THREE.Group();
  readonly doorways: Doorway[] = [];
  private list: { b: Interior; near: boolean }[] = [];
  private crowd: {
    bodies: { mesh: THREE.InstancedMesh; at: Record<'anim' | 'opt' | 'ca' | 'cb' | 'acc', THREE.InstancedBufferAttribute> }[];
    who: { p: Interior['people'][number]; b: Interior; ph: number; k: number }[];
    spots: THREE.InstancedMesh; look: Record<'opt' | 'ca' | 'cb' | 'acc', Float32Array>;
  } | null = null;
  private m4 = new THREE.Matrix4();
  private quat = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private warm = 3;
  private t = 0;
  /** the lift the player is standing in, and the one whose closed doors they are standing at */
  inLift: Lift | null = null;
  atLift: { lift: Lift; stop: number } | null = null;
  inside: string | null = null;
  /** the camera's exposure, set by the game every frame */
  exposure = 1;
  private roofY = 1e4;
  onArrive = () => {};

  constructor(city: CityData, collision: Collision) {
    this.group.name = 'interiors';
    const plans = this.plans(city, collision);
    for (const p of plans) {
      const first = new Interior(p.name, p.f);
      p.draw(first.kit());
      const b = new Interior(p.name, p.f);
      b.lights = first.lights; b.known = true;
      p.draw(b.kit());
      finishFittings(b);
      b.build();
      collision.spaces.push(b.space);
      this.group.add(b.group);
      this.list.push({ b, near: true });
      this.doorways.push({ name: p.name, x: p.f.ox - p.f.dx * 6, z: p.f.oz - p.f.dz * 6, facing: Math.atan2(p.f.dx, p.f.dz) });
    }
    this.people();
  }

  private plans(city: CityData, collision: Collision): Plan[] {
    const out: Plan[] = [], find = (n: string) => city.buildings.find((b) => b.n === n && b.p.length);
    const street = city.roads.filter((r) => !['footway', 'path', 'steps', 'pedestrian'].includes(ROAD_TYPES[r.t]));
    const roadsBy = (x: number, z: number) => street.filter((r) => r.p.some((v, i) => i % 2 === 0 && Math.abs(v - x) < 160 && Math.abs(r.p[i + 1] - z) < 160)).map((r) => r.p);
    const add = (name: string, f: Frame, draw: (k: Kit) => void) => out.push({ name, f, draw });
    /** frame at a point, looking in along (dx, dz) */
    const face = (x: number, z: number, dx: number, dz: number) => { const l = Math.hypot(dx, dz); return frame(x, z, dz / l, -dx / l, dx / l, dz / l); };

    if (find('One Galle Face')) {
      // the long front towards Galle Face Green
      add('One Galle Face', face(177.4, 796, 0.951, -0.31), (k) => mall(k, 28));
      if (find('Shangri-La Hotel Colombo')) add('Shangri-La Hotel', face(142.2, 696, 0.9622, -0.2722), (k) => {
        // the tower stands 18 m behind the front; the lift comes up just inside it
        const FRONT = 19.4;
        tower(k, { sign: 'SHANGRI-LA', style: 'gold', lobby: [-13, 13, 0.35, 27], lift: [6, 25.6], mezzanine: true, lobbyH: 5.2, roof: 134,
          up: [{ name: 'Suite', y: 74, h: 3.2, r: [-4, 9, FRONT, 27], kind: 'suite', glass: 'f' }, { name: 'Sky bar', y: 117, h: 3.8, r: [-15, 12, FRONT, FRONT + 15], kind: 'lounge', glass: 'f' }] });
      });
    }
    if (find('Altair Building')) {
      // under the straight tower, from the road on its north side; the plan follows the tower's own axes
      const u = (a: number, d: number) => [1267.6 + 0.9305 * a + 0.3664 * d, 1789.7 - 0.3664 * a + 0.9305 * d];
      const [x, z] = u(84, -54.2);
      add('Altair', face(x, z, 0.3664, 0.9305), (k) => tower(k, { sign: 'ALTAIR', style: 'sea', lobby: [-13, 13, 3.3, 24], back: 0.8, dep: 1.7, lift: [-8, 22.6], mezzanine: true, lobbyH: 5.2, roof: 236,
        up: [{ name: 'Apartment 30', y: 122, h: 3.1, r: [-12, 3, 8.7, 24], kind: 'suite', glass: 'f' }, { name: 'Sky club', y: 228, h: 4, r: [-15.4, 15.4, 8.7, 33.7], kind: 'lounge', glass: 'flrb' }] }));
    }
    const cl = find('Cinnamon Life at City of Dreams');
    if (cl) {
      // u of the model runs south along the eastern edge: 86 m down, facing west
      const X = 592.8 + 0.2247 * 86, Z = 963.8 + 0.9744 * 86;
      add('Cinnamon Life', face(X, Z, -0.9744, 0.2247), (k) => tower(k, { sign: 'CINNAMON LIFE', style: 'sea', lobby: [-16, 16, 0.35, 30], lift: [-6, 28.4], mezzanine: true, lobbyH: 5.6, roof: 140,
        up: [{ name: 'Suite', y: 66, h: 3.2, r: [-12, 4, 18.6, 30], kind: 'suite', glass: 'f' }, { name: 'Sky lounge', y: 112, h: 4, r: [-20, 10, 18.5, 47.4], kind: 'lounge', glass: 'fb' }] }));
    }
    if (city.buildings.some((b) => b.model && /^sapphire residenc/i.test(b.n ?? ''))) {
      add('ITC Ratnadipa', face(257.3, 1033, 0.9662, -0.2577), itc);
    }
    const lt = city.landmarks.find((l) => l.id === 'lotus');
    if (lt) {
      const a = Math.atan2(-73, -145);
      add('Lotus Tower', face(lt.x + Math.cos(a) * 34.4, lt.z + Math.sin(a) * 34.4, -Math.cos(a), -Math.sin(a)), lotus);
    }

    // the other big hotels: their outlines come from the map, so the way in is worked out
    const hotels: [string, string, keyof typeof STYLE, boolean][] = [
      ['Hilton Colombo', 'HILTON COLOMBO', 'sea', true], ['Taj Samudra Hotel', 'TAJ SAMUDRA', 'gold', true], ['Cinnamon Grand Colombo', 'CINNAMON GRAND', 'dark', true],
      ['Cinnamon Lakeside Colombo', 'CINNAMON LAKESIDE', 'sea', true], ['Galadari Hotel', 'GALADARI HOTEL', 'gold', true], ['Mövenpick Hotel Colombo', 'MÖVENPICK', 'dark', true], ['Grand Oriental Hotel', 'GRAND ORIENTAL HOTEL', 'colonial', false],
    ];
    const plan = (name: string, sign: string, style: keyof typeof STYLE, p: Flat, h: number, roofed: boolean, want?: [number, number]) => {
      for (const [w, deep] of [[24, 20], [20, 17], [16, 17], [15, 15.5]]) {
        const f = frontDoor(p, w, deep, roadsBy(p[0], p[1]), collision, want);
        if (!f) continue;
        const r: Rect = [-w / 2, w / 2, 0.35, deep], up: Level[] = [];
        if (h > 32) up.push({ name: 'Suite', y: Math.round(h * 0.5), h: 3.2, r: [-w / 2, w / 2 - 3, 0.35, deep], kind: 'suite', glass: 'f' });
        if (h > 24) up.push({ name: 'Sky lounge', y: h - 5.6, h: 4, r, kind: 'lounge', glass: 'f' });
        add(name, f, (k) => tower(k, { sign, style, lobby: r, lift: [w / 2 - 6, deep - 1.4], mezzanine: h > 10.4, lobbyH: 4.6, dep: 1.4, up, roof: roofed ? h : undefined }));
        return true;
      }
      console.warn(`${name}: no wall wide enough for a front door`);
      return false;
    };
    for (const [n, sign, style, roofed] of hotels) { const b = find(n); if (b) plan(n.replace(/ Hotel$| Colombo$/, ''), sign, style, b.p, b.h, roofed); }
    // the Galle Face Hotel is mapped without its name on the outlines: take its long wing by the green
    const gf = city.landmarks.find((l) => l.id === 'gallefacehotel');
    if (gf) {
      const near = city.buildings.filter((b) => !b.n && b.p.length > 16 && b.h > 7 && Math.hypot(b.p[0] - gf.x, b.p[1] - gf.z) < 75).sort((a, b) => Math.hypot(a.p[0] - gf.x, a.p[1] - gf.z) - Math.hypot(b.p[0] - gf.x, b.p[1] - gf.z));
      for (const b of near) if (plan('Galle Face Hotel', 'GALLE FACE HOTEL', 'colonial', b.p, b.h, false)) break;
    }
    return out;
  }

  /** everyone indoors: guests, staff and shoppers, drawn as one mesh */
  private people() {
    const all = this.list.flatMap(({ b }) => b.people.map((p) => ({ p, b })));
    if (!all.length) return;
    let s = 7;
    const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const KINDS = [() => looks.officeMan(rand), () => looks.officeWoman(rand), () => looks.sareeLady(rand), () => looks.casualMan(rand), () => looks.dressLady(rand), () => looks.tourist(rand, rand() < 0.5), () => soloLook(rand)];
    const pal = new Float32Array(256 * 4), idx = new Map<number, number>(), c = new THREE.Color();
    const ci = (h: number) => { let i = idx.get(h); if (i === undefined) { i = idx.size % 256; idx.set(h, i); c.setHex(h); pal.set([c.r, c.g, c.b, 1], i * 4); } return i; };
    const worn = { lower: new Set<number>(), top: new Set<number>(), hair: new Set<number>(), head: new Set<number>(), acc: 0 };
    const N = all.length, opt = new Float32Array(N * 4), ca = new Float32Array(N * 4), cb = new Float32Array(N * 4), acc = new Float32Array(N);
    // a dozen outfits are enough for a crowd that is never all in one place
    const closet = Array.from({ length: 21 }, (_, i) => { const l = KINDS[i % KINDS.length](); dress(rand, l, false); l.acc &= ~16; return l; });
    const who = all.map(({ p, b }, i) => {
      const l = closet[(i * 5 + 3) % closet.length];
      opt.set([l.lower, l.top, l.hair, l.head], i * 4); ca.set([ci(l.skin), ci(l.topC), ci(l.lowerC), ci(l.hairC)], i * 4); cb.set([ci(l.accent), ci(l.shoe), l.fem, l.stoop], i * 4); acc[i] = l.acc;
      worn.lower.add(l.lower); worn.top.add(l.top); worn.hair.add(l.hair); worn.head.add(l.head); worn.acc |= l.acc;
      return { p, b, ph: i * 1.7, k: l.height / 1.73 };
    });
    const palTex = new THREE.DataTexture(pal, 256, 1, THREE.RGBAFormat, THREE.FloatType);
    palTex.needsUpdate = true;
    const mat = addIndoorLight(personMaterial(palTex), indoor.always);
    // two bodies, a good one for whoever is close and a light one for the rest; only people who can be seen are in them
    const bodies = [1, 2].map((level) => {
      const geo = personGeometry(false, Math.min(level, DETAIL_LEVELS - 1), worn), dyn = (size: number) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(N * size), size); a.setUsage(THREE.DynamicDrawUsage); return a; };
      const at = { anim: dyn(4), opt: dyn(4), ca: dyn(4), cb: dyn(4), acc: dyn(1) };
      geo.setAttribute('aAnim', at.anim); geo.setAttribute('aOpt', at.opt); geo.setAttribute('aColA', at.ca); geo.setAttribute('aColB', at.cb); geo.setAttribute('aAcc', at.acc);
      const mesh = new THREE.InstancedMesh(geo, mat, N);
      mesh.frustumCulled = false; mesh.renderOrder = -20;
      this.group.add(mesh);
      return { mesh, at };
    });
    // a soft dark spot under everyone's feet; the last one is the player's
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const g2 = cv.getContext('2d')!, gr = g2.createRadialGradient(32, 32, 2, 32, 32, 32);
    gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(0.5, 'rgba(0,0,0,0.28)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g2.fillStyle = gr; g2.fillRect(0, 0, 64, 64);
    const spots = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false }), N + 1);
    spots.frustumCulled = false; spots.renderOrder = 1;
    this.crowd = { bodies, who, spots, look: { opt, ca, cb, acc } };
    this.group.add(spots);
  }

  circles(x: number, y: number, z: number) {
    const out: { x: number; z: number; r: number }[] = [];
    if (!this.inside || !this.crowd) return out;
    for (const w of this.crowd.who) { const q = this.where(w); if (Math.abs(q.y - y) < 1 && Math.hypot(q.x - x, q.z - z) < 3) out.push({ x: q.x, z: q.z, r: 0.28 }); }
    return out;
  }
  private q = { x: 0, y: 0, z: 0, h: 0, walk: 0 };
  private where(w: { p: Interior['people'][number]; b: Interior; ph: number }) {
    const { p, b } = w, q = this.q;
    let u = p.u, d = p.d;
    q.h = p.turn; q.walk = 0; q.y = p.y;
    if (p.to) {
      // up and down between two spots, with a pause at each end
      const L = Math.hypot(p.to[0] - u, p.to[1] - d), T = L / 0.9, P = 4 + (w.ph % 4), c = (this.t + w.ph * 9) % (2 * (T + P)), back = c > T + P, s = Math.min(1, (back ? c - T - P : c) / T), f = back ? 1 - s : s;
      const du = p.to[0] - u, dd = p.to[1] - d;
      u += du * f; d += dd * f;
      q.walk = s < 1 ? 1 : 0;
      q.h = Math.atan2(b.f.ux * du + b.f.dx * dd, b.f.uz * du + b.f.dz * dd) + (back ? Math.PI : 0);
    }
    q.x = b.space.x(u, d); q.z = b.space.z(u, d);
    return q;
  }

  /** press a lift button: floor number in the lift, or call it to where you stand */
  press(i: number) { this.inLift?.go(i); }
  call() { if (this.atLift) { this.atLift.lift.go(this.atLift.stop); return true; } return false; }

  update(dt: number, player: { pos: THREE.Vector3; velY: number; onGround: boolean }, camera: THREE.Camera) {
    this.t += dt;
    const warm = this.warm > 0;
    if (this.warm >= 0) {
      // draw everything once behind the loading screen, so that walking up to a door never stalls
      this.warm--;
      this.group.traverse((o) => { if ((o as THREE.Mesh).isMesh && !(o as THREE.InstancedMesh).isInstancedMesh) o.frustumCulled = !warm; });
    }
    indoor.expose(this.exposure);
    this.inLift = null; this.atLift = null; this.inside = null;
    const p = player.pos, c = camera.position;
    for (const it of this.list) {
      const { b } = it, m = b.space.centre;
      it.near = warm || Math.hypot(c.x - m.x, c.z - m.z) < m.r + 70;
      b.group.visible = it.near;
      if (!it.near) continue;
      const u = b.space.u(p.x, p.z), d = b.space.d(p.x, p.z);
      for (const e of b.belts) { const f = (((this.t * e.t) % 1) + 1) % 1; e.mesh.position.copy(e.dir).multiplyScalar(f); }
      for (const o of b.doors) {
        const x = o.kit.P(o.u, o.y, o.d), dist = Math.hypot(p.x - b.f.ox - x[0], p.z - b.f.oz - x[2]);
        const want = dist < 4.5 && Math.abs(p.y + 1 - o.y) < 4 ? 1 : 0;
        o.open += THREE.MathUtils.clamp(want - o.open, -dt * 1.6, dt * 1.6);
        const s = o.open * o.open * (3 - 2 * o.open) * (o.w - 0.1);
        for (const [mesh, side] of [[o.l, -1], [o.r, 1]] as const) { const q = o.kit.P(o.u + side * (o.w / 2 + s), o.y, o.d); mesh.position.set(q[0], q[1], q[2]); }
      }
      const here = b.space.contains(p.x, p.y + 0.3, p.z);
      if (here) { this.inside = b.space.name; this.roofY = Math.max(...b.lifts.flatMap((l) => l.stops.filter((q) => /^Roof/.test(q.name)).map((q) => q.y - 0.5)), -1); if (this.roofY < 0) this.roofY = 1e4; }
      for (const l of b.lifts) {
        const was = l.at, moving = l.moving;
        const aboard = l.update(dt, { u, y: p.y, d });
        if (aboard && here) {
          this.inLift = l;
          if (l.speed > 0 || l.at !== was) { p.y = l.y; player.velY = 0; player.onGround = true; }
        } else if (here && !this.atLift) {
          const s = l.landingNear(u, p.y, d);
          if (s >= 0 && !l.isOpenAt(s) && !l.moving) this.atLift = { lift: l, stop: s };
        }
        if (moving && !l.moving) this.onArrive();
      }
      if (here && player.onGround) {
        const v = b.space.belt(p.x, p.z, p.y);
        if (v) { p.x += v[0] * dt; p.z += v[1] * dt; }
      }
    }
    indoor.player.value += ((this.inside && p.y < this.roofY ? 1 : 0) - indoor.player.value) * Math.min(1, dt * 6);
    const C = this.crowd;
    if (C) {
      const m = this.m4, q = this.quat, v = this.v, s = this.s, L = C.look, n = [0, 0];
      let spots = 0;
      for (let i = 0; i < C.who.length; i++) {
        const w = C.who[i], in_ = this.inside === w.b.space.name;
        // from the street only those near the door can be seen
        if (!warm && Math.hypot(c.x - w.b.f.ox, c.z - w.b.f.oz) > (in_ ? 90 : 40)) continue;
        const o = this.where(w), far = Math.hypot(o.x - c.x, o.z - c.z);
        if (!warm && (Math.abs(o.y - c.y) > (in_ ? 14 : 5) || far > (in_ ? 60 : 34))) continue;
        const k = far < 9 ? 0 : 1, B = C.bodies[k], j = n[k]++;
        B.mesh.setMatrixAt(j, m.compose(v.set(o.x, o.y, o.z), q.setFromAxisAngle(UP, o.h), s.setScalar(w.k)));
        B.at.anim.setXYZW(j, this.t * 5.2 + w.ph, o.walk * 0.55, 0, 0);
        for (const [key, size] of [['opt', 4], ['ca', 4], ['cb', 4], ['acc', 1]] as const) for (let e = 0; e < size; e++) B.at[key].array[j * size + e] = L[key][i * size + e];
        v.y += 0.015; s.setScalar(0.95);
        C.spots.setMatrixAt(spots++, m.compose(v, q, s));
      }
      C.bodies.forEach((B, k) => {
        B.mesh.count = n[k]; B.mesh.visible = n[k] > 0;
        if (n[k]) { B.mesh.instanceMatrix.needsUpdate = true; for (const a of Object.values(B.at)) a.needsUpdate = true; }
      });
      if (this.inside) C.spots.setMatrixAt(spots++, m.compose(v.set(p.x, p.y + 0.015, p.z), q, s.setScalar(1.1)));
      C.spots.count = spots; C.spots.visible = spots > 0;
      C.spots.instanceMatrix.needsUpdate = true;
    }
  }
}
