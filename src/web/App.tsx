import { useEffect, useMemo, useState } from 'react';
import { detectLang, I18nContext, makeT, type Lang } from './i18n';
import { audio } from './audio';
import { Backdrop } from './components';
import { Home } from './pages/Home';
import { Play } from './pages/Play';
import { Library } from './pages/Library';
import { Editor } from './pages/Editor';
import { HostLive } from './pages/HostLive';
import { Challenges, Reports, ReportDetail } from './pages/Reports';
import { ChallengePlay } from './pages/Challenge';
import { RequireAdmin } from './pages/Login';

export function useRoute(): string[] {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const onHash = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return hash.replace(/^#\/?/, '').split('?')[0].split('/').filter(Boolean);
}

export const go = (path: string) => {
  window.location.hash = path;
};

export function queryParam(name: string): string | null {
  const q = window.location.hash.split('?')[1] ?? '';
  return new URLSearchParams(q).get(name);
}

export function App() {
  const [lang, setLangState] = useState<Lang>(detectLang);
  const route = useRoute();
  const ctx = useMemo(
    () => ({
      lang,
      setLang: (l: Lang) => {
        localStorage.setItem('bw.lang', l);
        setLangState(l);
      },
      t: makeT(lang),
    }),
    [lang],
  );
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  // Browsers only allow audio after a user gesture.
  useEffect(() => {
    const unlock = () => audio.unlock();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  let page;
  const [first, second] = route;
  switch (first) {
    case 'play':
      page = <Play />;
      break;
    case 'host':
      page = <RequireAdmin>{() => <Library />}</RequireAdmin>;
      break;
    case 'edit':
      page = <RequireAdmin>{() => <Editor id={second} />}</RequireAdmin>;
      break;
    case 'live':
      page = <RequireAdmin>{() => <HostLive pin={second} />}</RequireAdmin>;
      break;
    case 'c':
      page = <ChallengePlay id={second} />;
      break;
    case 'challenges':
      page = <RequireAdmin>{() => <Challenges />}</RequireAdmin>;
      break;
    case 'reports':
      page = <RequireAdmin>{() => (second ? <ReportDetail id={second} /> : <Reports />)}</RequireAdmin>;
      break;
    default:
      page = <Home />;
  }
  return (
    <I18nContext.Provider value={ctx}>
      <Backdrop />
      {page}
    </I18nContext.Provider>
  );
}
