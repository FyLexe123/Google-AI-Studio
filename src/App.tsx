import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  ChevronLeft,
  ChevronRight,
  FileCode2,
  FolderOpen,
  Layers,
  LayoutGrid,
  LogIn,
  Menu,
  Plus,
  Puzzle,
  Settings,
  Sparkles,
  Terminal,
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
  InstalledIntegration,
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
  DEFAULT_PROJECT_MEMORY_MD,
  buildInitialInstalledIntegrations,
} from './data/pluginsCatalog';
import {
  findSelectedModel,
  formatTokenCount,
  getModelKey,
  simulateTerminalCommand,
  vfsWriteFile,
} from './utils/agentLogic';
import {
  clearPersistentPrefs,
  getPersistentItem,
  removePersistentItem,
  setPersistentItem,
} from './utils/nativePrefs';
import { fetchProviderLiveModels, runAgentConversation } from './services/llmEngine';
import { sendIntegrationNotification } from './services/integrationsService';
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
import { OrchestratorProfileConfig, OrchestratorStudio } from './components/OrchestratorStudio';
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
  ORCHESTRATOR_CONFIG: 'opencode_orchestrator_config_v1',
  INTEGRATIONS: 'opencode_plugins_mcp_v1',
  PROJECT_MEMORY: 'opencode_project_memory_v1',
};

