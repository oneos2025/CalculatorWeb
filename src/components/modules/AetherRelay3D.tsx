import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  AETHER_LEVELS,
  AetherState,
  BeamColor,
  createAetherState,
  findAetherHint,
  getParStars,
  maskToColor,
  rotateOptic,
  undoAetherMove,
} from '../../engines/aether-relay/engine';
import { soundEngine } from '../../utils/audio';
import { triggerGamepadRumble } from '../../utils/gamepad';
import { loadProgression, subscribeProgression } from '../../utils/progression';
import {
  addThreePointLighting,
  createMetalPBRTextures,
  createStoneMasonryTextures,
} from '../../utils/threeMaterials';
import { createBeveledBox } from '../../utils/threePrimitives';
import { createStudioScene } from '../../utils/threeSetup';
import { RunOutcome, ShellPhase } from '../ModuleShell';
import { StagePackBar } from '../StagePackBar';

interface AetherRelay3DProps {
  phase: ShellPhase;
  runId: number;
  touchControls?: boolean;
  onSessionEnd: (outcome: RunOutcome) => void;
}

const CELL_SIZE = 1.65;
const BEAM_Y = 0.72;

const BEAM_HEX: Record<BeamColor, number> = {
  amber: 0xf59e0b,
  cyan: 0x38bdf8,
  emerald: 0x34d399,
};

function dirToYaw(dir: 'N' | 'E' | 'S' | 'W'): number {
  if (dir === 'N') return 0;
  if (dir === 'E') return -Math.PI * 0.5;
  if (dir === 'S') return Math.PI;
  return Math.PI * 0.5;
}

function angleToYaw(angle: 'slash' | 'backslash'): number {
  // Mirror plane normal runs along diagonal: '/' = +45deg, '\' = -45deg
  return angle === 'slash' ? Math.PI * 0.25 : -Math.PI * 0.25;
}

