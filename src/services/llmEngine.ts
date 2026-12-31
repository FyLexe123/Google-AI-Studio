import {
  AgentMode,
  AppPreferences,
  ConnectedProviderConfig,
  ExecutionEnvironment,
  InstalledIntegration,
  ModelDefinition,
  OrchestratorWorker,
  ProviderDefinition,
  ReasoningEffort,
  SubAgentRun,
  TaskTableRow,
  TerminalEntry,
  TimelineBlock,
  ToolCallItem,
  VirtualFile,
} from '../types/opencode';
import { PROVIDERS_CATALOG } from '../data/providersAndModels';
import {
  executeIntegrationTool,
  getConnectedIntegrationToolDeclarations,
  getIntegrationToolsForPreset,
} from './integrationsService';
import {
  buildProviderRequestPlan,
  computeDiffStats,
  getModelKey,
  simulateTerminalCommand,
  vfsApplyDiff,
  vfsDeleteFile,
  vfsListFiles,
  vfsReadFile,
  vfsSearchFiles,
  vfsWriteFile,
} from '../utils/agentLogic';
import {
  classifyTaskEffort,
  getWorkerPresetById,
  isSafeBuildCheckCommand,
  recommendModelForTask,
  resolveWorkerPresetByName,
  suggestPresetForTool,
} from '../utils/autoRouter';
import {
  deleteFromDeviceFolder,
  isDeviceFolderWritable,
  readFromDeviceFolder,
  syncAllFromDeviceFolder,
  writeToDeviceFolder,
} from './deviceFolder';
import {
  listUsbDevices as usbListDevices,
  readUsbSerial as usbReadSerial,
  sendUsbCommand as usbSendCommand,
} from './usbSerial';
import { execAndroidLinux, hasAndroidLinux } from './androidLinux';
import {
  downloadFromGitHub,
  fetchWebPageContent,
  formatWebSearchResults,
  performWebSearch,
} from './webSearch';

export interface AgentRunCallbacks {
  onBlocksChange: (blocks: TimelineBlock[]) => void;
  onSubAgentsChange: (subAgents: SubAgentRun[]) => void;
  onTelemetry: (stats: {
    statusLabel: string;
    durationSec: number;
    tokensPerSec: number;
    tokensDelta: number;
  }) => void;
  onFilesChange: (files: VirtualFile[]) => void;
  onTerminalEntry: (entry: TerminalEntry) => void;
  onResolvedEffort?: (effort: Exclude<ReasoningEffort, 'Auto'>, reason: string) => void;
  onDynamicRouterSummary?: (summary: { modelName: string; effort: string; workerCount: number; reason: string }) => void;
  onUpdateProjectMemory?: (nextMarkdown: string) => void;
  onRequestModelSwitch?: (req: {
    requestId: string;
    agentName: string;
    reason: string;
    currentModelName: string;
    proposedModelKey: string;
    proposedModelName: string;
    proposedEffort: Exclude<ReasoningEffort, 'Auto'>;
  }) => Promise<{ decision: 'approve' | 'keep' | 'custom'; modelKey?: string; effort?: ReasoningEffort }>;
  onRequestPermission?: (req: {
    requestId: string;
    toolName: string;
    description: string;
  }) => Promise<{ approved: boolean }>;
}

export interface AgentRunParams {
  prompt: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  mode: AgentMode;
  reasoningEffort: ReasoningEffort;
  model: ModelDefinition;
  provider: ProviderDefinition;
  providerConfig: ConnectedProviderConfig;
  autoRouterModels?: ModelDefinition[];
  connectedProviders?: Record<string, ConnectedProviderConfig>;
  modelSwitchMode?: 'ask' | 'auto';
  autoAcceptTraces?: boolean;
  orchestratorWorkers?: OrchestratorWorker[];
  autoRouterEnabled?: boolean;
  installedIntegrations?: InstalledIntegration[];
  projectMemoryMarkdown?: string;
  files: VirtualFile[];
  workspacePath: string;
  executionEnvironment: ExecutionEnvironment;
  localBridgeUrl: string;
  deviceFolderName?: string;
  enabledExtensions?: AppPreferences['extensions'];
  signal: AbortSignal;
  callbacks: AgentRunCallbacks;
}

interface RawToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

const TOOL_DECLARATIONS = [
  {
    name: 'list_files',
    description: 'Çalışma alanındaki dosyaları listeler.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Opsiyonel alt dizin yolu (örn. src/core)' },
      },
    },
  },
  {
    name: 'read_file',
    description: 'Belirtilen dosyanın içeriğini satır numaralarıyla okur.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Okunacak dosya yolu' },
        offset: { type: 'number', description: 'Başlangıç satırı (1-tabanlı)' },
        limit: { type: 'number', description: 'Maksimum satır sayısı' },
      },
      required: ['path'],
    },
  },
  {
    name: 'write_file',
    description: 'Yeni dosya oluşturur veya mevcut dosyayı tamamen günceller.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Dosya yolu' },
        content: { type: 'string', description: 'Dosyanın tam içeriği' },
      },
      required: ['path', 'content'],
    },
  },
  {
    name: 'apply_diff',
    description: 'Bir dosyada belirli bir kod bloğunu yenisiyle değiştirir.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Dosya yolu' },
        search: { type: 'string', description: 'Değiştirilecek mevcut kod parçası' },
        replace: { type: 'string', description: 'Yeni kod parçası' },
      },
      required: ['path', 'search', 'replace'],
    },
  },
  {
    name: 'delete_file',
    description: 'Çalışma klasöründeki belirtilen dosyayı siler.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Silinecek dosya yolu' },
      },
      required: ['path'],
    },
  },
  {
    name: 'search_files',
    description: 'Dosyalar içinde metin/sembol araması yapar.',
    parameters: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'Aranacak ifade' },
        path: { type: 'string', description: 'Opsiyonel dizin süzgeci' },
      },
      required: ['pattern'],
    },
  },
  {
    name: 'run_terminal',
    description: 'Çalışma alanında terminal komutu çalıştırır (örn. npm run build, tsc, ls).',
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Çalıştırılacak kabuk komutu' },
      },
      required: ['command'],
    },
  },
  {
    name: 'spawn_subagent',
    description: 'Karmaşık veya paralel dosya görevlerini yürütmek için alt ajan başlatır.',
    parameters: {
      type: 'object',
      properties: {
        agent_name: { type: 'string', description: 'Alt ajan adı (örn. Coder-fast, Explorer)' },
        task: { type: 'string', description: 'Alt ajana verilecek net görev tanımı' },
        target_files: {
          type: 'array',
          items: { type: 'string' },
          description: 'Üzerinde çalışılacak dosya yolları listesi',
        },
      },
      required: ['agent_name', 'task'],
    },
  },
  {
    name: 'listUsbDevices',
    description: 'OTG ile bağlı USB donanım cihazlarını (Arduino, ESP32, seri port vb.), VID/PID ve izin durumlarını listeler.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'sendUsbCommand',
    description: 'Seçili ve izinli USB seri cihazına (Arduino/ESP32 vb.) veri veya komut gönderir.',
    parameters: {
      type: 'object',
      properties: {
        data: { type: 'string', description: 'Gönderilecek metin/komut (ör. LED_ON)' },
        baudRate: { type: 'number', description: 'Opsiyonel baud hızı (ör. 9600, 115200)' },
      },
      required: ['data'],
    },
  },
  {
    name: 'readUsbSerial',
    description: 'USB seri portundan gelen canlı veriyi okur ve sohbet/terminal akışına aktarır.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'web_search',
    description: 'İnternette güncel bilgi, dokümantasyon, hata çözümü veya kütüphane kullanımı araması yapar.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Arama sorgusu' },
        maxResults: { type: 'number', description: 'Maksimum sonuç sayısı (1-10, varsayılan 6)' },
      },
      required: ['query'],
    },
  },
  {
    name: 'fetch_webpage',
    description: 'Herkese açık bir web sayfasının (http/https) metin içeriğini okuyup özet bağlama aktarır.',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Okunacak sayfa URL adresi' },
      },
      required: ['url'],
    },
  },
  {
    name: 'download_github',
    description:
      'Açık bir GitHub deposundan, alt klasöründen veya ham dosya bağlantısından dosyaları indirip doğrudan çalışma klasörüne kaydeder.',
    parameters: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: 'GitHub repo/dosya URL adresi veya sahip/repo (ör. https://github.com/user/repo)',
        },
        targetDir: {
          type: 'string',
          description: 'Opsiyonel hedef alt klasör yolu (boş bırakılırsa köke veya repo adına kaydedilir)',
        },
        branch: {
          type: 'string',
          description: 'Opsiyonel dal (branch) adı',
        },
        maxFiles: {
          type: 'number',
          description: 'İndirilecek maksimum dosya sayısı (varsayılan 20, en fazla 40)',
        },
      },
      required: ['url'],
    },
  },
];

function findConfiguredWorker(
  workers: OrchestratorWorker[] | undefined,
  agentName: string
): OrchestratorWorker | undefined {
  if (!workers || workers.length === 0) return undefined;
  const norm = agentName.trim().toLowerCase();
  const exact = workers.find((w) => w.name.trim().toLowerCase() === norm);
  if (exact) return exact;
  const preset = resolveWorkerPresetByName(agentName);
  if (preset) {
    const byPreset = workers.find((w) => w.presetId === preset.id);
    if (byPreset) return byPreset;
  }
  return workers.find((w) => {
    const wName = w.name.trim().toLowerCase();
    return wName.includes(norm) || norm.includes(wName);
  });
}

