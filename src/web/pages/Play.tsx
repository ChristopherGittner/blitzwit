import { useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import type { Answer, PlayerView, PublicQuestion } from '../../shared/types';
import { connect, emitAck } from '../api';
import { audio } from '../audio';
import { choiceLabel, Confetti, Logo, Shape, SoundToggles, TILE_COLORS } from '../components';
import { useI18n } from '../i18n';
import { go, queryParam } from '../App';

type JoinAck = { ok: true; playerId: string; token: string; name: string } | { ok: false; error: string };

const tokenKey = (pin: string) => `bw.player.${pin}`;

export function Play() {
  const { t } = useI18n();
  const pin = queryParam('pin') ?? '';
  const socketRef = useRef<Socket | undefined>(undefined);
  const [view, setView] = useState<PlayerView>();
  const [needsName, setNeedsName] = useState(false);
  const [generated, setGenerated] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [ended, setEnded] = useState<'' | 'kicked' | 'closed'>('');
  const [connected, setConnected] = useState(true);

  useEffect(() => {
    if (!pin) return go('/');
    const s = connect(false);
    socketRef.current = s;
    const tryJoin = async () => {
      const saved = localStorage.getItem(tokenKey(pin));
      if (saved) {
        const res = await emitAck<JoinAck>(s, 'player:join', { pin, token: saved });
        if (res.ok) return;
        localStorage.removeItem(tokenKey(pin));
        if (res.error === 'error.kicked') return setEnded('kicked');
      }
      const check = await emitAck<{ ok: boolean; error?: string; nicknameGenerator?: boolean }>(s, 'pin:check', { pin });
      if (!check.ok) {
        setError(check.error ?? 'error.noGame');
        return;
      }
      setGenerated(!!check.nicknameGenerator);
      setNeedsName(true);
    };
    s.on('connect', () => {
      setConnected(true);
      void tryJoin();
    });
    s.on('disconnect', () => setConnected(false));
    s.on('player:state', (v: PlayerView) => {
      setNeedsName(false);
      setView(v);
    });
    s.on('player:kicked', () => {
      localStorage.removeItem(tokenKey(pin));
      setEnded('kicked');
      s.disconnect();
    });
    s.on('player:closed', () => {
      localStorage.removeItem(tokenKey(pin));
      setEnded('closed');
    });
    return () => {
      s.disconnect();
    };
  }, [pin]);

  const join = async (e: React.FormEvent) => {
    e.preventDefault();
    const s = socketRef.current!;
    const res = await emitAck<JoinAck>(s, 'player:join', { pin, name });
    if (res.ok) {
      localStorage.setItem(tokenKey(pin), res.token);
      audio.sfx('join');
    } else setError(res.error);
  };

  // Sounds for phase changes.
  const prevPhase = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!view || view.phase === prevPhase.current) return;
    prevPhase.current = view.phase;
    if (view.phase === 'reveal' && view.result) {
      if (view.result.neutral) audio.sfx('click');
      else audio.sfx(view.result.correct ? 'correct' : 'wrong');
      navigator.vibrate?.(view.result.correct ? 60 : [80, 60, 80]);
    }
    if (view.phase === 'question') audio.sfx('whoosh');
    if (view.phase === 'podium') audio.sfx('fanfare');
  }, [view]);

  if (ended) {
    return (
      <div className="center-screen">
        <Logo size={64} />
        <div className="card pop-in">
          <h2>{t(ended === 'kicked' ? 'play.kicked' : 'play.closed')}</h2>
          <button className="btn btn-primary" onClick={() => go('/')}>
            {t('common.back')}
          </button>
        </div>
      </div>
    );
  }

  if (!view) {
    return (
      <div className="center-screen">
        <Logo size={72} />
        {needsName ? (
          <form className="card join-card pop-in" onSubmit={join}>
            {generated ? (
              <p>{t('home.generatedName')}</p>
            ) : (
              <input
                className={`big-input ${error ? 'shake' : ''}`}
                autoFocus
                maxLength={20}
                placeholder={t('home.nickname')}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setError('');
                }}
              />
            )}
            {error && <p className="error">{t(error)}</p>}
            <button className="btn btn-primary btn-big" disabled={!generated && !name.trim()}>
              {t('home.go')}
            </button>
          </form>
        ) : error ? (
          <div className="card pop-in">
            <p className="error">{t(error)}</p>
            <button className="btn btn-primary" onClick={() => go('/')}>
              {t('common.back')}
            </button>
          </div>
        ) : (
          <p className="pulse">{t('common.loading')}</p>
        )}
      </div>
    );
  }

  return (
    <div className={`player phase-${view.phase} ${resultClass(view)}`}>
      <header className="player-bar">
        <span className="pill">PIN {view.pin}</span>
        {view.questionIndex >= 0 && view.phase !== 'lobby' && view.phase !== 'podium' && (
          <span className="pill">
            {view.questionIndex + 1}/{view.questionCount}
          </span>
        )}
        <SoundToggles music={false} />
      </header>
      {!connected && <div className="banner">{t('play.reconnecting')}</div>}
      <main className="player-main">
        <PlayerPhase view={view} socket={socketRef.current!} />
      </main>
      <footer className="player-foot">
        <span className="name">{view.name}</span>
        <span className="score">{view.score.toLocaleString()}</span>
      </footer>
    </div>
  );
}

