import React, { useEffect, useState } from 'react';
import {
  Bot,
  Cpu,
  Play,
  Plus,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import {
  ConnectedProviderConfig,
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

interface OrchestratorStudioProps {
  isOpen: boolean;
  onClose: () => void;
  mainModel: ModelDefinition | null;
  onSelectMainModel: (model: ModelDefinition) => void;
  mainEffort: ReasoningEffort;
  onMainEffortChange: (effort: ReasoningEffort) => void;
  models: ModelDefinition[];
  connectedProviders: Record<string, ConnectedProviderConfig>;
  workers: OrchestratorWorker[];
  onWorkersChange: (workers: OrchestratorWorker[]) => void;
  autoRouterEnabled: boolean;
  onAutoRouterToggle: (enabled: boolean) => void;
  onRun: () => void;
  isRunning?: boolean;
}

const EFFORT_OPTIONS: ReasoningEffort[] = ['Auto', 'None', 'Low', 'Medium', 'High'];

export const OrchestratorStudio: React.FC<OrchestratorStudioProps> = ({
  isOpen,
  onClose,
  mainModel,
  onSelectMainModel,
  mainEffort,
  onMainEffortChange,
  models,
  connectedProviders,
  workers,
  onWorkersChange,
  autoRouterEnabled,
  onAutoRouterToggle,
  onRun,
  isRunning = false,
}) => {
  const [presetMenuOpen, setPresetMenuOpen] = useState(false);

  const connectedEnabled = models.filter(
    (m) => m.enabled && Boolean(connectedProviders[m.providerId])
  );
  const selectableModels =
    connectedEnabled.length > 0
      ? connectedEnabled
      : models.filter((m) => m.enabled).slice(0, 60);

  // Auto-assign models per specialist role when Auto Router is enabled
  useEffect(() => {
    if (!isOpen || !autoRouterEnabled) return;
    let changed = false;
    const next = workers.map((w) => {
      if (w.manualOverride) return w;
      const preset = getWorkerPresetById(w.presetId);
      const rec = recommendModelForTask(
        preset?.defaultContext || `${w.name} ${w.role}`,
        models,
        connectedProviders,
        mainModel,
        {
          roleHint: `${w.name} ${w.role}`,
          presetId: w.presetId,
          excludeModel: preset?.preferDifferentFamily ? mainModel : undefined,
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
    if (changed) onWorkersChange(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, autoRouterEnabled, mainModel, workers.length]);

  if (!isOpen) return null;

  const updateWorker = (id: string, patch: Partial<OrchestratorWorker>) => {
    onWorkersChange(workers.map((w) => (w.id === id ? { ...w, ...patch } : w)));
  };

  const handleAddPresetWorker = (presetId: WorkerPresetId) => {
    const newWorker = createWorkerFromPreset(presetId, mainModel);
    onWorkersChange([...workers, newWorker]);
    setPresetMenuOpen(false);
  };

  const handleRemoveWorker = (id: string) => {
    if (workers.length <= 1) return;
    onWorkersChange(workers.filter((w) => w.id !== id));
  };

  const hasActiveWorker = isRunning || workers.some((w) => w.status === 'running');
  const mainModelKey = mainModel ? getModelKey(mainModel) : '';
  const lineColor = hasActiveWorker ? '#22C55E' : '#27272A';

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[#09090B] text-zinc-100"
      role="dialog"
      aria-modal="true"
      aria-label="Orkestratör"
    >
      {/* Minimal Header */}
      <header className="flex h-13 shrink-0 items-center justify-between border-b border-zinc-800/80 px-4">
        <span className="text-sm font-semibold tracking-tight text-zinc-100">
          Orkestratör
        </span>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 items-center gap-1 rounded-lg border border-zinc-800 px-3 text-xs text-zinc-300 hover:bg-zinc-900"
          >
            <X className="h-3.5 w-3.5" />
            <span>Kapat</span>
          </button>
          <button
            type="button"
            onClick={onRun}
            disabled={isRunning}
            className="flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            <span>Çalıştır</span>
          </button>
        </div>
      </header>

      {/* Clean Hierarchical Tree */}
      <div className="flex-1 overflow-y-auto px-4 py-7">
        <div className="mx-auto flex max-w-6xl flex-col items-center">
          {/* Top Orchestrator Node */}
          <div
            className="w-full max-w-md rounded-2xl border bg-[#111115] p-4 space-y-3"
            style={{ borderColor: lineColor }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Cpu className="h-4 w-4 text-zinc-300 shrink-0" />
                <span className="text-sm font-semibold text-zinc-100 truncate">
                  Ana Orkestratör
                </span>
              </div>

              <button
                type="button"
                onClick={() => onAutoRouterToggle(!autoRouterEnabled)}
                className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors shrink-0 ${
                  autoRouterEnabled
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-zinc-700 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Zap className="h-3 w-3" />
                <span>Auto Router</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-[1fr_110px] gap-2">
              <select
                value={mainModelKey}
                onChange={(e) => {
                  const found = models.find((m) => getModelKey(m) === e.target.value);
                  if (found) onSelectMainModel(found);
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
                value={mainEffort}
                onChange={(e) => onMainEffortChange(e.target.value as ReasoningEffort)}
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

            <div className="text-[11px] text-zinc-500">
              Varsayılan bağlam ve yetki sınırları otomatik iletilir.
            </div>
          </div>

          {/* Connector Lines */}
          <div className="flex w-full max-w-5xl flex-col items-center pointer-events-none select-none">
            <div className="h-6 w-[1.5px]" style={{ backgroundColor: lineColor }} />
            <div className="h-[1.5px] w-[82%]" style={{ backgroundColor: lineColor }} />
            <div className="flex w-[82%] justify-between">
              {workers.slice(0, 6).map((w) => (
                <div
                  key={w.id}
                  className="h-5 w-[1.5px]"
                  style={{
                    backgroundColor: w.status === 'running' ? '#22C55E' : lineColor,
                  }}
                />
              ))}
            </div>
          </div>

          {/* Minimal Specialist Worker Cards */}
          <div className="w-full overflow-x-auto pb-2">
            <div className="flex gap-3 min-w-max sm:min-w-0 sm:grid sm:grid-cols-2 lg:grid-cols-3">
              {workers.map((worker) => {
                const preset = getWorkerPresetById(worker.presetId);
                const badgeText = worker.permissionBadge || preset?.permissionBadge || '🛡️ Sınırlı Yetki';
                const toolHint = preset?.permissionShortLabel || 'Rol yetkisi aktif';
                const isActive = worker.status === 'running';
                const statusLabel =
                  worker.status === 'running'
                    ? 'Çalışıyor'
                    : worker.status === 'done'
                      ? 'Tamam'
                      : worker.status === 'error'
                        ? 'Hata'
                        : 'Hazır';

                return (
                  <div
                    key={worker.id}
                    className="flex flex-col w-[240px] sm:w-auto shrink-0 rounded-xl border bg-[#111115] p-3 space-y-2.5"
                    style={{ borderColor: isActive ? '#22C55E' : '#27272A' }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Bot className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-zinc-100">
                            {worker.name}
                          </div>
                          <div className="truncate text-[10px] text-zinc-500">
                            {worker.role}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`text-[10px] font-medium ${
                            isActive
                              ? 'text-emerald-400'
                              : worker.status === 'done'
                                ? 'text-zinc-300'
                                : 'text-zinc-500'
                          }`}
                        >
                          {statusLabel}
                        </span>
                        {workers.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveWorker(worker.id)}
                            className="text-zinc-600 hover:text-rose-400"
                            aria-label="İşçiyi sil"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-[1fr_92px] gap-1.5">
                      <select
                        value={worker.modelKey || ''}
                        onChange={(e) =>
                          updateWorker(worker.id, {
                            modelKey: e.target.value || null,
                            manualOverride: true,
                          })
                        }
                        aria-label={`${worker.name} modeli`}
                        className="w-full min-w-0 rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-[11px] font-mono text-zinc-200 focus:border-zinc-600 focus:outline-none"
                      >
                        {!worker.modelKey && (
                          <option value="">Ana ({mainModel?.name || '-'})</option>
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
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-1.5 py-1.5 text-[11px] text-zinc-300 focus:border-zinc-600 focus:outline-none"
                      >
                        {EFFORT_OPTIONS.map((lvl) => (
                          <option key={lvl} value={lvl} className="bg-zinc-900">
                            {lvl === 'Auto' ? '⚡ Oto' : lvl}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Tool Permission Badge + Auto Router Line */}
                    <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
                      <span
                        className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-[10px] font-medium text-zinc-300"
                        title={toolHint}
                      >
                        {badgeText}
                      </span>
                      <span className="truncate font-mono text-[9.5px] text-zinc-500">
                        {autoRouterEnabled && worker.autoAssigned && !worker.manualOverride && worker.autoReason
                          ? `Auto: ${worker.autoReason}`
                          : toolHint}
                      </span>
                    </div>
                  </div>
                );
              })}

              {/* + Yeni İşçi Ekle (6 Specialist Presets Picker) */}
              <div className="relative w-[220px] sm:w-auto shrink-0">
                <button
                  type="button"
                  onClick={() => setPresetMenuOpen((v) => !v)}
                  className="flex h-full min-h-[124px] w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-zinc-800 text-xs text-zinc-400 hover:border-zinc-600 hover:text-zinc-200 transition-colors"
                >
                  <Plus className="h-4 w-4" />
                  <span>+ Yeni İşçi Ekle</span>
                </button>

                {presetMenuOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-10"
                      onClick={() => setPresetMenuOpen(false)}
                    />
                    <div className="absolute bottom-2 left-0 right-0 z-20 rounded-xl border border-zinc-800 bg-[#141418] p-1.5 shadow-2xl space-y-0.5">
                      {WORKER_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => handleAddPresetWorker(preset.id)}
                          className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-zinc-800/80 transition-colors"
                        >
                          <div className="min-w-0">
                            <div className="truncate text-[11px] font-medium text-zinc-100">
                              {preset.name}
                            </div>
                            <div className="truncate text-[9.5px] text-zinc-500">
                              {preset.permissionShortLabel}
                            </div>
                          </div>
                          <span className="shrink-0 text-[10px] text-zinc-300">
                            {preset.permissionBadge.split(' ')[0]}
                          </span>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
