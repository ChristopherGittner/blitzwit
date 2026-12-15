import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { User } from '../../shared/types';
import { api, ApiError, session } from '../api';
import { Logo, LangSwitch } from '../components';
import { useI18n } from '../i18n';
import { go } from '../App';

type State = { kind: 'checking' } | { kind: 'setup' } | { kind: 'login' } | { kind: 'ok'; user: User };

const UserContext = createContext<{ user: User; setUser: (u: User) => void } | undefined>(undefined);

/** The signed-in user. Only use inside <RequireUser>. */
export function useUser() {
  const ctx = useContext(UserContext);
  if (!ctx) throw new Error('useUser outside RequireUser');
  return ctx;
}

export async function logout() {
  try {
    await api.logout();
  } catch {
    /* the session may already be gone */
  }
  session.clear();
  go('/');
}

export function RequireUser({ children, admin = false }: { children: () => ReactNode; admin?: boolean }) {
  const [state, setState] = useState<State>({ kind: 'checking' });
  const { t } = useI18n();

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const cfg = await api.config();
        if (cfg.needsSetup) return alive && setState({ kind: 'setup' });
        if (!session.get()) return alive && setState({ kind: 'login' });
        const user = await api.me();
        if (alive) setState({ kind: 'ok', user });
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) session.clear();
        if (alive) setState({ kind: 'login' });
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const signedIn = (token: string, user: User) => {
    session.set(token);
    setState({ kind: 'ok', user });
  };

  if (state.kind === 'checking') return <div className="center-screen">{t('common.loading')}</div>;
  if (state.kind === 'setup') return <AuthForm setup onDone={signedIn} />;
  if (state.kind === 'login') return <AuthForm onDone={signedIn} />;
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
    <UserContext.Provider value={{ user: state.user, setUser: (user) => setState({ kind: 'ok', user }) }}>{children()}</UserContext.Provider>
  );
}

function AuthForm({ setup = false, onDone }: { setup?: boolean; onDone: (token: string, user: User) => void }) {
  const { t } = useI18n();
  const [username, setUsername] = useState(setup ? 'admin' : '');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = setup ? await api.setup(username, password, displayName || username) : await api.login(username, password);
      onDone(res.token, res.user);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'error.generic';
      setError(msg === 'login.wrong' ? 'login.wrongCredentials' : msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="center-screen">
      <div className="top-right">
        <LangSwitch />
      </div>
      <Logo size={72} />
      <form className="card join-card pop-in auth-card" onSubmit={submit}>
        <h2>{t(setup ? 'setup.title' : 'login.title')}</h2>
        {setup && <p className="muted">{t('setup.intro')}</p>}
        <input
          className="big-input"
          autoFocus
          autoComplete="username"
          placeholder={t('login.username')}
          value={username}
          onChange={(e) => {
            setUsername(e.target.value);
            setError('');
          }}
        />
        {setup && (
          <input
            className="big-input"
            placeholder={t('setup.displayName')}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
          />
        )}
        <input
          className={`big-input ${error ? 'shake' : ''}`}
          type="password"
          autoComplete={setup ? 'new-password' : 'current-password'}
          placeholder={t('login.password')}
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            setError('');
          }}
        />
        {error && <p className="error">{t(error)}</p>}
        <button className="btn btn-primary btn-big" disabled={busy}>
          {t(setup ? 'setup.submit' : 'login.submit')}
        </button>
      </form>
    </div>
  );
}

/** Header links for the signed-in host: account, users (admins) and log out. */
export function UserMenu() {
  const { t } = useI18n();
  const { user } = useUser();
  return (
    <>
      <a className="btn" href="#/account" title={t('user.account')}>
        👤 {user.displayName}
      </a>
      {user.role === 'admin' && (
        <a className="btn" href="#/users">
          👥 {t('user.users')}
        </a>
      )}
      <button className="btn" title={t('user.logout')} onClick={() => void logout()}>
        ⏻
      </button>
    </>
  );
}
