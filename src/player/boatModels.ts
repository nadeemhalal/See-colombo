import * as THREE from 'three';
import { Body, assemble, type Airframe } from './aircraftModels';

// The boats and ships, built in code like the aircraft. Forward is +z, left is +x, y = 0 is the waterline.

/** a slice across the hull: z, half width at the rail, height of the rail, depth under water, share of that width at the waterline */
type Slice = [number, number, number, number, number];
interface HullPaint { rail: number; side: number; band?: number; bottom: number; deck: number; inside?: number }

/** a smooth hull from stern to bow with a deck `sunk` metres below the rail */
function hull(b: Body, st: Slice[], sunk: number, c: HullPaint, rings = 26) {
  const rows: Slice[] = [];
  for (let r = 0; r <= rings; r++) {
    const f = (r / rings) * (st.length - 1), i = Math.min(st.length - 2, Math.floor(f)), t = f - i;
    rows.push([0, 1, 2, 3, 4].map((k) => {
      const p0 = st[Math.max(0, i - 1)][k], p1 = st[i][k], p2 = st[i + 1][k], p3 = st[Math.min(st.length - 1, i + 2)][k];
      return k === 0 ? p1 + (p2 - p1) * t : 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3);
    }) as Slice);
  }
  /** a strip of panels from stern to bow between two lines; `out` says which way it faces */
  const strip = (A: (s: Slice) => [number, number], B: (s: Slice) => [number, number], hex: number, out: THREE.Vector3) => {
    const p: number[] = [], idx: number[] = [];
    for (const s of rows) { const a = A(s), d = B(s); p.push(a[0], a[1], s[0], d[0], d[1], s[0]); }
    for (let r = 0; r < rings; r++) idx.push(r * 2, r * 2 + 1, r * 2 + 2, r * 2 + 1, r * 2 + 3, r * 2 + 2);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(idx); g.computeVertexNormals();
    const n = g.getAttribute('normal'), m = Math.floor(rings / 2) * 2;
    if (n.getX(m) * out.x + n.getY(m) * out.y + n.getZ(m) * out.z < 0) {
      for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
      g.setIndex(idx); g.computeVertexNormals();
    }
    b.add(g, hex);
  };
  const V = (x: number, y: number) => new THREE.Vector3(x, y, 0), w = (s: Slice) => Math.max(0.01, s[1]), wl = (s: Slice) => w(s) * s[4], inn = (s: Slice) => Math.max(0.005, w(s) - 0.09);
  for (const e of [1, -1]) {
    const at = (s: Slice, k: number): [number, number] => [e * (wl(s) + (w(s) - wl(s)) * Math.pow(k, 0.7)), s[2] * k];
    strip((s) => at(s, 1), (s) => at(s, 0.84), c.rail, V(e, 0));
    strip((s) => at(s, 0.84), (s) => at(s, 0.62), c.band ?? c.side, V(e, 0));
    strip((s) => at(s, 0.62), (s) => at(s, 0.3), c.side, V(e, 0));
    strip((s) => at(s, 0.3), (s) => at(s, 0.08), c.side, V(e, 0));
    strip((s) => at(s, 0.08), (s) => [e * wl(s) * 0.78, -s[3] * 0.6], c.bottom, V(e, 0));
    strip((s) => [e * wl(s) * 0.78, -s[3] * 0.6], (s) => [0, -s[3]], c.bottom, V(0, -1));
    strip((s) => [e * w(s), s[2]], (s) => [e * inn(s), s[2] + 0.01], c.rail, V(0, 1));
    if (sunk > 0.02) strip((s) => [e * inn(s), s[2]], (s) => [e * inn(s), s[2] - sunk], c.inside ?? c.rail, V(-e, 0));
  }
  strip((s) => [inn(s), s[2] - sunk], (s) => [-inn(s), s[2] - sunk], c.deck, V(0, 1));
  // transom
  const s = rows[0], shape = new THREE.Shape([[w(s), s[2]], [wl(s), 0], [wl(s) * 0.78, -s[3] * 0.6], [0, -s[3]], [-wl(s) * 0.78, -s[3] * 0.6], [-wl(s), 0], [-w(s), s[2]]].map(([x, y]) => new THREE.Vector2(x, y)));
  b.add(new THREE.ShapeGeometry(shape).rotateY(Math.PI).translate(0, 0, s[0]), c.side);
  if (sunk > 0.02) b.add(new THREE.ShapeGeometry(new THREE.Shape([[-inn(s), s[2] - sunk], [inn(s), s[2] - sunk], [inn(s), s[2]], [-inn(s), s[2]]].map(([x, y]) => new THREE.Vector2(x, y)))).translate(0, 0, s[0] + 0.02), c.inside ?? c.rail);
}

