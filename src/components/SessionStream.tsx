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
  FileText,
  Globe,
  KeyRound,
  Loader2,
  Play,
  Search,
  Sparkles,
  Terminal,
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
            className="rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-[12.5px] text-zinc-200"
          >
            {tok.slice(1, -1)}
          </code>
        );
      }
      return <React.Fragment key={i}>{tok}</React.Fragment>;
    });
  };

  return (
    <div className="space-y-2.5 text-[14px] leading-relaxed text-zinc-200">
      {parts.map((part, idx) => {
        if (part.startsWith('```') && part.endsWith('```')) {
          const firstNl = part.indexOf('\n');
          const lang = firstNl > 3 ? part.slice(3, firstNl).trim() : '';
          const code = firstNl > -1 ? part.slice(firstNl + 1, -3) : part.slice(3, -3);
          return (
            <div
              key={idx}
              className="overflow-hidden rounded-lg border"
              style={{ borderColor: 'var(--oc-border)', backgroundColor: 'var(--oc-bg-code)' }}
            >
              <div
                className="flex items-center justify-between border-b px-3 py-1.5 text-[11px] text-zinc-500"
                style={{ borderColor: 'var(--oc-border)' }}
              >
                <span className="font-mono">{lang || 'code'}</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(code);
                    setCopiedIdx(idx);
                    setTimeout(() => setCopiedIdx(null), 1500);
                  }}
                  className="flex items-center gap-1 text-zinc-400 hover:text-zinc-200"
                >
                  {copiedIdx === idx ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                  <span>{copiedIdx === idx ? 'Kopyalandı' : 'Kopyala'}</span>
                </button>
              </div>
              <pre className="overflow-x-auto p-3 font-mono text-[12.5px] leading-relaxed text-zinc-200">
                <code>{code}</code>
              </pre>
            </div>
          );
        }

        const lines = part.split('\n');
        return (
          <div key={idx} className="space-y-1.5">
            {lines.map((line, lIdx) => {
              const trimmed = line.trim();
              if (!trimmed) return <div key={lIdx} className="h-1" />;
              if (trimmed.startsWith('### ')) {
                return (
                  <h4 key={lIdx} className="pt-2 text-[14.5px] font-semibold text-zinc-100">
                    {renderInline(trimmed.slice(4))}
                  </h4>
                );
              }
              if (trimmed.startsWith('## ')) {
                return (
                  <h3 key={lIdx} className="pt-2 text-[15.5px] font-semibold text-zinc-100">
                    {renderInline(trimmed.slice(3))}
                  </h3>
                );
              }
              if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
                return (
                  <div key={lIdx} className="flex items-start gap-2 pl-1">
                    <span className="mt-2 h-1 w-1 rounded-full bg-zinc-500 shrink-0" />
                    <div>{renderInline(trimmed.slice(2))}</div>
                  </div>
                );
              }
              return <p key={lIdx}>{renderInline(line)}</p>;
            })}
          </div>
        );
      })}
    </div>
  );
};

