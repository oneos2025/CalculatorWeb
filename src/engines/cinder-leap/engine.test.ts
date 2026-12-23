import test from 'node:test';
import assert from 'node:assert/strict';
import { createCinderLeapState, stepCinderLeap } from './engine';

const idleInput = {
  jumpHeld: false,
  jumpJustPressed: false,
  jumpJustReleased: false,
  dashJustPressed: false,
};

test('runner survives first 3 seconds on starting rooftop without input', () => {
  const state = createCinderLeapState();
  for (let i = 0; i < 180; i++) {
    stepCinderLeap(state, 1 / 60, idleInput);
  }
  assert.equal(state.ended, false);
  assert.ok(state.distance > 0);
});

test('coyote time allows jumping shortly after leaving ledge', () => {
  const state = createCinderLeapState();
  state.player.grounded = false;
  state.player.coyoteTimer = 0.08;
  const ev = stepCinderLeap(state, 1 / 60, {
    ...idleInput,
    jumpHeld: true,
    jumpJustPressed: true,
  });
  assert.equal(ev.jumped, true);
  assert.ok(state.player.vy < 0);
});

test('early jump release cuts upward velocity', () => {
  const state = createCinderLeapState();
  stepCinderLeap(state, 1 / 60, { ...idleInput, jumpHeld: true, jumpJustPressed: true });
  const peakVel = state.player.vy;
  stepCinderLeap(state, 1 / 60, { ...idleInput, jumpJustReleased: true });
  assert.ok(state.player.vy > peakVel * 0.6);
});

test('falling below viewport triggers reachable session end', () => {
  const state = createCinderLeapState();
  state.platforms = [];
  state.player.grounded = false;
  state.player.y = state.height + 100;
  const ev = stepCinderLeap(state, 1 / 60, idleInput);
  assert.equal(ev.ended, true);
  assert.equal(state.ended, true);
});

test('dashing through a chimney shatters it, grants bonus score, and refreshes air dash', () => {
  const state = createCinderLeapState();
  const pf = state.platforms[0];
  pf.hasChimney = true;
  pf.chimneyX = state.player.x + 8;
  pf.chimneyBroken = false;
  state.player.y = pf.y - state.player.height;
  state.player.dashTimer = 0.16;
  state.player.canAirDash = false;
  const beforeScore = state.bonusScore;

  const ev = stepCinderLeap(state, 1 / 60, idleInput);
  assert.equal(ev.chimneyShattered, true);
  assert.equal(pf.chimneyBroken, true);
  assert.equal(state.chimneysShattered, 1);
  assert.equal(state.player.canAirDash, true);
  assert.ok(state.bonusScore > beforeScore);
});

test('spring updraft vent launches courier upward and restores air dash', () => {
  const state = createCinderLeapState();
  const pf = state.platforms[0];
  pf.hasUpdraft = true;
  pf.updraftX = state.player.x + 6;
  state.player.y = pf.y - state.player.height;
  state.player.vy = 0;
  state.player.canAirDash = false;

  const ev = stepCinderLeap(state, 1 / 60, idleInput);
  assert.equal(ev.updraftTriggered, true);
  assert.ok(state.player.vy < -800);
  assert.equal(state.player.canAirDash, true);
});

test('phoenix ember restores a missing heart and awards higher bonus', () => {
  const state = createCinderLeapState();
  state.hearts = 2;
  state.embers.push({
    id: 999,
    x: state.player.x + 5,
    y: state.player.y + state.player.height * 0.5,
    collected: false,
    bobOffset: 0,
    kind: 'phoenix',
  });

  const ev = stepCinderLeap(state, 1 / 60, idleInput);
  assert.equal(ev.phoenixCollected, true);
  assert.equal(state.hearts, 3);
  assert.ok(state.bonusScore >= 300);
});

test('fast-fall slam drops quickly and emits slammed event on touchdown', () => {
  const state = createCinderLeapState();
  const pf = state.platforms[0];
  state.player.grounded = false;
  state.player.y = pf.y - state.player.height - 8;
  state.player.vy = 0;

  const ev = stepCinderLeap(state, 1 / 60, { ...idleInput, fastFallHeld: true });
  assert.equal(ev.slammed, true);
  assert.equal(state.player.grounded, true);
});

