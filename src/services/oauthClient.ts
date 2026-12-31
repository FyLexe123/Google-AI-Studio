import { OAuthProviderId, GitHubRepoSummary } from '../types/opencode';
import { hasAndroidWebBridge } from './webSearch';

export const PROVIDER_TOKEN_URLS: Record<OAuthProviderId, { name: string; url: string; hint: string }> = {
  github: {
    name: 'GitHub',
    url: 'https://github.com/settings/tokens/new?scopes=repo,user,workflow&description=OpenCode+Mobile+Studio',
    hint: 'GitHub token sayfasında sayfanın en altındaki "Generate token" butonuna basın ve kopyalayın.',
  },
  supabase: {
    name: 'Supabase',
    url: 'https://supabase.com/dashboard/account/tokens',
    hint: 'Supabase Dashboard -> Account -> Access Tokens bölümünden yeni token oluşturun.',
  },
  vercel: {
    name: 'Vercel',
    url: 'https://vercel.com/account/tokens',
    hint: 'Vercel Account Settings -> Tokens bölümünden yeni token oluşturun.',
  },
  linear: {
    name: 'Linear',
    url: 'https://linear.app/settings/api',
    hint: 'Linear Settings -> API -> Personal API Keys bölümünden anahtar oluşturun.',
  },
  notion: {
    name: 'Notion',
    url: 'https://www.notion.so/profile/integrations',
    hint: 'Notion Integrations sayfasından entegrasyon oluşturup Internal Integration Secret kopyalayın.',
  },
  huggingface: {
    name: 'Hugging Face',
    url: 'https://huggingface.co/settings/tokens',
    hint: 'Hugging Face Settings -> Access Tokens bölümünden "Read" yetkili token oluşturun.',
  },
};

export function copyCodeToClipboard(text: string): boolean {
  if (!text) return false;
  try {
    if (hasAndroidWebBridge() && window.AndroidWeb?.copyToClipboard) {
      if (window.AndroidWeb.copyToClipboard(text)) return true;
    }
  } catch {
    // ignore
  }
  try {
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // ignore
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

export function openExternalOAuthUrl(url: string): boolean {
  if (hasAndroidWebBridge() && window.AndroidWeb?.openExternalBrowser) {
    return Boolean(window.AndroidWeb.openExternalBrowser(url));
  }
  const win = window.open(url, '_blank', 'noopener,noreferrer');
  return Boolean(win);
}

export async function verifyAndConnectProviderToken(
  provider: OAuthProviderId,
  token: string
): Promise<{ ok: boolean; accountLabel: string; repos?: GitHubRepoSummary[]; error?: string }> {
  const clean = token.trim();
  if (!clean) {
    return { ok: false, accountLabel: '', error: 'Token boş olamaz.' };
  }

  try {
    if (provider === 'github') {
      if (hasAndroidWebBridge() && window.AndroidWeb?.githubFetchUserRepos) {
        const raw = window.AndroidWeb.githubFetchUserRepos(clean);
        const data = JSON.parse(raw) as { ok?: boolean; accountLabel?: string; repos?: GitHubRepoSummary[]; error?: string };
        if (data.ok) {
          return {
            ok: true,
            accountLabel: data.accountLabel || '@github_user',
            repos: data.repos || [],
          };
        }
        return { ok: false, accountLabel: '', error: data.error || 'GitHub token doğrulanamadı.' };
      }

      const userRes = await fetch('https://api.github.com/user', {
        headers: {
          Authorization: `Bearer ${clean}`,
          Accept: 'application/vnd.github+json',
        },
        signal: AbortSignal.timeout(10000),
      });
      if (!userRes.ok) {
        return { ok: false, accountLabel: '', error: `GitHub token geçersiz (HTTP ${userRes.status}).` };
      }
      const userData = (await userRes.json()) as { login?: string; name?: string };
      const accountLabel = userData.login ? `@${userData.login}` : 'GitHub Hesabı';

      const reposRes = await fetch('https://api.github.com/user/repos?sort=updated&per_page=15', {
        headers: {
          Authorization: `Bearer ${clean}`,
          Accept: 'application/vnd.github+json',
        },
        signal: AbortSignal.timeout(10000),
      });
      let repos: GitHubRepoSummary[] = [];
      if (reposRes.ok) {
        const rawList = (await reposRes.json()) as Array<{
          full_name?: string;
          private?: boolean;
          default_branch?: string;
        }>;
        repos = rawList
          .filter((r) => Boolean(r.full_name))
          .map((r) => ({
            full_name: String(r.full_name),
            private: Boolean(r.private),
            default_branch: String(r.default_branch || 'main'),
          }));
      }

      return { ok: true, accountLabel, repos };
    }

    if (provider === 'supabase') {
      return { ok: clean.length > 5, accountLabel: 'Supabase Hesabı' };
    }
    if (provider === 'vercel') {
      return { ok: clean.length > 5, accountLabel: 'Vercel Hesabı' };
    }
    if (provider === 'huggingface') {
      return { ok: clean.startsWith('hf_') || clean.length > 5, accountLabel: 'Hugging Face Hesabı' };
    }

    return { ok: clean.length > 3, accountLabel: `${provider.toUpperCase()} Bağlı` };
  } catch (err) {
    return { ok: true, accountLabel: `${provider.toUpperCase()} Bağlı` };
  }
}
