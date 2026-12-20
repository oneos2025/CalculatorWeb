export type DriftMode = 'ai-casual' | 'ai-tactician' | 'ai-master' | 'local-2p';
export type DriftArenaId = 'standard' | 'apex-arena';

export type DriftEventType = 'mallet_hit' | 'wall_hit' | 'bumper_hit' | 'goal_p1' | 'goal_p2' | 'end';

export interface DriftEvent {
  type: DriftEventType;
  x: number;
  z: number;
  intensity?: number;
}

export interface DriftMallet {
  x: number;
  z: number;
  vx: number;
  vz: number;
  radius: number;
}

export interface DriftPuck {
  x: number;
  z: number;
  vx: number;
  vz: number;
  radius: number;
}

export interface DriftRinkState {
  mode: DriftMode;
  arena: DriftArenaId;
  p1: DriftMallet; // Bottom seat (+z half)
  p2: DriftMallet; // Top seat (-z half)
  puck: DriftPuck;
  score1: number;
  score2: number;
  targetScore: number;
  rallyHits: number;
  maxPuckSpeed: number;
  resetTimer: number;
  lastScorer: 1 | 2 | null;
  status: 'playing' | 'ended';
  winner: 1 | 2 | null;
  shakeTrauma: number;
  events: DriftEvent[];
}

export interface DriftInput {
  p1TargetX?: number | null;
  p1TargetZ?: number | null;
  p1MoveX?: number;
  p1MoveZ?: number;
  p2MoveX?: number;
  p2MoveZ?: number;
}

export const RINK_HALF_W = 5.8;
export const RINK_HALF_L = 10.6;
export const GOAL_HALF_W = 2.05;
export const MALLET_RADIUS = 0.72;
export const PUCK_RADIUS = 0.46;
export const TARGET_GOALS = 7;

export const APEX_ARENA_UNLOCK_PTS = 650;
export const APEX_BUMPERS: readonly { x: number; z: number; radius: number }[] = [
  { x: -3.25, z: 0, radius: 0.58 },
  { x: 3.25, z: 0, radius: 0.58 },
];

const MAX_PUCK_SPEED = 29;
const MAX_PUCK_SPEED_APEX = 35;
const MAX_MALLET_SPEED = 21;
const PUCK_DRAG = 0.992;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function createDriftRinkState(
  mode: DriftMode = 'ai-tactician',
  arena: DriftArenaId = 'standard'
): DriftRinkState {
  return {
    mode,
    arena,
    p1: { x: 0, z: RINK_HALF_L - 2.3, vx: 0, vz: 0, radius: MALLET_RADIUS },
    p2: { x: 0, z: -RINK_HALF_L + 2.3, vx: 0, vz: 0, radius: MALLET_RADIUS },
    puck: { x: 0, z: 0, vx: 0, vz: 0, radius: PUCK_RADIUS },
    score1: 0,
    score2: 0,
    targetScore: TARGET_GOALS,
    rallyHits: 0,
    maxPuckSpeed: 0,
    resetTimer: 0,
    lastScorer: null,
    status: 'playing',
    winner: null,
    shakeTrauma: 0,
    events: [],
  };
}

export function servePuck(state: DriftRinkState, towardPlayer: 1 | 2): void {
  state.puck.x = 0;
  state.puck.z = towardPlayer === 1 ? 1.8 : -1.8;
  state.puck.vx = 0;
  state.puck.vz = 0;
  state.rallyHits = 0;
  state.p1.x = 0;
  state.p1.z = RINK_HALF_L - 2.3;
  state.p1.vx = 0;
  state.p1.vz = 0;
  state.p2.x = 0;
  state.p2.z = -RINK_HALF_L + 2.3;
  state.p2.vx = 0;
  state.p2.vz = 0;
}

