import { useEffect, useRef, useState, type RefObject } from 'react';
import type { Socket } from 'socket.io-client';
import { customMusicId, isScored, type HostView, type LeaderEntry, type PublicQuestion, type Report, type RevealData, type TeamEntry } from '../../shared/types';
import { api, connect, emitAck, publicBaseUrl } from '../api';
import { audio, type Track } from '../audio';
import {
  choiceLabel,
  Confetti,
  type ConfettiHandle,
  Countdown,
  LangSwitch,
  Logo,
  npsColor,
  PinImage,
  QuestionMedia,
  ZoomQr,
  Shape,
  SoundToggles,
  TEAM_COLORS,
  TEAM_ICONS,
  TILE_COLORS,
  useTheme,
  ValueBars,
  WordCloud,
} from '../components';
import { useI18n } from '../i18n';
import { saveLocalReport } from '../local';
import { go } from '../App';
import { LegalFooter } from './Legal';
import { DeviceFrame } from '../help/DeviceFrame';
import { BADGE_ICONS, formatNum, PlayerScreen } from './Play';

/** Wider than this, the virtual phone fits beside the host screen (same value in styles.css). */
const PHONE_BESIDE = 1000;

/** The two confetti cannons on the podium. */
type Side = 'left' | 'right';
/** They fire by themselves first: shots per cannon, wait until they have popped in, and time between shots (ms). */
const SALUTE_SHOTS = 5;
const SALUTE_DELAY = 1200;
const SALUTE_GAP = 450;

