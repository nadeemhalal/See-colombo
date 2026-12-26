import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// The flyable aircraft, built in code: smooth lofted bodies, real wing sections, separate dark glass.
// Forward is +z, left is +x, the wheels or skids stand on y = 0. Generic types and liveries.

type G = THREE.BufferGeometry;
/** station along the body: z, centre height, half width, half height, squareness (2 = ellipse) */
type Station = [number, number, number, number, number?];
const C = (h: number) => new THREE.Color(h);

function finish(g: G, hex: number | THREE.Color): G {
  const out = g.index ? g.toNonIndexed() : g, c = hex instanceof THREE.Color ? hex : C(hex), n = out.getAttribute('position').count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  out.setAttribute('color', new THREE.BufferAttribute(a, 3));
  out.deleteAttribute('uv');
  return out;
}

export class Body {
  paint: G[] = [];
  glass: G[] = [];
  add(g: G, hex: number) { this.paint.push(finish(g, hex)); return this; }
  pane(g: G) { this.glass.push(finish(g, 0xffffff)); return this; }

  /** a smooth hull through the stations; pick(z, y, angle) gives each panel its colour, or null for glass */
  loft(st: Station[], pick: (z: number, y: number, a: number) => number | null, rings = 44, seg = 28) {
    const at = (i: number, k: number) => {
      const j = Math.max(0, Math.min(st.length - 2, i)), t = k, q = (n: number) => st[Math.max(0, Math.min(st.length - 1, n))], out: number[] = [];
      for (let c = 0; c < 5; c++) {
        const p0 = q(j - 1)[c] ?? 2, p1 = q(j)[c] ?? 2, p2 = q(j + 1)[c] ?? 2, p3 = q(j + 2)[c] ?? 2;
        // Catmull-Rom for the shape, straight steps along z
        out.push(c === 0 ? p1 + (p2 - p1) * t : 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t));
      }
      return out;
    };
    const P: THREE.Vector3[][] = [];
    for (let r = 0; r <= rings; r++) {
      const s = (r / rings) * (st.length - 1), i = Math.min(st.length - 2, Math.floor(s)), [z, cy, w, h, e] = at(i, s - i), row: THREE.Vector3[] = [];
      for (let k = 0; k < seg; k++) {
        const a = (k / seg) * Math.PI * 2, x = Math.sin(a), y = Math.cos(a), f = 2 / Math.max(1.6, e);
        row.push(new THREE.Vector3(Math.sign(x) * Math.pow(Math.abs(x), f) * Math.max(0.004, w), cy + Math.sign(y) * Math.pow(Math.abs(y), f) * Math.max(0.004, h), z));
      }
      P.push(row);
    }
    const N = P.map((row, r) => row.map((_, k) => {
      const u = P[Math.min(rings, r + 1)][k].clone().sub(P[Math.max(0, r - 1)][k]), v = row[(k + 1) % seg].clone().sub(row[(k + seg - 1) % seg]);
      const n = u.cross(v).normalize(), c = row[k].clone().setY(row[k].y - (row[0].y + row[seg / 2].y) / 2).setZ(0);
      return n.dot(c) < 0 ? n.negate() : n;
    }));
    const pos = { p: [] as number[], n: [] as number[], c: [] as number[] }, gl = { p: [] as number[], n: [] as number[], c: [] as number[] }, col = new THREE.Color();
    for (let r = 0; r < rings; r++) for (let k = 0; k < seg; k++) {
      const m = (k + 1) % seg, e1 = P[r][m].clone().sub(P[r][k]), e2 = P[r + 1][m].clone().sub(P[r][k]), flip = e1.cross(e2).dot(N[r][k]) < 0;
      const mix = (A: THREE.Vector3[][], s: number, t: number) => A[r][k].clone().lerp(A[r][m], t).lerp(A[r + 1][k].clone().lerp(A[r + 1][m], t), s);
      const colour = (s: number, t: number) => { const v = mix(P, s, t); return pick(v.z, v.y, ((k + t) / seg) * Math.PI * 2); };
      const emit = (s0: number, s1: number, t0: number, t1: number, hex: number | null) => {
        const o = hex === null ? gl : pos, q = [[s0, t0], [s0, t1], [s1, t1], [s1, t0]].map(([s, t]) => [mix(P, s, t), mix(N, s, t).normalize()]);
        col.setHex(hex ?? 0xffffff);
        for (const t of flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]) { const [v, n] = q[t]; o.p.push(v.x, v.y, v.z); o.n.push(n.x, n.y, n.z); o.c.push(col.r, col.g, col.b); }
      };
      // panels that a paint or window edge runs through are cut finer, so that the edge comes out clean
      const F = 6, first = colour(0.5, 0.5);
      if ([[0.05, 0.05], [0.05, 0.95], [0.95, 0.05], [0.95, 0.95]].every(([s, t]) => colour(s, t) === first)) emit(0, 1, 0, 1, first);
      else for (let i = 0; i < F; i++) for (let j = 0; j < F;) {
        // neighbours of one colour stay one piece
        const c = colour((i + 0.5) / F, (j + 0.5) / F);
        let e = j + 1;
        while (e < F && colour((i + 0.5) / F, (e + 0.5) / F) === c) e++;
        emit(i / F, (i + 1) / F, j / F, e / F, c);
        j = e;
      }
    }
    for (const [o, list] of [[pos, this.paint], [gl, this.glass]] as const) if (o.p.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(o.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(o.n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(o.c, 3));
      list.push(g);
    }
    return this;
  }

  /** a wing panel from root to tip: [x, y, z of the leading edge, chord, thickness]; upright = a fin */
  wing(a: [number, number, number, number, number], b: [number, number, number, number, number], hex: number, tip = hex) {
    const sect: [number, number][] = [];
    const M = 9;
    for (let i = 0; i <= M; i++) { const t = (1 - Math.cos((i / M) * Math.PI)) / 2; sect.push([t, 5 * (0.2969 * Math.sqrt(t) - 0.126 * t - 0.3516 * t * t + 0.2843 * t ** 3 - 0.1036 * t ** 4)]); }
    const loop = [...sect, ...sect.slice(1, -1).reverse().map(([t, y]): [number, number] => [t, -y])], n = loop.length;
    const up = Math.abs(b[1] - a[1]) > Math.abs(b[0] - a[0]);
    const pt = (s: number, [t, y]: [number, number]) => {
      const m = a.map((v, i) => v + (b[i] - v) * s), h = y * m[4];
      return new THREE.Vector3(m[0] + (up ? h : 0), m[1] + (up ? 0 : h), m[2] - t * m[3]);
    };
    const p: number[] = [], nr: number[] = [], c: number[] = [], S = 6, col = new THREE.Color(), centre = new THREE.Vector3();
    const put = (v: THREE.Vector3[], h: number) => {
      const f = v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0])).normalize(), mid = v[0].clone().add(v[1]).add(v[2]).divideScalar(3).sub(centre);
      const order = f.dot(mid) < 0 ? [v[0], v[2], v[1]] : v;
      if (f.dot(mid) < 0) f.negate();
      col.setHex(h);
      for (const q of order) { p.push(q.x, q.y, q.z); nr.push(f.x, f.y, f.z); c.push(col.r, col.g, col.b); }
    };
    for (let s = 0; s < S; s++) for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, A = pt(s / S, loop[i]), B = pt(s / S, loop[j]), D = pt((s + 1) / S, loop[j]), E = pt((s + 1) / S, loop[i]);
      centre.copy(pt((s + 0.5) / S, [0.4, 0]));
      const h = s === S - 1 ? tip : hex;
      put([A, B, D], h); put([A, D, E], h);
    }
    centre.copy(pt(0.9, [0.4, 0]));
    for (let i = 1; i + 1 < n; i++) put([pt(1, loop[0]), pt(1, loop[i]), pt(1, loop[i + 1])], tip);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nr, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    this.paint.push(g);
    return this;
  }
  tube(pts: [number, number, number][], r: number, hex: number, smooth = true) {
    const v = pts.map((q) => new THREE.Vector3(...q));
    if (smooth && v.length > 2) this.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(v), v.length * 6, r, 8), hex);
    else for (let i = 0; i + 1 < v.length; i++) {
      const L = v[i].distanceTo(v[i + 1]), g = new THREE.CylinderGeometry(r, r, L, 8);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v[i + 1].clone().sub(v[i]).normalize()));
      const m = v[i].clone().add(v[i + 1]).multiplyScalar(0.5);
      this.add(g.translate(m.x, m.y, m.z), hex);
    }
    return this;
  }
  wheel(x: number, z: number, r: number, w: number) {
    this.add(new THREE.TorusGeometry(r * 0.72, r * 0.28, 8, 18).rotateY(Math.PI / 2).scale(w / (r * 0.56), 1, 1).translate(x, r, z), 0x1a1b1c);
    this.add(new THREE.CylinderGeometry(r * 0.5, r * 0.5, w * 0.7, 14).rotateZ(Math.PI / 2).translate(x, r, z), 0xb8bcc0);
    return this;
  }
  box(w: number, h: number, l: number, x: number, y: number, z: number, hex: number) { return this.add(new THREE.BoxGeometry(w, h, l).translate(x, y, z), hex); }
}

