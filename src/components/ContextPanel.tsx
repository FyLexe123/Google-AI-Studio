import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  FileCode2,
  MessageSquare,
  Minimize2,
  MoreHorizontal,
  Plug,
  Settings2,
  SlidersHorizontal,
  Wrench,
  X,
} from 'lucide-react';
import {
  AppPreferences,
  ChatSession,
  InstalledIntegration,
  ModelDefinition,
  VirtualFile,
} from '../types/opencode';
import {
  ContextCategoryItem,
  computeContextBreakdown,
  formatContextCompact,
} from '../utils/contextAnalytics';
import { AnimatedDrawer, AnimatedSheet } from './MotionSystem';

interface ContextPanelProps {
  isOpen: boolean;
  onClose: () => void;
  session: ChatSession | null;
  selectedModel: ModelDefinition | null;
  files: VirtualFile[];
  integrations: InstalledIntegration[];
  enabledExtensions?: AppPreferences['extensions'];
  projectMemoryMarkdown?: string;
  codeModeEnabled?: boolean;
  onCompactSession: () => void;
}

type ChartMode = 'added' | 'total' | 'cache';

const iconForCategory = (id: string) => {
  switch (id) {
    case 'code_mode':
      return <Code2 className="h-3.5 w-3.5 text-[#A1A1AA] shrink-0" />;
    case 'messages':
      return <MessageSquare className="h-3.5 w-3.5 text-[#A1A1AA] shrink-0" />;
    case 'skills':
      return <FileCode2 className="h-3.5 w-3.5 text-[#A1A1AA] shrink-0" />;
    case 'tools':
      return <Wrench className="h-3.5 w-3.5 text-[#A1A1AA] shrink-0" />;
    case 'mcp':
      return <Plug className="h-3.5 w-3.5 text-[#A1A1AA] shrink-0" />;
    case 'system':
      return <Settings2 className="h-3.5 w-3.5 text-[#A1A1AA] shrink-0" />;
    default:
      return <MoreHorizontal className="h-3.5 w-3.5 text-[#A1A1AA] shrink-0" />;
  }
};

