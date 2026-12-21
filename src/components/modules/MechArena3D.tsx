import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { soundEngine } from '../../utils/audio';
import { getGamepadInput } from '../../utils/gamepad';
import {
  getActiveModifierTempoScale,
  loadProgression,
  subscribeProgression,
} from '../../utils/progression';
import {
  addThreePointLighting,
  createMetalPBRTextures,
  createParticlePool,
  createSkyGradientDome,
  createTechPanelPBRTextures,
  PBRTextureSet,
} from '../../utils/threeMaterials';
import {
  createAnimatedWaterMaterial,
  createBeveledBox,
  updateShaderTime,
} from '../../utils/threePrimitives';
import { createStudioScene } from '../../utils/threeSetup';
import { RunOutcome, ShellPhase } from '../ModuleShell';
import { StagePackBar } from '../StagePackBar';

interface MechArena3DProps {
  phase: ShellPhase;
  runId: number;
  touchControls: boolean;
  onSessionEnd: (outcome: RunOutcome) => void;
}

interface MechModel {
  root: THREE.Group;
  torso: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
}

interface EnemyMech {
  model: MechModel;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  walkPhase: number;
  fireCd: number;
  heavy: boolean;
  active: boolean;
}

interface PlasmaShot {
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  fromPlayer: boolean;
  damage: number;
  life: number;
  active: boolean;
}

