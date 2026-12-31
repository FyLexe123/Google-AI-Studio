export type ThemeId = 'amoled' | 'opencode' | 'catppuccin' | 'aura' | 'ayu';
export type ColorScheme = 'dark' | 'light' | 'system';
export type AgentMode = 'Orchestrator' | 'Build' | 'Plan';
export type ReasoningEffort = 'Auto' | 'None' | 'Low' | 'Medium' | 'High' | 'XHigh' | 'Max';
export type ResolvedReasoningEffort = Exclude<ReasoningEffort, 'Auto'>;
export type ModelSwitchMode = 'ask' | 'auto';
export type ExecutionEnvironment = 'sandbox' | 'local_bridge';

export interface ModelCapabilities {
  text: boolean;
  pdf: boolean;
  image: boolean;
  audio: boolean;
  video: boolean;
  reasoning: boolean;
  tools: boolean;
}

export interface ModelDefinition {
  id: string;
  name: string;
  providerId: string;
  providerName: string;
  contextWindow: number;
  isFree?: boolean;
  enabled: boolean;
  isCustom?: boolean;
  badgeText?: string; // e.g. 'Medium', 'Minimal', 'Ücretsiz'
  capabilities: ModelCapabilities;
}

export interface ProviderDefinition {
  id: string;
  name: string;
  description: string;
  apiFormat: 'gemini' | 'openai' | 'anthropic';
  defaultBaseUrl: string;
  popular?: boolean;
  keyPlaceholder?: string;
  docsHint?: string;
}

export interface ConnectedProviderConfig {
  providerId: string;
  apiKey: string;
  baseUrl?: string;
  label?: string;
  connectedAt: number;
}

export interface ToolCallItem {
  id: string;
  toolName: string;
  summaryText: string; // e.g. "Okundu 7 dosya", "Düzenlendi battleArena.ts +1125 -0", "Arama 3 eşleşme"
  status: 'running' | 'done' | 'error';
  filePath?: string;
  additions?: number;
  deletions?: number;
  matchesCount?: number;
  filesCount?: number;
  detailInput?: string;
  detailOutput?: string;
  diffPreview?: string;
}

export interface TaskTableRow {
  step: number;
  file: string;
  status: 'done' | 'writing' | 'pending_write' | 'waiting' | 'running' | 'error';
  statusText: string; // e.g. "✅", "Sıfırdan yazıyor", "Sıfırdan yazılacak", "Bekliyor", "Çalışmakta", "50 hata"
}

export interface SubAgentRun {
  id: string;
  agentName: string; // e.g. "Coder-fast", "Explorer", "Reviewer"
  taskTitle: string; // e.g. "battleArena.ts sıfırdan yaz (basit, derlenebilir)"
  status: 'running' | 'done' | 'error';
  providerId: string;
  providerName: string;
  modelId: string;
  modelName: string;
  durationSec: number;
  tokensPerSec?: number;
  thinkingText?: string;
  thinkingSec?: number;
  reasoningEffort?: ReasoningEffort;
  resolvedEffort?: ResolvedReasoningEffort;
  autoRouterReason?: string;
  presetId?: WorkerPresetId;
  permissionBadge?: string;
  allowedTools?: string[];
  blocks: TimelineBlock[];
  summaryText?: string;
}

export type WorkerPresetId =
  | 'planner'
  | 'explorer'
  | 'coder_main'
  | 'coder_fast'
  | 'reviewer'
  | 'runner_usb';

export interface OrchestratorWorker {
  id: string;
  presetId?: WorkerPresetId;
  enabled?: boolean;
  name: string;
  role: string;
  task: string;
  modelKey: string | null;
  effort: ReasoningEffort;
  status: 'waiting' | 'running' | 'done' | 'error';
  permissionBadge?: string;
  allowedTools?: string[];
  buildCheckOnly?: boolean;
  autoAssigned?: boolean;
  autoReason?: string;
  manualOverride?: boolean;
}

export type TimelineBlock =
  | {
      id: string;
      type: 'thinking';
      content: string;
      durationSec: number;
      isStreaming?: boolean;
    }
  | {
      id: string;
      type: 'text';
      content: string;
    }
  | {
      id: string;
      type: 'tool_group';
      summaryLabel: string; // e.g. "Okundu 7 dosya", "Okundu 1 dosya, 1 arama"
      items: ToolCallItem[];
    }
  | {
      id: string;
      type: 'task_table';
      rows: TaskTableRow[];
    }
  | {
      id: string;
      type: 'subagent_event';
      eventKind: 'started' | 'completed';
      subAgentId: string;
      agentName: string;
      taskTitle: string;
    }
  | {
      id: string;
      type: 'notice';
      variant: 'missing_key' | 'error' | 'info';
      title: string;
      description: string;
      providerId?: string;
    }
  | {
      id: string;
      type: 'model_switch_request';
      requestId: string;
      agentName: string;
      reason: string;
      currentModelName: string;
      proposedModelKey: string;
      proposedModelName: string;
      proposedEffort: ResolvedReasoningEffort;
      status: 'pending' | 'approved' | 'kept' | 'custom';
      selectedModelName?: string;
    }
  | {
      id: string;
      type: 'permission_request';
      requestId: string;
      toolName: string;
      description: string;
      status: 'pending' | 'approved' | 'denied';
    };

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string; // raw text for user message or fallback
  createdAt: number;
  mode?: AgentMode;
  modelId?: string;
  modelName?: string;
  providerName?: string;
  reasoningEffort?: ReasoningEffort;
  resolvedEffort?: ResolvedReasoningEffort;
  autoEffortReason?: string;
  dynamicRouterSummary?: {
    modelName: string;
    effort: string;
    workerCount: number;
    reason: string;
  };
  isStreaming?: boolean;
  statusLabel?: string; // e.g. "Çalışıyor", "Tamamlandı"
  durationSec?: number;
  tokensPerSec?: number;
  blocks?: TimelineBlock[];
  subAgents?: SubAgentRun[];
  attachments?: AttachmentItem[];
}

