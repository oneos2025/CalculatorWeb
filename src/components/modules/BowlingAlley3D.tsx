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
  createMapleLaneTextures,
  createMetalPBRTextures,
  createParticlePool,
  createSkyGradientDome,
  createWoodPBRTextures,
} from '../../utils/threeMaterials';
import { createBeveledBox, updateShaderTime } from '../../utils/threePrimitives';
import { createStudioScene } from '../../utils/threeSetup';
import { RunOutcome, ShellPhase } from '../ModuleShell';

interface BowlingAlley3DProps {
  phase: ShellPhase;
  runId: number;
  onSessionEnd: (outcome: RunOutcome) => void;
}

interface PinState {
  mesh: THREE.Group;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  rz: number;
  vrx: number;
  vrz: number;
  down: boolean;
}

function buildLathePinGeometry(): THREE.LatheGeometry {
  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.112, 0.0),
    new THREE.Vector2(0.172, 0.27),
    new THREE.Vector2(0.18, 0.45),
    new THREE.Vector2(0.11, 0.72),
    new THREE.Vector2(0.082, 0.9),
    new THREE.Vector2(0.112, 1.05),
    new THREE.Vector2(0.082, 1.16),
    new THREE.Vector2(0.0, 1.19),
  ];
  return new THREE.LatheGeometry(pts, 20);
}

