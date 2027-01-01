import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Copy,
  Download,
  FileText,
  Globe,
  KeyRound,
  Loader2,
  Minimize2,
  Search,
  ShieldAlert,
  Square,
  Terminal,
  Zap,
} from 'lucide-react';
import {
  ChatMessage,
  ModelDefinition,
  ReasoningEffort,
  SubAgentRun,
  TimelineBlock,
  ToolCallItem,
  VirtualFile,
} from '../types/opencode';
import { formatTokensPerSec, getModelKey } from '../utils/agentLogic';
import { formatEffortBadge } from '../utils/autoRouter';
import { formatContextCompact } from '../utils/contextAnalytics';
import { downloadFilesAsZip, downloadSingleFile } from '../utils/fileDownload';
import {
  isChartJsonPayload,
  looksLikeStreamingChartJson,
  SortableMarkdownTable,
  UniversalChartCard,
} from './UniversalChartCard';
import { UserQuestionsSummaryRow } from './InteractiveQuestionWizard';
import { extractQuestionsFromText } from '../utils/questionParser';
import {
  MOTION_DURATION_MS,
  MOTION_EASING,
  useAnimatedPresence,
} from '../utils/useAnimatedPresence';

interface SessionStreamProps {
  messages: ChatMessage[];
  inspectedSubAgent: SubAgentRun | null;
  isExitingSubAgent?: boolean;
  onInspectSubAgent: (subAgentId: string) => void;
  onOpenProvidersSettings: (providerId?: string) => void;
  models?: ModelDefinition[];
  onResolveModelSwitch?: (
    requestId: string,
    decision: 'approve' | 'keep' | 'custom',
    customModelKey?: string,
    customEffort?: ReasoningEffort
  ) => void;
  onResolvePermission?: (requestId: string, approved: boolean) => void;
  onChangeSubAgentConfig?: (
    subAgentId: string,
    modelKey: string,
    effort: ReasoningEffort
  ) => void;
  subAgents?: SubAgentRun[];
  onStopSubAgent?: (subAgentId: string) => void;
  compactMode?: boolean;
  showTimestamps?: boolean;
  codeModeTimeline?: boolean;
  files?: VirtualFile[];
  onOpenFile?: (filePath: string) => void;
  onNotifyDownload?: (message: string) => void;
}

const isMarkdownTableSeparator = (line: string): boolean => {
  const t = line.trim();
  return t.includes('|') && /^\|?[\s:\-|]+\|?$/.test(t) && t.includes('---');
};

const parseMarkdownTableRow = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());

const FILE_EXT_GROUP = 'tsx|ts|jsx|js|mjs|cjs|py|kts|kt|html|css|scss|json|md';
const STRICT_FILE_BADGE_RE = new RegExp(
  `^(?:\\.{0,2}\\/)?[A-Za-z0-9_@\\-.\\/+]+\\.(?:${FILE_EXT_GROUP})(?::\\d+(?::\\d+)?)?$`,
  'i'
);
const PLAIN_FILE_REF_RE = new RegExp(
  `(^|[\\s(\\[{"'«:,;>])((?:\\.{0,2}\\/)?(?:[A-Za-z0-9_@\\-]+\\/)*[A-Za-z0-9_@\\-]+\\.(?:${FILE_EXT_GROUP})(?::\\d+(?::\\d+)?)?)(?=$|[\\s)\\]}"'».,;!?<])`,
  'gi'
);

const FRAMEWORK_NAME_EXCLUSIONS = new Set([
  'next.js',
  'node.js',
  'vue.js',
  'nuxt.js',
  'react.js',
  'express.js',
  'three.js',
  'chart.js',
  'd3.js',
  'anime.js',
  'alpine.js',
  'vite.js',
  'ember.js',
  'backbone.js',
  'p5.js',
  'electron.js',
  'reveal.js',
  'highlight.js',
  'prism.js',
  'moment.js',
  'day.js',
  'popper.js',
  'floating.js',
  'motion.js',
]);

function stripLineSuffix(rawPath: string): string {
  return rawPath.replace(/:\d+(?::\d+)?$/, '').replace(/^\.?\//, '');
}

function renderInlinePill(label: string, key: React.Key) {
  return (
    <code
      key={key}
      className="mx-[1px] inline-block rounded-[6px] border border-[#2E2E34] bg-[#1C1C21] px-[6px] py-[2px] font-mono text-[12px] leading-[1.35] text-[#E4E4E7] align-baseline break-words"
      style={{ fontFamily: 'var(--oc-font-mono)' }}
    >
      {label}
    </code>
  );
}

function renderFileBadge(
  displayText: string,
  targetPath: string,
  key: React.Key,
  onOpenFile?: (filePath: string) => void
) {
  const cleanTarget = stripLineSuffix(targetPath);
  if (!onOpenFile) {
    return (
      <span
        key={key}
        className="mx-[1px] inline-block font-mono text-[12.5px] font-medium text-[#818CF8]"
        style={{ fontFamily: 'var(--oc-font-mono)' }}
      >
        {displayText}
      </span>
    );
  }
  return (
    <button
      key={key}
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onOpenFile(cleanTarget);
      }}
      title={`${cleanTarget} dosyasını veya değişiklik farkını (Diff) görüntüle`}
      className="mx-[1px] inline rounded-[5px] px-1 py-[1px] font-mono text-[12.5px] font-medium text-[#818CF8] hover:bg-[#818CF8]/12 hover:text-[#60A5FA] hover:underline underline-offset-2 transition-colors cursor-pointer align-baseline"
      style={{ fontFamily: 'var(--oc-font-mono)' }}
    >
      {displayText}
    </button>
  );
}

function renderPlainTextWithFileRefs(
  text: string,
  keyPrefix: string,
  knownFileSet: Set<string>,
  onOpenFile?: (filePath: string) => void,
  animateWords = false
): React.ReactNode[] {
  const renderAnimatedChunk = (chunk: string, chunkKey: string): React.ReactNode => {
    if (!animateWords || !chunk.trim()) return chunk;
    const pieces = chunk.split(/(\S+)/g);
    return pieces.map((piece, pi) => {
      if (!piece) return null;
      if (/^\s+$/.test(piece)) {
        return <React.Fragment key={`${chunkKey}_s_${pi}`}>{piece}</React.Fragment>;
      }
      return (
        <span key={`${chunkKey}_w_${pi}`} className="oc-stream-word">
          {piece}
        </span>
      );
    });
  };

  const renderWithDots = (segment: string, segKey: string): React.ReactNode => {
    if (!segment.includes('•')) {
      return (
        <React.Fragment key={segKey}>
          {renderAnimatedChunk(segment, segKey)}
        </React.Fragment>
      );
    }
    const dotParts = segment.split(/(\s*•\s*)/g);
    return (
      <React.Fragment key={segKey}>
        {dotParts.map((dp, di) =>
          dp.includes('•') ? (
            <span key={di} className="px-1.5 text-[#52525B] select-none">
              •
            </span>
          ) : (
            <React.Fragment key={di}>
              {renderAnimatedChunk(dp, `${segKey}_d_${di}`)}
            </React.Fragment>
          )
        )}
      </React.Fragment>
    );
  };

  const out: React.ReactNode[] = [];
  PLAIN_FILE_REF_RE.lastIndex = 0;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let mIdx = 0;

  while ((match = PLAIN_FILE_REF_RE.exec(text)) !== null) {
    const leading = match[1] || '';
    const candidate = match[2];
    const matchStart = match.index + leading.length;
    const beforeCandidate = text.slice(Math.max(0, matchStart - 10), matchStart);

    // Skip URLs like https://cdn.example.com/lib.js
    if (/:\/\/\S*$/.test(beforeCandidate) || /[A-Za-z0-9_/-]\.$/.test(beforeCandidate)) {
      continue;
    }

    const stripped = stripLineSuffix(candidate);
    const lower = stripped.toLowerCase();
    const baseLower = lower.split('/').pop() || lower;
    const hasSlash = stripped.includes('/');
    const existsInWorkspace = knownFileSet.has(lower) || knownFileSet.has(baseLower);

    if (!hasSlash && !existsInWorkspace && FRAMEWORK_NAME_EXCLUSIONS.has(lower)) {
      continue;
    }

    if (matchStart > lastIndex) {
      out.push(renderWithDots(text.slice(lastIndex, matchStart), `${keyPrefix}_t_${mIdx}`));
    }
    out.push(renderFileBadge(candidate, candidate, `${keyPrefix}_f_${mIdx}`, onOpenFile));
    lastIndex = matchStart + candidate.length;
    mIdx++;
  }

  if (lastIndex < text.length) {
    out.push(renderWithDots(text.slice(lastIndex), `${keyPrefix}_end`));
  }
  return out.length > 0 ? out : [renderWithDots(text, `${keyPrefix}_raw`)];
}

