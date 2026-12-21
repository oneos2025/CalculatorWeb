import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { soundEngine } from '../../utils/audio';
import { getCabinetFinish, loadProgression, subscribeProgression } from '../../utils/progression';
import {
  addThreePointLighting,
  createParticlePool,
  createRockPBRTextures,
  createSandstoneStrataTextures,
  createSkyGradientDome,
  createTurfPBRTextures,
  createWoodPBRTextures,
} from '../../utils/threeMaterials';
import {
  addAtmosphericSkyElements,
  createAnimatedWaterMaterial,
  createBeveledBox,
  createConiferTreeGroup,
  createMountainRing,
  createSculptedBoulderGeometry,
  updateShaderTime,
} from '../../utils/threePrimitives';
import { createStudioScene } from '../../utils/threeSetup';
import { RunOutcome, ShellPhase } from '../ModuleShell';
import { StagePackBar } from '../StagePackBar';

interface FairwayLinks3DProps {
  phase: ShellPhase;
  runId: number;
  onSessionEnd: (outcome: RunOutcome) => void;
}

interface HoleDef {
  par: number;
  start: [number, number];
  cup: [number, number];
  bounds: [number, number, number, number][]; // x, z, halfW, halfD
  walls: [number, number, number, number][]; // x, z, halfW, halfD
  bunkers?: [number, number, number][]; // x, z, radius
  mover?: { x: number; z: number; span: number; speed: number; hw: number; hd: number };
}

const HOLES: HoleDef[] = [
  {
    par: 2,
    start: [0, 7],
    cup: [0, -7],
    bounds: [[0, 0, 3.5, 9.2]],
    walls: [
      [-3.7, 0, 0.25, 9.4],
      [3.7, 0, 0.25, 9.4],
      [0, 9.4, 3.9, 0.25],
      [0, -9.4, 3.9, 0.25],
    ],
  },
  {
    par: 3,
    start: [-4.5, 7],
    cup: [4.5, -7],
    bounds: [
      [-4.5, 2, 2.8, 7],
      [0, -7, 7.2, 2.8],
    ],
    walls: [
      [-7.5, 2, 0.25, 7.2],
      [-1.5, 4.4, 0.25, 4.8],
      [-4.5, 9.2, 3.2, 0.25],
      [0, -10.0, 7.4, 0.25],
      [3.0, -4.0, 4.6, 0.25],
      [7.4, -7.0, 0.25, 3.2],
      [-7.4, -7.0, 0.25, 3.2],
    ],
    bunkers: [[0, -7, 1.3]],
  },
  {
    par: 3,
    start: [0, 8.5],
    cup: [0, -8.5],
    bounds: [[0, 0, 3.8, 10.8]],
    walls: [
      [-4.0, 0, 0.25, 11.0],
      [4.0, 0, 0.25, 11.0],
      [0, 11.0, 4.2, 0.25],
      [0, -11.0, 4.2, 0.25],
      [-1.6, 1.8, 0.9, 0.4],
      [1.6, -2.5, 0.9, 0.4],
    ],
    bunkers: [
      [-2.1, -5.5, 1.2],
      [2.1, 4.2, 1.2],
    ],
    mover: { x: 0, z: 0, span: 2.2, speed: 2.1, hw: 1.1, hd: 0.35 },
  },
  {
    par: 3,
    start: [-5, 7.5],
    cup: [5, -7.5],
    bounds: [
      [-5, 3.5, 2.7, 5.8],
      [0, 0, 7.5, 2.7],
      [5, -3.5, 2.7, 5.8],
    ],
    walls: [
      [-7.9, 3.5, 0.25, 6.0],
      [-5, 9.5, 3.1, 0.25],
      [-2.1, 5.8, 0.25, 3.6],
      [7.9, -3.5, 0.25, 6.0],
      [5, -9.5, 3.1, 0.25],
      [2.1, -5.8, 0.25, 3.6],
      [-4.8, -2.9, 2.8, 0.25],
      [4.8, 2.9, 2.8, 0.25],
    ],
    mover: { x: 0, z: 0, span: 1.8, speed: 2.4, hw: 0.4, hd: 1.0 },
  },
  {
    par: 3,
    start: [0, 9.5],
    cup: [0, -9.5],
    bounds: [[0, 0, 4.2, 11.8]],
    walls: [
      [-4.4, 0, 0.25, 12.0],
      [4.4, 0, 0.25, 12.0],
      [0, 12.0, 4.6, 0.25],
      [0, -12.0, 4.6, 0.25],
      [0, -1.5, 1.35, 1.35],
    ],
    bunkers: [
      [-2.4, -7.0, 1.25],
      [2.4, -7.0, 1.25],
    ],
    mover: { x: 0, z: 4.0, span: 2.6, speed: 2.6, hw: 1.2, hd: 0.35 },
  },
  {
    par: 3,
    start: [0, 8.8],
    cup: [0, -8.8],
    bounds: [[0, 0, 3.9, 10.8]],
    walls: [
      [-4.1, 0, 0.25, 11.0],
      [4.1, 0, 0.25, 11.0],
      [0, 11.0, 4.3, 0.25],
      [0, -11.0, 4.3, 0.25],
      [-2.0, 0, 1.1, 0.45],
      [2.0, 0, 1.1, 0.45],
    ],
    bunkers: [[0, -5.5, 1.35]],
    mover: { x: 0, z: -2.2, span: 2.4, speed: 2.9, hw: 1.1, hd: 0.35 },
  },
];

