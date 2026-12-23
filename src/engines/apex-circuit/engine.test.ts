import test from 'node:test';
import assert from 'node:assert/strict';
import {
  APEX_NIGHT_UNLOCK_PTS,
  calculateRaceScore,
  CHECKPOINT_SEGMENTS,
  createApexCircuitState,
  findNearestTrackSample,
  stepApexCircuit,
  TRACK_HALF_WIDTH,
  TRACK_POINTS,
} from './engine';

const idleInput = {
  throttle: false,
  brake: false,
  steerLeft: false,
  steerRight: false,
  boost: false,
};

test('car spawns cleanly on open track straight and survives idle without penalty', () => {
  const state = createApexCircuitState();
  const sample = findNearestTrackSample(state.car.x, state.car.y);
  assert.ok(sample.dist < 10);
  assert.equal(state.car.onTrack, true);

  for (let i = 0; i < 180; i++) {
    stepApexCircuit(state, 1 / 60, idleInput);
  }
  assert.equal(state.finished, false);
  assert.equal(state.raceStarted, false);
});

test('throttle accelerates car forward and boost increases speed', () => {
  const s1 = createApexCircuitState();
  for (let i = 0; i < 60; i++) {
    stepApexCircuit(s1, 1 / 60, { ...idleInput, throttle: true });
  }
  const normalSpeed = s1.car.speed;
  assert.ok(normalSpeed > 250);

  const s2 = createApexCircuitState();
  for (let i = 0; i < 60; i++) {
    stepApexCircuit(s2, 1 / 60, { ...idleInput, throttle: true, boost: true });
  }
  assert.ok(s2.car.speed > normalSpeed);
});

test('outer guardrail clamps car inside racing corridor', () => {
  const state = createApexCircuitState();
  state.car.x += 500;
  state.car.vx = 300;
  stepApexCircuit(state, 1 / 60, { ...idleInput, throttle: true });
  const nearest = findNearestTrackSample(state.car.x, state.car.y);
  assert.ok(nearest.dist <= TRACK_HALF_WIDTH + 54);
});

test('completing all checkpoints and crossing finish line advances laps and finishes race', () => {
  const state = createApexCircuitState();
  state.raceStarted = true;
  state.totalTime = 15;
  state.currentLapTime = 15;

  for (let lap = 1; lap <= 3; lap++) {
    for (const cpSeg of CHECKPOINT_SEGMENTS) {
      state.car.x = TRACK_POINTS[cpSeg].x;
      state.car.y = TRACK_POINTS[cpSeg].y;
      stepApexCircuit(state, 1 / 60, { ...idleInput, throttle: true });
    }
    // Position just before end of track, then step across finish line
    const preFinish = TRACK_POINTS[TRACK_POINTS.length - 3];
    state.car.x = preFinish.x;
    state.car.y = preFinish.y;
    state.lastSegIndex = TRACK_POINTS.length - 3;

    state.car.x = TRACK_POINTS[2].x;
    state.car.y = TRACK_POINTS[2].y;
    const ev = stepApexCircuit(state, 1 / 60, { ...idleInput, throttle: true });
    assert.equal(ev.lapCompleted, true);
    if (lap === 3) {
      assert.equal(ev.raceFinished, true);
      assert.equal(state.finished, true);
    }
  }
  assert.equal(state.lapTimes.length, 3);
  assert.ok(state.bestLapTime !== null && state.bestLapTime > 0);
});

test('rival racers advance along circuit once race starts and standing remains valid', () => {
  const state = createApexCircuitState();
  assert.equal(state.rivals.length, 5);
  assert.equal(state.position, 6);
  const startRivalDist = state.rivals[0].dist;

  for (let i = 0; i < 90; i++) {
    stepApexCircuit(state, 1 / 60, { ...idleInput, throttle: true });
  }
  assert.notEqual(state.rivals[0].dist, startRivalDist);
  assert.ok(state.position >= 1 && state.position <= 6);
});

