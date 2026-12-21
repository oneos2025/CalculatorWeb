import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { soundEngine } from '../../utils/audio';
import { getGamepadInput } from '../../utils/gamepad';
import {
  getActiveModifierTempoScale,
  loadProgression,
  subscribeProgression,
} from '../../utils/progression';
import { StagePackBar } from '../StagePackBar';
import {
  addThreePointLighting,
  createMetalPBRTextures,
  createParticlePool,
  createRockPBRTextures,
  createSkyGradientDome,
  PBRTextureSet,
} from '../../utils/threeMaterials';
import {
  addAtmosphericSkyElements,
  createAirfoilWingGeometry,
  createAnimatedWaterMaterial,
  createConiferTreeGroup,
  createMountainRing,
  createSculptedBoulderGeometry,
  createThrusterPlume,
  updateShaderTime,
} from '../../utils/threePrimitives';
import { createStudioScene } from '../../utils/threeSetup';
import { RunOutcome, ShellPhase } from '../ModuleShell';

interface SkyAce3DProps {
  phase: ShellPhase;
  runId: number;
  touchControls: boolean;
  onSessionEnd: (outcome: RunOutcome) => void;
}

interface Bandit {
  mesh: THREE.Group;
  prop: THREE.Object3D;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  hp: number;
  maxHp: number;
  fireCd: number;
  phaseOffset: number;
  active: boolean;
}

interface SkyRing {
  mesh: THREE.Group;
  x: number;
  y: number;
  z: number;
  collected: boolean;
  spin: number;
}

interface Bolt {
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  fromPlayer: boolean;
  life: number;
  active: boolean;
}

