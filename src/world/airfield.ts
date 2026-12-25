import * as THREE from 'three';
import type { CityData } from '../types';
import type { Collision } from './collision';
import { isLand, type LandMask } from './landmask';
import { frame, box, solidBuilder } from './towerKit';
import { MeshBuilder, flatPolygon } from './geom';

// Somewhere to take off from: a made-up airstrip on the empty land of Port City, and helipads on the
// towers, at the Lotus Tower and on Galle Face Green.

const Z = 440, X0 = -1890, X1 = -1030, HALF = 15; // runway, west to east
export const AIRFIELD = { x: -1052, z: 492 };

/** Call right after loading the city, before the trees are planted. */
export function prepareAirfield(city: CityData) {
  const t = city.trees, keep: number[] = [];
  // nothing tall under the approach from the sea either
  const approach = (x: number, z: number) => x > X0 - 400 && x < X0 && Math.abs(z - Z) < 45;
  for (let i = 0; i < t.length; i += 4) if (!approach(t[i], t[i + 1]) && !(t[i] > X0 - 40 && t[i] < X1 + 45 && t[i + 1] > Z - 32 && t[i + 1] < Z + 118)) keep.push(t[i], t[i + 1], t[i + 2], t[i + 3]);
  city.trees = keep;
  city.landmarks.push({ id: 'airfield', n: 'Port City Airstrip', info: 'Made up for this game: planes, jets and a helicopter, free to fly.', x: AIRFIELD.x, z: AIRFIELD.z, osm: false } as CityData['landmarks'][number]);
}

export interface Pad { name: string; x: number; y: number; z: number; heading: number }

function padTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#46525a'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${i % 2 ? 255 : 0},${i % 2 ? 255 : 0},${i % 2 ? 255 : 0},0.035)`; g.fillRect((i * 71) % 256, (i * 137 + (i >> 8) * 31) % 256, 3, 3); }
  g.strokeStyle = '#e8c23a'; g.lineWidth = 7; g.beginPath(); g.arc(128, 128, 108, 0, 7); g.stroke();
  g.strokeStyle = '#f2f2ee'; g.lineWidth = 5; g.beginPath(); g.arc(128, 128, 122, 0, 7); g.stroke();
  g.fillStyle = '#f2f2ee';
  g.fillRect(88, 78, 18, 100); g.fillRect(150, 78, 18, 100); g.fillRect(100, 119, 56, 18);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export class Airfield {
  group = new THREE.Group();
  pads: Pad[] = [];
  private lamps: THREE.MeshBasicMaterial;
  private sock = new THREE.Group();
  private t = 0;

  constructor(city: CityData, collision: Collision, mask: LandMask) {
    this.group.name = 'airfield';
    const has = (n: string) => city.buildings.some((b) => b.n === n), find = (id: string) => city.landmarks.find((l) => l.id === id);
    const R = 6.5;
    /** the nearest open spot on the ground to (x, z) */
    const open = (x: number, z: number, from: number) => {
      for (let d = from; d < 140; d += 4) for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
        let ok = true;
        for (let i = 0; ok && i < 25; i++) {
          const r = i ? (i < 9 ? 4 : 8.5) : 0, b = i * 0.785, q = { x: px + Math.cos(b) * r, z: pz + Math.sin(b) * r }, sx = q.x, sz = q.z;
          if (!isLand(mask, q.x, q.z)) { ok = false; break; }
          collision.resolve(q, 1.6, 0.2);
          if (q.x !== sx || q.z !== sz) ok = false;
          for (const r2 of this.nearRoads(city, px, pz)) if (Math.hypot(r2[0] - sx, r2[1] - sz) < r2[2] / 2 + 1) ok = false;
        }
        if (ok) return { x: px, z: pz };
      }
      return null;
    };
    const roof = (name: string, x: number, y: number, z: number, heading: number) => this.pads.push({ name, x, y, z, heading });
    const gf = find('gallefacegreen'), lotus = find('lotus');
    const g = gf && open(gf.x, gf.z, 18), l = lotus && open(lotus.x - 70, lotus.z - 36, 0);
    if (g) roof('Galle Face Green', g.x, 0, g.z, 0);
    if (l) roof('Lotus Tower', l.x, 0, l.z, 0.6);
    if (has('One Galle Face')) roof('One Galle Face', 205.4, 28, 772.1, -1.9);
    if (has('Shangri-La Hotel Colombo')) roof('Shangri-La', 182.3, 134, 698.2, -1.9);
    if (has('Altair Building')) roof('Altair', 1340.9, 236, 1727.6, 2.6);
    if (has('Cinnamon Life at City of Dreams')) roof('Cinnamon Life', 571.9, 140, 1051.2, -1.4);
    if (find('altair') && city.buildings.some((b) => b.model && /^sapphire/i.test(b.n ?? ''))) roof('ITC Ratnadipa', 272.8, 135.6, 1028.9, -1.8);
    roof('Port City Airstrip', -1112, 0, 494, Math.PI);

    const tex = padTexture(), lay = (m: THREE.Material) => { m.polygonOffset = true; m.polygonOffsetFactor = -3; m.polygonOffsetUnits = -3; return m; };
    const padMat = lay(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 })), circle = new THREE.CircleGeometry(R, 48).rotateX(-Math.PI / 2);
    this.lamps = new THREE.MeshBasicMaterial({ color: 0x9fffb0 });
    const N = 12, dots = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.09, 0.12, 0.1, 8), this.lamps, this.pads.length * N + 100), m4 = new THREE.Matrix4();
    let n = 0;
    for (const p of this.pads) {
      const m = new THREE.Mesh(circle, padMat);
      m.position.set(p.x, p.y + (p.y ? 0.06 : 0.075), p.z);
      m.rotation.y = p.heading;
      m.receiveShadow = true;
      this.group.add(m);
      for (let i = 0; i < N; i++) dots.setMatrixAt(n++, m4.makeTranslation(p.x + Math.cos((i / N) * Math.PI * 2) * (R - 0.1), p.y + 0.12, p.z + Math.sin((i / N) * Math.PI * 2) * (R - 0.1)));
    }

    // ---- the airstrip
    const C = (h: number) => new THREE.Color(h), flat = new MeshBuilder(true), paint = new MeshBuilder(true), solid = solidBuilder();
    const rect = (mb: MeshBuilder, x0: number, x1: number, z0: number, z1: number, y: number, c: THREE.Color) => flatPolygon(mb, [x0, z0, x1, z0, x1, z1, x0, z1], undefined, y, c);
    const tar = C(0x3b3d40), old = C(0x55575a), white = C(0xe9e9e4), yellow = C(0xd9b23a);
    rect(flat, X0, X1, Z - HALF, Z + HALF, 0.05, tar);
    rect(flat, -1140, -1004, Z + 34, Z + 84, 0.05, old); // apron
    for (const x of [-1130, -1050]) rect(flat, x - 8, x + 8, Z + HALF, Z + 34, 0.05, old);
    for (let x = X0 + 90; x < X1 - 90; x += 50) rect(paint, x, x + 28, Z - 0.45, Z + 0.45, 0.065, white);
    for (const s of [-1, 1]) { rect(paint, X0 + 4, X1 - 4, Z + s * (HALF - 0.9) - 0.25, Z + s * (HALF - 0.9) + 0.25, 0.065, white); for (const x of [X0 + 8, X1 - 34]) for (let k = 1; k < 6; k++) rect(paint, x, x + 26, Z + s * (k * 2.4) - 0.7, Z + s * (k * 2.4) + 0.7, 0.065, white); }
    for (const x of [X0 + 130, X1 - 160]) for (const s of [-1, 1]) rect(paint, x, x + 30, Z + s * 5 - 1.4, Z + s * 5 + 1.4, 0.065, white);
    for (const x of [-1130, -1050]) rect(paint, x - 0.15, x + 0.15, Z + HALF, Z + 52, 0.065, yellow);
    rect(paint, -1130, -1050, Z + 51.85, Z + 52.15, 0.065, yellow);
    for (let i = 0; i <= 24; i++) for (const s of [-1, 1]) dots.setMatrixAt(n++, m4.makeTranslation(X0 + ((X1 - X0) * i) / 24, 0.15, Z + s * (HALF + 0.8)));
    dots.count = n;
    dots.frustumCulled = false;

    // hangar with a curved roof, open to the south... the apron side
    const f = frame(-1072, Z + 88, 1, 0, 0, 1), wall = C(0xc9ccca), dark = C(0x6d7478), HW = 17, HD = 22, EAVE = 6, SEG = 14;
    box(solid, f, -HW, -HW + 0.3, 0, EAVE, 0, HD, wall); box(solid, f, HW - 0.3, HW, 0, EAVE, 0, HD, wall); box(solid, f, -HW, HW, 0, EAVE, HD - 0.3, HD, wall);
    const arc = (i: number) => { const a = (i / SEG) * Math.PI; return [-Math.cos(a) * HW, EAVE + Math.sin(a) * 4.2] as const; };
    for (let i = 0; i < SEG; i++) {
      const [u0, y0] = arc(i), [u1, y1] = arc(i + 1), L = Math.hypot(u1 - u0, y1 - y0), nx = -(y1 - y0) / L, ny = (u1 - u0) / L;
      for (const s of [1, -1]) {
        const b = solid.count, o = s > 0 ? 0.12 : 0;
        for (const [u, y, d] of [[u0, y0, -0.6], [u1, y1, -0.6], [u1, y1, HD], [u0, y0, HD]]) solid.vert(f.ox + u, y + o, f.oz + d, nx * s, ny * s, 0, i % 2 ? C(0x8f9a9e) : C(0x98a3a7));
        solid.triFacing(b, b + 1, b + 2, nx * s, ny * s, 0); solid.triFacing(b, b + 2, b + 3, nx * s, ny * s, 0);
      }
      const b = solid.count;
      for (const [u, y] of [[u0, EAVE], [u1, EAVE], [u1, y1], [u0, y0]]) solid.vert(f.ox + u, y, f.oz + HD - 0.1, 0, 0, -1, wall);
      solid.idx.push(b, b + 1, b + 2, b, b + 2, b + 3, b, b + 2, b + 1, b, b + 3, b + 2);
      const t = solid.count;
      for (const [u, y] of [[u0, y0 - 0.55], [u1, y1 - 0.55], [u1, y1 + 0.12], [u0, y0 + 0.12]]) solid.vert(f.ox + u, y, f.oz - 0.62, 0, 0, -1, dark);
      solid.triFacing(t, t + 1, t + 2, 0, 0, -1); solid.triFacing(t, t + 2, t + 3, 0, 0, -1);
    }
    box(solid, f, -HW + 0.3, HW - 0.3, 0, 0.11, 0, HD, C(0x7c7f80));
    for (const [u0, u1, h, c] of [[-14, -11, 1, 0x8a2b22], [-10.5, -9, 1.6, 0x33475a], [9, 14, 0.9, 0x5b6a4a]] as const) box(solid, f, u0, u1, 0.1, h, HD - 2, HD - 0.6, C(c));
    // office with a glass lookout, and a wind sock
    const o = frame(-1026, Z + 90, 1, 0, 0, 1);
    box(solid, o, -8, 8, 0, 3.6, 0, 9, C(0xdedbd2)); box(solid, o, -8.4, 8.4, 3.6, 3.9, -0.8, 9.4, C(0x8d8f8e));
    for (let u = -7; u < 7; u += 2.4) box(solid, o, u, u + 1.8, 1, 2.6, -0.06, 0, u > -1 && u < 1 ? C(0x5a4632) : C(0x27343a));
    box(solid, o, 1, 6, 3.9, 6.4, 2, 7, C(0xdedbd2)); box(solid, o, 0.6, 6.4, 6.4, 8.2, 1.6, 7.4, C(0x1f2e34)); box(solid, o, 0.2, 6.8, 8.2, 8.5, 1.2, 7.8, C(0x8d8f8e));
    box(solid, frame(-1010, Z + 24, 1, 0, 0, 1), -0.06, 0.06, 0, 6, -0.06, 0.06, C(0xd8d8d4));
    const wall_ = (u0: number, u1: number, d0: number, d1: number, h: number, q = f) => collision.addPolygon([q.ox + u0, q.oz + d0, q.ox + u1, q.oz + d0, q.ox + u1, q.oz + d1, q.ox + u0, q.oz + d1], undefined, h);
    wall_(-HW, -HW + 0.3, 0, HD, 8); wall_(HW - 0.3, HW, 0, HD, 8); wall_(-HW, HW, HD - 0.3, HD, 8); wall_(-8, 8, 0, 9, 3.9, o); wall_(0.6, 6.4, 1.6, 7.4, 8.5, o);
    for (const x of [[-14, -11], [-10.5, -9], [9, 14]]) wall_(x[0], x[1], HD - 2, HD - 0.6, 1.5);
    const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.2, 2.6, 12, 4, true).rotateZ(Math.PI / 2).translate(1.4, 0, 0), new THREE.MeshStandardMaterial({ color: 0xe8642c, side: THREE.DoubleSide, roughness: 0.9 }));
    this.sock.add(sock); this.sock.position.set(-1010, 5.8, Z + 24);

    const std = (o2: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ vertexColors: true, ...o2 });
    for (const [mb, m, sh] of [[flat, lay(std({ roughness: 0.95 })), false], [paint, lay(std({ roughness: 0.8 })), false], [solid, std({ roughness: 0.75 }), true]] as const) {
      const mesh = new THREE.Mesh(mb.build(), m);
      mesh.castShadow = sh; mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    this.group.add(dots, this.sock);
  }

  private nearRoads(city: CityData, x: number, z: number): [number, number, number][] {
    const out: [number, number, number][] = [];
    for (const r of city.roads) {
      if (r.t > 6) continue;
      for (let i = 0; i + 3 < r.p.length; i += 2) {
        const ax = r.p[i], az = r.p[i + 1], ex = r.p[i + 2] - ax, ez = r.p[i + 3] - az, t = THREE.MathUtils.clamp(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1), 0, 1), px = ax + ex * t, pz = az + ez * t;
        if (Math.hypot(px - x, pz - z) < 24) out.push([px, pz, r.w]);
      }
    }
    return out;
  }

  update(dt: number, night: number) {
    this.t += dt;
    this.lamps.color.setRGB(0.25 + night * 0.6, 0.6 + night * 1.6, 0.35 + night * 0.8);
    this.sock.rotation.set(0, 0.5 + 0.25 * Math.sin(this.t * 0.4), -0.18 + 0.05 * Math.sin(this.t * 2.3));
  }
}

