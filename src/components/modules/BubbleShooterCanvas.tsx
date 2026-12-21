import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RefreshCw } from 'lucide-react';
import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  BUBBLE_HEX,
  BUBBLE_RADIUS,
  BubbleColor,
  BubbleShooterState,
  clampAimAngle,
  computeAimRay,
  createBubbleShooterState,
  DANGER_Y,
  fireBubble,
  getCellCenter,
  LAUNCHER_X,
  LAUNCHER_Y,
  SHOTS_PER_CEILING_DROP,
  setAimTowardPoint,
  stepBubbleShooter,
  swapShooterBubble,
  TOP_MARGIN,
  WALL_LEFT,
  WALL_RIGHT,
} from '../../engines/bubble-shooter/engine';
import { soundEngine } from '../../utils/audio';
import { publishActiveProgress, resetActiveProgress } from '../../utils/liveProgress';
import {
  getActiveModifierTempoScale,
  loadProgression,
  subscribeProgression,
} from '../../utils/progression';
import { createMetalPBRTextures, createSkyGradientDome } from '../../utils/threeMaterials';
import { createBeveledBox, updateShaderTime } from '../../utils/threePrimitives';
import { createStudioScene } from '../../utils/threeSetup';
import { RunOutcome, ShellPhase } from '../ModuleShell';
import { StagePackBar } from '../StagePackBar';

interface BubbleShooterCanvasProps {
  phase: ShellPhase;
  runId: number;
  onSessionEnd: (outcome: RunOutcome) => void;
}

const S = 0.03; // 520x720 -> 15.6 x 21.6 world units
const NEXT_ORB_X = 76;
const NEXT_ORB_Y = 656;
const MAX_ORBS = 220;
const MAX_AIM_DOTS = 36;
const MAX_SPARKS = 140;

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
const _raycaster = new THREE.Raycaster();
const _ndc = new THREE.Vector2();
const _planeZ0 = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
const _hitPt = new THREE.Vector3();

function toWorldX(x: number): number {
  return (x - BOARD_WIDTH * 0.5) * S;
}

function toWorldY(y: number): number {
  return (BOARD_HEIGHT * 0.5 - y) * S;
}

function createBubbleMeshGroup(radius: number): {
  group: THREE.Group;
  shellMat: THREE.MeshPhysicalMaterial;
  coreMat: THREE.MeshBasicMaterial;
} {
  const group = new THREE.Group();
  const shellMat = new THREE.MeshPhysicalMaterial({
    color: 0xf59e0b,
    roughness: 0.12,
    metalness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    transparent: true,
    opacity: 0.92,
  });
  const shell = new THREE.Mesh(new THREE.SphereGeometry(radius, 18, 14), shellMat);
  const coreMat = new THREE.MeshBasicMaterial({ color: 0xfef3c7 });
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(radius * 0.44, 0), coreMat);
  group.add(shell, core);
  return { group, shellMat, coreMat };
}

