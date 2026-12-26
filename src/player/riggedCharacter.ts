import * as THREE from 'three';
import type { FallPose } from './tumble';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { addIndoorLight, indoor } from '../world/interiorKit';
import { addLampLight } from '../world/lamplight';
import { OUTFITS, palmFabric, type Outfit } from './character';
import { SPEED } from './controller';

/**
 * The protagonist as a rigged, skinned glTF model (public/models/player.glb) played with real
 * animation clips. Same outside interface as the procedural Character, so main.ts can use either.
 * Local forward is +Z, feet on y = 0.
 *
 * Swapping in another model: any .glb with a humanoid skeleton works as long as it carries clips
 * whose names match CLIP_NAMES below (case-insensitive). Missing optional clips fall back sensibly.
 */

/**
 * How the player holds on to a vehicle, in the vehicle's own space (x left, y up, z forward).
 * Left-hand values; the right side mirrors x unless given separately.
 */
export interface RidePose {
  /** hip bone */
  hip: [number, number, number];
  /** forward lean of the upper body (radians) */
  lean: number;
  wrist: [number, number, number];
  /** middle of the handlebar grip */
  grip: [number, number, number];
  ankle: [number, number, number];
  ankleR?: [number, number, number];
  /** how far the knees point outwards */
  knees: number;
  /** left ankle when a foot goes down at a standstill */
  prop?: [number, number, number];
  stand?: boolean;
}

export interface PlayerFigure {
  root: THREE.Object3D;
  seated: boolean;
  /** set while on a vehicle: the root then sits at the vehicle's origin and tilts with it */
  ride?: RidePose | null;
  /** speed of that vehicle, for putting a foot down */
  rideSpeed?: number;
  /** thrown to the ground, or getting up from it */
  fall?: FallPose | null;
  /** swimming: 0 treading water .. 1 front crawl */
  swim?: number | null;
  /** holding a fishing rod at this angle (radians up from level) */
  rod?: number | null;
  outfit: number;
  setOutfit(i: number): Outfit;
  punch(): boolean;
  animate(dt: number, speed: number, onGround: boolean, velY: number, sprint: boolean): void;
}

/** key poses from lying face down to standing: hips [y, z], tilt of hips and back, wrists and ankles (left side, root space) */
interface Key { hip: [number, number]; pelvis: number; back: number; wrist: [number, number, number]; ankle: [number, number, number]; knee: [number, number, number] }
const GET_UP: Key[] = [
  { hip: [0.17, 0], pelvis: 1.55, back: 1.55, wrist: [0.42, 0.08, 0.62], ankle: [0.17, 0.1, -0.82], knee: [0.3, -1, 0.1] },
  { hip: [0.42, -0.02], pelvis: 1.3, back: 1.02, wrist: [0.27, 0.07, 0.56], ankle: [0.15, 0.1, -0.44], knee: [0.15, -1, 0.5] },
  { hip: [0.5, -0.08], pelvis: 0.75, back: 0.8, wrist: [0.24, 0.3, 0.46], ankle: [0.14, 0.1, -0.02], knee: [0.3, 0.1, 1] },
  { hip: [0.8, -0.04], pelvis: 0.3, back: 0.4, wrist: [0.25, 0.75, 0.3], ankle: [0.12, 0.09, 0], knee: [0.2, 0.1, 1] },
];
const smooth = (x: number) => x * x * (3 - 2 * x);

/** where a fishing rod is held, in the figure's own space */
export const ROD_HAND = new THREE.Vector3(-0.08, 1.06, 0.4);

const HEIGHT = 1.74;
const PUNCH_SPEED = 1.7;
/** multiplied into the textures: near-black hair, and skin nudged toward the player's portrait */
const HAIR_TINT = 0x2a211b;
const SKIN_TINT = 0xe2cbbb;

/** name patterns per animation slot, first match wins */
const CLIP_NAMES: Record<string, RegExp[]> = {
  idle: [/^idle_loop$/i, /^idle$/i, /idle/i],
  walk: [/^walk_loop$/i, /^walk_fwd/i, /^walk/i],
  jog: [/^jog_fwd_loop$/i, /^jog/i, /^run$/i, /run_loop/i],
  sprint: [/^sprint_loop$/i, /sprint/i, /run_fast/i],
  jumpUp: [/^jump_start$/i, /jump_up/i, /^jump$/i],
  air: [/^jump_loop$/i, /fall/i, /jump_idle/i],
  punchL: [/punch_jab/i, /punch_left/i, /^punch/i],
  punchR: [/punch_cross/i, /punch_right/i, /^punch/i],
  sit: [/driving/i, /sitting_idle/i, /sit.*loop/i, /^sit/i],
};