const SimpleMarkdown = React.memo<{
  content: string;
  isStreaming?: boolean;
  files?: VirtualFile[];
  onOpenFile?: (filePath: string) => void;
}>(({ content, isStreaming = false, files = [], onOpenFile }) => {
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const parts = content.split(/(```[\s\S]*?(?:```|$))/g);

  const knownFileSet = React.useMemo(() => {
    const set = new Set<string>();
    for (const f of files) {
      const clean = f.path.replace(/\\/g, '/').replace(/^\.?\//, '').toLowerCase();
      set.add(clean);
      const base = clean.split('/').pop();
      if (base) set.add(base);
    }
    return set;
  }, [files]);

  const renderInline = (
    text: string,
    keyPrefix = 'in',
    animateWords = false
  ): React.ReactNode[] => {
    const tokens = text.split(/(\*\*[\s\S]+?\*\*|`[^`\n]+`)/g);
    return tokens.flatMap((tok, i) => {
      if (!tok) return [];
      const tokKey = `${keyPrefix}_${i}`;

      if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
        const inner = tok.slice(2, -2);
        return (
          <strong key={tokKey} className="font-semibold text-[#F4F4F5]">
            {renderInline(inner, `${tokKey}_b`, animateWords)}
          </strong>
        );
      }

      if (tok.startsWith('`') && tok.endsWith('`') && tok.length >= 2) {
        const inner = tok.slice(1, -1).trim();
        if (!inner) return [];
        const isStrictFile = !/\s/.test(inner) && STRICT_FILE_BADGE_RE.test(inner);
        if (isStrictFile) {
          return renderFileBadge(inner, inner, tokKey, onOpenFile);
        }
        return renderInlinePill(tok.slice(1, -1), tokKey);
      }

      return renderPlainTextWithFileRefs(tok, tokKey, knownFileSet, onOpenFile, animateWords);
    });
  };

  return (
    <div
      className="space-y-2.5 leading-[1.65] text-[#E4E4E7]"
      style={{ fontSize: 'var(--oc-font-size-base, 14px)' }}
    >
      {parts.map((part, idx) => {
        const isLastPart = idx === parts.length - 1;
        if (part.startsWith('```')) {
          const isClosed = part.length >= 6 && part.endsWith('```');
          const firstNl = part.indexOf('\n');
          const lang = (firstNl > 3 ? part.slice(3, firstNl) : part.slice(3)).trim().toLowerCase();
          const code =
            firstNl > -1
              ? isClosed
                ? part.slice(firstNl + 1, -3)
                : part.slice(firstNl + 1)
              : '';

          const isExplicitChartLang =
            lang === 'chart' ||
            lang === 'json-chart' ||
            lang === 'recharts' ||
            lang === 'chartjs' ||
            lang === 'graph' ||
            lang === 'plot';
          const isJsonLikeLang = lang === 'json' || lang === '' || lang === 'jsonc';
          const shouldRenderAsChart =
            isExplicitChartLang ||
            (isJsonLikeLang &&
              (isClosed ? isChartJsonPayload(code) : isStreaming && looksLikeStreamingChartJson(code)));

          if (shouldRenderAsChart) {
            return (
              <UniversalChartCard
                key={idx}
                rawJson={code}
                isStreaming={!isClosed && isStreaming}
              />
            );
          }

          const isExplicitQuestionLang =
            lang === 'questions' ||
            lang === 'question' ||
            lang === 'ask_user_questions' ||
            lang === 'askuserquestion';
          if (
            isExplicitQuestionLang ||
            (isJsonLikeLang &&
              (isClosed
                ? (code.includes('"questions"') || code.includes('"options"')) &&
                  extractQuestionsFromText(part).questions.length > 0
                : isStreaming && /"questions"\s*:\s*\[/.test(code)))
          ) {
            return null;
          }

          return (
            <div
              key={idx}
              className="my-2.5 overflow-hidden rounded-[10px] border border-[#222226] bg-[#111113]"
            >
              <div className="flex items-center justify-between border-b border-[#222226] px-3 py-1.5 text-[11px] text-[#71717A]">
                <span className="font-mono whitespace-nowrap">{lang || 'code'}</span>
                <button
                  type="button"
                  onClick={() => {
                    copyTextSafely(code);
                    setCopiedIdx(idx);
                    setTimeout(() => setCopiedIdx(null), 1500);
                  }}
                  className="flex items-center gap-1.5 text-[#A1A1AA] hover:text-[#E4E4E7] transition-colors whitespace-nowrap"
                >
                  {copiedIdx === idx ? (
                    <Check className="h-3 w-3 text-[#22C55E]" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  <span>{copiedIdx === idx ? 'Kopyalandı' : 'Kopyala'}</span>
                </button>
              </div>
              <pre
                className="overflow-x-auto p-3 font-mono leading-relaxed text-[#E4E4E7]"
                style={{ fontSize: 'var(--oc-font-size-code, 12.5px)' }}
              >
                <code>{code}</code>
              </pre>
            </div>
          );
        }

        const lines = part.split('\n');
        const nodes: React.ReactNode[] = [];
        for (let lIdx = 0; lIdx < lines.length; lIdx++) {
          const line = lines[lIdx];
          const trimmed = line.trim();

          // Detect Markdown pipe tables and render via SortableMarkdownTable
          if (
            trimmed.includes('|') &&
            lIdx + 1 < lines.length &&
            isMarkdownTableSeparator(lines[lIdx + 1])
          ) {
            const headers = parseMarkdownTableRow(trimmed);
            const rows: Array<Array<string | number>> = [];
            let scan = lIdx + 2;
            while (scan < lines.length && lines[scan].trim().includes('|')) {
              rows.push(parseMarkdownTableRow(lines[scan]));
              scan++;
            }
            if (headers.length > 0 && rows.length > 0) {
              nodes.push(
                <SortableMarkdownTable key={`tbl_${idx}_${lIdx}`} headers={headers} rows={rows} />
              );
              lIdx = scan - 1;
              continue;
            }
          }

          const animateThisLine = isStreaming && isLastPart && lIdx === lines.length - 1;
          const streamLineCls = isStreaming ? 'oc-stream-line' : '';

          if (!trimmed) {
            nodes.push(<div key={lIdx} className="h-1" />);
          } else if (trimmed.startsWith('### ')) {
            nodes.push(
              <h4 key={lIdx} className={`pt-2 text-[14.5px] font-semibold text-[#E4E4E7] ${streamLineCls}`}>
                {renderInline(trimmed.slice(4), `h4_${idx}_${lIdx}`, animateThisLine)}
              </h4>
            );
          } else if (trimmed.startsWith('## ')) {
            nodes.push(
              <h3 key={lIdx} className={`pt-2 text-[15.5px] font-semibold text-[#E4E4E7] ${streamLineCls}`}>
                {renderInline(trimmed.slice(3), `h3_${idx}_${lIdx}`, animateThisLine)}
              </h3>
            );
          } else if (trimmed.startsWith('# ')) {
            nodes.push(
              <h2 key={lIdx} className={`pt-2 text-[16.5px] font-semibold text-[#F4F4F5] ${streamLineCls}`}>
                {renderInline(trimmed.slice(2), `h2_${idx}_${lIdx}`, animateThisLine)}
              </h2>
            );
          } else if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
            nodes.push(
              <div key={lIdx} className={`flex items-start gap-2.5 pl-1 ${streamLineCls}`}>
                <span className="mt-[9px] h-1 w-1 rounded-full bg-[#52525B] shrink-0" />
                <div className="min-w-0 flex-1">
                  {renderInline(trimmed.slice(2), `ul_${idx}_${lIdx}`, animateThisLine)}
                </div>
              </div>
            );
          } else if (/^\d+\.\s+/.test(trimmed)) {
            const numMatch = trimmed.match(/^(\d+)\.\s+(.*)$/);
            if (numMatch) {
              nodes.push(
                <div key={lIdx} className={`flex items-start gap-2 pl-0.5 ${streamLineCls}`}>
                  <span className="font-mono text-[12.5px] text-[#71717A] tabular-nums shrink-0 mt-[1px]">
                    {numMatch[1]}.
                  </span>
                  <div className="min-w-0 flex-1">
                    {renderInline(numMatch[2], `ol_${idx}_${lIdx}`, animateThisLine)}
                  </div>
                </div>
              );
            }
          } else {
            const isSummaryDotLine =
              lIdx === 0 && idx === 0 && trimmed.includes('•') && trimmed.length < 180;
            const isStackBoldLine = /^\*\*[^*]+\*\*$/.test(trimmed);
            nodes.push(
              <p
                key={lIdx}
                className={`break-words ${streamLineCls} ${
                  isSummaryDotLine
                    ? 'text-[13.5px] text-[#A1A1AA] font-medium'
                    : isStackBoldLine
                      ? 'text-[14.5px] text-[#F4F4F5] tracking-[-0.01em]'
                      : ''
                }`}
              >
                {renderInline(line, `p_${idx}_${lIdx}`, animateThisLine)}
              </p>
            );
          }
        }
        return (
          <div key={idx} className="space-y-1.5">
            {nodes}
          </div>
        );
      })}
    </div>
  );
});

const iconForTool = (t: ToolCallItem['toolName']) => {
  if (t === 'search_files' || t === 'grep_code_search') return <Search className="h-3 w-3 text-[#71717A] shrink-0" />;
  if (
    t === 'web_search' ||
    t === 'fetch_webpage' ||
    t === 'deep_web_search' ||
    t === 'context7_docs' ||
    t === 'browser_automate'
  ) {
    return <Globe className="h-3 w-3 text-cyan-400 shrink-0" />;
  }
  if (t.startsWith('mcp_') || t.startsWith('api_') || t.startsWith('hook_')) {
    return <Globe className="h-3 w-3 text-violet-400 shrink-0" />;
  }
  if (t === 'download_github') return <Download className="h-3 w-3 text-[#22C55E] shrink-0" />;
  if (t === 'run_terminal') return <Terminal className="h-3 w-3 text-[#71717A] shrink-0" />;
  return <FileText className="h-3 w-3 text-[#71717A] shrink-0" />;
};

