export type ArcheryPhase = 'playing' | 'ended';
export type ArcheryTargetKind = 'butt' | 'slider' | 'bell';
export type ArcheryRangePackId = 'dusk-valley' | 'night-lantern';
export const ARCHERY_NIGHT_UNLOCK_PTS = 850;

export interface ArcheryTarget {
  id: number;
  kind: ArcheryTargetKind;
  baseX: number;
  baseY: number;
  x: number;
  y: number;
  z: number;
  radius: number;
  moveAmp: number;
  moveSpeed: number;
  movePhase: number;
  roundMin: number;
  hitCount: number;
  hitFlash: number;
  /** Temporary respawn cooldown for brass bells */
  cooldown: number;
}

export interface ArcheryArrow {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  stuck: boolean;
  stuckTargetId: number | null;
  stuckOffsetX: number;
  stuckOffsetY: number;
  stuckDepth: number;
  ring: string;
  points: number;
  age: number;
}

export type ArcheryEvent =
  | { type: 'release'; speed: number; charge: number }
  | { type: 'hit'; targetId: number; x: number; y: number; z: number; ring: string; points: number; isBullseye: boolean; isBell: boolean }
  | { type: 'miss'; x: number; y: number; z: number }
  | { type: 'round_up'; round: number; windX: number }
  | { type: 'wind_shift'; windX: number }
  | { type: 'session_end'; score: number; bullseyes: number };

export interface ArcheryState {
  phase: ArcheryPhase;
  pack: ArcheryRangePackId;
  round: number;
  maxRounds: number;
  shotsInRound: number;
  shotsPerRound: number;
  arrowsLeft: number;
  totalShots: number;
  hits: number;
  bullseyes: number;
  bellsHit: number;
  score: number;
  combo: number;
  bestCombo: number;
  windX: number;
  windTargetX: number;
  windTimer: number;
  drawCharge: number;
  isDrawing: boolean;
  aimYaw: number;
  aimPitch: number;
  recoil: number;
  lastCallout: string;
  lastPoints: number;
  lastCalloutTimer: number;
  targets: ArcheryTarget[];
  arrows: ArcheryArrow[];
  nextArrowId: number;
  elapsed: number;
  seed: number;
  events: ArcheryEvent[];
}

export const SHOOTER_POS = { x: 0, y: 1.62, z: 0 } as const;
export const GRAVITY = 8.4; // Slightly tuned alpine gravity for crisp ballistic arcs
export const WIND_ACCEL_SCALE = 0.56;
export const MIN_LAUNCH_SPEED = 24;
export const MAX_LAUNCH_SPEED = 66;
export const BERM_Z = -56;
export const MAX_ARROWS_STUCK = 32;

function nextRand(state: ArcheryState): number {
  state.seed = (state.seed * 1664525 + 1013904223) >>> 0;
  return state.seed / 4294967296;
}

