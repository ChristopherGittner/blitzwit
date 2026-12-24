import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useI18n } from '../i18n';
import { download } from '../local';

/** Creates a new set of recovery codes and shows it once. The set only counts as saved after the button at the end. */
export function RecoveryCodes({ username, onDone, skippable = false }: { username: string; onDone: () => void; skippable?: boolean }) {
  const { t } = useI18n();
  const [codes, setCodes] = useState<string[]>();
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const started = useRef(false);

  const create = () => {
    setError('');
    api
      .createRecoveryCodes()
      .then((r) => setCodes(r.codes))
      .catch((e) => setError((e as Error).message));
  };
  useEffect(() => {
    // Every call replaces the set before it, so only one may run.
    if (started.current) return;
    started.current = true;
    create();
  }, []);

  const finish = async () => {
    setError('');
    try {
      await api.confirmRecoveryCodes();
      onDone();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const list = (codes ?? []).join('\n');
  const save = () => {
    const text = `${t('recovery.title')}: Blitzwit\n${window.location.origin}\n${t('login.username')}: ${username}\n\n${list}\n`;
    download(new Blob([text], { type: 'text/plain' }), 'blitzwit-recovery-codes.txt');
  };

  return (
    <div className="stack">
      <h2>🛟 {t('recovery.title')}</h2>
      <p className="muted">{t('recovery.intro')}</p>
      {codes && (
        <>
          <ul className="recovery-codes">
            {codes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <p>
            <strong>{t('recovery.once')}</strong>
          </p>
          <div className="row wrap center-row">
            <button type="button" className="btn" onClick={save}>
              {t('recovery.download')}
            </button>
            <button type="button" className="btn" onClick={() => void navigator.clipboard?.writeText(list).then(() => setCopied(true))}>
              {copied ? t('account.copied') : t('account.copy')}
            </button>
          </div>
          <label className="recovery-check">
            <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
            {t('recovery.saved')}
          </label>
        </>
      )}
      {error && <p className="error">{t(error)}</p>}
      {codes ? (
        <button type="button" className="btn btn-primary btn-big" disabled={!saved} onClick={() => void finish()}>
          {t('recovery.done')}
        </button>
      ) : error ? (
        <button type="button" className="btn" onClick={create}>
          {t('recovery.retry')}
        </button>
      ) : (
        <p>{t('common.loading')}</p>
      )}
      {/* Not saved now: the next passkey login shows a new set. */}
      {skippable && (codes || error) && (
        <button type="button" className="link-btn" onClick={onDone}>
          {t('recovery.later')}
        </button>
      )}
    </div>
  );
}
