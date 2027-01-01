import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  GitCompare,
  Globe,
  Plus,
  X,
} from 'lucide-react';
import { ToolCallItem, VirtualFile } from '../types/opencode';
import { AnimatedModal } from './MotionSystem';
import { downloadSingleFile } from '../utils/fileDownload';

interface FileQuickViewerModalProps {
  isOpen: boolean;
  filePath: string | null;
  files: VirtualFile[];
  diffItems: ToolCallItem[];
  onClose: () => void;
  onOpenInEditor: (path: string, tab: 'files' | 'diff') => void;
  onOpenLivePreview?: () => void;
  onCreateFile?: (path: string, content: string) => void;
}

function normalizePath(raw: string): string {
  return raw.trim().replace(/^['"`(]+|['"`),.;:!?]+$/g, '').replace(/\\/g, '/').replace(/^\.?\//, '');
}

function getBaseName(p: string): string {
  const parts = p.split('/');
  return parts[parts.length - 1] || p;
}

function resolveWorkspaceFile(target: string, files: VirtualFile[]): VirtualFile | undefined {
  const norm = normalizePath(target);
  const normLower = norm.toLowerCase();
  const baseLower = getBaseName(norm).toLowerCase();

  return (
    files.find((f) => normalizePath(f.path) === norm) ||
    files.find((f) => normalizePath(f.path).toLowerCase() === normLower) ||
    files.find((f) => normalizePath(f.path).toLowerCase().endsWith(`/${normLower}`)) ||
    files.find((f) => getBaseName(normalizePath(f.path)).toLowerCase() === baseLower)
  );
}

function resolveDiffItems(target: string, diffItems: ToolCallItem[]): ToolCallItem[] {
  const norm = normalizePath(target).toLowerCase();
  const base = getBaseName(norm);
  return diffItems.filter((item) => {
    if (!item.filePath) return false;
    const itemNorm = normalizePath(item.filePath).toLowerCase();
    return (
      itemNorm === norm ||
      itemNorm.endsWith(`/${norm}`) ||
      getBaseName(itemNorm) === base
    );
  });
}

function copySafely(text: string): void {
  try {
    const win = window as Window & {
      AndroidWeb?: { copyToClipboard?: (val: string) => boolean };
    };
    if (win.AndroidWeb?.copyToClipboard?.(text)) return;
  } catch {
    // fallback below
  }
  try {
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text);
      return;
    }
  } catch {
    // fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'true');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
  } catch {
    // ignore
  }
}

