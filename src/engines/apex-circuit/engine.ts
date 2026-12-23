export interface Vec2 {
  x: number;
  y: number;
}

export interface SkidMark {
  active: boolean;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  alpha: number;
}

export interface RaceParticle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  color: string;
}

export interface ApexInput {
  throttle: boolean;
  brake: boolean;
  steerLeft: boolean;
  steerRight: boolean;
  boost: boolean;
}

export interface ApexEvents {
  lapCompleted: boolean;
  raceFinished: boolean;
  boostPadHit: boolean;
  barrierHit: boolean;
  checkpointHit: boolean;
  driftBoost: boolean;
  driftBoostTier: 0 | 1 | 2;
  nitroCellHit: boolean;
  overtake: boolean;
  overtakeRivalName: string | null;
  sectorDelta: number | null;
}

export interface NitroCell {
  id: number;
  x: number;
  y: number;
  segIndex: number;
  active: boolean;
  respawnTimer: number;
}

export interface ApexCar {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  steerVisual: number;
  speed: number;
  boostEnergy: number; // 0..100
  isBoosting: boolean;
  isDrafting: boolean;
  driftCharge: number; // 0..100
  driftTier: 0 | 1 | 2;
  driftBoostTimer: number;
  activeDriftBoostTier: 0 | 1 | 2;
  onTrack: boolean;
  onKerb: boolean;
  offTrack: boolean;
  driftFactor: number;
}

export interface RivalCar {
  id: number;
  name: string;
  primaryColor: number;
  accentColor: number;
  cssColor: string;
  dist: number;
  laneOffset: number;
  targetLane: number;
  baseSpeed: number;
  speed: number;
  x: number;
  y: number;
  angle: number;
  isBoosting: boolean;
  lap: number;
}

export type ApexTrackPackId = 'grand-prix-day' | 'grand-prix-night';
export const APEX_NIGHT_UNLOCK_PTS = 750;

export interface ApexCircuitState {
  trackPack: ApexTrackPackId;
  worldWidth: number;
  worldHeight: number;
  totalLaps: number;
  lap: number; // 1..3
  position: number; // 1..6 live race standing
  totalRacers: number;
  nextCheckpoint: number; // 0..3 (3 means ready to cross finish)
  lastSegIndex: number;
  raceStarted: boolean;
  finished: boolean;
  totalTime: number;
  currentLapTime: number;
  bestLapTime: number | null;
  lapTimes: number[];
  sectorStartTime: number;
  bestSectorTimes: (number | null)[];
  lastSectorDelta: number | null;
  padCooldown: number;
  ghostDist: number;
  trauma: number;
  car: ApexCar;
  rivals: RivalCar[];
  skids: SkidMark[];
  skidCursor: number;
  particles: RaceParticle[];
  particleCursor: number;
  boostPads: { x: number; y: number; angle: number; segIndex: number }[];
  nitroCells: NitroCell[];
}

export const WORLD_WIDTH = 1900;
export const WORLD_HEIGHT = 1300;
export const TRACK_HALF_WIDTH = 74;
export const TOTAL_LAPS = 3;

const CONTROL_POINTS: Vec2[] = [
  { x: 760, y: 1085 },
  { x: 1200, y: 1085 },
  { x: 1590, y: 1035 },
  { x: 1705, y: 765 },
  { x: 1410, y: 685 },
  { x: 1215, y: 490 },
  { x: 1625, y: 310 },
  { x: 1515, y: 125 },
  { x: 970, y: 150 },
  { x: 510, y: 165 },
  { x: 205, y: 280 },
  { x: 240, y: 515 },
  { x: 585, y: 618 },
  { x: 280, y: 810 },
  { x: 265, y: 1045 },
  { x: 520, y: 1085 },
];

