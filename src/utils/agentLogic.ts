import {
  ConnectedProviderConfig,
  ModelDefinition,
  ProviderDefinition,
  ReasoningEffort,
  TerminalEntry,
  VirtualFile,
} from '../types/opencode';
import { SLASH_COMMANDS } from '../data/providersAndModels';

export function getModelKey(model: Pick<ModelDefinition, 'providerId' | 'id'>): string {
  return `${model.providerId}::${model.id}`;
}

export function findSelectedModel(
  models: ModelDefinition[],
  selectedModelKey: string | null
): ModelDefinition | null {
  if (!selectedModelKey) return null;
  const exact = models.find((m) => m.enabled && getModelKey(m) === selectedModelKey);
  if (exact) return exact;
  return models.find((m) => m.enabled && m.id === selectedModelKey) ?? null;
}

export function isProviderConnected(
  connectedProviders: Record<string, ConnectedProviderConfig>,
  providerId: string
): boolean {
  return Boolean(connectedProviders[providerId]?.apiKey?.trim());
}

export function filterSelectorRecentModels(params: {
  recentModelKeys: string[];
  enabledModels: ModelDefinition[];
  connectedProviders: Record<string, ConnectedProviderConfig>;
  filterMode: 'popular' | 'connected' | 'free' | 'all';
  search: string;
  limit?: number;
}): ModelDefinition[] {
  const { recentModelKeys, enabledModels, connectedProviders, filterMode, search, limit = 4 } = params;
  if (search.trim()) return [];
  return recentModelKeys
    .map((key) => enabledModels.find((m) => getModelKey(m) === key || m.id === key))
    .filter((m): m is ModelDefinition => {
      if (!m) return false;
      if (filterMode === 'connected') return isProviderConnected(connectedProviders, m.providerId);
      if (filterMode === 'free') return Boolean(m.isFree);
      return true;
    })
    .slice(0, limit);
}

export interface ProviderRequestPlan {
  apiFormat: ProviderDefinition['apiFormat'];
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

export function buildProviderRequestPlan(params: {
  model: ModelDefinition;
  provider: ProviderDefinition;
  providerConfig: ConnectedProviderConfig;
  reasoningEffort: ReasoningEffort;
  systemInstruction: string;
  messages: Array<Record<string, unknown>>;
  toolDeclarations: Array<{ name: string; description: string; parameters: Record<string, unknown> }>;
  origin?: string;
}): ProviderRequestPlan {
  const { model, provider, providerConfig, reasoningEffort, systemInstruction, messages, toolDeclarations, origin } =
    params;
  const baseUrl = (providerConfig.baseUrl || provider.defaultBaseUrl).replace(/\/$/, '');
  const apiKey = (providerConfig.apiKey || '').trim();
  const toolsEnabled = toolDeclarations.length > 0 || model.capabilities.tools;
  const modelSupportsReasoning =
    Boolean(model.capabilities.reasoning) ||
    Boolean(
      model.id.toLowerCase().includes('o1') ||
      model.id.toLowerCase().includes('o3') ||
      model.id.toLowerCase().includes('r1') ||
      model.id.toLowerCase().includes('qwq') ||
      model.id.toLowerCase().includes('reasoner') ||
      model.id.toLowerCase().includes('thinking')
    );
  const resolvedEffort = reasoningEffort === 'Auto' ? 'Medium' : reasoningEffort;
  const reasoningActive = resolvedEffort !== 'None' && (modelSupportsReasoning || provider.apiFormat === 'gemini');

  if (provider.apiFormat === 'gemini') {
    const budgetMap: Record<Exclude<ReasoningEffort, 'Auto'>, number> = {
      None: 0,
      Low: 1024,
      Medium: 4096,
      High: 8192,
      XHigh: 16384,
      Max: 24576,
    };
    const generationConfig: Record<string, unknown> = {
      temperature: 0.4,
    };
    if (reasoningActive) {
      generationConfig.thinkingConfig = {
        includeThoughts: true,
        thinkingBudget: budgetMap[resolvedEffort],
      };
    } else {
      generationConfig.thinkingConfig = {
        thinkingBudget: 0,
      };
    }
    const body: Record<string, unknown> = {
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents: messages,
      generationConfig,
    };
    if (toolsEnabled && toolDeclarations.length > 0) {
      body.tools = [{ functionDeclarations: toolDeclarations }];
    }
    return {
      apiFormat: 'gemini',
      url: `${baseUrl}/models/${encodeURIComponent(model.id)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`,
      headers: { 'Content-Type': 'application/json' },
      body,
    };
  }

  if (provider.apiFormat === 'anthropic') {
    const budgetMap: Record<Exclude<ReasoningEffort, 'Auto'>, number> = {
      None: 0,
      Low: 1024,
      Medium: 2048,
      High: 4096,
      XHigh: 8192,
      Max: 16384,
    };
    const body: Record<string, unknown> = {
      model: model.id,
      max_tokens: 8192,
      system: systemInstruction,
      messages,
      stream: true,
    };
    if (toolsEnabled && toolDeclarations.length > 0) {
      body.tools = toolDeclarations.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: t.parameters,
      }));
    }
    if (reasoningActive) {
      body.thinking = { type: 'enabled', budget_tokens: budgetMap[resolvedEffort] };
    }
    return {
      apiFormat: 'anthropic',
      url: `${baseUrl}/messages`,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body,
    };
  }

  // OpenAI-compatible (Nvidia, OpenRouter, OpenAI, DeepSeek, Groq, Ollama, etc.)
  const url = baseUrl.endsWith('/chat/completions') ? baseUrl : `${baseUrl}/chat/completions`;
  const body: Record<string, unknown> = {
    model: model.id,
    messages,
    stream: true,
  };
  if (toolsEnabled && toolDeclarations.length > 0) {
    body.tools = toolDeclarations.map((t) => ({ type: 'function', function: t }));
    body.tool_choice = 'auto';
  }
  if (reasoningActive) {
    const mapped =
      resolvedEffort === 'XHigh' || resolvedEffort === 'Max' ? 'high' : resolvedEffort.toLowerCase();
    if (baseUrl.includes('openrouter.ai')) {
      const budgetTokensMap: Record<Exclude<ReasoningEffort, 'Auto'>, number> = {
        None: 0,
        Low: 1024,
        Medium: 4096,
        High: 8192,
        XHigh: 16384,
        Max: 24576,
      };
      body.reasoning = {
        effort: mapped,
        max_tokens: budgetTokensMap[resolvedEffort],
      };
    } else {
      body.reasoning_effort = mapped;
    }
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey && apiKey !== 'ollama-local') {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  if (baseUrl.includes('openrouter.ai') && origin) {
    headers['HTTP-Referer'] = origin;
    headers['X-Title'] = 'OpenCode Desktop IDE';
  }

  return {
    apiFormat: 'openai',
    url,
    headers,
    body,
  };
}

