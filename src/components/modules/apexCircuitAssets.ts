import * as THREE from 'three';
import { createNormalMapFromHeight } from '../../utils/threeMaterials';
import { createAnimatedWaterMaterial } from '../../utils/threePrimitives';

export interface AsphaltTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.CanvasTexture;
}

export interface SurfacePairTextures {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  normalMap?: THREE.DataTexture;
}

function hash2d(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function smoothNoise2d(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2d(ix, iy);
  const b = hash2d(ix + 1, iy);
  const c = hash2d(ix, iy + 1);
  const d = hash2d(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

export function createAsphaltTextures(maxAniso: number): AsphaltTextureSet {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  const cImg = cCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const cd = cImg.data;
  const bd = bImg.data;
  const rd = rImg.data;

  // Per-pixel continuous mineral tarmac grain (zero fillRect pixel blocks!)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const u = x / size;
      // Seamless periodic noise along track V & subtle radial sheen
      const micro = hash2d(x, y) * 10 - 5;
      const macro = (smoothNoise2d(u * 12, (y / size) * 8) - 0.5) * 9;

      // Twin smooth rubbered tire grooves around u=0.33 and u=0.67
      const g1 = Math.exp(-Math.pow((u - 0.33) / 0.11, 2));
      const g2 = Math.exp(-Math.pow((u - 0.67) / 0.11, 2));
      const groove = Math.max(g1, g2);

      const base = 48 + micro + macro - groove * 13;
      cd[idx] = Math.max(18, Math.min(90, base));
      cd[idx + 1] = Math.max(20, Math.min(94, base + 3));
      cd[idx + 2] = Math.max(24, Math.min(104, base + 8));
      cd[idx + 3] = 255;

      const bump = 128 + micro * 5 + macro * 2;
      bd[idx] = bd[idx + 1] = bd[idx + 2] = Math.max(40, Math.min(220, bump));
      bd[idx + 3] = 255;

      const rough = 212 - groove * 86 + micro * 1.5;
      rd[idx] = rd[idx + 1] = rd[idx + 2] = Math.max(80, Math.min(245, rough));
      rd[idx + 3] = 255;
    }
  }
  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Subtle racing center guide dashes (smooth anti-aliased capsules)
  cCtx.fillStyle = 'rgba(226, 232, 240, 0.24)';
  cCtx.beginPath();
  cCtx.roundRect(253, 32, 6, 92, 3);
  cCtx.roundRect(253, 288, 6, 92, 3);
  cCtx.fill();

  // Crisp track-limit white lines
  cCtx.fillStyle = 'rgba(248, 250, 252, 0.94)';
  cCtx.fillRect(10, 0, 10, size);
  cCtx.fillRect(492, 0, 10, size);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAniso;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = maxAniso;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = maxAniso;

  const normalHeights = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) {
    normalHeights[i] = bd[i * 4] / 255;
  }
  const normalMap = createNormalMapFromHeight(normalHeights, size, 2.2, maxAniso, 1, 1);

  return { map, bumpMap, normalMap, roughnessMap };
}

export function createKerbTextures(maxAniso: number): SurfacePairTextures {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  const b = document.createElement('canvas');
  b.width = 256;
  b.height = 256;
  const bCtx = b.getContext('2d')!;

  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = '#EF4444';
  ctx.fillRect(0, 128, 256, 128);

  const edgeGradL = ctx.createLinearGradient(0, 0, 22, 0);
  edgeGradL.addColorStop(0, 'rgba(15, 23, 42, 0.28)');
  edgeGradL.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = edgeGradL;
  ctx.fillRect(0, 0, 22, 256);

  const edgeGradR = ctx.createLinearGradient(234, 0, 256, 0);
  edgeGradR.addColorStop(0, 'rgba(15, 23, 42, 0)');
  edgeGradR.addColorStop(1, 'rgba(15, 23, 42, 0.28)');
  ctx.fillStyle = edgeGradR;
  ctx.fillRect(234, 0, 22, 256);

  bCtx.fillStyle = '#909090';
  bCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32) {
    const grad = bCtx.createLinearGradient(0, y, 0, y + 32);
    grad.addColorStop(0, '#484848');
    grad.addColorStop(0.55, '#ECECEC');
    grad.addColorStop(1, '#585858');
    bCtx.fillStyle = grad;
    bCtx.fillRect(14, y, 228, 32);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAniso;

  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = maxAniso;

  return { map, bumpMap };
}

export function createGravelTextures(maxAniso: number): SurfacePairTextures {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  const b = document.createElement('canvas');
  b.width = size;
  b.height = size;
  const bCtx = b.getContext('2d')!;

  const cImg = ctx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const cd = cImg.data;
  const bd = bImg.data;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const wave = Math.sin((x / size) * Math.PI * 16) * 8;
      const grit = (hash2d(x * 1.3, y * 1.3) - 0.5) * 22;
      cd[idx] = Math.max(90, Math.min(220, 184 + wave + grit));
      cd[idx + 1] = Math.max(80, Math.min(200, 156 + wave + grit));
      cd[idx + 2] = Math.max(60, Math.min(170, 118 + wave + grit));
      cd[idx + 3] = 255;

      const bv = Math.max(40, Math.min(225, 128 + wave * 3 + grit * 2));
      bd[idx] = bd[idx + 1] = bd[idx + 2] = bv;
      bd[idx + 3] = 255;
    }
  }
  ctx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAniso;

  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = maxAniso;

  return { map, bumpMap };
}

export function createGrassTextures(maxAniso: number): SurfacePairTextures {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  const b = document.createElement('canvas');
  b.width = size;
  b.height = size;
  const bCtx = b.getContext('2d')!;

  const cImg = ctx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const cd = cImg.data;
  const bd = bImg.data;

  // Seamless periodic multi-octave organic meadow turf (zero hard lines or fillRect squares!)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const n1 = Math.sin((x / size) * Math.PI * 2) * Math.cos((y / size) * Math.PI * 2);
      const n2 = Math.sin((x / size) * Math.PI * 6 + 1.1) * Math.cos((y / size) * Math.PI * 6 - 0.5);
      const fine = (hash2d(x, y) - 0.5) * 14;
      const blend = n1 * 7 + n2 * 4 + fine;

      cd[idx] = Math.max(25, Math.min(115, 56 + blend));
      cd[idx + 1] = Math.max(85, Math.min(185, 140 + blend * 1.2));
      cd[idx + 2] = Math.max(35, Math.min(110, 68 + blend * 0.7));
      cd[idx + 3] = 255;

      const bv = Math.max(60, Math.min(200, 128 + fine * 2.5 + n2 * 10));
      bd[idx] = bd[idx + 1] = bd[idx + 2] = bv;
      bd[idx + 3] = 255;
    }
  }
  ctx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(36, 36);
  map.anisotropy = maxAniso;

  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(36, 36);
  bumpMap.anisotropy = maxAniso;

  const grassHeights = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) {
    grassHeights[i] = bd[i * 4] / 255;
  }
  const normalMap = createNormalMapFromHeight(grassHeights, size, 2.0, maxAniso, 36, 36);

  return { map, bumpMap, normalMap };
}