export const FileQuickViewerModal: React.FC<FileQuickViewerModalProps> = ({
  isOpen,
  filePath,
  files,
  diffItems,
  onClose,
  onOpenInEditor,
  onOpenLivePreview,
  onCreateFile,
}) => {
  const [cachedFilePath, setCachedFilePath] = useState<string | null>(filePath);
  useEffect(() => {
    if (filePath) setCachedFilePath(filePath);
  }, [filePath]);

  const effectiveFilePath = filePath ?? cachedFilePath;
  const cleanTarget = effectiveFilePath ? normalizePath(effectiveFilePath) : '';

  const matchedFile = useMemo(
    () => (cleanTarget ? resolveWorkspaceFile(cleanTarget, files) : undefined),
    [cleanTarget, files]
  );

  const matchedDiffs = useMemo(
    () => (cleanTarget ? resolveDiffItems(cleanTarget, diffItems) : []),
    [cleanTarget, diffItems]
  );

  const [tab, setTab] = useState<'content' | 'diff'>('content');
  const [copied, setCopied] = useState(false);
  const [downloaded, setDownloaded] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (!matchedFile && matchedDiffs.length > 0) {
      setTab('diff');
    } else {
      setTab('content');
    }
    setCopied(false);
    setDownloaded(false);
  }, [isOpen, cleanTarget, matchedFile, matchedDiffs.length]);

  const displayPath = matchedFile?.path || cleanTarget || 'dosya';
  const isHtmlFile = /\.html?$/i.test(displayPath);
  const canPreviewWeb =
    Boolean(onOpenLivePreview) &&
    (isHtmlFile || files.some((f) => normalizePath(f.path).toLowerCase() === 'index.html'));

  const totalAdd = matchedDiffs.reduce((acc, d) => acc + (d.additions ?? 0), 0);
  const totalDel = matchedDiffs.reduce((acc, d) => acc + (d.deletions ?? 0), 0);
  const contentLines = useMemo(
    () => (matchedFile?.content ?? '').split('\n'),
    [matchedFile?.content]
  );

  const handleCopy = () => {
    const payload =
      tab === 'diff'
        ? matchedDiffs.map((d) => d.diffPreview || d.summaryText).join('\n\n')
        : matchedFile?.content || '';
    if (!payload) return;
    copySafely(payload);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <AnimatedModal
      isOpen={isOpen && Boolean(filePath)}
      onClose={onClose}
      ariaLabel={`${displayPath} hızlı görüntüleyici`}
      className="oc-liquid-glass w-[min(94vw,760px)] max-h-[82vh] flex flex-col overflow-hidden rounded-[16px] border"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[#222226] bg-[#111113] px-3.5 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <FileCode2 className="h-4 w-4 text-[#818CF8] shrink-0" />
          <span className="truncate font-mono text-[12.5px] font-medium text-[#818CF8]">
            {displayPath}
          </span>
          {matchedFile ? (
            <span className="hidden sm:inline rounded bg-[#1C1C21] border border-[#2E2E34] px-1.5 py-0.5 font-mono text-[10px] text-[#A1A1AA] shrink-0">
              {contentLines.length} satır
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {matchedFile ? (
            <button
              type="button"
              onClick={() => {
                if (downloadSingleFile(matchedFile.path, matchedFile.content)) {
                  setDownloaded(true);
                  setTimeout(() => setDownloaded(false), 2000);
                }
              }}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[#A1A1AA] hover:bg-white/[0.06] hover:text-[#E4E4E7] transition-colors"
              title="Dosyayı cihazın İndirilenler klasörüne indir"
            >
              {downloaded ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#22C55E]" />
                  <span className="text-[#22C55E]">İndirildi</span>
                </>
              ) : (
                <>
                  <Download className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">İndir</span>
                </>
              )}
            </button>
          ) : null}
          {(tab === 'content' && matchedFile) || (tab === 'diff' && matchedDiffs.length > 0) ? (
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[#A1A1AA] hover:bg-white/[0.06] hover:text-[#E4E4E7] transition-colors"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#22C55E]" />
                  <span className="text-[#22C55E]">Kopyalandı</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Kopyala</span>
                </>
              )}
            </button>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-md text-[#71717A] hover:bg-white/[0.06] hover:text-[#E4E4E7] transition-colors"
            aria-label="Kapat"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center justify-between gap-2 border-b border-[#222226] bg-[#0F0F12] px-3 py-1.5">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setTab('content')}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
              tab === 'content'
                ? 'bg-white/[0.09] text-[#E4E4E7]'
                : 'text-[#71717A] hover:text-[#A1A1AA]'
            }`}
          >
            <FileCode2 className="h-3.5 w-3.5" />
            <span>İçerik</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('diff')}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
              tab === 'diff'
                ? 'bg-white/[0.09] text-[#E4E4E7]'
                : 'text-[#71717A] hover:text-[#A1A1AA]'
            }`}
          >
            <GitCompare className="h-3.5 w-3.5" />
            <span>Diff</span>
            {matchedDiffs.length > 0 && (
              <span className="inline-flex items-center gap-1 font-mono text-[10.5px] tabular-nums">
                {totalAdd > 0 && <span className="text-[#22C55E]">+{totalAdd}</span>}
                {totalDel > 0 && <span className="text-[#F87171]">-{totalDel}</span>}
              </span>
            )}
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {canPreviewWeb && isHtmlFile && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenLivePreview?.();
              }}
              className="inline-flex items-center gap-1 rounded-md border border-[#2E2E34] bg-[#1C1C21] px-2 py-1 text-[11px] font-medium text-[#E4E4E7] hover:bg-white/[0.1] transition-colors"
            >
              <Globe className="h-3 w-3 text-[#60A5FA]" />
              <span>Önizle</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenInEditor(displayPath, tab === 'diff' ? 'diff' : 'files');
            }}
            className="inline-flex items-center gap-1 rounded-md border border-[#2E2E34] bg-[#1C1C21] px-2 py-1 text-[11px] font-medium text-[#E4E4E7] hover:bg-white/[0.1] transition-colors"
          >
            <ExternalLink className="h-3 w-3" />
            <span className="hidden sm:inline">Düzenleyicide Aç</span>
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 min-h-[200px] overflow-auto bg-[#09090B]">
        {tab === 'content' ? (
          matchedFile ? (
            <div className="py-2 font-mono text-[12px] leading-[1.6] text-[#E4E4E7]">
              {contentLines.map((line, i) => (
                <div key={i} className="flex px-3 hover:bg-white/[0.025]">
                  <span className="w-10 shrink-0 select-none pr-3 text-right text-[11px] text-[#52525B] tabular-nums">
                    {i + 1}
                  </span>
                  <span className="whitespace-pre-wrap break-all flex-1 min-w-0">
                    {line || ' '}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex h-full min-h-[220px] flex-col items-center justify-center p-6 text-center space-y-3">
              <FileCode2 className="h-8 w-8 text-[#52525B]" />
              <div className="space-y-1">
                <p className="text-[13px] font-medium text-[#E4E4E7]">
                  Dosya henüz çalışma klasöründe yok
                </p>
                <p className="font-mono text-[11.5px] text-[#71717A]">{displayPath}</p>
              </div>
              {onCreateFile && cleanTarget && (
                <button
                  type="button"
                  onClick={() => {
                    onCreateFile(cleanTarget, `// ${cleanTarget}\n`);
                    onClose();
                    onOpenInEditor(cleanTarget, 'files');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#E4E4E7] px-3 py-1.5 text-[12px] font-medium text-[#09090B] hover:bg-white transition-colors"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Dosyayı Oluştur</span>
                </button>
              )}
            </div>
          )
        ) : matchedDiffs.length > 0 ? (
          <div className="space-y-3 p-3.5">
            {matchedDiffs.map((item) => (
              <div
                key={item.id}
                className="overflow-hidden rounded-[10px] border border-[#222226] bg-[#111113]"
              >
                <div className="flex items-center justify-between gap-2 border-b border-[#222226] px-3 py-1.5 text-[11.5px]">
                  <span className="truncate font-mono text-[#E4E4E7]">
                    {item.filePath || item.summaryText}
                  </span>
                  <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums shrink-0">
                    <span className="text-[#22C55E]">+{item.additions ?? 0}</span>
                    <span className="text-[#F87171]">-{item.deletions ?? 0}</span>
                  </div>
                </div>
                {item.diffPreview ? (
                  <pre className="overflow-x-auto p-3 font-mono text-[11.5px] leading-relaxed">
                    {item.diffPreview.split('\n').map((ln, idx) => {
                      const cls = ln.startsWith('+')
                        ? 'text-[#4ADE80] bg-[#22C55E]/[0.07]'
                        : ln.startsWith('-')
                          ? 'text-[#F87171] bg-[#EF4444]/[0.07]'
                          : ln.startsWith('@@')
                            ? 'text-[#818CF8]'
                            : 'text-[#A1A1AA]';
                      return (
                        <div key={idx} className={`px-1 rounded-sm ${cls}`}>
                          {ln || ' '}
                        </div>
                      );
                    })}
                  </pre>
                ) : (
                  <div className="px-3 py-2 text-[11.5px] text-[#71717A]">{item.summaryText}</div>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="flex h-full min-h-[220px] flex-col items-center justify-center p-6 text-center space-y-1.5">
            <GitCompare className="h-7 w-7 text-[#52525B]" />
            <div className="text-[12.5px] font-medium text-[#E4E4E7]">
              Bu dosya için oturum farkı (diff) yok
            </div>
            <p className="text-[11.5px] text-[#71717A] max-w-xs">
              Dosya bu oturumda değiştirildiğinde ekleme/silme satırları burada görünür.
            </p>
          </div>
        )}
      </div>
    </AnimatedModal>
  );
};