function resultClass(v: PlayerView): string {
  if (v.phase !== 'reveal' || !v.result) return '';
  if (v.result.neutral) return 'res-neutral';
  return v.result.correct ? 'res-correct' : 'res-wrong';
}

function PlayerPhase({ view, socket }: { view: PlayerView; socket: Socket }) {
  const { t } = useI18n();
  switch (view.phase) {
    case 'lobby':
      return (
        <div className="stack center pop-in">
          <h1 className="wobble">{t('play.youreIn')}</h1>
          <p>{t('play.seeName')}</p>
          <div className="name-tag bounce">{view.name}</div>
        </div>
      );
    case 'getready':
      return (
        <div className="stack center pop-in">
          <div className="q-number">
            {t('common.question')} {view.questionIndex + 1}
          </div>
          {view.showText && view.question && <h2>{view.question.text}</h2>}
          <div className="spinner-dots">
            <span />
            <span />
            <span />
          </div>
          <p>{t('play.getReady')}</p>
        </div>
      );
    case 'question':
      if (view.answered) {
        return (
          <div className="stack center pop-in">
            <div className="locked-in">⚡</div>
            <h2>{t('play.answered')}</h2>
            <p className="pulse">{t('play.waitingOthers')}</p>
          </div>
        );
      }
      return <AnswerInput key={view.questionIndex} view={view} socket={socket} />;
    case 'reveal':
      return <RevealCard view={view} />;
    case 'scoreboard':
      return (
        <div className="stack center pop-in">
          <div className="rank-badge">#{view.rank}</div>
          <h2>{t('play.place', { rank: view.rank })}</h2>
          <p>{view.ahead ? t('play.behind', { gap: view.ahead.gap.toLocaleString(), name: view.ahead.name }) : t('play.top')}</p>
        </div>
      );
    case 'podium':
      return (
        <div className="stack center pop-in">
          <Confetti active={view.rank <= 3} />
          <p>{t('play.final')}</p>
          <div className={`rank-badge big medal-${Math.min(view.rank, 4)}`}>{view.rank <= 3 ? ['🥇', '🥈', '🥉'][view.rank - 1] : `#${view.rank}`}</div>
          <h2>{view.score.toLocaleString()} {t('common.points')}</h2>
        </div>
      );
  }
}

function RevealCard({ view }: { view: PlayerView }) {
  const { t } = useI18n();
  const r = view.result;
  if (!r) return null;
  let title = t('play.thanks');
  if (!r.neutral) title = !r.answered ? t('play.timeUp') : r.correct ? t('play.correct') : t('play.wrong');
  return (
    <div className="stack center pop-in">
      <div className="result-icon">{r.neutral ? '🗳️' : r.correct ? '✔' : '✖'}</div>
      <h1>{title}</h1>
      {!r.neutral && r.streak > 1 && (
        <div className="streak">
          🔥 {t('play.streak')}: {r.streak}
        </div>
      )}
      {!r.neutral && <div className="points-gain">+{r.points.toLocaleString()}</div>}
      <p>{t('play.place', { rank: view.rank })}</p>
    </div>
  );
}

function AnswerInput({ view, socket }: { view: PlayerView; socket: Socket }) {
  const q = view.question!;
  const { t } = useI18n();
  const [error, setError] = useState('');
  const send = async (answer: Answer) => {
    audio.sfx('click');
    const res = await emitAck<{ ok: boolean; error?: string }>(socket, 'player:answer', {
      questionIndex: view.questionIndex,
      answer,
    });
    if (!res.ok) setError(res.error ?? 'error.generic');
  };
  return (
    <div className="answer-area">
      {view.showText && <h2 className="q-text-small">{q.text}</h2>}
      {error && <p className="error">{t(error)}</p>}
      {(q.type === 'quiz' || q.type === 'truefalse' || q.type === 'poll') && (
        <ChoiceTiles q={q} showText={view.showText} onSubmit={(indices) => send({ kind: 'choice', indices })} />
      )}
      {q.type === 'typeanswer' && <TypeAnswer onSubmit={(value) => send({ kind: 'text', value })} />}
      {q.type === 'slider' && <SliderAnswer q={q} onSubmit={(value) => send({ kind: 'number', value })} />}
      {q.type === 'order' && <OrderAnswer q={q} onSubmit={(order) => send({ kind: 'order', order })} />}
    </div>
  );
}

