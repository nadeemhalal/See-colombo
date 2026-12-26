// Voices: short Sinhala lines and cries of pain, spoken by a small formant synthesiser (a buzzing voice
// source shaped by the resonances of a mouth), so there are no recordings to load. Each line is written as sounds
// with lengths in milliseconds. Recordings can replace them later: everything goes through `clip`.

export type Said = 'hurt' | 'dodge' | 'bumped' | 'greet' | 'pity' | 'robbed' | 'ride' | 'bumpy' | 'thanks' | 'ow' | 'agony';
interface Line { si?: string; en?: string; say: string; /** pitch along the line, as shares of the speaker's own */ tune: number[]; /** 0 calm .. 1 shouting */ force: number; breath?: number }

const LINES = {
  ayyo: { si: 'අයියෝ!', en: 'Oh no!', say: 'a130 y150 o460', tune: [1.05, 1.5, 1.35, 0.85], force: 0.8 },
  amme: { si: 'අම්මේ!', en: 'Mother!', say: 'a130 m170 e430', tune: [1.1, 1.3, 1.5, 0.9], force: 0.85 },
  ane: { si: 'අනේ!', en: 'Poor thing!', say: 'a140 n90 e420', tune: [1.0, 1.25, 1.3, 0.85], force: 0.3 },
  penne: { si: 'පේන්නේ නැද්ද?', en: "Can't you see?", say: 'p70 e190 n150 e170 n80 E120 d140 @170', tune: [1.15, 1.3, 1.1, 1.35, 1.6, 1.15], force: 0.8 },
  oi: { si: 'ඕයි!', en: 'Hey!', say: 'o250 y60 i180', tune: [1.2, 1.55, 1.1], force: 0.95 },
  pissu: { si: 'පිස්සුද?', en: 'Are you mad?', say: 'p70 i90 s170 u110 d70 @190', tune: [1.1, 1.25, 1.55, 1.2], force: 0.8 },
  balagena: { si: 'බලාගෙන යන්න!', en: 'Watch where you go!', say: 'b60 @80 l60 a170 g60 e90 n60 @80 y70 a100 n140 @170', tune: [1.0, 1.35, 1.2, 1.3, 1.45, 0.95], force: 0.65 },
  paressam: { si: 'පරෙස්සමෙන්!', en: 'Careful!', say: 'p70 @70 r35 e100 s160 @80 m70 e130 n140', tune: [1.1, 1.3, 1.35, 1.0], force: 0.5 },
  kohomada: { si: 'කොහොමද?', en: 'How are you?', say: 'k70 o100 h60 o100 m70 @80 d60 @170', tune: [1.0, 1.1, 1.0, 1.25], force: 0.1 },
  ayubowan: { si: 'ආයුබෝවන්!', en: 'Greetings!', say: 'a220 y60 u90 b60 o200 v60 @110 n150', tune: [1.0, 1.15, 1.2, 1.05, 0.85], force: 0.15 },
  machan: { si: 'අඩෝ මචං!', en: 'Hey, buddy!', say: 'a90 d50 o230 m80 @80 c100 a110 N170', tune: [1.0, 1.35, 1.15, 1.25, 0.95], force: 0.35 },
  mage: { si: 'ඒයි! මගේ වාහනේ!', en: 'Hey! My vehicle!', say: 'e210 y50 i130 _110 m70 @80 g60 e170 v60 a190 h50 @80 n70 e240', tune: [1.4, 1.5, 1.2, 1.35, 1.55, 1.1], force: 1 },
  yamu: { si: 'යමු!', en: "Let's go!", say: 'y70 @110 m90 u190', tune: [1.0, 1.25, 0.95], force: 0.15 },
  hemin: { si: 'හෙමින් යන්න!', en: 'Go slowly!', say: 'h60 e100 m80 i90 n90 y60 a100 n140 @190', tune: [1.15, 1.35, 1.2, 1.4, 1.0], force: 0.6 },
  sthuthi: { si: 'ස්තූතියි!', en: 'Thank you!', say: 's130 t60 u190 t60 i80 y50 i190', tune: [1.0, 1.15, 1.2, 0.9], force: 0.1 },
  // not words
  uh: { say: 'h30 @150', tune: [1.15, 0.8], force: 0.6, breath: 0.5 },
  oof: { say: 'u60 @110 h90', tune: [1.2, 0.75], force: 0.7, breath: 0.6 },
  aah: { say: 'h30 a420 h90', tune: [1.25, 1.55, 1.3, 0.8], force: 0.95, breath: 0.3 },
  groan: { say: 'm120 @380 h120', tune: [0.95, 1.05, 0.9, 0.7], force: 0.35, breath: 0.5 },
} satisfies Record<string, Line>;
export type LineId = keyof typeof LINES;

