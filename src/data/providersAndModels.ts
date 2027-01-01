import { ModelDefinition, ProviderDefinition, ShortcutActionId, ThemeId } from '../types/opencode';
import snapshot from './modelsDevSnapshot.json';

export const THEME_OPTIONS: { id: ThemeId; name: string; description: string; previewBg: string; previewAccent: string }[] = [
  { id: 'amoled', name: 'AMOLED', description: 'Saf siyah (#000000) yüksek kontrastlı karanlık tema', previewBg: '#000000', previewAccent: '#8B5CF6' },
  { id: 'opencode', name: 'OpenCode', description: 'Klasik OpenCode koyu (#0E0E11) çalışma alanı', previewBg: '#0E0E11', previewAccent: '#8B5CF6' },
  { id: 'catppuccin', name: 'Catppuccin', description: 'Catppuccin Mocha yumuşak pastel koyu palet', previewBg: '#1E1E2E', previewAccent: '#CBA6F7' },
  { id: 'aura', name: 'Aura', description: 'Derin mor tonlu gece geliştirici teması', previewBg: '#15141B', previewAccent: '#A277FF' },
  { id: 'ayu', name: 'Ayu', description: 'Sıcak kehribar vurgulu modern karanlık tema', previewBg: '#0B0E14', previewAccent: '#FFB454' },
];

type RawProviderTuple = [
  id: string,
  name: string,
  description: string,
  apiFormatCode: number, // 0 = openai, 1 = gemini, 2 = anthropic
  defaultBaseUrl: string,
  popularFlag: number,
  keyPlaceholder: string,
  docsHint: string,
];

type RawModelTuple = [
  providerId: string,
  id: string,
  name: string,
  contextWindow: number,
  isFreeFlag: number,
  capFlags: number,
];

const rawData = snapshot as {
  providers: RawProviderTuple[];
  models: RawModelTuple[];
};

export const PROVIDERS_CATALOG: ProviderDefinition[] = rawData.providers.map(
  ([id, name, description, apiFormatCode, defaultBaseUrl, popularFlag, keyPlaceholder, docsHint]) => ({
    id,
    name,
    description,
    apiFormat: apiFormatCode === 1 ? 'gemini' : apiFormatCode === 2 ? 'anthropic' : 'openai',
    defaultBaseUrl,
    popular: popularFlag === 1,
    keyPlaceholder: keyPlaceholder || undefined,
    docsHint: docsHint || undefined,
  })
);

const providerNameById = new Map<string, string>(PROVIDERS_CATALOG.map((p) => [p.id, p.name]));

export const INITIAL_MODELS_CATALOG: ModelDefinition[] = rawData.models.map(
  ([providerId, id, name, contextWindow, isFreeFlag, capFlags]) => ({
    id,
    name,
    providerId,
    providerName: providerNameById.get(providerId) ?? providerId,
    contextWindow,
    isFree: isFreeFlag === 1,
    enabled: true,
    capabilities: {
      text: true,
      pdf: (capFlags & 8) !== 0,
      image: (capFlags & 4) !== 0,
      audio: (capFlags & 16) !== 0,
      video: (capFlags & 32) !== 0,
      reasoning: (capFlags & 1) !== 0,
      tools: (capFlags & 2) !== 0,
    },
  })
);

export const SLASH_COMMANDS = [
  { command: '/help', description: 'Kullanılabilir komutları ve araçları listele' },
  { command: '/undo', description: 'Son dosya değişikliğini geri al (checkpoint)' },
  { command: '/redo', description: 'Geri alınan değişikliği ileri al' },
  { command: '/orchestrator', description: 'Çoklu alt ajan orkestrasyon moduna geç' },
  { command: '/build', description: 'Doğrudan kod yazma ve düzenleme moduna geç' },
  { command: '/plan', description: 'Salt okunur mimari planlama moduna geç' },
  { command: '/files', description: 'Çalışma alanı dosya gezginini aç' },
  { command: '/models', description: 'Model seçici penceresini aç' },
  { command: '/compact', description: 'Bağlam geçmişini özetle ve sıkıştır' },
  { command: '/clear', description: 'Mevcut oturumu temizle ve yeni oturum başlat' },
];