/** a deckhouse: tapered, with a band of dark windows all round */
function house(b: Body, z0: number, z1: number, w: number, y0: number, y1: number, hex: number, glass: [number, number], rake = 0.5) {
  const h = y1 - y0, side = (y: number) => w * (1 - 0.05 * ((y - y0) / h)), front = (y: number) => z1 - rake * (y - y0), back = (y: number) => z0 + rake * 0.25 * (y - y0);
  const slab = (ya: number, yb: number, o: number) => {
    const g = new THREE.BoxGeometry(1, 1, 1), p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i) > 0 ? yb : ya; p.setXYZ(i, Math.sign(p.getX(i)) * (side(y) + o), y, p.getZ(i) > 0 ? front(y) + o : back(y) - o); }
    g.computeVertexNormals();
    return g;
  };
  b.add(slab(y0, y1, 0), hex);
  b.pane(slab(y0 + h * glass[0], y0 + h * glass[1], 0.015));
  // posts between the windows
  const n = Math.max(2, Math.round((z1 - z0) / 2.2));
  for (let i = 1; i < n; i++) for (const e of [1, -1]) { const y = y0 + h * (glass[0] + glass[1]) / 2; b.box(0.05, h * (glass[1] - glass[0]) + 0.02, 0.12, e * (side(y) + 0.01), y, back(y) + ((front(y) - back(y)) * i) / n, hex); }
  b.box(w * 2 + 0.24, 0.1, z1 - z0 - rake * h * 0.6 + 0.4, 0, y1 + 0.04, (z0 + z1 - rake * h) / 2, hex);
}

function outboard(b: Body, z: number, y: number, hex: number) {
  b.add(new THREE.CapsuleGeometry(0.2, 0.34, 4, 12).scale(0.95, 1, 1.35).translate(0, y + 0.35, z), hex);
  b.box(0.14, 0.9, 0.2, 0, y - 0.35, z, 0x35383b);
}
/** rails on posts along points */
function rails(b: Body, pts: [number, number, number][], h: number, hex = 0xd4d8da, r = 0.022) {
  b.tube(pts.map(([x, y, z]) => [x, y + h, z]), r, hex);
  for (const [x, y, z] of pts) b.tube([[x, y, z], [x, y + h, z]], r, hex, false);
}

/** a sail between three corners, bellied to one side; drawn from both sides */
function sail(b: Body, tack: number[], clew: number[], head: number[], belly: number, hex: number) {
  const N = 10, p: number[] = [], idx: number[] = [], A = new THREE.Vector3(...tack), B = new THREE.Vector3(...clew), H = new THREE.Vector3(...head);
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
    const u = i / N, v = j / N, q = A.clone().lerp(B, v).lerp(H, u);
    q.x += belly * Math.sin(Math.PI * v) * Math.sin(Math.PI * Math.min(1, u * 0.85 + 0.12)) * (1 - u * 0.5);
    p.push(q.x, q.y, q.z);
  }
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const a = i * (N + 1) + j, c = a + N + 1; idx.push(a, a + 1, c, a + 1, c + 1, c); }
  for (const flip of [false, true]) {
    const g = new THREE.BufferGeometry(), id = flip ? idx.map((_, k) => idx[k - (k % 3) + [0, 2, 1][k % 3]]) : idx;
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(id); g.computeVertexNormals();
    b.add(g, hex);
  }
}