export function createArmcoTextures(maxAniso: number): SurfacePairTextures {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;

  const b = document.createElement('canvas');
  b.width = 512;
  b.height = 128;
  const bCtx = b.getContext('2d')!;

  const metalGrad = ctx.createLinearGradient(0, 0, 0, 128);
  metalGrad.addColorStop(0, '#E2E8F0');
  metalGrad.addColorStop(0.28, '#F8FAFC');
  metalGrad.addColorStop(0.5, '#94A3B8');
  metalGrad.addColorStop(0.76, '#E2E8F0');
  metalGrad.addColorStop(1, '#64748B');
  ctx.fillStyle = metalGrad;
  ctx.fillRect(0, 0, 512, 128);

  const bumpGrad = bCtx.createLinearGradient(0, 0, 0, 128);
  bumpGrad.addColorStop(0, '#585858');
  bumpGrad.addColorStop(0.26, '#EAEAEA');
  bumpGrad.addColorStop(0.5, '#3E3E3E');
  bumpGrad.addColorStop(0.76, '#EAEAEA');
  bumpGrad.addColorStop(1, '#4C4C4C');
  bCtx.fillStyle = bumpGrad;
  bCtx.fillRect(0, 0, 512, 128);

  // Sleek horizontal Speed-Rush red/white safety striping along the rail
  ctx.fillStyle = '#EF4444';
  ctx.fillRect(0, 14, 128, 20);
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(128, 14, 128, 20);
  ctx.fillStyle = '#0EA5E9';
  ctx.fillRect(256, 14, 128, 20);
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(384, 14, 128, 20);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = maxAniso;

  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.ClampToEdgeWrapping;
  bumpMap.anisotropy = maxAniso;

  return { map, bumpMap };
}

