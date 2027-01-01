import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  GitBranch,
  Globe,
  KeyRound,
  Layers,
  Loader2,
  Plus,
  Search,
  Settings2,
  Sparkles,
  Trash2,
  Unplug,
  Webhook,
  Wrench,
  X,
} from 'lucide-react';
import {
  CustomIntegrationKind,
  GitHubRepoSummary,
  InstalledIntegration,
  McpToolSchema,
  OAuthProviderId,
  PluginCatalogItem,
  PluginCategory,
  WorkerPresetId,
} from '../types/opencode';
import { OFFICIAL_PLUGINS_CATALOG, PLUGIN_CATEGORIES } from '../data/pluginsCatalog';
import { discoverRemoteMcpTools, importOpenApiSpec } from '../services/integrationsService';
import {
  copyCodeToClipboard,
  openExternalOAuthUrl,
  PROVIDER_TOKEN_URLS,
  verifyAndConnectProviderToken,
} from '../services/oauthClient';
import { hasAndroidWebBridge } from '../services/webSearch';
import { AnimatedModal } from './MotionSystem';

interface PluginsHubProps {
  integrations: InstalledIntegration[];
  onChangeIntegrations: (next: InstalledIntegration[]) => void;
  projectMemoryMarkdown: string;
  onChangeProjectMemory: (next: string) => void;
  onNotifyToast: (msg: string) => void;
  onToggleGithubDownloadExtension?: (enabled: boolean) => void;
}

const WORKER_LABELS: Array<{ id: WorkerPresetId; label: string }> = [
  { id: 'planner', label: 'Planner' },
  { id: 'explorer', label: 'Explorer' },
  { id: 'coder_main', label: 'Coder-Main' },
  { id: 'coder_fast', label: 'Coder-Fast' },
  { id: 'reviewer', label: 'Reviewer' },
  { id: 'runner_usb', label: 'Runner / USB' },
];

