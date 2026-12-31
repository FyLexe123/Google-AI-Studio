export interface AndroidPrefsBridge {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
  clearAll: () => void;
}

declare global {
  interface Window {
    AndroidPrefs?: AndroidPrefsBridge;
  }
}

export function getPersistentItem(key: string): string | null {
  try {
    const local = localStorage.getItem(key);
    if (local !== null) return local;
  } catch {
    // ignore localStorage read errors
  }
  try {
    const nativeVal = window.AndroidPrefs?.getItem?.(key) ?? null;
    if (nativeVal !== null) {
      try {
        localStorage.setItem(key, nativeVal);
      } catch {
        // ignore localStorage backfill errors
      }
    }
    return nativeVal;
  } catch {
    return null;
  }
}

export function setPersistentItem(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore localStorage write errors
  }
  try {
    window.AndroidPrefs?.setItem?.(key, value);
  } catch {
    // ignore native SharedPreferences write errors
  }
}

export function removePersistentItem(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
  try {
    window.AndroidPrefs?.removeItem?.(key);
  } catch {
    // ignore
  }
}

export function clearPersistentPrefs(): void {
  try {
    window.AndroidPrefs?.clearAll?.();
  } catch {
    // ignore
  }
}
