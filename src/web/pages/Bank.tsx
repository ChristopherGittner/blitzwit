import { useEffect, useMemo, useState } from 'react';
import { randomId } from '../../shared/quiz';
import type { BankItem, Question } from '../../shared/types';
import { api } from '../api';
import { LangSwitch, Logo, Modal, ToolIcon } from '../components';
import { useI18n } from '../i18n';
import { UserMenu } from './Login';

const parseTags = (s: string) => s.split(/[,;\s]+/).map((x) => x.replace(/^#/, '').trim().toLowerCase()).filter(Boolean);

/** Loads the bank and offers text + tag filtering. */
function useBank() {
  const [items, setItems] = useState<BankItem[]>();
  const [q, setQ] = useState('');
  const [tag, setTag] = useState('');
  const [error, setError] = useState('');
  const load = () =>
    api
      .bank()
      .then(setItems)
      .catch((e) => setError((e as Error).message));
  useEffect(() => {
    void load();
  }, []);
  const tags = useMemo(() => [...new Set((items ?? []).flatMap((i) => i.tags))].sort(), [items]);
  const shown = (items ?? []).filter(
    (i) =>
      (!tag || i.tags.includes(tag)) &&
      (!q.trim() || i.question.text.toLowerCase().includes(q.trim().toLowerCase()) || i.tags.some((x) => x.includes(q.trim().toLowerCase()))),
  );
  return { items, shown, tags, q, setQ, tag, setTag, error, load };
}

function BankFilters({ bank }: { bank: ReturnType<typeof useBank> }) {
  const { t } = useI18n();
  return (
    <div className="stack left">
      <input className="input" placeholder={`🔍 ${t('bank.search')}`} value={bank.q} onChange={(e) => bank.setQ(e.target.value)} />
      {bank.tags.length > 0 && (
        <div className="tag-row">
          <button className={`tag-chip ${bank.tag === '' ? 'on' : ''}`} onClick={() => bank.setTag('')}>
            {t('bank.allTags')}
          </button>
          {bank.tags.map((x) => (
            <button key={x} className={`tag-chip ${bank.tag === x ? 'on' : ''}`} onClick={() => bank.setTag(bank.tag === x ? '' : x)}>
              #{x}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ItemLine({ item }: { item: BankItem }) {
  const { t } = useI18n();
  return (
    <div className="bank-text">
      <span className="type-chip small">{t(`qt.${item.question.type}`)}</span>
      <strong>{item.question.text || '…'}</strong>
      {item.ownerName && <span className="muted small"> · {item.ownerName}</span>}
    </div>
  );
}

/** Editor dialog: pick questions from the bank to insert into the quiz. */
export function BankPicker({ onPick, onClose }: { onPick: (q: Question) => void; onClose: () => void }) {
  const { t } = useI18n();
  const bank = useBank();
  const [added, setAdded] = useState<string[]>([]);
  return (
    <Modal onClose={onClose}>
      <h2>📚 {t('bank.title')}</h2>
      <BankFilters bank={bank} />
      <div className="bank-list">
        {!bank.items && <p>{t('common.loading')}</p>}
        {bank.items && bank.shown.length === 0 && <p className="muted">{t(bank.items.length ? 'bank.noMatch' : 'bank.empty')}</p>}
        {bank.shown.map((i) => (
          <div key={i.id} className="bank-row">
            <ItemLine item={i} />
            <div className="tag-row small">
              {i.tags.map((x) => (
                <span key={x} className="tag-chip static">
                  #{x}
                </span>
              ))}
            </div>
            <button
              className="btn small btn-primary"
              onClick={() => {
                onPick({ ...structuredClone(i.question), id: randomId() });
                setAdded((a) => [...a, i.id]);
              }}
            >
              {added.includes(i.id) ? `✔ ${t('bank.added')}` : `＋ ${t('bank.add')}`}
            </button>
          </div>
        ))}
      </div>
      <div className="row end">
        <button className="btn" onClick={onClose}>
          {t('common.close')}
        </button>
      </div>
    </Modal>
  );
}

/** Editor dialog: save the current question to the bank with tags. */
export function SaveToBank({ question, onClose }: { question: Question; onClose: () => void }) {
  const { t } = useI18n();
  const [tags, setTags] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal onClose={onClose}>
      <h2>📥 {t('bank.save')}</h2>
      <p>
        <strong>{question.text || '…'}</strong>
      </p>
      <label className="field">
        {t('bank.tags')}
        <input className="input" autoFocus placeholder="geography, europe, easy" value={tags} onChange={(e) => setTags(e.target.value)} />
      </label>
      {msg && <p className={msg === 'bank.saved' ? 'ok-text' : 'error'}>{t(msg)}</p>}
      <div className="row end">
        <button className="btn" onClick={onClose}>
          {t(msg === 'bank.saved' ? 'common.close' : 'common.cancel')}
        </button>
        {msg !== 'bank.saved' && (
          <button
            className="btn btn-primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await api.addToBank(question, parseTags(tags));
                setMsg('bank.saved');
              } catch (e) {
                setMsg((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            📥 {t('bank.save')}
          </button>
        )}
      </div>
    </Modal>
  );
}

/** #/bank: browse, re-tag and delete saved questions. */
export function Bank() {
  const { t } = useI18n();
  const bank = useBank();
  const [editing, setEditing] = useState<string>();
  const [tagText, setTagText] = useState('');
  return (
    <div className="page">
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
      <h1>📚 {t('bank.title')}</h1>
      <p className="muted">{t('bank.intro')}</p>
      <div className="card stack left">
        <BankFilters bank={bank} />
      </div>
      {bank.error && <p className="error">{t(bank.error)}</p>}
      <div className="stack">
        {bank.items && bank.shown.length === 0 && <div className="card empty">{t(bank.items.length ? 'bank.noMatch' : 'bank.empty')}</div>}
        {bank.shown.map((i) => (
          <div key={i.id} className="card bank-row">
            <ItemLine item={i} />
            {editing === i.id ? (
              <form
                className="row grow"
                onSubmit={async (e) => {
                  e.preventDefault();
                  await api.setBankTags(i.id, parseTags(tagText));
                  setEditing(undefined);
                  await bank.load();
                }}
              >
                <input className="input grow" autoFocus value={tagText} onChange={(e) => setTagText(e.target.value)} />
                <button className="btn small btn-primary">{t('common.save')}</button>
              </form>
            ) : (
              <div className="tag-row small">
                {i.tags.map((x) => (
                  <button key={x} className="tag-chip" onClick={() => bank.setTag(x)}>
                    #{x}
                  </button>
                ))}
                <button
                  className="tag-chip"
                  onClick={() => {
                    setEditing(i.id);
                    setTagText(i.tags.join(', '));
                  }}
                >
                  ✎ {t('bank.editTags')}
                </button>
              </div>
            )}
            <button
              className="btn small btn-danger"
              title={t('common.delete')}
              onClick={async () => {
                if (!confirm(t('common.confirmDelete'))) return;
                await api.deleteBankItem(i.id);
                await bank.load();
              }}
            >
              <ToolIcon name="trash" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