const ThinkingAccordion: React.FC<{
  content: string;
  durationSec: number;
  isStreaming?: boolean;
}> = ({ content, durationSec, isStreaming }) => {
  // null = follow isStreaming state (open while thinking, collapsed when finished)
  const [userToggled, setUserToggled] = useState<boolean | null>(null);

  // Auto-collapse when done streaming unless user explicitly toggled it open
  const isExpanded = userToggled !== null ? userToggled : Boolean(isStreaming);

  return (
    <div className="my-1.5 animate-fadeIn">
      <button
        type="button"
        onClick={() => setUserToggled((prev) => (prev !== null ? !prev : !isExpanded))}
        aria-expanded={isExpanded}
        className="group flex items-center gap-2 rounded-md px-2 py-1 text-[12px] text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200 transition-colors"
      >
        {isStreaming ? (
          <>
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-violet-400 opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-violet-500" />
            </span>
            <span className="font-medium text-violet-300">Düşünülüyor...</span>
            <span className="font-mono text-[11px] text-zinc-500 tabular-nums">{durationSec} sn</span>
          </>
        ) : (
          <>
            {isExpanded ? (
              <ChevronDown className="h-3.5 w-3.5 text-zinc-400 transition-transform duration-200" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-zinc-500 group-hover:text-zinc-300 transition-transform duration-200" />
            )}
            <span className="font-medium text-zinc-300">Düşünce süreci</span>
            <span className="font-mono text-[11px] text-zinc-500 tabular-nums">· {durationSec} sn</span>
            <span className="text-[10px] text-zinc-500">({isExpanded ? 'gizlemek için tıkla' : 'açmak için tıkla'})</span>
          </>
        )}
      </button>

      {isExpanded && content && (
        <div
          className="mt-1.5 ml-2 border-l-2 border-violet-500/40 pl-3 py-1.5 font-mono text-[11.5px] leading-relaxed text-zinc-400 whitespace-pre-wrap animate-fadeIn"
          style={{
            backgroundColor: 'var(--oc-bg-subtle)',
            borderRadius: '0 8px 8px 0',
          }}
        >
          {content}
        </div>
      )}
    </div>
  );
};

