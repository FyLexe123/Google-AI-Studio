import React, { useEffect, useState } from 'react';
import {
  Bot,
  Check,
  Cpu,
  Plus,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import {
  ConnectedProviderConfig,
  InstalledIntegration,
  ModelDefinition,
  OrchestratorWorker,
  ReasoningEffort,
  WorkerPresetId,
} from '../types/opencode';
import { getModelKey } from '../utils/agentLogic';
import {
  WORKER_PRESETS,
  createWorkerFromPreset,
  getWorkerPresetById,
  recommendModelForTask,
} from '../utils/autoRouter';
import { getIntegrationToolsForPreset } from '../services/integrationsService';
import { AnimatedOverlay, AnimatedPopover } from './MotionSystem';

export interface OrchestratorProfileConfig {
  mainModel: ModelDefinition | null;
  mainEffort: ReasoningEffort;
  autoRouterEnabled: boolean;
  workers: OrchestratorWorker[];
}

interface OrchestratorStudioProps {
  isOpen: boolean;
  onClose: () => void;
  mainModel: ModelDefinition | null;
  mainEffort: ReasoningEffort;
  models: ModelDefinition[];
  connectedProviders: Record<string, ConnectedProviderConfig>;
  workers: OrchestratorWorker[];
  autoRouterEnabled: boolean;
  installedIntegrations?: InstalledIntegration[];
  onOpenPluginsHub?: () => void;
  onSaveConfig: (config: OrchestratorProfileConfig) => void;
}

const EFFORT_OPTIONS: ReasoningEffort[] = ['Auto', 'None', 'Low', 'Medium', 'High'];

export const OrchestratorStudio: React.FC<OrchestratorStudioProps> = ({
  isOpen,
  onClose,
  mainModel,
  mainEffort,
  models,
  connectedProviders,
  workers,
  autoRouterEnabled,
  installedIntegrations = [],
  onOpenPluginsHub,
  onSaveConfig,
}) => {
  const [presetMenuOpen, setPresetMenuOpen] = useState(false);
  const [draftMainModel, setDraftMainModel] = useState<ModelDefinition | null>(mainModel);
  const [draftMainEffort, setDraftMainEffort] = useState<ReasoningEffort>(mainEffort);
  const [draftAutoRouter, setDraftAutoRouter] = useState<boolean>(autoRouterEnabled);
  const [draftWorkers, setDraftWorkers] = useState<OrchestratorWorker[]>(workers);

  useEffect(() => {
    if (!isOpen) return;
    setDraftMainModel(mainModel);
    setDraftMainEffort(mainEffort);
    setDraftAutoRouter(autoRouterEnabled);
    setDraftWorkers(
      workers.map((w) => ({
        ...w,
        enabled: w.enabled !== false,
      }))
    );
    setPresetMenuOpen(false);
  }, [isOpen, mainModel, mainEffort, autoRouterEnabled, workers]);

  const connectedEnabled = models.filter(
    (m) => m.enabled && Boolean(connectedProviders[m.providerId])
  );
  const selectableModels =
    connectedEnabled.length > 0
      ? connectedEnabled
      : models.filter((m) => m.enabled).slice(0, 60);

  useEffect(() => {
    if (!isOpen || !draftAutoRouter) return;
    setDraftWorkers((prev) => {
      let changed = false;
      const next = prev.map((w) => {
        if (w.manualOverride) return w;
        const preset = getWorkerPresetById(w.presetId);
        const rec = recommendModelForTask(
          w.task || preset?.defaultContext || `${w.name} ${w.role}`,
          models,
          connectedProviders,
          draftMainModel,
          {
            roleHint: `${w.name} ${w.role}`,
            presetId: w.presetId,
            excludeModel: preset?.preferDifferentFamily ? draftMainModel : undefined,
          }
        );
        const recKey = rec.model ? getModelKey(rec.model) : w.modelKey;
        const reasonLine = `${rec.model?.name || 'Varsayılan'} · ${rec.effort}`;
        if (w.modelKey !== recKey || w.autoReason !== reasonLine || !w.autoAssigned) {
          changed = true;
          return {
            ...w,
            modelKey: recKey,
            effort: 'Auto' as ReasoningEffort,
            autoAssigned: true,
            autoReason: reasonLine,
          };
        }
        return w;
      });
      return changed ? next : prev;
    });
  }, [isOpen, draftAutoRouter, draftMainModel, models, connectedProviders, draftWorkers.length]);

  const activeWorkersCount = draftWorkers.filter((w) => w.enabled !== false).length;
  const mainModelKey = draftMainModel ? getModelKey(draftMainModel) : '';

  const updateWorker = (id: string, patch: Partial<OrchestratorWorker>) => {
    setDraftWorkers((prev) => prev.map((w) => (w.id === id ? { ...w, ...patch } : w)));
  };

  const handleAddPresetWorker = (presetId: WorkerPresetId) => {
    const newWorker = createWorkerFromPreset(presetId, draftMainModel);
    setDraftWorkers((prev) => [...prev, { ...newWorker, enabled: true }]);
    setPresetMenuOpen(false);
  };

  const handleRemoveWorker = (id: string) => {
    if (draftWorkers.length <= 1) return;
    setDraftWorkers((prev) => prev.filter((w) => w.id !== id));
  };

  const handleSaveAndClose = () => {
    onSaveConfig({
      mainModel: draftMainModel,
      mainEffort: draftMainEffort,
      autoRouterEnabled: draftAutoRouter,
      workers: draftWorkers.map((w) => ({
        ...w,
        enabled: w.enabled !== false,
        status: 'waiting',
      })),
    });
  };

  return (
    <AnimatedOverlay
      isOpen={isOpen}
      onClose={onClose}
      className="flex flex-col bg-[#09090B] text-zinc-100"
      ariaLabel="Orkestratör Studio"
    >
      {/* 1. Sabit Üst Başlık Çubuğu */}
      <header
        className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-zinc-800 px-4 bg-[#111115]"
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-zinc-300 hover:bg-zinc-800 transition-colors"
          >
            <X className="h-4 w-4" />
            <span>Kapat</span>
          </button>
          <span className="text-zinc-700">/</span>
          <span className="truncate text-sm font-semibold text-zinc-100">
            Orkestratör Studio
          </span>
          <span className="hidden sm:inline text-xs text-zinc-500">
            ({activeWorkersCount} aktif işçi)
          </span>
        </div>

        <button
          type="button"
          onClick={handleSaveAndClose}
          className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 transition-colors shadow-lg shrink-0"
        >
          <Check className="h-3.5 w-3.5" />
          <span>✓ Kaydet</span>
        </button>
      </header>

      {/* İçerik Alanı (Dikey Kaydırılabilir) */}
      <div className="flex-1 overflow-y-auto px-4 py-5">
        <div className="mx-auto flex max-w-2xl flex-col items-center space-y-3">
          {/* 2. Ana Orkestratör Kartı (Tam Genişlik) */}
          <div className="w-full rounded-xl border border-zinc-800 bg-[#141418] p-4 space-y-3 shadow-lg">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Cpu className="h-4 w-4 text-violet-400 shrink-0" />
                <span className="text-sm font-semibold text-zinc-100 truncate">
                  Ana Orkestratör
                </span>
              </div>

              <button
                type="button"
                onClick={() => {
                  const nextVal = !draftAutoRouter;
                  setDraftAutoRouter(nextVal);
                  if (nextVal) {
                    setDraftWorkers((prev) =>
                      prev.map((w) => ({ ...w, manualOverride: false }))
                    );
                  }
                }}
                className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors shrink-0 ${
                  draftAutoRouter
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-zinc-700 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Zap className="h-3 w-3" />
                <span>Auto Router</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-[1fr_120px] gap-2">
              <select
                value={mainModelKey}
                onChange={(e) => {
                  const found = models.find((m) => getModelKey(m) === e.target.value);
                  if (found) setDraftMainModel(found);
                }}
                aria-label="Orkestratör modeli"
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs font-mono text-zinc-100 focus:border-zinc-600 focus:outline-none"
              >
                {!mainModelKey && <option value="">Model seç...</option>}
                {selectableModels.map((m) => {
                  const k = getModelKey(m);
                  return (
                    <option key={k} value={k} className="bg-zinc-900">
                      {m.name} ({m.providerName})
                    </option>
                  );
                })}
              </select>

              <select
                value={draftMainEffort}
                onChange={(e) => setDraftMainEffort(e.target.value as ReasoningEffort)}
                aria-label="Orkestratör eforu"
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-2 text-xs text-zinc-200 focus:border-zinc-600 focus:outline-none"
              >
                {EFFORT_OPTIONS.map((lvl) => (
                  <option key={lvl} value={lvl} className="bg-zinc-900">
                    {lvl === 'Auto' ? '⚡ Otomatik' : lvl}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400 pt-1 border-t border-zinc-800/80">
              <span className="text-zinc-400">
                Ana sohbetten Orchestrator moduyla gönderilen istekleri bu kadroya dağıtır.
              </span>
              {onOpenPluginsHub && (
                <button
                  type="button"
                  onClick={onOpenPluginsHub}
                  className="text-violet-400 hover:text-violet-300 font-medium shrink-0"
                >
                  Eklentiler ({installedIntegrations.filter((i) => i.connected).length} bağlı)
                </button>
              )}
            </div>

            {installedIntegrations.some((i) => i.connected) && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-zinc-800/60">
                <span className="text-[10px] font-medium text-emerald-300">Bağlı Eklentiler:</span>
                {installedIntegrations
                  .filter((i) => i.connected)
                  .slice(0, 6)
                  .map((i) => (
                    <span
                      key={i.id}
                      className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] text-emerald-200"
                    >
                      {i.name}
                    </span>
                  ))}
              </div>
            )}
          </div>

          {/* Dikey Bağlantı Çizgisi */}
          <div className="flex flex-col items-center py-1">
            <div className="h-6 w-0.5 bg-zinc-700/80" />
          </div>

          {/* 3. İşçi Kutucukları (Dikey Tek Sütun / Akordeon) */}
          <div className="flex flex-col gap-3 w-full">
            {draftWorkers.map((worker) => {
              const preset = getWorkerPresetById(worker.presetId);
              const badgeText = worker.permissionBadge || preset?.permissionBadge || '🛡️ Sınırlı Yetki';
              const toolHint = preset?.permissionShortLabel || 'Rol yetkisi aktif';
              const extraTools = getIntegrationToolsForPreset(installedIntegrations, worker.presetId);
              const isEnabled = worker.enabled !== false;

              return (
                <div
                  key={worker.id}
                  className={`relative w-full rounded-xl border bg-[#141418] p-3.5 space-y-2.5 shadow-md transition-all ${
                    isEnabled ? 'border-zinc-700 opacity-100' : 'border-zinc-800/60 opacity-50'
                  }`}
                >
                  {/* Sol dikey ağaç bağlantı çizgisi işareti */}
                  <div className="absolute -left-3 top-1/2 -translate-y-1/2 w-2 h-0.5 bg-zinc-700" />

                  {/* Üst Satır: Adı, Rolü, Rozet, Aktif Switch, Sil */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Bot className={`h-4 w-4 shrink-0 ${isEnabled ? 'text-violet-400' : 'text-zinc-600'}`} />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
                          <span>{worker.name}</span>
                          <span className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[9.5px] font-medium text-zinc-300">
                            {badgeText}
                          </span>
                        </div>
                        <div className="truncate text-[10.5px] text-zinc-400">
                          {worker.role}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={isEnabled}
                        aria-label={`${worker.name} aktiflik durumu`}
                        onClick={() => updateWorker(worker.id, { enabled: !isEnabled })}
                        className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          isEnabled
                            ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                            : 'border-zinc-700 bg-zinc-900 text-zinc-400'
                        }`}
                      >
                        {isEnabled ? 'Aktif' : 'Pasif'}
                      </button>
                      {draftWorkers.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveWorker(worker.id)}
                          className="text-zinc-500 hover:text-rose-400 p-1 transition-colors"
                          aria-label="İşçiyi sil"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Model ve Efor Seçiciler (Yan Yana 50% - 50%) */}
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={worker.modelKey || ''}
                      onChange={(e) =>
                        updateWorker(worker.id, {
                          modelKey: e.target.value || null,
                          manualOverride: true,
                        })
                      }
                      aria-label={`${worker.name} modeli`}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs font-mono text-zinc-200 focus:border-zinc-600 focus:outline-none"
                    >
                      {!worker.modelKey && (
                        <option value="">Ana Model ({draftMainModel?.name || '-'})</option>
                      )}
                      {selectableModels.map((m) => {
                        const k = getModelKey(m);
                        return (
                          <option key={k} value={k} className="bg-zinc-900">
                            {m.name} ({m.providerName})
                          </option>
                        );
                      })}
                    </select>

                    <select
                      value={worker.effort}
                      onChange={(e) =>
                        updateWorker(worker.id, {
                          effort: e.target.value as ReasoningEffort,
                          manualOverride: true,
                        })
                      }
                      aria-label={`${worker.name} eforu`}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-300 focus:border-zinc-600 focus:outline-none"
                    >
                      {EFFORT_OPTIONS.map((lvl) => (
                        <option key={lvl} value={lvl} className="bg-zinc-900">
                          {lvl === 'Auto' ? '⚡ Oto' : lvl}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Alt Bilgi / Auto Router Durumu */}
                  <div className="flex flex-wrap items-center justify-between gap-1 pt-0.5 text-[10px] text-zinc-400">
                    <span className="truncate">
                      {draftAutoRouter && worker.autoAssigned && !worker.manualOverride && worker.autoReason
                        ? `Auto Router: ${worker.autoReason}`
                        : toolHint}
                    </span>
                  </div>

                  {/* Yetki ve Erişim Seçenekleri (Özelleştirilebilir) */}
                  <div className="space-y-1.5 pt-1.5 border-t border-zinc-800/80">
                    <div className="text-[11px] font-medium text-zinc-300">Özel Yetkiler ve Araçlar:</div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-[11px]">
                      {[
                        { id: 'read_file', label: 'Dosya Oku' },
                        { id: 'write_file', label: 'Dosya Yaz' },
                        { id: 'apply_diff', label: 'Diff Uygula' },
                        { id: 'delete_file', label: 'Dosya Sil' },
                        { id: 'search_files', label: 'Dosya Ara' },
                        { id: 'run_terminal', label: 'Terminal / Build' },
                        { id: 'web_search', label: 'Web Arama' },
                        { id: 'listUsbDevices', label: 'USB Aygıt' },
                      ].map((toolOpt) => {
                        const allowed = worker.allowedTools?.includes(toolOpt.id) ?? false;
                        return (
                          <label
                            key={toolOpt.id}
                            className="flex items-center gap-1.5 rounded bg-zinc-950 px-2 py-1 text-zinc-300 hover:bg-zinc-900 cursor-pointer select-none border border-zinc-800/60"
                          >
                            <input
                              type="checkbox"
                              checked={allowed}
                              onChange={(e) => {
                                const currentTools = worker.allowedTools ? [...worker.allowedTools] : [];
                                const nextTools = e.target.checked
                                  ? Array.from(new Set([...currentTools, toolOpt.id]))
                                  : currentTools.filter((t) => t !== toolOpt.id);
                                updateWorker(worker.id, { allowedTools: nextTools });
                              }}
                              className="rounded border-zinc-700 bg-zinc-900 text-violet-600 focus:ring-0 h-3.5 w-3.5"
                            />
                            <span className="truncate">{toolOpt.label}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>


                  {extraTools.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1 pt-1 border-t border-zinc-800/60">
                      <span className="text-[10px] text-emerald-400 font-medium">+MCP:</span>
                      {extraTools.map((tName) => (
                        <span
                          key={tName}
                          className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[9.5px] text-emerald-200"
                        >
                          {tName}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {/* + Yeni İşçi Ekle Butonu */}
            <div className="relative w-full pt-1">
              <button
                type="button"
                onClick={() => setPresetMenuOpen((v) => !v)}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-700 bg-[#141418] py-3 text-xs font-semibold text-zinc-200 hover:border-zinc-500 hover:bg-zinc-900 transition-colors shadow-sm"
              >
                <Plus className="h-4 w-4" />
                <span>+ Yeni İşçi Ekle</span>
              </button>

              <AnimatedPopover
                isOpen={presetMenuOpen}
                onClose={() => setPresetMenuOpen(false)}
                direction="up"
                originClassName="origin-bottom"
                ariaLabel="Yeni işçi ekle menüsü"
                zIndexClass="z-20"
                className="oc-liquid-glass absolute bottom-full left-0 right-0 mb-2 rounded-xl border p-1.5 shadow-2xl space-y-1"
              >
                {WORKER_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleAddPresetWorker(preset.id)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left hover:bg-white/[0.08] transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-zinc-100">
                        {preset.name}
                      </div>
                      <div className="truncate text-[10px] text-zinc-400">
                        {preset.permissionShortLabel}
                      </div>
                    </div>
                    <span className="shrink-0 text-[10px] text-zinc-300 font-mono">
                      {preset.permissionBadge.split(' ')[0]}
                    </span>
                  </button>
                ))}
              </AnimatedPopover>
            </div>
          </div>
        </div>
      </div>
    </AnimatedOverlay>
  );
};
