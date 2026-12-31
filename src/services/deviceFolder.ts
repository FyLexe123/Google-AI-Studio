import { VirtualFile } from '../types/opencode';
import { inferLanguageFromPath } from '../utils/agentLogic';
import { getPersistentItem, removePersistentItem, setPersistentItem } from '../utils/nativePrefs';

export type DeviceFolderBackend = 'android_saf';

export interface DeviceFolderState {
  connected: boolean;
  needsPermission: boolean;
  backend: DeviceFolderBackend | null;
  folderName: string;
  folderPath: string; // SAF URI
  fileCount: number;
  readOnly: boolean;
}

/**
 * Native Android WebView bridge contract for Storage Access Framework (SAF).
 * Backed by `ActivityResultContracts.OpenDocumentTree()`, `takePersistableUriPermission`,
 * and `DocumentFile` CRUD operations.
 */
export interface AndroidSAFBridge {
  pickFolder?: () => Promise<{ uri: string; name: string } | null> | string | null;
  openFolderPicker?: () => void;
  getSavedFolder?: () => string | null;
  listFiles: (treeUri: string) => Promise<string> | string;
  readFile: (treeUri: string, relativePath: string) => Promise<string | null> | string | null;
  writeFile: (treeUri: string, relativePath: string, content: string) => Promise<boolean> | boolean;
  deleteFile: (treeUri: string, relativePath: string) => Promise<boolean> | boolean;
}

declare global {
  interface Window {
    AndroidSAF?: AndroidSAFBridge;
    __onAndroidSAFFolderPicked?: (payloadJson: string | null) => void;
  }
}

const LS_FOLDER_META = 'opencode_device_folder_meta_v1';
const LS_PROMPT_DISMISSED = 'opencode_folder_prompt_dismissed_v1';
const MAX_FILES = 250;

let activeSafUri: string | null = null;
let activeBackend: DeviceFolderBackend | null = null;
let activeFolderName = '';

function saveMeta(meta: { backend: DeviceFolderBackend; name: string; uri: string } | null) {
  try {
    if (!meta) {
      removePersistentItem(LS_FOLDER_META);
    } else {
      setPersistentItem(LS_FOLDER_META, JSON.stringify(meta));
    }
  } catch {
    // ignore storage errors
  }
}

function loadMeta(): { backend: DeviceFolderBackend; name: string; uri: string } | null {
  try {
    const raw = getPersistentItem(LS_FOLDER_META);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { backend: string; name: string; uri?: string };
    if (parsed.backend !== 'android_saf' || !parsed.uri) return null;
    return { backend: 'android_saf', name: parsed.name, uri: parsed.uri };
  } catch {
    return null;
  }
}

export function isFolderPromptDismissed(): boolean {
  try {
    return getPersistentItem(LS_PROMPT_DISMISSED) === '1';
  } catch {
    return false;
  }
}

export function setFolderPromptDismissed(val: boolean): void {
  try {
    if (val) setPersistentItem(LS_PROMPT_DISMISSED, '1');
    else removePersistentItem(LS_PROMPT_DISMISSED);
  } catch {
    // ignore
  }
}

export function hasAndroidSAF(): boolean {
  return typeof window !== 'undefined' && Boolean(window.AndroidSAF);
}

export function normalizeRelPath(raw: string): string {
  return raw
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/^\.\//, '')
    .split('/')
    .filter((seg) => seg && seg !== '.' && seg !== '..')
    .join('/');
}

export async function restoreSavedDeviceFolder(): Promise<{
  state: DeviceFolderState;
  files: VirtualFile[] | null;
}> {
  const meta = loadMeta();

  if (hasAndroidSAF() && window.AndroidSAF) {
    let safMeta = meta;
    let safReadOnly = false;
    if (typeof window.AndroidSAF.getSavedFolder === 'function') {
      try {
        const rawSaved = window.AndroidSAF.getSavedFolder();
        if (rawSaved) {
          const parsed = JSON.parse(rawSaved) as { uri: string; name: string; readOnly?: boolean };
          if (parsed.uri) {
            safReadOnly = Boolean(parsed.readOnly);
            if (!safMeta || safMeta.uri !== parsed.uri) {
              safMeta = {
                backend: 'android_saf',
                name: parsed.name || 'Android Klasörü',
                uri: parsed.uri,
              };
              saveMeta(safMeta);
            }
          }
        }
      } catch {
        // ignore parse error
      }
    }
    if (safMeta?.uri) {
      activeSafUri = safMeta.uri;
      activeBackend = 'android_saf';
      activeFolderName = safMeta.name;
      try {
        const files = await syncAllFromDeviceFolder();
        return {
          state: {
            connected: true,
            needsPermission: false,
            backend: 'android_saf',
            folderName: safMeta.name,
            folderPath: safMeta.uri,
            fileCount: files.length,
            readOnly: safReadOnly,
          },
          files,
        };
      } catch {
        return {
          state: {
            connected: false,
            needsPermission: true,
            backend: 'android_saf',
            folderName: safMeta.name,
            folderPath: safMeta.uri,
            fileCount: 0,
            readOnly: safReadOnly,
          },
          files: null,
        };
      }
    }
  }

  return {
    state: {
      connected: false,
      needsPermission: false,
      backend: null,
      folderName: '',
      folderPath: '',
      fileCount: 0,
      readOnly: false,
    },
    files: null,
  };
}

