// 앱 안 터미널: 이 채팅의 작업 폴더에서 AI CLI를 대화형으로 띄운다 (xterm.js).
// 서버의 터미널은 화면을 떠나도 계속 돌고, 다시 오면 쌓인 출력부터 보여 준다.
import { useEffect, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import type { ReactNode } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { api, modelLabel, withToken, type Seat } from '../api';

type State = { kind: 'starting' } | { kind: 'running' } | { kind: 'exited'; code: number; idle?: boolean } | { kind: 'error'; message: string };

// 작업실 화면 틀에 녹아들게 밝은 바탕을 쓴다. 어두운 바탕을 가정한 CLI의 흰·노란 글자는 읽히는 진한 색으로 바꾼다.
const LIGHT_THEME = {
  background: '#ffffff',
  foreground: '#27272a',
  cursor: '#18181b',
  cursorAccent: '#ffffff',
  selectionBackground: '#dbeafe',
  black: '#18181b',
  red: '#b91c1c',
  green: '#15803d',
  yellow: '#a16207',
  blue: '#1d4ed8',
  magenta: '#a21caf',
  cyan: '#0e7490',
  white: '#52525b',
  brightBlack: '#71717a',
  brightRed: '#dc2626',
  brightGreen: '#16a34a',
  brightYellow: '#b45309',
  brightBlue: '#2563eb',
  brightMagenta: '#c026d3',
  brightCyan: '#0891b2',
  brightWhite: '#3f3f46',
};

export function TerminalView({
  chatId,
  seat,
  onActivity,
  status,
}: {
  chatId: string;
  seat: Seat;
  onActivity?: () => void; // CLI가 무언가 출력할 때 (작업 폴더 파일 목록을 다시 읽는 데 쓴다)
  status?: ReactNode; // 아래 상태 줄에 함께 보일 것 (작업 폴더 등)
}) {
  const box = useRef<HTMLDivElement>(null);
  const seatRef = useRef(seat);
  seatRef.current = seat;
  const activityRef = useRef(onActivity);
  activityRef.current = onActivity;
  const [restart, setRestart] = useState(0); // 늘리면 지금 터미널을 끝내고 새로 연다
  const [info, setInfo] = useState<{ termId: string; command: string; sandboxed?: boolean } | null>(null);
  const [state, setState] = useState<State>({ kind: 'starting' });

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const xterm = new Terminal({
      fontFamily: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
      fontSize: 13,
      lineHeight: 1.2,
      cursorBlink: true,
      scrollback: 5000,
      theme: LIGHT_THEME,
    });
    const fit = new FitAddon();
    xterm.loadAddon(fit);
    xterm.open(el);
    fit.fit();

    let termId: string | null = null;
    let source: EventSource | null = null;
    let alive = true;
    // 키 입력은 순서대로 보낸다
    let queue: Promise<unknown> = Promise.resolve();
    const input = xterm.onData((data) => {
      if (!termId) return;
      const id = termId;
      queue = queue.then(() => api.termInput(id, data)).catch(() => {});
    });

    setState({ kind: 'starting' });
    (async () => {
      try {
        // 처음 열 때는 돌고 있는 터미널에 다시 붙고, '새로 열기'면 새로 연다
        const existing = restart === 0 ? (await api.chatTerm(chatId)).term : null;
        const t = existing ?? (await api.openTerm(chatId, seatRef.current, xterm.cols, xterm.rows));
        if (!alive) return;
        termId = t.termId;
        setInfo(t);
        setState({ kind: 'running' });
        if (existing) api.termResize(t.termId, xterm.cols, xterm.rows).catch(() => {});
        source = new EventSource(withToken(`/api/terms/${t.termId}/stream`));
        source.onmessage = (msg) => {
          const e = JSON.parse(msg.data) as { type: 'data'; data: string } | { type: 'exit'; code: number; idle?: boolean };
          if (e.type === 'data') {
            xterm.write(e.data);
            activityRef.current?.();
          } else setState({ kind: 'exited', code: e.code, idle: e.idle });
        };
        source.onerror = () => {
          source?.close();
          // 이미 끝난 터미널이면 그대로 두고, 실행 중에 끊겼으면 끊겼다고 보여 준다 ('새로 열기'로 다시 붙는다)
          if (alive) setState((st) => (st.kind === 'running' ? { kind: 'error', message: '터미널 연결이 끊겼습니다. 새로 열어 주세요.' } : st));
        };
        xterm.focus();
      } catch (err) {
        if (alive) setState({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
      }
    })();

    const resize = new ResizeObserver(() => {
      try {
        fit.fit();
      } catch {
        return;
      }
      if (termId) api.termResize(termId, xterm.cols, xterm.rows).catch(() => {});
    });
    resize.observe(el);

    return () => {
      alive = false;
      resize.disconnect();
      input.dispose();
      source?.close();
      xterm.dispose();
    };
  }, [chatId, restart]);

  const running = state.kind === 'running' || state.kind === 'starting';
  // 그루숲이 권한을 제한해 여는 AI는 Claude·Codex뿐이다. 다시 붙은 터미널은 실행 명령으로 판단한다.
  const sandboxed = info ? (info.sandboxed ?? /^(claude|codex)(\s|$)/.test(info.command)) : ['claude', 'codex'].includes(seat.agentId);
  const stateText =
    state.kind === 'running'
      ? '실행 중'
      : state.kind === 'starting'
        ? '여는 중'
        : state.kind === 'exited'
          ? state.idle
            ? '오래 쓰지 않아 끝남'
            : '끝남'
          : '열지 못함';

  return (
    <div className="ws-term">
      {state.kind === 'error' && <Banner status="error" title="터미널을 열지 못했습니다" description={state.message} />}
      {!sandboxed && <Banner status="warning" title="이 AI는 그루숲이 권한을 제한하지 않은 기본 설정으로 실행됩니다. 작업 폴더 밖 파일도 바꿀 수 있습니다." />}
      <div ref={box} className="app-terminal" />
      <div className="ws-status">
        <span className={`ws-dot ${state.kind}`} aria-hidden="true" />
        <span>{stateText}</span>
        <span>{seat.label}{seat.model ? ` · ${modelLabel(seat.model)}` : ''}</span>
        {status}
        <span className="ws-grow" />
        <button type="button" className="ws-link" onClick={() => setRestart((n) => n + 1)} title={info?.command ? `$ ${info.command}` : undefined}>
          {running ? '이 AI로 새로 열기' : '다시 열기'}
        </button>
        {state.kind === 'running' && info && (
          <button type="button" className="ws-link" onClick={() => api.killTerm(info.termId).catch(() => {})}>
            끝내기
          </button>
        )}
      </div>
    </div>
  );
}
