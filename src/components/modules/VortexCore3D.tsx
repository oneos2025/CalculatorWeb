import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { soundEngine } from '../../utils/audio';
import { getGamepadInput, triggerGamepadRumble } from '../../utils/gamepad';
import {
  getActiveModifierTempoScale,
  loadProgression,
  subscribeProgression,
} from '../../utils/progression';
import {
  addThreePointLighting,
  createParticlePool,
  createSkyGradientDome,
} from '../../utils/threeMaterials';
import {
  createAirfoilWingGeometry,
  createBeveledBox,
  createThrusterPlume,
  updateShaderTime,
} from '../../utils/threePrimitives';
import { createStudioScene } from '../../utils/threeSetup';
import { RunOutcome, ShellPhase } from '../ModuleShell';
import { StagePackBar } from '../StagePackBar';

interface VortexCore3DProps {
  phase: ShellPhase;
  runId: number;
  touchControls: boolean;
  onSessionEnd: (outcome: RunOutcome) => void;
}

interface TunnelObstacle {
  ringIndex: number;
  angle: number;
  arcSpan: number;
  spinSpeed: number;
  isShieldOrb: boolean;
  isBoostPad: boolean;
  group: THREE.Group;
  hit: boolean;
}

function angleDiff(a: number, b: number): number {
  let d = (a - b + Math.PI) % (Math.PI * 2);
  if (d < 0) d += Math.PI * 2;
  return Math.abs(d - Math.PI);
}

