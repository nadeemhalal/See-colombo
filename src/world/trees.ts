import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { addLampLight } from './lamplight';
import type { CityData } from '../types';
import type { Collision } from './collision';

// Trees are modelled in Blender (scripts/blender/trees.py): leafy cards and bark sharing one texture.
// Each kind comes in two versions. Every tree is always in the distant version, instanced per patch of
// the city; the few dozen around the player are also in one detailed instanced mesh. Both shaders look
// at how far each tree is from the player and dissolve from one version to the other.

// small enough that only the patches around you are drawn into the shadow map
const CHUNK = 400;
/** detailed inside this distance (metres), dissolving over the last FADE metres */
const NEAR = 62, FADE = 10;
/** in thick woods the detailed ring shrinks, so there are never more than this many of a kind */
const MAX_NEAR = 260;
/** how far the player can walk before the detailed set is picked again */
const STEP = 8;

/** player x, z, and the current detailed distance */
const uFocus = { value: new THREE.Vector3(1e6, 1e6, NEAR) };

/** seconds, for the wind */
const uWind = { value: 0 };
/**
 * The sea breeze. Each tree leans and springs back with the gusts that travel across the city, its
 * boughs swing by themselves, and the leaf tips flutter. Worked out in world metres and turned back into
 * the tree's own frame. `transformed` is the point on the tree; bark (bottom quarter of the texture) doesn't flutter.
 */
const WIND = `{
  mat3 im = mat3(instanceMatrix);
  vec2 root = instanceMatrix[3].xz;
  float tall = max(transformed.y, 0.0), reach = length(transformed.xz), leaf = step(uv.y, 0.75);
  float gust = 0.55 + 0.45 * sin(uWind * 0.55 - dot(root, vec2(0.021, 0.013))) * sin(uWind * 0.23 + root.x * 0.007);
  float own = dot(root, vec2(0.37, 0.71));
  float lean = tall * tall * 0.0023 * (gust + 0.45 * sin(uWind * 1.35 + own));
  vec3 push = vec3(0.86, 0.0, -0.5) * lean;
  float bough = sin(uWind * 1.9 + own + atan(transformed.x, transformed.z) * 2.0 + tall * 0.4);
  push.y += leaf * reach * 0.052 * bough * (0.4 + gust);
  push.x += leaf * reach * 0.026 * sin(uWind * 2.3 + own + tall * 0.9) * (0.4 + gust);
  vec3 cell = transformed * 5.0;
  push += leaf * 0.05 * gust * vec3(sin(uWind * 6.1 + cell.x + cell.y), 0.8 * sin(uWind * 7.3 + cell.z + own), sin(uWind * 5.3 + cell.y - cell.z));
  transformed += (push * im) / dot(im[0], im[0]);
}`;

/** shadows sway with the leaves that cast them */
function foliageShadow(map: THREE.Texture) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.5, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWind = uWind;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n uniform float uWind;').replace('#include <begin_vertex>', `#include <begin_vertex>\n${WIND}`);
  };
  return m;
}

