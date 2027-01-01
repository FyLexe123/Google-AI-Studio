import {
  ConnectedProviderConfig,
  ModelDefinition,
  OrchestratorWorker,
  ReasoningEffort,
  ResolvedReasoningEffort,
  WorkerPresetId,
} from '../types/opencode';
import { getModelKey } from './agentLogic';

export interface WorkerPresetDefinition {
  id: WorkerPresetId;
  name: string;
  role: string;
  permissionBadge: string;
  permissionShortLabel: string;
  allowedTools: string[];
  /** Human-readable tool summary for prompt context */
  toolSummary: string;
  buildCheckOnly?: boolean;
  defaultEffort: ResolvedReasoningEffort;
  autoRouterHint: string;
  defaultContext: string;
  /** Regex priority list to match preferred connected models */
  preferredPatterns: RegExp[];
  /** When true, Auto Router tries to pick a different model family than excludeModel */
  preferDifferentFamily?: boolean;
}

export const WORKER_PRESETS: WorkerPresetDefinition[] = [
  {
    id: 'planner',
    name: 'Planner / Architect',
    role: 'Planlayıcı & Mimar',
    permissionBadge: '👁️ Okuma + Web',
    permissionShortLabel: 'read · list · search · web',
    allowedTools: ['read_file', 'list_files', 'search_files', 'web_search', 'fetch_webpage', 'ask_user_questions'],
    toolSummary: 'read_file, list_files, search_files, web_search, fetch_webpage, ask_user_questions (yazma ve terminal kapalı)',
    defaultEffort: 'High',
    autoRouterHint: 'Nemotron 3.5 Super VL 120B · High',
    defaultContext:
      'Proje mimarisini yalnızca okuyarak analiz et; dosya değiştirmeden ve terminal çalıştırmadan adım adım plan çıkar.',
    preferredPatterns: [
      /nemotron.*120b/i,
      /nemotron.*super/i,
      /claude.*opus|opus/i,
      /gpt-5|o3|o1/i,
      /claude.*sonnet|sonnet/i,
      /120b|235b|405b|671b/i,
    ],
  },
  {
    id: 'explorer',
    name: 'Explorer',
    role: 'Keşifçi & Araştırmacı',
    permissionBadge: '🔎 Keşif + Web',
    permissionShortLabel: 'search · list · read · web',
    allowedTools: ['search_files', 'list_files', 'read_file', 'web_search', 'fetch_webpage', 'ask_user_questions'],
    toolSummary: 'search_files, list_files, read_file, web_search, fetch_webpage (sadece keşif ve web araştırması)',
    defaultEffort: 'Low',
    autoRouterHint: 'Gemini Flash / Nemotron 3.5 Lightning · Low',
    defaultContext:
      'Ana bağlamı şişirmeden ilgili dosya ve sembolleri hızlıca bulup kısa özet çıkar.',
    preferredPatterns: [
      /gemini.*flash/i,
      /nemotron.*lightning/i,
      /flash|lightning|mini|nano|haiku|lite/i,
    ],
  },
  {
    id: 'coder_main',
    name: 'Coder-Main',
    role: 'Ana Kodlayıcı',
    permissionBadge: '✏️ Tam Kod + Web',
    permissionShortLabel: 'read · write · edit · del · web',
    allowedTools: ['read_file', 'write_file', 'apply_diff', 'delete_file', 'list_files', 'search_files', 'web_search', 'fetch_webpage', 'download_github', 'ask_user_questions'],
    toolSummary: 'read_file, write_file, apply_diff, delete_file, web_search, fetch_webpage',
    defaultEffort: 'High',
    autoRouterHint: 'Qwen4 35B A3B · High',
    defaultContext:
      'Karmaşık ve çok dosyalı kodlama görevlerini eksiksiz, temiz ve derlenebilir şekilde uygula.',
    preferredPatterns: [
      /qwen4.*35b/i,
      /qwen.*35b.*a3b/i,
      /qwen.*coder/i,
      /sonnet|opus|gpt-5|deepseek-v3/i,
    ],
  },
  {
    id: 'coder_fast',
    name: 'Coder-Fast',
    role: 'Hızlı Kodlayıcı',
    permissionBadge: '✏️ Hızlı Kod + Web',
    permissionShortLabel: 'read · write · edit · web',
    allowedTools: ['read_file', 'write_file', 'apply_diff', 'web_search', 'fetch_webpage', 'download_github', 'ask_user_questions'],
    toolSummary: 'read_file, write_file, apply_diff, web_search, fetch_webpage (dosya silme kapalı)',
    defaultEffort: 'Low',
    autoRouterHint: 'Nemotron 3.5 Lightning 30B · Low/Med',
    defaultContext:
      'Tek dosyalık hızlı düzeltmeleri ve arayüz rötuşlarını gecikmeden tamamla.',
    preferredPatterns: [
      /nemotron.*lightning.*30b/i,
      /nemotron.*lightning/i,
      /flash|lightning|fast|turbo|mini|30b/i,
    ],
  },
  {
    id: 'reviewer',
    name: 'Reviewer',
    role: 'Denetçi & Hata Avcısı',
    permissionBadge: '🛡️ Test + Web',
    permissionShortLabel: 'read · list · build · web',
    allowedTools: ['read_file', 'list_files', 'run_terminal', 'web_search', 'fetch_webpage', 'ask_user_questions'],
    toolSummary: 'read_file, list_files, run_terminal (yalnızca test/build/lint kontrolü), web_search, fetch_webpage',
    buildCheckOnly: true,
    defaultEffort: 'High',
    autoRouterHint: 'Farklı model ailesi · High',
    defaultContext:
      'Kodları doğrudan değiştirmeden incele, test/build/lint kontrollerini çalıştır ve bulduğun hataları Orkestratöre raporla.',
    preferredPatterns: [
      /deepseek|claude|sonnet|opus|gemini.*pro|gpt-5|o3|qwen/i,
    ],
    preferDifferentFamily: true,
  },
  {
    id: 'runner_usb',
    name: 'Runner / USB Ops',
    role: 'Terminal & Donanım',
    permissionBadge: '💻 Terminal · USB · Web',
    permissionShortLabel: 'Python · Shell · USB · web',
    allowedTools: ['run_terminal', 'listUsbDevices', 'sendUsbCommand', 'readUsbSerial', 'web_search', 'ask_user_questions'],
    toolSummary: 'run_terminal, listUsbDevices, sendUsbCommand, readUsbSerial, web_search (dosya yazma kapalı)',
    defaultEffort: 'Low',
    autoRouterHint: 'Nemotron 3.5 Lightning 30B · Low',
    defaultContext:
      'Dosya mimarisine dokunmadan Python/kabuk betiklerini çalıştır ve USB OTG seri port cihazlarıyla iletişim kur.',
    preferredPatterns: [
      /nemotron.*lightning.*30b/i,
      /nemotron.*lightning/i,
      /flash|lightning|fast|turbo|mini/i,
    ],
  },
];

