import * as THREE from 'three';
import { addLampLight } from '../world/lamplight';

// Pedestrians: everyone is drawn from one mesh per level of detail, made in Blender
// (scripts/blender/people.py -> public/models/people.bin) and drawn with InstancedMesh. Every outfit,
// hairstyle, hat and accessory is in that mesh; each person shows only their own (the vertex shader
// collapses the rest to a point), so the whole crowd is a handful of draw calls.
//
// Per vertex:
//   aPart = (colour slot, limb, how far the limb moves this point, how far its second joint does)
//     slot: 0 fixed colour (vertex colour), 1 skin, 2 top, 3 lower, 4 hair, 5 accent, 6 shoes
//     limb: 0 body, 1 left leg, 2 right leg, 3 left arm, 4 right arm, 5 head, 6 skirts and hems
//   aWhen = group * 4096 + mask, when the part shows. Group 0: always. 1 to 4 (lower, top, hair,
//     head): bit <style> of the mask is set. 5: the person carries it (mask is the ACC bit). 6: they
//     don't. 7: figure (1 men, 2 women).
//   colour: shading and tint of the slot's colour, 255 = 1.25
// Per instance: aOpt = styles (lower, top, hair, head), aAcc = accessory bits, aColA / aColB =
// palette indices (skin, top, lower, hair / accent, shoes) plus figure and stoop, aAnim = pose.
// Local forward is +Z, the person's left is +X, feet at y = 0, top of the head about 1.72 m.

export const LOWER = { trousers: 0, shorts: 1, sarong: 2, longSkirt: 3, kneeDress: 4, sareeSkirt: 5 } as const;
/** shirt: long sleeves, tucked in; shortShirt: short sleeves, worn out; blouse: fitted, tucked in */
export const TOP = { tshirt: 0, shirt: 1, hoodie: 2, saree: 3, vest: 4, shortShirt: 5, blouse: 6 } as const;
export const HAIR = { none: 0, short: 1, long: 2, bun: 3, ponytail: 4, curly: 5, bob: 6, buzz: 7 } as const;
export const HEAD = { none: 0, cap: 1, sunhat: 2, hijab: 3 } as const;
export const ACC = { backpack: 1, shoulderBag: 2, camera: 4, phone: 8, umbrella: 16, sunglasses: 32, shoppingBag: 64, sandals: 128, moustache: 256, beard: 512 } as const;

/** joints, as in people.py */
export const HIP_Y = 0.928;
const KNEE_Y = 0.518, SHOULDER_Y = 1.34, ELBOW_Y = 1.1, NECK_Y = 1.47;

interface Level { position: Float32Array; when: Uint16Array; normal: Int8Array; color: Uint8Array; part: Uint8Array; index: Uint16Array }
let levels: Level[] = [];
/** close up, across the street, far away */
export const DETAIL_LEVELS = 3;

export async function loadPeople(base: string) {
  try {
    const r = await fetch(`${base}people.bin`);
    if (!r.ok) throw new Error(`${r.status}`);
    const buf = await r.arrayBuffer(), dv = new DataView(buf);
    if (dv.getUint32(0, false) !== 0x50504c31) throw new Error('not a people file'); // 'PPL1'
    const n = dv.getUint32(4, true);
    const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n))) as { points: number; index: number }[];
    let at = 8 + n;
    const take = (bytes: number) => { const o = at; at += Math.ceil(bytes / 4) * 4; return o; };
    levels = head.map(({ points: p, index }) => {
      const raw = new Int16Array(buf, take(p * 6), p * 3);
      const when = new Uint16Array(buf, take(p * 2), p);
      const normal = new Int8Array(buf, take(p * 4), p * 4);
      const cs = new Uint8Array(buf, take(p * 4), p * 4);
      const limb = new Uint8Array(buf, take(p * 4), p * 4);
      const color = new Uint8Array(p * 4), part = new Uint8Array(p * 4);
      for (let i = 0; i < p * 4; i += 4) {
        color.set([cs[i], cs[i + 1], cs[i + 2], 255], i);
        part.set([cs[i + 3], limb[i], limb[i + 1], limb[i + 2]], i);
      }
      return { position: Float32Array.from(raw, (v) => v / 12000), when, normal, color, part, index: new Uint16Array(buf, take(index * 2), index) };
    });
  } catch (e) {
    console.warn('people could not be loaded, the streets will be empty:', e);
  }
}

