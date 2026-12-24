import { useEffect, useState } from 'react';
import { startRegistration } from '@simplewebauthn/browser';
import type { ApiTokenInfo, AppConfig, IdentityInfo, PasskeyInfo } from '../../shared/types';
import { go, queryParam } from '../App';
import { api, session } from '../api';
import { LangSwitch, Logo, Modal, usePublicBase, ToolIcon } from '../components';
import { isErrorKey, useI18n } from '../i18n';
import { UserMenu, useUser } from './Login';
import { RecoveryCodes } from './Recovery';

export function Account() {
  const { t, lang } = useI18n();
  const base = usePublicBase();
  const { user, setUser } = useUser();
  const [displayName, setDisplayName] = useState(user.displayName);
  const [email, setEmail] = useState(user.email ?? '');
  const [emailMsg, setEmailMsg] = useState('');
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

  const saveEmail = async () => {
    try {
      const u = await api.setEmail(email, lang);
      setUser(u);
      setEmailMsg(u.email && !u.emailVerified ? 'account.emailSent' : 'common.saved');
    } catch (err) {
      setEmailMsg((err as Error).message);
    }
  };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.updateMe({ password, currentPassword: user.hasPassword ? currentPassword : undefined });
      if (res.token) session.set(res.token);
      setUser(res.user);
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

  const mcpUrl = `${base}/mcp`;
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
          <label className="field">
            {t('auth.email')}
            <div className="row">
              <input className="input grow" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              {user.email && (user.emailVerified ? <span className="pill pill-share">✔ {t('account.verified')}</span> : <span className="pill pill-warn">{t('account.unverified')}</span>)}
              <button type="button" className="btn" disabled={email === (user.email ?? '')} onClick={() => void saveEmail()}>
                {t('common.save')}
              </button>
            </div>
            {emailMsg && <span className={emailMsg.startsWith('error') ? 'error' : 'ok-text'}>{t(emailMsg)}</span>}
          </label>
          <div className="row">
            <button className="btn btn-primary">{t('common.save')}</button>
            {profileMsg && <span className={profileMsg === 'common.saved' ? 'ok-text' : 'error'}>{t(profileMsg)}</span>}
          </div>
        </form>
        <form className="card stack left" onSubmit={changePassword}>
          <h3>{t(user.hasPassword ? 'account.changePassword' : 'account.setPassword')}</h3>
          {user.hasPassword ? (
            <label className="field">
              {t('account.currentPassword')}
              <input className="input" type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
            </label>
          ) : (
            <p className="muted">{t('account.noPasswordYet')}</p>
          )}
          <label className="field">
            {t('account.newPassword')}
            <input className="input" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          <div className="row">
            <button className="btn btn-primary" disabled={!password || (user.hasPassword && !currentPassword)}>
              {t('common.save')}
            </button>
            {pwMsg && <span className={pwMsg.ok ? 'ok-text' : 'error'}>{t(pwMsg.text)}</span>}
          </div>
        </form>
      </div>
      <SignInMethods />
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
                  <ToolIcon name="trash" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <h4>{t('account.mcpConfig')}</h4>
        <pre className="code-block">{config}</pre>
        <pre className="code-block">{`claude mcp add --transport http blitzwit ${mcpUrl} --header "Authorization: Bearer ${newToken || 'bw_…'}"`}</pre>
      </section>
      <DeleteAccount />
    </div>
  );
}

