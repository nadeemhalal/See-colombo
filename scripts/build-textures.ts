// Prepares the photo textures for roads, ground, walls and roofs in public/textures.
//
//   npm run textures
//
// Sources are CC0 textures from Poly Haven (https://polyhaven.com), kept in data/raw/textures (ignored
// by git) and downloaded there if missing. Each colour image is evened out so its average is the same
// mid grey: the game multiplies it into the colour a surface already has, so paint and lawns keep theirs.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';

const RAW = 'data/raw/textures', OUT = 'public/textures';
const SURFACES: Record<string, string> = {
  asphalt: 'asphalt_04', pavement: 'concrete_pavement_02', grass: 'leafy_grass', sand: 'coast_sand_01',
  plaster: 'white_plaster_02', tiles: 'clay_roof_tiles_02',
};
/** linear average of every colour image; must match MID in src/world/surfaceTextures.ts */
const MID = 0.36;
const toLin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toSrgb = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

async function source(asset: string, map: string) {
  const file = `${RAW}/${asset}_${map}.jpg`;
  if (!existsSync(file)) {
    const res = await fetch(`https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/${asset}/${asset}_${map}_1k.jpg`);
    if (!res.ok) throw new Error(`${asset} ${map}: HTTP ${res.status}`);
    writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  }
  return readFileSync(file);
}

mkdirSync(RAW, { recursive: true });
mkdirSync(OUT, { recursive: true });
await Promise.all(Object.entries(SURFACES).map(async ([name, asset]) => {
  const { data, info } = await sharp(await source(asset, 'diff')).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const mean = [0, 0, 0];
  for (let i = 0; i < data.length; i++) mean[i % 3] += toLin(data[i] / 255);
  const k = mean.map((m) => MID / (m / (data.length / 3)));
  for (let i = 0; i < data.length; i++) data[i] = Math.round(255 * toSrgb(Math.min(1, toLin(data[i] / 255) * k[i % 3])));
  const colour = await sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } }).webp({ quality: 72 }).toBuffer();
  const bumps = await sharp(await source(asset, 'nor_gl')).resize(512, 512).webp({ quality: 80 }).toBuffer();
  writeFileSync(`${OUT}/${name}.webp`, colour);
  writeFileSync(`${OUT}/${name}-n.webp`, bumps);
  console.log(name, Math.round(colour.length / 1024), '+', Math.round(bumps.length / 1024), 'KB');
}));
