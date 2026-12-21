import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  ARCH_CENTER_Y,
  ARCH_RADIUS,
  BALL_RADIUS,
  BALL_SAVE_SECONDS,
  FLIPPER_BASE_R,
  FLIPPER_LEN,
  FLIPPER_TIP_R,
  INITIAL_BALLS,
  PLAY_CX,
  SHOOTER_DIVIDER_X,
  SHOOTER_LANE_X,
  SHOOTER_REST_Y,
  TABLE_HALF_W,
  TABLE_HEIGHT,
  TILT_LIMIT,
  SolarisState,
  createSolarisState,
  stepSolaris,
} from '../../engines/solaris-table/engine';
import { soundEngine } from '../../utils/audio';
import { getGamepadInput, triggerGamepadRumble } from '../../utils/gamepad';
import {
  getActiveModifierTempoScale,
  getCabinetFinish,
  loadProgression,
  subscribeProgression,
} from '../../utils/progression';
import {
  addThreePointLighting,
  createMetalPBRTextures,
  createParticlePool,
  createWoodPBRTextures,
} from '../../utils/threeMaterials';
import { createBeveledBox } from '../../utils/threePrimitives';
import { createContactShadowTexture, createStudioScene } from '../../utils/threeSetup';
import { RunOutcome, ShellPhase } from '../ModuleShell';
import { StagePackBar } from '../StagePackBar';

interface SolarisTable3DProps {
  phase: ShellPhase;
  runId: number;
  touchControls?: boolean;
  onSessionEnd: (outcome: RunOutcome) => void;
}

const WORLD_SCALE = 0.72;
const CENTER_X = 0;
const CENTER_Z = TABLE_HEIGHT * 0.5;

function toWorldX(tx: number): number {
  return (tx - CENTER_X) * WORLD_SCALE;
}
function toWorldZ(ty: number): number {
  return (CENTER_Z - ty) * WORLD_SCALE;
}

function createPlayfieldCanvasTexture(anisotropy: number): THREE.CanvasTexture {
  const w = 1024;
  const h = 1536;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const px = (tx: number) => ((tx + TABLE_HALF_W) / (TABLE_HALF_W * 2)) * w;
  const py = (ty: number) => (1 - ty / TABLE_HEIGHT) * h;
  const pr = (tr: number) => (tr / (TABLE_HALF_W * 2)) * w;

  // Deep obsidian-walnut lacquered deck base
  const bg = ctx.createRadialGradient(px(PLAY_CX), py(12.5), 40, px(PLAY_CX), py(12.5), 760);
  bg.addColorStop(0, '#1e2736');
  bg.addColorStop(0.55, '#121822');
  bg.addColorStop(1, '#090c12');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle brass geometric concentric arcs & compass rays centered on main playfield
  ctx.save();
  ctx.strokeStyle = 'rgba(218, 168, 76, 0.22)';
  ctx.lineWidth = 3;
  for (const r of [2.2, 3.6, 5.1, 6.9]) {
    ctx.beginPath();
    ctx.arc(px(PLAY_CX), py(12.0), pr(r), 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(218, 168, 76, 0.14)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(px(PLAY_CX + Math.cos(a) * 1.4), py(12.0 + Math.sin(a) * 1.4));
    ctx.lineTo(px(PLAY_CX + Math.cos(a) * 6.8), py(12.0 + Math.sin(a) * 6.8));
    ctx.stroke();
  }
  ctx.restore();

  // Warm illuminated solar sunburst behind bumpers
  const burst = ctx.createRadialGradient(px(PLAY_CX), py(16.5), 10, px(PLAY_CX), py(16.5), 240);
  burst.addColorStop(0, 'rgba(245, 158, 11, 0.32)');
  burst.addColorStop(0.55, 'rgba(217, 119, 6, 0.12)');
  burst.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = burst;
  ctx.beginPath();
  ctx.arc(px(PLAY_CX), py(16.5), 240, 0, Math.PI * 2);
  ctx.fill();

  // Center emblem medallion
  ctx.save();
  ctx.translate(px(PLAY_CX), py(10.6));
  ctx.fillStyle = 'rgba(18, 24, 34, 0.9)';
  ctx.strokeStyle = '#d4a34a';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(0, 0, 88, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f59e0b';
  ctx.font = '700 22px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('SOLARIS', 0, -10);
  ctx.fillStyle = '#38bdf8';
  ctx.font = '600 14px system-ui, sans-serif';
  ctx.fillText('SERIES IV', 0, 18);
  ctx.restore();

  // Painted directional chevron inserts pointing toward bumpers, drop bank, and spinner
  const drawChevron = (tx: number, ty: number, angleDeg: number, color: string, size = 0.72) => {
    ctx.save();
    ctx.translate(px(tx), py(ty));
    ctx.rotate((angleDeg * Math.PI) / 180);
    const s = pr(size);
    ctx.beginPath();
    ctx.moveTo(0, -s * 1.15);
    ctx.lineTo(s * 0.72, s * 0.45);
    ctx.lineTo(0, s * 0.12);
    ctx.lineTo(-s * 0.72, s * 0.45);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();
  };

  drawChevron(PLAY_CX, 7.6, 0, '#f59e0b', 0.65);
  drawChevron(PLAY_CX, 9.0, 0, '#fbbf24', 0.55);
  drawChevron(-3.8, 10.6, -52, '#38bdf8', 0.58);
  drawChevron(2.6, 11.4, 34, '#34d399', 0.58);
  drawChevron(4.28, 13.8, 0, '#38bdf8', 0.52);

  // Shooter lane brushed strip
  ctx.fillStyle = 'rgba(20, 28, 40, 0.92)';
  ctx.fillRect(px(SHOOTER_DIVIDER_X), py(19.0), px(TABLE_HALF_W) - px(SHOOTER_DIVIDER_X), py(0) - py(19.0));
  ctx.strokeStyle = 'rgba(212, 163, 74, 0.35)';
  ctx.lineWidth = 3;
  for (let y = 4; y <= 16; y += 2.2) {
    ctx.beginPath();
    ctx.moveTo(px(SHOOTER_LANE_X - 0.3), py(y));
    ctx.lineTo(px(SHOOTER_LANE_X), py(y + 0.55));
    ctx.lineTo(px(SHOOTER_LANE_X + 0.3), py(y));
    ctx.stroke();
  }

  // Painted apron drain zone accents
  ctx.fillStyle = 'rgba(245, 158, 11, 0.08)';
  ctx.beginPath();
  ctx.moveTo(px(-TABLE_HALF_W), py(4.35));
  ctx.lineTo(px(-2.05), py(0.9));
  ctx.lineTo(px(-TABLE_HALF_W), py(0));
  ctx.closePath();
  ctx.fill();

  // Multiplier indicators below center emblem
  const labels = ['2×', '3×', '4×', '5×'];
  labels.forEach((lbl, idx) => {
    const lx = PLAY_CX - 1.5 + idx * 1.0;
    const ly = 6.2;
    ctx.save();
    ctx.beginPath();
    ctx.arc(px(lx), py(ly), pr(0.38), 0, Math.PI * 2);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.strokeStyle = idx % 2 === 0 ? '#f59e0b' : '#38bdf8';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '700 18px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(lbl, px(lx), py(ly));
    ctx.restore();
  });

  // Subtle recessed ring borders around pop bumpers
  for (const [bx, by] of [
    [-2.65, 17.55],
    [1.05, 17.55],
    [-0.8, 14.35],
  ]) {
    ctx.beginPath();
    ctx.arc(px(bx), py(by), pr(1.22), 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
    ctx.lineWidth = 6;
    ctx.stroke();
  }

  // Painted playfield rim border line
  ctx.strokeStyle = 'rgba(212, 163, 74, 0.5)';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, w - 16, h - 16);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function makeFlipperGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const len = FLIPPER_LEN * WORLD_SCALE;
  const r0 = FLIPPER_BASE_R * WORLD_SCALE;
  const r1 = FLIPPER_TIP_R * WORLD_SCALE;
  shape.absarc(0, 0, r0, Math.PI * 0.5, Math.PI * 1.5, false);
  shape.lineTo(len, -r1);
  shape.absarc(len, 0, r1, -Math.PI * 0.5, Math.PI * 0.5, false);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.42,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.04,
    bevelSegments: 2,
    curveSegments: 16,
  });
  geo.rotateX(Math.PI * 0.5);
  geo.translate(0, 0.44, 0);
  return geo;
}

