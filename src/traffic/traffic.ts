import * as THREE from 'three';
import { RoadGraph } from './roadGraph';
import { VEHICLE_TYPES, trafficShape, vehicleMaterial, type VehicleType } from './models';
import { Light, type StreetFurniture } from '../world/streetFurniture';

export interface Circle { x: number; z: number; r: number }

/** a point of the way a vehicle will take: distance along it, the road edge it belongs to, and a speed to be down to */
interface PathPoint { x: number; z: number; d: number; edge: number; es: number; v: number }

/** a junction on the way: where to wait for it, where it is behind us, and whether it is ours to drive through */
interface Crossing { n: number; dIn: number; dOut: number; from: number; to: number; turn: number; minor: boolean; held: boolean; wait: number }

export interface Agent {
  type: number;
  inst: number;
  edge: number;
  s: number; // distance of the front axle along the edge
  lane: number;
  speed: number;
  factor: number; // personal speed multiplier
  x: number; z: number; heading: number;
  stopT: number;
  ghostT: number;
  honkT: number;
  /** crash: shoved off its lane, sliding and spinning until it stops, then it rejoins traffic */
  crashT: number; cvx: number; cvz: number; spin: number; tilt: number;
  /** seconds stood at a bus stop, and the last stop served */
  dwell: number; served: number;
  /** the way ahead (front axle), how far along it we are, and the edge it is planned up to */
  path: PathPoint[]; d: number; tail: number; ends: boolean;
  jct: Crossing[];
  /** rear axle: it is towed along by the front one, so vehicles steer round corners instead of sliding */
  rx: number; rz: number;
  /** metres left of the lane's middle, where it is heading to, and the habit of two-wheelers to keep left */
  shift: number; shiftTo: number; bias: number; thinkT: number;
  /** offset from the planned way that fades out while driving (rejoining after a crash) */
  ox: number; oz: number;
  lean: number; braking: number; signal: number;
}

const COUNT = 140;
const SPAWN_MIN = 70, SPAWN_MAX = 280, DESPAWN = 340;
const ROAD_Y = 0.07;
/** axle positions as a share of the length either side of the middle */
const AXLE = 0.3;
const PLAN = 65; // metres planned ahead
const STEP = 1.3; // spacing of the points checked for obstacles ahead

let seed = 7;
const rand = () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};

/** a hit faster than this (m/s, about 20 km/h) counts as a crash; anything slower is just a bump */
export const HARD_HIT = 5.5;

