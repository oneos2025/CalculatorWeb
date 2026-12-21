import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Lock } from 'lucide-react';
import {
  APEX_ARENA_UNLOCK_PTS,
  APEX_BUMPERS,
  calculateDriftScore,
  createDriftRinkState,
  DriftArenaId,
  DriftMode,
  DriftRinkState,
  GOAL_HALF_W,
  MALLET_RADIUS,
  PUCK_RADIUS,
  RINK_HALF_L,
  RINK_HALF_W,
  stepDriftRink,
} from '../../engines/drift-rink/engine';
import { soundEngine } from '../../utils/audio';
import { getGamepadInput, triggerGamepadRumble } from '../../utils/gamepad';
import {
  getActiveModifierTempoScale,
  getCabinetFinish,
  isExtraEquipped,
  loadProgression,
  subscribeProgression,
} from '../../utils/progression';
import { createWoodPBRTextures } from '../../utils/threeMaterials';
import { createBeveledBox } from '../../utils/threePrimitives';
import { createContactShadowTexture, createStudioScene } from '../../utils/threeSetup';
import { RunOutcome, ShellPhase } from '../ModuleShell';

interface DriftRink3DProps {
  phase: ShellPhase;
  runId: number;
  touchControls: boolean;
  onSessionEnd: (outcome: RunOutcome) => void;
}

const MODE_OPTIONS: { id: DriftMode; label: string }[] = [
  { id: 'ai-casual', label: 'Casual AI' },
  { id: 'ai-tactician', label: 'Tactician AI' },
  { id: 'ai-master', label: 'Master AI' },
  { id: 'local-2p', label: 'Local 2-Seat' },
];

const MAX_SPARKS = 96;
const TRAIL_COUNT = 8;

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

function createRinkDeckTexture(accentHex: number, maxAniso: number): THREE.CanvasTexture {
  const w = 1024;
  const h = 1860;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const accent = `#${accentHex.toString(16).padStart(6, '0')}`;

  // Frosted obsidian-slate airflow surface
  const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, 60, w * 0.5, h * 0.5, h * 0.62);
  bg.addColorStop(0, '#131d2d');
  bg.addColorStop(0.58, '#0c1320');
  bg.addColorStop(1, '#070b13');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Micro airflow vent matrix
  ctx.fillStyle = 'rgba(148, 163, 184, 0.08)';
  for (let y = 36; y < h - 32; y += 28) {
    const offset = ((y / 28) % 2) * 14;
    for (let x = 28 + offset; x < w - 24; x += 28) {
      ctx.beginPath();
      ctx.arc(x, y, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Crisp perimeter border line
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.2)';
  ctx.lineWidth = 6;
  ctx.strokeRect(24, 24, w - 48, h - 48);

  // Subtle vertical center guide
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(w * 0.5, 24);
  ctx.lineTo(w * 0.5, h - 24);
  ctx.stroke();

  // Centerline & face-off rings
  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.72;
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(24, h * 0.5);
  ctx.lineTo(w - 24, h * 0.5);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.5, 165, 0, Math.PI * 2);
  ctx.stroke();

  ctx.globalAlpha = 0.22;
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.5, 34, 0, Math.PI * 2);
  ctx.fill();

  ctx.globalAlpha = 0.75;
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.5, 34, 0, Math.PI * 2);
  ctx.stroke();

  // Blue tactical zone lines
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.32)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(24, h * 0.27);
  ctx.lineTo(w - 24, h * 0.27);
  ctx.moveTo(24, h * 0.73);
  ctx.lineTo(w - 24, h * 0.73);
  ctx.stroke();

  // Corner face-off rings
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.16)';
  ctx.lineWidth = 4;
  for (const [cx, cy] of [
    [w * 0.24, h * 0.19],
    [w * 0.76, h * 0.19],
    [w * 0.24, h * 0.81],
    [w * 0.76, h * 0.81],
  ]) {
    ctx.beginPath();
    ctx.arc(cx, cy, 72, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 10, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(226, 232, 240, 0.22)';
    ctx.fill();
  }

  // Goal creases (Seat 2 top rose, Seat 1 bottom cyan)
  const drawCrease = (cy: number, dir: number, color: string) => {
    ctx.save();
    ctx.globalAlpha = 0.2;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(w * 0.5, cy, 182, dir > 0 ? 0 : Math.PI, dir > 0 ? Math.PI : Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.85;
    ctx.strokeStyle = color;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(w * 0.5, cy, 182, dir > 0 ? 0 : Math.PI, dir > 0 ? Math.PI : Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  };
  drawCrease(24, 1, '#fb7185');
  drawCrease(h - 24, -1, '#38bdf8');

  // Subtle brushed sheen gradient down the center
  const sheen = ctx.createLinearGradient(0, 0, w, 0);
  sheen.addColorStop(0, 'rgba(255,255,255,0)');
  sheen.addColorStop(0.5, 'rgba(255,255,255,0.035)');
  sheen.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function createMalletMesh(primaryHex: number, rimHex: number): THREE.Group {
  const g = new THREE.Group();
  const baseProfile = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(MALLET_RADIUS * 0.96, 0),
    new THREE.Vector2(MALLET_RADIUS, 0.08),
    new THREE.Vector2(MALLET_RADIUS * 0.98, 0.24),
    new THREE.Vector2(MALLET_RADIUS * 0.82, 0.34),
    new THREE.Vector2(MALLET_RADIUS * 0.44, 0.36),
    new THREE.Vector2(MALLET_RADIUS * 0.32, 0.52),
    new THREE.Vector2(MALLET_RADIUS * 0.38, 0.78),
    new THREE.Vector2(MALLET_RADIUS * 0.28, 0.96),
    new THREE.Vector2(0, 1.0),
  ];
  const latheGeo = new THREE.LatheGeometry(baseProfile, 28);
  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: primaryHex,
    roughness: 0.22,
    metalness: 0.32,
    clearcoat: 0.88,
    clearcoatRoughness: 0.14,
  });
  const body = new THREE.Mesh(latheGeo, bodyMat);
  body.castShadow = true;
  body.receiveShadow = true;

  const rimMat = new THREE.MeshStandardMaterial({
    color: rimHex,
    emissive: rimHex,
    emissiveIntensity: 0.55,
    roughness: 0.2,
    metalness: 0.75,
  });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(MALLET_RADIUS * 0.86, 0.055, 10, 28), rimMat);
  ring.rotation.x = Math.PI * 0.5;
  ring.position.y = 0.24;

  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.21, 0.06, 18), rimMat);
  cap.position.y = 0.98;

  g.add(body, ring, cap);
  return g;
}

