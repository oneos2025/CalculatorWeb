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
  lampGroup: THREE.Group;
  chimneyGroup: THREE.Group;
}

interface EmberSlot {
  group: THREE.Group;
  core: THREE.Mesh;
  ring: THREE.Mesh;
}

export function CinderLeapCanvas({ phase, runId, touchControls: showTouch, onSessionEnd }: CinderLeapCanvasProps) {
  const mountRef = useRef<HTMLDivElement>(null);

  const scoreRef = useRef<HTMLSpanElement>(null);
  const distRef = useRef<HTMLSpanElement>(null);
  const comboRef = useRef<HTMLSpanElement>(null);
  const dashStateRef = useRef<HTMLSpanElement>(null);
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

    // Atmospheric twilight sky dome + crescent moon + distant city mountains
    const skyDome = createSkyGradientDome(
      isMaster ? '#12050d' : '#0c1022',
      isMaster ? '#5c141d' : '#261e40',
      isMaster ? '#ea580c' : '#7c342e',
      {
        sunDir: [0.5, 0.16, -0.84],
        sunColor: isMaster ? 0xfef08a : 0xfb923c,
        cloudDensity: isMaster ? 0.5 : 0.62,
        starDensity: isMaster ? 0.68 : 0.45,
        radius: 210,
      }
    );
    scene.add(skyDome);

    const distantPeaks = createMountainRing({
      innerRadius: 72,
      outerRadius: 155,
      height: 28,
      seed: 4.1,
      baseColor: 0x161b2c,
      midColor: 0x262942,
      peakColor: 0x563948,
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
      new THREE.MeshBasicMaterial({ color: 0xfde68a, fog: false, side: THREE.DoubleSide })
    );
    moonMesh.position.set(17.5, 12.2, -52);
    skyGroup.add(moonMesh);
    scene.add(skyGroup);

    // PBR Stone & Brick textures
    const gothicStonePbr = createStoneMasonryTextures(maxAnisotropy, 3, 2, [58, 66, 84]);
    const slateRoofPbr = createStoneMasonryTextures(maxAnisotropy, 4, 2, [74, 82, 98]);
    const brickPbr = createStoneMasonryTextures(maxAnisotropy, 2, 2, [148, 56, 48]);

    // Parallax Gothic Spire Towers (atmospheric midnight slate with warm recessed bays)
    const towerMat = new THREE.MeshStandardMaterial({
      map: gothicStonePbr.map,
      normalMap: gothicStonePbr.normalMap,
      roughnessMap: gothicStonePbr.roughnessMap,
      color: 0x262f49,
      roughness: 0.88,
      metalness: 0.08,
    });
    const spireMat = new THREE.MeshStandardMaterial({ color: 0x2b3654, roughness: 0.72, metalness: 0.18 });
    const winMat = new THREE.MeshStandardMaterial({
      color: 0xfde68a,
      emissive: 0xd97706,
      emissiveIntensity: 0.82,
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

    // Rooftop Platform Pool with stone masonry normal+roughness maps
    const facadeTex = createFacadeTexture(maxAnisotropy);
    facadeTex.repeat.set(3, 1);
    const buildingMat = new THREE.MeshStandardMaterial({
      map: gothicStonePbr.map,
      normalMap: gothicStonePbr.normalMap,
      roughnessMap: gothicStonePbr.roughnessMap,
      color: 0x434f68,
      roughness: 0.88,
      metalness: 0.04,
      envMapIntensity: 0.22,
    });
    const corniceMat = new THREE.MeshStandardMaterial({
      map: slateRoofPbr.map,
      normalMap: slateRoofPbr.normalMap,
      roughnessMap: slateRoofPbr.roughnessMap,
      color: 0x475569,
      roughness: 0.92,
      metalness: 0.04,
      envMapIntensity: 0.18,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      map: slateRoofPbr.map,
      normalMap: slateRoofPbr.normalMap,
      roughnessMap: slateRoofPbr.roughnessMap,
      color: 0x334155,
      roughness: 0.96,
      metalness: 0.02,
      envMapIntensity: 0.12,
    });
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.42, metalness: 0.74 });
    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xfbbf24,
      emissiveIntensity: 1.5,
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
      emissiveIntensity: 0.65,
      roughness: 0.38,
    });

    const unitBevel = createBeveledBox(1, 1, 1, 0.032, 2);
    const chimneyStackGeo = createBeveledBox(1.22, 1.72, 1.22, 0.08, 2);
    const chimneyCrownGeo = createBeveledBox(1.42, 0.26, 1.42, 0.06, 2);
    const chimneyPotGeo = new THREE.CylinderGeometry(0.17, 0.22, 0.46, 12);
    const platformSlots: PlatformSlot[] = [];

    for (let i = 0; i < MAX_PLATFORMS; i++) {
      const group = new THREE.Group();
      const body = new THREE.Mesh(unitBevel, buildingMat);
      body.receiveShadow = true;
      const cornice = new THREE.Mesh(unitBevel, corniceMat);
      cornice.receiveShadow = true;
      cornice.castShadow = true;
      const trim = new THREE.Mesh(unitBevel, trimMat);

      const lampGroup = new THREE.Group();
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 2.5, 10), ironMat);
      post.position.y = 1.25;
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.24, 8), ironMat);
      cap.position.y = 2.68;
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.19, 12, 10), bulbMat);
      bulb.position.y = 2.52;
      lampGroup.add(post, cap, bulb);

      const chimneyGroup = new THREE.Group();
      const stack = new THREE.Mesh(chimneyStackGeo, chimneyBrickMat);
      stack.position.y = 0.86;
      stack.castShadow = true;
      const crown = new THREE.Mesh(chimneyCrownGeo, chimneyRimMat);
      crown.position.y = 1.76;
      const potL = new THREE.Mesh(chimneyPotGeo, chimneyBrickMat);
      potL.position.set(-0.28, 2.08, 0);
      const potR = new THREE.Mesh(chimneyPotGeo, chimneyBrickMat);
      potR.position.set(0.28, 2.08, 0);
      chimneyGroup.add(stack, crown, potL, potR);

      group.add(body, cornice, trim, lampGroup, chimneyGroup);
      group.visible = false;
      scene.add(group);
      platformSlots.push({ group, body, cornice, trim, lampGroup, chimneyGroup });
    }

    // Lantern Ember Pool
    const emberMat = new THREE.MeshPhysicalMaterial({
      color: 0xfb923c,
      emissive: 0xea580c,
      emissiveIntensity: 0.85,
      roughness: 0.2,
      clearcoat: 0.8,
    });
    const emberCoreGeo = new THREE.OctahedronGeometry(0.42, 0);
    const emberRingGeo = new THREE.TorusGeometry(0.62, 0.055, 8, 20);
    const emberRingMat = new THREE.MeshBasicMaterial({ color: 0xfef3c7, transparent: true, opacity: 0.72 });

    const emberSlots: EmberSlot[] = [];
    for (let i = 0; i < MAX_EMBERS; i++) {
      const group = new THREE.Group();
      const core = new THREE.Mesh(emberCoreGeo, emberMat);
      const ring = new THREE.Mesh(emberRingGeo, emberRingMat);
      group.add(core, ring);
      group.visible = false;
      scene.add(group);
      emberSlots.push({ group, core, ring });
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
      color: 0xfb923c,
      size: 0.16,
      transparent: true,
      opacity: 0.65,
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
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === ' ' || k === 'w' || k === 'arrowup') {
        if (jumpHeldRef.current) jumpJustReleasedRef.current = true;
        jumpHeldRef.current = false;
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
        });
        jumpJustPressedRef.current = false;
        jumpJustReleasedRef.current = false;
        dashJustPressedRef.current = false;

        if (ev.jumped) soundEngine.play('jump');
        if (ev.landed) soundEngine.play('land');
        if (ev.dashed) soundEngine.play('dash');
        if (ev.emberCollected) soundEngine.play('pickup');
        if (ev.hurt) soundEngine.play('hurt');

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
              summaryLabel: `${isMaster ? 'Obsidian Caldera · ' : ''}${Math.round(s.distance)}m Traversed · ${s.embersCount} Embers Collected`,
              metrics: [
                { label: 'Score', value: finalScore.toLocaleString() },
                { label: 'Distance', value: `${Math.round(s.distance)}m` },
                { label: 'Embers', value: String(s.embersCount) },
              ],
            });
          }, 420);
        }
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

        if (pf.width > 300) {
          slot.lampGroup.visible = true;
          slot.lampGroup.position.set(-w * 0.5 + 1.7, 0, -1.6);
        } else {
          slot.lampGroup.visible = false;
        }

        if (pf.hasChimney && pf.chimneyX !== undefined) {
          slot.chimneyGroup.visible = true;
          slot.chimneyGroup.position.set((pf.chimneyX - (pf.x + pf.width * 0.5)) * S, 0, 0);
        } else {
          slot.chimneyGroup.visible = false;
        }
      }

      // Sync Embers
      let emIdx = 0;
      for (let i = 0; i < s.embers.length && emIdx < MAX_EMBERS; i++) {
        const em = s.embers[i];
        if (em.collected) continue;
        const slot = emberSlots[emIdx++];
        slot.group.visible = true;
        const bob = Math.sin(s.elapsed * 5 + em.bobOffset) * 0.22;
        slot.group.position.set(toWorldX(em.x), toWorldY(em.y) + bob, 0);
        slot.core.rotation.y = s.elapsed * 2.4 + em.bobOffset;
        slot.core.rotation.x = Math.sin(s.elapsed * 1.8) * 0.35;
        slot.ring.rotation.y = -s.elapsed * 1.6;
        slot.ring.rotation.x = Math.PI * 0.25;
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

      // Subtle camera lead & trauma shake
      const shake = s.trauma > 0 ? s.trauma * s.trauma * 0.45 : 0;
      camera.position.set(
        -2.5 + (Math.random() - 0.5) * shake,
        3.2 + (footWorldY * 0.12) + (Math.random() - 0.5) * shake,
        34.5
      );
      camera.lookAt(1.5, 0.5 + footWorldY * 0.15, 0);

      // Gently drift twilight embers across screen
      const mArr = moteGeo.attributes.position.array as Float32Array;
      for (let i = 0; i < moteCount; i++) {
        mArr[i * 3] -= (1.1 + (i % 4) * 0.35) * dt;
        mArr[i * 3 + 1] += Math.sin(s.elapsed * 1.4 + i) * 0.35 * dt;
        if (mArr[i * 3] < -22) mArr[i * 3] = 22;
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

          <div className="absolute top-[7.5rem] left-3 sm:top-[5.4rem] sm:left-4 z-10">
            <StagePackBar
              defaultLabel="Twilight Ridge"
              masterLabel="Obsidian Caldera"
              activePack={packId}
              unlocked={masterUnlocked}
              unlockPts={400}
              masterAccentClass="bg-orange-400 text-[#0A0D13]"
              onSelect={setPackId}
            />
          </div>

          {showTouch && phase === 'active' && (
            <div data-testid="cinder-touch-controls" className="absolute inset-x-0 bottom-0 p-4 flex items-end justify-between pointer-events-none">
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
                className="pointer-events-auto h-16 px-7 rounded-2xl bg-[#141925]/92 active:bg-slate-200 active:text-[#0A0D13] border border-white/25 text-white font-mono text-sm font-bold touch-none select-none shadow-lg"
              >
                JUMP
              </button>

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
