import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

let cachedIsSoftwareGl: boolean | null = null;

export function detectSoftwareGl(): boolean {
  if (cachedIsSoftwareGl !== null) return cachedIsSoftwareGl;
  if (typeof document === 'undefined') {
    cachedIsSoftwareGl = true;
    return true;
  }
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) {
      cachedIsSoftwareGl = true;
      return true;
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    cachedIsSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    cachedIsSoftwareGl = true;
  }
  return cachedIsSoftwareGl;
}

export type EnvironmentTheme =
  | 'studio'
  | 'sunset'
  | 'coastal'
  | 'neon'
  | 'warm-parlor'
  | 'space'
  | 'snow'
  | 'canyon';

function createThemedEnvironmentScene(theme: EnvironmentTheme): THREE.Scene {
  if (theme === 'studio') {
    return new RoomEnvironment();
  }

  const envScene = new THREE.Scene();

  const palettes: Record<
    Exclude<EnvironmentTheme, 'studio'>,
    { bg: number; zenith: number; ground: number; key: number; fill: number; rim: number }
  > = {
    sunset: { bg: 0x3b2640, zenith: 0x6f4b82, ground: 0x4b2a18, key: 0xffb66b, fill: 0xf472b6, rim: 0x60a5fa },
    coastal: { bg: 0x4895d6, zenith: 0x1e60a8, ground: 0x265952, key: 0xfff5d6, fill: 0x7dd3fc, rim: 0x38bdf8 },
    neon: { bg: 0x0b1026, zenith: 0x16123b, ground: 0x070a18, key: 0x38bdf8, fill: 0xf43f5e, rim: 0xa855f7 },
    'warm-parlor': { bg: 0x231710, zenith: 0x3c2719, ground: 0x1c2b22, key: 0xffdfa8, fill: 0xf59e0b, rim: 0x34d399 },
    space: { bg: 0x060a18, zenith: 0x0f1a3d, ground: 0x03050d, key: 0xe0f2fe, fill: 0x6366f1, rim: 0xf97316 },
    snow: { bg: 0x8dc2eb, zenith: 0x3b82c6, ground: 0xcbe4f7, key: 0xfff8e6, fill: 0x93c5fd, rim: 0xe0f2fe },
    canyon: { bg: 0x9e5f3b, zenith: 0x3a6f9e, ground: 0x70391f, key: 0xffe4b5, fill: 0xfb923c, rim: 0xfacc15 },
  };

  const p = palettes[theme];
  envScene.background = new THREE.Color(p.bg);

  // Soft hemispherical ambient box calibrated for rich shadow contrast
  const hemi = new THREE.HemisphereLight(p.zenith, p.ground, 0.85);
  envScene.add(hemi);

  // Sculpted reflection light panels for glossy / metallic specular highlights
  const panelGeo = new THREE.PlaneGeometry(14, 7);
  const keyPanel = new THREE.Mesh(
    panelGeo,
    new THREE.MeshBasicMaterial({ color: p.key, side: THREE.DoubleSide })
  );
  keyPanel.position.set(12, 13, 10);
  keyPanel.lookAt(0, 0, 0);
  envScene.add(keyPanel);

  const fillPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 6),
    new THREE.MeshBasicMaterial({ color: p.fill, side: THREE.DoubleSide })
  );
  fillPanel.position.set(-14, 8, 6);
  fillPanel.lookAt(0, 0, 0);
  envScene.add(fillPanel);

  const rimPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 4.5),
    new THREE.MeshBasicMaterial({ color: p.rim, side: THREE.DoubleSide })
  );
  rimPanel.position.set(0, 6, -15);
  rimPanel.lookAt(0, 0, 0);
  envScene.add(rimPanel);

  const overheadColor = new THREE.Color(p.key).multiplyScalar(0.65);
  const overheadStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 3.6),
    new THREE.MeshBasicMaterial({ color: overheadColor, side: THREE.DoubleSide })
  );
  overheadStrip.position.set(0, 16, 0);
  overheadStrip.rotation.x = Math.PI * 0.5;
  envScene.add(overheadStrip);

  const groundPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(36, 36),
    new THREE.MeshBasicMaterial({ color: p.ground, side: THREE.DoubleSide })
  );
  groundPlane.position.set(0, -10, 0);
  groundPlane.rotation.x = -Math.PI * 0.5;
  envScene.add(groundPlane);

  return envScene;
}