/** Ambient traffic driving on the left, following each other and stopping for the player. */
export class Traffic {
  group = new THREE.Group();
  agents: Agent[] = [];
  private meshes: THREE.InstancedMesh[] = [];
  /** everything on the road this frame as circles, in a grid of linked lists */
  private cells = new Map<number, number>();
  private oN = 0;
  private oX = new Float32Array(2048); private oZ = new Float32Array(2048); private oR = new Float32Array(2048);
  private oWho = new Int32Array(2048); private oNext = new Int32Array(2048);
  /** points of the way ahead being checked */
  private pX = new Float32Array(64); private pZ = new Float32Array(64); private pDx = new Float32Array(64); private pDz = new Float32Array(64);
  /** who is driving through each junction, and who has been kept waiting at it for a while */
  private holders = new Map<number, Set<Agent>>();
  private claims = new Map<number, { a: Agent; until: number; wait: number }>();
  private degree: Uint8Array;
  /** one-way roads ending at each node (the graph itself only lists the ways out) */
  private inward = new Map<number, number[]>();
  /** roundabouts: which one each edge belongs to (-1 none), its length and the metres of it in use */
  private ringOf: Int16Array;
  private rings: { len: number; load: number }[] = [];
  /** metres of standing traffic on each edge */
  private queue = new Map<number, number>();
  private time = 0;
  private lamps: { amber: THREE.InstancedMesh; red: THREE.InstancedMesh };
  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private eul = new THREE.Euler();
  private v3 = new THREE.Vector3();
  private pos = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);
  /** per vehicle type: minX, minZ, maxX, maxZ of the ones on the road this frame */
  private boxes = VEHICLE_TYPES.map(() => new Float64Array(4));
  /** traffic lights and bus stops (set by main once built) */
  furniture: StreetFurniture | null = null;
  /** called when a car honks at the player (distance in metres) */
  onHonk: (dist: number, type: number) => void = () => {};

  constructor(public graph: RoadGraph, start: THREE.Vector3) {
    this.group.name = 'traffic';
    const nb = graph.nodes.map(() => new Set<number>());
    for (const e of graph.edges) { nb[e.a].add(e.b); nb[e.b].add(e.a); }
    this.degree = Uint8Array.from(nb, (n) => Math.min(255, n.size));
    this.ringOf = new Int16Array(graph.edges.length).fill(-1);
    this.findRings();
    graph.edges.forEach((e, id) => {
      if (!e.oneway) return;
      const l = this.inward.get(e.b);
      if (l) l.push(id); else this.inward.set(e.b, [id]);
    });
    const counts = VEHICLE_TYPES.map((t) => Math.round(t.weight * COUNT));
    VEHICLE_TYPES.forEach((t, ti) => {
      const mesh = new THREE.InstancedMesh(trafficShape(t), vehicleMaterial(), counts[ti]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      // instances move every frame: the bounds are refreshed after each update so whole types out of view are skipped
      this.meshes.push(mesh);
      this.group.add(mesh);
      const c = new THREE.Color();
      for (let i = 0; i < counts[ti]; i++) {
        c.setHex(t.colors[Math.floor(rand() * t.colors.length)]);
        mesh.setColorAt(i, c);
        const a: Agent = { type: ti, inst: i, edge: -1, s: 0, lane: 0, speed: 0, factor: 0.85 + rand() * 0.3,
          x: 0, z: 0, heading: 0, stopT: 0, ghostT: 0, crashT: 0, cvx: 0, cvz: 0, spin: 0, tilt: 0, honkT: 0, dwell: 0, served: -1,
          path: [], d: 0, tail: -1, ends: false, jct: [], rx: 0, rz: 0, shift: 0, shiftTo: 0, bias: t.twoWheel ? 0.35 + rand() * 0.45 : 0, thinkT: rand(),
          ox: 0, oz: 0, lean: 0, braking: 0, signal: 0 };
        this.spawn(a, start, 20, SPAWN_MAX);
        this.agents.push(a);
      }
    });
    // indicators and brake lights: small glowing blocks at the corners, only drawn while lit
    const lamp = (hex: number, n: number) => {
      const c = new THREE.Color(hex).multiplyScalar(1.6);
      const m = new THREE.InstancedMesh(new THREE.BoxGeometry(0.15, 0.1, 0.05), new THREE.MeshBasicMaterial({ color: c, toneMapped: false }), n);
      m.count = 0;
      m.frustumCulled = false;
      this.group.add(m);
      return m;
    };
    this.lamps = { amber: lamp(0xff8a10, this.agents.length * 2), red: lamp(0xff1a10, this.agents.length * 2) };
  }

  private spawn(a: Agent, around: THREE.Vector3, minD: number, maxD: number, view?: THREE.Vector3) {
    const t = VEHICLE_TYPES[a.type];
    const cand = this.graph.edgesNear(around.x, around.z, maxD).filter((id) => {
      const e = this.graph.edges[id];
      if (t.majorOnly && e.cls > 3) return false;
      const n = this.graph.nodes[e.a];
      const d = Math.hypot(n.x - around.x, n.z - around.z);
      if (d < minD) return false;
      // prefer spawning out of view
      if (view && d < 200) {
        const dot = ((n.x - around.x) * view.x + (n.z - around.z) * view.z) / d;
        if (dot > 0.2) return false;
      }
      return e.len > t.len;
    });
    if (!cand.length) { a.edge = -1; return; }
    for (let tries = 0; tries < 8; tries++) {
      const edge = cand[Math.floor(rand() * cand.length)];
      const s = rand() * this.graph.edges[edge].len;
      this.place(a, edge, s, rand() < 0.5 ? 0 : 1);
      // don't drop on top of another vehicle
      if (!this.agents.some((o) => o !== a && o.edge >= 0 && Math.hypot(o.x - a.x, o.z - a.z) < 4 + (t.len + VEHICLE_TYPES[o.type].len) / 2)) break;
      if (tries === 7) { this.release(a); a.edge = -1; return; }
    }
    a.speed = Math.min(t.maxSpeed, this.graph.edges[a.edge].speed) * 0.6;
    a.stopT = 0;
    a.ghostT = 0;
  }

  /** a rider is knocked off: velocity they fly off with, where the hit came from, and how hard it was */
  onThrown: ((a: Agent, vx: number, vz: number, fromX: number, fromZ: number, closing: number) => void) | null = null;

  /** a vehicle running into someone standing at (x, z) at speed: how it moves, or null */
  striking(x: number, z: number, r: number): { vx: number; vz: number; speed: number } | null {
    for (const a of this.agents) {
      if (a.edge < 0) continue;
      const crash = a.crashT > 0, hx = Math.sin(a.heading), hz = Math.cos(a.heading), vx = crash ? a.cvx : hx * a.speed, vz = crash ? a.cvz : hz * a.speed, v = Math.hypot(vx, vz);
      if (v < HARD_HIT) continue;
      const t = VEHICLE_TYPES[a.type], dx = x - a.x, dz = z - a.z, along = dx * hx + dz * hz, side = Math.abs(dx * hz - dz * hx);
      if (Math.abs(along) > t.len / 2 + r + 0.1 || side > t.width / 2 + r * 0.6 || dx * vx + dz * vz < 0) continue;
      return { vx, vz, speed: v };
    }
    return null;
  }

  /**
   * The player's vehicle (circle at x,z with radius r, velocity vx,vz, mass in tonnes) rams traffic.
   * Momentum is shared out by mass: a bicycle flies, a bus barely moves. Returns the share of the
   * player's speed lost (0..1) and the impact strength, for sound.
   */
  ram(x: number, z: number, r: number, vx: number, vz: number, mass: number): { loss: number; impact: number } {
    let loss = 0, impact = 0;
    for (const a of this.agents) {
      if (a.edge < 0) continue;
      const t = VEHICLE_TYPES[a.type];
      // nearest point on the vehicle's centre line
      const hx = Math.sin(a.heading), hz = Math.cos(a.heading), half = Math.max(0, t.len / 2 - t.width / 2);
      const along = THREE.MathUtils.clamp((x - a.x) * hx + (z - a.z) * hz, -half, half);
      const px = a.x + hx * along, pz = a.z + hz * along;
      const dx = px - x, dz = pz - z, d = Math.hypot(dx, dz);
      if (d > r + t.width / 2 + 0.15 || d < 1e-4) continue;
      const nx = dx / d, nz = dz / d;
      const closing = vx * nx + vz * nz - (a.crashT > 0 ? a.cvx * nx + a.cvz * nz : a.speed * (hx * nx + hz * nz));
      if (closing < 1) continue;
      const m2 = t.mass, hard = closing > HARD_HIT;
      if (t.twoWheel && hard && this.onThrown) {
        // the rider comes off and the bike goes down: the game takes both over from here
        const k = (mass / (mass + m2)) * closing;
        loss = Math.max(loss, m2 / (mass + m2)); impact = Math.max(impact, closing);
        this.onThrown(a, hx * a.speed + nx * k * 1.1, hz * a.speed + nz * k * 1.1, x, z, closing);
        continue;
      }
      if (!hard) {
        // a nudge: it stops for a moment and is pushed along a little, nothing more
        a.cvx = nx * closing * (mass / (mass + m2)); a.cvz = nz * closing * (mass / (mass + m2));
        a.speed = 0;
        this.release(a);
        a.crashT = Math.max(a.crashT, 0.9);
        loss = Math.max(loss, m2 / (mass + m2)); impact = Math.max(impact, closing);
        continue;
      }
      const push = (2 * mass / (mass + m2)) * closing * 0.75;
      a.cvx = (a.crashT > 0 ? a.cvx : hx * a.speed) + nx * push + vx * 0.15 * (mass / (mass + m2));
      a.cvz = (a.crashT > 0 ? a.cvz : hz * a.speed) + nz * push + vz * 0.15 * (mass / (mass + m2));
      // off-centre hits spin the vehicle
      a.spin += (along / Math.max(0.5, t.len / 2)) * push * 0.6 + (rand() - 0.5) * push * 0.2;
      a.speed = 0;
      this.release(a);
      a.crashT = 3.5 + Math.min(3, push * 0.4);
      loss = Math.max(loss, m2 / (mass + m2));
      impact = Math.max(impact, closing);
    }
    return { loss, impact };
  }

  /** the traffic vehicle whose outline is nearest (x,z), within maxD metres */
  nearest(x: number, z: number, maxD: number): Agent | null {
    let best: Agent | null = null, bd = maxD;
    for (const a of this.agents) {
      if (a.edge < 0) continue;
      const t = VEHICLE_TYPES[a.type];
      const hx = Math.sin(a.heading), hz = Math.cos(a.heading), half = Math.max(0, t.len / 2 - t.width / 2);
      const along = THREE.MathUtils.clamp((x - a.x) * hx + (z - a.z) * hz, -half, half);
      const d = Math.max(0, Math.hypot(x - a.x - hx * along, z - a.z - hz * along) - t.width / 2);
      if (d < bd) { bd = d; best = a; }
    }
    return best;
  }

  /** take a vehicle out of traffic for the player: returns its type, colour and pose; it respawns elsewhere later */
  take(a: Agent) {
    const c = new THREE.Color();
    this.meshes[a.type].getColorAt(a.inst, c);
    const out = { type: a.type, color: c.getHex(), x: a.x, z: a.z, heading: a.heading, speed: a.crashT > 0 ? 0 : a.speed };
    this.release(a);
    a.edge = -1;
    a.crashT = 0; a.tilt = 0; a.spin = 0; a.cvx = a.cvz = 0;
    return out;
  }

  private place(a: Agent, edge: number, s: number, lane: number) {
    const t = VEHICLE_TYPES[a.type];
    this.plan(a, edge, s, lane);
    const p = a.path[0], e = this.graph.edges[edge];
    a.shift = a.shiftTo = a.ox = a.oz = 0;
    a.x = p.x - e.dx * AXLE * t.len; a.z = p.z - e.dz * AXLE * t.len;
    a.rx = p.x - e.dx * 2 * AXLE * t.len; a.rz = p.z - e.dz * 2 * AXLE * t.len;
    a.heading = Math.atan2(e.dx, e.dz);
  }

  // ---------------------------------------------------------------- the way ahead

  /** roundabouts are small one-way loops that always bend the same way (clockwise: we drive on the left) */
  private findRings() {
    const g = this.graph;
    g.edges.forEach((e0, i0) => {
      if (!e0.oneway || this.ringOf[i0] >= 0) return;
      const loop = [i0];
      let len = e0.len, sum = 0, at = i0;
      while (loop.length < 60 && len < 260) {
        const e = g.edges[at];
        let best = -1, turn = 0;
        for (const id of g.nodes[e.b].out) {
          const o = g.edges[id];
          if (!o.oneway || o.b === e.a) continue;
          const t = Math.atan2(e.dx * o.dz - e.dz * o.dx, e.dx * o.dx + e.dz * o.dz); // + is right
          if (best < 0 || t > turn) { best = id; turn = t; }
        }
        if (best < 0 || turn < -0.35 || turn > 1.3) return;
        sum += turn;
        if (best === i0) {
          if (Math.abs(sum - 2 * Math.PI) < 0.3 && loop.length >= 6) {
            for (const id of loop) this.ringOf[id] = this.rings.length;
            this.rings.push({ len, load: 0 });
          }
          return;
        }
        loop.push(best);
        len += g.edges[best].len;
        at = best;
      }
    });
  }

  /** start a new plan with the front axle at distance s along an edge */
  private plan(a: Agent, edge: number, s: number, lane: number) {
    const e = this.graph.edges[edge], n = this.graph.nodes[e.a], off = this.graph.laneOffset(edge, lane);
    this.release(a);
    a.jct.length = 0;
    a.edge = a.tail = edge; a.s = s; a.lane = lane; a.d = 0; a.ends = false;
    a.path = [{ x: n.x + e.dx * s + e.dz * off, z: n.z + e.dz * s - e.dx * off, d: 0, edge, es: s, v: 99 }];
    this.extend(a);
  }

  private add(a: Agent, x: number, z: number, edge: number, es: number, v: number, along?: { dx: number; dz: number }) {
    const l = a.path[a.path.length - 1], step = Math.hypot(x - l.x, z - l.z);
    // on very short bits of road the lane lines can cross over: never double back
    if (step < 0.02 || (along && (x - l.x) * along.dx + (z - l.z) * along.dz < step * 0.55)) { l.edge = edge; l.es = es; l.v = Math.min(l.v, v); return; }
    a.path.push({ x, z, d: l.d + step, edge, es, v });
  }

  /** plan on through the next junctions: along each lane, with a rounded corner into the next road */
  private extend(a: Agent) {
    const g = this.graph, t = VEHICLE_TYPES[a.type];
    let guard = 0;
    while (!a.ends && a.path[a.path.length - 1].d < a.d + PLAN && guard++ < 40) {
      const from = a.tail, e = g.edges[from], N = g.nodes[e.b];
      let nxt = g.next(from, rand, !!t.majorOnly);
      // drivers who can see a road is jammed usually pick another way
      // and nobody swings right round where a divided road splits
      const poor = (id: number) => (this.queue.get(id) ?? 0) > g.edges[id].len * 0.4 || (g.edges[id].b !== e.a && g.edges[id].dx * e.dx + g.edges[id].dz * e.dz < -0.75);
      for (let k = 0; k < 5 && nxt >= 0 && poor(nxt); k++) nxt = g.next(from, rand, !!t.majorOnly);
      const o1 = g.laneOffset(from, a.lane);
      const last = a.path[a.path.length - 1];
      const back = nxt >= 0 && g.edges[nxt].b === e.a;
      if (nxt < 0 || (back && t.len > 6)) {
        this.add(a, N.x + e.dz * o1, N.z - e.dx * o1, from, e.len, 99);
        a.ends = true;
        break;
      }
      const f = g.edges[nxt];
      const wide = f.oneway && f.w >= 8;
      if (!wide) a.lane = 0;
      else if (!(e.oneway && e.w >= 8) && this.ringOf[nxt] < 0) a.lane = rand() < 0.4 ? 1 : 0;
      const o2 = g.laneOffset(nxt, a.lane);
      const ax = N.x + e.dz * o1, az = N.z - e.dx * o1, bx = N.x + f.dz * o2, bz = N.z - f.dx * o2;
      const cross = e.dx * f.dz - e.dz * f.dx, dot = e.dx * f.dx + e.dz * f.dz, angle = Math.atan2(cross, dot);
      const lastS = last.edge === from ? last.es : 0;
      if (back) {
        // dead end: turn round
        this.add(a, ax, az, from, e.len, 2.2);
        const mx = (ax + bx) / 2, mz = (az + bz) / 2, hx = (ax - bx) / 2, hz = (az - bz) / 2, r = Math.hypot(hx, hz);
        for (let k = 1; k <= 8; k++) {
          const u = (k / 8) * Math.PI;
          this.add(a, mx + hx * Math.cos(u) + e.dx * r * Math.sin(u), mz + hz * Math.cos(u) + e.dz * r * Math.sin(u), k < 4 ? from : nxt, k < 4 ? e.len : 0, 2.2);
        }
        a.tail = nxt;
        continue;
      }
      let t1 = 0, t2 = 0, r = 2;
      let cx = (ax + bx) / 2, cz = (az + bz) / 2;
      if (Math.abs(cross) > 0.17) {
        // where the two lanes meet
        t1 = THREE.MathUtils.clamp(((bx - ax) * f.dz - (bz - az) * f.dx) / cross, -12, 12);
        t2 = THREE.MathUtils.clamp(((bx - ax) * e.dz - (bz - az) * e.dx) / cross, -12, 12);
        cx = ax + e.dx * t1; cz = az + e.dz * t1;
        r = Math.min(3 + Math.abs(angle) * 2, 6.5) * (t.len > 6 ? 1.6 : 1);
      }
      const s1 = THREE.MathUtils.clamp(e.len + t1 - r, Math.max(lastS, e.len * 0.5), Math.max(lastS, e.len));
      const s2 = THREE.MathUtils.clamp(t2 + r, 0, f.len * 0.5);
      const A = g.nodes[e.a];
      const x1 = A.x + e.dx * s1 + e.dz * o1, z1 = A.z + e.dz * s1 - e.dx * o1;
      const x2 = N.x + f.dx * s2 + f.dz * o2, z2 = N.z + f.dz * s2 - f.dx * o2;
      this.add(a, x1, z1, from, s1, 99, e);
      const bend = Math.abs(angle);
      const R = Math.max(2.2, Math.min(Math.hypot(cx - x1, cz - z1), Math.hypot(cx - x2, cz - z2)) / Math.tan(Math.max(bend, 0.05) / 2));
      const v = bend > 0.2 ? Math.max(2.4, Math.sqrt((t.len > 6 ? 1.6 : 2.5) * R)) : 99;
      const dIn = a.path[a.path.length - 1].d;
      const k = bend > 0.5 ? 7 : bend > 0.17 ? 4 : 2;
      for (let i = 1; i <= k; i++) {
        const u = i / k, w0 = (1 - u) * (1 - u), w1 = 2 * u * (1 - u), w2 = u * u;
        const first = u < 0.5;
        this.add(a, x1 * w0 + cx * w1 + x2 * w2, z1 * w0 + cz * w1 + z2 * w2, first ? from : nxt, first ? s1 + (e.len - s1) * u * 2 : s2 * (u * 2 - 1), v, bend > 1.2 ? undefined : first ? e : f);
      }
      if (this.degree[e.b] >= 3) {
        const mid = (dIn + a.path[a.path.length - 1].d) / 2;
        // the biggest road has priority. Wait where our corner is clear of every other road, which is
        // further back when one of them meets ours at a sharp angle; the same goes for being out again
        let top = 9, before = 2.5, after = 2.5;
        const half = t.width / 2 + 0.3;
        const meet = (id: number, dir: number) => {
          const o = g.edges[id], ox = o.dx * dir, oz = o.dz * dir;
          top = Math.min(top, o.cls);
          const clear = (dx: number, dz: number) => {
            const c = ox * dx + oz * dz, sn = Math.abs(ox * dz - oz * dx);
            return c < -0.5 || sn < 0.12 ? 0 : Math.min(15, (o.w / 2 + (c > 0.2 ? half : 0)) / Math.max(sn, 0.3));
          };
          if (id !== from && o.b !== e.a) before = Math.max(before, clear(-e.dx, -e.dz));
          if (id !== nxt) after = Math.max(after, clear(f.dx, f.dz));
        };
        for (const id of g.nodes[e.b].out) meet(id, 1);
        for (const id of this.inward.get(e.b) ?? []) if (id !== from) meet(id, -1);
        a.jct.push({ n: e.b, dIn: mid - before - 1.2, dOut: mid + after + 0.8, from, to: nxt, turn: angle, minor: e.cls > top || (this.ringOf[nxt] >= 0 && this.ringOf[from] < 0), held: false, wait: 0 });
      }
      a.tail = nxt;
    }
  }

  /** position and direction at a distance along the way (i: where to start looking); returns the index used */
  private at(a: Agent, d: number, i: number, out: { x: number; z: number; dx: number; dz: number }) {
    const p = a.path;
    while (i < p.length - 2 && p[i + 1].d <= d) i++;
    const q = p[i], n = p[Math.min(i + 1, p.length - 1)], L = Math.max(1e-6, n.d - q.d), u = (d - q.d) / L;
    if (n !== q) { out.dx = (n.x - q.x) / L; out.dz = (n.z - q.z) / L; }
    out.x = q.x + (n.x - q.x) * u; out.z = q.z + (n.z - q.z) * u;
    return i;
  }

  private release(a: Agent) {
    for (const j of a.jct) if (j.held) { this.holders.get(j.n)?.delete(a); j.held = false; }
  }

  /** is a moving vehicle over this spot? */
  passing(x: number, z: number): boolean {
    for (const a of this.agents) {
      if (a.edge < 0 || a.speed < 0.6 || Math.abs(a.x - x) > 8 || Math.abs(a.z - z) > 8) continue;
      const t = VEHICLE_TYPES[a.type], hx = Math.sin(a.heading), hz = Math.cos(a.heading), dx = x - a.x, dz = z - a.z;
      if (Math.abs(dx * hx + dz * hz) < t.len / 2 + 0.2 && Math.abs(dx * hz - dz * hx) < t.width / 2 + 0.25) return true;
    }
    return false;
  }

  /** which way to step back from a vehicle whose side sweeps over this spot (a bus cutting a corner), or null */
  stepBack(x: number, z: number): { x: number; z: number } | null {
    for (const a of this.agents) {
      if (a.edge < 0 || Math.abs(a.x - x) > 8 || Math.abs(a.z - z) > 8) continue;
      const t = VEHICLE_TYPES[a.type], hx = Math.sin(a.heading), hz = Math.cos(a.heading), dx = x - a.x, dz = z - a.z;
      const side = dx * hz - dz * hx;
      if (Math.abs(dx * hx + dz * hz) > t.len / 2 + 0.2 || Math.abs(side) > t.width / 2 + 0.4) continue;
      return side >= 0 ? { x: hz, z: -hx } : { x: -hz, z: hx };
    }
    return null;
  }

  // ---------------------------------------------------------------- giving way

  /** would two vehicles touch while both drive through the junction? */
  private conflict(a: Agent, j: Crossing, b: Agent): boolean {
    const k = b.jct.find((q) => q.n === j.n);
    if (!k || k.from === j.from) return false; // same road: that is following, not crossing
    // joining the same road and already past the middle: just follow on behind
    if (k.to === j.to && b.d > (k.dIn + k.dOut) / 2 + VEHICLE_TYPES[b.type].len * 0.5) return false;
    const need = (VEHICLE_TYPES[a.type].width + VEHICLE_TYPES[b.type].width) / 2 + 0.4;
    const bl = VEHICLE_TYPES[b.type].len;
    const p = { x: 0, z: 0, dx: 0, dz: 1 }, q = { x: 0, z: 0, dx: 0, dz: 1 };
    let ib = 0;
    for (let db = Math.max(b.path[0].d, b.d - bl * 0.8); db < k.dOut + 1; db += 1.2) {
      ib = this.at(b, db, ib, q);
      let ia = 0;
      for (let da = Math.max(j.dIn, a.d); da < j.dOut + 1; da += 1.2) {
        ia = this.at(a, da, ia, p);
        const dx = p.x - q.x, dz = p.z - q.z;
        if (dx * dx + dz * dz < need * need) return true;
      }
    }
    return false;
  }

  /** the junction, and any other so close behind it that there is no room to wait in between */
  private cluster(a: Agent, i: number): Crossing[] {
    const len = VEHICLE_TYPES[a.type].len;
    const want: Crossing[] = [a.jct[i]];
    while (want.length < 4 && a.jct[i + want.length] && a.jct[i + want.length].dIn < want[want.length - 1].dOut + len) want.push(a.jct[i + want.length]);
    return want;
  }

  /** taking turns: whoever has waited longest gets the next gap, however busy the other road is */
  private claim(a: Agent, i: number) {
    const wait = a.jct[i].wait;
    const all = this.cluster(a, i);
    for (const j of all) {
      const c = this.claims.get(j.n);
      if (c && c.a !== a && c.until > this.time && c.wait >= wait) return;
    }
    for (const j of all) this.claims.set(j.n, { a, until: this.time + 0.5, wait });
  }

  /** ask to drive through */
  private request(a: Agent, i: number): boolean {
    const want = this.cluster(a, i);
    const inside = a.d + (0.5 - AXLE) * VEHICLE_TYPES[a.type].len > a.jct[i].dIn + 1;
    const canStop = a.jct[i].dIn - a.d > (a.speed * a.speed) / 6 + 1;
    for (const j of want) {
      if (j.held || inside) continue; // already in the middle of it: others have to wait for us
      for (const b of this.holders.get(j.n) ?? []) if (b !== a && this.conflict(a, j, b)) return false;
      const c = this.claims.get(j.n);
      if (c && c.a !== a && c.until > this.time && canStop && c.a.edge >= 0 && this.conflict(a, j, c.a)) return false;
    }
    for (const j of want) {
      if (j.held) continue;
      j.held = true;
      let h = this.holders.get(j.n);
      if (!h) this.holders.set(j.n, (h = new Set()));
      h.add(a);
      if (this.claims.get(j.n)?.a === a) this.claims.delete(j.n);
    }
    return true;
  }

  /**
   * Is it safe to walk from (ax,az) to (bx,bz), taking `secs`? A bold walker only minds vehicles too
   * close to stop.
   */
  clearToCross(ax: number, az: number, bx: number, bz: number, secs: number, bold: boolean): boolean {
    const lx = bx - ax, lz = bz - az, l2 = lx * lx + lz * lz || 1;
    const p = { x: 0, z: 0, dx: 0, dz: 1 };
    for (const a of this.agents) {
      if (a.edge < 0 || Math.abs(a.x - ax) > 70 || Math.abs(a.z - az) > 70) continue;
      const t = VEHICLE_TYPES[a.type], hx = Math.sin(a.heading), hz = Math.cos(a.heading), reach = t.width / 2 + 1;
      const near = (x: number, z: number) => {
        const u = THREE.MathUtils.clamp(((x - ax) * lx + (z - az) * lz) / l2, 0, 1);
        return Math.hypot(x - ax - lx * u, z - az - lz * u) < reach;
      };
      for (const o of [0.5, 0.2, -0.2, -0.5]) if (near(a.x + hx * o * t.len, a.z + hz * o * t.len)) return false;
      if (a.speed < 0.4 || a.crashT > 0) continue;
      // along the way it is about to take, bends and all
      const far = (0.5 - AXLE) * t.len + a.speed * (bold ? 1.2 + a.speed / 6 : secs + 1);
      let i = 0;
      for (let d = 0; d <= far; d += 1.2) {
        i = this.at(a, a.d + d, i, p);
        if (near(p.x + p.dz * a.shift, p.z - p.dx * a.shift)) return false;
      }
    }
    return true;
  }

  /** after a crash: slide with tyre friction, spin down, two-wheelers fall over, then rejoin the lane */
  private slide(a: Agent, dt: number) {
    const t = VEHICLE_TYPES[a.type];
    a.x += a.cvx * dt; a.z += a.cvz * dt;
    const f = Math.exp(-(t.twoWheel ? 3.5 : 2.4) * dt);
    a.cvx *= f; a.cvz *= f;
    a.heading += a.spin * dt;
    a.spin *= Math.exp(-2.2 * dt);
    if (a.tilt) a.tilt = Math.min(Math.PI / 2 - 0.15, a.tilt + dt * 5);
    a.crashT -= dt;
    if (a.crashT <= 0) {
      // back onto the road: plan on from the nearest point of its edge, easing over to it while driving
      const e = this.graph.edges[a.edge], n = this.graph.nodes[e.a];
      const hx = Math.sin(a.heading), hz = Math.cos(a.heading), fx = a.x + hx * AXLE * t.len, fz = a.z + hz * AXLE * t.len;
      const s = THREE.MathUtils.clamp((fx - n.x) * e.dx + (fz - n.z) * e.dz, 0, e.len);
      a.tilt = 0; a.spin = 0; a.cvx = a.cvz = 0; a.crashT = 0; a.speed = 0;
      this.plan(a, a.edge, s, a.lane);
      a.shift = a.shiftTo = 0;
      a.ox = fx - a.path[0].x; a.oz = fz - a.path[0].z;
      a.rx = a.x - hx * AXLE * t.len; a.rz = a.z - hz * AXLE * t.len;
    }
  }

  private cell(x: number, z: number) { return (Math.floor(x / 16) + 2000) * 4000 + Math.floor(z / 16) + 2000; }

  /** Circles approximating every vehicle, for the player's collision. */
  circles(out: Circle[] = []): Circle[] {
    for (const a of this.agents) {
      if (a.edge < 0) continue;
      const t = VEHICLE_TYPES[a.type];
      const r = t.width / 2;
      const n = Math.max(1, Math.round(t.len / t.width));
      const hx = Math.sin(a.heading), hz = Math.cos(a.heading);
      for (let i = 0; i < n; i++) {
        const k = n === 1 ? 0 : (i / (n - 1) - 0.5) * (t.len - t.width);
        out.push({ x: a.x + hx * k, z: a.z + hz * k, r });
      }
    }
    return out;
  }

  private putCircle(x: number, z: number, r: number, who: number) {
    if (this.oN >= this.oX.length) return;
    const i = this.oN++, k = this.cell(x, z);
    this.oX[i] = x; this.oZ[i] = z; this.oR[i] = r; this.oWho[i] = who;
    this.oNext[i] = this.cells.get(k) ?? -1;
    this.cells.set(k, i);
  }

  /**
   * The first thing in the way along the next `look` metres, with the vehicle moving over to `shiftTo`
   * from the lane's middle: distance from the front bumper, its speed along our way and who it is
   * (vehicle index, -1 someone or something else, -2 the player).
   */
  private scan(a: Agent, me: number, look: number, shiftTo: number, slack: number, ignoreCars: boolean) {
    const t = VEHICLE_TYPES[a.type], p = { x: 0, z: 0, dx: 0, dz: 1 };
    const n = Math.min(63, Math.ceil(look / STEP)), d0 = a.d + (0.5 - AXLE) * t.len;
    let i = 0, x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    const over = shiftTo - a.shift;
    for (let k = 0; k <= n; k++) {
      const ds = k * STEP;
      i = this.at(a, d0 + ds, i, p);
      const sh = a.shift + Math.sign(over) * Math.min(Math.abs(over), (ds + 1) * 0.3), fade = Math.exp(-ds / 5);
      const x = (this.pX[k] = p.x + p.dz * sh + a.ox * fade), z = (this.pZ[k] = p.z - p.dx * sh + a.oz * fade);
      this.pDx[k] = p.dx; this.pDz[k] = p.dz;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    const best = { gap: Infinity, v: 0, who: -3 };
    const hx = Math.sin(a.heading), hz = Math.cos(a.heading);
    for (let cx = Math.floor((x0 - 3) / 16); cx <= Math.floor((x1 + 3) / 16); cx++)
      for (let cz = Math.floor((z0 - 3) / 16); cz <= Math.floor((z1 + 3) / 16); cz++)
        for (let o = this.cells.get((cx + 2000) * 4000 + cz + 2000) ?? -1; o >= 0; o = this.oNext[o]) {
          const who = this.oWho[o];
          if (who === me || (ignoreCars && who >= 0)) continue;
          const ox = this.oX[o], oz = this.oZ[o], r = this.oR[o];
          // things beside or behind our nose are not ahead of us
          if ((ox - this.pX[0]) * hx + (oz - this.pZ[0]) * hz < -0.2 * r) continue;
          if (who >= 0) {
            // side by side going the same way: whoever is in front goes first, so they never wait for each other
            const b = this.agents[who];
            if ((b.x - a.x) * hx + (b.z - a.z) * hz < 0 && Math.cos(b.heading - a.heading) > 0.3) continue;
          }
          const need = t.width / 2 + r + slack, n2 = need * need;
          for (let k = 0; k <= n; k++) {
            const dx = ox - this.pX[k], dz = oz - this.pZ[k];
            if (dx * dx + dz * dz > n2) continue;
            const gap = Math.max(0, k * STEP + dx * this.pDx[k] + dz * this.pDz[k] - r);
            if (gap < best.gap) {
              best.gap = gap; best.who = who; best.v = 0;
              if (who >= 0) {
                const b = this.agents[who];
                best.v = Math.max(0, b.speed * (Math.sin(b.heading) * this.pDx[k] + Math.cos(b.heading) * this.pDz[k]));
              }
            }
            break;
          }
        }
    return best;
  }

  /** nobody alongside in the way of moving over (dir: 1 left, -1 right) */
  private sideClear(a: Agent, me: number, dir: number): boolean {
    const t = VEHICLE_TYPES[a.type], hx = Math.sin(a.heading), hz = Math.cos(a.heading);
    for (let cx = Math.floor((a.x - 9) / 16); cx <= Math.floor((a.x + 9) / 16); cx++)
      for (let cz = Math.floor((a.z - 9) / 16); cz <= Math.floor((a.z + 9) / 16); cz++)
        for (let o = this.cells.get((cx + 2000) * 4000 + cz + 2000) ?? -1; o >= 0; o = this.oNext[o]) {
          if (this.oWho[o] === me) continue;
          const dx = this.oX[o] - a.x, dz = this.oZ[o] - a.z, r = this.oR[o];
          const side = (dx * hz - dz * hx) * dir;
          if (side > 0 && side < t.width / 2 + r + 0.25 && Math.abs(dx * hx + dz * hz) < t.len / 2 + r + 0.3) return false;
        }
    return true;
  }

  /**
   * player: position and radius of whatever the player is (on foot or driving).
   * view: camera forward on the ground plane, used to respawn cars out of sight.
   */
  update(dt: number, player: THREE.Vector3, playerR: number, view: THREE.Vector3, extraObstacles: Circle[] = []) {
    const g = this.graph, fu = this.furniture;
    this.time += dt;
    this.cells.clear();
    this.oN = 0;
    this.queue.clear();
    for (const q of this.rings) q.load = 0;
    this.agents.forEach((a, i) => {
      if (a.edge < 0) return;
      const ring = this.ringOf[a.edge];
      if (ring >= 0) this.rings[ring].load += VEHICLE_TYPES[a.type].len + 3;
      if (a.speed < 1) this.queue.set(a.edge, (this.queue.get(a.edge) ?? 0) + VEHICLE_TYPES[a.type].len + 1.5);
      const t = VEHICLE_TYPES[a.type], r = t.width / 2, n = Math.max(2, Math.ceil(t.len / t.width));
      const hx = Math.sin(a.heading), hz = Math.cos(a.heading);
      for (let k = 0; k < n; k++) {
        const o = (k / (n - 1) - 0.5) * (t.len - t.width);
        this.putCircle(a.x + hx * o, a.z + hz * o, r, i);
      }
    });
    for (const o of extraObstacles) this.putCircle(o.x, o.z, o.r, Math.hypot(o.x - player.x, o.z - player.z) < 0.6 ? -2 : -1);
    if (player.y < 3) this.putCircle(player.x, player.z, playerR, -2);

    const P = { x: 0, z: 0, dx: 0, dz: 1 };
    for (let me = 0; me < this.agents.length; me++) {
      const a = this.agents[me];
      const away = a.edge < 0 ? Infinity : Math.hypot(a.x - player.x, a.z - player.z);
      if (away > DESPAWN) {
        this.release(a);
        this.spawn(a, player, SPAWN_MIN, SPAWN_MAX, view);
        continue;
      }
      const t: VehicleType = VEHICLE_TYPES[a.type];
      if (a.crashT > 0) { this.slide(a, dt); continue; }
      if (dt <= 0) continue;
      const e = g.edges[a.edge], over = (0.5 - AXLE) * t.len, nose = a.d + over;
      let want = Math.min(t.maxSpeed, e.speed) * a.factor;

      // be slow enough by the time each bend starts
      for (const q of a.path) {
        if (q.v > 50 || q.d < a.d - 1) continue;
        if (q.d > a.d + 45) break;
        want = Math.min(want, Math.sqrt(q.v * q.v + 2 * 1.9 * Math.max(0, q.d - a.d)));
      }

      // places to stop: distance from the bumper
      let stop = Infinity, waiting = false;
      // traffic lights: stop at the line on red, and on amber unless too close to stop
      const sl = fu?.stopLine(a.edge);
      let red = false;
      if (fu && sl) {
        const lt = fu.light(sl), front = sl.s - a.s - over;
        if (lt !== Light.Green && front > -0.5 && !(lt === Light.Amber && front < a.speed * 1.1 + 0.5)) {
          stop = Math.min(stop, front - 0.3);
          red = true;
          waiting = front < 25;
        }
      }
      // buses pull in at stops for a few seconds
      const bs = (t.name === 'bus' || t.name === 'metrobus') ? fu?.busStop(a.edge) : undefined;
      if (bs && bs.id !== a.served) {
        const d = bs.s - a.s;
        if (d > -1.5) {
          stop = Math.min(stop, d + 0.4);
          if (d < 2 && a.speed < 0.5) {
            waiting = true;
            a.dwell += dt;
            if (a.dwell > 6) { a.served = bs.id; a.dwell = 0; }
          }
        } else a.served = bs.id;
      }

      // what is in the way
      while (a.jct.length && a.jct[0].dOut + t.len * (0.5 + AXLE) < a.d) {
        const j = a.jct.shift()!;
        if (j.held) this.holders.get(j.n)?.delete(a);
      }
      let ji = 0;
      while (ji < a.jct.length && a.jct[ji].held) ji++;
      const j = a.jct[ji];
      const brakeDist = (a.speed * a.speed) / 5;
      let look = 9 + a.speed * 1.4 + brakeDist;
      if (j && j.dIn - nose < 4) look = Math.max(look, j.dOut + t.len + 2 - nose);
      const slack = t.twoWheel ? 0.12 : 0.2;
      const lead = this.scan(a, me, look, a.shiftTo, slack, a.ghostT > 0);
      const byPlayer = lead.who === -2;

      // junctions: the main road plans ahead, side roads and right turns wait at the line until it is free
      if (j && !red) {
        const d = j.dIn - nose;
        const yields = (j.minor && !sl) || j.turn > 0.6;
        if (yields) want = Math.min(want, Math.max(2.6, Math.sqrt(2.6 * 2.6 + 2 * 1.9 * Math.max(0, d))));
        if (d < (yields ? 2.5 + a.speed * 0.5 : 6 + a.speed * 1.2 + brakeDist)) {
          // don't stop in the middle: only enter with room to leave on the far side
          const into = this.ringOf[j.from] < 0 ? this.ringOf[j.to] : -1;
          const full = into >= 0 && this.rings[into].load > this.rings[into].len * 0.4;
          const room = !full && (nose + lead.gap > j.dOut + t.len * 0.8 || lead.v > 2.5 || lead.who < -2);
          if (d < -1 || a.ghostT > 0) this.request(a, ji);
          else if (!(room || j.wait > 40) || !this.request(a, ji)) {
            if (d >= -1) {
              stop = Math.min(stop, d);
              j.wait += dt;
              if (j.wait > (j.minor ? 5 : 3) && (into < 0 ? room || j.wait > 40 : room && j.wait > 9)) this.claim(a, ji);
            }
          }
        }
      }
      if (a.ends) {
        const left = a.path[a.path.length - 1].d - a.d;
        if (left < 1) { this.release(a); a.edge = -1; continue; }
      }

      // go round something slow or standing if the other side is free
      a.thinkT -= dt;
      const keep = e.w >= 6 ? a.bias : 0;
      if (a.thinkT <= 0) {
        a.thinkT = 0.4 + rand() * 0.2;
        const clearRoad = !red && (!j || j.dIn - nose > 28) && !(sl && sl.s - a.s < 45) && a.jct.every((q) => q.dOut < a.d || q.dIn - nose > 28);
        let to = keep;
        const slow = (l: { gap: number; v: number; who: number }) => l.gap < 14 && l.v < Math.min(t.maxSpeed, e.speed) * 0.55 && l.who !== -3;
        const own = a.shiftTo === keep ? lead : this.scan(a, me, 16, keep, slack, false);
        if (clearRoad && slow(own) && (own.gap > 1.2 || a.shiftTo !== keep) && !(own.who >= 0 && this.agents[own.who].signal > 0)) {
          const wide = own.who >= 0 ? VEHICLE_TYPES[this.agents[own.who].type].width : own.who === -2 ? playerR * 2 : 0.7;
          const need = -(t.width / 2 + wide / 2 + 0.6);
          // stay on the tarmac
          const limit = -(e.w / 2 + g.laneOffset(a.edge, a.lane)) + t.width / 2 + 0.2;
          if (need > limit) {
            const ahead = this.scan(a, me, 22 + a.speed * 4, need, 0.15, false);
            if (ahead.gap > 16 + a.speed * 3 || (ahead.v > 3 && ahead.gap > 10)) to = need;
          }
        }
        // someone alongside: hold this line until past them
        if (Math.abs(to - a.shift) > 0.05 && !this.sideClear(a, me, Math.sign(to - a.shift))) to = a.shift;
        a.shiftTo = to;
      }

      // smooth car following: keep about a second behind, brake for what is slower
      const brake = 3, pull = t.twoWheel ? 2.4 : t.len > 6 ? 1.2 : 1.9;
      const ratio = a.speed / Math.max(want, 0.1);
      let acc = pull * (1 - ratio * ratio * ratio * ratio);
      acc = Math.max(acc, -3.2);
      const follow = (gap: number, v: number, s0: number, T: number) => {
        const s = s0 + Math.max(0, a.speed * T + (a.speed * (a.speed - v)) / (2 * Math.sqrt(pull * brake)));
        acc = Math.min(acc, pull * (1 - (s / Math.max(gap, 0.15)) ** 2));
      };
      if (lead.gap < Infinity) follow(lead.gap, lead.v, t.twoWheel ? 0.9 : 1.5, 0.9);
      if (stop < Infinity) follow(stop + 0.6, 0, 0.5, 0.25);
      acc = Math.max(acc, -8.5);
      const was = a.speed;
      a.speed = Math.max(0, a.speed + acc * dt);
      if (a.speed < 0.06 && acc < 0.3) a.speed = 0;
      a.braking = acc < -0.9 || (a.speed === 0 && was === 0) ? 0.25 : Math.max(0, a.braking - dt);

      // truly stuck (not at a light, not because of the player): slip through, or start afresh if nobody is watching
      a.ghostT -= dt;
      if (a.speed < 0.2 && !waiting && !byPlayer) {
        a.stopT += dt;
        const unseen = away > 130 || (away > 40 && ((a.x - player.x) * view.x + (a.z - player.z) * view.z) / away < 0.3);
        if (unseen && a.stopT > 12) { this.release(a); a.edge = -1; continue; }
        if (a.stopT > 30) {
          a.stopT = 0;
          a.ghostT = 2.5;
        }
      } else a.stopT = 0;

      a.honkT -= dt;
      if (byPlayer && lead.gap < 4 && a.speed < 1 && a.honkT <= 0) {
        a.honkT = 3 + rand() * 4;
        this.onHonk(away, a.type);
      }

      // move the front axle along the way; the rear one follows behind it
      const move = a.speed * dt;
      a.d += move;
      const sh = a.shiftTo - a.shift, side = Math.abs(sh) > 0.01 && this.sideClear(a, me, Math.sign(sh)) ? Math.min(Math.abs(sh), move * 0.3) : 0;
      a.shift += Math.sign(sh) * side;
      const fade = Math.exp(-move / 5);
      a.ox *= fade; a.oz *= fade;
      while (a.path.length > 2 && a.path[1].d < a.d - 14) a.path.shift();
      this.extend(a);
      const i = this.at(a, a.d, 0, P);
      const q = a.path[i], n = a.path[Math.min(i + 1, a.path.length - 1)];
      const cur = a.d - q.d < (n.d - q.d) / 2 || n.edge === q.edge ? q : n;
      a.edge = cur.edge;
      a.s = cur.es + (a.d - cur.d);
      const fx = P.x + P.dz * a.shift + a.ox, fz = P.z - P.dx * a.shift + a.oz;
      if (move > 1e-5) {
        let tx = fx - a.rx, tz = fz - a.rz;
        const L = Math.hypot(tx, tz) || 1, wb = 2 * AXLE * t.len;
        tx /= L; tz /= L;
        a.rx = fx - tx * wb; a.rz = fz - tz * wb;
        a.x = fx - tx * wb / 2; a.z = fz - tz * wb / 2;
        const h = Math.atan2(tx, tz), dh = Math.atan2(Math.sin(h - a.heading), Math.cos(h - a.heading));
        a.heading = h;
        const leanTo = t.twoWheel ? THREE.MathUtils.clamp((dh / dt) * a.speed * -0.09, -0.4, 0.4) : 0;
        a.lean += (leanTo - a.lean) * Math.min(1, 5 * dt);
      } else a.lean *= Math.exp(-5 * dt);
      const turn = a.jct.find((c) => c.dOut > a.d);
      a.signal = turn && turn.dIn - a.d < 30 && Math.abs(turn.turn) > 0.6 ? (turn.turn < 0 ? 1 : -1) : a.shiftTo < -0.8 ? -1 : 0;
    }

    // write instances, and track each type's extent over the vehicles actually on the road so the
    // camera can skip a type that's out of view (parked, zero-scaled slots would otherwise pull the
    // bounding sphere to the map origin)
    const box = this.boxes;
    for (const bx of box) bx.fill(Infinity, 0, 2), bx.fill(-Infinity, 2, 4);
    for (const a of this.agents) {
      const mesh = this.meshes[a.type];
      if (a.edge < 0) {
        this.m4.makeScale(0, 0, 0);
      } else {
        this.q.setFromEuler(this.eul.set(0, a.heading, a.tilt || a.lean, 'YXZ'));
        this.m4.compose(this.v3.set(a.x, ROAD_Y, a.z), this.q, this.one);
        const bx = box[a.type];
        if (a.x < bx[0]) bx[0] = a.x;
        if (a.z < bx[1]) bx[1] = a.z;
        if (a.x > bx[2]) bx[2] = a.x;
        if (a.z > bx[3]) bx[3] = a.z;
      }
      mesh.setMatrixAt(a.inst, this.m4);
    }
    this.meshes.forEach((m, i) => {
      m.instanceMatrix.needsUpdate = true;
      const bx = box[i];
      const sphere = (m.boundingSphere ??= new THREE.Sphere());
      if (bx[0] > bx[2]) {
        sphere.center.set(0, -1e5, 0); // none on the road
        sphere.radius = 0;
      } else {
        sphere.center.set((bx[0] + bx[2]) / 2, 1.5, (bx[1] + bx[3]) / 2);
        sphere.radius = Math.hypot(bx[2] - bx[0], bx[3] - bx[1]) / 2 + 8;
      }
      if (m.instanceColor) m.instanceColor.needsUpdate = false;
    });
    this.light();
  }

  /** brake lights on whoever is slowing, blinking indicators on whoever is about to turn */
  private light() {
    const { amber, red } = this.lamps;
    let na = 0, nr = 0;
    const on = this.time % 0.7 < 0.38;
    for (const a of this.agents) {
      if (a.edge < 0 || a.crashT > 0 || (a.braking <= 0 && !(a.signal && on))) continue;
      const t = VEHICLE_TYPES[a.type];
      if (t.name === 'bicycle' || t.name === 'escooter') continue;
      this.q.setFromEuler(this.eul.set(0, a.heading, a.lean, 'YXZ'));
      const y = t.len > 6 ? 1.0 : t.name === 'moto' ? 0.84 : 0.8, wide = t.twoWheel ? 0.15 : t.width / 2 - 0.14, back = t.len / 2 - 0.02;
      const put = (m: THREE.InstancedMesh, i: number, x: number, z: number, dy = 0) =>
        m.setMatrixAt(i, this.m4.compose(this.v3.set(x, y + dy, z).applyQuaternion(this.q).add(this.pos.set(a.x, ROAD_Y, a.z)), this.q, this.one));
      if (a.braking > 0) {
        if (t.twoWheel) put(red, nr++, 0, -back);
        else { put(red, nr++, wide, -back); put(red, nr++, -wide, -back); }
      }
      if (a.signal && on) { put(amber, na++, wide * a.signal, back, -0.1); put(amber, na++, wide * a.signal, -back, 0.13); }
    }
    amber.count = na; red.count = nr;
    amber.instanceMatrix.needsUpdate = red.instanceMatrix.needsUpdate = true;
  }
}
