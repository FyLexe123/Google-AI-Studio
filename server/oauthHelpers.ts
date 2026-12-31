import crypto from 'crypto';

export type OAuthProviderId =
  | 'github'
  | 'supabase'
  | 'vercel'
  | 'linear'
  | 'notion'
  | 'huggingface';

export interface OAuthProviderConfig {
  id: OAuthProviderId;
  displayName: string;
  authUrl: string;
  tokenUrl: string;
  scope: string;
  envClientId: string;
  envClientSecret: string;
  pkce?: boolean;
  basicAuth?: boolean;
  extraAuthParams?: Record<string, string>;
  userInfoUrl?: string;
}

export const OAUTH_PROVIDERS: Record<OAuthProviderId, OAuthProviderConfig> = {
  github: {
    id: 'github',
    displayName: 'GitHub',
    authUrl: 'https://github.com/login/oauth/authorize',
    tokenUrl: 'https://github.com/login/oauth/access_token',
    scope: 'repo read:user user:email',
    envClientId: 'GITHUB_CLIENT_ID',
    envClientSecret: 'GITHUB_CLIENT_SECRET',
    userInfoUrl: 'https://api.github.com/user',
  },
  supabase: {
    id: 'supabase',
    displayName: 'Supabase',
    authUrl: 'https://api.supabase.com/v1/oauth/authorize',
    tokenUrl: 'https://api.supabase.com/v1/oauth/token',
    scope: 'all',
    envClientId: 'SUPABASE_CLIENT_ID',
    envClientSecret: 'SUPABASE_CLIENT_SECRET',
    pkce: true,
  },
  vercel: {
    id: 'vercel',
    displayName: 'Vercel',
    authUrl: 'https://vercel.com/oauth/authorize',
    tokenUrl: 'https://api.vercel.com/v2/oauth/access_token',
    scope: '',
    envClientId: 'VERCEL_CLIENT_ID',
    envClientSecret: 'VERCEL_CLIENT_SECRET',
    userInfoUrl: 'https://api.vercel.com/v2/user',
  },
  linear: {
    id: 'linear',
    displayName: 'Linear',
    authUrl: 'https://linear.app/oauth/authorize',
    tokenUrl: 'https://api.linear.app/oauth/token',
    scope: 'read,write',
    envClientId: 'LINEAR_CLIENT_ID',
    envClientSecret: 'LINEAR_CLIENT_SECRET',
  },
  notion: {
    id: 'notion',
    displayName: 'Notion',
    authUrl: 'https://api.notion.com/v1/oauth/authorize',
    tokenUrl: 'https://api.notion.com/v1/oauth/token',
    scope: '',
    envClientId: 'NOTION_CLIENT_ID',
    envClientSecret: 'NOTION_CLIENT_SECRET',
    basicAuth: true,
    extraAuthParams: { owner: 'user' },
  },
  huggingface: {
    id: 'huggingface',
    displayName: 'Hugging Face',
    authUrl: 'https://huggingface.co/oauth/authorize',
    tokenUrl: 'https://huggingface.co/oauth/token',
    scope: 'openid profile read-repos',
    envClientId: 'HUGGINGFACE_CLIENT_ID',
    envClientSecret: 'HUGGINGFACE_CLIENT_SECRET',
    pkce: true,
    userInfoUrl: 'https://huggingface.co/oauth/userinfo',
  },
};

export function isOAuthProviderId(value: string): value is OAuthProviderId {
  return value in OAUTH_PROVIDERS;
}

export interface PendingOAuthState {
  state: string;
  nonceHash: string;
  provider: OAuthProviderId;
  createdAt: number;
  codeVerifier?: string;
}

export interface ConnectedOAuthToken {
  provider: OAuthProviderId;
  accessToken: string;
  refreshToken?: string;
  tokenType: string;
  accountLabel: string;
  connectedAt: number;
  expiresAt?: number;
}

export interface OAuthSessionRecord {
  sessionId: string;
  createdAt: number;
  providers: Partial<Record<OAuthProviderId, ConnectedOAuthToken>>;
}

