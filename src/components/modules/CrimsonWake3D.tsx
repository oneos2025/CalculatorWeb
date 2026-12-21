import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { formatRaceTime } from '../../engines/apex-circuit/engine';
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
  createStoneMasonryTextures,
} from '../../utils/threeMaterials';
import {
  createAnimatedWaterMaterial,
  createBeveledBox,
  createConiferTreeGroup,
  createMountainRing,
  createSculptedBoulderGeometry,
  updateShaderTime,
} from '../../utils/threePrimitives';
import { createStudioScene } from '../../utils/threeSetup';
import { RunOutcome, ShellPhase } from '../ModuleShell';

interface CrimsonWake3DProps {
  phase: ShellPhase;
  runId: number;
  touchControls: boolean;
  onSessionEnd: (outcome: RunOutcome) => void;
}

interface GateBuoy {
  x: number;
  z: number;
  tx: number;
  tz: number;
  group: THREE.Group;
  ring: THREE.Mesh;
}

function buildSpeedboat(hullPbr: ReturnType<typeof createMetalPBRTextures>): THREE.Group {
  const g = new THREE.Group();
  const hullMat = new THREE.MeshPhysicalMaterial({
    color: 0xdc2626,
    map: hullPbr.map,
    normalMap: hullPbr.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: hullPbr.roughnessMap,
    roughness: 0.2,
    metalness: 0.5,
    clearcoat: 0.92,
    clearcoatRoughness: 0.08,
  });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.26, metalness: 0.35 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.36, metalness: 0.82 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.22, metalness: 0.9 });
  const navLightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfef3c7,
    emissiveIntensity: 1.5,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x7dd3fc,
    roughness: 0.08,
    metalness: 0.12,
    transmission: 0.42,
    transparent: true,
    opacity: 0.86,
  });

  // Sculpted tapered deep-V speedboat planform
  const planShape = new THREE.Shape();
  planShape.moveTo(0, 2.75);
  planShape.quadraticCurveTo(0.82, 1.45, 0.84, -0.3);
  planShape.lineTo(0.78, -1.78);
  planShape.lineTo(-0.78, -1.78);
  planShape.lineTo(-0.84, -0.3);
  planShape.quadraticCurveTo(-0.82, 1.45, 0, 2.75);

  const hullGeo = new THREE.ExtrudeGeometry(planShape, {
    depth: 0.42,
    bevelEnabled: true,
    bevelSegments: 4,
    steps: 1,
    bevelSize: 0.11,
    bevelThickness: 0.11,
  });
  hullGeo.rotateX(Math.PI * 0.5);
  const hull = new THREE.Mesh(hullGeo, hullMat);
  hull.position.set(0, 0.46, 0.1);
  hull.castShadow = true;
  g.add(hull);

  // White racing trim stripes along flanks + fiberglass deck inlay + recessed cockpit well
  const deckInlay = new THREE.Mesh(createBeveledBox(1.18, 0.12, 2.9, 0.05, 2), trimMat);
  deckInlay.position.set(0, 0.54, 0.18);
  g.add(deckInlay);

  const well = new THREE.Mesh(createBeveledBox(0.98, 0.14, 1.35, 0.05, 2), darkMat);
  well.position.set(0, 0.58, -0.18);
  g.add(well);

  // Helm dashboard console & steering wheel
  const consoleBox = new THREE.Mesh(createBeveledBox(0.72, 0.24, 0.26, 0.04, 2), darkMat);
  consoleBox.position.set(0, 0.72, 0.34);
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.024, 8, 16), brassMat);
  wheel.position.set(0.18, 0.84, 0.24);
  wheel.rotation.x = 0.42;
  g.add(consoleBox, wheel);

  // Twin racing bucket bolsters & driver figure inside cockpit
  for (const sx of [-0.26, 0.26]) {
    const seat = new THREE.Mesh(createBeveledBox(0.32, 0.36, 0.38, 0.08, 2), hullMat);
    seat.position.set(sx, 0.76, -0.34);
    g.add(seat);
  }
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), trimMat);
  helmet.position.set(0.22, 1.0, -0.25);
  g.add(helmet);

  // Swept aerodynamic polycarbonate wrap-around canopy
  const canopyProfile = new THREE.Shape();
  canopyProfile.moveTo(-0.65, 0);
  canopyProfile.lineTo(0.88, 0);
  canopyProfile.quadraticCurveTo(0.45, 0.46, -0.15, 0.48);
  canopyProfile.lineTo(-0.65, 0.26);
  canopyProfile.closePath();

  const canopyGeo = new THREE.ExtrudeGeometry(canopyProfile, {
    depth: 1.02,
    bevelEnabled: true,
    bevelSegments: 3,
    steps: 1,
    bevelSize: 0.06,
    bevelThickness: 0.06,
  });
  canopyGeo.center();
  canopyGeo.rotateY(-Math.PI * 0.5);
  const canopy = new THREE.Mesh(canopyGeo, glassMat);
  canopy.position.set(0, 0.76, 0.35);
  g.add(canopy);

  // Stainless/brass bow grab rail & bow navigation lamp
  const railCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.46, 0.62, 1.15),
    new THREE.Vector3(-0.24, 0.66, 2.05),
    new THREE.Vector3(0, 0.68, 2.38),
    new THREE.Vector3(0.24, 0.66, 2.05),
    new THREE.Vector3(0.46, 0.62, 1.15),
  ]);
  const rail = new THREE.Mesh(new THREE.TubeGeometry(railCurve, 16, 0.025, 6, false), brassMat);
  const bowLamp = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 8), navLightMat);
  bowLamp.position.set(0, 0.64, 2.55);
  g.add(rail, bowLamp);

  // Twin sculpted outboard racing motors + skegs + brass props
  const cowlGeo = createBeveledBox(0.28, 0.42, 0.46, 0.06, 2);
  const shaftGeo = new THREE.CylinderGeometry(0.05, 0.04, 0.46, 8);
  const propHubGeo = new THREE.CylinderGeometry(0.04, 0.05, 0.12, 8);
  propHubGeo.rotateX(Math.PI * 0.5);
  for (const side of [-0.36, 0.36]) {
    const motorGroup = new THREE.Group();
    motorGroup.position.set(side, 0.52, -1.78);
    const cowl = new THREE.Mesh(cowlGeo, darkMat);
    const stripe = new THREE.Mesh(createBeveledBox(0.3, 0.08, 0.48, 0.02, 1), hullMat);
    stripe.position.y = 0.08;
    const shaft = new THREE.Mesh(shaftGeo, darkMat);
    shaft.position.set(0, -0.3, 0);
    const prop = new THREE.Mesh(propHubGeo, brassMat);
    prop.position.set(0, -0.45, -0.1);
    motorGroup.add(cowl, stripe, shaft, prop);
    g.add(motorGroup);
  }

  return g;
}

