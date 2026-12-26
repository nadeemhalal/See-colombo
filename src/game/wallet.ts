import * as THREE from 'three';

const $ = (id: string) => document.getElementById(id)!;
const MONEY_KEY = 'seeColombo.rupees';

export const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
export const store = (key: string, v: string) => { try { localStorage.setItem(key, v); } catch { /* storage blocked */ } };
export const rs = (n: number) => `Rs ${Math.round(n).toLocaleString()}`;
export const km = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);

/** The player's money, and the job panel and messages that every job shares. */
export class Wallet {
  money = Number(read(MONEY_KEY) ?? 0) || 0;
  private toastT = 0;
  private claimed = false;

  /** some job has the panel this frame */
  get busy() { return this.claimed; }

  constructor(private onPaid: () => void = () => {}) { this.show(); }

  earn(n: number) { this.set(this.money + n); this.onPaid(); }
  /** false when there isn't enough */
  spend(n: number) { if (this.money < n) return false; this.set(this.money - n); return true; }
  private set(n: number) { this.money = Math.max(0, Math.round(n)); store(MONEY_KEY, String(this.money)); this.show(true); }

  toast(msg: string, secs = 4.5) {
    $('job-toast').textContent = msg;
    $('job-toast').classList.add('show');
    this.toastT = secs;
  }
  /** what to do next; call every frame for as long as it should be up. bar: a gauge from 0 to 1 */
  panel(title: string, info: string, bar?: number) {
    this.claimed = true;
    if ($('job-title').textContent !== title) $('job-title').textContent = title;
    if ($('job-info').textContent !== info) $('job-info').textContent = info;
    const g = $('job-bar');
    g.classList.toggle('show', bar !== undefined);
    if (bar !== undefined) {
      const i = g.firstElementChild as HTMLElement;
      i.style.transform = `scaleX(${Math.min(1, Math.max(0, bar))})`;
      i.style.background = bar > 0.8 ? '#e5533d' : bar > 0.55 ? '#f2b33d' : '#3fbf8a';
    }
  }
  /** once a frame, after the jobs */
  update(dt: number) {
    if (this.toastT > 0 && (this.toastT -= dt) <= 0) $('job-toast').classList.remove('show');
    $('job').classList.toggle('show', this.claimed);
    this.claimed = false;
  }
  private show(flash = false) {
    const el = $('money');
    el.textContent = rs(this.money);
    if (flash) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
  }
}

export interface Option { label: string; note?: string; go?: () => void }

/** A numbered list to choose from with the number keys or a tap: shop counters, routes, jobs. */
export class Menu {
  open = false;
  private options: Option[] = [];
  private at: { x: number; z: number } | null = null;

  /** at: closes when the player walks away from here */
  show(title: string, text: string, options: Option[], at: { x: number; z: number } | null = null) {
    this.open = true; this.options = options; this.at = at;
    const el = $('menu');
    el.replaceChildren();
    const add = (tag: string, cls: string, t: string, to: HTMLElement = el) => { const e = document.createElement(tag); e.className = cls; e.textContent = t; to.append(e); return e; };
    add('h3', '', title);
    if (text) add('p', '', text);
    options.forEach((o, i) => {
      const row = add('span', o.go ? '' : 'off', '');
      if (o.go) row.dataset.pick = String(i + 1);
      add('b', '', o.go ? String(i + 1) : '', row); add('em', '', o.label, row);
      if (o.note) add('small', '', o.note, row);
    });
    const shut = add('span', 'close', '');
    shut.dataset.pick = '0';
    add('b', '', '0', shut); add('em', '', 'Close', shut);
    el.classList.add('show');
  }
  close() { this.open = false; $('menu').classList.remove('show'); }
  /** pressed: was this key pressed in this frame? */
  update(pressed: (code: string) => boolean, x: number, z: number) {
    if (!this.open) return;
    if (this.at && Math.hypot(this.at.x - x, this.at.z - z) > 6) { this.close(); return; }
    if (pressed('Digit0') || pressed('Numpad0')) { this.close(); return; }
    for (let i = 0; i < this.options.length; i++) {
      const go = this.options[i].go;
      if (go && (pressed(`Digit${i + 1}`) || pressed(`Numpad${i + 1}`))) { this.close(); go(); return; }
    }
  }
}

/** A tall see-through column of light over the place to go. */
export class Beacon {
  mesh: THREE.Mesh;
  x = 0; z = 0;
  constructor(color: number, private r = 5) {
    this.mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 400, 24, 1, true).translate(0, 200, 0),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false, toneMapped: false, fog: false }),
    );
    this.mesh.visible = false;
  }
  put(x: number, z: number) { this.x = x; this.z = z; this.mesh.position.set(x, 0, z); this.mesh.visible = true; }
  hide() { this.mesh.visible = false; }
  /** widen it with distance, so that it stays a few pixels wide from across the city */
  update(px: number, pz: number) { const k = this.r * Math.max(1, Math.hypot(this.x - px, this.z - pz) / 220); this.mesh.scale.set(k, 1, k); }
}
