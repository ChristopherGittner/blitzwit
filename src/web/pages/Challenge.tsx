import { useEffect, useState } from 'react';
import { AVATARS, type ChallengeFeedback, type ChallengeInfo, type ChallengeStep } from '../../shared/types';
import { api, ApiError } from '../api';
import { audio } from '../audio';
import { AvatarPicker, Confetti, Countdown, LangSwitch, Logo, QuestionMedia, useTheme } from '../components';
import { LegalFooter } from './Legal';
import { useI18n } from '../i18n';
import { AnswerForm } from './Play';

const tokenKey = (id: string) => `bw.challenge.${id}`;

/** Self-paced challenge: the player works through the quiz at their own pace. */
export function ChallengePlay({ id }: { id: string }) {
  const { t, lang } = useI18n();
  const [info, setInfo] = useState<ChallengeInfo>();
  const [token, setToken] = useState(() => localStorage.getItem(tokenKey(id)) ?? '');
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState(() => localStorage.getItem('bw.avatar') ?? AVATARS[0]);
  const [step, setStep] = useState<ChallengeStep>();
  const [feedback, setFeedback] = useState<ChallengeFeedback>();
  const [error, setError] = useState('');
  useTheme(info?.theme);

  useEffect(() => {
    api.challengeInfo(id).then(setInfo).catch((e: ApiError) => setError(e.message));
  }, [id]);

  const loadStep = async (tok = token) => {
    try {
      setStep(await api.challengeStep(id, tok));
    } catch (e) {
      const msg = (e as ApiError).message;
      if (msg === 'error.notInGame') {
        localStorage.removeItem(tokenKey(id));
        setToken('');
      } else setError(msg);
    }
  };

  useEffect(() => {
    if (token) void loadStep(token);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const join = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      localStorage.setItem('bw.avatar', avatar);
      const res = await api.challengeJoin(id, name, avatar);
      localStorage.setItem(tokenKey(id), res.token);
      audio.sfx('join');
      setToken(res.token);
    } catch (err) {
      setError((err as ApiError).message);
    }
  };

  const submit = async (answer: Parameters<typeof api.challengeAnswer>[3]) => {
    if (!step) return;
    try {
      const fb = await api.challengeAnswer(id, token, step.index, answer);
      setFeedback(fb);
      if (!fb.neutral) audio.sfx(fb.correct ? 'correct' : 'wrong');
    } catch (err) {
      const msg = (err as ApiError).message;
      if (msg === 'error.tooLate') {
        setFeedback({ correct: false, neutral: false, points: 0, score: step.score, streak: 0 });
        audio.sfx('wrong');
      } else return { ok: false, error: msg };
    }
  };

  const continueOn = () => {
    setFeedback(undefined);
    void loadStep();
  };

  const header = (
    <header className="player-bar">
      <Logo size={30} />
      {step && !step.done && (
        <span className="pill">
          {step.index + 1}/{step.total}
        </span>
      )}
      <LangSwitch />
    </header>
  );

  if (error && !info) {
    return (
      <div className="center-screen">
        <Logo size={64} />
        <div className="card pop-in">
          <p className="error">{t(error)}</p>
        </div>
      </div>
    );
  }
  if (!info) return <div className="center-screen pulse">{t('common.loading')}</div>;

  if (!token) {
    return (
      <div className="center-screen">
        <div className="top-right">
          <LangSwitch />
        </div>
        <Logo size={64} />
        <form className="card join-card pop-in" onSubmit={join}>
          <h2>{info.title}</h2>
          {info.description && <p className="muted">{info.description}</p>}
          <p className="small">
            {info.questionCount} {t('lib.questions')} · {t('play.deadline', { date: new Date(info.deadline).toLocaleString(lang) })}
          </p>
          {!info.open ? (
            <p className="error">{t('error.challengeClosed')}</p>
          ) : (
            <>
              <input
                className="big-input"
                autoFocus
                maxLength={20}
                placeholder={t('home.nickname')}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setError('');
                }}
              />
              <strong>{t('play.pickAvatar')}</strong>
              <AvatarPicker value={avatar} onChange={setAvatar} />
              {error && <p className="error">{t(error)}</p>}
              <button className="btn btn-primary btn-big" disabled={!name.trim()}>
                {t('home.go')}
              </button>
            </>
          )}
        </form>
        <LegalFooter report={{ challenge: id }} />
      </div>
    );
  }

  if (!step) return <div className="center-screen pulse">{t('common.loading')}</div>;

  if (step.done) {
    return (
      <div className="player">
        {header}
        <main className="player-main">
          <div className="stack center pop-in">
            <Confetti active={(step.rank ?? 99) <= 3} />
            <h1 className="wobble">{t('play.done')}</h1>
            <div className="rank-badge big">#{step.rank}</div>
            <p>
              {t('play.yourScore')}: <strong>{step.score.toLocaleString()}</strong> · {step.playerCount} {t('host.players')}
            </p>
            <LegalFooter report={{ challenge: id }} />
          </div>
        </main>
      </div>
    );
  }

  const q = step.question!;
  const cls = feedback ? (feedback.neutral ? 'res-neutral' : feedback.correct ? 'res-correct' : 'res-wrong') : '';
  return (
    <div className={`player ${cls}`}>
      {header}
      <main className="player-main">
        {feedback ? (
          <div className="stack center pop-in">
            <div className="result-icon">{feedback.neutral ? '💬' : feedback.correct ? '✔' : '✖'}</div>
            <h1>{feedback.neutral ? t('play.thanks') : feedback.correct ? t('play.correct') : t('play.wrong')}</h1>
            {!feedback.neutral && <div className="points-gain">+{feedback.points.toLocaleString()}</div>}
            {!feedback.neutral && !feedback.correct && feedback.solution && (
              <p>
                {t('play.solution')}: <strong>{feedback.solution}</strong>
              </p>
            )}
            {feedback.streak > 1 && (
              <div className="streak">
                🔥 {t('play.streak')}: {feedback.streak}
              </div>
            )}
            <button className="btn btn-primary btn-big" onClick={continueOn}>
              {t('play.continue')} →
            </button>
          </div>
        ) : q.type === 'slide' ? (
          <div className="stack center pop-in">
            <div className="card slide-card">
              <h1>{q.text}</h1>
              {q.body && <p>{q.body}</p>}
            </div>
            <QuestionMedia q={q} playing />
            <button className="btn btn-primary btn-big" onClick={() => api.challengeAnswer(id, token, step.index, null).then(continueOn)}>
              {t('play.continue')} →
            </button>
          </div>
        ) : (
          <div className="stack">
            <div className="row space">
              <span className="muted">{t('play.challengeOf', { n: step.index + 1, total: step.total })}</span>
              <Countdown key={step.index} remainingMs={step.remainingMs} total={q.timeLimit} tickSound />
            </div>
            {q.type !== 'pin' && q.type !== 'droppin' && (
              <div className="q-media center">
                <QuestionMedia q={q} playing revealMs={q.timeLimit * 1000} />
              </div>
            )}
            <AnswerForm key={step.index} q={q} showText onSubmit={submit} />
          </div>
        )}
      </main>
      <footer className="player-foot">
        <span>{avatar}</span>
        <span className="score">{(feedback?.score ?? step.score).toLocaleString()}</span>
      </footer>
    </div>
  );
}