export function BubbleShooterCanvas({ phase, runId, onSessionEnd }: BubbleShooterCanvasProps) {
  const [studioXp, setStudioXp] = useState(() => loadProgression().xp);
  const [packId, setPackId] = useState<'default' | 'master'>('default');
  const packRef = useRef<'default' | 'master'>('default');
  packRef.current = packId;
  const masterUnlocked = studioXp >= 400;

  useEffect(() => {
    return subscribeProgression((p) => setStudioXp(p.xp));
  }, []);
  const mountRef = useRef<HTMLDivElement>(null);

  const scoreRef = useRef<HTMLSpanElement>(null);
  const comboRef = useRef<HTMLSpanElement>(null);
  const dropCountRef = useRef<HTMLSpanElement>(null);
  const [nextColor, setNextColor] = useState<BubbleColor>('amber');

  const phaseRef = useRef<ShellPhase>(phase);
  phaseRef.current = phase;

  const onSessionEndRef = useRef(onSessionEnd);
  onSessionEndRef.current = onSessionEnd;

  const stateRef = useRef<BubbleShooterState>(createBubbleShooterState());
  const keysRef = useRef<Set<string>>(new Set());
  const touchDraggingRef = useRef(false);
  const lastNextColorRef = useRef<BubbleColor>(stateRef.current.nextColor);
  const reportedRef = useRef(false);

  useEffect(() => {
    const fresh = createBubbleShooterState();
    stateRef.current = fresh;
    lastNextColorRef.current = fresh.nextColor;
    setNextColor(fresh.nextColor);
    reportedRef.current = false;
    touchDraggingRef.current = false;
    keysRef.current.clear();
    resetActiveProgress();
  }, [runId]);

  useEffect(() => {
    if (phase !== 'active') {
      keysRef.current.clear();
      touchDraggingRef.current = false;
    }
  }, [phase]);

  const handleSwapClick = () => {
    if (phaseRef.current !== 'active') return;
    const s = stateRef.current;
    if (swapShooterBubble(s)) {
      soundEngine.play('slide');
      lastNextColorRef.current = s.nextColor;
      setNextColor(s.nextColor);
    }
  };

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const isMaster = packRef.current === 'master' && loadProgression().xp >= 400;

    const studio = createStudioScene(mount, {
      backgroundColor: isMaster ? 0x04131c : 0x050814,
      fogExp2: 0.008,
      exposure: isMaster ? 1.24 : 1.18,
      envTheme: 'neon',
      bloom: {
        strength: isMaster ? 0.54 : 0.4,
        radius: 0.46,
        threshold: isMaster ? 0.76 : 0.84,
      },
    });
    const { scene, renderer, maxAnisotropy } = studio;
    renderer.domElement.setAttribute('data-testid', 'prism-pop-canvas');

    const camera = new THREE.PerspectiveCamera(42, BOARD_WIDTH / BOARD_HEIGHT, 0.5, 240);
    camera.position.set(0, -1.6, 29.8);
    camera.lookAt(0, 0.2, 0);

    // Deep-Space / Aurora Observatory Star & Nebula Sky Dome
    const skyDome = createSkyGradientDome(
      isMaster ? '#020b14' : '#040712',
      isMaster ? '#063340' : '#0e1630',
      isMaster ? '#0f766e' : '#1d1b4b',
      {
        starDensity: isMaster ? 1.25 : 0.95,
        cloudDensity: 0,
        nebulaColor: isMaster ? 0x2dd4bf : 0x38bdf8,
        sunDir: [0.35, 0.65, -0.65],
        sunColor: isMaster ? 0x99f6e4 : 0xfde68a,
        radius: 140,
      }
    );
    scene.add(skyDome);

    // Studio Lighting
    const hemi = new THREE.HemisphereLight(isMaster ? 0x99f6e4 : 0xe0f2fe, 0x1e293b, 0.95);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(isMaster ? 0xf0fdfa : 0xfffbeb, 2.3);
    keyLight.position.set(10, 14, 18);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(isMaster ? 0x2dd4bf : 0x38bdf8, isMaster ? 1.25 : 0.95);
    rimLight.position.set(-14, -6, 10);
    scene.add(rimLight);

    const chamberPbr = createMetalPBRTextures('#131b2b', maxAnisotropy, 3, 4);
    const slatePbr = createMetalPBRTextures('#273347', maxAnisotropy, 2, 4);
    const brassPbr = createMetalPBRTextures('#d97706', maxAnisotropy, 2, 2);

    // Observatory Chamber Backplate & Chamfered Brass/Slate Frame
    const chamberW = (WALL_RIGHT - WALL_LEFT) * S;
    const chamberH = (BOARD_HEIGHT - TOP_MARGIN) * S;
    const backplate = new THREE.Mesh(
      createBeveledBox(chamberW + 0.24, chamberH + 0.44, 0.5, 0.08, 2),
      new THREE.MeshStandardMaterial({
        map: chamberPbr.map,
        normalMap: chamberPbr.normalMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughnessMap: chamberPbr.roughnessMap,
        roughness: 0.68,
        metalness: 0.35,
      })
    );
    backplate.position.set(0, toWorldY((TOP_MARGIN + BOARD_HEIGHT) * 0.5), -0.95);
    scene.add(backplate);

    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      normalMap: brassPbr.normalMap,
      normalScale: new THREE.Vector2(0.4, 0.4),
      roughnessMap: brassPbr.roughnessMap,
      roughness: 0.24,
      metalness: 0.86,
    });
    const slateMat = new THREE.MeshStandardMaterial({
      map: slatePbr.map,
      normalMap: slatePbr.normalMap,
      normalScale: new THREE.Vector2(0.5, 0.5),
      roughnessMap: slatePbr.roughnessMap,
      roughness: 0.42,
      metalness: 0.55,
    });

    // Brass Astrolabe Dial Rings inlaid on Observatory Backplate
    const astrolabeOuter = new THREE.Mesh(new THREE.TorusGeometry(4.6, 0.06, 10, 48), brassMat);
    astrolabeOuter.position.set(0, 1.2, -0.66);
    const astrolabeInner = new THREE.Mesh(new THREE.TorusGeometry(2.8, 0.045, 10, 40), brassMat);
    astrolabeInner.position.set(0, 1.2, -0.66);
    scene.add(astrolabeOuter, astrolabeInner);

    const leftWall = new THREE.Mesh(createBeveledBox(0.68, BOARD_HEIGHT * S, 1.5, 0.1, 2), slateMat);
    leftWall.position.set(toWorldX(WALL_LEFT) - 0.34, 0, -0.2);
    const rightWall = new THREE.Mesh(createBeveledBox(0.68, BOARD_HEIGHT * S, 1.5, 0.1, 2), slateMat);
    rightWall.position.set(toWorldX(WALL_RIGHT) + 0.34, 0, -0.2);
    const topWall = new THREE.Mesh(createBeveledBox(BOARD_WIDTH * S + 0.68, 0.78, 1.62, 0.12, 2), slateMat);
    topWall.position.set(0, toWorldY(TOP_MARGIN) + 0.36, -0.2);
    scene.add(leftWall, rightWall, topWall);

    // Machined corner brass cap rivets
    const cornerCapGeo = new THREE.CylinderGeometry(0.24, 0.24, 1.72, 16);
    cornerCapGeo.rotateX(Math.PI * 0.5);
    const capL = new THREE.Mesh(cornerCapGeo, brassMat);
    capL.position.set(toWorldX(WALL_LEFT) - 0.3, toWorldY(TOP_MARGIN) + 0.34, -0.18);
    const capR = new THREE.Mesh(cornerCapGeo, brassMat);
    capR.position.set(toWorldX(WALL_RIGHT) + 0.3, toWorldY(TOP_MARGIN) + 0.34, -0.18);
    scene.add(capL, capR);

    // Chamfered inner brass trim rails
    const leftTrim = new THREE.Mesh(createBeveledBox(0.11, chamberH, 1.56, 0.03, 1), brassMat);
    leftTrim.position.set(toWorldX(WALL_LEFT), toWorldY((TOP_MARGIN + BOARD_HEIGHT) * 0.5), -0.18);
    const rightTrim = new THREE.Mesh(createBeveledBox(0.11, chamberH, 1.56, 0.03, 1), brassMat);
    rightTrim.position.set(toWorldX(WALL_RIGHT), toWorldY((TOP_MARGIN + BOARD_HEIGHT) * 0.5), -0.18);
    const topTrim = new THREE.Mesh(createBeveledBox(chamberW, 0.13, 1.56, 0.03, 1), brassMat);
    topTrim.position.set(0, toWorldY(TOP_MARGIN), -0.18);
    scene.add(leftTrim, rightTrim, topTrim);

    // Crimson Danger Horizon Conduit (emissive for HDR bloom)
    const dangerBar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.045, chamberW - 0.3, 10),
      new THREE.MeshStandardMaterial({
        color: 0xf43f5e,
        emissive: 0xf43f5e,
        emissiveIntensity: 1.4,
        roughness: 0.25,
        transparent: true,
        opacity: 0.85,
      })
    );
    dangerBar.rotation.z = Math.PI * 0.5;
    dangerBar.position.set(0, toWorldY(DANGER_Y), -0.55);
    scene.add(dangerBar);

    // Instanced Prism Spheres (Shell + Inner Facet Core)
    const orbRadius = (BUBBLE_RADIUS - 1) * S;
    const orbShellGeo = new THREE.SphereGeometry(orbRadius, 18, 14);
    const orbShellMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.12,
      metalness: 0.06,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
    });
    const orbShellMesh = new THREE.InstancedMesh(orbShellGeo, orbShellMat, MAX_ORBS);
    orbShellMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    orbShellMesh.count = 0;

    const orbCoreGeo = new THREE.OctahedronGeometry(orbRadius * 0.48, 0);
    const orbCoreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const orbCoreMesh = new THREE.InstancedMesh(orbCoreGeo, orbCoreMat, MAX_ORBS);
    orbCoreMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    orbCoreMesh.count = 0;
    scene.add(orbShellMesh, orbCoreMesh);

    // Instanced Aim Trajectory Dots
    const aimDotMesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.11, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      MAX_AIM_DOTS
    );
    aimDotMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    aimDotMesh.count = 0;
    scene.add(aimDotMesh);

    // Next Orb 3D Chamber Pedestal
    const nextDockGroup = new THREE.Group();
    nextDockGroup.position.set(toWorldX(NEXT_ORB_X), toWorldY(NEXT_ORB_Y), 0);
    const nextRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.84, 0.1, 10, 28),
      slateMat
    );
    const nextOrb = createBubbleMeshGroup(0.48);
    nextDockGroup.add(nextRing, nextOrb.group);
    scene.add(nextDockGroup);

    // Brass Launcher Turret (Turned LatheGeometry ribbed telescope cannon)
    const turretRoot = new THREE.Group();
    turretRoot.position.set(toWorldX(LAUNCHER_X), toWorldY(LAUNCHER_Y), 0);

    const turretBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.95, 1.22, 0.85, 22),
      slateMat
    );
    turretBase.rotation.x = Math.PI * 0.5;
    turretBase.position.set(0, -0.35, -0.2);
    const turretCollar = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.12, 12, 28), brassMat);
    turretCollar.position.set(0, 0, 0.15);

    const turretBarrelPivot = new THREE.Group();
    const barrelPts = [
      new THREE.Vector2(0.46, 0.05),
      new THREE.Vector2(0.5, 0.25),
      new THREE.Vector2(0.4, 0.35),
      new THREE.Vector2(0.43, 0.62),
      new THREE.Vector2(0.36, 0.72),
      new THREE.Vector2(0.39, 0.96),
      new THREE.Vector2(0.34, 1.04),
      new THREE.Vector2(0.36, 1.28),
      new THREE.Vector2(0.45, 1.38),
      new THREE.Vector2(0.41, 1.46),
      new THREE.Vector2(0.28, 1.44),
    ];
    const barrelBody = new THREE.Mesh(new THREE.LatheGeometry(barrelPts, 20), brassMat);
    const barrelMuzzle = new THREE.Mesh(
      new THREE.TorusGeometry(0.4, 0.075, 10, 22),
      new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.18, metalness: 0.88 })
    );
    barrelMuzzle.rotation.x = Math.PI * 0.5;
    barrelMuzzle.position.y = 1.42;
    turretBarrelPivot.add(barrelBody, barrelMuzzle);

    const activeChamberOrb = createBubbleMeshGroup(0.52);
    activeChamberOrb.group.position.set(0, 0, 0.18);

    turretRoot.add(turretBase, turretCollar, turretBarrelPivot, activeChamberOrb.group);
    scene.add(turretRoot);

    // Instanced Smooth Spark Orbs
    const sparkMesh = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(0.15, 1),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      MAX_SPARKS
    );
    sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    sparkMesh.count = 0;
    scene.add(sparkMesh);

    const updateSize = () => {
      studio.resize(mount.clientWidth, mount.clientHeight, camera);
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(mount);

    const clientToBoard = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        return { x: LAUNCHER_X, y: LAUNCHER_Y - 120 };
      }
      _ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      _ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.setFromCamera(_ndc, camera);
      if (_raycaster.ray.intersectPlane(_planeZ0, _hitPt)) {
        return {
          x: _hitPt.x / S + BOARD_WIDTH * 0.5,
          y: BOARD_HEIGHT * 0.5 - _hitPt.y / S,
        };
      }
      return {
        x: ((clientX - rect.left) / rect.width) * BOARD_WIDTH,
        y: ((clientY - rect.top) / rect.height) * BOARD_HEIGHT,
      };
    };

    const shootIfReady = () => {
      const s = stateRef.current;
      if (fireBubble(s)) {
        soundEngine.play('shoot');
        lastNextColorRef.current = s.nextColor;
        setNextColor(s.nextColor);
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (phaseRef.current !== 'active') return;
      if (e.button === 2) return;
      const pt = clientToBoard(e.clientX, e.clientY);

      if (Math.hypot(pt.x - NEXT_ORB_X, pt.y - NEXT_ORB_Y) <= 44) {
        if (swapShooterBubble(stateRef.current)) {
          soundEngine.play('slide');
          lastNextColorRef.current = stateRef.current.nextColor;
          setNextColor(stateRef.current.nextColor);
        }
        return;
      }

      setAimTowardPoint(stateRef.current, pt.x, pt.y);

      if (e.pointerType === 'touch') {
        touchDraggingRef.current = true;
        try {
          renderer.domElement.setPointerCapture(e.pointerId);
        } catch {
          // Ignore capture errors
        }
      } else {
        shootIfReady();
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (phaseRef.current !== 'active') return;
      if (e.pointerType === 'touch' && !touchDraggingRef.current) return;
      const pt = clientToBoard(e.clientX, e.clientY);
      setAimTowardPoint(stateRef.current, pt.x, pt.y);
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerType === 'touch' && touchDraggingRef.current) {
        touchDraggingRef.current = false;
        if (phaseRef.current !== 'active') return;
        const pt = clientToBoard(e.clientX, e.clientY);
        if (Math.hypot(pt.x - NEXT_ORB_X, pt.y - NEXT_ORB_Y) > 44) {
          setAimTowardPoint(stateRef.current, pt.x, pt.y);
          shootIfReady();
        }
      }
    };

    const onPointerCancel = () => {
      touchDraggingRef.current = false;
    };

    const onContextMenu = (e: MouseEvent) => {
      if (phaseRef.current !== 'active') return;
      e.preventDefault();
      if (swapShooterBubble(stateRef.current)) {
        soundEngine.play('slide');
        lastNextColorRef.current = stateRef.current.nextColor;
        setNextColor(stateRef.current.nextColor);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (phaseRef.current !== 'active') return;
      const k = e.key.toLowerCase();
      if (k === 'arrowleft' || k === 'a' || k === 'arrowright' || k === 'd') {
        e.preventDefault();
        keysRef.current.add(k);
      } else if (k === ' ' || k === 'x') {
        e.preventDefault();
        if (swapShooterBubble(stateRef.current)) {
          soundEngine.play('slide');
          lastNextColorRef.current = stateRef.current.nextColor;
          setNextColor(stateRef.current.nextColor);
        }
      } else if (k === 'enter' || k === 'w' || k === 'arrowup') {
        e.preventDefault();
        shootIfReady();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.key.toLowerCase());
    };

    const clearInputs = () => {
      keysRef.current.clear();
      touchDraggingRef.current = false;
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointercancel', onPointerCancel);
    renderer.domElement.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearInputs);
    document.addEventListener('visibilitychange', clearInputs);

    const pushOrb = (count: number, wx: number, wy: number, color: BubbleColor, spin: number): number => {
      if (count >= MAX_ORBS) return count;
      const palette = BUBBLE_HEX[color];
      _dummy.position.set(wx, wy, 0);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.setScalar(1);
      _dummy.updateMatrix();
      orbShellMesh.setMatrixAt(count, _dummy.matrix);
      _color.set(palette.fill);
      orbShellMesh.setColorAt(count, _color);

      _dummy.rotation.set(spin * 0.6, spin, 0);
      _dummy.updateMatrix();
      orbCoreMesh.setMatrixAt(count, _dummy.matrix);
      _color.set(palette.rim);
      orbCoreMesh.setColorAt(count, _color);
      return count + 1;
    };

    let tempoScale = getActiveModifierTempoScale();
    const unsubTempo = subscribeProgression((next) => {
      tempoScale = getActiveModifierTempoScale(next);
    });

    const stopLoop = studio.startLoop((dt, elapsed) => {
      const s = stateRef.current;

      if (phaseRef.current === 'active' && !s.ended) {
        const keys = keysRef.current;
        const aimDelta =
          (keys.has('arrowright') || keys.has('d') ? 1 : 0) -
          (keys.has('arrowleft') || keys.has('a') ? 1 : 0);
        if (aimDelta !== 0) {
          s.aimAngle = clampAimAngle(s.aimAngle + aimDelta * 1.85 * dt);
        }

        const ev = stepBubbleShooter(s, dt * tempoScale);
        if (ev.bounced) soundEngine.play('click');
        if (ev.poppedCount > 0) {
          soundEngine.play(ev.poppedCount >= 4 || ev.droppedCount > 0 ? 'pickup' : 'merge');
        } else if (ev.snapped) {
          soundEngine.play('land');
        }
        if (ev.ceilingDropped) soundEngine.play('drop');

        if (s.nextColor !== lastNextColorRef.current) {
          lastNextColorRef.current = s.nextColor;
          setNextColor(s.nextColor);
        }

        if (s.ended && !reportedRef.current) {
          reportedRef.current = true;
          const finalScore = isMaster ? Math.round(s.score * 1.25) : s.score;
          setTimeout(() => {
            onSessionEndRef.current({
              score: finalScore,
              won: s.won,
              summaryLabel: `${isMaster ? 'Aurora Reef · ' : ''}${
                s.won
                  ? `Board Cleared in ${s.shotsTaken} Shots · ${s.droppedTotal} Dropped`
                  : `${s.poppedTotal} Bubbles Popped · ${s.droppedTotal} Dropped`
              }`,
              metrics: [
                { label: 'Score', value: finalScore.toLocaleString() },
                { label: 'Popped', value: String(s.poppedTotal) },
                { label: 'Dropped', value: String(s.droppedTotal) },
              ],
            });
          }, 420);
        }
      } else {
        stepBubbleShooter(s, dt);
      }

      if (scoreRef.current) scoreRef.current.textContent = s.score.toLocaleString();
      publishActiveProgress(s.score);
      if (comboRef.current) comboRef.current.textContent = s.combo > 1 ? `x${Math.min(4, s.combo)}` : 'x1';
      if (dropCountRef.current) dropCountRef.current.textContent = `${s.shotsUntilDrop}/${SHOTS_PER_CEILING_DROP}`;

      // Sync Grid + Falling + Projectile Orbs
      let orbCount = 0;
      for (let r = 0; r < s.grid.length; r++) {
        for (let c = 0; c < s.grid[r].length; c++) {
          const color = s.grid[r][c];
          if (!color) continue;
          const pos = getCellCenter(r, c, s.topParity);
          orbCount = pushOrb(orbCount, toWorldX(pos.x), toWorldY(pos.y), color, elapsed * 0.8 + r * 0.4 + c * 0.25);
        }
      }
      for (let i = 0; i < s.falling.length; i++) {
        const fb = s.falling[i];
        if (!fb.active) continue;
        orbCount = pushOrb(orbCount, toWorldX(fb.x), toWorldY(fb.y), fb.color, elapsed * 3 + i);
      }
      if (s.projectile.active) {
        orbCount = pushOrb(orbCount, toWorldX(s.projectile.x), toWorldY(s.projectile.y), s.projectile.color, elapsed * 6);
      }
      orbShellMesh.count = orbCount;
      orbShellMesh.instanceMatrix.needsUpdate = true;
      if (orbShellMesh.instanceColor) orbShellMesh.instanceColor.needsUpdate = true;
      orbCoreMesh.count = orbCount;
      orbCoreMesh.instanceMatrix.needsUpdate = true;
      if (orbCoreMesh.instanceColor) orbCoreMesh.instanceColor.needsUpdate = true;

      // Aim Trajectory Dots
      let dotCount = 0;
      if (!s.ended && !s.projectile.active) {
        const ray = computeAimRay(s);
        const rimCol = BUBBLE_HEX[s.activeColor].rim;
        _color.set(rimCol);
        for (let seg = 0; seg < ray.length - 1 && dotCount < MAX_AIM_DOTS - 1; seg++) {
          const p0 = ray[seg];
          const p1 = ray[seg + 1];
          const dist = Math.hypot(p1.x - p0.x, p1.y - p0.y);
          const steps = Math.max(1, Math.floor(dist / 26));
          for (let k = 0; k < steps && dotCount < MAX_AIM_DOTS - 1; k++) {
            const frac = (k + ((elapsed * 1.8) % 1)) / steps;
            if (frac > 1) continue;
            const bx = p0.x + (p1.x - p0.x) * frac;
            const by = p0.y + (p1.y - p0.y) * frac;
            _dummy.position.set(toWorldX(bx), toWorldY(by), 0.1);
            _dummy.rotation.set(0, 0, 0);
            _dummy.scale.setScalar(0.85);
            _dummy.updateMatrix();
            aimDotMesh.setMatrixAt(dotCount, _dummy.matrix);
            aimDotMesh.setColorAt(dotCount, _color);
            dotCount++;
          }
        }
        if (ray.length >= 2 && dotCount < MAX_AIM_DOTS) {
          const tip = ray[ray.length - 1];
          _dummy.position.set(toWorldX(tip.x), toWorldY(tip.y), 0.15);
          _dummy.scale.setScalar(1.6);
          _dummy.updateMatrix();
          aimDotMesh.setMatrixAt(dotCount, _dummy.matrix);
          aimDotMesh.setColorAt(dotCount, _color);
          dotCount++;
        }
      }
      aimDotMesh.count = dotCount;
      aimDotMesh.instanceMatrix.needsUpdate = true;
      if (aimDotMesh.instanceColor) aimDotMesh.instanceColor.needsUpdate = true;

      // Turret & Next Orb Colors/Rotation
      turretBarrelPivot.rotation.z = -(s.aimAngle + Math.PI * 0.5);
      activeChamberOrb.group.visible = !s.projectile.active && !s.ended;
      activeChamberOrb.shellMat.color.set(BUBBLE_HEX[s.activeColor].fill);
      activeChamberOrb.coreMat.color.set(BUBBLE_HEX[s.activeColor].rim);
      activeChamberOrb.group.rotation.y = elapsed * 1.4;

      nextOrb.shellMat.color.set(BUBBLE_HEX[s.nextColor].fill);
      nextOrb.coreMat.color.set(BUBBLE_HEX[s.nextColor].rim);
      nextOrb.group.rotation.y = -elapsed * 1.4;

      // Burst Particles
      let pCount = 0;
      for (let i = 0; i < s.particles.length && pCount < MAX_SPARKS; i++) {
        const pt = s.particles[i];
        if (!pt.active) continue;
        const life = Math.max(0, pt.life / pt.maxLife);
        _dummy.position.set(toWorldX(pt.x), toWorldY(pt.y), 0.5);
        _dummy.rotation.set(elapsed * 4 + i, elapsed * 3, 0);
        _dummy.scale.setScalar(Math.max(0.08, pt.size * 0.08 * life));
        _dummy.updateMatrix();
        sparkMesh.setMatrixAt(pCount, _dummy.matrix);
        _color.set(pt.color);
        sparkMesh.setColorAt(pCount, _color);
        pCount++;
      }
      sparkMesh.count = pCount;
      sparkMesh.instanceMatrix.needsUpdate = true;
      if (sparkMesh.instanceColor) sparkMesh.instanceColor.needsUpdate = true;

      // Trauma shake
      const shake = s.trauma > 0 ? s.trauma * s.trauma * 0.35 : 0;
      camera.position.set((Math.random() - 0.5) * shake, -1.6 + (Math.random() - 0.5) * shake, 29.8);
      camera.lookAt(0, 0.2, 0);

      updateShaderTime(skyDome.material, elapsed);
      studio.render(camera);
    });

    return () => {
      unsubTempo();
      stopLoop();
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointercancel', onPointerCancel);
      renderer.domElement.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearInputs);
      document.removeEventListener('visibilitychange', clearInputs);
      studio.dispose();
    };
  }, [packId]);

  return (
    <div className="w-full h-full bg-[#090D14] flex flex-col items-center justify-center pt-16 pb-3 px-3 sm:p-5 overflow-hidden touch-none select-none">
      {/* Top Perimeter Telemetry Dock */}
      <div className="w-full max-w-[480px] mb-2.5 sm:mb-3 flex items-center justify-between gap-3 bg-[#141923] border border-white/15 rounded-xl px-3.5 py-2 sm:px-4 sm:py-2.5 shrink-0">
        <div className="flex items-center gap-4 sm:gap-5">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-400">Score</div>
            <div className="flex items-baseline gap-1.5">
              <span ref={scoreRef} data-testid="prism-score" className="font-mono text-lg sm:text-xl font-bold text-amber-400 tabular-nums leading-tight">
                0
              </span>
              <span ref={comboRef} className="font-mono text-xs font-semibold text-slate-300 tabular-nums">
                x1
              </span>
            </div>
          </div>

          <div className="h-6 w-px bg-white/10" />

          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-400">Ceiling Drop</div>
            <span ref={dropCountRef} className="font-mono text-sm sm:text-base font-semibold text-slate-200 tabular-nums leading-tight">
              6/6
            </span>
          </div>
        </div>

        <button
          type="button"
          aria-label="Swap Active and Next Orb [Space]"
          onClick={handleSwapClick}
          className="px-3 py-1.5 min-h-[36px] bg-[#1E2532] hover:bg-[#283142] active:scale-[0.98] border border-white/15 rounded-lg text-xs font-semibold text-white inline-flex items-center gap-2 cursor-pointer touch-manipulation"
        >
          <span
            className="w-3.5 h-3.5 rounded-full border border-white/40 inline-block"
            style={{ backgroundColor: BUBBLE_HEX[nextColor].fill }}
            aria-hidden="true"
          />
          <RefreshCw className="w-3.5 h-3.5 text-slate-300" aria-hidden="true" />
          <span>Swap</span>
        </button>
      </div>

      <div className="mb-2 shrink-0">
        <StagePackBar
          defaultLabel="Observatory"
          masterLabel="Aurora Reef"
          activePack={packId}
          unlocked={masterUnlocked}
          unlockPts={400}
          masterAccentClass="bg-teal-400 text-[#0A0D13]"
          onSelect={setPackId}
        />
      </div>

      {/* 3D Observatory Stage */}
      <div className="flex-1 w-full max-w-[480px] min-h-0 flex items-center justify-center">
        <div
          ref={mountRef}
          className="w-full h-full rounded-xl overflow-hidden cursor-crosshair touch-none"
          style={{ maxWidth: '100%', maxHeight: '100%', aspectRatio: `${BOARD_WIDTH} / ${BOARD_HEIGHT}` }}
        />
      </div>
    </div>
  );
}
