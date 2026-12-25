import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import type { Question, ThemeId } from '../../shared/types';
import { ToolIcon } from '../components';
import { draftSample } from '../help/draft';
import { QuestionPreview } from '../help/Preview';
import { useI18n } from '../i18n';
import { mediaSrc } from '../local';

const KEY = 'bw.preview';

/** Whether the preview is shown, remembered on this device. */
export function usePreviewOpen(): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(() => localStorage.getItem(KEY) !== 'off');
  return [
    open,
    (next) => {
      localStorage.setItem(KEY, next ? 'on' : 'off');
      setOpen(next);
    },
  ];
}

/** The question being edited, on the big screen and on a player's phone. */
export function EditorPreview({ question, theme, number, count }: { question: Question; theme: ThemeId; number: number; count: number }) {
  const { t } = useI18n();
  const [big, setBig] = useState(false);
  // Typing comes first, the preview follows.
  const q = useDeferredValue(question);
  const sample = useMemo(() => {
    const s = draftSample(q, t);
    return { ...s, q: { ...s.q, choices: s.q.choices.map((c) => ({ ...c, image: mediaSrc(c.image) })) } };
  }, [q, t]);

  useEffect(() => {
    if (!big) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setBig(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [big]);

  return (
    <aside
      className={`editor-preview ${big ? 'preview-big' : ''}`}
      role={big ? 'dialog' : undefined}
      aria-modal={big || undefined}
      aria-label={t('edit.preview')}
      onClick={(e) => e.target === e.currentTarget && setBig(false)}
    >
      <div className="preview-box">
        <QuestionPreview
          sample={sample}
          theme={theme}
          number={number}
          count={count}
          tools={
            <button type="button" className="btn small preview-size" onClick={() => setBig(!big)}>
              {big ? '✖' : <ToolIcon name="enlarge" />} {t(big ? 'common.close' : 'edit.previewBig')}
            </button>
          }
        />
        {q.type !== 'slide' && <p className="help-try">👆 {t('edit.previewHint')}</p>}
      </div>
    </aside>
  );
}
