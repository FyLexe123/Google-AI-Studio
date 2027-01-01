export interface AndroidSystemBridge {
  setKeepScreenOn?: (enabled: boolean) => void;
  setAgentRunning?: (running: boolean, title?: string) => void;
}

declare global {
  interface Window {
    AndroidSystem?: AndroidSystemBridge;
    __handleAndroidBackPress?: () => boolean;
  }
}

export function setAndroidKeepScreenOn(enabled: boolean): void {
  try {
    window.AndroidSystem?.setKeepScreenOn?.(enabled);
  } catch {
    // ignore outside Android WebView
  }
}

export function setAndroidAgentActive(running: boolean, title?: string): void {
  try {
    window.AndroidSystem?.setAgentRunning?.(running, title);
  } catch {
    // ignore outside Android WebView
  }
}
