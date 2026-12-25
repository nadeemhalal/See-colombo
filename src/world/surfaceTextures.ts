import * as THREE from 'three';

// Photo textures for roads, ground, walls and roofs (built by scripts/build-textures.ts). Each colour
// image averages to the same grey and is multiplied into the colour a surface already has. They load in
// the background: until then (or if one fails) a surface simply shows its plain colour.

export type SurfaceTexture = 'asphalt' | 'pavement' | 'grass' | 'sand' | 'plaster' | 'tiles';

/** linear average of the colour images; must match MID in scripts/build-textures.ts */
const MID = 0.36;

/** metres covered by one repeat */
export const TILE: Record<SurfaceTexture, number> = { asphalt: 4, pavement: 1.8, grass: 2.4, sand: 5, plaster: 3.2, tiles: 2.5 };

const pixel = (rgb: number[], colorSpace: THREE.ColorSpace) => {
  const t = new THREE.DataTexture(new Uint8Array([...rgb, 255]), 1, 1);
  t.colorSpace = colorSpace;
  t.needsUpdate = true;
  return t;
};
const PLAIN = pixel([162, 162, 162], THREE.SRGBColorSpace); // MID in sRGB
const FLAT = pixel([128, 128, 255], THREE.NoColorSpace);

const cache = new Map<string, { value: THREE.Texture }>();

function uniform(file: string, colour: boolean) {
  let u = cache.get(file);
  if (!u) {
    u = { value: colour ? PLAIN : FLAT };
    cache.set(file, u);
    const slot = u;
    new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}textures/${file}.webp`, (t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = colour ? 8 : 2;
      slot.value = t;
    }, undefined, () => console.warn(`Could not load the ${file} texture`));
  }
  return u;
}

/** Add tex_<name> and nor_<name> to a shader's uniforms. Returns their GLSL declarations. */
export function useTextures(uniforms: Record<string, THREE.IUniform>, names: SurfaceTexture[]) {
  let glsl = '';
  for (const n of names) {
    uniforms[`tex_${n}`] = uniform(n, true);
    uniforms[`nor_${n}`] = uniform(`${n}-n`, false);
    glsl += `uniform sampler2D tex_${n}; uniform sampler2D nor_${n};\n`;
  }
  return glsl;
}

/** the sheet of shop signs (scripts/build-signs.ts): 2 columns x 16 rows */
export const signSheet = () => uniform('signs', true);

/**
 * GLSL that samples one texture. rel is the position relative to the camera, so coordinates stay small
 * and sharp kilometres from the city's origin. Sets sCol (colour factor averaging 1) and sNor (the bump
 * direction: x along T, y along B). Explicit gradients make it safe inside branches.
 */
export const SURFACE_GLSL = /* glsl */ `
  vec3 sCol = vec3(1.0); vec3 sNor = vec3(0.0, 0.0, 1.0);
  void surf(sampler2D tex, sampler2D nor, vec2 rel, vec2 cam, vec2 dx, vec2 dy, float tile, float chroma) {
    vec2 uv = rel / tile + fract(cam / tile);
    vec2 gx = dx / tile, gy = dy / tile;
    vec3 c = textureGrad(tex, uv, gx, gy).rgb;
    // a second, much larger copy breaks up the repeating pattern
    float broad = dot(textureGrad(tex, rel.yx / (tile * 5.3) + fract(cam.yx / (tile * 5.3)), gx.yx / 5.3, gy.yx / 5.3).rgb, vec3(0.333));
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    sCol = mix(vec3(l), c, chroma) / ${MID.toFixed(2)} * mix(1.0, broad / ${MID.toFixed(2)}, 0.45);
    // bumps finer than a pixel would only sparkle
    float px = max(length(dx), length(dy));
    if (px < 0.06) {
      sNor = textureGrad(nor, uv, gx, gy).xyz * 2.0 - 1.0;
      sNor.xy *= 1.0 - smoothstep(0.02, 0.06, px);
    }
  }`;