export function getWorkerPresetById(id?: WorkerPresetId): WorkerPresetDefinition | undefined {
  if (!id) return undefined;
  return WORKER_PRESETS.find((p) => p.id === id);
}

/**
 * Resolves a worker preset definition loosely by free-form sub-agent name (e.g. from spawn_subagent).
 */
export function resolveWorkerPresetByName(name?: string): WorkerPresetDefinition | undefined {
  if (!name) return undefined;
  const n = name.toLowerCase();
  if (/plan|architect|mimar/.test(n)) return getWorkerPresetById('planner');
  if (/explor|keşif|research|araştır|search/.test(n)) return getWorkerPresetById('explorer');
  if (/coder[-_ ]?main|ana kod|senior|main/.test(n)) return getWorkerPresetById('coder_main');
  if (/coder[-_ ]?fast|fast|hızlı/.test(n)) return getWorkerPresetById('coder_fast');
  if (/review|denet|audit|test/.test(n)) return getWorkerPresetById('reviewer');
  if (/runner|usb|terminal|shell|python|ops|donanım|hardware/.test(n)) return getWorkerPresetById('runner_usb');
  return undefined;
}

/**
 * Suggests which specialist worker preset owns a given tool name when permission is denied.
 */
export function suggestPresetForTool(toolName: string): WorkerPresetDefinition {
  if (toolName === 'delete_file') return getWorkerPresetById('coder_main')!;
  if (toolName === 'write_file' || toolName === 'apply_diff' || toolName === 'download_github') return getWorkerPresetById('coder_main')!;
  if (['run_terminal', 'listUsbDevices', 'sendUsbCommand', 'readUsbSerial'].includes(toolName)) {
    return getWorkerPresetById('runner_usb')!;
  }
  if (toolName === 'search_files' || toolName === 'web_search' || toolName === 'fetch_webpage') {
    return getWorkerPresetById('explorer')!;
  }
  return getWorkerPresetById('planner')!;
}

/**
 * Validates that a shell command run by Reviewer is strictly a non-mutating build/test/lint check.
 */
export function isSafeBuildCheckCommand(command: string): boolean {
  const trimmed = command.trim();
  if (!trimmed) return false;
  const forbiddenMutation =
    /(\brm\b|\bmv\b|\bcp\b|\bmkdir\b|\btouch\b|\bchmod\b|\bchown\b|\btee\b|\bsed\s+-i|\bapt\b|\bapt-get\b|\bpip\s+install|\bnpm\s+install|\bnpm\s+i\b|\bgit\s+reset|\bgit\s+checkout|\bgit\s+clean|>>?)/i;
  if (forbiddenMutation.test(trimmed)) return false;

  const allowedCheck =
    /^(npm\s+(run\s+)?(build|test|lint|check|typecheck)|npx\s+(tsc|vitest|eslint|vite\s+build)|pytest|python3?\s+-m\s+(pytest|py_compile|unittest)|cargo\s+(check|test|build)|go\s+(test|vet|build)|gradle\s+.*(check|test|assemble)|cat\s|ls\s|pwd\b|echo\s)/i;
  return allowedCheck.test(trimmed);
}

