import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Theme } from '@astryxdesign/core/theme';
import { InternationalizationProvider } from '@astryxdesign/core/i18n';
import koKR from '@astryxdesign/core/locales/ko-KR.json';
import { themes, defaultThemeSlug } from './astryx-themes';
import { useAppTheme } from './themes';
import App from './App';

function Themed() {
  const { mode } = useAppTheme();
  return (
    <Theme theme={themes[defaultThemeSlug]} mode={mode}>
      <App />
    </Theme>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <InternationalizationProvider locale="ko-KR" messages={{ 'ko-KR': koKR }}>
      <Themed />
    </InternationalizationProvider>
  </StrictMode>,
);
