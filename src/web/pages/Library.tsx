import { useEffect, useRef, useState } from 'react';
import { OPEN_RESULT_DAYS, AI_QUESTION_TYPES, DEFAULT_OPTIONS, THEMES, type AiGenerateInput, type StorageUsage, type AiQuestionType, type ThemeId, TEAM_COUNT_MAX, customMusic, customMusicId, type GameOptions, type QuizSummary, type SoundtrackList, type SoundtrackSlot } from '../../shared/types';
import { api, connect, emitAck, publicBaseUrl } from '../api';
import { formatBytes, LangSwitch, Logo, Modal, ZoomQr, ToolIcon } from '../components';
import { LANGS, LANGUAGES, type Lang } from '../../shared/langs';
import { useI18n } from '../i18n';
import { MusicSelect, useMusicPreview } from '../music';

/** Support link, shown only to signed-in hosts (never on player screens). */
const COFFEE_URL = 'https://buymeacoffee.com/christophergittner';
import { go } from '../App';
import { UserMenu, useUser } from './Login';
import { collectChallenges, mediaSrc, onUnsavedChange, sendCopy, syncFolder } from '../local';
import { splitBundle } from '../quizfile';
import { LocalStoragePanel } from './Local';

export function Library() {
  const { t } = useI18n();
  const [quizzes, setQuizzes] = useState<QuizSummary[]>();
  const [error, setError] = useState('');
  const [hosting, setHosting] = useState<QuizSummary>();
  const [assigning, setAssigning] = useState<QuizSummary>();
  const { user } = useUser();
  const canEdit = (q: QuizSummary) => q.mine || user.role === 'admin';
  const [filter, setFilter] = useState<'all' | 'mine' | 'shared'>('all');
  const fileRef = useRef<HTMLInputElement>(null);
  const [aiReady, setAiReady] = useState<boolean>();
  const [sharing, setSharing] = useState(true);
  const [usage, setUsage] = useState<StorageUsage>();
  useEffect(() => {
    void api.storage().then(setUsage).catch(() => undefined);
  }, [quizzes]);
  const [generating, setGenerating] = useState(false);
  useEffect(() => {
    void api
      .config()
      .then((c) => {
        setAiReady(!!c.ai && !user.local);
        setSharing(c.sharing);
        setChallengeDays(user.local ? c.open?.challengeDays ?? 0 : undefined);
      })
      .catch(() => undefined);
  }, []);
  /** Longest challenge without an account; undefined = no limit, 0 = not offered. */
  const [challengeDays, setChallengeDays] = useState<number | undefined>(user.local ? 0 : undefined);

  const load = () => api.quizzes().then(setQuizzes).catch((e) => setError(e.message));
  useEffect(() => {
    void (async () => {
      await load();
      if (!user.local) return;
      await syncFolder().catch(() => undefined);
      await load();
      // Results of challenges are only on the server for a while.
      await collectChallenges().catch(() => undefined);
    })();
  }, []);
  // The reminder dialog can export quizzes while the library is open.
  useEffect(() => (user.local ? onUnsavedChange(() => void load()) : undefined), []);

  const create = async () => {
    const q = await api.createQuiz({ title: t('lib.new'), questions: [] });
    go(`/edit/${q.id}`);
  };

  const toggleShare = async (q: QuizSummary) => {
    try {
      const full = await api.quiz(q.id);
      await api.shareQuiz(full, !q.shared);
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const shown = quizzes?.filter((q) => filter === 'all' || (filter === 'mine' ? q.mine : !q.mine));

  const exportQuiz = async (id: string) => {
    try {
      await api.exportQuiz(id);
      if (user.local) await load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const importQuiz = async (file: File) => {
    setError('');
    const failed = (e: unknown) => {
      const key = (e as Error).message;
      setError(/^(error|local)\./.test(key) ? key : 'lib.importFailed');
    };
    try {
      for (const quiz of await splitBundle(file)) await api.importQuiz(quiz).catch(failed);
    } catch (e) {
      failed(e);
    }
    await load();
  };

  return (
    <div className="page">
      <header className="page-head">
        <a href="#/">
          <Logo size={40} />
        </a>
        <div className="row">
          <a className="btn" href="#/bank">
            📚 {t('bank.title')}
          </a>
          <a className="btn" href="#/challenges">
            🏁 {t('challenges.title')}
          </a>
          <a className="btn" href="#/reports">
            📊 {t('lib.reports')}
          </a>
          <a className="btn" href="#/help">
            💡 {t('help.button')}
          </a>
          <UserMenu />
          <LangSwitch />
        </div>
      </header>
      <div className="row space">
        <div>
          <h1>{t('lib.title')}</h1>
          {usage && (usage.quotaBytes > 0 || usage.maxQuizzes > 0) && (
            <p className={`usage-line ${usage.quotaBytes && usage.usedBytes > usage.quotaBytes * 0.9 ? 'warn' : ''}`}>
              {usage.quotaBytes > 0 && t('lib.storage', { used: formatBytes(usage.usedBytes), quota: formatBytes(usage.quotaBytes) })}
              {usage.quotaBytes > 0 && usage.maxQuizzes > 0 && ' · '}
              {usage.maxQuizzes > 0 && t('lib.quizLimit', { n: usage.quizzes, max: usage.maxQuizzes })}
            </p>
          )}
        </div>
        <div className="row">
          <button className="btn" onClick={() => fileRef.current?.click()}>
            ⬆ {t('lib.import')}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".blitzwit,.zip,.json,application/json,application/zip"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void importQuiz(f);
              e.target.value = '';
            }}
          />
          {aiReady && (
            <button className="btn btn-ai" onClick={() => setGenerating(true)}>
              ✨ {t('ai.button')}
            </button>
          )}
          {/* Agents need an account. */}
          {aiReady === false && !user.local && (
            <a className="btn btn-ai" href="#/help/own-ai">
              🤖 {t('mcp.ownAi')}
            </a>
          )}
          <button className="btn btn-primary" onClick={create}>
            ＋ {t('lib.new')}
          </button>
        </div>
      </div>
      {generating && <GenerateDialog onClose={() => setGenerating(false)} />}
      {user.local && <LocalStoragePanel unsaved={quizzes?.filter((q) => !q.backedUp).length ?? 0} onChange={load} />}
      {/* Without sharing, only admins see quizzes of others. */}
      {!user.local && (sharing || user.role === 'admin') && <div className="seg" role="tablist">
        {(sharing ? (['all', 'mine', 'shared'] as const) : (['all', 'mine'] as const)).map((f) => (
          <button key={f} role="tab" aria-selected={filter === f} className={`seg-btn ${filter === f ? 'on' : ''}`} onClick={() => setFilter(f)}>
            {t(`lib.filter.${f}`)}
          </button>
        ))}
      </div>}
      {error && <p className="error">{t(error)}</p>}
      {!shown ? (
        <p>{t('common.loading')}</p>
      ) : shown.length === 0 ? (
        <div className="card empty">{t('lib.empty')}</div>
      ) : (
        <div className="quiz-grid">
          {shown.map((q, i) => (
            <div key={q.id} className="card quiz-card pop-in" style={{ animationDelay: `${i * 40}ms` }}>
              <div className={`quiz-cover swatch-${q.theme}`} style={q.cover ? { backgroundImage: `url(${mediaSrc(q.cover)})` } : undefined}>
                <span className="pill">
                  {q.questionCount} {t('lib.questions')}
                </span>
                {q.backedUp === false && (
                  <span className="pill pill-warn" title={t('local.unsavedHint')}>
                    ⚠ {t('local.unsaved')}
                  </span>
                )}
                {q.shared && <span className="pill pill-share">🤝 {t('lib.shared')}</span>}
              </div>
              <h3>{q.title}</h3>
              {!q.mine && <p className="owner">{t('lib.by', { name: q.ownerName })}</p>}
              <p className="muted">{q.description}</p>
              <div className="row wrap">
                <button className="btn btn-primary" onClick={() => setHosting(q)}>
                  ▶ {t('lib.host')}
                </button>
                {challengeDays !== 0 && (
                  <button className="btn" onClick={() => setAssigning(q)}>
                    🏁 {t('lib.assign')}
                  </button>
                )}
                <a className="btn" href={`#/edit/${q.id}`}>
                  {canEdit(q) ? `✎ ${t('lib.edit')}` : `👁 ${t('lib.view')}`}
                </a>
                <button className="btn" title={t('lib.duplicate')} onClick={() => api.duplicateQuiz(q.id).then(load)}>
                  <ToolIcon name="copy" />
                </button>
                <button className="btn" title={t('lib.export')} onClick={() => exportQuiz(q.id)}>
                  <ToolIcon name="download" />
                </button>
                {q.mine && !user.local && sharing && (
                  <button className={`btn ${q.shared ? 'on' : ''}`} title={t(q.shared ? 'lib.unshare' : 'lib.share')} onClick={() => toggleShare(q)}>
                    <ToolIcon name="share" />
                  </button>
                )}
                {canEdit(q) && (
                  <button
                    className="btn btn-danger"
                    title={t('common.delete')}
                    onClick={() => {
                      if (confirm(t(user.local ? 'local.deleteConfirm' : 'common.confirmDelete'))) void api.deleteQuiz(q.id).then(load);
                    }}
                  >
                    <ToolIcon name="trash" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      {hosting && <HostOptions quiz={hosting} onClose={() => setHosting(undefined)} />}
      {assigning && <AssignDialog quiz={assigning} maxDays={challengeDays} onClose={() => setAssigning(undefined)} />}
      <footer className="host-footer">
        <a className="coffee-link" href={COFFEE_URL} target="_blank" rel="noopener noreferrer">
          ☕ {t('lib.coffee')}
        </a>
      </footer>
    </div>
  );
}

const MUSIC_OPTION = { lobby: 'music', question: 'questionMusic', podium: 'podiumMusic' } as const;

/** The options of the last game started in this browser. */
function savedOptions(): GameOptions {
  try {
    const { v, ...saved } = JSON.parse(localStorage.getItem('bw.hostOptions') ?? '{}');
    // Before v2 "bouncy" was saved even if the host never touched the music, so it doesn't count as a pick.
    if (v !== 2 && saved.music === 'bouncy') delete saved.music;
    return { ...DEFAULT_OPTIONS, ...saved };
  } catch {
    return DEFAULT_OPTIONS;
  }
}

function HostOptions({ quiz, onClose }: { quiz: QuizSummary; onClose: () => void }) {
  const { t, lang } = useI18n();
  const [opts, setOpts] = useState<GameOptions>(savedOptions);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [music, setMusic] = useState<SoundtrackList>();
  useEffect(() => {
    api
      .soundtracks()
      .then((m) => {
        setMusic(m);
        // Forget picks of soundtracks that were deleted since.
        const usable = (v: string, slot: SoundtrackSlot) =>
          !customMusicId(v) || m.tracks.some((x) => x.slot === slot && customMusic(x.id) === v) ? v : 'default';
        setOpts((o) => ({
          ...o,
          music: usable(o.music, 'lobby'),
          questionMusic: usable(o.questionMusic, 'question'),
          podiumMusic: usable(o.podiumMusic, 'podium'),
        }));
      })
      .catch(() => undefined);
  }, []);
  const preview = useMusicPreview(music);

  const { user } = useUser();
  const [sent, setSent] = useState<number>();
  const start = async (test: boolean) => {
    preview.stop();
    setBusy(true);
    setError('');
    localStorage.setItem('bw.hostOptions', JSON.stringify({ ...opts, v: 2 }));
    const s = connect(true);
    type Created = { ok: true; pin: string; hostToken: string } | { ok: false; error: string };
    const game = { options: opts, test, lang };
    let res: Created;
    try {
      res = user.local
        ? await emitAck<Created>(s, 'host:createOpen', { ...(await sendCopy(quiz.id, setSent)), ...game })
        : await emitAck<Created>(s, 'host:create', { quizId: quiz.id, ...game });
    } catch (e) {
      res = { ok: false, error: (e as Error).message };
    }
    setSent(undefined);
    s.disconnect();
    setBusy(false);
    if (!res.ok) return setError(res.error);
    sessionStorage.setItem(`bw.host.${res.pin}`, res.hostToken);
    go(`/live/${res.pin}`);
  };

  const BOOL_KEYS = {
    shuffleAnswers: 'host.shuffleAnswers',
    streakBonus: 'host.streakBonus',
    showTextOnDevices: 'host.showText',
    nicknameGenerator: 'host.nicknameGenerator',
    wordFilter: 'host.wordFilter',
    teamMode: 'host.teamMode',
    powerUps: 'host.powerUps',
    battleRoyale: 'host.battleRoyale',
  } as const;
  const toggle = (k: keyof typeof BOOL_KEYS) => (
    <label className="switch-row" key={k}>
      <input type="checkbox" checked={opts[k]} onChange={(e) => setOpts({ ...opts, [k]: e.target.checked })} />
      <span className="switch" />
      {t(BOOL_KEYS[k])}
    </label>
  );

  return (
    <Modal onClose={onClose}>
      <h2>{quiz.title}</h2>
      <h4>{t('host.options')}</h4>
      <div className="stack left">
        {(Object.keys(BOOL_KEYS) as (keyof typeof BOOL_KEYS)[]).map(toggle)}
        {opts.teamMode && (
          <label className="field-inline">
            {t('host.teams')}
            <select className="select" value={opts.teamCount} onChange={(e) => setOpts({ ...opts, teamCount: Number(e.target.value) })}>
              {Array.from({ length: TEAM_COUNT_MAX - 1 }, (_, i) => i + 2).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        )}
        {(['lobby', 'question', 'podium'] as const)
          .filter((slot) => slot === 'lobby' || music?.tracks.some((x) => x.slot === slot))
          .map((slot) => {
            const key = MUSIC_OPTION[slot];
            return (
              <MusicSelect
                key={slot}
                slot={slot}
                value={opts[key]}
                music={music}
                withDefault
                preview={preview}
                onChange={(v) => setOpts((o) => ({ ...o, [key]: v }))}
              />
            );
          })}
      </div>
      {error && <p className="error">{t(error)}</p>}
      <p className="muted small">🤖 {t('test.hint')}</p>
      <div className="row end wrap">
        <button className="btn" onClick={onClose}>
          {t('common.cancel')}
        </button>
        <button className="btn" disabled={busy} onClick={() => start(true)}>
          🤖 {t('test.start')}
        </button>
        <button className="btn btn-primary" disabled={busy} onClick={() => start(false)}>
          ▶ {sent === undefined ? t('host.start') : t('local.sending', { n: Math.round(sent * 100) })}
        </button>
      </div>
    </Modal>
  );
}

function localInput(days: number): string {
  const d = new Date(Date.now() + days * 24 * 3600_000);
  d.setMinutes(0, 0, 0);
  // datetime-local wants local time without zone.
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function AssignDialog({ quiz, maxDays, onClose }: { quiz: QuizSummary; maxDays?: number; onClose: () => void }) {
  const { t } = useI18n();
  const [deadline, setDeadline] = useState(() => localInput(Math.min(7, maxDays ?? 7)));
  const [error, setError] = useState('');
  const [link, setLink] = useState('');
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState(false);

  const [busy, setBusy] = useState(false);
  const create = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await api.createChallenge(quiz.id, new Date(deadline).toISOString());
      const url = `${await publicBaseUrl()}/#/c/${res.id}`;
      setLink(url);
      setQr(url);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal onClose={onClose}>
      <h2>🏁 {t('assign.title')}</h2>
      <p className="muted">{t('assign.hint')}</p>
      <strong>{quiz.title}</strong>
      {!link ? (
        <>
          <label className="field">
            {t('assign.deadline')}
            <input className="input" type="datetime-local" max={maxDays ? localInput(maxDays) : undefined} value={deadline} onChange={(e) => setDeadline(e.target.value)} />
          </label>
          {maxDays !== undefined && <p className="muted small">{t('local.assignHint', { days: maxDays, keep: OPEN_RESULT_DAYS })}</p>}
          {error && <p className="error">{t(error)}</p>}
          <div className="row end">
            <button className="btn" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button className="btn btn-primary" disabled={busy} onClick={create}>
              {t('assign.create')}
            </button>
          </div>
        </>
      ) : (
        <div className="stack center">
          <strong>{t('assign.link')}</strong>
          <div className="link-box">
            <input className="input" readOnly value={link} onFocus={(e) => e.target.select()} />
            <button
              className="btn"
              onClick={() => {
                void navigator.clipboard?.writeText(link);
                setCopied(true);
              }}
            >
              {copied ? t('assign.copied') : t('assign.copy')}
            </button>
          </div>
          {qr && <ZoomQr url={link} size={200} hint={t('host.qrZoom')} />}
        </div>
      )}
    </Modal>
  );
}

function GenerateDialog({ onClose }: { onClose: () => void }) {
  const { t, lang } = useI18n();
  const [mode, setMode] = useState<'topic' | 'text'>('topic');
  const [topic, setTopic] = useState('');
  const [text, setText] = useState('');
  const [count, setCount] = useState(10);
  const [quizLang, setQuizLang] = useState<Lang>(lang);
  const [difficulty, setDifficulty] = useState<AiGenerateInput['difficulty']>('medium');
  const [types, setTypes] = useState<AiQuestionType[]>(['quiz', 'truefalse', 'order', 'estimate']);
  const [theme, setTheme] = useState<ThemeId>('lagoon');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const valid = types.length > 0 && (mode === 'topic' ? topic.trim().length > 0 : text.trim().length >= 40);
  const toggle = (ty: AiQuestionType) => setTypes((cur) => (cur.includes(ty) ? cur.filter((x) => x !== ty) : [...cur, ty]));

  const run = async () => {
    setBusy(true);
    setError('');
    try {
      const quiz = await api.generateQuiz({ mode, topic: mode === 'topic' ? topic.trim() : undefined, text: mode === 'text' ? text : undefined, count, lang: quizLang, types, difficulty, theme });
      go(`/edit/${quiz.id}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Modal onClose={busy ? () => undefined : onClose}>
      <h2>✨ {t('ai.title')}</h2>
      <p className="muted">{t('ai.intro')}</p>
      <div className="seg" role="tablist">
        {(['topic', 'text'] as const).map((m) => (
          <button key={m} role="tab" aria-selected={mode === m} className={`seg-btn ${mode === m ? 'on' : ''}`} onClick={() => setMode(m)} disabled={busy}>
            {t(`ai.mode.${m}`)}
          </button>
        ))}
      </div>
      {mode === 'topic' ? (
        <label className="field">
          {t('ai.topic')}
          <input className="input" maxLength={200} value={topic} placeholder={t('ai.topicPh')} onChange={(e) => setTopic(e.target.value)} disabled={busy} autoFocus />
        </label>
      ) : (
        <label className="field">
          {t('ai.text')}
          <textarea className="input ai-text" maxLength={20000} value={text} placeholder={t('ai.textPh')} onChange={(e) => setText(e.target.value)} disabled={busy} />
          <span className="muted small">{text.length.toLocaleString()} / 20,000</span>
        </label>
      )}
      <div className="ai-grid">
        <label className="field">
          {t('ai.count')}
          <input className="input" type="number" min={3} max={30} value={count} onChange={(e) => setCount(Math.min(30, Math.max(3, Math.round(Number(e.target.value) || 10))))} disabled={busy} />
        </label>
        <label className="field">
          {t('ai.language')}
          <select className="select" value={quizLang} onChange={(e) => setQuizLang(e.target.value as Lang)} disabled={busy}>
            {LANGS.map((l) => (
              <option key={l} value={l}>
                {LANGUAGES[l].name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          {t('ai.difficulty')}
          <select className="select" value={difficulty} onChange={(e) => setDifficulty(e.target.value as AiGenerateInput['difficulty'])} disabled={busy}>
            {(['easy', 'medium', 'hard'] as const).map((d) => (
              <option key={d} value={d}>
                {t(`ai.diff.${d}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          {t('ai.theme')}
          <select className="select" value={theme} onChange={(e) => setTheme(e.target.value as ThemeId)} disabled={busy}>
            {THEMES.map((th) => (
              <option key={th} value={th}>
                {t(`theme.${th}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="field">
        {t('ai.types')}
        <div className="row wrap">
          {AI_QUESTION_TYPES.map((ty) => (
            <button key={ty} className={`tag-chip ${types.includes(ty) ? 'on' : ''}`} onClick={() => toggle(ty)} disabled={busy} aria-pressed={types.includes(ty)}>
              {t(`qt.${ty}`)}
            </button>
          ))}
        </div>
      </div>
      {error && <p className="error">{t(error)}</p>}
      {busy && <p className="ai-busy">🪄 {t('ai.working')}</p>}
      <p className="muted small">{t('ai.review')}</p>
      <div className="row end">
        <button className="btn" onClick={onClose} disabled={busy}>
          {t('common.cancel')}
        </button>
        <button className="btn btn-primary" disabled={!valid || busy} onClick={() => void run()}>
          ✨ {busy ? t('ai.generating') : t('ai.generate')}
        </button>
      </div>
    </Modal>
  );
}