export function FairwayLinks3D({ phase, runId, onSessionEnd }: FairwayLinks3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const onSessionEndRef = useRef(onSessionEnd);
  onSessionEndRef.current = onSessionEnd;
  const [playerCount, setPlayerCount] = useState<1 | 2>(1);
  const playerCountRef = useRef<1 | 2>(playerCount);
  playerCountRef.current = playerCount;
  const [studioXp, setStudioXp] = useState(() => loadProgression().xp);
  const [packId, setPackId] = useState<'default' | 'master'>('default');
  const packRef = useRef<'default' | 'master'>('default');
  packRef.current = packId;
  const masterUnlocked = studioXp >= 400;

  const [hud, setHud] = useState({
    hole: 1,
    totalHoles: HOLES.length,
    par: HOLES[0].par,
    activePlayer: 1,
    strokes: 0,
    totalStrokes: 0,
    p2TotalStrokes: 0,
    power: 0,
    moving: false,
  });

  const swingActionRef = useRef<{ adjustAngle: (da: number) => void; shootPower: (p: number) => void }>({
    adjustAngle: () => {},
    shootPower: () => {},
  });

  useEffect(() => {
    return subscribeProgression((p) => setStudioXp(p.xp));
  }, []);

  useEffect(() => {
    const mountEl = mountRef.current;
    if (!mountEl) return;

    const isMaster = packRef.current === 'master' && loadProgression().xp >= 400;

    const studio = createStudioScene(mountEl, {
      backgroundColor: isMaster ? 0x1a0f1c : 0x0f253d,
      fogColor: isMaster ? 0xc26e52 : 0x7cb0d4,
      fogExp2: isMaster ? 0.0056 : 0.0052,
      exposure: isMaster ? 1.18 : 1.12,
      envTheme: isMaster ? 'sunset' : 'coastal',
      bloom: {
        strength: isMaster ? 0.42 : 0.28,
        radius: 0.44,
        threshold: isMaster ? 0.82 : 0.9,
      },
    });
    const { scene, isSoftwareGl, maxAnisotropy } = studio;

    const skyDome = createSkyGradientDome(
      isMaster ? '#1f1636' : '#14355e',
      isMaster ? '#b54c54' : '#65a2cf',
      isMaster ? '#fcd39d' : '#fbd09d',
      {
        cloudDensity: isMaster ? 0.52 : 0.62,
        starDensity: isMaster ? 0.35 : 0,
      }
    );
    scene.add(skyDome);
    addAtmosphericSkyElements(scene, {
      sunPos: isMaster ? [55, 22, -145] : [70, 58, -145],
      sunColor: isMaster ? 'rgba(255, 198, 132, 0.96)' : 'rgba(255, 240, 198, 0.94)',
      cloudCount: 9,
      cloudRadius: 165,
      cloudY: 48,
    });

    addThreePointLighting(scene, {
      keyColor: isMaster ? 0xffb878 : 0xffe4b8,
      keyIntensity: isMaster ? 2.55 : 2.45,
      keyPos: isMaster ? [32, 22, 18] : [22, 36, 18],
      hemiSky: isMaster ? 0xfda4af : 0xbae6fd,
      hemiGround: isMaster ? 0x3b1f16 : 0x14532d,
      hemiIntensity: isMaster ? 0.72 : 0.78,
      rimColor: isMaster ? 0x38bdf8 : 0xfbbf24,
      rimIntensity: isMaster ? 0.95 : 0.72,
      shadowBounds: 30,
      castShadow: !isSoftwareGl,
    });

    const initialFinish = getCabinetFinish(loadProgression().selectedThemeId);
    const turfPbr = createTurfPBRTextures(maxAnisotropy, 4, 8);
    let woodPbr = createWoodPBRTextures(initialFinish.woodBaseHex, initialFinish.woodStreakHex, maxAnisotropy, 2, 2);
    const {
      map: sandMap,
      bumpMap: sandBump,
      normalMap: sandNormal,
      roughnessMap: sandRough,
    } = createSandstoneStrataTextures(maxAnisotropy, 3, 3);
    const cliffRockPbr = createRockPBRTextures([96, 102, 112], [54, 86, 56], maxAnisotropy, 3, 3);

    // Distant Coastal Archipelago Mountain Ring
    scene.add(
      createMountainRing({
        innerRadius: 85,
        outerRadius: 185,
        height: 32,
        seed: 2.3,
        baseColor: 0x2d5044,
        midColor: 0x486972,
        peakColor: 0xdbeafe,
        snowLine: 0.85,
      })
    );

    // Animated coastal ocean with Fresnel sky reflection + caustics + sea foam
    const oceanGeo = new THREE.PlaneGeometry(240, 240, 64, 64);
    oceanGeo.rotateX(-Math.PI / 2);
    const oceanMat = createAnimatedWaterMaterial({
      color: 0x0b527a,
      emissive: 0x04263b,
      waveAmp: 0.24,
      waveFreq: 0.16,
    });
    const ocean = new THREE.Mesh(oceanGeo, oceanMat);
    ocean.position.y = -1.2;
    scene.add(ocean);

    const courseGroup = new THREE.Group();
    scene.add(courseGroup);

    const turfMat = new THREE.MeshStandardMaterial({
      map: turfPbr.map,
      normalMap: turfPbr.normalMap,
      roughnessMap: turfPbr.roughnessMap,
      roughness: 0.78,
    });
    const railMat = new THREE.MeshStandardMaterial({
      map: woodPbr.map,
      normalMap: woodPbr.normalMap,
      normalScale: new THREE.Vector2(0.28, 0.28),
      roughnessMap: woodPbr.roughnessMap,
      color: initialFinish.trimTintHex,
      roughness: 0.44,
      metalness: 0.08,
      envMapIntensity: 0.9,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: initialFinish.metalHex,
      roughness: 0.24,
      metalness: 0.88,
    });
    const unsubTheme = subscribeProgression((prog) => {
      const f = getCabinetFinish(prog.selectedThemeId);
      const nextWood = createWoodPBRTextures(f.woodBaseHex, f.woodStreakHex, maxAnisotropy, 2, 2);
      railMat.map = nextWood.map;
      railMat.normalMap = nextWood.normalMap;
      railMat.roughnessMap = nextWood.roughnessMap;
      railMat.color.setHex(f.trimTintHex);
      railMat.needsUpdate = true;
      woodPbr.map.dispose();
      woodPbr.normalMap.dispose();
      woodPbr.roughnessMap.dispose();
      woodPbr = nextWood;
      brassMat.color.setHex(f.metalHex);
    });
    const bunkerMat = new THREE.MeshStandardMaterial({
      map: sandMap,
      bumpMap: sandBump,
      bumpScale: 0.15,
      normalMap: sandNormal,
      roughnessMap: sandRough,
      color: 0xf3d49b,
      roughness: 0.92,
    });
    const moverMat = new THREE.MeshPhysicalMaterial({
      color: 0xdc2626,
      roughness: 0.28,
      metalness: 0.35,
      clearcoat: 0.7,
    });
    const cliffMat = new THREE.MeshStandardMaterial({
      map: cliffRockPbr.map,
      normalMap: cliffRockPbr.normalMap,
      roughnessMap: cliffRockPbr.roughnessMap,
      roughness: 0.86,
      metalness: 0.05,
      vertexColors: true,
    });
    const cliffSlabMat = new THREE.MeshStandardMaterial({
      map: cliffRockPbr.map,
      normalMap: cliffRockPbr.normalMap,
      roughnessMap: cliffRockPbr.roughnessMap,
      color: 0x6b7280,
      roughness: 0.88,
    });
    const cliffBoulderGeo = createSculptedBoulderGeometry(4.6, 3, 7, {
      flattenBottom: true,
      squashY: 0.6,
      crag: 0.34,
      baseColor: 0xc2c8d2,
      topColor: 0x5d8258,
      creviceColor: 0x3b424c,
    });
    const pineTrunkMat = new THREE.MeshStandardMaterial({ color: 0x5b3b24, roughness: 0.9 });
    const pineLeafMat = new THREE.MeshStandardMaterial({ color: 0x1e5c3a, roughness: 0.76 });

    // Golf ball & billowing pennant flagstick
    const ballMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 22, 16),
      new THREE.MeshPhysicalMaterial({ color: 0xf8fafc, roughness: 0.22, clearcoat: 0.8 })
    );
    ballMesh.castShadow = true;
    scene.add(ballMesh);

    const flagGroup = new THREE.Group();
    const cupMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.36, 0.36, 0.06, 20),
      new THREE.MeshBasicMaterial({ color: 0x090d14 })
    );
    const cupRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.36, 0.03, 8, 22),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 })
    );
    cupRim.rotation.x = Math.PI * 0.5;
    cupRim.position.y = 0.04;
    const poleMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.038, 0.042, 2.75, 10),
      new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.85, roughness: 0.22 })
    );
    poleMesh.position.y = 1.375;

    const flagShape = new THREE.Shape();
    flagShape.moveTo(0, 0.24);
    flagShape.quadraticCurveTo(0.45, 0.34, 0.95, 0.02);
    flagShape.quadraticCurveTo(0.48, -0.18, 0, -0.22);
    flagShape.closePath();
    const flagGeo = new THREE.ExtrudeGeometry(flagShape, {
      depth: 0.03,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: 0.008,
      bevelThickness: 0.008,
    });
    const flagCloth = new THREE.Mesh(flagGeo, new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.45 }));
    flagCloth.position.set(0.02, 2.45, -0.015);
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), brassMat);
    finial.position.y = 2.78;
    flagGroup.add(cupMesh, cupRim, poleMesh, flagCloth, finial);
    scene.add(flagGroup);

    const aimDots: THREE.Mesh[] = [];
    const dotGeo = new THREE.SphereGeometry(0.09, 10, 8);
    const dotMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(dotGeo, dotMat);
      scene.add(m);
      aimDots.push(m);
    }

    const particles = createParticlePool(scene, 90);

    const camera = new THREE.PerspectiveCamera(48, 1, 0.3, 480);
    const handleResize = () => studio.resize(mountEl.clientWidth, mountEl.clientHeight, camera);
    handleResize();
    const ro = new ResizeObserver(handleResize);
    ro.observe(mountEl);

    let holeIdx = 0;
    let bx = 0;
    let bz = 7;
    let vx = 0;
    let vz = 0;
    let aimAngle = Math.PI;
    let strokes = 0;
    let activePlayer = 0;
    const playerTotalStrokes = [0, 0];
    let totalPar = 0;
    let moverMesh: THREE.Mesh | null = null;
    let moverX = 0;
    let moverZ = 0;
    let ended = false;

    const loadHole = (idx: number) => {
      courseGroup.clear();
      moverMesh = null;
      const h = HOLES[idx];

      // Sculpted basalt & mossy turf coastal cliff island + pine trees + lighthouse outcrop
      const cliffTop = new THREE.Mesh(createBeveledBox(20.4, 0.95, 27.6, 0.42, 2), cliffSlabMat);
      cliffTop.position.y = -0.64;
      cliffTop.receiveShadow = true;
      courseGroup.add(cliffTop);

      for (let bi = 0; bi < 14; bi++) {
        const ang = (bi / 14) * Math.PI * 2;
        const b = new THREE.Mesh(cliffBoulderGeo, cliffMat);
        b.position.set(Math.cos(ang) * 11.4, -2.85, Math.sin(ang) * 15.2);
        b.scale.setScalar(0.84);
        b.rotation.y = ang * 1.7;
        courseGroup.add(b);
      }

      // Coastal pines & wooden tee bench outside hole boundaries
      for (const [px, pz, sc] of [
        [-9.1, -11.4, 0.62],
        [9.2, -10.8, 0.58],
        [9.4, 9.6, 0.65],
        [-9.4, 10.2, 0.56],
      ] as [number, number, number][]) {
        const pine = createConiferTreeGroup({
          trunkMat: pineTrunkMat,
          foliageMat: pineLeafMat,
          scale: sc,
        });
        pine.position.set(px, -0.2, pz);
        courseGroup.add(pine);
      }

      // Coastal beacon lighthouse on far northwest sea stack (clear of top-left HUD)
      const lhOutcrop = new THREE.Mesh(cliffBoulderGeo, cliffMat);
      lhOutcrop.position.set(-16.8, -1.7, -9.8);
      lhOutcrop.scale.set(0.85, 0.95, 0.85);
      const lhTower = new THREE.Mesh(
        new THREE.CylinderGeometry(0.65, 1.05, 5.2, 14),
        new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.6 })
      );
      lhTower.position.set(-16.8, 2.1, -9.8);
      const lhBand = new THREE.Mesh(
        new THREE.CylinderGeometry(0.81, 0.92, 1.5, 14),
        new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.55 })
      );
      lhBand.position.set(-16.8, 2.0, -9.8);
      const lhLantern = new THREE.Mesh(
        new THREE.CylinderGeometry(0.55, 0.55, 0.85, 12),
        new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xfbbf24, emissiveIntensity: 1.5 })
      );
      lhLantern.position.set(-16.8, 5.0, -9.8);
      const lhCap = new THREE.Mesh(
        new THREE.ConeGeometry(0.75, 0.75, 12),
        new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.4 })
      );
      lhCap.position.set(-16.8, 5.8, -9.8);
      courseGroup.add(lhOutcrop, lhTower, lhBand, lhLantern, lhCap);

      for (const [gx, gz, hw, hd] of h.bounds) {
        const gm = new THREE.Mesh(createBeveledBox(hw * 2, 0.22, hd * 2, 0.06, 2), turfMat);
        gm.position.set(gx, -0.05, gz);
        gm.receiveShadow = true;
        courseGroup.add(gm);
      }

      for (const [wx, wz, hw, hd] of h.walls) {
        const wm = new THREE.Mesh(createBeveledBox(hw * 2, 0.52, hd * 2, 0.08, 2), railMat);
        wm.position.set(wx, 0.24, wz);
        wm.castShadow = !isSoftwareGl;
        wm.receiveShadow = true;
        // Subtle brushed brass side skirt accent leaving the warm teak rail top visible
        const trim = new THREE.Mesh(createBeveledBox(hw * 2 + 0.03, 0.06, hd * 2 + 0.03, 0.02, 1), brassMat);
        trim.position.set(wx, 0.06, wz);
        courseGroup.add(wm, trim);
      }

      if (h.bunkers) {
        for (const [sx, sz, sr] of h.bunkers) {
          const rim = new THREE.Mesh(new THREE.TorusGeometry(sr, 0.08, 8, 22), railMat);
          rim.rotation.x = Math.PI * 0.5;
          rim.position.set(sx, 0.05, sz);
          const bm = new THREE.Mesh(new THREE.CylinderGeometry(sr * 0.96, sr * 0.96, 0.06, 24), bunkerMat);
          bm.position.set(sx, 0.04, sz);
          courseGroup.add(rim, bm);
        }
      }

      if (h.mover) {
        moverMesh = new THREE.Mesh(createBeveledBox(h.mover.hw * 2, 0.58, h.mover.hd * 2, 0.1, 2), moverMat);
        moverMesh.position.set(h.mover.x, 0.29, h.mover.z);
        moverMesh.castShadow = !isSoftwareGl;
        courseGroup.add(moverMesh);
      }

      bx = h.start[0];
      bz = h.start[1];
      vx = 0;
      vz = 0;
      strokes = 0;
      aimAngle = Math.atan2(h.cup[0] - bx, h.cup[1] - bz);
      ballMesh.position.set(bx, 0.24, bz);
      flagGroup.position.set(h.cup[0], 0.05, h.cup[1]);
      camera.position.set(bx * 0.55, 12.6, bz * 0.65 + 12.8);
      camera.lookAt(bx * 0.65, 0, bz * 0.65 - 1.2);

      setHud({
        hole: idx + 1,
        totalHoles: HOLES.length,
        par: h.par,
        activePlayer: activePlayer + 1,
        strokes: 0,
        totalStrokes: playerTotalStrokes[0],
        p2TotalStrokes: playerTotalStrokes[1],
        power: 0,
        moving: false,
      });
    };

    loadHole(0);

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
    let chargePower = 0;
    let spaceCharging = false;

    const raycaster = new THREE.Raycaster();
    const mouseNdc = new THREE.Vector2();
    const aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.24);
    const hitPt = new THREE.Vector3();

    const onPointerDown = (e: PointerEvent) => {
      if (phaseRef.current !== 'active') return;
      if ((e.target as HTMLElement)?.closest('button')) return;
      if (Math.hypot(vx, vz) > 0.15) return;
      dragStart = { x: e.clientX, y: e.clientY };
      const rect = mountEl.getBoundingClientRect();
      mouseNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouseNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(mouseNdc, camera);
      if (raycaster.ray.intersectPlane(aimPlane, hitPt)) {
        aimAngle = Math.atan2(hitPt.x - bx, hitPt.z - bz);
      }
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!dragStart) return;
      const dist = Math.hypot(e.clientX - dragStart.x, e.clientY - dragStart.y);
      chargePower = THREE.MathUtils.clamp(dist / 160, 0, 1);
      const rect = mountEl.getBoundingClientRect();
      mouseNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouseNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(mouseNdc, camera);
      if (raycaster.ray.intersectPlane(aimPlane, hitPt)) {
        aimAngle = Math.atan2(hitPt.x - bx, hitPt.z - bz);
      }
    };
    const executeShot = (pwr: number) => {
      if (pwr < 0.06 || Math.hypot(vx, vz) > 0.15) return;
      const speed = 3.5 + pwr * 18.5;
      vx = Math.sin(aimAngle) * speed;
      vz = Math.cos(aimAngle) * speed;
      strokes++;
      playerTotalStrokes[activePlayer]++;
      chargePower = 0;
      soundEngine.play('click');
    };
    const onPointerUp = () => {
      if (dragStart) {
        if (chargePower > 0.08) executeShot(chargePower);
        dragStart = null;
        chargePower = 0;
      }
    };
    mountEl.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    swingActionRef.current = {
      adjustAngle: (da: number) => {
        aimAngle += da;
      },
      shootPower: (p: number) => {
        executeShot(p);
      },
    };

    const finishCourse = () => {
      if (ended) return;
      ended = true;
      const is2P = playerCountRef.current === 2;
      const p1 = playerTotalStrokes[0];
      const p2 = playerTotalStrokes[1];
      const bestStrokes = is2P ? Math.min(p1, p2) : p1;
      const diff = bestStrokes - totalPar;
      const baseScore = Math.max(250, 2600 - diff * 220);
      const score = isMaster ? Math.round(baseScore * 1.25) : baseScore;
      const rel = diff === 0 ? 'Even Par' : diff < 0 ? `${diff} Under Par` : `+${diff} Over Par`;
      onSessionEndRef.current({
        score,
        won: is2P ? p1 !== p2 : diff <= 2,
        summaryLabel: is2P
          ? `${isMaster ? 'Golden Hour · ' : ''}2-Seat Course Complete: S1 ${p1} vs S2 ${p2} (${p1 < p2 ? 'Seat 1 Wins' : p2 < p1 ? 'Seat 2 Wins' : 'Tied Match'})`
          : `${isMaster ? 'Golden Hour · ' : ''}Completed ${HOLES.length} coastal holes in ${p1} strokes (${rel})`,
        metrics: is2P
          ? [
              { label: 'S1 Strokes', value: `${p1}` },
              { label: 'S2 Strokes', value: `${p2}` },
              { label: 'Winner', value: p1 < p2 ? 'S1' : p2 < p1 ? 'S2' : 'Tie' },
            ]
          : [
              { label: 'Score', value: score.toLocaleString() },
              { label: 'Strokes', value: `${p1}` },
              { label: 'Vs Par', value: rel },
            ],
      });
    };

    const camTarget = new THREE.Vector3();
    let hudTimer = 0;

    const stopLoop = studio.startLoop((dt, elapsed) => {
      updateShaderTime(skyDome.material, elapsed);
      updateShaderTime(oceanMat, elapsed);
      flagCloth.rotation.y = Math.sin(elapsed * 3.8) * 0.16;

      const h = HOLES[holeIdx];
      if (h.mover && moverMesh) {
        moverX = h.mover.x + Math.sin(elapsed * h.mover.speed) * h.mover.span;
        moverZ = h.mover.z;
        moverMesh.position.set(moverX, 0.29, moverZ);
      }

      if (phaseRef.current === 'title') {
        const a = elapsed * 0.25;
        camera.position.set(Math.cos(a) * 16, 13, Math.sin(a) * 16);
        camera.lookAt(0, 0, 0);
        studio.render(camera);
        return;
      }

      if (phaseRef.current !== 'active') {
        studio.render(camera);
        return;
      }

      const spd = Math.hypot(vx, vz);
      const isStopped = spd < 0.14;

      if (isStopped) {
        vx = 0;
        vz = 0;
        if (keys['KeyA'] || keys['ArrowLeft']) aimAngle += 1.9 * dt;
        if (keys['KeyD'] || keys['ArrowRight']) aimAngle -= 1.9 * dt;

        if (keys['Space']) {
          spaceCharging = true;
          chargePower = Math.min(1, chargePower + dt * 1.15);
        } else if (spaceCharging) {
          spaceCharging = false;
          executeShot(chargePower);
        }

        const guideLen = 1.6 + chargePower * 4.5;
        for (let i = 0; i < aimDots.length; i++) {
          const frac = (i + 1) / aimDots.length;
          aimDots[i].visible = true;
          aimDots[i].position.set(
            bx + Math.sin(aimAngle) * guideLen * frac,
            0.22,
            bz + Math.cos(aimAngle) * guideLen * frac
          );
        }
      } else {
        for (const d of aimDots) d.visible = false;

        const sub = 4;
        const sdt = dt / sub;
        for (let s = 0; s < sub; s++) {
          bx += vx * sdt;
          bz += vz * sdt;

          let inBunker = false;
          if (h.bunkers) {
            for (const [sx, sz, sr] of h.bunkers) {
              if (Math.hypot(bx - sx, bz - sz) < sr) {
                inBunker = true;
                break;
              }
            }
          }
          const damp = inBunker ? 0.18 : 0.48;
          vx *= Math.pow(damp, sdt);
          vz *= Math.pow(damp, sdt);

          for (const [wx, wz, hw, hd] of h.walls) {
            const cx = THREE.MathUtils.clamp(bx, wx - hw, wx + hw);
            const cz = THREE.MathUtils.clamp(bz, wz - hd, wz + hd);
            const dx = bx - cx;
            const dz = bz - cz;
            const d2 = dx * dx + dz * dz;
            if (d2 < 0.24 * 0.24) {
              const d = Math.max(0.001, Math.sqrt(d2));
              const nx = dx / d;
              const nz = dz / d;
              bx += nx * (0.24 - d);
              bz += nz * (0.24 - d);
              const dot = vx * nx + vz * nz;
              if (dot < 0) {
                vx = (vx - 2 * dot * nx) * 0.82;
                vz = (vz - 2 * dot * nz) * 0.82;
                soundEngine.play('click');
              }
            }
          }

          if (h.mover) {
            const cx = THREE.MathUtils.clamp(bx, moverX - h.mover.hw, moverX + h.mover.hw);
            const cz = THREE.MathUtils.clamp(bz, moverZ - h.mover.hd, moverZ + h.mover.hd);
            const dx = bx - cx;
            const dz = bz - cz;
            const d2 = dx * dx + dz * dz;
            if (d2 < 0.24 * 0.24) {
              const d = Math.max(0.001, Math.sqrt(d2));
              const nx = dx / d;
              const nz = dz / d;
              bx += nx * (0.24 - d);
              bz += nz * (0.24 - d);
              const dot = vx * nx + vz * nz;
              if (dot < 0) {
                vx = (vx - 2 * dot * nx) * 0.88;
                vz = (vz - 2 * dot * nz) * 0.88;
              }
            }
          }
        }
      }

      ballMesh.position.set(bx, 0.24, bz);
      ballMesh.rotation.x += vz * dt * 2.5;
      ballMesh.rotation.z -= vx * dt * 2.5;

      const cupDist = Math.hypot(bx - h.cup[0], bz - h.cup[1]);
      if (cupDist < 0.44 && Math.hypot(vx, vz) < 8.5) {
        soundEngine.play('win');
        for (let k = 0; k < 14; k++) {
          particles.spawn(
            h.cup[0],
            0.4,
            h.cup[1],
            (Math.random() - 0.5) * 6,
            4 + Math.random() * 6,
            (Math.random() - 0.5) * 6,
            0xfbbf24,
            0.7,
            0.55
          );
        }
        if (playerCountRef.current === 2 && activePlayer === 0) {
          activePlayer = 1;
          loadHole(holeIdx);
        } else {
          totalPar += h.par;
          activePlayer = 0;
          if (holeIdx + 1 < HOLES.length) {
            holeIdx++;
            loadHole(holeIdx);
          } else {
            finishCourse();
          }
        }
      }

      particles.update(dt, -12);

      camera.position.lerp(camTarget.set(bx * 0.55, 11.5, bz * 0.65 + 11.5), Math.min(1, dt * 6));
      camera.lookAt(bx * 0.65, 0, bz * 0.65 - 1.5);

      hudTimer += dt;
      if (hudTimer >= 0.06) {
        hudTimer = 0;
        setHud({
          hole: holeIdx + 1,
          totalHoles: HOLES.length,
          par: h.par,
          activePlayer: activePlayer + 1,
          strokes,
          totalStrokes: playerTotalStrokes[0],
          p2TotalStrokes: playerTotalStrokes[1],
          power: Math.round(chargePower * 100),
          moving: !isStopped,
        });
      }

      studio.render(camera);
    });

    return () => {
      unsubTheme();
      woodPbr.map.dispose();
      woodPbr.normalMap.dispose();
      woodPbr.roughnessMap.dispose();
      stopLoop();
      ro.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      mountEl.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      studio.dispose();
    };
  }, [runId, playerCount, packId]);

  return (
    <div className="relative w-full h-full">
      <div ref={mountRef} className="w-full h-full cursor-crosshair" />

      {phase === 'active' && (
        <>
          <div className="fixed top-3 left-3 sm:top-4 sm:left-4 z-10 flex flex-col gap-2">
            <div className="pointer-events-none flex flex-wrap gap-2">
              <div className="bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Hole</div>
                <div className="font-mono text-base font-bold text-amber-400 tabular-nums">
                  {hud.hole}/{hud.totalHoles} · Par {hud.par}
                </div>
              </div>
              <div className="bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">
                  {playerCount === 2 ? `Turn: S${hud.activePlayer}` : 'Strokes'}
                </div>
                <div className="font-mono text-base font-bold text-white tabular-nums">
                  {playerCount === 2
                    ? `S1 ${hud.totalStrokes} · S2 ${hud.p2TotalStrokes}`
                    : `${hud.strokes} (Total ${hud.totalStrokes})`}
                </div>
              </div>
              <div className="bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Power</div>
                <div className="font-mono text-base font-bold text-emerald-400 tabular-nums">{hud.power}%</div>
              </div>
            </div>

            <StagePackBar
              defaultLabel="Coastal Day"
              masterLabel="Golden Hour"
              activePack={packId}
              unlocked={masterUnlocked}
              unlockPts={400}
              masterAccentClass="bg-amber-400 text-[#0A0D13]"
              onSelect={setPackId}
            />

            <div className="pointer-events-auto flex items-center gap-1 p-1 bg-[#0E131D]/90 border border-white/15 rounded-lg w-fit">
              <button
                type="button"
                onClick={() => setPlayerCount(1)}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded cursor-pointer ${
                  playerCount === 1 ? 'studio-accent-btn' : 'text-slate-300 hover:text-white'
                }`}
              >
                Solo
              </button>
              <button
                type="button"
                onClick={() => setPlayerCount(2)}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded cursor-pointer ${
                  playerCount === 2 ? 'studio-accent-btn' : 'text-slate-300 hover:text-white'
                }`}
              >
                Local 2-Seat
              </button>
            </div>
          </div>

          <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 bg-[#0E131D]/92 border border-white/15 rounded-xl px-3 py-2">
            <button
              type="button"
              onClick={() => swingActionRef.current.adjustAngle(0.18)}
              className="px-3 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#253045] text-xs font-bold text-white cursor-pointer"
            >
              Aim Left
            </button>
            <button
              type="button"
              onClick={() => swingActionRef.current.shootPower(0.45)}
              disabled={hud.moving}
              className="px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-[#0A0D13] text-xs font-bold cursor-pointer"
            >
              Soft Putt
            </button>
            <button
              type="button"
              onClick={() => swingActionRef.current.shootPower(0.88)}
              disabled={hud.moving}
              className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[#0A0D13] text-xs font-bold cursor-pointer"
            >
              Firm Drive
            </button>
            <button
              type="button"
              onClick={() => swingActionRef.current.adjustAngle(-0.18)}
              className="px-3 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#253045] text-xs font-bold text-white cursor-pointer"
            >
              Aim Right
            </button>
          </div>
        </>
      )}
    </div>
  );
}
