// 화면 전체가 함께 쓰는 상태: 앱 설정(메인 AI), 감지된 AI, 관점 목록, 모델 목록 캐시, 지난 기록, 화면 주소(#/...)
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, withToken, type Agent, type AppSettings, type HistoryEntry, type Model, type Notice, type Persona, type Role } from './api';
import { desktop } from './desktop';
import { readPref } from './prefs';

interface AppState {
  settings: AppSettings | null;
  saveSettings: (patch: Partial<AppSettings>) => Promise<void>;
  agents: Agent[] | null; // 메인 AI가 맨 앞
  refreshAgents: () => Promise<void>;
  personas: Persona[];
  setPersonas: (list: Persona[]) => Promise<void>;
  roles: Role[]; // 페르소나
  setRoles: (list: Role[]) => Promise<void>;
  models: (agentId: string) => Promise<Model[]>;
  resetModels: () => void; // CLI를 업데이트한 뒤 모델 목록을 다시 받게 한다
  history: HistoryEntry[];
  refreshHistory: () => void;
  route: string[];
  go: (path: string) => void;
  notices: Notice[];
  dismissNotice: (notice: Notice) => void;
}

const Ctx = createContext<AppState | null>(null);

export function useApp() {
  const v = useContext(Ctx);
  if (!v) throw new Error('AppProvider 밖에서 호출했습니다.');
  return v;
}

function parseHash() {
  return window.location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [detected, setDetected] = useState<Agent[] | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [personas, setPersonaState] = useState<Persona[]>([]);
  const [roles, setRoleState] = useState<Role[]>([]);
  const [route, setRoute] = useState(parseHash);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [modelCache, setModelCache] = useState(() => new Map<string, Promise<Model[]>>());
  const [notices, setNotices] = useState<Notice[]>([]);
  const routeRef = useRef(route);
  routeRef.current = route;

  // 토론·리뷰가 끝나 기록이 저장되면 방 화면이 다시 부른다
  const refreshHistory = useCallback(() => {
    api.history().then(setHistory).catch(() => setHistory([]));
  }, []);

  const refreshAgents = useCallback(async () => {
    setDetected(await api.agents());
  }, []);

  // 새 토론·리뷰·채팅은 첫 AI를 기본으로 고르므로, 메인 AI를 맨 앞에 둔다
  const mainId = settings?.mainAgent?.agentId;
  const agents = useMemo(() => {
    if (!detected || !mainId) return detected;
    return [...detected].sort((a, b) => Number(b.id === mainId) - Number(a.id === mainId));
  }, [detected, mainId]);

  const saveSettings = useCallback(async (patch: Partial<AppSettings>) => {
    setSettings(await api.saveSettings(patch));
  }, []);

  useEffect(() => {
    api.settings().then(setSettings).catch(() => setSettings({ onboarded: true, mainAgent: null, workspaceRoot: null, agentView: 'chat', agentViews: {}, terminalIdleMinutes: 30, cliUpdates: 'off' }));
    // 서버가 처음에 답하지 못해도 '불러오는 중'에 멈추지 않게 빈 목록으로 둔다
    refreshAgents().catch(() => setDetected((d) => d ?? []));
    api.personas().then(setPersonaState).catch(() => {});
    api.roles().then(setRoleState).catch(() => {});
    refreshHistory();
    // 토론·리뷰를 시작하면 방 화면으로 옮겨 가므로, 화면이 바뀔 때도 목록을 다시 읽는다
    const onHash = () => {
      setRoute(parseHash());
      refreshHistory();
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [refreshAgents, refreshHistory]);

  // 토론이 끝나거나 의견을 고를 차례가 되면 알린다. 창이 뒤에 있으면 데스크톱 알림, 앞에 있으면 화면 오른쪽 아래 알림.
  useEffect(() => {
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
    let unseen = 0;
    const source = new EventSource(withToken('/api/notices'));
    source.onmessage = (msg) => {
      const n = JSON.parse(msg.data) as Notice;
      const [section, id] = routeRef.current;
      const looking = document.hasFocus() && section === n.kind && id === n.id;
      if (looking) return;
      // 설정 > 알림·단축키에서 끈 알림은 띄우지 않는다
      if (readPref('inAppNotices')) {
        setNotices((list) => [...list.filter((x) => x.id !== n.id), n].slice(-3));
        setTimeout(() => setNotices((list) => list.filter((x) => x !== n)), 10000);
      }
      if (!document.hasFocus() && readPref('desktopNotices')) {
        desktop?.setBadge?.(++unseen);
        if ('Notification' in window && Notification.permission === 'granted') {
          const note = new Notification(n.title ? `Grusoop · ${n.title}` : 'Grusoop', { body: n.body, tag: n.id });
          note.onclick = () => {
            window.focus();
            desktop?.focus();
            window.location.hash = `${n.kind}/${n.id}`;
          };
        }
      }
    };
    const onFocus = () => {
      unseen = 0;
      desktop?.setBadge?.(0);
    };
    window.addEventListener('focus', onFocus);
    return () => {
      source.close();
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  const dismissNotice = useCallback((n: Notice) => setNotices((list) => list.filter((x) => x !== n)), []);

  const models = useCallback((agentId: string) => {
    let p = modelCache.get(agentId);
    if (!p) {
      p = api.models(agentId).catch(() => []);
      modelCache.set(agentId, p);
    }
    return p;
  }, [modelCache]);
  const resetModels = useCallback(() => setModelCache(new Map()), []);

  const setRoles = useCallback(async (list: Role[]) => {
    await api.saveRoles(list);
    setRoleState(list);
  }, []);

  const setPersonas = useCallback(async (list: Persona[]) => {
    await api.savePersonas(list);
    setPersonaState(list);
  }, []);

  const go = useCallback((path: string) => {
    window.location.hash = path;
  }, []);

  return (
    <Ctx.Provider value={{ settings, saveSettings, agents, refreshAgents, personas, setPersonas, roles, setRoles, models, resetModels, history, refreshHistory, route, go, notices, dismissNotice }}>
      {children}
    </Ctx.Provider>
  );
}

// 토론·리뷰에 쓸 수 있는 AI (설치됐고 실행 가능한 것)
export function usableAgents(agents: Agent[] | null) {
  return (agents ?? []).filter((a) => a.installed && a.runnable && a.status !== 'login');
}