export function createBoostPadTexture(maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  const bgGrad = ctx.createRadialGradient(128, 128, 24, 128, 128, 130);
  bgGrad.addColorStop(0, '#0C4A6E');
  bgGrad.addColorStop(1, '#082F49');
  ctx.fillStyle = bgGrad;
  ctx.beginPath();
  ctx.roundRect(6, 6, 244, 244, 34);
  ctx.fill();

  ctx.strokeStyle = '#38BDF8';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.roundRect(12, 12, 232, 232, 30);
  ctx.stroke();

  for (let i = 0; i < 3; i++) {
    const cx = 56 + i * 62;
    ctx.strokeStyle = i === 2 ? '#E0F2FE' : i === 1 ? '#7DD3FC' : '#38BDF8';
    ctx.lineWidth = 22;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 22, 56);
    ctx.lineTo(cx + 22, 128);
    ctx.lineTo(cx - 22, 200);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

export function createChevronSignTexture(maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.roundRect(4, 4, 248, 120, 22);
  ctx.fill();

  for (let i = 0; i < 3; i++) {
    const x = 44 + i * 74;
    ctx.strokeStyle = i % 2 === 0 ? '#F97316' : '#FACC15';
    ctx.lineWidth = 20;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x - 20, 24);
    ctx.lineTo(x + 22, 64);
    ctx.lineTo(x - 20, 104);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

export function createSoftCloudTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 128);

  const puffs: [number, number, number, number][] = [
    [64, 80, 48, 0.55],
    [110, 62, 60, 0.72],
    [154, 68, 54, 0.68],
    [194, 82, 42, 0.5],
    [128, 86, 68, 0.5],
  ];
  for (const [px, py, r, alpha] of puffs) {
    const grad = ctx.createRadialGradient(px, py, r * 0.1, px, py, r);
    grad.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
    grad.addColorStop(0.55, `rgba(248, 250, 252, ${alpha * 0.62})`);
    grad.addColorStop(1, 'rgba(248, 250, 252, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createFacadeTextures(maxAniso: number): SurfacePairTextures {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  const b = document.createElement('canvas');
  b.width = 256;
  b.height = 256;
  const bCtx = b.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#E2E8F0');
  grad.addColorStop(0.5, '#CBD5E1');
  grad.addColorStop(1, '#94A3B8');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, 256, 256);

  for (let x = 0; x < 256; x += 64) {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.08)';
    ctx.fillRect(x, 0, 2, 256);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(4, 1);
  map.anisotropy = maxAniso;

  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(4, 1);
  bumpMap.anisotropy = maxAniso;

  return { map, bumpMap };
}

export function createCrowdTextures(maxAniso: number): SurfacePairTextures {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  const b = document.createElement('canvas');
  b.width = 512;
  b.height = 256;
  const bCtx = b.getContext('2d')!;

  ctx.fillStyle = '#1E293B';
  ctx.fillRect(0, 0, 512, 256);
  bCtx.fillStyle = '#686868';
  bCtx.fillRect(0, 0, 512, 256);

  const jacketPalette = ['#F97316', '#38BDF8', '#F8FAFC', '#EF4444', '#10B981', '#FACC15', '#475569'];
  for (let row = 0; row < 12; row++) {
    const y = row * 21;
    const tierGrad = ctx.createLinearGradient(0, y, 0, y + 21);
    tierGrad.addColorStop(0, '#334155');
    tierGrad.addColorStop(0.75, '#1E293B');
    tierGrad.addColorStop(1, '#0F172A');
    ctx.fillStyle = tierGrad;
    ctx.fillRect(0, y, 512, 21);

    const bumpTier = bCtx.createLinearGradient(0, y, 0, y + 21);
    bumpTier.addColorStop(0, '#B8B8B8');
    bumpTier.addColorStop(0.8, '#7A7A7A');
    bumpTier.addColorStop(1, '#363636');
    bCtx.fillStyle = bumpTier;
    bCtx.fillRect(0, y, 512, 21);

    for (let x = 10; x < 504; x += 14) {
      if ((x > 118 && x < 142) || (x > 368 && x < 392)) continue;
      if ((row * 13 + x * 7) % 9 === 0) continue;
      const jacket = jacketPalette[(row * 5 + x * 3) % jacketPalette.length];
      ctx.fillStyle = jacket;
      ctx.beginPath();
      ctx.arc(x + 4, y + 14, 5.2, Math.PI, 0);
      ctx.fill();

      ctx.fillStyle = '#E2C2A8';
      ctx.beginPath();
      ctx.arc(x + 4, y + 7, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.anisotropy = maxAniso;

  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.anisotropy = maxAniso;

  return { map, bumpMap };
}

export function createCheckeredLineTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const cell = 32;
  for (let y = 0; y < 512 / cell; y++) {
    for (let x = 0; x < 128 / cell; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#F8FAFC' : '#0F172A';
      ctx.fillRect(x * cell, y * cell, cell, cell);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

export function createBannerTexture(label: string, accent: string, bg: string, maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 512, 12);
  ctx.fillRect(0, 116, 512, 12);
  ctx.fillStyle = '#F8FAFC';
  ctx.font = '900 38px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 256, 66, 464);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

export function createSignTexture(text: string, maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#F8FAFC';
  ctx.beginPath();
  ctx.roundRect(4, 4, 120, 120, 20);
  ctx.fill();
  ctx.strokeStyle = '#EF4444';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.roundRect(9, 9, 110, 110, 16);
  ctx.stroke();
  ctx.fillStyle = '#0F172A';
  ctx.font = '900 50px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 64, 66);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

export interface FormulaCarOptions {
  isGhost?: boolean;
  primaryColor?: number;
  accentColor?: number;
}

/**
 * Smooth lofted aerodynamic Speed-Rush Supercar / Prototype GT body (curved haunches,
 * teardrop glass cockpit, swept crescent rear wing, wide glowing LED lightbar, zero boxy extrusion slabs).
 */
function buildLoftedSupercarBodyGeo(): THREE.BufferGeometry {
  // Stations along X from rear (-3.45) to front (+4.15)
  const stations: { x: number; halfW: number; topY: number; botY: number; archBoost: number }[] = [
    { x: -3.45, halfW: 1.56, topY: 1.02, botY: 0.34, archBoost: 0.0 },
    { x: -3.05, halfW: 1.72, topY: 1.12, botY: 0.3, archBoost: 0.06 },
    { x: -2.25, halfW: 1.84, topY: 1.24, botY: 0.28, archBoost: 0.14 }, // rear fender haunches
    { x: -1.35, halfW: 1.72, topY: 1.16, botY: 0.28, archBoost: 0.04 }, // sculpted waist intake
    { x: -0.25, halfW: 1.66, topY: 1.1, botY: 0.28, archBoost: 0.0 },
    { x: 0.95, halfW: 1.7, topY: 1.06, botY: 0.28, archBoost: 0.02 },
    { x: 2.15, halfW: 1.82, topY: 1.04, botY: 0.28, archBoost: 0.1 }, // front fender flare
    { x: 3.15, halfW: 1.64, topY: 0.84, botY: 0.28, archBoost: 0.02 },
    { x: 3.85, halfW: 1.32, topY: 0.62, botY: 0.3, archBoost: 0.0 },
    { x: 4.18, halfW: 0.85, topY: 0.44, botY: 0.31, archBoost: 0.0 }, // tapered nose
  ];

  const ringSegs = 20;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < stations.length; i++) {
    const st = stations[i];
    const midY = (st.topY + st.botY) * 0.5;
    const radY = (st.topY - st.botY) * 0.5;

    for (let j = 0; j < ringSegs; j++) {
      const th = (j / ringSegs) * Math.PI * 2;
      const cosT = Math.cos(th);
      const sinT = Math.sin(th);

      // Smooth superellipse cross section with wide sculpted shoulders
      const z = Math.sign(cosT) * Math.pow(Math.abs(cosT), 0.78) * st.halfW;
      let y = midY + sinT * radY;
      // Flatten bottom pan slightly for ground-effect stance, round top shoulders
      if (sinT < -0.25) {
        y = st.botY + (sinT + 1) * 0.14;
      } else if (sinT > 0.15) {
        y += st.archBoost * Math.pow(Math.abs(cosT), 1.4);
      }

      positions.push(st.x, y, z);
    }
  }

  for (let i = 0; i < stations.length - 1; i++) {
    const r0 = i * ringSegs;
    const r1 = (i + 1) * ringSegs;
    for (let j = 0; j < ringSegs; j++) {
      const jn = (j + 1) % ringSegs;
      const a = r0 + j;
      const b = r1 + j;
      const c = r0 + jn;
      const d = r1 + jn;
      indices.push(a, b, c, b, d, c);
    }
  }

  // Rear & Nose cap vertices
  const rearCenterIdx = positions.length / 3;
  positions.push(-3.52, 0.68, 0);
  const frontCenterIdx = positions.length / 3;
  positions.push(4.24, 0.37, 0);

  for (let j = 0; j < ringSegs; j++) {
    const jn = (j + 1) % ringSegs;
    indices.push(rearCenterIdx, jn, j);
    const lastRing = (stations.length - 1) * ringSegs;
    indices.push(frontCenterIdx, lastRing + j, lastRing + jn);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function createFormulaCarGroup(options: FormulaCarOptions = {}): {
  group: THREE.Group;
  frontWheels: THREE.Object3D[];
  allWheels: THREE.Object3D[];
  boostFlame: THREE.Mesh;
  brakeMat: THREE.MeshBasicMaterial | null;
  bodyMat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial;
  liveryMat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial;
} {
  const isGhost = Boolean(options.isGhost);
  const primaryHex = options.primaryColor ?? 0xf8fafc;
  const accentHex = options.accentColor ?? 0xf97316;

  const group = new THREE.Group();

  const bodyMat = isGhost
    ? new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0ea5e9,
        emissiveIntensity: 0.45,
        transparent: true,
        opacity: 0.42,
        roughness: 0.2,
      })
    : new THREE.MeshPhysicalMaterial({
        color: primaryHex,
        roughness: 0.12,
        metalness: 0.22,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
      });

  const liveryMat = isGhost
    ? bodyMat
    : new THREE.MeshPhysicalMaterial({
        color: accentHex,
        roughness: 0.14,
        metalness: 0.28,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
      });

  const carbonMat = isGhost
    ? bodyMat
    : new THREE.MeshStandardMaterial({
        color: 0x151a24,
        roughness: 0.5,
        metalness: 0.38,
      });

  const alloyMat = isGhost
    ? bodyMat
    : new THREE.MeshStandardMaterial({
        color: 0xcbd5e1,
        roughness: 0.22,
        metalness: 0.88,
      });

  const tireMat = isGhost
    ? bodyMat
    : new THREE.MeshStandardMaterial({
        color: 0x11151d,
        roughness: 0.86,
        metalness: 0.04,
      });

  // 1. Smooth Lofted Curved Supercar Shell
  const shell = new THREE.Mesh(buildLoftedSupercarBodyGeo(), bodyMat);
  shell.castShadow = !isGhost;
  group.add(shell);

  // Twin Sleek Racing Livery Stripes hugging front hood & rear deck (zero origin-scaling distortion)
  const frontStripeCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.95, 1.04, 0),
    new THREE.Vector3(2.15, 1.04, 0),
    new THREE.Vector3(3.15, 0.84, 0),
    new THREE.Vector3(3.85, 0.62, 0),
    new THREE.Vector3(4.12, 0.46, 0),
  ]);
  const rearStripeCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-3.4, 1.02, 0),
    new THREE.Vector3(-2.85, 1.13, 0),
    new THREE.Vector3(-2.1, 1.22, 0),
    new THREE.Vector3(-1.35, 1.15, 0),
  ]);
  const frontStripeGeo = new THREE.TubeGeometry(frontStripeCurve, 18, 0.075, 8, false);
  const rearStripeGeo = new THREE.TubeGeometry(rearStripeCurve, 14, 0.075, 8, false);
  for (const sz of [-0.24, 0.24]) {
    const fs = new THREE.Mesh(frontStripeGeo, liveryMat);
    fs.position.z = sz;
    const rs = new THREE.Mesh(rearStripeGeo, liveryMat);
    rs.position.z = sz;
    group.add(fs, rs);
  }

  // Curved Aero Front Carbon Splitter Lip
  const splitterCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(3.1, 0.27, -1.78),
    new THREE.Vector3(3.98, 0.27, -1.1),
    new THREE.Vector3(4.32, 0.27, 0),
    new THREE.Vector3(3.98, 0.27, 1.1),
    new THREE.Vector3(3.1, 0.27, 1.78),
  ]);
  const splitter = new THREE.Mesh(new THREE.TubeGeometry(splitterCurve, 20, 0.085, 8, false), carbonMat);
  group.add(splitter);

  // 2. Curved Teardrop Tinted Glass Greenhouse Canopy
  const canopyMat = isGhost
    ? bodyMat
    : new THREE.MeshPhysicalMaterial({
        color: 0x091526,
        roughness: 0.06,
        metalness: 0.65,
        clearcoat: 1.0,
      });
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(1.15, 22, 16), canopyMat);
  canopy.position.set(-0.22, 0.96, 0);
  canopy.scale.set(1.88, 0.42, 0.88);
  canopy.castShadow = !isGhost;
  group.add(canopy);

  // Side aero mirror pods
  for (const side of [-1, 1]) {
    const mirror = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), liveryMat);
    mirror.scale.set(1.3, 0.6, 1.1);
    mirror.position.set(0.65, 1.12, side * 1.12);
    group.add(mirror);
  }

  // 3. Swept Crescent Rear Aero Wing Centered at Origin, Scaled, & Mounted on Swan-Neck Pylons
  const wingArc = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.22, -0.06, -1.55),
    new THREE.Vector3(-0.04, 0.02, -0.78),
    new THREE.Vector3(0.04, 0.06, 0),
    new THREE.Vector3(-0.04, 0.02, 0.78),
    new THREE.Vector3(-0.22, -0.06, 1.55),
  ]);
  const rearWing = new THREE.Mesh(new THREE.TubeGeometry(wingArc, 24, 0.16, 10, false), liveryMat);
  rearWing.scale.set(1.65, 0.34, 1);
  rearWing.position.set(-3.16, 1.58, 0);
  rearWing.castShadow = !isGhost;
  group.add(rearWing);

  for (const side of [-1, 1]) {
    const ep = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), carbonMat);
    ep.scale.set(1.6, 1.1, 0.22);
    ep.position.set(-3.45, 1.54, side * 1.56);
    group.add(ep);

    const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.64, 8), carbonMat);
    pylon.position.set(-3.1, 1.28, side * 0.56);
    pylon.rotation.z = 0.18;
    group.add(pylon);
  }

  // 4. Wide Curved Glowing LED Taillight Strip + Carbon Rear Diffuser + Twin Chrome Exhausts
  const brakeMat = isGhost ? null : new THREE.MeshBasicMaterial({ color: 0xef4444 });
  const tailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-3.36, 0.8, -1.24),
    new THREE.Vector3(-3.47, 0.84, 0),
    new THREE.Vector3(-3.36, 0.8, 1.24),
  ]);
  const tailBar = new THREE.Mesh(
    new THREE.TubeGeometry(tailCurve, 18, 0.075, 8, false),
    brakeMat ?? bodyMat
  );
  group.add(tailBar);

  const diffuser = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 2.25, 12), carbonMat);
  diffuser.rotation.x = Math.PI * 0.5;
  diffuser.scale.set(1, 1, 0.65);
  diffuser.position.set(-3.36, 0.38, 0);
  group.add(diffuser);

  for (const sz of [-0.46, 0.46]) {
    const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.42, 14), alloyMat);
    ex.rotation.z = Math.PI * 0.5;
    ex.position.set(-3.45, 0.48, sz);
    group.add(ex);
  }

  // 5. Rounded-Shoulder Sports Slicks + 5-Spoke Alloy Wheels
  const tireProfile = [
    new THREE.Vector2(0.32, -0.32),
    new THREE.Vector2(0.54, -0.32),
    new THREE.Vector2(0.61, -0.22),
    new THREE.Vector2(0.62, 0),
    new THREE.Vector2(0.61, 0.22),
    new THREE.Vector2(0.54, 0.32),
    new THREE.Vector2(0.32, 0.32),
    new THREE.Vector2(0.32, -0.32),
  ];
  const tireGeo = new THREE.LatheGeometry(tireProfile, 24);
  tireGeo.rotateX(Math.PI * 0.5);

  const rimGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.48, 18);
  rimGeo.rotateX(Math.PI * 0.5);
  const spokeGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.58, 6);
  const stripeGeo = new THREE.TorusGeometry(0.46, 0.024, 8, 24);

  const frontWheels: THREE.Object3D[] = [];
  const allWheels: THREE.Object3D[] = [];
  const wheelCoords: [number, number, boolean][] = [
    [2.15, -1.62, true],
    [2.15, 1.62, true],
    [-2.22, -1.66, false],
    [-2.22, 1.66, false],
  ];

  for (const [wx, wz, isFront] of wheelCoords) {
    const sideSign = wz < 0 ? -1 : 1;
    const pivot = new THREE.Group();
    pivot.position.set(wx, 0.61, wz);

    const spinGroup = new THREE.Group();
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = !isGhost;
    if (!isFront) tire.scale.set(1.05, 1.05, 1.14);

    const rim = new THREE.Mesh(rimGeo, alloyMat);
    spinGroup.add(tire, rim);

    const outerZ = sideSign * (isFront ? 0.28 : 0.32);
    for (let sp = 0; sp < 3; sp++) {
      const spoke = new THREE.Mesh(spokeGeo, alloyMat);
      spoke.position.z = outerZ * 0.85;
      spoke.rotation.z = (sp / 3) * Math.PI;
      spinGroup.add(spoke);
    }
    const ring = new THREE.Mesh(stripeGeo, liveryMat);
    ring.position.z = outerZ;
    spinGroup.add(ring);

    pivot.add(spinGroup);
    group.add(pivot);
    allWheels.push(spinGroup);
    if (isFront) frontWheels.push(pivot);
  }

  // Twin-cone plasma nitro afterburner
  const flameGeo = new THREE.ConeGeometry(0.45, 2.6, 14);
  flameGeo.rotateZ(Math.PI * 0.5);
  const boostFlame = new THREE.Mesh(
    flameGeo,
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.9 })
  );
  boostFlame.position.set(-4.55, 0.48, 0);
  boostFlame.visible = false;
  group.add(boostFlame);

  return { group, frontWheels, allWheels, boostFlame, brakeMat, bodyMat, liveryMat };
}

