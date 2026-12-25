import { useEffect, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { LANGS, LANGUAGES } from '../../shared/langs';
import { QUESTION_TYPES, STATS_FEW, STATS_RANGES, THEMES, type Count, type StatsRange, type StatsReport } from '../../shared/types';
import { api } from '../api';
import { formatBytes, LangSwitch, Logo } from '../components';
import { useI18n } from '../i18n';
import { TYPE_ICONS } from '../questionTypes';
import { UserMenu } from './Login';

/** For the length of bars: small counts are hidden, so they all look the same. */
const size = (c: Count) => (c === 'few' ? 1 : c);

/** A round number at or above n that can be halved without a fraction. */
function niceMax(n: number): number {
  if (n <= 2) return 2;
  const pow = 10 ** Math.floor(Math.log10(n));
  return [1, 1.2, 1.6, 2, 3, 4, 6, 8, 10].map((f) => f * pow).find((x) => x >= n && x % 2 === 0) ?? 10 * pow;
}

function useFormat() {
  const { t, lang } = useI18n();
  const unit = (n: number, u: string, digits = 0) => new Intl.NumberFormat(lang, { style: 'unit', unit: u, unitDisplay: 'short', maximumFractionDigits: digits }).format(n);
  return {
    count: (c: Count) => (c === 'few' ? t('stats.few', { n: STATS_FEW }) : c.toLocaleString(lang)),
    /** Days and months of the server are UTC. */
    bucket: (b: string, long = false) =>
      new Date(b.length === 7 ? `${b}-01` : b).toLocaleDateString(lang, {
        timeZone: 'UTC',
        ...(b.length === 7 ? { month: 'short', year: long ? 'numeric' : undefined } : { day: 'numeric', month: 'short', weekday: long ? 'short' : undefined }),
      }),
    duration: (s: number | null) =>
      s === null ? '–' : s < 60 ? unit(s, 'second') : s < 3600 ? unit(s / 60, 'minute') : s < 86_400 ? unit(s / 3600, 'hour', 1) : unit(s / 86_400, 'day'),
    ms: (n: number | null) => (n === null ? '–' : unit(n, 'millisecond', n < 10 ? 1 : 0)),
    decimal: (n: number | null) => (n === null ? '–' : n.toLocaleString(lang, { maximumFractionDigits: 1 })),
  };
}

function Tile({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="stat-tile">
      <span className="muted small">{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

/** Columns over time, one per day or month. */
function Columns({ title, data }: { title: string; data: { bucket: string; value: Count }[] }) {
  const f = useFormat();
  const [active, setActive] = useState<number>();
  const max = niceMax(Math.max(...data.map((d) => size(d.value))));
  const last = data.length - 1;
  const point = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setActive(Math.min(last, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * data.length))));
  };
  const key = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (!step) return;
    e.preventDefault();
    setActive((i) => Math.min(last, Math.max(0, (i ?? last) + step)));
  };
  const cur = active === undefined ? undefined : data[active];
  const ticks = [...new Set([0, Math.floor(last / 2), last])];
  return (
    <section className="card stats-chart">
      <h3>{title}</h3>
      <div className="stats-plot">
        <div className="stats-y" aria-hidden="true">
          {[max, max / 2, 0].map((v) => (
            <span key={v}>{f.count(v)}</span>
          ))}
        </div>
        <div
          className="stats-cols"
          tabIndex={0}
          role="img"
          aria-label={cur ? `${title}, ${f.bucket(cur.bucket, true)}: ${f.count(cur.value)}` : title}
          onPointerMove={point}
          onPointerDown={point}
          onPointerLeave={() => setActive(undefined)}
          onKeyDown={key}
          onFocus={() => setActive((i) => i ?? last)}
          onBlur={() => setActive(undefined)}
        >
          {data.map((d, i) => (
            <div key={d.bucket} className={`stats-slot ${i === active ? 'on' : ''}`}>
              {d.value !== 0 && <span className={d.value === 'few' ? 'few' : ''} style={{ height: d.value === 'few' ? undefined : `${(d.value / max) * 100}%` }} />}
            </div>
          ))}
          {cur && (
            <div className="stats-tip" style={{ left: `${((active! + 0.5) / data.length) * 100}%`, transform: `translateX(-${((active! + 0.5) / data.length) * 100}%)` }}>
              <strong>{f.count(cur.value)}</strong> {f.bucket(cur.bucket, true)}
            </div>
          )}
        </div>
        <div className="stats-x muted small" aria-hidden="true">
          {ticks.map((i) => (
            <span key={i}>{f.bucket(data[i].bucket)}</span>
          ))}
        </div>
      </div>
    </section>
  );
}

