import * as THREE from 'three';
import type { Input } from '../player/input';
import type { LandMask } from '../world/landmask';
import { isLand } from '../world/landmask';
import type { Place } from './places';
import { read, rs, store, type Menu, type Wallet } from './wallet';

/** kilos and rupees a kilo; the prices are rounded guesses around 2026 Colombo market reports */
interface Species { name: string; en: string; kg: [number, number]; price: number; /** how hard it pulls, 0 to 1 */ pull: number; odds: { shore?: number; sea?: number; lake?: number }; color: number }
const FISH: Species[] = [
  { name: 'Salaya', en: 'sardines', kg: [0.6, 2], price: 550, pull: 0.12, odds: { shore: 34, sea: 6 }, color: 0x9fb2c0 },
  { name: 'Hurulla', en: 'herring', kg: [0.6, 1.8], price: 900, pull: 0.18, odds: { shore: 24, sea: 6 }, color: 0xa9bcc6 },
  { name: 'Linna', en: 'scad', kg: [0.5, 2], price: 640, pull: 0.22, odds: { shore: 22, sea: 10 }, color: 0x8fa69b },
  { name: 'Paraw', en: 'trevally', kg: [1.5, 7], price: 1600, pull: 0.45, odds: { shore: 13, sea: 20 }, color: 0xb8c4c0 },
  { name: 'Thora', en: 'seer fish', kg: [2, 8], price: 2600, pull: 0.62, odds: { shore: 3, sea: 14 }, color: 0x7f97a8 },
  { name: 'Balaya', en: 'skipjack tuna', kg: [2, 6], price: 1100, pull: 0.5, odds: { sea: 26 }, color: 0x4f6480 },
  { name: 'Kelawalla', en: 'yellowfin tuna', kg: [4, 16], price: 1900, pull: 0.78, odds: { sea: 10 }, color: 0x3d5270 },
  { name: 'Thalapath', en: 'sailfish', kg: [6, 20], price: 2100, pull: 0.88, odds: { sea: 4 }, color: 0x2f4468 },
  { name: 'Thilapiya', en: 'tilapia', kg: [0.4, 1.6], price: 700, pull: 0.2, odds: { lake: 80 }, color: 0x8a8f7c },
  { name: 'Lula', en: 'snakehead', kg: [0.6, 2.4], price: 1200, pull: 0.4, odds: { lake: 20 }, color: 0x5d5a40 },
];
const FEE = 500, BOX = 120, PERMIT = 'seeColombo.fishPermit', OWED = 'seeColombo.fishOwed', CATCH = 'seeColombo.catch';

export interface Spot { x: number; z: number; water: 'shore' | 'sea' | 'lake' }
type State =
  | { k: 'idle' } | { k: 'cast'; t: number } | { k: 'wait'; t: number; dip: number } | { k: 'bite'; t: number }
  | { k: 'reel'; f: Species; kg: number; left: number; far: number; pull: number; slack: number; t: number }
  | { k: 'show'; f: Species; t: number };

/** Rod fishing: a permit from the department, cast from the shore, a pier or a boat, then sell the catch. */
export class Fishing {
  group = new THREE.Group();
  permit = read(PERMIT) === 'yes';
  private owed = Number(read(OWED) ?? 0) || 0;
  private box: { i: number; kg: number }[] = [];
  private s: State = { k: 'idle' };
  private spot: Spot = { x: 0, z: 0, water: 'shore' };
  private rod: THREE.Group;
  private float: THREE.Mesh;
  private line: THREE.Line;
  private fish: THREE.Mesh;
  private tip = new THREE.Vector3();
  private time = 0;