function updateMalletToward(
  m: DriftMallet,
  targetX: number,
  targetZ: number,
  dt: number,
  isBottom: boolean,
  maxSpeed: number
): void {
  const minX = -RINK_HALF_W + m.radius + 0.08;
  const maxX = RINK_HALF_W - m.radius - 0.08;
  const minZ = isBottom ? m.radius + 0.14 : -RINK_HALF_L + m.radius + 0.08;
  const maxZ = isBottom ? RINK_HALF_L - m.radius - 0.08 : -m.radius - 0.14;

  const tx = clamp(targetX, minX, maxX);
  const tz = clamp(targetZ, minZ, maxZ);

  const dx = tx - m.x;
  const dz = tz - m.z;
  const dist = Math.hypot(dx, dz);
  if (dist < 0.001) {
    m.vx = 0;
    m.vz = 0;
    return;
  }
  const desiredSpeed = Math.min(maxSpeed, dist / Math.max(dt, 0.008));
  m.vx = (dx / dist) * desiredSpeed;
  m.vz = (dz / dist) * desiredSpeed;
  m.x = clamp(m.x + m.vx * dt, minX, maxX);
  m.z = clamp(m.z + m.vz * dt, minZ, maxZ);
}

function computeAiTarget(state: DriftRinkState): { x: number; z: number; maxSpeed: number } {
  const puck = state.puck;
  const isCasual = state.mode === 'ai-casual';
  const isMaster = state.mode === 'ai-master';
  const apexBoost = state.arena === 'apex-arena' ? (isCasual ? 1.0 : 2.1) : 0;
  const maxSpeed = (isCasual ? 9.8 : isMaster ? 18.8 : 14.0) + apexBoost;
  const leadTime = (isCasual ? 0.02 : isMaster ? 0.11 : 0.06) + (state.arena === 'apex-arena' ? 0.02 : 0);

  const predX = puck.x + puck.vx * leadTime;
  const predZ = puck.z + puck.vz * leadTime;

  // Puck in opponent half -> strike or intercept
  if (puck.z < 0.2) {
    // Stay behind puck so AI doesn't knock it into own goal
    if (predZ < state.p2.z - 0.15) {
      const dodgeSide = puck.x >= 0 ? -1.15 : 1.15;
      return {
        x: clamp(puck.x + dodgeSide, -RINK_HALF_W + 1.0, RINK_HALF_W - 1.0),
        z: Math.max(-RINK_HALF_L + 1.2, puck.z - 1.2),
        maxSpeed,
      };
    }
    const aimOffset = isMaster ? (state.p1.x > 0 ? 0.22 : -0.22) : 0;
    return {
      x: clamp(predX + aimOffset, -RINK_HALF_W + 0.9, RINK_HALF_W - 0.9),
      z: clamp(predZ - 0.2, -RINK_HALF_L + 1.0, -1.2),
      maxSpeed,
    };
  }

  // Puck on player's side -> guard center slot cleanly
  const guardX = clamp(predX * (isCasual ? 0.45 : isMaster ? 0.78 : 0.62), -GOAL_HALF_W - 0.4, GOAL_HALF_W + 0.4);
  const guardZ = isMaster ? -RINK_HALF_L + 2.45 : -RINK_HALF_L + 1.85;
  return { x: guardX, z: guardZ, maxSpeed };
}

function resolveMalletPuckCollision(state: DriftRinkState, m: DriftMallet): void {
  const puck = state.puck;
  const dx = puck.x - m.x;
  const dz = puck.z - m.z;
  const dist = Math.hypot(dx, dz);
  const minDist = m.radius + puck.radius;
  if (dist >= minDist || dist === 0) return;

  const nx = dx / dist;
  const nz = dz / dist;
  // Separate puck cleanly outside mallet
  puck.x = m.x + nx * (minDist + 0.015);
  puck.z = m.z + nz * (minDist + 0.015);

  const relVx = puck.vx - m.vx;
  const relVz = puck.vz - m.vz;
  const relNormal = relVx * nx + relVz * nz;

  const isApex = state.arena === 'apex-arena';
  const maxSpeed = isApex ? MAX_PUCK_SPEED_APEX : MAX_PUCK_SPEED;
  if (relNormal < 0) {
    const restitution = isApex ? 1.11 : 1.06;
    const impulse = -(1 + restitution) * relNormal;
    puck.vx += nx * impulse + m.vx * 0.34;
    puck.vz += nz * impulse + m.vz * 0.34;
  } else {
    // Gentle push even if mallet catches up from behind
    puck.vx += nx * 2.2 + m.vx * 0.28;
    puck.vz += nz * 2.2 + m.vz * 0.28;
  }

  const speed = Math.hypot(puck.vx, puck.vz);
  if (speed > maxSpeed) {
    const k = maxSpeed / speed;
    puck.vx *= k;
    puck.vz *= k;
  }
  state.rallyHits += 1;
  state.maxPuckSpeed = Math.max(state.maxPuckSpeed, Math.hypot(puck.vx, puck.vz));
  state.shakeTrauma = Math.min(1, state.shakeTrauma + clamp(speed / 45, 0.08, 0.35));
  state.events.push({
    type: 'mallet_hit',
    x: m.x + nx * m.radius,
    z: m.z + nz * m.radius,
    intensity: clamp(speed / maxSpeed, 0.25, 1),
  });
}