export function createInitialTargets(): ArcheryTarget[] {
  return [
    // Round 1: Static timber butts at clear staggered depths
    {
      id: 1,
      kind: 'butt',
      baseX: -4.2,
      baseY: 1.75,
      x: -4.2,
      y: 1.75,
      z: -20,
      radius: 1.05,
      moveAmp: 0,
      moveSpeed: 0,
      movePhase: 0,
      roundMin: 1,
      hitCount: 0,
      hitFlash: 0,
      cooldown: 0,
    },
    {
      id: 2,
      kind: 'butt',
      baseX: 0.4,
      baseY: 1.85,
      x: 0.4,
      y: 1.85,
      z: -27,
      radius: 1.05,
      moveAmp: 0,
      moveSpeed: 0,
      movePhase: 0,
      roundMin: 1,
      hitCount: 0,
      hitFlash: 0,
      cooldown: 0,
    },
    {
      id: 3,
      kind: 'butt',
      baseX: 5.0,
      baseY: 1.8,
      x: 5.0,
      y: 1.8,
      z: -22,
      radius: 1.05,
      moveAmp: 0,
      moveSpeed: 0,
      movePhase: 0,
      roundMin: 1,
      hitCount: 0,
      hitFlash: 0,
      cooldown: 0,
    },
    // Round 2: Sliding rail targets
    {
      id: 4,
      kind: 'slider',
      baseX: -1.8,
      baseY: 2.05,
      x: -1.8,
      y: 2.05,
      z: -33,
      radius: 1.0,
      moveAmp: 4.4,
      moveSpeed: 0.85,
      movePhase: 0.2,
      roundMin: 2,
      hitCount: 0,
      hitFlash: 0,
      cooldown: 0,
    },
    {
      id: 5,
      kind: 'slider',
      baseX: 2.8,
      baseY: 2.3,
      x: 2.8,
      y: 2.3,
      z: -41,
      radius: 1.08,
      moveAmp: 5.2,
      moveSpeed: 1.05,
      movePhase: 2.1,
      roundMin: 2,
      hitCount: 0,
      hitFlash: 0,
      cooldown: 0,
    },
    // Round 3: Deep crest target
    {
      id: 6,
      kind: 'butt',
      baseX: 0,
      baseY: 2.6,
      x: 0,
      y: 2.6,
      z: -47,
      radius: 1.15,
      moveAmp: 0,
      moveSpeed: 0,
      movePhase: 0,
      roundMin: 3,
      hitCount: 0,
      hitFlash: 0,
      cooldown: 0,
    },
    // Bonus hanging brass bells (always active, +120 pts & +1 arrow!)
    {
      id: 7,
      kind: 'bell',
      baseX: -7.0,
      baseY: 3.8,
      x: -7.0,
      y: 3.8,
      z: -24,
      radius: 0.56,
      moveAmp: 0.9,
      moveSpeed: 1.2,
      movePhase: 0.7,
      roundMin: 1,
      hitCount: 0,
      hitFlash: 0,
      cooldown: 0,
    },
    {
      id: 8,
      kind: 'bell',
      baseX: 7.4,
      baseY: 4.1,
      x: 7.4,
      y: 4.1,
      z: -31,
      radius: 0.56,
      moveAmp: 1.1,
      moveSpeed: 1.35,
      movePhase: 2.8,
      roundMin: 2,
      hitCount: 0,
      hitFlash: 0,
      cooldown: 0,
    },
  ];
}

export function createArcheryState(seed = 20261220, pack: ArcheryRangePackId = 'dusk-valley'): ArcheryState {
  const state: ArcheryState = {
    phase: 'playing',
    pack,
    round: 1,
    maxRounds: 3,
    shotsInRound: 0,
    shotsPerRound: 5,
    arrowsLeft: 15,
    totalShots: 0,
    hits: 0,
    bullseyes: 0,
    bellsHit: 0,
    score: 0,
    combo: 0,
    bestCombo: 0,
    windX: 1.2,
    windTargetX: 1.2,
    windTimer: 7.5,
    drawCharge: 0,
    isDrawing: false,
    aimYaw: 0,
    aimPitch: 0.045,
    recoil: 0,
    lastCallout: '',
    lastPoints: 0,
    lastCalloutTimer: 0,
    targets: createInitialTargets(),
    arrows: [],
    nextArrowId: 1,
    elapsed: 0,
    seed: seed >>> 0,
    events: [],
  };
  return state;
}

export function scoreRing(normalizedDist: number): { ring: string; basePoints: number; isBullseye: boolean; keepsCombo: boolean } {
  if (normalizedDist <= 0.16) {
    return { ring: 'X-Ring', basePoints: 100, isBullseye: true, keepsCombo: true };
  }
  if (normalizedDist <= 0.34) {
    return { ring: 'Gold', basePoints: 75, isBullseye: false, keepsCombo: true };
  }
  if (normalizedDist <= 0.56) {
    return { ring: 'Crimson', basePoints: 50, isBullseye: false, keepsCombo: true };
  }
  if (normalizedDist <= 0.78) {
    return { ring: 'Cobalt', basePoints: 30, isBullseye: false, keepsCombo: false };
  }
  return { ring: 'Ivory', basePoints: 15, isBullseye: false, keepsCombo: false };
}

