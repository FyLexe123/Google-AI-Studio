import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { exec, execFile } from 'child_process';
import fs from 'fs/promises';
import os from 'os';
import { createServer as createViteServer } from 'vite';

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

  // Helper: block private/loopback/metadata hosts to prevent SSRF in web fetch
  const isSafePublicHttpUrl = (rawUrl: string): boolean => {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
      const host = parsed.hostname.toLowerCase();
      if (
        host === 'localhost' ||
        host === '0.0.0.0' ||
        host === '::1' ||
        host.endsWith('.local') ||
        host === 'metadata.google.internal' ||
        /^127\./.test(host) ||
        /^10\./.test(host) ||
        /^169\.254\./.test(host) ||
        /^192\.168\./.test(host) ||
        /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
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

  // Create Vite server in middleware mode
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'spa',
  });

  // Use vite's connect instance as middleware
  app.use(vite.middlewares);

  const PORT = 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