function SignInMethods() {
  const { t, lang } = useI18n();
  const { user } = useUser();
  const [codesLeft, setCodesLeft] = useState(0);
  const [showCodes, setShowCodes] = useState(false);
  const [cfg, setCfg] = useState<AppConfig>();
  const [passkeys, setPasskeys] = useState<PasskeyInfo[]>([]);
  const [identities, setIdentities] = useState<IdentityInfo[]>([]);
  const [msg, setMsg] = useState(() => (isErrorKey(queryParam('error')) ? queryParam('error')! : queryParam('linked') ? 'account.linked' : queryParam('recovered') ? 'recovery.used' : ''));
  const [name, setName] = useState('');

  const load = () => {
    void api.passkeys().then(setPasskeys);
    void api.identities().then(setIdentities);
    void api.recoveryCodesLeft().then((r) => setCodesLeft(r.left));
  };
  useEffect(() => {
    void api.config().then(setCfg);
    load();
  }, []);
  if (!cfg) return null;

  const supported = !!window.PublicKeyCredential && window.isSecureContext;
  const addPasskey = async () => {
    setMsg('');
    try {
      const options = await api.passkeyRegisterOptions();
      let response;
      try {
        response = await startRegistration({ optionsJSON: options as Parameters<typeof startRegistration>[0]['optionsJSON'] });
      } catch {
        throw new Error('error.passkeyCancelled');
      }
      await api.addPasskey(response, name || guessDevice());
      setName('');
      setMsg('account.passkeyAdded');
      load();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const link = async (provider: string) => {
    const { url } = await api.linkIdentity(provider);
    window.location.href = url;
  };
  const fmt = (iso: string) => new Date(iso).toLocaleDateString(lang);
  const linked = new Set(identities.map((i) => i.provider));

  return (
    <section className="card stack left" style={{ marginTop: 16 }}>
      <h3>🔐 {t('account.signIn')}</h3>
      {msg && <p className={msg.startsWith('error') ? 'error' : 'ok-text'}>{t(msg)}</p>}
      {cfg.auth.passkeys && (
        <>
          <h4>🔑 {t('account.passkeys')}</h4>
          <p className="muted">{t('account.passkeysIntro')}</p>
          {passkeys.length > 0 && (
            <ul className="token-list">
              {passkeys.map((p) => (
                <li key={p.id} className="row space">
                  <span>
                    🔑 <strong>{p.name}</strong>{' '}
                    <span className="muted">
                      · {fmt(p.createdAt)} · {p.lastUsed ? t('account.lastUsed', { date: fmt(p.lastUsed) }) : t('account.never')}
                    </span>
                  </span>
                  <button
                    className="btn btn-danger"
                    title={t('common.delete')}
                    onClick={() => {
                      if (confirm(t('common.confirmDelete'))) void api.deletePasskey(p.id).then(load);
                    }}
                  >
                    <ToolIcon name="trash" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {supported ? (
            <div className="row wrap">
              <input className="input" placeholder={t('account.passkeyName')} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
              <button className="btn btn-primary" onClick={() => void addPasskey()}>
                ＋ {t('account.addPasskey')}
              </button>
            </div>
          ) : (
            <p className="muted">{t('account.passkeysNeedHttps')}</p>
          )}
          {(passkeys.length > 0 || codesLeft > 0) && (
            <>
              <h4>🛟 {t('recovery.title')}</h4>
              <p className="muted">{t('recovery.accountIntro')}</p>
              <div className="row wrap">
                <span>{t('recovery.left', { n: codesLeft })}</span>
                {passkeys.length > 0 && (
                  <button
                    className="btn"
                    onClick={() => {
                      if (!codesLeft || confirm(t('recovery.replace'))) setShowCodes(true);
                    }}
                  >
                    {t('recovery.create')}
                  </button>
                )}
              </div>
            </>
          )}
          {showCodes && (
            // Only the button closes it, a stray click would lose the codes.
            <Modal onClose={() => undefined}>
              <RecoveryCodes
                username={user.username}
                onDone={() => {
                  setShowCodes(false);
                  load();
                }}
              />
            </Modal>
          )}
        </>
      )}
      {cfg.auth.sso.length > 0 && (
        <>
          <h4>🌐 {t('account.sso')}</h4>
          <ul className="token-list">
            {cfg.auth.sso.map((p) => {
              const id = identities.find((i) => i.provider === p.id);
              return (
                <li key={p.id} className="row space">
                  <span>
                    <strong>{p.name}</strong>{' '}
                    <span className="muted">· {id ? `${t('account.connected')}${id.email ? ` (${id.email})` : ''}` : t('account.notConnected')}</span>
                  </span>
                  {linked.has(p.id) ? (
                    <button
                      className="btn"
                      onClick={() =>
                        void api
                          .unlinkIdentity(p.id)
                          .then(load)
                          .catch((e) => setMsg(e.message))
                      }
                    >
                      {t('account.disconnect')}
                    </button>
                  ) : (
                    <button className="btn btn-primary" onClick={() => void link(p.id)}>
                      {t('account.connect')}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

function guessDevice(): string {
  const ua = navigator.userAgent;
  if (/iPhone|iPad/.test(ua)) return 'iPhone/iPad';
  if (/Android/.test(ua)) return 'Android';
  if (/Mac/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows';
  return 'Passkey';
}

/** Self-service account deletion (GDPR): removes the account and everything it owns. */
function DeleteAccount() {
  const { t } = useI18n();
  const { user } = useUser();
  const [open, setOpen] = useState(false);
  const [confirmName, setConfirmName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const del = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api.deleteMe(confirmName, user.hasPassword ? password : undefined);
      session.clear();
      go('/');
      window.location.reload();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  return (
    <section className="card stack left danger-zone" style={{ marginTop: 16 }}>
      <h3>🗑 {t('account.delete')}</h3>
      <p className="muted">{t('account.deleteIntro')}</p>
      {!open ? (
        <div>
          <button className="btn btn-danger" onClick={() => setOpen(true)}>
            {t('account.delete')}
          </button>
        </div>
      ) : (
        <form className="stack left" onSubmit={del}>
          <label className="field">
            {t('account.deleteConfirm', { name: user.username })}
            <input className="input" value={confirmName} autoComplete="off" onChange={(e) => setConfirmName(e.target.value)} />
          </label>
          {user.hasPassword && (
            <label className="field">
              {t('account.currentPassword')}
              <input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
          )}
          {error && <p className="error">{t(error)}</p>}
          <div className="row">
            <button type="button" className="btn" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </button>
            <button className="btn btn-danger" disabled={confirmName.trim().toLowerCase() !== user.username.toLowerCase() || (user.hasPassword && !password)}>
              {t('account.deleteForever')}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
