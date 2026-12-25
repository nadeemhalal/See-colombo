import * as THREE from 'three';
import type { Input } from './input';
import type { Collision } from '../world/collision';
import { isLand, type LandMask } from '../world/landmask';
import { VEHICLE_TYPES, drivenShape, vehicleMaterial, type VehicleType } from '../traffic/models';
import type { Circle } from '../traffic/traffic';
import type { RidePose } from './riggedCharacter';

const ROAD_Y = 0.07;

/** How each kind of vehicle drives, and where the player sits on it. */
interface Handling {
  wheelbase: number;
  maxFwd: number; // m/s
  maxRev: number;
  accel: number;
  brake: number;
  /** collision circles: centres from -half to +half along the heading, radius r */
  half: number;
  r: number;
  /** character root in vehicle space when seated (x right-hand drive is negative) */
  seat: [number, number, number];
  /** stand instead of sit (e-scooter) */
  stand?: boolean;
  /** shut in behind dark glass: the player is not drawn while inside */
  closed?: boolean;
  /** engine noise (not on a bicycle) */
  engine: boolean;
  /** leans into corners like a two-wheeler instead of rolling out */
  leans?: boolean;
}

const HANDLING: Record<string, Handling> = {
  tuktuk: { wheelbase: 1.8, maxFwd: 16, maxRev: 3.5, accel: 3.6, brake: 9, half: 0.75, r: 0.66, seat: [0, -0.06, 0.3], engine: true },
  car: { wheelbase: 2.6, maxFwd: 30, maxRev: 6, accel: 4.8, brake: 11, half: 1.3, r: 0.9, seat: [-0.38, -0.42, 0.05], engine: true, closed: true },
  hatch: { wheelbase: 2.35, maxFwd: 27, maxRev: 6, accel: 4.6, brake: 11, half: 1.05, r: 0.78, seat: [-0.32, -0.36, 0.0], engine: true, closed: true },
  suv: { wheelbase: 2.85, maxFwd: 30, maxRev: 6, accel: 4.4, brake: 10.5, half: 1.5, r: 0.96, seat: [-0.4, -0.18, 0.1], engine: true, closed: true },
  metrobus: { wheelbase: 6.1, maxFwd: 20, maxRev: 3, accel: 2.0, brake: 7, half: 4.8, r: 1.28, seat: [-0.8, 0.05, 5.1], engine: true, closed: true },
  van: { wheelbase: 2.9, maxFwd: 26, maxRev: 5, accel: 3.6, brake: 10, half: 1.45, r: 0.9, seat: [-0.42, -0.12, 1.25], engine: true, closed: true },
  bus: { wheelbase: 6.2, maxFwd: 20, maxRev: 3, accel: 1.9, brake: 7, half: 4.25, r: 1.26, seat: [-0.75, 0.42, 4.55], engine: true, closed: true },
  moto: { wheelbase: 1.3, maxFwd: 26, maxRev: 1.5, accel: 6.5, brake: 10, half: 0.55, r: 0.42, seat: [0, -0.05, -0.03], engine: true, leans: true },
  bicycle: { wheelbase: 1.05, maxFwd: 8.5, maxRev: 1, accel: 2.6, brake: 6, half: 0.45, r: 0.36, seat: [0, -0.03, -0.13], engine: false, leans: true },
  escooter: { wheelbase: 0.84, maxFwd: 7, maxRev: 1, accel: 2.8, brake: 6, half: 0.36, r: 0.34, seat: [0, 0.18, -0.12], stand: true, engine: true, leans: true },
};

/** two-wheelers: quickest turn (rad/s), and how much that eases off with speed (per m/s) */
const BIKE_TURN = 2, BIKE_EASE = 0.025;

