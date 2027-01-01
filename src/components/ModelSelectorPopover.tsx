import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Cpu,
  KeyRound,
  Search,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import {
  AgentMode,
  ConnectedProviderConfig,
  ModelDefinition,
  ReasoningEffort,
} from '../types/opencode';
import { getModelKey, isProviderConnected } from '../utils/agentLogic';
import { AnimatedSheet } from './MotionSystem';

type FilterTab = 'popular' | 'connected' | 'free' | 'all';

interface ModelSelectorPopoverProps {
  isOpen: boolean;
  onClose: () => void;
  models: ModelDefinition[];
  recentModelKeys: string[];
  selectedModelKey: string | null;
  onSelectModel: (model: ModelDefinition) => void;
  connectedProviders: Record<string, ConnectedProviderConfig>;
  onOpenProvidersSettings: (providerId?: string) => void;
  selectionNotice?: string | null;
  anchorRef?: React.RefObject<HTMLElement | null>;
  mode: AgentMode;
  onModeChange: (mode: AgentMode) => void;
  reasoningEffort: ReasoningEffort;
  onReasoningEffortChange: (effort: ReasoningEffort) => void;
  activeOrchestratorWorkerCount?: number;
  onOpenOrchestratorStudio?: () => void;
}

const MODE_OPTIONS: Array<{ id: AgentMode; label: string }> = [
  { id: 'Orchestrator', label: 'Orchestrator' },
  { id: 'Build', label: 'Build' },
  { id: 'Plan', label: 'Plan' },
];

const EFFORT_OPTIONS: Array<{ id: ReasoningEffort; label: string }> = [
  { id: 'Auto', label: 'Otomatik' },
  { id: 'Low', label: 'Low' },
  { id: 'Medium', label: 'Medium' },
  { id: 'High', label: 'High' },
];

const FILTER_TABS: Array<{ id: FilterTab; label: string }> = [
  { id: 'popular', label: 'Popüler' },
  { id: 'connected', label: 'Bağlılar' },
  { id: 'free', label: 'Ücretsiz' },
  { id: 'all', label: 'Tümü' },
];

const POPULAR_PROVIDER_IDS = new Set([
  'nvidia',
  'gemini',
  'openrouter',
  'openai',
  'anthropic',
  'deepseek',
  'groq',
  'xai',
  'mistral',
  'opencode',
  'opencode-go',
]);

function deduplicateModels(
  list: ModelDefinition[],
  connectedProviders: Record<string, ConnectedProviderConfig>,
  selectedModelKey: string | null
): ModelDefinition[] {
  const byName = new Map<string, ModelDefinition>();

  for (const model of list) {
    const normalizedName = model.name.trim().toLowerCase().replace(/\s+/g, ' ');
    const existing = byName.get(normalizedName);
    if (!existing) {
      byName.set(normalizedName, model);
      continue;
    }

    const modelSelected = selectedModelKey === getModelKey(model);
    const existingSelected = selectedModelKey === getModelKey(existing);
    if (modelSelected && !existingSelected) {
      byName.set(normalizedName, model);
      continue;
    }

    const modelConnected = isProviderConnected(connectedProviders, model.providerId);
    const existingConnected = isProviderConnected(connectedProviders, existing.providerId);
    if (modelConnected && !existingConnected) {
      byName.set(normalizedName, model);
      continue;
    }

    if (model.isFree && !existing.isFree && modelConnected === existingConnected) {
      byName.set(normalizedName, model);
    }
  }

  return Array.from(byName.values());
}

const MODEL_ROW_HEIGHT = 60;
const MODEL_OVERSCAN = 6;

const ModelListRow = React.memo<{
  model: ModelDefinition;
  isSelected: boolean;
  connected: boolean;
  onSelect: (model: ModelDefinition) => void;
}>(({ model, isSelected, connected, onSelect }) => (
  <button
    type="button"
    onClick={() => onSelect(model)}
    style={{ height: `${MODEL_ROW_HEIGHT - 4}px` }}
    className={`oc-specular-tap flex w-full items-center justify-between gap-2.5 rounded-xl border px-3 text-left transition-colors ${
      isSelected
        ? 'border-violet-500/40 bg-violet-500/14 text-zinc-100'
        : 'border-transparent bg-transparent text-zinc-200 hover:bg-white/[0.06]'
    }`}
  >
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-1.5 min-w-0">
        <span className="truncate text-[12.5px] font-medium text-zinc-100">
          {model.name}
        </span>
        {model.isFree && (
          <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9.5px] font-medium text-emerald-300">
            Ücretsiz
          </span>
        )}
        {model.capabilities.reasoning && (
          <span className="shrink-0 rounded bg-violet-500/15 px-1.5 py-0.5 text-[9.5px] font-medium text-violet-300">
            Düşünme
          </span>
        )}
      </div>
      <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-zinc-400">
        <span className="truncate">{model.providerName}</span>
        <span>·</span>
        <span className="tabular-nums shrink-0">
          {Math.round(model.contextWindow / 1000)}K ctx
        </span>
        {connected && (
          <>
            <span>·</span>
            <span className="text-emerald-400 shrink-0">Bağlı</span>
          </>
        )}
      </div>
    </div>

    {isSelected ? (
      <Check className="h-4 w-4 shrink-0 text-violet-400" />
    ) : !connected ? (
      <span className="shrink-0 rounded-md border border-[#2E2E34] px-1.5 py-0.5 text-[10px] text-zinc-400">
        Bağla
      </span>
    ) : null}
  </button>
));