export interface Airframe {
  group: THREE.Group;
  /** turning parts: [object, axis, share of full speed] */
  spinners: { o: THREE.Object3D; axis: 'x' | 'y' | 'z'; k: number }[];
  /** smeared discs shown instead of blades at speed */
  discs: THREE.Mesh[];
  blades: THREE.Object3D[];
  flame: THREE.Mesh | null;
  paint: THREE.MeshStandardMaterial;
  /** points that must stay clear of buildings, in the aircraft's own space */
  probes: [number, number, number][];
  size: number;
}

const glassMat = new THREE.MeshStandardMaterial({ color: 0x0f1a20, roughness: 0.07, metalness: 0.55 });
const discMat = new THREE.MeshBasicMaterial({ color: 0x2a2c2e, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide });
const red = new THREE.MeshBasicMaterial({ color: 0xff2a20 }), green = new THREE.MeshBasicMaterial({ color: 0x24ff4c });

export function assemble(b: Body, lights: [number, number, number][]): Airframe {
  const group = new THREE.Group(), paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.15 });
  const merge = (l: G[]) => mergeGeometries(l.map((g) => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k); return g; }))!;
  const m = new THREE.Mesh(merge(b.paint), paint);
  m.castShadow = m.receiveShadow = true;
  group.add(m);
  if (b.glass.length) { const g = new THREE.Mesh(merge(b.glass), glassMat); g.castShadow = true; group.add(g); }
  lights.forEach((p, i) => { const l = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), i % 2 ? green : red); l.position.set(...p); group.add(l); });
  return { group, spinners: [], discs: [], blades: [], flame: null, paint, probes: [], size: 4 };
}
/** blades on a hub, plus the disc they blur into */
function rotor(f: Airframe, at: [number, number, number], axis: 'x' | 'y' | 'z', n: number, r: number, chord: number, k: number, hex: number) {
  const hold = new THREE.Group(), blades = new THREE.Group(), body = new Body();
  for (let i = 0; i < n; i++) {
    const g = new THREE.BoxGeometry(r * 0.94, chord * 0.12, chord, 6, 1, 1).translate(r * 0.53, 0, 0), p = g.getAttribute('position') as THREE.BufferAttribute;
    // a little droop, and a yellow tip
    for (let v = 0; v < p.count; v++) p.setY(v, p.getY(v) - (axis === 'y' ? 0.012 : 0) * p.getX(v) ** 2 * 0.35);
    body.add(g.rotateY((i / n) * Math.PI * 2), hex);
    body.add(new THREE.BoxGeometry(r * 0.05, chord * 0.14, chord * 1.02).translate(r * 0.98, axis === 'y' ? -0.0042 * r * r : 0, 0).rotateY((i / n) * Math.PI * 2), 0xe2b21c);
  }
  body.add(new THREE.CylinderGeometry(chord * 0.7, chord * 0.8, chord * 0.7, 12), 0x55595d);
  const mesh = new THREE.Mesh(mergeGeometries(body.paint)!, f.paint);
  mesh.castShadow = true;
  blades.add(mesh);
  const disc = new THREE.Mesh(new THREE.RingGeometry(r * 0.08, r, 40).rotateX(-Math.PI / 2), discMat);
  disc.visible = false;
  hold.add(blades, disc);
  hold.position.set(...at);
  if (axis === 'x') hold.rotation.z = Math.PI / 2; else if (axis === 'z') hold.rotation.x = Math.PI / 2;
  f.group.add(hold);
  f.spinners.push({ o: blades, axis: 'y', k });
  f.discs.push(disc); f.blades.push(blades);
}

