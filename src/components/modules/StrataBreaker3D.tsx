import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  ARENA_HALF_W,
  ARENA_HEIGHT,
  BALL_RADIUS,
  INITIAL_LIVES,
  PADDLE_BASE_W,
  PADDLE_H,
  PADDLE_Y,
  SHIELD_Y,
  STRATA_STAGES,
  PowerUpKind,
  StrataState,
  createStrataState,
  stepStrata,
} from '../../engines/strata-breaker/engine';
import { soundEngine } from '../../utils/audio';
import { getGamepadInput, triggerGamepadRumble } from '../../utils/gamepad';
import {
  getActiveModifierTempoScale,
  loadProgression,
  subscribeProgression,
} from '../../utils/progression';
import {
  addThreePointLighting,
  createMetalPBRTextures,
  createParticlePool,
} from '../../utils/threeMaterials';
import { createBeveledBox } from '../../utils/threePrimitives';
import { createContactShadowTexture, createStudioScene } from '../../utils/threeSetup';
import { RunOutcome, ShellPhase } from '../ModuleShell';
import { StagePackBar } from '../StagePackBar';

interface StrataBreaker3DProps {
  phase: ShellPhase;
  runId: number;
  touchControls?: boolean;
  onSessionEnd: (outcome: RunOutcome) => void;
}

const POWERUP_COLORS: Record<PowerUpKind, number> = {
  multi: 0x34d399,
  wide: 0x38bdf8,
  pierce: 0xf97316,
  laser: 0xf43f5e,
  slow: 0x818cf8,
  shield: 0x22d3ee,
};

const POWERUP_LABELS: Record<PowerUpKind, string> = {
  multi: 'MULTI',
  wide: 'WIDE',
  pierce: 'PIERCE',
  laser: 'LASER',
  slow: 'SLOW',
  shield: 'SHIELD',
};

// Map arena (x in [-8, 8], y in [0, 18]) onto world XZ plane (x left->right, z bottom->top = +Z -> -Z)
const Z_OFFSET = ARENA_HEIGHT * 0.5;
const toWorldZ = (ay: number) => Z_OFFSET - ay;

const JEWEL_MAP: Record<string, string> = {
  '#38bdf8': '#0284c7',
  '#7dd3fc': '#0284c7',
  '#22d3ee': '#0891b2',
  '#34d399': '#059669',
  '#6ee7b7': '#059669',
  '#818cf8': '#4f46e5',
  '#a78bfa': '#7c3aed',
  '#60a5fa': '#2563eb',
  '#2dd4bf': '#0d9488',
  '#f472b6': '#db2777',
  '#fb7185': '#e11d48',
  '#fbbf24': '#d97706',
};

function deepenGlassTint(hex: string): THREE.Color {
  const mapped = JEWEL_MAP[hex.toLowerCase()];
  if (mapped) return new THREE.Color(mapped);
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, Math.min(0.92, hsl.s * 1.15), Math.min(0.44, hsl.l * 0.76));
  return c;
}

function createObsidianDeckTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(size * 0.5, size * 0.45, 60, size * 0.5, size * 0.5, size * 0.72);
  grad.addColorStop(0, '#0f1728');
  grad.addColorStop(0.65, '#090e19');
  grad.addColorStop(1, '#05080f');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle architectural slate grid hairlines
  const step = size / 16;
  ctx.strokeStyle = 'rgba(100, 116, 139, 0.14)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i <= 16; i++) {
    const p = i * step;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Faint major panel seams
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 4; i++) {
    const p = (size / 4) * i;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Soft corner rivets
  ctx.fillStyle = 'rgba(148, 163, 184, 0.12)';
  for (let gx = 0; gx < 4; gx++) {
    for (let gy = 0; gy < 4; gy++) {
      const bx = gx * (size / 4);
      const by = gy * (size / 4);
      for (const [ox, oy] of [[12, 12], [size / 4 - 12, 12], [12, size / 4 - 12], [size / 4 - 12, size / 4 - 12]]) {
        ctx.beginPath();
        ctx.arc(bx + ox, by + oy, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

export function StrataBreaker3D({ phase, runId, onSessionEnd }: StrataBreaker3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<StrataState>(createStrataState(0));
  const phaseRef = useRef<ShellPhase>(phase);
  const endCallbackRef = useRef(onSessionEnd);
  const [studioXp, setStudioXp] = useState(() => loadProgression().xp);
  const [packId, setPackId] = useState<'default' | 'master'>('default');
  const packRef = useRef<'default' | 'master'>('default');
  packRef.current = packId;
  const masterUnlocked = studioXp >= 450;

  useEffect(() => {
    return subscribeProgression((p) => setStudioXp(p.xp));
  }, []);
  const endSentRef = useRef(false);

  const pointerTargetXRef = useRef<number | null>(null);
  const keysRef = useRef({ left: false, right: false, fire: false });

  const [hud, setHud] = useState({
    score: 0,
    stage: 1,
    stageName: STRATA_STAGES[0].name,
    lives: INITIAL_LIVES,
    combo: 0,
    hasDocked: true,
    activeBuffs: [] as Array<{ label: string; sec: number; color: string }>,
  });

  phaseRef.current = phase;
  endCallbackRef.current = onSessionEnd;

  useEffect(() => {
    stateRef.current = createStrataState(0, 424242 + runId * 1337);
    endSentRef.current = false;
    pointerTargetXRef.current = null;
    setHud({
      score: 0,
      stage: 1,
      stageName: STRATA_STAGES[0].name,
      lives: INITIAL_LIVES,
      combo: 0,
      hasDocked: true,
      activeBuffs: [],
    });
  }, [runId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') keysRef.current.left = true;
      else if (e.code === 'ArrowRight' || e.code === 'KeyD') keysRef.current.right = true;
      else if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        keysRef.current.fire = true;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') keysRef.current.left = false;
      else if (e.code === 'ArrowRight' || e.code === 'KeyD') keysRef.current.right = false;
      else if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        keysRef.current.fire = false;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const isMaster = packRef.current === 'master' && loadProgression().xp >= 450;

    const studio = createStudioScene(mount, {
      backgroundColor: isMaster ? 0x100720 : 0x090e1a,
      fogColor: isMaster ? 0x100720 : 0x090e1a,
      fogNear: 30,
      fogFar: 65,
      envTheme: isMaster ? 'neon' : 'studio',
      exposure: isMaster ? 1.24 : 1.18,
      bloom: {
        strength: isMaster ? 0.54 : 0.36,
        radius: 0.46,
        threshold: isMaster ? 0.74 : 0.84,
      },
    });
    const { scene, renderer, isSoftwareGl, maxAnisotropy } = studio;

    const camera = new THREE.PerspectiveCamera(44, 1, 0.2, 120);
    camera.position.set(0, 18.2, 17.6);
    camera.lookAt(0, 0, 0.0);

    addThreePointLighting(scene, {
      hemiSky: isMaster ? 0xe879f9 : 0x9ec5ff,
      hemiGround: isMaster ? 0x190b33 : 0x0b101d,
      hemiIntensity: isMaster ? 0.68 : 0.62,
      keyColor: isMaster ? 0xf5d0fe : 0xfff5e4,
      keyIntensity: isMaster ? 2.0 : 1.8,
      keyPos: [10, 24, 14],
      rimColor: isMaster ? 0x22d3ee : 0x38bdf8,
      rimIntensity: isMaster ? 1.4 : 1.15,
      rimPos: [-14, 12, -16],
      shadowBounds: 18,
      shadowMapSize: isSoftwareGl ? 1024 : 2048,
    });

    // Chamber deck: sleek matte obsidian-slate grid so glowing crystal bricks pop sharply
    const deckTex = createObsidianDeckTexture(maxAnisotropy);
    const deckMat = new THREE.MeshStandardMaterial({
      map: deckTex,
      color: isMaster ? 0x7c3aed : 0xffffff,
      roughness: isMaster ? 0.62 : 0.78,
      metalness: isMaster ? 0.34 : 0.22,
    });
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(ARENA_HALF_W * 2 + 0.6, 0.6, ARENA_HEIGHT + 0.6),
      deckMat
    );
    deck.position.set(0, -0.32, 0);
    deck.receiveShadow = true;
    scene.add(deck);

    const metalTex = createMetalPBRTextures('#64748b', maxAnisotropy, 2, 4);
    const railMat = new THREE.MeshStandardMaterial({
      map: metalTex.map,
      normalMap: metalTex.normalMap,
      roughnessMap: metalTex.roughnessMap,
      metalness: 0.85,
      roughness: 0.28,
    });
    const trimCyanMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.95,
      roughness: 0.2,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd4a34a,
      metalness: 0.88,
      roughness: 0.24,
    });

    // Left / right / top chamber walls
    const leftRail = new THREE.Mesh(createBeveledBox(0.58, 1.15, ARENA_HEIGHT + 0.9, 0.08), railMat);
    leftRail.position.set(-ARENA_HALF_W - 0.29, 0.5, 0);
    leftRail.castShadow = true;
    const rightRail = new THREE.Mesh(createBeveledBox(0.58, 1.15, ARENA_HEIGHT + 0.9, 0.08), railMat);
    rightRail.position.set(ARENA_HALF_W + 0.29, 0.5, 0);
    rightRail.castShadow = true;
    const topRail = new THREE.Mesh(createBeveledBox(ARENA_HALF_W * 2 + 1.16, 1.18, 0.64, 0.1), railMat);
    topRail.position.set(0, 0.52, -ARENA_HEIGHT * 0.5 - 0.32);
    topRail.castShadow = true;
    scene.add(leftRail, rightRail, topRail);

    // Subtle illuminated inner side trim lines
    const sideStripGeo = new THREE.BoxGeometry(0.08, 0.08, ARENA_HEIGHT);
    const lStrip = new THREE.Mesh(sideStripGeo, trimCyanMat);
    lStrip.position.set(-ARENA_HALF_W - 0.02, 1.06, 0);
    const rStrip = new THREE.Mesh(sideStripGeo, trimCyanMat);
    rStrip.position.set(ARENA_HALF_W + 0.02, 1.06, 0);
    scene.add(lStrip, rStrip);

    // Paddle composite group (scales horizontally when WIDE power-up active)
    const paddleGroup = new THREE.Group();
    paddleGroup.position.set(0, 0.34, toWorldZ(PADDLE_Y));
    const paddleBody = new THREE.Mesh(createBeveledBox(PADDLE_BASE_W, 0.5, PADDLE_H + 0.16, 0.12), railMat);
    paddleBody.castShadow = true;
    const paddleTrimMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.05,
      roughness: 0.2,
    });
    const paddleTrim = new THREE.Mesh(createBeveledBox(PADDLE_BASE_W * 0.88, 0.12, 0.14, 0.04), paddleTrimMat);
    paddleTrim.position.set(0, 0.26, -PADDLE_H * 0.32);
    const laserPodGeo = new THREE.CylinderGeometry(0.11, 0.14, 0.52, 12);
    laserPodGeo.rotateX(Math.PI * 0.5);
    const laserPodMat = new THREE.MeshStandardMaterial({
      color: 0xf43f5e,
      emissive: 0xf43f5e,
      emissiveIntensity: 1.1,
      roughness: 0.2,
    });
    const laserPodL = new THREE.Mesh(laserPodGeo, laserPodMat);
    laserPodL.position.set(-PADDLE_BASE_W * 0.36, 0.22, -0.26);
    laserPodL.visible = false;
    const laserPodR = new THREE.Mesh(laserPodGeo, laserPodMat);
    laserPodR.position.set(PADDLE_BASE_W * 0.36, 0.22, -0.26);
    laserPodR.visible = false;
    paddleGroup.add(paddleBody, paddleTrim, laserPodL, laserPodR);
    scene.add(paddleGroup);

    // Shield energy barrier
    const shieldMat = new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      emissive: 0x06b6d4,
      emissiveIntensity: 1.3,
      transparent: true,
      opacity: 0.52,
      roughness: 0.15,
    });
    const shieldMesh = new THREE.Mesh(new THREE.BoxGeometry(ARENA_HALF_W * 2, 0.16, 0.18), shieldMat);
    shieldMesh.position.set(0, 0.24, toWorldZ(SHIELD_Y));
    shieldMesh.visible = false;
    scene.add(shieldMesh);

    // Dynamic brick pool (rebuilt cleanly whenever stageIndex changes)
    const brickGroup = new THREE.Group();
    scene.add(brickGroup);
    let renderedStage = -1;
    const brickMeshes = new Map<number, { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial }>();

    const rebuildBricks = (st: StrataState) => {
      while (brickGroup.children.length > 0) {
        const ch = brickGroup.children.pop() as THREE.Mesh;
        ch.geometry?.dispose();
        (ch.material as THREE.Material)?.dispose();
      }
      brickMeshes.clear();
      for (const b of st.bricks) {
        let mat: THREE.MeshStandardMaterial;
        if (b.kind === 'glass') {
          const jewel = deepenGlassTint(b.tint);
          mat = new THREE.MeshStandardMaterial({
            color: jewel,
            emissive: jewel,
            emissiveIntensity: 0.22,
            roughness: 0.16,
            metalness: 0.22,
          });
        } else if (b.kind === 'alloy') {
          mat = new THREE.MeshStandardMaterial({
            color: 0x64748b,
            emissive: 0x0ea5e9,
            emissiveIntensity: 0.08,
            roughness: 0.28,
            metalness: 0.82,
          });
        } else if (b.kind === 'titanium') {
          mat = new THREE.MeshStandardMaterial({
            color: 0x334155,
            emissive: 0x1e293b,
            emissiveIntensity: 0.08,
            roughness: 0.34,
            metalness: 0.9,
          });
        } else if (b.kind === 'volatile') {
          mat = new THREE.MeshStandardMaterial({
            color: 0xd97706,
            emissive: 0xb45309,
            emissiveIntensity: 0.65,
            roughness: 0.2,
            metalness: 0.32,
          });
        } else {
          mat = brassMat.clone();
        }
        const mesh = new THREE.Mesh(createBeveledBox(b.w, 0.56, b.h, 0.08), mat);
        mesh.position.set(b.x, 0.29, toWorldZ(b.y));
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        brickGroup.add(mesh);
        brickMeshes.set(b.id, { mesh, mat });
      }
      renderedStage = st.stageIndex;
    };

    // Sphere mesh pool (up to 4)
    const contactTex = createContactShadowTexture();
    const sphereMatNormal = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.42,
      metalness: 0.85,
      roughness: 0.12,
    });
    const sphereMatPierce = new THREE.MeshStandardMaterial({
      color: 0xffedd5,
      emissive: 0xf97316,
      emissiveIntensity: 1.5,
      metalness: 0.65,
      roughness: 0.1,
    });
    const spherePool = Array.from({ length: 4 }, () => {
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(BALL_RADIUS, 20, 16), sphereMatNormal);
      mesh.castShadow = true;
      mesh.visible = false;
      const shadow = new THREE.Mesh(
        new THREE.PlaneGeometry(BALL_RADIUS * 3.2, BALL_RADIUS * 3.2),
        new THREE.MeshBasicMaterial({ map: contactTex, transparent: true, depthWrite: false, opacity: 0.65 })
      );
      shadow.rotation.x = -Math.PI * 0.5;
      shadow.position.y = 0.015;
      shadow.visible = false;
      scene.add(mesh, shadow);
      return { mesh, shadow };
    });

    // Power-up capsule pool (up to 8)
    const capsulePool = Array.from({ length: 8 }, () => {
      const g = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.85,
        roughness: 0.2,
        metalness: 0.4,
      });
      const body = new THREE.Mesh(createBeveledBox(0.76, 0.34, 0.44, 0.14), mat);
      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.05, 8, 20), chromeRingMat());
      collar.rotation.x = Math.PI * 0.5;
      g.add(body, collar);
      g.visible = false;
      scene.add(g);
      return { group: g, mat };
    });

    function chromeRingMat() {
      return new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.9, roughness: 0.15 });
    }

    // Laser bolt pool (up to 16)
    const laserBoltGeo = new THREE.BoxGeometry(0.12, 0.14, 0.68);
    const laserBoltMat = new THREE.MeshBasicMaterial({ color: 0xfb7185 });
    const laserPool = Array.from({ length: 16 }, () => {
      const mesh = new THREE.Mesh(laserBoltGeo, laserBoltMat);
      mesh.visible = false;
      scene.add(mesh);
      return mesh;
    });

    const particles = createParticlePool(scene, 180);

    // Pointer raycasting for ultra-crisp paddle control on desktop & touch
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const playPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.34);
    const hitPoint = new THREE.Vector3();

    const updatePointerX = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      if (raycaster.ray.intersectPlane(playPlane, hitPoint)) {
        pointerTargetXRef.current = hitPoint.x;
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (phaseRef.current !== 'active') return;
      updatePointerX(e.clientX, e.clientY);
    };
    const onPointerDown = (e: PointerEvent) => {
      if (phaseRef.current !== 'active') return;
      updatePointerX(e.clientX, e.clientY);
      keysRef.current.fire = true;
    };
    const onPointerUp = () => {
      keysRef.current.fire = false;
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);

    const onResize = () => {
      studio.resize(mount.clientWidth || 800, mount.clientHeight || 600, camera);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(mount);
    onResize();

    rebuildBricks(stateRef.current);

    let tempoScale = getActiveModifierTempoScale();
    const unsubTempo = subscribeProgression((next) => {
      tempoScale = getActiveModifierTempoScale(next);
    });

    let hudAccum = 0;
    const stopLoop = studio.startLoop((dt, elapsed) => {
      const st = stateRef.current;

      if (st.stageIndex !== renderedStage) {
        rebuildBricks(st);
      }

      if (phaseRef.current === 'active' && st.status === 'playing') {
        const gp = getGamepadInput();
        const moveDir =
          (keysRef.current.right ? 1 : 0) -
          (keysRef.current.left ? 1 : 0) +
          (Math.abs(gp.lx) > 0.12 ? gp.lx : gp.dpadX);
        if (Math.abs(moveDir) > 0.05) {
          pointerTargetXRef.current = null;
        }
        const simDt = Math.min(0.065, dt * tempoScale);
        stepStrata(st, simDt, {
          targetPaddleX: pointerTargetXRef.current ?? undefined,
          moveDir,
          launchOrFire: keysRef.current.fire || gp.a || gp.b || gp.zr,
        });

        for (const ev of st.events) {
          const wz = toWorldZ(ev.y);
          if (ev.type === 'paddle_hit') {
            soundEngine.play('hit');
            triggerGamepadRumble('light');
          } else if (ev.type === 'wall_hit') {
            soundEngine.play('click');
          } else if (ev.type === 'brick_hit') {
            soundEngine.play('drop');
            triggerGamepadRumble('light');
          } else if (ev.type === 'brick_break') {
            soundEngine.play('merge');
            triggerGamepadRumble('hit');
            const hex = new THREE.Color(ev.color ?? '#38bdf8').getHex();
            for (let i = 0; i < 8; i++) {
              const a = Math.random() * Math.PI * 2;
              particles.spawn(ev.x, 0.38, wz, Math.cos(a) * 4.5, 2.5 + Math.random() * 3, Math.sin(a) * 4.5, hex, 0.85, 0.48);
            }
          } else if (ev.type === 'explosion') {
            soundEngine.play('kill');
            triggerGamepadRumble('explosion');
            for (let i = 0; i < 20; i++) {
              const a = Math.random() * Math.PI * 2;
              particles.spawn(ev.x, 0.42, wz, Math.cos(a) * 7, 3.5 + Math.random() * 4, Math.sin(a) * 7, 0xf59e0b, 1.1, 0.6);
            }
          } else if (ev.type === 'powerup_pickup') {
            soundEngine.play('pickup');
            triggerGamepadRumble('boost');
          } else if (ev.type === 'laser_fire') {
            soundEngine.play('shoot');
          } else if (ev.type === 'shield_bounce') {
            soundEngine.play('jump');
            triggerGamepadRumble('hit');
          } else if (ev.type === 'stage_clear') {
            soundEngine.play('win');
            triggerGamepadRumble('win');
          } else if (ev.type === 'life_lost') {
            soundEngine.play('hurt');
            triggerGamepadRumble('damage');
          } else if ((ev.type === 'victory' || ev.type === 'end') && !endSentRef.current) {
            endSentRef.current = true;
            const won = ev.type === 'victory';
            soundEngine.play(won ? 'win' : 'end');
            const finalScore = isMaster ? Math.round(st.score * 1.25) : st.score;
            endCallbackRef.current({
              score: finalScore,
              won,
              summaryLabel: `${isMaster ? 'Neon Prism · ' : ''}${
                won ? 'ALL 6 STAGES CLEARED' : `REACHED STAGE ${st.stageIndex + 1}`
              }`,
              metrics: [
                { label: 'SCORE', value: finalScore.toLocaleString() },
                { label: 'STAGE', value: `${st.stageIndex + 1}/${STRATA_STAGES.length}` },
                { label: 'SHATTERED', value: String(st.bricksBroken) },
                { label: 'MAX COMBO', value: `${st.maxCombo}×` },
              ],
            });
          }
        }
      }

      // Sync bricks visibility + damage tint
      for (const b of st.bricks) {
        const entry = brickMeshes.get(b.id);
        if (!entry) continue;
        entry.mesh.visible = b.alive;
        if (!b.alive) continue;
        if (b.kind === 'volatile') {
          entry.mat.emissiveIntensity = 0.56 + Math.sin(elapsed * 6.5 + b.id) * 0.22 + b.hitFlash * 1.4;
        } else if (b.kind === 'alloy' || b.kind === 'titanium') {
          const dmgRatio = 1 - b.hp / b.maxHp;
          entry.mat.emissiveIntensity = 0.08 + dmgRatio * 0.65 + b.hitFlash * 1.3;
          entry.mat.emissive.setHex(dmgRatio > 0 ? 0xf97316 : 0x0ea5e9);
        } else if (b.kind === 'glass') {
          entry.mat.emissiveIntensity = 0.22 + b.hitFlash * 1.1;
        }
      }

      // Sync paddle width & laser pods
      paddleGroup.position.x = st.paddleX;
      paddleGroup.scale.x += (st.paddleWidth / PADDLE_BASE_W - paddleGroup.scale.x) * Math.min(1, dt * 14);
      paddleTrimMat.emissive.setHex(st.pierceTimer > 0 ? 0xf97316 : st.laserTimer > 0 ? 0xf43f5e : 0x0ea5e9);
      laserPodL.visible = st.laserTimer > 0;
      laserPodR.visible = st.laserTimer > 0;

      // Sync shield
      shieldMesh.visible = st.shieldTimer > 0;
      if (shieldMesh.visible) {
        shieldMat.opacity = 0.38 + Math.sin(elapsed * 8) * 0.16;
      }

      // Sync spheres
      const pierceActive = st.pierceTimer > 0;
      spherePool.forEach((sp, i) => {
        const s = st.spheres[i];
        if (!s) {
          sp.mesh.visible = false;
          sp.shadow.visible = false;
          return;
        }
        sp.mesh.visible = true;
        sp.shadow.visible = true;
        sp.mesh.material = pierceActive ? sphereMatPierce : sphereMatNormal;
        const wz = toWorldZ(s.y);
        sp.mesh.position.set(s.x, BALL_RADIUS + 0.04, wz);
        sp.shadow.position.set(s.x, 0.015, wz);
      });

      // Sync capsules
      capsulePool.forEach((cp, i) => {
        const c = st.capsules[i];
        if (!c) {
          cp.group.visible = false;
          return;
        }
        cp.group.visible = true;
        cp.group.position.set(c.x, 0.44, toWorldZ(c.y));
        cp.group.rotation.y = c.spin;
        const col = POWERUP_COLORS[c.kind];
        cp.mat.color.setHex(col);
        cp.mat.emissive.setHex(col);
      });

      // Sync lasers
      laserPool.forEach((lp, i) => {
        const l = st.lasers[i];
        if (!l) {
          lp.visible = false;
          return;
        }
        lp.visible = true;
        lp.position.set(l.x, 0.42, toWorldZ(l.y));
      });

      particles.update(dt, -10);

      // Camera: sweeping orbital showcase on title, clean tactical elevation during play
      const shake = st.shakeTrauma * st.shakeTrauma * 0.25;
      if (phaseRef.current === 'title') {
        camera.position.set(Math.sin(elapsed * 0.28) * 5.2, 16.8, 16.8);
        camera.lookAt(0, 0, -0.8);
      } else {
        camera.position.set((Math.random() - 0.5) * shake, 18.2 + (Math.random() - 0.5) * shake, 17.6);
        camera.lookAt(st.paddleX * 0.05, 0, 0.0);
      }

      studio.render(camera);

      hudAccum += dt;
      if (hudAccum >= 0.06) {
        hudAccum = 0;
        const buffs: Array<{ label: string; sec: number; color: string }> = [];
        if (st.wideTimer > 0) buffs.push({ label: 'WIDE', sec: Math.ceil(st.wideTimer), color: '#38bdf8' });
        if (st.pierceTimer > 0) buffs.push({ label: 'PIERCE', sec: Math.ceil(st.pierceTimer), color: '#f97316' });
        if (st.laserTimer > 0) buffs.push({ label: 'LASER', sec: Math.ceil(st.laserTimer), color: '#f43f5e' });
        if (st.slowTimer > 0) buffs.push({ label: 'SLOW', sec: Math.ceil(st.slowTimer), color: '#818cf8' });
        if (st.shieldTimer > 0) buffs.push({ label: `SHIELD ×${st.shieldHitsLeft}`, sec: Math.ceil(st.shieldTimer), color: '#22d3ee' });

        setHud({
          score: st.score,
          stage: st.stageIndex + 1,
          stageName: st.stageName,
          lives: st.lives,
          combo: st.combo,
          hasDocked: st.spheres.some((s) => s.stuckToPaddle),
          activeBuffs: buffs,
        });
      }
    });

    return () => {
      unsubTempo();
      stopLoop();
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      ro.disconnect();
      studio.dispose();
    };
  }, [runId, packId]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#090e1a] select-none">
      <div ref={mountRef} className="h-full w-full" />

      {phase !== 'title' && (
        <>
          <div className="pointer-events-none fixed left-4 top-16 z-20 flex flex-col gap-1.5">
            <div className="rounded-lg border border-sky-400/25 bg-[#0b1220]/88 px-3.5 py-2 shadow-lg">
              <div className="text-[10px] font-semibold tracking-[0.18em] text-sky-400/80 uppercase">
                Stage {hud.stage}/{STRATA_STAGES.length} · {hud.stageName}
              </div>
              <div className="font-mono text-2xl font-bold leading-tight text-slate-50 tabular-nums">
                {hud.score.toLocaleString()}
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <div className="rounded-md border border-slate-600/40 bg-[#0b1220]/88 px-2.5 py-1 text-xs font-semibold text-slate-200 tabular-nums">
                Lives {hud.lives}
              </div>
              {hud.combo > 1 && (
                <div className="rounded-md border border-amber-400/40 bg-amber-950/88 px-2.5 py-1 text-xs font-bold text-amber-300 tabular-nums">
                  {hud.combo}× Chain
                </div>
              )}
            </div>
            <StagePackBar
              defaultLabel="Obsidian Deck"
              masterLabel="Neon Prism"
              activePack={packId}
              unlocked={masterUnlocked}
              unlockPts={450}
              masterAccentClass="bg-fuchsia-400 text-[#0A0D13]"
              onSelect={setPackId}
            />
          </div>

          {hud.activeBuffs.length > 0 && (
            <div className="pointer-events-none fixed right-4 top-16 z-20 flex flex-col items-end gap-1">
              {hud.activeBuffs.map((b) => (
                <div
                  key={b.label}
                  className="rounded-md border bg-[#0b1220]/90 px-2.5 py-1 text-[11px] font-bold tracking-wider tabular-nums"
                  style={{ borderColor: `${b.color}66`, color: b.color }}
                >
                  {POWERUP_LABELS[b.label.toLowerCase() as PowerUpKind] ?? b.label} · {b.sec}s
                </div>
              ))}
            </div>
          )}

          {hud.hasDocked && (
            <div className="pointer-events-none fixed bottom-6 left-1/2 z-20 -translate-x-1/2">
              <div className="rounded-md border border-sky-400/40 bg-[#0b1220]/90 px-4 py-1.5 text-xs font-semibold tracking-wider text-sky-200 uppercase">
                Move pointer or A/D · Click / Space to launch
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