/** a 7 m sports boat */
export function speedBoat(main: number, stripe: number): Airframe {
  const b = new Body(), G = 0xd9d6cc;
  hull(b, [[-3.4, 1.12, 0.82, 0.3, 0.88], [-1.5, 1.2, 0.84, 0.36, 0.87], [0.6, 1.17, 0.9, 0.36, 0.82], [2.2, 0.82, 0.99, 0.28, 0.66], [3.2, 0.34, 1.08, 0.14, 0.45], [3.7, 0.02, 1.13, 0.02, 0.4]], 0.55, { rail: 0xf4f4f2, band: stripe, side: main, bottom: 0x23303c, deck: 0xb9b2a2, inside: G });
  // foredeck, windscreen, seats
  hull(b, [[0.95, 1.07, 0.96, 0.02, 0.3], [2.2, 0.74, 1.05, 0.02, 0.3], [3.2, 0.27, 1.12, 0.02, 0.3], [3.55, 0.03, 1.14, 0.02, 0.3]], 0, { rail: 0xf4f4f2, side: 0xf4f4f2, bottom: 0xf4f4f2, deck: 0xf4f4f2 }, 10);
  b.box(2.1, 0.55, 0.08, 0, 0.68, 0.95, 0xf4f4f2);
  for (const e of [1, -1]) {
    b.pane(new THREE.BoxGeometry(1.0, 0.44, 0.03).rotateX(-0.6).rotateY(e * 0.16).translate(e * 0.52, 1.13, 0.98));
    b.box(0.5, 0.16, 0.5, e * 0.5, 0.66, -0.45, 0xf0eee8); b.box(0.5, 0.55, 0.12, e * 0.5, 0.92, -0.74, stripe);
  }
  b.box(1.9, 0.2, 0.55, 0, 0.62, -2.6, 0xf0eee8); b.box(1.9, 0.45, 0.12, 0, 0.86, -2.92, stripe);
  b.box(0.6, 0.4, 0.3, 0.5, 0.86, 0.75, 0x2b2f33);
  b.add(new THREE.TorusGeometry(0.17, 0.02, 6, 18).rotateX(-0.5).translate(0.5, 1.06, 0.52), 0x1c1d1e);
  outboard(b, -3.62, 0.5, 0x1f2326);
  const f = assemble(b, [[-0.75, 1.12, 2.3], [0.75, 1.12, 2.3]]);
  f.size = 2.2;
  return f;
}

/** the open fibreglass boats that fish off the Colombo coast */
export function fishingBoat(main: number, stripe: number): Airframe {
  const b = new Body();
  hull(b, [[-3.6, 0.72, 0.85, 0.24, 0.8], [-1.6, 0.92, 0.72, 0.32, 0.78], [0.6, 0.94, 0.74, 0.32, 0.76], [2.4, 0.66, 0.98, 0.26, 0.6], [3.7, 0.24, 1.36, 0.12, 0.4], [4.3, 0.03, 1.62, 0.02, 0.3]], 0.5, { rail: stripe, band: main, side: main, bottom: 0x7d2a22, deck: 0x9aa9ad, inside: 0xdfe5e4 });
  for (const [z, w] of [[-2.4, 1.5], [-0.6, 1.72], [1.2, 1.56]]) b.box(w, 0.06, 0.32, 0, 0.62, z, 0xc79a5b);
  // a heap of net with floats, ice boxes, oars
  b.add(new THREE.SphereGeometry(0.5, 14, 8).scale(1, 0.55, 1.1).translate(0, 0.42, 2.1), 0x2f7f7a);
  for (let i = 0; i < 9; i++) b.add(new THREE.SphereGeometry(0.07, 8, 6).translate(Math.sin(i * 2.1) * 0.4, 0.66 + (i % 3) * 0.03, 2.1 + Math.cos(i * 2.1) * 0.42), i % 2 ? 0xe8642c : 0xf0d040);
  b.box(0.55, 0.36, 0.42, -0.3, 0.45, 0.3, 0xe07a2a); b.box(0.57, 0.05, 0.44, -0.3, 0.65, 0.3, 0xf2f2ee);
  b.tube([[0.62, 0.72, -2.6], [0.62, 0.8, 1.6]], 0.03, 0xb58a50, false);
  b.tube([[0, 0.5, 3.0], [0, 2.3, 2.9]], 0.03, 0xb58a50, false); b.box(0.02, 0.34, 0.6, 0, 2.1, 2.58, stripe);
  outboard(b, -3.85, 0.62, 0x2b4f8c);
  const f = assemble(b, []);
  f.size = 2.2;
  return f;
}

