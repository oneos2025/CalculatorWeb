import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateAbyssalScore,
  createAbyssalTrenchState,
  CRUSH_DEPTH_Y,
  RUN_TARGET_DISTANCE,
  stepAbyssalTrench,
} from './engine.ts';

describe('Abyssal Trench 3D engine', () => {
  it('initializes with clear forward corridor, hull, and stage pack speeds', () => {
    const reef = createAbyssalTrenchState('biolum-reef', 42);
    const midnight = createAbyssalTrenchState('abyss-midnight', 42);
    assert.equal(reef.hull, 100);
    assert.ok(reef.items.length > 0);
    assert.ok(reef.obstacles.length > 0);
    assert.ok(midnight.forwardSpeed > reef.forwardSpeed);
    assert.ok(midnight.obstacles.some((o) => o.kind === 'angler-drone'));
  });

  it('triggers expanding sonar ping that reveals hidden salvage crates', () => {
    const state = createAbyssalTrenchState('abyss-midnight', 99);
    state.items.push({
      id: 9999,
      kind: 'salvage-crate',
      x: 0,
      y: 7,
      z: -30,
      collected: false,
      revealed: false,
    });

    stepAbyssalTrench(state, 0.03, { moveX: 0, moveY: 0, boost: false, triggerSonar: true });
    assert.equal(state.sonar.active, true);
    assert.ok(state.events.some((e) => e.type === 'sonar'));

    for (let i = 0; i < 30; i++) {
      stepAbyssalTrench(state, 0.04, { moveX: 0, moveY: 0, boost: false, triggerSonar: false });
    }
    const crate = state.items.find((i) => i.id === 9999);
    assert.equal(crate?.revealed, true);
  });

  it('collects thermal cores & salvage crates with combo and completes run at target distance', () => {
    const state = createAbyssalTrenchState('biolum-reef', 7);
    state.boostFuel = 40;
    state.obstacles = [];
    state.items = [
      { id: 1, kind: 'thermal-core', x: 0, y: state.subY, z: state.subZ - 0.5, collected: false, revealed: true },
      { id: 2, kind: 'salvage-crate', x: 0, y: state.subY, z: state.subZ - 1.5, collected: false, revealed: true },
    ];

    for (let i = 0; i < 10; i++) {
      stepAbyssalTrench(state, 0.04, { moveX: 0, moveY: 0, boost: false, triggerSonar: false });
    }
    assert.equal(state.coresCollected, 1);
    assert.equal(state.cratesCollected, 1);
    assert.equal(state.combo, 2);
    assert.ok(state.boostFuel > 40);

    // Advance straight to finish
    state.distance = RUN_TARGET_DISTANCE - 1;
    for (let i = 0; i < 4; i++) {
      stepAbyssalTrench(state, 0.05, { moveX: 0, moveY: 0, boost: true, triggerSonar: false });
    }
    assert.equal(state.ended, true);
    assert.equal(state.won, true);
    assert.ok(calculateAbyssalScore(state) > 300);
  });

  it('raises trench pressure gauge and drains hull inside the crush-depth band', () => {
    const state = createAbyssalTrenchState('biolum-reef', 12);
    state.obstacles = [];
    state.items = [];
    state.subY = CRUSH_DEPTH_Y - 1.8;
    state.elapsed = 3;

    for (let i = 0; i < 60; i++) {
      stepAbyssalTrench(state, 0.04, { moveX: 0, moveY: -1, boost: false, triggerSonar: false });
    }
    assert.ok(state.pressure > 82);
    assert.ok(state.hull < 100);
  });
});