/** a five-seat turbine helicopter on skids */
export function helicopter(main: number, stripe: number): Airframe {
  const b = new Body();
  b.loft([[2.35, 0.98, 0.02, 0.02], [2.2, 1.02, 0.34, 0.28], [1.75, 1.18, 0.6, 0.56], [1.1, 1.32, 0.76, 0.8, 2.3], [0.2, 1.36, 0.8, 0.88, 2.5], [-0.7, 1.38, 0.76, 0.84, 2.4], [-1.35, 1.52, 0.56, 0.62], [-2.0, 1.72, 0.32, 0.36], [-2.7, 1.8, 0.23, 0.26], [-6.6, 1.98, 0.13, 0.15], [-6.75, 1.98, 0.02, 0.02]],
    (z, y, a) => {
      const side = a > 0.62 && a < 5.66;
      // windscreen, chin windows and the side windows between the door posts
      if (z > 0.72 && z < 2.14 && y > 1.12 && y < 1.98 && !(Math.min(a, 6.283 - a) < 0.09)) return null;
      if (z > 1.5 && z < 2.05 && y > 0.72 && y < 0.92) return null;
      if (side && y > 1.4 && y < 1.98 && ((z < 0.6 && z > -0.1) || (z < -0.24 && z > -0.95))) return null;
      return y < 1.12 && z > -1.7 ? stripe : z < -2.2 && z > -3.1 ? stripe : main;
    }, 88, 40);
  // engine housing on the roof, with intakes and exhaust
  b.loft([[0.95, 2.18, 0.03, 0.02], [0.7, 2.26, 0.3, 0.14], [0.1, 2.36, 0.42, 0.26], [-0.9, 2.32, 0.4, 0.26], [-1.6, 2.2, 0.24, 0.16], [-2.0, 2.1, 0.04, 0.03]], () => main, 26, 20);
  for (const s of [1, -1]) {
    b.add(new THREE.CylinderGeometry(0.1, 0.12, 0.4, 14, 1, true).rotateX(-1.1).translate(s * 0.2, 2.42, -1.35), 0x3a3c3e);
    b.box(0.03, 0.2, 0.44, s * 0.415, 2.36, 0.05, 0x26282a);
    // skids: long tubes turned up in front, two hoops
    b.tube([[s * 1.0, 0.42, 2.0], [s * 1.0, 0.12, 1.72], [s * 1.0, 0.055, 1.3], [s * 1.0, 0.055, -0.4], [s * 1.0, 0.055, -1.3]], 0.05, 0x3b3f43);
    for (const z of [0.95, -0.75]) b.tube([[s * 0.35, 0.62, z], [s * 0.78, 0.46, z], [s * 1.0, 0.08, z]], 0.042, 0x3b3f43);
    b.box(0.22, 0.03, 1.0, s * 0.92, 0.36, 0.1, 0x2a2c2e); // step
    b.box(0.02, 0.03, 0.16, s * 0.8, 1.3, -0.2, 0xd0d3d6); // door handle
    b.wing([s * 0.12, 1.92, -4.75, 0.5, 0.06], [s * 1.1, 1.92, -4.85, 0.38, 0.045], main, stripe);
  }
  b.tube([[0, 2.55, -0.15], [0, 3.0, -0.15]], 0.07, 0x7a7e82, false);
  b.wing([0, 2.0, -6.1, 0.75, 0.09], [0, 3.05, -6.75, 0.5, 0.06], stripe, main);
  b.wing([0, 1.95, -6.1, 0.65, 0.08], [0, 1.2, -6.55, 0.4, 0.06], stripe, main);
  b.tube([[0, 1.95, -6.5], [0, 1.12, -6.85]], 0.025, 0x3b3f43, false);
  const f = assemble(b, [[1.12, 1.92, -5.0], [-1.12, 1.92, -5.0]]);
  rotor(f, [0, 3.02, -0.15], 'y', 3, 5.2, 0.3, 1, 0x2f3235);
  rotor(f, [-0.2, 2.02, -6.45], 'x', 2, 0.85, 0.14, 3.4, 0x2f3235);
  f.probes = [[0, 1.3, 2.4], [0, 2, -6.8], [5.2, 3, -0.1], [-5.2, 3, -0.1], [0, 3, 5], [0, 3.2, -5], [0, 0.4, 0]];
  f.size = 4.2;
  return f;
}

