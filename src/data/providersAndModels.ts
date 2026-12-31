import { ModelDefinition, ProviderDefinition, ThemeId } from '../types/opencode';
import snapshot from './modelsDevSnapshot.json';

export const THEME_OPTIONS: { id: ThemeId; name: string; description: string; previewBg: string; previewAccent: string }[] = [
  { id: 'amoled', name: 'AMOLED', description: 'Saf siyah (#000000) yüksek kontrastlı karanlık tema', previewBg: '#000000', previewAccent: '#8B5CF6' },
  { id: 'opencode', name: 'OpenCode', description: 'Klasik OpenCode koyu grafit çalışma alanı', previewBg: '#0B0C0F', previewAccent: '#8B5CF6' },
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
  { command: '/orchestrator', description: 'Çoklu alt ajan orkestrasyon moduna geç' },
  { command: '/build', description: 'Doğrudan kod yazma ve düzenleme moduna geç' },
  { command: '/plan', description: 'Salt okunur mimari planlama moduna geç' },
  { command: '/files', description: 'Çalışma alanı dosya gezginini aç' },
  { command: '/models', description: 'Model seçici penceresini aç' },
  { command: '/compact', description: 'Bağlam geçmişini özetle ve sıkıştır' },
  { command: '/clear', description: 'Mevcut oturumu temizle ve yeni oturum başlat' },
];

export const KEYBOARD_SHORTCUTS = [
  { category: 'Genel', label: 'Yeni oturum', keys: 'CTRL + N' },
  { category: 'Genel', label: 'Ayarları aç', keys: 'CTRL + ,' },
  { category: 'Genel', label: 'Kenar çubuğunu aç/kapat', keys: 'CTRL + B' },
  { category: 'Genel', label: 'Terminali aç/kapat', keys: 'CTRL + `' },
  { category: 'Oturum', label: 'Model seçiciyi aç', keys: 'CTRL + M' },
  { category: 'Oturum', label: 'Oturumu durdur', keys: 'ESC' },
  { category: 'Oturum', label: 'Dosya bağlamı ekle (@)', keys: '@' },
  { category: 'Oturum', label: 'Komut menüsü (/)', keys: '/' },
];