function buildBiplaneModel(
  fuselageColor: number,
  wingColor: number,
  metalPbr: PBRTextureSet,
  withBoostPlume = false
): { group: THREE.Group; prop: THREE.Group; boostPlume?: THREE.Group } {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: fuselageColor,
    map: metalPbr.map,
    normalMap: metalPbr.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: metalPbr.roughnessMap,
    roughness: 0.3,
    metalness: 0.62,
    clearcoat: 0.78,
    clearcoatRoughness: 0.14,
  });
  const wingMat = new THREE.MeshPhysicalMaterial({
    color: wingColor,
    normalMap: metalPbr.normalMap,
    normalScale: new THREE.Vector2(0.32, 0.32),
    roughness: 0.34,
    metalness: 0.25,
    clearcoat: 0.6,
  });
  const darkMetal = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.35,
    metalness: 0.88,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.16,
    metalness: 0.94,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x8ad8ff,
    roughness: 0.06,
    metalness: 0.15,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.82,
  });
  const leatherMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.75 });

  // Sculpted tapered LatheGeometry fuselage from radial cowling to tailcone
  const fuseProfile = [
    new THREE.Vector2(0.0, -1.78),
    new THREE.Vector2(0.42, -1.72),
    new THREE.Vector2(0.56, -1.42),
    new THREE.Vector2(0.58, -0.75),
    new THREE.Vector2(0.54, 0.15),
    new THREE.Vector2(0.4, 1.05),
    new THREE.Vector2(0.24, 1.85),
    new THREE.Vector2(0.08, 2.58),
    new THREE.Vector2(0.0, 2.66),
  ];
  const fuseGeo = new THREE.LatheGeometry(fuseProfile, 24);
  fuseGeo.rotateX(Math.PI * 0.5);
  const fuselage = new THREE.Mesh(fuseGeo, bodyMat);
  fuselage.scale.set(0.92, 1.0, 1.0);
  fuselage.castShadow = true;
  group.add(fuselage);

  // Dorsal racing stripe along upper fuselage
  const stripe = new THREE.Mesh(
    new THREE.BoxGeometry(0.2, 0.05, 2.4),
    new THREE.MeshStandardMaterial({ color: wingColor, roughness: 0.3, metalness: 0.3 })
  );
  stripe.position.set(0, 0.53, -0.5);
  group.add(stripe);

  // Radial engine cowling ring & 7 radial cylinders + twin exhaust headers
  const cowlRing = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.11, 12, 24), darkMetal);
  cowlRing.position.set(0, 0, -1.58);
  group.add(cowlRing);

  const cylGeo = new THREE.CylinderGeometry(0.08, 0.09, 0.28, 10);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const cyl = new THREE.Mesh(cylGeo, chromeMat);
    cyl.position.set(Math.cos(a) * 0.34, Math.sin(a) * 0.34, -1.62);
    cyl.rotation.z = a - Math.PI * 0.5;
    group.add(cyl);
  }
  const exhaustGeo = new THREE.CylinderGeometry(0.045, 0.055, 0.95, 8);
  exhaustGeo.rotateX(Math.PI * 0.5);
  for (const side of [-1, 1]) {
    const ex = new THREE.Mesh(exhaustGeo, darkMetal);
    ex.position.set(side * 0.48, -0.14, -1.1);
    group.add(ex);
  }

  // Sculpted open-cockpit rim, aviator helmet, goggles & windscreen
  const cockpitRim = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.055, 10, 22), leatherMat);
  cockpitRim.rotation.x = Math.PI * 0.5;
  cockpitRim.scale.set(0.9, 1.35, 1);
  cockpitRim.position.set(0, 0.5, 0.15);
  const pilotHead = new THREE.Mesh(new THREE.SphereGeometry(0.18, 14, 12), leatherMat);
  pilotHead.position.set(0, 0.64, 0.22);
  const goggles = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.08, 0.14),
    new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 0.45, roughness: 0.15 })
  );
  goggles.position.set(0, 0.67, 0.1);
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.33, 18, 12), glassMat);
  canopy.scale.set(0.84, 0.7, 1.45);
  canopy.position.set(0, 0.52, 0.06);
  group.add(cockpitRim, pilotHead, goggles, canopy);

  // Cambered airfoil upper & lower wings
  const upperWingGeo = createAirfoilWingGeometry(5.9, 1.12, 0.78, 0.22, -0.22);
  upperWingGeo.rotateY(Math.PI * 0.5);
  const upperWing = new THREE.Mesh(upperWingGeo, wingMat);
  upperWing.position.set(0, 0.74, -0.35);
  upperWing.castShadow = true;
  group.add(upperWing);

  const lowerWingGeo = createAirfoilWingGeometry(4.85, 0.96, 0.68, 0.19, -0.15);
  lowerWingGeo.rotateY(Math.PI * 0.5);
  const lowerWing = new THREE.Mesh(lowerWingGeo, wingMat);
  lowerWing.position.set(0, -0.22, -0.2);
  lowerWing.castShadow = true;
  group.add(lowerWing);

  // Wingtip roundels + port/starboard navigation lights
  const roundelMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 });
  const centerStarMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.35 });
  const roundelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.04, 18);
  const starDotGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.05, 16);
  for (const side of [-1, 1]) {
    const roundel = new THREE.Mesh(roundelGeo, roundelMat);
    roundel.position.set(side * 2.15, 0.87, -0.32);
    const starDot = new THREE.Mesh(starDotGeo, centerStarMat);
    starDot.position.set(side * 2.15, 0.875, -0.32);
    const navLight = new THREE.Mesh(
      new THREE.SphereGeometry(0.08, 10, 8),
      new THREE.MeshBasicMaterial({ color: side < 0 ? 0xef4444 : 0x22c55e })
    );
    navLight.position.set(side * 2.95, 0.92, -0.15);
    group.add(roundel, starDot, navLight);
  }

  // Interplane N-struts & diagonal tension bracing wires
  const strutGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.98, 8);
  const strutOffsets: [number, number][] = [
    [-1.72, -0.28],
    [1.72, -0.28],
    [-0.58, -0.32],
    [0.58, -0.32],
  ];
  for (const [sx, sz] of strutOffsets) {
    const strut = new THREE.Mesh(strutGeo, darkMetal);
    strut.position.set(sx, 0.26, sz);
    group.add(strut);
  }
  const wireGeo = new THREE.CylinderGeometry(0.012, 0.012, 1.48, 6);
  for (const side of [-1, 1]) {
    const w = new THREE.Mesh(wireGeo, chromeMat);
    w.position.set(side * 1.15, 0.26, -0.3);
    w.rotation.z = side * 0.84;
    group.add(w);
  }

  // Fixed landing gear V-struts + spatted wheels
  const wheelGeo = new THREE.TorusGeometry(0.22, 0.08, 12, 20);
  wheelGeo.rotateY(Math.PI * 0.5);
  const legGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.72, 8);
  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(legGeo, darkMetal);
    leg.position.set(side * 0.52, -0.58, -0.62);
    leg.rotation.z = side * 0.26;
    const wheel = new THREE.Mesh(wheelGeo, darkMetal);
    wheel.position.set(side * 0.62, -0.92, -0.62);
    group.add(leg, wheel);
  }

  // Sculpted airfoil horizontal tailplane & tapered vertical rudder fin
  const hStabGeo = createAirfoilWingGeometry(2.25, 0.68, 0.36, 0.12, -0.18);
  hStabGeo.rotateY(Math.PI * 0.5);
  const hStab = new THREE.Mesh(hStabGeo, wingMat);
  hStab.position.set(0, 0.14, 2.24);
  group.add(hStab);

  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0);
  finShape.lineTo(0.85, 0);
  finShape.quadraticCurveTo(0.95, 0.68, 0.56, 0.94);
  finShape.quadraticCurveTo(0.18, 0.92, 0, 0.22);
  finShape.closePath();
  const finGeo = new THREE.ExtrudeGeometry(finShape, {
    depth: 0.07,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.02,
    bevelSegments: 2,
  });
  finGeo.rotateY(-Math.PI * 0.5);
  finGeo.translate(0.035, 0.12, 1.78);
  const vFin = new THREE.Mesh(finGeo, wingMat);
  group.add(vFin);

  // Twin cowled wing machine guns
  const gunGeo = new THREE.CylinderGeometry(0.045, 0.055, 0.78, 10);
  for (const side of [-1, 1]) {
    const gun = new THREE.Mesh(gunGeo, darkMetal);
    gun.rotation.x = Math.PI / 2;
    gun.position.set(side * 1.1, -0.12, -0.82);
    group.add(gun);
  }

  // Sculpted 3-blade twisted propeller + translucent spin blur disc
  const prop = new THREE.Group();
  prop.position.set(0, 0, -1.84);
  const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.44, 18), chromeMat);
  spinner.rotation.x = -Math.PI / 2;
  prop.add(spinner);

  const blurDisc = new THREE.Mesh(
    new THREE.CircleGeometry(0.92, 24),
    new THREE.MeshBasicMaterial({ color: 0xfef3c7, transparent: true, opacity: 0.14, side: THREE.DoubleSide })
  );
  blurDisc.position.z = -0.02;
  prop.add(blurDisc);

  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(0, 0.08);
  bladeShape.quadraticCurveTo(0.11, 0.42, 0.065, 0.84);
  bladeShape.quadraticCurveTo(0, 0.92, -0.05, 0.82);
  bladeShape.quadraticCurveTo(-0.08, 0.42, 0, 0.08);
  const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
    depth: 0.025,
    bevelEnabled: true,
    bevelThickness: 0.01,
    bevelSize: 0.01,
    bevelSegments: 1,
  });
  const bladeMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.25, metalness: 0.55 });
  for (let i = 0; i < 3; i++) {
    const bladeHolder = new THREE.Group();
    bladeHolder.rotation.z = (i * Math.PI * 2) / 3;
    const blade = new THREE.Mesh(bladeGeo, bladeMat);
    blade.rotation.y = 0.24;
    bladeHolder.add(blade);
    prop.add(bladeHolder);
  }
  group.add(prop);

  let boostPlume: THREE.Group | undefined;
  if (withBoostPlume) {
    boostPlume = createThrusterPlume(0x38bdf8, 0xfef08a, 0.2, 1.35);
    boostPlume.position.set(0, 0, 2.75);
    boostPlume.visible = false;
    group.add(boostPlume);
  }

  return { group, prop, boostPlume };
}

