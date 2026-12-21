import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { soundEngine } from '../../utils/audio';
import { triggerGamepadRumble } from '../../utils/gamepad';
import {
  getActiveModifierTempoScale,
  loadProgression,
  subscribeProgression,
} from '../../utils/progression';
import {
  addThreePointLighting,
  createGridTileTexture,
  createParticlePool,
  createSkyGradientDome,
  createStoneMasonryTextures,
  createTurfPBRTextures,
} from '../../utils/threeMaterials';
import {
  createAnimatedWaterMaterial,
  createBeveledBox,
  createMountainRing,
  updateShaderTime,
} from '../../utils/threePrimitives';
import { createStudioScene } from '../../utils/threeSetup';
import { RunOutcome, ShellPhase } from '../ModuleShell';
import { StagePackBar } from '../StagePackBar';

interface CitadelSiege3DProps {
  phase: ShellPhase;
  runId: number;
  onSessionEnd: (outcome: RunOutcome) => void;
}

type TowerType = 'cannon' | 'frost' | 'tesla' | 'railgun';
type ToolMode = TowerType | 'sell';

const TOWER_COST: Record<TowerType, number> = {
  cannon: 80,
  frost: 100,
  tesla: 140,
  railgun: 175,
};

function getTowerRange(type: TowerType, level: number): number {
  if (type === 'railgun') return 19.5 + level * 2.0;
  if (type === 'tesla') return 12.5 + level * 1.2;
  if (type === 'cannon') return 11.5 + level * 1.2;
  return 10.0 + level * 1.2;
}

function getTowerInvestment(type: TowerType, level: number): number {
  let total = TOWER_COST[type];
  for (let lv = 1; lv < level; lv++) {
    total += Math.round(TOWER_COST[type] * (0.85 * lv));
  }
  return total;
}

interface PadSlot {
  id: number;
  x: number;
  z: number;
  padMesh: THREE.Mesh;
  towerGroup: THREE.Group | null;
  type: TowerType | null;
  level: number;
  cooldown: number;
}

interface Creeper {
  mesh: THREE.Group;
  t: number;
  hp: number;
  maxHp: number;
  speed: number;
  slowTimer: number;
  freezeBoost: boolean;
  reward: number;
  armored: boolean;
  boss: boolean;
  active: boolean;
}

interface TowerShot {
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  targetIdx: number;
  damage: number;
  slows: boolean;
  piercing: boolean;
  speed: number;
  active: boolean;
}

const WAYPOINTS: [number, number][] = [
  [-15, -14],
  [-4, -14],
  [-4, -5],
  [-13, -5],
  [-13, 5],
  [5, 5],
  [5, -9],
  [14, -9],
  [14, 12],
  [-6, 12],
  [-6, 16],
];

const PAD_COORDS: [number, number][] = [
  [-9, -10],
  [-8.5, 0],
  [-0.5, -10],
  [0, 0],
  [0.5, 9],
  [9.5, -4],
  [9.5, 5],
  [9.5, -13],
  [-10.5, 9],
  [4.5, 15.5],
];

function buildTurretMesh(type: TowerType, level: number): THREE.Group {
  const g = new THREE.Group();
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.65, metalness: 0.3 });
  const accentColor =
    type === 'cannon'
      ? 0xf59e0b
      : type === 'frost'
      ? 0x38bdf8
      : type === 'tesla'
      ? 0xa855f7
      : 0xf43f5e;
  const accentMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    roughness: 0.22,
    metalness: 0.78,
    emissive: accentColor,
    emissiveIntensity: 0.3 + level * 0.16,
  });

  // Fluted LatheGeometry stone pedestal
  const plinthPts = [
    new THREE.Vector2(0.01, 0),
    new THREE.Vector2(1.36, 0),
    new THREE.Vector2(1.26, 0.25),
    new THREE.Vector2(1.06, 0.9),
    new THREE.Vector2(1.18, 1.15),
    new THREE.Vector2(0.01, 1.18),
  ];
  const plinth = new THREE.Mesh(new THREE.LatheGeometry(plinthPts, 16), stoneMat);
  plinth.castShadow = true;
  g.add(plinth);

  if (type === 'cannon') {
    const head = new THREE.Group();
    head.name = 'head';
    head.position.y = 1.48;
    const carriage = new THREE.Mesh(createBeveledBox(1.24, 0.62, 1.32, 0.14, 2), accentMat);
    const barrelPts = [
      new THREE.Vector2(0.18, -0.45),
      new THREE.Vector2(0.24, 0.1),
      new THREE.Vector2(0.16, 0.75),
      new THREE.Vector2(0.21, 0.92),
      new THREE.Vector2(0.12, 0.92),
    ];
    const barrelGeo = new THREE.LatheGeometry(barrelPts, 14);
    barrelGeo.rotateX(Math.PI * 0.5);
    const barrel = new THREE.Mesh(barrelGeo, stoneMat);
    barrel.position.set(0, 0.08, 0.52);
    head.add(carriage, barrel);
    g.add(head);
  } else if (type === 'frost') {
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.68, 0), accentMat);
    crystal.name = 'head';
    crystal.scale.set(0.85, 1.35, 0.85);
    crystal.position.y = 2.18;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.09, 8, 24), stoneMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 1.4;
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const shard = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.65, 6), accentMat);
      shard.position.set(Math.cos(a) * 0.76, 1.75, Math.sin(a) * 0.76);
      shard.rotation.z = Math.cos(a) * -0.25;
      g.add(shard);
    }
    g.add(crystal, ring);
  } else if (type === 'tesla') {
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.48, 1.75, 14), stoneMat);
    spire.position.y = 1.9;
    for (const cy of [1.65, 2.02, 2.38]) {
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.54 - (cy - 1.65) * 0.14, 0.085, 8, 20), accentMat);
      coil.rotation.x = Math.PI / 2;
      coil.position.y = cy;
      g.add(coil);
    }
    const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 1), accentMat);
    orb.name = 'head';
    orb.position.y = 2.95;
    g.add(spire, orb);
  } else {
    // High-velocity Railgun Sniper Turret
    const riser = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.56, 1.1, 14), stoneMat);
    riser.position.y = 1.65;
    g.add(riser);

    const head = new THREE.Group();
    head.name = 'head';
    head.position.y = 2.28;
    const breech = new THREE.Mesh(createBeveledBox(0.92, 0.56, 1.38, 0.1, 2), stoneMat);
    for (const rx of [-0.22, 0.22]) {
      const rail = new THREE.Mesh(createBeveledBox(0.14, 0.16, 2.4, 0.03, 1), accentMat);
      rail.position.set(rx, 0.06, 0.85);
      head.add(rail);
    }
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 2.15, 10), accentMat);
    core.rotation.x = Math.PI * 0.5;
    core.position.set(0, 0.06, 0.9);
    head.add(breech, core);
    g.add(head);
  }

  return g;
}

