import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createInitialHubPrefs,
  MAX_RECENT_MODULES,
  recordRecentModule,
  toggleFavorite,
} from './hubPrefs';

describe('hubPrefs', () => {
  it('starts empty', () => {
    const prefs = createInitialHubPrefs();
    assert.deepEqual(prefs.favoriteIds, []);
    assert.deepEqual(prefs.recentIds, []);
  });

  it('toggles favorites on and off without mutating previous state', () => {
    const p0 = createInitialHubPrefs();
    const p1 = toggleFavorite(p0, 'drift-rink');
    assert.deepEqual(p0.favoriteIds, []);
    assert.deepEqual(p1.favoriteIds, ['drift-rink']);

    const p2 = toggleFavorite(p1, 'pulse-dash');
    assert.deepEqual(p2.favoriteIds, ['pulse-dash', 'drift-rink']);

    const p3 = toggleFavorite(p2, 'drift-rink');
    assert.deepEqual(p3.favoriteIds, ['pulse-dash']);
  });

  it('records recently played modules with deduplication and most-recent-first order', () => {
    let prefs = createInitialHubPrefs();
    prefs = recordRecentModule(prefs, 'drift-rink');
    prefs = recordRecentModule(prefs, 'pulse-dash');
    prefs = recordRecentModule(prefs, 'apex-circuit');
    prefs = recordRecentModule(prefs, 'drift-rink');
    assert.deepEqual(prefs.recentIds, ['drift-rink', 'apex-circuit', 'pulse-dash']);
  });

  it('caps recently played modules at MAX_RECENT_MODULES', () => {
    const ids = [
      'drift-rink',
      'pulse-dash',
      'apex-circuit',
      'cinder-leap',
      'iron-orbit',
      'tank-bastion',
      'golf-links',
      'billiards-club',
    ] as const;
    let prefs = createInitialHubPrefs();
    for (const id of ids) {
      prefs = recordRecentModule(prefs, id);
    }
    assert.equal(prefs.recentIds.length, MAX_RECENT_MODULES);
    assert.equal(prefs.recentIds[0], 'billiards-club');
    assert.ok(!prefs.recentIds.includes('drift-rink'));
  });
});
