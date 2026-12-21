import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyRecords } from './metrics.ts';
import {
  claimCollectionTrophy,
  claimDailyCheckInBonus,
  COLLECTION_TROPHIES,
  createInitialProgression,
  DAILY_BUNDLE_BONUS_COINS,
  evaluateProgressionRun,
  getClaimableCollectionCount,
  getCollectionTrophyProgress,
  getDailyTasksForDate,
  getModuleMasteryTier,
  getPlayStreakMultiplier,
  getStudioMasterySummary,
  getUnlockedThemes,
  MILESTONES,
  purchaseAvatar,
  purchaseBanner,
  purchaseFrame,
  purchaseOrToggleExtra,
  purchaseTitle,
  STUDIO_EXTRAS,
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

  it('includes 18 milestones covering Drift Rink, Solaris, Strata, Aether, Dusk Archery, and Abyssal Trench', () => {
    assert.equal(MILESTONES.length, 18);
    const ids = new Set(MILESTONES.map((m) => m.id));
    for (const id of [
      'drift-master',
      'solaris-ace',
      'strata-breaker',
      'aether-optic',
      'dusk-marksman',
      'abyss-navigator',
    ]) {
      assert.ok(ids.has(id), `Expected milestone ${id}`);
    }

    const records = createEmptyRecords();
    records['dusk-archery'].bestValue = 850;
    records['abyssal-trench'].bestValue = 900;
    const initial = createInitialProgression('2026-12-20');
    const res = evaluateProgressionRun(
      initial,
      records,
      { moduleId: 'dusk-archery', value: 850, cleared: true },
      '2026-12-20'
    );
    assert.ok(res.newlyUnlockedMilestones.some((m) => m.id === 'dusk-marksman'));
    assert.ok(res.newlyUnlockedMilestones.some((m) => m.id === 'abyss-navigator'));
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

  it('tracks rising 7-day daily check-in bonus, up to 2x streak multiplier, and 150-coin daily bundle', () => {
    const start = createInitialProgression('2026-12-01');
    assert.equal(getPlayStreakMultiplier(0), 1);
    assert.equal(getPlayStreakMultiplier(1), 1);
    assert.equal(getPlayStreakMultiplier(7), 2);
    assert.equal(getPlayStreakMultiplier(12), 2);

    let state = start;
    const expectedRewards = [50, 75, 100, 125, 150, 175, 200];
    for (let i = 0; i < expectedRewards.length; i++) {
      const dateKey = `2026-12-0${i + 1}`;
      const res = claimDailyCheckInBonus(state, dateKey);
      assert.equal(res.claimed, true);
      assert.equal(res.coinsAwarded, expectedRewards[i]);
      assert.equal(res.streak, i + 1);
      const dup = claimDailyCheckInBonus(res.nextState, dateKey);
      assert.equal(dup.claimed, false);
      state = res.nextState;
    }
    assert.equal(getPlayStreakMultiplier(state.checkInStreak), 2);

    // Purchasing banner, title, and new 3D extras
    const withBanner = purchaseBanner(state, 'aurora-borealis')!;
    assert.equal(withBanner.selectedBannerId, 'aurora-borealis');
    const withTitle = purchaseTitle(withBanner, 'prism-drifter')!;
    assert.equal(withTitle.selectedTitleId, 'prism-drifter');
    assert.ok(STUDIO_EXTRAS.some((e) => e.id === 'drift-prism-ice'));
    assert.ok(STUDIO_EXTRAS.some((e) => e.id === 'chess-marble-obsidian'));
    assert.ok(STUDIO_EXTRAS.some((e) => e.id === 'hexa-aurora-crystal'));

    // Completing the 3rd daily brief triggers the one-time +150 bundle reward
    const records = createEmptyRecords();
    const tasks = getDailyTasksForDate('2026-12-07');
    const twoDone = {
      ...withTitle,
      dailyDateKey: '2026-12-07',
      completedDailyIds: [tasks[0].id, tasks[1].id],
    };
    const thirdRun = evaluateProgressionRun(
      twoDone,
      records,
      { moduleId: tasks[2].moduleId, value: 1200, cleared: true },
      '2026-12-07'
    );
    assert.equal(thirdRun.dailyBundleBonusCoins, DAILY_BUNDLE_BONUS_COINS);
    assert.equal(thirdRun.streakMultiplier, 2);
    assert.equal(thirdRun.nextState.dailyBundleClaimedDateKey, '2026-12-07');

    // Bundle does not fire twice on the same day
    const repeatRun = evaluateProgressionRun(
      thirdRun.nextState,
      records,
      { moduleId: tasks[2].moduleId, value: 1200, cleared: true },
      '2026-12-07'
    );
    assert.equal(repeatRun.dailyBundleBonusCoins, 0);
  });

  it('tracks Vault collection coin-bonus trophies and 30-module mastery tiers', () => {
    const start = createInitialProgression('2026-12-21');
    assert.equal(COLLECTION_TROPHIES.length, 6);
    assert.equal(getClaimableCollectionCount(start), 0);

    // Unlock 3 extras -> unlocks extras-1 (+60) and extras-3 (+120)
    const rich = {
      ...start,
      unlockedExtraIds: ['trail-aurora', 'drift-prism-ice', 'sub-bathysphere-gold'] as typeof start.unlockedExtraIds,
    };
    const list = getCollectionTrophyProgress(rich);
    const e1 = list.find((t) => t.id === 'extras-1')!;
    const e3 = list.find((t) => t.id === 'extras-3')!;
    const e6 = list.find((t) => t.id === 'extras-6')!;
    assert.equal(e1.unlocked, true);
    assert.equal(e3.unlocked, true);
    assert.equal(e6.unlocked, false);
    assert.equal(getClaimableCollectionCount(rich), 2);

    const claim1 = claimCollectionTrophy(rich, 'extras-1');
    assert.equal(claim1.claimed, true);
    assert.equal(claim1.coinsAwarded, 60);
    assert.equal(claim1.nextState.coins, rich.coins + 60);

    // Duplicate claim ignored
    const dup = claimCollectionTrophy(claim1.nextState, 'extras-1');
    assert.equal(dup.claimed, false);
    assert.equal(getClaimableCollectionCount(claim1.nextState), 1);

    // Mastery tiers across 30 modules
    assert.equal(getModuleMasteryTier({ runs: 0, clears: 0, bestValue: 0 }).tier, 'none');
    assert.equal(getModuleMasteryTier({ runs: 1, clears: 0, bestValue: 200 }).tier, 'bronze');
    assert.equal(getModuleMasteryTier({ runs: 2, clears: 1, bestValue: 500 }).tier, 'silver');
    assert.equal(getModuleMasteryTier({ runs: 3, clears: 3, bestValue: 900 }).tier, 'gold');
    assert.equal(getModuleMasteryTier({ runs: 6, clears: 5, bestValue: 2400 }).tier, 'apex');

    const records = createEmptyRecords();
    records['abyssal-trench'].runs = 2;
    records['abyssal-trench'].clears = 1;
    records['abyssal-trench'].bestValue = 800;
    records['pulse-dash'].runs = 7;
    records['pulse-dash'].clears = 5;
    records['pulse-dash'].bestValue = 2500;
    const summary = getStudioMasterySummary(records);
    assert.equal(summary.total, 30);
    assert.equal(summary.silver, 1);
    assert.equal(summary.apex, 1);
    assert.equal(summary.unplayed, 28);
    assert.ok(summary.masteredPct > 0);
  });
});

