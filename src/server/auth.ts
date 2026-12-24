import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import { randomBytes } from 'node:crypto';
import * as oidc from 'openid-client';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { randomId } from '../shared/quiz.js';
import type { AuthSettings, IdentityInfo, PasskeyInfo, PublicAuthConfig, SmtpSettings, SsoProvider, User } from '../shared/types.js';
import { githubAuthUrl, githubClaims } from './github.js';
import { renderMail, sendMail, smtpReady, type MailKind } from './mail.js';
import { EMAIL_RE, normalizeEmail, Store, StoreError } from './store.js';
import * as V from './schemas.js';

type AuthedRequest = Request & { user: User };
type Limiter = { blocked(ip: string): boolean; hit(ip: string): void };

const DEFAULTS: AuthSettings = { smtp: null, emailSignup: false, signupDomains: [], requireApproval: false, passkeys: true, sso: [] };
const TEN_MIN = 10 * 60_000;

/** Short-lived in-memory values (OIDC state, WebAuthn challenges, one-time codes). Single instance only. */
class Pending<T> {
  private map = new Map<string, { value: T; expires: number }>();
  constructor(private ttl: number) {}
  put(value: T, key = randomBytes(18).toString('base64url')): string {
    const now = Date.now();
    for (const [k, v] of this.map) if (v.expires < now) this.map.delete(k);
    this.map.set(key, { value, expires: now + this.ttl });
    return key;
  }
  take(key: unknown): T | undefined {
    if (typeof key !== 'string') return undefined;
    const e = this.map.get(key);
    this.map.delete(key);
    return e && e.expires > Date.now() ? e.value : undefined;
  }
}

const cleanDomains = (v: unknown): string[] =>
  (Array.isArray(v) ? v : String(v ?? '').split(/[\s,;]+/))
    .map((d) => String(d).trim().toLowerCase().replace(/^@/, ''))
    .filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d))
    .slice(0, 50);

const domainAllowed = (email: string, domains: string[]) => !domains.length || domains.includes(email.split('@')[1] ?? '');

/** Has everything a login needs. GitHub has a fixed address but always wants the secret. */
const ssoReady = (p: SsoProvider) => p.enabled && !!p.clientId && (p.kind === 'github' ? !!p.clientSecret : !!p.issuer);

const wrap =
  (fn: (req: AuthedRequest, res: Response) => unknown | Promise<unknown>) => (req: Request, res: Response, next: NextFunction) =>
    Promise.resolve()
      .then(() => fn(req as AuthedRequest, res))
      .catch(next);

