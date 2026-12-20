import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ARCHERY_NIGHT_UNLOCK_PTS,
  SHOOTER_POS,
  accuracyPercent,
  computeLaunchVelocity,
  createArcheryState,
  predictArrowArc,
  releaseArrow,
  scoreRing,
  stepArchery,
} from './engine';

describe('Dusk Archery Range 3D engine', () => {
  it('scores concentric rings accurately and tracks combo eligibility', () => {
    assert.equal(scoreRing(0.05).ring, 'X-Ring');
    assert.equal(scoreRing(0.05).basePoints, 100);
    assert.equal(scoreRing(0.05).isBullseye, true);
    assert.equal(scoreRing(0.28).ring, 'Gold');
    assert.equal(scoreRing(0.45).ring, 'Crimson');
    assert.equal(scoreRing(0.68).ring, 'Cobalt');
    assert.equal(scoreRing(0.92).ring, 'Ivory');
    assert.equal(scoreRing(0.92).keepsCombo, false);
  });

  it('scales arrow velocity with draw charge and deflects arc with crosswind', () => {
    const low = computeLaunchVelocity(0, 0.05, 0.2);
    const full = computeLaunchVelocity(0, 0.05, 1.0);
    assert.ok(full.speed > low.speed + 20);

    const calmArc = predictArrowArc(0, 0.08, 1.0, 0);
    const windyArc = predictArrowArc(0, 0.08, 1.0, 5.5);
    assert.ok(windyArc.length > 4);
    assert.ok(windyArc[windyArc.length - 1].x > calmArc[calmArc.length - 1].x + 0.5);
  });

  it('registers a direct bullseye hit on the center target with zero tunneling', () => {
    const st = createArcheryState(42);
    st.windX = 0;
    st.windTargetX = 0;
    st.windTimer = 999;

    const center = st.targets.find((t) => t.id === 2)!;
    // Aim straight at target center with slight upward compensation for gravity
    const dx = center.x - (SHOOTER_POS.x + 0.14);
    const dz = Math.abs(center.z - (SHOOTER_POS.z - 0.55));
    const speed = computeLaunchVelocity(0, 0, 1).speed;
    const flightT = dz / speed;
    const drop = 0.5 * 8.4 * flightT * flightT;
    const dy = center.y + drop - (SHOOTER_POS.y - 0.05);

    st.aimYaw = Math.atan2(-dx, dz);
    st.aimPitch = Math.atan2(dy, Math.hypot(dx, dz));
    const arrow = releaseArrow(st, 1.0);
    assert.ok(arrow);

    let hitEvent = false;
    for (let i = 0; i < 60; i++) {
      stepArchery(st, 0.03);
      if (st.events.some((e) => e.type === 'hit' && e.targetId === 2)) {
        hitEvent = true;
        break;
      }
    }

    assert.equal(hitEvent, true);
    assert.ok(st.score >= 75);
    assert.equal(st.hits, 1);
    assert.equal(accuracyPercent(st), 100);
  });

  it('advances rounds and shifts crosswind after each quota of 5 shots', () => {
    const st = createArcheryState(99);
    assert.equal(st.round, 1);
    for (let i = 0; i < 5; i++) {
      releaseArrow(st, 0.9);
    }
    assert.equal(st.round, 2);
    assert.equal(st.shotsInRound, 0);
    assert.ok(st.events.some((e) => e.type === 'round_up' && e.round === 2));
  });

  it('grants +1 bonus arrow when ringing a hanging brass bell', () => {
    const st = createArcheryState(7);
    st.windX = 0;
    st.windTargetX = 0;
    st.windTimer = 999;

    const bell = st.targets.find((t) => t.id === 7)!;
    bell.moveAmp = 0;
    bell.x = bell.baseX;
    bell.y = bell.baseY;

    const dx = bell.x - (SHOOTER_POS.x + 0.14);
    const dz = Math.abs(bell.z - (SHOOTER_POS.z - 0.55));
    const speed = computeLaunchVelocity(0, 0, 1).speed;
    const flightT = dz / speed;
    const drop = 0.5 * 8.4 * flightT * flightT;
    const dy = bell.y + drop - (SHOOTER_POS.y - 0.05);

    st.aimYaw = Math.atan2(-dx, dz);
    st.aimPitch = Math.atan2(dy, Math.hypot(dx, dz));
    const before = st.arrowsLeft;
    releaseArrow(st, 1.0);
    assert.equal(st.arrowsLeft, before - 1);

    for (let i = 0; i < 60; i++) {
      stepArchery(st, 0.03);
      if (st.bellsHit > 0) break;
    }

    assert.equal(st.bellsHit, 1);
    assert.equal(st.arrowsLeft, before); // Refunded +1 bonus arrow!
  });

  it('ends the session once arrows are exhausted and all arrows land', () => {
    const st = createArcheryState(11);
    st.arrowsLeft = 1;
    st.aimPitch = -0.35; // Aim straight into the turf
    releaseArrow(st, 0.4);
    assert.equal(st.phase, 'playing');

    let ended = false;
    for (let i = 0; i < 60; i++) {
      stepArchery(st, 0.04);
      if (st.events.some((e) => e.type === 'session_end')) {
        ended = true;
        break;
      }
    }
    assert.equal(ended, true);
    assert.equal(st.phase, 'ended');
  });

  it('unlocks Night Lantern Range at 850 pts and applies 1.25x score bonus on hits', () => {
    assert.equal(ARCHERY_NIGHT_UNLOCK_PTS, 850);
    const dusk = createArcheryState(42, 'dusk-valley');
    const night = createArcheryState(42, 'night-lantern');
    assert.equal(night.pack, 'night-lantern');

    for (const st of [dusk, night]) {
      st.windX = 0;
      st.windTargetX = 0;
      st.windTimer = 999;
      const center = st.targets.find((t) => t.id === 2)!;
      const dx = center.x - (SHOOTER_POS.x + 0.14);
      const dz = Math.abs(center.z - (SHOOTER_POS.z - 0.55));
      const speed = computeLaunchVelocity(0, 0, 1).speed;
      const flightT = dz / speed;
      const drop = 0.5 * 8.4 * flightT * flightT;
      const dy = center.y + drop - (SHOOTER_POS.y - 0.05);
      st.aimYaw = Math.atan2(-dx, dz);
      st.aimPitch = Math.atan2(dy, Math.hypot(dx, dz));
      releaseArrow(st, 1.0);
      for (let i = 0; i < 60; i++) {
        stepArchery(st, 0.03);
        if (st.hits > 0) break;
      }
    }

    assert.ok(dusk.score > 0);
    assert.equal(night.score, Math.round(dusk.score * 1.25));
  });
});
