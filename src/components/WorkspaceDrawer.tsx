import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Check,
  Copy,
  Download,
  FileCode2,
  FolderOpen,
  Loader2,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Save,
  ShieldCheck,
  Terminal as TerminalIcon,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { ExecutionEnvironment, TerminalEntry, ToolCallItem, VirtualFile } from '../types/opencode';
import { inferLanguageFromPath } from '../utils/agentLogic';
import {
  getAndroidLinuxStatus,
  hasAndroidLinux,
  installAndroidUbuntu,
  removeAndroidUbuntu,
} from '../services/androidLinux';
import { AnimatedDrawer } from './MotionSystem';

interface WorkspaceDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  activeTab: 'files' | 'diff' | 'terminal';
  onTabChange: (tab: 'files' | 'diff' | 'terminal') => void;
  files: VirtualFile[];
  diffItems?: ToolCallItem[];
  onSaveFile: (path: string, content: string) => void;
  onCreateFile: (path: string, content: string) => void;
  onDeleteFile: (path: string) => void;
  onResetWorkspace: () => void;
  terminalEntries: TerminalEntry[];
  onRunTerminalCommand: (command: string, envMode?: 'host' | 'ubuntu') => void;
  onClearTerminal: () => void;
  executionEnvironment: ExecutionEnvironment;
  workspacePath: string;
  onOpenLinuxWizard?: () => void;
  undoCount?: number;
  redoCount?: number;
  onUndo?: () => void;
  onRedo?: () => void;
  focusFilePath?: string | null;
  focusRequestId?: number;
}

interface UbuntuStatus {
  installed: boolean;
  installing: boolean;
  version: string;
  sizeMb: number;
  progress: number;
  progressText: string;
  error: string | null;
}