function loadJson<T>(key: string, fallback: T, preferNative = false): T {
  try {
    const raw = preferNative ? getPersistentItem(key) : localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [preferences, setPreferences] = useState<AppPreferences>(() =>
    loadJson(STORAGE_KEYS.PREFS, DEFAULT_PREFERENCES, true)
  );
  const [connectedProviders, setConnectedProviders] = useState<Record<string, ConnectedProviderConfig>>(() =>
    loadJson(STORAGE_KEYS.PROVIDERS, {}, true)
  );
  const [disabledModelKeys, setDisabledModelKeys] = useState<string[]>(() => {
    try {
      removePersistentItem('opencode_models_v2');
    } catch {
      // ignore storage errors
    }
    return loadJson(STORAGE_KEYS.DISABLED_MODELS, [], true);
  });
  const [customModels, setCustomModels] = useState<ModelDefinition[]>(() =>
    loadJson(STORAGE_KEYS.CUSTOM_MODELS, [], true)
  );
  const [recentModelKeys, setRecentModelKeys] = useState<string[]>(() =>
    loadJson(STORAGE_KEYS.RECENT_MODELS, [], true)
  );
  const [sessions, setSessions] = useState<ChatSession[]>(() =>
    loadJson(STORAGE_KEYS.SESSIONS, SEEDED_SESSIONS)
  );
  const [virtualFiles, setVirtualFiles] = useState<VirtualFile[]>(() =>
    loadJson(STORAGE_KEYS.FILES, INITIAL_VIRTUAL_FILES)
  );
  const [workspaceInfo, setWorkspaceInfo] = useState<{ name: string; path: string }>(() =>
    loadJson(STORAGE_KEYS.WORKSPACE, { name: 'proje', path: '/workspace' }, true)
  );

  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [navHistory, setNavHistory] = useState<Array<string | null>>([null]);
  const [navHistoryIdx, setNavHistoryIdx] = useState(0);
  const [inspectedSubAgentId, setInspectedSubAgentId] = useState<string | null>(null);

  const [sidebarDesktopOpen, setSidebarDesktopOpen] = useState(true);
  const [sidebarMobileOpen, setSidebarMobileOpen] = useState(false);
  const [workspaceDrawerOpen, setWorkspaceDrawerOpen] = useState(false);
  const [workspaceDrawerTab, setWorkspaceDrawerTab] = useState<'files' | 'diff' | 'terminal'>('files');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTabId>('preferences');
  const [autoConnectProviderId, setAutoConnectProviderId] = useState<string | null>(null);
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const [headerHidden, setHeaderHidden] = useState(false);
  const [backgroundModalOpen, setBackgroundModalOpen] = useState(false);

  const [input, setInput] = useState('');
  const [mode, setMode] = useState<AgentMode>('Orchestrator');
  const [selectedModelKey, setSelectedModelKey] = useState<string | null>(() =>
    loadJson<string | null>(STORAGE_KEYS.SELECTED_MODEL, null, true)
  );
  const [reasoningEffort, setReasoningEffort] = useState<ReasoningEffort>('Auto');
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [terminalEntries, setTerminalEntries] = useState<TerminalEntry[]>([]);
  const [openModelSelectorSignal, setOpenModelSelectorSignal] = useState(0);
  const [openSkillsSheetSignal, setOpenSkillsSheetSignal] = useState(0);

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
  const [autoRouterEnabled, setAutoRouterEnabled] = useState<boolean>(() => {
    const saved = loadJson<{ autoRouterEnabled?: boolean } | null>(STORAGE_KEYS.ORCHESTRATOR_CONFIG, null, true);
    return saved?.autoRouterEnabled !== undefined ? Boolean(saved.autoRouterEnabled) : true;
  });
  const [orchestratorWorkers, setOrchestratorWorkers] = useState<OrchestratorWorker[]>(() => {
    const saved = loadJson<{ workers?: OrchestratorWorker[] } | null>(STORAGE_KEYS.ORCHESTRATOR_CONFIG, null, true);
    if (saved?.workers && Array.isArray(saved.workers) && saved.workers.length > 0) {
      return saved.workers.map((w) => ({ ...w, enabled: w.enabled !== false, status: 'waiting' }));
    }
    return createDefaultOrchestratorWorkers(null);
  });
  const [installedIntegrations, setInstalledIntegrations] = useState<InstalledIntegration[]>(() => {
    const base = buildInitialInstalledIntegrations();
    const saved = loadJson<InstalledIntegration[] | null>(STORAGE_KEYS.INTEGRATIONS, null, true);
    if (!saved || !Array.isArray(saved) || saved.length === 0) return base;
    const savedMap = new Map(saved.map((s) => [s.id, s]));
    const merged = base.map((b) => {
      const match = savedMap.get(b.id);
      return match
        ? {
            ...b,
            connected: Boolean(match.connected),
            config: { ...b.config, ...(match.config || {}) },
            targetWorkers: Array.isArray(match.targetWorkers) ? match.targetWorkers : b.targetWorkers,
            endpointUrl: match.endpointUrl ?? b.endpointUrl,
            authToken: match.authToken ?? b.authToken,
            connectedAt: match.connectedAt,
          }
        : b;
    });
    const customSaved = saved.filter((s) => s.kind !== 'catalog');
    return [...customSaved, ...merged];
  });
  const [projectMemoryMarkdown, setProjectMemoryMarkdown] = useState<string>(() => {
    try {
      const raw = getPersistentItem(STORAGE_KEYS.PROJECT_MEMORY);
      return raw || DEFAULT_PROJECT_MEMORY_MD;
    } catch {
      return DEFAULT_PROJECT_MEMORY_MD;
    }
  });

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
  const lastScrollTopRef = useRef(0);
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

  // Persist core state in localStorage + native SharedPreferences bridge
  useEffect(() => {
    setPersistentItem(STORAGE_KEYS.PREFS, JSON.stringify(preferences));
  }, [preferences]);
  useEffect(() => {
    setPersistentItem(STORAGE_KEYS.PROVIDERS, JSON.stringify(connectedProviders));
  }, [connectedProviders]);
  useEffect(() => {
    setPersistentItem(STORAGE_KEYS.DISABLED_MODELS, JSON.stringify(disabledModelKeys));
  }, [disabledModelKeys]);
  useEffect(() => {
    setPersistentItem(STORAGE_KEYS.CUSTOM_MODELS, JSON.stringify(customModels));
  }, [customModels]);
  useEffect(() => {
    setPersistentItem(STORAGE_KEYS.RECENT_MODELS, JSON.stringify(recentModelKeys));
  }, [recentModelKeys]);
  useEffect(() => {
    if (selectedModelKey) {
      setPersistentItem(STORAGE_KEYS.SELECTED_MODEL, JSON.stringify(selectedModelKey));
    } else {
      removePersistentItem(STORAGE_KEYS.SELECTED_MODEL);
    }
  }, [selectedModelKey]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.SESSIONS, JSON.stringify(sessions));
  }, [sessions]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.FILES, JSON.stringify(virtualFiles));
  }, [virtualFiles]);
  useEffect(() => {
    setPersistentItem(STORAGE_KEYS.WORKSPACE, JSON.stringify(workspaceInfo));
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

  useEffect(() => {
    setPersistentItem(STORAGE_KEYS.INTEGRATIONS, JSON.stringify(installedIntegrations));
  }, [installedIntegrations]);

  useEffect(() => {
    setPersistentItem(STORAGE_KEYS.PROJECT_MEMORY, projectMemoryMarkdown);
  }, [projectMemoryMarkdown]);

  useEffect(() => {
    setPersistentItem(
      STORAGE_KEYS.ORCHESTRATOR_CONFIG,
      JSON.stringify({
        autoRouterEnabled,
        workers: orchestratorWorkers,
      })
    );
  }, [autoRouterEnabled, orchestratorWorkers]);

  const activeOrchestratorWorkerCount = useMemo(
    () => orchestratorWorkers.filter((w) => w.enabled !== false).length,
    [orchestratorWorkers]
  );

  const selectedModel = useMemo(
    () => findSelectedModel(models, selectedModelKey),
    [models, selectedModelKey]
  );

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? null,
    [sessions, activeSessionId]
  );

  const activeSubAgents = useMemo(() => {
    if (!activeSession) return [];
    return activeSession.messages.flatMap((m) => m.subAgents ?? []);
  }, [activeSession]);

  const inspectedSubAgent = useMemo(
    () => activeSubAgents.find((s) => s.id === inspectedSubAgentId) ?? null,
    [activeSubAgents, inspectedSubAgentId]
  );

  const sessionDiffItems = useMemo(() => {
    if (!activeSession) return [];
    return activeSession.messages
      .flatMap((m) => m.blocks ?? [])
      .flatMap((b) => (b.type === 'tool_group' ? b.items : []))
      .filter((it) => it.toolName === 'write_file' || it.toolName === 'apply_diff');
  }, [activeSession]);

  useEffect(() => {
    setHeaderHidden(false);
    lastScrollTopRef.current = 0;
  }, [activeSessionId]);

  const handleStreamScroll = (e: React.UIEvent<HTMLElement>) => {
    if (toolsMenuOpen) {
      if (headerHidden) setHeaderHidden(false);
      return;
    }
    const st = e.currentTarget.scrollTop;
    const prev = lastScrollTopRef.current;
    if (st <= 16) {
      if (headerHidden) setHeaderHidden(false);
    } else if (st > prev + 8 && st > 40) {
      if (!headerHidden) setHeaderHidden(true);
    } else if (st < prev - 6) {
      if (headerHidden) setHeaderHidden(false);
    }
    lastScrollTopRef.current = st;
  };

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
    const rawTrimmed = (promptOverride ?? input).trim();
    const hasPendingAttachments = !promptOverride && attachments.length > 0;
    const trimmed = rawTrimmed || (hasPendingAttachments ? 'Eklenen bağlam ve dosyaları incele.' : '');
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
      content: rawTrimmed || (currentAttachments.map((a) => `@${a.name}`).join(' ')),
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
        orchestratorWorkers,
        autoRouterEnabled,
        installedIntegrations,
        projectMemoryMarkdown,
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
          onDynamicRouterSummary: (summary) => {
            patchAssistantMsg((m) => ({ ...m, dynamicRouterSummary: summary }));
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
          onUpdateProjectMemory: (nextMd) => {
            setProjectMemoryMarkdown(nextMd);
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
      void sendIntegrationNotification(
        installedIntegrations,
        `OpenCode görev tamamlandı (${mode} · ${selectedModel.name}): ${trimmed.slice(0, 140)}`
      );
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

  const handleSaveOrchestratorConfig = (config: OrchestratorProfileConfig) => {
    if (config.mainModel) {
      handleSelectModel(config.mainModel);
    }
    setReasoningEffort(config.mainEffort);
    setAutoRouterEnabled(config.autoRouterEnabled);
    setOrchestratorWorkers(
      config.workers.map((w) => ({
        ...w,
        enabled: w.enabled !== false,
        status: 'waiting',
      }))
    );
    setOrchestratorStudioOpen(false);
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

        {/* Main Viewport with Auto-Hide Minimalist Header */}
        <div className="relative flex flex-1 min-h-0 flex-col">
          {/* Auto-Hide Header Bar: Strictly 3 clean elements (☰ + Active Name | ⊞ Araçlar) */}
          <header
            className="absolute top-0 left-0 right-0 z-30 flex h-12 items-center justify-between gap-3 px-3 sm:px-4 backdrop-blur-md"
            style={{
              backgroundColor: activeSession ? 'rgba(9, 9, 11, 0.84)' : 'transparent',
              borderBottom: activeSession ? '1px solid var(--oc-border)' : '1px solid transparent',
              transform: headerHidden && activeSession ? 'translateY(-100%)' : 'translateY(0)',
              transition: 'transform 200ms ease',
            }}
          >
            {/* Left: ☰ + Active Folder/Session Name */}
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => {
                  if (window.innerWidth < 768) {
                    setSidebarMobileOpen(true);
                  } else if (preferences.layoutStyle === 'tabs') {
                    setPreferences((prev) => ({ ...prev, layoutStyle: 'sidebar' }));
                    setSidebarDesktopOpen(true);
                  } else {
                    setSidebarDesktopOpen((v) => !v);
                  }
                }}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-zinc-300 hover:bg-white/[0.07] transition-colors"
                aria-label="Sol menüyü aç"
              >
                <Menu className="h-[18px] w-[18px]" />
              </button>

              <button
                type="button"
                onClick={() => {
                  if (inspectedSubAgent) {
                    setInspectedSubAgentId(null);
                  } else {
                    setIsFirstLaunchFolderPrompt(false);
                    setFolderModalOpen(true);
                  }
                }}
                className="truncate text-left text-[14px] font-medium text-zinc-100 hover:text-white transition-colors whitespace-nowrap min-w-0"
                title={
                  activeSession
                    ? activeSession.title
                    : deviceFolderState.connected
                      ? deviceFolderState.folderName
                      : 'Çalışma klasörü seç'
                }
              >
                {inspectedSubAgent
                  ? inspectedSubAgent.agentName
                  : activeSession
                    ? activeSession.title
                    : deviceFolderState.connected
                      ? deviceFolderState.folderName
                      : workspaceInfo.name}
              </button>
            </div>

            {/* Right: Single Unified ⊞ Araçlar Button & 2-Column Grid Popover */}
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => setToolsMenuOpen((v) => !v)}
                aria-expanded={toolsMenuOpen}
                aria-label="Araçlar menüsü"
                className="flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-[12.5px] font-medium text-zinc-200 hover:bg-white/[0.08] transition-colors whitespace-nowrap"
                style={{
                  backgroundColor: toolsMenuOpen ? 'rgba(255,255,255,0.1)' : '#141417',
                  borderColor: '#26262A',
                }}
              >
                <LayoutGrid className="h-4 w-4 text-zinc-300 shrink-0" />
                <span>Araçlar</span>
              </button>

              {toolsMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setToolsMenuOpen(false)}
                    aria-hidden="true"
                  />
                  <div
                    role="menu"
                    aria-label="Araçlar"
                    className="absolute right-0 top-full z-40 mt-2 w-[308px] max-w-[calc(100vw-24px)] rounded-[16px] border p-2.5 shadow-2xl animate-fadeIn"
                    style={{ backgroundColor: '#111113', borderColor: '#27272A' }}
                  >
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setToolsMenuOpen(false);
                          handleOpenOrchestratorStudio();
                        }}
                        className="flex flex-col items-start gap-1.5 rounded-xl border border-white/[0.06] bg-white/[0.03] p-3 text-left hover:bg-white/[0.08] transition-colors"
                      >
                        <Bot className="h-4 w-4 text-violet-400" />
                        <span className="text-[12px] font-medium text-zinc-100 leading-tight">
                          Orkestratör Studio
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setToolsMenuOpen(false);
                          setWorkspaceDrawerTab('terminal');
                          setWorkspaceDrawerOpen(true);
                        }}
                        className="flex flex-col items-start gap-1.5 rounded-xl border border-white/[0.06] bg-white/[0.03] p-3 text-left hover:bg-white/[0.08] transition-colors"
                      >
                        <Terminal className="h-4 w-4 text-emerald-400" />
                        <span className="text-[12px] font-medium text-zinc-100 leading-tight">
                          Terminal & Ubuntu
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setToolsMenuOpen(false);
                          setWorkspaceDrawerTab('diff');
                          setWorkspaceDrawerOpen(true);
                        }}
                        className="flex flex-col items-start gap-1.5 rounded-xl border border-white/[0.06] bg-white/[0.03] p-3 text-left hover:bg-white/[0.08] transition-colors"
                      >
                        <FileCode2 className="h-4 w-4 text-sky-400" />
                        <span className="text-[12px] font-medium text-zinc-100 leading-tight">
                          Kod Farkları (Diff)
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setToolsMenuOpen(false);
                          setUsbModalOpen(true);
                        }}
                        className="flex flex-col items-start gap-1.5 rounded-xl border border-white/[0.06] bg-white/[0.03] p-3 text-left hover:bg-white/[0.08] transition-colors"
                      >
                        <Usb className="h-4 w-4 text-cyan-400" />
                        <span className="text-[12px] font-medium text-zinc-100 leading-tight">
                          USB Cihazları
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setToolsMenuOpen(false);
                          setSettingsInitialTab('extensions');
                          setSettingsOpen(true);
                        }}
                        className="flex flex-col items-start gap-1.5 rounded-xl border border-white/[0.06] bg-white/[0.03] p-3 text-left hover:bg-white/[0.08] transition-colors"
                      >
                        <Puzzle className="h-4 w-4 text-amber-400" />
                        <span className="text-[12px] font-medium text-zinc-100 leading-tight">
                          GitHub & Eklentiler
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setToolsMenuOpen(false);
                          setOpenSkillsSheetSignal((n) => n + 1);
                        }}
                        className="flex flex-col items-start gap-1.5 rounded-xl border border-white/[0.06] bg-white/[0.03] p-3 text-left hover:bg-white/[0.08] transition-colors"
                      >
                        <Sparkles className="h-4 w-4 text-pink-400" />
                        <span className="text-[12px] font-medium text-zinc-100 leading-tight">
                          Yetenekler (Skills)
                        </span>
                      </button>
                    </div>

                    <div
                      className="mt-2 flex items-center justify-between gap-2 border-t pt-2 px-1"
                      style={{ borderColor: '#27272A' }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setToolsMenuOpen(false);
                          setIsFirstLaunchFolderPrompt(false);
                          setFolderModalOpen(true);
                        }}
                        className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[11.5px] text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                        <span>Klasör Seç</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setToolsMenuOpen(false);
                          setSettingsInitialTab('preferences');
                          setSettingsOpen(true);
                        }}
                        className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[11.5px] text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
                      >
                        <Settings className="h-3.5 w-3.5" />
                        <span>Ayarlar</span>
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </header>

          {/* Main Viewport: Welcome Empty State OR Active Session Stream */}
          {!activeSession ? (
            <main className="flex flex-1 flex-col items-center overflow-y-auto pt-14 pb-6 sm:pb-10">
              <div className="my-auto flex w-full flex-col items-center">
                <div className="mb-6 flex flex-col items-center">
                  <OpenCodeLogo size="md" />
                </div>

                <PromptBox
                  input={input}
                  onInputChange={setInput}
                  onSubmit={() => handleSubmitPrompt()}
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
                  terminalEntries={terminalEntries}
                  attachments={attachments}
                  onAddAttachment={(item) => setAttachments((prev) => [...prev, item])}
                  onRemoveAttachment={(id) => setAttachments((prev) => prev.filter((a) => a.id !== id))}
                  onSlashAction={handleSlashAction}
                  onOpenProvidersSettings={openProvidersSettings}
                  isWelcomeScreen
                  language={preferences.language}
                  spellCheck={preferences.spellCheck}
                  openModelSelectorSignal={openModelSelectorSignal}
                  openSkillsSheetSignal={openSkillsSheetSignal}
                  onOpenOrchestratorStudio={handleOpenOrchestratorStudio}
                  activeOrchestratorWorkerCount={activeOrchestratorWorkerCount}
                />
              </div>
            </main>
          ) : (
            <>
              <main
                ref={streamScrollRef}
                onScroll={handleStreamScroll}
                className="flex-1 overflow-y-auto pt-12"
              >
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
                  codeModeTimeline={preferences.experimentalCodeModeTimeline}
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
                terminalEntries={terminalEntries}
                attachments={attachments}
                onAddAttachment={(item) => setAttachments((prev) => [...prev, item])}
                onRemoveAttachment={(id) => setAttachments((prev) => prev.filter((a) => a.id !== id))}
                onSlashAction={handleSlashAction}
                onOpenProvidersSettings={openProvidersSettings}
                inspectedSubAgent={inspectedSubAgent}
                onReturnToParentSession={() => setInspectedSubAgentId(null)}
                language={preferences.language}
                spellCheck={preferences.spellCheck}
                openModelSelectorSignal={openModelSelectorSignal}
                openSkillsSheetSignal={openSkillsSheetSignal}
                onOpenOrchestratorStudio={handleOpenOrchestratorStudio}
                activeOrchestratorWorkerCount={activeOrchestratorWorkerCount}
              />
            </>
          )}
        </div>
      </div>

      {/* Right Workspace Code & Terminal Drawer */}
      <WorkspaceDrawer
        isOpen={workspaceDrawerOpen}
        onClose={() => setWorkspaceDrawerOpen(false)}
        activeTab={workspaceDrawerTab}
        onTabChange={setWorkspaceDrawerTab}
        files={virtualFiles}
        diffItems={sessionDiffItems}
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
        integrations={installedIntegrations}
        onChangeIntegrations={setInstalledIntegrations}
        projectMemoryMarkdown={projectMemoryMarkdown}
        onChangeProjectMemory={setProjectMemoryMarkdown}
        onResetAllData={() => {
          Object.values(STORAGE_KEYS).forEach((k) => removePersistentItem(k));
          removePersistentItem('opencode_models_v2');
          clearPersistentPrefs();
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
          setAutoRouterEnabled(true);
          setOrchestratorWorkers(createDefaultOrchestratorWorkers(null));
          setInstalledIntegrations(buildInitialInstalledIntegrations());
          setProjectMemoryMarkdown(DEFAULT_PROJECT_MEMORY_MD);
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

      {/* Full-Screen Orchestrator & Worker Setup Studio */}
      <OrchestratorStudio
        isOpen={orchestratorStudioOpen}
        onClose={() => setOrchestratorStudioOpen(false)}
        mainModel={selectedModel}
        mainEffort={reasoningEffort}
        models={models}
        connectedProviders={connectedProviders}
        workers={orchestratorWorkers}
        autoRouterEnabled={autoRouterEnabled}
        installedIntegrations={installedIntegrations}
        onOpenPluginsHub={() => {
          setOrchestratorStudioOpen(false);
          setSettingsInitialTab('extensions');
          setSettingsOpen(true);
        }}
        onSaveConfig={handleSaveOrchestratorConfig}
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
