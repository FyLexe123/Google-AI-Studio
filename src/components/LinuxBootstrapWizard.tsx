import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  Download,
  Loader2,
  Terminal,
  X,
} from 'lucide-react';
import {
  getAndroidLinuxStatus,
  hasAndroidLinux,
  installAndBootstrapAndroidUbuntu,
} from '../services/androidLinux';

interface LinuxBootstrapWizardProps {
  isOpen: boolean;
  onClose: () => void;
  onComplete?: () => void;
}

interface WizardStatus {
  installed: boolean;
  toolchainReady: boolean;
  installing: boolean;
  progress: number;
  progressText: string;
  error: string | null;
  log: string;
}

const LS_WIZARD_DISMISSED = 'opencode_linux_wizard_dismissed_v1';

export function isLinuxWizardDismissed(): boolean {
  try {
    return localStorage.getItem(LS_WIZARD_DISMISSED) === '1';
  } catch {
    return false;
  }
}

export function setLinuxWizardDismissed(val: boolean): void {
  try {
    if (val) localStorage.setItem(LS_WIZARD_DISMISSED, '1');
    else localStorage.removeItem(LS_WIZARD_DISMISSED);
  } catch {
    // ignore
  }
}

export const LinuxBootstrapWizard: React.FC<LinuxBootstrapWizardProps> = ({
  isOpen,
  onClose,
  onComplete,
}) => {
  const [installPython, setInstallPython] = useState(true);
  const [installGcc, setInstallGcc] = useState(true);
  const [installNode, setInstallNode] = useState(true);
  const [showLog, setShowLog] = useState(false);

  const [status, setStatus] = useState<WizardStatus>({
    installed: false,
    toolchainReady: false,
    installing: false,
    progress: 0,
    progressText: '',
    error: null,
    log: '',
  });

  const isNativeApk = hasAndroidLinux();

  const pollStatus = useCallback(async () => {
    if (hasAndroidLinux()) {
      const a = getAndroidLinuxStatus();
      if (a) {
        setStatus({
          installed: a.ubuntuInstalled,
          toolchainReady: Boolean(a.toolchainReady),
          installing: a.installing,
          progress: a.progress,
          progressText: a.progressText,
          error: a.error || null,
          log: a.log || '',
        });
        return { done: a.ubuntuInstalled && !a.installing && !a.error, installing: a.installing };
      }
    }
    try {
      const res = await fetch('/api/ubuntu/status');
      if (res.ok) {
        const data = await res.json();
        setStatus({
          installed: Boolean(data.installed),
          toolchainReady: Boolean(data.installed),
          installing: Boolean(data.installing),
          progress: data.progress ?? 0,
          progressText: data.progressText || '',
          error: data.error || null,
          log: '',
        });
        return { done: Boolean(data.installed) && !data.installing, installing: Boolean(data.installing) };
      }
    } catch {
      // ignore
    }
    return { done: false, installing: false };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    void pollStatus();
  }, [isOpen, pollStatus]);

  useEffect(() => {
    if (!isOpen || !status.installing) return;
    const id = setInterval(async () => {
      const res = await pollStatus();
      if (res.done && onComplete) {
        onComplete();
      }
    }, 1000);
    return () => clearInterval(id);
  }, [isOpen, status.installing, pollStatus, onComplete]);

  if (!isOpen) return null;

  const handleStart = async () => {
    setShowLog(true);
    setStatus((prev) => ({
      ...prev,
      installing: true,
      progress: 5,
      progressText: isNativeApk
        ? 'Ubuntu 24.04 ARM64 ve seçili araçlar hazırlanıyor...'
        : 'Ubuntu 24.04.4 LTS indiriliyor...',
      error: null,
    }));

    if (isNativeApk) {
      installAndBootstrapAndroidUbuntu({
        python: installPython,
        gcc: installGcc,
        node: installNode,
      });
      void pollStatus();
      return;
    }

    try {
      await fetch('/api/ubuntu/install', { method: 'POST' });
      void pollStatus();
    } catch (err) {
      setStatus((prev) => ({
        ...prev,
        installing: false,
        error: (err as Error).message,
      }));
    }
  };

  const handleDismiss = () => {
    setLinuxWizardDismissed(true);
    onClose();
  };

  const stepActive = status.progress < 42 ? 1 : status.progress < 66 ? 2 : status.progress < 100 ? 3 : 4;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="linux-wizard-title"
    >
      <div
        className="relative w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl border p-6 shadow-2xl space-y-5"
        style={{
          backgroundColor: 'var(--oc-bg-elevated, #121216)',
          borderColor: 'var(--oc-border-strong, rgba(255,255,255,0.12))',
        }}
      >
        <button
          type="button"
          onClick={handleDismiss}
          className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200 transition-colors"
          aria-label="Kapat"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex flex-col items-center text-center space-y-3 pt-1">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-orange-500/30 bg-orange-500/15 text-orange-300 shadow-lg">
            {status.installed && status.toolchainReady && !status.installing ? (
              <CheckCircle2 className="h-7 w-7 text-emerald-400" />
            ) : (
              <Cpu className="h-7 w-7" />
            )}
          </div>
          <div className="space-y-1">
            <h2 id="linux-wizard-title" className="text-lg font-semibold text-zinc-100">
              {status.installed && !status.installing
                ? 'Proot Linux Ortamı Hazır'
                : 'Ubuntu & Geliştirici Araçları Kurulum Sihirbazı'}
            </h2>
            <p className="text-[12.5px] leading-relaxed text-zinc-400">
              {isNativeApk
                ? 'Termux kurmadan telefonunuzda yerel olarak Python, GCC ve Node.js çalıştırmak için gömülü Ubuntu 24.04 (proot) ortamını tek tıkla kurun.'
                : 'Ubuntu 24.04 ortamını dahili sunucuya tek tıkla kurun. Android APK sürümünde aynı sihirbaz proot içinde Python, GCC ve Node kurar.'}
            </p>
          </div>
        </div>

        {/* Selectable Toolchains */}
        {!status.installing && !(status.installed && status.toolchainReady) && (
          <div className="space-y-2 rounded-xl border border-white/10 bg-black/30 p-3.5">
            <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              Kurulacak Araçlar
            </div>
            <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
              <div>
                <div className="text-xs font-medium text-zinc-100">Python 3 &amp; pip</div>
                <div className="text-[10.5px] text-zinc-500">Betikler, API, otomasyon ve pip paketleri</div>
              </div>
              <input
                type="checkbox"
                checked={installPython}
                onChange={(e) => setInstallPython(e.target.checked)}
                className="h-4 w-4 accent-orange-500"
              />
            </label>
            <label className="flex items-center justify-between gap-3 py-1 cursor-pointer border-t border-white/5 pt-2">
              <div>
                <div className="text-xs font-medium text-zinc-100">GCC / G++ / make</div>
                <div className="text-[10.5px] text-zinc-500">C/C++ derleme ve yerel kütüphaneler</div>
              </div>
              <input
                type="checkbox"
                checked={installGcc}
                onChange={(e) => setInstallGcc(e.target.checked)}
                className="h-4 w-4 accent-orange-500"
              />
            </label>
            <label className="flex items-center justify-between gap-3 py-1 cursor-pointer border-t border-white/5 pt-2">
              <div>
                <div className="text-xs font-medium text-zinc-100">Node.js &amp; npm</div>
                <div className="text-[10.5px] text-zinc-500">JavaScript / TypeScript araçları ve derleme</div>
              </div>
              <input
                type="checkbox"
                checked={installNode}
                onChange={(e) => setInstallNode(e.target.checked)}
                className="h-4 w-4 accent-orange-500"
              />
            </label>
          </div>
        )}

        {/* Live Progress */}
        {(status.installing || status.installed || status.progress > 0) && (
          <div className="space-y-2.5 rounded-xl border border-white/10 bg-black/30 p-3.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-zinc-300 font-medium truncate">
                {status.progressText || (status.installed ? 'Ubuntu 24.04 hazır!' : 'Hazırlanıyor...')}
              </span>
              <span className="font-mono text-orange-300 shrink-0 ml-2">{status.progress}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className={`h-full transition-all duration-500 ${
                  status.error ? 'bg-rose-500' : status.progress >= 100 ? 'bg-emerald-500' : 'bg-orange-500'
                }`}
                style={{ width: `${Math.min(100, Math.max(2, status.progress))}%` }}
              />
            </div>
            <div className="grid grid-cols-4 gap-1 pt-1 text-[9.5px] text-center">
              {['İndir', 'Çıkart', 'Araçlar', 'Hazır'].map((label, idx) => {
                const n = idx + 1;
                const active = stepActive >= n;
                return (
                  <span
                    key={label}
                    className={`rounded py-0.5 ${
                      active ? 'bg-orange-500/20 text-orange-300 font-medium' : 'text-zinc-600'
                    }`}
                  >
                    {label}
                  </span>
                );
              })}
            </div>
          </div>
        )}

        {status.error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3">
            <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
            <p className="text-xs text-rose-300 leading-relaxed">{status.error}</p>
          </div>
        )}

        {showLog && status.log && (
          <div className="rounded-xl border border-white/10 bg-[#07070a] p-2.5 max-h-32 overflow-y-auto font-mono text-[10.5px] text-zinc-300 whitespace-pre-wrap break-all">
            {status.log}
          </div>
        )}

        {/* Actions */}
        <div className="space-y-2">
          {status.installed && status.toolchainReady && !status.installing ? (
            <button
              type="button"
              onClick={handleDismiss}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 transition-colors"
            >
              <Terminal className="h-4 w-4" />
              <span>Terminale Geç</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={handleStart}
                disabled={status.installing}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-4 py-3 text-sm font-semibold text-white hover:bg-orange-500 transition-colors disabled:opacity-60"
              >
                {status.installing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
                <span>
                  {status.installing
                    ? 'Kuruluyor...'
                    : status.installed
                      ? 'Seçili Araçları Kur (Python / GCC / Node)'
                      : 'Kurulumu Başlat (Ubuntu + Araçlar)'}
                </span>
              </button>
              <button
                type="button"
                onClick={handleDismiss}
                className="w-full rounded-xl px-4 py-2 text-xs text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200 transition-colors"
              >
                {status.installing ? 'Arka planda devam et' : 'Daha sonra'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
