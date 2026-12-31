import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUp,
  ChevronDown,
  FileCode2,
  FolderOpen,
  Image as ImageIcon,
  Paperclip,
  Plus,
  Search,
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
  TerminalEntry,
  VirtualFile,
} from '../types/opencode';
import { filterSlashCommands, getActiveTriggerQuery, getModelKey } from '../utils/agentLogic';
import { SLASH_COMMANDS } from '../data/providersAndModels';
import { BUILTIN_SKILLS } from '../data/skillsCatalog';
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
  terminalEntries?: TerminalEntry[];
  attachments: AttachmentItem[];
  onAddAttachment: (item: AttachmentItem) => void;
  onRemoveAttachment: (id: string) => void;
  onSlashAction: (cmd: string) => void;
  onOpenProvidersSettings: (providerId?: string) => void;
  inspectedSubAgent?: SubAgentRun | null;
  onReturnToParentSession?: () => void;
  isWelcomeScreen?: boolean;
  language?: 'tr' | 'en';
  spellCheck?: boolean;
  openModelSelectorSignal?: number;
  openSkillsSheetSignal?: number;
  activeOrchestratorWorkerCount?: number;
  onOpenOrchestratorStudio?: () => void;
}

type PlusSheetView = 'menu' | 'project_files' | 'skills_commands';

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
  terminalEntries = [],
  attachments,
  onAddAttachment,
  onRemoveAttachment,
  onSlashAction,
  onOpenProvidersSettings,
  inspectedSubAgent,
  onReturnToParentSession,
  isWelcomeScreen = false,
  language = 'tr',
  spellCheck = false,
  openModelSelectorSignal = 0,
  openSkillsSheetSignal = 0,
  activeOrchestratorWorkerCount = 0,
  onOpenOrchestratorStudio,
}) => {
  const isEn = language === 'en';
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const unifiedTriggerRef = useRef<HTMLButtonElement>(null);

  const [unifiedPopoverOpen, setUnifiedPopoverOpen] = useState(false);
  const [modelSelectionNotice, setModelSelectionNotice] = useState<string | null>(null);
  const [plusSheetOpen, setPlusSheetOpen] = useState(false);
  const [plusSheetView, setPlusSheetView] = useState<PlusSheetView>('menu');
  const [sheetSearch, setSheetSearch] = useState('');
  const [sheetNotice, setSheetNotice] = useState<string | null>(null);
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

  // Auto-resize textarea cleanly from 1 line up to 5 lines (~120px)
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [input]);

  const prevOpenSignalRef = useRef(openModelSelectorSignal);
  useEffect(() => {
    if (openModelSelectorSignal !== prevOpenSignalRef.current) {
      prevOpenSignalRef.current = openModelSelectorSignal;
      if (openModelSelectorSignal > 0) {
        setUnifiedPopoverOpen(true);
        setPlusSheetOpen(false);
      }
    }
  }, [openModelSelectorSignal]);

  const prevSkillsSignalRef = useRef(openSkillsSheetSignal);
  useEffect(() => {
    if (openSkillsSheetSignal !== prevSkillsSignalRef.current) {
      prevSkillsSignalRef.current = openSkillsSheetSignal;
      if (openSkillsSheetSignal > 0) {
        setPlusSheetView('skills_commands');
        setSheetSearch('');
        setSheetNotice(null);
        setPlusSheetOpen(true);
        setUnifiedPopoverOpen(false);
      }
    }
  }, [openSkillsSheetSignal]);

  useEffect(() => {
    if (!unifiedPopoverOpen && !plusSheetOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setUnifiedPopoverOpen(false);
        setPlusSheetOpen(false);
        setModelSelectionNotice(null);
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [unifiedPopoverOpen, plusSheetOpen]);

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
        setUnifiedPopoverOpen(true);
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
    if (!input.trim() && attachments.length === 0) return;
    if (!selectedModel) {
      setModelSelectionNotice(
        isEn ? 'Select a model before sending a message' : 'Mesaj göndermek için önce bir model seçin'
      );
      setUnifiedPopoverOpen(true);
      setPlusSheetOpen(false);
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

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>, forceImage = false) => {
    const selectedFiles = Array.from(e.target.files ?? []);
    if (selectedFiles.length === 0) return;

    for (const chosen of selectedFiles) {
      const isImage = forceImage || chosen.type.startsWith('image/');
      const reader = new FileReader();
      reader.onload = () => {
        onAddAttachment({
          id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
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
    }
    e.target.value = '';
    setPlusSheetOpen(false);
  };

  const handleAttachProjectFile = (file: VirtualFile) => {
    const byteLen = new Blob([file.content]).size;
    onAddAttachment({
      id: `att_vfs_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: file.path,
      kind: 'file',
      sizeLabel: `${Math.max(1, Math.round(byteLen / 1024))} KB`,
      content: file.content,
    });
    setPlusSheetOpen(false);
    setTimeout(() => textareaRef.current?.focus(), 0);
  };

  const handleAttachLatestTerminalOrUsb = () => {
    const latestTerm = terminalEntries[terminalEntries.length - 1];
    let usbBuffer = '';
    try {
      const win = window as unknown as { AndroidUSB?: { readUsbSerial?: () => string } };
      usbBuffer = win.AndroidUSB?.readUsbSerial?.() || '';
    } catch {
      usbBuffer = '';
    }

    const parts: string[] = [];
    if (latestTerm) {
      parts.push(`$ ${latestTerm.command}\n${latestTerm.output || '(çıktı yok)'}`);
    }
    if (usbBuffer.trim()) {
      parts.push(`[USB Seri Çıktısı]\n${usbBuffer.trim()}`);
    }

    if (parts.length === 0) {
      setSheetNotice('Henüz terminal veya USB seri çıktısı yok.');
      return;
    }

    const combined = parts.join('\n\n');
    const kb = Math.max(1, Math.round(new Blob([combined]).size / 1024));
    onAddAttachment({
      id: `att_term_${Date.now()}`,
      name: usbBuffer.trim() ? 'usb-terminal-output.log' : 'terminal-output.log',
      kind: 'file',
      sizeLabel: `${kb} KB`,
      content: combined,
    });
    setSheetNotice(null);
    setPlusSheetOpen(false);
    setTimeout(() => textareaRef.current?.focus(), 0);
  };

  const filteredProjectFiles = useMemo(() => {
    const q = sheetSearch.trim().toLowerCase();
    if (!q) return files.slice(0, 40);
    return files.filter((f) => f.path.toLowerCase().includes(q)).slice(0, 40);
  }, [files, sheetSearch]);

  const filteredSkills = useMemo(() => {
    const q = sheetSearch.trim().toLowerCase();
    if (!q) return BUILTIN_SKILLS;
    return BUILTIN_SKILLS.filter(
      (s) => s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q)
    );
  }, [sheetSearch]);

  const effortShort = reasoningEffort === 'Auto' ? 'Otomatik' : reasoningEffort;
  const selectorPillLabel = selectedModel
    ? `${mode} · ${selectedModel.name}`
    : `${mode} · ${effortShort}`;

  if (inspectedSubAgent && onReturnToParentSession) {
    return (
      <div className="w-full max-w-[780px] mx-auto px-4 pb-4 pt-1">
        <div
          className="flex items-center justify-between gap-2 rounded-[22px] border px-4 py-2.5 text-xs"
          style={{
            backgroundColor: '#141417',
            borderColor: '#26262A',
          }}
        >
          <span className="text-zinc-300 truncate">
            {inspectedSubAgent.agentName} · {inspectedSubAgent.modelName}
          </span>
          <button
            type="button"
            onClick={onReturnToParentSession}
            className="rounded-full border border-white/15 bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-zinc-100 hover:bg-white/[0.12] transition-colors whitespace-nowrap shrink-0"
          >
            Ana oturuma dön
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`w-full max-w-[780px] mx-auto ${
        isWelcomeScreen ? 'px-4' : 'px-3 sm:px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-1'
      }`}
    >
      {/* Hidden native file/photo inputs triggered by + Bottom Sheet */}
      <input
        ref={photoInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => handleFileUpload(e, true)}
        aria-hidden="true"
      />
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => handleFileUpload(e, false)}
        aria-hidden="true"
      />

      {/* Removable Attachment Preview Chips above Composer */}
      {attachments.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5 px-1">
          {attachments.map((att) => (
            <div
              key={att.id}
              className="flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11.5px] text-zinc-200"
              style={{ borderColor: '#27272A', backgroundColor: '#111113' }}
            >
              {att.kind === 'image' && att.content ? (
                <img
                  src={att.content}
                  alt={att.name}
                  className="h-5 w-5 rounded object-cover shrink-0"
                />
              ) : (
                <Paperclip className="h-3 w-3 text-zinc-400 shrink-0" />
              )}
              <span className="max-w-[140px] truncate">{att.name}</span>
              <span className="text-[10.5px] text-zinc-500">{att.sizeLabel}</span>
              <button
                type="button"
                onClick={() => onRemoveAttachment(att.id)}
                className="ml-0.5 rounded-full p-0.5 text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
                aria-label={`${att.name} ekini kaldır`}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Single Cohesive Composer Capsule */}
      <div
        className="relative rounded-[22px] border transition-colors focus-within:border-zinc-600"
        style={{
          backgroundColor: '#141417',
          borderColor: '#26262A',
        }}
      >
        {/* Slash Commands or @ File Mentions Autocomplete Popover */}
        {autocompleteItemsCount > 0 && (
          <div
            className="absolute bottom-full left-0 right-0 mb-2 max-h-[min(240px,36dvh)] overflow-y-auto rounded-[16px] border p-1.5 shadow-2xl z-40"
            style={{
              backgroundColor: '#111113',
              borderColor: '#27272A',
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

        {/* Top Row: Clean Auto-Growing Textarea (1 line -> max 5 lines / 120px) */}
        <div
          className="px-4 pt-3 pb-1 cursor-text"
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
              isEn ? 'Ask anything...' : 'Bir şey sorun...'
            }
            aria-label="Komut ve mesaj girişi"
            spellCheck={spellCheck}
            style={{ color: 'var(--oc-text-primary)', maxHeight: '120px' }}
            className="w-full min-h-[26px] max-h-[120px] resize-none bg-transparent text-[15px] leading-[1.45] placeholder:text-zinc-500 outline-none overflow-y-auto"
          />
        </div>

        {/* Bottom Row: Strictly 3 Clean Controls (+ | Unified Pill | Send/Stop) */}
        <div className="flex items-center justify-between gap-2 px-2.5 pb-2.5 pt-1">
          {/* Far Left: Circular 34px + Button */}
          <button
            type="button"
            onClick={() => {
              setPlusSheetView('menu');
              setSheetSearch('');
              setSheetNotice(null);
              setPlusSheetOpen((v) => !v);
              setUnifiedPopoverOpen(false);
            }}
            aria-expanded={plusSheetOpen}
            aria-label="Ekleme seçenekleri"
            className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-zinc-200 hover:bg-white/[0.12] transition-colors"
          >
            <Plus className="h-4 w-4" />
          </button>

          {/* Center: Single Unified Mode/Model/Effort Pill */}
          <div className="flex min-w-0 flex-1 justify-center">
            <button
              ref={unifiedTriggerRef}
              type="button"
              onClick={() => {
                setModelSelectionNotice(null);
                setUnifiedPopoverOpen((v) => !v);
                setPlusSheetOpen(false);
              }}
              aria-expanded={unifiedPopoverOpen}
              aria-label="Ajan modu, model ve efor seç"
              className="flex max-w-full items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-medium text-zinc-300 hover:bg-white/[0.06] hover:text-zinc-100 transition-colors min-w-0"
            >
              <span className="truncate">{selectorPillLabel}</span>
              <ChevronDown className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
            </button>

            <ModelSelectorPopover
              isOpen={unifiedPopoverOpen}
              onClose={() => {
                setUnifiedPopoverOpen(false);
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
              anchorRef={unifiedTriggerRef}
              mode={mode}
              onModeChange={onModeChange}
              reasoningEffort={reasoningEffort}
              onReasoningEffortChange={onReasoningEffortChange}
              activeOrchestratorWorkerCount={activeOrchestratorWorkerCount}
              onOpenOrchestratorStudio={onOpenOrchestratorStudio}
            />
          </div>

          {/* Far Right: Circular 34px Send (↑) / Stop (■) Button */}
          {isStreaming ? (
            <button
              type="button"
              onClick={onStop}
              className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full bg-rose-500 text-white hover:bg-rose-400 transition-colors"
              title={isEn ? 'Stop' : 'Durdur'}
              aria-label="Yanıtı durdur"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
            </button>
          ) : (
            <button
              type="button"
              onClick={triggerSubmit}
              disabled={!input.trim() && attachments.length === 0}
              className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full bg-white text-black hover:bg-zinc-200 disabled:bg-zinc-800 disabled:text-zinc-500 transition-colors"
              title={isEn ? 'Send' : 'Gönder'}
              aria-label="Gönder"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* + Attachment Bottom Sheet / Popover */}
      {plusSheetOpen && (
        <>
          <div
            className="fixed inset-0 z-40 bg-black/55 backdrop-blur-[2px]"
            onClick={() => setPlusSheetOpen(false)}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-label="Ekleme seçenekleri"
            className="fixed inset-x-3 bottom-3 sm:inset-auto sm:left-1/2 sm:-translate-x-1/2 sm:bottom-20 z-50 w-auto sm:w-full sm:max-w-[440px] max-h-[70dvh] flex flex-col overflow-hidden rounded-[16px] border shadow-2xl animate-fadeIn"
            style={{ backgroundColor: '#111113', borderColor: '#27272A' }}
          >
            {plusSheetView === 'menu' ? (
              <div className="p-2 space-y-1">
                <div className="flex items-center justify-between px-3 py-1.5">
                  <span className="text-xs font-medium text-zinc-400">Bağlam ve dosya ekle</span>
                  <button
                    type="button"
                    onClick={() => setPlusSheetOpen(false)}
                    className="rounded-md p-1 text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200"
                    aria-label="Kapat"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                {sheetNotice && (
                  <div className="mx-2 rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
                    {sheetNotice}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setSheetSearch('');
                    setSheetNotice(null);
                    setPlusSheetView('project_files');
                  }}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[13.5px] text-zinc-100 hover:bg-white/[0.06] transition-colors"
                >
                  <FolderOpen className="h-4 w-4 text-emerald-400 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">Proje Klasöründen Dosya Bağla (@ Bağlam)</div>
                    <div className="text-[11.5px] text-zinc-500 truncate">
                      Çalışma klasöründeki {files.length} dosyadan seç
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => photoInputRef.current?.click()}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[13.5px] text-zinc-100 hover:bg-white/[0.06] transition-colors"
                >
                  <ImageIcon className="h-4 w-4 text-sky-400 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">Fotoğraf veya Ekran Görüntüsü Ekle</div>
                    <div className="text-[11.5px] text-zinc-500 truncate">
                      Galeri veya ekran görüntüsü seç
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[13.5px] text-zinc-100 hover:bg-white/[0.06] transition-colors"
                >
                  <Paperclip className="h-4 w-4 text-zinc-300 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">Telefondan Harici Dosya Seç</div>
                    <div className="text-[11.5px] text-zinc-500 truncate">
                      Herhangi bir kod, log veya belge ekle
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSheetSearch('');
                    setSheetNotice(null);
                    setPlusSheetView('skills_commands');
                  }}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[13.5px] text-zinc-100 hover:bg-white/[0.06] transition-colors"
                >
                  <Sparkles className="h-4 w-4 text-violet-400 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">Yetenek (Skill) veya Komut Seç (/)</div>
                    <div className="text-[11.5px] text-zinc-500 truncate">
                      android-arch, usb-serial, deep-debug ve komutlar
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={handleAttachLatestTerminalOrUsb}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[13.5px] text-zinc-100 hover:bg-white/[0.06] transition-colors"
                >
                  <TerminalIcon className="h-4 w-4 text-amber-400 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">Son Terminal / USB Çıktısını Ekle</div>
                    <div className="text-[11.5px] text-zinc-500 truncate">
                      Son komut veya seri port çıktısını bağlam yap
                    </div>
                  </div>
                </button>
              </div>
            ) : plusSheetView === 'project_files' ? (
              <div className="flex flex-col min-h-0 max-h-[68dvh]">
                <div className="flex items-center gap-2 border-b px-3 py-2.5" style={{ borderColor: '#27272A' }}>
                  <button
                    type="button"
                    onClick={() => setPlusSheetView('menu')}
                    className="rounded-md p-1 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
                    aria-label="Geri"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <Search className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
                  <input
                    type="text"
                    value={sheetSearch}
                    onChange={(e) => setSheetSearch(e.target.value)}
                    placeholder="Klasördeki dosyalarda ara..."
                    autoFocus
                    className="flex-1 bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 outline-none"
                  />
                </div>
                <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
                  {filteredProjectFiles.length === 0 ? (
                    <div className="px-3 py-6 text-center text-xs text-zinc-500">
                      Klasörde eşleşen dosya bulunamadı.
                    </div>
                  ) : (
                    filteredProjectFiles.map((file) => (
                      <button
                        key={file.path}
                        type="button"
                        onClick={() => handleAttachProjectFile(file)}
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs text-zinc-200 hover:bg-white/[0.06]"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <FileCode2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                          <span className="font-mono truncate">{file.path}</span>
                        </div>
                        <span className="text-[11px] text-zinc-500 shrink-0">{file.language}</span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            ) : (
              <div className="flex flex-col min-h-0 max-h-[68dvh]">
                <div className="flex items-center gap-2 border-b px-3 py-2.5" style={{ borderColor: '#27272A' }}>
                  <button
                    type="button"
                    onClick={() => setPlusSheetView('menu')}
                    className="rounded-md p-1 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
                    aria-label="Geri"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <Search className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
                  <input
                    type="text"
                    value={sheetSearch}
                    onChange={(e) => setSheetSearch(e.target.value)}
                    placeholder="Yetenek veya komut ara..."
                    autoFocus
                    className="flex-1 bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 outline-none"
                  />
                </div>
                <div className="flex-1 overflow-y-auto p-2 space-y-3">
                  <div>
                    <div className="px-2.5 py-1 text-[11px] font-medium text-zinc-500">Yetenekler (Skills)</div>
                    <div className="space-y-0.5">
                      {filteredSkills.map((sk) => (
                        <button
                          key={sk.id}
                          type="button"
                          onClick={() => {
                            onAddAttachment({
                              id: `att_skill_${sk.id}_${Date.now()}`,
                              name: `skill:${sk.name}`,
                              kind: 'file',
                              sizeLabel: 'Yetenek',
                              content: sk.promptSnippet,
                            });
                            setPlusSheetOpen(false);
                            setTimeout(() => textareaRef.current?.focus(), 0);
                          }}
                          className="flex w-full flex-col rounded-lg px-3 py-2 text-left hover:bg-white/[0.06]"
                        >
                          <span className="font-mono text-xs font-medium text-violet-300">{sk.name}</span>
                          <span className="text-[11px] text-zinc-500">{sk.description}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="px-2.5 py-1 text-[11px] font-medium text-zinc-500">Hızlı Komutlar (/)</div>
                    <div className="space-y-0.5">
                      {SLASH_COMMANDS.map((cmd) => (
                        <button
                          key={cmd.command}
                          type="button"
                          onClick={() => {
                            setPlusSheetOpen(false);
                            applySlashCommand(cmd.command);
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs hover:bg-white/[0.06]"
                        >
                          <span className="font-mono font-medium text-zinc-200">{cmd.command}</span>
                          <span className="text-[11px] text-zinc-500 truncate">{cmd.description}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