/**
 * Sleek Curved Tubular Start/Finish Arch + Capsule Gantry + Rounded Starting Light Pods.
 */
export function createCurvedStartArch(
  halfSpanZ: number,
  bannerTex: THREE.CanvasTexture,
  checkerTex: THREE.CanvasTexture
): THREE.Group {
  const gantry = new THREE.Group();

  const steelMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.3, metalness: 0.78 });
  const gunmetalMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.32, metalness: 0.78 });
  const orangeMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.28, metalness: 0.35 });
  const darkHousingMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.36, metalness: 0.5 });

  for (const sideZ of [-halfSpanZ, halfSpanZ]) {
    const footing = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.55, 1.2, 20), steelMat);
    footing.position.set(0, 0.6, sideZ);
    footing.castShadow = true;
    const collar = new THREE.Mesh(new THREE.TorusGeometry(1.16, 0.08, 8, 22), orangeMat);
    collar.rotation.x = Math.PI * 0.5;
    collar.position.set(0, 1.18, sideZ);
    gantry.add(footing, collar);
  }

  for (const dx of [-0.6, 0.6]) {
    const archCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(dx, 0.85, -halfSpanZ),
      new THREE.Vector3(dx, 8.2, -halfSpanZ * 0.76),
      new THREE.Vector3(dx, 11.4, 0),
      new THREE.Vector3(dx, 8.2, halfSpanZ * 0.76),
      new THREE.Vector3(dx, 0.85, halfSpanZ),
    ]);
    const archTube = new THREE.Mesh(new THREE.TubeGeometry(archCurve, 34, 0.34, 12, false), gunmetalMat);
    archTube.castShadow = true;
    gantry.add(archTube);
  }

  const bannerWidth = halfSpanZ * 1.65;
  const sleekBoardGeo = new THREE.ExtrudeGeometry(
    (() => {
      const s = new THREE.Shape();
      const w = 1.6;
      const h = 2.3;
      const r = 0.45;
      s.moveTo(-w * 0.5 + r, -h * 0.5);
      s.lineTo(w * 0.5 - r, -h * 0.5);
      s.quadraticCurveTo(w * 0.5, -h * 0.5, w * 0.5, -h * 0.5 + r);
      s.lineTo(w * 0.5, h * 0.5 - r);
      s.quadraticCurveTo(w * 0.5, h * 0.5, w * 0.5 - r, h * 0.5);
      s.lineTo(-w * 0.5 + r, h * 0.5);
      s.quadraticCurveTo(-w * 0.5, h * 0.5, -w * 0.5, h * 0.5 - r);
      s.lineTo(-w * 0.5, -h * 0.5 + r);
      s.quadraticCurveTo(-w * 0.5, -h * 0.5, -w * 0.5 + r, -h * 0.5);
      return s;
    })(),
    { depth: bannerWidth, bevelEnabled: true, bevelThickness: 0.25, bevelSize: 0.16, bevelSegments: 3 }
  );
  sleekBoardGeo.translate(0, 0, -bannerWidth * 0.5);
  const sleekBody = new THREE.Mesh(sleekBoardGeo, darkHousingMat);
  sleekBody.position.set(0, 9.8, 0);
  sleekBody.castShadow = true;
  gantry.add(sleekBody);

  const bannerFaceMat = new THREE.MeshStandardMaterial({ map: bannerTex, roughness: 0.34 });
  const frontFace = new THREE.Mesh(new THREE.PlaneGeometry(bannerWidth - 1.2, 1.95), bannerFaceMat);
  frontFace.rotation.y = -Math.PI * 0.5;
  frontFace.position.set(-1.08, 9.8, 0);
  const backFace = new THREE.Mesh(new THREE.PlaneGeometry(bannerWidth - 1.2, 1.95), bannerFaceMat);
  backFace.rotation.y = Math.PI * 0.5;
  backFace.position.set(1.08, 9.8, 0);
  gantry.add(frontFace, backFace);

  const lightPodMat = new THREE.MeshBasicMaterial({ color: 0x10b981 });
  for (let lp = 0; lp < 5; lp++) {
    const pz = (lp - 2) * 3.1;
    const pod = new THREE.Mesh(new THREE.CapsuleGeometry(0.5, 0.68, 6, 14), darkHousingMat);
    pod.position.set(-0.9, 7.9, pz);
    const lens = new THREE.Mesh(new THREE.SphereGeometry(0.34, 14, 12), lightPodMat);
    lens.scale.set(0.35, 1, 1);
    lens.position.set(-1.4, 7.9, pz);
    gantry.add(pod, lens);
  }

  const finishLine = new THREE.Mesh(
    new THREE.PlaneGeometry(3.6, (halfSpanZ - 1.5) * 1.94),
    new THREE.MeshStandardMaterial({ map: checkerTex, roughness: 0.52, polygonOffset: true, polygonOffsetFactor: -1 })
  );
  finishLine.rotation.x = -Math.PI * 0.5;
  finishLine.position.set(0, 0.105, 0);
  gantry.add(finishLine);

  const gridLineMat = new THREE.MeshBasicMaterial({ color: 0xf1f5f9 });
  const gridTickMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
  for (let slot = 0; slot < 6; slot++) {
    const row = Math.floor(slot / 2);
    const col = slot % 2 === 0 ? -1 : 1;
    const bx = -7.2 - row * 7.8 - (col > 0 ? 3.4 : 0);
    const bz = col * 4.9;

    const frontBar = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 2.5), gridLineMat);
    frontBar.rotation.x = -Math.PI * 0.5;
    frontBar.position.set(bx + 2.1, 0.102, bz);

    const sideL = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.24), gridLineMat);
    sideL.rotation.x = -Math.PI * 0.5;
    sideL.position.set(bx + 0.9, 0.102, bz - 1.15);

    const sideR = sideL.clone();
    sideR.position.z = bz + 1.15;

    const yellowTick = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.8), gridTickMat);
    yellowTick.rotation.x = -Math.PI * 0.5;
    yellowTick.position.set(bx + 2.1, 0.103, bz + col * 1.55);

    gantry.add(frontBar, sideL, sideR, yellowTick);
  }

  return gantry;
}