export interface AttachmentItem {
  id: string;
  name: string;
  kind: 'file' | 'image';
  sizeLabel: string;
  content?: string;
}

export interface ChatSession {
  id: string;
  title: string;
  workspaceName: string;
  workspacePath: string;
  createdAt: number;
  updatedAt: number;
  tokenCount: number;
  contextPercent: number;
  isRunning?: boolean;
  messages: ChatMessage[];
}

export interface VirtualFile {
  path: string;
  language: string;
  content: string;
  updatedAt: number;
}

export interface TerminalEntry {
  id: string;
  command: string;
  output: string;
  exitCode: number;
  timestamp: number;
}

export type SettingsTabId =
  | 'preferences'
  | 'appearance'
  | 'notifications'
  | 'shortcuts'
  | 'providers'
  | 'models'
  | 'extensions'
  | 'projects'
  | 'workspaces'
  | 'server'
  | 'pairing'
  | 'experimental'
  | 'about';

export interface AppPreferences {
  layoutStyle: 'tabs' | 'sidebar';
  language: 'tr' | 'en';
  newSessionStart: 'last_project' | 'empty';
  autoAcceptTraces: boolean;
  followUpBehavior: 'redirect' | 'queue';
  keepPanelOpenAcrossSessions: boolean;
  spellCheck: boolean;
  continueInBackground: boolean;
  showTimestamps: boolean;
  compactMode: boolean;
  colorScheme: ColorScheme;
  theme: ThemeId;
  uiFont: 'Inter' | 'Plus Jakarta Sans' | 'System';
  codeFont: 'JetBrains Mono' | 'Fira Code' | 'Monospace';
  zoomPercent: number;
  reducedMotion: boolean;
  notifyAgentDone: boolean;
  notifyPermissions: boolean;
  notifyQuestions: boolean;
  notifyErrors: boolean;
  messagePreviews: boolean;
  executionEnvironment: ExecutionEnvironment;
  localBridgeUrl: string;
  modelSwitchMode?: ModelSwitchMode;
  titleModelId: string;
  experimentalMcpApps: boolean;
  experimentalCodeModeTimeline: boolean;
  experimentalModelRoles: boolean;
  experimentalSources: boolean;
  experimentalUnifiedSearch: boolean;
  extensions?: {
    filesystem: boolean;
    terminal: boolean;
    subagents: boolean;
    git_mcp: boolean;
    github_download?: boolean;
  };
  pairingRemoteAccess?: boolean;
}

export type PluginCategory =
  | 'all'
  | 'code_git'
  | 'docs_search'
  | 'db_deploy'
  | 'browser_design'
  | 'memory_productivity'
  | 'custom_mcp';

export type CustomIntegrationKind = 'remote_mcp' | 'openapi_json' | 'webhook_rest';

export interface McpToolSchema {
  name: string;
  description: string;
  inputSchema?: Record<string, unknown>;
  endpointPath?: string;
  httpMethod?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
}

export interface PluginConfigField {
  key: string;
  label: string;
  type: 'text' | 'password' | 'url' | 'textarea' | 'select';
  placeholder?: string;
  required?: boolean;
  defaultValue?: string;
  options?: Array<{ value: string; label: string }>;
}

export type OAuthProviderId =
  | 'github'
  | 'supabase'
  | 'vercel'
  | 'linear'
  | 'notion'
  | 'huggingface';

export interface GitHubRepoSummary {
  full_name: string;
  private: boolean;
  default_branch: string;
}

export interface PluginCatalogItem {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  category: Exclude<PluginCategory, 'all' | 'custom_mcp'>;
  badge: string;
  docsHint?: string;
  zeroConfigReady?: boolean;
  oauthProvider?: OAuthProviderId;
  oauthButtonLabel?: string;
  configFields: PluginConfigField[];
  defaultTools: McpToolSchema[];
  targetWorkers: WorkerPresetId[];
}

export interface InstalledIntegration {
  id: string;
  catalogId?: string;
  name: string;
  description: string;
  category: Exclude<PluginCategory, 'all'>;
  kind: 'catalog' | CustomIntegrationKind;
  connected: boolean;
  endpointUrl?: string;
  authToken?: string;
  apiKeyHeader?: string;
  httpMethod?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  config: Record<string, string>;
  tools: McpToolSchema[];
  targetWorkers: WorkerPresetId[];
  connectedAt?: number;
  lastTestedText?: string;
}
