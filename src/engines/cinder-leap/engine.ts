export interface Platform {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  hasChimney?: boolean;
  chimneyX?: number;
  chimneyBroken?: boolean;
  hasUpdraft?: boolean;
  updraftX?: number;
}

export interface Ember {
  id: number;
  x: number;
  y: number;
  collected: boolean;
  bobOffset: number;
  kind?: 'ember' | 'phoenix';
}

export interface RunnerParticle {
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

export interface CinderInput {
  jumpHeld: boolean;
  jumpJustPressed: boolean;
  jumpJustReleased: boolean;
  dashJustPressed: boolean;
  fastFallHeld?: boolean;
}

export interface CinderEvents {
  jumped: boolean;
  landed: boolean;
  dashed: boolean;
  emberCollected: boolean;
  phoenixCollected: boolean;
  chimneyShattered: boolean;
  updraftTriggered: boolean;
  slammed: boolean;
  hurt: boolean;
  ended: boolean;
  calloutText?: string;
  calloutColor?: string;
}

export interface CinderLeapState {
  width: number;
  height: number;
  elapsed: number;
  scrollSpeed: number;
  distance: number;
  score: number;
  bonusScore: number;
  embersCount: number;
  chimneysShattered: number;
  combo: number;
  comboTimer: number;
  hearts: number;
  maxHearts: number;
  invulnTimer: number;
  hitstopTimer: number;
  trauma: number;
  ended: boolean;
  nextId: number;
  player: {
    x: number;
    y: number;
    vy: number;
    width: number;
    height: number;
    grounded: boolean;
    coyoteTimer: number;
    jumpBufferTimer: number;
    canAirDash: boolean;
    dashTimer: number;
    isFastFalling: boolean;
    scaleX: number;
    scaleY: number;
    gaitPhase: number;
  };
  platforms: Platform[];
  embers: Ember[];
  particles: RunnerParticle[];
  particleCursor: number;
}

export const CINDER_WIDTH = 1200;
export const CINDER_HEIGHT = 720;
const GRAVITY = 2150;
const JUMP_VEL = -790;
const UPDRAFT_VEL = -990;
const FAST_FALL_VEL = 1040;
const MAX_PARTICLES = 140;

export function createCinderLeapState(width = CINDER_WIDTH, height = CINDER_HEIGHT): CinderLeapState {
  const particles: RunnerParticle[] = Array.from({ length: MAX_PARTICLES }, () => ({
    active: false,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    size: 3,
    life: 0,
    maxLife: 0.4,
    color: '#F59E0B',
  }));

  const state: CinderLeapState = {
    width,
    height,
    elapsed: 0,
    scrollSpeed: 310,
    distance: 0,
    score: 0,
    bonusScore: 0,
    embersCount: 0,
    chimneysShattered: 0,
    combo: 1,
    comboTimer: 0,
    hearts: 3,
    maxHearts: 3,
    invulnTimer: 0,
    hitstopTimer: 0,
    trauma: 0,
    ended: false,
    nextId: 1,
    player: {
      x: 240,
      y: height - 220,
      vy: 0,
      width: 34,
      height: 48,
      grounded: true,
      coyoteTimer: 0.1,
      jumpBufferTimer: 0,
      canAirDash: true,
      dashTimer: 0,
      isFastFalling: false,
      scaleX: 1,
      scaleY: 1,
      gaitPhase: 0,
    },
    platforms: [],
    embers: [],
    particles,
    particleCursor: 0,
  };

  // Long safe starting rooftop so player survives >4s without input
  state.platforms.push({
    id: state.nextId++,
    x: 0,
    y: height - 172,
    width: 1480,
    height: 220,
    hasChimney: false,
  });
  state.embers.push({ id: state.nextId++, x: 640, y: height - 225, collected: false, bobOffset: 0, kind: 'ember' });
  state.embers.push({ id: state.nextId++, x: 940, y: height - 265, collected: false, bobOffset: 1.5, kind: 'ember' });
  state.embers.push({ id: state.nextId++, x: 1180, y: height - 305, collected: false, bobOffset: 2.8, kind: 'phoenix' });

  generatePlatformsAhead(state);
  return state;
}

function emitParticle(
  state: CinderLeapState,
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

function generatePlatformsAhead(state: CinderLeapState) {
  if (state.platforms.length === 0) return;
  while (true) {
    const last = state.platforms[state.platforms.length - 1];
    if (!last || last.x + last.width > state.width + 640) break;

    const gap = 115 + Math.random() * Math.min(115, 45 + state.elapsed * 2.2);
    const nextWidth = 260 + Math.random() * 350;
    const prevY = last.y;
    const minY = state.height - 340;
    const maxY = state.height - 125;
    const deltaY = (Math.random() - 0.5) * 140;
    const nextY = Math.max(minY, Math.min(maxY, prevY + deltaY));
    const nextX = last.x + last.width + gap;

    const addChimney = nextWidth > 350 && Math.random() < 0.62;
    const chimneyX = nextX + nextWidth * (0.48 + Math.random() * 0.22);

    const addUpdraft = !addChimney && nextWidth > 290 && Math.random() < 0.36;
    const updraftX = nextX + nextWidth * 0.55;

    state.platforms.push({
      id: state.nextId++,
      x: nextX,
      y: nextY,
      width: nextWidth,
      height: state.height - nextY + 80,
      hasChimney: addChimney,
      chimneyX,
      chimneyBroken: false,
      hasUpdraft: addUpdraft,
      updraftX,
    });

    // Place lantern ember over gap
    if (Math.random() < 0.85) {
      state.embers.push({
        id: state.nextId++,
        x: nextX - gap * 0.5,
        y: Math.min(prevY, nextY) - 74,
        collected: false,
        bobOffset: Math.random() * Math.PI * 2,
        kind: 'ember',
      });
    }

    // Place high-arc phoenix ember over updraft vents or wide rooftops
    if (addUpdraft && updraftX !== undefined) {
      state.embers.push({
        id: state.nextId++,
        x: updraftX + 95,
        y: nextY - 210,
        collected: false,
        bobOffset: Math.random() * Math.PI * 2,
        kind: 'phoenix',
      });
      state.embers.push({
        id: state.nextId++,
        x: updraftX + 185,
        y: nextY - 190,
        collected: false,
        bobOffset: Math.random() * Math.PI * 2,
        kind: 'ember',
      });
    } else if (nextWidth > 320 && Math.random() < 0.65) {
      const isPhoenix = Math.random() < 0.2;
      state.embers.push({
        id: state.nextId++,
        x: nextX + nextWidth * 0.28,
        y: isPhoenix ? nextY - 115 : nextY - 50,
        collected: false,
        bobOffset: Math.random() * Math.PI * 2,
        kind: isPhoenix ? 'phoenix' : 'ember',
      });
    }
  }
}

export function stepCinderLeap(state: CinderLeapState, rawDt: number, input: CinderInput): CinderEvents {
  const events: CinderEvents = {
    jumped: false,
    landed: false,
    dashed: false,
    emberCollected: false,
    phoenixCollected: false,
    chimneyShattered: false,
    updraftTriggered: false,
    slammed: false,
    hurt: false,
    ended: false,
  };

  if (state.ended) return events;

  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  state.trauma = Math.max(0, state.trauma - dt * 2.2);

  for (let i = 0; i < state.particles.length; i++) {
    const p = state.particles[i];
    if (!p.active) continue;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 260 * dt;
    p.life -= dt;
    if (p.life <= 0) p.active = false;
  }

  if (state.hitstopTimer > 0) {
    state.hitstopTimer = Math.max(0, state.hitstopTimer - dt);
    return events;
  }

  state.elapsed += dt;
  state.invulnTimer = Math.max(0, state.invulnTimer - dt);
  if (state.comboTimer > 0) {
    state.comboTimer -= dt;
    if (state.comboTimer <= 0) state.combo = 1;
  }

  const pl = state.player;
  pl.scaleX += (1 - pl.scaleX) * Math.min(1, dt * 14);
  pl.scaleY += (1 - pl.scaleY) * Math.min(1, dt * 14);

  // Ramp scroll speed smoothly
  const targetSpeed = Math.min(560, 310 + state.elapsed * 4.6);
  state.scrollSpeed += (targetSpeed - state.scrollSpeed) * Math.min(1, dt * 2);

  const effectiveScroll = pl.dashTimer > 0 ? state.scrollSpeed * 1.92 : state.scrollSpeed;
  const dxScroll = effectiveScroll * dt;
  state.distance += dxScroll * 0.05;
  state.score = Math.floor(state.distance * 4) + state.bonusScore;

  // Move world left
  for (let i = state.platforms.length - 1; i >= 0; i--) {
    const pf = state.platforms[i];
    pf.x -= dxScroll;
    if (pf.chimneyX !== undefined) pf.chimneyX -= dxScroll;
    if (pf.updraftX !== undefined) pf.updraftX -= dxScroll;
    if (pf.x + pf.width < -160) {
      state.platforms.splice(i, 1);
    }
  }
  for (let i = state.embers.length - 1; i >= 0; i--) {
    const em = state.embers[i];
    em.x -= dxScroll;
    if (em.x < -80 || em.collected) {
      state.embers.splice(i, 1);
    }
  }
  generatePlatformsAhead(state);

  // Coyote time & jump buffer
  if (pl.grounded) {
    pl.coyoteTimer = 0.1;
    pl.canAirDash = true;
    pl.isFastFalling = false;
    pl.gaitPhase += dxScroll * 0.04;
  } else {
    pl.coyoteTimer = Math.max(0, pl.coyoteTimer - dt);
  }

  if (input.jumpJustPressed) {
    pl.jumpBufferTimer = 0.12;
  } else {
    pl.jumpBufferTimer = Math.max(0, pl.jumpBufferTimer - dt);
  }

  // Trigger jump
  if (pl.jumpBufferTimer > 0 && pl.coyoteTimer > 0) {
    pl.jumpBufferTimer = 0;
    pl.coyoteTimer = 0;
    pl.grounded = false;
    pl.isFastFalling = false;
    pl.vy = JUMP_VEL;
    pl.scaleX = 0.82;
    pl.scaleY = 1.24;
    for (let i = 0; i < 6; i++) {
      emitParticle(state, pl.x, pl.y + pl.height, -40 - Math.random() * 80, -20 - Math.random() * 70, 3.2, 0.3, '#CBD5E1');
    }
    events.jumped = true;
  }

  // Variable jump height cut
  if (input.jumpJustReleased && pl.vy < -180) {
    pl.vy *= 0.45;
  }

  // Air dash (shatters chimneys on contact!)
  if (input.dashJustPressed && pl.canAirDash && pl.dashTimer <= 0) {
    pl.canAirDash = false;
    pl.dashTimer = 0.2;
    pl.isFastFalling = false;
    pl.vy = -36;
    pl.scaleX = 1.3;
    pl.scaleY = 0.76;
    for (let i = 0; i < 10; i++) {
      emitParticle(state, pl.x, pl.y + pl.height * 0.5, -160 - Math.random() * 110, (Math.random() - 0.5) * 90, 3.6, 0.26, '#FB923C');
    }
    events.dashed = true;
  }

  if (pl.dashTimer > 0) {
    pl.dashTimer = Math.max(0, pl.dashTimer - dt);
    emitParticle(state, pl.x - 10, pl.y + pl.height * 0.5, -135, (Math.random() - 0.5) * 34, 3.1, 0.2, '#FDBA74');
  } else if (!pl.grounded && input.fastFallHeld) {
    pl.isFastFalling = true;
    pl.vy = Math.max(pl.vy + GRAVITY * dt * 1.9, FAST_FALL_VEL);
    pl.scaleX = 0.78;
    pl.scaleY = 1.24;
    if (Math.random() < 0.65) {
      emitParticle(state, pl.x + (Math.random() - 0.5) * 16, pl.y + 8, -40, -140, 2.6, 0.16, '#93C5FD');
    }
  } else {
    pl.isFastFalling = false;
    pl.vy += GRAVITY * dt;
  }

  const prevBottom = pl.y + pl.height;
  pl.y += pl.vy * dt;
  const newBottom = pl.y + pl.height;

  const wasGrounded = pl.grounded;
  pl.grounded = false;

  const plLeft = pl.x - pl.width * 0.42;
  const plRight = pl.x + pl.width * 0.42;

  for (let i = 0; i < state.platforms.length; i++) {
    const pf = state.platforms[i];
    if (plRight > pf.x && plLeft < pf.x + pf.width) {
      if (pl.vy >= 0 && prevBottom <= pf.y + 18 && newBottom >= pf.y) {
        pl.y = pf.y - pl.height;
        const wasSlam = pl.isFastFalling;
        pl.vy = 0;
        pl.grounded = true;
        pl.isFastFalling = false;
        if (!wasGrounded) {
          pl.scaleX = wasSlam ? 1.38 : 1.22;
          pl.scaleY = wasSlam ? 0.66 : 0.78;
          const burstCount = wasSlam ? 12 : 5;
          for (let j = 0; j < burstCount; j++) {
            emitParticle(
              state,
              pl.x + (Math.random() - 0.5) * (wasSlam ? 38 : 18),
              pf.y,
              (Math.random() - 0.5) * (wasSlam ? 260 : 110),
              -35 - Math.random() * (wasSlam ? 130 : 50),
              wasSlam ? 3.5 : 2.8,
              wasSlam ? 0.34 : 0.25,
              wasSlam ? '#FDBA74' : '#94A3B8'
            );
          }
          if (wasSlam) {
            state.trauma = Math.min(0.42, state.trauma + 0.18);
            events.slammed = true;
            events.calloutText = 'SLAM';
            events.calloutColor = '#38BDF8';
          }
          events.landed = true;
        }
      }
    }

    // Spring updraft vent launch
    if (pf.hasUpdraft && pf.updraftX !== undefined) {
      const ventDist = Math.abs(pl.x - pf.updraftX);
      if (ventDist < 36 && newBottom >= pf.y - 16 && pl.y < pf.y + 6 && pl.vy >= -120) {
        pl.y = pf.y - pl.height - 6;
        pl.vy = UPDRAFT_VEL;
        pl.grounded = false;
        pl.canAirDash = true;
        pl.isFastFalling = false;
        pl.scaleX = 0.76;
        pl.scaleY = 1.32;
        state.trauma = Math.min(0.32, state.trauma + 0.1);
        for (let u = 0; u < 14; u++) {
          emitParticle(
            state,
            pf.updraftX + (Math.random() - 0.5) * 32,
            pf.y - 4,
            (Math.random() - 0.5) * 90,
            -180 - Math.random() * 240,
            3.6,
            0.38,
            u % 2 === 0 ? '#38BDF8' : '#FEF08A'
          );
        }
        events.updraftTriggered = true;
        events.calloutText = 'UPDRAFT!';
        events.calloutColor = '#38BDF8';
      }
    }

    // Chimney obstacle collision or Dash-Through Shatter!
    if (pf.hasChimney && !pf.chimneyBroken && pf.chimneyX !== undefined) {
      const chLeft = pf.chimneyX - 16;
      const chRight = pf.chimneyX + 16;
      const chTop = pf.y - 44;
      if (plRight > chLeft && plLeft < chRight && newBottom > chTop + 6 && pl.y < pf.y) {
        if (pl.dashTimer > 0) {
          pf.chimneyBroken = true;
          state.chimneysShattered += 1;
          state.combo = Math.min(6, state.combo + 1);
          state.comboTimer = 4.0;
          const pts = 150 * state.combo;
          state.bonusScore += pts;
          state.score = Math.floor(state.distance * 4) + state.bonusScore;
          pl.canAirDash = true; // Dash-shatter chains keep flow blazing!
          state.hitstopTimer = 0.04;
          state.trauma = Math.min(0.5, state.trauma + 0.3);
          for (let k = 0; k < 18; k++) {
            emitParticle(
              state,
              pf.chimneyX + (Math.random() - 0.5) * 20,
              pf.y - 24 + (Math.random() - 0.5) * 18,
              80 + Math.random() * 220,
              -90 - Math.random() * 220,
              4.2,
              0.46,
              k % 3 === 0 ? '#F97316' : k % 2 === 0 ? '#FDE047' : '#B91C1C'
            );
          }
          events.chimneyShattered = true;
          events.calloutText = `SHATTER +${pts}`;
          events.calloutColor = '#FB923C';
        } else if (state.invulnTimer <= 0) {
          state.hearts = Math.max(0, state.hearts - 1);
          state.invulnTimer = 1.1;
          state.combo = 1;
          state.hitstopTimer = 0.05;
          state.trauma = 0.45;
          pl.vy = -420;
          for (let k = 0; k < 14; k++) {
            emitParticle(state, pl.x, pl.y + 20, (Math.random() - 0.5) * 240, -80 - Math.random() * 180, 3.6, 0.35, '#EF4444');
          }
          events.hurt = true;
          if (state.hearts <= 0) {
            state.ended = true;
            events.ended = true;
            return events;
          }
        }
      }
    }
  }

  // Collect lantern & golden phoenix embers (restores air dash!)
  for (let i = 0; i < state.embers.length; i++) {
    const em = state.embers[i];
    if (em.collected) continue;
    const dist = Math.hypot(pl.x - em.x, pl.y + pl.height * 0.5 - em.y);
    const isPhoenix = em.kind === 'phoenix';
    if (dist < (isPhoenix ? 42 : 36)) {
      em.collected = true;
      pl.canAirDash = true;
      state.embersCount += 1;
      state.combo = Math.min(6, state.combo + 1);
      state.comboTimer = 3.8;
      const pts = (isPhoenix ? 150 : 50) * state.combo;
      state.bonusScore += pts;
      state.score = Math.floor(state.distance * 4) + state.bonusScore;
      if (isPhoenix && state.hearts < state.maxHearts) {
        state.hearts += 1;
      }
      const pCount = isPhoenix ? 16 : 10;
      for (let k = 0; k < pCount; k++) {
        emitParticle(
          state,
          em.x,
          em.y,
          (Math.random() - 0.5) * (isPhoenix ? 260 : 190),
          (Math.random() - 0.5) * (isPhoenix ? 260 : 190),
          isPhoenix ? 4.0 : 3.4,
          isPhoenix ? 0.44 : 0.35,
          isPhoenix ? (k % 2 === 0 ? '#FEF08A' : '#22D3EE') : '#FBBF24'
        );
      }
      events.emberCollected = true;
      if (isPhoenix) {
        events.phoenixCollected = true;
        events.calloutText = `PHOENIX +${pts}`;
        events.calloutColor = '#22D3EE';
      }
    }
  }

  // Fall into chasm
  if (pl.y > state.height + 60) {
    state.hearts = 0;
    state.ended = true;
    state.trauma = 0.55;
    events.hurt = true;
    events.ended = true;
  }

  return events;
}
