import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { CONTENT_REPORT_REASONS, LEGAL_PAGES, type ContentReportReason, type LegalPage, type LegalText } from '../../shared/types';
import { api } from '../api';
import { LangSwitch, Logo, Modal } from '../components';
import { useI18n } from '../i18n';

// The list of pages with text comes with /api/config; fetch it once per page load.
let pagesPromise: Promise<LegalPage[]> | undefined;
export function useLegalPages(): LegalPage[] {
  const [pages, setPages] = useState<LegalPage[]>([]);
  useEffect(() => {
    pagesPromise ??= api
      .config()
      .then((c) => c.legal ?? [])
      .catch(() => []);
    void pagesPromise.then(setPages);
  }, []);
  return pages;
}

/** Turns URLs and email addresses in plain text into links. Everything else stays text. */
function linkify(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)])|([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const href = m[1] ? m[1] : `mailto:${m[2]}`;
    out.push(
      <a key={m.index} href={href} target={m[1] ? '_blank' : undefined} rel="noopener noreferrer">
        {m[0]}
      </a>,
    );
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Public page: imprint, privacy policy or terms, as written by the admin. Lines starting with "# " are headings. */
export function LegalView({ page }: { page: string }) {
  const { t, lang } = useI18n();
  const [text, setText] = useState<LegalText | null>();
  const valid = LEGAL_PAGES.includes(page as LegalPage);
  useEffect(() => {
    if (!valid) return setText(null);
    api.legal(page as LegalPage).then(setText).catch(() => setText(null));
  }, [page, valid]);
  // Show the reader's language, or the other one if only that was written.
  const body = text ? (lang === 'de' ? text.de || text.en : text.en || text.de) : '';
  return (
    <div className="page legal-page">
      <header className="page-head">
        <a href="#/">
          <Logo size={40} />
        </a>
        <LangSwitch />
      </header>
      <article className="card legal-text">
        <h1>{valid ? t(`legal.${page}`) : t('error.notFound')}</h1>
        {text === undefined ? (
          <p className="pulse">{t('common.loading')}</p>
        ) : !body.trim() ? (
          <p className="muted">{t('legal.empty')}</p>
        ) : (
          body.split(/\n{2,}/).map((block, i) => {
            const lines = block.split('\n');
            const heading = lines[0].startsWith('# ') ? lines.shift()!.slice(2) : undefined;
            return (
              <Fragment key={i}>
                {heading && <h3>{heading}</h3>}
                {lines.length > 0 && (
                  <p>
                    {lines.map((line, j) => (
                      <Fragment key={j}>
                        {j > 0 && <br />}
                        {linkify(line)}
                      </Fragment>
                    ))}
                  </p>
                )}
              </Fragment>
            );
          })
        )}
      </article>
    </div>
  );
}

const REPO_URL = 'https://github.com/ChristopherGittner/blitzwit';

/** Small links to the legal pages and the source code, plus "Report content" where players see a quiz. */
export function LegalFooter({ report }: { report?: { pin: string } | { challenge: string } }) {
  const { t } = useI18n();
  const pages = useLegalPages();
  const [reporting, setReporting] = useState(false);
  return (
    <footer className="legal-foot">
      {pages.map((p) => (
        <a key={p} href={`#/legal/${p}`}>
          {t(`legal.${p}`)}
        </a>
      ))}
      {report && (
        <button type="button" className="link-btn" onClick={() => setReporting(true)}>
          ⚑ {t('report.button')}
        </button>
      )}
      <span>
        {t('foot.madeWithAi')} ·{' '}
        <a href={REPO_URL} target="_blank" rel="noopener noreferrer">
          GitHub
        </a>
      </span>
      {reporting && report && <ReportDialog target={report} onClose={() => setReporting(false)} />}
    </footer>
  );
}

function ReportDialog({ target, onClose }: { target: { pin: string } | { challenge: string }; onClose: () => void }) {
  const { t } = useI18n();
  const [reason, setReason] = useState<ContentReportReason>('offensive');
  const [details, setDetails] = useState('');
  const [contact, setContact] = useState('');
  const [website, setWebsite] = useState('');
  const [state, setState] = useState<'' | 'busy' | 'sent'>('');
  const [error, setError] = useState('');
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setState('busy');
    setError('');
    try {
      await api.reportContent({ ...target, reason, details, contact, website: website || undefined });
      setState('sent');
    } catch (err) {
      setError((err as Error).message);
      setState('');
    }
  };
  return (
    <Modal onClose={onClose}>
      <h2>⚑ {t('report.title')}</h2>
      {state === 'sent' ? (
        <>
          <p>{t('report.thanks')}</p>
          <div className="row end">
            <button className="btn btn-primary" onClick={onClose}>
              {t('common.close')}
            </button>
          </div>
        </>
      ) : (
        <form className="stack left" onSubmit={send}>
          <p className="muted">{t('report.intro')}</p>
          <label className="field">
            {t('report.reason')}
            <select className="select" value={reason} onChange={(e) => setReason(e.target.value as ContentReportReason)}>
              {CONTENT_REPORT_REASONS.map((r) => (
                <option key={r} value={r}>
                  {t(`report.reason.${r}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            {t('report.details')}
            <textarea className="input" rows={4} maxLength={2000} value={details} onChange={(e) => setDetails(e.target.value)} placeholder={t('report.detailsPh')} />
          </label>
          <label className="field">
            {t('report.contact')}
            <input className="input" maxLength={200} value={contact} onChange={(e) => setContact(e.target.value)} placeholder={t('report.contactPh')} />
          </label>
          {/* Honeypot for bots: hidden from people. */}
          <input className="hp" tabIndex={-1} autoComplete="off" aria-hidden="true" value={website} onChange={(e) => setWebsite(e.target.value)} name="website" />
          {error && <p className="error">{t(error)}</p>}
          <div className="row end">
            <button type="button" className="btn" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button className="btn btn-primary" disabled={state === 'busy' || !details.trim()}>
              {t('report.send')}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
