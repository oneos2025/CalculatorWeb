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
  createCanvasTexture,
  createMetalPBRTextures,
  createParticlePool,
  createRockPBRTextures,
  createSandstoneStrataTextures,
  createSkyGradientDome,
  createTerrainStripeTexture,
} from '../../utils/threeMaterials';
import {
  createAirfoilWingGeometry,
  createBeveledBox,
  createMountainRing,
  createSculptedBoulderGeometry,
  createThrusterPlume,
  updateShaderTime,
} from '../../utils/threePrimitives';
import { createStudioScene } from '../../utils/threeSetup';
import { RunOutcome, ShellPhase } from '../ModuleShell';

interface DuneRally3DProps {
  phase: ShellPhase;
  runId: number;
  touchControls: boolean;
  onSessionEnd: (outcome: RunOutcome) => void;
}

interface TrackSample {
  x: number;
  z: number;
  tx: number;
  tz: number;
  nx: number;
  nz: number;
  dist: number;
}

interface RivalBuggy {
  mesh: THREE.Group;
  wheels: THREE.Group[];
  s: number;
  offset: number;
  baseSpeed: number;
  lap: number;
  x: number;
  z: number;
}

function createCheckeredBannerTexture(anisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, c.width, c.height);
  const cols = 32;
  const cellW = c.width / cols;
  const cellH = 28;
  for (let r = 0; r < 2; r++) {
    for (let col = 0; col < cols; col++) {
      ctx.fillStyle = (r + col) % 2 === 0 ? '#f8fafc' : '#1e293b';
      ctx.fillRect(col * cellW, r * cellH, cellW, cellH);
    }
  }
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(0, 56, c.width, 72);
  ctx.fillStyle = '#0f172a';
  ctx.font = '800 46px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('CANYON RALLY', c.width * 0.5, 94);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function buildBuggyModel(
  paintColor: number,
  trimColor: number,
  cagePbr: ReturnType<typeof createMetalPBRTextures>
): { group: THREE.Group; wheels: THREE.Group[]; exhaustPlumes: THREE.Group[] } {
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: paintColor,
    roughness: 0.24,
    metalness: 0.42,
    clearcoat: 0.85,
    clearcoatRoughness: 0.12,
  });
  const cageMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    map: cagePbr.map,
    normalMap: cagePbr.normalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughnessMap: cagePbr.roughnessMap,
    roughness: 0.38,
    metalness: 0.84,
  });
  const trimMat = new THREE.MeshStandardMaterial({ color: trimColor, roughness: 0.28, metalness: 0.58 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x11151d, roughness: 0.88, metalness: 0.08 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.2, metalness: 0.9 });
  const ledMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0x7dd3fc,
    emissiveIntensity: 1.55,
    roughness: 0.14,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0xfef2f2,
    emissive: 0xef4444,
    emissiveIntensity: 1.35,
  });

  // Sculpted side-profile chassis tub & sloped desert nose cowl
  const bodyProfile = new THREE.Shape();
  bodyProfile.moveTo(-1.48, 0.32);
  bodyProfile.lineTo(1.52, 0.32);
  bodyProfile.lineTo(1.66, 0.54);
  bodyProfile.lineTo(1.22, 0.78);
  bodyProfile.lineTo(0.45, 0.92);
  bodyProfile.lineTo(-0.72, 0.92);
  bodyProfile.lineTo(-1.42, 0.78);
  bodyProfile.closePath();

  const bodyGeo = new THREE.ExtrudeGeometry(bodyProfile, {
    depth: 1.38,
    bevelEnabled: true,
    bevelSegments: 3,
    steps: 1,
    bevelSize: 0.08,
    bevelThickness: 0.08,
  });
  bodyGeo.center();
  bodyGeo.rotateY(-Math.PI * 0.5);
  const hull = new THREE.Mesh(bodyGeo, bodyMat);
  hull.position.y = 0.66;
  hull.castShadow = true;
  group.add(hull);

  // Underbody skid plate & front tubular bullbar
  const skid = new THREE.Mesh(createBeveledBox(1.26, 0.18, 3.05, 0.06, 2), cageMat);
  skid.position.set(0, 0.36, 0.02);
  group.add(skid);

  const bullbarCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.62, 0.44, 1.56),
    new THREE.Vector3(-0.48, 0.68, 1.72),
    new THREE.Vector3(0.48, 0.68, 1.72),
    new THREE.Vector3(0.62, 0.44, 1.56),
  ]);
  const bullbar = new THREE.Mesh(new THREE.TubeGeometry(bullbarCurve, 14, 0.048, 8, false), cageMat);
  group.add(bullbar);

  // Hood air intake scoop + side racing vents
  const scoop = new THREE.Mesh(createBeveledBox(0.56, 0.14, 0.48, 0.04, 2), cageMat);
  scoop.position.set(0, 0.95, 0.66);
  group.add(scoop);

  // Flared beveled fenders over wheel wells
  for (const sx of [-0.72, 0.72]) {
    for (const sz of [0.98, -1.0]) {
      const fender = new THREE.Mesh(createBeveledBox(0.32, 0.12, 0.74, 0.04, 2), trimMat);
      fender.position.set(sx, 0.88, sz);
      fender.rotation.z = sx > 0 ? -0.18 : 0.18;
      group.add(fender);
    }
  }

  // Tubular steel roll cage hoops + roof canopy
  for (const sx of [-0.54, 0.54]) {
    const hoopCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx, 0.86, 0.48),
      new THREE.Vector3(sx * 0.92, 1.42, 0.12),
      new THREE.Vector3(sx * 0.92, 1.42, -0.58),
      new THREE.Vector3(sx, 0.86, -1.16),
    ]);
    const hoop = new THREE.Mesh(new THREE.TubeGeometry(hoopCurve, 16, 0.046, 8, false), cageMat);
    hoop.castShadow = true;
    group.add(hoop);
  }
  const roofCap = new THREE.Mesh(createBeveledBox(1.12, 0.09, 0.82, 0.04, 2), bodyMat);
  roofCap.position.set(0, 1.44, -0.22);
  roofCap.castShadow = true;
  group.add(roofCap);

  // Driver & navigator helmets inside roll cage
  const visorMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.12, metalness: 0.85 });
  for (const sx of [-0.22, 0.22]) {
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), trimMat);
    helmet.position.set(sx, 1.15, -0.18);
    const visor = new THREE.Mesh(createBeveledBox(0.22, 0.09, 0.1, 0.02, 1), visorMat);
    visor.position.set(sx, 1.15, -0.04);
    group.add(helmet, visor);
  }

  // Roof LED lightbar pod + front bumper spotlights + twin rear exhausts with nitro plumes
  const lightHousing = new THREE.Mesh(createBeveledBox(0.98, 0.11, 0.15, 0.03, 2), cageMat);
  lightHousing.position.set(0, 1.5, 0.18);
  const lightLens = new THREE.Mesh(createBeveledBox(0.88, 0.07, 0.06, 0.02, 1), ledMat);
  lightLens.position.set(0, 1.5, 0.24);
  group.add(lightHousing, lightLens);

  const exhaustPlumes: THREE.Group[] = [];
  for (const sx of [-0.28, 0.28]) {
    const headLamp = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.08, 12), ledMat);
    headLamp.rotation.x = Math.PI * 0.5;
    headLamp.position.set(sx, 0.68, 1.66);
    const tailLamp = new THREE.Mesh(createBeveledBox(0.22, 0.08, 0.06, 0.02, 1), tailMat);
    tailLamp.position.set(sx * 1.4, 0.72, -1.52);

    const exPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.34, 10), rimMat);
    exPipe.rotation.x = Math.PI * 0.5;
    exPipe.position.set(sx * 0.9, 0.5, -1.56);

    const plume = createThrusterPlume(0x38bdf8, 0xe0f2fe, 0.12, 0.85);
    plume.rotation.y = Math.PI;
    plume.position.set(sx * 0.9, 0.5, -1.72);
    plume.visible = false;
    exhaustPlumes.push(plume);
    group.add(headLamp, tailLamp, exPipe, plume);
  }

  // Sculpted cambered airfoil rear wing on twin pylons
  const wingGeo = createAirfoilWingGeometry(1.66, 0.42, 0.32, 0.08, -0.06);
  wingGeo.rotateY(Math.PI * 0.5);
  const wing = new THREE.Mesh(wingGeo, trimMat);
  wing.position.set(0, 1.38, -1.36);
  wing.rotation.x = -0.12;
  wing.castShadow = true;
  group.add(wing);

  // Contoured knobby LatheGeometry tire profile
  const tirePts = [
    new THREE.Vector2(0.24, -0.17),
    new THREE.Vector2(0.39, -0.18),
    new THREE.Vector2(0.47, -0.14),
    new THREE.Vector2(0.48, 0),
    new THREE.Vector2(0.47, 0.14),
    new THREE.Vector2(0.39, 0.18),
    new THREE.Vector2(0.24, 0.17),
  ];
  const tireGeo = new THREE.LatheGeometry(tirePts, 20);
  tireGeo.rotateZ(Math.PI * 0.5);

  const hubProfile = [
    new THREE.Vector2(0.01, -0.12),
    new THREE.Vector2(0.24, -0.15),
    new THREE.Vector2(0.25, 0.15),
    new THREE.Vector2(0.12, 0.17),
    new THREE.Vector2(0.01, 0.19),
  ];
  const hubGeo = new THREE.LatheGeometry(hubProfile, 14);
  hubGeo.rotateZ(Math.PI * 0.5);

  // Slanted rear spare tire
  const spareGroup = new THREE.Group();
  const spareTire = new THREE.Mesh(tireGeo, tireMat);
  const spareHub = new THREE.Mesh(hubGeo, rimMat);
  spareGroup.add(spareTire, spareHub);
  spareGroup.scale.setScalar(0.76);
  spareGroup.rotation.set(Math.PI * 0.5 - 0.55, 0, Math.PI * 0.5);
  spareGroup.position.set(0, 0.96, -1.18);
  group.add(spareGroup);

  // 4 Articulated off-road wheels with suspension arms & coil springs
  const wheels: THREE.Group[] = [];
  const wheelPos: [number, number, number][] = [
    [-0.98, 0.46, 1.02],
    [0.98, 0.46, 1.02],
    [-1.0, 0.48, -1.04],
    [1.0, 0.48, -1.04],
  ];
  for (const [wx, wy, wz] of wheelPos) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.55, 8), cageMat);
    arm.rotation.z = Math.PI * 0.5;
    arm.position.set(wx * 0.62, wy, wz);
    const shock = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.44, 8), trimMat);
    shock.position.set(wx * 0.72, wy + 0.24, wz);
    shock.rotation.z = wx > 0 ? 0.34 : -0.34;
    group.add(arm, shock);

    const wGroup = new THREE.Group();
    wGroup.position.set(wx, wy, wz);
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;
    const hub = new THREE.Mesh(hubGeo, rimMat);
    wGroup.add(tire, hub);
    group.add(wGroup);
    wheels.push(wGroup);
  }

  return { group, wheels, exhaustPlumes };
}

