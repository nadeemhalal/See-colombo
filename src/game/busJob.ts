import type { CityData } from '../types';
import type { Pedestrians } from '../people/pedestrians';
import type { Vehicle } from '../player/vehicle';
import type { RoadGraph } from '../traffic/roadGraph';
import type { StreetFurniture } from '../world/streetFurniture';
import { placeXZ } from './places';
import { STOP_NAMES } from './stopNames';
import { Beacon, km, rs, type Menu, type Wallet } from './wallet';

interface Line { id: string; name: string; kind: 'bus' | 'metrobus'; note: string; fare: number; via: [number, number][] }
/** the parts of real routes that lie on the map */
export const LINES: Line[] = [
  { id: 'CM01', name: 'Metro CM01', kind: 'metrobus', note: 'Pettah – Borella – Rajagiriya road', fare: 60, via: [[6.935, 79.8529], [6.9165, 79.8631], [6.9146, 79.8776], [6.911, 79.8852]] },
  { id: 'CM06', name: 'Metro CM06', kind: 'metrobus', note: 'Kollupitiya – Bambalapitiya', fare: 50, via: [[6.9174, 79.8477], [6.8933, 79.8556]] },
  { id: '101', name: 'SLTB 101', kind: 'bus', note: 'Fort – Galle Road – Wellawatte', fare: 40, via: [[6.9343, 79.849], [6.9216, 79.8462], [6.8893, 79.8569], [6.8744, 79.8614]] },
  { id: '103', name: 'SLTB 103', kind: 'bus', note: 'Fort – Borella – Narahenpita', fare: 40, via: [[6.9333, 79.8567], [6.9146, 79.8776], [6.9079, 79.876], [6.8919, 79.8769]] },
  { id: '138', name: 'SLTB 138', kind: 'bus', note: 'Pettah – Town Hall – Nugegoda', fare: 40, via: [[6.935, 79.8529], [6.9165, 79.8631], [6.8976, 79.8607], [6.8785, 79.8747], [6.8727, 79.892]] },
];

export interface BusStopAt { x: number; z: number; /** along the route */ s: number; name: string; dx: number; dz: number }
export interface Route { line: Line; path: number[]; cum: number[]; stops: BusStopAt[] }

/** Bus driving: follow the line, pull in at each stop, let people on and off, collect the fares. */
export class BusJob {
  beacon = new Beacon(0x35c2ff);
  route: Route | null = null;
  private cache = new Map<string, Route | null>();
  private i = 0;
  private first = 0;
  private aboard = 0;
  private takings = 0;
  private legT = 0;
  private par = 0;
  private knocks = 0;
  private awayT = 0;
  private serve: { t: number; off: number; on: number; next: number; people: number[]; bonus: number } | null = null;
  private waiting: number[] = [];
  private missed = 0;
  private served = 0;
  private back = false;

  constructor(private city: CityData, private graph: RoadGraph, private furniture: StreetFurniture, private peds: Pedestrians, private wallet: Wallet, private menu: Menu, private ding: () => void) {}
  get active() { return !!this.route; }

  // ---------------------------------------------------------------- the line on the map