/** natural ground speed of each locomotion clip, for matching foot speed to the controller */
const LOCO = [
  { key: 'walk', speed: SPEED.walk },
  { key: 'jog', speed: SPEED.jog },
  { key: 'sprint', speed: SPEED.sprint },
] as const;

/** bones the punch overrides (the legs keep walking underneath) */
const UPPER = /spine|chest|neck|head|clavicle|shoulder|upperarm|lowerarm|forearm|arm|hand|finger|thumb|index|middle|ring|pinky/i;

/** bones whose skin is covered by each piece of clothing (Rigify "DEF-" names, other rigs mostly match) */
const SHIRT = /spine|chest|shoulder|clavicle|upper_?arm/i;
const LOWER = /hips|pelvis|thigh|shin|calf|upper_?leg|lower_?leg/i;
const SHOE = /foot|toe|ball/i;
/** meshes that are never dressed */
const NOT_CLOTHED = /hair|eye|brow|lash|teeth|tongue|beard/i;

const damp =(cur: number, target: number, rate: number, dt: number) => cur + (target - cur) * (1 - Math.exp(-rate * dt));

export class RiggedCharacter implements PlayerFigure {
  root = new THREE.Group();
  seated = false;
  outfit = 0;

  ride: RidePose | null = null;
  rideSpeed = 0;
  private propW = 0;
  private bones = new Map<string, THREE.Object3D>();
  /** the head's turn in the model's rest pose (facing straight ahead), and fingers closed into a fist */
  private restHead = new THREE.Quaternion();
  private fist: [THREE.Object3D, THREE.Quaternion][] = [];

  fall: FallPose | null = null;
  swim: number | null = null;
  rod: number | null = null;
  private stroke = 0;
  private crawl = 0;
  private mixer: THREE.AnimationMixer;
  private model: THREE.Object3D;
  private baseY = 0;
  private hips: THREE.Object3D | null = null;
  private standHipY = 0;
  private tmp = new THREE.Vector3();
  private actions: Record<string, THREE.AnimationAction | undefined> = {};
  private w: Record<string, number> = {};
  private phase = 0;
  private punchT = 0;
  private punchSide = 0;
  /** clothing colours, shared by every dressed mesh */
  private cloth = {
    uShirt: { value: new THREE.Color() },
    uLower: { value: new THREE.Color() },
    uShoe: { value: new THREE.Color() },
    uFabric: { value: null as THREE.Texture | null },
    uUseFabric: { value: 0 },
    uFabricScale: { value: 1 },
  };

  /**
   * Paint clothes onto a bare base body: each vertex is shirt, trousers or shoe according to the
   * bones it follows (torso and upper arms = short-sleeved shirt, hips and legs = trousers,
   * feet = shoes). Works on any body rigged to the same skeleton, and recolours instantly.
   */
  private dress(mesh: THREE.SkinnedMesh) {
    const g = mesh.geometry;
    const si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight');
    if (!si || !sw) return;
    const region = mesh.skeleton.bones.map((b) => (SHIRT.test(b.name) ? 0 : LOWER.test(b.name) ? 1 : SHOE.test(b.name) ? 2 : -1));
    const cloth = new Float32Array(si.count * 3);
    for (let v = 0; v < si.count; v++) {
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(v, k);
        const r = region[si.getComponent(v, k)];
        if (w > 0 && r >= 0) cloth[v * 3 + r] += w;
      }
    }
    g.setAttribute('aCloth', new THREE.BufferAttribute(cloth, 3));
    // fabric pattern repeats per metre of the body, whatever units the model was built in
    g.computeBoundingBox();
    const bb = g.boundingBox!;
    const hGeom = Math.max(bb.max.y - bb.min.y, bb.max.z - bb.min.z);
    this.cloth.uFabricScale.value = (HEIGHT / Math.max(hGeom, 1e-4)) * 2.4;