interface GlobalOAuthStore {
  pendingStates: Map<string, PendingOAuthState>;
  sessions: Map<string, OAuthSessionRecord>;
}

const STORE_KEY = Symbol.for('opencode.oauth.globalStore.v1');
const MAX_PENDING_STATES = 500;
const MAX_SESSIONS = 1000;
const PENDING_STATE_TTL_MS = 10 * 60 * 1000;

const g = globalThis as unknown as Record<symbol, GlobalOAuthStore | undefined>;
const oauthStore: GlobalOAuthStore =
  g[STORE_KEY] ??
  (g[STORE_KEY] = {
    pendingStates: new Map<string, PendingOAuthState>(),
    sessions: new Map<string, OAuthSessionRecord>(),
  });

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || '';
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (trimmed && trimmed !== 'MY_APP_URL' && /^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return 'http://localhost:3000';
}

export function getRedirectUri(): string {
  return `${getAppUrl()}/auth/callback`;
}

export function isSecureCookieContext(): boolean {
  return getAppUrl().startsWith('https://');
}

export function isAllowedRequestOrigin(originHeader?: string): boolean {
  if (!originHeader) return false;
  try {
    const reqOrigin = new URL(originHeader).origin;
    const configuredOrigin = new URL(getAppUrl()).origin;
    if (reqOrigin === configuredOrigin) return true;
    const host = new URL(reqOrigin).hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1') return true;
    return false;
  } catch {
    return false;
  }
}

export function hashNonce(nonce: string): string {
  return crypto.createHash('sha256').update(nonce).digest('hex');
}

function toBase64Url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function prunePendingStates() {
  const now = Date.now();
  for (const [k, v] of oauthStore.pendingStates.entries()) {
    if (now - v.createdAt > PENDING_STATE_TTL_MS) {
      oauthStore.pendingStates.delete(k);
    }
  }
  while (oauthStore.pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = oauthStore.pendingStates.keys().next().value;
    if (!oldestKey) break;
    oauthStore.pendingStates.delete(oldestKey);
  }
}

export function getProviderCredentials(provider: OAuthProviderId): {
  clientId: string;
  clientSecret: string;
  configured: boolean;
} {
  const cfg = OAUTH_PROVIDERS[provider];
  const clientId = (process.env[cfg.envClientId] || '').trim();
  const clientSecret = (process.env[cfg.envClientSecret] || '').trim();
  return {
    clientId,
    clientSecret,
    configured: Boolean(clientId && clientSecret),
  };
}

export function createAuthorizationRequest(provider: OAuthProviderId): {
  ok: true;
  url: string;
  nonce: string;
} | {
  ok: false;
  error: string;
  missingConfig: boolean;
} {
  const cfg = OAUTH_PROVIDERS[provider];
  const creds = getProviderCredentials(provider);
  if (!creds.configured) {
    return {
      ok: false,
      missingConfig: true,
      error: `${cfg.displayName} OAuth için sunucu ortamında ${cfg.envClientId} ve ${cfg.envClientSecret} tanımlanmamış.`,
    };
  }

  prunePendingStates();
  const state = crypto.randomBytes(24).toString('hex');
  const nonce = crypto.randomBytes(24).toString('hex');
  const nonceHash = hashNonce(nonce);

  let codeVerifier: string | undefined;
  let codeChallenge: string | undefined;
  if (cfg.pkce) {
    codeVerifier = toBase64Url(crypto.randomBytes(32));
    codeChallenge = toBase64Url(crypto.createHash('sha256').update(codeVerifier).digest());
  }

  oauthStore.pendingStates.set(state, {
    state,
    nonceHash,
    provider,
    createdAt: Date.now(),
    codeVerifier,
  });

  const url = new URL(cfg.authUrl);
  url.searchParams.set('client_id', creds.clientId);
  url.searchParams.set('redirect_uri', getRedirectUri());
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('state', state);
  if (cfg.scope) {
    url.searchParams.set('scope', cfg.scope);
  }
  if (codeChallenge) {
    url.searchParams.set('code_challenge', codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
  }
  if (cfg.extraAuthParams) {
    for (const [k, v] of Object.entries(cfg.extraAuthParams)) {
      url.searchParams.set(k, v);
    }
  }

  return { ok: true, url: url.toString(), nonce };
}

export function consumePendingState(
  state: string,
  nonceCookie: string | undefined
): { ok: true; record: PendingOAuthState } | { ok: false; error: string } {
  if (!state || !nonceCookie) {
    return { ok: false, error: 'Eksik CSRF state veya tarayıcı doğrulama çerezi.' };
  }
  const record = oauthStore.pendingStates.get(state);
  oauthStore.pendingStates.delete(state);
  if (!record) {
    return { ok: false, error: 'OAuth oturumu geçersiz veya süresi dolmuş.' };
  }
  if (Date.now() - record.createdAt > PENDING_STATE_TTL_MS) {
    return { ok: false, error: 'OAuth yetkilendirme süresi doldu. Lütfen tekrar deneyin.' };
  }
  const incomingHash = hashNonce(nonceCookie);
  const a = Buffer.from(incomingHash, 'utf8');
  const b = Buffer.from(record.nonceHash, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, error: 'Tarayıcı CSRF eşleşmesi doğrulanamadı.' };
  }
  return { ok: true, record };
}