export const ModelSelectorPopover: React.FC<ModelSelectorPopoverProps> = ({
  isOpen,
  onClose,
  models,
  recentModelKeys,
  selectedModelKey,
  onSelectModel,
  connectedProviders,
  onOpenProvidersSettings,
  selectionNotice,
  mode,
  onModeChange,
  reasoningEffort,
  onReasoningEffortChange,
  activeOrchestratorWorkerCount = 0,
  onOpenOrchestratorStudio,
}) => {
  const [search, setSearch] = useState('');
  const [filterTab, setFilterTab] = useState<FilterTab>('popular');
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(320);
  const searchRef = useRef<HTMLInputElement>(null);
  const listViewportRef = useRef<HTMLDivElement>(null);
  const scrollRafRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setSearch('');
    setScrollTop(0);
    const hasConnected = Object.values(connectedProviders).some((cfg) => Boolean(cfg?.apiKey?.trim()));
    setFilterTab(hasConnected ? 'connected' : 'popular');
    const id = window.requestAnimationFrame(() => {
      if (listViewportRef.current) {
        listViewportRef.current.scrollTop = 0;
        setViewportHeight(listViewportRef.current.clientHeight || 320);
      }
    });
    return () => window.cancelAnimationFrame(id);
  }, [isOpen, connectedProviders]);

  useEffect(() => {
    setScrollTop(0);
    if (listViewportRef.current) {
      listViewportRef.current.scrollTop = 0;
    }
  }, [search, filterTab]);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

  const deduplicatedModels = useMemo(() => {
    const enabled = models.filter((m) => m.enabled);
    return deduplicateModels(enabled, connectedProviders, selectedModelKey);
  }, [models, connectedProviders, selectedModelKey]);

  const filteredModels = useMemo(() => {
    const q = search.trim().toLowerCase();
    const recentIndex = new Map<string, number>();
    recentModelKeys.forEach((k, idx) => recentIndex.set(k, idx));

    const list = deduplicatedModels.filter((m) => {
      const connected = isProviderConnected(connectedProviders, m.providerId);
      if (filterTab === 'connected' && !connected) return false;
      if (filterTab === 'free' && !m.isFree) return false;
      if (
        filterTab === 'popular' &&
        !q &&
        !m.isCustom &&
        !connected &&
        !POPULAR_PROVIDER_IDS.has(m.providerId)
      ) {
        return false;
      }

      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q) ||
        m.providerName.toLowerCase().includes(q)
      );
    });

    return list.sort((a, b) => {
      const keyA = getModelKey(a);
      const keyB = getModelKey(b);
      if (keyA === selectedModelKey) return -1;
      if (keyB === selectedModelKey) return 1;

      const connA = isProviderConnected(connectedProviders, a.providerId) ? 0 : 1;
      const connB = isProviderConnected(connectedProviders, b.providerId) ? 0 : 1;
      if (connA !== connB) return connA - connB;

      const recA = recentIndex.get(keyA) ?? 999;
      const recB = recentIndex.get(keyB) ?? 999;
      if (recA !== recB) return recA - recB;

      return a.name.localeCompare(b.name);
    });
  }, [deduplicatedModels, search, filterTab, connectedProviders, recentModelKeys, selectedModelKey]);

  const connectedCount = useMemo(
    () => deduplicatedModels.filter((m) => isProviderConnected(connectedProviders, m.providerId)).length,
    [deduplicatedModels, connectedProviders]
  );

  const totalModelsHeight = filteredModels.length * MODEL_ROW_HEIGHT;
  const startIndex = Math.max(0, Math.floor(scrollTop / MODEL_ROW_HEIGHT) - MODEL_OVERSCAN);
  const visibleRowCount = Math.ceil(viewportHeight / MODEL_ROW_HEIGHT) + MODEL_OVERSCAN * 2;
  const endIndex = Math.min(filteredModels.length, startIndex + visibleRowCount);
  const visibleSlice = useMemo(
    () => filteredModels.slice(startIndex, endIndex),
    [filteredModels, startIndex, endIndex]
  );

  const handleViewportScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const nextTop = e.currentTarget.scrollTop;
    const nextH = e.currentTarget.clientHeight || 320;
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      setScrollTop(nextTop);
      setViewportHeight(nextH);
    });
  };

  const handleChooseModel = React.useCallback(
    (model: ModelDefinition) => {
      onSelectModel(model);
      onClose();
    },
    [onSelectModel, onClose]
  );

  return (
    <AnimatedSheet
      isOpen={isOpen}
      onClose={onClose}
      ariaLabel="Ajan modu ve model seçici"
      backdropClassName="bg-black/65"
      className="oc-liquid-glass flex w-full max-w-lg flex-col overflow-hidden rounded-t-[22px] border text-zinc-100 shadow-2xl mx-auto"
      style={{
        maxHeight: '50dvh',
        height: '50dvh',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      {/* Drag handle & close */}
        <div className="shrink-0 border-b border-[#2E2E34]/80 px-3.5 pt-2 pb-2.5 space-y-2.5">
          <div className="relative flex items-center justify-center">
            <button
              type="button"
              onClick={onClose}
              aria-label="Menüyü kapat"
              className="py-1 px-6"
            >
              <span className="block h-1 w-10 rounded-full bg-zinc-600/80" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Kapat"
              className="absolute right-0 top-0 flex h-7 w-7 items-center justify-center rounded-full text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Agent mode row + Studio button */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-1 rounded-xl border border-[#2E2E34] bg-[#0D0D10] p-1">
              {MODE_OPTIONS.map((opt) => {
                const isActive = mode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onModeChange(opt.id)}
                    className={`flex-1 truncate rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium transition-colors ${
                      isActive
                        ? 'bg-violet-600/25 text-violet-200 border border-violet-500/35'
                        : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200 border border-transparent'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {onOpenOrchestratorStudio && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenOrchestratorStudio();
                }}
                className="flex shrink-0 items-center gap-1.5 rounded-xl border border-violet-500/35 bg-violet-500/15 px-2.5 py-2 text-[11.5px] font-medium text-violet-200 hover:bg-violet-500/25"
              >
                <Cpu className="h-3.5 w-3.5" />
                <span>Studio</span>
                {activeOrchestratorWorkerCount > 0 && (
                  <span className="rounded bg-violet-500/30 px-1 text-[10px] tabular-nums text-violet-100">
                    {activeOrchestratorWorkerCount}
                  </span>
                )}
              </button>
            )}
          </div>

          {/* Compact effort row */}
          <div className="flex items-center gap-2">
            <span className="shrink-0 text-[11px] font-medium text-zinc-400">Efor:</span>
            <div className="flex flex-1 items-center gap-1 rounded-lg border border-[#2E2E34] bg-[#0D0D10] p-0.5">
              {EFFORT_OPTIONS.map((opt) => {
                const isActive = reasoningEffort === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onReasoningEffortChange(opt.id)}
                    className={`flex flex-1 items-center justify-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
                    }`}
                  >
                    {opt.id === 'Auto' && <Zap className="h-3 w-3 shrink-0" />}
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Search box */}
          <div className="flex items-center gap-2 rounded-xl border border-[#2E2E34] bg-[#0D0D10] px-3 py-1.5">
            <Search className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
            <input
              ref={searchRef}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Model ara..."
              aria-label="Model ara"
              className="w-full bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="text-zinc-500 hover:text-zinc-200"
                aria-label="Aramayı temizle"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Filter tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto whitespace-nowrap">
            {FILTER_TABS.map((tab) => {
              const isActive = filterTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterTab(tab.id)}
                  className={`shrink-0 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    isActive
                      ? 'border-zinc-500 bg-white/[0.1] text-zinc-100'
                      : 'border-[#2E2E34] bg-transparent text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
                  }`}
                >
                  {tab.label}
                  {tab.id === 'connected' && connectedCount > 0 ? ` (${connectedCount})` : ''}
                </button>
              );
            })}
          </div>

          {selectionNotice && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
              {selectionNotice}
            </div>
          )}
        </div>

        {/* Virtualized 60/120fps model list (renders only visible rows even for 10,000+ models) */}
        <div
          ref={listViewportRef}
          onScroll={handleViewportScroll}
          className="flex-1 overflow-y-auto px-2.5 py-2"
        >
          {filteredModels.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-8 px-4 text-center">
              <Sparkles className="h-5 w-5 text-zinc-500" />
              <div className="text-xs text-zinc-400">
                {filterTab === 'connected'
                  ? 'Henüz bağlı sağlayıcıya ait model yok.'
                  : 'Aramanıza uygun model bulunamadı.'}
              </div>
              {filterTab === 'connected' && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenProvidersSettings();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/40 bg-violet-500/15 px-3 py-1.5 text-xs font-medium text-violet-200 hover:bg-violet-500/25"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>Sağlayıcı Bağla</span>
                </button>
              )}
            </div>
          ) : (
            <div className="relative w-full" style={{ height: `${totalModelsHeight}px` }}>
              <div
                className="absolute inset-x-0 top-0 space-y-1 will-change-transform"
                style={{ transform: `translate3d(0, ${startIndex * MODEL_ROW_HEIGHT}px, 0)` }}
              >
                {visibleSlice.map((model) => {
                  const key = getModelKey(model);
                  return (
                    <ModelListRow
                      key={key}
                      model={model}
                      isSelected={key === selectedModelKey}
                      connected={isProviderConnected(connectedProviders, model.providerId)}
                      onSelect={handleChooseModel}
                    />
                  );
                })}
              </div>
            </div>
          )}
        </div>
    </AnimatedSheet>
  );
};