/** a four-seat single-engine high-wing aeroplane */
export function lightPlane(main: number, stripe: number): Airframe {
  const b = new Body();
  b.loft([[2.55, 1.32, 0.16, 0.16], [2.4, 1.32, 0.36, 0.32], [1.9, 1.32, 0.5, 0.44, 2.6], [1.1, 1.36, 0.55, 0.52, 2.8], [0.55, 1.56, 0.57, 0.72, 2.8], [-0.4, 1.58, 0.57, 0.74, 2.9], [-1.4, 1.52, 0.5, 0.6, 2.5], [-2.8, 1.5, 0.3, 0.36], [-4.6, 1.56, 0.12, 0.18], [-5.1, 1.6, 0.03, 0.08]],
    (z, y, a) => {
      const top = Math.min(a, 6.283 - a);
      if (z < 1.12 && z > 0.42 && y > 1.72 && top < 1.35) return null; // windscreen
      if (top > 0.66 && top < 1.5 && y > 1.66 && y < 2.16 && ((z < 0.34 && z > -0.5) || (z < -0.62 && z > -1.35))) return null;
      return y > 1.2 && y < 1.4 && z < 2.3 ? stripe : y < 0.98 ? stripe : main;
    }, 84, 36);
  for (const s of [1, -1]) {
    b.wing([s * 0.3, 2.3, 0.75, 1.55, 0.2], [s * 3.2, 2.33, 0.75, 1.55, 0.19], main);
    b.wing([s * 3.2, 2.33, 0.75, 1.55, 0.19], [s * 5.5, 2.42, 0.6, 1.1, 0.12], main, stripe);
    b.tube([[s * 0.52, 0.98, 0.25], [s * 2.6, 2.24, 0.15]], 0.045, main, false); // strut
    b.wing([s * 0.1, 1.68, -4.25, 0.95, 0.09], [s * 1.7, 1.68, -4.45, 0.62, 0.06], main, stripe);
    b.tube([[s * 0.4, 0.95, -0.1], [s * 0.95, 0.5, -0.12], [s * 1.18, 0.24, -0.12]], 0.05, 0xd8dadb);
    b.wheel(s * 1.24, -0.12, 0.23, 0.15);
  }
  b.wing([0, 1.7, -3.9, 1.35, 0.11], [0, 3.05, -4.75, 0.7, 0.07], main, stripe);
  b.tube([[0, 1.0, 1.75], [0, 0.22, 1.9]], 0.04, 0xb8bcc0, false); b.wheel(0, 1.9, 0.19, 0.12);
  b.add(new THREE.SphereGeometry(0.17, 16, 10).scale(1, 1, 1.5).translate(0, 1.32, 2.62), stripe);
  for (const s of [1, -1]) b.box(0.2, 0.12, 0.05, s * 0.2, 1.42, 2.47, 0x1c1d1e);
  b.tube([[0.18, 0.86, 1.6], [0.18, 0.72, 1.35]], 0.04, 0x4a4c4e, false);
  const f = assemble(b, [[5.5, 2.43, 0.3], [-5.5, 2.43, 0.3]]);
  rotor(f, [0, 1.32, 2.72], 'z', 2, 0.95, 0.16, 2.4, 0x2a2c2e);
  f.probes = [[0, 1.3, 2.8], [5.5, 2.4, 0], [-5.5, 2.4, 0], [0, 2.8, -5], [0, 0.5, 0]];
  f.size = 4.4;
  return f;
}

