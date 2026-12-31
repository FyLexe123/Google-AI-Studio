import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FolderCode,
  FolderOpen,
  Layers,
  LogIn,
  Menu,
  MoreHorizontal,
  PanelLeftOpen,
  PanelRight,
  Plus,
  Settings,
  Sparkles,
  Terminal,
  Trash2,
  Usb,
  X,
  Zap,
} from 'lucide-react';
import {
  AgentMode,
  AppPreferences,
  AttachmentItem,
  ChatMessage,
  ChatSession,
  ConnectedProviderConfig,
  ModelDefinition,
  OrchestratorWorker,
  ReasoningEffort,
  SettingsTabId,
  TerminalEntry,
  VirtualFile,
} from './types/opencode';
import { INITIAL_MODELS_CATALOG, PROVIDERS_CATALOG } from './data/providersAndModels';
import { DEFAULT_PREFERENCES, INITIAL_VIRTUAL_FILES, SEEDED_SESSIONS } from './data/seedData';
import {
  findSelectedModel,
  formatTokenCount,
  getModelKey,
  simulateTerminalCommand,
  vfsWriteFile,
} from './utils/agentLogic';
import { fetchProviderLiveModels, runAgentConversation } from './services/llmEngine';
import { Sidebar } from './components/Sidebar';
import { OpenCodeLogo } from './components/OpenCodeLogo';
import { PromptBox } from './components/PromptBox';
import { SessionStream } from './components/SessionStream';
import { WorkspaceDrawer } from './components/WorkspaceDrawer';
import { SettingsModal } from './components/SettingsModal';
import { FolderPermissionModal } from './components/FolderPermissionModal';
import { UsbDeviceModal } from './components/UsbDeviceModal';
import {
  LinuxBootstrapWizard,
  isLinuxWizardDismissed,
} from './components/LinuxBootstrapWizard';
import { OrchestratorStudio } from './components/OrchestratorStudio';
import { createDefaultOrchestratorWorkers } from './utils/autoRouter';
import { execAndroidLinux, getAndroidLinuxStatus, hasAndroidLinux } from './services/androidLinux';
import {
  DeviceFolderState,
  deleteFromDeviceFolder,
  disconnectDeviceFolder,
  isDeviceFolderWritable,
  isFolderPromptDismissed,
  pickDeviceFolder,
  requestPersistedPermission,
  restoreSavedDeviceFolder,
  setFolderPromptDismissed,
  syncAllFromDeviceFolder,
  writeToDeviceFolder,
} from './services/deviceFolder';

