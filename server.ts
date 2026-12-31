import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { exec, execFile } from 'child_process';
import fs from 'fs/promises';
import os from 'os';
import cookieParser from 'cookie-parser';
import { createServer as createViteServer } from 'vite';
import {
  consumePendingState,
  createAuthorizationRequest,
  deleteSession,
  exchangeCodeForProviderToken,
  getAppUrl,
  getOrCreateSession,
  getProviderCredentials,
  getRedirectUri,
  getSession,
  isAllowedRequestOrigin,
  isOAuthProviderId,
  isSecureCookieContext,
  OAUTH_PROVIDERS,
  OAuthProviderId,
  renderOAuthCallbackHtml,
  resolveAccountLabel,
} from './server/oauthHelpers';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const UBUNTU_URL =
  'https://cdimage.ubuntu.com/ubuntu-base/releases/24.04/release/ubuntu-base-24.04.4-base-amd64.tar.gz';
const UBUNTU_DIR = path.join(os.tmpdir(), 'opencode_ubuntu');
const UBUNTU_TAR = path.join(os.tmpdir(), 'ubuntu-base-24.04.4-base-amd64.tar.gz');
const UBUNTU_MARKER = path.join(UBUNTU_DIR, '.opencode_ubuntu_ready');

interface UbuntuState {
  installing: boolean;
  progress: number;
  progressText: string;
  error: string | null;
}

const ubuntuState: UbuntuState = {
  installing: false,
  progress: 0,
  progressText: '',
  error: null,
};

async function isUbuntuInstalled(): Promise<{ installed: boolean; version: string; sizeMb: number }> {
  try {
    await fs.access(UBUNTU_MARKER);
    let version = 'Ubuntu 24.04.4 LTS';
    try {
      const osRel = await fs.readFile(path.join(UBUNTU_DIR, 'etc/os-release'), 'utf-8');
      const m = osRel.match(/PRETTY_NAME="([^"]+)"/);
      if (m) version = m[1];
    } catch {
      // keep default
    }
    let sizeMb = 0;
    try {
      const out = await new Promise<string>((resolve) => {
        exec(`du -sm "${UBUNTU_DIR}" 2>/dev/null | cut -f1`, (err, stdout) => {
          resolve(err ? '0' : stdout.trim());
        });
      });
      sizeMb = parseInt(out, 10) || 0;
    } catch {
      sizeMb = 0;
    }
    return { installed: true, version, sizeMb };
  } catch {
    return { installed: false, version: 'Ubuntu 24.04.4 LTS', sizeMb: 0 };
  }
}

async function getHostInfo(): Promise<{ osName: string; pythonVersion: string; nodeVersion: string }> {
  let osName = `${os.type()} ${os.release()}`;
  try {
    const osRel = await fs.readFile('/etc/os-release', 'utf-8');
    const m = osRel.match(/PRETTY_NAME="([^"]+)"/);
    if (m) osName = m[1];
  } catch {
    // ignore
  }
  const pythonVersion = await new Promise<string>((resolve) => {
    exec('python3 --version 2>&1 || python --version 2>&1', (err, stdout) => {
      resolve(err ? 'Yok' : stdout.trim());
    });
  });
  return { osName, pythonVersion, nodeVersion: process.version };
}

function isAllowedProxyUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    // Allow external LLM endpoints; block container metadata IPs
    const host = parsed.hostname.toLowerCase();
    if (host === '169.254.169.254' || host === 'metadata.google.internal') return false;
    return true;
  } catch {
    return false;
  }
}

