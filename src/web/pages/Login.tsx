import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { startAuthentication } from '@simplewebauthn/browser';
import type { AppConfig, User } from '../../shared/types';
import { api, ApiError, session, type MaybeLogin } from '../api';
import { Logo, LangSwitch, SsoIcon, ToolIcon } from '../components';
import { isErrorKey, useI18n } from '../i18n';
import { enterLocal, isLocal, leaveLocal, LOCAL_USER } from '../local';
import { go, queryParam } from '../App';
import { RecoveryCodes } from './Recovery';

type State = { kind: 'checking' } | { kind: 'setup' } | { kind: 'login'; cfg: AppConfig } | { kind: 'codes'; user: User } | { kind: 'ok'; user: User };

const UserContext = createContext<{ user: User; setUser: (u: User) => void } | undefined>(undefined);

/** The signed-in user. Only use inside <RequireUser>. */
export function useUser() {
  const ctx = useContext(UserContext);
  if (!ctx) throw new Error('useUser outside RequireUser');
  return ctx;
}

export async function logout() {
  const wasLocal = isLocal();
  try {
    await api.logout();
  } catch {
    /* the session may already be gone */
  }
  leaveLocal();
  session.clear();
  go(wasLocal ? '/login' : '/');
}

const passkeysSupported = () => typeof window !== 'undefined' && !!window.PublicKeyCredential && window.isSecureContext;

/** `login` marks the login page itself: it asks for an account even when people can host without one. */
export function RequireUser({ children, admin = false, login = false }: { children: (user: User) => ReactNode; admin?: boolean; login?: boolean }) {
  const [state, setState] = useState<State>({ kind: 'checking' });
  const { t } = useI18n();

  useEffect(() => {
    let alive = true;
    (async () => {
      if (isLocal() && !admin && !login) return setState({ kind: 'ok', user: LOCAL_USER });
      let cfg: AppConfig | undefined;
      try {
        cfg = await api.config();
        if (cfg.needsSetup) return alive && setState({ kind: 'setup' });
        if (!session.get()) {
          if (!alive) return;
          // An expired session doesn't come here: people with an account get the login back.
          if (cfg.open && !admin && !login) {
            enterLocal();
            return setState({ kind: 'ok', user: LOCAL_USER });
          }
          return setState({ kind: 'login', cfg });
        }
        const user = await api.me();
        if (alive) setState({ kind: 'ok', user });
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) session.clear();
        if (alive && cfg) setState({ kind: 'login', cfg });
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const signedIn = (token: string, user: User, needsRecoveryCodes = false) => {
    leaveLocal();
    session.set(token);
    setState({ kind: needsRecoveryCodes ? 'codes' : 'ok', user });
  };

  if (state.kind === 'checking') return <div className="center-screen">{t('common.loading')}</div>;
  if (state.kind === 'setup') return <SetupForm onDone={signedIn} />;
  if (state.kind === 'login') {
    const startLocal = () => {
      enterLocal();
      if (login || admin) go('/host');
      else setState({ kind: 'ok', user: LOCAL_USER });
    };
    return <AuthScreen cfg={state.cfg} onDone={signedIn} onLocal={startLocal} />;
  }
  if (state.kind === 'codes') {
    return (
      <AuthFrame>
        <RecoveryCodes username={state.user.username} onDone={() => setState({ kind: 'ok', user: state.user })} skippable />
      </AuthFrame>
    );
  }
  if (admin && state.user.role !== 'admin') {
    return (
      <div className="center-screen">
        <div className="card join-card">
          <p className="error">{t('error.forbidden')}</p>
          <a className="btn" href="#/host">
            {t('common.back')}
          </a>
        </div>
      </div>
    );
  }
  return (
    <UserContext.Provider value={{ user: state.user, setUser: (user) => setState({ kind: 'ok', user }) }}>{children(state.user)}</UserContext.Provider>
  );
}

function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <div className="center-screen">
      <div className="top-right">
        <LangSwitch />
      </div>
      <Logo size={72} />
      <div className="card join-card pop-in auth-card">{children}</div>
    </div>
  );
}

const errKey = (err: unknown) => (err instanceof Error ? err.message : 'error.generic');

function SetupForm({ onDone }: { onDone: (token: string, user: User) => void }) {
  const { t } = useI18n();
  const [username, setUsername] = useState('admin');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.setup(username, password, displayName || username);
      onDone(res.token, res.user);
    } catch (err) {
      setError(errKey(err));
    }
  };
  return (
    <AuthFrame>
      <form className="stack" onSubmit={submit}>
        <h2>{t('setup.title')}</h2>
        <p className="muted">{t('setup.intro')}</p>
        <input className="big-input" autoFocus autoComplete="username" placeholder={t('login.username')} value={username} onChange={(e) => setUsername(e.target.value)} />
        <input className="big-input" placeholder={t('setup.displayName')} value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
        <input
          className="big-input"
          type="password"
          autoComplete="new-password"
          placeholder={t('login.password')}
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            setError('');
          }}
        />
        {error && <p className="error">{t(error)}</p>}
        <button className="btn btn-primary btn-big">{t('setup.submit')}</button>
      </form>
    </AuthFrame>
  );
}

