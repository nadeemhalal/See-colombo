import * as THREE from 'three';
import { AREA_KINDS, type CityData, type Flat } from '../types';
import type { Collision } from './collision';
import { MeshBuilder, flatPolygon } from './geom';

// ITC Ratnadipa and Sapphire Residences on Galle Road. OpenStreetMap has both towers and the sky bridge as
// one outline with one height, which came out as a solid wall. Heights from published figures: residences
// about 224 m (48 storeys), hotel about 140 m (29), bridge about 55 m long and 100 m up. The rest is from photos.

const OSM_NAME = /^sapphire residenc/i;
/** centre of the site; the model is built around it */
const CX = 300, CZ = 1060;

// the two towers, from the OSM outline (city metres)
const NORTH: Flat = [295.5, 995, 300, 994, 304.9, 994.7, 307.8, 996.6, 310.9, 1000.4, 312.1, 1006.9, 312.6, 1014.4, 313.5, 1018.4, 315.3, 1021.9, 318.4, 1027.6, 319.9, 1033.6, 319.3, 1038.6, 316.5, 1043.5, 312.7, 1046, 266.6, 1046.2, 260.4, 1044.6, 256.4, 1041.5, 252.9, 1035.9, 252.6, 1029.8, 255.4, 1024.7, 261, 1019.4, 291.2, 997.1];
const SOUTH: Flat = [319, 1080, 323.1, 1078, 327.4, 1077, 332, 1077.7, 334.8, 1079.5, 337.7, 1083.1, 338.9, 1089.3, 339.4, 1096.4, 340.2, 1100.2, 341.9, 1103.5, 344.8, 1108.9, 346.3, 1114.7, 345.7, 1119.4, 343.1, 1124.1, 339.5, 1126.4, 295.7, 1126.6, 289.8, 1125.1, 286, 1122.1, 282.6, 1116.9, 282.4, 1111, 285, 1106.2, 290.3, 1101.1];
const PODIUM: Flat = [264, 1044, 312, 1044, 322, 1052, 326, 1068, 322, 1083, 300, 1097, 287, 1106, 276, 1098, 268, 1084, 263, 1068, 261, 1054];
const PODIUM_H = 17;

/** kerb side of the forecourt: Galle Road runs at a slant here */
const kerb = (z: number) => 230 + (z - 1000) * 0.31;

/**
 * Hand the site over to the model. Call right after loading the city: the OSM block is left to this file,
 * the made-up filler houses standing on the hotel's forecourt go, and lawn, paving and palms take their place.
 */
export function prepareItcSite(city: CityData) {
  const itc = city.buildings.find((b) => OSM_NAME.test(b.n ?? '') && Math.hypot(b.p[0] - CX, b.p[1] - CZ) < 150);
  if (!itc) return;
  itc.model = true;
  for (const b of city.buildings) {
    if (b.n || b === itc || b.p.length !== 8) continue;
    const x = (b.p[0] + b.p[2] + b.p[4] + b.p[6]) / 4, z = (b.p[1] + b.p[3] + b.p[5] + b.p[7]) / 4;
    if (z > 990 && z < 1140 && x > kerb(z) - 5 && x < 300) { b.model = true; b.p = []; }
  }
  const lawn = AREA_KINDS.indexOf('grass'), paved = AREA_KINDS.indexOf('paved');
  city.areas.push(
    { k: lawn, p: [kerb(990) - 4, 990, kerb(990) + 8, 990, kerb(1140) + 8, 1140, kerb(1140) - 4, 1140] },
    { k: paved, p: [kerb(990) + 8, 990, 292, 986, 318, 998, 326, 1030, 332, 1060, 344, 1080, 350, 1118, 338, 1130, 290, 1131, kerb(1140) + 8, 1140] },
  );
  for (let i = 0; i < 17; i++) {
    const z = 993 + i * 9;
    city.trees.push(kerb(z) + 3 + (i % 3), z, 0, 0.9 + ((i * 7) % 4) / 10);
    if (i % 2 && Math.abs(z - 1070) > 14) city.trees.push(kerb(z) + 7, z + 4, 0, 0.8 + ((i * 5) % 3) / 10);
  }
}

