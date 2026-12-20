import * as THREE from 'three';

export interface LightingRigOptions {
  keyColor?: number;
  keyIntensity?: number;
  keyPos?: [number, number, number];
  hemiSky?: number;
  hemiGround?: number;
  hemiIntensity?: number;
  rimColor?: number;
  rimIntensity?: number;
  rimPos?: [number, number, number];
  shadowBounds?: number;
  shadowMapSize?: number;
  castShadow?: boolean;
}

export interface LightingRig {
  hemi: THREE.HemisphereLight;
  key: THREE.DirectionalLight;
  rim: THREE.DirectionalLight;
  updateKeyTarget: (x: number, y: number, z: number, offsetX?: number, offsetY?: number, offsetZ?: number) => void;
}

export interface PBRTextureSet {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  bumpMap?: THREE.Texture;
}

export function addThreePointLighting(scene: THREE.Scene, opts: LightingRigOptions = {}): LightingRig {
  const hemi = new THREE.HemisphereLight(
    opts.hemiSky ?? 0xbad7ff,
    opts.hemiGround ?? 0x3b2d22,
    opts.hemiIntensity ?? 0.68
  );
  scene.add(hemi);

  const key = new THREE.DirectionalLight(opts.keyColor ?? 0xfff3dc, opts.keyIntensity ?? 2.45);
  const kpos = opts.keyPos ?? [28, 42, 22];
  key.position.set(kpos[0], kpos[1], kpos[2]);
  const bounds = opts.shadowBounds ?? 48;
  key.castShadow = opts.castShadow ?? true;
  if (key.castShadow) {
    const size = opts.shadowMapSize ?? 2048;
    key.shadow.mapSize.set(size, size);
    key.shadow.camera.near = 2;
    key.shadow.camera.far = 175;
    key.shadow.camera.left = -bounds;
    key.shadow.camera.right = bounds;
    key.shadow.camera.top = bounds;
    key.shadow.camera.bottom = -bounds;
    key.shadow.bias = -0.00045;
    key.shadow.normalBias = 0.024;
  }
  scene.add(key);
  scene.add(key.target);

  const rim = new THREE.DirectionalLight(opts.rimColor ?? 0x67b8ff, opts.rimIntensity ?? 0.92);
  const rpos = opts.rimPos ?? [-24, 18, -28];
  rim.position.set(rpos[0], rpos[1], rpos[2]);
  scene.add(rim);

  return {
    hemi,
    key,
    rim,
    updateKeyTarget: (x: number, y: number, z: number, ox = kpos[0], oy = kpos[1], oz = kpos[2]) => {
      key.target.position.set(x, y, z);
      key.position.set(x + ox, y + oy, z + oz);
    },
  };
}

export interface SkyDomeOptions {
  sunDir?: [number, number, number];
  sunColor?: number;
  cloudDensity?: number;
  starDensity?: number;
  nebulaColor?: number;
  radius?: number;
}