export function createTubularSectorArch(
  halfSpanZ: number,
  bannerTex: THREE.CanvasTexture,
  accentColor: number
): THREE.Group {
  const arch = new THREE.Group();
  const tubeMat = new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.32, metalness: 0.55 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.3, metalness: 0.75 });

  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, -halfSpanZ),
    new THREE.Vector3(0, 7.6, -halfSpanZ * 0.72),
    new THREE.Vector3(0, 10.6, 0),
    new THREE.Vector3(0, 7.6, halfSpanZ * 0.72),
    new THREE.Vector3(0, 0, halfSpanZ),
  ]);
  const mainTube = new THREE.Mesh(new THREE.TubeGeometry(curve, 32, 0.42, 12, false), tubeMat);
  mainTube.castShadow = true;
  arch.add(mainTube);

  for (const sz of [-halfSpanZ, halfSpanZ]) {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.2, 0.9, 16), steelMat);
    base.position.set(0, 0.45, sz);
    arch.add(base);
  }

  const signW = halfSpanZ * 1.45;
  const signShape = new THREE.Shape();
  signShape.moveTo(-0.7, -1.0);
  signShape.lineTo(0.7, -1.0);
  signShape.quadraticCurveTo(0.95, 0, 0.7, 1.0);
  signShape.lineTo(-0.7, 1.0);
  signShape.quadraticCurveTo(-0.95, 0, -0.7, -1.0);
  const signGeo = new THREE.ExtrudeGeometry(signShape, {
    depth: signW,
    bevelEnabled: true,
    bevelThickness: 0.16,
    bevelSize: 0.12,
    bevelSegments: 2,
  });
  signGeo.translate(0, 0, -signW * 0.5);
  const signBody = new THREE.Mesh(signGeo, new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.4 }));
  signBody.position.set(0, 9.2, 0);
  arch.add(signBody);

  const faceMat = new THREE.MeshStandardMaterial({ map: bannerTex, roughness: 0.36 });
  const faceF = new THREE.Mesh(new THREE.PlaneGeometry(signW - 0.8, 1.8), faceMat);
  faceF.rotation.y = -Math.PI * 0.5;
  faceF.position.set(-1.02, 9.2, 0);
  const faceB = new THREE.Mesh(new THREE.PlaneGeometry(signW - 0.8, 1.8), faceMat);
  faceB.rotation.y = Math.PI * 0.5;
  faceB.position.set(1.02, 9.2, 0);
  arch.add(faceF, faceB);

  return arch;
}

/**
 * Set-back Airfoil Paddock Wing & Curved Pit Lane (set cleanly off the track so hills & sky stay wide open).
 */