async function syncFilesToDir(baseDir: string, files: unknown) {
  if (!Array.isArray(files)) return;
  for (const file of files) {
    if (file && typeof file.path === 'string' && typeof file.content === 'string') {
      const safeRel = file.path.replace(/^[/\\]+/, '');
      const fullPath = path.resolve(baseDir, safeRel);
      if (!fullPath.startsWith(path.resolve(baseDir))) continue;
      await fs.mkdir(path.dirname(fullPath), { recursive: true });
      await fs.writeFile(fullPath, file.content, 'utf-8');
    }
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(cookieParser());
  app.use(express.json({ limit: '15mb' }));

  // Built-in server health check (no Termux needed)
  app.get('/api/health', async (_req, res) => {
    try {
      const [host, ubuntu] = await Promise.all([getHostInfo(), isUbuntuInstalled()]);
      res.json({
        ok: true,
        mode: 'builtin_linux',
        ...host,
        ubuntuInstalled: ubuntu.installed,
        ubuntuVersion: ubuntu.version,
        ubuntuSizeMb: ubuntu.sizeMb,
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: (err as Error).message });
    }
  });

  // Ubuntu rootfs status
  app.get('/api/ubuntu/status', async (_req, res) => {
    const info = await isUbuntuInstalled();
    res.json({
      ...info,
      installing: ubuntuState.installing,
      progress: info.installed ? 100 : ubuntuState.progress,
      progressText: ubuntuState.progressText,
      error: ubuntuState.error,
      path: UBUNTU_DIR,
    });
  });

  // Download & unpack official Ubuntu 24.04.4 LTS base rootfs (runs unprivileged via user namespace)
  app.post('/api/ubuntu/install', async (_req, res) => {
    const existing = await isUbuntuInstalled();
    if (existing.installed) {
      return res.json({ ok: true, alreadyInstalled: true, ...existing });
    }
    if (ubuntuState.installing) {
      return res.json({ ok: true, installing: true, progress: ubuntuState.progress, progressText: ubuntuState.progressText });
    }

    ubuntuState.installing = true;
    ubuntuState.progress = 5;
    ubuntuState.progressText = 'Ubuntu 24.04.4 LTS arşivi indiriliyor (~30 MB)...';
    ubuntuState.error = null;

    res.json({ ok: true, started: true });

    // Run download & extract asynchronously so UI can poll live status
    (async () => {
      try {
        await fs.rm(UBUNTU_DIR, { recursive: true, force: true });
        await fs.mkdir(UBUNTU_DIR, { recursive: true });
        await fs.mkdir(path.join(UBUNTU_DIR, 'workspace'), { recursive: true });

        await new Promise<void>((resolve, reject) => {
          execFile('curl', ['-fSL', '--max-time', '120', '-o', UBUNTU_TAR, UBUNTU_URL], (err, _out, stderr) => {
            if (err) return reject(new Error(`İndirme başarısız: ${stderr || err.message}`));
            resolve();
          });
        });

        ubuntuState.progress = 55;
        ubuntuState.progressText = 'Ubuntu dosya sistemi çıkartılıyor...';

        // Extract ignoring device nodes & ownership changes (not allowed without root)
        await new Promise<void>((resolve, reject) => {
          execFile(
            'tar',
            [
              '-xzf',
              UBUNTU_TAR,
              '-C',
              UBUNTU_DIR,
              '--no-same-owner',
              '--no-same-permissions',
              '--exclude=dev/*',
              '--exclude=./dev/*',
            ],
            { maxBuffer: 10 * 1024 * 1024 },
            (err, _out, stderr) => {
              if (err) {
                const msg = stderr || err.message;
                // tar may warn on special nodes; check if /bin/sh exists
                fs.access(path.join(UBUNTU_DIR, 'bin/sh'))
                  .then(() => resolve())
                  .catch(() => reject(new Error(`Arşiv çıkartma hatası: ${msg}`)));
                return;
              }
              resolve();
            }
          );
        });

        ubuntuState.progress = 85;
        ubuntuState.progressText = 'Ağ (DNS) ve çalışma alanı yapılandırılıyor...';

        await fs.mkdir(path.join(UBUNTU_DIR, 'dev'), { recursive: true });
        await fs.mkdir(path.join(UBUNTU_DIR, 'proc'), { recursive: true });
        await fs.mkdir(path.join(UBUNTU_DIR, 'sys'), { recursive: true });
        await fs.mkdir(path.join(UBUNTU_DIR, 'tmp'), { recursive: true });
        await fs.mkdir(path.join(UBUNTU_DIR, 'etc'), { recursive: true });
        try {
          const resolv = await fs.readFile('/etc/resolv.conf', 'utf-8');
          await fs.writeFile(path.join(UBUNTU_DIR, 'etc/resolv.conf'), resolv, 'utf-8');
        } catch {
          await fs.writeFile(path.join(UBUNTU_DIR, 'etc/resolv.conf'), 'nameserver 1.1.1.1\nnameserver 8.8.8.8\n', 'utf-8');
        }

        await fs.writeFile(UBUNTU_MARKER, new Date().toISOString(), 'utf-8');
        await fs.rm(UBUNTU_TAR, { force: true });

        ubuntuState.progress = 100;
        ubuntuState.progressText = 'Ubuntu 24.04.4 LTS hazır!';
        ubuntuState.installing = false;
      } catch (err) {
        ubuntuState.error = (err as Error).message;
        ubuntuState.progressText = 'Kurulum başarısız oldu.';
        ubuntuState.installing = false;
      }
    })();
  });

  app.post('/api/ubuntu/remove', async (_req, res) => {
    try {
      await fs.rm(UBUNTU_DIR, { recursive: true, force: true });
      await fs.rm(UBUNTU_TAR, { force: true });
      ubuntuState.installing = false;
      ubuntuState.progress = 0;
      ubuntuState.progressText = '';
      ubuntuState.error = null;
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ ok: false, error: (err as Error).message });
    }
  });

  // Real terminal execution endpoint supporting host Linux/Python AND downloaded Ubuntu 24.04 rootfs
  app.post('/api/terminal/exec', async (req, res) => {
    const startTime = Date.now();
    try {
      const { command, cwd, files, envMode } = req.body;
      if (!command || typeof command !== 'string') {
        return res.status(400).json({ error: 'Komut zorunludur' });
      }

      if (envMode === 'ubuntu') {
        const info = await isUbuntuInstalled();
        if (!info.installed) {
          return res.json({
            ok: false,
            command,
            output:
              'Ubuntu ortamı henüz kurulmadı. Terminal üst çubuğundaki "Ubuntu İndir" butonuna tıklayın (tek tıkla ~30 MB Ubuntu 24.04.4 LTS kurulur).',
            exitCode: 1,
            durationMs: Date.now() - startTime,
          });
        }

        const wsDir = path.join(UBUNTU_DIR, 'workspace');
        await fs.mkdir(wsDir, { recursive: true });
        await syncFilesToDir(wsDir, files);

        const wrappedCmd = `cd /workspace && ${command}`;
        const child = execFile(
          'unshare',
          [
            '-U',
            '-r',
            '-m',
            'chroot',
            UBUNTU_DIR,
            '/usr/bin/env',
            '-i',
            'HOME=/root',
            'USER=root',
            'TERM=xterm-256color',
            'LANG=C.UTF-8',
            'PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
            'PYTHONUNBUFFERED=1',
            '/bin/sh',
            '-c',
            wrappedCmd,
          ],
          { timeout: 30000, maxBuffer: 10 * 1024 * 1024 },
          (error, stdout, stderr) => {
            if (res.headersSent) return;
            const durationMs = Date.now() - startTime;
            const exitCode = error ? (typeof error.code === 'number' ? error.code : 1) : 0;
            const out = (stdout || '') + (stderr ? (stdout ? '\n' : '') + stderr : '');
            res.json({
              ok: exitCode === 0,
              command,
              envMode: 'ubuntu',
              stdout: stdout || '',
              stderr: stderr || '',
              output: out || (exitCode === 0 ? '(Çıktı yok)' : 'Komut hata ile sonlandı'),
              exitCode,
              durationMs,
            });
          }
        );
        child.on('error', (err) => {
          if (res.headersSent) return;
          res.json({
            ok: false,
            command,
            output: `Ubuntu çalıştırma hatası: ${err.message}`,
            exitCode: 1,
            durationMs: Date.now() - startTime,
          });
        });
        return;
      }

      // Host Linux environment (Python 3.11, Node 22, full shell)
      const safeSub = typeof cwd === 'string' && cwd.startsWith('/workspace') ? cwd : path.join(os.tmpdir(), 'opencode_ws');
      const workspaceDir = safeSub.startsWith('/workspace') ? path.join(os.tmpdir(), 'opencode_ws') : safeSub;
      await fs.mkdir(workspaceDir, { recursive: true });
      await syncFilesToDir(workspaceDir, files);

      exec(
        command,
        {
          cwd: workspaceDir,
          timeout: 30000,
          maxBuffer: 10 * 1024 * 1024,
          env: {
            ...process.env,
            PYTHONUNBUFFERED: '1',
            NODE_ENV: 'development',
          },
        },
        (error, stdout, stderr) => {
          if (res.headersSent) return;
          const durationMs = Date.now() - startTime;
          const exitCode = error ? (typeof error.code === 'number' ? error.code : 1) : 0;
          const out = (stdout || '') + (stderr ? (stdout ? '\n' : '') + stderr : '');
          res.json({
            ok: exitCode === 0,
            command,
            envMode: 'host',
            stdout: stdout || '',
            stderr: stderr || '',
            output: out || (exitCode === 0 ? '(Çıktı yok)' : 'Komut hata ile sonlandı'),
            exitCode,
            durationMs,
          });
        }
      );
    } catch (err) {
      if (res.headersSent) return;
      res.status(500).json({
        ok: false,
        command: req.body?.command || '',
        output: `Sunucu Hatası: ${(err as Error).message}`,
        exitCode: 1,
        durationMs: Date.now() - startTime,
      });
    }
  });

  // Universal server-side proxy for ALL external LLM providers (GET /models & POST chat/messages/SSE)
  app.post('/api/proxy', async (req, res) => {
    const abortController = new AbortController();
    // Node 18+/22: req 'close' fires right after POST body is consumed by express.json().
    // Use res 'close' with !res.writableEnded to detect actual client disconnect.
    res.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    try {
      const { url, method = 'POST', headers = {}, body } = req.body ?? {};
      if (!url || typeof url !== 'string' || !isAllowedProxyUrl(url)) {
        return res.status(400).json({ error: 'Geçerli bir http/https hedef URL gereklidir.' });
      }

      const upperMethod = String(method).toUpperCase();
      const sanitizedHeaders: Record<string, string> = {};
      if (headers && typeof headers === 'object') {
        for (const [k, v] of Object.entries(headers)) {
          const lower = k.toLowerCase();
          if (lower === 'host' || lower === 'content-length' || lower === 'origin' || lower === 'accept-encoding') continue;
          if (typeof v === 'string' && v.length > 0) {
            sanitizedHeaders[k] = v;
          }
        }
      }

      const fetchOpts: RequestInit = {
        method: upperMethod,
        headers: sanitizedHeaders,
        signal: abortController.signal,
      };
      if (upperMethod !== 'GET' && upperMethod !== 'HEAD' && body !== undefined) {
        if (!Object.keys(sanitizedHeaders).some((k) => k.toLowerCase() === 'content-type')) {
          sanitizedHeaders['Content-Type'] = 'application/json';
        }
        fetchOpts.body = typeof body === 'string' ? body : JSON.stringify(body);
      }

      const externalRes = await fetch(url, fetchOpts);

      res.status(externalRes.status);
      const ct = externalRes.headers.get('content-type') || 'application/json; charset=utf-8';
      res.setHeader('Content-Type', ct);
      res.setHeader('Cache-Control', 'no-cache');

      const reader = externalRes.body?.getReader();
      if (!reader) {
        const text = await externalRes.text();
        return res.send(text);
      }

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (res.writableEnded || res.destroyed) break;
        res.write(Buffer.from(value));
      }
      if (!res.writableEnded) res.end();
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        if (!res.headersSent && !res.destroyed) {
          res.status(504).json({ error: 'Proxy isteği zaman aşımına uğradı veya iptal edildi.' });
        }
        return;
      }
      console.error('Proxy error:', err);
      if (!res.headersSent) {
        res.status(502).json({ error: `Proxy bağlantı hatası: ${(err as Error).message}` });
      } else if (!res.writableEnded) {
        res.end();
      }
    }
  });

  // Helper: block private/loopback/metadata hosts to prevent SSRF in web fetch & integration proxy
  const isSafePublicHttpUrl = (rawUrl: string): boolean => {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
      const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
      if (
        host === 'localhost' ||
        host === '0.0.0.0' ||
        host === '::1' ||
        host === '::' ||
        host.endsWith('.local') ||
        host.endsWith('.internal') ||
        host === 'metadata.google.internal' ||
        /^127\./.test(host) ||
        /^10\./.test(host) ||
        /^169\.254\./.test(host) ||
        /^192\.168\./.test(host) ||
        /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
        /^fe80:/i.test(host) ||
        /^f[cd][0-9a-f]{2}:/i.test(host)
      ) {
        return false;
      }
      return true;
    } catch {
      return false;
    }
  };

  const decodeHtmlEntities = (s: string): string =>
    s
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&nbsp;/g, ' ')
      .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)));

  const stripHtmlTags = (s: string): string =>
    decodeHtmlEntities(
      s
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
        .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
    )
      .replace(/\s+/g, ' ')
      .trim();

  const extractDdgTargetUrl = (rawHref: string): string => {
    const clean = decodeHtmlEntities(rawHref.trim());
    if (clean.includes('uddg=')) {
      const m = clean.match(/[?&]uddg=([^&]+)/);
      if (m) {
        try {
          return decodeURIComponent(m[1]);
        } catch {
          return clean;
        }
      }
    }
    if (clean.startsWith('//')) return `https:${clean}`;
    return clean;
  };

  // Real web search endpoint (no API key required)
  app.post('/api/web-search', async (req, res) => {
    try {
      const query = String(req.body?.query || '').trim();
      const maxResults = Math.min(10, Math.max(1, Number(req.body?.maxResults) || 6));
      if (!query) {
        return res.status(400).json({ ok: false, error: 'Arama sorgusu boş olamaz.', results: [] });
      }

      const results: Array<{ title: string; url: string; snippet: string; source: string }> = [];

      // 1) DuckDuckGo HTML search
      try {
        const ddgRes = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
            'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7',
          },
          signal: AbortSignal.timeout(10000),
        });
        if (ddgRes.ok) {
          const html = await ddgRes.text();
          const linkRe = /class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
          const snipRe = /class="result__snippet"[^>]*>([\s\S]*?)<\/(?:a|div)>/gi;
          const links: Array<{ url: string; title: string }> = [];
          const snippets: string[] = [];
          let m: RegExpExecArray | null;
          while ((m = linkRe.exec(html)) !== null) {
            const url = extractDdgTargetUrl(m[1]);
            const title = stripHtmlTags(m[2]);
            if (url && title && isSafePublicHttpUrl(url)) {
              links.push({ url, title });
            }
          }
          while ((m = snipRe.exec(html)) !== null) {
            snippets.push(stripHtmlTags(m[1]));
          }
          for (let i = 0; i < links.length && results.length < maxResults; i++) {
            results.push({
              title: links[i].title,
              url: links[i].url,
              snippet: snippets[i] || '',
              source: 'duckduckgo',
            });
          }
        }
      } catch {
        // fall through to backup sources
      }

      // 2) Wikipedia fallback if DuckDuckGo returned fewer than 2 results
      if (results.length < 2) {
        try {
          const wikiRes = await fetch(
            `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&srlimit=${maxResults}`,
            {
              headers: { 'User-Agent': 'OpenCodeMobileAgent/1.0' },
              signal: AbortSignal.timeout(8000),
            }
          );
          if (wikiRes.ok) {
            const data = (await wikiRes.json()) as {
              query?: { search?: Array<{ title: string; snippet: string }> };
            };
            for (const item of data.query?.search || []) {
              if (results.length >= maxResults) break;
              results.push({
                title: item.title,
                url: `https://en.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/ /g, '_'))}`,
                snippet: stripHtmlTags(item.snippet || ''),
                source: 'wikipedia',
              });
            }
          }
        } catch {
          // ignore fallback error
        }
      }

      res.json({ ok: true, query, results });
    } catch (err) {
      res.status(500).json({ ok: false, error: (err as Error).message, results: [] });
    }
  });

  // Safe public webpage reader for agent context
  app.post('/api/web-fetch', async (req, res) => {
    try {
      const targetUrl = String(req.body?.url || '').trim();
      if (!isSafePublicHttpUrl(targetUrl)) {
        return res.status(400).json({ ok: false, error: 'Geçersiz veya izin verilmeyen URL.' });
      }
      const pageRes = await fetch(targetUrl, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,text/plain,application/json;q=0.9,*/*;q=0.5',
        },
        signal: AbortSignal.timeout(12000),
      });
      if (!pageRes.ok) {
        return res.status(pageRes.status).json({
          ok: false,
          error: `Sayfa açılamadı (HTTP ${pageRes.status}).`,
        });
      }
      const contentType = pageRes.headers.get('content-type') || '';
      const raw = await pageRes.text();
      const titleMatch = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const title = titleMatch ? stripHtmlTags(titleMatch[1]) : targetUrl;
      const cleaned = /html/i.test(contentType) ? stripHtmlTags(raw) : raw.trim();
      res.json({
        ok: true,
        url: targetUrl,
        title,
        content: cleaned.slice(0, 12000),
        truncated: cleaned.length > 12000,
      });
    } catch (err) {
      res.status(502).json({ ok: false, error: (err as Error).message });
    }
  });

  // Safe public GitHub file or repository tree downloader (used only when enabled in Settings)
  app.post('/api/github-download', async (req, res) => {
    try {
      const rawInput = String(req.body?.url || '').trim();
      const branchOverride = String(req.body?.branch || '').trim();
      const maxFiles = Math.min(40, Math.max(1, Number(req.body?.maxFiles) || 20));
      if (!rawInput) {
        return res.status(400).json({ ok: false, files: [], error: 'GitHub adresi gereklidir.' });
      }

      const ghHeaders = {
        'User-Agent': 'OpenCodeMobileAgent/1.0',
        Accept: 'application/vnd.github+json',
      };

      const isTextGitHubFile = (filePath: string): boolean =>
        /\.(ts|tsx|js|jsx|mjs|cjs|json|md|txt|css|scss|html|htm|xml|svg|py|java|kt|kts|gradle|properties|yml|yaml|toml|ini|env|sh|bat|sql|rs|go|c|cpp|h|hpp|csv|gitignore|dockerfile|conf|cfg)$/i.test(
          filePath
        ) || !filePath.split('/').pop()?.includes('.');

      // Case 1: direct raw.githubusercontent.com URL
      if (/^https?:\/\/raw\.githubusercontent\.com\//i.test(rawInput)) {
        const rawUrl = new URL(rawInput);
        const rawRes = await fetch(rawUrl.toString(), {
          headers: { 'User-Agent': 'OpenCodeMobileAgent/1.0' },
          signal: AbortSignal.timeout(12000),
        });
        if (!rawRes.ok) {
          return res.status(rawRes.status).json({ ok: false, files: [], error: `Dosya indirilemedi (HTTP ${rawRes.status}).` });
        }
        const content = await rawRes.text();
        const fileName = rawUrl.pathname.split('/').filter(Boolean).slice(3).join('/') || 'downloaded_file.txt';
        return res.json({
          ok: true,
          repo: rawUrl.pathname.split('/').filter(Boolean).slice(0, 2).join('/'),
          branch: rawUrl.pathname.split('/').filter(Boolean)[2] || '',
          files: [{ path: fileName, content: content.slice(0, 260000) }],
          skippedCount: 0,
        });
      }

      // Normalize owner/repo shorthand or github.com URL
      const normalizedUrl = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(rawInput)
        ? `https://github.com/${rawInput}`
        : rawInput;
      const parsed = new URL(normalizedUrl);
      if (parsed.hostname.toLowerCase() !== 'github.com' && parsed.hostname.toLowerCase() !== 'www.github.com') {
        return res.status(400).json({ ok: false, files: [], error: 'Sadece github.com veya raw.githubusercontent.com adresleri desteklenir.' });
      }

      const segs = parsed.pathname.replace(/\.git$/i, '').split('/').filter(Boolean);
      if (segs.length < 2) {
        return res.status(400).json({ ok: false, files: [], error: 'Geçerli bir GitHub sahip/repo adresi girin.' });
      }

      const owner = segs[0];
      const repo = segs[1];
      const kind = segs[2]; // undefined | 'blob' | 'tree'

      // Case 2: github.com/owner/repo/blob/<branch>/<path...>
      if (kind === 'blob' && segs.length >= 5) {
        const ref = branchOverride || segs[3];
        const filePath = segs.slice(4).join('/');
        const rawTarget = `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(ref)}/${filePath}`;
        const rawRes = await fetch(rawTarget, {
          headers: { 'User-Agent': 'OpenCodeMobileAgent/1.0' },
          signal: AbortSignal.timeout(12000),
        });
        if (!rawRes.ok) {
          return res.status(rawRes.status).json({ ok: false, files: [], error: `Dosya indirilemedi (HTTP ${rawRes.status}).` });
        }
        const content = await rawRes.text();
        return res.json({
          ok: true,
          repo: `${owner}/${repo}`,
          branch: ref,
          files: [{ path: filePath, content: content.slice(0, 260000) }],
          skippedCount: 0,
        });
      }

      // Case 3: Repository or subdirectory (/tree/<branch>/<subpath>)
      let branch = branchOverride || (kind === 'tree' && segs[3] ? segs[3] : '');
      const subPrefix = kind === 'tree' && segs.length > 4 ? `${segs.slice(4).join('/')}/` : '';

      if (!branch) {
        const metaRes = await fetch(`https://api.github.com/repos/${owner}/${repo}`, {
          headers: ghHeaders,
          signal: AbortSignal.timeout(10000),
        });
        if (!metaRes.ok) {
          return res.status(metaRes.status).json({ ok: false, files: [], error: `Repo bilgisi alınamadı (HTTP ${metaRes.status}).` });
        }
        const meta = (await metaRes.json()) as { default_branch?: string };
        branch = meta.default_branch || 'main';
      }

      const treeRes = await fetch(
        `https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
        { headers: ghHeaders, signal: AbortSignal.timeout(12000) }
      );
      if (!treeRes.ok) {
        return res.status(treeRes.status).json({ ok: false, files: [], error: `Repo dosya ağacı alınamadı (HTTP ${treeRes.status}).` });
      }

      const treeJson = (await treeRes.json()) as {
        tree?: Array<{ path?: string; type?: string; size?: number }>;
      };
      const candidates = (treeJson.tree || []).filter((entry) => {
        if (entry.type !== 'blob' || !entry.path) return false;
        if (subPrefix && !entry.path.startsWith(subPrefix)) return false;
        if (/(^|\/)(node_modules|\.git|dist|build|\.next|\.gradle|__pycache__)\//.test(entry.path)) return false;
        if ((entry.size || 0) > 256 * 1024) return false;
        return isTextGitHubFile(entry.path);
      });

      const chosen = candidates.slice(0, maxFiles);
      const skippedCount = Math.max(0, candidates.length - chosen.length);
      const files: Array<{ path: string; content: string }> = [];

      for (const item of chosen) {
        if (!item.path) continue;
        const rawTarget = `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(branch)}/${item.path}`;
        const fRes = await fetch(rawTarget, {
          headers: { 'User-Agent': 'OpenCodeMobileAgent/1.0' },
          signal: AbortSignal.timeout(10000),
        });
        if (fRes.ok) {
          const text = await fRes.text();
          files.push({ path: item.path, content: text });
        }
      }

      res.json({
        ok: true,
        repo: `${owner}/${repo}`,
        branch,
        files,
        skippedCount,
      });
    } catch (err) {
      res.status(502).json({ ok: false, files: [], error: (err as Error).message });
    }
  });

  // Helper to parse JSON or SSE payloads returned by Streamable-HTTP MCP servers
  const parseMcpRpcResponse = async (mcpRes: Response): Promise<Record<string, unknown> | null> => {
    const ct = (mcpRes.headers.get('content-type') || '').toLowerCase();
    const raw = await mcpRes.text();
    if (!raw.trim()) return null;
    if (ct.includes('text/event-stream') || raw.includes('\ndata:') || raw.startsWith('data:')) {
      const lines = raw.split('\n');
      let lastParsed: Record<string, unknown> | null = null;
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const payload = trimmed.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        try {
          lastParsed = JSON.parse(payload) as Record<string, unknown>;
        } catch {
          // ignore non-json SSE line
        }
      }
      return lastParsed;
    }
    try {
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return { rawText: raw };
    }
  };

  const buildSanitizedAuthHeaders = (
    authToken?: string,
    apiKeyHeader?: string,
    extraHeaders?: Record<string, unknown>
  ): Record<string, string> => {
    const out: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'User-Agent': 'OpenCodeMobileAgent/1.0',
    };
    if (extraHeaders && typeof extraHeaders === 'object') {
      for (const [k, v] of Object.entries(extraHeaders)) {
        const lower = k.toLowerCase();
        if (lower === 'host' || lower === 'content-length' || lower === 'origin') continue;
        if (typeof v === 'string' && v.trim()) out[k] = v.trim();
      }
    }
    if (authToken && authToken.trim()) {
      const headerName = apiKeyHeader && apiKeyHeader.trim() ? apiKeyHeader.trim() : 'Authorization';
      const val =
        headerName.toLowerCase() === 'authorization' && !/^bearer\s+/i.test(authToken.trim())
          ? `Bearer ${authToken.trim()}`
          : authToken.trim();
      out[headerName] = val;
    }
    return out;
  };

  const invokeRemoteMcp = async (
    url: string,
    method: string,
    paramsObj: Record<string, unknown>,
    authToken?: string,
    apiKeyHeader?: string,
    extraHeaders?: Record<string, unknown>
  ) => {
    const headers = buildSanitizedAuthHeaders(authToken, apiKeyHeader, extraHeaders);
    const rpcRes = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: Date.now(),
        method,
        params: paramsObj,
      }),
      signal: AbortSignal.timeout(15000),
    });

    const parsed = await parseMcpRpcResponse(rpcRes);
    const sessionId = rpcRes.headers.get('mcp-session-id');

    // Some MCP servers require initialize before tools/list or tools/call
    if ((!rpcRes.ok || parsed?.error) && method !== 'initialize') {
      const initRes = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2024-11-05',
            capabilities: {},
            clientInfo: { name: 'OpenCode', version: '1.0.0' },
          },
        }),
        signal: AbortSignal.timeout(12000),
      });
      if (initRes.ok) {
        const sid = initRes.headers.get('mcp-session-id') || sessionId;
        const nextHeaders = sid ? { ...headers, 'Mcp-Session-Id': sid } : headers;
        const retryRes = await fetch(url, {
          method: 'POST',
          headers: nextHeaders,
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 2,
            method,
            params: paramsObj,
          }),
          signal: AbortSignal.timeout(15000),
        });
        const retryJson = await parseMcpRpcResponse(retryRes);
        return { ok: retryRes.ok && !retryJson?.error, status: retryRes.status, data: retryJson };
      }
    }

    return { ok: rpcRes.ok && !parsed?.error, status: rpcRes.status, data: parsed };
  };

  // Remote MCP tool discovery (tools/list)
  app.post('/api/mcp/discover', async (req, res) => {
    try {
      const url = String(req.body?.url || '').trim();
      const authToken = typeof req.body?.authToken === 'string' ? req.body.authToken : '';
      const apiKeyHeader = typeof req.body?.apiKeyHeader === 'string' ? req.body.apiKeyHeader : 'Authorization';
      if (!isSafePublicHttpUrl(url)) {
        return res.status(400).json({ ok: false, tools: [], error: 'Geçerli bir herkese açık http/https MCP URL adresi girin.' });
      }
      const rpc = await invokeRemoteMcp(url, 'tools/list', {}, authToken, apiKeyHeader, req.body?.headers);
      if (!rpc.ok || !rpc.data) {
        const errMsg =
          (rpc.data?.error as { message?: string } | undefined)?.message ||
          `MCP sunucusu yanıt vermedi (HTTP ${rpc.status}).`;
        return res.status(rpc.status >= 400 ? rpc.status : 502).json({ ok: false, tools: [], error: errMsg });
      }
      const resultObj = (rpc.data.result as Record<string, unknown> | undefined) || rpc.data;
      const rawTools = Array.isArray(resultObj?.tools) ? resultObj.tools : [];
      const tools = rawTools
        .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object' && typeof (t as Record<string, unknown>).name === 'string'))
        .map((t) => ({
          name: String(t.name),
          description: typeof t.description === 'string' ? t.description : 'Uzak MCP aracı',
          inputSchema: t.inputSchema && typeof t.inputSchema === 'object' ? (t.inputSchema as Record<string, unknown>) : { type: 'object', properties: {} },
        }));
      return res.json({ ok: true, tools });
    } catch (err) {
      return res.status(502).json({ ok: false, tools: [], error: (err as Error).message });
    }
  });

  // Remote MCP tool invocation (tools/call)
  app.post('/api/mcp/call', async (req, res) => {
    try {
      const url = String(req.body?.url || '').trim();
      const toolName = String(req.body?.toolName || '').trim();
      const args = req.body?.args && typeof req.body.args === 'object' ? (req.body.args as Record<string, unknown>) : {};
      const authToken = typeof req.body?.authToken === 'string' ? req.body.authToken : '';
      const apiKeyHeader = typeof req.body?.apiKeyHeader === 'string' ? req.body.apiKeyHeader : 'Authorization';

      if (!isSafePublicHttpUrl(url) || !toolName) {
        return res.status(400).json({ ok: false, error: 'Geçerli MCP URL ve araç adı gereklidir.' });
      }
      const rpc = await invokeRemoteMcp(url, 'tools/call', { name: toolName, arguments: args }, authToken, apiKeyHeader, req.body?.headers);
      if (!rpc.ok || !rpc.data) {
        const errMsg =
          (rpc.data?.error as { message?: string } | undefined)?.message ||
          `MCP araç çağrısı başarısız (HTTP ${rpc.status}).`;
        return res.status(502).json({ ok: false, error: errMsg });
      }
      const resultObj = (rpc.data.result as Record<string, unknown> | undefined) || rpc.data;
      let output = '';
      if (Array.isArray(resultObj?.content)) {
        output = resultObj.content
          .map((c: unknown) => {
            if (c && typeof c === 'object' && 'text' in c) return String((c as { text: unknown }).text);
            return JSON.stringify(c);
          })
          .join('\n');
      } else {
        output = JSON.stringify(resultObj, null, 2);
      }
      return res.json({ ok: true, output: output.slice(0, 16000) });
    } catch (err) {
      return res.status(502).json({ ok: false, error: (err as Error).message });
    }
  });

  // OpenAPI / Swagger JSON fetcher & converter
  app.post('/api/integrations/openapi-parse', async (req, res) => {
    try {
      const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
      const rawJson = typeof req.body?.rawJson === 'string' ? req.body.rawJson.trim() : '';
      let specText = rawJson;

      if (!specText && url) {
        if (!isSafePublicHttpUrl(url)) {
          return res.status(400).json({ ok: false, tools: [], error: 'Geçerli bir OpenAPI JSON URL adresi girin.' });
        }
        const specRes = await fetch(url, {
          headers: { Accept: 'application/json, */*', 'User-Agent': 'OpenCodeMobileAgent/1.0' },
          signal: AbortSignal.timeout(12000),
        });
        if (!specRes.ok) {
          return res.status(specRes.status).json({ ok: false, tools: [], error: `OpenAPI şeması alınamadı (HTTP ${specRes.status}).` });
        }
        specText = await specRes.text();
      }

      if (!specText) {
        return res.status(400).json({ ok: false, tools: [], error: 'OpenAPI URL veya JSON içeriği gereklidir.' });
      }

      const spec = JSON.parse(specText) as {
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
      } else if (url) {
        baseUrl = new URL(url).origin;
      }

      const tools: Array<{
        name: string;
        description: string;
        endpointPath: string;
        httpMethod: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
        inputSchema: Record<string, unknown>;
      }> = [];

      const paths = spec.paths || {};
      for (const [p, methodsObj] of Object.entries(paths)) {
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

      return res.json({
        ok: true,
        title: spec.info?.title || 'OpenAPI Servisi',
        description: spec.info?.description || '',
        baseUrl: baseUrl.replace(/\/+$/, ''),
        tools,
      });
    } catch (err) {
      return res.status(400).json({ ok: false, tools: [], error: `JSON çözümleme hatası: ${(err as Error).message}` });
    }
  });

  // Safe Webhook / REST API / Built-in integration HTTP caller
  app.post('/api/integrations/http-call', async (req, res) => {
    try {
      const url = String(req.body?.url || '').trim();
      const method = String(req.body?.method || 'POST').toUpperCase();
      const authToken = typeof req.body?.authToken === 'string' ? req.body.authToken : '';
      const apiKeyHeader = typeof req.body?.apiKeyHeader === 'string' ? req.body.apiKeyHeader : 'Authorization';
      const body = req.body?.body;

      if (!isSafePublicHttpUrl(url)) {
        return res.status(400).json({ ok: false, error: 'Geçerli bir herkese açık http/https URL gereklidir.' });
      }
      if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
        return res.status(400).json({ ok: false, error: 'Desteklenmeyen HTTP metodu.' });
      }

      const headers = buildSanitizedAuthHeaders(authToken, apiKeyHeader, req.body?.headers);
      const fetchOpts: RequestInit = {
        method,
        headers,
        signal: AbortSignal.timeout(15000),
      };
      if (method !== 'GET' && body !== undefined) {
        fetchOpts.body = typeof body === 'string' ? body : JSON.stringify(body);
      }
      const extRes = await fetch(url, fetchOpts);
      const text = await extRes.text();
      return res.status(200).json({
        ok: extRes.ok,
        status: extRes.status,
        output: text.slice(0, 16000),
      });
    } catch (err) {
      return res.status(502).json({ ok: false, error: (err as Error).message });
    }
  });

  // Live grep.app open-source GitHub code search
  app.post('/api/integrations/grep', async (req, res) => {
    try {
      const query = String(req.body?.query || '').trim();
      const language = String(req.body?.language || '').trim();
      const repo = String(req.body?.repo || '').trim();
      if (!query) {
        return res.status(400).json({ ok: false, error: 'Arama sorgusu zorunludur.' });
      }
      const url = new URL('https://grep.app/api/search');
      url.searchParams.set('q', query);
      if (language) url.searchParams.set('f.lang', language);
      if (repo) url.searchParams.set('f.repo', repo);

      const gRes = await fetch(url.toString(), {
        headers: { 'User-Agent': 'OpenCodeMobileAgent/1.0', Accept: 'application/json' },
        signal: AbortSignal.timeout(10000),
      });

      if (gRes.ok) {
        const data = (await gRes.json()) as {
          hits?: {
            total?: number;
            hits?: Array<{
              repo?: { raw?: string };
              path?: { raw?: string };
              content?: { snippet?: string };
            }>;
          };
        };
        const hits = (data.hits?.hits || []).slice(0, 8).map((h) => ({
          repo: h.repo?.raw || '',
          path: h.path?.raw || '',
          snippet: stripHtmlTags(h.content?.snippet || '').slice(0, 400),
        }));
        return res.json({ ok: true, total: data.hits?.total || hits.length, hits });
      }

      // Fallback: GitHub public repository search API if grep.app rate limits
      const qParts = [query];
      if (language) qParts.push(`language:${language}`);
      if (repo) qParts.push(`repo:${repo}`);
      const ghRes = await fetch(
        `https://api.github.com/search/repositories?q=${encodeURIComponent(qParts.join(' '))}&per_page=5`,
        { headers: { 'User-Agent': 'OpenCodeMobileAgent/1.0', Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(10000) }
      );
      if (ghRes.ok) {
        const gh = (await ghRes.json()) as {
          items?: Array<{ full_name: string; description: string; html_url: string }>;
        };
        const hits = (gh.items || []).map((i) => ({
          repo: i.full_name,
          path: i.html_url,
          snippet: i.description || '',
        }));
        return res.json({ ok: true, total: hits.length, hits });
      }

      return res.status(502).json({ ok: false, error: `Grep arama başarısız (HTTP ${gRes.status}).` });
    } catch (err) {
      return res.status(502).json({ ok: false, error: (err as Error).message });
    }
  });

  // Live Context7 documentation lookup
  app.post('/api/integrations/context7', async (req, res) => {
    try {
      const library = String(req.body?.library || '').trim();
      const topic = String(req.body?.topic || '').trim();
      const mcpUrl = String(req.body?.mcpUrl || 'https://mcp.context7.com/mcp').trim();
      const apiKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';

      if (!library) {
        return res.status(400).json({ ok: false, error: 'Kütüphane adı gereklidir.' });
      }
      if (!isSafePublicHttpUrl(mcpUrl)) {
        return res.status(400).json({ ok: false, error: 'Geçersiz Context7 MCP URL.' });
      }

      // 1) Try official Context7 REST search/docs endpoint or MCP server
      try {
        const resolveRpc = await invokeRemoteMcp(
          mcpUrl,
          'tools/call',
          { name: 'resolve-library-id', arguments: { libraryName: library } },
          apiKey,
          'Authorization'
        );
        if (resolveRpc.ok && resolveRpc.data) {
          const textOut = JSON.stringify(resolveRpc.data.result || resolveRpc.data);
          const idMatch = textOut.match(/\/[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+/);
          if (idMatch) {
            const docsRpc = await invokeRemoteMcp(
              mcpUrl,
              'tools/call',
              {
                name: 'get-library-docs',
                arguments: {
                  context7CompatibleLibraryID: idMatch[0],
                  topic: topic || undefined,
                  tokens: 4000,
                },
              },
              apiKey,
              'Authorization'
            );
            if (docsRpc.ok && docsRpc.data) {
              return res.json({
                ok: true,
                libraryId: idMatch[0],
                content: JSON.stringify(docsRpc.data.result || docsRpc.data).slice(0, 14000),
              });
            }
          }
        }
      } catch {
        // fallback to npm/github docs summary below
      }

      // Fallback: npm registry metadata & README excerpt for JS/TS packages
      const npmRes = await fetch(`https://registry.npmjs.org/${encodeURIComponent(library)}`, {
        signal: AbortSignal.timeout(8000),
      });
      if (npmRes.ok) {
        const pkg = (await npmRes.json()) as {
          name?: string;
          description?: string;
          'dist-tags'?: { latest?: string };
          readme?: string;
        };
        return res.json({
          ok: true,
          libraryId: pkg.name || library,
          content: [
            `Paket: ${pkg.name || library} (latest: ${pkg['dist-tags']?.latest || '-'})`,
            pkg.description || '',
            '',
            (pkg.readme || '').slice(0, 8000),
          ].join('\n'),
        });
      }

      return res.status(404).json({ ok: false, error: `"${library}" için dokümantasyon bulunamadı.` });
    } catch (err) {
      return res.status(502).json({ ok: false, error: (err as Error).message });
    }
  });

  const cookieSecureFlag = (req: express.Request): boolean =>
    Boolean(req.secure || req.headers['x-forwarded-proto'] === 'https' || isSecureCookieContext());

  const SESSION_COOKIE_NAME = 'oauth_session';
  const STATE_NONCE_COOKIE_NAME = 'oauth_state_nonce';

  // List available OAuth providers and current session connection flags (no secrets)
  app.get('/api/auth/providers', (req, res) => {
    const sid = typeof req.cookies?.[SESSION_COOKIE_NAME] === 'string' ? req.cookies[SESSION_COOKIE_NAME] : undefined;
    const session = getSession(sid);
    const providers: Record<
      string,
      {
        configured: boolean;
        supportsDeviceFlow: boolean;
        connected: boolean;
        accountLabel?: string;
        connectedAt?: number;
      }
    > = {};

    for (const id of Object.keys(OAUTH_PROVIDERS) as OAuthProviderId[]) {
      const creds = getProviderCredentials(id);
      const tokenRec = session?.providers[id];
      providers[id] = {
        configured: creds.configured || (id === 'github' && Boolean(creds.clientId)),
        supportsDeviceFlow: id === 'github',
        connected: Boolean(tokenRec?.accessToken),
        accountLabel: tokenRec?.accountLabel,
        connectedAt: tokenRec?.connectedAt,
      };
    }

    res.json({
      ok: true,
      appUrl: getAppUrl(),
      redirectUri: getRedirectUri(),
      providers,
    });
  });

  // Current OAuth session status
  app.get('/api/auth/status', (req, res) => {
    const sid = typeof req.cookies?.[SESSION_COOKIE_NAME] === 'string' ? req.cookies[SESSION_COOKIE_NAME] : undefined;
    const session = getSession(sid);
    const connectedProviders: Record<string, { connected: boolean; accountLabel: string; connectedAt: number }> = {};
    if (session) {
      for (const [k, rec] of Object.entries(session.providers)) {
        if (rec?.accessToken) {
          connectedProviders[k] = {
            connected: true,
            accountLabel: rec.accountLabel,
            connectedAt: rec.connectedAt,
          };
        }
      }
    }
    res.json({
      ok: true,
      authenticated: Object.keys(connectedProviders).length > 0,
      providers: connectedProviders,
    });
  });

  // Initiate browser OAuth flow (returns direct provider URL & binds state/nonce cookie)
  app.get('/api/auth/url', (req, res) => {
    const providerRaw = String(req.query?.provider || '').trim().toLowerCase();
    if (!isOAuthProviderId(providerRaw)) {
      return res.status(400).json({ ok: false, error: 'Desteklenmeyen OAuth sağlayıcısı.' });
    }

    const reqResult = createAuthorizationRequest(providerRaw);
    if (!reqResult.ok) {
      return res.status(200).json({
        ok: false,
        provider: providerRaw,
        missingConfig: reqResult.missingConfig,
        error: reqResult.error,
        redirectUri: getRedirectUri(),
      });
    }

    const secure = cookieSecureFlag(req);
    res.cookie(STATE_NONCE_COOKIE_NAME, reqResult.nonce, {
      httpOnly: true,
      secure,
      sameSite: secure ? 'none' : 'lax',
      path: '/auth/callback',
      maxAge: 10 * 60 * 1000,
    });

    return res.json({
      ok: true,
      provider: providerRaw,
      url: reqResult.url,
    });
  });

  // OAuth callback handler (handles both /auth/callback and /auth/callback/ before Vite middleware)
  app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
    const secure = cookieSecureFlag(req);
    const nonceCookie =
      typeof req.cookies?.[STATE_NONCE_COOKIE_NAME] === 'string'
        ? req.cookies[STATE_NONCE_COOKIE_NAME]
        : undefined;

    res.clearCookie(STATE_NONCE_COOKIE_NAME, {
      httpOnly: true,
      secure,
      sameSite: secure ? 'none' : 'lax',
      path: '/auth/callback',
    });

    const oauthError = typeof req.query?.error === 'string' ? req.query.error : '';
    const oauthErrorDesc =
      typeof req.query?.error_description === 'string' ? req.query.error_description : '';
    if (oauthError) {
      return res.status(400).send(
        renderOAuthCallbackHtml({
          ok: false,
          errorMessage: oauthErrorDesc || `Sağlayıcı yetkilendirmeyi reddetti (${oauthError}).`,
        })
      );
    }

    const code = typeof req.query?.code === 'string' ? req.query.code : '';
    const state = typeof req.query?.state === 'string' ? req.query.state : '';
    if (!code || !state) {
      return res.status(400).send(
        renderOAuthCallbackHtml({
          ok: false,
          errorMessage: 'Yetkilendirme kodu veya state parametresi eksik.',
        })
      );
    }

    const check = consumePendingState(state, nonceCookie);
    if (!check.ok) {
      return res.status(400).send(
        renderOAuthCallbackHtml({
          ok: false,
          errorMessage: check.error,
        })
      );
    }

    try {
      const tokenRecord = await exchangeCodeForProviderToken(check.record, code);
      const existingSid =
        typeof req.cookies?.[SESSION_COOKIE_NAME] === 'string'
          ? req.cookies[SESSION_COOKIE_NAME]
          : undefined;
      const session = getOrCreateSession(existingSid);
      session.providers[check.record.provider] = tokenRecord;

      res.cookie(SESSION_COOKIE_NAME, session.sessionId, {
        httpOnly: true,
        secure,
        sameSite: secure ? 'none' : 'lax',
        path: '/',
        maxAge: 30 * 24 * 60 * 60 * 1000,
      });

      return res.status(200).send(
        renderOAuthCallbackHtml({
          ok: true,
          provider: check.record.provider,
          accountLabel: tokenRecord.accountLabel,
        })
      );
    } catch (err) {
      return res.status(500).send(
        renderOAuthCallbackHtml({
          ok: false,
          provider: check.record.provider,
          errorMessage: `Token takası tamamlanamadı: ${(err as Error).message}`,
        })
      );
    }
  });

  // Disconnect one provider or clear entire OAuth session
  app.post('/api/auth/logout', (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      return res.status(403).json({ ok: false, error: 'İzin verilmeyen istek kaynağı.' });
    }
    const sid = typeof req.cookies?.[SESSION_COOKIE_NAME] === 'string' ? req.cookies[SESSION_COOKIE_NAME] : undefined;
    const providerRaw = typeof req.body?.provider === 'string' ? req.body.provider.trim().toLowerCase() : '';
    const session = getSession(sid);

    if (session) {
      if (providerRaw && isOAuthProviderId(providerRaw)) {
        delete session.providers[providerRaw];
      } else {
        deleteSession(sid);
      }
    }

    if (!providerRaw || !session || Object.keys(session.providers).length === 0) {
      const secure = cookieSecureFlag(req);
      res.clearCookie(SESSION_COOKIE_NAME, {
        httpOnly: true,
        secure,
        sameSite: secure ? 'none' : 'lax',
        path: '/',
      });
    }

    return res.json({ ok: true });
  });

  // GitHub Device Flow: Step 1 (start & receive user_code + verification_uri)
  app.post('/api/oauth/github/device/start', async (req, res) => {
    try {
      const clientIdOverride = typeof req.body?.clientId === 'string' ? req.body.clientId.trim() : '';
      const clientId = clientIdOverride || (process.env['GITHUB_CLIENT_ID'] || '').trim();
      if (!clientId) {
        return res.status(200).json({
          ok: false,
          missingClientId: true,
          error: 'GitHub Device Flow için GITHUB_CLIENT_ID tanımlanmamış.',
        });
      }

      const params = new URLSearchParams();
      params.set('client_id', clientId);
      params.set('scope', 'repo read:user user:email');

      const ghRes = await fetch('https://github.com/login/device/code', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'OpenCodeMobileAgent/1.0',
        },
        body: params.toString(),
        signal: AbortSignal.timeout(12000),
      });

      const data = (await ghRes.json()) as Record<string, unknown>;
      if (!ghRes.ok || typeof data.device_code !== 'string') {
        return res.status(400).json({
          ok: false,
          error: String(data.error_description || data.error || 'GitHub cihaz kodu alınamadı.'),
        });
      }

      return res.json({
        ok: true,
        device_code: data.device_code,
        user_code: data.user_code,
        verification_uri: data.verification_uri || 'https://github.com/login/device',
        expires_in: Number(data.expires_in) || 900,
        interval: Number(data.interval) || 5,
      });
    } catch (err) {
      return res.status(502).json({ ok: false, error: (err as Error).message });
    }
  });

  // GitHub Device Flow: Step 2 (poll access token; stores token securely in HttpOnly session cookie)
  app.post('/api/oauth/github/device/poll', async (req, res) => {
    try {
      if (req.headers.origin && !isAllowedRequestOrigin(req.headers.origin)) {
        return res.status(403).json({ ok: false, error: 'İzin verilmeyen istek kaynağı.' });
      }
      const deviceCode = typeof req.body?.deviceCode === 'string' ? req.body.deviceCode.trim() : '';
      const clientIdOverride = typeof req.body?.clientId === 'string' ? req.body.clientId.trim() : '';
      const clientId = clientIdOverride || (process.env['GITHUB_CLIENT_ID'] || '').trim();
      if (!deviceCode || !clientId) {
        return res.status(400).json({ ok: false, error: 'Eksik deviceCode veya clientId.' });
      }

      const params = new URLSearchParams();
      params.set('client_id', clientId);
      params.set('device_code', deviceCode);
      params.set('grant_type', 'urn:ietf:params:oauth:grant-type:device_code');

      const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'OpenCodeMobileAgent/1.0',
        },
        body: params.toString(),
        signal: AbortSignal.timeout(12000),
      });
      const data = (await tokenRes.json()) as Record<string, unknown>;

      if (typeof data.error === 'string' && data.error) {
        return res.json({
          ok: true,
          status: data.error === 'authorization_pending' || data.error === 'slow_down' ? data.error : 'error',
          error: String(data.error_description || data.error),
          interval: typeof data.interval === 'number' ? data.interval : undefined,
        });
      }

      if (typeof data.access_token !== 'string' || !data.access_token) {
        return res.status(400).json({ ok: false, status: 'error', error: 'Access token alınamadı.' });
      }

      const accessToken = data.access_token;
      const accountLabel = await resolveAccountLabel('github', accessToken);
      const existingSid =
        typeof req.cookies?.[SESSION_COOKIE_NAME] === 'string'
          ? req.cookies[SESSION_COOKIE_NAME]
          : undefined;
      const session = getOrCreateSession(existingSid);
      session.providers.github = {
        provider: 'github',
        accessToken,
        tokenType: typeof data.token_type === 'string' ? data.token_type : 'bearer',
        accountLabel,
        connectedAt: Date.now(),
      };

      const secure = cookieSecureFlag(req);
      res.cookie(SESSION_COOKIE_NAME, session.sessionId, {
        httpOnly: true,
        secure,
        sameSite: secure ? 'none' : 'lax',
        path: '/',
        maxAge: 30 * 24 * 60 * 60 * 1000,
      });

      // Fetch user's repositories immediately
      const reposRes = await fetch('https://api.github.com/user/repos?sort=updated&per_page=15', {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'OpenCodeMobileAgent/1.0',
        },
        signal: AbortSignal.timeout(10000),
      });
      let repos: Array<{ full_name: string; private: boolean; default_branch: string }> = [];
      if (reposRes.ok) {
        const rawRepos = (await reposRes.json()) as Array<{
          full_name?: string;
          private?: boolean;
          default_branch?: string;
        }>;
        repos = rawRepos
          .filter((r) => Boolean(r.full_name))
          .slice(0, 15)
          .map((r) => ({
            full_name: String(r.full_name),
            private: Boolean(r.private),
            default_branch: String(r.default_branch || 'main'),
          }));
      }

      return res.json({
        ok: true,
        status: 'authorized',
        accountLabel,
        repos,
      });
    } catch (err) {
      return res.status(502).json({ ok: false, error: (err as Error).message });
    }
  });

  // Fetch authenticated GitHub repos from server HttpOnly OAuth session
  app.get('/api/oauth/github/repos', async (req, res) => {
    try {
      const sid = typeof req.cookies?.[SESSION_COOKIE_NAME] === 'string' ? req.cookies[SESSION_COOKIE_NAME] : undefined;
      const session = getSession(sid);
      const token = session?.providers.github?.accessToken;
      if (!token) {
        return res.status(401).json({ ok: false, error: 'GitHub OAuth oturumu bulunamadı.' });
      }
      const reposRes = await fetch('https://api.github.com/user/repos?sort=updated&per_page=15', {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'OpenCodeMobileAgent/1.0',
        },
        signal: AbortSignal.timeout(10000),
      });
      if (!reposRes.ok) {
        return res.status(reposRes.status).json({ ok: false, error: `GitHub repo listesi alınamadı (HTTP ${reposRes.status}).` });
      }
      const rawRepos = (await reposRes.json()) as Array<{
        full_name?: string;
        private?: boolean;
        default_branch?: string;
      }>;
      const repos = rawRepos
        .filter((r) => Boolean(r.full_name))
        .slice(0, 15)
        .map((r) => ({
          full_name: String(r.full_name),
          private: Boolean(r.private),
          default_branch: String(r.default_branch || 'main'),
        }));
      return res.json({
        ok: true,
        accountLabel: session?.providers.github?.accountLabel || '',
        repos,
      });
    } catch (err) {
      return res.status(502).json({ ok: false, error: (err as Error).message });
    }
  });

  // Authenticated integration HTTP proxy using server-side HttpOnly OAuth session token
  app.post('/api/integrations/oauth-call', async (req, res) => {
    try {
      if (!isAllowedRequestOrigin(req.headers.origin)) {
        return res.status(403).json({ ok: false, error: 'İzin verilmeyen istek kaynağı.' });
      }
      const providerRaw = String(req.body?.provider || '').trim().toLowerCase();
      const url = String(req.body?.url || '').trim();
      const method = String(req.body?.method || 'GET').toUpperCase();
      const apiKeyHeader = typeof req.body?.apiKeyHeader === 'string' ? req.body.apiKeyHeader : 'Authorization';
      const body = req.body?.body;

      if (!isOAuthProviderId(providerRaw)) {
        return res.status(400).json({ ok: false, error: 'Geçersiz OAuth sağlayıcısı.' });
      }
      if (!isSafePublicHttpUrl(url)) {
        return res.status(400).json({ ok: false, error: 'Geçersiz hedef URL.' });
      }
      if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
        return res.status(400).json({ ok: false, error: 'Desteklenmeyen HTTP metodu.' });
      }

      const sid = typeof req.cookies?.[SESSION_COOKIE_NAME] === 'string' ? req.cookies[SESSION_COOKIE_NAME] : undefined;
      const session = getSession(sid);
      const token = session?.providers[providerRaw]?.accessToken;
      if (!token) {
        return res.status(401).json({ ok: false, error: `${OAUTH_PROVIDERS[providerRaw].displayName} OAuth oturumu bağlı değil.` });
      }

      const headers = buildSanitizedAuthHeaders(token, apiKeyHeader, req.body?.headers);
      const fetchOpts: RequestInit = {
        method,
        headers,
        signal: AbortSignal.timeout(15000),
      };
      if (method !== 'GET' && body !== undefined) {
        fetchOpts.body = typeof body === 'string' ? body : JSON.stringify(body);
      }

      const extRes = await fetch(url, fetchOpts);
      const text = await extRes.text();
      return res.json({
        ok: extRes.ok,
        status: extRes.status,
        output: text.slice(0, 16000),
      });
    } catch (err) {
      return res.status(502).json({ ok: false, error: (err as Error).message });
    }
  });

  const isProduction = process.env.NODE_ENV === 'production';

  if (isProduction) {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    // Create Vite server in middleware mode
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });

    // Use vite's connect instance as middleware
    app.use(vite.middlewares);
  }

  const PORT = 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
