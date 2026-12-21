import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from 'lucide-react';
import {
  createSerpentState,
  queueSerpentDirection,
  SERPENT_GRID_SIZE,
  SerpentDir,
  SerpentState,
  stepSerpent,
} from '../../engines/serpent/engine';
import { soundEngine } from '../../utils/audio';
import { publishActiveProgress, resetActiveProgress } from '../../utils/liveProgress';
import {
  getActiveModifierTempoScale,
  loadProgression,
  subscribeProgression,
} from '../../utils/progression';
import { createMetalPBRTextures, createStoneMasonryTextures } from '../../utils/threeMaterials';
import { createBeveledBox } from '../../utils/threePrimitives';
import { createContactShadowTexture, createStudioScene } from '../../utils/threeSetup';
import { RunOutcome, ShellPhase } from '../ModuleShell';
import { StagePackBar } from '../StagePackBar';

interface SerpentCanvasProps {
  phase: ShellPhase;
  runId: number;
  touchControls: boolean;
  onSessionEnd: (outcome: RunOutcome) => void;
}

const MAX_SEGMENTS = SERPENT_GRID_SIZE * SERPENT_GRID_SIZE;
const MAX_SPARKS = 120;

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

function dirToYaw(dir: SerpentDir): number {
  switch (dir) {
    case 'right':
      return 0;
    case 'down':
      return -Math.PI * 0.5;
    case 'left':
      return Math.PI;
    case 'up':
      return Math.PI * 0.5;
  }
}