const SAYS: Record<Said, LineId[]> = {
  hurt: ['ayyo', 'ayyo', 'amme', 'aah'], dodge: ['penne', 'penne', 'oi', 'pissu', 'balagena', 'ayyo'], bumped: ['penne', 'balagena', 'oi', 'penne'],
  greet: ['kohomada', 'ayubowan', 'machan'], pity: ['ane', 'ayyo', 'paressam'], robbed: ['mage'], ride: ['yamu'], bumpy: ['hemin', 'ayyo', 'paressam'], thanks: ['sthuthi'],
  ow: ['uh', 'oof', 'uh'], agony: ['ayyo', 'amme', 'aah'],
};

/** formants (Hz), loudness of the voice, hiss and where it sits */
interface Sound { f: [number, number, number]; v: number; hiss?: number; at?: number; stop?: boolean; breath?: number }
const SOUNDS: Record<string, Sound> = {
  a: { f: [740, 1240, 2550], v: 1 }, '@': { f: [560, 1320, 2500], v: 0.85 }, E: { f: [690, 1760, 2480], v: 1 }, e: { f: [430, 2050, 2680], v: 0.95 },
  i: { f: [300, 2280, 3000], v: 0.85 }, o: { f: [470, 860, 2480], v: 1 }, u: { f: [330, 880, 2300], v: 0.85 },
  y: { f: [285, 2180, 2950], v: 0.65 }, v: { f: [320, 900, 2200], v: 0.55 }, l: { f: [350, 1250, 2700], v: 0.6 }, r: { f: [420, 1400, 1950], v: 0.3 },
  m: { f: [270, 950, 2200], v: 0.42 }, n: { f: [270, 1500, 2500], v: 0.42 }, N: { f: [280, 1150, 2350], v: 0.42 },
  b: { f: [260, 850, 2200], v: 0.14, stop: true, hiss: 0.25, at: 900 }, d: { f: [270, 1650, 2600], v: 0.14, stop: true, hiss: 0.35, at: 3400 }, g: { f: [270, 1900, 2300], v: 0.14, stop: true, hiss: 0.35, at: 1900 },
  p: { f: [300, 850, 2200], v: 0, stop: true, hiss: 0.4, at: 900 }, t: { f: [300, 1650, 2600], v: 0, stop: true, hiss: 0.5, at: 3600 }, k: { f: [300, 1700, 2300], v: 0, stop: true, hiss: 0.55, at: 1700 },
  s: { f: [320, 1650, 2600], v: 0, hiss: 0.2, at: 5600 }, c: { f: [300, 1900, 2600], v: 0, hiss: 0.24, at: 3300 },
  h: { f: [0, 0, 0], v: 0.12, breath: 0.8 }, _: { f: [500, 1400, 2500], v: 0 },
};

const RATE = 24000;
/** pitch (Hz) and size of the mouth (1 = a man) */
export interface Speaker { pitch: number; tract: number }