export function BowlingAlley3D({ phase, runId, onSessionEnd }: BowlingAlley3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const onSessionEndRef = useRef(onSessionEnd);
  onSessionEndRef.current = onSessionEnd;
  const [playerCount, setPlayerCount] = useState<1 | 2>(1);
  const playerCountRef = useRef<1 | 2>(playerCount);
  playerCountRef.current = playerCount;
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
    frame: 1,
    totalFrames: 6,
    ballNum: 1,
    activePlayer: 1,
    score: 0,
    p2Score: 0,
    pinsStanding: 10,
    power: 0,
    hookSpin: 0,
    statusText: 'Position & Aim — Hold Space or Click Throw',
    rolling: false,
  });

  useEffect(() => {
    publishActiveProgress(hud.score);
  }, [hud.score]);

  const actionRef = useRef<{ moveX: (dx: number) => void; spinHook: (ds: number) => void; bowl: (pwr: number) => void }>({
    moveX: () => {},
    spinHook: () => {},
    bowl: () => {},
  });

  useEffect(() => {
    const mountEl = mountRef.current;
    if (!mountEl) return;
    resetActiveProgress();

    const studio = createStudioScene(mountEl, {
      backgroundColor: 0x0b0e18,
      fogColor: 0x0d1222,
      fogExp2: 0.014,
      exposure: 1.18,
      envTheme: 'warm-parlor',
      bloom: { strength: 0.36, radius: 0.42, threshold: 0.86 },
    });
    const { scene, isSoftwareGl, maxAnisotropy } = studio;

    const skyDome = createSkyGradientDome('#090b14', '#161e33', '#232c48', {
      starDensity: 0,
      cloudDensity: 0,
    });
    scene.add(skyDome);
    addThreePointLighting(scene, {
      keyColor: 0xfff0d4,
      keyIntensity: 2.45,
      keyPos: [6, 16, 14],
      hemiSky: 0x93c5fd,
      hemiGround: 0x451a03,
      hemiIntensity: 0.8,
      rimColor: 0xf43f5e,
      rimIntensity: 0.9,
      shadowBounds: 18,
      castShadow: !isSoftwareGl,
    });

    // Warm pin-deck accent spotlight & approach ambient pool
    const pinSpot = new THREE.PointLight(0xffedd5, 22, 18, 1.5);
    pinSpot.position.set(0, 2.8, -17.4);
    scene.add(pinSpot);
    const approachLight = new THREE.PointLight(0x38bdf8, 12, 16, 1.6);
    approachLight.position.set(0, 3.2, 6.0);
    scene.add(approachLight);

    const laneW = 2.6;
    const laneLen = 30;
    const initialFinish = getCabinetFinish(loadProgression().selectedThemeId);
    const { map: mapleMap, bumpMap: mapleBump } = createMapleLaneTextures(maxAnisotropy);
    const woodDeckPbr = createWoodPBRTextures('#533018', '#2f190a', maxAnisotropy, 2, 6);
    let wallPanelPbr = createWoodPBRTextures(initialFinish.woodBaseHex, initialFinish.woodStreakHex, maxAnisotropy, 4, 2);
    const metalPbr = createMetalPBRTextures('#334155', maxAnisotropy, 2, 2);

    // Polished 39-board maple lane with target chevrons & foul line
    const lane = new THREE.Mesh(
      createBeveledBox(laneW, 0.2, laneLen, 0.03, 2),
      new THREE.MeshPhysicalMaterial({
        map: mapleMap,
        bumpMap: mapleBump,
        bumpScale: 0.04,
        roughness: 0.14,
        metalness: 0.04,
        clearcoat: 0.9,
        clearcoatRoughness: 0.08,
      })
    );
    lane.position.set(0, -0.1, -6);
    lane.receiveShadow = true;
    scene.add(lane);

    // Extruded concave U-channel gutters + cylindrical chrome & neon rail trim
    const gutterShape = new THREE.Shape();
    gutterShape.moveTo(-0.24, 0.04);
    gutterShape.lineTo(-0.24, -0.16);
    gutterShape.lineTo(0.24, -0.16);
    gutterShape.lineTo(0.24, 0.04);
    gutterShape.lineTo(0.18, 0.04);
    gutterShape.absarc(0, 0.02, 0.18, 0, Math.PI, true);
    gutterShape.closePath();

    const gutterGeo = new THREE.ExtrudeGeometry(gutterShape, {
      depth: laneLen,
      bevelEnabled: false,
      steps: 1,
    });
    gutterGeo.center();
    const gutterMat = new THREE.MeshStandardMaterial({
      color: 0x161b28,
      roughness: 0.44,
      metalness: 0.62,
    });
    const railMat = new THREE.MeshStandardMaterial({
      map: metalPbr.map,
      normalMap: metalPbr.normalMap,
      roughnessMap: metalPbr.roughnessMap,
      color: 0x1e293b,
      roughness: 0.36,
      metalness: 0.75,
    });
    const neonMat = new THREE.MeshStandardMaterial({
      color: initialFinish.glowHex,
      emissive: initialFinish.glowHex,
      emissiveIntensity: 1.15,
      roughness: 0.2,
    });
    const wallSideMat = new THREE.MeshStandardMaterial({
      color: 0x16222f,
      normalMap: woodDeckPbr.normalMap,
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughness: 0.78,
      metalness: 0.04,
    });

    const neonPipeGeo = new THREE.CylinderGeometry(0.042, 0.042, laneLen, 10);
    neonPipeGeo.rotateX(Math.PI * 0.5);
    const sideDeckGeo = createBeveledBox(1.8, 0.24, laneLen, 0.05, 2);

    for (const side of [-1, 1]) {
      const gutter = new THREE.Mesh(gutterGeo, gutterMat);
      gutter.position.set(side * (laneW * 0.5 + 0.24), -0.08, -6);
      const rail = new THREE.Mesh(createBeveledBox(0.16, 0.24, laneLen, 0.04, 2), railMat);
      rail.position.set(side * (laneW * 0.5 + 0.55), 0.05, -6);
      const pipe = new THREE.Mesh(neonPipeGeo, neonMat);
      pipe.position.set(side * (laneW * 0.5 + 0.55), 0.19, -6);
      const outerDeck = new THREE.Mesh(sideDeckGeo, wallSideMat);
      outerDeck.position.set(side * (laneW * 0.5 + 1.54), -0.14, -6);
      outerDeck.receiveShadow = true;
      scene.add(gutter, rail, pipe, outerDeck);
    }

    // Adjacent neighboring alley lanes + neon gutters for multi-lane depth
    const adjLaneMat = new THREE.MeshPhysicalMaterial({
      map: mapleMap,
      bumpMap: mapleBump,
      bumpScale: 0.03,
      roughness: 0.2,
      clearcoat: 0.72,
      color: 0xd4b692,
    });
    const magentaNeonMat = new THREE.MeshStandardMaterial({
      color: 0xf472b6,
      emissive: 0xdb2777,
      emissiveIntensity: 1.15,
      roughness: 0.2,
    });
    for (const side of [-1, 1]) {
      const adjX = side * 5.05;
      const adjLane = new THREE.Mesh(createBeveledBox(laneW, 0.2, laneLen, 0.03, 2), adjLaneMat);
      adjLane.position.set(adjX, -0.1, -6);
      adjLane.receiveShadow = true;
      const adjPipe = new THREE.Mesh(neonPipeGeo, magentaNeonMat);
      adjPipe.position.set(adjX + side * (laneW * 0.5 + 0.3), 0.18, -6);
      const adjFloor = new THREE.Mesh(createBeveledBox(2.2, 0.24, laneLen + 4, 0.04, 1), wallSideMat);
      adjFloor.position.set(adjX + side * 2.2, -0.14, -5);
      scene.add(adjLane, adjPipe, adjFloor);
    }

    // Full Bowling Hall Architecture: Wainscoted Side Walls, Acoustic Ceiling, Lounge Bench & Concourse Floor
    const wainscotMat = new THREE.MeshStandardMaterial({
      map: wallPanelPbr.map,
      normalMap: wallPanelPbr.normalMap,
      normalScale: new THREE.Vector2(0.24, 0.24),
      roughnessMap: wallPanelPbr.roughnessMap,
      color: initialFinish.trimTintHex,
      roughness: 0.72,
    });
    const applyVipLook = (enabled: boolean) => {
      const f = getCabinetFinish(loadProgression().selectedThemeId);
      pinSpot.color.setHex(enabled ? 0xfcd34d : 0xffedd5);
      pinSpot.intensity = enabled ? 32 : 22;
      approachLight.color.setHex(enabled ? 0xf59e0b : 0x38bdf8);
      approachLight.intensity = enabled ? 18 : 12;
      gutterMat.color.setHex(enabled ? 0x6b5322 : 0x161b28);
      neonMat.color.setHex(enabled ? 0xfbbf24 : f.glowHex);
      neonMat.emissive.setHex(enabled ? 0xd97706 : f.glowHex);
      magentaNeonMat.color.setHex(enabled ? 0xfb7185 : 0xf472b6);
      magentaNeonMat.emissive.setHex(enabled ? 0xbe123c : 0xdb2777);
    };
    applyVipRef.current = applyVipLook;
    applyVipLook(vipLoungeRef.current);

    const unsubTheme = subscribeProgression((prog) => {
      const f = getCabinetFinish(prog.selectedThemeId);
      const nextWall = createWoodPBRTextures(f.woodBaseHex, f.woodStreakHex, maxAnisotropy, 4, 2);
      wainscotMat.map = nextWall.map;
      wainscotMat.normalMap = nextWall.normalMap;
      wainscotMat.roughnessMap = nextWall.roughnessMap;
      wainscotMat.color.setHex(f.trimTintHex);
      wainscotMat.needsUpdate = true;
      wallPanelPbr.map.dispose();
      wallPanelPbr.normalMap.dispose();
      wallPanelPbr.roughnessMap.dispose();
      wallPanelPbr = nextWall;
      if (!vipLoungeRef.current) {
        neonMat.color.setHex(f.glowHex);
        neonMat.emissive.setHex(f.glowHex);
      }
    });
    const acousticWallMat = new THREE.MeshStandardMaterial({ color: 0x131926, roughness: 0.85, metalness: 0.1 });
    for (const side of [-1, 1]) {
      const wx = side * 7.8;
      const lowerWall = new THREE.Mesh(createBeveledBox(0.4, 2.2, laneLen + 10, 0.04, 1), wainscotMat);
      lowerWall.position.set(wx, 1.0, -4);
      const upperWall = new THREE.Mesh(createBeveledBox(0.4, 4.0, laneLen + 10, 0.04, 1), acousticWallMat);
      upperWall.position.set(wx, 4.1, -4);
      const wallSconce = new THREE.Mesh(createBeveledBox(0.14, 0.12, laneLen + 6, 0.02, 1), neonMat);
      wallSconce.position.set(wx - side * 0.24, 2.15, -4);
      scene.add(lowerWall, upperWall, wallSconce);
    }
    const concourseFloor = new THREE.Mesh(
      createBeveledBox(18, 0.25, 10, 0.05, 1),
      new THREE.MeshStandardMaterial({ color: 0x171c2b, roughness: 0.82 })
    );
    concourseFloor.position.set(0, -0.16, 13.5);
    concourseFloor.receiveShadow = true;
    scene.add(concourseFloor);

    // Lounge bench behind foul line
    const loungeMat = new THREE.MeshStandardMaterial({ color: 0x7f1d1d, roughness: 0.68 });
    const benchSeat = new THREE.Mesh(createBeveledBox(2.2, 0.22, 0.9, 0.06, 2), loungeMat);
    benchSeat.position.set(2.4, 0.45, 9.6);
    const benchBack = new THREE.Mesh(createBeveledBox(2.2, 0.65, 0.22, 0.05, 2), loungeMat);
    benchBack.position.set(2.4, 0.82, 9.98);
    scene.add(benchSeat, benchBack);

    // Architectural curved ceiling ribs framing the alley vista
    const ceilingMat = new THREE.MeshStandardMaterial({
      map: metalPbr.map,
      normalMap: metalPbr.normalMap,
      roughnessMap: metalPbr.roughnessMap,
      color: 0x1e293b,
      roughness: 0.42,
      metalness: 0.72,
    });
    for (let rz = 4; rz >= -16; rz -= 5) {
      const ribCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-7.4, -0.1, rz),
        new THREE.Vector3(-7.0, 3.6, rz),
        new THREE.Vector3(0, 4.45, rz),
        new THREE.Vector3(7.0, 3.6, rz),
        new THREE.Vector3(7.4, -0.1, rz),
      ]);
      const rib = new THREE.Mesh(new THREE.TubeGeometry(ribCurve, 24, 0.11, 8, false), ceilingMat);
      scene.add(rib);
    }
    const ceilingSlab = new THREE.Mesh(
      new THREE.PlaneGeometry(18, laneLen + 14),
      acousticWallMat
    );
    ceilingSlab.rotation.x = Math.PI * 0.5;
    ceilingSlab.position.set(0, 4.68, -4);
    scene.add(ceilingSlab);

    // Ball return track & rack of 3 glossy spare balls beside approach
    const returnHood = new THREE.Mesh(createBeveledBox(0.46, 0.34, 2.2, 0.08, 2), railMat);
    returnHood.position.set(-1.92, 0.18, 6.2);
    scene.add(returnHood);
    const spareColors = [0xdc2626, 0x2563eb, 0x10b981];
    spareColors.forEach((sc, si) => {
      const sb = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 16, 12),
        new THREE.MeshPhysicalMaterial({ color: sc, roughness: 0.12, clearcoat: 1.0 })
      );
      sb.position.set(-1.92, 0.42, 5.5 + si * 0.55);
      scene.add(sb);
    });

    // Architectural Pin-Deck Masking Unit & Gantry with illuminated lane marquee
    const gantry = new THREE.Group();
    gantry.position.set(0, 0, -18.5);
    const lPost = new THREE.Mesh(createBeveledBox(0.36, 3.2, 0.48, 0.06, 2), ceilingMat);
    lPost.position.set(-1.88, 1.6, 0);
    const rPost = new THREE.Mesh(createBeveledBox(0.36, 3.2, 0.48, 0.06, 2), ceilingMat);
    rPost.position.set(1.88, 1.6, 0);
    const header = new THREE.Mesh(createBeveledBox(13.2, 1.2, 0.58, 0.1, 2), ceilingMat);
    header.position.set(0, 2.7, 0);
    const pinBackdrop = new THREE.Mesh(
      createBeveledBox(12.8, 2.4, 0.3, 0.05, 1),
      new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.8 })
    );
    pinBackdrop.position.set(0, 1.1, -2.5);
    const ledStrip = new THREE.Mesh(
      createBeveledBox(3.5, 0.14, 0.62, 0.04, 1),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 1.25 })
    );
    ledStrip.position.set(0, 2.15, 0.02);
    const marqueeGlow = new THREE.Mesh(
      createBeveledBox(2.2, 0.45, 0.1, 0.04, 1),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 1.1 })
    );
    marqueeGlow.position.set(0, 2.78, 0.28);
    gantry.add(lPost, rPost, header, pinBackdrop, ledStrip, marqueeGlow);
    scene.add(gantry);

    // 10 Sculpted Maple Pins with twin crimson neck bands
    const pinGeo = buildLathePinGeometry();
    const pinMat = new THREE.MeshPhysicalMaterial({ color: 0xfaf5eb, roughness: 0.18, clearcoat: 0.78 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.28 });
    const pins: PinState[] = [];
    const pinPositions: [number, number][] = [];
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col <= row; col++) {
        pinPositions.push([(col - row * 0.5) * 0.44, -17.2 - row * 0.42]);
      }
    }
    const bandGeoA = new THREE.CylinderGeometry(0.095, 0.104, 0.045, 14);
    const bandGeoB = new THREE.CylinderGeometry(0.088, 0.095, 0.035, 14);
    for (let i = 0; i < 10; i++) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(pinGeo, pinMat);
      body.castShadow = !isSoftwareGl;
      const ringA = new THREE.Mesh(bandGeoA, stripeMat);
      ringA.position.y = 0.81;
      const ringB = new THREE.Mesh(bandGeoB, stripeMat);
      ringB.position.y = 0.89;
      g.add(body, ringA, ringB);
      scene.add(g);
      pins.push({
        mesh: g,
        x: pinPositions[i][0],
        y: 0,
        z: pinPositions[i][1],
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        rz: 0,
        vrx: 0,
        vrz: 0,
        down: false,
      });
    }

    // Marbled Bowling Ball with finger grip sockets (or glowing Meteor Core Vault extra!)
    const ballR = 0.26;
    const initMeteor = isExtraEquipped(loadProgression(), 'ball-meteor');
    const ballMat = new THREE.MeshPhysicalMaterial({
      color: initMeteor ? 0xd97706 : 0x0f172a,
      emissive: initMeteor ? 0xb45309 : 0x000000,
      emissiveIntensity: initMeteor ? 0.65 : 0,
      roughness: initMeteor ? 0.22 : 0.1,
      metalness: initMeteor ? 0.6 : 0.35,
      clearcoat: 1.0,
    });
    const ballMesh = new THREE.Mesh(
      new THREE.SphereGeometry(ballR, 24, 20),
      ballMat
    );
    ballMesh.castShadow = !isSoftwareGl;
    const stripeBallMat = new THREE.MeshStandardMaterial({
      color: initMeteor ? 0xfef08a : 0xf59e0b,
      emissive: initMeteor ? 0xf59e0b : 0xd97706,
      emissiveIntensity: initMeteor ? 1.8 : 0.45,
    });
    const stripeBall = new THREE.Mesh(
      new THREE.TorusGeometry(ballR * 0.99, 0.025, 8, 24),
      stripeBallMat
    );
    const unsubBallExtra = subscribeProgression((prog) => {
      const m = isExtraEquipped(prog, 'ball-meteor');
      ballMat.color.setHex(m ? 0xd97706 : 0x0f172a);
      ballMat.emissive.setHex(m ? 0xb45309 : 0x000000);
      ballMat.emissiveIntensity = m ? 0.65 : 0;
      ballMat.metalness = m ? 0.6 : 0.35;
      stripeBallMat.color.setHex(m ? 0xfef08a : 0xf59e0b);
      stripeBallMat.emissive.setHex(m ? 0xf59e0b : 0xd97706);
      stripeBallMat.emissiveIntensity = m ? 1.8 : 0.45;
    });
    const holeMat = new THREE.MeshBasicMaterial({ color: 0x020408 });
    const fingerGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.03, 10);
    for (const [fx, fy, fz] of [
      [-0.04, 0.24, -0.06],
      [0.04, 0.24, -0.06],
      [0, 0.22, 0.06],
    ] as [number, number, number][]) {
      const fh = new THREE.Mesh(fingerGeo, holeMat);
      fh.position.set(fx, fy, fz);
      ballMesh.add(fh);
    }
    ballMesh.add(stripeBall);
    scene.add(ballMesh);

    const aimGuide = new THREE.Mesh(
      createBeveledBox(0.06, 0.02, 4.2, 0.01, 1),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.72 })
    );
    scene.add(aimGuide);

    const particles = createParticlePool(scene, 75);

    const camera = new THREE.PerspectiveCamera(46, 1, 0.2, 480);
    camera.position.set(0, 2.6, 11.4);
    camera.lookAt(0, 0.5, -14);
    const handleResize = () => studio.resize(mountEl.clientWidth, mountEl.clientHeight, camera);
    handleResize();
    const ro = new ResizeObserver(handleResize);
    ro.observe(mountEl);

    const totalFrames = 6;
    let frame = 1;
    let ballNum = 1;
    let activePlayer = 0; // 0 = S1, 1 = S2
    const playerScores = [0, 0];
    let prevRollPins = 0;
    const strikeMults = [0, 0];
    const spareBonuses = [false, false];
    let rolling = false;
    let settleTimer = 0;

    let bx = 0;
    let bz = 7.4;
    let bvx = 0;
    let bvz = 0;
    let aimX = 0;
    let hookSpin = 0;
    let chargePower = 0;
    let spaceHeld = false;
    let ended = false;

    const resetPins = () => {
      for (let i = 0; i < 10; i++) {
        const p = pins[i];
        p.x = pinPositions[i][0];
        p.y = 0;
        p.z = pinPositions[i][1];
        p.vx = 0;
        p.vy = 0;
        p.vz = 0;
        p.rx = 0;
        p.rz = 0;
        p.vrx = 0;
        p.vrz = 0;
        p.down = false;
        p.mesh.visible = true;
        p.mesh.position.set(p.x, 0, p.z);
        p.mesh.rotation.set(0, 0, 0);
      }
    };

    const clearFallenPins = () => {
      for (const p of pins) {
        if (p.down) p.mesh.visible = false;
      }
    };

    const resetBall = () => {
      bx = THREE.MathUtils.clamp(aimX, -1.0, 1.0);
      bz = 7.4;
      bvx = 0;
      bvz = 0;
      rolling = false;
      settleTimer = 0;
      ballMesh.position.set(bx, ballR, bz);
    };

    const resetRun = () => {
      frame = 1;
      ballNum = 1;
      activePlayer = 0;
      playerScores[0] = 0;
      playerScores[1] = 0;
      prevRollPins = 0;
      strikeMults[0] = 0;
      strikeMults[1] = 0;
      spareBonuses[0] = false;
      spareBonuses[1] = false;
      aimX = 0;
      hookSpin = 0;
      chargePower = 0;
      ended = false;
      particles.reset();
      resetPins();
      resetBall();
      setHud({
        frame: 1,
        totalFrames,
        ballNum: 1,
        activePlayer: 1,
        score: 0,
        p2Score: 0,
        pinsStanding: 10,
        power: 0,
        hookSpin: 0,
        statusText: 'Position (A/D) · Hook (Q/E) · Hold Space to Bowl',
        rolling: false,
      });
    };
    resetRun();

    const finishSeries = () => {
      if (ended) return;
      ended = true;
      const is2P = playerCountRef.current === 2;
      const p1 = playerScores[0];
      const p2 = playerScores[1];
      const best = is2P ? Math.max(p1, p2) : p1;
      const winnerLabel =
        p1 > p2 ? `Seat 1 Wins ${p1}–${p2}` : p2 > p1 ? `Seat 2 Wins ${p2}–${p1}` : `Tie Series ${p1}–${p2}`;
      onSessionEndRef.current({
        score: best,
        won: is2P ? p1 !== p2 : p1 >= 85,
        summaryLabel: is2P
          ? `2-Seat 6-Frame Series: ${winnerLabel}`
          : `6-Frame Midnight Series finished with ${p1} points`,
        metrics: is2P
          ? [
              { label: 'S1 Total', value: `${p1}` },
              { label: 'S2 Total', value: `${p2}` },
              { label: 'Winner', value: p1 > p2 ? 'S1' : p2 > p1 ? 'S2' : 'Draw' },
            ]
          : [
              { label: 'Score', value: `${p1}` },
              { label: 'Frames', value: `${totalFrames}` },
              { label: 'Rating', value: p1 >= 110 ? 'Pro' : p1 >= 80 ? 'Clean' : 'Warmup' },
            ],
      });
    };

    const throwBall = (pwr: number) => {
      if (rolling || phaseRef.current !== 'active') return;
      const spd = 13 + THREE.MathUtils.clamp(pwr, 0.25, 1) * 14;
      bvx = hookSpin * -1.4;
      bvz = -spd;
      rolling = true;
      settleTimer = 0;
      chargePower = 0;
      soundEngine.play('click');
    };

    actionRef.current = {
      moveX: (dx: number) => {
        if (!rolling) aimX = THREE.MathUtils.clamp(aimX + dx, -1.0, 1.0);
      },
      spinHook: (ds: number) => {
        if (!rolling) hookSpin = THREE.MathUtils.clamp(hookSpin + ds, -1, 1);
      },
      bowl: (pwr: number) => throwBall(pwr),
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

    const camScratch = new THREE.Vector3();
    let hudTimer = 0;

    const stopLoop = studio.startLoop((dt, elapsed) => {
      updateShaderTime(skyDome.material, elapsed);
      if (phaseRef.current === 'title') {
        camera.position.set(Math.sin(elapsed * 0.4) * 3.5, 2.8, 9.5);
        camera.lookAt(0, 0.5, -12);
        aimGuide.visible = false;
        studio.render(camera);
        return;
      }

      if (phaseRef.current !== 'active') {
        studio.render(camera);
        return;
      }

      if (!rolling) {
        if (keys['KeyA'] || keys['ArrowLeft']) aimX = THREE.MathUtils.clamp(aimX - dt * 1.45, -1.0, 1.0);
        if (keys['KeyD'] || keys['ArrowRight']) aimX = THREE.MathUtils.clamp(aimX + dt * 1.45, -1.0, 1.0);
        if (keys['KeyQ']) hookSpin = THREE.MathUtils.clamp(hookSpin - dt * 1.5, -1, 1);
        if (keys['KeyE']) hookSpin = THREE.MathUtils.clamp(hookSpin + dt * 1.5, -1, 1);

        if (keys['Space']) {
          spaceHeld = true;
          chargePower = Math.min(1, chargePower + dt * 1.25);
        } else if (spaceHeld) {
          spaceHeld = false;
          throwBall(Math.max(0.45, chargePower));
        }

        bx = aimX;
        ballMesh.position.set(bx, ballR, bz);
        aimGuide.visible = true;
        aimGuide.position.set(bx + hookSpin * 0.35, 0.03, bz - 2.4);
        aimGuide.rotation.y = -hookSpin * 0.14;

        camera.position.lerp(camScratch.set(bx * 0.4, 2.4, 11.2), Math.min(1, dt * 6));
        camera.lookAt(bx * 0.3, 0.45, -14);
      } else {
        aimGuide.visible = false;
        if (bz < 1 && Math.abs(bx) < laneW * 0.5) {
          bvx += hookSpin * 4.4 * dt;
        }
        bx += bvx * dt;
        bz += bvz * dt;
        ballMesh.position.set(bx, ballR, bz);
        ballMesh.rotation.x += bvz * dt * 2.2;
        ballMesh.rotation.z -= bvx * dt * 2.2;

        for (const p of pins) {
          if (!p.mesh.visible) continue;
          const dx = p.x - bx;
          const dz = p.z - bz;
          const dist = Math.hypot(dx, dz);
          if (dist < ballR + 0.17 && dist > 0.001) {
            const nx = dx / dist;
            const nz = dz / dist;
            const impact = Math.max(8, Math.hypot(bvx, bvz) * 0.85);
            p.vx += nx * impact + (Math.random() - 0.5) * 2.5;
            p.vz += nz * impact;
            p.vy += 2.6 + Math.random() * 1.8;
            p.vrx = (Math.random() - 0.5) * 14;
            p.vrz = (Math.random() - 0.5) * 14;
            if (!p.down) {
              p.down = true;
              soundEngine.play('collect');
              particles.spawn(p.x, 0.6, p.z, p.vx * 0.4, 4, p.vz * 0.4, 0xfbbf24, 0.65, 0.4);
            }
          }
        }

        for (let i = 0; i < pins.length; i++) {
          const a = pins[i];
          if (!a.mesh.visible) continue;
          if (a.down || Math.hypot(a.vx, a.vz) > 0.4) {
            a.x += a.vx * dt;
            a.z += a.vz * dt;
            a.y = Math.max(0, a.y + a.vy * dt);
            if (a.y > 0) a.vy -= 18 * dt;
            a.vx *= Math.pow(0.28, dt);
            a.vz *= Math.pow(0.28, dt);
            a.rx += a.vrx * dt;
            a.rz += a.vrz * dt;
            a.mesh.position.set(a.x, a.y, a.z);
            a.mesh.rotation.set(Math.min(1.5, a.rx), 0, Math.min(1.5, a.rz));
          }
          for (let j = 0; j < pins.length; j++) {
            if (i === j) continue;
            const b = pins[j];
            if (!b.mesh.visible) continue;
            const dx = b.x - a.x;
            const dz = b.z - a.z;
            const d = Math.hypot(dx, dz);
            if (d < 0.34 && d > 0.001 && (Math.hypot(a.vx, a.vz) > 1.2 || a.down)) {
              const nx = dx / d;
              const nz = dz / d;
              const push = Math.max(4, Math.hypot(a.vx, a.vz) * 0.72);
              b.vx += nx * push;
              b.vz += nz * push;
              b.vy += 1.6;
              b.vrx += (Math.random() - 0.5) * 12;
              b.vrz += (Math.random() - 0.5) * 12;
              if (!b.down) {
                b.down = true;
                soundEngine.play('click');
              }
            }
          }
        }

        camera.position.lerp(
          camScratch.set(bx * 0.35, 2.2, Math.max(-9.5, bz + 6.5)),
          Math.min(1, dt * 6)
        );
        camera.lookAt(0, 0.4, -17);

        if (bz < -17.5) {
          settleTimer += dt;
        }
        if (bz < -22 || settleTimer > 1.8) {
          const totalDownNow = pins.filter((p) => p.down).length;
          const rolledThisBall = totalDownNow - prevRollPins;
          let bonus = 0;
          if (spareBonuses[activePlayer]) {
            bonus += rolledThisBall;
            spareBonuses[activePlayer] = false;
          }
          if (strikeMults[activePlayer] > 0) {
            bonus += rolledThisBall;
            strikeMults[activePlayer]--;
          }
          playerScores[activePlayer] += rolledThisBall + bonus;

          const pLabel = playerCountRef.current === 2 ? `S${activePlayer + 1} ` : '';
          let nextMsg = `${pLabel}Knocked ${rolledThisBall} pins`;

          const advanceTurn = () => {
            if (playerCountRef.current === 2) {
              if (activePlayer === 0) {
                activePlayer = 1;
              } else {
                activePlayer = 0;
                frame++;
              }
            } else {
              frame++;
            }
            ballNum = 1;
            prevRollPins = 0;
            resetPins();
          };

          if (ballNum === 1 && totalDownNow === 10) {
            nextMsg = `${pLabel}STRIKE!`;
            strikeMults[activePlayer] = 2;
            soundEngine.play('win');
            advanceTurn();
          } else if (ballNum === 1) {
            ballNum = 2;
            prevRollPins = totalDownNow;
            clearFallenPins();
          } else {
            if (totalDownNow === 10) {
              nextMsg = `${pLabel}SPARE!`;
              spareBonuses[activePlayer] = true;
              soundEngine.play('win');
            }
            advanceTurn();
          }

          resetBall();
          if (frame > totalFrames) {
            finishSeries();
          } else {
            setHud((h) => ({ ...h, statusText: nextMsg }));
          }
        }
      }

      particles.update(dt, -12);

      hudTimer += dt;
      if (hudTimer >= 0.08) {
        hudTimer = 0;
        const standing = pins.filter((p) => !p.down).length;
        setHud((prev) => ({
          ...prev,
          frame: Math.min(frame, totalFrames),
          ballNum,
          activePlayer: activePlayer + 1,
          score: playerScores[0],
          p2Score: playerScores[1],
          pinsStanding: standing,
          power: Math.round(chargePower * 100),
          hookSpin: Math.round(hookSpin * 100),
          rolling,
        }));
      }

      studio.render(camera);
    });

    return () => {
      unsubTheme();
      unsubBallExtra();
      wallPanelPbr.map.dispose();
      wallPanelPbr.normalMap.dispose();
      wallPanelPbr.roughnessMap.dispose();
      stopLoop();
      ro.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      studio.dispose();
    };
  }, [runId, playerCount]);

  return (
    <div className="relative w-full h-full">
      <div ref={mountRef} className="w-full h-full" />

      {phase === 'active' && (
        <>
          <div className="fixed top-3 left-3 sm:top-4 sm:left-4 z-10 flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2 pointer-events-none">
              <div className="bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Frame · Ball</div>
                <div className="font-mono text-base font-bold text-amber-400 tabular-nums">
                  F{hud.frame}/{hud.totalFrames} · B{hud.ballNum}
                </div>
              </div>
              <div className="bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">
                  {playerCount === 2 ? `Turn: S${hud.activePlayer}` : 'Series Total'}
                </div>
                <div className="font-mono text-base font-bold text-white tabular-nums">
                  {playerCount === 2 ? `S1 ${hud.score} · S2 ${hud.p2Score}` : hud.score}
                </div>
              </div>
              <div className="bg-[#0E131D]/90 border border-white/15 rounded-lg px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Status</div>
                <div className="font-mono text-xs font-semibold text-cyan-300">{hud.statusText}</div>
              </div>
            </div>

            <div className="pointer-events-auto flex items-center gap-1 p-1 bg-[#0E131D]/90 border border-white/15 rounded-lg w-fit">
              <button
                type="button"
                onClick={() => setPlayerCount(1)}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded cursor-pointer ${
                  playerCount === 1 ? 'studio-accent-btn' : 'text-slate-300 hover:text-white'
                }`}
              >
                Solo
              </button>
              <button
                type="button"
                onClick={() => setPlayerCount(2)}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded cursor-pointer ${
                  playerCount === 2 ? 'studio-accent-btn' : 'text-slate-300 hover:text-white'
                }`}
              >
                Local 2-Seat
              </button>
              <div className="h-4 w-px bg-white/10 mx-0.5" />
              <button
                type="button"
                disabled={!vipUnlocked}
                title={vipUnlocked ? 'Toggle champagne-gold & obsidian VIP Lounge alley' : `Unlocks at ${VIP_LOUNGE_UNLOCK_PTS} pts`}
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

          <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-10 flex flex-wrap items-center justify-center gap-2 bg-[#0E131D]/92 border border-white/15 rounded-xl px-3 py-2">
            <button
              type="button"
              disabled={hud.rolling}
              onClick={() => actionRef.current.moveX(-0.22)}
              className="px-3 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#253045] disabled:opacity-40 text-xs font-bold text-white cursor-pointer"
            >
              Left
            </button>
            <button
              type="button"
              disabled={hud.rolling}
              onClick={() => actionRef.current.spinHook(-0.25)}
              className="px-3 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#253045] disabled:opacity-40 text-xs font-bold text-cyan-300 cursor-pointer"
            >
              Hook L
            </button>
            <button
              type="button"
              disabled={hud.rolling}
              onClick={() => actionRef.current.bowl(0.85)}
              className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[#0A0D13] text-xs font-bold cursor-pointer"
            >
              Throw Strike
            </button>
            <button
              type="button"
              disabled={hud.rolling}
              onClick={() => actionRef.current.spinHook(0.25)}
              className="px-3 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#253045] disabled:opacity-40 text-xs font-bold text-cyan-300 cursor-pointer"
            >
              Hook R
            </button>
            <button
              type="button"
              disabled={hud.rolling}
              onClick={() => actionRef.current.moveX(0.22)}
              className="px-3 py-1.5 rounded-lg bg-[#1A2232] hover:bg-[#253045] disabled:opacity-40 text-xs font-bold text-white cursor-pointer"
            >
              Right
            </button>
          </div>
        </>
      )}
    </div>
  );
}
