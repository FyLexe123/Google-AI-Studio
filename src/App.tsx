import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileCode2,
  FolderOpen,
  Globe,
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
  AttachmentItem,
  ChatMessage,
  ChatSession,
  ConnectedProviderConfig,
  FileCheckpoint,
  InstalledIntegration,
  ModelDefinition,
  OrchestratorWorker,
  ReasoningEffort,
  SettingsTabId,
  SubAgentRun,
  TerminalEntry,
  TimelineBlock,
  UserQuestionAnswer,
  UserQuestionRequest,
  VirtualFile,
} from './types/opencode';
import {
  DEFAULT_SHORTCUTS,
  INITIAL_MODELS_CATALOG,
  PROVIDERS_CATALOG,
  matchesShortcut,
} from './data/providersAndModels';
import { INITIAL_VIRTUAL_FILES, SEEDED_SESSIONS } from './data/seedData';
import {
  DEFAULT_PROJECT_MEMORY_MD,
  buildInitialInstalledIntegrations,
} from './data/pluginsCatalog';
import {
  findSelectedModel,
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
import {
  compactConversationHistory,
  fetchProviderLiveModels,
  generateSessionTitle,
  runAgentConversation,
} from './services/llmEngine';
import { sendIntegrationNotification } from './services/integrationsService';
import { useSettings } from './context/SettingsContext';
import { notifyUserEvent } from './utils/feedbackNotifier';
import { Sidebar } from './components/Sidebar';
import { OpenCodeLogo } from './components/OpenCodeLogo';
import { PromptBox } from './components/PromptBox';
import { InteractiveQuestionWizard } from './components/InteractiveQuestionWizard';
import { SessionStream } from './components/SessionStream';
import { WorkspaceDrawer } from './components/WorkspaceDrawer';
import { LivePreviewDrawer } from './components/LivePreviewDrawer';
import { FileQuickViewerModal } from './components/FileQuickViewerModal';
import { ContextPanel } from './components/ContextPanel';
import { SettingsModal } from './components/SettingsModal';
import { FolderPermissionModal } from './components/FolderPermissionModal';
import { UsbDeviceModal } from './components/UsbDeviceModal';
import { AnimatedModal, AnimatedPopover } from './components/MotionSystem';
import { computeContextBreakdown, formatContextCompact } from './utils/contextAnalytics';
import {
  LinuxBootstrapWizard,
  isLinuxWizardDismissed,
} from './components/LinuxBootstrapWizard';
import { OrchestratorProfileConfig, OrchestratorStudio } from './components/OrchestratorStudio';
import { createDefaultOrchestratorWorkers } from './utils/autoRouter';
import { execAndroidLinux, getAndroidLinuxStatus, hasAndroidLinux } from './services/androidLinux';
import { setAndroidAgentActive } from './services/androidSystem';
import { loadWorkspaceDbFromFolder, saveWorkspaceDbToFolder } from './services/workspaceDb';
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
  const { preferences, updatePreferences, resetPreferences, hydrateSettingsFromFolder } = useSettings();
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
  const [livePreviewOpen, setLivePreviewOpen] = useState(false);
  const [quickFileViewerPath, setQuickFileViewerPath] = useState<string | null>(null);
  const [workspaceFocus, setWorkspaceFocus] = useState<{ path: string; reqId: number } | null>(null);
  const [undoStack, setUndoStack] = useState<FileCheckpoint[]>([]);
  const [redoStack, setRedoStack] = useState<FileCheckpoint[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTabId>('preferences');
  const [autoConnectProviderId, setAutoConnectProviderId] = useState<string | null>(null);
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const [contextPanelOpen, setContextPanelOpen] = useState(false);
  const [isExitingSubAgent, setIsExitingSubAgent] = useState(false);
  const [subAgentTicker, setSubAgentTicker] = useState(0);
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
  const autoRouterEnabled = preferences.autoRouterEnabled !== false;
  const [orchestratorWorkers, setOrchestratorWorkers] = useState<OrchestratorWorker[]>(() => {
    const saved = loadJson<{ workers?: OrchestratorWorker[] } | null>(STORAGE_KEYS.ORCHESTRATOR_CONFIG, null, true);
    if (saved?.workers && Array.isArray(saved.workers) && saved.workers.length > 0) {
      return saved.workers.map((w) => ({ ...w, enabled: w.enabled !== false, status: 'waiting' }));
    }
    return createDefaultOrchestratorWorkers(null);
  });
  const mergeIntegrationsWithCatalog = (saved: InstalledIntegration[]): InstalledIntegration[] => {
    const base = buildInitialInstalledIntegrations();
    if (!Array.isArray(saved) || saved.length === 0) return base;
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
  };

  const [installedIntegrations, setInstalledIntegrations] = useState<InstalledIntegration[]>(() => {
    const saved = loadJson<InstalledIntegration[] | null>(STORAGE_KEYS.INTEGRATIONS, null, true);
    return saved ? mergeIntegrationsWithCatalog(saved) : buildInitialInstalledIntegrations();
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
  const userScrolledUpRef = useRef(false);
  const lastAutoScrollAtRef = useRef(0);
  const programmaticScrollUntilRef = useRef(0);
  const pendingSwitchResolversRef = useRef<
    Record<
      string,
      (res: { decision: 'approve' | 'keep' | 'custom'; modelKey?: string; effort?: ReasoningEffort }) => void
    >
  >({});
  const pendingPermissionResolversRef = useRef<
    Record<string, (res: { approved: boolean }) => void>
  >({});
  const pendingQuestionsResolversRef = useRef<
    Record<
      string,
      (res: { status: 'answered' | 'dismissed'; answers: UserQuestionAnswer[] }) => void
    >
  >({});
  const [activeUserQuestions, setActiveUserQuestions] = useState<UserQuestionRequest | null>(null);
  const [downloadToast, setDownloadToast] = useState<string | null>(null);
  const downloadToastTimerRef = useRef<number | null>(null);
  const [isCompactingContext, setIsCompactingContext] = useState(false);
  const subAgentAbortRefs = useRef<Record<string, () => void>>({});

  const showDownloadToast = (msg: string) => {
    setDownloadToast(msg);
    if (downloadToastTimerRef.current !== null) {
      window.clearTimeout(downloadToastTimerRef.current);
    }
    downloadToastTimerRef.current = window.setTimeout(() => {
      setDownloadToast(null);
      downloadToastTimerRef.current = null;
    }, 2600);
  };

  const workspaceDbHydratedUriRef = useRef<string | null>(null);

  const hydrateWorkspaceDb = async (state: DeviceFolderState) => {
    if (!state.connected || state.readOnly || !state.folderPath) return;
    await hydrateSettingsFromFolder();
    const db = await loadWorkspaceDbFromFolder();
    if (db) {
      if (db.sessions.length > 0) {
        setSessions(db.sessions);
        if (db.activeSessionId && db.sessions.some((s) => s.id === db.activeSessionId)) {
          setActiveSessionId(db.activeSessionId);
        }
      }
      if (db.undoStack.length > 0) {
        setUndoStack(db.undoStack);
      }
      if (db.redoStack.length > 0) {
        setRedoStack(db.redoStack);
      }
      if (db.installedIntegrations.length > 0) {
        setInstalledIntegrations(mergeIntegrationsWithCatalog(db.installedIntegrations));
      }
      if (db.projectMemoryMarkdown) {
        setProjectMemoryMarkdown(db.projectMemoryMarkdown);
      }
      if (db.orchestratorConfig?.workers?.length > 0) {
        updatePreferences({ autoRouterEnabled: db.orchestratorConfig.autoRouterEnabled });
        setOrchestratorWorkers(db.orchestratorConfig.workers);
      }
      workspaceDbHydratedUriRef.current = state.folderPath;
    } else {
      workspaceDbHydratedUriRef.current = state.folderPath;
      void saveWorkspaceDbToFolder({
        version: 1,
        updatedAt: Date.now(),
        workspaceName: state.folderName,
        sessions,
        activeSessionId,
        undoStack,
        redoStack,
        installedIntegrations,
        projectMemoryMarkdown,
        orchestratorConfig: {
          autoRouterEnabled: preferences.autoRouterEnabled !== false,
          workers: orchestratorWorkers,
        },
      });
    }
  };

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
          if (!restored.state.readOnly) {
            await hydrateWorkspaceDb(restored.state);
          } else if (restored.state.writeCheckError) {
            setIsFirstLaunchFolderPrompt(false);
            setFolderModalOpen(true);
          }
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

  const applyConnectedFolder = async (state: DeviceFolderState, files: VirtualFile[]) => {
    setDeviceFolderState(state);
    setVirtualFiles(files);
    setWorkspaceInfo({ name: state.folderName, path: state.folderPath });
    setIsFirstLaunchFolderPrompt(false);
    setFolderModalOpen(false);
    await hydrateWorkspaceDb(state);
  };

  const handlePickDeviceFolder = async () => {
    const res = await pickDeviceFolder();
    await applyConnectedFolder(res.state, res.files);
  };

  const handleRequestPersistedPermission = async () => {
    const res = await requestPersistedPermission();
    await applyConnectedFolder(res.state, res.files);
  };

  const handleSyncDeviceFolder = async () => {
    const files = await syncAllFromDeviceFolder();
    setVirtualFiles(files);
    setDeviceFolderState((prev) => ({ ...prev, fileCount: files.length }));
  };

  const handleDisconnectDeviceFolder = async () => {
    workspaceDbHydratedUriRef.current = null;
    await disconnectDeviceFolder();
    setDeviceFolderState({
      connected: false,
      needsPermission: false,
      backend: null,
      folderName: '',
      folderPath: '',
      fileCount: 0,
      readOnly: false,
      writeVerified: false,
      writeCheckError: null,
    });
    setWorkspaceInfo({ name: 'proje', path: '/workspace' });
  };

  // Zero-render GPU specular tap coordinate tracker for Liquid Glass buttons & cards
  useEffect(() => {
    let activeEl: HTMLElement | null = null;
    let clearTimer: number | null = null;

    const clearTapping = () => {
      if (activeEl) {
        activeEl.removeAttribute('data-tapping');
        activeEl = null;
      }
      if (clearTimer !== null) {
        window.clearTimeout(clearTimer);
        clearTimer = null;
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      const target = (e.target as HTMLElement | null)?.closest('.oc-specular-tap') as HTMLElement | null;
      if (!target) return;
      clearTapping();
      const rect = target.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const xPct = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
        const yPct = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
        target.style.setProperty('--tap-x', `${xPct.toFixed(1)}%`);
        target.style.setProperty('--tap-y', `${yPct.toFixed(1)}%`);
      }
      target.setAttribute('data-tapping', 'true');
      activeEl = target;
      clearTimer = window.setTimeout(clearTapping, 220);
    };

    document.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointerup', clearTapping, { passive: true });
    window.addEventListener('pointercancel', clearTapping, { passive: true });
    return () => {
      clearTapping();
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', clearTapping);
      window.removeEventListener('pointercancel', clearTapping);
    };
  }, []);

  // Global dynamic keyboard shortcuts matching Settings -> Shortcuts
  useEffect(() => {
    const shortcuts = preferences.shortcuts ?? DEFAULT_SHORTCUTS;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target !== null &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      if (matchesShortcut(e, shortcuts.openSettings)) {
        e.preventDefault();
        setSettingsInitialTab('preferences');
        setSettingsOpen(true);
        return;
      }
      if (matchesShortcut(e, shortcuts.newSession)) {
        e.preventDefault();
        setSettingsOpen(false);
        setActiveSessionId(null);
        setInspectedSubAgentId(null);
        return;
      }
      if (matchesShortcut(e, shortcuts.toggleSidebar)) {
        e.preventDefault();
        if (preferences.layoutStyle === 'tabs') {
          updatePreferences({ layoutStyle: 'sidebar' });
          setSidebarDesktopOpen(true);
        } else {
          setSidebarDesktopOpen((v) => !v);
        }
        return;
      }
      if (matchesShortcut(e, shortcuts.toggleTerminal)) {
        e.preventDefault();
        setWorkspaceDrawerTab('terminal');
        setWorkspaceDrawerOpen((v) => !v);
        return;
      }
      if (matchesShortcut(e, shortcuts.openModelSelector)) {
        e.preventDefault();
        setSettingsOpen(false);
        setOpenModelSelectorSignal((n) => n + 1);
        return;
      }
      if (!isEditable && matchesShortcut(e, shortcuts.redoChange)) {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (!isEditable && matchesShortcut(e, shortcuts.undoChange)) {
        e.preventDefault();
        handleUndo();
        return;
      }
      if (matchesShortcut(e, shortcuts.stopSession)) {
        if (settingsOpen) {
          setSettingsOpen(false);
        } else if (backgroundModalOpen) {
          setBackgroundModalOpen(false);
        } else if (workspaceDrawerOpen) {
          setWorkspaceDrawerOpen(false);
        } else if (inspectedSubAgentId) {
          handleCloseSubAgentView();
        } else if (abortControllerRef.current) {
          abortControllerRef.current.abort();
          abortControllerRef.current = null;
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    preferences.shortcuts,
    preferences.layoutStyle,
    settingsOpen,
    backgroundModalOpen,
    workspaceDrawerOpen,
    inspectedSubAgentId,
    undoStack,
    redoStack,
    virtualFiles,
  ]);

  // Persist core state in localStorage + native SharedPreferences bridge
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

  // Persist sessions, undo/redo checkpoints, skills/integrations, memory & orchestrator config inside .opencode/workspace_db.json
  useEffect(() => {
    if (
      !deviceFolderState.connected ||
      deviceFolderState.readOnly ||
      !deviceFolderState.folderPath ||
      workspaceDbHydratedUriRef.current !== deviceFolderState.folderPath
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      void saveWorkspaceDbToFolder({
        version: 1,
        updatedAt: Date.now(),
        workspaceName: deviceFolderState.folderName,
        sessions,
        activeSessionId,
        undoStack,
        redoStack,
        installedIntegrations,
        projectMemoryMarkdown,
        orchestratorConfig: {
          autoRouterEnabled,
          workers: orchestratorWorkers,
        },
      });
    }, 600);
    return () => window.clearTimeout(timer);
  }, [
    deviceFolderState.connected,
    deviceFolderState.readOnly,
    deviceFolderState.folderPath,
    deviceFolderState.folderName,
    sessions,
    activeSessionId,
    undoStack,
    redoStack,
    installedIntegrations,
    projectMemoryMarkdown,
    autoRouterEnabled,
    orchestratorWorkers,
  ]);

  // Keep Android screen awake (FLAG_KEEP_SCREEN_ON) & foreground service active while an agent is running
  const runningSessionTitle = useMemo(() => {
    const running = sessions.find((s) => s.isRunning);
    return running ? running.title || 'Ajanlar çalışıyor...' : null;
  }, [sessions]);

  useEffect(() => {
    const isRunning = Boolean(runningSessionTitle);
    setAndroidAgentActive(isRunning, runningSessionTitle || undefined);
  }, [runningSessionTitle]);

  useEffect(() => {
    return () => {
      setAndroidAgentActive(false);
    };
  }, []);

  // Android hardware Back button & edge-swipe gesture handler: closes topmost open UI layer first
  useEffect(() => {
    window.__handleAndroidBackPress = () => {
      const win = window as Window & { __promptBoxBackHandled?: boolean };
      win.__promptBoxBackHandled = false;
      window.dispatchEvent(new CustomEvent('opencode:close-popovers'));
      if (win.__promptBoxBackHandled) {
        win.__promptBoxBackHandled = false;
        return true;
      }
      if (quickFileViewerPath) {
        setQuickFileViewerPath(null);
        return true;
      }
      if (folderModalOpen && !isFirstLaunchFolderPrompt) {
        setFolderModalOpen(false);
        return true;
      }
      if (usbModalOpen) {
        setUsbModalOpen(false);
        return true;
      }
      if (linuxWizardOpen) {
        setLinuxWizardOpen(false);
        return true;
      }
      if (backgroundModalOpen) {
        setBackgroundModalOpen(false);
        return true;
      }
      if (settingsOpen) {
        setSettingsOpen(false);
        return true;
      }
      if (orchestratorStudioOpen) {
        setOrchestratorStudioOpen(false);
        return true;
      }
      if (livePreviewOpen) {
        setLivePreviewOpen(false);
        return true;
      }
      if (contextPanelOpen) {
        setContextPanelOpen(false);
        return true;
      }
      if (toolsMenuOpen) {
        setToolsMenuOpen(false);
        return true;
      }
      if (workspaceDrawerOpen) {
        setWorkspaceDrawerOpen(false);
        return true;
      }
      if (sidebarMobileOpen) {
        setSidebarMobileOpen(false);
        return true;
      }
      if (inspectedSubAgentId) {
        handleCloseSubAgentView();
        return true;
      }
      return false;
    };
    return () => {
      delete window.__handleAndroidBackPress;
    };
  }, [
    quickFileViewerPath,
    folderModalOpen,
    isFirstLaunchFolderPrompt,
    usbModalOpen,
    linuxWizardOpen,
    backgroundModalOpen,
    settingsOpen,
    orchestratorStudioOpen,
    livePreviewOpen,
    contextPanelOpen,
    toolsMenuOpen,
    workspaceDrawerOpen,
    sidebarMobileOpen,
    inspectedSubAgentId,
  ]);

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

  const handleCloseSubAgentView = () => {
    if (!inspectedSubAgentId || isExitingSubAgent) return;
    setIsExitingSubAgent(true);
    setTimeout(() => {
      setInspectedSubAgentId(null);
      setIsExitingSubAgent(false);
    }, 220);
  };

  useEffect(() => {
    if (!inspectedSubAgent || inspectedSubAgent.status !== 'running') {
      setSubAgentTicker(0);
      return;
    }
    const baseSec = inspectedSubAgent.durationSec || 0;
    setSubAgentTicker(baseSec);
    const interval = setInterval(() => {
      setSubAgentTicker((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [inspectedSubAgent?.id, inspectedSubAgent?.status]);

  const activeWorkspaceLabel = deviceFolderState.connected
    ? deviceFolderState.folderName
    : workspaceInfo.name;
  const activeWorkspacePath = deviceFolderState.connected
    ? `~/${deviceFolderState.folderName}`
    : workspaceInfo.path;
  const activeWorkspaceInitial = (activeWorkspaceLabel.trim()[0] || 'A').toUpperCase();

  const sessionDiffItems = useMemo(() => {
    if (!activeSession) return [];
    return activeSession.messages
      .flatMap((m) => m.blocks ?? [])
      .flatMap((b) => (b.type === 'tool_group' ? b.items : []))
      .filter((it) => it.toolName === 'write_file' || it.toolName === 'apply_diff');
  }, [activeSession]);

  const liveContext = useMemo(
    () =>
      computeContextBreakdown({
        session: activeSession,
        selectedModel,
        files: virtualFiles,
        integrations: installedIntegrations,
        enabledExtensions: preferences.extensions,
        projectMemoryMarkdown,
        codeModeEnabled: preferences.experimentalCodeMode !== false,
      }),
    [
      activeSession,
      selectedModel,
      virtualFiles,
      installedIntegrations,
      preferences.extensions,
      projectMemoryMarkdown,
      preferences.experimentalCodeMode,
    ]
  );

  useEffect(() => {
    setHeaderHidden(false);
    lastScrollTopRef.current = 0;
    userScrolledUpRef.current = false;
  }, [activeSessionId]);

  const handleStreamWheel = (e: React.WheelEvent<HTMLElement>) => {
    const el = e.currentTarget;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (e.deltaY < -2 && distFromBottom > 36) {
      userScrolledUpRef.current = true;
    } else if (e.deltaY > 2 && distFromBottom <= 40) {
      userScrolledUpRef.current = false;
    }
  };

  const handleStreamTouchMove = (e: React.TouchEvent<HTMLElement>) => {
    const el = e.currentTarget;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distFromBottom > 56) {
      userScrolledUpRef.current = true;
    }
  };

  const handleStreamScroll = (e: React.UIEvent<HTMLElement>) => {
    const el = e.currentTarget;
    const st = el.scrollTop;
    const prev = lastScrollTopRef.current;
    const distFromBottom = el.scrollHeight - st - el.clientHeight;
    const inProgrammaticScroll = performance.now() < programmaticScrollUntilRef.current;

    if (!inProgrammaticScroll) {
      if (st < prev - 5 && distFromBottom > 56) {
        userScrolledUpRef.current = true;
      } else if (distFromBottom <= 36) {
        userScrolledUpRef.current = false;
      }
    } else if (distFromBottom <= 24) {
      userScrolledUpRef.current = false;
    }

    if (toolsMenuOpen || contextPanelOpen) {
      if (headerHidden) setHeaderHidden(false);
      lastScrollTopRef.current = st;
      return;
    }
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

  const pushUndoCheckpoint = (label: string, snapshotFiles: VirtualFile[]) => {
    const cloned = snapshotFiles.map((f) => ({ ...f }));
    setUndoStack((prev) => [
      ...prev.slice(-29),
      {
        id: `cp_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        label,
        timestamp: Date.now(),
        files: cloned,
      },
    ]);
    setRedoStack([]);
  };

  const syncRestoredFilesToDevice = (prevFiles: VirtualFile[], nextFiles: VirtualFile[]) => {
    if (!isDeviceFolderWritable()) return;
    const prevMap = new Map(prevFiles.map((f) => [f.path, f.content]));
    const nextMap = new Map(nextFiles.map((f) => [f.path, f.content]));
    for (const [path, content] of nextMap.entries()) {
      if (prevMap.get(path) !== content) {
        void writeToDeviceFolder(path, content);
      }
    }
    for (const path of prevMap.keys()) {
      if (!nextMap.has(path)) {
        void deleteFromDeviceFolder(path);
      }
    }
  };

  const handleUndo = () => {
    if (undoStack.length === 0) {
      appendSystemInfoNotice('Geri alınacak değişiklik yok', 'Henüz kaydedilmiş bir dosya anlık görüntüsü (checkpoint) bulunmuyor.');
      return;
    }
    const target = undoStack[undoStack.length - 1];
    const currentSnapshot: FileCheckpoint = {
      id: `cp_redo_${Date.now()}`,
      label: target.label,
      timestamp: Date.now(),
      files: virtualFiles.map((f) => ({ ...f })),
    };
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev.slice(-29), currentSnapshot]);
    syncRestoredFilesToDevice(virtualFiles, target.files);
    setVirtualFiles(target.files);
    setDeviceFolderState((d) => (d.connected ? { ...d, fileCount: target.files.length } : d));
    appendSystemInfoNotice(
      '↩ Değişiklik geri alındı (/undo)',
      `Çalışma klasörü "${target.label}" öncesi haline döndürüldü.`
    );
  };

  const handleRedo = () => {
    if (redoStack.length === 0) {
      appendSystemInfoNotice('İleri alınacak değişiklik yok', 'Yeniden uygulanacak bir geri alınmış adım bulunmuyor.');
      return;
    }
    const target = redoStack[redoStack.length - 1];
    const currentSnapshot: FileCheckpoint = {
      id: `cp_undo_${Date.now()}`,
      label: target.label,
      timestamp: Date.now(),
      files: virtualFiles.map((f) => ({ ...f })),
    };
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev.slice(-29), currentSnapshot]);
    syncRestoredFilesToDevice(virtualFiles, target.files);
    setVirtualFiles(target.files);
    setDeviceFolderState((d) => (d.connected ? { ...d, fileCount: target.files.length } : d));
    appendSystemInfoNotice(
      '↪ Değişiklik ileri alındı (/redo)',
      `"${target.label}" değişikliği tekrar uygulandı.`
    );
  };

  const handleCompactSession = async () => {
    if (!activeSession || isCompactingContext) return;
    const prevBoundary = activeSession.compactedBeforeIndex ?? 0;
    const uncompactedMsgs = activeSession.messages.slice(prevBoundary);

    if (activeSession.messages.length < 2 || uncompactedMsgs.length < 2) {
      appendSystemInfoNotice(
        preferences.language === 'en' ? 'Context already compact' : 'Bağlam zaten kompakt',
        preferences.language === 'en'
          ? 'There are not enough messages in this session to compact.'
          : 'Bu oturumda sıkıştırılacak kadar uzun bir geçmiş henüz yok.'
      );
      return;
    }

    setIsCompactingContext(true);
    const targetSessionId = activeSession.id;
    const beforeTokens = liveContext.usedTokens;
    const boundaryIdx = activeSession.messages.length;
    const prevSummary = activeSession.compactedSummary;
    const providerDef = selectedModel
      ? PROVIDERS_CATALOG.find((p) => p.id === selectedModel.providerId)
      : undefined;
    const providerCfg = selectedModel ? connectedProviders[selectedModel.providerId] : undefined;

    try {
      const summary = await compactConversationHistory({
        messages: uncompactedMsgs,
        previousSummary: prevSummary,
        model: selectedModel,
        provider: providerDef,
        providerConfig: providerCfg,
        workspacePath: workspaceInfo.path,
      });

      const now = Date.now();
      const previewCompactedSession: ChatSession = {
        ...activeSession,
        compactedBeforeIndex: boundaryIdx,
        compactedSummary: summary,
      };
      const afterBreakdown = computeContextBreakdown({
        session: previewCompactedSession,
        selectedModel,
        files: virtualFiles,
        integrations: installedIntegrations,
        enabledExtensions: preferences.extensions,
        projectMemoryMarkdown,
        codeModeEnabled: preferences.experimentalCodeMode !== false,
      });

      const afterTokens = afterBreakdown.usedTokens;
      const savedTokens = Math.max(0, beforeTokens - afterTokens);

      const compactionMsg: ChatMessage = {
        id: `compact_${now}`,
        role: 'assistant',
        content: '',
        createdAt: now,
        statusLabel: 'Tamamlandı',
        blocks: [
          {
            id: `compact_div_${now}`,
            type: 'context_compaction',
            beforeTokens,
            afterTokens,
            savedTokens,
            summary,
            archivedMessageCount: uncompactedMsgs.length,
            timestamp: now,
          },
        ],
      };

      setSessions((prev) =>
        prev.map((s) =>
          s.id === targetSessionId
            ? {
                ...s,
                updatedAt: now,
                compactedBeforeIndex: boundaryIdx,
                compactedSummary: summary,
                tokenCount: afterTokens,
                contextPercent: Math.max(1, Math.round(afterBreakdown.usagePercent)),
                messages: [...s.messages, compactionMsg],
              }
            : s
        )
      );

      showDownloadToast(
        `✓ Bağlam sıkıştırıldı (${formatContextCompact(beforeTokens)} → ${formatContextCompact(afterTokens)})`
      );
      requestAnimationFrame(() => {
        streamScrollRef.current?.scrollTo({
          top: streamScrollRef.current.scrollHeight,
          behavior: preferences.reducedMotion ? 'auto' : 'smooth',
        });
      });
    } finally {
      setIsCompactingContext(false);
    }
  };

  const handleSlashAction = (cmd: string) => {
    if (cmd === '/undo') handleUndo();
    else if (cmd === '/redo') handleRedo();
    else if (cmd === '/orchestrator') setMode('Orchestrator');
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
          ? 'Commands: /undo, /redo, /orchestrator, /build, /plan, /files, /models, /compact, /clear\nShortcuts: Ctrl+N (New), Ctrl+M (Models), Ctrl+B (Sidebar), Ctrl+` (Terminal), Ctrl+, (Settings)'
          : 'Komutlar: /undo, /redo, /orchestrator, /build, /plan, /files, /models, /compact, /clear\nKısayollar: Ctrl+N (Yeni oturum), Ctrl+M (Modeller), Ctrl+B (Kenar çubuğu), Ctrl+` (Terminal), Ctrl+, (Ayarlar)'
      );
    } else if (cmd === '/compact') {
      void handleCompactSession();
    }
  };

  const handleSubmitPrompt = async (promptOverride?: string) => {
    const rawTrimmed = (promptOverride ?? input).trim();
    const isShellBang = rawTrimmed.startsWith('!');
    const hasPendingAttachments = !promptOverride && attachments.length > 0;
    const trimmed = rawTrimmed || (hasPendingAttachments ? 'Eklenen bağlam ve dosyaları incele.' : '');
    if (!trimmed) return;
    if (!isShellBang && !selectedModel) return;

    // Handle quick slash commands sent as message
    if (trimmed === '/clear') {
      if (!promptOverride) setInput('');
      navigateToSession(null);
      return;
    }
    if (trimmed === '/compact') {
      if (!promptOverride) setInput('');
      void handleCompactSession();
      return;
    }

    // ! (Bang) Shell Mode: run directly in virtual Ubuntu/Android shell without calling LLM
    if (isShellBang) {
      const cmd = rawTrimmed.slice(1).trim();
      if (!cmd) return;
      if (!promptOverride) {
        setInput('');
        setAttachments([]);
      }
      const now = Date.now();
      const cmdStart = performance.now();
      let shellOut = '';
      let exitCode = 0;
      let envLabel = 'Sanal Kabuk';

      if (hasAndroidLinux()) {
        const res = execAndroidLinux(cmd);
        if (res) {
          shellOut = (res.output || '').trim() || '(çıktı yok)';
          exitCode = res.exitCode;
          envLabel = 'Ubuntu (Android)';
        } else {
          const sim = simulateTerminalCommand(cmd, virtualFiles, workspaceInfo.path);
          shellOut = sim.output;
          exitCode = sim.exitCode;
        }
      } else {
        const sim = simulateTerminalCommand(cmd, virtualFiles, workspaceInfo.path);
        shellOut = sim.output;
        exitCode = sim.exitCode;
      }

      const durationMs = Math.max(1, Math.round(performance.now() - cmdStart));
      setTerminalEntries((prev) => [
        ...prev,
        {
          id: `t_bang_${now}`,
          command: cmd,
          output: shellOut,
          exitCode,
          timestamp: now,
        },
      ]);

      const userShellMsg: ChatMessage = {
        id: `u_sh_${now}`,
        role: 'user',
        content: rawTrimmed,
        createdAt: now,
        mode,
      };
      const shellResultMsg: ChatMessage = {
        id: `a_sh_${now}`,
        role: 'assistant',
        content: `$ ${cmd}\n${shellOut}`,
        createdAt: now + 1,
        mode,
        isStreaming: false,
        statusLabel: exitCode === 0 ? 'Tamamlandı' : 'Hata',
        blocks: [
          {
            id: `blk_sh_${now}`,
            type: 'shell_command',
            command: cmd,
            output: shellOut,
            exitCode,
            envLabel,
            durationMs,
          },
        ],
      };

      if (!activeSessionId) {
        const newId = `sess_${now}`;
        const newSession: ChatSession = {
          id: newId,
          title: `$_ ${cmd.slice(0, 30)}`,
          workspaceName: workspaceInfo.name,
          workspacePath: workspaceInfo.path,
          createdAt: now,
          updatedAt: now,
          tokenCount: Math.max(100, Math.round((cmd.length + shellOut.length) / 3.7)),
          contextPercent: 1,
          isRunning: false,
          messages: [userShellMsg, shellResultMsg],
        };
        setSessions((prev) => [newSession, ...prev]);
        navigateToSession(newId);
      } else {
        setSessions((prev) =>
          prev.map((s) =>
            s.id === activeSessionId
              ? {
                  ...s,
                  updatedAt: now,
                  messages: [...s.messages, userShellMsg, shellResultMsg],
                }
              : s
          )
        );
      }
      requestAnimationFrame(() => {
        streamScrollRef.current?.scrollTo({
          top: streamScrollRef.current.scrollHeight,
          behavior: preferences.reducedMotion ? 'auto' : 'smooth',
        });
      });
      return;
    }

    if (!selectedModel) return;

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

    const sessionSnapshot = activeSession;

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

    // Scroll immediately after adding the user message so rise-and-scale flight animation plays at 60/120 FPS
    userScrolledUpRef.current = false;
    requestAnimationFrame(() => {
      if (streamScrollRef.current) {
        programmaticScrollUntilRef.current = performance.now() + 320;
        streamScrollRef.current.scrollTo({
          top: streamScrollRef.current.scrollHeight,
          behavior: preferences.reducedMotion ? 'auto' : 'smooth',
        });
      }
    });

    if (!providerCfg) {
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    // Yield one animation frame + 180ms so composer spring & message flight complete with zero JS freeze
    await new Promise<void>((resolve) => {
      window.requestAnimationFrame(() => {
        window.setTimeout(resolve, preferences.reducedMotion ? 0 : 180);
      });
    });
    if (controller.signal.aborted) {
      return;
    }

    const activeMsgsForHistory = sessionSnapshot
      ? sessionSnapshot.compactedBeforeIndex && sessionSnapshot.compactedBeforeIndex > 0
        ? sessionSnapshot.messages.slice(sessionSnapshot.compactedBeforeIndex)
        : sessionSnapshot.messages
      : [];

    const priorHistory: Array<{ role: 'user' | 'assistant'; content: string }> = [
      ...(sessionSnapshot?.compactedSummary
        ? [
            {
              role: 'user' as const,
              content: `[ÖNCEKİ OTURUM TEKNİK ÖZETİ]\n${sessionSnapshot.compactedSummary}`,
            },
            {
              role: 'assistant' as const,
              content: 'Anlaşıldı, önceki teknik bağlam özetini koruyarak devam ediyorum.',
            },
          ]
        : []),
      ...activeMsgsForHistory
        .filter((m) => !m.blocks?.some((b) => b.type === 'context_compaction'))
        .map((m) => ({
          role: m.role,
          content:
            m.role === 'user'
              ? m.content
              : m.blocks
                  ?.map((b) => {
                    if (b.type === 'text') return b.content;
                    if (b.type === 'shell_command') {
                      return `[Kabuk Çıktısı: $ ${b.command} (exit ${b.exitCode})]\n${b.output}`;
                    }
                    return '';
                  })
                  .filter(Boolean)
                  .join('\n') || m.content,
        })),
    ];

    // Expand inline !`command` shell snippets directly into the prompt before calling LLM
    let enrichedPrompt = trimmed;
    const inlineCmdRegex = /!`([^`]+)`/g;
    const inlineMatches = Array.from(trimmed.matchAll(inlineCmdRegex));
    if (inlineMatches.length > 0) {
      const cmdBlocks: string[] = [];
      for (const m of inlineMatches) {
        const inlineCmd = m[1].trim();
        if (!inlineCmd) continue;
        let out = '';
        let code = 0;
        if (hasAndroidLinux()) {
          const res = execAndroidLinux(inlineCmd);
          if (res) {
            out = (res.output || '').trim();
            code = res.exitCode;
          } else {
            const sim = simulateTerminalCommand(inlineCmd, virtualFiles, workspaceInfo.path);
            out = sim.output;
            code = sim.exitCode;
          }
        } else {
          const sim = simulateTerminalCommand(inlineCmd, virtualFiles, workspaceInfo.path);
          out = sim.output;
          code = sim.exitCode;
        }
        setTerminalEntries((prev) => [
          ...prev,
          {
            id: `t_inl_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            command: inlineCmd,
            output: out || '(çıktı yok)',
            exitCode: code,
            timestamp: Date.now(),
          },
        ]);
        cmdBlocks.push(`$ ${inlineCmd} (exit ${code})\n${out || '(çıktı yok)'}`);
      }
      if (cmdBlocks.length > 0) {
        enrichedPrompt += `\n\nSatır içi kabuk çıktıları:\n${cmdBlocks.join('\n\n')}`;
      }
    }

    // Expand @mentions with file context inline for prompt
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

    // Coalesce high-frequency streaming callbacks into 1 state commit per animation frame (60/120fps)
    let streamRafId: number | null = null;
    let pendingBlocks: TimelineBlock[] | null = null;
    let pendingSubAgents: SubAgentRun[] | null = null;
    let pendingTelemetry: {
      statusLabel: string;
      durationSec: number;
      tokensPerSec?: number;
      tokensDelta: number;
    } | null = null;
    let pendingScrollToBottom = false;

    const flushStreamingFrame = () => {
      streamRafId = null;
      const b = pendingBlocks;
      const sa = pendingSubAgents;
      const tel = pendingTelemetry;
      const doScroll = pendingScrollToBottom;
      pendingBlocks = null;
      pendingSubAgents = null;
      pendingTelemetry = null;
      pendingScrollToBottom = false;

      if (!b && !sa && !tel) return;

      setSessions((prev) =>
        prev.map((s) => {
          if (s.id !== targetSessionId) return s;
          const nextTokenCount = tel ? Math.max(s.tokenCount, 300 + tel.tokensDelta) : s.tokenCount;
          const nextContextPct = tel
            ? Math.min(
                99,
                Math.max(1, Math.round(((300 + tel.tokensDelta) / selectedModel.contextWindow) * 100))
              )
            : s.contextPercent;
          return {
            ...s,
            updatedAt: Date.now(),
            tokenCount: nextTokenCount,
            contextPercent: nextContextPct,
            messages: s.messages.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    ...(b !== null ? { blocks: b } : {}),
                    ...(sa !== null ? { subAgents: sa } : {}),
                    ...(tel !== null
                      ? {
                          statusLabel: tel.statusLabel,
                          durationSec: tel.durationSec,
                          tokensPerSec: tel.tokensPerSec,
                        }
                      : {}),
                  }
                : m
            ),
          };
        })
      );

      if (doScroll && streamScrollRef.current && !userScrolledUpRef.current) {
        const el = streamScrollRef.current;
        const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
        if (distFromBottom > 2) {
          const nowTs = performance.now();
          if (preferences.reducedMotion) {
            programmaticScrollUntilRef.current = nowTs + 120;
            el.scrollTop = el.scrollHeight;
          } else if (nowTs - lastAutoScrollAtRef.current >= 95) {
            lastAutoScrollAtRef.current = nowTs;
            programmaticScrollUntilRef.current = nowTs + 260;
            el.scrollTo({
              top: el.scrollHeight,
              behavior: 'smooth',
            });
          }
        }
      }
    };

    const scheduleStreamingFlush = () => {
      if (streamRafId !== null) return;
      streamRafId = window.requestAnimationFrame(flushStreamingFrame);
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
        autoAcceptTraces: preferences.autoAcceptTraces,
        orchestratorWorkers,
        autoRouterEnabled,
        autoEffortEnabled: preferences.autoEffortEnabled !== false,
        installedIntegrations,
        projectMemoryMarkdown,
        files: virtualFiles,
        workspacePath: workspaceInfo.path,
        executionEnvironment: preferences.executionEnvironment,
        localBridgeUrl: preferences.localBridgeUrl,
        deviceFolderName: deviceFolderState.connected ? deviceFolderState.folderName : undefined,
        enabledExtensions: preferences.extensions,
        codeModeEnabled: preferences.experimentalCodeMode !== false,
        signal: controller.signal,
        callbacks: {
          onBlocksChange: (blocks) => {
            pendingBlocks = blocks;
            pendingScrollToBottom = true;
            scheduleStreamingFlush();
          },
          onDynamicRouterSummary: (summary) => {
            patchAssistantMsg((m) => ({ ...m, dynamicRouterSummary: summary }));
          },
          onSubAgentsChange: (subAgents) => {
            pendingSubAgents = subAgents;
            scheduleStreamingFlush();
          },
          onTelemetry: (telemetry) => {
            pendingTelemetry = telemetry;
            scheduleStreamingFlush();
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
          onActiveModelChange: (nextModel, nextProvider, nextEffort) => {
            setSelectedModelKey(getModelKey(nextModel));
            patchAssistantMsg((m) => ({
              ...m,
              modelId: nextModel.id,
              modelName: nextModel.name,
              providerName: nextProvider.name,
              reasoningEffort: nextEffort ?? m.reasoningEffort,
              resolvedEffort:
                nextEffort && nextEffort !== 'Auto' ? nextEffort : m.resolvedEffort,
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
          onRequestPermission: (req) =>
            new Promise((resolve) => {
              notifyUserEvent(preferences, {
                kind: 'permission',
                title: 'OpenCode · İzin Gerekli',
                body: req.description,
              });
              let settled = false;
              const finish = (res: { approved: boolean }) => {
                if (settled) return;
                settled = true;
                delete pendingPermissionResolversRef.current[req.requestId];
                resolve(res);
              };
              pendingPermissionResolversRef.current[req.requestId] = finish;
              controller.signal.addEventListener(
                'abort',
                () => finish({ approved: false }),
                { once: true }
              );
            }),
          onRequestUserQuestions: (req) =>
            new Promise((resolve) => {
              notifyUserEvent(preferences, {
                kind: 'question',
                title: 'OpenCode · Sorunuz Var',
                body: req.questions[0]?.question || 'Ajan yanıtınızı bekliyor.',
              });
              let settled = false;
              const finish = (res: {
                status: 'answered' | 'dismissed';
                answers: UserQuestionAnswer[];
              }) => {
                if (settled) return;
                settled = true;
                delete pendingQuestionsResolversRef.current[req.requestId];
                setActiveUserQuestions((prev) =>
                  prev?.requestId === req.requestId ? null : prev
                );
                resolve(res);
              };
              pendingQuestionsResolversRef.current[req.requestId] = finish;
              setActiveUserQuestions(req);
              controller.signal.addEventListener(
                'abort',
                () => finish({ status: 'dismissed', answers: [] }),
                { once: true }
              );
            }),
          onBeforeFileMutate: (label, snapshotFiles) => {
            pushUndoCheckpoint(label, snapshotFiles);
          },
          onRegisterSubAgentAbort: (subAgentId, abortFn) => {
            subAgentAbortRefs.current[subAgentId] = abortFn;
          },
        },
      });
      void sendIntegrationNotification(
        installedIntegrations,
        `OpenCode görev tamamlandı (${mode} · ${selectedModel.name}): ${trimmed.slice(0, 140)}`
      );
      if (!controller.signal.aborted) {
        notifyUserEvent(preferences, {
          kind: 'agent_done',
          title: 'OpenCode',
          body: `${selectedModel.name} yanıtı tamamlandı.`,
        });
        if (!sessionSnapshot && trimmed) {
          void (async () => {
            const generated = await generateSessionTitle({
              prompt: trimmed,
              assistantReply: trimmed.slice(0, 200),
              titleModelId: preferences.titleModelId,
              defaultModel: selectedModel,
              models,
              connectedProviders,
              language: preferences.language,
            });
            if (generated) {
              setSessions((prev) =>
                prev.map((s) => (s.id === targetSessionId ? { ...s, title: generated } : s))
              );
            }
          })();
        }
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        notifyUserEvent(preferences, {
          kind: 'error',
          title: `${providerDef.name} hatası`,
          body: (err as Error).message,
        });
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
      if (streamRafId !== null) {
        window.cancelAnimationFrame(streamRafId);
        flushStreamingFrame();
      }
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
        messages: s.messages.map((m) => ({
          ...m,
          blocks: m.blocks
            ? m.blocks.map((b) =>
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
              )
            : m.blocks,
          subAgents: m.subAgents
            ? m.subAgents.map((sub) => ({
                ...sub,
                blocks: sub.blocks.map((b) =>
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
              }))
            : m.subAgents,
        })),
      }))
    );
    const resolver = pendingSwitchResolversRef.current[requestId];
    if (resolver) {
      resolver({ decision, modelKey: customModelKey, effort: customEffort });
    }
  };

  const handleResolvePermission = (requestId: string, approved: boolean) => {
    const nextStatus = approved ? 'approved' : 'denied';
    setSessions((prev) =>
      prev.map((s) => ({
        ...s,
        messages: s.messages.map((m) => ({
          ...m,
          blocks: m.blocks
            ? m.blocks.map((b) =>
                b.type === 'permission_request' && b.requestId === requestId
                  ? { ...b, status: nextStatus }
                  : b
              )
            : m.blocks,
          subAgents: m.subAgents
            ? m.subAgents.map((sub) => ({
                ...sub,
                blocks: sub.blocks.map((b) =>
                  b.type === 'permission_request' && b.requestId === requestId
                    ? { ...b, status: nextStatus }
                    : b
                ),
              }))
            : m.subAgents,
        })),
      }))
    );
    const resolver = pendingPermissionResolversRef.current[requestId];
    if (resolver) {
      resolver({ approved });
    }
  };

  const handleSubmitUserQuestions = (requestId: string, answers: UserQuestionAnswer[]) => {
    const resolver = pendingQuestionsResolversRef.current[requestId];
    if (resolver) {
      resolver({ status: 'answered', answers });
    } else {
      setActiveUserQuestions((prev) => (prev?.requestId === requestId ? null : prev));
    }
  };

  const handleDismissUserQuestions = (requestId: string) => {
    const resolver = pendingQuestionsResolversRef.current[requestId];
    if (resolver) {
      resolver({ status: 'dismissed', answers: [] });
    } else {
      setActiveUserQuestions((prev) => (prev?.requestId === requestId ? null : prev));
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

  const handleStopSubAgent = (subAgentId: string) => {
    const abortFn = subAgentAbortRefs.current[subAgentId];
    if (abortFn) {
      abortFn();
      delete subAgentAbortRefs.current[subAgentId];
    }
    setSessions((prev) =>
      prev.map((s) => ({
        ...s,
        messages: s.messages.map((m) => ({
          ...m,
          blocks: m.blocks?.map((b) =>
            b.type === 'subagent_event' && b.subAgentId === subAgentId && b.eventKind === 'started'
              ? { ...b, eventKind: 'stopped' }
              : b
          ),
          subAgents: m.subAgents?.map((sub) =>
            sub.id === subAgentId
              ? {
                  ...sub,
                  status: 'stopped',
                  blocks: sub.blocks.map((blk) =>
                    blk.type === 'thinking' ? { ...blk, isStreaming: false } : blk
                  ),
                }
              : sub
          ),
        })),
      }))
    );
  };

  const handleSaveOrchestratorConfig = (config: OrchestratorProfileConfig) => {
    if (config.mainModel) {
      handleSelectModel(config.mainModel);
    }
    setReasoningEffort(config.mainEffort);
    updatePreferences({ autoRouterEnabled: config.autoRouterEnabled });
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

        {/* File Download / Context Compaction Toast */}
        {downloadToast && (
          <div className="fixed top-3 left-1/2 -translate-x-1/2 z-50 max-w-[calc(100vw-24px)] pointer-events-none animate-toast">
            <div className="oc-liquid-pill flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium text-emerald-300 shadow-2xl">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              <span className="truncate">{downloadToast}</span>
            </div>
          </div>
        )}

        {/* Main Viewport with Auto-Hide Liquid Glass Header */}
        <div className="relative flex flex-1 min-h-0 flex-col">
          {/* Auto-Hide Header Bar: Strictly 3 clean elements (☰ + Active Name | ⊞ Araçlar) */}
          <header
            className={`absolute top-0 left-0 right-0 z-30 flex h-12 items-center justify-between gap-2 px-3 sm:px-4 will-change-transform ${
              activeSession ? 'oc-liquid-header' : ''
            }`}
            style={{
              backgroundColor: activeSession ? undefined : 'transparent',
              borderBottom: activeSession ? undefined : '1px solid transparent',
              transform: headerHidden && activeSession ? 'translate3d(0, -100%, 0)' : 'none',
              transition: 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)',
            }}
          >
            {/* Left: ☰ + Interactive Breadcrumb (A workspace / session / sub-agent) */}
            <div className="flex items-center gap-1 min-w-0 flex-1 overflow-hidden">
              <button
                type="button"
                onClick={() => {
                  if (window.innerWidth < 768) {
                    setSidebarMobileOpen(true);
                  } else if (preferences.layoutStyle === 'tabs') {
                    updatePreferences({ layoutStyle: 'sidebar' });
                    setSidebarDesktopOpen(true);
                  } else {
                    setSidebarDesktopOpen((v) => !v);
                  }
                }}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#A1A1AA] hover:bg-white/[0.06] hover:text-[#E4E4E7] transition-colors"
                aria-label="Sol menüyü aç"
              >
                <Menu className="h-[17px] w-[17px]" />
              </button>

              <nav aria-label="Oturum yolu" className="flex items-center gap-1 min-w-0 flex-1 overflow-hidden text-[13px]">
                <button
                  type="button"
                  onClick={() => {
                    setIsFirstLaunchFolderPrompt(false);
                    setFolderModalOpen(true);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[#A1A1AA] hover:bg-white/[0.05] hover:text-[#E4E4E7] transition-colors min-w-0 overflow-hidden ${
                    activeSession ? 'max-w-[110px] sm:max-w-[165px] shrink' : 'flex-1'
                  }`}
                  title="Çalışma klasörünü değiştir"
                >
                  <span className="flex h-4.5 w-4.5 items-center justify-center rounded bg-[#27272A] font-mono text-[10px] font-semibold text-[#E4E4E7] shrink-0">
                    {activeWorkspaceInitial}
                  </span>
                  <span className={`truncate ${!activeSession ? 'font-medium text-[#E4E4E7]' : ''}`}>
                    {activeWorkspaceLabel}
                  </span>
                </button>

                {activeSession && (
                  <>
                    <span className="text-[#52525B] shrink-0" aria-hidden="true">/</span>
                    <button
                      type="button"
                      onClick={() => {
                        if (inspectedSubAgent) handleCloseSubAgentView();
                      }}
                      className={`flex-1 min-w-0 truncate rounded-md px-1.5 py-1 text-left transition-colors ${
                        inspectedSubAgent
                          ? 'text-[#A1A1AA] hover:bg-white/[0.05] hover:text-[#E4E4E7] cursor-pointer sm:max-w-[180px]'
                          : 'font-medium text-[#E4E4E7] cursor-default'
                      }`}
                      title={activeSession.title}
                    >
                      {activeSession.title}
                    </button>
                  </>
                )}

                {activeSession && inspectedSubAgent && (
                  <>
                    <span className="text-[#52525B] shrink-0 hidden sm:inline" aria-hidden="true">/</span>
                    <span
                      className="hidden sm:inline truncate font-medium text-[#E4E4E7] max-w-[260px]"
                      title={inspectedSubAgent.taskTitle}
                    >
                      {inspectedSubAgent.taskTitle}
                    </span>
                  </>
                )}
              </nav>
            </div>

            {/* Right: Live Circular SVG Token Progress Ring (opens Bağlam Panel) + ⊞ Araçlar */}
            <div className="relative flex items-center gap-1.5 sm:gap-2 shrink-0">
              {(() => {
                const pct = Math.max(0, Math.min(100, liveContext.usagePercent));
                const usedTokens = liveContext.usedTokens;
                const r = 7;
                const circ = 2 * Math.PI * r;
                const dashOffset = circ - (pct / 100) * circ;
                const ringColor =
                  pct >= 85 ? '#F87171' : pct >= 65 ? '#F59E0B' : pct >= 40 ? '#E4E4E7' : '#A1A1AA';

                return (
                  <button
                    type="button"
                    onClick={() => {
                      setContextPanelOpen((v) => !v);
                      setToolsMenuOpen(false);
                    }}
                    aria-expanded={contextPanelOpen}
                    aria-label="Bağlam analiz panelini aç"
                    className="oc-liquid-pill oc-specular-tap flex h-8 items-center gap-1.5 rounded-full border px-2 sm:px-2.5 text-[11.5px] font-mono text-[#E4E4E7] hover:bg-white/[0.08] transition-colors whitespace-nowrap tabular-nums shrink-0"
                    title={`${Math.round(pct)}% · ${formatContextCompact(usedTokens)} / ${formatContextCompact(liveContext.modelMaxTokens)} token`}
                  >
                    <svg className="h-[18px] w-[18px] -rotate-90 shrink-0" viewBox="0 0 18 18" aria-hidden="true">
                      <circle cx="9" cy="9" r={r} fill="none" stroke="#222226" strokeWidth="2" />
                      <circle
                        cx="9"
                        cy="9"
                        r={r}
                        fill="none"
                        stroke={ringColor}
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeDasharray={circ}
                        strokeDashoffset={dashOffset}
                        style={{ transition: 'stroke-dashoffset 220ms cubic-bezier(0.16, 1, 0.3, 1)' }}
                      />
                    </svg>
                    <span className="hidden sm:inline">{formatContextCompact(usedTokens)}</span>
                    <span className="sm:hidden">{pct < 1 && pct > 0 ? `${pct}%` : `${Math.round(pct)}%`}</span>
                  </button>
                );
              })()}

              <button
                type="button"
                onClick={() => {
                  setToolsMenuOpen((v) => !v);
                  setContextPanelOpen(false);
                }}
                aria-expanded={toolsMenuOpen}
                aria-label="Araçlar menüsü"
                className="oc-liquid-pill oc-specular-tap flex h-8 items-center gap-1.5 rounded-full border px-2.5 sm:px-3 text-[12px] font-medium text-[#E4E4E7] hover:bg-white/[0.08] transition-colors whitespace-nowrap shrink-0"
              >
                <LayoutGrid className="h-3.5 w-3.5 text-[#A1A1AA] shrink-0" />
                <span>Araçlar</span>
              </button>
            </div>
          </header>

          {/* Tools Popover placed outside transformed <header> so mobile position: fixed aligns cleanly inside viewport */}
          <AnimatedPopover
            isOpen={toolsMenuOpen}
            onClose={() => setToolsMenuOpen(false)}
            role="menu"
            ariaLabel="Araçlar"
            originClassName="origin-top md:origin-top-right"
            className="oc-liquid-glass fixed left-3 right-3 top-[60px] w-auto max-w-[calc(100vw-24px)] md:absolute md:left-auto md:right-3 md:top-[56px] md:w-[308px] rounded-[16px] border p-2.5"
          >
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setToolsMenuOpen(false);
                  handleOpenOrchestratorStudio();
                }}
                className="flex w-full min-w-0 flex-col items-start gap-1.5 rounded-xl border border-white/[0.06] bg-white/[0.03] p-3 text-left hover:bg-white/[0.08] transition-colors"
              >
                <Bot className="h-4 w-4 text-violet-400 shrink-0" />
                <span className="text-[12px] font-medium text-zinc-100 leading-tight break-words">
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
                className="flex w-full min-w-0 flex-col items-start gap-1.5 rounded-xl border border-white/[0.06] bg-white/[0.03] p-3 text-left hover:bg-white/[0.08] transition-colors"
              >
                <Terminal className="h-4 w-4 text-emerald-400 shrink-0" />
                <span className="text-[12px] font-medium text-zinc-100 leading-tight break-words">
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
                className="flex w-full min-w-0 flex-col items-start gap-1.5 rounded-xl border border-white/[0.06] bg-white/[0.03] p-3 text-left hover:bg-white/[0.08] transition-colors"
              >
                <FileCode2 className="h-4 w-4 text-sky-400 shrink-0" />
                <span className="text-[12px] font-medium text-zinc-100 leading-tight break-words">
                  Kod Farkları (Diff)
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setToolsMenuOpen(false);
                  setLivePreviewOpen(true);
                }}
                className="flex w-full min-w-0 flex-col items-start gap-1.5 rounded-xl border border-white/[0.06] bg-white/[0.03] p-3 text-left hover:bg-white/[0.08] transition-colors"
              >
                <Globe className="h-4 w-4 text-sky-400 shrink-0" />
                <span className="text-[12px] font-medium text-zinc-100 leading-tight break-words">
                  Canlı Önizleme
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setToolsMenuOpen(false);
                  setUsbModalOpen(true);
                }}
                className="flex w-full min-w-0 flex-col items-start gap-1.5 rounded-xl border border-white/[0.06] bg-white/[0.03] p-3 text-left hover:bg-white/[0.08] transition-colors"
              >
                <Usb className="h-4 w-4 text-cyan-400 shrink-0" />
                <span className="text-[12px] font-medium text-zinc-100 leading-tight break-words">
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
                className="flex w-full min-w-0 flex-col items-start gap-1.5 rounded-xl border border-white/[0.06] bg-white/[0.03] p-3 text-left hover:bg-white/[0.08] transition-colors"
              >
                <Puzzle className="h-4 w-4 text-amber-400 shrink-0" />
                <span className="text-[12px] font-medium text-zinc-100 leading-tight break-words">
                  GitHub & Eklentiler
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setToolsMenuOpen(false);
                  setOpenSkillsSheetSignal((n) => n + 1);
                }}
                className="flex w-full min-w-0 flex-col items-start gap-1.5 rounded-xl border border-white/[0.06] bg-white/[0.03] p-3 text-left hover:bg-white/[0.08] transition-colors"
              >
                <Sparkles className="h-4 w-4 text-pink-400 shrink-0" />
                <span className="text-[12px] font-medium text-zinc-100 leading-tight break-words">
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
          </AnimatedPopover>

          {/* Main Viewport: Welcome Empty State OR Active Session Stream */}
          {!activeSession ? (
            <main className="flex flex-1 flex-col items-center overflow-y-auto pt-14 pb-8 sm:pb-12">
              <div className="my-auto flex w-full flex-col items-center">
                <div className="mb-7 flex flex-col items-center">
                  <OpenCodeLogo size="lg" />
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
                  workspaceName={activeWorkspaceLabel}
                  workspacePath={activeWorkspacePath}
                  onSelectWorkspace={() => {
                    setIsFirstLaunchFolderPrompt(false);
                    setFolderModalOpen(true);
                  }}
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
                onWheel={handleStreamWheel}
                onTouchMove={handleStreamTouchMove}
                className="flex-1 overflow-y-auto pt-12 pb-40"
              >
                <SessionStream
                  messages={activeSession.messages}
                  inspectedSubAgent={inspectedSubAgent}
                  isExitingSubAgent={isExitingSubAgent}
                  onInspectSubAgent={(subId) => setInspectedSubAgentId(subId)}
                  onOpenProvidersSettings={openProvidersSettings}
                  models={models}
                  onResolveModelSwitch={handleResolveModelSwitch}
                  onResolvePermission={handleResolvePermission}
                  onChangeSubAgentConfig={handleChangeSubAgentConfig}
                  subAgents={activeSubAgents}
                  onStopSubAgent={handleStopSubAgent}
                  compactMode={preferences.compactMode}
                  showTimestamps={preferences.showTimestamps}
                  codeModeTimeline={preferences.experimentalCodeModeTimeline}
                  files={virtualFiles}
                  onOpenFile={(path) => setQuickFileViewerPath(path)}
                  onNotifyDownload={showDownloadToast}
                />
              </main>

              <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20">
                <div className="pointer-events-auto">
              {inspectedSubAgent ? (
                <div
                  className="oc-liquid-glass mx-auto mb-3 w-[min(820px,calc(100%-24px))] rounded-[16px] border px-3.5 sm:px-4 py-2.5"
                >
                  <div className="mx-auto flex w-full max-w-[820px] items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0 font-mono text-[11.5px] text-[#A1A1AA]">
                      {inspectedSubAgent.status === 'running' ? (
                        <>
                          <Zap className="h-3.5 w-3.5 text-amber-400 animate-pulse shrink-0" />
                          <span className="text-[#E4E4E7] shrink-0">Çalışıyor</span>
                        </>
                      ) : inspectedSubAgent.status === 'stopped' ? (
                        <>
                          <AlertCircle className="h-3.5 w-3.5 text-[#F87171] shrink-0" />
                          <span className="text-[#F87171] shrink-0">Durduruldu</span>
                        </>
                      ) : inspectedSubAgent.status === 'error' ? (
                        <>
                          <AlertCircle className="h-3.5 w-3.5 text-[#F87171] shrink-0" />
                          <span className="text-[#F87171] shrink-0">Hata</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5 text-[#22C55E] shrink-0" />
                          <span className="text-[#22C55E] shrink-0">Tamamlandı</span>
                        </>
                      )}
                      <span className="text-[#52525B] shrink-0">·</span>
                      <span className="tabular-nums text-[#E4E4E7] shrink-0">
                        {(() => {
                          const totalSec =
                            inspectedSubAgent.status === 'running'
                              ? subAgentTicker
                              : inspectedSubAgent.durationSec || 0;
                          const m = Math.floor(totalSec / 60);
                          const s = totalSec % 60;
                          return m > 0 ? `${m}m ${String(s).padStart(2, '0')}s` : `${s}s`;
                        })()}
                      </span>
                      <span className="text-[#52525B] shrink-0">·</span>
                      <span className="text-[#E4E4E7] shrink-0">{inspectedSubAgent.agentName}</span>
                      <span className="hidden sm:inline text-[#52525B] shrink-0">·</span>
                      <span className="hidden sm:inline truncate text-[#71717A]">
                        {inspectedSubAgent.providerName} · {inspectedSubAgent.modelName}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={handleCloseSubAgentView}
                      className="inline-flex items-center gap-2 rounded-lg border border-[#27272A] bg-[#1C1C1F] px-3 py-1.5 text-[12px] font-medium text-[#E4E4E7] hover:bg-white/[0.12] transition-colors whitespace-nowrap shrink-0"
                    >
                      <span>Ana oturuma dön</span>
                      <kbd className="hidden sm:inline rounded border border-[#3F3F46] bg-[#09090B] px-1.5 py-0.5 font-mono text-[10px] font-normal text-[#A1A1AA]">
                        ESC
                      </kbd>
                    </button>
                  </div>
                </div>
              ) : activeUserQuestions ? (
                <InteractiveQuestionWizard
                  request={activeUserQuestions}
                  onSubmit={(answers) =>
                    handleSubmitUserQuestions(activeUserQuestions.requestId, answers)
                  }
                  onDismiss={() => handleDismissUserQuestions(activeUserQuestions.requestId)}
                />
              ) : (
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
                  onClearTerminal={() => setTerminalEntries([])}
                  onStopShell={handleStopStreaming}
                  attachments={attachments}
                  onAddAttachment={(item) => setAttachments((prev) => [...prev, item])}
                  onRemoveAttachment={(id) => setAttachments((prev) => prev.filter((a) => a.id !== id))}
                  onSlashAction={handleSlashAction}
                  onOpenProvidersSettings={openProvidersSettings}
                  subAgents={activeSubAgents}
                  onInspectSubAgent={(subId) => setInspectedSubAgentId(subId)}
                  onStopSubAgent={handleStopSubAgent}
                  language={preferences.language}
                  spellCheck={preferences.spellCheck}
                  openModelSelectorSignal={openModelSelectorSignal}
                  openSkillsSheetSignal={openSkillsSheetSignal}
                  onOpenOrchestratorStudio={handleOpenOrchestratorStudio}
                  activeOrchestratorWorkerCount={activeOrchestratorWorkerCount}
                  contextUsagePercent={liveContext.usagePercent}
                  isCompactingContext={isCompactingContext}
                />
              )}
                </div>
              </div>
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
          pushUndoCheckpoint(`save · ${path}`, virtualFiles);
          setVirtualFiles((prev) => vfsWriteFile(prev, path, content).files);
          if (isDeviceFolderWritable()) {
            void writeToDeviceFolder(path, content);
          }
        }}
        onCreateFile={(path, content) => {
          pushUndoCheckpoint(`create · ${path}`, virtualFiles);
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
          pushUndoCheckpoint(`delete · ${path}`, virtualFiles);
          setVirtualFiles((prev) => {
            const next = prev.filter((f) => f.path !== path);
            setDeviceFolderState((d) => (d.connected ? { ...d, fileCount: next.length } : d));
            return next;
          });
          if (isDeviceFolderWritable()) {
            void deleteFromDeviceFolder(path);
          }
        }}
        onResetWorkspace={() => {
          pushUndoCheckpoint('reset workspace', virtualFiles);
          setVirtualFiles(INITIAL_VIRTUAL_FILES);
        }}
        terminalEntries={terminalEntries}
        onRunTerminalCommand={handleRunTerminalCmd}
        onClearTerminal={() => setTerminalEntries([])}
        executionEnvironment={preferences.executionEnvironment}
        workspacePath={workspaceInfo.path}
        onOpenLinuxWizard={() => setLinuxWizardOpen(true)}
        undoCount={undoStack.length}
        redoCount={redoStack.length}
        onUndo={handleUndo}
        onRedo={handleRedo}
        focusFilePath={workspaceFocus?.path}
        focusRequestId={workspaceFocus?.reqId}
      />

      {/* Quick Inline File & Diff Viewer Modal triggered by blue file badges */}
      <FileQuickViewerModal
        isOpen={Boolean(quickFileViewerPath)}
        filePath={quickFileViewerPath}
        files={virtualFiles}
        diffItems={sessionDiffItems}
        onClose={() => setQuickFileViewerPath(null)}
        onOpenInEditor={(path, tab) => {
          setWorkspaceFocus({ path, reqId: Date.now() });
          setWorkspaceDrawerTab(tab);
          setWorkspaceDrawerOpen(true);
        }}
        onOpenLivePreview={() => setLivePreviewOpen(true)}
        onCreateFile={(path, content) => {
          pushUndoCheckpoint(`create · ${path}`, virtualFiles);
          setVirtualFiles((prev) => {
            const next = vfsWriteFile(prev, path, content).files;
            setDeviceFolderState((d) => (d.connected ? { ...d, fileCount: next.length } : d));
            return next;
          });
          if (isDeviceFolderWritable()) {
            void writeToDeviceFolder(path, content);
          }
        }}
      />

      {/* In-App Live Web Preview Drawer */}
      <LivePreviewDrawer
        isOpen={livePreviewOpen}
        onClose={() => setLivePreviewOpen(false)}
        files={virtualFiles}
        onFixError={(errText) => {
          const fixPrompt = `Canlı Önizleme konsolunda şu hata yakalandı; ilgili dosyayı incele ve bu hatayı düzelt:\n\n\`\`\`\n${errText}\n\`\`\``;
          void handleSubmitPrompt(fixPrompt);
        }}
      />

      {/* Full Settings Modal */}
      <SettingsModal
        isOpen={settingsOpen}
        initialTab={settingsInitialTab}
        autoConnectProviderId={autoConnectProviderId}
        onClearAutoConnect={() => setAutoConnectProviderId(null)}
        onClose={() => setSettingsOpen(false)}
        preferences={preferences}
        onUpdatePreferences={updatePreferences}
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
          resetPreferences();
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

      {/* Background Tasks Overview Modal */}
      <AnimatedModal
        isOpen={backgroundModalOpen}
        onClose={() => setBackgroundModalOpen(false)}
        ariaLabel="Arka plan görevleri"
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
      </AnimatedModal>

      {/* OpenCode v2 Dynamic Bağlam (Context) Analysis Panel */}
      <ContextPanel
        isOpen={contextPanelOpen}
        onClose={() => setContextPanelOpen(false)}
        session={activeSession}
        selectedModel={selectedModel}
        files={virtualFiles}
        integrations={installedIntegrations}
        enabledExtensions={preferences.extensions}
        projectMemoryMarkdown={projectMemoryMarkdown}
        codeModeEnabled={preferences.experimentalCodeMode !== false}
        onCompactSession={() => handleSlashAction('/compact')}
      />
    </div>
  );
}