export function createAuth(store: Store, opts: { limiter: (limit: number, windowMs: number) => Limiter; ipOf: (req: Request) => string }) {
  // ---------- settings ----------

  const settings = (): AuthSettings => {
    const s = { ...DEFAULTS, ...(store.getSetting<AuthSettings>('auth') ?? {}) };
    // Providers saved before GitHub was added have no kind.
    return { ...s, sso: s.sso.map((p) => ({ ...p, kind: p.kind ?? 'oidc' })) };
  };

  const publicConfig = (): PublicAuthConfig => {
    const s = settings();
    const mail = smtpReady(s.smtp);
    return {
      emailSignup: mail && s.emailSignup,
      passwordReset: mail,
      passkeys: s.passkeys,
      sso: s.sso.filter(ssoReady).map((p) => ({ id: p.id, name: p.name, kind: p.kind })),
    };
  };

  /** Settings for the admin page: secrets replaced by "is set" flags. */
  const maskedSettings = (): AuthSettings => {
    const s = settings();
    return {
      ...s,
      smtp: s.smtp ? { ...s.smtp, password: undefined, passwordSet: !!s.smtp.password } : null,
      sso: s.sso.map((p) => ({ ...p, clientSecret: undefined, clientSecretSet: !!p.clientSecret })),
    };
  };

  const saveSettings = (input: Partial<AuthSettings>): AuthSettings => {
    const old = settings();
    let smtp: SmtpSettings | null = null;
    if (input.smtp && String(input.smtp.host ?? '').trim()) {
      const i = input.smtp;
      const security = i.security === 'tls' || i.security === 'none' ? i.security : 'starttls';
      smtp = {
        host: String(i.host).trim().slice(0, 200),
        port: Math.min(Math.max(Math.round(Number(i.port) || (security === 'tls' ? 465 : 587)), 1), 65535),
        security,
        user: String(i.user ?? '').trim().slice(0, 200),
        // Empty = keep the stored password (the browser never sees it).
        password: i.password ? String(i.password).slice(0, 500) : old.smtp?.password ?? '',
        from: String(i.from ?? '').trim().slice(0, 200),
      };
    }
    const sso: SsoProvider[] = (Array.isArray(input.sso) ? input.sso : old.sso).slice(0, 10).map((p) => {
      const kind = p.kind === 'github' ? 'github' : 'oidc';
      const known = old.sso.find((o) => o.id === p.id);
      // Connected logins belong to the provider id. Another kind of provider needs a new id, or its
      // account numbers could match someone's old login.
      const prev = known?.kind === kind ? known : undefined;
      const keepId = /^[a-z0-9-]{2,30}$/.test(String(p.id ?? '')) && (prev || !known);
      const id = keepId ? String(p.id) : randomId(8).toLowerCase();
      return {
        id,
        kind,
        name: String(p.name ?? '').trim().slice(0, 40) || (kind === 'github' ? 'GitHub' : 'SSO'),
        issuer: kind === 'github' ? '' : String(p.issuer ?? '').trim().replace(/\/$/, '').slice(0, 300),
        clientId: String(p.clientId ?? '').trim().slice(0, 300),
        clientSecret: p.clientSecret ? String(p.clientSecret).slice(0, 1000) : prev?.clientSecret ?? '',
        autoCreate: p.autoCreate === true,
        allowedDomains: cleanDomains(p.allowedDomains),
        enabled: p.enabled !== false,
      };
    });
    const next: AuthSettings = {
      smtp,
      emailSignup: input.emailSignup === true,
      signupDomains: cleanDomains(input.signupDomains ?? old.signupDomains),
      requireApproval: input.requireApproval === true,
      publicUrl: /^https?:\/\/[^\s/"'<>]+$/i.test(String(input.publicUrl ?? '')) ? String(input.publicUrl).replace(/\/$/, '') : old.publicUrl,
      passkeys: input.passkeys !== false,
      sso,
    };
    store.setSetting('auth', next);
    oidcConfigs.clear();
    return next;
  };

  // ---------- helpers ----------

  /** The configured public address (env or admin setting), if any. */
  const trustedBase = () => process.env.PUBLIC_URL?.replace(/\/$/, '') || settings().publicUrl || undefined;
  /** For SSO redirects and passkeys the browser/provider re-checks the origin, so the Host header is an acceptable fallback. */
  const baseUrl = (req: Request) => trustedBase() ?? `${req.protocol}://${req.get('host')}`;
  /** Links in emails must never come from the Host header (an attacker could point reset links at their own site). */
  const mailBase = () => {
    const b = trustedBase();
    if (!b) throw new StoreError('error.noPublicUrl');
    return b;
  };

  const mail = async (req: Request, kind: MailKind, to: string, link: string, name: string, lang: unknown) => {
    const s = settings();
    if (!smtpReady(s.smtp)) throw new StoreError('error.noSmtp');
    try {
      await sendMail(s.smtp, to, renderMail(kind, lang, link, name));
    } catch (e) {
      console.error('Sending email failed:', (e as Error).message);
      throw new StoreError('error.mailFailed');
    }
  };

  const sendVerification = async (req: Request, user: User, email: string, lang: unknown, kind: MailKind = 'verify') => {
    const token = store.createEmailToken(user.id, 'verify', email, 24);
    await mail(req, kind, email, `${mailBase()}/#/verify?token=${token}`, user.displayName, lang);
  };

  const signIn = (user: User) => ({ token: store.createSession(user.id), user });

  /** Tell admins (with a verified address) that someone waits for approval. Best effort. */
  const notifyAdmins = (req: Request, user: User) => {
    if (!smtpReady(settings().smtp)) return;
    const who = `${user.displayName} (${user.username}${user.email ? `, ${user.email}` : ''})`;
    for (const to of store.adminEmails()) {
      mail(req, 'approval', to, `${trustedBase() ?? ''}/#/users`, who, 'en').catch(() => {});
    }
  };

  const authLimit = opts.limiter(10, 5 * 60_000);
  const mailLimit = opts.limiter(5, 15 * 60_000);
  const limited = (l: Limiter) => (req: Request, res: Response, next: NextFunction) => {
    const ip = opts.ipOf(req);
    if (l.blocked(ip)) return res.status(429).json({ error: 'error.tooManyTries' });
    l.hit(ip);
    next();
  };

  // ---------- WebAuthn (passkeys) ----------

  const rp = (req: Request) => {
    const url = new URL(baseUrl(req));
    return { rpID: url.hostname, origin: url.origin };
  };
  const regChallenges = new Pending<string>(TEN_MIN);
  const authChallenges = new Pending<string>(TEN_MIN);

  const toPasskeyInfo = (p: { id: string; name: string; created_at: string; last_used: string | null }): PasskeyInfo => ({
    id: p.id,
    name: p.name,
    createdAt: p.created_at,
    lastUsed: p.last_used ?? undefined,
  });

  // ---------- SSO (OpenID Connect and GitHub) ----------

  const oidcConfigs = new Map<string, Promise<oidc.Configuration>>();
  const provider = (id: unknown) => {
    const p = settings().sso.find((x) => x.id === id);
    if (!p || !ssoReady(p)) throw new StoreError('error.notFound');
    return p;
  };
  const oidcConfig = (p: SsoProvider) => {
    let c = oidcConfigs.get(p.id);
    if (!c) {
      const issuer = new URL(p.issuer);
      const insecure = issuer.protocol === 'http:';
      c = oidc.discovery(issuer, p.clientId, p.clientSecret || undefined, undefined, insecure ? { execute: [oidc.allowInsecureRequests] } : undefined);
      c.catch(() => oidcConfigs.delete(p.id));
      oidcConfigs.set(p.id, c);
    }
    return c;
  };
  /** Finish an OIDC login: check the ID token and return its claims. */
  const oidcClaims = async (p: SsoProvider, flow: SsoFlow, current: URL, state: string): Promise<Record<string, unknown>> => {
    const config = await oidcConfig(p);
    const tokens = await oidc.authorizationCodeGrant(config, current, {
      pkceCodeVerifier: flow.verifier,
      expectedNonce: flow.nonce,
      expectedState: state,
      idTokenExpected: true,
    });
    const claims: Record<string, unknown> = { ...(tokens.claims() ?? {}) };
    if (!claims.email && tokens.access_token) {
      try {
        return { ...claims, ...(await oidc.fetchUserInfo(config, tokens.access_token, String(claims.sub ?? ''))) };
      } catch {
        /* userinfo is optional */
      }
    }
    return claims;
  };
  type SsoFlow = { providerId: string; verifier: string; nonce: string; linkUserId?: string; redirectUri: string };
  const ssoFlows = new Pending<SsoFlow>(TEN_MIN);
  const linkCodes = new Pending<string>(5 * 60_000);
  const loginCodes = new Pending<string>(60_000);
  const callbackPath = '/api/auth/sso/callback';

  /** Find or create the user for an SSO login. Throws StoreError with a user-facing key. */
  const userForSso = (req: Request, p: SsoProvider, sub: string, email: string | undefined, emailVerified: boolean, claims: Record<string, unknown>): User => {
    const linked = store.findIdentity(p.id, sub);
    if (linked) {
      const u = store.getUser(linked.user_id);
      if (u) return u;
    }
    if (p.allowedDomains.length && (!email || !emailVerified || !domainAllowed(email, p.allowedDomains))) throw new StoreError('error.ssoDomain');
    // Link to an existing account with the same verified address.
    if (email && emailVerified) {
      const existing = store.findUserByEmail(email);
      if (existing) {
        if (existing.emailVerified) {
          store.addIdentity(p.id, sub, existing.id, email);
          return existing;
        }
        throw new StoreError('error.ssoNoAccount');
      }
    }
    if (!p.autoCreate) throw new StoreError('error.ssoNoAccount');
    const base = String(claims.preferred_username ?? (email ? email.split('@')[0] : '') ?? '') || 'user';
    const display = String(claims.name ?? claims.given_name ?? base).slice(0, 40);
    const user = store.createUser(store.uniqueUsername(base.split('@')[0]), null, 'host', display, {
      email: email && emailVerified ? email : undefined,
      emailVerified: !!(email && emailVerified),
      awaitingApproval: settings().requireApproval,
    });
    store.addIdentity(p.id, sub, user.id, email ?? null);
    if (user.awaitingApproval) notifyAdmins(req, user);
    return user;
  };

  // =========================================================
  // Public routes, mounted at /api/auth
  // =========================================================

  const pub: Router = express.Router();
  pub.use(express.json({ limit: '64kb' }));

  // --- email sign-up ---

  pub.post(
    '/register',
    limited(mailLimit),
    V.body(V.registerSchema),
    wrap(async (req, res) => {
      const s = settings();
      if (!publicConfig().emailSignup) return res.status(403).json({ error: 'error.signupClosed' });
      // Bot traps: a hidden field people never fill, and a minimum time to fill the form.
      if (req.body?.website) return res.status(201).json({ ok: true });
      if (!(Number(req.body?.fillMs) >= 2000)) return res.status(400).json({ error: 'error.tooFast' });
      const email = normalizeEmail(req.body?.email);
      if (!EMAIL_RE.test(email)) throw new StoreError('error.badEmail');
      if (!domainAllowed(email, s.signupDomains)) throw new StoreError('error.signupDomain');
      const user = store.createUser(req.body?.username, String(req.body?.password ?? ''), 'host', req.body?.displayName, {
        email,
        pending: true,
        awaitingApproval: s.requireApproval,
      });
      try {
        await sendVerification(req, user, email, req.body?.lang);
      } catch (e) {
        store.deleteUser(user.id, user.id);
        throw e;
      }
      res.status(201).json({ ok: true });
    }),
  );

  pub.post(
    '/resend',
    limited(mailLimit),
    V.body(V.emailOnlySchema),
    wrap(async (req, res) => {
      const u = store.findUserByEmail(normalizeEmail(req.body?.email));
      if (u && u.pending && u.email) await sendVerification(req, u, u.email, req.body?.lang);
      res.status(204).end();
    }),
  );

  pub.post(
    '/verify-email',
    limited(authLimit),
    V.body(V.tokenSchema),
    wrap((req, res) => {
      const t = store.consumeEmailToken(req.body?.token, 'verify');
      const u = t && store.getUser(t.userId);
      if (!t || !u || (u.email ?? '') !== t.email) return res.status(400).json({ error: 'error.badLink' });
      const wasPending = u.pending;
      const user = store.updateUser(u.id, { emailVerified: true, pending: false });
      if (user.awaitingApproval) {
        if (wasPending) notifyAdmins(req, user);
        return res.json({ awaitingApproval: true });
      }
      if (user.disabled) return res.json({ ok: true });
      res.json(signIn(user));
    }),
  );

  // --- password reset ---

  pub.post(
    '/forgot',
    limited(mailLimit),
    V.body(V.emailOnlySchema),
    wrap(async (req, res) => {
      if (!smtpReady(settings().smtp)) return res.status(403).json({ error: 'error.noSmtp' });
      const login = String(req.body?.email ?? '').trim();
      const u = login.includes('@') ? store.findUserByEmail(login) : undefined;
      // Same answer whether or not the address exists.
      if (u && u.email && !u.disabled && (u.emailVerified || u.pending)) {
        const token = store.createEmailToken(u.id, 'reset', u.email, 1);
        await mail(req, 'reset', u.email, `${mailBase()}/#/reset?token=${token}`, u.displayName, req.body?.lang).catch((e) =>
          console.error(e),
        );
      }
      res.status(204).end();
    }),
  );

  pub.post(
    '/reset',
    limited(authLimit),
    V.body(V.resetSchema),
    wrap((req, res) => {
      const password = String(req.body?.password ?? '');
      if (password.length < 8) throw new StoreError('error.weakPassword');
      const t = store.consumeEmailToken(req.body?.token, 'reset');
      const u = t && store.getUser(t.userId);
      if (!t || !u || (u.email ?? '') !== t.email) return res.status(400).json({ error: 'error.badLink' });
      // Clicking the link proves the address too.
      const user = store.updateUser(u.id, { password, emailVerified: true, pending: false });
      if (user.disabled) return res.status(403).json({ error: 'error.disabled' });
      if (user.awaitingApproval) return res.json({ awaitingApproval: true });
      res.json(signIn(user));
    }),
  );

  // --- passkey sign-in ---

  pub.post(
    '/passkey/options',
    limited(authLimit),
    wrap(async (req, res) => {
      if (!settings().passkeys) return res.status(403).json({ error: 'error.forbidden' });
      const options = await generateAuthenticationOptions({ rpID: rp(req).rpID, userVerification: 'preferred' });
      res.json({ flowId: authChallenges.put(options.challenge), options });
    }),
  );

  pub.post(
    '/passkey/verify',
    limited(authLimit),
    V.body(V.passkeyVerifySchema),
    wrap(async (req, res) => {
      const challenge = authChallenges.take(req.body?.flowId);
      const response = req.body?.response as AuthenticationResponseJSON | undefined;
      const key = response?.id ? store.getPasskey(response.id) : undefined;
      if (!challenge || !response || !key) return res.status(401).json({ error: 'error.passkeyFailed' });
      const { rpID, origin } = rp(req);
      let result;
      try {
        result = await verifyAuthenticationResponse({
          response,
          expectedChallenge: challenge,
          expectedOrigin: origin,
          expectedRPID: rpID,
          credential: { id: key.id, publicKey: new Uint8Array(key.public_key), counter: key.counter, transports: JSON.parse(key.transports) },
        });
      } catch {
        return res.status(401).json({ error: 'error.passkeyFailed' });
      }
      if (!result.verified) return res.status(401).json({ error: 'error.passkeyFailed' });
      store.touchPasskey(key.id, result.authenticationInfo.newCounter);
      const user = store.getUser(key.user_id);
      if (!user || user.disabled || user.pending || user.awaitingApproval) return res.status(403).json({ error: 'error.disabled' });
      res.json({ ...signIn(user), needsRecoveryCodes: !store.recoveryCodesLeft(user.id) });
    }),
  );

  pub.post(
    '/recovery',
    limited(authLimit),
    V.body(V.recoverySchema),
    wrap((req, res) => {
      if (!settings().passkeys) return res.status(403).json({ error: 'error.forbidden' });
      const user = store.useRecoveryCode(req.body.username, req.body.code);
      if (!user) return res.status(401).json({ error: 'error.recoveryFailed' });
      if (user.disabled || user.pending || user.awaitingApproval) return res.status(403).json({ error: 'error.disabled' });
      res.json(signIn(user));
    }),
  );

  // --- SSO ---

  pub.get(
    '/sso/:id/start',
    limited(authLimit),
    wrap(async (req, res) => {
      try {
        const p = provider(req.params.id);
        const config = p.kind === 'github' ? undefined : await oidcConfig(p);
        const verifier = oidc.randomPKCECodeVerifier();
        const nonce = oidc.randomNonce();
        const redirectUri = baseUrl(req) + callbackPath;
        const linkUserId = req.query.link ? linkCodes.take(req.query.link) : undefined;
        if (req.query.link && !linkUserId) throw new StoreError('error.badLink');
        const state = ssoFlows.put({ providerId: p.id, verifier, nonce, linkUserId, redirectUri });
        const challenge = await oidc.calculatePKCECodeChallenge(verifier);
        if (!config) return res.redirect(githubAuthUrl({ clientId: p.clientId, redirectUri, state, challenge }));
        const url = oidc.buildAuthorizationUrl(config, {
          redirect_uri: redirectUri,
          scope: 'openid email profile',
          code_challenge: challenge,
          code_challenge_method: 'S256',
          state,
          nonce,
        });
        res.redirect(url.href);
      } catch (e) {
        console.error('SSO start failed:', (e as Error).message);
        res.redirect(`/#/login?error=${encodeURIComponent(e instanceof StoreError ? e.message : 'error.ssoFailed')}`);
      }
    }),
  );

  pub.get(
    '/sso/callback',
    wrap(async (req, res) => {
      const flow = ssoFlows.take(req.query.state);
      const fail = (key: string) => res.redirect(`/#/${flow?.linkUserId ? 'account' : 'login'}?error=${encodeURIComponent(key)}`);
      if (!flow) return fail('error.ssoFailed');
      try {
        const p = provider(flow.providerId);
        const current = new URL(flow.redirectUri);
        current.search = new URL(req.originalUrl, 'http://x').search;
        let claims: Record<string, unknown>;
        if (p.kind === 'github') {
          const code = current.searchParams.get('code');
          if (!code) throw new Error(`GitHub sent no code: ${current.searchParams.get('error') ?? 'unknown'}`);
          claims = await githubClaims(
            { clientId: p.clientId, clientSecret: p.clientSecret ?? '', code, redirectUri: flow.redirectUri, verifier: flow.verifier },
            (email) => domainAllowed(normalizeEmail(email), p.allowedDomains),
          );
        } else claims = await oidcClaims(p, flow, current, req.query.state as string);
        const sub = String(claims.sub ?? '');
        if (!sub) throw new Error('Provider sent no account id');
        const email = claims.email ? normalizeEmail(claims.email) : undefined;
        // Some providers (e.g. Microsoft) omit email_verified; treat only an explicit true as verified.
        const emailVerified = claims.email_verified === true || claims.email_verified === 'true';
        if (flow.linkUserId) {
          const other = store.findIdentity(p.id, sub);
          if (other && other.user_id !== flow.linkUserId) return fail('error.ssoLinkedElsewhere');
          store.addIdentity(p.id, sub, flow.linkUserId, email ?? null);
          return res.redirect('/#/account?linked=1');
        }
        const user = userForSso(req, p, sub, email, emailVerified, claims);
        if (user.disabled) return fail('error.disabled');
        if (user.awaitingApproval) return fail('error.awaitingApproval');
        if (user.pending) store.updateUser(user.id, { pending: false, emailVerified: emailVerified && user.email === email });
        res.redirect(`/#/sso?code=${loginCodes.put(user.id)}`);
      } catch (e) {
        if (!(e instanceof StoreError)) console.error('SSO callback failed:', (e as Error).message);
        fail(e instanceof StoreError ? e.message : 'error.ssoFailed');
      }
    }),
  );

  pub.post(
    '/sso/exchange',
    limited(authLimit),
    V.body(V.codeSchema),
    wrap((req, res) => {
      const id = loginCodes.take(req.body?.code);
      const user = id && store.getUser(id);
      if (!user || user.disabled || user.awaitingApproval) return res.status(401).json({ error: 'error.ssoFailed' });
      res.json(signIn(user));
    }),
  );

  // =========================================================
  // Signed-in user routes, mounted at /api/me (after requireUser)
  // =========================================================

  const me: Router = express.Router();

  me.post(
    '/email',
    limited(mailLimit),
    V.body(V.setEmailSchema),
    wrap(async (req, res) => {
      const email = req.body?.email ? normalizeEmail(req.body.email) : '';
      if (!email) return res.json(store.updateUser(req.user.id, { email: null }));
      const user = store.updateUser(req.user.id, { email });
      if (!user.emailVerified && smtpReady(settings().smtp)) await sendVerification(req, user, email, req.body?.lang, 'changeEmail');
      res.json(user);
    }),
  );

  me.get(
    '/passkeys',
    wrap((req, res) => res.json(store.listPasskeys(req.user.id).map(toPasskeyInfo))),
  );

  me.post(
    '/passkeys/options',
    wrap(async (req, res) => {
      if (!settings().passkeys) return res.status(403).json({ error: 'error.forbidden' });
      const options = await generateRegistrationOptions({
        rpName: 'Blitzwit',
        rpID: rp(req).rpID,
        userName: req.user.username,
        userDisplayName: req.user.displayName,
        userID: new TextEncoder().encode(req.user.id),
        attestationType: 'none',
        excludeCredentials: store.listPasskeys(req.user.id).map((p) => ({ id: p.id, transports: JSON.parse(p.transports) })),
        authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
      });
      regChallenges.put(options.challenge, req.user.id);
      res.json(options);
    }),
  );

  me.post(
    '/passkeys',
    V.body(V.passkeyAddSchema),
    wrap(async (req, res) => {
      const challenge = regChallenges.take(req.user.id);
      const response = req.body?.response as RegistrationResponseJSON | undefined;
      if (!challenge || !response) return res.status(400).json({ error: 'error.passkeyFailed' });
      const { rpID, origin } = rp(req);
      let result;
      try {
        result = await verifyRegistrationResponse({ response, expectedChallenge: challenge, expectedOrigin: origin, expectedRPID: rpID });
      } catch {
        return res.status(400).json({ error: 'error.passkeyFailed' });
      }
      if (!result.verified) return res.status(400).json({ error: 'error.passkeyFailed' });
      const c = result.registrationInfo.credential;
      store.addPasskey({
        id: c.id,
        userId: req.user.id,
        publicKey: c.publicKey,
        counter: c.counter,
        transports: c.transports ?? [],
        name: String(req.body?.name ?? '') || 'Passkey',
      });
      res.status(201).json(toPasskeyInfo(store.getPasskey(c.id)!));
    }),
  );

  me.delete(
    '/passkeys/:id',
    wrap((req, res) => {
      store.deletePasskey(req.user.id, String(req.params.id));
      res.status(204).end();
    }),
  );

  me.get(
    '/recovery-codes',
    wrap((req, res) => res.json({ left: store.recoveryCodesLeft(req.user.id) })),
  );

  me.post(
    '/recovery-codes',
    wrap((req, res) => {
      if (!settings().passkeys || !store.listPasskeys(req.user.id).length) return res.status(403).json({ error: 'error.forbidden' });
      // An API token given to an AI agent must not turn into a full login.
      if (/^Bearer\s+bw_/i.test(req.get('authorization') ?? '')) return res.status(403).json({ error: 'error.forbidden' });
      res.status(201).json({ codes: store.createRecoveryCodes(req.user.id) });
    }),
  );

  me.post(
    '/recovery-codes/confirm',
    wrap((req, res) => {
      store.confirmRecoveryCodes(req.user.id);
      res.status(204).end();
    }),
  );

  me.get(
    '/identities',
    wrap((req, res) => {
      const names = new Map(settings().sso.map((p) => [p.id, p.name]));
      const out: IdentityInfo[] = store.listIdentities(req.user.id).map((i) => ({
        provider: i.provider,
        providerName: names.get(i.provider) ?? i.provider,
        email: i.email ?? undefined,
        createdAt: i.created_at,
      }));
      res.json(out);
    }),
  );

  me.post(
    '/identities/:provider/link',
    wrap((req, res) => {
      const p = provider(req.params.provider);
      res.json({ url: `/api/auth/sso/${p.id}/start?link=${linkCodes.put(req.user.id)}` });
    }),
  );

  me.delete(
    '/identities/:provider',
    wrap((req, res) => {
      const u = req.user;
      const others = store.listIdentities(u.id).filter((i) => i.provider !== req.params.provider).length;
      // Keep at least one way to sign in.
      if (!u.hasPassword && !others && !store.listPasskeys(u.id).length) return res.status(400).json({ error: 'error.lastLogin' });
      store.deleteIdentity(u.id, String(req.params.provider));
      res.status(204).end();
    }),
  );

  // =========================================================
  // Admin routes, mounted at /api/admin (after requireUser + requireAdmin)
  // =========================================================

  const admin: Router = express.Router();

  admin.get('/settings', (_req, res) => res.json(maskedSettings()));
  admin.put(
    '/settings',
    V.body(V.settingsSchema),
    wrap((req, res) => {
      saveSettings(req.body ?? {});
      res.json(maskedSettings());
    }),
  );
  admin.post(
    '/settings/test-email',
    limited(mailLimit),
    V.body(V.testEmailSchema),
    wrap(async (req, res) => {
      const to = normalizeEmail(req.body?.to);
      if (!EMAIL_RE.test(to)) throw new StoreError('error.badEmail');
      await mail(req, 'test', to, mailBase(), req.user.displayName, req.body?.lang);
      res.json({ ok: true });
    }),
  );
  admin.get('/sso-callback-url', (req, res) => res.json({ url: baseUrl(req) + callbackPath }));

  return { publicConfig, publicRoutes: pub, meRoutes: me, adminRoutes: admin, settings, publicUrl: trustedBase };
}
