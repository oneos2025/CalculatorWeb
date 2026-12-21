export type ModuleId =
  | 'iron-orbit'
  | 'cinder-leap'
  | 'tilesmith'
  | 'four-line'
  | 'apex-circuit'
  | 'prism-pop'
  | 'serpent'
  | 'word-vault'
  | 'pulse-dash'
  | 'grand-chess'
  | 'sky-ace'
  | 'dune-rally'
  | 'tunnel-rush-3d'
  | 'tank-bastion'
  | 'voxel-tower'
  | 'golf-links'
  | 'billiards-club'
  | 'bowling-alley'
  | 'alpine-slalom'
  | 'harbor-patrol'
  | 'mech-arena'
  | 'cube-cascade'
  | 'marble-labyrinth'
  | 'star-trench'
  | 'solaris-table'
  | 'strata-breaker'
  | 'aether-relay'
  | 'drift-rink'
  | 'dusk-archery'
  | 'abyssal-trench';

export const TIMED_MODULES: ReadonlySet<ModuleId> = new Set<ModuleId>([
  'apex-circuit',
  'dune-rally',
  'alpine-slalom',
  'harbor-patrol',
]);

export interface ModuleRecord {
  bestValue: number;
  bestTimeMs?: number | null;
  runs: number;
  clears: number;
  lastRunAt: string | null;
}

export type ModuleRecords = Record<ModuleId, ModuleRecord>;

const STORAGE_KEY = 'studio_metrics_v1';

export function createEmptyRecords(): ModuleRecords {
  return {
    'iron-orbit': { bestValue: 0, runs: 0, clears: 0, lastRunAt: null },
    'cinder-leap': { bestValue: 0, runs: 0, clears: 0, lastRunAt: null },
    'tilesmith': { bestValue: 0, runs: 0, clears: 0, lastRunAt: null },
    'four-line': { bestValue: 0, runs: 0, clears: 0, lastRunAt: null },
    'apex-circuit': { bestValue: 0, bestTimeMs: null, runs: 0, clears: 0, lastRunAt: null },
    'prism-pop': { bestValue: 0, runs: 0, clears: 0, lastRunAt: null },
    'serpent': { bestValue: 0, runs: 0, clears: 0, lastRunAt: null },
    'word-vault': { bestValue: 0, runs: 0, clears: 0, lastRunAt: null },
    'pulse-dash': { bestValue: 0, runs: 0, clears: 0, lastRunAt: null },
    'grand-chess': { bestValue: 0, runs: 0, clears: 0, lastRunAt: null },
    'sky-ace': { bestValue: 0, runs: 0, clears: 0, lastRunAt: null },
    'dune-rally': { bestValue: 0, bestTimeMs: null, runs: 0, clears: 0, lastRunAt: null },
    'tunnel-rush-3d': { bestValue: 0, runs: 0, clears: 0, lastRunAt: null },
    'tank-bastion': { bestValue: 0, runs: 0, clears: 0, lastRunAt: null },
    'voxel-tower': { bestValue: 0, runs: 0, clears: 0, lastRunAt: null },
    'golf-links': { bestValue: 0, runs: 0, clears: 0, lastRunAt: null },
    'billiards-club': { bestValue: 0, runs: 0, clears: 0, lastRunAt: null },
    'bowling-alley': { bestValue: 0, runs: 0, clears: 0, lastRunAt: null },
    'alpine-slalom': { bestValue: 0, bestTimeMs: null, runs: 0, clears: 0, lastRunAt: null },
    'harbor-patrol': { bestValue: 0, bestTimeMs: null, runs: 0, clears: 0, lastRunAt: null },
    'mech-arena': { bestValue: 0, runs: 0, clears: 0, lastRunAt: null },
    'cube-cascade': { bestValue: 0, runs: 0, clears: 0, lastRunAt: null },
    'marble-labyrinth': { bestValue: 0, runs: 0, clears: 0, lastRunAt: null },
    'star-trench': { bestValue: 0, runs: 0, clears: 0, lastRunAt: null },
    'solaris-table': { bestValue: 0, runs: 0, clears: 0, lastRunAt: null },
    'strata-breaker': { bestValue: 0, runs: 0, clears: 0, lastRunAt: null },
    'aether-relay': { bestValue: 0, runs: 0, clears: 0, lastRunAt: null },
    'drift-rink': { bestValue: 0, runs: 0, clears: 0, lastRunAt: null },
    'dusk-archery': { bestValue: 0, runs: 0, clears: 0, lastRunAt: null },
    'abyssal-trench': { bestValue: 0, runs: 0, clears: 0, lastRunAt: null },
  };
}

export function loadModuleRecords(): ModuleRecords {
  const base = createEmptyRecords();
  if (typeof window === 'undefined') return base;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<ModuleRecords>;
    (Object.keys(base) as ModuleId[]).forEach((id) => {
      if (parsed[id] && typeof parsed[id] === 'object') {
        const rawBestTime = parsed[id]?.bestTimeMs;
        base[id] = {
          bestValue: Number(parsed[id]?.bestValue) || 0,
          bestTimeMs:
            typeof rawBestTime === 'number' && Number.isFinite(rawBestTime) && rawBestTime > 0
              ? rawBestTime
              : null,
          runs: Number(parsed[id]?.runs) || 0,
          clears: Number(parsed[id]?.clears) || 0,
          lastRunAt: parsed[id]?.lastRunAt ?? null,
        };
      }
    });
  } catch {
    // Ignore invalid storage
  }
  return base;
}

export function recordModuleOutcome(
  moduleId: ModuleId,
  value: number,
  cleared: boolean = false,
  timeMs?: number
): { records: ModuleRecords; isNewBest: boolean } {
  const records = loadModuleRecords();
  const prev = records[moduleId];
  const roundedValue = Math.max(0, Math.round(value));
  const validTimeMs =
    typeof timeMs === 'number' && Number.isFinite(timeMs) && timeMs > 0
      ? Math.round(timeMs)
      : null;

  let nextBestTime = prev.bestTimeMs ?? null;
  let isNewBestTime = false;
  if (validTimeMs !== null && (nextBestTime === null || validTimeMs < nextBestTime)) {
    nextBestTime = validTimeMs;
    isNewBestTime = true;
  }

  const isNewBest = validTimeMs !== null ? isNewBestTime : roundedValue > prev.bestValue;

  records[moduleId] = {
    bestValue: Math.max(prev.bestValue, roundedValue),
    bestTimeMs: nextBestTime,
    runs: prev.runs + 1,
    clears: prev.clears + (cleared ? 1 : 0),
    lastRunAt: new Date().toISOString(),
  };

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
    } catch {
      // Ignore storage error
    }
  }
  return { records, isNewBest };
}

export function saveModuleRecords(records: ModuleRecords): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
    } catch {
      // Ignore storage error
    }
  }
}

export function clearModuleRecords(): ModuleRecords {
  const fresh = createEmptyRecords();
  saveModuleRecords(fresh);
  return fresh;
}