// ---------- shapes ----------

interface Ring { x: number[]; z: number[]; nx: number[]; nz: number[]; s: number[]; len: number; n: number }

/** round the corners, then space the points evenly; coordinates become relative to the site's centre */
function ringOf(p: Flat, step: number): Ring {
  let pts: [number, number][] = [];
  for (let i = 0; i < p.length; i += 2) pts.push([p[i] - CX, p[i + 1] - CZ]);
  for (let k = 0; k < 2; k++) {
    pts = pts.flatMap((a, i) => {
      const b = pts[(i + 1) % pts.length];
      return [[a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]] as [number, number][];
    });
  }
  const cum = [0];
  pts.forEach((a, i) => { const b = pts[(i + 1) % pts.length]; cum.push(cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1])); });
  const len = cum[pts.length], n = Math.round(len / step);
  const r: Ring = { x: [], z: [], nx: [], nz: [], s: [], len, n };
  for (let i = 0, k = 0; i < n; i++) {
    const d = (i / n) * len;
    while (cum[k + 1] < d) k++;
    const f = (d - cum[k]) / (cum[k + 1] - cum[k]), a = pts[k], b = pts[(k + 1) % pts.length];
    r.x.push(a[0] + (b[0] - a[0]) * f); r.z.push(a[1] + (b[1] - a[1]) * f); r.s.push(d);
  }
  for (let i = 0; i < n; i++) {
    const a = (i + n - 1) % n, b = (i + 1) % n, dx = r.x[b] - r.x[a], dz = r.z[b] - r.z[a], L = Math.hypot(dx, dz);
    r.nx.push(dz / L); r.nz.push(-dx / L); // the outlines run so that this points outwards
  }
  return r;
}

/** a point on the ring at fraction t of its length, pushed out by d */
function at(r: Ring, t: number, d: number): [number, number, number, number] {
  const f = (((t % 1) + 1) % 1) * r.n, i = Math.floor(f) % r.n, j = (i + 1) % r.n, k = f - Math.floor(f);
  const m = (a: number[]) => a[i] + (a[j] - a[i]) * k;
  return [m(r.x) + m(r.nx) * d, m(r.z) + m(r.nz) * d, m(r.nx), m(r.nz)];
}

const builder = () => new MeshBuilder(false, { aU: 1 });

/** upright band around the ring, d metres out from it */
function band(mb: MeshBuilder, r: Ring, d: number, y0: number, y1: number) {
  const base = mb.count;
  for (let i = 0; i <= r.n; i++) {
    const k = i % r.n, u = [i === r.n ? r.len : r.s[k]], x = r.x[k] + r.nx[k] * d, z = r.z[k] + r.nz[k] * d;
    mb.vert(x, y0, z, r.nx[k], 0, r.nz[k], undefined, { aU: u });
    mb.vert(x, y1, z, r.nx[k], 0, r.nz[k], undefined, { aU: u });
  }
  for (let i = 0; i < r.n; i++) {
    const a = base + i * 2, n = [r.nx[i], 0, r.nz[i]] as const;
    mb.triFacing(a, a + 2, a + 1, ...n); mb.triFacing(a + 1, a + 2, a + 3, ...n);
  }
}

/** level strip between two distances from the ring; up = 1 faces the sky, -1 the ground */
function shelf(mb: MeshBuilder, r: Ring, d0: number, d1: number, y: number, up: number) {
  const base = mb.count;
  for (let i = 0; i <= r.n; i++) {
    const k = i % r.n;
    for (const d of [d0, d1]) mb.vert(r.x[k] + r.nx[k] * d, y, r.z[k] + r.nz[k] * d, 0, up, 0, undefined, { aU: [0] });
  }
  for (let i = 0; i < r.n; i++) {
    const a = base + i * 2;
    mb.triFacing(a, a + 1, a + 2, 0, up, 0); mb.triFacing(a + 1, a + 3, a + 2, 0, up, 0);
  }
}

const outline = (r: Ring, d: number): Flat => r.x.flatMap((x, i) => [x + r.nx[i] * d, r.z[i] + r.nz[i] * d]);
const world = (p: Flat): Flat => p.map((v, i) => v + (i % 2 ? CZ : CX));