test('slipstream drafting behind rival activates isDrafting and nitro cell refills boost', () => {
  const state = createApexCircuitState();
  const r = state.rivals[0];
  state.car.x = r.x - Math.cos(state.car.angle) * 80;
  state.car.y = r.y - Math.sin(state.car.angle) * 80;
  state.car.vx = Math.cos(state.car.angle) * 260;
  state.car.vy = Math.sin(state.car.angle) * 260;
  r.x = state.car.x + Math.cos(state.car.angle) * 80;
  r.y = state.car.y + Math.sin(state.car.angle) * 80;

  stepApexCircuit(state, 1 / 60, { ...idleInput, throttle: true });
  assert.equal(state.car.isDrafting, true);

  state.car.boostEnergy = 20;
  const cell = state.nitroCells[0];
  state.car.x = cell.x;
  state.car.y = cell.y;
  const ev = stepApexCircuit(state, 1 / 60, { ...idleInput, throttle: true });
  assert.equal(ev.nitroCellHit, true);
  assert.equal(cell.active, false);
  assert.ok(state.car.boostEnergy >= 60);
});

test('completing a drift triggers driftBoost turbo surge', () => {
  const state = createApexCircuitState();
  state.car.driftCharge = 70;
  state.car.driftFactor = 0.1;
  state.car.onTrack = true;
  state.car.vx = Math.cos(state.car.angle) * 240;
  state.car.vy = Math.sin(state.car.angle) * 240;
  const ev = stepApexCircuit(state, 1 / 60, { ...idleInput, throttle: true });
  assert.equal(ev.driftBoost, true);
  assert.ok(state.car.driftBoostTimer > 0.5);
});

test('Grand Prix Night pack unlocks at 750 pts, boosts rival speed, and adds 1.25x score bonus', () => {
  assert.equal(APEX_NIGHT_UNLOCK_PTS, 750);
  const day = createApexCircuitState('grand-prix-day');
  const night = createApexCircuitState('grand-prix-night');
  assert.equal(day.trackPack, 'grand-prix-day');
  assert.equal(night.trackPack, 'grand-prix-night');
  assert.ok(night.rivals[0].baseSpeed > day.rivals[0].baseSpeed);

  const dayScore = calculateRaceScore(90, 'grand-prix-day');
  const nightScore = calculateRaceScore(90, 'grand-prix-night');
  assert.equal(nightScore, Math.round(dayScore * 1.25));
});

test('high drift charge triggers Tier 2 Overdrive boost with longer surge', () => {
  const s1 = createApexCircuitState();
  s1.car.driftCharge = 55;
  s1.car.driftFactor = 0.1;
  s1.car.onTrack = true;
  s1.car.vx = Math.cos(s1.car.angle) * 240;
  s1.car.vy = Math.sin(s1.car.angle) * 240;
  const ev1 = stepApexCircuit(s1, 1 / 60, { ...idleInput, throttle: true });
  assert.equal(ev1.driftBoostTier, 1);

  const s2 = createApexCircuitState();
  s2.car.driftCharge = 92;
  s2.car.driftFactor = 0.1;
  s2.car.onTrack = true;
  s2.car.vx = Math.cos(s2.car.angle) * 240;
  s2.car.vy = Math.sin(s2.car.angle) * 240;
  const ev2 = stepApexCircuit(s2, 1 / 60, { ...idleInput, throttle: true });
  assert.equal(ev2.driftBoostTier, 2);
  assert.ok(s2.car.driftBoostTimer > s1.car.driftBoostTimer);
});

test('boost pad applies crisp impulse once per cooldown window', () => {
  const state = createApexCircuitState();
  const pad = state.boostPads[0];
  state.car.x = pad.x;
  state.car.y = pad.y;
  state.car.boostEnergy = 40;
  const ev1 = stepApexCircuit(state, 1 / 60, { ...idleInput, throttle: true });
  assert.equal(ev1.boostPadHit, true);
  assert.ok(state.padCooldown > 0.3);

  state.car.x = pad.x;
  state.car.y = pad.y;
  const ev2 = stepApexCircuit(state, 1 / 60, { ...idleInput, throttle: true });
  assert.equal(ev2.boostPadHit, false);
});

test('passing a rival emits overtake event with rival name', () => {
  const state = createApexCircuitState();
  state.raceStarted = true;
  state.totalTime = 3.0;
  state.position = 6;
  const aheadSeg = 60;
  state.car.x = TRACK_POINTS[aheadSeg].x;
  state.car.y = TRACK_POINTS[aheadSeg].y;
  state.lastSegIndex = aheadSeg;
  const ev = stepApexCircuit(state, 1 / 60, { ...idleInput, throttle: true });
  assert.equal(ev.overtake, true);
  assert.ok(state.position < 6);
  assert.ok(typeof ev.overtakeRivalName === 'string' && ev.overtakeRivalName.length > 0);
});