/** a 12 m sailing yacht */
export function sailBoat(main: number, stripe: number): Airframe {
  const b = new Body(), T = 0xb78f5c;
  hull(b, [[-5.6, 1.25, 1.1, 0.12, 0.8], [-3, 1.75, 1.05, 0.5, 0.84], [0, 1.92, 1.08, 0.7, 0.84], [3, 1.4, 1.2, 0.55, 0.72], [5.2, 0.5, 1.38, 0.2, 0.5], [6.2, 0.03, 1.48, 0.02, 0.3]], 0.12, { rail: 0xf4f4f1, band: stripe, side: main, bottom: 0x24405e, deck: T });
  house(b, -1.6, 2.7, 1.12, 1.0, 1.62, 0xf6f6f3, [0.35, 0.75], 1.2);
  b.box(1.7, 0.4, 0.4, 0, 1.2, -4.4, 0xf4f4f1); b.box(0.35, 0.42, 2.2, 1.15, 1.2, -3.0, 0xf4f4f1); b.box(0.35, 0.42, 2.2, -1.15, 1.2, -3.0, 0xf4f4f1);
  b.tube([[0, 1, -3.6], [0, 1.75, -3.6]], 0.06, 0xe8e8e6, false);
  b.add(new THREE.TorusGeometry(0.42, 0.022, 6, 28).translate(0, 1.95, -3.52), 0xc9ced1);
  b.tube([[0, 1.5, 0.9], [0, 15.2, 0.9]], 0.085, 0xd6dadc, false); // mast
  b.tube([[0, 2.35, 0.8], [0, 2.3, -4.3]], 0.065, 0xd6dadc, false); // boom
  for (const e of [1, -1]) b.tube([[e * 1.75, 1.1, 0.5], [e * 0.75, 8.4, 0.9], [0, 15, 0.9]], 0.012, 0x8d9295, false);
  b.tube([[0, 1.5, 6.05], [0, 14.4, 0.95]], 0.012, 0x8d9295, false); b.tube([[0, 1.15, -5.5], [0, 15.1, 0.88]], 0.012, 0x8d9295, false);
  sail(b, [0, 2.45, 0.75], [0, 2.4, -4.15], [0, 14.8, 0.8], 0.75, 0xf7f5ee);
  sail(b, [0, 1.75, 5.8], [0.4, 2.0, 0.6], [0, 13.6, 1.15], 0.8, 0xf3f1ea);
  rails(b, [[1.15, 1.2, 3.6], [0.62, 1.3, 4.9], [0, 1.42, 6.0], [-0.62, 1.3, 4.9], [-1.15, 1.2, 3.6]], 0.55);
  rails(b, [[1.5, 1.05, -4.2], [1.15, 1.08, -5.4], [-1.15, 1.08, -5.4], [-1.5, 1.05, -4.2]], 0.55);
  const f = assemble(b, [[-0.5, 1.95, 5.3], [0.5, 1.95, 5.3]]);
  f.size = 5.5;
  return f;
}

