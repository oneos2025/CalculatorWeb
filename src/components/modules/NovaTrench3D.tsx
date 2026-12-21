import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { soundEngine } from '../../utils/audio';
import { getGamepadInput, triggerGamepadRumble } from '../../utils/gamepad';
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
  createSkyGradientDome,
  PBRTextureSet,
} from '../../utils/threeMaterials';
import {
  createAirfoilWingGeometry,
  createBeveledBox,
  createThrusterPlume,
  updateShaderTime,
} from '../../utils/threePrimitives';
import { createStudioScene } from '../../utils/threeSetup';
import { RunOutcome, ShellPhase } from '../ModuleShell';

interface NovaTrench3DProps {
  phase: ShellPhase;
  runId: number;
  touchControls: boolean;
  onSessionEnd: (outcome: RunOutcome) => void;
}

interface TrenchObstacle {
  segIdx: number;
  kind: 'pylon' | 'turret' | 'crossbar' | 'core';
  x: number;
  y: number;
  hp: number;
  group: THREE.Group;
  hit: boolean;
}

interface LaserBolt {
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  vz: number;
  life: number;
  active: boolean;
}

function createHullPlateTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Matte battleship-titanium hull armor base
  ctx.fillStyle = '#161e2e';
  ctx.fillRect(0, 0, size, size);

  // Subtle tonal armor plate grid
  const cols = 4;
  const rows = 4;
  const cw = size / cols;
  const ch = size / rows;
  const shades = ['#182133', '#151d2c', '#1b2538', '#141c2a'];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = shades[(r * 3 + c * 5) % shades.length];
      ctx.fillRect(c * cw + 3, r * ch + 3, cw - 6, ch - 6);

      // Subtle machined top/left bevel highlight
      ctx.fillStyle = 'rgba(148, 163, 184, 0.08)';
      ctx.fillRect(c * cw + 3, r * ch + 3, cw - 6, 2);
      ctx.fillRect(c * cw + 3, r * ch + 3, 2, ch - 6);

      // Recessed seam groove
      ctx.strokeStyle = 'rgba(5, 8, 16, 0.85)';
      ctx.lineWidth = 3;
      ctx.strokeRect(c * cw + 1.5, r * ch + 1.5, cw - 3, ch - 3);

      // Corner rivets
      ctx.fillStyle = 'rgba(100, 116, 139, 0.35)';
      for (const [rx, ry] of [
        [10, 10],
        [cw - 10, 10],
        [10, ch - 10],
        [cw - 10, ch - 10],
      ]) {
        ctx.beginPath();
        ctx.arc(c * cw + rx, r * ch + ry, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Occasional recessed dark cooling louver slats
  ctx.fillStyle = '#090d16';
  for (let sy = 0; sy < 4; sy++) {
    ctx.fillRect(cw + 22, ch + 28 + sy * 16, cw - 44, 7);
    ctx.fillRect(cw * 3 + 22, ch * 3 + 28 + sy * 16, cw - 44, 7);
  }

  // Sparse muted slate stencil line (no loud orange/red stripes)
  ctx.fillStyle = 'rgba(148, 163, 184, 0.16)';
  ctx.fillRect(cw * 0.15, ch * 2 + 18, cw * 0.7, 5);
  ctx.fillRect(cw * 2.15, 18, cw * 0.7, 5);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.5, 1.5);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function buildStarfighter(_metalPbr: PBRTextureSet): { group: THREE.Group; plumes: THREE.Group[] } {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: 0xdbeafe,
    roughness: 0.24,
    metalness: 0.72,
    clearcoat: 0.85,
  });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.28, metalness: 0.5 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.42, metalness: 0.84 });
  const glowMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.4,
    roughness: 0.14,
  });

  // Sculpted LatheGeometry needle-nose starfighter fuselage
  const hullPts = [
    new THREE.Vector2(0.0, -1.65),
    new THREE.Vector2(0.18, -1.15),
    new THREE.Vector2(0.36, -0.35),
    new THREE.Vector2(0.46, 0.35),
    new THREE.Vector2(0.42, 0.98),
    new THREE.Vector2(0.28, 1.32),
    new THREE.Vector2(0.0, 1.38),
  ];
  const hullGeo = new THREE.LatheGeometry(hullPts, 20);
  hullGeo.rotateX(Math.PI * 0.5);
  const hull = new THREE.Mesh(hullGeo, bodyMat);
  hull.scale.set(1.08, 0.76, 1.0);
  g.add(hull);

  // Tinted bubble canopy + astromech sensor dome
  const canopy = new THREE.Mesh(
    new THREE.SphereGeometry(0.28, 16, 12),
    new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.45,
      roughness: 0.08,
      metalness: 0.2,
      clearcoat: 1.0,
    })
  );
  canopy.scale.set(0.84, 0.62, 1.85);
  canopy.position.set(0, 0.24, -0.05);
  const astro = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), trimMat);
  astro.position.set(0, 0.28, 0.66);
  g.add(canopy, astro);

  // Swept cambered airfoil main delta wings + trim stripes
  const mainWingGeo = createAirfoilWingGeometry(3.85, 1.25, 0.46, 0.14, 0.55);
  mainWingGeo.rotateY(Math.PI * 0.5);
  const mainWings = new THREE.Mesh(mainWingGeo, bodyMat);
  mainWings.position.set(0, -0.02, 0.42);
  g.add(mainWings);

  // Dorsal tail stabilizer fin
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0);
  finShape.lineTo(0.75, 0);
  finShape.quadraticCurveTo(0.82, 0.48, 0.52, 0.68);
  finShape.quadraticCurveTo(0.25, 0.62, 0, 0.12);
  finShape.closePath();
  const finGeo = new THREE.ExtrudeGeometry(finShape, {
    depth: 0.06,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.015,
    bevelSegments: 2,
  });
  finGeo.rotateY(-Math.PI * 0.5);
  finGeo.translate(0.03, 0.16, 0.52);
  g.add(new THREE.Mesh(finGeo, trimMat));

  // Cheek intakes, wingtip laser pods & twin volumetric plasma thruster plumes
  const plumes: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const intake = new THREE.Mesh(createBeveledBox(0.28, 0.26, 0.78, 0.08, 2), darkMat);
    intake.position.set(s * 0.36, 0.02, 0.25);

    const tipPod = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 1.48, 12), trimMat);
    tipPod.rotation.x = Math.PI / 2;
    tipPod.position.set(s * 1.9, 0.12, 0.48);

    const tipGlow = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), glowMat);
    tipGlow.position.set(s * 1.9, 0.12, -0.28);

    const nozzle = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.045, 10, 18), darkMat);
    nozzle.position.set(s * 0.32, 0.02, 1.18);
    const plume = createThrusterPlume(0x38bdf8, 0xe0f2fe, 0.19, 1.55);
    plume.position.set(s * 0.32, 0.02, 1.44);
    plumes.push(plume);
    g.add(intake, tipPod, tipGlow, nozzle, plume);
  }

  return { group: g, plumes };
}

