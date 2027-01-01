import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  Copy,
  Check,
  FileCode2,
  FolderOpen,
  Image as ImageIcon,
  Mic,
  MicOff,
  Minimize2,
  Paperclip,
  Plus,
  Search,
  Sparkles,
  Square,
  Terminal as TerminalIcon,
  Trash2,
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
import { AnimatedPopover, AnimatedSheet } from './MotionSystem';
import {
  MOTION_DURATION_MS,
  MOTION_EASING,
  useAnimatedPresence,
} from '../utils/useAnimatedPresence';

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
  onClearTerminal?: () => void;
  onStopShell?: () => void;
  isShellRunning?: boolean;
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
  subAgents?: SubAgentRun[];
  onInspectSubAgent?: (subAgentId: string) => void;
  onStopSubAgent?: (subAgentId: string) => void;
  workspaceName?: string;
  workspacePath?: string;
  onSelectWorkspace?: () => void;
  contextUsagePercent?: number;
  isCompactingContext?: boolean;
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
  onClearTerminal,
  onStopShell,
  isShellRunning = false,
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
  subAgents = [],
  onInspectSubAgent,
  onStopSubAgent,
  workspaceName = 'proje',
  workspacePath = '/workspace',
  onSelectWorkspace,
  contextUsagePercent = 0,
  isCompactingContext = false,
}) => {
  const isEn = language === 'en';
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const unifiedTriggerRef = useRef<HTMLButtonElement>(null);

  const [unifiedPopoverOpen, setUnifiedPopoverOpen] = useState(false);
  const [subAgentsPopoverOpen, setSubAgentsPopoverOpen] = useState(false);
  const [shellPanelOpen, setShellPanelOpen] = useState(false);
  const [selectedShellId, setSelectedShellId] = useState<string | null>(null);
  const [shellTickerSec, setShellTickerSec] = useState(0);
  const [shellCopied, setShellCopied] = useState(false);
  const [modelSelectionNotice, setModelSelectionNotice] = useState<string | null>(null);
  const [plusSheetOpen, setPlusSheetOpen] = useState(false);
  const [plusSheetView, setPlusSheetView] = useState<PlusSheetView>('menu');
  const [sheetSearch, setSheetSearch] = useState('');
  const [sheetNotice, setSheetNotice] = useState<string | null>(null);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [isListeningVoice, setIsListeningVoice] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const speechRecRef = useRef<{ stop: () => void } | null>(null);
  const prevTermCountRef = useRef(terminalEntries.length);

  useEffect(() => {
    const onBackCheck = () => {
      if (unifiedPopoverOpen) {
        setUnifiedPopoverOpen(false);
        (window as Window & { __promptBoxBackHandled?: boolean }).__promptBoxBackHandled = true;
        return;
      }
      if (plusSheetOpen) {
        setPlusSheetOpen(false);
        (window as Window & { __promptBoxBackHandled?: boolean }).__promptBoxBackHandled = true;
        return;
      }
      if (subAgentsPopoverOpen) {
        setSubAgentsPopoverOpen(false);
        (window as Window & { __promptBoxBackHandled?: boolean }).__promptBoxBackHandled = true;
        return;
      }
      if (shellPanelOpen) {
        setShellPanelOpen(false);
        (window as Window & { __promptBoxBackHandled?: boolean }).__promptBoxBackHandled = true;
      }
    };
    window.addEventListener('opencode:close-popovers', onBackCheck);
    return () => window.removeEventListener('opencode:close-popovers', onBackCheck);
  }, [unifiedPopoverOpen, plusSheetOpen, subAgentsPopoverOpen, shellPanelOpen]);

  useEffect(() => {
    return () => {
      try {
        speechRecRef.current?.stop();
      } catch {
        // ignore cleanup error
      }
    };
  }, []);

  const handleToggleVoiceInput = () => {
    if (isListeningVoice) {
      try {
        speechRecRef.current?.stop();
      } catch {
        // ignore
      }
      speechRecRef.current = null;
      setIsListeningVoice(false);
      return;
    }

    setVoiceNotice(null);
    const win = window as unknown as {
      AndroidWeb?: { startVoiceInput?: () => string | void };
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        continuous: boolean;
        onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string }; isFinal?: boolean }> }) => void) | null;
        onerror: ((ev: { error?: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        continuous: boolean;
        onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string }; isFinal?: boolean }> }) => void) | null;
        onerror: ((ev: { error?: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };

    if (typeof win.AndroidWeb?.startVoiceInput === 'function') {
      try {
        const res = win.AndroidWeb.startVoiceInput();
        if (typeof res === 'string' && res.trim()) {
          onInputChange(input ? `${input} ${res.trim()}` : res.trim());
        }
        return;
      } catch {
        // fall through to Web Speech API
      }
    }

    const SpeechCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechCtor) {
      setVoiceNotice('Bu tarayıcıda ses tanıma desteklenmiyor.');
      setTimeout(() => setVoiceNotice(null), 2600);
      return;
    }

    try {
      const rec = new SpeechCtor();
      rec.lang = isEn ? 'en-US' : 'tr-TR';
      rec.interimResults = false;
      rec.continuous = false;
      rec.onresult = (ev) => {
        const chunks: string[] = [];
        for (let i = 0; i < ev.results.length; i++) {
          const txt = ev.results[i]?.[0]?.transcript?.trim();
          if (txt) chunks.push(txt);
        }
        const spoken = chunks.join(' ').trim();
        if (spoken) {
          onInputChange(input.trim() ? `${input.trim()} ${spoken}` : spoken);
          setTimeout(() => textareaRef.current?.focus(), 0);
        }
      };
      rec.onerror = () => {
        setIsListeningVoice(false);
        setVoiceNotice('Mikrofon erişimi veya ses algılanamadı.');
        setTimeout(() => setVoiceNotice(null), 2600);
      };
      rec.onend = () => {
        setIsListeningVoice(false);
        speechRecRef.current = null;
      };
      speechRecRef.current = rec;
      setIsListeningVoice(true);
      rec.start();
    } catch {
      setIsListeningVoice(false);
      setVoiceNotice('Ses tanıma başlatılamadı.');
      setTimeout(() => setVoiceNotice(null), 2600);
    }
  };

  useEffect(() => {
    if (terminalEntries.length > prevTermCountRef.current) {
      const latest = terminalEntries[terminalEntries.length - 1];
      if (latest) setSelectedShellId(latest.id);
    } else if (terminalEntries.length === 0) {
      setShellPanelOpen(false);
      setSelectedShellId(null);
    }
    prevTermCountRef.current = terminalEntries.length;
  }, [terminalEntries]);

  const activeShellEntry = useMemo(() => {
    if (terminalEntries.length === 0) return null;
    if (selectedShellId) {
      const match = terminalEntries.find((e) => e.id === selectedShellId);
      if (match) return match;
    }
    return terminalEntries[terminalEntries.length - 1];
  }, [terminalEntries, selectedShellId]);

  useEffect(() => {
    if (!shellPanelOpen && !isShellRunning) return;
    const baseTs = activeShellEntry?.timestamp ?? Date.now();
    const updateElapsed = () => {
      const diff = Math.max(0, Math.floor((Date.now() - baseTs) / 1000));
      setShellTickerSec(diff);
    };
    updateElapsed();
    if (!isShellRunning && !shellPanelOpen) return;
    const timer = window.setInterval(updateElapsed, 1000);
    return () => window.clearInterval(timer);
  }, [shellPanelOpen, isShellRunning, activeShellEntry?.id, activeShellEntry?.timestamp]);

  const formatShellElapsed = (sec: number): string => {
    const m = Math.floor(sec / 60);
    const s = Math.max(0, Math.floor(sec % 60));
    return `${m}m ${String(s).padStart(2, '0')}s`;
  };

  const handleCopyShellOutput = (text: string) => {
    if (!text) return;
    try {
      void navigator.clipboard?.writeText(text);
      setShellCopied(true);
      setTimeout(() => setShellCopied(false), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  const cursorPos = textareaRef.current?.selectionStart ?? input.length;
  const triggerState = getActiveTriggerQuery(input, cursorPos);

  const slashMatches = triggerState.trigger === '/' ? filterSlashCommands(triggerState.query) : [];
  const fileMatches =
    triggerState.trigger === '@'
      ? files.filter((f) => f.path.toLowerCase().includes(triggerState.query)).slice(0, 8)
      : [];

  const autocompleteItemsCount =
    triggerState.trigger === '/' ? slashMatches.length : triggerState.trigger === '@' ? fileMatches.length : 0;

  const lastAutocompleteRef = useRef<{
    trigger: '/' | '@' | null;
    slashMatches: typeof slashMatches;
    fileMatches: typeof fileMatches;
  }>({ trigger: null, slashMatches: [], fileMatches: [] });

  if (autocompleteItemsCount > 0) {
    lastAutocompleteRef.current = {
      trigger: triggerState.trigger,
      slashMatches,
      fileMatches,
    };
  }

  const autocompletePresence = useAnimatedPresence(autocompleteItemsCount > 0, MOTION_DURATION_MS);
  const renderedTrigger =
    autocompleteItemsCount > 0 ? triggerState.trigger : lastAutocompleteRef.current.trigger;
  const renderedSlashMatches =
    autocompleteItemsCount > 0 ? slashMatches : lastAutocompleteRef.current.slashMatches;
  const renderedFileMatches =
    autocompleteItemsCount > 0 ? fileMatches : lastAutocompleteRef.current.fileMatches;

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
    if (!unifiedPopoverOpen && !plusSheetOpen && !shellPanelOpen && !subAgentsPopoverOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setUnifiedPopoverOpen(false);
        setPlusSheetOpen(false);
        setShellPanelOpen(false);
        setSubAgentsPopoverOpen(false);
        setModelSelectionNotice(null);
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [unifiedPopoverOpen, plusSheetOpen, shellPanelOpen, subAgentsPopoverOpen]);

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

  const isShellMode = input.startsWith('!');

  const [composerLaunching, setComposerLaunching] = useState(false);

  const triggerSubmit = () => {
    if (!input.trim() && attachments.length === 0) return;
    if (!isShellMode && !selectedModel) {
      setModelSelectionNotice(
        isEn ? 'Select a model before sending a message' : 'Mesaj göndermek için önce bir model seçin'
      );
      setUnifiedPopoverOpen(true);
      setPlusSheetOpen(false);
      return;
    }
    setModelSelectionNotice(null);
    setComposerLaunching(true);
    window.setTimeout(() => setComposerLaunching(false), 150);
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

  const runningSubAgentsCount = subAgents.filter((s) => s.status === 'running').length;
  const workspaceInitial = (workspaceName.trim()[0] || 'A').toUpperCase();

  return (
    <div
      className={`w-full max-w-[820px] mx-auto ${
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

      {/* Floating Pills Row: "N alt ajan" + ">_ N kabuk" matching OpenCode Desktop v2 */}
      {!isWelcomeScreen &&
        ((subAgents.length > 0 && Boolean(onInspectSubAgent)) ||
          terminalEntries.length > 0 ||
          isShellRunning) && (
          <div className="mb-2 space-y-2 animate-fade-in-up">
            <div className="relative flex flex-wrap items-center justify-start gap-2">
              {subAgents.length > 0 && onInspectSubAgent && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setSubAgentsPopoverOpen((v) => !v);
                      setShellPanelOpen(false);
                      setUnifiedPopoverOpen(false);
                      setPlusSheetOpen(false);
                    }}
                    aria-expanded={subAgentsPopoverOpen}
                    className="oc-liquid-pill oc-specular-tap inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[12px] font-medium text-[#E4E4E7] hover:bg-white/[0.08] transition-colors"
                  >
                    {runningSubAgentsCount > 0 ? (
                      <span className="h-1.5 w-1.5 rounded-full bg-amber-400 animate-pulse shrink-0" />
                    ) : (
                      <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E] shrink-0" />
                    )}
                    <span className="tabular-nums">{subAgents.length} alt ajan</span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 text-[#71717A] transition-transform duration-[220ms] ease-[cubic-bezier(0.16,1,0.3,1)] ${
                        subAgentsPopoverOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  <AnimatedPopover
                    isOpen={subAgentsPopoverOpen}
                    onClose={() => setSubAgentsPopoverOpen(false)}
                    role="menu"
                    ariaLabel="Alt ajan listesi"
                    direction="up"
                    originClassName="origin-bottom-left"
                    className="oc-liquid-glass absolute bottom-full left-0 mb-2 w-[min(420px,calc(100vw-32px))] rounded-[14px] border p-2"
                  >
                    <div className="px-2 py-1 text-[11px] font-medium text-[#71717A]">
                      Alt ajanlar ({subAgents.length})
                    </div>
                    <div className="mt-1 grid max-h-[260px] grid-cols-1 gap-1.5 overflow-y-auto sm:grid-cols-2">
                      {subAgents.map((sub) => {
                        const isRunning = sub.status === 'running';
                        const isError = sub.status === 'error';
                        const isStopped = sub.status === 'stopped';
                        return (
                          <div
                            key={sub.id}
                            className="flex flex-col items-start gap-1 rounded-[10px] border border-[#222226] bg-[#141417] p-2.5 text-left hover:bg-[#1C1C1F] hover:border-[#2E2E34] transition-colors"
                          >
                            <div className="flex w-full items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setSubAgentsPopoverOpen(false);
                                  onInspectSubAgent(sub.id);
                                }}
                                className="flex items-center gap-1.5 min-w-0 flex-1 text-left"
                              >
                                {isRunning ? (
                                  <span className="h-1.5 w-1.5 rounded-full bg-amber-400 animate-pulse shrink-0" />
                                ) : isError || isStopped ? (
                                  <AlertCircle className="h-3.5 w-3.5 text-[#F87171] shrink-0" />
                                ) : (
                                  <CheckCircle2 className="h-3.5 w-3.5 text-[#22C55E] shrink-0" />
                                )}
                                <span className="truncate font-mono text-[11.5px] font-medium text-[#E4E4E7]">
                                  {sub.agentName}
                                </span>
                              </button>
                              {isRunning && onStopSubAgent ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onStopSubAgent(sub.id);
                                  }}
                                  className="inline-flex h-5 w-5 items-center justify-center rounded border border-[#F87171]/40 bg-[#3F1111]/85 text-[#F87171] hover:bg-[#3F1111] transition-colors shrink-0"
                                  title="Alt ajanı durdur"
                                  aria-label={`${sub.agentName} alt ajanını durdur`}
                                >
                                  <Square className="h-2.5 w-2.5 fill-current" />
                                </button>
                              ) : (
                                <span className="font-mono text-[10.5px] text-[#71717A] tabular-nums shrink-0">
                                  {sub.durationSec > 0 ? `${sub.durationSec}s` : ''}
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setSubAgentsPopoverOpen(false);
                                onInspectSubAgent(sub.id);
                              }}
                              className="flex w-full flex-col items-start gap-0.5 text-left"
                            >
                              <span className="w-full truncate font-mono text-[10.5px] text-[#71717A]">
                                {sub.modelName}
                              </span>
                              <span className="line-clamp-1 w-full text-[11.5px] text-[#A1A1AA]">
                                {sub.taskTitle}
                              </span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </AnimatedPopover>
                </div>
              )}

              {(terminalEntries.length > 0 || isShellRunning) && (
                <button
                  type="button"
                  onClick={() => {
                    setShellPanelOpen((v) => !v);
                    setSubAgentsPopoverOpen(false);
                    setUnifiedPopoverOpen(false);
                    setPlusSheetOpen(false);
                  }}
                  aria-expanded={shellPanelOpen}
                  aria-label="Kabuk oturum panelini aç veya kapat"
                  className={`oc-liquid-pill oc-specular-tap inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[12px] font-medium transition-colors ${
                    shellPanelOpen ? 'text-white' : 'text-[#E4E4E7] hover:bg-white/[0.08]'
                  }`}
                >
                  <TerminalIcon
                    className={`h-3.5 w-3.5 shrink-0 ${
                      isShellRunning ? 'text-[#F59E0B] animate-pulse' : 'text-[#A1A1AA]'
                    }`}
                  />
                  <span className="tabular-nums">
                    {Math.max(1, terminalEntries.length)} kabuk
                  </span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 text-[#71717A] transition-transform duration-[220ms] ease-[cubic-bezier(0.16,1,0.3,1)] ${
                      shellPanelOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
              )}
            </div>

            {/* Smooth Expandable Shell Output Drawer (220ms cubic-bezier(0.16, 1, 0.3, 1)) */}
            {(terminalEntries.length > 0 || isShellRunning) && (
              <div
                className="oc-accordion"
                data-open={shellPanelOpen ? 'true' : 'false'}
                aria-hidden={!shellPanelOpen}
              >
                <div className="oc-accordion-inner">
                  <div className="overflow-hidden rounded-[12px] border border-[#222226] bg-black shadow-2xl">
                    {/* Header: > $ command   |   30m 35s   Durdur / Temizle */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#222226] bg-[#111113] px-3 py-2">
                      <div className="flex min-w-0 flex-1 items-center gap-2 font-mono text-[12px]">
                        <span className="text-[#F59E0B] font-semibold shrink-0">&gt;</span>
                        <span className="truncate text-[#E4E4E7]">
                          {activeShellEntry ? `$ ${activeShellEntry.command}` : '$ kabuk'}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 font-mono text-[11px]">
                        <span className="text-[#71717A] tabular-nums">
                          {formatShellElapsed(shellTickerSec)}
                        </span>

                        {activeShellEntry && (
                          <button
                            type="button"
                            onClick={() => handleCopyShellOutput(activeShellEntry.output)}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[#71717A] hover:bg-white/[0.06] hover:text-[#E4E4E7] transition-colors"
                            title="Çıktıyı kopyala"
                            aria-label="Kabuk çıktısını kopyala"
                          >
                            {shellCopied ? (
                              <Check className="h-3.5 w-3.5 text-[#22C55E]" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                        )}

                        {isShellRunning && onStopShell ? (
                          <button
                            type="button"
                            onClick={onStopShell}
                            className="rounded-md border border-[#3F1111] bg-[#3F1111]/80 px-2 py-0.5 text-[11px] font-medium text-[#F87171] hover:bg-[#3F1111] transition-colors"
                          >
                            Durdur
                          </button>
                        ) : onClearTerminal && terminalEntries.length > 0 ? (
                          <button
                            type="button"
                            onClick={() => {
                              onClearTerminal();
                              setShellPanelOpen(false);
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-[#27272A] bg-[#141417] px-2 py-0.5 text-[11px] font-medium text-[#A1A1AA] hover:bg-white/[0.08] hover:text-[#E4E4E7] transition-colors"
                          >
                            <Trash2 className="h-3 w-3" />
                            <span>Temizle</span>
                          </button>
                        ) : null}
                      </div>
                    </div>

                    {/* Multi-entry switcher when more than 1 shell command has run */}
                    {terminalEntries.length > 1 && (
                      <div className="flex items-center gap-1 overflow-x-auto border-b border-[#222226] bg-[#0B0B0D] px-2.5 py-1.5">
                        {terminalEntries.slice(-8).map((entry) => {
                          const isSelected = activeShellEntry?.id === entry.id;
                          return (
                            <button
                              key={entry.id}
                              type="button"
                              onClick={() => setSelectedShellId(entry.id)}
                              className={`flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[10.5px] whitespace-nowrap shrink-0 transition-colors ${
                                isSelected
                                  ? 'border-[#3F3F46] bg-[#1C1C1F] text-[#E4E4E7]'
                                  : 'border-transparent text-[#71717A] hover:bg-white/[0.04] hover:text-[#A1A1AA]'
                              }`}
                            >
                              <span
                                className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                                  entry.exitCode === 0 ? 'bg-[#22C55E]' : 'bg-[#F87171]'
                                }`}
                              />
                              <span className="max-w-[140px] truncate">{entry.command}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Live Black Monospace Terminal Log Body */}
                    <pre className="max-h-[200px] overflow-auto bg-black p-3 font-mono text-[12px] leading-[1.6] text-[#E4E4E7] whitespace-pre-wrap break-words">
                      {activeShellEntry?.output || (isShellRunning ? 'Çalıştırılıyor...' : '(çıktı yok)')}
                    </pre>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

      {/* Removable Attachment Preview Chips above Composer */}
      {attachments.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5 px-1">
          {attachments.map((att) => (
            <div
              key={att.id}
              className="flex items-center gap-1.5 rounded-xl border border-[#222226] bg-[#111113] px-2.5 py-1 text-[11.5px] text-[#E4E4E7]"
            >
              {att.kind === 'image' && att.content ? (
                <img
                  src={att.content}
                  alt={att.name}
                  className="h-5 w-5 rounded object-cover shrink-0"
                />
              ) : (
                <Paperclip className="h-3 w-3 text-[#71717A] shrink-0" />
              )}
              <span className="max-w-[140px] truncate">{att.name}</span>
              <span className="text-[10.5px] text-[#71717A]">{att.sizeLabel}</span>
              <button
                type="button"
                onClick={() => onRemoveAttachment(att.id)}
                className="ml-0.5 rounded-full p-0.5 text-[#71717A] hover:bg-white/10 hover:text-[#E4E4E7]"
                aria-label={`${att.name} ekini kaldır`}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Automatic >= 85% Context Compaction Warning Pill */}
      {!isWelcomeScreen && contextUsagePercent >= 85 && (
        <div className="mb-2 flex items-center justify-between gap-2 rounded-[14px] border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-[12px] text-amber-200 animate-fade-in-up">
          <div className="flex items-center gap-1.5 min-w-0">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-400 shrink-0" />
            <span className="truncate font-medium">
              Bağlam %{Math.round(contextUsagePercent)} doldu
            </span>
          </div>
          <button
            type="button"
            disabled={isCompactingContext}
            onClick={() => onSlashAction('/compact')}
            className="oc-specular-tap inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-400/20 px-2.5 py-1 text-[11px] font-semibold text-amber-100 hover:bg-amber-400/30 transition-colors shrink-0 whitespace-nowrap disabled:opacity-60"
          >
            <Minimize2 className="h-3 w-3 shrink-0" />
            <span>{isCompactingContext ? 'Sıkıştırılıyor...' : 'Sıkıştır (/compact)'}</span>
          </button>
        </div>
      )}

      {/* Single Cohesive Liquid Glass Composer Capsule (smoothly shifts to amber in ! Shell Mode) */}
      <div
        className={`relative rounded-[20px] border transition-[transform,opacity] duration-[150ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform ${
          composerLaunching ? 'scale-[0.985]' : 'scale-100'
        } ${
          isShellMode ? 'oc-liquid-glass-amber' : 'oc-liquid-glass'
        }`}
      >
        {/* Slash Commands or @ File Mentions Autocomplete Popover */}
        {autocompletePresence.shouldRender && (
          <div
            className="oc-liquid-glass absolute bottom-full left-0 right-0 mb-2 max-h-[min(240px,36dvh)] overflow-y-auto rounded-[16px] border p-1.5 z-40 origin-bottom will-change-transform"
            style={{
              opacity: autocompletePresence.isActive ? 1 : 0,
              transform: autocompletePresence.isActive
                ? 'translate3d(0, 0, 0) scale(1)'
                : 'translate3d(0, 8px, 0) scale(0.96)',
              transitionProperty: 'transform, opacity',
              transitionDuration: `${MOTION_DURATION_MS}ms`,
              transitionTimingFunction: MOTION_EASING,
              pointerEvents: autocompletePresence.isActive ? 'auto' : 'none',
            }}
          >
            {renderedTrigger === '/' &&
              renderedSlashMatches.map((item, idx) => (
                <button
                  key={item.command}
                  type="button"
                  onClick={() => applySlashCommand(item.command)}
                  style={{ paddingTop: 'var(--oc-menu-py, 8px)', paddingBottom: 'var(--oc-menu-py, 8px)' }}
                  className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 text-left text-xs transition-colors ${
                    idx === highlightIdx ? 'bg-white/[0.08] text-zinc-100' : 'text-zinc-300 hover:bg-white/[0.04]'
                  }`}
                >
                  <span className="font-mono font-semibold text-violet-400">{item.command}</span>
                  <span className="text-zinc-400 truncate">{item.description}</span>
                </button>
              ))}

            {renderedTrigger === '@' &&
              renderedFileMatches.map((file, idx) => (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => applyFileMention(file.path)}
                  style={{ paddingTop: 'var(--oc-menu-py, 8px)', paddingBottom: 'var(--oc-menu-py, 8px)' }}
                  className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 text-left text-xs transition-colors ${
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
              isShellMode
                ? 'Kabuk komutu girin (ör. ls, pwd, python app.py)...'
                : isStreaming
                  ? isEn
                    ? 'Add a follow-up; / for commands, @ for context...'
                    : 'Takip iletisi ekleyin; komutlar için /, bağlam için @...'
                  : isEn
                    ? 'Ask anything, / for commands, ! for shell...'
                    : 'Bir şey sorun, / komutlar, ! kabuk, @ bağlam için...'
            }
            aria-label={isShellMode ? 'Kabuk komutu girişi' : 'Komut ve mesaj girişi'}
            spellCheck={isShellMode ? false : spellCheck}
            style={{
              color: isShellMode ? '#FDE68A' : 'var(--oc-text-primary)',
              maxHeight: '120px',
              fontSize: isShellMode ? 'var(--oc-font-size-code, 13.5px)' : 'var(--oc-font-size-base, 14.5px)',
            }}
            className={`w-full min-h-[26px] max-h-[120px] resize-none bg-transparent leading-[1.45] placeholder:text-[#52525B] outline-none overflow-y-auto ${
              isShellMode ? 'font-mono' : ''
            }`}
          />
        </div>

        {/* Bottom Row: Strictly 3 Clean Controls (+ | Unified Pill | Send/Stop) */}
        <div className="flex items-center justify-between gap-2 px-2.5 pb-2.5 pt-1">
          {/* Far Left: Circular 34px + Button or $_ Kabuk Badge */}
          <div className="flex items-center gap-2 shrink-0">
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
              className="oc-specular-tap flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-zinc-200 hover:bg-white/[0.14] transition-colors"
            >
              <Plus className="h-4 w-4" />
            </button>

            {isShellMode && (
              <span className="inline-flex items-center gap-1 rounded-md border border-[#F59E0B]/45 bg-[#F59E0B]/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#F59E0B] animate-fade-in-up">
                <span>$_</span>
                <span>Kabuk</span>
              </span>
            )}
          </div>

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
              className="oc-specular-tap flex max-w-full items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-medium text-zinc-300 hover:bg-white/[0.08] hover:text-zinc-100 transition-colors min-w-0"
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

          {/* Far Right: Circular 34px Stop (■) / Mic (🎤 when empty) / Send (↑) Button */}
          {isStreaming ? (
            <button
              type="button"
              onClick={onStop}
              className="oc-specular-tap flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full bg-rose-500 text-white hover:bg-rose-400 transition-colors"
              title={isEn ? 'Stop' : 'Durdur'}
              aria-label="Yanıtı durdur"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
            </button>
          ) : !input.trim() && attachments.length === 0 ? (
            <button
              type="button"
              onClick={handleToggleVoiceInput}
              className={`oc-specular-tap flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full transition-colors ${
                isListeningVoice
                  ? 'bg-rose-500 text-white animate-pulse'
                  : 'bg-white/[0.08] border border-white/[0.1] text-zinc-200 hover:bg-white/[0.14]'
              }`}
              title={isListeningVoice ? 'Dinlemeyi durdur' : 'Sesli komut (Türkçe)'}
              aria-label={isListeningVoice ? 'Sesli komutu durdur' : 'Sesli komut başlat'}
            >
              {isListeningVoice ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
          ) : (
            <button
              type="button"
              onClick={triggerSubmit}
              className={`oc-specular-tap flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full transition-colors ${
                isShellMode
                  ? 'bg-[#F59E0B] text-black hover:bg-[#D97706]'
                  : 'bg-white text-black hover:bg-zinc-200'
              }`}
              title={isShellMode ? 'Komutu çalıştır' : isEn ? 'Send' : 'Gönder'}
              aria-label={isShellMode ? 'Komutu çalıştır' : 'Gönder'}
            >
              <ArrowUp className="h-4 w-4" />
            </button>
          )}
        </div>
        {voiceNotice && (
          <div className="mt-1.5 px-1 text-[11px] font-mono text-amber-300 animate-fade-in-up">
            {voiceNotice}
          </div>
        )}
      </div>

      {/* Empty Screen Bottom Row: Project Selector (left) + Working Directory Path (right) */}
      {isWelcomeScreen && (
        <div className="mt-2.5 flex items-center justify-between gap-3 px-1.5 text-[12px]">
          <button
            type="button"
            onClick={onSelectWorkspace}
            className="inline-flex items-center gap-2 rounded-md px-1.5 py-1 text-[#A1A1AA] hover:bg-white/[0.05] hover:text-[#E4E4E7] transition-colors min-w-0"
          >
            <span className="flex h-4.5 w-4.5 items-center justify-center rounded bg-[#27272A] font-mono text-[10px] font-semibold text-[#E4E4E7] shrink-0">
              {workspaceInitial}
            </span>
            <span className="truncate font-medium">{workspaceName}</span>
            <ChevronDown className="h-3.5 w-3.5 text-[#52525B] shrink-0" />
          </button>

          <span className="truncate font-mono text-[11px] text-[#52525B]">
            {workspacePath}
          </span>
        </div>
      )}

      {/* + Attachment Bottom Sheet (Liquid Glass) */}
      <AnimatedSheet
        isOpen={plusSheetOpen}
        onClose={() => setPlusSheetOpen(false)}
        ariaLabel="Ekleme seçenekleri"
        backdropClassName="bg-black/60"
        className="oc-liquid-glass w-full max-w-[480px] max-h-[70dvh] flex flex-col overflow-hidden rounded-t-[20px] sm:rounded-[20px] sm:mb-4 border"
        style={{
          paddingBottom: 'env(safe-area-inset-bottom)',
        }}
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
                  onClick={() => {
                    if (!input.startsWith('!')) {
                      onInputChange(`!${input.trimStart()}`);
                    }
                    setPlusSheetOpen(false);
                    setTimeout(() => textareaRef.current?.focus(), 0);
                  }}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[13.5px] text-zinc-100 hover:bg-white/[0.06] transition-colors"
                >
                  <TerminalIcon className="h-4 w-4 text-[#F59E0B] shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">Kabuk Modu (!)</div>
                    <div className="text-[11.5px] text-zinc-500 truncate">
                      LLM&apos;e gitmeden doğrudan terminal komutu çalıştır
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

                {!isWelcomeScreen && (
                  <button
                    type="button"
                    disabled={isCompactingContext}
                    onClick={() => {
                      setPlusSheetOpen(false);
                      onSlashAction('/compact');
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[13.5px] text-zinc-100 hover:bg-white/[0.06] transition-colors disabled:opacity-60"
                  >
                    <Minimize2 className="h-4 w-4 text-violet-400 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="font-medium">
                        {isCompactingContext ? 'Bağlam Sıkıştırılıyor...' : 'Bağlamı Sıkıştır (/compact)'}
                      </div>
                      <div className="text-[11.5px] text-zinc-500 truncate">
                        Eski mesajları teknik özetle sıkıştırıp token alanını boşalt
                      </div>
                    </div>
                  </button>
                )}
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
      </AnimatedSheet>
    </div>
  );
};