export function getModelFamily(model: ModelDefinition | null): string {
  if (!model) return '';
  const raw = `${model.id} ${model.name}`.toLowerCase();
  if (raw.includes('claude') || raw.includes('anthropic')) return 'anthropic';
  if (raw.includes('gemini') || raw.includes('google')) return 'google';
  if (raw.includes('qwen')) return 'qwen';
  if (raw.includes('nemotron') || raw.includes('nvidia')) return 'nvidia';
  if (raw.includes('deepseek')) return 'deepseek';
  if (raw.includes('gpt') || raw.includes('openai') || raw.includes('o1') || raw.includes('o3')) return 'openai';
  if (raw.includes('llama') || raw.includes('meta')) return 'meta';
  if (raw.includes('glm') || raw.includes('zhipu')) return 'zhipu';
  if (raw.includes('mistral')) return 'mistral';
  return model.providerId.toLowerCase();
}

export interface EffortClassification {
  effort: ResolvedReasoningEffort;
  reason: string;
}

export interface AutoRouteRecommendation {
  model: ModelDefinition | null;
  effort: ResolvedReasoningEffort;
  reason: string;
}

/**
 * Classifies prompt/task complexity into a concrete thinking effort level.
 */
export function classifyTaskEffort(
  prompt: string,
  opts: { roleHint?: string; presetId?: WorkerPresetId; hasError?: boolean; fileCount?: number } = {}
): EffortClassification {
  const preset = opts.presetId ? getWorkerPresetById(opts.presetId) : resolveWorkerPresetByName(opts.roleHint);
  const lower = prompt.toLowerCase();

  // Explicit failure / root-cause / multi-file architecture -> High
  const isComplexDebug =
    opts.hasError ||
    /başarısız|hata ayıklama|kök neden|stack trace|exception|traceback|crash|bozuldu|neden çalışmıyor|çok dosyalı|mimari|refactor|yeniden tasarla|güvenlik açığı|optimize/.test(
      lower
    );
  const isMultiFile =
    (opts.fileCount ?? 0) >= 3 ||
    /tüm dosyalar|proje genelinde|birden fazla|alt ajan|orkestratör|full[- ]stack|end[- ]to[- ]end/.test(lower);

  if (preset) {
    if (preset.id === 'coder_fast') {
      return {
        effort: isComplexDebug || isMultiFile ? 'Medium' : 'Low',
        reason: isComplexDebug || isMultiFile ? 'Orta düzey hızlı kod düzeltmesi' : 'Hızlı tek dosyalık düzenleme',
      };
    }
    return {
      effort: preset.defaultEffort,
      reason: preset.autoRouterHint,
    };
  }

  if (isComplexDebug || isMultiFile) {
    return {
      effort: 'High',
      reason: isComplexDebug
        ? 'Karmaşık hata ayıklama / kök neden analizi'
        : 'Çok dosyalı kodlama / mimari planlama',
    };
  }

  const isSimple =
    prompt.trim().length < 28 &&
    !/kod|yaz|oluştur|düzenle|düzelt|fix|build|script|usb|python|esp32|arduino/.test(lower);
  const isFastCheck =
    /^(merhaba|selam|hey|sa|teşekkür|sağol|nasılsın|tamam|ok)\b/.test(lower.trim()) ||
    /listele|list_files|klasör.*göster|durum.*nedir|ls |pwd|whoami|sürüm|version|tek satır/.test(lower);

  if (isFastCheck || isSimple) {
    if (/^(merhaba|selam|hey|sa|teşekkür|sağol|nasılsın|tamam|ok)\b/.test(lower.trim())) {
      return { effort: 'None', reason: 'Basit sohbet / hızlı yanıt' };
    }
    return { effort: 'Low', reason: 'Hızlı dosya kontrolü / basit görev' };
  }

  if (/usb|arduino|esp32|seri|serial|python|terminal|komut|pip|gcc|node|fonksiyon|bileşen|düzenle|yaz|oluştur|ekle|review|incele/.test(lower)) {
    return { effort: 'Medium', reason: 'Standart kod düzenleme / betik oluşturma' };
  }

  return { effort: 'Medium', reason: 'Genel kodlama ve analiz görevi' };
}

