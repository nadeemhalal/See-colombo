// Rebuilds the modelled scenery in public/models from the Blender scripts in scripts/blender.
//
//   npm run scenery            everything
//   npm run scenery -- trees   just the trees (or: atlas, tuktuk, people, vehicles, or one vehicle: car, bus ...)
//
// Needs Blender 5 (https://www.blender.org). Set BLENDER to its path if it is not in the usual place.
// The game itself never needs Blender: the built files are committed.
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';

const run = promisify(execFile);
const OUT = 'public/models';

function findBlender(): string {
  if (process.env.BLENDER) return process.env.BLENDER;
  const root = 'C:/Program Files/Blender Foundation';
  if (existsSync(root)) {
    const dirs = readdirSync(root).filter((d) => existsSync(join(root, d, 'blender.exe'))).sort();
    if (dirs.length) return join(root, dirs[dirs.length - 1], 'blender.exe');
  }
  const mac = '/Applications/Blender.app/Contents/MacOS/Blender';
  return existsSync(mac) ? mac : 'blender';
}
const blender = findBlender();

async function script(file: string, ...args: string[]) {
  const { stdout } = await run(blender, ['-b', '--factory-startup', '--python-exit-code', '1', '-P', `scripts/blender/${file}`, '--', ...args], { maxBuffer: 1 << 26 });
  for (const l of stdout.split('\n')) if (l.startsWith('TRIS')) console.log(l.trim());
}

/** Spread leaf colour out into the transparent parts, so leaf edges don't pick up a dark fringe. */
async function atlas() {
  const dir = mkdtempSync(join(tmpdir(), 'scenery-'));
  try {
    const png = join(dir, 'atlas.png');
    await script('trees.py', 'atlas', png);
    const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const { width: w, height: h } = info;
    let known = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) known[i] = data[i * 4 + 3] > 200 ? 1 : 0;
    for (let pass = 0; pass < 40; pass++) {
      const next = known.slice();
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (known[i]) continue;
        let r = 0, g = 0, b = 0, n = 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const X = x + dx, Y = y + dy;
          if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
          const j = Y * w + X;
          if (known[j]) { r += data[j * 4]; g += data[j * 4 + 1]; b += data[j * 4 + 2]; n++; }
        }
        if (n) { data[i * 4] = r / n; data[i * 4 + 1] = g / n; data[i * 4 + 2] = b / n; next[i] = 1; }
      }
      known = next;
    }
    for (let i = 0; i < w * h; i++) if (!known[i]) { data[i * 4] = 75; data[i * 4 + 1] = 100; data[i * 4 + 2] = 45; }
    writeFileSync(join(OUT, 'foliage.webp'), await sharp(data, { raw: { width: w, height: h, channels: 4 } }).webp({ quality: 82, alphaQuality: 90, exact: true }).toBuffer());
    console.log('foliage.webp');
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const VEHICLES = ['car', 'hatch', 'suv', 'van', 'bus', 'metrobus', 'moto', 'bicycle', 'escooter'];
/** the detailed model the player drives and the light one for traffic */
const vehicle = async (v: string) => {
  await script('vehicles.py', v, 'full', join(OUT, `${v}.glb`));
  await script('vehicles.py', v, 'traffic', join(OUT, `${v}-traffic.glb`));
};
/** three at a time: each one keeps a processor core busy */
const vehicles = async () => {
  const left = [...VEHICLES];
  await Promise.all([0, 1, 2].map(async () => { while (left.length) await vehicle(left.shift()!); }));
};

const jobs: Record<string, () => Promise<unknown>> = {
  atlas,
  trees: () => script('trees.py', 'meshes', join(OUT, 'trees.glb')),
  tuktuk: () => Promise.all([script('tuktuk.py', 'full', join(OUT, 'tuktuk.glb')), script('tuktuk.py', 'traffic', join(OUT, 'tuktuk-traffic.glb'))]),
  people: () => script('people.py', join(OUT, 'player.glb'), join(OUT, 'people.bin')),
  vehicles,
};
const single = Object.fromEntries(VEHICLES.map((v) => [v, () => vehicle(v)]));
const want = process.argv.slice(2);
for (const w of want) if (!jobs[w] && !single[w]) throw new Error(`Unknown part "${w}". Choose from: ${[...Object.keys(jobs), ...VEHICLES].join(', ')}`);
await Promise.all((want.length ? want : Object.keys(jobs)).map((k) => (jobs[k] ?? single[k])()));