export function computeLaunchVelocity(yaw: number, pitch: number, charge: number): { vx: number; vy: number; vz: number; speed: number } {
  const c = Math.max(0, Math.min(1, charge));
  const eased = 1 - Math.pow(1 - c, 1.65);
  const speed = MIN_LAUNCH_SPEED + (MAX_LAUNCH_SPEED - MIN_LAUNCH_SPEED) * eased;
  const cosP = Math.cos(pitch);
  const vx = -Math.sin(yaw) * cosP * speed;
  const vy = Math.sin(pitch) * speed;
  const vz = -Math.cos(yaw) * cosP * speed;
  return { vx, vy, vz, speed };
}

/**
 * Predicts ballistic flight points for the subtle sight-arc indicator during full draw.
 */
export function predictArrowArc(
  yaw: number,
  pitch: number,
  charge: number,
  windX: number,
  steps = 12,
  dt = 0.055
): Array<{ x: number; y: number; z: number }> {
  const { vx: ivx, vy: ivy, vz: ivz } = computeLaunchVelocity(yaw, pitch, charge);
  let x = SHOOTER_POS.x + 0.18;
  let y = SHOOTER_POS.y - 0.04;
  let z = SHOOTER_POS.z - 0.45;
  let vx = ivx;
  let vy = ivy;
  let vz = ivz;
  const pts: Array<{ x: number; y: number; z: number }> = [];
  for (let i = 0; i < steps; i++) {
    vx += windX * WIND_ACCEL_SCALE * dt;
    vy -= GRAVITY * dt;
    x += vx * dt;
    y += vy * dt;
    z += vz * dt;
    if (y < 0.05 || z < BERM_Z) break;
    pts.push({ x, y, z });
  }
  return pts;
}

export function releaseArrow(state: ArcheryState, chargeOverride?: number): ArcheryArrow | null {
  if (state.phase !== 'playing' || state.arrowsLeft <= 0) return null;
  const charge = Math.max(0.18, Math.min(1, chargeOverride ?? state.drawCharge));
  const { vx, vy, vz, speed } = computeLaunchVelocity(state.aimYaw, state.aimPitch, charge);

  const arrow: ArcheryArrow = {
    id: state.nextArrowId++,
    x: SHOOTER_POS.x + 0.14 * Math.cos(state.aimYaw),
    y: SHOOTER_POS.y - 0.05,
    z: SHOOTER_POS.z - 0.55,
    vx,
    vy,
    vz,
    stuck: false,
    stuckTargetId: null,
    stuckOffsetX: 0,
    stuckOffsetY: 0,
    stuckDepth: 0.12,
    ring: '',
    points: 0,
    age: 0,
  };

  state.arrows.push(arrow);
  state.arrowsLeft -= 1;
  state.totalShots += 1;
  state.shotsInRound += 1;
  state.drawCharge = 0;
  state.isDrawing = false;
  state.recoil = 1.0;

  // Trim oldest stuck arrows to keep scene light
  const stuckCount = state.arrows.filter((a) => a.stuck).length;
  if (stuckCount > MAX_ARROWS_STUCK) {
    const idx = state.arrows.findIndex((a) => a.stuck);
    if (idx !== -1) state.arrows.splice(idx, 1);
  }

  state.events.push({ type: 'release', speed, charge });

  // Advance round after quota
  if (state.shotsInRound >= state.shotsPerRound && state.round < state.maxRounds) {
    state.round += 1;
    state.shotsInRound = 0;
    const baseMaxWind = state.round === 2 ? 4.4 : 6.4;
    const maxWind = state.pack === 'night-lantern' ? baseMaxWind + 1.8 : baseMaxWind;
    state.windTargetX = Number(((nextRand(state) * 2 - 1) * maxWind).toFixed(1));
    state.events.push({ type: 'round_up', round: state.round, windX: state.windTargetX });
  }

  return arrow;
}

