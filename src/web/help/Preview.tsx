import { useEffect, useMemo, useRef, useState } from 'react';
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
  type RevealData,
} from '../../shared/types';
import { audio } from '../audio';
import { Logo } from '../components';
import { useI18n } from '../i18n';
import { HostStage } from '../pages/HostLive';
import { PlayerPhase, resultClass } from '../pages/Play';
import { DeviceFrame } from './DeviceFrame';
import { addAnswer, CROWD, doorbellUrl, makeSample, YOU } from './samples';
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

/** Big screen and phone side by side, made of the real game screens and an example question. The phone can be used. */
export function Preview({ type, texts }: { type: QuestionType; texts: SampleTexts }) {
  const { t, lang } = useI18n();
  const sample = useMemo(() => makeSample(type, texts), [type, texts]);
  const { shuffle } = sample;
  const [q, setQ] = useState(sample.q);
  useEffect(() => setQ(type === 'audio' ? { ...sample.q, audio: { url: doorbellUrl(), start: 0, end: 0 } } : sample.q), [sample, type]);
  const steps = stepsOf(type);
  const [step, setStep] = useState<Step>('question');
  const [round, setRound] = useState(0);
  const [locked, setLocked] = useState(false);
  const [buzzedOut, setBuzzedOut] = useState(false);
  const [mine, setMine] = useState<{ reveal: RevealData; result: PlayerResult }>();
  const [votes, setVotes] = useState<number[]>([]);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);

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
      const ev = evaluate(q, answer, usesShuffle(q) ? shuffle : undefined);
      setMine({ reveal: addAnswer(sample.reveal, q, answer, ev.correct), result: resultFor(ev.quality, ev.correct) });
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
      setMine({ reveal: { ...sample.reveal, buzzWinner: YOU }, result: resultFor(1, true) });
      goTo('result');
    } else {
      setBuzzedOut(true);
      setStep('question');
    }
  };

  // What the game would send to both screens.
  let reveal = mine?.reveal ?? sample.reveal;
  if (type === 'brainstorm') {
    const ideas = reveal.ideas!.map((i) => (step === 'result' ? { ...i, votes: i.votes + (votes.includes(i.id) ? 1 : 0) } : { ...i, votes: 0 }));
    reveal = { ...reveal, voted: step === 'result', ideas: ideas.sort((a, b) => b.votes - a.votes) };
  }
  // Someone who jumps to the results sees a right answer, except after a wrong one in the buzzer round.
  const result = mine?.result ?? resultFor(buzzedOut ? 0 : 1, !buzzedOut);
  if (type === 'buzzer' && !buzzedOut) reveal = { ...reveal, buzzWinner: YOU };
  const phase: Phase = step === 'question' || step === 'buzzed' ? 'question' : step === 'vote' ? 'vote' : 'reveal';
  const voteMs = 30_000;
  const common = {
    pin: PIN,
    phase,
    theme: 'lagoon' as const,
    questionIndex: 2,
    questionCount: 10,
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
    <section className="help-preview">
      {steps.length > 1 && (
        <div className="help-steps" role="group" aria-label={t('help.steps')}>
          {steps.map((s, i) => (
            <button key={s} type="button" className={s === step ? 'active' : ''} aria-pressed={s === step} onClick={() => goTo(s)}>
              {i + 1}. {t(`help.step.${s}`)}
            </button>
          ))}
        </div>
      )}
      <div className="help-devices">
        <figure className="fig-screen">
          <DeviceFrame width={1280} height={760} title={t('help.bigScreen')} className="device-tv">
            <div className={`host phase-${phase}`}>
              <header className="host-bar">
                <Logo size={34} />
                <span className="pill">3/10 · PIN {PIN}</span>
              </header>
              <HostStage key={`${lang}-${step}`} view={host} onNext={next} onJudge={judge} demo />
            </div>
          </DeviceFrame>
          <figcaption>🖥️ {t('help.bigScreen')}</figcaption>
        </figure>
        <figure className="fig-phone">
          <DeviceFrame width={390} height={760} title={t('help.phone')} className="device-phone">
            <div className={`player phase-${phase} ${resultClass(player)}`}>
              <header className="player-bar">
                <span className="pill">PIN {PIN}</span>
                <span className="pill">3/10</span>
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
      {type !== 'slide' && <p className="help-try">👆 {t('help.tryIt')}</p>}
    </section>
  );
}
