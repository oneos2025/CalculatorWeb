import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyRecords } from './metrics.ts';
import {
  createInitialProgression,
  evaluateProgressionRun,
  getDailyTasksForDate,
  getUnlockedThemes,
  MILESTONES,
  purchaseAvatar,
  purchaseFrame,
  purchaseOrToggleExtra,
  STUDIO_THEMES,
} from './progression.ts';

describe('Progression, Daily Brief & Studio Accent Themes', () => {
  it('generates deterministic 3-slot daily tasks for a date', () => {
    const a = getDailyTasksForDate('2026-12-18');
    const b = getDailyTasksForDate('2026-12-18');
    assert.equal(a.length, 3);
    assert.deepEqual(a.map((c) => c.id), b.map((c) => c.id));
    assert.equal(a[0].slot, 0);
    assert.equal(a[1].slot, 1);
    assert.equal(a[2].slot, 2);
  });

  it('awards points, unlocks milestones, completes daily tasks, and unlocks new themes', () => {
    const records = createEmptyRecords();
    const initial = createInitialProgression('2026-12-18');
    const daily0 = getDailyTasksForDate('2026-12-18')[0];

    records[daily0.moduleId].runs = 1;
    records[daily0.moduleId].clears = 1;
    records[daily0.moduleId].bestValue = 2000;

    const result = evaluateProgressionRun(
      initial,
      records,
      { moduleId: daily0.moduleId, value: 2000, cleared: true },
      '2026-12-18'
    );

    assert.ok(result.xpGained >= 200);
    assert.ok(result.newlyCompletedTasks.some((c) => c.id === daily0.id));
    assert.ok(result.newlyUnlockedMilestones.some((a) => a.id === 'first-run'));
    assert.ok(result.newlyUnlockedMilestones.some((a) => a.id === 'first-clear'));
    assert.ok(result.newlyUnlockedMilestones.some((a) => a.id === 'daily-finisher'));
    assert.ok(getUnlockedThemes(result.nextState.xp).length >= 2);
    assert.ok(result.newlyUnlockedThemes.some((t) => t.id === STUDIO_THEMES[1].id));
  });

  it('resets daily completion when calendar date rolls over while preserving points and milestones', () => {
    const records = createEmptyRecords();
    const initial = createInitialProgression('2026-12-18');
    const daily0 = getDailyTasksForDate('2026-12-18')[0];
    records[daily0.moduleId].runs = 1;
    records[daily0.moduleId].bestValue = 1500;

    const day1 = evaluateProgressionRun(
      initial,
      records,
      { moduleId: daily0.moduleId, value: 1500, cleared: true },
      '2026-12-18'
    );

    const nextDay = evaluateProgressionRun(
      day1.nextState,
      records,
      { moduleId: 'four-line', value: 100, cleared: false },
      '2026-12-19'
    );

    assert.equal(nextDay.nextState.dailyDateKey, '2026-12-19');
    assert.ok(nextDay.nextState.unlockedMilestoneIds.includes('first-run'));
    assert.ok(nextDay.nextState.xp > day1.nextState.xp);
  });

  it('defines 8 sorted unlockable themes with 3D cabinet finish palettes', () => {
    assert.equal(STUDIO_THEMES.length, 8);
    for (let i = 1; i < STUDIO_THEMES.length; i++) {
      assert.ok(STUDIO_THEMES[i].unlockPoints > STUDIO_THEMES[i - 1].unlockPoints);
    }
    for (const theme of STUDIO_THEMES) {
      assert.ok(theme.cabinetFinish.label.length > 0);
      assert.match(theme.cabinetFinish.woodBaseHex, /^#[0-9a-f]{6}$/i);
      assert.match(theme.cabinetFinish.woodStreakHex, /^#[0-9a-f]{6}$/i);
    }
  });

  it('includes 17 milestones covering Drift Rink, Solaris, Strata, Aether, and Dusk Archery', () => {
    assert.equal(MILESTONES.length, 17);
    const ids = new Set(MILESTONES.map((m) => m.id));
    for (const id of [
      'drift-master',
      'solaris-ace',
      'strata-breaker',
      'aether-optic',
      'dusk-marksman',
    ]) {
      assert.ok(ids.has(id), `Expected milestone ${id}`);
    }

    const records = createEmptyRecords();
    records['dusk-archery'].bestValue = 850;
    const initial = createInitialProgression('2026-12-20');
    const res = evaluateProgressionRun(
      initial,
      records,
      { moduleId: 'dusk-archery', value: 850, cleared: true },
      '2026-12-20'
    );
    assert.ok(res.newlyUnlockedMilestones.some((m) => m.id === 'dusk-marksman'));
  });

  it('awards coins from runs and supports unlocking avatars, frames, and mutually exclusive trails', () => {
    const records = createEmptyRecords();
    const initial = createInitialProgression('2026-12-20');
    assert.equal(initial.coins, 100);
    assert.equal(purchaseAvatar(initial, 'crimson-racer'), null); // costs 120

    const res = evaluateProgressionRun(
      initial,
      records,
      { moduleId: 'dusk-archery', value: 600, cleared: true },
      '2026-12-20'
    );
    assert.ok(res.coinsGained >= 80);
    assert.equal(res.nextState.coins, initial.coins + res.coinsGained);

    const rich = { ...res.nextState, coins: 1000 };
    const withAvatar = purchaseAvatar(rich, 'crimson-racer')!;
    assert.equal(withAvatar.selectedAvatarId, 'crimson-racer');
    assert.equal(withAvatar.coins, 880);

    const withFrame = purchaseFrame(withAvatar, 'brass-ring')!;
    assert.equal(withFrame.selectedFrameId, 'brass-ring');
    assert.equal(withFrame.coins, 800);

    const withAurora = purchaseOrToggleExtra(withFrame, 'trail-aurora')!;
    assert.ok(withAurora.equippedExtraIds.includes('trail-aurora'));
    const withSolar = purchaseOrToggleExtra(withAurora, 'trail-solar')!;
    assert.ok(withSolar.equippedExtraIds.includes('trail-solar'));
    assert.equal(withSolar.equippedExtraIds.includes('trail-aurora'), false);
  });
});

