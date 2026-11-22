// 링크로 공유한 기록 보기 화면의 시작점 (share/index.html). 앱과 달리 로컬 서버 없이 공유 서버에서 기록을 읽는다.
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Theme } from '@astryxdesign/core/theme';
import { InternationalizationProvider } from '@astryxdesign/core/i18n';
import koKR from '@astryxdesign/core/locales/ko-KR.json';
import { themes, defaultThemeSlug } from './astryx-themes';
import { SharedView } from './pages/SharedView';

// 주소 모양: /s/<토큰>
const token = window.location.pathname.match(/^\/s\/([A-Za-z0-9_-]+)\/?$/)?.[1] ?? null;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <InternationalizationProvider locale="ko-KR" messages={{ 'ko-KR': koKR }}>
      <Theme theme={themes[defaultThemeSlug]} mode="light">
        <SharedView token={token} />
      </Theme>
    </InternationalizationProvider>
  </StrictMode>,
);