export function createSkyGradientDome(
  topHex: string,
  midHex: string,
  bottomHex: string,
  options: SkyDomeOptions = {}
): THREE.Mesh {
  const topCol = new THREE.Color(topHex);
  const midCol = new THREE.Color(midHex);
  const bottomCol = new THREE.Color(bottomHex);
  const sunVec = new THREE.Vector3(...(options.sunDir ?? [-0.45, 0.36, -0.82])).normalize();
  const sunCol = new THREE.Color(options.sunColor ?? 0xfff1d0);
  const nebCol = new THREE.Color(options.nebulaColor ?? 0x3b2d7a);

  // Auto-detect deep night/space skies only (linear luminance < 0.014)
  const luminance = topCol.r * 0.299 + topCol.g * 0.587 + topCol.b * 0.114;
  const starDensity = options.starDensity ?? (luminance < 0.014 ? 0.85 : 0.0);
  const cloudDensity = options.cloudDensity ?? (luminance >= 0.014 ? 0.55 : 0.0);

  const geo = new THREE.SphereGeometry(options.radius ?? 320, 40, 28);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uTopColor: { value: topCol },
      uMidColor: { value: midCol },
      uBottomColor: { value: bottomCol },
      uSunDir: { value: sunVec },
      uSunColor: { value: sunCol },
      uNebulaColor: { value: nebCol },
      uCloudDensity: { value: cloudDensity },
      uStarDensity: { value: starDensity },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uTopColor;
      uniform vec3 uMidColor;
      uniform vec3 uBottomColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uNebulaColor;
      uniform float uCloudDensity;
      uniform float uStarDensity;
      varying vec3 vWorldDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 4; i++) {
          v += a * noise2(p);
          p = rot * p * 2.05;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, -0.25, 1.0);

        // Multi-stop atmospheric sky curve
        vec3 col = mix(uBottomColor, uMidColor, smoothstep(-0.08, 0.24, h));
        col = mix(col, uTopColor, smoothstep(0.18, 0.88, h));

        // Horizon atmospheric haze band
        float horizonGlow = exp(-abs(dir.y) * 9.5);
        col = mix(col, mix(uMidColor, uBottomColor, 0.55) * 1.12, horizonGlow * 0.36);

        // Solar disc & Mie scattering halo
        float sunDot = max(0.0, dot(dir, normalize(uSunDir)));
        float sunHalo = pow(sunDot, 12.0) * 0.42 + pow(sunDot, 96.0) * 0.72;
        float sunDisc = smoothstep(0.9982, 0.9994, sunDot);
        col += uSunColor * (sunHalo * (0.45 + 0.55 * clamp(dir.y + 0.2, 0.0, 1.0)) + sunDisc * 1.35);

        // Procedural wispy clouds projected onto upper sky hemisphere
        if (uCloudDensity > 0.01 && dir.y > 0.015) {
          vec2 cloudUv = dir.xz / (dir.y + 0.18) * 1.15 + vec2(uTime * 0.008, uTime * 0.004);
          float n = fbm(cloudUv * 2.2);
          float detail = fbm(cloudUv * 5.1 - vec2(uTime * 0.012, 0.0));
          float cloudMask = smoothstep(0.47, 0.78, n * 0.78 + detail * 0.28) * smoothstep(0.02, 0.22, dir.y);
          vec3 litCloud = mix(uMidColor * 0.88 + vec3(0.18), uSunColor * 0.95 + vec3(0.22), pow(sunDot, 3.0) * 0.55 + detail * 0.45);
          col = mix(col, litCloud, cloudMask * uCloudDensity * 0.72);
        }

        // Deep space starfield & subtle nebula bands
        if (uStarDensity > 0.01) {
          vec2 sphereUv = vec2(atan(dir.z, dir.x) * 3.183, asin(clamp(dir.y, -1.0, 1.0)) * 6.366);
          float neb = fbm(sphereUv * 0.45 + vec2(1.7, 3.1));
          float nebBand = exp(-abs(dir.y * 1.6 + dir.x * 0.7 - 0.15) * 3.2) * neb;
          col += uNebulaColor * nebBand * uStarDensity * 0.75;

          vec2 cell = floor(sphereUv * 28.0);
          vec2 sub = fract(sphereUv * 28.0) - 0.5;
          float rnd = hash21(cell);
          if (rnd > 1.0 - 0.045 * uStarDensity) {
            float twinkle = 0.65 + 0.35 * sin(uTime * (2.0 + rnd * 4.0) + rnd * 40.0);
            float starSize = mix(0.08, 0.22, fract(rnd * 91.7));
            float star = smoothstep(starSize, 0.0, length(sub));
            vec3 starCol = mix(vec3(0.75, 0.88, 1.0), vec3(1.0, 0.92, 0.76), fract(rnd * 37.3));
            col += starCol * star * twinkle * 1.45;
          }
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -10;
  return mesh;
}

