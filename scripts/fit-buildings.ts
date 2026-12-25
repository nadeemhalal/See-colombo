// Keeps buildings off the streets. OpenStreetMap draws roads as lines without a real width, so with a
// guessed carriageway around them thousands of footprints stick out into the road. Walls are pulled back
// behind the kerb, a building a street runs right through is divided along it, and generated filler in
// the way is dropped. Running it again changes nothing.
//   npm run data:fit      applies it to public/data/city.json (npm run data:build includes it)
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import type { Building, CityData, Flat, Road } from '../src/types';
import { ROAD_TYPES } from '../src/types';

interface Seg { ax: number; az: number; dx: number; dz: number; len: number; r: number; street: boolean; road: number }
type Pt = [number, number];

/** these stand as hand-made models set out by hand (src/world/itc.ts, towers.ts) */
const MODELLED = /ratnadipa|altair|cinnamon life|one galle face/i;
/** clear ground wanted beyond the carriageway: room to walk on streets, a hand's breadth on service lanes */
const STREET = 0.9, LANE = 0.2;
const TRACK = 2.1; // half a train and a little air
const CELL = 24;
const SMALL = 9; // m2; anything less isn't worth keeping

const r1 = (v: number) => Math.round(v * 10) / 10;
function area(p: Pt[]) {
  let a = 0;
  for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; }
  return a / 2;
}
const toPts = (f: Flat): Pt[] => { const o: Pt[] = []; for (let i = 0; i < f.length; i += 2) o.push([f[i], f[i + 1]]); return o; };
function contains(p: Pt[], x: number, z: number) {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++)
    if (p[i][1] > z !== p[j][1] > z && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
}
function crossesItself(p: Pt[]) {
  const side = (a: Pt, b: Pt, c: Pt) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    for (let j = i + 2; j < p.length; j++) {
      if (i === 0 && j === p.length - 1) continue;
      const c = p[j], d = p[(j + 1) % p.length];
      if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true;
    }
  }
  return false;
}
/** drop points that lie (nearly) on the line between their neighbours */
function simplify(p: Pt[], tol: number): Pt[] {
  const out = p.filter((q, i) => { const o = p[(i + p.length - 1) % p.length]; return Math.hypot(q[0] - o[0], q[1] - o[1]) > 0.05; });
  // keep the two points furthest apart and thin out the chains between them
  if (out.length < 4) return out;
  let far = 0, fd = 0;
  out.forEach((q, i) => { const d = Math.hypot(q[0] - out[0][0], q[1] - out[0][1]); if (d > fd) { fd = d; far = i; } });
  const chain = (c: Pt[]): Pt[] => {
    const [a, b] = [c[0], c[c.length - 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-9;
    let k = 0, kd = tol;
    for (let i = 1; i < c.length - 1; i++) {
      const u = Math.max(0, Math.min(1, ((c[i][0] - a[0]) * (b[0] - a[0]) + (c[i][1] - a[1]) * (b[1] - a[1])) / (L * L)));
      const d = Math.hypot(c[i][0] - a[0] - (b[0] - a[0]) * u, c[i][1] - a[1] - (b[1] - a[1]) * u);
      if (d > kd) { kd = d; k = i; }
    }
    return k ? [...chain(c.slice(0, k + 1)).slice(0, -1), ...chain(c.slice(k))] : [a, b];
  };
  const r = [...chain(out.slice(0, far + 1)).slice(0, -1), ...chain([...out.slice(far), out[0]]).slice(0, -1)];
  return r.length >= 3 ? r : out;
}
/** the parts of a polygon where nx*x + nz*z >= d; a U-shaped one can fall into several */
function halfPlane(p: Pt[], nx: number, nz: number, d: number): Pt[][] {
  const f = p.map(([x, z]) => { const v = nx * x + nz * z - d; return Math.abs(v) < 1e-7 ? 1e-7 : v; });
  if (f.every((v) => v > 0)) return [p];
  if (f.every((v) => v < 0)) return [];
  // walk the outline as chains of inside points between an entry and an exit on the line
  const chains: { pts: Pt[]; a: number; b: number }[] = [];
  const n = p.length, along = (q: Pt) => -nz * q[0] + nx * q[1];
  const cut = (i: number, j: number): Pt => { const t = f[i] / (f[i] - f[j]); return [p[i][0] + (p[j][0] - p[i][0]) * t, p[i][1] + (p[j][1] - p[i][1]) * t]; };
  const start = f.findIndex((v, i) => v > 0 && f[(i + n - 1) % n] < 0);
  for (let k = 0; k < n; k++) {
    const i = (start + k) % n, prev = (i + n - 1) % n, next = (i + 1) % n;
    if (f[i] < 0) continue;
    if (f[prev] < 0) { const e = cut(prev, i); chains.push({ pts: [e], a: along(e), b: 0 }); }
    const c = chains[chains.length - 1];
    c.pts.push(p[i]);
    if (f[next] < 0) { const e = cut(i, next); c.pts.push(e); c.b = along(e); }
  }
  // neighbours on the line belong together: from each exit go on at the entry it is paired with
  const ends = chains.flatMap((c, i) => [{ t: c.a, c: i, entry: true }, { t: c.b, c: i, entry: false }]).sort((x, y) => x.t - y.t);
  const mate = new Map<number, number>();
  for (let i = 0; i + 1 < ends.length; i += 2) {
    const [x, y] = [ends[i], ends[i + 1]];
    if (x.entry === y.entry) return chains.map((c) => c.pts); // touching corners; close each on its own
    mate.set(x.entry ? y.c : x.c, x.entry ? x.c : y.c);
  }
  const used = new Set<number>(), out: Pt[][] = [];
  for (let i = 0; i < chains.length; i++) {
    if (used.has(i)) continue;
    const ring: Pt[] = [];
    for (let c = i; !used.has(c); c = mate.get(c)!) { used.add(c); ring.push(...chains[c].pts); }
    out.push(ring);
  }
  return out;
}

export function fitBuildings(buildings: Building[], fillerCount: number, roads: Road[], tracks: Flat[]) {
  const grid = new Map<number, Seg[]>();
  const key = (x: number, z: number) => (x + 5000) * 10000 + z + 5000;
  let roadId = 0;
  const lay = (p: Flat, r: number, street: boolean) => {
    roadId++;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], len = Math.hypot(dx, dz);
      if (len < 0.01) continue;
      const s: Seg = { ax: p[i], az: p[i + 1], dx: dx / len, dz: dz / len, len, r, street, road: roadId };
      const m = r + 1;
      for (let x = Math.floor((Math.min(p[i], p[i + 2]) - m) / CELL); x <= Math.floor((Math.max(p[i], p[i + 2]) + m) / CELL); x++)
        for (let z = Math.floor((Math.min(p[i + 1], p[i + 3]) - m) / CELL); z <= Math.floor((Math.max(p[i + 1], p[i + 3]) + m) / CELL); z++) {
          const c = grid.get(key(x, z));
          if (c) c.push(s); else grid.set(key(x, z), [s]);
        }
    }
  };
  for (const r of roads) {
    const cls = ROAD_TYPES[r.t];
    if (cls !== 'footway') lay(r.p, r.w / 2 + (cls === 'service' ? LANE : STREET), cls !== 'service');
  }
  for (const t of tracks) lay(t, TRACK, true);

  /** service lanes running under the building being worked on (a market hall, a hotel porch): left as they are */
  let under = new Set<number>();
  const near = (x: number, z: number) => {
    const c = grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? [];
    return under.size ? c.filter((s) => !under.has(s.road)) : c;
  };
  const around = (p: Pt[]) => {
    const xs = p.map((q) => q[0]), zs = p.map((q) => q[1]), out = new Set<Seg>();
    for (let x = Math.floor(Math.min(...xs) / CELL); x <= Math.floor(Math.max(...xs) / CELL); x++)
      for (let z = Math.floor(Math.min(...zs) / CELL); z <= Math.floor(Math.max(...zs) / CELL); z++)
        for (const s of grid.get(key(x, z)) ?? []) out.add(s);
    return out;
  };
  /** nearest point of a segment: distance to it, and the way out from there */
  const from = (s: Seg, x: number, z: number) => {
    const t = Math.max(0, Math.min(s.len, (x - s.ax) * s.dx + (z - s.az) * s.dz));
    const ox = x - s.ax - s.dx * t, oz = z - s.az - s.dz * t;
    return { d: Math.hypot(ox, oz), ox, oz };
  };
  const depth = (x: number, z: number) => { let m = 0; for (const s of near(x, z)) m = Math.max(m, s.r - from(s, x, z).d); return m; };
  const walk = (p: Pt[], step: number) => p.flatMap((a, i) => {
    const b = p[(i + 1) % p.length], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    return Array.from({ length: n }, (_, k): Pt => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  });
  const worst = (p: Pt[]) => walk(p, 0.8).reduce((m, q) => Math.max(m, depth(q[0], q[1])), 0);
  /** length of a street's middle line inside a polygon */
  const through = (s: Seg, p: Pt[], holes: Pt[][] = []) => {
    let l = 0;
    const n = Math.max(1, Math.ceil(s.len / 0.7));
    for (let k = 0; k < n; k++) {
      const t = ((k + 0.5) * s.len) / n, x = s.ax + s.dx * t, z = s.az + s.dz * t;
      if (contains(p, x, z) && !holes.some((h) => contains(h, x, z))) l += s.len / n; // a courtyard is open ground
    }
    return l;
  };

  /** move the bits of wall that stand in a road straight out of it */
  const pullBack = (p: Pt[]): Pt[] | null => {
    const q = walk(p, 1).map(([x, z]): Pt => {
      for (let k = 0; k < 12; k++) {
        let hit: { s: Seg; f: ReturnType<typeof from> } | null = null, m = 0.01;
        for (const s of near(x, z)) { const f = from(s, x, z); if (s.r - f.d > m) { m = s.r - f.d; hit = { s, f }; } }
        if (!hit || hit.f.d < 1e-3) break;
        const go = (hit.s.r + 0.02) / hit.f.d - 1;
        x += hit.f.ox * go; z += hit.f.oz * go;
      }
      return [x, z];
    });
    const out = simplify(q, 0.15);
    return out.length >= 3 && area(out) > SMALL && !crossesItself(out) && worst(out) < 0.35 ? out : null;
  };
  /** cut straight along a road, keeping both sides, or off its end, whichever leaves more standing */
  const cutBy = (p: Pt[], s: Seg): Pt[][] => {
    const nx = -s.dz, nz = s.dx, c = nx * s.ax + nz * s.az, a = s.dx * s.ax + s.dz * s.az, r = s.r + 0.05;
    const size = (l: Pt[][]) => l.reduce((m, q) => m + Math.abs(area(q)), 0);
    return [
      [...halfPlane(p, nx, nz, c + r), ...halfPlane(p, -nx, -nz, -c + r)],
      halfPlane(p, s.dx, s.dz, a + s.len + r),
      halfPlane(p, -s.dx, -s.dz, -a + r),
    ].sort((x, y) => size(y) - size(x))[0];
  };

  const stats = { pulledBack: 0, divided: 0, trimmed: 0, removed: 0, filler: 0, unchanged: 0 };
  const osm = buildings.length - fillerCount;
  const kept: Building[] = [], extra: Building[] = [], fill: Building[] = [];
  buildings.forEach((b, i) => {
    const p = toPts(b.p);
    if (MODELLED.test(b.n ?? '')) { kept.push(b); return; }
    const segs = [...around(p)], holes = (b.holes ?? []).map(toPts);
    const inside = segs.filter((s) => s.street && through(s, p, holes) > 0.6);
    under = new Set(i < osm ? segs.filter((s) => !s.street && through(s, p, holes) > 0.6).map((s) => s.road) : []);
    const bad = worst(p);
    if (i >= osm) {
      // stand well clear or not at all
      if (inside.length || bad > 0.4 || segs.some((s) => through(s, p) > 0.6)) stats.filler++; else fill.push(b);
      return;
    }
    if (bad <= 0.36 && !inside.length) { stats.unchanged++; kept.push(b); return; }

    let done: Pt[][] = [];
    if (!inside.length) { const q = pullBack(p); if (q) { done = [q]; stats.pulledBack++; } }
    if (!done.length) {
      let work = [p];
      for (let pass = 0; pass < 14 && work.length; pass++) {
        const next: Pt[][] = [];
        for (const w of work) {
          if (Math.abs(area(w)) < SMALL) continue;
          const mine = [...around(w)].filter((s) => s.street).map((s) => ({ s, l: through(s, w) })).sort((x, y) => y.l - x.l);
          if (mine.length && mine[0].l > 0.6) { next.push(...cutBy(w, mine[0].s)); continue; }
          if (worst(w) <= 0.36) { done.push(w); continue; }
          const q = pullBack(w);
          if (q) { done.push(q); continue; }
          // awkward corner: cut along whichever road reaches in furthest
          let far: Seg | null = null, fd = 0.05;
          for (const [x, z] of walk(w, 0.8)) for (const s of near(x, z)) { const d = s.r - from(s, x, z).d; if (d > fd) { fd = d; far = s; } }
          if (far) next.push(...cutBy(w, far)); else done.push(w);
        }
        work = next;
      }
      const all = Math.abs(area(p));
      done = done.map((q) => simplify(q, 0.1)).filter((q) => q.length >= 3 && Math.abs(area(q)) > Math.max(SMALL, all * 0.06));
      if (!done.length) { stats.removed++; return; }
      if (done.length > 1) stats.divided++; else stats.trimmed++;
      done.sort((x, y) => Math.abs(area(y)) - Math.abs(area(x)));
    }
    done.forEach((q, k) => {
      if (area(q) < 0) q.reverse();
      const n: Building = { ...b, p: q.flatMap(([x, z]) => [r1(x), r1(z)]) };
      if (b.holes) {
        n.holes = b.holes.filter((h) => toPts(h).every(([x, z]) => contains(q, x, z)));
        if (!n.holes.length) delete n.holes;
      }
      if (k) { delete n.n; extra.push(n); } else kept.push(n);
    });
  });
  return { buildings: [...kept, ...extra, ...fill], fillerCount: fill.length, stats };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2] ?? 'public/data/city.json';
  const city = JSON.parse(readFileSync(file, 'utf8')) as CityData;
  const before = city.buildings.length;
  const r = fitBuildings(city.buildings, city.fillerCount, city.roads, city.trains?.routes ?? []);
  city.buildings = r.buildings;
  city.fillerCount = r.fillerCount;
  writeFileSync(file, JSON.stringify(city));
  console.log(`${before} buildings -> ${r.buildings.length}`, r.stats);
}