/** The live host screen. With `tv` (the TV link's secret) it is a read-only copy for a second screen. */
export function HostLive({ pin, tv }: { pin: string; tv?: string }) {
  const { t } = useI18n();
  const socketRef = useRef<Socket | undefined>(undefined);
  const fireRef = useRef<((side: Side) => void) | undefined>(undefined);
  const [view, setView] = useState<HostView>();
  const [lost, setLost] = useState(false);
  const [error, setError] = useState('');
  /** Test games: the player screen next to the host screen. On small screens it would cover everything, so it starts closed. */
  const [phone, setPhone] = useState(() => window.innerWidth > PHONE_BESIDE);
  useTheme(view?.theme);

  useEffect(() => {
    const token = tv ?? sessionStorage.getItem(`bw.host.${pin}`);
    if (!token) {
      setLost(true);
      return;
    }
    const s = connect(!tv);
    socketRef.current = s;
    s.on('connect', async () => {
      const res = tv
        ? await emitAck<{ ok: boolean }>(s, 'tv:watch', { pin, token })
        : await emitAck<{ ok: boolean }>(s, 'host:resume', { pin, hostToken: token });
      if (!res.ok) setLost(true);
    });
    s.on('host:state', (v: HostView) => setView(v));
    // Hosted without an account: the server doesn't keep the results, this browser does.
    s.on('host:report', (r: Report) => void saveLocalReport(r).catch(() => setError('local.reportFailed')));
    s.on('tv:closed', () => setLost(true));
    s.on('tv:confetti', ({ side }: { side: Side }) => fireRef.current?.(side));
    return () => {
      s.disconnect();
      audio.play(null);
    };
  }, [pin, tv]);

  // Uploaded soundtracks picked in the game options.
  const [trackUrls, setTrackUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    api
      .soundtracks()
      .then(({ tracks }) => setTrackUrls(Object.fromEntries(tracks.map((x) => [x.id, x.url]))))
      .catch(() => setTrackUrls({}));
    return () => audio.setCustom({});
  }, []);
  const opts = view?.options;
  useEffect(() => {
    if (!opts) return;
    const url = (v: string) => trackUrls[customMusicId(v) ?? ''];
    audio.setCustom({ lobby: url(opts.music), question: url(opts.questionMusic), podium: url(opts.podiumMusic) });
  }, [opts?.music, opts?.questionMusic, opts?.podiumMusic, trackUrls]);

  // Music and sound per phase.
  const prev = useRef<HostView | undefined>(undefined);
  useEffect(() => {
    if (!view) return;
    const p = prev.current;
    audio.setStyle(view.options.music);
    const slide = view.question?.type === 'slide';
    const hasVideo = !!view.question?.video || !!view.question?.audio;
    const track: Record<string, Track | null> = {
      lobby: 'lobby',
      getready: null,
      question: slide || hasVideo ? null : 'question',
      vote: 'question',
      reveal: null,
      scoreboard: null,
      podium: null,
    };
    // The "start" jingle is a short fanfare of its own: let it finish before the question music,
    // so the two don't blur into each other.
    const jingle = !!p && p.phase !== view.phase && (view.phase === 'question' || view.phase === 'vote') && track[view.phase] !== null;
    audio.play(track[view.phase], jingle ? 0.6 : 0);
    if (p && p.phase !== view.phase) {
      if (view.phase === 'getready') audio.sfx('whoosh');
      if (view.phase === 'question') audio.sfx(slide ? 'whoosh' : 'start');
      if (view.phase === 'vote') audio.sfx('start');
      if (view.phase === 'reveal') audio.sfx('reveal');
      if (view.phase === 'podium') {
        audio.sfx('drumroll');
        window.setTimeout(() => audio.sfx('fanfare'), 2200);
        window.setTimeout(() => audio.play('podium'), 4200);
      }
    }
    if (p && view.phase === 'lobby' && view.players.length > p.players.length) audio.sfx('join');
    prev.current = view;
  }, [view]);

  const emit = (ev: string, payload?: unknown) => {
    audio.unlock();
    if (tv) return; // the TV view only watches
    socketRef.current?.emit(ev, payload);
  };

  const start = async () => {
    audio.unlock();
    const res = await emitAck<{ ok: boolean; error?: string }>(socketRef.current!, 'host:start', {});
    if (!res.ok) setError(res.error ?? 'error.generic');
  };

  // Space / Enter / → advance the game.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The podium has its own keys, for the cannons.
      if (!view || tv || view.phase === 'podium' || (e.target as HTMLElement).tagName === 'INPUT') return;
      if (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowRight') {
        e.preventDefault();
        if (view.phase === 'lobby') void start();
        else emit('host:next');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (lost) {
    return (
      <div className="center-screen">
        <Logo size={64} />
        <div className="card pop-in">
          <h2>{t(tv ? 'host.tvEnded' : 'host.lostConnection')}</h2>
          {!tv && (
            <button className="btn btn-primary" onClick={() => go('/host')}>
              {t('host.playAgain')}
            </button>
          )}
        </div>
      </div>
    );
  }
  if (!view) return <div className="center-screen pulse">{t('common.loading')}</div>;

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.();
  };
  const next = () => emit('host:next');
  const showPhone = !!view.test && !tv && phone;

  return (
    <div className={`host phase-${view.phase} ${tv ? 'tv' : ''} ${showPhone ? 'with-phone' : ''}`}>
      <header className="host-bar">
        <Logo size={34} />
        {view.phase !== 'lobby' && (
          <span className="pill">
            {view.questionIndex >= 0 && view.phase !== 'podium' ? `${view.questionIndex + 1}/${view.questionCount} · ` : ''}PIN {view.pin}
          </span>
        )}
        {view.alive !== undefined && view.phase !== 'lobby' && (
          <span className="pill alive-pill">
            🛡️ {view.alive} {t('host.alive')}
          </span>
        )}
        {view.test && <span className="pill">🤖 {t('test.game')}</span>}
        <div className="row">
          {!tv && view.test && (
            <button className={`btn small ${phone ? 'on' : ''}`} aria-pressed={phone} onClick={() => setPhone(!phone)}>
              📱 {t('test.phone')}
            </button>
          )}
          {!tv && view.tvToken && (
            <a className="btn small" href={`#/tv/${view.pin}?k=${view.tvToken}`} target="_blank" rel="noopener" title={t('host.tvHint')}>
              📺 {t('host.tv')}
            </a>
          )}
          {view.phase !== 'lobby' && view.phase !== 'podium' && (
            <button
              className="btn small end-btn"
              onClick={() => {
                if (confirm(t('host.endGame') + '?')) emit('host:end');
              }}
            >
              {t('host.endGame')}
            </button>
          )}
          <SoundToggles />
          <LangSwitch />
          <button className="icon-btn" title={t('host.fullscreen')} onClick={toggleFullscreen}>
            ⛶
          </button>
        </div>
      </header>

      {view.phase === 'lobby' && (
        <Lobby
          view={view}
          onStart={start}
          onKick={(id) => emit('host:kick', { playerId: id })}
          onLock={(l) => emit('host:lock', { locked: l })}
          error={error}
        />
      )}
      <HostStage view={view} onNext={next} onJudge={(correct) => emit('host:judge', { correct })} />
      {view.phase === 'scoreboard' && <Scoreboard entries={view.leaderboard} teams={view.teams} onNext={next} />}
      {view.phase === 'podium' && error && <p className="error">{t(error)}</p>}
      {view.phase === 'podium' && (
        <Podium
          view={view}
          tv={!!tv}
          fireRef={fireRef}
          onFire={(side) => emit('host:confetti', { side })}
          onClose={() => {
            if (tv) return;
            emit('host:close');
            go('/host');
          }}
        />
      )}
      {!tv && view.phase === 'lobby' && <LegalFooter />}
      {showPhone && (
        <aside className="virtual-phone">
          <button className="icon-btn" title={t('common.close')} aria-label={t('common.close')} onClick={() => setPhone(false)}>
            ✕
          </button>
          <DeviceFrame width={390} height={780} title={t('test.phone')} className="device-phone" theme={view.theme}>
            <PlayerScreen pin={view.pin} embedded />
          </DeviceFrame>
        </aside>
      )}
    </div>
  );
}

