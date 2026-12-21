export type TrenchPackId = 'biolum-reef' | 'abyss-midnight';

export const ABYSS_MIDNIGHT_UNLOCK_PTS = 900;
export const TRENCH_HALF_W = 11.5;
export const TRENCH_MIN_Y = 2.0;
export const TRENCH_MAX_Y = 12.2;
export const CRUSH_DEPTH_Y = 4.1;
export const SUB_RADIUS = 1.15;
export const RUN_TARGET_DISTANCE = 420;

export type TrenchItemKind = 'thermal-core' | 'salvage-crate';

export interface TrenchItem {
  id: number;
  kind: TrenchItemKind;
  x: number;
  y: number;
  z: number;
  collected: boolean;
  revealed: boolean;
}

export interface TrenchObstacle {
  id: number;
  kind: 'arch-pillar' | 'angler-drone';
  x: number;
  y: number;
  z: number;
  radius: number;
  patrolBaseX: number;
  patrolAmp: number;
  patrolSpeed: number;
  phase: number;
  hitCooldown: number;
}

export interface SonarPing {
  active: boolean;
  originZ: number;
  radius: number;
  maxRadius: number;
  cooldown: number;
}

export type TrenchEvent =
  | { type: 'collect'; kind: TrenchItemKind; x: number; y: number; z: number; points: number; combo: number }
  | { type: 'damage'; x: number; y: number; z: number; kind: 'rock' | 'angler' | 'pressure' }
  | { type: 'sonar' }
  | { type: 'finish'; won: boolean; score: number };

export interface AbyssalTrenchState {
  pack: TrenchPackId;
  subX: number;
  subY: number;
  subZ: number;
  vx: number;
  vy: number;
  roll: number;
  pitch: number;
  forwardSpeed: number;
  distance: number;
  depthMeters: number;
  hull: number;
  maxHull: number;
  pressure: number; // 0..100 warning meter
  boostFuel: number; // 0..100
  isBoosting: boolean;
  score: number;
  combo: number;
  comboTimer: number;
  coresCollected: number;
  cratesCollected: number;
  items: TrenchItem[];
  obstacles: TrenchObstacle[];
  sonar: SonarPing;
  elapsed: number;
  nextId: number;
  nextSpawnZ: number;
  hitFlash: number;
  ended: boolean;
  won: boolean;
  events: TrenchEvent[];
}