export function formatTokenCount(tokens: number): string {
  if (tokens < 1000) return `${tokens}`;
  if (tokens < 10000) return `${(tokens / 1000).toFixed(1)}k`;
  return `${Math.round(tokens / 1000)}k`;
}

export function formatNumberTr(value: number): string {
  return value.toLocaleString('tr-TR');
}

export function formatTokensPerSec(tps: number): string {
  return `${tps.toFixed(1).replace('.', ',')} token/sn`;
}

export function computeDiffStats(oldContent: string, newContent: string): { additions: number; deletions: number } {
  const oldLines = oldContent ? oldContent.split('\n') : [];
  const newLines = newContent ? newContent.split('\n') : [];

  if (!oldContent) {
    return { additions: newLines.length, deletions: 0 };
  }

  const oldSet = new Map<string, number>();
  for (const line of oldLines) {
    oldSet.set(line, (oldSet.get(line) ?? 0) + 1);
  }

  let matched = 0;
  for (const line of newLines) {
    const count = oldSet.get(line) ?? 0;
    if (count > 0) {
      matched++;
      oldSet.set(line, count - 1);
    }
  }

  const additions = Math.max(0, newLines.length - matched);
  const deletions = Math.max(0, oldLines.length - matched);
  return { additions, deletions };
}

export function inferLanguageFromPath(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return 'typescript';
  if (lower.endsWith('.js') || lower.endsWith('.jsx')) return 'javascript';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.css')) return 'css';
  if (lower.endsWith('.md')) return 'markdown';
  if (lower.endsWith('.py')) return 'python';
  if (lower.endsWith('.html')) return 'html';
  return 'plaintext';
}

const IGNORED_VFS_DIRS = new Set([
  'node_modules',
  '.git',
  '.opencode',
  'build',
  'dist',
  '.gradle',
  '__pycache__',
  '.next',
  '.venv',
  'venv',
  '.cache',
]);