export function stepArchery(state: ArcheryState, dt: number): void {
  state.events = [];
  const safeDt = Math.max(0, Math.min(0.06, dt));
  if (safeDt === 0) return;

  state.elapsed += safeDt;
  state.recoil = Math.max(0, state.recoil - safeDt * 4.5);
  state.lastCalloutTimer = Math.max(0, state.lastCalloutTimer - safeDt);

  // Smooth wind gusts
  state.windTimer -= safeDt;
  if (state.phase === 'playing' && state.windTimer <= 0) {
    const baseMaxWind = state.round === 1 ? 2.6 : state.round === 2 ? 4.6 : 6.6;
    const maxWind = state.pack === 'night-lantern' ? baseMaxWind + 1.8 : baseMaxWind;
    state.windTargetX = Number(((nextRand(state) * 2 - 1) * maxWind).toFixed(1));
    state.windTimer = 5.5 + nextRand(state) * 4.0;
    state.events.push({ type: 'wind_shift', windX: state.windTargetX });
  }
  state.windX += (state.windTargetX - state.windX) * Math.min(1, safeDt * 1.4);

  // Draw charge ramp
  if (state.phase === 'playing' && state.isDrawing && state.arrowsLeft > 0) {
    state.drawCharge = Math.min(1, state.drawCharge + safeDt * 1.25);
  }

  // Update active targets
  for (const t of state.targets) {
    t.hitFlash = Math.max(0, t.hitFlash - safeDt * 3.5);
    t.cooldown = Math.max(0, t.cooldown - safeDt);
    if (t.moveAmp > 0 && state.elapsed >= 0) {
      if (t.kind === 'slider') {
        t.x = t.baseX + Math.sin(state.elapsed * t.moveSpeed + t.movePhase) * t.moveAmp;
      } else if (t.kind === 'bell') {
        t.x = t.baseX + Math.sin(state.elapsed * t.moveSpeed + t.movePhase) * t.moveAmp * 0.65;
        t.y = t.baseY + Math.cos(state.elapsed * t.moveSpeed * 1.3 + t.movePhase) * 0.22;
      }
    }
  }

  // Integrate arrows with sub-stepping for zero tunneling
  const subSteps = 3;
  const subDt = safeDt / subSteps;

  for (const arrow of state.arrows) {
    arrow.age += safeDt;
    if (arrow.stuck) {
      if (arrow.stuckTargetId !== null) {
        const tgt = state.targets.find((t) => t.id === arrow.stuckTargetId);
        if (tgt) {
          arrow.x = tgt.x + arrow.stuckOffsetX;
          arrow.y = tgt.y + arrow.stuckOffsetY;
          arrow.z = tgt.z + arrow.stuckDepth;
        }
      }
      continue;
    }

    for (let s = 0; s < subSteps; s++) {
      const prevX = arrow.x;
      const prevY = arrow.y;
      const prevZ = arrow.z;

      arrow.vx += state.windX * WIND_ACCEL_SCALE * subDt;
      arrow.vy -= GRAVITY * subDt;
      arrow.x += arrow.vx * subDt;
      arrow.y += arrow.vy * subDt;
      arrow.z += arrow.vz * subDt;

      // Test plane crossing against active targets
      let hitTarget: ArcheryTarget | null = null;
      let hitX = arrow.x;
      let hitY = arrow.y;
      let hitDist = 0;

      for (const t of state.targets) {
        if (t.roundMin > state.round || t.cooldown > 0) continue;
        if (prevZ >= t.z && arrow.z <= t.z) {
          const denom = prevZ - arrow.z;
          const frac = denom > 1e-6 ? (prevZ - t.z) / denom : 1;
          const ix = prevX + (arrow.x - prevX) * frac;
          const iy = prevY + (arrow.y - prevY) * frac;
          const dist = Math.hypot(ix - t.x, iy - t.y);
          if (dist <= t.radius + 0.04) {
            hitTarget = t;
            hitX = ix;
            hitY = iy;
            hitDist = dist;
            break;
          }
        }
      }

      if (hitTarget) {
        arrow.stuck = true;
        arrow.stuckTargetId = hitTarget.id;
        arrow.stuckOffsetX = hitX - hitTarget.x;
        arrow.stuckOffsetY = hitY - hitTarget.y;
        arrow.stuckDepth = 0.22;
        arrow.x = hitX;
        arrow.y = hitY;
        arrow.z = hitTarget.z + arrow.stuckDepth;

        hitTarget.hitCount += 1;
        hitTarget.hitFlash = 1;
        state.hits += 1;

        if (hitTarget.kind === 'bell') {
          hitTarget.cooldown = 3.5;
          arrow.stuckTargetId = null; // bell swings cleanly; arrow drops out after chime
          arrow.age = 99; // fade fast
          state.bellsHit += 1;
          state.combo += 1;
          state.bestCombo = Math.max(state.bestCombo, state.combo);
          const baseBellPts = 120 + Math.min(state.combo - 1, 5) * 20;
          const pts = state.pack === 'night-lantern' ? Math.round(baseBellPts * 1.25) : baseBellPts;
          state.score += pts;
          state.arrowsLeft += 1;
          arrow.ring = 'Brass Bell';
          arrow.points = pts;
          state.lastCallout = 'Brass Bell · +1 Arrow';
          state.lastPoints = pts;
          state.lastCalloutTimer = 1.9;
          state.events.push({
            type: 'hit',
            targetId: hitTarget.id,
            x: hitX,
            y: hitY,
            z: hitTarget.z,
            ring: 'Brass Bell',
            points: pts,
            isBullseye: false,
            isBell: true,
          });
        } else {
          const rNorm = Math.min(1, hitDist / hitTarget.radius);
          const res = scoreRing(rNorm);
          if (res.isBullseye) state.bullseyes += 1;
          if (res.keepsCombo) {
            state.combo += 1;
            state.bestCombo = Math.max(state.bestCombo, state.combo);
          } else {
            state.combo = 0;
          }
          const comboBonus = res.keepsCombo ? Math.min(state.combo - 1, 5) * 15 : 0;
          const distBonus = Math.abs(hitTarget.z) >= 38 ? 20 : Math.abs(hitTarget.z) >= 28 ? 10 : 0;
          const rawPts = res.basePoints + comboBonus + distBonus;
          const pts = state.pack === 'night-lantern' ? Math.round(rawPts * 1.25) : rawPts;
          state.score += pts;
          arrow.ring = res.ring;
          arrow.points = pts;
          state.lastCallout = `${res.ring}${comboBonus > 0 ? ` · ${state.combo}×` : ''}`;
          state.lastPoints = pts;
          state.lastCalloutTimer = 1.7;
          state.events.push({
            type: 'hit',
            targetId: hitTarget.id,
            x: hitX,
            y: hitY,
            z: hitTarget.z,
            ring: res.ring,
            points: pts,
            isBullseye: res.isBullseye,
            isBell: false,
          });
        }
        break;
      }

      // Ground or earthen back berm stop
      if (arrow.y <= 0.08 || arrow.z <= BERM_Z) {
        arrow.stuck = true;
        arrow.y = Math.max(0.08, arrow.y);
        arrow.z = Math.max(BERM_Z, arrow.z);
        state.combo = 0;
        state.lastCallout = 'Wide';
        state.lastPoints = 0;
        state.lastCalloutTimer = 1.1;
        state.events.push({ type: 'miss', x: arrow.x, y: arrow.y, z: arrow.z });
        break;
      }
    }
  }

  // End session cleanly once no arrows left and all fired arrows have landed
  if (
    state.phase === 'playing' &&
    state.arrowsLeft <= 0 &&
    state.arrows.every((a) => a.stuck || a.age > 5)
  ) {
    state.phase = 'ended';
    state.events.push({
      type: 'session_end',
      score: state.score,
      bullseyes: state.bullseyes,
    });
  }
}

export function accuracyPercent(state: ArcheryState): number {
  if (state.totalShots === 0) return 0;
  return Math.round((state.hits / state.totalShots) * 100);
}
