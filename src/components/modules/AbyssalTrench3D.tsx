import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Anchor, Compass, Lock, Radio, Zap } from 'lucide-react';
import {
  ABYSS_MIDNIGHT_UNLOCK_PTS,
  AbyssalTrenchState,
  calculateAbyssalScore,
  createAbyssalTrenchState,
  RUN_TARGET_DISTANCE,
  stepAbyssalTrench,
  TRENCH_HALF_W,
  TrenchPackId,
} from '../../engines/abyssal-trench/engine';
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
import { createParticlePool } from '../../utils/threeMaterials';
import { createBeveledBox } from '../../utils/threePrimitives';
import { createStudioScene } from '../../utils/threeSetup';
import { RunOutcome, ShellPhase } from '../ModuleShell';

interface AbyssalTrench3DProps {
  phase: ShellPhase;
  runId: number;
  touchControls: boolean;
  onSessionEnd: (outcome: RunOutcome) => void;
}

const SEGMENT_COUNT = 10;
const SEGMENT_LENGTH = 26;

export function AbyssalTrench3D({
  phase,
  runId,
  touchControls,
  onSessionEnd,
}: AbyssalTrench3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef<ShellPhase>(phase);
  phaseRef.current = phase;
  const onSessionEndRef = useRef(onSessionEnd);
  onSessionEndRef.current = onSessionEnd;

  const [pack, setPack] = useState<TrenchPackId>('biolum-reef');
  const [studioXp, setStudioXp] = useState(() => loadProgression().xp);
  const midnightUnlocked = studioXp >= ABYSS_MIDNIGHT_UNLOCK_PTS;
  const packRef = useRef<TrenchPackId>(pack);
  packRef.current = pack;

  const keysRef = useRef<Set<string>>(new Set());
  const sonarTriggerRef = useRef(false);
  const boostTouchRef = useRef(false);
  const steerTouchRef = useRef({ x: 0, y: 0 });
  const reportedRef = useRef(false);
  const stateRef = useRef<AbyssalTrenchState>(createAbyssalTrenchState('biolum-reef'));

  const [hud, setHud] = useState({
    score: 0,
    depth: 980,
    pressure: 26,
    hull: 100,
    boostFuel: 100,
    distance: 0,
    combo: 0,
    sonarReady: true,
    sonarCooldown: 0,
    cores: 0,
    crates: 0,
    hitFlash: 0,
  });

  useEffect(() => {
    return subscribeProgression((p) => setStudioXp(p.xp));
  }, []);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    reportedRef.current = false;
    resetActiveProgress();
    const activePack: TrenchPackId =
      packRef.current === 'abyss-midnight' && loadProgression().xp >= ABYSS_MIDNIGHT_UNLOCK_PTS
        ? 'abyss-midnight'
        : 'biolum-reef';
    const isMidnight = activePack === 'abyss-midnight';
    const st = createAbyssalTrenchState(activePack, Date.now() & 0xffff);
    stateRef.current = st;

    const studio = createStudioScene(mount, {
      backgroundColor: isMidnight ? 0x030814 : 0x06192e,
      fogColor: isMidnight ? 0x030814 : 0x06192e,
      fogExp2: isMidnight ? 0.0145 : 0.0105,
      exposure: isMidnight ? 1.18 : 1.12,
    });
    const { scene, renderer } = studio;
    const camera = new THREE.PerspectiveCamera(
      58,
      Math.max(1, mount.clientWidth) / Math.max(1, mount.clientHeight),
      0.25,
      220
    );
    renderer.domElement.setAttribute('data-testid', 'abyssal-trench-canvas');

    // Ambient underwater hemisphere & directional backlight
    const hemi = new THREE.HemisphereLight(
      isMidnight ? 0x3b82f6 : 0x22d3ee,
      isMidnight ? 0x050a14 : 0x0b1f33,
      isMidnight ? 0.65 : 1.05
    );
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(isMidnight ? 0x60a5fa : 0x7dd3fc, isMidnight ? 0.75 : 1.15);
    keyLight.position.set(12, 24, 14);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xa78bfa, isMidnight ? 0.55 : 0.42);
    rimLight.position.set(-14, 6, -24);
    scene.add(rimLight);

    // Subtle deep-sea seabed gradient glow dome overhead
    const sunShaftGeo = new THREE.PlaneGeometry(52, 22);
    const sunShaftMat = new THREE.MeshBasicMaterial({
      color: isMidnight ? 0x1d4ed8 : 0x0ea5e9,
      transparent: true,
      opacity: isMidnight ? 0.05 : 0.09,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const shafts: THREE.Mesh[] = [];
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(sunShaftGeo, sunShaftMat);
      m.position.set((i % 2 === 0 ? -1 : 1) * 5, 19, -24 - i * 40);
      m.rotation.set(0.2, 0.25 * (i % 2 === 0 ? 1 : -1), 0.14);
      scene.add(m);
      shafts.push(m);
    }

    // Shared Materials (flat-shaded basalt cliffs + luminous reef flora)
    const rockMat = new THREE.MeshStandardMaterial({
      color: isMidnight ? 0x0b1628 : 0x12263d,
      roughness: 0.92,
      metalness: 0.12,
      flatShading: true,
    });
    const seabedMat = new THREE.MeshStandardMaterial({
      color: isMidnight ? 0x07101f : 0x0d1f33,
      roughness: 0.96,
      metalness: 0.06,
      flatShading: true,
    });
    const riftGlowMat = new THREE.MeshBasicMaterial({
      color: isMidnight ? 0x3b82f6 : 0x06b6d4,
      transparent: true,
      opacity: isMidnight ? 0.24 : 0.34,
    });
    const ventMat = new THREE.MeshStandardMaterial({
      color: 0x192231,
      roughness: 0.85,
      metalness: 0.2,
      flatShading: true,
    });
    const magmaGlowMat = new THREE.MeshBasicMaterial({ color: 0xfb923c });
    const ventPlumeMat = new THREE.MeshBasicMaterial({
      color: 0xf97316,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });
    const coralPalette = [
      new THREE.MeshStandardMaterial({
        color: 0x22d3ee,
        emissive: 0x06b6d4,
        emissiveIntensity: isMidnight ? 1.4 : 1.05,
        roughness: 0.35,
        side: THREE.DoubleSide,
      }),
      new THREE.MeshStandardMaterial({
        color: 0xc084fc,
        emissive: 0x7e22ce,
        emissiveIntensity: isMidnight ? 1.35 : 0.98,
        roughness: 0.35,
        side: THREE.DoubleSide,
      }),
      new THREE.MeshStandardMaterial({
        color: 0x34d399,
        emissive: 0x10b981,
        emissiveIntensity: isMidnight ? 1.2 : 0.92,
        roughness: 0.38,
        side: THREE.DoubleSide,
      }),
    ];

    // Recycled Canyon Trench Segments (craggy basalt cliffs + seabed rifts + lush reefs + vents)
    const rockWallGeo = new THREE.DodecahedronGeometry(6.6, 0);
    const floorGeo = new THREE.PlaneGeometry(TRENCH_HALF_W * 3.0, SEGMENT_LENGTH + 1, 8, 4);
    const riftGeo = new THREE.PlaneGeometry(0.42, SEGMENT_LENGTH + 0.5);
    const coralGeo = new THREE.ConeGeometry(0.46, 2.5, 6);
    const fanGeo = new THREE.CircleGeometry(1.1, 7, 0, Math.PI);
    const bulbGeo = new THREE.SphereGeometry(0.32, 8, 8);
    const ventGeo = new THREE.CylinderGeometry(0.68, 1.48, 3.6, 7);
    const ventMouthGeo = new THREE.CircleGeometry(0.58, 12);
    const plumeGeo = new THREE.ConeGeometry(1.15, 5.2, 8, 1, true);

    const segments: THREE.Group[] = [];
    for (let s = 0; s < SEGMENT_COUNT; s++) {
      const seg = new THREE.Group();
      seg.position.z = -s * SEGMENT_LENGTH;

      // Seabed floor slab + glowing longitudinal abyssal rift strips
      const floor = new THREE.Mesh(floorGeo, seabedMat);
      floor.rotation.x = -Math.PI * 0.5;
      floor.position.y = 0.2;
      seg.add(floor);

      for (const rx of [-5.2, 0, 5.2]) {
        const rift = new THREE.Mesh(riftGeo, riftGlowMat);
        rift.rotation.x = -Math.PI * 0.5;
        rift.position.set(rx + Math.sin(s * 1.4 + rx) * 0.9, 0.24, -SEGMENT_LENGTH * 0.5);
        rift.scale.x = rx === 0 ? 1.35 : 0.72;
        seg.add(rift);
      }

      // Left & right craggy basalt canyon walls (wider opening for heroic visibility)
      for (const side of [-1, 1]) {
        for (let k = 0; k < 3; k++) {
          const wall = new THREE.Mesh(rockWallGeo, rockMat);
          const jitter = Math.sin(s * 2.3 + k * 4.1 + side) * 1.8;
          wall.position.set(
            side * (TRENCH_HALF_W + 6.2 + (k % 2) * 1.9),
            3.2 + k * 4.5,
            -k * 8.4 + jitter * 0.5
          );
          wall.scale.set(1.05, 1.4 + (k % 2) * 0.3, 1.5);
          wall.rotation.set(s * 0.35 + k * 0.6, k * 1.25, side * 0.2);
          seg.add(wall);
        }

        // Bioluminescent coral reef spires & glowing fans anchored to trench walls and floor
        for (let c = 0; c < 5; c++) {
          const mat = coralPalette[(s + c + (side > 0 ? 1 : 0)) % coralPalette.length];
          const coral = new THREE.Mesh(coralGeo, mat);
          const onFloor = c % 2 === 0;
          const sc = 0.82 + ((s + c) % 3) * 0.32;
          const cy = onFloor ? 1.15 * sc : 2.1 + ((c * 1.4 + s) % 3.8);
          const cz = -2.2 - c * 4.9;
          const shelfX = onFloor ? TRENCH_HALF_W - 0.9 - (c === 2 ? 0.6 : 0) : TRENCH_HALF_W + 1.55;
          coral.position.set(side * shelfX, cy, cz);
          coral.rotation.set((c - 2) * 0.14, c * 0.9, onFloor ? side * 0.18 : side * 0.68);
          coral.scale.set(sc, sc * 1.25, sc);
          seg.add(coral);

          const bulb = new THREE.Mesh(bulbGeo, mat);
          bulb.position.set(
            coral.position.x - side * (onFloor ? 0.15 : 0.48),
            coral.position.y + 0.95 * sc,
            coral.position.z
          );
          seg.add(bulb);

          if (onFloor) {
            const fan = new THREE.Mesh(fanGeo, mat);
            fan.position.set(side * (TRENCH_HALF_W - 2.2), 0.28, cz - 1.1);
            fan.rotation.y = side * Math.PI * 0.35 + c * 0.4;
            fan.scale.setScalar(0.85 + (s % 2) * 0.2);
            seg.add(fan);
          }
        }
      }

      // Hydrothermal vent chimneys with warm amber magma glow + rising heat plume
      const vx = ((s % 2 === 0 ? -1 : 1) * (4.6 + (s % 3) * 1.4));
      const vent = new THREE.Mesh(ventGeo, ventMat);
      vent.position.set(vx, 1.7, -11.5 - (s % 2) * 6);
      const mouth = new THREE.Mesh(ventMouthGeo, magmaGlowMat);
      mouth.rotation.x = -Math.PI * 0.5;
      mouth.position.set(vx, 3.52, vent.position.z);
      const plume = new THREE.Mesh(plumeGeo, ventPlumeMat);
      plume.rotation.x = Math.PI;
      plume.position.set(vx, 6.2, vent.position.z);
      seg.add(vent, mouth, plume);

      scene.add(seg);
      segments.push(seg);
    }

    // Subtle upward bioluminescent seabed bounce light
    const seabedBounce = new THREE.DirectionalLight(isMidnight ? 0x3b82f6 : 0x06b6d4, isMidnight ? 0.55 : 0.72);
    seabedBounce.position.set(0, -16, -6);
    scene.add(seabedBounce);

    // Floating Marine Snow Particles
    const snowCount = 190;
    const snowPos = new Float32Array(snowCount * 3);
    for (let i = 0; i < snowCount; i++) {
      snowPos[i * 3] = (Math.random() * 2 - 1) * (TRENCH_HALF_W + 2);
      snowPos[i * 3 + 1] = 1 + Math.random() * 14;
      snowPos[i * 3 + 2] = -Math.random() * 130;
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
    const snowMat = new THREE.PointsMaterial({
      color: isMidnight ? 0x67e8f9 : 0xbae6fd,
      size: 0.16,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
    });
    const snowPoints = new THREE.Points(snowGeo, snowMat);
    scene.add(snowPoints);

    // Hero Research Submarine Rig
    const subGroup = new THREE.Group();
    const initialProg = loadProgression();
    const hullMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      roughness: 0.3,
      metalness: 0.62,
    });
    const darkMetalMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.38,
      metalness: 0.78,
    });
    const domeMat = new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      emissive: 0x0369a1,
      emissiveIntensity: 0.45,
      roughness: 0.08,
      metalness: 0.18,
      clearcoat: 1.0,
    });
    const finGlowMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
    const propRingMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.78,
    });

    const applySubExtras = (prog: ReturnType<typeof loadProgression>) => {
      const gilded = isExtraEquipped(prog, 'sub-bathysphere-gold');
      const aurora = isExtraEquipped(prog, 'trail-aurora');
      const solar = isExtraEquipped(prog, 'trail-solar');
      const finish = getCabinetFinish(prog.selectedThemeId);

      if (gilded) {
        hullMat.color.setHex(0xeab308);
        hullMat.metalness = 0.9;
        hullMat.roughness = 0.18;
        darkMetalMat.color.setHex(0x3b2f16);
        domeMat.color.setHex(0x7dd3fc);
        domeMat.emissive.setHex(0x0284c7);
        finGlowMat.color.setHex(0x34d399);
      } else {
        hullMat.color.setHex(0xd97706);
        hullMat.metalness = 0.6;
        hullMat.roughness = 0.3;
        darkMetalMat.color.setHex(finish.trimTintHex === 0xffffff ? 0x1e293b : finish.trimTintHex);
        domeMat.color.setHex(0x38bdf8);
        domeMat.emissive.setHex(0x0369a1);
        finGlowMat.color.setHex(aurora ? 0x22d3ee : solar ? 0xfb923c : 0x22d3ee);
      }
      propRingMat.color.setHex(aurora ? 0x22d3ee : solar ? 0xfb923c : gilded ? 0xfacc15 : 0x38bdf8);
    };
    applySubExtras(initialProg);

    // Pressure Hull
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.92, 2.35, 10, 20), hullMat);
    body.rotation.x = Math.PI * 0.5;
    subGroup.add(body);

    // Conning tower
    const tower = new THREE.Mesh(createBeveledBox(0.74, 0.72, 1.15, 0.14, 2), darkMetalMat);
    tower.position.set(0, 0.95, 0.15);
    subGroup.add(tower);

    const towerBand = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.1, 0.95), finGlowMat);
    towerBand.position.set(0, 1.12, 0.15);
    subGroup.add(towerBand);

    // Forward Sapphire Observation Dome
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.74, 18, 14), domeMat);
    dome.position.set(0, 0.02, -1.78);
    subGroup.add(dome);

    const brassCollar = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.09, 8, 24), darkMetalMat);
    brassCollar.position.set(0, 0.02, -1.52);
    subGroup.add(brassCollar);

    // Hydroplane side fins & aft rudder
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(createBeveledBox(1.45, 0.12, 0.72, 0.03, 1), darkMetalMat);
      wing.position.set(side * 1.15, -0.05, 0.1);
      subGroup.add(wing);

      const wingTip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 0.58), finGlowMat);
      wingTip.position.set(side * 1.85, -0.05, 0.1);
      subGroup.add(wingTip);

      // Floodlight housing + soft volumetric beam cone
      const lamp = new THREE.Mesh(
        new THREE.CylinderGeometry(0.15, 0.18, 0.28, 10),
        new THREE.MeshBasicMaterial({ color: 0xfef08a })
      );
      lamp.rotation.x = Math.PI * 0.5;
      lamp.position.set(side * 0.85, -0.22, -1.35);
      subGroup.add(lamp);

      const beam = new THREE.Mesh(
        new THREE.ConeGeometry(2.6, 17, 14, 1, true),
        new THREE.MeshBasicMaterial({
          color: 0xfde68a,
          transparent: true,
          opacity: isMidnight ? 0.11 : 0.07,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
        })
      );
      beam.rotation.x = -Math.PI * 0.5;
      beam.position.set(side * 0.85, -0.22, -9.8);
      subGroup.add(beam);
    }

    // Aft propeller + glowing thruster ring
    const propGroup = new THREE.Group();
    propGroup.position.set(0, 0, 2.05);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.12, 0.35, 10), darkMetalMat);
    hub.rotation.x = Math.PI * 0.5;
    propGroup.add(hub);
    for (let b = 0; b < 4; b++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.95, 0.05), darkMetalMat);
      blade.rotation.z = (b * Math.PI) / 2;
      propGroup.add(blade);
    }
    subGroup.add(propGroup);

    const thrusterRing = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.07, 8, 20), propRingMat);
    thrusterRing.position.set(0, 0, 1.98);
    subGroup.add(thrusterRing);

    // Local warm submarine point light
    const subLight = new THREE.PointLight(0xfde68a, isMidnight ? 26 : 16, 28, 1.5);
    subLight.position.set(0, 0.4, -3.5);
    subGroup.add(subLight);

    scene.add(subGroup);

    // Expanding Dual-Ring Sonar Ping Wave
    const sonarMat = new THREE.MeshBasicMaterial({
      color: isExtraEquipped(initialProg, 'sub-bathysphere-gold') ? 0xfacc15 : 0x22d3ee,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const sonarRing = new THREE.Mesh(new THREE.TorusGeometry(1, 0.028, 10, 64), sonarMat);
    sonarRing.visible = false;
    scene.add(sonarRing);

    const sonarEchoRing = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.018, 8, 56), sonarMat);
    sonarEchoRing.visible = false;
    scene.add(sonarEchoRing);

    // Dynamic Entity Mesh Maps
    const itemMeshes = new Map<number, THREE.Group>();
    const obstacleMeshes = new Map<number, THREE.Group>();
    const coreGeo = new THREE.OctahedronGeometry(0.75, 0);
    const coreRingGeo = new THREE.TorusGeometry(1.05, 0.06, 8, 24);
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0xfb923c,
      emissive: 0xea580c,
      emissiveIntensity: 1.25,
      roughness: 0.2,
    });
    const crateGeo = createBeveledBox(1.35, 1.05, 1.35, 0.1, 2);
    const crateMat = new THREE.MeshStandardMaterial({
      color: 0xd97706,
      emissive: 0x78350f,
      emissiveIntensity: 0.32,
      roughness: 0.42,
      metalness: 0.52,
    });
    const crateStrapMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xb45309,
      emissiveIntensity: 0.45,
      roughness: 0.25,
      metalness: 0.85,
    });
    const pillarGeo = new THREE.CylinderGeometry(1.5, 2.3, 18, 9);
    const anglerBodyGeo = new THREE.SphereGeometry(1.05, 12, 10);
    const anglerBodyMat = new THREE.MeshStandardMaterial({
      color: 0x1e1b4b,
      roughness: 0.35,
      metalness: 0.65,
    });
    const anglerLureMat = new THREE.MeshBasicMaterial({ color: 0xf43f5e });

    const particles = createParticlePool(scene, 110);

    let tempoScale = getActiveModifierTempoScale();
    const unsubProg = subscribeProgression((prog) => {
      tempoScale = getActiveModifierTempoScale(prog);
      applySubExtras(prog);
      sonarMat.color.setHex(isExtraEquipped(prog, 'sub-bathysphere-gold') ? 0xfacc15 : 0x22d3ee);
    });

    studio.resize(mount.clientWidth, mount.clientHeight, camera);
    const ro = new ResizeObserver(() => studio.resize(mount.clientWidth, mount.clientHeight, camera));
    ro.observe(mount);

    const onKeyDown = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' ', 'shift'].includes(k)) {
        if (k === ' ' || k.startsWith('arrow')) e.preventDefault();
        keysRef.current.add(k);
        if (k === ' ' && phaseRef.current === 'active') {
          sonarTriggerRef.current = true;
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => keysRef.current.delete(e.key.toLowerCase());
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    let hudAccum = 0;
    let camInitialized = false;

    const stopLoop = studio.startLoop((dt, elapsed) => {
      const s = stateRef.current;

      if (phaseRef.current === 'active' && !s.ended) {
        const keys = keysRef.current;
        const gp = getGamepadInput();
        const kbX = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
        const kbY = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0);
        const moveX = kbX !== 0 ? kbX : Math.abs(gp.lx) > 0.14 ? gp.lx : steerTouchRef.current.x;
        const moveY = kbY !== 0 ? kbY : Math.abs(gp.ly) > 0.14 ? -gp.ly : steerTouchRef.current.y;
        const boost = keys.has('shift') || boostTouchRef.current || gp.zr || gp.b;
        const triggerSonar = sonarTriggerRef.current || gp.a;
        sonarTriggerRef.current = false;

        stepAbyssalTrench(s, dt, { moveX, moveY, boost, triggerSonar, tempoScale });

        for (const ev of s.events) {
          if (ev.type === 'sonar') {
            if (isExtraEquipped(loadProgression(), 'sub-bathysphere-gold')) {
              soundEngine.playExtraCue('sub-bathysphere-gold');
            } else {
              soundEngine.play('telegraph');
            }
            triggerGamepadRumble('light');
          } else if (ev.type === 'collect') {
            soundEngine.play(ev.kind === 'salvage-crate' ? 'pickup' : 'collect');
            triggerGamepadRumble('boost');
            for (let i = 0; i < 14; i++) {
              particles.spawn(
                ev.x,
                ev.y,
                ev.z,
                (Math.random() - 0.5) * 6,
                (Math.random() - 0.5) * 5,
                (Math.random() - 0.5) * 6,
                ev.kind === 'salvage-crate' ? 0xfacc15 : 0xfb923c,
                0.7,
                0.24
              );
            }
          } else if (ev.type === 'damage') {
            soundEngine.play('hurt');
            triggerGamepadRumble('damage');
          } else if (ev.type === 'finish' && !reportedRef.current) {
            reportedRef.current = true;
            const finalScore = calculateAbyssalScore(s);
            soundEngine.play(ev.won ? 'win' : 'end');
            setTimeout(() => {
              onSessionEndRef.current({
                score: finalScore,
                won: ev.won,
                summaryLabel: `${s.pack === 'abyss-midnight' ? 'Abyss Midnight' : 'Biolum Reef'} · ${s.depthMeters}m peak`,
                metrics: [
                  { label: 'Score', value: finalScore.toLocaleString() },
                  { label: 'Cores', value: String(s.coresCollected) },
                  { label: 'Crates', value: String(s.cratesCollected) },
                ],
              });
            }, 420);
          }
        }
      }

      // Update submarine rig & propeller
      subGroup.position.set(s.subX, s.subY, s.subZ);
      subGroup.rotation.set(s.pitch, 0, s.roll);
      propGroup.rotation.z += dt * (s.isBoosting ? 24 : 11);
      thrusterRing.scale.setScalar(s.isBoosting ? 1.2 + Math.sin(elapsed * 32) * 0.12 : 1.0);

      // Snap chase camera on frame 1 so the submarine is framed heroically immediately
      const targetCamX = s.subX * 0.52;
      const targetCamY = s.subY + 2.35;
      const targetCamZ = s.subZ + 10.6;
      if (!camInitialized) {
        camera.position.set(targetCamX, targetCamY, targetCamZ);
        camInitialized = true;
      } else {
        camera.position.x += (targetCamX - camera.position.x) * Math.min(1, dt * 6);
        camera.position.y += (targetCamY - camera.position.y) * Math.min(1, dt * 6);
        camera.position.z = targetCamZ;
      }
      camera.lookAt(s.subX * 0.42, s.subY - 0.15, s.subZ - 24);

      // Recycle trench canyon segments endlessly ahead of submarine
      for (const seg of segments) {
        if (seg.position.z > s.subZ + 28) {
          seg.position.z -= SEGMENT_COUNT * SEGMENT_LENGTH;
        }
      }
      for (const sh of shafts) {
        if (sh.position.z > s.subZ + 20) {
          sh.position.z -= 160;
        }
      }

      // Wrap marine snow volume around submarine
      const arr = snowGeo.attributes.position.array as Float32Array;
      for (let i = 0; i < snowCount; i++) {
        arr[i * 3 + 1] += dt * 0.42;
        if (arr[i * 3 + 1] > 15) arr[i * 3 + 1] = 1;
        if (arr[i * 3 + 2] > s.subZ + 14) arr[i * 3 + 2] = s.subZ - 115;
      }
      snowGeo.attributes.position.needsUpdate = true;

      // Update Dual Sonar Ping Rings (sleek rings pulsing forward ahead of the submarine)
      if (s.sonar.active) {
        sonarRing.visible = true;
        sonarEchoRing.visible = true;
        sonarRing.position.set(s.subX * 0.45, s.subY, s.sonar.originZ - 5.5 - s.sonar.radius * 0.95);
        const sc = 2.2 + s.sonar.radius * 0.22;
        sonarRing.scale.setScalar(sc);
        sonarEchoRing.position.set(s.subX * 0.45, s.subY, s.sonar.originZ - 3.5 - s.sonar.radius * 0.65);
        sonarEchoRing.scale.setScalar(sc * 0.78);
        sonarMat.opacity = Math.max(0, 0.62 * (1 - s.sonar.radius / s.sonar.maxRadius));
      } else {
        sonarRing.visible = false;
        sonarEchoRing.visible = false;
      }

      // Sync item meshes
      const liveItemIds = new Set<number>();
      for (const item of s.items) {
        liveItemIds.add(item.id);
        let grp = itemMeshes.get(item.id);
        if (!grp) {
          grp = new THREE.Group();
          if (item.kind === 'thermal-core') {
            grp.add(new THREE.Mesh(coreGeo, coreMat));
            const ring = new THREE.Mesh(coreRingGeo, propRingMat);
            ring.rotation.x = Math.PI * 0.35;
            grp.add(ring);
          } else {
            grp.add(new THREE.Mesh(crateGeo, crateMat));
            const band = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.22, 1.42), crateStrapMat);
            grp.add(band);
          }
          scene.add(grp);
          itemMeshes.set(item.id, grp);
        }
        grp.visible = item.revealed;
        grp.position.set(item.x, item.y + Math.sin(elapsed * 2.8 + item.id) * 0.32, item.z);
        grp.rotation.y = elapsed * (item.kind === 'thermal-core' ? 1.8 : 0.9) + item.id;
      }
      for (const [id, grp] of itemMeshes.entries()) {
        if (!liveItemIds.has(id)) {
          scene.remove(grp);
          itemMeshes.delete(id);
        }
      }

      // Sync obstacle meshes
      const liveObsIds = new Set<number>();
      for (const obs of s.obstacles) {
        liveObsIds.add(obs.id);
        let grp = obstacleMeshes.get(obs.id);
        if (!grp) {
          grp = new THREE.Group();
          if (obs.kind === 'arch-pillar') {
            const pil = new THREE.Mesh(pillarGeo, rockMat);
            grp.add(pil);
            const band = new THREE.Mesh(
              new THREE.TorusGeometry(obs.radius * 0.92, 0.08, 6, 16),
              coralPalette[obs.id % coralPalette.length]
            );
            band.rotation.x = Math.PI * 0.5;
            band.position.y = 0;
            grp.add(band);
          } else {
            const angler = new THREE.Mesh(anglerBodyGeo, anglerBodyMat);
            angler.scale.set(1.05, 0.88, 1.45);
            const lure = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 10), anglerLureMat);
            lure.position.set(0, 0.92, 1.35);
            const glowRing = new THREE.Mesh(
              new THREE.TorusGeometry(0.55, 0.06, 6, 18),
              anglerLureMat
            );
            glowRing.position.set(0, 0.92, 1.35);
            grp.add(angler, lure, glowRing);
          }
          scene.add(grp);
          obstacleMeshes.set(obs.id, grp);
        }
        grp.position.set(obs.x, obs.y, obs.z);
        if (obs.kind === 'angler-drone') {
          grp.rotation.y = Math.sin(elapsed * 2 + obs.phase) * 0.25;
        }
      }
      for (const [id, grp] of obstacleMeshes.entries()) {
        if (!liveObsIds.has(id)) {
          scene.remove(grp);
          obstacleMeshes.delete(id);
        }
      }

      particles.update(dt, 1.2);

      hudAccum += dt;
      if (hudAccum >= 0.09) {
        hudAccum = 0;
        const liveScore = calculateAbyssalScore(s);
        publishActiveProgress(liveScore);
        setHud({
          score: liveScore,
          depth: s.depthMeters,
          pressure: Math.round(s.pressure),
          hull: Math.round(s.hull),
          boostFuel: Math.round(s.boostFuel),
          distance: Math.min(RUN_TARGET_DISTANCE, Math.round(s.distance)),
          combo: s.combo,
          sonarReady: s.sonar.cooldown <= 0 && !s.sonar.active,
          sonarCooldown: Math.ceil(s.sonar.cooldown),
          cores: s.coresCollected,
          crates: s.cratesCollected,
          hitFlash: s.hitFlash,
        });
      }

      studio.render(camera);
    });

    return () => {
      unsubProg();
      stopLoop();
      ro.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      studio.dispose();
    };
  }, [runId, pack]);

  return (
    <div className="relative w-full h-full">
      <div ref={mountRef} className="w-full h-full" />

      {/* Pressure / Collision Subtle Rim Vignette */}
      {(hud.hitFlash > 0.05 || hud.pressure >= 78) && (
        <div
          className="pointer-events-none fixed inset-0 z-[5]"
          style={{
            boxShadow: `inset 0 0 90px rgba(244, 63, 94, ${Math.min(
              0.55,
              hud.hitFlash * 0.5 + (hud.pressure >= 78 ? (hud.pressure - 78) / 48 : 0)
            )})`,
          }}
        />
      )}

      {phase === 'active' && (
        <>
          {/* Top-Left Telemetry Cluster */}
          <div className="fixed top-3 left-3 sm:top-4 sm:left-4 z-10 flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2 pointer-events-none">
              <div className="bg-[#0B1220]/90 border border-cyan-400/25 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-cyan-300/80 flex items-center gap-1">
                  <Anchor className="w-3 h-3" aria-hidden="true" />
                  <span>Depth</span>
                </div>
                <div className="font-mono text-base font-bold text-white tabular-nums">
                  {hud.depth.toLocaleString()}m
                </div>
              </div>

              <div className="bg-[#0B1220]/90 border border-white/15 rounded-lg px-3 py-1.5 min-w-[96px]">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">
                  Pressure
                </div>
                <div
                  className={`font-mono text-base font-bold tabular-nums ${
                    hud.pressure >= 78
                      ? 'text-rose-400'
                      : hud.pressure >= 55
                      ? 'text-amber-300'
                      : 'text-emerald-300'
                  }`}
                >
                  {hud.pressure}%
                </div>
                <div className="h-1 bg-white/10 rounded-full overflow-hidden mt-0.5">
                  <div
                    className={`h-full transition-all ${
                      hud.pressure >= 78
                        ? 'bg-rose-500'
                        : hud.pressure >= 55
                        ? 'bg-amber-400'
                        : 'bg-emerald-400'
                    }`}
                    style={{ width: `${hud.pressure}%` }}
                  />
                </div>
              </div>

              <div className="bg-[#0B1220]/90 border border-white/15 rounded-lg px-3 py-1.5 min-w-[96px]">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Hull</div>
                <div className="font-mono text-base font-bold text-amber-300 tabular-nums">
                  {hud.hull}%
                </div>
                <div className="h-1 bg-white/10 rounded-full overflow-hidden mt-0.5">
                  <div
                    className="h-full bg-amber-400 transition-all"
                    style={{ width: `${hud.hull}%` }}
                  />
                </div>
              </div>

              <div className="bg-[#0B1220]/90 border border-white/15 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">
                  Score {hud.combo > 1 ? `· ${hud.combo}×` : ''}
                </div>
                <div className="font-mono text-base font-bold text-cyan-300 tabular-nums">
                  {hud.score.toLocaleString()}
                </div>
              </div>
            </div>

            {/* Stage Pack Switcher */}
            <div className="flex flex-wrap items-center gap-1.5 bg-[#0B1220]/90 border border-white/15 rounded-lg p-1 w-fit">
              <button
                type="button"
                onClick={() => setPack('biolum-reef')}
                className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                  pack === 'biolum-reef'
                    ? 'bg-cyan-400 text-[#04131c]'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Biolum Reef
              </button>
              <button
                type="button"
                disabled={!midnightUnlocked}
                title={
                  midnightUnlocked
                    ? 'Darker trench with angler drones (+25% score bonus)'
                    : `Unlocks at ${ABYSS_MIDNIGHT_UNLOCK_PTS} studio pts`
                }
                onClick={() => midnightUnlocked && setPack('abyss-midnight')}
                className={`px-2.5 py-1 rounded text-[11px] font-semibold inline-flex items-center gap-1 ${
                  pack === 'abyss-midnight'
                    ? 'bg-violet-400 text-[#120624] cursor-pointer'
                    : midnightUnlocked
                    ? 'text-slate-300 hover:text-white cursor-pointer'
                    : 'text-slate-500 cursor-not-allowed'
                }`}
              >
                {!midnightUnlocked && <Lock className="w-3 h-3" aria-hidden="true" />}
                <span>Abyss Midnight</span>
              </button>
            </div>
          </div>

          {/* Bottom Bar: Trench Progress + Sonar + Boost */}
          <div className="fixed bottom-3 left-1/2 -translate-x-1/2 z-10 flex flex-wrap items-center justify-center gap-2.5 bg-[#0B1220]/90 border border-white/15 rounded-xl px-4 py-2">
            <div className="flex items-center gap-2 text-xs text-slate-300 font-mono tabular-nums">
              <Compass className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
              <span>
                {hud.distance} / {RUN_TARGET_DISTANCE}m
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                sonarTriggerRef.current = true;
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                hud.sonarReady
                  ? 'bg-cyan-400 text-[#04131c] hover:bg-cyan-300'
                  : 'bg-white/10 text-slate-400'
              }`}
            >
              <Radio className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{hud.sonarReady ? 'Sonar [Space]' : `Sonar ${hud.sonarCooldown}s`}</span>
            </button>

            <button
              type="button"
              onPointerDown={() => {
                boostTouchRef.current = true;
              }}
              onPointerUp={() => {
                boostTouchRef.current = false;
              }}
              onPointerLeave={() => {
                boostTouchRef.current = false;
              }}
              className="px-3 py-1.5 rounded-lg bg-amber-400/90 hover:bg-amber-300 text-[#0A0D13] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Boost {hud.boostFuel}%</span>
            </button>
          </div>

          {touchControls && (
            <div className="fixed bottom-16 left-4 z-10 grid grid-cols-3 gap-1.5">
              <div />
              <button
                type="button"
                aria-label="Ascend"
                onPointerDown={() => (steerTouchRef.current.y = 1)}
                onPointerUp={() => (steerTouchRef.current.y = 0)}
                onPointerLeave={() => (steerTouchRef.current.y = 0)}
                className="w-11 h-11 rounded-lg bg-[#0B1220]/90 border border-white/20 text-white font-bold"
              >
                ▲
              </button>
              <div />
              <button
                type="button"
                aria-label="Steer Left"
                onPointerDown={() => (steerTouchRef.current.x = -1)}
                onPointerUp={() => (steerTouchRef.current.x = 0)}
                onPointerLeave={() => (steerTouchRef.current.x = 0)}
                className="w-11 h-11 rounded-lg bg-[#0B1220]/90 border border-white/20 text-white font-bold"
              >
                ◀
              </button>
              <button
                type="button"
                aria-label="Dive"
                onPointerDown={() => (steerTouchRef.current.y = -1)}
                onPointerUp={() => (steerTouchRef.current.y = 0)}
                onPointerLeave={() => (steerTouchRef.current.y = 0)}
                className="w-11 h-11 rounded-lg bg-[#0B1220]/90 border border-white/20 text-white font-bold"
              >
                ▼
              </button>
              <button
                type="button"
                aria-label="Steer Right"
                onPointerDown={() => (steerTouchRef.current.x = 1)}
                onPointerUp={() => (steerTouchRef.current.x = 0)}
                onPointerLeave={() => (steerTouchRef.current.x = 0)}
                className="w-11 h-11 rounded-lg bg-[#0B1220]/90 border border-white/20 text-white font-bold"
              >
                ▶
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