export const DEFAULT_SHORTCUTS: Record<ShortcutActionId, string> = {
  newSession: 'CTRL + N',
  openSettings: 'CTRL + ,',
  toggleSidebar: 'CTRL + B',
  toggleTerminal: 'CTRL + `',
  openModelSelector: 'CTRL + M',
  undoChange: 'CTRL + Z',
  redoChange: 'CTRL + SHIFT + Z',
  stopSession: 'ESC',
};

export const SHORTCUT_ACTION_META: Array<{
  id: ShortcutActionId;
  category: string;
  label: string;
  labelEn: string;
}> = [
  { id: 'newSession', category: 'Genel', label: 'Yeni oturum', labelEn: 'New session' },
  { id: 'openSettings', category: 'Genel', label: 'Ayarları aç', labelEn: 'Open settings' },
  { id: 'toggleSidebar', category: 'Genel', label: 'Kenar çubuğunu aç/kapat', labelEn: 'Toggle sidebar' },
  { id: 'toggleTerminal', category: 'Genel', label: 'Terminali aç/kapat', labelEn: 'Toggle terminal' },
  { id: 'openModelSelector', category: 'Oturum', label: 'Model seçiciyi aç', labelEn: 'Open model selector' },
  { id: 'undoChange', category: 'Düzenleme', label: 'Değişikliği geri al (/undo)', labelEn: 'Undo file change' },
  { id: 'redoChange', category: 'Düzenleme', label: 'Değişikliği ileri al (/redo)', labelEn: 'Redo file change' },
  { id: 'stopSession', category: 'Oturum', label: 'Oturumu veya pencereyi kapat', labelEn: 'Stop session or close panel' },
];

export const KEYBOARD_SHORTCUTS = [
  { category: 'Oturum', label: 'Dosya bağlamı ekle (@)', keys: '@' },
  { category: 'Oturum', label: 'Komut menüsü (/)', keys: '/' },
  { category: 'Oturum', label: 'Doğrudan kabuk modu (!)', keys: '!' },
];

export function matchesShortcut(e: KeyboardEvent, comboStr: string): boolean {
  const combo = (comboStr || '').trim().toUpperCase();
  if (!combo) return false;
  const parts = combo.split('+').map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return false;

  const needMod = parts.includes('CTRL') || parts.includes('CMD') || parts.includes('MOD');
  const needShift = parts.includes('SHIFT');
  const needAlt = parts.includes('ALT');
  const mainToken = parts[parts.length - 1];

  const hasMod = e.ctrlKey || e.metaKey;
  if (needMod !== hasMod) return false;
  if (needShift !== e.shiftKey) return false;
  if (needAlt !== e.altKey) return false;

  const keyUpper = e.key.toUpperCase();
  if (mainToken === 'ESC' || mainToken === 'ESCAPE') {
    return e.key === 'Escape';
  }
  if (mainToken === '`' || mainToken === 'BACKQUOTE') {
    return e.key === '`' || e.code === 'Backquote';
  }
  if (mainToken === ',') {
    return e.key === ',' || e.code === 'Comma';
  }
  return keyUpper === mainToken;
}

export function formatKeyboardEventToCombo(e: KeyboardEvent): string | null {
  if (['Control', 'Meta', 'Shift', 'Alt'].includes(e.key)) return null;
  const tokens: string[] = [];
  if (e.ctrlKey || e.metaKey) tokens.push('CTRL');
  if (e.shiftKey) tokens.push('SHIFT');
  if (e.altKey) tokens.push('ALT');

  let keyName = '';
  if (e.key === 'Escape') keyName = 'ESC';
  else if (e.key === '`' || e.code === 'Backquote') keyName = '`';
  else if (e.key === ' ') keyName = 'SPACE';
  else if (e.key.length === 1) keyName = e.key.toUpperCase();
  else keyName = e.key.toUpperCase();

  if (!keyName) return null;
  tokens.push(keyName);
  return tokens.join(' + ');
}
