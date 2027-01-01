import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Check,
  ChevronDown,
  ChevronRight,
  Cpu,
  FlaskConical,
  FolderGit2,
  HardDrive,
  Info,
  KeyRound,
  Keyboard,
  Palette,
  Plug,
  Plus,
  Puzzle,
  RotateCcw,
  Search,
  Server,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  AppPreferences,
  ConnectedProviderConfig,
  DensityMode,
  FontSizeScale,
  InstalledIntegration,
  ModelDefinition,
  ProviderDefinition,
  SettingsTabId,
  ShortcutActionId,
  ThemeId,
} from '../types/opencode';
import {
  DEFAULT_SHORTCUTS,
  KEYBOARD_SHORTCUTS,
  PROVIDERS_CATALOG,
  SHORTCUT_ACTION_META,
  THEME_OPTIONS,
  formatKeyboardEventToCombo,
} from '../data/providersAndModels';
import { OpenCodeLogo } from './OpenCodeLogo';
import { PluginsHub } from './PluginsHub';
import { formatNumberTr, getModelKey, isProviderConnected } from '../utils/agentLogic';
import { playNotificationChime, triggerHapticFeedback } from '../utils/feedbackNotifier';
import { AnimatedModal, AnimatedOverlay, AnimatedPopover } from './MotionSystem';

interface SettingsModalProps {
  isOpen: boolean;
  initialTab: SettingsTabId;
  autoConnectProviderId?: string | null;
  onClearAutoConnect?: () => void;
  onClose: () => void;
  preferences: AppPreferences;
  onUpdatePreferences: (patch: Partial<AppPreferences>) => void;
  connectedProviders: Record<string, ConnectedProviderConfig>;
  onSaveProviderConfig: (config: ConnectedProviderConfig) => void;
  onDisconnectProvider: (providerId: string) => void;
  onSyncProviderModels?: (providerId: string) => Promise<number>;
  models: ModelDefinition[];
  onToggleModel: (modelKey: string) => void;
  onAddCustomModel: (model: ModelDefinition) => void;
  workspaceName: string;
  workspacePath: string;
  onUpdateWorkspace: (name: string, path: string) => void;
  onResetVirtualFiles: () => void;
  onResetAllData: () => void;
  integrations?: InstalledIntegration[];
  onChangeIntegrations?: (next: InstalledIntegration[]) => void;
  projectMemoryMarkdown?: string;
  onChangeProjectMemory?: (next: string) => void;
}

const SwitchToggle: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}> = ({ checked, onChange, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
      checked ? 'bg-violet-500' : 'bg-zinc-700'
    }`}
  >
    <span
      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
        checked ? 'translate-x-4.5' : 'translate-x-1'
      }`}
    />
  </button>
);

const SETTINGS_MODEL_ROW_H = 64;
const SETTINGS_MODEL_OVERSCAN = 6;