  private node(x: number, z: number) {
    const g = this.graph;
    let best = -1, bd = Infinity;
    for (const id of g.edgesNear(x, z, 220)) { const e = g.edges[id], n = g.nodes[e.a], d = Math.hypot(n.x - x, n.z - z) + (e.cls >= 4 ? 45 : 0) + (e.cls === 0 ? 500 : 0); if (d < bd) { bd = d; best = e.a; } }
    return best;
  }
  /** the nearest few nodes on main roads, one for each way along the road: the right side of a divided road isn't known yet */
  private nodes(x: number, z: number): number[] {
    const g = this.graph, best = new Map<number, [number, number]>();
    for (const id of g.edgesNear(x, z, 170)) {
      const e = g.edges[id], n = g.nodes[e.a];
      if (e.cls === 0 || e.cls >= 5) continue;
      const d = Math.hypot(n.x - x, n.z - z) + (e.cls === 4 ? 45 : 0), k = (e.oneway ? 10 : 0) + (Math.round(Math.atan2(e.dx, e.dz) / (Math.PI / 2)) + 4) % 4;
      if (d < (best.get(k)?.[0] ?? Infinity)) best.set(k, [d, e.a]);
    }
    const near = [...new Set([...best.values()].sort((a, b) => a[0] - b[0]).map((q) => q[1]))].slice(0, 4);
    return near.length ? near : [this.node(x, z)];
  }
  /** quickest way between two nodes by main roads; `last`: the node just come from, so that it doesn't turn back on itself */
  private way(a: number, b: number, last: number): number[] | null {
    const g = this.graph, cost = new Map<number, number>([[a, 0]]), from = new Map<number, number>(), heap: [number, number][] = [[0, a]], done = new Set<number>(), T = g.nodes[b];
    while (heap.length) {
      const [, n] = heap[0], end = heap.pop()!;
      if (heap.length) { heap[0] = end; for (let i = 0; ;) { let m = i; for (const c of [2 * i + 1, 2 * i + 2]) if (c < heap.length && heap[c][0] < heap[m][0]) m = c; if (m === i) break; [heap[i], heap[m]] = [heap[m], heap[i]]; i = m; } }
      if (n === b) { const out: number[] = []; for (let q = b; q !== a;) { const e = from.get(q)!; out.push(e); q = g.edges[e].a; } return out.reverse(); }
      if (done.has(n)) continue;
      done.add(n);
      const c0 = cost.get(n)!, back = n === a ? last : g.edges[from.get(n)!].a;
      for (const id of g.nodes[n].out) {
        const e = g.edges[id];
        if (e.b === back || e.cls === 0) continue;
        const c = c0 + (e.len / 10) * [1, 1, 1, 1.15, 1.6, 3.4][e.cls];
        if (c >= (cost.get(e.b) ?? Infinity)) continue;
        cost.set(e.b, c); from.set(e.b, id);
        const q = g.nodes[e.b];
        heap.push([c + Math.hypot(q.x - T.x, q.z - T.z) / 10, e.b]);
        for (let i = heap.length - 1; i > 0;) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[i], heap[p]] = [heap[p], heap[i]]; i = p; }
      }
    }
    return null;
  }
  /** the way by road between two places, as x, z pairs */
  guide(x: number, z: number, tx: number, tz: number): number[] | null {
    const g = this.graph, a = this.node(x, z), b = this.node(tx, tz), w = a >= 0 && b >= 0 && a !== b ? this.way(a, b, -1) : null;
    return w && [x, z, ...w.flatMap((id) => [g.nodes[g.edges[id].b].x, g.nodes[g.edges[id].b].z]), tx, tz];
  }
  /** a place to park a bus at the start of a line, on the kerb just before or after the first stop */
  stand(line: Line, ok: (x: number, z: number) => boolean): [number, number, number] | null {
    const r = this.plan(line, false);
    if (!r) return null;
    for (const beside of [1.7, 0.6, -1.4]) for (let i = 0; i + 1 < r.cum.length && r.cum[i] < 420; i++) {
      const len = r.cum[i + 1] - r.cum[i], ax = r.path[i * 2], az = r.path[i * 2 + 1], dx = (r.path[i * 2 + 2] - ax) / len, dz = (r.path[i * 2 + 3] - az) / len, w = this.graph.edgesNear(ax, az, 1).map((id) => this.graph.edges[id]).find((e) => Math.abs(e.dx * dx + e.dz * dz) > 0.99)?.w ?? 8;
      for (let s = 9; s < len - 9; s += 5) {
        const off = w / 2 + beside, x = ax + dx * s + dz * off, z = az + dz * s - dx * off;
        let free = true;
        for (let u = -7; u <= 7 && free; u += 2) for (const v of [-1.5, 0, 1.5]) if (!ok(x + dx * u + dz * v, z + dz * u - dx * v)) { free = false; break; }
        // and nothing in front while it pulls out into the lane
        for (let u = -4; u <= 22 && free; u++) for (const v of u < 8 ? [-2.5, -3.4, -4.3] : [-4.3, -3.4, -2.5, -1.5, 0, 1.2 - (u - 8) * 0.2]) { if (!ok(x + dx * u + dz * v, z + dz * u - dx * v)) { free = false; break; } }
        if (free) return [x, z, Math.atan2(dx, dz)];
      }
    }
    return null;
  }
  plan(line: Line, back: boolean): Route | null {
    const key = line.id + back;
    const known = this.cache.get(key);
    if (known !== undefined) return known;
    const g = this.graph, via = (back ? [...line.via].reverse() : line.via).map(([la, lo]) => this.nodes(...placeXZ(this.city, la, lo)));
    let edges: number[] = [];
    const long = (w: number[]) => w.reduce((a, id) => a + g.edges[id].len, 0);
    // leg by leg, trying each side of the road at the far end and looking one leg ahead
    let from = via[0];
    for (let k = 1; k < via.length; k++) {
      let best: number[] | null = null, bc = Infinity;
      for (const a of from) for (const b of via[k]) {
        const w = a === b ? null : this.way(a, b, edges.length ? g.edges[edges[edges.length - 1]].a : -1);
        if (!w) continue;
        const on = via[k + 1] ? this.way(b, via[k + 1][0], g.edges[w[w.length - 1]].a) : [], c = long(w) + (on ? long(on) : 5000);
        if (c < bc) { bc = c; best = w; }
      }
      if (!best) continue;
      edges = edges.concat(best);
      from = [g.edges[best[best.length - 1]].b];
    }
    let r: Route | null = null;
    if (edges.length) {
      const path = [g.nodes[g.edges[edges[0]].a].x, g.nodes[g.edges[edges[0]].a].z], cum = [0], raw: BusStopAt[] = [];
      let len = 0;
      const stop = (id: number, s: number): BusStopAt => {
        const e = g.edges[id], A = g.nodes[e.a], off = Math.max(1.2, e.w / 2 - 1.5), x = A.x + e.dx * s + e.dz * off, z = A.z + e.dz * s - e.dx * off;
        return { x, z, s: len + s, name: this.name(x, z), dx: e.dx, dz: e.dz };
      };
      for (const id of edges) {
        const e = g.edges[id], m = this.furniture.busStop(id);
        if (m) raw.push(stop(id, m.s));
        len += e.len;
        path.push(g.nodes[e.b].x, g.nodes[e.b].z); cum.push(len);
      }
      // both ends, and real stops no closer together than a couple of streets
      const total = len, along = (s: number) => {
        len = 0;
        for (const id of edges) { if (len + g.edges[id].len >= s) return stop(id, s - len); len += g.edges[id].len; }
        return null;
      };
      const stops: BusStopAt[] = [];
      const first = raw[0]?.s < 150 ? raw[0] : along(Math.min(25, total / 3)), end = raw.length && total - raw[raw.length - 1].s < 150 ? raw[raw.length - 1] : along(total - 12);
      if (first) stops.push(first);
      const add = (q: BusStopAt) => {
        // long stretches where the map has no stops get some, named after the road
        const from = stops[stops.length - 1], n = from ? Math.floor((q.s - from.s) / 850) : 0;
        for (let k = 1; k <= n; k++) { const m = along(from.s + ((q.s - from.s) * k) / (n + 1)); if (m && m.name !== stops[stops.length - 1].name && m.name !== q.name) stops.push(m); }
        stops.push(q);
      };
      for (const q of raw) if (q.s - stops[stops.length - 1].s > 430 && (!end || (end.s - q.s > 330 && q.name !== end.name)) && q.name !== stops[stops.length - 1].name) add(q);
      if (end && end !== first) add(end);
      if (stops.length > 2) r = { line, path, cum, stops };
    }
    if (!r) console.warn('No way for the bus line', key);
    this.cache.set(key, r);
    return r;
  }
  private name(x: number, z: number) {
    let best = '', bd = 230;
    for (const [n, la, lo] of STOP_NAMES) { const [px, pz] = placeXZ(this.city, la, lo), d = Math.hypot(px - x, pz - z); if (d < bd) { bd = d; best = n; } }
    if (best) return best;
    let road = ''; bd = 60;
    for (const r of this.city.roads) if (r.n && r.t < 6) for (let i = 0; i < r.p.length; i += 2) { const d = Math.hypot(r.p[i] - x, r.p[i + 1] - z); if (d < bd) { bd = d; road = r.n; } }
    if (road) return road.match(/\((.+)\)/)?.[1] ?? road;
    return this.city.places.reduce((a, b) => (Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a)).n;
  }

  // ---------------------------------------------------------------- the job

  choose(bus: Vehicle) {
    if (this.route) { this.menu.show(this.route.line.name, `Stop ${Math.min(this.i + 1, this.route.stops.length)} of ${this.route.stops.length} · takings ${rs(this.takings)}`, [{ label: 'End the shift here', go: () => this.end('Shift over.') }]); return; }
    const kind = bus.type.name;
    this.menu.show(kind === 'metrobus' ? 'Metro bus: choose your route' : 'SLTB bus: choose your route', 'Pull in at each stop. You keep the fares, and more for being on time.', LINES.filter((l) => l.kind === kind).map((l) => ({ label: `${l.name}  ${l.note}`, go: () => this.begin(l, bus.pos.x, bus.pos.z) })));
  }
  begin(line: Line, x: number, z: number, back?: boolean) {
    const a = this.plan(line, false), b = this.plan(line, true), far = (r: Route | null) => (r ? Math.hypot(r.stops[0].x - x, r.stops[0].z - z) : Infinity);
    this.back = back ?? far(b) < far(a);
    const r = this.back ? b ?? a : a ?? b;
    if (!r) { this.wallet.toast('That route isn’t running today.'); return; }
    this.route = r;
    // already on the line: the next stop ahead, rather than one behind
    const at = this.along(x, z, 300);
    this.i = Math.max(0, r.stops.findIndex((q) => q.s > at + 25));
    if (at <= 0 || at > 480) this.i = 0;
    this.first = this.i; this.aboard = this.takings = this.knocks = this.missed = this.served = this.awayT = 0; this.serve = null;
    this.aim(x, z);
    this.wallet.toast(`${line.name} to ${r.stops[r.stops.length - 1].name}. Pick up your first passengers at ${r.stops[this.i].name}: follow the blue beam.`, 7);
  }
  private aim(x: number, z: number) {
    const q = this.route!.stops[this.i], prev = this.i > this.first ? this.route!.stops[this.i - 1] : null;
    this.beacon.put(q.x, q.z);
    this.legT = 0;
    this.par = (prev ? q.s - prev.s : Math.hypot(q.x - x, q.z - z) * 1.35) / 7 + 22;
  }
  end(msg: string) {
    if (!this.route) return;
    this.peds.scatter(this.waiting); this.waiting = [];
    if (this.serve) this.peds.scatter(this.serve.people);
    this.serve = null;
    this.wallet.toast(`${msg} You took ${rs(this.takings)} from ${this.served} stop${this.served === 1 ? '' : 's'}.`, 7);
    this.route = null;
    this.beacon.hide();
  }
  bump(strength: number) { if (this.route && this.aboard && strength > 4) { this.knocks++; if (this.knocks < 4) this.wallet.toast('Your passengers are complaining. Drive gently.'); } }

  /** bus: the one being driven, if any */
  update(dt: number, bus: Vehicle | null, px: number, pz: number) {
    const r = this.route;
    if (!r) return;
    if (!bus || bus.type.name !== r.line.kind) {
      this.awayT += dt;
      this.wallet.panel(r.line.name, `Get back in the bus · ${Math.max(0, Math.ceil(45 - this.awayT))} s`);
      if (this.awayT > 45) this.end('You left your bus.');
      return;
    }
    this.awayT = 0;
    this.legT += dt;
    const q = r.stops[this.i], last = this.i === r.stops.length - 1, hx = Math.sin(bus.heading), hz = Math.cos(bus.heading);
    // the front door, on the left
    const door = { x: bus.pos.x + hx * bus.h.half * 0.86 + hz * (bus.h.r + 0.3), z: bus.pos.z + hz * bus.h.half * 0.86 - hx * (bus.h.r + 0.3) };
    const d = Math.hypot(q.x - bus.pos.x - hx * bus.h.half * 0.8, q.z - bus.pos.z - hz * bus.h.half * 0.8);
    this.beacon.update(px, pz);
    if (this.serve) {
      const v = this.serve;
      v.t -= dt; v.next -= dt;
      if (v.next <= 0 && Math.abs(bus.speed) < 0.6) {
        v.next = 0.55;
        if (v.off > 0) { v.off--; this.aboard--; if (v.off < 3) this.peds.alight(door.x, door.z, bus.pos.x, bus.pos.z); }
        else if (v.on > 0) {
          v.on--; this.aboard++;
          const p = v.people.pop();
          if (p !== undefined) this.peds.boardAt(p, door.x, door.z);
          const fare = Math.round((r.line.fare + ((r.stops[r.stops.length - 1].s - q.s) / 1000) * 9 * Math.random()) / 5) * 5;
          this.takings += fare; v.bonus += fare;
        }
      }
      const gone = d > 16;
      if (gone || (v.off <= 0 && v.on <= 0 && v.t <= 0)) {
        this.peds.scatter(v.people);
        const fares = v.bonus, prompt = this.legT < this.par ? 60 + Math.round(this.par / 10) * 10 : 0;
        this.takings += prompt; this.served++;
        if (fares + prompt) this.wallet.earn(fares + prompt);
        this.serve = null;
        this.ding();
        if (last) {
          const care = Math.max(0, 1 - this.knocks * 0.2 - this.missed * 0.25), bonus = Math.round((this.takings * 0.25 * care) / 10) * 10, line = r.line, back = !this.back;
          if (bonus) { this.takings += bonus; this.wallet.earn(bonus); }
          this.end(`Last stop.${bonus ? ` Shift bonus ${rs(bonus)}.` : ''}`);
          this.menu.show(line.name, 'Drive the return trip?', [{ label: 'Start the return trip', go: () => this.begin(line, bus.pos.x, bus.pos.z, back) }]);
          return;
        }
        if (fares || prompt) this.wallet.toast(`Fares ${rs(fares)}${prompt ? ` + ${rs(prompt)} for being on time` : ''}. Next: ${r.stops[this.i + 1].name}.`);
        this.i++;
        this.aim(bus.pos.x, bus.pos.z);
        return;
      }
      this.wallet.panel(q.name, `${v.off > 0 ? 'Letting people off' : v.on > 0 ? 'Letting people on' : 'Closing the doors'} · ${this.aboard} aboard`);
      return;
    }
    // somebody at the stop by the time you get there
    if (d < 170 && !last && !this.waiting.length) this.waiting = this.peds.waitForBus(q.x, q.z, q.dx, q.dz, 2 + Math.floor(Math.random() * 4), px, pz);
    if (d < 9 && Math.abs(bus.speed) < 0.5) {
      const on = last ? 0 : Math.max(this.waiting.length, 2) + Math.floor(Math.random() * 4);
      this.serve = { t: 2.5, off: last ? this.aboard : Math.floor(this.aboard * Math.random() * 0.45), on, next: 0.7, people: this.waiting, bonus: 0 };
      this.waiting = [];
      this.ding();
      return;
    }
    if (this.i > this.first && !last && this.along(bus.pos.x, bus.pos.z, q.s) > q.s + 75) {
      this.missed++;
      this.peds.scatter(this.waiting); this.waiting = [];
      this.wallet.toast(`You drove past ${q.name}. Next: ${r.stops[this.i + 1].name}.`);
      this.i++;
      this.aim(bus.pos.x, bus.pos.z);
      return;
    }
    const left = this.par - this.legT;
    this.wallet.panel(`${r.line.id}: ${q.name}`, `${d < 25 ? 'Stop in the beam' : km(d)} · ${this.aboard} aboard · stop ${this.i + 1} of ${r.stops.length} · ${left > 0 ? `on time ${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}` : 'late'}`);
  }
  /** how far along the line (x, z) is, looking only near s so that a loop isn't mistaken; 0 when off it */
  private along(x: number, z: number, s: number) {
    const { path: p, cum } = this.route!;
    let best = 0, bd = 22;
    for (let i = 0; i + 1 < cum.length; i++) {
      if (cum[i + 1] < s - 200 || cum[i] > s + 260) continue;
      const dx = p[i * 2 + 2] - p[i * 2], dz = p[i * 2 + 3] - p[i * 2 + 1], l2 = dx * dx + dz * dz || 1, u = Math.max(0, Math.min(1, ((x - p[i * 2]) * dx + (z - p[i * 2 + 1]) * dz) / l2));
      const d = Math.hypot(p[i * 2] + dx * u - x, p[i * 2 + 1] + dz * u - z);
      if (d < bd) { bd = d; best = cum[i] + Math.sqrt(l2) * u; }
    }
    return best;
  }
}
