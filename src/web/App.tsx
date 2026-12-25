import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { browserLang, I18nContext, loadLang, makeT, savedLang, saveLang, type Lang } from './i18n';
import { countVisit } from './api';
import { audio } from './audio';
import { Backdrop } from './components';
import { Home } from './pages/Home';
import { Play } from './pages/Play';
import { Library } from './pages/Library';
import { Editor } from './pages/Editor';
import { HostLive } from './pages/HostLive';
import { Challenges, Reports, ReportDetail } from './pages/Reports';
import { ChallengePlay } from './pages/Challenge';
import { AuthLanding, RequireUser } from './pages/Login';
import { Settings } from './pages/Settings';
import { Stats } from './pages/Stats';
import { Account } from './pages/Account';
import { Users } from './pages/Users';
import { Bank } from './pages/Bank';
import { Help } from './pages/Help';
import { LegalFooter, LegalView } from './pages/Legal';
import { LeaveReminder } from './pages/Local';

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

/** startLang has to be loaded already. */
export function App({ startLang }: { startLang: Lang }) {
  const [lang, setLangState] = useState(startLang);
  const [choice, setChoice] = useState(savedLang);
  const wanted = useRef(startLang);
  const show = useCallback(async (l: Lang) => {
    wanted.current = l;
    // Without the texts (offline, server just updated) the screen stays in its language.
    await loadLang(l).then(
      () => wanted.current === l && setLangState(l),
      () => undefined,
    );
  }, []);
  const route = useRoute();
  const ctx = useMemo(
    () => ({
      lang,
      choice,
      setLang: (l: Lang | null) => {
        saveLang(l);
        setChoice(l);
        void show(l ?? browserLang());
      },
      t: makeT(lang),
    }),
    [lang, choice, show],
  );
  useEffect(() => {
    // Follow the browser while nothing was picked.
    const onChange = () => {
      if (!savedLang()) void show(browserLang());
    };
    window.addEventListener('languagechange', onChange);
    return () => window.removeEventListener('languagechange', onChange);
  }, [show]);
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

  const [first, second] = route;
  useEffect(() => {
    if (first !== 'tv') void countVisit(lang, first === undefined ? 'start' : first === 'help' ? 'help' : undefined);
  }, [first, second]);

  let page;
  switch (first) {
    case 'play':
      page = <Play />;
      break;
    case 'host':
      page = <RequireUser key="host">{() => <Library />}</RequireUser>;
      break;
    case 'login':
      page = (
        <RequireUser key="login" login>
          {() => <Library />}
        </RequireUser>
      );
      break;
    case 'edit':
      page = <RequireUser>{() => <Editor id={second} />}</RequireUser>;
      break;
    case 'live':
      page = <RequireUser>{() => <HostLive pin={second} />}</RequireUser>;
      break;
    case 'bank':
      page = <RequireUser>{() => <Bank />}</RequireUser>;
      break;
    case 'tv':
      page = <HostLive pin={second} tv={queryParam('k') ?? ''} />;
      break;
    case 'c':
      page = <ChallengePlay id={second} />;
      break;
    case 'challenges':
      page = <RequireUser>{() => <Challenges />}</RequireUser>;
      break;
    case 'reports':
      page = <RequireUser>{() => (second ? <ReportDetail id={second} /> : <Reports />)}</RequireUser>;
      break;
    case 'account':
      page = <RequireUser>{(user) => (user.local ? <Library /> : <Account />)}</RequireUser>;
      break;
    case 'verify':
    case 'reset':
    case 'sso':
      page = <AuthLanding key={first} kind={first} />;
      break;
    case 'legal':
      page = <LegalView page={second ?? ''} />;
      break;
    case 'help':
      page = <Help type={second} />;
      break;
    case 'settings':
      page = <RequireUser admin>{() => <Settings />}</RequireUser>;
      break;
    case 'stats':
      page = <RequireUser admin>{() => <Stats />}</RequireUser>;
      break;
    case 'users':
      page = <RequireUser admin>{() => <Users />}</RequireUser>;
      break;
    default:
      page = <Home />;
  }
  return (
    <I18nContext.Provider value={ctx}>
      <Backdrop />
      {/* Game screens show the legal links themselves, only where there's room (join, lobby, podium). */}
      {['live', 'tv', 'play', 'c'].includes(first ?? '') ? (
        page
      ) : (
        <div className="screen">
          {page}
          <LegalFooter />
        </div>
      )}
      {/* Never for players or on the TV screen. */}
      {!['tv', 'play', 'c'].includes(first ?? '') && <LeaveReminder />}
    </I18nContext.Provider>
  );
}
