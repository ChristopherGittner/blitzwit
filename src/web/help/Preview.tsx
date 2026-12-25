import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { toPublicQuestion, usesShuffle } from '../../shared/quiz';
import { evaluate, pointsFor } from '../../shared/scoring';
import {
  DEFAULT_OPTIONS,
  isScored,
  type Answer,
  type HostView,
  type Phase,
  type PlayerResult,
  type PlayerView,
  type QuestionType,
  type ThemeId,
} from '../../shared/types';
import { audio } from '../audio';
import { Logo } from '../components';
import { useI18n } from '../i18n';
import { HostStage } from '../pages/HostLive';
import { PlayerPhase, resultClass } from '../pages/Play';
import { DeviceFrame } from './DeviceFrame';
import { shapeOf } from './draft';
import { addAnswer, CROWD, doorbellUrl, makeSample, YOU, type Sample } from './samples';
import type { SampleTexts } from './texts';

type Step = 'question' | 'buzzed' | 'ideas' | 'vote' | 'result';

const stepsOf = (type: QuestionType): Step[] =>
  type === 'slide' ? ['question'] : type === 'buzzer' ? ['question', 'buzzed', 'result'] : type === 'brainstorm' ? ['question', 'ideas', 'vote', 'result'] : ['question', 'result'];

const PIN = '482915';
const SCORE = 1874;
/** How long "Answer locked in!" stays before the results appear. */
const LOCKED_MS = 1100;
/** The example clock stands still at this share of the time. */
const TIME_LEFT = 0.7;

/** The example question of a type, for its help page. */
export function Preview({ type, texts }: { type: QuestionType; texts: SampleTexts }) {
  const { t } = useI18n();
  const [sample, setSample] = useState<Sample>();
  const example = useMemo(() => makeSample(type, texts), [type, texts]);
  useEffect(() => {
    setSample(type === 'audio' ? { ...example, q: { ...example.q, audio: { url: doorbellUrl(), start: 0, end: 0 } } } : example);
  }, [example, type]);
  return (
    <section className="help-preview">
      <QuestionPreview sample={sample?.q.id === example.q.id ? sample : example} number={3} count={10} />
      {type !== 'slide' && <p className="help-try">👆 {t('help.tryIt')}</p>}
    </section>
  );
}

