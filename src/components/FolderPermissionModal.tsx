import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FolderOpen,
  FolderSync,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Unlink,
  X,
} from 'lucide-react';
import { DeviceFolderState, hasAndroidSAF } from '../services/deviceFolder';
import { AnimatedModal } from './MotionSystem';

interface FolderPermissionModalProps {
  isOpen: boolean;
  isFirstLaunchPrompt: boolean;
  folderState: DeviceFolderState;
  onClose: () => void;
  onPickFolder: () => Promise<void>;
  onRequestPermission: () => Promise<void>;
  onSyncFolder: () => Promise<void>;
  onDisconnect: () => Promise<void>;
}

export const FolderPermissionModal: React.FC<FolderPermissionModalProps> = ({
  isOpen,
  isFirstLaunchPrompt,
  folderState,
  onClose,
  onPickFolder,
  onRequestPermission,
  onSyncFolder,
  onDisconnect,
}) => {
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isAndroidNative = hasAndroidSAF();

  const handlePrimaryClick = async () => {
    setErrorMsg(null);
    setBusy(true);
    try {
      if (folderState.needsPermission && !folderState.connected) {
        await onRequestPermission();
      } else {
        await onPickFolder();
      }
    } catch (err) {
      const msg = (err as Error).message || '';
      if ((err as Error).name !== 'AbortError' && !msg.includes('iptal')) {
        setErrorMsg(msg || 'Klasör seçilemedi. Uygulama izinlerini kontrol edin.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleChangeFolder = async () => {
    setErrorMsg(null);
    setBusy(true);
    try {
      await onPickFolder();
    } catch (err) {
      const msg = (err as Error).message || '';
      if ((err as Error).name !== 'AbortError' && !msg.includes('iptal')) {
        setErrorMsg(msg || 'Farklı klasör açılamadı.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSync = async () => {
    setErrorMsg(null);
    setBusy(true);
    try {
      await onSyncFolder();
    } catch (err) {
      setErrorMsg((err as Error).message || 'Klasör senkronize edilemedi.');
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setErrorMsg(null);
    setBusy(true);
    try {
      await onDisconnect();
    } catch (err) {
      setErrorMsg((err as Error).message || 'Bağlantı kesilemedi.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatedModal
      isOpen={isOpen}
      onClose={isFirstLaunchPrompt ? undefined : onClose}
      closeOnBackdropClick={!isFirstLaunchPrompt}
      closeOnEscape={!isFirstLaunchPrompt}
      ariaLabelledBy="folder-permission-title"
      className="relative w-full max-w-md rounded-2xl border p-6 shadow-2xl space-y-5"
      style={{
        backgroundColor: 'var(--oc-bg-elevated, #121216)',
        borderColor: 'var(--oc-border-strong, rgba(255,255,255,0.12))',
      }}
    >
        {!isFirstLaunchPrompt && (
          <button
            type="button"
            onClick={onClose}
            className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200 transition-colors"
            aria-label="Kapat"
          >
            <X className="h-4 w-4" />
          </button>
        )}

        <div className="flex flex-col items-center text-center space-y-3 pt-1">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-violet-500/30 bg-violet-500/15 text-violet-300 shadow-lg">
            {folderState.connected ? (
              <FolderSync className="h-7 w-7" />
            ) : (
              <FolderOpen className="h-7 w-7" />
            )}
          </div>

          <div className="space-y-1.5">
            <h2
              id="folder-permission-title"
              className="text-lg font-semibold tracking-tight text-zinc-100"
            >
              {folderState.connected
                ? `Klasör: ${folderState.folderName}`
                : folderState.needsPermission
                  ? 'Klasör İznini Yenile'
                  : 'Çalışma Klasörü Seç'}
            </h2>
            <p className="text-[13px] leading-relaxed text-zinc-400">
              {folderState.connected
                ? 'Kodlama ajanları doğrudan bu klasördeki dosyaları okuyup güncelliyor.'
                : folderState.needsPermission
                  ? `"${folderState.folderName}" klasörüne tekrar okuma/yazma izni vererek kaldığınız yerden devam edin.`
                  : 'Ajanların oluşturduğu ve düzenlediği tüm dosyaların doğrudan telefon hafızasına veya USB OTG belleğe kaydedilmesi için bir çalışma klasörü seçin.'}
            </p>
          </div>
        </div>

        {folderState.connected && (
          <div className="rounded-xl border border-white/10 bg-black/30 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className={`h-4 w-4 shrink-0 ${folderState.readOnly ? 'text-amber-400' : 'text-emerald-400'}`} />
                <span className="truncate font-mono text-xs text-zinc-200">
                  {folderState.folderName}
                </span>
              </div>
              <span className="shrink-0 rounded-md bg-white/[0.06] px-2 py-0.5 text-[10px] font-medium text-zinc-300">
                {folderState.fileCount} dosya
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
              <span className="flex items-center gap-1.5">
                <Smartphone className={`h-3.5 w-3.5 ${folderState.readOnly ? 'text-amber-400' : 'text-emerald-400'}`} />
                {folderState.readOnly ? 'Salt okunur SAF bağlantısı' : 'Android SAF · .opencode/ DB'}
              </span>
              <span className={`font-medium ${folderState.readOnly ? 'text-amber-400' : 'text-emerald-400/90'}`}>
                {folderState.readOnly ? 'Yazma kısıtlı' : 'Anlık kayıt aktif'}
              </span>
            </div>
          </div>
        )}

        {!folderState.connected && !isAndroidNative && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-left">
            <AlertCircle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
            <p className="text-[11.5px] leading-relaxed text-amber-200/90">
              Android Storage Access Framework (SAF) bu ortamda aktif değil. Gerçek klasör okuma ve
              yazma izni Android APK kurulumunda otomatik çalışır.
            </p>
          </div>
        )}

        {(errorMsg || folderState.writeCheckError) && (
          <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3.5 text-left space-y-2.5">
            <div className="flex items-start gap-2">
              <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
              <p className="text-xs text-rose-200 leading-relaxed">
                {errorMsg || folderState.writeCheckError}
              </p>
            </div>
            <button
              type="button"
              onClick={handleChangeFolder}
              disabled={busy}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-rose-500/20 border border-rose-400/30 px-3 py-2 text-xs font-semibold text-rose-100 hover:bg-rose-500/30 transition-colors disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FolderOpen className="h-3.5 w-3.5" />}
              <span>Yeni Klasör Aç ve Tekrar Seç</span>
            </button>
          </div>
        )}

        <div className="space-y-2.5">
          {!folderState.connected ? (
            <>
              <button
                type="button"
                onClick={handlePrimaryClick}
                disabled={busy}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-violet-950/50 hover:bg-violet-500 active:scale-[0.99] transition-all disabled:opacity-60"
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ShieldCheck className="h-4 w-4" />
                )}
                <span>
                  {folderState.needsPermission
                    ? 'İzni Yenile ve Bağlan'
                    : 'Çalışma Klasörü / USB Bellek Seç ve İzin Ver'}
                </span>
              </button>

              {folderState.needsPermission && (
                <button
                  type="button"
                  onClick={handleChangeFolder}
                  disabled={busy}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.08] transition-colors disabled:opacity-60"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>Farklı Klasör Seç</span>
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                disabled={busy}
                className="w-full rounded-xl px-4 py-2 text-xs text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200 transition-colors"
              >
                Şimdilik sanal çalışma alanıyla devam et
              </button>
            </>
          ) : (
            <div className="space-y-2">
              <button
                type="button"
                onClick={handleChangeFolder}
                disabled={busy}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-500 transition-colors disabled:opacity-60"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FolderOpen className="h-4 w-4" />}
                <span>Farklı Klasör Seç</span>
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleSync}
                  disabled={busy}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-white/[0.08] transition-colors disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
                  <span>Yeniden Oku</span>
                </button>
                <button
                  type="button"
                  onClick={handleDisconnect}
                  disabled={busy}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/20 transition-colors disabled:opacity-60"
                >
                  <Unlink className="h-3.5 w-3.5" />
                  <span>Bağlantıyı Kes</span>
                </button>
              </div>
            </div>
          )}
        </div>

        <p className="text-center text-[10.5px] text-zinc-500 leading-relaxed">
          Android Storage Access Framework (OpenDocumentTree) — izin cihazda kalıcı olarak saklanır.
        </p>
    </AnimatedModal>
  );
};
