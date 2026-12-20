import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { soundEngine } from '../../utils/audio';
import { publishActiveProgress, resetActiveProgress } from '../../utils/liveProgress';
import {
  getCabinetFinish,
  isExtraEquipped,
  loadProgression,
  subscribeProgression,
} from '../../utils/progression';

const VIP_LOUNGE_UNLOCK_PTS = 950;
import {
  addThreePointLighting,
  createCanvasTexture,
  createFeltBilliardTextures,
  createParticlePool,
  createSkyGradientDome,
  createWoodPBRTextures,
} from '../../utils/threeMaterials';
import { createBeveledBox, updateShaderTime } from '../../utils/threePrimitives';
import { createStudioScene } from '../../utils/threeSetup';
import { RunOutcome, ShellPhase } from '../ModuleShell';

interface BilliardsClub3DProps {
  phase: ShellPhase;
  runId: number;
  onSessionEnd: (outcome: RunOutcome) => void;
}

interface PoolBall {
  num: number;
  isCue: boolean;
  isEight: boolean;
  isSolid: boolean;
  x: number;
  z: number;
  vx: number;
  vz: number;
  pocketed: boolean;
  mesh: THREE.Mesh;
}

const BALL_COLORS: Record<number, string> = {
  0: '#f8fafc',
  1: '#facc15',
  2: '#2563eb',
  3: '#dc2626',
  4: '#7c3aed',
  5: '#f97316',
  6: '#16a34a',
  7: '#991b1b',
  8: '#111827',
  9: '#facc15',
  10: '#2563eb',
  11: '#dc2626',
  12: '#7c3aed',
  13: '#f97316',
  14: '#16a34a',
  15: '#991b1b',
};

function createBallTexture(num: number): THREE.CanvasTexture {
  return createCanvasTexture(128, (ctx, s) => {
    const col = BALL_COLORS[num] ?? '#f8fafc';
    if (num >= 9 && num <= 15) {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, s, s);
      ctx.fillStyle = col;
      ctx.fillRect(0, s * 0.24, s, s * 0.52);
    } else {
      ctx.fillStyle = col;
      ctx.fillRect(0, 0, s, s);
    }
    if (num > 0) {
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.arc(s * 0.5, s * 0.5, s * 0.16, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 20px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(num), s * 0.5, s * 0.5);
    }
  });
}