function createConduitWallTexture(anisotropy: number): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Matte anodized obsidian carbon shell base
  ctx.fillStyle = '#090e1a';
  ctx.fillRect(0, 0, w, h);

  // Brushed longitudinal panel bands (12 panels around circumference)
  const cols = 12;
  const cw = w / cols;
  for (let i = 0; i < cols; i++) {
    const shade = i % 2 === 0 ? '#0d1424' : '#0a101d';
    ctx.fillStyle = shade;
    ctx.fillRect(i * cw + 2, 0, cw - 4, h);
    // Subtle bevel seam
    ctx.fillStyle = 'rgba(148, 163, 184, 0.1)';
    ctx.fillRect(i * cw, 0, 2, h);
    // Recessed micro-vent slots
    ctx.fillStyle = '#04070e';
    for (let y = 40; y < h - 40; y += 96) {
      ctx.fillRect(i * cw + cw * 0.25, y, cw * 0.5, 18);
    }
    // Crisp sparse cyan alignment marker
    ctx.fillStyle = 'rgba(56, 189, 248, 0.26)';
    ctx.fillRect(i * cw + cw * 0.44, 18, cw * 0.12, 44);
    ctx.fillRect(i * cw + cw * 0.44, h - 62, cw * 0.12, 44);
  }

  // Subtle circumferential bulkhead rib seams
  ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
  ctx.fillRect(0, 0, w, 10);
  ctx.fillRect(0, h * 0.5 - 4, w, 8);
  ctx.fillRect(0, h - 10, w, 10);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function createHazardChevronTexture(anisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#1f0b12';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#e11d48';
  for (let x = -h; x < w + h; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 30, 0);
    ctx.lineTo(x + 30 + h * 0.65, h);
    ctx.lineTo(x + h * 0.65, h);
    ctx.closePath();
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(251, 113, 133, 0.65)';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, w - 6, h - 6);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

export function VortexCore3D({ phase, runId, touchControls, onSessionEnd }: VortexCore3DProps) {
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

  const [hud, setHud] = useState({ score: 0, speed: 34, shields: 2, sector: 1 });
  const steerDirRef = useRef(0);

  useEffect(() => {
    return subscribeProgression((p) => setStudioXp(p.xp));
  }, []);

  useEffect(() => {
    const mountEl = mountRef.current;
    if (!mountEl) return;

    const isMaster = packRef.current === 'master' && loadProgression().xp >= 450;

    const studio = createStudioScene(mountEl, {
      backgroundColor: isMaster ? 0x0b0518 : 0x050814,
      fogColor: isMaster ? 0x160a2e : 0x060b18,
      fogExp2: isMaster ? 0.013 : 0.014,
      exposure: isMaster ? 1.22 : 1.16,
      envTheme: isMaster ? 'neon' : 'studio',
      bloom: {
        strength: isMaster ? 0.56 : 0.42,
        radius: 0.48,
        threshold: isMaster ? 0.76 : 0.82,
      },
    });
    const { scene, maxAnisotropy } = studio;

    const skyDome = createSkyGradientDome(
      isMaster ? '#070314' : '#040711',
      isMaster ? '#1f0b3d' : '#091226',
      isMaster ? '#4c1d95' : '#101e3a',
      {
        starDensity: isMaster ? 0.85 : 0.6,
        nebulaColor: isMaster ? 0x581c87 : 0x0f172a,
      }
    );
    scene.add(skyDome);

    addThreePointLighting(scene, {
      keyColor: isMaster ? 0xf5d0fe : 0xe0f2fe,
      keyIntensity: isMaster ? 2.15 : 1.9,
      keyPos: [6, 12, 18],
      hemiSky: isMaster ? 0xc084fc : 0x7dd3fc,
      hemiGround: isMaster ? 0x1e1038 : 0x0f172a,
      hemiIntensity: isMaster ? 0.68 : 0.62,
      rimColor: isMaster ? 0x22d3ee : 0xf59e0b,
      rimIntensity: isMaster ? 1.05 : 0.72,
      castShadow: false,
    });

    const tunnelRadius = 5.4;
    const segLen = 6.0;
    const ringCount = 18;
    const wallTex = createConduitWallTexture(maxAnisotropy);
    const hazardTex = createHazardChevronTexture(maxAnisotropy);

    // Matte anodized obsidian hexagonal-ribbed reactor bore + gunmetal turbine rings
    const cylGeo = new THREE.CylinderGeometry(tunnelRadius, tunnelRadius, segLen, 24, 1, true);
    cylGeo.rotateX(Math.PI / 2);
    const cylMat = new THREE.MeshStandardMaterial({
      map: wallTex,
      color: isMaster ? 0x8b5cf6 : 0xffffff,
      roughness: isMaster ? 0.62 : 0.76,
      metalness: isMaster ? 0.42 : 0.3,
      side: THREE.BackSide,
    });
    const archGeo = new THREE.TorusGeometry(tunnelRadius - 0.14, 0.22, 8, 24);
    const archMat = new THREE.MeshStandardMaterial({
      color: isMaster ? 0x2e1065 : 0x1e293b,
      roughness: 0.34,
      metalness: 0.84,
    });
    const archGlowCyanGeo = new THREE.TorusGeometry(tunnelRadius - 0.3, 0.045, 8, 32);
    const archGlowCyanMat = new THREE.MeshStandardMaterial({
      color: isMaster ? 0x22d3ee : 0x38bdf8,
      emissive: isMaster ? 0x06b6d4 : 0x0ea5e9,
      emissiveIntensity: isMaster ? 1.45 : 1.15,
      roughness: 0.2,
    });
    const archGlowAmberMat = new THREE.MeshStandardMaterial({
      color: isMaster ? 0xf472b6 : 0xfbbf24,
      emissive: isMaster ? 0xdb2777 : 0xd97706,
      emissiveIntensity: isMaster ? 1.5 : 1.15,
      roughness: 0.2,
    });
    const railGeo = new THREE.CylinderGeometry(0.055, 0.055, segLen, 6);
    railGeo.rotateX(Math.PI * 0.5);
    const railMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.34,
      metalness: 0.85,
    });

    const rings: { group: THREE.Group; z: number }[] = [];
    for (let i = 0; i < ringCount; i++) {
      const g = new THREE.Group();
      const shell = new THREE.Mesh(cylGeo, cylMat);
      const arch = new THREE.Mesh(archGeo, archMat);
      arch.position.z = segLen * 0.5;
      const innerStrip = new THREE.Mesh(
        archGlowCyanGeo,
        i % 3 === 0 ? archGlowAmberMat : archGlowCyanMat
      );
      innerStrip.position.z = segLen * 0.5;
      g.add(shell, arch, innerStrip);
      for (let k = 0; k < 6; k++) {
        const ra = (k / 6) * Math.PI * 2 + Math.PI * 0.166;
        const rail = new THREE.Mesh(railGeo, railMat);
        rail.position.set(Math.cos(ra) * (tunnelRadius - 0.12), Math.sin(ra) * (tunnelRadius - 0.12), 0);
        g.add(rail);
      }
      g.position.z = -i * segLen;
      scene.add(g);
      rings.push({ group: g, z: -i * segLen });
    }

    // Distant rotating dual-ring portal beacon
    const coreBeacon = new THREE.Group();
    const outerPortal = new THREE.Mesh(
      new THREE.TorusGeometry(3.2, 0.2, 12, 36),
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0ea5e9,
        emissiveIntensity: 1.5,
        roughness: 0.2,
      })
    );
    const innerPortal = new THREE.Mesh(
      new THREE.TorusGeometry(1.9, 0.14, 10, 32),
      new THREE.MeshStandardMaterial({
        color: 0xfbbf24,
        emissive: 0xd97706,
        emissiveIntensity: 1.4,
        roughness: 0.2,
      })
    );
    innerPortal.rotation.x = Math.PI * 0.35;
    coreBeacon.add(outerPortal, innerPortal);
    coreBeacon.position.set(0, 0, -96);
    scene.add(coreBeacon);

    // Sculpted pearl-slate & obsidian Hover Interceptor (zero noisy foil panel map)
    const pod = new THREE.Group();
    const hullMat = new THREE.MeshPhysicalMaterial({
      color: 0xdbeafe,
      roughness: 0.24,
      metalness: 0.65,
      clearcoat: 0.85,
      clearcoatRoughness: 0.18,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 1.25,
      roughness: 0.18,
    });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.38, metalness: 0.88 });

    const podPts = [
      new THREE.Vector2(0.01, 1.05),
      new THREE.Vector2(0.18, 0.68),
      new THREE.Vector2(0.36, 0.15),
      new THREE.Vector2(0.42, -0.35),
      new THREE.Vector2(0.34, -0.82),
      new THREE.Vector2(0.24, -0.96),
      new THREE.Vector2(0.01, -0.96),
    ];
    const centerGeo = new THREE.LatheGeometry(podPts, 20);
    centerGeo.rotateX(-Math.PI * 0.5);
    const centerBody = new THREE.Mesh(centerGeo, hullMat);
    pod.add(centerBody);

    const cockpit = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 12), accentMat);
    cockpit.scale.set(0.92, 0.62, 1.55);
    cockpit.position.set(0, 0.24, 0.08);
    pod.add(cockpit);

    const sweptWingGeo = createAirfoilWingGeometry(1.9, 0.88, 0.44, 0.11, -0.32);
    sweptWingGeo.rotateY(-Math.PI * 0.5);
    const wings = new THREE.Mesh(sweptWingGeo, hullMat);
    wings.position.set(0, -0.02, 0.36);
    pod.add(wings);

    const finProfile = new THREE.Shape();
    finProfile.moveTo(0, 0);
    finProfile.lineTo(-0.48, 0);
    finProfile.lineTo(-0.65, 0.42);
    finProfile.lineTo(-0.28, 0.42);
    finProfile.closePath();
    const finGeo = new THREE.ExtrudeGeometry(finProfile, {
      depth: 0.05,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: 0.015,
      bevelThickness: 0.015,
    });
    finGeo.rotateY(-Math.PI * 0.5);
    finGeo.center();

    const nozzlePts = [
      new THREE.Vector2(0.14, -0.2),
      new THREE.Vector2(0.18, 0.05),
      new THREE.Vector2(0.13, 0.22),
      new THREE.Vector2(0.16, 0.3),
    ];
    const nozzleGeo = new THREE.LatheGeometry(nozzlePts, 14);
    nozzleGeo.rotateX(Math.PI * 0.5);

    const plumes: THREE.Group[] = [];
    for (const side of [-1, 1]) {
      const fin = new THREE.Mesh(finGeo, accentMat);
      fin.position.set(side * 0.88, 0.18, 0.52);
      fin.rotation.z = side * -0.25;
      const thruster = new THREE.Mesh(nozzleGeo, darkMat);
      thruster.position.set(side * 0.36, 0, 0.88);
      const glowRing = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.025, 8, 16), accentMat);
      glowRing.position.set(side * 0.36, 0, 1.15);
      const plume = createThrusterPlume(0x22d3ee, 0xffffff, 0.13, 0.95);
      plume.rotation.y = Math.PI;
      plume.position.set(side * 0.36, 0, 1.16);
      plumes.push(plume);
      pod.add(fin, thruster, glowRing, plume);
    }
    scene.add(pod);

    const particles = createParticlePool(scene, 120);

    const barMat = new THREE.MeshStandardMaterial({
      color: 0x1f2937,
      roughness: 0.38,
      metalness: 0.84,
    });
    const hazardMat = new THREE.MeshStandardMaterial({
      map: hazardTex,
      emissiveMap: hazardTex,
      emissive: 0xf43f5e,
      emissiveIntensity: 0.78,
      roughness: 0.28,
      metalness: 0.35,
    });
    const orbMat = new THREE.MeshPhysicalMaterial({
      color: 0x34d399,
      emissive: 0x10b981,
      emissiveIntensity: 1.35,
      roughness: 0.14,
      metalness: 0.25,
      clearcoat: 1.0,
    });
    const boostMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 1.25,
      roughness: 0.2,
      metalness: 0.45,
    });

    const barrierCoreGeo = createBeveledBox(2.92, 1.56, 0.76, 0.08, 2);
    const hazardStripGeo = createBeveledBox(2.68, 0.5, 0.82, 0.03, 1);
    const barrierCapGeo = createBeveledBox(2.96, 0.18, 0.82, 0.04, 1);
    const barrierLedGeo = createBeveledBox(2.58, 0.06, 0.85, 0.02, 1);
    const padCoreGeo = createBeveledBox(1.55, 0.14, 2.3, 0.04, 2);
    const crystalGeo = new THREE.OctahedronGeometry(0.42, 0);
    const crystalRingGeo = new THREE.TorusGeometry(0.62, 0.045, 8, 24);

    const obstacles: TunnelObstacle[] = [];
    const populateSlot = (ob: TunnelObstacle, ringIndex: number, sectorNum: number) => {
      ob.ringIndex = ringIndex;
      ob.hit = false;
      ob.angle = Math.random() * Math.PI * 2;
      const roll = Math.random();
      ob.isShieldOrb = roll < 0.11;
      ob.isBoostPad = !ob.isShieldOrb && roll < 0.26;
      ob.spinSpeed = ob.isShieldOrb || ob.isBoostPad ? 0 : (Math.random() - 0.5) * (0.9 + sectorNum * 0.18);
      ob.arcSpan = ob.isShieldOrb ? 0.32 : ob.isBoostPad ? 0.36 : 0.72;

      ob.group.clear();
      if (ob.isShieldOrb) {
        const core = new THREE.Mesh(crystalGeo, orbMat);
        core.position.set(0, -tunnelRadius + 0.92, 0);
        const gimbal = new THREE.Mesh(crystalRingGeo, boostMat);
        gimbal.position.set(0, -tunnelRadius + 0.92, 0);
        gimbal.rotation.x = Math.PI * 0.35;
        ob.group.add(core, gimbal);
      } else if (ob.isBoostPad) {
        const pad = new THREE.Mesh(padCoreGeo, boostMat);
        pad.position.set(0, -tunnelRadius + 0.2, 0);
        ob.group.add(pad);
      } else {
        const block = new THREE.Mesh(barrierCoreGeo, barMat);
        block.position.set(0, -tunnelRadius + 0.78, 0);
        const strip = new THREE.Mesh(hazardStripGeo, hazardMat);
        strip.position.set(0, -tunnelRadius + 0.82, 0);
        const cap = new THREE.Mesh(barrierCapGeo, barMat);
        cap.position.set(0, -tunnelRadius + 1.62, 0);
        const led = new THREE.Mesh(barrierLedGeo, archGlowAmberMat);
        led.position.set(0, -tunnelRadius + 1.68, 0);
        ob.group.add(block, strip, cap, led);
      }
      ob.group.rotation.z = ob.angle;
      ob.group.visible = true;
    };

    for (let i = 0; i < 18; i++) {
      const ob: TunnelObstacle = {
        ringIndex: i + 5,
        angle: 0,
        arcSpan: 0.72,
        spinSpeed: 0,
        isShieldOrb: false,
        isBoostPad: false,
        group: new THREE.Group(),
        hit: false,
      };
      scene.add(ob.group);
      obstacles.push(ob);
    }

    const camera = new THREE.PerspectiveCamera(72, 1, 0.2, 480);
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

    let dragActive = false;
    let lastX = 0;
    let dragDelta = 0;
    const onPointerDown = (e: PointerEvent) => {
      if ((e.target as HTMLElement)?.closest('button')) return;
      dragActive = true;
      lastX = e.clientX;
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!dragActive) return;
      dragDelta += e.clientX - lastX;
      lastX = e.clientX;
    };
    const onPointerUp = () => {
      dragActive = false;
    };
    mountEl.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    let playerAngle = -Math.PI / 2;
    let angularVel = 0;
    let travelDist = 0;
    let speed = 28;
    let shields = 2;
    let score = 0;
    let invuln = 0;
    let hudTimer = 0;
    let ended = false;

    const resetRun = () => {
      playerAngle = -Math.PI / 2;
      angularVel = 0;
      travelDist = 0;
      speed = 28;
      shields = 2;
      score = 0;
      invuln = 0;
      ended = false;
      particles.reset();
      rings.forEach((r, idx) => {
        r.z = -idx * segLen;
        r.group.position.z = r.z;
      });
      obstacles.forEach((ob, idx) => {
        const ringIdx = (idx + 5) % ringCount;
        populateSlot(ob, ringIdx, 1);
      });
      const rPod = tunnelRadius - 0.85;
      pod.position.set(Math.cos(playerAngle) * rPod, Math.sin(playerAngle) * rPod, -4.5);
      pod.rotation.set(0, 0, playerAngle + Math.PI / 2);
      const camR = tunnelRadius - 2.3;
      camera.position.set(Math.cos(playerAngle) * camR, Math.sin(playerAngle) * camR, 1.4);
      camera.up.set(-Math.cos(playerAngle), -Math.sin(playerAngle), 0);
      camera.lookAt(pod.position.x * 0.45, pod.position.y * 0.45, -24);
      setHud({ score: 0, speed: 28, shields: 2, sector: 1 });
    };
    resetRun();

    const finishRun = () => {
      if (ended) return;
      ended = true;
      const sector = 1 + Math.floor(travelDist / 260);
      const finalScore = isMaster ? Math.round(score * 1.25) : Math.round(score);
      onSessionEndRef.current({
        score: finalScore,
        won: sector >= 4,
        summaryLabel: `${isMaster ? 'Hyper Prism · ' : ''}Cleared Sector ${sector} at ${Math.round(speed)} m/s`,
        metrics: [
          { label: 'Score', value: finalScore.toLocaleString() },
          { label: 'Sector', value: `${sector}` },
          { label: 'Top Speed', value: `${Math.round(speed)} m/s` },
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
      coreBeacon.rotation.x = elapsed * 0.7;
      coreBeacon.rotation.y = elapsed * 1.1;
      for (const p of plumes) {
        p.scale.set(1, 1, 0.85 + Math.sin(elapsed * 38) * 0.2);
      }

      if (phaseRef.current === 'title') {
        const idleAngle = -Math.PI / 2 + Math.sin(elapsed * 0.8) * 0.6;
        const r = tunnelRadius - 0.85;
        pod.position.set(Math.cos(idleAngle) * r, Math.sin(idleAngle) * r, -4.5);
        pod.rotation.set(0, 0, idleAngle + Math.PI / 2);
        camera.position.set(0, 0, 2.2);
        camera.lookAt(0, 0, -25);
        studio.render(camera);
        return;
      }

      if (phaseRef.current !== 'active') {
        studio.render(camera);
        return;
      }

      const dt = Math.min(0.065, rawDt * tempoScale);

      const gp = getGamepadInput();
      let steer = steerDirRef.current + (gp.connected ? gp.lx : 0);
      if (keys['KeyA'] || keys['ArrowLeft']) steer -= 1;
      if (keys['KeyD'] || keys['ArrowRight']) steer += 1;
      steer += dragDelta * 0.045;
      dragDelta = 0;
      steer = THREE.MathUtils.clamp(steer, -1.5, 1.5);

      angularVel = THREE.MathUtils.lerp(angularVel, steer * 3.1, Math.min(1, dt * 11));
      playerAngle += angularVel * dt;

      const sector = 1 + Math.floor(travelDist / 260);
      const targetSpd = Math.min(54, 28 + (sector - 1) * 4.5);
      speed += (targetSpd - speed) * Math.min(1, dt * 1.4);
      const dz = speed * dt;
      travelDist += dz;
      score += dz * (1.8 + sector * 0.4);
      invuln = Math.max(0, invuln - dt);

      for (let i = 0; i < rings.length; i++) {
        const r = rings[i];
        r.z += dz;
        if (r.z > segLen * 1.5) {
          r.z -= ringCount * segLen;
          for (const ob of obstacles) {
            if (ob.ringIndex === i) {
              populateSlot(ob, i, sector);
            }
          }
        }
        r.group.position.z = r.z;
      }

      const orbitR = tunnelRadius - 0.85;
      const podX = Math.cos(playerAngle) * orbitR;
      const podY = Math.sin(playerAngle) * orbitR;
      const podZ = -4.5;
      pod.position.set(podX, podY, podZ);
      pod.rotation.set(0, 0, playerAngle + Math.PI / 2 - angularVel * 0.14);
      pod.visible = invuln <= 0 || Math.floor(invuln * 18) % 2 === 0;

      for (const ob of obstacles) {
        const ring = rings[ob.ringIndex];
        ob.angle += ob.spinSpeed * dt;
        ob.group.position.z = ring.z;
        ob.group.rotation.z = ob.angle;

        if (!ob.hit && Math.abs(ring.z - podZ) < 1.15) {
          const wallAngle = ob.angle - Math.PI / 2;
          const dAng = angleDiff(playerAngle, wallAngle);
          if (dAng < ob.arcSpan) {
            ob.hit = true;
            if (ob.isShieldOrb) {
              shields = Math.min(3, shields + 1);
              score += 200;
              ob.group.visible = false;
              soundEngine.play('collect');
              triggerGamepadRumble('light');
            } else if (ob.isBoostPad) {
              speed = Math.min(58, speed + 8);
              score += 120;
              soundEngine.play('collect');
              triggerGamepadRumble('boost');
            } else if (invuln <= 0) {
              shields--;
              invuln = 1.05;
              soundEngine.play('hit');
              triggerGamepadRumble('damage');
              for (let k = 0; k < 10; k++) {
                particles.spawn(
                  podX,
                  podY,
                  podZ,
                  (Math.random() - 0.5) * 14,
                  (Math.random() - 0.5) * 14,
                  (Math.random() - 0.5) * 10,
                  0xf43f5e,
                  0.9,
                  0.45
                );
              }
              if (shields < 0) {
                finishRun();
              }
            }
          }
        }
      }

      particles.update(dt, 0);

      const camR = tunnelRadius - 2.3;
      camScratch.set(Math.cos(playerAngle) * camR, Math.sin(playerAngle) * camR, 1.4);
      camera.position.lerp(camScratch, Math.min(1, dt * 10));
      camera.up.set(-Math.cos(playerAngle), -Math.sin(playerAngle), 0);
      camera.lookAt(podX * 0.45, podY * 0.45, -24);

      hudTimer += dt;
      if (hudTimer >= 0.08) {
        hudTimer = 0;
        setHud({
          score: Math.round(score),
          speed: Math.round(speed),
          shields: Math.max(0, shields),
          sector,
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
      mountEl.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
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
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Score</div>
                <div className="font-mono text-base font-bold text-white tabular-nums">
                  {hud.score.toLocaleString()}
                </div>
              </div>
              <div className="bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Shields</div>
                <div className="font-mono text-base font-bold text-emerald-400 tabular-nums">
                  {hud.shields}
                </div>
              </div>
              <div className="bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Sector</div>
                <div className="font-mono text-base font-bold text-cyan-400 tabular-nums">
                  {hud.sector} · {hud.speed} m/s
                </div>
              </div>
            </div>
            <StagePackBar
              defaultLabel="Reactor Bore"
              masterLabel="Hyper Prism"
              activePack={packId}
              unlocked={masterUnlocked}
              unlockPts={450}
              masterAccentClass="bg-fuchsia-400 text-[#0A0D13]"
              onSelect={setPackId}
            />
          </div>

          {touchControls && (
            <div className="fixed bottom-4 left-4 right-4 z-10 flex justify-between pointer-events-none">
              <button
                type="button"
                onPointerDown={() => (steerDirRef.current = -1)}
                onPointerUp={() => (steerDirRef.current = 0)}
                className="pointer-events-auto w-20 h-14 rounded-xl bg-[#131924]/90 border border-white/20 text-sm font-bold text-white"
              >
                Roll CCW
              </button>
              <button
                type="button"
                onPointerDown={() => (steerDirRef.current = 1)}
                onPointerUp={() => (steerDirRef.current = 0)}
                className="pointer-events-auto w-20 h-14 rounded-xl bg-[#131924]/90 border border-white/20 text-sm font-bold text-white"
              >
                Roll CW
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
