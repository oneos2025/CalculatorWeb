import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { formatRaceTime } from '../../engines/apex-circuit/engine';
import { soundEngine } from '../../utils/audio';
import { getGamepadInput } from '../../utils/gamepad';
import {
  getActiveModifierTempoScale,
  GLACIER_NIGHT_POWDER_UNLOCK_PTS,
  loadProgression,
  subscribeProgression,
} from '../../utils/progression';
import {
  addThreePointLighting,
  createCorduroySnowTextures,
  createMetalPBRTextures,
  createParticlePool,
  createRockPBRTextures,
  createSkyGradientDome,
  createWoodPBRTextures,
} from '../../utils/threeMaterials';
import {
  createBeveledBox,
  createMountainRing,
  createSculptedBoulderGeometry,
  updateShaderTime,
} from '../../utils/threePrimitives';
import { createStudioScene } from '../../utils/threeSetup';
import { RunOutcome, ShellPhase } from '../ModuleShell';

interface GlacierDownhill3DProps {
  phase: ShellPhase;
  runId: number;
  touchControls: boolean;
  onSessionEnd: (outcome: RunOutcome) => void;
}

interface SlalomGate {
  z: number;
  x: number;
  width: number;
  isRed: boolean;
  cleared: boolean;
  missed: boolean;
  mesh: THREE.Group;
}

interface SkiJumpRamp {
  z: number;
  x: number;
  mesh: THREE.Mesh;
}

function buildSkierModel(): THREE.Group {
  const g = new THREE.Group();
  const suitMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.42 });
  const accentMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.32 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.34 });
  const helmetMat = new THREE.MeshPhysicalMaterial({
    color: 0x2563eb,
    roughness: 0.16,
    metalness: 0.4,
    clearcoat: 0.88,
  });
  const skiMat = new THREE.MeshPhysicalMaterial({
    color: 0xf59e0b,
    roughness: 0.18,
    metalness: 0.68,
    clearcoat: 0.9,
  });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.32 });

  // Carved hourglass racing skis with upturned shovel tips + bindings
  const skiProfile = new THREE.Shape();
  skiProfile.moveTo(-1.05, 0);
  skiProfile.lineTo(0.82, 0);
  skiProfile.quadraticCurveTo(1.06, 0.04, 1.18, 0.24);
  skiProfile.lineTo(1.12, 0.28);
  skiProfile.quadraticCurveTo(0.98, 0.08, 0.82, 0.05);
  skiProfile.lineTo(-1.05, 0.05);
  skiProfile.closePath();

  const skiGeo = new THREE.ExtrudeGeometry(skiProfile, {
    depth: 0.13,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.015,
    bevelThickness: 0.015,
  });
  skiGeo.rotateY(Math.PI * 0.5);
  skiGeo.center();

  const legGeo = new THREE.CapsuleGeometry(0.095, 0.42, 4, 8);
  const bootGeo = createBeveledBox(0.14, 0.16, 0.34, 0.04, 2);
  const bindingGeo = createBeveledBox(0.12, 0.06, 0.14, 0.02, 1);

  for (const sx of [-0.24, 0.24]) {
    const ski = new THREE.Mesh(skiGeo, skiMat);
    ski.position.set(sx, 0.06, 0);
    ski.castShadow = true;
    const binding = new THREE.Mesh(bindingGeo, suitMat);
    binding.position.set(sx, 0.11, -0.02);
    const boot = new THREE.Mesh(bootGeo, bootMat);
    boot.position.set(sx, 0.16, 0.05);
    const leg = new THREE.Mesh(legGeo, suitMat);
    leg.position.set(sx, 0.46, 0.04);
    leg.rotation.x = 0.26;
    leg.castShadow = true;
    g.add(ski, binding, boot, leg);
  }

  // Aerodynamic tucked torso + shoulder racing stripe + race bib number panel
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.46, 6, 12), accentMat);
  torso.position.set(0, 0.96, -0.08);
  torso.rotation.x = 0.46;
  torso.scale.set(1.22, 1.0, 0.86);
  torso.castShadow = true;
  const bibPanel = new THREE.Mesh(createBeveledBox(0.28, 0.3, 0.06, 0.02, 1), trimMat);
  bibPanel.position.set(0, 1.03, 0.11);
  bibPanel.rotation.x = 0.46;
  g.add(torso, bibPanel);

  // Aero downhill helmet + fairing + wraparound chrome goggle
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 16, 12), helmetMat);
  head.position.set(0, 1.38, -0.28);
  head.scale.set(0.95, 0.98, 1.15);
  const visor = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.22, 0.11, 14, 1, false, -Math.PI * 0.36, Math.PI * 0.72),
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.75,
      roughness: 0.12,
      metalness: 0.88,
    })
  );
  visor.rotation.y = Math.PI;
  visor.position.set(0, 1.37, -0.32);
  g.add(head, visor);

  // Tucked forearms & curved aerodynamic speed-skiing poles with snow baskets
  const armGeo = new THREE.CapsuleGeometry(0.07, 0.36, 4, 8);
  const basketGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.02, 10);
  for (const sx of [-0.32, 0.32]) {
    const arm = new THREE.Mesh(armGeo, suitMat);
    arm.position.set(sx, 0.98, -0.18);
    arm.rotation.x = -0.82;
    arm.rotation.z = sx > 0 ? -0.22 : 0.22;

    const poleCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 1.18, 0.9, -0.32),
      new THREE.Vector3(sx * 1.32, 0.92, 0.25),
      new THREE.Vector3(sx * 1.35, 0.78, 0.88),
    ]);
    const pole = new THREE.Mesh(new THREE.TubeGeometry(poleCurve, 10, 0.018, 6, false), helmetMat);
    const basket = new THREE.Mesh(basketGeo, accentMat);
    basket.position.set(sx * 1.35, 0.8, 0.82);
    basket.rotation.x = Math.PI * 0.42;
    g.add(arm, pole, basket);
  }

  return g;
}

