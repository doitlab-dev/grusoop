import { useRef, useState } from 'react';
import { AppProvider, useApp, usableAgents } from './state';
import { Home } from './pages/Home';
import { DebateSetup } from './pages/DebateSetup';
import { DebateRoom } from './pages/DebateRoom';
import { ReviewSetup } from './pages/ReviewSetup';
import { ReviewRoom } from './pages/ReviewRoom';
import { Chat } from './pages/Chat';
import { DropZone, NoticeStack, QuickJump } from './components/Global';
import { SettingsDialog } from './components/SettingsDialog';
import { Onboarding } from './components/Onboarding';
import { isPanelId } from './settings';

// 설정(#/settings/영역)은 보던 화면 위에 창으로 뜬다. 뒤에는 마지막으로 보던 화면을 그대로 둔다.
function Router() {
  const { route, go, settings, agents } = useApp();
  const lastPage = useRef<string[]>([]);
  const [later, setLater] = useState(false);
  const inSettings = route[0] === 'settings';
  // 처음 실행 안내: 마치지 않았거나 쓸 수 있는 AI가 없을 때. 설정 창이나 공유 링크 화면에서는 띄우지 않는다.
  const onboarding = Boolean(settings && agents) && (!settings?.onboarded || !usableAgents(agents).length) && !later && !inSettings;
  if (!inSettings) lastPage.current = route;
  const page = inSettings ? lastPage.current : route;
  return (
    <>
      <Page route={page} />
      {onboarding && <Onboarding onClose={() => setLater(true)} />}
      {inSettings && (
        <SettingsDialog
          panel={isPanelId(route[1]) ? route[1] : 'agents'}
          onSelectPanel={(p) => go(`settings/${p}`)}
          onClose={() => go(lastPage.current.join('/'))}
        />
      )}
    </>
  );
}

function Page({ route }: { route: string[] }) {
  const [section, id] = route;
  switch (section) {
    case 'debate':
      return id ? <DebateRoom key={id} id={id} /> : <DebateSetup />;
    case 'review':
      return id ? <ReviewRoom key={id} id={id} /> : <ReviewSetup />;
    case 'chat':
      return <Chat key={id ?? 'new'} id={id} />;
    default:
      return <Home />;
  }
}

export default function App() {
  return (
    <AppProvider>
      <Router />
      <QuickJump />
      <NoticeStack />
      <DropZone />
    </AppProvider>
  );
}