/** speak a line into samples */
export function speak(line: Line, who: Speaker): Float32Array<ArrayBuffer> {
  const segs = line.say.split(' ').map((q) => ({ s: SOUNDS[q[0]], n: Math.round((+q.slice(1) / 1000) * RATE), f: SOUNDS[q[0]].f }));
  // an h takes the shape of the vowel beside it
  segs.forEach((g, i) => { if (!g.f[0]) g.f = (segs[i + 1] ?? segs[i - 1]).f; });
  const N = segs.reduce((a, g) => a + g.n, 0) + Math.round(RATE * 0.06), out = new Float32Array(N);
  const shout = line.force, pitch = who.pitch * (1 + shout * 0.35), oq = 0.62 - shout * 0.16, breath = 0.03 + (line.breath ?? 0) * 0.35;
  // one resonance: coefficients and memory
  const res = Array.from({ length: 6 }, () => ({ a: 1, b: 0, c: 0, y1: 0, y2: 0 }));
  const tune = (r: { a: number; b: number; c: number }, f: number, bw: number) => {
    const R = Math.exp((-Math.PI * bw) / RATE);
    r.c = -R * R; r.b = 2 * R * Math.cos((2 * Math.PI * Math.min(f, RATE * 0.46)) / RATE); r.a = 1 - r.b - r.c;
  };
  const step = (r: (typeof res)[0], x: number) => { const y = r.a * x + r.b * r.y1 + r.c * r.y2; r.y2 = r.y1; r.y1 = y; return y; };
  let i = 0, start = 0, phase = 0, prev = 0, voice = 0, air = 0, hiss = 0, wob = 0, dull = 0;
  for (let n = 0; n < N; n++) {
    while (i < segs.length - 1 && n >= start + segs[i].n) { start += segs[i].n; i++; }
    const g = segs[i], u = Math.min(1, (n - start) / g.n), done = n > start + g.n;
    if (n % 48 === 0) {
      // glide between neighbouring sounds around each join
      const w = (h: { n: number }) => Math.min(RATE * 0.045, h.n * 0.5), at = n - start;
      const q = segs[i - 1], nx = segs[i + 1];
      const mix = (k: number) => {
        let v = g.f[k];
        if (q) { const W = (w(q) + w(g)) / 2; if (at < W) v = q.f[k] + (g.f[k] - q.f[k]) * (0.5 + 0.5 * (at / W)); }
        if (nx) { const W = (w(nx) + w(g)) / 2, left = g.n - at; if (left < W) v = nx.f[k] + (v - nx.f[k]) * (0.5 + 0.5 * (left / W)); }
        return v;
      };
      const T = who.tract;
      tune(res[0], mix(0) * T * (1 + shout * 0.1), 75 + shout * 30); tune(res[1], mix(1) * T, 95); tune(res[2], mix(2) * T, 130);
      tune(res[3], 3500 * T, 220); tune(res[4], 4500 * T, 300);
      tune(res[5], g.s.at ?? 4000, (g.s.at ?? 4000) * 0.35);
      wob = wob * 0.8 + (Math.random() - 0.5) * 0.02;
    }
    const last = i === segs.length - 1, tail = last ? Math.max(0, 1 - Math.max(0, u - 0.55) / 0.45) : 1;
    const burst = g.s.stop && g.n * (1 - u) < RATE * 0.014;
    const k = 1 / (RATE * 0.007);
    voice += ((done ? 0 : g.s.v * tail) - voice) * k;
    air += ((done ? 0 : (g.s.breath ?? breath * g.s.v) * tail) - air) * k;
    hiss += ((done || (g.s.stop && !burst) ? 0 : (g.s.hiss ?? 0)) - hiss) * k * 2;
    // pitch along the tune
    const m = (n / N) * (line.tune.length - 1), j = Math.min(line.tune.length - 2, Math.floor(m)), e = m - j, sm = e * e * (3 - 2 * e);
    phase += (pitch * (line.tune[j] + (line.tune[j + 1] - line.tune[j]) * sm) * (1 + wob + 0.012 * Math.sin((n / RATE) * 34))) / RATE;
    if (phase >= 1) phase -= 1;
    // the folds open, then snap shut
    const o = phase / oq, flow = o < 0.68 ? 0.5 - 0.5 * Math.cos((Math.PI * o) / 0.68) : o < 1 ? Math.cos(((o - 0.68) / 0.32) * (Math.PI / 2)) : 0;
    const buzz = (flow - prev) * (9 + shout * 5), noise = Math.random() * 2 - 1;
    prev = flow;
    let x = buzz * voice + noise * air * (0.12 + 0.2 * flow);
    for (let r = 0; r < 5; r++) x = step(res[r], x);
    // brighter, so that the consonants carry over the traffic
    const y = x - dull * 0.55;
    dull = x;
    out[n] = y * 1.6 + step(res[5], noise * hiss) * 0.9;
  }
  let peak = 1e-6;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  for (let n = 0; n < N; n++) out[n] = Math.tanh((out[n] / peak) * (1.3 + shout * 1.2)) * Math.min(1, n / 60, (N - n) / 200);
  return out;
}