export function createCurvedPaddockComplex(
  toWorldX: (x: number) => number,
  toWorldZ: (y: number) => number,
  asphaltTex: AsphaltTextureSet,
  facadeTex: SurfacePairTextures
): THREE.Group {
  const complex = new THREE.Group();

  const pitTarmacMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: asphaltTex.map,
    bumpMap: asphaltTex.bumpMap,
    bumpScale: 0.06,
    roughness: 0.78,
  });

  const pitShape = new THREE.Shape();
  pitShape.moveTo(toWorldX(482), toWorldZ(1062));
  pitShape.quadraticCurveTo(toWorldX(530), toWorldZ(932), toWorldX(602), toWorldZ(932));
  pitShape.lineTo(toWorldX(1110), toWorldZ(932));
  pitShape.quadraticCurveTo(toWorldX(1180), toWorldZ(932), toWorldX(1228), toWorldZ(1062));
  pitShape.lineTo(toWorldX(1196), toWorldZ(1070));
  pitShape.quadraticCurveTo(toWorldX(1154), toWorldZ(966), toWorldX(1105), toWorldZ(966));
  pitShape.lineTo(toWorldX(606), toWorldZ(966));
  pitShape.quadraticCurveTo(toWorldX(556), toWorldZ(966), toWorldX(514), toWorldZ(1070));
  pitShape.closePath();

  const pitGeo = new THREE.ShapeGeometry(pitShape, 20);
  pitGeo.rotateX(Math.PI * 0.5);
  const pitRibbon = new THREE.Mesh(pitGeo, pitTarmacMat);
  pitRibbon.position.y = 0.065;
  pitRibbon.receiveShadow = true;
  complex.add(pitRibbon);

  // Low-profile rounded concrete pit curb (0.9m tall so sky & paddock remain open)
  const wallProfile = new THREE.Shape();
  wallProfile.moveTo(-0.45, 0);
  wallProfile.lineTo(0.45, 0);
  wallProfile.lineTo(0.38, 0.88);
  wallProfile.quadraticCurveTo(0, 1.05, -0.38, 0.88);
  wallProfile.closePath();
  const wallGeo = new THREE.ExtrudeGeometry(wallProfile, {
    depth: 120,
    bevelEnabled: true,
    bevelThickness: 0.22,
    bevelSize: 0.1,
    bevelSegments: 2,
  });
  wallGeo.rotateY(Math.PI * 0.5);
  wallGeo.translate(-60, 0, 0);
  const pitWall = new THREE.Mesh(wallGeo, new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.45 }));
  pitWall.position.set(toWorldX(855), 0, toWorldZ(964));
  pitWall.castShadow = true;
  complex.add(pitWall);

  // Sleek low-slung sculpted airfoil pavilion set back to y=858
  const wingLen = 112;
  const pavilionProfile = new THREE.Shape();
  pavilionProfile.moveTo(-5.8, 0);
  pavilionProfile.lineTo(6.8, 0);
  pavilionProfile.lineTo(6.8, 7.2);
  pavilionProfile.quadraticCurveTo(3.5, 8.8, -3.0, 8.8);
  pavilionProfile.quadraticCurveTo(-8.4, 8.6, -9.2, 7.2);
  pavilionProfile.lineTo(-9.2, 6.5);
  pavilionProfile.quadraticCurveTo(-6.2, 7.4, -5.2, 6.8);
  pavilionProfile.lineTo(-5.2, 4.0);
  pavilionProfile.lineTo(-5.8, 4.0);
  pavilionProfile.closePath();

  const pavilionGeo = new THREE.ExtrudeGeometry(pavilionProfile, {
    depth: wingLen,
    bevelEnabled: true,
    bevelThickness: 0.45,
    bevelSize: 0.25,
    bevelSegments: 3,
    curveSegments: 16,
  });
  pavilionGeo.rotateY(Math.PI * 0.5);
  pavilionGeo.translate(-wingLen * 0.5, 0, 0);
  const pavilionMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: facadeTex.map,
    bumpMap: facadeTex.bumpMap,
    bumpScale: 0.08,
    roughness: 0.4,
    metalness: 0.38,
  });
  const pavilionMesh = new THREE.Mesh(pavilionGeo, pavilionMat);
  pavilionMesh.position.set(toWorldX(840), 0, toWorldZ(858));
  pavilionMesh.castShadow = true;
  pavilionMesh.receiveShadow = true;
  complex.add(pavilionMesh);

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0c4a6e,
    emissive: 0x0284c7,
    emissiveIntensity: 0.28,
    roughness: 0.08,
    metalness: 0.2,
    clearcoat: 1.0,
  });
  const upperGlass = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, wingLen - 6, 14), glassMat);
  upperGlass.rotation.z = Math.PI * 0.5;
  upperGlass.scale.set(1.05, 1, 0.48);
  upperGlass.position.set(toWorldX(840), 5.6, toWorldZ(884));
  complex.add(upperGlass);

  const teamColors = [0xf97316, 0x0ea5e9, 0x10b981, 0xef4444, 0xfacc15];
  const steelMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.28, metalness: 0.78 });
  const pitLineMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });

  const canopyProfile = new THREE.Shape();
  canopyProfile.moveTo(0, 0);
  canopyProfile.quadraticCurveTo(2.4, 0.85, 4.4, 0.15);
  canopyProfile.lineTo(4.4, -0.18);
  canopyProfile.quadraticCurveTo(2.4, 0.42, 0, -0.25);
  canopyProfile.closePath();
  const canopyGeo = new THREE.ExtrudeGeometry(canopyProfile, {
    depth: 17.5,
    bevelEnabled: true,
    bevelThickness: 0.18,
    bevelSize: 0.12,
    bevelSegments: 2,
    curveSegments: 10,
  });
  canopyGeo.rotateY(-Math.PI * 0.5);
  canopyGeo.translate(8.75, 0, 0);

  for (let g = 0; g < 5; g++) {
    const gx = toWorldX(624 + g * 108);
    const canopy = new THREE.Mesh(
      canopyGeo,
      new THREE.MeshPhysicalMaterial({ color: teamColors[g], roughness: 0.24, clearcoat: 0.85 })
    );
    canopy.position.set(gx, 4.05, toWorldZ(886));
    canopy.castShadow = true;

    const pillarL = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 4.1, 10), steelMat);
    pillarL.position.set(gx - 8.6, 2.05, toWorldZ(896));
    const pillarR = pillarL.clone();
    pillarR.position.x = gx + 8.6;

    const pitFront = new THREE.Mesh(new THREE.PlaneGeometry(8.0, 0.34), pitLineMat);
    pitFront.rotation.x = -Math.PI * 0.5;
    pitFront.position.set(gx, 0.11, toWorldZ(932));
    const pitLeft = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 3.2), pitLineMat);
    pitLeft.rotation.x = -Math.PI * 0.5;
    pitLeft.position.set(gx - 3.8, 0.11, toWorldZ(937));
    const pitRight = pitLeft.clone();
    pitRight.position.x = gx + 3.8;

    complex.add(canopy, pillarL, pillarR, pitFront, pitLeft, pitRight);
  }

  // Sculpted Lathe Race Control Tower
  const tower = new THREE.Group();
  tower.position.set(toWorldX(1172), 0, toWorldZ(864));
  const rcHull = [
    new THREE.Vector2(4.2, 0),
    new THREE.Vector2(2.9, 4.0),
    new THREE.Vector2(2.6, 11.5),
    new THREE.Vector2(6.3, 13.6),
    new THREE.Vector2(6.3, 16.5),
    new THREE.Vector2(7.2, 17.0),
    new THREE.Vector2(0, 17.8),
  ];
  const rcBody = new THREE.Mesh(
    new THREE.LatheGeometry(rcHull, 24),
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.36, metalness: 0.35 })
  );
  rcBody.castShadow = true;
  const rcGlass = new THREE.Mesh(new THREE.CylinderGeometry(6.4, 6.2, 2.7, 24), glassMat);
  rcGlass.position.y = 15.0;
  const rcMast = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.25, 6.2, 10), steelMat);
  rcMast.position.y = 20.6;
  tower.add(rcBody, rcGlass, rcMast);
  complex.add(tower);

  return complex;
}