/** One bar per item, longest first. */
function Bars({ title, items, note }: { title: string; items: { label: string; value: Count | undefined }[]; note?: string }) {
  const { t } = useI18n();
  const f = useFormat();
  const rows = items.filter((i): i is { label: string; value: Count } => !!i.value).sort((a, b) => size(b.value) - size(a.value));
  const max = Math.max(...rows.map((r) => size(r.value)));
  return (
    <section className="card stats-bars">
      <h3>{title}</h3>
      {note && <p className="muted small">{note}</p>}
      {rows.length === 0 ? (
        <p className="muted">{t('stats.empty')}</p>
      ) : (
        <dl>
          {rows.map((r) => (
            <div key={r.label}>
              <dt>{r.label}</dt>
              <dd>
                <span className={r.value === 'few' ? 'few' : ''} style={{ width: r.value === 'few' ? undefined : `${(r.value / max) * 65}%` }} />
                {f.count(r.value)}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

/** Admin page with the anonymous totals counted by the server. */
export function Stats() {
  const { t } = useI18n();
  const f = useFormat();
  const [range, setRange] = useState<StatsRange>(30);
  const [s, setS] = useState<StatsReport>();
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    api
      .stats(range)
      .then((r) => {
        if (!current) return;
        setS(r);
        setError('');
      })
      .catch((e) => current && setError((e as Error).message));
    return () => {
      current = false;
    };
  }, [range]);

  const n = (key: string): Count => s?.counts[key] ?? 0;
  return (
    <div className="page stats">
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
      <div className="row space wrap">
        <h1>📊 {t('stats.title')}</h1>
        <div className="seg">
          {STATS_RANGES.map((r) => (
            <button key={r} aria-pressed={range === r} className={`seg-btn ${range === r ? 'on' : ''}`} onClick={() => setRange(r)}>
              {r === 365 ? t('stats.year') : t('stats.days', { n: r })}
            </button>
          ))}
        </div>
      </div>
      <p>{t('stats.intro')}</p>
      {error && <p className="card error">{t(error)}</p>}
      {!s ? (
        !error && <p>{t('common.loading')}</p>
      ) : (
        <>
          {!s.enabled && (
            <p className="card">
              {t('stats.off')} <a href="#/settings">{t('settings.title')}</a>
            </p>
          )}
          <section className="card stat-tiles">
            <Tile label={t('stats.games')} value={f.count(n('games.started'))} />
            <Tile label={t('stats.finished')} value={f.count(n('games.finished'))} />
            <Tile label={t('stats.length')} value={f.duration(s.gameSeconds)} />
            <Tile label={t('stats.peak')} value={f.count(n('games.peak'))} />
            <Tile label={t('stats.players')} value={f.count(n('players'))} />
            <Tile label={t('stats.perGame')} value={f.decimal(s.playersPerGame)} />
            <Tile label={t('stats.tests')} value={f.count(n('games.test'))} />
            <Tile label={t('stats.challenges')} value={f.count(n('challenges'))} />
            <Tile label={t('stats.challengePlayers')} value={f.count(n('challenge.players'))} />
            <Tile label={t('stats.accounts')} value={f.count(s.accounts.total)} />
            <Tile label={t('stats.newAccounts')} value={f.count(s.accounts.new)} />
          </section>
          <div className="stats-grid">
            <Columns title={t('stats.games')} data={s.perBucket.map((b) => ({ bucket: b.bucket, value: b.games }))} />
            <Columns title={t('stats.players')} data={s.perBucket.map((b) => ({ bucket: b.bucket, value: b.players }))} />
          </div>
          <details className="card stats-table">
            <summary>{t('stats.table')}</summary>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{t('stats.date')}</th>
                    <th>{t('stats.games')}</th>
                    <th>{t('stats.players')}</th>
                  </tr>
                </thead>
                <tbody>
                  {[...s.perBucket].reverse().map((b) => (
                    <tr key={b.bucket}>
                      <td>{f.bucket(b.bucket, true)}</td>
                      <td>{f.count(b.games)}</td>
                      <td>{f.count(b.players)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
          <div className="stats-breakdown">
            <Bars
              title={t('help.title')}
              note={t('stats.typesNote')}
              items={QUESTION_TYPES.map((q) => ({ label: `${TYPE_ICONS[q]} ${t(`qt.${q}`)}`, value: n(`type.${q}`) }))}
            />
            <Bars title={t('stats.themes')} note={t('stats.themesNote')} items={THEMES.map((x) => ({ label: t(`theme.${x}`), value: n(`theme.${x}`) }))} />
            <Bars
              title={t('stats.modes')}
              note={t('stats.modesNote')}
              items={(['classic', 'team', 'power', 'royale'] as const).map((m) => ({ label: t(`stats.mode.${m}`), value: n(`mode.${m}`) }))}
            />
            <Bars
              title={t('stats.hosting')}
              note={t('stats.modesNote')}
              items={[
                { label: t('stats.withAccount'), value: n('host.account') },
                { label: t('stats.withoutAccount'), value: n('host.open') },
              ]}
            />
            <Bars title={t('stats.languages')} note={t('stats.languagesNote')} items={LANGS.map((l) => ({ label: LANGUAGES[l].name, value: n(`lang.${l}`) }))} />
            <Bars
              title={t('stats.views')}
              items={[
                { label: t('stats.viewStart'), value: n('view.start') },
                { label: t('stats.viewHelp'), value: n('view.help') },
              ]}
            />
          </div>
          <h2>{t('stats.server')}</h2>
          <section className="card stat-tiles">
            <Tile label={t('stats.errors')} value={f.count(n('errors'))} />
            <Tile label={t('stats.response')} value={f.ms(s.responseMs)} />
            <Tile label={t('stats.dropped')} value={f.count(n('dropped'))} />
            <Tile label={t('stats.memory')} value={formatBytes(s.server.memory)} />
            <Tile label={t('stats.disk')} value={`${formatBytes(s.server.diskFree)} / ${formatBytes(s.server.diskTotal)}`} />
            <Tile label={t('stats.uptime')} value={f.duration(s.server.uptime)} />
          </section>
          <p className="small">{t('stats.utc')}</p>
        </>
      )}
    </div>
  );
}
