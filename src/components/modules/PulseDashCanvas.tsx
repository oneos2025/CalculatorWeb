import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  calculatePulseDashScore,
  createPulseDashState,
  DASH_COURSES,
  DashCourseId,
  PulseDashState,
  resetPulseDashAttempt,
  stepPulseDash,
} from '../../engines/pulse-dash/engine';
import { Lock } from 'lucide-react';
import { soundEngine } from '../../utils/audio';
import {
  getActiveModifierTempoScale,
  loadProgression,
  subscribeProgression,
} from '../../utils/progression';
import { createSkyGradientDome } from '../../utils/threeMaterials';
import {
  createAirfoilWingGeometry,
  createBeveledBox,
  createThrusterPlume,
  updateShaderTime,
} from '../../utils/threePrimitives';
import { createRoundedBoxShape, createStudioScene } from '../../utils/threeSetup';
import { RunOutcome, ShellPhase } from '../ModuleShell';
import { StagePackBar } from '../StagePackBar';

interface PulseDashCanvasProps {
  phase: ShellPhase;
  runId: number;
  touchControls: boolean;
  onSessionEnd: (outcome: RunOutcome) => void;
}

const MAX_PARTICLES = 120;
const MONOLITH_COUNT = 18;
const MONOLITH_SPACING = 11;

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

