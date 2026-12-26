import * as THREE from 'three';
import type { Building, CityData, Flat } from '../types';
import type { Collision } from '../world/collision';
import { addLampLight } from '../world/lamplight';

/**
 * Shops that buy fish, and the fisheries department, at their real places. Shop positions are from
 * OpenStreetMap; each gets a front on the street side of the building it is in. The department
 * (New Secretariat, Maligawatta, Colombo 10) isn't mapped, so its door is on a large building beside
 * Maligawatta Road.
 */
type Kind = 'office' | 'super' | 'meat' | 'fish';
interface Brand { name: string; sign: string; kind: Kind; bg: string; fg: string; map: string; /** what it pays, against the market price */ pays: number; at: [number, number][] }

const BRANDS: Record<string, Brand> = {
  dfar: { name: 'Department of Fisheries', sign: 'DEPARTMENT OF FISHERIES & AQUATIC RESOURCES', kind: 'office', bg: '#14396b', fg: '#ffffff', map: '#14396b', pays: 0, at: [[6.93385, 79.87255]] },
  cargills: { name: 'Cargills Food City', sign: 'Cargills  FOOD CITY', kind: 'super', bg: '#c8202b', fg: '#ffffff', map: '#c8202b', pays: 1, at: [
    [6.92023, 79.85582], [6.88784, 79.87302], [6.88799, 79.88753], [6.86691, 79.88416], [6.89403, 79.85447], [6.87118, 79.86181], [6.89506, 79.86682], [6.91593, 79.87013], [6.92252, 79.86589], [6.87255, 79.89034],
    [6.9116, 79.88667], [6.97138, 79.87453], [6.8754, 79.88103], [6.8705, 79.87751], [6.94878, 79.85932], [6.92573, 79.8671], [6.88651, 79.85488], [6.89621, 79.85817], [6.91728, 79.85529], [6.90181, 79.86863], [6.9293, 79.87768],
    [6.90245, 79.8545], [6.92566, 79.84942], [6.88259, 79.86767], [6.91176, 79.85463], [6.90965, 79.85029], [6.89315, 79.87683], [6.8765, 79.86043], [6.93259, 79.89192], [6.9113, 79.86497], [6.90809, 79.84932], [6.90281, 79.85273], [6.87733, 79.86806]] },
  keells: { name: 'Keells', sign: 'Keells', kind: 'super', bg: '#2e8b3d', fg: '#ffffff', map: '#2e8b3d', pays: 1.03, at: [
    [6.92146, 79.85599], [6.87139, 79.88506], [6.91388, 79.88105], [6.88688, 79.86472], [6.88931, 79.85436], [6.89675, 79.89117], [6.86321, 79.86688], [6.86958, 79.88074], [6.94842, 79.86104], [6.91709, 79.84823], [6.92727, 79.84461],
    [6.87952, 79.87586], [6.89566, 79.85748], [6.8635, 79.88816], [6.94677, 79.86524]] },
  arpico: { name: 'Arpico Supercentre', sign: 'ARPICO  SUPERCENTRE', kind: 'super', bg: '#f6d21c', fg: '#c41e25', map: '#d9a400', pays: 1.05, at: [[6.91752, 79.86082], [6.86901, 79.86215], [6.86671, 79.8836], [6.97749, 79.88854]] },
  spar: { name: 'SPAR', sign: 'SPAR  SUPERMARKET', kind: 'super', bg: '#ffffff', fg: '#d3222a', map: '#0b7a3e', pays: 1.08, at: [[6.92048, 79.85806], [6.98422, 79.88911]] },
  laugfs: { name: 'LAUGFS Supermarket', sign: 'LAUGFS  SUPERMARKET', kind: 'super', bg: '#1f4c9a', fg: '#ffd21f', map: '#1f4c9a', pays: 0.98, at: [[6.90821, 79.87631], [6.87152, 79.86216], [6.86653, 79.88514], [6.94307, 79.87865], [6.88567, 79.86578]] },
  pussalla: { name: 'Pussalla Meat Shop', sign: 'PUSSALLA MEAT SHOP', kind: 'meat', bg: '#7a1f1f', fg: '#fff2d8', map: '#8c2f2a', pays: 0.95, at: [[6.91406, 79.87951], [6.8912, 79.86629]] },
  sabra: { name: 'Sabra Farm House', sign: 'SABRA FARM HOUSE', kind: 'meat', bg: '#7a1f1f', fg: '#fff2d8', map: '#8c2f2a', pays: 0.95, at: [[6.8729, 79.86181]] },
  dj: { name: 'D&J Mini-Mart & Meat Shop', sign: 'D&J MINI-MART & MEAT SHOP', kind: 'meat', bg: '#7a1f1f', fg: '#fff2d8', map: '#8c2f2a', pays: 0.95, at: [[6.87264, 79.89256]] },
  maxxies: { name: 'Maxxies', sign: 'MAXXIES MEAT SHOP', kind: 'meat', bg: '#7a1f1f', fg: '#fff2d8', map: '#8c2f2a', pays: 0.95, at: [[6.86736, 79.88493]] },
  meat: { name: 'Meat shop', sign: 'MEAT & FISH STALL', kind: 'meat', bg: '#7a1f1f', fg: '#fff2d8', map: '#8c2f2a', pays: 0.92, at: [[6.97679, 79.88874], [6.8726, 79.89158], [6.87989, 79.86916], [6.87402, 79.86601], [6.87194, 79.86654]] },
  kolfish: { name: 'Kollupitiya Fish Market', sign: 'KOLLUPITIYA FISH MARKET', kind: 'fish', bg: '#0d6f86', fg: '#ffffff', map: '#0d8aa6', pays: 1.12, at: [[6.91207, 79.85044]] },
  fresh: { name: 'Fresh Fish', sign: 'FRESH FISH', kind: 'fish', bg: '#0d6f86', fg: '#ffffff', map: '#0d8aa6', pays: 1.1, at: [[6.89309, 79.85763], [6.9376, 79.88049]] },
  peliyagoda: { name: 'Peliyagoda Fish Market', sign: 'PELIYAGODA FISH MARKET', kind: 'fish', bg: '#0d6f86', fg: '#ffffff', map: '#0d8aa6', pays: 1.2, at: [[6.96945, 79.88792], [6.96853, 79.88832]] },
};
const KEYS = Object.keys(BRANDS);

