import {
  InstalledIntegration,
  McpToolSchema,
  OAuthProviderId,
  WorkerPresetId,
} from '../types/opencode';
import { fetchWebPageContent, performWebSearch } from './webSearch';

function apiBase(): string {
  if (typeof window === 'undefined') return '';
  const origin = window.location.origin;
  if (origin.startsWith('http://') || origin.startsWith('https://')) {
    return '';
  }
  return '';
}

export async function callIntegrationHttp(params: {
  url: string;
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  authToken?: string;
  apiKeyHeader?: string;
  headers?: Record<string, string>;
  body?: unknown;
}): Promise<{ ok: boolean; status?: number; output: string }> {
  const { url, method = 'POST', authToken, apiKeyHeader, headers, body } = params;
  try {
    const res = await fetch(`${apiBase()}/api/integrations/http-call`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, method, authToken, apiKeyHeader, headers, body }),
    });
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('application/json')) {
      return (await res.json()) as { ok: boolean; status?: number; output: string };
    }
  } catch {
    // Fallback to direct fetch in standalone APK / Capacitor WebView
  }

  try {
    const reqHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(headers || {}),
    };
    if (authToken?.trim()) {
      const hName = apiKeyHeader?.trim() || 'Authorization';
      reqHeaders[hName] =
        hName.toLowerCase() === 'authorization' && !/^bearer\s+/i.test(authToken.trim())
          ? `Bearer ${authToken.trim()}`
          : authToken.trim();
    }
    const directRes = await fetch(url, {
      method,
      headers: reqHeaders,
      body: method !== 'GET' && body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
    });
    const text = await directRes.text();
    return { ok: directRes.ok, status: directRes.status, output: text.slice(0, 16000) };
  } catch (err) {
    return { ok: false, output: (err as Error).message };
  }
}

export async function callOAuthIntegrationHttp(params: {
  provider: OAuthProviderId;
  url: string;
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  fallbackToken?: string;
  apiKeyHeader?: string;
  headers?: Record<string, string>;
  body?: unknown;
}): Promise<{ ok: boolean; status?: number; output: string }> {
  const { provider, url, method = 'GET', fallbackToken, apiKeyHeader, headers, body } = params;
  if (fallbackToken?.trim()) {
    return callIntegrationHttp({
      url,
      method,
      authToken: fallbackToken.trim(),
      apiKeyHeader,
      headers,
      body,
    });
  }
  try {
    const res = await fetch(`${apiBase()}/api/integrations/oauth-call`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider, url, method, apiKeyHeader, headers, body }),
    });
    const data = (await res.json()) as { ok?: boolean; status?: number; output?: string; error?: string };
    return {
      ok: Boolean(data.ok),
      status: data.status ?? res.status,
      output: data.output || data.error || '',
    };
  } catch (err) {
    return { ok: false, output: (err as Error).message };
  }
}

