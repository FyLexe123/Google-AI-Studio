export interface AndroidLinuxStatus {
  available: boolean;
  prootInstalled: boolean;
  ubuntuInstalled: boolean;
  toolchainReady?: boolean;
  installing: boolean;
  progress: number;
  progressText: string;
  error?: string | null;
  log?: string;
}

export interface AndroidLinuxExecResult {
  ok: boolean;
  output: string;
  exitCode: number;
}

export interface AndroidLinuxBridge {
  getStatus: () => string; // JSON AndroidLinuxStatus
  installUbuntu: () => boolean;
  installAndBootstrap?: (installPython: boolean, installGcc: boolean, installNode: boolean) => boolean;
  removeUbuntu: () => boolean;
  exec: (command: string) => string; // JSON AndroidLinuxExecResult
}

declare global {
  interface Window {
    AndroidLinux?: AndroidLinuxBridge;
  }
}

export function hasAndroidLinux(): boolean {
  return typeof window !== 'undefined' && Boolean(window.AndroidLinux);
}

export function getAndroidLinuxStatus(): AndroidLinuxStatus | null {
  if (!hasAndroidLinux() || !window.AndroidLinux) return null;
  try {
    return JSON.parse(window.AndroidLinux.getStatus()) as AndroidLinuxStatus;
  } catch {
    return null;
  }
}

export function installAndroidUbuntu(): boolean {
  if (!hasAndroidLinux() || !window.AndroidLinux) return false;
  return Boolean(window.AndroidLinux.installUbuntu());
}

export function installAndBootstrapAndroidUbuntu(opts: {
  python: boolean;
  gcc: boolean;
  node: boolean;
}): boolean {
  if (!hasAndroidLinux() || !window.AndroidLinux) return false;
  if (typeof window.AndroidLinux.installAndBootstrap === 'function') {
    return Boolean(window.AndroidLinux.installAndBootstrap(opts.python, opts.gcc, opts.node));
  }
  return Boolean(window.AndroidLinux.installUbuntu());
}

export function removeAndroidUbuntu(): boolean {
  if (!hasAndroidLinux() || !window.AndroidLinux) return false;
  return Boolean(window.AndroidLinux.removeUbuntu());
}

export function execAndroidLinux(command: string): AndroidLinuxExecResult | null {
  if (!hasAndroidLinux() || !window.AndroidLinux) return null;
  try {
    return JSON.parse(window.AndroidLinux.exec(command)) as AndroidLinuxExecResult;
  } catch (err) {
    return { ok: false, output: (err as Error).message, exitCode: 1 };
  }
}