export const WorkspaceDrawer: React.FC<WorkspaceDrawerProps> = ({
  isOpen,
  onClose,
  activeTab,
  onTabChange,
  files,
  diffItems = [],
  onSaveFile,
  onCreateFile,
  onDeleteFile,
  onResetWorkspace,
  terminalEntries,
  onRunTerminalCommand,
  onClearTerminal,
  executionEnvironment,
  workspacePath,
  onOpenLinuxWizard,
  undoCount = 0,
  redoCount = 0,
  onUndo,
  onRedo,
  focusFilePath,
  focusRequestId,
}) => {
  const [selectedPath, setSelectedPath] = useState<string>(files[0]?.path ?? '');
  const [draftContent, setDraftContent] = useState<string | null>(null);
  const [newFileName, setNewFileName] = useState('');
  const [creatingFile, setCreatingFile] = useState(false);
  const [terminalInput, setTerminalInput] = useState('');
  const [commandHistory, setCommandHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState<number>(-1);
  const [copiedEntryId, setCopiedEntryId] = useState<string | null>(null);
  const [termEnvMode, setTermEnvMode] = useState<'host' | 'ubuntu'>('host');
  const [ubuntuStatus, setUbuntuStatus] = useState<UbuntuStatus>({
    installed: false,
    installing: false,
    version: 'Ubuntu 24.04.4 LTS',
    sizeMb: 0,
    progress: 0,
    progressText: '',
    error: null,
  });

  const terminalInputRef = useRef<HTMLInputElement>(null);
  const terminalScrollRef = useRef<HTMLDivElement>(null);

  const fetchUbuntuStatus = useCallback(async () => {
    if (hasAndroidLinux()) {
      const aStatus = getAndroidLinuxStatus();
      if (aStatus) {
        const mapped: UbuntuStatus = {
          installed: aStatus.ubuntuInstalled,
          installing: aStatus.installing,
          version: aStatus.prootInstalled ? 'Ubuntu 24.04 (proot)' : 'Ubuntu 24.04',
          sizeMb: aStatus.ubuntuInstalled ? 85 : 0,
          progress: aStatus.progress,
          progressText: aStatus.progressText,
          error: aStatus.error || null,
        };
        setUbuntuStatus(mapped);
        return mapped;
      }
    }
    try {
      const res = await fetch('/api/ubuntu/status');
      if (res.ok) {
        const data = (await res.json()) as UbuntuStatus;
        setUbuntuStatus(data);
        return data;
      }
    } catch {
      // ignore
    }
    return null;
  }, []);

  useEffect(() => {
    if (!isOpen || activeTab !== 'terminal') return;
    void fetchUbuntuStatus();
  }, [isOpen, activeTab, fetchUbuntuStatus]);

  useEffect(() => {
    if (!ubuntuStatus.installing) return;
    const timer = setInterval(async () => {
      const data = await fetchUbuntuStatus();
      if (data?.installed) {
        setTermEnvMode('ubuntu');
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [ubuntuStatus.installing, fetchUbuntuStatus]);

  const handleInstallUbuntu = async () => {
    setUbuntuStatus((prev) => ({
      ...prev,
      installing: true,
      progress: 5,
      progressText: hasAndroidLinux()
        ? 'Ubuntu 24.04 ARM64 indiriliyor (proot)...'
        : 'Ubuntu 24.04.4 LTS indiriliyor (~30 MB)...',
      error: null,
    }));
    try {
      if (hasAndroidLinux()) {
        installAndroidUbuntu();
      } else {
        await fetch('/api/ubuntu/install', { method: 'POST' });
      }
      void fetchUbuntuStatus();
    } catch (err) {
      setUbuntuStatus((prev) => ({
        ...prev,
        installing: false,
        error: (err as Error).message,
      }));
    }
  };

  const handleRemoveUbuntu = async () => {
    try {
      if (hasAndroidLinux()) {
        removeAndroidUbuntu();
      } else {
        await fetch('/api/ubuntu/remove', { method: 'POST' });
      }
      setTermEnvMode('host');
      await fetchUbuntuStatus();
    } catch {
      // ignore
    }
  };

  // Auto-scroll terminal output to bottom whenever new entries arrive
  useEffect(() => {
    if (activeTab === 'terminal' && terminalScrollRef.current) {
      terminalScrollRef.current.scrollTop = terminalScrollRef.current.scrollHeight;
    }
  }, [terminalEntries, activeTab]);

  // Focus terminal input when switching to terminal tab
  useEffect(() => {
    if (activeTab === 'terminal') {
      setTimeout(() => terminalInputRef.current?.focus(), 50);
    }
  }, [activeTab]);

  useEffect(() => {
    if (!focusFilePath) return;
    const norm = focusFilePath.replace(/\\/g, '/').replace(/^\.?\//, '').toLowerCase();
    const base = norm.split('/').pop() || norm;
    const match =
      files.find((f) => f.path.replace(/\\/g, '/').replace(/^\.?\//, '').toLowerCase() === norm) ||
      files.find((f) => f.path.replace(/\\/g, '/').toLowerCase().endsWith(`/${norm}`)) ||
      files.find((f) => (f.path.replace(/\\/g, '/').split('/').pop() || '').toLowerCase() === base);
    if (match) {
      setSelectedPath(match.path);
      setDraftContent(null);
    }
  }, [focusFilePath, focusRequestId, files]);

  const activeFile = files.find((f) => f.path === selectedPath) ?? files[0];
  const editorValue = draftContent !== null ? draftContent : activeFile?.content ?? '';
  const hasUnsavedChanges = draftContent !== null && draftContent !== activeFile?.content;

  const handleSelectFile = (file: VirtualFile) => {
    setSelectedPath(file.path);
    setDraftContent(null);
  };

  const handleCreate = () => {
    const clean = newFileName.trim().replace(/^\/+/, '');
    if (!clean) return;
    onCreateFile(clean, `// ${clean}\n`);
    setSelectedPath(clean);
    setDraftContent(null);
    setNewFileName('');
    setCreatingFile(false);
  };

  const handleRunTerm = (e?: React.FormEvent) => {
    e?.preventDefault();
    const cmd = terminalInput.trim();
    if (!cmd) return;
    if (cmd === 'clear') {
      onClearTerminal();
      setTerminalInput('');
      setHistoryIndex(-1);
      return;
    }
    if (cmd === 'ubuntu install') {
      setCommandHistory((prev) => [...prev.filter((c) => c !== cmd), cmd]);
      setTerminalInput('');
      void handleInstallUbuntu();
      return;
    }
    setCommandHistory((prev) => [...prev.filter((c) => c !== cmd), cmd]);
    setHistoryIndex(-1);
    onRunTerminalCommand(cmd, termEnvMode);
    setTerminalInput('');
  };

  const handleTerminalKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (commandHistory.length === 0) return;
      const nextIdx = historyIndex === -1 ? commandHistory.length - 1 : Math.max(0, historyIndex - 1);
      setHistoryIndex(nextIdx);
      setTerminalInput(commandHistory[nextIdx]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (historyIndex === -1) return;
      if (historyIndex < commandHistory.length - 1) {
        const nextIdx = historyIndex + 1;
        setHistoryIndex(nextIdx);
        setTerminalInput(commandHistory[nextIdx]);
      } else {
        setHistoryIndex(-1);
        setTerminalInput('');
      }
    }
  };

  return (
    <AnimatedDrawer
      isOpen={isOpen}
      onClose={onClose}
      side="right"
      zIndexClass="z-50"
      backdropClassName="bg-black/60 backdrop-blur-[1px]"
      ariaLabel="Çalışma alanı ve terminal paneli"
      className="w-full sm:w-[440px] lg:w-[500px] border-l shadow-2xl"
      style={{
        backgroundColor: 'var(--oc-bg-sidebar)',
        borderColor: 'var(--oc-border)',
      }}
    >
      {/* Top Drawer Header */}
      <div
        className="flex items-center justify-between border-b px-3.5 py-2.5"
        style={{ borderColor: 'var(--oc-border)' }}
      >
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onTabChange('files')}
            className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'files' ? 'bg-white/[0.08] text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span>Dosyalar ({files.length})</span>
          </button>
          <button
            type="button"
            onClick={() => onTabChange('diff')}
            className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'diff' ? 'bg-white/[0.08] text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <FileCode2 className="h-3.5 w-3.5" />
            <span>Farklar ({diffItems.length})</span>
          </button>
          <button
            type="button"
            onClick={() => onTabChange('terminal')}
            className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'terminal' ? 'bg-white/[0.08] text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <TerminalIcon className="h-3.5 w-3.5" />
            <span>Terminal</span>
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="hidden sm:inline text-[11px] text-zinc-500">
            {executionEnvironment === 'sandbox' ? 'Dahili Sunucu' : 'Yerel Köprü'}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 sm:h-7 sm:w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
            aria-label="Paneli kapat"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Files & Editor Tab */}
      {activeTab === 'files' ? (
        <div className="flex flex-1 min-h-0 flex-col">
          {/* File list bar */}
          <div
            className="border-b p-2 max-h-44 overflow-y-auto"
            style={{ borderColor: 'var(--oc-border)' }}
          >
            <div className="mb-1.5 flex items-center justify-between px-1.5">
              <span className="font-mono text-[11px] text-zinc-500 truncate">{workspacePath}</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setCreatingFile((v) => !v)}
                  className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-zinc-300 hover:bg-white/[0.06]"
                >
                  <Plus className="h-3 w-3" />
                  <span>Yeni</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDraftContent(null);
                    setSelectedPath('');
                    onResetWorkspace();
                  }}
                  className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-zinc-400 hover:bg-white/[0.06]"
                  title="Çalışma alanı dosyalarını sıfırla"
                >
                  <RotateCcw className="h-3 w-3" />
                </button>
              </div>
            </div>

            {(() => {
              const agentsFile = files.find(
                (f) => f.path.replace(/^\.?\//, '').toLowerCase() === 'agents.md'
              );
              const handleOpenOrCreateAgentsMd = () => {
                if (agentsFile) {
                  setSelectedPath(agentsFile.path);
                  setDraftContent(null);
                  return;
                }
                const starter = `# AGENTS.md — Proje Kuralları\n\n- Yanıtları kısa, net ve Türkçe ver.\n- Mevcut mimariye ve tip güvenliğine sadık kal.\n- Değişikliklerden önce ilgili dosyaları oku, gereksiz dosya oluşturma.\n- Web arayüzlerinde koyu tema, erişilebilirlik ve mobil uyumluluk gözet.\n`;
                onCreateFile('AGENTS.md', starter);
                setSelectedPath('AGENTS.md');
                setDraftContent(null);
              };
              return (
                <button
                  type="button"
                  onClick={handleOpenOrCreateAgentsMd}
                  className={`mb-1.5 flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] transition-colors ${
                    agentsFile
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/15'
                      : 'border-[#27272A] bg-white/[0.025] text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5 font-mono truncate">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                    <span>{agentsFile ? 'AGENTS.md aktif (düzenle)' : 'AGENTS.md bulunamadı'}</span>
                  </span>
                  {!agentsFile && (
                    <span className="shrink-0 font-medium text-violet-300">+ Oluştur</span>
                  )}
                </button>
              );
            })()}

            {creatingFile && (
              <div className="mb-2 flex items-center gap-1 px-1">
                <input
                  type="text"
                  value={newFileName}
                  onChange={(e) => setNewFileName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleCreate()}
                  placeholder="örn. src/utils/helper.ts"
                  autoFocus
                  className="flex-1 rounded border bg-black/50 px-2 py-1 font-mono text-xs text-zinc-100 outline-none"
                  style={{ borderColor: 'var(--oc-border-strong)' }}
                />
                <button
                  type="button"
                  onClick={handleCreate}
                  className="rounded bg-zinc-200 px-2 py-1 text-xs font-medium text-black"
                >
                  Ekle
                </button>
              </div>
            )}

            <div className="space-y-0.5">
              {files.length === 0 ? (
                <div className="px-2 py-3 text-[11.5px] text-zinc-500">
                  Henüz dosya yok. Yukarıdan <span className="text-zinc-300">+ Yeni</span> ile oluşturun.
                </div>
              ) : (
                files.map((file) => {
                  const isSelected = activeFile?.path === file.path;
                  return (
                    <div
                      key={file.path}
                      className={`group flex items-center justify-between rounded-md px-2 py-1 text-xs ${
                        isSelected ? 'bg-white/[0.08] text-zinc-100' : 'text-zinc-400 hover:bg-white/[0.04]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleSelectFile(file)}
                        className="flex flex-1 min-w-0 items-center gap-2 text-left font-mono text-[11.5px]"
                      >
                        <FileCode2 className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                        <span className="truncate">{file.path}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (activeFile?.path === file.path) setDraftContent(null);
                          onDeleteFile(file.path);
                        }}
                        className="hidden group-hover:block p-0.5 text-zinc-500 hover:text-rose-400"
                        aria-label={`${file.path} dosyasını sil`}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Code Editor */}
          {activeFile ? (
            <div className="flex flex-1 min-h-0 flex-col">
              <div
                className="flex items-center justify-between border-b px-3 py-1.5 text-[11.5px]"
                style={{ borderColor: 'var(--oc-border)' }}
              >
                <span className="font-mono text-zinc-300 truncate">
                  {activeFile.path}
                  <span className="ml-2 text-zinc-500">({inferLanguageFromPath(activeFile.path)})</span>
                </span>
                {hasUnsavedChanges && (
                  <button
                    type="button"
                    onClick={() => {
                      onSaveFile(activeFile.path, editorValue);
                      setDraftContent(null);
                    }}
                    className="flex items-center gap-1 rounded bg-emerald-500/20 px-2 py-0.5 text-emerald-300 hover:bg-emerald-500/30"
                  >
                    <Save className="h-3 w-3" />
                    <span>Kaydet</span>
                  </button>
                )}
              </div>
              <textarea
                value={editorValue}
                onChange={(e) => setDraftContent(e.target.value)}
                spellCheck={false}
                aria-label={`${activeFile.path} kod editörü`}
                style={{ backgroundColor: 'var(--oc-bg-code)', color: 'var(--oc-text-primary)' }}
                className="flex-1 w-full resize-none p-3 font-mono text-[12px] leading-relaxed outline-none"
              />
            </div>
          ) : (
            <div className="flex flex-1 items-center justify-center p-6 text-center text-xs text-zinc-500">
              Çalışma alanı boş. Sol üstten dosya ekleyin veya ajandan dosya oluşturmasını isteyin.
            </div>
          )}
        </div>
      ) : activeTab === 'diff' ? (
        <div className="flex flex-1 min-h-0 flex-col overflow-y-auto p-3 space-y-3">
          {/* Checkpoint Undo / Redo Bar */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={undoCount <= 0}
              onClick={onUndo}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#27272A] bg-[#141417] px-2.5 py-1.5 text-[11.5px] font-medium text-zinc-200 hover:bg-white/[0.08] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Undo2 className="h-3.5 w-3.5 text-amber-400" />
              <span>Değişikliği Geri Al (/undo)</span>
              {undoCount > 0 && (
                <span className="rounded bg-white/[0.08] px-1.5 py-0.2 font-mono text-[10px] text-zinc-300">
                  {undoCount}
                </span>
              )}
            </button>

            <button
              type="button"
              disabled={redoCount <= 0}
              onClick={onRedo}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#27272A] bg-[#141417] px-2.5 py-1.5 text-[11.5px] font-medium text-zinc-200 hover:bg-white/[0.08] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Redo2 className="h-3.5 w-3.5 text-sky-400" />
              <span>İleri Al (/redo)</span>
              {redoCount > 0 && (
                <span className="rounded bg-white/[0.08] px-1.5 py-0.2 font-mono text-[10px] text-zinc-300">
                  {redoCount}
                </span>
              )}
            </button>
          </div>

          {diffItems.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center p-6 text-center space-y-2">
              <FileCode2 className="h-7 w-7 text-zinc-600" />
              <div className="text-xs font-medium text-zinc-300">Henüz kod farkı (diff) yok</div>
              <p className="text-[11.5px] text-zinc-500 max-w-xs leading-relaxed">
                Ajan bu oturumda dosya yazdığında veya düzenlediğinde satır ekleme/silme farkları burada listelenir.
              </p>
            </div>
          ) : (
            diffItems.map((item) => (
              <div
                key={item.id}
                className="overflow-hidden rounded-xl border"
                style={{ borderColor: 'var(--oc-border)', backgroundColor: '#111113' }}
              >
                <div
                  className="flex items-center justify-between gap-2 border-b px-3 py-2 text-xs"
                  style={{ borderColor: 'var(--oc-border)' }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (item.filePath) {
                        setSelectedPath(item.filePath);
                        setDraftContent(null);
                        onTabChange('files');
                      }
                    }}
                    className="font-mono text-zinc-200 hover:underline truncate text-left"
                  >
                    {item.filePath || item.summaryText}
                  </button>
                  <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums shrink-0">
                    <span className="text-emerald-400">+{item.additions ?? 0}</span>
                    <span className="text-rose-400">-{item.deletions ?? 0}</span>
                  </div>
                </div>
                {item.diffPreview ? (
                  <pre className="overflow-x-auto p-3 font-mono text-[11.5px] leading-relaxed text-zinc-300 whitespace-pre">
                    {item.diffPreview}
                  </pre>
                ) : (
                  <div className="px-3 py-2 text-[11.5px] text-zinc-500">{item.summaryText}</div>
                )}
              </div>
            ))
          )}
        </div>
      ) : (
        /* Interactive Terminal Tab */
        <div
          className="flex flex-1 min-h-0 flex-col"
          style={{ backgroundColor: 'var(--oc-bg-code)' }}
          onClick={() => terminalInputRef.current?.focus()}
        >
          {/* Ubuntu 24.04 Environment Bar */}
          <div
            className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 text-[11px]"
            style={{ borderColor: 'var(--oc-border)', backgroundColor: 'rgba(255,255,255,0.02)' }}
          >
            <div className="flex items-center gap-1 rounded-md border p-0.5" style={{ borderColor: 'var(--oc-border-strong)' }}>
              <button
                type="button"
                onClick={() => setTermEnvMode('host')}
                className={`rounded px-2 py-0.5 font-medium transition-colors ${
                  termEnvMode === 'host' ? 'bg-white/[0.1] text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                Linux / Python
              </button>
              <button
                type="button"
                onClick={() => setTermEnvMode('ubuntu')}
                className={`flex items-center gap-1 rounded px-2 py-0.5 font-medium transition-colors ${
                  termEnvMode === 'ubuntu' ? 'bg-orange-500/20 text-orange-300' : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${ubuntuStatus.installed ? 'bg-orange-400' : 'bg-zinc-600'}`} />
                <span>Ubuntu 24.04</span>
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              {ubuntuStatus.installing ? (
                <div className="flex items-center gap-1.5 text-orange-300">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span className="truncate max-w-[160px]">{ubuntuStatus.progressText || 'Kuruluyor...'}</span>
                </div>
              ) : ubuntuStatus.installed ? (
                <>
                  <span className="text-[10.5px] text-emerald-400 font-mono">
                    Hazır ({ubuntuStatus.sizeMb} MB)
                  </span>
                  <button
                    type="button"
                    onClick={handleRemoveUbuntu}
                    className="rounded px-1.5 py-0.5 text-[10.5px] text-zinc-500 hover:bg-rose-500/10 hover:text-rose-400"
                    title="Ubuntu ortamını kaldır"
                  >
                    Kaldır
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => (onOpenLinuxWizard ? onOpenLinuxWizard() : handleInstallUbuntu())}
                  className="flex items-center gap-1 rounded-md border border-orange-500/40 bg-orange-500/15 px-2 py-1 text-[11px] font-medium text-orange-200 hover:bg-orange-500/25 transition-colors"
                >
                  <Download className="h-3 w-3" />
                  <span>{onOpenLinuxWizard ? 'Kurulum Sihirbazı' : 'Ubuntu İndir (~30 MB)'}</span>
                </button>
              )}
            </div>
          </div>

          {ubuntuStatus.error && (
            <div className="border-b border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-[11px] text-rose-300">
              {ubuntuStatus.error}
            </div>
          )}

          {/* Quick Action Chips Bar */}
          <div
            className="flex items-center justify-between gap-2 border-b px-3 py-2 text-[11px] overflow-x-auto"
            style={{ borderColor: 'var(--oc-border)' }}
          >
            <div className="flex flex-nowrap items-center gap-1.5 min-w-0">
              {termEnvMode === 'ubuntu' ? (
                <>
                  <button
                    type="button"
                    onClick={() => onRunTerminalCommand('cat /etc/os-release && uname -a', 'ubuntu')}
                    className="flex shrink-0 items-center gap-1 rounded border px-2 py-0.5 font-mono text-orange-200 hover:bg-orange-500/10 transition-colors"
                    style={{ borderColor: 'var(--oc-border-strong)' }}
                  >
                    <Play className="h-2.5 w-2.5 text-orange-400" />
                    <span>os-release</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRunTerminalCommand('ls -la /workspace', 'ubuntu')}
                    className="shrink-0 rounded border px-2 py-0.5 font-mono text-zinc-300 hover:bg-white/[0.06] transition-colors"
                    style={{ borderColor: 'var(--oc-border-strong)' }}
                  >
                    ls /workspace
                  </button>
                  <button
                    type="button"
                    onClick={() => onRunTerminalCommand('whoami && pwd', 'ubuntu')}
                    className="shrink-0 rounded border px-2 py-0.5 font-mono text-zinc-300 hover:bg-white/[0.06] transition-colors"
                    style={{ borderColor: 'var(--oc-border-strong)' }}
                  >
                    whoami
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => onRunTerminalCommand("python3 -c \"print('Merhaba Dünya!')\"", 'host')}
                    className="flex shrink-0 items-center gap-1 rounded border px-2 py-0.5 font-mono text-zinc-300 hover:bg-white/[0.06] hover:text-emerald-300 transition-colors"
                    style={{ borderColor: 'var(--oc-border-strong)' }}
                    title="Python tek satırlık test çalıştır"
                  >
                    <Play className="h-2.5 w-2.5 text-emerald-400" />
                    <span>python3 test</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRunTerminalCommand('python3 --version', 'host')}
                    className="shrink-0 rounded border px-2 py-0.5 font-mono text-zinc-300 hover:bg-white/[0.06] transition-colors"
                    style={{ borderColor: 'var(--oc-border-strong)' }}
                  >
                    python3 -v
                  </button>
                  <button
                    type="button"
                    onClick={() => onRunTerminalCommand('node -v', 'host')}
                    className="shrink-0 rounded border px-2 py-0.5 font-mono text-zinc-300 hover:bg-white/[0.06] transition-colors"
                    style={{ borderColor: 'var(--oc-border-strong)' }}
                  >
                    node -v
                  </button>
                  <button
                    type="button"
                    onClick={() => onRunTerminalCommand('ls -la', 'host')}
                    className="shrink-0 rounded border px-2 py-0.5 font-mono text-zinc-300 hover:bg-white/[0.06] transition-colors"
                    style={{ borderColor: 'var(--oc-border-strong)' }}
                  >
                    ls -la
                  </button>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={onClearTerminal}
              className="text-zinc-500 hover:text-zinc-300 text-xs shrink-0"
            >
              Temizle
            </button>
          </div>

          {/* Terminal Console Output Scroll Area */}
          <div
            ref={terminalScrollRef}
            className="flex-1 overflow-y-auto p-3 space-y-3 font-mono text-[12px] cursor-text"
          >
            {terminalEntries.length === 0 ? (
              <div className="space-y-2 text-zinc-500">
                <div className="text-zinc-300 font-medium">
                  {termEnvMode === 'ubuntu'
                    ? 'Ubuntu 24.04.4 LTS Terminali'
                    : 'Dahili Linux & Python Terminali hazır (Termux gerekmez).'}
                </div>
                <div className="text-[11.5px] leading-relaxed">
                  {termEnvMode === 'ubuntu' ? (
                    ubuntuStatus.installed ? (
                      <>
                        Gerçek Ubuntu 24.04 dosya sistemi aktif. Örnek komutlar:
                        <ul className="mt-1 list-disc pl-4 space-y-0.5 text-zinc-500">
                          <li><code className="text-orange-400">cat /etc/os-release</code></li>
                          <li><code className="text-orange-400">ls -la /workspace</code></li>
                          <li><code className="text-orange-400">uname -a</code></li>
                        </ul>
                      </>
                    ) : (
                      <span>
                        Yukarıdaki <strong className="text-orange-300">Ubuntu İndir (~30 MB)</strong> butonuna tıklayarak gerçek Ubuntu 24.04.4 LTS ortamını kurabilirsiniz.
                      </span>
                    )
                  ) : (
                    <>
                      Tüm Python, Node ve shell komutlarını doğrudan çalıştırabilirsiniz:
                      <ul className="mt-1 list-disc pl-4 space-y-0.5 text-zinc-500">
                        <li><code className="text-emerald-400">python3 -c "print(10 + 20)"</code></li>
                        <li><code className="text-emerald-400">python3 dosya.py</code></li>
                        <li><code className="text-emerald-400">node -e "console.log(process.version)"</code></li>
                        <li><code className="text-emerald-400">ubuntu install</code> (Ubuntu 24.04 kurar)</li>
                      </ul>
                    </>
                  )}
                </div>
              </div>
            ) : (
              terminalEntries.map((entry) => (
                <div key={entry.id} className="space-y-1 group">
                  <div className="flex items-center justify-between text-zinc-200">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-emerald-400 font-semibold">$</span>
                      <span className="font-semibold text-zinc-100 truncate">{entry.command}</span>
                    </div>
                    <div className="flex items-center gap-2 opacity-60 group-hover:opacity-100 transition-opacity">
                      {entry.output !== '...' && (
                        <span
                          className={`text-[10px] px-1.5 py-0.2 rounded font-mono ${
                            entry.exitCode === 0 ? 'bg-emerald-500/10 text-emerald-400' : 'bg-rose-500/10 text-rose-400'
                          }`}
                        >
                          {entry.exitCode === 0 ? 'exit 0' : `exit ${entry.exitCode}`}
                        </span>
                      )}
                      {entry.output && entry.output !== '...' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            navigator.clipboard?.writeText(entry.output);
                            setCopiedEntryId(entry.id);
                            setTimeout(() => setCopiedEntryId(null), 1500);
                          }}
                          className="text-zinc-500 hover:text-zinc-300"
                          title="Çıktıyı kopyala"
                        >
                          {copiedEntryId === entry.id ? (
                            <Check className="h-3 w-3 text-emerald-400" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                        </button>
                      )}
                    </div>
                  </div>

                  {entry.output === '...' ? (
                    <div className="flex items-center gap-2 pl-4 text-amber-400 text-xs py-1">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Komut çalıştırılıyor...</span>
                    </div>
                  ) : entry.output ? (
                    <pre
                      className={`whitespace-pre-wrap pl-4 leading-relaxed font-mono text-[11.5px] ${
                        entry.exitCode === 0 ? 'text-zinc-300' : 'text-rose-400'
                      }`}
                    >
                      {entry.output}
                    </pre>
                  ) : null}
                </div>
              ))
            )}
          </div>

          {/* Terminal Input Form with Command History Navigation */}
          <form
            onSubmit={handleRunTerm}
            className="flex items-center gap-2 border-t px-3 py-2.5 transition-colors focus-within:border-emerald-500/50"
            style={{ borderColor: 'var(--oc-border)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <span className="font-mono text-xs text-emerald-400 font-bold shrink-0">$</span>
            <input
              ref={terminalInputRef}
              type="text"
              value={terminalInput}
              onChange={(e) => setTerminalInput(e.target.value)}
              onKeyDown={handleTerminalKeyDown}
              placeholder="Python veya shell komutu yazın (örn: python3 -c 'print(5*5)' veya ls)..."
              aria-label="Terminal komutu"
              className="flex-1 bg-transparent font-mono text-xs text-zinc-100 placeholder:text-zinc-600 outline-none"
            />
            <span className="hidden sm:inline font-mono text-[10px] text-zinc-600 shrink-0">↑↓ geçmiş</span>
            <button
              type="submit"
              disabled={!terminalInput.trim()}
              className="rounded px-2 py-0.5 text-[11px] font-mono font-medium text-emerald-400 hover:bg-emerald-500/10 disabled:opacity-30 disabled:pointer-events-none transition-colors shrink-0"
            >
              Çalıştır ↵
            </button>
          </form>
        </div>
      )}
    </AnimatedDrawer>
  );
};