export const PluginsHub: React.FC<PluginsHubProps> = ({
  integrations,
  onChangeIntegrations,
  projectMemoryMarkdown,
  onChangeProjectMemory,
  onNotifyToast,
  onToggleGithubDownloadExtension,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<PluginCategory>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [addModalOpen, setAddModalOpen] = useState(false);

  // Config modal draft state
  const [draftConfig, setDraftConfig] = useState<Record<string, string>>({});
  const [draftWorkers, setDraftWorkers] = useState<WorkerPresetId[]>([]);
  const [draftMemoryMd, setDraftMemoryMd] = useState(projectMemoryMarkdown);
  const [showAdvancedConfig, setShowAdvancedConfig] = useState(false);

  const [oauthBusy, setOauthBusy] = useState(false);
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [fetchedRepos, setFetchedRepos] = useState<GitHubRepoSummary[]>([]);

  // Custom Integration Add Modal state
  const [customTab, setCustomTab] = useState<CustomIntegrationKind>('remote_mcp');
  const [customName, setCustomName] = useState('');
  const [customDesc, setCustomDesc] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const [customToken, setCustomToken] = useState('');
  const [customHeader, setCustomHeader] = useState('Authorization');
  const [customMethod, setCustomMethod] = useState<'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'>('POST');
  const [customToolName, setCustomToolName] = useState('custom_api_call');
  const [openApiJsonInput, setOpenApiJsonInput] = useState('');
  const [discoveredTools, setDiscoveredTools] = useState<McpToolSchema[]>([]);
  const [discoverBusy, setDiscoverBusy] = useState(false);
  const [discoverMsg, setDiscoverMsg] = useState<string | null>(null);
  const [customWorkers, setCustomWorkers] = useState<WorkerPresetId[]>([
    'coder_main',
    'explorer',
    'reviewer',
    'runner_usb',
  ]);

  const catalogById = useMemo(() => {
    const map = new Map<string, PluginCatalogItem>();
    OFFICIAL_PLUGINS_CATALOG.forEach((c) => map.set(c.id, c));
    return map;
  }, []);

  const connectedCount = useMemo(
    () => integrations.filter((i) => i.connected).length,
    [integrations]
  );

  const filteredIntegrations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return integrations.filter((item) => {
      if (activeCategory !== 'all' && item.category !== activeCategory) {
        return false;
      }
      if (!q) return true;
      const catItem = item.catalogId ? catalogById.get(item.catalogId) : undefined;
      return (
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        (catItem?.subtitle.toLowerCase().includes(q) ?? false) ||
        item.tools.some((t) => t.name.toLowerCase().includes(q))
      );
    });
  }, [integrations, activeCategory, searchQuery, catalogById]);

  const editingItem = useMemo(
    () => integrations.find((i) => i.id === editingId) ?? null,
    [integrations, editingId]
  );
  const editingCatalog = editingItem?.catalogId ? catalogById.get(editingItem.catalogId) : undefined;

  const resolveEffectiveOAuthProvider = (
    item: InstalledIntegration | null,
    catalog: PluginCatalogItem | undefined,
    cfg: Record<string, string>
  ): OAuthProviderId | null => {
    if (!item || !catalog?.oauthProvider) return null;
    if (item.id === 'issue_trackers') {
      const plat = cfg.platform || 'linear';
      if (plat === 'linear') return 'linear';
      if (plat === 'notion') return 'notion';
      return null;
    }
    if (item.id === 'vercel_cloudflare') {
      const plat = cfg.platform || 'vercel';
      return plat === 'vercel' ? 'vercel' : null;
    }
    return catalog.oauthProvider;
  };

  const editingOAuthProvider = resolveEffectiveOAuthProvider(
    editingItem,
    editingCatalog,
    draftConfig
  );

  const openConfigModal = (item: InstalledIntegration) => {
    setEditingId(item.id);
    setDraftConfig({ ...(item.config || {}) });
    setDraftWorkers([...item.targetWorkers]);
    setDraftMemoryMd(projectMemoryMarkdown);
    setShowAdvancedConfig(false);
    setOauthBusy(false);
    setOauthError(null);
    try {
      const savedRepos = item.config?.reposPreview ? (JSON.parse(item.config.reposPreview) as GitHubRepoSummary[]) : [];
      setFetchedRepos(Array.isArray(savedRepos) ? savedRepos : []);
    } catch {
      setFetchedRepos([]);
    }
  };

  const handleSaveConfig = (connectNow: boolean) => {
    if (!editingItem) return;
    if (editingItem.id === 'agent_memory') {
      onChangeProjectMemory(draftMemoryMd);
    }
    if (editingItem.id === 'github_sidebar' && onToggleGithubDownloadExtension) {
      onToggleGithubDownloadExtension(connectNow);
    }
    const nextCfg: Record<string, string> = connectNow
      ? { ...draftConfig }
      : { ...draftConfig, oauthConnected: '', oauthAccount: '' };
    const next = integrations.map((item) =>
      item.id === editingItem.id
        ? {
            ...item,
            connected: connectNow,
            config: nextCfg,
            targetWorkers: draftWorkers,
            connectedAt: connectNow ? item.connectedAt || Date.now() : item.connectedAt,
            endpointUrl: nextCfg.mcpUrl || nextCfg.projectUrl || nextCfg.url || item.endpointUrl,
            authToken: nextCfg.authToken || nextCfg.apiKey || nextCfg.token || (connectNow ? item.authToken : ''),
          }
        : item
    );
    onChangeIntegrations(next);
    setEditingId(null);
    onNotifyToast(
      connectNow
        ? `${editingItem.name} bağlandı (${draftWorkers.length} işçi yetkili).`
        : `${editingItem.name} bağlantısı kesildi.`
    );
  };

  const resetAddModal = () => {
    setCustomName('');
    setCustomDesc('');
    setCustomUrl('');
    setCustomToken('');
    setCustomHeader('Authorization');
    setCustomMethod('POST');
    setCustomToolName('custom_api_call');
    setOpenApiJsonInput('');
    setDiscoveredTools([]);
    setDiscoverMsg(null);
    setCustomWorkers(['coder_main', 'explorer', 'reviewer', 'runner_usb']);
  };

  const handleDiscoverMcp = async () => {
    if (!customUrl.trim()) {
      setDiscoverMsg('Lütfen geçerli bir https:// MCP sunucu adresi girin.');
      return;
    }
    setDiscoverBusy(true);
    setDiscoverMsg(null);
    const res = await discoverRemoteMcpTools(customUrl.trim(), customToken.trim(), customHeader.trim() || 'Authorization');
    setDiscoverBusy(false);
    if (res.ok) {
      setDiscoveredTools(res.tools);
      setDiscoverMsg(
        res.tools.length > 0
          ? `${res.tools.length} MCP aracı otomatik keşfedildi (tools/list).`
          : 'Sunucuya bağlanıldı ancak tools/list boş döndü.'
      );
    } else {
      setDiscoverMsg(`Keşif hatası: ${res.error || 'Sunucuya erişilemedi'}`);
    }
  };

  const handleParseOpenApi = async () => {
    if (!customUrl.trim() && !openApiJsonInput.trim()) {
      setDiscoverMsg('OpenAPI JSON URL adresi girin veya ham JSON şemasını yapıştırın.');
      return;
    }
    setDiscoverBusy(true);
    setDiscoverMsg(null);
    const res = await importOpenApiSpec({
      url: customUrl.trim() || undefined,
      rawJson: openApiJsonInput.trim() || undefined,
    });
    setDiscoverBusy(false);
    if (res.ok) {
      setDiscoveredTools(res.tools);
      if (!customName.trim() && res.title) setCustomName(res.title);
      if (!customDesc.trim() && res.description) setCustomDesc(res.description);
      if (res.baseUrl) setCustomUrl(res.baseUrl);
      setDiscoverMsg(`${res.tools.length} API uç noktası ajan aracına dönüştürüldü.`);
    } else {
      setDiscoverMsg(`Şema hatası: ${res.error || 'Geçersiz OpenAPI JSON'}`);
    }
  };

  const handleSaveCustomIntegration = () => {
    const cleanName = customName.trim();
    if (!cleanName) {
      setDiscoverMsg('Entegrasyon adı zorunludur.');
      return;
    }
    if (!customUrl.trim()) {
      setDiscoverMsg('Uç nokta (Endpoint / MCP URL) zorunludur.');
      return;
    }

    let toolsToSave: McpToolSchema[] = discoveredTools;
    if (customTab === 'webhook_rest') {
      const tName = customToolName.trim().replace(/[^a-zA-Z0-9_-]/g, '_') || 'custom_api_call';
      toolsToSave = [
        {
          name: tName,
          description: customDesc.trim() || `${customMethod} ${customUrl.trim()} çağrısı yapar`,
          httpMethod: customMethod,
          endpointPath: '',
          inputSchema: {
            type: 'object',
            properties: {
              body: { type: 'object', description: 'Gönderilecek JSON gövde veya sorgu parametreleri' },
            },
          },
        },
      ];
    } else if (toolsToSave.length === 0) {
      setDiscoverMsg(
        customTab === 'remote_mcp'
          ? 'Önce "Sunucudaki Araçları Keşfet" butonuna basarak tools/list çekin.'
          : 'Önce "Şemayı Çözümle" butonuna basarak OpenAPI uç noktalarını çıkarın.'
      );
      return;
    }

    const newItem: InstalledIntegration = {
      id: `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      description:
        customDesc.trim() ||
        (customTab === 'remote_mcp'
          ? `Uzak MCP sunucusu (${customUrl.trim()})`
          : customTab === 'openapi_json'
            ? `OpenAPI şeması (${toolsToSave.length} araç)`
            : `${customMethod} REST / Webhook aracı`),
      category: 'custom_mcp',
      kind: customTab,
      connected: true,
      endpointUrl: customUrl.trim(),
      authToken: customToken.trim(),
      apiKeyHeader: customHeader.trim() || 'Authorization',
      httpMethod: customMethod,
      config: {
        url: customUrl.trim(),
        authToken: customToken.trim(),
      },
      tools: toolsToSave,
      targetWorkers: customWorkers,
      connectedAt: Date.now(),
    };

    onChangeIntegrations([newItem, ...integrations]);
    setAddModalOpen(false);
    resetAddModal();
    onNotifyToast(`${newItem.name} eklendi ve ${newItem.tools.length} araç aktif edildi.`);
  };

  const handleRemoveCustom = (id: string) => {
    const target = integrations.find((i) => i.id === id);
    onChangeIntegrations(integrations.filter((i) => i.id !== id));
    if (target) onNotifyToast(`${target.name} kaldırıldı.`);
  };

  const toggleWorkerInList = (
    list: WorkerPresetId[],
    setter: (next: WorkerPresetId[]) => void,
    wId: WorkerPresetId
  ) => {
    setter(list.includes(wId) ? list.filter((x) => x !== wId) : [...list, wId]);
  };

  return (
    <div className="space-y-4">
      {/* Store Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-zinc-100">Eklenti & MCP Entegrasyon Mağazası</h3>
            <span className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10.5px] font-medium text-emerald-300">
              {connectedCount} Bağlı
            </span>
          </div>
          <p className="mt-0.5 text-xs text-zinc-500">
            Bağlanan her eklentinin araçları otomatik olarak Orkestratör Studio ve seçili işçi havuzuna eklenir.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            resetAddModal();
            setAddModalOpen(true);
          }}
          className="flex w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg bg-violet-500/90 px-3 py-2 sm:py-1.5 text-xs font-medium text-white hover:bg-violet-400 transition-colors shrink-0 whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Yeni MCP / Eklenti Ekle</span>
        </button>
      </div>

      {/* Search + Category Filter Bar */}
      <div className="space-y-2.5">
        <div
          className="flex items-center gap-2 rounded-lg border px-3 py-2"
          style={{ backgroundColor: 'var(--oc-bg-input)', borderColor: 'var(--oc-border)' }}
        >
          <Search className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Eklenti veya MCP ara..."
            aria-label="Eklenti veya MCP ara"
            className="w-full bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="text-zinc-500 hover:text-zinc-300"
              aria-label="Aramayı temizle"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto whitespace-nowrap pb-1">
          {PLUGIN_CATEGORIES.map((cat) => {
            const active = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategory(cat.id)}
                className={`rounded-lg border px-3 py-1.5 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'border-violet-500/50 bg-violet-500/20 text-violet-200'
                    : 'border-zinc-800 bg-black/30 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Cards Grid */}
      {filteredIntegrations.length === 0 ? (
        <div
          className="rounded-xl border p-6 text-center text-xs text-zinc-500"
          style={{ borderColor: 'var(--oc-border)', backgroundColor: 'var(--oc-bg-elevated)' }}
        >
          Eşleşen eklenti veya MCP entegrasyonu bulunamadı.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {filteredIntegrations.map((item) => {
            const catItem = item.catalogId ? catalogById.get(item.catalogId) : undefined;
            const isCustom = item.kind !== 'catalog';
            return (
              <div
                key={item.id}
                className={`flex flex-col justify-between gap-3 rounded-xl border p-3.5 transition-colors ${
                  item.connected
                    ? 'border-emerald-500/35 bg-emerald-500/[0.04]'
                    : 'border-zinc-800/90'
                }`}
                style={item.connected ? undefined : { backgroundColor: 'var(--oc-bg-elevated)' }}
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[13px] font-semibold text-zinc-100 break-words">
                          {item.name}
                        </span>
                        {item.connected && item.config?.oauthAccount && (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9.5px] font-mono text-emerald-300 whitespace-nowrap">
                            {item.config.oauthAccount}
                          </span>
                        )}
                        {catItem?.badge && (
                          <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[9.5px] font-medium text-zinc-400 whitespace-nowrap">
                            {catItem.badge}
                          </span>
                        )}
                        {isCustom && (
                          <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-[9.5px] font-medium text-violet-300 whitespace-nowrap">
                            {item.kind === 'remote_mcp'
                              ? 'Uzak MCP'
                              : item.kind === 'openapi_json'
                                ? 'OpenAPI'
                                : 'REST / Webhook'}
                          </span>
                        )}
                      </div>
                      {catItem?.subtitle && (
                        <div className="mt-0.5 text-[11px] font-mono text-zinc-500 truncate">
                          {catItem.subtitle}
                        </div>
                      )}
                    </div>

                    <span
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium shrink-0 ${
                        item.connected
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                          : 'border-zinc-700/80 bg-zinc-900/70 text-zinc-400'
                      }`}
                    >
                      {item.connected ? (
                        <>
                          <CheckCircle2 className="h-3 w-3" />
                          Bağlı
                        </>
                      ) : (
                        'Kurulu Değil'
                      )}
                    </span>
                  </div>

                  <p className="text-[11.5px] leading-relaxed text-zinc-400">
                    {item.description}
                  </p>

                  {/* Tools & Worker targets summary */}
                  <div className="flex flex-wrap items-center gap-1 pt-0.5">
                    {item.tools.slice(0, 3).map((t) => (
                      <span
                        key={t.name}
                        className="rounded border border-zinc-800 bg-black/40 px-1.5 py-0.5 font-mono text-[9.5px] text-zinc-400"
                      >
                        {t.name}
                      </span>
                    ))}
                    {item.tools.length > 3 && (
                      <span className="text-[9.5px] text-zinc-500">+{item.tools.length - 3} araç</span>
                    )}
                    {item.tools.length === 0 && (
                      <span className="rounded border border-zinc-800 bg-black/40 px-1.5 py-0.5 font-mono text-[9.5px] text-zinc-400">
                        otomatik çalışma zamanı
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 border-t border-white/[0.05] pt-2.5">
                  <span className="min-w-0 flex-1 truncate text-[10px] text-zinc-500">
                    İşçiler: {item.targetWorkers.map((w) => WORKER_LABELS.find((wl) => wl.id === w)?.label || w).join(', ')}
                  </span>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {isCustom && (
                      <button
                        type="button"
                        onClick={() => handleRemoveCustom(item.id)}
                        className="rounded-lg border border-zinc-800 p-1.5 text-zinc-500 hover:border-rose-500/40 hover:text-rose-400"
                        aria-label={`${item.name} entegrasyonunu sil`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openConfigModal(item)}
                      className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 sm:py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                        item.connected
                          ? 'border-zinc-700 bg-white/[0.06] text-zinc-200 hover:bg-white/[0.12]'
                          : 'border-violet-500/40 bg-violet-500/15 text-violet-200 hover:bg-violet-500/25'
                      }`}
                    >
                      <Settings2 className="h-3 w-3 shrink-0" />
                      <span>{item.connected ? 'Yapılandır' : 'Bağla / Yapılandır'}</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* CONFIGURE EXISTING INTEGRATION MODAL */}
      <AnimatedModal
        isOpen={Boolean(editingItem)}
        onClose={() => setEditingId(null)}
        zIndexClass="z-[70]"
        ariaLabel="Eklenti ayarları"
        className="w-full max-w-lg max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-xl border p-5 space-y-4 shadow-2xl"
        style={{ backgroundColor: 'var(--oc-bg-elevated)', borderColor: 'var(--oc-border-strong)' }}
      >
        {editingItem && (
          <>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="text-sm font-semibold text-zinc-100">{editingItem.name}</h4>
                <p className="mt-0.5 text-xs text-zinc-400">{editingItem.description}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingId(null);
                }}
                className="text-zinc-400 hover:text-zinc-200"
                aria-label="Kapat"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Platform selector stays visible at top when a card supports multiple backends (e.g. Linear/Notion/Jira or Vercel/Cloudflare) */}
            {editingCatalog &&
              editingCatalog.oauthProvider &&
              editingCatalog.configFields
                .filter((f) => f.type === 'select')
                .map((field) => (
                  <div key={field.key} className="space-y-1">
                    <label className="block text-[11px] font-medium text-zinc-300">
                      {field.label}
                    </label>
                    <select
                      value={draftConfig[field.key] ?? field.defaultValue ?? ''}
                      onChange={(e) => {
                        setOauthError(null);
                        setDraftConfig((prev) => ({ ...prev, [field.key]: e.target.value }));
                      }}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 outline-none"
                    >
                      {field.options?.map((opt) => (
                        <option key={opt.value} value={opt.value} className="bg-zinc-900">
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}

            {/* PRIMARY ZERO-CONFIG TOKEN / DIRECT-LINK OAUTH SECTION */}
            {editingOAuthProvider && (
              <div className="rounded-xl border border-violet-500/30 bg-violet-500/[0.06] p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-zinc-100">
                      Hızlı Tarayıcı Bağlantısı (Gizli Anahtar / Client ID Gerekmez)
                    </div>
                    <div className="text-[11px] text-zinc-400">
                      {PROVIDER_TOKEN_URLS[editingOAuthProvider]?.hint ||
                        'Resmi sayfadan token oluşturup aşağıya yapıştırın.'}
                    </div>
                  </div>
                  {draftConfig.oauthConnected === 'true' && (
                    <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10.5px] font-medium text-emerald-300">
                      <CheckCircle2 className="h-3 w-3" />
                      <span>{draftConfig.oauthAccount || 'Bağlı'}</span>
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const meta = PROVIDER_TOKEN_URLS[editingOAuthProvider];
                      if (meta?.url) openExternalOAuthUrl(meta.url);
                    }}
                    className="flex flex-1 min-w-[200px] items-center justify-center gap-2 rounded-lg bg-zinc-100 px-3.5 py-2 text-xs font-semibold text-black hover:bg-white transition-colors"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>
                      {PROVIDER_TOKEN_URLS[editingOAuthProvider]?.name
                        ? `${PROVIDER_TOKEN_URLS[editingOAuthProvider].name} Token Sayfasını Aç`
                        : 'Token Oluşturma Sayfasını Aç'}
                    </span>
                  </button>

                  {draftConfig.oauthConnected === 'true' && (
                    <button
                      type="button"
                      onClick={() => {
                        setDraftConfig((prev) => ({
                          ...prev,
                          oauthConnected: '',
                          oauthAccount: '',
                          token: '',
                          reposPreview: '',
                        }));
                        setFetchedRepos([]);
                        onNotifyToast('Bağlantı kesildi.');
                      }}
                      className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-[11px] font-medium text-rose-300 hover:bg-rose-500/20"
                    >
                      Bağlantıyı Kes
                    </button>
                  )}
                </div>

                {/* Instant Token Input & Verify */}
                <div className="space-y-2 pt-1 border-t border-white/[0.06]">
                  <label className="block text-[11px] font-medium text-zinc-300">
                    Oluşturulan Token / Anahtarı Yapıştırın ve Bağlayın
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="password"
                      value={draftConfig.token || draftConfig.authToken || ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDraftConfig((prev) => ({ ...prev, token: val, authToken: val }));
                      }}
                      placeholder={
                        editingOAuthProvider === 'github'
                          ? 'github_pat_... veya ghp_...'
                          : editingOAuthProvider === 'supabase'
                            ? 'sbp_... veya jwt anahtarı'
                            : 'Token / API anahtarını buraya yapıştırın'
                      }
                      className="min-w-0 flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-mono text-zinc-100 placeholder:text-zinc-600 outline-none"
                    />
                    <button
                      type="button"
                      disabled={oauthBusy}
                      onClick={async () => {
                        const tok = (draftConfig.token || draftConfig.authToken || '').trim();
                        if (!tok) {
                          setOauthError('Lütfen geçerli bir token yapıştırın.');
                          return;
                        }
                        setOauthBusy(true);
                        setOauthError(null);
                        const res = await verifyAndConnectProviderToken(editingOAuthProvider, tok);
                        setOauthBusy(false);
                        if (res.ok) {
                          const reposJson = res.repos && res.repos.length > 0 ? JSON.stringify(res.repos) : '';
                          const firstRepo = res.repos && res.repos.length > 0 ? res.repos[0].full_name : '';
                          const nextCfg = {
                            ...draftConfig,
                            oauthConnected: 'true',
                            oauthAccount: res.accountLabel,
                            token: tok,
                            authToken: tok,
                            ...(reposJson ? { reposPreview: reposJson } : {}),
                            ...(!draftConfig.defaultRepo && firstRepo ? { defaultRepo: firstRepo } : {}),
                          };
                          setDraftConfig(nextCfg);
                          if (res.repos) setFetchedRepos(res.repos);
                          onNotifyToast(`${editingItem.name} (${res.accountLabel}) başarıyla bağlandı!`);
                        } else {
                          setOauthError(res.error || 'Token doğrulanamadı.');
                        }
                      }}
                      className="flex w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 shrink-0"
                    >
                      {oauthBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                      <span>Hemen Bağla</span>
                    </button>
                  </div>
                </div>

                {oauthError && (
                  <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                    {oauthError}
                  </div>
                )}

                {/* Auto-fetched GitHub Repositories Quick Picker */}
                {editingOAuthProvider === 'github' && fetchedRepos.length > 0 && (
                  <div className="space-y-1.5 pt-1 border-t border-white/[0.06]">
                    <div className="flex items-center justify-between text-[11px] font-medium text-zinc-300">
                      <span className="inline-flex items-center gap-1.5">
                        <GitBranch className="h-3 w-3 text-emerald-400" />
                        Çekilen Repolar ({fetchedRepos.length})
                      </span>
                      <span className="text-[10px] text-zinc-500">Varsayılan seçmek için dokunun</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                      {fetchedRepos.map((repo) => {
                        const isSelected = draftConfig.defaultRepo === repo.full_name;
                        return (
                          <button
                            key={repo.full_name}
                            type="button"
                            onClick={() =>
                              setDraftConfig((prev) => ({ ...prev, defaultRepo: repo.full_name }))
                            }
                            className={`rounded-md border px-2 py-1 font-mono text-[10.5px] transition-colors ${
                              isSelected
                                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                                : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700'
                            }`}
                          >
                            {repo.full_name}
                            {repo.private ? ' 🔒' : ''}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Dynamic Config Fields: directly visible for non-OAuth cards, collapsed under "Gelişmiş" for OAuth cards */}
            {editingCatalog &&
              editingCatalog.configFields.filter((f) => !(editingCatalog.oauthProvider && f.type === 'select')).length > 0 && (
                editingOAuthProvider ? (
                  <div className="rounded-lg border border-zinc-800/90 bg-black/25">
                    <button
                      type="button"
                      onClick={() => setShowAdvancedConfig((v) => !v)}
                      className="flex w-full items-center justify-between px-3 py-2 text-[11px] font-medium text-zinc-400 hover:text-zinc-200 transition-colors"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <KeyRound className="h-3 w-3" />
                        <span>Gelişmiş: Özel API Anahtarı / URL Gir</span>
                      </span>
                      {showAdvancedConfig ? (
                        <ChevronDown className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5" />
                      )}
                    </button>

                    {showAdvancedConfig && (
                      <div className="space-y-3 border-t border-zinc-800/80 p-3">
                        {editingOAuthProvider === 'github' && (
                          <div className="space-y-1">
                            <label className="block text-[11px] font-medium text-zinc-300">
                              GitHub OAuth App Client ID (Opsiyonel Device Flow)
                            </label>
                            <input
                              type="text"
                              value={draftConfig.oauthClientId ?? ''}
                              onChange={(e) =>
                                setDraftConfig((prev) => ({ ...prev, oauthClientId: e.target.value }))
                              }
                              placeholder="Ov23li..."
                              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-mono text-zinc-100 placeholder:text-zinc-600 outline-none"
                            />
                          </div>
                        )}
                        {editingCatalog.configFields
                          .filter((f) => f.type !== 'select')
                          .map((field) => (
                            <div key={field.key} className="space-y-1">
                              <label className="block text-[11px] font-medium text-zinc-300">
                                {field.label}
                              </label>
                              <input
                                type={field.type === 'password' ? 'password' : 'text'}
                                value={draftConfig[field.key] ?? ''}
                                onChange={(e) =>
                                  setDraftConfig((prev) => ({ ...prev, [field.key]: e.target.value }))
                                }
                                placeholder={field.placeholder}
                                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-mono text-zinc-100 placeholder:text-zinc-600 outline-none"
                              />
                            </div>
                          ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {editingCatalog.configFields
                      .filter((f) => !(editingCatalog.oauthProvider && f.type === 'select'))
                      .map((field) => (
                        <div key={field.key} className="space-y-1">
                          <label className="block text-[11px] font-medium text-zinc-300">
                            {field.label}
                          </label>
                          {field.type === 'select' ? (
                            <select
                              value={draftConfig[field.key] ?? field.defaultValue ?? ''}
                              onChange={(e) =>
                                setDraftConfig((prev) => ({ ...prev, [field.key]: e.target.value }))
                              }
                              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 outline-none"
                            >
                              {field.options?.map((opt) => (
                                <option key={opt.value} value={opt.value} className="bg-zinc-900">
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              type={field.type === 'password' ? 'password' : 'text'}
                              value={draftConfig[field.key] ?? ''}
                              onChange={(e) =>
                                setDraftConfig((prev) => ({ ...prev, [field.key]: e.target.value }))
                              }
                              placeholder={field.placeholder}
                              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-mono text-zinc-100 placeholder:text-zinc-600 outline-none"
                            />
                          )}
                        </div>
                      ))}
                  </div>
                )
              )}

            {/* Custom integration quick URL / Token edit */}
            {editingItem.kind !== 'catalog' && (
              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-zinc-300">Sunucu / Uç Nokta URL</label>
                  <input
                    type="text"
                    value={draftConfig.url ?? editingItem.endpointUrl ?? ''}
                    onChange={(e) => setDraftConfig((prev) => ({ ...prev, url: e.target.value }))}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-mono text-zinc-100 outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-zinc-300">Bearer / API Anahtarı</label>
                  <input
                    type="password"
                    value={draftConfig.authToken ?? editingItem.authToken ?? ''}
                    onChange={(e) => setDraftConfig((prev) => ({ ...prev, authToken: e.target.value }))}
                    placeholder="Opsiyonel token"
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-mono text-zinc-100 outline-none"
                  />
                </div>
              </div>
            )}

            {/* Operator / Agent Memory live Markdown editor */}
            {editingItem.id === 'agent_memory' && (
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-zinc-300">
                  Kalıcı Proje Hafızası (MEMORY.md)
                </label>
                <textarea
                  rows={5}
                  value={draftMemoryMd}
                  onChange={(e) => setDraftMemoryMd(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-mono text-zinc-200 outline-none"
                />
              </div>
            )}

            {/* Worker Permission Assignment */}
            <div className="space-y-1.5">
              <label className="block text-[11px] font-medium text-zinc-300">
                Bu Eklentinin Araçlarına Erişebilecek İşçiler
              </label>
              <div className="flex flex-wrap gap-1.5">
                {WORKER_LABELS.map((wl) => {
                  const selected = draftWorkers.includes(wl.id);
                  return (
                    <button
                      key={wl.id}
                      type="button"
                      onClick={() => toggleWorkerInList(draftWorkers, setDraftWorkers, wl.id)}
                      className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                        selected
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                          : 'border-zinc-800 bg-zinc-950 text-zinc-500 hover:text-zinc-300'
                      }`}
                    >
                      {wl.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {editingCatalog?.docsHint && (
              <div className="rounded-lg border border-zinc-800 bg-black/30 px-3 py-2 text-[11px] font-mono text-zinc-400">
                Referans: {editingCatalog.docsHint}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
              {editingItem.connected ? (
                <button
                  type="button"
                  onClick={() => handleSaveConfig(false)}
                  className="flex items-center gap-1.5 rounded-lg border border-rose-500/40 px-3 py-1.5 text-xs text-rose-300 hover:bg-rose-500/10"
                >
                  <Unplug className="h-3.5 w-3.5" />
                  <span>Bağlantıyı Kes</span>
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(null);
                  }}
                  className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:bg-white/[0.05]"
                >
                  İptal
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveConfig(true)}
                  className="flex items-center gap-1.5 rounded-lg bg-emerald-500/90 px-3.5 py-1.5 text-xs font-medium text-black hover:bg-emerald-400"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Kaydet ve Bağla</span>
                </button>
              </div>
            </div>
          </>
        )}
      </AnimatedModal>

      {/* + YENİ MCP / EKLENTİ EKLE MODAL (3 UNLIMITED METHODS) */}
      <AnimatedModal
        isOpen={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        zIndexClass="z-[70]"
        ariaLabel="Yeni MCP sunucusu ekle"
        className="w-full max-w-xl max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-xl border p-5 space-y-4 shadow-2xl"
        style={{ backgroundColor: 'var(--oc-bg-elevated)', borderColor: 'var(--oc-border-strong)' }}
      >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-violet-400" />
                <h4 className="text-sm font-semibold text-zinc-100">Yeni MCP Sunucusu / Özel API Ekle</h4>
              </div>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="text-zinc-400 hover:text-zinc-200"
                aria-label="Kapat"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* 3 Custom Methods Tabs */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 rounded-lg border border-zinc-800 bg-black/40 p-1">
              {[
                { id: 'remote_mcp' as const, label: 'Uzak MCP (URL)', icon: <Globe className="h-3.5 w-3.5 shrink-0" /> },
                { id: 'openapi_json' as const, label: 'OpenAPI JSON', icon: <Layers className="h-3.5 w-3.5 shrink-0" /> },
                { id: 'webhook_rest' as const, label: 'Webhook / REST', icon: <Webhook className="h-3.5 w-3.5 shrink-0" /> },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setCustomTab(t.id);
                    setDiscoveredTools([]);
                    setDiscoverMsg(null);
                  }}
                  className={`flex items-center justify-center gap-1.5 rounded-md px-2.5 py-2 sm:py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
                    customTab === t.id
                      ? 'bg-violet-500/25 text-violet-200'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {t.icon}
                  <span className="truncate">{t.label}</span>
                </button>
              ))}
            </div>

            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-zinc-300">Servis Adı</label>
                  <input
                    type="text"
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    placeholder={
                      customTab === 'remote_mcp'
                        ? 'ör. Stripe MCP veya Özel Şirket MCP'
                        : customTab === 'openapi_json'
                          ? 'ör. Petstore / İç Servis API'
                          : 'ör. CRM Bildirim Webhook'
                    }
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-zinc-300">Açıklama (Opsiyonel)</label>
                  <input
                    type="text"
                    value={customDesc}
                    onChange={(e) => setCustomDesc(e.target.value)}
                    placeholder="Ajanın bu servisi ne zaman kullanacağı"
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-zinc-300">
                  {customTab === 'remote_mcp'
                    ? 'Uzak MCP URL (https://...)'
                    : customTab === 'openapi_json'
                      ? 'OpenAPI / Swagger JSON URL (veya aşağıya yapıştırın)'
                      : 'Webhook / REST Endpoint URL'}
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="url"
                    value={customUrl}
                    onChange={(e) => setCustomUrl(e.target.value)}
                    placeholder={
                      customTab === 'remote_mcp'
                        ? 'https://mcp.example.com/mcp'
                        : customTab === 'openapi_json'
                          ? 'https://api.example.com/openapi.json'
                          : 'https://api.example.com/v1/webhook'
                    }
                    className="min-w-0 flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-mono text-zinc-100 outline-none"
                  />
                  {customTab === 'remote_mcp' && (
                    <button
                      type="button"
                      disabled={discoverBusy}
                      onClick={handleDiscoverMcp}
                      className="flex w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg border border-violet-500/40 bg-violet-500/15 px-3 py-2 text-xs font-medium text-violet-200 hover:bg-violet-500/25 disabled:opacity-50 shrink-0 whitespace-nowrap"
                    >
                      {discoverBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wrench className="h-3.5 w-3.5" />}
                      <span>Araçları Keşfet</span>
                    </button>
                  )}
                </div>
              </div>

              {customTab === 'openapi_json' && (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-[11px] font-medium text-zinc-300">
                      OpenAPI / Swagger JSON İçeriği (Opsiyonel)
                    </label>
                    <button
                      type="button"
                      disabled={discoverBusy}
                      onClick={handleParseOpenApi}
                      className="flex items-center gap-1.5 rounded-lg border border-violet-500/40 bg-violet-500/15 px-2.5 py-1 text-[11px] font-medium text-violet-200 hover:bg-violet-500/25 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      {discoverBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                      <span>Şemayı Çözümle</span>
                    </button>
                  </div>
                  <textarea
                    rows={4}
                    value={openApiJsonInput}
                    onChange={(e) => setOpenApiJsonInput(e.target.value)}
                    placeholder='{"openapi":"3.0.0","servers":[{"url":"https://api.example.com"}],"paths":{...}}'
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-[11px] font-mono text-zinc-200 outline-none"
                  />
                </div>
              )}

              {customTab === 'webhook_rest' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-zinc-300">HTTP Metodu</label>
                    <select
                      value={customMethod}
                      onChange={(e) =>
                        setCustomMethod(e.target.value as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE')
                      }
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 outline-none"
                    >
                      {(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const).map((m) => (
                        <option key={m} value={m} className="bg-zinc-900">
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-zinc-300">Ajan Araç Adı</label>
                    <input
                      type="text"
                      value={customToolName}
                      onChange={(e) => setCustomToolName(e.target.value)}
                      placeholder="custom_api_call"
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-mono text-zinc-100 outline-none"
                    />
                  </div>
                </div>
              )}

              {/* Auth Header & Bearer / API Key */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-zinc-300">Yetki Header Adı</label>
                  <input
                    type="text"
                    value={customHeader}
                    onChange={(e) => setCustomHeader(e.target.value)}
                    placeholder="Authorization"
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-mono text-zinc-100 outline-none"
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <label className="block text-[11px] font-medium text-zinc-300">
                    OAuth / Bearer Token veya API Anahtarı
                  </label>
                  <input
                    type="password"
                    value={customToken}
                    onChange={(e) => setCustomToken(e.target.value)}
                    placeholder="Opsiyonel gizli anahtar (Bearer otomatik eklenir)"
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-mono text-zinc-100 outline-none"
                  />
                </div>
              </div>

              {discoverMsg && (
                <div className="rounded-lg border border-zinc-800 bg-black/40 px-3 py-2 text-xs text-zinc-300">
                  {discoverMsg}
                </div>
              )}

              {discoveredTools.length > 0 && (
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/[0.05] p-3 space-y-1.5">
                  <div className="text-[11px] font-medium text-emerald-300">
                    Ajan Havuzuna Eklenecek Araçlar ({discoveredTools.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                    {discoveredTools.map((t) => (
                      <span
                        key={t.name}
                        className="rounded border border-emerald-500/30 bg-black/40 px-2 py-0.5 font-mono text-[10px] text-emerald-200"
                        title={t.description}
                      >
                        {t.name}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Target Workers Selection */}
              <div className="space-y-1.5">
                <label className="block text-[11px] font-medium text-zinc-300">
                  Hangi Orkestratör İşçileri Kullanabilsin?
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {WORKER_LABELS.map((wl) => {
                    const selected = customWorkers.includes(wl.id);
                    return (
                      <button
                        key={wl.id}
                        type="button"
                        onClick={() => toggleWorkerInList(customWorkers, setCustomWorkers, wl.id)}
                        className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                          selected
                            ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                            : 'border-zinc-800 bg-zinc-950 text-zinc-500 hover:text-zinc-300'
                        }`}
                      >
                        {wl.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/[0.06]">
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:bg-white/[0.05]"
              >
                İptal
              </button>
              <button
                type="button"
                onClick={handleSaveCustomIntegration}
                className="flex items-center gap-1.5 rounded-lg bg-violet-500 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-violet-400"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Oluştur ve Bağla</span>
              </button>
            </div>
      </AnimatedModal>
    </div>
  );
};
