import { useCallback, useEffect, useRef, useState } from 'react';
import { MAX_CHOICES, MAX_ITEMS, newQuestion, randomId, TIME_LIMITS, validateForPlay, withTypeDefaults } from '../../shared/quiz';
import { IMAGE_TYPES, isScored, THEMES, type Question, type QuestionType, type Quiz } from '../../shared/types';
import { api, type EditableQuiz } from '../api';
import { go } from '../App';
import { choiceLabel, LangSwitch, Logo, PinImage, Shape, TILE_COLORS, ToolIcon } from '../components';
import { useI18n } from '../i18n';
import { isLocal, mediaSrc } from '../local';
import { TYPE_GROUPS, TYPE_ICONS } from '../questionTypes';
import { BankPicker, SaveToBank } from './Bank';
import { EditorPreview, usePreviewOpen } from './EditorPreview';

export function Editor({ id }: { id: string }) {
  const { t } = useI18n();
  const [quiz, setQuiz] = useState<EditableQuiz>();
  const [sel, setSel] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState('');
  const [saveError, setSaveError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [bankOpen, setBankOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = usePreviewOpen();

  useEffect(() => {
    api.quiz(id).then(setQuiz).catch((e) => setStatus(e.message));
  }, [id]);

  // On phones the open question sits between the list and the add buttons, so bring it into view.
  const editRef = useRef<HTMLElement>(null);
  const shownSel = useRef(sel);
  useEffect(() => {
    if (shownSel.current === sel) return;
    shownSel.current = sel;
    if (window.matchMedia('(max-width: 800px)').matches) editRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [sel]);

  const update = (fn: (q: Quiz) => Quiz) => {
    setQuiz((q) => (q ? fn(q) : q));
    setDirty(true);
    setStatus('');
  };

  // The editor keeps its own state while saving: `latest` tells whether something was typed meanwhile.
  const latest = useRef(quiz);
  latest.current = quiz;

  /** Resolves to false when the quiz could not be saved. */
  const save = useCallback(async (): Promise<boolean> => {
    if (!quiz || quiz.readOnly) return false;
    let saved: Quiz;
    try {
      saved = await api.saveQuiz(quiz);
    } catch (e) {
      setSaveError((e as Error).message);
      return false;
    }
    setSaveError('');
    if (latest.current !== quiz) return true;
    setQuiz((q) => ({ ...saved, readOnly: q?.readOnly, ownerName: q?.ownerName }));
    setDirty(false);
    setStatus('common.saved');
    return true;
  }, [quiz]);

  const exportFile = async () => {
    if (!quiz) return;
    setExporting(true);
    try {
      if (!dirty || (await save())) await api.exportQuiz(quiz.id);
    } catch (e) {
      setSaveError((e as Error).message);
    } finally {
      setExporting(false);
    }
  };

  // On this computer saving costs nothing, so do it whenever typing pauses.
  useEffect(() => {
    if (!quiz || !dirty || !isLocal()) return;
    const timer = window.setTimeout(async () => {
      try {
        await api.saveQuiz(quiz);
        setSaveError('');
        if (latest.current === quiz) {
          setDirty(false);
          setStatus('common.saved');
        }
      } catch (e) {
        setSaveError((e as Error).message);
      }
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [quiz, dirty]);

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
  const readOnly = quiz.readOnly === true;
  const duplicate = async () => {
    const copy = await api.duplicateQuiz(quiz.id);
    go(`/edit/${copy.id}`);
  };

  return (
    <div className="page editor">
      <header className="page-head">
        <a href="#/host" onClick={(e) => dirty && !confirm(t('edit.unsaved') + '?') && e.preventDefault()}>
          <Logo size={36} />
        </a>
        <input
          className="title-input"
          value={quiz.title}
          readOnly={readOnly}
          placeholder={t('edit.title')}
          onChange={(e) => update((z) => ({ ...z, title: e.target.value }))}
        />
        <div className="row">
          {saveError && <span className="error">{t(saveError)}</span>}
          {dirty ? <span className="muted">{t('edit.unsaved')}</span> : status && <span className="ok">✔ {t(status)}</span>}
          <LangSwitch />
          <button className="btn" aria-pressed={previewOpen} onClick={() => setPreviewOpen(!previewOpen)}>
            👁 {t(previewOpen ? 'edit.previewHide' : 'edit.previewShow')}
          </button>
          <button className="btn" title={t(readOnly ? 'lib.export' : 'edit.exportHint')} onClick={exportFile} disabled={exporting}>
            <ToolIcon name="download" /> {t('lib.export')}
          </button>
          {readOnly ? (
            <button className="btn btn-primary" onClick={duplicate}>
              <ToolIcon name="copy" /> {t('lib.duplicate')}
            </button>
          ) : (
            <button className="btn btn-primary" onClick={save} disabled={!dirty}>
              💾 {t('common.save')}
            </button>
          )}
        </div>
      </header>
      {readOnly && <div className="readonly-banner card">🔒 {t('editor.readOnly', { name: quiz.ownerName || '?' })}</div>}

      <div className={`editor-body ${previewOpen && current ? 'with-preview' : ''}`}>
        <aside className="q-list">
          <textarea
            readOnly={readOnly}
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
          {!readOnly && (
          <>
          <div className="add-q">
            <span className="row space">
              {t('edit.addQuestion')}
              {/* A new tab, so unsaved changes stay open. */}
              <a className="help-link small" href="#/help" target="_blank" rel="noopener">
                {t('help.allTypes')}
              </a>
            </span>
            <div className="type-groups">
              {TYPE_GROUPS.map(([label, types]) => (
                <div key={label}>
                  <h5>{t(label)}</h5>
                  <div className="type-grid">
                    {types.map((type) => (
                      <button key={type} className="btn small" onClick={() => addQ(type)}>
                        {TYPE_ICONS[type]} {t(`qt.${type}`)}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
          <button className="btn small bank-btn" onClick={() => setBankOpen(true)}>
            📚 {t('bank.fromBank')}
          </button>
          <div className="add-q">
            <span>{t('edit.theme')}</span>
            <div className="theme-swatches">
              {THEMES.map((th) => (
                <button
                  key={th}
                  title={t(`theme.${th}`)}
                  className={`swatch swatch-${th} ${quiz.theme === th ? 'active' : ''}`}
                  onClick={() => update((z) => ({ ...z, theme: th }))}
                />
              ))}
            </div>
          </div>
          </>
          )}
        </aside>

        <main className="q-edit" ref={editRef}>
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
            <fieldset className="plain" disabled={readOnly}>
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
            </fieldset>
          ) : (
            <div className="card empty">{t('lib.empty')}</div>
          )}
        </main>
        {previewOpen && current && <EditorPreview question={current} theme={quiz.theme} number={sel + 1} count={qs.length} />}
      </div>
      {bankOpen && (
        <BankPicker
          onClose={() => setBankOpen(false)}
          onPick={(q) => {
            update((z) => ({ ...z, questions: [...z.questions, q] }));
            setSel(qs.length);
          }}
        />
      )}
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
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof Question>(k: K, v: Question[K]) => onChange({ ...q, [k]: v });

  const uploadAudio = async (file: File) => {
    try {
      const { url } = await api.uploadAudio(file);
      set('audio', { start: 0, end: 0, ...q.audio, url });
      setUploadErr('');
    } catch (e) {
      setUploadErr((e as Error).message);
    }
  };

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
        <div className="row">
          <select className="select" value={q.type} onChange={(e) => onChange(withTypeDefaults(q, e.target.value as QuestionType))}>
            {TYPE_GROUPS.map(([label, types]) => (
              <optgroup key={label} label={t(label)}>
                {types.map((type) => (
                  <option key={type} value={type}>
                    {TYPE_ICONS[type]} {t(`qt.${type}`)}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <a className="btn small" href={`#/help/${q.type}`} target="_blank" rel="noopener" title={t('help.aboutType')} aria-label={t('help.aboutType')}>
            <strong>?</strong>
          </a>
        </div>
        {q.type !== 'slide' && <label className="field-inline">
          ⏱ {t('edit.timeLimit')}
          <select className="select" value={q.timeLimit} onChange={(e) => set('timeLimit', Number(e.target.value))}>
            {TIME_LIMITS.map((s) => (
              <option key={s} value={s}>
                {s}s
              </option>
            ))}
          </select>
        </label>}
        {isScored(q.type) ? (
          <label className="field-inline">
            ⭐ {t('edit.points')}
            <select className="select" value={q.points} onChange={(e) => set('points', Number(e.target.value) as 0 | 1 | 2)}>
              <option value={1}>{t('edit.points1')}</option>
              <option value={2}>{t('edit.points2')}</option>
              <option value={0}>{t('edit.points0')}</option>
            </select>
          </label>
        ) : (
          q.type !== 'slide' && <span className="muted small">{t('edit.opinionHint')}</span>
        )}
        <div className="row">
          <button className="btn small" title={t('edit.moveUp')} onClick={() => onMove(-1)}>
            <ToolIcon name="up" />
          </button>
          <button className="btn small" title={t('edit.moveDown')} onClick={() => onMove(1)}>
            <ToolIcon name="down" />
          </button>
          <button className="btn small" title={t('edit.duplicateQ')} onClick={onDuplicate}>
            <ToolIcon name="copy" />
          </button>
          <button className="btn small" title={t('bank.save')} onClick={() => setSaving(true)}>
            <ToolIcon name="bank" />
          </button>
          <button className="btn small btn-danger" title={t('edit.deleteQ')} onClick={onDelete}>
            <ToolIcon name="trash" />
          </button>
        </div>
      </div>

      {saving && <SaveToBank question={q} onClose={() => setSaving(false)} />}
      <textarea
        className="q-text-input"
        placeholder={t('edit.questionText')}
        maxLength={300}
        value={q.text}
        onChange={(e) => set('text', e.target.value)}
      />

      {q.type === 'slide' && (
        <textarea
          className="desc-input"
          rows={4}
          maxLength={1000}
          placeholder={t('edit.body')}
          value={q.body ?? ''}
          onChange={(e) => set('body', e.target.value)}
        />
      )}

      <div className="image-field">
        {q.image ? (
          <div className="image-preview">
            {IMAGE_TYPES.includes(q.type) ? (
              <div className="stack left grow">
                {q.type === 'pin' && <p className="muted small">{t('edit.pinHint')}</p>}
                <PinImage
                  src={q.image}
                  area={q.type === 'pin' ? q.pinArea : undefined}
                  pick={q.type === 'pin'}
                  onPick={(p) => set('pinArea', { ...q.pinArea, ...p })}
                  onAspect={(aspect) => {
                    if (q.type === 'pin' && Math.abs((q.pinArea.aspect ?? 1) - aspect) > 0.001) set('pinArea', { ...q.pinArea, aspect });
                  }}
                />
                {q.type === 'pin' && (
                  <label className="field-inline">
                    {t('edit.pinSize')}
                    <input
                      type="range"
                      min={0.02}
                      max={0.4}
                      step={0.01}
                      value={q.pinArea.r}
                      onChange={(e) => set('pinArea', { ...q.pinArea, r: Number(e.target.value) })}
                    />
                  </label>
                )}
              </div>
            ) : (
              <img src={mediaSrc(q.image)} alt="" />
            )}
            <div className="stack">
              <button className="btn small" onClick={() => set('image', undefined)}>
                ✖ {t('edit.removeImage')}
              </button>
              {!IMAGE_TYPES.includes(q.type) && q.type !== 'slide' && (
                <label className="field">
                  {t('edit.imageEffect')}
                  <select className="select" value={q.imageEffect ?? 'none'} onChange={(e) => set('imageEffect', e.target.value as 'none' | 'reveal')}>
                    <option value="none">{t('edit.effectNone')}</option>
                    <option value="reveal">{t('edit.effectReveal')}</option>
                  </select>
                </label>
              )}
            </div>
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

      {!IMAGE_TYPES.includes(q.type) && (
        <div className="row wrap">
          <input
            className="input grow"
            placeholder={`🎬 ${t('edit.video')}`}
            value={q.video?.url ?? ''}
            onChange={(e) =>
              set('video', e.target.value.trim() ? { start: 0, end: 0, ...q.video, url: e.target.value } : undefined)
            }
          />
          {q.video && (
            <>
              <label className="field-inline">
                {t('edit.videoStart')}
                <input className="input" style={{ width: 80 }} type="number" min={0} value={q.video.start} onChange={(e) => set('video', { ...q.video!, start: Number(e.target.value) })} />
              </label>
              <label className="field-inline">
                {t('edit.videoEnd')}
                <input className="input" style={{ width: 80 }} type="number" min={0} value={q.video.end} onChange={(e) => set('video', { ...q.video!, end: Number(e.target.value) })} />
              </label>
            </>
          )}
        </div>
      )}

      {q.type === 'scale' && (
        <div className="slider-edit">
          <label className="field">
            {t('edit.scaleSteps')}
            <select className="select" value={q.scale.steps} onChange={(e) => set('scale', { ...q.scale, steps: Number(e.target.value) })}>
              {[2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            {t('edit.minLabel')}
            <input className="input" maxLength={40} value={q.scale.minLabel} onChange={(e) => set('scale', { ...q.scale, minLabel: e.target.value })} />
          </label>
          <label className="field">
            {t('edit.maxLabel')}
            <input className="input" maxLength={40} value={q.scale.maxLabel} onChange={(e) => set('scale', { ...q.scale, maxLabel: e.target.value })} />
          </label>
        </div>
      )}

      {q.type === 'brainstorm' && (
        <label className="field-inline">
          💡 {t('edit.maxIdeas')}
          <select className="select" value={q.maxIdeas} onChange={(e) => set('maxIdeas', Number(e.target.value))}>
            {[1, 2, 3].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      )}

      {q.type === 'audio' && (
        <div className="stack left">
          <div className="row wrap">
            <input
              className="input grow"
              placeholder={`🎵 ${t('edit.audioUrl')}`}
              value={q.audio?.url ?? ''}
              onChange={(e) => set('audio', e.target.value.trim() ? { start: 0, end: 0, ...q.audio, url: e.target.value.trim() } : undefined)}
            />
            <label className="btn small">
              ⬆ {t('edit.upload')}
              <input type="file" accept="audio/*,.mp3,.ogg,.opus,.wav,.flac,.m4a,.webm" hidden onChange={(e) => e.target.files?.[0] && uploadAudio(e.target.files[0])} />
            </label>
          </div>
          {q.audio && (
            <div className="row wrap">
              <audio controls preload="none" src={mediaSrc(q.audio.url)} />
              <label className="field-inline">
                {t('edit.videoStart')}
                <input className="input" style={{ width: 80 }} type="number" min={0} value={q.audio.start} onChange={(e) => set('audio', { ...q.audio!, start: Number(e.target.value) })} />
              </label>
              <label className="field-inline">
                {t('edit.videoEnd')}
                <input className="input" style={{ width: 80 }} type="number" min={0} value={q.audio.end} onChange={(e) => set('audio', { ...q.audio!, end: Number(e.target.value) })} />
              </label>
            </div>
          )}
          <p className="muted small">{t('edit.audioHint')}</p>
        </div>
      )}

      {q.type === 'estimate' && (
        <div className="slider-edit">
          <label className="field">
            {t('edit.correctValue')}
            <input className="input" type="number" value={q.estimate.answer} onChange={(e) => set('estimate', { ...q.estimate, answer: Number(e.target.value) })} />
          </label>
          <label className="field">
            {t('edit.margin')}
            <input className="input" type="number" min={0} value={q.estimate.margin} onChange={(e) => set('estimate', { ...q.estimate, margin: Math.abs(Number(e.target.value)) })} />
          </label>
          <label className="field">
            {t('edit.unit')}
            <input className="input" maxLength={20} placeholder="m, km, €…" value={q.estimate.unit} onChange={(e) => set('estimate', { ...q.estimate, unit: e.target.value })} />
          </label>
          <p className="muted small">{t('edit.estimateHint')}</p>
        </div>
      )}

      {q.type === 'match' && (
        <div className="stack left">
          <p className="muted">{t('edit.matchHint')}</p>
          {q.choices.map((c, i) => (
            <div key={i} className="row match-edit">
              <input
                className="input grow"
                value={c.text}
                maxLength={120}
                placeholder={`${t('edit.left')} ${i + 1}`}
                onChange={(e) => set('choices', q.choices.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))}
              />
              <span className="pair-link" style={{ background: TILE_COLORS[i % TILE_COLORS.length] }}>
                ⟷
              </span>
              <input
                className="input grow"
                value={c.match ?? ''}
                maxLength={120}
                placeholder={`${t('edit.right')} ${i + 1}`}
                onChange={(e) => set('choices', q.choices.map((x, j) => (j === i ? { ...x, match: e.target.value } : x)))}
              />
              {q.choices.length > 2 && (
                <button className="btn small" onClick={() => set('choices', q.choices.filter((_, j) => j !== i))}>
                  ✖
                </button>
              )}
            </div>
          ))}
          {q.choices.length < MAX_CHOICES && (
            <button className="btn small" onClick={() => set('choices', [...q.choices, { text: '', match: '', correct: true }])}>
              ＋ {t('edit.addPair')}
            </button>
          )}
        </div>
      )}

      {q.type === 'groups' && (
        <div className="stack left">
          <p className="muted">{t('edit.groupsHint')}</p>
          <div className="row wrap">
            {q.groups.map((g, gi) => (
              <div key={gi} className="row group-name" style={{ borderColor: TILE_COLORS[gi] }}>
                <input
                  className="input"
                  value={g}
                  maxLength={40}
                  placeholder={`${t('edit.group')} ${gi + 1}`}
                  onChange={(e) => set('groups', q.groups.map((x, j) => (j === gi ? e.target.value : x)))}
                />
                {q.groups.length > 2 && (
                  <button
                    className="btn small"
                    onClick={() =>
                      onChange({
                        ...q,
                        groups: q.groups.filter((_, j) => j !== gi),
                        choices: q.choices.map((c) => ({ ...c, group: c.group === gi ? 0 : (c.group ?? 0) > gi ? (c.group ?? 0) - 1 : c.group })),
                      })
                    }
                  >
                    ✖
                  </button>
                )}
              </div>
            ))}
            {q.groups.length < 3 && (
              <button className="btn small" onClick={() => set('groups', [...q.groups, ''])}>
                ＋ {t('edit.addGroup')}
              </button>
            )}
          </div>
          {q.choices.map((c, i) => (
            <div key={i} className="row">
              <input
                className="input grow"
                value={c.text}
                maxLength={120}
                placeholder={`${t('edit.item')} ${i + 1}`}
                onChange={(e) => set('choices', q.choices.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))}
              />
              <select
                className="select"
                style={{ borderColor: TILE_COLORS[c.group ?? 0] }}
                value={c.group ?? 0}
                onChange={(e) => set('choices', q.choices.map((x, j) => (j === i ? { ...x, group: Number(e.target.value) } : x)))}
              >
                {q.groups.map((g, gi) => (
                  <option key={gi} value={gi}>
                    {g || `${t('edit.group')} ${gi + 1}`}
                  </option>
                ))}
              </select>
              {q.choices.length > 2 && (
                <button className="btn small" onClick={() => set('choices', q.choices.filter((_, j) => j !== i))}>
                  ✖
                </button>
              )}
            </div>
          ))}
          {q.choices.length < MAX_ITEMS && (
            <button className="btn small" onClick={() => set('choices', [...q.choices, { text: '', correct: true, group: 0 }])}>
              ＋ {t('edit.addItem')}
            </button>
          )}
        </div>
      )}

      {q.type === 'buzzer' && <p className="muted">{t('edit.buzzerHint')}</p>}

      {(q.type === 'quiz' || q.type === 'poll' || q.type === 'truefalse' || q.type === 'oddone' || q.type === 'audio') && (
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
                  title={t(q.type === 'oddone' ? 'edit.markOdd' : 'edit.markCorrect')}
                  onClick={() =>
                    set(
                      'choices',
                      q.choices.map((x, j) =>
                        q.type === 'truefalse' || q.type === 'oddone' ? { ...x, correct: j === i } : j === i ? { ...x, correct: !x.correct } : x,
                      ),
                    )
                  }
                >
                  {q.type === 'oddone' ? '🙃' : '✔'}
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

      {(q.type === 'typeanswer' || q.type === 'buzzer') && (
        <div className="stack left">
          <strong>{t(q.type === 'buzzer' ? 'edit.answerKey' : 'edit.accepted')}</strong>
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
