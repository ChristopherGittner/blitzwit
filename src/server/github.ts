/** Sign-in with GitHub: plain OAuth 2.0, because GitHub has no OpenID Connect for user logins. */

export const GITHUB_URL = 'https://github.com';
const API_URL = 'https://api.github.com';
const TIMEOUT_MS = 10_000;

export function githubAuthUrl(p: { clientId: string; redirectUri: string; state: string; challenge: string }): string {
  const url = new URL('/login/oauth/authorize', GITHUB_URL);
  url.search = new URLSearchParams({
    client_id: p.clientId,
    redirect_uri: p.redirectUri,
    scope: 'user:email',
    state: p.state,
    code_challenge: p.challenge,
    code_challenge_method: 'S256',
  }).toString();
  return url.href;
}

interface GithubEmail {
  email: string;
  verified: boolean;
  primary: boolean;
}

/**
 * Trade the code for the user's profile, named like OIDC claims. `sub` is the numeric account id:
 * GitHub usernames can be renamed and then taken by someone else.
 */
export async function githubClaims(
  p: { clientId: string; clientSecret: string; code: string; redirectUri: string; verifier: string },
  emailAllowed: (email: string) => boolean,
): Promise<Record<string, unknown> & { sub: string }> {
  const res = await fetch(`${GITHUB_URL}/login/oauth/access_token`, {
    method: 'POST',
    headers: { Accept: 'application/json' },
    body: new URLSearchParams({
      client_id: p.clientId,
      client_secret: p.clientSecret,
      code: p.code,
      redirect_uri: p.redirectUri,
      code_verifier: p.verifier,
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  // GitHub reports a bad code or secret with status 200 and an `error` field.
  const token = (await res.json().catch(() => ({}))) as { access_token?: string; error?: string };
  if (!res.ok || !token.access_token) throw new Error(`GitHub token request failed: ${token.error ?? res.status}`);

  const get = async <T>(path: string): Promise<T> => {
    const r = await fetch(API_URL + path, {
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token.access_token}`, 'User-Agent': 'Blitzwit' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!r.ok) throw new Error(`GitHub ${path} failed: ${r.status}`);
    return (await r.json()) as T;
  };
  const user = await get<{ id?: number; login?: string; name?: string | null }>('/user');
  if (!Number.isSafeInteger(user.id)) throw new Error('GitHub sent no account id');
  // The address in the public profile says nothing about being confirmed, so only this list counts.
  // GitHub Apps without the email permission get an error here; sign-in then works without an address.
  const emails = await get<GithubEmail[]>('/user/emails').catch(() => []);
  const verified = emails.filter((e) => e.verified).sort((a, b) => Number(b.primary) - Number(a.primary));
  const email = (verified.find((e) => emailAllowed(e.email)) ?? verified[0])?.email;
  return { sub: String(user.id), preferred_username: user.login, name: user.name || user.login, email, email_verified: !!email };
}