function ChoiceTiles({ q, showText, onSubmit }: { q: PublicQuestion; showText: boolean; onSubmit: (i: number[]) => void }) {
  const { t } = useI18n();
  const multi = q.type === 'quiz' && q.correctCount > 1;
  const [picked, setPicked] = useState<number[]>([]);
  return (
    <>
      {multi && <p className="hint">{t('play.selectMulti', { n: q.correctCount })}</p>}
      <div className={`tiles n${q.choices.length} ${q.type === 'truefalse' ? 'tf' : ''}`}>
        {q.choices.map((c, i) => (
          <button
            key={i}
            className={`tile ${picked.includes(i) ? 'picked' : ''}`}
            style={{ background: TILE_COLORS[i], animationDelay: `${i * 60}ms` }}
            onClick={() => {
              if (!multi) return onSubmit([i]);
              setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]));
            }}
          >
            <Shape index={i} size={showText ? 32 : 64} />
            {showText && <span>{choiceLabel(c, q.type, t)}</span>}
          </button>
        ))}
      </div>
      {multi && (
        <button className="btn btn-primary btn-big" disabled={picked.length === 0} onClick={() => onSubmit(picked)}>
          {t('play.submit')}
        </button>
      )}
    </>
  );
}

function TypeAnswer({ onSubmit }: { onSubmit: (v: string) => void }) {
  const { t } = useI18n();
  const [v, setV] = useState('');
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        if (v.trim()) onSubmit(v);
      }}
    >
      <input className="big-input" autoFocus maxLength={60} placeholder={t('play.typeHere')} value={v} onChange={(e) => setV(e.target.value)} />
      <button className="btn btn-primary btn-big" disabled={!v.trim()}>
        {t('play.submit')}
      </button>
    </form>
  );
}

function SliderAnswer({ q, onSubmit }: { q: PublicQuestion; onSubmit: (v: number) => void }) {
  const { t } = useI18n();
  const s = q.slider!;
  const [v, setV] = useState(() => {
    const mid = s.min + (s.max - s.min) / 2;
    return Math.round(mid / s.step) * s.step;
  });
  return (
    <div className="stack slider-answer">
      <div className="slider-value">{formatNum(v)}</div>
      <input type="range" min={s.min} max={s.max} step={s.step} value={v} onChange={(e) => setV(Number(e.target.value))} />
      <div className="slider-range">
        <span>{formatNum(s.min)}</span>
        <span>{formatNum(s.max)}</span>
      </div>
      <button className="btn btn-primary btn-big" onClick={() => onSubmit(v)}>
        {t('play.submit')}
      </button>
    </div>
  );
}

export function formatNum(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, '');
}

function OrderAnswer({ q, onSubmit }: { q: PublicQuestion; onSubmit: (o: number[]) => void }) {
  const { t } = useI18n();
  const [order, setOrder] = useState<number[]>([]);
  return (
    <div className="stack">
      <p className="hint">{t('play.orderHint')}</p>
      <div className="order-list">
        {q.choices.map((c, i) => {
          const pos = order.indexOf(i);
          return (
            <button
              key={i}
              className={`order-item ${pos >= 0 ? 'chosen' : ''}`}
              style={{ borderColor: TILE_COLORS[i % TILE_COLORS.length] }}
              onClick={() => setOrder((o) => (o.includes(i) ? o.filter((x) => x !== i) : [...o, i]))}
            >
              <span className="order-pos" style={{ background: TILE_COLORS[i % TILE_COLORS.length] }}>
                {pos >= 0 ? pos + 1 : ''}
              </span>
              {c}
            </button>
          );
        })}
      </div>
      <div className="row">
        <button className="btn" onClick={() => setOrder([])}>
          {t('play.reset')}
        </button>
        <button className="btn btn-primary" disabled={order.length !== q.choices.length} onClick={() => onSubmit(order)}>
          {t('play.submit')}
        </button>
      </div>
    </div>
  );
}