/** which styles a crowd wears, so that the rest can be left out of its mesh */
export interface Wardrobe { lower: Set<number>; top: Set<number>; hair: Set<number>; head: Set<number>; acc: number }

/** the mesh for one level of detail; children get a bigger head for their body (the instance scale makes them small) */
export function personGeometry(kid: boolean, level: number, worn: Wardrobe): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const L = levels[level];
  if (!L) {
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3));
    return g;
  }
  const any = (s: Set<number>, mask: number) => [...s].some((v) => (mask >> v) & 1);
  const used = (w: number) => {
    const grp = w >> 12, m = w & 4095;
    return grp === 1 ? any(worn.lower, m) : grp === 2 ? any(worn.top, m) : grp === 3 ? any(worn.hair, m) : grp === 4 ? any(worn.head, m) : grp === 5 ? (worn.acc & m) > 0 : true;
  };
  const map = new Int32Array(L.when.length).fill(-1), from: number[] = [], index: number[] = [];
  for (const i of L.index) {
    if (map[i] < 0) {
      if (!used(L.when[i])) continue; // parts share no points, so whole triangles go
      map[i] = from.length;
      from.push(i);
    }
    index.push(map[i]);
  }
  const n = from.length;
  const pos = new Float32Array(n * 3), nor = new Int8Array(n * 4), col = new Uint8Array(n * 4), part = new Uint8Array(n * 4), when = new Uint16Array(n);
  from.forEach((i, k) => {
    const s = kid && L.part[i * 4 + 1] === 5 ? 1 + (0.28 * L.part[i * 4 + 2]) / 255 : 1;
    pos[k * 3] = L.position[i * 3] * s;
    pos[k * 3 + 1] = NECK_Y + (L.position[i * 3 + 1] - NECK_Y) * s;
    pos[k * 3 + 2] = -0.03 + (L.position[i * 3 + 2] + 0.03) * s;
    for (let c = 0; c < 4; c++) { nor[k * 4 + c] = L.normal[i * 4 + c]; col[k * 4 + c] = L.color[i * 4 + c]; part[k * 4 + c] = L.part[i * 4 + c]; }
    when[k] = L.when[i];
  });
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true));
  g.setAttribute('color', new THREE.BufferAttribute(col, 4, true));
  g.setAttribute('aPart', new THREE.BufferAttribute(part, 4));
  g.setAttribute('aWhen', new THREE.BufferAttribute(when, 1));
  g.setIndex(index);
  return g;
}