function lid(mb: MeshBuilder, r: Ring, d: number, y: number) {
  const m = new MeshBuilder();
  flatPolygon(m, outline(r, d), undefined, y);
  const base = mb.count;
  for (let i = 0; i < m.pos.length; i += 3) mb.vert(m.pos[i], m.pos[i + 1], m.pos[i + 2], 0, 1, 0, undefined, { aU: [0] });
  for (let i = 0; i < m.idx.length; i += 3) mb.tri(base + m.idx[i], base + m.idx[i + 1], base + m.idx[i + 2]);
}

/** thin square rod */
function rod(mb: MeshBuilder, a: THREE.Vector3, b: THREE.Vector3, r: number) {
  const d = b.clone().sub(a).normalize();
  const u = new THREE.Vector3(0, 1, 0).cross(d);
  if (u.lengthSq() < 1e-4) u.set(1, 0, 0);
  u.normalize();
  const v = d.clone().cross(u), base = mb.count;
  for (let k = 0; k < 4; k++) {
    const n = u.clone().multiplyScalar(Math.cos((k * Math.PI) / 2)).addScaledVector(v, Math.sin((k * Math.PI) / 2));
    for (const p of [a, b]) mb.vert(p.x + n.x * r, p.y + n.y * r, p.z + n.z * r, n.x, n.y, n.z, undefined, { aU: [0] });
  }
  for (let k = 0; k < 4; k++) {
    const i = base + k * 2, j = base + ((k + 1) % 4) * 2;
    const c = u.clone().multiplyScalar(Math.cos((k + 0.5) * Math.PI / 2)).addScaledVector(v, Math.sin((k + 0.5) * Math.PI / 2));
    mb.triFacing(i, j, i + 1, c.x, c.y, c.z); mb.triFacing(i + 1, j, j + 1, c.x, c.y, c.z);
  }
}

// ---------- materials ----------

interface Glazing { color: number; pane: number; floor: number; base: number; frame: number; lit: number; recessed?: boolean }

