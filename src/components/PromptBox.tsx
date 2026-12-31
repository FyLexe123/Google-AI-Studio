import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Bot,
  ChevronDown,
  FileCode2,
  Hammer,
  Map,
  Paperclip,
  Plus,
  Sparkles,
  Square,
  Terminal as TerminalIcon,
  X,
} from 'lucide-react';
import {
  AgentMode,
  AttachmentItem,
  ConnectedProviderConfig,
  ModelDefinition,
  ReasoningEffort,
  SubAgentRun,
  VirtualFile,
} from '../types/opencode';
import { filterSlashCommands, formatTokensPerSec, getActiveTriggerQuery, getModelKey } from '../utils/agentLogic';
import { ModelSelectorPopover } from './ModelSelectorPopover';

interface PromptBoxProps {
  input: string;
  onInputChange: (val: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  isStreaming: boolean;
  mode: AgentMode;
  onModeChange: (mode: AgentMode) => void;
  models: ModelDefinition[];
  recentModelKeys: string[];
  selectedModel: ModelDefinition | null;
  onSelectModel: (model: ModelDefinition) => void;
  reasoningEffort: ReasoningEffort;
  onReasoningEffortChange: (effort: ReasoningEffort) => void;
  connectedProviders: Record<string, ConnectedProviderConfig>;
  files: VirtualFile[];
  workspaceName: string;
  workspacePath: string;
  attachments: AttachmentItem[];
  onAddAttachment: (item: AttachmentItem) => void;
  onRemoveAttachment: (id: string) => void;
  onSlashAction: (cmd: string) => void;
  onOpenProvidersSettings: (providerId?: string) => void;
  onOpenWorkspaceDrawer: () => void;
  activeSubAgents?: SubAgentRun[];
  onInspectSubAgent?: (subAgentId: string) => void;
  inspectedSubAgent?: SubAgentRun | null;
  onReturnToParentSession?: () => void;
  telemetryLine?: {
    modelName: string;
    durationSec?: number;
    tokensPerSec?: number;
    statusLabel?: string;
  } | null;
  isWelcomeScreen?: boolean;
  language?: 'tr' | 'en';
  spellCheck?: boolean;
  openModelSelectorSignal?: number;
  onOpenOrchestratorStudio?: () => void;
}

const REASONING_LEVELS: ReasoningEffort[] = ['Auto', 'None', 'Low', 'Medium', 'High', 'XHigh', 'Max'];

export const PromptBox: React.FC<PromptBoxProps> = ({
  input,
  onInputChange,
  onSubmit,
  onStop,
  isStreaming,
  mode,
  onModeChange,
  models,
  recentModelKeys,
  selectedModel,
  onSelectModel,
  reasoningEffort,
  onReasoningEffortChange,
  connectedProviders,
  files,
  workspaceName,
  workspacePath,
  attachments,
  onAddAttachment,
  onRemoveAttachment,
  onSlashAction,
  onOpenProvidersSettings,
  onOpenWorkspaceDrawer,
  activeSubAgents = [],
  onInspectSubAgent,
  inspectedSubAgent,
  onReturnToParentSession,
  telemetryLine,
  isWelcomeScreen = false,
  language = 'tr',
  spellCheck = false,
  openModelSelectorSignal = 0,
  onOpenOrchestratorStudio,
}) => {
  const isEn = language === 'en';
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const modelTriggerRef = useRef<HTMLButtonElement>(null);
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [modelPopoverOpen, setModelPopoverOpen] = useState(false);
  const [modelSelectionNotice, setModelSelectionNotice] = useState<string | null>(null);
  const [subAgentListOpen, setSubAgentListOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);

  const cursorPos = textareaRef.current?.selectionStart ?? input.length;
  const triggerState = getActiveTriggerQuery(input, cursorPos);

  const slashMatches = triggerState.trigger === '/' ? filterSlashCommands(triggerState.query) : [];
  const fileMatches =
    triggerState.trigger === '@'
      ? files.filter((f) => f.path.toLowerCase().includes(triggerState.query)).slice(0, 8)
      : [];

  const autocompleteItemsCount =
    triggerState.trigger === '/' ? slashMatches.length : triggerState.trigger === '@' ? fileMatches.length : 0;

  useEffect(() => {
    setHighlightIdx(0);
  }, [triggerState.trigger, triggerState.query]);

  // Auto-resize textarea height cleanly up to 160px
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input]);

  const prevOpenSignalRef = useRef(openModelSelectorSignal);
  useEffect(() => {
    if (openModelSelectorSignal !== prevOpenSignalRef.current) {
      prevOpenSignalRef.current = openModelSelectorSignal;
      if (openModelSelectorSignal > 0) {
        setModelPopoverOpen(true);
        setModeMenuOpen(false);
      }
    }
  }, [openModelSelectorSignal]);

  useEffect(() => {
    if (!modelPopoverOpen && !modeMenuOpen && !subAgentListOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModelPopoverOpen(false);
        setModeMenuOpen(false);
        setSubAgentListOpen(false);
        setModelSelectionNotice(null);
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [modelPopoverOpen, modeMenuOpen, subAgentListOpen]);

  const applySlashCommand = (command: string) => {
    if (
      command === '/orchestrator' ||
      command === '/build' ||
      command === '/plan' ||
      command === '/files' ||
      command === '/models' ||
      command === '/help' ||
      command === '/compact' ||
      command === '/clear'
    ) {
      if (command === '/models') {
        setModelPopoverOpen(true);
        onInputChange('');
        return;
      }
      onSlashAction(command);
      onInputChange('');
      return;
    }
    onInputChange(`${command} `);
    textareaRef.current?.focus();
  };

  const applyFileMention = (filePath: string) => {
    const before = input.slice(0, triggerState.startIndex);
    const after = input.slice(cursorPos);
    const next = `${before}@${filePath} ${after}`;
    onInputChange(next);
    setTimeout(() => textareaRef.current?.focus(), 0);
  };

  const triggerSubmit = () => {
    if (!input.trim()) return;
    if (!selectedModel) {
      setModelSelectionNotice(
        isEn ? 'Select a model before sending a message' : 'Mesaj göndermek için önce bir model seçin'
      );
      setModelPopoverOpen(true);
      setModeMenuOpen(false);
      return;
    }
    setModelSelectionNotice(null);
    onSubmit();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (autocompleteItemsCount > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightIdx((prev) => (prev + 1) % autocompleteItemsCount);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightIdx((prev) => (prev - 1 + autocompleteItemsCount) % autocompleteItemsCount);
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        if (triggerState.trigger === '/' && slashMatches[highlightIdx]) {
          applySlashCommand(slashMatches[highlightIdx].command);
        } else if (triggerState.trigger === '@' && fileMatches[highlightIdx]) {
          applyFileMention(fileMatches[highlightIdx].path);
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        onInputChange(input.slice(0, triggerState.startIndex));
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      triggerSubmit();
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const chosen = e.target.files?.[0];
    if (!chosen) return;
    const isImage = chosen.type.startsWith('image/');
    const reader = new FileReader();
    reader.onload = () => {
      onAddAttachment({
        id: `att_${Date.now()}`,
        name: chosen.name,
        kind: isImage ? 'image' : 'file',
        sizeLabel: `${Math.max(1, Math.round(chosen.size / 1024))} KB`,
        content: typeof reader.result === 'string' ? reader.result : undefined,
      });
    };
    if (isImage) {
      reader.readAsDataURL(chosen);
    } else {
      reader.readAsText(chosen);
    }
    e.target.value = '';
  };

  const modeIcon = (m: AgentMode) => {
    if (m === 'Orchestrator') return <Sparkles className="h-3.5 w-3.5 text-violet-400" />;
    if (m === 'Build') return <Hammer className="h-3.5 w-3.5 text-sky-400" />;
    return <Map className="h-3.5 w-3.5 text-amber-400" />;
  };

  // Sub-agent drill-down footer bar (matches video 02:08)
  if (inspectedSubAgent && onReturnToParentSession) {
    return (
      <div className="w-full max-w-[500px] mx-auto px-4 pb-4 pt-1">
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
          style={{
            backgroundColor: 'var(--oc-bg-elevated)',
            borderColor: 'var(--oc-border)',
          }}
        >
          <div className="flex items-center gap-2 text-zinc-400 min-w-0">
            <span
              className={`h-2 w-2 rounded-full shrink-0 ${
                inspectedSubAgent.status === 'running' ? 'bg-amber-400 animate-pulse-dot' : 'bg-emerald-400'
              }`}
            />
            <span className="text-zinc-200 font-medium shrink-0">
              {inspectedSubAgent.status === 'running' ? 'Çalışıyor' : 'Tamamlandı'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums shrink-0">{inspectedSubAgent.durationSec}s</span>
            <span aria-hidden="true">·</span>
            <span className="text-zinc-300 truncate">
              {inspectedSubAgent.agentName} · {inspectedSubAgent.providerName} · {inspectedSubAgent.modelName}
            </span>
          </div>
          <button
            type="button"
            onClick={onReturnToParentSession}
            className="rounded-lg border px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.06] transition-colors whitespace-nowrap shrink-0"
            style={{ borderColor: 'var(--oc-border-strong)' }}
          >
            Ana oturuma dön
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={`w-full max-w-[500px] mx-auto ${isWelcomeScreen ? 'px-4' : 'px-4 pb-3 pt-1'}`}>
      {/* Live Status / Sub-Agent Summary Bar above PromptBox (when in active session) */}
      {!isWelcomeScreen && (activeSubAgents.length > 0 || telemetryLine) && (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-3 text-[12px] text-zinc-500">
            {telemetryLine && (
              <span className="font-mono tabular-nums">
                {telemetryLine.modelName}
                {telemetryLine.durationSec ? ` • ${telemetryLine.durationSec} sn` : ''}
                {telemetryLine.tokensPerSec ? ` • ${formatTokensPerSec(telemetryLine.tokensPerSec)}` : ''}
              </span>
            )}
          </div>

          {activeSubAgents.length > 0 && (
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  if (activeSubAgents.length === 1 && onInspectSubAgent) {
                    onInspectSubAgent(activeSubAgents[0].id);
                  } else {
                    setSubAgentListOpen((v) => !v);
                  }
                }}
                className="flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[12px] font-medium text-zinc-200 hover:bg-white/[0.05] transition-colors"
                style={{
                  backgroundColor: 'var(--oc-bg-elevated)',
                  borderColor: 'var(--oc-border-strong)',
                }}
              >
                <Bot className="h-3.5 w-3.5 text-violet-400" />
                <span className="tabular-nums">{activeSubAgents.length} alt ajan</span>
              </button>

              {subAgentListOpen && activeSubAgents.length > 1 && (
                <div
                  className="absolute bottom-full left-0 sm:left-auto sm:right-0 mb-1.5 w-64 max-w-[calc(100vw-24px)] max-h-[45dvh] overflow-y-auto rounded-xl border p-1.5 shadow-xl z-30"
                  style={{
                    backgroundColor: 'var(--oc-bg-elevated)',
                    borderColor: 'var(--oc-border-strong)',
                  }}
                >
                  {activeSubAgents.map((sub) => (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => {
                        setSubAgentListOpen(false);
                        onInspectSubAgent?.(sub.id);
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-zinc-200 hover:bg-white/[0.06]"
                    >
                      <span className="truncate font-medium">
                        {sub.agentName}: {sub.taskTitle}
                      </span>
                      <span className="text-[11px] text-zinc-500 shrink-0">{sub.durationSec}s</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Main Prompt Input Container */}
      <div
        className={`relative rounded-xl border transition-all duration-300 focus-within:border-zinc-500 ${
          mode === 'Orchestrator'
            ? 'focus-within:shadow-[0_0_24px_-4px_rgba(139,92,246,0.35)]'
            : mode === 'Build'
              ? 'focus-within:shadow-[0_0_24px_-4px_rgba(56,189,248,0.35)]'
              : 'focus-within:shadow-[0_0_24px_-4px_rgba(245,158,11,0.35)]'
        }`}
        style={{
          backgroundColor: 'var(--oc-bg-input)',
          borderColor: 'var(--oc-border-strong)',
        }}
      >
        {/* Slash Commands or @ File Mentions Autocomplete Popover */}
        {autocompleteItemsCount > 0 && (
          <div
            className="absolute bottom-full left-0 right-0 mb-2 max-h-[min(240px,36dvh)] overflow-y-auto rounded-xl border p-1.5 shadow-2xl z-40"
            style={{
              backgroundColor: 'var(--oc-bg-elevated)',
              borderColor: 'var(--oc-border-strong)',
            }}
          >
            {triggerState.trigger === '/' &&
              slashMatches.map((item, idx) => (
                <button
                  key={item.command}
                  type="button"
                  onClick={() => applySlashCommand(item.command)}
                  className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs transition-colors ${
                    idx === highlightIdx ? 'bg-white/[0.08] text-zinc-100' : 'text-zinc-300 hover:bg-white/[0.04]'
                  }`}
                >
                  <span className="font-mono font-semibold text-violet-400">{item.command}</span>
                  <span className="text-zinc-400 truncate">{item.description}</span>
                </button>
              ))}

            {triggerState.trigger === '@' &&
              fileMatches.map((file, idx) => (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => applyFileMention(file.path)}
                  className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs transition-colors ${
                    idx === highlightIdx ? 'bg-white/[0.08] text-zinc-100' : 'text-zinc-300 hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <FileCode2 className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                    <span className="font-mono truncate">{file.path}</span>
                  </div>
                  <span className="text-[11px] text-zinc-500 shrink-0">{file.language}</span>
                </button>
              ))}
          </div>
        )}

        {/* Attachment Preview Chips */}
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-1.5 px-3.5 pt-3">
            {attachments.map((att) => (
              <div
                key={att.id}
                className="flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] text-zinc-300"
                style={{ borderColor: 'var(--oc-border-strong)', backgroundColor: 'rgba(255,255,255,0.03)' }}
              >
                <Paperclip className="h-3 w-3 text-zinc-400" />
                <span className="max-w-[140px] truncate">{att.name}</span>
                <span className="text-zinc-500">{att.sizeLabel}</span>
                <button
                  type="button"
                  onClick={() => onRemoveAttachment(att.id)}
                  className="text-zinc-500 hover:text-zinc-200"
                  aria-label={`${att.name} ekini kaldır`}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Textarea Input */}
        <div
          className="px-2.5 pt-2 pb-0.5 cursor-text"
          onClick={() => textareaRef.current?.focus()}
        >
          <textarea
            ref={textareaRef}
            rows={1}
            autoFocus
            value={input}
            onChange={(e) => onInputChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              isStreaming
                ? isEn
                  ? 'Add a follow-up message, / for commands, @ for context...'
                  : 'Takip ileti ekleyin, / komutlar için, @ bağlam için...'
                : isEn
                  ? 'Ask anything, / for commands, @ for context...'
                  : 'Bir şey sorun, / komutlar için, @ bağlam için...'
            }
            aria-label="Komut ve mesaj girişi"
            spellCheck={spellCheck}
            style={{ color: 'var(--oc-text-primary)' }}
            className="w-full min-h-[26px] resize-none bg-transparent text-[12.5px] leading-snug placeholder:text-zinc-500 outline-none"
          />
        </div>

        {/* Bottom Control Toolbar inside Prompt Box — clean single row on PC & mobile */}
        <div className="flex flex-col gap-1 px-2 pb-1.5 pt-0.5">
          <div className="flex flex-nowrap items-center justify-between gap-1.5">
            <div className="flex flex-nowrap items-center gap-1 min-w-0 flex-1">
              {/* + Attachment Button */}
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                onChange={handleFileUpload}
                aria-hidden="true"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex h-7 w-7 sm:h-5 sm:w-5 shrink-0 items-center justify-center rounded text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200 transition-colors"
                title="Dosya veya görsel ekle"
                aria-label="Dosya ekle"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>

              {/* Agent Mode Dropdown: Orchestrator | Build | Plan */}
              <div className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setModeMenuOpen((v) => !v);
                    setModelPopoverOpen(false);
                  }}
                  aria-expanded={modeMenuOpen}
                  aria-label="Ajan modu seç"
                  className="flex h-7 sm:h-auto items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-zinc-200 hover:bg-white/[0.06] transition-colors whitespace-nowrap"
                >
                  {modeIcon(mode)}
                  <span className="hidden xs:inline sm:inline">{mode === 'Orchestrator' ? 'Ork.' : mode}</span>
                  <span className="sr-only sm:hidden">{mode}</span>
                  <ChevronDown className="h-2.5 w-2.5 text-zinc-500" />
                </button>

                {modeMenuOpen && (
                  <>
                    <div className="fixed inset-0 z-30" onClick={() => setModeMenuOpen(false)} aria-hidden="true" />
                    <div
                      className="absolute bottom-full left-0 z-40 mb-1.5 w-40 max-w-[calc(100vw-24px)] max-h-[45dvh] overflow-y-auto rounded-lg border p-1 shadow-xl"
                      style={{
                        backgroundColor: 'var(--oc-bg-elevated)',
                        borderColor: 'var(--oc-border-strong)',
                      }}
                    >
                      {(['Orchestrator', 'Build', 'Plan'] as AgentMode[]).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => {
                            onModeChange(m);
                            setModeMenuOpen(false);
                            if (m === 'Orchestrator' && onOpenOrchestratorStudio) {
                              onOpenOrchestratorStudio();
                            }
                          }}
                          className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
                            mode === m ? 'bg-white/[0.08] text-zinc-100 font-medium' : 'text-zinc-300 hover:bg-white/[0.04]'
                          }`}
                        >
                          {modeIcon(m)}
                          <span>{m}</span>
                        </button>
                      ))}
                      {onOpenOrchestratorStudio && (
                        <button
                          type="button"
                          onClick={() => {
                            setModeMenuOpen(false);
                            onModeChange('Orchestrator');
                            onOpenOrchestratorStudio();
                          }}
                          className="mt-1 flex w-full items-center gap-2 rounded-md border border-violet-500/30 bg-violet-500/10 px-2 py-1.5 text-left text-[11px] font-medium text-violet-200 hover:bg-violet-500/20"
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          <span>Orkestratör Stüdyo</span>
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>

              {/* Provider & Model Selector Pill */}
              <div className="relative min-w-0 flex-1 sm:flex-initial">
                <button
                  ref={modelTriggerRef}
                  type="button"
                  onClick={() => {
                    setModelSelectionNotice(null);
                    setModelPopoverOpen((v) => !v);
                    setModeMenuOpen(false);
                  }}
                  aria-expanded={modelPopoverOpen}
                  aria-label="Model ve sağlayıcı seç"
                  className="flex h-7 sm:h-auto w-full sm:w-auto items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-zinc-300 hover:bg-white/[0.06] transition-colors min-w-0 sm:max-w-[180px] xl:max-w-[220px]"
                >
                  {selectedModel ? (
                    <>
                      <span className="hidden sm:inline text-zinc-500 shrink-0 text-[10.5px]">
                        {selectedModel.providerName}
                      </span>
                      <span className="hidden sm:inline text-zinc-600 shrink-0" aria-hidden="true">•</span>
                      <span className="truncate font-medium text-zinc-200">{selectedModel.name}</span>
                    </>
                  ) : (
                    <span className="truncate font-medium text-zinc-400">
                      {isEn ? 'Select model' : 'Model seçin'}
                    </span>
                  )}
                  <ChevronDown className="h-2.5 w-2.5 text-zinc-500 shrink-0" />
                </button>

                <ModelSelectorPopover
                  isOpen={modelPopoverOpen}
                  onClose={() => {
                    setModelPopoverOpen(false);
                    setModelSelectionNotice(null);
                  }}
                  models={models}
                  recentModelKeys={recentModelKeys}
                  selectedModelKey={selectedModel ? getModelKey(selectedModel) : null}
                  onSelectModel={(model) => {
                    setModelSelectionNotice(null);
                    onSelectModel(model);
                    setTimeout(() => textareaRef.current?.focus(), 0);
                  }}
                  connectedProviders={connectedProviders}
                  onOpenProvidersSettings={onOpenProvidersSettings}
                  selectionNotice={modelSelectionNotice}
                  anchorRef={modelTriggerRef}
                />
              </div>

              {/* Reasoning Effort: Compact single-tap cycle button on mobile */}
              {(selectedModel?.capabilities.reasoning ||
                selectedModel?.providerId === 'deepseek' ||
                selectedModel?.id.toLowerCase().includes('r1') ||
                selectedModel?.id.toLowerCase().includes('o1') ||
                selectedModel?.id.toLowerCase().includes('o3') ||
                selectedModel?.id.toLowerCase().includes('gemini') ||
                selectedModel?.id.toLowerCase().includes('claude') ||
                selectedModel?.id.toLowerCase().includes('qwq') ||
                selectedModel?.id.toLowerCase().includes('reasoner')) && (
                <button
                  type="button"
                  onClick={() => {
                    const idx = REASONING_LEVELS.indexOf(reasoningEffort);
                    onReasoningEffortChange(REASONING_LEVELS[(idx + 1) % REASONING_LEVELS.length]);
                  }}
                  className="sm:hidden shrink-0 rounded border border-violet-500/30 bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-medium text-violet-200 whitespace-nowrap"
                  title="Efor seviyesini değiştir"
                  aria-label={`Efor: ${reasoningEffort === 'Auto' ? 'Otomatik' : reasoningEffort}`}
                >
                  {reasoningEffort === 'Auto' ? '⚡Oto' : reasoningEffort}
                </button>
              )}
            </div>

            {/* Right-aligned Square Send / Stop Button */}
            <div className="flex items-center gap-1.5 shrink-0">
              {isStreaming && input.trim() && (
                <button
                  type="button"
                  onClick={triggerSubmit}
                  className="flex h-7 w-7 sm:h-5 sm:w-5 items-center justify-center rounded bg-zinc-200 text-black hover:bg-white transition-colors"
                  title={isEn ? 'Send follow-up' : 'Takip iletisi gönder'}
                  aria-label="Gönder"
                >
                  <ArrowUp className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                </button>
              )}
              {isStreaming ? (
                <button
                  type="button"
                  onClick={onStop}
                  className="flex h-7 w-7 sm:h-5 sm:w-5 items-center justify-center rounded bg-zinc-200 text-black hover:bg-white transition-colors"
                  title={isEn ? 'Stop' : 'Durdur'}
                  aria-label="Yanıtı durdur"
                >
                  <Square className="h-3 w-3 sm:h-2.5 sm:w-2.5 fill-current" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={triggerSubmit}
                  disabled={!input.trim()}
                  className="flex h-7 w-7 sm:h-5 sm:w-5 items-center justify-center rounded bg-zinc-200 text-black hover:bg-white disabled:bg-zinc-800 disabled:text-zinc-500 transition-colors"
                  title={isEn ? 'Send' : 'Gönder'}
                  aria-label="Gönder"
                >
                  <ArrowUp className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                </button>
              )}
            </div>
          </div>

          {/* Reasoning Effort Segmented Bar (Desktop dedicated micro-row — zero wrapping/collision) */}
          {(selectedModel?.capabilities.reasoning ||
            selectedModel?.providerId === 'deepseek' ||
            selectedModel?.id.toLowerCase().includes('r1') ||
            selectedModel?.id.toLowerCase().includes('o1') ||
            selectedModel?.id.toLowerCase().includes('o3') ||
            selectedModel?.id.toLowerCase().includes('gemini') ||
            selectedModel?.id.toLowerCase().includes('claude') ||
            selectedModel?.id.toLowerCase().includes('qwq') ||
            selectedModel?.id.toLowerCase().includes('reasoner')) && (
            <div className="hidden sm:flex items-center justify-between pt-0.5">
              <div
                className="flex items-center rounded border p-0.5 text-[10px] transition-all"
                style={{ borderColor: 'var(--oc-border)', backgroundColor: 'var(--oc-bg-subtle)' }}
                role="group"
                aria-label="Akıl yürütme yoğunluğu"
                title={`Akıl Yürütme Yoğunluğu: ${reasoningEffort}`}
              >
                {REASONING_LEVELS.map((lvl) => {
                  const active = reasoningEffort === lvl;
                  return (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => onReasoningEffortChange(lvl)}
                      className={`rounded px-1.5 py-0.5 text-[9.5px] font-medium transition-all whitespace-nowrap ${
                        active
                          ? lvl === 'Auto'
                            ? 'bg-emerald-500/20 text-emerald-300 shadow-sm border border-emerald-500/35'
                            : 'bg-violet-500/25 text-violet-200 shadow-sm border border-violet-500/30'
                          : 'text-zinc-500 hover:text-zinc-300 border border-transparent'
                      }`}
                      title={
                        lvl === 'Auto'
                          ? 'Otomatik Efor (Göreve göre None/Low/Medium/High)'
                          : `Düşünme Eforu: ${lvl}`
                      }
                    >
                      {lvl === 'Auto' ? '⚡Oto' : lvl}
                    </button>
                  );
                })}
              </div>
              <span className="font-mono text-[10px] text-zinc-600">
                Efor: {reasoningEffort === 'Auto' ? '⚡ Otomatik' : reasoningEffort}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Workspace Path Bar directly below PromptBox */}
      <div className="mt-2 flex items-center justify-between gap-2 px-1 pb-[env(safe-area-inset-bottom)] text-[11.5px] text-zinc-500">
        <button
          type="button"
          onClick={onOpenWorkspaceDrawer}
          className="flex items-center gap-1.5 hover:text-zinc-300 transition-colors min-w-0 shrink-0"
        >
          <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded bg-zinc-800 text-[10px] font-semibold text-zinc-300">
            A
          </span>
          <span className="font-medium text-zinc-400 truncate max-w-[110px] sm:max-w-none">{workspaceName}</span>
        </button>

        <button
          type="button"
          onClick={onOpenWorkspaceDrawer}
          className="flex items-center gap-1 font-mono text-[11px] text-zinc-500 hover:text-zinc-300 transition-colors truncate min-w-0 max-w-[58%]"
          title="Çalışma alanı dosyalarını ve terminali aç"
        >
          <TerminalIcon className="h-3 w-3 shrink-0" />
          <span className="truncate">{workspacePath}</span>
        </button>
      </div>
    </div>
  );
};
