import { useState } from 'react';
import { connect, emitAck } from '../api';
import { Logo, LangSwitch } from '../components';
import { useI18n } from '../i18n';
import { go } from '../App';

export function Home() {
  const { t } = useI18n();
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pin.length < 6) return;
    setBusy(true);
    const s = connect(false);
    const res = await emitAck<{ ok: boolean; error?: string }>(s, 'pin:check', { pin });
    s.disconnect();
    setBusy(false);
    if (res.ok) go(`/play?pin=${pin}`);
    else setError(res.error ?? 'error.noGame');
  };

  return (
    <div className="center-screen home">
      <div className="top-right">
        <LangSwitch />
      </div>
      <div className="hero pop-in">
        <Logo size={96} />
        <p className="tagline">{t('app.tagline')}</p>
      </div>
      <form className="card join-card pop-in delay-1" onSubmit={submit}>
        <input
          className={`big-input pin-input ${error ? 'shake' : ''}`}
          inputMode="numeric"
          autoComplete="off"
          placeholder={t('home.pinPlaceholder')}
          value={pin}
          maxLength={6}
          onChange={(e) => {
            setPin(e.target.value.replace(/\D/g, ''));
            setError('');
          }}
        />
        {error && <p className="error">{t(error)}</p>}
        <button className="btn btn-primary btn-big" disabled={busy || pin.length < 6}>
          {t('home.enter')}
        </button>
      </form>
      <a className="host-link" href="#/host">
        {t('home.host')} →
      </a>
    </div>
  );
}