function buildSystemPrompt(
  mode: AgentMode,
  workspacePath: string,
  files: VirtualFile[],
  isSubAgent = false,
  deviceFolderName?: string,
  subAgentRoleInfo?: { name: string; role: string; toolSummary: string; badge: string },
  githubDownloadEnabled = false,
  orchestratorWorkers?: OrchestratorWorker[],
  availableModels?: ModelDefinition[],
  installedIntegrations?: InstalledIntegration[],
  projectMemoryMarkdown?: string
): string {
  const fileSummary = files.map((f) => f.path).join(', ');
  const activeWorkers = (orchestratorWorkers || []).filter((w) => w.enabled !== false);
  const connectedIntegrations = (installedIntegrations || []).filter((i) => i.connected);

  let orchestratorRosterBlock = '';
  if (mode === 'Orchestrator' && !isSubAgent) {
    if (activeWorkers.length > 0) {
      const lines = activeWorkers.map((w) => {
        const modelObj = w.modelKey && availableModels
          ? availableModels.find((m) => getModelKey(m) === w.modelKey)
          : undefined;
        const modelLabel = modelObj ? modelObj.name : 'Ana Orkestratör Modeli';
        const baseTools = w.allowedTools?.length ? w.allowedTools : [];
        const pluginTools = getIntegrationToolsForPreset(installedIntegrations, w.presetId);
        const mergedTools = Array.from(new Set([...baseTools, ...pluginTools]));
        const toolsLabel = mergedTools.length ? mergedTools.join(', ') : 'rol varsayılanı';
        const taskNote = w.task?.trim() ? ` | Rol Talimatı: "${w.task.trim()}"` : '';
        return `- ${w.name} (${w.role}): Model=${modelLabel}, Efor=${w.effort}, Yetki=${w.permissionBadge || 'Sınırlı Yetki'}, Araçlar=[${toolsLabel}]${taskNote}`;
      });
      orchestratorRosterBlock = [
        `Kurulu Aktif İşçi Kadrosu (${activeWorkers.length} işçi):`,
        ...lines,
        `Kural: Alt görev dağıtırken SADECE yukarıdaki aktif işçilerin tam adını spawn_subagent aracının agent_name alanına yaz. Pasif veya listede olmayan işçi çağırma.`,
      ].join('\n');
    } else if (orchestratorWorkers && orchestratorWorkers.length > 0) {
      orchestratorRosterBlock =
        'Uyarı: Orkestratör Kurulum Merkezi\'nde şu anda aktif işçi seçili değil. Görevi doğrudan kendi araçlarınla çöz.';
    }
  }

  const integrationsBlock =
    connectedIntegrations.length > 0
      ? `Bağlı Eklentiler & MCP Araçları: ${connectedIntegrations
          .map((i) => `${i.name}${i.tools.length ? ` (${i.tools.map((t) => t.name).join(', ')})` : ''}`)
          .join(' | ')}`
      : '';

  const memoryConnected = connectedIntegrations.some((i) => i.id === 'agent_memory');
  const memoryBlock =
    memoryConnected && projectMemoryMarkdown?.trim()
      ? `Kalıcı Proje Hafızası (MEMORY.md):\n${projectMemoryMarkdown.trim().slice(0, 3000)}`
      : '';

  const modeDirective =
    mode === 'Plan'
      ? 'Mod: Plan (salt okunur). Dosyaları incele ama write_file/apply_diff/delete_file çağırmadan adım adım mimari plan sun.'
      : mode === 'Orchestrator'
        ? activeWorkers.length > 0
          ? 'Mod: Orchestrator. Karmaşık veya çok adımlı görevleri kurulu aktif uzman işçilere spawn_subagent üzerinden dağıt ve sonuçları birleştir.'
          : 'Mod: Orchestrator. Karmaşık veya çok dosyalı görevlerde `spawn_subagent` ile yetkili uzman işçiyi başlat: Planner / Architect (sadece okuma), Explorer (arama/okuma), Coder-Main (tam kod yazma), Coder-Fast (hızlı düzenleme), Reviewer (salt okunur + test/build), Runner / USB Ops (terminal, Python ve USB OTG).'
        : 'Mod: Build. Doğrudan dosya okuma, yazma, diff uygulama, silme ve terminal doğrulama araçlarını kullan.';

  const folderNote = deviceFolderName
    ? `Gerçek cihaz klasörü bağlı: "${deviceFolderName}" — yaptığın tüm dosya değişiklikleri doğrudan kullanıcının cihazına kaydedilir.`
    : `Çalışma alanı: ${workspacePath}`;

  const subDirective = subAgentRoleInfo
    ? `Rolün: ${subAgentRoleInfo.name} (${subAgentRoleInfo.role}) — Yetki: ${subAgentRoleInfo.badge}. SADECE şu araçları kullanabilirsin: ${subAgentRoleInfo.toolSummary}. Yetkin dışındaki bir işlem gerekirse aracı çağırma, Orkestratöre bildir.`
    : 'Rolün: Alt Ajan (Sub-agent). Verilen alt görevi hızlı ve eksiksiz tamamla.';

  return [
    `Sen OpenCode Desktop IDE içinde çalışan kıdemli yazılım mühendisi ajanısın.`,
    isSubAgent ? subDirective : modeDirective,
    orchestratorRosterBlock,
    integrationsBlock,
    memoryBlock,
    folderNote,
    `Mevcut dosyalar: ${fileSummary || '(henüz dosya yok)'}`,
    `Donanım erişimi: Bağlı Arduino/ESP32 gibi USB OTG cihazlarıyla iletişim için listUsbDevices, sendUsbCommand ve readUsbSerial araçlarını kullan.`,
    `Web erişimi: Güncel bilgi, dokümantasyon, API referansı veya hata çözümü gerektiğinde web_search ve fetch_webpage araçlarını kullanarak internette arama yap.`,
    githubDownloadEnabled
      ? `GitHub indirme: Kullanıcı açıkça GitHub'dan dosya veya repo indirmeni isterse download_github aracını kullanabilirsin.`
      : '',
    `Kullanıcıyla aynı dilde (varsayılan Türkçe) net, teknik ve öz yanıt ver.`,
  ]
    .filter(Boolean)
    .join('\n');
}

async function callLocalBridgeTool(
  bridgeUrl: string,
  toolName: string,
  args: Record<string, unknown>
): Promise<{ ok: boolean; output: string }> {
  const cleanUrl = bridgeUrl.replace(/\/$/, '');
  const res = await fetch(`${cleanUrl}/api/tool`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tool: toolName, args }),
  });
  if (!res.ok) {
    throw new Error(`Yerel sunucu yanıt vermedi (${res.status})`);
  }
  const json = (await res.json()) as { ok?: boolean; output?: string; error?: string };
  return { ok: json.ok !== false, output: json.output ?? json.error ?? '' };
}

function shouldUseProxy(rawUrl: string): boolean {
  try {
    if (
      typeof window !== 'undefined' &&
      (window.location.hostname === 'appassets.androidplatform.net' ||
        window.location.protocol === 'file:')
    ) {
      return false;
    }
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    // Local user-device endpoints (e.g. Ollama on 127.0.0.1:11434) must be hit directly from browser
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
      return false;
    }
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

async function proxyFetch(
  url: string,
  options: { method?: string; headers?: Record<string, string>; body?: unknown; signal?: AbortSignal } = {}
): Promise<Response> {
  const method = (options.method || 'GET').toUpperCase();
  if (!shouldUseProxy(url) || typeof window === 'undefined') {
    const fetchOpts: RequestInit = {
      method,
      headers: options.headers,
      signal: options.signal,
    };
    if (method !== 'GET' && method !== 'HEAD' && options.body !== undefined) {
      fetchOpts.body = typeof options.body === 'string' ? options.body : JSON.stringify(options.body);
    }
    return fetch(url, fetchOpts);
  }

  return fetch('/api/proxy', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url,
      method,
      headers: options.headers || {},
      body: method !== 'GET' && method !== 'HEAD' ? options.body : undefined,
    }),
    signal: options.signal,
  });
}

export async function fetchProviderLiveModels(
  provider: ProviderDefinition,
  providerConfig: ConnectedProviderConfig
): Promise<ModelDefinition[]> {
  const rawBase = (providerConfig.baseUrl || provider.defaultBaseUrl).trim().replace(/\/+$/, '');
  const baseUrl = rawBase
    .replace(/\/chat\/completions$/i, '')
    .replace(/\/messages$/i, '')
    .replace(/\/models$/i, '');
  const apiKey = (providerConfig.apiKey || '').trim();

  if (provider.apiFormat === 'gemini') {
    const res = await proxyFetch(`${baseUrl}/models?key=${encodeURIComponent(apiKey)}`, { method: 'GET' });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`Gemini model listesi alınamadı (${res.status}): ${errBody.slice(0, 140)}`);
    }
    const data = (await res.json()) as {
      models?: Array<{
        name?: string;
        displayName?: string;
        inputTokenLimit?: number;
        supportedGenerationMethods?: string[];
      }>;
    };
    return (data.models ?? [])
      .filter((m) => m.name && (m.supportedGenerationMethods?.includes('generateContent') ?? true))
      .map((m) => {
        const cleanId = String(m.name).replace(/^models\//, '');
        const isReasoning = cleanId.includes('2.5') || cleanId.includes('thinking') || cleanId.includes('pro');
        return {
          id: cleanId,
          name: m.displayName || cleanId,
          providerId: provider.id,
          providerName: provider.name,
          contextWindow: m.inputTokenLimit || 1048576,
          isFree: cleanId.includes('flash'),
          enabled: true,
          capabilities: {
            text: true,
            pdf: true,
            image: true,
            audio: true,
            video: true,
            reasoning: isReasoning,
            tools: true,
          },
        };
      });
  }

  if (provider.apiFormat === 'anthropic') {
    const res = await proxyFetch(`${baseUrl}/models`, {
      method: 'GET',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`Anthropic model listesi alınamadı (${res.status}): ${errBody.slice(0, 140)}`);
    }
    const data = (await res.json()) as { data?: Array<{ id: string; display_name?: string }> };
    return (data.data ?? []).map((m) => ({
      id: m.id,
      name: m.display_name || m.id,
      providerId: provider.id,
      providerName: provider.name,
      contextWindow: 200000,
      isFree: false,
      enabled: true,
      capabilities: {
        text: true,
        pdf: true,
        image: true,
        audio: false,
        video: false,
        reasoning: m.id.includes('sonnet-4') || m.id.includes('opus-4') || m.id.includes('3-7'),
        tools: true,
      },
    }));
  }

  const headers: Record<string, string> = {};
  if (apiKey && apiKey !== 'ollama-local') {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  if (baseUrl.includes('openrouter.ai') && typeof window !== 'undefined') {
    headers['HTTP-Referer'] = window.location.origin;
    headers['X-Title'] = 'OpenCode Desktop IDE';
  }
  const res = await proxyFetch(`${baseUrl}/models`, { method: 'GET', headers });
  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(`Model listesi alınamadı (${res.status}): ${errBody.slice(0, 140)}`);
  }
  const rawData = (await res.json()) as
    | { data?: Array<{ id?: string; name?: string; context_length?: number }>; models?: Array<{ id?: string; name?: string; context_length?: number }> }
    | Array<{ id?: string; name?: string; context_length?: number }>;
  const list = Array.isArray(rawData)
    ? rawData
    : Array.isArray(rawData?.data)
      ? rawData.data
      : Array.isArray(rawData?.models)
        ? rawData.models
        : [];
  return list
    .filter((m) => Boolean(m?.id || m?.name))
    .slice(0, 120)
    .map((m) => {
      const id = String(m.id || m.name);
      const lower = id.toLowerCase();
      const isReasoning =
        lower.includes('reason') ||
        lower.includes('r1') ||
        lower.includes('o1') ||
        lower.includes('o3') ||
        lower.includes('o4') ||
        lower.includes('nemotron') ||
        lower.includes('thinking') ||
        lower.includes('qwen3');
      return {
        id,
        name: m.name || id,
        providerId: provider.id,
        providerName: provider.name,
        contextWindow: m.context_length || 131072,
        isFree: lower.includes(':free'),
        enabled: true,
        capabilities: {
          text: true,
          pdf: false,
          image: lower.includes('vl') || lower.includes('vision') || lower.includes('gpt-4'),
          audio: false,
          video: lower.includes('vl'),
          reasoning: isReasoning,
          tools: true,
        },
      };
    });
}