/** where the rigged player's hips, wrists and ankles go; read off the grips, seats and pegs in scripts/blender */
const RIDE: Record<string, RidePose> = {
  tuktuk: { hip: [0, 0.96, 0.27], lean: 0.24, wrist: [0.32, 1.15, 0.695], grip: [0.32, 1.11, 0.78], ankle: [0.17, 0.47, 0.6], knees: 0.35 },
  moto: { hip: [0, 1.03, -0.16], lean: 0.55, wrist: [0.3, 1.095, 0.37], grip: [0.295, 1.094, 0.4], ankle: [0.17, 0.52, -0.09], knees: 0.22, prop: [0.36, 0.12, 0.02] },
  bicycle: { hip: [0, 1.03, -0.28], lean: 0.6, wrist: [0.27, 1.0, 0.2], grip: [0.267, 0.996, 0.24], ankle: [0.13, 0.42, 0.02], ankleR: [-0.13, 0.42, -0.28], knees: 0.12, prop: [0.33, 0.12, 0.02] },
  escooter: { hip: [0, 1.03, -0.07], lean: 0.2, wrist: [0.185, 1.095, 0.335], grip: [0.185, 1.073, 0.39], ankle: [0.045, 0.29, 0.05], ankleR: [-0.045, 0.29, -0.26], knees: 0.15, stand: true },
};

const geoCache = new Map<number, THREE.BufferGeometry>();

/** A vehicle the player can get into. Parked ones sit still; the one being driven uses arcade physics. */
export class Vehicle {
  group = new THREE.Group();
  body: THREE.Mesh;
  pos = new THREE.Vector3();
  heading = 0;
  speed = 0;
  steer = 0;
  readonly type: VehicleType;
  readonly h: Handling;
  /** taken from traffic (rather than one of the hand-placed tuk-tuks) */
  taken = false;
  /** a two-wheeler on its side after a hard crash: sliding, then lying there until someone picks it up */
  fallen = false;
  private slideX = 0;
  private slideZ = 0;
  private spin = 0;
  private roll = 0;
  private pitch = 0;

  constructor(public typeIndex: number, color: number) {
    this.type = VEHICLE_TYPES[typeIndex];
    this.h = HANDLING[this.type.name];
    let geo = geoCache.get(typeIndex);
    if (!geo) {
      const shape = drivenShape(this.type);
      geo = shape.geo;
      if (shape.final) geoCache.set(typeIndex, geo);
    }
    const mat = vehicleMaterial();
    mat.color.setHex(color);
    this.body = new THREE.Mesh(geo, mat);
    this.body.castShadow = true;
    this.body.receiveShadow = true;
    this.group.add(this.body);
  }

  get ridePose(): RidePose | null { return RIDE[this.type.name] ?? null; }

  get mass() { return this.type.mass; }
  /** rough radius for "is the player next to it" and for the crowd */
  get reach() { return this.h.half + this.h.r; }

  place(x: number, z: number, heading: number) {
    this.pos.set(x, 0, z);
    this.heading = heading;
    this.speed = 0;
    this.fallen = false;
    this.roll = this.pitch = 0;
    this.sync();
  }

  /** throw it on its side, sliding off at (vx, vz) */
  topple(vx: number, vz: number) {
    this.fallen = true;
    this.slideX = vx; this.slideZ = vz;
    this.spin = (Math.random() - 0.5) * 3;
    this.speed = 0;
    if (Math.abs(this.roll) < 0.02) this.roll = Math.random() < 0.5 ? -0.02 : 0.02;
  }
  standUp() { this.fallen = false; this.roll = this.pitch = 0; this.sync(); }