function hash2d(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function smoothNoise2d(x: number, y: number, period: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const x0 = ((xi % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y0 = ((yi % period) + period) % period;
  const y1 = (y0 + 1) % period;
  const a = hash2d(x0, y0);
  const b = hash2d(x1, y0);
  const c = hash2d(x0, y1);
  const d = hash2d(x1, y1);
  return (a + (b - a) * u) + ((c - a) + (a - b - c + d) * u) * v;
}

function fbmTileable(x: number, y: number, size: number, octaves = 4, baseFreq = 6): number {
  let sum = 0;
  let amp = 0.5;
  let freq = baseFreq;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += smoothNoise2d((x / size) * freq, (y / size) * freq, freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

/**
 * Converts a scalar heightfield (0..1) into a crisp Sobel tangent-space Normal DataTexture.
 */
export function createNormalMapFromHeight(
  heights: Float32Array,
  size: number,
  strength = 2.4,
  anisotropy = 4,
  repeatX = 1,
  repeatY = 1
): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const sample = (x: number, y: number) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return heights[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);
      let nx = -dx * strength;
      let ny = -dy * strength;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function createRoughnessTextureFromData(
  roughData: Float32Array,
  size: number,
  anisotropy = 4,
  repeatX = 1,
  repeatY = 1
): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const v = Math.max(0, Math.min(255, Math.round(roughData[i] * 255)));
    const idx = i * 4;
    data[idx] = v;
    data[idx + 1] = v;
    data[idx + 2] = v;
    data[idx + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

export function createCanvasTexture(
  size: number,
  draw: (ctx: CanvasRenderingContext2D, s: number) => void,
  options: { repeatX?: number; repeatY?: number; srgb?: boolean; anisotropy?: number } = {}
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(options.repeatX ?? 1, options.repeatY ?? 1);
  if (options.srgb !== false) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  if (options.anisotropy) {
    tex.anisotropy = options.anisotropy;
  }
  return tex;
}

export function createWoodPBRTextures(
  baseHex = '#6c4223',
  streakHex = '#482914',
  anisotropy = 4,
  repeatX = 1,
  repeatY = 1
): PBRTextureSet {
  const s = 256;
  const baseCol = new THREE.Color(baseHex);
  const streakCol = new THREE.Color(streakHex);
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(s, s);
  const heights = new Float32Array(s * s);
  const roughs = new Float32Array(s * s);

  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const i = y * s + x;
      const plankBand = Math.floor((y / s) * 4);
      const plankTone = ((plankBand * 37) % 5) - 2;
      const seam = (y % (s / 4)) < 2 ? 0.25 : 1.0;
      const n = fbmTileable(x * 0.35 + plankBand * 41, y * 1.4, s, 3, 4);
      const fiber = fbmTileable(x * 0.5, y * 3.5, s, 2, 16);
      const cathedral = 0.5 + 0.5 * Math.sin((y / s) * Math.PI * 4 + n * 3.2);
      const blend = THREE.MathUtils.clamp((cathedral * 0.38 + fiber * 0.62 + plankTone * 0.04) * seam, 0, 1);

      const r = THREE.MathUtils.lerp(streakCol.r, baseCol.r, blend) * 255;
      const g = THREE.MathUtils.lerp(streakCol.g, baseCol.g, blend) * 255;
      const b = THREE.MathUtils.lerp(streakCol.b, baseCol.b, blend) * 255;
      const idx = i * 4;
      img.data[idx] = Math.min(255, Math.max(0, r));
      img.data[idx + 1] = Math.min(255, Math.max(0, g));
      img.data[idx + 2] = Math.min(255, Math.max(0, b));
      img.data[idx + 3] = 255;

      heights[i] = seam < 1 ? 0.2 : 0.48 + fiber * 0.14;
      roughs[i] = seam < 1 ? 0.88 : 0.62 + (1 - blend) * 0.22;
    }
  }
  ctx.putImageData(img, 0, 0);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  map.anisotropy = anisotropy;

  const normalMap = createNormalMapFromHeight(heights, s, 0.28, anisotropy, repeatX, repeatY);
  const roughnessMap = createRoughnessTextureFromData(roughs, s, anisotropy, repeatX, repeatY);
  return { map, normalMap, roughnessMap };
}

export function createMetalPBRTextures(
  baseHex = '#7c8798',
  anisotropy = 4,
  repeatX = 2,
  repeatY = 2
): PBRTextureSet {
  const s = 256;
  const baseCol = new THREE.Color(baseHex);
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(s, s);
  const heights = new Float32Array(s * s);
  const roughs = new Float32Array(s * s);

  for (let y = 0; y < s; y++) {
    const brushRow = (hash2d(y, 13) - 0.5) * 0.08 + Math.sin(y * 0.9) * 0.02;
    for (let x = 0; x < s; x++) {
      const i = y * s + x;
      const micro = (hash2d(x * 0.4, y) - 0.5) * 0.04;
      const wear = fbmTileable(x, y, s, 3, 6);
      const isSeam = x < 3 || y < 3 || x > s - 4 || y > s - 4 || Math.abs(x - s * 0.5) < 1.5;

      // Rivets along border
      const rx = ((x + 16) % 64) - 16;
      const ry = ((y + 16) % 64) - 16;
      const rDist = Math.hypot(rx, ry);
      const isRivet = (x < 28 || x > s - 28 || y < 28 || y > s - 28) && rDist < 3.5;

      let shade = 1 + brushRow + micro + (wear - 0.5) * 0.14;
      let h = 0.55 + brushRow * 1.4 + micro;
      let rough = 0.28 + wear * 0.22;

      if (isSeam) {
        shade *= 0.62;
        h = 0.18;
        rough = 0.78;
      } else if (isRivet) {
        shade *= 1.18 - (rDist / 3.5) * 0.25;
        h = 0.92 - (rDist / 3.5) * 0.28;
        rough = 0.22;
      }

      const idx = i * 4;
      img.data[idx] = Math.min(255, Math.max(0, baseCol.r * 255 * shade));
      img.data[idx + 1] = Math.min(255, Math.max(0, baseCol.g * 255 * shade));
      img.data[idx + 2] = Math.min(255, Math.max(0, baseCol.b * 255 * shade));
      img.data[idx + 3] = 255;

      heights[i] = h;
      roughs[i] = rough;
    }
  }
  ctx.putImageData(img, 0, 0);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  map.anisotropy = anisotropy;

  const normalMap = createNormalMapFromHeight(heights, s, 2.8, anisotropy, repeatX, repeatY);
  const roughnessMap = createRoughnessTextureFromData(roughs, s, anisotropy, repeatX, repeatY);
  return { map, normalMap, roughnessMap };
}

export function createRockPBRTextures(
  baseRgb: [number, number, number] = [108, 114, 122],
  accentRgb: [number, number, number] = [68, 76, 62],
  anisotropy = 4,
  repeatX = 3,
  repeatY = 3
): PBRTextureSet {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(s, s);
  const heights = new Float32Array(s * s);
  const roughs = new Float32Array(s * s);

  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const i = y * s + x;
      const macro = fbmTileable(x, y, s, 4, 4);
      const ridge = 1 - Math.abs(fbmTileable(x + 41, y + 19, s, 3, 8) * 2 - 1);
      const grit = (hash2d(x, y) - 0.5) * 0.14;
      const h = THREE.MathUtils.clamp(macro * 0.65 + ridge * 0.35 + grit * 0.25, 0, 1);

      const moss = THREE.MathUtils.smoothstep(macro, 0.56, 0.82) * 0.45;
      const shade = 0.72 + h * 0.48;
      const r = THREE.MathUtils.lerp(baseRgb[0] * shade, accentRgb[0], moss);
      const g = THREE.MathUtils.lerp(baseRgb[1] * shade, accentRgb[1], moss);
      const b = THREE.MathUtils.lerp(baseRgb[2] * shade, accentRgb[2], moss);

      const idx = i * 4;
      img.data[idx] = Math.min(255, Math.max(0, r));
      img.data[idx + 1] = Math.min(255, Math.max(0, g));
      img.data[idx + 2] = Math.min(255, Math.max(0, b));
      img.data[idx + 3] = 255;

      heights[i] = h;
      roughs[i] = 0.72 + (1 - h) * 0.22;
    }
  }
  ctx.putImageData(img, 0, 0);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  map.anisotropy = anisotropy;

  const normalMap = createNormalMapFromHeight(heights, s, 3.6, anisotropy, repeatX, repeatY);
  const roughnessMap = createRoughnessTextureFromData(roughs, s, anisotropy, repeatX, repeatY);
  return { map, normalMap, roughnessMap };
}

export function createAsphaltPBRTextures(
  anisotropy = 4,
  repeatX = 4,
  repeatY = 12
): PBRTextureSet {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(s, s);
  const heights = new Float32Array(s * s);
  const roughs = new Float32Array(s * s);

  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const i = y * s + x;
      const macro = fbmTileable(x, y, s, 3, 5);
      const pebble = hash2d(x, y);
      const base = 36 + macro * 18 + (pebble > 0.85 ? 18 : pebble < 0.15 ? -8 : 0);
      const idx = i * 4;
      img.data[idx] = base;
      img.data[idx + 1] = base + 2;
      img.data[idx + 2] = base + 6;
      img.data[idx + 3] = 255;

      heights[i] = 0.45 + pebble * 0.35 + macro * 0.2;
      roughs[i] = 0.66 + pebble * 0.26;
    }
  }
  ctx.putImageData(img, 0, 0);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  map.anisotropy = anisotropy;

  const normalMap = createNormalMapFromHeight(heights, s, 2.2, anisotropy, repeatX, repeatY);
  const roughnessMap = createRoughnessTextureFromData(roughs, s, anisotropy, repeatX, repeatY);
  return { map, normalMap, roughnessMap };
}