function buildRaiderModel(armored: boolean, castShadow: boolean): THREE.Group {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: armored ? 0x9333ea : 0xef4444,
    roughness: 0.36,
    metalness: armored ? 0.72 : 0.42,
  });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.8 });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });

  const s = armored ? 1.18 : 1.0;
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.36 * s, 0.56 * s, 6, 12), bodyMat);
  torso.position.y = 0.68 * s;
  torso.castShadow = castShadow;

  const pauldronGeo = createBeveledBox(0.32 * s, 0.24 * s, 0.42 * s, 0.06, 2);
  for (const sx of [-0.46 * s, 0.46 * s]) {
    const p = new THREE.Mesh(pauldronGeo, ironMat);
    p.position.set(sx, 0.92 * s, 0);
    g.add(p);
  }

  const helm = new THREE.Mesh(new THREE.SphereGeometry(0.28 * s, 14, 10), ironMat);
  helm.position.set(0, 1.24 * s, 0.04);
  const visor = new THREE.Mesh(createBeveledBox(0.36 * s, 0.1, 0.14 * s, 0.02, 1), eyeMat);
  visor.position.set(0, 1.23 * s, 0.26 * s);

  const hornGeo = new THREE.ConeGeometry(0.06 * s, 0.34 * s, 8);
  for (const hx of [-0.18 * s, 0.18 * s]) {
    const horn = new THREE.Mesh(hornGeo, bodyMat);
    horn.position.set(hx, 1.48 * s, 0.02);
    horn.rotation.z = hx > 0 ? -0.35 : 0.35;
    g.add(horn);
  }

  const shield = new THREE.Mesh(createBeveledBox(0.14 * s, 0.68 * s, 0.54 * s, 0.04, 2), ironMat);
  shield.position.set(-0.46 * s, 0.68 * s, 0.3 * s);
  shield.rotation.y = 0.42;

  g.add(torso, helm, visor, shield);
  return g;
}