function createTrackTileTexture(accentHex: number, maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const accent = `#${accentHex.toString(16).padStart(6, '0')}`;

  // Matte obsidian carbon deck with subtle longitudinal brushing
  ctx.fillStyle = '#090d16';
  ctx.fillRect(0, 0, 512, 512);

  for (let y = 0; y < 512; y += 4) {
    ctx.fillStyle = y % 8 === 0 ? 'rgba(255,255,255,0.018)' : 'rgba(0,0,0,0.08)';
    ctx.fillRect(0, y, 512, 2);
  }

  // Clean architectural slate tile inset
  ctx.fillStyle = '#0e1422';
  ctx.fillRect(14, 14, 484, 484);

  // Subtle machined seam bevels
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
  ctx.lineWidth = 3;
  ctx.strokeRect(14, 14, 484, 484);

  // Subtle recessed center guide chevron
  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.28;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(190, 170);
  ctx.lineTo(290, 256);
  ctx.lineTo(190, 342);
  ctx.stroke();

  // Crisp subtle edge accent rail stripe
  ctx.globalAlpha = 0.42;
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 512, 8);
  ctx.fillRect(0, 504, 512, 8);
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function createMonolithFacadeTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0c1220';
  ctx.fillRect(0, 0, 256, 512);

  // Clean architectural precast horizontal seams
  ctx.fillStyle = 'rgba(148, 163, 184, 0.08)';
  for (let y = 0; y < 512; y += 64) {
    ctx.fillRect(0, y, 256, 2);
  }

  // Tall slim recessed window slits
  for (let col = 0; col < 3; col++) {
    const x = 44 + col * 72;
    ctx.fillStyle = '#070a12';
    ctx.fillRect(x, 42, 22, 428);
    for (let row = 0; row < 10; row++) {
      if ((col * 7 + row * 3) % 5 === 0) continue;
      ctx.fillStyle = row % 3 === 0 ? 'rgba(186, 230, 253, 0.22)' : 'rgba(148, 163, 184, 0.1)';
      ctx.fillRect(x + 3, 52 + row * 40, 16, 24);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function createCubeFaceTexture(accentHex: number, maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const accent = `#${accentHex.toString(16).padStart(6, '0')}`;

  ctx.fillStyle = '#0b1322';
  ctx.fillRect(0, 0, 256, 256);

  // Outer glowing rim
  ctx.strokeStyle = accent;
  ctx.lineWidth = 18;
  ctx.strokeRect(12, 12, 232, 232);

  // Inner chamfered plate
  ctx.fillStyle = '#132038';
  ctx.fillRect(36, 36, 184, 184);

  // Iconic geometric visor eyes & mouth
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(62, 76, 44, 44);
  ctx.fillRect(150, 76, 44, 44);
  ctx.fillStyle = accent;
  ctx.fillRect(70, 84, 28, 28);
  ctx.fillRect(158, 84, 28, 28);

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(66, 154, 124, 28);
  ctx.fillStyle = accent;
  ctx.fillRect(74, 160, 108, 16);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

class PulseBeatSynth {
  private ctx: AudioContext | null = null;
  private unlocked = false;
  private bassNotes = [55, 55, 65.41, 73.42, 55, 55, 82.41, 73.42];

  unlock(): void {
    this.unlocked = true;
    this.getCtx();
  }

  private getCtx(): AudioContext | null {
    if (!this.unlocked || soundEngine.isMuted() || typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) this.ctx = new AudioCtx();
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  triggerBeat(step: number, difficultyMul: number): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Punchy synth kick on even steps
    if (step % 2 === 0) {
      const kickOsc = ctx.createOscillator();
      const kickGain = ctx.createGain();
      kickOsc.type = 'sine';
      kickOsc.frequency.setValueAtTime(140, now);
      kickOsc.frequency.exponentialRampToValueAtTime(38, now + 0.11);
      kickGain.gain.setValueAtTime(0.11, now);
      kickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
      kickOsc.connect(kickGain);
      kickGain.connect(ctx.destination);
      kickOsc.start(now);
      kickOsc.stop(now + 0.14);
    }

    // Driving bass/arp pluck
    const note = this.bassNotes[Math.abs(step) % this.bassNotes.length] * (difficultyMul > 1.2 ? 1.122 : 1);
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(note * (step % 4 === 3 ? 2 : 1), now);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(step % 2 === 1 ? 1100 : 620, now);
    filter.frequency.exponentialRampToValueAtTime(220, now + 0.14);

    gain.gain.setValueAtTime(0.045, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);
  }
}

export function PulseDashCanvas({ phase, runId, touchControls, onSessionEnd }: PulseDashCanvasProps) {
  const [courseId, setCourseId] = useState<DashCourseId>('stereo');
  const [studioXp, setStudioXp] = useState<number>(() => loadProgression().xp);
  const [packId, setPackId] = useState<'default' | 'master'>('default');
  const packRef = useRef<'default' | 'master'>('default');
  packRef.current = packId;
  const masterUnlocked = studioXp >= 450;
  const [attemptLabel, setAttemptLabel] = useState(1);
  const [bestPctLabel, setBestPctLabel] = useState(0);
  const [coinsLabel, setCoinsLabel] = useState(0);
  const [modeLabel, setModeLabel] = useState<'CUBE' | 'SHIP'>('CUBE');

  useEffect(() => {
    return subscribeProgression((p) => setStudioXp(p.xp));
  }, []);

  const mountRef = useRef<HTMLDivElement>(null);
  const pctTextRef = useRef<HTMLSpanElement>(null);
  const pctBarRef = useRef<HTMLDivElement>(null);

  const phaseRef = useRef<ShellPhase>(phase);
  phaseRef.current = phase;
  const onSessionEndRef = useRef(onSessionEnd);
  onSessionEndRef.current = onSessionEnd;

  const stateRef = useRef<PulseDashState>(createPulseDashState(courseId));
  const heldRef = useRef(false);
  const justPressedRef = useRef(false);
  const reportedRef = useRef(false);
  const beatSynthRef = useRef<PulseBeatSynth | null>(null);
  const sceneRebuildRef = useRef<() => void>(() => {});

  const resetCourse = useCallback((nextCourse: DashCourseId) => {
    stateRef.current = createPulseDashState(nextCourse, 1, 0);
    reportedRef.current = false;
    heldRef.current = false;
    justPressedRef.current = false;
    setAttemptLabel(1);
    setBestPctLabel(0);
    setCoinsLabel(0);
    setModeLabel('CUBE');
    sceneRebuildRef.current();
  }, []);

  useEffect(() => {
    resetCourse(courseId);
  }, [runId, courseId, resetCourse]);

  const finishEarlyWithBest = useCallback(() => {
    if (reportedRef.current) return;
    reportedRef.current = true;
    const s = stateRef.current;
    const isMaster = packRef.current === 'master' && loadProgression().xp >= 450;
    const baseScore = calculatePulseDashScore(s);
    const score = isMaster ? Math.round(baseScore * 1.25) : baseScore;
    onSessionEndRef.current({
      score,
      won: s.completed,
      summaryLabel: `${isMaster ? 'Solar Synth · ' : ''}${s.course.name} · Best ${Math.round(s.bestPercent)}% in ${s.attempt} Attempts`,
      metrics: [
        { label: 'Score', value: score.toLocaleString() },
        { label: 'Best %', value: `${Math.round(s.bestPercent)}%` },
        { label: 'Attempts', value: String(s.attempt) },
      ],
    });
  }, []);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    if (!beatSynthRef.current) beatSynthRef.current = new PulseBeatSynth();

    const isMaster = packRef.current === 'master' && loadProgression().xp >= 450;

    const studio = createStudioScene(mount, {
      backgroundColor: isMaster ? 0x16071c : 0x060913,
      fogColor: isMaster ? 0x2a0c36 : 0x0b1020,
      fogExp2: isMaster ? 0.008 : 0.0085,
      exposure: isMaster ? 1.22 : 1.12,
      envTheme: 'neon',
      bloom: {
        strength: isMaster ? 0.54 : 0.34,
        radius: 0.44,
        threshold: isMaster ? 0.76 : 0.86,
      },
    });
    const { scene, renderer, maxAnisotropy } = studio;
    renderer.domElement.setAttribute('data-testid', 'pulse-dash-canvas');

    const skyDome = createSkyGradientDome(
      isMaster ? '#12041f' : '#050814',
      isMaster ? '#3b0e47' : '#101936',
      isMaster ? '#c2410c' : '#281e42',
      {
        starDensity: isMaster ? 0.9 : 0.55,
        cloudDensity: 0,
        nebulaColor: isMaster ? 0xf97316 : 0x38bdf8,
        sunDir: [0.35, 0.16, -0.92],
        sunColor: isMaster ? 0xfbbf24 : 0x38bdf8,
      }
    );
    scene.add(skyDome);

    const camera = new THREE.PerspectiveCamera(44, 16 / 9, 0.5, 480);
    camera.position.set(3.5, 4.0, 16.5);
    camera.lookAt(5.0, 2.3, 0);

    const hemi = new THREE.HemisphereLight(0xbae6fd, 0x1e1b4b, 0.95);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xf8fafc, 2.2);
    keyLight.position.set(12, 22, 16);
    if (!studio.isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.left = -18;
      keyLight.shadow.camera.right = 18;
      keyLight.shadow.camera.top = 14;
      keyLight.shadow.camera.bottom = -6;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xec4899, 1.05);
    rimLight.position.set(-14, 8, -12);
    scene.add(rimLight);

    // Course Dynamic Container
    const courseGroup = new THREE.Group();
    scene.add(courseGroup);

    // Matte Obsidian Carbon Runway + Clean Recessed Sub-Deck
    let floorTex = createTrackTileTexture(stateRef.current.course.accentHex, maxAnisotropy);
    floorTex.repeat.set(64, 2);
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.72,
      metalness: 0.22,
    });
    const floorMesh = new THREE.Mesh(new THREE.BoxGeometry(380, 2.4, 8.6), floorMat);
    floorMesh.position.set(148, -1.2, 0);
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);

    const subGridTex = createTrackTileTexture(0x334155, maxAnisotropy);
    subGridTex.repeat.set(80, 16);
    const subGrid = new THREE.Mesh(
      new THREE.PlaneGeometry(440, 96),
      new THREE.MeshStandardMaterial({
        map: subGridTex,
        color: 0x0f172a,
        roughness: 0.88,
        metalness: 0.15,
      })
    );
    subGrid.rotation.x = -Math.PI * 0.5;
    subGrid.position.set(148, -2.55, -26);
    scene.add(subGrid);

    // Sleek Brushed Conduit Rails
    const railMat = new THREE.MeshStandardMaterial({
      color: stateRef.current.course.accentHex,
      emissive: stateRef.current.course.accentHex,
      emissiveIntensity: 0.85,
      roughness: 0.3,
      metalness: 0.4,
    });
    const railGeo = new THREE.CylinderGeometry(0.055, 0.055, 380, 8);
    railGeo.rotateZ(Math.PI * 0.5);
    const frontRail = new THREE.Mesh(railGeo, railMat);
    frontRail.position.set(148, 0.03, 2.45);
    const backRail = new THREE.Mesh(railGeo, railMat);
    backRail.position.set(148, 0.03, -2.45);
    scene.add(frontRail, backRail);

    // Clean Slate Architectural Background Monoliths with Vertical Window Slits
    const monolithFacadeTex = createMonolithFacadeTexture(maxAnisotropy);
    const monolithMat = new THREE.MeshStandardMaterial({
      map: monolithFacadeTex,
      roughness: 0.78,
      metalness: 0.28,
    });
    const monolithCapMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.52,
      metalness: 0.5,
    });
    const monolithTrimMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.95,
    });
    const monoliths: { group: THREE.Group; baseIdx: number; baseH: number }[] = [];
    for (let i = 0; i < MONOLITH_COUNT; i++) {
      const g = new THREE.Group();
      const h = 9 + ((i * 5) % 12);
      const w = 3.0 + (i % 2) * 0.7;
      const body = new THREE.Mesh(createBeveledBox(w, h, 3.0, 0.16, 2), monolithMat);
      body.position.y = h * 0.5 - 2;
      const band = new THREE.Mesh(createBeveledBox(w + 0.14, 0.18, 3.14, 0.04, 1), monolithTrimMat);
      band.position.y = h - 2.35;
      const crown = new THREE.Mesh(createBeveledBox(w * 0.68, 1.05, 2.1, 0.12, 2), monolithCapMat);
      crown.position.y = h - 1.45;
      g.add(body, band, crown);
      g.position.z = -13 - (i % 3) * 5.2;
      scene.add(g);
      monoliths.push({ group: g, baseIdx: i, baseH: h });
    }

    // Player Composite 3D Cube + Sculpted Winged Plasma Shuttle
    const playerRoot = new THREE.Group();
    const playerScaleGroup = new THREE.Group();
    playerRoot.add(playerScaleGroup);

    let cubeTex = createCubeFaceTexture(stateRef.current.course.accentHex, maxAnisotropy);
    const cubeMat = new THREE.MeshPhysicalMaterial({
      map: cubeTex,
      roughness: 0.22,
      metalness: 0.25,
      clearcoat: 0.85,
      emissive: 0x0e7490,
      emissiveIntensity: 0.28,
    });

    const cubeShape = createRoundedBoxShape(0.94, 0.94, 0.14);
    const cubeGeo = new THREE.ExtrudeGeometry(cubeShape, {
      depth: 0.8,
      bevelEnabled: true,
      bevelThickness: 0.07,
      bevelSize: 0.07,
      bevelSegments: 2,
    });
    cubeGeo.center();
    const cubeMesh = new THREE.Mesh(cubeGeo, cubeMat);
    cubeMesh.castShadow = true;
    playerScaleGroup.add(cubeMesh);

    // Visor face overlay so the iconic Geometry Dash eyes always read crisply from front
    const facePlateMat = new THREE.MeshBasicMaterial({ map: cubeTex });
    const frontFace = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 0.84), facePlateMat);
    frontFace.position.z = 0.48;
    playerScaleGroup.add(frontFace);

    // Sculpted Plasma Shuttle Sled (visible only in 'ship' mode)
    const shipPod = new THREE.Group();
    const hullMat = new THREE.MeshPhysicalMaterial({ color: 0xe2e8f0, roughness: 0.24, metalness: 0.68, clearcoat: 0.7 });
    const wingMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.3, metalness: 0.65 });
    const accentGlowMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
    const podFuselageGeo = new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.01, -0.92),
        new THREE.Vector2(0.28, -0.62),
        new THREE.Vector2(0.38, -0.15),
        new THREE.Vector2(0.32, 0.52),
        new THREE.Vector2(0.14, 0.96),
        new THREE.Vector2(0, 1.18),
      ],
      16
    );
    podFuselageGeo.rotateZ(-Math.PI * 0.5);
    const podBody = new THREE.Mesh(podFuselageGeo, hullMat);
    podBody.position.set(0.08, -0.36, 0);
    podBody.scale.set(1, 0.78, 1.15);

    const shuttleWings = new THREE.Mesh(createAirfoilWingGeometry(1.58, 0.72, 0.28, 0.12, -0.24), wingMat);
    shuttleWings.position.set(-0.08, -0.38, 0);

    const thrusterBell = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.26, 0.28, 14), wingMat);
    thrusterBell.rotation.z = Math.PI * 0.5;
    thrusterBell.position.set(-0.92, -0.36, 0);
    const thruster = createThrusterPlume(0xf97316, 0xfffbeb, 0.18, 0.72);
    thruster.rotation.z = -Math.PI * 0.5;
    thruster.position.set(-1.05, -0.36, 0);
    shipPod.add(podBody, shuttleWings, thrusterBell, thruster);
    shipPod.visible = false;
    playerScaleGroup.add(shipPod);

    scene.add(playerRoot);

    // Instanced Smooth Particles Pool
    const partGeo = new THREE.IcosahedronGeometry(0.16, 1);
    const partMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const partMesh = new THREE.InstancedMesh(partGeo, partMat, MAX_PARTICLES);
    partMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    partMesh.count = 0;
    scene.add(partMesh);

    // Track Dynamic Meshes for Course Rebuild
    const orbMeshes: { id: number; group: THREE.Group; ringA: THREE.Mesh; ringB: THREE.Mesh }[] = [];
    const coinMeshes: { id: number; group: THREE.Group }[] = [];
    const padGlowMeshes: THREE.Mesh[] = [];
    let disposableTextures: THREE.Texture[] = [];

    const clearCourseObjects = () => {
      orbMeshes.length = 0;
      coinMeshes.length = 0;
      padGlowMeshes.length = 0;
      while (courseGroup.children.length > 0) {
        const child = courseGroup.children[0];
        courseGroup.remove(child);
        child.traverse((obj) => {
          const m = obj as THREE.Mesh;
          if (m.geometry) m.geometry.dispose();
          if (m.material) {
            const mats = Array.isArray(m.material) ? m.material : [m.material];
            mats.forEach((mat) => mat.dispose());
          }
        });
      }
      disposableTextures.forEach((t) => t.dispose());
      disposableTextures = [];
    };

    const rebuildCourse = () => {
      clearCourseObjects();
      const s = stateRef.current;
      const accent = s.course.accentHex;
      const secondary = s.course.secondaryHex;

      // Refresh track & cube accents
      floorTex.dispose();
      floorTex = createTrackTileTexture(accent, maxAnisotropy);
      floorTex.repeat.set(64, 2);
      floorMat.map = floorTex;
      floorMat.needsUpdate = true;

      cubeTex.dispose();
      cubeTex = createCubeFaceTexture(accent, maxAnisotropy);
      cubeMat.map = cubeTex;
      cubeMat.needsUpdate = true;
      facePlateMat.map = cubeTex;
      facePlateMat.needsUpdate = true;

      railMat.color.setHex(accent);
      railMat.emissive.setHex(accent);
      monolithTrimMat.color.setHex(accent);
      monolithTrimMat.emissive.setHex(accent);
      rimLight.color.setHex(secondary);

      const blockMat = new THREE.MeshStandardMaterial({
        color: 0x131d33,
        roughness: 0.42,
        metalness: 0.45,
      });
      const blockTrimMat = new THREE.MeshBasicMaterial({ color: accent });

      // Beveled Platform Blocks
      for (const b of s.blocks) {
        const g = new THREE.Group();
        const r = Math.min(0.11, b.w * 0.14, b.h * 0.14);
        const body = new THREE.Mesh(createBeveledBox(b.w, b.h, 1.55, r, 2), blockMat);
        body.castShadow = true;
        body.receiveShadow = true;
        const topTrim = new THREE.Mesh(createBeveledBox(b.w + 0.04, 0.11, 1.6, 0.04, 1), blockTrimMat);
        topTrim.position.y = b.h * 0.5 - 0.03;
        g.add(body, topTrim);
        g.position.set(b.x + b.w * 0.5, b.y + b.h * 0.5, 0);
        courseGroup.add(g);
      }

      // Faceted Crystal Spikes with chamfered octagonal collars
      const spikeGeo = new THREE.ConeGeometry(0.47, 1.0, 4);
      spikeGeo.rotateY(Math.PI * 0.25);
      const spikeMat = new THREE.MeshPhysicalMaterial({
        color: secondary,
        emissive: secondary,
        emissiveIntensity: 0.42,
        roughness: 0.18,
        metalness: 0.2,
        clearcoat: 0.9,
      });
      const collarGeo = new THREE.CylinderGeometry(0.44, 0.52, 0.14, 8);
      const collarMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.4, metalness: 0.7 });

      for (const sp of s.spikes) {
        const g = new THREE.Group();
        const cone = new THREE.Mesh(spikeGeo, spikeMat);
        cone.position.y = sp.inverted ? -0.5 : 0.5;
        if (sp.inverted) cone.rotation.z = Math.PI;
        cone.castShadow = true;
        const base = new THREE.Mesh(collarGeo, collarMat);
        base.position.y = sp.inverted ? -0.06 : 0.06;
        g.add(cone, base);
        g.position.set(sp.x, sp.y, 0);
        courseGroup.add(g);
      }

      // Bounce Pads
      const padBaseMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.7, roughness: 0.35 });
      const padGlowMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
      for (const pad of s.pads) {
        const g = new THREE.Group();
        const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.62, 0.14, 12), padBaseMat);
        plinth.position.y = 0.07;
        const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.5, 0.14, 16), padGlowMat);
        dome.position.y = 0.19;
        g.add(plinth, dome);
        g.position.set(pad.x, pad.y, 0);
        courseGroup.add(g);
        padGlowMeshes.push(dome);
      }

      // Jump Orbs
      const orbCoreMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
      const orbRingMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
      for (const orb of s.orbs) {
        const g = new THREE.Group();
        const core = new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 12), orbCoreMat);
        const ringA = new THREE.Mesh(new THREE.TorusGeometry(0.54, 0.055, 8, 24), orbRingMat);
        const ringB = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.04, 8, 24), orbCoreMat);
        ringB.rotation.x = Math.PI * 0.35;
        g.add(core, ringA, ringB);
        g.position.set(orb.x, orb.y, 0);
        courseGroup.add(g);
        orbMeshes.push({ id: orb.id, group: g, ringA, ringB });
      }

      // Mode Portals
      for (const pt of s.portals) {
        const g = new THREE.Group();
        const pColor = pt.mode === 'ship' ? 0xf97316 : 0x38bdf8;
        const pRingMat = new THREE.MeshBasicMaterial({ color: pColor });
        const pGlassMat = new THREE.MeshBasicMaterial({
          color: pColor,
          transparent: true,
          opacity: 0.24,
          side: THREE.DoubleSide,
        });
        const outer = new THREE.Mesh(new THREE.TorusGeometry(2.1, 0.14, 10, 28), pRingMat);
        outer.rotation.y = Math.PI * 0.5;
        const inner = new THREE.Mesh(new THREE.CircleGeometry(1.96, 24), pGlassMat);
        inner.rotation.y = Math.PI * 0.5;
        g.add(outer, inner);
        g.position.set(pt.x, 3.2, 0);
        courseGroup.add(g);
      }

      // Collectible Star Coins
      const coinMat = new THREE.MeshPhysicalMaterial({
        color: 0xfacc15,
        emissive: 0xca8a04,
        emissiveIntensity: 0.45,
        roughness: 0.18,
        metalness: 0.85,
      });
      for (const c of s.coins) {
        const g = new THREE.Group();
        const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.16, 12), coinMat);
        disc.rotation.x = Math.PI * 0.5;
        const halo = new THREE.Mesh(
          new THREE.TorusGeometry(0.6, 0.045, 8, 20),
          new THREE.MeshBasicMaterial({ color: 0xfef08a })
        );
        g.add(disc, halo);
        g.position.set(c.x, c.y, 0);
        courseGroup.add(g);
        coinMeshes.push({ id: c.id, group: g });
      }

      // Monumental Finish Gate
      const finishGroup = new THREE.Group();
      const finMat = new THREE.MeshBasicMaterial({ color: 0x34d399 });
      const pillarGeo = new THREE.CylinderGeometry(0.26, 0.34, 9, 12);
      const leftPillar = new THREE.Mesh(pillarGeo, finMat);
      leftPillar.position.set(0, 4.5, -2.0);
      const rightPillar = new THREE.Mesh(pillarGeo, finMat);
      rightPillar.position.set(0, 4.5, 2.0);
      const header = new THREE.Mesh(createBeveledBox(0.64, 0.64, 4.7, 0.14, 2), finMat);
      header.position.set(0, 9.0, 0);
      const barrier = new THREE.Mesh(
        new THREE.PlaneGeometry(4.0, 8.6),
        new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.22, side: THREE.DoubleSide })
      );
      barrier.rotation.y = Math.PI * 0.5;
      barrier.position.y = 4.3;
      finishGroup.add(leftPillar, rightPillar, header, barrier);
      finishGroup.position.set(s.course.length, 0, 0);
      courseGroup.add(finishGroup);
    };

    sceneRebuildRef.current = rebuildCourse;
    rebuildCourse();

    const updateSize = () => {
      studio.resize(mount.clientWidth, mount.clientHeight, camera);
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(mount);

    // Input Handlers
    const onKeyDown = (e: KeyboardEvent) => {
      beatSynthRef.current?.unlock();
      if (phaseRef.current !== 'active') return;
      const k = e.key.toLowerCase();
      if (k === ' ' || k === 'w' || k === 'arrowup') {
        e.preventDefault();
        if (!heldRef.current) justPressedRef.current = true;
        heldRef.current = true;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === ' ' || k === 'w' || k === 'arrowup') {
        heldRef.current = false;
      }
    };
    const onPointerDown = () => {
      beatSynthRef.current?.unlock();
      if (phaseRef.current !== 'active') return;
      justPressedRef.current = true;
      heldRef.current = true;
    };
    const onPointerUp = () => {
      heldRef.current = false;
    };
    const clearInputs = () => {
      heldRef.current = false;
      justPressedRef.current = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('blur', clearInputs);
    document.addEventListener('visibilitychange', clearInputs);

    let lastAttempt = 1;
    let lastBestInt = 0;
    let lastCoins = 0;
    let lastMode: 'cube' | 'ship' = 'cube';
    let beatPulse = 0;

    let tempoScale = getActiveModifierTempoScale();
    const unsubTempo = subscribeProgression((next) => {
      tempoScale = getActiveModifierTempoScale(next);
    });

    const stopLoop = studio.startLoop((dt) => {
      let s = stateRef.current;

      if (phaseRef.current === 'active' && !s.completed) {
        const simDt = Math.min(0.065, dt * tempoScale);
        const ev = stepPulseDash(s, simDt, {
          held: heldRef.current,
          justPressed: justPressedRef.current,
        });
        justPressedRef.current = false;

        if (ev.beatStep !== null) {
          beatPulse = 1;
          beatSynthRef.current?.triggerBeat(ev.beatStep, s.course.speed / 10.6);
        }
        if (ev.jumped) soundEngine.play('jump');
        if (ev.orbTriggered) soundEngine.play('dash');
        if (ev.padTriggered) soundEngine.play('pickup');
        if (ev.portalEntered) soundEngine.play('merge');
        if (ev.coinCollected) soundEngine.play('pickup');
        if (ev.crashed) soundEngine.play('hurt');

        if (s.crashed && s.crashTimer <= 0) {
          s = resetPulseDashAttempt(s);
          stateRef.current = s;
          rebuildCourse();
        }

        if (s.attempt !== lastAttempt) {
          lastAttempt = s.attempt;
          setAttemptLabel(s.attempt);
        }
        const roundedBest = Math.round(s.bestPercent);
        if (roundedBest !== lastBestInt) {
          lastBestInt = roundedBest;
          setBestPctLabel(roundedBest);
        }
        if (s.coinsCollected !== lastCoins) {
          lastCoins = s.coinsCollected;
          setCoinsLabel(s.coinsCollected);
        }
        if (s.mode !== lastMode) {
          lastMode = s.mode;
          setModeLabel(s.mode === 'ship' ? 'SHIP' : 'CUBE');
        }

        if (s.completed && !reportedRef.current) {
          reportedRef.current = true;
          const baseScore = calculatePulseDashScore(s);
          const finalScore = isMaster ? Math.round(baseScore * 1.25) : baseScore;
          setTimeout(() => {
            onSessionEndRef.current({
              score: finalScore,
              won: true,
              summaryLabel: `${isMaster ? 'Solar Synth · ' : ''}${s.course.name} Cleared · ${s.coinsCollected}/3 Coins · Attempt #${s.attempt}`,
              metrics: [
                { label: 'Score', value: finalScore.toLocaleString() },
                { label: 'Progress', value: '100%' },
                { label: 'Attempts', value: String(s.attempt) },
              ],
            });
          }, 520);
        }
      }

      beatPulse = Math.max(0, beatPulse - dt * 4.5);

      // Update HUD refs directly at 60fps without React re-renders
      const pct = Math.round(s.percent);
      if (pctTextRef.current) pctTextRef.current.textContent = `${pct}%`;
      if (pctBarRef.current) pctBarRef.current.style.width = `${s.percent.toFixed(1)}%`;

      // Sync Player Cube
      playerRoot.visible = !s.crashed;
      playerRoot.position.set(s.playerX, s.playerY + 0.5, 0);
      playerScaleGroup.rotation.z = s.rotation;
      playerScaleGroup.scale.set(s.scaleX, s.scaleY, 1);
      shipPod.visible = s.mode === 'ship';

      // Scroll background monoliths cleanly
      const totalSpan = MONOLITH_COUNT * MONOLITH_SPACING;
      const bgAnchor = s.playerX * 0.55;
      for (let i = 0; i < MONOLITH_COUNT; i++) {
        const m = monoliths[i];
        const offset = (((m.baseIdx * MONOLITH_SPACING - bgAnchor) % totalSpan) + totalSpan) % totalSpan;
        m.group.position.x = s.playerX - 18 + offset;
        m.group.scale.y = 1 + beatPulse * 0.08;
      }

      // Animate Jump Orbs & Coins
      for (let i = 0; i < orbMeshes.length; i++) {
        const om = orbMeshes[i];
        const data = s.orbs[i];
        om.group.visible = !data?.triggered;
        om.ringA.rotation.z = s.elapsed * 3.5;
        om.ringB.rotation.y = -s.elapsed * 2.8;
      }
      for (let i = 0; i < coinMeshes.length; i++) {
        const cm = coinMeshes[i];
        const data = s.coins[i];
        cm.group.visible = !data?.collected;
        cm.group.rotation.y = s.elapsed * 3.2;
        if (data) cm.group.position.y = data.y + Math.sin(s.elapsed * 4.5 + i) * 0.14;
      }
      for (let i = 0; i < padGlowMeshes.length; i++) {
        const sPulse = 1 + Math.sin(s.elapsed * 8) * 0.08 + beatPulse * 0.1;
        padGlowMeshes[i].scale.set(sPulse, 1, sPulse);
      }

      // Sync Particles
      let pCount = 0;
      for (let i = 0; i < s.particles.length && pCount < MAX_PARTICLES; i++) {
        const p = s.particles[i];
        if (!p.active) continue;
        const lifeRatio = Math.max(0.05, p.life / p.maxLife);
        _dummy.position.set(p.x, p.y, p.z);
        _dummy.rotation.set(s.elapsed * 6 + i, s.elapsed * 4, 0);
        _dummy.scale.setScalar(p.size * lifeRatio);
        _dummy.updateMatrix();
        partMesh.setMatrixAt(pCount, _dummy.matrix);
        _color.setHex(p.color);
        partMesh.setColorAt(pCount, _color);
        pCount++;
      }
      partMesh.count = pCount;
      partMesh.instanceMatrix.needsUpdate = true;
      if (partMesh.instanceColor) partMesh.instanceColor.needsUpdate = true;

      // Dynamic camera follow (pull back on portrait mobile so cube + upcoming spikes stay in frame)
      const aspect = mount.clientWidth / Math.max(1, mount.clientHeight);
      const camZ = aspect < 0.85 ? 25.0 : 16.2;
      const camLeadX = aspect < 0.85 ? 2.2 : 3.6;
      const targetCamY = 3.9 + Math.max(0, s.playerY - 1.5) * 0.55;
      camera.position.set(s.playerX + camLeadX, targetCamY, camZ);
      camera.lookAt(s.playerX + camLeadX + 1.4, 2.3 + Math.max(0, s.playerY - 1.5) * 0.4, 0);
      skyDome.position.x = s.playerX;
      updateShaderTime(skyDome.material, s.elapsed);

      studio.render(camera);
    });

    return () => {
      stopLoop();
      unsubTempo();
      ro.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('blur', clearInputs);
      document.removeEventListener('visibilitychange', clearInputs);
      clearCourseObjects();
      floorTex.dispose();
      subGridTex.dispose();
      monolithFacadeTex.dispose();
      cubeTex.dispose();
      studio.dispose();
    };
  }, [packId]);

  return (
    <div className="relative w-full h-full bg-[#060913] overflow-hidden touch-none select-none">
      <div ref={mountRef} className="w-full h-full" />

      {phase !== 'title' && (
        <div className="fixed inset-0 pointer-events-none z-10">
          {/* Top-Left Compact Telemetry & Course Selector */}
          <div className="absolute top-16 left-3 right-3 sm:top-4 sm:left-4 sm:right-auto flex flex-col gap-2 pointer-events-auto max-w-xl">
            <div className="flex flex-wrap items-center gap-3 bg-[#101625]/95 border border-white/15 rounded-xl px-3.5 py-2.5 shadow-lg">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Course</div>
                <div className="flex flex-wrap items-center gap-1 mt-1">
                  {DASH_COURSES.map((c) => {
                    const active = courseId === c.id;
                    const reqPts = c.unlockPoints ?? 0;
                    const unlocked = studioXp >= reqPts;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        disabled={!unlocked}
                        title={unlocked ? `${c.name} · ${c.difficulty}` : `Unlocks at ${reqPts} studio pts`}
                        onClick={() => unlocked && setCourseId(c.id)}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded transition-colors ${
                          !unlocked
                            ? 'bg-[#121826] text-slate-500 border border-white/5 cursor-not-allowed'
                            : active
                              ? 'bg-cyan-400 text-[#070B14] cursor-pointer'
                              : 'bg-[#182034] text-slate-300 hover:text-white cursor-pointer'
                        }`}
                      >
                        {!unlocked && <Lock className="w-2.5 h-2.5" />}
                        <span>{c.name}</span>
                        {!unlocked && <span className="font-mono text-[9px] text-slate-500">{reqPts}</span>}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="h-7 w-px bg-white/10" />

              <div className="min-w-[110px]">
                <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-slate-400 mb-1">
                  <span>Progress</span>
                  <span ref={pctTextRef} className="font-mono text-xs font-bold text-cyan-300 tabular-nums">
                    0%
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    ref={pctBarRef}
                    className="h-full bg-cyan-400 transition-none"
                    style={{ width: '0%' }}
                  />
                </div>
              </div>

              <div className="h-7 w-px bg-white/10" />

              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Attempt</div>
                <div className="font-mono text-sm font-bold text-white tabular-nums">#{attemptLabel}</div>
              </div>

              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Best</div>
                <div className="font-mono text-sm font-bold text-amber-300 tabular-nums">{bestPctLabel}%</div>
              </div>

              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Mode</div>
                <div className="font-mono text-xs font-bold text-orange-300">{modeLabel}</div>
              </div>

              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Coins</div>
                <div className="font-mono text-sm font-bold text-yellow-300 tabular-nums">{coinsLabel}/3</div>
              </div>

              {bestPctLabel > 0 && (
                <button
                  type="button"
                  onClick={finishEarlyWithBest}
                  className="px-2.5 py-1.5 bg-[#1B2438] hover:bg-amber-500 hover:text-[#090D16] border border-white/15 rounded-lg text-[11px] font-semibold text-slate-200 transition-colors cursor-pointer"
                >
                  Save Score
                </button>
              )}
            </div>
            <StagePackBar
              defaultLabel="Cobalt Synth"
              masterLabel="Solar Synth"
              activePack={packId}
              unlocked={masterUnlocked}
              unlockPts={450}
              masterAccentClass="bg-orange-400 text-[#0A0D13]"
              onSelect={setPackId}
            />
          </div>

          {touchControls && phase === 'active' && (
            <div className="absolute inset-x-0 bottom-0 p-4 flex justify-end pointer-events-none">
              <button
                type="button"
                aria-label="Jump or Thrust"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  justPressedRef.current = true;
                  heldRef.current = true;
                }}
                onPointerUp={(e) => {
                  e.stopPropagation();
                  heldRef.current = false;
                }}
                onPointerCancel={() => {
                  heldRef.current = false;
                }}
                className="pointer-events-auto h-16 px-8 rounded-2xl bg-cyan-400/95 active:bg-white text-[#070B14] font-mono text-sm font-bold touch-none select-none shadow-lg"
              >
                {modeLabel === 'SHIP' ? 'THRUST' : 'JUMP'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