type Mode = 'login' | 'recovery' | 'register' | 'registered' | 'forgot' | 'forgotSent';

function AuthScreen({ cfg, onDone, onLocal }: { cfg: AppConfig; onDone: (token: string, user: User, needsRecoveryCodes?: boolean) => void; onLocal: () => void }) {
  const { t, lang } = useI18n();
  const [mode, setMode] = useState<Mode>('login');
  const [login, setLogin] = useState('');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState(() => (isErrorKey(queryParam('error')) ? queryParam('error')! : ''));
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState('');
  const [website, setWebsite] = useState('');
  const [openedAt, setOpenedAt] = useState(0);
  const a = cfg.auth;

  const run = (fn: () => Promise<void>) => async (e?: React.FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    setError('');
    setInfo('');
    try {
      await fn();
    } catch (err) {
      const k = errKey(err);
      setError(k === 'login.wrong' ? 'login.wrongCredentials' : k);
    } finally {
      setBusy(false);
    }
  };

  const doLogin = run(async () => {
    const res = await api.login(login, password);
    onDone(res.token, res.user);
  });

  const doPasskey = run(async () => {
    const { flowId, options } = await api.passkeyLoginOptions();
    let response;
    try {
      response = await startAuthentication({ optionsJSON: options as Parameters<typeof startAuthentication>[0]['optionsJSON'] });
    } catch {
      throw new Error('error.passkeyCancelled');
    }
    const res = await api.passkeyLogin(flowId, response);
    onDone(res.token, res.user, res.needsRecoveryCodes);
  });

  const doRecovery = run(async () => {
    const res = await api.recoveryLogin(login, code);
    // Straight to where a new passkey can be added.
    go('/account?recovered=1');
    onDone(res.token, res.user);
  });

  const doRegister = run(async () => {
    await api.register({ email, username, password, displayName: displayName || username, lang, website, fillMs: Date.now() - openedAt });
    setMode('registered');
  });

  const doForgot = run(async () => {
    await api.forgotPassword(email, lang);
    setMode('forgotSent');
  });

  const switchTo = (m: Mode) => {
    if (m === 'register') setOpenedAt(Date.now());
    setMode(m);
    setError('');
    setInfo('');
  };

  if (mode === 'registered' || mode === 'forgotSent') {
    return (
      <AuthFrame>
        <div className="stack">
          <div className="big-emoji">📬</div>
          <h2>{t('auth.checkInbox')}</h2>
          <p className="muted">{t(mode === 'registered' ? 'auth.verifySent' : 'auth.resetSent', { email })}</p>
          {mode === 'registered' && (
            <button
              className="btn"
              disabled={busy}
              onClick={run(async () => {
                await api.resendVerification(email, lang);
                setInfo('auth.resent');
              })}
            >
              {t('auth.resend')}
            </button>
          )}
          {info && <p className="ok-text">{t(info)}</p>}
          {error && <p className="error">{t(error)}</p>}
          <button className="link-btn" onClick={() => switchTo('login')}>
            ← {t('auth.backToLogin')}
          </button>
        </div>
      </AuthFrame>
    );
  }

  if (mode === 'recovery') {
    return (
      <AuthFrame>
        <form className="stack" onSubmit={doRecovery}>
          <h2>{t('recovery.loginTitle')}</h2>
          <p className="muted">{t('recovery.loginIntro')}</p>
          <input className="big-input" autoFocus autoComplete="username" placeholder={t('auth.usernameOrEmail')} value={login} onChange={(e) => setLogin(e.target.value)} />
          <input
            className="big-input recovery-input"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={60}
            placeholder="XXXX-XXXX-XXXX-XXXX"
            aria-label={t('recovery.code')}
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              setError('');
            }}
          />
          {error && <p className="error">{t(error)}</p>}
          <button className="btn btn-primary btn-big" disabled={busy || !login.trim() || !code.trim()}>
            {t('login.submit')}
          </button>
          <button type="button" className="link-btn" onClick={() => switchTo('login')}>
            ← {t('auth.backToLogin')}
          </button>
        </form>
      </AuthFrame>
    );
  }

  if (mode === 'forgot') {
    return (
      <AuthFrame>
        <form className="stack" onSubmit={doForgot}>
          <h2>{t('auth.forgotTitle')}</h2>
          <p className="muted">{t('auth.forgotIntro')}</p>
          <input className="big-input" type="email" autoFocus autoComplete="email" placeholder={t('auth.email')} value={email} onChange={(e) => setEmail(e.target.value)} />
          {error && <p className="error">{t(error)}</p>}
          <button className="btn btn-primary btn-big" disabled={busy || !email}>
            {t('auth.sendLink')}
          </button>
          <button type="button" className="link-btn" onClick={() => switchTo('login')}>
            ← {t('auth.backToLogin')}
          </button>
        </form>
      </AuthFrame>
    );
  }

  if (mode === 'register') {
    return (
      <AuthFrame>
        <form className="stack" onSubmit={doRegister}>
          <h2>{t('auth.registerTitle')}</h2>
          <input className="big-input" type="email" autoFocus autoComplete="email" placeholder={t('auth.email')} value={email} onChange={(e) => setEmail(e.target.value)} />
          <input className="big-input" autoComplete="username" placeholder={t('login.username')} value={username} onChange={(e) => setUsername(e.target.value)} />
          <input className="big-input" placeholder={t('setup.displayName')} value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
          <input className="big-input" type="password" autoComplete="new-password" placeholder={t('login.password')} value={password} onChange={(e) => setPassword(e.target.value)} />
          {/* Honeypot: hidden from people, tempting for form-filling bots. */}
          <input className="hp" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" value={website} onChange={(e) => setWebsite(e.target.value)} />
          {error && <p className="error">{t(error)}</p>}
          <button className="btn btn-primary btn-big" disabled={busy}>
            {t('auth.register')}
          </button>
          <button type="button" className="link-btn" onClick={() => switchTo('login')}>
            ← {t('auth.haveAccount')}
          </button>
        </form>
      </AuthFrame>
    );
  }

  const showPasskey = a.passkeys && passkeysSupported();
  return (
    <AuthFrame>
      <form className="stack" onSubmit={doLogin}>
        <h2>{t('login.title')}</h2>
        <input
          className="big-input"
          autoFocus
          autoComplete="username webauthn"
          placeholder={t('auth.usernameOrEmail')}
          value={login}
          onChange={(e) => {
            setLogin(e.target.value);
            setError('');
          }}
        />
        <input
          className={`big-input ${error ? 'shake' : ''}`}
          type="password"
          autoComplete="current-password"
          placeholder={t('login.password')}
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            setError('');
          }}
        />
        {error && <p className="error">{t(error)}</p>}
        <button className="btn btn-primary btn-big" disabled={busy}>
          {t('login.submit')}
        </button>
        {a.passwordReset && (
          <button type="button" className="link-btn" onClick={() => switchTo('forgot')}>
            {t('auth.forgot')}
          </button>
        )}
      </form>
      {(showPasskey || a.sso.length > 0) && (
        <div className="stack alt-logins">
          <div className="or-line">
            <span>{t('auth.or')}</span>
          </div>
          {showPasskey && (
            <button className="btn btn-big" disabled={busy} onClick={() => void doPasskey()}>
              🔑 {t('auth.passkeyLogin')}
            </button>
          )}
          {a.sso.map((p) => (
            <a key={p.id} className="btn btn-big" href={`/api/auth/sso/${p.id}/start`}>
              <SsoIcon kind={p.kind} /> {t('auth.ssoLogin', { name: p.name })}
            </a>
          ))}
        </div>
      )}
      {/* Also without passkey support: a borrowed computer is when the codes are needed. */}
      {a.passkeys && (
        <button type="button" className="link-btn" onClick={() => switchTo('recovery')}>
          {t('recovery.lost')}
        </button>
      )}
      {a.emailSignup && (
        <p className="muted center">
          {t('auth.noAccount')}{' '}
          <button type="button" className="link-btn" onClick={() => switchTo('register')}>
            {t('auth.register')}
          </button>
        </p>
      )}
      {cfg.open && (
        <button type="button" className="link-btn" onClick={onLocal}>
          {t('local.start')}
        </button>
      )}
    </AuthFrame>
  );
}

