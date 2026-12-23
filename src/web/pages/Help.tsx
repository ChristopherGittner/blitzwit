import { useEffect, useState } from 'react';
import { isScored, LIVE_ONLY_TYPES, QUESTION_TYPES, type QuestionType } from '../../shared/types';
import { LangSwitch, Logo } from '../components';
import { Preview } from '../help/Preview';
import { HELP, type HelpTexts } from '../help/texts';
import { useI18n } from '../i18n';
import { TYPE_GROUPS, TYPE_ICONS } from '../questionTypes';

/** Keeps the old language on screen until the new one is here. */
function useHelpTexts() {
  const { lang } = useI18n();
  const [loaded, setLoaded] = useState<{ lang: string; texts: HelpTexts }>();
  useEffect(() => {
    let current = true;
    HELP[lang]()
      .catch(() => HELP.en())
      .then((m) => current && setLoaded({ lang, texts: m.default }))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [lang]);
  return loaded;
}

/** Public help: an overview of all question types, and one page per type. */
export function Help({ type }: { type?: string }) {
  const help = useHelpTexts();
  const known = QUESTION_TYPES.find((x) => x === type);
  useEffect(() => {
    // Braces matter: newer browsers return a promise here, which React would take for a cleanup function.
    window.scrollTo(0, 0);
  }, [known]);
  return (
    <div className="page help">
      <header className="page-head">
        <a href="#/host">
          <Logo size={40} />
        </a>
        <LangSwitch />
      </header>
      {help && (known ? <TypePage key={`${help.lang}-${known}`} type={known} help={help.texts} /> : <Overview help={help.texts} />)}
    </div>
  );
}

function Tags({ type }: { type: QuestionType }) {
  const { t } = useI18n();
  return (
    <span className="help-tags">
      <span className={`help-tag ${isScored(type) ? 'scored' : ''}`}>{t(isScored(type) ? 'help.withPoints' : 'help.noPoints')}</span>
      {LIVE_ONLY_TYPES.includes(type) && <span className="help-tag">{t('help.liveOnly')}</span>}
    </span>
  );
}

function Overview({ help }: { help: HelpTexts }) {
  const { t } = useI18n();
  return (
    <>
      <h1>{t('help.title')}</h1>
      <p className="help-lead">{t('help.intro')}</p>
      {TYPE_GROUPS.map(([label, types]) => (
        <section key={label}>
          <h2>{t(label)}</h2>
          <div className="help-grid">
            {types.map((type) => (
              <a key={type} className="card help-card" href={`#/help/${type}`}>
                <span className="help-icon">{TYPE_ICONS[type]}</span>
                <span>
                  <strong>{t(`qt.${type}`)}</strong>
                  <span className="help-short">{help.types[type].short}</span>
                </span>
              </a>
            ))}
          </div>
        </section>
      ))}
      <section>
        <h2>{t('help.howItRuns')}</h2>
        <ol className="help-flow">
          {help.steps.map(([title, text]) => (
            <li key={title} className="card">
              <strong>{title}</strong>
              <p>{text}</p>
            </li>
          ))}
        </ol>
      </section>
      <section>
        <h2>{t('help.forAll')}</h2>
        <dl className="card help-rules">
          {help.rules.map(([title, text]) => (
            <div key={title}>
              <dt>{title}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  );
}

function TypePage({ type, help }: { type: QuestionType; help: HelpTexts }) {
  const { t } = useI18n();
  const h = help.types[type];
  const at = QUESTION_TYPES.indexOf(type);
  const link = (other: QuestionType | undefined, text: (name: string) => string) =>
    other ? (
      <a className="btn" href={`#/help/${other}`}>
        {text(`${TYPE_ICONS[other]} ${t(`qt.${other}`)}`)}
      </a>
    ) : (
      <span />
    );
  return (
    <>
      <a className="help-back" href="#/help">
        ← {t('help.title')}
      </a>
      <div className="row wrap help-title">
        <h1>
          {TYPE_ICONS[type]} {t(`qt.${type}`)}
        </h1>
        <Tags type={type} />
      </div>
      <p className="help-lead">{h.short}</p>
      <Preview type={type} texts={help.samples} />
      <div className="help-facts">
        <section className="card">
          <h3>🖥️ {t('help.bigScreen')}</h3>
          <p>{h.screen}</p>
        </section>
        <section className="card">
          <h3>📱 {t('help.phone')}</h3>
          <p>{h.phone}</p>
        </section>
        <section className="card">
          <h3>📊 {t('help.results')}</h3>
          <p>{h.results}</p>
        </section>
        {h.points && (
          <section className="card">
            <h3>⭐ {t('edit.points')}</h3>
            <p>{h.points}</p>
          </section>
        )}
        <section className="card">
          <h3>✏️ {t('help.setup')}</h3>
          <ul>
            {h.setup.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </section>
        <section className="card help-tip">
          <h3>💡 {t('help.tip')}</h3>
          <p>{h.tip}</p>
        </section>
      </div>
      <nav className="row space wrap help-nav">
        {link(QUESTION_TYPES[at - 1], (n) => `← ${n}`)}
        {link(QUESTION_TYPES[at + 1], (n) => `${n} →`)}
      </nav>
    </>
  );
}