export const ContextPanel: React.FC<ContextPanelProps> = ({
  isOpen,
  onClose,
  session,
  selectedModel,
  files,
  integrations,
  enabledExtensions,
  projectMemoryMarkdown,
  codeModeEnabled = true,
  onCompactSession,
}) => {
  const [showRaw, setShowRaw] = useState(false);
  const [chartMode, setChartMode] = useState<ChartMode>('added');
  const [hoveredTurnIdx, setHoveredTurnIdx] = useState<number | null>(null);
  const [copiedRaw, setCopiedRaw] = useState(false);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(min-width: 768px)');
    const sync = () => setIsDesktop(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const data = useMemo(
    () =>
      computeContextBreakdown({
        session,
        selectedModel,
        files,
        integrations,
        enabledExtensions,
        projectMemoryMarkdown,
        codeModeEnabled,
      }),
    [session, selectedModel, files, integrations, enabledExtensions, projectMemoryMarkdown, codeModeEnabled]
  );

  const handleDownloadJson = () => {
    try {
      const jsonStr = JSON.stringify(data.rawSnapshot, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `opencode-context-${Date.now()}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      // ignore download failure in restricted webviews
    }
  };

  const handleCopyRaw = () => {
    const jsonStr = JSON.stringify(data.rawSnapshot, null, 2);
    try {
      void navigator.clipboard?.writeText(jsonStr);
      setCopiedRaw(true);
      setTimeout(() => setCopiedRaw(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const pctClamped = Math.max(0, Math.min(100, data.usagePercent));
  const r = 7;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ - (pctClamped / 100) * circ;
  const ringColor =
    pctClamped >= 85 ? '#F87171' : pctClamped >= 65 ? '#F59E0B' : pctClamped >= 40 ? '#E4E4E7' : '#A1A1AA';

  // Proportional stacked blocks for "Kullanılan bağlam" matching the reference screenshot
  const denom = Math.max(1, data.usedTokens);
  const codePct = Math.round((data.codeModeTokens / denom) * 100);
  const skillsPct = Math.round((data.skillsTokens / denom) * 100);
  const msgPct = Math.round((data.messagesTokens / denom) * 100);
  const toolsPct = Math.round((data.toolCatalogTokens / denom) * 100);
  const unattPct = Math.round((data.unattributedTokens / denom) * 100);

  const primaryFlex = Math.max(1.5, data.codeModeTokens / denom * 10);
  const skillsFlex = Math.max(0.8, data.skillsTokens / denom * 10);
  const middleFlex = Math.max(0.8, (data.messagesTokens + data.toolCatalogTokens) / denom * 10);
  const unattFlex = data.unattributedTokens > 0 ? Math.max(0.75, data.unattributedTokens / denom * 10) : 0;

  // Bar chart values based on active filter
  const chartValues = data.turns.map((t) =>
    chartMode === 'added' ? t.addedTokens : chartMode === 'total' ? t.cumulativeTokens : t.cachedTokens
  );
  const maxChartVal = Math.max(1, ...chartValues);
  const hoveredTurn = hoveredTurnIdx !== null ? data.turns[hoveredTurnIdx] : null;

  const renderCategoryRow = (item: ContextCategoryItem) => {
    const barPct = Math.max(item.tokens > 0 ? 2 : 0, Math.min(100, item.pctOfUsed));
    return (
      <div key={item.id} className="flex items-center gap-2.5 py-1.5 text-[12px] min-w-0">
        <div className="flex items-center gap-2 min-w-0 flex-1 max-w-[155px]">
          {iconForCategory(item.id)}
          <span className="truncate font-medium text-[#E4E4E7]">{item.label}</span>
        </div>

        <div className="hidden min-[380px]:flex flex-1 items-center justify-end gap-2 min-w-[60px]">
          {item.badgeText && (
            <span className="font-mono text-[10.5px] text-[#71717A] whitespace-nowrap shrink-0">
              {item.badgeText}
            </span>
          )}
          <div className="h-[3px] flex-1 max-w-[110px] overflow-hidden rounded-full bg-[#222226]">
            <div
              className="h-full rounded-full transition-all duration-[220ms]"
              style={{ width: `${barPct}%`, backgroundColor: item.color }}
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 ml-auto font-mono text-[11.5px] tabular-nums shrink-0">
          <span className="font-medium text-[#E4E4E7] w-11 text-right">
            {formatContextCompact(item.tokens)}
          </span>
          <span className="text-[#71717A] w-9 text-right">
            {item.pctOfUsed < 1 && item.pctOfUsed > 0 ? `${item.pctOfUsed}%` : `${Math.round(item.pctOfUsed)}%`}
          </span>
        </div>
      </div>
    );
  };

  const panelInner = (
    <div className="flex h-full flex-col bg-[#09090B] text-[#E4E4E7]">
      {/* Top Tab-Style Header matching OpenCode v2 Screenshot */}
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[#222226] px-3">
        <div className="flex items-center gap-2 rounded-md border border-[#222226] bg-[#141417] px-2.5 py-1 text-[12.5px] font-medium text-[#E4E4E7]">
          <svg className="h-3.5 w-3.5 -rotate-90 shrink-0" viewBox="0 0 18 18" aria-hidden="true">
            <circle cx="9" cy="9" r={r} fill="none" stroke="#27272A" strokeWidth="2" />
            <circle
              cx="9"
              cy="9"
              r={r}
              fill="none"
              stroke={ringColor}
              strokeWidth="2"
              strokeLinecap="round"
              strokeDasharray={circ}
              strokeDashoffset={dashOffset}
            />
          </svg>
          <span>Bağlam</span>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-[#71717A] hover:bg-white/[0.06] hover:text-[#E4E4E7] transition-colors"
          aria-label="Bağlam panelini kapat"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
        {/* Top Summary Row */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-[12.5px] tabular-nums">
              <svg className="h-4 w-4 -rotate-90 shrink-0" viewBox="0 0 18 18" aria-hidden="true">
                <circle cx="9" cy="9" r={r} fill="none" stroke="#27272A" strokeWidth="2" />
                <circle
                  cx="9"
                  cy="9"
                  r={r}
                  fill="none"
                  stroke={ringColor}
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeDasharray={circ}
                  strokeDashoffset={dashOffset}
                  style={{ transition: 'stroke-dashoffset 220ms cubic-bezier(0.16, 1, 0.3, 1)' }}
                />
              </svg>
              <span className="font-mono font-semibold text-[#E4E4E7]">
                {pctClamped < 1 && pctClamped > 0 ? `${pctClamped}%` : `${Math.round(pctClamped)}%`}
              </span>
              <span className="text-[#52525B]">·</span>
              <span className="font-mono text-[#A1A1AA]">
                {formatContextCompact(data.usedTokens)} / {formatContextCompact(data.modelMaxTokens)}
              </span>
              {data.cacheHitPercent !== null && (
                <>
                  <span className="text-[#52525B]">·</span>
                  <span className="text-[11.5px] text-[#71717A] whitespace-nowrap">
                    Önbellek isabeti{' '}
                    <span className="font-mono text-[#A1A1AA]">{data.cacheHitPercent}%</span>
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setShowRaw((v) => !v)}
                className={`rounded-md px-2 py-1 text-[11.5px] font-medium transition-colors ${
                  showRaw
                    ? 'bg-[#27272A] text-[#E4E4E7]'
                    : 'text-[#A1A1AA] hover:bg-white/[0.06] hover:text-[#E4E4E7]'
                }`}
              >
                Ham
              </button>
              <button
                type="button"
                onClick={handleDownloadJson}
                className="flex h-7 w-7 items-center justify-center rounded-md text-[#A1A1AA] hover:bg-white/[0.06] hover:text-[#E4E4E7] transition-colors"
                title="JSON olarak indir"
                aria-label="Bağlam verisini indir"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Active Model Label + Thin Horizontal Fill Line */}
          <div className="space-y-1.5">
            <div className="h-[2px] w-full overflow-hidden rounded-full bg-[#222226]">
              <div
                className="h-full rounded-full transition-all duration-[220ms]"
                style={{ width: `${Math.max(1, pctClamped)}%`, backgroundColor: ringColor }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-mono text-[#71717A]">
              <span className="truncate">{data.modelName}</span>
              <span className="shrink-0 tabular-nums">
                Kalan {formatContextCompact(data.remainingTokens)}
              </span>
            </div>
          </div>
        </div>

        {showRaw ? (
          <div className="space-y-2 animate-fade-in-up">
            <div className="flex items-center justify-between text-[11.5px] text-[#A1A1AA]">
              <span className="font-mono">context-snapshot.json</span>
              <button
                type="button"
                onClick={handleCopyRaw}
                className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-[#A1A1AA] hover:bg-white/[0.06] hover:text-[#E4E4E7]"
              >
                {copiedRaw ? <Check className="h-3 w-3 text-[#22C55E]" /> : <Copy className="h-3 w-3" />}
                <span>{copiedRaw ? 'Kopyalandı' : 'Kopyala'}</span>
              </button>
            </div>
            <pre className="max-h-[420px] overflow-auto rounded-[10px] border border-[#222226] bg-[#111113] p-3 font-mono text-[11px] leading-relaxed text-[#A1A1AA]">
              {JSON.stringify(data.rawSnapshot, null, 2)}
            </pre>
          </div>
        ) : (
          <>
            {/* "Kullanılan bağlam" Proportional Stacked Visual Card */}
            <div className="space-y-2">
              <div className="text-[12px] font-medium text-[#71717A]">Kullanılan bağlam</div>
              <div className="flex h-[112px] w-full gap-1.5 overflow-hidden">
                {/* Code Mode primary block */}
                <div
                  className="flex min-w-[110px] flex-col justify-between rounded-[8px] border border-[#222226] bg-[#111113] p-2.5 overflow-hidden"
                  style={{ flex: primaryFlex }}
                >
                  <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-[#E4E4E7] min-w-0">
                    <Code2 className="h-3.5 w-3.5 text-[#A1A1AA] shrink-0" />
                    <span className="truncate">Code Mode</span>
                  </div>
                  <div className="flex items-baseline gap-1.5 font-mono tabular-nums min-w-0">
                    <span className="text-[13px] font-semibold text-[#E4E4E7] whitespace-nowrap shrink-0">
                      {codePct}%
                    </span>
                    <span className="text-[10.5px] text-[#71717A] truncate">
                      {formatContextCompact(data.codeModeTokens)}
                    </span>
                  </div>
                </div>

                {/* Beceriler (Skills) block */}
                <div
                  className="flex min-w-[52px] flex-col justify-between rounded-[8px] border border-[#3B2645] bg-[#1D1522] p-2 overflow-hidden"
                  style={{ flex: skillsFlex }}
                  title={`Beceriler: ${formatContextCompact(data.skillsTokens)} (%${skillsPct})`}
                >
                  <FileCode2 className="h-3.5 w-3.5 text-[#D8B4FE]/80 shrink-0" />
                  <span className="font-mono text-[11.5px] font-semibold text-[#E4E4E7] tabular-nums whitespace-nowrap">
                    {skillsPct}%
                  </span>
                </div>

                {/* Stacked Messages + Tool Catalog blocks */}
                <div className="flex min-w-[44px] flex-col gap-1.5 shrink-0" style={{ flex: middleFlex }}>
                  <div
                    className="flex flex-1 flex-col items-center justify-center rounded-[8px] border border-[#222226] bg-[#141417] px-1 overflow-hidden"
                    title={`Mesajlar: ${formatContextCompact(data.messagesTokens)} (%${msgPct})`}
                  >
                    <MessageSquare className="h-3.5 w-3.5 text-[#A1A1AA] shrink-0" />
                  </div>
                  <div
                    className="flex flex-1 flex-col items-center justify-center rounded-[8px] border border-[#222226] bg-[#141417] px-1 overflow-hidden"
                    title={`Araç kataloğu: ${formatContextCompact(data.toolCatalogTokens)} (%${toolsPct})`}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5 text-[#93C5FD]/80 shrink-0" />
                  </div>
                </div>

                {/* Unattributed diagonal-striped block */}
                {unattFlex > 0 && (
                  <div
                    className="flex min-w-[52px] flex-col justify-between rounded-[8px] border border-[#222226] p-2 overflow-hidden"
                    style={{
                      flex: unattFlex,
                      backgroundColor: '#111113',
                      backgroundImage:
                        'repeating-linear-gradient(-45deg, rgba(255,255,255,0.03), rgba(255,255,255,0.03) 3px, transparent 3px, transparent 7px)',
                    }}
                    title={`Atfedilmemiş: ${formatContextCompact(data.unattributedTokens)} (%${unattPct})`}
                  >
                    <MoreHorizontal className="h-3.5 w-3.5 text-[#71717A] shrink-0" />
                    <span className="font-mono text-[11.5px] font-semibold text-[#E4E4E7] tabular-nums whitespace-nowrap">
                      {unattPct}%
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* "Zamanla eklenen" Dynamic Turn Bar Chart */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-medium text-[#71717A]">Zamanla eklenen</span>
                <div className="flex items-center gap-2.5 text-[11.5px]">
                  {(
                    [
                      { id: 'added', label: 'Eklenen' },
                      { id: 'total', label: 'Toplam' },
                      { id: 'cache', label: 'Önbellek' },
                    ] as Array<{ id: ChartMode; label: string }>
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setChartMode(tab.id)}
                      className={`transition-colors whitespace-nowrap ${
                        chartMode === tab.id
                          ? 'font-medium text-[#E4E4E7]'
                          : 'text-[#71717A] hover:text-[#A1A1AA]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-[10px] border border-[#222226] bg-[#111113] p-3">
                {data.turns.length === 0 ? (
                  <div className="flex h-[56px] items-center justify-center font-mono text-[11px] text-[#52525B]">
                    Henüz mesaj turu yok
                  </div>
                ) : (
                  <>
                    <div className="flex h-[56px] items-end gap-[3px]">
                      {data.turns.map((turn, idx) => {
                        const val = chartValues[idx] || 0;
                        const hPct = Math.max(8, Math.round((val / maxChartVal) * 100));
                        const isPeak = chartMode === 'added' && val === data.peakAddedTokens && val > 0;
                        const isHovered = hoveredTurnIdx === idx;
                        return (
                          <button
                            key={turn.turnIndex}
                            type="button"
                            onMouseEnter={() => setHoveredTurnIdx(idx)}
                            onMouseLeave={() => setHoveredTurnIdx(null)}
                            onFocus={() => setHoveredTurnIdx(idx)}
                            onBlur={() => setHoveredTurnIdx(null)}
                            className="flex-1 min-w-[4px] max-w-[22px] rounded-t-[2px] transition-all duration-150"
                            style={{
                              height: `${hPct}%`,
                              backgroundColor: isHovered
                                ? '#E4E4E7'
                                : isPeak
                                  ? '#C4B5FD'
                                  : chartMode === 'cache'
                                    ? '#52525B'
                                    : idx === 0
                                      ? '#A1A1AA'
                                      : '#71717A',
                            }}
                            aria-label={`${turn.label}: ${formatContextCompact(val)} token`}
                          />
                        );
                      })}
                    </div>

                    <div className="mt-2 flex items-center justify-between font-mono text-[10.5px] text-[#71717A] tabular-nums">
                      <span>
                        {hoveredTurn
                          ? `${hoveredTurn.label} · ${formatContextCompact(
                              chartValues[hoveredTurnIdx ?? 0] || 0
                            )}`
                          : `#1 · ${formatContextCompact(chartValues[0] || 0)}`}
                      </span>
                      <span className="text-[#52525B]">
                        zirve +{formatContextCompact(data.peakAddedTokens)}
                      </span>
                      <span>
                        #{data.turns.length} · {formatContextCompact(data.usedTokens)}
                      </span>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Detailed Breakdown: Oturum */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[12px] font-medium text-[#71717A] pb-1 border-b border-[#222226]/70">
                <span>Oturum</span>
                <span className="font-mono text-[#A1A1AA] tabular-nums">
                  {formatContextCompact(data.sessionTotalTokens)}
                </span>
              </div>
              <div className="divide-y divide-[#222226]/40">
                {data.sessionItems.map(renderCategoryRow)}
              </div>
            </div>

            {/* Detailed Breakdown: Kurulum ve kurallar */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[12px] font-medium text-[#71717A] pb-1 border-b border-[#222226]/70">
                <span>Kurulum ve kurallar</span>
                <span className="font-mono text-[#A1A1AA] tabular-nums">
                  {formatContextCompact(data.setupTotalTokens + data.unattributedTokens)}
                </span>
              </div>
              <div className="divide-y divide-[#222226]/40">
                {data.setupItems.map(renderCategoryRow)}
              </div>
            </div>
          </>
        )}
      </div>

      {/* Bottom Action: Bağlamı Sıkıştır (/compact) */}
      <div
        className="shrink-0 border-t border-[#222226] px-4 pt-3 bg-[#09090B]"
        style={{ paddingBottom: 'max(24px, env(safe-area-inset-bottom))' }}
      >
        <button
          type="button"
          onClick={() => {
            onCompactSession();
            onClose();
          }}
          disabled={!session || session.messages.length < 2}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#27272A] bg-[#141417] px-3 py-2.5 text-[12.5px] font-medium text-[#E4E4E7] hover:bg-[#1C1C1F] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          <Minimize2 className="h-3.5 w-3.5 text-[#A1A1AA]" />
          <span>Bağlamı Sıkıştır (/compact)</span>
        </button>
      </div>
    </div>
  );

  if (isDesktop) {
    return (
      <AnimatedDrawer
        isOpen={isOpen}
        onClose={onClose}
        side="right"
        ariaLabel="Bağlam analiz paneli"
        backdropClassName="bg-black/55"
        className="w-[420px] min-w-[380px] max-w-[96vw] border-l border-[#222226] shadow-2xl"
      >
        {panelInner}
      </AnimatedDrawer>
    );
  }

  return (
    <AnimatedSheet
      isOpen={isOpen}
      onClose={onClose}
      ariaLabel="Bağlam analiz paneli"
      backdropClassName="bg-black/65"
      className="w-full max-w-none h-[86dvh] flex flex-col overflow-hidden rounded-t-[18px] border-t border-[#222226] shadow-2xl"
    >
      {panelInner}
    </AnimatedSheet>
  );
};
