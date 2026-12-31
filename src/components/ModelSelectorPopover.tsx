import React, { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { Check, Search, X } from 'lucide-react';
import { ConnectedProviderConfig, ModelDefinition } from '../types/opencode';
import {
  filterSelectorRecentModels,
  formatNumberTr,
  getModelKey,
  isProviderConnected,
} from '../utils/agentLogic';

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
  anchorRef?: React.RefObject<HTMLButtonElement | null>;
}

type SelectorFilter = 'popular' | 'connected' | 'free' | 'all';

const POPULAR_PROVIDER_IDS = new Set([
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
]);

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
  anchorRef,
}) => {
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<SelectorFilter>('popular');
  const [hoveredModelKey, setHoveredModelKey] = useState<string | null>(null);
  const [coords, setCoords] = useState<{
    left: number;
    width: number;
    maxHeight: number;
    top?: number;
    bottom?: number;
  } | null>(null);

  const updatePosition = () => {
    const margin = 12;
    const gap = 8;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const isMobile = vw < 640;
    const width = isMobile ? vw - margin * 2 : Math.min(610, vw - margin * 2);
    const rect = anchorRef?.current?.getBoundingClientRect();
    if (isMobile || !rect) {
      setCoords({
        left: Math.max(margin, Math.round((vw - width) / 2)),
        width,
        maxHeight: Math.max(240, Math.min(isMobile ? Math.round(vh * 0.72) : 430, vh - 96)),
        bottom: isMobile ? Math.max(margin, 72) : 84,
      });
      return;
    }
    const left = Math.max(margin, Math.min(rect.left, vw - width - margin));
    const spaceAbove = rect.top - margin - gap;
    const spaceBelow = vh - rect.bottom - margin - gap;
    const openAbove = spaceAbove >= 280 || spaceAbove >= spaceBelow;
    const availHeight = openAbove ? spaceAbove : spaceBelow;
    const maxHeight = Math.max(200, Math.min(430, availHeight));
    setCoords({
      left,
      width,
      maxHeight,
      ...(openAbove ? { bottom: Math.max(margin, vh - rect.top + gap) } : { top: Math.max(margin, rect.bottom + gap) }),
    });
  };

  useLayoutEffect(() => {
    if (!isOpen) return;
    updatePosition();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onResize = () => updatePosition();
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onResize, true);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onResize, true);
    };
  }, [isOpen]);

  const enabledModels = useMemo(() => models.filter((m) => m.enabled), [models]);

  const { visibleModels, totalMatched } = useMemo(() => {
    const q = search.trim().toLowerCase();
    let pool = enabledModels;

    if (!q) {
      if (filterMode === 'connected') {
        pool = enabledModels.filter((m) => isProviderConnected(connectedProviders, m.providerId));
      } else if (filterMode === 'free') {
        pool = enabledModels.filter((m) => m.isFree);
      } else if (filterMode === 'popular') {
        pool = enabledModels.filter(
          (m) => m.isCustom || isProviderConnected(connectedProviders, m.providerId) || POPULAR_PROVIDER_IDS.has(m.providerId)
        );
      }
    } else {
      pool = enabledModels.filter(
        (m) =>
          m.name.toLowerCase().includes(q) ||
          m.id.toLowerCase().includes(q) ||
          m.providerName.toLowerCase().includes(q) ||
          m.providerId.toLowerCase().includes(q)
      );
      if (filterMode === 'free') {
        pool = pool.filter((m) => m.isFree);
      } else if (filterMode === 'connected') {
        pool = pool.filter((m) => isProviderConnected(connectedProviders, m.providerId));
      }
    }

    // Prioritize connected providers & custom models at top when browsing
    const sorted = [...pool].sort((a, b) => {
      const aConn = isProviderConnected(connectedProviders, a.providerId) ? 1 : 0;
      const bConn = isProviderConnected(connectedProviders, b.providerId) ? 1 : 0;
      if (aConn !== bConn) return bConn - aConn;
      if (Boolean(a.isCustom) !== Boolean(b.isCustom)) return a.isCustom ? -1 : 1;
      return 0;
    });

    const MAX_RENDER = 120;
    return {
      visibleModels: sorted.slice(0, MAX_RENDER),
      totalMatched: sorted.length,
    };
  }, [enabledModels, search, filterMode, connectedProviders]);

  const hasAnyConnectedProvider = useMemo(
    () => Object.keys(connectedProviders).some((id) => isProviderConnected(connectedProviders, id)),
    [connectedProviders]
  );

  const recentModels = useMemo(
    () =>
      filterSelectorRecentModels({
        recentModelKeys,
        enabledModels,
        connectedProviders,
        filterMode,
        search,
      }),
    [recentModelKeys, enabledModels, connectedProviders, filterMode, search]
  );

  const groupedByProvider = useMemo(() => {
    const groups = new Map<string, { providerName: string; providerId: string; items: ModelDefinition[] }>();
    for (const m of visibleModels) {
      const existing = groups.get(m.providerId);
      if (existing) {
        existing.items.push(m);
      } else {
        groups.set(m.providerId, {
          providerId: m.providerId,
          providerName: m.providerName,
          items: [m],
        });
      }
    }
    return Array.from(groups.values());
  }, [visibleModels]);

  if (!isOpen) return null;

  const inspectedModel =
    enabledModels.find((m) => getModelKey(m) === (hoveredModelKey ?? selectedModelKey)) ??
    visibleModels[0] ??
    enabledModels[0];

  const capabilityRows: Array<{ label: string; supported: boolean }> = inspectedModel
    ? [
        { label: 'Giriş', supported: true },
        { label: 'Metin', supported: inspectedModel.capabilities.text },
        { label: 'PDF', supported: inspectedModel.capabilities.pdf },
        { label: 'Görsel', supported: inspectedModel.capabilities.image },
        { label: 'Ses', supported: inspectedModel.capabilities.audio },
        { label: 'Video', supported: inspectedModel.capabilities.video },
        { label: 'Akıl yürütme', supported: inspectedModel.capabilities.reasoning },
        { label: 'Araçlar', supported: inspectedModel.capabilities.tools },
      ]
    : [];

  return (
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-label="Model seçici"
        className="fixed z-50 flex flex-col md:flex-row overflow-hidden rounded-xl border shadow-2xl"
        style={{
          left: coords?.left ?? 12,
          width: coords?.width ?? 'calc(100vw - 24px)',
          maxHeight: coords?.maxHeight ?? '70dvh',
          top: coords?.top,
          bottom: coords?.bottom ?? (coords?.top === undefined ? 80 : undefined),
          backgroundColor: 'var(--oc-bg-elevated)',
          borderColor: 'var(--oc-border-strong)',
        }}
      >
        {/* Left Column: Search + Filter Tabs + Recent + Grouped Models */}
        <div
          className="flex flex-1 min-h-0 flex-col border-b md:border-b-0 md:border-r"
          style={{ borderColor: 'var(--oc-border)' }}
        >
          {selectionNotice && (
            <div
              className="border-b px-3 py-2 text-[11.5px] font-medium text-amber-300 bg-amber-500/10"
              style={{ borderColor: 'var(--oc-border)' }}
            >
              {selectionNotice}
            </div>
          )}

          <div className="flex items-center gap-2 border-b px-3 py-2.5" style={{ borderColor: 'var(--oc-border)' }}>
            <Search className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Model veya sağlayıcı ara (${formatNumberTr(enabledModels.length)} model)`}
              autoFocus
              aria-label="Model ara"
              className="w-full bg-transparent text-[13px] text-zinc-100 placeholder:text-zinc-500 outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="text-zinc-500 hover:text-zinc-300"
                aria-label="Aramayı temizle"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div
            className="flex items-center gap-1 border-b px-2.5 py-1.5 text-[11px] overflow-x-auto shrink-0"
            style={{ borderColor: 'var(--oc-border)' }}
          >
            {(
              [
                { id: 'popular', label: 'Popüler' },
                { id: 'connected', label: 'Bağlılar' },
                { id: 'free', label: 'Ücretsiz' },
                { id: 'all', label: 'Tümü' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id)}
                className={`rounded-md px-2 py-0.5 font-medium whitespace-nowrap transition-colors ${
                  filterMode === tab.id ? 'bg-white/[0.1] text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-1.5 space-y-3">
            {recentModels.length > 0 && (
              <div>
                <div className="px-2.5 py-1 text-[11px] font-medium text-zinc-500">Son kullanılanlar</div>
                <div className="space-y-0.5">
                  {recentModels.map((model) => {
                    const key = getModelKey(model);
                    const isSelected = key === selectedModelKey;
                    const isConnected = isProviderConnected(connectedProviders, model.providerId);
                    return (
                      <button
                        key={`recent-${key}`}
                        type="button"
                        onMouseEnter={() => setHoveredModelKey(key)}
                        onClick={() => {
                          onSelectModel(model);
                          onClose();
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition-colors ${
                          isSelected
                            ? 'bg-white/[0.09] text-zinc-100'
                            : 'text-zinc-300 hover:bg-white/[0.05]'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="truncate font-medium">{model.name}</span>
                          <span className="text-[11px] text-zinc-500 shrink-0">{model.providerName}</span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {isConnected && (
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" title="API anahtarı bağlı" />
                          )}
                          {isSelected && <Check className="h-3.5 w-3.5 text-zinc-200" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {groupedByProvider.length === 0 ? (
              <div className="px-3 py-6 text-center text-xs text-zinc-500">
                {filterMode === 'connected' && !hasAnyConnectedProvider
                  ? 'Henüz bağlı sağlayıcı yok. Ayarlar → Sağlayıcılar üzerinden anahtar ekleyin.'
                  : 'Eşleşen model bulunamadı.'}
              </div>
            ) : (
              groupedByProvider.map((group) => {
                const isConnected = isProviderConnected(connectedProviders, group.providerId);
                return (
                  <div key={group.providerId}>
                    <div className="flex items-center justify-between px-2.5 py-1 text-[11px] font-medium text-zinc-500">
                      <div className="flex items-center gap-1.5">
                        <span>{group.providerName}</span>
                        {isConnected && (
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" title="Bağlı" />
                        )}
                      </div>
                      {!isConnected && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onClose();
                            onOpenProvidersSettings(group.providerId);
                          }}
                          className="text-[10px] text-violet-400 hover:text-violet-300"
                        >
                          + Bağlan
                        </button>
                      )}
                    </div>
                    <div className="space-y-0.5">
                      {group.items.map((model) => {
                        const key = getModelKey(model);
                        const isSelected = key === selectedModelKey;
                        return (
                          <button
                            key={key}
                            type="button"
                            onMouseEnter={() => setHoveredModelKey(key)}
                            onClick={() => {
                              onSelectModel(model);
                              onClose();
                            }}
                            className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition-colors ${
                              isSelected
                                ? 'bg-white/[0.09] text-zinc-100'
                                : 'text-zinc-300 hover:bg-white/[0.05]'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="truncate">{model.name}</span>
                              {model.isFree && (
                                <span className="text-[10.5px] text-emerald-400/90 shrink-0">Ücretsiz</span>
                              )}
                            </div>
                            {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-zinc-200" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}

            {totalMatched > visibleModels.length && (
              <div className="px-2.5 py-2 text-center text-[11px] text-zinc-500">
                {formatNumberTr(totalMatched)} model eşleşti (ilk {visibleModels.length} gösteriliyor). Daraltmak için arama yapın.
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Inspected Model Detail Card */}
        {inspectedModel && (
          <div
            className="hidden md:flex w-[210px] shrink-0 flex-col justify-between overflow-y-auto p-3.5"
            style={{ backgroundColor: 'var(--oc-bg-subtle)' }}
          >
            <div>
              <div className="text-[13px] font-semibold text-zinc-100 leading-snug">
                {inspectedModel.name}
              </div>
              <div className="mt-1 font-mono text-[10.5px] text-zinc-500 truncate">{inspectedModel.id}</div>
              <div className="mt-3 space-y-2 border-b pb-3 text-[12px]" style={{ borderColor: 'var(--oc-border)' }}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-500">Sağlayıcı</span>
                  <span className="text-zinc-200 truncate">{inspectedModel.providerName}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-500">Bağlam</span>
                  <span className="font-mono tabular-nums text-zinc-200">
                    {formatNumberTr(inspectedModel.contextWindow)}
                  </span>
                </div>
              </div>

              <div className="mt-3 space-y-1.5 text-[12px]">
                {capabilityRows.map((row) => (
                  <div key={row.label} className="flex items-center justify-between">
                    <span className="text-zinc-400">{row.label}</span>
                    {row.supported ? (
                      <Check className="h-3.5 w-3.5 text-zinc-200" />
                    ) : (
                      <X className="h-3.5 w-3.5 text-zinc-600" />
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-3 pt-2 border-t text-[11px] text-zinc-500" style={{ borderColor: 'var(--oc-border)' }}>
              {isProviderConnected(connectedProviders, inspectedModel.providerId) ? (
                <span className="text-emerald-400">API Anahtarı bağlı</span>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenProvidersSettings(inspectedModel.providerId);
                  }}
                  className="text-violet-400 hover:underline"
                >
                  API Anahtarı ekle →
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
};