export function createTurfPBRTextures(
  anisotropy = 4,
  repeatX = 6,
  repeatY = 6
): PBRTextureSet {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(s, s);
  const heights = new Float32Array(s * s);
  const roughs = new Float32Array(s * s);

  for (let y = 0; y < s; y++) {
    const stripe = (Math.floor(y / 32) % 2) === 0 ? 1 : 0.965;
    for (let x = 0; x < s; x++) {
      const i = y * s + x;
      const tuft = fbmTileable(x, y, s, 3, 12);
      const blade = hash2d(x, y);
      const h = tuft * 0.55 + blade * 0.45;
      const idx = i * 4;
      img.data[idx] = Math.min(255, (34 + h * 20) * stripe);
      img.data[idx + 1] = Math.min(255, (104 + h * 30) * stripe);
      img.data[idx + 2] = Math.min(255, (48 + h * 16) * stripe);
      img.data[idx + 3] = 255;

      heights[i] = h;
      roughs[i] = 0.78 + (1 - h) * 0.16;
    }
  }
  ctx.putImageData(img, 0, 0);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  map.anisotropy = anisotropy;

  const normalMap = createNormalMapFromHeight(heights, s, 2.5, anisotropy, repeatX, repeatY);
  const roughnessMap = createRoughnessTextureFromData(roughs, s, anisotropy, repeatX, repeatY);
  return { map, normalMap, roughnessMap };
}

