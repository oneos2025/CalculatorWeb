type ProgressListener = (value: number) => void;

let currentLiveValue = 0;
const listeners = new Set<ProgressListener>();

export function publishActiveProgress(value: number): void {
  const safe = Number.isFinite(value) ? Math.max(0, value) : 0;
  if (safe === currentLiveValue) return;
  currentLiveValue = safe;
  for (const fn of listeners) {
    fn(safe);
  }
}

export function resetActiveProgress(): void {
  currentLiveValue = 0;
  for (const fn of listeners) {
    fn(0);
  }
}

export function getActiveProgress(): number {
  return currentLiveValue;
}

export function subscribeActiveProgress(listener: ProgressListener): () => void {
  listeners.add(listener);
  listener(currentLiveValue);
  return () => {
    listeners.delete(listener);
  };
}