export async function requestPersistedPermission(): Promise<{
  state: DeviceFolderState;
  files: VirtualFile[];
}> {
  return pickDeviceFolder();
}

export async function pickDeviceFolder(): Promise<{
  state: DeviceFolderState;
  files: VirtualFile[];
}> {
  if (!hasAndroidSAF() || !window.AndroidSAF) {
    throw new Error('Android klasör seçici (SAF) bu ortamda aktif değil. APK olarak çalıştırın.');
  }

  let picked: { uri: string; name: string; readOnly?: boolean } | null = null;
  if (typeof window.AndroidSAF.openFolderPicker === 'function') {
    picked = await new Promise<{ uri: string; name: string; readOnly?: boolean } | null>((resolve) => {
      window.__onAndroidSAFFolderPicked = (payloadJson) => {
        delete window.__onAndroidSAFFolderPicked;
        if (!payloadJson) return resolve(null);
        try {
          resolve(JSON.parse(payloadJson) as { uri: string; name: string; readOnly?: boolean });
        } catch {
          resolve(null);
        }
      };
      window.AndroidSAF?.openFolderPicker?.();
    });
  } else if (typeof window.AndroidSAF.pickFolder === 'function') {
    const raw = await window.AndroidSAF.pickFolder();
    picked =
      typeof raw === 'string'
        ? (JSON.parse(raw) as { uri: string; name: string; readOnly?: boolean } | null)
        : raw;
  }

  if (!picked || !picked.uri) {
    throw new Error('Klasör seçimi iptal edildi.');
  }

  activeSafUri = picked.uri;
  activeBackend = 'android_saf';
  activeFolderName = picked.name || 'Android Klasörü';
  saveMeta({ backend: 'android_saf', name: activeFolderName, uri: picked.uri });
  setFolderPromptDismissed(true);

  const files = await syncAllFromDeviceFolder();
  return {
    state: {
      connected: true,
      needsPermission: false,
      backend: 'android_saf',
      folderName: activeFolderName,
      folderPath: picked.uri,
      fileCount: files.length,
      readOnly: Boolean(picked.readOnly),
    },
    files,
  };
}

export async function disconnectDeviceFolder(): Promise<void> {
  activeSafUri = null;
  activeBackend = null;
  activeFolderName = '';
  saveMeta(null);
}

export function isDeviceFolderWritable(): boolean {
  return activeBackend === 'android_saf' && Boolean(activeSafUri);
}

export async function syncAllFromDeviceFolder(): Promise<VirtualFile[]> {
  if (activeBackend === 'android_saf' && activeSafUri && window.AndroidSAF) {
    const raw = await window.AndroidSAF.listFiles(activeSafUri);
    const parsed = JSON.parse(raw) as Array<string | { path: string; content?: string }>;
    const out: VirtualFile[] = [];
    for (const item of parsed.slice(0, MAX_FILES)) {
      const relPath = normalizeRelPath(typeof item === 'string' ? item : item.path);
      if (!relPath) continue;
      let content =
        typeof item === 'object' && typeof item.content === 'string' ? item.content : null;
      if (content === null) {
        content = await window.AndroidSAF.readFile(activeSafUri, relPath);
      }
      if (typeof content === 'string') {
        out.push({
          path: relPath,
          language: inferLanguageFromPath(relPath),
          content,
          updatedAt: Date.now(),
        });
      }
    }
    return out;
  }
  return [];
}

export async function readFromDeviceFolder(relPath: string): Promise<string | null> {
  const clean = normalizeRelPath(relPath);
  if (activeBackend === 'android_saf' && activeSafUri && window.AndroidSAF) {
    return (await window.AndroidSAF.readFile(activeSafUri, clean)) ?? null;
  }
  return null;
}

export async function writeToDeviceFolder(relPath: string, content: string): Promise<boolean> {
  const clean = normalizeRelPath(relPath);
  if (activeBackend === 'android_saf' && activeSafUri && window.AndroidSAF) {
    return Boolean(await window.AndroidSAF.writeFile(activeSafUri, clean, content));
  }
  return false;
}

export async function deleteFromDeviceFolder(relPath: string): Promise<boolean> {
  const clean = normalizeRelPath(relPath);
  if (activeBackend === 'android_saf' && activeSafUri && window.AndroidSAF) {
    return Boolean(await window.AndroidSAF.deleteFile(activeSafUri, clean));
  }
  return false;
}