  /** for vehicles nobody is driving */
  coast(dt: number, collision: Collision, mask: LandMask) {
    const v = Math.hypot(this.slideX, this.slideZ), flat = 1.36;
    if (!this.fallen || (v < 0.05 && Math.abs(this.roll) >= flat)) return;
    this.roll = Math.sign(this.roll) * Math.min(flat, Math.abs(this.roll) + dt * 5);
    const x = this.pos.x + this.slideX * dt, z = this.pos.z + this.slideZ * dt;
    if (isLand(mask, x, z)) { this.pos.x = x; this.pos.z = z; } else this.slideX = this.slideZ = 0;
    const p = { x: this.pos.x, z: this.pos.z };
    collision.resolve(p, this.h.r + 0.2, 0.2);
    if (p.x !== this.pos.x || p.z !== this.pos.z) { this.slideX *= 0.3; this.slideZ *= 0.3; this.pos.x = p.x; this.pos.z = p.z; }
    const f = Math.exp(-2.6 * dt);
    this.slideX *= f; this.slideZ *= f; this.heading += this.spin * dt; this.spin *= f;
    this.sync();
  }

  /** world position of the driver's seat (where the character's root goes) */
  seat(out = new THREE.Vector3()) {
    const [x, y, z] = this.h.seat;
    return out.set(x, y, z).applyEuler(this.body.rotation).applyEuler(this.group.rotation).add(this.group.position);
  }

  /** the body's frame, tilt included: a rider posed in vehicle space goes here */
  frame(o: THREE.Object3D) {
    o.position.copy(this.group.position);
    o.quaternion.copy(this.group.quaternion).multiply(this.body.quaternion);
  }

  /** distance from a point to the vehicle's outline (0 inside) */
  distanceTo(x: number, z: number) {
    const hx = Math.sin(this.heading), hz = Math.cos(this.heading);
    const along = THREE.MathUtils.clamp((x - this.pos.x) * hx + (z - this.pos.z) * hz, -this.h.half, this.h.half);
    return Math.max(0, Math.hypot(x - this.pos.x - hx * along, z - this.pos.z - hz * along) - this.h.r);
  }

  circles(out: Circle[] = []): Circle[] {
    const hx = Math.sin(this.heading), hz = Math.cos(this.heading), { half, r } = this.h;
    // enough circles to cover the length without gaps (three for a bus)
    const n = Math.max(2, Math.ceil((half * 2) / (r * 1.6)) + 1);
    for (let i = 0; i < n; i++) {
      const t = -half + (2 * half * i) / (n - 1);
      out.push({ x: this.pos.x + hx * t, z: this.pos.z + hz * t, r });
    }
    return out;
  }

