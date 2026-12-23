import { useEffect, useState, useSyncExternalStore } from 'react';
import { Modal, ToolIcon } from '../components';
import { useI18n } from '../i18n';
import {
  checkUnsaved,
  chooseFolder,
  exportUnsaved,
  folderState,
  folderSupported,
  isLocal,
  localApi,
  onUnsavedChange,
  reopenFolder,
  saveAllToFolder,
  unsavedQuizzes,
  wipeLocal,
  type FolderState,
} from '../local';
import { go } from '../App';

/** Where quizzes are kept when working without an account: browser storage, or a folder the presenter picks. */
export function LocalStoragePanel({ unsaved, onChange }: { unsaved: number; onChange: () => Promise<unknown> }) {
  const { t } = useI18n();
  const [folder, setFolder] = useState<FolderState>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const refresh = () => folderState().then(setFolder).catch(() => setFolder({ kind: 'unsupported' }));
  useEffect(() => {
    void refresh();
  }, [unsaved]);

  const run = (fn: () => Promise<unknown>) => async () => {
    setBusy(true);
    setError('');
    try {
      await fn();
      await onChange();
    } catch (e) {
      setError((e as Error).message.startsWith('local.') ? (e as Error).message : 'local.folderFailed');
    } finally {
      await refresh();
      setBusy(false);
    }
  };
  const wipe = async () => {
    if (!confirm(t(folder?.kind === 'ready' || folder?.kind === 'ask' ? 'local.wipeConfirmFolder' : 'local.wipeConfirm'))) return;
    await wipeLocal();
    go('/');
  };

  if (!folder) return null;
  return (
    <section className={`card local-panel ${unsaved && folder.kind !== 'ready' ? 'warn' : ''}`}>
      <div className="grow">
        {folder.kind === 'ready' && (
          <strong>
            📁 {t('local.inFolder')} <code>{folder.name}</code>
          </strong>
        )}
        {folder.kind === 'ask' && (
          <strong>
            📁 {t('local.folderAsk')} <code>{folder.name}</code>
          </strong>
        )}
        {(folder.kind === 'none' || folder.kind === 'unsupported') && <strong>💻 {t('local.inBrowser')}</strong>}
        <p className="muted small">
          {t(folder.kind === 'ready' ? 'local.folderHint' : folder.kind === 'ask' ? 'local.folderAskHint' : folder.kind === 'none' ? 'local.browserHint' : 'local.browserHintNoFolder')}
        </p>
        {unsaved > 0 && <p className="unsaved-line">⚠ {t('local.unsavedCount', { n: unsaved })}</p>}
        {error && <p className="error">{t(error)}</p>}
      </div>
      <div className="row wrap">
        {folder.kind === 'none' && (
          <button className="btn btn-primary" disabled={busy} onClick={run(chooseFolder)}>
            📁 {t('local.choose')}
          </button>
        )}
        {folder.kind === 'ask' && (
          <button className="btn btn-primary" disabled={busy} onClick={run(reopenFolder)}>
            🔓 {t('local.allow')}
          </button>
        )}
        {folder.kind === 'ready' && unsaved > 0 && (
          <button className="btn btn-primary" disabled={busy} onClick={run(saveAllToFolder)}>
            💾 {t('local.saveAll')}
          </button>
        )}
        {folder.kind !== 'ready' && unsaved > 0 && (
          <button className={`btn ${folder.kind === 'unsupported' ? 'btn-primary' : ''}`} disabled={busy} onClick={run(exportUnsaved)}>
            <ToolIcon name="download" /> {t('local.exportAll')}
          </button>
        )}
        {(folder.kind === 'ready' || folder.kind === 'ask') && (
          <button className="btn" disabled={busy} onClick={run(chooseFolder)}>
            {t('local.otherFolder')}
          </button>
        )}
        <button className="btn" disabled={busy} onClick={() => void wipe()}>
          🧹 {t('local.wipe')}
        </button>
      </div>
    </section>
  );
}

/**
 * Asks before the site is closed while quizzes are only in browser storage. Browsers show their own
 * fixed text for that, so whoever stays gets a dialog that lists the quizzes and exports them.
 */
export function LeaveReminder() {
  const { t } = useI18n();
  const unsaved = useSyncExternalStore(onUnsavedChange, unsavedQuizzes);
  const [open, setOpen] = useState(false);
  const [folder, setFolder] = useState<FolderState>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    // Another tab may have changed or exported quizzes in the meantime.
    const check = () => {
      if (isLocal()) void checkUnsaved();
    };
    check();
    window.addEventListener('focus', check);
    return () => window.removeEventListener('focus', check);
  }, []);

  const pending = unsaved.length > 0;
  useEffect(() => {
    if (!pending) return;
    let timer = 0;
    const onLeave = (e: BeforeUnloadEvent) => {
      if (!isLocal()) return;
      e.preventDefault();
      // Timers stand still while the browser asks, so this only runs for those who stay.
      timer = window.setTimeout(() => {
        void folderState().then(setFolder).catch(() => setFolder({ kind: 'unsupported' }));
        setError('');
        setOpen(true);
      }, 100);
    };
    window.addEventListener('beforeunload', onLeave);
    return () => {
      window.removeEventListener('beforeunload', onLeave);
      window.clearTimeout(timer);
    };
  }, [pending]);

  const run = (fn: () => Promise<unknown>) => async () => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      const key = (e as Error).message;
      setError(/^(error|local)\./.test(key) ? key : 'local.exportFailed');
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;
  return (
    <Modal onClose={() => setOpen(false)}>
      {pending ? (
        <>
          <h2>💾 {t('local.leaveTitle')}</h2>
          <p>{t('local.leaveText')}</p>
          <ul className="unsaved-list">
            {unsaved.map((q) => (
              <li key={q.id}>
                <span>{q.title}</span>
                <button className="btn small" disabled={busy} onClick={run(() => localApi.exportQuiz(q.id))}>
                  <ToolIcon name="download" /> {t('lib.export')}
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <h2>✅ {t('local.leaveDone')}</h2>
          <p>{t('local.leaveDoneText')}</p>
        </>
      )}
      {error && <p className="error">{t(error)}</p>}
      <div className="row end wrap">
        <button className="btn" onClick={() => setOpen(false)}>
          {t('common.close')}
        </button>
        {pending && folderSupported() && folder?.kind === 'none' && (
          <button className="btn" disabled={busy} onClick={run(chooseFolder)}>
            📁 {t('local.choose')}
          </button>
        )}
        {pending && folder?.kind === 'ask' && (
          <button className="btn" disabled={busy} onClick={run(async () => {
            await reopenFolder();
            await saveAllToFolder();
          })}>
            🔓 {t('local.allow')}
          </button>
        )}
        {pending && (
          <button className="btn btn-primary" disabled={busy} onClick={run(exportUnsaved)}>
            <ToolIcon name="download" /> {t('local.exportAll')}
          </button>
        )}
      </div>
    </Modal>
  );
}
