// 데스크톱 앱 창 안에서 열렸으면 preload가 window.grusoop을 넣어 준다 (브라우저로 열었으면 null)

// 앱 업데이트 상태 (app/desktop/updater.mjs)
export interface UpdateState {
  phase: 'off' | 'idle' | 'checking' | 'none' | 'available' | 'downloading' | 'ready' | 'error';
  current: string;
  version: string | null;
  notes: string;
  percent: number;
  error: string | null;
  // "끝나면 다시 시작"을 눌러 진행 중인 작업이 끝나기를 기다리는 중
  waiting: boolean;
  // AI가 지금 일하고 있는 작업
  work: { id: string; kind: 'debate' | 'review' | 'chat' | 'ideation'; title: string }[];
}

interface DesktopBridge {
  focus: () => void;
  setBadge?: (count: number) => void;
  pickFolder?: () => Promise<string | null>;
  // 끌어다 놓거나 고른 파일이 이 PC 어디에 있는지 (원본 옆에 복사본을 만들 때 쓴다)
  pathForFile?: (file: File) => string;
  // 만든 HTML을 PDF로 바꿔 저장 창으로 저장한다 (저장하면 경로, 취소하면 null)
  savePdf?: (html: string, fileName: string) => Promise<string | null>;
  update?: {
    state: () => Promise<UpdateState>;
    check: () => Promise<UpdateState>;
    download: () => Promise<UpdateState>;
    install: (when: 'now' | 'idle') => Promise<UpdateState>;
    cancelWait: () => Promise<void>;
    onChange: (fn: (state: UpdateState) => void) => () => void;
  };
}

export const desktop = (window as unknown as { grusoop?: DesktopBridge }).grusoop ?? null;
