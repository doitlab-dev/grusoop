// 앱 안 터미널: 이 채팅의 작업 폴더에서 AI CLI를 대화형으로 띄운다 (xterm.js).
// 서버의 터미널은 화면을 떠나도 계속 돌고, 다시 오면 쌓인 출력부터 보여 준다.
import { useEffect, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { Token } from '@astryxdesign/core/Token';
import { Banner } from '@astryxdesign/core/Banner';
import { api, type Seat } from '../api';
import { AgentModelPicker } from './SeatPicker';

type State = { kind: 'starting' } | { kind: 'running' } | { kind: 'exited'; code: number; idle?: boolean } | { kind: 'error'; message: string };

export function TerminalView({
  chatId,
  seat,
  onSeatChange,
  onActivity,
}: {
  chatId: string;
  seat: Seat;
  onSeatChange: (seat: Seat) => void;
  onActivity?: () => void; // CLI가 무언가 출력할 때 (작업 폴더 파일 목록을 다시 읽는 데 쓴다)
}) {
  const box = useRef<HTMLDivElement>(null);
  const seatRef = useRef(seat);
  seatRef.current = seat;
  const activityRef = useRef(onActivity);
  activityRef.current = onActivity;
  const [restart, setRestart] = useState(0); // 늘리면 지금 터미널을 끝내고 새로 연다
  const [info, setInfo] = useState<{ termId: string; command: string } | null>(null);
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
      theme: { background: '#18181b', foreground: '#e4e4e7', cursor: '#e4e4e7', selectionBackground: '#3f3f46' },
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
        source = new EventSource(`/api/terms/${t.termId}/stream`);
        source.onmessage = (msg) => {
          const e = JSON.parse(msg.data) as { type: 'data'; data: string } | { type: 'exit'; code: number; idle?: boolean };
          if (e.type === 'data') {
            xterm.write(e.data);
            activityRef.current?.();
          } else setState({ kind: 'exited', code: e.code, idle: e.idle });
        };
        source.onerror = () => source?.close();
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

  return (
    <VStack gap={2}>
      <HStack gap={2} align="center" wrap="wrap">
        <div style={{ flex: '1 1 320px', minWidth: 0 }}>
          <AgentModelPicker seat={seat} onChange={onSeatChange} labelPrefix="터미널" withPersona={false} />
        </div>
        <Button label={running ? '이 AI로 새로 열기' : '다시 열기'} variant={running ? 'secondary' : 'primary'} size="sm" onClick={() => setRestart((n) => n + 1)} />
        {state.kind === 'running' && info && (
          <Button
            label="터미널 끝내기"
            variant="ghost"
            size="sm"
            clickAction={async () => {
              await api.killTerm(info.termId);
            }}
          />
        )}
      </HStack>
      <HStack gap={1.5} align="center" wrap="wrap">
        <Token
          label={
            state.kind === 'running'
              ? '실행 중'
              : state.kind === 'starting'
                ? '여는 중'
                : state.kind === 'exited'
                  ? state.idle
                    ? '오래 쓰지 않아 끝남'
                    : `끝남 · 코드 ${state.code}`
                  : '열지 못함'
          }
          size="sm"
          color={state.kind === 'running' ? 'green' : state.kind === 'error' ? 'red' : 'default'}
        />
        {info && (
          <Text type="supporting" color="secondary" maxLines={1} hasTruncateTooltip style={{ minWidth: 0, flex: '1 1 auto' }}>
            <span className="mono">$ {info.command}</span>
          </Text>
        )}
      </HStack>
      {state.kind === 'error' && <Banner status="error" title="터미널을 열지 못했습니다" description={state.message} />}
      <div ref={box} className="app-terminal" />
      <Text type="supporting" color="secondary">
        Claude·Codex는 채팅과 같은 CLI 세션을 이어 가고, 파일 수정은 작업 폴더 안으로 제한합니다. 그 밖의 명령은 CLI가 터미널에서 먼저 묻습니다. 터미널에서 CLI가 실행 중일 때는 채팅으로 보낼 수 없습니다.
      </Text>
    </VStack>
  );
}