/** where a voice comes from, relative to the listener */
export interface Place { dist: number; pan: number }

export class Voices {
  /** a line somebody near the player says, to show on screen */
  onCaption = (_si: string, _en: string) => {};
  private clips = new Map<string, AudioBuffer>();
  private next = 0;
  private mine = 0;
  private last: LineId | null = null;
  constructor(private out: () => { ctx: AudioContext; to: AudioNode } | null) {}

  private clip(ctx: AudioContext, id: LineId, who: Speaker, key: string) {
    let b = this.clips.get(key);
    if (!b) {
      const s = speak(LINES[id], who);
      b = ctx.createBuffer(1, s.length, RATE);
      b.copyToChannel(s, 0);
      this.clips.set(key, b);
    }
    return b;
  }
  private pick(what: Said): LineId {
    const all = SAYS[what], rest = all.filter((l) => l !== this.last);
    return (this.last = (rest.length ? rest : all)[Math.floor(Math.random() * (rest.length || all.length))]);
  }
  private play(id: LineId, who: Speaker, key: string, volume: number, pan: number, caption: boolean) {
    const o = this.out(), l: Line = LINES[id];
    if (caption && l.si) this.onCaption(l.si, l.en!);
    if (!o) return 0.8;
    const b = this.clip(o.ctx, id, who, key), s = o.ctx.createBufferSource(), g = o.ctx.createGain(), p = o.ctx.createStereoPanner();
    s.buffer = b; s.playbackRate.value = 0.96 + Math.random() * 0.08; g.gain.value = volume; p.pan.value = pan;
    s.connect(g).connect(p).connect(o.to); s.start();
    return b.duration;
  }

  /** someone in the street; `n` tells people apart. False if somebody is already talking */
  person(what: Said, n: number, fem: boolean, kid: boolean, at: Place, t = performance.now() / 1000): boolean {
    if (at.dist > 28 || t < this.next) return false;
    const v = n % 3, who: Speaker = kid ? { pitch: 270 + v * 20, tract: 1.3 } : fem ? { pitch: 195 + v * 18, tract: 1.16 + v * 0.01 } : { pitch: 108 + v * 16, tract: 0.97 + v * 0.03 };
    let id = this.pick(what);
    if (kid && id === 'machan') id = 'kohomada';
    this.next = t + this.play(id, who, `${id}${kid ? 'k' : fem ? 'f' : 'm'}${v}`, 0.55 / (1 + at.dist * 0.16), at.pan, at.dist < 14) + (what === 'greet' ? 5 : 1.1);
    return true;
  }
  /** the player: hurt a little or a lot */
  me(hard: boolean, t = performance.now() / 1000) {
    if (t < this.mine) return;
    const id = this.pick(hard ? 'agony' : 'ow');
    this.mine = t + this.play(id, { pitch: 122, tract: 1 }, `${id}me`, hard ? 0.6 : 0.42, 0, false) + 0.35;
  }
}
