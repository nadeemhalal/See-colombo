import * as THREE from 'three';
import type { Input } from './input';
import type { CityData } from '../types';
import type { Collision } from '../world/collision';
import { isLand, type LandMask } from '../world/landmask';
import type { Airframe } from './aircraftModels';
import { cargoShip, fishingBoat, motorYacht, sailBoat, speedBoat } from './boatModels';

// Boats to sail, and the shipping out at sea. W and S set the engine, A and D the rudder. They are heavy:
// they gather way slowly, lean in turns, ride up at speed and stop hard against the shore.

export type BoatKind = 'speed' | 'fishing' | 'sail' | 'yacht' | 'ship';
interface Spec { label: string; make: (a: number, b: number) => Airframe; half: number; beam: number; max: number; back: number; accel: number; turn: number; lean: number; plane: number; bob: number; helm: [number, number, number]; horn: string; tone: number }
const SPEC: Record<BoatKind, Spec> = {
  speed: { label: 'speedboat', make: speedBoat, half: 3.5, beam: 1.2, max: 24, back: 4, accel: 5, turn: 0.95, lean: 0.4, plane: 0.09, bob: 1, helm: [0.5, 0.35, 0.05], horn: 'boat', tone: 1.1 },
  fishing: { label: 'fishing boat', make: fishingBoat, half: 4, beam: 0.95, max: 11, back: 3, accel: 2.4, turn: 0.75, lean: 0.16, plane: 0.045, bob: 1.1, helm: [0, 0.28, -2.9], horn: 'boat', tone: 0.8 },
  sail: { label: 'sailing yacht', make: sailBoat, half: 5.8, beam: 1.9, max: 9, back: 2, accel: 1, turn: 0.42, lean: 0.2, plane: 0, bob: 0.7, helm: [0, 0.97, -4.1], horn: 'boat', tone: 0 },
  yacht: { label: 'motor yacht', make: motorYacht, half: 13, beam: 3.1, max: 17, back: 4, accel: 1.7, turn: 0.3, lean: 0.07, plane: 0.025, bob: 0.35, helm: [0, 6.15, -0.6], horn: 'yacht', tone: 0.6 },
  ship: { label: 'cargo ship', make: cargoShip, half: 55, beam: 9, max: 12, back: 3, accel: 0.55, turn: 0.075, lean: 0.015, plane: 0, bob: 0.08, helm: [8.2, 16.95, -40.6], horn: 'ship', tone: 0.35 },
};
export const SEA = -0.4;