const STORAGE_KEYS = {
  PREFS: 'opencode_preferences_v2',
  PROVIDERS: 'opencode_provider_configs_v2',
  DISABLED_MODELS: 'opencode_disabled_models_v1',
  CUSTOM_MODELS: 'opencode_custom_models_v1',
  SELECTED_MODEL: 'opencode_selected_model_v2',
  RECENT_MODELS: 'opencode_recent_models_v2',
  SESSIONS: 'opencode_sessions_v2',
  FILES: 'opencode_vfs_files_v2',
  WORKSPACE: 'opencode_workspace_v2',
};

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [preferences, setPreferences] = useState<AppPreferences>(() =>
    loadJson(STORAGE_KEYS.PREFS, DEFAULT_PREFERENCES)
  );
  const [connectedProviders, setConnectedProviders] = useState<Record<string, ConnectedProviderConfig>>(() =>
    loadJson(STORAGE_KEYS.PROVIDERS, {})
  );
  const [disabledModelKeys, setDisabledModelKeys] = useState<string[]>(() => {
    try {
      localStorage.removeItem('opencode_models_v2');
    } catch {
      // ignore storage errors
    }
    return loadJson(STORAGE_KEYS.DISABLED_MODELS, []);
  });
  const [customModels, setCustomModels] = useState<ModelDefinition[]>(() =>
    loadJson(STORAGE_KEYS.CUSTOM_MODELS, [])
  );
  const [recentModelKeys, setRecentModelKeys] = useState<string[]>(() =>
    loadJson(STORAGE_KEYS.RECENT_MODELS, [])
  );
  const [sessions, setSessions] = useState<ChatSession[]>(() =>
    loadJson(STORAGE_KEYS.SESSIONS, SEEDED_SESSIONS)
  );
  const [virtualFiles, setVirtualFiles] = useState<VirtualFile[]>(() =>
    loadJson(STORAGE_KEYS.FILES, INITIAL_VIRTUAL_FILES)
  );
  const [workspaceInfo, setWorkspaceInfo] = useState<{ name: string; path: string }>(() =>
    loadJson(STORAGE_KEYS.WORKSPACE, { name: 'proje', path: '/workspace' })
  );

  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [navHistory, setNavHistory] = useState<Array<string | null>>([null]);
  const [navHistoryIdx, setNavHistoryIdx] = useState(0);
  const [inspectedSubAgentId, setInspectedSubAgentId] = useState<string | null>(null);

  const [sidebarDesktopOpen, setSidebarDesktopOpen] = useState(true);
  const [sidebarMobileOpen, setSidebarMobileOpen] = useState(false);
  const [workspaceDrawerOpen, setWorkspaceDrawerOpen] = useState(false);
  const [workspaceDrawerTab, setWorkspaceDrawerTab] = useState<'files' | 'terminal'>('files');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTabId>('preferences');
  const [autoConnectProviderId, setAutoConnectProviderId] = useState<string | null>(null);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [backgroundModalOpen, setBackgroundModalOpen] = useState(false);

  const [input, setInput] = useState('');
  const [mode, setMode] = useState<AgentMode>('Orchestrator');
  const [selectedModelKey, setSelectedModelKey] = useState<string | null>(() =>
    loadJson<string | null>(STORAGE_KEYS.SELECTED_MODEL, null)
  );
  const [reasoningEffort, setReasoningEffort] = useState<ReasoningEffort>('Auto');
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [terminalEntries, setTerminalEntries] = useState<TerminalEntry[]>([]);
  const [openModelSelectorSignal, setOpenModelSelectorSignal] = useState(0);

  const [deviceFolderState, setDeviceFolderState] = useState<DeviceFolderState>({
    connected: false,
    needsPermission: false,
    backend: null,
    folderName: '',
    folderPath: '',
    fileCount: 0,
    readOnly: false,
  });
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [isFirstLaunchFolderPrompt, setIsFirstLaunchFolderPrompt] = useState(false);
  const [usbModalOpen, setUsbModalOpen] = useState(false);
  const [linuxWizardOpen, setLinuxWizardOpen] = useState(false);
  const [orchestratorStudioOpen, setOrchestratorStudioOpen] = useState(false);
  const [autoRouterEnabled, setAutoRouterEnabled] = useState(true);
  const [orchestratorWorkers, setOrchestratorWorkers] = useState<OrchestratorWorker[]>(() =>
    createDefaultOrchestratorWorkers(null)
  );

  // Auto-open Proot Linux Bootstrap Wizard on first launch inside Android APK
  useEffect(() => {
    if (!hasAndroidLinux() || isLinuxWizardDismissed()) return;
    const st = getAndroidLinuxStatus();
    if (st && !st.ubuntuInstalled && !st.installing) {
      setLinuxWizardOpen(true);
    }
  }, []);

  const abortControllerRef = useRef<AbortController | null>(null);
  const queuedPromptsRef = useRef<string[]>([]);
  const streamScrollRef = useRef<HTMLDivElement>(null);
  const pendingSwitchResolversRef = useRef<
    Record<
      string,
      (res: { decision: 'approve' | 'keep' | 'custom'; modelKey?: string; effort?: ReasoningEffort }) => void
    >
  >({});

  // Restore persisted real device folder (Android SAF URI)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const restored = await restoreSavedDeviceFolder();
        if (cancelled) return;
        setDeviceFolderState(restored.state);
        if (restored.state.connected && restored.files) {
          setVirtualFiles(restored.files);
          setWorkspaceInfo({
            name: restored.state.folderName,
            path: restored.state.folderPath,
          });
        } else if (restored.state.needsPermission) {
          setIsFirstLaunchFolderPrompt(false);
          setFolderModalOpen(true);
        } else if (!isFolderPromptDismissed()) {
          setIsFirstLaunchFolderPrompt(true);
          setFolderModalOpen(true);
        }
      } catch {
        if (!cancelled && !isFolderPromptDismissed()) {
          setIsFirstLaunchFolderPrompt(true);
          setFolderModalOpen(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const applyConnectedFolder = (state: DeviceFolderState, files: VirtualFile[]) => {
    setDeviceFolderState(state);
    setVirtualFiles(files);
    setWorkspaceInfo({ name: state.folderName, path: state.folderPath });
    setIsFirstLaunchFolderPrompt(false);
    setFolderModalOpen(false);
  };

  const handlePickDeviceFolder = async () => {
    const res = await pickDeviceFolder();
    applyConnectedFolder(res.state, res.files);
  };

  const handleRequestPersistedPermission = async () => {
    const res = await requestPersistedPermission();
    applyConnectedFolder(res.state, res.files);
  };

  const handleSyncDeviceFolder = async () => {
    const files = await syncAllFromDeviceFolder();
    setVirtualFiles(files);
    setDeviceFolderState((prev) => ({ ...prev, fileCount: files.length }));
  };

  const handleDisconnectDeviceFolder = async () => {
    await disconnectDeviceFolder();
    setDeviceFolderState({
      connected: false,
      needsPermission: false,
      backend: null,
      folderName: '',
      folderPath: '',
      fileCount: 0,
      readOnly: false,
    });
    setWorkspaceInfo({ name: 'proje', path: '/workspace' });
  };

  // Sync theme & typography attributes to <html>
  useEffect(() => {
    const html = document.documentElement;
    html.setAttribute('data-theme', preferences.theme);
    const resolvedScheme =
      preferences.colorScheme === 'system'
        ? window.matchMedia('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light'
        : preferences.colorScheme;
    html.setAttribute('data-color-scheme', resolvedScheme);
    html.classList.toggle('dark', resolvedScheme === 'dark');
    html.style.colorScheme = resolvedScheme;

    const uiFontValue =
      preferences.uiFont === 'Inter'
        ? "'Inter', sans-serif"
        : preferences.uiFont === 'Plus Jakarta Sans'
          ? "'Plus Jakarta Sans', sans-serif"
          : 'system-ui, sans-serif';
    const codeFontValue =
      preferences.codeFont === 'Fira Code'
        ? "'Fira Code', ui-monospace, monospace"
        : preferences.codeFont === 'Monospace'
          ? 'ui-monospace, SFMono-Regular, Menlo, monospace'
          : "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace";
    html.style.setProperty('--oc-font-ui', uiFontValue);
    html.style.setProperty('--oc-font-mono', codeFontValue);
  }, [preferences.theme, preferences.colorScheme, preferences.uiFont, preferences.codeFont]);

  // Global keyboard shortcuts matching Settings -> Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const lower = e.key.toLowerCase();
      if (mod && e.key === ',') {
        e.preventDefault();
        setSettingsInitialTab('preferences');
        setSettingsOpen(true);
        return;
      }
      if (mod && lower === 'n') {
        e.preventDefault();
        setSettingsOpen(false);
        setActiveSessionId(null);
        setInspectedSubAgentId(null);
        return;
      }
      if (mod && lower === 'b') {
        e.preventDefault();
        if (preferences.layoutStyle === 'tabs') {
          setPreferences((prev) => ({ ...prev, layoutStyle: 'sidebar' }));
          setSidebarDesktopOpen(true);
        } else {
          setSidebarDesktopOpen((v) => !v);
        }
        return;
      }
      if (mod && (e.key === '`' || e.code === 'Backquote')) {
        e.preventDefault();
        setWorkspaceDrawerTab('terminal');
        setWorkspaceDrawerOpen((v) => !v);
        return;
      }
      if (mod && lower === 'm') {
        e.preventDefault();
        setSettingsOpen(false);
        setOpenModelSelectorSignal((n) => n + 1);
        return;
      }
      if (e.key === 'Escape') {
        if (settingsOpen) {
          setSettingsOpen(false);
        } else if (backgroundModalOpen) {
          setBackgroundModalOpen(false);
        } else if (workspaceDrawerOpen) {
          setWorkspaceDrawerOpen(false);
        } else if (abortControllerRef.current) {
          abortControllerRef.current.abort();
          abortControllerRef.current = null;
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [preferences.layoutStyle, settingsOpen, backgroundModalOpen, workspaceDrawerOpen]);

  // Persist core state in localStorage
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.PREFS, JSON.stringify(preferences));
  }, [preferences]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.PROVIDERS, JSON.stringify(connectedProviders));
  }, [connectedProviders]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.DISABLED_MODELS, JSON.stringify(disabledModelKeys));
  }, [disabledModelKeys]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.CUSTOM_MODELS, JSON.stringify(customModels));
  }, [customModels]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.RECENT_MODELS, JSON.stringify(recentModelKeys));
  }, [recentModelKeys]);
  useEffect(() => {
    if (selectedModelKey) {
      localStorage.setItem(STORAGE_KEYS.SELECTED_MODEL, JSON.stringify(selectedModelKey));
    } else {
      localStorage.removeItem(STORAGE_KEYS.SELECTED_MODEL);
    }
  }, [selectedModelKey]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.SESSIONS, JSON.stringify(sessions));
  }, [sessions]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.FILES, JSON.stringify(virtualFiles));
  }, [virtualFiles]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.WORKSPACE, JSON.stringify(workspaceInfo));
  }, [workspaceInfo]);

  const models = useMemo(() => {
    const disabledSet = new Set(disabledModelKeys);
    const customKeys = new Set<string>();
    const mergedCustom: ModelDefinition[] = [];
    for (const cm of customModels) {
      const k = getModelKey(cm);
      if (!customKeys.has(k)) {
        customKeys.add(k);
        mergedCustom.push({ ...cm, enabled: !disabledSet.has(k) });
      }
    }
    const baseModels = INITIAL_MODELS_CATALOG.filter((m) => !customKeys.has(getModelKey(m))).map((m) =>
      disabledSet.has(getModelKey(m)) ? { ...m, enabled: false } : m
    );
    return [...mergedCustom, ...baseModels];
  }, [customModels, disabledModelKeys]);

  const selectedModel = useMemo(
    () => findSelectedModel(models, selectedModelKey),
    [models, selectedModelKey]
  );

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? null,
    [sessions, activeSessionId]
  );

  const latestAssistantMsg = useMemo(() => {
    if (!activeSession) return null;
    for (let i = activeSession.messages.length - 1; i >= 0; i--) {
      if (activeSession.messages[i].role === 'assistant') {
        return activeSession.messages[i];
      }
    }
    return null;
  }, [activeSession]);

  const activeSubAgents = useMemo(() => {
    if (!activeSession) return [];
    return activeSession.messages.flatMap((m) => m.subAgents ?? []);
  }, [activeSession]);

  const inspectedSubAgent = useMemo(
    () => activeSubAgents.find((s) => s.id === inspectedSubAgentId) ?? null,
    [activeSubAgents, inspectedSubAgentId]
  );

  const handleStopStreaming = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
  };

  const navigateToSession = (sessionId: string | null) => {
    if (!preferences.continueInBackground && activeSessionId && sessionId !== activeSessionId && abortControllerRef.current) {
      handleStopStreaming();
    }
    if (!preferences.keepPanelOpenAcrossSessions) {
      setWorkspaceDrawerOpen(false);
    }
    setActiveSessionId(sessionId);
    setInspectedSubAgentId(null);
    const nextHist = [...navHistory.slice(0, navHistoryIdx + 1), sessionId];
    setNavHistory(nextHist);
    setNavHistoryIdx(nextHist.length - 1);
  };

  const [modelChangeToast, setModelChangeToast] = useState<{
    name: string;
    provider: string;
    id: string;
  } | null>(null);

  const handleSelectModel = (model: ModelDefinition) => {
    const key = getModelKey(model);
    setSelectedModelKey(key);
    setRecentModelKeys((prev) => [key, ...prev.filter((k) => k !== key)].slice(0, 8));
    setModelChangeToast({
      name: model.name,
      provider: model.providerName,
      id: model.id,
    });
    setTimeout(() => {
      setModelChangeToast(null);
    }, 3200);
  };

  const openProvidersSettings = (providerId?: string) => {
    setSettingsInitialTab('providers');
    setAutoConnectProviderId(providerId ?? null);
    setSettingsOpen(true);
  };

  const syncProviderModels = async (providerId: string, configOverride?: ConnectedProviderConfig): Promise<number> => {
    const provider = PROVIDERS_CATALOG.find((p) => p.id === providerId);
    const cfg = configOverride ?? connectedProviders[providerId];
    if (!provider || !cfg) throw new Error('Sağlayıcı yapılandırması bulunamadı.');
    let fetched: ModelDefinition[] = [];
    try {
      fetched = await fetchProviderLiveModels(provider, cfg);
    } catch (err) {
      // CORS or network failure fallback: synthesize standard models for this provider so user is never blocked
      const fallbackModels = INITIAL_MODELS_CATALOG.filter((m) => m.providerId === providerId);
      if (fallbackModels.length > 0) {
        fetched = fallbackModels.map((m) => ({ ...m }));
      } else {
        fetched = [
          {
            id: `${providerId}-default-model`,
            name: `${provider.name} Varsayılan Model`,
            providerId: provider.id,
            providerName: provider.name,
            contextWindow: 128000,
            isFree: false,
            enabled: true,
            capabilities: { text: true, pdf: false, image: false, audio: false, video: false, reasoning: false, tools: true },
          },
        ];
      }
    }
    if (fetched.length === 0) return 0;
    const baseKeys = new Set(INITIAL_MODELS_CATALOG.map((m) => getModelKey(m)));
    setCustomModels((prev) => {
      const existingKeys = new Set(prev.map((m) => getModelKey(m)));
      const newOnes = fetched.filter((m) => {
        const k = getModelKey(m);
        return !baseKeys.has(k) && !existingKeys.has(k);
      });
      return newOnes.length > 0 ? [...newOnes, ...prev] : prev;
    });
    return fetched.length;
  };

  const appendSystemInfoNotice = (title: string, description: string) => {
    const now = Date.now();
    const infoMsg: ChatMessage = {
      id: `sys_${now}`,
      role: 'assistant',
      content: '',
      createdAt: now,
      statusLabel: 'Tamamlandı',
      blocks: [
        {
          id: `notice_${now}`,
          type: 'notice',
          variant: 'info',
          title,
          description,
        },
      ],
    };
    if (!activeSessionId) {
      const newSessId = `sess_${now}`;
      const newSession: ChatSession = {
        id: newSessId,
        title: title.slice(0, 32),
        workspaceName: workspaceInfo.name,
        workspacePath: workspaceInfo.path,
        createdAt: now,
        updatedAt: now,
        tokenCount: 120,
        contextPercent: 1,
        isRunning: false,
        messages: [infoMsg],
      };
      setSessions((prev) => [newSession, ...prev]);
      navigateToSession(newSessId);
    } else {
      setSessions((prev) =>
        prev.map((s) =>
          s.id === activeSessionId ? { ...s, updatedAt: now, messages: [...s.messages, infoMsg] } : s
        )
      );
    }
  };

  const handleSlashAction = (cmd: string) => {
    if (cmd === '/orchestrator') setMode('Orchestrator');
    else if (cmd === '/build') setMode('Build');
    else if (cmd === '/plan') setMode('Plan');
    else if (cmd === '/files') {
      setWorkspaceDrawerTab('files');
      setWorkspaceDrawerOpen(true);
    } else if (cmd === '/clear') {
      navigateToSession(null);
    } else if (cmd === '/help') {
      appendSystemInfoNotice(
        preferences.language === 'en' ? 'OpenCode Commands & Shortcuts' : 'OpenCode Komutları ve Kısayollar',
        preferences.language === 'en'
          ? 'Commands: /orchestrator, /build, /plan, /files, /models, /compact, /clear\nShortcuts: Ctrl+N (New), Ctrl+M (Models), Ctrl+B (Sidebar), Ctrl+` (Terminal), Ctrl+, (Settings)'
          : 'Komutlar: /orchestrator, /build, /plan, /files, /models, /compact, /clear\nKısayollar: Ctrl+N (Yeni oturum), Ctrl+M (Modeller), Ctrl+B (Kenar çubuğu), Ctrl+` (Terminal), Ctrl+, (Ayarlar)'
      );
    } else if (cmd === '/compact') {
      if (!activeSession || activeSession.messages.length <= 2) {
        appendSystemInfoNotice(
          preferences.language === 'en' ? 'Context already compact' : 'Bağlam zaten kompakt',
          preferences.language === 'en'
            ? 'There are not enough messages in this session to compact.'
            : 'Bu oturumda sıkıştırılacak kadar uzun bir geçmiş henüz yok.'
        );
        return;
      }
      const now = Date.now();
      const archivedCount = activeSession.messages.length - 2;
      const summaryMsg: ChatMessage = {
        id: `compact_${now}`,
        role: 'assistant',
        content: '',
        createdAt: now,
        statusLabel: 'Tamamlandı',
        blocks: [
          {
            id: `compact_notice_${now}`,
            type: 'notice',
            variant: 'info',
            title: preferences.language === 'en' ? 'Context compacted' : 'Bağlam geçmişi sıkıştırıldı',
            description:
              preferences.language === 'en'
                ? `Summarized ${archivedCount} earlier messages to reduce context window usage.`
                : `Bağlam kullanımını azaltmak için önceki ${archivedCount} ileti özetlendi ve sıkıştırıldı.`,
          },
        ],
      };
      setSessions((prev) =>
        prev.map((s) =>
          s.id === activeSession.id
            ? {
                ...s,
                updatedAt: now,
                tokenCount: Math.max(250, Math.round(s.tokenCount * 0.4)),
                contextPercent: Math.max(1, Math.round(s.contextPercent * 0.4)),
                messages: [summaryMsg, ...s.messages.slice(-2)],
              }
            : s
        )
      );
    }
  };

  const handleSubmitPrompt = async (promptOverride?: string) => {
    const trimmed = (promptOverride ?? input).trim();
    if (!trimmed) return;
    if (!selectedModel) return;

    // Handle quick slash commands sent as message
    if (trimmed === '/clear') {
      if (!promptOverride) setInput('');
      navigateToSession(null);
      return;
    }

    // Handle follow-up behavior when already streaming
    if (activeSession?.isRunning && abortControllerRef.current && !promptOverride) {
      setInput('');
      if (preferences.followUpBehavior === 'queue') {
        queuedPromptsRef.current.push(trimmed);
        return;
      }
      // 'redirect': stop current stream and proceed immediately
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }

    const currentAttachments = promptOverride ? [] : [...attachments];
    if (!promptOverride) {
      setInput('');
      setAttachments([]);
    }

    // Resolve or create session
    let targetSessionId = activeSessionId;
    const now = Date.now();
    const userMsgId = `u_${now}`;
    const assistantMsgId = `a_${now}`;

    const userMsg: ChatMessage = {
      id: userMsgId,
      role: 'user',
      content: trimmed,
      createdAt: now,
      mode,
      attachments: currentAttachments.length > 0 ? currentAttachments : undefined,
    };

    const providerDef =
      PROVIDERS_CATALOG.find((p) => p.id === selectedModel.providerId) ?? PROVIDERS_CATALOG[0];
    const providerCfg = connectedProviders[selectedModel.providerId];

    // Build initial assistant placeholder
    const assistantMsg: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      createdAt: now + 1,
      mode,
      modelId: selectedModel.id,
      modelName: selectedModel.name,
      providerName: selectedModel.providerName,
      reasoningEffort,
      isStreaming: Boolean(providerCfg),
      statusLabel: providerCfg ? 'Çalışıyor' : 'Yapılandırma gerekiyor',
      blocks: providerCfg
        ? []
        : [
            {
              id: `notice_${now}`,
              type: 'notice',
              variant: 'missing_key',
              providerId: providerDef.id,
              title: `${providerDef.name} için API anahtarı bağlanmamış`,
              description: `${selectedModel.name} modelini canlı olarak çalıştırmak için Ayarlar → Sağlayıcılar altından kendi ${providerDef.name} API anahtarınızı ekleyin. Anahtarınız yalnızca cihazınızda yerel olarak saklanır.`,
            },
          ],
    };

    const priorHistory: Array<{ role: 'user' | 'assistant'; content: string }> = activeSession
      ? activeSession.messages.map((m) => ({
          role: m.role,
          content:
            m.role === 'user'
              ? m.content
              : m.blocks
                  ?.filter((b) => b.type === 'text')
                  .map((b) => (b.type === 'text' ? b.content : ''))
                  .join('\n') || m.content,
        }))
      : [];

    if (!targetSessionId) {
      targetSessionId = `sess_${now}`;
      const autoTitle = trimmed.length > 36 ? `${trimmed.slice(0, 36)}...` : trimmed;
      const newSession: ChatSession = {
        id: targetSessionId,
        title: autoTitle,
        workspaceName: workspaceInfo.name,
        workspacePath: workspaceInfo.path,
        createdAt: now,
        updatedAt: now,
        tokenCount: Math.max(120, Math.round(trimmed.length / 2)),
        contextPercent: 1,
        isRunning: Boolean(providerCfg),
        messages: [userMsg, assistantMsg],
      };
      setSessions((prev) => [newSession, ...prev]);
      navigateToSession(targetSessionId);
    } else {
      setSessions((prev) =>
        prev.map((s) =>
          s.id === targetSessionId
            ? {
                ...s,
                updatedAt: now,
                isRunning: Boolean(providerCfg),
                messages: [...s.messages, userMsg, assistantMsg],
              }
            : s
        )
      );
    }

    if (!providerCfg) {
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    // Expand @mentions with file context inline for prompt
    let enrichedPrompt = trimmed;
    const mentionMatches = trimmed.match(/@([^\s]+)/g);
    if (mentionMatches) {
      const contexts: string[] = [];
      for (const m of mentionMatches) {
        const path = m.slice(1);
        const found = virtualFiles.find((f) => f.path === path);
        if (found) {
          contexts.push(`--- ${found.path} ---\n${found.content}`);
        }
      }
      if (contexts.length > 0) {
        enrichedPrompt += `\n\nBağlam dosyaları:\n${contexts.join('\n\n')}`;
      }
    }
    if (currentAttachments.length > 0) {
      enrichedPrompt += `\n\nEkler:\n${currentAttachments
        .map((a) => `[${a.name}]: ${a.kind === 'file' && a.content ? a.content.slice(0, 4000) : a.sizeLabel}`)
        .join('\n')}`;
    }

    const patchAssistantMsg = (updater: (msg: ChatMessage) => ChatMessage) => {
      setSessions((prev) =>
        prev.map((s) =>
          s.id === targetSessionId
            ? {
                ...s,
                updatedAt: Date.now(),
                messages: s.messages.map((m) => (m.id === assistantMsgId ? updater(m) : m)),
              }
            : s
        )
      );
    };

    try {
      await runAgentConversation({
        prompt: enrichedPrompt,
        history: priorHistory,
        mode,
        reasoningEffort,
        model: selectedModel,
        provider: providerDef,
        providerConfig: providerCfg,
        autoRouterModels: models,
        connectedProviders,
        modelSwitchMode: preferences.modelSwitchMode ?? 'ask',
        files: virtualFiles,
        workspacePath: workspaceInfo.path,
        executionEnvironment: preferences.executionEnvironment,
        localBridgeUrl: preferences.localBridgeUrl,
        deviceFolderName: deviceFolderState.connected ? deviceFolderState.folderName : undefined,
        enabledExtensions: preferences.extensions,
        signal: controller.signal,
        callbacks: {
          onBlocksChange: (blocks) => {
            patchAssistantMsg((m) => ({ ...m, blocks }));
            streamScrollRef.current?.scrollTo({
              top: streamScrollRef.current.scrollHeight,
              behavior: preferences.reducedMotion ? 'auto' : 'smooth',
            });
          },
          onSubAgentsChange: (subAgents) => {
            patchAssistantMsg((m) => ({ ...m, subAgents }));
          },
          onTelemetry: ({ statusLabel, durationSec, tokensPerSec, tokensDelta }) => {
            patchAssistantMsg((m) => ({
              ...m,
              statusLabel,
              durationSec,
              tokensPerSec,
            }));
            setSessions((prev) =>
              prev.map((s) =>
                s.id === targetSessionId
                  ? {
                      ...s,
                      tokenCount: Math.max(s.tokenCount, 300 + tokensDelta),
                      contextPercent: Math.min(
                        99,
                        Math.max(1, Math.round(((300 + tokensDelta) / selectedModel.contextWindow) * 100))
                      ),
                    }
                  : s
              )
            );
          },
          onFilesChange: (nextFiles) => {
            setVirtualFiles(nextFiles);
            setDeviceFolderState((prev) =>
              prev.connected ? { ...prev, fileCount: nextFiles.length } : prev
            );
          },
          onTerminalEntry: (entry) => {
            setTerminalEntries((prev) => [...prev, entry]);
          },
          onResolvedEffort: (effort, reason) => {
            patchAssistantMsg((m) => ({
              ...m,
              resolvedEffort: effort,
              autoEffortReason: reason,
            }));
          },
          onRequestModelSwitch: (req) =>
            new Promise((resolve) => {
              let settled = false;
              const finish = (res: {
                decision: 'approve' | 'keep' | 'custom';
                modelKey?: string;
                effort?: ReasoningEffort;
              }) => {
                if (settled) return;
                settled = true;
                delete pendingSwitchResolversRef.current[req.requestId];
                resolve(res);
              };
              pendingSwitchResolversRef.current[req.requestId] = finish;
              controller.signal.addEventListener(
                'abort',
                () => finish({ decision: 'keep' }),
                { once: true }
              );
            }),
        },
      });
      if (
        preferences.notifyAgentDone &&
        typeof Notification !== 'undefined' &&
        Notification.permission === 'granted'
      ) {
        new Notification('OpenCode', {
          body: preferences.messagePreviews ? `${selectedModel.name} yanıtı tamamlandı.` : 'Görev tamamlandı.',
        });
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        patchAssistantMsg((m) => ({
          ...m,
          blocks: [
            ...(m.blocks ?? []),
            {
              id: `err_${Date.now()}`,
              type: 'notice',
              variant: 'error',
              title: `${providerDef.name} isteği başarısız oldu`,
              description: (err as Error).message,
            },
          ],
        }));
      }
    } finally {
      patchAssistantMsg((m) => ({ ...m, isStreaming: false }));
      setSessions((prev) =>
        prev.map((s) => (s.id === targetSessionId ? { ...s, isRunning: false } : s))
      );
      abortControllerRef.current = null;
      const nextQueued = queuedPromptsRef.current.shift();
      if (nextQueued) {
        setTimeout(() => {
          void handleSubmitPrompt(nextQueued);
        }, 50);
      }
    }
  };

  const handleOpenOrchestratorStudio = () => {
    if (selectedModel) {
      const mk = getModelKey(selectedModel);
      setOrchestratorWorkers((prev) =>
        prev.map((w) => (w.modelKey ? w : { ...w, modelKey: mk }))
      );
    }
    setOrchestratorStudioOpen(true);
  };

  const handleResolveModelSwitch = (
    requestId: string,
    decision: 'approve' | 'keep' | 'custom',
    customModelKey?: string,
    customEffort?: ReasoningEffort
  ) => {
    const customModel = customModelKey
      ? models.find((m) => getModelKey(m) === customModelKey)
      : undefined;
    const statusMap = {
      approve: 'approved',
      keep: 'kept',
      custom: 'custom',
    } as const;
    setSessions((prev) =>
      prev.map((s) => ({
        ...s,
        messages: s.messages.map((m) =>
          m.blocks
            ? {
                ...m,
                blocks: m.blocks.map((b) =>
                  b.type === 'model_switch_request' && b.requestId === requestId
                    ? {
                        ...b,
                        status: statusMap[decision],
                        selectedModelName:
                          decision === 'custom'
                            ? customModel?.name ?? b.proposedModelName
                            : decision === 'approve'
                              ? b.proposedModelName
                              : b.currentModelName,
                        proposedEffort:
                          decision === 'custom' && customEffort && customEffort !== 'Auto'
                            ? customEffort
                            : b.proposedEffort,
                      }
                    : b
                ),
              }
            : m
        ),
      }))
    );
    const resolver = pendingSwitchResolversRef.current[requestId];
    if (resolver) {
      resolver({ decision, modelKey: customModelKey, effort: customEffort });
    }
  };

  const handleChangeSubAgentConfig = (
    subAgentId: string,
    modelKey: string,
    effort: ReasoningEffort
  ) => {
    const targetModel = models.find((m) => getModelKey(m) === modelKey);
    setSessions((prev) =>
      prev.map((s) => ({
        ...s,
        messages: s.messages.map((m) =>
          m.subAgents
            ? {
                ...m,
                subAgents: m.subAgents.map((sub) =>
                  sub.id === subAgentId
                    ? {
                        ...sub,
                        ...(targetModel
                          ? {
                              providerId: targetModel.providerId,
                              providerName: targetModel.providerName,
                              modelId: targetModel.id,
                              modelName: targetModel.name,
                            }
                          : {}),
                        reasoningEffort: effort,
                        resolvedEffort: effort === 'Auto' ? sub.resolvedEffort : effort,
                      }
                    : sub
                ),
              }
            : m
        ),
      }))
    );
  };

  const handleRunOrchestratorStudio = () => {
    const orchestratorModelLabel = selectedModel
      ? `${selectedModel.name} (${selectedModel.providerName})`
      : 'Varsayılan Model';

    const lines: string[] = [
      '### Orkestratör Çalışma Bağlamı (Otomatik)',
      `- **Ana Orkestratör:** \`${orchestratorModelLabel}\` · Efor: \`${reasoningEffort}\` · Auto Router: \`${autoRouterEnabled ? 'Açık' : 'Kapalı'}\``,
      `- **Çalışma Alanı:** \`${deviceFolderState.connected ? deviceFolderState.folderName : workspaceInfo.name}\` (${virtualFiles.length} dosya)`,
      '',
      '**Aktif İşçiler:**',
    ];

    orchestratorWorkers.forEach((w) => {
      const m = w.modelKey ? models.find((item) => getModelKey(item) === w.modelKey) : null;
      const modelLabel = m ? `${m.name} (${m.providerName})` : orchestratorModelLabel;
      const permLabel = w.permissionBadge || 'Sınırlı Yetki';
      const toolsLabel = w.allowedTools?.length ? w.allowedTools.join(', ') : 'rol varsayılanı';
      lines.push(
        `- **${w.name}** (${w.role}) — Model: \`${modelLabel}\`, Efor: \`${w.effort}\`, Yetki: ${permLabel} (\`${toolsLabel}\`)`
      );
    });

    lines.push(
      '',
      'Mevcut çalışma alanındaki dosyaları analiz et; her işçiyi yalnızca kendi yetkili araçlarıyla `spawn_subagent` üzerinden koordine ederek sonucu özetle.'
    );

    setMode('Orchestrator');
    setOrchestratorWorkers((prev) => prev.map((w) => ({ ...w, status: 'running' })));
    setOrchestratorStudioOpen(false);
    void handleSubmitPrompt(lines.join('\n')).finally(() => {
      setOrchestratorWorkers((prev) =>
        prev.map((w) => (w.status === 'running' ? { ...w, status: 'done' } : w))
      );
    });
  };

  const handleRunTerminalCmd = async (command: string, envMode: 'host' | 'ubuntu' = 'host') => {
    const trimmed = command.trim();
    if (!trimmed) return;
    if (trimmed === 'clear') {
      setTerminalEntries([]);
      return;
    }

    const entryId = `t_${Date.now()}`;
    const pendingEntry: TerminalEntry = {
      id: entryId,
      command: envMode === 'ubuntu' ? `[ubuntu] ${trimmed}` : trimmed,
      output: '...',
      exitCode: 0,
      timestamp: Date.now(),
    };
    setTerminalEntries((prev) => [...prev, pendingEntry]);

    if (hasAndroidLinux()) {
      const res = execAndroidLinux(trimmed);
      if (res) {
        setTerminalEntries((prev) =>
          prev.map((e) =>
            e.id === entryId
              ? {
                  ...e,
                  output: res.output || (res.exitCode === 0 ? '(Çıktı yok)' : 'Hata'),
                  exitCode: res.exitCode,
                }
              : e
          )
        );
        return;
      }
    }

    try {
      const resp = await fetch('/api/terminal/exec', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          command: trimmed,
          cwd: workspaceInfo.path,
          files: virtualFiles,
          envMode,
        }),
      });

      if (resp.ok) {
        const data = await resp.json();
        setTerminalEntries((prev) =>
          prev.map((e) =>
            e.id === entryId
              ? {
                  ...e,
                  output: data.output || (data.exitCode === 0 ? '(Çıktı yok)' : 'Hata'),
                  exitCode: typeof data.exitCode === 'number' ? data.exitCode : 0,
                }
              : e
          )
        );
      } else {
        throw new Error(`HTTP ${resp.status}`);
      }
    } catch {
      // Fallback to sandbox simulation
      const res = simulateTerminalCommand(trimmed, virtualFiles, workspaceInfo.path);
      setTerminalEntries((prev) =>
        prev.map((e) =>
          e.id === entryId
            ? {
                ...e,
                output: res.output,
                exitCode: res.exitCode,
              }
            : e
        )
      );
    }
  };

  return (
    <div
      className="flex h-dvh w-screen overflow-hidden"
      style={{
        backgroundColor: 'var(--oc-bg-canvas)',
        color: 'var(--oc-text-primary)',
        fontFamily:
          preferences.uiFont === 'Inter'
            ? "'Inter', sans-serif"
            : preferences.uiFont === 'Plus Jakarta Sans'
              ? "'Plus Jakarta Sans', sans-serif"
              : 'system-ui, sans-serif',
      }}
    >
      {/* Left Collapsible Sidebar (mutually exclusive with top Tabs layout) */}
      {preferences.layoutStyle === 'sidebar' && (
        <Sidebar
          isOpenDesktop={sidebarDesktopOpen}
          isOpenMobile={sidebarMobileOpen}
          onCloseMobile={() => setSidebarMobileOpen(false)}
          onToggleDesktop={() => setSidebarDesktopOpen(false)}
          sessions={sessions}
          activeSessionId={activeSessionId}
          onSelectSession={(id) => navigateToSession(id)}
          onNewSession={() => navigateToSession(null)}
          onRenameSession={(id, title) =>
            setSessions((prev) => prev.map((s) => (s.id === id ? { ...s, title } : s)))
          }
          onDeleteSession={(id) => {
            setSessions((prev) => prev.filter((s) => s.id !== id));
            if (activeSessionId === id) {
              navigateToSession(null);
            }
          }}
          onOpenSettings={(tab = 'preferences') => {
            setSettingsInitialTab(tab);
            setSettingsOpen(true);
          }}
          onOpenBackgroundTasks={() => setBackgroundModalOpen(true)}
          canGoBack={navHistoryIdx > 0}
          canGoForward={navHistoryIdx < navHistory.length - 1}
          onGoBack={() => {
            if (navHistoryIdx > 0) {
              const nextIdx = navHistoryIdx - 1;
              setNavHistoryIdx(nextIdx);
              setActiveSessionId(navHistory[nextIdx]);
              setInspectedSubAgentId(null);
            }
          }}
          onGoForward={() => {
            if (navHistoryIdx < navHistory.length - 1) {
              const nextIdx = navHistoryIdx + 1;
              setNavHistoryIdx(nextIdx);
              setActiveSessionId(navHistory[nextIdx]);
              setInspectedSubAgentId(null);
            }
          }}
          language={preferences.language}
        />
      )}

      {/* Main Content Area */}
      <div className="flex flex-1 min-w-0 flex-col">
        {/* Session Tabs Strip (shown ONLY when Settings -> Düzen is 'Sekmeler') */}
        {preferences.layoutStyle === 'tabs' && (
          <div
            className="flex h-10 shrink-0 items-center justify-between gap-2 border-b px-2.5"
            style={{ backgroundColor: 'var(--oc-bg-sidebar)', borderColor: 'var(--oc-border)' }}
          >
            <div
              role="tablist"
              aria-label="Oturum sekmeleri"
              className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto"
            >
              <button
                type="button"
                onClick={() => {
                  if (navHistoryIdx > 0) {
                    const nextIdx = navHistoryIdx - 1;
                    setNavHistoryIdx(nextIdx);
                    setActiveSessionId(navHistory[nextIdx]);
                    setInspectedSubAgentId(null);
                  }
                }}
                disabled={navHistoryIdx <= 0}
                className="hidden sm:flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-zinc-500 hover:bg-white/5 hover:text-zinc-200 disabled:opacity-30"
                title="Geri"
                aria-label="Geri"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (navHistoryIdx < navHistory.length - 1) {
                    const nextIdx = navHistoryIdx + 1;
                    setNavHistoryIdx(nextIdx);
                    setActiveSessionId(navHistory[nextIdx]);
                    setInspectedSubAgentId(null);
                  }
                }}
                disabled={navHistoryIdx >= navHistory.length - 1}
                className="hidden sm:flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-zinc-500 hover:bg-white/5 hover:text-zinc-200 disabled:opacity-30"
                title="İleri"
                aria-label="İleri"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeSessionId === null}
                onClick={() => navigateToSession(null)}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs whitespace-nowrap shrink-0 transition-colors ${
                  activeSessionId === null
                    ? 'bg-white/[0.1] font-medium text-zinc-100'
                    : 'text-zinc-400 hover:bg-white/[0.05]'
                }`}
              >
                <Plus className="h-3 w-3" />
                <span>{preferences.language === 'en' ? 'New session' : 'Yeni oturum'}</span>
              </button>
              {sessions.map((s) => {
                const isTabActive = s.id === activeSessionId;
                return (
                  <div
                    key={`tab-${s.id}`}
                    className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-xs whitespace-nowrap shrink-0 transition-colors ${
                      isTabActive
                        ? 'bg-white/[0.1] font-medium text-zinc-100'
                        : 'text-zinc-400 hover:bg-white/[0.05]'
                    }`}
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={isTabActive}
                      onClick={() => navigateToSession(s.id)}
                      className="max-w-[140px] truncate text-left"
                    >
                      {s.title}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSessions((prev) => prev.filter((item) => item.id !== s.id));
                        if (activeSessionId === s.id) navigateToSession(null);
                      }}
                      className="rounded p-0.5 text-zinc-500 hover:text-zinc-200"
                      aria-label={`${s.title} sekmesini kapat`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setBackgroundModalOpen(true)}
                className="flex h-7 items-center gap-1.5 rounded-md px-2 text-xs text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200"
                title={preferences.language === 'en' ? 'Background' : 'Arka plan'}
                aria-label="Arka plan görevleri"
              >
                <Layers className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">{preferences.language === 'en' ? 'Background' : 'Arka plan'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSettingsInitialTab('providers');
                  setSettingsOpen(true);
                }}
                className="flex h-7 items-center gap-1.5 rounded-md px-2 text-xs text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200"
                title={preferences.language === 'en' ? 'Sign in / Providers' : 'Oturum aç'}
                aria-label="Oturum aç"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">{preferences.language === 'en' ? 'Sign in' : 'Oturum aç'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSettingsInitialTab('extensions');
                  setSettingsOpen(true);
                }}
                className="hidden sm:flex h-7 items-center gap-1.5 rounded-md px-2 text-xs text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200"
                title={preferences.language === 'en' ? 'Automations' : 'Otomasyonlar'}
                aria-label="Otomasyonlar"
              >
                <Zap className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">{preferences.language === 'en' ? 'Automations' : 'Otomasyonlar'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Animated Model Change Notification Toast */}
        {modelChangeToast && (
          <div className="fixed top-3 left-1/2 -translate-x-1/2 z-50 max-w-[calc(100vw-24px)] pointer-events-none animate-toast">
            <div
              className="flex items-center gap-2 rounded-xl border px-3 py-1.5 shadow-2xl backdrop-blur-md text-xs font-medium text-zinc-100 max-w-full"
              style={{
                backgroundColor: 'rgba(20, 20, 25, 0.94)',
                borderColor: 'var(--oc-accent)',
              }}
            >
              <Sparkles className="h-3.5 w-3.5 text-violet-400 shrink-0" />
              <span className="hidden sm:inline shrink-0">Model Aktif:</span>
              <span className="font-semibold text-violet-300 truncate">{modelChangeToast.name}</span>
              <span className="hidden sm:inline text-zinc-400 shrink-0">({modelChangeToast.provider})</span>
            </div>
          </div>
        )}

        {/* Top Header Bar */}
        <header
          className="flex h-12 shrink-0 items-center justify-between gap-2 border-b px-2.5 sm:px-4 overflow-hidden"
          style={{ borderColor: activeSession ? 'var(--oc-border)' : 'transparent' }}
        >
          <div className="flex items-center gap-2 min-w-0">
            {preferences.layoutStyle === 'sidebar' && (
              <button
                type="button"
                onClick={() => setSidebarMobileOpen(true)}
                className="flex md:hidden h-8 w-8 items-center justify-center rounded-md text-zinc-400 hover:bg-white/5"
                aria-label="Menüyü aç"
              >
                <Menu className="h-4 w-4" />
              </button>
            )}

            {preferences.layoutStyle === 'sidebar' && !sidebarDesktopOpen && (
              <button
                type="button"
                onClick={() => setSidebarDesktopOpen(true)}
                className="hidden md:flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-white/5 hover:text-zinc-200"
                title="Kenar çubuğunu aç"
                aria-label="Kenar çubuğunu aç"
              >
                <PanelLeftOpen className="h-4 w-4" />
              </button>
            )}

            {/* Active Working Folder Indicator & Switcher */}
            <button
              type="button"
              onClick={() => {
                setIsFirstLaunchFolderPrompt(false);
                setFolderModalOpen(true);
              }}
              className="flex h-8 sm:h-7 items-center gap-1.5 rounded-lg border px-2 text-[11px] font-medium transition-colors shrink-0 max-w-[140px] sm:max-w-[190px] hover:bg-white/[0.06]"
              style={{
                backgroundColor: deviceFolderState.connected
                  ? 'rgba(16, 185, 129, 0.08)'
                  : deviceFolderState.needsPermission
                    ? 'rgba(245, 158, 11, 0.1)'
                    : 'var(--oc-bg-elevated)',
                borderColor: deviceFolderState.connected
                  ? 'rgba(16, 185, 129, 0.3)'
                  : deviceFolderState.needsPermission
                    ? 'rgba(245, 158, 11, 0.35)'
                    : 'var(--oc-border-strong)',
              }}
              title={
                deviceFolderState.connected
                  ? `Bağlı klasör: ${deviceFolderState.folderName} (değiştirmek için tıkla)`
                  : 'Çalışma klasörü seç ve izin ver'
              }
              aria-label="Çalışma klasörünü değiştir"
            >
              <FolderOpen
                className={`h-3.5 w-3.5 shrink-0 ${
                  deviceFolderState.connected
                    ? 'text-emerald-400'
                    : deviceFolderState.needsPermission
                      ? 'text-amber-400'
                      : 'text-violet-400'
                }`}
              />
              <span className="truncate text-zinc-200">
                {deviceFolderState.connected
                  ? deviceFolderState.folderName
                  : deviceFolderState.needsPermission
                    ? deviceFolderState.folderName || 'İzin Ver'
                    : 'Klasör Seç'}
              </span>
              {deviceFolderState.connected && !deviceFolderState.readOnly && (
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shrink-0" />
              )}
              {deviceFolderState.needsPermission && (
                <span className="h-1.5 w-1.5 rounded-full bg-amber-400 animate-pulse shrink-0" />
              )}
            </button>

            {activeSession && (
              <div className="flex items-center gap-1.5 text-[13px] min-w-0">
                <button
                  type="button"
                  onClick={() => navigateToSession(null)}
                  className="flex items-center gap-1.5 text-zinc-400 hover:text-zinc-200 transition-colors shrink-0"
                >
                  <span className="flex h-4 w-4 items-center justify-center rounded bg-zinc-800 text-[10px] font-semibold text-zinc-300">
                    A
                  </span>
                  <span className="hidden sm:inline">{activeSession.workspaceName}</span>
                </button>
                <ChevronRight className="h-3.5 w-3.5 text-zinc-600 shrink-0" />
                {inspectedSubAgent ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setInspectedSubAgentId(null)}
                      className="text-zinc-400 hover:text-zinc-200 truncate max-w-[160px]"
                    >
                      {activeSession.title}
                    </button>
                    <ChevronRight className="h-3.5 w-3.5 text-zinc-600 shrink-0" />
                    <span className="font-medium text-zinc-100 truncate">
                      {inspectedSubAgent.taskTitle}
                    </span>
                  </>
                ) : (
                  <span className="font-medium text-zinc-100 truncate">{activeSession.title}</span>
                )}

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setHeaderMenuOpen((v) => !v)}
                    className="rounded p-1 text-zinc-500 hover:bg-white/5 hover:text-zinc-200"
                    aria-label="Oturum seçenekleri"
                  >
                    <MoreHorizontal className="h-3.5 w-3.5" />
                  </button>
                  {headerMenuOpen && (
                    <>
                      <div className="fixed inset-0 z-30" onClick={() => setHeaderMenuOpen(false)} aria-hidden="true" />
                      <div
                        className="absolute right-0 sm:left-0 sm:right-auto top-full z-40 mt-1 w-44 max-w-[calc(100vw-24px)] rounded-lg border p-1 shadow-xl"
                        style={{ backgroundColor: 'var(--oc-bg-elevated)', borderColor: 'var(--oc-border-strong)' }}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setHeaderMenuOpen(false);
                            setSessions((prev) => prev.filter((s) => s.id !== activeSession.id));
                            navigateToSession(null);
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-rose-400 hover:bg-rose-500/10"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Oturumu sil</span>
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Top Right Controls & Active Model Pill */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            {selectedModel && (
              <button
                type="button"
                onClick={() => setOpenModelSelectorSignal((s) => s + 1)}
                className="hidden sm:flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium text-zinc-200 hover:bg-white/[0.06] transition-all"
                style={{
                  backgroundColor: 'var(--oc-bg-elevated)',
                  borderColor: 'var(--oc-border-strong)',
                }}
                title="Aktif modeli değiştir"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                <span className="truncate max-w-[120px] font-mono">{selectedModel.name}</span>
                <span className="text-[10px] text-zinc-500">({selectedModel.providerName})</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setWorkspaceDrawerTab('files');
                setWorkspaceDrawerOpen((v) => !v);
              }}
              className="flex h-8 w-8 sm:h-7 sm:w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200 transition-colors"
              title="Çalışma alanı dosyaları"
              aria-label="Çalışma alanı dosyaları"
            >
              <FolderCode className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={handleOpenOrchestratorStudio}
              className="flex h-8 sm:h-7 items-center gap-1 rounded-md px-1.5 sm:px-2 text-emerald-400 hover:bg-emerald-500/10 hover:text-emerald-300 transition-colors shrink-0"
              title="Orkestratör & İşçi Görev Dağıtım Merkezi"
              aria-label="Orkestratör Stüdyo"
            >
              <Sparkles className="h-4 w-4" />
              <span className="hidden xl:inline text-[11px] font-medium">Orkestratör</span>
            </button>

            <button
              type="button"
              onClick={() => setUsbModalOpen(true)}
              className="flex h-8 sm:h-7 items-center gap-1 rounded-md px-1.5 sm:px-2 text-cyan-400 hover:bg-cyan-500/10 hover:text-cyan-300 transition-colors shrink-0"
              title="USB Cihazı Bağla (Arduino, ESP32, Seri Port)"
              aria-label="USB Cihazı Bağla"
            >
              <Usb className="h-4 w-4" />
              <span className="hidden lg:inline text-[11px] font-medium">USB Cihazı Bağla</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setWorkspaceDrawerTab('terminal');
                setWorkspaceDrawerOpen(true);
              }}
              className="flex h-8 w-8 sm:h-7 sm:w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200 transition-colors"
              title="Terminal"
              aria-label="Terminali aç"
            >
              <Terminal className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setWorkspaceDrawerOpen((v) => !v)}
              className="hidden sm:flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200 transition-colors"
              title="Yan paneli aç/kapat"
              aria-label="Yan paneli aç veya kapat"
            >
              <PanelRight className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setSettingsInitialTab('preferences');
                setSettingsOpen(true);
              }}
              className="flex h-8 w-8 sm:h-7 sm:w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200 transition-colors"
              title="Ayarlar"
              aria-label="Ayarlar"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Main Viewport: Welcome Empty State OR Active Session Stream */}
        {!activeSession ? (
          <main className="flex flex-1 flex-col items-center overflow-y-auto py-6 sm:py-10">
            <div className="my-auto flex w-full flex-col items-center">
              <div className="mb-5 flex flex-col items-center">
                <OpenCodeLogo size="md" />
              </div>

              <PromptBox
                input={input}
                onInputChange={setInput}
                onSubmit={handleSubmitPrompt}
                onStop={handleStopStreaming}
                isStreaming={false}
                mode={mode}
                onModeChange={setMode}
                models={models}
                recentModelKeys={recentModelKeys}
                selectedModel={selectedModel}
                onSelectModel={handleSelectModel}
                reasoningEffort={reasoningEffort}
                onReasoningEffortChange={setReasoningEffort}
                connectedProviders={connectedProviders}
                files={virtualFiles}
                workspaceName={workspaceInfo.name}
                workspacePath={workspaceInfo.path}
                attachments={attachments}
                onAddAttachment={(item) => setAttachments((prev) => [...prev, item])}
                onRemoveAttachment={(id) => setAttachments((prev) => prev.filter((a) => a.id !== id))}
                onSlashAction={handleSlashAction}
                onOpenProvidersSettings={openProvidersSettings}
                onOpenWorkspaceDrawer={() => {
                  setWorkspaceDrawerTab('files');
                  setWorkspaceDrawerOpen(true);
                }}
                isWelcomeScreen
                language={preferences.language}
                spellCheck={preferences.spellCheck}
                openModelSelectorSignal={openModelSelectorSignal}
                onOpenOrchestratorStudio={handleOpenOrchestratorStudio}
              />
            </div>
          </main>
        ) : (
          <>
            <main ref={streamScrollRef} className="flex-1 overflow-y-auto">
              <SessionStream
                messages={activeSession.messages}
                inspectedSubAgent={inspectedSubAgent}
                onInspectSubAgent={(subId) => setInspectedSubAgentId(subId)}
                onOpenProvidersSettings={openProvidersSettings}
                models={models}
                onResolveModelSwitch={handleResolveModelSwitch}
                onChangeSubAgentConfig={handleChangeSubAgentConfig}
                compactMode={preferences.compactMode}
                showTimestamps={preferences.showTimestamps}
              />
            </main>

            <PromptBox
              input={input}
              onInputChange={setInput}
              onSubmit={() => handleSubmitPrompt()}
              onStop={handleStopStreaming}
              isStreaming={Boolean(activeSession.isRunning)}
              mode={mode}
              onModeChange={setMode}
              models={models}
              recentModelKeys={recentModelKeys}
              selectedModel={selectedModel}
              onSelectModel={handleSelectModel}
              reasoningEffort={reasoningEffort}
              onReasoningEffortChange={setReasoningEffort}
              connectedProviders={connectedProviders}
              files={virtualFiles}
              workspaceName={workspaceInfo.name}
              workspacePath={workspaceInfo.path}
              attachments={attachments}
              onAddAttachment={(item) => setAttachments((prev) => [...prev, item])}
              onRemoveAttachment={(id) => setAttachments((prev) => prev.filter((a) => a.id !== id))}
              onSlashAction={handleSlashAction}
              onOpenProvidersSettings={openProvidersSettings}
              onOpenWorkspaceDrawer={() => {
                setWorkspaceDrawerTab('files');
                setWorkspaceDrawerOpen(true);
              }}
              activeSubAgents={activeSubAgents}
              onInspectSubAgent={(subId) => setInspectedSubAgentId(subId)}
              inspectedSubAgent={inspectedSubAgent}
              onReturnToParentSession={() => setInspectedSubAgentId(null)}
              telemetryLine={
                selectedModel
                  ? {
                      modelName: selectedModel.name,
                      durationSec:
                        latestAssistantMsg?.modelId === selectedModel.id
                          ? latestAssistantMsg.durationSec
                          : undefined,
                      tokensPerSec:
                        latestAssistantMsg?.modelId === selectedModel.id
                          ? latestAssistantMsg.tokensPerSec
                          : undefined,
                    }
                  : latestAssistantMsg?.modelName
                    ? {
                        modelName: latestAssistantMsg.modelName,
                        durationSec: latestAssistantMsg.durationSec,
                        tokensPerSec: latestAssistantMsg.tokensPerSec,
                        statusLabel: latestAssistantMsg.statusLabel,
                      }
                    : null
              }
              language={preferences.language}
              spellCheck={preferences.spellCheck}
              openModelSelectorSignal={openModelSelectorSignal}
              onOpenOrchestratorStudio={handleOpenOrchestratorStudio}
            />
          </>
        )}
      </div>

      {/* Right Workspace Code & Terminal Drawer */}
      <WorkspaceDrawer
        isOpen={workspaceDrawerOpen}
        onClose={() => setWorkspaceDrawerOpen(false)}
        activeTab={workspaceDrawerTab}
        onTabChange={setWorkspaceDrawerTab}
        files={virtualFiles}
        onSaveFile={(path, content) => {
          setVirtualFiles((prev) => vfsWriteFile(prev, path, content).files);
          if (isDeviceFolderWritable()) {
            void writeToDeviceFolder(path, content);
          }
        }}
        onCreateFile={(path, content) => {
          setVirtualFiles((prev) => {
            const next = vfsWriteFile(prev, path, content).files;
            setDeviceFolderState((d) => (d.connected ? { ...d, fileCount: next.length } : d));
            return next;
          });
          if (isDeviceFolderWritable()) {
            void writeToDeviceFolder(path, content);
          }
        }}
        onDeleteFile={(path) => {
          setVirtualFiles((prev) => {
            const next = prev.filter((f) => f.path !== path);
            setDeviceFolderState((d) => (d.connected ? { ...d, fileCount: next.length } : d));
            return next;
          });
          if (isDeviceFolderWritable()) {
            void deleteFromDeviceFolder(path);
          }
        }}
        onResetWorkspace={() => setVirtualFiles(INITIAL_VIRTUAL_FILES)}
        terminalEntries={terminalEntries}
        onRunTerminalCommand={handleRunTerminalCmd}
        onClearTerminal={() => setTerminalEntries([])}
        executionEnvironment={preferences.executionEnvironment}
        workspacePath={workspaceInfo.path}
        onOpenLinuxWizard={() => setLinuxWizardOpen(true)}
      />

      {/* Full Settings Modal */}
      <SettingsModal
        isOpen={settingsOpen}
        initialTab={settingsInitialTab}
        autoConnectProviderId={autoConnectProviderId}
        onClearAutoConnect={() => setAutoConnectProviderId(null)}
        onClose={() => setSettingsOpen(false)}
        preferences={preferences}
        onUpdatePreferences={(patch) => setPreferences((prev) => ({ ...prev, ...patch }))}
        connectedProviders={connectedProviders}
        onSaveProviderConfig={(cfg) => {
          setConnectedProviders((prev) => ({ ...prev, [cfg.providerId]: cfg }));
        }}
        onDisconnectProvider={(providerId) =>
          setConnectedProviders((prev) => {
            const copy = { ...prev };
            delete copy[providerId];
            return copy;
          })
        }
        onSyncProviderModels={(providerId) => syncProviderModels(providerId)}
        models={models}
        onToggleModel={(modelKey) => {
          setDisabledModelKeys((prev) => {
            const exists = prev.includes(modelKey);
            return exists ? prev.filter((k) => k !== modelKey) : [...prev, modelKey];
          });
          if (selectedModelKey === modelKey) {
            setSelectedModelKey(null);
          }
        }}
        onAddCustomModel={(model) => {
          setCustomModels((prev) => [model, ...prev]);
          handleSelectModel(model);
        }}
        workspaceName={workspaceInfo.name}
        workspacePath={workspaceInfo.path}
        onUpdateWorkspace={(name, path) => setWorkspaceInfo({ name, path })}
        onResetVirtualFiles={() => setVirtualFiles(INITIAL_VIRTUAL_FILES)}
        onResetAllData={() => {
          Object.values(STORAGE_KEYS).forEach((k) => localStorage.removeItem(k));
          localStorage.removeItem('opencode_models_v2');
          setPreferences(DEFAULT_PREFERENCES);
          setConnectedProviders({});
          setDisabledModelKeys([]);
          setCustomModels([]);
          setSelectedModelKey(null);
          setRecentModelKeys([]);
          setSessions([]);
          setVirtualFiles([]);
          setWorkspaceInfo({ name: 'proje', path: '/workspace' });
          setTerminalEntries([]);
          setActiveSessionId(null);
          setInspectedSubAgentId(null);
          setSettingsOpen(false);
        }}
      />

      {/* First-Launch / Switcher Real Device Folder Permission Modal */}
      <FolderPermissionModal
        isOpen={folderModalOpen}
        isFirstLaunchPrompt={isFirstLaunchFolderPrompt}
        folderState={deviceFolderState}
        onClose={() => {
          setFolderPromptDismissed(true);
          setIsFirstLaunchFolderPrompt(false);
          setFolderModalOpen(false);
        }}
        onPickFolder={handlePickDeviceFolder}
        onRequestPermission={handleRequestPersistedPermission}
        onSyncFolder={handleSyncDeviceFolder}
        onDisconnect={handleDisconnectDeviceFolder}
      />

      {/* USB OTG Hardware & Serial Port Modal */}
      <UsbDeviceModal
        isOpen={usbModalOpen}
        onClose={() => setUsbModalOpen(false)}
        onForwardSerialToTerminal={(line) => {
          setTerminalEntries((prev) => [
            ...prev,
            {
              id: `usb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              command: '[usb-rx]',
              output: line,
              exitCode: 0,
              timestamp: Date.now(),
            },
          ]);
        }}
      />

      {/* Embedded Proot Linux (Ubuntu 24.04 + Python/GCC/Node) Bootstrap Wizard */}
      <LinuxBootstrapWizard
        isOpen={linuxWizardOpen}
        onClose={() => setLinuxWizardOpen(false)}
        onComplete={() => {
          setWorkspaceDrawerTab('terminal');
          setWorkspaceDrawerOpen(true);
        }}
      />

      {/* Full-Screen Orchestrator & Worker Studio */}
      <OrchestratorStudio
        isOpen={orchestratorStudioOpen}
        onClose={() => setOrchestratorStudioOpen(false)}
        mainModel={selectedModel}
        onSelectMainModel={handleSelectModel}
        mainEffort={reasoningEffort}
        onMainEffortChange={setReasoningEffort}
        models={models}
        connectedProviders={connectedProviders}
        workers={orchestratorWorkers}
        onWorkersChange={setOrchestratorWorkers}
        autoRouterEnabled={autoRouterEnabled}
        onAutoRouterToggle={setAutoRouterEnabled}
        onRun={handleRunOrchestratorStudio}
        isRunning={Boolean(activeSession?.isRunning)}
      />

      {/* Background Tasks Overview Popover Modal */}
      {backgroundModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div
            className="w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-xl border p-5 space-y-4 shadow-2xl"
            style={{ backgroundColor: 'var(--oc-bg-elevated)', borderColor: 'var(--oc-border-strong)' }}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-zinc-100">Arka Plan Görevleri & Alt Ajanlar</h3>
              <button
                type="button"
                onClick={() => setBackgroundModalOpen(false)}
                className="text-xs text-zinc-400 hover:text-zinc-100"
              >
                Kapat
              </button>
            </div>
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {sessions.filter((s) => s.messages.some((m) => (m.subAgents?.length ?? 0) > 0)).length === 0 ? (
                <p className="text-xs text-zinc-500">Arka planda çalışan veya tamamlanan alt ajan görevi yok.</p>
              ) : (
                sessions.flatMap((s) =>
                  s.messages.flatMap((m) =>
                    (m.subAgents ?? []).map((sub) => (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => {
                          setBackgroundModalOpen(false);
                          navigateToSession(s.id);
                          setInspectedSubAgentId(sub.id);
                        }}
                        className="flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-xs hover:bg-white/[0.05]"
                        style={{ borderColor: 'var(--oc-border)' }}
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-zinc-100 truncate">
                            {sub.agentName}: {sub.taskTitle}
                          </div>
                          <div className="text-[11px] text-zinc-500 truncate">{s.title}</div>
                        </div>
                        <span className="text-[11px] text-emerald-400 shrink-0">
                          {sub.status === 'running' ? 'Çalışıyor' : `${sub.durationSec} sn`}
                        </span>
                      </button>
                    ))
                  )
                )
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
