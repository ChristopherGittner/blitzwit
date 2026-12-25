import { useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { AVATARS, isScored, POWER_UPS, type Answer, type BadgeId, type PlayerView, type PowerUp, type PublicQuestion, type ThemeId } from '../../shared/types';
import { connect, emitAck } from '../api';
import { audio } from '../audio';
import {
  AvatarPicker,
  choiceLabel,
  Confetti,
  Logo,
  npsColor,
  PinImage,
  Shape,
  SoundToggles,
  TEAM_COLORS,
  TEAM_ICONS,
  TeamBadge,
  TILE_COLORS,
  useTheme,
} from '../components';
import { LegalFooter } from './Legal';
import { useI18n } from '../i18n';
import { go, queryParam } from '../App';

type JoinAck = { ok: true; playerId: string; token: string; name: string } | { ok: false; error: string };
type PinCheck = {
  ok: boolean;
  error?: string;
  nicknameGenerator?: boolean;
  teamMode?: boolean;
  teamCount?: number;
  theme?: ThemeId;
};

const tokenKey = (pin: string) => `bw.player.${pin}`;
const randomAvatar = () => AVATARS[Math.floor(Math.random() * AVATARS.length)];

export function Play() {
  return <PlayerScreen pin={queryParam('pin') ?? ''} />;
}

/** A player's whole screen, from joining to the podium. `embedded`: a phone on the host screen, which makes its own sounds and colours. */
export function PlayerScreen({ pin, embedded }: { pin: string; embedded?: boolean }) {
  const { t } = useI18n();
  const socketRef = useRef<Socket | undefined>(undefined);
  const [view, setView] = useState<PlayerView>();
  const [check, setCheck] = useState<PinCheck>();
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState(() => localStorage.getItem('bw.avatar') ?? randomAvatar());
  const [team, setTeam] = useState(-1);
  const [error, setError] = useState('');
  const [ended, setEnded] = useState<'' | 'kicked' | 'closed'>('');
  const [connected, setConnected] = useState(true);
  useTheme(embedded ? undefined : (view?.theme ?? check?.theme));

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
      const c = await emitAck<PinCheck>(s, 'pin:check', { pin });
      if (!c.ok) {
        setError(c.error ?? 'error.noGame');
        return;
      }
      setCheck(c);
    };
    s.on('connect', () => {
      setConnected(true);
      void tryJoin();
    });
    s.on('disconnect', () => setConnected(false));
    s.on('player:state', (v: PlayerView) => setView(v));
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
    localStorage.setItem('bw.avatar', avatar);
    const res = await emitAck<JoinAck>(s, 'player:join', { pin, name, avatar, team: team >= 0 ? team : undefined });
    if (res.ok) {
      localStorage.setItem(tokenKey(pin), res.token);
      if (!embedded) audio.sfx('join');
    } else setError(res.error);
  };

  // Sounds for phase changes.
  const prevPhase = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!view || view.phase === prevPhase.current) return;
    prevPhase.current = view.phase;
    if (embedded) return;
    if (view.phase === 'reveal' && view.result) {
      if (view.result.neutral) audio.sfx('click');
      else audio.sfx(view.result.correct ? 'correct' : 'wrong');
      navigator.vibrate?.(view.result.correct ? 60 : [80, 60, 80]);
    }
    if (view.phase === 'question' || view.phase === 'vote') audio.sfx('whoosh');
    if (view.phase === 'podium') audio.sfx('fanfare');
  }, [view]);

  if (ended) {
    return (
      <div className="center-screen">
        <Logo size={64} />
        <div className="card pop-in">
          <h2>{t(ended === 'kicked' ? 'play.kicked' : 'play.closed')}</h2>
          {!embedded && (
            <button className="btn btn-primary" onClick={() => go('/')}>
              {t('common.back')}
            </button>
          )}
        </div>
      </div>
    );
  }

  if (!view) {
    return (
      <div className="center-screen">
        <Logo size={72} />
        {check ? (
          <form className="card join-card pop-in" onSubmit={join}>
            {check.nicknameGenerator ? (
              <p>{t('home.generatedName')}</p>
            ) : (
              <input
                className={`big-input ${error ? 'shake' : ''}`}
                autoFocus={!embedded}
                maxLength={20}
                placeholder={t('home.nickname')}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setError('');
                }}
              />
            )}
            <strong>{t('play.pickAvatar')}</strong>
            <AvatarPicker value={avatar} onChange={setAvatar} />
            {check.teamMode && (
              <>
                <strong>{t('play.pickTeam')}</strong>
                <div className="team-pick">
                  {Array.from({ length: check.teamCount ?? 2 }, (_, i) => (
                    <button
                      type="button"
                      key={i}
                      className={team === i ? 'active' : ''}
                      style={{ background: TEAM_COLORS[i] }}
                      onClick={() => setTeam(team === i ? -1 : i)}
                    >
                      {TEAM_ICONS[i]} {t(`team.${i}`)}
                    </button>
                  ))}
                </div>
              </>
            )}
            {error && <p className="error">{t(error)}</p>}
            <button className="btn btn-primary btn-big" disabled={!check.nicknameGenerator && !name.trim()}>
              {t('home.go')}
            </button>
          </form>
        ) : error ? (
          <div className="card pop-in">
            <p className="error">{t(error)}</p>
            {!embedded && (
              <button className="btn btn-primary" onClick={() => go('/')}>
                {t('common.back')}
              </button>
            )}
          </div>
        ) : (
          <p className="pulse">{t('common.loading')}</p>
        )}
        {!embedded && <LegalFooter report={check ? { pin } : undefined} />}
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
        {!embedded && <SoundToggles music={false} />}
      </header>
      {!connected && <div className="banner">{t('play.reconnecting')}</div>}
      <main className="player-main">
        <PlayerPhase view={view} autoFocus={embedded ? false : undefined} send={(ev, payload) => emitAck(socketRef.current!, ev, payload)} />
        {!embedded && (view.phase === 'lobby' || view.phase === 'podium') && <LegalFooter report={{ pin: view.pin }} />}
      </main>
      <footer className="player-foot">
        <span className="name">
          {view.avatar} {view.name}
        </span>
        {view.team !== undefined && <TeamBadge team={view.team} />}
        <span className="score">{view.score.toLocaleString()}</span>
      </footer>
    </div>
  );
}