function catmullRom(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, t: number): Vec2 {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x:
      0.5 *
      (2 * p1.x +
        (-p0.x + p2.x) * t +
        (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
        (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    y:
      0.5 *
      (2 * p1.y +
        (-p0.y + p2.y) * t +
        (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
        (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
  };
}

function buildTrackSamples(samplesPerSeg = 16): {
  points: Vec2[];
  cumDist: number[];
  totalLength: number;
} {
  const points: Vec2[] = [];
  const n = CONTROL_POINTS.length;
  for (let i = 0; i < n; i++) {
    const p0 = CONTROL_POINTS[(i - 1 + n) % n];
    const p1 = CONTROL_POINTS[i];
    const p2 = CONTROL_POINTS[(i + 1) % n];
    const p3 = CONTROL_POINTS[(i + 2) % n];
    for (let s = 0; s < samplesPerSeg; s++) {
      points.push(catmullRom(p0, p1, p2, p3, s / samplesPerSeg));
    }
  }

  const cumDist: number[] = [0];
  let totalLength = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    totalLength += Math.hypot(b.x - a.x, b.y - a.y);
    cumDist.push(totalLength);
  }
  return { points, cumDist, totalLength };
}

export const TRACK_DATA = buildTrackSamples(36);
export const TRACK_POINTS = TRACK_DATA.points;
export const TRACK_LENGTH = TRACK_DATA.totalLength;

// Checkpoint segment indices around the circuit
export const CHECKPOINT_SEGMENTS = [
  Math.floor(TRACK_POINTS.length * 0.25),
  Math.floor(TRACK_POINTS.length * 0.5),
  Math.floor(TRACK_POINTS.length * 0.75),
];

const MAX_SKIDS = 240;
const MAX_PARTICLES = 140;

export function getTrackElevationAtIndex(segFloat: number): number {
  const n = TRACK_POINTS.length;
  const wrapped = ((segFloat % n) + n) % n;
  const a = (wrapped / n) * Math.PI * 2;
  const env = Math.sin(a * 0.5);
  const smoothEnv = env * env; // flat 0 slope/height across start/finish grid & pit lane (a ≈ 0)
  const climb = (1 - Math.cos(a)) * 0.5;
  const ridgeWave = Math.sin(a * 3) * 1.6 + Math.cos(a * 2 - 0.6) * 1.1;
  return smoothEnv * (11.2 * climb + ridgeWave + 3.4);
}

export function getTrackTangent(segIndex: number): number {
  const n = TRACK_POINTS.length;
  const a = TRACK_POINTS[segIndex % n];
  const b = TRACK_POINTS[(segIndex + 1) % n];
  return Math.atan2(b.y - a.y, b.x - a.x);
}

export function getPointAtDistance(dist: number): { x: number; y: number; angle: number; segFloat: number } {
  const wrapped = ((dist % TRACK_LENGTH) + TRACK_LENGTH) % TRACK_LENGTH;
  const { cumDist, points } = TRACK_DATA;
  let idx = 0;
  for (let i = 0; i < points.length; i++) {
    if (cumDist[i + 1] >= wrapped) {
      idx = i;
      break;
    }
  }
  const segLen = Math.max(0.001, cumDist[idx + 1] - cumDist[idx]);
  const t = (wrapped - cumDist[idx]) / segLen;
  const a = points[idx];
  const b = points[(idx + 1) % points.length];
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    angle: Math.atan2(b.y - a.y, b.x - a.x),
    segFloat: idx + t,
  };
}

export function findNearestTrackSample(x: number, y: number): {
  segIndex: number;
  segFloat: number;
  dist: number;
  nearestX: number;
  nearestY: number;
  elevation: number;
} {
  let bestIdx = 0;
  let bestT = 0;
  let bestDistSq = Infinity;
  let bestX = TRACK_POINTS[0].x;
  let bestY = TRACK_POINTS[0].y;
  const n = TRACK_POINTS.length;

  for (let i = 0; i < n; i++) {
    const a = TRACK_POINTS[i];
    const b = TRACK_POINTS[(i + 1) % n];
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const abLenSq = abx * abx + aby * aby || 1;
    const t = Math.max(0, Math.min(1, ((x - a.x) * abx + (y - a.y) * aby) / abLenSq));
    const px = a.x + abx * t;
    const py = a.y + aby * t;
    const dSq = (x - px) * (x - px) + (y - py) * (y - py);
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestIdx = i;
      bestT = t;
      bestX = px;
      bestY = py;
    }
  }

  const segFloat = bestIdx + bestT;
  return {
    segIndex: bestIdx,
    segFloat,
    dist: Math.sqrt(bestDistSq),
    nearestX: bestX,
    nearestY: bestY,
    elevation: getTrackElevationAtIndex(segFloat),
  };
}

const RIVAL_ROSTER: {
  name: string;
  primaryColor: number;
  accentColor: number;
  cssColor: string;
  baseSpeed: number;
  gridDistOffset: number;
  lane: number;
}[] = [
  { name: 'Vega', primaryColor: 0xef4444, accentColor: 0xfef08a, cssColor: '#EF4444', baseSpeed: 318, gridDistOffset: 280, lane: -28 },
  { name: 'Nova', primaryColor: 0x0ea5e9, accentColor: 0xf8fafc, cssColor: '#38BDF8', baseSpeed: 304, gridDistOffset: 230, lane: 28 },
  { name: 'Volt', primaryColor: 0x10b981, accentColor: 0xd9f99d, cssColor: '#10B981', baseSpeed: 292, gridDistOffset: 180, lane: -28 },
  { name: 'Solar', primaryColor: 0xfacc15, accentColor: 0x1e293b, cssColor: '#FACC15', baseSpeed: 280, gridDistOffset: 130, lane: 28 },
  { name: 'Pulse', primaryColor: 0xa855f7, accentColor: 0xf0abfc, cssColor: '#C084FC', baseSpeed: 266, gridDistOffset: 80, lane: -28 },
];

export function createApexCircuitState(trackPack: ApexTrackPackId = 'grand-prix-day'): ApexCircuitState {
  // Spawn on starting grid behind Start/Finish gantry facing east
  const startSeg = TRACK_POINTS.length - 10;
  const startPt = TRACK_POINTS[startSeg];
  const startAngle = getTrackTangent(startSeg);
  const startDist = TRACK_DATA.cumDist[startSeg];
  const rivalSpeedBonus = trackPack === 'grand-prix-night' ? 26 : 0;

  const boostPadIndices = [
    30,
    Math.floor(TRACK_POINTS.length * 0.34),
    Math.floor(TRACK_POINTS.length * 0.56),
    Math.floor(TRACK_POINTS.length * 0.89),
  ];
  const boostPads = boostPadIndices.map((seg) => ({
    x: TRACK_POINTS[seg].x,
    y: TRACK_POINTS[seg].y,
    angle: getTrackTangent(seg),
    segIndex: seg,
  }));

  const nitroCellSpecs: [number, number][] = [
    [76, -34],
    [168, 32],
    [252, -30],
    [356, 34],
    [454, -28],
  ];
  const nitroCells: NitroCell[] = nitroCellSpecs.map(([segRatio, laneOff], idx) => {
    const seg = segRatio % TRACK_POINTS.length;
    const pt = TRACK_POINTS[seg];
    const ang = getTrackTangent(seg);
    const nx = -Math.sin(ang);
    const ny = Math.cos(ang);
    return {
      id: idx + 1,
      x: pt.x + nx * laneOff,
      y: pt.y + ny * laneOff,
      segIndex: seg,
      active: true,
      respawnTimer: 0,
    };
  });

  const rivals: RivalCar[] = RIVAL_ROSTER.map((spec, idx) => {
    const rDist = (startDist + spec.gridDistOffset) % TRACK_LENGTH;
    const pt = getPointAtDistance(rDist);
    const nx = -Math.sin(pt.angle);
    const ny = Math.cos(pt.angle);
    return {
      id: idx + 1,
      name: spec.name,
      primaryColor: spec.primaryColor,
      accentColor: spec.accentColor,
      cssColor: spec.cssColor,
      dist: rDist,
      laneOffset: spec.lane,
      targetLane: spec.lane,
      baseSpeed: spec.baseSpeed + rivalSpeedBonus,
      speed: 0,
      x: pt.x + nx * spec.lane,
      y: pt.y + ny * spec.lane,
      angle: pt.angle,
      isBoosting: false,
      lap: 1,
    };
  });

  return {
    trackPack,
    worldWidth: WORLD_WIDTH,
    worldHeight: WORLD_HEIGHT,
    totalLaps: TOTAL_LAPS,
    lap: 1,
    position: rivals.length + 1,
    totalRacers: rivals.length + 1,
    nextCheckpoint: 0,
    lastSegIndex: startSeg,
    raceStarted: false,
    finished: false,
    totalTime: 0,
    currentLapTime: 0,
    bestLapTime: null,
    lapTimes: [],
    sectorStartTime: 0,
    bestSectorTimes: [null, null, null],
    lastSectorDelta: null,
    padCooldown: 0,
    ghostDist: startDist,
    trauma: 0,
    car: {
      x: startPt.x,
      y: startPt.y,
      vx: 0,
      vy: 0,
      angle: startAngle,
      steerVisual: 0,
      speed: 0,
      boostEnergy: 100,
      isBoosting: false,
      isDrafting: false,
      driftCharge: 0,
      driftTier: 0,
      driftBoostTimer: 0,
      activeDriftBoostTier: 0,
      onTrack: true,
      onKerb: false,
      offTrack: false,
      driftFactor: 0,
    },
    rivals,
    skids: Array.from({ length: MAX_SKIDS }, () => ({
      active: false,
      x1: 0,
      y1: 0,
      x2: 0,
      y2: 0,
      alpha: 0,
    })),
    skidCursor: 0,
    particles: Array.from({ length: MAX_PARTICLES }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      size: 2,
      life: 0,
      maxLife: 0.3,
      color: '#F59E0B',
    })),
    particleCursor: 0,
    boostPads,
    nitroCells,
  };
}