function buildMechRig(chassisHex: number, coreHex: number, metalPbr: PBRTextureSet): MechModel {
  const root = new THREE.Group();
  const metalMat = new THREE.MeshPhysicalMaterial({
    color: chassisHex,
    map: metalPbr.map,
    normalMap: metalPbr.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: metalPbr.roughnessMap,
    roughness: 0.42,
    metalness: 0.44,
    clearcoat: 0.45,
    envMapIntensity: 0.75,
  });
  const jointMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.46, metalness: 0.68 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.18, metalness: 0.94 });
  const glowMat = new THREE.MeshStandardMaterial({
    color: coreHex,
    emissive: coreHex,
    emissiveIntensity: 1.35,
    roughness: 0.16,
  });

  // Sculpted flared lower greave geometry via Lathe
  const shinPts = [
    new THREE.Vector2(0.18, -0.45),
    new THREE.Vector2(0.32, -0.4),
    new THREE.Vector2(0.28, 0.05),
    new THREE.Vector2(0.22, 0.42),
    new THREE.Vector2(0.16, 0.48),
  ];
  const shinGeo = new THREE.LatheGeometry(shinPts, 16);
  const thighGeo = createBeveledBox(0.4, 0.72, 0.48, 0.12, 2);
  const footGeo = createBeveledBox(0.56, 0.22, 0.88, 0.07, 2);
  const kneeGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.46, 12);
  kneeGeo.rotateZ(Math.PI * 0.5);

  const makeLeg = (side: number) => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.66, 1.38, 0);
    const hipBall = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), jointMat);
    const thigh = new THREE.Mesh(thighGeo, metalMat);
    thigh.position.set(0, -0.34, 0.06);
    thigh.rotation.x = -0.18;
    const knee = new THREE.Mesh(kneeGeo, chromeMat);
    knee.position.set(0, -0.66, 0.14);
    const shin = new THREE.Mesh(shinGeo, jointMat);
    shin.position.set(0, -0.96, -0.02);
    shin.rotation.x = 0.12;
    const piston = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.62, 8), chromeMat);
    piston.position.set(0, -0.78, -0.22);
    const foot = new THREE.Mesh(footGeo, metalMat);
    foot.position.set(0, -1.27, 0.12);
    foot.castShadow = true;
    leg.add(hipBall, thigh, knee, shin, piston, foot);
    root.add(leg);
    return leg;
  };

  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  const pelvis = new THREE.Mesh(createBeveledBox(1.16, 0.36, 0.82, 0.12, 2), jointMat);
  pelvis.position.y = 1.46;
  const waistRing = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.24, 16), chromeMat);
  waistRing.position.y = 1.66;
  root.add(pelvis, waistRing);

  const torso = new THREE.Group();
  torso.position.y = 1.78;
  root.add(torso);

  // Tapered armored carapace profile extruded with chamfered bevels
  const torsoProfile = new THREE.Shape();
  torsoProfile.moveTo(-0.52, 0);
  torsoProfile.lineTo(0.56, 0);
  torsoProfile.lineTo(0.68, 0.56);
  torsoProfile.lineTo(0.48, 1.12);
  torsoProfile.lineTo(-0.44, 1.12);
  torsoProfile.lineTo(-0.64, 0.52);
  torsoProfile.closePath();
  const chestGeo = new THREE.ExtrudeGeometry(torsoProfile, {
    depth: 1.24,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.1,
    bevelSegments: 2,
  });
  chestGeo.rotateY(Math.PI * 0.5);
  chestGeo.translate(-0.62, 0, 0);
  const chest = new THREE.Mesh(chestGeo, metalMat);
  chest.castShadow = true;
  torso.add(chest);

  // Rear jump-thruster backpack + twin glowing exhaust vents
  const pack = new THREE.Mesh(createBeveledBox(0.88, 0.72, 0.44, 0.1, 2), jointMat);
  pack.position.set(0, 0.62, -0.74);
  torso.add(pack);
  for (const sx of [-0.26, 0.26]) {
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.19, 0.26, 12), chromeMat);
    nozzle.rotation.x = 0.35;
    nozzle.position.set(sx, 0.36, -0.95);
    const jet = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), glowMat);
    jet.position.set(sx, 0.28, -1.04);
    torso.add(nozzle, jet);
  }

  // Curved glowing panoramic visor & turbine chest core
  const visorCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.46, 0.78, 0.48),
    new THREE.Vector3(0, 0.82, 0.68),
    new THREE.Vector3(0.46, 0.78, 0.48),
  ]);
  const visor = new THREE.Mesh(new THREE.TubeGeometry(visorCurve, 12, 0.08, 8, false), glowMat);
  torso.add(visor);

  const coreCollar = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.055, 8, 20), chromeMat);
  coreCollar.position.set(0, 0.36, 0.65);
  const coreVent = new THREE.Mesh(new THREE.SphereGeometry(0.23, 14, 10), glowMat);
  coreVent.scale.set(1, 1, 0.45);
  coreVent.position.set(0, 0.36, 0.64);
  torso.add(coreCollar, coreVent);

  // Rounded shoulder pauldrons + twin rotary missile pods with exposed warhead tips
  const pauldronGeo = new THREE.SphereGeometry(0.42, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.6);
  const podGeo = createBeveledBox(0.54, 0.46, 0.66, 0.11, 2);
  const tipGeo = new THREE.SphereGeometry(0.065, 8, 6);
  for (const sx of [-1, 1]) {
    const pauldron = new THREE.Mesh(pauldronGeo, metalMat);
    pauldron.position.set(sx * 0.82, 0.88, 0);
    pauldron.rotation.z = -sx * 0.35;
    const pod = new THREE.Mesh(podGeo, jointMat);
    pod.position.set(sx * 0.66, 1.32, -0.06);
    torso.add(pauldron, pod);
    for (let r = -1; r <= 1; r += 2) {
      for (let c = -1; c <= 1; c += 2) {
        const warhead = new THREE.Mesh(tipGeo, glowMat);
        warhead.position.set(sx * 0.66 + c * 0.11, 1.32 + r * 0.09, 0.28);
        torso.add(warhead);
      }
    }
  }

  // Right arm: 6-barrel rotary gatling cannon + clamp rings
  const gunPivot = new THREE.Group();
  gunPivot.position.set(-1.02, 0.45, 0.1);
  const breech = new THREE.Mesh(createBeveledBox(0.36, 0.38, 0.68, 0.09, 2), jointMat);
  const clamp = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.14, 14), chromeMat);
  clamp.rotation.x = Math.PI * 0.5;
  clamp.position.set(0, 0, 0.92);
  gunPivot.add(breech, clamp);
  const miniBarrelGeo = new THREE.CylinderGeometry(0.036, 0.036, 1.1, 8);
  miniBarrelGeo.rotateX(Math.PI * 0.5);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const mb = new THREE.Mesh(miniBarrelGeo, chromeMat);
    mb.position.set(Math.cos(a) * 0.11, Math.sin(a) * 0.11, 0.68);
    gunPivot.add(mb);
  }
  torso.add(gunPivot);

  // Left arm: Sculpted beveled hex riot shield
  const shieldShape = new THREE.Shape();
  shieldShape.moveTo(-0.34, -0.52);
  shieldShape.lineTo(0.34, -0.52);
  shieldShape.lineTo(0.46, 0.12);
  shieldShape.lineTo(0.24, 0.56);
  shieldShape.lineTo(-0.24, 0.56);
  shieldShape.lineTo(-0.46, 0.12);
  shieldShape.closePath();
  const shieldGeo = new THREE.ExtrudeGeometry(shieldShape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.04,
    bevelSegments: 2,
  });
  shieldGeo.rotateY(Math.PI * 0.5);
  const shieldArm = new THREE.Mesh(shieldGeo, metalMat);
  shieldArm.position.set(0.96, 0.44, 0.25);
  const shieldCore = new THREE.Mesh(createBeveledBox(0.08, 0.44, 0.14, 0.03, 1), glowMat);
  shieldCore.position.set(1.09, 0.48, 0.25);
  torso.add(shieldArm, shieldCore);

  return { root, torso, leftLeg, rightLeg };
}

