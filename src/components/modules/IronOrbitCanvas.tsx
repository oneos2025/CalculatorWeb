import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  createIronOrbitState,
  EnemyKind,
  IronOrbitState,
  stepIronOrbit,
} from '../../engines/iron-orbit/engine';
import { soundEngine } from '../../utils/audio';
import { getGamepadInput, triggerGamepadRumble } from '../../utils/gamepad';
import {
  getActiveModifierTempoScale,
  loadProgression,
  subscribeProgression,
} from '../../utils/progression';
import {
  createMetalPBRTextures,
  createRockPBRTextures,
  createSkyGradientDome,
  createTechPanelPBRTextures,
  PBRTextureSet,
} from '../../utils/threeMaterials';
import {
  createAirfoilWingGeometry,
  createBeveledBox,
  createSculptedBoulderGeometry,
  createThrusterPlume,
  updateShaderTime,
} from '../../utils/threePrimitives';
import { createStudioScene } from '../../utils/threeSetup';
import { RunOutcome, ShellPhase } from '../ModuleShell';
import { StagePackBar } from '../StagePackBar';

interface IronOrbitCanvasProps {
  phase: ShellPhase;
  runId: number;
  touchControls: boolean;
  onSessionEnd: (outcome: RunOutcome) => void;
}

const S = 0.05; // 1200x800 -> 60 x 40 3D orbital platform
const MAX_SPARKS = 180;
const MAX_BULLETS = 96;

const _dummy = new THREE.Object3D();
const _raycaster = new THREE.Raycaster();
const _ndc = new THREE.Vector2();
const _groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _hitPt = new THREE.Vector3();
const _color = new THREE.Color();

function toWorldX(x: number): number {
  return (x - ARENA_WIDTH * 0.5) * S;
}
function toWorldZ(y: number): number {
  return (y - ARENA_HEIGHT * 0.5) * S;
}

function createInterceptorGroup(metalPbr: PBRTextureSet): { group: THREE.Group; flame: THREE.Group } {
  const group = new THREE.Group();

  const hullMat = new THREE.MeshPhysicalMaterial({
    color: 0xf8fafc,
    map: metalPbr.map,
    normalMap: metalPbr.normalMap,
    roughnessMap: metalPbr.roughnessMap,
    roughness: 0.2,
    metalness: 0.55,
    clearcoat: 0.95,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    roughness: 0.26,
    metalness: 0.78,
    emissive: 0x92400e,
    emissiveIntensity: 0.35,
  });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.42, metalness: 0.78 });

  // Sculpted LatheGeometry interceptor fuselage pointing along +X
  const fusePts = [
    new THREE.Vector2(0.0, -1.15),
    new THREE.Vector2(0.45, -1.0),
    new THREE.Vector2(0.56, -0.35),
    new THREE.Vector2(0.44, 0.45),
    new THREE.Vector2(0.22, 1.1),
    new THREE.Vector2(0.0, 1.35),
  ];
  const bodyGeo = new THREE.LatheGeometry(fusePts, 20);
  bodyGeo.rotateZ(-Math.PI * 0.5);
  const body = new THREE.Mesh(bodyGeo, hullMat);
  body.scale.set(1, 0.72, 1);
  body.position.y = 0.75;
  body.castShadow = true;
  group.add(body);

  // Swept airfoil delta wings
  const wingGeo = createAirfoilWingGeometry(2.7, 1.05, 0.36, 0.14, -0.48);
  const wings = new THREE.Mesh(wingGeo, hullMat);
  wings.position.set(-0.15, 0.72, 0);
  wings.castShadow = true;
  group.add(wings);

  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.38, 16, 12), trimMat);
  canopy.scale.set(1.55, 0.7, 0.8);
  canopy.position.set(0.15, 0.96, 0);
  group.add(canopy);

  for (const zOff of [-1.08, 1.08]) {
    const cannon = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.95, 10), darkMat);
    cannon.rotation.z = Math.PI * 0.5;
    cannon.position.set(0.22, 0.74, zOff);
    group.add(cannon);
  }

  const flame = createThrusterPlume(0xf59e0b, 0xfef3c7, 0.28, 1.4);
  flame.rotation.y = Math.PI * 0.5;
  flame.position.set(-1.12, 0.75, 0);
  group.add(flame);

  return { group, flame };
}

