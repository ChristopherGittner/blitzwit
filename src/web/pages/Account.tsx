import { useEffect, useState } from 'react';
import type { ApiTokenInfo } from '../../shared/types';
import { api, session } from '../api';
import { LangSwitch, Logo } from '../components';
import { useI18n } from '../i18n';
import { UserMenu, useUser } from './Login';

export function Account() {
  const { t, lang } = useI18n();
  const { user, setUser } = useUser();
  const [displayName, setDisplayName] = useState(user.displayName);
  const [profileMsg, setProfileMsg] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [password, setPassword] = useState('');
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string }>();
  const [tokens, setTokens] = useState<ApiTokenInfo[]>();
  const [tokenName, setTokenName] = useState('');
  const [newToken, setNewToken] = useState('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  const loadTokens = () => api.tokens().then(setTokens).catch((e) => setError(e.message));
  useEffect(() => {
    void loadTokens();
  }, []);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.updateMe({ displayName });
      setUser(res.user);
      setProfileMsg('common.saved');
    } catch (err) {
      setProfileMsg((err as Error).message);
    }
  };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.updateMe({ password, currentPassword });
      if (res.token) session.set(res.token);
      setPassword('');
      setCurrentPassword('');
      setPwMsg({ ok: true, text: 'account.passwordChanged' });
    } catch (err) {
      const m = (err as Error).message;
      setPwMsg({ ok: false, text: m === 'login.wrong' ? 'login.wrong' : m });
    }
  };

  const createToken = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.createToken(tokenName || 'MCP');
      setNewToken(res.token);
      setCopied(false);
      setTokenName('');
      await loadTokens();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const mcpUrl = `${window.location.origin}/mcp`;
  const config = JSON.stringify(
    { mcpServers: { blitzwit: { type: 'http', url: mcpUrl, headers: { Authorization: `Bearer ${newToken || 'bw_…'}` } } } },
    null,
    2,
  );
  const copy = (text: string) => {
    void navigator.clipboard?.writeText(text).then(() => setCopied(true));
  };
  const fmt = (iso: string) => new Date(iso).toLocaleString(lang);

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
      <h1>{t('account.title')}</h1>
      {error && <p className="error">{t(error)}</p>}
      <div className="account-grid">
        <form className="card stack left" onSubmit={saveProfile}>
          <h3>{t('account.profile')}</h3>
          <label className="field">
            {t('login.username')}
            <input className="input" value={user.username} disabled />
          </label>
          <label className="field">
            {t('setup.displayName')}
            <input
              className="input"
              value={displayName}
              maxLength={40}
              onChange={(e) => {
                setDisplayName(e.target.value);
                setProfileMsg('');
              }}
            />
          </label>
          <div className="row">
            <button className="btn btn-primary">{t('common.save')}</button>
            {profileMsg && <span className={profileMsg === 'common.saved' ? 'ok-text' : 'error'}>{t(profileMsg)}</span>}
          </div>
        </form>
        <form className="card stack left" onSubmit={changePassword}>
          <h3>{t('account.changePassword')}</h3>
          <label className="field">
            {t('account.currentPassword')}
            <input className="input" type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
          </label>
          <label className="field">
            {t('account.newPassword')}
            <input className="input" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          <div className="row">
            <button className="btn btn-primary" disabled={!password || !currentPassword}>
              {t('common.save')}
            </button>
            {pwMsg && <span className={pwMsg.ok ? 'ok-text' : 'error'}>{t(pwMsg.text)}</span>}
          </div>
        </form>
      </div>
      <section className="card stack left" style={{ marginTop: 16 }}>
        <h3>🤖 {t('account.tokens')}</h3>
        <p className="muted">{t('account.tokensIntro')}</p>
        <form className="row wrap" onSubmit={createToken}>
          <input className="input" placeholder={t('account.tokenName')} value={tokenName} maxLength={60} onChange={(e) => setTokenName(e.target.value)} />
          <button className="btn btn-primary">＋ {t('account.createToken')}</button>
        </form>
        {newToken && (
          <div className="token-box pop-in">
            <p>
              <strong>{t('account.tokenOnce')}</strong>
            </p>
            <div className="row">
              <code className="token">{newToken}</code>
              <button className="btn" type="button" onClick={() => copy(newToken)}>
                {copied ? t('account.copied') : t('account.copy')}
              </button>
            </div>
          </div>
        )}
        {!tokens ? (
          <p>{t('common.loading')}</p>
        ) : tokens.length === 0 ? (
          <p className="muted">{t('account.noTokens')}</p>
        ) : (
          <ul className="token-list">
            {tokens.map((tk) => (
              <li key={tk.id} className="row space">
                <span>
                  🔑 <strong>{tk.name}</strong>{' '}
                  <span className="muted">
                    · {fmt(tk.createdAt)} · {tk.lastUsed ? t('account.lastUsed', { date: fmt(tk.lastUsed) }) : t('account.never')}
                  </span>
                </span>
                <button
                  className="btn btn-danger"
                  title={t('common.delete')}
                  onClick={() => {
                    if (confirm(t('common.confirmDelete'))) void api.deleteToken(tk.id).then(loadTokens);
                  }}
                >
                  🗑
                </button>
              </li>
            ))}
          </ul>
        )}
        <h4>{t('account.mcpConfig')}</h4>
        <pre className="code-block">{config}</pre>
        <pre className="code-block">{`claude mcp add --transport http blitzwit ${mcpUrl} --header "Authorization: Bearer ${newToken || 'bw_…'}"`}</pre>
      </section>
    </div>
  );
}
