import * as THREE from 'three';
import { addLampLight } from './lamplight';
import type { CityData } from '../types';
import { MeshBuilder, ribbon, dashes, flatPolygon } from './geom';
import { PAVEMENTS, type LandMask } from './landmask';
import { SURFACE_GLSL, TILE, useTextures, type SurfaceTexture } from './surfaceTextures';
import { ROAD_TYPES, AREA_KINDS } from '../types';

/** Land plane cut out by the land mask (sea and lakes show the water plane underneath). */
export function buildGround(city: CityData, mask: LandMask): THREE.Mesh {
  const { minX, minZ } = mask;
  const W = mask.w * mask.res, H = mask.h * mask.res;
  const margin = 6000;
  // A grid, not one big sheet: across a triangle kilometres wide the graphics chip places the texture and
  // shadows inexactly, and they shake as the camera moves. The outermost ring of cells is the margin.
  const CELL = 200;
  const nx = Math.ceil(W / CELL), nz = Math.ceil(H / CELL);
  const geo = new THREE.PlaneGeometry(1, 1, nx + 2, nz + 2);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.getAttribute('position');
  const line = (i: number, n: number, min: number, size: number) =>
    i === 0 ? min - margin : i === n + 2 ? min + size + margin : min + ((i - 1) / n) * size;
  for (let i = 0; i < pos.count; i++) {
    pos.setXYZ(i, line(i % (nx + 3), nx, minX, W), 0, line(Math.floor(i / (nx + 3)), nz, minZ, H));
  }
  geo.computeBoundingSphere();
  // uv maps the mask rectangle to [0,1]; outside it the texture clamps to its edge
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) - minX) / W, (pos.getZ(i) - minZ) / H);

  const data = new Uint8Array(mask.w * mask.h * 4);
  for (let i = 0; i < mask.data.length; i++) {
    const v = mask.data[i];
    data[i * 4] = v; data[i * 4 + 1] = v; data[i * 4 + 2] = v; data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, mask.w, mask.h, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;

  const mat = surfaceMaterial('dirt', { color: 0x8f8574, roughness: 1, alphaMap: tex, alphaTest: 0.5 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'ground';
  void city;
  return mesh;
}

// Photo textures laid out in world space, plus broad stains and patches in the shader.
type Surface = 'asphalt' | 'pavement' | 'grass' | 'dirt' | 'footway';
export function surfaceMaterial(kind: Surface, params: THREE.MeshStandardMaterialParameters) {
  const m = new THREE.MeshStandardMaterial(params);
  const KIND = { asphalt: 0, pavement: 1, grass: 2, dirt: 3, footway: 4 }[kind];
  const main: SurfaceTexture = kind === 'asphalt' ? 'asphalt' : kind === 'pavement' ? 'pavement' : kind === 'grass' ? 'grass' : 'sand';
  const lay = (t: SurfaceTexture, chroma: number) => `surf(tex_${t}, nor_${t}, vRel.xz * vec2(1.0, -1.0), cameraPosition.xz * vec2(1.0, -1.0), gdx, gdy, ${TILE[t].toFixed(1)}, ${chroma.toFixed(2)});`;
  m.onBeforeCompile = (sh) => {
    const samplers = useTextures(sh.uniforms, kind === 'grass' ? ['grass', 'sand'] : [main]);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWorldP; varying vec3 vRel;`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vWorldP = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vRel = vWorldP - cameraPosition;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWorldP; varying vec3 vRel;
        ${samplers}
        ${SURFACE_GLSL}
        float sh21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float sn(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(sh21(i), sh21(i + vec2(1, 0)), f.x), mix(sh21(i + vec2(0, 1)), sh21(i + vec2(1, 1)), f.x), f.y);
        }
        float fbm(vec2 p) { return sn(p) * 0.55 + sn(p * 2.1 + 3.7) * 0.28 + sn(p * 4.3 + 9.1) * 0.17; }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec2 w = vWorldP.xz;
          float big = fbm(w * 0.045);
          float mid = fbm(w * 0.35);
          vec2 gdx = dFdx(vRel.xz) * vec2(1.0, -1.0), gdy = dFdy(vRel.xz) * vec2(1.0, -1.0);
          ${kind === 'grass' ? `// this one mesh holds lawns, sand and paved squares: only the green ones are grass
          if (diffuseColor.g > diffuseColor.r * 1.05) { ${lay('grass', 0.55)} } else { ${lay('sand', 0.6)} }` : lay(main, 0.7)}
          diffuseColor.rgb *= sCol;
          ${KIND === 0 ? `
          // asphalt: patched and faded, with darker oil and tar seams
          diffuseColor.rgb *= 0.82 + 0.3 * big;
          float patchy = smoothstep(0.62, 0.66, sn(w * 0.09 + 4.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.72, patchy * 0.6);
          float seam = 1.0 - smoothstep(0.0, 0.04, abs(sn(w * 0.05) - 0.5));
          diffuseColor.rgb *= 1.0 - 0.18 * seam;` : ''}
          ${KIND === 1 ? `
          // pavement: grimy in places
          diffuseColor.rgb *= 0.84 + 0.22 * big;` : ''}
          ${KIND === 2 ? `
          // grass: patchy greens with dry, sunburnt areas
          vec3 dry = vec3(0.62, 0.58, 0.36) * dot(diffuseColor.rgb, vec3(0.6));
          float isGreen = step(diffuseColor.r * 1.05, diffuseColor.g);
          diffuseColor.rgb = mix(diffuseColor.rgb, dry * 1.4, smoothstep(0.55, 0.85, big) * 0.6 * isGreen);
          diffuseColor.rgb *= 0.84 + 0.3 * mid;` : ''}
          ${KIND === 3 ? `
          // bare ground: reddish laterite soil and dust
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.42, 0.3), smoothstep(0.5, 0.8, big) * 0.35);
          diffuseColor.rgb *= 0.86 + 0.25 * mid;` : ''}
          ${KIND === 4 ? `
          diffuseColor.rgb *= 0.9 + 0.2 * mid;` : ''}
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize((viewMatrix * vec4(sNor.x, sNor.z, -sNor.y, 0.0)).xyz);`);
  };
  m.customProgramCacheKey = () => `surface-${kind}`;
  return m;
}

