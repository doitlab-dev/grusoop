// CLI 채팅: 이 PC에 설치된 AI CLI를 실행해 채팅 화면으로 대화한다. 주소에 id가 없으면 새 채팅이다.
// 답은 CLI가 쓰는 대로 실시간으로 보이고, 실행한 명령과 진행 단계는 터미널 모양의 실행 기록으로 보여 준다.
// 쓰기 모드를 지원하는 AI는 작업 폴더 안에서 기획 문서를 만들고 고친다. 만든 파일은 오른쪽 작업 폴더 칸에 보인다.
// 대화 중에 AI를 바꾸면 다음 메시지부터 바뀐 AI가 앞선 대화를 이어받아 답한다.
// 위쪽 탭으로 같은 작업 폴더를 앱 안 터미널(각 AI의 CLI 화면 그대로)로 열 수 있다. 새 채팅은 설정의 '에이전트 열기 방식'으로 시작한다.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { TextArea } from '@astryxdesign/core/TextArea';
import { Banner } from '@astryxdesign/core/Banner';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Token } from '@astryxdesign/core/Token';
import { IconButton } from '@astryxdesign/core/IconButton';
import { ChatBubbleOvalLeftEllipsisIcon, CommandLineIcon, PaperClipIcon, StopIcon, XMarkIcon } from '@heroicons/react/24/outline';
import {
  api,
  chooseFolder,
  IMAGE_ACCEPT,
  imageUrl,
  isImageFile,
  subscribe,
  toUploads,
  type AgentView,
  type ChatMessage,
  type CliEvent,
  type CliLive,
  type CliRun,
  type Seat,
  viewFor,
} from '../api';
import { useApp, usableAgents } from '../state';
import { Shell } from '../components/Shell';
import { AgentIcon } from '../components/AgentIcon';
import { AgentModelPicker } from '../components/SeatPicker';
import { WorkFolder } from '../components/WorkFolder';
import { TerminalView } from '../components/TerminalView';
import { useDroppedFiles } from '../drop';

type ChatEvent =
  | { type: 'message'; message: ChatMessage }
  | { type: 'thinking'; seat: Seat; writing?: boolean }
  | { type: 'live'; live: CliLive }
  | { type: 'live-event'; event: CliEvent }
  | { type: 'renamed'; title: string };

function applyLive(live: CliLive, e: CliEvent): CliLive {
  switch (e.type) {
    case 'start':
      return { ...live, command: e.command };
    case 'delta':
      return { ...live, text: live.text + e.text };
    case 'replace':
      return { ...live, text: e.text };
    case 'thought':
      return { ...live, thought: live.thought + e.text };
    case 'step':
      return {
        ...live,
        steps: [...live.steps, { kind: e.kind, text: e.text }],
      };
  }
}

const MAX_IMAGES = 6;

