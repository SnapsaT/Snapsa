import * as THREE from 'three';

const textureCache = new Map();

// Deterministic pseudo-random helper for crisp repeatable skin/hull detail
function hash2d(x, y, seed = 1337) {
  let n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function smoothNoise(x, y, seed) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const a = hash2d(ix, iy, seed);
  const b = hash2d(ix + 1, iy, seed);
  const c = hash2d(ix, iy + 1, seed);
  const d = hash2d(ix + 1, iy + 1, seed);

  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x, y, seed, octaves = 4) {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    val += amp * smoothNoise(x * freq, y * freq, seed + i * 19);
    freq *= 2.02;
    amp *= 0.5;
  }
  return val;
}

/**
 * Generates organic alien skin Diffuse, Bump (micro-pores/scales), and Roughness maps.
 */
export function getAlienSkinTextures({
  id,
  baseHex,
  mottleHex,
  subsurfaceHex,
  speckleHex,
  seed = 42
}) {
  const cacheKey = `skin_${id}`;
  if (textureCache.has(cacheKey)) return textureCache.get(cacheKey);

  const size = 160; // Fast generation on mobile, rich micro-detail with tiling/smooth noise
  const diffCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  diffCanvas.width = bumpCanvas.width = roughCanvas.width = size;
  diffCanvas.height = bumpCanvas.height = roughCanvas.height = size;

  const dCtx = diffCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const rCtx = roughCanvas.getContext('2d');

  const dImg = dCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  const cBase = new THREE.Color(baseHex);
  const cMottle = new THREE.Color(mottleHex);
  const cSub = new THREE.Color(subsurfaceHex);
  const cSpeckle = new THREE.Color(speckleHex);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;

      const macro = fbm(u * 6.5, v * 6.5, seed, 4);
      const mid = fbm(u * 18.0, v * 18.0, seed + 71, 3);
      const pores = fbm(u * 48.0, v * 48.0, seed + 149, 2);

      // Blend base + organic mottling + warm subsurface undertone
      const rMix = new THREE.Color().copy(cBase).lerp(cMottle, THREE.MathUtils.clamp((macro - 0.32) * 1.8, 0, 1));
      rMix.lerp(cSub, THREE.MathUtils.clamp((mid - 0.45) * 0.65, 0, 0.35));

      // Subtle bioluminescent skin freckles
      const spot = hash2d(Math.floor(u * 42), Math.floor(v * 42), seed + 9);
      const cellDist = Math.hypot((u * 42) % 1 - 0.5, (v * 42) % 1 - 0.5);
      if (spot > 0.89 && cellDist < 0.24) {
        const strength = (1 - cellDist / 0.24) * 0.72;
        rMix.lerp(cSpeckle, strength);
      }

      const idx = (y * size + x) * 4;
      dImg.data[idx] = Math.round(rMix.r * 255);
      dImg.data[idx + 1] = Math.round(rMix.g * 255);
      dImg.data[idx + 2] = Math.round(rMix.b * 255);
      dImg.data[idx + 3] = 255;

      // Micro-dermal bump map (scales + pores)
      const bumpVal = Math.round(THREE.MathUtils.clamp(pores * 0.65 + mid * 0.35, 0, 1) * 255);
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bumpVal;
      bImg.data[idx + 3] = 255;

      // Dewy organic roughness variation (0.28..0.62)
      const roughVal = Math.round(THREE.MathUtils.clamp(0.30 + macro * 0.32 + pores * 0.08, 0.22, 0.72) * 255);
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = roughVal;
      rImg.data[idx + 3] = 255;
    }
  }

  dCtx.putImageData(dImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = new THREE.CanvasTexture(diffCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;

  const result = { map, bumpMap, roughnessMap };
  textureCache.set(cacheKey, result);
  return result;
}

/**
 * Generates fibrous realistic alien iris texture with limbal ring & bioluminescent flecks.
 */
export function getEyeIrisTexture(irisHex = '#ffb838', rimHex = '#10243a') {
  const key = `iris_${irisHex}_${rimHex}`;
  if (textureCache.has(key)) return textureCache.get(key);

  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;
  const radius = size * 0.48;

  ctx.fillStyle = '#05080f';
  ctx.fillRect(0, 0, size, size);

  // Outer iris gradient
  const grad = ctx.createRadialGradient(cx, cy, radius * 0.28, cx, cy, radius);
  grad.addColorStop(0.0, '#020307');
  grad.addColorStop(0.32, '#020307');
  grad.addColorStop(0.38, '#ffffff');
  grad.addColorStop(0.55, irisHex);
  grad.addColorStop(0.88, rimHex);
  grad.addColorStop(1.0, '#040812');

  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();

  // Radial iris muscle fibers
  for (let i = 0; i < 220; i++) {
    const angle = (i / 220) * Math.PI * 2 + hash2d(i, 3) * 0.04;
    const r0 = radius * (0.36 + hash2d(i, 7) * 0.05);
    const r1 = radius * (0.86 + hash2d(i, 11) * 0.09);
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(255,255,255,0.22)' : `${irisHex}66`;
    ctx.lineWidth = 0.8 + hash2d(i, 17) * 1.4;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * r0, cy + Math.sin(angle) * r0);
    ctx.lineTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1);
    ctx.stroke();
  }

  // Crisp pupil
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.34, 0, Math.PI * 2);
  ctx.fillStyle = '#020306';
  ctx.fill();

  // Subtle internal catchlight reflection
  ctx.beginPath();
  ctx.arc(cx - radius * 0.16, cy - radius * 0.18, radius * 0.08, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.38)';
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  textureCache.set(key, tex);
  return tex;
}

