export interface WebSearchResult {
  title: string;
  url: string;
  snippet: string;
  source?: string;
}

export interface WebSearchResponse {
  ok: boolean;
  query: string;
  results: WebSearchResult[];
  error?: string;
}

export interface WebFetchResponse {
  ok: boolean;
  url: string;
  title?: string;
  content?: string;
  truncated?: boolean;
  error?: string;
}

export interface GitHubDownloadedFile {
  path: string;
  content: string;
}

export interface GitHubDownloadResponse {
  ok: boolean;
  repo?: string;
  branch?: string;
  files: GitHubDownloadedFile[];
  skippedCount?: number;
  error?: string;
}

export interface AndroidWebBridge {
  searchWeb: (query: string, maxResults: number) => string; // JSON WebSearchResponse
  fetchWebPage: (url: string) => string; // JSON WebFetchResponse
  downloadFromGitHub?: (url: string, branch: string, maxFiles: number) => string; // JSON GitHubDownloadResponse
  openExternalBrowser?: (url: string) => boolean;
  copyToClipboard?: (text: string) => boolean;
  githubDeviceStart?: (clientId: string, scope: string) => string;
  githubDevicePoll?: (clientId: string, deviceCode: string) => string;
  githubFetchUserRepos?: (accessToken: string) => string;
  startHttpStream?: (requestId: string, requestJson: string) => boolean;
  cancelHttpStream?: (requestId: string) => boolean;
  httpRequestSync?: (requestJson: string) => string;
}

declare global {
  interface Window {
    AndroidWeb?: AndroidWebBridge;
    __androidHttpInitialized?: boolean;
    __onAndroidHttpHeader?: (requestId: string, status: number, statusText: string, headersJson: string) => void;
    __onAndroidHttpChunk?: (requestId: string, base64Chunk: string) => void;
    __onAndroidHttpDone?: (requestId: string) => void;
    __onAndroidHttpError?: (requestId: string, errorMsg: string) => void;
  }
}

export function hasAndroidWebBridge(): boolean {
  return typeof window !== 'undefined' && Boolean(window.AndroidWeb);
}

/**
 * Runs a real web search via the native Android APK bridge (when available)
 * or the built-in `/api/web-search` endpoint.
 */
export async function performWebSearch(
  query: string,
  maxResults = 6
): Promise<WebSearchResponse> {
  const cleanQuery = query.trim();
  if (!cleanQuery) {
    return { ok: false, query: '', results: [], error: 'Arama sorgusu boş.' };
  }

  // 1) Native Android APK bridge (direct HttpURLConnection, zero CORS)
  if (hasAndroidWebBridge() && window.AndroidWeb) {
    try {
      const raw = window.AndroidWeb.searchWeb(cleanQuery, maxResults);
      return JSON.parse(raw) as WebSearchResponse;
    } catch (err) {
      return {
        ok: false,
        query: cleanQuery,
        results: [],
        error: (err as Error).message,
      };
    }
  }

  // 2) Built-in server route
  try {
    const res = await fetch('/api/web-search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: cleanQuery, maxResults }),
    });
    const data = (await res.json()) as WebSearchResponse;
    if (!res.ok) {
      return {
        ok: false,
        query: cleanQuery,
        results: [],
        error: data.error || `HTTP ${res.status}`,
      };
    }
    return data;
  } catch (err) {
    return {
      ok: false,
      query: cleanQuery,
      results: [],
      error: (err as Error).message || 'Web arama bağlantısı kurulamadı.',
    };
  }
}

/**
 * Reads and extracts clean text content from a public HTTP/HTTPS webpage.
 */
export async function fetchWebPageContent(url: string): Promise<WebFetchResponse> {
  const cleanUrl = url.trim();
  if (!/^https?:\/\//i.test(cleanUrl)) {
    return { ok: false, url: cleanUrl, error: 'Sadece http:// veya https:// adresleri okunabilir.' };
  }

  if (hasAndroidWebBridge() && window.AndroidWeb) {
    try {
      const raw = window.AndroidWeb.fetchWebPage(cleanUrl);
      return JSON.parse(raw) as WebFetchResponse;
    } catch (err) {
      return { ok: false, url: cleanUrl, error: (err as Error).message };
    }
  }

  try {
    const res = await fetch('/api/web-fetch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: cleanUrl }),
    });
    const data = (await res.json()) as WebFetchResponse;
    if (!res.ok) {
      return {
        ok: false,
        url: cleanUrl,
        error: data.error || `HTTP ${res.status}`,
      };
    }
    return data;
  } catch (err) {
    return {
      ok: false,
      url: cleanUrl,
      error: (err as Error).message || 'Web sayfası alınamadı.',
    };
  }
}

export function formatWebSearchResults(resp: WebSearchResponse): string {
  if (!resp.ok) {
    return `Web araması başarısız: ${resp.error || 'Bilinmeyen hata'}`;
  }
  if (!resp.results || resp.results.length === 0) {
    return `"${resp.query}" için sonuç bulunamadı.`;
  }
  return resp.results
    .map(
      (r, idx) =>
        `${idx + 1}. **${r.title}**\n   URL: ${r.url}${r.snippet ? `\n   Özet: ${r.snippet}` : ''}`
    )
    .join('\n\n');
}

/**
 * Downloads raw file(s) or public repository text files from GitHub
 * via the native Android APK bridge or built-in `/api/github-download` endpoint.
 */
export async function downloadFromGitHub(
  url: string,
  branch = '',
  maxFiles = 20
): Promise<GitHubDownloadResponse> {
  const cleanUrl = url.trim();
  if (!cleanUrl) {
    return { ok: false, files: [], error: 'GitHub URL veya sahip/repo adı gereklidir.' };
  }
  const safeLimit = Math.min(40, Math.max(1, Math.round(maxFiles || 20)));

  if (hasAndroidWebBridge() && window.AndroidWeb?.downloadFromGitHub) {
    try {
      const raw = window.AndroidWeb.downloadFromGitHub(cleanUrl, branch.trim(), safeLimit);
      return JSON.parse(raw) as GitHubDownloadResponse;
    } catch (err) {
      return { ok: false, files: [], error: (err as Error).message };
    }
  }

  try {
    const res = await fetch('/api/github-download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: cleanUrl, branch: branch.trim(), maxFiles: safeLimit }),
    });
    const data = (await res.json()) as GitHubDownloadResponse;
    if (!res.ok) {
      return {
        ok: false,
        files: [],
        error: data.error || `HTTP ${res.status}`,
      };
    }
    return data;
  } catch (err) {
    return {
      ok: false,
      files: [],
      error: (err as Error).message || 'GitHub indirme isteği başarısız oldu.',
    };
  }
}
