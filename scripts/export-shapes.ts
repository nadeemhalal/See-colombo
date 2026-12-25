// Writes the game's own metro bus and Lotus Tower as plain JSON meshes, for the Blender posters.
// Used by scripts/build-posters.ts:  tsx scripts/export-shapes.ts <out folder>
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { metroBus } from '../src/traffic/models';
import { buildLandmarks } from '../src/world/landmarks';
import type { CityData } from '../src/types';
import type { Collision } from '../src/world/collision';

const out = process.argv[2];
interface Shape { v: number[]; f: number[]; c: number[] }

function add(s: Shape, g: THREE.BufferGeometry, m: THREE.Matrix4, tint: THREE.Color) {
  const p = g.getAttribute('position'), c = g.getAttribute('color'), base = s.v.length / 3;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).applyMatrix4(m);
    s.v.push(+v.x.toFixed(4), +v.y.toFixed(4), +v.z.toFixed(4));
    s.c.push(...(c ? [c.getX(i), c.getY(i), c.getZ(i)] : [tint.r, tint.g, tint.b]).map((x) => +x.toFixed(4)));
  }
  for (let i = 0; i < (g.index?.count ?? p.count); i++) s.f.push(base + (g.index ? g.index.getX(i) : i));
}

const bus: Shape = { v: [], f: [], c: [] };
add(bus, metroBus(), new THREE.Matrix4(), new THREE.Color(1, 1, 1));
writeFileSync(join(out, 'metrobus.json'), JSON.stringify(bus));

const tower: Shape = { v: [], f: [], c: [] };
const city = { landmarks: [{ id: 'lotus', x: 0, z: 0 }], roads: [] } as unknown as CityData;
const { group } = buildLandmarks(city, { addPolygon() {}, addCircle() {} } as unknown as Collision);
group.updateMatrixWorld(true);
group.traverse((o) => {
  const m = o as THREE.Mesh;
  if (m.isMesh) add(tower, m.geometry, m.matrixWorld, (m.material as THREE.MeshStandardMaterial).color);
});
writeFileSync(join(out, 'lotustower.json'), JSON.stringify(tower));