function foliageMaterial(map: THREE.Texture, near: boolean) {
  const m = new THREE.MeshStandardMaterial({ map, vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.82 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uFocus = uFocus;
    sh.uniforms.uWind = uWind;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uFocus; uniform float uWind; varying float vFar;`)
      .replace('#include <color_vertex>', `#include <color_vertex>
        #ifdef USE_INSTANCING_COLOR
        // the green tint is for leaves only: bark (the bottom quarter of the texture) keeps its colour
        if (uv.y > 0.75) vColor.xyz = color.xyz * instanceColor.g * vec3(1.12, 1.0, 0.86);
        #endif`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        ${WIND}
        vFar = smoothstep(uFocus.z - ${FADE.toFixed(1)}, uFocus.z, distance(instanceMatrix[3].xz, uFocus.xy));
        if (${near ? 'vFar >= 1.0' : 'vFar <= 0.0'}) transformed = vec3(0.0); // the other version is showing`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float vFar;`)
      // leaves right next to the camera dissolve (dithered), so walking under a tree doesn't fill the
      // screen with green
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        {
          float camD = distance(vLampW, cameraPosition);
          float dith = fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453);
          if (camD < 3.0 && dith > (camD - 1.0) / 2.0) discard;
          if (dith ${near ? '<' : '>='} vFar) discard;
        }`)
      // smaller mipmaps average the gaps between leaves into the alpha, which would thin distant trees
      .replace('#include <alphatest_fragment>', `{
          vec2 px = vMapUv * 1024.0;
          float lod = 0.5 * log2(max(dot(dFdx(px), dFdx(px)), dot(dFdy(px), dFdy(px))));
          diffuseColor.a *= 1.0 + max(lod, 0.0) * 0.3;
        }
        #include <alphatest_fragment>`)
      // the normals fan out from the middle of the crown: don't flip them on the backs of leaves
      .replace('#include <normal_fragment_begin>', `vec3 normal = normalize(vNormal);
        vec3 nonPerturbedNormal = normal;`)
      // sunlight glowing through the leaves when you look towards the sun
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
        {
          float leafy = smoothstep(0.0, 0.05, diffuseColor.g - diffuseColor.r);
          float through = pow(max(dot(geometryViewDir, -directionalLights[0].direction), 0.0), 3.0);
          reflectedLight.directDiffuse += material.diffuseColor * directionalLights[0].color * vec3(0.95, 1.0, 0.45) * through * leafy * 0.3;
        }
        #endif`);
  };
  m.customProgramCacheKey = () => `foliage-${near ? 'near' : 'far'}`;
  return addLampLight(m, 0.7);
}

/** upright scale of tree i: no two neighbours quite the same height */
const tall = (t: CityData['trees'], i: number) => t[i + 3] * (t[i + 2] === 0 ? 0.85 + ((i * 7) % 5) * 0.08 : 0.92 + ((i * 7) % 5) * 0.05);

export class Trees {
  /** distant versions, one instanced mesh per kind and patch */
  far = new THREE.Group();
  /** detailed versions of the trees around the player */
  near = new THREE.Group();
  private chunks = new Map<string, number[]>();
  private nearMeshes: THREE.InstancedMesh[] = [];
  private at = new THREE.Vector2(1e6, 1e6);
  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private c = new THREE.Color();

  private constructor(private t: CityData['trees'], collision: Collision) {
    this.far.name = 'trees';
    this.near.name = 'trees-near';
    for (let i = 0; i < t.length; i += 4) {
      const k = `${Math.floor(t[i] / CHUNK)},${Math.floor(t[i + 1] / CHUNK)}`;
      let a = this.chunks.get(k);
      if (!a) this.chunks.set(k, (a = []));
      a.push(i);
      collision.addCircle(t[i], t[i + 1], (t[i + 2] === 0 ? 0.22 : 0.4) * t[i + 3], (t[i + 2] === 0 ? 10.4 : 8.4) * tall(t, i)); // solid up to the crown and no higher: aircraft pass over
    }
  }

  /** base: folder with trees.glb and foliage.webp. If they can't be loaded the city has no visible trees. */
  static async load(city: CityData, collision: Collision, base: string): Promise<Trees> {
    const trees = new Trees(city.trees, collision);
    try {
      const [gltf, map] = await Promise.all([
        new GLTFLoader().loadAsync(`${base}trees.glb`),
        new THREE.TextureLoader().loadAsync(`${base}foliage.webp`),
      ]);
      map.flipY = false; // glTF texture coordinates
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 4;
      const geo = (name: string) => (gltf.scene.getObjectByName(name) as THREE.Mesh).geometry;
      trees.build(geo, foliageMaterial(map, true), foliageMaterial(map, false), foliageShadow(map));
    } catch (e) {
      console.warn('Could not load the trees', e);
    }
    return trees;
  }