export function BilliardsClub3D({ phase, runId, onSessionEnd }: BilliardsClub3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const onSessionEndRef = useRef(onSessionEnd);
  onSessionEndRef.current = onSessionEnd;
  const [vsMode, setVsMode] = useState<'ai' | 'local2p'>('ai');
  const vsModeRef = useRef<'ai' | 'local2p'>(vsMode);
  vsModeRef.current = vsMode;
  const [vipUnlocked, setVipUnlocked] = useState(() => loadProgression().xp >= VIP_LOUNGE_UNLOCK_PTS);
  const [vipLounge, setVipLounge] = useState(false);
  const vipLoungeRef = useRef(false);
  const applyVipRef = useRef<((enabled: boolean) => void) | null>(null);

  useEffect(() => {
    return subscribeProgression((prog) => {
      setVipUnlocked(prog.xp >= VIP_LOUNGE_UNLOCK_PTS);
    });
  }, []);

  const handleToggleVip = () => {
    if (!vipUnlocked) return;
    setVipLounge((prev) => {
      const next = !prev;
      vipLoungeRef.current = next;
      applyVipRef.current?.(next);
      soundEngine.play('click');
      return next;
    });
  };

  const [hud, setHud] = useState({
    turn: 'Your Shot',
    potted: 0,
    aiPotted: 0,
    power: 0,
    ballsLeft: 15,
    shotsTaken: 0,
  });

  useEffect(() => {
    publishActiveProgress(hud.potted * 100);
  }, [hud.potted]);

  const strikeRef = useRef<{ adjust: (da: number) => void; strike: (p: number) => void }>({
    adjust: () => {},
    strike: () => {},
  });

  useEffect(() => {
    const mountEl = mountRef.current;
    if (!mountEl) return;
    resetActiveProgress();

    const studio = createStudioScene(mountEl, {
      backgroundColor: 0x0b0e14,
      fogColor: 0x10141e,
      fogExp2: 0.012,
      exposure: 1.18,
      envTheme: 'warm-parlor',
      bloom: { strength: 0.32, radius: 0.4, threshold: 0.88 },
    });
    const { scene, isSoftwareGl, maxAnisotropy } = studio;

    const skyDome = createSkyGradientDome('#090b10', '#161b26', '#25211c', {
      starDensity: 0,
      cloudDensity: 0,
    });
    scene.add(skyDome);
    addThreePointLighting(scene, {
      keyColor: 0xfff5de,
      keyIntensity: 2.5,
      keyPos: [6, 18, 6],
      hemiSky: 0xffe4b8,
      hemiGround: 0x064e3b,
      hemiIntensity: 0.78,
      rimColor: 0xf59e0b,
      rimIntensity: 0.75,
      shadowBounds: 14,
      castShadow: !isSoftwareGl,
    });

    const halfW = 4.2;
    const halfL = 8.2;
    const ballR = 0.28;

    const initialFinish = getCabinetFinish(loadProgression().selectedThemeId);
    let woodPbr = createWoodPBRTextures(initialFinish.woodBaseHex, initialFinish.woodStreakHex, maxAnisotropy, 3, 1);
    const floorWoodPbr = createWoodPBRTextures('#5c361e', '#331c0e', maxAnisotropy, 4, 4);
    const {
      map: feltMap,
      bumpMap: feltBump,
      normalMap: feltNormal,
      roughnessMap: feltRough,
    } = createFeltBilliardTextures(maxAnisotropy, 4, 8);

    const railMat = new THREE.MeshPhysicalMaterial({
      map: woodPbr.map,
      normalMap: woodPbr.normalMap,
      roughnessMap: woodPbr.roughnessMap,
      color: initialFinish.trimTintHex,
      roughness: 0.28,
      metalness: 0.14,
      clearcoat: 0.72,
      clearcoatRoughness: 0.16,
      envMapIntensity: 0.92,
    });
    const cushionFeltMat = new THREE.MeshStandardMaterial({
      map: feltMap,
      bumpMap: feltBump,
      bumpScale: 0.03,
      normalMap: feltNormal,
      roughnessMap: feltRough,
      roughness: 0.85,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: initialFinish.metalHex,
      roughness: 0.2,
      metalness: 0.92,
    });
    const pearlMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.16, metalness: 0.32 });
    const vipPendant = new THREE.PointLight(0xffd27a, 0, 22, 1.4);
    vipPendant.position.set(0, 6.8, 0);
    scene.add(vipPendant);

    const applyVipLook = (enabled: boolean) => {
      const sapphire = !enabled && isExtraEquipped(loadProgression(), 'felt-royal-blue');
      cushionFeltMat.map = enabled || sapphire ? null : feltMap;
      cushionFeltMat.color.setHex(enabled ? 0x7b1d34 : sapphire ? 0x1d4ed8 : 0xffffff);
      cushionFeltMat.needsUpdate = true;
      brassMat.color.setHex(enabled ? 0xf5d07a : getCabinetFinish(loadProgression().selectedThemeId).metalHex);
      vipPendant.intensity = enabled ? 34 : 0;
    };
    applyVipRef.current = applyVipLook;
    applyVipLook(vipLoungeRef.current);

    const unsubTheme = subscribeProgression((prog) => {
      const f = getCabinetFinish(prog.selectedThemeId);
      const nextWood = createWoodPBRTextures(f.woodBaseHex, f.woodStreakHex, maxAnisotropy, 3, 1);
      railMat.map = nextWood.map;
      railMat.normalMap = nextWood.normalMap;
      railMat.roughnessMap = nextWood.roughnessMap;
      railMat.color.setHex(f.trimTintHex);
      railMat.needsUpdate = true;
      woodPbr.map.dispose();
      woodPbr.normalMap.dispose();
      woodPbr.roughnessMap.dispose();
      woodPbr = nextWood;
      brassMat.color.setHex(vipLoungeRef.current ? 0xf5d07a : f.metalHex);
      applyVipLook(vipLoungeRef.current);
    });

    // Mahogany Billiards Parlor: Plank Hardwood Floor, Crimson-Gold Hearth Rug & Wainscoted Walls
    const floorMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(42, 46),
      new THREE.MeshStandardMaterial({
        map: floorWoodPbr.map,
        normalMap: floorWoodPbr.normalMap,
        normalScale: new THREE.Vector2(0.08, 0.08),
        roughnessMap: floorWoodPbr.roughnessMap,
        roughness: 0.78,
        metalness: 0.03,
      })
    );
    floorMesh.rotation.x = -Math.PI * 0.5;
    floorMesh.position.y = -3.15;
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);

    const rugTex = createCanvasTexture(256, (ctx, s) => {
      ctx.fillStyle = '#4c141c';
      ctx.fillRect(0, 0, s, s);
      ctx.strokeStyle = '#d4a438';
      ctx.lineWidth = 10;
      ctx.strokeRect(14, 14, s - 28, s - 28);
      ctx.strokeStyle = '#0f5132';
      ctx.lineWidth = 5;
      ctx.strokeRect(28, 28, s - 56, s - 56);
    }, { anisotropy: maxAnisotropy });
    const areaRug = new THREE.Mesh(
      createBeveledBox(13.2, 0.05, 21.4, 0.02, 1),
      new THREE.MeshStandardMaterial({ map: rugTex, roughness: 0.94 })
    );
    areaRug.position.y = -3.13;
    areaRug.receiveShadow = true;
    scene.add(areaRug);

    const wallWainscotMat = new THREE.MeshStandardMaterial({
      map: floorWoodPbr.map,
      normalMap: floorWoodPbr.normalMap,
      normalScale: new THREE.Vector2(0.08, 0.08),
      roughness: 0.76,
    });
    const damaskWallMat = new THREE.MeshStandardMaterial({ color: 0x102820, roughness: 0.85 });
    const wallSpecs: [number, number, number, number][] = [
      [0, -18.5, 36, 0.4],
      [0, 18.5, 36, 0.4],
      [-16.5, 0, 0.4, 37],
      [16.5, 0, 0.4, 37],
    ];
    for (const [wx, wz, ww, wd] of wallSpecs) {
      const lower = new THREE.Mesh(createBeveledBox(ww, 3.2, wd, 0.04, 1), wallWainscotMat);
      lower.position.set(wx, -1.55, wz);
      const upper = new THREE.Mesh(createBeveledBox(ww, 9.5, wd, 0.04, 1), damaskWallMat);
      upper.position.set(wx, 4.8, wz);
      scene.add(lower, upper);
    }

    // Back-wall mahogany cue rack + brass wall sconces (outside camera sightline)
    const cueRack = new THREE.Mesh(createBeveledBox(5.2, 3.4, 0.25, 0.06, 2), railMat);
    cueRack.position.set(0, 1.8, -18.1);
    scene.add(cueRack);
    for (let ci = -1.6; ci <= 1.65; ci += 0.8) {
      const spareCue = new THREE.Mesh(
        new THREE.CylinderGeometry(0.032, 0.056, 3.1, 10),
        new THREE.MeshStandardMaterial({ color: 0xe6c28f, roughness: 0.35 })
      );
      spareCue.position.set(ci, 1.8, -17.92);
      scene.add(spareCue);
    }
    const sconceBulbMat = new THREE.MeshStandardMaterial({
      color: 0xffefc2,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.35,
    });
    for (const [sx, sz] of [
      [-16.1, -6],
      [-16.1, 6],
      [16.1, -6],
      [16.1, 6],
      [-6, -18.1],
      [6, -18.1],
    ] as [number, number][]) {
      const sconce = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), sconceBulbMat);
      sconce.position.set(sx, 2.8, sz);
      scene.add(sconce);
    }
    const sconceL = new THREE.PointLight(0xffb86c, 16, 26, 1.5);
    sconceL.position.set(-10, 4.5, -10);
    const sconceR = new THREE.PointLight(0xffb86c, 16, 26, 1.5);
    sconceR.position.set(10, 4.5, -10);
    scene.add(sconceL, sconceR);

    // Side chalk cube & brass coaster on rail corner
    const chalk = new THREE.Mesh(
      createBeveledBox(0.2, 0.16, 0.2, 0.02, 1),
      new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.9 })
    );
    chalk.position.set(halfW + 0.42, 0.56, halfL - 1.2);
    scene.add(chalk);

    // Woven Baize Slate Bed + Beveled Mahogany Under-cabinet & Turned Fluted Legs
    const felt = new THREE.Mesh(
      new THREE.BoxGeometry(halfW * 2, 0.25, halfL * 2),
      cushionFeltMat
    );
    felt.position.y = -0.125;
    felt.receiveShadow = true;
    scene.add(felt);

    const underCabinet = new THREE.Mesh(
      createBeveledBox(halfW * 2 + 1.16, 0.78, halfL * 2 + 1.16, 0.12, 2),
      railMat
    );
    underCabinet.position.y = -0.62;
    const brassTrim = new THREE.Mesh(
      createBeveledBox(halfW * 2 + 1.28, 0.08, halfL * 2 + 1.28, 0.03, 1),
      brassMat
    );
    brassTrim.position.y = -0.26;
    scene.add(underCabinet, brassTrim);

    // 4 Turned LatheGeometry Mahogany Table Legs with Brass Feet
    const legPts = [
      new THREE.Vector2(0.01, -2.5),
      new THREE.Vector2(0.28, -2.5),
      new THREE.Vector2(0.24, -2.1),
      new THREE.Vector2(0.36, -1.6),
      new THREE.Vector2(0.24, -1.1),
      new THREE.Vector2(0.38, -0.45),
      new THREE.Vector2(0.42, 0),
    ];
    const legGeo = new THREE.LatheGeometry(legPts, 16);
    const footRingGeo = new THREE.CylinderGeometry(0.29, 0.31, 0.12, 16);
    for (const [lx, lz] of [
      [-halfW + 0.2, -halfL + 0.4],
      [halfW - 0.2, -halfL + 0.4],
      [-halfW + 0.2, halfL - 0.4],
      [halfW - 0.2, halfL - 0.4],
    ] as [number, number][]) {
      const leg = new THREE.Mesh(legGeo, railMat);
      leg.position.set(lx, -0.62, lz);
      const foot = new THREE.Mesh(footRingGeo, brassMat);
      foot.position.set(lx, -3.06, lz);
      scene.add(leg, foot);
    }

    // Beveled Mahogany Rails + Sloped Cushion Noses + Pearloid Diamond Sights
    const sideRails: [number, number, number, number, boolean][] = [
      [-halfW - 0.38, 0, 0.76, halfL * 2 + 1.48, true],
      [halfW + 0.38, 0, 0.76, halfL * 2 + 1.48, true],
      [0, -halfL - 0.38, halfW * 2 + 1.48, 0.76, false],
      [0, halfL + 0.38, halfW * 2 + 1.48, 0.76, false],
    ];
    const diamondGeo = new THREE.OctahedronGeometry(0.065, 0);
    diamondGeo.scale(1, 0.25, 1.45);
    for (const [rx, rz, rw, rl, isLong] of sideRails) {
      const r = new THREE.Mesh(createBeveledBox(rw, 0.56, rl, 0.08, 2), railMat);
      r.position.set(rx, 0.2, rz);
      r.castShadow = !isSoftwareGl;
      r.receiveShadow = true;
      scene.add(r);

      // Sloped inner green cushion edge
      const cush = new THREE.Mesh(
        createBeveledBox(isLong ? 0.14 : rw - 1.65, 0.22, isLong ? rl - 1.65 : 0.14, 0.04, 1),
        cushionFeltMat
      );
      cush.position.set(rx === 0 ? 0 : rx - Math.sign(rx) * 0.36, 0.14, rz === 0 ? 0 : rz - Math.sign(rz) * 0.36);
      scene.add(cush);

      // Pearloid diamond markers along mahogany rail top
      if (isLong) {
        for (const dz of [-halfL * 0.72, -halfL * 0.42, -halfL * 0.16, halfL * 0.16, halfL * 0.42, halfL * 0.72]) {
          const dm = new THREE.Mesh(diamondGeo, pearlMat);
          dm.position.set(rx, 0.485, dz);
          scene.add(dm);
        }
      } else {
        for (const dx of [-halfW * 0.55, 0, halfW * 0.55]) {
          const dm = new THREE.Mesh(diamondGeo, pearlMat);
          dm.rotation.y = Math.PI * 0.5;
          dm.position.set(dx, 0.485, rz);
          scene.add(dm);
        }
      }
    }

    // 6 Cast Brass Pocket Brackets & Leather Drop Cups
    const pockets: [number, number][] = [
      [-halfW, -halfL],
      [halfW, -halfL],
      [-halfW - 0.08, 0],
      [halfW + 0.08, 0],
      [-halfW, halfL],
      [halfW, halfL],
    ];
    const holeMat = new THREE.MeshBasicMaterial({ color: 0x05070a });
    const leatherMat = new THREE.MeshStandardMaterial({ color: 0x281810, roughness: 0.75 });
    for (const [px, pz] of pockets) {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.085, 10, 22), brassMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.set(px, 0.1, pz);
      const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.08, 18), holeMat);
      hole.position.set(px, 0.03, pz);
      const netCup = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.3, 0.55, 14), leatherMat);
      netCup.position.set(px, -0.3, pz);
      scene.add(rim, hole, netCup);
    }

    // Two-piece spliced LatheGeometry Pool Cue Stick with brass joint, ferrule & chalked blue tip
    const cueStick = new THREE.Group();
    const cueButt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.056, 0.084, 2.75, 12),
      new THREE.MeshStandardMaterial({ color: 0x3b1f10, roughness: 0.32, metalness: 0.15 })
    );
    cueButt.position.y = -1.375;
    const cueCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.1, 12), brassMat);
    const cueShaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.054, 2.65, 12),
      new THREE.MeshStandardMaterial({ color: 0xe6c28f, roughness: 0.35 })
    );
    cueShaft.position.y = 1.325;
    const cueTip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.032, 0.08, 10),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.85 })
    );
    cueTip.position.y = 2.68;
    cueStick.add(cueButt, cueCollar, cueShaft, cueTip);
    scene.add(cueStick);

    const aimLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -5)]),
      new THREE.LineBasicMaterial({ color: 0xfef3c7, transparent: true, opacity: 0.78 })
    );
    scene.add(aimLine);

    const particles = createParticlePool(scene, 70);

    // 16 High-gloss Lacquered Pool Balls
    const ballGeo = new THREE.SphereGeometry(ballR, 24, 18);
    const balls: PoolBall[] = [];
    for (let num = 0; num <= 15; num++) {
      const tex = createBallTexture(num);
      const m = new THREE.Mesh(
        ballGeo,
        new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.1, metalness: 0.05, clearcoat: 0.95 })
      );
      m.castShadow = !isSoftwareGl;
      scene.add(m);
      balls.push({
        num,
        isCue: num === 0,
        isEight: num === 8,
        isSolid: num >= 1 && num <= 7,
        x: 0,
        z: 0,
        vx: 0,
        vz: 0,
        pocketed: false,
        mesh: m,
      });
    }

    const rackBalls = () => {
      const cue = balls[0];
      cue.x = 0;
      cue.z = 4.2;
      cue.vx = 0;
      cue.vz = 0;
      cue.pocketed = false;
      cue.mesh.visible = true;
      cue.mesh.position.set(cue.x, ballR, cue.z);

      const rackOrder = [1, 9, 2, 10, 8, 3, 11, 4, 12, 5, 13, 6, 14, 7, 15];
      let idx = 0;
      for (let row = 0; row < 5; row++) {
        for (let col = 0; col <= row; col++) {
          const b = balls[rackOrder[idx++]];
          b.x = (col - row * 0.5) * (ballR * 2.08);
          b.z = -3.8 - row * (ballR * 1.82);
          b.vx = 0;
          b.vz = 0;
          b.pocketed = false;
          b.mesh.visible = true;
          b.mesh.position.set(b.x, ballR, b.z);
        }
      }
    };

    const camera = new THREE.PerspectiveCamera(44, 1, 0.3, 480);
    camera.position.set(0, 14.5, 12.2);
    camera.lookAt(0, 0, -0.5);
    const handleResize = () => studio.resize(mountEl.clientWidth, mountEl.clientHeight, camera);
    handleResize();
    const ro = new ResizeObserver(handleResize);
    ro.observe(mountEl);

    let aimAngle = Math.PI;
    let power = 0;
    let isPlayerTurn = true;
    let playerScoreCount = 0;
    let aiScoreCount = 0;
    let shotsTaken = 0;
    let anyMovingPrev = false;
    let pottedThisTurn = 0;
    let aiThinkTimer = 0;
    let ended = false;

    const resetRun = () => {
      rackBalls();
      aimAngle = Math.PI;
      power = 0;
      isPlayerTurn = true;
      playerScoreCount = 0;
      aiScoreCount = 0;
      shotsTaken = 0;
      anyMovingPrev = false;
      pottedThisTurn = 0;
      ended = false;
      particles.reset();
      setHud({ turn: 'Your Shot', potted: 0, aiPotted: 0, power: 0, ballsLeft: 15, shotsTaken: 0 });
    };
    resetRun();

    const finishMatch = (shooterWon: boolean, reason: string) => {
      if (ended) return;
      ended = true;
      const is2P = vsModeRef.current === 'local2p';
      const p1Won = isPlayerTurn ? shooterWon : !shooterWon;
      const finalScore = Math.max(150, Math.max(playerScoreCount, aiScoreCount) * 240 + (shooterWon ? 1000 : 200) - shotsTaken * 12);
      onSessionEndRef.current({
        score: finalScore,
        won: is2P ? true : p1Won,
        summaryLabel: is2P
          ? `${p1Won ? 'Seat 1' : 'Seat 2'} Wins · ${reason}`
          : reason,
        metrics: is2P
          ? [
              { label: 'S1 Potted', value: `${playerScoreCount}` },
              { label: 'S2 Potted', value: `${aiScoreCount}` },
              { label: 'Winner', value: p1Won ? 'S1' : 'S2' },
            ]
          : [
              { label: 'Score', value: finalScore.toLocaleString() },
              { label: 'Your Balls', value: `${playerScoreCount}` },
              { label: 'Shots', value: `${shotsTaken}` },
            ],
      });
    };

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
    const tablePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -ballR);
    const hitPt = new THREE.Vector3();
    let dragging = false;
    let dragOrigin = { x: 0, y: 0 };

    const isHumanTurn = () => isPlayerTurn || vsModeRef.current === 'local2p';

    const shootCue = (pwr: number) => {
      if (pwr < 0.08 || anyMovingPrev) return;
      const cue = balls[0];
      const spd = 4 + pwr * 18;
      cue.vx = Math.sin(aimAngle) * spd;
      cue.vz = Math.cos(aimAngle) * spd;
      power = 0;
      pottedThisTurn = 0;
      if (isHumanTurn()) shotsTaken++;
      soundEngine.play('click');
    };

    const onPointerDown = (e: PointerEvent) => {
      if (phaseRef.current !== 'active' || !isHumanTurn() || anyMovingPrev) return;
      if ((e.target as HTMLElement)?.closest('button')) return;
      dragging = true;
      dragOrigin = { x: e.clientX, y: e.clientY };
      const rect = mountEl.getBoundingClientRect();
      mouseNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouseNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(mouseNdc, camera);
      if (raycaster.ray.intersectPlane(tablePlane, hitPt)) {
        aimAngle = Math.atan2(hitPt.x - balls[0].x, hitPt.z - balls[0].z);
      }
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) return;
      power = THREE.MathUtils.clamp(Math.hypot(e.clientX - dragOrigin.x, e.clientY - dragOrigin.y) / 140, 0, 1);
      const rect = mountEl.getBoundingClientRect();
      mouseNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouseNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(mouseNdc, camera);
      if (raycaster.ray.intersectPlane(tablePlane, hitPt)) {
        aimAngle = Math.atan2(hitPt.x - balls[0].x, hitPt.z - balls[0].z);
      }
    };
    const onPointerUp = () => {
      if (!dragging) return;
      dragging = false;
      if (power > 0.08) shootCue(power);
      power = 0;
    };
    mountEl.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    strikeRef.current = {
      adjust: (da: number) => {
        if (isHumanTurn() && !anyMovingPrev) aimAngle += da;
      },
      strike: (p: number) => {
        if (isHumanTurn() && !anyMovingPrev) shootCue(p);
      },
    };

    const axisScratch = new THREE.Vector3();
    const quatScratch = new THREE.Quaternion();
    let spaceHeld = false;
    let hudTimer = 0;

    const stopLoop = studio.startLoop((dt, elapsed) => {
      updateShaderTime(skyDome.material, elapsed);
      if (phaseRef.current === 'title') {
        const a = elapsed * 0.25;
        camera.position.set(Math.sin(a) * 12, 11.5, Math.cos(a) * 12);
        camera.lookAt(0, 0, -0.5);
        cueStick.visible = false;
        aimLine.visible = false;
        studio.render(camera);
        return;
      }

      if (phaseRef.current !== 'active') {
        studio.render(camera);
        return;
      }

      const sub = 4;
      const sdt = dt / sub;
      for (let step = 0; step < sub; step++) {
        for (const b of balls) {
          if (b.pocketed) continue;
          b.x += b.vx * sdt;
          b.z += b.vz * sdt;
          b.vx *= Math.pow(0.46, sdt);
          b.vz *= Math.pow(0.46, sdt);
          if (Math.hypot(b.vx, b.vz) < 0.05) {
            b.vx = 0;
            b.vz = 0;
          }

          for (const [px, pz] of pockets) {
            if (Math.hypot(b.x - px, b.z - pz) < 0.56) {
              if (b.isCue) {
                b.x = 0;
                b.z = 4.2;
                b.vx = 0;
                b.vz = 0;
                soundEngine.play('hit');
              } else {
                b.pocketed = true;
                b.mesh.visible = false;
                b.vx = 0;
                b.vz = 0;
                pottedThisTurn++;
                soundEngine.play('collect');
                for (let k = 0; k < 8; k++) {
                  particles.spawn(px, 0.3, pz, (Math.random() - 0.5) * 4, 3, (Math.random() - 0.5) * 4, 0xfbbf24, 0.5, 0.4);
                }
                if (b.isEight) {
                  const nonEightLeft = balls.some((other) => !other.isCue && !other.isEight && !other.pocketed);
                  finishMatch(isPlayerTurn && !nonEightLeft, nonEightLeft ? '8-ball pocketed early!' : '8-Ball Champion!');
                } else {
                  if (isPlayerTurn) playerScoreCount++;
                  else aiScoreCount++;
                }
              }
              break;
            }
          }
          if (b.pocketed) continue;

          if (b.x - ballR < -halfW) {
            b.x = -halfW + ballR;
            b.vx = Math.abs(b.vx) * 0.86;
          } else if (b.x + ballR > halfW) {
            b.x = halfW - ballR;
            b.vx = -Math.abs(b.vx) * 0.86;
          }
          if (b.z - ballR < -halfL) {
            b.z = -halfL + ballR;
            b.vz = Math.abs(b.vz) * 0.86;
          } else if (b.z + ballR > halfL) {
            b.z = halfL - ballR;
            b.vz = -Math.abs(b.vz) * 0.86;
          }
        }

        for (let i = 0; i < balls.length; i++) {
          const a = balls[i];
          if (a.pocketed) continue;
          for (let j = i + 1; j < balls.length; j++) {
            const b = balls[j];
            if (b.pocketed) continue;
            const dx = b.x - a.x;
            const dz = b.z - a.z;
            const dist2 = dx * dx + dz * dz;
            const minD = ballR * 2;
            if (dist2 < minD * minD && dist2 > 0.00001) {
              const dist = Math.sqrt(dist2);
              const nx = dx / dist;
              const nz = dz / dist;
              const overlap = (minD - dist) * 0.5;
              a.x -= nx * overlap;
              a.z -= nz * overlap;
              b.x += nx * overlap;
              b.z += nz * overlap;

              const dvx = a.vx - b.vx;
              const dvz = a.vz - b.vz;
              const vn = dvx * nx + dvz * nz;
              if (vn > 0) {
                const impulse = vn * 0.94;
                a.vx -= impulse * nx;
                a.vz -= impulse * nz;
                b.vx += impulse * nx;
                b.vz += impulse * nz;
                soundEngine.play('click');
              }
            }
          }
        }
      }

      let moving = false;
      for (const b of balls) {
        if (b.pocketed) continue;
        const spd = Math.hypot(b.vx, b.vz);
        if (spd > 0.02) {
          moving = true;
          axisScratch.set(b.vz, 0, -b.vx).normalize();
          quatScratch.setFromAxisAngle(axisScratch, (spd * dt) / ballR);
          b.mesh.quaternion.premultiply(quatScratch);
        }
        b.mesh.position.set(b.x, ballR, b.z);
      }

      if (anyMovingPrev && !moving) {
        if (pottedThisTurn === 0) {
          isPlayerTurn = !isPlayerTurn;
          if (!isPlayerTurn && vsModeRef.current === 'ai') aiThinkTimer = 0.9;
        }
      }
      anyMovingPrev = moving;

      if (!moving && isHumanTurn()) {
        if (keys['KeyA'] || keys['ArrowLeft']) aimAngle += 1.6 * dt;
        if (keys['KeyD'] || keys['ArrowRight']) aimAngle -= 1.6 * dt;
        if (keys['Space']) {
          spaceHeld = true;
          power = Math.min(1, power + dt * 1.1);
        } else if (spaceHeld) {
          spaceHeld = false;
          shootCue(power);
        }
        const cue = balls[0];
        cueStick.visible = true;
        const pullback = 3.15 + power * 1.25;
        cueStick.position.set(
          cue.x - Math.sin(aimAngle) * pullback,
          ballR + 0.14,
          cue.z - Math.cos(aimAngle) * pullback
        );
        cueStick.rotation.set(0, aimAngle, 0);
        cueStick.rotateX(Math.PI / 2 - 0.05);

        aimLine.visible = true;
        const posAttr = aimLine.geometry.getAttribute('position') as THREE.BufferAttribute;
        posAttr.setXYZ(0, cue.x, ballR, cue.z);
        posAttr.setXYZ(1, cue.x + Math.sin(aimAngle) * 6.5, ballR, cue.z + Math.cos(aimAngle) * 6.5);
        posAttr.needsUpdate = true;
      } else {
        cueStick.visible = false;
        aimLine.visible = false;
        if (!moving && !isPlayerTurn && vsModeRef.current === 'ai') {
          aiThinkTimer -= dt;
          if (aiThinkTimer <= 0) {
            const target = balls.find((b) => !b.isCue && !b.isEight && !b.pocketed) ?? balls[8];
            if (target && !target.pocketed) {
              aimAngle = Math.atan2(target.x - balls[0].x, target.z - balls[0].z) + (Math.random() - 0.5) * 0.08;
              shootCue(0.65);
            } else {
              isPlayerTurn = true;
            }
          }
        }
      }

      particles.update(dt, -10);

      hudTimer += dt;
      if (hudTimer >= 0.08) {
        hudTimer = 0;
        const left = balls.filter((b) => !b.isCue && !b.pocketed).length;
        setHud({
          turn:
            vsModeRef.current === 'local2p'
              ? isPlayerTurn
                ? 'Seat 1 Shot'
                : 'Seat 2 Shot'
              : isPlayerTurn
              ? 'Your Shot'
              : 'Club AI Shot',
          potted: playerScoreCount,
          aiPotted: aiScoreCount,
          power: Math.round(power * 100),
          ballsLeft: left,
          shotsTaken,
        });
      }

      studio.render(camera);
    });

    return () => {
      unsubTheme();
      woodPbr.map.dispose();
      woodPbr.normalMap.dispose();
      woodPbr.roughnessMap.dispose();
      stopLoop();
      ro.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      mountEl.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      studio.dispose();
    };
  }, [runId, vsMode]);

  return (
    <div className="relative w-full h-full">
      <div ref={mountRef} className="w-full h-full" />

      {phase === 'active' && (
        <>
          <div className="fixed top-3 left-3 sm:top-4 sm:left-4 z-10 flex flex-col gap-2">
            <div className="pointer-events-none flex flex-wrap gap-2">
              <div className="bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Turn</div>
                <div className="font-mono text-sm font-bold text-amber-400">{hud.turn}</div>
              </div>
              <div className="bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Potted</div>
                <div className="font-mono text-base font-bold text-emerald-400 tabular-nums">
                  {vsMode === 'local2p' ? `S1 ${hud.potted} · S2 ${hud.aiPotted}` : `You ${hud.potted} · AI ${hud.aiPotted}`}
                </div>
              </div>
              <div className="bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Cue Power</div>
                <div className="font-mono text-base font-bold text-white tabular-nums">{hud.power}%</div>
              </div>
            </div>

            <div className="pointer-events-auto flex items-center gap-1 p-1 bg-[#0E131D]/90 border border-white/15 rounded-lg w-fit">
              <button
                type="button"
                onClick={() => setVsMode('ai')}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded cursor-pointer ${
                  vsMode === 'ai' ? 'studio-accent-btn' : 'text-slate-300 hover:text-white'
                }`}
              >
                vs Club AI
              </button>
              <button
                type="button"
                onClick={() => setVsMode('local2p')}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded cursor-pointer ${
                  vsMode === 'local2p' ? 'studio-accent-btn' : 'text-slate-300 hover:text-white'
                }`}
              >
                Local 2-Seat
              </button>
              <div className="h-4 w-px bg-white/10 mx-0.5" />
              <button
                type="button"
                disabled={!vipUnlocked}
                title={vipUnlocked ? 'Toggle royal burgundy VIP Lounge felt & gold lighting' : `Unlocks at ${VIP_LOUNGE_UNLOCK_PTS} pts`}
                onClick={handleToggleVip}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded ${
                  vipLounge
                    ? 'bg-amber-400 text-[#0A0D13] cursor-pointer'
                    : vipUnlocked
                    ? 'text-amber-300 hover:bg-white/10 cursor-pointer'
                    : 'text-slate-500 cursor-not-allowed'
                }`}
              >
                {vipUnlocked ? (vipLounge ? 'VIP On' : 'VIP Lounge') : `VIP (${VIP_LOUNGE_UNLOCK_PTS})`}
              </button>
            </div>
          </div>

          <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 bg-[#0E131D]/92 border border-white/15 rounded-xl px-3 py-2">
            <button
              type="button"
              onClick={() => strikeRef.current.adjust(0.14)}
              className="px-3 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#253045] text-xs font-bold text-white cursor-pointer"
            >
              Aim Left
            </button>
            <button
              type="button"
              onClick={() => strikeRef.current.strike(0.45)}
              className="px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#0A0D13] text-xs font-bold cursor-pointer"
            >
              Soft Shot
            </button>
            <button
              type="button"
              onClick={() => strikeRef.current.strike(0.88)}
              className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0A0D13] text-xs font-bold cursor-pointer"
            >
              Power Break
            </button>
            <button
              type="button"
              onClick={() => strikeRef.current.adjust(-0.14)}
              className="px-3 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#253045] text-xs font-bold text-white cursor-pointer"
            >
              Aim Right
            </button>
          </div>
        </>
      )}
    </div>
  );
}