export function CrimsonWake3D({ phase, runId, touchControls, onSessionEnd }: CrimsonWake3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const onSessionEndRef = useRef(onSessionEnd);
  onSessionEndRef.current = onSessionEnd;

  const [studioXp, setStudioXp] = useState(() => loadProgression().xp);
  const [packId, setPackId] = useState<'default' | 'master'>('default');
  const packRef = useRef<'default' | 'master'>('default');
  packRef.current = packId;
  const masterUnlocked = studioXp >= 400;

  const [hud, setHud] = useState({ lap: 1, gate: 1, totalGates: 10, knots: 0, elapsed: 0, boost: 100 });
  const vInRef = useRef({ turn: 0, throttle: 0, boost: false });

  useEffect(() => {
    return subscribeProgression((p) => setStudioXp(p.xp));
  }, []);

  useEffect(() => {
    const mountEl = mountRef.current;
    if (!mountEl) return;

    const isMaster = packRef.current === 'master' && loadProgression().xp >= 400;

    const studio = createStudioScene(mountEl, {
      backgroundColor: isMaster ? 0x050e1c : 0x0b2640,
      fogColor: isMaster ? 0x132645 : 0x5c9ac4,
      fogExp2: isMaster ? 0.0052 : 0.0046,
      exposure: isMaster ? 1.2 : 1.14,
      envTheme: isMaster ? 'space' : 'coastal',
      bloom: { strength: isMaster ? 0.44 : 0.36, radius: 0.44, threshold: isMaster ? 0.8 : 0.88 },
    });
    const { scene, isSoftwareGl, maxAnisotropy } = studio;

    const skyDome = createSkyGradientDome(
      isMaster ? '#030816' : '#0d2d52',
      isMaster ? '#172554' : '#4c8fc4',
      isMaster ? '#0f766e' : '#f8d2a0',
      {
        sunDir: isMaster ? [0.42, 0.14, -0.89] : [0.42, 0.32, -0.85],
        sunColor: isMaster ? 0x5eead4 : 0xfff0c4,
        cloudDensity: isMaster ? 0.42 : 0.65,
        starDensity: isMaster ? 0.65 : 0,
      }
    );
    scene.add(skyDome);

    const rig = addThreePointLighting(scene, {
      keyColor: isMaster ? 0x99f6e4 : 0xffe8c2,
      keyIntensity: isMaster ? 1.8 : 2.5,
      keyPos: [34, 48, 22],
      hemiSky: isMaster ? 0x38bdf8 : 0x93c5fd,
      hemiGround: isMaster ? 0x062030 : 0x0c4a6e,
      hemiIntensity: isMaster ? 0.68 : 0.74,
      rimColor: isMaster ? 0xf59e0b : 0x38bdf8,
      rimIntensity: isMaster ? 1.1 : 0.88,
      shadowBounds: 48,
      castShadow: !isSoftwareGl,
    });

    // Animated physical coastal ocean surface with Fresnel & foam
    const oceanGeo = new THREE.PlaneGeometry(460, 460, 72, 72);
    oceanGeo.rotateX(-Math.PI / 2);
    const oceanMat = createAnimatedWaterMaterial({
      color: isMaster ? 0x042f2e : 0x075985,
      emissive: isMaster ? 0x083344 : 0x03283d,
      waveAmp: 0.36,
      waveFreq: 0.12,
      foamColor: 0xe6f7ff,
      skyReflectColor: 0x7dd3fc,
    });
    const ocean = new THREE.Mesh(oceanGeo, oceanMat);
    ocean.receiveShadow = true;
    scene.add(ocean);

    // Distant Coastal Bay Mountain Horizon Ring
    scene.add(
      createMountainRing({
        innerRadius: 138,
        outerRadius: 270,
        height: 44,
        seed: 2.9,
        baseColor: 0x243b4a,
        midColor: 0x456673,
        peakColor: 0xdbeafe,
        snowLine: 0.76,
      })
    );

    // High-detail mossy volcanic sea-stack islands + shoreline foam collars + coastal pine stands
    const rockPbr = createRockPBRTextures([90, 98, 110], [48, 84, 52], maxAnisotropy, 3, 3);
    const islandCount = 34;
    const islandGeo = createSculptedBoulderGeometry(8.2, 3, 17, {
      flattenBottom: true,
      squashY: 2.0,
      crag: 0.38,
      baseColor: 0x626e7e,
      topColor: 0x3b6e44,
      creviceColor: 0x252d38,
    });
    const islandMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: rockPbr.map,
      normalMap: rockPbr.normalMap,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: rockPbr.roughnessMap,
      roughness: 0.88,
      metalness: 0.05,
    });
    const islands = new THREE.InstancedMesh(islandGeo, islandMat, islandCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < islandCount; i++) {
      const a = (i / islandCount) * Math.PI * 2;
      const rad = i % 3 === 0 ? 22 : 108 + (i % 4) * 18;
      const sc = 0.65 + (i % 5) * 0.25;
      const ix = Math.cos(a) * rad;
      const iz = Math.sin(a) * rad;
      dummy.position.set(ix, 3.6 * sc, iz);
      dummy.rotation.set(0, i, 0);
      dummy.scale.set(sc, sc * 0.85, sc);
      dummy.updateMatrix();
      islands.setMatrixAt(i, dummy.matrix);

      if (i % 5 === 0) {
        const tree = createConiferTreeGroup({ scale: sc * 0.72 });
        tree.position.set(ix + 1.5, 4.8 * sc, iz - 1.0);
        scene.add(tree);
      }
    }
    islands.instanceMatrix.needsUpdate = true;
    scene.add(islands);

    // Harbor Lighthouse & Stone Foundation Stack at north-center harbor islet
    const stonePbr = createStoneMasonryTextures(maxAnisotropy, 3, 5, [195, 202, 212]);
    const lighthouseGrp = new THREE.Group();
    lighthouseGrp.position.set(0, 0, -24);
    const lhRock = new THREE.Mesh(islandGeo, islandMat);
    lhRock.scale.set(1.25, 0.65, 1.25);
    lhRock.position.y = 1.6;
    const lhTower = new THREE.Mesh(
      new THREE.CylinderGeometry(1.5, 2.25, 15, 18),
      new THREE.MeshStandardMaterial({
        map: stonePbr.map,
        normalMap: stonePbr.normalMap,
        roughnessMap: stonePbr.roughnessMap,
        roughness: 0.78,
      })
    );
    lhTower.position.y = 10.5;
    lhTower.castShadow = !isSoftwareGl;
    const lhGallery = new THREE.Mesh(
      new THREE.CylinderGeometry(2.0, 1.85, 0.8, 18),
      new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.35 })
    );
    lhGallery.position.y = 18.2;
    const lhLantern = new THREE.Mesh(
      new THREE.CylinderGeometry(1.25, 1.25, 1.9, 14),
      new THREE.MeshStandardMaterial({
        color: 0xfef9c3,
        emissive: 0xfde047,
        emissiveIntensity: 2.1,
        roughness: 0.1,
      })
    );
    lhLantern.position.y = 19.5;
    const lhCap = new THREE.Mesh(
      new THREE.ConeGeometry(1.6, 1.8, 16),
      new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.38 })
    );
    lhCap.position.y = 21.3;
    lighthouseGrp.add(lhRock, lhTower, lhGallery, lhLantern, lhCap);
    scene.add(lighthouseGrp);

    // 10 Harbor Checkpoint Gates with LatheGeometry tapered spar buoys, top strobes & curved pylon hoop
    const gateCount = 10;
    const gates: GateBuoy[] = [];
    const buoyPts = [
      new THREE.Vector2(0.01, -0.4),
      new THREE.Vector2(0.62, 0.1),
      new THREE.Vector2(0.56, 0.65),
      new THREE.Vector2(0.32, 1.35),
      new THREE.Vector2(0.36, 1.8),
      new THREE.Vector2(0.01, 2.05),
    ];
    const buoyGeo = new THREE.LatheGeometry(buoyPts, 16);
    const activeMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 1.45,
      roughness: 0.25,
      metalness: 0.4,
    });
    const idleMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.42, metalness: 0.45 });
    const strobeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xfbbf24,
      emissiveIntensity: 1.5,
    });
    const ringGeo = new THREE.TorusGeometry(4.2, 0.22, 12, 32);
    const strobeGeo = new THREE.SphereGeometry(0.22, 10, 8);

    for (let i = 0; i < gateCount; i++) {
      const a = (i / gateCount) * Math.PI * 2;
      const rad = 64 + Math.sin(a * 3) * 16;
      const gx = Math.cos(a) * rad;
      const gz = Math.sin(a) * rad;
      const tx = -Math.sin(a);
      const tz = Math.cos(a);
      const gg = new THREE.Group();
      gg.position.set(gx, 0, gz);
      gg.rotation.y = Math.atan2(tx, tz);

      const lb = new THREE.Mesh(buoyGeo, idleMat);
      lb.position.set(-4.8, 0.1, 0);
      const ls = new THREE.Mesh(strobeGeo, strobeMat);
      ls.position.set(-4.8, 2.25, 0);
      const rb = new THREE.Mesh(buoyGeo, idleMat);
      rb.position.set(4.8, 0.1, 0);
      const rs = new THREE.Mesh(strobeGeo, strobeMat);
      rs.position.set(4.8, 2.25, 0);
      const ring = new THREE.Mesh(ringGeo, i === 0 ? activeMat : idleMat);
      ring.position.set(0, 1.25, 0);
      gg.add(lb, ls, rb, rs, ring);
      scene.add(gg);

      gates.push({ x: gx, z: gz, tx, tz, group: gg, ring });
    }

    // Detailed horned naval contact sea mines
    const mines: { x: number; z: number; mesh: THREE.Group }[] = [];
    const mineCoreGeo = new THREE.IcosahedronGeometry(0.78, 1);
    const mineBandGeo = new THREE.TorusGeometry(0.78, 0.08, 8, 20);
    const mineHornGeo = new THREE.ConeGeometry(0.11, 0.42, 8);
    const mineMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.42,
      metalness: 0.72,
    });
    const hornMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0x991b1b,
      emissiveIntensity: 1.25,
      roughness: 0.3,
    });
    const hornDirs: [number, number, number][] = [
      [0, 1, 0],
      [1, 0.3, 0],
      [-1, 0.3, 0],
      [0, 0.3, 1],
      [0, 0.3, -1],
      [0.7, -0.4, 0.7],
      [-0.7, -0.4, -0.7],
    ];
    const upVec = new THREE.Vector3(0, 1, 0);
    const dirVec = new THREE.Vector3();
    for (let i = 0; i < 14; i++) {
      const a = ((i + 0.5) / 14) * Math.PI * 2;
      const rad = 64 + (i % 2 === 0 ? 7.5 : -7.5);
      const mx = Math.cos(a) * rad;
      const mz = Math.sin(a) * rad;
      const mg = new THREE.Group();
      mg.position.set(mx, 0.35, mz);
      const sphere = new THREE.Mesh(mineCoreGeo, mineMat);
      const collar = new THREE.Mesh(mineBandGeo, mineMat);
      collar.rotation.x = Math.PI * 0.5;
      mg.add(sphere, collar);
      for (const [hx, hy, hz] of hornDirs) {
        dirVec.set(hx, hy, hz).normalize();
        const horn = new THREE.Mesh(mineHornGeo, hornMat);
        horn.position.copy(dirVec).multiplyScalar(0.84);
        horn.quaternion.setFromUnitVectors(upVec, dirVec);
        mg.add(horn);
      }
      scene.add(mg);
      mines.push({ x: mx, z: mz, mesh: mg });
    }

    const hullPbr = createMetalPBRTextures('#dc2626', maxAnisotropy, 1, 1);
    const boat = buildSpeedboat(hullPbr);
    scene.add(boat);

    const particles = createParticlePool(scene, 130);

    const camera = new THREE.PerspectiveCamera(62, 1, 0.3, 520);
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

    let bx = 0;
    let bz = 0;
    let heading = 0;
    let speed = 0;
    let boost = 100;
    let lap = 1;
    let nextGateIdx = 0;
    let raceTime = 0;
    let stunTimer = 0;
    let hudTimer = 0;
    let ended = false;
    const totalLaps = 2;

    const highlightGate = (idx: number) => {
      gates.forEach((g, gi) => {
        g.ring.material = gi === idx ? activeMat : idleMat;
        g.ring.scale.setScalar(gi === idx ? 1.15 : 0.85);
      });
    };

    const resetRun = () => {
      const startGate = gates[gateCount - 1];
      bx = startGate.x;
      bz = startGate.z;
      heading = Math.atan2(gates[0].x - bx, gates[0].z - bz);
      speed = 0;
      boost = 100;
      lap = 1;
      nextGateIdx = 0;
      raceTime = 0;
      stunTimer = 0;
      ended = false;
      particles.reset();
      highlightGate(0);
      boat.position.set(bx, 0.15, bz);
      boat.rotation.set(0, heading, 0);
      camera.position.set(bx - Math.sin(heading) * 10.5, 4.4, bz - Math.cos(heading) * 10.5);
      camera.lookAt(bx + Math.sin(heading) * 9, 0.9, bz + Math.cos(heading) * 9);
      skyDome.position.copy(camera.position);
      setHud({ lap: 1, gate: 1, totalGates: gateCount, knots: 0, elapsed: 0, boost: 100 });
    };
    resetRun();

    const finishRun = () => {
      if (ended) return;
      ended = true;
      const baseScore = Math.max(400, Math.round(3500 - raceTime * 35));
      const score = isMaster ? Math.round(baseScore * 1.25) : baseScore;
      onSessionEndRef.current({
        score,
        won: true,
        timeMs: Math.round(raceTime * 1000),
        summaryLabel: `${isMaster ? 'Harbor Twilight · ' : ''}Completed 2-lap volcanic harbor circuit in ${formatRaceTime(raceTime)}`,
        metrics: [
          { label: 'Time', value: formatRaceTime(raceTime) },
          { label: 'Laps', value: '2 / 2' },
          { label: 'Score', value: score.toLocaleString() },
        ],
      });
    };

    const camTarget = new THREE.Vector3();

    let tempoScale = getActiveModifierTempoScale();
    const unsubTempo = subscribeProgression((next) => {
      tempoScale = getActiveModifierTempoScale(next);
    });

    const stopLoop = studio.startLoop((rawDt, elapsed) => {
      updateShaderTime(skyDome.material, elapsed);
      updateShaderTime(oceanMat, elapsed);
      for (let i = 0; i < mines.length; i++) {
        mines[i].mesh.position.y = 0.32 + Math.sin(elapsed * 2.5 + i) * 0.18;
        mines[i].mesh.rotation.y += rawDt * 0.8;
      }

      if (phaseRef.current === 'title') {
        const a = elapsed * 0.35;
        boat.position.set(Math.cos(a) * 62, 0.25 + Math.sin(elapsed * 3) * 0.1, Math.sin(a) * 62);
        boat.rotation.set(-0.04, -a, 0.18);
        camera.position.set(Math.cos(a - 0.18) * 70, 5.2, Math.sin(a - 0.18) * 70);
        camera.lookAt(boat.position);
        skyDome.position.copy(camera.position);
        studio.render(camera);
        return;
      }

      if (phaseRef.current !== 'active') {
        studio.render(camera);
        return;
      }

      const dt = Math.min(0.065, rawDt * tempoScale);
      raceTime += rawDt;
      stunTimer = Math.max(0, stunTimer - dt);
      const vi = vInRef.current;
      const gp = getGamepadInput();

      const thr =
        keys['KeyW'] || keys['ArrowUp'] || vi.throttle > 0 || (gp.connected && (gp.zr || gp.ly < -0.35))
          ? 1
          : keys['KeyS'] || keys['ArrowDown'] || (gp.connected && (gp.zl || gp.ly > 0.35))
          ? -0.5
          : 0;
      let turn = vi.turn - (gp.connected ? gp.lx : 0);
      if (keys['KeyA'] || keys['ArrowLeft']) turn += 1;
      if (keys['KeyD'] || keys['ArrowRight']) turn -= 1;
      turn = THREE.MathUtils.clamp(turn, -1, 1);

      const boosting =
        (keys['Space'] || keys['ShiftLeft'] || vi.boost || (gp.connected && (gp.a || gp.b))) &&
        boost > 4 &&
        thr >= 0;
      if (boosting) boost = Math.max(0, boost - dt * 32);
      else boost = Math.min(100, boost + dt * 10);

      const maxSpd = (boosting ? 48 : 35) * (stunTimer > 0 ? 0.55 : 1);
      if (thr > 0) speed += (maxSpd - speed) * Math.min(1, dt * 2.4);
      else if (thr < 0) speed -= 24 * dt;
      else speed *= Math.pow(0.5, dt);
      speed = THREE.MathUtils.clamp(speed, -8, 50);

      heading += turn * 2.1 * dt;
      bx += Math.sin(heading) * speed * dt;
      bz += Math.cos(heading) * speed * dt;

      const rDist = Math.hypot(bx, bz);
      if (rDist > 105) {
        bx *= 105 / rDist;
        bz *= 105 / rDist;
      }

      if (speed > 8) {
        particles.spawn(
          bx - Math.sin(heading) * 1.8 + (Math.random() - 0.5) * 0.7,
          0.35,
          bz - Math.cos(heading) * 1.8 + (Math.random() - 0.5) * 0.7,
          (Math.random() - 0.5) * 3,
          1.8 + Math.random() * 1.5,
          (Math.random() - 0.5) * 3,
          0xe0f2fe,
          boosting ? 0.95 : 0.65,
          0.38
        );
      }

      boat.position.set(bx, 0.22 + Math.sin(elapsed * 5.2) * 0.09, bz);
      boat.rotation.set(-speed * 0.004, heading, turn * 0.26);

      const tg = gates[nextGateIdx];
      tg.ring.rotation.z = elapsed * 2.2;
      if (Math.hypot(bx - tg.x, bz - tg.z) < 6.4) {
        soundEngine.play('collect');
        boost = Math.min(100, boost + 18);
        nextGateIdx++;
        if (nextGateIdx >= gateCount) {
          nextGateIdx = 0;
          lap++;
          soundEngine.play('win');
        }
        highlightGate(nextGateIdx);
      }

      if (stunTimer <= 0) {
        for (const m of mines) {
          if (Math.hypot(bx - m.x, bz - m.z) < 2.1) {
            stunTimer = 1.4;
            speed *= 0.4;
            soundEngine.play('hit');
            particles.spawn(bx, 0.8, bz, (Math.random() - 0.5) * 10, 6, (Math.random() - 0.5) * 10, 0xf97316, 1.3, 0.5);
            break;
          }
        }
      }

      particles.update(dt, -9);

      camera.position.lerp(
        camTarget.set(bx - Math.sin(heading) * 10.5, 4.4, bz - Math.cos(heading) * 10.5),
        Math.min(1, dt * 7.5)
      );
      camera.lookAt(bx + Math.sin(heading) * 9, 0.9, bz + Math.cos(heading) * 9);
      skyDome.position.copy(camera.position);
      rig.updateKeyTarget(bx, 0, bz, 34, 48, 22);

      hudTimer += dt;
      if (hudTimer >= 0.07) {
        hudTimer = 0;
        setHud({
          lap: Math.min(lap, totalLaps),
          gate: nextGateIdx + 1,
          totalGates: gateCount,
          knots: Math.max(0, Math.round(speed * 1.9)),
          elapsed: raceTime,
          boost: Math.round(boost),
        });
      }

      if (lap > totalLaps) {
        finishRun();
      }

      studio.render(camera);
    });

    return () => {
      unsubTempo();
      stopLoop();
      ro.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      studio.dispose();
    };
  }, [runId, packId]);

  return (
    <div className="relative w-full h-full">
      <div ref={mountRef} className="w-full h-full" />

      {phase === 'active' && (
        <>
          <div className="fixed top-3 left-3 sm:top-4 sm:left-4 z-10 flex flex-col gap-2">
            <div className="pointer-events-none flex flex-wrap gap-2">
              <div className="bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Lap · Gate</div>
                <div className="font-mono text-base font-bold text-amber-400 tabular-nums">
                  L{hud.lap}/2 · G{hud.gate}/{hud.totalGates}
                </div>
              </div>
              <div className="bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Time</div>
                <div className="font-mono text-base font-bold text-sky-300 tabular-nums">
                  {formatRaceTime(hud.elapsed)}
                </div>
              </div>
              <div className="bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Speed · Hydro</div>
                <div className="font-mono text-sm font-semibold text-white tabular-nums">
                  {hud.knots} kn · {hud.boost}%
                </div>
              </div>
            </div>
            <StagePackBar
              defaultLabel="Day Harbor"
              masterLabel="Twilight Bay"
              activePack={packId}
              unlocked={masterUnlocked}
              unlockPts={400}
              masterAccentClass="bg-teal-400 text-[#031715]"
              onSelect={setPackId}
            />
          </div>

          {touchControls && (
            <div className="fixed bottom-4 left-4 right-4 z-10 flex justify-between pointer-events-none">
              <div className="flex gap-2 pointer-events-auto">
                <button
                  type="button"
                  onPointerDown={() => (vInRef.current.turn = 1)}
                  onPointerUp={() => (vInRef.current.turn = 0)}
                  className="w-14 h-12 rounded-lg bg-[#131924]/90 border border-white/20 text-xs font-bold text-white"
                >
                  Port
                </button>
                <button
                  type="button"
                  onPointerDown={() => (vInRef.current.turn = -1)}
                  onPointerUp={() => (vInRef.current.turn = 0)}
                  className="w-14 h-12 rounded-lg bg-[#131924]/90 border border-white/20 text-xs font-bold text-white"
                >
                  Stbd
                </button>
              </div>
              <div className="flex gap-2 pointer-events-auto">
                <button
                  type="button"
                  onPointerDown={() => (vInRef.current.boost = true)}
                  onPointerUp={() => (vInRef.current.boost = false)}
                  className="px-4 h-12 rounded-lg bg-sky-500 text-[#0A0D13] text-xs font-bold"
                >
                  Boost
                </button>
                <button
                  type="button"
                  onPointerDown={() => (vInRef.current.throttle = 1)}
                  onPointerUp={() => (vInRef.current.throttle = 0)}
                  className="px-5 h-12 rounded-lg bg-amber-500 text-[#0A0D13] text-xs font-bold"
                >
                  Throttle
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
