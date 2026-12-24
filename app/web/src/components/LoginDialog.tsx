// AI 로그인: 그 CLI의 로그인 명령을 앱 안 작은 터미널에서 돌린다. 보통은 브라우저가 열려 거기서 끝나고,
// 브라우저가 안 열리거나 코드를 붙여 넣으라고 하면 이 창에서 이어 간다. 비밀번호는 앱을 거치지 않는다.
import { useEffect, useId, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { Dialog } from '@astryxdesign/core/Dialog';
import { HStack } from '@astryxdesign/core/HStack';
import { VStack } from '@astryxdesign/core/VStack';
import { Heading, Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Banner } from '@astryxdesign/core/Banner';
import { api, withToken, type Agent } from '../api';
import { useApp } from '../state';
import { onThemeChange, termTheme } from '../themes';

type State = 'running' | 'checking' | 'done' | 'failed';

// 터미널 출력에서 로그인 주소를 찾는다 (색 코드와 링크 표시를 걷어내고, 뒤에 공백이 와서 다 나온 주소만)
function loginUrl(raw: string) {
  // eslint-disable-next-line no-control-regex
  const text = raw.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, ' ').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');
  return text.match(/https:\/\/[^\s"'<>]+(?=\s)/)?.[0] ?? null;
}

export function LoginDialog({ agent, onClose }: { agent: Agent; onClose: () => void }) {
  const { refreshAgents, resetModels } = useApp();
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);
  const termId = useRef<string | null>(null);
  const [run, setRun] = useState(0); // 늘리면 처음부터 다시
  const [state, setState] = useState<State>('running');
  const [error, setError] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [code, setCode] = useState('');

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const xterm = new Terminal({ fontFamily: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace", fontSize: 12, lineHeight: 1.2, cursorBlink: true, minimumContrastRatio: 4.5, theme: termTheme() });
    const offTheme = onThemeChange(() => (xterm.options.theme = termTheme()));
    const fit = new FitAddon();
    xterm.loadAddon(fit);
    xterm.open(el);
    fit.fit();
    let alive = true;
    let source: EventSource | null = null;
    let raw = '';
    let queue: Promise<unknown> = Promise.resolve();
    const input = xterm.onData((data) => {
      const id = termId.current;
      if (id) queue = queue.then(() => api.termInput(id, data)).catch(() => {});
    });
    setState('running');
    setError(null);
    setUrl(null);
    const fail = (message: string) => {
      setError(message);
      setState('failed');
    };
    const finish = async (exit: number) => {
      termId.current = null;
      if (exit !== 0) return fail('로그인이 끝나지 않았습니다. 위에 나온 내용을 확인하고 다시 시도하세요.');
      setState('checking');
      const list = await api.agents().catch(() => null);
      await refreshAgents().catch(() => {});
      resetModels();
      if (!alive) return;
      if (list?.find((a) => a.id === agent.id)?.status === 'login') fail('아직 로그인되지 않은 것으로 나옵니다. 다시 시도하세요.');
      else setState('done');
    };
    (async () => {
      try {
        const t = await api.login(agent.id, xterm.cols, xterm.rows);
        // 여는 사이에 창을 닫았으면 바로 끝낸다
        if (!alive) return void api.killTerm(t.termId).catch(() => {});
        termId.current = t.termId;
        source = new EventSource(withToken(`/api/terms/${t.termId}/stream`));
        source.onmessage = (msg) => {
          const e = JSON.parse(msg.data) as { type: 'data'; data: string } | { type: 'exit'; code: number };
          if (e.type === 'data') {
            xterm.write(e.data);
            raw = (raw + e.data).slice(-20000);
            setUrl((u) => u ?? loginUrl(raw));
          } else {
            source?.close();
            void finish(e.code);
          }
        };
        source.onerror = () => {
          source?.close();
          if (alive && termId.current) fail('로그인 창 연결이 끊겼습니다. 다시 시도하세요.');
        };
        xterm.focus();
      } catch (e) {
        if (alive) fail(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      alive = false;
      input.dispose();
      source?.close();
      if (termId.current) api.killTerm(termId.current).catch(() => {});
      termId.current = null;
      offTheme();
      xterm.dispose();
    };
  }, [agent.id, run, refreshAgents, resetModels]);

  const send = async () => {
    const id = termId.current;
    if (!id || !code.trim()) return;
    await api.termInput(id, code.trim());
    await api.termInput(id, '\r');
    setCode('');
  };

  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} purpose="form" width={620} aria-labelledby={titleId}>
      <VStack gap={4}>
        <VStack gap={1}>
          <Heading level={3} id={titleId}>
            {agent.name} 로그인
          </Heading>
          <Text color="secondary">브라우저가 열리면 거기서 로그인하세요. 코드를 붙여 넣으라고 나오면 아래 칸에 넣으면 됩니다. 비밀번호는 Grusoop을 거치지 않습니다.</Text>
        </VStack>
        <div ref={box} className="login-terminal" />
        {state === 'done' && <Banner status="success" title={`${agent.name}에 로그인했습니다`} />}
        {state === 'failed' && error && <Banner status="error" title={error} />}
        {state === 'running' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send().catch(() => {});
            }}
          >
            <HStack gap={2} align="center">
              <TextInput label="로그인 코드" isLabelHidden size="sm" width="100%" value={code} onChange={setCode} placeholder="코드가 나왔을 때만 붙여 넣으세요" />
              <span style={{ flexShrink: 0 }}>
                <Button label="보내기" variant="secondary" size="sm" type="submit" isDisabled={!code.trim()} />
              </span>
            </HStack>
          </form>
        )}
        <HStack gap={2} align="center">
          {state === 'running' && url && <Button label="로그인 페이지 열기" variant="ghost" size="sm" onClick={() => window.open(url, '_blank', 'noopener')} />}
          <span style={{ flexGrow: 1 }} />
          {state === 'failed' && <Button label="다시 시도" variant="primary" size="sm" onClick={() => setRun((n) => n + 1)} />}
          <Button label={state === 'done' ? '완료' : '닫기'} variant={state === 'done' ? 'primary' : 'ghost'} size="sm" onClick={onClose} />
        </HStack>
      </VStack>
    </Dialog>
  );
}
