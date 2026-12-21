import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { soundEngine } from '../../utils/audio';
import { publishActiveProgress, resetActiveProgress } from '../../utils/liveProgress';
import {
  getCabinetFinish,
  isExtraEquipped,
  loadProgression,
  subscribeProgression,
} from '../../utils/progression';
import {
  addThreePointLighting,
  createMetalPBRTextures,
  createParticlePool,
  createSkyGradientDome,
} from '../../utils/threeMaterials';
import { createBeveledBox, updateShaderTime } from '../../utils/threePrimitives';
import { createRoundedBoxShape, createStudioScene } from '../../utils/threeSetup';
import { RunOutcome, ShellPhase } from '../ModuleShell';

interface HexaStack3DProps {
  phase: ShellPhase;
  runId: number;
  onSessionEnd: (outcome: RunOutcome) => void;
}

type CellVec = [number, number, number];

const SHAPES: { cells: CellVec[]; color: number }[] = [
  { cells: [[0, 0, 0], [1, 0, 0], [0, 0, 1]], color: 0xd97706 },
  { cells: [[0, 0, 0], [1, 0, 0], [2, 0, 0]], color: 0x0891b2 },
  { cells: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], color: 0x059669 },
  { cells: [[0, 0, 0], [1, 0, 0], [0, 0, 1], [1, 0, 1]], color: 0xdb2777 },
  { cells: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [2, 0, 1]], color: 0x7c3aed },
  { cells: [[0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1]], color: 0x2563eb },
  { cells: [[0, 0, 0]], color: 0xeab308 },
];

const GRID_W = 4;
const GRID_D = 4;
const GRID_H = 10;

function createObservatoryDeckTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size * 0.5, size * 0.5, 40, size * 0.5, size * 0.5, size * 0.52);
  grad.addColorStop(0, '#131b2c');
  grad.addColorStop(0.55, '#0b101b');
  grad.addColorStop(1, '#05080f');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle architectural polar ticks around center
  ctx.save();
  ctx.translate(size * 0.5, size * 0.5);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
  ctx.lineWidth = 1.5;
  for (const r of [140, 230, 325, 420]) {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 140, Math.sin(a) * 140);
    ctx.lineTo(Math.cos(a) * (i % 6 === 0 ? 440 : 170), Math.sin(a) * (i % 6 === 0 ? 440 : 170));
    ctx.stroke();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function createWellGridTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0f1623';
  ctx.fillRect(0, 0, size, size);
  const cell = size / GRID_W;
  for (let x = 0; x < GRID_W; x++) {
    for (let y = 0; y < GRID_D; y++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#162032' : '#111927';
      ctx.fillRect(x * cell + 6, y * cell + 6, cell - 12, cell - 12);
      ctx.strokeStyle = 'rgba(212, 164, 56, 0.32)';
      ctx.lineWidth = 3;
      ctx.strokeRect(x * cell + 6, y * cell + 6, cell - 12, cell - 12);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

export function HexaStack3D({ phase, runId, onSessionEnd }: HexaStack3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const onSessionEndRef = useRef(onSessionEnd);
  onSessionEndRef.current = onSessionEnd;

  const [hud, setHud] = useState({ score: 0, layers: 0, level: 1 });
  useEffect(() => {
    publishActiveProgress(hud.score);
  }, [hud.score]);
  const cmdRef = useRef<{
    move: (dx: number, dz: number) => void;
    rotateY: () => void;
    rotateX: () => void;
    drop: () => void;
    orbit: (dir: number) => void;
  }>({
    move: () => {},
    rotateY: () => {},
    rotateX: () => {},
    drop: () => {},
    orbit: () => {},
  });

  useEffect(() => {
    const mountEl = mountRef.current;
    if (!mountEl) return;
    resetActiveProgress();

    const studio = createStudioScene(mountEl, {
      backgroundColor: 0x070a12,
      fogColor: 0x090e1a,
      fogExp2: 0.017,
      exposure: 1.16,
      envTheme: 'studio',
      bloom: { strength: 0.34, radius: 0.42, threshold: 0.85 },
    });
    const { scene, isSoftwareGl, maxAnisotropy } = studio;

    const skyDome = createSkyGradientDome('#050811', '#0c1527', '#141e33', {
      starDensity: 0.35,
      cloudDensity: 0,
    });
    scene.add(skyDome);
    addThreePointLighting(scene, {
      keyColor: 0xfff1d6,
      keyIntensity: 2.05,
      keyPos: [10, 18, 10],
      hemiSky: 0x93c5fd,
      hemiGround: 0x0f172a,
      hemiIntensity: 0.68,
      rimColor: 0x38bdf8,
      rimIntensity: 0.9,
      shadowBounds: 12,
      castShadow: !isSoftwareGl,
    });

    const deckTex = createObservatoryDeckTexture(maxAnisotropy);
    const wellGridTex = createWellGridTexture(maxAnisotropy);
    const metalPbr = createMetalPBRTextures('#2a364a', maxAnisotropy, 2, 2);

    const wellBase = new THREE.Mesh(
      createBeveledBox(GRID_W + 0.44, 0.36, GRID_D + 0.44, 0.08, 2),
      new THREE.MeshStandardMaterial({
        color: 0x161f30,
        roughness: 0.56,
        metalness: 0.42,
      })
    );
    wellBase.position.set(0, -0.18, 0);
    wellBase.receiveShadow = true;
    scene.add(wellBase);

    const gridTop = new THREE.Mesh(
      new THREE.PlaneGeometry(GRID_W + 0.06, GRID_D + 0.06),
      new THREE.MeshStandardMaterial({ map: wellGridTex, roughness: 0.52, metalness: 0.18 })
    );
    gridTop.rotation.x = -Math.PI * 0.5;
    gridTop.position.y = 0.01;
    gridTop.receiveShadow = true;
    scene.add(gridTop);

    const initialFinish = getCabinetFinish(loadProgression().selectedThemeId);
    const brassMat = new THREE.MeshStandardMaterial({
      color: initialFinish.metalHex,
      roughness: 0.24,
      metalness: 0.9,
    });
    const darkMetalMat = new THREE.MeshStandardMaterial({
      map: metalPbr.map,
      normalMap: metalPbr.normalMap,
      roughnessMap: metalPbr.roughnessMap,
      color: initialFinish.trimTintHex,
      roughness: 0.46,
      metalness: 0.68,
    });
    let auroraCrystalActive = isExtraEquipped(loadProgression(), 'hexa-aurora-crystal');
    let refreshCrystalRef: (() => void) | null = null;
    const unsubFinish = subscribeProgression((prog) => {
      const f = getCabinetFinish(prog.selectedThemeId);
      brassMat.color.setHex(f.metalHex);
      darkMetalMat.color.setHex(f.trimTintHex);
      const nextCrystal = isExtraEquipped(prog, 'hexa-aurora-crystal');
      if (nextCrystal !== auroraCrystalActive) {
        auroraCrystalActive = nextCrystal;
        refreshCrystalRef?.();
      }
    });
    const plinthTrim = new THREE.Mesh(
      createBeveledBox(GRID_W + 0.88, 0.18, GRID_D + 0.88, 0.06, 2),
      darkMetalMat
    );
    plinthTrim.position.set(0, -0.38, 0);
    plinthTrim.receiveShadow = true;
    scene.add(plinthTrim);

    // Calm Matte Observatory Floor Deck & Subtle Inlaid Architectural Rings
    const labDeck = new THREE.Mesh(
      new THREE.CylinderGeometry(24, 25, 0.4, 48),
      new THREE.MeshStandardMaterial({
        map: deckTex,
        roughness: 0.84,
        metalness: 0.16,
      })
    );
    labDeck.position.y = -0.68;
    labDeck.receiveShadow = true;
    scene.add(labDeck);

    const floorRingMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.36,
      metalness: 0.78,
    });
    const floorAmberRingMat = new THREE.MeshStandardMaterial({
      color: 0xd4a438,
      emissive: 0xb45309,
      emissiveIntensity: 0.4,
      roughness: 0.3,
      metalness: 0.82,
    });
    for (const [rr, isAmber] of [[4.2, true], [7.6, false], [12.2, false]] as const) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(rr, 0.045, 8, 56),
        isAmber ? floorAmberRingMat : floorRingMat
      );
      ring.rotation.x = Math.PI * 0.5;
      ring.position.y = -0.46;
      scene.add(ring);
    }

    const pylonMat = new THREE.MeshStandardMaterial({
      color: 0x161f30,
      roughness: 0.58,
      metalness: 0.55,
    });
    const beaconMat = new THREE.MeshStandardMaterial({
      color: 0xd4a438,
      emissive: 0xb45309,
      emissiveIntensity: 0.9,
    });
    for (let pi = 0; pi < 6; pi++) {
      const ang = (pi / 6) * Math.PI * 2 + 0.35;
      const dist = 19.5;
      const pxPos = Math.cos(ang) * dist;
      const pzPos = Math.sin(ang) * dist;
      const pylon = new THREE.Mesh(createBeveledBox(1.5, 7.2, 1.5, 0.14, 2), pylonMat);
      pylon.position.set(pxPos, 3.0, pzPos);
      const beacon = new THREE.Mesh(createBeveledBox(1.62, 0.24, 1.62, 0.05, 1), beaconMat);
      beacon.position.set(pxPos, 6.2, pzPos);
      scene.add(pylon, beacon);
    }

    // Brass corner containment pillars with stepped collars, height ticks & turned finials
    const postGeo = new THREE.CylinderGeometry(0.065, 0.075, GRID_H, 14);
    const collarGeo = new THREE.CylinderGeometry(0.11, 0.13, 0.16, 14);
    const tickMat = new THREE.MeshBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.35 });
    const finialPts = [
      new THREE.Vector2(0.02, 0),
      new THREE.Vector2(0.14, 0.04),
      new THREE.Vector2(0.08, 0.14),
      new THREE.Vector2(0.13, 0.24),
      new THREE.Vector2(0.06, 0.36),
      new THREE.Vector2(0, 0.44),
    ];
    const finialGeo = new THREE.LatheGeometry(finialPts, 16);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const pxPos = sx * (GRID_W * 0.5 + 0.16);
        const pzPos = sz * (GRID_D * 0.5 + 0.16);
        const post = new THREE.Mesh(postGeo, brassMat);
        post.position.set(pxPos, GRID_H * 0.5, pzPos);
        const baseCollar = new THREE.Mesh(collarGeo, brassMat);
        baseCollar.position.set(pxPos, 0.08, pzPos);
        const topFinial = new THREE.Mesh(finialGeo, brassMat);
        topFinial.position.set(pxPos, GRID_H + 0.05, pzPos);
        scene.add(post, baseCollar, topFinial);
      }
    }
    // Subtle height measurement rings at y = 2, 4, 6, 8
    const halfRail = GRID_W * 0.5 + 0.16;
    for (const hy of [2, 4, 6, 8]) {
      const hPts = [
        new THREE.Vector3(-halfRail, hy, -halfRail),
        new THREE.Vector3(halfRail, hy, -halfRail),
        new THREE.Vector3(halfRail, hy, halfRail),
        new THREE.Vector3(-halfRail, hy, halfRail),
        new THREE.Vector3(-halfRail, hy, -halfRail),
      ];
      const hLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints(hPts), tickMat);
      scene.add(hLine);
    }

    // Extruded beveled top containment collar frame
    const outerRim = createRoundedBoxShape(GRID_W + 0.54, GRID_D + 0.54, 0.16);
    const innerHole = createRoundedBoxShape(GRID_W + 0.16, GRID_D + 0.16, 0.08);
    outerRim.holes.push(innerHole);
    const topRimGeo = new THREE.ExtrudeGeometry(outerRim, {
      depth: 0.12,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 2,
    });
    topRimGeo.rotateX(Math.PI * 0.5);
    const topRim = new THREE.Mesh(topRimGeo, darkMetalMat);
    topRim.position.y = GRID_H + 0.06;
    scene.add(topRim);

    const blocksGroup = new THREE.Group();
    const activeGroup = new THREE.Group();
    const ghostGroup = new THREE.Group();
    scene.add(blocksGroup, activeGroup, ghostGroup);

    const particles = createParticlePool(scene, 90);

    const camera = new THREE.PerspectiveCamera(46, 1, 0.2, 480);
    let camOrbitYaw = Math.PI * 0.25;
    let camOrbitTarget = Math.PI * 0.25;
    const handleResize = () => studio.resize(mountEl.clientWidth, mountEl.clientHeight, camera);
    handleResize();
    const ro = new ResizeObserver(handleResize);
    ro.observe(mountEl);

    const grid: number[][][] = [];
    const initGrid = () => {
      grid.length = 0;
      for (let y = 0; y < GRID_H; y++) {
        const layer: number[][] = [];
        for (let z = 0; z < GRID_D; z++) {
          layer.push(new Array(GRID_W).fill(0));
        }
        grid.push(layer);
      }
    };

    const blockGeo = createBeveledBox(0.92, 0.92, 0.92, 0.15, 2);
    const coreGeo = createBeveledBox(0.46, 0.46, 0.46, 0.08, 1);
    const ghostGeo = createBeveledBox(0.9, 0.9, 0.9, 0.12, 1);
    const ghostMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24, wireframe: true, transparent: true, opacity: 0.42 });
    const lockedMatCache = new Map<number, THREE.MeshPhysicalMaterial>();
    const syncCrystalMat = (m: THREE.MeshPhysicalMaterial, col: number) => {
      if (auroraCrystalActive) {
        m.color.setHex(0x67e8f9).lerp(new THREE.Color(col), 0.42);
        m.transparent = true;
        m.opacity = 0.8;
        m.roughness = 0.08;
        m.metalness = 0.12;
        m.clearcoat = 1.0;
        m.emissive.setHex(0x0d9488);
        m.emissiveIntensity = 0.28;
      } else {
        m.color.setHex(col);
        m.transparent = false;
        m.opacity = 1;
        m.roughness = 0.2;
        m.metalness = 0.25;
        m.clearcoat = 0.78;
        m.emissive.setHex(0x000000);
        m.emissiveIntensity = 0;
      }
      m.needsUpdate = true;
    };
    const getLockedMat = (col: number) => {
      let m = lockedMatCache.get(col);
      if (!m) {
        m = new THREE.MeshPhysicalMaterial({ color: col, roughness: 0.2, metalness: 0.25, clearcoat: 0.78 });
        syncCrystalMat(m, col);
        lockedMatCache.set(col, m);
      }
      return m;
    };

    let pieceCells: CellVec[] = [[0, 0, 0]];
    let pieceColor = 0xf59e0b;
    let px = 1;
    let py = GRID_H - 1;
    let pz = 1;
    let score = 0;
    let layersCleared = 0;
    let dropTimer = 0;
    let ended = false;

    const gridToWorld = (gx: number, gy: number, gz: number): [number, number, number] => [
      gx - GRID_W * 0.5 + 0.5,
      gy + 0.5,
      gz - GRID_D * 0.5 + 0.5,
    ];

    const canPlace = (cells: CellVec[], tx: number, ty: number, tz: number): boolean => {
      for (const [cx, cy, cz] of cells) {
        const x = tx + cx;
        const y = ty + cy;
        const z = tz + cz;
        if (x < 0 || x >= GRID_W || z < 0 || z >= GRID_D || y < 0) return false;
        if (y < GRID_H && grid[y][z][x] !== 0) return false;
      }
      return true;
    };

    const rebuildMeshes = () => {
      blocksGroup.clear();
      for (let y = 0; y < GRID_H; y++) {
        for (let z = 0; z < GRID_D; z++) {
          for (let x = 0; x < GRID_W; x++) {
            const col = grid[y][z][x];
            if (col !== 0) {
              const m = new THREE.Mesh(blockGeo, getLockedMat(col));
              const [wx, wy, wz] = gridToWorld(x, y, z);
              m.position.set(wx, wy, wz);
              m.castShadow = !isSoftwareGl;
              m.receiveShadow = true;
              blocksGroup.add(m);
            }
          }
        }
      }

      activeGroup.clear();
      ghostGroup.clear();
      let ghostY = py;
      while (canPlace(pieceCells, px, ghostY - 1, pz)) ghostY--;

      ghostMat.color.setHex(pieceColor);
      const pMat = new THREE.MeshPhysicalMaterial({
        color: auroraCrystalActive ? 0x5eead4 : pieceColor,
        roughness: auroraCrystalActive ? 0.08 : 0.18,
        metalness: auroraCrystalActive ? 0.14 : 0.24,
        clearcoat: auroraCrystalActive ? 1.0 : 0.85,
        transparent: auroraCrystalActive,
        opacity: auroraCrystalActive ? 0.82 : 1,
        emissive: auroraCrystalActive ? 0x14b8a6 : pieceColor,
        emissiveIntensity: auroraCrystalActive ? 0.3 : 0.18,
      });
      const coreMat = new THREE.MeshBasicMaterial({ color: 0xfffbeb });

      for (const [cx, cy, cz] of pieceCells) {
        const [wx, wy, wz] = gridToWorld(px + cx, py + cy, pz + cz);
        const m = new THREE.Mesh(blockGeo, pMat);
        m.position.set(wx, wy, wz);
        const c = new THREE.Mesh(coreGeo, coreMat);
        c.position.set(wx, wy, wz);
        activeGroup.add(m, c);

        const [gx, gy, gz] = gridToWorld(px + cx, ghostY + cy, pz + cz);
        const gm = new THREE.Mesh(ghostGeo, ghostMat);
        gm.position.set(gx, gy, gz);
        ghostGroup.add(gm);
      }
    };

    refreshCrystalRef = () => {
      for (const [col, mat] of lockedMatCache.entries()) {
        syncCrystalMat(mat, col);
      }
      rebuildMeshes();
    };

    const spawnPiece = () => {
      const def = SHAPES[Math.floor(Math.random() * SHAPES.length)];
      pieceCells = def.cells.map((c) => [c[0], c[1], c[2]]);
      pieceColor = def.color;
      px = 1;
      pz = 1;
      py = GRID_H - 1;
      if (!canPlace(pieceCells, px, py, pz)) {
        ended = true;
        onSessionEndRef.current({
          score,
          won: layersCleared >= 6,
          summaryLabel: `Cleared ${layersCleared} full 4×4 chamber layers`,
          metrics: [
            { label: 'Score', value: score.toLocaleString() },
            { label: 'Layers', value: `${layersCleared}` },
            { label: 'Level', value: `${1 + Math.floor(layersCleared / 3)}` },
          ],
        });
        return;
      }
      rebuildMeshes();
    };

    const lockPiece = () => {
      for (const [cx, cy, cz] of pieceCells) {
        const x = px + cx;
        const y = py + cy;
        const z = pz + cz;
        if (y >= 0 && y < GRID_H) {
          grid[y][z][x] = pieceColor;
        }
      }
      score += pieceCells.length * 15;

      // Clear completed 4x4 layers
      let clearedNow = 0;
      for (let y = 0; y < GRID_H; y++) {
        let full = true;
        for (let z = 0; z < GRID_D; z++) {
          for (let x = 0; x < GRID_W; x++) {
            if (grid[y][z][x] === 0) full = false;
          }
        }
        if (full) {
          clearedNow++;
          for (let k = 0; k < 14; k++) {
            particles.spawn(
              (Math.random() - 0.5) * 3.5,
              y + 0.5,
              (Math.random() - 0.5) * 3.5,
              (Math.random() - 0.5) * 8,
              4 + Math.random() * 5,
              (Math.random() - 0.5) * 8,
              0xfbbf24,
              0.7,
              0.5
            );
          }
          grid.splice(y, 1);
          const emptyLayer: number[][] = [];
          for (let z = 0; z < GRID_D; z++) emptyLayer.push(new Array(GRID_W).fill(0));
          grid.push(emptyLayer);
          y--;
        }
      }

      if (clearedNow > 0) {
        layersCleared += clearedNow;
        score += clearedNow * clearedNow * 320;
        soundEngine.play('win');
      } else {
        soundEngine.play('click');
      }

      setHud({ score, layers: layersCleared, level: 1 + Math.floor(layersCleared / 3) });
      spawnPiece();
    };

    const tryMove = (dx: number, dz: number) => {
      if (ended || phaseRef.current !== 'active') return;
      if (canPlace(pieceCells, px + dx, py, pz + dz)) {
        px += dx;
        pz += dz;
        rebuildMeshes();
      }
    };

    const tryRotateY = () => {
      if (ended || phaseRef.current !== 'active') return;
      const rot: CellVec[] = pieceCells.map(([x, y, z]) => [-z, y, x]);
      if (canPlace(rot, px, py, pz)) {
        pieceCells = rot;
        soundEngine.play('click');
        rebuildMeshes();
      }
    };

    const tryRotateX = () => {
      if (ended || phaseRef.current !== 'active') return;
      const rot: CellVec[] = pieceCells.map(([x, y, z]) => [x, -z, y]);
      if (canPlace(rot, px, py, pz)) {
        pieceCells = rot;
        soundEngine.play('click');
        rebuildMeshes();
      }
    };

    const hardDrop = () => {
      if (ended || phaseRef.current !== 'active') return;
      let dropped = 0;
      while (canPlace(pieceCells, px, py - 1, pz)) {
        py--;
        dropped++;
      }
      score += dropped * 4;
      lockPiece();
    };

    cmdRef.current = {
      move: tryMove,
      rotateY: tryRotateY,
      rotateX: tryRotateX,
      drop: hardDrop,
      orbit: (dir: number) => {
        camOrbitTarget += dir * (Math.PI * 0.5);
      },
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (phaseRef.current !== 'active' || ended) return;
      switch (e.code) {
        case 'ArrowLeft':
        case 'KeyA':
          tryMove(-1, 0);
          break;
        case 'ArrowRight':
        case 'KeyD':
          tryMove(1, 0);
          break;
        case 'ArrowUp':
        case 'KeyW':
          tryMove(0, -1);
          break;
        case 'ArrowDown':
        case 'KeyS':
          tryMove(0, 1);
          break;
        case 'KeyZ':
        case 'KeyR':
          tryRotateY();
          break;
        case 'KeyX':
          tryRotateX();
          break;
        case 'KeyQ':
          camOrbitTarget -= Math.PI * 0.5;
          break;
        case 'KeyE':
          camOrbitTarget += Math.PI * 0.5;
          break;
        case 'Space':
          e.preventDefault();
          hardDrop();
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);

    initGrid();
    score = 0;
    layersCleared = 0;
    dropTimer = 0;
    ended = false;
    spawnPiece();
    setHud({ score: 0, layers: 0, level: 1 });

    const stopLoop = studio.startLoop((dt, elapsed) => {
      updateShaderTime(skyDome.material, elapsed);
      if (phaseRef.current === 'title') {
        const a = elapsed * 0.35;
        camera.position.set(Math.cos(a) * 14.8, 12.6, Math.sin(a) * 14.8);
        camera.lookAt(0, 4.8, 0);
        studio.render(camera);
        return;
      }

      camOrbitYaw = THREE.MathUtils.lerp(camOrbitYaw, camOrbitTarget, Math.min(1, dt * 8));
      camera.position.set(Math.cos(camOrbitYaw) * 15.4, 13.4, Math.sin(camOrbitYaw) * 15.4);
      camera.lookAt(0, 4.8, 0);

      if (phaseRef.current !== 'active' || ended) {
        studio.render(camera);
        return;
      }

      const level = 1 + Math.floor(layersCleared / 3);
      const interval = Math.max(0.28, 0.92 - (level - 1) * 0.08);
      dropTimer += dt;
      if (dropTimer >= interval) {
        dropTimer = 0;
        if (canPlace(pieceCells, px, py - 1, pz)) {
          py--;
          rebuildMeshes();
        } else {
          lockPiece();
        }
      }

      particles.update(dt, -10);
      studio.render(camera);
    });

    return () => {
      unsubFinish();
      stopLoop();
      ro.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      studio.dispose();
    };
  }, [runId]);

  return (
    <div className="relative w-full h-full">
      <div ref={mountRef} className="w-full h-full" />

      {phase === 'active' && (
        <>
          <div className="fixed top-3 left-3 sm:top-4 sm:left-4 z-10 pointer-events-none flex flex-wrap gap-2">
            <div className="bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Score</div>
              <div className="font-mono text-base font-bold text-white tabular-nums">
                {hud.score.toLocaleString()}
              </div>
            </div>
            <div className="bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Layers · Lv</div>
              <div className="font-mono text-base font-bold text-amber-400 tabular-nums">
                {hud.layers} · Lv.{hud.level}
              </div>
            </div>
          </div>

          <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-10 flex flex-wrap items-center justify-center gap-1.5 bg-[#0E131D]/92 border border-white/15 rounded-xl px-3 py-2">
            <button
              type="button"
              onClick={() => cmdRef.current.orbit(-1)}
              className="px-2.5 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#253045] text-xs font-bold text-slate-200 cursor-pointer"
            >
              Cam Q
            </button>
            <button
              type="button"
              onClick={() => cmdRef.current.rotateY()}
              className="px-3 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#253045] text-xs font-bold text-cyan-300 cursor-pointer"
            >
              Rot Y [Z]
            </button>
            <button
              type="button"
              onClick={() => cmdRef.current.rotateX()}
              className="px-3 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#253045] text-xs font-bold text-cyan-300 cursor-pointer"
            >
              Flip [X]
            </button>
            <button
              type="button"
              onClick={() => cmdRef.current.drop()}
              className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0A0D13] text-xs font-bold cursor-pointer"
            >
              Drop [Space]
            </button>
            <button
              type="button"
              onClick={() => cmdRef.current.orbit(1)}
              className="px-2.5 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#253045] text-xs font-bold text-slate-200 cursor-pointer"
            >
              Cam E
            </button>
          </div>
        </>
      )}
    </div>
  );
}