/** A fireball and a column of smoke. Built once and kept in the scene, so the first one costs nothing. */
export class Blast {
  group = new THREE.Group();
  private bits: { s: THREE.Sprite; v: THREE.Vector3; life: number; age: number; smoke: boolean; size: number }[] = [];

  constructor() {
    this.group.name = 'blast';
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!, r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.45, 'rgba(255,255,255,0.55)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    const map = new THREE.CanvasTexture(c);
    for (let i = 0; i < 46; i++) {
      const smoke = i >= 20, s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, opacity: 0, blending: smoke ? THREE.NormalBlending : THREE.AdditiveBlending }));
      s.scale.setScalar(0.01);
      this.group.add(s);
      this.bits.push({ s, v: new THREE.Vector3(), life: 0, age: 0, smoke, size: 1 });
    }
  }
  fire(at: THREE.Vector3, size: number) {
    const R = () => Math.random() - 0.5;
    this.bits.forEach((b, i) => {
      b.age = b.smoke ? -(i - 20) * 0.22 : -Math.random() * 0.12;
      b.life = b.smoke ? 3.6 + Math.random() * 2 : 0.5 + Math.random() * 0.6;
      b.size = size * (b.smoke ? 0.9 : 0.75) * (0.7 + Math.random() * 0.7);
      b.s.position.set(at.x + R() * size * 0.5, at.y + 0.8 + Math.random(), at.z + R() * size * 0.5);
      b.v.set(R() * (b.smoke ? 1.4 : size * 1.6), b.smoke ? 3 + Math.random() * 2 : Math.random() * size, R() * (b.smoke ? 1.4 : size * 1.6));
    });
  }
  update(dt: number) {
    for (const b of this.bits) {
      const m = b.s.material;
      if (b.life <= 0) { m.opacity = 0; b.s.visible = false; continue; }
      b.age += dt;
      const t = b.age / b.life;
      b.s.visible = t > 0;
      if (t >= 1) { b.life = 0; continue; }
      if (t <= 0) continue;
      b.s.position.addScaledVector(b.v, dt);
      b.s.scale.setScalar(b.size * (0.5 + t * (b.smoke ? 2.4 : 1.4)));
      if (b.smoke) { m.color.setScalar(0.03 + 0.09 * t); m.opacity = 0.6 * Math.min(1, t * 6) * (1 - t); }
      else { m.color.setRGB(4 * (1 - t * 0.5), 1.9 * (1 - t), 0.5 * (1 - t) ** 2); m.opacity = 1 - t; }
    }
  }
}