const VirtualizedSettingsModelRow = React.memo<{
  model: ModelDefinition;
  modelKey: string;
  isEn: boolean;
  onToggle: (key: string, model: ModelDefinition) => void;
}>(({ model, modelKey, isEn, onToggle }) => (
  <div
    className="flex items-center justify-between gap-3 sm:gap-4 px-4 border-b"
    style={{ height: `${SETTINGS_MODEL_ROW_H}px`, borderColor: 'var(--oc-border)' }}
  >
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-2 min-w-0">
        <span className="text-[13px] font-medium text-zinc-100 truncate">{model.name}</span>
        {model.isFree && (
          <span className="text-[11px] text-emerald-400 shrink-0 whitespace-nowrap">
            {isEn ? 'Free' : 'Ücretsiz'}
          </span>
        )}
      </div>
      <div className="font-mono text-[11px] text-zinc-500 truncate">
        {model.providerName} · {model.id} · {formatNumberTr(model.contextWindow)} {isEn ? 'context' : 'bağlam'}
      </div>
    </div>
    <SwitchToggle
      checked={model.enabled}
      onChange={() => onToggle(modelKey, model)}
      label={`${model.name} etkinleştir`}
    />
  </div>
));

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  initialTab,
  autoConnectProviderId,
  onClearAutoConnect,
  onClose,
  preferences,
  onUpdatePreferences,
  connectedProviders,
  onSaveProviderConfig,
  onDisconnectProvider,
  onSyncProviderModels,
  models,
  onToggleModel,
  onAddCustomModel,
  workspaceName,
  workspacePath,
  onUpdateWorkspace,
  onResetVirtualFiles,
  onResetAllData,
  integrations = [],
  onChangeIntegrations,
  projectMemoryMarkdown = '',
  onChangeProjectMemory,
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTabId>(initialTab);
  const [navSearch, setNavSearch] = useState('');
  const [providerSearch, setProviderSearch] = useState('');
  const [showAllProvidersModal, setShowAllProvidersModal] = useState(false);
  const [connectTarget, setConnectTarget] = useState<ProviderDefinition | null>(null);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [baseUrlInput, setBaseUrlInput] = useState('');
  const [connectError, setConnectError] = useState<string | null>(null);
  const [actionToast, setActionToast] = useState<string | null>(null);
  const [syncingProviderId, setSyncingProviderId] = useState<string | null>(null);
  const [syncFeedback, setSyncFeedback] = useState<string | null>(null);
  const [customModelOpen, setCustomModelOpen] = useState(false);
  const [cmId, setCmId] = useState('');
  const [cmName, setCmName] = useState('');
  const [cmProviderId, setCmProviderId] = useState('openai');
  const [cmContext, setCmContext] = useState('131072');
  const [cmReasoning, setCmReasoning] = useState(true);
  const [cmTools, setCmTools] = useState(true);
  const [cmFree, setCmFree] = useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [themeOpenUpward, setThemeOpenUpward] = useState(false);
  const [themeQuery, setThemeQuery] = useState('');
  const [modelSearch, setModelSearch] = useState('');
  const [modelProviderFilter, setModelProviderFilter] = useState<string>('popular');
  const [modelScrollTop, setModelScrollTop] = useState(0);
  const [modelViewportH, setModelViewportH] = useState(440);
  const modelViewportRef = useRef<HTMLDivElement>(null);
  const modelScrollRafRef = useRef<number | null>(null);
  const [shortcutSearch, setShortcutSearch] = useState('');
  const [editingShortcutId, setEditingShortcutId] = useState<ShortcutActionId | null>(null);
  const [bridgeTestResult, setBridgeTestResult] = useState<string | null>(null);
  const [wsNameDraft, setWsNameDraft] = useState(workspaceName);
  const [wsPathDraft, setWsPathDraft] = useState(workspacePath);

  const POPULAR_PROVIDER_IDS = useMemo(
    () =>
      new Set([
        'nvidia',
        'gemini',
        'openrouter',
        'openai',
        'anthropic',
        'opencode',
        'opencode-go',
        'deepseek',
        'groq',
        'xai',
        'mistral',
        'ollama',
      ]),
    []
  );

  const showToast = (msg: string) => {
    setActionToast(msg);
    setTimeout(() => {
      setActionToast((prev) => (prev === msg ? null : prev));
    }, 2600);
  };

  React.useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setThemeMenuOpen(false);
      setEditingShortcutId(null);
    }
  }, [isOpen, initialTab]);

  React.useEffect(() => {
    if (!editingShortcutId) return;
    const onCaptureKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape' && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
        setEditingShortcutId(null);
        return;
      }
      const combo = formatKeyboardEventToCombo(e);
      if (!combo) return;
      onUpdatePreferences({
        shortcuts: {
          ...(preferences.shortcuts ?? DEFAULT_SHORTCUTS),
          [editingShortcutId]: combo,
        },
      });
      setEditingShortcutId(null);
      showToast(
        preferences.language === 'en'
          ? `Shortcut updated: ${combo}`
          : `Kısayol güncellendi: ${combo}`
      );
    };
    window.addEventListener('keydown', onCaptureKey, { capture: true });
    return () => window.removeEventListener('keydown', onCaptureKey, { capture: true });
  }, [editingShortcutId, preferences.shortcuts, preferences.language, onUpdatePreferences]);

  React.useEffect(() => {
    if (isOpen && autoConnectProviderId) {
      const target = PROVIDERS_CATALOG.find((p) => p.id === autoConnectProviderId);
      if (target) {
        const existing = connectedProviders[target.id];
        setConnectTarget(target);
        setApiKeyInput(existing?.apiKey ?? '');
        setBaseUrlInput(existing?.baseUrl ?? target.defaultBaseUrl);
        setConnectError(null);
      }
      onClearAutoConnect?.();
    }
  }, [isOpen, autoConnectProviderId]);

  React.useEffect(() => {
    setWsNameDraft(workspaceName);
    setWsPathDraft(workspacePath);
  }, [workspaceName, workspacePath]);

  const isEn = preferences.language === 'en';
  const navItems: Array<{ id: SettingsTabId; label: string; group: 'general' | 'core'; icon: React.ReactNode }> = [
    { id: 'preferences', label: isEn ? 'Preferences' : 'Tercihler', group: 'general', icon: <SlidersHorizontal className="h-3.5 w-3.5" /> },
    { id: 'appearance', label: isEn ? 'Appearance' : 'Görünüm', group: 'general', icon: <Palette className="h-3.5 w-3.5" /> },
    { id: 'notifications', label: isEn ? 'Notifications' : 'Bildirimler', group: 'general', icon: <Bell className="h-3.5 w-3.5" /> },
    { id: 'shortcuts', label: isEn ? 'Shortcuts' : 'Kısayollar', group: 'general', icon: <Keyboard className="h-3.5 w-3.5" /> },
    { id: 'providers', label: isEn ? 'Providers' : 'Sağlayıcılar', group: 'core', icon: <Plug className="h-3.5 w-3.5" /> },
    { id: 'models', label: isEn ? 'Models' : 'Modeller', group: 'core', icon: <Cpu className="h-3.5 w-3.5" /> },
    { id: 'extensions', label: isEn ? 'Extensions' : 'Uzantılar', group: 'core', icon: <Puzzle className="h-3.5 w-3.5" /> },
    { id: 'projects', label: isEn ? 'Projects' : 'Projeler', group: 'core', icon: <FolderGit2 className="h-3.5 w-3.5" /> },
    { id: 'workspaces', label: isEn ? 'Workspaces' : 'Çalışma alanları', group: 'core', icon: <HardDrive className="h-3.5 w-3.5" /> },
    { id: 'server', label: isEn ? 'Server' : 'Sunucu', group: 'core', icon: <Server className="h-3.5 w-3.5" /> },
    { id: 'experimental', label: isEn ? 'Experimental' : 'Deneysel', group: 'core', icon: <FlaskConical className="h-3.5 w-3.5" /> },
    { id: 'about', label: isEn ? 'About' : 'Hakkında', group: 'core', icon: <Info className="h-3.5 w-3.5" /> },
  ];

  const filteredNavItems = useMemo(() => {
    const q = navSearch.trim().toLowerCase();
    if (!q) return navItems;
    return navItems.filter((item) => item.label.toLowerCase().includes(q));
  }, [navSearch, isEn]);

  const connectedList = useMemo(() => {
    return Object.values(connectedProviders)
      .filter((cfg) => Boolean(cfg?.apiKey?.trim()))
      .map((cfg) => ({
        cfg,
        def: PROVIDERS_CATALOG.find((p) => p.id === cfg.providerId),
      }))
      .filter((x) => Boolean(x.def));
  }, [connectedProviders]);

  const titleModelOptions = useMemo(() => {
    const selectedKey = preferences.titleModelId;
    const priority = models.filter(
      (m) =>
        m.isCustom ||
        isProviderConnected(connectedProviders, m.providerId) ||
        POPULAR_PROVIDER_IDS.has(m.providerId) ||
        getModelKey(m) === selectedKey
    );
    return priority.slice(0, 60);
  }, [models, connectedProviders, POPULAR_PROVIDER_IDS, preferences.titleModelId]);

  const filteredModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    return models.filter((m) => {
      if (modelProviderFilter === 'connected') {
        if (!isProviderConnected(connectedProviders, m.providerId)) return false;
      } else if (modelProviderFilter === 'popular') {
        if (
          !q &&
          !m.isCustom &&
          !isProviderConnected(connectedProviders, m.providerId) &&
          !POPULAR_PROVIDER_IDS.has(m.providerId)
        ) {
          return false;
        }
      } else if (modelProviderFilter !== 'all') {
        if (m.providerId !== modelProviderFilter) return false;
      }
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q) ||
        m.providerName.toLowerCase().includes(q) ||
        m.providerId.toLowerCase().includes(q)
      );
    });
  }, [models, modelSearch, modelProviderFilter, connectedProviders, POPULAR_PROVIDER_IDS]);

  const resetModelScroll = useCallback(() => {
    setModelScrollTop(0);
    if (modelViewportRef.current) {
      modelViewportRef.current.scrollTop = 0;
    }
  }, []);

  useEffect(() => {
    return () => {
      if (modelScrollRafRef.current !== null) {
        window.cancelAnimationFrame(modelScrollRafRef.current);
      }
    };
  }, []);

  const totalModelHeight = filteredModels.length * SETTINGS_MODEL_ROW_H;
  const modelStartIdx = Math.max(
    0,
    Math.floor(modelScrollTop / SETTINGS_MODEL_ROW_H) - SETTINGS_MODEL_OVERSCAN
  );
  const modelEndIdx = Math.min(
    filteredModels.length,
    modelStartIdx + Math.ceil(modelViewportH / SETTINGS_MODEL_ROW_H) + SETTINGS_MODEL_OVERSCAN * 2
  );
  const virtualizedModels = useMemo(
    () => filteredModels.slice(modelStartIdx, modelEndIdx),
    [filteredModels, modelStartIdx, modelEndIdx]
  );

  const handleModelsScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const nextTop = e.currentTarget.scrollTop;
    const nextH = e.currentTarget.clientHeight || 440;
    if (modelScrollRafRef.current !== null) return;
    modelScrollRafRef.current = window.requestAnimationFrame(() => {
      modelScrollRafRef.current = null;
      setModelScrollTop(nextTop);
      setModelViewportH(nextH);
    });
  };

  const handleToggleVirtualizedModel = useCallback(
    (key: string, model: ModelDefinition) => {
      onToggleModel(key);
      showToast(
        `${model.name} ${model.enabled ? (isEn ? 'disabled' : 'devre dışı bırakıldı') : isEn ? 'enabled' : 'etkinleştirildi'}.`
      );
    },
    [onToggleModel, isEn]
  );

  const filteredAllProviders = useMemo(() => {
    const q = providerSearch.trim().toLowerCase();
    if (!q) return PROVIDERS_CATALOG;
    return PROVIDERS_CATALOG.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q)
    );
  }, [providerSearch]);

  const openConnectDialog = (provider: ProviderDefinition) => {
    const existing = connectedProviders[provider.id];
    setConnectTarget(provider);
    setApiKeyInput(existing?.apiKey ?? '');
    setBaseUrlInput(existing?.baseUrl ?? provider.defaultBaseUrl);
    setConnectError(null);
  };

  const handleSaveConnect = (e: React.FormEvent) => {
    e.preventDefault();
    if (!connectTarget) return;
    if (!apiKeyInput.trim() && connectTarget.id !== 'ollama') {
      setConnectError('Lütfen geçerli bir API anahtarı girin.');
      return;
    }
    const providerName = connectTarget.name;
    onSaveProviderConfig({
      providerId: connectTarget.id,
      apiKey: apiKeyInput.trim() || 'ollama-local',
      baseUrl: baseUrlInput.trim() || connectTarget.defaultBaseUrl,
      connectedAt: Date.now(),
    });
    setConnectTarget(null);
    setConnectError(null);
    showToast(`${providerName} bağlandı.`);
  };

  const handleCreateCustomModel = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cmId.trim()) return;
    const provider = PROVIDERS_CATALOG.find((p) => p.id === cmProviderId) ?? PROVIDERS_CATALOG[0];
    const displayName = cmName.trim() || cmId.trim();
    onAddCustomModel({
      id: cmId.trim(),
      name: displayName,
      providerId: provider.id,
      providerName: provider.name,
      contextWindow: Math.max(4096, parseInt(cmContext, 10) || 131072),
      isFree: cmFree,
      enabled: true,
      isCustom: true,
      capabilities: {
        text: true,
        pdf: false,
        image: false,
        audio: false,
        video: false,
        reasoning: cmReasoning,
        tools: cmTools,
      },
    });
    setCustomModelOpen(false);
    setCmId('');
    setCmName('');
    showToast(`${displayName} eklendi ve seçildi.`);
  };

  const testBuiltinServer = async () => {
    setBridgeTestResult('Dahili Linux sunucusu kontrol ediliyor...');
    try {
      const res = await fetch('/api/health');
      if (res.ok) {
        const data = (await res.json()) as {
          osName?: string;
          pythonVersion?: string;
          nodeVersion?: string;
          ubuntuInstalled?: boolean;
          ubuntuVersion?: string;
        };
        const uInfo = data.ubuntuInstalled ? ` | ${data.ubuntuVersion} kurulu` : ' | Ubuntu isteğe bağlı indirilebilir';
        setBridgeTestResult(
          `Bağlantı başarılı (Termux gerekmez): ${data.osName || 'Linux'} · ${data.pythonVersion || 'Python'} · Node ${data.nodeVersion || ''}${uInfo}`
        );
      } else {
        setBridgeTestResult(`Dahili sunucu yanıt verdi (HTTP ${res.status}).`);
      }
    } catch {
      setBridgeTestResult('Dahili sunucuya ulaşılamadı.');
    }
  };

  const testLocalBridge = async () => {
    setBridgeTestResult('Yerel Termux / PC köprüsü test ediliyor...');
    try {
      const res = await fetch(`${preferences.localBridgeUrl.replace(/\/$/, '')}/health`);
      if (res.ok) {
        setBridgeTestResult('Bağlantı başarılı: Yerel OpenCode/Termux köprüsü aktif.');
      } else {
        setBridgeTestResult(`Köprü yanıt verdi (HTTP ${res.status}).`);
      }
    } catch {
      setBridgeTestResult(
        `Bağlanılamadı: ${preferences.localBridgeUrl} adresinde çalışan bir Termux/yerel köprü yok. Python veya Ubuntu çalıştırmak için Termux kurmanız GEREKMEZ — üstteki "Dahili Sunucu (Python & Ubuntu)" modunu kullanabilirsiniz. Termux sadece kendi telefonunuzdaki yerel dosyalara erişmek istediğinizde gerekir.`
      );
    }
  };

  return (
    <AnimatedOverlay
      isOpen={isOpen}
      onClose={onClose}
      ariaLabel="Ayarlar"
      className="flex flex-col md:flex-row"
      style={{ backgroundColor: 'var(--oc-bg-canvas)', color: 'var(--oc-text-primary)' }}
    >
      {/* Left Settings Sidebar (Desktop) & Top Horizontal Tabs (Mobile) */}
      <aside
        className="flex w-full md:w-[250px] shrink-0 flex-col border-b md:border-b-0 md:border-r"
        style={{ backgroundColor: 'var(--oc-bg-sidebar)', borderColor: 'var(--oc-border)' }}
      >
        <div className="flex items-center justify-between px-3 pt-3 pb-2">
          <button
            type="button"
            onClick={onClose}
            className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px] font-medium text-zinc-300 hover:bg-white/[0.05] hover:text-white transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{preferences.language === 'en' ? 'Back to app' : 'Uygulamaya dön'}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="md:hidden rounded-md p-1.5 text-zinc-400 hover:bg-white/[0.05]"
            aria-label="Ayarları kapat"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="hidden md:block px-3 pb-2">
          <div
            className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5"
            style={{ backgroundColor: 'var(--oc-bg-input)', borderColor: 'var(--oc-border)' }}
          >
            <Search className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
            <input
              type="text"
              value={navSearch}
              onChange={(e) => setNavSearch(e.target.value)}
              placeholder={preferences.language === 'en' ? 'Search' : 'Ara'}
              aria-label="Ayarlarda ara"
              className="w-full bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 outline-none"
            />
          </div>
        </div>

        {/* Mobile horizontal scrollable tab strip with animated active underline */}
        <nav className="flex md:hidden items-center gap-1.5 overflow-x-auto whitespace-nowrap px-3 pb-2.5" aria-label="Ayar sekmeleri">
          {navItems.map((item) => {
            const isTabActive = activeTab === item.id;
            return (
              <button
                key={`mob-${item.id}`}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs whitespace-nowrap shrink-0 transition-colors ${
                  isTabActive
                    ? 'bg-white/[0.1] font-medium text-zinc-100'
                    : 'text-zinc-400 hover:bg-white/[0.04]'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-x-2 -bottom-0.5 h-[2px] rounded-full bg-violet-400 transition-all duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    isTabActive ? 'opacity-100 scale-x-100' : 'opacity-0 scale-x-0'
                  }`}
                />
              </button>
            );
          })}
        </nav>

        {/* Desktop vertical navigation */}
        <nav className="hidden md:block flex-1 overflow-y-auto px-2.5 pb-4 space-y-4">
          <div>
            <div className="px-2.5 py-1 text-[11px] font-medium text-zinc-500">{isEn ? 'General' : 'Genel'}</div>
            <div className="space-y-0.5">
              {filteredNavItems
                .filter((i) => i.group === 'general')
                .map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] transition-colors ${
                      activeTab === item.id
                        ? 'bg-white/[0.08] font-medium text-zinc-100'
                        : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
                    }`}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                ))}
            </div>
          </div>

          <div className="border-t pt-2 space-y-0.5" style={{ borderColor: 'var(--oc-border)' }}>
            {filteredNavItems
              .filter((i) => i.group === 'core')
              .map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] transition-colors ${
                    activeTab === item.id
                      ? 'bg-white/[0.08] font-medium text-zinc-100'
                      : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
          </div>
        </nav>
      </aside>

      {/* Right Settings Content Pane */}
      <main className="flex-1 w-full min-w-0 overflow-y-auto overflow-x-hidden p-4 sm:p-6">
        <div key={activeTab} className="w-full min-w-0 max-w-full space-y-6 sm:space-y-8 animate-tab-content">
          {/* PREFERENCES TAB */}
          {activeTab === 'preferences' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-semibold text-zinc-100">{isEn ? 'Preferences' : 'Tercihler'}</h2>
                <p className="mt-1 text-[13px] text-zinc-500">
                  {isEn
                    ? 'Customize layout, language and default behavior'
                    : 'Tercihler, konumu ve varsayılan davranışı özelleştirin'}
                </p>
              </div>

              <div
                className="divide-y rounded-xl border"
                style={{ borderColor: 'var(--oc-border)', backgroundColor: 'var(--oc-bg-elevated)' }}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-medium text-zinc-100">
                      {isEn ? 'Model Router & Orchestrator: Model Switch Mode' : 'Model Router & Orkestratör: Model Değişim Modu'}
                    </div>
                    <div className="mt-0.5 text-xs text-zinc-500 leading-relaxed">
                      {isEn
                        ? 'Ask before upgrading a sub-agent model or switch automatically'
                        : 'Orkestratör alt ajan modelini değiştirmek istediğinde onay iste veya otomatik geç'}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:inline-flex w-full sm:w-auto items-center gap-1 rounded-lg border p-0.5 shrink-0" style={{ borderColor: 'var(--oc-border)' }}>
                    {([
                      { id: 'ask' as const, label: isEn ? 'Ask First' : 'Kullanıcı Onayıyla' },
                      { id: 'auto' as const, label: isEn ? 'Auto' : 'Otomatik (Serbest)' },
                    ]).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          onUpdatePreferences({ modelSwitchMode: opt.id });
                          showToast(
                            isEn
                              ? `Model switch mode: ${opt.label}`
                              : `Model değişim modu: ${opt.label}`
                          );
                        }}
                        className={`rounded-md px-2.5 py-1.5 sm:py-1 text-center text-xs font-medium transition-colors whitespace-nowrap truncate ${
                          (preferences.modelSwitchMode ?? 'ask') === opt.id
                            ? 'bg-violet-500/25 text-violet-200'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 sm:gap-4 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-medium text-zinc-100">
                      {isEn ? 'Auto Router (Smart Model Routing)' : 'Auto Router (Akıllı Model Yönlendirici)'}
                    </div>
                    <div className="mt-0.5 text-xs text-zinc-500 leading-relaxed">
                      {isEn
                        ? 'Automatically route tasks to optimal models; disable to always keep your selected model'
                        : 'Görev zorluğuna göre uygun model öner/değiştir; kapatılırsa seçili modelin asla değiştirilmez'}
                    </div>
                  </div>
                  <SwitchToggle
                    checked={preferences.autoRouterEnabled !== false}
                    onChange={(val) => {
                      onUpdatePreferences({ autoRouterEnabled: val });
                      showToast(
                        isEn
                          ? `Auto Router ${val ? 'enabled' : 'disabled'}.`
                          : `Auto Router ${val ? 'açıldı' : 'kapatıldı'}.`
                      );
                    }}
                    label={isEn ? 'Auto Router' : 'Auto Router'}
                  />
                </div>

                <div className="flex items-center justify-between gap-3 sm:gap-4 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-medium text-zinc-100">
                      {isEn ? 'Automatic Reasoning Effort' : 'Otomatik Akıl Yürütme Eforu'}
                    </div>
                    <div className="mt-0.5 text-xs text-zinc-500 leading-relaxed">
                      {isEn
                        ? 'Dynamically scale reasoning effort when set to Auto; disable to lock Medium effort'
                        : 'Efor "Otomatik" seçiliyken karmaşıklığa göre düşük/orta/yüksek efor belirler'}
                    </div>
                  </div>
                  <SwitchToggle
                    checked={preferences.autoEffortEnabled !== false}
                    onChange={(val) => {
                      onUpdatePreferences({ autoEffortEnabled: val });
                      showToast(
                        isEn
                          ? `Automatic effort ${val ? 'enabled' : 'disabled'}.`
                          : `Otomatik efor ${val ? 'açıldı' : 'kapatıldı'}.`
                      );
                    }}
                    label={isEn ? 'Automatic Reasoning Effort' : 'Otomatik Akıl Yürütme Eforu'}
                  />
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-medium text-zinc-100">{isEn ? 'Layout' : 'Düzen'}</div>
                    <div className="mt-0.5 text-xs text-zinc-500 leading-relaxed">
                      {isEn
                        ? 'Display sessions in the sidebar or as top tabs'
                        : 'Oturumların kenar çubuğunda veya sekme listesinde gösterimi'}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:inline-flex w-full sm:w-auto items-center gap-1 rounded-lg border p-0.5 shrink-0" style={{ borderColor: 'var(--oc-border)' }}>
                    {(['tabs', 'sidebar'] as const).map((layout) => (
                      <button
                        key={layout}
                        type="button"
                        onClick={() => {
                          onUpdatePreferences({ layoutStyle: layout });
                          showToast(
                            layout === 'tabs'
                              ? isEn
                                ? 'Tab layout enabled.'
                                : 'Sekme düzeni etkinleştirildi.'
                              : isEn
                                ? 'Sidebar layout enabled.'
                                : 'Kenar çubuğu düzeni etkinleştirildi.'
                          );
                        }}
                        className={`rounded-md px-3 py-1.5 sm:py-1 text-center text-xs font-medium transition-colors whitespace-nowrap ${
                          preferences.layoutStyle === layout
                            ? 'bg-white/[0.1] text-zinc-100'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {layout === 'tabs' ? (isEn ? 'Tabs' : 'Sekmeler') : isEn ? 'Sidebar' : 'Kenar çubuğu'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-medium text-zinc-100">{isEn ? 'Language' : 'Dil'}</div>
                    <div className="mt-0.5 text-xs text-zinc-500 leading-relaxed">
                      {isEn ? 'Select OpenCode interface language' : 'OpenCode arayüz dilini seçin'}
                    </div>
                  </div>
                  <select
                    value={preferences.language}
                    onChange={(e) => {
                      const nextLang = e.target.value as 'tr' | 'en';
                      onUpdatePreferences({ language: nextLang });
                      showToast(nextLang === 'en' ? 'Language changed to English.' : 'Dil Türkçe olarak ayarlandı.');
                    }}
                    aria-label="Arayüz dili"
                    className="w-full sm:w-auto min-w-0 rounded-lg border bg-black/40 px-3 py-2 sm:py-1.5 text-xs text-zinc-200 outline-none shrink-0"
                    style={{ borderColor: 'var(--oc-border-strong)' }}
                  >
                    <option value="tr">Türkçe</option>
                    <option value="en">English</option>
                  </select>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-medium text-zinc-100">
                      {isEn ? 'Follow-up message behavior' : 'Takip ileti davranışı'}
                    </div>
                    <div className="mt-0.5 text-xs text-zinc-500 leading-relaxed">
                      {isEn
                        ? 'Redirect or queue messages sent while streaming'
                        : 'Yanıt sırasında gönderilen iletilerin yönlendirme veya kuyruk davranışı'}
                    </div>
                  </div>
                  <select
                    value={preferences.followUpBehavior}
                    onChange={(e) => {
                      const val = e.target.value as 'redirect' | 'queue';
                      onUpdatePreferences({ followUpBehavior: val });
                      showToast(
                        isEn
                          ? `Follow-up behavior: ${val === 'redirect' ? 'Redirect' : 'Queue'}.`
                          : `Takip davranışı: ${val === 'redirect' ? 'Yönlendir' : 'Sıraya al'}.`
                      );
                    }}
                    aria-label="Takip ileti davranışı"
                    className="w-full sm:w-auto min-w-0 rounded-lg border bg-black/40 px-3 py-2 sm:py-1.5 text-xs text-zinc-200 outline-none shrink-0"
                    style={{ borderColor: 'var(--oc-border-strong)' }}
                  >
                    <option value="redirect">{isEn ? 'Redirect' : 'Yönlendir'}</option>
                    <option value="queue">{isEn ? 'Queue' : 'Sıraya al'}</option>
                  </select>
                </div>

                <div className="flex items-center justify-between gap-3 sm:gap-4 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-medium text-zinc-100">
                      {isEn ? 'Auto-accept traces' : 'İzleri otomatik kabul et'}
                    </div>
                    <div className="mt-0.5 text-xs text-zinc-500 leading-relaxed">
                      {isEn
                        ? 'Automatically approve permission prompts without asking'
                        : 'İzin isteklerini sormadan otomatik onayla'}
                    </div>
                  </div>
                  <SwitchToggle
                    checked={preferences.autoAcceptTraces}
                    onChange={(val) => {
                      onUpdatePreferences({ autoAcceptTraces: val });
                      showToast(
                        isEn
                          ? `Auto-accept traces ${val ? 'enabled' : 'disabled'}.`
                          : `Otomatik iz onayı ${val ? 'açıldı' : 'kapatıldı'}.`
                      );
                    }}
                    label={isEn ? 'Auto-accept traces' : 'İzleri otomatik kabul et'}
                  />
                </div>

                <div className="flex items-center justify-between gap-3 sm:gap-4 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-medium text-zinc-100">
                      {isEn ? 'Continue running in background' : 'Arka planda çalışmaya devam et'}
                    </div>
                    <div className="mt-0.5 text-xs text-zinc-500 leading-relaxed">
                      {isEn
                        ? 'Keep active agent stream running when switching sessions'
                        : 'Başka oturuma geçildiğinde aktif ajan akışını sürdür'}
                    </div>
                  </div>
                  <SwitchToggle
                    checked={preferences.continueInBackground}
                    onChange={(val) => {
                      onUpdatePreferences({ continueInBackground: val });
                      showToast(
                        isEn
                          ? `Background execution ${val ? 'enabled' : 'disabled'}.`
                          : `Arka planda sürdürme ${val ? 'açıldı' : 'kapatıldı'}.`
                      );
                    }}
                    label={isEn ? 'Continue running in background' : 'Arka planda çalışmaya devam et'}
                  />
                </div>

                <div className="flex items-center justify-between gap-3 sm:gap-4 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-medium text-zinc-100">
                      {isEn ? 'Keep side panel open across sessions' : 'Yan paneli oturumlar arasında açık tut'}
                    </div>
                    <div className="mt-0.5 text-xs text-zinc-500 leading-relaxed">
                      {isEn
                        ? 'Preserve the files and terminal drawer when changing sessions'
                        : 'Oturum değiştirildiğinde dosya ve terminal panelinin açık kalmasını koru'}
                    </div>
                  </div>
                  <SwitchToggle
                    checked={preferences.keepPanelOpenAcrossSessions}
                    onChange={(val) => {
                      onUpdatePreferences({ keepPanelOpenAcrossSessions: val });
                      showToast(
                        isEn
                          ? `Keep panel open ${val ? 'enabled' : 'disabled'}.`
                          : `Yan paneli açık tutma ${val ? 'açıldı' : 'kapatıldı'}.`
                      );
                    }}
                    label={isEn ? 'Keep side panel open across sessions' : 'Yan paneli oturumlar arasında açık tut'}
                  />
                </div>

                <div className="flex items-center justify-between gap-3 sm:gap-4 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-medium text-zinc-100">
                      {isEn ? 'Show timestamps' : 'Zaman damgalarını göster'}
                    </div>
                    <div className="mt-0.5 text-xs text-zinc-500 leading-relaxed">
                      {isEn
                        ? 'Display message timestamps inside session conversations'
                        : 'Sohbet akışında mesaj saatlerini göster'}
                    </div>
                  </div>
                  <SwitchToggle
                    checked={preferences.showTimestamps}
                    onChange={(val) => {
                      onUpdatePreferences({ showTimestamps: val });
                      showToast(
                        isEn
                          ? `Timestamps ${val ? 'shown' : 'hidden'}.`
                          : `Zaman damgaları ${val ? 'açıldı' : 'gizlendi'}.`
                      );
                    }}
                    label={isEn ? 'Show timestamps' : 'Zaman damgalarını göster'}
                  />
                </div>

                <div className="flex items-center justify-between gap-3 sm:gap-4 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-medium text-zinc-100">
                      {isEn ? 'Spell check' : 'Yazım denetimi'}
                    </div>
                    <div className="mt-0.5 text-xs text-zinc-500 leading-relaxed">
                      {isEn
                        ? 'Enable spell check in the prompt input'
                        : 'Komut giriş alanında yazım denetimini etkinleştir'}
                    </div>
                  </div>
                  <SwitchToggle
                    checked={preferences.spellCheck}
                    onChange={(val) => {
                      onUpdatePreferences({ spellCheck: val });
                      showToast(
                        isEn
                          ? `Spell check ${val ? 'enabled' : 'disabled'}.`
                          : `Yazım denetimi ${val ? 'açıldı' : 'kapatıldı'}.`
                      );
                    }}
                    label={isEn ? 'Spell check' : 'Yazım denetimi'}
                  />
                </div>

                <div className="flex items-center justify-between gap-3 sm:gap-4 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-medium text-zinc-100">
                      {isEn ? 'Compact mode' : 'Kompakt mod'}
                    </div>
                    <div className="mt-0.5 text-xs text-zinc-500 leading-relaxed">
                      {isEn
                        ? 'Tighten spacing in the session timeline'
                        : 'Zaman çizelgesinde araç ayrıntılarını daraltarak göster'}
                    </div>
                  </div>
                  <SwitchToggle
                    checked={preferences.compactMode}
                    onChange={(val) => {
                      onUpdatePreferences({ compactMode: val });
                      showToast(
                        isEn
                          ? `Compact mode ${val ? 'enabled' : 'disabled'}.`
                          : `Kompakt mod ${val ? 'açıldı' : 'kapatıldı'}.`
                      );
                    }}
                    label={isEn ? 'Compact mode' : 'Kompakt mod'}
                  />
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-medium text-rose-400">
                      {isEn ? 'Reset all data' : 'Tüm verileri sıfırla'}
                    </div>
                    <div className="mt-0.5 text-xs text-zinc-500 leading-relaxed">
                      {isEn
                        ? 'Clears sessions, workspace files, API keys, and settings'
                        : 'Geçmiş oturumları, dosyaları, API anahtarlarını ve ayarları sıfırlar'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onResetAllData}
                    className="w-full sm:w-auto shrink-0 whitespace-nowrap rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 sm:py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20 transition-colors"
                  >
                    {isEn ? 'Reset Everything' : 'Her Şeyi Sıfırla'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* APPEARANCE TAB */}
          {activeTab === 'appearance' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-semibold text-zinc-100">{isEn ? 'Appearance' : 'Görünüm'}</h2>
                <p className="mt-1 text-[13px] text-zinc-500">
                  {isEn ? 'Customize theme, color scheme and fonts' : 'Tema, renk şeması ve yazı tiplerini özelleştirin'}
                </p>
              </div>

              <div
                className="divide-y rounded-xl border"
                style={{ borderColor: 'var(--oc-border)', backgroundColor: 'var(--oc-bg-elevated)' }}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-medium text-zinc-100">{isEn ? 'Color scheme' : 'Renk şeması'}</div>
                    <div className="mt-0.5 text-xs text-zinc-500 leading-relaxed">
                      {isEn ? 'Choose dark, light or system mode' : 'OpenCode’un koyu veya açık modunu seçin'}
                    </div>
                  </div>
                  <select
                    value={preferences.colorScheme}
                    onChange={(e) => {
                      const val = e.target.value as 'dark' | 'light' | 'system';
                      onUpdatePreferences({ colorScheme: val });
                      showToast(
                        isEn
                          ? `Color scheme set to ${val}.`
                          : `Renk şeması ${val === 'light' ? 'Açık' : val === 'dark' ? 'Koyu' : 'Sistem'} olarak ayarlandı.`
                      );
                    }}
                    aria-label="Renk şeması"
                    className="w-full sm:w-auto min-w-0 rounded-lg border bg-black/40 px-3 py-2 sm:py-1.5 text-xs text-zinc-200 outline-none shrink-0"
                    style={{ borderColor: 'var(--oc-border-strong)' }}
                  >
                    <option value="dark">{isEn ? 'Dark' : 'Koyu'}</option>
                    <option value="light">{isEn ? 'Light' : 'Açık'}</option>
                    <option value="system">{isEn ? 'System' : 'Sistem'}</option>
                  </select>
                </div>

                {/* Theme Selector Dropdown (AMOLED, OpenCode, Catppuccin, Aura, Ayu) */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-medium text-zinc-100">{isEn ? 'Theme' : 'Tema'}</div>
                    <div className="mt-0.5 text-xs text-zinc-500 leading-relaxed">
                      {isEn ? 'Customize the OpenCode workspace palette' : 'OpenCode arayüz temasını özelleştirin'}
                    </div>
                  </div>
                  <div className="relative w-full sm:w-auto shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        setThemeOpenUpward(window.innerHeight - rect.bottom < 250 && rect.top > 250);
                        setThemeMenuOpen((v) => !v);
                      }}
                      aria-expanded={themeMenuOpen}
                      aria-label="Tema seç"
                      className="flex w-full sm:w-auto items-center justify-between sm:justify-start gap-2 rounded-lg border px-3 py-2 sm:py-1.5 text-xs text-zinc-100 hover:bg-white/[0.04]"
                      style={{ borderColor: 'var(--oc-border-strong)', backgroundColor: 'var(--oc-bg-input)' }}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className="h-2.5 w-2.5 rounded-sm border border-white/20 shrink-0"
                          style={{
                            backgroundColor:
                              THEME_OPTIONS.find((t) => t.id === preferences.theme)?.previewBg ?? '#000',
                          }}
                        />
                        <span className="truncate">{THEME_OPTIONS.find((t) => t.id === preferences.theme)?.name}</span>
                      </span>
                      <ChevronDown className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                    </button>

                    <AnimatedPopover
                      isOpen={themeMenuOpen}
                      onClose={() => setThemeMenuOpen(false)}
                      direction={themeOpenUpward ? 'up' : 'down'}
                      originClassName={themeOpenUpward ? 'origin-bottom-right' : 'origin-top-right'}
                      ariaLabel="Tema listesi"
                      zIndexClass="z-30"
                      className={`absolute left-0 sm:left-auto sm:right-0 w-full sm:w-56 max-w-[calc(100vw-24px)] max-h-[min(280px,45dvh)] overflow-y-auto rounded-xl border p-1.5 shadow-2xl ${
                        themeOpenUpward ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
                      }`}
                      style={{
                        backgroundColor: 'var(--oc-bg-elevated)',
                        borderColor: 'var(--oc-border-strong)',
                      }}
                    >
                      <div className="flex items-center gap-1.5 border-b px-2 py-1.5 mb-1" style={{ borderColor: 'var(--oc-border)' }}>
                        <Search className="h-3 w-3 text-zinc-500" />
                        <input
                          type="text"
                          value={themeQuery}
                          onChange={(e) => setThemeQuery(e.target.value)}
                          placeholder={isEn ? 'Search themes' : 'Temalarda ara'}
                          className="w-full bg-transparent text-xs text-zinc-100 outline-none"
                        />
                      </div>
                      {THEME_OPTIONS.filter((t) =>
                        t.name.toLowerCase().includes(themeQuery.trim().toLowerCase())
                      ).map((theme) => (
                        <button
                          key={theme.id}
                          type="button"
                          onClick={() => {
                            onUpdatePreferences({ theme: theme.id as ThemeId });
                            setThemeMenuOpen(false);
                            showToast(`${theme.name} teması uygulandı.`);
                          }}
                          className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-white/[0.06]"
                        >
                          <div className="flex items-center gap-2">
                            <span
                              className="h-3 w-3 rounded-sm border border-white/20"
                              style={{ backgroundColor: theme.previewBg }}
                            />
                            <span>{theme.name}</span>
                          </div>
                          {preferences.theme === theme.id && <Check className="h-3.5 w-3.5 text-violet-400" />}
                        </button>
                      ))}
                    </AnimatedPopover>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-medium text-zinc-100">{isEn ? 'Font size' : 'Yazı boyutu'}</div>
                    <div className="mt-0.5 text-xs text-zinc-500 leading-relaxed">
                      {isEn ? 'Scale chat messages, code blocks, and input text size' : 'Sohbet metni, kod blokları ve giriş kutusu yazı boyutunu ölçekler'}
                    </div>
                  </div>
                  <div className="grid grid-cols-3 sm:inline-flex w-full sm:w-auto items-center gap-1 rounded-lg border p-0.5 shrink-0" style={{ borderColor: 'var(--oc-border)' }}>
                    {([
                      { id: 'sm' as FontSizeScale, label: isEn ? 'Small' : 'Küçük' },
                      { id: 'md' as FontSizeScale, label: isEn ? 'Normal' : 'Normal' },
                      { id: 'lg' as FontSizeScale, label: isEn ? 'Large' : 'Büyük' },
                    ]).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          onUpdatePreferences({ fontSizeScale: opt.id });
                          showToast(isEn ? `Font size: ${opt.label}` : `Yazı boyutu: ${opt.label}`);
                        }}
                        className={`rounded-md px-3 py-1.5 sm:py-1 text-center text-xs font-medium transition-colors whitespace-nowrap ${
                          (preferences.fontSizeScale ?? 'md') === opt.id
                            ? 'bg-white/[0.12] text-zinc-100'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-medium text-zinc-100">{isEn ? 'UI density' : 'Arayüz yoğunluğu'}</div>
                    <div className="mt-0.5 text-xs text-zinc-500 leading-relaxed">
                      {isEn ? 'Adjust message bubble spacing, padding, and menu density' : 'Mesaj balonu aralığını, iç dolguyu ve menü sıkılığını ayarlar'}
                    </div>
                  </div>
                  <div className="grid grid-cols-3 sm:inline-flex w-full sm:w-auto items-center gap-1 rounded-lg border p-0.5 shrink-0" style={{ borderColor: 'var(--oc-border)' }}>
                    {([
                      { id: 'compact' as DensityMode, label: isEn ? 'Compact' : 'Kompakt' },
                      { id: 'normal' as DensityMode, label: isEn ? 'Normal' : 'Normal' },
                      { id: 'spacious' as DensityMode, label: isEn ? 'Spacious' : 'Geniş' },
                    ]).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          onUpdatePreferences({ density: opt.id, compactMode: opt.id === 'compact' });
                          showToast(isEn ? `Density: ${opt.label}` : `Arayüz yoğunluğu: ${opt.label}`);
                        }}
                        className={`rounded-md px-3 py-1.5 sm:py-1 text-center text-xs font-medium transition-colors whitespace-nowrap ${
                          (preferences.density ?? (preferences.compactMode ? 'compact' : 'normal')) === opt.id
                            ? 'bg-white/[0.12] text-zinc-100'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-medium text-zinc-100">{isEn ? 'UI font' : 'Arayüz yazı tipi'}</div>
                    <div className="mt-0.5 text-xs text-zinc-500 leading-relaxed">{isEn ? 'Primary interface font family' : 'Genel arayüz yazı tipi ailesi'}</div>
                  </div>
                  <select
                    value={preferences.uiFont}
                    onChange={(e) => {
                      const val = e.target.value as AppPreferences['uiFont'];
                      onUpdatePreferences({ uiFont: val });
                      showToast(isEn ? `UI font: ${val}` : `Arayüz yazı tipi: ${val}`);
                    }}
                    className="w-full sm:w-auto min-w-0 rounded-lg border bg-black/40 px-3 py-2 sm:py-1.5 text-xs text-zinc-200 outline-none shrink-0"
                    style={{ borderColor: 'var(--oc-border-strong)' }}
                  >
                    <option value="Inter">Inter</option>
                    <option value="Plus Jakarta Sans">Plus Jakarta Sans</option>
                    <option value="System">{isEn ? 'System' : 'Sistem'}</option>
                  </select>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-medium text-zinc-100">{isEn ? 'Code font' : 'Kod yazı tipi'}</div>
                    <div className="mt-0.5 text-xs text-zinc-500 leading-relaxed">
                      {isEn ? 'Font used for code blocks and paths' : 'Kod bloklarında ve dosya yollarında kullanılan font'}
                    </div>
                  </div>
                  <select
                    value={preferences.codeFont}
                    onChange={(e) => {
                      const val = e.target.value as AppPreferences['codeFont'];
                      onUpdatePreferences({ codeFont: val });
                      showToast(isEn ? `Code font: ${val}` : `Kod yazı tipi: ${val}`);
                    }}
                    className="w-full sm:w-auto min-w-0 rounded-lg border bg-black/40 px-3 py-2 sm:py-1.5 text-xs text-zinc-200 outline-none font-mono shrink-0"
                    style={{ borderColor: 'var(--oc-border-strong)' }}
                  >
                    <option value="JetBrains Mono">JetBrains Mono</option>
                    <option value="Fira Code">Fira Code</option>
                    <option value="Monospace">Monospace</option>
                  </select>
                </div>

                <div className="flex items-center justify-between gap-3 sm:gap-4 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-medium text-zinc-100">{isEn ? 'Reduce motion' : 'Hareketi azalt'}</div>
                    <div className="mt-0.5 text-xs text-zinc-500 leading-relaxed">
                      {isEn ? 'Simplify transitions across the interface' : 'Arayüzdeki geçiş animasyonlarını sadeleştirir'}
                    </div>
                  </div>
                  <SwitchToggle
                    checked={preferences.reducedMotion}
                    onChange={(val) => {
                      onUpdatePreferences({ reducedMotion: val });
                      showToast(
                        isEn
                          ? `Reduced motion ${val ? 'enabled' : 'disabled'}.`
                          : `Hareketi azalt ${val ? 'açıldı' : 'kapatıldı'}.`
                      );
                    }}
                    label={isEn ? 'Reduce motion' : 'Hareketi azalt'}
                  />
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-medium text-zinc-100">
                      {isEn ? 'Liquid Glass Effects' : 'Liquid Glass Efektleri'}
                    </div>
                    <div className="mt-0.5 text-xs text-zinc-500 leading-relaxed">
                      {isEn
                        ? 'Control translucent glass blur and edge light refraction to save battery'
                        : 'Pil tasarrufu için yarı saydam sıvı cam bulanıklığını ve kenar ışık kırılmasını ayarlayın'}
                    </div>
                  </div>
                  <select
                    value={preferences.liquidGlassMode ?? 'full'}
                    onChange={(e) => {
                      const val = e.target.value as 'full' | 'light' | 'off';
                      onUpdatePreferences({ liquidGlassMode: val });
                      const label =
                        val === 'full'
                          ? isEn ? 'Full' : 'Tam'
                          : val === 'light'
                            ? isEn ? 'Light' : 'Hafif'
                            : isEn ? 'Off' : 'Kapalı';
                      showToast(
                        isEn
                          ? `Liquid Glass set to ${label}.`
                          : `Liquid Glass efektleri: ${label}.`
                      );
                    }}
                    aria-label={isEn ? 'Liquid Glass Effects' : 'Liquid Glass Efektleri'}
                    className="w-full sm:w-auto min-w-0 rounded-lg border bg-black/40 px-3 py-2 sm:py-1.5 text-xs text-zinc-200 outline-none shrink-0"
                    style={{ borderColor: 'var(--oc-border-strong)' }}
                  >
                    <option value="full">{isEn ? 'Full (Glass + Refraction)' : 'Tam (Cam + Işık Kırılması)'}</option>
                    <option value="light">{isEn ? 'Light (Battery Friendly)' : 'Hafif (Pil Dostu)'}</option>
                    <option value="off">{isEn ? 'Off (Solid High FPS)' : 'Kapalı (Düz / Max Pil)'}</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* NOTIFICATIONS TAB */}
          {activeTab === 'notifications' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-semibold text-zinc-100">Bildirimler</h2>
                <p className="mt-1 text-[13px] text-zinc-500">
                  Ne zaman bildirim ve ses uyarısı alacağınızı seçin
                </p>
              </div>

              <div
                className="divide-y rounded-xl border"
                style={{ borderColor: 'var(--oc-border)', backgroundColor: 'var(--oc-bg-elevated)' }}
              >
                {[
                  {
                    key: 'notifyAgentDone' as const,
                    title: 'Ajan',
                    desc: 'Ajan tamamlandığında veya dikkat gerektirdiğinde sistem bildirimi göster',
                  },
                  {
                    key: 'notifyPermissions' as const,
                    title: 'İzinler',
                    desc: 'İzin gerektiğinde sistem bildirimi göster',
                  },
                  {
                    key: 'notifyQuestions' as const,
                    title: 'Sorular',
                    desc: 'Ajan bir soru sorduğunda sistem bildirimi göster',
                  },
                  {
                    key: 'notifyErrors' as const,
                    title: 'Hatalar',
                    desc: 'Hata oluştuğunda sistem bildirimi göster',
                  },
                  {
                    key: 'messagePreviews' as const,
                    title: isEn ? 'Message previews' : 'İleti önizlemeleri',
                    desc: isEn
                      ? 'Show response summaries inside notification banners'
                      : 'Yanıt özetlerini bildirim başlıklarında göster',
                  },
                ].map((item) => (
                  <div key={item.key} className="flex items-center justify-between gap-3 sm:gap-4 p-4">
                    <div className="min-w-0 flex-1">
                      <div className="text-[13.5px] font-medium text-zinc-100">{item.title}</div>
                      <div className="mt-0.5 text-xs text-zinc-500 leading-relaxed">{item.desc}</div>
                    </div>
                    <SwitchToggle
                      checked={preferences[item.key]}
                      onChange={(val) => {
                        onUpdatePreferences({ [item.key]: val });
                        if (val && typeof Notification !== 'undefined' && Notification.permission === 'default') {
                          Notification.requestPermission?.().catch(() => {});
                        }
                        showToast(`${item.title} bildirimleri ${val ? 'açıldı' : 'kapatıldı'}.`);
                      }}
                      label={item.title}
                    />
                  </div>
                ))}

                <div className="flex items-center justify-between gap-3 sm:gap-4 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-medium text-zinc-100">
                      {isEn ? 'Haptic vibration' : 'Dokunsal titreşim'}
                    </div>
                    <div className="mt-0.5 text-xs text-zinc-500 leading-relaxed">
                      {isEn
                        ? 'Trigger short device vibration (50ms) on agent completion or alerts'
                        : 'Ajan tamamlandığında, izin veya soru istendiğinde cihazı hafifçe titretir'}
                    </div>
                  </div>
                  <SwitchToggle
                    checked={preferences.hapticEnabled !== false}
                    onChange={(val) => {
                      onUpdatePreferences({ hapticEnabled: val });
                      if (val) triggerHapticFeedback(true, 50);
                      showToast(
                        isEn
                          ? `Haptic vibration ${val ? 'enabled' : 'disabled'}.`
                          : `Titreşim uyarısı ${val ? 'açıldı' : 'kapatıldı'}.`
                      );
                    }}
                    label={isEn ? 'Haptic vibration' : 'Dokunsal titreşim'}
                  />
                </div>

                <div className="flex items-center justify-between gap-3 sm:gap-4 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-medium text-zinc-100">
                      {isEn ? 'Sound chime' : 'Sesli uyarı'}
                    </div>
                    <div className="mt-0.5 text-xs text-zinc-500 leading-relaxed">
                      {isEn
                        ? 'Play a subtle tone when a task finishes or needs approval'
                        : 'Görev bittiğinde veya onay gerektiğinde hafif bir bildirim sesi çalar'}
                    </div>
                  </div>
                  <SwitchToggle
                    checked={Boolean(preferences.soundEnabled)}
                    onChange={(val) => {
                      onUpdatePreferences({ soundEnabled: val });
                      if (val) playNotificationChime(true, 'done');
                      showToast(
                        isEn
                          ? `Sound chime ${val ? 'enabled' : 'disabled'}.`
                          : `Sesli uyarı ${val ? 'açıldı' : 'kapatıldı'}.`
                      );
                    }}
                    label={isEn ? 'Sound chime' : 'Sesli uyarı'}
                  />
                </div>
              </div>
            </div>
          )}

          {/* SHORTCUTS TAB */}
          {activeTab === 'shortcuts' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-semibold text-zinc-100">
                    {isEn ? 'Keyboard shortcuts' : 'Klavye kısayolları'}
                  </h2>
                  <p className="mt-1 text-[13px] text-zinc-500">
                    {isEn
                      ? 'Click any shortcut badge to record a new key combination'
                      : 'Değiştirmek istediğiniz kısayol kutusuna tıklayıp yeni tuş kombinasyonuna basın'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onUpdatePreferences({ shortcuts: { ...DEFAULT_SHORTCUTS } });
                    setEditingShortcutId(null);
                    showToast(isEn ? 'Shortcuts reset to defaults.' : 'Kısayollar varsayılanlara döndürüldü.');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-white/[0.06]"
                  style={{ borderColor: 'var(--oc-border-strong)' }}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{isEn ? 'Reset defaults' : 'Varsayılanlara Sıfırla'}</span>
                </button>
              </div>

              <div
                className="flex items-center gap-2 rounded-lg border px-3 py-2"
                style={{ backgroundColor: 'var(--oc-bg-input)', borderColor: 'var(--oc-border)' }}
              >
                <Search className="h-3.5 w-3.5 text-zinc-500" />
                <input
                  type="text"
                  value={shortcutSearch}
                  onChange={(e) => setShortcutSearch(e.target.value)}
                  placeholder={isEn ? 'Search shortcuts' : 'Kısayol ara'}
                  className="w-full bg-transparent text-xs text-zinc-100 outline-none"
                />
              </div>

              <div
                className="divide-y rounded-xl border"
                style={{ borderColor: 'var(--oc-border)', backgroundColor: 'var(--oc-bg-elevated)' }}
              >
                {SHORTCUT_ACTION_META.filter((s) =>
                  (isEn ? s.labelEn : s.label).toLowerCase().includes(shortcutSearch.trim().toLowerCase())
                ).map((s) => {
                  const isRecording = editingShortcutId === s.id;
                  const combo = preferences.shortcuts?.[s.id] ?? DEFAULT_SHORTCUTS[s.id];
                  return (
                    <div key={s.id} className="flex items-center justify-between gap-3 px-4 py-3 text-[13px]">
                      <div className="min-w-0 flex-1">
                        <span className="text-zinc-200">{isEn ? s.labelEn : s.label}</span>
                        <span className="ml-1.5 text-[11px] text-zinc-500 whitespace-nowrap">· {s.category}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setEditingShortcutId((prev) => (prev === s.id ? null : s.id))}
                        className={`shrink-0 whitespace-nowrap rounded border px-2.5 py-1 font-mono text-[11px] transition-colors ${
                          isRecording
                            ? 'border-violet-400 bg-violet-500/20 text-violet-200 animate-pulse'
                            : 'border-zinc-700 bg-black/50 text-zinc-200 hover:border-violet-500/60 hover:text-white'
                        }`}
                        title={isEn ? 'Click to rebind' : 'Değiştirmek için tıklayın'}
                      >
                        {isRecording ? (isEn ? 'Press keys...' : 'Tuşa basın...') : combo}
                      </button>
                    </div>
                  );
                })}
                {KEYBOARD_SHORTCUTS.filter((s) =>
                  s.label.toLowerCase().includes(shortcutSearch.trim().toLowerCase())
                ).map((s) => (
                  <div key={s.label} className="flex items-center justify-between gap-3 px-4 py-3 text-[13px]">
                    <div className="min-w-0 flex-1">
                      <span className="text-zinc-200">{s.label}</span>
                      <span className="ml-1.5 text-[11px] text-zinc-500 whitespace-nowrap">· {s.category}</span>
                    </div>
                    <kbd className="shrink-0 whitespace-nowrap rounded border border-zinc-700 bg-black/50 px-2 py-0.5 font-mono text-[11px] text-zinc-400">
                      {s.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* PROVIDERS TAB */}
          {activeTab === 'providers' && (
            <div className="space-y-8">
              <div>
                <h2 className="text-xl font-semibold text-zinc-100">Sağlayıcılar</h2>
                <p className="mt-1 text-[13px] text-zinc-500">
                  API anahtarlarınız yalnızca cihazınızda yerel olarak saklanır.
                </p>
              </div>

              {/* Connected Providers */}
              <div className="space-y-3">
                <h3 className="text-xs font-medium text-zinc-400">Bağlı sağlayıcılar</h3>
                {connectedList.length === 0 ? (
                  <div
                    className="rounded-xl border p-4 text-xs text-zinc-500"
                    style={{ borderColor: 'var(--oc-border)', backgroundColor: 'var(--oc-bg-elevated)' }}
                  >
                    Henüz bağlı bir sağlayıcı yok. Aşağıdan bir sağlayıcı seçip API anahtarınızı ekleyin.
                  </div>
                ) : (
                  <div
                    className="divide-y rounded-xl border"
                    style={{ borderColor: 'var(--oc-border)', backgroundColor: 'var(--oc-bg-elevated)' }}
                  >
                    {connectedList.map(({ cfg, def }) => (
                      <div key={cfg.providerId} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 p-4">
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <span className="h-2 w-2 rounded-full bg-emerald-400 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <div className="text-[13.5px] font-medium text-zinc-100 truncate">{def?.name}</div>
                            <div className="font-mono text-[11px] text-zinc-500 truncate">
                              API anahtarı: ••••{cfg.apiKey.slice(-4)}
                            </div>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {onSyncProviderModels && (
                            <button
                              type="button"
                              disabled={syncingProviderId === cfg.providerId}
                              onClick={async () => {
                                setSyncingProviderId(cfg.providerId);
                                setSyncFeedback(null);
                                try {
                                  const count = await onSyncProviderModels(cfg.providerId);
                                  setSyncFeedback(`${def?.name}: ${count} canlı model senkronize edildi.`);
                                } catch (err) {
                                  setSyncFeedback(`${def?.name}: ${(err as Error).message}`);
                                } finally {
                                  setSyncingProviderId(null);
                                }
                              }}
                              className="rounded-lg border px-2.5 py-1.5 sm:py-1 text-xs text-violet-300 hover:bg-violet-500/10 disabled:opacity-50 whitespace-nowrap"
                              style={{ borderColor: 'var(--oc-border-strong)' }}
                            >
                              {syncingProviderId === cfg.providerId ? 'Çekiliyor...' : 'Modelleri Çek'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => def && openConnectDialog(def)}
                            className="rounded-lg border px-2.5 py-1.5 sm:py-1 text-xs text-zinc-300 hover:bg-white/[0.06] whitespace-nowrap"
                            style={{ borderColor: 'var(--oc-border-strong)' }}
                          >
                            Düzenle
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onDisconnectProvider(cfg.providerId);
                              showToast(`${def?.name ?? 'Sağlayıcı'} bağlantısı kesildi.`);
                            }}
                            className="rounded-lg border px-2.5 py-1.5 sm:py-1 text-xs text-rose-400 hover:bg-rose-500/10 whitespace-nowrap"
                            style={{ borderColor: 'var(--oc-border-strong)' }}
                          >
                            Bağlantıyı kes
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {syncFeedback && (
                  <p className="text-xs text-zinc-400">{syncFeedback}</p>
                )}
              </div>

              {/* Popular Providers */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-medium text-zinc-400">
                    {isEn ? 'Popular providers' : 'Popüler sağlayıcılar'}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowAllProvidersModal(true)}
                    className="text-xs text-violet-400 hover:text-violet-300 whitespace-nowrap"
                  >
                    {isEn
                      ? `Show all providers (${formatNumberTr(PROVIDERS_CATALOG.length)})`
                      : `Tüm sağlayıcıları göster (${formatNumberTr(PROVIDERS_CATALOG.length)})`}
                  </button>
                </div>
                <div
                  className="divide-y rounded-xl border"
                  style={{ borderColor: 'var(--oc-border)', backgroundColor: 'var(--oc-bg-elevated)' }}
                >
                  {PROVIDERS_CATALOG.filter((p) => p.popular).map((provider) => {
                    const isConnected = isProviderConnected(connectedProviders, provider.id);
                    return (
                      <div key={provider.id} className="flex items-center justify-between gap-3 sm:gap-4 p-4">
                        <div className="min-w-0 flex-1">
                          <div className="text-[13.5px] font-medium text-zinc-100 truncate">{provider.name}</div>
                          <div className="text-xs text-zinc-500 truncate">{provider.description}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => openConnectDialog(provider)}
                          className="flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.06] shrink-0 whitespace-nowrap"
                          style={{ borderColor: 'var(--oc-border-strong)' }}
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>{isConnected ? 'Güncelle' : 'Bağlan'}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* MODELS TAB */}
          {activeTab === 'models' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <h2 className="text-xl font-semibold text-zinc-100">{isEn ? 'Models' : 'Modeller'}</h2>
                  <p className="mt-1 text-[13px] text-zinc-500">
                    {isEn
                      ? `Enable or disable models (${formatNumberTr(models.length)} in catalog) or add a custom model`
                      : `Model seçicide görünecek modelleri açıp kapatın (${formatNumberTr(models.length)} model) veya özel model ekleyin`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCustomModelOpen(true)}
                  className="flex w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg bg-zinc-100 px-3 py-2 sm:py-1.5 text-xs font-medium text-black hover:bg-white shrink-0 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{isEn ? 'Add Custom Model' : 'Özel Model Ekle'}</span>
                </button>
              </div>

              <div
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4 rounded-xl border p-4"
                style={{ borderColor: 'var(--oc-border)', backgroundColor: 'var(--oc-bg-elevated)' }}
              >
                <div className="min-w-0 flex-1">
                  <div className="text-[13.5px] font-medium text-zinc-100">
                    {isEn ? 'Title generation model' : 'Başlık oluşturma modeli'}
                  </div>
                  <div className="mt-0.5 text-xs text-zinc-500 leading-relaxed">
                    {isEn ? 'Model used to automatically name sessions' : 'Oturum başlıklarını otomatik adlandırma modeli'}
                  </div>
                </div>
                <select
                  value={preferences.titleModelId}
                  onChange={(e) => {
                    onUpdatePreferences({ titleModelId: e.target.value });
                    showToast(isEn ? 'Title model updated.' : 'Başlık modeli güncellendi.');
                  }}
                  aria-label="Başlık oluşturma modeli"
                  className="w-full sm:w-[220px] min-w-0 rounded-lg border bg-black/40 px-3 py-2 sm:py-1.5 text-xs text-zinc-200 outline-none shrink-0"
                  style={{ borderColor: 'var(--oc-border-strong)' }}
                >
                  <option value="auto">{isEn ? 'Automatic' : 'Otomatik'}</option>
                  {titleModelOptions.map((m) => {
                    const key = getModelKey(m);
                    return (
                      <option key={key} value={key}>
                        {m.providerName} · {m.name}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <div
                  className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border px-3 py-2"
                  style={{ backgroundColor: 'var(--oc-bg-input)', borderColor: 'var(--oc-border)' }}
                >
                  <Search className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
                  <input
                    type="text"
                    value={modelSearch}
                    onChange={(e) => {
                      setModelSearch(e.target.value);
                      resetModelScroll();
                    }}
                    placeholder={isEn ? 'Search models or providers...' : 'Model veya sağlayıcı ara...'}
                    className="w-full min-w-0 bg-transparent text-xs text-zinc-100 outline-none"
                  />
                </div>
                <select
                  value={modelProviderFilter}
                  onChange={(e) => {
                    setModelProviderFilter(e.target.value);
                    resetModelScroll();
                  }}
                  aria-label="Sağlayıcı filtresi"
                  className="w-full min-w-0 sm:w-52 rounded-lg border bg-black/40 px-3 py-2 text-xs text-zinc-200 outline-none shrink-0"
                  style={{ borderColor: 'var(--oc-border-strong)' }}
                >
                  <option value="popular">{isEn ? 'Popular & Connected' : 'Popüler ve Bağlılar'}</option>
                  <option value="connected">{isEn ? 'Connected Only' : 'Yalnızca Bağlı Sağlayıcılar'}</option>
                  <option value="all">{isEn ? `All (${formatNumberTr(models.length)})` : `Tüm Modeller (${formatNumberTr(models.length)})`}</option>
                  {PROVIDERS_CATALOG.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500 px-1">
                <span>
                  {formatNumberTr(filteredModels.length)} {isEn ? 'models matched' : 'model listeleniyor'}
                </span>
                {filteredModels.length > 0 && (
                  <span>
                    {isEn ? 'Virtualized 120Hz list' : 'Sanal liste (yalnızca görünür satırlar)'}
                  </span>
                )}
              </div>

              <div
                ref={modelViewportRef}
                onScroll={handleModelsScroll}
                className="rounded-xl border overflow-y-auto"
                style={{
                  borderColor: 'var(--oc-border)',
                  backgroundColor: 'var(--oc-bg-elevated)',
                  maxHeight: 'min(440px, 55dvh)',
                }}
              >
                {filteredModels.length === 0 ? (
                  <div className="px-4 py-6 text-center text-xs text-zinc-500">
                    {isEn ? 'No matching models found.' : 'Eşleşen model bulunamadı.'}
                  </div>
                ) : (
                  <div className="relative w-full" style={{ height: `${totalModelHeight}px` }}>
                    <div
                      className="absolute inset-x-0 top-0 will-change-transform"
                      style={{
                        transform: `translate3d(0, ${modelStartIdx * SETTINGS_MODEL_ROW_H}px, 0)`,
                      }}
                    >
                      {virtualizedModels.map((model) => {
                        const key = getModelKey(model);
                        return (
                          <VirtualizedSettingsModelRow
                            key={key}
                            model={model}
                            modelKey={key}
                            isEn={isEn}
                            onToggle={handleToggleVirtualizedModel}
                          />
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* EXTENSIONS TAB — PLUGINS & MCP HUB */}
          {activeTab === 'extensions' && (
            <div className="space-y-8">
              <div>
                <h2 className="text-xl font-semibold text-zinc-100">Uzantılar & Eklentiler</h2>
                <p className="mt-1 text-[13px] text-zinc-500">
                  Resmi/topluluk eklentilerini bağlayın, özel MCP sunucuları ekleyin ve çekirdek ajan yetkilerini yönetin
                </p>
              </div>

              {onChangeIntegrations && (
                <PluginsHub
                  integrations={integrations}
                  onChangeIntegrations={onChangeIntegrations}
                  projectMemoryMarkdown={projectMemoryMarkdown}
                  onChangeProjectMemory={(nextMd) => onChangeProjectMemory?.(nextMd)}
                  onNotifyToast={showToast}
                  onToggleGithubDownloadExtension={(enabled) => {
                    onUpdatePreferences({
                      extensions: {
                        filesystem: true,
                        terminal: true,
                        subagents: true,
                        git_mcp: enabled,
                        ...(preferences.extensions ?? {}),
                        github_download: enabled,
                      },
                    });
                  }}
                />
              )}

              <div className="space-y-2.5">
                <h3 className="text-xs font-medium text-zinc-400">Çekirdek Çalışma Zamanı Araçları</h3>
                <div
                  className="divide-y rounded-xl border"
                  style={{ borderColor: 'var(--oc-border)', backgroundColor: 'var(--oc-bg-elevated)' }}
                >
                  {[
                    { id: 'filesystem' as const, name: 'Dosya Sistemi Araçları', desc: 'list_files, read_file, write_file, apply_diff, search_files' },
                    { id: 'terminal' as const, name: 'Sandbox Terminal Yürütücüsü', desc: 'npm run build, tsc, ls ve test doğrulama komutları' },
                    { id: 'subagents' as const, name: 'Alt Ajan Orkestrasyonu', desc: 'Coder-fast ve paralel alt ajan görev akışı' },
                    { id: 'github_download' as const, name: 'GitHub Dosya ve Repo İndirici (İsteğe Bağlı)', desc: 'download_github: açık GitHub dosya veya repolarını doğrudan çalışma alanına indirir' },
                    { id: 'git_mcp' as const, name: 'Git & Harici MCP Köprüsü', desc: 'Yerel sunucu üzerinden harici MCP araçları' },
                  ].map((ext) => {
                    const extState = {
                      filesystem: true,
                      terminal: true,
                      subagents: true,
                      git_mcp: false,
                      github_download: false,
                      ...(preferences.extensions ?? {}),
                    };
                    return (
                      <div key={ext.id} className="flex items-center justify-between gap-3 sm:gap-4 p-4">
                        <div className="min-w-0 flex-1">
                          <div className="text-[13.5px] font-medium text-zinc-100">{ext.name}</div>
                          <div className="mt-0.5 font-mono text-[11.5px] text-zinc-500 break-words">{ext.desc}</div>
                        </div>
                        <SwitchToggle
                          checked={Boolean(extState[ext.id])}
                          onChange={(val) => {
                            onUpdatePreferences({
                              extensions: {
                                ...extState,
                                [ext.id]: val,
                              },
                            });
                            showToast(`${ext.name} ${val ? 'etkinleştirildi' : 'devre dışı bırakıldı'}.`);
                          }}
                          label={ext.name}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* PROJECTS TAB */}
          {activeTab === 'projects' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-semibold text-zinc-100">Projeler</h2>
                <p className="mt-1 text-[13px] text-zinc-500">Aktif proje adını ve kök yolunu düzenleyin</p>
              </div>
              <div
                className="space-y-4 rounded-xl border p-4"
                style={{ borderColor: 'var(--oc-border)', backgroundColor: 'var(--oc-bg-elevated)' }}
              >
                <div className="space-y-1.5">
                  <label className="text-xs text-zinc-400">Proje adı</label>
                  <input
                    type="text"
                    value={wsNameDraft}
                    onChange={(e) => setWsNameDraft(e.target.value)}
                    className="w-full rounded-lg border bg-black/50 px-3 py-2 text-xs text-zinc-100 outline-none"
                    style={{ borderColor: 'var(--oc-border-strong)' }}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs text-zinc-400">Çalışma dizini yolu</label>
                  <input
                    type="text"
                    value={wsPathDraft}
                    onChange={(e) => setWsPathDraft(e.target.value)}
                    className="w-full rounded-lg border bg-black/50 px-3 py-2 font-mono text-xs text-zinc-100 outline-none"
                    style={{ borderColor: 'var(--oc-border-strong)' }}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const nextName = wsNameDraft.trim() || 'proje';
                    const nextPath = wsPathDraft.trim() || '/workspace';
                    onUpdateWorkspace(nextName, nextPath);
                    showToast('Proje ayarları güncellendi.');
                  }}
                  className="rounded-lg bg-zinc-100 px-3.5 py-1.5 text-xs font-medium text-black hover:bg-white"
                >
                  Projeyi Güncelle
                </button>
              </div>
            </div>
          )}

          {/* WORKSPACES & SERVER TABS */}
          {(activeTab === 'workspaces' || activeTab === 'server') && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-semibold text-zinc-100">
                  {activeTab === 'workspaces' ? 'Çalışma alanları' : 'Sunucu ve Çalışma Modu'}
                </h2>
                <p className="mt-1 text-[13px] text-zinc-500">
                  Tarayıcı Sandbox Modu ile Yerel Sunucu / Termux Köprüsü arasında geçiş yapın
                </p>
              </div>

              <div
                className="divide-y rounded-xl border"
                style={{ borderColor: 'var(--oc-border)', backgroundColor: 'var(--oc-bg-elevated)' }}
              >
                <div className="p-4 space-y-3">
                  <div className="text-[13.5px] font-medium text-zinc-100">Yürütme Ortamı</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        onUpdatePreferences({ executionEnvironment: 'sandbox' });
                        showToast('Tarayıcı Sandbox Modu etkinleştirildi.');
                      }}
                      className={`rounded-xl border p-3.5 text-left transition-colors ${
                        preferences.executionEnvironment === 'sandbox'
                          ? 'border-violet-500 bg-violet-500/10'
                          : 'border-zinc-800 hover:bg-white/[0.03]'
                      }`}
                    >
                      <div className="text-xs font-semibold text-zinc-100">Dahili Sunucu (Python & Ubuntu)</div>
                      <div className="mt-1 text-[11.5px] text-zinc-400">
                        Termux gerekmez. Dahili Linux sunucusunda tüm Python, Node komutlarını ve indirilebilir Ubuntu 24.04 ortamını çalıştırır.
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        onUpdatePreferences({ executionEnvironment: 'local_bridge' });
                        showToast('Yerel Sunucu / Termux Köprüsü seçildi.');
                      }}
                      className={`rounded-xl border p-3.5 text-left transition-colors ${
                        preferences.executionEnvironment === 'local_bridge'
                          ? 'border-violet-500 bg-violet-500/10'
                          : 'border-zinc-800 hover:bg-white/[0.03]'
                      }`}
                    >
                      <div className="text-xs font-semibold text-zinc-100">Yerel Cihaz / Termux Köprüsü (İsteğe Bağlı)</div>
                      <div className="mt-1 text-[11.5px] text-zinc-400">
                        Yalnızca kendi Android telefonunuzdaki Termux veya bilgisayarınızdaki (127.0.0.1:3456) yerel dosyalara erişmek için gereklidir.
                      </div>
                    </button>
                  </div>
                </div>

                <div className="p-4 space-y-2.5">
                  <div className="text-[13.5px] font-medium text-zinc-100">Sunucu Bağlantı Testi</div>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <input
                      type="text"
                      value={preferences.localBridgeUrl}
                      onChange={(e) => onUpdatePreferences({ localBridgeUrl: e.target.value })}
                      className="w-full min-w-0 sm:flex-1 rounded-lg border bg-black/50 px-3 py-2 font-mono text-xs text-zinc-100 outline-none"
                      style={{ borderColor: 'var(--oc-border-strong)' }}
                    />
                    <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={testBuiltinServer}
                        className="shrink-0 whitespace-nowrap rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20"
                      >
                        Dahili Sunucu
                      </button>
                      <button
                        type="button"
                        onClick={testLocalBridge}
                        className="shrink-0 whitespace-nowrap rounded-lg border px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-white/[0.06]"
                        style={{ borderColor: 'var(--oc-border-strong)' }}
                      >
                        Termux Test
                      </button>
                    </div>
                  </div>
                  {bridgeTestResult && (
                    <p className="text-xs leading-relaxed text-zinc-300 break-words">{bridgeTestResult}</p>
                  )}
                </div>

                <div className="flex items-center justify-between gap-3 sm:gap-4 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-medium text-zinc-100">Sandbox dosyalarını sıfırla</div>
                    <div className="mt-0.5 text-xs text-zinc-500 leading-relaxed">
                      Çalışma alanındaki sanal dosyaları temizler ve başlangıç durumuna döndürür
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onResetVirtualFiles();
                      showToast('Çalışma alanı dosyaları sıfırlandı.');
                    }}
                    className="shrink-0 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs text-zinc-300 hover:bg-white/[0.06]"
                    style={{ borderColor: 'var(--oc-border-strong)' }}
                  >
                    Sıfırla
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* EXPERIMENTAL TAB */}
          {activeTab === 'experimental' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-semibold text-zinc-100">Deneysel</h2>
                <p className="mt-1 text-[13px] text-zinc-500">Çalışma motorunu doğrudan etkileyen deneysel özellikler</p>
              </div>
              <div
                className="divide-y rounded-xl border"
                style={{ borderColor: 'var(--oc-border)', backgroundColor: 'var(--oc-bg-elevated)' }}
              >
                {[
                  { key: 'experimentalCodeMode' as const, title: 'Code Mode Motoru', desc: 'Çoklu dosya okuma, arama ve düzenleme işlemlerini tek birleşik betikte çalıştırarak bağlamı korur; kapatılırsa ajanlar tekil araçları kullanır' },
                  { key: 'experimentalCodeModeTimeline' as const, title: 'Yeni Code Mode zaman çizelgesi', desc: 'Gelişmiş satır içi araç rozetleri ve genişletilebilir işlem detayları' },
                ].map((item) => (
                  <div key={item.key} className="flex items-center justify-between gap-3 sm:gap-4 p-4">
                    <div className="min-w-0 flex-1">
                      <div className="text-[13.5px] font-medium text-zinc-100">{item.title}</div>
                      <div className="mt-0.5 text-xs text-zinc-500 leading-relaxed">{item.desc}</div>
                    </div>
                    <SwitchToggle
                      checked={preferences[item.key]}
                      onChange={(val) => {
                        onUpdatePreferences({ [item.key]: val });
                        showToast(`${item.title} ${val ? 'etkinleştirildi' : 'kapatıldı'}.`);
                      }}
                      label={item.title}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ABOUT TAB */}
          {activeTab === 'about' && (
            <div className="flex flex-col items-center justify-center py-10 text-center space-y-4">
              <div className="text-xs text-zinc-500">Sürüm 2.8.7</div>
              <div className="text-xs text-zinc-500">MIT Lisansı altında yayınlanır</div>
              <OpenCodeLogo size="md" className="my-2" />
              <div className="max-w-md space-y-2 text-xs text-zinc-400 leading-relaxed">
                <p>thdxr, adamdottiv, rekram1-node, kitlangton, kendallgit, jayair, fawang, brendanevich, marcusschiesser, brianw, kornelski, avm, anthony-keller ve topluluktaki dostları tarafından yazıldı.</p>
                <p className="text-zinc-500">www.opencode.ai</p>
              </div>
            </div>
          )}
        </div>
      </main>

      {/* All Providers Search Directory Modal */}
      <AnimatedModal
        isOpen={showAllProvidersModal}
        onClose={() => setShowAllProvidersModal(false)}
        zIndexClass="z-[60]"
        ariaLabel="Tüm sağlayıcılar"
        className="flex w-full max-w-lg flex-col rounded-xl border shadow-2xl max-h-[calc(100dvh-2rem)]"
        style={{ backgroundColor: 'var(--oc-bg-elevated)', borderColor: 'var(--oc-border-strong)' }}
      >
            <div className="flex items-center justify-between border-b px-4 py-3" style={{ borderColor: 'var(--oc-border)' }}>
              <span className="text-sm font-semibold text-zinc-100">
                {isEn
                  ? `Providers (${formatNumberTr(PROVIDERS_CATALOG.length)})`
                  : `Sağlayıcılar (${formatNumberTr(PROVIDERS_CATALOG.length)})`}
              </span>
              <button
                type="button"
                onClick={() => setShowAllProvidersModal(false)}
                className="text-zinc-400 hover:text-zinc-100"
                aria-label="Kapat"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex items-center gap-2 border-b px-3 py-2" style={{ borderColor: 'var(--oc-border)' }}>
              <Search className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
              <input
                type="text"
                value={providerSearch}
                onChange={(e) => setProviderSearch(e.target.value)}
                placeholder={isEn ? 'Search 331 providers by name or ID...' : '331 sağlayıcı arasında ad veya ID ara...'}
                autoFocus
                className="w-full bg-transparent text-xs text-zinc-100 outline-none"
              />
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {filteredAllProviders.slice(0, 100).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setShowAllProvidersModal(false);
                    openConnectDialog(p);
                  }}
                  className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs text-zinc-200 hover:bg-white/[0.06]"
                >
                  <div className="min-w-0">
                    <div className="font-medium truncate">{p.name}</div>
                    <div className="font-mono text-[10.5px] text-zinc-500 truncate">
                      {p.id} · {p.defaultBaseUrl}
                    </div>
                  </div>
                  {isProviderConnected(connectedProviders, p.id) ? (
                    <span className="text-emerald-400 shrink-0">{isEn ? 'Connected' : 'Bağlı'}</span>
                  ) : (
                    <span className="text-zinc-500 shrink-0">+ {isEn ? 'Connect' : 'Bağlan'}</span>
                  )}
                </button>
              ))}
              {filteredAllProviders.length > 100 && (
                <div className="px-3 py-2 text-center text-[11px] text-zinc-500">
                  {formatNumberTr(filteredAllProviders.length)} sağlayıcı eşleşti (ilk 100 gösteriliyor). Daraltmak için arama yapın.
                </div>
              )}
              {filteredAllProviders.length === 0 && (
                <div className="px-3 py-6 text-center text-xs text-zinc-500">
                  {isEn ? 'No matching providers found.' : 'Eşleşen sağlayıcı bulunamadı.'}
                </div>
              )}
            </div>
      </AnimatedModal>

      {/* Provider API Key Connect Dialog */}
      <AnimatedModal
        isOpen={Boolean(connectTarget)}
        onClose={() => {
          setConnectTarget(null);
          setConnectError(null);
        }}
        zIndexClass="z-[60]"
        ariaLabel="Sağlayıcı bağla"
        className="w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-xl border shadow-2xl"
        style={{ backgroundColor: 'var(--oc-bg-elevated)', borderColor: 'var(--oc-border-strong)' }}
      >
        {connectTarget && (
          <form onSubmit={handleSaveConnect} className="p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-violet-400" />
                <h3 className="text-sm font-semibold text-zinc-100">{connectTarget.name} Bağla</h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setConnectTarget(null);
                  setConnectError(null);
                }}
                className="text-zinc-400 hover:text-zinc-100"
                aria-label="Kapat"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {connectTarget.docsHint && <p className="text-xs text-zinc-400">{connectTarget.docsHint}</p>}

            <div className="space-y-1.5">
              <label className="text-xs text-zinc-300">API Anahtarı</label>
              <input
                type="password"
                value={apiKeyInput}
                onChange={(e) => {
                  setApiKeyInput(e.target.value);
                  if (connectError) setConnectError(null);
                }}
                placeholder={connectTarget.keyPlaceholder || 'API anahtarınızı girin'}
                autoFocus
                className="w-full rounded-lg border bg-black/60 px-3 py-2 font-mono text-xs text-zinc-100 outline-none focus:border-violet-500"
                style={{ borderColor: 'var(--oc-border-strong)' }}
              />
              {connectError && <p className="text-xs text-rose-400">{connectError}</p>}
            </div>

            <div className="space-y-1.5">
              <label className="text-xs text-zinc-300">Base URL (Opsiyonel)</label>
              <input
                type="text"
                value={baseUrlInput}
                onChange={(e) => setBaseUrlInput(e.target.value)}
                className="w-full rounded-lg border bg-black/60 px-3 py-2 font-mono text-xs text-zinc-300 outline-none"
                style={{ borderColor: 'var(--oc-border-strong)' }}
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setConnectTarget(null);
                  setConnectError(null);
                }}
                className="rounded-lg border px-3 py-1.5 text-xs text-zinc-300 hover:bg-white/[0.05]"
                style={{ borderColor: 'var(--oc-border-strong)' }}
              >
                İptal
              </button>
              <button
                type="submit"
                className="rounded-lg bg-zinc-100 px-3.5 py-1.5 text-xs font-medium text-black hover:bg-white"
              >
                Kaydet ve Bağlan
              </button>
            </div>
          </form>
        )}
      </AnimatedModal>

      {/* Custom Model Modal */}
      <AnimatedModal
        isOpen={customModelOpen}
        onClose={() => setCustomModelOpen(false)}
        zIndexClass="z-[60]"
        ariaLabel="Özel model ekle"
        className="w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-xl border shadow-2xl"
        style={{ backgroundColor: 'var(--oc-bg-elevated)', borderColor: 'var(--oc-border-strong)' }}
      >
          <form onSubmit={handleCreateCustomModel} className="p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-zinc-100">Özel Model Ekle</h3>
              <button type="button" onClick={() => setCustomModelOpen(false)} className="text-zinc-400">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs text-zinc-400">Model ID</label>
                <input
                  type="text"
                  required
                  value={cmId}
                  onChange={(e) => setCmId(e.target.value)}
                  placeholder="örn. qwen/qwen3-235b-a22b"
                  className="mt-1 w-full rounded-lg border bg-black/60 px-3 py-2 font-mono text-xs text-zinc-100 outline-none"
                  style={{ borderColor: 'var(--oc-border-strong)' }}
                />
              </div>
              <div>
                <label className="text-xs text-zinc-400">Görünen Ad</label>
                <input
                  type="text"
                  value={cmName}
                  onChange={(e) => setCmName(e.target.value)}
                  placeholder="örn. Qwen 3 235B"
                  className="mt-1 w-full rounded-lg border bg-black/60 px-3 py-2 text-xs text-zinc-100 outline-none"
                  style={{ borderColor: 'var(--oc-border-strong)' }}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-zinc-400">Sağlayıcı</label>
                  <select
                    value={cmProviderId}
                    onChange={(e) => setCmProviderId(e.target.value)}
                    className="mt-1 w-full rounded-lg border bg-black/60 px-2.5 py-2 text-xs text-zinc-100 outline-none"
                    style={{ borderColor: 'var(--oc-border-strong)' }}
                  >
                    {PROVIDERS_CATALOG.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs text-zinc-400">Bağlam Penceresi</label>
                  <input
                    type="number"
                    value={cmContext}
                    onChange={(e) => setCmContext(e.target.value)}
                    className="mt-1 w-full rounded-lg border bg-black/60 px-3 py-2 font-mono text-xs text-zinc-100 outline-none"
                    style={{ borderColor: 'var(--oc-border-strong)' }}
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-4 pt-1 text-xs text-zinc-300">
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={cmReasoning} onChange={(e) => setCmReasoning(e.target.checked)} />
                  <span>Akıl yürütme</span>
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={cmTools} onChange={(e) => setCmTools(e.target.checked)} />
                  <span>Araç çağrısı</span>
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={cmFree} onChange={(e) => setCmFree(e.target.checked)} />
                  <span>Ücretsiz etiket</span>
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCustomModelOpen(false)}
                className="rounded-lg border px-3 py-1.5 text-xs text-zinc-300"
                style={{ borderColor: 'var(--oc-border-strong)' }}
              >
                İptal
              </button>
              <button type="submit" className="rounded-lg bg-zinc-100 px-3.5 py-1.5 text-xs font-medium text-black">
                Model Ekle
              </button>
            </div>
          </form>
      </AnimatedModal>

      {/* Action Confirmation Toast */}
      {actionToast && (
        <div
          role="status"
          className="fixed bottom-4 left-4 right-4 sm:left-auto sm:bottom-5 sm:right-5 z-[70] flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-medium text-zinc-100 shadow-2xl"
          style={{
            backgroundColor: 'var(--oc-bg-elevated)',
            borderColor: 'var(--oc-border-strong)',
          }}
        >
          <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
          <span className="truncate">{actionToast}</span>
        </div>
      )}
    </AnimatedOverlay>
  );
};