function buildTrackSamples(): { samples: TrackSample[]; totalLen: number } {
  const controlPoints = [
    new THREE.Vector3(0, 0, 58),
    new THREE.Vector3(52, 0, 52),
    new THREE.Vector3(82, 0, 18),
    new THREE.Vector3(68, 0, -28),
    new THREE.Vector3(24, 0, -48),
    new THREE.Vector3(-18, 0, -68),
    new THREE.Vector3(-68, 0, -48),
    new THREE.Vector3(-82, 0, 0),
    new THREE.Vector3(-56, 0, 44),
  ];
  const curve = new THREE.CatmullRomCurve3(controlPoints, true, 'catmullrom', 0.5);
  const count = 240;
  const pts = curve.getSpacedPoints(count);
  const samples: TrackSample[] = [];
  let accumDist = 0;

  for (let i = 0; i < count; i++) {
    const p = pts[i];
    const next = pts[(i + 1) % count];
    const dx = next.x - p.x;
    const dz = next.z - p.z;
    const len = Math.max(0.001, Math.hypot(dx, dz));
    const tx = dx / len;
    const tz = dz / len;
    samples.push({
      x: p.x,
      z: p.z,
      tx,
      tz,
      nx: -tz,
      nz: tx,
      dist: accumDist,
    });
    accumDist += len;
  }

  return { samples, totalLen: accumDist };
}