export async function exchangeCodeForProviderToken(
  record: PendingOAuthState,
  code: string
): Promise<ConnectedOAuthToken> {
  const cfg = OAUTH_PROVIDERS[record.provider];
  const creds = getProviderCredentials(record.provider);
  if (!creds.configured) {
    throw new Error(`${cfg.displayName} OAuth istemci kimlik bilgileri eksik.`);
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': 'OpenCodeMobileAgent/1.0',
  };
  let bodyStr = '';

  if (cfg.basicAuth) {
    const basic = Buffer.from(`${creds.clientId}:${creds.clientSecret}`, 'utf8').toString('base64');
    headers['Authorization'] = `Basic ${basic}`;
    headers['Content-Type'] = 'application/json';
    bodyStr = JSON.stringify({
      grant_type: 'authorization_code',
      code,
      redirect_uri: getRedirectUri(),
    });
  } else {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    const params = new URLSearchParams();
    params.set('grant_type', 'authorization_code');
    params.set('code', code);
    params.set('redirect_uri', getRedirectUri());
    params.set('client_id', creds.clientId);
    params.set('client_secret', creds.clientSecret);
    if (record.codeVerifier) {
      params.set('code_verifier', record.codeVerifier);
    }
    bodyStr = params.toString();
  }

  const tokenRes = await fetch(cfg.tokenUrl, {
    method: 'POST',
    headers,
    body: bodyStr,
    signal: AbortSignal.timeout(15000),
  });
  const rawText = await tokenRes.text();
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    const usp = new URLSearchParams(rawText);
    parsed = Object.fromEntries(usp.entries());
  }

  if (!tokenRes.ok || typeof parsed.access_token !== 'string' || !parsed.access_token) {
    const errMsg =
      (typeof parsed.error_description === 'string' && parsed.error_description) ||
      (typeof parsed.error === 'string' && parsed.error) ||
      `Token alımı başarısız (HTTP ${tokenRes.status})`;
    throw new Error(errMsg);
  }

  const accessToken = parsed.access_token;
  const accountLabel = await resolveAccountLabel(record.provider, accessToken, parsed);

  return {
    provider: record.provider,
    accessToken,
    refreshToken: typeof parsed.refresh_token === 'string' ? parsed.refresh_token : undefined,
    tokenType: typeof parsed.token_type === 'string' ? parsed.token_type : 'Bearer',
    accountLabel,
    connectedAt: Date.now(),
    expiresAt:
      typeof parsed.expires_in === 'number' ? Date.now() + parsed.expires_in * 1000 : undefined,
  };
}