/** a 26 m motor yacht */
export function motorYacht(main: number, stripe: number): Airframe {
  const b = new Body(), W = 0xf6f6f4, T = 0xb08a5a;
  hull(b, [[-13, 2.7, 1.5, 0.6, 0.92], [-7, 3.1, 1.7, 1.2, 0.92], [0, 3.15, 2.2, 1.5, 0.88], [6, 2.5, 2.75, 1.3, 0.72], [10.5, 1.2, 3.25, 0.7, 0.45], [13.2, 0.04, 3.6, 0.05, 0.25]], 0.35, { rail: W, side: main, bottom: 0x1f2f45, deck: T, band: stripe }, 34);
  house(b, -8.2, 6.4, 2.55, 1.5, 4.0, W, [0.42, 0.8], 0.95);
  house(b, -5.2, 3.0, 2.2, 4.1, 6.1, W, [0.3, 0.75], 0.9);
  b.box(4.7, 0.14, 4.6, 0, 4.12, -9.6, W); for (const e of [1, -1]) b.tube([[e * 2.2, 1.3, -11.6], [e * 2.2, 4.1, -11.6]], 0.08, W, false);
  // open flybridge with a helm, seats and a radar arch
  b.box(3.6, 0.9, 0.12, 0, 6.6, 0.2, W); b.pane(new THREE.BoxGeometry(3.4, 0.5, 0.04).rotateX(-0.5).translate(0, 7.25, 0.12));
  b.box(3.2, 0.42, 0.6, 0, 6.35, -3.7, 0xe9e4d8);
  for (const e of [1, -1]) b.tube([[e * 2.0, 6.1, -4.0], [e * 1.8, 7.9, -4.5], [e * 1.1, 8.3, -4.6], [0, 8.35, -4.6]], 0.1, W);
  b.add(new THREE.SphereGeometry(0.42, 18, 12).translate(0.8, 8.75, -4.6), W); b.box(1.5, 0.12, 0.2, -0.5, 8.6, -4.6, 0xe4e6e6);
  rails(b, [[2.0, 2.55, 6.4], [1.35, 2.9, 9], [0.6, 3.15, 11.4], [0, 3.35, 12.7], [-0.6, 3.15, 11.4], [-1.35, 2.9, 9], [-2.0, 2.55, 6.4]], 0.75, 0xd8dcde, 0.03);
  b.box(4.6, 0.12, 1.4, 0, 0.32, -13.6, T); // swim platform
  for (const e of [1, -1]) b.box(0.7, 0.3, 1.9, e * 1.2, 2.1, -10.2, 0xe9e4d8);
  const f = assemble(b, [[-2.3, 5.2, 1.4], [2.3, 5.2, 1.4]]);
  f.size = 11;
  return f;
}

/** a 110 m container ship */
export function cargoShip(main: number, seed: number): Airframe {
  const b = new Body(), W = 0xeceae2;
  hull(b, [[-55, 7.6, 7.2, 2.5, 0.9], [-42, 8.9, 6.6, 5, 0.97], [0, 9, 6.4, 5.5, 0.98], [30, 8.8, 6.8, 5.5, 0.93], [45, 5.6, 8.6, 5, 0.66], [52, 2.3, 9.8, 3, 0.4], [56, 0.1, 10.5, 0.2, 0.2]], 0.9, { rail: main, side: main, bottom: 0x7a2420, deck: 0x5f6a66, inside: 0x5f6a66 }, 40);
  // accommodation block and bridge at the stern
  for (let i = 0; i < 4; i++) house(b, -50, -40, 6.6 - i * 0.25, 6 + i * 2.7, 8.6 + i * 2.7, W, [0.45, 0.72], 0);
  house(b, -48.6, -40.2, 8.6, 16.9, 19.6, W, [0.4, 0.85], -0.18);
  b.add(new THREE.CylinderGeometry(1.5, 1.8, 6, 18).translate(0, 19.5, -51.5), main); b.add(new THREE.CylinderGeometry(1.55, 1.55, 1.1, 18).translate(0, 21.2, -51.5), W);
  b.tube([[0, 19.6, -45], [0, 26, -45]], 0.18, W, false); b.box(3.4, 0.2, 0.3, 0, 23.6, -45, W);
  b.tube([[0, 9, 48], [0, 17, 48]], 0.2, W, false);
  // stacks of containers
  const cols = [0xa8322a, 0x2a5a8c, 0x2f7a4a, 0xc77a2a, 0x7a7f82, 0xd8d6cc, 0x8c2f5a, 0x245a5f];
  let n = seed * 9301 + 7;
  const R = () => (n = (n * 16807) % 2147483647) / 2147483647;
  for (let z = -33; z < 42; z += 6.35) for (let k = 0; k < 6; k++) {
    const x = (k - 2.5) * 2.5;
    if (z > 28 && Math.abs(x) > 5) continue;
    const top = 2 + Math.floor(R() * 3) - (z > 30 ? 1 : 0);
    for (let j = 0; j < top; j++) b.box(2.4, 2.55, 6.05, x, 7.1 + j * 2.6, z, cols[Math.floor(R() * cols.length)]);
  }
  const f = assemble(b, [[-8.7, 17.6, -41], [8.7, 17.6, -41]]);
  f.size = 34;
  return f;
}
