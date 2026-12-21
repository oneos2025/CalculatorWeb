import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, RotateCcw } from 'lucide-react';
import {
  applyTilesmithMove,
  createTilesmithState,
  SlideDirection,
  TilesmithState,
  undoTilesmithMove,
} from '../../engines/tilesmith/engine';
import { soundEngine } from '../../utils/audio';
import { loadProgression, subscribeProgression } from '../../utils/progression';
import { createSandstoneStrataTextures, createWoodPBRTextures } from '../../utils/threeMaterials';
import { createBeveledBox } from '../../utils/threePrimitives';
import { createRoundedBoxShape, createStudioScene } from '../../utils/threeSetup';
import { RunOutcome, ShellPhase } from '../ModuleShell';
import { StagePackBar } from '../StagePackBar';

interface TilesmithBoardProps {
  phase: ShellPhase;
  runId: number;
  bestScore: number;
  onSessionEnd: (outcome: RunOutcome) => void;
}

interface ScorePop {
  id: number;
  amount: number;
}

interface TileVisual {
  group: THREE.Group;
  bodyMesh: THREE.Mesh;
  faceMesh: THREE.Mesh;
  curX: number;
  curZ: number;
  targetX: number;
  targetZ: number;
  scale: number;
  popVel: number;
  value: number;
}

function getTileColors(val: number): { bg: string; hex: number; fg: string } {
  switch (val) {
    case 2:
      return { bg: '#EEE4DA', hex: 0xeee4da, fg: '#776E65' };
    case 4:
      return { bg: '#EDE0C8', hex: 0xede0c8, fg: '#776E65' };
    case 8:
      return { bg: '#F2B179', hex: 0xf2b179, fg: '#F9F6F2' };
    case 16:
      return { bg: '#F59563', hex: 0xf59563, fg: '#F9F6F2' };
    case 32:
      return { bg: '#F67C5F', hex: 0xf67c5f, fg: '#F9F6F2' };
    case 64:
      return { bg: '#F65E3B', hex: 0xf65e3b, fg: '#F9F6F2' };
    case 128:
      return { bg: '#EDCF72', hex: 0xedcf72, fg: '#F9F6F2' };
    case 256:
      return { bg: '#EDCC61', hex: 0xedcc61, fg: '#F9F6F2' };
    case 512:
      return { bg: '#EDC850', hex: 0xedc850, fg: '#F9F6F2' };
    case 1024:
      return { bg: '#EDC53F', hex: 0xedc53f, fg: '#F9F6F2' };
    case 2048:
      return { bg: '#EDC22E', hex: 0xedc22e, fg: '#F9F6F2' };
    default:
      return { bg: '#3C3A32', hex: 0x3c3a32, fg: '#F9F6F2' };
  }
}

const CELL_STEP = 2.08;
const GRID_OFFSET = -1.5 * CELL_STEP;

