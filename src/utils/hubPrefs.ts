import { ModuleId } from './metrics';

export const HUB_PREFS_KEY = 'studio_hub_prefs_v1';
export const MAX_RECENT_MODULES = 6;

export interface HubPrefs {
  favoriteIds: ModuleId[];
  recentIds: ModuleId[];
}

export function createInitialHubPrefs(): HubPrefs {
  return {
    favoriteIds: [],
    recentIds: [],
  };
}

export function toggleFavorite(prefs: HubPrefs, moduleId: ModuleId): HubPrefs {
  const exists = prefs.favoriteIds.includes(moduleId);
  return {
    ...prefs,
    favoriteIds: exists
      ? prefs.favoriteIds.filter((id) => id !== moduleId)
      : [moduleId, ...prefs.favoriteIds],
  };
}

export function recordRecentModule(
  prefs: HubPrefs,
  moduleId: ModuleId,
  limit: number = MAX_RECENT_MODULES
): HubPrefs {
  const deduped = prefs.recentIds.filter((id) => id !== moduleId);
  return {
    ...prefs,
    recentIds: [moduleId, ...deduped].slice(0, Math.max(1, limit)),
  };
}

export function loadHubPrefs(): HubPrefs {
  const fallback = createInitialHubPrefs();
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(HUB_PREFS_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<HubPrefs>;
    return {
      favoriteIds: Array.isArray(parsed.favoriteIds)
        ? parsed.favoriteIds.filter((id): id is ModuleId => typeof id === 'string')
        : [],
      recentIds: Array.isArray(parsed.recentIds)
        ? parsed.recentIds
            .filter((id): id is ModuleId => typeof id === 'string')
            .slice(0, MAX_RECENT_MODULES)
        : [],
    };
  } catch {
    return fallback;
  }
}

export function saveHubPrefs(prefs: HubPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(HUB_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}