export function Chat({ id }: { id?: string }) {
  const { agents, go, refreshHistory, settings } = useApp();
  const usable = usableAgents(agents);
  const [title, setTitle] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [live, setLive] = useState<CliLive | null>(null); // 답을 쓰는 중인 CLI의 출력
  const [stale, setStale] = useState(false); // 답을 기다리던 중에 앱이 꺼진 채팅
  const [seat, setSeat] = useState<Seat | null>(null);
  const [text, setText] = useState('');
  const [images, setImages] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [workspace, setWorkspace] = useState<string | null>(null); // 이 채팅의 작업 폴더 (새 채팅이면 고른 폴더, 없으면 자동)
  const [filesKey, setFilesKey] = useState(0); // 바뀌면 작업 폴더 파일 목록을 다시 읽는다
  const [picked, setPicked] = useState<AgentView | null>(null); // 탭에서 고른 방식 (없으면 채팅의 처음 방식이나 설정)
  const [chatMode, setChatMode] = useState<AgentView>('chat');
  const filesTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const endRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!id) return;
    api
      .chat(id)
      .then((info) => {
        setTitle(info.title);
        setSeat((s) => s ?? info.seat);
        setWorkspace(info.workspace);
        setChatMode(info.mode ?? 'chat');
        const last = info.messages[info.messages.length - 1];
        setStale(info.status === 'idle' && last?.role === 'user');
      })
      .catch(() => setMissing(true));
    return subscribe<ChatEvent>(
      `/api/chats/${id}/stream`,
      (e) => {
        if (e.type === 'message') {
          setMessages((list) => [...list, e.message]);
          if (e.message.role !== 'user') {
            setLive(null);
            refreshHistory();
            setFilesKey((k) => k + 1);
          }
        } else if (e.type === 'thinking') {
          setLive({
            seat: e.seat,
            command: '',
            text: '',
            thought: '',
            steps: [],
            writing: e.writing,
          });
          setStale(false);
        } else if (e.type === 'live') setLive(e.live);
        else if (e.type === 'live-event') {
          setLive((l) => l && applyLive(l, e.event));
          // 파일 도구를 쓰면 목록을 다시 읽는다 (CLI가 실제로 파일을 쓸 때까지 조금 기다린다)
          if (e.event.type === 'step' && e.event.kind === 'tool') setTimeout(() => setFilesKey((k) => k + 1), 1500);
        } else if (e.type === 'renamed') setTitle(e.title);
      },
      () => setMissing(true),
    );
  }, [id, refreshHistory]);

  // 새 채팅은 첫 AI(메인 AI)로 시작한다
  useEffect(() => {
    if (!id && !seat && usable.length)
      setSeat({
        agentId: usable[0].id,
        model: '',
        label: usable[0].name,
        persona: null,
      });
  }, [id, seat, usable.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const replying = Boolean(live);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, replying]);

  // 답이 길어지는 동안 화면 아래를 보고 있으면 따라 내려간다 (위로 올려 읽는 중이면 그대로 둔다)
  const liveSize = (live?.text.length ?? 0) + (live?.steps.length ?? 0);
  useEffect(() => {
    const end = endRef.current;
    if (end && end.getBoundingClientRect().top < window.innerHeight + 160) end.scrollIntoView({ block: 'end' });
  }, [liveSize]);

  useDroppedFiles((dropped) => {
    const imgs = dropped.filter(isImageFile);
    if (imgs.length) setImages((list) => [...list, ...imgs].slice(0, MAX_IMAGES));
  });

  const previews = useMemo(() => images.map((f) => URL.createObjectURL(f)), [images]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);

  const busy = sending || Boolean(live);
  const writable = Boolean(seat && agents?.find((a) => a.id === seat.agentId)?.writable);

  async function pickFolder() {
    setError(null);
    try {
      const folder = await chooseFolder('이 채팅의 작업 폴더를 고르세요');
      if (folder) setWorkspace(folder);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  const workspaceRoot = settings?.workspaceRoot ?? settings?.workspaceDefault ?? '';
  // 지금 보여 줄 방식: 탭에서 고른 것 > 이 채팅을 처음 연 방식 > 새 채팅이면 설정에서 이 AI에 정한 방식
  const view: AgentView = picked ?? (id ? chatMode : seat ? viewFor(settings, seat.agentId) : 'chat');

  // 터미널 출력이 잠시 멈추면 작업 폴더 파일 목록을 다시 읽는다
  function terminalActivity() {
    clearTimeout(filesTimer.current);
    filesTimer.current = setTimeout(() => setFilesKey((k) => k + 1), 1500);
  }

  async function startTerminal() {
    if (!seat) return;
    setError(null);
    try {
      const r = await api.startChat({ seat, mode: 'terminal', workspace: workspace ?? undefined });
      go(`chat/${r.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  const blind = seat && images.length > 0 && agents?.find((a) => a.id === seat.agentId)?.images === false;

  async function sendMessage() {
    if (!seat || !text.trim() || busy) return;
    setError(null);
    setSending(true);
    try {
      const uploads = await toUploads(images);
      if (id) {
        await api.sendChat(id, { text, images: uploads, seat });
      } else {
        const r = await api.startChat({
          seat,
          text,
          images: uploads,
          workspace: workspace ?? undefined,
        });
        go(`chat/${r.id}`);
      }
      setText('');
      setImages([]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  }

  // Enter로 보내고 Shift+Enter로 줄을 바꾼다. 한글 조합 중의 Enter는 글자를 확정하는 것이라 보내지 않는다.
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    sendMessage();
  }

  if (missing) {
    return (
      <Shell title="CLI 채팅">
        <Banner status="error" title="채팅을 찾을 수 없습니다" description="지워졌거나 다른 PC에서 만든 채팅입니다." />
      </Shell>
    );
  }

  return (
    <Shell title="CLI 채팅" crumb={id ? title : undefined} wide={Boolean(id && workspace)}>
      <div className={id && workspace ? 'chat-layout' : undefined}>
        <VStack gap={4}>
          <div className="view-tabs" role="tablist" aria-label="에이전트 열기 방식">
            {(
              [
                ['chat', '채팅', ChatBubbleOvalLeftEllipsisIcon],
                ['terminal', '터미널', CommandLineIcon],
              ] as const
            ).map(([v, label, Icon]) => (
              <button key={v} type="button" role="tab" aria-selected={view === v} className="view-tab" onClick={() => setPicked(v)}>
                <Icon width={16} height={16} aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>

          {view === 'terminal' && id && seat && <TerminalView chatId={id} seat={seat} onSeatChange={setSeat} onActivity={terminalActivity} />}

          {view === 'terminal' && !id && (
            <div className="chat-composer">
              <VStack gap={3}>
                <VStack gap={1}>
                  <Text as="h1" type="large" weight="bold">
                    터미널로 열기
                  </Text>
                  <Text color="secondary">
                    고른 AI의 CLI를 앱 안 터미널에서 그대로 실행합니다. 작업 폴더에서 열리고, 만든 파일은 오른쪽 작업 폴더 칸에 보입니다. 같은 채팅의 채팅 탭과
                    CLI 세션을 함께 씁니다.
                  </Text>
                </VStack>
                {seat && <AgentModelPicker seat={seat} onChange={setSeat} labelPrefix="터미널" withPersona={false} />}
                <HStack gap={1.5} align="center" wrap="wrap">
                  <Text type="supporting" color="secondary" maxLines={1} hasTruncateTooltip style={{ minWidth: 0, flex: '1 1 auto' }}>
                    작업 폴더:{' '}
                    {workspace ? (
                      <span className="mono">{workspace}</span>
                    ) : (
                      <>
                        <span className="mono">{workspaceRoot}</span> 아래에 새로 만듭니다
                      </>
                    )}
                  </Text>
                  <Button label={workspace ? '다른 폴더' : '폴더 고르기'} variant="ghost" size="sm" clickAction={pickFolder} />
                  {workspace && <Button label="자동으로" variant="ghost" size="sm" onClick={() => setWorkspace(null)} />}
                </HStack>
                {error && <Banner status="error" title={error} />}
                <div>
                  <Button
                    label="터미널 열기"
                    variant="primary"
                    icon={<CommandLineIcon width={16} height={16} />}
                    clickAction={startTerminal}
                    isDisabled={!seat}
                  />
                </div>
              </VStack>
            </div>
          )}

          {view === 'chat' && (
            <>
              {!id && !messages.length && (
                <VStack gap={1}>
                  <Text as="h1" type="large" weight="bold">
                    아이디어를 CLI로 문서로 만들기
                  </Text>
                  <Text color="secondary">
                    이 PC에 설치된 AI 프로그램(CLI)을 실행해 대화합니다. Claude와 Codex는 작업 폴더 안에서 기획 문서를 직접 만들고 고치며, 이어서 고쳐 달라고
                    하면 앞선 대화를 기억해 그 파일을 다듬습니다. 답은 CLI가 쓰는 대로 보이고, 실행한 명령과 진행 과정은 실행 기록에 남습니다. 답할 때마다 해당
                    AI 계정의 사용량이 줄어듭니다.
                  </Text>
                </VStack>
              )}

              {messages.length > 0 && (
                <VStack gap={4}>
                  {messages.map((m, i) => (
                    <Message key={i} message={m} chatId={id ?? ''} />
                  ))}
                  {live && <LiveReply live={live} />}
                  {stale && !live && (
                    <Text type="supporting" color="secondary">
                      답을 기다리던 중에 앱이 꺼져 답을 받지 못했습니다. 다시 보내 주세요.
                    </Text>
                  )}
                </VStack>
              )}
              <div ref={endRef} />

              {agents && !usable.length ? (
                <Banner
                  status="warning"
                  title="대화할 수 있는 AI가 없습니다"
                  description="AI를 설치하거나 로그인한 뒤 다시 오세요."
                  endContent={<Button label="AI 연결하기" variant="secondary" size="sm" onClick={() => go('settings/agents')} />}
                />
              ) : (
                <div className="chat-composer">
                  <VStack gap={2}>
                    {seat && (
                      <VStack gap={1}>
                        <Text type="supporting" color="secondary">
                          {id ? '다음 메시지에 답할 AI' : '대화할 AI'}
                        </Text>
                        <AgentModelPicker seat={seat} onChange={setSeat} labelPrefix="채팅" withPersona={false} />
                        <HStack gap={1.5} align="center" wrap="wrap">
                          <Token label={writable ? '파일 쓰기' : '대화만'} size="sm" color={writable ? 'green' : 'default'} />
                          <Text type="supporting" color="secondary">
                            {writable
                              ? '작업 폴더 안에서만 문서를 만들고 고칩니다. 폴더 밖과 네트워크에는 쓰지 못합니다.'
                              : '이 AI는 파일을 만들지 않고 답만 합니다.'}
                          </Text>
                        </HStack>
                        {!id && (
                          <HStack gap={1.5} align="center" wrap="wrap">
                            <Text type="supporting" color="secondary" maxLines={1} hasTruncateTooltip style={{ minWidth: 0, flex: '1 1 auto' }}>
                              작업 폴더:{' '}
                              {workspace ? (
                                <span className="mono">{workspace}</span>
                              ) : (
                                <>
                                  보내면 <span className="mono">{workspaceRoot}</span> 아래에 새로 만듭니다
                                </>
                              )}
                            </Text>
                            <Button label={workspace ? '다른 폴더' : '폴더 고르기'} variant="ghost" size="sm" clickAction={pickFolder} />
                            {workspace && <Button label="자동으로" variant="ghost" size="sm" onClick={() => setWorkspace(null)} />}
                          </HStack>
                        )}
                      </VStack>
                    )}
                    {images.length > 0 && (
                      <HStack gap={2} wrap="wrap">
                        {images.map((f, i) => (
                          <div key={`${f.name}-${i}`} className="thumb small">
                            <img src={previews[i]} alt={f.name} />
                            <IconButton
                              label={`${f.name} 빼기`}
                              variant="secondary"
                              size="sm"
                              icon={<XMarkIcon width={12} height={12} />}
                              onClick={() => setImages(images.filter((_, j) => j !== i))}
                            />
                          </div>
                        ))}
                      </HStack>
                    )}
                    {blind && (
                      <Text type="supporting" color="secondary">
                        {seat.label}는 이미지를 보지 못하고 글만 봅니다.
                      </Text>
                    )}
                    <div onKeyDown={onKeyDown}>
                      <TextArea
                        label="메시지"
                        isLabelHidden
                        value={text}
                        onChange={setText}
                        rows={3}
                        placeholder={busy ? '답을 기다리는 중입니다…' : '메시지를 입력하세요 (Enter 보내기, Shift+Enter 줄바꿈)'}
                      />
                    </div>
                    {error && <Banner status="error" title={error} />}
                    <HStack gap={2} align="center">
                      <input
                        ref={fileRef}
                        type="file"
                        accept={IMAGE_ACCEPT}
                        multiple
                        hidden
                        onChange={(e) => {
                          const picked = [...(e.target.files ?? [])];
                          setImages((list) => [...list, ...picked].slice(0, MAX_IMAGES));
                          e.target.value = '';
                        }}
                      />
                      <Button
                        label="이미지"
                        variant="ghost"
                        size="sm"
                        icon={<PaperClipIcon width={16} height={16} />}
                        onClick={() => fileRef.current?.click()}
                        isDisabled={images.length >= MAX_IMAGES}
                      />
                      <span style={{ flexGrow: 1 }} />
                      {live && id ? (
                        <Button
                          label="중지"
                          variant="secondary"
                          icon={<StopIcon width={16} height={16} />}
                          clickAction={async () => {
                            await api.stopChat(id);
                          }}
                        />
                      ) : (
                        <Button label="보내기" variant="primary" clickAction={sendMessage} isLoading={sending} isDisabled={!seat || !text.trim() || busy} />
                      )}
                    </HStack>
                  </VStack>
                </div>
              )}
            </>
          )}
        </VStack>
        {id && workspace && seat && <WorkFolder chatId={id} workspace={workspace} refreshKey={filesKey} seat={seat} />}
      </div>
    </Shell>
  );
}

function Message({ message: m, chatId }: { message: ChatMessage; chatId: string }) {
  const [showRun, setShowRun] = useState(false);
  if (m.role === 'user') {
    return (
      <VStack gap={2} hAlign="end">
        {m.images && m.images.length > 0 && (
          <HStack gap={2} wrap="wrap" justify="end">
            {m.images.map((img) => (
              <a key={img.file} className="thumb small" href={imageUrl(chatId, img)} target="_blank" rel="noreferrer" title={img.name}>
                <img src={imageUrl(chatId, img)} alt={img.name} />
              </a>
            ))}
          </HStack>
        )}
        <div className="bubble me chat-mine">{m.text}</div>
      </VStack>
    );
  }
  return (
    <HStack gap={3} align="start">
      <AgentIcon id={m.seat?.agentId ?? ''} name={m.seat?.label ?? '?'} size={28} />
      <VStack gap={1} width="100%" style={{ minWidth: 0 }}>
        <ReplyHeader
          seat={m.seat}
          detail={[m.run?.ms != null ? `${(m.run.ms / 1000).toFixed(1)}초` : '', m.stopped ? '중지함' : ''].filter(Boolean).join(' · ')}
        />
        {m.role === 'error' ? (
          <Banner
            status={m.stopped ? 'info' : 'error'}
            title={m.stopped ? '답이 나오기 전에 중지했습니다' : m.limited ? '사용량 한도에 걸렸습니다' : '답을 받지 못했습니다'}
            description={m.stopped ? undefined : m.limited ? `아래에서 다른 AI로 바꿔 다시 보내 보세요. (${m.text})` : m.text}
          />
        ) : (
          <div className="bubble">{m.text}</div>
        )}
        {m.run?.command && (
          <VStack gap={1}>
            <button type="button" className="turn-toggle cli-toggle" onClick={() => setShowRun(!showRun)}>
              <CommandLineIcon width={14} height={14} aria-hidden="true" />
              {showRun ? '실행 기록 접기' : '실행 기록 보기'}
            </button>
            {showRun && <RunLog run={m.run} />}
          </VStack>
        )}
      </VStack>
    </HStack>
  );
}

function ReplyHeader({ seat, detail }: { seat?: Seat; detail?: string }) {
  return (
    <Text type="supporting">
      <strong>{seat?.label}</strong>
      {seat?.model && <Text color="secondary"> · {seat.model}</Text>}
      {detail && <Text color="secondary"> · {detail}</Text>}
    </Text>
  );
}

// 답을 쓰는 중: CLI 출력(실행 기록)과 지금까지 쓴 답을 실시간으로 보여 준다
function LiveReply({ live }: { live: CliLive }) {
  return (
    <HStack gap={3} align="start">
      <AgentIcon id={live.seat.agentId} name={live.seat.label} size={28} />
      <VStack gap={1} width="100%" style={{ minWidth: 0 }}>
        <ReplyHeader seat={live.seat} detail={live.text ? '답을 쓰는 중' : 'CLI 실행 중'} />
        <RunLog run={live} running />
        {live.text ? (
          <div className="bubble">
            {live.text}
            <span className="cli-cursor" aria-hidden="true" />
          </div>
        ) : (
          <div className="bubble">
            <VStack gap={2}>
              <Skeleton width="90%" height={8} index={0} />
              <Skeleton width="60%" height={8} index={1} />
            </VStack>
          </div>
        )}
      </VStack>
    </HStack>
  );
}

// 터미널 모양의 실행 기록: 실행한 명령, 생각, 진행 단계
function RunLog({ run, running = false }: { run: CliRun; running?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (running && ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [running, run.steps.length, run.thought.length]);
  // 실행 중에는 생각을 마지막 부분만 보여 준다
  const thought = running ? run.thought.slice(-1200) : run.thought;
  return (
    <div ref={ref} className="cli-log" role="log" aria-label="CLI 실행 기록">
      <div className="cli-cmd">$ {run.command || '…'}</div>
      {thought.trim() && <div className="cli-thought">{thought.trim()}</div>}
      {run.steps.map((st, i) => (
        <div key={i} className={`cli-step ${st.kind}`}>
          {st.text}
        </div>
      ))}
      {running && <div className="cli-step info">실행 중…</div>}
    </div>
  );
}
