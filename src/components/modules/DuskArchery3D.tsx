import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  ARCHERY_NIGHT_UNLOCK_PTS,
  ArcheryRangePackId,
  ArcheryState,
  BERM_Z,
  SHOOTER_POS,
  accuracyPercent,
  createArcheryState,
  predictArrowArc,
  releaseArrow,
  stepArchery,
} from '../../engines/dusk-archery/engine';
import { soundEngine } from '../../utils/audio';
import { getGamepadInput, triggerGamepadRumble } from '../../utils/gamepad';
import { publishActiveProgress, resetActiveProgress } from '../../utils/liveProgress';
import {
  getActiveModifierTempoScale,
  getCabinetFinish,
  isExtraEquipped,
  loadProgression,
  subscribeProgression,
} from '../../utils/progression';
import {
  createMetalPBRTextures,
  createParticlePool,
  createRockPBRTextures,
  createSkyGradientDome,
  createTurfPBRTextures,
  createWoodPBRTextures,
} from '../../utils/threeMaterials';
import {
  createBeveledBox,
  createConiferTreeGroup,
  createMountainRing,
  createSculptedBoulderGeometry,
  updateShaderTime,
} from '../../utils/threePrimitives';
import { createStudioScene } from '../../utils/threeSetup';
import { RunOutcome, ShellPhase } from '../ModuleShell';

interface DuskArchery3DProps {
  phase: ShellPhase;
  runId: number;
  touchControls?: boolean;
  onSessionEnd: (outcome: RunOutcome) => void;
}

interface TargetRig {
  id: number;
  group: THREE.Group;
  faceMat: THREE.MeshStandardMaterial;
  railGroup?: THREE.Group;
  bellMesh?: THREE.Group;
}

interface ArrowMeshEntry {
  id: number;
  group: THREE.Group;
}

function createTargetFaceTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;
  const maxR = size * 0.48;

  // Natural woven parchment backing
  ctx.fillStyle = '#e7dcc5';
  ctx.fillRect(0, 0, size, size);

  const rings: Array<{ r: number; fill: string; stroke: string }> = [
    { r: 1.0, fill: '#f4f0e6', stroke: '#443a2e' }, // Ivory
    { r: 0.78, fill: '#2c5a8a', stroke: '#1b3857' }, // Cobalt
    { r: 0.56, fill: '#c13838', stroke: '#7a1f1f' }, // Crimson
    { r: 0.34, fill: '#eab308', stroke: '#8c6203' }, // Gold
    { r: 0.16, fill: '#facc15', stroke: '#713f12' }, // X-Ring
  ];

  for (const ring of rings) {
    ctx.beginPath();
    ctx.arc(cx, cy, maxR * ring.r, 0, Math.PI * 2);
    ctx.fillStyle = ring.fill;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = ring.stroke;
    ctx.stroke();
  }

  // Crisp inner hairline scoring dividers
  const subRings = [0.89, 0.67, 0.45, 0.25];
  ctx.strokeStyle = 'rgba(20,20,24,0.35)';
  ctx.lineWidth = 2;
  for (const sr of subRings) {
    ctx.beginPath();
    ctx.arc(cx, cy, maxR * sr, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Tiny center crosshair & brass pin mark
  ctx.strokeStyle = 'rgba(40,20,5,0.65)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - 10, cy);
  ctx.lineTo(cx + 10, cy);
  ctx.moveTo(cx, cy - 10);
  ctx.lineTo(cx, cy + 10);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function createStrawTexture(anisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#a38249';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 3) {
    const shade = 128 + Math.sin(y * 0.4) * 28 + ((y * 17) % 19);
    ctx.fillStyle = `rgb(${shade}, ${Math.round(shade * 0.78)}, ${Math.round(shade * 0.42)})`;
    ctx.fillRect(0, y, 256, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  return tex;
}

function createSoftMoteTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255, 240, 190, 1)');
  grad.addColorStop(0.35, 'rgba(255, 200, 110, 0.72)');
  grad.addColorStop(1, 'rgba(255, 180, 80, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGravelLaneTexture(anisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#6c5a4a';
  ctx.fillRect(0, 0, 512, 512);
  let s = 1337;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < 4200; i++) {
    const x = rnd() * 512;
    const y = rnd() * 512;
    const r = 0.8 + rnd() * 2.8;
    const v = 74 + Math.floor(rnd() * 58);
    ctx.fillStyle = `rgb(${v + 16}, ${v + 4}, ${v - 10})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 14);
  tex.anisotropy = anisotropy;
  return tex;
}

function buildArrowMesh(brassMat: THREE.Material, carbonMat: THREE.Material, fletchMat: THREE.Material, creamMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  // Shaft oriented along -Z (tip at -Z, nock at +Z)
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.86, 8), carbonMat);
  shaft.rotation.x = Math.PI / 2;
  g.add(shaft);

  // Turned brass field point
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.095, 8), brassMat);
  tip.rotation.x = -Math.PI / 2;
  tip.position.z = -0.47;
  g.add(tip);

  // Nock cap
  const nock = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.011, 0.04, 6), creamMat);
  nock.rotation.x = Math.PI / 2;
  nock.position.z = 0.44;
  g.add(nock);

  // 3 feathered fletching vanes
  const vaneGeo = new THREE.BoxGeometry(0.004, 0.046, 0.14);
  for (let i = 0; i < 3; i++) {
    const vane = new THREE.Mesh(vaneGeo, i === 0 ? creamMat : fletchMat);
    const angle = (i * Math.PI * 2) / 3;
    vane.position.set(Math.sin(angle) * 0.026, Math.cos(angle) * 0.026, 0.34);
    vane.rotation.z = -angle;
    g.add(vane);
  }
  return g;
}

export function DuskArchery3D({ phase, runId, touchControls = false, onSessionEnd }: DuskArchery3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef(phase);
  const onEndRef = useRef(onSessionEnd);
  const stateRef = useRef<ArcheryState>(createArcheryState(20261220 + runId));
  const touchDrawRef = useRef(false);
  const endedRef = useRef(false);
  const rangePackRef = useRef<ArcheryRangePackId>('dusk-valley');
  const applyLightingRef = useRef<((pack: ArcheryRangePackId) => void) | null>(null);
  const [rangePack, setRangePack] = useState<ArcheryRangePackId>('dusk-valley');
  const [nightUnlocked, setNightUnlocked] = useState(() => loadProgression().xp >= ARCHERY_NIGHT_UNLOCK_PTS);

  useEffect(() => {
    return subscribeProgression((prog) => {
      setNightUnlocked(prog.xp >= ARCHERY_NIGHT_UNLOCK_PTS);
    });
  }, []);

  const handleSelectPack = (nextPack: ArcheryRangePackId) => {
    if (nextPack === 'night-lantern' && !nightUnlocked) return;
    rangePackRef.current = nextPack;
    stateRef.current.pack = nextPack;
    setRangePack(nextPack);
    applyLightingRef.current?.(nextPack);
    soundEngine.play('click');
  };

  const [hud, setHud] = useState({
    score: 0,
    round: 1,
    maxRounds: 3,
    arrowsLeft: 15,
    combo: 0,
    bullseyes: 0,
    windX: 1.2,
    drawCharge: 0,
    callout: '',
    calloutPoints: 0,
    calloutVisible: false,
  });

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    onEndRef.current = onSessionEnd;
  }, [onSessionEnd]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    endedRef.current = false;
    resetActiveProgress();
    const st = createArcheryState(20261220 + runId * 97, rangePackRef.current);
    stateRef.current = st;

    const studio = createStudioScene(mount, {
      backgroundColor: 0x262136,
      fogColor: 0x32283d,
      fogExp2: 0.011,
      exposure: 1.08,
      envTheme: 'sunset',
      envIntensity: 0.72,
      bloom: false,
    });

    const { scene, renderer, maxAnisotropy, isSoftwareGl } = studio;
    const camera = new THREE.PerspectiveCamera(58, (mount.clientWidth || 800) / (mount.clientHeight || 600), 0.1, 260);
    renderer.domElement.setAttribute('data-testid', 'dusk-archery-canvas');
    camera.position.set(SHOOTER_POS.x, SHOOTER_POS.y, SHOOTER_POS.z);

    // Dusk twilight sky dome: deep indigo zenith -> plum -> warm coral -> molten sunset horizon
    const skyDome = createSkyGradientDome('#161b3a', '#c97b52', '#281e2d', {
      radius: 210,
      sunDir: [-0.32, 0.14, -0.94],
      sunColor: 0xffd28c,
      cloudDensity: 0.45,
      starDensity: 0.35,
    });
    scene.add(skyDome);

    // Night Lantern Range sky dome (deep starlit indigo zenith -> slate horizon)
    const nightSkyDome = createSkyGradientDome('#060a1e', '#1c2b52', '#0b1022', {
      radius: 208,
      sunDir: [0.35, 0.34, -0.87],
      sunColor: 0xc7d2fe,
      cloudDensity: 0.12,
      starDensity: 0.92,
    });
    nightSkyDome.visible = false;
    scene.add(nightSkyDome);

    const lanternLights: THREE.PointLight[] = [];

    // Warm-cool dusk lighting rig (<= 3 shadow casters)
    const hemi = new THREE.HemisphereLight(0x9cb4e6, 0x4b3528, 1.18);
    scene.add(hemi);

    const sunKey = new THREE.DirectionalLight(0xffb46a, 2.45);
    sunKey.position.set(-22, 16, -42);
    if (!isSoftwareGl) {
      sunKey.castShadow = true;
      sunKey.shadow.mapSize.set(2048, 2048);
      sunKey.shadow.camera.left = -28;
      sunKey.shadow.camera.right = 28;
      sunKey.shadow.camera.top = 24;
      sunKey.shadow.camera.bottom = -24;
      sunKey.shadow.camera.near = 4;
      sunKey.shadow.camera.far = 110;
      sunKey.shadow.bias = -0.0005;
      sunKey.shadow.normalBias = 0.03;
    }
    scene.add(sunKey);

    const frontFill = new THREE.DirectionalLight(0xffd7ad, 1.05);
    frontFill.position.set(10, 11, 20);
    scene.add(frontFill);

    // Warm lodge bounce illumination so the recurve bow riser, brass pockets & fletching gleam clearly
    const bowBounce = new THREE.PointLight(0xffcc88, 3.2, 8, 1.4);
    bowBounce.position.set(0.8, 2.0, 0.9);
    scene.add(bowBounce);

    // Live Cabinet Finish integration for lodge rail & recurve bow riser
    const initialFinish = getCabinetFinish(loadProgression().selectedThemeId);
    let woodPbr = createWoodPBRTextures(initialFinish.woodBaseHex, initialFinish.woodStreakHex, maxAnisotropy, 2, 1);
    const cedarPbr = createWoodPBRTextures('#7c4e30', '#482816', maxAnisotropy, 2, 2);
    const deckPbr = createWoodPBRTextures('#663f26', '#382012', maxAnisotropy, 4, 4);
    const turfPbr = createTurfPBRTextures(maxAnisotropy, 8, 12);
    const rockPbr = createRockPBRTextures([118, 108, 110], [72, 86, 66], maxAnisotropy, 2, 2);
    const metalPbr = createMetalPBRTextures('#64748b', maxAnisotropy, 2, 2);
    const gravelTex = createGravelLaneTexture(maxAnisotropy);
    const moteTex = createSoftMoteTexture();

    const railWoodMat = new THREE.MeshStandardMaterial({
      map: woodPbr.map,
      normalMap: woodPbr.normalMap,
      roughnessMap: woodPbr.roughnessMap,
      color: initialFinish.trimTintHex,
      roughness: 0.68,
      metalness: 0.06,
      envMapIntensity: 0.65,
    });
    const cedarMat = new THREE.MeshStandardMaterial({
      map: cedarPbr.map,
      normalMap: cedarPbr.normalMap,
      roughnessMap: cedarPbr.roughnessMap,
      roughness: 0.72,
      metalness: 0.04,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: initialFinish.metalHex,
      roughness: 0.22,
      metalness: 0.9,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      map: metalPbr.map,
      normalMap: metalPbr.normalMap,
      roughnessMap: metalPbr.roughnessMap,
      color: 0x475569,
      roughness: 0.35,
      metalness: 0.85,
    });
    const carbonMat = new THREE.MeshStandardMaterial({ color: 0x1e2430, roughness: 0.34, metalness: 0.48 });
    const fletchMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.75 });
    const creamMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.65 });
    const lanternGlassMat = new THREE.MeshStandardMaterial({
      color: 0xffd27d,
      emissive: 0xff9e3d,
      emissiveIntensity: 1.5,
      roughness: 0.22,
    });

    const applyVaultExtras = (prog: ReturnType<typeof loadProgression>) => {
      const gildedArrows = isExtraEquipped(prog, 'arrow-gilded');
      fletchMat.color.setHex(gildedArrows ? 0xfacc15 : 0xdc2626);
      fletchMat.emissive.setHex(gildedArrows ? 0x92400e : 0x000000);
      fletchMat.emissiveIntensity = gildedArrows ? 0.55 : 0;
      creamMat.color.setHex(gildedArrows ? 0xfef08a : 0xfef3c7);
    };
    applyVaultExtras(loadProgression());

    const unsubTheme = subscribeProgression((prog) => {
      applyVaultExtras(prog);
      const f = getCabinetFinish(prog.selectedThemeId);
      const nextWood = createWoodPBRTextures(f.woodBaseHex, f.woodStreakHex, maxAnisotropy, 2, 1);
      railWoodMat.map = nextWood.map;
      railWoodMat.normalMap = nextWood.normalMap;
      railWoodMat.roughnessMap = nextWood.roughnessMap;
      railWoodMat.color.setHex(f.trimTintHex);
      railWoodMat.needsUpdate = true;
      woodPbr.map.dispose();
      woodPbr.normalMap.dispose();
      woodPbr.roughnessMap.dispose();
      woodPbr = nextWood;
      brassMat.color.setHex(f.metalHex);
    });

    let tempoScale = getActiveModifierTempoScale();
    const unsubTempo = subscribeProgression((next) => {
      tempoScale = getActiveModifierTempoScale(next);
    });

    // Distant twilight mountain silhouette ring
    scene.add(
      createMountainRing({
        innerRadius: 72,
        outerRadius: 175,
        height: 36,
        seed: 4.9,
        baseColor: 0x26243a,
        midColor: 0x453a57,
        peakColor: 0x9b7e8c,
        snowLine: 0.76,
      })
    );

    // Valley meadow turf ground plane
    const groundMat = new THREE.MeshStandardMaterial({
      map: turfPbr.map,
      normalMap: turfPbr.normalMap,
      roughnessMap: turfPbr.roughnessMap,
      color: 0x7b8f66,
      roughness: 0.9,
      metalness: 0.02,
    });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(170, 170), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, 0, -40);
    ground.receiveShadow = true;
    scene.add(ground);

    // Sculpted textured gravel shooting lane down the range center
    const gravelMat = new THREE.MeshStandardMaterial({
      map: gravelTex,
      color: 0xc2b09c,
      roughness: 0.94,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const lane = new THREE.Mesh(new THREE.PlaneGeometry(15.5, 58), gravelMat);
    lane.rotation.x = -Math.PI / 2;
    lane.position.set(0, 0.025, -28);
    lane.receiveShadow = true;
    scene.add(lane);

    // Low weathered cedar sleeper edging along both flanks of the range lane
    for (const side of [-1, 1]) {
      const sleeper = new THREE.Mesh(createBeveledBox(0.32, 0.16, 56, 0.03, 1), cedarMat);
      sleeper.position.set(side * 7.85, 0.08, -28);
      sleeper.receiveShadow = true;
      scene.add(sleeper);
    }

    // Timber distance markers flush along the range edge
    const markerMat = new THREE.MeshStandardMaterial({ color: 0xe7dfd0, roughness: 0.78 });
    for (const dist of [20, 30, 40]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(15.2, 0.03, 0.16), markerMat);
      strip.position.set(0, 0.03, -dist);
      scene.add(strip);
    }

    // Natural layered rocky earthen safety berm behind target valley at BERM_Z
    const bermGeo = createBeveledBox(48, 4.4, 7.2, 2.0, 3);
    const bermMat = new THREE.MeshStandardMaterial({
      map: rockPbr.map,
      normalMap: rockPbr.normalMap,
      color: 0x7b6352,
      roughness: 0.93,
    });
    const berm = new THREE.Mesh(bermGeo, bermMat);
    berm.position.set(0, 1.5, BERM_Z - 3.0);
    berm.receiveShadow = true;
    scene.add(berm);
    for (let i = 0; i < 6; i++) {
      const moundGeo = createSculptedBoulderGeometry(3.8 + (i % 2) * 1.4, 2, 12.4 + i * 3.1, {
        flattenBottom: true,
        squashY: 0.42,
        baseColor: 0x6c594c,
        topColor: 0x82705f,
        creviceColor: 0x42352d,
      });
      const mound = new THREE.Mesh(moundGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }));
      mound.position.set(-14 + i * 5.6, 2.4, BERM_Z - 3.4);
      scene.add(mound);
    }

    // Perimeter Conifers & Granite Boulders framing the alpine range
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3120, roughness: 0.92 });
    const pineMatA = new THREE.MeshStandardMaterial({ color: 0x1e3f2f, roughness: 0.85 });
    const pineMatB = new THREE.MeshStandardMaterial({ color: 0x264834, roughness: 0.86 });

    for (let i = 0; i < 34; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const z = -8 - Math.floor(i / 2) * 3.8 + ((i * 7) % 5) * 0.35;
      const isRear = i >= 26;
      const tx = isRear ? (i - 30) * 6.8 + ((i % 3) - 1) * 1.4 : side * (11.5 + ((i * 11) % 7) * 1.6);
      const tz = isRear ? BERM_Z - 7.5 - (i % 3) * 2.5 : z;
      const sc = 0.85 + ((i * 13) % 7) * 0.14;
      const tree = createConiferTreeGroup({
        trunkMat,
        foliageMat: i % 3 === 0 ? pineMatB : pineMatA,
        scale: sc,
      });
      tree.position.set(tx, 0, tz);
      tree.rotation.y = (i * 1.7) % (Math.PI * 2);
      scene.add(tree);
    }

    const boulderMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.05,
    });
    for (let i = 0; i < 12; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const r = 0.75 + (i % 4) * 0.42;
      const bGeo = createSculptedBoulderGeometry(r, 2, 1.5 + i * 2.3, {
        flattenBottom: true,
        squashY: 0.72,
        baseColor: 0x5d5a63,
        topColor: 0x7b757d,
        creviceColor: 0x353238,
      });
      const b = new THREE.Mesh(bGeo, boulderMat);
      b.position.set(side * (9.5 + (i % 3) * 2.8), 0.18, -12 - i * 4.1);
      b.rotation.y = i * 1.1;
      b.castShadow = !isSoftwareGl;
      b.receiveShadow = true;
      scene.add(b);
    }

    // Cedar Lodge Shooting Pavilion
    const lodge = new THREE.Group();
    const deckMat = new THREE.MeshStandardMaterial({
      map: deckPbr.map,
      normalMap: deckPbr.normalMap,
      roughnessMap: deckPbr.roughnessMap,
      roughness: 0.78,
    });
    const deck = new THREE.Mesh(createBeveledBox(13, 0.24, 5.2, 0.04, 1), deckMat);
    deck.position.set(0, 0.12, 0.8);
    deck.receiveShadow = true;
    lodge.add(deck);

    // Front shooting balustrade rail (slightly lower & matte satin walnut so no harsh glare)
    const railTop = new THREE.Mesh(createBeveledBox(11.6, 0.14, 0.26, 0.03, 2), railWoodMat);
    railTop.position.set(0, 0.88, -1.55);
    railTop.castShadow = !isSoftwareGl;
    lodge.add(railTop);
    const railBase = new THREE.Mesh(createBeveledBox(11.6, 0.12, 0.18, 0.02, 1), cedarMat);
    railBase.position.set(0, 0.3, -1.55);
    lodge.add(railBase);
    for (let x = -5.4; x <= 5.4; x += 0.9) {
      const baluster = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.58, 0.08), cedarMat);
      baluster.position.set(x, 0.59, -1.55);
      lodge.add(baluster);
    }

    // Overhead cedar posts & hanging brass lanterns framing the left/right edges of the vista
    const lanternGroups: THREE.Group[] = [];
    for (const side of [-1, 1]) {
      const px = side * 3.85;
      const post = new THREE.Mesh(createBeveledBox(0.28, 3.8, 0.28, 0.04, 2), cedarMat);
      post.position.set(px, 1.9, -4.8);
      post.castShadow = !isSoftwareGl;
      scene.add(post);

      const brace = new THREE.Mesh(createBeveledBox(0.16, 0.9, 0.16, 0.02, 1), cedarMat);
      brace.position.set(px - side * 0.34, 3.25, -4.8);
      brace.rotation.z = side * 0.72;
      scene.add(brace);

      // Hanging brass range lantern clearly visible in upper flanks
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.06, 0.06), steelMat);
      arm.position.set(px - side * 0.42, 2.86, -4.8);
      scene.add(arm);

      const lantern = new THREE.Group();
      lantern.position.set(px - side * 0.76, 2.54, -4.8);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.14, 6), brassMat);
      cap.position.y = 0.22;
      const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.11, 0.26, 6), lanternGlassMat);
      glass.position.y = 0.05;
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.17, 0.08, 6), brassMat);
      base.position.y = -0.1;
      lantern.add(cap, glass, base);
      scene.add(lantern);
      lanternGroups.push(lantern);

      const pt = new THREE.PointLight(0xffa952, 4.2, 14, 1.5);
      pt.position.set(px - side * 0.76, 2.52, -4.8);
      scene.add(pt);
      lanternLights.push(pt);
    }

    // Extra downrange warm lantern lights for Night Lantern Range illumination
    for (const [lx, lz] of [
      [-6.5, -20],
      [6.8, -22],
      [0.4, -29],
      [0, -45],
    ]) {
      const rpt = new THREE.PointLight(0xffb454, 0, 26, 1.35);
      rpt.position.set(lx, 4.2, lz);
      scene.add(rpt);
      lanternLights.push(rpt);
    }

    const applyRangeLighting = (pack: ArcheryRangePackId) => {
      const isNight = pack === 'night-lantern';
      skyDome.visible = !isNight;
      nightSkyDome.visible = isNight;
      scene.background = new THREE.Color(isNight ? 0x0b1228 : 0x262136);
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.setHex(isNight ? 0x101833 : 0x32283d);
        scene.fog.density = isNight ? 0.014 : 0.011;
      }
      hemi.color.setHex(isNight ? 0x4b68a8 : 0x9cb4e6);
      hemi.groundColor.setHex(isNight ? 0x121826 : 0x4b3528);
      hemi.intensity = isNight ? 0.45 : 1.18;
      sunKey.color.setHex(isNight ? 0x9fb8ff : 0xffb46a);
      sunKey.intensity = isNight ? 0.55 : 2.45;
      frontFill.intensity = isNight ? 0.48 : 1.05;
      bowBounce.intensity = isNight ? 4.4 : 3.2;
      lanternGlassMat.emissiveIntensity = isNight ? 2.8 : 1.5;
      renderer.toneMappingExposure = isNight ? 1.02 : 1.08;
      lanternLights.forEach((pt, idx) => {
        if (idx < 2) {
          pt.intensity = isNight ? 11.5 : 4.2;
          pt.distance = isNight ? 24 : 14;
        } else {
          pt.intensity = isNight ? 28 : 0;
        }
      });
    };
    applyLightingRef.current = applyRangeLighting;
    applyRangeLighting(rangePackRef.current);

    const headerBeam = new THREE.Mesh(createBeveledBox(13.2, 0.34, 0.38, 0.04, 1), cedarMat);
    headerBeam.position.set(0, 3.68, -1.35);
    lodge.add(headerBeam);
    const roof = new THREE.Mesh(createBeveledBox(13.8, 0.18, 5.8, 0.05, 1), cedarMat);
    roof.position.set(0, 3.92, 0.9);
    roof.rotation.x = 0.08;
    lodge.add(roof);

    // Side brass & wood arrow quiver stand resting on rail edge
    const quiverStand = new THREE.Group();
    quiverStand.position.set(-1.35, 0.24, -1.1);
    const qBody = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.13, 0.62, 12), railWoodMat);
    qBody.position.y = 0.31;
    const qRim = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.02, 8, 18), brassMat);
    qRim.rotation.x = Math.PI / 2;
    qRim.position.y = 0.62;
    quiverStand.add(qBody, qRim);
    for (let i = 0; i < 4; i++) {
      const qa = buildArrowMesh(brassMat, carbonMat, fletchMat, creamMat);
      qa.rotation.x = Math.PI / 2 + (i % 2 === 0 ? 0.12 : -0.1);
      qa.rotation.z = i * 0.5;
      qa.position.set(Math.cos(i * 1.6) * 0.06, 0.62, Math.sin(i * 1.6) * 0.06);
      quiverStand.add(qa);
    }
    lodge.add(quiverStand);
    scene.add(lodge);

    // Build Targets (Composite Multi-Part Groups)
    const faceTex = createTargetFaceTexture(maxAnisotropy);
    const strawTex = createStrawTexture(maxAnisotropy);
    const strawMat = new THREE.MeshStandardMaterial({ map: strawTex, roughness: 0.94 });
    const targetRigs: TargetRig[] = [];

    for (const t of st.targets) {
      const group = new THREE.Group();
      group.position.set(t.x, t.y, t.z);

      if (t.kind === 'bell') {
        // Crossbar archway grounded on turf
        const arch = new THREE.Group();
        const postH = t.baseY + 1.45;
        const pL = new THREE.Mesh(createBeveledBox(0.16, postH, 0.16, 0.02, 1), cedarMat);
        pL.position.set(-1.3, -t.baseY + postH * 0.5, 0);
        const pR = new THREE.Mesh(createBeveledBox(0.16, postH, 0.16, 0.02, 1), cedarMat);
        pR.position.set(1.3, -t.baseY + postH * 0.5, 0);
        const beam = new THREE.Mesh(createBeveledBox(2.9, 0.16, 0.18, 0.02, 1), cedarMat);
        beam.position.set(0, 1.35, 0);
        arch.position.set(t.baseX, t.baseY, t.z);
        arch.add(pL, pR, beam);
        scene.add(arch);

        const bellGroup = new THREE.Group();
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.1, 6), steelMat);
        rod.position.y = 0.72;
        const bellCap = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.44, 0.42, 18), brassMat);
        bellCap.position.y = 0.08;
        const bellRim = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.05, 8, 20), brassMat);
        bellRim.rotation.x = Math.PI / 2;
        bellRim.position.y = -0.12;
        const clapper = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 10), lanternGlassMat);
        clapper.position.y = -0.18;
        bellGroup.add(rod, bellCap, bellRim, clapper);
        group.add(bellGroup);

        const dummyMat = new THREE.MeshStandardMaterial({ color: 0xfacc15 });
        scene.add(group);
        targetRigs.push({ id: t.id, group, faceMat: dummyMat, bellMesh: bellGroup });
        continue;
      }

      // Straw cylinder butt
      const butt = new THREE.Mesh(new THREE.CylinderGeometry(t.radius, t.radius, 0.42, 28), strawMat);
      butt.rotation.x = Math.PI / 2;
      butt.castShadow = !isSoftwareGl;
      butt.receiveShadow = true;
      group.add(butt);

      // Painted high-res concentric target face
      const faceMat = new THREE.MeshStandardMaterial({
        map: faceTex,
        roughness: 0.76,
        emissive: 0x000000,
        emissiveIntensity: 0,
      });
      const face = new THREE.Mesh(new THREE.CircleGeometry(t.radius * 0.96, 32), faceMat);
      face.position.z = 0.215;
      group.add(face);

      // Small brass X-pin ring accent
      const brassRim = new THREE.Mesh(new THREE.TorusGeometry(t.radius * 1.01, 0.032, 8, 30), brassMat);
      brassRim.position.z = 0.19;
      group.add(brassRim);

      let railGroup: THREE.Group | undefined;
      if (t.kind === 'butt') {
        // Grounded 3-leg A-frame cedar tripod stand flush to y=0
        const legH = t.baseY + 0.55;
        const legGeo = createBeveledBox(0.13, legH, 0.13, 0.02, 1);
        for (const side of [-1, 1]) {
          const leg = new THREE.Mesh(legGeo, cedarMat);
          leg.position.set(side * (t.radius * 0.68), -t.baseY * 0.52, -0.14);
          leg.rotation.z = side * 0.2;
          leg.castShadow = !isSoftwareGl;
          group.add(leg);
        }
        const rearLeg = new THREE.Mesh(createBeveledBox(0.12, legH + 0.2, 0.12, 0.02, 1), cedarMat);
        rearLeg.position.set(0, -t.baseY * 0.5, -0.82);
        rearLeg.rotation.x = 0.34;
        group.add(rearLeg);
      } else {
        // Steel track rail for sliding targets
        railGroup = new THREE.Group();
        railGroup.position.set(t.baseX, 0, t.z);
        const railLen = t.moveAmp * 2 + 2.4;
        const track = new THREE.Mesh(createBeveledBox(railLen, 0.14, 0.22, 0.02, 1), steelMat);
        track.position.y = 0.38;
        railGroup.add(track);
        for (const s of [-1, 1]) {
          const pylon = new THREE.Mesh(createBeveledBox(0.24, 0.65, 0.28, 0.03, 1), cedarMat);
          pylon.position.set(s * (railLen * 0.5 - 0.18), 0.32, 0);
          railGroup.add(pylon);
        }
        scene.add(railGroup);

        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, t.baseY - 0.25, 10), steelMat);
        post.position.set(0, -(t.baseY - 0.25) * 0.5, -0.12);
        group.add(post);
      }

      scene.add(group);
      targetRigs.push({ id: t.id, group, faceMat, railGroup });
    }

    // Fluttering Wind Pennant Poles down both flanks
    const pennantMeshes: Array<{ flag: THREE.Mesh; phase: number; baseZ: number }> = [];
    const flagGeo = new THREE.PlaneGeometry(1.5, 0.42, 6, 1);
    flagGeo.translate(0.75, 0, 0); // pivot from pole
    const flagMat = new THREE.MeshStandardMaterial({
      color: 0xd9383a,
      emissive: 0x3f0a0a,
      emissiveIntensity: 0.25,
      side: THREE.DoubleSide,
      roughness: 0.72,
    });
    for (const [idx, zPos] of [-14, -26, -36, -48].entries()) {
      const side = idx % 2 === 0 ? -1 : 1;
      const px = side * 8.2;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.075, 5.4, 8), cedarMat);
      pole.position.set(px, 2.7, zPos);
      scene.add(pole);
      const finial = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), brassMat);
      finial.position.set(px, 5.45, zPos);
      scene.add(finial);
      const flag = new THREE.Mesh(flagGeo.clone(), flagMat);
      flag.position.set(px, 5.0, zPos);
      scene.add(flag);
      pennantMeshes.push({ flag, phase: idx * 1.4, baseZ: zPos });
    }

    // Drifting golden dusk pollen motes showing wind direction in space
    const moteCount = 120;
    const motePositions = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      motePositions[i * 3] = (Math.random() - 0.5) * 28;
      motePositions[i * 3 + 1] = 0.6 + Math.random() * 6.5;
      motePositions[i * 3 + 2] = -3 - Math.random() * 48;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
    const moteMat = new THREE.PointsMaterial({
      map: moteTex,
      color: 0xffd580,
      size: 0.28,
      transparent: true,
      opacity: 0.78,
      alphaTest: 0.02,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const motes = new THREE.Points(moteGeo, moteMat);
    scene.add(motes);

    // Subtle Dotted Sight-Arc Preview (visible while drawing, starts cleanly downrange)
    const arcDotCount = 12;
    const arcDots: THREE.Mesh[] = [];
    const arcDotMat = new THREE.MeshBasicMaterial({
      color: 0xfde68a,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    const arcDotGeo = new THREE.SphereGeometry(0.032, 8, 8);
    for (let i = 0; i < arcDotCount; i++) {
      const m = new THREE.Mesh(arcDotGeo, arcDotMat);
      m.visible = false;
      scene.add(m);
      arcDots.push(m);
    }

    const applyTrailFx = (prog: ReturnType<typeof loadProgression>) => {
      if (isExtraEquipped(prog, 'trail-aurora')) {
        moteMat.color.setHex(0x22d3ee);
        arcDotMat.color.setHex(0x67e8f9);
      } else if (isExtraEquipped(prog, 'trail-solar')) {
        moteMat.color.setHex(0xfb923c);
        arcDotMat.color.setHex(0xfdba74);
      } else {
        moteMat.color.setHex(0xffd580);
        arcDotMat.color.setHex(0xfde68a);
      }
    };
    applyTrailFx(loadProgression());
    const unsubTrailFx = subscribeProgression(applyTrailFx);

    // First-Person Composite Recurve Bow Rig (attached to camera space)
    const bowRig = new THREE.Group();
    camera.add(bowRig);
    scene.add(camera);
    bowRig.position.set(0.32, -0.22, -0.58);
    bowRig.rotation.set(0.03, -0.05, 0.14);

    // Carved laminated hardwood riser (live cabinet finish!)
    const riserGrip = new THREE.Mesh(createBeveledBox(0.048, 0.28, 0.068, 0.015, 2), railWoodMat);
    const riserUpper = new THREE.Mesh(createBeveledBox(0.042, 0.16, 0.058, 0.012, 2), railWoodMat);
    riserUpper.position.set(0, 0.19, 0.025);
    riserUpper.rotation.x = 0.22;
    const riserLower = new THREE.Mesh(createBeveledBox(0.042, 0.16, 0.058, 0.012, 2), railWoodMat);
    riserLower.position.set(0, -0.19, 0.025);
    riserLower.rotation.x = -0.22;
    bowRig.add(riserGrip, riserUpper, riserLower);

    // Brass limb pockets & sight ring + stabilizer
    const pocketUp = new THREE.Mesh(createBeveledBox(0.056, 0.06, 0.072, 0.01, 1), brassMat);
    pocketUp.position.set(0, 0.27, 0.046);
    const pocketLo = new THREE.Mesh(createBeveledBox(0.056, 0.06, 0.072, 0.01, 1), brassMat);
    pocketLo.position.set(0, -0.27, 0.046);
    const stabilizer = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.28, 8), carbonMat);
    stabilizer.rotation.x = Math.PI / 2;
    stabilizer.position.set(0, -0.14, -0.16);
    const stabTip = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 10), brassMat);
    stabTip.position.set(0, -0.14, -0.3);
    const sightArm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.012, 0.012), brassMat);
    sightArm.position.set(-0.05, 0.08, -0.02);
    const sightRing = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.005, 8, 18), brassMat);
    sightRing.position.set(-0.095, 0.08, -0.02);
    const sightPin = new THREE.Mesh(new THREE.SphereGeometry(0.006, 6, 6), lanternGlassMat);
    sightPin.position.set(-0.095, 0.08, -0.02);
    bowRig.add(pocketUp, pocketLo, stabilizer, stabTip, sightArm, sightRing, sightPin);

    // Swept Upper & Lower Recurve Limbs
    const limbMat = new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.32, metalness: 0.35 });
    const makeLimb = (sign: number) => {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, sign * 0.27, 0.05),
        new THREE.Vector3(0, sign * 0.45, 0.08),
        new THREE.Vector3(0, sign * 0.62, 0.02),
        new THREE.Vector3(0, sign * 0.72, 0.09),
      ]);
      const geo = new THREE.TubeGeometry(curve, 14, 0.017, 6, false);
      const mesh = new THREE.Mesh(geo, limbMat);
      return mesh;
    };
    const limbUp = makeLimb(1);
    const limbLo = makeLimb(-1);
    bowRig.add(limbUp, limbLo);

    // Dynamic Taut Bowstring
    const stringGeo = new THREE.BufferGeometry();
    const stringVerts = new Float32Array([0, 0.72, 0.09, 0, 0, 0.09, 0, -0.72, 0.09]);
    stringGeo.setAttribute('position', new THREE.BufferAttribute(stringVerts, 3));
    const stringMat = new THREE.LineBasicMaterial({ color: 0xfef3c7 });
    const bowString = new THREE.Line(stringGeo, stringMat);
    bowRig.add(bowString);

    // Nocked hero arrow resting on bow
    const nockedArrow = buildArrowMesh(brassMat, carbonMat, fletchMat, creamMat);
    nockedArrow.position.set(-0.032, 0.02, -0.2);
    bowRig.add(nockedArrow);

    // Spark & dust particle pool
    const particles = createParticlePool(scene, 140);

    // Dynamic flying & stuck arrows
    const arrowMeshes = new Map<number, ArrowMeshEntry>();
    const syncArrowMeshes = () => {
      const activeIds = new Set<number>();
      for (const a of st.arrows) {
        activeIds.add(a.id);
        let entry = arrowMeshes.get(a.id);
        if (!entry) {
          const group = buildArrowMesh(brassMat, carbonMat, fletchMat, creamMat);
          scene.add(group);
          entry = { id: a.id, group };
          arrowMeshes.set(a.id, entry);
        }
        entry.group.position.set(a.x, a.y, a.z);
        if (!a.stuck) {
          entry.group.lookAt(a.x + a.vx, a.y + a.vy, a.z + a.vz);
          entry.group.rotateY(Math.PI); // tip faces -Z
        }
        entry.group.visible = !(a.stuck && a.age > 35 && a.stuckTargetId === null);
      }
      for (const [id, entry] of arrowMeshes) {
        if (!activeIds.has(id)) {
          scene.remove(entry.group);
          arrowMeshes.delete(id);
        }
      }
    };

    // Input handlers
    const keys: Record<string, boolean> = {};
    let pointerActive = false;

    const updateAimFromPointer = (clientX: number, clientY: number) => {
      if (phaseRef.current !== 'active') return;
      const rect = renderer.domElement.getBoundingClientRect();
      const nx = (clientX - rect.left) / Math.max(1, rect.width);
      const ny = (clientY - rect.top) / Math.max(1, rect.height);
      const targetYaw = (0.5 - nx) * 0.72;
      const targetPitch = (0.52 - ny) * 0.42 + 0.05;
      st.aimYaw = THREE.MathUtils.clamp(targetYaw, -0.46, 0.46);
      st.aimPitch = THREE.MathUtils.clamp(targetPitch, -0.14, 0.3);
    };

    const onPointerMove = (e: PointerEvent) => {
      updateAimFromPointer(e.clientX, e.clientY);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (phaseRef.current !== 'active' || st.phase !== 'playing') return;
      if (e.button !== 0) return;
      pointerActive = true;
      updateAimFromPointer(e.clientX, e.clientY);
      st.isDrawing = true;
    };

    const onPointerUp = () => {
      if (!pointerActive) return;
      pointerActive = false;
      if (phaseRef.current === 'active' && st.isDrawing) {
        releaseArrow(st);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      keys[e.code] = true;
      if (phaseRef.current === 'active' && e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        st.isDrawing = true;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keys[e.code] = false;
      if (phaseRef.current === 'active' && e.code === 'Space' && st.isDrawing) {
        releaseArrow(st);
      }
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    const onResize = () => {
      studio.resize(mount.clientWidth || 800, mount.clientHeight || 600, camera);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(mount);
    onResize();

    let prevTouchDraw = false;
    let prevGpTrigger = false;
    let hudTimer = 0;

    const stopLoop = studio.startLoop((rawDt, elapsed) => {
      updateShaderTime(skyDome.material, elapsed);

      // Gentle lantern breeze sway
      for (let i = 0; i < lanternGroups.length; i++) {
        lanternGroups[i].rotation.z = Math.sin(elapsed * 1.8 + i * 2.1) * (0.04 + Math.abs(st.windX) * 0.012);
      }

      // Wind pennants visibly flutter with live crosswind
      const windDir = st.windX >= 0 ? 1 : -1;
      const windMag = Math.min(1, Math.abs(st.windX) / 6.0);
      for (const p of pennantMeshes) {
        p.flag.rotation.y = windDir >= 0 ? 0 : Math.PI;
        const posAttr = p.flag.geometry.attributes.position as THREE.BufferAttribute;
        for (let vi = 0; vi < posAttr.count; vi++) {
          const lx = posAttr.getX(vi);
          const wave = Math.sin(elapsed * (5.5 + windMag * 9.0) - lx * 3.4 + p.phase) * (0.05 + windMag * 0.14) * (lx / 1.5);
          posAttr.setZ(vi, wave);
        }
        posAttr.needsUpdate = true;
      }

      // Pollen motes drift smoothly across valley with wind
      const moteAttr = moteGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < moteCount; i++) {
        let mx = moteAttr.getX(i) + st.windX * 0.38 * rawDt;
        const my = moteAttr.getY(i) + Math.sin(elapsed * 0.9 + i) * 0.12 * rawDt;
        if (mx > 14) mx = -14;
        if (mx < -14) mx = 14;
        moteAttr.setXYZ(i, mx, my, moteAttr.getZ(i));
      }
      moteAttr.needsUpdate = true;

      if (phaseRef.current === 'title') {
        const sway = Math.sin(elapsed * 0.32) * 0.14;
        camera.position.set(Math.sin(elapsed * 0.25) * 0.65, 1.85, 0.9);
        camera.rotation.order = 'YXZ';
        camera.rotation.set(0.04, sway, 0);
        bowRig.position.set(0.35, -0.24 + Math.sin(elapsed * 1.4) * 0.012, -0.58);
        skyDome.position.copy(camera.position);
        studio.render(camera);
        return;
      }

      if (phaseRef.current !== 'active') {
        studio.render(camera);
        return;
      }

      const dt = Math.min(0.06, rawDt * tempoScale);

      // Keyboard & USB Gamepad aiming + trigger
      const gp = getGamepadInput();
      let aimDX = 0;
      let aimDY = 0;
      if (keys['KeyA'] || keys['ArrowLeft']) aimDX -= 1;
      if (keys['KeyD'] || keys['ArrowRight']) aimDX += 1;
      if (keys['KeyW'] || keys['ArrowUp']) aimDY += 1;
      if (keys['KeyS'] || keys['ArrowDown']) aimDY -= 1;
      if (gp.connected) {
        aimDX += gp.lx;
        aimDY -= gp.ly;
      }
      if (Math.abs(aimDX) > 0.04 || Math.abs(aimDY) > 0.04) {
        st.aimYaw = THREE.MathUtils.clamp(st.aimYaw - aimDX * 0.58 * rawDt, -0.46, 0.46);
        st.aimPitch = THREE.MathUtils.clamp(st.aimPitch + aimDY * 0.42 * rawDt, -0.14, 0.3);
      }

      const gpTrig = gp.connected && (gp.zr || gp.a);
      if (gpTrig && !prevGpTrigger) st.isDrawing = true;
      if (!gpTrig && prevGpTrigger && st.isDrawing) releaseArrow(st);
      prevGpTrigger = gpTrig;

      const tDraw = touchDrawRef.current;
      if (tDraw && !prevTouchDraw) st.isDrawing = true;
      if (!tDraw && prevTouchDraw && st.isDrawing) releaseArrow(st);
      prevTouchDraw = tDraw;

      stepArchery(st, dt);

      // Process sound & particle events
      for (const ev of st.events) {
        if (ev.type === 'release') {
          const p = loadProgression();
          if (isExtraEquipped(p, 'arrow-gilded')) soundEngine.playExtraCue('arrow-gilded');
          else if (isExtraEquipped(p, 'trail-aurora')) soundEngine.playExtraCue('trail-aurora');
          else if (isExtraEquipped(p, 'trail-solar')) soundEngine.playExtraCue('trail-solar');
          else soundEngine.play('shoot');
          triggerGamepadRumble('light');
        } else if (ev.type === 'hit') {
          soundEngine.play(ev.isBell ? 'collect' : ev.isBullseye ? 'win' : 'hit');
          triggerGamepadRumble(ev.isBullseye || ev.isBell ? 'hit' : 'light');
          const burstColor = ev.isBell ? 0xfbbf24 : ev.isBullseye ? 0xfacc15 : 0xf97316;
          for (let i = 0; i < (ev.isBullseye || ev.isBell ? 18 : 10); i++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 1.5 + Math.random() * 4.5;
            particles.spawn(
              ev.x,
              ev.y,
              ev.z + 0.2,
              Math.cos(ang) * spd,
              Math.sin(ang) * spd + 1.2,
              1.0 + Math.random() * 2.5,
              burstColor,
              0.09,
              0.38 + Math.random() * 0.35
            );
          }
        } else if (ev.type === 'miss') {
          soundEngine.play('drop');
          for (let i = 0; i < 6; i++) {
            particles.spawn(
              ev.x,
              ev.y,
              ev.z,
              (Math.random() - 0.5) * 2.4,
              0.8 + Math.random() * 1.8,
              (Math.random() - 0.5) * 2.4,
              0x927858,
              0.1,
              0.42
            );
          }
        } else if (ev.type === 'round_up') {
          soundEngine.play('lap');
        } else if (ev.type === 'session_end' && !endedRef.current) {
          endedRef.current = true;
          soundEngine.play(ev.score >= 800 ? 'win' : 'end');
          onEndRef.current({
            score: ev.score,
            won: ev.score >= 800,
            summaryLabel: `Accuracy ${accuracyPercent(st)}% · ${ev.bullseyes} Bullseyes`,
            metrics: [
              { label: 'Accuracy', value: `${accuracyPercent(st)}%` },
              { label: 'Bullseyes', value: `${ev.bullseyes}` },
              { label: 'Bells Rung', value: `${st.bellsHit}` },
              { label: 'Best Combo', value: `${st.bestCombo}×` },
            ],
          });
        }
      }

      // Sync target rigs & visibility by round
      for (const rig of targetRigs) {
        const t = st.targets.find((it) => it.id === rig.id);
        if (!t) continue;
        const visible = t.roundMin <= st.round;
        rig.group.visible = visible;
        if (rig.railGroup) rig.railGroup.visible = visible;
        rig.group.position.set(t.x, t.y, t.z);
        if (t.kind === 'bell' && rig.bellMesh) {
          rig.bellMesh.visible = t.cooldown <= 0;
          rig.bellMesh.rotation.z = Math.sin(elapsed * 2.6 + t.id) * 0.08 + t.hitFlash * 0.55;
        } else {
          rig.faceMat.emissive.setHex(t.hitFlash > 0.05 ? 0xf59e0b : 0x000000);
          rig.faceMat.emissiveIntensity = t.hitFlash * 0.55;
        }
      }

      // Sync flying & stuck arrow meshes
      syncArrowMeshes();

      // Update camera aim, breath sway, focus FOV zoom & shot recoil
      const breathX = Math.sin(elapsed * 1.15) * (st.isDrawing ? 0.002 : 0.004);
      const breathY = Math.cos(elapsed * 1.9) * (st.isDrawing ? 0.0025 : 0.005);
      camera.position.set(SHOOTER_POS.x, SHOOTER_POS.y, SHOOTER_POS.z);
      camera.rotation.order = 'YXZ';
      camera.rotation.set(st.aimPitch + breathY + st.recoil * 0.024, st.aimYaw + breathX, 0);

      const targetFov = st.isDrawing ? 48 : 58;
      if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 7.5, rawDt);
        camera.updateProjectionMatrix();
      }
      skyDome.position.copy(camera.position);

      // Animate recurve bow draw flex, bowstring pullback, and nocked arrow
      const dc = st.drawCharge;
      limbUp.rotation.x = -dc * 0.14;
      limbLo.rotation.x = dc * 0.14;
      const pullZ = 0.09 + dc * 0.32;
      const sPos = stringGeo.attributes.position as THREE.BufferAttribute;
      sPos.setXYZ(0, 0, 0.72 - dc * 0.03, 0.09 + dc * 0.09);
      sPos.setXYZ(1, 0, 0, pullZ);
      sPos.setXYZ(2, 0, -0.72 + dc * 0.03, 0.09 + dc * 0.09);
      sPos.needsUpdate = true;

      nockedArrow.visible = st.arrowsLeft > 0 && st.phase === 'playing';
      nockedArrow.position.set(-0.032, 0.02, -0.22 + dc * 0.32);

      // Bring bow closer to sightline during draw
      bowRig.position.x = THREE.MathUtils.damp(bowRig.position.x, st.isDrawing ? 0.21 : 0.32, 10, rawDt);
      bowRig.position.y = THREE.MathUtils.damp(bowRig.position.y, st.isDrawing ? -0.17 : -0.22, 10, rawDt);
      bowRig.position.z = -0.58 + st.recoil * 0.04;
      bowRig.rotation.z = THREE.MathUtils.damp(bowRig.rotation.z, st.isDrawing ? 0.06 : 0.14, 10, rawDt);

      // Update subtle ballistic sight arc while drawing (skip ultra-near dots so no blur orb)
      if (st.isDrawing && st.drawCharge > 0.12 && st.arrowsLeft > 0) {
        const pts = predictArrowArc(st.aimYaw, st.aimPitch, st.drawCharge, st.windX, arcDotCount + 2, 0.055);
        for (let i = 0; i < arcDotCount; i++) {
          const p = pts[i + 2];
          if (p && p.z < -4.2) {
            arcDots[i].visible = true;
            arcDots[i].position.set(p.x, p.y, p.z);
            const sc = Math.max(0.5, 1.0 - i / (arcDotCount + 4));
            arcDots[i].scale.setScalar(sc);
          } else {
            arcDots[i].visible = false;
          }
        }
      } else {
        for (const d of arcDots) d.visible = false;
      }

      particles.update(rawDt);
      studio.render(camera);

      hudTimer += rawDt;
      if (hudTimer >= 0.06) {
        hudTimer = 0;
        publishActiveProgress(st.score);
        setHud({
          score: st.score,
          round: st.round,
          maxRounds: st.maxRounds,
          arrowsLeft: st.arrowsLeft,
          combo: st.combo,
          bullseyes: st.bullseyes,
          windX: Number(st.windX.toFixed(1)),
          drawCharge: st.drawCharge,
          callout: st.lastCallout,
          calloutPoints: st.lastPoints,
          calloutVisible: st.lastCalloutTimer > 0,
        });
      }
    });

    return () => {
      unsubTempo();
      unsubTheme();
      unsubTrailFx();
      stopLoop();
      ro.disconnect();
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      woodPbr.map.dispose();
      woodPbr.normalMap.dispose();
      woodPbr.roughnessMap.dispose();
      faceTex.dispose();
      strawTex.dispose();
      gravelTex.dispose();
      moteTex.dispose();
      studio.dispose();
    };
  }, [runId]);

  const windDir = hud.windX > 0.05 ? '→' : hud.windX < -0.05 ? '←' : '·';
  const windBarPct = Math.min(100, (Math.abs(hud.windX) / 6.5) * 100);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#1a1627] select-none">
      <div ref={mountRef} className="h-full w-full cursor-crosshair" />

      {phase === 'active' && (
        <>
          {/* Compact Top-Left Telemetry Strip */}
          <div className="fixed top-3 left-3 sm:top-4 sm:left-4 z-10 pointer-events-none">
            <div className="flex flex-wrap items-center gap-3 px-3.5 py-2.5 rounded-xl bg-[#0F131D]/88 border border-white/15 text-xs text-slate-200 tabular-nums">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Score</div>
                <div className="font-mono text-base font-bold text-amber-300">{hud.score.toLocaleString()}</div>
              </div>
              <div className="h-6 w-px bg-white/10" />
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Round</div>
                <div className="font-mono text-sm font-bold text-white">
                  {hud.round}/{hud.maxRounds}
                </div>
              </div>
              <div className="h-6 w-px bg-white/10" />
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Arrows</div>
                <div className="font-mono text-sm font-bold text-emerald-300">{hud.arrowsLeft}</div>
              </div>
              {hud.combo > 1 && (
                <>
                  <div className="h-6 w-px bg-white/10" />
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-slate-400">Streak</div>
                    <div className="font-mono text-sm font-bold text-rose-300">{hud.combo}×</div>
                  </div>
                </>
              )}
              <div className="h-6 w-px bg-white/10" />
              <div className="min-w-[88px]">
                <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-slate-400">
                  <span>Wind</span>
                  <span className="font-mono text-sky-300">
                    {windDir} {Math.abs(hud.windX).toFixed(1)}
                  </span>
                </div>
                <div className="mt-1 h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-sky-400 transition-all duration-150"
                    style={{
                      width: `${windBarPct * 0.5}%`,
                      marginLeft: hud.windX >= 0 ? '50%' : `${50 - windBarPct * 0.5}%`,
                    }}
                  />
                </div>
              </div>
              <div className="h-6 w-px bg-white/10" />
              <div className="flex items-center gap-1 pointer-events-auto">
                <button
                  type="button"
                  onClick={() => handleSelectPack('dusk-valley')}
                  className={`px-2 py-1 rounded text-[10px] font-semibold transition cursor-pointer ${
                    rangePack === 'dusk-valley'
                      ? 'bg-amber-400 text-[#0A0D13]'
                      : 'bg-white/5 text-slate-300 hover:bg-white/15'
                  }`}
                >
                  Dusk
                </button>
                <button
                  type="button"
                  disabled={!nightUnlocked}
                  title={
                    nightUnlocked
                      ? 'Night Lantern Range · Stronger gusts & +25% score bonus'
                      : `Unlocks at ${ARCHERY_NIGHT_UNLOCK_PTS} pts`
                  }
                  onClick={() => handleSelectPack('night-lantern')}
                  className={`px-2 py-1 rounded text-[10px] font-semibold transition ${
                    rangePack === 'night-lantern'
                      ? 'bg-amber-400 text-[#0A0D13] cursor-pointer'
                      : nightUnlocked
                      ? 'bg-white/5 text-slate-300 hover:bg-white/15 cursor-pointer'
                      : 'bg-white/5 text-slate-500 cursor-not-allowed'
                  }`}
                >
                  {nightUnlocked ? 'Night Lantern' : `Night (${ARCHERY_NIGHT_UNLOCK_PTS})`}
                </button>
              </div>
            </div>
          </div>

          {/* Crisp Hit Ring Callout */}
          {hud.calloutVisible && hud.callout && (
            <div className="fixed top-20 left-1/2 -translate-x-1/2 z-10 pointer-events-none">
              <div className="px-3.5 py-1.5 rounded-lg bg-[#0F131D]/90 border border-amber-400/40 text-xs font-semibold text-amber-200 flex items-center gap-2 tabular-nums">
                <span>{hud.callout}</span>
                {hud.calloutPoints > 0 && <span className="font-mono text-emerald-300">+{hud.calloutPoints}</span>}
              </div>
            </div>
          )}

          {/* Minimal Center Crosshair (Tightens on Full Draw) */}
          <div className="fixed inset-0 flex items-center justify-center pointer-events-none z-10">
            <div
              className="relative rounded-full border border-amber-200/80 transition-all duration-75 flex items-center justify-center"
              style={{
                width: `${Math.round(30 - hud.drawCharge * 16)}px`,
                height: `${Math.round(30 - hud.drawCharge * 16)}px`,
              }}
            >
              <div className="w-1 h-1 rounded-full bg-amber-300" />
            </div>
          </div>

          {/* Bottom-Center Draw Bar & Optional Touch Trigger */}
          <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center gap-2">
            {hud.drawCharge > 0.02 && (
              <div className="w-44 h-1.5 rounded-full bg-[#0F131D]/85 border border-white/15 overflow-hidden pointer-events-none">
                <div
                  className={`h-full transition-colors ${
                    hud.drawCharge > 0.85 ? 'bg-amber-400' : 'bg-emerald-400'
                  }`}
                  style={{ width: `${Math.round(hud.drawCharge * 100)}%` }}
                />
              </div>
            )}
            {touchControls ? (
              <button
                type="button"
                onPointerDown={() => {
                  touchDrawRef.current = true;
                }}
                onPointerUp={() => {
                  touchDrawRef.current = false;
                }}
                onPointerLeave={() => {
                  touchDrawRef.current = false;
                }}
                className="px-6 py-2.5 rounded-lg bg-amber-400 text-[#0A0D13] font-bold text-xs tracking-wide cursor-pointer"
              >
                Hold to Draw · Release to Loose
              </button>
            ) : (
              <div className="px-3.5 py-1.5 rounded-lg bg-[#0F131D]/82 border border-white/10 text-[11px] text-slate-300 pointer-events-none">
                Aim Pointer / WASD · Hold Click / Space Draw &amp; Loose · Brass Bells +1 Arrow
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