export function DriftRink3D({ phase, runId, touchControls, onSessionEnd }: DriftRink3DProps) {
  const [mode, setMode] = useState<DriftMode>('ai-tactician');
  const [arena, setArena] = useState<DriftArenaId>('standard');
  const [apexUnlocked, setApexUnlocked] = useState(() => loadProgression().xp >= APEX_ARENA_UNLOCK_PTS);
  const [score1, setScore1] = useState(0);
  const [score2, setScore2] = useState(0);
  const [speedLabel, setSpeedLabel] = useState(0);
  const [goalFlash, setGoalFlash] = useState<'p1' | 'p2' | null>(null);

  const mountRef = useRef<HTMLDivElement>(null);
  const phaseRef = useRef<ShellPhase>(phase);
  phaseRef.current = phase;
  const onSessionEndRef = useRef(onSessionEnd);
  onSessionEndRef.current = onSessionEnd;
  const stateRef = useRef<DriftRinkState>(createDriftRinkState(mode, arena));
  const keysRef = useRef<Set<string>>(new Set());
  const pointerTargetRef = useRef<{ x: number | null; z: number | null }>({ x: null, z: null });
  const reportedRef = useRef(false);
  const flashTimerRef = useRef<number>(0);

  useEffect(() => {
    return subscribeProgression((p) => {
      const unlocked = p.xp >= APEX_ARENA_UNLOCK_PTS;
      setApexUnlocked(unlocked);
      if (!unlocked) setArena('standard');
    });
  }, []);

  const selectMode = (next: DriftMode) => {
    setMode(next);
    stateRef.current = createDriftRinkState(next, arena);
    reportedRef.current = false;
    setScore1(0);
    setScore2(0);
    setSpeedLabel(0);
    setGoalFlash(null);
  };

  const selectArena = (next: DriftArenaId) => {
    if (next === 'apex-arena' && !apexUnlocked) return;
    setArena(next);
    stateRef.current = createDriftRinkState(mode, next);
    reportedRef.current = false;
    setScore1(0);
    setScore2(0);
    setSpeedLabel(0);
    setGoalFlash(null);
  };

  useEffect(() => {
    stateRef.current = createDriftRinkState(mode, arena);
    reportedRef.current = false;
    setScore1(0);
    setScore2(0);
    setSpeedLabel(0);
    setGoalFlash(null);
  }, [runId, mode, arena]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const studio = createStudioScene(mount, {
      backgroundColor: 0x070a12,
      fogColor: 0x0a0f1c,
      fogExp2: 0.011,
      exposure: 1.15,
      envTheme: 'neon',
      bloom: { strength: 0.36, radius: 0.38, threshold: 0.85 },
    });
    const { scene, renderer, maxAnisotropy } = studio;
    renderer.domElement.setAttribute('data-testid', 'drift-rink-canvas');

    const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.5, 160);
    camera.position.set(0, 19.5, 22.8);
    camera.lookAt(0, 0, 0.9);

    // Warm-cool architectural studio lighting
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e1b2e, 0.85);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xf8fafc, 2.25);
    keyLight.position.set(9, 26, 15);
    if (!studio.isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.left = -12;
      keyLight.shadow.camera.right = 12;
      keyLight.shadow.camera.top = 16;
      keyLight.shadow.camera.bottom = -16;
      keyLight.shadow.bias = -0.0004;
    }
    scene.add(keyLight);

    const rimCyan = new THREE.DirectionalLight(0x38bdf8, 0.95);
    rimCyan.position.set(-14, 10, 12);
    const rimRose = new THREE.DirectionalLight(0xfb7185, 0.72);
    rimRose.position.set(14, 10, -14);
    scene.add(rimCyan, rimRose);

    // Subtle dark architectural floor beneath table
    const studioFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(140, 140),
      new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.88, metalness: 0.14 })
    );
    studioFloor.rotation.x = -Math.PI * 0.5;
    studioFloor.position.y = -2.4;
    studioFloor.receiveShadow = true;
    scene.add(studioFloor);

    // Live Cabinet Finish wiring
    const initialProg = loadProgression();
    const initialFinish = getCabinetFinish(initialProg.selectedThemeId);

    const buildCabinetTex = (woodBaseHex: string, woodStreakHex: string) =>
      createWoodPBRTextures(woodBaseHex, woodStreakHex, maxAnisotropy, 3, 1);

    let cabinetTexSet = buildCabinetTex(initialFinish.woodBaseHex, initialFinish.woodStreakHex);
    const cabinetMat = new THREE.MeshPhysicalMaterial({
      map: cabinetTexSet.map,
      normalMap: cabinetTexSet.normalMap,
      roughnessMap: cabinetTexSet.roughnessMap,
      roughness: 0.42,
      metalness: 0.08,
      clearcoat: 0.48,
      clearcoatRoughness: 0.28,
    });
    const metalTrimMat = new THREE.MeshStandardMaterial({
      color: initialFinish.metalHex,
      roughness: 0.26,
      metalness: 0.88,
    });
    const accentGlowMat = new THREE.MeshBasicMaterial({ color: initialFinish.glowHex });

    // Frosted airflow rink deck
    let deckTex = createRinkDeckTexture(initialFinish.glowHex, maxAnisotropy);
    const deckMat = new THREE.MeshPhysicalMaterial({
      map: deckTex,
      roughness: 0.28,
      metalness: 0.12,
      clearcoat: 0.55,
      clearcoatRoughness: 0.22,
    });

    const tableGroup = new THREE.Group();
    scene.add(tableGroup);

    const deckMesh = new THREE.Mesh(new THREE.BoxGeometry(RINK_HALF_W * 2, 0.5, RINK_HALF_L * 2), deckMat);
    deckMesh.position.y = -0.25;
    deckMesh.receiveShadow = true;
    tableGroup.add(deckMesh);

    // Recessed dark structural apron + flared support plinth
    const apron = new THREE.Mesh(
      createBeveledBox(RINK_HALF_W * 2 + 1.5, 1.35, RINK_HALF_L * 2 + 1.6, 0.22, 2),
      cabinetMat
    );
    apron.position.y = -1.08;
    apron.receiveShadow = true;
    apron.castShadow = true;
    tableGroup.add(apron);

    const plinth = new THREE.Mesh(
      createBeveledBox(RINK_HALF_W * 1.55, 1.0, RINK_HALF_L * 1.55, 0.18, 2),
      new THREE.MeshStandardMaterial({ color: 0x0e1422, roughness: 0.65, metalness: 0.55 })
    );
    plinth.position.y = -1.95;
    tableGroup.add(plinth);

    // Chamfered side rails with brushed metal cap inlays & slim LED guides
    const railH = 0.78;
    const railThick = 0.78;
    const sideRailGeo = createBeveledBox(railThick, railH, RINK_HALF_L * 2 + 1.56, 0.14, 2);
    const sideCapGeo = createBeveledBox(railThick * 0.62, 0.12, RINK_HALF_L * 2 + 1.2, 0.04, 1);
    const sideLedGeo = new THREE.BoxGeometry(0.08, 0.1, RINK_HALF_L * 2 - 0.6);

    for (const side of [-1, 1]) {
      const rx = side * (RINK_HALF_W + railThick * 0.5);
      const rail = new THREE.Mesh(sideRailGeo, cabinetMat);
      rail.position.set(rx, railH * 0.5 - 0.08, 0);
      rail.castShadow = true;
      rail.receiveShadow = true;

      const cap = new THREE.Mesh(sideCapGeo, metalTrimMat);
      cap.position.set(rx, railH - 0.06, 0);

      const led = new THREE.Mesh(sideLedGeo, accentGlowMat);
      led.position.set(side * (RINK_HALF_W + 0.02), 0.24, 0);

      tableGroup.add(rail, cap, led);
    }

    // End rails split around recessed goal mouths
    const endSegLen = RINK_HALF_W - GOAL_HALF_W;
    const endSegGeo = createBeveledBox(endSegLen + 0.12, railH, railThick, 0.14, 2);
    const endCapGeo = createBeveledBox(endSegLen - 0.08, 0.12, railThick * 0.62, 0.04, 1);
    const pocketFloorGeo = new THREE.BoxGeometry(GOAL_HALF_W * 2 + 0.18, 0.16, 1.05);
    const goalBackGeo = createBeveledBox(GOAL_HALF_W * 2 + 0.4, railH + 0.12, 0.26, 0.06, 2);
    const goalBridgeGeo = createBeveledBox(GOAL_HALF_W * 2 + 0.52, 0.2, 0.58, 0.06, 2);

    const p1GoalMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    const p2GoalMat = new THREE.MeshBasicMaterial({ color: 0xfb7185 });

    for (const end of [-1, 1]) {
      const ez = end * (RINK_HALF_L + railThick * 0.5);
      for (const side of [-1, 1]) {
        const sx = side * (GOAL_HALF_W + endSegLen * 0.5);
        const seg = new THREE.Mesh(endSegGeo, cabinetMat);
        seg.position.set(sx, railH * 0.5 - 0.08, ez);
        seg.castShadow = true;
        seg.receiveShadow = true;
        const cap = new THREE.Mesh(endCapGeo, metalTrimMat);
        cap.position.set(sx, railH - 0.06, ez);
        tableGroup.add(seg, cap);
      }

      // Recessed glowing goal slot
      const pocketMat = end === 1 ? p1GoalMat : p2GoalMat;
      const pocketFloor = new THREE.Mesh(pocketFloorGeo, new THREE.MeshStandardMaterial({
        color: 0x050811,
        emissive: end === 1 ? 0x0284c7 : 0xe11d48,
        emissiveIntensity: 0.72,
        roughness: 0.3,
      }));
      pocketFloor.position.set(0, -0.06, end * (RINK_HALF_L + 0.5));
      const back = new THREE.Mesh(goalBackGeo, metalTrimMat);
      back.position.set(0, railH * 0.48 - 0.06, end * (RINK_HALF_L + 0.96));
      const bridge = new THREE.Mesh(goalBridgeGeo, metalTrimMat);
      bridge.position.set(0, railH + 0.08, end * (RINK_HALF_L + 0.36));
      const goalStrip = new THREE.Mesh(new THREE.BoxGeometry(GOAL_HALF_W * 2, 0.09, 0.1), pocketMat);
      goalStrip.position.set(0, 0.02, end * (RINK_HALF_L + 0.06));
      tableGroup.add(pocketFloor, back, bridge, goalStrip);
    }

    // Mallets + Contact Shadows
    const shadowTex = createContactShadowTexture();
    const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.55, depthWrite: false });
    const malletShadowGeo = new THREE.PlaneGeometry(MALLET_RADIUS * 2.8, MALLET_RADIUS * 2.8);

    const p1Mallet = createMalletMesh(0x0ea5e9, 0x7dd3fc);
    const p2Mallet = createMalletMesh(0xf43f5e, 0xfda4af);
    const p1Shadow = new THREE.Mesh(malletShadowGeo, shadowMat);
    const p2Shadow = new THREE.Mesh(malletShadowGeo, shadowMat);
    p1Shadow.rotation.x = -Math.PI * 0.5;
    p2Shadow.rotation.x = -Math.PI * 0.5;
    p1Shadow.position.y = 0.015;
    p2Shadow.position.y = 0.015;
    tableGroup.add(p1Mallet, p2Mallet, p1Shadow, p2Shadow);

    // Chrome-rimmed kinetic puck + trailing afterglow discs
    const puckGroup = new THREE.Group();
    const puckBody = new THREE.Mesh(
      new THREE.CylinderGeometry(PUCK_RADIUS, PUCK_RADIUS * 1.03, 0.22, 24),
      new THREE.MeshPhysicalMaterial({
        color: 0xf8fafc,
        roughness: 0.18,
        metalness: 0.65,
        clearcoat: 0.9,
      })
    );
    puckBody.position.y = 0.11;
    puckBody.castShadow = true;
    const puckCoreMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
    const puckRing = new THREE.Mesh(new THREE.TorusGeometry(PUCK_RADIUS * 0.72, 0.045, 8, 24), puckCoreMat);
    puckRing.rotation.x = Math.PI * 0.5;
    puckRing.position.y = 0.23;
    const puckCenter = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.04, 16), puckCoreMat);
    puckCenter.position.y = 0.22;
    puckGroup.add(puckBody, puckRing, puckCenter);
    tableGroup.add(puckGroup);

    const puckShadow = new THREE.Mesh(new THREE.PlaneGeometry(PUCK_RADIUS * 3.0, PUCK_RADIUS * 3.0), shadowMat);
    puckShadow.rotation.x = -Math.PI * 0.5;
    puckShadow.position.y = 0.012;
    tableGroup.add(puckShadow);

    // Master Stage Pack: Apex Arena Brushed-Gold Deflector Bumpers
    const bumperGroup = new THREE.Group();
    const bumperMat = new THREE.MeshPhysicalMaterial({
      color: 0xd4a438,
      metalness: 0.9,
      roughness: 0.22,
      clearcoat: 0.65,
    });
    const bumperHaloMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
    const bumperHalos: THREE.Mesh[] = [];
    for (const b of APEX_BUMPERS) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(b.radius * 0.92, b.radius, 0.52, 24), bumperMat);
      post.position.set(b.x, 0.26, b.z);
      post.castShadow = true;
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(b.radius * 0.62, b.radius * 0.72, 0.14, 24),
        new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.35, metalness: 0.7 })
      );
      cap.position.set(b.x, 0.56, b.z);
      const halo = new THREE.Mesh(new THREE.TorusGeometry(b.radius + 0.04, 0.05, 10, 28), bumperHaloMat);
      halo.rotation.x = Math.PI * 0.5;
      halo.position.set(b.x, 0.24, b.z);
      bumperHalos.push(halo);
      bumperGroup.add(post, cap, halo);
    }
    bumperGroup.visible = stateRef.current.arena === 'apex-arena';
    tableGroup.add(bumperGroup);

    const trailHistory: { x: number; z: number }[] = Array.from({ length: TRAIL_COUNT }, () => ({ x: 0, z: 0 }));
    const trailMeshes: THREE.Mesh[] = [];
    for (let i = 0; i < TRAIL_COUNT; i++) {
      const m = new THREE.Mesh(
        new THREE.CircleGeometry(PUCK_RADIUS * (0.85 - i * 0.08), 16),
        new THREE.MeshBasicMaterial({
          color: 0xfbbf24,
          transparent: true,
          opacity: (1 - i / TRAIL_COUNT) * 0.26,
          depthWrite: false,
        })
      );
      m.rotation.x = -Math.PI * 0.5;
      m.position.y = 0.02 + (TRAIL_COUNT - i) * 0.002;
      tableGroup.add(m);
      trailMeshes.push(m);
    }

    // Impact sparks pool
    interface Spark {
      active: boolean;
      x: number;
      y: number;
      z: number;
      vx: number;
      vy: number;
      vz: number;
      life: number;
      maxLife: number;
      color: number;
    }
    const sparks: Spark[] = Array.from({ length: MAX_SPARKS }, () => ({
      active: false,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      life: 0,
      maxLife: 0.4,
      color: 0xffffff,
    }));
    const sparkMesh = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(0.11, 0),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      MAX_SPARKS
    );
    sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    sparkMesh.count = 0;
    tableGroup.add(sparkMesh);

    const spawnBurst = (x: number, z: number, count: number, color: number, power = 1) => {
      let spawned = 0;
      for (let i = 0; i < sparks.length && spawned < count; i++) {
        const sp = sparks[i];
        if (sp.active) continue;
        const ang = Math.random() * Math.PI * 2;
        const spd = (2.5 + Math.random() * 6.5) * power;
        sp.active = true;
        sp.x = x;
        sp.y = 0.28;
        sp.z = z;
        sp.vx = Math.cos(ang) * spd;
        sp.vy = 2.0 + Math.random() * 4.5 * power;
        sp.vz = Math.sin(ang) * spd;
        sp.life = 0.28 + Math.random() * 0.28;
        sp.maxLife = sp.life;
        sp.color = color;
        spawned++;
      }
    };

    let prismIceActive = isExtraEquipped(loadProgression(), 'drift-prism-ice');
    let auroraTrailActive = isExtraEquipped(loadProgression(), 'trail-aurora');
    let solarTrailActive = isExtraEquipped(loadProgression(), 'trail-solar');
    if (prismIceActive) {
      accentGlowMat.color.setHex(0x22d3ee);
    }

    // Subscribe to live Studio Cabinet Finish & Vault Extras updates
    const unsubProg = subscribeProgression((nextProg) => {
      prismIceActive = isExtraEquipped(nextProg, 'drift-prism-ice');
      auroraTrailActive = isExtraEquipped(nextProg, 'trail-aurora');
      solarTrailActive = isExtraEquipped(nextProg, 'trail-solar');
      const nextFinish = getCabinetFinish(nextProg.selectedThemeId);
      const nextCabinetSet = buildCabinetTex(nextFinish.woodBaseHex, nextFinish.woodStreakHex);
      cabinetTexSet.map.dispose();
      cabinetTexSet.normalMap.dispose();
      cabinetTexSet.roughnessMap.dispose();
      cabinetTexSet = nextCabinetSet;
      cabinetMat.map = nextCabinetSet.map;
      cabinetMat.normalMap = nextCabinetSet.normalMap;
      cabinetMat.roughnessMap = nextCabinetSet.roughnessMap;
      cabinetMat.needsUpdate = true;
      metalTrimMat.color.setHex(nextFinish.metalHex);
      const glowColor = prismIceActive
        ? 0x22d3ee
        : auroraTrailActive
        ? 0x67e8f9
        : solarTrailActive
        ? 0xfb923c
        : nextFinish.glowHex;
      accentGlowMat.color.setHex(glowColor);

      const nextDeck = createRinkDeckTexture(glowColor, maxAnisotropy);
      deckTex.dispose();
      deckTex = nextDeck;
      deckMat.map = nextDeck;
      deckMat.needsUpdate = true;
    });

    // Pointer raycast onto rink plane (y = 0)
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const rinkPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hitPoint = new THREE.Vector3();

    const updatePointerTarget = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      if (raycaster.ray.intersectPlane(rinkPlane, hitPoint)) {
        pointerTargetRef.current.x = hitPoint.x;
        pointerTargetRef.current.z = hitPoint.z;
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (phaseRef.current !== 'active') return;
      updatePointerTarget(e.clientX, e.clientY);
    };
    const onPointerDown = (e: PointerEvent) => {
      if (phaseRef.current !== 'active') return;
      updatePointerTarget(e.clientX, e.clientY);
    };
    const onPointerLeave = () => {
      pointerTargetRef.current.x = null;
      pointerTargetRef.current.z = null;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
        if (k.startsWith('arrow')) e.preventDefault();
        keysRef.current.add(k);
        // Switch smoothly from pointer to keyboard when driving keys
        if (['w', 'a', 's', 'd'].includes(k)) {
          pointerTargetRef.current.x = null;
          pointerTargetRef.current.z = null;
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => keysRef.current.delete(e.key.toLowerCase());
    const clearInputs = () => {
      keysRef.current.clear();
      pointerTargetRef.current.x = null;
      pointerTargetRef.current.z = null;
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearInputs);

    const updateSize = () => {
      const aspect = Math.max(1, mount.clientWidth) / Math.max(1, mount.clientHeight);
      camera.fov = aspect < 0.9 ? 54 : 42;
      camera.position.set(0, aspect < 0.9 ? 25.5 : 19.2, aspect < 0.9 ? 27.5 : 22.6);
      camera.lookAt(0, 0, 0.8);
      studio.resize(mount.clientWidth, mount.clientHeight, camera);
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(mount);

    let lastScore1 = 0;
    let lastScore2 = 0;
    let lastSpeedInt = 0;

    let tempoScale = getActiveModifierTempoScale();
    const unsubTempo = subscribeProgression((next) => {
      tempoScale = getActiveModifierTempoScale(next);
    });

    const stopLoop = studio.startLoop((dt, elapsed) => {
      const s = stateRef.current;

      if (phaseRef.current === 'active' && s.status === 'playing') {
        const keys = keysRef.current;
        const gp = getGamepadInput();
        const kb1X = (keys.has('d') ? 1 : 0) - (keys.has('a') ? 1 : 0);
        const kb1Z = (keys.has('s') ? 1 : 0) - (keys.has('w') ? 1 : 0);
        const kb2X = (keys.has('arrowright') ? 1 : 0) - (keys.has('arrowleft') ? 1 : 0);
        const kb2Z = (keys.has('arrowdown') ? 1 : 0) - (keys.has('arrowup') ? 1 : 0);

        const move1X = gp.connected && Math.abs(gp.lx) > 0.12 ? gp.lx : s.mode === 'local-2p' ? kb1X : kb1X || kb2X;
        const move1Z = gp.connected && Math.abs(gp.ly) > 0.12 ? gp.ly : s.mode === 'local-2p' ? kb1Z : kb1Z || kb2Z;

        const simDt = Math.min(0.065, dt * tempoScale);
        stepDriftRink(s, simDt, {
          p1TargetX: gp.connected && (Math.abs(gp.lx) > 0.12 || Math.abs(gp.ly) > 0.12) ? null : pointerTargetRef.current.x,
          p1TargetZ: gp.connected && (Math.abs(gp.lx) > 0.12 || Math.abs(gp.ly) > 0.12) ? null : pointerTargetRef.current.z,
          p1MoveX: move1X,
          p1MoveZ: move1Z,
          p2MoveX: kb2X,
          p2MoveZ: kb2Z,
        });

        for (const ev of s.events) {
          if (ev.type === 'mallet_hit') {
            soundEngine.play('hit');
            triggerGamepadRumble('hit');
            spawnBurst(ev.x, ev.z, 10, 0x7dd3fc, ev.intensity ?? 0.6);
          } else if (ev.type === 'wall_hit') {
            soundEngine.play('click');
            triggerGamepadRumble('light');
            spawnBurst(ev.x, ev.z, 6, 0xfbbf24, (ev.intensity ?? 0.4) * 0.7);
          } else if (ev.type === 'bumper_hit') {
            if (prismIceActive) {
              soundEngine.playExtraCue('drift-prism-ice');
            } else {
              soundEngine.play('dash');
            }
            triggerGamepadRumble('hit');
            spawnBurst(ev.x, ev.z, 14, prismIceActive ? 0x67e8f9 : 0xfbbf24, (ev.intensity ?? 0.65) * 1.15);
          } else if (ev.type === 'goal_p1') {
            if (prismIceActive) {
              soundEngine.playExtraCue('drift-prism-ice');
            } else if (auroraTrailActive) {
              soundEngine.playExtraCue('trail-aurora');
            } else if (solarTrailActive) {
              soundEngine.playExtraCue('trail-solar');
            } else {
              soundEngine.play('pickup');
            }
            triggerGamepadRumble('boost');
            spawnBurst(ev.x, ev.z, 26, prismIceActive ? 0xa78bfa : 0x38bdf8, 1.35);
            setGoalFlash('p1');
            flashTimerRef.current = 0.85;
          } else if (ev.type === 'goal_p2') {
            soundEngine.play('hurt');
            triggerGamepadRumble('damage');
            spawnBurst(ev.x, ev.z, 26, 0xfb7185, 1.35);
            setGoalFlash('p2');
            flashTimerRef.current = 0.85;
          } else if (ev.type === 'end' && !reportedRef.current) {
            reportedRef.current = true;
            const won = s.winner === 1;
            const score = calculateDriftScore(s);
            if (won) triggerGamepadRumble('win');
            setTimeout(() => {
              onSessionEndRef.current({
                score,
                won,
                summaryLabel: `${s.score1} – ${s.score2} · Peak ${Math.round(s.maxPuckSpeed * 4.2)} km/h`,
                metrics: [
                  { label: 'Result', value: `${s.score1} – ${s.score2}` },
                  { label: 'Rally Hits', value: String(s.rallyHits) },
                  { label: 'Score', value: score.toLocaleString() },
                ],
              });
            }, 580);
          }
        }
      }

      if (flashTimerRef.current > 0) {
        flashTimerRef.current = Math.max(0, flashTimerRef.current - dt);
        if (flashTimerRef.current === 0) setGoalFlash(null);
      }

      if (s.score1 !== lastScore1) {
        lastScore1 = s.score1;
        setScore1(s.score1);
      }
      if (s.score2 !== lastScore2) {
        lastScore2 = s.score2;
        setScore2(s.score2);
      }
      const kmh = Math.round(Math.hypot(s.puck.vx, s.puck.vz) * 4.2);
      if (Math.abs(kmh - lastSpeedInt) >= 2 || (kmh === 0 && lastSpeedInt !== 0)) {
        lastSpeedInt = kmh;
        setSpeedLabel(kmh);
      }

      // Update mallets, puck, shadows
      p1Mallet.position.set(s.p1.x, 0, s.p1.z);
      p2Mallet.position.set(s.p2.x, 0, s.p2.z);
      p1Shadow.position.set(s.p1.x, 0.015, s.p1.z);
      p2Shadow.position.set(s.p2.x, 0.015, s.p2.z);

      puckGroup.position.set(s.puck.x, 0, s.puck.z);
      puckShadow.position.set(s.puck.x, 0.012, s.puck.z);
      bumperGroup.visible = s.arena === 'apex-arena';
      if (bumperGroup.visible) {
        const pulse = 1 + Math.sin(elapsed * 4.2) * 0.035;
        for (const h of bumperHalos) h.scale.set(pulse, pulse, 1);
      }
      const speedNorm = Math.min(1, Math.hypot(s.puck.vx, s.puck.vz) / 24);
      const activePuckHex = prismIceActive
        ? speedNorm > 0.55
          ? 0xa78bfa
          : 0x22d3ee
        : auroraTrailActive
        ? 0x22d3ee
        : solarTrailActive
        ? 0xfb923c
        : speedNorm > 0.68
        ? 0x38bdf8
        : 0xfbbf24;
      puckCoreMat.color.setHex(activePuckHex);

      // Update trail
      for (let i = TRAIL_COUNT - 1; i > 0; i--) {
        trailHistory[i].x = trailHistory[i - 1].x;
        trailHistory[i].z = trailHistory[i - 1].z;
      }
      trailHistory[0].x = s.puck.x;
      trailHistory[0].z = s.puck.z;
      for (let i = 0; i < TRAIL_COUNT; i++) {
        trailMeshes[i].position.set(trailHistory[i].x, 0.02 + (TRAIL_COUNT - i) * 0.002, trailHistory[i].z);
        const trailHex = prismIceActive && i % 2 === 1 ? 0xc084fc : activePuckHex;
        (trailMeshes[i].material as THREE.MeshBasicMaterial).color.setHex(trailHex);
      }

      // Update spark pool
      let activeCount = 0;
      for (let i = 0; i < sparks.length; i++) {
        const sp = sparks[i];
        if (!sp.active) continue;
        sp.life -= dt;
        if (sp.life <= 0) {
          sp.active = false;
          continue;
        }
        sp.vy -= 14 * dt;
        sp.x += sp.vx * dt;
        sp.y = Math.max(0.08, sp.y + sp.vy * dt);
        sp.z += sp.vz * dt;
        const sc = Math.max(0.05, sp.life / sp.maxLife);
        _dummy.position.set(sp.x, sp.y, sp.z);
        _dummy.rotation.set(elapsed * 8 + i, elapsed * 5, 0);
        _dummy.scale.setScalar(sc);
        _dummy.updateMatrix();
        sparkMesh.setMatrixAt(activeCount, _dummy.matrix);
        sparkMesh.setColorAt(activeCount, _color.setHex(sp.color));
        activeCount++;
      }
      sparkMesh.count = activeCount;
      sparkMesh.instanceMatrix.needsUpdate = true;
      if (sparkMesh.instanceColor) sparkMesh.instanceColor.needsUpdate = true;

      // Subtle camera shake on big strikes / goals
      const shake = s.shakeTrauma * s.shakeTrauma * 0.28;
      const aspect = Math.max(1, mount.clientWidth) / Math.max(1, mount.clientHeight);
      const baseY = aspect < 0.9 ? 25.5 : 19.2;
      const baseZ = aspect < 0.9 ? 27.5 : 22.6;
      const orbitSway = phaseRef.current === 'title' ? Math.sin(elapsed * 0.35) * 2.2 : 0;
      camera.position.set(orbitSway + (Math.random() - 0.5) * shake, baseY + (Math.random() - 0.5) * shake, baseZ);
      camera.lookAt(0, 0, 0.8);

      studio.render(camera);
    });

    return () => {
      stopLoop();
      unsubProg();
      unsubTempo();
      ro.disconnect();
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearInputs);
      cabinetTexSet.map.dispose();
      cabinetTexSet.normalMap.dispose();
      cabinetTexSet.roughnessMap.dispose();
      deckTex.dispose();
      shadowTex.dispose();
      studio.dispose();
    };
  }, []);

  return (
    <div className="relative w-full h-full bg-[#070a12] overflow-hidden touch-none select-none">
      <div ref={mountRef} className="w-full h-full" />

      {phase !== 'title' && (
        <div className="fixed inset-0 pointer-events-none z-10">
          <div className="absolute top-16 left-3 right-3 sm:top-4 sm:left-4 sm:right-auto flex flex-col gap-2 pointer-events-auto max-w-xl">
            <div className="flex flex-wrap items-center gap-3 bg-[#101625]/95 border border-white/15 rounded-xl px-3.5 py-2.5 shadow-lg">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Score (First to 7)</div>
                <div className="flex items-center gap-2 mt-0.5 font-mono text-lg font-bold tabular-nums">
                  <span className="text-sky-400">{score1}</span>
                  <span className="text-slate-500 text-sm">:</span>
                  <span className="text-rose-400">{score2}</span>
                </div>
              </div>

              <div className="h-7 w-px bg-white/10" />

              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Velocity</div>
                <div className="font-mono text-sm font-bold text-amber-300 tabular-nums">{speedLabel} km/h</div>
              </div>

              <div className="h-7 w-px bg-white/10" />

              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Opponent</div>
                <div className="flex flex-wrap items-center gap-1 mt-1">
                  {MODE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => selectMode(opt.id)}
                      className={`px-2 py-0.5 text-[11px] font-semibold rounded transition-colors cursor-pointer ${
                        mode === opt.id
                          ? 'bg-sky-400 text-[#070b14]'
                          : 'bg-[#182034] text-slate-300 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="h-7 w-px bg-white/10" />

              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Arena Pack</div>
                <div className="flex flex-wrap items-center gap-1 mt-1">
                  <button
                    type="button"
                    onClick={() => selectArena('standard')}
                    className={`px-2 py-0.5 text-[11px] font-semibold rounded transition-colors cursor-pointer ${
                      arena === 'standard'
                        ? 'bg-amber-400 text-[#070b14]'
                        : 'bg-[#182034] text-slate-300 hover:text-white'
                    }`}
                  >
                    Standard
                  </button>
                  <button
                    type="button"
                    disabled={!apexUnlocked}
                    title={
                      apexUnlocked
                        ? 'Master Pack: Dual gold bumpers · +25% index · higher puck cap'
                        : `Unlocks at ${APEX_ARENA_UNLOCK_PTS} studio pts`
                    }
                    onClick={() => selectArena('apex-arena')}
                    className={`px-2 py-0.5 text-[11px] font-semibold rounded transition-colors inline-flex items-center gap-1 ${
                      arena === 'apex-arena'
                        ? 'bg-amber-400 text-[#070b14] cursor-pointer'
                        : apexUnlocked
                        ? 'bg-[#182034] text-amber-300 hover:text-white cursor-pointer'
                        : 'bg-[#182034]/60 text-slate-500 cursor-not-allowed'
                    }`}
                  >
                    {!apexUnlocked && <Lock className="w-2.5 h-2.5" aria-hidden="true" />}
                    <span>Apex Arena</span>
                  </button>
                </div>
              </div>
            </div>
            {mode === 'local-2p' && (
              <div className="text-[11px] text-slate-300 bg-[#0d1322]/90 border border-white/10 rounded-lg px-2.5 py-1 w-fit">
                Seat 1: Mouse / WASD &middot; Seat 2: Arrow Keys
              </div>
            )}
          </div>

          {goalFlash && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div
                className={`px-6 py-2 rounded-xl border text-2xl font-black tracking-widest uppercase shadow-2xl ${
                  goalFlash === 'p1'
                    ? 'bg-sky-500/20 border-sky-400 text-sky-300'
                    : 'bg-rose-500/20 border-rose-400 text-rose-300'
                }`}
              >
                {goalFlash === 'p1' ? 'Seat 1 Point' : mode === 'local-2p' ? 'Seat 2 Point' : 'AI Point'}
              </div>
            </div>
          )}

          {touchControls && phase === 'active' && (
            <div className="absolute bottom-4 inset-x-0 flex justify-center pointer-events-none">
              <div className="px-3 py-1 rounded-lg bg-[#0d1322]/85 border border-white/10 text-[11px] text-slate-300">
                Drag anywhere on the rink to steer your mallet
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