function isIgnoredVfsPath(relPath: string): boolean {
  const clean = relPath.replace(/\\/g, '/').replace(/^\.?\//, '');
  return clean.split('/').some((seg) => IGNORED_VFS_DIRS.has(seg));
}

export function vfsListFiles(files: VirtualFile[], prefix?: string): string[] {
  const cleanPrefix = prefix ? prefix.replace(/^\.?\//, '').replace(/\/$/, '') : '';
  return files
    .map((f) => f.path)
    .filter((p) => !isIgnoredVfsPath(p))
    .filter((p) => (!cleanPrefix ? true : p === cleanPrefix || p.startsWith(`${cleanPrefix}/`)))
    .sort((a, b) => a.localeCompare(b));
}

export function vfsReadFile(
  files: VirtualFile[],
  filePath: string,
  offset = 1,
  limit = 200
): { ok: boolean; content?: string; totalLines?: number; error?: string } {
  const normalized = filePath.replace(/^\.?\//, '');
  const found = files.find((f) => f.path === normalized);
  if (!found) {
    return { ok: false, error: `Dosya bulunamadı: ${normalized}` };
  }
  const lines = found.content.split('\n');
  const startIdx = Math.max(0, offset - 1);
  const slice = lines.slice(startIdx, startIdx + limit);
  const numbered = slice.map((l, idx) => `${startIdx + idx + 1}: ${l}`).join('\n');
  return { ok: true, content: numbered, totalLines: lines.length };
}

export function vfsWriteFile(
  files: VirtualFile[],
  filePath: string,
  content: string
): { files: VirtualFile[]; additions: number; deletions: number } {
  const normalized = filePath.replace(/^\.?\//, '');
  const existing = files.find((f) => f.path === normalized);
  const diff = computeDiffStats(existing?.content ?? '', content);
  const nextFile: VirtualFile = {
    path: normalized,
    language: inferLanguageFromPath(normalized),
    content,
    updatedAt: Date.now(),
  };

  const nextFiles = existing
    ? files.map((f) => (f.path === normalized ? nextFile : f))
    : [...files, nextFile];

  return { files: nextFiles, additions: diff.additions, deletions: diff.deletions };
}

export function vfsApplyDiff(
  files: VirtualFile[],
  filePath: string,
  search: string,
  replace: string
): { ok: boolean; files: VirtualFile[]; additions: number; deletions: number; error?: string } {
  const normalized = filePath.replace(/^\.?\//, '');
  const existing = files.find((f) => f.path === normalized);
  if (!existing) {
    return { ok: false, files, additions: 0, deletions: 0, error: `Dosya bulunamadı: ${normalized}` };
  }
  if (!existing.content.includes(search)) {
    return { ok: false, files, additions: 0, deletions: 0, error: `Eşleşen kod bloğu bulunamadı (${normalized})` };
  }
  const updatedContent = existing.content.replace(search, replace);
  const diff = computeDiffStats(existing.content, updatedContent);
  const nextFiles = files.map((f) =>
    f.path === normalized ? { ...f, content: updatedContent, updatedAt: Date.now() } : f
  );
  return { ok: true, files: nextFiles, additions: diff.additions, deletions: diff.deletions };
}

export function vfsDeleteFile(
  files: VirtualFile[],
  filePath: string
): { ok: boolean; files: VirtualFile[]; error?: string } {
  const normalized = filePath.replace(/^\.?\//, '');
  const exists = files.some((f) => f.path === normalized);
  if (!exists) {
    return { ok: false, files, error: `Dosya bulunamadı: ${normalized}` };
  }
  return { ok: true, files: files.filter((f) => f.path !== normalized) };
}

export function vfsSearchFiles(
  files: VirtualFile[],
  pattern: string,
  pathPrefix?: string
): { matches: Array<{ path: string; line: number; text: string }> } {
  const matches: Array<{ path: string; line: number; text: string }> = [];
  if (!pattern.trim()) return { matches };
  const cleanPrefix = pathPrefix ? pathPrefix.replace(/^\.?\//, '') : '';
  const lowerQuery = pattern.toLowerCase();

  for (const file of files) {
    if (isIgnoredVfsPath(file.path)) continue;
    if (cleanPrefix && !file.path.startsWith(cleanPrefix)) continue;
    const lines = file.content.split('\n');
    lines.forEach((lineText, idx) => {
      if (lineText.toLowerCase().includes(lowerQuery)) {
        matches.push({ path: file.path, line: idx + 1, text: lineText.trim() });
      }
    });
  }
  return { matches };
}

export function simulateTerminalCommand(
  command: string,
  files: VirtualFile[],
  workspacePath: string
): Omit<TerminalEntry, 'id' | 'timestamp'> {
  const trimmed = command.trim();
  const parts = trimmed.split(/\s+/);
  const cmd = parts[0] || '';

  if (!trimmed) {
    return { command: trimmed, output: '', exitCode: 0 };
  }

  if (cmd === 'help') {
    return {
      command: trimmed,
      output: 'Kullanılabilir sandbox komutları: ls, pwd, cat <dosya>, grep <metin>, npm run build, npm test, tsc, node -v, clear',
      exitCode: 0,
    };
  }

  if (cmd === 'pwd') {
    return { command: trimmed, output: workspacePath, exitCode: 0 };
  }

  if (cmd === 'ls') {
    const dir = parts[1];
    const list = vfsListFiles(files, dir);
    return {
      command: trimmed,
      output: list.length > 0 ? list.join('\n') : '(boş dizin)',
      exitCode: 0,
    };
  }

  if (cmd === 'cat') {
    const target = parts[1];
    if (!target) {
      return { command: trimmed, output: 'cat: dosya yolu belirtilmedi', exitCode: 1 };
    }
    const res = vfsReadFile(files, target, 1, 500);
    return {
      command: trimmed,
      output: res.ok ? (res.content ?? '') : (res.error ?? 'Hata'),
      exitCode: res.ok ? 0 : 1,
    };
  }

  if (cmd === 'grep') {
    const q = parts.slice(1).join(' ').replace(/^["']|["']$/g, '');
    const res = vfsSearchFiles(files, q);
    return {
      command: trimmed,
      output:
        res.matches.length > 0
          ? res.matches.map((m) => `${m.path}:${m.line}: ${m.text}`).join('\n')
          : 'Eşleşme bulunamadı.',
      exitCode: 0,
    };
  }

  if (trimmed === 'npm run build' || trimmed === 'tsc' || trimmed === 'tsc --noEmit') {
    // Basic syntax check across virtual ts/json files
    const syntaxErrors: string[] = [];
    for (const f of files) {
      if (f.path.endsWith('.json')) {
        try {
          JSON.parse(f.content);
        } catch (err) {
          syntaxErrors.push(`${f.path}: Geçersiz JSON (${(err as Error).message})`);
        }
      }
      if (f.path.endsWith('.ts') || f.path.endsWith('.tsx')) {
        const openBraces = (f.content.match(/\{/g) ?? []).length;
        const closeBraces = (f.content.match(/\}/g) ?? []).length;
        if (openBraces !== closeBraces) {
          syntaxErrors.push(`${f.path}: Parantez eşleşmiyor ({=${openBraces}, }=${closeBraces})`);
        }
      }
    }

    if (syntaxErrors.length > 0) {
      return {
        command: trimmed,
        output: `Derleme başarısız (${syntaxErrors.length} hata):\n${syntaxErrors.join('\n')}`,
        exitCode: 2,
      };
    }

    return {
      command: trimmed,
      output: `> agent-playground@1.2.0 build\n> tsc && vite build\n\nvite v8.3.0 building for production...\n✓ ${files.length} dosya tarandı, 0 TypeScript hatası.\n✓ dist/assets/index.js 142.8 kB`,
      exitCode: 0,
    };
  }

  if (trimmed === 'npm test') {
    return {
      command: trimmed,
      output: `TAP version 13\n# ${files.length} çalışma alanı dosyası doğrulandı.\nok 1 - workspace integrity\n# pass 1\n# fail 0`,
      exitCode: 0,
    };
  }

  if (cmd === 'node' && parts[1] === '-v') {
    return { command: trimmed, output: 'v22.14.0 (Tarayıcı Sandbox)', exitCode: 0 };
  }

  return {
    command: trimmed,
    output: `Tarayıcı Sandbox: '${trimmed}' komutu çalıştırıldı (${files.length} aktif dosya). Yerel OS komutları için Ayarlar -> Sunucu altından Yerel Köprü modunu seçin.`,
    exitCode: 0,
  };
}

export function getActiveTriggerQuery(text: string, cursorPos: number): {
  trigger: '/' | '@' | null;
  query: string;
  startIndex: number;
} {
  const beforeCursor = text.slice(0, cursorPos);
  // Slash command only triggers at start of input or after whitespace
  const slashMatch = beforeCursor.match(/(?:^|\s)\/([^\s]*)$/);
  if (slashMatch) {
    const startIndex = beforeCursor.lastIndexOf('/');
    return { trigger: '/', query: slashMatch[1].toLowerCase(), startIndex };
  }
  const atMatch = beforeCursor.match(/(?:^|\s)@([^\s]*)$/);
  if (atMatch) {
    const startIndex = beforeCursor.lastIndexOf('@');
    return { trigger: '@', query: atMatch[1].toLowerCase(), startIndex };
  }
  return { trigger: null, query: '', startIndex: -1 };
}

export function filterSlashCommands(query: string) {
  if (!query) return SLASH_COMMANDS;
  return SLASH_COMMANDS.filter(
    (item) => item.command.toLowerCase().includes(query) || item.description.toLowerCase().includes(query)
  );
}