export function createDetailedGrandstand(
  width: number,
  crowdTex: THREE.CanvasTexture,
  crowdBump: THREE.CanvasTexture,
  facadeTex: SurfacePairTextures,
  roofColor: number
): THREE.Group {
  const group = new THREE.Group();
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0x3b4659, roughness: 0.82 });
  const facadeMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: facadeTex.map,
    bumpMap: facadeTex.bumpMap,
    bumpScale: 0.08,
    roughness: 0.48,
    metalness: 0.35,
  });
  const bleacherMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: crowdTex,
    bumpMap: crowdBump,
    bumpScale: 0.2,
    roughness: 0.72,
  });
  const roofMat = new THREE.MeshPhysicalMaterial({ color: roofColor, roughness: 0.28, metalness: 0.3, clearcoat: 0.65 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.34, metalness: 0.78 });
  const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x0c4a6e, roughness: 0.08, metalness: 0.25, clearcoat: 1.0 });

  const standProfile = new THREE.Shape();
  standProfile.moveTo(-6.5, 0);
  standProfile.lineTo(6.5, 0);
  standProfile.quadraticCurveTo(6.8, 5.2, 6.2, 9.6);
  standProfile.lineTo(2.8, 9.6);
  standProfile.lineTo(2.8, 7.2);
  standProfile.lineTo(-5.8, 2.8);
  standProfile.lineTo(-6.5, 2.8);
  standProfile.closePath();

  const bodyGeo = new THREE.ExtrudeGeometry(standProfile, {
    depth: width,
    bevelEnabled: true,
    bevelThickness: 0.4,
    bevelSize: 0.25,
    bevelSegments: 3,
    curveSegments: 10,
  });
  bodyGeo.rotateY(-Math.PI * 0.5);
  bodyGeo.translate(width * 0.5, 0, 0);
  const body = new THREE.Mesh(bodyGeo, concreteMat);
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  const skyboxGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, width - 4, 14), glassMat);
  skyboxGlass.rotation.z = Math.PI * 0.5;
  skyboxGlass.position.set(0, 8.3, 2.95);
  const rearTrim = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.3, width - 1, 12), facadeMat);
  rearTrim.rotation.z = Math.PI * 0.5;
  rearTrim.position.set(0, 5.4, 6.3);
  group.add(skyboxGlass, rearTrim);

  const slope = new THREE.Mesh(new THREE.PlaneGeometry(width - 1.4, 9.7), bleacherMat);
  slope.position.set(0, 5.42, -1.72);
  slope.rotation.x = -Math.PI * 0.5 - 0.473;
  slope.receiveShadow = true;
  group.add(slope);

  const roofCurve = new THREE.Shape();
  roofCurve.moveTo(-8.8, 11.4);
  roofCurve.quadraticCurveTo(0, 13.3, 7.6, 10.6);
  roofCurve.lineTo(7.6, 10.0);
  roofCurve.quadraticCurveTo(0, 12.6, -8.8, 10.8);
  roofCurve.closePath();

  const roofGeo = new THREE.ExtrudeGeometry(roofCurve, {
    depth: width + 3.2,
    bevelEnabled: true,
    bevelThickness: 0.25,
    bevelSize: 0.16,
    bevelSegments: 3,
    curveSegments: 14,
  });
  roofGeo.rotateY(-Math.PI * 0.5);
  roofGeo.translate((width + 3.2) * 0.5, 0, 0);
  const roof = new THREE.Mesh(roofGeo, roofMat);
  roof.castShadow = true;
  group.add(roof);

  const ribCount = Math.max(4, Math.floor(width / 14));
  for (let i = 0; i < ribCount; i++) {
    const rx = -width * 0.45 + (i / (ribCount - 1)) * width * 0.9;
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.32, 10.8, 10), steelMat);
    strut.position.set(rx, 5.4, 5.8);
    group.add(strut);
  }
  return group;
}

export function computeCircuitTerrainHeight(
  vx: number,
  vz: number,
  sampleDist: number,
  sampleElev: number,
  trackHalfWidthPx: number,
  lakeWorldX: number,
  lakeWorldZ: number
): number {
  const radialDist = Math.hypot(vx * 0.85, vz);
  const outerBoost = Math.max(0, (radialDist - 195) / 260);
  const corridorClearPx = trackHalfWidthPx + 66;
  const outerTransitionPx = 360;
  const t = Math.min(1, Math.max(0, (sampleDist - corridorClearPx) / outerTransitionPx) + outerBoost * 0.65);
  const smooth = t * t * (3 - 2 * t);

  const n1 = Math.sin(vx * 0.011 + 0.5) * Math.cos(vz * 0.013 - 0.3);
  const n2 = Math.sin(vx * 0.024 - vz * 0.019) * 0.5;
  const n3 = Math.cos(vx * 0.043 + vz * 0.037) * 0.25;
  const rawHill = Math.max(0, (n1 + n2 + n3 + 1.15) * 0.55);

  const hillHeight = 6 + rawHill * 34 + outerBoost * 24;
  const trackBlend = Math.max(0, 1 - Math.max(0, sampleDist - trackHalfWidthPx) / 150);
  let h = sampleElev * trackBlend + (smooth <= 0.001 ? -0.18 : smooth * hillHeight) * (1 - trackBlend * 0.72) - 0.14;

  // Gently cradle the infield lagoon & pit corridor down toward y = 0 so water never clips terrain
  const lakeNorm = Math.hypot((vx - lakeWorldX) / 36, (vz - lakeWorldZ) / 24);
  if (lakeNorm < 1.55) {
    const k = Math.max(0, Math.min(1, (lakeNorm - 0.72) / 0.83));
    const sk = k * k * (3 - 2 * k);
    h = -0.22 * (1 - sk) + h * sk;
  }

  // Keep the Start/Finish paddock & main grandstand plaza flush around y = 0
  const dxPad = Math.max(0, Math.abs(vx + 12) - 78);
  const dzPad = Math.max(0, Math.abs(vz - 84) - 42);
  const padDist = Math.hypot(dxPad, dzPad);
  if (padDist < 28) {
    const pk = padDist / 28;
    const spk = pk * pk * (3 - 2 * pk);
    h = -0.08 * (1 - spk) + h * spk;
  }
  return h;
}

/**
 * Continuous seamless terrain mesh following BOTH track elevation AND outer rolling hills.
 */