const AREA_COLORS: Record<string, number> = {
  grass: 0x6f8f45, park: 0x5d8a3a, wood: 0x48702f, sand: 0xd9c99b, paved: 0xa39d90, pitch: 0x5f9c48, cemetery: 0x77875a,
};

/** Parks, grass, sand, plazas, roads, pavements, lane markings, rail lines, canals, piers. */
export function buildSurfaces(city: CityData): THREE.Group {
  const g = new THREE.Group();
  g.name = 'surfaces';

  // areas (vertex coloured)
  const areaMb = new MeshBuilder(true);
  const col = new THREE.Color();
  for (const a of city.areas) {
    const kind = AREA_KINDS[a.k];
    col.setHex(AREA_COLORS[kind] ?? 0x888888);
    // areas overlap (a lawn inside a park): smaller ones lie a hair above bigger ones, as two surfaces
    // at the same height flicker in stripes
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < a.p.length; i += 2) {
      minX = Math.min(minX, a.p[i]); maxX = Math.max(maxX, a.p[i]);
      minZ = Math.min(minZ, a.p[i + 1]); maxZ = Math.max(maxZ, a.p[i + 1]);
    }
    const size = Math.log2(Math.max(1, (maxX - minX) * (maxZ - minZ))); // about 5 (a verge) to 22 (a big park)
    const y = 0.012 + 0.018 * (1 - THREE.MathUtils.clamp((size - 4) / 19, 0, 1));
    flatPolygon(areaMb, a.p, a.holes, kind === 'paved' ? y + 0.006 : y, col);
  }

  const pave = new MeshBuilder();
  const asphalt = new MeshBuilder();
  const foot = new MeshBuilder();
  const marks = new MeshBuilder();
  const kerbs = new MeshBuilder();
  for (const r of city.roads) {
    const cls = ROAD_TYPES[r.t];
    if (cls === 'footway') { ribbon(foot, r.p, r.w, 0.045); continue; }
    if (cls !== 'service' && cls !== 'motorway') ribbon(pave, r.p, r.w + PAVEMENTS, 0.04);
    ribbon(asphalt, r.p, r.w, 0.07);
    if (cls === 'trunk' || cls === 'primary' || cls === 'secondary') dashes(marks, r.p, 0.15, 0.085, 3, 5);
    // solid white edge lines on the main roads, and a raised kerb along every road with a pavement
    if ((cls === 'trunk' || cls === 'primary') && r.w >= 7) {
      ribbon(marks, r.p, 0.14, 0.085, false, r.w / 2 - 0.45);
      ribbon(marks, r.p, 0.14, 0.085, false, -(r.w / 2 - 0.45));
    }
    if (cls !== 'service' && cls !== 'motorway') {
      ribbon(kerbs, r.p, 0.22, 0.13, false, r.w / 2 + 0.11);
      ribbon(kerbs, r.p, 0.22, 0.13, false, -(r.w / 2 + 0.11));
    }
  }

  const ballast = new MeshBuilder();
  const steel = new MeshBuilder();
  for (const rl of [...city.rails, ...(city.trains?.routes ?? [])]) {
    ribbon(ballast, rl, 3.2, 0.06);
    ribbon(steel, rl, 0.09, 0.2, false, 0.72);
    ribbon(steel, rl, 0.09, 0.2, false, -0.72);
  }

  const canals = new MeshBuilder();
  for (const w of city.waterways) ribbon(canals, w.p, w.w, 0.035);
  const piers = new MeshBuilder();
  for (const pr of city.piers) ribbon(piers, pr.p, pr.w, 0.05);

  const add = (mb: MeshBuilder, mat: THREE.Material, name: string) => {
    if (!mb.count) return;
    // lamp light on everything you walk or drive on
    if (mat instanceof THREE.MeshStandardMaterial && name !== 'canals' && name !== 'rails') addLampLight(mat);
    const m = new THREE.Mesh(mb.build(), mat);
    m.receiveShadow = true;
    m.name = name;
    g.add(m);
  };
  add(areaMb, surfaceMaterial('grass', { vertexColors: true, roughness: 1 }), 'areas');
  add(pave, surfaceMaterial('pavement', { color: 0xa7a194, roughness: 0.95 }), 'pavements');
  add(foot, surfaceMaterial('footway', { color: 0xb3a88f, roughness: 1 }), 'footways');
  add(asphalt, surfaceMaterial('asphalt', { color: 0x545250, roughness: 0.88 }), 'roads');
  add(kerbs, new THREE.MeshStandardMaterial({ color: 0xc9c5bb, roughness: 0.9 }), 'kerbs');
  add(marks, new THREE.MeshStandardMaterial({ color: 0xe6e4da, roughness: 0.7 }), 'markings');
  add(ballast, new THREE.MeshStandardMaterial({ color: 0x6d655b, roughness: 1 }), 'ballast');
  add(steel, new THREE.MeshStandardMaterial({ color: 0x8c9198, roughness: 0.35, metalness: 0.7 }), 'rails');
  add(canals, new THREE.MeshStandardMaterial({ color: 0x35584f, roughness: 0.15 }), 'canals');
  add(piers, new THREE.MeshStandardMaterial({ color: 0xa6a298, roughness: 0.95 }), 'piers');
  return g;
}