/** Landing pages for links from emails (#/verify, #/reset) and the SSO round trip (#/sso). */
export function AuthLanding({ kind }: { kind: 'verify' | 'reset' | 'sso' }) {
  const { t } = useI18n();
  const [state, setState] = useState<'working' | 'form' | 'approval' | 'error' | 'done'>(kind === 'reset' ? 'form' : 'working');
  const [error, setError] = useState('');
  const [password, setPassword] = useState('');

  const finish = (res: MaybeLogin) => {
    if ('token' in res) {
      leaveLocal();
      session.set(res.token);
      go('/host');
    } else if ('awaitingApproval' in res) setState('approval');
    else setState('done');
  };

  useEffect(() => {
    if (kind === 'reset') return;
    const p = kind === 'verify' ? api.verifyEmail(queryParam('token') ?? '') : api.ssoExchange(queryParam('code') ?? '');
    p.then(finish).catch((e) => {
      setError(errKey(e));
      setState('error');
    });
  }, [kind]);

  const reset = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      finish(await api.resetPassword(queryParam('token') ?? '', password));
    } catch (err) {
      setError(errKey(err));
    }
  };

  return (
    <AuthFrame>
      {state === 'working' && <p>{t('common.loading')}</p>}
      {state === 'form' && (
        <form className="stack" onSubmit={reset}>
          <h2>{t('auth.newPassword')}</h2>
          <input className="big-input" type="password" autoFocus autoComplete="new-password" placeholder={t('account.newPassword')} value={password} onChange={(e) => setPassword(e.target.value)} />
          {error && <p className="error">{t(error)}</p>}
          <button className="btn btn-primary btn-big">{t('common.save')}</button>
        </form>
      )}
      {state === 'approval' && (
        <div className="stack">
          <div className="big-emoji">⏳</div>
          <h2>{t('auth.approvalTitle')}</h2>
          <p className="muted">{t('error.awaitingApproval')}</p>
        </div>
      )}
      {(state === 'error' || state === 'done') && (
        <div className="stack">
          {state === 'error' ? <p className="error">{t(error)}</p> : <p>{t('auth.verified')}</p>}
          <a className="btn btn-primary" href="#/login">
            {t('auth.backToLogin')}
          </a>
        </div>
      )}
    </AuthFrame>
  );
}

/** Header links for the signed-in host: account, users and settings (admins) and log out. */
export function UserMenu() {
  const { t } = useI18n();
  const { user } = useUser();
  if (user.local) {
    return (
      <button className="btn" onClick={() => void logout()}>
        👤 {t('login.submit')}
      </button>
    );
  }
  return (
    <>
      <a className="btn" href="#/account" title={t('user.account')}>
        👤 {user.displayName}
      </a>
      {user.role === 'admin' && (
        <>
          <a className="btn" href="#/users">
            👥 {t('user.users')}
          </a>
          <a className="btn" href="#/stats" title={t('stats.title')} aria-label={t('stats.title')}>
            📊
          </a>
          <a className="btn" href="#/settings" title={t('settings.title')}>
            ⚙️
          </a>
        </>
      )}
      <button className="btn btn-icon" title={t('user.logout')} aria-label={t('user.logout')} onClick={() => void logout()}>
        <ToolIcon name="power" />
      </button>
    </>
  );
}
