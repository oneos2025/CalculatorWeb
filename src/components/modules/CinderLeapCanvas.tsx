import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  CINDER_HEIGHT,
  CINDER_WIDTH,
  CinderLeapState,
  createCinderLeapState,
  stepCinderLeap,
} from '../../engines/cinder-leap/engine';
import { soundEngine } from '../../utils/audio';
import {
  getActiveModifierTempoScale,
  loadProgression,
  subscribeProgression,
} from '../../utils/progression';
import { createSkyGradientDome, createStoneMasonryTextures } from '../../utils/threeMaterials';
import { createBeveledBox, createMountainRing, updateShaderTime } from '../../utils/threePrimitives';
import { createContactShadowTexture, createStudioScene } from '../../utils/threeSetup';
import { RunOutcome, ShellPhase } from '../ModuleShell';
import { StagePackBar } from '../StagePackBar';

interface CinderLeapCanvasProps {
  phase: ShellPhase;
  runId: number;
  touchControls: boolean;
  onSessionEnd: (outcome: RunOutcome) => void;
}

const S = 0.04; // 1200x720 -> 48 x 28.8 world units
const MAX_PLATFORMS = 12;
const MAX_EMBERS = 24;
const MAX_SPARKS = 140;
const TOWER_COUNT = 9;
const TOWER_SPACING = 11.5;

const _dummy = new THREE.Object3D();
const _sparkColor = new THREE.Color();

function toWorldX(x: number): number {
  return (x - CINDER_WIDTH * 0.5) * S;
}

function toWorldY(y: number): number {
  return (CINDER_HEIGHT * 0.5 - y) * S;
}

function createFacadeTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#1f2839';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle brick courses
  ctx.fillStyle = '#182030';
  for (let row = 0; row < 16; row++) {
    const y = row * 16;
    ctx.fillRect(0, y, 256, 2);
    const offset = (row % 2) * 16;
    for (let col = 0; col < 9; col++) {
      ctx.fillRect(col * 32 + offset, y, 2, 16);
    }
  }

  // Warm arched window bays
  for (let wx = 28; wx < 240; wx += 74) {
    for (let wy = 28; wy < 220; wy += 90) {
      ctx.fillStyle = '#0f141f';
      ctx.fillRect(wx, wy, 26, 40);
      ctx.fillStyle = ((wx + wy) % 3 === 0) ? 'rgba(251, 191, 36, 0.34)' : 'rgba(251, 146, 60, 0.16)';
      ctx.fillRect(wx + 4, wy + 4, 18, 32);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

interface PlatformSlot {
  group: THREE.Group;
  body: THREE.Mesh;
  cornice: THREE.Mesh;
  trim: THREE.Mesh;
  windowGroup: THREE.Group;
  lampGroup: THREE.Group;
  chimneyGroup: THREE.Group;
  chimneyIntact: THREE.Group;
  chimneyRubble: THREE.Group;
  smokeGroup: THREE.Group;
  updraftGroup: THREE.Group;
}

interface EmberSlot {
  group: THREE.Group;
  core: THREE.Mesh;
  ring: THREE.Mesh;
  outerRing: THREE.Mesh;
}

export function CinderLeapCanvas({ phase, runId, touchControls: showTouch, onSessionEnd }: CinderLeapCanvasProps) {
  const mountRef = useRef<HTMLDivElement>(null);

  const scoreRef = useRef<HTMLSpanElement>(null);
  const distRef = useRef<HTMLSpanElement>(null);
  const comboRef = useRef<HTMLSpanElement>(null);
  const dashStateRef = useRef<HTMLSpanElement>(null);
  const calloutRef = useRef<HTMLDivElement>(null);
  const calloutTimerRef = useRef(0);
  const [hearts, setHearts] = useState(3);
  const [studioXp, setStudioXp] = useState(() => loadProgression().xp);
  const [packId, setPackId] = useState<'default' | 'master'>('default');
  const packRef = useRef<'default' | 'master'>('default');
  packRef.current = packId;
  const masterUnlocked = studioXp >= 400;

  useEffect(() => {
    return subscribeProgression((p) => setStudioXp(p.xp));
  }, []);

  const phaseRef = useRef<ShellPhase>(phase);
  phaseRef.current = phase;

  const onSessionEndRef = useRef(onSessionEnd);
  onSessionEndRef.current = onSessionEnd;

  const stateRef = useRef<CinderLeapState>(createCinderLeapState());
  const jumpHeldRef = useRef(false);
  const jumpJustPressedRef = useRef(false);
  const jumpJustReleasedRef = useRef(false);
  const dashJustPressedRef = useRef(false);
  const fastFallHeldRef = useRef(false);
  const lastHeartsRef = useRef(3);
  const reportedRef = useRef(false);

  useEffect(() => {
    stateRef.current = createCinderLeapState();
    lastHeartsRef.current = 3;
    setHearts(3);
    reportedRef.current = false;
    jumpHeldRef.current = false;
    jumpJustPressedRef.current = false;
    jumpJustReleasedRef.current = false;
    dashJustPressedRef.current = false;
    fastFallHeldRef.current = false;
    calloutTimerRef.current = 0;
  }, [runId]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const isMaster = packRef.current === 'master' && loadProgression().xp >= 400;

    const studio = createStudioScene(mount, {
      backgroundColor: isMaster ? 0x16090e : 0x111726,
      fogColor: isMaster ? 0x3b1219 : 0x1e1d36,
      fogExp2: isMaster ? 0.0072 : 0.0068,
      exposure: isMaster ? 1.22 : 1.15,
      envTheme: 'sunset',
      bloom: {
        strength: isMaster ? 0.54 : 0.4,
        radius: 0.45,
        threshold: isMaster ? 0.78 : 0.84,
      },
    });
    const { scene, renderer, maxAnisotropy } = studio;
    renderer.domElement.setAttribute('data-testid', 'cinder-leap-canvas');

    const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.5, 480);
    camera.position.set(-2.5, 3.2, 34.5);
    camera.lookAt(1.5, 0.6, 0);

    // Dusk / Caldera lighting
    const hemi = new THREE.HemisphereLight(
      isMaster ? 0xfda4af : 0xc7d2fe,
      isMaster ? 0x3b1109 : 0x422a22,
      isMaster ? 0.92 : 0.98
    );
    scene.add(hemi);

    const sunLight = new THREE.DirectionalLight(isMaster ? 0xfb923c : 0xffb570, isMaster ? 2.6 : 2.35);
    sunLight.position.set(22, 26, 22);
    if (!studio.isSoftwareGl) {
      sunLight.castShadow = true;
      sunLight.shadow.mapSize.set(1024, 1024);
      sunLight.shadow.camera.near = 2;
      sunLight.shadow.camera.far = 90;
      sunLight.shadow.camera.left = -28;
      sunLight.shadow.camera.right = 28;
      sunLight.shadow.camera.top = 20;
      sunLight.shadow.camera.bottom = -20;
      sunLight.shadow.bias = -0.0005;
    }
    scene.add(sunLight);

    const rimLight = new THREE.DirectionalLight(isMaster ? 0x22d3ee : 0x7dd3fc, isMaster ? 1.15 : 0.82);
    rimLight.position.set(-18, 10, -14);
    scene.add(rimLight);

    // Atmospheric twilight / caldera sky dome — single iconic celestial body per pack
    const skyDome = createSkyGradientDome(
      isMaster ? '#12050d' : '#070b1c',
      isMaster ? '#4c111d' : '#1a234d',
      isMaster ? '#c2410c' : '#3c3a75',
      {
        sunDir: isMaster ? [0.5, 0.18, -0.84] : [0, -1, 0],
        sunColor: isMaster ? 0xfef08a : 0x7dd3fc,
        cloudDensity: isMaster ? 0.5 : 0.42,
        starDensity: isMaster ? 0.68 : 0.72,
        radius: 210,
      }
    );
    scene.add(skyDome);

    const distantPeaks = createMountainRing({
      innerRadius: 72,
      outerRadius: 155,
      height: 28,
      seed: 4.1,
      baseColor: isMaster ? 0x260d14 : 0x10172a,
      midColor: isMaster ? 0x451a1c : 0x1e2947,
      peakColor: isMaster ? 0x9a3412 : 0x3b4973,
      snowLine: 0.9,
    });
    distantPeaks.position.y = -18;
    scene.add(distantPeaks);

    const skyGroup = new THREE.Group();
    const moonShape = new THREE.Shape();
    moonShape.absarc(0, 0, 2.5, Math.PI * 0.35, -Math.PI * 0.35, true);
    moonShape.absarc(0.95, 0.35, 2.15, -Math.PI * 0.42, Math.PI * 0.42, false);
    const moonMesh = new THREE.Mesh(
      new THREE.ShapeGeometry(moonShape, 24),
      new THREE.MeshBasicMaterial({ color: 0xfef3c7, fog: false, side: THREE.DoubleSide })
    );
    moonMesh.position.set(18.5, 11.8, -52);
    moonMesh.visible = !isMaster;
    skyGroup.add(moonMesh);
    scene.add(skyGroup);

    // Soft Vertical-Gradient Mist Sheet behind towers (zero hard rectangular horizon edge!)
    const mistCanvas = document.createElement('canvas');
    mistCanvas.width = 16;
    mistCanvas.height = 128;
    const mCtx = mistCanvas.getContext('2d')!;
    const mGrad = mCtx.createLinearGradient(0, 0, 0, 128);
    mGrad.addColorStop(0, 'rgba(0,0,0,0)');
    mGrad.addColorStop(0.48, isMaster ? 'rgba(234,88,12,0.22)' : 'rgba(67,56,202,0.16)');
    mGrad.addColorStop(1, isMaster ? 'rgba(194,65,12,0.58)' : 'rgba(30,27,75,0.55)');
    mCtx.fillStyle = mGrad;
    mCtx.fillRect(0, 0, 16, 128);
    const mistTex = new THREE.CanvasTexture(mistCanvas);
    mistTex.colorSpace = THREE.SRGBColorSpace;
    const abyssMat = new THREE.MeshBasicMaterial({
      map: mistTex,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      fog: false,
    });
    const abyssPlane = new THREE.Mesh(new THREE.PlaneGeometry(180, 26), abyssMat);
    abyssPlane.position.set(0, -6.5, -15.5);
    scene.add(abyssPlane);

    // PBR Stone & Brick textures
    const gothicStonePbr = createStoneMasonryTextures(maxAnisotropy, 3, 2, [58, 66, 84]);
    const slateRoofPbr = createStoneMasonryTextures(maxAnisotropy, 4, 2, [74, 82, 98]);
    const brickPbr = createStoneMasonryTextures(maxAnisotropy, 2, 2, [148, 56, 48]);

    // Parallax Gothic Spire Towers (atmospheric midnight slate / volcanic basalt with warm recessed bays)
    const towerMat = new THREE.MeshStandardMaterial({
      map: gothicStonePbr.map,
      normalMap: gothicStonePbr.normalMap,
      roughnessMap: gothicStonePbr.roughnessMap,
      color: isMaster ? 0x3b1f27 : 0x262f49,
      roughness: 0.88,
      metalness: 0.08,
    });
    const spireMat = new THREE.MeshStandardMaterial({
      color: isMaster ? 0x451a24 : 0x2b3654,
      roughness: 0.72,
      metalness: 0.18,
    });
    const winMat = new THREE.MeshStandardMaterial({
      color: isMaster ? 0xfdba74 : 0xfde68a,
      emissive: isMaster ? 0xea580c : 0xd97706,
      emissiveIntensity: isMaster ? 1.15 : 0.82,
    });
    const winArchGeo = new THREE.CapsuleGeometry(0.18, 0.62, 4, 8);
    const towers: { group: THREE.Group; baseIdx: number }[] = [];

    for (let i = 0; i < TOWER_COUNT; i++) {
      const tg = new THREE.Group();
      const bh = 16 + ((i * 7) % 11);
      const bw = 5.4 + (i % 2) * 1.4;
      const body = new THREE.Mesh(createBeveledBox(bw, bh, 4.5, 0.24, 2), towerMat);
      body.position.y = -18 + bh * 0.5;
      const corniceCap = new THREE.Mesh(createBeveledBox(bw + 0.48, 0.62, 4.9, 0.12, 2), spireMat);
      corniceCap.position.y = -18 + bh;
      tg.add(body, corniceCap);

      if (i % 2 === 0) {
        const spire = new THREE.Mesh(new THREE.ConeGeometry(bw * 0.48, 6.2, 8), spireMat);
        spire.position.y = -18 + bh + 3.2;
        tg.add(spire);
      }

      for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 2; col++) {
          if ((i + row + col) % 4 === 0) continue;
          const pane = new THREE.Mesh(winArchGeo, winMat);
          pane.scale.z = 0.28;
          pane.position.set((col - 0.5) * 1.6, -18 + bh - 2.0 - row * 2.1, 2.28);
          tg.add(pane);
        }
      }

      tg.position.z = -18 - (i % 3) * 5;
      scene.add(tg);
      towers.push({ group: tg, baseIdx: i });
    }

    // Rooftop Platform Pool with crisp gothic stone masonry + real 3D warm arched windows
    const facadeTex = createFacadeTexture(maxAnisotropy);
    facadeTex.repeat.set(3, 1);
    const buildingMat = new THREE.MeshStandardMaterial({
      map: gothicStonePbr.map,
      normalMap: gothicStonePbr.normalMap,
      roughnessMap: gothicStonePbr.roughnessMap,
      color: isMaster ? 0x5c2f32 : 0x3f4c66,
      roughness: 0.86,
      metalness: 0.06,
      envMapIntensity: 0.24,
    });
    const corniceMat = new THREE.MeshStandardMaterial({
      map: slateRoofPbr.map,
      normalMap: slateRoofPbr.normalMap,
      roughnessMap: slateRoofPbr.roughnessMap,
      color: isMaster ? 0x6b312a : 0x526178,
      roughness: 0.88,
      metalness: 0.05,
      envMapIntensity: 0.2,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      map: slateRoofPbr.map,
      normalMap: slateRoofPbr.normalMap,
      roughnessMap: slateRoofPbr.roughnessMap,
      color: isMaster ? 0x9a3412 : 0x3b485e,
      roughness: 0.92,
      metalness: 0.04,
      envMapIntensity: 0.14,
    });
    const roofWinFrameMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.8 });
    const roofWinGlowMat = new THREE.MeshBasicMaterial({ color: isMaster ? 0xfb923c : 0xfde68a });
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.42, metalness: 0.74 });
    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: isMaster ? 0xf97316 : 0xfbbf24,
      emissiveIntensity: 1.65,
    });
    const chimneyBrickMat = new THREE.MeshStandardMaterial({
      map: brickPbr.map,
      normalMap: brickPbr.normalMap,
      roughnessMap: brickPbr.roughnessMap,
      roughness: 0.78,
      metalness: 0.08,
    });
    const chimneyRimMat = new THREE.MeshStandardMaterial({
      color: 0xf97316,
      emissive: 0x9a3412,
      emissiveIntensity: 0.8,
      roughness: 0.35,
    });
    const smokeMat = new THREE.MeshBasicMaterial({
      color: isMaster ? 0x7c2d12 : 0x94a3b8,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    const updraftRimMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.35,
      roughness: 0.24,
      metalness: 0.6,
    });
    const updraftWaveMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });

    const unitBevel = createBeveledBox(1, 1, 1, 0.032, 2);
    const chimneyStackGeo = createBeveledBox(1.22, 1.72, 1.22, 0.08, 2);
    const chimneyCrownGeo = createBeveledBox(1.42, 0.26, 1.42, 0.06, 2);
    const chimneyPotGeo = new THREE.CylinderGeometry(0.17, 0.22, 0.46, 12);
    const rubbleGeo = createBeveledBox(0.45, 0.36, 0.48, 0.06, 1);
    const smokePuffGeo = new THREE.SphereGeometry(0.32, 8, 6);
    const roofWinFrameGeo = new THREE.BoxGeometry(0.82, 1.35, 0.14);
    const roofWinGlowGeo = new THREE.CapsuleGeometry(0.24, 0.68, 4, 8);
    const platformSlots: PlatformSlot[] = [];

    for (let i = 0; i < MAX_PLATFORMS; i++) {
      const group = new THREE.Group();
      const body = new THREE.Mesh(unitBevel, buildingMat);
      body.receiveShadow = true;
      const cornice = new THREE.Mesh(unitBevel, corniceMat);
      cornice.receiveShadow = true;
      cornice.castShadow = true;
      const trim = new THREE.Mesh(unitBevel, trimMat);

      const windowGroup = new THREE.Group();
      for (let wi = 0; wi < 12; wi++) {
        const wCell = new THREE.Group();
        const frame = new THREE.Mesh(roofWinFrameGeo, roofWinFrameMat);
        const pane = new THREE.Mesh(roofWinGlowGeo, roofWinGlowMat);
        pane.position.z = 0.06;
        pane.scale.z = 0.22;
        wCell.add(frame, pane);
        wCell.visible = false;
        windowGroup.add(wCell);
      }

      const lampGroup = new THREE.Group();
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 2.5, 10), ironMat);
      post.position.y = 1.25;
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.24, 8), ironMat);
      cap.position.y = 2.68;
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.19, 12, 10), bulbMat);
      bulb.position.y = 2.52;
      lampGroup.add(post, cap, bulb);

      const chimneyGroup = new THREE.Group();
      const chimneyIntact = new THREE.Group();
      const stack = new THREE.Mesh(chimneyStackGeo, chimneyBrickMat);
      stack.position.y = 0.86;
      stack.castShadow = true;
      const crown = new THREE.Mesh(chimneyCrownGeo, chimneyRimMat);
      crown.position.y = 1.76;
      const potL = new THREE.Mesh(chimneyPotGeo, chimneyBrickMat);
      potL.position.set(-0.28, 2.08, 0);
      const potR = new THREE.Mesh(chimneyPotGeo, chimneyBrickMat);
      potR.position.set(0.28, 2.08, 0);
      chimneyIntact.add(stack, crown, potL, potR);

      const smokeGroup = new THREE.Group();
      for (let sp = 0; sp < 3; sp++) {
        const puff = new THREE.Mesh(smokePuffGeo, smokeMat);
        puff.position.set(sp * 0.18, 2.4 + sp * 0.65, 0);
        smokeGroup.add(puff);
      }
      chimneyIntact.add(smokeGroup);

      const chimneyRubble = new THREE.Group();
      for (let rb = 0; rb < 4; rb++) {
        const chunk = new THREE.Mesh(rubbleGeo, chimneyBrickMat);
        chunk.position.set((rb - 1.5) * 0.36, 0.16 + (rb % 2) * 0.1, (rb % 2 === 0 ? -1 : 1) * 0.22);
        chunk.rotation.set(rb * 0.4, rb * 0.9, rb * 0.3);
        chimneyRubble.add(chunk);
      }
      chimneyRubble.visible = false;
      chimneyGroup.add(chimneyIntact, chimneyRubble);

      const updraftGroup = new THREE.Group();
      const ventBase = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.32, 0.22, 18), ironMat);
      ventBase.position.y = 0.11;
      const ventGlow = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.11, 8, 20), updraftRimMat);
      ventGlow.rotation.x = Math.PI * 0.5;
      ventGlow.position.y = 0.22;
      const windRingA = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.05, 8, 20), updraftWaveMat);
      windRingA.rotation.x = Math.PI * 0.5;
      const windRingB = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.04, 8, 20), updraftWaveMat);
      windRingB.rotation.x = Math.PI * 0.5;
      updraftGroup.add(ventBase, ventGlow, windRingA, windRingB);
      updraftGroup.visible = false;

      group.add(body, cornice, trim, windowGroup, lampGroup, chimneyGroup, updraftGroup);
      group.visible = false;
      scene.add(group);
      platformSlots.push({
        group,
        body,
        cornice,
        trim,
        windowGroup,
        lampGroup,
        chimneyGroup,
        chimneyIntact,
        chimneyRubble,
        smokeGroup,
        updraftGroup,
      });
    }

    // Lantern & Golden Phoenix Ember Pool
    const emberMat = new THREE.MeshPhysicalMaterial({
      color: 0xfb923c,
      emissive: 0xea580c,
      emissiveIntensity: 0.95,
      roughness: 0.2,
      clearcoat: 0.8,
    });
    const phoenixMat = new THREE.MeshPhysicalMaterial({
      color: 0xfef08a,
      emissive: 0x06b6d4,
      emissiveIntensity: 1.45,
      roughness: 0.12,
      clearcoat: 1.0,
    });
    const emberCoreGeo = new THREE.OctahedronGeometry(0.42, 0);
    const emberRingGeo = new THREE.TorusGeometry(0.62, 0.055, 8, 20);
    const emberRingMat = new THREE.MeshBasicMaterial({ color: 0xfef3c7, transparent: true, opacity: 0.78 });
    const phoenixRingMat = new THREE.MeshBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 0.9 });

    const emberSlots: EmberSlot[] = [];
    for (let i = 0; i < MAX_EMBERS; i++) {
      const group = new THREE.Group();
      const core = new THREE.Mesh(emberCoreGeo, emberMat);
      const ring = new THREE.Mesh(emberRingGeo, emberRingMat);
      const outerRing = new THREE.Mesh(new THREE.TorusGeometry(0.88, 0.04, 8, 24), phoenixRingMat);
      outerRing.visible = false;
      group.add(core, ring, outerRing);
      group.visible = false;
      scene.add(group);
      emberSlots.push({ group, core, ring, outerRing });
    }

    // Sculpted Billowing Hooded Courier Model (Lathe cloak, curved scarf ribbons, lantern)
    const courierRoot = new THREE.Group();
    const courierScaleGroup = new THREE.Group();
    courierRoot.add(courierScaleGroup);

    const cloakMat = new THREE.MeshPhysicalMaterial({ color: 0xf1f5f9, roughness: 0.42, clearcoat: 0.28 });
    const hoodMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.52 });
    const scarfMat = new THREE.MeshStandardMaterial({
      color: 0xf97316,
      emissive: 0xc2410c,
      emissiveIntensity: 0.65,
      roughness: 0.3,
    });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });

    const cloakPts = [
      new THREE.Vector2(0.58, 0),
      new THREE.Vector2(0.52, 0.28),
      new THREE.Vector2(0.38, 0.72),
      new THREE.Vector2(0.32, 1.1),
      new THREE.Vector2(0.24, 1.28),
      new THREE.Vector2(0, 1.32),
    ];
    const cloakBody = new THREE.Mesh(new THREE.LatheGeometry(cloakPts, 18), cloakMat);
    cloakBody.position.y = 0.28;
    cloakBody.castShadow = true;
    courierScaleGroup.add(cloakBody);

    const hood = new THREE.Mesh(new THREE.SphereGeometry(0.33, 16, 14), hoodMat);
    hood.position.set(0.05, 1.62, 0);
    hood.scale.set(1.08, 1.0, 0.96);
    hood.castShadow = true;
    const cowlTail = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.44, 10), hoodMat);
    cowlTail.rotation.z = Math.PI * 0.62;
    cowlTail.position.set(-0.26, 1.66, 0);
    courierScaleGroup.add(hood, cowlTail);

    const eyes = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.16, 4, 8), eyeMat);
    eyes.rotation.x = Math.PI * 0.5;
    eyes.position.set(0.31, 1.61, 0);
    courierScaleGroup.add(eyes);

    const beltLantern = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), eyeMat);
    beltLantern.position.set(0.32, 0.88, 0.26);
    courierScaleGroup.add(beltLantern);

    // Warm dynamic lantern light illuminating nearby rooftops, chimneys & embers
    const courierLight = new THREE.PointLight(isMaster ? 0xfb923c : 0xfbbf24, isMaster ? 26 : 18, 12, 1.6);
    courierLight.position.set(0.55, 1.05, 0.8);
    courierRoot.add(courierLight);

    // Diegetic Air-Dash Ready Halo orbiting courier waist/shoulders
    const dashHalo = new THREE.Mesh(
      new THREE.TorusGeometry(0.76, 0.036, 8, 28),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.75 })
    );
    dashHalo.rotation.x = Math.PI * 0.5;
    dashHalo.position.y = 0.92;
    courierRoot.add(dashHalo);

    const leftLegPivot = new THREE.Group();
    leftLegPivot.position.set(0, 0.45, -0.15);
    const leftLeg = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.34, 4, 8), cloakMat);
    leftLeg.position.y = -0.22;
    leftLegPivot.add(leftLeg);

    const rightLegPivot = new THREE.Group();
    rightLegPivot.position.set(0, 0.45, 0.15);
    const rightLeg = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.34, 4, 8), cloakMat);
    rightLeg.position.y = -0.22;
    rightLegPivot.add(rightLeg);
    courierScaleGroup.add(leftLegPivot, rightLegPivot);

    // 2-segment tapered ribbon scarf
    const makeScarfGeo = (len: number, h: number) => {
      const sh = new THREE.Shape();
      sh.moveTo(len * 0.5, -h * 0.5);
      sh.quadraticCurveTo(0, -h * 0.8, -len * 0.5, -h * 0.3);
      sh.lineTo(-len * 0.5, h * 0.3);
      sh.quadraticCurveTo(0, h * 0.8, len * 0.5, h * 0.5);
      sh.closePath();
      const g = new THREE.ExtrudeGeometry(sh, {
        depth: 0.16,
        bevelEnabled: true,
        bevelThickness: 0.03,
        bevelSize: 0.03,
        bevelSegments: 2,
      });
      g.center();
      return g;
    };
    const scarfA = new THREE.Mesh(makeScarfGeo(0.76, 0.15), scarfMat);
    scarfA.position.set(-0.48, 1.4, 0);
    const scarfB = new THREE.Mesh(makeScarfGeo(0.68, 0.11), scarfMat);
    scarfB.position.set(-1.02, 1.28, 0);
    courierScaleGroup.add(scarfA, scarfB);
    scene.add(courierRoot);

    // Grounded Contact Shadow
    const shadowTex = createContactShadowTexture();
    const courierShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.4, 1.4),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.72 })
    );
    courierShadow.rotation.x = -Math.PI * 0.5;
    courierShadow.visible = false;
    scene.add(courierShadow);

    // Pooled InstancedMesh Smooth Particles
    const sparkGeo = new THREE.IcosahedronGeometry(0.17, 1);
    const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, MAX_SPARKS);
    sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    sparkMesh.count = 0;
    scene.add(sparkMesh);

    // Subtle drifting twilight embers in the atmosphere
    const moteCount = 38;
    const motePos = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      motePos[i * 3] = (Math.random() - 0.5) * 44;
      motePos[i * 3 + 1] = (Math.random() - 0.35) * 18;
      motePos[i * 3 + 2] = -6 + Math.random() * 14;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
    const moteMat = new THREE.PointsMaterial({
      color: isMaster ? 0xf97316 : 0xfb923c,
      size: isMaster ? 0.22 : 0.16,
      transparent: true,
      opacity: isMaster ? 0.82 : 0.65,
      depthWrite: false,
    });
    const ambientMotes = new THREE.Points(moteGeo, moteMat);
    scene.add(ambientMotes);

    const updateSize = () => {
      studio.resize(mount.clientWidth, mount.clientHeight, camera);
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(mount);

    const onKeyDown = (e: KeyboardEvent) => {
      if (phaseRef.current !== 'active') return;
      const k = e.key.toLowerCase();
      if (k === ' ' || k === 'w' || k === 'arrowup') {
        e.preventDefault();
        if (!jumpHeldRef.current) jumpJustPressedRef.current = true;
        jumpHeldRef.current = true;
      } else if (k === 'shift' || k === 'k' || k === 'x') {
        e.preventDefault();
        dashJustPressedRef.current = true;
      } else if (k === 's' || k === 'arrowdown') {
        e.preventDefault();
        fastFallHeldRef.current = true;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === ' ' || k === 'w' || k === 'arrowup') {
        if (jumpHeldRef.current) jumpJustReleasedRef.current = true;
        jumpHeldRef.current = false;
      } else if (k === 's' || k === 'arrowdown') {
        fastFallHeldRef.current = false;
      }
    };

    const onPointerDown = () => {
      if (phaseRef.current !== 'active') return;
      jumpJustPressedRef.current = true;
      jumpHeldRef.current = true;
    };
    const onPointerUp = () => {
      if (jumpHeldRef.current) jumpJustReleasedRef.current = true;
      jumpHeldRef.current = false;
    };

    const clearInputs = () => {
      jumpHeldRef.current = false;
      jumpJustPressedRef.current = false;
      jumpJustReleasedRef.current = false;
      dashJustPressedRef.current = false;
      fastFallHeldRef.current = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('blur', clearInputs);
    document.addEventListener('visibilitychange', clearInputs);

    let tempoScale = getActiveModifierTempoScale();
    const unsubTempo = subscribeProgression((next) => {
      tempoScale = getActiveModifierTempoScale(next);
    });

    const stopLoop = studio.startLoop((dt) => {
      const s = stateRef.current;

      if (phaseRef.current === 'active' && !s.ended) {
        const simDt = Math.min(0.065, dt * tempoScale);
        const ev = stepCinderLeap(s, simDt, {
          jumpHeld: jumpHeldRef.current,
          jumpJustPressed: jumpJustPressedRef.current,
          jumpJustReleased: jumpJustReleasedRef.current,
          dashJustPressed: dashJustPressedRef.current,
          fastFallHeld: fastFallHeldRef.current,
        });
        jumpJustPressedRef.current = false;
        jumpJustReleasedRef.current = false;
        dashJustPressedRef.current = false;

        if (ev.jumped) soundEngine.play('jump');
        if (ev.landed) soundEngine.play('land');
        if (ev.dashed) soundEngine.play('dash');
        if (ev.chimneyShattered) soundEngine.play('hit');
        if (ev.updraftTriggered) soundEngine.play('jump');
        if (ev.phoenixCollected || ev.emberCollected) soundEngine.play('pickup');
        if (ev.hurt) soundEngine.play('hurt');

        if (ev.calloutText && calloutRef.current) {
          calloutRef.current.textContent = ev.calloutText;
          calloutRef.current.style.color = ev.calloutColor ?? '#FBBF24';
          calloutRef.current.style.opacity = '1';
          calloutRef.current.style.transform = 'translate(-50%, 0px) scale(1.06)';
          calloutTimerRef.current = 0.85;
        }

        if (s.hearts !== lastHeartsRef.current) {
          lastHeartsRef.current = s.hearts;
          setHearts(s.hearts);
        }

        if (s.ended && !reportedRef.current) {
          reportedRef.current = true;
          const finalScore = isMaster ? Math.round(s.score * 1.25) : s.score;
          setTimeout(() => {
            onSessionEndRef.current({
              score: finalScore,
              won: s.distance >= 400,
              summaryLabel: `${isMaster ? 'Obsidian Caldera · ' : ''}${Math.round(s.distance)}m · ${s.embersCount} Embers · ${s.chimneysShattered} Shattered`,
              metrics: [
                { label: 'Score', value: finalScore.toLocaleString() },
                { label: 'Distance', value: `${Math.round(s.distance)}m` },
                { label: 'Shattered', value: String(s.chimneysShattered) },
              ],
            });
          }, 420);
        }
      }

      if (calloutTimerRef.current > 0 && calloutRef.current) {
        calloutTimerRef.current = Math.max(0, calloutTimerRef.current - dt);
        const f = Math.min(1, calloutTimerRef.current / 0.85);
        calloutRef.current.style.opacity = f.toFixed(2);
        calloutRef.current.style.transform = `translate(-50%, ${((1 - f) * -22).toFixed(1)}px) scale(${(0.95 + f * 0.1).toFixed(2)})`;
      }

      if (scoreRef.current) scoreRef.current.textContent = Math.round(s.score).toLocaleString();
      if (distRef.current) distRef.current.textContent = `${Math.round(s.distance)}m`;
      if (comboRef.current) comboRef.current.textContent = `x${s.combo}`;
      if (dashStateRef.current) {
        dashStateRef.current.textContent = s.player.canAirDash ? 'READY' : 'RECHARGE';
        dashStateRef.current.className = s.player.canAirDash
          ? 'font-mono text-xs font-semibold text-amber-400'
          : 'font-mono text-xs font-semibold text-slate-500';
      }

      // Sync parallax towers
      const totalSpan = TOWER_COUNT * TOWER_SPACING;
      const scroll = s.distance * 0.24;
      for (let i = 0; i < TOWER_COUNT; i++) {
        const tw = towers[i];
        let x = ((tw.baseIdx * TOWER_SPACING - scroll) % totalSpan + totalSpan) % totalSpan;
        x -= totalSpan * 0.5;
        tw.group.position.x = x;
      }

      // Sync Rooftop Platforms
      for (let i = 0; i < MAX_PLATFORMS; i++) {
        const slot = platformSlots[i];
        const pf = s.platforms[i];
        if (!pf) {
          slot.group.visible = false;
          continue;
        }
        slot.group.visible = true;
        const w = pf.width * S;
        const h = pf.height * S;
        const cx = toWorldX(pf.x + pf.width * 0.5);
        const topY = toWorldY(pf.y);
        slot.group.position.set(cx, topY, 0);

        slot.body.scale.set(w, h, 5.2);
        slot.body.position.set(0, -h * 0.5, 0);

        slot.cornice.scale.set(w + 0.35, 0.56, 5.7);
        slot.cornice.position.set(0, -0.28, 0);

        slot.trim.scale.set(w + 0.4, 0.14, 5.8);
        slot.trim.position.set(0, -0.05, 0);

        // Place glowing 3D arched facade windows evenly along front face
        const cols = Math.min(6, Math.max(1, Math.floor((w - 2.6) / 3.8)));
        const rows = h > 6 ? 2 : 1;
        let wIdx = 0;
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const cell = slot.windowGroup.children[wIdx++];
            if (!cell) break;
            const visibleWin = ((pf.id + r * 3 + c) % 4) !== 0;
            cell.visible = visibleWin;
            const fx = -w * 0.5 + ((c + 0.5) / cols) * w;
            const fy = -2.2 - r * 2.6;
            cell.position.set(fx, fy, 2.66);
          }
        }
        for (let k = wIdx; k < slot.windowGroup.children.length; k++) {
          slot.windowGroup.children[k].visible = false;
        }

        if (pf.width > 300) {
          slot.lampGroup.visible = true;
          slot.lampGroup.position.set(-w * 0.5 + 1.7, 0, -1.6);
        } else {
          slot.lampGroup.visible = false;
        }

        if (pf.hasChimney && pf.chimneyX !== undefined) {
          slot.chimneyGroup.visible = true;
          slot.chimneyGroup.position.set((pf.chimneyX - (pf.x + pf.width * 0.5)) * S, 0, 0);
          slot.chimneyIntact.visible = !pf.chimneyBroken;
          slot.chimneyRubble.visible = Boolean(pf.chimneyBroken);
          if (!pf.chimneyBroken) {
            slot.smokeGroup.children.forEach((child, spIdx) => {
              const t = (s.elapsed * 0.9 + spIdx * 0.33 + i * 0.17) % 1;
              child.position.set(-t * 1.15, 2.3 + t * 2.2, 0);
              child.scale.setScalar(0.65 + t * 1.15);
            });
          }
        } else {
          slot.chimneyGroup.visible = false;
        }

        if (pf.hasUpdraft && pf.updraftX !== undefined) {
          slot.updraftGroup.visible = true;
          slot.updraftGroup.position.set((pf.updraftX - (pf.x + pf.width * 0.5)) * S, 0, 0);
          const wA = slot.updraftGroup.children[2];
          const wB = slot.updraftGroup.children[3];
          const tA = (s.elapsed * 1.8 + i * 0.25) % 1;
          const tB = (s.elapsed * 1.8 + i * 0.25 + 0.5) % 1;
          wA.position.y = 0.3 + tA * 2.4;
          wA.scale.setScalar(0.8 + tA * 0.55);
          wB.position.y = 0.3 + tB * 2.4;
          wB.scale.setScalar(0.8 + tB * 0.55);
        } else {
          slot.updraftGroup.visible = false;
        }
      }

      // Sync Embers (Lantern & Golden Phoenix)
      let emIdx = 0;
      for (let i = 0; i < s.embers.length && emIdx < MAX_EMBERS; i++) {
        const em = s.embers[i];
        if (em.collected) continue;
        const isPhoenix = em.kind === 'phoenix';
        const slot = emberSlots[emIdx++];
        slot.group.visible = true;
        const bob = Math.sin(s.elapsed * (isPhoenix ? 6 : 5) + em.bobOffset) * (isPhoenix ? 0.28 : 0.22);
        slot.group.position.set(toWorldX(em.x), toWorldY(em.y) + bob, 0);
        slot.core.material = isPhoenix ? phoenixMat : emberMat;
        slot.core.scale.setScalar(isPhoenix ? 1.28 : 1.0);
        slot.core.rotation.y = s.elapsed * (isPhoenix ? 3.4 : 2.4) + em.bobOffset;
        slot.core.rotation.x = Math.sin(s.elapsed * 1.8) * 0.35;
        slot.ring.rotation.y = -s.elapsed * 1.6;
        slot.ring.rotation.x = Math.PI * 0.25;
        slot.outerRing.visible = isPhoenix;
        if (isPhoenix) {
          slot.outerRing.rotation.x = s.elapsed * 2.1;
          slot.outerRing.rotation.y = s.elapsed * 1.4;
        }
      }
      for (let i = emIdx; i < MAX_EMBERS; i++) {
        emberSlots[i].group.visible = false;
      }

      // Sync Courier
      const pl = s.player;
      const blink = s.invulnTimer > 0 && Math.floor(s.invulnTimer * 18) % 2 === 1;
      courierRoot.visible = !blink;
      const footWorldX = toWorldX(pl.x);
      const footWorldY = toWorldY(pl.y + pl.height);
      const runBob = pl.grounded ? Math.abs(Math.sin(pl.gaitPhase)) * 0.12 : 0;
      courierRoot.position.set(footWorldX, footWorldY + runBob, 0);
      courierScaleGroup.scale.set(pl.scaleX, pl.scaleY, 1);
      courierScaleGroup.rotation.z = pl.dashTimer > 0 ? -0.34 : pl.isFastFalling ? -0.18 : 0;

      dashHalo.visible = pl.canAirDash && !pl.grounded;
      if (dashHalo.visible) {
        const pulse = 0.94 + Math.sin(s.elapsed * 12) * 0.08;
        dashHalo.scale.setScalar(pulse);
      }

      const stride = pl.grounded ? Math.sin(pl.gaitPhase) * 0.65 : 0.45;
      leftLegPivot.rotation.z = -stride;
      rightLegPivot.rotation.z = stride;
      scarfA.rotation.z = -0.18 + Math.sin(s.elapsed * 14) * 0.18;
      scarfB.position.y = 1.28 + Math.sin(s.elapsed * 14 - 0.8) * 0.18;
      scarfB.rotation.z = -0.28 + Math.cos(s.elapsed * 14) * 0.22;

      // Ground contact shadow onto rooftop under courier
      let shadowFloorY = -999;
      for (let i = 0; i < s.platforms.length; i++) {
        const pf = s.platforms[i];
        if (pl.x >= pf.x - 10 && pl.x <= pf.x + pf.width + 10) {
          const topY = toWorldY(pf.y);
          if (topY <= footWorldY + 0.15 && topY > shadowFloorY) {
            shadowFloorY = topY;
          }
        }
      }
      if (shadowFloorY > -50 && !blink) {
        const heightAbove = Math.max(0, footWorldY - shadowFloorY);
        const fade = Math.max(0, 1 - heightAbove / 7);
        courierShadow.visible = fade > 0.05;
        courierShadow.position.set(footWorldX, shadowFloorY + 0.03, 0);
        const sc = 0.8 + (1 - fade) * 0.45;
        courierShadow.scale.set(sc, sc, 1);
        (courierShadow.material as THREE.MeshBasicMaterial).opacity = fade * 0.72;
      } else {
        courierShadow.visible = false;
      }

      // Sync Instanced Particles
      let pCount = 0;
      for (let i = 0; i < s.particles.length && pCount < MAX_SPARKS; i++) {
        const pt = s.particles[i];
        if (!pt.active) continue;
        const lifeRatio = Math.max(0, pt.life / pt.maxLife);
        _dummy.position.set(toWorldX(pt.x), toWorldY(pt.y), 0.35);
        _dummy.rotation.set(s.elapsed * 4 + i, s.elapsed * 3, 0);
        _dummy.scale.setScalar(Math.max(0.08, pt.size * 0.065 * lifeRatio));
        _dummy.updateMatrix();
        sparkMesh.setMatrixAt(pCount, _dummy.matrix);
        _sparkColor.set(pt.color);
        sparkMesh.setColorAt(pCount, _sparkColor);
        pCount++;
      }
      sparkMesh.count = pCount;
      sparkMesh.instanceMatrix.needsUpdate = true;
      if (sparkMesh.instanceColor) sparkMesh.instanceColor.needsUpdate = true;

      // Subtle camera lead, dash FOV surge & trauma shake
      const targetFov = pl.dashTimer > 0 ? 46.5 : 42;
      camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 9, dt);
      camera.updateProjectionMatrix();

      const shake = s.trauma > 0 ? s.trauma * s.trauma * 0.45 : 0;
      camera.position.set(
        -2.5 + (Math.random() - 0.5) * shake,
        3.2 + (footWorldY * 0.12) + (Math.random() - 0.5) * shake,
        34.5
      );
      camera.lookAt(1.5, 0.5 + footWorldY * 0.15, 0);

      abyssMat.opacity = (isMaster ? 0.3 : 0.22) + Math.sin(s.elapsed * 1.9) * 0.05;

      // Gently drift twilight embers across screen
      const mArr = moteGeo.attributes.position.array as Float32Array;
      for (let i = 0; i < moteCount; i++) {
        mArr[i * 3] -= (1.1 + (i % 4) * 0.35) * dt * (pl.dashTimer > 0 ? 2.4 : 1);
        mArr[i * 3 + 1] += Math.sin(s.elapsed * 1.4 + i) * 0.35 * dt + (isMaster ? 0.45 * dt : 0);
        if (mArr[i * 3] < -22) mArr[i * 3] = 22;
        if (mArr[i * 3 + 1] > 12) mArr[i * 3 + 1] = -8;
      }
      moteGeo.attributes.position.needsUpdate = true;

      updateShaderTime(skyDome.material, s.elapsed);
      studio.render(camera);
    });

    return () => {
      stopLoop();
      unsubTempo();
      ro.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('blur', clearInputs);
      document.removeEventListener('visibilitychange', clearInputs);
      facadeTex.dispose();
      mistTex.dispose();
      shadowTex.dispose();
      moteGeo.dispose();
      moteMat.dispose();
      studio.dispose();
    };
  }, [packId]);

  return (
    <div className="relative w-full h-full bg-[#111726] overflow-hidden touch-none select-none">
      <div ref={mountRef} className="w-full h-full" />

      {phase !== 'title' && (
        <div className="fixed inset-0 pointer-events-none z-10">
          <div className="absolute top-16 left-3 right-3 sm:top-4 sm:left-4 sm:right-auto inline-flex items-center justify-between sm:justify-start gap-2.5 sm:gap-4 bg-[#141925]/92 border border-white/15 rounded-lg px-3 py-2 sm:px-4 sm:py-3 shadow-lg">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Vitality</div>
              <div className="flex items-center gap-1 sm:gap-1.5 mt-1" aria-label={`Hearts ${hearts} of 3`}>
                {Array.from({ length: 3 }, (_, idx) => (
                  <span
                    key={idx}
                    className={`w-3 sm:w-3.5 h-3 sm:h-3.5 rounded-sm border ${
                      idx < hearts ? 'bg-orange-400 border-orange-200' : 'bg-slate-800 border-slate-700'
                    }`}
                  />
                ))}
              </div>
            </div>

            <div className="h-6 sm:h-7 w-px bg-white/10" />

            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Score</div>
              <div className="flex items-baseline gap-1.5 sm:gap-2">
                <span ref={scoreRef} className="font-mono text-base sm:text-xl font-bold text-amber-400 tabular-nums leading-none">
                  0
                </span>
                <span ref={comboRef} className="font-mono text-xs font-semibold text-slate-300 tabular-nums">
                  x1
                </span>
              </div>
            </div>

            <div className="h-6 sm:h-7 w-px bg-white/10" />

            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Dist</div>
              <span ref={distRef} className="font-mono text-base sm:text-lg font-bold text-white tabular-nums leading-none">
                0m
              </span>
            </div>

            <div className="h-6 sm:h-7 w-px bg-white/10" />

            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Air Dash</div>
              <span ref={dashStateRef} className="font-mono text-[11px] sm:text-xs font-semibold text-amber-400">
                READY
              </span>
            </div>
          </div>

          {/* Floating Diegetic Event Callout */}
          <div
            ref={calloutRef}
            className="absolute top-24 left-1/2 -translate-x-1/2 font-mono text-sm sm:text-base font-black tracking-widest uppercase drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)] opacity-0 transition-none"
          />

          <div className="absolute top-[7.5rem] left-3 sm:top-[5.4rem] sm:left-4 z-10 flex items-center gap-2">
            <StagePackBar
              defaultLabel="Twilight Ridge"
              masterLabel="Obsidian Caldera"
              activePack={packId}
              unlocked={masterUnlocked}
              unlockPts={400}
              masterAccentClass="bg-orange-400 text-[#0A0D13]"
              onSelect={setPackId}
            />
            <span className="hidden md:inline-block rounded bg-[#141925]/85 border border-white/10 px-2 py-1 font-mono text-[10px] text-slate-300">
              Space Jump · Shift Dash · S Slam
            </span>
          </div>

          {showTouch && phase === 'active' && (
            <div data-testid="cinder-touch-controls" className="absolute inset-x-0 bottom-0 p-4 flex items-end justify-between pointer-events-none">
              <div className="flex items-end gap-2.5 pointer-events-auto">
                <button
                  type="button"
                  aria-label="Jump"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    jumpJustPressedRef.current = true;
                    jumpHeldRef.current = true;
                  }}
                  onPointerUp={(e) => {
                    e.stopPropagation();
                    if (jumpHeldRef.current) jumpJustReleasedRef.current = true;
                    jumpHeldRef.current = false;
                  }}
                  onPointerCancel={() => {
                    if (jumpHeldRef.current) jumpJustReleasedRef.current = true;
                    jumpHeldRef.current = false;
                  }}
                  className="h-16 px-7 rounded-2xl bg-[#141925]/92 active:bg-slate-200 active:text-[#0A0D13] border border-white/25 text-white font-mono text-sm font-bold touch-none select-none shadow-lg"
                >
                  JUMP
                </button>
                <button
                  type="button"
                  aria-label="Fast Fall"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    fastFallHeldRef.current = true;
                  }}
                  onPointerUp={() => {
                    fastFallHeldRef.current = false;
                  }}
                  onPointerCancel={() => {
                    fastFallHeldRef.current = false;
                  }}
                  className="h-14 px-4 rounded-2xl bg-[#141925]/92 active:bg-sky-400 active:text-[#0A0D13] border border-sky-400/40 text-sky-300 font-mono text-xs font-bold touch-none select-none shadow-lg"
                >
                  SLAM
                </button>
              </div>

              <button
                type="button"
                aria-label="Air Dash"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  dashJustPressedRef.current = true;
                }}
                className="pointer-events-auto h-16 px-6 rounded-2xl bg-orange-500/92 active:bg-orange-300 border border-orange-300/60 text-[#0A0D13] font-mono text-sm font-bold touch-none select-none shadow-lg"
              >
                AIR DASH
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
