interface Horn { wave: OscillatorType; level: number; bright: number; swell?: number; bell?: boolean; /** [seconds, pause after, notes in Hz...] */ play: number[][] }
/** what each vehicle's horn sounds like, after what you hear on Colombo's roads */
const HORNS: Record<string, Horn> = {
  tuktuk: { wave: 'square', level: 0.05, bright: 3600, play: [[0.09, 0.06, 760, 768], [0.16, 0, 760, 768]] }, // thin double beep
  moto: { wave: 'square', level: 0.045, bright: 4200, play: [[0.2, 0, 610]] },
  escooter: { wave: 'triangle', level: 0.12, bright: 6000, play: [[0.07, 0.05, 1480], [0.07, 0, 1480]] },
  bicycle: { wave: 'sine', level: 0.09, bright: 9000, bell: true, play: [[0.16, -0.05, 2350, 3920], [0.8, 0, 2350, 3920, 6210]] }, // tring-tring
  hatch: { wave: 'square', level: 0.05, bright: 2800, play: [[0.3, 0, 465, 560]] },
  car: { wave: 'square', level: 0.055, bright: 2400, play: [[0.36, 0, 405, 505]] },
  suv: { wave: 'square', level: 0.06, bright: 2000, play: [[0.42, 0, 335, 420]] },
  van: { wave: 'sawtooth', level: 0.07, bright: 2200, play: [[0.14, 0.07, 370, 440], [0.3, 0, 370, 440]] },
  // the private buses' air horn plays a little tune
  bus: { wave: 'sawtooth', level: 0.075, bright: 1900, swell: 0.03, play: [[0.15, 0.02, 311, 392], [0.15, 0.02, 392, 494], [0.15, 0.02, 311, 392], [0.42, 0, 466, 587]] },
  metrobus: { wave: 'sawtooth', level: 0.08, bright: 1300, swell: 0.06, play: [[0.75, 0, 185, 233, 277]] },
  boat: { wave: 'sawtooth', level: 0.07, bright: 1500, swell: 0.05, play: [[0.5, 0, 294, 370]] },
  yacht: { wave: 'sawtooth', level: 0.08, bright: 1100, swell: 0.09, play: [[1.1, 0, 196, 247]] },
  ship: { wave: 'sawtooth', level: 0.13, bright: 520, swell: 0.3, play: [[2.8, 0, 69, 87, 104]] },
};