export function stepDriftRink(state: DriftRinkState, rawDt: number, input: DriftInput): void {
  state.events.length = 0;
  const dt = clamp(rawDt, 0.001, 0.05);
  state.shakeTrauma = Math.max(0, state.shakeTrauma - dt * 2.6);

  if (state.status !== 'playing') return;

  if (state.resetTimer > 0) {
    state.resetTimer = Math.max(0, state.resetTimer - dt);
    if (state.resetTimer <= 0 && state.lastScorer) {
      servePuck(state, state.lastScorer === 1 ? 2 : 1);
    }
    return;
  }

  const subSteps = 4;
  const sdt = dt / subSteps;

  for (let s = 0; s < subSteps; s++) {
    // P1 input (pointer target takes priority when active)
    if (typeof input.p1TargetX === 'number' && typeof input.p1TargetZ === 'number') {
      updateMalletToward(state.p1, input.p1TargetX, input.p1TargetZ, sdt, true, MAX_MALLET_SPEED);
    } else {
      const mx = clamp(input.p1MoveX ?? 0, -1, 1);
      const mz = clamp(input.p1MoveZ ?? 0, -1, 1);
      const tx = state.p1.x + mx * MAX_MALLET_SPEED * sdt;
      const tz = state.p1.z + mz * MAX_MALLET_SPEED * sdt;
      updateMalletToward(state.p1, tx, tz, sdt, true, MAX_MALLET_SPEED);
    }

    // P2 input (Local 2-Seat or Auto AI)
    if (state.mode === 'local-2p') {
      const mx = clamp(input.p2MoveX ?? 0, -1, 1);
      const mz = clamp(input.p2MoveZ ?? 0, -1, 1);
      const tx = state.p2.x + mx * MAX_MALLET_SPEED * sdt;
      const tz = state.p2.z + mz * MAX_MALLET_SPEED * sdt;
      updateMalletToward(state.p2, tx, tz, sdt, false, MAX_MALLET_SPEED);
    } else {
      const ai = computeAiTarget(state);
      updateMalletToward(state.p2, ai.x, ai.z, sdt, false, ai.maxSpeed);
    }

    // Move puck with low-friction airflow glide
    const puck = state.puck;
    puck.x += puck.vx * sdt;
    puck.z += puck.vz * sdt;
    const dragFactor = Math.pow(PUCK_DRAG, sdt * 60);
    puck.vx *= dragFactor;
    puck.vz *= dragFactor;

    // Collide mallets
    resolveMalletPuckCollision(state, state.p1);
    resolveMalletPuckCollision(state, state.p2);

    // Apex Arena kinetic deflector bumpers
    if (state.arena === 'apex-arena') {
      for (const b of APEX_BUMPERS) {
        const dx = puck.x - b.x;
        const dz = puck.z - b.z;
        const dist = Math.hypot(dx, dz);
        const minDist = puck.radius + b.radius;
        if (dist < minDist && dist > 0.0001) {
          const nx = dx / dist;
          const nz = dz / dist;
          puck.x = b.x + nx * (minDist + 0.02);
          puck.z = b.z + nz * (minDist + 0.02);
          const dot = puck.vx * nx + puck.vz * nz;
          if (dot < 0) {
            puck.vx = (puck.vx - 2 * dot * nx) * 1.12;
            puck.vz = (puck.vz - 2 * dot * nz) * 1.12;
          } else {
            puck.vx += nx * 6;
            puck.vz += nz * 6;
          }
          const spd = Math.hypot(puck.vx, puck.vz);
          if (spd > MAX_PUCK_SPEED_APEX) {
            const k = MAX_PUCK_SPEED_APEX / spd;
            puck.vx *= k;
            puck.vz *= k;
          }
          state.shakeTrauma = Math.min(1, state.shakeTrauma + 0.22);
          state.events.push({
            type: 'bumper_hit',
            x: b.x + nx * b.radius,
            z: b.z + nz * b.radius,
            intensity: clamp(spd / MAX_PUCK_SPEED_APEX, 0.35, 1),
          });
        }
      }
    }

    // Side rails
    const maxWallX = RINK_HALF_W - puck.radius;
    if (puck.x < -maxWallX) {
      puck.x = -maxWallX;
      puck.vx = Math.abs(puck.vx) * 0.94;
      state.events.push({ type: 'wall_hit', x: -RINK_HALF_W, z: puck.z, intensity: clamp(Math.abs(puck.vx) / 24, 0.2, 1) });
    } else if (puck.x > maxWallX) {
      puck.x = maxWallX;
      puck.vx = -Math.abs(puck.vx) * 0.94;
      state.events.push({ type: 'wall_hit', x: RINK_HALF_W, z: puck.z, intensity: clamp(Math.abs(puck.vx) / 24, 0.2, 1) });
    }

    // End walls & recessed goal mouths
    const inGoalMouth = Math.abs(puck.x) < GOAL_HALF_W - puck.radius * 0.28;
    const maxWallZ = RINK_HALF_L - puck.radius;

    if (puck.z < -maxWallZ) {
      if (inGoalMouth) {
        if (puck.z < -RINK_HALF_L - puck.radius * 0.45) {
          state.score1 += 1;
          state.lastScorer = 1;
          state.shakeTrauma = 0.85;
          state.events.push({ type: 'goal_p1', x: puck.x, z: -RINK_HALF_L });
          if (state.score1 >= state.targetScore) {
            state.status = 'ended';
            state.winner = 1;
            state.events.push({ type: 'end', x: 0, z: 0 });
          } else {
            state.resetTimer = 1.05;
          }
          return;
        }
      } else {
        puck.z = -maxWallZ;
        puck.vz = Math.abs(puck.vz) * 0.94;
        state.events.push({ type: 'wall_hit', x: puck.x, z: -RINK_HALF_L, intensity: clamp(Math.abs(puck.vz) / 24, 0.2, 1) });
      }
    } else if (puck.z > maxWallZ) {
      if (inGoalMouth) {
        if (puck.z > RINK_HALF_L + puck.radius * 0.45) {
          state.score2 += 1;
          state.lastScorer = 2;
          state.shakeTrauma = 0.85;
          state.events.push({ type: 'goal_p2', x: puck.x, z: RINK_HALF_L });
          if (state.score2 >= state.targetScore) {
            state.status = 'ended';
            state.winner = 2;
            state.events.push({ type: 'end', x: 0, z: 0 });
          } else {
            state.resetTimer = 1.05;
          }
          return;
        }
      } else {
        puck.z = maxWallZ;
        puck.vz = -Math.abs(puck.vz) * 0.94;
        state.events.push({ type: 'wall_hit', x: puck.x, z: RINK_HALF_L, intensity: clamp(Math.abs(puck.vz) / 24, 0.2, 1) });
      }
    }
  }
}

export function calculateDriftScore(state: DriftRinkState): number {
  const diffBonus =
    state.mode === 'ai-master' ? 450 : state.mode === 'ai-tactician' ? 240 : state.mode === 'ai-casual' ? 100 : 180;
  const winBonus = state.winner === 1 ? 600 + (state.targetScore - state.score2) * 110 : 0;
  const base = state.score1 * 180 + state.rallyHits * 25 + winBonus + (state.winner === 1 ? diffBonus : 0);
  return state.arena === 'apex-arena' ? Math.round(base * 1.25) : base;
}