export async function discoverRemoteMcpTools(
  url: string,
  authToken?: string,
  apiKeyHeader = 'Authorization'
): Promise<{ ok: boolean; tools: McpToolSchema[]; error?: string }> {
  try {
    const res = await fetch(`${apiBase()}/api/mcp/discover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, authToken, apiKeyHeader }),
    });
    const data = (await res.json()) as { ok: boolean; tools?: McpToolSchema[]; error?: string };
    return {
      ok: Boolean(data.ok),
      tools: Array.isArray(data.tools) ? data.tools : [],
      error: data.error,
    };
  } catch (err) {
    return { ok: false, tools: [], error: (err as Error).message };
  }
}

export function parseOpenApiJsonClientSide(rawJson: string, fallbackOrigin = ''): {
  ok: boolean;
  title?: string;
  description?: string;
  baseUrl?: string;
  tools: McpToolSchema[];
  error?: string;
} {
  try {
    const spec = JSON.parse(rawJson) as {
      info?: { title?: string; description?: string };
      servers?: Array<{ url?: string }>;
      host?: string;
      basePath?: string;
      schemes?: string[];
      paths?: Record<string, Record<string, Record<string, unknown>>>;
    };
    let baseUrl = '';
    if (Array.isArray(spec.servers) && spec.servers[0]?.url) {
      baseUrl = spec.servers[0].url;
    } else if (spec.host) {
      const scheme = Array.isArray(spec.schemes) && spec.schemes[0] ? spec.schemes[0] : 'https';
      baseUrl = `${scheme}://${spec.host}${spec.basePath || ''}`;
    } else if (fallbackOrigin) {
      baseUrl = fallbackOrigin;
    }

    const tools: McpToolSchema[] = [];
    for (const [p, methodsObj] of Object.entries(spec.paths || {})) {
      if (!methodsObj || typeof methodsObj !== 'object') continue;
      for (const methodKey of ['get', 'post', 'put', 'patch', 'delete'] as const) {
        const op = methodsObj[methodKey];
        if (!op || typeof op !== 'object') continue;
        const rawName =
          (typeof op.operationId === 'string' && op.operationId) ||
          `${methodKey}_${p.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '')}`;
        const safeName = rawName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
        const desc =
          (typeof op.summary === 'string' && op.summary) ||
          (typeof op.description === 'string' && op.description) ||
          `${methodKey.toUpperCase()} ${p}`;

        const props: Record<string, unknown> = {};
        const reqParams = Array.isArray(op.parameters) ? op.parameters : [];
        for (const prm of reqParams) {
          if (prm && typeof prm === 'object' && 'name' in prm) {
            const pName = String((prm as { name: unknown }).name);
            props[pName] = {
              type: 'string',
              description: String((prm as { description?: unknown }).description || `Parametre: ${pName}`),
            };
          }
        }
        if (methodKey !== 'get') {
          props.body = { type: 'object', description: 'İstek JSON gövdesi' };
        }

        tools.push({
          name: safeName,
          description: desc.slice(0, 220),
          endpointPath: p,
          httpMethod: methodKey.toUpperCase() as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
          inputSchema: { type: 'object', properties: props },
        });
        if (tools.length >= 25) break;
      }
      if (tools.length >= 25) break;
    }

    return {
      ok: true,
      title: spec.info?.title || 'OpenAPI Servisi',
      description: spec.info?.description || '',
      baseUrl: baseUrl.replace(/\/+$/, ''),
      tools,
    };
  } catch (err) {
    return { ok: false, tools: [], error: (err as Error).message };
  }
}

export async function importOpenApiSpec(input: {
  url?: string;
  rawJson?: string;
}): Promise<{
  ok: boolean;
  title?: string;
  description?: string;
  baseUrl?: string;
  tools: McpToolSchema[];
  error?: string;
}> {
  if (input.rawJson?.trim()) {
    return parseOpenApiJsonClientSide(input.rawJson);
  }
  try {
    const res = await fetch(`${apiBase()}/api/integrations/openapi-parse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    return (await res.json()) as {
      ok: boolean;
      title?: string;
      description?: string;
      baseUrl?: string;
      tools: McpToolSchema[];
      error?: string;
    };
  } catch (err) {
    return { ok: false, tools: [], error: (err as Error).message };
  }
}

/** Sanitize tool declaration name to valid identifier matching OpenAI/Gemini/Anthropic schemas */
export function buildExposedToolName(integration: InstalledIntegration, rawToolName: string): string {
  if (integration.kind === 'catalog') {
    return rawToolName;
  }
  const slug = integration.id.replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 18);
  const tSlug = rawToolName.replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 32);
  const prefix = integration.kind === 'remote_mcp' ? 'mcp' : integration.kind === 'openapi_json' ? 'api' : 'hook';
  return `${prefix}_${slug}_${tSlug}`.slice(0, 60);
}

export function getIntegrationToolsForPreset(
  integrations: InstalledIntegration[] | undefined,
  presetId?: WorkerPresetId
): string[] {
  if (!integrations || !presetId) return [];
  const names: string[] = [];
  for (const integ of integrations) {
    if (!integ.connected) continue;
    if (!integ.targetWorkers.includes(presetId)) continue;
    for (const tool of integ.tools) {
      names.push(buildExposedToolName(integ, tool.name));
    }
  }
  return Array.from(new Set(names));
}

export function getConnectedIntegrationToolDeclarations(integrations: InstalledIntegration[] | undefined) {
  if (!integrations) return [];
  const decls: Array<{
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  }> = [];
  const seen = new Set<string>();

  for (const integ of integrations) {
    if (!integ.connected) continue;
    for (const tool of integ.tools) {
      const exposedName = buildExposedToolName(integ, tool.name);
      if (seen.has(exposedName)) continue;
      seen.add(exposedName);
      decls.push({
        name: exposedName,
        description: `[${integ.name}] ${tool.description}`,
        parameters:
          tool.inputSchema && typeof tool.inputSchema === 'object'
            ? tool.inputSchema
            : { type: 'object', properties: {} },
      });
    }
  }
  return decls;
}

export async function sendIntegrationNotification(
  integrations: InstalledIntegration[] | undefined,
  message: string
): Promise<boolean> {
  const notify = integrations?.find((i) => i.id === 'notify_chat' && i.connected);
  if (!notify) return false;
  const channel = notify.config.channelType || 'discord';
  const secret = (notify.config.webhookOrToken || '').trim();
  if (!secret) return false;

  if (channel === 'telegram') {
    const chatId = (notify.config.telegramChatId || '').trim();
    if (!chatId) return false;
    const res = await callIntegrationHttp({
      url: `https://api.telegram.org/bot${encodeURIComponent(secret)}/sendMessage`,
      method: 'POST',
      body: { chat_id: chatId, text: message.slice(0, 3800) },
    });
    return res.ok;
  }

  const res = await callIntegrationHttp({
    url: secret,
    method: 'POST',
    body: { content: message.slice(0, 1900) },
  });
  return res.ok;
}