export function createTechPanelPBRTextures(
  baseHex = '#1e293b',
  accentHex = '#38bdf8',
  anisotropy = 4,
  repeatX = 2,
  repeatY = 2
): PBRTextureSet {
  const s = 256;
  const baseCol = new THREE.Color(baseHex);
  const accCol = new THREE.Color(accentHex);
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(s, s);
  const heights = new Float32Array(s * s);
  const roughs = new Float32Array(s * s);

  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const i = y * s + x;
      const gx = x % 128;
      const gy = y % 128;
      const groove = gx < 3 || gy < 3 || gx > 125 || gy > 125;
      const bevel = !groove && (gx < 7 || gy < 7 || gx > 121 || gy > 121);
      const vent = gx > 84 && gx < 114 && gy > 18 && gy < 46 && (gy % 6) < 2;
      const accentStrip = gx > 14 && gx < 20 && gy > 16 && gy < 110;
      const micro = fbmTileable(x, y, s, 2, 16) * 0.08;

      let r = baseCol.r * 255 * (1 + micro);
      let g = baseCol.g * 255 * (1 + micro);
      let b = baseCol.b * 255 * (1 + micro);
      let h = 0.65 + micro;
      let rough = 0.36;

      if (groove || vent) {
        r *= 0.42;
        g *= 0.42;
        b *= 0.42;
        h = 0.15;
        rough = 0.82;
      } else if (bevel) {
        r *= 1.15;
        g *= 1.15;
        b *= 1.15;
        h = 0.8;
        rough = 0.25;
      } else if (accentStrip) {
        r = accCol.r * 255;
        g = accCol.g * 255;
        b = accCol.b * 255;
        h = 0.72;
        rough = 0.18;
      }

      const idx = i * 4;
      img.data[idx] = Math.min(255, Math.max(0, r));
      img.data[idx + 1] = Math.min(255, Math.max(0, g));
      img.data[idx + 2] = Math.min(255, Math.max(0, b));
      img.data[idx + 3] = 255;

      heights[i] = h;
      roughs[i] = rough;
    }
  }
  ctx.putImageData(img, 0, 0);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  map.anisotropy = anisotropy;

  const normalMap = createNormalMapFromHeight(heights, s, 3.0, anisotropy, repeatX, repeatY);
  const roughnessMap = createRoughnessTextureFromData(roughs, s, anisotropy, repeatX, repeatY);
  return { map, normalMap, roughnessMap };
}

export function createWoodGrainTexture(
  baseHex = '#6c4223',
  streakHex = '#482914',
  anisotropy = 4,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  return createWoodPBRTextures(baseHex, streakHex, anisotropy, repeatX, repeatY).map as THREE.CanvasTexture;
}

export function createBrushedMetalTexture(
  baseHex = '#7c8798',
  anisotropy = 4,
  repeatX = 2,
  repeatY = 2
): THREE.CanvasTexture {
  return createMetalPBRTextures(baseHex, anisotropy, repeatX, repeatY).map as THREE.CanvasTexture;
}

export function createGridTileTexture(
  bgHex = '#111827',
  lineHex = '#1e293b',
  accentHex = '#38bdf8',
  anisotropy = 4,
  repeatX = 8,
  repeatY = 8
): THREE.CanvasTexture {
  return createCanvasTexture(
    256,
    (ctx, s) => {
      ctx.fillStyle = bgHex;
      ctx.fillRect(0, 0, s, s);
      ctx.strokeStyle = lineHex;
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 0, s, s);
      ctx.lineWidth = 1.5;
      ctx.strokeRect(s * 0.25, s * 0.25, s * 0.5, s * 0.5);
      ctx.fillStyle = accentHex;
      ctx.globalAlpha = 0.28;
      ctx.fillRect(0, 0, 10, 10);
      ctx.fillRect(s - 10, s - 10, 10, 10);
      ctx.globalAlpha = 1;
    },
    { repeatX, repeatY, anisotropy, srgb: true }
  );
}

export function createTerrainStripeTexture(
  c1 = '#c47b47',
  c2 = '#ab6233',
  anisotropy = 4,
  repeatX = 12,
  repeatY = 12
): THREE.CanvasTexture {
  return createCanvasTexture(
    256,
    (ctx, s) => {
      ctx.fillStyle = c1;
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 650; i++) {
        const x = (i * 53) % s;
        const y = (i * 97) % s;
        const w = 4 + (i % 9);
        const h = 3 + ((i * 3) % 6);
        ctx.fillStyle = c2;
        ctx.globalAlpha = 0.14 + (i % 5) * 0.04;
        ctx.fillRect(x, y, w, h);
      }
      ctx.globalAlpha = 1;
    },
    { repeatX, repeatY, anisotropy, srgb: true }
  );
}

export function createTurfTexture(anisotropy = 4, repeatX = 6, repeatY = 6): THREE.CanvasTexture {
  return createTurfPBRTextures(anisotropy, repeatX, repeatY).map as THREE.CanvasTexture;
}

export interface ParticlePool {
  mesh: THREE.InstancedMesh;
  spawn: (x: number, y: number, z: number, vx: number, vy: number, vz: number, colorHex: number, size?: number, life?: number) => void;
  update: (dt: number, gravity?: number) => void;
  reset: () => void;
}