export interface Place { id: string; brand: string; name: string; kind: Kind; color: string; pays: number; /** where to stand */ x: number; z: number; /** middle of the front at the wall, outwards normal, width */ wx: number; wz: number; nx: number; nz: number; w: number }

export const placeXZ = (city: CityData, lat: number, lon: number): [number, number] => {
  const { bbox: b, bounds: q } = city;
  return [q.minX + ((lon - b.west) / (b.east - b.west)) * (q.maxX - q.minX), q.minZ + ((b.north - lat) / (b.north - b.south)) * (q.maxZ - q.minZ)];
};
const inside = (x: number, z: number, p: Flat) => {
  let c = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if (p[i + 1] > z !== p[j + 1] > z && x < ((p[j] - p[i]) * (z - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) c = !c;
  return c;
};

/** Find each place's building and front; call before the buildings are built. */
export function preparePlaces(city: CityData): Place[] {
  const out: Place[] = [], taken = new Set<Building>();
  const boxes = city.buildings.map((b) => { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (let i = 0; i < b.p.length; i += 2) { x0 = Math.min(x0, b.p[i]); x1 = Math.max(x1, b.p[i]); z0 = Math.min(z0, b.p[i + 1]); z1 = Math.max(z1, b.p[i + 1]); } return { b, x0, x1, z0, z1 }; });
  for (const key of KEYS) BRANDS[key].at.forEach(([lat, lon], n) => {
    const B = BRANDS[key], [px, pz] = placeXZ(city, lat, lon);
    const near = boxes.filter((q) => q.x0 < px + 90 && q.x1 > px - 90 && q.z0 < pz + 90 && q.z1 > pz - 90);
    const roads: [number, number, number, number, number, number][] = [];
    for (const r of city.roads) {
      if (r.t > 6) continue;
      for (let i = 0; i + 3 < r.p.length; i += 2) {
        const [ax, az, bx, bz] = [r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3]];
        if (Math.max(ax, bx) > px - 130 && Math.min(ax, bx) < px + 130 && Math.max(az, bz) > pz - 130 && Math.min(az, bz) < pz + 130) roads.push([ax, az, bx, bz, r.w / 2, r.t]);
      }
    }
    const gap = (x: number, z: number) => {
      let d = Infinity;
      for (const [ax, az, bx, bz, w, t] of roads) {
        const dx = bx - ax, dz = bz - az, u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        d = Math.min(d, Math.hypot(ax + dx * u - x, az + dz * u - z) - w + (t === 6 ? 6 : 0));
      }
      return d;
    };
    const want = B.kind === 'office' ? 13 : B.kind === 'super' ? 9 : 6;
    let best: (Place & { b: Building }) | null = null, bs = Infinity;
    for (const q of near) {
      const p = q.b.p;
      if (q.b.model || q.b.h < 3.6 || taken.has(q.b)) continue;
      const within = inside(px, pz, p);
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
        const ex = p[i] - p[j], ez = p[i + 1] - p[j + 1], L = Math.hypot(ex, ez);
        if (L < (B.kind === 'office' ? 13.5 : 4.6)) continue;
        const w = Math.min(want, L - 0.4), ux = ex / L, uz = ez / L;
        const s = Math.max(w / 2 + 0.2, Math.min(L - w / 2 - 0.2, (px - p[j]) * ux + (pz - p[j + 1]) * uz));
        const wx = p[j] + ux * s, wz = p[j + 1] + uz * s;
        let nx = uz, nz = -ux;
        if (inside(wx + nx * 0.3, wz + nz * 0.3, p)) { nx = -nx; nz = -nz; }
        const fx = wx + nx * 2.4, fz = wz + nz * 2.4, g = gap(wx + nx * 0.9, wz + nz * 0.9);
        if (g < 0.1) continue;
        const off = Math.hypot(wx - px, wz - pz);
        const score = g + (within ? off * 0.15 : off * 0.9 + 6) + (w < want ? (want - w) * 1.5 : 0);
        if (score >= bs) continue;
        if (near.some((o) => o !== q && [0, -0.45, 0.45].some((k) => inside(fx + ux * w * k, fz + uz * w * k, o.b.p) || inside(wx + nx * 0.8 + ux * w * k, wz + nz * 0.8 + uz * w * k, o.b.p)))) continue;
        bs = score;
        best = { id: `${key}${n}`, brand: key, name: B.name, kind: B.kind, color: B.map, pays: B.pays, x: fx, z: fz, wx, wz, nx, nz, w, b: q.b };
      }
    }
    if (!best) { console.warn('No front for', key, n); return; }
    const { b, ...place } = best;
    taken.add(b);
    b.hotel = true; // no other shopfronts, awnings or verandah over it
    out.push(place);
  });
  return out;
}

