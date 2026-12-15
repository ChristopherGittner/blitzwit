import { useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import QRCode from 'qrcode';
import type { HostView, LeaderEntry, PublicQuestion, RevealData } from '../../shared/types';
import { connect, emitAck } from '../api';
import { audio, type Track } from '../audio';
import { choiceLabel, Confetti, Countdown, LangSwitch, Logo, Shape, SoundToggles, TILE_COLORS } from '../components';
import { useI18n } from '../i18n';
import { go } from '../App';
import { formatNum } from './Play';

export function HostLive({ pin }: { pin: string }) {
  const { t } = useI18n();
  const socketRef = useRef<Socket | undefined>(undefined);
  const [view, setView] = useState<HostView>();
  const [lost, setLost] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const token = sessionStorage.getItem(`bw.host.${pin}`);
    if (!token) {
      setLost(true);
      return;
    }
    const s = connect(true);
    socketRef.current = s;
    s.on('connect', async () => {
      const res = await emitAck<{ ok: boolean }>(s, 'host:resume', { pin, hostToken: token });
      if (!res.ok) setLost(true);
    });
    s.on('host:state', (v: HostView) => setView(v));
    return () => {
      s.disconnect();
      audio.play(null);
    };
  }, [pin]);

  // Music and sound per phase.
  const prev = useRef<HostView | undefined>(undefined);
  useEffect(() => {
    if (!view) return;
    const p = prev.current;
    const track: Record<string, Track | null> = {
      lobby: 'lobby',
      getready: null,
      question: 'question',
      reveal: null,
      scoreboard: 'lobby',
      podium: null,
    };
    audio.play(track[view.phase]);
    if (p && p.phase !== view.phase) {
      if (view.phase === 'getready') audio.sfx('whoosh');
      if (view.phase === 'question') audio.sfx('start');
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
      if (!view || (e.target as HTMLElement).tagName === 'INPUT') return;
      if (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowRight') {
        e.preventDefault();
        if (view.phase === 'lobby') void start();
        else if (view.phase !== 'podium') emit('host:next');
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
          <h2>{t('host.lostConnection')}</h2>
          <button className="btn btn-primary" onClick={() => go('/host')}>
            {t('host.playAgain')}
          </button>
        </div>
      </div>
    );
  }
  if (!view) return <div className="center-screen pulse">{t('common.loading')}</div>;

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.();
  };

  return (
    <div className={`host phase-${view.phase}`}>
      <header className="host-bar">
        <Logo size={34} />
        {view.phase !== 'lobby' && (
          <span className="pill">
            {view.questionIndex >= 0 && view.phase !== 'podium' ? `${view.questionIndex + 1}/${view.questionCount} · ` : ''}PIN {view.pin}
          </span>
        )}
        <div className="row">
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

      {view.phase === 'lobby' && <Lobby view={view} onStart={start} onKick={(id) => emit('host:kick', { playerId: id })} onLock={(l) => emit('host:lock', { locked: l })} error={error} />}
      {view.phase === 'getready' && <GetReady view={view} />}
      {view.phase === 'question' && <QuestionScreen view={view} onSkip={() => emit('host:next')} />}
      {view.phase === 'reveal' && <RevealScreen view={view} onNext={() => emit('host:next')} />}
      {view.phase === 'scoreboard' && <Scoreboard entries={view.leaderboard} onNext={() => emit('host:next')} />}
      {view.phase === 'podium' && (
        <Podium
          view={view}
          onClose={() => {
            emit('host:close');
            go('/host');
          }}
        />
      )}

    </div>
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
  const [qr, setQr] = useState('');
  const joinUrl = `${window.location.origin}/#/play?pin=${view.pin}`;
  useEffect(() => {
    QRCode.toDataURL(joinUrl, { margin: 1, width: 220, color: { dark: '#1B1D4D', light: '#FFFFFF' } }).then(setQr);
  }, [joinUrl]);
  return (
    <div className="lobby">
      <div className="join-box card pop-in">
        <div>
          <div className="muted">
            {t('host.joinAt')} <strong>{window.location.host}</strong> {t('host.withPin')}
          </div>
          <div className="big-pin">
            {view.pin.slice(0, 3)} {view.pin.slice(3)}
          </div>
        </div>
        {qr && <img className="qr" src={qr} alt="" />}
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
      {view.locked && <div className="banner">{t('host.locked')}</div>}
      {view.players.length === 0 ? (
        <div className="waiting pulse">{t('host.waiting')}</div>
      ) : (
        <>
          <div className="player-cloud">
            {view.players.map((p, i) => (
              <button
                key={p.id}
                className={`player-chip pop-in ${p.connected ? '' : 'offline'}`}
                style={{ background: TILE_COLORS[i % TILE_COLORS.length] }}
                onClick={() => onKick(p.id)}
                title={t('host.kickHint')}
              >
                {p.name}
              </button>
            ))}
          </div>
          <p className="muted small center">{t('host.kickHint')}</p>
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
      <div className="type-chip">{t(`qt.${q.type}`)}{q.points === 2 ? ' · ×2' : ''}</div>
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

function QuestionScreen({ view, onSkip }: { view: HostView; onSkip: () => void }) {
  const { t } = useI18n();
  const q = view.question!;
  return (
    <div className="question-screen">
      <QuestionHeader q={q} />
      <div className="q-middle">
        <Countdown remainingMs={view.remainingMs} total={q.timeLimit} tickSound />
        <div className="q-media">{q.image && <img src={q.image} alt="" className="q-image zoom-in" />}</div>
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

function ChoicesBoard({ q, reveal }: { q: PublicQuestion; reveal?: RevealData }) {
  const { t } = useI18n();
  if (q.type === 'quiz' || q.type === 'truefalse' || q.type === 'poll') {
    return (
      <div className={`host-tiles n${q.choices.length}`}>
        {q.choices.map((c, i) => {
          const dim = reveal && q.type !== 'poll' && !reveal.correct.includes(i);
          return (
            <div key={i} className={`host-tile pop-in ${dim ? 'dim' : ''}`} style={{ background: TILE_COLORS[i], animationDelay: `${i * 80}ms` }}>
              <Shape index={i} size={36} />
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

function RevealScreen({ view, onNext }: { view: HostView; onNext: () => void }) {
  const { t } = useI18n();
  const q = view.question!;
  const r = view.reveal!;
  const max = Math.max(1, ...r.counts);
  return (
    <div className="reveal-screen">
      <QuestionHeader q={q} />
      <div className="reveal-body">
        {(q.type === 'quiz' || q.type === 'truefalse' || q.type === 'poll') && (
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
      </div>
      {q.type !== 'slider' && q.type !== 'order' && <ChoicesBoard q={q} reveal={r} />}
      <button className="btn btn-primary btn-big next-btn" onClick={onNext}>
        {t('host.next')} →
      </button>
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

function Scoreboard({ entries, onNext }: { entries: LeaderEntry[]; onNext: () => void }) {
  const { t } = useI18n();
  return (
    <div className="scoreboard stack center">
      <h1 className="wobble">{t('host.scoreboard')}</h1>
      <div className="leader-list">
        {entries.map((e, i) => {
          const moved = e.prevRank && e.prevRank !== e.rank ? e.prevRank - e.rank : 0;
          return (
            <div key={e.id} className="leader-row slide-in" style={{ animationDelay: `${i * 120}ms` }}>
              <span className="leader-rank">{e.rank}</span>
              <span className="leader-name">
                {e.name} {e.streak >= 3 && <span title="streak">🔥{e.streak}</span>}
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

function Podium({ view, onClose }: { view: HostView; onClose: () => void }) {
  const { t } = useI18n();
  const top = view.leaderboard;
  const [stage, setStage] = useState(0);
  useEffect(() => {
    const timers = [1200, 2200, 3300].map((ms, i) => window.setTimeout(() => setStage(i + 1), ms));
    return () => timers.forEach(clearTimeout);
  }, []);
  const order = [1, 0, 2]; // silver, gold, bronze columns
  return (
    <div className="podium-screen stack center">
      <Confetti active={stage >= 3} />
      <h1 className="wobble">{t('host.podium')}</h1>
      <div className="podium">
        {order.map((idx) => {
          const e = top[idx];
          const shown = (idx === 2 && stage >= 1) || (idx === 1 && stage >= 2) || (idx === 0 && stage >= 3);
          return (
            <div key={idx} className={`podium-col place-${idx + 1}`}>
              {e && shown && (
                <div className="podium-name pop-in">
                  <span className="medal">{['🥇', '🥈', '🥉'][idx]}</span>
                  <strong>{e.name}</strong>
                  <span>{e.score.toLocaleString()}</span>
                </div>
              )}
              <div className="podium-block">{idx + 1}</div>
            </div>
          );
        })}
      </div>
      {stage >= 3 && top.length > 3 && (
        <div className="runner-ups pop-in">
          {top.slice(3).map((e) => (
            <span key={e.id} className="pill">
              {e.rank}. {e.name} · {e.score.toLocaleString()}
            </span>
          ))}
        </div>
      )}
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
    </div>
  );
}