export interface BloomOptions {
  strength?: number;
  radius?: number;
  threshold?: number;
}

export interface StudioContext {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  isSoftwareGl: boolean;
  maxAnisotropy: number;
  composer: EffectComposer | null;
  render: (camera: THREE.Camera, customScene?: THREE.Scene) => void;
  startLoop: (onTick: (dt: number, elapsed: number) => void) => () => void;
  createOnDemandController: (onTick: (dt: number, elapsed: number) => boolean) => {
    requestRender: () => void;
    dispose: () => void;
  };
  resize: (width: number, height: number, camera: THREE.PerspectiveCamera | THREE.OrthographicCamera) => void;
  dispose: () => void;
}

export function createStudioScene(
  mountEl: HTMLElement,
  options: {
    backgroundColor: number;
    fogColor?: number;
    fogNear?: number;
    fogFar?: number;
    fogExp2?: number;
    exposure?: number;
    envTheme?: EnvironmentTheme;
    envIntensity?: number;
    bloom?: boolean | BloomOptions;
    shadows?: boolean;
  }
): StudioContext {
  const isSoftwareGl = detectSoftwareGl();

  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = options.exposure ?? 1.12;
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = options.shadows !== false && !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.touchAction = 'none';

  mountEl.innerHTML = '';
  mountEl.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(options.backgroundColor);
  if (options.fogColor !== undefined) {
    if (options.fogExp2 !== undefined) {
      scene.fog = new THREE.FogExp2(options.fogColor, options.fogExp2);
    } else {
      scene.fog = new THREE.Fog(options.fogColor, options.fogNear ?? 35, options.fogFar ?? 160);
    }
  }

  // Zero-dependency procedural themed PBR environment map
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const envScene = createThemedEnvironmentScene(options.envTheme ?? 'studio');
  const envTex = pmremGenerator.fromScene(envScene, 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = options.envIntensity ?? 0.68;
  disposeObject3D(envScene);
  if (typeof (envScene as { dispose?: () => void }).dispose === 'function') {
    (envScene as { dispose: () => void }).dispose();
  }
  pmremGenerator.dispose();

  const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1);

  // HDR Bloom post-processing pipeline on hardware GPUs
  let composer: EffectComposer | null = null;
  let renderPass: RenderPass | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  let composerRT: THREE.WebGLRenderTarget | null = null;
  const bloomOpt = options.bloom;
  const enableBloom = !isSoftwareGl && bloomOpt !== false;
  if (enableBloom) {
    const initW = Math.max(1, mountEl.clientWidth || 800);
    const initH = Math.max(1, mountEl.clientHeight || 600);
    composerRT = new THREE.WebGLRenderTarget(initW, initH, {
      type: THREE.HalfFloatType,
      samples: 2,
    });
    composer = new EffectComposer(renderer, composerRT);
    composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderPass = new RenderPass(scene, new THREE.PerspectiveCamera());
    composer.addPass(renderPass);

    const bConf = typeof bloomOpt === 'object' ? bloomOpt : {};
    bloomPass = new UnrealBloomPass(
      new THREE.Vector2(initW, initH),
      bConf.strength ?? 0.34,
      bConf.radius ?? 0.42,
      bConf.threshold ?? 0.88
    );
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());
  }

  let contextLost = false;
  const onContextLost = (e: Event) => {
    e.preventDefault();
    contextLost = true;
  };
  const onContextRestored = () => {
    contextLost = false;
  };
  renderer.domElement.addEventListener('webglcontextlost', onContextLost);
  renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

  const render = (camera: THREE.Camera, customScene?: THREE.Scene) => {
    if (contextLost) return;
    if (composer && renderPass && (!customScene || customScene === scene)) {
      renderPass.camera = camera;
      composer.render();
    } else {
      renderer.render(customScene ?? scene, camera);
    }
  };

  const resize = (
    width: number,
    height: number,
    camera: THREE.PerspectiveCamera | THREE.OrthographicCamera
  ) => {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    renderer.setSize(w, h, false);
    if (composer) {
      composer.setSize(w, h);
    }
    if (bloomPass) {
      bloomPass.resolution.set(w, h);
    }
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    } else {
      const aspect = w / h;
      const halfH = (camera.top - camera.bottom) * 0.5;
      camera.left = -halfH * aspect;
      camera.right = halfH * aspect;
      camera.updateProjectionMatrix();
    }
  };

  function afterDraw(onDone: () => void, setTimer: (id: number) => void, isDisposed: () => boolean) {
    try {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (gl && typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (isDisposed()) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            setTimer(window.setTimeout(poll, 5));
          } else {
            if (sync) gl.deleteSync(sync);
            setTimer(window.setTimeout(onDone, 80));
          }
        };
        setTimer(window.setTimeout(poll, 5));
        return;
      }
    } catch {
      // Fallback if fenceSync unavailable
    }
    setTimer(window.setTimeout(onDone, 80));
  }

  const startLoop = (onTick: (dt: number, elapsed: number) => void) => {
    let rafId = 0;
    let timerId = 0;
    let stopped = false;
    let last = performance.now();
    const start = last;

    const tick = () => {
      if (stopped) return;
      const now = performance.now();
      const dt = Math.min(Math.max((now - last) / 1000, 0), 0.05);
      last = now;
      if (!contextLost) {
        onTick(dt, (now - start) / 1000);
      }
      if (stopped) return;
      if (isSoftwareGl) {
        afterDraw(tick, (id) => { timerId = id; }, () => stopped);
      } else {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      stopped = true;
      cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
    };
  };

  const createOnDemandController = (onTick: (dt: number, elapsed: number) => boolean) => {
    let rafId = 0;
    let timerId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let stopped = false;
    let last = performance.now();
    const start = last;

    const requestRender = () => {
      if (stopped) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      rafId = requestAnimationFrame(() => {
        if (stopped) return;
        renderDirty = false;
        const now = performance.now();
        const dt = Math.min(Math.max((now - last) / 1000, 0.001), 0.05);
        last = now;
        const keepGoing = contextLost ? false : onTick(dt, (now - start) / 1000);

        const done = () => {
          renderBusy = false;
          if (!stopped && (renderDirty || keepGoing)) {
            requestRender();
          }
        };

        if (isSoftwareGl) {
          afterDraw(done, (id) => { timerId = id; }, () => stopped);
        } else {
          done();
        }
      });
    };

    return {
      requestRender,
      dispose: () => {
        stopped = true;
        cancelAnimationFrame(rafId);
        window.clearTimeout(timerId);
      },
    };
  };

  const dispose = () => {
    renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
    renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
    composer?.dispose();
    composerRT?.dispose();
    envTex.dispose();
    disposeObject3D(scene);
    renderer.dispose();
    if (renderer.domElement.parentNode === mountEl) {
      mountEl.removeChild(renderer.domElement);
    }
  };

  return {
    renderer,
    scene,
    isSoftwareGl,
    maxAnisotropy,
    composer,
    render,
    startLoop,
    createOnDemandController,
    resize,
    dispose,
  };
}

export function createRoundedBoxShape(w: number, h: number, r: number): THREE.Shape {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const radius = Math.min(r, hw * 0.9, hh * 0.9);
  const shape = new THREE.Shape();
  shape.moveTo(-hw + radius, -hh);
  shape.lineTo(hw - radius, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + radius);
  shape.lineTo(hw, hh - radius);
  shape.quadraticCurveTo(hw, hh, hw - radius, hh);
  shape.lineTo(-hw + radius, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - radius);
  shape.lineTo(-hw, -hh + radius);
  shape.quadraticCurveTo(-hw, -hh, -hw + radius, -hh);
  return shape;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.58)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.24)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createProceduralSurfaceBump(size = 256): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 112 + Math.floor(Math.random() * 34);
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function disposeObject3D(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) geometries.add(mesh.geometry);
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      mats.forEach((m) => {
        materials.add(m);
        const rec = m as unknown as Record<string, unknown>;
        for (const key of Object.keys(rec)) {
          const val = rec[key];
          if (val instanceof THREE.Texture) {
            textures.add(val);
          }
        }
      });
    }
  });

  textures.forEach((t) => t.dispose());
  materials.forEach((m) => m.dispose());
  geometries.forEach((g) => g.dispose());
}