export function resultClass(v: PlayerView): string {
  if (v.phase !== 'reveal' || !v.result) return '';
  if (v.result.neutral) return 'res-neutral';
  return v.result.correct ? 'res-correct' : 'res-wrong';
}

/** What a player's device shows in the current phase. `send` delivers the player's input to the game. */
export function PlayerPhase({
  view,
  send,
  autoFocus,
}: {
  view: PlayerView;
  send: (event: string, payload: object) => Promise<unknown>;
  autoFocus?: boolean;
}) {
  const { t } = useI18n();
  switch (view.phase) {
    case 'lobby':
      return (
        <div className="stack center pop-in">
          <h1 className="wobble">{t('play.youreIn')}</h1>
          <p>{t('play.seeName')}</p>
          <div className="big-avatar bounce">{view.avatar}</div>
          <div className="name-tag">{view.name}</div>
          {view.team !== undefined && <TeamBadge team={view.team} big />}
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
      if (view.question?.type === 'slide') {
        return (
          <div className="stack center pop-in">
            <div className="locked-in">👀</div>
            <h2>{t('play.lookAtScreen')}</h2>
            {view.showText && <p>{view.question.text}</p>}
          </div>
        );
      }
      if (view.out) return <KnockedOut />;
      if (view.question?.type === 'buzzer' && view.buzz) {
        return <BuzzerPad view={view} onBuzz={() => send('player:buzz', { questionIndex: view.questionIndex })} />;
      }
      if (view.answered) return <LockedIn />;
      return (
        <>
          {view.powerUps && <PowerBar view={view} onUse={(kind) => send('player:power', { kind })} />}
          <AnswerForm
            key={view.questionIndex}
            q={view.question!}
            showText={view.showText}
            hidden={view.active?.hidden}
            autoFocus={autoFocus}
            onSubmit={(answer) => send('player:answer', { questionIndex: view.questionIndex, answer })}
          />
        </>
      );
    case 'vote':
      if (view.voted || !view.voteIdeas?.length) return <LockedIn text={view.voted ? 'play.voted' : 'play.lookAtScreen'} />;
      return <VoteForm ideas={view.voteIdeas} onVote={(ids) => send('player:vote', { ids })} />;
    case 'reveal':
      if (view.out && !view.result) return <KnockedOut />;
      return <RevealCard view={view} />;
    case 'scoreboard':
      return (
        <div className="stack center pop-in">
          <div className="rank-badge">#{view.rank}</div>
          <h2>{t('play.place', { rank: view.rank })}</h2>
          <p>{view.ahead ? t('play.behind', { gap: view.ahead.gap.toLocaleString(), name: view.ahead.name }) : t('play.top')}</p>
          {view.teamRank && <p>{t('play.teamPlace', { rank: view.teamRank })}</p>}
        </div>
      );
    case 'podium':
      return (
        <>
          {/* Outside the animated box: its transform would shift the canvas. */}
          <Confetti active={view.rank <= 3 || view.teamRank === 1} />
          <div className="stack center pop-in">
            <p>{t('play.final')}</p>
            <div className={`rank-badge big medal-${Math.min(view.rank, 4)}`}>
              {view.rank <= 3 ? ['🥇', '🥈', '🥉'][view.rank - 1] : `#${view.rank}`}
            </div>
            <h2>
              {view.score.toLocaleString()} {t('common.points')}
            </h2>
            {view.teamRank && <p>{t('play.teamPlace', { rank: view.teamRank })}</p>}
            {view.badges && view.badges.length > 0 && (
              <div className="badge-list">
                {view.badges.map((b) => (
                  <span key={b} className="badge-chip bounce">
                    {BADGE_ICONS[b]} {t(`badge.${b}`)}
                  </span>
                ))}
              </div>
            )}
          </div>
        </>
      );
  }
}

function KnockedOut() {
  const { t } = useI18n();
  return (
    <div className="stack center pop-in">
      <div className="locked-in">💥</div>
      <h2>{t('play.knockedOut')}</h2>
      <p>{t('play.lookAtScreen')}</p>
    </div>
  );
}

function PowerBar({ view, onUse }: { view: PlayerView; onUse: (kind: PowerUp) => Promise<unknown> }) {
  const { t } = useI18n();
  const [err, setErr] = useState('');
  const q = view.question;
  if (!q || !isScored(q.type) || q.type === 'buzzer') return null;
  const fiftyOk = ['quiz', 'oddone', 'audio'].includes(q.type) && q.choices.length >= 3 && q.correctCount === 1;
  const active = view.active ?? {};
  return (
    <div className="power-bar">
      {POWER_UPS.map((k) => {
        const on = k === 'double' ? active.double : k === 'freeze' ? active.freeze : !!active.hidden;
        const disabled = !view.powerUps![k] || (k === 'fifty' && !fiftyOk);
        return (
          <button
            key={k}
            className={`power ${on ? 'on' : ''}`}
            disabled={disabled && !on}
            title={t(`power.${k}Hint`)}
            onClick={async () => {
              if (on) return;
              audio.sfx('click');
              const res = (await onUse(k)) as { ok: boolean; error?: string };
              setErr(res.ok ? '' : (res.error ?? ''));
            }}
          >
            {POWER_ICONS[k]} <span>{t(`power.${k}`)}</span>
          </button>
        );
      })}
      {err && <span className="error small">{t(err)}</span>}
    </div>
  );
}

const POWER_ICONS: Record<PowerUp, string> = { double: '✖2', fifty: '½', freeze: '❄️' };
export const BADGE_ICONS: Record<BadgeId, string> = { speedster: '⚡', onfire: '🔥', sharpshooter: '🎯', climber: '🚀', survivor: '🛡️' };

function LockedIn({ text = 'play.answered' }: { text?: string }) {
  const { t } = useI18n();
  return (
    <div className="stack center pop-in">
      <div className="locked-in">⚡</div>
      <h2>{t(text)}</h2>
      <p className="pulse">{t('play.waitingOthers')}</p>
    </div>
  );
}

function RevealCard({ view }: { view: PlayerView }) {
  const { t } = useI18n();
  const r = view.result;
  if (!r) return null;
  let title = t('play.thanks');
  if (!r.neutral) title = !r.answered ? t('play.timeUp') : r.correct ? t('play.correct') : t('play.wrong');
  return (
    <div className="stack center pop-in">
      <div className="result-icon">{r.neutral ? '💬' : r.correct ? '✔' : '✖'}</div>
      <h1>{title}</h1>
      {!r.neutral && r.streak > 1 && (
        <div className="streak">
          🔥 {t('play.streak')}: {r.streak}
        </div>
      )}
      {!r.neutral && (
        <div className="points-gain">
          +{r.points.toLocaleString()}
          {view.active?.double && r.correct ? ' ✖2' : ''}
        </div>
      )}
      {view.out && <p className="knocked">💥 {t('play.knockedOut')}</p>}
      <p>{t('play.place', { rank: view.rank })}</p>
    </div>
  );
}

function VoteForm({ ideas, onVote }: { ideas: { id: number; text: string }[]; onVote: (ids: number[]) => void }) {
  const { t } = useI18n();
  const [picked, setPicked] = useState<number[]>([]);
  const max = Math.min(3, ideas.length);
  return (
    <div className="answer-area">
      <h2 className="q-text-small">{t('host.voting')}</h2>
      <p className="hint">{t('play.voteHint', { n: max })}</p>
      <div className="vote-list">
        {ideas.map((i) => (
          <button
            key={i.id}
            className={`vote-item ${picked.includes(i.id) ? 'picked' : ''}`}
            onClick={() =>
              setPicked((p) => (p.includes(i.id) ? p.filter((x) => x !== i.id) : p.length < max ? [...p, i.id] : p))
            }
          >
            {picked.includes(i.id) ? '⭐ ' : ''}
            {i.text}
          </button>
        ))}
      </div>
      <button className="btn btn-primary btn-big" disabled={!picked.length} onClick={() => onVote(picked)}>
        {t('play.submit')}
      </button>
    </div>
  );
}

/** All answer inputs; used by live games and self-paced challenges. */
export function AnswerForm({
  q,
  showText,
  hidden,
  autoFocus = true,
  onSubmit,
}: {
  q: PublicQuestion;
  showText: boolean;
  /** Put the cursor into the text field right away. */
  autoFocus?: boolean;
  /** 50/50: tiles to hide (display indices). */
  hidden?: number[];
  onSubmit: (a: Answer) => Promise<unknown> | void;
}) {
  const { t } = useI18n();
  const [error, setError] = useState('');
  const send = async (answer: Answer) => {
    audio.sfx('click');
    const res = (await onSubmit(answer)) as { ok?: boolean; error?: string } | undefined;
    if (res && res.ok === false) setError(res.error ?? 'error.generic');
  };
  const pinTypes = q.type === 'pin' || q.type === 'droppin';
  return (
    <div className="answer-area">
      {(showText || pinTypes) && <h2 className="q-text-small">{q.text}</h2>}
      {error && <p className="error">{t(error)}</p>}
      {(q.type === 'quiz' || q.type === 'truefalse' || q.type === 'poll' || q.type === 'oddone' || q.type === 'audio') && (
        <ChoiceTiles q={q} showText={showText} hidden={hidden} onSubmit={(indices) => send({ kind: 'choice', indices })} />
      )}
      {q.type === 'typeanswer' && <TextAnswer max={60} autoFocus={autoFocus} onSubmit={(value) => send({ kind: 'text', value })} />}
      {q.type === 'wordcloud' && <TextAnswer max={40} autoFocus={autoFocus} onSubmit={(value) => send({ kind: 'text', value })} />}
      {q.type === 'openended' && <TextAnswer max={250} multiline autoFocus={autoFocus} onSubmit={(value) => send({ kind: 'text', value })} />}
      {q.type === 'slider' && <SliderAnswer q={q} onSubmit={(value) => send({ kind: 'number', value })} />}
      {q.type === 'order' && <OrderAnswer q={q} onSubmit={(order) => send({ kind: 'order', order })} />}
      {pinTypes && q.image && <PinAnswer src={q.image} onSubmit={(p) => send({ kind: 'point', ...p })} />}
      {q.type === 'scale' && q.scale && (
        <ScaleAnswer
          values={Array.from({ length: q.scale.steps }, (_, i) => i + 1)}
          minLabel={q.scale.minLabel}
          maxLabel={q.scale.maxLabel}
          onSubmit={(value) => send({ kind: 'number', value })}
        />
      )}
      {q.type === 'nps' && (
        <ScaleAnswer values={Array.from({ length: 11 }, (_, i) => i)} nps onSubmit={(value) => send({ kind: 'number', value })} />
      )}
      {q.type === 'estimate' && <EstimateAnswer unit={q.unit} autoFocus={autoFocus} onSubmit={(value) => send({ kind: 'number', value })} />}
      {q.type === 'match' && <MatchAnswer q={q} onSubmit={(pairs) => send({ kind: 'pairs', pairs })} />}
      {q.type === 'groups' && <GroupsAnswer q={q} onSubmit={(groups) => send({ kind: 'groups', groups })} />}
      {q.type === 'brainstorm' && <IdeasAnswer max={q.maxIdeas ?? 1} onSubmit={(values) => send({ kind: 'ideas', values })} />}
    </div>
  );
}

function ChoiceTiles({ q, showText, hidden, onSubmit }: { q: PublicQuestion; showText: boolean; hidden?: number[]; onSubmit: (i: number[]) => void }) {
  const { t } = useI18n();
  const multi = (q.type === 'quiz' || q.type === 'audio') && q.correctCount > 1;
  const [picked, setPicked] = useState<number[]>([]);
  return (
    <>
      {multi && <p className="hint">{t('play.selectMulti', { n: q.correctCount })}</p>}
      <div className={`tiles n${q.choices.length} ${q.type === 'truefalse' ? 'tf' : ''}`}>
        {q.choices.map((c, i) => (
          <button
            key={i}
            className={`tile ${picked.includes(i) ? 'picked' : ''} ${hidden?.includes(i) ? 'gone' : ''}`}
            disabled={hidden?.includes(i)}
            style={{ background: TILE_COLORS[i], animationDelay: `${i * 60}ms` }}
            onClick={() => {
              if (!multi) return onSubmit([i]);
              setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]));
            }}
          >
            <Shape index={i} size={showText ? 32 : 64} />
            {showText && q.choiceImages[i] && <img className="tile-img" src={q.choiceImages[i]} alt="" />}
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

function TextAnswer({ onSubmit, max, multiline, autoFocus }: { onSubmit: (v: string) => void; max: number; multiline?: boolean; autoFocus: boolean }) {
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
      {multiline ? (
        <textarea className="big-input" rows={4} autoFocus={autoFocus} maxLength={max} placeholder={t('play.typeHere')} value={v} onChange={(e) => setV(e.target.value)} />
      ) : (
        <input className="big-input" autoFocus={autoFocus} maxLength={max} placeholder={t('play.typeHere')} value={v} onChange={(e) => setV(e.target.value)} />
      )}
      <span className="muted small center">
        {v.length}/{max}
      </span>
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

function PinAnswer({ src, onSubmit }: { src: string; onSubmit: (p: { x: number; y: number }) => void }) {
  const { t } = useI18n();
  const [p, setP] = useState<{ x: number; y: number }>();
  return (
    <div className="stack center">
      <p className="hint">{t('play.tapImage')}</p>
      <PinImage src={src} pick onPick={setP} mine={p} />
      <button className="btn btn-primary btn-big" disabled={!p} onClick={() => p && onSubmit(p)}>
        📍 {t('play.confirm')}
      </button>
    </div>
  );
}

function ScaleAnswer({
  values,
  minLabel,
  maxLabel,
  nps,
  onSubmit,
}: {
  values: number[];
  minLabel?: string;
  maxLabel?: string;
  nps?: boolean;
  onSubmit: (v: number) => void;
}) {
  const { t } = useI18n();
  const [v, setV] = useState<number>();
  const cols = nps ? 6 : Math.min(values.length, 5);
  return (
    <div className="stack">
      <div className="scale-buttons" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
        {values.map((n, i) => (
          <button
            key={n}
            className={v === n ? 'active' : ''}
            style={{ background: nps ? npsColor(n) : TILE_COLORS[i % TILE_COLORS.length] }}
            onClick={() => setV(n)}
          >
            {n}
          </button>
        ))}
      </div>
      {(minLabel || maxLabel || nps) && (
        <div className="scale-labels">
          <span>{nps ? '😞 0' : minLabel}</span>
          <span>{nps ? '10 😍' : maxLabel}</span>
        </div>
      )}
      <button className="btn btn-primary btn-big" disabled={v === undefined} onClick={() => v !== undefined && onSubmit(v)}>
        {t('play.submit')}
      </button>
    </div>
  );
}

function IdeasAnswer({ max, onSubmit }: { max: number; onSubmit: (v: string[]) => void }) {
  const { t } = useI18n();
  const [ideas, setIdeas] = useState<string[]>(() => Array(max).fill(''));
  const filled = ideas.map((i) => i.trim()).filter(Boolean);
  return (
    <div className="stack">
      <div className="idea-inputs">
        {ideas.map((v, i) => (
          <input
            key={i}
            className="big-input"
            maxLength={80}
            placeholder={`💡 ${t('play.ideaPlaceholder')} ${max > 1 ? i + 1 : ''}`}
            value={v}
            onChange={(e) => setIdeas((all) => all.map((x, j) => (j === i ? e.target.value : x)))}
          />
        ))}
      </div>
      <button className="btn btn-primary btn-big" disabled={!filled.length} onClick={() => onSubmit(filled)}>
        {t('play.submit')}
      </button>
    </div>
  );
}

function EstimateAnswer({ unit, autoFocus, onSubmit }: { unit?: string; autoFocus: boolean; onSubmit: (v: number) => void }) {
  const { t } = useI18n();
  const [v, setV] = useState('');
  // Accept "1.234,5" and "1,234.5" alike: the last separator is the decimal point.
  const parsed = (() => {
    const s = v.replace(/\s/g, '');
    if (!s) return NaN;
    const last = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'));
    const norm = last < 0 ? s : s.slice(0, last).replace(/[.,]/g, '') + '.' + s.slice(last + 1);
    return /^-?\d*\.?\d+$/.test(norm) ? Number(norm) : NaN;
  })();
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        if (Number.isFinite(parsed)) onSubmit(parsed);
      }}
    >
      <div className="estimate-input">
        <input className="big-input" inputMode="decimal" autoFocus={autoFocus} maxLength={20} placeholder={t('play.yourGuess')} value={v} onChange={(e) => setV(e.target.value)} />
        {unit && <span className="unit">{unit}</span>}
      </div>
      <button className="btn btn-primary btn-big" disabled={!Number.isFinite(parsed)}>
        🎯 {t('play.submit')}
      </button>
    </form>
  );
}

const PAIR_COLORS = ['#ff6b6b', '#4dabf7', '#ffd43b', '#51cf66', '#cc5de8', '#ff922b'];

function MatchAnswer({ q, onSubmit }: { q: PublicQuestion; onSubmit: (pairs: number[]) => void }) {
  const { t } = useI18n();
  const rights = q.matches ?? [];
  // pairs[left] = right display index
  const [pairs, setPairs] = useState<(number | undefined)[]>(() => q.choices.map(() => undefined));
  const [active, setActive] = useState<number | undefined>(0);
  const pick = (right: number) => {
    if (active === undefined) return;
    setPairs((p) => {
      const next = p.map((r) => (r === right ? undefined : r));
      next[active] = right;
      const free = next.findIndex((r) => r === undefined);
      setActive(free >= 0 ? free : undefined);
      return next;
    });
  };
  const leftOf = (right: number) => pairs.indexOf(right);
  const done = pairs.every((p) => p !== undefined);
  return (
    <div className="stack">
      <p className="hint">{t('play.matchHint')}</p>
      <div className="match-cols">
        <div className="match-col">
          {q.choices.map((c, i) => (
            <button
              key={i}
              className={`match-item ${active === i ? 'active' : ''} ${pairs[i] !== undefined ? 'paired' : ''}`}
              style={pairs[i] !== undefined ? { background: PAIR_COLORS[i % PAIR_COLORS.length] } : undefined}
              onClick={() => setActive(i)}
            >
              {c}
            </button>
          ))}
        </div>
        <div className="match-col">
          {rights.map((r, i) => {
            const l = leftOf(i);
            return (
              <button
                key={i}
                className={`match-item ${l >= 0 ? 'paired' : ''}`}
                style={l >= 0 ? { background: PAIR_COLORS[l % PAIR_COLORS.length] } : undefined}
                onClick={() => pick(i)}
              >
                {r}
              </button>
            );
          })}
        </div>
      </div>
      <div className="row">
        <button
          className="btn"
          onClick={() => {
            setPairs(q.choices.map(() => undefined));
            setActive(0);
          }}
        >
          {t('play.reset')}
        </button>
        <button className="btn btn-primary" disabled={!done} onClick={() => onSubmit(pairs as number[])}>
          {t('play.submit')}
        </button>
      </div>
    </div>
  );
}

function GroupsAnswer({ q, onSubmit }: { q: PublicQuestion; onSubmit: (groups: number[]) => void }) {
  const { t } = useI18n();
  const groups = q.groups ?? [];
  const [picked, setPicked] = useState<(number | undefined)[]>(() => q.choices.map(() => undefined));
  const done = picked.every((g) => g !== undefined);
  return (
    <div className="stack">
      <p className="hint">{t('play.groupsHint')}</p>
      <div className="groups-list">
        {q.choices.map((c, i) => (
          <div key={i} className="groups-row">
            <span className="groups-item">{c}</span>
            <div className="groups-buttons">
              {groups.map((g, gi) => (
                <button
                  key={gi}
                  className={picked[i] === gi ? 'on' : ''}
                  style={{ background: picked[i] === gi ? TILE_COLORS[gi] : undefined, borderColor: TILE_COLORS[gi] }}
                  onClick={() => setPicked((p) => p.map((x, j) => (j === i ? gi : x)))}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <button className="btn btn-primary btn-big" disabled={!done} onClick={() => onSubmit(picked as number[])}>
        {t('play.submit')}
      </button>
    </div>
  );
}

function BuzzerPad({ view, onBuzz }: { view: PlayerView; onBuzz: () => Promise<unknown> }) {
  const { t } = useI18n();
  const b = view.buzz!;
  const [err, setErr] = useState('');
  useEffect(() => {
    if (b.state === 'you') {
      audio.sfx('buzz');
      navigator.vibrate?.(200);
    }
  }, [b.state]);
  return (
    <div className="stack center pop-in buzzer-pad">
      {view.showText && view.question && <h2 className="q-text-small">{view.question.text}</h2>}
      {b.state === 'open' && (
        <>
          <button
            className="buzzer-button"
            onClick={async () => {
              const res = (await onBuzz()) as { ok: boolean; error?: string };
              setErr(res.ok ? '' : (res.error ?? ''));
            }}
          >
            {t('play.buzz')}
          </button>
          <p>{t('play.buzzHint')}</p>
          {err && <p className="error">{t(err)}</p>}
        </>
      )}
      {b.state === 'you' && (
        <>
          <div className="locked-in bounce">🔔</div>
          <h1>{t('play.yourTurn')}</h1>
          <p>{t('play.sayAnswer')}</p>
        </>
      )}
      {b.state === 'other' && (
        <>
          <div className="locked-in">⏸</div>
          <h2>{t('play.otherBuzzed', { name: b.name ?? '?' })}</h2>
        </>
      )}
      {b.state === 'out' && (
        <>
          <div className="locked-in">✖</div>
          <h2>{t('play.buzzOut')}</h2>
          <p className="pulse">{t('play.waitingOthers')}</p>
        </>
      )}
    </div>
  );
}