export function SerpentCanvas({ phase, runId, touchControls: showTouch, onSessionEnd }: SerpentCanvasProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef<SerpentState>(createSerpentState(false));
  const [wrapWalls, setWrapWalls] = useState(false);
  const [started, setStarted] = useState(false);
  const [studioXp, setStudioXp] = useState(() => loadProgression().xp);
  const [packId, setPackId] = useState<'default' | 'master'>('default');
  const packRef = useRef<'default' | 'master'>('default');
  packRef.current = packId;
  const masterUnlocked = studioXp >= 400;

  useEffect(() => {
    return subscribeProgression((p) => setStudioXp(p.xp));
  }, []);

  const scoreRef = useRef<HTMLSpanElement>(null);
  const lengthRef = useRef<HTMLSpanElement>(null);
  const speedRef = useRef<HTMLSpanElement>(null);

  const phaseRef = useRef<ShellPhase>(phase);
  phaseRef.current = phase;

  const onSessionEndRef = useRef(onSessionEnd);
  onSessionEndRef.current = onSessionEnd;

  const reportedRef = useRef(false);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const fresh = createSerpentState(wrapWalls);
    stateRef.current = fresh;
    reportedRef.current = false;
    setStarted(false);
    if (scoreRef.current) scoreRef.current.textContent = '0';
    if (lengthRef.current) lengthRef.current.textContent = '3';
    if (speedRef.current) speedRef.current.textContent = '1.0x';
    resetActiveProgress();
  }, [runId]);

  const handleDirectionInput = (dir: SerpentDir) => {
    if (phaseRef.current !== 'active') return;
    const changed = queueSerpentDirection(stateRef.current, dir);
    if (changed && !started) {
      setStarted(true);
    }
  };

  const toggleWallMode = () => {
    setWrapWalls((prev) => {
      const next = !prev;
      stateRef.current.wrapWalls = next;
      soundEngine.play('click');
      return next;
    });
  };

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const isMaster = packRef.current === 'master' && loadProgression().xp >= 400;

    const studio = createStudioScene(mount, {
      backgroundColor: isMaster ? 0x05140f : 0x0a0e16,
      fogExp2: 0.011,
      exposure: isMaster ? 1.24 : 1.16,
      envTheme: isMaster ? 'neon' : 'warm-parlor',
      bloom: {
        strength: isMaster ? 0.52 : 0.38,
        radius: 0.45,
        threshold: isMaster ? 0.78 : 0.84,
      },
    });
    const { scene, renderer, maxAnisotropy } = studio;
    renderer.domElement.setAttribute('data-testid', 'serpent-canvas');

    const camera = new THREE.PerspectiveCamera(42, 1, 0.5, 160);
    camera.position.set(0, 25.0, 15.0);
    camera.lookAt(0, -0.3, 0.5);

    // Studio Lighting
    const hemi = new THREE.HemisphereLight(isMaster ? 0xa7f3d0 : 0xdbeafe, isMaster ? 0x064e3b : 0x1e293b, 0.9);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(isMaster ? 0xecfdf5 : 0xfff7ed, isMaster ? 2.35 : 2.2);
    keyLight.position.set(12, 24, 14);
    if (!studio.isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.left = -13;
      keyLight.shadow.camera.right = 13;
      keyLight.shadow.camera.top = 13;
      keyLight.shadow.camera.bottom = -13;
      keyLight.shadow.bias = -0.0005;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(isMaster ? 0x2dd4bf : 0x34d399, isMaster ? 1.25 : 0.85);
    rimLight.position.set(-14, 10, -14);
    scene.add(rimLight);

    const stonePbr = createStoneMasonryTextures(
      maxAnisotropy,
      6,
      6,
      isMaster ? [24, 62, 52] : [44, 54, 68]
    );
    const plinthStonePbr = createStoneMasonryTextures(
      maxAnisotropy,
      3,
      3,
      isMaster ? [12, 36, 30] : [28, 36, 48]
    );
    const metalPbr = createMetalPBRTextures(isMaster ? '#1f4a3f' : '#334155', maxAnisotropy, 2, 2);

    // Temple Sanctuary Stone Courtyard Surrounding Arena
    const courtyardFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(68, 68),
      new THREE.MeshStandardMaterial({
        map: stonePbr.map,
        normalMap: stonePbr.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: stonePbr.roughnessMap,
        roughness: 0.78,
        metalness: 0.08,
      })
    );
    courtyardFloor.rotation.x = -Math.PI * 0.5;
    courtyardFloor.position.y = -1.66;
    courtyardFloor.receiveShadow = true;
    scene.add(courtyardFloor);

    // Beveled Dark Arena Pedestal + Sub-Plinth
    const plinth = new THREE.Mesh(
      createBeveledBox(21.8, 1.4, 21.8, 0.24, 2),
      new THREE.MeshStandardMaterial({
        map: plinthStonePbr.map,
        normalMap: plinthStonePbr.normalMap,
        normalScale: new THREE.Vector2(0.6, 0.6),
        roughnessMap: plinthStonePbr.roughnessMap,
        roughness: 0.64,
        metalness: 0.22,
      })
    );
    plinth.position.set(0, -0.82, 0);
    plinth.receiveShadow = true;
    const subPlinth = new THREE.Mesh(
      createBeveledBox(22.6, 0.48, 22.6, 0.14, 2),
      new THREE.MeshStandardMaterial({
        map: metalPbr.map,
        normalMap: metalPbr.normalMap,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughnessMap: metalPbr.roughnessMap,
        roughness: 0.46,
        metalness: 0.5,
      })
    );
    subPlinth.position.set(0, -1.42, 0);
    scene.add(plinth, subPlinth);

    // 400 Checkerboard Chamfered Instanced Tiles
    const tileGeo = createBeveledBox(0.92, 0.14, 0.92, 0.08, 1);
    const tileMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      normalMap: metalPbr.normalMap,
      normalScale: new THREE.Vector2(0.28, 0.28),
      roughness: 0.48,
      metalness: 0.22,
    });
    const tileMesh = new THREE.InstancedMesh(tileGeo, tileMat, MAX_SEGMENTS);
    tileMesh.receiveShadow = true;
    let tIdx = 0;
    for (let y = 0; y < SERPENT_GRID_SIZE; y++) {
      for (let x = 0; x < SERPENT_GRID_SIZE; x++) {
        _dummy.position.set(x - 9.5, -0.07, y - 9.5);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.setScalar(1);
        _dummy.updateMatrix();
        tileMesh.setMatrixAt(tIdx, _dummy.matrix);
        _color.set((x + y) % 2 === 0 ? 0x151e2c : 0x1b2638);
        tileMesh.setColorAt(tIdx, _color);
        tIdx++;
      }
    }
    tileMesh.instanceMatrix.needsUpdate = true;
    if (tileMesh.instanceColor) tileMesh.instanceColor.needsUpdate = true;
    scene.add(tileMesh);

    // Tubular Energy Conduit Perimeter Rails + Spherical Corner Stanchions
    const railMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0.85,
      roughness: 0.22,
      metalness: 0.65,
    });
    const hRailGeo = new THREE.CylinderGeometry(0.17, 0.17, 20.7, 12);
    hRailGeo.rotateZ(Math.PI * 0.5);
    const vRailGeo = new THREE.CylinderGeometry(0.17, 0.17, 20.7, 12);
    vRailGeo.rotateX(Math.PI * 0.5);
    const railN = new THREE.Mesh(hRailGeo, railMat);
    railN.position.set(0, 0.18, -10.35);
    const railS = new THREE.Mesh(hRailGeo, railMat);
    railS.position.set(0, 0.18, 10.35);
    const railW = new THREE.Mesh(vRailGeo, railMat);
    railW.position.set(-10.35, 0.18, 0);
    const railE = new THREE.Mesh(vRailGeo, railMat);
    railE.position.set(10.35, 0.18, 0);
    railN.castShadow = railS.castShadow = railW.castShadow = railE.castShadow = true;
    scene.add(railN, railS, railW, railE);

    const postBaseGeo = new THREE.CylinderGeometry(0.24, 0.28, 0.42, 12);
    const postOrbGeo = new THREE.SphereGeometry(0.28, 14, 12);
    const stanchionMat = new THREE.MeshStandardMaterial({
      map: metalPbr.map,
      normalMap: metalPbr.normalMap,
      roughnessMap: metalPbr.roughnessMap,
      roughness: 0.3,
      metalness: 0.8,
    });
    for (const sx of [-10.35, 10.35]) {
      for (const sz of [-10.35, 10.35]) {
        const pb = new THREE.Mesh(postBaseGeo, stanchionMat);
        pb.position.set(sx, 0.08, sz);
        const po = new THREE.Mesh(postOrbGeo, railMat);
        po.position.set(sx, 0.24, sz);
        scene.add(pb, po);
      }
    }

    // 4 Corner Temple Stone Flame Braziers
    const brazierColGeo = new THREE.CylinderGeometry(0.7, 0.95, 2.2, 8);
    const brazierBowlGeo = new THREE.CylinderGeometry(1.1, 0.65, 0.55, 10);
    const flameGeo = new THREE.ConeGeometry(0.55, 1.35, 8);
    const flameMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xf97316,
      emissiveIntensity: 1.6,
      roughness: 0.2,
    });
    const braziers: THREE.Mesh[] = [];
    for (const bx of [-12.6, 12.6]) {
      for (const bz of [-12.6, 12.6]) {
        const col = new THREE.Mesh(brazierColGeo, plinth.material);
        col.position.set(bx, -0.56, bz);
        const bowl = new THREE.Mesh(brazierBowlGeo, stanchionMat);
        bowl.position.set(bx, 0.65, bz);
        const flame = new THREE.Mesh(flameGeo, flameMat);
        flame.position.set(bx, 1.4, bz);
        braziers.push(flame);
        scene.add(col, bowl, flame);
      }
    }
    const brazierLightNW = new THREE.PointLight(0xf97316, 12, 22, 1.6);
    brazierLightNW.position.set(-12.6, 2.0, -12.6);
    const brazierLightSE = new THREE.PointLight(0xf97316, 12, 22, 1.6);
    brazierLightSE.position.set(12.6, 2.0, 12.6);
    scene.add(brazierLightNW, brazierLightSE);

    // Contact Shadow Texture
    const shadowTex = createContactShadowTexture();
    const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.65 });

    // 3D Ruby Apple Group with curved botanical ExtrudeGeometry leaf
    const appleGroup = new THREE.Group();
    const appleBody = new THREE.Mesh(
      new THREE.SphereGeometry(0.4, 20, 16),
      new THREE.MeshPhysicalMaterial({ color: 0xf43f5e, roughness: 0.16, clearcoat: 0.95, emissive: 0x4c0519, emissiveIntensity: 0.25 })
    );
    appleBody.scale.set(1, 0.88, 1);
    appleBody.position.y = 0.44;
    appleBody.castShadow = true;
    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.05, 0.26, 8),
      new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.8 })
    );
    stem.position.set(0, 0.82, 0);
    const leafShape = new THREE.Shape();
    leafShape.moveTo(0, 0);
    leafShape.quadraticCurveTo(0.14, 0.14, 0.3, 0.04);
    leafShape.quadraticCurveTo(0.14, -0.08, 0, 0);
    const leafGeo = new THREE.ExtrudeGeometry(leafShape, {
      depth: 0.03,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 2,
    });
    const leaf = new THREE.Mesh(leafGeo, new THREE.MeshStandardMaterial({ color: 0x34d399, roughness: 0.32 }));
    leaf.position.set(0.02, 0.84, -0.015);
    leaf.rotation.z = 0.28;
    const appleRing = new THREE.Mesh(
      new THREE.RingGeometry(0.42, 0.5, 24),
      new THREE.MeshBasicMaterial({ color: 0xf43f5e, transparent: true, opacity: 0.45, side: THREE.DoubleSide })
    );
    appleRing.rotation.x = -Math.PI * 0.5;
    appleRing.position.y = 0.03;
    appleGroup.add(appleBody, stem, leaf, appleRing);
    scene.add(appleGroup);

    // 3D Golden Bonus Star Group
    const bonusGroup = new THREE.Group();
    const bonusCrystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.38, 0),
      new THREE.MeshPhysicalMaterial({
        color: 0xfbbf24,
        emissive: 0xb45309,
        emissiveIntensity: 0.55,
        roughness: 0.16,
        metalness: 0.65,
        clearcoat: 0.9,
      })
    );
    bonusCrystal.position.y = 0.52;
    bonusCrystal.castShadow = true;
    const bonusHalo = new THREE.Mesh(
      new THREE.TorusGeometry(0.48, 0.045, 10, 28),
      new THREE.MeshBasicMaterial({ color: 0xfef3c7 })
    );
    bonusHalo.rotation.x = Math.PI * 0.5;
    bonusHalo.position.y = 0.12;
    bonusGroup.add(bonusCrystal, bonusHalo);
    bonusGroup.visible = false;
    scene.add(bonusGroup);

    // Sculpted Organic 3D Serpent Head Group
    const headGroup = new THREE.Group();
    const headMat = new THREE.MeshPhysicalMaterial({ color: 0x34d399, roughness: 0.22, clearcoat: 0.82 });
    const headMain = new THREE.Mesh(new THREE.SphereGeometry(0.48, 18, 14), headMat);
    headMain.scale.set(1.06, 0.68, 0.94);
    headMain.position.set(-0.02, 0.36, 0);
    headMain.castShadow = true;
    const snout = new THREE.Mesh(new THREE.SphereGeometry(0.34, 16, 12), headMat);
    snout.scale.set(1.15, 0.64, 0.84);
    snout.position.set(0.34, 0.29, 0);
    snout.castShadow = true;
    const browGeo = new THREE.CapsuleGeometry(0.08, 0.2, 4, 8);
    browGeo.rotateZ(Math.PI * 0.5);
    const browL = new THREE.Mesh(browGeo, headMat);
    browL.position.set(0.18, 0.54, -0.22);
    const browR = browL.clone();
    browR.position.z = 0.22;

    const eyeWhiteMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
    const pupilMat = new THREE.MeshBasicMaterial({ color: 0x090d14 });
    const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), eyeWhiteMat);
    eyeL.position.set(0.24, 0.52, -0.25);
    const eyeR = eyeL.clone();
    eyeR.position.z = 0.25;
    const pupilL = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), pupilMat);
    pupilL.position.set(0.32, 0.54, -0.26);
    const pupilR = pupilL.clone();
    pupilR.position.z = 0.26;

    const tongueShape = new THREE.Shape();
    tongueShape.moveTo(0, -0.04);
    tongueShape.lineTo(0.22, -0.04);
    tongueShape.lineTo(0.34, -0.1);
    tongueShape.lineTo(0.26, 0);
    tongueShape.lineTo(0.34, 0.1);
    tongueShape.lineTo(0.22, 0.04);
    tongueShape.lineTo(0, 0.04);
    tongueShape.closePath();
    const tongueGeo = new THREE.ExtrudeGeometry(tongueShape, { depth: 0.03, bevelEnabled: false });
    tongueGeo.rotateX(Math.PI * 0.5);
    const tongue = new THREE.Mesh(tongueGeo, new THREE.MeshBasicMaterial({ color: 0xf43f5e }));
    tongue.position.set(0.48, 0.24, 0);
    headGroup.add(headMain, snout, browL, browR, eyeL, eyeR, pupilL, pupilR, tongue);
    scene.add(headGroup);

    const headShadow = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), shadowMat);
    headShadow.rotation.x = -Math.PI * 0.5;
    headShadow.position.y = 0.02;
    scene.add(headShadow);

    // Instanced Serpent Body Segments
    const segGeo = new THREE.SphereGeometry(0.41, 16, 14);
    const segMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.28, clearcoat: 0.65 });
    const bodyMesh = new THREE.InstancedMesh(segGeo, segMat, MAX_SEGMENTS);
    bodyMesh.castShadow = true;
    bodyMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    bodyMesh.count = 0;
    scene.add(bodyMesh);

    // Instanced Smooth Spark Orbs
    const sparkGeo = new THREE.IcosahedronGeometry(0.13, 1);
    const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, MAX_SPARKS);
    sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    sparkMesh.count = 0;
    scene.add(sparkMesh);

    const updateSize = () => {
      studio.resize(mount.clientWidth, mount.clientHeight, camera);
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(mount);

    const onKeyDown = (e: KeyboardEvent) => {
      if (phaseRef.current !== 'active') return;
      const k = e.key.toLowerCase();
      let dir: SerpentDir | null = null;
      if (k === 'arrowup' || k === 'w') dir = 'up';
      else if (k === 'arrowdown' || k === 's') dir = 'down';
      else if (k === 'arrowleft' || k === 'a') dir = 'left';
      else if (k === 'arrowright' || k === 'd') dir = 'right';

      if (dir) {
        e.preventDefault();
        if (queueSerpentDirection(stateRef.current, dir)) {
          setStarted(true);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);

    let smoothHeadYaw = 0;

    let tempoScale = getActiveModifierTempoScale();
    const unsubTempo = subscribeProgression((next) => {
      tempoScale = getActiveModifierTempoScale(next);
    });

    const stopLoop = studio.startLoop((dt, elapsed) => {
      const s = stateRef.current;

      if (phaseRef.current === 'active' && !s.ended) {
        const ev = stepSerpent(s, dt * tempoScale);
        publishActiveProgress(s.score);
        if (ev.ateApple) soundEngine.play('pickup');
        if (ev.ateBonus) soundEngine.play('lap');
        if (ev.died) soundEngine.play('hurt');

        if (s.ended && !reportedRef.current) {
          reportedRef.current = true;
          const finalScore = isMaster ? Math.round(s.score * 1.25) : s.score;
          setTimeout(() => {
            onSessionEndRef.current({
              score: finalScore,
              won: s.applesEaten >= 15,
              summaryLabel: `${isMaster ? 'Emerald Citadel · ' : ''}${s.applesEaten} Apples · Final Length ${s.snake.length}`,
              metrics: [
                { label: 'Score', value: finalScore.toLocaleString() },
                { label: 'Length', value: String(s.snake.length) },
                { label: 'Apples', value: String(s.applesEaten) },
              ],
            });
          }, 420);
        }
      }

      if (scoreRef.current) scoreRef.current.textContent = s.score.toLocaleString();
      if (lengthRef.current) lengthRef.current.textContent = String(s.snake.length);
      if (speedRef.current) {
        const mult = (0.145 / s.stepInterval).toFixed(1);
        speedRef.current.textContent = `${mult}x`;
      }

      // Rail glow reflects wrapWalls setting
      railMat.color.setHex(s.wrapWalls ? 0x10b981 : 0xf59e0b);
      railMat.emissive.setHex(s.wrapWalls ? 0x059669 : 0xb45309);

      // Ruby apple pulse
      const pulse = 1 + Math.sin(elapsed * 5.2) * 0.08;
      appleGroup.position.set(s.food.x - 9.5, 0, s.food.y - 9.5);
      appleBody.scale.set(pulse, 0.88 * pulse, pulse);
      appleGroup.rotation.y = elapsed * 1.1;
      appleRing.scale.setScalar(0.95 + Math.sin(elapsed * 5.2) * 0.12);

      // Bonus crystal
      if (s.bonusFood) {
        bonusGroup.visible = true;
        bonusGroup.position.set(s.bonusFood.x - 9.5, 0, s.bonusFood.y - 9.5);
        bonusCrystal.rotation.y = elapsed * 3.2;
        bonusCrystal.position.y = 0.52 + Math.sin(elapsed * 4.5) * 0.1;
        const ratio = Math.max(0.15, s.bonusFood.timer / s.bonusFood.maxTimer);
        bonusHalo.scale.setScalar(ratio);
      } else {
        bonusGroup.visible = false;
      }

      // Serpent interpolation
      const t = s.started && !s.ended ? Math.min(1, s.stepTimer / s.stepInterval) : 1;
      const targetYaw = dirToYaw(s.dir);
      let yawDiff = targetYaw - smoothHeadYaw;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      smoothHeadYaw += yawDiff * Math.min(1, dt * 20);

      let bCount = 0;
      for (let i = 0; i < s.snake.length; i++) {
        const cur = s.snake[i];
        const prev = s.prevSnake[Math.min(i, s.prevSnake.length - 1)] ?? cur;
        const wrapJump = Math.abs(cur.x - prev.x) > 1 || Math.abs(cur.y - prev.y) > 1;
        const ix = wrapJump ? cur.x : prev.x + (cur.x - prev.x) * t;
        const iy = wrapJump ? cur.y : prev.y + (cur.y - prev.y) * t;

        const wx = ix - 9.5;
        const wz = iy - 9.5;

        if (i === 0) {
          headGroup.position.set(wx, 0, wz);
          headGroup.rotation.y = smoothHeadYaw;
          tongue.scale.x = 0.65 + Math.max(0, Math.sin(elapsed * 9)) * 0.7;
          headShadow.position.set(wx, 0.02, wz);
        } else if (bCount < MAX_SEGMENTS) {
          const taper = Math.max(0.68, 1 - (i / Math.max(8, s.snake.length)) * 0.25);
          _dummy.position.set(wx, 0.34 * taper, wz);
          _dummy.rotation.set(0, 0, 0);
          _dummy.scale.set(taper, taper * 0.85, taper);
          _dummy.updateMatrix();
          bodyMesh.setMatrixAt(bCount, _dummy.matrix);
          _color.setHex(i % 3 === 0 ? 0xfbbf24 : i % 2 === 0 ? 0x10b981 : 0x059669);
          bodyMesh.setColorAt(bCount, _color);
          bCount++;
        }
      }
      bodyMesh.count = bCount;
      bodyMesh.instanceMatrix.needsUpdate = true;
      if (bodyMesh.instanceColor) bodyMesh.instanceColor.needsUpdate = true;

      // Particles
      let pCount = 0;
      for (let i = 0; i < s.particles.length && pCount < MAX_SPARKS; i++) {
        const p = s.particles[i];
        if (!p.active) continue;
        const life = Math.max(0, p.life / p.maxLife);
        _dummy.position.set(p.x - 10, 0.45 + (1 - life) * 0.9, p.y - 10);
        _dummy.rotation.set(elapsed * 5 + i, elapsed * 3, 0);
        _dummy.scale.setScalar(Math.max(0.08, p.size * 0.055 * life));
        _dummy.updateMatrix();
        sparkMesh.setMatrixAt(pCount, _dummy.matrix);
        _color.set(p.color);
        sparkMesh.setColorAt(pCount, _color);
        pCount++;
      }
      sparkMesh.count = pCount;
      sparkMesh.instanceMatrix.needsUpdate = true;
      if (sparkMesh.instanceColor) sparkMesh.instanceColor.needsUpdate = true;

      for (let i = 0; i < braziers.length; i++) {
        braziers[i].scale.set(1, 0.85 + Math.sin(elapsed * 9.5 + i * 1.9) * 0.22, 1);
      }

      // Trauma shake
      const shake = s.trauma > 0 ? s.trauma * s.trauma * 0.38 : 0;
      camera.position.set((Math.random() - 0.5) * shake, 25.0 + (Math.random() - 0.5) * shake, 15.0);
      camera.lookAt(0, -0.3, 0.5);

      studio.render(camera);
    });

    return () => {
      unsubTempo();
      stopLoop();
      ro.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      shadowTex.dispose();
      studio.dispose();
    };
  }, [packId]);

  return (
    <div className="w-full h-full bg-[#0B0F17] flex flex-col items-center justify-center pt-16 pb-3 px-3 sm:p-5 overflow-hidden touch-none select-none">
      {/* Telemetry Dock */}
      <div className="w-full max-w-[540px] mb-2.5 sm:mb-3 bg-[#151A23] border border-white/15 rounded-xl px-3.5 py-2 sm:px-4 sm:py-2.5 flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-4 sm:gap-5">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-400">Score</div>
            <span ref={scoreRef} data-testid="serpent-score" className="font-mono text-base sm:text-xl font-bold text-emerald-400 tabular-nums">
              0
            </span>
          </div>
          <div className="h-6 w-px bg-white/10" />
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-400">Length</div>
            <span ref={lengthRef} data-testid="serpent-length" className="font-mono text-base sm:text-lg font-bold text-white tabular-nums">
              3
            </span>
          </div>
          <div className="h-6 w-px bg-white/10 hidden sm:block" />
          <div className="hidden sm:block">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">Speed</div>
            <span ref={speedRef} className="font-mono text-sm font-semibold text-amber-400 tabular-nums">
              1.0x
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.currentTarget.blur();
            toggleWallMode();
          }}
          className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer touch-manipulation ${
            wrapWalls
              ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
              : 'bg-[#0E1219] border-white/15 text-slate-200 hover:border-white/30'
          }`}
        >
          Walls: {wrapWalls ? 'Wrap' : 'Solid'}
        </button>
      </div>

      <div className="mb-2 shrink-0">
        <StagePackBar
          defaultLabel="Stone Plinth"
          masterLabel="Emerald Citadel"
          activePack={packId}
          unlocked={masterUnlocked}
          unlockPts={400}
          masterAccentClass="bg-emerald-400 text-[#0A0D13]"
          onSelect={setPackId}
        />
      </div>

      {/* 3D Arena Stage */}
      <div
        className={`relative w-full ${
          showTouch && phase === 'active' ? 'max-w-[min(92vw,440px)] sm:max-w-[520px]' : 'max-w-[min(94vw,540px)]'
        } aspect-square rounded-2xl overflow-hidden border-2 ${
          wrapWalls ? 'border-emerald-500/50' : 'border-white/15'
        } shadow-2xl bg-[#0B0F17]`}
      >
        <div
          ref={mountRef}
          onPointerDown={(e) => {
            if (phaseRef.current !== 'active') return;
            swipeStartRef.current = { x: e.clientX, y: e.clientY };
          }}
          onPointerMove={(e) => {
            if (!swipeStartRef.current || phaseRef.current !== 'active') return;
            const dx = e.clientX - swipeStartRef.current.x;
            const dy = e.clientY - swipeStartRef.current.y;
            if (Math.hypot(dx, dy) < 24) return;
            swipeStartRef.current = { x: e.clientX, y: e.clientY };
            if (Math.abs(dx) > Math.abs(dy)) {
              handleDirectionInput(dx > 0 ? 'right' : 'left');
            } else {
              handleDirectionInput(dy > 0 ? 'down' : 'up');
            }
          }}
          onPointerUp={() => {
            swipeStartRef.current = null;
          }}
          onPointerCancel={() => {
            swipeStartRef.current = null;
          }}
          className="w-full h-full touch-none"
        />

        {!started && phase === 'active' && (
          <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center">
            <span className="px-3 py-1 rounded-lg bg-[#0A0D13]/90 border border-white/15 text-xs font-medium text-slate-200">
              Press Arrow / WASD or Swipe to Move
            </span>
          </div>
        )}
      </div>

      {/* Touch D-Pad for mobile/tablet */}
      {showTouch && phase === 'active' && (
        <div
          data-testid="serpent-touch-controls"
          className="mt-3 grid grid-cols-3 gap-1.5 w-[186px] shrink-0"
        >
          <div />
          <button
            type="button"
            aria-label="Move Up"
            onPointerDown={(e) => {
              e.preventDefault();
              handleDirectionInput('up');
            }}
            className="h-12 rounded-xl bg-[#18202E] active:bg-emerald-500 active:text-[#0A0D13] border border-white/20 text-white flex items-center justify-center touch-none shadow-md"
          >
            <ArrowUp className="w-5 h-5" aria-hidden="true" />
          </button>
          <div />

          <button
            type="button"
            aria-label="Move Left"
            onPointerDown={(e) => {
              e.preventDefault();
              handleDirectionInput('left');
            }}
            className="h-12 rounded-xl bg-[#18202E] active:bg-emerald-500 active:text-[#0A0D13] border border-white/20 text-white flex items-center justify-center touch-none shadow-md"
          >
            <ArrowLeft className="w-5 h-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Move Down"
            onPointerDown={(e) => {
              e.preventDefault();
              handleDirectionInput('down');
            }}
            className="h-12 rounded-xl bg-[#18202E] active:bg-emerald-500 active:text-[#0A0D13] border border-white/20 text-white flex items-center justify-center touch-none shadow-md"
          >
            <ArrowDown className="w-5 h-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Move Right"
            onPointerDown={(e) => {
              e.preventDefault();
              handleDirectionInput('right');
            }}
            className="h-12 rounded-xl bg-[#18202E] active:bg-emerald-500 active:text-[#0A0D13] border border-white/20 text-white flex items-center justify-center touch-none shadow-md"
          >
            <ArrowRight className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