/** Big screen and phone side by side, made of the real game screens. The phone can be used. */
export function QuestionPreview({ sample, theme = 'lagoon', number, count, tools }: { sample: Sample; theme?: ThemeId; number: number; count: number; tools?: ReactNode }) {
  const { t, lang } = useI18n();
  const { q, shuffle } = sample;
  const { type } = q;
  const steps = stepsOf(type);
  const [step, setStep] = useState<Step>('question');
  const [round, setRound] = useState(0);
  const [locked, setLocked] = useState(false);
  const [buzzedOut, setBuzzedOut] = useState(false);
  const [mine, setMine] = useState<Answer>();
  const [votes, setVotes] = useState<number[]>([]);
  const timer = useRef(0);

  const goTo = (s: Step) => {
    window.clearTimeout(timer.current);
    setLocked(false);
    if (s === 'question') {
      setMine(undefined);
      setVotes([]);
      setBuzzedOut(false);
      setRound((n) => n + 1); // empties the answer fields
    }
    setStep(s);
  };
  // Another question starts over. Edits keep the step, but answers that no longer fit are dropped.
  const subject = `${q.id} ${type}`;
  const shape = shapeOf(q);
  const [shown, setShown] = useState({ subject, shape });
  if (shown.subject !== subject || shown.shape !== shape) {
    setShown({ subject, shape });
    setMine(undefined);
    setLocked(false);
    setRound((n) => n + 1);
    if (shown.subject !== subject) {
      setVotes([]);
      setBuzzedOut(false);
      setStep('question');
    }
  }
  useEffect(() => () => window.clearTimeout(timer.current), [subject, shape]);

  const lockThen = (s: Step) => {
    setLocked(true);
    timer.current = window.setTimeout(() => goTo(s), LOCKED_MS);
  };
  const next = () => goTo(steps[steps.indexOf(step) + 1] ?? 'question');

  const scored = isScored(type);
  const elapsedMs = q.timeLimit * 1000 * (1 - TIME_LEFT);
  const resultFor = (quality: number, correct: boolean): PlayerResult => {
    const streak = correct ? 2 : 0;
    return { correct, streak, neutral: !scored, answered: true, points: pointsFor(q, { correct, quality, neutral: !scored }, elapsedMs, streak, true) };
  };

  const send = async (event: string, payload: object) => {
    audio.unlock();
    if (event === 'player:answer') {
      const { answer } = payload as { answer: Answer };
      setMine(answer);
      lockThen(steps[1]);
    } else if (event === 'player:buzz') goTo('buzzed');
    else if (event === 'player:vote') {
      setVotes((payload as { ids: number[] }).ids);
      lockThen('result');
    }
    return { ok: true };
  };

  const judge = (correct: boolean) => {
    if (correct) {
      setMine({ kind: 'buzz', correct: true });
      goTo('result');
    } else {
      setBuzzedOut(true);
      setStep('question');
    }
  };

  // What the game would send to both screens.
  const ev = mine && evaluate(q, mine, usesShuffle(q) ? shuffle : undefined);
  let reveal = mine && ev ? addAnswer(sample.reveal, q, mine, ev.correct) : sample.reveal;
  if (type === 'brainstorm') {
    const ideas = reveal.ideas!.map((i) => (step === 'result' ? { ...i, votes: i.votes + (votes.includes(i.id) ? 1 : 0) } : { ...i, votes: 0 }));
    reveal = { ...reveal, voted: step === 'result', ideas: ideas.sort((a, b) => b.votes - a.votes) };
  }
  // Someone who jumps to the results sees a right answer, except after a wrong one in the buzzer round.
  const result = ev ? resultFor(ev.quality, ev.correct) : resultFor(buzzedOut ? 0 : 1, !buzzedOut);
  if (type === 'buzzer' && !buzzedOut) reveal = { ...reveal, buzzWinner: YOU };
  const phase: Phase = step === 'question' || step === 'buzzed' ? 'question' : step === 'vote' ? 'vote' : 'reveal';
  const voteMs = 30_000;
  const common = {
    pin: PIN,
    phase,
    theme,
    questionIndex: number - 1,
    questionCount: count,
    question: toPublicQuestion(q, shuffle),
    remainingMs: (step === 'vote' ? voteMs : q.timeLimit * 1000) * TIME_LEFT,
    totalMs: step === 'vote' ? voteMs : q.timeLimit * 1000,
  };
  const answered = type === 'buzzer' ? (buzzedOut || step === 'buzzed' ? 1 : 0) : 16 + (locked ? 1 : 0);
  const host: HostView = {
    ...common,
    quizTitle: '',
    players: [],
    answeredCount: answered,
    reveal,
    leaderboard: [],
    locked: false,
    options: DEFAULT_OPTIONS,
    buzz: step === 'buzzed' ? { playerId: 'you', ...YOU } : undefined,
    paused: true,
    answerKey: type === 'buzzer' ? q.accepted : undefined,
  };
  const done = phase === 'reveal' && scored;
  const player: PlayerView = {
    ...common,
    playerId: 'you',
    ...YOU,
    score: SCORE + (done ? result.points : 0),
    rank: done && result.correct ? 2 : 4,
    playerCount: CROWD,
    answered: locked && step === 'question',
    result: phase === 'reveal' ? result : undefined,
    showText: true,
    buzz: type === 'buzzer' ? { state: step === 'buzzed' ? 'you' : buzzedOut ? 'out' : 'open' } : undefined,
    voteIdeas: sample.reveal.ideas,
    voted: locked && step === 'vote',
  };

  return (
    <>
      {(steps.length > 1 || tools) && (
        <div className="help-bar">
          {steps.length > 1 && (
            <div className="help-steps" role="group" aria-label={t('help.steps')}>
              {steps.map((s, i) => (
                <button key={s} type="button" className={s === step ? 'active' : ''} aria-pressed={s === step} onClick={() => goTo(s)}>
                  {i + 1}. {t(`help.step.${s}`)}
                </button>
              ))}
            </div>
          )}
          {tools}
        </div>
      )}
      <div className="help-devices">
        <figure className="fig-screen">
          <DeviceFrame width={1280} height={760} title={t('help.bigScreen')} className="device-tv" theme={theme}>
            <div className={`host phase-${phase}`}>
              <header className="host-bar">
                <Logo size={34} />
                <span className="pill">{number}/{count} · PIN {PIN}</span>
              </header>
              <HostStage key={`${lang}-${step}`} view={host} onNext={next} onJudge={judge} demo />
            </div>
          </DeviceFrame>
          <figcaption>🖥️ {t('help.bigScreen')}</figcaption>
        </figure>
        <figure className="fig-phone">
          <DeviceFrame width={390} height={760} title={t('help.phone')} className="device-phone" theme={theme}>
            <div className={`player phase-${phase} ${resultClass(player)}`}>
              <header className="player-bar">
                <span className="pill">PIN {PIN}</span>
                <span className="pill">{number}/{count}</span>
              </header>
              <main className="player-main">
                <PlayerPhase key={`${lang}-${round}`} view={player} send={send} autoFocus={false} />
              </main>
              <footer className="player-foot">
                <span className="name">
                  {YOU.avatar} {YOU.name}
                </span>
                <span className="score">{player.score.toLocaleString(lang)}</span>
              </footer>
            </div>
          </DeviceFrame>
          <figcaption>📱 {t('help.phone')}</figcaption>
        </figure>
      </div>
    </>
  );
}