function addSkid(state: ApexCircuitState, x1: number, y1: number, x2: number, y2: number, alpha = 0.45) {
  const s = state.skids[state.skidCursor];
  s.active = true;
  s.x1 = x1;
  s.y1 = y1;
  s.x2 = x2;
  s.y2 = y2;
  s.alpha = alpha;
  state.skidCursor = (state.skidCursor + 1) % MAX_SKIDS;
}

function emitRaceParticle(
  state: ApexCircuitState,
  x: number,
  y: number,
  vx: number,
  vy: number,
  size: number,
  maxLife: number,
  color: string
) {
  const p = state.particles[state.particleCursor];
  p.active = true;
  p.x = x;
  p.y = y;
  p.vx = vx;
  p.vy = vy;
  p.size = size;
  p.life = maxLife;
  p.maxLife = maxLife;
  p.color = color;
  state.particleCursor = (state.particleCursor + 1) % MAX_PARTICLES;
}

export function stepApexCircuit(state: ApexCircuitState, rawDt: number, input: ApexInput): ApexEvents {
  const events: ApexEvents = {
    lapCompleted: false,
    raceFinished: false,
    boostPadHit: false,
    barrierHit: false,
    checkpointHit: false,
    driftBoost: false,
    driftBoostTier: 0,
    nitroCellHit: false,
    overtake: false,
    overtakeRivalName: null,
    sectorDelta: null,
  };

  if (state.finished) return events;

  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  state.trauma = Math.max(0, state.trauma - dt * 2.5);
  state.padCooldown = Math.max(0, state.padCooldown - dt);

  // Update pooled particles
  for (let i = 0; i < state.particles.length; i++) {
    const p = state.particles[i];
    if (!p.active) continue;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt;
    if (p.life <= 0) p.active = false;
  }

  // Start clock on first player throttle/steer/boost input
  if (!state.raceStarted && (input.throttle || input.brake || input.boost || input.steerLeft || input.steerRight)) {
    state.raceStarted = true;
  }

  if (state.raceStarted) {
    state.totalTime += dt;
    state.currentLapTime += dt;
    // Target ghost pace ~255 px/s around the circuit
    state.ghostDist = (state.ghostDist + 255 * dt) % TRACK_LENGTH;

    // Advance AI Rival Racers with corner modulation, rubber-banding, and smooth lane weaving
    for (let i = 0; i < state.rivals.length; i++) {
      const r = state.rivals[i];
      const aheadPt = getPointAtDistance(r.dist + 130);
      const currPt = getPointAtDistance(r.dist);
      let dAng = Math.abs(aheadPt.angle - currPt.angle);
      if (dAng > Math.PI) dAng = Math.PI * 2 - dAng;
      const cornerFactor = Math.max(0.68, 1 - dAng * 0.42);
      const boostPulse = Math.sin(state.totalTime * 1.15 + r.id * 2.1) > 0.72 && dAng < 0.28;
      r.isBoosting = boostPulse;
      const targetSpd = r.baseSpeed * cornerFactor * (boostPulse ? 1.16 : 1.0);
      r.speed += (targetSpd - r.speed) * Math.min(1, dt * 3.5);

      const prevDist = r.dist;
      r.dist = (r.dist + r.speed * dt) % TRACK_LENGTH;
      if (r.dist < prevDist) {
        r.lap += 1;
      }

      if (state.totalTime > 2.5 && Math.sin(state.totalTime * 0.65 + r.id * 1.7) > 0.65) {
        r.targetLane = Math.sin(state.totalTime * 0.4 + r.id * 3.1) * 32;
      }
      r.laneOffset += (r.targetLane - r.laneOffset) * Math.min(1, dt * 2.2);

      const pt = getPointAtDistance(r.dist);
      const nx = -Math.sin(pt.angle);
      const ny = Math.cos(pt.angle);
      r.x = pt.x + nx * r.laneOffset;
      r.y = pt.y + ny * r.laneOffset;
      r.angle = pt.angle;
    }
  }

  const car = state.car;
  const prevX = car.x;
  const prevY = car.y;

  // Boost, Drift-Turbo & Slipstream Drafting management
  car.driftBoostTimer = Math.max(0, car.driftBoostTimer - dt);
  if (car.driftBoostTimer <= 0) car.activeDriftBoostTier = 0;
  if (input.boost && car.boostEnergy > 4 && (input.throttle || car.speed > 60)) {
    car.isBoosting = true;
    car.boostEnergy = Math.max(0, car.boostEnergy - 38 * dt);
  } else {
    car.isBoosting = car.driftBoostTimer > 0;
    car.boostEnergy = Math.min(100, car.boostEnergy + (car.isDrafting ? 20 : 13) * dt);
  }

  const fwdX = Math.cos(car.angle);
  const fwdY = Math.sin(car.angle);
  const rightX = -fwdY;
  const rightY = fwdX;

  let forwardVel = car.vx * fwdX + car.vy * fwdY;
  let lateralVel = car.vx * rightX + car.vy * rightY;

  // Slipstream Drafting behind any nearby rival ahead
  let drafting = false;
  if (forwardVel > 130) {
    for (let i = 0; i < state.rivals.length; i++) {
      const r = state.rivals[i];
      const toRx = r.x - car.x;
      const toRy = r.y - car.y;
      const aheadProj = toRx * fwdX + toRy * fwdY;
      const lateralOffset = Math.abs(toRx * rightX + toRy * rightY);
      if (aheadProj > 26 && aheadProj < 185 && lateralOffset < 38) {
        drafting = true;
        break;
      }
    }
  }
  car.isDrafting = drafting;

  // Steering authority scales with speed
  const steerDir = (input.steerRight ? 1 : 0) - (input.steerLeft ? 1 : 0);
  car.steerVisual += (steerDir - car.steerVisual) * Math.min(1, dt * 12);
  const speedRatio = Math.min(1, Math.abs(forwardVel) / 170);
  const reverseSign = forwardVel >= -10 ? 1 : -1;
  const turnRate = 3.15 * (0.35 + 0.65 * speedRatio) * (car.offTrack ? 0.78 : 1);
  if (Math.abs(forwardVel) > 12) {
    car.angle += steerDir * turnRate * reverseSign * dt;
  }

  // Acceleration / braking with Drift Boost & Slipstream top speed bonus
  const draftBonus = car.isDrafting ? 45 : 0;
  const maxForwardSpeed = car.isBoosting
    ? 560 + draftBonus * 0.5
    : car.offTrack
    ? 225
    : 435 + draftBonus;
  const accel = (car.isBoosting ? 640 : 420) * (car.isDrafting ? 1.22 : 1);
  if (input.throttle) {
    forwardVel += accel * dt;
  } else if (input.brake) {
    if (forwardVel > 20) {
      forwardVel -= 580 * dt;
    } else {
      forwardVel -= 220 * dt;
    }
  } else {
    // Rolling drag
    forwardVel *= Math.pow(0.45, dt);
  }

  // Clamp top speeds
  if (forwardVel > maxForwardSpeed) {
    forwardVel += (maxForwardSpeed - forwardVel) * Math.min(1, dt * 5);
  }
  forwardVel = Math.max(-140, forwardVel);

  // Off-track drag
  if (car.offTrack && forwardVel > 230) {
    forwardVel *= Math.pow(0.32, dt);
  }

  // Lateral tire grip & Two-Tier Drift-Turbo charging
  const grip = car.offTrack ? 4.2 : Math.abs(steerDir) > 0 && Math.abs(forwardVel) > 280 ? 5.6 : 8.5;
  lateralVel *= Math.exp(-grip * dt);
  car.driftFactor = Math.min(1, Math.abs(lateralVel) / 110);

  if (car.driftFactor > 0.32 && car.speed > 175 && car.onTrack) {
    car.driftCharge = Math.min(100, car.driftCharge + dt * 82);
    car.driftTier = car.driftCharge >= 82 ? 2 : car.driftCharge >= 42 ? 1 : 0;
    if (Math.random() < 0.72) {
      const sparkHex = car.driftTier >= 2 ? '#E879F9' : car.driftTier === 1 ? '#38BDF8' : '#FBBF24';
      emitRaceParticle(
        state,
        car.x - Math.cos(car.angle) * 14 + (Math.random() - 0.5) * 10,
        car.y - Math.sin(car.angle) * 14 + (Math.random() - 0.5) * 10,
        -Math.cos(car.angle) * 90 + (Math.random() - 0.5) * 70,
        -Math.sin(car.angle) * 90 + (Math.random() - 0.5) * 70,
        car.driftTier >= 2 ? 3.2 : 2.5,
        0.18,
        sparkHex
      );
    }
  } else {
    if (car.driftCharge >= 42 && input.throttle && !car.offTrack) {
      const tier: 1 | 2 = car.driftCharge >= 82 ? 2 : 1;
      const bonusSec = tier === 2 ? 1.2 + (car.driftCharge / 100) * 0.4 : 0.72 + (car.driftCharge / 100) * 0.45;
      car.driftBoostTimer = Math.max(car.driftBoostTimer, bonusSec);
      car.activeDriftBoostTier = Math.max(car.activeDriftBoostTier, tier) as 0 | 1 | 2;
      car.boostEnergy = Math.min(100, car.boostEnergy + (tier === 2 ? 34 : 22));
      forwardVel = Math.max(forwardVel, tier === 2 ? 550 : 495);
      events.driftBoost = true;
      events.driftBoostTier = tier;
      for (let sp = 0; sp < (tier === 2 ? 14 : 8); sp++) {
        emitRaceParticle(
          state,
          car.x - Math.cos(car.angle) * 16,
          car.y - Math.sin(car.angle) * 16,
          -Math.cos(car.angle) * 160 + (Math.random() - 0.5) * 110,
          -Math.sin(car.angle) * 160 + (Math.random() - 0.5) * 110,
          tier === 2 ? 3.8 : 3.1,
          tier === 2 ? 0.32 : 0.24,
          tier === 2 ? (sp % 2 === 0 ? '#E879F9' : '#FACC15') : '#38BDF8'
        );
      }
    }
    car.driftCharge = Math.max(0, car.driftCharge - dt * 180);
    car.driftTier = car.driftCharge >= 82 ? 2 : car.driftCharge >= 42 ? 1 : 0;
  }

  const newFwdX = Math.cos(car.angle);
  const newFwdY = Math.sin(car.angle);
  const newRightX = -newFwdY;
  const newRightY = newFwdX;

  car.vx = newFwdX * forwardVel + newRightX * lateralVel;
  car.vy = newFwdY * forwardVel + newRightY * lateralVel;
  car.speed = Math.hypot(car.vx, car.vy);

  car.x += car.vx * dt;
  car.y += car.vy * dt;

  // Track surface & guardrail resolution
  const nearest = findNearestTrackSample(car.x, car.y);
  car.onTrack = nearest.dist <= TRACK_HALF_WIDTH;
  car.onKerb = nearest.dist > TRACK_HALF_WIDTH && nearest.dist <= TRACK_HALF_WIDTH + 14;
  car.offTrack = nearest.dist > TRACK_HALF_WIDTH + 14;

  if (car.onKerb && car.speed > 180) {
    state.trauma = Math.min(0.25, state.trauma + 0.04);
  }

  // Outer guardrail wall at TRACK_HALF_WIDTH + 52
  const maxCorridor = TRACK_HALF_WIDTH + 52;
  if (nearest.dist > maxCorridor) {
    const nx = (car.x - nearest.nearestX) / (nearest.dist || 1);
    const ny = (car.y - nearest.nearestY) / (nearest.dist || 1);
    car.x = nearest.nearestX + nx * maxCorridor;
    car.y = nearest.nearestY + ny * maxCorridor;
    const dot = car.vx * nx + car.vy * ny;
    if (dot > 0) {
      car.vx -= 1.45 * dot * nx;
      car.vy -= 1.45 * dot * ny;
      car.vx *= 0.72;
      car.vy *= 0.72;
      if (car.speed > 120) {
        state.trauma = Math.min(0.65, state.trauma + 0.25);
        for (let i = 0; i < 8; i++) {
          emitRaceParticle(
            state,
            car.x,
            car.y,
            (Math.random() - 0.5) * 200,
            (Math.random() - 0.5) * 200,
            2.6,
            0.26,
            '#FDBA74'
          );
        }
        events.barrierHit = true;
      }
    }
  }

  // Boost pads check with crisp per-entry cooldown impulse
  for (let i = 0; i < state.boostPads.length; i++) {
    const pad = state.boostPads[i];
    if (Math.hypot(car.x - pad.x, car.y - pad.y) < 34) {
      if (state.padCooldown <= 0) {
        state.padCooldown = 0.55;
        car.boostEnergy = Math.min(100, car.boostEnergy + 28);
        car.driftBoostTimer = Math.max(car.driftBoostTimer, 0.52);
        car.vx += newFwdX * 130;
        car.vy += newFwdY * 130;
        for (let sp = 0; sp < 10; sp++) {
          emitRaceParticle(
            state,
            car.x - newFwdX * 12,
            car.y - newFwdY * 12,
            -car.vx * 0.25 + (Math.random() - 0.5) * 90,
            -car.vy * 0.25 + (Math.random() - 0.5) * 90,
            3.3,
            0.26,
            sp % 2 === 0 ? '#38BDF8' : '#E0F2FE'
          );
        }
        events.boostPadHit = true;
      } else {
        car.boostEnergy = Math.min(100, car.boostEnergy + 20 * dt);
      }
    }
  }

  // Trackside Nitro Energy Cells
  for (let i = 0; i < state.nitroCells.length; i++) {
    const cell = state.nitroCells[i];
    if (!cell.active) {
      cell.respawnTimer -= dt;
      if (cell.respawnTimer <= 0) {
        cell.active = true;
      }
      continue;
    }
    if (Math.hypot(car.x - cell.x, car.y - cell.y) < 28) {
      cell.active = false;
      cell.respawnTimer = 10;
      car.boostEnergy = Math.min(100, car.boostEnergy + 45);
      car.driftBoostTimer = Math.max(car.driftBoostTimer, 0.55);
      car.vx += newFwdX * 85;
      car.vy += newFwdY * 85;
      for (let sp = 0; sp < 8; sp++) {
        emitRaceParticle(
          state,
          cell.x,
          cell.y,
          (Math.random() - 0.5) * 160,
          (Math.random() - 0.5) * 160,
          3.2,
          0.25,
          '#22D3EE'
        );
      }
      events.nitroCellHit = true;
    }
  }

  // Skid marks & particles when drifting or off-track or boosting
  if (car.driftFactor > 0.35 && car.speed > 170) {
    const rearOffset = 14;
    const axleHalf = 8;
    const rx = car.x - newFwdX * rearOffset;
    const ry = car.y - newFwdY * rearOffset;
    const prx = prevX - newFwdX * rearOffset;
    const pry = prevY - newFwdY * rearOffset;
    addSkid(state, prx + newRightX * axleHalf, pry + newRightY * axleHalf, rx + newRightX * axleHalf, ry + newRightY * axleHalf, 0.38);
    addSkid(state, prx - newRightX * axleHalf, pry - newRightY * axleHalf, rx - newRightX * axleHalf, ry - newRightY * axleHalf, 0.38);
  }
  if (car.isBoosting && Math.random() < 0.7) {
    emitRaceParticle(
      state,
      car.x - newFwdX * 18,
      car.y - newFwdY * 18,
      -newFwdX * 120 + (Math.random() - 0.5) * 50,
      -newFwdY * 120 + (Math.random() - 0.5) * 50,
      3.5,
      0.22,
      '#F59E0B'
    );
  } else if (car.offTrack && car.speed > 90 && Math.random() < 0.55) {
    emitRaceParticle(
      state,
      car.x - newFwdX * 14,
      car.y - newFwdY * 14,
      (Math.random() - 0.5) * 60,
      (Math.random() - 0.5) * 60,
      3.2,
      0.3,
      '#A16207'
    );
  }

  // Soft Car-to-Rival Bumper Physics (satisfying studio rubbing without unfair spinouts)
  for (let i = 0; i < state.rivals.length; i++) {
    const r = state.rivals[i];
    const dx = car.x - r.x;
    const dy = car.y - r.y;
    const d = Math.hypot(dx, dy);
    const minDist = 28;
    if (d > 0.01 && d < minDist) {
      const nx = dx / d;
      const ny = dy / d;
      const push = minDist - d;
      car.x += nx * push * 0.72;
      car.y += ny * push * 0.72;
      const relVx = car.vx - Math.cos(r.angle) * r.speed;
      const relVy = car.vy - Math.sin(r.angle) * r.speed;
      const dot = relVx * nx + relVy * ny;
      if (dot < 0) {
        car.vx -= nx * dot * 0.85;
        car.vy -= ny * dot * 0.85;
        car.vx *= 0.92;
        car.vy *= 0.92;
        if (Math.abs(dot) > 45) {
          state.trauma = Math.min(0.45, state.trauma + 0.14);
          for (let sp = 0; sp < 5; sp++) {
            emitRaceParticle(
              state,
              (car.x + r.x) * 0.5,
              (car.y + r.y) * 0.5,
              (Math.random() - 0.5) * 180,
              (Math.random() - 0.5) * 180,
              2.8,
              0.24,
              '#FDBA74'
            );
          }
          events.barrierHit = true;
        }
      }
    }
  }

  // Sequential checkpoints & lap detection
  const curSeg = nearest.segIndex;
  const nSegs = TRACK_POINTS.length;

  if (state.nextCheckpoint < CHECKPOINT_SEGMENTS.length) {
    const cpSeg = CHECKPOINT_SEGMENTS[state.nextCheckpoint];
    if (Math.abs(curSeg - cpSeg) <= 12) {
      const sectorIdx = state.nextCheckpoint;
      const sectorTime = state.currentLapTime - state.sectorStartTime;
      if (sectorTime > 0.5) {
        const prevBest = state.bestSectorTimes[sectorIdx];
        if (prevBest !== null) {
          const delta = sectorTime - prevBest;
          state.lastSectorDelta = delta;
          events.sectorDelta = delta;
          if (sectorTime < prevBest) state.bestSectorTimes[sectorIdx] = sectorTime;
        } else {
          state.bestSectorTimes[sectorIdx] = sectorTime;
        }
      }
      state.sectorStartTime = state.currentLapTime;
      state.nextCheckpoint += 1;
      events.checkpointHit = true;
    }
  }

  // Crossing start/finish line forward (from high segment index near end to low segment index >= 0)
  const crossedFinish = state.lastSegIndex > nSegs - 28 && curSeg < 28;
  if (crossedFinish && state.nextCheckpoint === CHECKPOINT_SEGMENTS.length) {
    const lapTime = state.currentLapTime;
    const prevBestLap = state.bestLapTime;
    state.lapTimes.push(lapTime);
    if (prevBestLap === null || lapTime < prevBestLap) {
      state.bestLapTime = lapTime;
    }
    if (prevBestLap !== null) {
      const delta = lapTime - prevBestLap;
      state.lastSectorDelta = delta;
      events.sectorDelta = delta;
    }
    state.currentLapTime = 0;
    state.sectorStartTime = 0;
    state.nextCheckpoint = 0;
    events.lapCompleted = true;

    if (state.lap >= state.totalLaps) {
      state.finished = true;
      events.raceFinished = true;
    } else {
      state.lap += 1;
    }
  }

  state.lastSegIndex = curSeg;

  // Live Race Standing (1st..6th) & Overtake Detection
  const prevPos = state.position;
  const playerTrackDist = TRACK_DATA.cumDist[curSeg];
  const playerProgress =
    (state.lap - 1) * TRACK_LENGTH +
    (curSeg > nSegs - 26 && state.nextCheckpoint === 0 ? playerTrackDist - TRACK_LENGTH : playerTrackDist);
  let aheadCount = 0;
  let closestBehindName: string | null = null;
  let closestBehindGap = Infinity;
  const startGridDist = TRACK_DATA.cumDist[nSegs - 10];
  for (let i = 0; i < state.rivals.length; i++) {
    const r = state.rivals[i];
    let rLapAdjusted = r.lap - 1;
    if (r.lap === 1 && r.dist > startGridDist - 20 && r.dist > TRACK_LENGTH * 0.75) {
      rLapAdjusted = -1;
    }
    const rProg = rLapAdjusted * TRACK_LENGTH + r.dist;
    if (rProg > playerProgress) {
      aheadCount++;
    } else {
      const gap = playerProgress - rProg;
      if (gap < closestBehindGap) {
        closestBehindGap = gap;
        closestBehindName = r.name;
      }
    }
  }
  state.position = 1 + aheadCount;
  if (state.raceStarted && state.totalTime > 1.0 && state.position < prevPos) {
    events.overtake = true;
    events.overtakeRivalName = closestBehindName;
  }

  return events;
}

export function calculateRaceScore(
  totalTimeSeconds: number,
  trackPack: ApexTrackPackId = 'grand-prix-day'
): number {
  const base = Math.max(100, Math.round(120000 / Math.max(12, totalTimeSeconds)));
  return trackPack === 'grand-prix-night' ? Math.round(base * 1.25) : base;
}

export function formatRaceTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins > 0) {
    return `${mins}:${secs.toFixed(2).padStart(5, '0')}`;
  }
  return `${secs.toFixed(2)}s`;
}
