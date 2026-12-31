import React, { useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Download,
  FileText,
  Globe,
  KeyRound,
  Loader2,
  Play,
  Search,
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
} from '../types/opencode';
import { getModelKey } from '../utils/agentLogic';
import { formatEffortBadge } from '../utils/autoRouter';

interface SessionStreamProps {
  messages: ChatMessage[];
  inspectedSubAgent: SubAgentRun | null;
  onInspectSubAgent: (subAgentId: string) => void;
  onOpenProvidersSettings: (providerId?: string) => void;
  models?: ModelDefinition[];
  onResolveModelSwitch?: (
    requestId: string,
    decision: 'approve' | 'keep' | 'custom',
    customModelKey?: string,
    customEffort?: ReasoningEffort
  ) => void;
  onChangeSubAgentConfig?: (
    subAgentId: string,
    modelKey: string,
    effort: ReasoningEffort
  ) => void;
  compactMode?: boolean;
  showTimestamps?: boolean;
  codeModeTimeline?: boolean;
}

const SimpleMarkdown: React.FC<{ content: string }> = ({ content }) => {
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const parts = content.split(/(```[\s\S]*?```)/g);

  const renderInline = (text: string) => {
    const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    return tokens.map((tok, i) => {
      if (tok.startsWith('**') && tok.endsWith('**')) {
        return (
          <strong key={i} className="font-semibold text-zinc-100">
            {tok.slice(2, -2)}
          </strong>
        );
      }
      if (tok.startsWith('`') && tok.endsWith('`')) {
        return (
          <code
            key={i}
            className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[13px] text-zinc-100"
          >
            {tok.slice(1, -1)}
          </code>
        );
      }
      return <React.Fragment key={i}>{tok}</React.Fragment>;
    });
  };

  return (
    <div className="space-y-3 text-[15px] leading-[1.6] text-zinc-100">
      {parts.map((part, idx) => {
        if (part.startsWith('```') && part.endsWith('```')) {
          const firstNl = part.indexOf('\n');
          const lang = firstNl > 3 ? part.slice(3, firstNl).trim() : '';
          const code = firstNl > -1 ? part.slice(firstNl + 1, -3) : part.slice(3, -3);
          return (
            <div
              key={idx}
              className="my-3 overflow-hidden rounded-xl border"
              style={{ borderColor: '#27272A', backgroundColor: '#111113' }}
            >
              <div
                className="flex items-center justify-between border-b px-3.5 py-2 text-[11.5px] text-zinc-400"
                style={{ borderColor: '#27272A' }}
              >
                <span className="font-mono whitespace-nowrap">{lang || 'code'}</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(code);
                    setCopiedIdx(idx);
                    setTimeout(() => setCopiedIdx(null), 1500);
                  }}
                  className="flex items-center gap-1.5 text-zinc-400 hover:text-zinc-100 transition-colors whitespace-nowrap"
                >
                  {copiedIdx === idx ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedIdx === idx ? 'Kopyalandı' : 'Kopyala'}</span>
                </button>
              </div>
              <pre className="overflow-x-auto p-3.5 font-mono text-[12.5px] leading-relaxed text-zinc-200">
                <code>{code}</code>
              </pre>
            </div>
          );
        }

        const lines = part.split('\n');
        return (
          <div key={idx} className="space-y-2">
            {lines.map((line, lIdx) => {
              const trimmed = line.trim();
              if (!trimmed) return <div key={lIdx} className="h-1" />;
              if (trimmed.startsWith('### ')) {
                return (
                  <h4 key={lIdx} className="pt-2 text-[15.5px] font-semibold text-zinc-100">
                    {renderInline(trimmed.slice(4))}
                  </h4>
                );
              }
              if (trimmed.startsWith('## ')) {
                return (
                  <h3 key={lIdx} className="pt-2 text-[16.5px] font-semibold text-zinc-100">
                    {renderInline(trimmed.slice(3))}
                  </h3>
                );
              }
              if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
                return (
                  <div key={lIdx} className="flex items-start gap-2.5 pl-1">
                    <span className="mt-2.5 h-1 w-1 rounded-full bg-zinc-500 shrink-0" />
                    <div className="min-w-0 flex-1">{renderInline(trimmed.slice(2))}</div>
                  </div>
                );
              }
              return (
                <p key={lIdx} className="break-words">
                  {renderInline(line)}
                </p>
              );
            })}
          </div>
        );
      })}
    </div>
  );
};

