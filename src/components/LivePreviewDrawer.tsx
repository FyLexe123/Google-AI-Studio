import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Globe,
  Monitor,
  RefreshCw,
  Smartphone,
  Terminal,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { VirtualFile } from '../types/opencode';
import { AnimatedDrawer } from './MotionSystem';

interface LivePreviewDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  files: VirtualFile[];
  onFixError: (errorSummary: string) => void;
}

interface PreviewLogItem {
  id: string;
  level: 'log' | 'warn' | 'error';
  text: string;
  timestamp: number;
}

function normalizePath(p: string): string {
  return p.replace(/^\.?\//, '').replace(/\\/g, '/').toLowerCase();
}

function findFileByRef(files: VirtualFile[], ref: string): VirtualFile | undefined {
  const cleanRef = ref.split('?')[0].split('#')[0].replace(/^\.?\//, '').replace(/\\/g, '/');
  const normRef = cleanRef.toLowerCase();
  return (
    files.find((f) => normalizePath(f.path) === normRef) ||
    files.find((f) => normalizePath(f.path).endsWith(`/${normRef}`))
  );
}

/**
 * Bundles HTML, CSS, and JS files from the workspace into a single self-contained srcDoc
 * with a lightweight postMessage bridge capturing console errors and runtime exceptions.
 */
function buildPreviewSrcDoc(files: VirtualFile[]): { html: string; entryName: string | null } {
  const bridgeScript = `<script>
(function(){
  function send(level, args){
    try {
      var text = Array.prototype.slice.call(args).map(function(a){
        if (a && a.stack) return a.stack;
        if (typeof a === 'object') { try { return JSON.stringify(a); } catch(e) { return String(a); } }
        return String(a);
      }).join(' ');
      window.parent.postMessage({ type: 'opencode-preview-console', level: level, text: text }, '*');
    } catch(e){}
  }
  var oErr = console.error, oWarn = console.warn, oLog = console.log;
  console.error = function(){ send('error', arguments); oErr && oErr.apply(console, arguments); };
  console.warn = function(){ send('warn', arguments); oWarn && oWarn.apply(console, arguments); };
  console.log = function(){ send('log', arguments); oLog && oLog.apply(console, arguments); };
  window.addEventListener('error', function(ev){
    var loc = ev.filename ? ' (' + ev.filename + ':' + ev.lineno + ')' : '';
    send('error', [(ev.message || 'Çalışma zamanı hatası') + loc]);
  });
  window.addEventListener('unhandledrejection', function(ev){
    send('error', ['Yakalanmayan Promise Hatası: ' + (ev.reason && ev.reason.message ? ev.reason.message : String(ev.reason))]);
  });
})();
</script>`;

  const htmlFile =
    files.find((f) => normalizePath(f.path) === 'index.html') ||
    files.find((f) => normalizePath(f.path).endsWith('/index.html')) ||
    files.find((f) => normalizePath(f.path).endsWith('.html'));

  const cssFiles = files.filter((f) => normalizePath(f.path).endsWith('.css'));
  const jsFiles = files.filter(
    (f) =>
      normalizePath(f.path).endsWith('.js') &&
      !normalizePath(f.path).includes('config')
  );

  if (!htmlFile) {
    if (cssFiles.length === 0 && jsFiles.length === 0) {
      return { html: '', entryName: null };
    }
    const inlineCss = cssFiles.map((c) => `/* ${c.path} */\n${c.content}`).join('\n');
    const inlineJs = jsFiles.map((j) => `// ${j.path}\n${j.content}`).join('\n');
    return {
      entryName: 'Otomatik Birleştirme',
      html: `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
${bridgeScript}
<style>${inlineCss}</style>
</head>
<body>
<div id="root"></div>
<div id="app"></div>
<script>${inlineJs}</script>
</body>
</html>`,
    };
  }

  let doc = htmlFile.content;
  const inlinedPaths = new Set<string>();

  // Inline local <link rel="stylesheet" href="..."> tags
  doc = doc.replace(
    /<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["'][^>]*\/?>/gi,
    (full, href: string) => {
      if (/^https?:\/\//i.test(href) || href.startsWith('//')) return full;
      const target = findFileByRef(files, href);
      if (!target) return full;
      inlinedPaths.add(normalizePath(target.path));
      return `<style>/* ${target.path} */\n${target.content}\n</style>`;
    }
  );
  doc = doc.replace(
    /<link\b[^>]*href=["']([^"']+)["'][^>]*rel=["']stylesheet["'][^>]*\/?>/gi,
    (full, href: string) => {
      if (/^https?:\/\//i.test(href) || href.startsWith('//')) return full;
      const target = findFileByRef(files, href);
      if (!target) return full;
      inlinedPaths.add(normalizePath(target.path));
      return `<style>/* ${target.path} */\n${target.content}\n</style>`;
    }
  );

  // Inline local <script src="..."></script> tags
  doc = doc.replace(
    /<script\b([^>]*)src=["']([^"']+)["']([^>]*)>\s*<\/script>/gi,
    (full, pre: string, src: string, post: string) => {
      if (/^https?:\/\//i.test(src) || src.startsWith('//')) return full;
      const target = findFileByRef(files, src);
      if (!target) return full;
      inlinedPaths.add(normalizePath(target.path));
      const attrs = `${pre} ${post}`.trim();
      return `<script ${attrs}>/* ${target.path} */\n${target.content}\n</script>`;
    }
  );

  // Inject bridge script early in <head> or at document start
  if (/<head[^>]*>/i.test(doc)) {
    doc = doc.replace(/<head[^>]*>/i, (m) => `${m}\n${bridgeScript}`);
  } else {
    doc = `${bridgeScript}\n${doc}`;
  }

  return { html: doc, entryName: htmlFile.path };
}

export const LivePreviewDrawer: React.FC<LivePreviewDrawerProps> = ({
  isOpen,
  onClose,
  files,
  onFixError,
}) => {
  const [viewport, setViewport] = useState<'mobile' | 'desktop'>('desktop');
  const [reloadKey, setReloadKey] = useState(0);
  const [logs, setLogs] = useState<PreviewLogItem[]>([]);
  const [consoleOpen, setConsoleOpen] = useState(true);

  const preview = useMemo(() => buildPreviewSrcDoc(files), [files]);

  useEffect(() => {
    if (!isOpen) return;
    setLogs([]);
  }, [isOpen, reloadKey, preview.entryName]);

  useEffect(() => {
    if (!isOpen) return;
    const handleMsg = (ev: MessageEvent) => {
      const data = ev.data as { type?: string; level?: string; text?: string } | null;
      if (!data || data.type !== 'opencode-preview-console') return;
      const level: PreviewLogItem['level'] =
        data.level === 'error' ? 'error' : data.level === 'warn' ? 'warn' : 'log';
      setLogs((prev) => [
        ...prev.slice(-49),
        {
          id: `pl_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          level,
          text: String(data.text || ''),
          timestamp: Date.now(),
        },
      ]);
      if (level === 'error') {
        setConsoleOpen(true);
      }
    };
    window.addEventListener('message', handleMsg);
    return () => window.removeEventListener('message', handleMsg);
  }, [isOpen]);

  const errorLogs = logs.filter((l) => l.level === 'error');
  const latestErrorText = errorLogs.map((e) => e.text).slice(-5).join('\n');

  return (
    <AnimatedDrawer
      isOpen={isOpen}
      onClose={onClose}
      side="right"
      ariaLabel="Canlı Web Önizleme"
      backdropClassName="bg-black/60 backdrop-blur-[1px]"
      className="flex h-full w-full max-w-[920px] flex-col border-l shadow-2xl"
      style={{ backgroundColor: '#0B0B0D', borderColor: '#222226' }}
    >
      {/* Top Toolbar */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2.5 shrink-0"
        style={{ borderColor: '#222226', backgroundColor: '#111113' }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <Globe className="h-4 w-4 text-sky-400 shrink-0" />
          <span className="text-[13px] font-semibold text-[#F4F4F5] truncate">
            Canlı Önizleme
          </span>
          {preview.entryName && (
            <span className="hidden sm:inline truncate font-mono text-[11px] text-[#71717A]">
              · {preview.entryName}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Mobile 390px / Desktop Toggle */}
          <div className="flex items-center rounded-lg border border-[#27272A] bg-[#09090B] p-0.5">
            <button
              type="button"
              onClick={() => setViewport('mobile')}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                viewport === 'mobile'
                  ? 'bg-[#27272A] text-white'
                  : 'text-[#71717A] hover:text-[#E4E4E7]'
              }`}
              title="Mobil görünüm (390px)"
            >
              <Smartphone className="h-3.5 w-3.5" />
              <span>390px</span>
            </button>
            <button
              type="button"
              onClick={() => setViewport('desktop')}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                viewport === 'desktop'
                  ? 'bg-[#27272A] text-white'
                  : 'text-[#71717A] hover:text-[#E4E4E7]'
              }`}
              title="Masaüstü görünüm"
            >
              <Monitor className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Masaüstü</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#27272A] bg-[#141417] text-[#A1A1AA] hover:text-white transition-colors"
            title="Önizlemeyi yenile"
            aria-label="Önizlemeyi yenile"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#A1A1AA] hover:bg-white/[0.06] hover:text-white transition-colors"
            aria-label="Önizlemeyi kapat"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Preview Stage */}
      <div className="flex flex-1 min-h-0 items-stretch justify-center overflow-auto bg-[#050507] p-3">
        {preview.html ? (
          <div
            className={`flex flex-col overflow-hidden bg-white shadow-2xl transition-all duration-200 ${
              viewport === 'mobile'
                ? 'w-[390px] max-w-full rounded-[24px] border-[6px] border-[#27272A]'
                : 'h-full w-full rounded-[12px] border border-[#27272A]'
            }`}
            style={viewport === 'mobile' ? { minHeight: 'min(760px, 100%)' } : undefined}
          >
            <iframe
              key={`${reloadKey}_${preview.entryName}`}
              title="OpenCode Canlı Web Önizleme"
              sandbox="allow-scripts allow-modals allow-forms"
              srcDoc={preview.html}
              className="h-full w-full flex-1 bg-white"
            />
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
            <Globe className="h-8 w-8 text-[#52525B]" />
            <div className="text-[13.5px] font-medium text-[#E4E4E7]">
              Önizlenecek HTML / CSS / JS dosyası bulunamadı
            </div>
            <p className="max-w-sm text-[12px] text-[#71717A] leading-relaxed">
              Çalışma klasöründe <span className="font-mono text-[#A1A1AA]">index.html</span> veya web
              dosyaları oluşturduğunuzda burada canlı olarak çalışır.
            </p>
          </div>
        )}
      </div>

      {/* Console & One-Tap Fix Error Dock */}
      <div
        className="shrink-0 border-t"
        style={{
          borderColor: '#222226',
          backgroundColor: '#0E0E11',
          paddingBottom: 'env(safe-area-inset-bottom)',
        }}
      >
        <div className="flex items-center justify-between gap-2 px-3.5 py-2">
          <button
            type="button"
            onClick={() => setConsoleOpen((v) => !v)}
            className="flex items-center gap-2 text-[12px] font-medium text-[#A1A1AA] hover:text-[#E4E4E7] transition-colors"
          >
            <Terminal className="h-3.5 w-3.5 shrink-0" />
            <span>Konsol</span>
            {errorLogs.length > 0 && (
              <span className="inline-flex items-center gap-1 rounded bg-[#3F1111] px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-[#F87171]">
                <AlertTriangle className="h-3 w-3" />
                {errorLogs.length} hata
              </span>
            )}
          </button>

          <div className="flex items-center gap-1.5">
            {errorLogs.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  onFixError(latestErrorText);
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#F87171] px-2.5 py-1 text-[11.5px] font-semibold text-black hover:bg-[#FCA5A5] transition-colors"
              >
                <Wrench className="h-3 w-3" />
                <span>Bu hatayı düzelt</span>
              </button>
            )}
            {logs.length > 0 && (
              <button
                type="button"
                onClick={() => setLogs([])}
                className="rounded-md p-1 text-[#71717A] hover:bg-white/[0.06] hover:text-[#E4E4E7]"
                title="Konsolu temizle"
                aria-label="Konsolu temizle"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <div
          className="oc-accordion"
          data-open={consoleOpen ? 'true' : 'false'}
          aria-hidden={!consoleOpen}
        >
          <div className="oc-accordion-inner">
            <div className="max-h-36 overflow-y-auto border-t border-[#222226] bg-black px-3.5 py-2 font-mono text-[11.5px] space-y-1">
              {logs.length === 0 ? (
                <div className="text-[#52525B]">Konsol temiz — henüz çıktı veya hata yok.</div>
              ) : (
                logs.map((log) => (
                  <div
                    key={log.id}
                    className={`whitespace-pre-wrap break-words ${
                      log.level === 'error'
                        ? 'text-[#F87171]'
                        : log.level === 'warn'
                          ? 'text-amber-300'
                          : 'text-[#A1A1AA]'
                    }`}
                  >
                    {log.text}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </AnimatedDrawer>
  );
};
