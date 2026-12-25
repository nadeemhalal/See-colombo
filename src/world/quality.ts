import { PHONE } from '../ui/device';
import * as THREE from 'three';
import type { Post } from './post';

export type Quality = 'high' | 'low';
const KEY = 'seeColombo.quality';

/** Integrated and mobile GPUs start on low quality; anything else on high. A saved choice wins. */
export function detectQuality(renderer: THREE.WebGLRenderer): Quality {
  // phones report chips such as "Apple GPU" that say nothing about how fast they are
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'high' || saved === 'low') return saved;
  } catch { /* storage blocked */ }
  if (PHONE) return 'low';
  const gl = renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
  return /Intel|Mali|Adreno|PowerVR|SwiftShader|llvmpipe|Basic Render/i.test(name) ? 'low' : 'high';
}

export function saveQuality(q: Quality) {
  try { localStorage.setItem(KEY, q); } catch { /* storage blocked */ }
}

const PHONE_RATIOS = [1.5, 1.2, 1, 0.8];
let phoneStep = 0, slowT = 0;
/** on phones, draw fewer dots when the game can't keep up; true when the picture size should change */
export function easePhone(q: Quality, fps: number, dt: number): boolean {
  if (!PHONE || q !== 'low' || phoneStep >= PHONE_RATIOS.length - 1) return false;
  slowT = fps < 26 ? slowT + dt : 0;
  if (slowT < 3) return false;
  slowT = 0; phoneStep++;
  return true;
}

/**
 * high: up to 1.5x pixel ratio, 4x multisampling, 2048 shadow map.
 * low: 1x pixel ratio, FXAA instead of multisampling, 1024 shadow map.
 */
export function applyQuality(q: Quality, renderer: THREE.WebGLRenderer, post: Post, sun: THREE.DirectionalLight) {
  const low = q === 'low';
  // a phone's screen is small but very dense: one picture dot per CSS pixel would look coarse there
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, low ? (PHONE ? PHONE_RATIOS[phoneStep] : 1) : PHONE ? 2 : 1.5));
  const size = renderer.getSize(new THREE.Vector2());
  renderer.setSize(size.x, size.y, false);
  post.setSamples(low ? 0 : 4);
  post.setSize(size.x, size.y);
  const res = low ? 1024 : 2048;
  if (sun.shadow.mapSize.x !== res) {
    sun.shadow.mapSize.set(res, res);
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
  }
}