export interface AbyssalInput {
  moveX: number; // -1..1
  moveY: number; // -1..1 (positive = ascend)
  boost: boolean;
  triggerSonar: boolean;
  tempoScale?: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function createAbyssalTrenchState(
  pack: TrenchPackId = 'biolum-reef',
  seed = 20261221
): AbyssalTrenchState {
  const rand = createSeededRandom(seed + (pack === 'abyss-midnight' ? 7919 : 0));
  const state: AbyssalTrenchState = {
    pack,
    subX: 0,
    subY: 7.4,
    subZ: 0,
    vx: 0,
    vy: 0,
    roll: 0,
    pitch: 0,
    forwardSpeed: pack === 'abyss-midnight' ? 17.5 : 14.5,
    distance: 0,
    depthMeters: pack === 'abyss-midnight' ? 1650 : 980,
    hull: 100,
    maxHull: 100,
    pressure: 26,
    boostFuel: 100,
    isBoosting: false,
    score: 0,
    combo: 0,
    comboTimer: 0,
    coresCollected: 0,
    cratesCollected: 0,
    items: [],
    obstacles: [],
    sonar: { active: false, originZ: 0, radius: 0, maxRadius: 96, cooldown: 0 },
    elapsed: 0,
    nextId: 1,
    nextSpawnZ: -34,
    hitFlash: 0,
    ended: false,
    won: false,
    events: [],
  };

  // Pre-seed forward corridor with clear spawn sightline
  for (let i = 0; i < 11; i++) {
    spawnTrenchSlice(state, rand);
  }
  return state;
}

function spawnTrenchSlice(state: AbyssalTrenchState, rand: () => number): void {
  const z = state.nextSpawnZ;
  const isMidnight = state.pack === 'abyss-midnight';
  state.nextSpawnZ -= isMidnight ? 21 : 24;

  // Always place either a thermal core or salvage crate in a navigable lane
  const isCrate = rand() < 0.42;
  const itemX = (rand() * 2 - 1) * (TRENCH_HALF_W - 2.6);
  const itemY = 4.6 + rand() * 5.8;
  state.items.push({
    id: state.nextId++,
    kind: isCrate ? 'salvage-crate' : 'thermal-core',
    x: itemX,
    y: itemY,
    z,
    collected: false,
    revealed: !isCrate || !isMidnight,
  });

  // Occasionally add a bonus second core along a clean curve
  if (rand() < 0.35) {
    state.items.push({
      id: state.nextId++,
      kind: 'thermal-core',
      x: clamp(itemX + (rand() < 0.5 ? -3.4 : 3.4), -TRENCH_HALF_W + 2.5, TRENCH_HALF_W - 2.5),
      y: clamp(itemY + (rand() * 2 - 1) * 1.8, 4.3, 10.6),
      z: z - 8,
      collected: false,
      revealed: true,
    });
  }

  // Place basalt pillar opposite the item so corridor always stays navigable
  const pillarSide = itemX >= 0 ? -1 : 1;
  const pillarX = pillarSide * (2.6 + rand() * 5.4);
  state.obstacles.push({
    id: state.nextId++,
    kind: 'arch-pillar',
    x: pillarX,
    y: 4.8 + rand() * 4.5,
    z: z - 5,
    radius: 1.9 + rand() * 0.65,
    patrolBaseX: pillarX,
    patrolAmp: 0,
    patrolSpeed: 0,
    phase: 0,
    hitCooldown: 0,
  });

  // Angler drones patrol corridors in Abyss Midnight (and sparsely late in Standard)
  const spawnAngler = isMidnight ? rand() < 0.78 : state.distance > 140 && rand() < 0.25;
  if (spawnAngler) {
    const baseX = (rand() * 2 - 1) * 3.8;
    state.obstacles.push({
      id: state.nextId++,
      kind: 'angler-drone',
      x: baseX,
      y: 5.0 + rand() * 5.2,
      z: z - 12,
      radius: 1.25,
      patrolBaseX: baseX,
      patrolAmp: isMidnight ? 4.8 : 3.2,
      patrolSpeed: isMidnight ? 1.55 + rand() * 0.65 : 1.05,
      phase: rand() * Math.PI * 2,
      hitCooldown: 0,
    });
  }
}

export function calculateAbyssalScore(state: AbyssalTrenchState): number {
  const mult = state.pack === 'abyss-midnight' ? 1.25 : 1.0;
  const hullBonus = state.won ? Math.round(state.hull * 3) : 0;
  return Math.round((state.score + hullBonus) * mult);
}

export function stepAbyssalTrench(
  state: AbyssalTrenchState,
  rawDt: number,
  input: AbyssalInput
): void {
  state.events = [];
  if (state.ended) return;

  const tempo = clamp(input.tempoScale ?? 1, 0.65, 1.8);
  const dt = clamp(rawDt, 0.001, 0.05) * tempo;
  state.elapsed += dt;
  state.hitFlash = Math.max(0, state.hitFlash - dt * 2.4);

  if (state.comboTimer > 0) {
    state.comboTimer = Math.max(0, state.comboTimer - dt);
    if (state.comboTimer === 0) state.combo = 0;
  }

  // Boost fuel management
  const wantsBoost = input.boost && state.boostFuel > 4;
  state.isBoosting = wantsBoost;
  if (wantsBoost) {
    state.boostFuel = Math.max(0, state.boostFuel - 34 * dt);
  } else {
    state.boostFuel = Math.min(100, state.boostFuel + 12 * dt);
  }

  const baseSpeed = state.pack === 'abyss-midnight' ? 18.0 : 14.8;
  const progressRamp = clamp(state.distance / RUN_TARGET_DISTANCE, 0, 1) * 5.2;
  const targetForward = baseSpeed + progressRamp + (state.isBoosting ? 10.5 : 0);
  state.forwardSpeed += (targetForward - state.forwardSpeed) * Math.min(1, dt * 6);

  // Lateral & vertical buoyancy steering
  const maxStrafe = state.isBoosting ? 15.5 : 12.2;
  const targetVx = clamp(input.moveX, -1, 1) * maxStrafe;
  const targetVy = clamp(input.moveY, -1, 1) * 9.8;
  state.vx += (targetVx - state.vx) * Math.min(1, dt * 7.5);
  state.vy += (targetVy - state.vy) * Math.min(1, dt * 7.5);

  state.subX = clamp(state.subX + state.vx * dt, -TRENCH_HALF_W + 1.5, TRENCH_HALF_W - 1.5);
  state.subY = clamp(state.subY + state.vy * dt, TRENCH_MIN_Y, TRENCH_MAX_Y);
  state.subZ -= state.forwardSpeed * dt;
  state.distance += state.forwardSpeed * dt;

  // Tilt submarine smoothly into turns & pitch
  const targetRoll = -state.vx * 0.036;
  const targetPitch = state.vy * 0.042;
  state.roll += (targetRoll - state.roll) * Math.min(1, dt * 8);
  state.pitch += (targetPitch - state.pitch) * Math.min(1, dt * 8);

  // Depth & Trench Pressure gauge
  const packDepthBase = state.pack === 'abyss-midnight' ? 1650 : 980;
  state.depthMeters = Math.round(packDepthBase + state.distance * 3.1 + (TRENCH_MAX_Y - state.subY) * 28);
  const inCrushBand = state.subY < CRUSH_DEPTH_Y;
  const pressureTarget = inCrushBand
    ? clamp(62 + (CRUSH_DEPTH_Y - state.subY) * 24, 62, 100)
    : clamp(18 + (TRENCH_MAX_Y - state.subY) * 4.5 + (state.distance / RUN_TARGET_DISTANCE) * 18, 18, 68);
  state.pressure += (pressureTarget - state.pressure) * Math.min(1, dt * 2.4);

  if (state.pressure >= 82 && state.elapsed > 1.5) {
    state.hull = Math.max(0, state.hull - (state.pressure - 78) * 0.28 * dt);
    if (Math.random() < dt * 1.4) {
      state.events.push({ type: 'damage', x: state.subX, y: state.subY, z: state.subZ, kind: 'pressure' });
    }
  }

  // Distance score drip
  state.score += state.forwardSpeed * dt * (state.isBoosting ? 2.4 : 1.4);

  // Sonar Ping pulse
  state.sonar.cooldown = Math.max(0, state.sonar.cooldown - dt);
  if (input.triggerSonar && state.sonar.cooldown <= 0 && !state.sonar.active) {
    state.sonar.active = true;
    state.sonar.originZ = state.subZ;
    state.sonar.radius = 1;
    state.sonar.cooldown = 3.2;
    state.events.push({ type: 'sonar' });
  }
  if (state.sonar.active) {
    state.sonar.radius += 78 * dt;
    for (const item of state.items) {
      const dz = Math.abs(item.z - state.sonar.originZ);
      if (!item.revealed && dz <= state.sonar.radius + 4) {
        item.revealed = true;
      }
    }
    if (state.sonar.radius >= state.sonar.maxRadius) {
      state.sonar.active = false;
    }
  }

  // Dynamic deterministic refill ahead
  const rand = createSeededRandom(Math.floor(state.elapsed * 997) + state.nextId * 31);
  while (state.nextSpawnZ > state.subZ - 210 && state.distance + (state.subZ - state.nextSpawnZ) < RUN_TARGET_DISTANCE + 25) {
    spawnTrenchSlice(state, rand);
  }

  // Check item pickups
  for (const item of state.items) {
    if (item.collected) continue;
    const dx = item.x - state.subX;
    const dy = item.y - state.subY;
    const dz = item.z - state.subZ;
    const dist = Math.hypot(dx, dy, dz);
    if (dist <= SUB_RADIUS + (item.kind === 'salvage-crate' ? 1.55 : 1.35)) {
      item.collected = true;
      state.combo += 1;
      state.comboTimer = 4.2;
      const basePts = item.kind === 'salvage-crate' ? 140 : 85;
      const pts = Math.round(basePts * (1 + Math.min(state.combo - 1, 8) * 0.15));
      state.score += pts;
      if (item.kind === 'thermal-core') {
        state.coresCollected += 1;
        state.boostFuel = Math.min(100, state.boostFuel + 32);
        state.hull = Math.min(state.maxHull, state.hull + 4);
      } else {
        state.cratesCollected += 1;
      }
      state.events.push({
        type: 'collect',
        kind: item.kind,
        x: item.x,
        y: item.y,
        z: item.z,
        points: pts,
        combo: state.combo,
      });
    }
  }

  // Move patrolling angler drones & check collisions
  for (const obs of state.obstacles) {
    obs.hitCooldown = Math.max(0, obs.hitCooldown - dt);
    if (obs.kind === 'angler-drone') {
      obs.x = clamp(
        obs.patrolBaseX + Math.sin(state.elapsed * obs.patrolSpeed + obs.phase) * obs.patrolAmp,
        -TRENCH_HALF_W + 2.0,
        TRENCH_HALF_W - 2.0
      );
    }
    if (obs.hitCooldown > 0) continue;
    const dist = Math.hypot(obs.x - state.subX, obs.y - state.subY, obs.z - state.subZ);
    if (dist <= SUB_RADIUS + obs.radius * 0.85) {
      obs.hitCooldown = 1.1;
      const dmg = obs.kind === 'angler-drone' ? 24 : 18;
      state.hull = Math.max(0, state.hull - dmg);
      state.combo = 0;
      state.comboTimer = 0;
      state.hitFlash = 1;
      state.events.push({
        type: 'damage',
        x: obs.x,
        y: obs.y,
        z: obs.z,
        kind: obs.kind === 'angler-drone' ? 'angler' : 'rock',
      });
    }
  }

  // Prune items & obstacles passed behind camera
  state.items = state.items.filter((i) => !i.collected && i.z < state.subZ + 20);
  state.obstacles = state.obstacles.filter((o) => o.z < state.subZ + 22);

  // Check end conditions
  if (state.hull <= 0) {
    state.ended = true;
    state.won = false;
    state.events.push({ type: 'finish', won: false, score: calculateAbyssalScore(state) });
  } else if (state.distance >= RUN_TARGET_DISTANCE) {
    state.ended = true;
    state.won = true;
    state.events.push({ type: 'finish', won: true, score: calculateAbyssalScore(state) });
  }
}
