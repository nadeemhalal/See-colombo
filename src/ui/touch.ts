import type { Input } from '../player/input';
import { PHONE } from './device';

// Playing with fingers: a thumb stick on the left half, dragging anywhere else to look round, and buttons
// that change with what you are doing. They press the same keys as the keyboard does, so the game itself
// needs no second set of controls.

export type TouchMode = 'foot' | 'drive' | 'heli' | 'plane' | 'jet' | 'train' | 'cab' | 'boat' | 'fish' | 'swim';
export interface TouchState { mode: TouchMode; prompt: string; canLeave: boolean; taxi: boolean; /** the key the big button presses */ key?: string }

interface Button { code: string; label: string; big?: boolean; toggle?: boolean }
const BUTTONS: Record<TouchMode, Button[]> = {
  foot: [{ code: 'Space', label: 'Jump', big: true }, { code: 'ShiftLeft', label: 'Run', toggle: true }, { code: 'KeyF', label: 'Punch' }],
  drive: [{ code: 'Space', label: 'Brake', big: true }, { code: 'KeyQ', label: 'Horn' }],
  heli: [{ code: 'Space', label: 'Up', big: true }, { code: 'KeyC', label: 'Down', big: true }],
  plane: [{ code: 'Space', label: 'Up', big: true }, { code: 'KeyC', label: 'Down', big: true }],
  jet: [{ code: 'Space', label: 'Up', big: true }, { code: 'KeyC', label: 'Down', big: true }, { code: 'ShiftLeft', label: 'Boost', toggle: true }],
  train: [],
  cab: [{ code: 'Space', label: 'Brake', big: true }, { code: 'KeyQ', label: 'Horn' }],
  boat: [{ code: 'Space', label: 'Stop', big: true }, { code: 'KeyQ', label: 'Horn' }, { code: 'KeyB', label: 'Fish' }],
  fish: [{ code: 'Space', label: 'Reel', big: true }, { code: 'KeyB', label: 'Pack up' }],
  swim: [{ code: 'ShiftLeft', label: 'Fast', toggle: true }],
};
/** keep getting a finger's movements after it slides off; it may already be gone */
const capture = (el: HTMLElement, id: number) => { try { el.setPointerCapture(id); } catch { /* lifted */ } };
const REACH = 52; // px from the middle of the stick to its edge

export class TouchControls {
  /** fingers are in use (a laptop with a touch screen switches over when it is touched, and back on a key press) */
  active = false;
  onPause = () => {};
  private root = document.createElement('div');
  private stick = document.createElement('div');
  private knob = document.createElement('i');
  private pad = document.createElement('div');
  private act = document.createElement('button');
  private menu = document.createElement('div');
  private stickId = -1;
  private ox = 0;
  private oy = 0;
  private looks = new Map<number, { x: number; y: number }>();
  private pinch = 0;
  private mode: TouchMode | '' = '';
  private actKey = 'Enter';

  constructor(private input: Input) {
    const { root, stick, pad, act, menu } = this;
    root.id = 'touch';
    stick.className = 'stick'; stick.append(this.knob);
    pad.className = 'pad';
    act.className = 'act'; act.type = 'button';
    const more = document.createElement('button');
    more.type = 'button'; more.className = 'more'; more.setAttribute('aria-label', 'Menu'); more.textContent = '☰';
    menu.className = 'menu';
    root.append(stick, pad, act, more, menu);
    document.body.append(root);

    const item = (label: string, go: () => void) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = label;
      b.addEventListener('click', () => { menu.classList.remove('open'); go(); });
      menu.append(b);
      return b;
    };
    const key = (code: string) => () => input.tap(code);
    item('Map', key('KeyM')); item('Pause', () => this.onPause()); item('Back to Galle Face', key('KeyR'));
    item('An hour later', key('BracketRight')); item('Change outfit', key('KeyO')); item('Sound on / off', key('KeyN')); item('Graphics: High / Low', key('KeyG'));
    item('Jobs', key('KeyK')); item('Skip taxi fare / bus route', key('KeyJ')); item('Taxi jobs on / off', () => { input.hold('KeyJ', true); setTimeout(() => input.hold('KeyJ', false), 900); });
    more.addEventListener('click', () => menu.classList.toggle('open'));
    act.addEventListener('click', () => input.tap(this.actKey));
    document.getElementById('menu')!.addEventListener('click', (e) => {
      const n = (e.target as HTMLElement).closest<HTMLElement>('[data-pick]')?.dataset.pick;
      if (n) input.tap(`Digit${n}`);
    });

