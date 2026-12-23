import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/fredoka/400.css';
import '@fontsource/fredoka/600.css';
import '@fontsource/fredoka/700.css';
// For the Polish and Turkish letters that Fredoka doesn't have.
import '@fontsource/baloo-2/latin-400.css';
import '@fontsource/baloo-2/latin-600.css';
import '@fontsource/baloo-2/latin-700.css';
import '@fontsource/baloo-2/latin-ext-400.css';
import '@fontsource/baloo-2/latin-ext-600.css';
import '@fontsource/baloo-2/latin-ext-700.css';
import './styles.css';
import { App } from './App';
import { browserLang, loadLang, savedLang } from './i18n';

const wanted = savedLang() ?? browserLang();
const startLang = await loadLang(wanted).then(
  () => wanted,
  () => 'en' as const,
);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App startLang={startLang} />
  </StrictMode>,
);