/** a delta-winged fighter */
export function jet(main: number, dark: number): Airframe {
  const b = new Body();
  b.loft([[8.1, 1.92, 0.015, 0.015], [7.4, 1.92, 0.13, 0.13], [6.2, 1.95, 0.3, 0.32], [4.8, 2.02, 0.44, 0.5], [3.4, 2.05, 0.6, 0.58, 2.2], [1.8, 2.02, 0.92, 0.6, 2.8], [-1, 2.0, 0.95, 0.62, 2.7], [-3.5, 2.0, 0.78, 0.66, 2.3], [-5.6, 2.0, 0.6, 0.6], [-6.3, 2.0, 0.52, 0.52]],
    (z, y) => (z > 7.2 ? 0x2b2f33 : y > 2.36 && z > -2 && z < 4.8 ? dark : Math.sin(z * 1.3 + y * 2.1) + Math.sin(z * 0.6 - y * 3) > 0.85 ? dark : main), 70, 32);
  // canopy
  b.loft([[5.3, 2.36, 0.03, 0.02], [4.7, 2.5, 0.24, 0.2], [3.9, 2.62, 0.33, 0.36], [3.1, 2.66, 0.33, 0.38], [2.4, 2.62, 0.26, 0.26]], (z) => (Math.abs(z - 4.35) < 0.05 ? dark : null), 30, 20);
  b.loft([[2.6, 2.6, 0.27, 0.28], [1.4, 2.62, 0.3, 0.2], [-1.5, 2.56, 0.24, 0.12], [-3.2, 2.5, 0.05, 0.05]], () => dark, 18, 16); // spine
  for (const s of [1, -1]) {
    b.loft([[2.75, 2.02, 0.2, 0.36, 3], [2.0, 2.02, 0.27, 0.42, 3], [0.4, 2.0, 0.2, 0.4, 3], [-1, 2.0, 0.05, 0.2]].map((q) => q as Station), () => main, 14, 16);
    const last = b.paint[b.paint.length - 1];
    last.translate(s * 0.86, 0, 0);
    b.box(0.3, 0.56, 0.06, s * 0.88, 2.02, 2.76, 0x101214); // intake mouth
    b.wing([s * 0.6, 1.82, 1.9, 6.3, 0.26], [s * 4.1, 1.76, -3.0, 0.9, 0.05], main, dark); // delta wing
    b.wing([s * 0.5, 2.3, 3.0, 1.35, 0.09], [s * 1.75, 2.34, 2.0, 0.45, 0.035], dark); // canards
    b.tube([[s * 0.95, 1.6, -1.6], [s * 1.3, 0.5, -1.7]], 0.06, 0xc8ccd0, false); b.wheel(s * 1.36, -1.7, 0.36, 0.22);
    b.loft([[1.2, 1.32, 0.02, 0.02], [0.7, 1.32, 0.1, 0.1], [-1.4, 1.32, 0.1, 0.1], [-1.9, 1.32, 0.03, 0.03]], () => 0xd8d9d4, 12, 12);
    b.paint[b.paint.length - 1].translate(s * 2.4, 0, -1.2);
    b.box(0.05, 0.3, 0.9, s * 2.4, 1.58, -1.4, dark);
  }
  b.wing([0, 2.45, -2.2, 3.6, 0.2], [0, 4.4, -5.3, 1.15, 0.06], main, dark);
  b.tube([[0, 1.55, 4.0], [0, 0.4, 4.1]], 0.05, 0xc8ccd0, false); b.wheel(0, 4.1, 0.28, 0.17);
  b.tube([[0, 1.92, 8.0], [0, 1.92, 8.9]], 0.018, 0x55595d, false);
  b.add(new THREE.CylinderGeometry(0.5, 0.42, 0.75, 24, 1, true).rotateX(-Math.PI / 2).translate(0, 2, -6.6), 0x2e3032);
  b.add(new THREE.CylinderGeometry(0.47, 0.4, 0.74, 24, 1, true).rotateX(-Math.PI / 2).scale(-1, 1, 1).translate(0, 2, -6.6), 0x17181a);
  b.add(new THREE.CircleGeometry(0.46, 24).rotateY(Math.PI).translate(0, 2, -6.45), 0x0c0d0e);
  const f = assemble(b, [[4.1, 1.76, -3.4], [-4.1, 1.76, -3.4]]);
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.4, 3.4, 18, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -1.7), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.5, 0.6), transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  flame.position.set(0, 2, -6.7);
  flame.scale.setScalar(0.001);
  f.group.add(flame);
  f.flame = flame;
  f.probes = [[0, 1.9, 8.2], [4.1, 1.8, -3], [-4.1, 1.8, -3], [0, 4.2, -5.8], [0, 1.2, 0]];
  f.size = 6.5;
  return f;
}
