import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { LEGAL_PAGES, SOUNDTRACK_SLOTS, type AiProvider, type ContentReport, type LegalPage, type LegalSettings, type LimitSettings, type OpenHostingSettings, type SharingSettings, type StatsSettings, type AiSettings, type AuthSettings, type SmtpSettings, type Soundtrack, type SoundtrackList, type SoundtrackSlot, type SsoKind, type SsoProvider } from '../../shared/types';
import { api } from '../api';
import { formatBytes, LangSwitch, Logo, SsoIcon, ToolIcon } from '../components';
import { useI18n } from '../i18n';
import { MusicSelect, useMusicPreview } from '../music';
import { UserMenu, useUser } from './Login';

const EMPTY_SMTP: SmtpSettings = { host: '', port: 587, security: 'starttls', user: '', password: '', from: '' };

/** Common providers, to save typing. Any other OIDC issuer works too. */
const PRESETS: { name: string; kind: SsoKind; issuer: string }[] = [
  { name: 'Google', kind: 'oidc', issuer: 'https://accounts.google.com' },
  { name: 'Microsoft', kind: 'oidc', issuer: 'https://login.microsoftonline.com/common/v2.0' },
  { name: 'Authentik', kind: 'oidc', issuer: 'https://auth.example.com/application/o/blitzwit/' },
  { name: 'Keycloak', kind: 'oidc', issuer: 'https://sso.example.com/realms/main' },
  { name: 'GitHub', kind: 'github', issuer: '' },
];

const newProvider = (): SsoProvider => ({
  id: '',
  kind: 'oidc',
  name: '',
  issuer: '',
  clientId: '',
  clientSecret: '',
  autoCreate: false,
  allowedDomains: [],
  enabled: true,
});

/** An area of the page that keeps its own data, saved by the button at the top. */
interface Area {
  dirty: boolean;
  save: () => Promise<void>;
}

const AreasContext = createContext<{ areas: Map<string, Area>; edited: () => void }>({ areas: new Map(), edited: () => undefined });

/**
 * Loads the data of an area and signs it up for the page's Save button.
 * `title` is the text key of the area's heading, which names it when saving fails.
 */
function useArea<T>(title: string, load: () => Promise<T>, save: (value: T) => Promise<T>) {
  const { areas, edited } = useContext(AreasContext);
  const [value, setValue] = useState<T>();
  const [clean, setClean] = useState('');
  const apply = (v: T) => {
    setValue(v);
    setClean(JSON.stringify(v));
  };
  useEffect(() => {
    load().then(apply).catch(() => undefined);
  }, []);
  // Runs after every render, so that the Save button always sees the current input.
  useEffect(() => {
    if (value === undefined) return;
    areas.set(title, { dirty: JSON.stringify(value) !== clean, save: async () => apply(await save(value)) });
    return () => void areas.delete(title);
  });
  const set = (v: T) => {
    setValue(v);
    edited();
  };
  return { value, set, apply };
}

