export interface UsbDeviceInfo {
  id: string;
  name: string;
  manufacturer?: string;
  vendorId: number;
  productId: number;
  vidHex: string;
  pidHex: string;
  hasPermission: boolean;
  connected: boolean;
  baudRate?: number;
  driverName?: string;
}

export interface UsbSerialSendResult {
  ok: boolean;
  bytesSent?: number;
  error?: string;
}

export interface AndroidUSBBridge {
  listUsbDevices: () => string; // JSON UsbDeviceInfo[]
  requestPermission: (deviceName: string) => void;
  connect: (deviceName: string, baudRate: number) => boolean;
  disconnect: () => void;
  sendUsbCommand: (data: string, baudRate: number) => string; // JSON { ok, bytesSent?, error? }
  readUsbSerial: () => string;
  getConnectedDevice: () => string | null;
  getLastError?: () => string | null;
}

declare global {
  interface Window {
    AndroidUSB?: AndroidUSBBridge;
    __onUsbDevicesChanged?: () => void;
    __onUsbPermissionResult?: (deviceName: string, granted: boolean) => void;
    __onUsbSerialData?: (chunk: string) => void;
  }
}

export const COMMON_BAUD_RATES = [9600, 19200, 38400, 57600, 115200, 230400, 921600] as const;

let activeBaudRate = 115200;
let activeDeviceId: string | null = null;
let serialBuffer = '';
const dataListeners = new Set<(chunk: string) => void>();
const deviceChangeListeners = new Set<() => void>();

function toHex4(n: number | undefined): string {
  return `0x${(n ?? 0).toString(16).toUpperCase().padStart(4, '0')}`;
}

function appendSerialBuffer(chunk: string) {
  if (!chunk) return;
  serialBuffer += chunk;
  if (serialBuffer.length > 32000) {
    serialBuffer = serialBuffer.slice(-32000);
  }
  dataListeners.forEach((cb) => cb(chunk));
}

if (typeof window !== 'undefined') {
  window.__onUsbSerialData = (chunk: string) => {
    appendSerialBuffer(chunk);
  };
  window.__onUsbDevicesChanged = () => {
    deviceChangeListeners.forEach((cb) => cb());
  };
}

export function hasAndroidUSB(): boolean {
  return typeof window !== 'undefined' && Boolean(window.AndroidUSB);
}

export function subscribeUsbSerialData(cb: (chunk: string) => void): () => void {
  dataListeners.add(cb);
  return () => dataListeners.delete(cb);
}

export function subscribeUsbDeviceChanges(cb: () => void): () => void {
  deviceChangeListeners.add(cb);
  return () => deviceChangeListeners.delete(cb);
}

export function getActiveBaudRate(): number {
  return activeBaudRate;
}

export function setActiveBaudRate(baud: number): void {
  activeBaudRate = baud;
}

export function getRecentSerialLog(): string {
  return serialBuffer;
}

export function clearSerialLog(): void {
  serialBuffer = '';
}

export async function listUsbDevices(): Promise<UsbDeviceInfo[]> {
  if (hasAndroidUSB() && window.AndroidUSB) {
    try {
      const raw = window.AndroidUSB.listUsbDevices();
      const parsed = JSON.parse(raw) as Array<Partial<UsbDeviceInfo>>;
      return parsed.map((d) => ({
        id: d.id || 'unknown',
        name: d.name || 'USB Cihazı',
        manufacturer: d.manufacturer,
        vendorId: d.vendorId ?? 0,
        productId: d.productId ?? 0,
        vidHex: d.vidHex || toHex4(d.vendorId),
        pidHex: d.pidHex || toHex4(d.productId),
        hasPermission: Boolean(d.hasPermission),
        connected: Boolean(d.connected),
        baudRate: d.baudRate ?? activeBaudRate,
        driverName: d.driverName,
      }));
    } catch {
      return [];
    }
  }
  return [];
}

export async function requestUsbDevicePermission(
  deviceId?: string
): Promise<{ granted: boolean; deviceId?: string }> {
  if (hasAndroidUSB() && window.AndroidUSB) {
    if (!deviceId) {
      throw new Error('Lütfen listeden bir USB cihazı seçin.');
    }
    return new Promise((resolve) => {
      const timeout = window.setTimeout(() => {
        delete window.__onUsbPermissionResult;
        resolve({ granted: false, deviceId });
      }, 30000);
      window.__onUsbPermissionResult = (name, granted) => {
        window.clearTimeout(timeout);
        delete window.__onUsbPermissionResult;
        deviceChangeListeners.forEach((cb) => cb());
        resolve({ granted, deviceId: name });
      };
      window.AndroidUSB?.requestPermission(deviceId);
    });
  }

  throw new Error('Android USB Host servisi kullanılamıyor. APK olarak çalıştırın.');
}

export async function connectUsbDevice(
  deviceId: string,
  baudRate = activeBaudRate
): Promise<boolean> {
  activeBaudRate = baudRate;

  if (hasAndroidUSB() && window.AndroidUSB) {
    const ok = window.AndroidUSB.connect(deviceId, baudRate);
    if (ok) activeDeviceId = deviceId;
    deviceChangeListeners.forEach((cb) => cb());
    return ok;
  }

  return false;
}

export async function disconnectUsbDevice(): Promise<void> {
  if (hasAndroidUSB() && window.AndroidUSB) {
    window.AndroidUSB.disconnect();
  }
  activeDeviceId = null;
  deviceChangeListeners.forEach((cb) => cb());
}

export async function sendUsbCommand(
  data: string,
  baudRate?: number
): Promise<UsbSerialSendResult> {
  const effectiveBaud = baudRate ?? activeBaudRate;
  if (baudRate) activeBaudRate = baudRate;

  if (hasAndroidUSB() && window.AndroidUSB) {
    try {
      const raw = window.AndroidUSB.sendUsbCommand(data, effectiveBaud);
      return JSON.parse(raw) as UsbSerialSendResult;
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  }

  return {
    ok: false,
    error: 'Bağlı bir USB seri cihaz yok. Üst çubuktaki "USB Cihazı Bağla" butonundan cihaz seçin.',
  };
}

export async function readUsbSerial(): Promise<string> {
  if (hasAndroidUSB() && window.AndroidUSB) {
    const fresh = window.AndroidUSB.readUsbSerial() || '';
    if (fresh) {
      appendSerialBuffer(fresh);
    }
    return fresh || serialBuffer.slice(-4000);
  }
  return serialBuffer.slice(-4000);
}

export function getConnectedUsbDeviceId(): string | null {
  return activeDeviceId;
}

export function getLastUsbError(): string | null {
  if (hasAndroidUSB() && window.AndroidUSB?.getLastError) {
    try {
      return window.AndroidUSB.getLastError() || null;
    } catch {
      return null;
    }
  }
  return null;
}