export function createParticlePool(scene: THREE.Scene, maxCount = 160): ParticlePool {
  const geo = new THREE.IcosahedronGeometry(0.16, 1);
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.32,
    metalness: 0.15,
    emissive: 0x333333,
    emissiveIntensity: 0.55,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, maxCount);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;

  const px = new Float32Array(maxCount);
  const py = new Float32Array(maxCount);
  const pz = new Float32Array(maxCount);
  const vx = new Float32Array(maxCount);
  const vy = new Float32Array(maxCount);
  const vz = new Float32Array(maxCount);
  const life = new Float32Array(maxCount);
  const maxLife = new Float32Array(maxCount);
  const sizes = new Float32Array(maxCount);

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  let cursor = 0;

  for (let i = 0; i < maxCount; i++) {
    dummy.scale.setScalar(0);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, color.setHex(0xffffff));
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  scene.add(mesh);

  const spawn = (
    x: number,
    y: number,
    z: number,
    velX: number,
    velY: number,
    velZ: number,
    colorHex: number,
    size = 1,
    duration = 0.55
  ) => {
    const i = cursor;
    cursor = (cursor + 1) % maxCount;
    px[i] = x;
    py[i] = y;
    pz[i] = z;
    vx[i] = velX;
    vy[i] = velY;
    vz[i] = velZ;
    life[i] = duration;
    maxLife[i] = duration;
    sizes[i] = size;
    color.setHex(colorHex);
    mesh.setColorAt(i, color);
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  };

  const update = (dt: number, gravity = -12) => {
    let dirty = false;
    for (let i = 0; i < maxCount; i++) {
      if (life[i] > 0) {
        life[i] -= dt;
        px[i] += vx[i] * dt;
        py[i] += vy[i] * dt;
        pz[i] += vz[i] * dt;
        vy[i] += gravity * dt;
        const ratio = Math.max(0, life[i] / maxLife[i]);
        const swell = ratio > 0.8 ? 1 + (1 - ratio) * 2.2 : ratio / 0.8;
        dummy.position.set(px[i], py[i], pz[i]);
        dummy.rotation.set(px[i] * 0.6, py[i] * 0.8, pz[i] * 0.5);
        dummy.scale.setScalar(sizes[i] * swell);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        dirty = true;
      } else if (sizes[i] > 0) {
        sizes[i] = 0;
        dummy.scale.setScalar(0);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        dirty = true;
      }
    }
    if (dirty) mesh.instanceMatrix.needsUpdate = true;
  };

  const reset = () => {
    for (let i = 0; i < maxCount; i++) {
      life[i] = 0;
      sizes[i] = 0;
      dummy.scale.setScalar(0);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };

  return { mesh, spawn, update, reset };
}

export function createStoneMasonryTextures(
  anisotropy = 4,
  repeatX = 4,
  repeatY = 4,
  baseRgb: [number, number, number] = [92, 102, 118]
): PBRTextureSet & { bumpMap: THREE.CanvasTexture } {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;

  const b = document.createElement('canvas');
  b.width = s;
  b.height = s;
  const bCtx = b.getContext('2d')!;

  ctx.fillStyle = `rgb(${Math.max(15, baseRgb[0] - 32)}, ${Math.max(15, baseRgb[1] - 32)}, ${Math.max(15, baseRgb[2] - 32)})`;
  ctx.fillRect(0, 0, s, s);
  bCtx.fillStyle = '#282828';
  bCtx.fillRect(0, 0, s, s);

  const rows = 4;
  const rowH = s / rows;
  for (let r = 0; r < rows; r++) {
    const cols = 4;
    const colW = s / cols;
    const offset = (r % 2) * (colW * 0.5);
    for (let col = -1; col <= cols; col++) {
      const bx = col * colW + offset + 3;
      const by = r * rowH + 3;
      const bw = colW - 6;
      const bh = rowH - 6;
      const shade = Math.round((hash2d(r * 7 + col, col * 11 + r) - 0.5) * 28);
      const rCol = Math.max(25, Math.min(235, baseRgb[0] + shade));
      const gCol = Math.max(25, Math.min(235, baseRgb[1] + shade));
      const bCol = Math.max(25, Math.min(235, baseRgb[2] + shade));
      ctx.fillStyle = `rgb(${rCol}, ${gCol}, ${bCol})`;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 5);
      ctx.fill();

      const bVal = 175 + Math.round(shade * 1.1);
      bCtx.fillStyle = `rgb(${bVal}, ${bVal}, ${bVal})`;
      bCtx.beginPath();
      bCtx.roundRect(bx, by, bw, bh, 5);
      bCtx.fill();
    }
  }

  // Add subtle stone porosity grain + synthesize normal & roughness arrays
  const cImg = ctx.getImageData(0, 0, s, s);
  const bImg = bCtx.getImageData(0, 0, s, s);
  const heights = new Float32Array(s * s);
  const roughs = new Float32Array(s * s);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const i = y * s + x;
      const idx = i * 4;
      const grain = (fbmTileable(x, y, s, 3, 10) - 0.5) * 26;
      cImg.data[idx] = Math.min(255, Math.max(0, cImg.data[idx] + grain));
      cImg.data[idx + 1] = Math.min(255, Math.max(0, cImg.data[idx + 1] + grain));
      cImg.data[idx + 2] = Math.min(255, Math.max(0, cImg.data[idx + 2] + grain));
      const hVal = THREE.MathUtils.clamp((bImg.data[idx] + grain * 1.3) / 255, 0, 1);
      heights[i] = hVal;
      roughs[i] = hVal < 0.35 ? 0.94 : 0.72 + (1 - hVal) * 0.16;
    }
  }
  ctx.putImageData(cImg, 0, 0);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  map.anisotropy = anisotropy;

  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(repeatX, repeatY);
  bumpMap.anisotropy = anisotropy;

  const normalMap = createNormalMapFromHeight(heights, s, 3.0, anisotropy, repeatX, repeatY);
  const roughnessMap = createRoughnessTextureFromData(roughs, s, anisotropy, repeatX, repeatY);

  return { map, bumpMap, normalMap, roughnessMap };
}

