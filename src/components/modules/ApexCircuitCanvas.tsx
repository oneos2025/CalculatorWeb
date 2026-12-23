import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { ChevronLeft, ChevronRight, Lock, Zap } from 'lucide-react';
import {
  APEX_NIGHT_UNLOCK_PTS,
  ApexCircuitState,
  ApexTrackPackId,
  calculateRaceScore,
  CHECKPOINT_SEGMENTS,
  createApexCircuitState,
  findNearestTrackSample,
  formatRaceTime,
  getPointAtDistance,
  getTrackElevationAtIndex,
  getTrackTangent,
  stepApexCircuit,
  TRACK_HALF_WIDTH,
  TRACK_LENGTH,
  TRACK_POINTS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../../engines/apex-circuit/engine';
import { soundEngine } from '../../utils/audio';
import { getGamepadInput, triggerGamepadRumble } from '../../utils/gamepad';
import {
  getActiveModifierTempoScale,
  isExtraEquipped,
  loadProgression,
  subscribeProgression,
} from '../../utils/progression';
import {
  createMountainRing,
  createSculptedBoulderGeometry,
  updateShaderTime,
} from '../../utils/threePrimitives';
import { createContactShadowTexture, createStudioScene } from '../../utils/threeSetup';
import { RunOutcome, ShellPhase } from '../ModuleShell';
import {
  computeCircuitTerrainHeight,
  createArmcoTextures,
  createAsphaltTextures,
  createBannerTexture,
  createBoostPadTexture,
  createBroadcastHelicopter,
  createCheckeredLineTexture,
  createChevronSignTexture,
  createCrowdTextures,
  createCurvedPaddockComplex,
  createCurvedStartArch,
  createDetailedGrandstand,
  createFacadeTextures,
  createFormulaCarGroup,
  createGrassTextures,
  createGravelTextures,
  createKerbTextures,
  createOrganicLakeGroup,
  createSignTexture,
  createSoftCloudTexture,
  createTubularSectorArch,
  createUndulatingCircuitTerrain,
} from './apexCircuitAssets';

interface ApexCircuitCanvasProps {
  phase: ShellPhase;
  runId: number;
  touchControls: boolean;
  onSessionEnd: (outcome: RunOutcome) => void;
}

const S = 0.2; // 1900x1300 world -> 380m x 260m Grand Prix circuit
const MAX_SPARKS = 140;
const MAX_SKIDS = 240;

const _dummy = new THREE.Object3D();
const _camTarget = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _sparkColor = new THREE.Color();
const _treeColor = new THREE.Color();

function toWorldX(x: number): number {
  return (x - WORLD_WIDTH * 0.5) * S;
}

function toWorldZ(y: number): number {
  return (y - WORLD_HEIGHT * 0.5) * S;
}

function toTrackPxX(wx: number): number {
  return wx / S + WORLD_WIDTH * 0.5;
}

function toTrackPxY(wz: number): number {
  return wz / S + WORLD_HEIGHT * 0.5;
}

function isPitWallSegment(idx: number): boolean {
  const pt = TRACK_POINTS[idx % TRACK_POINTS.length];
  return pt.y > 1035 && pt.x > 520 && pt.x < 1185;
}

const SEG_WORLD_LEN = (TRACK_LENGTH * S) / TRACK_POINTS.length;

function getTrackSlopeAngle(segFloat: number): number {
  const eBack = getTrackElevationAtIndex(segFloat - 1.5);
  const eFwd = getTrackElevationAtIndex(segFloat + 1.5);
  return Math.atan2(eFwd - eBack, SEG_WORLD_LEN * 3);
}

function buildTrackRibbonGeometry(halfWidthWorld: number, yOffset: number, uvScale = 0.085): THREE.BufferGeometry {
  const n = TRACK_POINTS.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const idx = i % n;
    const prev = TRACK_POINTS[(idx - 1 + n) % n];
    const curr = TRACK_POINTS[idx];
    const next = TRACK_POINTS[(idx + 1) % n];
    const tx = next.x - prev.x;
    const tz = next.y - prev.y;
    const len = Math.hypot(tx, tz) || 1;
    const nx = -tz / len;
    const nz = tx / len;

    const cx = toWorldX(curr.x);
    const cz = toWorldZ(curr.y);
    const elev = getTrackElevationAtIndex(idx);

    positions.push(cx - nx * halfWidthWorld, elev + yOffset, cz - nz * halfWidthWorld);
    positions.push(cx + nx * halfWidthWorld, elev + yOffset, cz + nz * halfWidthWorld);

    const v = i * uvScale;
    uvs.push(0, v, 1, v);

    if (i < n) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildBarrierWallGeometry(
  offsetFromCenter: number,
  height: number,
  yBase = 0,
  skipPitInner = false
): THREE.BufferGeometry {
  const n = TRACK_POINTS.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const sign = offsetFromCenter >= 0 ? 1 : -1;

  for (let i = 0; i <= n; i++) {
    const idx = i % n;
    const prev = TRACK_POINTS[(idx - 1 + n) % n];
    const curr = TRACK_POINTS[idx];
    const next = TRACK_POINTS[(idx + 1) % n];
    const tx = next.x - prev.x;
    const tz = next.y - prev.y;
    const len = Math.hypot(tx, tz) || 1;
    const nx = -tz / len;
    const nz = tx / len;

    const wx = toWorldX(curr.x) + nx * offsetFromCenter;
    const wz = toWorldZ(curr.y) + nz * offsetFromCenter;
    const elev = getTrackElevationAtIndex(idx);

    positions.push(wx, elev + yBase, wz);
    positions.push(wx, elev + yBase + height, wz);
    uvs.push(i * 0.22, 0, i * 0.22, 1);

    if (i < n) {
      if (skipPitInner && isPitWallSegment(i) && isPitWallSegment(i + 1)) {
        continue;
      }
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      if (sign > 0) {
        indices.push(a, b, c, b, d, c);
      } else {
        indices.push(a, c, b, b, c, d);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function ApexCircuitCanvas({ phase, runId, touchControls: showTouch, onSessionEnd }: ApexCircuitCanvasProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const minimapCanvasRef = useRef<HTMLCanvasElement>(null);

  const posRef = useRef<HTMLSpanElement>(null);
  const lapRef = useRef<HTMLSpanElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);
  const bestLapRef = useRef<HTMLSpanElement>(null);
  const speedRef = useRef<HTMLSpanElement>(null);
  const boostBarRef = useRef<HTMLDivElement>(null);
  const driftBarRef = useRef<HTMLDivElement>(null);
  const driftLabelRef = useRef<HTMLSpanElement>(null);
  const deltaRef = useRef<HTMLSpanElement>(null);
  const sectorRef = useRef<HTMLSpanElement>(null);
  const raceStatusRef = useRef<HTMLSpanElement>(null);
  const bannerRef = useRef<HTMLDivElement>(null);
  const bannerTimerRef = useRef(0);

  const phaseRef = useRef<ShellPhase>(phase);
  phaseRef.current = phase;

  const onSessionEndRef = useRef(onSessionEnd);
  onSessionEndRef.current = onSessionEnd;

  const [trackPack, setTrackPack] = useState<ApexTrackPackId>('grand-prix-day');
  const [nightUnlocked, setNightUnlocked] = useState(() => loadProgression().xp >= APEX_NIGHT_UNLOCK_PTS);
  const trackPackRef = useRef<ApexTrackPackId>('grand-prix-day');
  trackPackRef.current = trackPack;
  const applyLightingRef = useRef<((pack: ApexTrackPackId) => void) | null>(null);

  useEffect(() => {
    const unsub = subscribeProgression((p) => {
      const unlocked = p.xp >= APEX_NIGHT_UNLOCK_PTS;
      setNightUnlocked(unlocked);
      if (!unlocked && trackPackRef.current === 'grand-prix-night') {
        setTrackPack('grand-prix-day');
      }
    });
    return () => unsub();
  }, []);

  const stateRef = useRef<ApexCircuitState>(createApexCircuitState('grand-prix-day'));
  const keysRef = useRef<Set<string>>(new Set());
  const touchInputRef = useRef({
    left: false,
    right: false,
    gas: false,
    brake: false,
    boost: false,
  });
  const [activeTouch, setActiveTouch] = useState({
    left: false,
    right: false,
    gas: false,
    brake: false,
    boost: false,
  });
  const reportedFinishRef = useRef(false);

  const clearAllTouch = () => {
    touchInputRef.current = { left: false, right: false, gas: false, brake: false, boost: false };
    setActiveTouch({ left: false, right: false, gas: false, brake: false, boost: false });
  };

  const setTouchControl = (key: keyof typeof touchInputRef.current, down: boolean) => {
    if (touchInputRef.current[key] === down) return;
    touchInputRef.current[key] = down;
    setActiveTouch((prev) => ({ ...prev, [key]: down }));
  };

  useEffect(() => {
    stateRef.current = createApexCircuitState(trackPackRef.current);
    applyLightingRef.current?.(trackPackRef.current);
    reportedFinishRef.current = false;
    keysRef.current.clear();
    clearAllTouch();
  }, [runId, trackPack]);

  useEffect(() => {
    if (phase !== 'active') {
      keysRef.current.clear();
      clearAllTouch();
    }
  }, [phase]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const studio = createStudioScene(mount, {
      backgroundColor: 0x67b5f8,
      fogColor: 0xaad4f5,
      fogNear: 245,
      fogFar: 690,
      exposure: 0.94,
      envTheme: 'coastal',
      bloom: { strength: 0.28, radius: 0.36, threshold: 0.92 },
    });
    const { scene, renderer, maxAnisotropy } = studio;

    const camera = new THREE.PerspectiveCamera(
      56,
      Math.max(1, mount.clientWidth) / Math.max(1, mount.clientHeight),
      0.5,
      1600
    );

    // Physical Atmospheric Sky Dome
    const sky = new Sky();
    sky.scale.setScalar(1380);
    const skyUniforms = sky.material.uniforms;
    skyUniforms.turbidity.value = 1.45;
    skyUniforms.rayleigh.value = 0.72;
    skyUniforms.mieCoefficient.value = 0.0022;
    skyUniforms.mieDirectionalG.value = 0.76;
    const sunPhi = THREE.MathUtils.degToRad(90 - 46);
    const sunTheta = THREE.MathUtils.degToRad(142);
    const sunDir = new THREE.Vector3().setFromSphericalCoords(1, sunPhi, sunTheta);
    skyUniforms.sunPosition.value.copy(sunDir);
    scene.add(sky);

    // Rich Midnight Indigo Night Sky Dome + subtle starfield (replaces pitch-black Sky shader at night)
    const nightDomeGeo = new THREE.SphereGeometry(1260, 32, 20);
    const nightDomeMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        topColor: { value: new THREE.Color(0x060c1f) },
        midColor: { value: new THREE.Color(0x102042) },
        horizonColor: { value: new THREE.Color(0x1f355e) },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 midColor;
        uniform vec3 horizonColor;
        varying vec3 vWorldPos;
        void main() {
          float h = clamp(normalize(vWorldPos).y, 0.0, 1.0);
          vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.24, h));
          col = mix(col, topColor, smoothstep(0.24, 0.78, h));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const nightDome = new THREE.Mesh(nightDomeGeo, nightDomeMat);
    nightDome.visible = false;
    scene.add(nightDome);

    const starCount = 260;
    const starPositions = new Float32Array(starCount * 3);
    const hash = (n: number) => {
      const x = Math.sin(n) * 43758.5453;
      return x - Math.floor(x);
    };
    for (let i = 0; i < starCount; i++) {
      const a = hash(i * 12.9898 + 1.23) * Math.PI * 2;
      const elev = 0.08 + Math.pow(hash(i * 78.233 + 4.56), 0.7) * 0.78;
      const r = 1180;
      starPositions[i * 3] = Math.cos(a) * Math.cos(elev) * r;
      starPositions[i * 3 + 1] = Math.sin(elev) * r;
      starPositions[i * 3 + 2] = Math.sin(a) * Math.cos(elev) * r;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    const starMat = new THREE.PointsMaterial({
      color: 0xdbeafe,
      size: 2.6,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      fog: false,
    });
    const nightStars = new THREE.Points(starGeo, starMat);
    nightStars.visible = false;
    scene.add(nightStars);

    let cloudMatRef: THREE.SpriteMaterial | null = null;
    let kerbMatRef: THREE.MeshStandardMaterial | null = null;
    let playerHeadlightMatRef: THREE.MeshBasicMaterial | null = null;
    let playerHeadlightPointRef: THREE.PointLight | null = null;
    const rivalHeadlightMats: THREE.MeshBasicMaterial[] = [];

    // Warm crisp afternoon sun + cool vibrant hemisphere sky fill
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x265934, 0.98);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff4de, 2.3);
    sun.position.copy(sunDir).multiplyScalar(140);
    sun.castShadow = !studio.isSoftwareGl;
    sun.shadow.mapSize.set(1024, 1024);
    const d = 115;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 340;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.025;
    scene.add(sun);
    scene.add(sun.target);

    // Grand Prix Night stadium floodlights (toggled live when Night GP pack is selected)
    const nightFloods: THREE.PointLight[] = [];
    const floodSpots: [number, number][] = [
      [880, 1080],
      [1580, 960],
      [1480, 320],
      [960, 175],
      [250, 480],
      [340, 1020],
    ];
    for (const [fx, fy] of floodSpots) {
      const fl = new THREE.PointLight(0xe0f2fe, 0, 165, 1.45);
      fl.position.set(toWorldX(fx), 34, toWorldZ(fy));
      scene.add(fl);
      nightFloods.push(fl);
    }

    const applyPackLighting = (pack: ApexTrackPackId) => {
      const isNight = pack === 'grand-prix-night';
      scene.background = new THREE.Color(isNight ? 0x0b1630 : 0x67b5f8);
      sky.visible = !isNight;
      nightDome.visible = isNight;
      nightStars.visible = isNight;
      if (scene.fog instanceof THREE.Fog) {
        scene.fog.color.setHex(isNight ? 0x162647 : 0xaad4f5);
      }
      if (!isNight) {
        skyUniforms.turbidity.value = 1.45;
        skyUniforms.rayleigh.value = 0.72;
        const phi = THREE.MathUtils.degToRad(90 - 46);
        const theta = THREE.MathUtils.degToRad(142);
        const dir = new THREE.Vector3().setFromSphericalCoords(1, phi, theta);
        skyUniforms.sunPosition.value.copy(dir);
      }
      if (cloudMatRef) {
        cloudMatRef.color.setHex(isNight ? 0x2c3f63 : 0xffffff);
        cloudMatRef.opacity = isNight ? 0.24 : 0.8;
      }
      hemi.color.setHex(isNight ? 0x3b5998 : 0xdbeafe);
      hemi.groundColor.setHex(isNight ? 0x060b18 : 0x265934);
      hemi.intensity = isNight ? 0.2 : 0.98;
      sun.color.setHex(isNight ? 0x60a5fa : 0xfff4de);
      sun.intensity = isNight ? 0.22 : 2.3;
      renderer.toneMappingExposure = isNight ? 0.8 : 0.94;
      for (const fl of nightFloods) {
        fl.intensity = isNight ? 480 : 0;
        fl.distance = 128;
        fl.decay = 1.75;
      }
      if (kerbMatRef) {
        kerbMatRef.emissive.setHex(isNight ? 0xef4444 : 0x000000);
        kerbMatRef.emissiveIntensity = isNight ? 0.45 : 0;
      }
      if (playerHeadlightMatRef) {
        playerHeadlightMatRef.opacity = isNight ? 0.34 : 0;
      }
      if (playerHeadlightPointRef) {
        playerHeadlightPointRef.intensity = isNight ? 185 : 0;
      }
      for (const rhm of rivalHeadlightMats) {
        rhm.opacity = isNight ? 0.24 : 0;
      }
    };
    applyLightingRef.current = applyPackLighting;
    applyPackLighting(trackPackRef.current);

    // Continuous Seamless Valley Floor -> Undulating Emerald Hills -> Mountain Ridges
    const lakeWorldX = toWorldX(890);
    const lakeWorldZ = toWorldZ(560);
    const sampleTerrainAtWorld = (wx: number, wz: number) => {
      const smp = findNearestTrackSample(toTrackPxX(wx), toTrackPxY(wz));
      return { dist: smp.dist, elevation: smp.elevation };
    };
    const groundHeightAt = (wx: number, wz: number) => {
      const smp = sampleTerrainAtWorld(wx, wz);
      return computeCircuitTerrainHeight(wx, wz, smp.dist, smp.elevation, TRACK_HALF_WIDTH, lakeWorldX, lakeWorldZ);
    };

    const grassTex = createGrassTextures(maxAnisotropy);
    const terrain = createUndulatingCircuitTerrain(
      sampleTerrainAtWorld,
      TRACK_HALF_WIDTH,
      grassTex,
      lakeWorldX,
      lakeWorldZ
    );
    scene.add(terrain);

    // Distant 360° Alpine Horizon Range fading smoothly into coastal atmospheric fog
    scene.add(
      createMountainRing({
        innerRadius: 340,
        outerRadius: 680,
        height: 92,
        seed: 5.4,
        baseColor: 0x2f5348,
        midColor: 0x5c7285,
        peakColor: 0xf1f5f9,
        snowLine: 0.56,
      })
    );

    // Silky-Smooth 576-Sample 3D Elevated Track Ribbons (Gravel -> Green Apron -> FIA Kerbs -> Racing Tarmac)
    const gravelTex = createGravelTextures(maxAnisotropy);
    const gravelRibbon = new THREE.Mesh(
      buildTrackRibbonGeometry((TRACK_HALF_WIDTH + 49) * S, 0.022, 0.14),
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: gravelTex.map,
        bumpMap: gravelTex.bumpMap,
        bumpScale: 0.1,
        roughness: 0.94,
      })
    );
    gravelRibbon.receiveShadow = true;
    scene.add(gravelRibbon);

    const apronRibbon = new THREE.Mesh(
      buildTrackRibbonGeometry((TRACK_HALF_WIDTH + 22) * S, 0.044, 0.12),
      new THREE.MeshStandardMaterial({ color: 0x16803d, roughness: 0.84 })
    );
    apronRibbon.receiveShadow = true;
    scene.add(apronRibbon);

    const kerbTex = createKerbTextures(maxAnisotropy);
    const kerbMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: kerbTex.map,
      emissiveMap: kerbTex.map,
      emissive: trackPackRef.current === 'grand-prix-night' ? 0xef4444 : 0x000000,
      emissiveIntensity: trackPackRef.current === 'grand-prix-night' ? 0.32 : 0,
      bumpMap: kerbTex.bumpMap,
      bumpScale: 0.18,
      roughness: 0.58,
    });
    kerbMatRef = kerbMat;
    const kerbRibbon = new THREE.Mesh(
      buildTrackRibbonGeometry((TRACK_HALF_WIDTH + 11) * S, 0.066, 0.35),
      kerbMat
    );
    kerbRibbon.receiveShadow = true;
    scene.add(kerbRibbon);

    const asphaltTex = createAsphaltTextures(maxAnisotropy);
    const asphaltRibbon = new THREE.Mesh(
      buildTrackRibbonGeometry(TRACK_HALF_WIDTH * S, 0.09, 0.085),
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: asphaltTex.map,
        normalMap: asphaltTex.normalMap,
        normalScale: new THREE.Vector2(0.22, 0.22),
        bumpMap: asphaltTex.bumpMap,
        bumpScale: 0.02,
        roughnessMap: asphaltTex.roughnessMap,
        roughness: 0.9,
        metalness: 0.02,
      })
    );
    asphaltRibbon.receiveShadow = true;
    scene.add(asphaltRibbon);

    // Low Sleek SAFER / Armco Steel Guardrails (open sightlines to rolling hills & sky)
    const armcoTex = createArmcoTextures(maxAnisotropy);
    const barrierMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: armcoTex.map,
      bumpMap: armcoTex.bumpMap,
      bumpScale: 0.12,
      roughness: 0.36,
      metalness: 0.42,
      side: THREE.DoubleSide,
    });
    const barrierDist = (TRACK_HALF_WIDTH + 52) * S;
    const outerWall = new THREE.Mesh(buildBarrierWallGeometry(barrierDist, 0.85), barrierMat);
    const innerWall = new THREE.Mesh(buildBarrierWallGeometry(-barrierDist, 0.85, 0, true), barrierMat);
    scene.add(outerWall, innerWall);

    // Cylindrical Steel Rail Posts along Track Elevation
    const postGeo = new THREE.CylinderGeometry(0.12, 0.16, 0.96, 8);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.34, metalness: 0.76 });
    const railPosts = new THREE.InstancedMesh(postGeo, postMat, TRACK_POINTS.length * 2);
    let postIdx = 0;
    const postDist = (TRACK_HALF_WIDTH + 53.2) * S;
    for (let i = 0; i < TRACK_POINTS.length; i += 2) {
      const a = TRACK_POINTS[i];
      const b = TRACK_POINTS[(i + 1) % TRACK_POINTS.length];
      const tx = b.x - a.x;
      const tz = b.y - a.y;
      const len = Math.hypot(tx, tz) || 1;
      const nx = -tz / len;
      const nz = tx / len;
      const cx = toWorldX(a.x);
      const cz = toWorldZ(a.y);
      const elev = getTrackElevationAtIndex(i);

      for (const side of [-1, 1]) {
        if (side === -1 && isPitWallSegment(i)) continue;
        _dummy.position.set(cx + nx * postDist * side, elev + 0.46, cz + nz * postDist * side);
        _dummy.rotation.set(0, -Math.atan2(tz, tx), 0);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        railPosts.setMatrixAt(postIdx++, _dummy.matrix);
      }
    }
    railPosts.count = postIdx;
    railPosts.instanceMatrix.needsUpdate = true;
    railPosts.computeBoundingSphere();
    scene.add(railPosts);

    // Rounded Corner Tire Barrier Cushions + High-Speed Chevron Arrow Corner Guides
    const tireBarrierCoords: number[] = [72, 136, 204, 280, 412, 480];
    const tireStackGeo = new THREE.CylinderGeometry(0.95, 0.98, 1.38, 18);
    const tireStackMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78 });
    const tireStacks = new THREE.InstancedMesh(tireStackGeo, tireStackMat, tireBarrierCoords.length * 6);
    let tsIdx = 0;
    for (const seg of tireBarrierCoords) {
      const a = TRACK_POINTS[seg % TRACK_POINTS.length];
      const b = TRACK_POINTS[(seg + 1) % TRACK_POINTS.length];
      const tx = b.x - a.x;
      const tz = b.y - a.y;
      const len = Math.hypot(tx, tz) || 1;
      const nx = -tz / len;
      const nz = tx / len;
      const ux = tx / len;
      const uz = tz / len;
      const baseX = toWorldX(a.x) + nx * (TRACK_HALF_WIDTH + 42) * S;
      const baseZ = toWorldZ(a.y) + nz * (TRACK_HALF_WIDTH + 42) * S;
      const elev = getTrackElevationAtIndex(seg);
      for (let k = 0; k < 6; k++) {
        _dummy.position.set(baseX + ux * (k - 2.5) * 2.05, elev + 0.69, baseZ + uz * (k - 2.5) * 2.05);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.setScalar(1);
        _dummy.updateMatrix();
        tireStacks.setMatrixAt(tsIdx, _dummy.matrix);
        tireStacks.setColorAt(tsIdx, _sparkColor.setHex(k % 2 === 0 ? 0xef4444 : 0xf8fafc));
        tsIdx++;
      }
    }
    tireStacks.instanceMatrix.needsUpdate = true;
    if (tireStacks.instanceColor) tireStacks.instanceColor.needsUpdate = true;
    tireStacks.computeBoundingSphere();
    scene.add(tireStacks);

    const chevronTex = createChevronSignTexture(maxAnisotropy);
    const chevronMat = new THREE.MeshBasicMaterial({ map: chevronTex });
    const chevronPostMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.38, metalness: 0.7 });
    const cornerGuides: [number, number][] = [
      [56, 1],
      [148, 1],
      [212, -1],
      [288, 1],
      [424, -1],
      [490, 1],
    ];
    for (const [seg, side] of cornerGuides) {
      for (let k = 0; k < 3; k++) {
        const sIdx = (seg + k * 7) % TRACK_POINTS.length;
        const a = TRACK_POINTS[sIdx];
        const b = TRACK_POINTS[(sIdx + 1) % TRACK_POINTS.length];
        const tx = b.x - a.x;
        const tz = b.y - a.y;
        const len = Math.hypot(tx, tz) || 1;
        const nx = -tz / len;
        const nz = tx / len;
        const signGrp = new THREE.Group();
        signGrp.position.set(
          toWorldX(a.x) + nx * side * (TRACK_HALF_WIDTH + 54) * S,
          getTrackElevationAtIndex(sIdx),
          toWorldZ(a.y) + nz * side * (TRACK_HALF_WIDTH + 54) * S
        );
        signGrp.rotation.y = -Math.atan2(tz, tx) + (side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 2.8, 8), chevronPostMat);
        pole.position.y = 1.4;
        const panel = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 2.2), chevronMat);
        panel.position.y = 2.6;
        signGrp.add(pole, panel);
        scene.add(signGrp);
      }
    }

    const facadeTex = createFacadeTextures(maxAnisotropy);
    const crowdTex = createCrowdTextures(maxAnisotropy);

    // Aerodynamic Curved-Roof Paddock Pavilion, Pit Lane & Lathe Race Control Tower
    scene.add(createCurvedPaddockComplex(toWorldX, toWorldZ, asphaltTex, facadeTex));

    // Sleek Curved Tubular Start/Finish Arch + Checkered Strip + U-Bracket Starting Grid
    const checkerTex = createCheckeredLineTexture(maxAnisotropy);
    const startBannerTex = createBannerTexture('APEX CIRCUIT · START / FINISH', '#F97316', '#0F172A', maxAnisotropy);
    {
      const startPt = TRACK_POINTS[0];
      const startAng = getTrackTangent(0);
      const startArch = createCurvedStartArch(TRACK_HALF_WIDTH * S + 1.8, startBannerTex, checkerTex);
      startArch.position.set(toWorldX(startPt.x), getTrackElevationAtIndex(0), toWorldZ(startPt.y));
      startArch.rotation.y = -startAng;
      scene.add(startArch);

      // Sculpted Cylindrical Timing Scoring Tower near Turn 1
      const pylonGroup = new THREE.Group();
      const pWx = toWorldX(1390);
      const pWz = toWorldZ(1170);
      pylonGroup.position.set(pWx, groundHeightAt(pWx, pWz), pWz);
      const pylonBody = new THREE.Mesh(
        new THREE.CylinderGeometry(1.75, 2.15, 22, 20),
        new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.36, metalness: 0.55 })
      );
      pylonBody.position.y = 11;
      pylonBody.castShadow = true;
      const pylonCrown = new THREE.Mesh(
        new THREE.SphereGeometry(2.2, 20, 14),
        new THREE.MeshStandardMaterial({ color: 0xf97316, emissive: 0xea580c, emissiveIntensity: 0.4 })
      );
      pylonCrown.position.y = 22.4;
      pylonGroup.add(pylonBody, pylonCrown);
      for (let row = 0; row < 5; row++) {
        const led = new THREE.Mesh(
          new THREE.TorusGeometry(1.88, 0.24, 8, 24),
          new THREE.MeshBasicMaterial({ color: row === 0 ? 0xfbbf24 : row % 2 === 0 ? 0x38bdf8 : 0x10b981 })
        );
        led.rotation.x = Math.PI * 0.5;
        led.position.y = 17.5 - row * 2.5;
        pylonGroup.add(led);
      }
      scene.add(pylonGroup);
    }

    // Curved Tubular Steel Sector Sponsor Arches Seated on Track Elevation
    const s2BannerTex = createBannerTexture('SECTOR 2 · TURBO', '#38BDF8', '#0F172A', maxAnisotropy);
    const s3BannerTex = createBannerTexture('SECTOR 3 · FINAL LAP', '#10B981', '#0F172A', maxAnisotropy);
    const bridgeConfigs: { seg: number; tex: THREE.CanvasTexture; color: number }[] = [
      { seg: CHECKPOINT_SEGMENTS[0], tex: s2BannerTex, color: 0x0ea5e9 },
      { seg: CHECKPOINT_SEGMENTS[2], tex: s3BannerTex, color: 0x10b981 },
    ];
    for (const bc of bridgeConfigs) {
      const pt = TRACK_POINTS[bc.seg];
      const ang = getTrackTangent(bc.seg);
      const arch = createTubularSectorArch(TRACK_HALF_WIDTH * S + 1.6, bc.tex, bc.color);
      arch.position.set(toWorldX(pt.x), getTrackElevationAtIndex(bc.seg) - 0.15, toWorldZ(pt.y));
      arch.rotation.y = -ang;
      scene.add(arch);
    }

    // 3 Curved Gull-Wing Stadium Grandstands set cleanly off the circuit
    const mainStand = createDetailedGrandstand(86, crowdTex.map, crowdTex.bumpMap, facadeTex, 0xf97316);
    mainStand.position.set(toWorldX(860), 0, toWorldZ(1262));
    scene.add(mainStand);

    const eastStand = createDetailedGrandstand(54, crowdTex.map, crowdTex.bumpMap, facadeTex, 0x0ea5e9);
    const esX = toWorldX(1830);
    const esZ = toWorldZ(790);
    eastStand.position.set(esX, groundHeightAt(esX, esZ), esZ);
    eastStand.rotation.y = Math.PI * 0.5;
    scene.add(eastStand);

    const northStand = createDetailedGrandstand(66, crowdTex.map, crowdTex.bumpMap, facadeTex, 0x10b981);
    const nsX = toWorldX(790);
    const nsZ = toWorldZ(35);
    northStand.position.set(nsX, groundHeightAt(nsX, nsZ), nsZ);
    northStand.rotation.y = Math.PI;
    scene.add(northStand);

    // Braking Distance Marker Boards (150, 100, 50) seated at track elevation
    const signTextures = [
      createSignTexture('150', maxAnisotropy),
      createSignTexture('100', maxAnisotropy),
      createSignTexture('50', maxAnisotropy),
    ];
    const signPostMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.42, metalness: 0.65 });
    for (const baseSeg of [44, 212, 448]) {
      signTextures.forEach((stex, idx) => {
        const seg = (baseSeg + idx * 8) % TRACK_POINTS.length;
        const a = TRACK_POINTS[seg];
        const b = TRACK_POINTS[(seg + 1) % TRACK_POINTS.length];
        const tx = b.x - a.x;
        const tz = b.y - a.y;
        const len = Math.hypot(tx, tz) || 1;
        const nx = -tz / len;
        const nz = tx / len;
        const sg = new THREE.Group();
        sg.position.set(
          toWorldX(a.x) + nx * (TRACK_HALF_WIDTH + 30) * S,
          getTrackElevationAtIndex(seg),
          toWorldZ(a.y) + nz * (TRACK_HALF_WIDTH + 30) * S
        );
        sg.rotation.y = -Math.atan2(tz, tx) - Math.PI * 0.5;
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 2.9, 8), signPostMat);
        pole.position.y = 1.45;
        const board = new THREE.Mesh(
          new THREE.PlaneGeometry(2.5, 2.1),
          new THREE.MeshStandardMaterial({ map: stex, roughness: 0.4, side: THREE.DoubleSide })
        );
        board.position.y = 2.65;
        sg.add(pole, board);
        scene.add(sg);
      });
    }

    // Trackside Marshal Flag Towers + Stadium Light Masts Seated Flush on Terrain
    const marshalSegs = [68, 144, 228, 304, 380, 464, 532];
    const boothWallMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.52 });
    const boothRoofMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.34 });
    const flagLightMat = new THREE.MeshBasicMaterial({ color: 0x10b981 });
    for (const seg of marshalSegs) {
      const a = TRACK_POINTS[seg % TRACK_POINTS.length];
      const b = TRACK_POINTS[(seg + 1) % TRACK_POINTS.length];
      const tx = b.x - a.x;
      const tz = b.y - a.y;
      const len = Math.hypot(tx, tz) || 1;
      const nx = -tz / len;
      const nz = tx / len;
      const bx = toWorldX(a.x) - nx * (TRACK_HALF_WIDTH + 64) * S;
      const bz = toWorldZ(a.y) - nz * (TRACK_HALF_WIDTH + 64) * S;
      const booth = new THREE.Group();
      booth.position.set(bx, Math.max(0, groundHeightAt(bx, bz)), bz);
      booth.rotation.y = -Math.atan2(tz, tx);
      const cabin = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.9, 3.4, 16), boothWallMat);
      cabin.position.y = 1.7;
      cabin.castShadow = true;
      const cap = new THREE.Mesh(new THREE.SphereGeometry(2.2, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), boothRoofMat);
      cap.position.y = 3.35;
      const signalLight = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.55, 4, 10), flagLightMat);
      signalLight.position.set(0, 4.65, 0);
      booth.add(cabin, cap, signalLight);
      scene.add(booth);
    }

    const floodTowerCoords: [number, number][] = [
      [500, 1210],
      [1260, 1210],
      [1780, 1060],
      [1780, 460],
      [1420, 40],
      [540, 40],
      [90, 380],
      [90, 960],
    ];
    const mastMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.35, metalness: 0.76 });
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xfef9c3 });
    for (const [fx, fz] of floodTowerCoords) {
      const twx = toWorldX(fx);
      const twz = toWorldZ(fz);
      const tower = new THREE.Group();
      tower.position.set(twx, groundHeightAt(twx, twz), twz);
      tower.lookAt(0, 0, 0);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.68, 22, 12), mastMat);
      mast.position.y = 11;
      const haloRing = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.32, 8, 20), mastMat);
      haloRing.position.set(0, 22.2, 0.5);
      haloRing.rotation.x = 0.45;
      const lightDisk = new THREE.Mesh(new THREE.CircleGeometry(2.1, 20), lampMat);
      lightDisk.position.set(0, 22.2, 0.65);
      lightDisk.rotation.x = 0.45;
      tower.add(mast, haloRing, lightDisk);
      scene.add(tower);
    }

    // Organic Kidney Lagoon + Lakeside Curved Hospitality Dome Lounges
    const { group: lakeGroup, waterMat: lakeWaterMat } = createOrganicLakeGroup(lakeWorldX, lakeWorldZ);
    scene.add(lakeGroup);

    const chaletGlassMat = new THREE.MeshPhysicalMaterial({ color: 0x0c4a6e, roughness: 0.08, clearcoat: 1.0 });
    const chaletRoofMat = new THREE.MeshPhysicalMaterial({ color: 0x0ea5e9, roughness: 0.25, clearcoat: 0.7 });
    const chaletBaseMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 });
    for (const [hx, hz] of [
      [780, 745],
      [1020, 405],
    ] as [number, number][]) {
      const lwx = toWorldX(hx);
      const lwz = toWorldZ(hz);
      const lounge = new THREE.Group();
      lounge.position.set(lwx, Math.max(0, groundHeightAt(lwx, lwz)), lwz);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(6.8, 7.2, 1.4, 24), chaletBaseMat);
      base.position.y = 0.7;
      const glassRotunda = new THREE.Mesh(new THREE.CylinderGeometry(6.2, 6.2, 2.8, 24), chaletGlassMat);
      glassRotunda.position.y = 2.6;
      const domeRoof = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 8.6, 1.2, 24), chaletRoofMat);
      domeRoof.position.y = 4.4;
      domeRoof.castShadow = true;
      lounge.add(base, glassRotunda, domeRoof);
      scene.add(lounge);
    }

    // Soft Painted Wispy Sky Cloud Sprites (Zero 3D snowball blobs!)
    const cloudGroup = new THREE.Group();
    const softCloudTex = createSoftCloudTexture();
    const cloudSpriteMat = new THREE.SpriteMaterial({
      map: softCloudTex,
      color: trackPackRef.current === 'grand-prix-night' ? 0x2c3f63 : 0xffffff,
      transparent: true,
      opacity: trackPackRef.current === 'grand-prix-night' ? 0.24 : 0.8,
      depthWrite: false,
      fog: false,
    });
    cloudMatRef = cloudSpriteMat;
    for (let c = 0; c < 18; c++) {
      const sp = new THREE.Sprite(cloudSpriteMat);
      const ang = (c / 18) * Math.PI * 2;
      const rad = 310 + (c % 3) * 60;
      const sc = 78 + (c % 4) * 18;
      sp.position.set(Math.cos(ang) * rad * 1.22, 82 + (c % 4) * 14, Math.sin(ang) * rad * 0.94);
      sp.scale.set(sc * 1.9, sc * 0.85, 1);
      cloudGroup.add(sp);
    }
    scene.add(cloudGroup);

    // Lush Organic Multi-Lobe Sphere Foliage Broadleaf & Rounded Cypress Trees Seated on Hills
    const treePlacements: { wx: number; wz: number; scale: number; cypress: boolean }[] = [];
    for (let i = 0; i < 380 && treePlacements.length < 220; i++) {
      const rx = 60 + ((i * 293) % (WORLD_WIDTH - 120));
      const ry = 40 + ((i * 419) % (WORLD_HEIGHT - 80));
      if (rx > 480 && rx < 1230 && ry > 830 && ry < 1280) continue;
      if (Math.hypot(rx - 890, ry - 560) < 175) continue;
      if (Math.hypot(rx - 780, ry - 745) < 75 || Math.hypot(rx - 1020, ry - 405) < 75) continue;
      const nearest = findNearestTrackSample(rx, ry);
      if (nearest.dist > TRACK_HALF_WIDTH + 92) {
        treePlacements.push({
          wx: toWorldX(rx),
          wz: toWorldZ(ry),
          scale: 0.8 + ((i * 19) % 45) / 100,
          cypress: i % 3 === 0,
        });
      }
    }
    for (let i = 0; i < 110; i++) {
      const ang = (i / 110) * Math.PI * 2;
      const rad = 185 + ((i * 41) % 68);
      treePlacements.push({
        wx: Math.cos(ang) * rad * 1.28,
        wz: Math.sin(ang) * rad * 0.92,
        scale: 0.9 + ((i * 23) % 45) / 100,
        cypress: i % 3 === 0,
      });
    }

    const cypressTrees = treePlacements.filter((t) => t.cypress);
    const broadTrees = treePlacements.filter((t) => !t.cypress);

    const trunkGeo = new THREE.CylinderGeometry(0.42, 0.78, 4.2, 10);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b472e, roughness: 0.9 });
    const allTrunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treePlacements.length);

    const foliageMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.76 });
    const cypressCrownGeo = new THREE.SphereGeometry(2.1, 14, 12);
    const cypressTier1 = new THREE.InstancedMesh(cypressCrownGeo, foliageMat, Math.max(1, cypressTrees.length));
    const cypressTier2 = new THREE.InstancedMesh(cypressCrownGeo, foliageMat, Math.max(1, cypressTrees.length));
    cypressTier1.castShadow = !studio.isSoftwareGl;

    const broadCrownGeo = new THREE.SphereGeometry(2.75, 16, 12);
    const broadCrownMesh = new THREE.InstancedMesh(broadCrownGeo, foliageMat, Math.max(1, broadTrees.length * 3));
    broadCrownMesh.castShadow = !studio.isSoftwareGl;

    let trIdx = 0;
    cypressTrees.forEach((tp, idx) => {
      const baseH = groundHeightAt(tp.wx, tp.wz);
      _dummy.position.set(tp.wx, baseH + 2.0 * tp.scale, tp.wz);
      _dummy.rotation.set(0, idx * 0.7, 0);
      _dummy.scale.setScalar(tp.scale);
      _dummy.updateMatrix();
      allTrunks.setMatrixAt(trIdx++, _dummy.matrix);

      _dummy.position.set(tp.wx, baseH + 6.4 * tp.scale, tp.wz);
      _dummy.scale.set(tp.scale * 1.05, tp.scale * 1.95, tp.scale * 1.05);
      _dummy.updateMatrix();
      cypressTier1.setMatrixAt(idx, _dummy.matrix);
      cypressTier1.setColorAt(idx, _treeColor.setHex(idx % 2 === 0 ? 0x22643a : 0x2c7a47));

      _dummy.position.set(tp.wx, baseH + 10.1 * tp.scale, tp.wz);
      _dummy.scale.set(tp.scale * 0.72, tp.scale * 1.45, tp.scale * 0.72);
      _dummy.updateMatrix();
      cypressTier2.setMatrixAt(idx, _dummy.matrix);
      cypressTier2.setColorAt(idx, _treeColor.setHex(idx % 2 === 0 ? 0x2e7d4b : 0x399159));
    });

    let bcIdx = 0;
    const lobeOffsets: [number, number, number, number][] = [
      [0, 6.0, 0, 1.15],
      [1.45, 5.0, 0.85, 0.88],
      [-1.35, 5.2, -0.75, 0.92],
    ];
    broadTrees.forEach((tp, idx) => {
      const baseH = groundHeightAt(tp.wx, tp.wz);
      _dummy.position.set(tp.wx, baseH + 2.0 * tp.scale, tp.wz);
      _dummy.rotation.set(0, idx * 1.1, 0);
      _dummy.scale.setScalar(tp.scale);
      _dummy.updateMatrix();
      allTrunks.setMatrixAt(trIdx++, _dummy.matrix);

      const baseHex = idx % 3 === 0 ? 0x3d8b40 : idx % 3 === 1 ? 0x4da34d : 0x317838;
      for (const [ox, oy, oz, lScale] of lobeOffsets) {
        _dummy.position.set(tp.wx + ox * tp.scale, baseH + oy * tp.scale, tp.wz + oz * tp.scale);
        _dummy.rotation.set(0, idx + lScale, 0);
        _dummy.scale.set(tp.scale * lScale * 1.12, tp.scale * lScale * 0.84, tp.scale * lScale * 1.12);
        _dummy.updateMatrix();
        broadCrownMesh.setMatrixAt(bcIdx, _dummy.matrix);
        broadCrownMesh.setColorAt(bcIdx, _treeColor.setHex(baseHex));
        bcIdx++;
      }
    });

    allTrunks.instanceMatrix.needsUpdate = true;
    cypressTier1.instanceMatrix.needsUpdate = true;
    cypressTier2.instanceMatrix.needsUpdate = true;
    broadCrownMesh.instanceMatrix.needsUpdate = true;
    if (cypressTier1.instanceColor) cypressTier1.instanceColor.needsUpdate = true;
    if (cypressTier2.instanceColor) cypressTier2.instanceColor.needsUpdate = true;
    if (broadCrownMesh.instanceColor) broadCrownMesh.instanceColor.needsUpdate = true;
    allTrunks.computeBoundingSphere();
    cypressTier1.computeBoundingSphere();
    cypressTier2.computeBoundingSphere();
    broadCrownMesh.computeBoundingSphere();
    scene.add(allTrunks, cypressTier1, cypressTier2, broadCrownMesh);

    // Sculpted Coastal Granite Boulders Seated on Terrain around Lagoon
    const boulderGeo = createSculptedBoulderGeometry(1.6, 3, 29, {
      flattenBottom: true,
      squashY: 0.72,
      crag: 0.28,
      baseColor: 0x7c8594,
      topColor: 0x4f7852,
      creviceColor: 0x3b424d,
    });
    const boulderMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86 });
    const boulders = new THREE.InstancedMesh(boulderGeo, boulderMat, 28);
    for (let b = 0; b < 28; b++) {
      const ang = (b / 28) * Math.PI * 2;
      const dist = 28 + (b % 4) * 5;
      const bwx = lakeWorldX + Math.cos(ang) * dist * 1.05;
      const bwz = lakeWorldZ + Math.sin(ang) * dist * 0.72;
      _dummy.position.set(bwx, Math.max(0.1, groundHeightAt(bwx, bwz)) + 0.35, bwz);
      _dummy.rotation.set(b * 0.4, b * 0.9, 0);
      _dummy.scale.set(1.1 + (b % 3) * 0.4, 0.65 + (b % 2) * 0.25, 0.9 + ((b + 1) % 3) * 0.35);
      _dummy.updateMatrix();
      boulders.setMatrixAt(b, _dummy.matrix);
    }
    boulders.instanceMatrix.needsUpdate = true;
    boulders.computeBoundingSphere();
    scene.add(boulders);

    // Sculpted Broadcast Helicopter
    const heli = createBroadcastHelicopter();
    scene.add(heli.group);

    // Checkpoint Strip Markers Seated & Pitched at Track Elevation
    const checkpointMeshes: THREE.Mesh[] = CHECKPOINT_SEGMENTS.map((seg) => {
      const pt = TRACK_POINTS[seg];
      const ang = getTrackTangent(seg);
      const slope = getTrackSlopeAngle(seg);
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(0.65, TRACK_HALF_WIDTH * S * 1.9),
        new THREE.MeshStandardMaterial({
          color: 0x94a3b8,
          emissive: 0x10b981,
          emissiveIntensity: 0.15,
          roughness: 0.4,
          polygonOffset: true,
          polygonOffsetFactor: -1,
        })
      );
      m.rotation.order = 'YZX';
      m.rotation.set(-Math.PI * 0.5, -ang, slope);
      m.position.set(toWorldX(pt.x), getTrackElevationAtIndex(seg) + 0.105, toWorldZ(pt.y));
      scene.add(m);
      return m;
    });

    // Sleek Speed-Rush Triple-Chevron Nitro Boost Pads Seated & Pitched at Track Elevation
    const boostPadTex = createBoostPadTexture(maxAnisotropy);
    const boostPadMeshes: THREE.Mesh[] = [];
    for (const pad of stateRef.current.boostPads) {
      const elev = getTrackElevationAtIndex(pad.segIndex);
      const slope = getTrackSlopeAngle(pad.segIndex);
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(9.5, 7.6),
        new THREE.MeshStandardMaterial({
          map: boostPadTex,
          emissive: 0x0ea5e9,
          emissiveMap: boostPadTex,
          emissiveIntensity: 0.85,
          roughness: 0.2,
          polygonOffset: true,
          polygonOffsetFactor: -1,
        })
      );
      mesh.rotation.order = 'YZX';
      mesh.rotation.set(-Math.PI * 0.5, -pad.angle, slope);
      mesh.position.set(toWorldX(pad.x), elev + 0.105, toWorldZ(pad.y));
      scene.add(mesh);
      boostPadMeshes.push(mesh);
    }

    // Trackside Collectible 3D Nitro Energy Cells
    const nitroCellMeshes: THREE.Group[] = stateRef.current.nitroCells.map((cell) => {
      const grp = new THREE.Group();
      const elev = getTrackElevationAtIndex(cell.segIndex);
      grp.position.set(toWorldX(cell.x), elev + 1.15, toWorldZ(cell.y));
      const core = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.95, 0),
        new THREE.MeshStandardMaterial({
          color: 0x22d3ee,
          emissive: 0x06b6d4,
          emissiveIntensity: 1.0,
          roughness: 0.16,
          metalness: 0.45,
        })
      );
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(1.25, 0.09, 8, 22),
        new THREE.MeshBasicMaterial({ color: 0x67e8f9 })
      );
      halo.rotation.x = Math.PI * 0.5;
      halo.position.y = -0.4;
      const beacon = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.55, 5.2, 10, 1, true),
        new THREE.MeshBasicMaterial({
          color: 0x22d3ee,
          transparent: true,
          opacity: 0.22,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      beacon.position.y = 2.6;
      grp.add(core, halo, beacon);
      scene.add(grp);
      return grp;
    });

    // Dynamic 3D Tire Skid Marks on Asphalt
    const skidMesh = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 0.52),
      new THREE.MeshBasicMaterial({ color: 0x11151d, transparent: true, opacity: 0.45, depthWrite: false }),
      MAX_SKIDS
    );
    skidMesh.frustumCulled = false;
    skidMesh.count = 0;
    scene.add(skidMesh);

    // Sculpted Player GT Supercar + 5 AI Rival Supercars + Ghost Car + Soft Additive Headlight Beams
    const shadowTex = createContactShadowTexture();
    const shadowGeo = new THREE.PlaneGeometry(9.2, 5.2);

    const beamFadeCanvas = document.createElement('canvas');
    beamFadeCanvas.width = 128;
    beamFadeCanvas.height = 128;
    const bfCtx = beamFadeCanvas.getContext('2d')!;
    bfCtx.clearRect(0, 0, 128, 128);
    // Canvas y=128 maps to local -X (car nose after rotateX(-PI/2), rotateY(-PI/2)); y=0 maps to +X (far ahead)
    for (let y = 0; y < 128; y++) {
      const t = (127 - y) / 127; // 0 at car nose, 1 at far end
      const halfWidth = 10 + t * 50; // fans out from narrow emitter to wide road wash
      const longAlpha = Math.sin(Math.min(1, t / 0.1) * Math.PI * 0.5) * Math.pow(1 - t, 1.85) * 0.85;
      const rowGrad = bfCtx.createLinearGradient(64 - halfWidth, y, 64 + halfWidth, y);
      rowGrad.addColorStop(0, 'rgba(255,255,255,0)');
      rowGrad.addColorStop(0.28, `rgba(255,255,255,${(longAlpha * 0.52).toFixed(4)})`);
      rowGrad.addColorStop(0.5, `rgba(255,255,255,${longAlpha.toFixed(4)})`);
      rowGrad.addColorStop(0.72, `rgba(255,255,255,${(longAlpha * 0.52).toFixed(4)})`);
      rowGrad.addColorStop(1, 'rgba(255,255,255,0)');
      bfCtx.fillStyle = rowGrad;
      bfCtx.fillRect(0, y, 128, 1);
    }
    const beamFadeTex = new THREE.CanvasTexture(beamFadeCanvas);
    beamFadeTex.colorSpace = THREE.SRGBColorSpace;

    // Flat ground-projected soft additive headlight fans (apex at nose, fading smoothly into tarmac)
    const beamGeo = new THREE.PlaneGeometry(10.5, 24);
    beamGeo.rotateX(-Math.PI * 0.5);
    beamGeo.rotateY(-Math.PI * 0.5);
    beamGeo.translate(12, 0, 0);

    const playerCar = createFormulaCarGroup({ primaryColor: 0xf8fafc, accentColor: 0xf97316 });
    playerCar.group.rotation.order = 'YZX';
    const playerBeamMat = new THREE.MeshBasicMaterial({
      map: beamFadeTex,
      color: 0xfef3c7,
      transparent: true,
      opacity: trackPackRef.current === 'grand-prix-night' ? 0.42 : 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    playerHeadlightMatRef = playerBeamMat;
    const beamL = new THREE.Mesh(beamGeo, playerBeamMat);
    beamL.position.set(3.8, 0.22, -1.05);
    const beamR = new THREE.Mesh(beamGeo, playerBeamMat);
    beamR.position.set(3.8, 0.22, 1.05);
    playerCar.group.add(beamL, beamR);

    const playerHeadlightPoint = new THREE.PointLight(
      0xfef3c7,
      trackPackRef.current === 'grand-prix-night' ? 185 : 0,
      70,
      1.45
    );
    playerHeadlightPoint.position.set(11, 2.2, 0);
    playerCar.group.add(playerHeadlightPoint);
    playerHeadlightPointRef = playerHeadlightPoint;

    // Subtle slipstream wind streaks framing player car when drafting
    const draftStreaks = new THREE.Group();
    const streakGeo = new THREE.CylinderGeometry(0.035, 0.035, 7.5, 6);
    streakGeo.rotateZ(Math.PI * 0.5);
    const streakMat = new THREE.MeshBasicMaterial({
      color: 0x67e8f9,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    for (let st = 0; st < 4; st++) {
      const sMesh = new THREE.Mesh(streakGeo, streakMat);
      sMesh.position.set(1.2 - st * 1.4, 0.9 + (st % 2) * 0.7, (st % 2 === 0 ? -1 : 1) * (2.2 + st * 0.35));
      draftStreaks.add(sMesh);
    }
    draftStreaks.visible = false;
    playerCar.group.add(draftStreaks);

    scene.add(playerCar.group);

    const carShadow = new THREE.Mesh(
      shadowGeo,
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.56, depthWrite: false })
    );
    carShadow.rotation.order = 'YZX';
    carShadow.rotation.x = -Math.PI * 0.5;
    carShadow.position.y = 0.108;
    scene.add(carShadow);

    const rivalCarMeshes = stateRef.current.rivals.map((r) => {
      const rig = createFormulaCarGroup({ primaryColor: r.primaryColor, accentColor: r.accentColor });
      rig.group.rotation.order = 'YZX';
      const rBeamMat = new THREE.MeshBasicMaterial({
        map: beamFadeTex,
        color: 0xe0f2fe,
        transparent: true,
        opacity: trackPackRef.current === 'grand-prix-night' ? 0.28 : 0,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      rivalHeadlightMats.push(rBeamMat);
      const rBeam = new THREE.Mesh(beamGeo, rBeamMat);
      rBeam.scale.set(0.75, 1, 0.75);
      rBeam.position.set(3.8, 0.2, 0);
      rig.group.add(rBeam);
      const shad = new THREE.Mesh(
        shadowGeo,
        new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.5, depthWrite: false })
      );
      shad.rotation.order = 'YZX';
      shad.rotation.x = -Math.PI * 0.5;
      shad.position.y = 0.107;
      scene.add(rig.group, shad);
      return { rig, shad };
    });

    const ghostCar = createFormulaCarGroup({ isGhost: true });
    ghostCar.group.rotation.order = 'YZX';
    scene.add(ghostCar.group);

    // Smooth Spherical Spark / Exhaust Particles (zero boxy cubes)
    const sparkMesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.32, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      MAX_SPARKS
    );
    sparkMesh.frustumCulled = false;
    scene.add(sparkMesh);

    studio.resize(mount.clientWidth, mount.clientHeight, camera);
    const ro = new ResizeObserver(() => {
      studio.resize(mount.clientWidth, mount.clientHeight, camera);
    });
    ro.observe(mount);

    const onKeyDown = (e: KeyboardEvent) => {
      if (phaseRef.current !== 'active') return;
      const k = e.key.toLowerCase();
      if (
        ['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' ', 'shift'].includes(k)
      ) {
        if (k === ' ' || k.startsWith('arrow')) e.preventDefault();
        keysRef.current.add(k);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => keysRef.current.delete(e.key.toLowerCase());
    const clearInputs = () => {
      keysRef.current.clear();
      clearAllTouch();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearInputs);
    document.addEventListener('visibilitychange', clearInputs);

    if (!studio.isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const s0 = stateRef.current;
    camera.position.set(
      toWorldX(s0.car.x) - Math.cos(s0.car.angle) * 18.5,
      8.8,
      toWorldZ(s0.car.y) - Math.sin(s0.car.angle) * 18.5
    );
    camera.lookAt(toWorldX(s0.car.x), 1.35, toWorldZ(s0.car.y));

    let padSoundCooldown = 0;
    let hitSoundCooldown = 0;
    let finalLapMusicBoosted = false;
    let wasBoosting = false;

    let tempoScale = getActiveModifierTempoScale();
    const applyCarExtras = (prog: ReturnType<typeof loadProgression>) => {
      const obsidian = isExtraEquipped(prog, 'car-obsidian');
      playerCar.bodyMat.color.setHex(obsidian ? 0x1e222b : 0xf8fafc);
      playerCar.bodyMat.roughness = obsidian ? 0.34 : 0.12;
      playerCar.bodyMat.metalness = obsidian ? 0.52 : 0.22;
      playerCar.bodyMat.needsUpdate = true;
      playerCar.liveryMat.color.setHex(obsidian ? 0xf5d07a : 0xf97316);
      playerCar.liveryMat.needsUpdate = true;

      const flameMat = playerCar.boostFlame.material as THREE.MeshBasicMaterial;
      if (isExtraEquipped(prog, 'trail-aurora')) {
        flameMat.color.setHex(0x22d3ee);
      } else if (isExtraEquipped(prog, 'trail-solar')) {
        flameMat.color.setHex(0xfb923c);
      } else {
        flameMat.color.setHex(0x38bdf8);
      }
    };
    applyCarExtras(loadProgression());

    const unsubTempo = subscribeProgression((next) => {
      tempoScale = getActiveModifierTempoScale(next);
      applyCarExtras(next);
    });

    const stopLoop = studio.startLoop((dt, elapsed) => {
      padSoundCooldown = Math.max(0, padSoundCooldown - dt);
      hitSoundCooldown = Math.max(0, hitSoundCooldown - dt);

      const s = stateRef.current;
      let isBrakingInput = false;

      if (phaseRef.current === 'active' && !s.finished) {
        const keys = keysRef.current;
        const touch = touchInputRef.current;
        const gp = getGamepadInput();
        isBrakingInput =
          keys.has('s') || keys.has('arrowdown') || touch.brake || (gp.connected && (gp.zl || gp.ly > 0.45));
        const simDt = Math.min(0.065, dt * tempoScale);
        const ev = stepApexCircuit(s, simDt, {
          throttle:
            keys.has('w') || keys.has('arrowup') || touch.gas || touch.boost || (gp.connected && (gp.zr || gp.ly < -0.45)),
          brake: isBrakingInput,
          steerLeft: keys.has('a') || keys.has('arrowleft') || touch.left || (gp.connected && gp.lx < -0.25),
          steerRight: keys.has('d') || keys.has('arrowright') || touch.right || (gp.connected && gp.lx > 0.25),
          boost: keys.has(' ') || keys.has('shift') || touch.boost || (gp.connected && (gp.a || gp.b)),
        });

        const showBanner = (text: string, colorHex: string, dur = 1.4) => {
          if (!bannerRef.current) return;
          bannerRef.current.textContent = text;
          bannerRef.current.style.color = colorHex;
          bannerRef.current.style.opacity = '1';
          bannerRef.current.style.transform = 'translate(-50%, 0px) scale(1.04)';
          bannerTimerRef.current = dur;
        };

        if ((ev.boostPadHit || ev.nitroCellHit || ev.driftBoost) && padSoundCooldown <= 0) {
          soundEngine.play(ev.driftBoost ? 'dash' : 'pickup');
          triggerGamepadRumble('boost');
          padSoundCooldown = 0.35;
        }
        if (ev.driftBoostTier === 2) showBanner('OVERDRIVE II', '#F0ABFC', 1.25);
        else if (ev.driftBoostTier === 1) showBanner('DRIFT SURGE I', '#38BDF8', 0.95);
        else if (ev.overtake) {
          showBanner(
            ev.overtakeRivalName ? `PASSED ${ev.overtakeRivalName.toUpperCase()} · P${s.position}` : `P${s.position}`,
            '#FBBF24',
            1.4
          );
          soundEngine.play('pickup');
        }
        if (ev.barrierHit && hitSoundCooldown <= 0) {
          soundEngine.play('hit');
          triggerGamepadRumble('damage');
          hitSoundCooldown = 0.28;
        }
        if (s.car.onKerb && s.car.speed > 180) {
          triggerGamepadRumble('light');
        }
        if (ev.checkpointHit) soundEngine.play('click');
        if (ev.lapCompleted && !ev.raceFinished) {
          soundEngine.play('lap');
          triggerGamepadRumble('hit');
          if (s.lap === s.totalLaps) showBanner('FINAL LAP', '#10B981', 1.8);
          else showBanner(`LAP ${s.lap} / ${s.totalLaps}`, '#F8FAFC', 1.3);
        }
        if (s.lap >= s.totalLaps && !finalLapMusicBoosted) {
          finalLapMusicBoosted = true;
          soundEngine.setMusicState('racing', 0.94);
        }

        if (s.finished && !reportedFinishRef.current) {
          reportedFinishRef.current = true;
          const totalTimeSec = s.totalTime;
          const posBonus = Math.max(0, (s.totalRacers - s.position) * 450);
          const score = calculateRaceScore(totalTimeSec, s.trackPack) + posBonus;
          const timeMs = Math.round(totalTimeSec * 1000);
          setTimeout(() => {
            onSessionEndRef.current({
              score,
              won: true,
              timeMs,
              summaryLabel: `Finished P${s.position}/${s.totalRacers} · ${
                s.trackPack === 'grand-prix-night' ? 'Night GP · ' : ''
              }${s.totalLaps} Laps in ${formatRaceTime(totalTimeSec)}`,
              metrics: [
                { label: 'Position', value: `P${s.position} / ${s.totalRacers}` },
                { label: 'Total Time', value: formatRaceTime(totalTimeSec) },
                { label: 'Best Lap', value: s.bestLapTime ? formatRaceTime(s.bestLapTime) : '--' },
              ],
            });
          }, 420);
        }
      }

      // Sync ambient broadcast helicopter, lagoon waves & clouds
      const hAng = elapsed * 0.16;
      heli.group.position.set(Math.cos(hAng) * 95, 44, Math.sin(hAng) * 65);
      heli.group.rotation.y = -hAng - Math.PI * 0.5;
      heli.mainRotor.rotation.y = elapsed * 24;
      heli.tailRotor.rotation.x = elapsed * 32;
      cloudGroup.rotation.y = elapsed * 0.008;
      updateShaderTime(lakeWaterMat, elapsed);

      // Sync player 3D car & wheels smoothly with track elevation & slope pitch
      const px = toWorldX(s.car.x);
      const pz = toWorldZ(s.car.y);
      const playerSample = findNearestTrackSample(s.car.x, s.car.y);
      const playerElev = playerSample.elevation;
      const playerSlope = getTrackSlopeAngle(playerSample.segFloat);
      playerCar.group.position.set(px, playerElev + 0.08, pz);
      playerCar.group.rotation.set(-s.car.steerVisual * 0.045, -s.car.angle, playerSlope);
      playerCar.boostFlame.visible = s.car.isBoosting;
      if (s.car.isBoosting) {
        if (!wasBoosting) {
          const p = loadProgression();
          if (isExtraEquipped(p, 'car-obsidian')) soundEngine.playExtraCue('car-obsidian');
          else if (isExtraEquipped(p, 'trail-aurora')) soundEngine.playExtraCue('trail-aurora');
          else if (isExtraEquipped(p, 'trail-solar')) soundEngine.playExtraCue('trail-solar');
        }
        const fMat = playerCar.boostFlame.material as THREE.MeshBasicMaterial;
        if (s.car.driftBoostTimer > 0 && s.car.activeDriftBoostTier >= 2) {
          fMat.color.setHex(0xe879f9);
        } else if (s.car.driftBoostTimer > 0) {
          fMat.color.setHex(0x22d3ee);
        } else {
          const p = loadProgression();
          if (isExtraEquipped(p, 'trail-aurora')) fMat.color.setHex(0x22d3ee);
          else if (isExtraEquipped(p, 'trail-solar')) fMat.color.setHex(0xfb923c);
          else fMat.color.setHex(0x38bdf8);
        }
        playerCar.boostFlame.scale.setScalar((s.car.driftBoostTimer > 0 ? 1.15 : 0.88) + Math.sin(elapsed * 45) * 0.25);
      }
      wasBoosting = s.car.isBoosting;
      draftStreaks.visible = s.car.isDrafting;
      if (draftStreaks.visible) {
        draftStreaks.children.forEach((st, idx) => {
          st.position.x = 3.5 - (((elapsed * 18 + idx * 1.9) % 7.5));
        });
      }
      if (playerCar.brakeMat) {
        playerCar.brakeMat.color.setHex(isBrakingInput ? 0xff2e2e : 0x991b1b);
      }

      for (const fw of playerCar.frontWheels) {
        fw.rotation.y = -s.car.steerVisual * 0.42;
      }
      const wheelSpin = s.car.speed * dt * 0.28;
      for (const w of playerCar.allWheels) {
        w.rotation.z -= wheelSpin;
      }

      carShadow.position.set(px, playerElev + 0.11, pz);
      carShadow.rotation.set(-Math.PI * 0.5, -s.car.angle, playerSlope);

      // Sync AI Rival Supercars
      for (let i = 0; i < s.rivals.length; i++) {
        const r = s.rivals[i];
        const pair = rivalCarMeshes[i];
        if (!pair) continue;
        const rx = toWorldX(r.x);
        const rz = toWorldZ(r.y);
        const rSample = findNearestTrackSample(r.x, r.y);
        const rElev = rSample.elevation;
        const rSlope = getTrackSlopeAngle(rSample.segFloat);
        pair.rig.group.position.set(rx, rElev + 0.08, rz);
        pair.rig.group.rotation.set(0, -r.angle, rSlope);
        pair.rig.boostFlame.visible = r.isBoosting;
        if (r.isBoosting) {
          pair.rig.boostFlame.scale.setScalar(0.8 + Math.sin(elapsed * 40 + i) * 0.2);
        }
        const rSpin = r.speed * dt * 0.28;
        for (const w of pair.rig.allWheels) {
          w.rotation.z -= rSpin;
        }
        pair.shad.position.set(rx, rElev + 0.109, rz);
        pair.shad.rotation.set(-Math.PI * 0.5, -r.angle, rSlope);
      }

      // Sync ghost 3D car
      const ghost = getPointAtDistance(s.ghostDist);
      const gElev = getTrackElevationAtIndex(ghost.segFloat);
      const gSlope = getTrackSlopeAngle(ghost.segFloat);
      ghostCar.group.visible = s.totalTime > 2.2 || s.lap > 1;
      ghostCar.group.position.set(toWorldX(ghost.x), gElev + 0.09, toWorldZ(ghost.y));
      ghostCar.group.rotation.set(0, -ghost.angle, gSlope);

      // Sync checkpoints
      checkpointMeshes.forEach((cm, idx) => {
        const mat = cm.material as THREE.MeshStandardMaterial;
        mat.emissiveIntensity = s.nextCheckpoint > idx ? 1.1 : 0.15;
        mat.color.setHex(s.nextCheckpoint > idx ? 0x10b981 : 0x94a3b8);
      });

      // Boost pad pulse & Nitro cell float
      boostPadMeshes.forEach((bm, idx) => {
        (bm.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.65 + 0.45 * Math.sin(elapsed * 6 + idx);
      });
      nitroCellMeshes.forEach((grp, idx) => {
        const cell = s.nitroCells[idx];
        if (!cell) return;
        grp.visible = cell.active;
        if (cell.active) {
          const elev = getTrackElevationAtIndex(cell.segIndex);
          grp.position.y = elev + 1.15 + Math.sin(elapsed * 4.5 + idx) * 0.25;
          grp.rotation.y = elapsed * 2.6 + idx;
        }
      });

      // Sync Skid Marks on Elevated Asphalt
      let skCount = 0;
      for (let i = 0; i < s.skids.length && skCount < MAX_SKIDS; i++) {
        const sk = s.skids[i];
        if (!sk.active) continue;
        const sx1 = toWorldX(sk.x1);
        const sz1 = toWorldZ(sk.y1);
        const sx2 = toWorldX(sk.x2);
        const sz2 = toWorldZ(sk.y2);
        const segLen = Math.hypot(sx2 - sx1, sz2 - sz1);
        if (segLen < 0.05) continue;
        const skSample = findNearestTrackSample((sk.x1 + sk.x2) * 0.5, (sk.y1 + sk.y2) * 0.5);
        _dummy.position.set((sx1 + sx2) * 0.5, skSample.elevation + 0.1, (sz1 + sz2) * 0.5);
        _dummy.rotation.order = 'YZX';
        _dummy.rotation.set(-Math.PI * 0.5, -Math.atan2(sz2 - sz1, sx2 - sx1), getTrackSlopeAngle(skSample.segFloat));
        _dummy.scale.set(segLen + 0.25, 1, 1);
        _dummy.updateMatrix();
        skidMesh.setMatrixAt(skCount++, _dummy.matrix);
      }
      skidMesh.count = skCount;
      skidMesh.instanceMatrix.needsUpdate = true;

      // Pooled spherical sparks / dust
      for (let i = 0; i < MAX_SPARKS; i++) {
        const pt = s.particles[i];
        if (!pt || !pt.active) {
          _dummy.scale.setScalar(0);
          _dummy.updateMatrix();
          sparkMesh.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        const lifeFrac = Math.max(0.05, pt.life / pt.maxLife);
        _dummy.position.set(toWorldX(pt.x), playerElev + 0.55 + (1 - lifeFrac) * 1.4, toWorldZ(pt.y));
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.setScalar(lifeFrac * 1.35);
        _dummy.updateMatrix();
        sparkMesh.setMatrixAt(i, _dummy.matrix);
        sparkMesh.setColorAt(i, _sparkColor.set(pt.color));
      }
      sparkMesh.instanceMatrix.needsUpdate = true;
      if (sparkMesh.instanceColor) sparkMesh.instanceColor.needsUpdate = true;

      // Smooth damped chase camera + boost FOV kick + impact trauma shake
      const fwdX = Math.cos(s.car.angle);
      const fwdZ = Math.sin(s.car.angle);
      const chaseDist = 18.5;
      const chaseHeight = playerElev + 8.0;
      _camTarget.set(px - fwdX * chaseDist, chaseHeight, pz - fwdZ * chaseDist);
      _lookTarget.set(px + fwdX * 14, playerElev + 1.5, pz + fwdZ * 14);

      const camDamp = 1 - Math.exp(-7.5 * Math.max(0.001, dt));
      camera.position.lerp(_camTarget, camDamp);
      if (s.trauma > 0) {
        const mag = s.trauma * s.trauma * 1.1;
        camera.position.x += (Math.random() - 0.5) * mag;
        camera.position.y += (Math.random() - 0.5) * mag;
      }
      camera.lookAt(_lookTarget);

      const speedFrac = Math.min(1, s.car.speed / 500);
      const targetFov = s.car.isBoosting ? 67 : 55 + speedFrac * 6.5;
      camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 6, dt);
      camera.updateProjectionMatrix();

      // Sun shadows follow player car
      sun.position.set(px + sunDir.x * 110, playerElev + sunDir.y * 110, pz + sunDir.z * 110);
      sun.target.position.set(px, playerElev, pz);

      studio.render(camera);

      // Smooth fade for floating race event banner
      if (bannerTimerRef.current > 0 && bannerRef.current) {
        bannerTimerRef.current = Math.max(0, bannerTimerRef.current - dt);
        const bf = Math.min(1, bannerTimerRef.current / 0.55);
        bannerRef.current.style.opacity = bf.toFixed(2);
        bannerRef.current.style.transform = `translate(-50%, ${((1 - bf) * -10).toFixed(1)}px) scale(${(0.96 + bf * 0.06).toFixed(2)})`;
      }

      // Update lightweight DOM HUD & Smooth Circuit Map
      if (posRef.current) posRef.current.textContent = `P${s.position}/${s.totalRacers}`;
      if (lapRef.current) lapRef.current.textContent = `${s.lap} / ${s.totalLaps}`;
      if (timeRef.current) timeRef.current.textContent = formatRaceTime(s.totalTime);
      if (bestLapRef.current) bestLapRef.current.textContent = s.bestLapTime ? formatRaceTime(s.bestLapTime) : '--';
      if (speedRef.current) speedRef.current.textContent = `${Math.round(s.car.speed * 0.56)} km/h`;
      if (boostBarRef.current) boostBarRef.current.style.transform = `scaleX(${(s.car.boostEnergy / 100).toFixed(3)})`;
      if (driftBarRef.current) {
        driftBarRef.current.style.transform = `scaleX(${(s.car.driftCharge / 100).toFixed(3)})`;
        driftBarRef.current.style.backgroundColor =
          s.car.driftTier >= 2 ? '#e879f9' : s.car.driftTier === 1 ? '#38bdf8' : '#f59e0b';
      }
      if (driftLabelRef.current) {
        driftLabelRef.current.textContent =
          s.car.driftTier >= 2 ? 'II' : s.car.driftTier === 1 ? 'I' : '';
      }
      if (deltaRef.current) {
        if (s.lastSectorDelta !== null) {
          const sign = s.lastSectorDelta <= 0 ? '' : '+';
          deltaRef.current.textContent = `${sign}${s.lastSectorDelta.toFixed(2)}s`;
          deltaRef.current.style.color = s.lastSectorDelta <= 0 ? '#34d399' : '#fb7185';
        } else {
          deltaRef.current.textContent = '';
        }
      }
      if (sectorRef.current) sectorRef.current.textContent = `S${Math.min(3, s.nextCheckpoint + 1)}/3`;
      if (raceStatusRef.current) {
        if (s.car.driftBoostTimer > 0 && s.car.activeDriftBoostTier >= 2) raceStatusRef.current.textContent = 'OVERDRIVE';
        else if (s.car.driftBoostTimer > 0) raceStatusRef.current.textContent = 'DRIFT SURGE';
        else if (s.car.isDrafting) raceStatusRef.current.textContent = 'SLIPSTREAM';
        else if (s.car.driftTier >= 2) raceStatusRef.current.textContent = 'TIER II READY';
        else if (s.car.driftTier === 1) raceStatusRef.current.textContent = 'TIER I READY';
        else raceStatusRef.current.textContent = '';
      }

      drawMinimapCanvas(minimapCanvasRef.current, s);
    });

    return () => {
      stopLoop();
      unsubTempo();
      ro.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearInputs);
      document.removeEventListener('visibilitychange', clearInputs);
      beamFadeTex.dispose();
      shadowTex.dispose();
      studio.dispose();
    };
  }, []);

  return (
    <div className="relative w-full h-full bg-[#0A0D13] overflow-hidden touch-none select-none">
      <div ref={mountRef} data-testid="apex-circuit-canvas" className="w-full h-full" />

      {phase !== 'title' && (
        <div className="fixed inset-0 pointer-events-none z-10">
          {/* Top-Left Telemetry Cluster */}
          <div className="absolute top-16 left-3 right-3 sm:top-4 sm:left-4 sm:right-auto inline-flex flex-col gap-1.5 sm:gap-2 bg-[#121620]/92 border border-white/15 rounded-lg px-3 py-2 sm:px-4 sm:py-3 shadow-lg">
            <div className="flex items-center justify-between sm:justify-start gap-3 sm:gap-4">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Pos</div>
                <span ref={posRef} className="font-mono text-base sm:text-xl font-bold text-amber-400 tabular-nums leading-none">
                  P6/6
                </span>
              </div>
              <div className="h-6 sm:h-7 w-px bg-white/10" />
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Lap</div>
                <span ref={lapRef} className="font-mono text-base sm:text-xl font-bold text-white tabular-nums leading-none">
                  1 / 3
                </span>
              </div>
              <div className="h-6 sm:h-7 w-px bg-white/10" />
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Time</div>
                <span ref={timeRef} className="font-mono text-base sm:text-xl font-bold text-orange-400 tabular-nums leading-none">
                  0.00s
                </span>
              </div>
              <div className="h-7 w-px bg-white/10 hidden sm:block" />
              <div className="hidden sm:block">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Best Lap</div>
                <span ref={bestLapRef} className="font-mono text-base font-semibold text-emerald-400 tabular-nums leading-none">
                  --
                </span>
              </div>
              <div className="h-6 sm:h-7 w-px bg-white/10" />
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Speed</div>
                <span ref={speedRef} className="font-mono text-sm sm:text-base font-semibold text-slate-100 tabular-nums leading-none">
                  0 km/h
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <span className="text-[10px] uppercase tracking-wider text-slate-400 whitespace-nowrap">Nitro</span>
              <div className="flex-1 h-1.5 bg-slate-800 rounded-full overflow-hidden min-w-[68px]">
                <div ref={boostBarRef} className="h-full bg-sky-400 origin-left" style={{ transform: 'scaleX(1)' }} />
              </div>
              <span className="text-[10px] uppercase tracking-wider text-slate-400 whitespace-nowrap">
                Drift <span ref={driftLabelRef} className="text-fuchsia-300 font-bold" />
              </span>
              <div className="w-14 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                <div ref={driftBarRef} className="h-full bg-amber-400 origin-left" style={{ transform: 'scaleX(0)' }} />
              </div>
              <span ref={raceStatusRef} className="font-mono text-[10px] font-bold text-cyan-300 tabular-nums" />
              <span ref={deltaRef} className="font-mono text-[10px] font-bold tabular-nums" />
              <span ref={sectorRef} className="font-mono text-[11px] font-semibold text-slate-300 tabular-nums">
                S1/3
              </span>
            </div>

            <div className="flex items-center gap-1.5 pt-1 border-t border-white/10 pointer-events-auto">
              <span className="text-[9px] uppercase tracking-wider text-slate-400 mr-1">Pack</span>
              <button
                type="button"
                onClick={() => setTrackPack('grand-prix-day')}
                className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer transition-colors ${
                  trackPack === 'grand-prix-day'
                    ? 'bg-sky-400 text-[#0A0D13]'
                    : 'bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                Day GP
              </button>
              <button
                type="button"
                disabled={!nightUnlocked}
                title={
                  nightUnlocked
                    ? 'Floodlit Night Grand Prix · Faster rivals & +25% index'
                    : `Unlocks at ${APEX_NIGHT_UNLOCK_PTS} studio pts`
                }
                onClick={() => setTrackPack('grand-prix-night')}
                className={`px-2 py-0.5 rounded text-[10px] font-semibold inline-flex items-center gap-1 transition-colors ${
                  trackPack === 'grand-prix-night'
                    ? 'bg-amber-400 text-[#0A0D13] cursor-pointer'
                    : nightUnlocked
                    ? 'bg-white/5 text-slate-200 hover:bg-white/10 cursor-pointer'
                    : 'bg-white/5 text-slate-500 cursor-not-allowed'
                }`}
              >
                {!nightUnlocked && <Lock className="w-2.5 h-2.5" aria-hidden="true" />}
                <span>Night GP</span>
              </button>
            </div>
          </div>

          {/* Floating Race Event Banner */}
          <div
            ref={bannerRef}
            className="absolute top-24 sm:top-20 left-1/2 -translate-x-1/2 font-mono text-sm sm:text-lg font-black tracking-widest uppercase drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)] opacity-0"
          />

          {/* Smooth Broadcast Circuit Map */}
          <div
            className={`absolute right-3 sm:right-4 rounded-xl bg-[#0B1018]/94 border border-white/15 p-2 shadow-lg ${
              showTouch ? 'top-[158px] sm:top-20' : 'top-[158px] sm:top-auto sm:bottom-4'
            }`}
          >
            <div className="flex items-center justify-between gap-2 px-1 mb-1">
              <span className="text-[9px] font-bold uppercase tracking-wider text-slate-200 truncate">
                Apex GP
              </span>
              <span className="text-[9px] font-mono text-slate-400 whitespace-nowrap">
                <span className="hidden sm:inline">15T · </span>6 Cars
              </span>
            </div>
            <canvas ref={minimapCanvasRef} width={236} height={158} className="w-[118px] h-[79px] sm:w-[228px] sm:h-[152px] block" />
          </div>

          {/* Mobile / Tablet Touch Steering & Pedals */}
          {showTouch && phase === 'active' && (
            <div data-testid="apex-touch-controls" className="absolute inset-x-0 bottom-0 p-4 flex items-end justify-between pointer-events-none">
              <div className="flex items-center gap-2.5 pointer-events-auto">
                <button
                  type="button"
                  aria-label="Steer Left"
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setTouchControl('left', true);
                  }}
                  onPointerUp={() => setTouchControl('left', false)}
                  onPointerCancel={() => setTouchControl('left', false)}
                  className={`w-16 h-16 rounded-2xl border flex items-center justify-center touch-none select-none transition-colors ${
                    activeTouch.left ? 'bg-orange-500 border-orange-300 text-[#0A0D13]' : 'bg-[#121620]/88 border-white/20 text-slate-100'
                  }`}
                >
                  <ChevronLeft className="w-8 h-8" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Steer Right"
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setTouchControl('right', true);
                  }}
                  onPointerUp={() => setTouchControl('right', false)}
                  onPointerCancel={() => setTouchControl('right', false)}
                  className={`w-16 h-16 rounded-2xl border flex items-center justify-center touch-none select-none transition-colors ${
                    activeTouch.right ? 'bg-orange-500 border-orange-300 text-[#0A0D13]' : 'bg-[#121620]/88 border-white/20 text-slate-100'
                  }`}
                >
                  <ChevronRight className="w-8 h-8" aria-hidden="true" />
                </button>
              </div>

              <div className="flex flex-col items-end gap-2.5 pointer-events-auto">
                <button
                  type="button"
                  aria-label="Nitro Boost"
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setTouchControl('boost', true);
                  }}
                  onPointerUp={() => setTouchControl('boost', false)}
                  onPointerCancel={() => setTouchControl('boost', false)}
                  className={`h-11 px-4 rounded-xl border font-mono text-xs font-bold inline-flex items-center gap-1.5 touch-none select-none transition-colors ${
                    activeTouch.boost ? 'bg-sky-400 border-sky-200 text-[#0A0D13]' : 'bg-[#121620]/88 border-sky-400/40 text-sky-300'
                  }`}
                >
                  <Zap className="w-4 h-4" aria-hidden="true" />
                  <span>BOOST</span>
                </button>

                <div className="flex items-end gap-2.5">
                  <button
                    type="button"
                    aria-label="Brake"
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      setTouchControl('brake', true);
                    }}
                    onPointerUp={() => setTouchControl('brake', false)}
                    onPointerCancel={() => setTouchControl('brake', false)}
                    className={`w-16 h-14 rounded-2xl border font-mono text-xs font-bold touch-none select-none transition-colors ${
                      activeTouch.brake ? 'bg-rose-500 border-rose-300 text-white' : 'bg-[#121620]/88 border-white/20 text-slate-300'
                    }`}
                  >
                    BRAKE
                  </button>
                  <button
                    type="button"
                    aria-label="Accelerate"
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      setTouchControl('gas', true);
                    }}
                    onPointerUp={() => setTouchControl('gas', false)}
                    onPointerCancel={() => setTouchControl('gas', false)}
                    className={`w-20 h-16 rounded-2xl border font-mono text-sm font-bold touch-none select-none transition-colors ${
                      activeTouch.gas ? 'bg-orange-400 border-orange-200 text-[#0A0D13]' : 'bg-orange-500/92 border-orange-300/60 text-[#0A0D13]'
                    }`}
                  >
                    GAS
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function drawMinimapCanvas(canvas: HTMLCanvasElement | null, s: ApexCircuitState) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const pad = 22;
  const scale = Math.min((w - pad * 2) / WORLD_WIDTH, (h - pad * 2) / WORLD_HEIGHT);
  const ox = (w - WORLD_WIDTH * scale) * 0.5;
  const oy = (h - WORLD_HEIGHT * scale) * 0.5;

  const toX = (x: number) => ox + x * scale;
  const toY = (y: number) => oy + y * scale;

  // 1. Infield Parkland Tint + Organic Curved Lagoon Silhouette
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < TRACK_POINTS.length; i++) {
    const pt = TRACK_POINTS[i];
    if (i === 0) ctx.moveTo(toX(pt.x), toY(pt.y));
    else ctx.lineTo(toX(pt.x), toY(pt.y));
  }
  ctx.closePath();
  ctx.fillStyle = 'rgba(22, 101, 52, 0.24)';
  ctx.fill();

  ctx.beginPath();
  ctx.ellipse(toX(890), toY(560), 130 * scale, 76 * scale, -0.18, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(14, 165, 233, 0.3)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();

  // 2. Curved Paddock & Grandstand Indicators
  ctx.fillStyle = 'rgba(148, 163, 184, 0.44)';
  ctx.beginPath();
  ctx.roundRect(toX(565), toY(868), 550 * scale, 48 * scale, 4);
  ctx.fill();
  ctx.fillStyle = 'rgba(249, 115, 22, 0.44)';
  ctx.beginPath();
  ctx.roundRect(toX(665), toY(1198), 400 * scale, 44 * scale, 4);
  ctx.fill();

  // 3. Gravel Runoff Arcs outside Heavy Braking Corners
  const gravelArcs: [number, number, number][] = [
    [68, 96, 13],
    [200, 228, 13],
    [276, 304, 13],
    [408, 436, 13],
    [476, 504, 13],
  ];
  for (const [sIdx, eIdx, rad] of gravelArcs) {
    ctx.beginPath();
    for (let i = sIdx; i <= eIdx; i++) {
      const pt = TRACK_POINTS[i % TRACK_POINTS.length];
      if (i === sIdx) ctx.moveTo(toX(pt.x), toY(pt.y));
      else ctx.lineTo(toX(pt.x), toY(pt.y));
    }
    ctx.strokeStyle = 'rgba(196, 162, 120, 0.42)';
    ctx.lineWidth = rad;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  // 4. Curved Pit Lane Bypass Loop + PIT Label
  ctx.beginPath();
  ctx.moveTo(toX(482), toY(1082));
  ctx.quadraticCurveTo(toX(535), toY(942), toX(605), toY(942));
  ctx.lineTo(toX(1110), toY(942));
  ctx.quadraticCurveTo(toX(1175), toY(942), toX(1225), toY(1082));
  ctx.strokeStyle = 'rgba(203, 213, 225, 0.65)';
  ctx.lineWidth = 2.6;
  ctx.stroke();

  ctx.font = '700 6.5px ui-monospace, monospace';
  ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
  ctx.textAlign = 'center';
  ctx.fillText('PIT', toX(855), toY(932));

  // 5. Smooth Track Edge Border + Dark Asphalt Ribbon
  ctx.beginPath();
  for (let i = 0; i < TRACK_POINTS.length; i++) {
    const pt = TRACK_POINTS[i];
    if (i === 0) ctx.moveTo(toX(pt.x), toY(pt.y));
    else ctx.lineTo(toX(pt.x), toY(pt.y));
  }
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
  ctx.lineWidth = 11.5;
  ctx.stroke();

  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 8.5;
  ctx.stroke();

  // 6. Red/White Apex Kerb Accents
  const kerbArcs: [number, number][] = [
    [56, 76],
    [128, 148],
    [196, 216],
    [272, 292],
    [400, 420],
    [468, 488],
  ];
  for (const [kStart, kEnd] of kerbArcs) {
    ctx.save();
    ctx.beginPath();
    for (let i = kStart; i <= kEnd; i++) {
      const pt = TRACK_POINTS[i % TRACK_POINTS.length];
      if (i === kStart) ctx.moveTo(toX(pt.x), toY(pt.y));
      else ctx.lineTo(toX(pt.x), toY(pt.y));
    }
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
    ctx.lineWidth = 7.5;
    ctx.stroke();
    ctx.restore();
  }

  // 7. Smooth Sector-Colored Racing Spline
  const n = TRACK_POINTS.length;
  const sectorSlices: [number, number, string][] = [
    [0, CHECKPOINT_SEGMENTS[0], '#38BDF8'],
    [CHECKPOINT_SEGMENTS[0], CHECKPOINT_SEGMENTS[2], '#F97316'],
    [CHECKPOINT_SEGMENTS[2], n, '#10B981'],
  ];
  for (const [start, end, col] of sectorSlices) {
    ctx.beginPath();
    for (let i = start; i <= end; i++) {
      const pt = TRACK_POINTS[i % n];
      if (i === start) ctx.moveTo(toX(pt.x), toY(pt.y));
      else ctx.lineTo(toX(pt.x), toY(pt.y));
    }
    ctx.strokeStyle = col;
    ctx.lineWidth = 4.0;
    ctx.stroke();
  }

  // 8. Corner Callout Numbers
  const turnLabels: [string, number, number][] = [
    ['T1', 1690, 1110],
    ['T5', 1735, 315],
    ['T8', 980, 58],
    ['T11', 110, 260],
    ['T14', 165, 1115],
  ];
  ctx.font = '700 8px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(226, 232, 240, 0.9)';
  for (const [label, tx, ty] of turnLabels) {
    ctx.fillText(label, toX(tx), toY(ty));
  }

  // 9. Boost Zone Chevrons
  for (const padPt of s.boostPads) {
    ctx.save();
    ctx.translate(toX(padPt.x), toY(padPt.y));
    ctx.rotate(padPt.angle);
    ctx.fillStyle = '#E0F2FE';
    ctx.beginPath();
    ctx.moveTo(3.5, 0);
    ctx.lineTo(-1.5, -2.4);
    ctx.lineTo(-1.5, 2.4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // 10. Checkered Start/Finish Bar
  const sf = TRACK_POINTS[0];
  const sfAng = getTrackTangent(0);
  const nx = -Math.sin(sfAng);
  const ny = Math.cos(sfAng);
  for (let c = -3; c <= 3; c++) {
    ctx.fillStyle = c % 2 === 0 ? '#FFFFFF' : '#0F172A';
    ctx.fillRect(toX(sf.x) + nx * c * 1.9 - 1.5, toY(sf.y) + ny * c * 1.9 - 1.5, 3, 3);
  }

  // 11. 5 AI Rival Racer Dots
  for (let i = 0; i < s.rivals.length; i++) {
    const r = s.rivals[i];
    ctx.fillStyle = r.cssColor;
    ctx.strokeStyle = '#0B1018';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(toX(r.x), toY(r.y), 3.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // 12. Directional Player Arrow
  const px = toX(s.car.x);
  const py = toY(s.car.y);
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(s.car.angle);
  ctx.fillStyle = '#F97316';
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(7, 0);
  ctx.lineTo(-4.8, -4.8);
  ctx.lineTo(-2.5, 0);
  ctx.lineTo(-4.8, 4.8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}
