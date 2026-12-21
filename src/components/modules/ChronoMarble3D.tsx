import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { soundEngine } from '../../utils/audio';
import { getGamepadInput } from '../../utils/gamepad';
import { getCabinetFinish, loadProgression, subscribeProgression } from '../../utils/progression';
import {
  addThreePointLighting,
  createMetalPBRTextures,
  createParticlePool,
  createSkyGradientDome,
  createWoodPBRTextures,
} from '../../utils/threeMaterials';
import { createBeveledBox, updateShaderTime } from '../../utils/threePrimitives';
import { createStudioScene } from '../../utils/threeSetup';
import { RunOutcome, ShellPhase } from '../ModuleShell';
import { StagePackBar } from '../StagePackBar';

function createMarquetryBoardTexture(
  anisotropy: number,
  woodBaseHex: string,
  woodStreakHex: string
): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Warm satin wood base gradient
  const g = ctx.createRadialGradient(size * 0.5, size * 0.5, 60, size * 0.5, size * 0.5, size * 0.72);
  g.addColorStop(0, woodBaseHex);
  g.addColorStop(1, woodStreakHex);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  // Fine organic wood grain streaks
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 240, 210, 0.06)';
  ctx.lineWidth = 2;
  for (let y = 0; y < size; y += 6) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= size; x += 64) {
      const wave = Math.sin(x * 0.008 + y * 0.03) * 4;
      ctx.lineTo(x, y + wave);
    }
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(15, 8, 4, 0.14)';
  ctx.lineWidth = 1.5;
  for (let y = 3; y < size; y += 11) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= size; x += 64) {
      const wave = Math.cos(x * 0.01 + y * 0.02) * 3;
      ctx.lineTo(x, y + wave);
    }
    ctx.stroke();
  }
  ctx.restore();

  // Subtle inlaid maple diamond marquetry compass rose at center
  const cx = size * 0.5;
  const cy = size * 0.5;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = 'rgba(244, 214, 168, 0.12)';
  ctx.beginPath();
  ctx.arc(0, 0, 290, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(234, 198, 128, 0.34)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(0, 0, 290, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 215, 0, Math.PI * 2);
  ctx.stroke();

  // 8-point compass inlay rays
  for (let i = 0; i < 8; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 4);
    const len = i % 2 === 0 ? 280 : 200;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(245, 219, 173, 0.16)' : 'rgba(20, 12, 6, 0.14)';
    ctx.beginPath();
    ctx.moveTo(0, -len);
    ctx.lineTo(28, 0);
    ctx.lineTo(0, len * 0.12);
    ctx.lineTo(-28, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  // Double brass filigree border frame
  ctx.strokeStyle = 'rgba(234, 198, 128, 0.48)';
  ctx.lineWidth = 5;
  ctx.strokeRect(28, 28, size - 56, size - 56);
  ctx.strokeStyle = 'rgba(244, 224, 184, 0.22)';
  ctx.lineWidth = 2;
  ctx.strokeRect(44, 44, size - 88, size - 88);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

interface ChronoMarble3DProps {
  phase: ShellPhase;
  runId: number;
  touchControls: boolean;
  onSessionEnd: (outcome: RunOutcome) => void;
}

interface StageDef {
  start: [number, number];
  goal: [number, number];
  walls: [number, number, number, number][]; // x, z, halfW, halfD
  holes: [number, number, number][]; // x, z, r
  gems: [number, number][];
}

const STAGES: StageDef[] = [
  {
    start: [-6.2, 6.2],
    goal: [6.2, -6.2],
    walls: [
      [-3.2, 3.0, 0.3, 4.8],
      [0.4, -2.5, 0.3, 5.2],
      [3.6, 2.2, 0.3, 5.2],
    ],
    holes: [
      [-1.4, 5.8, 0.72],
      [2.0, -5.8, 0.72],
      [2.0, 1.0, 0.72],
    ],
    gems: [
      [-5.2, -4.5],
      [0, 5.2],
      [5.5, 5.5],
    ],
  },
  {
    start: [-6.5, -6.5],
    goal: [6.5, 6.5],
    walls: [
      [0, -4.5, 5.0, 0.3],
      [-2.5, 0, 5.2, 0.3],
      [2.5, 4.2, 5.2, 0.3],
    ],
    holes: [
      [5.6, -5.8, 0.74],
      [-5.6, 1.8, 0.74],
      [0, 2.1, 0.74],
      [-1.2, 6.2, 0.74],
    ],
    gems: [
      [5.5, -2.2],
      [-5.8, 5.8],
      [1.2, -2.2],
    ],
  },
  {
    start: [0, 6.5],
    goal: [0, -6.5],
    walls: [
      [-2.4, 3.5, 3.2, 0.3],
      [2.4, 0, 3.2, 0.3],
      [-2.4, -3.5, 3.2, 0.3],
      [0, 0, 0.3, 3.2],
    ],
    holes: [
      [-5.8, 5.8, 0.74],
      [5.8, 5.8, 0.74],
      [-5.8, -5.8, 0.74],
      [5.8, -5.8, 0.74],
      [2.2, 3.5, 0.74],
      [-2.2, -0.2, 0.74],
    ],
    gems: [
      [-5.5, 0],
      [5.5, 0],
      [0, -3.5],
    ],
  },
];

export function ChronoMarble3D({ phase, runId, touchControls, onSessionEnd }: ChronoMarble3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const onSessionEndRef = useRef(onSessionEnd);
  onSessionEndRef.current = onSessionEnd;

  const [studioXp, setStudioXp] = useState(() => loadProgression().xp);
  const [packId, setPackId] = useState<'default' | 'master'>('default');
  const packRef = useRef<'default' | 'master'>('default');
  packRef.current = packId;
  const masterUnlocked = studioXp >= 450;

  const [hud, setHud] = useState({ stage: 1, totalStages: STAGES.length, lives: 4, score: 0, gems: 0 });
  const vTiltRef = useRef({ x: 0, z: 0 });

  useEffect(() => {
    return subscribeProgression((p) => setStudioXp(p.xp));
  }, []);

  useEffect(() => {
    const mountEl = mountRef.current;
    if (!mountEl) return;

    const isMaster = packRef.current === 'master' && loadProgression().xp >= 450;

    const studio = createStudioScene(mountEl, {
      backgroundColor: isMaster ? 0x05070e : 0x0b0d14,
      fogColor: isMaster ? 0x090c18 : 0x12151e,
      fogExp2: isMaster ? 0.011 : 0.012,
      exposure: isMaster ? 1.24 : 1.18,
      envTheme: isMaster ? 'studio' : 'warm-parlor',
      bloom: {
        strength: isMaster ? 0.48 : 0.3,
        radius: 0.44,
        threshold: isMaster ? 0.8 : 0.88,
      },
    });
    const { scene, isSoftwareGl, maxAnisotropy } = studio;

    const skyDome = createSkyGradientDome(
      isMaster ? '#04060c' : '#080a10',
      isMaster ? '#0f1629' : '#141925',
      isMaster ? '#3a2a12' : '#221c18',
      {
        starDensity: isMaster ? 0.65 : 0,
        cloudDensity: 0,
      }
    );
    scene.add(skyDome);
    addThreePointLighting(scene, {
      keyColor: isMaster ? 0xffdfb0 : 0xfff0d2,
      keyIntensity: isMaster ? 2.7 : 2.55,
      keyPos: [10, 22, 12],
      hemiSky: isMaster ? 0x93c5fd : 0xffe4b8,
      hemiGround: isMaster ? 0x291806 : 0x451a03,
      hemiIntensity: isMaster ? 0.72 : 0.78,
      rimColor: isMaster ? 0xfbbf24 : 0xf59e0b,
      rimIntensity: isMaster ? 1.25 : 0.82,
      shadowBounds: 16,
      castShadow: !isSoftwareGl,
    });

    const initialFinish = getCabinetFinish(loadProgression().selectedThemeId);
    let marquetryTex = createMarquetryBoardTexture(
      maxAnisotropy,
      initialFinish.woodBaseHex,
      initialFinish.woodStreakHex
    );
    const woodPbr = createWoodPBRTextures('#7c4c28', '#482610', maxAnisotropy, 3, 3);
    const benchWoodPbr = createWoodPBRTextures('#3b2214', '#1f1008', maxAnisotropy, 6, 6);
    const brassPbr = createMetalPBRTextures('#d4a438', maxAnisotropy, 2, 2);
    const boardHalf = 8.0;
    const ballR = 0.42;

    // Clockmaker's Oak Workbench, Pedestal Mounts & Rotating Horology Gears
    const workbench = new THREE.Mesh(
      new THREE.PlaneGeometry(54, 54),
      new THREE.MeshStandardMaterial({
        map: benchWoodPbr.map,
        normalMap: benchWoodPbr.normalMap,
        roughnessMap: benchWoodPbr.roughnessMap,
        roughness: 0.66,
        metalness: 0.06,
      })
    );
    workbench.rotation.x = -Math.PI * 0.5;
    workbench.position.y = -3.8;
    workbench.receiveShadow = true;
    scene.add(workbench);

    const brassMat = new THREE.MeshStandardMaterial({
      color: initialFinish.metalHex,
      normalMap: brassPbr.normalMap,
      roughnessMap: brassPbr.roughnessMap,
      roughness: 0.24,
      metalness: 0.88,
    });
    const darkBrassCollarMat = new THREE.MeshStandardMaterial({
      color: 0x3f3322,
      roughness: 0.34,
      metalness: 0.82,
    });

    // Gimbal Support Pillars resting down on oak workbench
    const pillarGeo = new THREE.CylinderGeometry(0.32, 0.54, 3.6, 16);
    for (const ang of [0.3, Math.PI * 0.5 + 0.3, Math.PI + 0.3, Math.PI * 1.5 + 0.3]) {
      const p = new THREE.Mesh(pillarGeo, brassMat);
      p.position.set(Math.cos(ang) * 12.2, -2.05, Math.sin(ang) * 12.2);
      scene.add(p);
    }

    // Two intermeshing horology gear wheels below the gimbal
    const createGearGroup = (radius: number, teeth: number) => {
      const gg = new THREE.Group();
      const rim = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.22, 8, 32), brassMat);
      rim.rotation.x = Math.PI * 0.5;
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.65, 0.3, 16), brassMat);
      gg.add(rim, hub);
      const toothGeo = createBeveledBox(0.38, 0.28, 0.55, 0.04, 1);
      for (let ti = 0; ti < teeth; ti++) {
        const a = (ti / teeth) * Math.PI * 2;
        const tMesh = new THREE.Mesh(toothGeo, brassMat);
        tMesh.position.set(Math.cos(a) * (radius + 0.26), 0, Math.sin(a) * (radius + 0.26));
        tMesh.rotation.y = -a + Math.PI * 0.5;
        gg.add(tMesh);
      }
      for (let si = 0; si < 4; si++) {
        const a = (si / 4) * Math.PI * 2;
        const spoke = new THREE.Mesh(createBeveledBox(0.24, 0.16, radius * 1.9, 0.03, 1), brassMat);
        spoke.rotation.y = a;
        gg.add(spoke);
      }
      return gg;
    };
    const gearA = createGearGroup(4.6, 18);
    gearA.position.set(-4.2, -3.5, -2.4);
    const gearB = createGearGroup(3.2, 12);
    gearB.position.set(4.5, -3.5, 3.2);
    scene.add(gearA, gearB);

    // Concentric brass gimbal cradle & trunnion bearings
    const outerFrame = new THREE.Mesh(new THREE.TorusGeometry(12.2, 0.24, 14, 56), brassMat);
    outerFrame.rotation.x = Math.PI / 2;
    outerFrame.position.y = -0.3;
    const innerGimbal = new THREE.Mesh(new THREE.TorusGeometry(11.35, 0.16, 12, 52), brassMat);
    innerGimbal.rotation.x = Math.PI / 2;
    innerGimbal.position.y = -0.24;
    const trunnionGeo = new THREE.CylinderGeometry(0.22, 0.22, 1.4, 12);
    for (const sx of [-1, 1]) {
      const tr = new THREE.Mesh(trunnionGeo, brassMat);
      tr.rotation.z = Math.PI * 0.5;
      tr.position.set(sx * 11.75, -0.28, 0);
      scene.add(tr);
    }
    for (const sz of [-1, 1]) {
      const tr = new THREE.Mesh(trunnionGeo, brassMat);
      tr.rotation.x = Math.PI * 0.5;
      tr.position.set(0, -0.22, sz * 10.65);
      scene.add(tr);
    }
    scene.add(outerFrame, innerGimbal);

    // Tilting labyrinth group
    const boardGroup = new THREE.Group();
    scene.add(boardGroup);

    const deckMat = new THREE.MeshPhysicalMaterial({
      map: marquetryTex,
      roughness: 0.44,
      metalness: 0.06,
      clearcoat: 0.36,
      clearcoatRoughness: 0.28,
    });
    const walnutMat = new THREE.MeshPhysicalMaterial({
      map: woodPbr.map,
      normalMap: woodPbr.normalMap,
      roughnessMap: woodPbr.roughnessMap,
      color: initialFinish.trimTintHex,
      roughness: 0.42,
      metalness: 0.08,
      clearcoat: 0.3,
      clearcoatRoughness: 0.3,
    });
    const floorBoard = new THREE.Mesh(
      createBeveledBox(boardHalf * 2 + 0.16, 0.38, boardHalf * 2 + 0.16, 0.08, 2),
      walnutMat
    );
    floorBoard.position.y = -0.19;
    floorBoard.receiveShadow = true;
    const deckOverlay = new THREE.Mesh(new THREE.PlaneGeometry(boardHalf * 2, boardHalf * 2), deckMat);
    deckOverlay.rotation.x = -Math.PI * 0.5;
    deckOverlay.position.y = 0.004;
    deckOverlay.receiveShadow = true;
    boardGroup.add(floorBoard, deckOverlay);

    // Chamfered perimeter rim rails + brass corner brackets
    const rimSpecs: [number, number, number, number][] = [
      [-boardHalf - 0.25, 0, 0.52, boardHalf * 2 + 1.04],
      [boardHalf + 0.25, 0, 0.52, boardHalf * 2 + 1.04],
      [0, -boardHalf - 0.25, boardHalf * 2 + 1.04, 0.52],
      [0, boardHalf + 0.25, boardHalf * 2 + 1.04, 0.52],
    ];
    for (const [rx, rz, rw, rd] of rimSpecs) {
      const m = new THREE.Mesh(createBeveledBox(rw, 1.02, rd, 0.1, 2), walnutMat);
      m.position.set(rx, 0.32, rz);
      m.castShadow = !isSoftwareGl;
      m.receiveShadow = true;
      boardGroup.add(m);
    }

    const cornerGeo = createBeveledBox(0.66, 1.08, 0.66, 0.09, 2);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const cap = new THREE.Mesh(cornerGeo, brassMat);
        cap.position.set(sx * (boardHalf + 0.25), 0.34, sz * (boardHalf + 0.25));
        boardGroup.add(cap);
      }
    }

    const stageDynamicGroup = new THREE.Group();
    boardGroup.add(stageDynamicGroup);

    // Chrome Marble
    const marble = new THREE.Mesh(
      new THREE.SphereGeometry(ballR, 24, 18),
      new THREE.MeshPhysicalMaterial({ color: 0xe2e8f0, roughness: 0.08, metalness: 0.92, clearcoat: 1.0 })
    );
    marble.castShadow = true;
    boardGroup.add(marble);

    const particles = createParticlePool(boardGroup as unknown as THREE.Scene, 80);

    const camera = new THREE.PerspectiveCamera(44, 1, 0.3, 480);
    camera.position.set(0, 19.5, 13.5);
    camera.lookAt(0, 0, 0);
    const handleResize = () => studio.resize(mountEl.clientWidth, mountEl.clientHeight, camera);
    handleResize();
    const ro = new ResizeObserver(handleResize);
    ro.observe(mountEl);

    let stageIdx = 0;
    let bx = 0;
    let bz = 0;
    let vx = 0;
    let vz = 0;
    let tiltX = 0;
    let tiltZ = 0;
    let lives = 4;
    let score = 0;
    let gemsPicked = 0;
    let ended = false;
    let gemMeshes: { x: number; z: number; taken: boolean; mesh: THREE.Group }[] = [];

    const holeMat = new THREE.MeshBasicMaterial({ color: 0x04060a });
    const wallMat = new THREE.MeshStandardMaterial({
      color: initialFinish.trimTintHex,
      roughness: 0.44,
      metalness: 0.08,
    });
    const goalMat = new THREE.MeshStandardMaterial({
      color: initialFinish.glowHex,
      emissive: initialFinish.glowHex,
      emissiveIntensity: 0.92,
      roughness: 0.18,
      metalness: 0.58,
    });
    const gemMat = new THREE.MeshPhysicalMaterial({
      color: 0x10b981,
      emissive: 0x059669,
      emissiveIntensity: 0.72,
      roughness: 0.14,
      clearcoat: 0.9,
    });

    const holeCollarGeo = new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.84, 0),
        new THREE.Vector2(1.06, 0),
        new THREE.Vector2(1.02, 0.08),
        new THREE.Vector2(0.84, 0.05),
      ],
      24
    );
    const goalVaultGeo = new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.76, 0),
        new THREE.Vector2(0.78, 0.08),
        new THREE.Vector2(0.64, 0.14),
        new THREE.Vector2(0.64, 0.04),
        new THREE.Vector2(0, 0.04),
      ],
      24
    );

    const loadStage = (idx: number) => {
      stageDynamicGroup.clear();
      gemMeshes = [];
      const st = STAGES[idx];

      for (const [wx, wz, hw, hd] of st.walls) {
        const m = new THREE.Mesh(createBeveledBox(hw * 2, 0.86, hd * 2, 0.09, 2), wallMat);
        m.position.set(wx, 0.43, wz);
        m.castShadow = !isSoftwareGl;
        m.receiveShadow = true;
        const cap = new THREE.Mesh(createBeveledBox(hw * 2 + 0.04, 0.1, hd * 2 + 0.04, 0.04, 1), brassMat);
        cap.position.set(wx, 0.86, wz);
        stageDynamicGroup.add(m, cap);
      }

      for (const [hx, hz, hr] of st.holes) {
        const h = new THREE.Mesh(new THREE.CylinderGeometry(hr, hr * 0.9, 0.08, 22), holeMat);
        h.position.set(hx, 0.015, hz);
        const outerCollar = new THREE.Mesh(holeCollarGeo, darkBrassCollarMat);
        outerCollar.scale.set(hr * 1.08, 1.15, hr * 1.08);
        outerCollar.position.set(hx, 0.012, hz);
        const innerCollar = new THREE.Mesh(holeCollarGeo, brassMat);
        innerCollar.scale.set(hr * 0.96, 0.9, hr * 0.96);
        innerCollar.position.set(hx, 0.018, hz);
        stageDynamicGroup.add(h, outerCollar, innerCollar);
      }

      const goalVault = new THREE.Mesh(goalVaultGeo, goalMat);
      goalVault.position.set(st.goal[0], 0.02, st.goal[1]);
      const goalHalo = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.055, 8, 28), goalMat);
      goalHalo.rotation.x = Math.PI * 0.5;
      goalHalo.position.set(st.goal[0], 0.16, st.goal[1]);
      const goalGem = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.05, 24), goalMat);
      goalGem.position.set(st.goal[0], 0.06, st.goal[1]);
      stageDynamicGroup.add(goalVault, goalHalo, goalGem);

      const gemGeo = new THREE.OctahedronGeometry(0.35, 0);
      const gemRingGeo = new THREE.TorusGeometry(0.48, 0.035, 8, 20);
      for (const [gx, gz] of st.gems) {
        const gg = new THREE.Group();
        const gm = new THREE.Mesh(gemGeo, gemMat);
        const halo = new THREE.Mesh(gemRingGeo, brassMat);
        halo.rotation.x = Math.PI * 0.35;
        gg.add(gm, halo);
        gg.position.set(gx, 0.48, gz);
        stageDynamicGroup.add(gg);
        gemMeshes.push({ x: gx, z: gz, taken: false, mesh: gg });
      }

      bx = st.start[0];
      bz = st.start[1];
      vx = 0;
      vz = 0;
      tiltX = 0;
      tiltZ = 0;
      marble.position.set(bx, ballR, bz);
      setHud({ stage: idx + 1, totalStages: STAGES.length, lives, score, gems: gemsPicked });
    };

    const resetRun = () => {
      stageIdx = 0;
      lives = 4;
      score = 0;
      gemsPicked = 0;
      ended = false;
      particles.reset();
      loadStage(0);
    };
    resetRun();

    const finishRun = (won: boolean, reason: string) => {
      if (ended) return;
      ended = true;
      const finalScore = isMaster ? Math.round(score * 1.25) : score;
      onSessionEndRef.current({
        score: finalScore,
        won,
        summaryLabel: `${isMaster ? 'Obsidian Brass · ' : ''}${reason}`,
        metrics: [
          { label: 'Score', value: finalScore.toLocaleString() },
          { label: 'Stage', value: `${Math.min(stageIdx + 1, STAGES.length)}/${STAGES.length}` },
          { label: 'Gems', value: `${gemsPicked}` },
        ],
      });
    };

    const keys: Record<string, boolean> = {};
    const onKeyDown = (e: KeyboardEvent) => {
      keys[e.code] = true;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys[e.code] = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    let dragStart: { x: number; y: number } | null = null;
    let pointerTiltX = 0;
    let pointerTiltZ = 0;
    const onPointerDown = (e: PointerEvent) => {
      if ((e.target as HTMLElement)?.closest('button')) return;
      dragStart = { x: e.clientX, y: e.clientY };
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!dragStart) return;
      pointerTiltZ = THREE.MathUtils.clamp(-(e.clientX - dragStart.x) / 140, -1, 1);
      pointerTiltX = THREE.MathUtils.clamp((e.clientY - dragStart.y) / 140, -1, 1);
    };
    const onPointerUp = () => {
      dragStart = null;
      pointerTiltX = 0;
      pointerTiltZ = 0;
    };
    mountEl.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    const axisScratch = new THREE.Vector3();
    const quatScratch = new THREE.Quaternion();
    let hudTimer = 0;

    const unsubTheme = subscribeProgression((prog) => {
      const f = getCabinetFinish(prog.selectedThemeId);
      const nextTex = createMarquetryBoardTexture(maxAnisotropy, f.woodBaseHex, f.woodStreakHex);
      deckMat.map = nextTex;
      deckMat.needsUpdate = true;
      marquetryTex.dispose();
      marquetryTex = nextTex;
      walnutMat.color.setHex(f.trimTintHex);
      wallMat.color.setHex(f.trimTintHex);
      brassMat.color.setHex(f.metalHex);
      goalMat.color.setHex(f.glowHex);
      goalMat.emissive.setHex(f.glowHex);
    });

    const stopLoop = studio.startLoop((dt, elapsed) => {
      updateShaderTime(skyDome.material, elapsed);
      gearA.rotation.y = elapsed * 0.18;
      gearB.rotation.y = -elapsed * 0.27;
      goalMat.emissiveIntensity = 0.72 + Math.sin(elapsed * 3.4) * 0.28;
      for (const gm of gemMeshes) {
        if (!gm.taken) {
          gm.mesh.rotation.y = elapsed * 2.2;
          gm.mesh.position.y = 0.45 + Math.sin(elapsed * 3) * 0.08;
        }
      }

      if (phaseRef.current === 'title') {
        boardGroup.rotation.set(Math.sin(elapsed * 0.8) * 0.08, 0, Math.cos(elapsed * 0.7) * 0.08);
        studio.render(camera);
        return;
      }

      if (phaseRef.current !== 'active' || ended) {
        studio.render(camera);
        return;
      }

      const gp = getGamepadInput();
      let inX = vTiltRef.current.z + pointerTiltX + (gp.connected ? gp.ly : 0);
      let inZ = vTiltRef.current.x + pointerTiltZ - (gp.connected ? gp.lx : 0);
      if (keys['KeyW'] || keys['ArrowUp']) inX -= 1;
      if (keys['KeyS'] || keys['ArrowDown']) inX += 1;
      if (keys['KeyA'] || keys['ArrowLeft']) inZ += 1;
      if (keys['KeyD'] || keys['ArrowRight']) inZ -= 1;

      const maxTilt = 0.19;
      tiltX = THREE.MathUtils.lerp(tiltX, THREE.MathUtils.clamp(inX, -1, 1) * maxTilt, Math.min(1, dt * 6.5));
      tiltZ = THREE.MathUtils.lerp(tiltZ, THREE.MathUtils.clamp(inZ, -1, 1) * maxTilt, Math.min(1, dt * 6.5));
      boardGroup.rotation.set(tiltX, 0, tiltZ);

      const st = STAGES[stageIdx];
      const accel = 42;
      vx += -Math.sin(tiltZ) * accel * dt;
      vz += Math.sin(tiltX) * accel * dt;
      vx *= Math.pow(0.55, dt);
      vz *= Math.pow(0.55, dt);

      const sub = 4;
      const sdt = dt / sub;
      for (let s = 0; s < sub; s++) {
        bx += vx * sdt;
        bz += vz * sdt;

        if (bx - ballR < -boardHalf) {
          bx = -boardHalf + ballR;
          vx = Math.abs(vx) * 0.52;
        } else if (bx + ballR > boardHalf) {
          bx = boardHalf - ballR;
          vx = -Math.abs(vx) * 0.52;
        }
        if (bz - ballR < -boardHalf) {
          bz = -boardHalf + ballR;
          vz = Math.abs(vz) * 0.52;
        } else if (bz + ballR > boardHalf) {
          bz = boardHalf - ballR;
          vz = -Math.abs(vz) * 0.52;
        }

        for (const [wx, wz, hw, hd] of st.walls) {
          const cx = THREE.MathUtils.clamp(bx, wx - hw, wx + hw);
          const cz = THREE.MathUtils.clamp(bz, wz - hd, wz + hd);
          const dx = bx - cx;
          const dz = bz - cz;
          const d2 = dx * dx + dz * dz;
          if (d2 < ballR * ballR && d2 > 0.00001) {
            const d = Math.sqrt(d2);
            const nx = dx / d;
            const nz = dz / d;
            bx += nx * (ballR - d);
            bz += nz * (ballR - d);
            const dot = vx * nx + vz * nz;
            if (dot < 0) {
              vx = (vx - 1.55 * dot * nx);
              vz = (vz - 1.55 * dot * nz);
            }
          }
        }
      }

      const spd = Math.hypot(vx, vz);
      if (spd > 0.02) {
        axisScratch.set(vz, 0, -vx).normalize();
        quatScratch.setFromAxisAngle(axisScratch, (spd * dt) / ballR);
        marble.quaternion.premultiply(quatScratch);
      }
      marble.position.set(bx, ballR, bz);

      // Gems
      for (const gm of gemMeshes) {
        if (!gm.taken && Math.hypot(bx - gm.x, bz - gm.z) < 0.72) {
          gm.taken = true;
          gm.mesh.visible = false;
          gemsPicked++;
          score += 200;
          soundEngine.play('collect');
          particles.spawn(gm.x, 0.5, gm.z, 0, 5, 0, 0x10b981, 0.65, 0.4);
        }
      }

      // Pitfalls
      for (const [hx, hz, hr] of st.holes) {
        if (Math.hypot(bx - hx, bz - hz) < hr * 0.75) {
          lives--;
          soundEngine.play('hit');
          if (lives <= 0) {
            finishRun(false, `Dropped in Stage ${stageIdx + 1} · ${gemsPicked} gems collected`);
          } else {
            bx = st.start[0];
            bz = st.start[1];
            vx = 0;
            vz = 0;
          }
          break;
        }
      }

      // Goal vault
      if (Math.hypot(bx - st.goal[0], bz - st.goal[1]) < 0.75) {
        score += 600 + lives * 80;
        soundEngine.play('win');
        if (stageIdx + 1 < STAGES.length) {
          stageIdx++;
          loadStage(stageIdx);
        } else {
          finishRun(true, `Cleared all ${STAGES.length} gimbal mazes with ${lives} spheres left!`);
        }
      }

      particles.update(dt, -12);

      hudTimer += dt;
      if (hudTimer >= 0.08) {
        hudTimer = 0;
        setHud({ stage: stageIdx + 1, totalStages: STAGES.length, lives, score, gems: gemsPicked });
      }

      studio.render(camera);
    });

    return () => {
      unsubTheme();
      marquetryTex.dispose();
      stopLoop();
      ro.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      mountEl.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      studio.dispose();
    };
  }, [runId, packId]);

  return (
    <div className="relative w-full h-full">
      <div ref={mountRef} className="w-full h-full" />

      {phase === 'active' && (
        <>
          <div className="fixed top-3 left-3 sm:top-4 sm:left-4 z-10 pointer-events-none flex flex-col gap-2">
            <div className="flex flex-wrap gap-2">
              <div className="bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Stage</div>
                <div className="font-mono text-base font-bold text-amber-400 tabular-nums">
                  {hud.stage}/{hud.totalStages}
                </div>
              </div>
              <div className="bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Spheres</div>
                <div className="font-mono text-base font-bold text-emerald-400 tabular-nums">{hud.lives}</div>
              </div>
              <div className="bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Score</div>
                <div className="font-mono text-base font-bold text-white tabular-nums">
                  {hud.score.toLocaleString()}
                </div>
              </div>
            </div>
            <StagePackBar
              defaultLabel="Walnut Parlor"
              masterLabel="Obsidian Brass"
              activePack={packId}
              unlocked={masterUnlocked}
              unlockPts={450}
              masterAccentClass="bg-amber-400 text-[#0A0D13]"
              onSelect={setPackId}
            />
          </div>

          {touchControls && (
            <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-10 grid grid-cols-3 gap-1.5">
              <div />
              <button
                type="button"
                onPointerDown={() => (vTiltRef.current.z = -1)}
                onPointerUp={() => (vTiltRef.current.z = 0)}
                className="w-14 h-11 rounded-lg bg-[#131924]/90 border border-white/20 text-xs font-bold text-white"
              >
                Tilt N
              </button>
              <div />
              <button
                type="button"
                onPointerDown={() => (vTiltRef.current.x = 1)}
                onPointerUp={() => (vTiltRef.current.x = 0)}
                className="w-14 h-11 rounded-lg bg-[#131924]/90 border border-white/20 text-xs font-bold text-white"
              >
                Tilt W
              </button>
              <button
                type="button"
                onPointerDown={() => (vTiltRef.current.z = 1)}
                onPointerUp={() => (vTiltRef.current.z = 0)}
                className="w-14 h-11 rounded-lg bg-[#131924]/90 border border-white/20 text-xs font-bold text-white"
              >
                Tilt S
              </button>
              <button
                type="button"
                onPointerDown={() => (vTiltRef.current.x = -1)}
                onPointerUp={() => (vTiltRef.current.x = 0)}
                className="w-14 h-11 rounded-lg bg-[#131924]/90 border border-white/20 text-xs font-bold text-white"
              >
                Tilt E
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