export function MechArena3D({ phase, runId, touchControls, onSessionEnd }: MechArena3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const onSessionEndRef = useRef(onSessionEnd);
  onSessionEndRef.current = onSessionEnd;

  const [studioXp, setStudioXp] = useState(() => loadProgression().xp);
  const [packId, setPackId] = useState<'default' | 'master'>('default');
  const packRef = useRef<'default' | 'master'>('default');
  packRef.current = packId;
  const masterUnlocked = studioXp >= 550;

  const [hud, setHud] = useState({ score: 0, hp: 100, wave: 1, kills: 0, salvoReady: true });
  const vInRef = useRef({ moveX: 0, moveZ: 0, fire: false, salvo: false });

  useEffect(() => {
    return subscribeProgression((p) => setStudioXp(p.xp));
  }, []);

  useEffect(() => {
    const mountEl = mountRef.current;
    if (!mountEl) return;

    const isMaster = packRef.current === 'master' && loadProgression().xp >= 550;

    const studio = createStudioScene(mountEl, {
      backgroundColor: isMaster ? 0x050b1c : 0x0c101a,
      fogColor: isMaster ? 0x0e1d40 : 0x161c2b,
      fogExp2: isMaster ? 0.008 : 0.0085,
      exposure: isMaster ? 1.22 : 1.16,
      envTheme: 'neon',
      bloom: {
        strength: isMaster ? 0.52 : 0.42,
        radius: 0.46,
        threshold: isMaster ? 0.78 : 0.82,
      },
    });
    const { scene, isSoftwareGl, maxAnisotropy } = studio;

    const skyDome = createSkyGradientDome(
      isMaster ? '#030816' : '#0a0e18',
      isMaster ? '#0d2552' : '#1f293c',
      isMaster ? '#1d4ed8' : '#542a16',
      {
        cloudDensity: isMaster ? 0.18 : 0.25,
        starDensity: isMaster ? 0.78 : 0.35,
      }
    );
    scene.add(skyDome);
    const rig = addThreePointLighting(scene, {
      keyColor: isMaster ? 0x93c5fd : 0xffd5a0,
      keyIntensity: isMaster ? 2.55 : 2.4,
      keyPos: [22, 34, 18],
      hemiSky: isMaster ? 0x38bdf8 : 0x67e8f9,
      hemiGround: isMaster ? 0x0b1636 : 0x7c2d12,
      hemiIntensity: isMaster ? 0.76 : 0.72,
      rimColor: isMaster ? 0xf59e0b : 0x38bdf8,
      rimIntensity: isMaster ? 1.15 : 0.98,
      shadowBounds: 40,
      castShadow: !isSoftwareGl,
    });

    const metalPbr = createMetalPBRTextures(isMaster ? '#6c8ab5' : '#7c8899', maxAnisotropy, 2, 2);
    const deckPbr = createTechPanelPBRTextures(
      isMaster ? '#0d1933' : '#171e2c',
      isMaster ? '#38bdf8' : '#06b6d4',
      maxAnisotropy,
      12,
      12
    );

    const arenaHalf = 30;
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(arenaHalf * 2 + 8, arenaHalf * 2 + 8),
      new THREE.MeshStandardMaterial({
        map: deckPbr.map,
        normalMap: deckPbr.normalMap,
        normalScale: new THREE.Vector2(0.8, 0.8),
        roughnessMap: deckPbr.roughnessMap,
        roughness: 0.56,
        metalness: 0.45,
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    // Center holographic arena battle ring inlay
    const centerRing = new THREE.Mesh(
      new THREE.RingGeometry(4.6, 5.1, 48),
      new THREE.MeshBasicMaterial({ color: 0x06b6d4, transparent: true, opacity: 0.42, side: THREE.DoubleSide })
    );
    centerRing.rotation.x = -Math.PI * 0.5;
    centerRing.position.y = 0.03;
    scene.add(centerRing);

    // Animated molten slag furnace troughs + overhead crucible spout pipes + iron containment curbs
    const lavaMat = createAnimatedWaterMaterial({
      color: 0xf97316,
      emissive: 0xea580c,
      roughness: 0.22,
      metalness: 0.1,
      waveAmp: 0.12,
      waveFreq: 0.55,
      foamColor: 0xfef08a,
      skyReflectColor: 0xfb923c,
    });
    const ironCurbMat = new THREE.MeshStandardMaterial({
      map: metalPbr.map,
      normalMap: metalPbr.normalMap,
      color: 0x1e293b,
      roughness: 0.48,
      metalness: 0.78,
    });
    for (const sx of [-1, 1]) {
      const curb = new THREE.Mesh(createBeveledBox(3.6, 0.5, 24, 0.1, 2), ironCurbMat);
      curb.position.set(sx * (arenaHalf + 1.5), 0.14, 0);
      const vatGeo = new THREE.PlaneGeometry(2.6, 22, 8, 28);
      vatGeo.rotateX(-Math.PI * 0.5);
      const vat = new THREE.Mesh(vatGeo, lavaMat);
      vat.position.set(sx * (arenaHalf + 1.5), 0.41, 0);
      const forgeGlow = new THREE.PointLight(0xf97316, 24, 24, 1.5);
      forgeGlow.position.set(sx * (arenaHalf + 1.2), 2.5, 0);
      scene.add(curb, vat, forgeGlow);
    }

    // Perimeter Industrial Foundry Steel Colonnade & Overhead Gantry Trusses
    const steelMat = new THREE.MeshStandardMaterial({
      map: metalPbr.map,
      normalMap: metalPbr.normalMap,
      color: 0x263142,
      roughness: 0.46,
      metalness: 0.74,
    });
    const sodiumLampMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
    for (let i = -2; i <= 2; i++) {
      const zPos = i * 14;
      for (const sx of [-1, 1]) {
        const xPos = sx * (arenaHalf + 3.4);
        const beam = new THREE.Mesh(createBeveledBox(1.5, 23, 1.8, 0.14, 1), steelMat);
        beam.position.set(xPos, 11.5, zPos);
        scene.add(beam);
      }
      if (i <= 0 && i % 2 !== 0) {
        const truss = new THREE.Mesh(createBeveledBox(arenaHalf * 2 + 8, 1.1, 1.2, 0.1, 1), steelMat);
        truss.position.set(0, 22.4, zPos);
        scene.add(truss);
        for (const lx of [-18, 0, 18]) {
          const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.65, 0.35, 12), sodiumLampMat);
          lamp.position.set(lx, 21.7, zPos);
          scene.add(lamp);
        }
      }
    }
    // Back catwalk railing + industrial silos framing skyline
    for (let sx = -24; sx <= 24; sx += 16) {
      const silo = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.4, 14, 18), steelMat);
      silo.position.set(sx, 7, -arenaHalf - 5.5);
      const siloDome = new THREE.Mesh(new THREE.SphereGeometry(3.2, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), steelMat);
      siloDome.position.set(sx, 14, -arenaHalf - 5.5);
      const warningRing = new THREE.Mesh(new THREE.TorusGeometry(3.32, 0.12, 8, 22), sodiumLampMat);
      warningRing.rotation.x = Math.PI * 0.5;
      warningRing.position.set(sx, 12.2, -arenaHalf - 5.5);
      scene.add(silo, siloDome, warningRing);
    }

    // Sculpted flanged industrial foundry columns
    const pillars: { x: number; z: number; r: number }[] = [
      { x: -11, z: -11, r: 2.2 },
      { x: 11, z: -11, r: 2.2 },
      { x: -11, z: 11, r: 2.2 },
      { x: 11, z: 11, r: 2.2 },
    ];
    const pillarProfile = [
      new THREE.Vector2(2.35, 0),
      new THREE.Vector2(2.35, 0.7),
      new THREE.Vector2(1.9, 1.15),
      new THREE.Vector2(1.85, 5.2),
      new THREE.Vector2(2.25, 5.7),
      new THREE.Vector2(2.25, 6.4),
      new THREE.Vector2(0, 6.6),
    ];
    const pillarGeo = new THREE.LatheGeometry(pillarProfile, 18);
    const pillarMat = new THREE.MeshStandardMaterial({
      map: metalPbr.map,
      normalMap: metalPbr.normalMap,
      roughnessMap: metalPbr.roughnessMap,
      color: 0x3b485c,
      roughness: 0.45,
      metalness: 0.68,
    });
    const collarMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0.75,
      roughness: 0.3,
    });
    for (const p of pillars) {
      const m = new THREE.Mesh(pillarGeo, pillarMat);
      m.position.set(p.x, 0, p.z);
      m.castShadow = !isSoftwareGl;
      m.receiveShadow = true;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.94, 0.11, 10, 24), collarMat);
      ring.rotation.x = Math.PI * 0.5;
      ring.position.set(p.x, 3.2, p.z);
      scene.add(m, ring);
    }

    const playerMech = buildMechRig(0xcbd5e1, 0x22d3ee, metalPbr);
    scene.add(playerMech.root);

    const reticle = new THREE.Mesh(
      new THREE.RingGeometry(0.65, 0.85, 20),
      new THREE.MeshBasicMaterial({ color: 0x22d3ee, side: THREE.DoubleSide })
    );
    reticle.rotation.x = -Math.PI / 2;
    reticle.position.y = 0.06;
    scene.add(reticle);

    const enemies: EnemyMech[] = [];
    for (let i = 0; i < 8; i++) {
      const heavy = i % 3 === 2;
      const em = buildMechRig(heavy ? 0xdc2626 : 0x64748b, heavy ? 0xfbbf24 : 0xf43f5e, metalPbr);
      if (heavy) em.root.scale.setScalar(1.22);
      em.root.visible = false;
      scene.add(em.root);
      enemies.push({
        model: em,
        x: 0,
        z: 0,
        hp: 4,
        maxHp: 4,
        walkPhase: i,
        fireCd: 1.5,
        heavy,
        active: false,
      });
    }

    const shots: PlasmaShot[] = [];
    const shotGeo = new THREE.SphereGeometry(0.24, 10, 8);
    const pShotMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    const eShotMat = new THREE.MeshBasicMaterial({ color: 0xf43f5e });
    for (let i = 0; i < 40; i++) {
      const m = new THREE.Mesh(shotGeo, i < 24 ? pShotMat : eShotMat);
      m.visible = false;
      scene.add(m);
      shots.push({
        mesh: m,
        x: 0,
        y: 2.0,
        z: 0,
        vx: 0,
        vz: 0,
        fromPlayer: i < 24,
        damage: 1,
        life: 0,
        active: false,
      });
    }

    const particles = createParticlePool(scene, 140);

    const camera = new THREE.PerspectiveCamera(52, 1, 0.5, 480);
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

    const raycaster = new THREE.Raycaster();
    const mouseNdc = new THREE.Vector2();
    const aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.8);
    const aimPt = new THREE.Vector3(0, 1.8, -6);
    let mouseDown = false;

    const updateAim = (cx: number, cy: number) => {
      const rect = mountEl.getBoundingClientRect();
      mouseNdc.x = ((cx - rect.left) / rect.width) * 2 - 1;
      mouseNdc.y = -((cy - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(mouseNdc, camera);
      raycaster.ray.intersectPlane(aimPlane, aimPt);
    };
    const onPointerMove = (e: PointerEvent) => updateAim(e.clientX, e.clientY);
    const onPointerDown = (e: PointerEvent) => {
      if ((e.target as HTMLElement)?.closest('button')) return;
      updateAim(e.clientX, e.clientY);
      mouseDown = true;
    };
    const onPointerUp = () => {
      mouseDown = false;
    };
    mountEl.addEventListener('pointermove', onPointerMove);
    mountEl.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);

    let px = 0;
    let pz = 0;
    let pYaw = 0;
    let walkAnim = 0;
    let hp = 100;
    let wave = 1;
    let kills = 0;
    let score = 0;
    let fireCd = 0;
    let salvoCd = 0;
    let hudTimer = 0;
    let ended = false;

    const spawnShot = (fromPlayer: boolean, x: number, z: number, ang: number, spd: number, dmg: number) => {
      const start = fromPlayer ? 0 : 24;
      const end = fromPlayer ? 24 : 40;
      for (let i = start; i < end; i++) {
        const s = shots[i];
        if (!s.active) {
          s.active = true;
          s.fromPlayer = fromPlayer;
          s.x = x;
          s.y = 2.05;
          s.z = z;
          s.vx = Math.sin(ang) * spd;
          s.vz = Math.cos(ang) * spd;
          s.damage = dmg;
          s.life = 1.9;
          s.mesh.position.set(x, s.y, z);
          s.mesh.visible = true;
          return;
        }
      }
    };

    const spawnWave = (w: number) => {
      const count = Math.min(8, 2 + w);
      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        if (i < count) {
          const a = (i / count) * Math.PI * 2 + w * 0.5;
          e.x = Math.cos(a) * 23;
          e.z = Math.sin(a) * 23;
          e.hp = (e.heavy ? 6 : 3) + Math.floor(w * 0.8);
          e.maxHp = e.hp;
          e.fireCd = 1.2 + i * 0.3;
          e.active = true;
          e.model.root.visible = true;
          e.model.root.position.set(e.x, 0, e.z);
        } else {
          e.active = false;
          e.model.root.visible = false;
        }
      }
    };

    const resetRun = () => {
      px = 0;
      pz = 0;
      pYaw = 0;
      hp = 100;
      wave = 1;
      kills = 0;
      score = 0;
      fireCd = 0;
      salvoCd = 0;
      ended = false;
      particles.reset();
      for (const s of shots) {
        s.active = false;
        s.mesh.visible = false;
      }
      spawnWave(1);
      playerMech.root.position.set(px, 0, pz);
      camera.position.set(px * 0.72, 20, pz * 0.72 + 19);
      camera.lookAt(px * 0.85, 1.2, pz * 0.85 - 2);
      setHud({ score: 0, hp: 100, wave: 1, kills: 0, salvoReady: true });
    };
    resetRun();

    const finishRun = () => {
      if (ended) return;
      ended = true;
      const finalScore = isMaster ? Math.round(score * 1.25) : Math.round(score);
      onSessionEndRef.current({
        score: finalScore,
        won: wave >= 4 || kills >= 14,
        summaryLabel: `${isMaster ? 'Cobalt Foundry · ' : ''}Foundry Wave ${wave} · ${kills} rogue mechs dismantled`,
        metrics: [
          { label: 'Score', value: finalScore.toLocaleString() },
          { label: 'Wave', value: `${wave}` },
          { label: 'Mechs Down', value: `${kills}` },
        ],
      });
    };

    const pushOutPillars = (x: number, z: number): [number, number] => {
      let nx = THREE.MathUtils.clamp(x, -arenaHalf + 1.4, arenaHalf - 1.4);
      let nz = THREE.MathUtils.clamp(z, -arenaHalf + 1.4, arenaHalf - 1.4);
      for (const p of pillars) {
        const dx = nx - p.x;
        const dz = nz - p.z;
        const d = Math.hypot(dx, dz);
        if (d < p.r + 1.1 && d > 0.001) {
          nx = p.x + (dx / d) * (p.r + 1.1);
          nz = p.z + (dz / d) * (p.r + 1.1);
        }
      }
      return [nx, nz];
    };

    const camScratch = new THREE.Vector3();

    let tempoScale = getActiveModifierTempoScale();
    const unsubTempo = subscribeProgression((next) => {
      tempoScale = getActiveModifierTempoScale(next);
    });

    const stopLoop = studio.startLoop((rawDt, elapsed) => {
      updateShaderTime(lavaMat, elapsed);
      updateShaderTime(skyDome.material, elapsed);

      if (phaseRef.current === 'title') {
        const a = elapsed * 0.35;
        camera.position.set(Math.cos(a) * 14, 7.5, Math.sin(a) * 14);
        camera.lookAt(0, 1.8, 0);
        playerMech.torso.rotation.y = Math.sin(elapsed) * 0.6;
        studio.render(camera);
        return;
      }

      if (phaseRef.current !== 'active') {
        studio.render(camera);
        return;
      }

      const dt = Math.min(0.065, rawDt * tempoScale);

      const vi = vInRef.current;
      const gp = getGamepadInput();
      let mx = vi.moveX + (gp.connected ? gp.lx : 0);
      let mz = vi.moveZ + (gp.connected ? gp.ly : 0);
      if (keys['KeyA'] || keys['ArrowLeft']) mx -= 1;
      if (keys['KeyD'] || keys['ArrowRight']) mx += 1;
      if (keys['KeyW'] || keys['ArrowUp']) mz -= 1;
      if (keys['KeyS'] || keys['ArrowDown']) mz += 1;
      const mLen = Math.hypot(mx, mz);
      if (mLen > 0.05) {
        mx /= Math.max(1, mLen);
        mz /= Math.max(1, mLen);
        px += mx * 11.5 * dt;
        pz += mz * 11.5 * dt;
        [px, pz] = pushOutPillars(px, pz);
        walkAnim += dt * 11;
      }

      if (gp.connected && Math.hypot(gp.rx, gp.ry) > 0.16) {
        aimPt.set(px + gp.rx * 12, 1.8, pz + gp.ry * 12);
      }

      playerMech.leftLeg.rotation.x = Math.sin(walkAnim) * 0.45;
      playerMech.rightLeg.rotation.x = -Math.sin(walkAnim) * 0.45;
      pYaw = Math.atan2(aimPt.x - px, aimPt.z - pz);
      playerMech.root.position.set(px, 0, pz);
      playerMech.torso.rotation.y = pYaw;
      reticle.position.set(aimPt.x, 0.06, aimPt.z);

      fireCd = Math.max(0, fireCd - dt);
      salvoCd = Math.max(0, salvoCd - dt);

      if ((mouseDown || keys['Space'] || vi.fire || (gp.connected && (gp.zr || gp.a))) && fireCd <= 0) {
        fireCd = 0.16;
        spawnShot(true, px + Math.sin(pYaw) * 1.4, pz + Math.cos(pYaw) * 1.4, pYaw, 38, 1);
        soundEngine.play('shoot');
      }

      if ((keys['KeyE'] || keys['ShiftLeft'] || vi.salvo || (gp.connected && (gp.r || gp.b))) && salvoCd <= 0) {
        salvoCd = 4.0;
        for (let k = -2; k <= 2; k++) {
          spawnShot(true, px + Math.sin(pYaw) * 1.2, pz + Math.cos(pYaw) * 1.2, pYaw + k * 0.14, 32, 2);
        }
        soundEngine.play('win');
      }

      let alive = 0;
      for (const e of enemies) {
        if (!e.active) continue;
        alive++;
        const dx = px - e.x;
        const dz = pz - e.z;
        const dist = Math.max(0.1, Math.hypot(dx, dz));
        const ang = Math.atan2(dx, dz);
        const eSpd = e.heavy ? 4.2 : 6.4;
        if (dist > 8.5) {
          e.x += (dx / dist) * eSpd * dt;
          e.z += (dz / dist) * eSpd * dt;
          [e.x, e.z] = pushOutPillars(e.x, e.z);
          e.walkPhase += dt * 8;
        }
        e.model.root.position.set(e.x, 0, e.z);
        e.model.torso.rotation.y = ang;
        e.model.leftLeg.rotation.x = Math.sin(e.walkPhase) * 0.4;
        e.model.rightLeg.rotation.x = -Math.sin(e.walkPhase) * 0.4;

        e.fireCd -= dt;
        if (e.fireCd <= 0 && dist < 36) {
          e.fireCd = Math.max(1.0, 2.2 - wave * 0.12);
          spawnShot(false, e.x + Math.sin(ang) * 1.4, e.z + Math.cos(ang) * 1.4, ang, 22, e.heavy ? 16 : 10);
        }
      }

      if (alive === 0) {
        wave++;
        hp = Math.min(100, hp + 20);
        score += 350 * wave;
        spawnWave(wave);
        soundEngine.play('win');
      }

      for (const s of shots) {
        if (!s.active) continue;
        s.life -= dt;
        s.x += s.vx * dt;
        s.z += s.vz * dt;
        s.mesh.position.set(s.x, s.y, s.z);
        if (s.life <= 0 || Math.abs(s.x) > arenaHalf || Math.abs(s.z) > arenaHalf) {
          s.active = false;
          s.mesh.visible = false;
          continue;
        }

        // Pillar block check
        let hitPillar = false;
        for (const p of pillars) {
          if (Math.hypot(s.x - p.x, s.z - p.z) < p.r) {
            hitPillar = true;
            break;
          }
        }
        if (hitPillar) {
          s.active = false;
          s.mesh.visible = false;
          continue;
        }

        if (s.fromPlayer) {
          for (const e of enemies) {
            if (!e.active) continue;
            if (Math.hypot(s.x - e.x, s.z - e.z) < 1.55) {
              s.active = false;
              s.mesh.visible = false;
              e.hp -= s.damage;
              particles.spawn(e.x, 2.0, e.z, (Math.random() - 0.5) * 8, 5, (Math.random() - 0.5) * 8, 0x38bdf8, 0.85, 0.35);
              if (e.hp <= 0) {
                e.active = false;
                e.model.root.visible = false;
                kills++;
                score += (e.heavy ? 300 : 180) * wave;
                soundEngine.play('collect');
                for (let k = 0; k < 12; k++) {
                  particles.spawn(
                    e.x,
                    1.6,
                    e.z,
                    (Math.random() - 0.5) * 14,
                    4 + Math.random() * 8,
                    (Math.random() - 0.5) * 14,
                    0xf97316,
                    1.2,
                    0.5
                  );
                }
              }
              break;
            }
          }
        } else if (Math.hypot(s.x - px, s.z - pz) < 1.35) {
          s.active = false;
          s.mesh.visible = false;
          hp = Math.max(0, hp - s.damage);
          soundEngine.play('hit');
          if (hp <= 0) finishRun();
        }
      }

      particles.update(dt, -12);

      camera.position.lerp(camScratch.set(px * 0.72, 20, pz * 0.72 + 19), Math.min(1, dt * 6));
      camera.lookAt(px * 0.85, 1.2, pz * 0.85 - 2);
      rig.updateKeyTarget(px, 0, pz, 22, 34, 18);

      hudTimer += dt;
      if (hudTimer >= 0.08) {
        hudTimer = 0;
        setHud({
          score: Math.round(score),
          hp: Math.round(hp),
          wave,
          kills,
          salvoReady: salvoCd <= 0,
        });
      }

      studio.render(camera);
    });

    return () => {
      unsubTempo();
      stopLoop();
      ro.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      mountEl.removeEventListener('pointermove', onPointerMove);
      mountEl.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      studio.dispose();
    };
  }, [runId, packId]);

  return (
    <div className="relative w-full h-full">
      <div ref={mountRef} className="w-full h-full cursor-crosshair" />

      {phase === 'active' && (
        <>
          <div className="fixed top-3 left-3 sm:top-4 sm:left-4 z-10 pointer-events-none flex flex-col gap-2">
            <div className="flex flex-wrap gap-2">
              <div className="bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Score</div>
                <div className="font-mono text-base font-bold text-white tabular-nums">
                  {hud.score.toLocaleString()}
                </div>
              </div>
              <div className="bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Reactor Armor</div>
                <div
                  className={`font-mono text-base font-bold tabular-nums ${
                    hud.hp > 45 ? 'text-emerald-400' : hud.hp > 20 ? 'text-amber-400' : 'text-red-400'
                  }`}
                >
                  {hud.hp}%
                </div>
              </div>
              <div className="bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Wave · Salvo [E]</div>
                <div className="font-mono text-sm font-bold text-cyan-300 tabular-nums">
                  W{hud.wave} · {hud.salvoReady ? 'READY' : 'RECHARGING'}
                </div>
              </div>
            </div>
            <StagePackBar
              defaultLabel="Forge Bay"
              masterLabel="Cobalt Foundry"
              activePack={packId}
              unlocked={masterUnlocked}
              unlockPts={550}
              masterAccentClass="bg-blue-400 text-[#0A0D13]"
              onSelect={setPackId}
            />
          </div>

          {touchControls && (
            <div className="fixed bottom-4 left-4 right-4 z-10 flex items-end justify-between pointer-events-none">
              <div className="grid grid-cols-3 gap-1.5 pointer-events-auto">
                <div />
                <button
                  type="button"
                  onPointerDown={() => (vInRef.current.moveZ = -1)}
                  onPointerUp={() => (vInRef.current.moveZ = 0)}
                  className="w-12 h-11 rounded-lg bg-[#131924]/90 border border-white/20 text-xs font-bold text-white"
                >
                  Up
                </button>
                <div />
                <button
                  type="button"
                  onPointerDown={() => (vInRef.current.moveX = -1)}
                  onPointerUp={() => (vInRef.current.moveX = 0)}
                  className="w-12 h-11 rounded-lg bg-[#131924]/90 border border-white/20 text-xs font-bold text-white"
                >
                  Left
                </button>
                <button
                  type="button"
                  onPointerDown={() => (vInRef.current.moveZ = 1)}
                  onPointerUp={() => (vInRef.current.moveZ = 0)}
                  className="w-12 h-11 rounded-lg bg-[#131924]/90 border border-white/20 text-xs font-bold text-white"
                >
                  Down
                </button>
                <button
                  type="button"
                  onPointerDown={() => (vInRef.current.moveX = 1)}
                  onPointerUp={() => (vInRef.current.moveX = 0)}
                  className="w-12 h-11 rounded-lg bg-[#131924]/90 border border-white/20 text-xs font-bold text-white"
                >
                  Right
                </button>
              </div>
              <div className="flex gap-2 pointer-events-auto">
                <button
                  type="button"
                  onPointerDown={() => (vInRef.current.salvo = true)}
                  onPointerUp={() => (vInRef.current.salvo = false)}
                  className="px-4 h-12 rounded-lg bg-cyan-400 text-[#0A0D13] text-xs font-bold"
                >
                  Salvo
                </button>
                <button
                  type="button"
                  onPointerDown={() => (vInRef.current.fire = true)}
                  onPointerUp={() => (vInRef.current.fire = false)}
                  className="px-5 h-12 rounded-lg bg-amber-500 text-[#0A0D13] text-xs font-bold"
                >
                  Gatling
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