export function Settings() {
  const { t, lang } = useI18n();
  const { user } = useUser();
  const [s, setS] = useState<AuthSettings>();
  const [smtpOn, setSmtpOn] = useState(false);
  const [msg, setMsg] = useState('');
  const [testTo, setTestTo] = useState(user.email ?? '');
  const [testMsg, setTestMsg] = useState('');
  const [callback, setCallback] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ title?: string; error: string }[]>([]);
  const areas = useRef(new Map<string, Area>()).current;
  const edited = () => {
    setMsg('');
    setFailed([]);
  };

  useEffect(() => {
    api
      .adminSettings()
      .then((x) => {
        setS({ ...x, publicUrl: x.publicUrl || window.location.origin });
        setSmtpOn(!!x.smtp);
      })
      .catch((e) => setMsg(e.message));
    void api.ssoCallbackUrl().then((r) => setCallback(r.url));
  }, []);

  if (!s) return <div className="center-screen">{msg ? t(msg) : t('common.loading')}</div>;

  const smtp = s.smtp ?? EMPTY_SMTP;
  const set = (patch: Partial<AuthSettings>) => {
    setS({ ...s, ...patch });
    edited();
  };
  const setSmtp = (patch: Partial<SmtpSettings>) => set({ smtp: { ...smtp, ...patch } });
  const setSso = (i: number, patch: Partial<SsoProvider>) => set({ sso: s.sso.map((p, j) => (j === i ? { ...p, ...patch } : p)) });

  const switchSmtp = (on: boolean) => {
    setSmtpOn(on);
    edited();
  };

  const applyPreset = (i: number, preset: (typeof PRESETS)[number]) => {
    const p = s.sso[i];
    // Keep a name the admin typed, but not the one of another preset.
    const name = !p.name || PRESETS.some((x) => x.name === p.name) ? preset.name : p.name;
    // The server drops the stored secret when the kind changes, so don't claim that it is still there.
    setSso(i, { name, kind: preset.kind, issuer: preset.issuer, ...(p.kind !== preset.kind && { clientSecretSet: false }) });
  };

  const saveBase = async () => {
    const saved = await api.saveAdminSettings({ ...s, smtp: smtpOn ? smtp : null });
    setS(saved);
    setSmtpOn(!!saved.smtp);
  };

  /** Saves the whole page. An area that fails doesn't keep the others from being saved. */
  const save = async () => {
    setBusy(true);
    edited();
    const errors: typeof failed = [];
    const attempt = (run: () => Promise<void>, title?: string) => run().catch((e) => void errors.push({ title, error: (e as Error).message }));
    await attempt(saveBase);
    for (const [title, area] of [...areas]) if (area.dirty) await attempt(area.save, title);
    setFailed(errors);
    if (!errors.length) setMsg('common.saved');
    setBusy(false);
  };

  const test = async () => {
    setTestMsg('');
    setBusy(true);
    try {
      await saveBase();
      await api.testEmail(testTo, lang);
      setTestMsg('settings.testSent');
    } catch (e) {
      setTestMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const mailReady = smtpOn && !!smtp.host && !!smtp.from;
  const toggle = (checked: boolean, onChange: (v: boolean) => void, label: string, disabled = false) => (
    <label className={`switch-row ${disabled ? 'disabled' : ''}`}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="switch" />
      {label}
    </label>
  );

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
      <div className="row space settings-bar">
        <h1>⚙️ {t('settings.title')}</h1>
        <div className="row">
          {msg && <span className="ok-text">{t(msg)}</span>}
          {failed.length > 0 && (
            <div className="error" role="alert">
              {failed.map((f) => (
                <div key={f.title ?? ''}>
                  {f.title && `${t(f.title)}: `}
                  {t(f.error)}
                </div>
              ))}
            </div>
          )}
          <button className="btn btn-primary" disabled={busy} onClick={() => void save()}>
            💾 {t('common.save')}
          </button>
        </div>
      </div>

      <section className="card stack left settings-section">
        <h3>🌍 {t('settings.publicUrl')}</h3>
        <p className="muted">{t('settings.publicUrlHint')}</p>
        <input className="input" placeholder="https://quiz.example.com" value={s.publicUrl ?? ''} onChange={(e) => set({ publicUrl: e.target.value.trim() })} />
      </section>

      <section className="card stack left settings-section">
        <h3>✉️ {t('settings.smtp')}</h3>
        <p className="muted">{t('settings.smtpIntro')}</p>
        {toggle(smtpOn, switchSmtp, t('settings.smtpOn'))}
        {smtpOn && (
          <div className="form-grid">
            <label className="field">
              {t('settings.host')}
              <input className="input" placeholder="smtp.example.com" value={smtp.host} onChange={(e) => setSmtp({ host: e.target.value })} />
            </label>
            <label className="field">
              {t('settings.security')}
              <select
                className="input"
                value={smtp.security}
                onChange={(e) => {
                  const security = e.target.value as SmtpSettings['security'];
                  setSmtp({ security, port: security === 'tls' ? 465 : security === 'starttls' ? 587 : 25 });
                }}
              >
                <option value="starttls">STARTTLS</option>
                <option value="tls">SSL/TLS</option>
                <option value="none">{t('settings.noEncryption')}</option>
              </select>
            </label>
            <label className="field">
              {t('settings.port')}
              <input className="input" type="number" value={smtp.port} onChange={(e) => setSmtp({ port: Number(e.target.value) })} />
            </label>
            <label className="field">
              {t('login.username')}
              <input className="input" autoComplete="off" value={smtp.user} onChange={(e) => setSmtp({ user: e.target.value })} />
            </label>
            <label className="field">
              {t('login.password')}
              <input
                className="input"
                type="password"
                autoComplete="new-password"
                placeholder={smtp.passwordSet ? t('settings.secretKept') : ''}
                value={smtp.password ?? ''}
                onChange={(e) => setSmtp({ password: e.target.value })}
              />
            </label>
            <label className="field">
              {t('settings.from')}
              <input className="input" placeholder="Blitzwit <quiz@example.com>" value={smtp.from} onChange={(e) => setSmtp({ from: e.target.value })} />
            </label>
          </div>
        )}
        {smtpOn && (
          <div className="row wrap">
            <input className="input" type="email" placeholder={t('auth.email')} value={testTo} onChange={(e) => setTestTo(e.target.value)} />
            <button className="btn" disabled={!mailReady || !testTo || busy} onClick={() => void test()}>
              📨 {t('settings.sendTest')}
            </button>
            {testMsg && <span className={testMsg.startsWith('error') ? 'error' : 'ok-text'}>{t(testMsg)}</span>}
          </div>
        )}
      </section>

      <section className="card stack left settings-section">
        <h3>📝 {t('settings.signup')}</h3>
        {toggle(s.emailSignup && mailReady, (v) => set({ emailSignup: v }), t('settings.emailSignup'), !mailReady)}
        {!mailReady && <p className="muted small">{t('settings.needsSmtp')}</p>}
        <label className="field">
          {t('settings.signupDomains')}
          <input
            className="input"
            placeholder="example.com, school.de"
            value={s.signupDomains.join(', ')}
            onChange={(e) => set({ signupDomains: e.target.value.split(/[\s,;]+/).filter(Boolean) })}
          />
          <span className="muted small">{t('settings.domainsHint')}</span>
        </label>
        {toggle(s.requireApproval, (v) => set({ requireApproval: v }), t('settings.requireApproval'))}
        <p className="muted small">{t('settings.requireApprovalHint')}</p>
        {toggle(s.passkeys, (v) => set({ passkeys: v }), t('settings.passkeys'))}
        <p className="muted small">{t('settings.passkeysHint')}</p>
      </section>

      <section className="card stack left settings-section">
        <h3>🌐 {t('settings.sso')}</h3>
        <p className="muted">{t('settings.ssoIntro')}</p>
        <label className="field">
          {t('settings.callbackUrl')}
          <code className="token">{callback}</code>
        </label>
        {s.sso.map((p, i) => (
          <div key={i} className="sso-box stack left">
            <div className="row space">
              <strong>
                <SsoIcon kind={p.kind} /> {p.name || t('settings.newProvider')}
              </strong>
              <div className="row">
                {toggle(p.enabled, (v) => setSso(i, { enabled: v }), t('settings.enabled'))}
                <button className="btn btn-danger" title={t('common.delete')} onClick={() => set({ sso: s.sso.filter((_, j) => j !== i) })}>
                  <ToolIcon name="trash" />
                </button>
              </div>
            </div>
            <div className="row wrap small">
              {PRESETS.map((pr) => (
                <button key={pr.name} className="btn small" onClick={() => applyPreset(i, pr)}>
                  {pr.name}
                </button>
              ))}
            </div>
            {p.kind === 'github' && <p className="muted small">{t('settings.githubHint')}</p>}
            <div className="form-grid">
              <label className="field">
                {t('settings.buttonName')}
                <input className="input" placeholder="Google" value={p.name} onChange={(e) => setSso(i, { name: e.target.value })} />
              </label>
              {p.kind === 'oidc' && (
                <label className="field">
                  {t('settings.issuer')}
                  <input className="input" placeholder="https://accounts.google.com" value={p.issuer} onChange={(e) => setSso(i, { issuer: e.target.value })} />
                </label>
              )}
              <label className="field">
                Client ID
                <input className="input" autoComplete="off" value={p.clientId} onChange={(e) => setSso(i, { clientId: e.target.value })} />
              </label>
              <label className="field">
                Client Secret
                <input
                  className="input"
                  type="password"
                  autoComplete="new-password"
                  placeholder={p.clientSecretSet ? t('settings.secretKept') : ''}
                  value={p.clientSecret ?? ''}
                  onChange={(e) => setSso(i, { clientSecret: e.target.value })}
                />
              </label>
              <label className="field">
                {t('settings.ssoDomains')}
                <input
                  className="input"
                  placeholder="example.com"
                  value={p.allowedDomains.join(', ')}
                  onChange={(e) => setSso(i, { allowedDomains: e.target.value.split(/[\s,;]+/).filter(Boolean) })}
                />
              </label>
            </div>
            {toggle(p.autoCreate, (v) => setSso(i, { autoCreate: v }), t('settings.autoCreate'))}
            <p className="muted small">{t('settings.autoCreateHint')}</p>
          </div>
        ))}
        <button className="btn" onClick={() => set({ sso: [...s.sso, newProvider()] })}>
          ＋ {t('settings.addProvider')}
        </button>
      </section>

      <ContentReports />
      <AreasContext.Provider value={{ areas, edited }}>
        <LegalSection />
        <OpenHostingSection />
        <SharingSection />
        <StatsSection />
        <LimitsSection />
        <AiSection />
      </AreasContext.Provider>
      <Soundtracks />
    </div>
  );
}