export function TilesmithBoard({ phase, runId, bestScore, onSessionEnd }: TilesmithBoardProps) {
  const [studioXp, setStudioXp] = useState(() => loadProgression().xp);
  const [packId, setPackId] = useState<'default' | 'master'>('default');
  const packRef = useRef<'default' | 'master'>('default');
  packRef.current = packId;
  const masterUnlocked = studioXp >= 400;

  useEffect(() => {
    return subscribeProgression((p) => setStudioXp(p.xp));
  }, []);
  const [moduleState, setModuleState] = useState<TilesmithState>(() => createTilesmithState());
  const [winBannerDismissed, setWinBannerDismissed] = useState(false);
  const [scorePops, setScorePops] = useState<ScorePop[]>([]);

  const mountRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef<TilesmithState>(moduleState);
  stateRef.current = moduleState;

  const requestRenderRef = useRef<() => void>(() => {});

  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  const onSessionEndRef = useRef(onSessionEnd);
  onSessionEndRef.current = onSessionEnd;

  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const reportedRef = useRef(false);
  const popIdRef = useRef(1);

  useEffect(() => {
    setModuleState(createTilesmithState());
    setWinBannerDismissed(false);
    setScorePops([]);
    reportedRef.current = false;
  }, [runId]);

  useEffect(() => {
    requestRenderRef.current();
  }, [moduleState]);

  const handleRestartLocal = useCallback(() => {
    soundEngine.play('click');
    setModuleState(createTilesmithState());
    setWinBannerDismissed(false);
    setScorePops([]);
    reportedRef.current = false;
  }, []);

  const handleMove = useCallback((dir: SlideDirection) => {
    if (phaseRef.current !== 'active') return;
    setModuleState((prev) => {
      if (prev.ended) return prev;
      const res = applyTilesmithMove(prev, dir);
      if (!res.moved) return prev;
      if (res.mergedCount > 0) soundEngine.play('merge');
      else soundEngine.play('slide');

      if (res.scoreDelta > 0) {
        const id = popIdRef.current++;
        setScorePops((pops) => [...pops.slice(-3), { id, amount: res.scoreDelta }]);
        window.setTimeout(() => {
          setScorePops((pops) => pops.filter((p) => p.id !== id));
        }, 620);
      }

      if (res.state.ended && !reportedRef.current) {
        reportedRef.current = true;
        setTimeout(() => {
          onSessionEndRef.current({
            score: res.state.score,
            won: res.state.won,
            summaryLabel: `Peak Tile ${res.state.highestTile} · ${res.state.moves} Moves`,
            metrics: [
              { label: 'Score', value: res.state.score.toLocaleString() },
              { label: 'Peak Tile', value: String(res.state.highestTile) },
              { label: 'Moves', value: String(res.state.moves) },
            ],
          });
        }, 480);
      }
      return res.state;
    });
  }, []);

  const handleUndo = useCallback(() => {
    if (phaseRef.current !== 'active') return;
    soundEngine.play('click');
    setModuleState((prev) => undoTilesmithMove(prev));
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (phaseRef.current !== 'active') return;
      const k = e.key.toLowerCase();
      if (k === 'arrowleft' || k === 'a') {
        e.preventDefault();
        handleMove('left');
      } else if (k === 'arrowright' || k === 'd') {
        e.preventDefault();
        handleMove('right');
      } else if (k === 'arrowup' || k === 'w') {
        e.preventDefault();
        handleMove('up');
      } else if (k === 'arrowdown' || k === 's') {
        e.preventDefault();
        handleMove('down');
      } else if (k === 'z') {
        e.preventDefault();
        handleUndo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleMove, handleUndo]);

  // 3D On-Demand Studio Tray & Sliding Tiles
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const isMaster = packRef.current === 'master' && loadProgression().xp >= 400;

    const studio = createStudioScene(mount, {
      backgroundColor: isMaster ? 0x0f121a : 0xfaf8ef,
      exposure: isMaster ? 1.12 : 0.9,
      envTheme: isMaster ? 'warm-parlor' : 'studio',
      bloom: {
        strength: isMaster ? 0.34 : 0.14,
        radius: 0.38,
        threshold: isMaster ? 0.84 : 0.94,
      },
    });
    const { scene, renderer, maxAnisotropy } = studio;
    renderer.domElement.setAttribute('data-testid', 'tilesmith-canvas');

    const camera = new THREE.PerspectiveCamera(34, 1, 0.5, 60);
    camera.position.set(0, 15.2, 6.1);
    camera.lookAt(0, -0.15, 0.15);

    const hemi = new THREE.HemisphereLight(
      isMaster ? 0xfde68a : 0xffffff,
      isMaster ? 0x1e293b : 0xc7bfb2,
      isMaster ? 0.72 : 0.62
    );
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(isMaster ? 0xffe4b5 : 0xfffbeb, isMaster ? 1.35 : 0.95);
    keyLight.position.set(6, 16, 8);
    if (!studio.isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.left = -7;
      keyLight.shadow.camera.right = 7;
      keyLight.shadow.camera.top = 7;
      keyLight.shadow.camera.bottom = -7;
      keyLight.shadow.bias = -0.0005;
    }
    scene.add(keyLight);

    const sandstonePbr = createSandstoneStrataTextures(maxAnisotropy, 2, 2);
    const walnutPbr = createWoodPBRTextures(
      isMaster ? '#2e2420' : '#806f60',
      isMaster ? '#191311' : '#5e5043',
      maxAnisotropy,
      2,
      2
    );

    // Warm Ivory / Obsidian Atelier Tabletop Plane
    const deskSurface = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 40),
      new THREE.MeshStandardMaterial({
        color: isMaster ? 0x151923 : 0xf6f2e6,
        roughness: 0.88,
        metalness: isMaster ? 0.12 : 0.02,
        envMapIntensity: isMaster ? 0.28 : 0.16,
      })
    );
    deskSurface.rotation.x = -Math.PI * 0.5;
    deskSurface.position.y = -0.58;
    deskSurface.receiveShadow = true;
    scene.add(deskSurface);

    // Classic Sandstone Beveled Board Tray
    const trayShape = createRoundedBoxShape(9.1, 9.1, 0.36);
    const trayGeo = new THREE.ExtrudeGeometry(trayShape, {
      depth: 0.48,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.08,
      bevelSegments: 2,
    });
    trayGeo.rotateX(-Math.PI * 0.5);
    const trayMesh = new THREE.Mesh(
      trayGeo,
      new THREE.MeshStandardMaterial({
        color: 0xa49587,
        normalMap: sandstonePbr.normalMap,
        normalScale: new THREE.Vector2(0.28, 0.28),
        roughnessMap: sandstonePbr.roughnessMap,
        roughness: 0.72,
        metalness: 0.04,
        envMapIntensity: 0.22,
      })
    );
    trayMesh.position.y = -0.5;
    trayMesh.receiveShadow = true;
    scene.add(trayMesh);

    // Outer stepped warm walnut trim collar
    const collarShape = createRoundedBoxShape(9.6, 9.6, 0.44);
    const collarHole = createRoundedBoxShape(8.96, 8.96, 0.32);
    collarShape.holes.push(collarHole);
    const collarGeo = new THREE.ExtrudeGeometry(collarShape, {
      depth: 0.36,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.06,
      bevelSegments: 2,
    });
    collarGeo.rotateX(-Math.PI * 0.5);
    const collarMesh = new THREE.Mesh(
      collarGeo,
      new THREE.MeshStandardMaterial({
        map: walnutPbr.map,
        normalMap: walnutPbr.normalMap,
        normalScale: new THREE.Vector2(0.4, 0.4),
        roughnessMap: walnutPbr.roughnessMap,
        roughness: 0.62,
        metalness: 0.06,
        envMapIntensity: 0.25,
      })
    );
    collarMesh.position.y = -0.34;
    collarMesh.receiveShadow = true;
    scene.add(collarMesh);

    // 16 Rounded Chamfered Recessed Pocket Slots
    const slotGeo = createBeveledBox(1.86, 0.08, 1.86, 0.16, 2);
    const slotMat = new THREE.MeshStandardMaterial({
      color: 0xc2b4a5,
      normalMap: sandstonePbr.normalMap,
      normalScale: new THREE.Vector2(0.22, 0.22),
      roughness: 0.85,
      metalness: 0.02,
      envMapIntensity: 0.18,
    });
    const slotsMesh = new THREE.InstancedMesh(slotGeo, slotMat, 16);
    slotsMesh.receiveShadow = true;
    const dummy = new THREE.Object3D();
    let idx = 0;
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        dummy.position.set(GRID_OFFSET + c * CELL_STEP, 0.05, GRID_OFFSET + r * CELL_STEP);
        dummy.updateMatrix();
        slotsMesh.setMatrixAt(idx++, dummy.matrix);
      }
    }
    slotsMesh.instanceMatrix.needsUpdate = true;
    scene.add(slotsMesh);

    // Shared 3D Extruded Tile Body Geometry & Top Label Plane
    const tileShape = createRoundedBoxShape(1.66, 1.66, 0.14);
    const tileGeo = new THREE.ExtrudeGeometry(tileShape, {
      depth: 0.34,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.06,
      bevelSegments: 2,
    });
    tileGeo.rotateX(-Math.PI * 0.5);
    const faceGeo = new THREE.PlaneGeometry(1.58, 1.58);
    faceGeo.rotateX(-Math.PI * 0.5);

    const textureCache = new Map<number, THREE.CanvasTexture>();
    const faceMatCache = new Map<number, THREE.MeshStandardMaterial>();
    const bodyMatCache = new Map<number, THREE.MeshPhysicalMaterial>();

    const getTileMaterials = (val: number) => {
      if (!faceMatCache.has(val)) {
        const pal = getTileColors(val);
        const canvas = document.createElement('canvas');
        canvas.width = 256;
        canvas.height = 256;
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = pal.bg;
        ctx.fillRect(0, 0, 256, 256);
        ctx.fillStyle = pal.fg;
        const fontPx = val >= 1024 ? 76 : val >= 128 ? 96 : 120;
        ctx.font = `800 ${fontPx}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(val), 128, 134);

        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = maxAnisotropy;
        textureCache.set(val, tex);

        faceMatCache.set(
          val,
          new THREE.MeshStandardMaterial({
            map: tex,
            roughness: 0.48,
            metalness: 0.04,
            envMapIntensity: 0.2,
            emissive: val >= 128 ? pal.hex : 0x000000,
            emissiveIntensity: val >= 128 ? 0.14 : 0,
          })
        );
        bodyMatCache.set(
          val,
          new THREE.MeshPhysicalMaterial({
            color: pal.hex,
            roughness: 0.42,
            clearcoat: 0.25,
            envMapIntensity: 0.22,
            emissive: val >= 128 ? pal.hex : 0x000000,
            emissiveIntensity: val >= 128 ? 0.16 : 0,
          })
        );
      }
      return {
        bodyMat: bodyMatCache.get(val)!,
        faceMat: faceMatCache.get(val)!,
      };
    };

    const tileMap = new Map<number, TileVisual>();

    const syncGridTargets = () => {
      const s = stateRef.current;
      const aliveIds = new Set<number>();

      for (let r = 0; r < 4; r++) {
        for (let c = 0; c < 4; c++) {
          const cell = s.grid[r][c];
          if (!cell) continue;
          aliveIds.add(cell.id);
          const tx = GRID_OFFSET + c * CELL_STEP;
          const tz = GRID_OFFSET + r * CELL_STEP;
          let tv = tileMap.get(cell.id);

          if (!tv) {
            const mats = getTileMaterials(cell.value);
            const group = new THREE.Group();
            const bodyMesh = new THREE.Mesh(tileGeo, mats.bodyMat);
            bodyMesh.castShadow = true;
            bodyMesh.receiveShadow = true;
            const faceMesh = new THREE.Mesh(faceGeo, mats.faceMat);
            faceMesh.position.y = 0.405;
            group.add(bodyMesh, faceMesh);
            group.position.set(tx, 0.09, tz);
            const initScale = cell.spawned ? 0.12 : 1;
            group.scale.setScalar(initScale);
            scene.add(group);
            tv = {
              group,
              bodyMesh,
              faceMesh,
              curX: tx,
              curZ: tz,
              targetX: tx,
              targetZ: tz,
              scale: initScale,
              popVel: cell.merged ? 1.8 : 0,
              value: cell.value,
            };
            tileMap.set(cell.id, tv);
          } else {
            if (tv.value !== cell.value) {
              tv.value = cell.value;
              const mats = getTileMaterials(cell.value);
              tv.bodyMesh.material = mats.bodyMat;
              tv.faceMesh.material = mats.faceMat;
              tv.popVel = 2.0;
              tv.scale = 1.18;
            }
            tv.targetX = tx;
            tv.targetZ = tz;
          }
        }
      }

      for (const [id, tv] of tileMap.entries()) {
        if (!aliveIds.has(id)) {
          scene.remove(tv.group);
          tileMap.delete(id);
        }
      }
    };

    const controller = studio.createOnDemandController((dt) => {
      syncGridTargets();
      let moving = false;

      for (const tv of tileMap.values()) {
        tv.curX = THREE.MathUtils.damp(tv.curX, tv.targetX, 24, dt);
        tv.curZ = THREE.MathUtils.damp(tv.curZ, tv.targetZ, 24, dt);
        tv.scale = THREE.MathUtils.damp(tv.scale, 1, 20, dt);

        if (
          Math.abs(tv.curX - tv.targetX) > 0.004 ||
          Math.abs(tv.curZ - tv.targetZ) > 0.004 ||
          Math.abs(tv.scale - 1) > 0.005
        ) {
          moving = true;
        } else {
          tv.curX = tv.targetX;
          tv.curZ = tv.targetZ;
          tv.scale = 1;
        }

        const lift = (tv.scale > 1 ? (tv.scale - 1) * 1.4 : 0);
        tv.group.position.set(tv.curX, 0.09 + lift, tv.curZ);
        tv.group.scale.set(tv.scale, tv.scale, tv.scale);
      }

      studio.render(camera);
      return moving;
    });

    requestRenderRef.current = controller.requestRender;

    const updateSize = () => {
      studio.resize(mount.clientWidth, mount.clientHeight, camera);
      controller.requestRender();
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(mount);

    controller.requestRender();

    return () => {
      requestRenderRef.current = () => {};
      controller.dispose();
      ro.disconnect();
      textureCache.forEach((t) => t.dispose());
      faceMatCache.forEach((m) => m.dispose());
      bodyMatCache.forEach((m) => m.dispose());
      studio.dispose();
    };
  }, [packId]);

  const finishEarlyWithWin = () => {
    if (reportedRef.current) return;
    reportedRef.current = true;
    const isMaster = packRef.current === 'master' && loadProgression().xp >= 400;
    const finalScore = isMaster ? Math.round(moduleState.score * 1.25) : moduleState.score;
    onSessionEndRef.current({
      score: finalScore,
      won: true,
      summaryLabel: `${isMaster ? 'Obsidian Studio · ' : ''}Reached 2048 in ${moduleState.moves} Moves`,
      metrics: [
        { label: 'Score', value: finalScore.toLocaleString() },
        { label: 'Peak Tile', value: String(moduleState.highestTile) },
        { label: 'Moves', value: String(moduleState.moves) },
      ],
    });
  };

  return (
    <div
      className={`w-full h-full flex flex-col items-center justify-center pt-16 pb-4 px-3 sm:p-6 overflow-y-auto touch-manipulation transition-colors ${
        packId === 'master' ? 'bg-[#0F121A] text-slate-200' : 'bg-[#FAF8EF] text-[#776E65]'
      }`}
    >
      {/* Classic 2048 Header */}
      <div className="w-full max-w-[460px] mb-3 sm:mb-4">
        <div className="flex items-start justify-between gap-3 mb-2.5">
          <h2 className="text-5xl sm:text-[62px] font-extrabold tracking-tight text-[#776E65] leading-none select-none">
            2048
          </h2>

          <div className="flex items-center gap-2">
            <div className="relative bg-[#BBADA0] rounded-md px-3.5 sm:px-5 py-1.5 text-center min-w-[78px] sm:min-w-[92px]">
              <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-[#EEE4DA]">
                Score
              </div>
              <div
                data-testid="tilesmith-score"
                className="font-mono text-lg sm:text-2xl font-bold text-white tabular-nums leading-tight"
              >
                {moduleState.score.toLocaleString()}
              </div>
              {scorePops.map((pop) => (
                <span
                  key={pop.id}
                  className="pointer-events-none absolute inset-x-0 top-1 text-center font-mono text-base font-extrabold text-[#776E65] animate-delta-float"
                >
                  +{pop.amount}
                </span>
              ))}
            </div>

            <div className="bg-[#BBADA0] rounded-md px-3.5 sm:px-5 py-1.5 text-center min-w-[78px] sm:min-w-[92px]">
              <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-[#EEE4DA]">
                Best
              </div>
              <div className="font-mono text-lg sm:text-2xl font-bold text-white tabular-nums leading-tight">
                {Math.max(bestScore, moduleState.score).toLocaleString()}
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs sm:text-sm text-[#776E65]">
            Join the numbers and get to the <strong className="font-bold">2048 tile!</strong>
          </p>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleUndo}
              disabled={moduleState.history.length === 0}
              className="px-3 py-2 min-h-[36px] bg-[#BBADA0] hover:bg-[#AA9B8D] disabled:opacity-45 disabled:pointer-events-none text-white rounded-md text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer touch-manipulation transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Undo</span>
            </button>
            <button
              type="button"
              onClick={handleRestartLocal}
              className="px-3.5 py-2 min-h-[36px] bg-[#8F7A66] hover:bg-[#7D6956] text-[#F9F6F2] rounded-md text-xs font-bold cursor-pointer touch-manipulation transition-colors"
            >
              New Session
            </button>
          </div>
        </div>
        <div className="mt-2.5 flex justify-end">
          <StagePackBar
            defaultLabel="Warm Ivory"
            masterLabel="Obsidian Studio"
            activePack={packId}
            unlocked={masterUnlocked}
            unlockPts={400}
            masterAccentClass="bg-amber-400 text-[#0A0D13]"
            onSelect={setPackId}
          />
        </div>
      </div>

      {/* 3D Tray Container */}
      <div
        data-testid="tilesmith-board"
        onTouchStart={(e) => {
          const t = e.touches[0];
          touchStartRef.current = { x: t.clientX, y: t.clientY };
        }}
        onTouchEnd={(e) => {
          if (!touchStartRef.current) return;
          const t = e.changedTouches[0];
          const dx = t.clientX - touchStartRef.current.x;
          const dy = t.clientY - touchStartRef.current.y;
          touchStartRef.current = null;
          if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
          if (Math.abs(dx) > Math.abs(dy)) handleMove(dx > 0 ? 'right' : 'left');
          else handleMove(dy > 0 ? 'down' : 'up');
        }}
        className="relative w-full max-w-[460px] aspect-square rounded-lg overflow-hidden touch-none select-none"
      >
        <div ref={mountRef} className="w-full h-full" />

        {/* Authentic 2048 Victory Overlay */}
        {moduleState.won && !winBannerDismissed && !moduleState.ended && (
          <div className="absolute inset-0 z-10 rounded-lg bg-[#EDC22E]/88 flex flex-col items-center justify-center p-6 text-center">
            <h3 className="text-4xl sm:text-5xl font-extrabold text-[#F9F6F2] mb-5">You win!</h3>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setWinBannerDismissed(true)}
                className="px-4 py-2.5 bg-[#8F7A66] hover:bg-[#7D6956] text-[#F9F6F2] text-sm font-bold rounded-md cursor-pointer touch-manipulation"
              >
                Keep going
              </button>
              <button
                type="button"
                onClick={finishEarlyWithWin}
                className="px-4 py-2.5 bg-[#776E65] hover:bg-[#665E56] text-[#F9F6F2] text-sm font-bold rounded-md cursor-pointer touch-manipulation"
              >
                Finish Run
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Classic How-To-Play + Accessible Directional Pad */}
      <div className="w-full max-w-[460px] mt-3.5 flex flex-col sm:flex-row items-center justify-between gap-3">
        <p className="text-xs text-[#776E65] text-center sm:text-left leading-relaxed">
          <strong className="uppercase tracking-wide">How to play:</strong> Use arrow keys or swipe to merge matching tiles.
        </p>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            aria-label="Slide Left"
            onClick={() => handleMove('left')}
            className="w-10 h-10 bg-[#EDE0C8] hover:bg-[#E4D3B5] active:bg-[#BBADA0] active:text-white border border-[#D8C7AE] rounded-md flex items-center justify-center text-[#776E65] cursor-pointer touch-manipulation"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Slide Up"
            onClick={() => handleMove('up')}
            className="w-10 h-10 bg-[#EDE0C8] hover:bg-[#E4D3B5] active:bg-[#BBADA0] active:text-white border border-[#D8C7AE] rounded-md flex items-center justify-center text-[#776E65] cursor-pointer touch-manipulation"
          >
            <ArrowUp className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Slide Down"
            onClick={() => handleMove('down')}
            className="w-10 h-10 bg-[#EDE0C8] hover:bg-[#E4D3B5] active:bg-[#BBADA0] active:text-white border border-[#D8C7AE] rounded-md flex items-center justify-center text-[#776E65] cursor-pointer touch-manipulation"
          >
            <ArrowDown className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Slide Right"
            onClick={() => handleMove('right')}
            className="w-10 h-10 bg-[#EDE0C8] hover:bg-[#E4D3B5] active:bg-[#BBADA0] active:text-white border border-[#D8C7AE] rounded-md flex items-center justify-center text-[#776E65] cursor-pointer touch-manipulation"
          >
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
