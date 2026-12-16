import { useEffect, useState } from 'react';
import type { ChallengeSummary, Report, ReportSummary } from '../../shared/types';
import { api } from '../api';
import { LangSwitch, Logo, usePublicBase, ToolIcon } from '../components';
import { useI18n } from '../i18n';

function Head() {
  const { t } = useI18n();
  return (
    <header className="page-head">
      <a href="#/host">
        <Logo size={40} />
      </a>
      <div className="row">
        <a className="btn" href="#/host">
          ← {t('lib.title')}
        </a>
        <LangSwitch />
      </div>
    </header>
  );
}

export function Reports() {
  const { t, lang } = useI18n();
  const [list, setList] = useState<ReportSummary[]>();
  const load = () => api.reports().then(setList);
  useEffect(() => {
    void load();
  }, []);
  return (
    <div className="page">
      <Head />
      <h1>{t('reports.title')}</h1>
      {!list ? (
        <p>{t('common.loading')}</p>
      ) : list.length === 0 ? (
        <div className="card empty">{t('reports.empty')}</div>
      ) : (
        <div className="stack">
          {list.map((r) => (
            <div key={r.id} className="card report-row">
              <a href={`#/reports/${r.id}`}>
                <strong>{r.quizTitle}</strong>
              </a>
              <span className="muted">
                {r.kind === 'challenge' ? '🏁 ' + t('reports.challenge') : '⚡ ' + t('reports.live')} · {new Date(r.playedAt).toLocaleString(lang)}
              </span>
              <span>
                👥 {r.playerCount} {t('reports.players')}
              </span>
              <button className="btn small" onClick={() => void api.downloadReportCsv(r.id)}>
                <ToolIcon name="download" /> CSV
              </button>
              <button
                className="btn small btn-danger"
                onClick={() => confirm(t('common.confirmDelete')) && api.deleteReport(r.id).then(load)}
              >
                <ToolIcon name="trash" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ReportDetail({ id }: { id: string }) {
  const { t, lang } = useI18n();
  const [r, setR] = useState<Report>();
  useEffect(() => {
    api.report(id).then(setR);
  }, [id]);
  if (!r) return <div className="center-screen">{t('common.loading')}</div>;
  const perQuestion = r.questions.map((q, i) => {
    const answered = r.players.filter((p) => p.answers[i]?.answer);
    const correct = r.players.filter((p) => p.answers[i]?.correct).length;
    return { ...q, answered: answered.length, correct };
  });
  return (
    <div className="page">
      <Head />
      <div className="row space wrap">
        <div>
          <h1>{r.quizTitle}</h1>
          <p className="muted">{new Date(r.playedAt).toLocaleString(lang)}</p>
        </div>
        <button className="btn btn-primary" onClick={() => void api.downloadReportCsv(r.id)}>
          <ToolIcon name="download" /> {t('reports.csv')}
        </button>
      </div>
      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th>{t('reports.rank')}</th>
              <th>{t('reports.player')}</th>
              {r.teams && <th>{t('reports.team')}</th>}
              <th>{t('reports.score')}</th>
              <th>{t('reports.correct')}</th>
            </tr>
          </thead>
          <tbody>
            {r.players.map((p) => (
              <tr key={p.name}>
                <td>{p.rank}</td>
                <td>
                  {p.name} {r.kind === 'challenge' && !p.finished && <span className="muted">…</span>}
                </td>
                {r.teams && <td>{p.team !== undefined ? t(`team.${p.team}`) : ''}</td>}
                <td>{p.score.toLocaleString(lang)}</td>
                <td>
                  {p.answers.filter((a) => a.correct).length}/{r.questions.length}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>{t('common.question')}</th>
              <th>{t('reports.accuracy')}</th>
            </tr>
          </thead>
          <tbody>
            {perQuestion.map((q, i) => {
              const pct = r.players.length ? Math.round((q.correct / r.players.length) * 100) : 0;
              return (
                <tr key={i}>
                  <td>{i + 1}</td>
                  <td>
                    {q.text} <span className="muted">({t(`qt.${q.type}`)})</span>
                  </td>
                  <td>
                    {['poll', 'scale', 'nps', 'droppin', 'wordcloud', 'openended', 'brainstorm', 'slide'].includes(q.type) ? (
                      '–'
                    ) : (
                      <div className="acc-bar">
                        <span style={{ width: `${pct}%`, background: pct >= 50 ? '#3DB54A' : '#FF5E5B' }} />
                        <em>{pct}%</em>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function Challenges() {
  const { t, lang } = useI18n();
  const base = usePublicBase();
  const [list, setList] = useState<ChallengeSummary[]>();
  const load = () => api.challenges().then(setList);
  useEffect(() => {
    void load();
  }, []);
  return (
    <div className="page">
      <Head />
      <h1>🏁 {t('challenges.title')}</h1>
      {!list ? (
        <p>{t('common.loading')}</p>
      ) : list.length === 0 ? (
        <div className="card empty">{t('challenges.empty')}</div>
      ) : (
        <div className="stack">
          {list.map((c) => {
            const link = `${base}/#/c/${c.id}`;
            return (
              <div key={c.id} className="card report-row">
                <a href={`#/reports/${c.id}`}>
                  <strong>{c.quizTitle}</strong>
                </a>
                <span className="muted">
                  {c.open ? '🟢 ' + t('challenges.open') : '⚪ ' + t('challenges.closed')} ·{' '}
                  {t('play.deadline', { date: new Date(c.deadline).toLocaleString(lang) })}
                </span>
                <span>
                  👥 {c.playerCount} · ✔ {c.finishedCount} {t('challenges.finished')}
                </span>
                <button className="btn small" onClick={() => navigator.clipboard?.writeText(link)} title={link}>
                  🔗 {t('assign.copy')}
                </button>
                <div className="row">
                  {c.open && (
                    <button className="btn small" onClick={() => api.closeChallenge(c.id).then(load)}>
                      {t('challenges.close')}
                    </button>
                  )}
                  <button className="btn small btn-danger" onClick={() => confirm(t('common.confirmDelete')) && api.deleteChallenge(c.id).then(load)}>
                    <ToolIcon name="trash" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
