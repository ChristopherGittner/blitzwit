import { useEffect, useState, type ReactNode } from 'react';
import { adminKey, api } from '../api';
import { Logo, LangSwitch } from '../components';
import { useI18n } from '../i18n';

type State = 'checking' | 'ok' | 'login';

export function RequireAdmin({ children }: { children: () => ReactNode }) {
  const [state, setState] = useState<State>('checking');
  const [pw, setPw] = useState('');
  const [error, setError] = useState(false);
  const { t } = useI18n();

  useEffect(() => {
    api
      .config()
      .then(async (cfg) => {
        if (!cfg.requiresAuth) return setState('ok');
        try {
          await api.login(adminKey.get());
          setState('ok');
        } catch {
          setState('login');
        }
      })
      .catch(() => setState('login'));
  }, []);

  if (state === 'checking') return <div className="center-screen">{t('common.loading')}</div>;
  if (state === 'ok') return <>{children()}</>;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.login(pw);
      adminKey.set(pw);
      setState('ok');
    } catch {
      setError(true);
    }
  };

  return (
    <div className="center-screen">
      <div className="top-right">
        <LangSwitch />
      </div>
      <Logo size={72} />
      <form className="card join-card pop-in" onSubmit={submit}>
        <h2>{t('login.title')}</h2>
        <input
          className={`big-input ${error ? 'shake' : ''}`}
          type="password"
          autoFocus
          placeholder={t('login.password')}
          value={pw}
          onChange={(e) => {
            setPw(e.target.value);
            setError(false);
          }}
        />
        {error && <p className="error">{t('login.wrong')}</p>}
        <button className="btn btn-primary btn-big">{t('login.submit')}</button>
      </form>
    </div>
  );
}
