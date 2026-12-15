import { useEffect, useRef, useState } from 'react';
import { DEFAULT_OPTIONS, type GameOptions, type QuizSummary } from '../../shared/types';
import { api, connect, emitAck } from '../api';
import { LangSwitch, Logo, Modal } from '../components';
import { useI18n } from '../i18n';
import { go } from '../App';

export function Library() {
  const { t } = useI18n();
  const [quizzes, setQuizzes] = useState<QuizSummary[]>();
  const [error, setError] = useState('');
  const [hosting, setHosting] = useState<QuizSummary>();
  const fileRef = useRef<HTMLInputElement>(null);

  const load = () => api.quizzes().then(setQuizzes).catch((e) => setError(e.message));
  useEffect(() => {
    void load();
  }, []);

  const create = async () => {
    const q = await api.createQuiz({ title: t('lib.new'), questions: [] });
    go(`/edit/${q.id}`);
  };

  const exportQuiz = async (id: string) => {
    const q = await api.quiz(id);
    const blob = new Blob([JSON.stringify(q, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${q.title.replace(/[^\p{L}\p{N}]+/gu, '-')}.blitzwit.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importQuiz = async (file: File) => {
    try {
      const data = JSON.parse(await file.text());
      await api.createQuiz(data);
      await load();
    } catch {
      setError('lib.importFailed');
    }
  };

  return (
    <div className="page">
      <header className="page-head">
        <a href="#/">
          <Logo size={40} />
        </a>
        <div className="row">
          <a className="btn" href="#/reports">
            📊 {t('lib.reports')}
          </a>
          <LangSwitch />
        </div>
      </header>
      <div className="row space">
        <h1>{t('lib.title')}</h1>
        <div className="row">
          <button className="btn" onClick={() => fileRef.current?.click()}>
            ⬆ {t('lib.import')}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void importQuiz(f);
              e.target.value = '';
            }}
          />
          <button className="btn btn-primary" onClick={create}>
            ＋ {t('lib.new')}
          </button>
        </div>
      </div>
      {error && <p className="error">{t(error)}</p>}
      {!quizzes ? (
        <p>{t('common.loading')}</p>
      ) : quizzes.length === 0 ? (
        <div className="card empty">{t('lib.empty')}</div>
      ) : (
        <div className="quiz-grid">
          {quizzes.map((q, i) => (
            <div key={q.id} className="card quiz-card pop-in" style={{ animationDelay: `${i * 40}ms` }}>
              <div className="quiz-cover" style={q.cover ? { backgroundImage: `url(${q.cover})` } : undefined}>
                <span className="pill">
                  {q.questionCount} {t('lib.questions')}
                </span>
              </div>
              <h3>{q.title}</h3>
              <p className="muted">{q.description}</p>
              <div className="row wrap">
                <button className="btn btn-primary" onClick={() => setHosting(q)}>
                  ▶ {t('lib.host')}
                </button>
                <a className="btn" href={`#/edit/${q.id}`}>
                  ✎ {t('lib.edit')}
                </a>
                <button className="btn" title={t('lib.duplicate')} onClick={() => api.duplicateQuiz(q.id).then(load)}>
                  ⧉
                </button>
                <button className="btn" title={t('lib.export')} onClick={() => exportQuiz(q.id)}>
                  ⬇
                </button>
                <button
                  className="btn btn-danger"
                  title={t('common.delete')}
                  onClick={() => {
                    if (confirm(t('common.confirmDelete'))) void api.deleteQuiz(q.id).then(load);
                  }}
                >
                  🗑
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      {hosting && <HostOptions quiz={hosting} onClose={() => setHosting(undefined)} />}
    </div>
  );
}

function HostOptions({ quiz, onClose }: { quiz: QuizSummary; onClose: () => void }) {
  const { t } = useI18n();
  const [opts, setOpts] = useState<GameOptions>(() => {
    try {
      return { ...DEFAULT_OPTIONS, ...JSON.parse(localStorage.getItem('bw.hostOptions') ?? '{}') };
    } catch {
      return DEFAULT_OPTIONS;
    }
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const start = async () => {
    setBusy(true);
    localStorage.setItem('bw.hostOptions', JSON.stringify(opts));
    const s = connect(true);
    const res = await emitAck<{ ok: true; pin: string; hostToken: string } | { ok: false; error: string }>(s, 'host:create', {
      quizId: quiz.id,
      options: opts,
    });
    s.disconnect();
    setBusy(false);
    if (!res.ok) return setError(res.error);
    sessionStorage.setItem(`bw.host.${res.pin}`, res.hostToken);
    go(`/live/${res.pin}`);
  };

  const toggle = (k: keyof GameOptions) => (
    <label className="switch-row" key={k}>
      <input type="checkbox" checked={opts[k]} onChange={(e) => setOpts({ ...opts, [k]: e.target.checked })} />
      <span className="switch" />
      {t(
        {
          shuffleAnswers: 'host.shuffleAnswers',
          streakBonus: 'host.streakBonus',
          showTextOnDevices: 'host.showText',
          nicknameGenerator: 'host.nicknameGenerator',
        }[k],
      )}
    </label>
  );

  return (
    <Modal onClose={onClose}>
      <h2>{quiz.title}</h2>
      <h4>{t('host.options')}</h4>
      <div className="stack left">
        {(['shuffleAnswers', 'streakBonus', 'showTextOnDevices', 'nicknameGenerator'] as const).map(toggle)}
      </div>
      {error && <p className="error">{t(error)}</p>}
      <div className="row end">
        <button className="btn" onClick={onClose}>
          {t('common.cancel')}
        </button>
        <button className="btn btn-primary" disabled={busy} onClick={start}>
          ▶ {t('host.start')}
        </button>
      </div>
    </Modal>
  );
}