const MB = 1024 * 1024;

const AI_DEFAULTS: Record<Exclude<AiProvider, 'off'>, { model: string; baseUrl: string }> = {
  anthropic: { model: 'claude-opus-5-5', baseUrl: '' },
  openai: { model: 'gpt-5', baseUrl: 'https://api.openai.com/v1' },
};

/** Complaints about quizzes sent by players. Shown only when there are some. */
function ContentReports() {
  const { t, lang } = useI18n();
  const [list, setList] = useState<ContentReport[]>([]);
  const load = () => api.contentReports().then(setList).catch(() => undefined);
  useEffect(() => {
    void load();
  }, []);
  if (!list.length) return null;
  const dismiss = async (r: ContentReport) => {
    await api.deleteContentReport(r.id);
    await load();
  };
  const stop = async (r: ContentReport) => {
    await api.stopReported(r.id);
    await dismiss(r);
  };
  const removeQuiz = async (r: ContentReport) => {
    if (!window.confirm(t('reports.deleteQuizConfirm', { title: r.quizTitle }))) return;
    await api.deleteQuiz(r.quizId).catch(() => undefined);
    for (const x of list.filter((x) => x.quizId === r.quizId)) await api.deleteContentReport(x.id);
    await load();
  };
  return (
    <section className="card stack left settings-section content-reports">
      <h3>⚑ {t('reports.content')}</h3>
      <p className="muted">{t('reports.contentIntro')}</p>
      {list.map((r) => (
        <div key={r.id} className="content-report">
          <div>
            <strong>{r.quizTitle || (r.content ? t('reports.noAccount') : t('reports.quizGone'))}</strong>
            {r.ownerName && <span className="muted"> · {r.ownerName}</span>}
            <span className="muted"> · {new Date(r.createdAt).toLocaleString(lang)}</span>
          </div>
          <div>
            <span className="pill">{t(`report.reason.${r.reason}`)}</span> {r.details}
          </div>
          {r.contact && (
            <div className="small">
              {t('report.contact')}: {r.contact}
            </div>
          )}
          {r.content && (
            <details>
              <summary>{t('reports.showContent')}</summary>
              <pre className="report-content">{r.content}</pre>
            </details>
          )}
          <div className="row wrap">
            {r.ref && (
              <button className="btn btn-danger" onClick={() => void stop(r)}>
                ⏹ {t(r.source === 'live' ? 'reports.stopGame' : 'reports.deleteChallenge')}
              </button>
            )}
            {r.quizTitle && (
              <a className="btn" href={`#/edit/${r.quizId}`}>
                {t('reports.openQuiz')}
              </a>
            )}
            {r.quizTitle && (
              <button className="btn btn-danger" onClick={() => void removeQuiz(r)}>
                <ToolIcon name="trash" /> {t('reports.deleteQuiz')}
              </button>
            )}
            <button className="btn" onClick={() => void dismiss(r)}>
              {t('reports.dismiss')}
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}

/** Hosting without an account: on/off switch and how much temporary space it may use. */
function OpenHostingSection() {
  const { t } = useI18n();
  const [used, setUsed] = useState(0);
  const unpack = (r: { settings: OpenHostingSettings; usedBytes: number }) => {
    setUsed(r.usedBytes);
    return r.settings;
  };
  const { value: s, set: setS } = useArea<OpenHostingSettings>(
    'open.title',
    () => api.openHosting().then(unpack),
    (v) => api.saveOpenHosting(v).then(unpack),
  );
  if (!s) return null;
  const num = (k: Exclude<keyof OpenHostingSettings, 'enabled'>, min: number, max: number) => (
    <label className="field-inline" key={k}>
      {t(`open.${k}`)}
      <input
        className="input input-num"
        type="number"
        min={min}
        max={max}
        value={s[k]}
        onChange={(e) => setS({ ...s, [k]: Math.min(max, Math.max(min, Math.round(Number(e.target.value) || 0))) })}
      />
    </label>
  );
  return (
    <section className="card stack left settings-section open-hosting">
      <h3>🚀 {t('open.title')}</h3>
      <p className="muted">{t('open.intro')}</p>
      <label className="switch-row">
        <input type="checkbox" checked={s.enabled} onChange={(e) => setS({ ...s, enabled: e.target.checked })} />
        <span className="switch" />
        {t('open.enabled')}
      </label>
      {num('gameMb', 1, 2000)}
      {num('totalMb', 1, 1_000_000)}
      {num('gamesPerHour', 1, 10_000)}
      {num('challengeDays', 0, 90)}
      <p className="muted small">{t('open.hint')}</p>
      <p className="small">{t('open.used', { used: formatBytes(used) })}</p>
    </section>
  );
}

/** Lets the admin turn off sharing quizzes between hosts. */
function SharingSection() {
  const { t } = useI18n();
  const { value: s, set: setS } = useArea<SharingSettings>('sharing.title', api.sharing, api.saveSharing);
  if (!s) return null;
  return (
    <section className="card stack left settings-section sharing-section">
      <h3>🤝 {t('sharing.title')}</h3>
      <p className="muted">{t('sharing.intro')}</p>
      <label className="switch-row">
        <input type="checkbox" checked={s.enabled} onChange={(e) => setS({ enabled: e.target.checked })} />
        <span className="switch" />
        {t('sharing.enabled')}
      </label>
      <p className="muted small">{t('sharing.hint')}</p>
    </section>
  );
}

/** Turns the anonymous daily totals on and off. */
function StatsSection() {
  const { t } = useI18n();
  const { value: s, set: setS } = useArea<StatsSettings>('stats.title', api.statsSettings, api.saveStatsSettings);
  if (!s) return null;
  return (
    <section className="card stack left settings-section">
      <h3>📊 {t('stats.title')}</h3>
      <p className="muted">{t('stats.intro')}</p>
      <label className="switch-row">
        <input type="checkbox" checked={s.enabled} onChange={(e) => setS({ enabled: e.target.checked })} />
        <span className="switch" />
        {t('stats.enabled')}
      </label>
      <p className="muted small">{t('stats.hint')}</p>
      <div className="row">
        <a className="btn" href="#/stats">
          {t('stats.open')}
        </a>
      </div>
    </section>
  );
}

/** Storage quota, quiz limit and upload rate for hosts, plus what's on disk. */
function LimitsSection() {
  const { t } = useI18n();
  const { value: l, set: setL } = useArea<LimitSettings>('settings.limits', api.limits, api.saveLimits);
  const [disk, setDisk] = useState<{ db: number; uploads: number; music: number }>();
  const [msg, setMsg] = useState('');
  const [done, setDone] = useState('');
  const loadDisk = () => api.adminStorage().then((s) => setDisk(s.disk)).catch(() => undefined);
  useEffect(() => {
    void loadDisk();
  }, []);
  if (!l) return null;
  const num = (k: keyof LimitSettings, label: string, unit: string) => (
    <label className="field-inline" key={k}>
      {t(label)}
      <input
        className="input input-num"
        type="number"
        min={0}
        value={l[k]}
        onChange={(e) => setL({ ...l, [k]: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
      />
      {t(unit)}
    </label>
  );
  const cleanup = async () => {
    setMsg('');
    try {
      const n = await api.cleanupStorage();
      setMsg('settings.saved');
      setDone(t('settings.cleanupDone', { files: n.files, size: formatBytes(n.bytes) }));
      await loadDisk();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  return (
    <section className="card stack left settings-section">
      <h3>💾 {t('settings.limits')}</h3>
      <p className="muted">{t('settings.limitsIntro')}</p>
      {num('quotaMb', 'settings.quota', 'settings.mbPerHost')}
      {num('maxQuizzes', 'settings.maxQuizzes', 'settings.perHost')}
      {num('uploadsPerHour', 'settings.uploadRate', 'settings.perHour')}
      <p className="muted small">{t('settings.limitsHint')}</p>
      {disk && (
        <p className="small">
          {t('settings.disk', { db: formatBytes(disk.db), uploads: formatBytes(disk.uploads), music: formatBytes(disk.music) })}
        </p>
      )}
      <div className="row wrap">
        <button className="btn" onClick={() => void cleanup()}>
          🧹 {t('settings.cleanup')}
        </button>
      </div>
      <p className="muted small">{t('settings.cleanupHint')}</p>
      {msg && <p className={msg === 'settings.saved' ? 'ok-text' : 'error'}>{done && msg === 'settings.saved' ? done : t(msg)}</p>}
    </section>
  );
}

/** Imprint, privacy policy, terms and the retention period. */
function LegalSection() {
  const { t } = useI18n();
  const { value: s, set: setS } = useArea<LegalSettings>('settings.legal', api.legalSettings, api.saveLegalSettings);
  const [page, setPage] = useState<LegalPage>('imprint');
  if (!s) return null;
  const setText = (l: 'en' | 'de', v: string) => setS({ ...s, pages: { ...s.pages, [page]: { ...s.pages[page], [l]: v } } });
  const missing = LEGAL_PAGES.filter((p) => p !== 'terms' && !s.pages[p].en.trim() && !s.pages[p].de.trim());
  return (
    <section className="card stack left settings-section">
      <h3>⚖️ {t('settings.legal')}</h3>
      <p className="muted">{t('settings.legalIntro')}</p>
      {missing.length > 0 && <p className="warn-text">{t('settings.legalMissing', { pages: missing.map((p) => t(`legal.${p}`)).join(', ') })}</p>}
      <div className="seg" role="tablist">
        {LEGAL_PAGES.map((p) => (
          <button key={p} role="tab" aria-selected={page === p} className={`seg-btn ${page === p ? 'on' : ''}`} onClick={() => setPage(p)}>
            {t(`legal.${p}`)}
          </button>
        ))}
      </div>
      {(['en', 'de'] as const).map((l) => (
        <label key={l} className="field">
          {l === 'en' ? 'English' : 'Deutsch'}
          <textarea className="input legal-input" maxLength={20000} value={s.pages[page][l]} onChange={(e) => setText(l, e.target.value)} />
        </label>
      ))}
      <p className="muted small">{t('settings.legalFormat')}</p>
      <label className="field-inline">
        {t('settings.retention')}
        <input
          className="input input-num"
          type="number"
          min={0}
          max={3650}
          value={s.reportDays}
          onChange={(e) => setS({ ...s, reportDays: Math.min(3650, Math.max(0, Math.round(Number(e.target.value) || 0))) })}
        />
        {t('settings.retentionDays')}
      </label>
      <p className="muted small">{t('settings.retentionHint')}</p>
      <div className="row">
        <a className="btn" href={`#/legal/${page}`} target="_blank" rel="noreferrer">
          {t('settings.legalPreview')}
        </a>
      </div>
    </section>
  );
}

/** The key field starts empty: the server never sends the stored key. */
const withKey = (s: AiSettings) => ({ ...s, key: '' });

/** Admin setup for the AI quiz generator. */
function AiSection() {
  const { t } = useI18n();
  const store = (v: AiSettings & { key: string }, apiKey: string) =>
    api.saveAiSettings({ provider: v.provider, model: v.model, baseUrl: v.provider === 'openai' ? v.baseUrl : '', apiKey }).then(withKey);
  const { value: s, set: setS, apply } = useArea<AiSettings & { key: string }>(
    'settings.ai',
    () => api.aiSettings().then(withKey),
    (v) => store(v, v.key),
  );
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  if (!s) return null;
  if (s.locked) {
    return (
      <section className="card stack left settings-section">
        <h3>✨ {t('settings.ai')}</h3>
        <p className="muted">{t('settings.aiLocked')}</p>
      </section>
    );
  }

  const set = (patch: Partial<AiSettings & { key: string }>) => setS({ ...s, ...patch });
  const pick = (provider: AiProvider) => {
    const d = provider === 'off' ? undefined : AI_DEFAULTS[provider];
    set({ provider, model: d && (!s.model || Object.values(AI_DEFAULTS).some((x) => x.model === s.model)) ? d.model : s.model, baseUrl: d ? s.baseUrl || d.baseUrl : s.baseUrl });
  };
  const removeKey = async () => {
    setBusy(true);
    setMsg('');
    try {
      apply(await store(s, '-'));
      setMsg('settings.saved');
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card stack left settings-section">
      <h3>✨ {t('settings.ai')}</h3>
      <p className="muted">{t('settings.aiIntro')}</p>
      <label className="field">
        {t('settings.aiProvider')}
        <select className="select" value={s.provider} onChange={(e) => pick(e.target.value as AiProvider)}>
          <option value="off">{t('settings.aiOff')}</option>
          <option value="anthropic">Anthropic (Claude)</option>
          <option value="openai">{t('settings.aiOpenai')}</option>
        </select>
      </label>
      {s.provider !== 'off' && (
        <>
          {s.provider === 'openai' && (
            <label className="field">
              {t('settings.aiBaseUrl')}
              <input className="input" value={s.baseUrl} maxLength={300} placeholder="http://ollama:11434/v1" onChange={(e) => set({ baseUrl: e.target.value })} />
              <span className="muted small">{t('settings.aiBaseUrlHint')}</span>
            </label>
          )}
          <label className="field">
            {t('settings.aiModel')}
            <input className="input" value={s.model} maxLength={100} placeholder={AI_DEFAULTS[s.provider].model} onChange={(e) => set({ model: e.target.value })} />
          </label>
          <label className="field">
            {t('settings.aiKey')}
            <input
              className="input"
              type="password"
              autoComplete="new-password"
              value={s.key}
              maxLength={500}
              placeholder={s.apiKeySet ? t('settings.secretKept') : s.provider === 'openai' ? t('settings.aiKeyOptional') : ''}
              onChange={(e) => set({ key: e.target.value })}
            />
          </label>
          <p className="muted small">{t('settings.aiCost')}</p>
        </>
      )}
      {s.apiKeySet && s.provider !== 'off' && (
        <div className="row">
          <button className="btn" disabled={busy} onClick={() => void removeKey()}>
            {t('settings.aiRemoveKey')}
          </button>
        </div>
      )}
      {msg && <p className={msg === 'settings.saved' ? 'ok-text' : 'error'}>{t(msg)}</p>}
    </section>
  );
}

/** Admin list of uploaded music. Changes apply right away, without the page's Save button. */
function Soundtracks() {
  const { t } = useI18n();
  const [music, setMusic] = useState<SoundtrackList>();
  const list = music?.tracks;
  const preview = useMusicPreview(music);
  const [file, setFile] = useState<File>();
  const [name, setName] = useState('');
  const [slot, setSlot] = useState<SoundtrackSlot>('lobby');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [inputKey, setInputKey] = useState(0);

  const load = () =>
    api
      .soundtracks()
      .then(setMusic)
      .catch((e) => setMsg((e as Error).message));
  useEffect(() => {
    void load();
  }, []);

  const upload = async () => {
    if (!file) return;
    setBusy(true);
    setMsg('');
    try {
      await api.uploadSoundtrack(file, name.trim() || file.name.replace(/\.[^.]+$/, '').slice(0, 60), slot);
      setFile(undefined);
      setName('');
      setInputKey((k) => k + 1);
      setMsg('settings.musicUploaded');
      await load();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const update = async (x: Soundtrack, patch: Partial<Pick<Soundtrack, 'name' | 'slot'>>) => {
    const next = { ...x, ...patch };
    if (!next.name.trim()) return;
    try {
      await api.updateSoundtrack(x.id, next.name.trim(), next.slot);
      await load();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  const setDefault = async (sl: SoundtrackSlot, value: string) => {
    if (!music) return;
    setMsg('');
    try {
      setMusic(await api.saveMusicDefaults({ ...music.defaults, [sl]: value }));
      setMsg('settings.saved');
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  const remove = async (x: Soundtrack) => {
    if (!window.confirm(t('settings.musicDeleteConfirm', { name: x.name }))) return;
    try {
      await api.deleteSoundtrack(x.id);
      await load();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  return (
    <section className="card stack left settings-section">
      <h3>🎵 {t('settings.music')}</h3>
      {music && (
        <>
          <h4>{t('settings.musicDefaults')}</h4>
          <p className="muted">{t('settings.musicDefaultsIntro')}</p>
          {SOUNDTRACK_SLOTS.map((sl) => (
            <MusicSelect key={sl} slot={sl} value={music.defaults[sl]} music={music} preview={preview} onChange={(v) => void setDefault(sl, v)} />
          ))}
          {msg === 'settings.saved' && <p className="ok-text">{t(msg)}</p>}
        </>
      )}
      <h4>{t('settings.musicOwn')}</h4>
      <p className="muted">{t('settings.musicIntro')}</p>
      {list && list.length === 0 && <p className="muted small">{t('settings.musicEmpty')}</p>}
      {list?.map((x) => (
        <div key={x.id} className="soundtrack-row">
          <input
            className="input"
            defaultValue={x.name}
            maxLength={60}
            aria-label={t('settings.musicName')}
            onBlur={(e) => e.target.value.trim() !== x.name && void update(x, { name: e.target.value })}
          />
          <select className="select" value={x.slot} aria-label={t('settings.musicSlot')} onChange={(e) => void update(x, { slot: e.target.value as SoundtrackSlot })}>
            {SOUNDTRACK_SLOTS.map((sl) => (
              <option key={sl} value={sl}>
                {t(`settings.slot.${sl}`)}
              </option>
            ))}
          </select>
          <audio controls preload="none" src={x.url} />
          <span className="muted small">{(x.size / MB).toFixed(1)} MB</span>
          <button className="btn btn-danger" onClick={() => void remove(x)}>
            <ToolIcon name="trash" /> {t('common.delete')}
          </button>
        </div>
      ))}
      <div className="soundtrack-upload">
        <input key={inputKey} type="file" accept="audio/*,.mp3,.ogg,.opus,.wav,.flac,.m4a,.webm" onChange={(e) => setFile(e.target.files?.[0])} />
        <input className="input" placeholder={t('settings.musicName')} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        <select className="select" value={slot} aria-label={t('settings.musicSlot')} onChange={(e) => setSlot(e.target.value as SoundtrackSlot)}>
          {SOUNDTRACK_SLOTS.map((sl) => (
            <option key={sl} value={sl}>
              {t(`settings.slot.${sl}`)}
            </option>
          ))}
        </select>
        <button className="btn btn-primary" disabled={!file || busy} onClick={() => void upload()}>
          ⬆ {busy ? t('common.loading') : t('settings.musicUpload')}
        </button>
      </div>
      <p className="muted small">{t('settings.musicHint')}</p>
      {msg && msg !== 'settings.saved' && <p className={msg === 'settings.musicUploaded' ? 'ok-text' : 'error'}>{t(msg)}</p>}
    </section>
  );
}