export function SkyAce3D({ phase, runId, touchControls, onSessionEnd }: SkyAce3DProps) {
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

  const [hud, setHud] = useState({
    score: 0,
    hull: 100,
    wave: 1,
    speed: 62,
    alt: 18,
    combo: 1,
    boost: 100,
    kills: 0,
  });

  const virtualInputRef = useRef({ steerX: 0, steerY: 0, fire: false, boost: false });

  useEffect(() => {
    return subscribeProgression((p) => setStudioXp(p.xp));
  }, []);

  useEffect(() => {
    const mountEl = mountRef.current;
    if (!mountEl) return;

    const isMaster = packRef.current === 'master' && loadProgression().xp >= 450;

    const studio = createStudioScene(mountEl, {
      backgroundColor: isMaster ? 0x09081e : 0x0b223d,
      fogColor: isMaster ? 0x2e1f4d : 0x99cbe8,
      fogExp2: isMaster ? 0.0042 : 0.0038,
      exposure: isMaster ? 1.2 : 1.14,
      envTheme: isMaster ? 'space' : 'coastal',
      bloom: { strength: isMaster ? 0.44 : 0.34, radius: 0.44, threshold: isMaster ? 0.82 : 0.86 },
    });
    const { scene, isSoftwareGl, maxAnisotropy } = studio;

    const skyDome = createSkyGradientDome(
      isMaster ? '#06071c' : '#0c2d54',
      isMaster ? '#4c1d95' : '#58a3db',
      isMaster ? '#f472b6' : '#f5cca0',
      {
        sunDir: isMaster ? [-0.47, 0.16, -0.867] : [-0.45, 0.32, -0.833],
        sunColor: isMaster ? 0xf9a8d4 : 0xfff3d4,
        cloudDensity: isMaster ? 0.48 : 0.72,
        starDensity: isMaster ? 0.72 : 0,
      }
    );
    scene.add(skyDome);
    addAtmosphericSkyElements(scene, {
      sunPos: isMaster ? [-95, 32, -175] : [-95, 68, -175],
      sunColor: isMaster ? 'rgba(249, 168, 212, 0.92)' : 'rgba(255, 243, 212, 0.92)',
      cloudCount: 10,
      cloudRadius: 178,
      cloudY: 46,
    });

    const rig = addThreePointLighting(scene, {
      keyColor: isMaster ? 0xe9d5ff : 0xffe4b8,
      keyIntensity: isMaster ? 1.95 : 2.55,
      keyPos: [40, 58, 25],
      hemiSky: isMaster ? 0x818cf8 : 0xb4deff,
      hemiGround: isMaster ? 0x1e1b4b : 0x164e63,
      hemiIntensity: isMaster ? 0.72 : 0.75,
      rimColor: isMaster ? 0x22d3ee : 0x38bdf8,
      rimIntensity: isMaster ? 1.15 : 0.92,
      shadowBounds: 56,
      castShadow: !isSoftwareGl,
    });

    const metalPbr = createMetalPBRTextures('#dde3ec', maxAnisotropy, 2, 2);
    const rockPbr = createRockPBRTextures([96, 105, 118], [58, 96, 62], maxAnisotropy, 3, 3);

    // Animated Fresnel & sea-foam ocean surface
    const oceanGeo = new THREE.PlaneGeometry(580, 580, 76, 76);
    oceanGeo.rotateX(-Math.PI / 2);
    const oceanMat = createAnimatedWaterMaterial({
      color: isMaster ? 0x1e1b4b : 0x0a5b8a,
      emissive: isMaster ? 0x312e81 : 0x052842,
      waveAmp: 0.36,
      waveFreq: 0.11,
      foamColor: isMaster ? 0xc4b5fd : 0xe6f7ff,
      skyReflectColor: 0x7dd3fc,
    });
    const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
    oceanMesh.position.y = 0;
    oceanMesh.receiveShadow = true;
    scene.add(oceanMesh);

    // Panoramic distant coastal mountain horizon ring
    const distantPeaks = createMountainRing({
      innerRadius: 168,
      outerRadius: 270,
      height: 36,
      seed: 4.2,
      baseColor: 0x334e68,
      midColor: 0x56738e,
      peakColor: 0xe2e8f0,
      snowLine: 0.68,
    });
    scene.add(distantPeaks);

    // High-detail sculpted geological basalt sea stacks with mossy crowns + shoreline surf rings + pine crowns
    const stackCount = 44;
    const stackGeo = createSculptedBoulderGeometry(6.6, 3, 11, {
      flattenBottom: true,
      squashY: 2.35,
      crag: 0.32,
      baseColor: 0x94a3b8,
      topColor: 0x65a30d,
      creviceColor: 0x334155,
    });
    const stackMat = new THREE.MeshStandardMaterial({
      map: rockPbr.map,
      normalMap: rockPbr.normalMap,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughnessMap: rockPbr.roughnessMap,
      vertexColors: true,
      roughness: 0.85,
      metalness: 0.08,
    });
    const stacks = new THREE.InstancedMesh(stackGeo, stackMat, stackCount);
    stacks.receiveShadow = true;
    stacks.castShadow = !isSoftwareGl;

    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4b321d, roughness: 0.9 });
    const pineMat = new THREE.MeshStandardMaterial({ color: 0x165b36, roughness: 0.78 });

    const dummy = new THREE.Object3D();
    const stackData: { x: number; z: number; rx: number; h: number }[] = [];
    for (let i = 0; i < stackCount; i++) {
      const angle = i * 2.39996;
      const radius = 28 + ((i * 19) % 145);
      const sx = Math.cos(angle) * radius;
      const sz = Math.sin(angle) * radius;
      const scaleXZ = 0.65 + ((i * 7) % 13) * 0.12;
      const scaleY = 0.45 + ((i * 11) % 15) * 0.1;
      dummy.position.set(sx, 7.2 * scaleY - 1.2, sz);
      dummy.rotation.set((i % 3) * 0.06, (i * 0.7) % Math.PI, 0);
      dummy.scale.set(scaleXZ, scaleY, scaleXZ);
      dummy.updateMatrix();
      stacks.setMatrixAt(i, dummy.matrix);

      stackData.push({ x: sx, z: sz, rx: 5.5 * scaleXZ, h: 24 * scaleY });

      // Crown selected sea stacks with coastal pines for scenic scale
      if (i % 4 === 0) {
        const tree = createConiferTreeGroup({
          trunkMat,
          foliageMat: pineMat,
          scale: 0.55 * scaleXZ,
        });
        tree.position.set(sx, 18.2 * scaleY, sz);
        scene.add(tree);
      }
    }
    stacks.instanceMatrix.needsUpdate = true;
    scene.add(stacks);

    // Scenic coastal lighthouse spire on landmark outer stack
    const lhGroup = new THREE.Group();
    lhGroup.position.set(-48, 8.5, -52);
    const lhBody = new THREE.Mesh(
      new THREE.CylinderGeometry(1.1, 1.85, 11.5, 18),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.55 })
    );
    lhBody.position.y = 5.75;
    const lhBand = new THREE.Mesh(
      new THREE.CylinderGeometry(1.38, 1.56, 2.8, 18),
      new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.5 })
    );
    lhBand.position.y = 6.2;
    const lhLamp = new THREE.Mesh(
      new THREE.SphereGeometry(0.95, 14, 12),
      new THREE.MeshBasicMaterial({ color: 0xfef08a })
    );
    lhLamp.position.y = 12.1;
    const lhRoof = new THREE.Mesh(
      new THREE.ConeGeometry(1.35, 1.6, 18),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.65 })
    );
    lhRoof.position.y = 13.4;
    lhGroup.add(lhBody, lhBand, lhLamp, lhRoof);
    scene.add(lhGroup);

    // Player aircraft
    const playerModel = buildBiplaneModel(0xe2e8f0, 0xdc2626, metalPbr, true);
    scene.add(playerModel.group);

    const particles = createParticlePool(scene, 140);

    // Bandits pool (8 max)
    const bandits: Bandit[] = [];
    for (let i = 0; i < 8; i++) {
      const bm = buildBiplaneModel(0x475569, 0xf59e0b, metalPbr);
      bm.group.visible = false;
      scene.add(bm.group);
      bandits.push({
        mesh: bm.group,
        prop: bm.prop,
        x: 0,
        y: 18,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        hp: 2,
        maxHp: 2,
        fireCd: 1.5,
        phaseOffset: i * 1.1,
        active: false,
      });
    }

    // Golden/Cyan sky rings pool (6 rings)
    const rings: SkyRing[] = [];
    const ringOuterGeo = new THREE.TorusGeometry(3.4, 0.24, 12, 32);
    const ringInnerGeo = new THREE.TorusGeometry(2.85, 0.08, 10, 28);
    const ringOuterMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      roughness: 0.22,
      metalness: 0.88,
      emissive: 0xd97706,
      emissiveIntensity: 0.45,
    });
    const ringInnerMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.15,
      roughness: 0.18,
    });
    for (let i = 0; i < 6; i++) {
      const g = new THREE.Group();
      const outer = new THREE.Mesh(ringOuterGeo, ringOuterMat);
      const inner = new THREE.Mesh(ringInnerGeo, ringInnerMat);
      g.add(outer, inner);
      scene.add(g);
      rings.push({ mesh: g, x: 0, y: 18, z: 0, collected: false, spin: i * 0.7 });
    }

    // Bolts pool (36 projectiles)
    const bolts: Bolt[] = [];
    const playerBoltGeo = new THREE.SphereGeometry(0.24, 10, 8);
    playerBoltGeo.scale(0.8, 0.8, 3.2);
    const playerBoltMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    const enemyBoltMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
    for (let i = 0; i < 36; i++) {
      const m = new THREE.Mesh(playerBoltGeo, i < 24 ? playerBoltMat : enemyBoltMat);
      m.visible = false;
      scene.add(m);
      bolts.push({
        mesh: m,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        fromPlayer: i < 24,
        life: 0,
        active: false,
      });
    }

    const camera = new THREE.PerspectiveCamera(62, 1, 0.4, 560);
    const handleResize = () => studio.resize(mountEl.clientWidth, mountEl.clientHeight, camera);
    handleResize();
    const ro = new ResizeObserver(handleResize);
    ro.observe(mountEl);

    const keys: Record<string, boolean> = {};
    const onKeyDown = (e: KeyboardEvent) => {
      keys[e.code] = true;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys[e.code] = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    let pointerDown = false;
    const onPointerDown = (e: PointerEvent) => {
      if (phaseRef.current !== 'active') return;
      if ((e.target as HTMLElement)?.closest('button')) return;
      pointerDown = true;
    };
    const onPointerUp = () => {
      pointerDown = false;
    };
    mountEl.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);

    // State
    let px = 0;
    let py = 18;
    let pz = 50;
    let yaw = 0;
    let pitch = 0;
    let roll = 0;
    let speed = 38;
    let hull = 100;
    let boost = 100;
    let score = 0;
    let wave = 1;
    let kills = 0;
    let combo = 1;
    let comboTimer = 0;
    let fireTimer = 0;
    let hudTimer = 0;
    let hitInvuln = 0;
    let ended = false;

    const placeRings = () => {
      for (let i = 0; i < rings.length; i++) {
        const a = (i / rings.length) * Math.PI * 2 + 0.35;
        const rad = 52 + (i % 2) * 26;
        rings[i].x = Math.cos(a) * rad;
        rings[i].y = 14 + (i % 3) * 6;
        rings[i].z = Math.sin(a) * rad;
        rings[i].collected = false;
        rings[i].mesh.position.set(rings[i].x, rings[i].y, rings[i].z);
        rings[i].mesh.lookAt(
          Math.cos(a + 0.25) * rad,
          rings[i].y,
          Math.sin(a + 0.25) * rad
        );
        rings[i].mesh.visible = true;
      }
    };

    const spawnWaveBandits = (w: number) => {
      const targetCount = Math.min(7, 2 + w);
      for (let i = 0; i < bandits.length; i++) {
        const b = bandits[i];
        if (i < targetCount) {
          const a = (i / targetCount) * Math.PI * 2 + w * 0.6;
          const dist = 62 + (i % 3) * 18;
          b.x = Math.cos(a) * dist;
          b.y = 15 + (i % 4) * 4.5;
          b.z = Math.sin(a) * dist;
          b.hp = 2 + Math.floor(w / 2);
          b.maxHp = b.hp;
          b.fireCd = 1.2 + i * 0.45;
          b.active = true;
          b.mesh.visible = true;
        } else {
          b.active = false;
          b.mesh.visible = false;
        }
      }
    };

    const spawnBolt = (
      fromPlayer: boolean,
      x: number,
      y: number,
      z: number,
      vx: number,
      vy: number,
      vz: number
    ) => {
      const start = fromPlayer ? 0 : 24;
      const end = fromPlayer ? 24 : 36;
      for (let i = start; i < end; i++) {
        const b = bolts[i];
        if (!b.active) {
          b.active = true;
          b.fromPlayer = fromPlayer;
          b.x = x;
          b.y = y;
          b.z = z;
          b.vx = vx;
          b.vy = vy;
          b.vz = vz;
          b.life = fromPlayer ? 1.55 : 2.2;
          b.mesh.position.set(x, y, z);
          b.mesh.lookAt(x + vx, y + vy, z + vz);
          b.mesh.visible = true;
          return;
        }
      }
    };

    const resetRun = () => {
      px = 0;
      py = 18;
      pz = 52;
      yaw = 0;
      pitch = 0;
      roll = 0;
      speed = 38;
      hull = 100;
      boost = 100;
      score = 0;
      wave = 1;
      kills = 0;
      combo = 1;
      comboTimer = 0;
      fireTimer = 0;
      hitInvuln = 0;
      ended = false;
      particles.reset();
      for (const b of bolts) {
        b.active = false;
        b.mesh.visible = false;
      }
      placeRings();
      spawnWaveBandits(1);
      playerModel.group.position.set(px, py, pz);
      camera.position.set(px, py + 2.8, pz + 9.5);
      camera.lookAt(px, py, pz - 16);
      setHud({ score: 0, hull: 100, wave: 1, speed: 68, alt: 18, combo: 1, boost: 100, kills: 0 });
    };

    resetRun();

    const finishRun = (won: boolean, reason: string) => {
      if (ended) return;
      ended = true;
      const finalScore = Math.round(score * (isMaster ? 1.25 : 1));
      onSessionEndRef.current({
        score: finalScore,
        won,
        summaryLabel: `${isMaster ? 'Dusk Squadron · ' : ''}${reason}`,
        metrics: [
          { label: 'Score', value: finalScore.toLocaleString() },
          { label: 'Wave', value: `${wave}` },
          { label: 'Downed', value: `${kills}` },
        ],
      });
    };

    const fwdVec = new THREE.Vector3();
    const camTarget = new THREE.Vector3();

    let tempoScale = getActiveModifierTempoScale();
    const unsubTempo = subscribeProgression((next) => {
      tempoScale = getActiveModifierTempoScale(next);
    });

    const stopLoop = studio.startLoop((rawDt, elapsed) => {
      updateShaderTime(oceanMat, elapsed);
      updateShaderTime(skyDome.material, elapsed);

      if (phaseRef.current === 'title') {
        const a = elapsed * 0.35;
        playerModel.group.position.set(Math.cos(a) * 32, 19 + Math.sin(elapsed * 1.8) * 1.1, Math.sin(a) * 32);
        playerModel.group.rotation.set(0.06, -a, 0.38);
        playerModel.prop.rotation.z += rawDt * 36;
        camera.position.set(Math.cos(a - 0.35) * 44, 24, Math.sin(a - 0.35) * 44);
        camera.lookAt(playerModel.group.position);
        skyDome.position.copy(camera.position);
        studio.render(camera);
        return;
      }

      if (phaseRef.current !== 'active') {
        studio.render(camera);
        return;
      }

      const dt = Math.min(0.065, rawDt * tempoScale);

      // Controls
      const vIn = virtualInputRef.current;
      const gp = getGamepadInput();
      let turnInput = vIn.steerX - (gp.connected ? gp.lx : 0);
      if (keys['KeyA'] || keys['ArrowLeft']) turnInput += 1;
      if (keys['KeyD'] || keys['ArrowRight']) turnInput -= 1;
      turnInput = Math.max(-1, Math.min(1, turnInput));

      let pitchInput = vIn.steerY + (gp.connected ? gp.ly : 0);
      if (keys['KeyW'] || keys['ArrowUp']) pitchInput -= 0.85;
      if (keys['KeyS'] || keys['ArrowDown']) pitchInput += 0.85;
      pitchInput = Math.max(-1, Math.min(1, pitchInput));

      const wantsBoost = (keys['ShiftLeft'] || keys['ShiftRight'] || keys['KeyE'] || vIn.boost || (gp.connected && (gp.b || gp.r))) && boost > 5;
      const targetSpeed = wantsBoost ? 58 : 38;
      if (wantsBoost) {
        boost = Math.max(0, boost - dt * 28);
      } else {
        boost = Math.min(100, boost + dt * 11);
      }
      speed += (targetSpeed - speed) * Math.min(1, dt * 4);
      if (playerModel.boostPlume) {
        playerModel.boostPlume.visible = wantsBoost;
        if (wantsBoost) {
          playerModel.boostPlume.scale.setScalar(0.95 + Math.sin(elapsed * 42) * 0.16);
        }
      }

      yaw += turnInput * 1.65 * dt;
      pitch = THREE.MathUtils.clamp(pitch + pitchInput * 1.25 * dt - pitch * 0.65 * dt, -0.58, 0.58);
      roll += (turnInput * 0.72 - roll) * Math.min(1, dt * 6.5);

      const cosP = Math.cos(pitch);
      fwdVec.set(-Math.sin(yaw) * cosP, Math.sin(pitch), -Math.cos(yaw) * cosP).normalize();

      px += fwdVec.x * speed * dt;
      py += fwdVec.y * speed * dt;
      pz += fwdVec.z * speed * dt;

      // Soft island boundary turnback
      const radialDist = Math.hypot(px, pz);
      if (radialDist > 148) {
        const pushBack = (radialDist - 148) * 0.55 * dt;
        px -= (px / radialDist) * pushBack;
        pz -= (pz / radialDist) * pushBack;
        yaw += dt * 1.1;
      }

      if (py < 2.2) {
        hull = Math.max(0, hull - 28);
        py = 6.5;
        pitch = 0.25;
        hitInvuln = 0.8;
        soundEngine.play('hit');
      } else if (py > 48) {
        py = 48;
        pitch = Math.min(pitch, 0);
      }

      playerModel.group.position.set(px, py, pz);
      playerModel.group.rotation.order = 'YXZ';
      playerModel.group.rotation.set(pitch, yaw, roll);
      playerModel.prop.rotation.z += dt * (wantsBoost ? 62 : 42);

      // Firing
      fireTimer = Math.max(0, fireTimer - dt);
      const firing = keys['Space'] || keys['KeyJ'] || pointerDown || vIn.fire || (gp.connected && (gp.zr || gp.a));
      if (firing && fireTimer <= 0) {
        fireTimer = 0.14;
        const rightX = Math.cos(yaw);
        const rightZ = -Math.sin(yaw);
        const bSpd = 122 + speed;
        spawnBolt(true, px + rightX * 1.15, py, pz + rightZ * 1.15, fwdVec.x * bSpd, fwdVec.y * bSpd, fwdVec.z * bSpd);
        spawnBolt(true, px - rightX * 1.15, py, pz - rightZ * 1.15, fwdVec.x * bSpd, fwdVec.y * bSpd, fwdVec.z * bSpd);
        soundEngine.play('shoot');
      }

      hitInvuln = Math.max(0, hitInvuln - dt);
      comboTimer = Math.max(0, comboTimer - dt);
      if (comboTimer <= 0 && combo > 1) combo = 1;

      // Sea stack collision
      for (let i = 0; i < stackData.length; i++) {
        const s = stackData[i];
        const heightRatio = 1 - py / s.h;
        if (heightRatio > 0.05) {
          const radAtAlt = s.rx * heightRatio + 1.4;
          const dx = px - s.x;
          const dz = pz - s.z;
          if (dx * dx + dz * dz < radAtAlt * radAtAlt && hitInvuln <= 0) {
            hull = Math.max(0, hull - 25);
            hitInvuln = 1.0;
            soundEngine.play('hit');
            particles.spawn(px, py, pz, (Math.random() - 0.5) * 14, 6, (Math.random() - 0.5) * 14, 0xf97316, 1.4, 0.5);
          }
        }
      }

      // Sky rings collection
      let ringsRemaining = 0;
      for (const r of rings) {
        if (!r.collected) {
          ringsRemaining++;
          r.spin += dt * 1.8;
          r.mesh.children[1].rotation.z = r.spin;
          const d = Math.hypot(px - r.x, py - r.y, pz - r.z);
          if (d < 4.5) {
            r.collected = true;
            r.mesh.visible = false;
            boost = Math.min(100, boost + 28);
            hull = Math.min(100, hull + 6);
            combo = Math.min(8, combo + 1);
            comboTimer = 6.5;
            score += 150 * combo;
            soundEngine.play('collect');
            for (let k = 0; k < 8; k++) {
              particles.spawn(r.x, r.y, r.z, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12, 0x38bdf8, 1.1, 0.5);
            }
          }
        }
      }
      if (ringsRemaining === 0) {
        placeRings();
      }

      // Bandits AI
      let activeBandits = 0;
      for (const b of bandits) {
        if (!b.active) continue;
        activeBandits++;
        const dx = px - b.x;
        const dy = py - b.y;
        const dz = pz - b.z;
        const dist = Math.max(1, Math.hypot(dx, dy, dz));
        const orbitAngle = elapsed * 0.45 + b.phaseOffset;
        const targetX = px * 0.55 + Math.cos(orbitAngle) * 28;
        const targetY = Math.max(10, Math.min(36, 18 + Math.sin(elapsed + b.phaseOffset) * 6));
        const targetZ = pz * 0.55 + Math.sin(orbitAngle) * 28;
        const tx = targetX - b.x;
        const ty = targetY - b.y;
        const tz = targetZ - b.z;
        const tLen = Math.max(1, Math.hypot(tx, ty, tz));
        const bSpd = 24 + wave * 1.8;
        b.vx = THREE.MathUtils.lerp(b.vx, (tx / tLen) * bSpd, dt * 1.8);
        b.vy = THREE.MathUtils.lerp(b.vy, (ty / tLen) * bSpd, dt * 1.8);
        b.vz = THREE.MathUtils.lerp(b.vz, (tz / tLen) * bSpd, dt * 1.8);
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.z += b.vz * dt;
        b.mesh.position.set(b.x, b.y, b.z);
        b.mesh.lookAt(b.x - b.vx, b.y - b.vy, b.z - b.vz);
        b.prop.rotation.z += dt * 38;

        b.fireCd -= dt;
        if (b.fireCd <= 0 && dist < 85) {
          b.fireCd = Math.max(0.85, 2.5 - wave * 0.14);
          const spd = 62;
          spawnBolt(false, b.x, b.y, b.z, (dx / dist) * spd, (dy / dist) * spd, (dz / dist) * spd);
        }

        if (dist < 3.2 && hitInvuln <= 0) {
          hull = Math.max(0, hull - 22);
          hitInvuln = 1.0;
          b.hp = 0;
          b.active = false;
          b.mesh.visible = false;
          kills++;
          soundEngine.play('hit');
        }
      }

      if (activeBandits === 0) {
        wave++;
        score += 350 * wave;
        hull = Math.min(100, hull + 20);
        spawnWaveBandits(wave);
        soundEngine.play('win');
      }

      // Projectiles update
      for (const bolt of bolts) {
        if (!bolt.active) continue;
        bolt.life -= dt;
        bolt.x += bolt.vx * dt;
        bolt.y += bolt.vy * dt;
        bolt.z += bolt.vz * dt;
        bolt.mesh.position.set(bolt.x, bolt.y, bolt.z);
        if (bolt.life <= 0 || bolt.y < 0.2) {
          bolt.active = false;
          bolt.mesh.visible = false;
          continue;
        }
        if (bolt.fromPlayer) {
          for (const b of bandits) {
            if (!b.active) continue;
            if (Math.hypot(bolt.x - b.x, bolt.y - b.y, bolt.z - b.z) < 2.8) {
              bolt.active = false;
              bolt.mesh.visible = false;
              b.hp--;
              particles.spawn(b.x, b.y, b.z, (Math.random() - 0.5) * 10, 4, (Math.random() - 0.5) * 10, 0xf59e0b, 1.0, 0.35);
              if (b.hp <= 0) {
                b.active = false;
                b.mesh.visible = false;
                kills++;
                combo = Math.min(8, combo + 1);
                comboTimer = 5.5;
                score += 250 * combo;
                soundEngine.play('collect');
                for (let k = 0; k < 12; k++) {
                  particles.spawn(
                    b.x,
                    b.y,
                    b.z,
                    (Math.random() - 0.5) * 18,
                    (Math.random() - 0.2) * 16,
                    (Math.random() - 0.5) * 18,
                    k % 2 === 0 ? 0xf97316 : 0xfef08a,
                    1.35,
                    0.55
                  );
                }
              }
              break;
            }
          }
        } else if (hitInvuln <= 0 && Math.hypot(bolt.x - px, bolt.y - py, bolt.z - pz) < 2.1) {
          bolt.active = false;
          bolt.mesh.visible = false;
          hull = Math.max(0, hull - 14);
          hitInvuln = 0.6;
          soundEngine.play('hit');
        }
      }

      score += dt * 12;
      particles.update(dt, -6);

      // Chase camera + key target tracking
      const camX = px - fwdVec.x * 11.5;
      const camY = py - fwdVec.y * 8.5 + 3.4;
      const camZ = pz - fwdVec.z * 11.5;
      camera.position.lerp(camTarget.set(camX, camY, camZ), Math.min(1, dt * 8));
      camera.lookAt(px + fwdVec.x * 14, py + fwdVec.y * 10 + 0.8, pz + fwdVec.z * 14);
      skyDome.position.copy(camera.position);
      rig.updateKeyTarget(px, py, pz, 40, 58, 25);

      hudTimer += dt;
      if (hudTimer >= 0.08) {
        hudTimer = 0;
        setHud({
          score: Math.round(score),
          hull: Math.round(hull),
          wave,
          speed: Math.round(speed * 2.4),
          alt: Math.round(py * 12),
          combo,
          boost: Math.round(boost),
          kills,
        });
      }

      if (hull <= 0) {
        finishRun(kills >= 12, `Wave ${wave} · ${kills} bandit aircraft downed`);
      }

      studio.render(camera);
    });

    return () => {
      unsubTempo();
      stopLoop();
      ro.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      mountEl.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      studio.dispose();
    };
  }, [runId, packId]);

  return (
    <div className="relative w-full h-full">
      <div ref={mountRef} className="w-full h-full" />

      {phase === 'active' && (
        <>
          {/* Compact Top-Left Telemetry HUD (no backdrop-blur over WebGL) */}
          <div className="fixed top-3 left-3 sm:top-4 sm:left-4 z-10 flex flex-col gap-2">
            <div className="pointer-events-none flex flex-wrap gap-2">
              <div className="bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Score</div>
                <div className="font-mono text-base font-bold text-white tabular-nums">
                  {hud.score.toLocaleString()}
                </div>
              </div>
              <div className="bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Hull</div>
                <div
                  className={`font-mono text-base font-bold tabular-nums ${
                    hud.hull > 45 ? 'text-emerald-400' : hud.hull > 20 ? 'text-amber-400' : 'text-red-400'
                  }`}
                >
                  {hud.hull}%
                </div>
              </div>
              <div className="bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Wave</div>
                <div className="font-mono text-base font-bold text-amber-400 tabular-nums">
                  {hud.wave} <span className="text-xs text-slate-400">· x{hud.combo}</span>
                </div>
              </div>
              <div className="hidden sm:block bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Airspeed / Alt</div>
                <div className="font-mono text-sm font-semibold text-sky-300 tabular-nums">
                  {hud.speed} kt · {hud.alt} m
                </div>
              </div>
            </div>
            <StagePackBar
              defaultLabel="Day Sortie"
              masterLabel="Dusk Squadron"
              activePack={packId}
              unlocked={masterUnlocked}
              unlockPts={450}
              masterAccentClass="bg-fuchsia-400 text-[#18051c]"
              onSelect={setPackId}
            />
          </div>

          {/* Center Crosshair */}
          <div className="fixed inset-0 pointer-events-none flex items-center justify-center z-10">
            <div className="w-7 h-7 rounded-full border border-sky-300/60 flex items-center justify-center">
              <div className="w-1 h-1 rounded-full bg-amber-400" />
            </div>
          </div>

          {touchControls && (
            <div className="fixed bottom-4 left-4 right-4 z-10 flex items-end justify-between pointer-events-none">
              <div className="grid grid-cols-3 gap-1.5 pointer-events-auto">
                <div />
                <button
                  type="button"
                  onPointerDown={() => (virtualInputRef.current.steerY = -0.8)}
                  onPointerUp={() => (virtualInputRef.current.steerY = 0)}
                  className="w-12 h-11 rounded-lg bg-[#131924]/90 border border-white/20 text-xs font-bold text-white"
                >
                  Climb
                </button>
                <div />
                <button
                  type="button"
                  onPointerDown={() => (virtualInputRef.current.steerX = 1)}
                  onPointerUp={() => (virtualInputRef.current.steerX = 0)}
                  className="w-12 h-11 rounded-lg bg-[#131924]/90 border border-white/20 text-xs font-bold text-white"
                >
                  Left
                </button>
                <button
                  type="button"
                  onPointerDown={() => (virtualInputRef.current.steerY = 0.8)}
                  onPointerUp={() => (virtualInputRef.current.steerY = 0)}
                  className="w-12 h-11 rounded-lg bg-[#131924]/90 border border-white/20 text-xs font-bold text-white"
                >
                  Dive
                </button>
                <button
                  type="button"
                  onPointerDown={() => (virtualInputRef.current.steerX = -1)}
                  onPointerUp={() => (virtualInputRef.current.steerX = 0)}
                  className="w-12 h-11 rounded-lg bg-[#131924]/90 border border-white/20 text-xs font-bold text-white"
                >
                  Right
                </button>
              </div>
              <div className="flex gap-2 pointer-events-auto">
                <button
                  type="button"
                  onPointerDown={() => (virtualInputRef.current.boost = true)}
                  onPointerUp={() => (virtualInputRef.current.boost = false)}
                  className="px-4 h-12 rounded-lg bg-sky-500 text-[#0A0D13] text-xs font-bold"
                >
                  Boost
                </button>
                <button
                  type="button"
                  onPointerDown={() => (virtualInputRef.current.fire = true)}
                  onPointerUp={() => (virtualInputRef.current.fire = false)}
                  className="px-5 h-12 rounded-lg bg-amber-500 text-[#0A0D13] text-xs font-bold"
                >
                  Fire
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