export function DuneRally3D({ phase, runId, touchControls, onSessionEnd }: DuneRally3DProps) {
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

  const [hud, setHud] = useState({
    lap: 1,
    pos: 1,
    speed: 0,
    nitro: 100,
    elapsed: 0,
  });

  const vInputRef = useRef({ left: false, right: false, accel: false, brake: false, boost: false });

  useEffect(() => {
    return subscribeProgression((p) => setStudioXp(p.xp));
  }, []);

  useEffect(() => {
    const mountEl = mountRef.current;
    if (!mountEl) return;

    const isMaster = packRef.current === 'master' && loadProgression().xp >= 400;

    const studio = createStudioScene(mountEl, {
      backgroundColor: isMaster ? 0x1e0e18 : 0x3b1f14,
      fogColor: isMaster ? 0x7c2d3a : 0xd98c5f,
      fogExp2: isMaster ? 0.0052 : 0.0046,
      exposure: isMaster ? 1.18 : 1.12,
      envTheme: 'canyon',
      bloom: { strength: isMaster ? 0.44 : 0.34, radius: 0.44, threshold: isMaster ? 0.82 : 0.88 },
    });
    const { scene, isSoftwareGl, maxAnisotropy } = studio;

    const skyDome = createSkyGradientDome(
      isMaster ? '#120826' : '#23203d',
      isMaster ? '#9f1239' : '#c2653b',
      isMaster ? '#fb923c' : '#f4bd86',
      {
        sunDir: isMaster ? [-0.42, 0.16, -0.89] : [-0.48, 0.34, -0.81],
        sunColor: isMaster ? 0xfb7185 : 0xffe4b2,
        cloudDensity: isMaster ? 0.45 : 0.6,
        starDensity: isMaster ? 0.55 : 0,
      }
    );
    scene.add(skyDome);

    const rig = addThreePointLighting(scene, {
      keyColor: isMaster ? 0xfda4af : 0xffd5a0,
      keyIntensity: isMaster ? 2.15 : 2.55,
      keyPos: [38, 48, 28],
      hemiSky: isMaster ? 0xfb923c : 0xfdc89c,
      hemiGround: isMaster ? 0x2a1019 : 0x5c2f1b,
      hemiIntensity: isMaster ? 0.68 : 0.75,
      rimColor: isMaster ? 0x38bdf8 : 0x60a5fa,
      rimIntensity: isMaster ? 1.05 : 0.72,
      shadowBounds: 52,
      castShadow: !isSoftwareGl,
    });

    const { map: sandMap, normalMap: sandNormal, roughnessMap: sandRough } = createSandstoneStrataTextures(
      maxAnisotropy,
      8,
      8
    );
    const canyonRockPbr = createRockPBRTextures([162, 78, 44], [96, 40, 22], maxAnisotropy, 3, 3);
    const trackTex = createTerrainStripeTexture('#69452f', '#4f3321', maxAnisotropy, 6, 38);
    const cagePbr = createMetalPBRTextures('#334155', maxAnisotropy, 2, 2);

    const { samples, totalLen } = buildTrackSamples();
    const roadHalfWidth = 7.2;

    // Displaced vertex-colored desert terrain mesh: flush under raceway, rises into sculpted layered red dunes outside
    const groundGeo = new THREE.PlaneGeometry(390, 390, 96, 96);
    groundGeo.rotateX(-Math.PI * 0.5);
    const gPos = groundGeo.attributes.position as THREE.BufferAttribute;
    const gColors = new Float32Array(gPos.count * 3);
    const sandLow = new THREE.Color(0xf0c99d);
    const sandMid = new THREE.Color(0xd17e4d);
    const sandHigh = new THREE.Color(0x9b4528);
    const tmpCol = new THREE.Color();

    for (let i = 0; i < gPos.count; i++) {
      const gx = gPos.getX(i);
      const gz = gPos.getZ(i);
      let minDist = Infinity;
      for (let s = 0; s < samples.length; s += 3) {
        const d = Math.hypot(gx - samples[s].x, gz - samples[s].z);
        if (d < minDist) minDist = d;
      }
      let gy = 0;
      if (minDist > roadHalfWidth + 4.5) {
        const t = Math.min(1, (minDist - (roadHalfWidth + 4.5)) / 24);
        const swell = (Math.sin(gx * 0.055) * Math.cos(gz * 0.048) + 1.0) * 2.4;
        const outerRim = minDist > 36 ? Math.min(14, (minDist - 36) * 0.16) : 0;
        gy = t * (swell + outerRim);
        gPos.setY(i, gy);
      }
      const hFrac = THREE.MathUtils.clamp(gy / 12, 0, 1);
      if (hFrac < 0.45) {
        tmpCol.copy(sandLow).lerp(sandMid, hFrac / 0.45);
      } else {
        tmpCol.copy(sandMid).lerp(sandHigh, (hFrac - 0.45) / 0.55);
      }
      gColors[i * 3] = tmpCol.r;
      gColors[i * 3 + 1] = tmpCol.g;
      gColors[i * 3 + 2] = tmpCol.b;
    }
    groundGeo.setAttribute('color', new THREE.BufferAttribute(gColors, 3));
    groundGeo.computeVertexNormals();
    const ground = new THREE.Mesh(
      groundGeo,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        map: sandMap,
        normalMap: sandNormal,
        normalScale: new THREE.Vector2(0.24, 0.24),
        roughnessMap: sandRough,
        roughness: 0.9,
        metalness: 0.03,
      })
    );
    ground.receiveShadow = true;
    scene.add(ground);

    // Outer Red Mesa Mountain Ring framing the canyon desert horizon
    scene.add(
      createMountainRing({
        innerRadius: 130,
        outerRadius: 265,
        height: 48,
        seed: 4.3,
        baseColor: 0x5c2514,
        midColor: 0xa14424,
        peakColor: 0xdf8953,
        snowLine: 0.85,
      })
    );

    // Closed circuit compacted dirt track + raised sandy shoulder berms
    const segCount = samples.length;
    const positions = new Float32Array((segCount + 1) * 2 * 3);
    const uvs = new Float32Array((segCount + 1) * 2 * 2);
    const indices: number[] = [];
    for (let i = 0; i <= segCount; i++) {
      const s = samples[i % segCount];
      const lx = s.x - s.nx * roadHalfWidth;
      const lz = s.z - s.nz * roadHalfWidth;
      const rx = s.x + s.nx * roadHalfWidth;
      const rz = s.z + s.nz * roadHalfWidth;
      const vi = i * 6;
      positions[vi] = lx;
      positions[vi + 1] = 0.04;
      positions[vi + 2] = lz;
      positions[vi + 3] = rx;
      positions[vi + 4] = 0.04;
      positions[vi + 5] = rz;
      const ui = i * 4;
      uvs[ui] = 0;
      uvs[ui + 1] = i / 8;
      uvs[ui + 2] = 1;
      uvs[ui + 3] = i / 8;
      if (i < segCount) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, b, c, b, d, c);
      }
    }
    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    roadGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    roadGeo.setIndex(indices);
    roadGeo.computeVertexNormals();
    const roadMesh = new THREE.Mesh(
      roadGeo,
      new THREE.MeshStandardMaterial({
        map: trackTex,
        normalMap: sandNormal,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughness: 0.85,
        metalness: 0.05,
      })
    );
    roadMesh.receiveShadow = true;
    scene.add(roadMesh);

    // Baja trackside safety markers / red-white rally stakes every 6 samples
    const stakeCount = Math.floor(segCount / 6) * 2;
    const stakeGeo = new THREE.CylinderGeometry(0.11, 0.14, 1.05, 8);
    const stakeMat = new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.25 });
    const stakes = new THREE.InstancedMesh(stakeGeo, stakeMat, stakeCount);
    const dummy = new THREE.Object3D();
    const stakeCol = new THREE.Color();
    let stakeIdx = 0;
    for (let i = 0; i < segCount; i += 6) {
      const s = samples[i];
      for (const side of [-1, 1]) {
        dummy.position.set(s.x + s.nx * (roadHalfWidth + 0.65) * side, 0.5, s.z + s.nz * (roadHalfWidth + 0.65) * side);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        stakes.setMatrixAt(stakeIdx, dummy.matrix);
        stakes.setColorAt(stakeIdx, stakeCol.setHex((i / 6) % 2 === 0 ? 0xf59e0b : 0xf8fafc));
        stakeIdx++;
      }
    }
    stakes.instanceMatrix.needsUpdate = true;
    if (stakes.instanceColor) stakes.instanceColor.needsUpdate = true;
    scene.add(stakes);

    // Start/Finish tubular steel truss arch gantry at sample 0
    const s0 = samples[0];
    const gantry = new THREE.Group();
    gantry.position.set(s0.x, 0, s0.z);
    gantry.rotation.y = Math.atan2(s0.tx, s0.tz);
    const gantrySteelMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.34, metalness: 0.72 });
    const archCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-roadHalfWidth - 0.8, 0, 0),
      new THREE.Vector3(-roadHalfWidth - 0.6, 5.2, 0),
      new THREE.Vector3(0, 6.4, 0),
      new THREE.Vector3(roadHalfWidth + 0.6, 5.2, 0),
      new THREE.Vector3(roadHalfWidth + 0.8, 0, 0),
    ]);
    const archMesh = new THREE.Mesh(new THREE.TubeGeometry(archCurve, 28, 0.32, 10, false), gantrySteelMat);
    archMesh.castShadow = !isSoftwareGl;
    const bannerTex = createCheckeredBannerTexture(maxAnisotropy);
    const bannerBack = new THREE.Mesh(
      createBeveledBox(roadHalfWidth * 1.76, 1.08, 0.32, 0.06, 2),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.72 })
    );
    bannerBack.position.set(0, 5.12, 0);
    const signMat = new THREE.MeshStandardMaterial({ map: bannerTex, roughness: 0.36 });
    const signGeo = new THREE.PlaneGeometry(roadHalfWidth * 1.70, 0.98);
    const signFront = new THREE.Mesh(signGeo, signMat);
    signFront.position.set(0, 5.12, 0.18);
    const signRear = new THREE.Mesh(signGeo, signMat);
    signRear.rotation.y = Math.PI;
    signRear.position.set(0, 5.12, -0.18);
    gantry.add(archMesh, bannerBack, signFront, signRear);
    scene.add(gantry);

    // 2 Dramatic Natural Red-Sandstone Canyon Stone Arches spanning over the road
    const rockGeo = createSculptedBoulderGeometry(5.6, 3, 13, {
      flattenBottom: true,
      squashY: 1.9,
      crag: 0.34,
      baseColor: 0xb4532a,
      topColor: 0xd9824c,
      creviceColor: 0x451a03,
    });
    const rockMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: canyonRockPbr.map,
      normalMap: canyonRockPbr.normalMap,
      normalScale: new THREE.Vector2(0.5, 0.5),
      roughnessMap: canyonRockPbr.roughnessMap,
      roughness: 0.88,
      metalness: 0.04,
    });

    for (const archSampleIdx of [72, 168]) {
      const sa = samples[archSampleIdx];
      const stoneArch = new THREE.Group();
      stoneArch.position.set(sa.x, 0, sa.z);
      stoneArch.rotation.y = Math.atan2(sa.tx, sa.tz);
      const spanCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-roadHalfWidth - 5.5, 0, 0),
        new THREE.Vector3(-roadHalfWidth - 3.2, 7.8, 0),
        new THREE.Vector3(0, 10.6, 0),
        new THREE.Vector3(roadHalfWidth + 3.2, 7.8, 0),
        new THREE.Vector3(roadHalfWidth + 5.5, 0, 0),
      ]);
      const spanBridge = new THREE.Mesh(new THREE.TubeGeometry(spanCurve, 26, 2.35, 10, false), rockMat);
      spanBridge.castShadow = !isSoftwareGl;
      stoneArch.add(spanBridge);
      for (const side of [-1, 1]) {
        const pier = new THREE.Mesh(rockGeo, rockMat);
        pier.position.set(side * (roadHalfWidth + 6.5), 4.0, 0);
        pier.scale.set(1.1, 1.25, 1.2);
        pier.castShadow = !isSoftwareGl;
        stoneArch.add(pier);
      }
      scene.add(stoneArch);
    }

    // Beveled holographic Nitro boost pads
    const boostPadIndices = [38, 95, 148, 202];
    const boostPadCoords = boostPadIndices.map((idx) => samples[idx]);
    const padFrameMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.4, metalness: 0.7 });
    const padMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.5,
      roughness: 0.16,
    });
    const padFrameGeo = createBeveledBox(3.8, 0.09, 5.6, 0.04, 2);
    const padCoreGeo = createBeveledBox(3.1, 0.07, 4.9, 0.03, 2);
    for (const bp of boostPadCoords) {
      const padGrp = new THREE.Group();
      padGrp.position.set(bp.x, 0.04, bp.z);
      padGrp.rotation.y = Math.atan2(bp.tx, bp.tz);
      const frame = new THREE.Mesh(padFrameGeo, padFrameMat);
      const core = new THREE.Mesh(padCoreGeo, padMat);
      core.position.y = 0.025;
      padGrp.add(frame, core);
      scene.add(padGrp);
    }

    // Sculpted sandstone canyon buttes
    const rockCount = 52;
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    rocks.castShadow = !isSoftwareGl;
    rocks.receiveShadow = true;
    for (let i = 0; i < rockCount; i++) {
      const a = (i / rockCount) * Math.PI * 2 + 0.12;
      const dist = i % 3 === 0 ? 18 : 106 + ((i * 13) % 45);
      const sx = Math.cos(a) * dist;
      const sz = Math.sin(a) * dist;
      const sc = 0.75 + (i % 5) * 0.36;
      dummy.position.set(sx, 2.2 * sc, sz);
      dummy.rotation.set(0, i * 0.9, 0);
      dummy.scale.set(sc, sc * (0.78 + (i % 3) * 0.35), sc);
      dummy.updateMatrix();
      rocks.setMatrixAt(i, dummy.matrix);
    }
    rocks.instanceMatrix.needsUpdate = true;
    scene.add(rocks);

    // Sculpted multi-arm Saguaro cacti via dual instanced trunks + curved arms
    const cactiCount = 72;
    const cactusTrunkGeo = new THREE.CapsuleGeometry(0.32, 3.3, 6, 12);
    const armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.24, 0.2, 0),
      new THREE.Vector3(0.84, 0.25, 0),
      new THREE.Vector3(0.95, 0.85, 0),
      new THREE.Vector3(0.95, 1.4, 0),
    ]);
    const cactusArmGeo = new THREE.TubeGeometry(armCurve, 10, 0.2, 8, false);
    const cactusMat = new THREE.MeshStandardMaterial({ color: 0x2f6b3a, roughness: 0.82 });
    const cacti = new THREE.InstancedMesh(cactusTrunkGeo, cactusMat, cactiCount);
    const cactusArmsL = new THREE.InstancedMesh(cactusArmGeo, cactusMat, cactiCount);
    const cactusArmsR = new THREE.InstancedMesh(cactusArmGeo, cactusMat, cactiCount);
    cacti.castShadow = !isSoftwareGl;
    for (let i = 0; i < cactiCount; i++) {
      const a = (i * 2.3999) % (Math.PI * 2);
      const r = i % 4 === 0 ? 22 + (i % 12) : 96 + (i % 35);
      const sc = 0.78 + (i % 4) * 0.24;
      const cx = Math.cos(a) * r;
      const cz = Math.sin(a) * r;
      dummy.position.set(cx, 1.9 * sc, cz);
      dummy.rotation.set(0, i * 1.1, 0);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      cacti.setMatrixAt(i, dummy.matrix);
      cactusArmsR.setMatrixAt(i, dummy.matrix);
      dummy.rotation.set(0, i * 1.1 + Math.PI, 0);
      dummy.position.set(cx, 1.55 * sc, cz);
      dummy.updateMatrix();
      cactusArmsL.setMatrixAt(i, dummy.matrix);
    }
    cacti.instanceMatrix.needsUpdate = true;
    cactusArmsL.instanceMatrix.needsUpdate = true;
    cactusArmsR.instanceMatrix.needsUpdate = true;
    scene.add(cacti, cactusArmsL, cactusArmsR);

    // Player & 3 Rival buggies
    const playerBuggy = buildBuggyModel(0xf59e0b, 0x38bdf8, cagePbr);
    scene.add(playerBuggy.group);

    const rivalColors = [0xef4444, 0x10b981, 0x8b5cf6];
    const rivals: RivalBuggy[] = rivalColors.map((col, idx) => {
      const rb = buildBuggyModel(col, 0xf8fafc, cagePbr);
      scene.add(rb.group);
      return {
        mesh: rb.group,
        wheels: rb.wheels,
        s: totalLen - 6 - idx * 4.5,
        offset: (idx - 1) * 2.8,
        baseSpeed: 28.5 + idx * 1.4,
        lap: 1,
        x: 0,
        z: 0,
      };
    });

    const particles = createParticlePool(scene, 140);

    const camera = new THREE.PerspectiveCamera(62, 1, 0.4, 540);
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

    const sampleAtDist = (dist: number): TrackSample => {
      const norm = ((dist % totalLen) + totalLen) % totalLen;
      const idx = Math.floor((norm / totalLen) * segCount) % segCount;
      return samples[idx];
    };

    const nearestSampleIdx = (x: number, z: number): number => {
      let best = 0;
      let bestD2 = Infinity;
      for (let i = 0; i < segCount; i += 2) {
        const dx = x - samples[i].x;
        const dz = z - samples[i].z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestD2) {
          bestD2 = d2;
          best = i;
        }
      }
      return best;
    };

    let px = s0.x;
    let pz = s0.z;
    let heading = Math.atan2(s0.tx, s0.tz);
    let speed = 0;
    let nitro = 100;
    let lap = 1;
    let lastCheckHalf = 0;
    let playerProgressDist = 0;
    let raceTime = 0;
    let hudTimer = 0;
    let ended = false;
    const totalLaps = 3;

    const resetRun = () => {
      const startSample = samples[Math.max(0, segCount - 5)];
      px = startSample.x + startSample.nx * 2.4;
      pz = startSample.z + startSample.nz * 2.4;
      heading = Math.atan2(startSample.tx, startSample.tz);
      speed = 0;
      nitro = 100;
      lap = 1;
      lastCheckHalf = 0;
      playerProgressDist = 0;
      raceTime = 0;
      ended = false;
      particles.reset();
      const gridOffsets = [-2.8, 2.8, -2.2];
      rivals.forEach((r, idx) => {
        r.offset = gridOffsets[idx % gridOffsets.length];
        r.s = (totalLen - 2 - idx * 5.2 + totalLen) % totalLen;
        r.lap = 1;
        const rs = sampleAtDist(r.s);
        r.x = rs.x + rs.nx * r.offset;
        r.z = rs.z + rs.nz * r.offset;
        r.mesh.position.set(r.x, 0.04, r.z);
        r.mesh.rotation.y = Math.atan2(rs.tx, rs.tz);
      });
      playerBuggy.group.position.set(px, 0.04, pz);
      playerBuggy.group.rotation.set(0, heading, 0);
      camera.position.set(px - Math.sin(heading) * 9.5, 4.1, pz - Math.cos(heading) * 9.5);
      camera.lookAt(px + Math.sin(heading) * 8, 1.1, pz + Math.cos(heading) * 8);
      skyDome.position.copy(camera.position);
      setHud({ lap: 1, pos: 4, speed: 0, nitro: 100, elapsed: 0 });
    };

    resetRun();

    const finishRace = (pos: number) => {
      if (ended) return;
      ended = true;
      const won = pos === 1;
      const timeBonus = Math.max(0, Math.round((150 - raceTime) * 35));
      const posBonus = pos === 1 ? 1200 : pos === 2 ? 750 : pos === 3 ? 450 : 250;
      const baseScore = posBonus + timeBonus;
      const score = isMaster ? Math.round(baseScore * 1.25) : baseScore;
      onSessionEndRef.current({
        score,
        won,
        timeMs: Math.round(raceTime * 1000),
        summaryLabel: `${isMaster ? 'Sunset Mirage · ' : ''}Finished P${pos} in ${formatRaceTime(raceTime)} across 3 canyon laps`,
        metrics: [
          { label: 'Finish', value: `P${pos} / 4` },
          { label: 'Time', value: formatRaceTime(raceTime) },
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

      if (phaseRef.current === 'title') {
        const a = elapsed * 0.28;
        const ts = sampleAtDist(elapsed * 22);
        playerBuggy.group.position.set(ts.x, 0.04, ts.z);
        playerBuggy.group.rotation.y = Math.atan2(ts.tx, ts.tz);
        for (const w of playerBuggy.wheels) w.rotation.x += rawDt * 16;
        camera.position.set(ts.x - ts.tx * 9 + Math.cos(a) * 2.5, 4.2, ts.z - ts.tz * 9 + Math.sin(a) * 2.5);
        camera.lookAt(ts.x, 0.9, ts.z);
        skyDome.position.copy(camera.position);
        studio.render(camera);
        return;
      }

      if (phaseRef.current !== 'active') {
        studio.render(camera);
        return;
      }

      const dt = Math.min(0.065, rawDt * tempoScale);

      raceTime += dt;
      const vi = vInputRef.current;
      const gp = getGamepadInput();
      const throttle =
        keys['KeyW'] || keys['ArrowUp'] || vi.accel || (gp.connected && (gp.zr || gp.ly < -0.35))
          ? 1
          : keys['KeyS'] || keys['ArrowDown'] || vi.brake || (gp.connected && (gp.zl || gp.ly > 0.35))
          ? -0.6
          : 0;
      let steer = gp.connected ? -gp.lx : 0;
      if (keys['KeyA'] || keys['ArrowLeft'] || vi.left) steer += 1;
      if (keys['KeyD'] || keys['ArrowRight'] || vi.right) steer -= 1;
      steer = THREE.MathUtils.clamp(steer, -1, 1);

      const usingNitro =
        (keys['Space'] || keys['ShiftLeft'] || vi.boost || (gp.connected && (gp.a || gp.b))) &&
        nitro > 4 &&
        throttle >= 0;
      if (usingNitro) {
        nitro = Math.max(0, nitro - dt * 34);
      } else {
        nitro = Math.min(100, nitro + dt * 6);
      }

      for (const plume of playerBuggy.exhaustPlumes) {
        plume.visible = usingNitro;
        if (usingNitro) {
          plume.scale.set(1, 1, 0.9 + Math.sin(elapsed * 42) * 0.25);
        }
      }

      const sIdx = nearestSampleIdx(px, pz);
      const nearest = samples[sIdx];
      const lateralDist = Math.hypot(px - nearest.x, pz - nearest.z);
      const offRoad = lateralDist > roadHalfWidth;

      for (const bp of boostPadCoords) {
        if (Math.hypot(px - bp.x, pz - bp.z) < 4.0) {
          nitro = Math.min(100, nitro + 22);
          speed = Math.max(speed, 44);
          soundEngine.play('collect');
        }
      }

      const topSpeed = (usingNitro ? 46 : 34.5) * (offRoad ? 0.72 : 1);
      if (throttle > 0) {
        speed += (topSpeed - speed) * Math.min(1, dt * 2.4);
      } else if (throttle < 0) {
        speed -= 28 * dt;
      } else {
        speed *= Math.pow(0.45, dt);
      }
      speed = THREE.MathUtils.clamp(speed, -10, 49);

      const steerRate = (1.95 - Math.abs(speed) * 0.014) * (speed >= 0 ? 1 : -1);
      heading += steer * steerRate * dt;

      const vx = Math.sin(heading) * speed;
      const vz = Math.cos(heading) * speed;
      px += vx * dt;
      pz += vz * dt;

      if (lateralDist > 22) {
        const pull = (lateralDist - 22) * 0.6;
        px -= ((px - nearest.x) / lateralDist) * pull;
        pz -= ((pz - nearest.z) / lateralDist) * pull;
        speed *= 0.92;
      }

      if (Math.abs(speed) > 10 && (offRoad || Math.abs(steer) > 0.2 || usingNitro)) {
        particles.spawn(
          px - Math.sin(heading) * 1.4 + (Math.random() - 0.5) * 0.8,
          0.35,
          pz - Math.cos(heading) * 1.4 + (Math.random() - 0.5) * 0.8,
          (Math.random() - 0.5) * 3,
          1.4 + Math.random() * 1.4,
          (Math.random() - 0.5) * 3,
          usingNitro ? 0x38bdf8 : 0xd99b66,
          usingNitro ? 0.7 : 1.0,
          0.38
        );
      }

      playerBuggy.group.position.set(px, 0.04, pz);
      playerBuggy.group.rotation.set(0, heading, steer * 0.06);
      playerBuggy.wheels.forEach((w, wi) => {
        w.rotation.x += speed * dt * 1.9;
        if (wi < 2) w.rotation.y = steer * 0.34;
      });

      const progress = sIdx / segCount;
      if (lastCheckHalf === 0 && progress > 0.42 && progress < 0.68) {
        lastCheckHalf = 1;
      } else if (lastCheckHalf === 1 && progress < 0.14) {
        lastCheckHalf = 0;
        lap++;
        soundEngine.play('win');
      }
      playerProgressDist = (lap - 1) * totalLen + samples[sIdx].dist;

      let pos = 1;
      for (const r of rivals) {
        const wobble = Math.sin(elapsed * 0.7 + r.offset) * 1.2;
        const rSpd = r.baseSpeed + wobble;
        const prevS = r.s % totalLen;
        r.s += rSpd * dt;
        if (r.s % totalLen < prevS) {
          r.lap++;
        }
        const rs = sampleAtDist(r.s);
        r.x = rs.x + rs.nx * r.offset;
        r.z = rs.z + rs.nz * r.offset;
        r.mesh.position.set(r.x, 0.04, r.z);
        r.mesh.rotation.y = Math.atan2(rs.tx, rs.tz);
        for (const w of r.wheels) w.rotation.x += rSpd * dt * 1.8;

        const dx = px - r.x;
        const dz = pz - r.z;
        const d = Math.hypot(dx, dz);
        if (d < 2.2 && d > 0.01) {
          const push = (2.2 - d) * 0.65;
          px += (dx / d) * push;
          pz += (dz / d) * push;
          speed *= 0.96;
        }

        const rivalDist = (r.lap - 1) * totalLen + (r.s % totalLen);
        if (rivalDist > playerProgressDist) pos++;
      }

      particles.update(dt, -4);

      const targetCamX = px - Math.sin(heading) * 9.5;
      const targetCamZ = pz - Math.cos(heading) * 9.5;
      camera.position.lerp(camTarget.set(targetCamX, 4.1, targetCamZ), Math.min(1, dt * 8.5));
      camera.lookAt(px + Math.sin(heading) * 8, 1.1, pz + Math.cos(heading) * 8);
      skyDome.position.copy(camera.position);
      rig.updateKeyTarget(px, 0, pz, 38, 48, 28);

      hudTimer += dt;
      if (hudTimer >= 0.07) {
        hudTimer = 0;
        setHud({
          lap: Math.min(totalLaps, lap),
          pos,
          speed: Math.max(0, Math.round(speed * 3.1)),
          nitro: Math.round(nitro),
          elapsed: raceTime,
        });
      }

      if (lap > totalLaps) {
        finishRace(pos);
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
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Pos / Lap</div>
                <div className="font-mono text-base font-bold text-amber-400 tabular-nums">
                  P{hud.pos} · {hud.lap}/3
                </div>
              </div>
              <div className="bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Speed</div>
                <div className="font-mono text-base font-bold text-white tabular-nums">
                  {hud.speed} <span className="text-xs text-slate-400">km/h</span>
                </div>
              </div>
              <div className="bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Time</div>
                <div className="font-mono text-base font-bold text-sky-300 tabular-nums">
                  {formatRaceTime(hud.elapsed)}
                </div>
              </div>
              <div className="bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Nitro</div>
                <div className="font-mono text-base font-bold text-emerald-400 tabular-nums">
                  {hud.nitro}%
                </div>
              </div>
            </div>
            <StagePackBar
              defaultLabel="Noon Canyon"
              masterLabel="Sunset Mirage"
              activePack={packId}
              unlocked={masterUnlocked}
              unlockPts={400}
              masterAccentClass="bg-rose-400 text-[#19050c]"
              onSelect={setPackId}
            />
          </div>

          {touchControls && (
            <div className="fixed bottom-4 left-4 right-4 z-10 flex items-end justify-between pointer-events-none">
              <div className="flex gap-2 pointer-events-auto">
                <button
                  type="button"
                  onPointerDown={() => (vInputRef.current.left = true)}
                  onPointerUp={() => (vInputRef.current.left = false)}
                  className="w-14 h-12 rounded-lg bg-[#131924]/90 border border-white/20 text-xs font-bold text-white"
                >
                  Left
                </button>
                <button
                  type="button"
                  onPointerDown={() => (vInputRef.current.right = true)}
                  onPointerUp={() => (vInputRef.current.right = false)}
                  className="w-14 h-12 rounded-lg bg-[#131924]/90 border border-white/20 text-xs font-bold text-white"
                >
                  Right
                </button>
              </div>
              <div className="flex gap-2 pointer-events-auto">
                <button
                  type="button"
                  onPointerDown={() => (vInputRef.current.boost = true)}
                  onPointerUp={() => (vInputRef.current.boost = false)}
                  className="px-4 h-12 rounded-lg bg-sky-500 text-[#0A0D13] text-xs font-bold"
                >
                  Nitro
                </button>
                <button
                  type="button"
                  onPointerDown={() => (vInputRef.current.accel = true)}
                  onPointerUp={() => (vInputRef.current.accel = false)}
                  className="px-5 h-12 rounded-lg bg-amber-500 text-[#0A0D13] text-xs font-bold"
                >
                  Gas
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
