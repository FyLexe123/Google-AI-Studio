import {
  AppPreferences,
  ChatSession,
  InstalledIntegration,
  ModelDefinition,
  VirtualFile,
} from '../types/opencode';
import { BUILTIN_SKILLS } from '../data/skillsCatalog';

export interface ContextCategoryItem {
  id: string;
  group: 'session' | 'setup';
  label: string;
  tokens: number;
  pctOfUsed: number;
  color: string;
  badgeText?: string;
}

export interface ContextTurnBar {
  turnIndex: number;
  label: string;
  addedTokens: number;
  cumulativeTokens: number;
  cachedTokens: number;
  modelName?: string;
}

export interface ContextBreakdown {
  modelName: string;
  providerName: string;
  modelMaxTokens: number;
  usedTokens: number;
  remainingTokens: number;
  usagePercent: number;
  cacheHitPercent: number | null;
  sessionTotalTokens: number;
  setupTotalTokens: number;
  codeModeTokens: number;
  messagesTokens: number;
  skillsTokens: number;
  toolCatalogTokens: number;
  mcpTokens: number;
  systemTokens: number;
  unattributedTokens: number;
  codeModeInputRatio: number;
  peakAddedTokens: number;
  sessionItems: ContextCategoryItem[];
  setupItems: ContextCategoryItem[];
  turns: ContextTurnBar[];
  rawSnapshot: Record<string, unknown>;
}

/**
 * Lightweight token estimator (~3.7 chars per token for Turkish/code mix).
 */
export function estimateTokens(text?: string | null): number {
  if (!text) return 0;
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return Math.max(1, Math.ceil(trimmed.length / 3.7));
}