export function CitadelSiege3D({ phase, runId, onSessionEnd }: CitadelSiege3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const onSessionEndRef = useRef(onSessionEnd);
  onSessionEndRef.current = onSessionEnd;

  const [selectedTool, setSelectedTool] = useState<ToolMode>('cannon');
  const selectedToolRef = useRef<ToolMode>('cannon');
  selectedToolRef.current = selectedTool;

  const triggerNextWaveRef = useRef<() => void>(() => {});
  const triggerMeteorRef = useRef<() => void>(() => {});
  const triggerFreezeRef = useRef<() => void>(() => {});

  const [studioXp, setStudioXp] = useState(() => loadProgression().xp);
  const [packId, setPackId] = useState<'default' | 'master'>('default');
  const packRef = useRef<'default' | 'master'>('default');
  packRef.current = packId;
  const masterUnlocked = studioXp >= 500;

  const [hud, setHud] = useState({
    gold: 200,
    lives: 15,
    wave: 1,
    score: 0,
    totalWaves: 7,
    canCallWave: false,
    meteorCd: 0,
    freezeCd: 0,
    warlordHp: 0,
    warlordMaxHp: 0,
    hint: 'Click any stone pad to build, upgrade, or hover for range',
  });

  useEffect(() => {
    return subscribeProgression((p) => setStudioXp(p.xp));
  }, []);

  useEffect(() => {
    const mountEl = mountRef.current;
    if (!mountEl) return;

    const isMaster = packRef.current === 'master' && loadProgression().xp >= 500;

    const studio = createStudioScene(mountEl, {
      backgroundColor: isMaster ? 0x1a0b0e : 0x0d1828,
      fogColor: isMaster ? 0x451a1d : 0x1a2c44,
      fogExp2: isMaster ? 0.0058 : 0.0052,
      exposure: isMaster ? 1.18 : 1.14,
      envTheme: isMaster ? 'sunset' : 'coastal',
      bloom: {
        strength: isMaster ? 0.48 : 0.36,
        radius: 0.44,
        threshold: isMaster ? 0.8 : 0.86,
      },
    });
    const { scene, renderer, isSoftwareGl, maxAnisotropy } = studio;

    const skyDome = createSkyGradientDome(
      isMaster ? '#120714' : '#0c192c',
      isMaster ? '#5c1d24' : '#1e3a5f',
      isMaster ? '#c2410c' : '#4a6b8a',
      isMaster
        ? {
            sunDir: [-0.46, 0.2, -0.86],
            sunColor: 0xfb923c,
            cloudDensity: 0.52,
            starDensity: 0.45,
          }
        : undefined
    );
    scene.add(skyDome);
    addThreePointLighting(scene, {
      keyColor: isMaster ? 0xffb380 : 0xffeacc,
      keyIntensity: isMaster ? 2.6 : 2.45,
      keyPos: [26, 40, 20],
      hemiSky: isMaster ? 0xfb923c : 0x93c5fd,
      hemiGround: isMaster ? 0x261012 : 0x1e293b,
      hemiIntensity: isMaster ? 0.7 : 0.78,
      rimColor: isMaster ? 0x22d3ee : 0x38bdf8,
      rimIntensity: isMaster ? 1.15 : 0.85,
      shadowBounds: 38,
      castShadow: !isSoftwareGl,
    });

    const turfPbr = createTurfPBRTextures(maxAnisotropy, 10, 10);
    const roadTex = createGridTileTexture('#3f3b36', '#2a2622', '#78716c', maxAnisotropy, 6, 6);
    const {
      map: stoneMap,
      bumpMap: stoneBump,
      normalMap: stoneNormal,
      roughnessMap: stoneRough,
    } = createStoneMasonryTextures(maxAnisotropy, 6, 2, [88, 98, 114]);

    // Highland fortress mountain range beyond the moat
    scene.add(
      createMountainRing({
        innerRadius: 62,
        outerRadius: 145,
        height: 36,
        seed: 5.2,
        baseColor: 0x263445,
        midColor: 0x45586e,
        peakColor: 0xdbeafe,
        snowLine: 0.7,
      })
    );

    // Animated moat ocean beneath the fortress plateau
    const moatGeo = new THREE.PlaneGeometry(148, 148, 52, 52);
    moatGeo.rotateX(-Math.PI * 0.5);
    const moatMat = createAnimatedWaterMaterial({
      color: 0x0a4a70,
      emissive: 0x041e30,
      waveAmp: 0.22,
      waveFreq: 0.22,
    });
    const moat = new THREE.Mesh(moatGeo, moatMat);
    moat.position.y = -2.0;
    scene.add(moat);

    // Beveled fortress island cliff + turf meadow with PBR normal/roughness
    const cliffMat = new THREE.MeshStandardMaterial({
      map: stoneMap,
      bumpMap: stoneBump,
      bumpScale: 0.35,
      normalMap: stoneNormal,
      roughnessMap: stoneRough,
      roughness: 0.88,
    });
    const cliffBase = new THREE.Mesh(createBeveledBox(39.4, 2.2, 39.4, 0.35, 2), cliffMat);
    cliffBase.position.y = -1.25;
    cliffBase.receiveShadow = true;
    const plateau = new THREE.Mesh(
      createBeveledBox(38, 0.3, 38, 0.12, 2),
      new THREE.MeshStandardMaterial({
        map: turfPbr.map,
        normalMap: turfPbr.normalMap,
        roughnessMap: turfPbr.roughnessMap,
        roughness: 0.86,
      })
    );
    plateau.position.y = -0.14;
    plateau.receiveShadow = true;
    scene.add(cliffBase, plateau);

    // Stone battlement merlons along fortress rim edges
    const merlonGeo = createBeveledBox(0.95, 0.68, 0.52, 0.06, 1);
    const merlons = new THREE.InstancedMesh(merlonGeo, cliffMat, 40);
    const mDummy = new THREE.Object3D();
    let mIdx = 0;
    for (let k = -16; k <= 16; k += 4) {
      for (const [mx, mz, ry] of [
        [k, -19.2, 0],
        [k, 19.2, 0],
        [-19.2, k, Math.PI * 0.5],
        [19.2, k, Math.PI * 0.5],
      ] as [number, number, number][]) {
        if (mIdx < 40) {
          mDummy.position.set(mx, 0.3, mz);
          mDummy.rotation.set(0, ry, 0);
          mDummy.updateMatrix();
          merlons.setMatrixAt(mIdx++, mDummy.matrix);
        }
      }
    }
    merlons.instanceMatrix.needsUpdate = true;
    scene.add(merlons);

    // Cobblestone road segments with beveled granite curb borders
    const roadMat = new THREE.MeshStandardMaterial({
      map: roadTex,
      normalMap: stoneNormal,
      roughness: 0.82,
      metalness: 0.08,
    });
    for (let i = 0; i < WAYPOINTS.length - 1; i++) {
      const [ax, az] = WAYPOINTS[i];
      const [bx, bz] = WAYPOINTS[i + 1];
      const cx = (ax + bx) * 0.5;
      const cz = (az + bz) * 0.5;
      const len = Math.hypot(bx - ax, bz - az) + 2.4;
      const seg = new THREE.Mesh(
        createBeveledBox(Math.abs(bx - ax) > 0.1 ? len : 2.6, 0.16, Math.abs(bz - az) > 0.1 ? len : 2.6, 0.04, 2),
        roadMat
      );
      seg.position.set(cx, 0.08, cz);
      seg.receiveShadow = true;
      scene.add(seg);
    }

    // Fluted Citadel Gate Portal with Masonry Gatehouse Pillars
    const portalArch = new THREE.Mesh(
      new THREE.TorusGeometry(2.1, 0.34, 12, 28, Math.PI),
      new THREE.MeshStandardMaterial({
        color: 0xf43f5e,
        emissive: 0xe11d48,
        emissiveIntensity: 1.25,
        roughness: 0.22,
      })
    );
    portalArch.position.set(WAYPOINTS[0][0], 0.3, WAYPOINTS[0][1]);
    portalArch.rotation.y = Math.PI / 2;
    scene.add(portalArch);
    const gatePillarGeo = createBeveledBox(0.72, 2.4, 0.72, 0.08, 2);
    for (const pzOff of [-2.1, 2.1]) {
      const gp = new THREE.Mesh(gatePillarGeo, cliffMat);
      gp.position.set(WAYPOINTS[0][0], 1.2, WAYPOINTS[0][1] + pzOff);
      gp.castShadow = !isSoftwareGl;
      scene.add(gp);
    }

    // Architectural Citadel Keep with corner turrets, conical slate roofs & floating crystal
    const keepGroup = new THREE.Group();
    keepGroup.position.set(WAYPOINTS[WAYPOINTS.length - 1][0], 0, WAYPOINTS[WAYPOINTS.length - 1][1]);
    const keepMat = new THREE.MeshStandardMaterial({
      map: stoneMap,
      bumpMap: stoneBump,
      bumpScale: 0.28,
      color: 0x64748b,
      roughness: 0.65,
      metalness: 0.22,
    });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.45, metalness: 0.25 });
    const keepBody = new THREE.Mesh(createBeveledBox(3.7, 3.6, 3.7, 0.22, 2), keepMat);
    keepBody.position.y = 1.8;
    keepBody.castShadow = !isSoftwareGl;
    keepGroup.add(keepBody);

    const turretGeo = new THREE.CylinderGeometry(0.55, 0.65, 4.3, 12);
    const turretRoofGeo = new THREE.ConeGeometry(0.76, 1.35, 12);
    for (const [tx, tz] of [
      [-1.7, -1.7],
      [1.7, -1.7],
      [-1.7, 1.7],
      [1.7, 1.7],
    ] as [number, number][]) {
      const t = new THREE.Mesh(turretGeo, keepMat);
      t.position.set(tx, 2.15, tz);
      const r = new THREE.Mesh(turretRoofGeo, roofMat);
      r.position.set(tx, 4.95, tz);
      keepGroup.add(t, r);
    }

    const keepCrystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(1.1, 0),
      new THREE.MeshPhysicalMaterial({
        color: 0xfbbf24,
        emissive: 0xd97706,
        emissiveIntensity: 0.95,
        roughness: 0.16,
        clearcoat: 1.0,
      })
    );
    keepCrystal.position.y = 5.1;
    keepGroup.add(keepCrystal);
    scene.add(keepGroup);

    // Multi-whorl LatheGeometry pines around island perimeter (no sharp 7-sided cones!)
    const treeCount = 34;
    const pineProfile = [
      new THREE.Vector2(0.18, 0),
      new THREE.Vector2(0.16, 0.85),
      new THREE.Vector2(1.15, 0.82),
      new THREE.Vector2(0.6, 1.75),
      new THREE.Vector2(0.92, 1.72),
      new THREE.Vector2(0.4, 2.55),
      new THREE.Vector2(0.68, 2.52),
      new THREE.Vector2(0.01, 3.45),
    ];
    const treeGeo = new THREE.LatheGeometry(pineProfile, 14);
    const treeMat = new THREE.MeshStandardMaterial({ color: 0x1e5c3a, roughness: 0.82 });
    const trees = new THREE.InstancedMesh(treeGeo, treeMat, treeCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < treeCount; i++) {
      const side = i % 4;
      const offset = -17 + ((i * 3.1) % 34);
      const edge = 17.5;
      const tx = side === 0 ? -edge : side === 1 ? edge : offset;
      const tz = side === 2 ? -edge : side === 3 ? edge : offset;
      const sc = 0.78 + (i % 4) * 0.22;
      dummy.position.set(tx, 0.02, tz);
      dummy.rotation.y = i;
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      trees.setMatrixAt(i, dummy.matrix);
    }
    trees.instanceMatrix.needsUpdate = true;
    scene.add(trees);

    // Sculpted Octagonal Beveled Foundation Pads (10 clickable build slots)
    const padPts = [
      new THREE.Vector2(0.01, 0),
      new THREE.Vector2(1.62, 0),
      new THREE.Vector2(1.54, 0.24),
      new THREE.Vector2(1.42, 0.3),
      new THREE.Vector2(0.01, 0.3),
    ];
    const padGeo = new THREE.LatheGeometry(padPts, 12);
    const pads: PadSlot[] = PAD_COORDS.map(([px, pz], idx) => {
      const m = new THREE.Mesh(
        padGeo,
        new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.5, metalness: 0.32 })
      );
      m.position.set(px, 0.02, pz);
      m.receiveShadow = true;
      m.userData = { padId: idx };
      scene.add(m);
      return {
        id: idx,
        x: px,
        z: pz,
        padMesh: m,
        towerGroup: null,
        type: null,
        level: 0,
        cooldown: 0,
      };
    });

    // 3D Range Preview Ring & Orbital Meteor Shockwave Ring
    const rangeRingMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.48,
      side: THREE.DoubleSide,
    });
    const rangeRing = new THREE.Mesh(new THREE.RingGeometry(0.95, 1.0, 48), rangeRingMat);
    rangeRing.rotation.x = -Math.PI * 0.5;
    rangeRing.position.y = 0.28;
    rangeRing.visible = false;
    scene.add(rangeRing);

    const meteorRingMat = new THREE.MeshBasicMaterial({
      color: 0xf97316,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    const meteorRing = new THREE.Mesh(new THREE.RingGeometry(0.82, 1.0, 40), meteorRingMat);
    meteorRing.rotation.x = -Math.PI * 0.5;
    meteorRing.position.y = 0.45;
    meteorRing.visible = false;
    scene.add(meteorRing);

    // Articulated Armored Enemy Raiders + Siege Warlord Crown Crest
    const creepers: Creeper[] = [];
    for (let i = 0; i < 24; i++) {
      const armored = i % 3 === 2;
      const g = buildRaiderModel(armored, !isSoftwareGl);
      const crown = new THREE.Mesh(
        new THREE.ConeGeometry(0.32, 0.52, 5),
        new THREE.MeshStandardMaterial({
          color: 0xfbbf24,
          emissive: 0xd97706,
          emissiveIntensity: 0.85,
          roughness: 0.25,
          metalness: 0.8,
        })
      );
      crown.name = 'warlordCrown';
      crown.position.y = 1.9;
      crown.visible = false;
      g.add(crown);
      g.visible = false;
      scene.add(g);
      creepers.push({
        mesh: g,
        t: 0,
        hp: 40,
        maxHp: 40,
        speed: 4.5,
        slowTimer: 0,
        freezeBoost: false,
        reward: 22,
        armored,
        boss: false,
        active: false,
      });
    }

    const shots: TowerShot[] = [];
    const shotGeo = new THREE.SphereGeometry(0.26, 12, 10);
    for (let i = 0; i < 32; i++) {
      const m = new THREE.Mesh(shotGeo, new THREE.MeshBasicMaterial({ color: 0xfbbf24 }));
      m.visible = false;
      scene.add(m);
      shots.push({
        mesh: m,
        x: 0,
        y: 2,
        z: 0,
        targetIdx: -1,
        damage: 15,
        slows: false,
        piercing: false,
        speed: 26,
        active: false,
      });
    }

    const particles = createParticlePool(scene, 140);

    const camera = new THREE.PerspectiveCamera(48, 1, 0.5, 480);
    camera.position.set(0, 29, 28);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.maxPolarAngle = Math.PI * 0.44;
    controls.minDistance = 16;
    controls.maxDistance = 48;

    const handleResize = () => studio.resize(mountEl.clientWidth, mountEl.clientHeight, camera);
    handleResize();
    const ro = new ResizeObserver(handleResize);
    ro.observe(mountEl);

    const segLens: number[] = [];
    let pathLen = 0;
    for (let i = 0; i < WAYPOINTS.length - 1; i++) {
      const d = Math.hypot(WAYPOINTS[i + 1][0] - WAYPOINTS[i][0], WAYPOINTS[i + 1][1] - WAYPOINTS[i][1]);
      segLens.push(d);
      pathLen += d;
    }

    const samplePath = (dist: number): [number, number, number] => {
      let rem = dist;
      for (let i = 0; i < segLens.length; i++) {
        if (rem <= segLens[i] || i === segLens.length - 1) {
          const frac = THREE.MathUtils.clamp(rem / segLens[i], 0, 1);
          const x = THREE.MathUtils.lerp(WAYPOINTS[i][0], WAYPOINTS[i + 1][0], frac);
          const z = THREE.MathUtils.lerp(WAYPOINTS[i][1], WAYPOINTS[i + 1][1], frac);
          const ang = Math.atan2(WAYPOINTS[i + 1][0] - WAYPOINTS[i][0], WAYPOINTS[i + 1][1] - WAYPOINTS[i][1]);
          return [x, z, ang];
        }
        rem -= segLens[i];
      }
      return [WAYPOINTS[0][0], WAYPOINTS[0][1], 0];
    };

    let gold = 200;
    let lives = 15;
    let wave = 1;
    const totalWaves = 7;
    let score = 0;
    let waveQueue = 0;
    let bossPending = false;
    let spawnTimer = 0;
    let waveBreak = 3.0;
    let meteorCd = 0;
    let freezeCd = 0;
    let meteorWaveTimer = 0;
    let hudTimer = 0;
    let ended = false;
    let lastBossMusic = false;
    let hoveredPadId = -1;

    const showPadRange = (p: PadSlot) => {
      const tool = selectedToolRef.current;
      const previewType: TowerType = p.type ?? (tool === 'sell' ? 'cannon' : tool);
      const previewLevel = p.type ? p.level : 1;
      const r = getTowerRange(previewType, previewLevel);
      rangeRing.position.set(p.x, 0.28, p.z);
      rangeRing.scale.setScalar(r);
      rangeRingMat.color.setHex(
        tool === 'sell' && p.type
          ? 0xef4444
          : previewType === 'cannon'
          ? 0xf59e0b
          : previewType === 'frost'
          ? 0x38bdf8
          : previewType === 'tesla'
          ? 0xa855f7
          : 0xf43f5e
      );
      rangeRing.visible = true;
    };

    const buildOnPad = (padId: number) => {
      const p = pads[padId];
      if (!p) return;
      const tool = selectedToolRef.current;

      if (tool === 'sell') {
        if (!p.type) {
          setHud((h) => ({ ...h, hint: 'Select a built tower pad to sell (+70% refund)' }));
          return;
        }
        const refund = Math.round(getTowerInvestment(p.type, p.level) * 0.7);
        gold += refund;
        if (p.towerGroup) scene.remove(p.towerGroup);
        p.towerGroup = null;
        const soldName = p.type.toUpperCase();
        p.type = null;
        p.level = 0;
        rangeRing.visible = false;
        particles.spawn(p.x, 1.2, p.z, (Math.random() - 0.5) * 4, 5, (Math.random() - 0.5) * 4, 0x34d399, 0.9, 0.4);
        soundEngine.play('collect');
        triggerGamepadRumble('light');
        setHud((h) => ({ ...h, gold, hint: `Sold ${soldName} for +${refund}g` }));
        return;
      }

      if (!p.type) {
        const chosen = tool;
        const cost = TOWER_COST[chosen];
        if (gold < cost) {
          setHud((h) => ({ ...h, hint: `Need ${cost}g for ${chosen} tower` }));
          soundEngine.play('hit');
          return;
        }
        gold -= cost;
        p.type = chosen;
        p.level = 1;
        p.towerGroup = buildTurretMesh(chosen, 1);
        p.towerGroup.position.set(p.x, 0.3, p.z);
        scene.add(p.towerGroup);
        soundEngine.play('collect');
        triggerGamepadRumble('light');
        showPadRange(p);
        setHud((h) => ({ ...h, gold, hint: `Built ${chosen.toUpperCase()} Lv.1` }));
      } else if (p.level < 3) {
        const upgCost = Math.round(TOWER_COST[p.type] * (0.85 * p.level));
        if (gold < upgCost) {
          setHud((h) => ({ ...h, hint: `Need ${upgCost}g to upgrade Lv.${p.level + 1}` }));
          soundEngine.play('hit');
          return;
        }
        gold -= upgCost;
        p.level++;
        if (p.towerGroup) scene.remove(p.towerGroup);
        p.towerGroup = buildTurretMesh(p.type, p.level);
        p.towerGroup.position.set(p.x, 0.3, p.z);
        p.towerGroup.scale.setScalar(1 + (p.level - 1) * 0.12);
        scene.add(p.towerGroup);
        soundEngine.play('win');
        triggerGamepadRumble('boost');
        showPadRange(p);
        setHud((h) => ({ ...h, gold, hint: `Upgraded ${p.type?.toUpperCase()} to Lv.${p.level}` }));
      } else {
        showPadRange(p);
        setHud((h) => ({ ...h, hint: `${p.type?.toUpperCase()} is MAX Lv.3 (use Sell to swap)` }));
      }
    };

    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let downPos = { x: 0, y: 0 };
    const onPointerDown = (e: PointerEvent) => {
      downPos = { x: e.clientX, y: e.clientY };
    };
    const onPointerMove = (e: PointerEvent) => {
      if (phaseRef.current !== 'active') return;
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(pads.map((p) => p.padMesh), false);
      if (hits.length > 0) {
        const padId = hits[0].object.userData.padId as number;
        hoveredPadId = padId;
        showPadRange(pads[padId]);
      } else if (hoveredPadId !== -1) {
        hoveredPadId = -1;
        rangeRing.visible = false;
      }
    };
    const onPointerUp = (e: PointerEvent) => {
      if (phaseRef.current !== 'active') return;
      if ((e.target as HTMLElement)?.closest('button')) return;
      if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 8) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(pads.map((p) => p.padMesh), false);
      if (hits.length > 0) {
        const padId = hits[0].object.userData.padId as number;
        buildOnPad(padId);
      }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const startWave = (w: number) => {
      waveQueue = 5 + w * 2;
      bossPending = w === 5 || w === 7;
      spawnTimer = 0.2;
    };

    triggerNextWaveRef.current = () => {
      if (waveBreak > 0 && waveBreak < 900 && waveQueue === 0 && !ended) {
        waveBreak = 0;
        gold += 20;
        soundEngine.play('collect');
        triggerGamepadRumble('light');
        if (wave === 1 && score === 0) {
          startWave(1);
        } else if (wave < totalWaves) {
          wave++;
          score += 180;
          startWave(wave);
        }
        waveBreak = 999;
        setHud((h) => ({ ...h, gold, canCallWave: false, hint: `Wave ${wave} summoned early (+20g)` }));
      }
    };

    triggerMeteorRef.current = () => {
      if (phaseRef.current !== 'active' || ended) return;
      if (meteorCd > 0) {
        setHud((h) => ({ ...h, hint: `Meteor Strike recharging (${Math.ceil(meteorCd)}s)` }));
        return;
      }
      if (gold < 60) {
        soundEngine.play('hit');
        setHud((h) => ({ ...h, hint: 'Need 60g for Meteor Strike' }));
        return;
      }
      let targetCreeper: Creeper | null = null;
      for (const c of creepers) {
        if (c.active && (!targetCreeper || c.t > targetCreeper.t)) targetCreeper = c;
      }
      if (!targetCreeper) {
        setHud((h) => ({ ...h, hint: 'No active raiders in the field for Meteor Strike' }));
        return;
      }
      gold -= 60;
      meteorCd = 12;
      const mx = targetCreeper.mesh.position.x;
      const mz = targetCreeper.mesh.position.z;
      meteorRing.position.set(mx, 0.45, mz);
      meteorRing.scale.setScalar(1.2);
      meteorWaveTimer = 0.55;
      meteorRing.visible = true;

      let hits = 0;
      for (const c of creepers) {
        if (!c.active) continue;
        const d = Math.hypot(c.mesh.position.x - mx, c.mesh.position.z - mz);
        if (d <= 7.8) {
          c.hp -= c.boss ? 85 : 105;
          hits++;
          particles.spawn(c.mesh.position.x, 1.4, c.mesh.position.z, (Math.random() - 0.5) * 8, 7, (Math.random() - 0.5) * 8, 0xf97316, 1.0, 0.45);
          if (c.hp <= 0) {
            c.active = false;
            c.mesh.visible = false;
            gold += c.reward;
            score += c.reward * 5;
          }
        }
      }
      for (let i = 0; i < 16; i++) {
        const ang = (i / 16) * Math.PI * 2;
        particles.spawn(mx, 1.1, mz, Math.cos(ang) * 7, 5 + Math.random() * 4, Math.sin(ang) * 7, 0xfbbf24, 1.1, 0.5);
      }
      soundEngine.play('hit');
      triggerGamepadRumble('explosion');
      setHud((h) => ({ ...h, gold, meteorCd: 12, hint: `Meteor Strike hit ${hits} raiders!` }));
    };

    triggerFreezeRef.current = () => {
      if (phaseRef.current !== 'active' || ended) return;
      if (freezeCd > 0) {
        setHud((h) => ({ ...h, hint: `Chrono Freeze recharging (${Math.ceil(freezeCd)}s)` }));
        return;
      }
      if (gold < 45) {
        soundEngine.play('hit');
        setHud((h) => ({ ...h, hint: 'Need 45g for Chrono Freeze' }));
        return;
      }
      gold -= 45;
      freezeCd = 14;
      let chilled = 0;
      for (const c of creepers) {
        if (!c.active) continue;
        c.slowTimer = Math.max(c.slowTimer, 5.0);
        c.freezeBoost = true;
        chilled++;
        particles.spawn(c.mesh.position.x, 1.2, c.mesh.position.z, (Math.random() - 0.5) * 3, 4, (Math.random() - 0.5) * 3, 0x38bdf8, 0.9, 0.5);
      }
      soundEngine.play('win');
      triggerGamepadRumble('boost');
      setHud((h) => ({ ...h, gold, freezeCd: 14, hint: `Chrono Freeze chilled ${chilled} raiders for 5s!` }));
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (phaseRef.current !== 'active') return;
      const k = e.key.toLowerCase();
      if (k === 'q') triggerMeteorRef.current();
      else if (k === 'e') triggerFreezeRef.current();
      else if (k === '1') setSelectedTool('cannon');
      else if (k === '2') setSelectedTool('frost');
      else if (k === '3') setSelectedTool('tesla');
      else if (k === '4') setSelectedTool('railgun');
      else if (k === 'x') setSelectedTool('sell');
    };
    window.addEventListener('keydown', onKeyDown);

    const resetRun = () => {
      gold = 200;
      lives = 15;
      wave = 1;
      score = 0;
      waveQueue = 0;
      bossPending = false;
      waveBreak = 1.5;
      meteorCd = 0;
      freezeCd = 0;
      meteorWaveTimer = 0;
      ended = false;
      lastBossMusic = false;
      rangeRing.visible = false;
      meteorRing.visible = false;
      particles.reset();
      for (const p of pads) {
        if (p.towerGroup) scene.remove(p.towerGroup);
        p.towerGroup = null;
        p.type = null;
        p.level = 0;
      }
      for (const c of creepers) {
        c.active = false;
        c.boss = false;
        c.freezeBoost = false;
        c.mesh.visible = false;
        const crown = c.mesh.getObjectByName('warlordCrown');
        if (crown) crown.visible = false;
      }
      for (const s of shots) {
        s.active = false;
        s.mesh.visible = false;
      }
      setHud({
        gold: 200,
        lives: 15,
        wave: 1,
        score: 0,
        totalWaves,
        canCallWave: false,
        meteorCd: 0,
        freezeCd: 0,
        warlordHp: 0,
        warlordMaxHp: 0,
        hint: 'Click any stone pad to build, upgrade, or hover for range',
      });
    };
    resetRun();

    const finishRun = (won: boolean) => {
      if (ended) return;
      ended = true;
      soundEngine.setMusicState('strategy', 0.45);
      const baseScore = score + gold * 2 + lives * 50;
      const finalScore = isMaster ? Math.round(baseScore * 1.25) : Math.round(baseScore);
      onSessionEndRef.current({
        score: finalScore,
        won,
        summaryLabel: `${isMaster ? 'Ember Siege · ' : ''}${
          won ? `Citadel defended through all ${totalWaves} waves!` : `Citadel breached on Wave ${wave}`
        }`,
        metrics: [
          { label: 'Score', value: finalScore.toLocaleString() },
          { label: 'Wave', value: `${Math.min(wave, totalWaves)}/${totalWaves}` },
          { label: 'Lives Left', value: `${Math.max(0, lives)}` },
        ],
      });
    };

    let tempoScale = getActiveModifierTempoScale();
    const unsubTempo = subscribeProgression((next) => {
      tempoScale = getActiveModifierTempoScale(next);
    });

    const stopLoop = studio.startLoop((rawDt, elapsed) => {
      updateShaderTime(skyDome.material, elapsed);
      updateShaderTime(moatMat, elapsed);
      keepCrystal.rotation.y = elapsed * 1.4;
      controls.update();

      if (phaseRef.current !== 'active') {
        studio.render(camera);
        return;
      }

      const dt = Math.min(0.065, rawDt * tempoScale);

      if (meteorCd > 0) meteorCd = Math.max(0, meteorCd - dt);
      if (freezeCd > 0) freezeCd = Math.max(0, freezeCd - dt);
      if (meteorWaveTimer > 0) {
        meteorWaveTimer = Math.max(0, meteorWaveTimer - dt);
        const p = 1 - meteorWaveTimer / 0.55;
        meteorRing.scale.setScalar(1.2 + p * 7.2);
        meteorRingMat.opacity = (1 - p) * 0.85;
        if (meteorWaveTimer === 0) meteorRing.visible = false;
      }

      let activeCreepers = 0;
      let warlordHp = 0;
      let warlordMaxHp = 0;
      for (const c of creepers) {
        if (c.active) {
          activeCreepers++;
          if (c.boss) {
            warlordHp = c.hp;
            warlordMaxHp = c.maxHp;
          }
        }
      }

      const bossOnField = warlordHp > 0;
      if (bossOnField !== lastBossMusic) {
        lastBossMusic = bossOnField;
        soundEngine.setMusicState(bossOnField ? 'boss' : 'strategy', bossOnField ? 0.92 : 0.55);
      }

      if (waveQueue > 0) {
        spawnTimer -= dt;
        if (spawnTimer <= 0) {
          for (const c of creepers) {
            if (!c.active) {
              const isWarlord = bossPending && waveQueue === 1;
              if (isWarlord) bossPending = false;
              c.active = true;
              c.boss = isWarlord;
              c.t = 0;
              c.slowTimer = 0;
              c.freezeBoost = false;
              const hpScale = 45 + wave * 28;
              c.maxHp = isWarlord ? hpScale * 4.2 : c.armored ? hpScale * 1.7 : hpScale;
              c.hp = c.maxHp;
              c.speed = isWarlord ? 3.0 + wave * 0.14 : (c.armored ? 3.5 : 4.8) + wave * 0.2;
              c.reward = isWarlord ? 120 : c.armored ? 28 : 18;
              const crown = c.mesh.getObjectByName('warlordCrown');
              if (crown) crown.visible = isWarlord;
              c.mesh.visible = true;
              waveQueue--;
              spawnTimer = Math.max(0.55, 1.25 - wave * 0.08);
              break;
            }
          }
        }
      } else if (activeCreepers === 0) {
        if (wave >= totalWaves && score > 0) {
          finishRun(true);
        } else {
          waveBreak -= dt;
          if (waveBreak <= 0) {
            if (wave === 1 && score === 0) {
              startWave(1);
              waveBreak = 999;
            } else {
              wave++;
              gold += 45;
              score += 200;
              soundEngine.play('win');
              triggerGamepadRumble('light');
              startWave(wave);
              waveBreak = 999;
            }
          }
        }
      } else {
        waveBreak = 3.5;
      }

      for (const c of creepers) {
        if (!c.active) continue;
        c.slowTimer = Math.max(0, c.slowTimer - dt);
        if (c.slowTimer === 0) c.freezeBoost = false;
        const slowMul = c.slowTimer > 0 ? (c.freezeBoost ? 0.34 : 0.5) : 1;
        const curSpd = c.speed * (c.boss ? Math.max(0.52, slowMul) : slowMul);
        c.t += curSpd * dt;
        if (c.t >= pathLen) {
          c.active = false;
          c.mesh.visible = false;
          const crown = c.mesh.getObjectByName('warlordCrown');
          if (crown) crown.visible = false;
          lives = Math.max(0, lives - (c.boss ? 5 : c.armored ? 2 : 1));
          soundEngine.play('hit');
          triggerGamepadRumble('damage');
          if (lives <= 0) finishRun(false);
          continue;
        }
        const [cx, cz, ang] = samplePath(c.t);
        c.mesh.position.set(cx, 0.14, cz);
        c.mesh.rotation.y = ang;
        const baseScale = c.boss ? 1.48 : 1;
        const hpRatio = THREE.MathUtils.clamp(c.hp / c.maxHp, 0.35, 1) * baseScale;
        c.mesh.scale.set(baseScale, hpRatio, baseScale);
      }

      for (const p of pads) {
        if (!p.type || !p.towerGroup) continue;
        const head = p.towerGroup.getObjectByName('head');
        if (head && p.type === 'frost') head.rotation.y += dt * 1.8;

        p.cooldown -= dt;
        const range = getTowerRange(p.type, p.level);

        let bestIdx = -1;
        let bestProgress = -1;
        for (let ci = 0; ci < creepers.length; ci++) {
          const c = creepers[ci];
          if (!c.active) continue;
          const d = Math.hypot(c.mesh.position.x - p.x, c.mesh.position.z - p.z);
          if (d <= range && c.t > bestProgress) {
            bestProgress = c.t;
            bestIdx = ci;
          }
        }

        if (bestIdx >= 0) {
          const target = creepers[bestIdx];
          if (head && (p.type === 'cannon' || p.type === 'railgun')) {
            head.rotation.y = Math.atan2(target.mesh.position.x - p.x, target.mesh.position.z - p.z);
          }
          if (p.cooldown <= 0) {
            p.cooldown =
              p.type === 'cannon'
                ? 0.85
                : p.type === 'frost'
                ? 1.05
                : p.type === 'tesla'
                ? 0.42
                : 1.52;
            for (const s of shots) {
              if (!s.active) {
                s.active = true;
                s.x = p.x;
                s.y = p.type === 'railgun' ? 2.4 : 2.1;
                s.z = p.z;
                s.targetIdx = bestIdx;
                const baseDmg =
                  p.type === 'cannon' ? 32 : p.type === 'frost' ? 18 : p.type === 'tesla' ? 22 : 70;
                s.damage = baseDmg * (1 + (p.level - 1) * 0.58);
                s.slows = p.type === 'frost';
                s.piercing = p.type === 'railgun';
                s.speed = p.type === 'railgun' ? 54 : p.type === 'tesla' ? 36 : 24;
                (s.mesh.material as THREE.MeshBasicMaterial).color.setHex(
                  p.type === 'cannon'
                    ? 0xfbbf24
                    : p.type === 'frost'
                    ? 0x38bdf8
                    : p.type === 'tesla'
                    ? 0xc084fc
                    : 0xf43f5e
                );
                s.mesh.scale.setScalar(p.type === 'railgun' ? 1.25 : 1);
                s.mesh.position.set(s.x, s.y, s.z);
                s.mesh.visible = true;
                break;
              }
            }
          }
        }
      }

      for (const s of shots) {
        if (!s.active) continue;
        const target = creepers[s.targetIdx];
        if (!target || !target.active) {
          s.active = false;
          s.mesh.visible = false;
          continue;
        }
        const tx = target.mesh.position.x;
        const ty = 1.0;
        const tz = target.mesh.position.z;
        const dx = tx - s.x;
        const dy = ty - s.y;
        const dz = tz - s.z;
        const dist = Math.hypot(dx, dy, dz);
        if (dist < 0.85) {
          s.active = false;
          s.mesh.visible = false;
          const armorBonus = s.piercing && (target.armored || target.boss) ? 1.35 : 1;
          target.hp -= s.damage * armorBonus;
          if (s.slows) target.slowTimer = Math.max(target.slowTimer, 2.4);
          particles.spawn(
            tx,
            1.0,
            tz,
            (Math.random() - 0.5) * 6,
            4,
            (Math.random() - 0.5) * 6,
            s.piercing ? 0xf43f5e : 0xfbbf24,
            0.75,
            0.3
          );
          if (target.hp <= 0) {
            const wasBoss = target.boss;
            target.active = false;
            target.boss = false;
            target.mesh.visible = false;
            const crown = target.mesh.getObjectByName('warlordCrown');
            if (crown) crown.visible = false;
            gold += target.reward;
            score += target.reward * 5;
            soundEngine.play(wasBoss ? 'win' : 'collect');
            if (wasBoss) triggerGamepadRumble('explosion');
          }
        } else {
          s.x += (dx / dist) * s.speed * dt;
          s.y += (dy / dist) * s.speed * dt;
          s.z += (dz / dist) * s.speed * dt;
          s.mesh.position.set(s.x, s.y, s.z);
        }
      }

      particles.update(dt, -10);

      hudTimer += dt;
      if (hudTimer >= 0.1) {
        hudTimer = 0;
        const canCallWave = waveBreak > 0 && waveBreak < 900 && waveQueue === 0 && activeCreepers === 0 && wave < totalWaves;
        setHud((prev) => ({
          ...prev,
          gold,
          lives,
          wave: Math.min(wave, totalWaves),
          score: Math.round(score),
          canCallWave,
          meteorCd: Math.ceil(meteorCd),
          freezeCd: Math.ceil(freezeCd),
          warlordHp: Math.max(0, Math.round(warlordHp)),
          warlordMaxHp: Math.round(warlordMaxHp),
        }));
      }

      studio.render(camera);
    });

    return () => {
      unsubTempo();
      stopLoop();
      ro.disconnect();
      controls.dispose();
      window.removeEventListener('keydown', onKeyDown);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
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
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Gold</div>
                <div className="font-mono text-base font-bold text-amber-400 tabular-nums">{hud.gold}g</div>
              </div>
              <div className="bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Citadel</div>
                <div className="font-mono text-base font-bold text-emerald-400 tabular-nums">{hud.lives} HP</div>
              </div>
              <div className="bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Wave</div>
                <div className="font-mono text-base font-bold text-white tabular-nums">
                  {hud.wave}/{hud.totalWaves}
                </div>
              </div>
            </div>
            <StagePackBar
              defaultLabel="Highland Keep"
              masterLabel="Ember Siege"
              activePack={packId}
              unlocked={masterUnlocked}
              unlockPts={500}
              masterAccentClass="bg-orange-400 text-[#0A0D13]"
              onSelect={setPackId}
            />
          </div>

          {hud.warlordMaxHp > 0 && (
            <div className="fixed top-16 left-1/2 -translate-x-1/2 z-10 pointer-events-none w-64 sm:w-80 bg-[#0E131D]/92 border border-rose-400/40 rounded-lg px-3 py-1.5">
              <div className="flex items-center justify-between text-[10px] uppercase tracking-wider font-bold text-rose-300 mb-1">
                <span>Siege Warlord</span>
                <span className="font-mono tabular-nums">{hud.warlordHp}/{hud.warlordMaxHp}</span>
              </div>
              <div className="h-2 rounded bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-rose-500 transition-all duration-100"
                  style={{ width: `${Math.max(4, Math.round((hud.warlordHp / hud.warlordMaxHp) * 100))}%` }}
                />
              </div>
            </div>
          )}

          {/* Unified Bottom HUD Dock: Commander Abilities + Tower Selection */}
          <div className="fixed bottom-3 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center gap-2 max-w-[96vw]">
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => triggerMeteorRef.current()}
                disabled={hud.meteorCd > 0 || hud.gold < 60}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                  hud.meteorCd > 0 || hud.gold < 60
                    ? 'bg-[#0E131D]/90 text-slate-500 border-white/10 cursor-not-allowed'
                    : 'bg-orange-500 hover:bg-orange-400 text-[#0A0D13] border-orange-300'
                }`}
              >
                Meteor [Q] {hud.meteorCd > 0 ? `(${hud.meteorCd}s)` : '· 60g'}
              </button>
              <button
                type="button"
                onClick={() => triggerFreezeRef.current()}
                disabled={hud.freezeCd > 0 || hud.gold < 45}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                  hud.freezeCd > 0 || hud.gold < 45
                    ? 'bg-[#0E131D]/90 text-slate-500 border-white/10 cursor-not-allowed'
                    : 'bg-sky-500 hover:bg-sky-400 text-[#0A0D13] border-sky-300'
                }`}
              >
                Freeze [E] {hud.freezeCd > 0 ? `(${hud.freezeCd}s)` : '· 45g'}
              </button>
              {hud.canCallWave && (
                <button
                  type="button"
                  onClick={() => triggerNextWaveRef.current()}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-[#0A0D13] border border-emerald-300 cursor-pointer"
                >
                  Next Wave (+20g)
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-1.5 bg-[#0E131D]/95 border border-white/15 rounded-xl px-2.5 py-2">
              {(['cannon', 'frost', 'tesla', 'railgun'] as TowerType[]).map((t) => {
                const active = selectedTool === t;
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setSelectedTool(t)}
                    className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold capitalize cursor-pointer ${
                      active ? 'studio-accent-btn' : 'bg-[#182030] text-slate-200 hover:bg-[#232e44]'
                    }`}
                  >
                    {t} ({TOWER_COST[t]}g)
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setSelectedTool('sell')}
                className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                  selectedTool === 'sell'
                    ? 'bg-rose-500 text-white'
                    : 'bg-[#182030] text-rose-300 hover:bg-[#2a1b24]'
                }`}
              >
                Sell (+70%)
              </button>
              <span className="hidden xl:inline text-xs text-slate-400 px-2">{hud.hint}</span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