    // the lift's floor list and the small map can be tapped
    document.getElementById('lift')!.addEventListener('click', (e) => {
      const n = (e.target as HTMLElement).closest<HTMLElement>('[data-floor]')?.dataset.floor;
      if (n) input.tap(`Digit${n}`);
    });
    document.getElementById('minimap')!.addEventListener('click', key('KeyM'));

    root.addEventListener('pointerdown', (e) => {
      if (e.target !== root) return;
      e.preventDefault();
      menu.classList.remove('open');
      capture(root, e.pointerId);
      if (this.stickId < 0 && e.clientX < innerWidth * 0.45 && e.clientY > innerHeight * 0.3) {
        // the stick comes to the thumb
        this.stickId = e.pointerId;
        this.ox = Math.max(REACH + 8, e.clientX); this.oy = Math.min(innerHeight - REACH - 8, e.clientY);
        stick.style.left = `${this.ox}px`; stick.style.top = `${this.oy}px`; stick.style.bottom = 'auto';
        stick.classList.add('on');
        this.moveStick(e.clientX, e.clientY);
      } else { this.looks.set(e.pointerId, { x: e.clientX, y: e.clientY }); this.pinch = 0; }
    });
    root.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.stickId) { this.moveStick(e.clientX, e.clientY); return; }
      const p = this.looks.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (this.looks.size === 1) { input.mouseDX += dx * 2.4; input.mouseDY += dy * 2; return; }
      // two fingers: camera distance
      const [a, b] = [...this.looks.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
      if (this.pinch) input.wheel += (this.pinch - d) / 40;
      this.pinch = d;
    });
    const up = (e: PointerEvent) => {
      if (e.pointerId === this.stickId) this.letGo();
      this.looks.delete(e.pointerId);
      this.pinch = 0;
    };
    root.addEventListener('pointerup', up);
    root.addEventListener('pointercancel', up);
    root.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') this.use(true); }, true);
    window.addEventListener('keydown', (e) => { if (!PHONE && e.isTrusted) this.use(false); }, true);
    window.addEventListener('blur', () => this.release());
    if (PHONE) this.use(true);
  }

  private use(on: boolean) {
    if (on === this.active) return;
    this.active = this.input.touch = on;
    document.body.classList.toggle('touch', on);
    if (!on) this.release();
  }
  private moveStick(x: number, y: number) {
    let dx = (x - this.ox) / REACH, dy = (y - this.oy) / REACH;
    const l = Math.hypot(dx, dy);
    if (l > 1) { dx /= l; dy /= l; }
    this.knob.style.transform = `translate(${dx * REACH}px, ${dy * REACH}px)`;
    this.input.stick.r = Math.abs(dx) < 0.14 ? 0 : dx;
    // on wheels and wings a thumb pushed sideways should not touch the brakes
    const walk = this.mode === 'foot' || this.mode === 'swim' || this.mode === 'fish', dead = walk ? 0.14 : 0.34;
    this.input.stick.f = Math.abs(dy) < dead ? 0 : walk ? -dy : -Math.sign(dy);
  }
  private letGo() {
    this.stickId = -1;
    this.input.stick.f = this.input.stick.r = 0;
    this.knob.style.transform = '';
    this.stick.classList.remove('on');
    this.stick.style.left = this.stick.style.top = this.stick.style.bottom = '';
  }
  /** let go of everything */
  release() {
    this.letGo();
    this.looks.clear();
    for (const l of Object.values(BUTTONS)) for (const b of l) this.input.hold(b.code, false);
    this.pad.querySelectorAll('.held').forEach((b) => b.classList.remove('held'));
  }

  update(s: TouchState, playing: boolean) {
    if (!this.active) return;
    if (this.root.classList.contains('show') !== playing) {
      this.root.classList.toggle('show', playing);
      if (!playing) { this.release(); this.menu.classList.remove('open'); }
    }
    if (s.mode !== this.mode) {
      this.release();
      this.mode = s.mode;
      this.pad.replaceChildren(...BUTTONS[s.mode].map((b) => {
        const el = document.createElement('button');
        el.type = 'button'; el.textContent = b.label;
        if (b.big) el.className = 'big';
        el.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          capture(el, e.pointerId);
          const on = b.toggle ? !el.classList.contains('held') : true;
          el.classList.toggle('held', on);
          this.input.hold(b.code, on);
        });
        const off = () => { if (!b.toggle) { el.classList.remove('held'); this.input.hold(b.code, false); } };
        el.addEventListener('pointerup', off); el.addEventListener('pointercancel', off);
        return el;
      }));
    }
    this.actKey = s.key ?? 'Enter';
    const text = s.prompt || (s.canLeave ? 'Get out' : '');
    if (this.act.textContent !== text) this.act.textContent = text;
    this.act.classList.toggle('show', !!text);
    this.root.classList.toggle('taxi', s.taxi);
  }
}