const f = (v: number) => v.toFixed(3);
const INJECT_DECL = /* glsl */ `
attribute vec4 aPart;
attribute float aWhen;
attribute vec4 aAnim; // phase, swing amplitude, upper-body bend, arm reach (10 + t: waving down a ride; 20: seated)
attribute vec4 aOpt;  // styles: lower, top, hair, head
attribute vec4 aColA; // palette: skin, top, lower, hair
attribute vec4 aColB; // palette: accent, shoes; figure (0 man, 0.5 girl, 1 woman); stoop
attribute float aAcc; // accessory bits
uniform float uTime;
float pBit(float v, float b) { return mod(floor(v / exp2(b)), 2.0); }
void pRot(inout vec3 p, inout vec3 n, vec2 at, float a) {
  float c = cos(a), s = sin(a);
  vec2 q = p.yz - at;
  p.yz = at + vec2(q.x * c - q.y * s, q.x * s + q.y * c);
  n.yz = vec2(n.y * c - n.z * s, n.y * s + n.z * c);
}
const vec2 HIP = vec2(${f(HIP_Y)}, -0.03), KNEE = vec2(${f(KNEE_Y)}, -0.03), SHOULDER = vec2(${f(SHOULDER_Y)}, -0.055), ELBOW = vec2(${f(ELBOW_Y)}, -0.06), NECK = vec2(${f(NECK_Y)}, -0.03);
void pose(inout vec3 p, inout vec3 n) {
  float grp = floor(aWhen / 4096.0), msk = mod(aWhen, 4096.0);
  bool fem = aColB.z > 0.25;
  if (grp > 0.5) {
    float show;
    if (grp < 4.5) show = pBit(msk, grp < 1.5 ? aOpt.x : grp < 2.5 ? aOpt.y : grp < 3.5 ? aOpt.z : aOpt.w);
    else if (grp < 6.5) { show = mod(floor(aAcc / msk), 2.0); if (grp > 5.5) show = 1.0 - show; }
    else show = (msk > 1.5) == fem ? 1.0 : 0.0;
    if (grp > 4.5 && grp < 5.5 && msk == 16.0 && aAnim.w > 19.5) show = 0.0; // umbrella folded away in a tuk-tuk
    if (show < 0.5) { p = vec3(0.0); return; }
  }
  float limb = aPart.y, w = aPart.z / 255.0, k = aPart.w / 255.0;
  bool leg = limb > 0.5 && limb < 2.5, arm = limb > 2.5 && limb < 4.5, head = limb > 4.5 && limb < 5.5, skirt = limb > 5.5;

  // figure: fuller hips and bust, a narrower waist and shoulders for women
  if (aColB.z > 0.75) {
    float y = p.y, trunk = arm || head || leg || skirt ? 1.0 - w : 1.0;
    if (arm) {
      float cx = sign(p.x) * (0.17 + (${f(SHOULDER_Y)} - y) * 0.123);
      p.x = mix(p.x, cx + (p.x - cx) * 0.88 - sign(p.x) * 0.02, w);
      p.z = mix(p.z, -0.055 + (p.z + 0.055) * 0.88, w);
    }
    p.x *= 1.0 + trunk * (0.07 * exp(-pow((y - 0.9) / 0.08, 2.0)) - 0.1 * exp(-pow((y - 1.09) / 0.07, 2.0)) - 0.1 * smoothstep(1.2, 1.34, y) * (1.0 - smoothstep(1.39, 1.45, y)));
    p.z = -0.02 + (p.z + 0.02) * (1.0 - 0.1 * trunk * exp(-pow((y - 1.09) / 0.08, 2.0)));
    vec2 b = vec2((abs(p.x) - 0.068) / 0.055, (y - 1.235) / (y > 1.235 ? 0.075 : 0.05));
    float h = trunk * 0.04 * exp(-dot(b, b)) * smoothstep(0.0, 0.06, p.z);
    p.z += h;
    n = normalize(n + vec3(sign(p.x) * b.x / 0.055, b.y / 0.06, 0.0) * h * 1.4 * step(0.0, n.z));
  }
  // no two faces quite the same
  vec3 rnd = fract(sin(vec3(dot(aColA, vec4(12.9, 78.2, 37.7, 4.1)), dot(aColA, vec4(39.3, 11.1, 83.2, 9.7)), dot(aColB.xy, vec2(7.1, 31.3)) + aColA.y)) * 43758.5);
  if (head) {
    p.x *= 1.0 + w * 0.12 * (rnd.x - 0.5);
    p.y += w * (p.y - 1.5) * 0.12 * (rnd.y - 0.5);
    p.x *= 1.0 + w * 0.16 * (rnd.z - 0.5) * (1.0 - smoothstep(1.5, 1.62, p.y));
  }

  float ph = aAnim.x, amp = aAnim.y, sw = sin(ph) * amp;
  bool sit = aAnim.w > 19.5;
  float longSkirt = (aOpt.x > 1.5 && aOpt.x < 3.5) || aOpt.x > 4.5 ? 1.0 : 0.0;
  // matched to how fast people move, so that feet don't slide; shorter steps in a sarong or long skirt
  float stride = longSkirt > 0.5 ? 0.5 : 0.68;
  if (leg || skirt) {
    if (sit) {
      // seated: thighs forward, shins down; skirts and shirt hems fold onto the lap
      pRot(p, n, KNEE, 1.5 * k);
      pRot(p, n, HIP, -1.5 * w);
    } else {
      float dir = skirt ? mix(-1.0, 1.0, smoothstep(-0.1, 0.1, p.x)) : limb < 1.5 ? 1.0 : -1.0;
      // the knee bends most while the leg swings forward; cloth just follows the legs
      if (leg) pRot(p, n, KNEE, amp * (0.1 + 0.95 * max(0.0, -cos(ph) * dir)) * stride * (longSkirt > 0.5 ? 0.35 : 1.0) * k);
      pRot(p, n, HIP, sw * dir * stride * w);
    }
  } else if (arm) {
    float dir = limb > 3.5 ? 1.0 : -1.0;
    float wave = aAnim.w > 9.5 ? aAnim.w - 10.0 : -1.0;
    float sh = sw * dir * 0.6 - (wave >= 0.0 ? 0.0 : aAnim.w), el = -(0.16 + 0.45 * amp);
    if (sit) { sh = -0.3; el = -1.0; }
    else if (wave >= 0.0 && limb > 3.5) {
      // right arm up, hand flapping: hailing a tuk-tuk
      sh = -2.35 + 0.22 * sin(wave * 6.0);
      el = -0.55 - 0.4 * sin(wave * 6.0 + 1.2);
    } else if (limb > 3.5) {
      // right hand holds an umbrella up, or a phone in front
      if (mod(floor(aAcc / 16.0), 2.0) > 0.5) { sh = -0.55; el = -2.45; }
      else if (mod(floor(aAcc / 8.0), 2.0) > 0.5) { sh = -0.3 + sw * 0.05; el = -1.75; }
    }
    pRot(p, n, ELBOW, el * k);
    pRot(p, n, SHOULDER, sh * w);
  } else if (head) {
    // look about when standing still, less when walking; down at a phone; older people look ahead
    float still = 1.0 - min(1.0, amp * 2.0), t = uTime * 0.35 + rnd.x * 60.0;
    bool phone = mod(floor(aAcc / 8.0), 2.0) > 0.5 && aAnim.w < 9.5;
    float yaw = aAnim.z > 0.01 ? 0.0 : (phone ? 0.08 : 0.12 + 0.5 * still) * (sin(t) * 0.6 + sin(t * 2.3 + rnd.y * 9.0) * 0.4);
    pRot(p, n, NECK, w * ((phone ? 0.3 : 0.05 * sin(t * 1.7)) - aColB.w * 0.7));
    float c = cos(yaw * w), s = sin(yaw * w);
    p.xz = vec2(p.x * c + (p.z + 0.03) * s, -p.x * s + (p.z + 0.03) * c - 0.03);
    n.xz = vec2(n.x * c + n.z * s, -n.x * s + n.z * c);
  }
  // bend the upper body about the hips: getting up, and older people's stoop (skirts stay put)
  float bend = aAnim.z + aColB.w;
  if (bend != 0.0) {
    if (leg || skirt) bend *= 1.0 - w;
    else if (limb < 0.5) bend *= smoothstep(0.9, 0.98, p.y);
    pRot(p, n, HIP, bend);
  }
  p.y += abs(cos(ph)) * 0.03 * min(amp, 1.0);
}
`;