/** The big screen while a question runs, from "get ready" to its results. The help pages show it with `demo`: clock stopped, no autoplay. */
export function HostStage({ view, onNext, onJudge, demo }: { view: HostView; onNext: () => void; onJudge: (correct: boolean) => void; demo?: boolean }) {
  const q = view.question;
  return (
    <>
      {view.phase === 'getready' && <GetReady view={view} />}
      {view.phase === 'question' && q?.type === 'slide' && <SlideScreen q={q} onNext={onNext} demo={demo} />}
      {view.phase === 'question' && q?.type === 'buzzer' && <BuzzerScreen view={view} onSkip={onNext} onJudge={onJudge} demo={demo} />}
      {view.phase === 'question' && q?.type !== 'slide' && q?.type !== 'buzzer' && <QuestionScreen view={view} onSkip={onNext} demo={demo} />}
      {view.phase === 'vote' && <VoteScreen view={view} onNext={onNext} demo={demo} />}
      {view.phase === 'reveal' && <RevealScreen view={view} onNext={onNext} />}
    </>
  );
}

function Lobby({
  view,
  onStart,
  onKick,
  onLock,
  error,
}: {
  view: HostView;
  onStart: () => void;
  onKick: (id: string) => void;
  onLock: (locked: boolean) => void;
  error: string;
}) {
  const { t } = useI18n();
  const [base, setBase] = useState('');
  useEffect(() => {
    void publicBaseUrl().then(setBase);
  }, []);
  const joinUrl = `${base}/#/play?pin=${view.pin}`;
  const host = base.replace(/^https?:\/\//, '');
  const chip = (p: HostView['players'][number], i: number) => (
    <button
      key={p.id}
      className={`player-chip pop-in ${p.connected ? '' : 'offline'}`}
      style={{ background: TILE_COLORS[i % TILE_COLORS.length] }}
      onClick={() => onKick(p.id)}
      title={t('host.kickHint')}
    >
      <span className="av">{p.avatar}</span>
      {p.name}
    </button>
  );
  return (
    <div className="lobby">
      <div className="join-box card pop-in">
        <div>
          <div className="muted">
            {t('host.joinAt')} <strong>{host}</strong> {t('host.withPin')}
          </div>
          <div className="big-pin">
            {view.pin.slice(0, 3)} {view.pin.slice(3)}
          </div>
        </div>
        {base && (
          <ZoomQr
            url={joinUrl}
            hint={t('host.qrZoom')}
            caption={
              <>
                <strong>{host}</strong> · PIN {view.pin.slice(0, 3)} {view.pin.slice(3)}
              </>
            }
          />
        )}
      </div>
      <div className="lobby-controls row space">
        <div className="count-badge">
          👥 {view.players.length} {t('host.players')}
        </div>
        <h2 className="quiz-title">{view.quizTitle}</h2>
        <div className="row">
          <button className="btn" onClick={() => onLock(!view.locked)}>
            {view.locked ? `🔓 ${t('host.unlock')}` : `🔒 ${t('host.lock')}`}
          </button>
          <button className="btn btn-primary btn-big" disabled={view.players.length === 0} onClick={onStart}>
            ▶ {t('host.start')}
          </button>
        </div>
      </div>
      {error && <p className="error">{t(error)}</p>}
      {view.test && <p className="test-hint">{t('test.lobbyHint')}</p>}
      {view.locked && <div className="banner">{t('host.locked')}</div>}
      {view.players.length === 0 ? (
        <div className="waiting pulse">{t('host.waiting')}</div>
      ) : view.options.teamMode ? (
        <div className="lobby-teams">
          {Array.from({ length: view.options.teamCount }, (_, team) => (
            <div key={team} className="lobby-team" style={{ borderColor: TEAM_COLORS[team] }}>
              <h3>
                {TEAM_ICONS[team]} {t(`team.${team}`)} · {view.players.filter((p) => p.team === team).length}
              </h3>
              <div className="player-cloud">{view.players.filter((p) => p.team === team).map((p) => chip(p, team))}</div>
            </div>
          ))}
        </div>
      ) : (
        <>
          <div className="player-cloud">{view.players.map(chip)}</div>
          <p className="muted small center kick-hint">{t('host.kickHint')}</p>
        </>
      )}
    </div>
  );
}

function QuestionHeader({ q }: { q: PublicQuestion }) {
  return <h1 className="q-title-big">{q.text}</h1>;
}

function GetReady({ view }: { view: HostView }) {
  const { t } = useI18n();
  const q = view.question!;
  return (
    <div className="getready stack center">
      <div className="q-number pop-in">
        {t('common.question')} {view.questionIndex + 1} {t('common.of')} {view.questionCount}
      </div>
      <div className="type-chip">
        {t(`qt.${q.type}`)}
        {q.points === 2 ? ' · ×2' : ''}
      </div>
      <div className="zoom-in">
        <QuestionHeader q={q} />
      </div>
      <div className="ready-bar">
        <span />
      </div>
      <p>{t('host.getReady')}</p>
    </div>
  );
}

function SlideScreen({ q, onNext, demo }: { q: PublicQuestion; onNext: () => void; demo?: boolean }) {
  const { t } = useI18n();
  return (
    <div className="question-screen center">
      <div className="card slide-card zoom-in">
        <h1>{q.text}</h1>
        {q.body && <p>{q.body}</p>}
      </div>
      <div className="q-media">
        <QuestionMedia q={q} playing autoPlayClip={!demo} />
      </div>
      <button className="btn btn-primary btn-big next-btn" onClick={onNext}>
        {t('host.next')} →
      </button>
    </div>
  );
}

function QuestionScreen({ view, onSkip, demo }: { view: HostView; onSkip: () => void; demo?: boolean }) {
  const { t } = useI18n();
  const q = view.question!;
  const pinType = q.type === 'pin' || q.type === 'droppin';
  return (
    <div className="question-screen">
      <QuestionHeader q={q} />
      <div className="q-middle">
        <Countdown remainingMs={view.remainingMs} total={q.timeLimit} tickSound paused={demo} />
        <div className="q-media">
          {pinType && q.image ? <PinImage src={q.image} /> : <QuestionMedia q={q} playing autoPlayClip={!demo} revealMs={q.timeLimit * 1000} />}
        </div>
        <div className="answer-count">
          <strong>{view.answeredCount}</strong>
          <span>{t('host.answers')}</span>
          <button className="btn small" onClick={onSkip}>
            {t('host.skip')} ⏭
          </button>
        </div>
      </div>
      <ChoicesBoard q={q} />
    </div>
  );
}

function BuzzerScreen({ view, onSkip, onJudge, demo }: { view: HostView; onSkip: () => void; onJudge: (correct: boolean) => void; demo?: boolean }) {
  const { t } = useI18n();
  const q = view.question!;
  const [peek, setPeek] = useState(false);
  const buzzed = view.buzz?.playerId;
  useEffect(() => {
    if (buzzed) audio.sfx('buzz');
  }, [buzzed]);
  return (
    <div className="question-screen">
      <QuestionHeader q={q} />
      <div className="q-middle">
        <Countdown remainingMs={view.remainingMs} total={q.timeLimit} tickSound paused={view.paused} />
        <div className="q-media">
          {view.buzz ? (
            <div className="buzz-card card pop-in">
              <div className="buzz-who bounce">
                🔔 {view.buzz.avatar} {view.buzz.name}
              </div>
              <p>{t('host.buzzJudge')}</p>
              <div className="row center">
                <button className="btn btn-big judge-ok" onClick={() => onJudge(true)}>
                  ✔ {t('host.judgeRight')}
                </button>
                <button className="btn btn-big judge-bad" onClick={() => onJudge(false)}>
                  ✖ {t('host.judgeWrong')}
                </button>
              </div>
            </div>
          ) : (
            <>
              <QuestionMedia q={q} playing autoPlayClip={!demo} revealMs={q.timeLimit * 1000} />
              <div className="buzz-open pulse">🔔 {t('host.buzzOpen')}</div>
            </>
          )}
        </div>
        <div className="answer-count">
          <strong>{view.answeredCount}</strong>
          <span>{t('host.buzzes')}</span>
          <button className="btn small" onClick={onSkip}>
            {t('host.skip')} ⏭
          </button>
        </div>
      </div>
      {view.answerKey && view.answerKey.length > 0 && (
        <button className="btn small answer-peek" onPointerDown={() => setPeek(true)} onPointerUp={() => setPeek(false)} onPointerLeave={() => setPeek(false)}>
          👁 {peek ? view.answerKey.join(' / ') : t('host.holdToPeek')}
        </button>
      )}
    </div>
  );
}

function ChoicesBoard({ q, reveal }: { q: PublicQuestion; reveal?: RevealData }) {
  const { t } = useI18n();
  if (q.type === 'quiz' || q.type === 'truefalse' || q.type === 'poll' || q.type === 'oddone' || q.type === 'audio') {
    return (
      <div className={`host-tiles n${q.choices.length}`}>
        {q.choices.map((c, i) => {
          const dim = reveal && q.type !== 'poll' && !reveal.correct.includes(i);
          return (
            <div key={i} className={`host-tile pop-in ${dim ? 'dim' : ''}`} style={{ background: TILE_COLORS[i], animationDelay: `${i * 80}ms` }}>
              <Shape index={i} size={36} />
              {q.choiceImages[i] && <img className="tile-img" src={q.choiceImages[i]} alt="" />}
              <span>{choiceLabel(c, q.type, t)}</span>
              {reveal && q.type !== 'poll' && reveal.correct.includes(i) && <span className="check">✔</span>}
            </div>
          );
        })}
      </div>
    );
  }
  if (q.type === 'slider' && q.slider) {
    return (
      <div className="slider-hint card">
        {formatNum(q.slider.min)} ⟷ {formatNum(q.slider.max)}
      </div>
    );
  }
  if (q.type === 'scale' && q.scale) {
    return (
      <div className="slider-hint card">
        {q.scale.minLabel} 1 … {q.scale.steps} {q.scale.maxLabel}
      </div>
    );
  }
  if (q.type === 'nps') return <div className="slider-hint card">😞 0 … 10 😍</div>;
  if (q.type === 'estimate') return <div className="slider-hint card">🎯 {t('host.estimateHint')}{q.unit ? ` (${q.unit})` : ''}</div>;
  if (q.type === 'match') {
    return (
      <div className="match-board">
        <div className="match-col">
          {q.choices.map((c, i) => (
            <div key={i} className="order-chip pop-in" style={{ background: TILE_COLORS[i % TILE_COLORS.length], animationDelay: `${i * 80}ms` }}>
              {c}
            </div>
          ))}
        </div>
        <div className="match-col">
          {q.matches?.map((c, i) => (
            <div key={i} className="order-chip pop-in" style={{ animationDelay: `${i * 80 + 200}ms` }}>
              {c}
            </div>
          ))}
        </div>
      </div>
    );
  }
  if (q.type === 'groups') {
    return (
      <div className="stack center">
        <div className="row wrap center">
          {q.groups?.map((g, i) => (
            <span key={i} className="group-pill" style={{ background: TILE_COLORS[i] }}>
              {g}
            </span>
          ))}
        </div>
        <div className="order-board">
          {q.choices.map((c, i) => (
            <div key={i} className="order-chip pop-in" style={{ animationDelay: `${i * 60}ms` }}>
              {c}
            </div>
          ))}
        </div>
      </div>
    );
  }
  if (q.type === 'order') {
    return (
      <div className="order-board">
        {q.choices.map((c, i) => (
          <div key={i} className="order-chip pop-in" style={{ background: TILE_COLORS[i % TILE_COLORS.length], animationDelay: `${i * 80}ms` }}>
            {c}
          </div>
        ))}
      </div>
    );
  }
  return null;
}

function VoteScreen({ view, onNext, demo }: { view: HostView; onNext: () => void; demo?: boolean }) {
  const { t } = useI18n();
  const ideas = view.reveal?.ideas ?? [];
  return (
    <div className="reveal-screen">
      <h1 className="q-title-big">🗳️ {t('host.voting')}</h1>
      <div className="q-middle">
        <Countdown remainingMs={view.remainingMs} total={view.totalMs / 1000} tickSound paused={demo} />
        <div className="answer-wall">
          {ideas.map((i, n) => (
            <div key={i.id} className="sticky pop-in" style={{ animationDelay: `${n * 40}ms` }}>
              {i.text}
            </div>
          ))}
        </div>
        <div className="answer-count">
          <strong>{view.answeredCount}</strong>
          <span>{t('host.votes')}</span>
        </div>
      </div>
      <button className="btn btn-primary btn-big next-btn" onClick={onNext}>
        {t('host.skip')} ⏭
      </button>
    </div>
  );
}

function RevealScreen({ view, onNext }: { view: HostView; onNext: () => void }) {
  const { t } = useI18n();
  const q = view.question!;
  const r = view.reveal!;
  const max = Math.max(1, ...r.counts);
  const showBoard = ['quiz', 'truefalse', 'poll', 'oddone', 'audio'].includes(q.type);
  const nextLabel =
    q.type === 'brainstorm' && !r.voted && (r.ideas?.length ?? 0) >= 2 ? `🗳️ ${t('host.startVote')}` : `${t('host.next')} →`;
  return (
    <div className="reveal-screen">
      <QuestionHeader q={q} />
      <div className="reveal-body">
        {r.answeredCount === 0 && !isScored(q.type) && <div className="waiting">{t('host.noAnswers')}</div>}
        {showBoard && (
          <div className="bars">
            {r.counts.map((n, i) => {
              const ok = q.type === 'poll' || r.correct.includes(i);
              return (
                <div key={i} className={`bar-col ${ok ? '' : 'dim'}`}>
                  <span className="bar-count">
                    {ok && q.type !== 'poll' ? '✔ ' : ''}
                    {n}
                  </span>
                  <div className="bar" style={{ height: `${(n / max) * 100}%`, background: TILE_COLORS[i] }} />
                  <div className="bar-label" style={{ background: TILE_COLORS[i] }}>
                    <Shape index={i} size={22} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {q.type === 'typeanswer' && (
          <div className="stack center">
            <div className="muted">{t('host.acceptedAnswers')}</div>
            <div className="accepted-list">
              {r.accepted?.map((a) => (
                <span key={a} className="answer-pill correct pop-in">
                  ✔ {a}
                </span>
              ))}
            </div>
            {r.topTexts && r.topTexts.length > 0 && (
              <>
                <div className="muted">{t('host.topAnswers')}</div>
                <div className="accepted-list">
                  {r.topTexts.map((x, i) => (
                    <span key={i} className={`answer-pill pop-in ${x.correct ? 'correct' : 'wrong'}`} style={{ animationDelay: `${i * 80}ms` }}>
                      {x.text} <b>×{x.count}</b>
                    </span>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
        {q.type === 'slider' && q.slider && <SliderReveal q={q} r={r} />}
        {q.type === 'buzzer' && (
          <div className="stack center">
            {r.buzzWinner ? (
              <div className="big-number pop-in">
                🏆 {r.buzzWinner.avatar} {r.buzzWinner.name}
              </div>
            ) : (
              <div className="waiting">{t('host.nobodyGotIt')}</div>
            )}
            {r.accepted && r.accepted.length > 0 && (
              <>
                <div className="muted">{t('host.correctAnswer')}</div>
                <div className="accepted-list">
                  {r.accepted.map((a) => (
                    <span key={a} className="answer-pill correct pop-in">
                      ✔ {a}
                    </span>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
        {q.type === 'estimate' && r.estimate && <EstimateReveal e={r.estimate} answered={r.answeredCount} />}
        {q.type === 'match' && r.pairs && (
          <div className="stack center">
            <div className="muted">{t('host.correctPairs')}</div>
            <div className="pair-list">
              {r.pairs.map((p, i) => (
                <div key={i} className="pair-row pop-in" style={{ animationDelay: `${i * 150}ms` }}>
                  <span style={{ background: TILE_COLORS[i % TILE_COLORS.length] }}>{p.left}</span>⟷<span>{p.right}</span>
                </div>
              ))}
            </div>
            <p>
              {r.allCorrectCount}/{r.answeredCount} {t('host.gotItRight')}
            </p>
          </div>
        )}
        {q.type === 'groups' && r.groupSolution && (
          <div className="stack center">
            <div className="group-solution">
              {r.groupSolution.map((g, i) => (
                <div key={i} className="group-box pop-in" style={{ borderColor: TILE_COLORS[i], animationDelay: `${i * 200}ms` }}>
                  <h3 style={{ background: TILE_COLORS[i] }}>{g.name}</h3>
                  {g.items.map((it) => (
                    <div key={it} className="group-item">
                      {it}
                    </div>
                  ))}
                </div>
              ))}
            </div>
            <p>
              {r.allCorrectCount}/{r.answeredCount} {t('host.gotItRight')}
            </p>
          </div>
        )}
        {q.type === 'order' && (
          <div className="stack center">
            <div className="muted">{t('host.correctOrder')}</div>
            <div className="order-board">
              {r.correctOrder?.map((c, i) => (
                <div key={i} className="order-chip pop-in" style={{ animationDelay: `${i * 150}ms` }}>
                  <b>{i + 1}.</b> {c}
                </div>
              ))}
            </div>
            <p>
              {r.orderCorrectCount}/{r.answeredCount} {t('host.gotItRight')}
            </p>
          </div>
        )}
        {(q.type === 'pin' || q.type === 'droppin') && q.image && (
          <div className="stack center">
            <PinImage src={q.image} points={r.points} area={r.pinArea} />
            {q.type === 'pin' && (
              <p>
                {r.points?.filter((p) => p.correct).length}/{r.answeredCount} {t('host.gotItRight')}
              </p>
            )}
          </div>
        )}
        {q.type === 'scale' && q.scale && (
          <div className="stack center">
            <ValueBars counts={r.counts} labels={r.counts.map((_, i) => String(i + 1))} />
            <div className="scale-labels">
              <span>{q.scale.minLabel}</span>
              <span className="big-number small-num">
                {t('host.average')}: {r.average ?? '–'}
              </span>
              <span>{q.scale.maxLabel}</span>
            </div>
          </div>
        )}
        {q.type === 'nps' && r.nps && (
          <div className="stack center">
            <ValueBars counts={r.counts} labels={r.counts.map((_, i) => String(i))} colors={r.counts.map((_, i) => npsColor(i))} />
            <div className="nps-summary">
              <div className="card pop-in">
                {t('host.npsScore')}
                <b>{r.nps.score}</b>
              </div>
              <div className="card pop-in" style={{ background: '#d8f5dc' }}>
                {t('host.promoters')}
                <b>{r.nps.promoters}</b>
              </div>
              <div className="card pop-in" style={{ background: '#fff1c6' }}>
                {t('host.passives')}
                <b>{r.nps.passives}</b>
              </div>
              <div className="card pop-in" style={{ background: '#ffd9d8' }}>
                {t('host.detractors')}
                <b>{r.nps.detractors}</b>
              </div>
            </div>
          </div>
        )}
        {q.type === 'wordcloud' && r.words && <WordCloud words={r.words} />}
        {q.type === 'openended' && r.texts && (
          <div className="answer-wall">
            {r.texts.map((txt, i) => (
              <div key={i} className="sticky pop-in" style={{ animationDelay: `${Math.min(i * 60, 2000)}ms` }}>
                {txt}
              </div>
            ))}
          </div>
        )}
        {q.type === 'brainstorm' && r.ideas && (
          <div className="answer-wall">
            {r.ideas.map((i, n) => (
              <div key={i.id} className={`sticky pop-in ${r.voted && n === 0 && i.votes > 0 ? 'winner' : ''}`} style={{ animationDelay: `${n * 60}ms` }}>
                {r.voted && (
                  <span className="votes">
                    {n === 0 && i.votes > 0 ? '🏆 ' : ''}
                    {i.votes}
                  </span>
                )}
                {i.text}
              </div>
            ))}
          </div>
        )}
      </div>
      {r.knockedOut && r.knockedOut.length > 0 && (
        <div className="knockout-banner pop-in">
          💥 {t('host.knockedOut', { n: r.knockedOut.length })}: {r.knockedOut.slice(0, 12).join(', ')}
          {r.knockedOut.length > 12 ? ' …' : ''}
        </div>
      )}
      {showBoard && <ChoicesBoard q={q} reveal={r} />}
      <button className="btn btn-primary btn-big next-btn" onClick={onNext}>
        {nextLabel}
      </button>
    </div>
  );
}

function EstimateReveal({ e, answered }: { e: NonNullable<RevealData['estimate']>; answered: number }) {
  const { t } = useI18n();
  const unit = e.unit ? ` ${e.unit}` : '';
  return (
    <div className="stack center">
      <div className="muted">{t('host.correctAnswer')}</div>
      <div className="big-number pop-in">
        {formatNum(e.answer)}
        {unit}
      </div>
      {e.closest.length > 0 && (
        <>
          <div className="muted">{t('host.closest')}</div>
          <div className="accepted-list">
            {e.closest.map((c, i) => (
              <span key={i} className="answer-pill correct pop-in" style={{ animationDelay: `${300 + i * 200}ms` }}>
                {['🥇', '🥈', '🥉'][i]} {c.avatar} {c.name}: {formatNum(c.value)}
                {unit}
              </span>
            ))}
          </div>
        </>
      )}
      {answered === 0 && <div className="waiting">{t('host.noAnswers')}</div>}
    </div>
  );
}

function SliderReveal({ q, r }: { q: PublicQuestion; r: RevealData }) {
  const { t } = useI18n();
  const { min, max } = q.slider!;
  const pct = (v: number) => `${((v - min) / (max - min)) * 100}%`;
  const ans = r.sliderAnswer ?? min;
  const tol = r.sliderTolerance ?? 0;
  return (
    <div className="slider-reveal stack center">
      <div className="muted">{t('host.correctAnswer')}</div>
      <div className="big-number pop-in">{formatNum(ans)}</div>
      <div className="number-line">
        <div className="tolerance" style={{ left: pct(ans - tol), width: `calc(${pct(ans + tol)} - ${pct(ans - tol)})` }} />
        {r.sliderValues?.map((v, i) => (
          <span key={i} className="dot pop-in" style={{ left: pct(v), animationDelay: `${i * 30}ms` }} />
        ))}
        <span className="target" style={{ left: pct(ans) }} />
      </div>
      <div className="slider-range wide">
        <span>{formatNum(min)}</span>
        <span>{formatNum(max)}</span>
      </div>
    </div>
  );
}

function TeamBoard({ teams }: { teams: TeamEntry[] }) {
  const { t } = useI18n();
  return (
    <div className="team-board">
      {teams.map((e, i) => (
        <div key={e.team} className="team-row slide-in" style={{ background: TEAM_COLORS[e.team], animationDelay: `${i * 120}ms` }}>
          <span className="leader-rank">{e.rank}</span>
          <span className="grow">
            {TEAM_ICONS[e.team]} {t(`team.${e.team}`)} <small>({e.members})</small>
          </span>
          <span>{e.score.toLocaleString()}</span>
        </div>
      ))}
    </div>
  );
}

function Scoreboard({ entries, teams, onNext }: { entries: LeaderEntry[]; teams?: TeamEntry[]; onNext: () => void }) {
  const { t } = useI18n();
  return (
    <div className="scoreboard stack center">
      <h1 className="wobble">{t('host.scoreboard')}</h1>
      {teams && <TeamBoard teams={teams} />}
      <div className="leader-list">
        {entries.map((e, i) => {
          const moved = e.prevRank && e.prevRank !== e.rank ? e.prevRank - e.rank : 0;
          return (
            <div key={e.id} className="leader-row slide-in" style={{ animationDelay: `${(i + (teams?.length ?? 0)) * 120}ms` }}>
              <span className="leader-rank">{e.rank}</span>
              <span className="leader-name">
                {e.avatar} {e.name} {e.streak >= 3 && <span title="streak">🔥{e.streak}</span>}
              </span>
              {moved > 0 && <span className="moved up">▲{moved}</span>}
              <span className="leader-score">{e.score.toLocaleString()}</span>
            </div>
          );
        })}
      </div>
      <button className="btn btn-primary btn-big next-btn" onClick={onNext}>
        {t('host.next')} →
      </button>
    </div>
  );
}

/** A confetti cannon to press. It is drawn pointing up and to the right; the right one is mirrored. */
function Cannon({ side, shots, disabled, onFire, ref }: { side: Side; shots: number; disabled: boolean; onFire: () => void; ref: RefObject<SVGSVGElement | null> }) {
  const { t } = useI18n();
  return (
    <button className={`cannon ${side}`} onClick={onFire} disabled={disabled}>
      <svg ref={ref} viewBox="0 0 120 120" aria-hidden="true">
        {/* A new key restarts the recoil on every shot. */}
        <g key={shots} className={shots > 0 ? 'recoil' : undefined} stroke="var(--ink)" strokeWidth="5" strokeLinejoin="round">
          <g transform="rotate(-62 46 82)">
            <path d="M34 62h64v40H34a20 20 0 0 1 0-40z" fill="var(--sun)" />
            <path d="M58 62h12v40H58z" fill={TILE_COLORS[0]} />
            <rect x="94" y="56" width="14" height="52" rx="5" fill={TILE_COLORS[1]} />
          </g>
        </g>
        <g stroke="var(--ink)" strokeWidth="5">
          <circle cx="46" cy="92" r="22" fill="#fff" />
          <path d="M46 70v44M24 92h44" />
          <circle cx="46" cy="92" r="5" fill="var(--ink)" />
        </g>
      </svg>
      {!disabled && <span className="cannon-label">{t('host.moreConfetti')}</span>}
    </button>
  );
}

function Podium({
  view,
  tv,
  fireRef,
  onFire,
  onClose,
}: {
  view: HostView;
  tv: boolean;
  /** Set while the podium shows: fires a cannon from outside (the TV view follows the host). */
  fireRef: RefObject<((side: Side) => void) | undefined>;
  onFire: (side: Side) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const teamMode = !!view.teams;
  const top = teamMode
    ? view.teams!.map((e) => ({ key: String(e.team), label: `${TEAM_ICONS[e.team]} ${t(`team.${e.team}`)}`, score: e.score }))
    : view.leaderboard.map((e) => ({ key: e.id, label: `${e.avatar} ${e.name}`, score: e.score }));
  const [stage, setStage] = useState(0);
  useEffect(() => {
    const timers = [1200, 2200, 3300].map((ms, i) => window.setTimeout(() => setStage(i + 1), ms));
    return () => timers.forEach(clearTimeout);
  }, []);
  const confetti = useRef<ConfettiHandle>(null);
  const cannons = { left: useRef<SVGSVGElement>(null), right: useRef<SVGSVGElement>(null) };
  const [shots, setShots] = useState({ left: 0, right: 0 });
  const shoot = (side: Side) => {
    const box = cannons[side].current?.getBoundingClientRect();
    if (!box) return;
    // The muzzle in the drawing (74, 29 of 120), mirrored for the right cannon.
    const x = side === 'left' ? 74 / 120 : 46 / 120;
    confetti.current?.shoot(box.left + box.width * x, box.top + (box.height * 29) / 120, side === 'left' ? 1 : -1);
    setShots((s) => ({ ...s, [side]: s[side] + 1 }));
    audio.sfx('cannon');
  };
  const fire = (side: Side) => {
    onFire(side); // also unlocks the sound after a page reload
    shoot(side);
  };
  useEffect(() => {
    fireRef.current = shoot;
    return () => {
      fireRef.current = undefined;
    };
  });
  // Once everyone stands on the podium, the cannons fire a salute in turn. Host and TV view each run their own.
  useEffect(() => {
    if (stage < 3) return;
    const timers = Array.from({ length: SALUTE_SHOTS * 2 }, (_, i) =>
      window.setTimeout(() => shoot(i % 2 ? 'right' : 'left'), SALUTE_DELAY + i * SALUTE_GAP),
    );
    return () => timers.forEach(clearTimeout);
  }, [stage]);
  // Space and → (also on presenter remotes) fire the cannons in turn.
  useEffect(() => {
    if (tv || stage < 3) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || (e.key !== ' ' && e.key !== 'ArrowRight')) return;
      if (e.key === ' ' && (e.target as HTMLElement).closest('button, a, input, select')) return; // presses that control instead
      e.preventDefault();
      fire(shots.left > shots.right ? 'right' : 'left');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const cannon = (side: Side) =>
    stage >= 3 && <Cannon side={side} shots={shots[side]} disabled={tv} onFire={() => fire(side)} ref={cannons[side]} />;
  const order = [1, 0, 2]; // silver, gold, bronze columns
  return (
    <div className="podium-screen stack center">
      <Confetti active={stage >= 3} ref={confetti} />
      <h1 className="wobble">{teamMode ? t('host.teamPodium') : t('host.podium')}</h1>
      <div className="podium">
        {order.map((idx) => {
          const e = top[idx];
          const shown = (idx === 2 && stage >= 1) || (idx === 1 && stage >= 2) || (idx === 0 && stage >= 3);
          return (
            <div key={idx} className={`podium-col place-${idx + 1}`}>
              {e && shown && (
                <div className="podium-name pop-in">
                  <span className="medal">{['🥇', '🥈', '🥉'][idx]}</span>
                  <strong>{e.label}</strong>
                  <span>{e.score.toLocaleString()}</span>
                </div>
              )}
              <div className="podium-block">{idx + 1}</div>
            </div>
          );
        })}
      </div>
      {stage >= 3 && view.badges && view.badges.length > 0 && (
        <div className="badge-list pop-in">
          {view.badges.map((b) => (
            <span key={b.badge} className="badge-chip">
              {BADGE_ICONS[b.badge]} <b>{t(`badge.${b.badge}`)}</b> {b.avatar} {b.name}
            </span>
          ))}
        </div>
      )}
      {stage >= 3 && (
        <div className="runner-ups pop-in">
          {(teamMode ? view.leaderboard.slice(0, 5) : view.leaderboard.slice(3)).map((e) => (
            <span key={e.id} className="pill">
              {e.rank}. {e.avatar} {e.name} · {e.score.toLocaleString()}
            </span>
          ))}
        </div>
      )}
      <div className="podium-foot">
        {cannon('left')}
        <div className="row">
          {view.reportId && (
            <a className="btn" href={`#/reports/${view.reportId}`} target="_blank" rel="noreferrer">
              📊 {t('host.report')}
            </a>
          )}
          <button className="btn btn-primary" onClick={onClose}>
            {t('host.close')}
          </button>
        </div>
        {cannon('right')}
      </div>
    </div>
  );
}