export function createUndulatingCircuitTerrain(
  sampleAtWorld: (worldX: number, worldZ: number) => { dist: number; elevation: number },
  trackHalfWidthPx: number,
  grassTex: SurfacePairTextures,
  lakeWorldX: number,
  lakeWorldZ: number
): THREE.Group {
  const group = new THREE.Group();

  // High-density continuous undulating terrain wrapping seamlessly up to the track shoulders
  const segX = 148;
  const segZ = 148;
  const spanX = 1120;
  const spanZ = 940;
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const meadowCol = new THREE.Color(0xffffff);
  const forestCol = new THREE.Color(0xd2ebd6);
  const ridgeCol = new THREE.Color(0xb8d4cf);
  const peakCol = new THREE.Color(0xe2eef8);
  const tmpColor = new THREE.Color();

  for (let iz = 0; iz <= segZ; iz++) {
    const vz = (iz / segZ - 0.5) * spanZ;
    const vUv = iz / segZ;
    for (let ix = 0; ix <= segX; ix++) {
      const vx = (ix / segX - 0.5) * spanX;
      const uUv = ix / segX;
      const sample = sampleAtWorld(vx, vz);

      const h = computeCircuitTerrainHeight(
        vx,
        vz,
        sample.dist,
        sample.elevation,
        trackHalfWidthPx,
        lakeWorldX,
        lakeWorldZ
      );

      positions.push(vx, h, vz);
      uvs.push(uUv, vUv);

      const frac = Math.min(1, Math.max(0, h / 56));
      if (frac < 0.33) {
        tmpColor.copy(meadowCol).lerp(forestCol, frac / 0.33);
      } else if (frac < 0.68) {
        tmpColor.copy(forestCol).lerp(ridgeCol, (frac - 0.33) / 0.35);
      } else {
        tmpColor.copy(ridgeCol).lerp(peakCol, (frac - 0.68) / 0.32);
      }
      colors.push(tmpColor.r, tmpColor.g, tmpColor.b);
    }
  }

  const stride = segX + 1;
  for (let iz = 0; iz < segZ; iz++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iz * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const terrainGeo = new THREE.BufferGeometry();
  terrainGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  terrainGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  terrainGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  terrainGeo.setIndex(indices);
  terrainGeo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: grassTex.map,
    bumpMap: grassTex.bumpMap,
    normalMap: grassTex.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    bumpScale: 0.08,
    roughness: 0.9,
    metalness: 0.0,
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  return group;
}

export function createOrganicLakeGroup(wx: number, wz: number): {
  group: THREE.Group;
  waterMat: THREE.MeshPhysicalMaterial;
} {
  const lakeGroup = new THREE.Group();
  lakeGroup.position.set(wx, 0.05, wz);

  const lakeShape = new THREE.Shape();
  lakeShape.moveTo(-26, -4);
  lakeShape.bezierCurveTo(-28, -16, -6, -20, 8, -14);
  lakeShape.bezierCurveTo(24, -18, 32, -4, 24, 10);
  lakeShape.bezierCurveTo(16, 20, -4, 15, -14, 14);
  lakeShape.bezierCurveTo(-24, 13, -25, 4, -26, -4);

  const shoreGeo = new THREE.ShapeGeometry(lakeShape, 24);
  shoreGeo.rotateX(Math.PI * 0.5);
  const shore = new THREE.Mesh(
    shoreGeo,
    new THREE.MeshStandardMaterial({ color: 0xc2a982, roughness: 0.92 })
  );
  shore.scale.set(1.12, 1, 1.14);

  const waterGeo = new THREE.ShapeGeometry(lakeShape, 24);
  waterGeo.rotateX(Math.PI * 0.5);
  const waterMat = createAnimatedWaterMaterial({
    color: 0x0284c7,
    emissive: 0x03283d,
    waveAmp: 0.14,
    waveFreq: 0.35,
    foamColor: 0xe0f2fe,
    skyReflectColor: 0x7dd3fc,
  });
  const water = new THREE.Mesh(waterGeo, waterMat);
  water.position.y = 0.04;

  const deckShape = new THREE.Shape();
  deckShape.moveTo(-3.2, -1.4);
  deckShape.lineTo(3.2, -1.4);
  deckShape.quadraticCurveTo(4.0, 0, 3.2, 1.4);
  deckShape.lineTo(-3.2, 1.4);
  deckShape.closePath();
  const deckGeo = new THREE.ExtrudeGeometry(deckShape, {
    depth: 0.28,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.05,
    bevelSegments: 2,
  });
  deckGeo.rotateX(Math.PI * 0.5);
  const pier = new THREE.Mesh(deckGeo, new THREE.MeshStandardMaterial({ color: 0x8a613c, roughness: 0.86 }));
  pier.position.set(-22, 0.35, 3);

  lakeGroup.add(shore, water, pier);
  return { group: lakeGroup, waterMat };
}

export function createBroadcastHelicopter(): { group: THREE.Group; mainRotor: THREE.Object3D; tailRotor: THREE.Object3D } {
  const group = new THREE.Group();

  const whitePaint = new THREE.MeshPhysicalMaterial({ color: 0xf8fafc, roughness: 0.22, clearcoat: 0.85 });
  const orangeTrim = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.28, metalness: 0.2 });
  const canopyGlass = new THREE.MeshPhysicalMaterial({ color: 0x0f172a, roughness: 0.08, metalness: 0.65, clearcoat: 1.0 });
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.42, metalness: 0.7 });

  const hullPts = [
    new THREE.Vector2(0.0, 2.5),
    new THREE.Vector2(0.55, 2.1),
    new THREE.Vector2(1.05, 1.1),
    new THREE.Vector2(1.12, -0.3),
    new THREE.Vector2(0.85, -1.6),
    new THREE.Vector2(0.28, -2.5),
    new THREE.Vector2(0.0, -2.5),
  ];
  const hullGeo = new THREE.LatheGeometry(hullPts, 18);
  hullGeo.rotateZ(-Math.PI * 0.5);
  const fuselage = new THREE.Mesh(hullGeo, whitePaint);
  fuselage.scale.set(1, 0.92, 0.82);

  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.95, 18, 14), canopyGlass);
  canopy.position.set(1.05, 0.15, 0);
  canopy.scale.set(1.25, 0.78, 0.82);

  const tailBoom = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.34, 4.2, 12), orangeTrim);
  tailBoom.rotation.z = Math.PI * 0.5;
  tailBoom.position.set(-3.4, 0.22, 0);

  const tailFin = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.12, 1.35, 8), orangeTrim);
  tailFin.scale.set(1, 1, 4.2);
  tailFin.position.set(-5.3, 0.72, 0);
  tailFin.rotation.z = 0.24;

  for (const sz of [-0.72, 0.72]) {
    const skid = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.6, 8), darkMetal);
    skid.rotation.z = Math.PI * 0.5;
    skid.position.set(0.2, -1.05, sz);
    group.add(skid);
  }

  const mainRotor = new THREE.Group();
  mainRotor.position.set(0, 1.15, 0);
  const blade1 = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 8.8, 6), darkMetal);
  blade1.rotation.z = Math.PI * 0.5;
  blade1.scale.set(0.3, 1, 1);
  const blade2 = blade1.clone();
  blade2.rotation.y = Math.PI * 0.5;
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.45, 10), darkMetal);
  mast.position.y = -0.15;
  mainRotor.add(blade1, blade2, mast);

  const tailRotor = new THREE.Group();
  tailRotor.position.set(-5.35, 0.85, 0.14);
  const tBlade = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.4, 6), whitePaint);
  tailRotor.add(tBlade);

  group.add(fuselage, canopy, tailBoom, tailFin, mainRotor, tailRotor);
  return { group, mainRotor, tailRotor };
}