const iconForTool = (t: ToolCallItem['toolName']) => {
  if (t === 'search_files' || t === 'grep_code_search') return <Search className="h-3 w-3 text-zinc-400" />;
  if (
    t === 'web_search' ||
    t === 'fetch_webpage' ||
    t === 'deep_web_search' ||
    t === 'context7_docs' ||
    t === 'browser_automate'
  ) {
    return <Globe className="h-3 w-3 text-cyan-400" />;
  }
  if (t.startsWith('mcp_') || t.startsWith('api_') || t.startsWith('hook_')) {
    return <Globe className="h-3 w-3 text-violet-400" />;
  }
  if (t === 'download_github') return <Download className="h-3 w-3 text-emerald-400" />;
  if (t === 'run_terminal') return <Terminal className="h-3 w-3 text-zinc-400" />;
  return <FileText className="h-3 w-3 text-zinc-400" />;
};

type ProcessBlock = Extract<
  TimelineBlock,
  { type: 'thinking' | 'tool_group' | 'subagent_event' | 'task_table' }
>;

function isProcessBlock(block: TimelineBlock): block is ProcessBlock {
  return (
    block.type === 'thinking' ||
    block.type === 'tool_group' ||
    block.type === 'subagent_event' ||
    block.type === 'task_table'
  );
}

