import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  APEX_BUMPERS,
  calculateDriftScore,
  createDriftRinkState,
  RINK_HALF_L,
  RINK_HALF_W,
  stepDriftRink,
  TARGET_GOALS,
} from './engine';

describe('Drift Rink 3D engine', () => {
  it('initializes mallets inside opposite halves with puck centered', () => {
    const s = createDriftRinkState('ai-tactician');
    assert.equal(s.score1, 0);
    assert.equal(s.score2, 0);
    assert.equal(s.puck.x, 0);
    assert.equal(s.puck.z, 0);
    assert.ok(s.p1.z > 0);
    assert.ok(s.p2.z < 0);
  });

  it('keeps mallet strictly clamped inside own half and side walls', () => {
    const s = createDriftRinkState('local-2p');
    for (let i = 0; i < 40; i++) {
      stepDriftRink(s, 0.02, { p1TargetX: 99, p1TargetZ: -20 });
    }
    assert.ok(s.p1.x <= RINK_HALF_W - s.p1.radius);
    assert.ok(s.p1.z >= s.p1.radius);
  });

  it('imparts upward velocity and emits mallet_hit event on impact', () => {
    const s = createDriftRinkState('local-2p');
    s.puck.x = 0;
    s.puck.z = 3.2;
    s.p1.x = 0;
    s.p1.z = 4.6;
    let sawHit = false;
    for (let i = 0; i < 20; i++) {
      stepDriftRink(s, 0.016, { p1TargetX: 0, p1TargetZ: 2.5 });
      if (s.events.some((e) => e.type === 'mallet_hit')) sawHit = true;
    }
    assert.equal(sawHit, true);
    assert.ok(s.puck.vz < -1);
    assert.ok(s.rallyHits >= 1);
  });

  it('bounces puck off left and right side rails with wall_hit event', () => {
    const s = createDriftRinkState('local-2p');
    s.puck.x = RINK_HALF_W - s.puck.radius - 0.1;
    s.puck.z = 0;
    s.puck.vx = 18;
    stepDriftRink(s, 0.02, {});
    assert.ok(s.puck.vx < 0);
    assert.ok(s.events.some((e) => e.type === 'wall_hit'));
  });

  it('scores goal_p1 when puck enters top goal mouth and ends match at targetScore', () => {
    const s = createDriftRinkState('ai-tactician');
    s.score1 = TARGET_GOALS - 1;
    s.puck.x = 0;
    s.puck.z = -RINK_HALF_L;
    s.puck.vz = -20;
    stepDriftRink(s, 0.03, {});
    assert.equal(s.score1, TARGET_GOALS);
    assert.equal(s.status, 'ended');
    assert.equal(s.winner, 1);
    assert.ok(s.events.some((e) => e.type === 'goal_p1'));
    assert.ok(s.events.some((e) => e.type === 'end'));
    assert.ok(calculateDriftScore(s) > 1000);
  });

  it('moves AI defender smoothly toward puck in AI mode', () => {
    const s = createDriftRinkState('ai-master');
    s.puck.x = 2.4;
    s.puck.z = -3.0;
    s.puck.vx = 0;
    s.puck.vz = -4;
    const startX = s.p2.x;
    for (let i = 0; i < 20; i++) {
      stepDriftRink(s, 0.016, {});
    }
    assert.ok(s.p2.x > startX + 0.5);
  });

  it('deflects puck off Apex Arena bumpers and awards 1.25x score bonus', () => {
    const std = createDriftRinkState('ai-master', 'standard');
    const apex = createDriftRinkState('ai-master', 'apex-arena');
    const b = APEX_BUMPERS[0];
    apex.puck.x = b.x + b.radius + apex.puck.radius - 0.05;
    apex.puck.z = b.z;
    apex.puck.vx = -22;
    apex.puck.vz = 0;
    stepDriftRink(apex, 0.016, {});
    assert.ok(apex.puck.vx > 0);
    assert.ok(apex.events.some((e) => e.type === 'bumper_hit'));

    std.score1 = 7;
    std.winner = 1;
    apex.score1 = 7;
    apex.winner = 1;
    assert.ok(calculateDriftScore(apex) > calculateDriftScore(std));
  });
});