export function computeContextBreakdown(params: {
  session: ChatSession | null;
  selectedModel: ModelDefinition | null;
  files: VirtualFile[];
  integrations: InstalledIntegration[];
  enabledExtensions?: AppPreferences['extensions'];
  projectMemoryMarkdown?: string;
  codeModeEnabled?: boolean;
}): ContextBreakdown {
  const {
    session,
    selectedModel,
    files,
    integrations,
    enabledExtensions,
    projectMemoryMarkdown = '',
    codeModeEnabled = true,
  } = params;

  const modelMaxTokens =
    selectedModel?.contextWindow && selectedModel.contextWindow > 0
      ? selectedModel.contextWindow
      : 128000;

  let codeModeTokens = 0;
  let codeModeInputTokens = 0;
  let messagesTokens = 0;
  let unattributedTokens = 0;

  const allMessages = session?.messages ?? [];
  const compactIdx =
    typeof session?.compactedBeforeIndex === 'number' && session.compactedBeforeIndex > 0
      ? Math.min(session.compactedBeforeIndex, allMessages.length)
      : 0;
  const messages = compactIdx > 0 ? allMessages.slice(compactIdx) : allMessages;
  const turns: ContextTurnBar[] = [];
  let runningCumulative = 0;

  // Include active compacted summary anchor when session was compacted
  if (compactIdx > 0 && session?.compactedSummary) {
    const summaryTokens = estimateTokens(session.compactedSummary);
    messagesTokens += summaryTokens;
    runningCumulative += summaryTokens;
    turns.push({
      turnIndex: 1,
      label: '#Özet',
      addedTokens: summaryTokens,
      cumulativeTokens: summaryTokens,
      cachedTokens: Math.round(summaryTokens * 0.7),
      modelName: selectedModel?.name,
    });
  }

  // Compute setup & rules tokens dynamically from REAL workspace state
  const skillsTokens = BUILTIN_SKILLS.reduce(
    (sum, sk) => sum + estimateTokens(`${sk.name}: ${sk.description}\n${sk.promptSnippet}`),
    0
  );

  // Tool catalog overhead depends on actually enabled extensions & Code Mode
  let activeToolCount = 3; // listUsbDevices, sendUsbCommand, readUsbSerial / base
  if (enabledExtensions?.filesystem !== false) activeToolCount += 6;
  if (enabledExtensions?.terminal !== false) activeToolCount += 1;
  if (enabledExtensions?.subagents !== false) activeToolCount += 1;
  if (enabledExtensions?.github_download === true) activeToolCount += 1;
  if (codeModeEnabled) activeToolCount += 1; // code_mode_batch
  const connectedIntegrations = integrations.filter((i) => i.connected);
  const integrationToolCount = connectedIntegrations.reduce(
    (sum, i) => sum + (i.tools?.length || 0),
    0
  );
  // Each JSON tool schema consumes roughly ~110 tokens (or ~240 bytes equivalent)
  const toolCatalogTokens = (activeToolCount + integrationToolCount) * 95;

  const mcpTokens = connectedIntegrations.reduce((sum, i) => {
    const toolText = (i.tools || []).map((t) => `${t.name} ${t.description}`).join(' ');
    return sum + estimateTokens(`${i.name} ${i.description} ${toolText}`);
  }, 0);

  const fileListText = files.map((f) => f.path).join(', ');
  const baseSystemText = `OpenCode Desktop IDE kıdemli yazılım mühendisi ajanı. Dosyalar: ${fileListText}.`;
  const systemTokens =
    estimateTokens(baseSystemText) +
    (connectedIntegrations.some((i) => i.id === 'agent_memory')
      ? estimateTokens(projectMemoryMarkdown)
      : 0);

  const setupTotalTokens = skillsTokens + toolCatalogTokens + mcpTokens + systemTokens;

  // Walk active post-compaction messages and compute per-turn & per-category token counts
  let turnNumber = turns.length;
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];
    if (
      msg.role === 'assistant' &&
      msg.blocks?.some((b) => b.type === 'context_compaction') &&
      msg.blocks.every((b) => b.type === 'context_compaction')
    ) {
      continue;
    }

    let turnCode = 0;
    let turnCodeInput = 0;
    let turnMsg = 0;
    let turnUnattributed = 0;

    if (msg.role === 'user') {
      turnMsg += estimateTokens(msg.content);
      if (msg.attachments && msg.attachments.length > 0) {
        for (const att of msg.attachments) {
          turnUnattributed += att.content
            ? estimateTokens(att.content.slice(0, 6000))
            : estimateTokens(att.name) + 60;
        }
      }
      // Look ahead if the next message is an assistant reply to form a single turn bar
      const nextMsg = messages[i + 1];
      if (nextMsg && nextMsg.role === 'assistant') {
        const blocks = nextMsg.blocks ?? [];
        if (blocks.length > 0) {
          for (const blk of blocks) {
            if (blk.type === 'text') {
              turnMsg += estimateTokens(blk.content);
            } else if (blk.type === 'thinking') {
              turnMsg += estimateTokens(blk.content);
            } else if (blk.type === 'tool_group') {
              for (const it of blk.items) {
                const inTok = estimateTokens(it.detailInput || it.filePath || '');
                const outTok = estimateTokens(it.detailOutput || it.diffPreview || it.summaryText || '');
                turnCode += inTok + outTok;
                turnCodeInput += inTok;
              }
            } else if (blk.type === 'shell_command') {
              const inTok = estimateTokens(blk.command);
              const outTok = estimateTokens(blk.output);
              turnCode += inTok + outTok;
              turnCodeInput += inTok;
            } else if (blk.type === 'task_table') {
              turnUnattributed += estimateTokens(
                blk.rows.map((r) => `${r.step} ${r.file} ${r.statusText}`).join('\n')
              );
            } else if (blk.type === 'notice') {
              turnUnattributed += estimateTokens(`${blk.title} ${blk.description}`);
            }
          }
        } else {
          turnMsg += estimateTokens(nextMsg.content);
        }

        // Sub-agents overhead
        if (nextMsg.subAgents && nextMsg.subAgents.length > 0) {
          for (const sub of nextMsg.subAgents) {
            turnUnattributed += estimateTokens(`${sub.agentName} ${sub.taskTitle} ${sub.summaryText || ''}`);
          }
        }
        i += 1; // consumed assistant pair
      }

      turnNumber += 1;
      const addedTokens = turnCode + turnMsg + turnUnattributed;
      const cachedTokens =
        turnNumber === 1 ? Math.round(setupTotalTokens * 0.4) : setupTotalTokens + runningCumulative;
      runningCumulative += addedTokens;

      codeModeTokens += turnCode;
      codeModeInputTokens += turnCodeInput;
      messagesTokens += turnMsg;
      unattributedTokens += turnUnattributed;

      turns.push({
        turnIndex: turnNumber,
        label: `#${turnNumber}`,
        addedTokens,
        cumulativeTokens: setupTotalTokens + runningCumulative,
        cachedTokens: Math.min(setupTotalTokens + runningCumulative, cachedTokens),
        modelName: nextMsg?.modelName || selectedModel?.name,
      });
    } else {
      // Standalone assistant message
      const standalone = estimateTokens(msg.content);
      messagesTokens += standalone;
      turnNumber += 1;
      runningCumulative += standalone;
      turns.push({
        turnIndex: turnNumber,
        label: `#${turnNumber}`,
        addedTokens: standalone,
        cumulativeTokens: setupTotalTokens + runningCumulative,
        cachedTokens: setupTotalTokens,
        modelName: msg.modelName || selectedModel?.name,
      });
    }
  }

  const sessionTotalTokens = codeModeTokens + messagesTokens;
  const rawUsedTokens = sessionTotalTokens + setupTotalTokens + unattributedTokens;
  const usedTokens = Math.min(modelMaxTokens, rawUsedTokens);
  const remainingTokens = Math.max(0, modelMaxTokens - usedTokens);
  const usagePercent =
    modelMaxTokens > 0 ? Number(((rawUsedTokens / modelMaxTokens) * 100).toFixed(1)) : 0;

  // Estimate prompt cache hit rate based on repeated prefix across turns
  let cacheHitPercent: number | null = null;
  if (turns.length >= 2) {
    const totalPromptProcessed = turns.reduce((s, t) => s + t.cumulativeTokens, 0);
    const totalCached = turns.reduce((s, t) => s + t.cachedTokens, 0);
    if (totalPromptProcessed > 0) {
      cacheHitPercent = Number(Math.min(98, (totalCached / totalPromptProcessed) * 100).toFixed(2));
    }
  }

  const denom = Math.max(1, rawUsedTokens);
  const toPct = (val: number) => Number(((val / denom) * 100).toFixed(1));
  const codeModeInputRatio =
    codeModeTokens > 0 ? Math.round((codeModeInputTokens / codeModeTokens) * 100) : 0;

  const sessionItems: ContextCategoryItem[] = [
    {
      id: 'code_mode',
      group: 'session',
      label: 'Code Mode',
      tokens: codeModeTokens,
      pctOfUsed: toPct(codeModeTokens),
      color: '#C4B5FD',
      badgeText: codeModeTokens > 0 ? `%${codeModeInputRatio} girdi` : undefined,
    },
    {
      id: 'messages',
      group: 'session',
      label: 'Mesajlar',
      tokens: messagesTokens,
      pctOfUsed: toPct(messagesTokens),
      color: '#E4E4E7',
    },
  ];

  const setupItems: ContextCategoryItem[] = [
    {
      id: 'skills',
      group: 'setup',
      label: 'Beceriler',
      tokens: skillsTokens,
      pctOfUsed: toPct(skillsTokens),
      color: '#D8B4FE',
    },
    {
      id: 'tools',
      group: 'setup',
      label: 'Araç kataloğu',
      tokens: toolCatalogTokens,
      pctOfUsed: toPct(toolCatalogTokens),
      color: '#93C5FD',
    },
    {
      id: 'mcp',
      group: 'setup',
      label: 'MCP yönergeleri',
      tokens: mcpTokens,
      pctOfUsed: toPct(mcpTokens),
      color: '#67E8F9',
    },
    {
      id: 'system',
      group: 'setup',
      label: 'Sistem',
      tokens: systemTokens,
      pctOfUsed: toPct(systemTokens),
      color: '#A1A1AA',
    },
    {
      id: 'unattributed',
      group: 'setup',
      label: 'Atfedilmemiş',
      tokens: unattributedTokens,
      pctOfUsed: toPct(unattributedTokens),
      color: '#71717A',
    },
  ];

  const peakAddedTokens = turns.reduce((m, t) => Math.max(m, t.addedTokens), 0);

  const rawSnapshot: Record<string, unknown> = {
    model: selectedModel?.name ?? 'Seçili değil',
    provider: selectedModel?.providerName ?? '-',
    contextWindow: modelMaxTokens,
    usedTokens: rawUsedTokens,
    remainingTokens,
    usagePercent,
    cacheHitPercent,
    session: {
      total: sessionTotalTokens,
      codeMode: codeModeTokens,
      messages: messagesTokens,
    },
    setup: {
      total: setupTotalTokens,
      skills: skillsTokens,
      toolCatalog: toolCatalogTokens,
      mcpInstructions: mcpTokens,
      system: systemTokens,
      unattributed: unattributedTokens,
    },
    turns: turns.map((t) => ({
      turn: t.label,
      added: t.addedTokens,
      cumulative: t.cumulativeTokens,
      cached: t.cachedTokens,
      model: t.modelName,
    })),
  };

  return {
    modelName: selectedModel?.name ?? 'Model',
    providerName: selectedModel?.providerName ?? '',
    modelMaxTokens,
    usedTokens: rawUsedTokens,
    remainingTokens,
    usagePercent,
    cacheHitPercent,
    sessionTotalTokens,
    setupTotalTokens,
    codeModeTokens,
    messagesTokens,
    skillsTokens,
    toolCatalogTokens,
    mcpTokens,
    systemTokens,
    unattributedTokens,
    codeModeInputRatio,
    peakAddedTokens,
    sessionItems,
    setupItems,
    turns,
    rawSnapshot,
  };
}

export function formatContextCompact(tokens: number): string {
  if (tokens >= 1_000_000) {
    const val = tokens / 1_000_000;
    return `${val % 1 === 0 ? val.toFixed(0) : val.toFixed(1)}M`;
  }
  if (tokens >= 10_000) {
    return `${Math.round(tokens / 1000)}k`;
  }
  if (tokens >= 1_000) {
    return `${(tokens / 1000).toFixed(1)}k`;
  }
  return `${tokens}`;
}