export async function resolveAccountLabel(
  provider: OAuthProviderId,
  accessToken: string,
  tokenPayload?: Record<string, unknown>
): Promise<string> {
  try {
    if (provider === 'notion') {
      const ws = tokenPayload?.workspace_name;
      if (typeof ws === 'string' && ws.trim()) return ws.trim();
      return 'Notion Workspace';
    }
    const cfg = OAUTH_PROVIDERS[provider];
    if (cfg.userInfoUrl) {
      const res = await fetch(cfg.userInfoUrl, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/json',
          'User-Agent': 'OpenCodeMobileAgent/1.0',
        },
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        const info = (await res.json()) as Record<string, unknown>;
        if (provider === 'vercel' && info.user && typeof info.user === 'object') {
          const u = info.user as Record<string, unknown>;
          return String(u.username || u.email || u.name || 'Vercel Hesabı');
        }
        const label =
          info.login || info.preferred_username || info.username || info.name || info.email;
        if (typeof label === 'string' && label.trim()) {
          return provider === 'github' ? `@${label.trim()}` : label.trim();
        }
      }
    }
  } catch {
    // non-fatal
  }
  return `${OAUTH_PROVIDERS[provider].displayName} Bağlı`;
}

export function getOrCreateSession(existingId?: string): OAuthSessionRecord {
  if (existingId && oauthStore.sessions.has(existingId)) {
    return oauthStore.sessions.get(existingId)!;
  }
  while (oauthStore.sessions.size >= MAX_SESSIONS) {
    const oldest = oauthStore.sessions.keys().next().value;
    if (!oldest) break;
    oauthStore.sessions.delete(oldest);
  }
  const sessionId = crypto.randomBytes(32).toString('hex');
  const rec: OAuthSessionRecord = {
    sessionId,
    createdAt: Date.now(),
    providers: {},
  };
  oauthStore.sessions.set(sessionId, rec);
  return rec;
}

export function getSession(sessionId?: string): OAuthSessionRecord | null {
  if (!sessionId) return null;
  return oauthStore.sessions.get(sessionId) ?? null;
}

export function deleteSession(sessionId?: string) {
  if (sessionId) oauthStore.sessions.delete(sessionId);
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderOAuthCallbackHtml(params: {
  ok: boolean;
  provider?: OAuthProviderId;
  accountLabel?: string;
  errorMessage?: string;
}): string {
  const payload = JSON.stringify({
    type: params.ok ? 'OAUTH_AUTH_SUCCESS' : 'OAUTH_AUTH_ERROR',
    provider: params.provider || '',
    accountLabel: params.accountLabel || '',
    error: params.errorMessage || '',
  }).replace(/</g, '\\u003c');

  const titleText = params.ok
    ? 'Yetkilendirme Tamamlandı'
    : 'Yetkilendirme Başarısız';
  const bodyText = params.ok
    ? `${escapeHtml(params.accountLabel || params.provider || 'Servis')} hesabı bağlandı. Bu pencere otomatik kapanacak; kapanmazsa kapatıp uygulamaya dönebilirsiniz.`
    : escapeHtml(params.errorMessage || 'OAuth yetkilendirmesi tamamlanamadı.');

  return `<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(titleText)}</title>
  <style>
    body { margin:0; font-family: system-ui, sans-serif; background:#09090b; color:#e4e4e7; display:flex; align-items:center; justify-content:center; min-height:100vh; padding:24px; }
    .card { max-width:420px; width:100%; border:1px solid #27272a; border-radius:14px; background:#141417; padding:20px; text-align:center; }
    h1 { font-size:16px; margin:0 0 8px; color:${params.ok ? '#34d399' : '#f87171'}; }
    p { font-size:13px; line-height:1.5; color:#a1a1aa; margin:0 0 14px; }
    button { background:#27272a; color:#f4f4f5; border:1px solid #3f3f46; border-radius:8px; padding:8px 14px; font-size:12px; cursor:pointer; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${escapeHtml(titleText)}</h1>
    <p>${bodyText}</p>
    <button onclick="window.close()">Pencereyi Kapat</button>
  </div>
  <script>
    (function() {
      var data = ${payload};
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(data, window.location.origin);
        }
      } catch (e) {}
      setTimeout(function() { window.close(); }, 350);
    })();
  </script>
</body>
</html>`;
}