export async function executeIntegrationTool(params: {
  toolName: string;
  args: Record<string, unknown>;
  integrations: InstalledIntegration[];
  projectMemoryMarkdown: string;
  onUpdateProjectMemory?: (nextMarkdown: string) => void;
}): Promise<{ handled: boolean; ok: boolean; summary: string; output: string }> {
  const { toolName, args, integrations, projectMemoryMarkdown, onUpdateProjectMemory } = params;

  // 1) Check dynamic custom integrations (Remote MCP, OpenAPI JSON, Webhook/REST)
  for (const integ of integrations) {
    if (!integ.connected || integ.kind === 'catalog') continue;
    for (const tool of integ.tools) {
      const exposed = buildExposedToolName(integ, tool.name);
      if (exposed !== toolName) continue;

      if (integ.kind === 'remote_mcp') {
        const url = integ.endpointUrl || integ.config.url || '';
        try {
          const res = await fetch(`${apiBase()}/api/mcp/call`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              url,
              toolName: tool.name,
              args,
              authToken: integ.authToken || integ.config.authToken || '',
              apiKeyHeader: integ.apiKeyHeader || 'Authorization',
            }),
          });
          const data = (await res.json()) as { ok: boolean; output?: string; error?: string };
          return {
            handled: true,
            ok: Boolean(data.ok),
            summary: `${integ.name}: ${tool.name}`,
            output: data.ok ? data.output || '(Boş yanıt)' : `MCP Hatası: ${data.error || 'Bilinmeyen hata'}`,
          };
        } catch (err) {
          return { handled: true, ok: false, summary: `${integ.name}: Hata`, output: (err as Error).message };
        }
      }

      if (integ.kind === 'openapi_json' || integ.kind === 'webhook_rest') {
        const base = (integ.endpointUrl || integ.config.url || '').replace(/\/+$/, '');
        let path = tool.endpointPath || '';
        const queryPairs: string[] = [];
        for (const [k, v] of Object.entries(args)) {
          if (k === 'body') continue;
          if (path.includes(`{${k}}`)) {
            path = path.replace(`{${k}}`, encodeURIComponent(String(v)));
          } else {
            queryPairs.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
          }
        }
        let targetUrl = path ? `${base}${path.startsWith('/') ? '' : '/'}${path}` : base;
        if (queryPairs.length > 0) {
          targetUrl += (targetUrl.includes('?') ? '&' : '?') + queryPairs.join('&');
        }
        const method = tool.httpMethod || integ.httpMethod || 'POST';
        const res = await callIntegrationHttp({
          url: targetUrl,
          method,
          authToken: integ.authToken || integ.config.authToken || '',
          apiKeyHeader: integ.apiKeyHeader || 'Authorization',
          body: method !== 'GET' ? args.body ?? args : undefined,
        });
        return {
          handled: true,
          ok: res.ok,
          summary: `${integ.name} (${method} HTTP ${res.status ?? '-'})`,
          output: res.output || '(Boş yanıt)',
        };
      }
    }
  }

  // 2) Built-in catalog tools
  switch (toolName) {
    case 'agent_memory_read': {
      return {
        handled: true,
        ok: true,
        summary: 'Proje hafızası okundu',
        output: projectMemoryMarkdown || '(Hafıza henüz boş)',
      };
    }
    case 'agent_memory_write': {
      const mode = String(args.mode || 'append').toLowerCase();
      const content = String(args.content || '').trim();
      if (!content) {
        return { handled: true, ok: false, summary: 'Boş hafıza içeriği', output: 'Kaydedilecek içerik boş olamaz.' };
      }
      const nextMd =
        mode === 'replace'
          ? content
          : `${(projectMemoryMarkdown || '').trimEnd()}\n\n${content}`.trim();
      onUpdateProjectMemory?.(nextMd);
      return {
        handled: true,
        ok: true,
        summary: 'Proje hafızası güncellendi',
        output: `MEMORY.md güncellendi (${nextMd.length} karakter).`,
      };
    }
    case 'grep_code_search': {
      const query = String(args.query || '').trim();
      const language = String(args.language || '').trim();
      const repo = String(args.repo || '').trim();
      try {
        const res = await fetch(`${apiBase()}/api/integrations/grep`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query, language, repo }),
        });
        const data = (await res.json()) as {
          ok: boolean;
          total?: number;
          hits?: Array<{ repo: string; path: string; snippet: string }>;
          error?: string;
        };
        if (!data.ok) {
          return { handled: true, ok: false, summary: 'Grep.app arama hatası', output: data.error || 'Arama başarısız' };
        }
        const lines = (data.hits || []).map(
          (h, idx) => `[${idx + 1}] ${h.repo} · ${h.path}\n${h.snippet}`
        );
        return {
          handled: true,
          ok: true,
          summary: `Grep.app: ${data.hits?.length || 0} kod eşleşmesi`,
          output: lines.join('\n\n') || 'Sonuç bulunamadı.',
        };
      } catch (err) {
        return { handled: true, ok: false, summary: 'Grep.app bağlantı hatası', output: (err as Error).message };
      }
    }
    case 'context7_docs': {
      const integ = integrations.find((i) => i.id === 'context7_docs');
      const library = String(args.library || '').trim();
      const topic = String(args.topic || '').trim();
      try {
        const res = await fetch(`${apiBase()}/api/integrations/context7`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            library,
            topic,
            mcpUrl: integ?.config.mcpUrl || 'https://mcp.context7.com/mcp',
            apiKey: integ?.config.apiKey || '',
          }),
        });
        const data = (await res.json()) as { ok: boolean; libraryId?: string; content?: string; error?: string };
        return {
          handled: true,
          ok: Boolean(data.ok),
          summary: data.ok ? `Context7: ${data.libraryId || library}` : `Context7 hatası: ${library}`,
          output: data.ok ? data.content || '' : data.error || 'Dokümantasyon bulunamadı',
        };
      } catch (err) {
        return { handled: true, ok: false, summary: 'Context7 hatası', output: (err as Error).message };
      }
    }
    case 'deep_web_search': {
      const integ = integrations.find((i) => i.id === 'web_deep_search');
      const query = String(args.query || '').trim();
      const provider = integ?.config.provider || 'tavily';
      const apiKey = (integ?.config.apiKey || '').trim();
      if (!apiKey) {
        const fallback = await performWebSearch(query, 6);
        return {
          handled: true,
          ok: fallback.ok,
          summary: `Web arama (${fallback.results.length} sonuç)`,
          output: fallback.results.map((r) => `- ${r.title} (${r.url})\n  ${r.snippet}`).join('\n\n') || fallback.error || '',
        };
      }
      if (provider === 'tavily') {
        const res = await callIntegrationHttp({
          url: 'https://api.tavily.com/search',
          method: 'POST',
          body: { api_key: apiKey, query, max_results: 6, include_raw_content: Boolean(args.includeRawContent) },
        });
        return { handled: true, ok: res.ok, summary: `Tavily: "${query}"`, output: res.output };
      }
      if (provider === 'exa') {
        const res = await callIntegrationHttp({
          url: 'https://api.exa.ai/search',
          method: 'POST',
          authToken: apiKey,
          apiKeyHeader: 'x-api-key',
          body: { query, numResults: 6, contents: { text: true } },
        });
        return { handled: true, ok: res.ok, summary: `Exa: "${query}"`, output: res.output };
      }
      const res = await callIntegrationHttp({
        url: `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=6`,
        method: 'GET',
        authToken: apiKey,
        apiKeyHeader: 'X-Subscription-Token',
      });
      return { handled: true, ok: res.ok, summary: `Brave: "${query}"`, output: res.output };
    }
    case 'github_ops': {
      const integ = integrations.find((i) => i.id === 'github_sidebar');
      const token = (integ?.config.token || '').trim();
      const useOAuth = integ?.config.oauthConnected === 'true' || Boolean(token);
      const repo = String(args.repo || integ?.config.defaultRepo || '').trim();
      const action = String(args.action || 'list_repos');
      if (action === 'list_repos') {
        const url = useOAuth
          ? 'https://api.github.com/user/repos?sort=updated&per_page=15'
          : `https://api.github.com/users/${encodeURIComponent(repo.split('/')[0] || 'vercel')}/repos?per_page=10`;
        const res = useOAuth
          ? await callOAuthIntegrationHttp({ provider: 'github', url, method: 'GET', fallbackToken: token })
          : await callIntegrationHttp({ url, method: 'GET' });
        return { handled: true, ok: res.ok, summary: 'GitHub depoları listelendi', output: res.output };
      }
      if (!repo || !repo.includes('/')) {
        return { handled: true, ok: false, summary: 'Eksik repo', output: 'sahip/repo formatında repo adı belirtin.' };
      }
      if (action === 'list_commits') {
        const res = await callOAuthIntegrationHttp({
          provider: 'github',
          url: `https://api.github.com/repos/${repo}/commits?per_page=10`,
          method: 'GET',
          fallbackToken: token,
        });
        return { handled: true, ok: res.ok, summary: `${repo} commit geçmişi`, output: res.output };
      }
      if (action === 'list_issues') {
        const res = await callOAuthIntegrationHttp({
          provider: 'github',
          url: `https://api.github.com/repos/${repo}/issues?state=open&per_page=15`,
          method: 'GET',
          fallbackToken: token,
        });
        return { handled: true, ok: res.ok, summary: `${repo} issue listesi`, output: res.output };
      }
      if (action === 'list_prs') {
        const res = await callOAuthIntegrationHttp({
          provider: 'github',
          url: `https://api.github.com/repos/${repo}/pulls?state=open&per_page=15`,
          method: 'GET',
          fallbackToken: token,
        });
        return { handled: true, ok: res.ok, summary: `${repo} açık PR listesi`, output: res.output };
      }
      if (action === 'create_issue') {
        const res = await callOAuthIntegrationHttp({
          provider: 'github',
          url: `https://api.github.com/repos/${repo}/issues`,
          method: 'POST',
          fallbackToken: token,
          body: { title: String(args.title || 'Yeni Görev'), body: String(args.body || '') },
        });
        return { handled: true, ok: res.ok, summary: `${repo} issue oluşturuldu`, output: res.output };
      }
      const res = await callOAuthIntegrationHttp({
        provider: 'github',
        url: `https://api.github.com/repos/${repo}`,
        method: 'GET',
        fallbackToken: token,
      });
      return { handled: true, ok: res.ok, summary: `${repo} bilgisi`, output: res.output };
    }
    case 'huggingface_ops': {
      const integ = integrations.find((i) => i.id === 'huggingface_hub');
      const token = (integ?.config.apiToken || '').trim();
      const hasOAuth = integ?.config.oauthConnected === 'true' || Boolean(token);
      const action = String(args.action || 'search_models');
      const query = String(args.query || integ?.config.defaultOwner || '').trim();
      if (action === 'whoami') {
        if (!hasOAuth) {
          return { handled: true, ok: false, summary: 'Hugging Face bağlı değil', output: 'Önce Hugging Face ile giriş yapın.' };
        }
        const res = await callOAuthIntegrationHttp({
          provider: 'huggingface',
          url: 'https://huggingface.co/api/whoami-v2',
          method: 'GET',
          fallbackToken: token,
        });
        return { handled: true, ok: res.ok, summary: 'Hugging Face hesap bilgisi', output: res.output };
      }
      if (action === 'get_model' && query) {
        const res = await callOAuthIntegrationHttp({
          provider: 'huggingface',
          url: `https://huggingface.co/api/models/${query}`,
          method: 'GET',
          fallbackToken: token,
        });
        return { handled: true, ok: res.ok, summary: `HF Model: ${query}`, output: res.output };
      }
      if (action === 'search_datasets') {
        const res = await callOAuthIntegrationHttp({
          provider: 'huggingface',
          url: `https://huggingface.co/api/datasets?search=${encodeURIComponent(query)}&limit=10`,
          method: 'GET',
          fallbackToken: token,
        });
        return { handled: true, ok: res.ok, summary: `HF Datasets: ${query || 'popüler'}`, output: res.output };
      }
      const res = await callOAuthIntegrationHttp({
        provider: 'huggingface',
        url: `https://huggingface.co/api/models?search=${encodeURIComponent(query)}&sort=downloads&direction=-1&limit=10`,
        method: 'GET',
        fallbackToken: token,
      });
      return { handled: true, ok: res.ok, summary: `HF Modeller: ${query || 'popüler'}`, output: res.output };
    }
    case 'sentry_issues': {
      const integ = integrations.find((i) => i.id === 'sentry_mcp');
      const token = (integ?.config.authToken || '').trim();
      const orgProj = (integ?.config.orgProject || '').trim();
      if (orgProj.includes('/') && token) {
        const [org, proj] = orgProj.split('/');
        const issueId = String(args.issueId || '').trim();
        const url = issueId
          ? `https://sentry.io/api/0/issues/${encodeURIComponent(issueId)}/events/latest/`
          : `https://sentry.io/api/0/projects/${org}/${proj}/issues/?query=${encodeURIComponent(String(args.query || 'is:unresolved'))}`;
        const res = await callIntegrationHttp({ url, method: 'GET', authToken: token });
        return { handled: true, ok: res.ok, summary: 'Sentry hata kayıtları çekildi', output: res.output };
      }
      const mcpUrl = integ?.config.mcpUrl || 'https://mcp.sentry.dev/mcp';
      const rpcRes = await fetch(`${apiBase()}/api/mcp/call`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: mcpUrl, toolName: 'list_issues', args, authToken: token }),
      });
      const data = (await rpcRes.json()) as { ok: boolean; output?: string; error?: string };
      return {
        handled: true,
        ok: Boolean(data.ok),
        summary: 'Sentry MCP sorgusu',
        output: data.output || data.error || 'Sentry token veya organizasyon/proje bilgisi ayarlanmamış.',
      };
    }
    case 'supabase_query': {
      const integ = integrations.find((i) => i.id === 'supabase_mcp');
      const base = (integ?.config.projectUrl || '').replace(/\/+$/, '');
      const key = (integ?.config.apiKey || '').trim();
      const mgmtToken = (integ?.config.accessToken || '').trim();
      const hasOAuth = integ?.config.oauthConnected === 'true';

      if ((!base || !key) && hasOAuth) {
        const res = await callOAuthIntegrationHttp({
          provider: 'supabase',
          url: 'https://api.supabase.com/v1/projects',
          method: 'GET',
          fallbackToken: mgmtToken,
        });
        return { handled: true, ok: res.ok, summary: 'Supabase projeleri (OAuth)', output: res.output };
      }

      if (!base || !key) {
        return { handled: true, ok: false, summary: 'Supabase yapılandırılmamış', output: 'Tercihler -> Eklentiler bölümünden Supabase ile giriş yapın veya Project URL / Key girin.' };
      }
      const action = String(args.action || 'select');
      if (action === 'select' && args.table) {
        const res = await callIntegrationHttp({
          url: `${base}/rest/v1/${encodeURIComponent(String(args.table))}?select=*&limit=25`,
          method: 'GET',
          authToken: key,
          headers: { apikey: key },
        });
        return { handled: true, ok: res.ok, summary: `Supabase: ${String(args.table)}`, output: res.output };
      }
      const res = await callIntegrationHttp({
        url: `${base}/rest/v1/`,
        method: 'GET',
        authToken: key,
        headers: { apikey: key },
      });
      return { handled: true, ok: res.ok, summary: 'Supabase şema özeti', output: res.output };
    }
    case 'db_inspect_query': {
      const integ = integrations.find((i) => i.id === 'db_connectors');
      const engine = integ?.config.engine || 'postgresql';
      const conn = (integ?.config.connectionString || '').trim();
      const target = String(args.sqlOrCollection || '');
      if (engine === 'firebase' && conn) {
        const res = await callIntegrationHttp({
          url: `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(conn)}/databases/(default)/documents/${target.replace(/^\/+/, '')}`,
          method: 'GET',
          authToken: integ?.config.authSecret || '',
        });
        return { handled: true, ok: res.ok, summary: `Firestore: ${target}`, output: res.output };
      }
      return {
        handled: true,
        ok: Boolean(conn),
        summary: `${engine.toUpperCase()} bağlantı bilgisi`,
        output: conn
          ? `Bağlı hedef: ${engine} (${conn.replace(/:[^:@/]+@/, ':***@')}). Doğrudan SQL yürütmek için run_terminal üzerinden psql/sqlite3 kullanabilirsiniz.`
          : 'Veritabanı bağlantı adresi henüz yapılandırılmamış.',
      };
    }
    case 'deploy_ops': {
      const integ = integrations.find((i) => i.id === 'vercel_cloudflare');
      const action = String(args.action || 'list_deployments');
      const token = (integ?.config.apiToken || '').trim();
      const hasVercelOAuth = (integ?.config.platform || 'vercel') === 'vercel' && (integ?.config.oauthConnected === 'true' || Boolean(token));
      const hook = (integ?.config.deployHookUrl || '').trim();
      if (action === 'trigger_deploy' && hook) {
        const res = await callIntegrationHttp({ url: hook, method: 'POST', body: {} });
        return { handled: true, ok: res.ok, summary: 'Deploy hook tetiklendi', output: res.output };
      }
      if (hasVercelOAuth) {
        const depId = String(args.deploymentId || '').trim();
        const url = depId
          ? `https://api.vercel.com/v2/deployments/${encodeURIComponent(depId)}/events`
          : `https://api.vercel.com/v6/deployments?limit=8${integ?.config.projectId ? `&projectId=${encodeURIComponent(integ.config.projectId)}` : ''}`;
        const res = await callOAuthIntegrationHttp({
          provider: 'vercel',
          url,
          method: 'GET',
          fallbackToken: token,
        });
        return { handled: true, ok: res.ok, summary: 'Vercel deploy bilgisi', output: res.output };
      }
      return {
        handled: true,
        ok: false,
        summary: 'Deploy ayarı eksik',
        output: 'Tercihler -> Eklentiler -> Vercel & Cloudflare içinden tarayıcı ile bağlanın veya Token/Hook girin.',
      };
    }
    case 'browser_automate': {
      const integ = integrations.find((i) => i.id === 'playwright_devtools');
      const targetUrl = String(args.url || integ?.config.targetBaseUrl || '').trim();
      const mcpUrl = (integ?.config.mcpUrl || '').trim();
      if (mcpUrl) {
        const rpcRes = await fetch(`${apiBase()}/api/mcp/call`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: mcpUrl, toolName: String(args.action || 'navigate'), args: { ...args, url: targetUrl } }),
        });
        const data = (await rpcRes.json()) as { ok: boolean; output?: string; error?: string };
        return { handled: true, ok: Boolean(data.ok), summary: `Browser MCP: ${targetUrl}`, output: data.output || data.error || '' };
      }
      if (!targetUrl) {
        return { handled: true, ok: false, summary: 'URL eksik', output: 'Test edilecek hedef URL belirtin.' };
      }
      const page = await fetchWebPageContent(targetUrl);
      return {
        handled: true,
        ok: page.ok,
        summary: page.ok ? `Sayfa kontrolü: ${page.title || targetUrl}` : `Sayfa açılamadı: ${targetUrl}`,
        output: page.ok ? `Başlık: ${page.title}\n\n${page.content}` : page.error || 'Açılamadı',
      };
    }
    case 'figma_inspect': {
      const integ = integrations.find((i) => i.id === 'figma_mcp');
      const token = (integ?.config.accessToken || '').trim();
      let fileKey = String(args.fileKey || integ?.config.defaultFileKey || '').trim();
      const urlMatch = fileKey.match(/figma\.com\/(?:file|design)\/([a-zA-Z0-9]+)/);
      if (urlMatch) fileKey = urlMatch[1];
      if (!token || !fileKey) {
        return { handled: true, ok: false, summary: 'Figma token/dosya eksik', output: 'Figma Personal Access Token ve File Key ayarlanmalıdır.' };
      }
      const nodeId = String(args.nodeId || '').trim();
      const url = nodeId
        ? `https://api.figma.com/v1/files/${encodeURIComponent(fileKey)}/nodes?ids=${encodeURIComponent(nodeId)}`
        : `https://api.figma.com/v1/files/${encodeURIComponent(fileKey)}?depth=2`;
      const res = await callIntegrationHttp({ url, method: 'GET', authToken: token, apiKeyHeader: 'X-Figma-Token' });
      return { handled: true, ok: res.ok, summary: `Figma incelendi: ${fileKey}`, output: res.output };
    }
    case 'issue_tracker_sync': {
      const integ = integrations.find((i) => i.id === 'issue_trackers');
      const platform = integ?.config.platform || 'linear';
      const token = (integ?.config.apiKey || '').trim();
      const hasOAuth = integ?.config.oauthConnected === 'true' || Boolean(token);
      if (!hasOAuth) {
        return { handled: true, ok: false, summary: 'Görev panosu bağlı değil', output: 'Linear/Notion OAuth ile giriş yapın veya API anahtarı girin.' };
      }
      if (platform === 'linear') {
        const res = await callOAuthIntegrationHttp({
          provider: 'linear',
          url: 'https://api.linear.app/graphql',
          method: 'POST',
          fallbackToken: token,
          apiKeyHeader: 'Authorization',
          body: { query: '{ issues(first: 10) { nodes { id identifier title state { name } description } } }' },
        });
        return { handled: true, ok: res.ok, summary: 'Linear görevleri çekildi', output: res.output };
      }
      if (platform === 'notion' && integ?.config.workspaceTarget) {
        const res = await callOAuthIntegrationHttp({
          provider: 'notion',
          url: `https://api.notion.com/v1/databases/${encodeURIComponent(integ.config.workspaceTarget)}/query`,
          method: 'POST',
          fallbackToken: token,
          headers: { 'Notion-Version': '2022-06-28' },
          body: { page_size: 10 },
        });
        return { handled: true, ok: res.ok, summary: 'Notion görevleri çekildi', output: res.output };
      }
      if (platform === 'notion') {
        const res = await callOAuthIntegrationHttp({
          provider: 'notion',
          url: 'https://api.notion.com/v1/search',
          method: 'POST',
          fallbackToken: token,
          headers: { 'Notion-Version': '2022-06-28' },
          body: { page_size: 10 },
        });
        return { handled: true, ok: res.ok, summary: 'Notion içerikleri arandı', output: res.output };
      }
      return {
        handled: true,
        ok: false,
        summary: 'Platform bilgisi eksik',
        output: 'Platform hedef ID veya domain bilgisini doldurun.',
      };
    }
    case 'notify_webhook': {
      const msg = String(args.message || 'OpenCode bildirim').trim();
      const ok = await sendIntegrationNotification(integrations, msg);
      return {
        handled: true,
        ok,
        summary: ok ? 'Bildirim gönderildi' : 'Bildirim gönderilemedi',
        output: ok ? `Mesaj iletildi: "${msg}"` : 'Discord Webhook veya Telegram Bot Token + Chat ID kontrol edin.',
      };
    }
    default:
      return { handled: false, ok: false, summary: '', output: '' };
  }
}
