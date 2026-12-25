// Renders the loading-screen posters into public/loading.
//
//   npm run posters                 all five
//   npm run posters -- lotus metro  just these
//   npm run posters -- --ink        redo only the inked look, from the last renders
//
// Blender renders each scene as a background and a cut-out foreground (scripts/blender/posters.py).
// This script then gives them flat shades and ink outlines, and saves small WebPs.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';

const ALL = ['lotus', 'kiribath', 'metro', 'pettah', 'galleface'];
// full path: Blender would put a relative one at the root of the drive
const WORK = resolve('data/raw/posters'), OUT = 'public/loading', WIDTH = '1920';
const args = process.argv.slice(2);
const wanted = args.filter((a) => ALL.includes(a));
const scenes = wanted.length ? wanted : ALL;

function run(cmd: string, a: string[]) {
  return new Promise<void>((ok, bad) => {
    const p = spawn(cmd, a, { stdio: ['ignore', 'pipe', 'pipe'] });
    let log = '';
    p.stdout.on('data', (d) => (log += d));
    p.stderr.on('data', (d) => (log += d));
    p.on('error', bad);
    p.on('close', (c) => (c === 0 ? ok() : bad(new Error(`${a.join(' ')}\n${log.slice(-2000)}`))));
  });
}

function findBlender() {
  if (process.env.BLENDER) return process.env.BLENDER;
  const base = 'C:/Program Files/Blender Foundation';
  if (existsSync(base)) for (const d of readdirSync(base).sort().reverse()) if (existsSync(`${base}/${d}/blender.exe`)) return `${base}/${d}/blender.exe`;
  return 'blender';
}

const LEVELS = 7;
async function ink(name: string, part: 'bg' | 'fg') {
  const load = (f: string) => sharp(`${WORK}/${f}.png`).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const [{ data, info }, { data: line }] = await Promise.all([load(`${name}-${part}`), load(`${name}-${part}-lines`)]);
  const { width: w, height: h } = info;
  // edge strength from the flat "lines" render: a jump in colour or in coverage
  const edge = Buffer.alloc(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = (y * w + x) * 4;
    let d = 0;
    for (let c = 0; c < 4; c++) d = Math.max(d, Math.abs(line[i + 4 + c] - line[i - 4 + c]), Math.abs(line[i + w * 4 + c] - line[i - w * 4 + c]));
    edge[y * w + x] = Math.max(0, Math.min(255, (d - 34) * 7));
  }
  // bolder lines on the figures than on the scenery behind them
  const thick = await sharp(edge, { raw: { width: w, height: h, channels: 1 } }).blur(part === 'fg' ? 1.7 : 0.8).toColourspace('b-w').raw().toBuffer();
  for (let p = 0; p < w * h; p++) {
    const i = p * 4;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const l = Math.max(1, 0.3 * r + 0.59 * g + 0.11 * b);
    // step the brightness, keeping a soft edge between steps; the open sky stays smooth
    const sky = part === 'bg' && line[i + 3] < 128;
    const s = (l / 255) * LEVELS, f = s - Math.floor(s);
    const step = ((Math.floor(s) + Math.min(1, Math.max(0, (f - 0.4) / 0.2))) / LEVELS) * 255;
    const k = sky ? 1 : (0.3 * l + 0.7 * step) / l;
    const a = Math.min(1, (thick[p] / 255) * (part === 'fg' ? 2.6 : 1.5));
    const grain = 1 + (((Math.imul(p, 2654435761) >>> 24) / 255) - 0.5) * 0.03;
    const inkC = [22, 14, 30];
    [r, g, b].forEach((v, c) => {
      const sat = (l + (v - l) * 1.14) * k * grain;
      data[i + c] = Math.max(0, Math.min(255, sat * (1 - a) + inkC[c] * a));
    });
    data[i + 3] = part === 'bg' ? 255 : Math.max(data[i + 3], a * 255);
  }
  const file = `${OUT}/${name}-${part}.webp`;
  await sharp(data, { raw: { width: w, height: h, channels: 4 } }).webp({ quality: 74, alphaQuality: 80 }).toFile(file);
  console.log(file, Math.round(statSync(file).size / 1024), 'KB');
}

mkdirSync(WORK, { recursive: true });
mkdirSync(OUT, { recursive: true });
if (!args.includes('--ink')) {
  await run(process.execPath, ['--import', 'tsx', 'scripts/export-shapes.ts', WORK]);
  const blender = findBlender(), queue = [...scenes];
  const worker = async () => {
    for (let s = queue.shift(); s; s = queue.shift()) {
      await run(blender, ['-b', '--factory-startup', '--python-exit-code', '1', '-P', 'scripts/blender/posters.py', '--', s, WORK, WIDTH]);
      console.log('rendered', s);
    }
  };
  await Promise.all([worker(), worker()]);
}
for (const s of scenes) await Promise.all([ink(s, 'bg'), ink(s, 'fg')]);