export function createSandstoneStrataTextures(
  anisotropy = 4,
  repeatX = 6,
  repeatY = 6
): PBRTextureSet & { bumpMap: THREE.CanvasTexture } {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;

  const b = document.createElement('canvas');
  b.width = s;
  b.height = s;
  const bCtx = b.getContext('2d')!;

  const cImg = ctx.createImageData(s, s);
  const bImg = bCtx.createImageData(s, s);
  const heights = new Float32Array(s * s);
  const roughs = new Float32Array(s * s);

  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const i = y * s + x;
      const idx = i * 4;
      const u = (x / s) * Math.PI * 2;
      const v = (y / s) * Math.PI * 2;
      const n = fbmTileable(x, y, s, 3, 6);
      const ripple = Math.sin(v * 7 + Math.sin(u * 2) * 1.4 + n * 2.2) * 11 + Math.cos(u * 3 - v * 2) * 5;
      const grit = (hash2d(x, y) - 0.5) * 14;
      cImg.data[idx] = Math.max(90, Math.min(242, 208 + ripple + grit));
      cImg.data[idx + 1] = Math.max(60, Math.min(210, 140 + ripple * 0.8 + grit));
      cImg.data[idx + 2] = Math.max(40, Math.min(170, 90 + ripple * 0.5 + grit));
      cImg.data[idx + 3] = 255;

      const bv = Math.max(35, Math.min(230, 128 + ripple * 4.8 + grit * 2));
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;

      heights[i] = bv / 255;
      roughs[i] = 0.78 + (1 - heights[i]) * 0.16;
    }
  }
  ctx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  map.anisotropy = anisotropy;

  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(repeatX, repeatY);
  bumpMap.anisotropy = anisotropy;

  const normalMap = createNormalMapFromHeight(heights, s, 2.7, anisotropy, repeatX, repeatY);
  const roughnessMap = createRoughnessTextureFromData(roughs, s, anisotropy, repeatX, repeatY);

  return { map, bumpMap, normalMap, roughnessMap };
}

export function createCorduroySnowTextures(
  anisotropy = 4,
  repeatX = 8,
  repeatY = 18
): PBRTextureSet & { bumpMap: THREE.CanvasTexture } {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;

  const b = document.createElement('canvas');
  b.width = s;
  b.height = s;
  const bCtx = b.getContext('2d')!;

  const cImg = ctx.createImageData(s, s);
  const bImg = bCtx.createImageData(s, s);
  const heights = new Float32Array(s * s);
  const roughs = new Float32Array(s * s);

  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const i = y * s + x;
      const idx = i * 4;
      const rib = Math.sin((x / s) * Math.PI * 32) * 8;
      const drift = (fbmTileable(x, y, s, 3, 5) - 0.5) * 14;
      const isCrystal = hash2d(x * 1.7, y * 1.3) > 0.982;
      const sparkle = isCrystal ? 20 : (hash2d(x, y) - 0.5) * 6;
      cImg.data[idx] = Math.max(200, Math.min(255, 232 + rib * 0.4 + drift * 0.5 + sparkle));
      cImg.data[idx + 1] = Math.max(215, Math.min(255, 242 + rib * 0.35 + drift * 0.4 + sparkle));
      cImg.data[idx + 2] = Math.max(225, Math.min(255, 252 + rib * 0.25 + drift * 0.3 + sparkle));
      cImg.data[idx + 3] = 255;

      const bv = Math.max(40, Math.min(240, 128 + rib * 7 + drift * 2));
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;

      heights[i] = bv / 255;
      roughs[i] = isCrystal ? 0.14 : 0.46 + (1 - heights[i]) * 0.24;
    }
  }
  ctx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  map.anisotropy = anisotropy;

  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(repeatX, repeatY);
  bumpMap.anisotropy = anisotropy;

  const normalMap = createNormalMapFromHeight(heights, s, 2.3, anisotropy, repeatX, repeatY);
  const roughnessMap = createRoughnessTextureFromData(roughs, s, anisotropy, repeatX, repeatY);

  return { map, bumpMap, normalMap, roughnessMap };
}