type GlacierPackId = 'alpine-day' | 'night-powder';

export function GlacierDownhill3D({ phase, runId, touchControls, onSessionEnd }: GlacierDownhill3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const onSessionEndRef = useRef(onSessionEnd);
  onSessionEndRef.current = onSessionEnd;

  const [studioXp, setStudioXp] = useState(() => loadProgression().xp);
  const [packId, setPackId] = useState<GlacierPackId>('alpine-day');
  const packRef = useRef<GlacierPackId>('alpine-day');
  packRef.current = packId;
  const nightUnlocked = studioXp >= GLACIER_NIGHT_POWDER_UNLOCK_PTS;

  const [hud, setHud] = useState({
    distPct: 0,
    speed: 48,
    gatesHit: 0,
    totalGates: 24,
    elapsed: 0,
    penalty: 0,
  });

  const vInputRef = useRef({ steer: 0, tuck: false, jump: false });

  useEffect(() => {
    return subscribeProgression((p) => setStudioXp(p.xp));
  }, []);

  useEffect(() => {
    const mountEl = mountRef.current;
    if (!mountEl) return;

    const activePack: GlacierPackId =
      packRef.current === 'night-powder' && loadProgression().xp >= GLACIER_NIGHT_POWDER_UNLOCK_PTS
        ? 'night-powder'
        : 'alpine-day';
    const isNight = activePack === 'night-powder';

    const studio = createStudioScene(mountEl, {
      backgroundColor: isNight ? 0x050b1d : 0x7cb9e8,
      fogColor: isNight ? 0x0a1930 : 0xcbe7fb,
      fogExp2: isNight ? 0.0058 : 0.0052,
      exposure: isNight ? 1.18 : 1.08,
      envTheme: isNight ? 'space' : 'snow',
      bloom: { strength: isNight ? 0.42 : 0.3, radius: 0.42, threshold: isNight ? 0.8 : 0.9 },
    });
    const { scene, isSoftwareGl, maxAnisotropy } = studio;

    const skyDome = createSkyGradientDome(
      isNight ? '#030712' : '#1e5ea8',
      isNight ? '#0b2545' : '#7cb9e8',
      isNight ? '#115e59' : '#e5f2fc',
      {
        sunDir: isNight ? [-0.36, 0.52, -0.78] : [0.42, 0.46, -0.78],
        sunColor: isNight ? 0xcbd5e1 : 0xfff8e2,
        cloudDensity: isNight ? 0.35 : 0.62,
      }
    );
    scene.add(skyDome);

    const rig = addThreePointLighting(scene, {
      keyColor: isNight ? 0xbae6fd : 0xfff8ea,
      keyIntensity: isNight ? 1.55 : 2.38,
      keyPos: [32, 46, 22],
      hemiSky: isNight ? 0x38bdf8 : 0xdbeafe,
      hemiGround: isNight ? 0x0f172a : 0x64748b,
      hemiIntensity: isNight ? 0.68 : 0.84,
      rimColor: isNight ? 0x34d399 : 0x38bdf8,
      rimIntensity: isNight ? 1.05 : 0.78,
      shadowBounds: 46,
      castShadow: !isSoftwareGl,
    });

    // Sweeping Aurora Borealis ribbons & glowing snowfall for Night Powder pack
    const auroraRibbons: THREE.Mesh[] = [];
    let nightSnowPoints: THREE.Points | null = null;
    if (isNight) {
      const auroraColors = [0x34d399, 0x22d3ee, 0x818cf8];
      for (let i = 0; i < 3; i++) {
        const ribCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-125, 16 + i * 6, -155 - i * 16),
          new THREE.Vector3(-38, 28 + i * 5, -162 - i * 12),
          new THREE.Vector3(38, 20 + i * 7, -158 - i * 16),
          new THREE.Vector3(125, 32 + i * 5, -150 - i * 10),
        ]);
        const ribGeo = new THREE.TubeGeometry(ribCurve, 28, 3.2 - i * 0.4, 6, false);
        ribGeo.scale(1, 3.2, 0.28);
        const ribMat = new THREE.MeshBasicMaterial({
          color: auroraColors[i],
          transparent: true,
          opacity: 0.24 - i * 0.04,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        const rib = new THREE.Mesh(ribGeo, ribMat);
        scene.add(rib);
        auroraRibbons.push(rib);
      }

      const snowCount = 220;
      const snowPos = new Float32Array(snowCount * 3);
      for (let i = 0; i < snowCount; i++) {
        snowPos[i * 3] = (Math.random() - 0.5) * 44;
        snowPos[i * 3 + 1] = Math.random() * 18;
        snowPos[i * 3 + 2] = -Math.random() * 90;
      }
      const snowGeo = new THREE.BufferGeometry();
      snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
      const snowMat = new THREE.PointsMaterial({
        color: 0xe0f2fe,
        size: 0.18,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      });
      nightSnowPoints = new THREE.Points(snowGeo, snowMat);
      scene.add(nightSnowPoints);
    }

    const courseLength = 1260;
    const slopeAngle = 0.19;
    const trackHalfW = 14.5;

    const { map: snowMap, normalMap: snowNormal, roughnessMap: snowRough } = createCorduroySnowTextures(
      maxAnisotropy,
      6,
      120
    );
    const rockPbr = createRockPBRTextures([102, 114, 130], [226, 232, 240], maxAnisotropy, 3, 3);
    const woodPbr = createWoodPBRTextures('#7c4d2b', '#4d2b14', maxAnisotropy, 2, 2);
    const liftSteelPbr = createMetalPBRTextures('#64748b', maxAnisotropy, 2, 2);

    // Distant Alpine Peaks Horizon Ring
    scene.add(
      createMountainRing({
        innerRadius: 120,
        outerRadius: 245,
        height: 46,
        seed: 7.1,
        baseColor: isNight ? 0x0f172a : 0x334155,
        midColor: isNight ? 0x1e3a5f : 0x64748b,
        peakColor: isNight ? 0xbae6fd : 0xf8fafc,
        snowLine: 0.42,
      })
    );

    const worldTilt = new THREE.Group();
    worldTilt.rotation.x = slopeAngle;
    scene.add(worldTilt);

    // Groomed corduroy piste + sculpted glacial snowbanks along outer edges
    const pisteGeo = new THREE.PlaneGeometry(trackHalfW * 2 + 32, courseLength + 120, 24, 90);
    pisteGeo.rotateX(-Math.PI * 0.5);
    const pPos = pisteGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pPos.count; i++) {
      const px = pPos.getX(i);
      const pz = pPos.getZ(i);
      if (Math.abs(px) > trackHalfW + 1.2) {
        const bank = Math.min(4.4, (Math.abs(px) - (trackHalfW + 1.2)) * 0.36);
        pPos.setY(i, bank + Math.sin(pz * 0.08 + px * 0.3) * 0.35);
      }
    }
    pisteGeo.computeVertexNormals();
    const piste = new THREE.Mesh(
      pisteGeo,
      new THREE.MeshStandardMaterial({
        color: isNight ? 0x60a5fa : 0xffffff,
        map: snowMap,
        normalMap: snowNormal,
        normalScale: new THREE.Vector2(0.75, 0.75),
        roughnessMap: snowRough,
        roughness: isNight ? 0.62 : 0.58,
        metalness: isNight ? 0.1 : 0.05,
      })
    );
    piste.position.z = -courseLength * 0.5;
    piste.receiveShadow = true;
    worldTilt.add(piste);

    // Safety netting poles & glowing orange alpine boundary mesh lining both corridor flanks
    const fenceSegCount = 52;
    const fenceMat = new THREE.MeshStandardMaterial({
      color: 0xf97316,
      roughness: 0.55,
      transparent: true,
      opacity: 0.8,
      side: THREE.DoubleSide,
    });
    const fenceGeo = new THREE.PlaneGeometry(0.1, 1.35);
    fenceGeo.rotateY(Math.PI * 0.5);
    const fencePostGeo = new THREE.CylinderGeometry(0.06, 0.07, 1.65, 6);
    const fencePostMat = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.4 });
    const fPostMesh = new THREE.InstancedMesh(fencePostGeo, fencePostMat, fenceSegCount * 2);
    const dummy = new THREE.Object3D();
    let fpIdx = 0;
    for (let i = 0; i < fenceSegCount; i++) {
      const fz = -24 - i * 24;
      for (const side of [-1, 1]) {
        dummy.position.set(side * (trackHalfW + 1.1), 0.82, fz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        fPostMesh.setMatrixAt(fpIdx++, dummy.matrix);
      }
    }
    fPostMesh.instanceMatrix.needsUpdate = true;
    worldTilt.add(fPostMesh);

    const netStripGeo = new THREE.PlaneGeometry(courseLength, 1.15);
    netStripGeo.rotateY(Math.PI * 0.5);
    for (const side of [-1, 1]) {
      const net = new THREE.Mesh(netStripGeo, fenceMat);
      net.position.set(side * (trackHalfW + 1.1), 0.85, -courseLength * 0.5);
      worldTilt.add(net);
    }

    // Alpine timber chalets with snowy pitched roofs & warm glowing windows + Ski Lift pylons & overhead cable
    const cabinWoodMat = new THREE.MeshStandardMaterial({
      map: woodPbr.map,
      normalMap: woodPbr.normalMap,
      roughnessMap: woodPbr.roughnessMap,
      roughness: 0.78,
    });
    const cabinWinMat = new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.6,
    });
    const cabinRoofMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.5 });
    for (let c = 0; c < 6; c++) {
      const side = c % 2 === 0 ? -1 : 1;
      const chalet = new THREE.Group();
      chalet.position.set(side * (trackHalfW + 10.5), 1.4, -140 - c * 190);
      chalet.rotation.y = side * -0.35;
      const body = new THREE.Mesh(createBeveledBox(4.8, 3.2, 5.6, 0.12, 2), cabinWoodMat);
      body.position.y = 1.6;
      const roof = new THREE.Mesh(new THREE.ConeGeometry(4.6, 2.5, 4), cabinRoofMat);
      roof.rotation.y = Math.PI * 0.25;
      roof.position.y = 4.25;
      const win = new THREE.Mesh(createBeveledBox(1.5, 1.1, 0.12, 0.03, 1), cabinWinMat);
      win.position.set(-side * 1.4, 1.65, 2.8);
      chalet.add(body, roof, win);
      worldTilt.add(chalet);
    }

    const liftMat = new THREE.MeshStandardMaterial({
      map: liftSteelPbr.map,
      normalMap: liftSteelPbr.normalMap,
      roughnessMap: liftSteelPbr.roughnessMap,
      roughness: 0.42,
      metalness: 0.8,
    });
    const cablePts: THREE.Vector3[] = [];
    for (let p = 0; p < 8; p++) {
      const pz = -90 - p * 155;
      const px = -trackHalfW - 6.5;
      const pylon = new THREE.Group();
      pylon.position.set(px, 0.8, pz);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.36, 9.2, 8), liftMat);
      mast.position.y = 4.6;
      const arm = new THREE.Mesh(createBeveledBox(4.6, 0.28, 0.32, 0.04, 1), liftMat);
      arm.position.set(1.6, 8.9, 0);
      pylon.add(mast, arm);
      worldTilt.add(pylon);
      cablePts.push(new THREE.Vector3(px + 3.2, 9.7, pz));
    }
    const liftCable = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cablePts), 64, 0.06, 6, false),
      liftMat
    );
    worldTilt.add(liftCable);

    // Instanced snow-frosted multi-whorl LatheGeometry pines lining both flanks
    const pineCount = 150;
    const pineProfile = [
      new THREE.Vector2(0.24, 0),
      new THREE.Vector2(0.2, 1.3),
      new THREE.Vector2(1.65, 1.25),
      new THREE.Vector2(0.85, 2.7),
      new THREE.Vector2(1.32, 2.65),
      new THREE.Vector2(0.55, 4.0),
      new THREE.Vector2(0.92, 3.95),
      new THREE.Vector2(0.01, 5.4),
    ];
    const pineGeo = new THREE.LatheGeometry(pineProfile, 14);
    const pineMat = new THREE.MeshStandardMaterial({ color: 0x1b4d38, roughness: 0.85 });
    const snowCapProfile = [
      new THREE.Vector2(0.86, 2.72),
      new THREE.Vector2(0.56, 4.02),
      new THREE.Vector2(0.86, 3.98),
      new THREE.Vector2(0.01, 5.44),
    ];
    const snowCapGeo = new THREE.LatheGeometry(snowCapProfile, 14);
    const snowCapMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.55 });
    const pines = new THREE.InstancedMesh(pineGeo, pineMat, pineCount);
    const pineCaps = new THREE.InstancedMesh(snowCapGeo, snowCapMat, pineCount);
    for (let i = 0; i < pineCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const pz = -(i / pineCount) * (courseLength + 60);
      const px = side * (trackHalfW + 3.2 + ((i * 17) % 9));
      const sc = 0.82 + (i % 4) * 0.24;
      dummy.position.set(px, 0.3, pz);
      dummy.rotation.set(0, i * 0.8, 0);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      pines.setMatrixAt(i, dummy.matrix);
      pineCaps.setMatrixAt(i, dummy.matrix);
    }
    pines.instanceMatrix.needsUpdate = true;
    pineCaps.instanceMatrix.needsUpdate = true;
    worldTilt.add(pines, pineCaps);

    // High-detail snow-frosted granite alpine ridges
    const peakCount = 24;
    const peakGeo = createSculptedBoulderGeometry(20, 3, 23, {
      flattenBottom: true,
      squashY: 2.1,
      crag: 0.42,
      baseColor: 0x64748b,
      topColor: 0xf8fafc,
      creviceColor: 0x334155,
    });
    const peakMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: rockPbr.map,
      normalMap: rockPbr.normalMap,
      roughnessMap: rockPbr.roughnessMap,
      roughness: 0.86,
      metalness: 0.05,
    });
    const peaks = new THREE.InstancedMesh(peakGeo, peakMat, peakCount);
    for (let i = 0; i < peakCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      dummy.position.set(side * (48 + (i % 3) * 18), 8, -(i / peakCount) * courseLength - 40);
      dummy.rotation.set(0, i * 0.6, 0);
      dummy.scale.set(1.2, 0.85 + (i % 3) * 0.35, 1.2);
      dummy.updateMatrix();
      peaks.setMatrixAt(i, dummy.matrix);
    }
    peaks.instanceMatrix.needsUpdate = true;
    worldTilt.add(peaks);

    // Slalom gates (24 alternating crimson & cobalt flex-pole gates)
    const gates: SlalomGate[] = [];
    const poleGeo = new THREE.CylinderGeometry(0.075, 0.085, 2.75, 10);
    const poleBaseGeo = new THREE.CylinderGeometry(0.16, 0.2, 0.14, 10);
    const bannerGeo = createBeveledBox(0.95, 0.6, 0.06, 0.02, 1);
    const redMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0xfb7185 : 0xef4444,
      emissive: isNight ? 0xe11d48 : 0x000000,
      emissiveIntensity: isNight ? 1.15 : 0,
      roughness: 0.32,
    });
    const blueMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x38bdf8 : 0x2563eb,
      emissive: isNight ? 0x0284c7 : 0x000000,
      emissiveIntensity: isNight ? 1.2 : 0,
      roughness: 0.32,
    });
    const beaconGeo = new THREE.SphereGeometry(0.16, 8, 8);
    const redBeaconMat = new THREE.MeshBasicMaterial({ color: 0xfda4af });
    const blueBeaconMat = new THREE.MeshBasicMaterial({ color: 0x67e8f9 });

    for (let i = 0; i < 24; i++) {
      const gz = -48 - i * 48;
      const gx = Math.sin(i * 1.15) * 6.8;
      const isRed = i % 2 === 0;
      const mat = isRed ? redMat : blueMat;
      const gg = new THREE.Group();
      gg.position.set(gx, 0, gz);

      const width = 4.6;
      const lp = new THREE.Mesh(poleGeo, mat);
      lp.position.set(-width * 0.5, 1.38, 0);
      const lb = new THREE.Mesh(poleBaseGeo, mat);
      lb.position.set(-width * 0.5, 0.06, 0);
      const rp = new THREE.Mesh(poleGeo, mat);
      rp.position.set(width * 0.5, 1.38, 0);
      const rb = new THREE.Mesh(poleBaseGeo, mat);
      rb.position.set(width * 0.5, 0.06, 0);
      const flag = new THREE.Mesh(bannerGeo, mat);
      flag.position.set(0, 2.35, 0);
      gg.add(lp, lb, rp, rb, flag);
      if (isNight) {
        const bMat = isRed ? redBeaconMat : blueBeaconMat;
        const lOrb = new THREE.Mesh(beaconGeo, bMat);
        lOrb.position.set(-width * 0.5, 2.82, 0);
        const rOrb = new THREE.Mesh(beaconGeo, bMat);
        rOrb.position.set(width * 0.5, 2.82, 0);
        gg.add(lOrb, rOrb);
      }
      worldTilt.add(gg);

      gates.push({ z: gz, x: gx, width, isRed, cleared: false, missed: false, mesh: gg });
    }

    // 4 Sculpted curved icy kicker jump ramps
    const ramps: SkiJumpRamp[] = [];
    const rampShape = new THREE.Shape();
    rampShape.moveTo(2.4, 0);
    rampShape.quadraticCurveTo(0, 0.16, -2.4, 1.05);
    rampShape.lineTo(-2.4, 0);
    rampShape.closePath();
    const rampGeo = new THREE.ExtrudeGeometry(rampShape, {
      depth: 4.2,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: 0.06,
      bevelThickness: 0.06,
    });
    rampGeo.center();
    rampGeo.rotateY(-Math.PI * 0.5);
    const rampMat = new THREE.MeshPhysicalMaterial({
      color: isNight ? 0x38bdf8 : 0xbae6fd,
      emissive: isNight ? 0x0369a1 : 0x000000,
      emissiveIntensity: isNight ? 0.55 : 0,
      roughness: 0.2,
      clearcoat: 0.9,
    });
    for (let i = 0; i < 4; i++) {
      const rz = -170 - i * 270;
      const rx = ((i % 2) * 2 - 1) * 3.8;
      const m = new THREE.Mesh(rampGeo, rampMat);
      m.position.set(rx, 0.42, rz);
      worldTilt.add(m);
      ramps.push({ z: rz, x: rx, mesh: m });
    }

    // Tubular arched Finish Line gantry
    const finishArch = new THREE.Group();
    finishArch.position.set(0, 0, -courseLength);
    const finCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-9.2, 0, 0),
      new THREE.Vector3(-8.8, 4.6, 0),
      new THREE.Vector3(0, 5.8, 0),
      new THREE.Vector3(8.8, 4.6, 0),
      new THREE.Vector3(9.2, 0, 0),
    ]);
    const finTube = new THREE.Mesh(
      new THREE.TubeGeometry(finCurve, 26, 0.34, 10, false),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.32, metalness: 0.45 })
    );
    const fBar = new THREE.Mesh(createBeveledBox(17.6, 1.05, 0.44, 0.08, 2), redMat);
    fBar.position.set(0, 5.0, 0);
    finishArch.add(finTube, fBar);
    worldTilt.add(finishArch);

    const skier = buildSkierModel();
    worldTilt.add(skier);

    const particles = createParticlePool(worldTilt as unknown as THREE.Scene, 120);

    const camera = new THREE.PerspectiveCamera(64, 1, 0.3, 480);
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

    let sx = 0;
    let sy = 0;
    let svy = 0;
    let sz = -6;
    let latVel = 0;
    let speed = 28;
    let gatesHit = 0;
    let penalty = 0;
    let raceTime = 0;
    let hudTimer = 0;
    let ended = false;

    const resetRun = () => {
      sx = 0;
      sy = 0;
      svy = 0;
      sz = -6;
      latVel = 0;
      speed = 28;
      gatesHit = 0;
      penalty = 0;
      raceTime = 0;
      ended = false;
      particles.reset();
      for (const g of gates) {
        g.cleared = false;
        g.missed = false;
      }
      skier.position.set(0, 0, -6);
      worldTilt.updateMatrixWorld(true);
      const initPos = new THREE.Vector3();
      skier.getWorldPosition(initPos);
      camera.position.set(initPos.x * 0.85, initPos.y + 4.4, initPos.z + 7.8);
      camera.lookAt(initPos.x, initPos.y + 0.1, initPos.z - 26);
      skyDome.position.copy(camera.position);
      setHud({ distPct: 0, speed: 68, gatesHit: 0, totalGates: gates.length, elapsed: 0, penalty: 0 });
    };
    resetRun();

    const finishRun = () => {
      if (ended) return;
      ended = true;
      const officialTime = raceTime + penalty;
      const baseScore = Math.max(400, Math.round(3200 - officialTime * 38 + gatesHit * 95));
      const score = isNight ? Math.round(baseScore * 1.25) : baseScore;
      onSessionEndRef.current({
        score,
        won: gatesHit >= 18,
        timeMs: Math.round(officialTime * 1000),
        summaryLabel: `${isNight ? 'Night Powder · ' : ''}${gatesHit}/${gates.length} gates carved · Official time ${formatRaceTime(officialTime)}`,
        metrics: [
          { label: 'Time', value: formatRaceTime(officialTime) },
          { label: 'Gates', value: `${gatesHit}/${gates.length}` },
          { label: 'Score', value: score.toLocaleString() },
        ],
      });
    };

    const camWorldTarget = new THREE.Vector3();
    const skierWorldPos = new THREE.Vector3();

    let tempoScale = getActiveModifierTempoScale();
    const unsubTempo = subscribeProgression((next) => {
      tempoScale = getActiveModifierTempoScale(next);
    });

    const stopLoop = studio.startLoop((rawDt, elapsed) => {
      updateShaderTime(skyDome.material, elapsed);

      if (phaseRef.current === 'title') {
        skier.position.set(Math.sin(elapsed * 0.9) * 3, 0, -18);
        skier.getWorldPosition(skierWorldPos);
        camera.position.set(skierWorldPos.x + 5, skierWorldPos.y + 3.2, skierWorldPos.z + 6);
        camera.lookAt(skierWorldPos.x, skierWorldPos.y + 1, skierWorldPos.z - 8);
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
      const vi = vInputRef.current;
      const gp = getGamepadInput();
      let steer = vi.steer + (gp.connected ? gp.lx : 0);
      if (keys['KeyA'] || keys['ArrowLeft']) steer -= 1;
      if (keys['KeyD'] || keys['ArrowRight']) steer += 1;
      steer = THREE.MathUtils.clamp(steer, -1, 1);
      const tucking = keys['KeyW'] || keys['ArrowUp'] || vi.tuck || (gp.connected && (gp.zr || gp.ly < -0.35));
      const braking = keys['KeyS'] || keys['ArrowDown'] || (gp.connected && (gp.zl || gp.ly > 0.35));

      const targetSpeed = tucking ? 46 : braking ? 22 : 35;
      speed += (targetSpeed - speed) * Math.min(1, dt * 2.5);

      latVel = THREE.MathUtils.lerp(latVel, steer * 15.5, Math.min(1, dt * 8.5));
      sx = THREE.MathUtils.clamp(sx + latVel * dt, -trackHalfW + 0.8, trackHalfW - 0.8);
      sz -= speed * dt;

      if ((keys['Space'] || vi.jump || (gp.connected && gp.a)) && sy <= 0.02) {
        svy = 9.2;
        soundEngine.play('click');
      }
      for (const r of ramps) {
        if (Math.abs(sz - r.z) < 2.2 && Math.abs(sx - r.x) < 2.2 && sy < 0.8) {
          svy = 12.5;
          speed = Math.min(50, speed + 5);
          soundEngine.play('collect');
        }
      }
      if (sy > 0 || svy > 0) {
        sy += svy * dt;
        svy -= 24 * dt;
        if (sy <= 0) {
          sy = 0;
          svy = 0;
        }
      }

      if (sy <= 0.05 && (Math.abs(latVel) > 3.5 || speed > 36)) {
        particles.spawn(
          sx,
          0.18,
          sz + 0.8,
          -latVel * 0.35 + (Math.random() - 0.5) * 2,
          1.8 + Math.random() * 1.4,
          4,
          isNight ? 0x38bdf8 : 0xe0f2fe,
          0.55,
          0.32
        );
      }

      for (const g of gates) {
        if (!g.cleared && !g.missed && sz <= g.z) {
          if (Math.abs(sx - g.x) <= g.width * 0.58) {
            g.cleared = true;
            gatesHit++;
            soundEngine.play('collect');
          } else {
            g.missed = true;
            penalty += 2.0;
            soundEngine.play('hit');
          }
        }
      }

      skier.position.set(sx, sy, sz);
      skier.rotation.set(tucking ? 0.14 : 0, -latVel * 0.032, -latVel * 0.045);

      particles.update(dt, -10);

      skier.getWorldPosition(skierWorldPos);
      camWorldTarget.set(skierWorldPos.x * 0.85, skierWorldPos.y + 4.4, skierWorldPos.z + 7.8);
      camera.position.lerp(camWorldTarget, Math.min(1, dt * 10));
      camera.lookAt(skierWorldPos.x, skierWorldPos.y + 0.1, skierWorldPos.z - 26);
      skyDome.position.copy(camera.position);
      for (let i = 0; i < auroraRibbons.length; i++) {
        auroraRibbons[i].position.set(
          camera.position.x,
          camera.position.y + Math.sin(elapsed * 0.55 + i) * 2.2,
          camera.position.z
        );
      }
      if (nightSnowPoints) {
        nightSnowPoints.position.set(camera.position.x, camera.position.y - 6, camera.position.z - 35);
        const sArr = nightSnowPoints.geometry.attributes.position.array as Float32Array;
        for (let i = 0; i < sArr.length; i += 3) {
          sArr[i + 1] -= dt * 4.2;
          if (sArr[i + 1] < 0) sArr[i + 1] = 18;
        }
        nightSnowPoints.geometry.attributes.position.needsUpdate = true;
      }
      rig.updateKeyTarget(skierWorldPos.x, skierWorldPos.y, skierWorldPos.z, 32, 46, 22);

      hudTimer += dt;
      if (hudTimer >= 0.07) {
        hudTimer = 0;
        setHud({
          distPct: Math.min(100, Math.round((-sz / courseLength) * 100)),
          speed: Math.round(speed * 2.5),
          gatesHit,
          totalGates: gates.length,
          elapsed: raceTime,
          penalty,
        });
      }

      if (sz <= -courseLength) {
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
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Run Time</div>
                <div className="font-mono text-base font-bold text-amber-400 tabular-nums">
                  {formatRaceTime(hud.elapsed + hud.penalty)}
                </div>
              </div>
              <div className="bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Gates</div>
                <div className="font-mono text-base font-bold text-emerald-400 tabular-nums">
                  {hud.gatesHit}/{hud.totalGates}
                </div>
              </div>
              <div className="bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Speed · Progress</div>
                <div className="font-mono text-sm font-semibold text-white tabular-nums">
                  {hud.speed} km/h · {hud.distPct}%
                </div>
              </div>
            </div>

            <div className="pointer-events-auto inline-flex items-center gap-1 p-1 rounded-lg bg-[#0E131D]/90 border border-white/15 w-fit">
              <button
                type="button"
                onClick={() => setPackId('alpine-day')}
                className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer transition-colors ${
                  packId === 'alpine-day'
                    ? 'bg-sky-400 text-[#05121d]'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Alpine Day
              </button>
              <button
                type="button"
                disabled={!nightUnlocked}
                title={
                  nightUnlocked
                    ? 'Night Powder (+25% score bonus)'
                    : `Unlocks at ${GLACIER_NIGHT_POWDER_UNLOCK_PTS} studio pts`
                }
                onClick={() => nightUnlocked && setPackId('night-powder')}
                className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors ${
                  packId === 'night-powder'
                    ? 'bg-emerald-400 text-[#04140e] cursor-pointer'
                    : nightUnlocked
                    ? 'text-slate-300 hover:text-white cursor-pointer'
                    : 'text-slate-500 cursor-not-allowed'
                }`}
              >
                {nightUnlocked ? 'Night Powder' : `Night (${GLACIER_NIGHT_POWDER_UNLOCK_PTS} pts)`}
              </button>
            </div>
          </div>

          {touchControls && (
            <div className="fixed bottom-4 left-4 right-4 z-10 flex justify-between pointer-events-none">
              <div className="flex gap-2 pointer-events-auto">
                <button
                  type="button"
                  onPointerDown={() => (vInputRef.current.steer = -1)}
                  onPointerUp={() => (vInputRef.current.steer = 0)}
                  className="w-16 h-12 rounded-lg bg-[#131924]/90 border border-white/20 text-xs font-bold text-white"
                >
                  Carve L
                </button>
                <button
                  type="button"
                  onPointerDown={() => (vInputRef.current.steer = 1)}
                  onPointerUp={() => (vInputRef.current.steer = 0)}
                  className="w-16 h-12 rounded-lg bg-[#131924]/90 border border-white/20 text-xs font-bold text-white"
                >
                  Carve R
                </button>
              </div>
              <div className="flex gap-2 pointer-events-auto">
                <button
                  type="button"
                  onPointerDown={() => (vInputRef.current.tuck = true)}
                  onPointerUp={() => (vInputRef.current.tuck = false)}
                  className="px-4 h-12 rounded-lg bg-sky-500 text-[#0A0D13] text-xs font-bold"
                >
                  Tuck
                </button>
                <button
                  type="button"
                  onPointerDown={() => (vInputRef.current.jump = true)}
                  onPointerUp={() => (vInputRef.current.jump = false)}
                  className="px-4 h-12 rounded-lg bg-amber-500 text-[#0A0D13] text-xs font-bold"
                >
                  Jump
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