/** patches of foam with holes in them, tiling both ways */
function foamTexture() {
  const N = 128, c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d')!;
  let n = 77;
  const R = () => (n = (n * 16807) % 2147483647) / 2147483647;
  g.fillStyle = '#444'; g.fillRect(0, 0, N, N);
  for (let i = 0; i < 420; i++) {
    const x = R() * N, y = R() * N, r = 2 + R() * 7, v = R() < 0.6 ? 255 : 20;
    for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) {
      const q = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      q.addColorStop(0, `rgba(${v},${v},${v},0.55)`); q.addColorStop(1, `rgba(${v},${v},${v},0)`);
      g.fillStyle = q; g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** foam left behind: a ribbon that widens and fades */
class Wake {
  static material: THREE.MeshBasicMaterial | null = null;
  mesh: THREE.Mesh;
  /** any foam to draw */
  live = false;
  private pts: { x: number; z: number; h: number; k: number; t: number; s: number }[] = [];
  private pos = new Float32Array(48 * 4 * 3);
  private col = new Float32Array(48 * 4 * 4);
  private uv = new Float32Array(48 * 4 * 2);
  private s = 0;
  constructor(private beam: number, private gap: number) {
    const g = new THREE.BufferGeometry(), idx: number[] = [];
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2).setUsage(THREE.DynamicDrawUsage));
    for (let i = 0; i < 47; i++) for (let k = 0; k < 3; k++) { const a = i * 4 + k, b = a + 4; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    g.setIndex(idx);
    Wake.material ??= new THREE.MeshBasicMaterial({ vertexColors: true, alphaMap: foamTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(g, Wake.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }
  clear() { this.pts.length = 0; this.write(0, 1); }
  /** x, z: the stern; k: how hard the water is churned, 0..1; light: how bright the sky is */
  update(dt: number, x: number, z: number, h: number, k: number, light: number) {
    for (const p of this.pts) p.t += dt;
    while (this.pts.length && this.pts[this.pts.length - 1].t > 9 + this.gap * 2) this.pts.pop();
    this.live = k > 0.02 || this.pts.length > 1;
    if (!this.live) return;
    const L = this.pts[0];
    if (!L || Math.hypot(L.x - x, L.z - z) > this.gap) { if (L) this.s += Math.min(50, Math.hypot(L.x - x, L.z - z)); this.pts.unshift({ x, z, h, k, t: 0, s: this.s }); if (this.pts.length > 47) this.pts.pop(); }
    this.write(k, light, x, z, h);
  }
  private write(k: number, light: number, x = 0, z = 0, h = 0) {
    const all = this.pts.length ? [{ x, z, h, k, t: 0, s: this.s + Math.hypot(this.pts[0].x - x, this.pts[0].z - z) }, ...this.pts] : [], life = 9 + this.gap * 2;
    for (let i = 0; i < 48; i++) {
      const p = all[Math.min(i, all.length - 1)], w = p ? this.beam * (0.75 + p.t * 0.28) : 0, a = p && i < all.length - 1 ? p.k * Math.max(0, 1 - p.t / life) ** 1.6 : 0;
      for (let j = 0; j < 4; j++) {
        const u = [-1, -0.62, 0.62, 1][j] * w, o = (i * 4 + j) * 3, c = (i * 4 + j) * 4;
        this.pos[o] = p ? p.x + Math.cos(p.h) * u : 0; this.pos[o + 1] = SEA + 0.05; this.pos[o + 2] = p ? p.z - Math.sin(p.h) * u : 0;
        const inner = j === 1 || j === 2, m = (i * 4 + j) * 2;
        this.uv[m] = u / 7; this.uv[m + 1] = p ? p.s / 9 : 0;
        this.col[c] = this.col[c + 1] = this.col[c + 2] = 0.12 + 0.78 * light; this.col[c + 3] = inner ? Math.min(1, a * 1.25) : 0;
      }
    }
    const g = this.mesh.geometry;
    g.attributes.position.needsUpdate = g.attributes.color.needsUpdate = g.attributes.uv.needsUpdate = true;
  }
}

export class Boat {
  /** how far the water stands above SEA at a place */
  static lift: (x: number, z: number) => number = () => 0;
  readonly frame: Airframe;
  readonly spec: Spec;
  readonly wake: Wake;
  pos = new THREE.Vector3();
  heading = 0;
  speed = 0;
  /** a route to follow by itself: a big oval (centre, half axes, seconds round, start) */
  route: { x: number; z: number; a: number; b: number; w: number; t: number } | null = null;
  /** at the limit of the sea */
  atEdge = false;
  private home: [number, number, number] = [0, 0, 0];
  private yaw = 0;
  private lean = 0;
  private trim = 0;
  private t = Math.random() * 100;
  private rise = 0;

  constructor(readonly kind: BoatKind, x: number, z: number, heading: number, main: number, second: number) {
    this.spec = SPEC[kind];
    this.frame = this.spec.make(main, second);
    this.frame.group.rotation.order = 'YXZ';
    this.wake = new Wake(this.spec.beam, this.spec.half * 0.45);
    this.home = [x, z, heading];
    this.reset();
  }
  get group() { return this.frame.group; }
  get label() { return this.spec.label; }
  get size() { return this.frame.size; }

  reset() {
    this.pos.set(this.home[0], 0, this.home[1]); this.heading = this.home[2];
    this.speed = this.yaw = this.lean = this.trim = 0;
    this.wake.clear();
    this.sync(0);
  }
  /** from a point on land to the side of the hull */
  distanceTo(p: THREE.Vector3) {
    if (p.y > 1.5) return Infinity;
    const hx = Math.sin(this.heading), hz = Math.cos(this.heading), dx = p.x - this.pos.x, dz = p.z - this.pos.z;
    const al = THREE.MathUtils.clamp(dx * hx + dz * hz, -this.spec.half * 0.9, this.spec.half * 0.9);
    return Math.max(0, Math.hypot(dx - hx * al, dz - hz * al) - this.spec.beam);
  }
  /** the hull as a row of circles, for swimmers */
  circles(out: { x: number; z: number; r: number }[]) {
    const { half, beam } = this.spec, hx = Math.sin(this.heading), hz = Math.cos(this.heading), n = Math.ceil(half / beam);
    for (let i = -n; i <= n; i++) { const u = (i / n) * (half - beam * 0.6); out.push({ x: this.pos.x + hx * u, z: this.pos.z + hz * u, r: beam * 0.9 }); }
  }
  /** dry land close enough to step onto, nearest first */
  landing(mask: LandMask, collision: Collision): [number, number] | null {
    const { half, beam } = this.spec, hx = Math.sin(this.heading), hz = Math.cos(this.heading), far = this.kind === 'ship' ? 12 : 5;
    for (let d = 0.6; d <= far; d += 0.6) for (const u of [0, 0.25, -0.25, 0.5, -0.5, 0.75, -0.75, 1, -1]) for (const s of [1, -1]) {
      const w = beam + d, x = this.pos.x + hx * half * u + hz * w * s, z = this.pos.z + hz * half * u - hx * w * s;
      if (isLand(mask, x, z) && !collision.pointBlocked(x, 0.5, z)) return [x, z];
    }
    // or over the bow
    for (let d = 0.6; d <= far; d += 0.6) for (const s of [1, -1]) {
      const x = this.pos.x + hx * (half + d) * s, z = this.pos.z + hz * (half + d) * s;
      if (isLand(mask, x, z) && !collision.pointBlocked(x, 0.5, z)) return [x, z];
    }
    return null;
  }
  /** is the hull clear of the shore and of the others here? */
  private aground(x: number, z: number, h: number, mask: LandMask, others: Boat[]): boolean {
    const { half, beam } = this.spec, hx = Math.sin(h), hz = Math.cos(h), n = Math.max(4, Math.ceil(half / 1.8));
    for (let i = -n; i <= n; i++) {
      const u = i / n, w = beam * Math.sqrt(Math.max(0, 1 - Math.max(0, u) ** 3));
      for (const s of [1, -1]) if (isLand(mask, x + hx * half * u + hz * w * s, z + hz * half * u - hx * w * s)) return true;
    }
    for (const o of others) {
      if (o === this) continue;
      const R = half + o.spec.half + 4;
      if ((o.pos.x - x) ** 2 + (o.pos.z - z) ** 2 > R * R) continue;
      // both hulls as rows of circles
      const ox = Math.sin(o.heading), oz = Math.cos(o.heading), na = Math.ceil(half / beam) + 1, nb = Math.ceil(o.spec.half / o.spec.beam) + 1, r = (beam + o.spec.beam) * 0.92;
      for (let i = -na; i <= na; i++) for (let j = -nb; j <= nb; j++) {
        const a = (i / na) * (half - beam), b = (j / nb) * (o.spec.half - o.spec.beam);
        if ((x + hx * a - o.pos.x - ox * b) ** 2 + (z + hz * a - o.pos.z - oz * b) ** 2 < r * r) return true;
      }
    }
    return false;
  }
  clear(mask: LandMask, others: Boat[]) { return !this.aground(this.pos.x, this.pos.z, this.heading, mask, others); }

  /** one step at the helm; returns how hard it hit something */
  sail(dt: number, input: Input, mask: LandMask, others: Boat[], limit: { minX: number; maxX: number; minZ: number; maxZ: number }): number {
    const S = this.spec, { f, r } = input.axis(), brake = input.isDown('Space');
    const want = brake ? 0 : f > 0 ? S.max : f < 0 ? -S.back : 0;
    const rate = brake || Math.sign(want) !== Math.sign(this.speed) && this.speed ? S.accel * 1.1 : want ? S.accel * Math.max(0.12, 1 - Math.abs(this.speed) / S.max) : S.accel * (0.08 + Math.abs(this.speed) / S.max * 0.4);
    this.speed += THREE.MathUtils.clamp(want - this.speed, -rate * dt * (f < 0 ? 1.5 : 1), rate * dt * 1.4);
    // the rudder needs water moving past it
    const grip = Math.min(1, Math.abs(this.speed) / (S.max * 0.3));
    this.yaw += (-r * S.turn * grip * Math.sign(this.speed || 1) - this.yaw) * (1 - Math.exp(-dt * (S.turn > 0.2 ? 2.4 : 0.7)));
    let h = this.heading + this.yaw * dt, hit = 0;
    let x = this.pos.x + Math.sin(h) * this.speed * dt, z = this.pos.z + Math.cos(h) * this.speed * dt;
    const M = 3500, cx = THREE.MathUtils.clamp(x, limit.minX - M, limit.maxX), cz = THREE.MathUtils.clamp(z, limit.minZ - M, limit.maxZ + M);
    this.atEdge = cx !== x || cz !== z;
    if (this.atEdge) { x = cx; z = cz; this.speed *= Math.exp(-2 * dt); }
    if (this.aground(x, z, h, mask, others) && !this.aground(this.pos.x, this.pos.z, this.heading, mask, others)) {
      // try the turn alone, then the way alone
      if (!this.aground(x, z, this.heading, mask, others)) { h = this.heading; this.yaw = 0; }
      else {
        hit = Math.abs(this.speed);
        this.speed *= hit > 2 ? -0.22 : 0; this.yaw *= -0.3;
        x = this.pos.x; z = this.pos.z; h = this.heading;
      }
    }
    this.pos.x = x; this.pos.z = z; this.heading = h;
    this.lean += (-this.yaw * S.lean * Math.min(1.4, Math.abs(this.speed) / S.max * 1.6) / Math.max(0.05, S.turn) * 0.9 - this.lean) * (1 - Math.exp(-2.5 * dt));
    this.trim += (-(Math.max(0, this.speed) / S.max) * S.plane - (f > 0 ? S.plane * 0.5 * (1 - Math.abs(this.speed) / S.max) : 0) - this.trim) * (1 - Math.exp(-2 * dt));
    this.sync(dt);
    return hit;
  }

  /** nobody at the helm: drift to a stop, or follow the route */
  idle(dt: number, mask: LandMask, others: Boat[]) {
    const R = this.route;
    if (R) {
      R.t += dt * R.w;
      const vx = -R.a * Math.sin(R.t) * R.w, vz = R.b * Math.cos(R.t) * R.w;
      this.pos.set(R.x + R.a * Math.cos(R.t), 0, R.z + R.b * Math.sin(R.t));
      this.heading = Math.atan2(vx, vz); this.speed = Math.hypot(vx, vz);
    } else if (Math.abs(this.speed) > 0.05) {
      this.speed *= Math.exp(-0.7 * dt);
      const x = this.pos.x + Math.sin(this.heading) * this.speed * dt, z = this.pos.z + Math.cos(this.heading) * this.speed * dt;
      if (this.aground(x, z, this.heading, mask, others)) this.speed = 0; else { this.pos.x = x; this.pos.z = z; }
    } else this.speed = 0;
    const k = 1 - Math.exp(-2 * dt);
    this.lean -= this.lean * k; this.trim -= this.trim * k;
    this.sync(dt);
  }
  foam(dt: number, light: number) {
    const hx = Math.sin(this.heading), hz = Math.cos(this.heading), s = this.spec.half * 0.9 * (this.speed < 0 ? -1 : 1);
    this.wake.update(dt, this.pos.x - hx * s, this.pos.z - hz * s, this.heading, Math.min(1, Math.abs(this.speed) / Math.min(9, this.spec.max * 0.6)), light);
  }
  /** where the person at the wheel stands */
  helm(o: THREE.Object3D) {
    o.position.set(...this.spec.helm).applyEuler(this.group.rotation).add(this.group.position);
    o.quaternion.copy(this.group.quaternion);
  }
  sync(dt: number) {
    this.t += dt;
    const g = this.group, S = this.spec, t = this.t, b = S.bob;
    const up = Boat.lift(this.pos.x, this.pos.z);
    this.rise = dt ? this.rise + (up - this.rise) * Math.min(1, dt * 2) : up;
    g.position.set(this.pos.x, SEA + this.rise + b * (0.07 * Math.sin(t * 1.15) + 0.045 * Math.sin(t * 1.9 + 1)) + Math.max(0, -this.trim) * S.half * 0.35, this.pos.z);
    g.rotation.set(this.trim + b * 0.022 * Math.sin(t * 1.35 + 0.6), this.heading, this.lean + b * 0.035 * Math.sin(t * 0.95));
    g.updateMatrixWorld();
  }
}

/** the pier on the Galle Face seafront; call before the land is worked out */
const PIER = { z: 1290, shore: 204, x: 62, w: 5 };
export function prepareHarbour(city: CityData) {
  city.piers.push({ w: PIER.w, open: true, p: [PIER.shore, PIER.z, PIER.x, PIER.z] }, { w: PIER.w, open: true, p: [PIER.x, PIER.z - 34, PIER.x, PIER.z + 34] });
}

/** everything afloat: boats to take, and the traffic at sea */
export class Fleet {
  group = new THREE.Group();
  boats: Boat[] = [];
  /** boats you can take */
  mine: Boat[] = [];

  constructor(private mask: LandMask, private collision: Collision) {
    this.group.name = 'boats';
    const T = PIER.x, Z = PIER.z;
    this.moor('speed', T + 5.5, Z - 14, 0, 0xb3261e, 0xf2b33d); this.moor('fishing', T + 5, Z + 14, 0, 0x2a7fc0, 0xf0d040);
    this.moor('sail', T - 6, Z - 18, 0, 0xf4f4f1, 0x1d5fa8); this.moor('yacht', T - 7.5, Z + 17, 0, 0xf6f6f4, 0x1b2f4a);
    this.moor('speed', -1010, 1075, 1.5, 0x1d6f8a, 0xf4f4f2); // Port City
    this.moor('yacht', -1240, 1060, 1.5, 0x22303c, 0xc9a24a);
    this.moor('ship', 470, -1050, 0, 0x1f4f7a, 3); // the harbour
    this.moor('speed', 560, -800, 0, 0xe8642c, 0x1c1d1e);
    this.moor('fishing', 1590, 850, 0, 0x2f7a4a, 0xf4f4f2); // Beira Lake, by the Lotus Tower
    this.moor('fishing', 430, 1900, 0, 0xd0452f, 0xf0d040); // Kollupitiya beach
    // out at sea
    const roam = (kind: BoatKind, x: number, z: number, a: number, b: number, v: number, c: number, d: number, t: number) => {
      const s = new Boat(kind, x, z, 0, c, d);
      s.route = { x, z, a, b, w: v / Math.max(a, b), t };
      this.add(s);
    };
    roam('ship', -3300, 1500, 500, 5200, 7, 0x2f5a3c, 5, 0.3); roam('ship', -4300, 2600, 700, 6200, -8, 0x8c2f2a, 8, 1.9); roam('ship', -2500, 4600, 260, 1500, 3, 0x26364a, 11, 4);
    roam('sail', -650, 2300, 420, 700, 5, 0xf4f4f1, 0xb3261e, 1); roam('sail', -1200, 3300, 380, 900, -5, 0x1b2f4a, 0xf4f4f1, 3);
    roam('fishing', -260, 2100, 150, 330, 4, 0x2a7fc0, 0xe8642c, 2); roam('fishing', -420, 3300, 170, 420, 4, 0xe0a030, 0x2a5a8c, 5); roam('fishing', -900, 1900, 230, 200, -4.5, 0x2f7a4a, 0xf0d040, 0);
    roam('yacht', -1500, 2500, 500, 900, 9, 0xf6f6f4, 0x7a2430, 4.4);
  }
  private add(b: Boat) { this.boats.push(b); this.group.add(b.group, b.wake.mesh); }

  /** tie a boat up at the shore nearest to (x, z) */
  private moor(kind: BoatKind, x: number, z: number, h: number, c: number, d: number) {
    const b = new Boat(kind, x, z, h, c, d), step = kind === 'ship' ? 8 : 1.5;
    for (let r = 0; r < step * 60; r += step) for (let k = 0; k < (r ? 20 : 1); k++) for (const turn of [0, Math.PI / 2, Math.PI / 4, -Math.PI / 4, 0.4, -0.4]) {
      const a = (k / 20) * Math.PI * 2;
      b.pos.set(x + Math.cos(a) * r, 0, z + Math.sin(a) * r); b.heading = h + turn;
      if (!b.clear(this.mask, this.boats) || !b.landing(this.mask, this.collision)) continue;
      const L = b.landing(this.mask, this.collision)!;
      if (b.distanceTo(new THREE.Vector3(L[0], 0, L[1])) > (kind === 'ship' ? 6 : 2.6)) continue;
      b['home'] = [b.pos.x, b.pos.z, b.heading];
      b.reset();
      this.add(b); this.mine.push(b);
      return;
    }
    console.warn(`No berth for the ${kind} near`, x, z);
  }

  /** a boat within reach of somebody on the shore */
  nearest(p: THREE.Vector3): Boat | null {
    let best: Boat | null = null, bd = Infinity;
    for (const b of this.mine) { const d = b.distanceTo(p) - (b.kind === 'ship' ? 5 : 0); if (d < 3.4 && d < bd) { bd = d; best = b; } }
    return best;
  }

  update(dt: number, sailing: Boat | null, cam: THREE.Vector3, night: number, all = false) {
    for (const b of this.boats) {
      const d = Math.hypot(b.pos.x - cam.x, b.pos.z - cam.z), seen = all || d < (b.kind === 'ship' ? 6500 : 2200);
      if (b !== sailing) b.idle(dt, this.mask, this.boats);
      b.group.visible = seen;
      if (seen) b.foam(dt, 1 - night * 0.85);
      b.wake.mesh.visible = all || (seen && d < 2500 && b.wake.live);
    }
  }
}