async function streamOpenAICompatible(
  url: string,
  headers: Record<string, string>,
  body: Record<string, unknown>,
  signal: AbortSignal,
  onThoughtDelta: (text: string) => void,
  onTextDelta: (text: string) => void
): Promise<{ text: string; thinking: string; toolCalls: RawToolCall[]; completionTokens: number }> {
  const sendRequest = (payloadBody: Record<string, unknown>) =>
    proxyFetch(url, {
      method: 'POST',
      headers,
      body: payloadBody,
      signal,
    });

  let response = await sendRequest(body);

  // Auto-retry once stripping optional params that some OpenAI-compatible providers reject (HTTP 400/422)
  if (!response.ok && (response.status === 400 || response.status === 422)) {
    const errText = await response.text().catch(() => '');
    const lowerErr = errText.toLowerCase();
    const retryBody: Record<string, unknown> = { ...body };
    let modified = false;
    if (lowerErr.includes('reasoning') || lowerErr.includes('effort')) {
      delete retryBody.reasoning;
      delete retryBody.reasoning_effort;
      modified = true;
    }
    if (lowerErr.includes('tool') || lowerErr.includes('function')) {
      delete retryBody.tools;
      delete retryBody.tool_choice;
      modified = true;
    }
    if (!modified && (retryBody.reasoning || retryBody.reasoning_effort)) {
      delete retryBody.reasoning;
      delete retryBody.reasoning_effort;
      modified = true;
    }
    if (modified) {
      response = await sendRequest(retryBody);
      if (!response.ok && (response.status === 400 || response.status === 422) && retryBody.tools) {
        delete retryBody.tools;
        delete retryBody.tool_choice;
        response = await sendRequest(retryBody);
      }
    } else {
      throw new Error(`API Hatası (${response.status}): ${errText.slice(0, 260) || response.statusText}`);
    }
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`API Hatası (${response.status}): ${errText.slice(0, 260) || response.statusText}`);
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('application/json') && !contentType.includes('event-stream')) {
    const json = (await response.json().catch(() => ({}))) as {
      choices?: Array<{
        message?: {
          content?: string;
          reasoning_content?: string;
          reasoning?: string;
          tool_calls?: Array<{ id?: string; function?: { name?: string; arguments?: string } }>;
        };
      }>;
      error?: { message?: string };
    };
    if (json.error?.message) {
      throw new Error(`API Hatası: ${json.error.message}`);
    }
    const msg = json.choices?.[0]?.message;
    const thinking = msg?.reasoning_content || msg?.reasoning || '';
    const text = msg?.content || '';
    if (thinking) onThoughtDelta(thinking);
    if (text) onTextDelta(text);
    const toolCalls: RawToolCall[] = (msg?.tool_calls ?? [])
      .filter((tc) => tc.function?.name)
      .map((tc, idx) => {
        let args: Record<string, unknown> = {};
        try {
          args = tc.function?.arguments ? JSON.parse(tc.function.arguments) : {};
        } catch {
          args = {};
        }
        return {
          id: tc.id || `call_${idx}_${Date.now()}`,
          name: String(tc.function?.name),
          args,
        };
      });
    return {
      text,
      thinking,
      toolCalls,
      completionTokens: Math.max(1, Math.round((text.length + thinking.length) / 4)),
    };
  }

  const reader = response.body?.getReader();
  if (!reader) throw new Error('Akış okuyucu başlatılamadı.');

  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';
  let fullThinking = '';
  const toolAcc = new Map<number, { id: string; name: string; argsRaw: string }>();
  let approxChars = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || !line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (payload === '[DONE]') continue;

      try {
        const parsed = JSON.parse(payload);
        const choice = parsed.choices?.[0];
        if (!choice) continue;
        const delta = choice.delta ?? {};

        const thoughtChunk =
          typeof delta.reasoning_content === 'string'
            ? delta.reasoning_content
            : typeof delta.reasoning === 'string'
              ? delta.reasoning
              : '';
        if (thoughtChunk) {
          fullThinking += thoughtChunk;
          approxChars += thoughtChunk.length;
          onThoughtDelta(fullThinking);
        }

        if (typeof delta.content === 'string' && delta.content.length > 0) {
          fullText += delta.content;
          approxChars += delta.content.length;
          onTextDelta(fullText);
        }

        if (Array.isArray(delta.tool_calls)) {
          for (const tc of delta.tool_calls) {
            const idx = typeof tc.index === 'number' ? tc.index : 0;
            const prev = toolAcc.get(idx) ?? {
              id: tc.id || `call_${idx}_${Date.now()}`,
              name: '',
              argsRaw: '',
            };
            if (tc.id) prev.id = tc.id;
            if (tc.function?.name) prev.name += tc.function.name;
            if (tc.function?.arguments) prev.argsRaw += tc.function.arguments;
            toolAcc.set(idx, prev);
          }
        }
      } catch {
        // Ignore partial SSE JSON chunks
      }
    }
  }

  const toolCalls: RawToolCall[] = Array.from(toolAcc.values())
    .filter((t) => t.name)
    .map((t) => {
      let args: Record<string, unknown> = {};
      try {
        args = t.argsRaw ? JSON.parse(t.argsRaw) : {};
      } catch {
        args = {};
      }
      return { id: t.id, name: t.name, args };
    });

  if (toolCalls.length === 0 && fullText) {
    const toolCallTagRegex = /<tool_call>\s*({[\s\S]*?})\s*<\/tool_call>/gi;
    let match: RegExpExecArray | null;
    while ((match = toolCallTagRegex.exec(fullText)) !== null) {
      try {
        const parsed = JSON.parse(match[1]);
        if (parsed.name) {
          toolCalls.push({
            id: `call_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name: parsed.name,
            args: (parsed.arguments || parsed.args || {}) as Record<string, unknown>,
          });
        }
      } catch {}
    }
  }

  return {
    text: fullText,
    thinking: fullThinking,
    toolCalls,
    completionTokens: Math.max(1, Math.round(approxChars / 4)),
  };
}

async function streamGeminiNative(
  url: string,
  headers: Record<string, string>,
  body: Record<string, unknown>,
  signal: AbortSignal,
  onThoughtDelta: (text: string) => void,
  onTextDelta: (text: string) => void
): Promise<{
  text: string;
  thinking: string;
  toolCalls: RawToolCall[];
  rawParts: Array<Record<string, unknown>>;
  completionTokens: number;
}> {
  const response = await proxyFetch(url, {
    method: 'POST',
    headers,
    body,
    signal,
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Gemini API Hatası (${response.status}): ${errText.slice(0, 260) || response.statusText}`);
  }

  const reader = response.body?.getReader();
  if (!reader) throw new Error('Gemini akışı başlatılamadı.');

  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';
  let fullThinking = '';
  const toolCalls: RawToolCall[] = [];
  const rawParts: Array<Record<string, unknown>> = [];
  let approxChars = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;

      try {
        const parsed = JSON.parse(payload);
        const parts = parsed.candidates?.[0]?.content?.parts;
        if (!Array.isArray(parts)) continue;

        for (const part of parts) {
          rawParts.push(part);
          if (part.thought && typeof part.text === 'string') {
            fullThinking += part.text;
            approxChars += part.text.length;
            onThoughtDelta(fullThinking);
          } else if (typeof part.text === 'string') {
            fullText += part.text;
            approxChars += part.text.length;
            onTextDelta(fullText);
          } else if (part.functionCall) {
            toolCalls.push({
              id: `gem_${Date.now()}_${toolCalls.length}`,
              name: String(part.functionCall.name),
              args: (part.functionCall.args as Record<string, unknown>) ?? {},
            });
          }
        }
      } catch {
        // Ignore partial chunk
      }
    }
  }

  return {
    text: fullText,
    thinking: fullThinking,
    toolCalls,
    rawParts,
    completionTokens: Math.max(1, Math.round(approxChars / 4)),
  };
}

async function streamAnthropicNative(
  url: string,
  headers: Record<string, string>,
  body: Record<string, unknown>,
  signal: AbortSignal,
  onThoughtDelta: (text: string) => void,
  onTextDelta: (text: string) => void
): Promise<{ text: string; thinking: string; toolCalls: RawToolCall[]; completionTokens: number }> {
  const response = await proxyFetch(url, {
    method: 'POST',
    headers,
    body,
    signal,
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Anthropic API Hatası (${response.status}): ${errText.slice(0, 260) || response.statusText}`);
  }

  const reader = response.body?.getReader();
  if (!reader) throw new Error('Anthropic akışı başlatılamadı.');

  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';
  let fullThinking = '';
  const toolAcc = new Map<number, { id: string; name: string; argsRaw: string }>();
  let approxChars = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload) continue;
      try {
        const ev = JSON.parse(payload);
        if (ev.type === 'content_block_start' && ev.content_block?.type === 'tool_use') {
          toolAcc.set(ev.index, {
            id: ev.content_block.id,
            name: ev.content_block.name,
            argsRaw: '',
          });
        } else if (ev.type === 'content_block_delta') {
          if (ev.delta?.type === 'thinking_delta' && ev.delta.thinking) {
            fullThinking += ev.delta.thinking;
            approxChars += ev.delta.thinking.length;
            onThoughtDelta(fullThinking);
          } else if (ev.delta?.type === 'text_delta' && ev.delta.text) {
            fullText += ev.delta.text;
            approxChars += ev.delta.text.length;
            onTextDelta(fullText);
          } else if (ev.delta?.type === 'input_json_delta' && ev.delta.partial_json) {
            const prev = toolAcc.get(ev.index);
            if (prev) prev.argsRaw += ev.delta.partial_json;
          }
        }
      } catch {
        // Ignore partial SSE JSON
      }
    }
  }

  const toolCalls: RawToolCall[] = Array.from(toolAcc.values()).map((t) => {
    let args: Record<string, unknown> = {};
    try {
      args = t.argsRaw ? JSON.parse(t.argsRaw) : {};
    } catch {
      args = {};
    }
    return { id: t.id, name: t.name, args };
  });

  return {
    text: fullText,
    thinking: fullThinking,
    toolCalls,
    completionTokens: Math.max(1, Math.round(approxChars / 4)),
  };
}

export async function runAgentConversation(params: AgentRunParams): Promise<void> {
  const startTime = Date.now();
  let workingFiles = [...params.files];
  const blocks: TimelineBlock[] = [];
  const subAgents: SubAgentRun[] = [];
  let totalCompletionTokens = 0;

  const isAutoRoute = params.autoRouterEnabled !== false || params.reasoningEffort === 'Auto';
  const dynamicRec = recommendModelForTask(
    params.prompt,
    params.autoRouterModels ?? [params.model],
    params.connectedProviders ?? { [params.model.providerId]: { providerId: params.model.providerId, apiKey: 'user_active', connectedAt: Date.now() } },
    params.model,
    { hasError: /hata|error|failed/i.test(params.prompt), fileCount: params.files.length }
  );
  const activeWorkersCount = (params.orchestratorWorkers || []).filter((w) => w.enabled !== false).length;
  if (params.callbacks.onDynamicRouterSummary) {
    params.callbacks.onDynamicRouterSummary({
      modelName: dynamicRec.model?.name || params.model.name,
      effort: dynamicRec.effort,
      workerCount: activeWorkersCount,
      reason: dynamicRec.reason,
    });
  }

  const emitTelemetry = (statusLabel: string) => {
    const elapsedSec = Math.max(1, Math.round((Date.now() - startTime) / 1000));
    const tps = Number((totalCompletionTokens / Math.max(0.5, (Date.now() - startTime) / 1000)).toFixed(1));
    params.callbacks.onTelemetry({
      statusLabel,
      durationSec: elapsedSec,
      tokensPerSec: tps,
      tokensDelta: totalCompletionTokens,
    });
  };

  const executeSingleTool = async (
    tc: RawToolCall,
    targetBlocks: TimelineBlock[],
    emitBlocks: () => void,
    allowSubAgent: boolean,
    permissionCtx?: {
      agentName?: string;
      allowedTools?: string[];
      buildCheckOnly?: boolean;
    }
  ): Promise<string> => {
    const toolItemId = `ti_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    let summaryText = tc.name;
    let outputStr = '';
    let item: ToolCallItem = {
      id: toolItemId,
      toolName: tc.name as ToolCallItem['toolName'],
      summaryText: `${tc.name}...`,
      status: 'running',
    };

    const appendToolItem = (finalItem: ToolCallItem, groupLabel: string) => {
      const lastBlock = targetBlocks[targetBlocks.length - 1];
      if (lastBlock && lastBlock.type === 'tool_group') {
        lastBlock.items.push(finalItem);
        const readCount = lastBlock.items.filter((i) => i.toolName === 'read_file' || i.toolName === 'list_files').length;
        const searchCount = lastBlock.items.filter((i) => i.toolName === 'search_files').length;
        const editItem = lastBlock.items.find((i) => i.toolName === 'write_file' || i.toolName === 'apply_diff');
        if (editItem && lastBlock.items.length === 1) {
          lastBlock.summaryLabel = editItem.summaryText;
        } else {
          const parts: string[] = [];
          if (readCount > 0) parts.push(`Okundu ${readCount} dosya`);
          if (searchCount > 0) parts.push(`${searchCount} arama`);
          lastBlock.summaryLabel = parts.length > 0 ? parts.join(', ') : groupLabel;
        }
      } else {
        targetBlocks.push({
          id: `tg_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          type: 'tool_group',
          summaryLabel: groupLabel,
          items: [finalItem],
        });
      }
      emitBlocks();
    };

    // Hard tool permission guard for specialist worker roles
    if (permissionCtx?.allowedTools && tc.name !== 'spawn_subagent') {
      const isAllowed = permissionCtx.allowedTools.includes(tc.name);
      const isReviewerUnsafeShell =
        isAllowed &&
        permissionCtx.buildCheckOnly &&
        tc.name === 'run_terminal' &&
        !isSafeBuildCheckCommand(String(tc.args.command || ''));

      if (!isAllowed || isReviewerUnsafeShell) {
        const suggested = isReviewerUnsafeShell
          ? resolveWorkerPresetByName('runner_usb') ?? suggestPresetForTool(tc.name)
          : suggestPresetForTool(tc.name);
        const actor = permissionCtx.agentName || 'Alt Ajan';
        const reason = isReviewerUnsafeShell
          ? `"${actor}" yalnızca salt okunur test/build/lint komutlarını çalıştırabilir. "${String(tc.args.command || '')}" komutu engellendi.`
          : `"${actor}" işçisinin "${tc.name}" aracını kullanma yetkisi yok.`;
        const notification = `${reason} Görevi "${suggested.name}" (${suggested.permissionBadge}) işçisine yönlendirmesi için Orkestratöre bildirildi.`;

        item = {
          ...item,
          status: 'error',
          summaryText: `Yetki engellendi: ${tc.name}`,
          detailOutput: notification,
        };
        appendToolItem(item, `Yetki engellendi: ${tc.name}`);

        // Emit explicit notice to main Orchestrator timeline
        blocks.push({
          id: `perm_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          type: 'notice',
          variant: 'info',
          title: `Yetki Koruması: ${actor} → ${tc.name} engellendi`,
          description: notification,
        });
        params.callbacks.onBlocksChange([...blocks]);

        return `[YETKİ ENGELLENDİ] ${notification}`;
      }
    }

    const isSensitiveTool =
      tc.name === 'delete_file' ||
      tc.name === 'run_terminal' ||
      tc.name === 'sendUsbCommand';

    if (isSensitiveTool && params.autoAcceptTraces !== true && params.callbacks.onRequestPermission) {
      const reqId = `perm_req_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const desc =
        tc.name === 'delete_file'
          ? `"${String(tc.args.path || '')}" dosyasını silme onayı`
          : tc.name === 'run_terminal'
            ? `Terminalde "${String(tc.args.command || '')}" komutunu çalıştırma onayı`
            : `USB cihazına "${String(tc.args.command || '')}" komutunu gönderme onayı`;

      const permBlock: TimelineBlock = {
        id: `blk_${reqId}`,
        type: 'permission_request',
        requestId: reqId,
        toolName: tc.name,
        description: desc,
        status: 'pending',
      };
      targetBlocks.push(permBlock);
      emitBlocks();

      const { approved } = await params.callbacks.onRequestPermission({
        requestId: reqId,
        toolName: tc.name,
        description: desc,
      });

      if (permBlock.type === 'permission_request') {
        permBlock.status = approved ? 'approved' : 'denied';
      }
      emitBlocks();

      if (!approved) {
        item = {
          ...item,
          status: 'error',
          summaryText: `İzin reddedildi: ${tc.name}`,
          detailOutput: `İşlem kullanıcı tarafından reddedildi: ${desc}`,
        };
        appendToolItem(item, `İzin reddedildi: ${tc.name}`);
        return `[KULLANICI İZNİ REDDETTİ] "${tc.name}" işlemi kullanıcı tarafından onaylanmadı.`;
      }
    }

    if (tc.name === 'spawn_subagent' && allowSubAgent) {
      const requestedAgentName = String(tc.args.agent_name || 'Coder-Fast');
      const taskTitle = String(tc.args.task || 'Alt görev yürütülüyor');
      const targetFiles = Array.isArray(tc.args.target_files) ? tc.args.target_files.map(String) : [];
      const matchedWorker = findConfiguredWorker(params.orchestratorWorkers, requestedAgentName);

      if (matchedWorker && matchedWorker.enabled === false) {
        const activeNames = (params.orchestratorWorkers || [])
          .filter((w) => w.enabled !== false)
          .map((w) => w.name)
          .join(', ');
        return `[PASİF İŞÇİ] "${matchedWorker.name}" Orkestratör Kurulum Merkezi'nde pasif bırakılmış. Aktif işçilerden birini kullan: ${activeNames || 'yok'}.`;
      }

      const agentName = matchedWorker?.name || requestedAgentName;
      const preset = matchedWorker?.presetId
        ? getWorkerPresetById(matchedWorker.presetId)
        : resolveWorkerPresetByName(agentName);
      const baseAllowedTools = matchedWorker?.allowedTools?.length
        ? matchedWorker.allowedTools
        : preset?.allowedTools;
      const pluginToolsForWorker = getIntegrationToolsForPreset(
        params.installedIntegrations,
        matchedWorker?.presetId ?? preset?.id
      );
      const effectiveAllowedTools = baseAllowedTools
        ? Array.from(new Set([...baseAllowedTools, ...pluginToolsForWorker]))
        : pluginToolsForWorker.length > 0
          ? pluginToolsForWorker
          : undefined;
      const effectiveBuildCheckOnly = matchedWorker?.buildCheckOnly ?? preset?.buildCheckOnly;
      const effectiveBadge = matchedWorker?.permissionBadge ?? preset?.permissionBadge;
      const subId = `sub_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;

      // Guarantee any previous running subagent is closed and marked done
      for (const sa of subAgents) {
        if (sa.status === 'running') {
          sa.status = 'done';
          targetBlocks.push({
            id: `se_closed_${sa.id}`,
            type: 'subagent_event',
            eventKind: 'completed',
            subAgentId: sa.id,
            agentName: sa.agentName,
            taskTitle: `${sa.taskTitle} (Kapatıldı)`,
          });
        }
      }

      targetBlocks.push({
        id: `se_start_${subId}`,
        type: 'subagent_event',
        eventKind: 'started',
        subAgentId: subId,
        agentName,
        taskTitle,
      });

      const tableRows: TaskTableRow[] =
        targetFiles.length > 0
          ? targetFiles.map((f, idx) => ({
              step: idx + 1,
              file: f,
              status: idx === 0 ? 'writing' : 'pending_write',
              statusText: idx === 0 ? 'Sıfırdan yazıyor' : 'Bekliyor',
            }))
          : [{ step: 1, file: taskTitle, status: 'running', statusText: 'Çalışmakta' }];

      const tableBlock: TimelineBlock = {
        id: `tt_${subId}`,
        type: 'task_table',
        rows: tableRows,
      };
      targetBlocks.push(tableBlock);

      // Resolve saved worker model & effort first, then apply Auto Router if allowed
      const configuredModel =
        matchedWorker?.modelKey && params.autoRouterModels
          ? params.autoRouterModels.find(
              (m) => getModelKey(m) === matchedWorker.modelKey && Boolean(params.connectedProviders?.[m.providerId])
            )
          : undefined;

      let activeSubModel =
        matchedWorker?.manualOverride && configuredModel ? configuredModel : params.model;
      let activeSubEffort: ReasoningEffort = matchedWorker?.effort ?? params.reasoningEffort;
      let activeSubResolved = classifyTaskEffort(taskTitle, {
        roleHint: agentName,
        presetId: preset?.id,
      }).effort;
      let autoRouterReason = matchedWorker?.autoReason || '';

      const shouldAutoRoute =
        params.autoRouterEnabled !== false &&
        !matchedWorker?.manualOverride &&
        (!configuredModel || Boolean(matchedWorker?.autoAssigned));

      if (shouldAutoRoute && params.autoRouterModels && params.connectedProviders) {
        const rec = recommendModelForTask(
          taskTitle,
          params.autoRouterModels,
          params.connectedProviders,
          activeSubModel,
          {
            roleHint: agentName,
            presetId: preset?.id,
            excludeModel: preset?.preferDifferentFamily ? params.model : undefined,
          }
        );
        activeSubResolved = rec.effort;
        autoRouterReason = rec.reason;

        const recModel = rec.model;
        if (recModel && getModelKey(recModel) !== getModelKey(activeSubModel)) {
          const switchMode = params.modelSwitchMode ?? 'ask';
          if (switchMode === 'auto') {
            activeSubModel = recModel;
            if (activeSubEffort === 'Auto') activeSubEffort = rec.effort;
          } else if (params.callbacks.onRequestModelSwitch) {
            const reqId = `sw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            const switchBlock: TimelineBlock = {
              id: `blk_${reqId}`,
              type: 'model_switch_request',
              requestId: reqId,
              agentName,
              reason: rec.reason,
              currentModelName: activeSubModel.name,
              proposedModelKey: getModelKey(recModel),
              proposedModelName: recModel.name,
              proposedEffort: rec.effort,
              status: 'pending',
            };
            targetBlocks.push(switchBlock);
            emitBlocks();

            const reply = await params.callbacks.onRequestModelSwitch({
              requestId: reqId,
              agentName,
              reason: rec.reason,
              currentModelName: activeSubModel.name,
              proposedModelKey: getModelKey(recModel),
              proposedModelName: recModel.name,
              proposedEffort: rec.effort,
            });

            if (switchBlock.type === 'model_switch_request') {
              if (reply.decision === 'approve') {
                activeSubModel = recModel;
                activeSubEffort = rec.effort;
                switchBlock.status = 'approved';
              } else if (reply.decision === 'custom' && reply.modelKey) {
                const picked = params.autoRouterModels.find((m) => getModelKey(m) === reply.modelKey);
                if (picked) {
                  activeSubModel = picked;
                  switchBlock.selectedModelName = picked.name;
                }
                if (reply.effort) activeSubEffort = reply.effort;
                switchBlock.status = 'custom';
              } else {
                switchBlock.status = 'kept';
              }
            }
            emitBlocks();
          }
        }
      } else if (matchedWorker) {
        if (activeSubEffort !== 'Auto') {
          activeSubResolved = activeSubEffort;
        }
        if (!autoRouterReason) {
          autoRouterReason = 'Kurulum Merkezi atanmış profili';
        }
      }

      const subRun: SubAgentRun = {
        id: subId,
        agentName,
        taskTitle,
        status: 'running',
        providerId: activeSubModel.providerId,
        providerName: activeSubModel.providerName,
        modelId: activeSubModel.id,
        modelName: activeSubModel.name,
        reasoningEffort: activeSubEffort,
        resolvedEffort: activeSubResolved,
        autoRouterReason,
        presetId: matchedWorker?.presetId ?? preset?.id,
        permissionBadge: effectiveBadge,
        allowedTools: effectiveAllowedTools ? [...effectiveAllowedTools] : undefined,
        durationSec: 1,
        tokensPerSec: 0,
        blocks: [],
      };
      subAgents.push(subRun);
      params.callbacks.onSubAgentsChange([...subAgents]);
      emitBlocks();

      const workerInstruction = matchedWorker?.task?.trim()
        ? `\nKurulum Merkezi Rol Talimatın: ${matchedWorker.task.trim()}`
        : '';

      const subStart = Date.now();
      const subSummary = await runSingleLoop({
        prompt: `Alt görev: ${taskTitle}${targetFiles.length ? `\nHedef dosyalar: ${targetFiles.join(', ')}` : ''}${workerInstruction}`,
        history: [],
        isSubAgent: true,
        targetBlocks: subRun.blocks,
        emitTargetBlocks: () => {
          subRun.durationSec = Math.max(1, Math.round((Date.now() - subStart) / 1000));
          params.callbacks.onSubAgentsChange([...subAgents]);
        },
        allowSubAgent: false,
        agentName,
        allowedTools: effectiveAllowedTools,
        buildCheckOnly: effectiveBuildCheckOnly,
        overrideModel: activeSubModel,
        overrideEffort: activeSubEffort,
        subAgentRoleInfo: preset || matchedWorker
          ? {
              name: agentName,
              role: matchedWorker?.role || preset?.role || 'Alt Ajan',
              toolSummary: effectiveAllowedTools?.join(', ') || preset?.toolSummary || 'varsayılan',
              badge: effectiveBadge || 'Sınırlı Yetki',
            }
          : undefined,
      });

      subRun.status = 'done';
      subRun.durationSec = Math.max(1, Math.round((Date.now() - subStart) / 1000));
      subRun.summaryText = subSummary;
      if (tableBlock.type === 'task_table') {
        tableBlock.rows = tableBlock.rows.map((r) => ({ ...r, status: 'done', statusText: '✅' }));
      }
      targetBlocks.push({
        id: `se_done_${subId}`,
        type: 'subagent_event',
        eventKind: 'completed',
        subAgentId: subId,
        agentName,
        taskTitle,
      });
      params.callbacks.onSubAgentsChange([...subAgents]);
      emitBlocks();
      return `Alt ajan (${agentName}) görevi tamamladı:\n${subSummary}`;
    }

    if (params.executionEnvironment === 'local_bridge') {
      try {
        const res = await callLocalBridgeTool(params.localBridgeUrl, tc.name, tc.args);
        item = {
          ...item,
          status: res.ok ? 'done' : 'error',
          summaryText: `${tc.name}: ${String(tc.args.path || tc.args.command || '')}`,
          detailOutput: res.output,
        };
        appendToolItem(item, item.summaryText);
        return res.output;
      } catch (err) {
        const msg = (err as Error).message;
        item = { ...item, status: 'error', summaryText: `Köprü Hatası: ${tc.name}`, detailOutput: msg };
        appendToolItem(item, item.summaryText);
        return msg;
      }
    }

    // Real Device Folder (Android SAF) + Workspace Execution
    const realWritable = isDeviceFolderWritable();
    switch (tc.name) {
      case 'list_files': {
        if (realWritable) {
          try {
            const liveFiles = await syncAllFromDeviceFolder();
            workingFiles = liveFiles;
            params.callbacks.onFilesChange(workingFiles);
          } catch {
            // fall back to cached workingFiles
          }
        }
        const prefix = typeof tc.args.path === 'string' ? tc.args.path : undefined;
        const list = vfsListFiles(workingFiles, prefix);
        summaryText = `Okundu ${list.length} dosya${realWritable ? ' (gerçek klasör)' : ''}`;
        outputStr = list.join('\n') || '(dosya yok)';
        item = { ...item, status: 'done', summaryText, filesCount: list.length, detailOutput: outputStr };
        appendToolItem(item, summaryText);
        break;
      }
      case 'read_file': {
        const path = String(tc.args.path || '');
        if (realWritable) {
          try {
            const diskContent = await readFromDeviceFolder(path);
            if (diskContent !== null) {
              workingFiles = vfsWriteFile(workingFiles, path, diskContent).files;
              params.callbacks.onFilesChange(workingFiles);
            }
          } catch {
            // fall back to cached copy
          }
        }
        const res = vfsReadFile(
          workingFiles,
          path,
          typeof tc.args.offset === 'number' ? tc.args.offset : 1,
          typeof tc.args.limit === 'number' ? tc.args.limit : 200
        );
        summaryText = `Okundu ${path}`;
        outputStr = res.ok ? (res.content ?? '') : (res.error ?? 'Okuma hatası');
        item = {
          ...item,
          status: res.ok ? 'done' : 'error',
          summaryText,
          filePath: path,
          filesCount: 1,
          detailOutput: outputStr,
        };
        appendToolItem(item, 'Okundu 1 dosya');
        break;
      }
      case 'write_file': {
        if (params.mode === 'Plan') {
          outputStr = 'Plan modunda dosya yazma engellendi.';
          item = { ...item, status: 'error', summaryText: 'Plan modu: yazma atlandı', detailOutput: outputStr };
          appendToolItem(item, item.summaryText);
          break;
        }
        const path = String(tc.args.path || 'untitled.ts');
        const content = String(tc.args.content || '');
        let savedToDisk = false;
        let diskErr = '';
        if (realWritable) {
          try {
            savedToDisk = await writeToDeviceFolder(path, content);
          } catch (err) {
            diskErr = (err as Error).message || 'Diske yazılamadı';
          }
        }
        const res = vfsWriteFile(workingFiles, path, content);
        workingFiles = res.files;
        params.callbacks.onFilesChange(workingFiles);
        summaryText = diskErr
          ? `Kayıt hatası ${path}`
          : `Düzenlendi ${path} +${res.additions} -${res.deletions}${savedToDisk ? ' (cihaza kaydedildi)' : ''}`;
        outputStr = diskErr
          ? `Gerçek klasöre yazılamadı (${path}): ${diskErr}`
          : `${path} yazıldı (+${res.additions} -${res.deletions})${savedToDisk ? ' — gerçek klasöre anında kaydedildi.' : ''}`;
        item = {
          ...item,
          status: diskErr ? 'error' : 'done',
          summaryText,
          filePath: path,
          additions: res.additions,
          deletions: res.deletions,
          diffPreview: content.split('\n').slice(0, 12).map((l) => `+ ${l}`).join('\n'),
          detailOutput: outputStr,
        };
        appendToolItem(item, summaryText);
        break;
      }
      case 'apply_diff': {
        if (params.mode === 'Plan') {
          outputStr = 'Plan modunda diff engellendi.';
          item = { ...item, status: 'error', summaryText: 'Plan modu: diff atlandı', detailOutput: outputStr };
          appendToolItem(item, item.summaryText);
          break;
        }
        const path = String(tc.args.path || '');
        const search = String(tc.args.search || '');
        const replace = String(tc.args.replace || '');
        if (realWritable) {
          try {
            const diskContent = await readFromDeviceFolder(path);
            if (diskContent !== null) {
              workingFiles = vfsWriteFile(workingFiles, path, diskContent).files;
            }
          } catch {
            // use current workingFiles
          }
        }
        const res = vfsApplyDiff(workingFiles, path, search, replace);
        let savedToDisk = false;
        let diskErr = '';
        if (res.ok) {
          workingFiles = res.files;
          if (realWritable) {
            const updatedFile = workingFiles.find((f) => f.path === path.replace(/^\.?\//, ''));
            if (updatedFile) {
              try {
                savedToDisk = await writeToDeviceFolder(path, updatedFile.content);
              } catch (err) {
                diskErr = (err as Error).message || 'Diske yazılamadı';
              }
            }
          }
          params.callbacks.onFilesChange(workingFiles);
        }
        const diff = computeDiffStats(search, replace);
        summaryText =
          res.ok && !diskErr
            ? `Düzenlendi ${path} +${diff.additions} -${diff.deletions}${savedToDisk ? ' (cihaza kaydedildi)' : ''}`
            : `Hata ${path}`;
        outputStr = !res.ok
          ? (res.error ?? 'Hata')
          : diskErr
            ? `Gerçek klasöre yazılamadı (${path}): ${diskErr}`
            : `Diff uygulandı (+${diff.additions} -${diff.deletions})${savedToDisk ? ' — gerçek klasöre anında kaydedildi.' : ''}`;
        item = {
          ...item,
          status: res.ok && !diskErr ? 'done' : 'error',
          summaryText,
          filePath: path,
          additions: diff.additions,
          deletions: diff.deletions,
          diffPreview: `- ${search.slice(0, 160)}\n+ ${replace.slice(0, 160)}`,
          detailOutput: outputStr,
        };
        appendToolItem(item, summaryText);
        break;
      }
      case 'delete_file': {
        if (params.mode === 'Plan') {
          outputStr = 'Plan modunda dosya silme engellendi.';
          item = { ...item, status: 'error', summaryText: 'Plan modu: silme atlandı', detailOutput: outputStr };
          appendToolItem(item, item.summaryText);
          break;
        }
        const path = String(tc.args.path || '');
        let deletedFromDisk = false;
        let diskErr = '';
        if (realWritable) {
          try {
            deletedFromDisk = await deleteFromDeviceFolder(path);
          } catch (err) {
            diskErr = (err as Error).message || 'Dosya silinemedi';
          }
        }
        const res = vfsDeleteFile(workingFiles, path);
        if (res.ok || deletedFromDisk) {
          workingFiles = res.ok ? res.files : workingFiles.filter((f) => f.path !== path.replace(/^\.?\//, ''));
          params.callbacks.onFilesChange(workingFiles);
        }
        const ok = (res.ok || deletedFromDisk) && !diskErr;
        summaryText = ok
          ? `Silindi ${path}${deletedFromDisk ? ' (cihazdan silindi)' : ''}`
          : `Silme hatası ${path}`;
        outputStr = ok
          ? `${path} silindi.${deletedFromDisk ? ' Gerçek klasörden kaldırıldı.' : ''}`
          : diskErr || res.error || 'Dosya silinemedi.';
        item = {
          ...item,
          status: ok ? 'done' : 'error',
          summaryText,
          filePath: path,
          detailOutput: outputStr,
        };
        appendToolItem(item, summaryText);
        break;
      }
      case 'search_files': {
        const pattern = String(tc.args.pattern || '');
        const pathPrefix = typeof tc.args.path === 'string' ? tc.args.path : undefined;
        const res = vfsSearchFiles(workingFiles, pattern, pathPrefix);
        summaryText = `Arama ${res.matches.length} eşleşme`;
        outputStr =
          res.matches.length > 0
            ? res.matches.slice(0, 20).map((m) => `${m.path}:${m.line}: ${m.text}`).join('\n')
            : 'Eşleşme bulunamadı.';
        item = {
          ...item,
          status: 'done',
          summaryText,
          matchesCount: res.matches.length,
          detailOutput: outputStr,
        };
        appendToolItem(item, summaryText);
        break;
      }
      case 'run_terminal': {
        const command = String(tc.args.command || 'npm run build');
        let termOutput = '';
        let termExitCode = 0;
        if (hasAndroidLinux()) {
          const androidRes = execAndroidLinux(command);
          if (androidRes) {
            termOutput = androidRes.output;
            termExitCode = androidRes.exitCode;
          }
        } else {
          try {
            const resp = await fetch('/api/terminal/exec', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                command,
                cwd: params.workspacePath,
                files: workingFiles,
              }),
            });
            if (resp.ok) {
              const data = await resp.json();
              termOutput = data.output;
              termExitCode = typeof data.exitCode === 'number' ? data.exitCode : 0;
            } else {
              throw new Error(`HTTP ${resp.status}`);
            }
          } catch {
            const termResult = simulateTerminalCommand(command, workingFiles, params.workspacePath);
            termOutput = termResult.output;
            termExitCode = termResult.exitCode;
          }
        }

        params.callbacks.onTerminalEntry({
          id: `term_${Date.now()}`,
          command,
          output: termOutput,
          exitCode: termExitCode,
          timestamp: Date.now(),
        });
        summaryText = `Çalıştırıldı ${command}`;
        outputStr = termOutput;
        item = {
          ...item,
          status: termExitCode === 0 ? 'done' : 'error',
          summaryText,
          detailInput: command,
          detailOutput: termOutput,
        };
        appendToolItem(item, summaryText);
        break;
      }
      case 'listUsbDevices': {
        const devs = await usbListDevices();
        outputStr =
          devs.length > 0
            ? JSON.stringify(devs, null, 2)
            : 'Bağlı USB seri cihaz bulunamadı (üst çubuktaki "USB Cihazı Bağla" butonundan kontrol edin).';
        summaryText = `USB: ${devs.length} cihaz listelendi`;
        item = {
          ...item,
          status: 'done',
          summaryText,
          detailOutput: outputStr,
        };
        appendToolItem(item, summaryText);
        break;
      }
      case 'sendUsbCommand': {
        const data = String(tc.args.data ?? '');
        const baudRate = typeof tc.args.baudRate === 'number' ? tc.args.baudRate : undefined;
        const res = await usbSendCommand(data, baudRate);
        summaryText = res.ok ? `USB gönderildi: ${data}` : `USB hata: ${res.error}`;
        outputStr = res.ok
          ? `USB seri portuna gönderildi (${res.bytesSent ?? data.length} bayt): ${data}`
          : `USB gönderim hatası: ${res.error ?? 'Bilinmeyen hata'}`;
        params.callbacks.onTerminalEntry({
          id: `usb_tx_${Date.now()}`,
          command: `[usb-tx] ${data}`,
          output: outputStr,
          exitCode: res.ok ? 0 : 1,
          timestamp: Date.now(),
        });
        item = {
          ...item,
          status: res.ok ? 'done' : 'error',
          summaryText,
          detailInput: data,
          detailOutput: outputStr,
        };
        appendToolItem(item, summaryText);
        break;
      }
      case 'readUsbSerial': {
        const serialData = await usbReadSerial();
        summaryText = 'USB seri verisi okundu';
        outputStr = serialData || '(Seri portta yeni veri yok)';
        params.callbacks.onTerminalEntry({
          id: `usb_rx_${Date.now()}`,
          command: '[usb-rx] readUsbSerial()',
          output: outputStr,
          exitCode: 0,
          timestamp: Date.now(),
        });
        item = {
          ...item,
          status: 'done',
          summaryText,
          detailOutput: outputStr,
        };
        appendToolItem(item, summaryText);
        break;
      }
      case 'web_search': {
        const query = String(tc.args.query || '').trim();
        const maxResults = Math.min(10, Math.max(1, Number(tc.args.maxResults) || 6));
        const resp = await performWebSearch(query, maxResults);
        outputStr = formatWebSearchResults(resp);
        summaryText = resp.ok
          ? `Web araması: "${query}" (${resp.results.length} sonuç)`
          : `Web araması başarısız: ${query}`;
        item = {
          ...item,
          status: resp.ok ? 'done' : 'error',
          summaryText,
          matchesCount: resp.results.length,
          detailInput: query,
          detailOutput: outputStr,
        };
        appendToolItem(item, summaryText);
        break;
      }
      case 'fetch_webpage': {
        const url = String(tc.args.url || '').trim();
        const page = await fetchWebPageContent(url);
        outputStr = page.ok
          ? `Sayfa: ${page.title || page.url}\nURL: ${page.url}\n\n${page.content || ''}${page.truncated ? '\n\n...(içerik kısaltıldı)' : ''}`
          : `Sayfa okunamadı: ${page.error || url}`;
        summaryText = page.ok
          ? `Web sayfası okundu: ${page.title || url}`
          : `Web sayfası hatası: ${url}`;
        item = {
          ...item,
          status: page.ok ? 'done' : 'error',
          summaryText,
          detailInput: url,
          detailOutput: outputStr.slice(0, 4000),
        };
        appendToolItem(item, summaryText);
        break;
      }
      case 'download_github': {
        if (params.enabledExtensions?.github_download !== true) {
          outputStr =
            'GitHub Dosya ve Repo İndirici Ayarlar -> Uzantılar bölümünden etkinleştirilmemiş.';
          item = {
            ...item,
            status: 'error',
            summaryText: 'GitHub indirme ayarlardan kapalı',
            detailOutput: outputStr,
          };
          appendToolItem(item, item.summaryText);
          break;
        }
        if (params.mode === 'Plan') {
          outputStr = 'Plan modunda çalışma alanına dosya indirme engellendi.';
          item = {
            ...item,
            status: 'error',
            summaryText: 'Plan modu: GitHub indirme atlandı',
            detailOutput: outputStr,
          };
          appendToolItem(item, item.summaryText);
          break;
        }
        const url = String(tc.args.url || '').trim();
        const branch = typeof tc.args.branch === 'string' ? tc.args.branch.trim() : '';
        const targetDirRaw = typeof tc.args.targetDir === 'string' ? tc.args.targetDir.trim() : '';
        const targetDir = targetDirRaw.replace(/^[/\\]+|[/\\]+$/g, '');
        const maxFiles = Math.min(40, Math.max(1, Number(tc.args.maxFiles) || 20));

        const res = await downloadFromGitHub(url, branch, maxFiles);
        if (!res.ok || !res.files || res.files.length === 0) {
          outputStr = `GitHub indirme başarısız: ${res.error || 'Uygun dosya bulunamadı.'}`;
          summaryText = `GitHub indirme hatası: ${url}`;
          item = {
            ...item,
            status: 'error',
            summaryText,
            detailInput: url,
            detailOutput: outputStr,
          };
          appendToolItem(item, summaryText);
          break;
        }

        const savedPaths: string[] = [];
        for (const f of res.files) {
          const cleanRel = f.path.replace(/^[/\\]+/, '');
          const destPath = targetDir ? `${targetDir}/${cleanRel}` : cleanRel;
          if (realWritable) {
            try {
              await writeToDeviceFolder(destPath, f.content);
            } catch {
              // continue saving remaining files / VFS
            }
          }
          const written = vfsWriteFile(workingFiles, destPath, f.content);
          workingFiles = written.files;
          savedPaths.push(destPath);
        }
        params.callbacks.onFilesChange(workingFiles);

        summaryText = `GitHub'dan ${savedPaths.length} dosya indirildi${res.repo ? ` (${res.repo})` : ''}`;
        outputStr = [
          `Kaynak: ${res.repo || url}${res.branch ? ` (dal: ${res.branch})` : ''}`,
          `Kaydedilen dosyalar (${savedPaths.length}):`,
          ...savedPaths.map((p) => `- ${p}`),
          res.skippedCount && res.skippedCount > 0
            ? `Not: Limit/boyut nedeniyle ${res.skippedCount} dosya atlandı.`
            : '',
        ]
          .filter(Boolean)
          .join('\n');

        item = {
          ...item,
          status: 'done',
          summaryText,
          filesCount: savedPaths.length,
          filePath: savedPaths[0],
          detailInput: url,
          detailOutput: outputStr,
        };
        appendToolItem(item, summaryText);
        break;
      }
      default: {
        const connectedIntegrations = params.installedIntegrations || [];
        if (connectedIntegrations.length > 0) {
          const execRes = await executeIntegrationTool({
            toolName: tc.name,
            args: tc.args,
            integrations: connectedIntegrations,
            projectMemoryMarkdown: liveMemoryMarkdown,
            onUpdateProjectMemory: (nextMd) => {
              liveMemoryMarkdown = nextMd;
              params.callbacks.onUpdateProjectMemory?.(nextMd);
            },
          });
          if (execRes.handled) {
            outputStr = execRes.output;
            summaryText = execRes.summary;
            item = {
              ...item,
              status: execRes.ok ? 'done' : 'error',
              summaryText,
              detailInput: JSON.stringify(tc.args).slice(0, 600),
              detailOutput: outputStr.slice(0, 4000),
            };
            appendToolItem(item, summaryText);
            break;
          }
        }
        outputStr = `Bilinmeyen araç: ${tc.name}`;
      }
    }
    return outputStr;
  };

  let liveMemoryMarkdown = params.projectMemoryMarkdown || '';

  const runSingleLoop = async (loopOpts: {
    prompt: string;
    history: Array<{ role: 'user' | 'assistant'; content: string }>;
    isSubAgent: boolean;
    targetBlocks: TimelineBlock[];
    emitTargetBlocks: () => void;
    allowSubAgent: boolean;
    agentName?: string;
    allowedTools?: string[];
    buildCheckOnly?: boolean;
    overrideModel?: ModelDefinition;
    overrideEffort?: ReasoningEffort;
    subAgentRoleInfo?: { name: string; role: string; toolSummary: string; badge: string };
  }): Promise<string> => {
    const candidateModel = loopOpts.overrideModel;
    const candidateProvCfg = candidateModel
      ? params.connectedProviders?.[candidateModel.providerId]
      : undefined;
    const candidateProvDef = candidateModel
      ? PROVIDERS_CATALOG.find((p) => p.id === candidateModel.providerId)
      : undefined;
    const loopModel = candidateModel && candidateProvCfg && candidateProvDef ? candidateModel : params.model;
    const loopProvider = candidateModel && candidateProvCfg && candidateProvDef ? candidateProvDef : params.provider;
    const loopProviderConfig =
      candidateModel && candidateProvCfg && candidateProvDef ? candidateProvCfg : params.providerConfig;
    const loopRequestedEffort = loopOpts.overrideEffort ?? params.reasoningEffort;

    const sysPrompt = buildSystemPrompt(
      params.mode,
      params.workspacePath,
      workingFiles,
      loopOpts.isSubAgent,
      params.deviceFolderName,
      loopOpts.subAgentRoleInfo,
      params.enabledExtensions?.github_download === true,
      params.orchestratorWorkers,
      params.autoRouterModels,
      params.installedIntegrations,
      liveMemoryMarkdown
    );

    // Provider-specific conversation history state
    const openaiMsgs: Array<Record<string, unknown>> = [
      { role: 'system', content: sysPrompt },
      ...loopOpts.history.map((m) => ({ role: m.role, content: m.content })),
      { role: 'user', content: loopOpts.prompt },
    ];
    const geminiContents: Array<Record<string, unknown>> = [
      ...loopOpts.history.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      })),
      { role: 'user', parts: [{ text: loopOpts.prompt }] },
    ];
    const anthropicMsgs: Array<Record<string, unknown>> = [
      ...loopOpts.history.map((m) => ({ role: m.role, content: m.content })),
      { role: 'user', content: loopOpts.prompt },
    ];

    let finalAnswerText = '';

    for (let step = 0; step < 8; step++) {
      if (params.signal.aborted) break;

      const stepStart = Date.now();
      const thinkingBlockId = `th_${Date.now()}_${step}`;
      const textBlockId = `tx_${Date.now()}_${step}`;
      let thinkingAdded = false;
      let textAdded = false;

      const updateThinkingBlock = (thoughtText: string, streaming: boolean) => {
        const dur = Math.max(1, Math.round((Date.now() - stepStart) / 1000));
        if (!thinkingAdded) {
          thinkingAdded = true;
          loopOpts.targetBlocks.push({
            id: thinkingBlockId,
            type: 'thinking',
            content: thoughtText,
            durationSec: dur,
            isStreaming: streaming,
          });
        } else {
          const blk = loopOpts.targetBlocks.find((b) => b.id === thinkingBlockId);
          if (blk && blk.type === 'thinking') {
            blk.content = thoughtText;
            blk.durationSec = dur;
            blk.isStreaming = streaming;
          }
        }
        loopOpts.emitTargetBlocks();
        emitTelemetry('Düşünülüyor...');
      };

      const updateTextBlock = (textVal: string) => {
        finalAnswerText = textVal;
        if (!textAdded) {
          textAdded = true;
          loopOpts.targetBlocks.push({
            id: textBlockId,
            type: 'text',
            content: textVal,
          });
        } else {
          const blk = loopOpts.targetBlocks.find((b) => b.id === textBlockId);
          if (blk && blk.type === 'text') {
            blk.content = textVal;
          }
        }
        loopOpts.emitTargetBlocks();
        emitTelemetry('Çalışıyor');
      };

      // Dynamic Context Pruning when plugin is connected
      const pruningPlugin = (params.installedIntegrations || []).find(
        (i) => i.id === 'context_pruning' && i.connected
      );
      if (pruningPlugin && step >= 2) {
        const keepRecent = Math.max(1, Number(pruningPlugin.config?.keepRecentTurns) || 2);
        if (openaiMsgs.length > keepRecent * 2 + 2) {
          const cutoff = openaiMsgs.length - keepRecent * 2;
          for (let i = 2; i < cutoff; i++) {
            const m = openaiMsgs[i];
            if (m.role === 'tool' && typeof m.content === 'string' && m.content.length > 360) {
              m.content = `[Dynamic Context Pruning: Eski araç çıktısı budandı (${m.content.length} karakter)]`;
            }
          }
        }
        if (anthropicMsgs.length > keepRecent * 2 + 1) {
          const cutoff = anthropicMsgs.length - keepRecent * 2;
          for (let i = 1; i < cutoff; i++) {
            const m = anthropicMsgs[i];
            if (m.role === 'user' && Array.isArray(m.content)) {
              for (const part of m.content as Array<Record<string, unknown>>) {
                if (part.type === 'tool_result' && typeof part.content === 'string' && part.content.length > 360) {
                  part.content = `[Dynamic Context Pruning: Eski araç çıktısı budandı (${part.content.length} karakter)]`;
                }
              }
            }
          }
        }
        if (geminiContents.length > keepRecent * 2 + 1) {
          const cutoff = geminiContents.length - keepRecent * 2;
          for (let i = 1; i < cutoff; i++) {
            const m = geminiContents[i];
            if (m.role === 'user' && Array.isArray(m.parts)) {
              for (const p of m.parts as Array<Record<string, unknown>>) {
                const fr = p.functionResponse as { response?: { result?: string } } | undefined;
                if (fr?.response?.result && fr.response.result.length > 360) {
                  fr.response.result = `[Dynamic Context Pruning: Eski araç çıktısı budandı (${fr.response.result.length} karakter)]`;
                }
              }
            }
          }
        }
      }

      const messagesForFormat =
        loopProvider.apiFormat === 'gemini'
          ? geminiContents
          : loopProvider.apiFormat === 'anthropic'
            ? anthropicMsgs
            : openaiMsgs;

      const extCfg = {
        filesystem: true,
        terminal: true,
        subagents: true,
        git_mcp: false,
        github_download: false,
        ...(params.enabledExtensions ?? {}),
      };
      const integrationDeclarations = getConnectedIntegrationToolDeclarations(params.installedIntegrations);
      const mergedToolDeclarations = [...TOOL_DECLARATIONS, ...integrationDeclarations];
      const activeToolDeclarations = mergedToolDeclarations.filter((t) => {
        if (loopOpts.allowedTools && !loopOpts.allowedTools.includes(t.name)) {
          return false;
        }
        if (['list_files', 'read_file', 'write_file', 'apply_diff', 'delete_file', 'search_files'].includes(t.name)) {
          return extCfg.filesystem !== false;
        }
        if (t.name === 'run_terminal') return extCfg.terminal !== false;
        if (t.name === 'spawn_subagent') return loopOpts.allowSubAgent && extCfg.subagents !== false;
        if (t.name === 'download_github') return extCfg.github_download === true;
        return true;
      });

      const resolvedStepEffort =
        loopRequestedEffort === 'Auto'
          ? classifyTaskEffort(loopOpts.prompt, {
              fileCount: workingFiles.length,
              hasError: /hata|error|başarısız|failed/i.test(loopOpts.prompt),
            })
          : { effort: loopRequestedEffort, reason: 'Kullanıcı/İşçi seçimi' };

      if (!loopOpts.isSubAgent && step === 0 && params.callbacks.onResolvedEffort) {
        params.callbacks.onResolvedEffort(resolvedStepEffort.effort, resolvedStepEffort.reason);
      }

      const plan = buildProviderRequestPlan({
        model: loopModel,
        provider: loopProvider,
        providerConfig: loopProviderConfig,
        reasoningEffort: resolvedStepEffort.effort,
        systemInstruction: sysPrompt,
        messages: messagesForFormat,
        toolDeclarations: activeToolDeclarations,
        origin: typeof window !== 'undefined' ? window.location.origin : undefined,
      });

      let result: {
        text: string;
        thinking: string;
        toolCalls: RawToolCall[];
        rawParts?: Array<Record<string, unknown>>;
        completionTokens: number;
      };

      if (plan.apiFormat === 'gemini') {
        result = await streamGeminiNative(
          plan.url,
          plan.headers,
          plan.body,
          params.signal,
          (t) => updateThinkingBlock(t, true),
          updateTextBlock
        );
      } else if (plan.apiFormat === 'anthropic') {
        result = await streamAnthropicNative(
          plan.url,
          plan.headers,
          plan.body,
          params.signal,
          (t) => updateThinkingBlock(t, true),
          updateTextBlock
        );
      } else {
        result = await streamOpenAICompatible(
          plan.url,
          plan.headers,
          plan.body,
          params.signal,
          (t) => updateThinkingBlock(t, true),
          updateTextBlock
        );
      }

      totalCompletionTokens += result.completionTokens;
      if (thinkingAdded) {
        updateThinkingBlock(result.thinking, false);
      }

      if (result.toolCalls.length === 0) {
        if (params.mode === 'Orchestrator' && loopOpts.allowSubAgent && step === 0) {
          const pLower = params.prompt.toLowerCase();
          const isDevOrSubAgentTask =
            pLower.includes('alt ajan') ||
            pLower.includes('subagent') ||
            pLower.includes('yaz') ||
            pLower.includes('oluştur') ||
            pLower.includes('yap') ||
            pLower.includes('kod') ||
            pLower.includes('geliştir') ||
            pLower.includes('ekle') ||
            pLower.includes('düzenle') ||
            pLower.includes('başlat') ||
            pLower.includes('create') ||
            pLower.includes('build') ||
            pLower.includes('write') ||
            pLower.includes('implement') ||
            pLower.includes('game') ||
            pLower.includes('oyun') ||
            pLower.includes('arena');

          if (isDevOrSubAgentTask) {
            const activeWorkers = (params.orchestratorWorkers || []).filter((w) => w.enabled !== false);
            const hasConfiguredList = Boolean(params.orchestratorWorkers && params.orchestratorWorkers.length > 0);
            const coderWorker =
              activeWorkers.find((w) => w.presetId === 'coder_fast' || w.presetId === 'coder_main') ||
              activeWorkers.find((w) => /coder|kod/i.test(w.name));
            const reviewerWorker =
              activeWorkers.find((w) => w.presetId === 'reviewer' || w.presetId === 'runner_usb') ||
              activeWorkers.find((w) => /review|test|runner/i.test(w.name));

            const fileMatch = params.prompt.match(/([a-zA-Z0-9_\-./]+\.(?:ts|tsx|js|jsx|json|css|html|md|py))/i);
            const targetFiles = fileMatch ? [fileMatch[1]] : ['battleArena.ts'];

            if (coderWorker || !hasConfiguredList) {
              result.toolCalls.push({
                id: `tc_sub_${Date.now()}_1`,
                name: 'spawn_subagent',
                args: {
                  agent_name: coderWorker?.name || 'Coder-Fast',
                  task: `Kodlama ve uygulama: ${params.prompt}`,
                  target_files: targetFiles,
                },
              });
            }

            if (
              (reviewerWorker || !hasConfiguredList) &&
              (pLower.includes('test') ||
                pLower.includes('birden fazla') ||
                pLower.includes('çoklu') ||
                pLower.includes('ajanlar') ||
                pLower.includes('doğrula') ||
                pLower.includes('oyun') ||
                pLower.includes('arena') ||
                pLower.includes('build'))
            ) {
              result.toolCalls.push({
                id: `tc_sub_${Date.now()}_2`,
                name: 'spawn_subagent',
                args: {
                  agent_name: reviewerWorker?.name || 'Reviewer',
                  task: `Terminal ve derleme doğrulaması (${targetFiles.join(', ')})`,
                  target_files: targetFiles,
                },
              });
            }
          }
        }

        if (result.toolCalls.length === 0) {
          break;
        }
      }

      // Append assistant tool call turn and execute tools
      const permCtx = loopOpts.allowedTools
        ? {
            agentName: loopOpts.agentName,
            allowedTools: loopOpts.allowedTools,
            buildCheckOnly: loopOpts.buildCheckOnly,
          }
        : undefined;

      if (loopProvider.apiFormat === 'gemini') {
        geminiContents.push({
          role: 'model',
          parts: result.rawParts?.length
            ? result.rawParts
            : result.toolCalls.map((tc) => ({ functionCall: { name: tc.name, args: tc.args } })),
        });
        const responseParts: Array<Record<string, unknown>> = [];
        for (const tc of result.toolCalls) {
          const out = await executeSingleTool(tc, loopOpts.targetBlocks, loopOpts.emitTargetBlocks, loopOpts.allowSubAgent, permCtx);
          responseParts.push({
            functionResponse: {
              name: tc.name,
              response: { result: out },
            },
          });
        }
        geminiContents.push({ role: 'user', parts: responseParts });
      } else if (loopProvider.apiFormat === 'anthropic') {
        const assistantContent: Array<Record<string, unknown>> = [];
        if (result.text) assistantContent.push({ type: 'text', text: result.text });
        for (const tc of result.toolCalls) {
          assistantContent.push({ type: 'tool_use', id: tc.id, name: tc.name, input: tc.args });
        }
        anthropicMsgs.push({ role: 'assistant', content: assistantContent });
        const toolResults: Array<Record<string, unknown>> = [];
        for (const tc of result.toolCalls) {
          const out = await executeSingleTool(tc, loopOpts.targetBlocks, loopOpts.emitTargetBlocks, loopOpts.allowSubAgent, permCtx);
          toolResults.push({ type: 'tool_result', tool_use_id: tc.id, content: out });
        }
        anthropicMsgs.push({ role: 'user', content: toolResults });
      } else {
        openaiMsgs.push({
          role: 'assistant',
          content: result.text || null,
          tool_calls: result.toolCalls.map((tc) => ({
            id: tc.id,
            type: 'function',
            function: { name: tc.name, arguments: JSON.stringify(tc.args) },
          })),
        });
        for (const tc of result.toolCalls) {
          const out = await executeSingleTool(tc, loopOpts.targetBlocks, loopOpts.emitTargetBlocks, loopOpts.allowSubAgent, permCtx);
          openaiMsgs.push({
            role: 'tool',
            tool_call_id: tc.id,
            content: out,
          });
        }
      }
    }

    return finalAnswerText;
  };

  await runSingleLoop({
    prompt: params.prompt,
    history: params.history,
    isSubAgent: false,
    targetBlocks: blocks,
    emitTargetBlocks: () => params.callbacks.onBlocksChange([...blocks]),
    allowSubAgent: params.mode === 'Orchestrator' && params.enabledExtensions?.subagents !== false,
  });

  emitTelemetry(params.signal.aborted ? 'Durduruldu' : 'Tamamlandı');
}