function formatDurationShort(sec?: number): string {
  if (!sec || sec <= 0) return '';
  if (sec < 60) return `${Math.round(sec)} sn`;
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, '0')} dk`;
}

/**
 * OpenCode Desktop (v2) inline "Düşünce" accordion.
 * Shimmers while streaming, collapses cleanly to "Düşünce N sn >",
 * and expands via grid-template-rows with a 2px #27272A left guide.
 */
const ThinkingAccordion: React.FC<{
  block: Extract<TimelineBlock, { type: 'thinking' }>;
  isParentStreaming?: boolean;
  liveDurationSec?: number;
}> = ({ block, isParentStreaming = false, liveDurationSec }) => {
  const isActive = Boolean(block.isStreaming && isParentStreaming);
  const [expanded, setExpanded] = useState(false);

  const effectiveDuration = isActive
    ? liveDurationSec && liveDurationSec > 0
      ? liveDurationSec
      : block.durationSec
    : block.durationSec;

  const label = isActive
    ? effectiveDuration > 0
      ? `Düşünüyor · ${effectiveDuration} sn`
      : 'Düşünüyor'
    : effectiveDuration > 0
      ? `Düşünce ${effectiveDuration} sn`
      : 'Düşünce';

  return (
    <div className="py-0.5">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="group inline-flex max-w-full items-center gap-1.5 rounded-md py-0.5 text-[12.5px] font-medium text-[#A1A1AA] hover:text-[#E4E4E7] transition-colors"
      >
        {isActive ? (
          <span className="shimmer-thinking tabular-nums whitespace-nowrap">{label}</span>
        ) : (
          <span className="tabular-nums whitespace-nowrap">{label}</span>
        )}
        <ChevronRight
          className="h-3.5 w-3.5 text-[#52525B] group-hover:text-[#A1A1AA] shrink-0 oc-accordion-chevron"
          data-open={expanded ? 'true' : 'false'}
        />
      </button>

      <div
        className={`oc-accordion ${expanded ? 'mt-1.5' : 'mt-0 pointer-events-none'}`}
        data-open={expanded ? 'true' : 'false'}
        aria-hidden={!expanded}
      >
        <div className="oc-accordion-inner">
          <div className="max-h-60 overflow-y-auto border-l-2 border-[#27272A] pl-3 py-0.5 font-mono text-[11.5px] leading-[1.6] text-[#A1A1AA] whitespace-pre-wrap break-words">
            {block.content || (isActive ? 'Bağlam ve adımlar analiz ediliyor...' : '—')}
          </div>
        </div>
      </div>
    </div>
  );
};

/**
 * OpenCode Desktop (v2) left-bordered sub-agent status line:
 * | Başlatıldı UI-coder Modern web arayüzü scaffolding   [■ Durdur]
 * | Durduruldu UI-coder Modern web arayüzü scaffolding
 * | Tamamlandı UI-coder Modern web arayüzü scaffolding
 */
const SubAgentEventRow: React.FC<{
  block: Extract<TimelineBlock, { type: 'subagent_event' }>;
  subStatus?: SubAgentRun['status'];
  onInspectSubAgent: (subAgentId: string) => void;
  onStopSubAgent?: (subAgentId: string) => void;
}> = ({ block, subStatus, onInspectSubAgent, onStopSubAgent }) => {
  const effectiveKind: 'started' | 'completed' | 'stopped' =
    block.eventKind === 'completed' || subStatus === 'done'
      ? block.eventKind === 'started' && subStatus === 'done'
        ? 'started'
        : 'completed'
      : block.eventKind === 'stopped' || subStatus === 'stopped'
        ? 'stopped'
        : 'started';

  const isCompleted = effectiveKind === 'completed';
  const isStopped = effectiveKind === 'stopped';
  const canStop =
    block.eventKind === 'started' && subStatus === 'running' && Boolean(onStopSubAgent);

  return (
    <div
      className="group flex w-full items-center gap-2 border-l-2 px-3 py-1.5 text-left text-[12.5px] hover:bg-white/[0.03] transition-colors rounded-r-md"
      style={{
        borderLeftColor: isCompleted
          ? 'rgba(34, 197, 94, 0.55)'
          : isStopped
            ? 'rgba(248, 113, 113, 0.65)'
            : '#27272A',
      }}
    >
      <button
        type="button"
        onClick={() => onInspectSubAgent(block.subAgentId)}
        className="flex min-w-0 flex-1 items-center gap-2 text-left"
        title="Alt ajan detayını ve canlı akışını görüntüle"
      >
        <span
          className={`shrink-0 font-medium ${
            isCompleted
              ? 'text-[#22C55E]'
              : isStopped
                ? 'text-[#F87171]'
                : 'text-[#A1A1AA]'
          }`}
        >
          {isCompleted ? 'Tamamlandı' : isStopped ? 'Durduruldu' : 'Başlatıldı'}
        </span>
        <span className="shrink-0 font-mono text-[12px] font-medium text-[#E4E4E7]">
          {block.agentName}
        </span>
        <span className="truncate font-mono text-[12px] text-[#71717A] group-hover:text-[#A1A1AA] transition-colors">
          {block.taskTitle}
        </span>
      </button>

      {canStop ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onStopSubAgent?.(block.subAgentId);
          }}
          className="inline-flex items-center gap-1 rounded-md border border-[#F87171]/35 bg-[#3F1111]/85 px-2 py-0.5 font-mono text-[11px] font-medium text-[#F87171] hover:bg-[#3F1111] transition-colors shrink-0"
          title="Alt ajanı durdur"
          aria-label={`${block.agentName} alt ajanını durdur`}
        >
          <Square className="h-2.5 w-2.5 fill-current" />
          <span>Durdur</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => onInspectSubAgent(block.subAgentId)}
          className="text-[#52525B] opacity-0 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all shrink-0"
          aria-label="Alt ajan görünümünü aç"
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
};

function toPlainTurkishStep(item: ToolCallItem): string {
  const tool = item.toolName;
  const cmd = `${item.detailInput || ''} ${item.summaryText || ''}`.toLowerCase();
  const shortFile = item.filePath ? item.filePath.split('/').pop() || item.filePath : '';

  if (tool === 'list_files') return 'Proje yapısı tarandı';
  if (tool === 'read_file') return shortFile ? `${shortFile} incelendi` : 'Dosya içeriği incelendi';
  if (tool === 'write_file' || tool === 'apply_diff') {
    return shortFile ? `${shortFile} dosyası güncellendi` : 'Dosyalar güncellendi';
  }
  if (tool === 'delete_file') return shortFile ? `${shortFile} kaldırıldı` : 'Eski dosya temizlendi';
  if (tool === 'search_files' || tool === 'grep_code_search') return 'Proje dosyalarında arama yapıldı';
  if (tool === 'web_search' || tool === 'fetch_webpage' || tool === 'deep_web_search') {
    return 'Web kaynakları araştırıldı';
  }
  if (tool === 'code_mode_batch') return 'Toplu kod adımları yürütüldü';
  if (tool === 'run_terminal') {
    if (/(npm|yarn|pnpm|pip|apt)\s+(install|i|add)/.test(cmd)) return 'Gerekli paketler kuruldu';
    if (/(build|tsc|lint|vite|compile)/.test(cmd)) return 'Kodlar derlendi ve doğrulandı';
    if (/(test|vitest|jest|pytest)/.test(cmd)) return 'Testler çalıştırıldı';
    if (/(mkdir|get-childitem|ls\b|dir\b|find\b|pwd)/.test(cmd)) return 'Proje yapısı hazırlandı';
    if (/(python|node|tsx)/.test(cmd)) return 'Uygulama betiği çalıştırıldı';
    return 'Sistem adımı tamamlandı';
  }
  return 'İşlem tamamlandı';
}

function resolveWorkspaceFileByPath(target: string, files: VirtualFile[]): VirtualFile | undefined {
  const norm = target.trim().replace(/\\/g, '/').replace(/^\.?\//, '');
  const normLower = norm.toLowerCase();
  const baseLower = (norm.split('/').pop() || norm).toLowerCase();
  return (
    files.find((f) => f.path.replace(/\\/g, '/').replace(/^\.?\//, '') === norm) ||
    files.find((f) => f.path.replace(/\\/g, '/').replace(/^\.?\//, '').toLowerCase() === normLower) ||
    files.find((f) => f.path.replace(/\\/g, '/').toLowerCase().endsWith(`/${normLower}`)) ||
    files.find((f) => (f.path.split('/').pop() || '').toLowerCase() === baseLower)
  );
}

/**
 * Single-line expandable file/command/search summary matching OpenCode Desktop v2:
 * Okundu 1 dosya  |  Düzenlendi battleArena.ts (+1125)  |  Çalıştırıldı 2 komut  |  Keşfedildi 1 arama
 * On mobile (<768px), displays clean plain-Turkish step summaries without raw shell code.
 */
const ToolGroupRow: React.FC<{
  block: Extract<TimelineBlock, { type: 'tool_group' }>;
  codeModeTimeline?: boolean;
  files?: VirtualFile[];
  onOpenFile?: (filePath: string) => void;
  onNotifyDownload?: (message: string) => void;
}> = ({ block, codeModeTimeline = true, files = [], onOpenFile, onNotifyDownload }) => {
  const isLiveRunning = Boolean(block.isRunning || block.items.some((it) => it.status === 'running'));
  const [expanded, setExpanded] = useState(isLiveRunning);
  const [downloadedId, setDownloadedId] = useState<string | null>(null);
  const wasRunningRef = React.useRef(isLiveRunning);

  // Auto-open immediately when Code Mode starts streaming, and smoothly fold when done!
  React.useEffect(() => {
    if (isLiveRunning && block.isCodeMode) {
      setExpanded(true);
    } else if (wasRunningRef.current && !isLiveRunning && block.isCodeMode) {
      setExpanded(false);
    }
    wasRunningRef.current = isLiveRunning;
  }, [isLiveRunning, block.isCodeMode]);

  const totalAdd = block.items.reduce((acc, it) => acc + (it.additions || 0), 0);
  const totalDel = block.items.reduce((acc, it) => acc + (it.deletions || 0), 0);
  const hasError = block.items.some((it) => it.status === 'error');
  const canExpand = codeModeTimeline && block.items.length > 0;
  const activePreviewItem =
    isLiveRunning
      ? [...block.items].reverse().find((it) => it.status === 'running' && it.livePreview) ||
        [...block.items].reverse().find((it) => it.livePreview)
      : null;

  const triggerItemDownload = (itemId: string, filePath: string) => {
    const matched = resolveWorkspaceFileByPath(filePath, files);
    if (!matched) return;
    if (downloadSingleFile(matched.path, matched.content)) {
      setDownloadedId(itemId);
      const shortName = matched.path.split('/').pop() || matched.path;
      onNotifyDownload?.(`✓ ${shortName} İndirildi`);
      window.setTimeout(() => {
        setDownloadedId((prev) => (prev === itemId ? null : prev));
      }, 2200);
    }
  };

  // Dedicated Live Code Mode Execution Panel while running
  if (isLiveRunning && block.isCodeMode) {
    return (
      <div className="my-1.5 overflow-hidden rounded-[12px] border border-[#8B5CF6]/40 bg-[#111113] animate-fade-in-up">
        <div className="flex items-center justify-between gap-2 border-b border-[#222226] bg-[#141417] px-3.5 py-2">
          <div className="flex items-center gap-2 min-w-0">
            <Zap className="h-3.5 w-3.5 text-[#C4B5FD] animate-pulse shrink-0" />
            <span className="truncate font-mono text-[12px] font-medium shimmer-thinking md:hidden">
              {`⚡ ${block.items.length || 1} adım yürütülüyor...`}
            </span>
            <span className="hidden md:inline truncate font-mono text-[12px] font-medium shimmer-thinking">
              {block.summaryLabel || 'Code Mode Çalıştırılıyor...'}
            </span>
          </div>
          <span className="font-mono text-[11.5px] text-[#A1A1AA] tabular-nums shrink-0">
            {block.durationSec ? `${block.durationSec} sn` : '1 sn'}
          </span>
        </div>

        <div className="space-y-1.5 px-3.5 py-2.5">
          {block.items.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between gap-2 font-mono text-[11.5px]"
            >
              <div className="flex items-center gap-2 min-w-0">
                {item.status === 'running' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#C4B5FD] shrink-0" />
                ) : item.status === 'error' ? (
                  <AlertTriangle className="h-3.5 w-3.5 text-[#F87171] shrink-0" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#22C55E] shrink-0" />
                )}
                <span
                  className={`truncate md:hidden font-sans ${
                    item.status === 'running'
                      ? 'text-[#E4E4E7]'
                      : item.status === 'error'
                        ? 'text-[#F87171]'
                        : 'text-[#A1A1AA]'
                  }`}
                >
                  {toPlainTurkishStep(item)}
                </span>
                <span
                  className={`hidden md:inline truncate ${
                    item.status === 'running'
                      ? 'text-[#E4E4E7]'
                      : item.status === 'error'
                        ? 'text-[#F87171]'
                        : 'text-[#A1A1AA]'
                  }`}
                >
                  {item.summaryText}
                </span>
              </div>
              {item.durationSec ? (
                <span className="text-[10.5px] text-[#71717A] tabular-nums shrink-0">
                  {item.durationSec} sn
                </span>
              ) : null}
            </div>
          ))}
        </div>

        {activePreviewItem?.livePreview && (
          <div className="hidden md:block border-t border-[#222226] bg-black px-3.5 py-2.5">
            <div className="mb-1 flex items-center justify-between text-[10.5px] font-mono text-[#71717A]">
              <span>Canlı önizleme · {activePreviewItem.filePath || activePreviewItem.toolName}</span>
              <span className="text-[#C4B5FD] animate-pulse">akıyor</span>
            </div>
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-[#E4E4E7]">
              {activePreviewItem.livePreview}
            </pre>
          </div>
        )}
      </div>
    );
  }

  const mobileSummaryLabel = isLiveRunning
    ? `⚡ ${Math.max(1, block.items.length)} adım yürütülüyor...`
    : `⚡ ${Math.max(1, block.items.length)} adım tamamlandı${block.durationSec ? ` · ${block.durationSec} sn` : ''}`;

  return (
    <div className="py-0.5">
      {/* Mobile Simple Step Capsule (< 768px) */}
      <button
        type="button"
        disabled={!canExpand}
        onClick={() => canExpand && setExpanded((v) => !v)}
        aria-expanded={canExpand ? expanded : undefined}
        className={`md:hidden group inline-flex max-w-full items-center gap-1.5 rounded-full border border-[#222226] bg-[#111113]/90 px-2.5 py-1 text-[12px] text-left transition-colors ${
          canExpand ? 'hover:border-[#3F3F46] hover:text-[#E4E4E7] cursor-pointer' : 'cursor-default'
        }`}
      >
        {isLiveRunning && <Loader2 className="h-3 w-3 animate-spin text-[#C4B5FD] shrink-0" />}
        <span
          className={`truncate font-medium ${
            isLiveRunning ? 'shimmer-thinking' : hasError ? 'text-[#F87171]' : 'text-[#A1A1AA]'
          }`}
        >
          {mobileSummaryLabel}
        </span>
        {canExpand && (
          <ChevronRight
            className="h-3 w-3 text-[#52525B] shrink-0 oc-accordion-chevron"
            data-open={expanded ? 'true' : 'false'}
          />
        )}
      </button>

      {/* Desktop Detailed Summary Row (>= 768px) */}
      <button
        type="button"
        disabled={!canExpand}
        onClick={() => canExpand && setExpanded((v) => !v)}
        aria-expanded={canExpand ? expanded : undefined}
        className={`hidden md:inline-flex group max-w-full items-center gap-1.5 rounded-md py-0.5 text-[12.5px] text-left transition-colors ${
          canExpand ? 'hover:text-[#E4E4E7] cursor-pointer' : 'cursor-default'
        }`}
      >
        {isLiveRunning ? (
          <Loader2 className="h-3 w-3 animate-spin text-[#E4E4E7] shrink-0" />
        ) : block.isCodeMode ? (
          <Zap className="h-3.5 w-3.5 text-[#C4B5FD] shrink-0" />
        ) : null}
        <span
          className={`truncate font-mono text-[12px] ${
            isLiveRunning
              ? 'shimmer-thinking'
              : hasError
                ? 'text-[#F87171]'
                : block.isCodeMode
                  ? 'text-[#C4B5FD] font-medium'
                  : 'text-[#71717A] group-hover:text-[#A1A1AA]'
          }`}
        >
          {block.summaryLabel}
        </span>
        {(totalAdd > 0 || totalDel > 0) && !block.summaryLabel.includes(`+${totalAdd}`) && (
          <span className="inline-flex items-center gap-1 font-mono text-[11.5px] tabular-nums shrink-0">
            {totalAdd > 0 && <span className="text-[#22C55E]">+{totalAdd}</span>}
            {totalDel > 0 && <span className="text-[#F87171]">-{totalDel}</span>}
          </span>
        )}
        {canExpand && (
          <ChevronRight
            className="h-3 w-3 text-[#52525B] group-hover:text-[#A1A1AA] shrink-0 oc-accordion-chevron"
            data-open={expanded ? 'true' : 'false'}
          />
        )}
      </button>

      {canExpand && (
        <div
          className={`oc-accordion ${expanded ? 'mt-1.5' : 'mt-0 pointer-events-none'}`}
          data-open={expanded ? 'true' : 'false'}
          aria-hidden={!expanded}
        >
          <div className="oc-accordion-inner">
            {/* Mobile Plain-Turkish Step List (hides raw shell commands & long paths) */}
            <div className="md:hidden space-y-1.5 border-l-2 border-[#27272A] pl-3 py-1">
              {block.items.map((item) => {
                const canDownload =
                  (item.toolName === 'write_file' || item.toolName === 'apply_diff') &&
                  item.filePath &&
                  Boolean(resolveWorkspaceFileByPath(item.filePath, files));
                return (
                  <div key={item.id} className="flex items-center justify-between gap-2 text-[12px]">
                    <div className="flex items-center gap-2 min-w-0">
                      {item.status === 'error' ? (
                        <AlertTriangle className="h-3.5 w-3.5 text-[#F87171] shrink-0" />
                      ) : item.status === 'running' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#C4B5FD] shrink-0" />
                      ) : (
                        <Check className="h-3.5 w-3.5 text-[#22C55E] shrink-0" />
                      )}
                      <span className={item.status === 'error' ? 'text-[#F87171]' : 'text-[#D4D4D8]'}>
                        {toPlainTurkishStep(item)}
                      </span>
                    </div>
                    {canDownload && item.filePath && (
                      <button
                        type="button"
                        onClick={() => triggerItemDownload(item.id, item.filePath!)}
                        className="inline-flex items-center gap-1 rounded-md border border-[#27272A] bg-[#141417] px-2 py-0.5 text-[10.5px] font-medium text-[#E4E4E7] shrink-0"
                      >
                        {downloadedId === item.id ? (
                          <>
                            <Check className="h-3 w-3 text-[#22C55E]" />
                            <span className="text-[#22C55E]">İndirildi</span>
                          </>
                        ) : (
                          <>
                            <Download className="h-3 w-3 text-[#818CF8]" />
                            <span>İndir</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Desktop Full Developer Tool Details */}
            <div className="hidden md:block space-y-2 border-l-2 border-[#27272A] pl-3 py-0.5">
              {block.items.map((item) => {
                const isShellItem = item.toolName === 'run_terminal';
                const canDownload =
                  (item.toolName === 'write_file' || item.toolName === 'apply_diff') &&
                  item.filePath &&
                  Boolean(resolveWorkspaceFileByPath(item.filePath, files));
                return (
                  <div key={item.id} className="space-y-1.5">
                    {isShellItem ? (
                      <div className="overflow-hidden rounded-[10px] border border-[#222226] bg-black">
                        <div className="flex items-center justify-between gap-2 border-b border-[#222226] bg-[#111113] px-3 py-1.5 text-[11.5px]">
                          <div className="flex items-center gap-2 min-w-0 font-mono">
                            <span className="text-[#71717A] shrink-0">Kabuk</span>
                            <span className="text-[#52525B] shrink-0">·</span>
                            <span className="truncate text-[#E4E4E7]">
                              {item.detailInput || item.summaryText}
                            </span>
                          </div>
                          {item.status === 'error' && (
                            <span className="rounded bg-[#3F1111] px-1.5 py-0.5 text-[10.5px] font-medium text-[#F87171] shrink-0">
                              Hata
                            </span>
                          )}
                        </div>
                        <pre className="max-h-48 overflow-auto whitespace-pre-wrap bg-black p-2.5 font-mono text-[11.5px] leading-relaxed text-[#E4E4E7]">
                          {item.detailOutput || (item.status === 'running' ? 'Çalıştırılıyor...' : '(çıktı yok)')}
                        </pre>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-2 font-mono text-[11.5px] text-[#A1A1AA]">
                          {item.status === 'done' ? (
                            <CheckCircle2 className="h-3 w-3 text-[#22C55E] shrink-0" />
                          ) : (
                            iconForTool(item.toolName)
                          )}
                          {item.filePath && onOpenFile ? (
                            <button
                              type="button"
                              onClick={() => onOpenFile(item.filePath!)}
                              className="truncate font-mono text-[#818CF8] hover:text-[#60A5FA] hover:underline underline-offset-2 text-left transition-colors"
                              title={`${item.filePath} dosyasını veya Diff farkını aç`}
                            >
                              {item.filePath}
                            </button>
                          ) : (
                            <span className="truncate text-[#E4E4E7]">
                              {item.filePath || item.detailInput || item.summaryText}
                            </span>
                          )}
                          {item.additions ? (
                            <span className="text-[#22C55E] tabular-nums shrink-0">+{item.additions}</span>
                          ) : null}
                          {item.deletions ? (
                            <span className="text-[#F87171] tabular-nums shrink-0">-{item.deletions}</span>
                          ) : null}
                          {canDownload && item.filePath && (
                            <button
                              type="button"
                              onClick={() => triggerItemDownload(item.id, item.filePath!)}
                              className="inline-flex items-center gap-1 rounded border border-[#27272A] bg-[#141417] px-1.5 py-0.5 font-sans text-[10.5px] font-medium text-[#A1A1AA] hover:text-[#E4E4E7] hover:bg-white/[0.06] transition-colors shrink-0"
                            >
                              {downloadedId === item.id ? (
                                <>
                                  <Check className="h-2.5 w-2.5 text-[#22C55E]" />
                                  <span className="text-[#22C55E]">İndirildi</span>
                                </>
                              ) : (
                                <>
                                  <Download className="h-2.5 w-2.5" />
                                  <span>İndir</span>
                                </>
                              )}
                            </button>
                          )}
                          {item.status === 'error' && (
                            <span className="rounded bg-[#3F1111] px-1.5 py-0.5 text-[10.5px] font-medium text-[#F87171] shrink-0">
                              Hata
                            </span>
                          )}
                        </div>
                        {item.diffPreview && (
                          <pre className="overflow-x-auto rounded-[8px] border border-[#222226] bg-[#111113] p-2 font-mono text-[11px] leading-relaxed text-[#A1A1AA]">
                            {item.diffPreview}
                          </pre>
                        )}
                        {!item.diffPreview && item.livePreview && (
                          <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-[8px] border border-[#222226] bg-black p-2 font-mono text-[11px] leading-relaxed text-[#A1A1AA]">
                            {item.livePreview}
                          </pre>
                        )}
                        {item.detailOutput && (
                          <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-[8px] border border-[#222226] bg-[#111113] p-2 font-mono text-[11px] leading-relaxed text-[#A1A1AA]">
                            {item.detailOutput}
                          </pre>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/**
 * High-resolution preview card for Python matplotlib/seaborn generated PNG/SVG charts.
 */
const ImagePreviewCard: React.FC<{
  block: Extract<TimelineBlock, { type: 'image_preview' }>;
}> = ({ block }) => (
  <div className="my-3 overflow-hidden rounded-[12px] border border-[#222226] bg-[#111113] animate-fade-in-up">
    <div className="flex items-center justify-between gap-2 border-b border-[#222226] px-3.5 py-2 text-[12px]">
      <span className="truncate font-mono text-[#E4E4E7]">{block.title}</span>
      <a
        href={block.src}
        download={block.title}
        className="inline-flex items-center gap-1 rounded-md border border-[#27272A] bg-[#141417] px-2 py-0.5 text-[11px] text-[#A1A1AA] hover:text-[#E4E4E7] transition-colors shrink-0"
      >
        <Download className="h-3 w-3" />
        <span>İndir</span>
      </a>
    </div>
    <div className="bg-[#09090B] p-3 flex justify-center">
      <img
        src={block.src}
        alt={block.title}
        className="max-h-[380px] w-auto rounded-[8px] border border-[#222226] object-contain"
      />
    </div>
    {block.caption && (
      <div className="border-t border-[#222226]/70 px-3.5 py-1.5 font-mono text-[11px] text-[#71717A]">
        {block.caption}
      </div>
    )}
  </div>
);

/**
 * Collapsible "Çalıştırıldı 1 komut >" row + black terminal card for ! (Bang) Shell Mode.
 */
const ShellCommandCard: React.FC<{
  block: Extract<TimelineBlock, { type: 'shell_command' }>;
}> = ({ block }) => {
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const isOk = block.exitCode === 0;
  const durSec = block.durationMs ? Math.max(1, Math.round(block.durationMs / 1000)) : 1;

  return (
    <div className="py-0.5 animate-fade-in-up">
      {/* Mobile simple capsule */}
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="md:hidden group inline-flex max-w-full items-center gap-1.5 rounded-full border border-[#222226] bg-[#111113]/90 px-2.5 py-1 text-[12px] text-left transition-colors hover:border-[#3F3F46]"
      >
        <span className={isOk ? 'text-[#A1A1AA] font-medium' : 'text-[#F87171] font-medium'}>
          {`⚡ 1 adım tamamlandı · ${durSec} sn`}
        </span>
        <ChevronRight
          className="h-3 w-3 text-[#52525B] shrink-0 oc-accordion-chevron"
          data-open={expanded ? 'true' : 'false'}
        />
      </button>

      {/* Desktop full shell label */}
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="hidden md:inline-flex group max-w-full items-center gap-1.5 rounded-md py-0.5 text-[12.5px] text-left transition-colors hover:text-[#E4E4E7]"
      >
        <span className="font-mono text-[12px] text-[#71717A] group-hover:text-[#A1A1AA]">
          Çalıştırıldı 1 komut
        </span>
        {!isOk && (
          <span className="rounded bg-[#3F1111] px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-[#F87171] shrink-0">
            exit {block.exitCode}
          </span>
        )}
        <ChevronRight
          className="h-3.5 w-3.5 text-[#52525B] group-hover:text-[#A1A1AA] shrink-0 oc-accordion-chevron"
          data-open={expanded ? 'true' : 'false'}
        />
      </button>

      <div
        className={`oc-accordion ${expanded ? 'mt-1.5' : 'mt-0 pointer-events-none'}`}
        data-open={expanded ? 'true' : 'false'}
        aria-hidden={!expanded}
      >
        <div className="oc-accordion-inner">
          {/* Mobile plain summary */}
          <div className="md:hidden border-l-2 border-[#27272A] pl-3 py-1 space-y-1 text-[12px]">
            <div className="flex items-center gap-2">
              {isOk ? (
                <Check className="h-3.5 w-3.5 text-[#22C55E] shrink-0" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5 text-[#F87171] shrink-0" />
              )}
              <span className={isOk ? 'text-[#D4D4D8]' : 'text-[#F87171]'}>
                {isOk ? 'Sistem komutu başarıyla tamamlandı' : 'Sistem komutu hata ile sonlandı'}
              </span>
            </div>
          </div>

          {/* Desktop black terminal card */}
          <div className="hidden md:block space-y-1.5">
            <div className="flex items-center justify-between gap-2 px-0.5 text-[11.5px]">
              <div className="flex items-center gap-2 font-mono text-[#A1A1AA]">
                <Terminal className="h-3.5 w-3.5 text-[#F59E0B] shrink-0" />
                <span>Kabuk</span>
                {block.envLabel && (
                  <span className="hidden sm:inline text-[#71717A]">· {block.envLabel}</span>
                )}
              </div>
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[10.5px] tabular-nums ${
                  isOk ? 'bg-[#22C55E]/15 text-[#22C55E]' : 'bg-[#3F1111] text-[#F87171]'
                }`}
              >
                exit {block.exitCode}
              </span>
            </div>

            <div className="overflow-hidden rounded-[10px] border border-[#222226] bg-black">
              <div className="flex items-center justify-between gap-2 border-b border-[#222226] bg-[#111113] px-3 py-2 text-[11.5px]">
                <div className="flex items-center gap-2 min-w-0 font-mono">
                  <span className="text-[#F59E0B] font-semibold shrink-0">$</span>
                  <span className="truncate text-[#E4E4E7]">{block.command}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    copyTextSafely(block.output);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  }}
                  className="text-[#71717A] hover:text-[#E4E4E7] transition-colors shrink-0"
                  title="Çıktıyı kopyala"
                  aria-label="Çıktıyı kopyala"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-[#22C55E]" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
              <pre className="max-h-72 overflow-auto p-3 font-mono text-[12px] leading-relaxed text-[#E4E4E7] whitespace-pre-wrap break-words">
                {block.output || '(çıktı yok)'}
              </pre>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

/**
 * Framed dark progress table matching OpenCode Desktop v2:
 * Adım | Dosya | Durum
 */
const TaskTableCard: React.FC<{
  block: Extract<TimelineBlock, { type: 'task_table' }>;
}> = ({ block }) => {
  if (block.rows.length === 0) return null;

  return (
    <div className="my-2 overflow-hidden rounded-[10px] border border-[#222226] bg-[#111113]">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-[12px]">
          <thead>
            <tr className="border-b border-[#222226] text-[11px] font-medium text-[#71717A]">
              <th className="w-12 px-3 py-2 font-medium">Adım</th>
              <th className="px-3 py-2 font-medium">Dosya</th>
              <th className="px-3 py-2 text-right font-medium">Durum</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#222226]/70">
            {block.rows.map((row) => {
              const isRunning = row.status === 'writing' || row.status === 'running';
              const isPending = row.status === 'pending_write' || row.status === 'waiting';
              const isDone = row.status === 'done';
              const isError = row.status === 'error';

              return (
                <tr key={`${row.step}-${row.file}`} className="hover:bg-white/[0.02] transition-colors">
                  <td className="px-3 py-2 font-mono text-[#71717A] tabular-nums">{row.step}</td>
                  <td className="px-3 py-2 font-mono text-[#E4E4E7] break-all">{row.file}</td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    {isError ? (
                      <span className="inline-flex items-center gap-1 rounded bg-[#3F1111] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[#F87171]">
                        <AlertTriangle className="h-3 w-3 shrink-0" />
                        <span>{row.statusText}</span>
                      </span>
                    ) : isDone ? (
                      <span className="inline-flex items-center gap-1 font-mono text-[11.5px] text-[#22C55E]">
                        <CheckCircle2 className="h-3 w-3 shrink-0" />
                        <span>{row.statusText === '✅' ? 'Tamamlandı' : row.statusText}</span>
                      </span>
                    ) : isRunning ? (
                      <span className="inline-flex items-center gap-1.5 font-mono text-[11.5px] text-[#E4E4E7]">
                        <Loader2 className="h-3 w-3 animate-spin text-amber-400 shrink-0" />
                        <span className="shimmer-thinking">{row.statusText}</span>
                      </span>
                    ) : isPending ? (
                      <span className="inline-flex items-center gap-1 font-mono text-[11.5px] text-[#71717A]">
                        <Clock className="h-3 w-3 shrink-0" />
                        <span>{row.statusText}</span>
                      </span>
                    ) : (
                      <span className="font-mono text-[11.5px] text-[#A1A1AA]">{row.statusText}</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

/**
 * Subtle centered divider line shown once a model switch decision is resolved.
 */
const ModelSwitchDivider: React.FC<{
  block: Extract<TimelineBlock, { type: 'model_switch_request' }>;
}> = ({ block }) => {
  const text =
    block.status === 'approved'
      ? `${block.proposedModelName} modeline geçildi · ${block.proposedEffort}`
      : block.status === 'custom'
        ? `${block.selectedModelName || block.proposedModelName} modeline geçildi · ${block.proposedEffort}`
        : `Mevcut model korundu · ${block.currentModelName}`;

  return (
    <div className="my-2 flex items-center gap-3 text-[11px] font-mono text-[#71717A]">
      <div className="h-px flex-1 bg-[#222226]" />
      <span className="whitespace-nowrap truncate max-w-[85%]">{text}</span>
      <div className="h-px flex-1 bg-[#222226]" />
    </div>
  );
};

const ModelSwitchApprovalCard: React.FC<{
  block: Extract<TimelineBlock, { type: 'model_switch_request' }>;
  models: ModelDefinition[];
  onResolve?: SessionStreamProps['onResolveModelSwitch'];
}> = ({ block, models, onResolve }) => {
  const [pickingCustom, setPickingCustom] = useState(false);
  const [customKey, setCustomKey] = useState(block.proposedModelKey);
  const [customEffort, setCustomEffort] = useState<ReasoningEffort>(block.proposedEffort);
  const [isCollapsing, setIsCollapsing] = useState(false);

  const handleDecision = (
    decision: 'approve' | 'keep' | 'custom',
    modelKey?: string,
    effort?: ReasoningEffort
  ) => {
    if (isCollapsing) return;
    setIsCollapsing(true);
    setTimeout(() => {
      onResolve?.(block.requestId, decision, modelKey, effort);
    }, 220);
  };

  if (block.status !== 'pending') {
    return <ModelSwitchDivider block={block} />;
  }

  return (
    <div
      className={`overflow-hidden transition-all duration-[220ms] ease-[cubic-bezier(0.16,1,0.3,1)] ${
        isCollapsing
          ? 'opacity-0 max-h-0 my-0 scale-[0.98] pointer-events-none'
          : 'opacity-100 max-h-[360px] my-2 animate-fade-in-up'
      }`}
    >
      <div className="rounded-[12px] border border-violet-500/40 bg-[#141417] p-3.5 space-y-3">
        <div className="space-y-1">
          <div className="text-[13px] font-semibold text-[#E4E4E7]">
            Orkestratör Model Değişimi Öneriyor
          </div>
          <div className="text-[12px] text-[#A1A1AA] leading-relaxed">
            Mevcut: <strong className="text-[#E4E4E7]">{block.currentModelName}</strong> → Önerilen:{' '}
            <strong className="text-[#22C55E]">
              {block.proposedModelName} ({block.proposedEffort})
            </strong>{' '}
            <span className="text-[#71717A]">· {block.reason}</span>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isCollapsing}
              onClick={() => handleDecision('approve')}
              className="rounded-lg bg-[#22C55E] px-3 py-1.5 text-xs font-semibold text-black hover:bg-[#16A34A] transition-colors disabled:opacity-60"
            >
              Onayla ve Geç
            </button>
            <button
              type="button"
              disabled={isCollapsing}
              onClick={() => handleDecision('keep')}
              className="rounded-lg border border-[#27272A] bg-[#1C1C1F] px-3 py-1.5 text-xs font-medium text-[#E4E4E7] hover:bg-white/[0.1] transition-colors disabled:opacity-60"
            >
              Mevcut Modelle Devam Et
            </button>
            <button
              type="button"
              disabled={isCollapsing}
              onClick={() => setPickingCustom((v) => !v)}
              className="rounded-lg border border-[#27272A] bg-transparent px-3 py-1.5 text-xs font-medium text-[#A1A1AA] hover:text-[#E4E4E7] hover:bg-white/[0.06] transition-colors disabled:opacity-60"
            >
              Farklı Model Seç
            </button>
          </div>

          {pickingCustom && (
            <div className="flex flex-wrap items-center gap-2 pt-1 animate-fade-in-up">
              <select
                value={customKey}
                onChange={(e) => setCustomKey(e.target.value)}
                className="flex-1 min-w-[180px] rounded-lg border border-[#27272A] bg-[#09090B] px-2.5 py-1.5 text-[11px] font-mono text-[#E4E4E7]"
              >
                {models
                  .filter((m) => m.enabled)
                  .slice(0, 60)
                  .map((m) => {
                    const k = getModelKey(m);
                    return (
                      <option key={k} value={k} className="bg-[#111113]">
                        {m.name} ({m.providerName})
                      </option>
                    );
                  })}
              </select>
              <select
                value={customEffort}
                onChange={(e) => setCustomEffort(e.target.value as ReasoningEffort)}
                className="rounded-lg border border-[#27272A] bg-[#09090B] px-2 py-1.5 text-[11px] text-[#E4E4E7]"
              >
                {(['Auto', 'None', 'Low', 'Medium', 'High'] as ReasoningEffort[]).map((ef) => (
                  <option key={ef} value={ef} className="bg-[#111113]">
                    {ef === 'Auto' ? 'Otomatik' : ef}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={isCollapsing}
                onClick={() => handleDecision('custom', customKey, customEffort)}
                className="rounded-lg bg-[#E4E4E7] px-3 py-1.5 text-xs font-semibold text-black hover:bg-white disabled:opacity-60"
              >
                Uygula
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

const PermissionApprovalCard: React.FC<{
  block: Extract<TimelineBlock, { type: 'permission_request' }>;
  onResolve?: SessionStreamProps['onResolvePermission'];
}> = ({ block, onResolve }) => (
  <div className="my-2 rounded-[12px] border border-amber-500/35 bg-[#141417] p-3.5 space-y-2.5 animate-fade-in-up">
    <div className="flex items-start gap-2.5 text-[13px] text-[#E4E4E7] leading-snug">
      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="font-semibold text-amber-200">İzin Onayı Gerekiyor</div>
        <div className="text-[12px] text-[#A1A1AA] break-words">{block.description}</div>
      </div>
    </div>

    {block.status !== 'pending' ? (
      <div
        className={`text-[11.5px] font-medium ${
          block.status === 'approved' ? 'text-[#22C55E]' : 'text-[#F87171]'
        }`}
      >
        {block.status === 'approved'
          ? 'Onaylandı ve işlem yürütüldü.'
          : 'Kullanıcı tarafından reddedildi.'}
      </div>
    ) : (
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => onResolve?.(block.requestId, true)}
          className="rounded-lg bg-[#22C55E] px-3 py-1.5 text-xs font-semibold text-black hover:bg-[#16A34A] transition-colors"
        >
          Onayla ve Çalıştır
        </button>
        <button
          type="button"
          onClick={() => onResolve?.(block.requestId, false)}
          className="rounded-lg border border-[#3F1111] bg-[#3F1111] px-3 py-1.5 text-xs font-medium text-[#F87171] hover:opacity-90 transition-opacity"
        >
          Reddet
        </button>
      </div>
    )}
  </div>
);

const NoticeCard: React.FC<{
  block: Extract<TimelineBlock, { type: 'notice' }>;
  onOpenProvidersSettings: (providerId?: string) => void;
}> = ({ block, onOpenProvidersSettings }) => (
  <div
    className="my-2 rounded-[12px] border p-3.5"
    style={{
      borderColor: block.variant === 'error' ? 'rgba(248,113,113,0.35)' : '#222226',
      backgroundColor: block.variant === 'error' ? 'rgba(63,17,17,0.35)' : '#111113',
    }}
  >
    <div className="flex items-start gap-2.5">
      {block.variant === 'missing_key' ? (
        <KeyRound className="mt-0.5 h-4 w-4 text-amber-400 shrink-0" />
      ) : block.variant === 'info' ? (
        <Bot className="mt-0.5 h-4 w-4 text-violet-400 shrink-0" />
      ) : (
        <AlertTriangle className="mt-0.5 h-4 w-4 text-[#F87171] shrink-0" />
      )}
      <div className="flex-1 space-y-2">
        <div
          className={`text-[13px] font-medium ${
            block.variant === 'error' ? 'text-[#F87171]' : 'text-[#E4E4E7]'
          }`}
        >
          {block.title}
        </div>
        <p className="whitespace-pre-wrap text-[12px] text-[#A1A1AA] leading-relaxed">{block.description}</p>
        {block.variant === 'missing_key' && (
          <button
            type="button"
            onClick={() => onOpenProvidersSettings(block.providerId)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#E4E4E7] px-3 py-1.5 text-xs font-medium text-black hover:bg-white transition-colors"
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span>API Anahtarı Bağla</span>
          </button>
        )}
      </div>
    </div>
  </div>
);

const ContextCompactionDivider: React.FC<{
  block: Extract<TimelineBlock, { type: 'context_compaction' }>;
  files: VirtualFile[];
  onOpenFile?: (filePath: string) => void;
}> = ({ block, files, onOpenFile }) => {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="my-3 space-y-2 animate-fade-in-up">
      <div className="flex items-center gap-2.5">
        <div className="h-px flex-1 bg-[#27272A]" />
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="oc-liquid-pill oc-specular-tap inline-flex max-w-[92%] items-center gap-1.5 rounded-full border px-3 py-1 text-[11.5px] font-medium text-[#D4D4D8] hover:text-white transition-colors"
        >
          <Minimize2 className="h-3.5 w-3.5 text-violet-400 shrink-0" />
          <span className="truncate tabular-nums">
            {`Bağlam sıkıştırıldı · ${formatContextCompact(block.beforeTokens)} → ${formatContextCompact(block.afterTokens)} (${formatContextCompact(block.savedTokens)} token tasarruf)`}
          </span>
          <ChevronDown
            className={`h-3.5 w-3.5 text-[#71717A] shrink-0 transition-transform duration-[220ms] ease-[cubic-bezier(0.16,1,0.3,1)] ${
              expanded ? 'rotate-180' : ''
            }`}
          />
        </button>
        <div className="h-px flex-1 bg-[#27272A]" />
      </div>

      <div
        className="oc-accordion"
        data-open={expanded ? 'true' : 'false'}
        aria-hidden={!expanded}
      >
        <div className="oc-accordion-inner">
          <div className="rounded-[12px] border border-[#27272A] bg-[#111113] p-3.5 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-mono text-[#71717A]">
              <span>TEKNİK OTURUM ÖZETİ</span>
              <span>{block.archivedMessageCount} ileti sıkıştırıldı</span>
            </div>
            <SimpleMarkdown content={block.summary} files={files} onOpenFile={onOpenFile} />
          </div>
        </div>
      </div>
    </div>
  );
};

function copyTextSafely(text: string): boolean {
  if (!text) return false;
  try {
    const win = window as Window & {
      AndroidWeb?: { copyToClipboard?: (val: string) => boolean };
    };
    if (win.AndroidWeb?.copyToClipboard) {
      const ok = win.AndroidWeb.copyToClipboard(text);
      if (ok) return true;
    }
  } catch {
    // ignore and try browser APIs
  }
  try {
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text);
      return true;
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
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function buildModelFooterParts(params: {
  modelName?: string;
  reasoningEffort?: ReasoningEffort;
  resolvedEffort?: string;
  durationSec?: number;
  tokensPerSec?: number;
}): string {
  const parts: string[] = [params.modelName?.trim() || 'Model'];
  const effortTag =
    params.reasoningEffort && params.reasoningEffort !== 'Auto'
      ? params.reasoningEffort
      : params.resolvedEffort && params.resolvedEffort !== 'None'
        ? params.resolvedEffort
        : '';
  if (effortTag) parts.push(effortTag);
  const dur = formatDurationShort(params.durationSec);
  if (dur) parts.push(dur);
  if (params.tokensPerSec && params.tokensPerSec > 0) {
    parts.push(formatTokensPerSec(params.tokensPerSec));
  }
  return parts.join(' · ');
}

function extractResponseCopyText(blocks: TimelineBlock[], fallbackContent?: string): string {
  const textParts = blocks
    .filter((b): b is Extract<TimelineBlock, { type: 'text' }> => b.type === 'text')
    .map((b) => b.content.trim())
    .filter(Boolean);
  if (textParts.length > 0) return textParts.join('\n\n');
  return (fallbackContent || '').trim();
}

const CHAT_WINDOW_SIZE = 28;
const CHAT_WINDOW_STEP = 24;

function formatMsgTime(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString('tr-TR', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

const UserMessageRow = React.memo<{ msg: ChatMessage; showTimestamps?: boolean }>(
  ({ msg, showTimestamps = true }) => (
    <div className="oc-msg-contain flex flex-col items-end gap-1 animate-message-send origin-bottom-right">
      <div
        className={`max-w-[82%] rounded-[14px] border leading-[1.55] ${
          msg.content.startsWith('!')
            ? 'border-[#F59E0B]/50 bg-[#1A140A] font-mono text-[#FDE68A]'
            : 'border-[#222226] text-[#E4E4E7]'
        }`}
        style={{
          padding: 'var(--oc-density-py, 10px) var(--oc-density-px, 16px)',
          fontSize: msg.content.startsWith('!')
            ? 'var(--oc-font-size-code, 13px)'
            : 'var(--oc-font-size-base, 14px)',
          ...(msg.content.startsWith('!') ? {} : { backgroundColor: '#1C1C1F' }),
        }}
      >
        {msg.attachments && msg.attachments.length > 0 && (
          <div className="mb-1.5 flex flex-wrap gap-1.5">
            {msg.attachments.map((att) => (
              <span
                key={att.id}
                className="rounded border border-[#27272A] bg-[#111113] px-1.5 py-0.5 font-mono text-[11px] text-[#A1A1AA]"
              >
                @{att.name}
              </span>
            ))}
          </div>
        )}
        <div className="whitespace-pre-wrap break-words">{msg.content}</div>
      </div>
      {showTimestamps && msg.createdAt ? (
        <span className="px-1 font-mono text-[10.5px] text-[#52525B] tabular-nums">
          {formatMsgTime(msg.createdAt)}
        </span>
      ) : null}
    </div>
  )
);

function extractMessageMutatedFiles(msg: ChatMessage, files: VirtualFile[]): VirtualFile[] {
  if (files.length === 0) return [];
  const candidatePaths: string[] = [];
  const seen = new Set<string>();

  const pushPath = (p?: string) => {
    if (!p) return;
    const norm = p.trim();
    if (!norm || seen.has(norm)) return;
    seen.add(norm);
    candidatePaths.push(norm);
  };

  for (const blk of msg.blocks ?? []) {
    if (blk.type === 'tool_group') {
      for (const it of blk.items) {
        if (
          (it.toolName === 'write_file' || it.toolName === 'apply_diff') &&
          it.status !== 'error' &&
          it.filePath
        ) {
          pushPath(it.filePath);
        }
      }
    } else if (blk.type === 'task_table') {
      for (const row of blk.rows) {
        if (row.status === 'done' && row.file && row.file.includes('.')) {
          pushPath(row.file);
        }
      }
    }
  }

  for (const sub of msg.subAgents ?? []) {
    for (const blk of sub.blocks ?? []) {
      if (blk.type === 'tool_group') {
        for (const it of blk.items) {
          if (
            (it.toolName === 'write_file' || it.toolName === 'apply_diff') &&
            it.status !== 'error' &&
            it.filePath
          ) {
            pushPath(it.filePath);
          }
        }
      }
    }
  }

  const resolved: VirtualFile[] = [];
  const resolvedPaths = new Set<string>();
  for (const p of candidatePaths) {
    const found = resolveWorkspaceFileByPath(p, files);
    if (found && !resolvedPaths.has(found.path)) {
      resolvedPaths.add(found.path);
      resolved.push(found);
    }
  }
  return resolved;
}

interface AssistantMessageRowProps {
  msg: ChatMessage;
  isCopied: boolean;
  onCopy: (msgId: string, text: string) => void;
  renderTimelineBlock: (
    blk: TimelineBlock,
    isParentStreaming?: boolean,
    parentDurationSec?: number,
    isLastBlock?: boolean
  ) => React.ReactNode;
  files: VirtualFile[];
  onOpenFile?: (filePath: string) => void;
  onNotifyDownload?: (message: string) => void;
  showTimestamps?: boolean;
}

const AssistantMessageRow = React.memo<AssistantMessageRowProps>(
  ({ msg, isCopied, onCopy, renderTimelineBlock, files, onOpenFile, onNotifyDownload, showTimestamps = true }) => {
    const [downloadedFilePath, setDownloadedFilePath] = useState<string | null>(null);
    const [downloadedZip, setDownloadedZip] = useState(false);

    const blocks = msg.blocks ?? [];
    const copyableText = extractResponseCopyText(blocks, msg.content);
    const mutatedFiles = useMemo(
      () => (msg.isStreaming ? [] : extractMessageMutatedFiles(msg, files)),
      [msg, files]
    );
    const hasCompactionOnly =
      blocks.length > 0 &&
      blocks.every((b) => b.type === 'context_compaction') &&
      !msg.content?.trim();
    const hasNoticeOnly =
      blocks.length > 0 &&
      blocks.every((b) => b.type === 'notice') &&
      !msg.content?.trim();
    const showFooter =
      !msg.isStreaming && !hasNoticeOnly && !hasCompactionOnly && (Boolean(copyableText) || Boolean(msg.modelName));
    const footerLabel = buildModelFooterParts({
      modelName: msg.modelName,
      reasoningEffort: msg.reasoningEffort,
      resolvedEffort: msg.resolvedEffort,
      durationSec: msg.durationSec,
      tokensPerSec: msg.tokensPerSec,
    });

    const handleDownloadSingle = (file: VirtualFile) => {
      if (downloadSingleFile(file.path, file.content)) {
        setDownloadedFilePath(file.path);
        const shortName = file.path.split('/').pop() || file.path;
        onNotifyDownload?.(`✓ ${shortName} İndirildi`);
        window.setTimeout(() => {
          setDownloadedFilePath((prev) => (prev === file.path ? null : prev));
        }, 2200);
      }
    };

    const handleDownloadAllZip = () => {
      if (mutatedFiles.length < 2) return;
      if (
        downloadFilesAsZip(
          'proje-dosyalari.zip',
          mutatedFiles.map((f) => ({ path: f.path, content: f.content }))
        )
      ) {
        setDownloadedZip(true);
        onNotifyDownload?.(`✓ ${mutatedFiles.length} dosya ZIP olarak indirildi`);
        window.setTimeout(() => setDownloadedZip(false), 2400);
      }
    };

    const hasActiveThinking = blocks.some((b) => b.type === 'thinking' && b.isStreaming);
    const hasThinkingBlock = blocks.some((b) => b.type === 'thinking');
    const lastBlock = blocks[blocks.length - 1];
    const lastIsUserQuestions = lastBlock?.type === 'user_questions';
    const hasPendingQuestions = blocks.some(
      (b) => b.type === 'user_questions' && b.status === 'pending'
    );
    const hasPendingApproval = blocks.some(
      (b) =>
        (b.type === 'permission_request' || b.type === 'model_switch_request') &&
        b.status === 'pending'
    );
    const hasActiveLiveTool = blocks.some(
      (b) =>
        b.type === 'tool_group' &&
        (b.isRunning || b.items.some((it) => it.status === 'running'))
    );
    const isRedundantThinkingStatus =
      hasThinkingBlock && /düşün/i.test(msg.statusLabel || '');
    const showStandaloneStatus =
      msg.isStreaming &&
      blocks.length > 0 &&
      !hasActiveThinking &&
      !hasActiveLiveTool &&
      !hasPendingQuestions &&
      !hasPendingApproval &&
      !lastIsUserQuestions &&
      !isRedundantThinkingStatus &&
      Boolean(msg.durationSec && msg.durationSec > 0) &&
      !blocks.some((b) => b.type === 'text' && b.content.trim().length > 0);
    const showBottomWorkingIndicator =
      Boolean(msg.isStreaming) &&
      blocks.length > 0 &&
      !showStandaloneStatus &&
      !hasPendingQuestions &&
      !hasPendingApproval &&
      !lastIsUserQuestions;
    const workingPresence = useAnimatedPresence(showBottomWorkingIndicator, MOTION_DURATION_MS);

    return (
      <div className={`${msg.isStreaming ? '' : 'oc-msg-contain '}space-y-2 animate-fade-in-up`}>
        {msg.isStreaming && blocks.length === 0 && (
          <div className="inline-flex items-center gap-1.5 py-0.5 text-[12.5px] font-medium">
            <span className="shimmer-thinking tabular-nums whitespace-nowrap">
              {msg.durationSec && msg.durationSec > 0
                ? `Düşünüyor · ${msg.durationSec} sn`
                : 'Düşünüyor'}
            </span>
            <ChevronRight className="h-3.5 w-3.5 text-[#52525B] shrink-0" />
          </div>
        )}

        {blocks.map((blk, bIdx) =>
          renderTimelineBlock(
            blk,
            msg.isStreaming,
            msg.durationSec,
            bIdx === blocks.length - 1
          )
        )}

        {showStandaloneStatus ? (
          <div className="inline-flex items-center gap-1.5 py-0.5 text-[12.5px] font-medium">
            <span className="shimmer-thinking tabular-nums whitespace-nowrap">
              {msg.statusLabel || 'Düşünüyor'} · {msg.durationSec} sn
            </span>
            <ChevronRight className="h-3.5 w-3.5 text-[#52525B] shrink-0" />
          </div>
        ) : null}

        {workingPresence.shouldRender && (
          <div
            className="pt-0.5 will-change-transform"
            style={{
              opacity: workingPresence.isActive ? 1 : 0,
              transform: workingPresence.isActive
                ? 'translate3d(0, 0, 0)'
                : 'translate3d(0, 4px, 0)',
              transitionProperty: 'opacity, transform',
              transitionDuration: `${MOTION_DURATION_MS}ms`,
              transitionTimingFunction: MOTION_EASING,
            }}
          >
            <span className="shimmer-thinking text-[13px] font-medium">Çalışıyor</span>
          </div>
        )}

        {!msg.isStreaming && msg.content && blocks.every((b) => b.type !== 'text') && (
          <SimpleMarkdown content={msg.content} files={files} onOpenFile={onOpenFile} />
        )}

        {/* Created / Modified Files One-Tap Download & Multi-File ZIP Bar */}
        {mutatedFiles.length > 0 && (
          <div className="mt-2.5 rounded-[12px] border border-[#222226] bg-[#111113]/95 p-2.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-[#A1A1AA]">
                Oluşturulan / Düzenlenen Dosyalar ({mutatedFiles.length})
              </span>
              {mutatedFiles.length >= 2 && (
                <button
                  type="button"
                  onClick={handleDownloadAllZip}
                  className="oc-specular-tap inline-flex items-center gap-1.5 rounded-lg border border-violet-500/35 bg-violet-500/15 px-2.5 py-1 text-[11px] font-semibold text-violet-200 hover:bg-violet-500/25 transition-colors whitespace-nowrap"
                >
                  {downloadedZip ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#22C55E]" />
                      <span className="text-[#22C55E]">ZIP İndirildi</span>
                    </>
                  ) : (
                    <>
                      <Archive className="h-3.5 w-3.5 text-violet-300" />
                      <span>Tümünü ZIP İndir</span>
                    </>
                  )}
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {mutatedFiles.map((file) => {
                const isDone = downloadedFilePath === file.path;
                const shortName = file.path.split('/').pop() || file.path;
                return (
                  <div
                    key={file.path}
                    className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-[#27272A] bg-[#141417] pl-2.5 pr-1 py-1 text-[11.5px]"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenFile?.(file.path)}
                      className="truncate max-w-[170px] font-mono text-[#818CF8] hover:text-[#60A5FA] hover:underline underline-offset-2 text-left"
                      title={file.path}
                    >
                      {shortName}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadSingle(file)}
                      className="oc-specular-tap inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.05] px-2 py-0.5 text-[10.5px] font-medium text-[#E4E4E7] hover:bg-white/[0.12] transition-colors shrink-0 whitespace-nowrap"
                      title={`${file.path} dosyasını indir`}
                    >
                      {isDone ? (
                        <>
                          <Check className="h-3 w-3 text-[#22C55E]" />
                          <span className="text-[#22C55E]">İndirildi</span>
                        </>
                      ) : (
                        <>
                          <Download className="h-3 w-3 text-[#A1A1AA]" />
                          <span>İndir</span>
                        </>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {showFooter && (
          <div className="mt-2 flex items-center justify-between gap-2 pt-2 text-[11.5px] text-[#71717A]">
            <span className="truncate font-mono tabular-nums">
              {showTimestamps && msg.createdAt
                ? [formatMsgTime(msg.createdAt), footerLabel].filter(Boolean).join(' · ')
                : footerLabel}
            </span>
            {copyableText && (
              <button
                type="button"
                onClick={() => onCopy(msg.id, copyableText)}
                className="oc-specular-tap inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11.5px] font-medium transition-colors hover:bg-white/[0.06] shrink-0 whitespace-nowrap"
                style={{ color: isCopied ? '#22C55E' : '#71717A' }}
              >
                {isCopied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#22C55E]" />
                    <span>Kopyalandı</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Kopyala</span>
                  </>
                )}
              </button>
            )}
          </div>
        )}
      </div>
    );
  }
);

export const SessionStream: React.FC<SessionStreamProps> = ({
  messages,
  inspectedSubAgent,
  isExitingSubAgent = false,
  onInspectSubAgent,
  onOpenProvidersSettings,
  models = [],
  onResolveModelSwitch,
  onResolvePermission,
  onChangeSubAgentConfig,
  subAgents = [],
  onStopSubAgent,
  compactMode = false,
  showTimestamps = true,
  codeModeTimeline = true,
  files = [],
  onOpenFile,
  onNotifyDownload,
}) => {
  const [editingSubAgentCfg, setEditingSubAgentCfg] = useState(false);
  const [taskPromptExpanded, setTaskPromptExpanded] = useState(false);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(CHAT_WINDOW_SIZE);
  const firstMsgIdRef = useRef<string | undefined>(messages[0]?.id);
  const topSentinelRef = useRef<HTMLDivElement>(null);

  // Reset window size when switching to another session
  useEffect(() => {
    const nextFirstId = messages[0]?.id;
    if (nextFirstId !== firstMsgIdRef.current) {
      firstMsgIdRef.current = nextFirstId;
      setVisibleCount(CHAT_WINDOW_SIZE);
    }
  }, [messages]);

  const hiddenCount = Math.max(0, messages.length - visibleCount);
  const visibleMessages = useMemo(
    () => (hiddenCount > 0 ? messages.slice(hiddenCount) : messages),
    [messages, hiddenCount]
  );

  // Auto-load older messages smoothly when scrolling near top sentinel
  useEffect(() => {
    if (hiddenCount <= 0 || !topSentinelRef.current) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisibleCount((prev) => Math.min(messages.length, prev + CHAT_WINDOW_STEP));
        }
      },
      { rootMargin: '120px 0px 0px 0px', threshold: 0.01 }
    );
    obs.observe(topSentinelRef.current);
    return () => obs.disconnect();
  }, [hiddenCount, messages.length]);

  const subAgentStatusMap = useMemo(
    () => new Map(subAgents.map((s) => [s.id, s.status])),
    [subAgents]
  );

  const handleCopyMessage = useCallback((msgId: string, text: string) => {
    if (!text) return;
    copyTextSafely(text);
    setCopiedMsgId(msgId);
    setTimeout(() => {
      setCopiedMsgId((prev) => (prev === msgId ? null : prev));
    }, 2000);
  }, []);

  const renderTimelineBlock = useCallback(
    (
      blk: TimelineBlock,
      isParentStreaming = false,
      parentDurationSec?: number,
      isLastBlock = false
    ) => {
    if (blk.type === 'thinking') {
      return (
        <ThinkingAccordion
          key={blk.id}
          block={blk}
          isParentStreaming={isParentStreaming}
          liveDurationSec={parentDurationSec}
        />
      );
    }
    if (blk.type === 'subagent_event') {
      return (
        <SubAgentEventRow
          key={blk.id}
          block={blk}
          subStatus={subAgentStatusMap.get(blk.subAgentId)}
          onInspectSubAgent={onInspectSubAgent}
          onStopSubAgent={onStopSubAgent}
        />
      );
    }
    if (blk.type === 'tool_group') {
      return (
        <ToolGroupRow
          key={blk.id}
          block={blk}
          codeModeTimeline={codeModeTimeline}
          files={files}
          onOpenFile={onOpenFile}
          onNotifyDownload={onNotifyDownload}
        />
      );
    }
    if (blk.type === 'image_preview') {
      return <ImagePreviewCard key={blk.id} block={blk} />;
    }
    if (blk.type === 'shell_command') {
      return <ShellCommandCard key={blk.id} block={blk} />;
    }
    if (blk.type === 'task_table') {
      return <TaskTableCard key={blk.id} block={blk} />;
    }
    if (blk.type === 'text') {
      return (
        <SimpleMarkdown
          key={blk.id}
          content={blk.content}
          isStreaming={isParentStreaming}
          files={files}
          onOpenFile={onOpenFile}
        />
      );
    }
    if (blk.type === 'notice') {
      return (
        <NoticeCard
          key={blk.id}
          block={blk}
          onOpenProvidersSettings={onOpenProvidersSettings}
        />
      );
    }
    if (blk.type === 'context_compaction') {
      return (
        <ContextCompactionDivider
          key={blk.id}
          block={blk}
          files={files}
          onOpenFile={onOpenFile}
        />
      );
    }
    if (blk.type === 'model_switch_request') {
      return (
        <ModelSwitchApprovalCard
          key={blk.id}
          block={blk}
          models={models}
          onResolve={onResolveModelSwitch}
        />
      );
    }
    if (blk.type === 'permission_request') {
      return (
        <PermissionApprovalCard
          key={blk.id}
          block={blk}
          onResolve={onResolvePermission}
        />
      );
    }
    if (blk.type === 'user_questions') {
      return (
        <UserQuestionsSummaryRow
          key={blk.id}
          questions={blk.questions}
          answers={blk.answers}
          status={blk.status}
          isWorkingBelow={Boolean(isParentStreaming && isLastBlock)}
        />
      );
    }
    return null;
  },
  [
    subAgentStatusMap,
    onInspectSubAgent,
    onStopSubAgent,
    codeModeTimeline,
    onOpenFile,
    onNotifyDownload,
    files,
    onOpenProvidersSettings,
    models,
    onResolveModelSwitch,
    onResolvePermission,
  ]
  );

  // Read-only Sub-Agent Inspection Screen matching OpenCode Desktop v2 video
  if (inspectedSubAgent) {
    const subKey = `${inspectedSubAgent.providerId}::${inspectedSubAgent.modelId}`;
    const subCopyText = extractResponseCopyText(inspectedSubAgent.blocks, inspectedSubAgent.summaryText);
    const subFooterLabel = buildModelFooterParts({
      modelName: inspectedSubAgent.modelName,
      reasoningEffort: inspectedSubAgent.reasoningEffort,
      resolvedEffort: inspectedSubAgent.resolvedEffort,
      durationSec: inspectedSubAgent.durationSec,
      tokensPerSec: inspectedSubAgent.tokensPerSec,
    });
    const isSubRunning = inspectedSubAgent.status === 'running';
    const fullTaskText = inspectedSubAgent.taskPrompt || inspectedSubAgent.taskTitle;
    const isLongPrompt = fullTaskText.split('\n').length > 5 || fullTaskText.length > 260;
    const startedTimeLabel = inspectedSubAgent.startedAt
      ? `Bugün, ${new Date(inspectedSubAgent.startedAt).toLocaleTimeString('tr-TR', {
          hour: '2-digit',
          minute: '2-digit',
        })}`
      : '';

    return (
      <div
        className={`w-full max-w-[820px] mx-auto px-4 py-5 space-y-4 ${
          isExitingSubAgent ? 'animate-slide-out-right' : 'animate-slide-in-right'
        }`}
      >
        {/* Expandable Top Orchestrator Task Card ("Devamını oku ⌄" / "Daha az göster ^") */}
        <div className="space-y-1.5">
          <div className="rounded-[12px] border border-[#222226] bg-[#111113] overflow-hidden">
            <div className="px-4 pt-3.5 pb-2 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-medium tracking-wider text-[#71717A] uppercase">
                  Ana Görev Talimatı
                </span>
                <button
                  type="button"
                  onClick={() => setEditingSubAgentCfg((v) => !v)}
                  className="flex items-center gap-1.5 rounded-md border border-[#222226] bg-[#141417] px-2 py-1 text-[11px] font-mono text-[#A1A1AA] hover:text-[#E4E4E7] hover:bg-white/[0.06] transition-colors shrink-0"
                  title="Alt ajan model ve efor seviyesini değiştir"
                >
                  <span>{inspectedSubAgent.agentName}</span>
                  <span className="text-[#52525B]">·</span>
                  <span className="text-[#E4E4E7]">
                    {formatEffortBadge(
                      inspectedSubAgent.reasoningEffort || 'Auto',
                      inspectedSubAgent.resolvedEffort
                    )}
                  </span>
                </button>
              </div>

              <div className="relative">
                <div
                  className="overflow-hidden whitespace-pre-wrap break-words font-mono text-[12.5px] leading-[1.6] text-[#E4E4E7] transition-[max-height] duration-[220ms] ease-[cubic-bezier(0.16,1,0.3,1)]"
                  style={{
                    maxHeight: taskPromptExpanded || !isLongPrompt ? '900px' : '116px',
                  }}
                >
                  {fullTaskText}
                </div>
                {!taskPromptExpanded && isLongPrompt && (
                  <div
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-10"
                    style={{
                      background: 'linear-gradient(to bottom, rgba(17,17,19,0), rgba(17,17,19,0.96))',
                    }}
                  />
                )}
              </div>

              {inspectedSubAgent.autoRouterReason && taskPromptExpanded && (
                <div className="text-[11px] font-mono text-[#71717A] animate-fade-in-up">
                  {inspectedSubAgent.autoRouterReason}
                </div>
              )}

              {editingSubAgentCfg && onChangeSubAgentConfig && (
                <div className="flex flex-wrap items-center gap-2 border-t border-[#222226] pt-2.5">
                  <select
                    value={subKey}
                    onChange={(e) =>
                      onChangeSubAgentConfig(
                        inspectedSubAgent.id,
                        e.target.value,
                        inspectedSubAgent.reasoningEffort || 'Auto'
                      )
                    }
                    className="flex-1 min-w-[180px] rounded-md border border-[#27272A] bg-[#09090B] px-2 py-1 text-[11px] font-mono text-[#E4E4E7]"
                  >
                    {models
                      .filter((m) => m.enabled)
                      .slice(0, 60)
                      .map((m) => {
                        const k = getModelKey(m);
                        return (
                          <option key={k} value={k} className="bg-[#111113]">
                            {m.name} ({m.providerName})
                          </option>
                        );
                      })}
                  </select>
                  <select
                    value={inspectedSubAgent.reasoningEffort || 'Auto'}
                    onChange={(e) =>
                      onChangeSubAgentConfig(
                        inspectedSubAgent.id,
                        subKey,
                        e.target.value as ReasoningEffort
                      )
                    }
                    className="rounded-md border border-[#27272A] bg-[#09090B] px-2 py-1 text-[11px] text-[#E4E4E7]"
                  >
                    {(['Auto', 'None', 'Low', 'Medium', 'High'] as ReasoningEffort[]).map((ef) => (
                      <option key={ef} value={ef} className="bg-[#111113]">
                        {ef === 'Auto' ? 'Otomatik' : ef}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {isLongPrompt && (
              <div className="flex justify-end border-t border-[#222226]/70 bg-[#0F0F12] px-3 py-1.5">
                <button
                  type="button"
                  onClick={() => setTaskPromptExpanded((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11.5px] font-medium text-[#A1A1AA] hover:bg-white/[0.06] hover:text-[#E4E4E7] transition-colors"
                >
                  <span>{taskPromptExpanded ? 'Daha az göster' : 'Devamını oku'}</span>
                  {taskPromptExpanded ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            )}
          </div>

          {startedTimeLabel && (
            <div className="px-1 text-right font-mono text-[10.5px] text-[#52525B]">
              {startedTimeLabel}
            </div>
          )}
        </div>

        {/* Interleaved Live Sub-Agent Stream */}
        <div className="space-y-2">
          {isSubRunning && inspectedSubAgent.blocks.length === 0 && (
            <div className="inline-flex items-center gap-1.5 py-0.5 text-[12.5px] font-medium">
              <span className="shimmer-thinking tabular-nums whitespace-nowrap">
                {inspectedSubAgent.durationSec && inspectedSubAgent.durationSec > 0
                  ? `Düşünüyor · ${inspectedSubAgent.durationSec} sn`
                  : 'Düşünüyor'}
              </span>
              <ChevronRight className="h-3.5 w-3.5 text-[#52525B] shrink-0" />
            </div>
          )}

          {inspectedSubAgent.blocks.map((blk, bIdx) =>
            renderTimelineBlock(
              blk,
              isSubRunning,
              inspectedSubAgent.durationSec,
              bIdx === inspectedSubAgent.blocks.length - 1
            )
          )}

          {!isSubRunning && (
            <div className="mt-4 flex items-center justify-between gap-2 border-t border-[#222226] pt-2.5 text-[11.5px] text-[#71717A]">
              <span className="truncate font-mono tabular-nums">{subFooterLabel}</span>
              {subCopyText && (
                <button
                  type="button"
                  onClick={() => handleCopyMessage(inspectedSubAgent.id, subCopyText)}
                  className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11.5px] font-medium transition-colors hover:bg-white/[0.06] shrink-0 whitespace-nowrap"
                  style={{ color: copiedMsgId === inspectedSubAgent.id ? '#22C55E' : '#A1A1AA' }}
                >
                  {copiedMsgId === inspectedSubAgent.id ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#22C55E]" />
                      <span>Kopyalandı</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Kopyala</span>
                    </>
                  )}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  // Main OpenCode Desktop v2 Session Stream (Windowed + React.memo isolated)
  return (
    <div
      className={`w-full max-w-[820px] mx-auto px-4 flex flex-col ${compactMode ? 'py-4' : 'py-6'}`}
      style={{ rowGap: 'var(--oc-density-gap, 24px)' }}
    >
      {hiddenCount > 0 && (
        <div ref={topSentinelRef} className="flex justify-center pb-1">
          <button
            type="button"
            onClick={() => setVisibleCount((prev) => Math.min(messages.length, prev + CHAT_WINDOW_STEP))}
            className="oc-liquid-pill oc-specular-tap rounded-full border px-3.5 py-1 text-[11.5px] font-medium text-[#A1A1AA] hover:text-[#E4E4E7] transition-colors"
          >
            Önceki {Math.min(CHAT_WINDOW_STEP, hiddenCount)} mesajı göster ({hiddenCount} gizli)
          </button>
        </div>
      )}

      {visibleMessages.map((msg) =>
        msg.role === 'user' ? (
          <UserMessageRow key={msg.id} msg={msg} showTimestamps={showTimestamps} />
        ) : (
          <AssistantMessageRow
            key={msg.id}
            msg={msg}
            isCopied={copiedMsgId === msg.id}
            onCopy={handleCopyMessage}
            renderTimelineBlock={renderTimelineBlock}
            files={files}
            onOpenFile={onOpenFile}
            onNotifyDownload={onNotifyDownload}
            showTimestamps={showTimestamps}
          />
        )
      )}
    </div>
  );
};
