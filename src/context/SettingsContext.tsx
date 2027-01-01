import React, {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppPreferences } from '../types/opencode';
import { DEFAULT_PREFERENCES } from '../data/seedData';
import { DEFAULT_SHORTCUTS } from '../data/providersAndModels';
import { getPersistentItem, setPersistentItem } from '../utils/nativePrefs';
import {
  isDeviceFolderWritable,
  readFromDeviceFolder,
  writeToDeviceFolder,
} from '../services/deviceFolder';

export const SETTINGS_STORAGE_KEY = 'opencode_preferences_v2';
export const WORKSPACE_SETTINGS_PATH = '.opencode/settings.json';

function sanitizePreferences(raw: Partial<AppPreferences> | null | undefined): AppPreferences {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<AppPreferences>;
  const density =
    src.density === 'compact' || src.density === 'normal' || src.density === 'spacious'
      ? src.density
      : src.compactMode
        ? 'compact'
        : DEFAULT_PREFERENCES.density;

  return {
    ...DEFAULT_PREFERENCES,
    ...src,
    density,
    compactMode: density === 'compact',
    fontSizeScale:
      src.fontSizeScale === 'sm' || src.fontSizeScale === 'md' || src.fontSizeScale === 'lg'
        ? src.fontSizeScale
        : DEFAULT_PREFERENCES.fontSizeScale,
    autoRouterEnabled:
      src.autoRouterEnabled !== undefined
        ? Boolean(src.autoRouterEnabled)
        : DEFAULT_PREFERENCES.autoRouterEnabled,
    autoEffortEnabled:
      src.autoEffortEnabled !== undefined
        ? Boolean(src.autoEffortEnabled)
        : DEFAULT_PREFERENCES.autoEffortEnabled,
    hapticEnabled:
      src.hapticEnabled !== undefined
        ? Boolean(src.hapticEnabled)
        : DEFAULT_PREFERENCES.hapticEnabled,
    soundEnabled:
      src.soundEnabled !== undefined
        ? Boolean(src.soundEnabled)
        : DEFAULT_PREFERENCES.soundEnabled,
    shortcuts: {
      ...DEFAULT_SHORTCUTS,
      ...(src.shortcuts && typeof src.shortcuts === 'object' ? src.shortcuts : {}),
    },
    extensions: {
      ...DEFAULT_PREFERENCES.extensions,
      ...(src.extensions && typeof src.extensions === 'object' ? src.extensions : {}),
    } as NonNullable<AppPreferences['extensions']>,
  };
}