function createEnemyGroup(kind: EnemyKind, metalPbr: PBRTextureSet): {
  group: THREE.Group;
  bodyMat: THREE.MeshStandardMaterial;
  telegraphObj?: THREE.Mesh;
} {
  const group = new THREE.Group();

  if (kind === 'swarmer') {
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xf97316,
      map: metalPbr.map,
      normalMap: metalPbr.normalMap,
      roughness: 0.28,
      metalness: 0.52,
      emissive: 0x000000,
    });
    const dartPts = [
      new THREE.Vector2(0, -0.85),
      new THREE.Vector2(0.48, -0.55),
      new THREE.Vector2(0.34, 0.2),
      new THREE.Vector2(0, 1.05),
    ];
    const hullGeo = new THREE.LatheGeometry(dartPts, 16);
    hullGeo.rotateZ(-Math.PI * 0.5);
    const hull = new THREE.Mesh(hullGeo, bodyMat);
    hull.scale.set(1, 0.65, 1);
    hull.position.y = 0.7;
    hull.castShadow = true;

    const finsGeo = createAirfoilWingGeometry(1.85, 0.65, 0.22, 0.1, -0.42);
    const fins = new THREE.Mesh(
      finsGeo,
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.42, metalness: 0.65 })
    );
    fins.position.set(-0.22, 0.7, 0);
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), new THREE.MeshBasicMaterial({ color: 0xfef3c7 }));
    core.position.set(-0.08, 0.85, 0);
    group.add(hull, fins, core);
    return { group, bodyMat };
  }

  if (kind === 'orbiter') {
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      normalMap: metalPbr.normalMap,
      roughness: 0.2,
      metalness: 0.78,
      emissive: 0x000000,
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.18, 12, 26), bodyMat);
    ring.rotation.x = Math.PI * 0.5;
    ring.position.y = 0.75;
    ring.castShadow = true;
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.45, 1),
      new THREE.MeshStandardMaterial({ color: 0xe0f2fe, emissive: 0x38bdf8, emissiveIntensity: 1.25 })
    );
    core.position.y = 0.88;
    const telegraphObj = new THREE.Mesh(
      new THREE.TorusGeometry(1.3, 0.08, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    telegraphObj.rotation.x = Math.PI * 0.5;
    telegraphObj.position.y = 0.75;
    telegraphObj.visible = false;
    group.add(ring, core, telegraphObj);
    return { group, bodyMat, telegraphObj };
  }

  if (kind === 'boss') {
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x7c3aed,
      map: metalPbr.map,
      normalMap: metalPbr.normalMap,
      roughness: 0.24,
      metalness: 0.72,
      emissive: 0x3b0764,
      emissiveIntensity: 0.28,
    });
    const hull = new THREE.Mesh(new THREE.IcosahedronGeometry(1.55, 2), bodyMat);
    hull.scale.set(1.25, 0.58, 1.15);
    hull.position.y = 1.05;
    hull.castShadow = true;

    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(2.0, 0.2, 12, 32),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.85 })
    );
    halo.rotation.x = Math.PI * 0.5;
    halo.position.y = 1.0;

    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.65, 1),
      new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xc084fc, emissiveIntensity: 1.4 })
    );
    core.position.y = 1.38;

    const telegraphObj = new THREE.Mesh(
      new THREE.TorusGeometry(2.55, 0.11, 8, 32),
      new THREE.MeshBasicMaterial({ color: 0xf43f5e })
    );
    telegraphObj.rotation.x = Math.PI * 0.5;
    telegraphObj.position.y = 1.0;
    telegraphObj.visible = false;

    group.add(hull, halo, core, telegraphObj);
    return { group, bodyMat, telegraphObj };
  }

  // Charger heavy beveled crimson siege ram cruiser
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0xe11d48,
    map: metalPbr.map,
    normalMap: metalPbr.normalMap,
    roughness: 0.28,
    metalness: 0.65,
    emissive: 0x000000,
  });
  const chassis = new THREE.Mesh(new THREE.IcosahedronGeometry(0.98, 2), bodyMat);
  chassis.scale.set(1.42, 0.56, 1.04);
  chassis.position.y = 0.85;
  chassis.castShadow = true;

  const ramShape = new THREE.Shape();
  ramShape.moveTo(0, -0.78);
  ramShape.lineTo(0.82, -0.45);
  ramShape.lineTo(1.12, 0);
  ramShape.lineTo(0.82, 0.45);
  ramShape.lineTo(0, 0.78);
  ramShape.closePath();
  const prowGeo = new THREE.ExtrudeGeometry(ramShape, {
    depth: 0.36,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.07,
    bevelSegments: 2,
  });
  prowGeo.rotateX(Math.PI * 0.5);
  prowGeo.translate(0.18, 1.02, 0);
  const prow = new THREE.Mesh(
    prowGeo,
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.36, metalness: 0.78 })
  );
  const telegraphObj = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.06, 20, 8),
    new THREE.MeshBasicMaterial({ color: 0xfb7185, transparent: true, opacity: 0.8 })
  );
  telegraphObj.rotation.z = Math.PI * 0.5;
  telegraphObj.position.set(10, 0.75, 0);
  telegraphObj.visible = false;
  group.add(chassis, prow, telegraphObj);
  return { group, bodyMat, telegraphObj };
}

