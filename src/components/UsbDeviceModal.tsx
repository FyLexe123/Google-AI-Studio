import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  RefreshCw,
  Send,
  ShieldCheck,
  Terminal,
  Trash2,
  Unplug,
  Usb,
  X,
} from 'lucide-react';
import {
  COMMON_BAUD_RATES,
  UsbDeviceInfo,
  clearSerialLog,
  connectUsbDevice,
  disconnectUsbDevice,
  getActiveBaudRate,
  getRecentSerialLog,
  hasAndroidUSB,
  listUsbDevices,
  requestUsbDevicePermission,
  sendUsbCommand,
  setActiveBaudRate,
  subscribeUsbDeviceChanges,
  subscribeUsbSerialData,
} from '../services/usbSerial';

interface UsbDeviceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onForwardSerialToTerminal?: (line: string) => void;
}

export const UsbDeviceModal: React.FC<UsbDeviceModalProps> = ({
  isOpen,
  onClose,
  onForwardSerialToTerminal,
}) => {
  const [devices, setDevices] = useState<UsbDeviceInfo[]>([]);
  const [baudRate, setBaudRate] = useState<number>(getActiveBaudRate());
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [serialOutput, setSerialOutput] = useState<string>(getRecentSerialLog());
  const [txInput, setTxInput] = useState('');
  const [forwardLive, setForwardLive] = useState(true);
  const logEndRef = useRef<HTMLDivElement>(null);

  const isNativeAndroid = hasAndroidUSB();
  const connectedDevice = devices.find((d) => d.connected) || null;

  const refreshDevices = useCallback(async () => {
    const list = await listUsbDevices();
    setDevices(list);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    void refreshDevices();
    const unsubDev = subscribeUsbDeviceChanges(() => {
      void refreshDevices();
    });
    const unsubData = subscribeUsbSerialData((chunk) => {
      setSerialOutput((prev) => (prev + chunk).slice(-16000));
      if (forwardLive && onForwardSerialToTerminal && chunk.trim()) {
        onForwardSerialToTerminal(chunk.trimEnd());
      }
    });
    return () => {
      unsubDev();
      unsubData();
    };
  }, [isOpen, refreshDevices, forwardLive, onForwardSerialToTerminal]);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [serialOutput]);

  if (!isOpen) return null;

  const handleBaudChange = (nextBaud: number) => {
    setBaudRate(nextBaud);
    setActiveBaudRate(nextBaud);
  };

  const handleConnectDevice = async (dev: UsbDeviceInfo) => {
    setErrorMsg(null);
    setBusy(true);
    try {
      if (!dev.hasPermission) {
        const perm = await requestUsbDevicePermission(dev.id);
        if (!perm.granted) {
          setErrorMsg('USB cihaz erişim izni reddedildi.');
          setBusy(false);
          return;
        }
      }
      const ok = await connectUsbDevice(dev.id, baudRate);
      if (!ok) {
        setErrorMsg(`${dev.name} seri port bağlantısı açılamadı.`);
      }
      await refreshDevices();
    } catch (err) {
      setErrorMsg((err as Error).message || 'USB bağlantısı başarısız.');
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    try {
      await disconnectUsbDevice();
      await refreshDevices();
    } finally {
      setBusy(false);
    }
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cmd = txInput.trim();
    if (!cmd) return;
    setErrorMsg(null);
    const res = await sendUsbCommand(cmd, baudRate);
    if (!res.ok) {
      setErrorMsg(res.error || 'Komut gönderilemedi.');
    } else {
      setSerialOutput((prev) => `${prev}\n> ${cmd}\n`.slice(-16000));
      setTxInput('');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-4 animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="usb-modal-title"
    >
      <div
        className="relative flex flex-col w-full max-w-lg max-h-[90dvh] rounded-2xl border shadow-2xl overflow-hidden"
        style={{
          backgroundColor: 'var(--oc-bg-elevated, #121216)',
          borderColor: 'var(--oc-border-strong, rgba(255,255,255,0.12))',
        }}
      >
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-cyan-300">
              <Usb className="h-4 w-4" />
            </div>
            <div>
              <h2 id="usb-modal-title" className="text-sm font-semibold text-zinc-100">
                USB OTG &amp; Seri Port Cihazları
              </h2>
              <p className="text-[11px] text-zinc-400">
                Arduino, ESP32, CH340, CP210x ve FTDI donanım erişimi
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200 transition-colors"
            aria-label="Kapat"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {!isNativeAndroid && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/25 bg-amber-500/10 p-3">
              <AlertCircle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
              <p className="text-[11.5px] leading-relaxed text-amber-200/90">
                Android USB Host servisi bu ortamda aktif değil. Gerçek USB OTG donanım erişimi
                Android APK kurulumunda otomatik etkinleşir.
              </p>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <label htmlFor="usb-baud" className="text-[11px] font-medium text-zinc-400">
                Baud Rate:
              </label>
              <select
                id="usb-baud"
                value={baudRate}
                onChange={(e) => handleBaudChange(Number(e.target.value))}
                className="rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs font-mono text-zinc-200 focus:border-cyan-500/50 focus:outline-none"
              >
                {COMMON_BAUD_RATES.map((b) => (
                  <option key={b} value={b} className="bg-zinc-900">
                    {b}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={refreshDevices}
              disabled={busy}
              className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[11px] text-zinc-200 hover:bg-white/[0.08] transition-colors"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
              <span>Yenile</span>
            </button>
          </div>

          {errorMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3">
              <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
              <p className="text-xs text-rose-300 leading-relaxed">{errorMsg}</p>
            </div>
          )}

          <div className="space-y-2">
            <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              Bağlı USB Cihazları ({devices.length})
            </div>

            {devices.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/10 bg-black/20 p-5 text-center space-y-1.5">
                <Cpu className="h-6 w-6 text-zinc-600 mx-auto" />
                <p className="text-xs text-zinc-400">Bağlı USB donanım cihazı bulunamadı.</p>
                <p className="text-[11px] text-zinc-500">
                  Arduino / ESP32 kartınızı OTG kablosuyla bağlayıp &ldquo;Yenile&rdquo;ye dokunun.
                </p>
              </div>
            ) : (
              devices.map((dev) => (
                <div
                  key={dev.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/30 p-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2">
                      {dev.connected ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                      ) : (
                        <Usb className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
                      )}
                      <span className="truncate text-xs font-semibold text-zinc-100">{dev.name}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10.5px] font-mono text-zinc-400">
                      <span>VID: {dev.vidHex}</span>
                      <span>PID: {dev.pidHex}</span>
                      <span className={dev.hasPermission ? 'text-emerald-400' : 'text-amber-400'}>
                        {dev.hasPermission ? 'İzinli' : 'İzin gerekli'}
                      </span>
                    </div>
                  </div>

                  {dev.connected ? (
                    <button
                      type="button"
                      onClick={handleDisconnect}
                      disabled={busy}
                      className="flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-medium text-rose-300 hover:bg-rose-500/20 shrink-0"
                    >
                      <Unplug className="h-3.5 w-3.5" />
                      <span>Kes</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleConnectDevice(dev)}
                      disabled={busy}
                      className="flex items-center gap-1 rounded-lg bg-cyan-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-cyan-500 shrink-0"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>{dev.hasPermission ? 'Bağlan' : 'İzin İste'}</span>
                    </button>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Terminal className="h-3.5 w-3.5 text-zinc-400" />
                <span className="text-[11px] font-medium text-zinc-400">
                  Canlı Seri Port Monitörü {connectedDevice ? `(${baudRate} baud)` : ''}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1 text-[10.5px] text-zinc-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={forwardLive}
                    onChange={(e) => setForwardLive(e.target.checked)}
                    className="accent-cyan-500"
                  />
                  <span>Terminale aktar</span>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    clearSerialLog();
                    setSerialOutput('');
                  }}
                  className="text-zinc-500 hover:text-zinc-300 p-1"
                  title="Monitörü temizle"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="h-36 overflow-y-auto rounded-xl border border-white/10 bg-[#08080b] p-2.5 font-mono text-[11px] text-emerald-300 whitespace-pre-wrap break-all">
              {serialOutput || (
                <span className="text-zinc-600">
                  Seri port verisi burada canlı olarak görünecektir...
                </span>
              )}
              <div ref={logEndRef} />
            </div>

            <form onSubmit={handleSend} className="flex items-center gap-2">
              <input
                type="text"
                value={txInput}
                onChange={(e) => setTxInput(e.target.value)}
                placeholder="Cihaza seri komut gönder (ör. LED_ON)"
                className="flex-1 min-w-0 rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs font-mono text-zinc-100 placeholder:text-zinc-600 focus:border-cyan-500/50 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!connectedDevice || !txInput.trim()}
                className="flex h-8.5 items-center gap-1.5 rounded-xl bg-cyan-600 px-3 text-xs font-semibold text-white hover:bg-cyan-500 transition-colors disabled:opacity-40 shrink-0"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Gönder</span>
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};