function loadInitialPreferences(): AppPreferences {
  try {
    const raw = getPersistentItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    return sanitizePreferences(JSON.parse(raw) as Partial<AppPreferences>);
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function applyPreferencesToDom(prefs: AppPreferences): void {
  if (typeof document === 'undefined') return;
  const html = document.documentElement;

  const resolvedScheme =
    prefs.colorScheme === 'system'
      ? typeof window !== 'undefined' &&
        window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
      : prefs.colorScheme;

  html.setAttribute('data-theme', prefs.theme);
  html.setAttribute('data-color-scheme', resolvedScheme);
  html.classList.toggle('dark', resolvedScheme === 'dark');
  html.style.colorScheme = resolvedScheme;

  const uiFontValue =
    prefs.uiFont === 'Inter'
      ? "'Inter', -apple-system, BlinkMacSystemFont, sans-serif"
      : prefs.uiFont === 'Plus Jakarta Sans'
        ? "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif"
        : 'system-ui, -apple-system, sans-serif';

  const codeFontValue =
    prefs.codeFont === 'Fira Code'
      ? "'Fira Code', ui-monospace, monospace"
      : prefs.codeFont === 'Monospace'
        ? 'ui-monospace, SFMono-Regular, Menlo, monospace'
        : "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace";

  html.style.setProperty('--oc-font-ui', uiFontValue);
  html.style.setProperty('--oc-font-mono', codeFontValue);
  html.setAttribute('data-liquid-glass', prefs.liquidGlassMode ?? 'full');
  html.setAttribute('data-reduced-motion', prefs.reducedMotion ? 'true' : 'false');

  const fontScale = prefs.fontSizeScale ?? 'md';
  html.setAttribute('data-font-size', fontScale);
  const baseFontPx = fontScale === 'sm' ? '13px' : fontScale === 'lg' ? '15.5px' : '14px';
  const codeFontPx = fontScale === 'sm' ? '11.5px' : fontScale === 'lg' ? '14px' : '12.5px';
  html.style.setProperty('--oc-font-size-base', baseFontPx);
  html.style.setProperty('--oc-font-size-code', codeFontPx);

  const density = prefs.density ?? (prefs.compactMode ? 'compact' : 'normal');
  html.setAttribute('data-density', density);
  html.style.setProperty(
    '--oc-density-py',
    density === 'compact' ? '6px' : density === 'spacious' ? '14px' : '10px'
  );
  html.style.setProperty(
    '--oc-density-px',
    density === 'compact' ? '12px' : density === 'spacious' ? '20px' : '16px'
  );
  html.style.setProperty(
    '--oc-density-gap',
    density === 'compact' ? '14px' : density === 'spacious' ? '34px' : '24px'
  );
  html.style.setProperty(
    '--oc-menu-py',
    density === 'compact' ? '6px' : density === 'spacious' ? '11px' : '8px'
  );
}

interface SettingsContextValue {
  preferences: AppPreferences;
  updatePreferences: (patch: Partial<AppPreferences>) => void;
  resetPreferences: () => void;
  hydrateSettingsFromFolder: () => Promise<void>;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

export const SettingsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [preferences, setPreferences] = useState<AppPreferences>(() => {
    const initial = loadInitialPreferences();
    applyPreferencesToDom(initial);
    return initial;
  });

  const safWriteTimerRef = useRef<number | null>(null);

  const persistEverywhere = useCallback((next: AppPreferences, syncSaf = true) => {
    const json = JSON.stringify(next, null, 2);
    setPersistentItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));

    if (syncSaf && isDeviceFolderWritable()) {
      if (safWriteTimerRef.current !== null) {
        window.clearTimeout(safWriteTimerRef.current);
      }
      safWriteTimerRef.current = window.setTimeout(() => {
        safWriteTimerRef.current = null;
        if (isDeviceFolderWritable()) {
          void writeToDeviceFolder(WORKSPACE_SETTINGS_PATH, json);
        }
      }, 250);
    }
  }, []);

  const updatePreferences = useCallback(
    (patch: Partial<AppPreferences>) => {
      setPreferences((prev) => {
        const mergedPatch: Partial<AppPreferences> = { ...patch };
        if (patch.density !== undefined && patch.compactMode === undefined) {
          mergedPatch.compactMode = patch.density === 'compact';
        } else if (patch.compactMode !== undefined && patch.density === undefined) {
          mergedPatch.density = patch.compactMode
            ? 'compact'
            : prev.density === 'compact'
              ? 'normal'
              : prev.density;
        }
        const next = sanitizePreferences({
          ...prev,
          ...mergedPatch,
          shortcuts: patch.shortcuts
            ? { ...prev.shortcuts, ...patch.shortcuts }
            : prev.shortcuts,
          extensions: patch.extensions
            ? { ...prev.extensions, ...patch.extensions }
            : prev.extensions,
        });
        applyPreferencesToDom(next);
        persistEverywhere(next, true);
        return next;
      });
    },
    [persistEverywhere]
  );

  const resetPreferences = useCallback(() => {
    const next = sanitizePreferences(DEFAULT_PREFERENCES);
    applyPreferencesToDom(next);
    persistEverywhere(next, true);
    setPreferences(next);
  }, [persistEverywhere]);

  const hydrateSettingsFromFolder = useCallback(async () => {
    if (!isDeviceFolderWritable()) return;
    try {
      const raw = await readFromDeviceFolder(WORKSPACE_SETTINGS_PATH);
      if (raw && raw.trim()) {
        const parsed = JSON.parse(raw) as Partial<AppPreferences>;
        const hydrated = sanitizePreferences(parsed);
        applyPreferencesToDom(hydrated);
        setPersistentItem(SETTINGS_STORAGE_KEY, JSON.stringify(hydrated));
        setPreferences(hydrated);
      } else {
        // Initialize .opencode/settings.json on first folder connect
        setPreferences((current) => {
          void writeToDeviceFolder(WORKSPACE_SETTINGS_PATH, JSON.stringify(current, null, 2));
          return current;
        });
      }
    } catch {
      // ignore invalid or unreadable settings.json
    }
  }, []);

  useLayoutEffect(() => {
    applyPreferencesToDom(preferences);
  }, [preferences]);

  useLayoutEffect(() => {
    if (preferences.colorScheme !== 'system' || typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyPreferencesToDom(preferences);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, [preferences]);

  const value = useMemo<SettingsContextValue>(
    () => ({
      preferences,
      updatePreferences,
      resetPreferences,
      hydrateSettingsFromFolder,
    }),
    [preferences, updatePreferences, resetPreferences, hydrateSettingsFromFolder]
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
};

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) {
    throw new Error('useSettings must be used inside SettingsProvider');
  }
  return ctx;
}