export function IronOrbitCanvas({ phase, runId, touchControls: showTouch, onSessionEnd }: IronOrbitCanvasProps) {
  const mountRef = useRef<HTMLDivElement>(null);

  const scoreRef = useRef<HTMLSpanElement>(null);
  const waveRef = useRef<HTMLSpanElement>(null);
  const comboRef = useRef<HTMLSpanElement>(null);
  const dashBarRef = useRef<HTMLDivElement>(null);
  const overdriveRef = useRef<HTMLSpanElement>(null);
  const moveKnobRef = useRef<HTMLDivElement>(null);
  const aimKnobRef = useRef<HTMLDivElement>(null);
  const [hpState, setHpState] = useState({ hp: 5, maxHp: 5, shield: 0, emp: 1 });
  const [studioXp, setStudioXp] = useState(() => loadProgression().xp);
  const [packId, setPackId] = useState<'default' | 'master'>('default');
  const packRef = useRef<'default' | 'master'>('default');
  packRef.current = packId;
  const masterUnlocked = studioXp >= 450;

  useEffect(() => {
    return subscribeProgression((p) => setStudioXp(p.xp));
  }, []);
  const [bossHud, setBossHud] = useState<{ hp: number; maxHp: number } | null>(null);

  const phaseRef = useRef<ShellPhase>(phase);
  phaseRef.current = phase;

  const onSessionEndRef = useRef(onSessionEnd);
  onSessionEndRef.current = onSessionEnd;

  const stateRef = useRef<IronOrbitState>(createIronOrbitState());
  const keysRef = useRef<Set<string>>(new Set());
  const dashPressedRef = useRef(false);
  const empPressedRef = useRef(false);
  const mouseRef = useRef({ worldX: ARENA_WIDTH * 0.7, worldY: ARENA_HEIGHT * 0.5, down: false });
  const touchMoveRef = useRef({ x: 0, y: 0, pointerId: -1 });
  const touchAimRef = useRef({ active: false, dx: 1, dy: 0, pointerId: -1 });
  const reportedEndRef = useRef(false);
  const lastHudSigRef = useRef('5:0:1');
  const bossMusicActiveRef = useRef(false);

  const resetTouchSticks = () => {
    touchMoveRef.current = { x: 0, y: 0, pointerId: -1 };
    touchAimRef.current = { active: false, dx: 1, dy: 0, pointerId: -1 };
    if (moveKnobRef.current) moveKnobRef.current.style.transform = 'translate(0px, 0px)';
    if (aimKnobRef.current) aimKnobRef.current.style.transform = 'translate(0px, 0px)';
  };

  useEffect(() => {
    stateRef.current = createIronOrbitState();
    reportedEndRef.current = false;
    lastHudSigRef.current = '5:0:1';
    bossMusicActiveRef.current = false;
    setHpState({ hp: 5, maxHp: 5, shield: 0, emp: 1 });
    setBossHud(null);
    dashPressedRef.current = false;
    empPressedRef.current = false;
    keysRef.current.clear();
    mouseRef.current.down = false;
    resetTouchSticks();
  }, [runId]);

  useEffect(() => {
    if (phase !== 'active') {
      keysRef.current.clear();
      mouseRef.current.down = false;
      resetTouchSticks();
    }
  }, [phase]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const isMaster = packRef.current === 'master' && loadProgression().xp >= 450;

    const studio = createStudioScene(mount, {
      backgroundColor: isMaster ? 0x0d061c : 0x060a14,
      fogColor: isMaster ? 0x160a2e : 0x090f20,
      fogNear: 55,
      fogFar: 165,
      exposure: isMaster ? 1.24 : 1.15,
      envTheme: isMaster ? 'neon' : 'space',
      bloom: {
        strength: isMaster ? 0.56 : 0.44,
        radius: 0.48,
        threshold: isMaster ? 0.76 : 0.82,
      },
    });
    const { scene, renderer, maxAnisotropy } = studio;

    const camera = new THREE.PerspectiveCamera(
      46,
      Math.max(1, mount.clientWidth) / Math.max(1, mount.clientHeight),
      0.5,
      360
    );
    camera.position.set(0, 47, 29.5);
    camera.lookAt(0, 0, 1.8);

    const skyDome = createSkyGradientDome(
      isMaster ? '#070314' : '#03050c',
      isMaster ? '#1f0b3a' : '#0b142c',
      isMaster ? '#4c1d95' : '#1c1b46',
      {
        starDensity: isMaster ? 1.4 : 1.1,
        cloudDensity: 0,
        nebulaColor: isMaster ? 0xc026d3 : 0x4338ca,
        sunDir: [0.55, 0.35, -0.75],
        sunColor: isMaster ? 0xf5d0fe : 0xfde68a,
        radius: 260,
      }
    );
    scene.add(skyDome);

    const hemi = new THREE.HemisphereLight(0x93c5fd, 0x1e293b, 0.9);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff1d6, 2.1);
    keyLight.position.set(18, 36, 16);
    keyLight.castShadow = !studio.isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    const d = 34;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const metalPbr = createMetalPBRTextures('#d4dce8', maxAnisotropy, 1, 1);
    const deckPbr = createTechPanelPBRTextures('#0f172a', '#f59e0b', maxAnisotropy, 14, 9);
    const rockPbr = createRockPBRTextures([76, 86, 104], [148, 102, 54], maxAnisotropy, 2, 2);

    // Textured beveled Orbital Arena Deck + Sub-deck Reactor Ring + Conduit Inlays
    const deck = new THREE.Mesh(
      createBeveledBox(ARENA_WIDTH * S, 0.85, ARENA_HEIGHT * S, 0.25, 2),
      new THREE.MeshStandardMaterial({
        map: deckPbr.map,
        normalMap: deckPbr.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: deckPbr.roughnessMap,
        roughness: 0.52,
        metalness: 0.45,
      })
    );
    deck.position.y = -0.42;
    deck.receiveShadow = true;
    scene.add(deck);

    // Orbital station under-structure truss halo below arena platform
    const underHalo = new THREE.Mesh(
      new THREE.TorusGeometry(27, 0.42, 10, 56),
      new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        emissive: 0x0284c7,
        emissiveIntensity: 0.45,
        metalness: 0.8,
        roughness: 0.3,
      })
    );
    underHalo.rotation.x = Math.PI * 0.5;
    underHalo.position.y = -2.6;
    scene.add(underHalo);

    const ringMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.34 });
    for (const rad of [12.5, 21]) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(rad - 0.14, rad, 56), ringMat);
      ring.rotation.x = -Math.PI * 0.5;
      ring.position.y = 0.03;
      scene.add(ring);
    }

    // Cylindrical glowing perimeter barrier tubes + beveled corner stanchions
    const railMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0.78,
      roughness: 0.25,
      metalness: 0.78,
    });
    const halfW = ARENA_WIDTH * S * 0.5;
    const halfH = ARENA_HEIGHT * S * 0.5;
    for (const zSign of [-1, 1]) {
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, ARENA_WIDTH * S, 12), railMat);
      bar.rotation.z = Math.PI * 0.5;
      bar.position.set(0, 0.25, zSign * halfH);
      scene.add(bar);
    }
    for (const xSign of [-1, 1]) {
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, ARENA_HEIGHT * S, 12), railMat);
      bar.rotation.x = Math.PI * 0.5;
      bar.position.set(xSign * halfW, 0.25, 0);
      scene.add(bar);
    }
    const postGeo = new THREE.CylinderGeometry(0.35, 0.45, 0.95, 14);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const post = new THREE.Mesh(postGeo, railMat);
        post.position.set(sx * halfW, 0.45, sz * halfH);
        const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), new THREE.MeshBasicMaterial({ color: 0xfef08a }));
        beacon.position.set(sx * halfW, 1.02, sz * halfH);
        scene.add(post, beacon);
      }
    }

    // Starfield
    const starPositions = new Float32Array(320 * 3);
    for (let i = 0; i < 320; i++) {
      starPositions[i * 3] = (Math.random() - 0.5) * 160;
      starPositions[i * 3 + 1] = -6 - Math.random() * 28;
      starPositions[i * 3 + 2] = (Math.random() - 0.5) * 120;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xe2e8f0, size: 0.48 }));
    scene.add(stars);

    // Floating high-detail sculpted ore-veined asteroid boulders around rim
    const asteroids = new THREE.InstancedMesh(
      createSculptedBoulderGeometry(1.18, 3, 7, {
        crag: 0.34,
        baseColor: 0x64748b,
        topColor: 0xf59e0b,
        creviceColor: 0x1e293b,
      }),
      new THREE.MeshStandardMaterial({
        map: rockPbr.map,
        normalMap: rockPbr.normalMap,
        roughnessMap: rockPbr.roughnessMap,
        vertexColors: true,
        roughness: 0.85,
        metalness: 0.18,
      }),
      32
    );
    for (let i = 0; i < 32; i++) {
      const ang = (i / 32) * Math.PI * 2;
      _dummy.position.set(Math.cos(ang) * 35.5, -1.6 + Math.sin(i * 2) * 1.4, Math.sin(ang) * 25.5);
      _dummy.rotation.set(i, i * 0.7, 0);
      _dummy.scale.setScalar(0.75 + (i % 5) * 0.25);
      _dummy.updateMatrix();
      asteroids.setMatrixAt(i, _dummy.matrix);
    }
    asteroids.instanceMatrix.needsUpdate = true;
    asteroids.computeBoundingSphere();
    scene.add(asteroids);

    // Player Interceptor + Shield Halo + EMP Nova Ring + Aim Reticle
    const playerRig = createInterceptorGroup(metalPbr);
    scene.add(playerRig.group);

    const shieldOrb = new THREE.Mesh(
      new THREE.TorusGeometry(1.55, 0.08, 10, 28),
      new THREE.MeshBasicMaterial({ color: 0xc084fc, transparent: true, opacity: 0.85 })
    );
    shieldOrb.rotation.x = Math.PI * 0.5;
    shieldOrb.visible = false;
    scene.add(shieldOrb);

    const novaRing = new THREE.Mesh(
      new THREE.RingGeometry(0.85, 1.0, 48),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.8 })
    );
    novaRing.rotation.x = -Math.PI * 0.5;
    novaRing.position.y = 0.55;
    novaRing.visible = false;
    scene.add(novaRing);

    const reticle = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.75, 24),
      new THREE.MeshBasicMaterial({ color: 0xf59e0b, side: THREE.DoubleSide })
    );
    reticle.rotation.x = -Math.PI * 0.5;
    reticle.position.y = 0.08;
    scene.add(reticle);

    // Bullet & Smooth Spherical Particle InstancedMeshes
    const bulletMesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.32, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      MAX_BULLETS
    );
    bulletMesh.frustumCulled = false;
    scene.add(bulletMesh);

    const sparkMesh = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(0.18, 1),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      MAX_SPARKS
    );
    sparkMesh.frustumCulled = false;
    scene.add(sparkMesh);

    // Dynamic Enemy & Pickup map
    const enemyMeshes = new Map<
      number,
      { group: THREE.Group; bodyMat: THREE.MeshStandardMaterial; telegraphObj?: THREE.Mesh; baseColor: number }
    >();
    const pickupMeshes = new Map<number, THREE.Group>();

    studio.resize(mount.clientWidth, mount.clientHeight, camera);
    const ro = new ResizeObserver(() => {
      studio.resize(mount.clientWidth, mount.clientHeight, camera);
    });
    ro.observe(mount);

    const updateAimFromPointer = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      _ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      _ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.setFromCamera(_ndc, camera);
      if (_raycaster.ray.intersectPlane(_groundPlane, _hitPt)) {
        mouseRef.current.worldX = Math.max(0, Math.min(ARENA_WIDTH, _hitPt.x / S + ARENA_WIDTH * 0.5));
        mouseRef.current.worldY = Math.max(0, Math.min(ARENA_HEIGHT, _hitPt.z / S + ARENA_HEIGHT * 0.5));
      }
    };

    const onPointerMove = (e: PointerEvent) => updateAimFromPointer(e.clientX, e.clientY);
    const onPointerDown = (e: PointerEvent) => {
      if (phaseRef.current !== 'active') return;
      updateAimFromPointer(e.clientX, e.clientY);
      mouseRef.current.down = true;
    };
    const onPointerUp = () => {
      mouseRef.current.down = false;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (phaseRef.current !== 'active') return;
      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'q', 'e', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) {
        if (k === ' ' || k.startsWith('arrow')) e.preventDefault();
        if (k === ' ' && !keysRef.current.has(' ')) dashPressedRef.current = true;
        if ((k === 'q' || k === 'e') && !keysRef.current.has(k)) empPressedRef.current = true;
        keysRef.current.add(k);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => keysRef.current.delete(e.key.toLowerCase());
    const clearInputs = () => {
      keysRef.current.clear();
      mouseRef.current.down = false;
      dashPressedRef.current = false;
      empPressedRef.current = false;
      resetTouchSticks();
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearInputs);
    document.addEventListener('visibilitychange', clearInputs);

    if (!studio.isSoftwareGl) renderer.compile(scene, camera);

    let tempoScale = getActiveModifierTempoScale();
    const unsubTempo = subscribeProgression((next) => {
      tempoScale = getActiveModifierTempoScale(next);
    });

    const stopLoop = studio.startLoop((dt, elapsed) => {
      updateShaderTime(skyDome.material, elapsed);
      const s = stateRef.current;

      if (phaseRef.current === 'active' && !s.ended) {
        const keys = keysRef.current;
        const gp = getGamepadInput();
        const kbMoveX = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
        const kbMoveY = (keys.has('s') || keys.has('arrowdown') ? 1 : 0) - (keys.has('w') || keys.has('arrowup') ? 1 : 0);
        const moveX =
          touchMoveRef.current.x !== 0
            ? touchMoveRef.current.x
            : gp.connected && Math.abs(gp.lx) > 0.05
            ? gp.lx
            : kbMoveX;
        const moveY =
          touchMoveRef.current.y !== 0
            ? touchMoveRef.current.y
            : gp.connected && Math.abs(gp.ly) > 0.05
            ? gp.ly
            : kbMoveY;

        let aimX = mouseRef.current.worldX;
        let aimY = mouseRef.current.worldY;
        let fireHeld = mouseRef.current.down || keys.has('j') || (gp.connected && (gp.zr || gp.a));

        if (touchAimRef.current.active) {
          aimX = Math.max(0, Math.min(ARENA_WIDTH, s.player.x + touchAimRef.current.dx * 240));
          aimY = Math.max(0, Math.min(ARENA_HEIGHT, s.player.y + touchAimRef.current.dy * 240));
          mouseRef.current.worldX = aimX;
          mouseRef.current.worldY = aimY;
          fireHeld = true;
        } else if (gp.connected && Math.hypot(gp.rx, gp.ry) > 0.16) {
          aimX = Math.max(0, Math.min(ARENA_WIDTH, s.player.x + gp.rx * 240));
          aimY = Math.max(0, Math.min(ARENA_HEIGHT, s.player.y + gp.ry * 240));
          mouseRef.current.worldX = aimX;
          mouseRef.current.worldY = aimY;
          fireHeld = true;
        }

        const simDt = Math.min(0.065, dt * tempoScale);
        const ev = stepIronOrbit(s, simDt, {
          moveX,
          moveY,
          aimX,
          aimY,
          fireHeld,
          dashJustPressed: dashPressedRef.current,
          empJustPressed: empPressedRef.current,
        });
        dashPressedRef.current = false;
        empPressedRef.current = false;

        if (ev.shot) soundEngine.play('shoot');
        if (ev.dash) {
          soundEngine.play('dash');
          triggerGamepadRumble('light');
        }
        if (ev.hit) soundEngine.play('hit');
        if (ev.kill) {
          soundEngine.play('kill');
          triggerGamepadRumble(ev.bossDefeated ? 'explosion' : 'hit');
        }
        if (ev.nova) {
          soundEngine.play('dash');
          triggerGamepadRumble('explosion');
        }
        if (ev.playerHurt) {
          soundEngine.play('hurt');
          triggerGamepadRumble('damage');
        }
        if (ev.pickup) {
          soundEngine.play('pickup');
          triggerGamepadRumble('boost');
        }
        if (ev.telegraph) soundEngine.play('telegraph');

        const activeBoss = s.enemies.find((e) => e.kind === 'boss' && !e.dying);
        if (Boolean(activeBoss) !== bossMusicActiveRef.current) {
          bossMusicActiveRef.current = Boolean(activeBoss);
          soundEngine.setMusicState(activeBoss ? 'boss' : 'action', activeBoss ? 0.85 : 0.6);
        }
        setBossHud(activeBoss ? { hp: Math.max(0, activeBoss.hp), maxHp: activeBoss.maxHp } : null);

        const sig = `${s.player.hp}:${s.player.shieldCharges}:${s.player.empCharges}`;
        if (sig !== lastHudSigRef.current) {
          lastHudSigRef.current = sig;
          setHpState({
            hp: s.player.hp,
            maxHp: s.player.maxHp,
            shield: s.player.shieldCharges,
            emp: s.player.empCharges,
          });
        }

        if (s.ended && !reportedEndRef.current) {
          reportedEndRef.current = true;
          const finalScore = isMaster ? Math.round(s.score * 1.25) : s.score;
          setTimeout(() => {
            onSessionEndRef.current({
              score: finalScore,
              won: s.wave >= 5,
              summaryLabel: `${isMaster ? 'Starlight Drift · ' : ''}Reached Wave ${s.wave} · ${s.kills} Drones Destroyed`,
              metrics: [
                { label: 'Score', value: finalScore.toLocaleString() },
                { label: 'Wave', value: String(s.wave) },
                { label: 'Kills', value: String(s.kills) },
              ],
            });
          }, 420);
        }
      }

      // Sync Player 3D Mesh
      const px = toWorldX(s.player.x);
      const pz = toWorldZ(s.player.y);
      const blinkHide = s.player.invulnTimer > 0 && Math.floor(s.player.invulnTimer * 18) % 2 === 1;
      playerRig.group.visible = s.player.hp > 0 && !blinkHide;
      playerRig.group.position.set(
        px - Math.cos(s.player.angle) * s.player.recoil * 0.2,
        0.05 + Math.sin(elapsed * 4) * 0.08,
        pz - Math.sin(s.player.angle) * s.player.recoil * 0.2
      );
      playerRig.group.rotation.y = -s.player.angle;
      playerRig.flame.scale.setScalar(s.player.dashTimer > 0 ? 1.6 : 0.9 + Math.sin(elapsed * 40) * 0.2);

      shieldOrb.visible = s.player.shieldCharges > 0 && s.player.hp > 0;
      if (shieldOrb.visible) {
        shieldOrb.position.set(px, 0.8, pz);
        shieldOrb.rotation.z = elapsed * 2.8;
        shieldOrb.scale.setScalar(0.95 + Math.sin(elapsed * 6) * 0.06);
      }

      novaRing.visible = s.player.novaWaveTimer > 0;
      if (novaRing.visible) {
        const progress = 1 - s.player.novaWaveTimer / 0.55;
        novaRing.position.set(px, 0.5, pz);
        novaRing.scale.setScalar(2 + progress * 15);
      }

      reticle.position.set(toWorldX(mouseRef.current.worldX), 0.1, toWorldZ(mouseRef.current.worldY));

      // Sync Enemies
      const activeEnemyIds = new Set<number>();
      for (const e of s.enemies) {
        activeEnemyIds.add(e.id);
        let entry = enemyMeshes.get(e.id);
        if (!entry) {
          const created = createEnemyGroup(e.kind, metalPbr);
          const baseColor =
            e.kind === 'boss'
              ? 0x7c3aed
              : e.kind === 'swarmer'
              ? 0xf97316
              : e.kind === 'orbiter'
              ? 0x0ea5e9
              : 0xe11d48;
          entry = { ...created, baseColor };
          enemyMeshes.set(e.id, entry);
          scene.add(entry.group);
        }
        entry.group.position.set(toWorldX(e.x), 0.05, toWorldZ(e.y));
        entry.group.rotation.y = -e.angle;

        if (e.dying) {
          const sc = Math.max(0.05, e.koTimer / 0.28);
          entry.group.scale.setScalar(sc);
        } else {
          entry.group.scale.setScalar(1);
        }

        if (e.hitFlashTimer > 0) {
          entry.bodyMat.emissive.setHex(0xffffff);
          entry.bodyMat.emissiveIntensity = 0.85;
        } else {
          entry.bodyMat.emissive.setHex(0x000000);
          entry.bodyMat.emissiveIntensity = 0;
        }

        if (entry.telegraphObj) {
          entry.telegraphObj.visible = !e.dying && e.phase === 'telegraph';
        }
      }
      for (const [id, entry] of enemyMeshes) {
        if (!activeEnemyIds.has(id)) {
          scene.remove(entry.group);
          enemyMeshes.delete(id);
        }
      }

      // Sync Pickups
      const activePickupIds = new Set<number>();
      for (const pk of s.pickups) {
        activePickupIds.add(pk.id);
        let grp = pickupMeshes.get(pk.id);
        if (!grp) {
          grp = new THREE.Group();
          const col =
            pk.kind === 'repair'
              ? 0x10b981
              : pk.kind === 'shield'
              ? 0xa855f7
              : pk.kind === 'nova'
              ? 0xfacc15
              : 0x38bdf8;
          const gem = new THREE.Mesh(
            new THREE.OctahedronGeometry(0.55, 0),
            new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.9, roughness: 0.18 })
          );
          const ring = new THREE.Mesh(
            new THREE.TorusGeometry(0.72, 0.06, 6, 18),
            new THREE.MeshBasicMaterial({ color: col })
          );
          ring.rotation.x = Math.PI * 0.5;
          grp.add(gem, ring);
          pickupMeshes.set(pk.id, grp);
          scene.add(grp);
        }
        grp.position.set(toWorldX(pk.x), 0.9 + Math.sin(elapsed * 5 + pk.id) * 0.2, toWorldZ(pk.y));
        grp.rotation.y = elapsed * 2.4;
      }
      for (const [id, grp] of pickupMeshes) {
        if (!activePickupIds.has(id)) {
          scene.remove(grp);
          pickupMeshes.delete(id);
        }
      }

      // Sync Bullets
      let bIdx = 0;
      for (let i = 0; i < s.bullets.length && bIdx < MAX_BULLETS; i++) {
        const b = s.bullets[i];
        if (!b.active) continue;
        _dummy.position.set(toWorldX(b.x), 0.75, toWorldZ(b.y));
        _dummy.scale.setScalar(b.radius * 0.16);
        _dummy.updateMatrix();
        bulletMesh.setMatrixAt(bIdx, _dummy.matrix);
        bulletMesh.setColorAt(bIdx, _color.setHex(b.fromPlayer ? 0xfde68a : 0xfb7185));
        bIdx++;
      }
      for (let i = bIdx; i < MAX_BULLETS; i++) {
        _dummy.scale.setScalar(0);
        _dummy.updateMatrix();
        bulletMesh.setMatrixAt(i, _dummy.matrix);
      }
      bulletMesh.instanceMatrix.needsUpdate = true;
      if (bulletMesh.instanceColor) bulletMesh.instanceColor.needsUpdate = true;

      // Sync Particles
      for (let i = 0; i < MAX_SPARKS; i++) {
        const pt = s.particles[i];
        if (!pt || !pt.active) {
          _dummy.scale.setScalar(0);
          _dummy.updateMatrix();
          sparkMesh.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        const frac = Math.max(0.05, pt.life / pt.maxLife);
        _dummy.position.set(toWorldX(pt.x), 0.75, toWorldZ(pt.y));
        _dummy.rotation.set(elapsed * 4 + i, elapsed * 3, 0);
        _dummy.scale.setScalar(frac * 1.4);
        _dummy.updateMatrix();
        sparkMesh.setMatrixAt(i, _dummy.matrix);
        sparkMesh.setColorAt(i, _color.set(pt.color));
      }
      sparkMesh.instanceMatrix.needsUpdate = true;
      if (sparkMesh.instanceColor) sparkMesh.instanceColor.needsUpdate = true;

      // Subtle camera parallax + impact shake
      const shake = s.trauma > 0 ? s.trauma * s.trauma * 1.2 : 0;
      camera.position.x = THREE.MathUtils.damp(camera.position.x, px * 0.16, 5, dt) + (Math.random() - 0.5) * shake;
      camera.position.z = THREE.MathUtils.damp(camera.position.z, 29.5 + pz * 0.14, 5, dt) + (Math.random() - 0.5) * shake;
      camera.lookAt(px * 0.08, 0, 1.4 + pz * 0.08);
      skyDome.position.copy(camera.position);

      studio.render(camera);

      if (scoreRef.current) scoreRef.current.textContent = Math.round(s.score).toLocaleString();
      if (waveRef.current) waveRef.current.textContent = String(s.wave);
      if (comboRef.current) comboRef.current.textContent = `x${s.combo}`;
      if (dashBarRef.current) {
        const readyFrac = 1 - Math.min(1, s.player.dashCooldown / 1.05);
        dashBarRef.current.style.transform = `scaleX(${readyFrac.toFixed(3)})`;
      }
      if (overdriveRef.current) {
        overdriveRef.current.textContent =
          s.player.overdriveTimer > 0 ? `OVERDRIVE ${s.player.overdriveTimer.toFixed(1)}s` : '';
      }
    });

    return () => {
      stopLoop();
      unsubTempo();
      ro.disconnect();
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearInputs);
      document.removeEventListener('visibilitychange', clearInputs);
      studio.dispose();
    };
  }, [runId, packId]);

  const handleStickUpdate = (
    el: HTMLDivElement,
    clientX: number,
    clientY: number,
    kind: 'move' | 'aim'
  ) => {
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const maxR = rect.width * 0.36;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, maxR);
    const angle = Math.atan2(dy, dx);
    const kx = dist > 0 ? Math.cos(angle) * clamped : 0;
    const ky = dist > 0 ? Math.sin(angle) * clamped : 0;
    const normX = maxR > 0 ? kx / maxR : 0;
    const normY = maxR > 0 ? ky / maxR : 0;

    if (kind === 'move') {
      touchMoveRef.current.x = Math.abs(normX) > 0.12 ? normX : 0;
      touchMoveRef.current.y = Math.abs(normY) > 0.12 ? normY : 0;
      if (moveKnobRef.current) moveKnobRef.current.style.transform = `translate(${kx}px, ${ky}px)`;
    } else {
      if (dist > 6) {
        touchAimRef.current.dx = dx / dist;
        touchAimRef.current.dy = dy / dist;
      }
      touchAimRef.current.active = true;
      if (aimKnobRef.current) aimKnobRef.current.style.transform = `translate(${kx}px, ${ky}px)`;
    }
  };

  return (
    <div className="relative w-full h-full bg-[#080B12] overflow-hidden touch-none select-none">
      <div ref={mountRef} data-testid="iron-orbit-canvas" className="w-full h-full cursor-crosshair" />

      {phase !== 'title' && (
        <div className="fixed inset-0 pointer-events-none z-10">
          <div className="absolute top-16 left-3 right-3 sm:top-4 sm:left-4 sm:right-auto inline-flex flex-col gap-1.5 sm:gap-2 bg-[#121620]/92 border border-white/15 rounded-lg px-3 py-2 sm:px-4 sm:py-3 shadow-lg">
            <div className="flex items-center justify-between sm:justify-start gap-3 sm:gap-4">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Hull</div>
                <div className="flex items-center gap-1 sm:gap-1.5 mt-1" aria-label={`Health ${hpState.hp} of ${hpState.maxHp}`}>
                  {Array.from({ length: hpState.maxHp }, (_, idx) => (
                    <span
                      key={idx}
                      className={`w-3.5 sm:w-4 h-2.5 rounded-sm border ${
                        idx < hpState.hp ? 'bg-amber-400 border-amber-200' : 'bg-slate-800 border-slate-700'
                      }`}
                    />
                  ))}
                </div>
              </div>
              <div className="h-6 sm:h-7 w-px bg-white/10" />
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Wave</div>
                <span ref={waveRef} className="font-mono text-base sm:text-xl font-bold text-white tabular-nums leading-none">
                  1
                </span>
              </div>
              <div className="h-6 sm:h-7 w-px bg-white/10" />
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Score</div>
                <div className="flex items-baseline gap-1.5 sm:gap-2">
                  <span ref={scoreRef} className="font-mono text-base sm:text-xl font-bold text-amber-400 tabular-nums leading-none">
                    0
                  </span>
                  <span ref={comboRef} className="font-mono text-xs font-semibold text-slate-300 tabular-nums">
                    x1
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <span className="text-[10px] uppercase tracking-wider text-slate-400 whitespace-nowrap">Dash</span>
              <div className="flex-1 h-1.5 bg-slate-800 rounded-full overflow-hidden min-w-[70px]">
                <div ref={dashBarRef} className="h-full bg-amber-400 origin-left" style={{ transform: 'scaleX(1)' }} />
              </div>
              {hpState.shield > 0 && (
                <span className="font-mono text-[11px] font-semibold text-purple-300 tabular-nums">
                  SHD x{hpState.shield}
                </span>
              )}
              <button
                type="button"
                disabled={hpState.emp <= 0 || phase !== 'active'}
                onClick={() => {
                  empPressedRef.current = true;
                }}
                className="pointer-events-auto px-2 py-0.5 rounded bg-sky-500/20 hover:bg-sky-500/35 disabled:opacity-40 border border-sky-400/40 font-mono text-[10px] font-bold text-sky-300 cursor-pointer"
                title="Trigger EMP Shockwave [Q]"
              >
                EMP {hpState.emp} [Q]
              </button>
              <span ref={overdriveRef} className="font-mono text-[11px] font-semibold text-sky-400 tabular-nums" />
            </div>
            <div className="pt-1 border-t border-white/10">
              <StagePackBar
                defaultLabel="Orbital Sector"
                masterLabel="Starlight Drift"
                activePack={packId}
                unlocked={masterUnlocked}
                unlockPts={450}
                masterAccentClass="bg-fuchsia-400 text-[#0A0D13]"
                onSelect={setPackId}
              />
            </div>
          </div>

          {bossHud && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 w-[min(360px,82vw)] bg-[#121620]/95 border border-purple-400/40 rounded-lg px-3.5 py-2 shadow-lg">
              <div className="flex items-center justify-between text-[11px] font-semibold text-purple-200 mb-1 tabular-nums">
                <span>Dreadnought Carrier</span>
                <span className="font-mono">{bossHud.hp}/{bossHud.maxHp}</span>
              </div>
              <div className="h-2 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-purple-400 transition-transform duration-100 origin-left"
                  style={{ transform: `scaleX(${Math.max(0, Math.min(1, bossHud.hp / bossHud.maxHp))})` }}
                />
              </div>
            </div>
          )}

          {showTouch && phase === 'active' && (
            <div data-testid="iron-orbit-touch-controls" className="absolute inset-x-0 bottom-0 p-4 flex items-end justify-between pointer-events-none">
              <div
                aria-label="Move Ship"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  touchMoveRef.current.pointerId = e.pointerId;
                  handleStickUpdate(e.currentTarget, e.clientX, e.clientY, 'move');
                }}
                onPointerMove={(e) => {
                  if (touchMoveRef.current.pointerId !== e.pointerId) return;
                  handleStickUpdate(e.currentTarget, e.clientX, e.clientY, 'move');
                }}
                onPointerUp={(e) => {
                  if (touchMoveRef.current.pointerId !== e.pointerId) return;
                  touchMoveRef.current = { x: 0, y: 0, pointerId: -1 };
                  if (moveKnobRef.current) moveKnobRef.current.style.transform = 'translate(0px, 0px)';
                }}
                onPointerCancel={() => {
                  touchMoveRef.current = { x: 0, y: 0, pointerId: -1 };
                  if (moveKnobRef.current) moveKnobRef.current.style.transform = 'translate(0px, 0px)';
                }}
                className="w-28 h-28 rounded-full bg-[#121620]/82 border border-white/20 flex items-center justify-center pointer-events-auto touch-none"
              >
                <div ref={moveKnobRef} className="w-11 h-11 rounded-full bg-slate-200/85 border border-white shadow-md pointer-events-none" />
              </div>

              <div className="flex items-end gap-3 pointer-events-auto">
                <button
                  type="button"
                  aria-label="Dash"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    dashPressedRef.current = true;
                  }}
                  className="w-14 h-14 rounded-full bg-[#121620]/88 active:bg-amber-500 active:text-[#0A0D13] border border-amber-400/50 text-amber-300 font-mono text-[11px] font-bold touch-none select-none"
                >
                  DASH
                </button>
                <div
                  aria-label="Aim and Fire"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    touchAimRef.current.pointerId = e.pointerId;
                    handleStickUpdate(e.currentTarget, e.clientX, e.clientY, 'aim');
                  }}
                  onPointerMove={(e) => {
                    if (touchAimRef.current.pointerId !== e.pointerId) return;
                    handleStickUpdate(e.currentTarget, e.clientX, e.clientY, 'aim');
                  }}
                  onPointerUp={(e) => {
                    if (touchAimRef.current.pointerId !== e.pointerId) return;
                    touchAimRef.current.active = false;
                    touchAimRef.current.pointerId = -1;
                    if (aimKnobRef.current) aimKnobRef.current.style.transform = 'translate(0px, 0px)';
                  }}
                  onPointerCancel={() => {
                    touchAimRef.current.active = false;
                    touchAimRef.current.pointerId = -1;
                    if (aimKnobRef.current) aimKnobRef.current.style.transform = 'translate(0px, 0px)';
                  }}
                  className="w-28 h-28 rounded-full bg-[#121620]/82 border border-amber-400/35 flex items-center justify-center touch-none"
                >
                  <div ref={aimKnobRef} className="w-11 h-11 rounded-full bg-amber-400/90 border border-amber-100 shadow-md pointer-events-none" />
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
