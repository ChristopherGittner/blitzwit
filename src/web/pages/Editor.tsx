import { useCallback, useEffect, useState } from 'react';
import { MAX_CHOICES, newQuestion, randomId, TIME_LIMITS, validateForPlay, withTypeDefaults } from '../../shared/quiz';
import { QUESTION_TYPES, type Question, type QuestionType, type Quiz } from '../../shared/types';
import { api } from '../api';
import { choiceLabel, LangSwitch, Logo, Shape, TILE_COLORS } from '../components';
import { useI18n } from '../i18n';

const TYPE_ICONS: Record<QuestionType, string> = {
  quiz: '❓',
  truefalse: '⚖️',
  typeanswer: '⌨️',
  slider: '🎚️',
  poll: '📊',
  order: '🧩',
};

export function Editor({ id }: { id: string }) {
  const { t } = useI18n();
  const [quiz, setQuiz] = useState<Quiz>();
  const [sel, setSel] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState('');

  useEffect(() => {
    api.quiz(id).then(setQuiz).catch((e) => setStatus(e.message));
  }, [id]);

  const update = (fn: (q: Quiz) => Quiz) => {
    setQuiz((q) => (q ? fn(q) : q));
    setDirty(true);
    setStatus('');
  };

  const save = useCallback(async () => {
    if (!quiz) return;
    const saved = await api.saveQuiz(quiz);
    setQuiz(saved);
    setDirty(false);
    setStatus('common.saved');
  }, [quiz]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        void save();
      }
    };
    const onLeave = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('beforeunload', onLeave);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('beforeunload', onLeave);
    };
  }, [save, dirty]);

  if (!quiz) return <div className="center-screen">{status ? t(status) : t('common.loading')}</div>;

  const qs = quiz.questions;
  const current = qs[sel];
  const setQ = (q: Question) => update((z) => ({ ...z, questions: z.questions.map((x, i) => (i === sel ? q : x)) }));
  const addQ = (type: QuestionType) => {
    update((z) => ({ ...z, questions: [...z.questions, newQuestion(type)] }));
    setSel(qs.length);
  };
  const moveQ = (from: number, to: number) => {
    if (to < 0 || to >= qs.length) return;
    update((z) => {
      const arr = [...z.questions];
      const [x] = arr.splice(from, 1);
      arr.splice(to, 0, x);
      return { ...z, questions: arr };
    });
    setSel(to);
  };
  const problems = validateForPlay(quiz);

  return (
    <div className="page editor">
      <header className="page-head">
        <a href="#/host" onClick={(e) => dirty && !confirm(t('edit.unsaved') + '?') && e.preventDefault()}>
          <Logo size={36} />
        </a>
        <input
          className="title-input"
          value={quiz.title}
          placeholder={t('edit.title')}
          onChange={(e) => update((z) => ({ ...z, title: e.target.value }))}
        />
        <div className="row">
          {dirty ? <span className="muted">{t('edit.unsaved')}</span> : status && <span className="ok">✔ {t(status)}</span>}
          <LangSwitch />
          <button className="btn btn-primary" onClick={save} disabled={!dirty}>
            💾 {t('common.save')}
          </button>
        </div>
      </header>

      <div className="editor-body">
        <aside className="q-list">
          <textarea
            className="desc-input"
            placeholder={t('edit.description')}
            value={quiz.description}
            onChange={(e) => update((z) => ({ ...z, description: e.target.value }))}
          />
          {qs.map((q, i) => (
            <button key={q.id} className={`q-thumb ${i === sel ? 'active' : ''}`} onClick={() => setSel(i)}>
              <span className="q-num">{i + 1}</span>
              <span className="q-icon">{TYPE_ICONS[q.type]}</span>
              <span className="q-title">{q.text || '…'}</span>
            </button>
          ))}
          <div className="add-q">
            <span>{t('edit.addQuestion')}</span>
            <div className="type-grid">
              {QUESTION_TYPES.map((type) => (
                <button key={type} className="btn small" onClick={() => addQ(type)}>
                  {TYPE_ICONS[type]} {t(`qt.${type}`)}
                </button>
              ))}
            </div>
          </div>
        </aside>

        <main className="q-edit">
          {problems.length > 0 && (
            <div className="problems card">
              <strong>{t('edit.problems')}</strong>
              <ul>
                {problems.map((p, i) => (
                  <li key={i}>
                    <a onClick={() => p.index >= 0 && setSel(p.index)}>{t(p.problem, { n: p.index + 1 })}</a>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {current ? (
            <QuestionEditor
              key={current.id}
              q={current}
              onChange={setQ}
              onDelete={() => {
                update((z) => ({ ...z, questions: z.questions.filter((_, i) => i !== sel) }));
                setSel(Math.max(0, sel - 1));
              }}
              onDuplicate={() => {
                update((z) => {
                  const arr = [...z.questions];
                  arr.splice(sel + 1, 0, { ...structuredClone(current), id: randomId() });
                  return { ...z, questions: arr };
                });
                setSel(sel + 1);
              }}
              onMove={(d) => moveQ(sel, sel + d)}
            />
          ) : (
            <div className="card empty">{t('lib.empty')}</div>
          )}
        </main>
      </div>
    </div>
  );
}

function QuestionEditor({
  q,
  onChange,
  onDelete,
  onDuplicate,
  onMove,
}: {
  q: Question;
  onChange: (q: Question) => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onMove: (delta: number) => void;
}) {
  const { t } = useI18n();
  const [uploadErr, setUploadErr] = useState('');
  const set = <K extends keyof Question>(k: K, v: Question[K]) => onChange({ ...q, [k]: v });

  const upload = async (file: File) => {
    try {
      const { url } = await api.upload(file);
      set('image', url);
      setUploadErr('');
    } catch (e) {
      setUploadErr((e as Error).message);
    }
  };

  return (
    <div className="q-editor card pop-in">
      <div className="row space wrap">
        <select className="select" value={q.type} onChange={(e) => onChange(withTypeDefaults(q, e.target.value as QuestionType))}>
          {QUESTION_TYPES.map((type) => (
            <option key={type} value={type}>
              {TYPE_ICONS[type]} {t(`qt.${type}`)}
            </option>
          ))}
        </select>
        <label className="field-inline">
          ⏱ {t('edit.timeLimit')}
          <select className="select" value={q.timeLimit} onChange={(e) => set('timeLimit', Number(e.target.value))}>
            {TIME_LIMITS.map((s) => (
              <option key={s} value={s}>
                {s}s
              </option>
            ))}
          </select>
        </label>
        {q.type !== 'poll' && (
          <label className="field-inline">
            ⭐ {t('edit.points')}
            <select className="select" value={q.points} onChange={(e) => set('points', Number(e.target.value) as 0 | 1 | 2)}>
              <option value={1}>{t('edit.points1')}</option>
              <option value={2}>{t('edit.points2')}</option>
              <option value={0}>{t('edit.points0')}</option>
            </select>
          </label>
        )}
        <div className="row">
          <button className="btn small" title={t('edit.moveUp')} onClick={() => onMove(-1)}>
            ↑
          </button>
          <button className="btn small" title={t('edit.moveDown')} onClick={() => onMove(1)}>
            ↓
          </button>
          <button className="btn small" title={t('edit.duplicateQ')} onClick={onDuplicate}>
            ⧉
          </button>
          <button className="btn small btn-danger" title={t('edit.deleteQ')} onClick={onDelete}>
            🗑
          </button>
        </div>
      </div>

      <textarea
        className="q-text-input"
        placeholder={t('edit.questionText')}
        maxLength={300}
        value={q.text}
        onChange={(e) => set('text', e.target.value)}
      />

      <div className="image-field">
        {q.image ? (
          <div className="image-preview">
            <img src={q.image} alt="" />
            <button className="btn small" onClick={() => set('image', undefined)}>
              ✖ {t('edit.removeImage')}
            </button>
          </div>
        ) : (
          <div className="row">
            <input
              className="input grow"
              placeholder={t('edit.imageUrl')}
              onBlur={(e) => e.target.value.trim() && set('image', e.target.value.trim())}
            />
            <label className="btn small">
              🖼 {t('edit.upload')}
              <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
            </label>
          </div>
        )}
        {uploadErr && <p className="error">{t(uploadErr)}</p>}
      </div>

      {(q.type === 'quiz' || q.type === 'poll' || q.type === 'truefalse') && (
        <div className={`choice-edit-grid ${q.type === 'truefalse' ? 'tf' : ''}`}>
          {q.choices.map((c, i) => (
            <div key={i} className="choice-edit" style={{ background: TILE_COLORS[i] }}>
              <Shape index={i} size={28} />
              {q.type === 'truefalse' ? (
                <span className="tf-label">{choiceLabel(c.text, 'truefalse', t)}</span>
              ) : (
                <input
                  value={c.text}
                  maxLength={120}
                  placeholder={`${t('edit.answer')} ${i + 1}`}
                  onChange={(e) => set('choices', q.choices.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))}
                />
              )}
              {q.type !== 'poll' && (
                <button
                  className={`correct-toggle ${c.correct ? 'on' : ''}`}
                  title={t('edit.markCorrect')}
                  onClick={() =>
                    set(
                      'choices',
                      q.choices.map((x, j) =>
                        q.type === 'truefalse' ? { ...x, correct: j === i } : j === i ? { ...x, correct: !x.correct } : x,
                      ),
                    )
                  }
                >
                  ✔
                </button>
              )}
              {q.type !== 'truefalse' && q.choices.length > 2 && (
                <button className="remove-choice" onClick={() => set('choices', q.choices.filter((_, j) => j !== i))}>
                  ✖
                </button>
              )}
            </div>
          ))}
          {q.type !== 'truefalse' && q.choices.length < MAX_CHOICES && (
            <button className="btn add-choice" onClick={() => set('choices', [...q.choices, { text: '', correct: false }])}>
              ＋ {t('edit.addAnswer')}
            </button>
          )}
        </div>
      )}

      {q.type === 'order' && (
        <div className="stack left">
          <p className="muted">{t('edit.orderHint')}</p>
          {q.choices.map((c, i) => (
            <div key={i} className="row">
              <span className="order-pos" style={{ background: TILE_COLORS[i] }}>
                {i + 1}
              </span>
              <input
                className="input grow"
                value={c.text}
                maxLength={120}
                onChange={(e) => set('choices', q.choices.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))}
              />
              {q.choices.length > 2 && (
                <button className="btn small" onClick={() => set('choices', q.choices.filter((_, j) => j !== i))}>
                  ✖
                </button>
              )}
            </div>
          ))}
          {q.choices.length < MAX_CHOICES && (
            <button className="btn small" onClick={() => set('choices', [...q.choices, { text: '', correct: true }])}>
              ＋ {t('edit.addAnswer')}
            </button>
          )}
        </div>
      )}

      {q.type === 'typeanswer' && (
        <div className="stack left">
          <strong>{t('edit.accepted')}</strong>
          {q.accepted.map((a, i) => (
            <div key={i} className="row">
              <input
                className="input grow"
                value={a}
                maxLength={60}
                onChange={(e) => set('accepted', q.accepted.map((x, j) => (j === i ? e.target.value : x)))}
              />
              {q.accepted.length > 1 && (
                <button className="btn small" onClick={() => set('accepted', q.accepted.filter((_, j) => j !== i))}>
                  ✖
                </button>
              )}
            </div>
          ))}
          {q.accepted.length < 10 && (
            <button className="btn small" onClick={() => set('accepted', [...q.accepted, ''])}>
              ＋ {t('edit.addAccepted')}
            </button>
          )}
        </div>
      )}

      {q.type === 'slider' && (
        <div className="slider-edit">
          {(
            [
              ['min', 'edit.min'],
              ['max', 'edit.max'],
              ['step', 'edit.step'],
              ['answer', 'edit.correctValue'],
              ['tolerance', 'edit.tolerance'],
            ] as const
          ).map(([k, label]) => (
            <label key={k} className="field">
              {t(label)}
              <input
                className="input"
                type="number"
                value={q.slider[k]}
                onChange={(e) => set('slider', { ...q.slider, [k]: Number(e.target.value) })}
              />
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