  /** returns impact strength (0 = none) for sound/feedback */
  drive(dt: number, input: Input, collision: Collision, mask: LandMask, obstacles: Circle[]): number {
    const { wheelbase, maxFwd, maxRev, accel, brake, half: HALF, r: R } = this.h;
    const { f, r } = input.axis();
    const brakeKey = input.isDown('Space');

    // throttle / brake / reverse
    if (f > 0) {
      this.speed += (this.speed < 0 ? brake : accel * (1 - Math.max(0, this.speed) / maxFwd)) * dt;
    } else if (f < 0) {
      if (this.speed > 0.3) this.speed -= brake * dt;
      else this.speed = Math.max(-maxRev, this.speed - accel * 0.6 * dt);
    } else {
      // engine braking and rolling resistance
      const drag = 0.9 + Math.abs(this.speed) * 0.05;
      this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), drag * dt);
    }
    if (brakeKey) this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), brake * 1.3 * dt);

    // steering gets tighter at low speed; long vehicles turn wider
    const v = Math.abs(this.speed);
    let maxSteer = 0.62 / (1 + v * 0.09);
    // a short two-wheeler would spin round on that much lock: hold it to a quick but steady turn
    if (this.h.leans && v > 0.5) maxSteer = Math.min(maxSteer, Math.atan((wheelbase * (BIKE_TURN / (1 + BIKE_EASE * v))) / v));
    const target = -r * maxSteer;
    this.steer += (target - this.steer) * (1 - Math.exp(-(this.h.leans ? 6 : 8) * dt));
    const yawRate = (this.speed * Math.tan(this.steer)) / wheelbase;
    this.heading += yawRate * dt;

    const hx = Math.sin(this.heading), hz = Math.cos(this.heading);
    const nx = this.pos.x + hx * this.speed * dt;
    const nz = this.pos.z + hz * this.speed * dt;
    const lead = Math.sign(this.speed || 1) * (HALF + R);
    let impact = 0;
    if (!isLand(mask, nx + hx * lead, nz + hz * lead)) {
      impact = Math.abs(this.speed);
      this.speed = 0;
    } else {
      this.pos.x = nx;
      this.pos.z = nz;
    }

    // buildings, trees, traffic: resolve front, middle and rear circles, then rebuild centre and heading
    const front = { x: this.pos.x + hx * HALF, z: this.pos.z + hz * HALF };
    const rear = { x: this.pos.x - hx * HALF, z: this.pos.z - hz * HALF };
    const f0x = front.x, f0z = front.z, r0x = rear.x, r0z = rear.z;
    collision.resolve(front, R, 0.2);
    collision.resolve(rear, R, 0.2);
    for (const c of [front, rear]) {
      for (const o of obstacles) {
        const dx = c.x - o.x, dz = c.z - o.z, d = Math.hypot(dx, dz), min = R + o.r;
        if (d < min && d > 1e-4) { c.x = o.x + (dx / d) * min; c.z = o.z + (dz / d) * min; }
      }
    }
    if (HALF > 2) {
      // long vehicles: a wall hitting the middle pushes the whole body
      const mid = { x: (front.x + rear.x) / 2, z: (front.z + rear.z) / 2 };
      const m0x = mid.x, m0z = mid.z;
      collision.resolve(mid, R, 0.2);
      front.x += mid.x - m0x; front.z += mid.z - m0z;
      rear.x += mid.x - m0x; rear.z += mid.z - m0z;
    }
    const moved = Math.hypot(front.x - f0x, front.z - f0z) + Math.hypot(rear.x - r0x, rear.z - r0z);
    if (moved > 0.01) {
      // only the head-on part of a hit costs speed, so you can scrape along a wall
      const px = (front.x - f0x + rear.x - r0x) / 2, pz = (front.z - f0z + rear.z - r0z) / 2;
      const pl = Math.hypot(px, pz) || 1;
      const headOn = Math.max(0, -((px * hx + pz * hz) / pl) * Math.sign(this.speed || 1));
      impact = Math.max(impact, Math.abs(this.speed) * headOn);
      this.speed *= 1 - 0.7 * headOn;
      this.pos.x = (front.x + rear.x) / 2;
      this.pos.z = (front.z + rear.z) / 2;
      this.heading = Math.atan2(front.x - rear.x, front.z - rear.z);
    }

    // body roll in corners (two-wheelers lean in), pitch under braking, for feel
    const lateral = yawRate * this.speed;
    const rollT = this.h.leans
      ? THREE.MathUtils.clamp(lateral * 0.07, -0.55, 0.55)
      : THREE.MathUtils.clamp(-lateral * 0.025 * (HALF > 2 ? 0.5 : 1), -0.12, 0.12);
    this.roll += (rollT - this.roll) * (1 - Math.exp(-6 * dt));
    const pitchT = this.h.leans ? 0 : f > 0 && this.speed < maxFwd * 0.6 ? -0.025 : (f < 0 || brakeKey) && this.speed > 1 ? 0.04 : 0;
    this.pitch += (pitchT - this.pitch) * (1 - Math.exp(-5 * dt));
    this.sync();
    return impact;
  }

  sync() {
    this.group.position.set(this.pos.x, ROAD_Y + (this.fallen ? 0.2 * Math.min(1, Math.abs(this.roll)) : 0), this.pos.z);
    this.group.rotation.set(0, this.heading, 0);
    this.body.rotation.set(this.pitch, 0, this.roll);
  }
}

/** The tuk-tuks parked around the map. */
export class TukTuk extends Vehicle {
  constructor(color: number) { super(0, color); }
}