/** Tiny synthesised sound: tuk-tuk engine, horns, bumps. No audio files needed. */
export class Sound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private engGain: GainNode | null = null;
  private engOsc: OscillatorNode | null = null;
  private engLfo: OscillatorNode | null = null;
  private engFilter: BiquadFilterNode | null = null;
  muted = false;

  /** must be called from a user gesture (click / key) */
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    try {
      const ctx = new AudioContext();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = 0.6;
      this.master.connect(ctx.destination);

      // two-stroke putter: sawtooth, amplitude-chopped by a square LFO, low-passed
      this.engOsc = ctx.createOscillator();
      this.engOsc.type = 'sawtooth';
      this.engOsc.frequency.value = 45;
      this.engFilter = ctx.createBiquadFilter();
      this.engFilter.type = 'lowpass';
      this.engFilter.frequency.value = 500;
      const chop = ctx.createGain();
      chop.gain.value = 0.5;
      this.engLfo = ctx.createOscillator();
      this.engLfo.type = 'square';
      this.engLfo.frequency.value = 14;
      const lfoAmt = ctx.createGain();
      lfoAmt.gain.value = 0.45;
      this.engLfo.connect(lfoAmt).connect(chop.gain);
      this.engGain = ctx.createGain();
      this.engGain.gain.value = 0;
      this.engOsc.connect(this.engFilter).connect(chop).connect(this.engGain).connect(this.master);
      this.engOsc.start();
      this.engLfo.start();
    } catch {
      this.ctx = null;
    }
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.6, this.ctx.currentTime, 0.05);
  }

  /** on: player is in a vehicle. speed in m/s, throttle 0..1 */
  engine(on: boolean, speed: number, throttle: number, tone = 1) {
    if (!this.ctx || !this.engGain || !this.engOsc || !this.engLfo || !this.engFilter) return;
    const t = this.ctx.currentTime;
    const rpm = 0.25 + Math.min(1, Math.abs(speed) / 16) * 0.6 + throttle * 0.15;
    this.engGain.gain.setTargetAtTime(on ? 0.07 + throttle * 0.05 : 0, t, 0.08);
    this.engOsc.frequency.setTargetAtTime((38 + rpm * 70) * tone, t, 0.05);
    this.engLfo.frequency.setTargetAtTime((10 + rpm * 30) * tone, t, 0.05);
    this.engFilter.frequency.setTargetAtTime(350 + rpm * 900, t, 0.05);
  }

  private air: { gain: GainNode; band: BiquadFilterNode; chop: GainNode; lfo: OscillatorNode; depth: GainNode } | null = null;
  /** rotor, propeller, jet, or water along a hull; power 0..1, null when neither flying nor afloat */
  aircraft(kind: 'heli' | 'plane' | 'jet' | 'sea' | null, power: number) {
    if (!this.ctx || !this.master || (!kind && !this.air)) return;
    const ctx = this.ctx, t = ctx.currentTime;
    if (!this.air) {
      const n = ctx.sampleRate * 2, buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource(), band = ctx.createBiquadFilter(), chop = ctx.createGain(), gain = ctx.createGain(), lfo = ctx.createOscillator(), depth = ctx.createGain();
      src.buffer = buf; src.loop = true; band.type = 'lowpass'; gain.gain.value = 0; lfo.type = 'triangle';
      src.connect(band).connect(chop).connect(gain).connect(this.master);
      lfo.connect(depth).connect(chop.gain);
      src.start(); lfo.start();
      this.air = { gain, band, chop, lfo, depth };
    }
    const a = this.air, set = (p: AudioParam, v: number) => p.setTargetAtTime(v, t, 0.12);
    if (!kind) { set(a.gain.gain, 0); return; }
    if (kind === 'sea') {
      set(a.gain.gain, 0.03 + power * 0.16); set(a.band.frequency, 350 + power * 1100); set(a.lfo.frequency, 0.35 + power * 0.5);
      set(a.chop.gain, 0.75); set(a.depth.gain, 0.25);
      return;
    }
    set(a.gain.gain, (kind === 'heli' ? 0.34 : kind === 'plane' ? 0.24 : 0.2) * Math.min(1, power * 1.3));
    set(a.band.frequency, kind === 'heli' ? 260 + power * 260 : kind === 'plane' ? 300 + power * 500 : 500 + power * 2600);
    set(a.lfo.frequency, kind === 'heli' ? 4 + power * 10 : kind === 'plane' ? 20 + power * 38 : 3);
    set(a.chop.gain, kind === 'jet' ? 0.9 : 0.55); set(a.depth.gain, kind === 'heli' ? 0.5 : kind === 'plane' ? 0.42 : 0.06);
  }

  /** a crash with fire */
  boom() {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx, t = ctx.currentTime, n = Math.floor(ctx.sampleRate * 1.8), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp((-3.2 * i) / n);
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = buf; f.type = 'lowpass'; f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(70, t + 1.6);
    g.gain.value = 0.7;
    s.connect(f).connect(g).connect(this.master); s.start(t);
  }

  /** the lift has arrived */
  ding() {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'sine'; o.frequency.value = 880;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.1, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 1);
  }

  /** each kind of vehicle has its own horn or bell; volume 0..1 */
  horn(kind = 'car', volume = 1, pitch = 1) {
    if (!this.ctx || !this.master || volume <= 0.01) return;
    const h = HORNS[kind] ?? HORNS.car, ctx = this.ctx, t0 = ctx.currentTime + 0.005;
    const out = ctx.createGain(), f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = h.bright; f.Q.value = 0.6;
    out.gain.value = h.level * volume;
    out.connect(f).connect(this.master);
    let t = t0;
    for (const [len, gap, ...notes] of h.play) {
      const g = ctx.createGain();
      if (h.bell) {
        // struck metal: rings and dies away
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(1, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      } else {
        const a = h.swell ?? 0.015;
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + a);
        g.gain.setValueAtTime(1, t + Math.max(a, len - 0.04)); g.gain.linearRampToValueAtTime(0, t + len + a * 0.5);
      }
      g.connect(out);
      notes.forEach((hz, k) => {
        const o = ctx.createOscillator();
        o.type = h.wave;
        // air horns climb to their note as the pressure builds
        o.frequency.setValueAtTime(hz * pitch * (h.swell ? 0.94 : 1), t);
        if (h.swell) o.frequency.linearRampToValueAtTime(hz * pitch, t + h.swell * 1.5);
        o.detune.value = k * 4 - 3;
        o.connect(g); o.start(t); o.stop(t + len + 0.1);
      });
      t += len + gap;
    }
  }

  /** long, low two-tone train horn; volume 0..1 */
  trainHorn(volume = 1, long = false) {
    if (!this.ctx || !this.master || volume <= 0.01) return;
    const t = this.ctx.currentTime;
    const dur = long ? 1.6 : 0.8;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.05 * volume, t + 0.08);
    g.gain.setValueAtTime(0.05 * volume, t + dur);
    g.gain.linearRampToValueAtTime(0, t + dur + 0.25);
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 1400;
    g.connect(f).connect(this.master);
    for (const hz of [233, 277, 349]) {
      const o = this.ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = hz;
      o.connect(g);
      o.start(t);
      o.stop(t + dur + 0.3);
    }
  }

  /** two bright notes when a fare is paid */
  splash(strength = 1) {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx, t = ctx.currentTime, len = 0.5 + Math.min(0.7, strength * 0.05), n = Math.floor(ctx.sampleRate * len), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp((-5 * i) / n);
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = buf; f.type = 'bandpass'; f.Q.value = 0.5; f.frequency.setValueAtTime(1900, t); f.frequency.exponentialRampToValueAtTime(420, t + len);
    g.gain.value = Math.min(0.4, 0.07 + strength * 0.03);
    s.connect(f).connect(g).connect(this.master); s.start(t);
  }
  cash() {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    [988, 1319].forEach((f, i) => {
      const o = this.ctx!.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0.0001, t + i * 0.11);
      g.gain.exponentialRampToValueAtTime(0.12, t + i * 0.11 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.11 + 0.35);
      o.connect(g).connect(this.master!);
      o.start(t + i * 0.11);
      o.stop(t + i * 0.11 + 0.4);
    });
  }

  bump(strength: number) {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(90, t);
    o.frequency.exponentialRampToValueAtTime(35, t + 0.18);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(Math.min(0.25, 0.04 * strength), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.22);
  }
}