/**
 * Generates brushed titanium spaceship bulkhead diffuse + bump + roughness maps.
 */
export function getMetalHullTextures() {
  if (textureCache.has('hull_metal')) return textureCache.get('hull_metal');

  const size = 512;
  const diffCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  diffCanvas.width = bumpCanvas.width = size;
  diffCanvas.height = bumpCanvas.height = size;

  const dCtx = diffCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');

  // Base dark titanium
  dCtx.fillStyle = '#141e2e';
  dCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // Anisotropic brushed metal streaks
  for (let i = 0; i < 1600; i++) {
    const y = Math.random() * size;
    const x = Math.random() * size;
    const len = 30 + Math.random() * 140;
    const alpha = 0.02 + Math.random() * 0.04;
    dCtx.strokeStyle = Math.random() > 0.5 ? `rgba(140,185,235,${alpha})` : `rgba(5,10,18,${alpha * 1.4})`;
    dCtx.lineWidth = 1;
    dCtx.beginPath();
    dCtx.moveTo(x, y);
    dCtx.lineTo(x + len, y);
    dCtx.stroke();

    bCtx.strokeStyle = `rgba(210,210,210,${alpha * 1.8})`;
    bCtx.beginPath();
    bCtx.moveTo(x, y);
    bCtx.lineTo(x + len, y);
    bCtx.stroke();
  }

  // Precision panel seams
  dCtx.strokeStyle = '#090f19';
  dCtx.lineWidth = 3;
  bCtx.strokeStyle = '#252525';
  bCtx.lineWidth = 4;

  const panels = [0, 128, 256, 384];
  panels.forEach((p) => {
    dCtx.strokeRect(p + 2, 2, 124, 252);
    dCtx.strokeRect(p + 2, 258, 124, 252);
    bCtx.strokeRect(p + 2, 2, 124, 252);
    bCtx.strokeRect(p + 2, 258, 124, 252);
  });

  const map = new THREE.CanvasTexture(diffCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3, 2);

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(3, 2);

  const res = { map, bumpMap };
  textureCache.set('hull_metal', res);
  return res;
}

/**
 * Generates futuristic hexagonal laboratory floor deck pattern.
 */
export function getDeckGridTextures() {
  if (textureCache.has('deck_grid')) return textureCache.get('deck_grid');

  const size = 512;
  const canvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  canvas.width = bumpCanvas.width = size;
  canvas.height = bumpCanvas.height = size;

  const ctx = canvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');

  ctx.fillStyle = '#0c1526';
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#909090';
  bCtx.fillRect(0, 0, size, size);

  const hexR = 32;
  const hexH = Math.sqrt(3) * hexR;

  const drawHex = (c, cx, cy, r) => {
    c.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i;
      const px = cx + r * Math.cos(a);
      const py = cy + r * Math.sin(a);
      if (i === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    c.closePath();
  };

  for (let row = -1; row < size / (hexH * 0.5) + 2; row++) {
    for (let col = -1; col < size / (hexR * 1.5) + 2; col++) {
      const cx = col * hexR * 1.5;
      const cy = row * hexH + (col % 2 === 0 ? 0 : hexH / 2);

      drawHex(ctx, cx, cy, hexR - 2);
      ctx.fillStyle = (row + col) % 5 === 0 ? '#112038' : '#0b1424';
      ctx.fill();
      ctx.strokeStyle = 'rgba(56, 243, 255, 0.16)';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      drawHex(bCtx, cx, cy, hexR - 2);
      bCtx.strokeStyle = '#303030';
      bCtx.lineWidth = 2.5;
      bCtx.stroke();
    }
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(6, 6);

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(6, 6);

  const res = { map, bumpMap };
  textureCache.set('deck_grid', res);
  return res;
}