const ProcessSummaryPill: React.FC<{
  processBlocks: ProcessBlock[];
  isStreaming?: boolean;
  durationSec?: number;
  statusLabel?: string;
  onInspectSubAgent: (subAgentId: string) => void;
  codeModeTimeline?: boolean;
}> = ({
  processBlocks,
  isStreaming = false,
  durationSec,
  statusLabel,
  onInspectSubAgent,
  codeModeTimeline = true,
}) => {
  const [expanded, setExpanded] = useState(false);

  if (processBlocks.length === 0) return null;

  let stepCount = 0;
  let thinkingSec = 0;
  for (const blk of processBlocks) {
    if (blk.type === 'thinking') {
      stepCount += 1;
      thinkingSec = Math.max(thinkingSec, blk.durationSec || 0);
    } else if (blk.type === 'tool_group') {
      stepCount += Math.max(1, blk.items.length);
    } else if (blk.type === 'subagent_event') {
      stepCount += 1;
    } else if (blk.type === 'task_table') {
      stepCount += blk.rows.length;
    }
  }

  const totalSec = durationSec ?? thinkingSec;
  const labelText = isStreaming
    ? `${statusLabel || 'Çalışıyor'} · ${stepCount} adım${totalSec ? ` · ${totalSec} sn` : ''}`
    : `${stepCount} adım tamamlandı${totalSec ? ` · ${totalSec} sn` : ''}`;

  return (
    <div className="my-1">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="inline-flex max-w-full items-center gap-2 rounded-full border px-3 py-1.5 text-[12px] text-zinc-300 hover:bg-white/[0.06] transition-colors"
        style={{
          borderColor: '#26262A',
          backgroundColor: '#141417',
        }}
      >
        {isStreaming ? (
          <Loader2 className="h-3 w-3 animate-spin text-violet-400 shrink-0" />
        ) : (
          <Zap className="h-3 w-3 text-violet-400 shrink-0" />
        )}
        <span className="truncate tabular-nums">{labelText}</span>
        {expanded ? (
          <ChevronDown className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
        )}
      </button>

      {expanded && (
        <div
          className="mt-2 space-y-2.5 rounded-xl border p-3 text-xs animate-fadeIn"
          style={{ borderColor: '#26262A', backgroundColor: '#111113' }}
        >
          {processBlocks.map((blk) => {
            if (blk.type === 'thinking') {
              return (
                <div key={blk.id} className="space-y-1">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium text-violet-300">
                    <span>Düşünce süreci</span>
                    <span className="font-mono text-zinc-500 tabular-nums">· {blk.durationSec} sn</span>
                  </div>
                  {blk.content && (
                    <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-black/40 p-2.5 font-mono text-[11px] leading-relaxed text-zinc-400">
                      {blk.content}
                    </pre>
                  )}
                </div>
              );
            }

            if (blk.type === 'tool_group') {
              return (
                <div key={blk.id} className="space-y-1.5">
                  <div className="text-[11px] font-medium text-zinc-300">{blk.summaryLabel}</div>
                  {codeModeTimeline && (
                    <div className="space-y-1.5 pl-1">
                      {blk.items.map((item) => (
                        <div key={item.id} className="space-y-1">
                          <div className="flex items-center gap-2 font-mono text-[11px] text-zinc-400">
                            {iconForTool(item.toolName)}
                            <span className="truncate">{item.summaryText}</span>
                          </div>
                          {item.diffPreview && (
                            <pre className="overflow-x-auto rounded-lg bg-black/50 p-2 font-mono text-[10.5px] text-emerald-400">
                              {item.diffPreview}
                            </pre>
                          )}
                          {item.detailOutput && (
                            <pre className="max-h-36 overflow-auto whitespace-pre-wrap rounded-lg bg-black/50 p-2 font-mono text-[10.5px] text-zinc-400">
                              {item.detailOutput}
                            </pre>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            }

            if (blk.type === 'subagent_event') {
              const isStart = blk.eventKind === 'started';
              return (
                <button
                  key={blk.id}
                  type="button"
                  onClick={() => onInspectSubAgent(blk.subAgentId)}
                  className="flex w-full items-center gap-2 rounded-lg bg-white/[0.03] px-2.5 py-2 text-left text-[11.5px] hover:bg-white/[0.06] transition-colors"
                >
                  {isStart ? (
                    <Play className="h-3 w-3 text-amber-400 shrink-0" />
                  ) : (
                    <CheckCircle2 className="h-3 w-3 text-emerald-400 shrink-0" />
                  )}
                  <span className="font-medium text-violet-300 shrink-0">{blk.agentName}:</span>
                  <span className="truncate text-zinc-300">{blk.taskTitle}</span>
                  <ChevronRight className="ml-auto h-3.5 w-3.5 text-zinc-500 shrink-0" />
                </button>
              );
            }

            if (blk.type === 'task_table') {
              return (
                <div key={blk.id} className="space-y-1">
                  {blk.rows.map((row) => (
                    <div
                      key={row.step}
                      className="flex items-center justify-between gap-2 font-mono text-[11px] text-zinc-400"
                    >
                      <span className="truncate">
                        {row.step}. {row.file}
                      </span>
                      <span className="inline-flex items-center gap-1 shrink-0 text-zinc-300">
                        {(row.status === 'writing' || row.status === 'running') && (
                          <Loader2 className="h-3 w-3 animate-spin text-amber-400" />
                        )}
                        {row.status === 'done' && row.statusText !== '✅' && (
                          <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                        )}
                        {(row.status === 'pending_write' || row.status === 'waiting') && (
                          <Clock className="h-3 w-3 text-amber-400/80" />
                        )}
                        {row.status === 'error' && <AlertTriangle className="h-3 w-3 text-rose-400" />}
                        <span>{row.statusText}</span>
                      </span>
                    </div>
                  ))}
                </div>
              );
            }

            return null;
          })}
        </div>
      )}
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

  return (
    <div className="my-2 rounded-2xl border border-violet-500/35 bg-violet-500/10 p-3.5 space-y-2.5 animate-fadeIn">
      <div className="flex flex-wrap items-center gap-1.5 text-[13px] text-zinc-100 leading-snug">
        <span className="font-semibold text-violet-300">Orkestratör Önerisi:</span>
        <span>
          <strong className="text-zinc-100">{block.agentName}</strong> ({block.reason}) →{' '}
          <strong className="text-emerald-300">
            {block.proposedModelName} ({block.proposedEffort})
          </strong>{' '}
          modeline geçilsin mi?
        </span>
      </div>

      {block.status !== 'pending' ? (
        <div className="text-[11.5px] font-medium text-emerald-400">
          {block.status === 'approved'
            ? `✓ Onaylandı: ${block.proposedModelName} (${block.proposedEffort}) ile devam edildi.`
            : block.status === 'custom'
              ? `✓ Özel model seçildi: ${block.selectedModelName || customKey}`
              : `• Mevcut model (${block.currentModelName}) ile devam edildi.`}
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onResolve?.(block.requestId, 'approve')}
              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 transition-colors"
            >
              Onayla
            </button>
            <button
              type="button"
              onClick={() => onResolve?.(block.requestId, 'keep')}
              className="rounded-lg border border-white/15 bg-white/[0.05] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.1] transition-colors"
            >
              Mevcut Modelle Devam Et
            </button>
            <button
              type="button"
              onClick={() => setPickingCustom((v) => !v)}
              className="rounded-lg border border-violet-500/35 bg-violet-500/15 px-3 py-1.5 text-xs font-medium text-violet-200 hover:bg-violet-500/25 transition-colors"
            >
              Farklı Model Seç
            </button>
          </div>

          {pickingCustom && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <select
                value={customKey}
                onChange={(e) => setCustomKey(e.target.value)}
                className="flex-1 min-w-[180px] rounded-lg border border-white/15 bg-zinc-950 px-2.5 py-1.5 text-[11px] font-mono text-zinc-200"
              >
                {models
                  .filter((m) => m.enabled)
                  .slice(0, 60)
                  .map((m) => {
                    const k = getModelKey(m);
                    return (
                      <option key={k} value={k} className="bg-zinc-900">
                        {m.name} ({m.providerName})
                      </option>
                    );
                  })}
              </select>
              <select
                value={customEffort}
                onChange={(e) => setCustomEffort(e.target.value as ReasoningEffort)}
                className="rounded-lg border border-white/15 bg-zinc-950 px-2 py-1.5 text-[11px] text-zinc-200"
              >
                {(['Auto', 'None', 'Low', 'Medium', 'High'] as ReasoningEffort[]).map((ef) => (
                  <option key={ef} value={ef} className="bg-zinc-900">
                    {ef === 'Auto' ? 'Otomatik' : ef}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => onResolve?.(block.requestId, 'custom', customKey, customEffort)}
                className="rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-500"
              >
                Uygula
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const NoticeCard: React.FC<{
  block: Extract<TimelineBlock, { type: 'notice' }>;
  onOpenProvidersSettings: (providerId?: string) => void;
}> = ({ block, onOpenProvidersSettings }) => (
  <div
    className="my-2 rounded-2xl border p-4"
    style={{
      borderColor: block.variant === 'error' ? 'rgba(244,63,94,0.35)' : '#27272A',
      backgroundColor: '#111113',
    }}
  >
    <div className="flex items-start gap-3">
      {block.variant === 'missing_key' ? (
        <KeyRound className="mt-0.5 h-4 w-4 text-amber-400 shrink-0" />
      ) : block.variant === 'info' ? (
        <Bot className="mt-0.5 h-4 w-4 text-violet-400 shrink-0" />
      ) : (
        <AlertTriangle className="mt-0.5 h-4 w-4 text-rose-400 shrink-0" />
      )}
      <div className="flex-1 space-y-2">
        <div className="text-[13.5px] font-medium text-zinc-100">{block.title}</div>
        <p className="whitespace-pre-wrap text-[12.5px] text-zinc-400 leading-relaxed">{block.description}</p>
        {block.variant === 'missing_key' && (
          <button
            type="button"
            onClick={() => onOpenProvidersSettings(block.providerId)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-3 py-1.5 text-xs font-medium text-black hover:bg-white transition-colors"
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span>API Anahtarı Bağla</span>
          </button>
        )}
      </div>
    </div>
  </div>
);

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

function buildModelFooterLabel(params: {
  modelName?: string;
  reasoningEffort?: ReasoningEffort;
  resolvedEffort?: string;
  autoEffortReason?: string;
}): string {
  const name = params.modelName?.trim() || 'Model';
  const isRouted = params.reasoningEffort === 'Auto' && Boolean(params.autoEffortReason);
  const effortTag =
    params.reasoningEffort && params.reasoningEffort !== 'Auto'
      ? params.reasoningEffort
      : params.resolvedEffort && params.resolvedEffort !== 'None'
        ? params.resolvedEffort
        : '';
  const base = isRouted ? `Router → ${name}` : name;
  return effortTag ? `${base} · ${effortTag}` : base;
}

function extractResponseCopyText(blocks: TimelineBlock[], fallbackContent?: string): string {
  const textParts = blocks
    .filter((b): b is Extract<TimelineBlock, { type: 'text' }> => b.type === 'text')
    .map((b) => b.content.trim())
    .filter(Boolean);
  if (textParts.length > 0) return textParts.join('\n\n');
  return (fallbackContent || '').trim();
}

export const SessionStream: React.FC<SessionStreamProps> = ({
  messages,
  inspectedSubAgent,
  onInspectSubAgent,
  onOpenProvidersSettings,
  models = [],
  onResolveModelSwitch,
  onChangeSubAgentConfig,
  compactMode = false,
  codeModeTimeline = true,
}) => {
  const [editingSubAgentCfg, setEditingSubAgentCfg] = useState(false);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);

  const handleCopyMessage = (msgId: string, text: string) => {
    if (!text) return;
    copyTextSafely(text);
    setCopiedMsgId(msgId);
    setTimeout(() => {
      setCopiedMsgId((prev) => (prev === msgId ? null : prev));
    }, 2000);
  };

  if (inspectedSubAgent) {
    const subKey = `${inspectedSubAgent.providerId}::${inspectedSubAgent.modelId}`;
    const subProcessBlocks = inspectedSubAgent.blocks.filter(isProcessBlock);
    const subContentBlocks = inspectedSubAgent.blocks.filter((b) => !isProcessBlock(b));
    const subCopyText = extractResponseCopyText(subContentBlocks, inspectedSubAgent.summaryText);
    const subFooterLabel = buildModelFooterLabel({
      modelName: inspectedSubAgent.modelName,
      reasoningEffort: inspectedSubAgent.reasoningEffort,
      resolvedEffort: inspectedSubAgent.resolvedEffort,
      autoEffortReason: inspectedSubAgent.autoRouterReason,
    });

    return (
      <div className="w-full max-w-[780px] mx-auto px-4 py-6 space-y-4">
        <div
          className="rounded-2xl border px-3.5 py-2.5 text-xs text-zinc-300 space-y-2"
          style={{ borderColor: '#27272A', backgroundColor: '#111113' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Bot className="h-4 w-4 text-violet-400 shrink-0" />
              <span className="font-semibold text-zinc-100">{inspectedSubAgent.agentName}</span>
              <span className="text-zinc-500">·</span>
              <span className="truncate text-zinc-400">{inspectedSubAgent.taskTitle}</span>
            </div>
            <button
              type="button"
              onClick={() => setEditingSubAgentCfg((v) => !v)}
              className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] font-mono text-zinc-200 hover:bg-white/[0.08] shrink-0"
              title="Alt ajan model ve efor seviyesini değiştir"
            >
              <span>{inspectedSubAgent.modelName}</span>
              <span className="text-violet-300">
                {formatEffortBadge(inspectedSubAgent.reasoningEffort || 'Auto', inspectedSubAgent.resolvedEffort)}
              </span>
            </button>
          </div>

          {editingSubAgentCfg && onChangeSubAgentConfig && (
            <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-2">
              <select
                value={subKey}
                onChange={(e) =>
                  onChangeSubAgentConfig(
                    inspectedSubAgent.id,
                    e.target.value,
                    inspectedSubAgent.reasoningEffort || 'Auto'
                  )
                }
                className="flex-1 min-w-[180px] rounded-lg border border-white/10 bg-zinc-950 px-2 py-1 text-[11px] font-mono text-zinc-200"
              >
                {models
                  .filter((m) => m.enabled)
                  .slice(0, 60)
                  .map((m) => {
                    const k = getModelKey(m);
                    return (
                      <option key={k} value={k} className="bg-zinc-900">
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
                className="rounded-lg border border-white/10 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-200"
              >
                {(['Auto', 'None', 'Low', 'Medium', 'High'] as ReasoningEffort[]).map((ef) => (
                  <option key={ef} value={ef} className="bg-zinc-900">
                    {ef === 'Auto' ? 'Otomatik' : ef}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="space-y-3">
          {subProcessBlocks.length > 0 && (
            <ProcessSummaryPill
              processBlocks={subProcessBlocks}
              isStreaming={inspectedSubAgent.status === 'running'}
              durationSec={inspectedSubAgent.durationSec}
              onInspectSubAgent={onInspectSubAgent}
              codeModeTimeline={codeModeTimeline}
            />
          )}
          {subContentBlocks.map((blk) => {
            if (blk.type === 'text') return <SimpleMarkdown key={blk.id} content={blk.content} />;
            if (blk.type === 'notice') {
              return <NoticeCard key={blk.id} block={blk} onOpenProvidersSettings={onOpenProvidersSettings} />;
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
            return null;
          })}

          {inspectedSubAgent.status !== 'running' && (
            <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2 text-[12px]" style={{ color: '#71717A' }}>
              <span className="truncate font-mono">{subFooterLabel}</span>
              {subCopyText && (
                <button
                  type="button"
                  onClick={() => handleCopyMessage(inspectedSubAgent.id, subCopyText)}
                  className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11.5px] font-medium transition-colors hover:bg-white/[0.06] shrink-0 whitespace-nowrap"
                  style={{ color: copiedMsgId === inspectedSubAgent.id ? '#34D399' : '#A1A1AA' }}
                >
                  {copiedMsgId === inspectedSubAgent.id ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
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

  return (
    <div className={`w-full max-w-[780px] mx-auto px-4 ${compactMode ? 'py-4 space-y-4' : 'py-6 space-y-6'}`}>
      {messages.map((msg) => {
        if (msg.role === 'user') {
          return (
            <div key={msg.id} className="flex justify-end">
              <div
                className="max-w-[82%] px-4 py-2.5 text-[15px] leading-[1.55] text-zinc-100"
                style={{
                  backgroundColor: 'var(--oc-user-bubble)',
                  borderRadius: '18px 18px 4px 18px',
                }}
              >
                {msg.attachments && msg.attachments.length > 0 && (
                  <div className="mb-1.5 flex flex-wrap gap-1.5">
                    {msg.attachments.map((att) => (
                      <span
                        key={att.id}
                        className="rounded-md bg-black/25 px-2 py-0.5 font-mono text-[11px] text-zinc-300"
                      >
                        @{att.name}
                      </span>
                    ))}
                  </div>
                )}
                <div className="whitespace-pre-wrap break-words">{msg.content}</div>
              </div>
            </div>
          );
        }

        const blocks = msg.blocks ?? [];
        const processBlocks = blocks.filter(isProcessBlock);
        const contentBlocks = blocks.filter((b) => !isProcessBlock(b));
        const copyableText = extractResponseCopyText(contentBlocks, msg.content);
        const hasNoticeOnly =
          contentBlocks.length > 0 &&
          contentBlocks.every((b) => b.type === 'notice') &&
          !msg.content?.trim();
        const showFooter = !msg.isStreaming && !hasNoticeOnly && (Boolean(copyableText) || Boolean(msg.modelName));
        const footerLabel = buildModelFooterLabel({
          modelName: msg.modelName,
          reasoningEffort: msg.reasoningEffort,
          resolvedEffort: msg.resolvedEffort,
          autoEffortReason: msg.autoEffortReason,
        });

        return (
          <div key={msg.id} className="space-y-3 animate-fadeIn">
            {msg.isStreaming && processBlocks.length === 0 && contentBlocks.length === 0 && (
              <div className="inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[12px] text-zinc-300" style={{ borderColor: '#26262A', backgroundColor: '#141417' }}>
                <Loader2 className="h-3 w-3 animate-spin text-violet-400" />
                <span>{msg.statusLabel || 'Düşünülüyor...'}</span>
              </div>
            )}

            {processBlocks.length > 0 && (
              <ProcessSummaryPill
                processBlocks={processBlocks}
                isStreaming={msg.isStreaming}
                durationSec={msg.durationSec}
                statusLabel={msg.statusLabel}
                onInspectSubAgent={onInspectSubAgent}
                codeModeTimeline={codeModeTimeline}
              />
            )}

            {contentBlocks.map((blk) => {
              if (blk.type === 'text') return <SimpleMarkdown key={blk.id} content={blk.content} />;
              if (blk.type === 'notice') {
                return <NoticeCard key={blk.id} block={blk} onOpenProvidersSettings={onOpenProvidersSettings} />;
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
              return null;
            })}

            {!msg.isStreaming && msg.content && contentBlocks.length === 0 && (
              <SimpleMarkdown content={msg.content} />
            )}

            {showFooter && (
              <div
                className="flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2 text-[12px]"
                style={{ color: '#71717A' }}
              >
                <span className="truncate font-mono">{footerLabel}</span>
                {copyableText && (
                  <button
                    type="button"
                    onClick={() => handleCopyMessage(msg.id, copyableText)}
                    className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11.5px] font-medium transition-colors hover:bg-white/[0.06] shrink-0 whitespace-nowrap"
                    style={{ color: copiedMsgId === msg.id ? '#34D399' : '#A1A1AA' }}
                  >
                    {copiedMsgId === msg.id ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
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
      })}
    </div>
  );
};