export function createFeltBilliardTextures(
  anisotropy = 4,
  repeatX = 4,
  repeatY = 8
): PBRTextureSet & { bumpMap: THREE.CanvasTexture } {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;

  const b = document.createElement('canvas');
  b.width = s;
  b.height = s;
  const bCtx = b.getContext('2d')!;

  const cImg = ctx.createImageData(s, s);
  const bImg = bCtx.createImageData(s, s);
  const heights = new Float32Array(s * s);
  const roughs = new Float32Array(s * s);

  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const i = y * s + x;
      const idx = i * 4;
      const weave = ((x + y) % 4 === 0 ? 3 : -2) + (hash2d(x, y) - 0.5) * 9;
      cImg.data[idx] = Math.max(8, Math.min(42, 16 + weave));
      cImg.data[idx + 1] = Math.max(70, Math.min(145, 110 + weave * 1.3));
      cImg.data[idx + 2] = Math.max(45, Math.min(100, 74 + weave));
      cImg.data[idx + 3] = 255;

      const bv = Math.max(70, Math.min(200, 128 + weave * 4));
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;

      heights[i] = bv / 255;
      roughs[i] = 0.88 + (hash2d(x, y) - 0.5) * 0.08;
    }
  }
  ctx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  map.anisotropy = anisotropy;

  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(repeatX, repeatY);
  bumpMap.anisotropy = anisotropy;

  const normalMap = createNormalMapFromHeight(heights, s, 1.5, anisotropy, repeatX, repeatY);
  const roughnessMap = createRoughnessTextureFromData(roughs, s, anisotropy, repeatX, repeatY);

  return { map, bumpMap, normalMap, roughnessMap };
}

export function createMapleLaneTextures(anisotropy = 4): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 1024;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const b = document.createElement('canvas');
  b.width = w;
  b.height = h;
  const bCtx = b.getContext('2d')!;

  // 39 maple planks across lane width
  const boards = 39;
  const bw = w / boards;
  for (let i = 0; i < boards; i++) {
    const tone = ((i * 17) % 5) - 2;
    ctx.fillStyle = `rgb(${214 + tone * 6}, ${166 + tone * 5}, ${106 + tone * 4})`;
    ctx.fillRect(i * bw, 0, bw, h);
    ctx.fillStyle = 'rgba(110, 62, 24, 0.28)';
    ctx.fillRect(i * bw, 0, 1.2, h);

    bCtx.fillStyle = `rgb(${155 + tone * 12}, ${155 + tone * 12}, ${155 + tone * 12})`;
    bCtx.fillRect(i * bw + 1, 0, bw - 1, h);
    bCtx.fillStyle = '#484848';
    bCtx.fillRect(i * bw, 0, 1.5, h);
  }

  // Plank end-butt seams staggered along lane length
  ctx.fillStyle = 'rgba(92, 50, 18, 0.22)';
  bCtx.fillStyle = '#555555';
  for (let i = 0; i < boards; i++) {
    const offset = ((i * 73) % 160);
    for (let y = offset; y < h; y += 170) {
      ctx.fillRect(i * bw, y, bw, 1.5);
      bCtx.fillRect(i * bw, y, bw, 1.5);
    }
  }

  // Approach guide dots & dark-amber target chevrons (arrows)
  ctx.fillStyle = '#3b200d';
  const arrowBoardIndices = [4, 9, 14, 19, 24, 29, 34];
  for (let k = 0; k < arrowBoardIndices.length; k++) {
    const idx = arrowBoardIndices[k];
    const cx = (idx + 0.5) * bw;
    const distFromCenter = Math.abs(k - 3);
    const ay = 640 - distFromCenter * 22;
    ctx.beginPath();
    ctx.moveTo(cx, ay - 28);
    ctx.lineTo(cx + 8, ay + 6);
    ctx.lineTo(cx, ay - 2);
    ctx.lineTo(cx - 8, ay + 6);
    ctx.closePath();
    ctx.fill();

    // Approach dots near foul line
    ctx.beginPath();
    ctx.arc(cx, 855, 4.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Crisp black/crimson foul line near approach
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 895, w, 10);
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(0, 905, w, 4);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;

  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.anisotropy = anisotropy;

  return { map, bumpMap };
}