    const mat = (mesh.material as THREE.MeshStandardMaterial).clone();
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.cloth);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec3 aCloth;
          varying vec3 vCloth;
          varying vec3 vClothP;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vCloth = aCloth;
          vClothP = position;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vCloth;
          varying vec3 vClothP;
          uniform vec3 uShirt;
          uniform vec3 uLower;
          uniform vec3 uShoe;
          uniform sampler2D uFabric;
          uniform float uUseFabric;
          uniform float uFabricScale;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          {
            vec3 cw = smoothstep(0.38, 0.62, vCloth);
            vec3 shirtC = uShirt;
            if (uUseFabric > 0.5) shirtC = texture2D(uFabric, vec2(vClothP.x + vClothP.z, vClothP.y) * uFabricScale).rgb;
            diffuseColor.rgb = mix(diffuseColor.rgb, shirtC, cw.x);
            diffuseColor.rgb = mix(diffuseColor.rgb, uLower, cw.y);
            diffuseColor.rgb = mix(diffuseColor.rgb, uShoe, cw.z);
          }`);
    };
    mat.customProgramCacheKey = () => 'player-cloth';
    mesh.material = mat;
  }

  /** Loads the model; resolves to null if the file is missing or broken, so the caller can fall back. */
  static async load(url: string): Promise<RiggedCharacter | null> {
    try {
      const gltf = await new GLTFLoader().loadAsync(url);
      if (!gltf.animations.length) { console.warn('player.glb has no animations, using the built-in character'); return null; }
      return new RiggedCharacter(gltf.scene, gltf.animations);
    } catch (e) {
      console.warn('Could not load the rigged player model, using the built-in character', e);
      return null;
    }
  }

  private constructor(model: THREE.Object3D, clips: THREE.AnimationClip[]) {
    // scale to a fixed height with the feet on y = 0
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    const s = HEIGHT / Math.max(0.01, box.max.y - box.min.y);
    model.scale.multiplyScalar(s);
    model.position.y -= box.min.y * s;
    this.root.add(model);
    this.model = model;
    this.baseY = model.position.y;
    // the game seats the figure by its standing hip height (as the old figure did), so remember it
    model.traverse((o) => { if ((o as THREE.Bone).isBone) this.bones.set(o.name.toLowerCase(), o); });
    model.traverse((o) => { if (!this.hips && /hips|pelvis/i.test(o.name) && (o as THREE.Bone).isBone) this.hips = o; });
    if (this.hips) {
      this.root.updateMatrixWorld(true);
      this.standHipY = this.hips.getWorldPosition(new THREE.Vector3()).y - this.root.position.y;
    }

    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      m.receiveShadow = true;
      // skinned bounds don't follow the animation; the figure is always near the camera anyway
      m.frustumCulled = false;
      m.renderOrder = -15; // with the interiors: before their doorway sheets
      const sk = m as THREE.SkinnedMesh;
      const dressed = sk.isSkinnedMesh && !NOT_CLOTHED.test(`${m.name} ${(m.material as THREE.Material).name}`);
      if (dressed) this.dress(sk);
      const mats = (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshStandardMaterial[];
      for (const mt of mats) {
        if (!mt.isMeshStandardMaterial) continue;
        // the hairstyle textures are neutral grey, meant to be tinted
        if (/hair|brow|beard/i.test(`${m.name} ${mt.name}`)) mt.color.setHex(HAIR_TINT);
        // skin: the pack's roughness map reads glossy and washed out under the tropical sun
        if (dressed) { mt.roughnessMap = null; mt.metalnessMap = null; mt.roughness = 0.66; mt.metalness = 0; mt.color.setHex(SKIN_TINT); }
        addLampLight(mt);
        addIndoorLight(mt, indoor.player);
      }
    });

    this.bones.get('head')?.getWorldQuaternion(this.restHead);
    // closed hands for holding handlebars, borrowed from the middle of the punch
    const punch = clips.find((c) => CLIP_NAMES.punchL[0].test(c.name));
    for (const t of punch?.tracks ?? []) {
      const [bone, prop] = t.name.split('.');
      const b = this.bones.get(bone.toLowerCase());
      if (b && prop === 'quaternion' && /^(index|middle|ring|pinky|thumb)_/i.test(bone)) {
        const i = Math.floor(t.times.length * 0.4) * 4, v = t.values.slice(i, i + 4);
        this.fist.push([b, new THREE.Quaternion(v[0], v[1], v[2], v[3])]);
      }
    }

    this.mixer = new THREE.AnimationMixer(model);
    const find = (key: string) => {
      for (const re of CLIP_NAMES[key]) {
        const c = clips.find((cl) => re.test(cl.name));
        if (c) return c;
      }
      return undefined;
    };
    for (const key of Object.keys(CLIP_NAMES)) {
      let clip = find(key);
      if (!clip) continue;
      if (key === 'punchL' || key === 'punchR') {
        // upper body only, so a punch thrown while walking keeps the legs walking
        clip = clip.clone();
        clip.tracks = clip.tracks.filter((t) => UPPER.test(t.name.split('.')[0]));
      }
      const a = this.mixer.clipAction(clip);
      a.enabled = true;
      a.setEffectiveWeight(0);
      if (key === 'jumpUp' || key.startsWith('punch')) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
      // the library's punches start from a guard stance and run about a second; play them snappier
      if (key.startsWith('punch')) a.timeScale = PUNCH_SPEED;
      a.play();
      this.actions[key] = a;
      this.w[key] = 0;
    }
    // locomotion clips are driven by hand (shared phase), not by the mixer clock
    for (const l of LOCO) if (this.actions[l.key]) this.actions[l.key]!.timeScale = 0;
    if (this.actions.idle) this.w.idle = 1;
    this.setOutfit(0);
  }

  setOutfit(i: number) {
    this.outfit = ((i % OUTFITS.length) + OUTFITS.length) % OUTFITS.length;
    const o = OUTFITS[this.outfit];
    this.cloth.uShirt.value.setHex(o.shirt);
    this.cloth.uUseFabric.value = o.print === 'palm' ? 1 : 0;
    if (o.print === 'palm') this.cloth.uFabric.value = palmFabric();
    this.cloth.uLower.value.setHex(o.lower);
    this.cloth.uShoe.value.setHex(o.sneakers ? 0xf0f0ec : o.slipper);
    return o;
  }

  punch(): boolean {
    if (this.punchT > 0 || !(this.actions.punchL || this.actions.punchR)) return false;
    this.punchT = 1e-4;
    this.punchSide = 1 - this.punchSide;
    const a = this.punchSide === 0 ? this.actions.punchL : this.actions.punchR ?? this.actions.punchL;
    a?.reset().play();
    return true;
  }

  animate(dt: number, speed: number, onGround: boolean, velY: number, sprint: boolean) {
    const target: Record<string, number> = {};
    for (const k of Object.keys(this.w)) target[k] = 0;

    if (this.ride?.stand) target.idle = 1;
    else if (this.seated) {
      if (this.actions.sit) target.sit = 1; else target.idle = 1;
    } else if (!onGround) {
      if (velY > 0.5 && this.actions.jumpUp) target.jumpUp = 1;
      else if (this.actions.air) target.air = 1;
      else target.jumpUp = 1;
    } else {
      // blend idle → walk → jog → sprint by speed
      const v = sprint ? Math.max(speed, SPEED.jog + 0.01) : speed;
      if (v < 0.15) target.idle = 1;
      else if (v <= SPEED.walk) { const t = v / SPEED.walk; target.idle = 1 - t; target.walk = t; }
      else if (v <= SPEED.jog) { const t = (v - SPEED.walk) / (SPEED.jog - SPEED.walk); target.walk = 1 - t; target.jog = t; }
      else { const t = Math.min(1, (v - SPEED.jog) / (SPEED.sprint - SPEED.jog)); target.jog = 1 - t; target.sprint = t; }
      // missing clips hand their weight to the nearest one that exists
      if (!this.actions.sprint) { target.jog = (target.jog ?? 0) + (target.sprint ?? 0); target.sprint = 0; }
      if (!this.actions.jog) { target.walk = (target.walk ?? 0) + (target.jog ?? 0); target.jog = 0; }
      // shared stride phase: advance at the rate the blended clips would, scaled to the real speed
      let rate = 0, wsum = 0;
      for (const l of LOCO) {
        const a = this.actions[l.key], wt = target[l.key] ?? 0;
        if (!a || wt <= 0) continue;
        rate += wt * (Math.max(speed, 0.4) / l.speed) / a.getClip().duration;
        wsum += wt;
      }
      if (wsum > 0) this.phase = (this.phase + dt * rate / wsum) % 1;
    }
    if (!this.seated && onGround && this.w.jumpUp > 0.01 && this.actions.jumpUp) this.actions.jumpUp.reset();

    // fade weights (fast in the air so the jump reads immediately)
    const rate = !onGround ? 14 : 9;
    for (const k of Object.keys(this.w)) {
      if (k.startsWith('punch')) continue;
      this.w[k] = damp(this.w[k], target[k] ?? 0, rate, dt);
      this.actions[k]?.setEffectiveWeight(this.w[k]);
    }
    for (const l of LOCO) {
      const a = this.actions[l.key];
      if (a) a.time = this.phase * a.getClip().duration;
    }

    // punch: a heavy weight on the upper body overrides the walk/idle underneath
    if (this.punchT > 0) {
      const a = this.punchSide === 0 ? this.actions.punchL : this.actions.punchR ?? this.actions.punchL;
      const D = a ? a.getClip().duration / PUNCH_SPEED : 0.5;
      this.punchT += dt;
      const t = this.punchT / D;
      const e = t < 0.15 ? t / 0.15 : t > 0.8 ? Math.max(0, (1 - t) / 0.2) : 1;
      a?.setEffectiveWeight(e * 20);
      if (t >= 1) { this.punchT = 0; a?.setEffectiveWeight(0); }
    }
    this.mixer.update(dt);

    // seated clips put the hips at chair height above the feet; lift the body so the hips sit
    // where the vehicle seat expects them (the standing hip height above the seat point)
    const sitW = this.w.sit ?? 0;
    this.model.position.set(0, this.baseY, 0);
    if (this.ride) { this.hold(this.ride, dt); return; }
    this.propW = 0;
    if (this.fall) { this.sprawl(this.fall); return; }
    if (this.swim !== null) { this.swimming(this.swim, dt); return; }
    this.crawl = 0;
    if (this.rod !== null) this.holdRod(this.rod);
    if (this.hips && sitW > 0.001) {
      this.root.updateMatrixWorld(true);
      const hipY = this.hips.getWorldPosition(this.tmp).y - this.root.getWorldPosition(new THREE.Vector3()).y;
      this.model.position.y = this.baseY + (this.standHipY - hipY) * sitW;
    }
  }

  /** turn a bone so that the point `from` on it swings round to `to` (world space) */
  private aim(bone: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3) {
    const o = bone.getWorldPosition(new THREE.Vector3());
    const turn = new THREE.Quaternion().setFromUnitVectors(from.clone().sub(o).normalize(), to.clone().sub(o).normalize());
    this.setWorldTurn(bone, turn.multiply(bone.getWorldQuaternion(new THREE.Quaternion())));
  }

  private setWorldTurn(bone: THREE.Object3D, q: THREE.Quaternion) {
    bone.quaternion.copy(bone.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(q));
    bone.updateMatrixWorld(true);
  }

  /** bend a limb (upper, lower, end bone) so its end lands on the target, with the joint towards `pole` */
  private reach(upper: THREE.Object3D, lower: THREE.Object3D, end: THREE.Object3D, target: THREE.Vector3, pole: THREE.Vector3) {
    const at = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());
    const s = at(upper), j = at(lower), e = at(end);
    const a = s.distanceTo(j), b = j.distanceTo(e);
    const dir = target.clone().sub(s), d = THREE.MathUtils.clamp(dir.length(), Math.abs(a - b) + 0.01, (a + b) * 0.998);
    dir.normalize();
    const along = (a * a - b * b + d * d) / (2 * d), off = Math.sqrt(Math.max(0, a * a - along * along));
    const side = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
    this.aim(upper, j, s.clone().addScaledVector(dir, along).addScaledVector(side, off));
    this.aim(lower, at(end), s.clone().addScaledVector(dir, d));
  }

  /** flung through the air, flat out on the ground, and getting back up on hands and feet */
  private sprawl(f: FallPose) {
    const B = (n: string) => this.bones.get(n), hips = this.hips, spine = B('spine_01'), neck = B('neck_01'), head = B('head');
    if (!hips || !spine || !neck || !head) return;
    this.root.updateMatrixWorld(true);
    const at = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());
    const dir = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).transformDirection(this.root.matrixWorld);
    const world = (x: number, y: number, z: number) => this.root.localToWorld(new THREE.Vector3(x, y, z));
    const tip = (o: THREE.Object3D, a: number) => this.setWorldTurn(o, new THREE.Quaternion().setFromAxisAngle(dir(1, 0, 0), a).multiply(o.getWorldQuaternion(new THREE.Quaternion())));
    const own = (k: string) => this.root.worldToLocal(at(B(k)!));
    // where the running clip has the limbs, to blend back into it at the end
    const std: Record<string, THREE.Vector3> = { hip: this.root.worldToLocal(at(hips)) };
    for (const k of ['hand_l', 'hand_r', 'foot_l', 'foot_r']) std[k] = own(k);
    let K: Key, w = 1;
    if (f.air) {
      const t = f.time * 9;
      K = { hip: [0.95, 0], pelvis: f.roll, back: f.roll + 0.25, wrist: [0.6, 0.5 + 0.12 * Math.sin(t), 0.25], ankle: [0.22, -0.68, -0.15 + 0.2 * Math.sin(t * 0.7)], knee: [0.3, 0.2, 1] };
      w = Math.min(1, f.time * 6);
    } else {
      const s = f.up * GET_UP.length, i = Math.min(GET_UP.length - 1, Math.floor(s)), u = smooth(Math.min(1, s - i)), a = GET_UP[i], b = GET_UP[Math.min(GET_UP.length - 1, i + 1)];
      const mix = (x: number, y: number) => x + (y - x) * u, v3 = (x: number[], y: number[]) => x.map((q, n) => mix(q, y[n])) as [number, number, number];
      K = { hip: [mix(a.hip[0], b.hip[0]), mix(a.hip[1], b.hip[1])], pelvis: mix(a.pelvis, b.pelvis), back: mix(a.back, b.back), wrist: v3(a.wrist, b.wrist), ankle: v3(a.ankle, b.ankle), knee: v3(a.knee, b.knee) };
      if (i === GET_UP.length - 1) w = 1 - u;
    }
    const hip = new THREE.Vector3(0, K.hip[0], K.hip[1]).lerp(std.hip, 1 - w);
    this.model.position.add(hip.clone().sub(std.hip));
    this.model.updateMatrixWorld(true);
    tip(hips, K.pelvis * w);
    tip(spine, (K.back - K.pelvis) * w);
    if (!f.air) tip(head, -0.35 * w * Math.min(1, f.up * 3));
    const c = Math.cos(K.pelvis), n = Math.sin(K.pelvis);
    for (const [k, side] of [['l', 1], ['r', -1]] as const) {
      const ua = B(`upperarm_${k}`), la = B(`lowerarm_${k}`), hand = B(`hand_${k}`), th = B(`thigh_${k}`), calf = B(`calf_${k}`), foot = B(`foot_${k}`);
      if (!ua || !la || !hand || !th || !calf || !foot) continue;
      const kick = f.air ? side * 0.16 * Math.sin(f.time * 7) : 0;
      let a = new THREE.Vector3(K.wrist[0] * side, K.wrist[1], K.wrist[2] + kick), g = new THREE.Vector3(K.ankle[0] * side, K.ankle[1], K.ankle[2] - kick);
      let pole = new THREE.Vector3(K.knee[0] * side, K.knee[1], K.knee[2]);
      if (f.air) {
        // limbs go round with the body
        const turn = (v: THREE.Vector3) => new THREE.Vector3(v.x, v.y * c - v.z * n, v.y * n + v.z * c);
        a = turn(a).add(hip); g = turn(g).add(hip); pole = turn(pole);
      }
      a.lerp(std[`hand_${k}`], 1 - w); g.lerp(std[`foot_${k}`], 1 - w);
      this.reach(ua, la, hand, world(a.x, a.y, a.z), dir(side, f.air ? 0 : 0.35, -0.5));
      this.reach(th, calf, foot, world(g.x, g.y, g.z), dir(pole.x, pole.y, pole.z));
    }
  }

  /** both hands on the rod: the right at the grip (see ROD_HAND), the left further up */
  private holdRod(a: number) {
    this.root.updateMatrixWorld(true);
    const dir = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).transformDirection(this.root.matrixWorld);
    for (const [k, side, up] of [['r', -1, -0.04], ['l', 1, 0.24]] as const) {
      const ua = this.bones.get(`upperarm_${k}`), la = this.bones.get(`lowerarm_${k}`), hand = this.bones.get(`hand_${k}`);
      if (!ua || !la || !hand) continue;
      const p = new THREE.Vector3(ROD_HAND.x + 0.03 * side, ROD_HAND.y + Math.sin(a) * up - 0.03, ROD_HAND.z + Math.cos(a) * up - 0.06);
      this.reach(ua, la, hand, this.root.localToWorld(p), dir(0.7 * side, -1, -0.3));
    }
    for (const [b, q] of this.fist) b.quaternion.copy(q);
  }

  /** in the water, the root at the surface: upright and sculling when still, front crawl when moving */
  private swimming(v: number, dt: number) {
    const B = (n: string) => this.bones.get(n), hips = this.hips, spine = B('spine_01'), head = B('head');
    if (!hips || !spine || !head) return;
    this.crawl = damp(this.crawl, v > 0.05 ? 1 : 0, 3, dt);
    this.stroke += dt * (2.2 + 3.4 * v);
    const w = smooth(this.crawl), t = this.stroke, mix = (a: number, b: number) => a + (b - a) * w;
    this.root.updateMatrixWorld(true);
    const at = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());
    const dir = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).transformDirection(this.root.matrixWorld);
    const world = (x: number, y: number, z: number) => this.root.localToWorld(new THREE.Vector3(x, y, z));
    const turn = (o: THREE.Object3D, axis: THREE.Vector3, a: number) => this.setWorldTurn(o, new THREE.Quaternion().setFromAxisAngle(axis, a).multiply(o.getWorldQuaternion(new THREE.Quaternion())));
    const hipY = mix(-0.4, -0.08), hipZ = mix(0, -0.35);
    this.model.position.add(new THREE.Vector3(0, hipY, hipZ).sub(this.root.worldToLocal(at(hips))));
    this.model.updateMatrixWorld(true);
    turn(hips, dir(1, 0, 0), mix(0.12, 1.42));
    // the body rolls with each stroke
    turn(spine, dir(0, 0, 1), 0.28 * w * Math.sin(t));
    turn(head, dir(1, 0, 0), -0.85 * w);
    for (const [k, side] of [['l', 1], ['r', -1]] as const) {
      const ua = B(`upperarm_${k}`), la = B(`lowerarm_${k}`), hand = B(`hand_${k}`), th = B(`thigh_${k}`), calf = B(`calf_${k}`), foot = B(`foot_${k}`);
      if (!ua || !la || !hand || !th || !calf || !foot) continue;
      const a = -t + (side > 0 ? 0 : Math.PI), sh = this.root.worldToLocal(at(ua));
      // over the water going forward, under it pulling back
      const crawl = new THREE.Vector3(sh.x + 0.05 * side, sh.y + (Math.sin(a) > 0 ? 0.38 : 0.5) * Math.sin(a), sh.z + 0.12 + 0.5 * Math.cos(a));
      const scull = new THREE.Vector3((0.48 + 0.14 * Math.sin(t * 1.4)) * side, -0.2, 0.28 + 0.1 * Math.cos(t * 1.4));
      const p = scull.lerp(crawl, w);
      this.reach(ua, la, hand, world(p.x, p.y, p.z), dir(side, mix(-0.6, 0.7), mix(-0.4, 0)));
      const kick = Math.sin(t * 3 + (side > 0 ? 0 : Math.PI)), tread = Math.sin(t * 1.5 + (side > 0 ? 0 : Math.PI));
      this.reach(th, calf, foot, world(mix(0.17, 0.1) * side, mix(-1.22 + 0.12 * tread, -0.24 + 0.13 * kick), mix(0.12 * tread, -1.17)), dir(0.25 * side, mix(0.1, -1), mix(1, 0)));
    }
  }

  /** on a vehicle: hips on the saddle, hands on the grips, feet on the pegs, whatever clip is playing */
  private hold(r: RidePose, dt: number) {
    const B = (n: string) => this.bones.get(n);
    const hips = this.hips, spine = B('spine_01'), neck = B('neck_01'), head = B('head');
    if (!hips || !spine || !neck || !head) return;
    this.root.updateMatrixWorld(true);
    const world = (x: number, y: number, z: number) => this.root.localToWorld(new THREE.Vector3(x, y, z));
    const dir = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).transformDirection(this.root.matrixWorld);
    // hips first; everything else hangs off them
    this.model.position.add(new THREE.Vector3(...r.hip).sub(this.root.worldToLocal(hips.getWorldPosition(new THREE.Vector3()))));
    this.model.updateMatrixWorld(true);
    // lean the back, and keep the head looking ahead
    const s0 = spine.getWorldPosition(new THREE.Vector3());
    this.aim(spine, neck.getWorldPosition(new THREE.Vector3()), s0.addScaledVector(dir(0, Math.cos(r.lean), Math.sin(r.lean)), 1));
    // square the shoulders to the handlebars (the clip sits a little sideways)
    const at = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());
    const twist = (bone: THREE.Object3D, axis: THREE.Vector3, have: THREE.Vector3, want: THREE.Vector3) => {
      const h = have.clone().addScaledVector(axis, -have.dot(axis)), w = want.clone().addScaledVector(axis, -want.dot(axis));
      if (h.lengthSq() < 1e-8 || w.lengthSq() < 1e-8) return;
      const ang = Math.atan2(h.clone().cross(w).dot(axis), h.dot(w));
      this.setWorldTurn(bone, new THREE.Quaternion().setFromAxisAngle(axis, ang).multiply(bone.getWorldQuaternion(new THREE.Quaternion())));
    };
    const sl = B('upperarm_l'), sr = B('upperarm_r');
    if (sl && sr) twist(spine, dir(0, Math.cos(r.lean), Math.sin(r.lean)), at(sl).sub(at(sr)), dir(1, 0, 0));
    this.setWorldTurn(head, this.root.getWorldQuaternion(new THREE.Quaternion()).multiply(this.restHead));
    for (const [b, q] of this.fist) b.quaternion.copy(q);

    const stopped = !!r.prop && Math.abs(this.rideSpeed) < 0.8;
    this.propW = damp(this.propW, stopped ? 1 : 0, stopped ? 6 : 9, dt);
    for (const [k, side] of [['l', 1], ['r', -1]] as const) {
      const ua = B(`upperarm_${k}`), la = B(`lowerarm_${k}`), hand = B(`hand_${k}`);
      if (ua && la && hand) this.reach(ua, la, hand, world(r.wrist[0] * side, r.wrist[1], r.wrist[2]), dir(0.75 * side, -1, -0.35));
      const mid = B(`middle_01_${k}`), idx = B(`index_01_${k}`), pinky = B(`pinky_01_${k}`);
      if (hand && mid && idx && pinky) {
        // knuckles over the grip, palm down, index finger towards the middle of the bars
        const g = world(r.grip[0] * side, r.grip[1] + 0.03, r.grip[2]);
        this.aim(hand, at(mid), g);
        twist(hand, g.sub(at(hand)).normalize(), at(idx).sub(at(pinky)), dir(-side, 0.1, 0));
      }
      const th = B(`thigh_${k}`), calf = B(`calf_${k}`), foot = B(`foot_${k}`), ball = B(`ball_${k}`);
      if (!th || !calf || !foot) continue;
      const a = new THREE.Vector3(...(side < 0 && r.ankleR ? r.ankleR : r.ankle));
      if (side < 0 && !r.ankleR) a.x *= -1;
      const w = side > 0 && r.prop ? this.propW : 0;
      if (w > 0.001) {
        // swing the foot out as it goes down, and find the ground even if the bike leans
        a.lerp(new THREE.Vector3(...r.prop!), w);
        a.x += Math.sin(Math.PI * w) * 0.06;
      }
      this.reach(th, calf, foot, world(a.x, a.y, a.z), dir(r.knees * side + w * 0.15 * side, 0.25, 1));
      if (ball) {
        const f = foot.getWorldPosition(new THREE.Vector3());
        this.aim(foot, ball.getWorldPosition(new THREE.Vector3()), f.addScaledVector(dir(0.12 * side, -0.62, 1), 1));
      }
    }
  }
}