function scoreModelForEffort(
  model: ModelDefinition,
  effort: ResolvedReasoningEffort,
  preset?: WorkerPresetDefinition,
  excludeFamily?: string
): number {
  const id = `${model.id} ${model.name}`.toLowerCase();
  let score = 0;

  if (preset) {
    for (let i = 0; i < preset.preferredPatterns.length; i++) {
      if (preset.preferredPatterns[i].test(id)) {
        score += 120 - i * 18;
        break;
      }
    }
    if (preset.preferDifferentFamily && excludeFamily) {
      const fam = getModelFamily(model);
      if (fam && fam !== excludeFamily) {
        score += 55;
      } else if (fam && fam === excludeFamily) {
        score -= 40;
      }
    }
  }

  const isHeavy =
    /opus|sonnet|pro\b|gpt-5|gpt-4\.1|o3|o1|r1|reasoner|qwen.*(32b|35b|72b|235b|coder|max)|70b|120b|405b|671b|deepseek-v3/.test(
      id
    );
  const isFast =
    /flash|mini|nano|haiku|lightning|turbo|small|fast|7b|8b|9b|3b|4b|14b|lite|instant/.test(id);

  if (effort === 'High' || effort === 'XHigh' || effort === 'Max') {
    if (isHeavy) score += 50;
    if (model.capabilities.reasoning) score += 25;
    if (model.capabilities.tools) score += 10;
    if (isFast) score -= 15;
  } else if (effort === 'Low' || effort === 'None') {
    if (isFast) score += 45;
    if (model.isFree) score += 12;
    if (isHeavy) score -= 10;
  } else {
    if (model.capabilities.tools) score += 20;
    if (isHeavy) score += 18;
    if (isFast) score += 10;
    if (model.capabilities.reasoning) score += 12;
  }

  if (model.isFree) score += 3;
  return score;
}

/**
 * Recommends the best connected enabled model and concrete reasoning effort for a given task/preset.
 */
export function recommendModelForTask(
  prompt: string,
  models: ModelDefinition[],
  connectedProviders: Record<string, ConnectedProviderConfig>,
  fallbackModel: ModelDefinition | null,
  opts: {
    roleHint?: string;
    presetId?: WorkerPresetId;
    excludeModel?: ModelDefinition | null;
    hasError?: boolean;
    fileCount?: number;
  } = {}
): AutoRouteRecommendation {
  const preset = opts.presetId ? getWorkerPresetById(opts.presetId) : resolveWorkerPresetByName(opts.roleHint);
  const { effort, reason } = classifyTaskEffort(prompt, { ...opts, presetId: preset?.id });

  const candidates = models.filter(
    (m) => m.enabled && Boolean(connectedProviders[m.providerId])
  );

  if (candidates.length === 0) {
    return { model: fallbackModel, effort, reason };
  }

  const excludeFamily = preset?.preferDifferentFamily
    ? getModelFamily(opts.excludeModel ?? fallbackModel)
    : undefined;

  let best = candidates[0];
  let bestScore = scoreModelForEffort(best, effort, preset, excludeFamily);

  for (let i = 1; i < candidates.length; i++) {
    const s = scoreModelForEffort(candidates[i], effort, preset, excludeFamily);
    if (s > bestScore) {
      bestScore = s;
      best = candidates[i];
    }
  }

  return { model: best, effort, reason };
}

export function formatEffortBadge(
  requested: ReasoningEffort,
  resolved?: ResolvedReasoningEffort
): string {
  if (requested === 'Auto') {
    return resolved ? `Otomatik → ${resolved}` : 'Otomatik';
  }
  return requested;
}

export function createWorkerFromPreset(
  presetId: WorkerPresetId,
  defaultModel: ModelDefinition | null
): OrchestratorWorker {
  const preset = getWorkerPresetById(presetId) ?? WORKER_PRESETS[0];
  return {
    id: `worker_${preset.id}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    presetId: preset.id,
    name: preset.name,
    role: preset.role,
    task: preset.defaultContext,
    modelKey: defaultModel ? getModelKey(defaultModel) : null,
    effort: 'Auto',
    status: 'waiting',
    permissionBadge: preset.permissionBadge,
    allowedTools: [...preset.allowedTools],
    buildCheckOnly: preset.buildCheckOnly,
  };
}

export function createDefaultOrchestratorWorkers(
  defaultModel: ModelDefinition | null
): OrchestratorWorker[] {
  return WORKER_PRESETS.map((preset) => ({
    id: `worker_${preset.id}`,
    presetId: preset.id,
    name: preset.name,
    role: preset.role,
    task: preset.defaultContext,
    modelKey: defaultModel ? getModelKey(defaultModel) : null,
    effort: 'Auto',
    status: 'waiting',
    permissionBadge: preset.permissionBadge,
    allowedTools: [...preset.allowedTools],
    buildCheckOnly: preset.buildCheckOnly,
  }));
}
