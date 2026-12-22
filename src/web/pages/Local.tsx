import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { chooseFolder, folderState, reopenFolder, saveAllToFolder, wipeLocal, type FolderState } from '../local';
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