const ToolBadgeGroup: React.FC<{ summaryLabel: string; items: ToolCallItem[] }> = ({
  summaryLabel,
  items,
}) => {
  const [expanded, setExpanded] = useState(false);
  const singleEdit = items.length === 1 && (items[0].toolName === 'write_file' || items[0].toolName === 'apply_diff');
  const firstEdit = singleEdit ? items[0] : null;

  const iconForTool = (t: ToolCallItem['toolName']) => {
    if (t === 'search_files') return <Search className="h-3 w-3 text-zinc-400" />;
    if (t === 'web_search' || t === 'fetch_webpage') return <Globe className="h-3 w-3 text-cyan-400" />;
    if (t === 'run_terminal') return <Terminal className="h-3 w-3 text-zinc-400" />;
    return <FileText className="h-3 w-3 text-zinc-400" />;
  };

  return (
    <div className="my-1">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="inline-flex items-center gap-2 rounded-md px-1.5 py-1 text-[12.5px] text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200 transition-colors"
      >
        {expanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        {firstEdit ? (
          <span className="flex items-center gap-1.5 font-mono text-[12px]">
            <span className="text-zinc-400">Düzenlendi</span>
            <span className="text-zinc-200">{firstEdit.filePath}</span>
            <span className="text-emerald-400 tabular-nums">+{firstEdit.additions ?? 0}</span>
            <span className="text-rose-400 tabular-nums">-{firstEdit.deletions ?? 0}</span>
          </span>
        ) : (
          <span>{summaryLabel}</span>
        )}
      </button>

      {expanded && (
        <div
          className="mt-1.5 space-y-2 rounded-lg border p-3 text-xs"
          style={{ borderColor: 'var(--oc-border)', backgroundColor: 'var(--oc-bg-subtle)' }}
        >
          {items.map((item) => (
            <div key={item.id} className="space-y-1">
              <div className="flex items-center gap-2 text-zinc-300 font-mono text-[11.5px]">
                {iconForTool(item.toolName)}
                <span>{item.summaryText}</span>
              </div>
              {item.diffPreview && (
                <pre
                  className="overflow-x-auto rounded border p-2 font-mono text-[11px] text-emerald-400"
                  style={{ borderColor: 'var(--oc-border)', backgroundColor: 'var(--oc-bg-code)' }}
                >
                  {item.diffPreview}
                </pre>
              )}
              {item.detailOutput && (
                <pre
                  className="max-h-40 overflow-auto rounded border p-2 font-mono text-[11px] text-zinc-400 whitespace-pre-wrap"
                  style={{ borderColor: 'var(--oc-border)', backgroundColor: 'var(--oc-bg-code)' }}
                >
                  {item.detailOutput}
                </pre>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

const TimelineBlockRenderer: React.FC<{
  block: TimelineBlock;
  onInspectSubAgent: (subAgentId: string) => void;
  onOpenProvidersSettings: (providerId?: string) => void;
  models?: ModelDefinition[];
  onResolveModelSwitch?: SessionStreamProps['onResolveModelSwitch'];
}> = ({ block, onInspectSubAgent, onOpenProvidersSettings, models = [], onResolveModelSwitch }) => {
  switch (block.type) {
    case 'thinking':
      return (
        <ThinkingAccordion
          content={block.content}
          durationSec={block.durationSec}
          isStreaming={block.isStreaming}
        />
      );
    case 'text':
      return <SimpleMarkdown content={block.content} />;
    case 'tool_group':
      return <ToolBadgeGroup summaryLabel={block.summaryLabel} items={block.items} />;
    case 'subagent_event': {
      const isStart = block.eventKind === 'started';
      return (
        <button
          type="button"
          onClick={() => onInspectSubAgent(block.subAgentId)}
          className="my-1.5 flex w-full items-center gap-2.5 rounded-lg border px-3 py-2 text-left text-[13px] hover:bg-white/[0.04] transition-colors"
          style={{
            borderColor: 'var(--oc-border)',
            backgroundColor: 'var(--oc-bg-subtle)',
          }}
        >
          {isStart ? (
            <Play className="h-3.5 w-3.5 text-amber-400 shrink-0" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
          )}
          <span className="font-semibold text-zinc-200 shrink-0">
            {isStart ? 'Başlatıldı' : 'Tamamlandı'}
          </span>
          <span className="font-medium text-violet-300 shrink-0">{block.agentName}:</span>
          <span className="truncate text-zinc-400">{block.taskTitle}</span>
          <ChevronRight className="ml-auto h-3.5 w-3.5 text-zinc-500 shrink-0" />
        </button>
      );
    }
    case 'task_table':
      return (
        <div
          className="my-2 overflow-hidden rounded-lg border"
          style={{ borderColor: 'var(--oc-border)', backgroundColor: 'var(--oc-bg-subtle)' }}
        >
          <table className="w-full text-left text-[12.5px]">
            <thead>
              <tr className="border-b text-zinc-500" style={{ borderColor: 'var(--oc-border)' }}>
                <th className="w-16 px-3 py-2 font-medium">Adım</th>
                <th className="px-3 py-2 font-medium">Dosya</th>
                <th className="px-3 py-2 font-medium">Durum</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {block.rows.map((row) => (
                <tr key={row.step} className="hover:bg-white/[0.02]">
                  <td className="px-3 py-2 font-mono tabular-nums text-zinc-400">{row.step}</td>
                  <td className="px-3 py-2 font-mono text-zinc-200">{row.file}</td>
                  <td className="px-3 py-2">
                    <span className="inline-flex items-center gap-1.5 text-zinc-300">
                      {row.status === 'done' && row.statusText !== '✅' && (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                      )}
                      {(row.status === 'writing' || row.status === 'running') && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
                      )}
                      {(row.status === 'pending_write' || row.status === 'waiting') && (
                        <Clock className="h-3.5 w-3.5 text-amber-400/80" />
                      )}
                      {row.status === 'error' && <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />}
                      <span>{row.statusText}</span>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'notice':
      return (
        <div
          className="my-2 rounded-xl border p-4"
          style={{
            borderColor: block.variant === 'error' ? 'rgba(244,63,94,0.35)' : 'var(--oc-border-strong)',
            backgroundColor: 'var(--oc-bg-elevated)',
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
    case 'model_switch_request':
      return (
        <ModelSwitchApprovalCard
          block={block}
          models={models}
          onResolve={onResolveModelSwitch}
        />
      );
  }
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
    <div className="my-2 rounded-xl border border-violet-500/35 bg-violet-500/10 p-3.5 space-y-2.5 animate-fadeIn">
      <div className="flex flex-wrap items-center gap-1.5 text-[12.5px] text-zinc-100 leading-snug">
        <span>🔄</span>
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
        <div className="text-[11px] font-medium text-emerald-400">
          {block.status === 'approved'
            ? `✓ Onaylandı: ${block.proposedModelName} (${block.proposedEffort}) ile devam edildi.`
            : block.status === 'custom'
              ? `✓ Özel model seçildi: ${block.selectedModelName || customKey}`
              : `• Mevcut model (${block.currentModelName}) ile devam edildi.`}
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onResolve?.(block.requestId, 'approve')}
              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11.5px] font-semibold text-white hover:bg-emerald-500 transition-colors"
            >
              Onayla
            </button>
            <button
              type="button"
              onClick={() => onResolve?.(block.requestId, 'keep')}
              className="rounded-lg border border-white/15 bg-white/[0.05] px-3 py-1.5 text-[11.5px] font-medium text-zinc-200 hover:bg-white/[0.1] transition-colors"
            >
              Mevcut Modelle Devam Et
            </button>
            <button
              type="button"
              onClick={() => setPickingCustom((v) => !v)}
              className="rounded-lg border border-violet-500/35 bg-violet-500/15 px-3 py-1.5 text-[11.5px] font-medium text-violet-200 hover:bg-violet-500/25 transition-colors"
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
                    {ef === 'Auto' ? '⚡ Otomatik' : ef}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => onResolve?.(block.requestId, 'custom', customKey, customEffort)}
                className="rounded-lg bg-violet-600 px-3 py-1.5 text-[11.5px] font-semibold text-white hover:bg-violet-500"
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

export const SessionStream: React.FC<SessionStreamProps> = ({
  messages,
  inspectedSubAgent,
  onInspectSubAgent,
  onOpenProvidersSettings,
  models = [],
  onResolveModelSwitch,
  onChangeSubAgentConfig,
  compactMode = false,
  showTimestamps = true,
}) => {
  const [editingSubAgentCfg, setEditingSubAgentCfg] = useState(false);
  const formatTime = (ts: number) =>
    new Date(ts).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });

  if (inspectedSubAgent) {
    const subKey = `${inspectedSubAgent.providerId}::${inspectedSubAgent.modelId}`;
    return (
      <div className="w-full max-w-[840px] mx-auto px-4 py-6 space-y-4">
        <div
          className="rounded-xl border px-3.5 py-2.5 text-xs text-zinc-300 space-y-2"
          style={{ borderColor: 'var(--oc-border)', backgroundColor: 'var(--oc-bg-elevated)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Bot className="h-4 w-4 text-violet-400 shrink-0" />
              <span className="font-semibold text-zinc-100">{inspectedSubAgent.agentName}</span>
              {inspectedSubAgent.permissionBadge && (
                <span className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[10px] font-medium text-zinc-300 shrink-0">
                  {inspectedSubAgent.permissionBadge}
                </span>
              )}
              <span className="text-zinc-500">·</span>
              <span className="truncate">{inspectedSubAgent.taskTitle}</span>
            </div>
            <button
              type="button"
              onClick={() => setEditingSubAgentCfg((v) => !v)}
              className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] font-mono text-zinc-200 hover:bg-white/[0.08] shrink-0"
              title="Alt ajan model ve efor seviyesini değiştir"
            >
              <span>{inspectedSubAgent.modelName}</span>
              <span className="text-violet-300">
                🧠 {formatEffortBadge(inspectedSubAgent.reasoningEffort || 'Auto', inspectedSubAgent.resolvedEffort)}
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
                    {ef === 'Auto' ? '⚡ Otomatik' : ef}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="space-y-3">
          {inspectedSubAgent.blocks.map((blk) => (
            <TimelineBlockRenderer
              key={blk.id}
              block={blk}
              onInspectSubAgent={onInspectSubAgent}
              onOpenProvidersSettings={onOpenProvidersSettings}
              models={models}
              onResolveModelSwitch={onResolveModelSwitch}
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className={`w-full max-w-[840px] mx-auto px-4 ${compactMode ? 'py-3 space-y-3' : 'py-6 space-y-6'}`}>
      {messages.map((msg) => {
        if (msg.role === 'user') {
          return (
            <div key={msg.id} className="flex flex-col items-end gap-1">
              <div
                className="max-w-[85%] rounded-xl border px-4 py-2.5 text-[14px] leading-relaxed text-zinc-100"
                style={{
                  backgroundColor: 'var(--oc-bg-elevated)',
                  borderColor: 'var(--oc-border-strong)',
                }}
              >
                {msg.attachments && msg.attachments.length > 0 && (
                  <div className="mb-1.5 flex flex-wrap gap-1.5">
                    {msg.attachments.map((att) => (
                      <span
                        key={att.id}
                        className="rounded bg-white/[0.06] px-2 py-0.5 font-mono text-[11px] text-zinc-300"
                      >
                        @{att.name}
                      </span>
                    ))}
                  </div>
                )}
                <div className="whitespace-pre-wrap">{msg.content}</div>
              </div>
              {showTimestamps && (
                <span className="px-1 font-mono text-[10.5px] text-zinc-500">{formatTime(msg.createdAt)}</span>
              )}
            </div>
          );
        }

        const blocks = msg.blocks ?? [];
        return (
          <div key={msg.id} className="space-y-2.5 animate-fadeIn">
            {/* Clear model badge so user knows with 100% certainty which model generated the response */}
            {(msg.modelName || msg.providerName) && (
              <div className="flex items-center gap-2 pb-0.5">
                <div
                  className="inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11.5px] font-medium"
                  style={{
                    backgroundColor: 'var(--oc-bg-elevated)',
                    borderColor: 'var(--oc-border-strong)',
                  }}
                >
                  <Sparkles className="h-3 w-3 text-violet-400 shrink-0" />
                  <span className="text-zinc-200">{msg.modelName || 'Model'}</span>
                  {msg.providerName && (
                    <span className="text-zinc-500 font-normal">({msg.providerName})</span>
                  )}
                  {msg.reasoningEffort && (
                    <span className="rounded bg-violet-500/15 px-1.5 py-0.2 text-[10px] text-violet-300 font-mono">
                      🧠 Efor: {formatEffortBadge(msg.reasoningEffort, msg.resolvedEffort)}
                    </span>
                  )}
                </div>
              </div>
            )}

            {msg.isStreaming && blocks.length === 0 && (
              <div className="flex items-center gap-2 text-[13px] text-zinc-400">
                <span className="h-2 w-2 rounded-full bg-zinc-300 animate-pulse-dot" />
                <span>{msg.statusLabel || 'Çalışıyor...'}</span>
              </div>
            )}

            {blocks.map((blk) => (
              <TimelineBlockRenderer
                key={blk.id}
                block={blk}
                onInspectSubAgent={onInspectSubAgent}
                onOpenProvidersSettings={onOpenProvidersSettings}
                models={models}
                onResolveModelSwitch={onResolveModelSwitch}
              />
            ))}

            {!msg.isStreaming && msg.content && blocks.length === 0 && (
              <SimpleMarkdown content={msg.content} />
            )}

            {msg.isStreaming && blocks.length > 0 && (
              <div className="pt-1 flex items-center gap-2 text-[12px] text-zinc-500">
                <Loader2 className="h-3 w-3 animate-spin" />
                <span>{msg.statusLabel || 'Çalışıyor'}</span>
              </div>
            )}

            {!msg.isStreaming && (msg.modelName || showTimestamps) && (
              <div className="pt-0.5 flex items-center gap-1.5 font-mono text-[11px] text-zinc-500">
                {msg.providerName && <span>{msg.providerName}</span>}
                {msg.providerName && msg.modelName && <span aria-hidden="true">·</span>}
                {msg.modelName && <span>{msg.modelName}</span>}
                {showTimestamps && msg.modelName && <span aria-hidden="true">·</span>}
                {showTimestamps && <span>{formatTime(msg.createdAt)}</span>}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