export function NovaTrench3D({ phase, runId, touchControls, onSessionEnd }: NovaTrench3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const onSessionEndRef = useRef(onSessionEnd);
  onSessionEndRef.current = onSessionEnd;

  const [studioXp, setStudioXp] = useState(() => loadProgression().xp);
  const [packId, setPackId] = useState<'default' | 'master'>('default');
  const packRef = useRef<'default' | 'master'>('default');
  packRef.current = packId;
  const masterUnlocked = studioXp >= 500;

  const [hud, setHud] = useState({ score: 0, shield: 100, sector: 1, turretsDown: 0 });
  const vInRef = useRef({ x: 0, y: 0, fire: false, roll: false });

  useEffect(() => {
    return subscribeProgression((p) => setStudioXp(p.xp));
  }, []);

  useEffect(() => {
    const mountEl = mountRef.current;
    if (!mountEl) return;

    const isMaster = packRef.current === 'master' && loadProgression().xp >= 500;

    const studio = createStudioScene(mountEl, {
      backgroundColor: isMaster ? 0x16070a : 0x040710,
      fogColor: isMaster ? 0x3b1214 : 0x081022,
      fogExp2: isMaster ? 0.0098 : 0.0095,
      exposure: isMaster ? 1.22 : 1.18,
      envTheme: 'space',
      bloom: { strength: isMaster ? 0.56 : 0.46, radius: 0.5, threshold: isMaster ? 0.72 : 0.8 },
    });
    const { scene, maxAnisotropy } = studio;

    const skyDome = createSkyGradientDome(
      isMaster ? '#120408' : '#02040a',
      isMaster ? '#450a0a' : '#0a142d',
      isMaster ? '#9a3412' : '#16254a',
      {
        starDensity: 1.0,
        cloudDensity: 0,
        nebulaColor: isMaster ? 0xea580c : 0x1d4ed8,
        sunDir: [0, 0.18, -0.95],
        sunColor: isMaster ? 0xfbbf24 : 0x7dd3fc,
      }
    );
    scene.add(skyDome);
    addThreePointLighting(scene, {
      keyColor: isMaster ? 0xfed7aa : 0xdbeafe,
      keyIntensity: isMaster ? 2.5 : 2.35,
      keyPos: [10, 26, 18],
      hemiSky: isMaster ? 0xfb923c : 0x38bdf8,
      hemiGround: isMaster ? 0x450a0a : 0x1e1b4b,
      hemiIntensity: 0.82,
      rimColor: isMaster ? 0xf43f5e : 0x38bdf8,
      rimIntensity: isMaster ? 0.92 : 0.68,
      castShadow: false,
    });

    const trenchHalfW = 7.2;
    const trenchH = 9.0;
    const segLen = 9.0;
    const segCount = 16;

    const hullTex = createHullPlateTexture(maxAnisotropy);
    const trenchMat = new THREE.MeshStandardMaterial({
      map: hullTex,
      roughness: 0.76,
      metalness: 0.34,
    });
    const ribMat = new THREE.MeshStandardMaterial({
      color: 0x263248,
      roughness: 0.62,
      metalness: 0.48,
    });
    const conduitMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.92,
      roughness: 0.24,
    });
    const warningMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0.68,
      roughness: 0.34,
    });

    // Shared curved wall buttress rib geometry (ExtrudeGeometry)
    const ribShape = new THREE.Shape();
    ribShape.moveTo(0, 0);
    ribShape.lineTo(1.2, 0);
    ribShape.lineTo(0.82, 2.2);
    ribShape.lineTo(0.55, 7.6);
    ribShape.lineTo(0.85, trenchH);
    ribShape.lineTo(0, trenchH);
    ribShape.closePath();
    const ribGeo = new THREE.ExtrudeGeometry(ribShape, {
      depth: 0.55,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.06,
      bevelSegments: 2,
    });
    ribGeo.translate(0, 0, -0.275);
    const conduitGeo = new THREE.CylinderGeometry(0.055, 0.055, segLen, 10);
    conduitGeo.rotateX(Math.PI * 0.5);

    const segments: { group: THREE.Group; z: number }[] = [];
    for (let i = 0; i < segCount; i++) {
      const g = new THREE.Group();
      const floor = new THREE.Mesh(createBeveledBox(trenchHalfW * 2, 0.45, segLen, 0.08, 1), trenchMat);
      floor.position.y = -0.22;
      const lWall = new THREE.Mesh(createBeveledBox(1.4, trenchH, segLen, 0.12, 1), trenchMat);
      lWall.position.set(-trenchHalfW - 0.65, trenchH * 0.5 - 0.2, 0);
      const rWall = new THREE.Mesh(createBeveledBox(1.4, trenchH, segLen, 0.12, 1), trenchMat);
      rWall.position.set(trenchHalfW + 0.65, trenchH * 0.5 - 0.2, 0);

      // Exterior dreadnought upper surface hull deck & architectural superstructures
      const lDeck = new THREE.Mesh(createBeveledBox(12, 0.8, segLen, 0.1, 1), ribMat);
      lDeck.position.set(-trenchHalfW - 6.8, trenchH - 0.4, 0);
      const rDeck = new THREE.Mesh(createBeveledBox(12, 0.8, segLen, 0.1, 1), ribMat);
      rDeck.position.set(trenchHalfW + 6.8, trenchH - 0.4, 0);

      const deckTowerH = 1.6 + ((i * 7) % 4) * 1.1;
      const deckBlockL = new THREE.Mesh(createBeveledBox(3.4, deckTowerH, 4.8, 0.16, 1), trenchMat);
      deckBlockL.position.set(-trenchHalfW - 3.6 - (i % 2) * 2.2, trenchH + deckTowerH * 0.5, 0);
      const deckBlockR = new THREE.Mesh(createBeveledBox(3.4, deckTowerH * 0.9, 4.8, 0.16, 1), trenchMat);
      deckBlockR.position.set(trenchHalfW + 3.6 + ((i + 1) % 2) * 2.2, trenchH + deckTowerH * 0.45, 0);

      const ribL = new THREE.Mesh(ribGeo, ribMat);
      ribL.position.set(-trenchHalfW, 0, 0);
      const ribR = new THREE.Mesh(ribGeo, ribMat);
      ribR.rotation.y = Math.PI;
      ribR.position.set(trenchHalfW, 0, 0);

      const pipeL = new THREE.Mesh(conduitGeo, conduitMat);
      pipeL.position.set(-trenchHalfW + 0.15, 2.2, 0);
      const pipeR = new THREE.Mesh(conduitGeo, conduitMat);
      pipeR.position.set(trenchHalfW - 0.15, 2.2, 0);
      const stripL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, segLen * 0.68), warningMat);
      stripL.position.set(-trenchHalfW + 0.05, 6.2, 0);
      const stripR = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, segLen * 0.68), warningMat);
      stripR.position.set(trenchHalfW - 0.05, 6.2, 0);

      g.add(floor, lWall, rWall, lDeck, rDeck, deckBlockL, deckBlockR, ribL, ribR, pipeL, pipeR, stripL, stripR);
      g.position.z = -i * segLen;
      scene.add(g);
      segments.push({ group: g, z: -i * segLen });
    }

    // Layered reactor exhaust horizon beacon with twin orbital rings
    const reactorSun = new THREE.Mesh(
      new THREE.SphereGeometry(4.0, 24, 18),
      new THREE.MeshBasicMaterial({ color: 0x7dd3fc })
    );
    reactorSun.position.set(0, 4.2, -135);
    const reactorHalo = new THREE.Mesh(
      new THREE.TorusGeometry(6.1, 0.24, 12, 42),
      new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.7 })
    );
    reactorHalo.position.set(0, 4.2, -135);
    const reactorHalo2 = new THREE.Mesh(
      new THREE.TorusGeometry(8.1, 0.12, 10, 48),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.45 })
    );
    reactorHalo2.position.set(0, 4.2, -135);
    scene.add(reactorSun, reactorHalo, reactorHalo2);

    const fighterPbr = createMetalPBRTextures('#cbd5e1', maxAnisotropy, 1, 1);
    const { group: fighter, plumes: fighterPlumes } = buildStarfighter(fighterPbr);
    scene.add(fighter);

    const particles = createParticlePool(scene, 120);

    // Obstacles & Turrets pool (sculpted matte armored assemblies)
    const pylonMat = new THREE.MeshStandardMaterial({
      map: hullTex,
      color: 0x475569,
      roughness: 0.72,
      metalness: 0.42,
    });
    const gunmetalMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.44,
      metalness: 0.78,
    });
    const turretMat = new THREE.MeshStandardMaterial({
      color: 0xf43f5e,
      emissive: 0xe11d48,
      emissiveIntensity: 0.95,
      roughness: 0.24,
    });
    const coreMat = new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.25,
      roughness: 0.14,
      clearcoat: 0.9,
    });

    const obstacles: TrenchObstacle[] = [];
    const populateObstacle = (ob: TrenchObstacle, segIdx: number) => {
      ob.segIdx = segIdx;
      ob.hit = false;
      ob.group.clear();

      const roll = Math.random();
      if (roll < 0.2) {
        ob.kind = 'core';
        ob.x = (Math.random() - 0.5) * (trenchHalfW * 1.4);
        ob.y = 1.6 + Math.random() * 3.8;
        ob.hp = 1;
        const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.66, 0), coreMat);
        m.position.set(ob.x, ob.y, 0);
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(0.95, 0.05, 8, 24),
          new THREE.MeshBasicMaterial({ color: 0x7dd3fc })
        );
        ring.position.set(ob.x, ob.y, 0);
        ob.group.add(m, ring);
      } else if (roll < 0.48) {
        ob.kind = 'turret';
        ob.x = (Math.random() - 0.5) * (trenchHalfW * 1.4);
        ob.y = 1.4;
        ob.hp = 2;
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.96, 1.3, 1.25, 10), gunmetalMat);
        base.position.set(ob.x, 0.62, 0);
        const collar = new THREE.Mesh(new THREE.TorusGeometry(0.98, 0.07, 8, 20), pylonMat);
        collar.rotation.x = Math.PI * 0.5;
        collar.position.set(ob.x, 1.26, 0);
        const dome = new THREE.Mesh(new THREE.SphereGeometry(0.76, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), gunmetalMat);
        dome.position.set(ob.x, 1.28, 0);
        const lensRing = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.05, 8, 18), turretMat);
        lensRing.position.set(ob.x, 1.56, 0.68);
        const lensCore = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), turretMat);
        lensCore.position.set(ob.x, 1.56, 0.65);
        const barrelGeo = new THREE.CylinderGeometry(0.07, 0.095, 1.55, 10);
        barrelGeo.rotateX(Math.PI * 0.5);
        for (const sx of [-0.34, 0.34]) {
          const bMesh = new THREE.Mesh(barrelGeo, pylonMat);
          bMesh.position.set(ob.x + sx, 1.54, 0.85);
          ob.group.add(bMesh);
        }
        ob.group.add(base, collar, dome, lensRing, lensCore);
      } else if (roll < 0.74) {
        ob.kind = 'pylon';
        ob.x = (Math.random() - 0.5) * (trenchHalfW * 1.35);
        ob.y = 3.2;
        ob.hp = 99;
        const col = new THREE.Mesh(createBeveledBox(2.05, 6.4, 1.55, 0.26, 2), pylonMat);
        col.position.set(ob.x, 3.2, 0);
        const warnRing = new THREE.Mesh(createBeveledBox(2.15, 0.36, 1.65, 0.08, 1), turretMat);
        warnRing.position.set(ob.x, 3.2, 0);
        ob.group.add(col, warnRing);
      } else {
        ob.kind = 'crossbar';
        ob.x = 0;
        ob.y = Math.random() < 0.5 ? 1.3 : 4.9;
        ob.hp = 99;
        const bar = new THREE.Mesh(
          new THREE.CylinderGeometry(0.68, 0.68, trenchHalfW * 2, 16),
          pylonMat
        );
        bar.rotation.z = Math.PI * 0.5;
        bar.position.set(0, ob.y, 0);
        const pulseCore = new THREE.Mesh(
          new THREE.CylinderGeometry(0.22, 0.22, trenchHalfW * 2, 12),
          turretMat
        );
        pulseCore.rotation.z = Math.PI * 0.5;
        pulseCore.position.set(0, ob.y, 0.45);
        ob.group.add(bar, pulseCore);
      }
      ob.group.visible = true;
    };

    for (let i = 0; i < 12; i++) {
      const ob: TrenchObstacle = {
        segIdx: i + 4,
        kind: 'pylon',
        x: 0,
        y: 3,
        hp: 2,
        group: new THREE.Group(),
        hit: false,
      };
      scene.add(ob.group);
      obstacles.push(ob);
    }

    const bolts: LaserBolt[] = [];
    const boltGeo = new THREE.CapsuleGeometry(0.11, 1.45, 4, 8);
    boltGeo.rotateX(Math.PI * 0.5);
    const boltMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    for (let i = 0; i < 24; i++) {
      const m = new THREE.Mesh(boltGeo, boltMat);
      m.visible = false;
      scene.add(m);
      bolts.push({ mesh: m, x: 0, y: 0, z: 0, vz: -120, life: 0, active: false });
    }

    const camera = new THREE.PerspectiveCamera(68, 1, 0.2, 480);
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

    let px = 0;
    let py = 2.6;
    let rollTimer = 0;
    let invuln = 0;
    let shield = 100;
    let score = 0;
    let travel = 0;
    let turretsDown = 0;
    let fireCd = 0;
    let hudTimer = 0;
    let ended = false;

    const resetRun = () => {
      px = 0;
      py = 2.6;
      rollTimer = 0;
      invuln = 0;
      shield = 100;
      score = 0;
      travel = 0;
      turretsDown = 0;
      fireCd = 0;
      ended = false;
      particles.reset();
      segments.forEach((s, idx) => {
        s.z = -idx * segLen;
        s.group.position.z = s.z;
      });
      obstacles.forEach((ob, idx) => populateObstacle(ob, (idx + 4) % segCount));
      for (const b of bolts) {
        b.active = false;
        b.mesh.visible = false;
      }
      fighter.position.set(px, py, -5);
      camera.position.set(px * 0.55, py * 0.65 + 2.2, 1.4);
      camera.lookAt(px * 0.45, py * 0.8, -28);
      setHud({ score: 0, shield: 100, sector: 1, turretsDown: 0 });
    };
    resetRun();

    const finishRun = () => {
      if (ended) return;
      ended = true;
      const sector = 1 + Math.floor(travel / 320);
      const finalScore = Math.round(score * (isMaster ? 1.25 : 1));
      onSessionEndRef.current({
        score: finalScore,
        won: sector >= 4 || turretsDown >= 12,
        summaryLabel: `${isMaster ? 'Solar Flare · ' : ''}Trench Sector ${sector} · ${turretsDown} turrets destroyed`,
        metrics: [
          { label: 'Score', value: finalScore.toLocaleString() },
          { label: 'Sector', value: `${sector}` },
          { label: 'Turrets', value: `${turretsDown}` },
        ],
      });
    };

    const camScratch = new THREE.Vector3();

    let tempoScale = getActiveModifierTempoScale();
    const unsubTempo = subscribeProgression((next) => {
      tempoScale = getActiveModifierTempoScale(next);
    });

    const stopLoop = studio.startLoop((rawDt, elapsed) => {
      updateShaderTime(skyDome.material, elapsed);
      reactorHalo.rotation.z = elapsed * 0.65;
      reactorHalo2.rotation.z = -elapsed * 0.45;

      for (const p of fighterPlumes) {
        const s = 0.92 + Math.sin(elapsed * 42) * 0.14;
        p.scale.set(1, 1, s);
      }

      if (phaseRef.current === 'title') {
        fighter.position.set(Math.sin(elapsed) * 2.5, 2.8 + Math.cos(elapsed * 1.4) * 0.5, -5);
        fighter.rotation.set(0, 0, Math.sin(elapsed) * -0.25);
        camera.position.set(0, 4.2, 2.5);
        camera.lookAt(0, 2.6, -24);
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
      let mx = vi.x + (gp.connected ? gp.lx : 0);
      let my = vi.y - (gp.connected ? gp.ly : 0);
      if (keys['KeyA'] || keys['ArrowLeft']) mx -= 1;
      if (keys['KeyD'] || keys['ArrowRight']) mx += 1;
      if (keys['KeyW'] || keys['ArrowUp']) my += 1;
      if (keys['KeyS'] || keys['ArrowDown']) my -= 1;
      mx = THREE.MathUtils.clamp(mx, -1, 1);
      my = THREE.MathUtils.clamp(my, -1, 1);

      px = THREE.MathUtils.clamp(px + mx * 11.5 * dt, -trenchHalfW + 1.85, trenchHalfW - 1.85);
      py = THREE.MathUtils.clamp(py + my * 8.5 * dt, 1.0, trenchH - 2.2);

      if ((keys['ShiftLeft'] || keys['KeyE'] || vi.roll || (gp.connected && (gp.b || gp.r))) && rollTimer <= 0) {
        rollTimer = 0.5;
        soundEngine.play('click');
      }
      if (rollTimer > 0) rollTimer = Math.max(0, rollTimer - dt);
      invuln = Math.max(0, invuln - dt);

      const sector = 1 + Math.floor(travel / 320);
      const fwdSpd = Math.min(58, 30 + (sector - 1) * 4.8);
      const dz = fwdSpd * dt;
      travel += dz;
      score += dz * (2 + sector * 0.3);

      fighter.position.set(px, py, -5.0);
      const rollAngle = rollTimer > 0 ? (1 - rollTimer / 0.5) * Math.PI * 2 : -mx * 0.36;
      fighter.rotation.set(my * 0.14, -mx * 0.1, rollAngle);

      // Fire twin wing lasers
      fireCd = Math.max(0, fireCd - dt);
      if ((keys['Space'] || vi.fire || (gp.connected && (gp.zr || gp.a))) && fireCd <= 0) {
        fireCd = 0.14;
        for (const side of [-1.4, 1.4]) {
          for (const b of bolts) {
            if (!b.active) {
              b.active = true;
              b.x = px + side;
              b.y = py;
              b.z = -6.0;
              b.vz = -115;
              b.life = 1.1;
              b.mesh.position.set(b.x, b.y, b.z);
              b.mesh.visible = true;
              break;
            }
          }
        }
        soundEngine.play('shoot');
        triggerGamepadRumble('light');
      }

      // Advance segments
      for (let i = 0; i < segments.length; i++) {
        const seg = segments[i];
        seg.z += dz;
        if (seg.z > segLen * 1.5) {
          seg.z -= segCount * segLen;
          for (const ob of obstacles) {
            if (ob.segIdx === i) populateObstacle(ob, i);
          }
        }
        seg.group.position.z = seg.z;
      }

      // Bolts update
      for (const b of bolts) {
        if (!b.active) continue;
        b.life -= dt;
        b.z += b.vz * dt;
        b.mesh.position.set(b.x, b.y, b.z);
        if (b.life <= 0) {
          b.active = false;
          b.mesh.visible = false;
          continue;
        }
        for (const ob of obstacles) {
          if (ob.hit || ob.kind !== 'turret') continue;
          const oz = segments[ob.segIdx].z;
          if (Math.abs(b.z - oz) < 1.6 && Math.abs(b.x - ob.x) < 1.4 && Math.abs(b.y - ob.y) < 1.6) {
            b.active = false;
            b.mesh.visible = false;
            ob.hp--;
            if (ob.hp <= 0) {
              ob.hit = true;
              ob.group.visible = false;
              turretsDown++;
              score += 240;
              soundEngine.play('collect');
              triggerGamepadRumble('hit');
              for (let k = 0; k < 10; k++) {
                particles.spawn(ob.x, ob.y, oz, (Math.random() - 0.5) * 12, 4 + Math.random() * 6, (Math.random() - 0.5) * 12, 0xf97316, 1.0, 0.45);
              }
            }
            break;
          }
        }
      }

      // Ship vs obstacles collision
      for (const ob of obstacles) {
        const oz = segments[ob.segIdx].z;
        ob.group.position.z = oz;
        if (ob.hit || Math.abs(oz - -5.0) > 1.35) continue;

        if (ob.kind === 'core') {
          if (Math.hypot(px - ob.x, py - ob.y) < 1.9) {
            ob.hit = true;
            ob.group.visible = false;
            shield = Math.min(100, shield + 20);
            score += 200;
            soundEngine.play('collect');
            triggerGamepadRumble('light');
          }
        } else if (invuln <= 0 && rollTimer <= 0) {
          const hitX = ob.kind === 'crossbar' ? true : Math.abs(px - ob.x) < 1.85;
          const hitY =
            ob.kind === 'crossbar'
              ? Math.abs(py - ob.y) < 1.25
              : ob.kind === 'turret'
              ? py < 2.3
              : Math.abs(py - ob.y) < 3.4;
          if (hitX && hitY) {
            ob.hit = true;
            shield = Math.max(0, shield - 26);
            invuln = 0.85;
            soundEngine.play('hit');
            triggerGamepadRumble('damage');
            particles.spawn(px, py, -5, (Math.random() - 0.5) * 10, 4, 4, 0xf43f5e, 1.2, 0.45);
            if (shield <= 0) finishRun();
          }
        }
      }

      particles.update(dt, -6);

      camera.position.lerp(camScratch.set(px * 0.55, py * 0.65 + 2.2, 1.4), Math.min(1, dt * 8));
      camera.lookAt(px * 0.45, py * 0.8, -28);
      skyDome.position.copy(camera.position);

      hudTimer += dt;
      if (hudTimer >= 0.08) {
        hudTimer = 0;
        setHud({ score: Math.round(score), shield: Math.round(shield), sector, turretsDown });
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
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Score</div>
                <div className="font-mono text-base font-bold text-white tabular-nums">
                  {hud.score.toLocaleString()}
                </div>
              </div>
              <div className="bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Shields</div>
                <div
                  className={`font-mono text-base font-bold tabular-nums ${
                    hud.shield > 45 ? 'text-emerald-400' : hud.shield > 20 ? 'text-amber-400' : 'text-red-400'
                  }`}
                >
                  {hud.shield}%
                </div>
              </div>
              <div className="bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Sector · Turrets</div>
                <div className="font-mono text-base font-bold text-sky-400 tabular-nums">
                  S{hud.sector} · {hud.turretsDown}
                </div>
              </div>
            </div>
            <StagePackBar
              defaultLabel="Deep Orbit"
              masterLabel="Solar Flare"
              activePack={packId}
              unlocked={masterUnlocked}
              unlockPts={500}
              masterAccentClass="bg-orange-400 text-[#1c0902]"
              onSelect={setPackId}
            />
          </div>

          {touchControls && (
            <div className="fixed bottom-4 left-4 right-4 z-10 flex items-end justify-between pointer-events-none">
              <div className="grid grid-cols-3 gap-1.5 pointer-events-auto">
                <div />
                <button
                  type="button"
                  onPointerDown={() => (vInRef.current.y = 1)}
                  onPointerUp={() => (vInRef.current.y = 0)}
                  className="w-12 h-11 rounded-lg bg-[#131924]/90 border border-white/20 text-xs font-bold text-white"
                >
                  Up
                </button>
                <div />
                <button
                  type="button"
                  onPointerDown={() => (vInRef.current.x = -1)}
                  onPointerUp={() => (vInRef.current.x = 0)}
                  className="w-12 h-11 rounded-lg bg-[#131924]/90 border border-white/20 text-xs font-bold text-white"
                >
                  Left
                </button>
                <button
                  type="button"
                  onPointerDown={() => (vInRef.current.y = -1)}
                  onPointerUp={() => (vInRef.current.y = 0)}
                  className="w-12 h-11 rounded-lg bg-[#131924]/90 border border-white/20 text-xs font-bold text-white"
                >
                  Down
                </button>
                <button
                  type="button"
                  onPointerDown={() => (vInRef.current.x = 1)}
                  onPointerUp={() => (vInRef.current.x = 0)}
                  className="w-12 h-11 rounded-lg bg-[#131924]/90 border border-white/20 text-xs font-bold text-white"
                >
                  Right
                </button>
              </div>
              <div className="flex gap-2 pointer-events-auto">
                <button
                  type="button"
                  onPointerDown={() => (vInRef.current.roll = true)}
                  onPointerUp={() => (vInRef.current.roll = false)}
                  className="px-4 h-12 rounded-lg bg-sky-500 text-[#0A0D13] text-xs font-bold"
                >
                  Roll
                </button>
                <button
                  type="button"
                  onPointerDown={() => (vInRef.current.fire = true)}
                  onPointerUp={() => (vInRef.current.fire = false)}
                  className="px-5 h-12 rounded-lg bg-amber-500 text-[#0A0D13] text-xs font-bold"
                >
                  Lasers
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