  private build(geo: (name: string) => THREE.BufferGeometry, nearMat: THREE.Material, farMat: THREE.Material, shadow: THREE.Material) {
    const kinds = [geo('palmFar'), geo('broadFar')];
    for (const idxs of this.chunks.values()) {
      kinds.forEach((g, kind) => {
        const list = idxs.filter((i) => (this.t[i + 2] === 0 ? 0 : 1) === kind);
        if (!list.length) return;
        const mesh = new THREE.InstancedMesh(g, farMat, list.length);
        list.forEach((i, n) => this.put(mesh, n, i));
        // these also cast the shadows of the trees near you: from above the two versions match
        mesh.castShadow = true;
        mesh.customDepthMaterial = shadow;
        mesh.receiveShadow = true;
        mesh.computeBoundingSphere();
        this.far.add(mesh);
      });
    }
    this.nearMeshes = [geo('palmNear'), geo('broadNear')].map((g) => {
      const mesh = new THREE.InstancedMesh(g, nearMat, MAX_NEAR);
      mesh.setColorAt(0, this.c.set(1, 1, 1));
      mesh.receiveShadow = true;
      mesh.count = 0;
      this.near.add(mesh);
      return mesh;
    });
  }

  private put(mesh: THREE.InstancedMesh, n: number, i: number) {
    const t = this.t, s = t[i + 3];
    const rot = ((Math.sin(i * 12.9898) * 43758.5453) % 1) * Math.PI * 2;
    this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rot);
    const sy = tall(t, i);
    mesh.setMatrixAt(n, this.m4.compose(this.p.set(t[i], 0, t[i + 1]), this.q, this.s.set(s, sy, s)));
    // from yellowish to bluish green, some darker than others
    const v = ((i * 31) % 17) / 17, w = ((i * 13) % 11) / 11;
    this.c.setRGB((0.62 + 0.26 * v) * (0.85 + 0.25 * w), (0.7 + 0.08 * v) * (0.85 + 0.25 * w), (0.72 - 0.2 * v) * (0.85 + 0.25 * w));
    mesh.setColorAt(n, this.c);
  }

  /** call every frame with the player's position; t in seconds, for the wind */
  update(x: number, z: number, t = 0) {
    uWind.value = t;
    uFocus.value.x = x;
    uFocus.value.y = z;
    if (!this.nearMeshes.length || Math.hypot(x - this.at.x, z - this.at.y) < STEP) return;
    this.at.set(x, z);
    const reach = NEAR + STEP + 1;
    const found: { i: number; d: number }[][] = [[], []];
    for (let cx = Math.floor((x - reach) / CHUNK); cx <= Math.floor((x + reach) / CHUNK); cx++) {
      for (let cz = Math.floor((z - reach) / CHUNK); cz <= Math.floor((z + reach) / CHUNK); cz++) {
        for (const i of this.chunks.get(`${cx},${cz}`) ?? []) {
          const d = Math.hypot(this.t[i] - x, this.t[i + 1] - z);
          if (d < reach) found[this.t[i + 2] === 0 ? 0 : 1].push({ i, d });
        }
      }
    }
    let near = NEAR;
    for (const list of found) {
      if (list.length <= MAX_NEAR) continue;
      list.sort((a, b) => a.d - b.d);
      near = Math.min(near, Math.max(FADE, list[MAX_NEAR].d - STEP - 1));
    }
    uFocus.value.z = near;
    this.nearMeshes.forEach((m, k) => {
      const n = Math.min(found[k].length, MAX_NEAR);
      for (let j = 0; j < n; j++) this.put(m, j, found[k][j].i);
      m.count = n;
      m.visible = n > 0;
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor!.needsUpdate = true;
      if (n) m.computeBoundingSphere();
    });
  }
}
