import * as THREE from 'three';
import type { Collision } from '../world/collision';
import { isLand, type LandMask } from '../world/landmask';
import type { PlayerController } from './controller';

/** What the body is doing during a fall; the figure turns it into a pose. */
export interface FallPose {
  /** in the air: whole-body roll about the hips; on the ground: 0 lying .. 1 back on the feet */
  air: boolean;
  roll: number;
  up: number;
  time: number;
}

const G = 15;

/** A hard knock: thrown through the air, a slide, a moment on the ground, then up again. */
export class Tumble {
  active = false;
  readonly pose: FallPose = { air: true, roll: 0, up: 0, time: 0 };
  private vel = new THREE.Vector3();
  private lie = 0;
  private spin = 0;
  onThud = () => {};

  constructor(private player: PlayerController, private collision: Collision, private mask: LandMask) {}

  /** vx, vz: how fast the body flies off (m/s); force: how hard the knock was, for how long to lie there */
  start(vx: number, vz: number, vy: number, force: number) {
    const v = Math.hypot(vx, vz), p = this.player;
    this.active = true;
    this.vel.set(vx, vy, vz);
    if (v > 0.5) p.facing = Math.atan2(vx, vz);
    this.pose.air = true; this.pose.roll = 0; this.pose.up = 0; this.pose.time = 0;
    this.lie = 1.3 + Math.min(1.6, force * 0.07);
    // land flat: a quarter turn forwards, or one and a quarter when thrown hard
    const T = (vy + Math.sqrt(vy * vy + 2 * G * Math.max(0.1, p.pos.y - this.floor() + 0.4))) / G;
    this.spin = (Math.PI / 2 + (force > 16 ? Math.PI * 2 : 0)) / Math.max(0.25, T);
    p.onGround = false;
    p.vel.set(0, 0);
  }
  private floor() { const p = this.player.pos; return this.collision.groundAt(p.x, p.z, p.y); }

  update(dt: number) {
    if (!this.active) return;
    const p = this.player.pos, s = this.pose, v = this.vel;
    s.time += dt;
    // sideways: off walls with a dull bounce, never into the water
    const nx = p.x + v.x * dt, nz = p.z + v.z * dt;
    if (p.y > 3 || isLand(this.mask, nx, nz)) { p.x = nx; p.z = nz; } else { v.x *= -0.2; v.z *= -0.2; }
    const bx = p.x, bz = p.z;
    this.collision.resolve(p, 0.32, p.y);
    if (Math.hypot(p.x - bx, p.z - bz) > 0.01) { v.x *= 0.4; v.z *= 0.4; }
    if (s.air) {
      const before = p.y;
      v.y -= G * dt;
      p.y += v.y * dt;
      s.roll += this.spin * dt;
      const g = this.collision.groundAt(p.x, p.z, before);
      if (p.y <= g) { p.y = g; s.air = false; s.roll = Math.PI / 2; s.time = 0; v.y = 0; this.onThud(); }
    } else {
      const f = Math.exp(-3.4 * dt);
      v.x *= f; v.z *= f;
      p.y = this.floor();
      if (Math.hypot(v.x, v.z) < 1) {
        this.lie -= dt;
        if (this.lie <= 0) s.up = Math.min(1, s.up + dt / 1.5);
      }
      if (s.up >= 1) this.active = false;
    }
    this.player.velY = 0;
    this.player.onGround = !s.air; // flat on the ground the body starts from the standing clip, not the jump
    this.player.vel.set(0, 0);
  }
}
