import { useEffect, useState } from 'react';
import type { Role, User } from '../../shared/types';
import { api } from '../api';
import { formatBytes, LangSwitch, Logo, Modal, ToolIcon } from '../components';
import { useI18n } from '../i18n';
import { UserMenu, useUser } from './Login';

export function Users() {
  const { t, lang } = useI18n();
  const { user: me } = useUser();
  const [users, setUsers] = useState<User[]>();
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [resetting, setResetting] = useState<User>();

  const [usage, setUsage] = useState<Record<string, { bytes: number; quizzes: number }>>({});
  const load = () =>
    Promise.all([api.users().then(setUsers), api.adminStorage().then((s) => setUsage(s.users))]).catch((e) => setError(e.message));
  useEffect(() => {
    void load();
  }, []);

  const run = async (fn: () => Promise<unknown>) => {
    setError('');
    try {
      await fn();
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="page">
      <header className="page-head">
        <a href="#/">
          <Logo size={40} />
        </a>
        <div className="row">
          <a className="btn" href="#/host">
            ← {t('lib.title')}
          </a>
          <UserMenu />
          <LangSwitch />
        </div>
      </header>
      <div className="row space">
        <h1>{t('users.title')}</h1>
        <button className="btn btn-primary" onClick={() => setCreating(true)}>
          ＋ {t('users.new')}
        </button>
      </div>
      {error && <p className="error">{t(error)}</p>}
      {!users ? (
        <p>{t('common.loading')}</p>
      ) : (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('login.username')}</th>
                <th>{t('setup.displayName')}</th>
                <th>{t('auth.email')}</th>
                <th>{t('users.role')}</th>
                <th>{t('users.storage')}</th>
                <th>{t('users.created')}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const self = u.id === me.id;
                return (
                  <tr key={u.id} className={u.disabled ? 'muted-row' : ''}>
                    <td>
                      <strong>{u.username}</strong> {self && <span className="pill">{t('users.you')}</span>}
                      {u.disabled && <span className="pill pill-warn">{t('users.disabled')}</span>}
                      {u.awaitingApproval && <span className="pill pill-wait">⏳ {t('users.awaiting')}</span>}
                      {u.pending && <span className="pill pill-wait">✉️ {t('users.unverified')}</span>}
                    </td>
                    <td>{u.displayName}</td>
                    <td className="small">
                      {u.email ?? '–'} {u.email && u.emailVerified && '✔'}
                    </td>
                    <td>
                      <select
                        className="input"
                        value={u.role}
                        disabled={self}
                        onChange={(e) => run(() => api.updateUser(u.id, { role: e.target.value as Role }))}
                      >
                        <option value="host">{t('users.role.host')}</option>
                        <option value="admin">{t('users.role.admin')}</option>
                      </select>
                    </td>
                    <td className="small">
                      <div>
                        {formatBytes(usage[u.id]?.bytes ?? 0)} · {usage[u.id]?.quizzes ?? 0} {t('users.quizzes')}
                      </div>
                      {u.role !== 'admin' && (
                        <select
                          className="input quota-select"
                          aria-label={t('users.quota')}
                          value={u.quotaMb === null || u.quotaMb === undefined ? 'default' : String(u.quotaMb)}
                          onChange={(e) => run(() => api.updateUser(u.id, { quotaMb: e.target.value === 'default' ? null : Number(e.target.value) }))}
                        >
                          <option value="default">{t('users.quotaDefault')}</option>
                          {[50, 100, 250, 500, 1000, 5000].map((mb) => (
                            <option key={mb} value={mb}>
                              {formatBytes(mb * 1024 * 1024)}
                            </option>
                          ))}
                          {u.quotaMb && ![50, 100, 250, 500, 1000, 5000].includes(u.quotaMb) ? <option value={u.quotaMb}>{formatBytes(u.quotaMb * 1024 * 1024)}</option> : null}
                          <option value="0">{t('users.quotaUnlimited')}</option>
                        </select>
                      )}
                    </td>
                    <td>{new Date(u.createdAt).toLocaleDateString(lang)}</td>
                    <td>
                      <div className="row wrap">
                        {u.awaitingApproval && (
                          <button className="btn btn-primary" onClick={() => run(() => api.updateUser(u.id, { approve: true }))}>
                            ✔ {t('users.approve')}
                          </button>
                        )}
                        <button className="btn" onClick={() => setResetting(u)}>
                          🔑 {t('users.resetPassword')}
                        </button>
                        {!self && (
                          <button className="btn" onClick={() => run(() => api.updateUser(u.id, { disabled: !u.disabled }))}>
                            {u.disabled ? t('users.enable') : t('users.disable')}
                          </button>
                        )}
                        {!self && (
                          <button
                            className="btn btn-danger"
                            title={`${t('common.delete')}. ${t('users.deleteHint')}`}
                            onClick={() => {
                              if (confirm(`${t('common.confirmDelete')}\n${t('users.deleteHint')}`)) void run(() => api.deleteUser(u.id));
                            }}
                          >
                            <ToolIcon name="trash" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {creating && (
        <NewUser
          onClose={() => setCreating(false)}
          onCreated={() => {
            setCreating(false);
            void load();
          }}
        />
      )}
      {resetting && <ResetPassword user={resetting} onClose={() => setResetting(undefined)} />}
    </div>
  );
}

function NewUser({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const { t } = useI18n();
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<Role>('host');
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createUser({ username, password, displayName: displayName || username, role, email: email || undefined });
      onCreated();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  return (
    <Modal onClose={onClose}>
      <form className="stack left" onSubmit={submit}>
        <h2>{t('users.new')}</h2>
        <label className="field">
          {t('login.username')}
          <input className="input" autoFocus value={username} onChange={(e) => setUsername(e.target.value)} />
        </label>
        <label className="field">
          {t('setup.displayName')}
          <input className="input" value={displayName} maxLength={40} onChange={(e) => setDisplayName(e.target.value)} />
        </label>
        <label className="field">
          {t('auth.email')} <span className="muted small">({t('common.optional')})</span>
          <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="field">
          {t('login.password')}
          <input className="input" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <label className="field">
          {t('users.role')}
          <select className="input" value={role} onChange={(e) => setRole(e.target.value as Role)}>
            <option value="host">{t('users.role.host')}</option>
            <option value="admin">{t('users.role.admin')}</option>
          </select>
        </label>
        {error && <p className="error">{t(error)}</p>}
        <div className="row">
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button className="btn btn-primary">{t('users.create')}</button>
        </div>
      </form>
    </Modal>
  );
}

function ResetPassword({ user, onClose }: { user: User; onClose: () => void }) {
  const { t } = useI18n();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.updateUser(user.id, { password });
      onClose();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  return (
    <Modal onClose={onClose}>
      <form className="stack left" onSubmit={submit}>
        <h2>{t('users.newPasswordFor', { name: user.displayName })}</h2>
        <input className="input" type="password" autoFocus autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        {error && <p className="error">{t(error)}</p>}
        <div className="row">
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button className="btn btn-primary">{t('common.save')}</button>
        </div>
      </form>
    </Modal>
  );
}