const uTime = { value: 0 };
/** seconds, for people looking about */
export const setPeopleTime = (t: number) => { uTime.value = t; };

function inject(shader: THREE.WebGLProgramParametersWithUniforms, colours: boolean, palette?: { value: THREE.Texture }) {
  shader.uniforms.uTime = uTime;
  shader.vertexShader = INJECT_DECL + shader.vertexShader;
  if (colours) {
    shader.uniforms.uPal = palette!;
    shader.vertexShader = 'uniform sampler2D uPal;\nvarying float vRough;\n' + shader.vertexShader
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        vec3 posed = position;
        pose(posed, objectNormal);`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed = posed;`)
      .replace('#include <color_vertex>', `#include <color_vertex>
        {
          float sl = aPart.x;
          vColor.rgb *= 1.25;
          vRough = sl < 0.5 ? 0.5 : sl < 1.5 ? 0.58 : sl < 3.5 ? 0.9 : sl < 4.5 ? 0.5 : 0.75;
          if (sl > 0.5) {
            float idx = sl < 1.5 ? aColA.x : sl < 2.5 ? aColA.y : sl < 3.5 ? aColA.z : sl < 4.5 ? aColA.w : sl < 5.5 ? aColB.x : aColB.y;
            vColor.rgb *= texelFetch(uPal, ivec2(int(idx + 0.5), 0), 0).rgb;
          }
        }`);
    shader.fragmentShader = 'varying float vRough;\n' + shader.fragmentShader.replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vRough;');
  } else {
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        { vec3 nDummy = vec3(0.0, 1.0, 0.0); pose(transformed, nDummy); }`);
  }
}

/** palette: colours in a 256 x 1 float texture, looked up by the per-instance indices */
export function personMaterial(palette: THREE.DataTexture): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true });
  const pal = { value: palette as THREE.Texture };
  m.onBeforeCompile = (s) => inject(s, true, pal);
  m.customProgramCacheKey = () => 'pedestrian-v4';
  addLampLight(m);
  return m;
}

export function personDepthMaterial(): THREE.MeshDepthMaterial {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.onBeforeCompile = (s) => inject(s, false);
  m.customProgramCacheKey = () => 'pedestrian-depth-v4';
  return m;
}