export function SolarisTable3D({ phase, runId, onSessionEnd }: SolarisTable3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<SolarisState>(createSolarisState());
  const phaseRef = useRef<ShellPhase>(phase);
  const endCallbackRef = useRef(onSessionEnd);
  const [studioXp, setStudioXp] = useState(() => loadProgression().xp);
  const [packId, setPackId] = useState<'default' | 'master'>('default');
  const packRef = useRef<'default' | 'master'>('default');
  packRef.current = packId;
  const masterUnlocked = studioXp >= 500;

  useEffect(() => {
    return subscribeProgression((p) => setStudioXp(p.xp));
  }, []);
  const endSentRef = useRef(false);

  const inputRef = useRef({
    leftFlipper: false,
    rightFlipper: false,
    plungerHold: false,
    nudgeLeft: false,
    nudgeRight: false,
    nudgeUp: false,
  });
  const touchInputRef = useRef({
    left: false,
    right: false,
    plunger: false,
    nudgeQueued: false,
  });

  const [hud, setHud] = useState({
    score: 0,
    ballsRemaining: INITIAL_BALLS,
    multiplier: 1,
    plungerCharge: 0,
    ballSave: 0,
    multiball: false,
    tilted: false,
    tiltHeat: 0,
    banner: null as string | null,
    waitingLaunch: true,
  });

  phaseRef.current = phase;
  endCallbackRef.current = onSessionEnd;

  useEffect(() => {
    stateRef.current = createSolarisState();
    endSentRef.current = false;
    setHud({
      score: 0,
      ballsRemaining: INITIAL_BALLS,
      multiplier: 1,
      plungerCharge: 0,
      ballSave: 0,
      multiball: false,
      tilted: false,
      tiltHeat: 0,
      banner: null,
      waitingLaunch: true,
    });
  }, [runId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'ArrowLeft' || e.code === 'KeyA' || e.code === 'KeyZ') {
        inputRef.current.leftFlipper = true;
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD' || e.code === 'Slash') {
        inputRef.current.rightFlipper = true;
      } else if (e.code === 'Space' || e.code === 'ArrowDown' || e.code === 'KeyS') {
        e.preventDefault();
        inputRef.current.plungerHold = true;
      } else if (e.code === 'KeyW' || e.code === 'ArrowUp') {
        if (!e.repeat) inputRef.current.nudgeUp = true;
      } else if (e.code === 'KeyQ' || e.code === 'ShiftLeft') {
        if (!e.repeat) inputRef.current.nudgeLeft = true;
      } else if (e.code === 'KeyE' || e.code === 'ShiftRight') {
        if (!e.repeat) inputRef.current.nudgeRight = true;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'ArrowLeft' || e.code === 'KeyA' || e.code === 'KeyZ') {
        inputRef.current.leftFlipper = false;
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD' || e.code === 'Slash') {
        inputRef.current.rightFlipper = false;
      } else if (e.code === 'Space' || e.code === 'ArrowDown' || e.code === 'KeyS') {
        inputRef.current.plungerHold = false;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const isMaster = packRef.current === 'master' && loadProgression().xp >= 500;

    const studio = createStudioScene(mount, {
      backgroundColor: isMaster ? 0x070a18 : 0x160f0b,
      fogColor: isMaster ? 0x070a18 : 0x160f0b,
      fogNear: 28,
      fogFar: 62,
      envTheme: isMaster ? 'neon' : 'warm-parlor',
      exposure: isMaster ? 1.24 : 1.18,
      bloom: {
        strength: isMaster ? 0.5 : 0.34,
        radius: 0.45,
        threshold: isMaster ? 0.78 : 0.85,
      },
    });
    const { scene, renderer, isSoftwareGl, maxAnisotropy } = studio;

    const camera = new THREE.PerspectiveCamera(41, 1, 0.2, 120);
    camera.position.set(0, 16.0, 18.2);
    camera.lookAt(0, 0.3, -0.5);

    addThreePointLighting(scene, {
      hemiSky: isMaster ? 0x93c5fd : 0xffe4b8,
      hemiGround: isMaster ? 0x0f172a : 0x261811,
      hemiIntensity: isMaster ? 0.74 : 0.72,
      keyColor: isMaster ? 0xe0f2fe : 0xfff1d2,
      keyIntensity: isMaster ? 2.45 : 2.35,
      keyPos: [8, 22, 12],
      rimColor: isMaster ? 0xa855f7 : 0x38bdf8,
      rimIntensity: isMaster ? 1.32 : 1.05,
      rimPos: [-12, 10, -16],
      shadowBounds: 18,
      shadowMapSize: isSoftwareGl ? 1024 : 2048,
    });

    const initialFinish = getCabinetFinish(loadProgression().selectedThemeId);

    // Subtle warm backbox spill light tinted by active cabinet finish
    const backLight = new THREE.PointLight(initialFinish.glowHex, 18, 26, 1.5);
    backLight.position.set(toWorldX(PLAY_CX), 3.6, toWorldZ(23.5));
    scene.add(backLight);

    // Materials
    let woodTex = createWoodPBRTextures(
      initialFinish.woodBaseHex,
      initialFinish.woodStreakHex,
      maxAnisotropy,
      2,
      1
    );
    const walnutMat = new THREE.MeshStandardMaterial({
      map: woodTex.map,
      normalMap: woodTex.normalMap,
      roughnessMap: woodTex.roughnessMap,
      color: initialFinish.trimTintHex,
      roughness: 0.52,
      metalness: 0.08,
    });
    const brassTex = createMetalPBRTextures('#d4a34a', maxAnisotropy, 2, 2);
    const brassMat = new THREE.MeshStandardMaterial({
      map: brassTex.map,
      normalMap: brassTex.normalMap,
      roughnessMap: brassTex.roughnessMap,
      color: initialFinish.metalHex,
      metalness: 0.88,
      roughness: 0.26,
    });
    const unsubTheme = subscribeProgression((prog) => {
      const f = getCabinetFinish(prog.selectedThemeId);
      const nextWood = createWoodPBRTextures(f.woodBaseHex, f.woodStreakHex, maxAnisotropy, 2, 1);
      walnutMat.map = nextWood.map;
      walnutMat.normalMap = nextWood.normalMap;
      walnutMat.roughnessMap = nextWood.roughnessMap;
      walnutMat.color.setHex(f.trimTintHex);
      walnutMat.needsUpdate = true;
      woodTex.map.dispose();
      woodTex.normalMap.dispose();
      woodTex.roughnessMap.dispose();
      woodTex = nextWood;
      brassMat.color.setHex(f.metalHex);
      backLight.color.setHex(f.glowHex);
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      metalness: 0.96,
      roughness: 0.08,
    });
    const darkTrimMat = new THREE.MeshStandardMaterial({
      color: 0x161b26,
      metalness: 0.55,
      roughness: 0.42,
    });

    // Root cabinet tilted slightly like a real pinball table? Keep flat XZ for crisp perspective + shadow clarity.
    const cabGroup = new THREE.Group();
    scene.add(cabGroup);

    const playW = TABLE_HALF_W * 2 * WORLD_SCALE;
    const playL = TABLE_HEIGHT * WORLD_SCALE;

    // Playfield base slab with high-res procedural artwork
    const deckTex = createPlayfieldCanvasTexture(maxAnisotropy);
    const deckGeo = new THREE.PlaneGeometry(playW, playL);
    deckGeo.rotateX(-Math.PI * 0.5);
    const deckMat = new THREE.MeshStandardMaterial({
      map: deckTex,
      roughness: 0.26,
      metalness: 0.14,
    });
    const deck = new THREE.Mesh(deckGeo, deckMat);
    deck.receiveShadow = true;
    cabGroup.add(deck);

    // Cabinet bottom body
    const body = new THREE.Mesh(createBeveledBox(playW + 1.5, 2.2, playL + 1.4, 0.22), walnutMat);
    body.position.set(0, -1.16, 0);
    body.receiveShadow = true;
    cabGroup.add(body);

    // Side walnut walls
    const wallH = 1.35;
    const sideWallGeo = createBeveledBox(0.75, wallH, playL + 1.4, 0.1);
    const leftCabWall = new THREE.Mesh(sideWallGeo, walnutMat);
    leftCabWall.position.set(-playW * 0.5 - 0.36, wallH * 0.5 - 0.05, 0);
    leftCabWall.castShadow = true;
    leftCabWall.receiveShadow = true;
    const rightCabWall = new THREE.Mesh(sideWallGeo, walnutMat);
    rightCabWall.position.set(playW * 0.5 + 0.36, wallH * 0.5 - 0.05, 0);
    rightCabWall.castShadow = true;
    rightCabWall.receiveShadow = true;
    cabGroup.add(leftCabWall, rightCabWall);

    // Brass top side caps
    const capGeo = createBeveledBox(0.82, 0.14, playL + 1.45, 0.04);
    const leftCap = new THREE.Mesh(capGeo, brassMat);
    leftCap.position.set(leftCabWall.position.x, wallH - 0.02, 0);
    const rightCap = new THREE.Mesh(capGeo, brassMat);
    rightCap.position.set(rightCabWall.position.x, wallH - 0.02, 0);
    cabGroup.add(leftCap, rightCap);

    // Front brass lockbar & upper back wall
    const frontBar = new THREE.Mesh(createBeveledBox(playW + 1.65, 1.4, 0.85, 0.14), brassMat);
    frontBar.position.set(0, 0.58, playL * 0.5 + 0.42);
    frontBar.castShadow = true;
    const backWall = new THREE.Mesh(createBeveledBox(playW + 1.65, 1.45, 0.9, 0.16), walnutMat);
    backWall.position.set(0, 0.62, -playL * 0.5 - 0.45);
    backWall.castShadow = true;
    cabGroup.add(frontBar, backWall);

    // Curved semicircular brass upper arch rail matching engine arch
    const archPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 36; i++) {
      const a = (i / 36) * Math.PI;
      archPts.push(
        new THREE.Vector3(
          toWorldX(Math.cos(a) * ARCH_RADIUS),
          0.42,
          toWorldZ(ARCH_CENTER_Y + Math.sin(a) * ARCH_RADIUS)
        )
      );
    }
    const archGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(archPts), 40, 0.18, 12, false);
    const archMesh = new THREE.Mesh(archGeo, brassMat);
    archMesh.castShadow = true;
    cabGroup.add(archMesh);

    // Sculpted inner wall rails from engine wall definitions
    const addRailSegment = (x1: number, y1: number, x2: number, y2: number, height = 0.56, thick = 0.16, mat: THREE.Material = brassMat) => {
      const wx1 = toWorldX(x1);
      const wz1 = toWorldZ(y1);
      const wx2 = toWorldX(x2);
      const wz2 = toWorldZ(y2);
      const len = Math.hypot(wx2 - wx1, wz2 - wz1);
      const ang = Math.atan2(wz2 - wz1, wx2 - wx1);
      const mesh = new THREE.Mesh(createBeveledBox(len + thick * 0.8, height, thick, 0.04), mat);
      mesh.position.set((wx1 + wx2) * 0.5, height * 0.5, (wz1 + wz2) * 0.5);
      mesh.rotation.y = -ang;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      cabGroup.add(mesh);
    };

    // Shooter divider & guide rails
    addRailSegment(SHOOTER_DIVIDER_X, 0.35, SHOOTER_DIVIDER_X, 18.2, 0.62, 0.18, brassMat);
    // Gleaming brass rounded top trim bead along shooter lane divider
    const divLen = Math.abs(toWorldZ(18.2) - toWorldZ(0.35));
    const divBead = new THREE.Mesh(
      new THREE.CylinderGeometry(0.085, 0.085, divLen, 12),
      brassMat
    );
    divBead.rotation.x = Math.PI * 0.5;
    divBead.position.set(toWorldX(SHOOTER_DIVIDER_X), 0.66, (toWorldZ(0.35) + toWorldZ(18.2)) * 0.5);
    cabGroup.add(divBead);
    addRailSegment(-TABLE_HALF_W, 4.35, -2.05, 0.9, 0.68, 0.24, walnutMat);
    addRailSegment(SHOOTER_DIVIDER_X, 4.35, 0.45, 0.9, 0.68, 0.24, walnutMat);
    addRailSegment(-5.95, 7.9, -5.95, 4.7, 0.5, 0.13, chromeMat);
    addRailSegment(-5.95, 4.7, -3.4, 2.75, 0.5, 0.13, chromeMat);
    addRailSegment(4.35, 7.9, 4.35, 4.7, 0.5, 0.13, chromeMat);
    addRailSegment(4.35, 4.7, 1.8, 2.75, 0.5, 0.13, chromeMat);
    addRailSegment(-1.6, 20.4, -1.6, 22.8, 0.54, 0.13, brassMat);
    addRailSegment(0.0, 20.4, 0.0, 22.8, 0.54, 0.13, brassMat);
    addRailSegment(-7.2, 15.8, -5.75, 17.5, 0.56, 0.18, darkTrimMat);
    addRailSegment(2.95, 14.2, 2.95, 17.4, 0.54, 0.14, chromeMat);
    // One-way gate wire marker
    addRailSegment(SHOOTER_DIVIDER_X, 18.2, 5.25, 24.4, 0.32, 0.05, chromeMat);

    // Sculpted backbox header strip
    const backbox = new THREE.Mesh(createBeveledBox(playW + 1.1, 2.8, 0.7, 0.18), walnutMat);
    backbox.position.set(0, 2.75, -playL * 0.5 - 0.5);
    cabGroup.add(backbox);

    const marqueeCanvas = document.createElement('canvas');
    marqueeCanvas.width = 1024;
    marqueeCanvas.height = 256;
    const mCtx = marqueeCanvas.getContext('2d')!;
    const mg = mCtx.createLinearGradient(0, 0, 1024, 256);
    mg.addColorStop(0, '#2a180d');
    mg.addColorStop(0.5, '#1b2434');
    mg.addColorStop(1, '#2a180d');
    mCtx.fillStyle = mg;
    mCtx.fillRect(0, 0, 1024, 256);
    mCtx.strokeStyle = '#d4a34a';
    mCtx.lineWidth = 10;
    mCtx.strokeRect(14, 14, 996, 228);
    mCtx.fillStyle = '#fbbf24';
    mCtx.font = '800 84px system-ui, sans-serif';
    mCtx.textAlign = 'center';
    mCtx.textBaseline = 'middle';
    mCtx.fillText('SOLARIS TABLE', 512, 114);
    mCtx.fillStyle = '#7dd3fc';
    mCtx.font = '600 28px system-ui, sans-serif';
    mCtx.fillText('ELECTROMECHANICAL · SERIES IV', 512, 184);
    const marqueeTex = new THREE.CanvasTexture(marqueeCanvas);
    marqueeTex.colorSpace = THREE.SRGBColorSpace;
    const marquee = new THREE.Mesh(
      new THREE.PlaneGeometry(playW + 0.3, 2.25),
      new THREE.MeshStandardMaterial({
        map: marqueeTex,
        emissiveMap: marqueeTex,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.45,
        roughness: 0.25,
      })
    );
    marquee.position.set(0, 2.82, -playL * 0.5 - 0.12);
    cabGroup.add(marquee);

    // Pop bumpers (brass base + glowing ring + chrome cap)
    const initState = stateRef.current;
    const bumperVisuals: Array<{ group: THREE.Group; ringMat: THREE.MeshStandardMaterial; capMat: THREE.MeshStandardMaterial }> = [];
    for (const b of initState.bumpers) {
      const g = new THREE.Group();
      g.position.set(toWorldX(b.x), 0, toWorldZ(b.y));
      const r = b.radius * WORLD_SCALE;

      const base = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.92, r * 1.04, 0.24, 24), brassMat);
      base.position.y = 0.12;
      base.castShadow = true;
      const ringMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.65,
        roughness: 0.24,
        metalness: 0.3,
      });
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.98, r * 0.98, 0.26, 24), ringMat);
      ring.position.y = 0.34;
      const capMat = new THREE.MeshStandardMaterial({
        color: b.id === 'b-low' ? 0x38bdf8 : 0xfbbf24,
        emissive: b.id === 'b-low' ? 0x0ea5e9 : 0xd97706,
        emissiveIntensity: 0.35,
        roughness: 0.16,
        metalness: 0.65,
      });
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.72, r * 1.08, 0.22, 24), capMat);
      cap.position.y = 0.6;
      cap.castShadow = true;
      const dome = new THREE.Mesh(new THREE.SphereGeometry(r * 0.42, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), chromeMat);
      dome.position.y = 0.7;

      g.add(base, ring, cap, dome);
      cabGroup.add(g);
      bumperVisuals.push({ group: g, ringMat, capMat });
    }

    // Slingshot triangles: dark obsidian-walnut inset core with crisp glowing rubber perimeter tube
    const slingMats: THREE.MeshStandardMaterial[] = [];
    for (const s of initState.slingshots) {
      const cx = (s.a.x + s.b.x + s.c.x) / 3;
      const cy = (s.a.y + s.b.y + s.c.y) / 3;
      const inset = (p: typeof s.a) => ({
        x: cx + (p.x - cx) * 0.86,
        y: cy + (p.y - cy) * 0.86,
      });
      const ia = inset(s.a);
      const ib = inset(s.b);
      const ic = inset(s.c);
      const shape = new THREE.Shape();
      shape.moveTo(toWorldX(ia.x), -toWorldZ(ia.y));
      shape.lineTo(toWorldX(ib.x), -toWorldZ(ib.y));
      shape.lineTo(toWorldX(ic.x), -toWorldZ(ic.y));
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.42,
        bevelEnabled: true,
        bevelSize: 0.03,
        bevelThickness: 0.03,
        bevelSegments: 2,
      });
      geo.rotateX(-Math.PI * 0.5);
      const bodyMat = new THREE.MeshStandardMaterial({
        color: 0x161214,
        metalness: 0.38,
        roughness: 0.44,
      });
      const mesh = new THREE.Mesh(geo, bodyMat);
      mesh.position.y = 0.06;
      mesh.castShadow = true;
      cabGroup.add(mesh);

      // Glowing rubber perimeter rail loop raised cleanly around all 3 outer sides
      const rimMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0ea5e9,
        emissiveIntensity: 0.82,
        roughness: 0.22,
        metalness: 0.25,
      });
      const rimPairs: Array<[typeof s.a, typeof s.a]> = [
        [s.a, s.b],
        [s.b, s.c],
        [s.c, s.a],
      ];
      for (const [p1, p2] of rimPairs) {
        const w1 = new THREE.Vector3(toWorldX(p1.x), 0.36, toWorldZ(p1.y));
        const w2 = new THREE.Vector3(toWorldX(p2.x), 0.36, toWorldZ(p2.y));
        const segLen = w1.distanceTo(w2);
        const rimTube = new THREE.Mesh(
          new THREE.CylinderGeometry(0.06, 0.06, segLen, 10),
          rimMat
        );
        rimTube.position.copy(w1).add(w2).multiplyScalar(0.5);
        rimTube.quaternion.setFromUnitVectors(
          new THREE.Vector3(0, 1, 0),
          w2.clone().sub(w1).normalize()
        );
        cabGroup.add(rimTube);
      }
      slingMats.push(rimMat);

      // Corner brass posts with domed caps
      for (const p of [s.a, s.b, s.c]) {
        const wx = toWorldX(p.x);
        const wz = toWorldZ(p.y);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.125, 0.62, 12), brassMat);
        post.position.set(wx, 0.31, wz);
        post.castShadow = true;
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.105, 12, 8), chromeMat);
        cap.position.set(wx, 0.62, wz);
        cabGroup.add(post, cap);
      }
    }

    // Recessed backing slot plate behind drop target bank
    if (initState.dropTargets.length > 0) {
      const firstD = initState.dropTargets[0];
      const lastD = initState.dropTargets[initState.dropTargets.length - 1];
      const bx1 = toWorldX(firstD.a.x);
      const bz1 = toWorldZ(firstD.a.y);
      const bx2 = toWorldX(lastD.b.x);
      const bz2 = toWorldZ(lastD.b.y);
      const bLen = Math.hypot(bx2 - bx1, bz2 - bz1) + 0.32;
      const bAng = Math.atan2(bz2 - bz1, bx2 - bx1);
      const slotPlate = new THREE.Mesh(
        createBeveledBox(bLen, 0.12, 0.36, 0.03),
        darkTrimMat
      );
      slotPlate.position.set((bx1 + bx2) * 0.5, 0.05, (bz1 + bz2) * 0.5);
      slotPlate.rotation.y = -bAng;
      cabGroup.add(slotPlate);
    }

    // Drop targets (sink cleanly into deck when hit)
    const dropMeshes: Array<{ mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial }> = [];
    for (const d of initState.dropTargets) {
      const mx = (d.a.x + d.b.x) * 0.5;
      const my = (d.a.y + d.b.y) * 0.5;
      const dx = toWorldX(d.b.x) - toWorldX(d.a.x);
      const dz = toWorldZ(d.b.y) - toWorldZ(d.a.y);
      const len = Math.hypot(dx, dz);
      const mat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.55,
        roughness: 0.25,
        metalness: 0.35,
      });
      const mesh = new THREE.Mesh(createBeveledBox(len, 0.56, 0.18, 0.04), mat);
      mesh.position.set(toWorldX(mx), 0.28, toWorldZ(my));
      mesh.rotation.y = -Math.atan2(dz, dx);
      mesh.castShadow = true;
      cabGroup.add(mesh);
      dropMeshes.push({ mesh, mat });
    }

    // Upper rollover lamps
    const rolloverMats: THREE.MeshStandardMaterial[] = [];
    for (const r of initState.rollovers) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0x334155,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.15,
        roughness: 0.2,
      });
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(r.radius * WORLD_SCALE * 0.65, r.radius * WORLD_SCALE * 0.72, 0.05, 18), mat);
      disc.position.set(toWorldX(r.x), 0.025, toWorldZ(r.y));
      cabGroup.add(disc);
      rolloverMats.push(mat);
    }

    // Spinner wheel gate
    const spinnerPivot = new THREE.Group();
    spinnerPivot.position.set(toWorldX(initState.spinner.x), 0.52, toWorldZ(initState.spinner.y));
    const plate = new THREE.Mesh(
      createBeveledBox(initState.spinner.halfWidth * 1.4 * WORLD_SCALE, 0.42, 0.06, 0.02),
      brassMat
    );
    plate.castShadow = true;
    spinnerPivot.add(plate);
    cabGroup.add(spinnerPivot);

    // Flippers
    const flipperGeo = makeFlipperGeometry();
    const flipperMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.12,
      roughness: 0.25,
      metalness: 0.25,
    });
    const leftFlipperGroup = new THREE.Group();
    leftFlipperGroup.position.set(toWorldX(initState.flippers.left.pivot.x), 0, toWorldZ(initState.flippers.left.pivot.y));
    const leftFlipperMesh = new THREE.Mesh(flipperGeo, flipperMat);
    leftFlipperMesh.castShadow = true;
    const leftCapPin = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.58, 16), brassMat);
    leftCapPin.position.y = 0.29;
    leftFlipperGroup.add(leftFlipperMesh, leftCapPin);

    const rightFlipperGroup = new THREE.Group();
    rightFlipperGroup.position.set(toWorldX(initState.flippers.right.pivot.x), 0, toWorldZ(initState.flippers.right.pivot.y));
    const rightFlipperMesh = new THREE.Mesh(flipperGeo, flipperMat);
    rightFlipperMesh.castShadow = true;
    const rightCapPin = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.58, 16), brassMat);
    rightCapPin.position.y = 0.29;
    rightFlipperGroup.add(rightFlipperMesh, rightCapPin);
    cabGroup.add(leftFlipperGroup, rightFlipperGroup);

    // Plunger rod + spring coils
    const plungerGroup = new THREE.Group();
    plungerGroup.position.set(toWorldX(SHOOTER_LANE_X), 0.28, toWorldZ(SHOOTER_REST_Y - BALL_RADIUS));
    const plungerHead = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.22, 16), darkTrimMat);
    plungerHead.rotation.x = Math.PI * 0.5;
    plungerHead.position.z = 0.12;
    const plungerRod = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.2, 12), chromeMat);
    plungerRod.rotation.x = Math.PI * 0.5;
    plungerRod.position.z = 1.2;
    const plungerKnob = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 12), brassMat);
    plungerKnob.position.z = 2.35;
    plungerGroup.add(plungerHead, plungerRod, plungerKnob);
    cabGroup.add(plungerGroup);

    // Pooled ball meshes (supports up to 3 simultaneous balls for Multiball)
    const contactTex = createContactShadowTexture();
    const ballPool = Array.from({ length: 3 }, () => {
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(BALL_RADIUS * WORLD_SCALE, 24, 18), chromeMat);
      mesh.castShadow = true;
      mesh.visible = false;
      const shadow = new THREE.Mesh(
        new THREE.PlaneGeometry(BALL_RADIUS * WORLD_SCALE * 3.1, BALL_RADIUS * WORLD_SCALE * 3.1),
        new THREE.MeshBasicMaterial({ map: contactTex, transparent: true, depthWrite: false, opacity: 0.72 })
      );
      shadow.rotation.x = -Math.PI * 0.5;
      shadow.position.y = 0.015;
      shadow.visible = false;
      cabGroup.add(mesh, shadow);
      return { mesh, shadow };
    });

    // Subtle glass top bevel bar on hardware GPUs
    if (!isSoftwareGl) {
      const glassMat = new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        roughness: 0.06,
        metalness: 0,
        transparent: true,
        opacity: 0.06,
        depthWrite: false,
      });
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(playW + 0.05, playL + 0.05), glassMat);
      glass.rotation.x = -Math.PI * 0.5;
      glass.position.y = 1.28;
      cabGroup.add(glass);
    }

    const particles = createParticlePool(scene, 140);

    const onResize = () => {
      studio.resize(mount.clientWidth || 800, mount.clientHeight || 600, camera);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(mount);
    onResize();

    let tempoScale = getActiveModifierTempoScale();
    const unsubTempo = subscribeProgression((next) => {
      tempoScale = getActiveModifierTempoScale(next);
    });

    let hudAccum = 0;
    const stopLoop = studio.startLoop((dt, elapsed) => {
      const st = stateRef.current;
      const active = phaseRef.current === 'active';

      if (active && st.status === 'playing') {
        const gp = getGamepadInput();
        const leftHeld = inputRef.current.leftFlipper || touchInputRef.current.left || gp.l || gp.zl || gp.dpadX < -0.5;
        const rightHeld = inputRef.current.rightFlipper || touchInputRef.current.right || gp.r || gp.zr || gp.dpadX > 0.5;
        const plungerHeld = inputRef.current.plungerHold || touchInputRef.current.plunger || gp.a || gp.b;
        const nudgeUp = inputRef.current.nudgeUp || touchInputRef.current.nudgeQueued || gp.y;
        const nudgeLeft = inputRef.current.nudgeLeft;
        const nudgeRight = inputRef.current.nudgeRight;
        inputRef.current.nudgeUp = false;
        inputRef.current.nudgeLeft = false;
        inputRef.current.nudgeRight = false;
        touchInputRef.current.nudgeQueued = false;

        const simDt = Math.min(0.065, dt * tempoScale);
        stepSolaris(st, simDt, {
          leftFlipper: leftHeld,
          rightFlipper: rightHeld,
          plungerHold: plungerHeld,
          nudgeUp,
          nudgeLeft,
          nudgeRight,
        });

        // Dispatch SFX, particles, and Switch Pro rumble from events
        for (const ev of st.events) {
          const wx = toWorldX(ev.x);
          const wz = toWorldZ(ev.y);
          if (ev.type === 'bumper') {
            soundEngine.play('hit');
            triggerGamepadRumble('hit');
            for (let i = 0; i < 6; i++) {
              const a = (i / 6) * Math.PI * 2 + Math.random() * 0.5;
              particles.spawn(wx, 0.45, wz, Math.cos(a) * 3.5, 2.5 + Math.random() * 2, Math.sin(a) * 3.5, 0xfbbf24, 0.65, 0.38);
            }
          } else if (ev.type === 'flipper') {
            soundEngine.play('click');
            triggerGamepadRumble('light');
          } else if (ev.type === 'slingshot') {
            soundEngine.play('drop');
            triggerGamepadRumble('light');
            for (let i = 0; i < 4; i++) {
              particles.spawn(wx, 0.4, wz, (Math.random() - 0.5) * 4, 2 + Math.random() * 2, (Math.random() - 0.5) * 4, 0x38bdf8, 0.55, 0.32);
            }
          } else if (ev.type === 'drop') {
            soundEngine.play('merge');
            triggerGamepadRumble('hit');
          } else if (ev.type === 'bank_clear' || ev.type === 'multiball' || ev.type === 'orbit_clear') {
            soundEngine.play('win');
            triggerGamepadRumble('boost');
            for (let i = 0; i < 16; i++) {
              const a = Math.random() * Math.PI * 2;
              particles.spawn(wx, 0.6, wz, Math.cos(a) * 5, 4 + Math.random() * 3, Math.sin(a) * 5, 0x34d399, 0.85, 0.6);
            }
          } else if (ev.type === 'launch') {
            soundEngine.play('dash');
            triggerGamepadRumble('boost');
          } else if (ev.type === 'spinner') {
            soundEngine.play('click');
          } else if (ev.type === 'drain') {
            soundEngine.play('hurt');
            triggerGamepadRumble('damage');
          } else if (ev.type === 'tilt') {
            soundEngine.play('end');
            triggerGamepadRumble('explosion');
          } else if (ev.type === 'end' && !endSentRef.current) {
            endSentRef.current = true;
            soundEngine.play('end');
            const finalScore = isMaster ? Math.round(st.score * 1.25) : st.score;
            endCallbackRef.current({
              score: finalScore,
              won: finalScore >= 5000,
              summaryLabel: `${isMaster ? 'Midnight Hall · ' : ''}${
                finalScore >= 10000 ? 'MASTER RUN' : 'SESSION COMPLETE'
              }`,
              metrics: [
                { label: 'SCORE', value: finalScore.toLocaleString() },
                { label: 'BUMPERS', value: String(st.totalBumpers) },
                { label: 'BANK CLEARS', value: String(st.bankClears) },
                { label: 'ORBITS', value: String(st.orbitClears) },
              ],
            });
          }
        }
      }

      // Sync flippers
      leftFlipperGroup.rotation.y = st.flippers.left.angle;
      rightFlipperGroup.rotation.y = st.flippers.right.angle;

      // Sync plunger pullback
      plungerGroup.position.z = toWorldZ(SHOOTER_REST_Y - BALL_RADIUS - st.plungerCharge * 1.15);

      // Sync bumpers
      st.bumpers.forEach((b, i) => {
        const v = bumperVisuals[i];
        const pulse = 1 + b.flash * 0.14;
        v.group.scale.set(pulse, 1 + b.flash * 0.18, pulse);
        v.ringMat.emissiveIntensity = 0.55 + b.flash * 2.2;
        v.capMat.emissiveIntensity = 0.25 + b.flash * 1.4;
      });

      // Sync slingshots
      st.slingshots.forEach((s, i) => {
        slingMats[i].emissiveIntensity = 0.68 + s.flash * 2.6;
      });

      // Sync drop targets
      st.dropTargets.forEach((d, i) => {
        const targetY = d.dropped ? -0.22 : 0.28;
        dropMeshes[i].mesh.position.y += (targetY - dropMeshes[i].mesh.position.y) * Math.min(1, dt * 16);
        dropMeshes[i].mat.emissiveIntensity = d.dropped ? 0.12 : 0.55 + d.flash * 1.6;
      });

      // Sync rollovers
      st.rollovers.forEach((r, i) => {
        rolloverMats[i].emissiveIntensity = r.lit ? 1.85 : 0.15 + r.flash * 1.5;
        rolloverMats[i].color.setHex(r.lit ? 0x7dd3fc : 0x334155);
      });

      // Sync spinner
      spinnerPivot.rotation.x = st.spinner.angle;

      // Sync balls
      ballPool.forEach((bp, i) => {
        const b = st.balls[i];
        if (!b) {
          bp.mesh.visible = false;
          bp.shadow.visible = false;
          return;
        }
        bp.mesh.visible = true;
        bp.shadow.visible = true;
        const wx = toWorldX(b.x);
        const wz = toWorldZ(b.y);
        bp.mesh.position.set(wx, BALL_RADIUS * WORLD_SCALE + 0.02, wz);
        bp.shadow.position.set(wx, 0.015, wz);
      });

      particles.update(dt, -9);

      // Camera: gentle showcase drift on title, responsive tracking + trauma shake when active
      const shake = st.shakeTrauma * st.shakeTrauma * 0.28;
      const sx = (Math.random() - 0.5) * shake;
      const sy = (Math.random() - 0.5) * shake;
      if (phaseRef.current === 'title') {
        camera.position.set(Math.sin(elapsed * 0.28) * 3.8, 15.2 + Math.cos(elapsed * 0.22) * 0.5, 18.4);
        camera.lookAt(0, 0.5, -1.2);
      } else {
        const leadBall = st.balls[0];
        const targetLookZ = leadBall ? THREE.MathUtils.clamp(toWorldZ(leadBall.y) * 0.16 - 0.5, -2.4, 1.3) : -0.5;
        camera.position.x += (sx - camera.position.x) * Math.min(1, dt * 8);
        camera.position.y += (16.0 + sy - camera.position.y) * Math.min(1, dt * 8);
        camera.position.z += (18.2 - camera.position.z) * Math.min(1, dt * 8);
        camera.lookAt(0, 0.25, targetLookZ);
      }

      studio.render(camera);

      hudAccum += dt;
      if (hudAccum >= 0.06) {
        hudAccum = 0;
        const waitingLaunch = st.balls.some((b) => b.inShooterLane && b.y < 5.0);
        setHud({
          score: st.score,
          ballsRemaining: st.ballsRemaining,
          multiplier: st.multiplier,
          plungerCharge: st.plungerCharge,
          ballSave: st.ballSaveTimer,
          multiball: st.multiballActive,
          tilted: st.tilted,
          tiltHeat: st.tiltHeat,
          banner: st.lastBanner,
          waitingLaunch,
        });
      }
    });

    return () => {
      unsubTempo();
      unsubTheme();
      woodTex.map.dispose();
      woodTex.normalMap.dispose();
      woodTex.roughnessMap.dispose();
      stopLoop();
      ro.disconnect();
      studio.dispose();
    };
  }, [runId, packId]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#160f0b] select-none">
      <div ref={mountRef} className="h-full w-full" />

      {phase !== 'title' && (
        <>
          {/* Compact Top-Left Telemetry */}
          <div className="pointer-events-none fixed left-4 top-16 z-20 flex flex-col gap-1.5">
            <div className="rounded-lg border border-amber-500/30 bg-[#140e0a]/88 px-3.5 py-2 shadow-lg">
              <div className="text-[10px] font-semibold tracking-[0.18em] text-amber-400/80 uppercase">
                Score
              </div>
              <div className="font-mono text-2xl font-bold leading-tight text-amber-50 tabular-nums">
                {hud.score.toLocaleString()}
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <div className="rounded-md border border-amber-500/25 bg-[#140e0a]/88 px-2.5 py-1 text-xs font-semibold text-amber-200 tabular-nums">
                Balls {hud.ballsRemaining}/{INITIAL_BALLS}
              </div>
              <div className="rounded-md border border-sky-400/25 bg-[#0e1520]/88 px-2.5 py-1 text-xs font-semibold text-sky-300 tabular-nums">
                {hud.multiplier}×
              </div>
              {hud.ballSave > 0 && (
                <div className="rounded-md border border-emerald-400/40 bg-emerald-950/90 px-2 py-1 text-[11px] font-semibold text-emerald-300 tabular-nums">
                  Save {Math.ceil(hud.ballSave)}s
                </div>
              )}
            </div>
            <StagePackBar
              defaultLabel="Warm Parlor"
              masterLabel="Midnight Hall"
              activePack={packId}
              unlocked={masterUnlocked}
              unlockPts={500}
              masterAccentClass="bg-indigo-400 text-[#0A0D13]"
              onSelect={setPackId}
            />
          </div>

          {/* Center Event Banner */}
          {(hud.banner || hud.multiball || hud.tilted) && (
            <div className="pointer-events-none fixed left-1/2 top-20 z-20 -translate-x-1/2">
              <div
                className={`rounded-md border px-4 py-1.5 text-xs font-bold tracking-[0.16em] uppercase shadow-lg ${
                  hud.tilted
                    ? 'border-rose-500/60 bg-rose-950/92 text-rose-200'
                    : 'border-amber-400/50 bg-[#1a120a]/92 text-amber-200'
                }`}
              >
                {hud.tilted ? 'TILT — FLIPPERS LOCKED' : hud.banner ?? 'MULTIBALL ACTIVE'}
              </div>
            </div>
          )}

          {/* Bottom Tactile Controls & Plunger Gauge */}
          <div className="fixed bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2.5">
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                touchInputRef.current.left = true;
              }}
              onPointerUp={() => (touchInputRef.current.left = false)}
              onPointerLeave={() => (touchInputRef.current.left = false)}
              onPointerCancel={() => (touchInputRef.current.left = false)}
              className="rounded-lg border border-amber-400/40 bg-[#1a120b]/90 px-5 py-2.5 text-xs font-bold tracking-wider text-amber-100 uppercase active:scale-95 active:bg-amber-500/30"
            >
              Left [A/←]
            </button>

            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                touchInputRef.current.nudgeQueued = true;
              }}
              className="rounded-lg border border-slate-500/40 bg-[#12161f]/90 px-3 py-2.5 text-[11px] font-semibold tracking-wider text-slate-200 uppercase active:scale-95"
              title={`Tilt Heat ${Math.round((hud.tiltHeat / TILT_LIMIT) * 100)}%`}
            >
              Nudge [W]
            </button>

            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                touchInputRef.current.plunger = true;
              }}
              onPointerUp={() => (touchInputRef.current.plunger = false)}
              onPointerLeave={() => (touchInputRef.current.plunger = false)}
              onPointerCancel={() => (touchInputRef.current.plunger = false)}
              className={`relative overflow-hidden rounded-lg border px-4 py-2.5 text-xs font-bold tracking-wider uppercase active:scale-95 ${
                hud.waitingLaunch
                  ? 'border-amber-400 bg-amber-500/25 text-amber-100'
                  : 'border-amber-500/30 bg-[#1a120b]/90 text-amber-300/80'
              }`}
            >
              <span
                className="absolute inset-y-0 left-0 bg-amber-500/45 transition-all duration-75"
                style={{ width: `${Math.round(hud.plungerCharge * 100)}%` }}
              />
              <span className="relative z-10">
                {hud.waitingLaunch ? 'Hold Launch [Space]' : `Save ${Math.ceil((hud.ballSave / BALL_SAVE_SECONDS) * 100)}%`}
              </span>
            </button>

            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                touchInputRef.current.right = true;
              }}
              onPointerUp={() => (touchInputRef.current.right = false)}
              onPointerLeave={() => (touchInputRef.current.right = false)}
              onPointerCancel={() => (touchInputRef.current.right = false)}
              className="rounded-lg border border-amber-400/40 bg-[#1a120b]/90 px-5 py-2.5 text-xs font-bold tracking-wider text-amber-100 uppercase active:scale-95 active:bg-amber-500/30"
            >
              Right [D/→]
            </button>
          </div>
        </>
      )}
    </div>
  );
}