/** curtain wall drawn in the shader: panes, frames, blinds, lit rooms at night; it evens out far away instead of shimmering */
function glazing(uNight: { value: number }, g: Glazing) {
  const m = new THREE.MeshStandardMaterial({ color: g.color, roughness: 0.16, metalness: 0.35 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = uNight;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aU; varying vec2 vWall;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWall = vec2(aU, position.y);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 vWall; uniform float uNight; vec3 roomGlow;
      float ih(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      {
        vec2 cell = vec2(vWall.x / ${g.pane.toFixed(2)}, (vWall.y - ${g.base.toFixed(2)}) / ${g.floor.toFixed(2)});
        vec2 w = max(fwidth(cell), 1e-4), id = floor(cell), f = cell - id;
        float far = smoothstep(0.35, 0.9, max(w.x, w.y));
        float r = ih(id), room = ih(vec2(floor(id.x / 3.0), id.y) + 7.0);
        vec2 half_ = vec2(${(g.frame / 2 / g.pane).toFixed(4)}, ${(g.frame / 2 / g.floor).toFixed(4)});
        vec2 edge = smoothstep(half_ + w, half_, min(f, 1.0 - f));
        float frame = max(edge.x, edge.y);
        vec3 pane = diffuseColor.rgb * (0.75 + 0.5 * r);
        ${g.recessed ? `// drawn curtains in some rooms, and the shadow of the balcony above
        pane = mix(pane, vec3(0.42, 0.40, 0.36), step(0.72, room) * step(0.35, r) * 0.6);
        float shade = 1.0 - 0.5 * smoothstep(0.45, 0.95, f.y);` : 'float shade = 1.0;'}
        diffuseColor.rgb = mix(mix(pane, vec3(0.34, 0.36, 0.36), frame), diffuseColor.rgb * 1.05, far) * mix(shade, 0.8, far);
        float on = step(1.0 - ${g.lit.toFixed(2)}, room);
        vec3 warm = mix(vec3(1.0, 0.66, 0.34), vec3(1.0, 0.86, 0.66), r);
        roomGlow = warm * uNight * 0.4 * mix(on * (0.4 + 0.6 * r) * (1.0 - frame), ${(g.lit * 0.6).toFixed(3)}, far);
      }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += roomGlow;');
  };
  m.customProgramCacheKey = () => `itc-glass-${JSON.stringify(g)}`;
  return m;
}

/** the diagonal ribs: pale metal by day, gold light at night. They keep a minimum width on screen so they don't break up far away */
function ribMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0xb9bcb8, roughness: 0.4, metalness: 0.4, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aSide;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed += aSide * clamp(distance((modelMatrix * vec4(position, 1.0)).xyz, cameraPosition) * 0.0008, 0.2, 0.9);`);
  };
  m.customProgramCacheKey = () => 'itc-rib';
  return m;
}

/** gold emblem plate on the hotel's crown: a square frame around a gable and three uprights */
function emblem() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.strokeStyle = '#fff'; g.lineWidth = 13;
  g.strokeRect(12, 12, 104, 104);
  g.beginPath();
  g.moveTo(34, 112); g.lineTo(34, 62); g.lineTo(64, 36); g.lineTo(94, 62); g.lineTo(94, 112);
  g.moveTo(64, 36); g.lineTo(64, 92);
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return t;
}

export function buildItc(city: CityData, collision: Collision) {
  const group = new THREE.Group();
  group.name = 'itc';
  if (!city.buildings.some((b) => b.model && OSM_NAME.test(b.n ?? ''))) return { group, update() {} };
  group.position.set(CX, 0, CZ);

  const uNight = { value: 0 };
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, to: THREE.Object3D = group, shadow = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = shadow; m.receiveShadow = true;
    to.add(m);
    return m;
  };
  const white = builder(), steel = builder(), rail = builder(), rods = builder(), drum = builder(), stone = builder(), green = builder();
  const ribs = new MeshBuilder(false, { aSide: 3 });
  const near = new THREE.Group(); // railings and thin rods, too fine to see from afar

  const tower = (ring: Ring, floors: number, fh: number, crown: [number, number]) => {
    const Y0 = 22, top = Y0 + floors * fh, IN = -1.5;
    const glass = builder();
    band(glass, ring, IN, Y0, top);
    add(glass.build(), glazing(uNight, { color: 0x3d4c4a, pane: 1.6, floor: fh, base: Y0, frame: 0.12, lit: 0.24, recessed: true }));
    for (let f = 0; f <= floors; f++) {
      const y = Y0 + f * fh;
      band(white, ring, 0, y - 0.6, y);
      shelf(white, ring, IN, 0, y - 0.6, -1);
      if (f === floors) break;
      shelf(white, ring, IN, 0, y, 1);
      band(rail, ring, -0.1, y, y + 1.1);
      // a light diagonal rod across every other bay of balconies
      for (let i = f % 2; i < ring.n; i += 2) {
        const [ax, az] = at(ring, i / ring.n, 0.12), [bx, bz] = at(ring, (i + 1) / ring.n, 0.12);
        rod(rods, new THREE.Vector3(ax, y, az), new THREE.Vector3(bx, y + fh, bz), 0.05);
      }
    }
    // ribs sweeping up around the tower, leaning towards the north on the sea side
    const N = 14, STEPS = floors;
    for (let k = 0; k < N; k++) {
      const p: THREE.Vector3[] = [], nr: THREE.Vector3[] = [];
      for (let i = 0; i <= STEPS; i++) {
        const t = i / STEPS;
        const [x, z, nx, nz] = at(ring, k / N + 0.3 * (t + 0.09 * Math.sin(t * Math.PI * 2)), 0.3);
        p.push(new THREE.Vector3(x, Y0 + t * (top - Y0), z)); nr.push(new THREE.Vector3(nx, 0, nz));
      }
      const base = ribs.count;
      p.forEach((v, i) => {
        const side = p[Math.min(i + 1, STEPS)].clone().sub(p[Math.max(i - 1, 0)]).normalize().cross(nr[i]).normalize();
        for (const s of [1, -1]) ribs.vert(v.x, v.y, v.z, nr[i].x, 0, nr[i].z, undefined, { aSide: [side.x * s, side.y * s, side.z * s] });
      });
      for (let i = 0; i < STEPS; i++) { const a = base + i * 2; ribs.tri(a, a + 1, a + 2); ribs.tri(a + 1, a + 3, a + 2); }
    }
    // crown: roof, plant room, and a cage of slanting poles that rises towards the south
    lid(stone, ring, 0, top);
    band(drum, ring, -8, top, top + 3.4);
    lid(stone, ring, -8, top + 3.4);
    collision.addPolygon(world(outline(ring, -8)), undefined, top + 3.4);
    const zs = ring.z, lo = Math.min(...zs), hi = Math.max(...zs);
    const rim = (i: number) => {
      const k = ((i % ring.n) + ring.n) % ring.n, h = crown[0] + (crown[1] - crown[0]) * ((zs[k] - lo) / (hi - lo));
      return new THREE.Vector3(ring.x[k] - ring.nx[k] * 0.4, top + h, ring.z[k] - ring.nz[k] * 0.4);
    };
    for (let i = 0; i < ring.n; i++) {
      rod(steel, rim(i), rim(i + 1), 0.26);
      rod(steel, new THREE.Vector3(ring.x[i], top, ring.z[i]), rim(i + 1), 0.17);
    }
    // base: tall round columns in front of a glass lobby, then two storeys of smooth glass
    const COL = 13;
    band(drum, ring, -5, 0, COL);
    shelf(white, ring, -5, 0.4, COL, -1);
    band(white, ring, 0.4, COL, COL + 0.8);
    shelf(white, ring, 0, 0.4, COL + 0.8, 1);
    const skirt = builder();
    band(skirt, ring, 0, COL + 0.8, Y0 - 0.6);
    add(skirt.build(), glazing(uNight, { color: 0x5d7780, pane: 2.4, floor: 3.9, base: COL + 0.8, frame: 0.1, lit: 0.6 }));
    const cols = Math.round(ring.len / 12);
    for (let i = 0; i < cols; i++) {
      const [x, z] = at(ring, (i + 0.5) / cols, -1.9);
      columns.push([x, z]);
      collision.addCircle(CX + x, CZ + z, 1.35, COL);
    }
    collision.addPolygon(world(outline(ring, -5)), undefined, top);
    return top;
  };

  const columns: [number, number][] = [];
  const north = ringOf(NORTH, 2.4), south = ringOf(SOUTH, 2.4);
  const hotelTop = tower(north, 29, 3.8, [4, 8]);
  tower(south, 48, 4.05, [4, 9]);

  const cg = new THREE.CylinderGeometry(1.2, 1.2, 13, 20, 1, true).translate(0, 6.5, 0);
  const pale = new THREE.MeshStandardMaterial({ color: 0xd9d6cc, roughness: 0.75 });
  const cm = new THREE.InstancedMesh(cg, pale, columns.length);
  columns.forEach(([x, z], i) => cm.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0, z)));
  cm.castShadow = cm.receiveShadow = true;
  cm.computeBoundingSphere();
  group.add(cm);

  // podium: a curved glass hall between the towers with a garden on its roof
  const pod = ringOf(PODIUM, 2.4), podGlass = builder();
  band(podGlass, pod, 0, 0, PODIUM_H);
  add(podGlass.build(), glazing(uNight, { color: 0x6d8890, pane: 2.4, floor: 2.8, base: 0.2, frame: 0.1, lit: 0.75 }));
  band(white, pod, 0.35, PODIUM_H - 0.2, PODIUM_H + 0.9);
  shelf(white, pod, 0, 0.35, PODIUM_H - 0.2, -1);
  shelf(white, pod, -0.4, 0.35, PODIUM_H + 0.9, 1);
  band(green, pod, -1.2, PODIUM_H, PODIUM_H + 1.9);
  lid(green, pod, -1.2, PODIUM_H + 1.9);
  collision.addPolygon(world(outline(pod, 0.35)), undefined, PODIUM_H + 1.9);

  // sky bridge: a glass tube with a flat floor, running a few metres into each tower
  {
    const a = new THREE.Vector3(292.6 - CX, 95, 1042 - CZ), b = new THREE.Vector3(307 - CX, 95, 1096 - CZ);
    const d = b.clone().sub(a), L = d.length();
    d.normalize();
    const side = new THREE.Vector3(d.z, 0, -d.x);
    const shape: [number, number][] = [[-4.4, 0], [-5.2, 2.2], [-5.4, 4.6], [-4.7, 7], [-3, 8.9], [0, 9.6], [3, 8.9], [4.7, 7], [5.4, 4.6], [5.2, 2.2], [4.4, 0]];
    const tube = builder();
    for (let i = 0; i + 1 < shape.length; i++) {
      const [x0, y0] = shape[i], [x1, y1] = shape[i + 1], l = Math.hypot(x1 - x0, y1 - y0), base = tube.count;
      const n = side.clone().multiplyScalar(-(y1 - y0) / l).setY((x1 - x0) / l);
      for (const [x, y] of [[x0, y0], [x1, y1]]) for (const s of [0, L]) {
        const p = a.clone().addScaledVector(d, s).addScaledVector(side, x);
        tube.vert(p.x, p.y + y, p.z, n.x, n.y, n.z, undefined, { aU: [s] });
      }
      tube.triFacing(base, base + 1, base + 2, n.x, n.y, n.z); tube.triFacing(base + 1, base + 3, base + 2, n.x, n.y, n.z);
    }
    add(tube.build(), glazing(uNight, { color: 0x27423f, pane: 2.1, floor: 4.8, base: 95, frame: 0.16, lit: 0.8 }));
    const under = new THREE.Mesh(new THREE.BoxGeometry(8.8, 1.6, L), new THREE.MeshStandardMaterial({ color: 0x3a4142, roughness: 0.6 }));
    under.position.copy(a).lerp(b, 0.5).setY(94.3);
    under.rotation.y = Math.atan2(d.x, d.z);
    under.castShadow = true;
    group.add(under);
  }

  add(white.build(), new THREE.MeshStandardMaterial({ color: 0xc4c6c3, roughness: 0.6 }));
  add(steel.build(), new THREE.MeshStandardMaterial({ color: 0xa9adab, roughness: 0.4, metalness: 0.5 }), group, false);
  add(stone.build(), new THREE.MeshStandardMaterial({ color: 0x8d8c86, roughness: 0.95 }));
  add(green.build(), new THREE.MeshStandardMaterial({ color: 0x3f6a30, roughness: 1 }));
  add(drum.build(), glazing(uNight, { color: 0x2f3d42, pane: 2, floor: 4.3, base: 0, frame: 0.14, lit: 0.9 }));
  const ribMat = ribMaterial();
  add(ribs.build(), ribMat, group, false);
  add(rail.build(), new THREE.MeshStandardMaterial({ color: 0xaebdbb, roughness: 0.15, metalness: 0.2, transparent: true, opacity: 0.38, depthWrite: false }), near, false);
  add(rods.build(), new THREE.MeshStandardMaterial({ color: 0x9da3a0, roughness: 0.5, metalness: 0.4 }), near, false);
  group.add(near);

  // the hotel's emblem, facing Galle Face Green
  const map = emblem();
  const gold = new THREE.MeshStandardMaterial({ color: 0xc58a1c, alphaMap: map, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.35, metalness: 0.5 });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), gold);
  {
    let k = 0;
    for (let i = 0; i < north.n; i++) if (north.x[i] < north.x[k]) k = i;
    sign.position.set(north.x[k] + north.nx[k] * 0.9, hotelTop + 3.2, north.z[k] + north.nz[k] * 0.9);
    sign.rotation.y = Math.atan2(north.nx[k], north.nz[k]);
  }
  group.add(sign);

  const gl = new THREE.Color(1, 0.5, 0.13);
  return {
    group,
    update(night: number, x: number, z: number) {
      uNight.value = night;
      ribMat.emissive.copy(gl).multiplyScalar(night * 1.7);
      gold.emissive.copy(gl).multiplyScalar(night * 0.9);
      near.visible = Math.hypot(x - CX, z - CZ) < 450;
    },
  };
}