  constructor(private wallet: Wallet, private menu: Menu, private water: (x: number, z: number) => number, private splash: (n: number) => void) {
    try { const c = JSON.parse(read(CATCH) ?? '[]'); if (Array.isArray(c)) this.box = c.filter((q) => FISH[q?.i] && q.kg > 0); } catch { /* damaged save: an empty box */ }
    const mat = (c: number, r = 0.6) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
    this.rod = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.014, 2.7, 8).rotateX(Math.PI / 2).translate(0, 0, 1.15), mat(0x23262a, 0.4));
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.4, 10).rotateX(Math.PI / 2), mat(0x8c5a34)), reel = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.05, 14).rotateZ(Math.PI / 2).translate(0, -0.07, 0.16), mat(0xb8bcc0, 0.3));
    pole.castShadow = true;
    this.rod.add(pole, grip, reel);
    this.float = new THREE.Mesh(new THREE.SphereGeometry(0.09, 14, 10), mat(0xe0402a));
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(14 * 3), 3));
    this.line = new THREE.Line(lg, new THREE.LineBasicMaterial({ color: 0xe8eef0, transparent: true, opacity: 0.7 }));
    this.line.frustumCulled = false;
    // a fish one metre long, nose up, hanging from its origin
    const body = new THREE.CylinderGeometry(1, 1, 1, 14, 20), p = body.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i) - 0.5, t = -y, a = Math.atan2(p.getZ(i), p.getX(i)), end = t > 0.84;
      const deep = Math.hypot(p.getX(i), p.getZ(i)) < 0.01 ? 0 : end ? 0.03 + (t - 0.84) * 0.85 : 0.145 * Math.sin(Math.PI * (t / 0.92) ** 0.75) + 0.008;
      p.setXYZ(i, Math.cos(a) * (end ? 0.008 : deep * 0.45), y, Math.sin(a) * deep);
    }
    body.computeVertexNormals();
    this.fish = new THREE.Mesh(body, mat(0x9fb2c0, 0.25));
    this.group.add(this.rod, this.float, this.line, this.fish);
  }

  get busy() { return this.s.k !== 'idle'; }
  /** the rod's angle, for the arms */
  get pose(): number | null { return this.busy ? (this.s.k === 'reel' ? 0.75 + this.s.pull * 0.35 : this.s.k === 'cast' ? 1.3 - this.s.t : 0.62) : null; }
  private get kilos() { return this.box.reduce((a, q) => a + q.kg, 0); }
  get holding() { return this.box.length; }

  /** water in reach of a cast from (x, z), facing h; afloat: how far the hull sticks out, for casting from a boat */
  static spot(mask: LandMask, x: number, z: number, h: number, afloat = -1): Spot | null {
    const sx = Math.sin(h), sz = Math.cos(h);
    let d = afloat >= 0 ? afloat : 1;
    if (afloat < 0) while (d < 8 && isLand(mask, x + sx * d, z + sz * d)) d += 1;
    if (isLand(mask, x + sx * d, z + sz * d) || isLand(mask, x + sx * (d + 3), z + sz * (d + 3)) || isLand(mask, x + sx * (d + 6), z + sz * (d + 6))) return null;
    const X = x + sx * (d + 6), Z = z + sz * (d + 6);
    const lake = X > 480 && Z > 200 && Z < 2200 || X > 1500 && Z > -400 && Z < 6000;
    let open = afloat >= 0 && !lake;
    if (open) for (let k = 0; k < 12; k++) if (isLand(mask, X + Math.cos(k * 0.524) * 220, Z + Math.sin(k * 0.524) * 220)) { open = false; break; }
    return { x: X, z: Z, water: lake ? 'lake' : open ? 'sea' : 'shore' };
  }

  cast(at: Spot) {
    if (!this.permit) { this.wallet.toast('You need a fishing permit first. Get one from the Department of Fisheries in Maligawatta (press K, then 1).', 6); return false; }
    if (this.kilos >= BOX) { this.wallet.toast('Your icebox is full. Sell your fish at a supermarket, meat shop or fish market.'); return false; }
    this.spot = at; this.s = { k: 'cast', t: 0 };
    return true;
  }
  stop(msg = '') { if (this.busy) { this.s = { k: 'idle' }; if (msg) this.wallet.toast(msg); } }

  private pick(): Species {
    const w = FISH.map((f) => f.odds[this.spot.water] ?? 0);
    let r = Math.random() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < w.length; i++) if ((r -= w[i]) < 0) return FISH[i];
    return FISH[0];
  }

  /** hand: where the rod is held (null: put away); h: which way it points; warm: draw everything once */
  update(dt: number, input: Input, hand: THREE.Vector3 | null, h: number, warm = false) {
    this.time += dt;
    if (!hand && this.busy) this.stop();
    const s = this.s, on = this.busy;
    this.rod.visible = on || warm; this.float.visible = this.line.visible = (on && s.k !== 'show') || warm; this.fish.visible = s.k === 'show' || warm;
    if (!on || !hand) return;
    const reeling = input.isDown('Space'), hit = (input.wasPressed('Space') || input.wasPressed('KeyB') || input.wasPressed('Enter'));
    let sink = 0, reach = 1;
    if (s.k === 'cast') {
      s.t += dt; reach = Math.min(1, s.t / 0.8);
      if (s.t > 0.8) { this.splash(1); this.s = { k: 'wait', t: 3 + Math.random() * 7, dip: 1 }; }
      this.wallet.panel('Casting…', '');
    } else if (s.k === 'wait') {
      s.t -= dt; s.dip -= dt;
      if (s.dip < 0) s.dip = 1.5 + Math.random() * 3;
      sink = s.dip < 0.25 ? 0.06 : 0;
      this.wallet.panel('Waiting for a bite', `Watch the float · icebox ${this.kilos.toFixed(1)} of ${BOX} kg${input.touch ? '' : ' · B pack up'}`);
      if (s.t <= 0) { this.s = { k: 'bite', t: 0 }; this.splash(3); }
      else if (input.wasPressed('KeyB') ) { this.stop('You packed up your rod.'); return; }
    } else if (s.k === 'bite') {
      s.t += dt; sink = 0.3 + Math.sin(s.t * 30) * 0.08;
      this.wallet.panel('A bite! Strike now', input.touch ? 'Tap Reel' : 'Press Space');
      if (hit) {
        const f = this.pick(), kg = f.kg[0] + (f.kg[1] - f.kg[0]) * Math.random() ** 1.7, far = 9 + f.pull * 16;
        this.s = { k: 'reel', f, kg, left: far, far, pull: 0.3, slack: 0, t: 0 };
      } else if (s.t > 1.8) { this.wallet.toast('It took the bait and got away.'); this.s = { k: 'wait', t: 3 + Math.random() * 6, dip: 1 }; }
    } else if (s.k === 'reel') {
      s.t += dt;
      // it runs, tires a little, and runs again
      const run = Math.max(0, Math.sin(s.t * 1.7) + 0.55 * Math.sin(s.t * 3.1 + 1)) * s.f.pull * (0.55 + 0.45 * (s.left / s.far));
      if (reeling) { s.pull += (0.2 + run * 1.15) * dt; s.left -= (2.7 - run * 1.6) * dt; }
      else { s.pull -= (0.75 - run * 0.4) * dt; s.left = Math.min(s.far + 6, s.left + run * 2.2 * dt); }
      s.pull = Math.max(0, s.pull);
      s.slack = s.pull <= 0.01 ? s.slack + dt : 0;
      sink = 0.22; reach = 0.15 + 0.85 * Math.min(1, s.left / s.far);
      this.wallet.panel(run > 0.3 ? 'It’s running! Ease off' : 'Reel it in', `${input.touch ? 'Hold Reel' : 'Hold Space'}, let go before the line snaps · ${Math.max(0, Math.ceil(s.left))} m`, s.pull);
      if (s.pull >= 1) { this.wallet.toast('The line snapped. Let go when it turns red.'); this.s = { k: 'wait', t: 4 + Math.random() * 6, dip: 1 }; }
      else if (s.slack > 3.2) { this.wallet.toast('Too slack: it shook the hook.'); this.s = { k: 'wait', t: 4 + Math.random() * 6, dip: 1 }; }
      else if (s.left <= 0) {
        const kg = Math.round(s.kg * 10) / 10;
        this.box.push({ i: FISH.indexOf(s.f), kg });
        store(CATCH, JSON.stringify(this.box));
        this.splash(4);
        this.wallet.toast(`${s.f.name} (${s.f.en}), ${kg} kg. Worth about ${rs(kg * s.f.price)}.`, 5);
        (this.fish.material as THREE.MeshStandardMaterial).color.setHex(s.f.color);
        this.fish.scale.setScalar(Math.min(1.5, 0.28 * Math.cbrt(kg) + 0.1));
        this.s = { k: 'show', f: s.f, t: 0 };
      }
    } else if (s.k === 'show') {
      s.t += dt;
      this.wallet.panel(`Caught: ${s.f.name}`, `Icebox ${this.kilos.toFixed(1)} of ${BOX} kg`);
      if (s.t > 2.6) { if (this.kilos >= BOX) this.stop('Your icebox is full. Time to sell.'); else this.s = { k: 'cast', t: 0 }; }
    }
    // draw: rod out of the hands, line from its tip to the float
    const up = this.pose ?? 0.62;
    this.rod.position.copy(hand);
    this.rod.rotation.set(-up, h, 0, 'YXZ');
    this.tip.set(0, 0, 2.5).applyEuler(this.rod.rotation).add(hand);
    const X = this.tip.x + (this.spot.x - this.tip.x) * reach, Z = this.tip.z + (this.spot.z - this.tip.z) * reach;
    this.float.position.set(X, this.water(X, Z) + 0.03 + 0.03 * Math.sin(this.time * 2.2) - sink + (this.s.k === 'cast' ? Math.sin(Math.PI * reach) * 2.4 : 0), Z);
    const P = this.line.geometry.attributes.position as THREE.BufferAttribute, sag = this.s.k === 'reel' ? 0.05 : 0.7;
    for (let i = 0; i < 14; i++) { const u = i / 13; P.setXYZ(i, this.tip.x + (X - this.tip.x) * u, this.tip.y + (this.float.position.y - this.tip.y) * u - sag * 4 * u * (1 - u) * 0.5, this.tip.z + (Z - this.tip.z) * u); }
    P.needsUpdate = true;
    this.fish.position.set(this.tip.x, this.tip.y - 0.12, this.tip.z);
    this.fish.rotation.set(0, h + Math.PI / 2 + Math.sin(this.time * 5) * 0.35, Math.sin(this.time * 7) * 0.1);
  }

  /** today's price at a counter: every shop is a little different, and changes with the date */
  private rate(p: Place, i: number) {
    let n = Math.floor(Date.now() / 864e5) * 31 + i * 17;
    for (const c of p.id) n = (n * 33 + c.charCodeAt(0)) >>> 0;
    return Math.round((FISH[i].price * p.pays * (0.92 + ((n % 1000) / 1000) * 0.16)) / 10) * 10;
  }

  counter(p: Place) {
    if (p.kind === 'office') { this.office(p); return; }
    if (!this.box.length) {
      this.menu.show(p.name, this.permit ? 'We buy fresh fish. You have none with you: catch some first.' : 'We buy fresh fish. You need a permit from the Department of Fisheries to catch any.', FISH.slice(0, 7).map((f, i) => ({ label: `${f.name} (${f.en})`, note: `${rs(this.rate(p, i))} a kg` })), p);
      return;
    }
    const kinds = [...new Set(this.box.map((q) => q.i))].sort((a, b) => a - b), worth = (i: number) => this.box.reduce((a, q) => a + (q.i === i ? q.kg * this.rate(p, i) : 0), 0);
    const all = kinds.reduce((a, i) => a + worth(i), 0);
    this.menu.show(p.name, 'What would you like to sell?', [
      { label: 'Sell everything', note: rs(all), go: () => this.sell(p, kinds, all) },
      ...kinds.slice(0, 8).map((i) => ({ label: `${FISH[i].name}, ${this.box.reduce((a, q) => a + (q.i === i ? q.kg : 0), 0).toFixed(1)} kg`, note: `${rs(this.rate(p, i))} a kg · ${rs(worth(i))}`, go: () => this.sell(p, [i], worth(i)) })),
    ], p);
  }
  private sell(p: Place, kinds: number[], total: number) {
    this.box = this.box.filter((q) => !kinds.includes(q.i));
    store(CATCH, JSON.stringify(this.box));
    const back = Math.min(this.owed, total);
    this.owed -= back; store(OWED, String(this.owed));
    this.wallet.earn(Math.round(total - back));
    this.wallet.toast(`Sold to ${p.name} for ${rs(total)}${back ? `, less ${rs(back)} for your permit` : ''}.`, 5);
    if (this.box.length) this.counter(p);
  }
  private office(p: Place) {
    if (this.permit) { this.menu.show(p.name, this.owed ? `Your permit is valid. ${rs(this.owed)} comes off your next sale.` : 'Your fishing permit is valid. Good luck out there.', [], p); return; }
    const give = (owed: number) => {
      this.permit = true; store(PERMIT, 'yes');
      this.owed = owed; store(OWED, String(owed));
      this.wallet.toast('Permit granted, with a rod and an icebox. Stand at the water’s edge, or stop a boat out at sea, and press B.', 8);
    };
    const paid = this.wallet.money >= FEE;
    this.menu.show(p.name, 'New Secretariat, Maligawatta, Colombo 10. Apply for a fishing permit here.', [
      paid ? { label: 'Pay for a permit', note: rs(FEE), go: () => { if (this.wallet.spend(FEE)) give(0); } } : { label: 'Get a permit, pay from your first catch', note: rs(FEE), go: () => give(FEE) },
    ], p);
  }
}