const ROW = 80, W = 1024, H = 2560;
/** signs one above the other, then the four kinds of window below them */
function atlas(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  KEYS.forEach((k, i) => {
    const b = BRANDS[k], y = i * ROW;
    g.fillStyle = b.bg; g.fillRect(0, y, W, ROW);
    if (k === 'spar') { g.fillStyle = '#0b7a3e'; g.fillRect(0, y, W, 12); g.fillRect(0, y + ROW - 12, W, 12); }
    g.fillStyle = b.fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    let s = 58;
    do g.font = `${k === 'keells' ? '800' : '700'} ${s}px ${k === 'cargills' || k === 'keells' ? 'Georgia, serif' : 'Arial, sans-serif'}`; while (g.measureText(b.sign).width > W - 70 && --s > 20);
    g.fillText(b.sign, W / 2, y + ROW / 2 + 3);
  });
  let n = 5;
  const R = () => (n = (n * 16807) % 2147483647) / 2147483647;
  const y0 = KEYS.length * ROW, h = Math.floor((H - y0) / 4);
  for (let k = 0; k < 4; k++) {
    const y = y0 + k * h, warm = g.createLinearGradient(0, y, 0, y + h);
    warm.addColorStop(0, ['#f3ead2', '#e8f2f4', '#c9d3da', '#dfeef2'][k]); warm.addColorStop(1, ['#8d8069', '#8aa0a6', '#59646c', '#7f989f'][k]);
    g.fillStyle = warm; g.fillRect(0, y, W, h);
    if (k === 0) for (let r = 0; r < 4; r++) { // shelves of packets
      const sy = y + Math.round(h * (0.3 + r * 0.2)), top = h * 0.15;
      // a run of the same thing at a time: boxes, bottles, tins, and fruit in crates along the bottom
      for (let x = 14; x < W - 14;) {
        const what = r === 3 ? 3 : Math.floor(R() * 3), hue = [4, 28, 45, 95, 150, 205, 220, 345][Math.floor(R() * 8)], sat = 25 + R() * 45, li = 45 + R() * 30, n = 4 + Math.floor(R() * 5), t = top * (what === 2 ? 0.42 : 0.6 + R() * 0.25), w = what === 0 ? 17 : what === 1 ? 10 : 13;
        if (what === 3) {
          g.fillStyle = '#7a5b36'; g.fillRect(x, sy - 20, 84, 20);
          g.fillStyle = ['#d8892b', '#c8352c', '#8fb03a', '#e2c23c', '#5e8f3c', '#a35a34'][Math.floor(R() * 6)];
          for (let k = 0; k < 16; k++) { g.beginPath(); g.arc(x + 8 + (k % 8) * 9.7, sy - 21 - (k > 7 ? 7 : 0), 6, 0, 7); g.fill(); }
          x += 90; continue;
        }
        for (let k = 0; k < n && x < W - 14; k++, x += w + 2) {
          g.fillStyle = `hsl(${hue}, ${sat}%, ${li}%)`;
          if (what === 1) { g.fillRect(x, sy - t * 0.72, w, t * 0.72); g.fillRect(x + w * 0.3, sy - t, w * 0.4, t * 0.3); } else g.fillRect(x, sy - t, w, t);
          g.fillStyle = 'rgba(255,255,255,0.75)'; g.fillRect(x + 1, sy - t * 0.5, w - 2, t * 0.2);
        }
        x += 8 + R() * 14;
      }
      g.fillStyle = '#b9b4a8'; g.fillRect(0, sy, W, 5);
    } else if (k === 3) {
      // whole fish on crushed ice, in rows
      for (let r = 0; r < 4; r++) {
        const sy = y + h * (0.26 + r * 0.19);
        g.fillStyle = '#e6f0f3'; g.fillRect(0, sy - 20, W, 46); g.fillStyle = '#9db0b7'; g.fillRect(0, sy + 26, W, 5);
        for (let x = 26; x < W; x += 52) {
          const s = 0.8 + R() * 0.35, c = ['#7e94a1', '#5b7186', '#a9b7bd', '#c06a58'][(r + Math.floor(R() * 2)) % 4];
          g.fillStyle = c; g.beginPath(); g.ellipse(x, sy, 19 * s, 7 * s, 0.12, 0, 7); g.fill();
          g.beginPath(); g.moveTo(x - 16 * s, sy - 2); g.lineTo(x - 27 * s, sy - 9 * s); g.lineTo(x - 25 * s, sy + 7 * s); g.fill();
          g.fillStyle = '#eef3f4'; g.fillRect(x - 10 * s, sy + 2, 22 * s, 2.5); g.fillStyle = '#15191c'; g.beginPath(); g.arc(x + 13 * s, sy - 1, 1.7, 0, 7); g.fill();
        }
      }
    } else if (k === 1) {
      g.fillStyle = '#7d8c90'; g.fillRect(0, y + 70, W, 5);
      for (let x = 40; x < W; x += 62) { // joints on hooks
        const t = 90 + R() * 60; g.fillStyle = '#556'; g.fillRect(x - 1, y + 74, 3, 16);
        g.fillStyle = ['#a63a32', '#b9544a', '#d49a86'][Math.floor(R() * 3)]; g.beginPath(); g.ellipse(x, y + 90 + t / 2, 15 + R() * 8, t / 2, 0, 0, 7); g.fill();
        g.fillStyle = 'rgba(255,236,220,0.55)'; g.fillRect(x - 8, y + 104, 4, t - 40);
      }
      g.fillStyle = '#eef4f6'; g.fillRect(0, y + h - 130, W, 70);
      for (let x = 20; x < W; x += 46) { g.fillStyle = R() < 0.5 ? '#8fa3ad' : '#b9c6cc'; g.beginPath(); g.ellipse(x, y + h - 118 + R() * 30, 22, 7, 0.1, 0, 7); g.fill(); }
    } else for (let x = 40; x < W; x += 128) { g.fillStyle = '#e9edf0'; g.fillRect(x, y + 60, 80, 110); g.fillStyle = '#8b98a2'; for (let r = 0; r < 6; r++) g.fillRect(x + 8, y + 74 + r * 15, 64 - R() * 24, 5); }
    g.fillStyle = 'rgba(12,20,26,0.3)'; g.fillRect(0, y, W, h);
    // frames, and glass doors in the middle
    g.fillStyle = '#2b3036';
    for (const x of [0, 168, 336, 507, 678, 846, 1012]) g.fillRect(x, y, x === 0 || x === 1012 ? 12 : 9, h);
    g.fillRect(0, y, W, 10); g.fillRect(0, y + h - 26, W, 26);
    g.fillStyle = '#c9ced2'; g.fillRect(490, y + h / 2 - 40, 6, 90); g.fillRect(526, y + h / 2 - 40, 6, 90);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** The shop fronts, in two meshes whatever their number. */
export class Places {
  group = new THREE.Group();
  private lit: THREE.MeshStandardMaterial;
  constructor(readonly all: Place[], collision: Collision) {
    this.group.name = 'places';
    const A = { pos: [] as number[], nor: [] as number[], uv: [] as number[] }, P = { pos: [] as number[], nor: [] as number[], col: [] as number[] };
    const col = new THREE.Color(), y0 = KEYS.length * ROW, h = Math.floor((H - y0) / 4);
    for (const p of all) {
      // u to the right as seen from the street
      const ux = p.nz, uz = -p.nx, at = (u: number, y: number, d: number) => [p.wx + ux * u + p.nx * d, y, p.wz + uz * u + p.nz * d];
      const quad = (out: number[], a: number[], b: number[], c: number[], d: number[]) => out.push(...a, ...b, ...c, ...a, ...c, ...d);
      const pic = (u0: number, u1: number, a: number, b: number, d: number, v0: number, v1: number) => {
        quad(A.pos, at(u0, a, d), at(u1, a, d), at(u1, b, d), at(u0, b, d));
        for (let i = 0; i < 6; i++) A.nor.push(p.nx, 0, p.nz);
        const [t, s] = [1 - v0 / H, 1 - v1 / H];
        A.uv.push(0, s, 1, s, 1, t, 0, s, 1, t, 0, t);
      };
      const box = (u0: number, u1: number, a: number, b: number, d0: number, d1: number, c: string) => {
        col.set(c);
        const f = (n: number[], ...q: number[][]) => { quad(P.pos, q[0], q[1], q[2], q[3]); for (let i = 0; i < 6; i++) { P.nor.push(...n); P.col.push(col.r, col.g, col.b); } };
        f([p.nx, 0, p.nz], at(u0, a, d1), at(u1, a, d1), at(u1, b, d1), at(u0, b, d1));
        f([ux, 0, uz], at(u1, a, d1), at(u1, a, d0), at(u1, b, d0), at(u1, b, d1));
        f([-ux, 0, -uz], at(u0, a, d0), at(u0, a, d1), at(u0, b, d1), at(u0, b, d0));
        f([0, 1, 0], at(u0, b, d1), at(u1, b, d1), at(u1, b, d0), at(u0, b, d0));
        f([0, -1, 0], at(u0, a, d0), at(u1, a, d0), at(u1, a, d1), at(u0, a, d1));
      };
      const row = KEYS.indexOf(p.brand) * ROW, k = p.kind === 'super' ? 0 : p.kind === 'office' ? 2 : p.kind === 'fish' ? 3 : 1, w = p.w / 2, sign = Math.max(0.55, p.w * (ROW / W)), top = 2.85 + sign + 0.12, c = BRANDS[p.brand].bg;
      pic(-w + 0.2, w - 0.2, 0.12, 2.85, 0.42, y0 + k * h, y0 + (k + 1) * h);
      pic(-w, w, 2.87, 2.87 + sign, 0.872, row + 1, row + ROW - 1);
      box(-w, w, 2.8, top, 0, 0.86, c);
      box(-w, -w + 0.24, 0, 2.8, 0, 0.6, c === '#ffffff' ? '#0b7a3e' : c); box(w - 0.24, w, 0, 2.8, 0, 0.6, c === '#ffffff' ? '#0b7a3e' : c);
      box(-w, w, 0, 0.12, 0, 0.62, '#8f8d88');
      const q = [at(-w, 0, 0), at(w, 0, 0), at(w, 0, 0.6), at(-w, 0, 0.6)];
      collision.addPolygon(q.flatMap((v) => [v[0], v[2]]), undefined, top);
    }
    const geo = (pos: number[], nor: number[]) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); return g; };
    const map = atlas();
    this.lit = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.55 });
    const a = geo(A.pos, A.nor), b = geo(P.pos, P.nor), plain = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
    a.setAttribute('uv', new THREE.Float32BufferAttribute(A.uv, 2)); b.setAttribute('color', new THREE.Float32BufferAttribute(P.col, 3));
    addLampLight(plain);
    const m = new THREE.Mesh(b, plain);
    m.receiveShadow = true;
    this.group.add(new THREE.Mesh(a, this.lit), m);
  }
  /** the counter the player is standing at */
  near(x: number, z: number): Place | null {
    let best: Place | null = null, bd = 2.8;
    for (const p of this.all) { const d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; best = p; } }
    return best;
  }
  closest(x: number, z: number, ok: (p: Place) => boolean): Place | null {
    let best: Place | null = null, bd = Infinity;
    for (const p of this.all) { const d = ok(p) ? Math.hypot(p.x - x, p.z - z) : Infinity; if (d < bd) { bd = d; best = p; } }
    return best;
  }
  update(night: number) { this.lit.emissiveIntensity = 0.12 + night * 0.75; }
}