export function AetherRelay3D({ phase, runId, onSessionEnd }: AetherRelay3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<AetherState>(createAetherState(0));
  const phaseRef = useRef<ShellPhase>(phase);
  const endCallbackRef = useRef(onSessionEnd);
  const [studioXp, setStudioXp] = useState(() => loadProgression().xp);
  const [packId, setPackId] = useState<'default' | 'master'>('default');
  const packRef = useRef<'default' | 'master'>('default');
  packRef.current = packId;
  const masterUnlocked = studioXp >= 450;

  useEffect(() => {
    return subscribeProgression((p) => setStudioXp(p.xp));
  }, []);
  const clearedSetRef = useRef<Set<number>>(new Set());
  const totalMovesRef = useRef(0);
  const camViewRef = useRef<'iso' | 'top'>('iso');

  const rebuildStageRef = useRef<(() => void) | null>(null);
  const syncBeamsRef = useRef<(() => void) | null>(null);
  const requestRenderRef = useRef<(() => void) | null>(null);

  const [hud, setHud] = useState({
    levelIndex: 0,
    levelName: AETHER_LEVELS[0].name,
    subtitle: AETHER_LEVELS[0].subtitle,
    moves: 0,
    par: AETHER_LEVELS[0].par,
    lit: 0,
    total: 1,
    solved: false,
    stars: 3,
    clearedCount: 0,
    canUndo: false,
    camView: 'iso' as 'iso' | 'top',
  });

  phaseRef.current = phase;
  endCallbackRef.current = onSessionEnd;

  const pushHud = (st: AetherState) => {
    setHud({
      levelIndex: st.levelIndex,
      levelName: st.level.name,
      subtitle: st.level.subtitle,
      moves: st.moves,
      par: st.level.par,
      lit: st.litTargetCount,
      total: st.totalTargetCount,
      solved: st.solved,
      stars: getParStars(st.moves, st.level.par),
      clearedCount: clearedSetRef.current.size,
      canUndo: st.history.length > 0,
      camView: camViewRef.current,
    });
  };

  useEffect(() => {
    clearedSetRef.current = new Set();
    totalMovesRef.current = 0;
    stateRef.current = createAetherState(0);
    rebuildStageRef.current?.();
    syncBeamsRef.current?.();
    requestRenderRef.current?.();
    pushHud(stateRef.current);
  }, [runId]);

  const loadLevel = (idx: number) => {
    stateRef.current = createAetherState(idx);
    soundEngine.play('click');
    rebuildStageRef.current?.();
    syncBeamsRef.current?.();
    requestRenderRef.current?.();
    pushHud(stateRef.current);
  };

  const handleUndo = () => {
    if (undoAetherMove(stateRef.current)) {
      soundEngine.play('click');
      syncBeamsRef.current?.();
      requestRenderRef.current?.();
      pushHud(stateRef.current);
    }
  };

  const handleHint = () => {
    const h = findAetherHint(stateRef.current);
    if (h) {
      soundEngine.play('telegraph');
      syncBeamsRef.current?.();
      requestRenderRef.current?.();
    }
  };

  const handleReset = () => {
    loadLevel(stateRef.current.levelIndex);
  };

  const handleToggleView = () => {
    camViewRef.current = camViewRef.current === 'iso' ? 'top' : 'iso';
    soundEngine.play('click');
    requestRenderRef.current?.();
    pushHud(stateRef.current);
  };

  const handleCompleteRun = () => {
    const cleared = clearedSetRef.current.size;
    const isMaster = packRef.current === 'master' && loadProgression().xp >= 450;
    const baseScore = cleared * 500 + Math.max(0, 800 - totalMovesRef.current * 15);
    endCallbackRef.current({
      score: isMaster ? Math.round(baseScore * 1.25) : baseScore,
      won: cleared === AETHER_LEVELS.length,
      summaryLabel: `${isMaster ? 'Aurora Lab · ' : ''}${
        cleared === AETHER_LEVELS.length ? 'BENCH CALIBRATED' : `${cleared}/8 STAGES SOLVED`
      }`,
      metrics: [
        { label: 'SOLVED', value: `${cleared}/${AETHER_LEVELS.length}` },
        { label: 'TOTAL MOVES', value: String(totalMovesRef.current) },
        { label: 'LAST PAR', value: `${stateRef.current.moves}/${stateRef.current.level.par}` },
      ],
    });
  };

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const isMaster = packRef.current === 'master' && loadProgression().xp >= 450;

    const studio = createStudioScene(mount, {
      backgroundColor: isMaster ? 0x04121d : 0x0b1019,
      fogColor: isMaster ? 0x061b29 : 0x0b1019,
      fogNear: 24,
      fogFar: 58,
      envTheme: isMaster ? 'neon' : 'studio',
      exposure: isMaster ? 1.22 : 1.15,
      bloom: {
        strength: isMaster ? 0.56 : 0.42,
        radius: 0.48,
        threshold: isMaster ? 0.74 : 0.8,
      },
    });
    const { scene, renderer, isSoftwareGl, maxAnisotropy } = studio;

    const camera = new THREE.PerspectiveCamera(40, 1, 0.2, 100);
    camera.position.set(0, 10.6, 8.8);
    camera.lookAt(0, 0.2, 0.2);

    addThreePointLighting(scene, {
      hemiSky: isMaster ? 0x5eead4 : 0xcbd5e1,
      hemiGround: isMaster ? 0x071a26 : 0x111827,
      hemiIntensity: isMaster ? 0.78 : 0.72,
      keyColor: isMaster ? 0xdff8ff : 0xfff3de,
      keyIntensity: isMaster ? 2.25 : 2.15,
      keyPos: [10, 18, 12],
      rimColor: isMaster ? 0x2dd4bf : 0x38bdf8,
      rimIntensity: isMaster ? 1.35 : 1.1,
      rimPos: [-12, 10, -12],
      shadowBounds: 14,
      shadowMapSize: isSoftwareGl ? 1024 : 2048,
    });

    const slateTex = createStoneMasonryTextures(
      maxAnisotropy,
      3,
      3,
      isMaster ? [16, 40, 56] : [28, 34, 48]
    );
    const brassTex = createMetalPBRTextures('#d4a34a', maxAnisotropy, 2, 2);
    const slateMat = new THREE.MeshStandardMaterial({
      map: slateTex.map,
      normalMap: slateTex.normalMap,
      roughnessMap: slateTex.roughnessMap,
      roughness: 0.72,
      metalness: 0.14,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      map: brassTex.map,
      normalMap: brassTex.normalMap,
      roughnessMap: brassTex.roughnessMap,
      color: 0xe6bc6c,
      metalness: 0.86,
      roughness: 0.28,
    });
    const darkMetalMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      metalness: 0.72,
      roughness: 0.36,
    });

    const benchRoot = new THREE.Group();
    const beamGroup = new THREE.Group();
    scene.add(benchRoot, beamGroup);

    const clickableMeshes: THREE.Object3D[] = [];
    const opticVisuals = new Map<string, { pivot: THREE.Group; targetYaw: number; ringMat: THREE.MeshStandardMaterial }>();
    const targetVisuals = new Map<string, { crystal: THREE.Mesh; mat: THREE.MeshStandardMaterial; ringMat: THREE.MeshStandardMaterial; req: string }>();
    const portalRings: THREE.Mesh[] = [];

    const gridToWorld = (gx: number, gy: number, w: number, h: number) => ({
      x: (gx - (w - 1) * 0.5) * CELL_SIZE,
      z: (gy - (h - 1) * 0.5) * CELL_SIZE,
    });

    const rebuildStage = () => {
      const st = stateRef.current;
      const { width, height } = st.level;

      while (benchRoot.children.length > 0) {
        const obj = benchRoot.children.pop()!;
        benchRoot.remove(obj);
      }
      clickableMeshes.length = 0;
      opticVisuals.clear();
      targetVisuals.clear();
      portalRings.length = 0;

      const boardW = width * CELL_SIZE + 0.85;
      const boardD = height * CELL_SIZE + 0.85;

      // Dark slate optical bench plinth
      const plinth = new THREE.Mesh(createBeveledBox(boardW, 0.72, boardD, 0.16), slateMat);
      plinth.position.y = -0.38;
      plinth.receiveShadow = true;
      benchRoot.add(plinth);

      // Machined brass outer border frame
      const frameThick = 0.24;
      const fTop = new THREE.Mesh(createBeveledBox(boardW + 0.36, 0.24, frameThick, 0.05), brassMat);
      fTop.position.set(0, 0.08, -boardD * 0.5 - 0.02);
      const fBot = fTop.clone();
      fBot.position.z = boardD * 0.5 + 0.02;
      const fLeft = new THREE.Mesh(createBeveledBox(frameThick, 0.24, boardD + 0.36, 0.05), brassMat);
      fLeft.position.set(-boardW * 0.5 - 0.02, 0.08, 0);
      const fRight = fLeft.clone();
      fRight.position.x = boardW * 0.5 + 0.02;
      benchRoot.add(fTop, fBot, fLeft, fRight);

      // Recessed grid tile sockets
      const tileGeo = createBeveledBox(CELL_SIZE * 0.9, 0.08, CELL_SIZE * 0.9, 0.06);
      const tileMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.62, metalness: 0.28 });
      for (let gx = 0; gx < width; gx++) {
        for (let gy = 0; gy < height; gy++) {
          const p = gridToWorld(gx, gy, width, height);
          const tile = new THREE.Mesh(tileGeo, tileMat);
          tile.position.set(p.x, 0.02, p.z);
          tile.receiveShadow = true;
          benchRoot.add(tile);
        }
      }

      // Build 3D optical assemblies
      for (const cell of st.cells) {
        const p = gridToWorld(cell.x, cell.y, width, height);
        const key = `${cell.x},${cell.y}`;

        if (cell.kind === 'wall') {
          const monolith = new THREE.Mesh(createBeveledBox(1.12, 1.45, 1.12, 0.12), darkMetalMat);
          monolith.position.set(p.x, 0.72, p.z);
          monolith.castShadow = true;
          const cap = new THREE.Mesh(createBeveledBox(1.18, 0.14, 1.18, 0.04), brassMat);
          cap.position.set(p.x, 1.46, p.z);
          benchRoot.add(monolith, cap);
        } else if (cell.kind === 'emitter' && cell.dir && cell.color) {
          const g = new THREE.Group();
          g.position.set(p.x, 0, p.z);
          g.rotation.y = dirToYaw(cell.dir);
          const base = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.66, 0.34, 8), darkMetalMat);
          base.position.y = 0.18;
          base.castShadow = true;
          const baseCollar = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.05, 8, 24), brassMat);
          baseCollar.rotation.x = Math.PI * 0.5;
          baseCollar.position.y = 0.35;
          // Sculpted gunmetal optical barrel with twin brass collars
          const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.33, 0.92, 16), darkMetalMat);
          barrel.rotation.x = Math.PI * 0.5;
          barrel.position.set(0, BEAM_Y, 0.02);
          barrel.castShadow = true;
          const collarRear = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.37, 0.12, 18), brassMat);
          collarRear.rotation.x = Math.PI * 0.5;
          collarRear.position.set(0, BEAM_Y, 0.32);
          const collarFront = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.12, 18), brassMat);
          collarFront.rotation.x = Math.PI * 0.5;
          collarFront.position.set(0, BEAM_Y, -0.36);
          const lensMat = new THREE.MeshStandardMaterial({
            color: BEAM_HEX[cell.color],
            emissive: BEAM_HEX[cell.color],
            emissiveIntensity: 2.1,
            roughness: 0.08,
          });
          const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.12, 16), lensMat);
          lens.rotation.x = Math.PI * 0.5;
          lens.position.set(0, BEAM_Y, -0.44);
          g.add(base, baseCollar, barrel, collarRear, collarFront, lens);
          benchRoot.add(g);
        } else if ((cell.kind === 'mirror' || cell.kind === 'splitter') && cell.angle) {
          const holder = new THREE.Group();
          holder.position.set(p.x, 0, p.z);

          const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.58, 0.26, 20), darkMetalMat);
          ped.position.y = 0.14;
          ped.castShadow = true;
          holder.add(ped);

          const ringMat = new THREE.MeshStandardMaterial({
            color: cell.rotatable ? 0xf59e0b : 0x64748b,
            emissive: cell.rotatable ? 0xd97706 : 0x0f172a,
            emissiveIntensity: cell.rotatable ? 0.45 : 0.05,
            roughness: 0.3,
            metalness: 0.6,
          });
          const ring = new THREE.Mesh(new THREE.TorusGeometry(0.54, 0.055, 10, 28), ringMat);
          ring.rotation.x = Math.PI * 0.5;
          ring.position.y = 0.28;
          holder.add(ring);

          const pivot = new THREE.Group();
          pivot.position.y = BEAM_Y;
          const yaw = angleToYaw(cell.angle);
          pivot.rotation.y = yaw;

          if (cell.kind === 'mirror') {
            const plate = new THREE.Mesh(createBeveledBox(1.12, 0.62, 0.14, 0.03), brassMat);
            plate.castShadow = true;
            const glass = new THREE.Mesh(
              new THREE.BoxGeometry(0.98, 0.5, 0.18),
              new THREE.MeshStandardMaterial({ color: 0xe0f2fe, metalness: 0.94, roughness: 0.08 })
            );
            pivot.add(plate, glass);
          } else {
            // Faceted translucent sapphire beam splitter
            const slab = new THREE.Mesh(
              new THREE.BoxGeometry(1.06, 0.58, 0.14),
              new THREE.MeshStandardMaterial({
                color: 0x7dd3fc,
                emissive: 0x0284c7,
                emissiveIntensity: 0.5,
                transparent: true,
                opacity: 0.72,
                metalness: 0.45,
                roughness: 0.08,
              })
            );
            const postL = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.68, 10), brassMat);
            postL.position.x = -0.54;
            const postR = postL.clone();
            postR.position.x = 0.54;
            pivot.add(slab, postL, postR);
          }
          holder.add(pivot);

          // Generous invisible hit cylinder for effortless click/tap targeting
          const hitProxy = new THREE.Mesh(
            new THREE.CylinderGeometry(0.74, 0.74, 1.35, 12),
            new THREE.MeshBasicMaterial({ visible: false })
          );
          hitProxy.position.y = 0.68;
          hitProxy.userData = { cellX: cell.x, cellY: cell.y };
          if (cell.rotatable) {
            clickableMeshes.push(hitProxy);
          }
          holder.add(hitProxy);

          benchRoot.add(holder);
          opticVisuals.set(key, { pivot, targetYaw: yaw, ringMat });
        } else if (cell.kind === 'filter' && cell.color) {
          const g = new THREE.Group();
          g.position.set(p.x, 0, p.z);
          const col = BEAM_HEX[cell.color];
          const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.52, 0.28, 16), brassMat);
          stand.position.y = 0.16;
          const ring = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.07, 10, 24), brassMat);
          ring.position.y = BEAM_Y;
          const lens = new THREE.Mesh(
            new THREE.CylinderGeometry(0.38, 0.38, 0.12, 24),
            new THREE.MeshStandardMaterial({
              color: col,
              emissive: col,
              emissiveIntensity: 0.9,
              transparent: true,
              opacity: 0.68,
              roughness: 0.08,
            })
          );
          lens.rotation.x = Math.PI * 0.5;
          lens.position.y = BEAM_Y;
          g.add(stand, ring, lens);
          benchRoot.add(g);
        } else if (cell.kind === 'portal') {
          const g = new THREE.Group();
          g.position.set(p.x, 0, p.z);
          const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.62, 0.16, 24), darkMetalMat);
          pad.position.y = 0.09;
          const pRing = new THREE.Mesh(
            new THREE.TorusGeometry(0.48, 0.08, 12, 28),
            new THREE.MeshStandardMaterial({
              color: 0xa78bfa,
              emissive: 0x8b5cf6,
              emissiveIntensity: 1.4,
              roughness: 0.16,
              metalness: 0.6,
            })
          );
          pRing.position.y = BEAM_Y;
          portalRings.push(pRing);
          const outer = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.04, 10, 28), brassMat);
          outer.position.y = BEAM_Y;
          g.add(pad, pRing, outer);
          benchRoot.add(g);
        } else if (cell.kind === 'target') {
          const req = cell.targetColor ?? 'any';
          const baseCol = req === 'any' ? 0xf8fafc : BEAM_HEX[req];
          const g = new THREE.Group();
          g.position.set(p.x, 0, p.z);
          const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.62, 0.3, 8), darkMetalMat);
          socket.position.y = 0.16;
          socket.castShadow = true;
          const ringMat = new THREE.MeshStandardMaterial({
            color: baseCol,
            emissive: baseCol,
            emissiveIntensity: 0.6,
            roughness: 0.25,
          });
          const reqRing = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.06, 10, 24), ringMat);
          reqRing.rotation.x = Math.PI * 0.5;
          reqRing.position.y = 0.32;
          const crystalMat = new THREE.MeshStandardMaterial({
            color: baseCol,
            emissive: baseCol,
            emissiveIntensity: 0.18,
            roughness: 0.15,
            metalness: 0.3,
          });
          const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.38, 0), crystalMat);
          crystal.scale.set(0.85, 1.45, 0.85);
          crystal.position.y = BEAM_Y + 0.18;
          crystal.castShadow = true;
          g.add(socket, reqRing, crystal);
          benchRoot.add(g);
          targetVisuals.set(key, { crystal, mat: crystalMat, ringMat, req });
        }
      }
    };

    const syncBeams = () => {
      const st = stateRef.current;
      const { width, height } = st.level;

      // Clear previous beam cylinders
      while (beamGroup.children.length > 0) {
        const ch = beamGroup.children.pop() as THREE.Mesh;
        ch.geometry?.dispose();
        (ch.material as THREE.Material)?.dispose();
      }

      // Only place glowing joint spheres at actual bends/endpoints (skip straight-through collinear nodes)
      const nodeDirs = new Map<string, { gx: number; gy: number; color: BeamColor; h: number; v: number; total: number }>();
      const markNode = (gx: number, gy: number, color: BeamColor, horiz: boolean) => {
        const key = `${gx},${gy},${color}`;
        let entry = nodeDirs.get(key);
        if (!entry) {
          entry = { gx, gy, color, h: 0, v: 0, total: 0 };
          nodeDirs.set(key, entry);
        }
        if (horiz) entry.h++;
        else entry.v++;
        entry.total++;
      };

      for (const seg of st.segments) {
        const p1 = gridToWorld(seg.x1, seg.y1, width, height);
        const p2 = gridToWorld(seg.x2, seg.y2, width, height);
        const dx = p2.x - p1.x;
        const dz = p2.z - p1.z;
        const len = Math.hypot(dx, dz);
        if (len < 0.05) continue;

        const isHoriz = Math.abs(dx) > Math.abs(dz);
        markNode(seg.x1, seg.y1, seg.color, isHoriz);
        markNode(seg.x2, seg.y2, seg.color, isHoriz);

        const hex = BEAM_HEX[seg.color];
        const midX = (p1.x + p2.x) * 0.5;
        const midZ = (p1.z + p2.z) * 0.5;
        const ang = Math.atan2(dz, dx);

        // Crisp inner core (open-ended cylinder eliminates flat cap overlap)
        const core = new THREE.Mesh(
          new THREE.CylinderGeometry(0.036, 0.036, len + 0.02, 10, 1, true),
          new THREE.MeshBasicMaterial({ color: 0xffffff })
        );
        core.rotation.z = Math.PI * 0.5;
        core.rotation.y = -ang;
        core.position.set(midX, BEAM_Y, midZ);

        // Rich saturated open-ended outer glow sleeve (zero seam discs!)
        const halo = new THREE.Mesh(
          new THREE.CylinderGeometry(0.15, 0.15, len, 12, 1, true),
          new THREE.MeshBasicMaterial({
            color: hex,
            transparent: true,
            opacity: 0.62,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        halo.rotation.z = Math.PI * 0.5;
        halo.rotation.y = -ang;
        halo.position.set(midX, BEAM_Y, midZ);
        beamGroup.add(core, halo);
      }

      for (const [, nd] of nodeDirs) {
        const isStraightPass = nd.total === 2 && (nd.h === 2 || nd.v === 2);
        if (isStraightPass) continue;
        const jp = gridToWorld(nd.gx, nd.gy, width, height);
        const hex = BEAM_HEX[nd.color];
        const jCore = new THREE.Mesh(
          new THREE.SphereGeometry(0.04, 10, 8),
          new THREE.MeshBasicMaterial({ color: 0xffffff })
        );
        jCore.position.set(jp.x, BEAM_Y, jp.z);
        const jHalo = new THREE.Mesh(
          new THREE.SphereGeometry(0.12, 10, 8),
          new THREE.MeshBasicMaterial({
            color: hex,
            transparent: true,
            opacity: 0.4,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        jHalo.position.set(jp.x, BEAM_Y, jp.z);
        beamGroup.add(jCore, jHalo);
      }

      // Sync target yaw & hint pulse
      for (const c of st.cells) {
        const key = `${c.x},${c.y}`;
        const ov = opticVisuals.get(key);
        if (ov && c.angle) {
          ov.targetYaw = angleToYaw(c.angle);
          const isHint = st.hintCell && st.hintCell.x === c.x && st.hintCell.y === c.y;
          ov.ringMat.emissive.setHex(isHint ? 0x34d399 : c.rotatable ? 0xd97706 : 0x0f172a);
          ov.ringMat.emissiveIntensity = isHint ? 2.2 : c.rotatable ? 0.48 : 0.05;
        }
        const tv = targetVisuals.get(key);
        if (tv) {
          const mask = st.targetMasks[key] ?? 0;
          const lit =
            tv.req === 'any'
              ? mask > 0
              : tv.req === 'emerald'
                ? (mask & 3) === 3
                : tv.req === 'amber'
                  ? (mask & 3) === 1
                  : (mask & 3) === 2;
          const displayCol = mask > 0 ? BEAM_HEX[maskToColor(mask)] : tv.req === 'any' ? 0xf8fafc : BEAM_HEX[tv.req as BeamColor];
          tv.mat.color.setHex(displayCol);
          tv.mat.emissive.setHex(displayCol);
          tv.mat.emissiveIntensity = lit ? 2.0 : mask > 0 ? 0.75 : 0.16;
          tv.ringMat.emissiveIntensity = lit ? 1.8 : 0.45;
        }
      }
    };

    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const onPointerDown = (e: PointerEvent) => {
      if (phaseRef.current !== 'active') return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(clickableMeshes, false);
      if (hits.length > 0) {
        const { cellX, cellY } = hits[0].object.userData as { cellX: number; cellY: number };
        const st = stateRef.current;
        const wasSolved = st.solved;
        if (rotateOptic(st, cellX, cellY)) {
          totalMovesRef.current++;
          soundEngine.play('click');
          triggerGamepadRumble('light');
          if (!wasSolved && st.solved) {
            clearedSetRef.current.add(st.levelIndex);
            soundEngine.play('win');
            triggerGamepadRumble('win');
          }
          syncBeams();
          pushHud(st);
          onDemand.requestRender();
        }
      }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);

    const onDemand = studio.createOnDemandController((dt, elapsed) => {
      let needsMore = false;

      // Smoothly interpolate mirror/splitter rotation
      for (const [, ov] of opticVisuals) {
        const diff = ov.targetYaw - ov.pivot.rotation.y;
        if (Math.abs(diff) > 0.008) {
          ov.pivot.rotation.y += diff * Math.min(1, dt * 16);
          needsMore = true;
        } else {
          ov.pivot.rotation.y = ov.targetYaw;
        }
      }

      // Spin lit crystals & portal rings gently
      const st = stateRef.current;
      for (const [key, tv] of targetVisuals) {
        const mask = st.targetMasks[key] ?? 0;
        if (mask > 0) {
          tv.crystal.rotation.y += dt * 1.4;
          needsMore = true;
        }
      }
      for (const r of portalRings) {
        r.rotation.y += dt * 0.9;
        needsMore = true;
      }

      // Smooth camera position
      const goalX = phaseRef.current === 'title' ? Math.sin(elapsed * 0.35) * 4.2 : 0;
      const goalY = phaseRef.current === 'title' ? 9.8 : camViewRef.current === 'top' ? 13.8 : 10.6;
      const goalZ = phaseRef.current === 'title' ? 8.2 : camViewRef.current === 'top' ? 1.8 : 8.8;
      if (
        Math.abs(camera.position.x - goalX) > 0.02 ||
        Math.abs(camera.position.y - goalY) > 0.02 ||
        Math.abs(camera.position.z - goalZ) > 0.02
      ) {
        camera.position.x += (goalX - camera.position.x) * Math.min(1, dt * 7);
        camera.position.y += (goalY - camera.position.y) * Math.min(1, dt * 7);
        camera.position.z += (goalZ - camera.position.z) * Math.min(1, dt * 7);
        needsMore = true;
      }
      camera.lookAt(0, 0.2, 0.15);

      studio.render(camera);
      return needsMore || phaseRef.current === 'title';
    });

    rebuildStageRef.current = rebuildStage;
    syncBeamsRef.current = syncBeams;
    requestRenderRef.current = onDemand.requestRender;

    const onResize = () => {
      studio.resize(mount.clientWidth || 800, mount.clientHeight || 600, camera);
      onDemand.requestRender();
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(mount);

    rebuildStage();
    syncBeams();
    onResize();
    onDemand.requestRender();

    return () => {
      onDemand.dispose();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      ro.disconnect();
      studio.dispose();
    };
  }, [packId]);

  useEffect(() => {
    requestRenderRef.current?.();
  }, [phase]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0b1019] select-none">
      <div ref={mountRef} className="h-full w-full cursor-pointer" />

      {phase !== 'title' && (
        <>
          {/* Compact Top-Left Bench Header */}
          <div className="pointer-events-none fixed left-4 top-16 z-20 flex flex-col gap-1.5">
            <div className="rounded-lg border border-amber-400/25 bg-[#0e1420]/90 px-3.5 py-2 shadow-lg">
              <div className="text-[10px] font-semibold tracking-[0.18em] text-amber-400/85 uppercase">
                Stage {hud.levelIndex + 1}/{AETHER_LEVELS.length} · {hud.levelName}
              </div>
              <div className="mt-0.5 text-xs text-slate-300">{hud.subtitle}</div>
              <div className="mt-1.5 flex items-center gap-3 font-mono text-xs font-bold tabular-nums">
                <span className="text-emerald-300">
                  Lit {hud.lit}/{hud.total}
                </span>
                <span className="text-slate-300">
                  Moves {hud.moves}/{hud.par}
                </span>
              </div>
            </div>
            <StagePackBar
              defaultLabel="Slate Bench"
              masterLabel="Aurora Lab"
              activePack={packId}
              unlocked={masterUnlocked}
              unlockPts={450}
              masterAccentClass="bg-teal-400 text-[#0A0D13]"
              onSelect={setPackId}
            />
          </div>

          {/* Stage Selector Top-Right */}
          <div className="fixed right-4 top-16 z-20 flex flex-wrap justify-end gap-1">
            {AETHER_LEVELS.map((lvl, idx) => (
              <button
                key={lvl.id}
                type="button"
                onClick={() => loadLevel(idx)}
                className={`h-7 w-7 rounded-md border text-xs font-bold tabular-nums transition-colors ${
                  idx === hud.levelIndex
                    ? 'border-amber-400 bg-amber-500/30 text-amber-100'
                    : clearedSetRef.current.has(idx)
                      ? 'border-emerald-400/45 bg-emerald-950/80 text-emerald-300'
                      : 'border-slate-600/50 bg-[#0e1420]/85 text-slate-300 hover:border-slate-400'
                }`}
              >
                {lvl.id}
              </button>
            ))}
          </div>

          {/* Solved Stage Banner */}
          {hud.solved && (
            <div className="fixed left-1/2 top-20 z-30 flex -translate-x-1/2 items-center gap-3 rounded-lg border border-emerald-400/50 bg-[#0c1a16]/94 px-4 py-2 shadow-xl">
              <div className="text-xs font-bold tracking-[0.14em] text-emerald-300 uppercase">
                Aligned · {'★'.repeat(hud.stars)}{'☆'.repeat(3 - hud.stars)}
              </div>
              {hud.levelIndex + 1 < AETHER_LEVELS.length ? (
                <button
                  type="button"
                  onClick={() => loadLevel(hud.levelIndex + 1)}
                  className="rounded-md bg-emerald-500 px-3 py-1 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                >
                  Next Stage
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleCompleteRun}
                  className="rounded-md bg-amber-400 px-3 py-1 text-xs font-bold text-slate-950 hover:bg-amber-300"
                >
                  Finish Run
                </button>
              )}
            </div>
          )}

          {/* Bottom Bench Controls */}
          <div className="fixed bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2">
            <button
              type="button"
              disabled={!hud.canUndo}
              onClick={handleUndo}
              className="rounded-lg border border-slate-600/50 bg-[#0e1420]/90 px-3.5 py-2 text-xs font-semibold text-slate-200 disabled:opacity-40"
            >
              Undo
            </button>
            <button
              type="button"
              onClick={handleHint}
              className="rounded-lg border border-amber-400/40 bg-[#1a150c]/90 px-3.5 py-2 text-xs font-semibold text-amber-200"
            >
              Hint
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="rounded-lg border border-slate-600/50 bg-[#0e1420]/90 px-3.5 py-2 text-xs font-semibold text-slate-200"
            >
              Reset
            </button>
            <button
              type="button"
              onClick={handleToggleView}
              className="rounded-lg border border-sky-400/40 bg-[#0d1724]/90 px-3.5 py-2 text-xs font-semibold text-sky-200"
            >
              {hud.camView === 'iso' ? 'Top View' : 'Iso View'}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
