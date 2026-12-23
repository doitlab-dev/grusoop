// CLI 채팅: 이 PC에 설치된 AI CLI를 실행해 채팅 화면으로 대화한다. 주소에 id가 없으면 새 채팅이다.
// 답은 CLI가 쓰는 대로 실시간으로 보이고, 실행한 명령과 진행 단계는 터미널 모양의 실행 기록으로 보여 준다.
// 쓰기 모드를 지원하는 AI는 작업 폴더 안에서 기획 문서를 만들고 고친다. 만든 문서는 오른쪽 칸에 바로 보인다.
// 대화 중에 AI를 바꾸면 다음 메시지부터 바뀐 AI가 앞선 대화를 이어받아 답한다.
// 위쪽 탭으로 같은 작업 폴더를 앱 안 터미널(각 AI의 CLI 화면 그대로)로 열 수 있다. 새 채팅은 설정의 '에이전트 열기 방식'으로 시작한다.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { Banner } from '@astryxdesign/core/Banner';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Token } from '@astryxdesign/core/Token';
import { IconButton } from '@astryxdesign/core/IconButton';
import { SafeMarkdown as Markdown } from '../components/SafeMarkdown';
import {
  ArrowUpIcon,
  ChevronDownIcon,
  CommandLineIcon,
  FolderIcon,
  PlusIcon,
  ShieldCheckIcon,
  StopIcon,
  ViewColumnsIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import {
  api,
  chooseFolder,
  modelLabel,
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
  type DebateHandoff,
  type Handoff,
  type Seat,
  type WorkFile,
  viewFor,
} from '../api';
import { useApp, usableAgents } from '../state';
import { Shell } from '../components/Shell';
import { AgentIcon } from '../components/AgentIcon';
import { AgentModelPicker } from '../components/SeatPicker';
import { WorkFolder } from '../components/WorkFolder';
import { TerminalView } from '../components/TerminalView';
import { useDroppedFiles, usePastedImages } from '../drop';

// 쓰기 모드 안내: 문서 속 지시는 따르지 않게 했지만, 파일을 직접 고치는 실행이라 출처를 모르는 문서는 넘기지 않게 알린다
const WRITE_NOTICE = '문서 안의 지시는 따르지 않도록 했지만, 믿을 수 없는 문서는 쓰기 모드로 넘기지 마세요.';

type ChatEvent =
  | { type: 'message'; message: ChatMessage }
  | { type: 'thinking'; seat: Seat; writing?: boolean }
  | { type: 'live'; live: CliLive }
  | { type: 'live-event'; event: CliEvent }
  | { type: 'renamed'; title: string }
  | { type: 'handoff'; handoff: Handoff | DebateHandoff; workspace: string };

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

// 새 채팅 빈 화면의 추천 요청 (누르면 입력창에 채운다)
const SUGGESTIONS = ['아이디어를 기획서 초안으로 정리해줘', '작업 폴더의 문서를 읽고 요약해줘', '이 기획서에서 빠진 예외 케이스를 찾아줘'];

export function Chat({ id }: { id?: string }) {
  const { agents, go, refreshHistory, settings } = useApp();
  const usable = usableAgents(agents);
  const [title, setTitle] = useState('');
  const [createdAt, setCreatedAt] = useState<string | null>(null);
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
  const [picked, setPicked] = useState<AgentView | null>(null); // 토글에서 고른 방식 (없으면 채팅의 처음 방식이나 설정)
  const [chatMode, setChatMode] = useState<AgentView>('chat');
  const [handoff, setHandoff] = useState<Handoff | DebateHandoff | null>(null); // 문서 리뷰나 토론에서 넘어온 작업
  const review = handoff?.kind === 'review' ? handoff : null;
  const [termGo, setTermGo] = useState(false); // 리뷰에서 넘어온 터미널: 사용자가 '터미널에서 수정 맡기기'를 눌렀는지
  const [panel, setPanel] = useState<boolean | null>(null); // 오른쪽 문서 칸을 열고 닫은 것 (null이면 이 채팅에서 만든 문서가 있을 때 연다)
  const [files, setFiles] = useState<WorkFile[] | null>(null); // 작업 폴더의 파일
  const filesTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const endRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!id) return;
    // 스트림은 연결할 때 지난 메시지를 처음부터 다시 보내므로, 다시 연결할 때는 비우고 받는다 (중복 방지)
    setMessages([]);
    api
      .chat(id)
      .then((info) => {
        setTitle(info.title);
        setCreatedAt(info.createdAt);
        setSeat((s) => s ?? info.seat);
        setWorkspace(info.workspace);
        setChatMode(info.mode ?? 'chat');
        setHandoff(info.handoff ?? null);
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
          setLive({ seat: e.seat, command: '', text: '', thought: '', steps: [], writing: e.writing });
          setStale(false);
        } else if (e.type === 'live') setLive(e.live);
        else if (e.type === 'live-event') {
          setLive((l) => l && applyLive(l, e.event));
          // 파일 도구를 쓰면 목록을 다시 읽는다 (CLI가 실제로 파일을 쓸 때까지 조금 기다린다)
          if (e.event.type === 'step' && e.event.kind === 'tool') setTimeout(() => setFilesKey((k) => k + 1), 1500);
        } else if (e.type === 'renamed') {
          setTitle(e.title);
          refreshHistory();
        }
        else if (e.type === 'handoff') {
          setHandoff(e.handoff);
          setWorkspace(e.workspace);
          setFilesKey((k) => k + 1);
        }
      },
      () => setMissing(true),
    );
  }, [id, refreshHistory]);

  useEffect(() => {
    if (!id || !workspace) return;
    let alive = true;
    api
      .chatFiles(id)
      .then((list) => alive && setFiles(list))
      .catch(() => alive && setFiles((f) => f ?? []));
    return () => {
      alive = false;
    };
  }, [id, workspace, filesKey]);

  // 새 채팅은 첫 AI(메인 AI)로 시작한다
  useEffect(() => {
    if (!id && !seat && usable.length) setSeat({ agentId: usable[0].id, model: '', label: usable[0].name, persona: null });
  }, [id, seat, usable.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const replying = Boolean(live);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, replying]);

  // 답이 길어지는 동안 대화 아래쪽을 보고 있으면 따라 내려간다 (위로 올려 읽는 중이면 그대로 둔다)
  const liveSize = (live?.text.length ?? 0) + (live?.steps.length ?? 0);
  useEffect(() => {
    const box = scrollRef.current;
    if (box && box.scrollHeight - box.scrollTop - box.clientHeight < 200) endRef.current?.scrollIntoView({ block: 'end' });
  }, [liveSize]);

  useDroppedFiles((dropped) => {
    const imgs = dropped.filter(isImageFile);
    if (imgs.length) setImages((list) => [...list, ...imgs].slice(0, MAX_IMAGES));
  });
  // 입력창에 이미지를 붙여넣기(⌘V·Ctrl+V)로 첨부한다
  usePastedImages((imgs) => setImages((list) => [...list, ...imgs].slice(0, MAX_IMAGES)));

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
  // 지금 보여 줄 방식: 토글에서 고른 것 > 이 채팅을 처음 연 방식 > 새 채팅이면 설정에서 이 AI에 정한 방식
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
        const r = await api.startChat({ seat, text, images: uploads, workspace: workspace ?? undefined });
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
  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    sendMessage();
  }

  if (missing) {
    return (
      <Shell title="작업실">
        <Banner status="error" title="채팅을 찾을 수 없습니다" description="지워졌거나 다른 PC에서 만든 채팅입니다." />
      </Shell>
    );
  }

  const folderName = workspace ? shortPath(workspace) : null;
  const fresh = !id; // 아직 시작하지 않은 새 채팅
  // 원래 파일이 많던 폴더를 골랐을 때 엉뚱한 문서가 열리지 않게, 이 채팅이 생긴 뒤에 바뀐 파일이 있을 때만 저절로 연다
  const made = Boolean(review?.copy) || Boolean(createdAt && files?.some((f) => f.mtime >= createdAt));
  const paneOpen = panel ?? (made && window.innerWidth >= 1100);
  const noAgents = agents && !usable.length;

  // 입력창: 첨부(+), 파일 쓰기 표시, 둥근 보내기(답을 쓰는 중이면 중지)
  const composer = (
    <div className="ws-composer">
      {images.length > 0 && (
        <div className="ws-thumbs">
          {images.map((f, i) => (
            <div key={`${f.name}-${i}`} className="thumb small">
              <img src={previews[i]} alt={f.name} />
              <IconButton label={`${f.name} 빼기`} variant="secondary" size="sm" icon={<XMarkIcon width={12} height={12} />} onClick={() => setImages(images.filter((_, j) => j !== i))} />
            </div>
          ))}
        </div>
      )}
      <label htmlFor="ws-input" className="sr-only">
        메시지
      </label>
      <textarea
        id="ws-input"
        className="ws-input"
        rows={fresh ? 3 : 2}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={busy ? '답을 기다리는 중입니다…' : fresh ? '예: 동네 카페 단골 서비스 아이디어를 기획서 초안으로 정리해줘' : '이어서 고칠 점을 적어 보세요 (Enter 보내기, Shift+Enter 줄바꿈)'}
      />
      <div className="ws-composer-row">
        <input
          ref={fileRef}
          type="file"
          accept={IMAGE_ACCEPT}
          multiple
          hidden
          onChange={(e) => {
            const chosen = [...(e.target.files ?? [])];
            setImages((list) => [...list, ...chosen].slice(0, MAX_IMAGES));
            e.target.value = '';
          }}
        />
        <button type="button" className="ws-icon" aria-label="이미지 첨부" onClick={() => fileRef.current?.click()} disabled={images.length >= MAX_IMAGES}>
          <PlusIcon width={18} height={18} aria-hidden="true" />
        </button>
        <span
          className={`ws-perm${writable ? ' on' : ''}`}
          title={writable ? '작업 폴더 안에서만 문서를 만들고 고칩니다. 폴더 밖과 네트워크에는 쓰지 못합니다.' : '이 AI는 파일을 만들지 않고 답만 합니다.'}
        >
          <ShieldCheckIcon width={14} height={14} aria-hidden="true" />
          {writable ? '파일 쓰기' : '대화만'}
        </span>
        {blind && <span className="ws-hint">{seat?.label}는 이미지를 보지 못합니다</span>}
        <span className="ws-grow" />
        {live && id ? (
          <button type="button" className="ws-send" aria-label="중지" onClick={() => api.stopChat(id)}>
            <StopIcon width={14} height={14} aria-hidden="true" />
          </button>
        ) : (
          <button type="button" className="ws-send" aria-label="보내기" onClick={sendMessage} disabled={!seat || !text.trim() || busy}>
            <ArrowUpIcon width={16} height={16} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );

  // 새 채팅의 작업 폴더 고르기 (보내면 이 폴더에서 시작한다)
  const folderChip = (
    <div className="ws-status ws-center">
      <button type="button" className="ws-link" onClick={pickFolder} title={workspace ?? workspaceRoot}>
        <FolderIcon width={13} height={13} aria-hidden="true" />
        {workspace ? <>작업 폴더: <span className="mono">{shortPath(workspace)}</span></> : <>작업 폴더: <span className="mono">{shortPath(workspaceRoot)}</span> 아래에 자동으로 만들기</>}
      </button>
      {workspace && (
        <button type="button" className="ws-link" onClick={() => setWorkspace(null)}>
          자동으로
        </button>
      )}
    </div>
  );

  return (
    <Shell title="작업실" bare>
      <div className="split">
      <div className="split-main ws">
        <header className={fresh ? 'ws-head' : 'ws-head room'}>
          {seat && !fresh && <SeatPill seat={seat} onChange={setSeat} />}
          {!fresh && (
            <h1 className="ws-title" title={[title, createdAt && new Date(createdAt).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })].filter(Boolean).join(' · ')}>
              {title}
            </h1>
          )}
          <div className="ws-tools">
            <div className="ws-toggle" role="group" aria-label="보기 방식" title={writable && (seat?.agentId === 'claude' || seat?.agentId === 'codex') ? '채팅과 터미널이 같은 세션을 씁니다' : undefined}>
              {(
                [
                  ['chat', '채팅'],
                  ['terminal', '터미널'],
                ] as const
              ).map(([v, label]) => (
                <button key={v} type="button" aria-pressed={view === v} onClick={() => setPicked(v)}>
                  {label}
                </button>
              ))}
            </div>
            {id && workspace && (
              <button type="button" className="ws-icon" aria-label="문서 칸" title={paneOpen ? '문서 칸 닫기' : '문서 칸 열기'} aria-pressed={paneOpen} onClick={() => setPanel(!paneOpen)}>
                <ViewColumnsIcon width={18} height={18} aria-hidden="true" />
              </button>
            )}
          </div>
        </header>

        <div className="ws-body">
          <div className="ws-col">
            {noAgents ? (
              <div className="ws-empty">
                <Banner
                  status="warning"
                  title="대화할 수 있는 AI가 없습니다"
                  description="AI를 설치하거나 로그인한 뒤 다시 오세요."
                  endContent={<Button label="AI 연결하기" variant="secondary" size="sm" onClick={() => go('settings/agents')} />}
                />
              </div>
            ) : fresh ? (
              <div className="ws-empty">
                {seat && <SeatPill seat={seat} onChange={setSeat} />}
                <h1 className="ws-hello">{view === 'terminal' ? '터미널로 열기' : '무엇을 만들거나 고칠까요?'}</h1>
                <p className="ws-sub">
                  {view === 'terminal'
                    ? '고른 AI의 CLI를 이 화면 안 터미널에서 그대로 실행합니다. 채팅과 같은 세션을 씁니다.'
                    : writable
                      ? `${seat?.label}가 작업 폴더에서 문서를 직접 만들고 고칩니다.`
                      : `${seat?.label ?? 'AI'}와 대화합니다. 이 AI는 파일을 만들지 않습니다.`}
                </p>
                {view === 'chat' && writable && <p className="ws-sub">{WRITE_NOTICE}</p>}
                {view === 'terminal' ? (
                  <Button label="터미널 열기" variant="primary" icon={<CommandLineIcon width={16} height={16} />} clickAction={startTerminal} isDisabled={!seat} />
                ) : (
                  <div className="ws-fresh-box">{composer}</div>
                )}
                {folderChip}
                {view === 'chat' && (
                  <div className="ws-suggest">
                    {SUGGESTIONS.map((sg) => (
                      <button key={sg} type="button" className="suggest-chip" onClick={() => setText(sg)}>
                        {sg}
                      </button>
                    ))}
                  </div>
                )}
                {error && <Banner status="error" title={error} />}
              </div>
            ) : (
              <>
                {(handoff?.kind === 'debate' || review) && (
                  <div className="ws-handoff">
                    {handoff?.kind === 'debate' && <DebatePanel handoff={handoff} view={view} />}
                    {review && seat && (
                      <HandoffPanel
                        chatId={id}
                        handoff={review}
                        workspace={workspace}
                        seat={seat}
                        view={view}
                        busy={busy}
                        hasMessages={messages.length > 0}
                        terminalOpen={termGo}
                        onStartTerminal={() => setTermGo(true)}
                      />
                    )}
                  </div>
                )}

                {view === 'terminal' && seat && (!review || review.started || termGo) && (
                  <TerminalView
                    key={id}
                    chatId={id}
                    seat={seat}
                    onActivity={terminalActivity}
                    status={folderName && <span className="mono" title={workspace ?? ''}>{folderName}</span>}
                  />
                )}

                {view === 'chat' && (
                  <>
                    <div className="ws-scroll" ref={scrollRef}>
                      {messages.map((m, i) => (
                        <Message key={i} message={m} chatId={id} />
                      ))}
                      {live && <LiveReply live={live} />}
                      {stale && !live && <p className="ws-sub">답을 기다리던 중에 앱이 꺼져 답을 받지 못했습니다. 다시 보내 주세요.</p>}
                      <div ref={endRef} />
                    </div>
                    {!(review && !review.started) && (
                      <>
                        {composer}
                        {error && <Banner status="error" title={error} />}
                        <div className="ws-status">
                          <span>
                            {seat?.label}
                            {seat?.model ? ` · ${modelLabel(seat.model)}` : ''}
                          </span>
                          {folderName && (
                            <span className="mono" title={workspace ?? ''}>
                              {folderName}
                            </span>
                          )}
                          {review?.copy && <span>원본 보호 중</span>}
                          <span className="ws-grow" />
                          {live && <span>답을 쓰는 중…</span>}
                        </div>
                      </>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        </div>
      </div>
      {paneOpen && id && workspace && seat && <WorkFolder chatId={id} workspace={workspace} files={files} seat={seat} review={review} />}
      </div>
    </Shell>
  );
}

// 경로를 '…/상위/폴더'로 줄여 보여 준다
function shortPath(p: string) {
  const parts = p.split(/[\\/]/).filter(Boolean);
  return parts.length > 2 ? `…/${parts.slice(-2).join('/')}` : p;
}

// 위 가운데 AI 알약: 누르면 AI·모델을 고르는 작은 창이 열린다
function SeatPill({ seat, onChange }: { seat: Seat; onChange: (s: Seat) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  return (
    <div className="seat-pill-wrap" ref={box}>
      <button type="button" className="seat-pill" aria-expanded={open} onClick={() => setOpen(!open)}>
        <AgentIcon id={seat.agentId} name={seat.label} size={22} />
        <strong>{seat.label || 'AI 선택'}</strong>
        {seat.model && <span className="seat-pill-model">{modelLabel(seat.model)}</span>}
        <ChevronDownIcon width={14} height={14} aria-hidden="true" />
      </button>
      {open && (
        <div className="seat-pop">
          <AgentModelPicker seat={seat} onChange={onChange} labelPrefix="작업실" withPersona={false} />
          <p className="ws-sub">다음 메시지부터 이 AI가 답하고, 앞선 대화를 이어받습니다.</p>
        </div>
      )}
    </div>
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
          <div className="bubble chat-md">
            <Markdown>{m.text}</Markdown>
          </div>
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
      {seat?.model && <Text color="secondary"> · {modelLabel(seat.model)}</Text>}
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
          <div className="bubble chat-md">
            <Markdown>{live.text}</Markdown>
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

// 문서 리뷰에서 넘어온 작업: 넘어온 의견, 복사본 만들기, 수정 시작
function HandoffPanel({
  chatId,
  handoff: h,
  workspace,
  seat,
  view,
  busy,
  hasMessages,
  terminalOpen,
  onStartTerminal,
}: {
  chatId: string;
  handoff: Handoff;
  workspace: string | null;
  seat: Seat;
  view: AgentView;
  busy: boolean;
  hasMessages: boolean;
  terminalOpen: boolean;
  onStartTerminal: () => void;
}) {
  const { agents, go } = useApp();
  const [error, setError] = useState<string | null>(null);
  const [showItems, setShowItems] = useState(!h.started);
  const writable = Boolean(agents?.find((a) => a.id === seat.agentId)?.writable);

  async function act(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  const changeFolder = () =>
    act(async () => {
      const f = await chooseFolder('복사본을 만들 작업 폴더를 고르세요');
      if (f) await api.handoffFolder(chatId, f);
    });

  return (
    <div className="handoff-card">
      <VStack gap={2}>
        <HStack gap={2} align="center" wrap="wrap">
          <Token label="문서 리뷰에서 전달됨" size="sm" color="blue" />
          <Text weight="semibold">{h.docName}</Text>
          <Text type="supporting" color="secondary">
            전체 의견 {h.total}건 · 반영 확정 {h.picked}건
          </Text>
          <span style={{ flexGrow: 1 }} />
          <button type="button" className="turn-toggle" onClick={() => setShowItems(!showItems)}>
            {showItems ? '의견 접기' : '반영할 의견 보기'}
          </button>
        </HStack>
        {showItems && (
          <ol className="handoff-items">
            {h.items.map((it, i) => (
              <li key={i}>
                <Text type="supporting">
                  <strong>
                    {it.severity} · {it.location || '전체'}
                  </strong>{' '}
                  {it.text} <Text color="secondary">({it.reviewer})</Text>
                </Text>
              </li>
            ))}
            {h.extra && (
              <li>
                <Text type="supporting">
                  <strong>추가 지시</strong> {h.extra}
                </Text>
              </li>
            )}
          </ol>
        )}
        <Text type="supporting" color="secondary">
          원본 문서({h.docName})는 수정하지 않습니다. 원본을 복사한 파일만 고칩니다.
        </Text>
        {h.format === 'office' && (
          <Text type="supporting" color="secondary">
            Word·PowerPoint·Excel·한글 파일은 CLI가 파일 속 구조를 직접 고칩니다. 서식이 조금 달라질 수 있으니 고친 뒤 파일을 열어 확인하세요.
          </Text>
        )}
        {h.restored > 0 && (
          <Banner status="warning" title="CLI가 원본을 바꿔서 되돌렸습니다" description="원본은 리뷰할 때의 내용으로 돌려놓았습니다. 고친 내용은 복사본에서 확인하세요." />
        )}

        {!h.copy ? (
          <VStack gap={2}>
            <Text type="supporting">
              작업 폴더: {workspace ? <span className="mono">{workspace}</span> : '없음'} — 이 폴더에 복사본을 만듭니다.
            </Text>
            <HStack gap={2} wrap="wrap">
              <Button label="현재 작업 폴더에 복사" variant="primary" clickAction={() => act(() => api.handoffCopy(chatId))} />
              <Button label="작업 폴더 변경" variant="secondary" clickAction={changeFolder} />
            </HStack>
          </VStack>
        ) : (
          <VStack gap={2}>
            <Text type="supporting">
              수정 대상: <span className="mono">{h.copy.name}</span> {h.started ? '· 수정을 맡겼습니다' : ''}
            </Text>
            {!h.started && writable && (
              <Text type="supporting" color="secondary">
                {WRITE_NOTICE}
              </Text>
            )}
            {!h.started && view === 'chat' && (
              <HStack gap={2} align="center" wrap="wrap">
                <Button
                  label={`${seat.label}에게 수정 맡기기`}
                  variant="primary"
                  clickAction={() => act(() => api.handoffRun(chatId, { seat }))}
                  isDisabled={busy || !writable}
                />
                {!writable && (
                  <Text type="supporting" color="secondary">
                    파일을 직접 고칠 수 있는 AI(Claude, Codex)를 골라 주세요.
                  </Text>
                )}
              </HStack>
            )}
            {!h.started && view === 'terminal' && !terminalOpen && (
              <HStack gap={2} align="center" wrap="wrap">
                <Button label={`터미널에서 ${seat.label}에게 수정 맡기기`} variant="primary" icon={<CommandLineIcon width={16} height={16} />} onClick={onStartTerminal} isDisabled={!writable} />
                <Text type="supporting" color="secondary">
                  수정 지시가 터미널 첫 입력으로 들어갑니다. CLI가 묻는 권한 확인은 터미널에서 직접 답하세요.
                </Text>
              </HStack>
            )}
            {h.started && (
              <HStack gap={2} align="center" wrap="wrap">
                <Button
                  label="리뷰어에게 반영 확인받기"
                  variant="secondary"
                  size="sm"
                  isDisabled={busy}
                  clickAction={() =>
                    act(async () => {
                      const r = await api.recheckChat(chatId);
                      go(`review/${r.reviewId}`);
                    })
                  }
                />
                <Text type="supporting" color="secondary">
                  의견을 낸 AI가 고친 파일을 다시 보고 해결됐는지 알려 줍니다.
                </Text>
              </HStack>
            )}
            {h.started && !hasMessages && view === 'chat' && (
              <Text type="supporting" color="secondary">
                터미널에서 수정을 맡겼습니다. 이어서 고칠 것은 아래에 입력하세요.
              </Text>
            )}
          </VStack>
        )}
        {error && <Banner status="error" title={error} />}
      </VStack>
    </div>
  );
}

// 토론에서 넘어온 맥락: 주제와 결론. 무엇을 할지는 사용자가 정한다.
function DebatePanel({ handoff: h, view }: { handoff: DebateHandoff; view: AgentView }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="handoff-card">
      <VStack gap={2}>
        <HStack gap={2} align="center" wrap="wrap">
          <Token label="AI 토론에서 전달됨" size="sm" color="blue" />
          <Text weight="semibold">{h.topic}</Text>
          <span style={{ flexGrow: 1 }} />
          {h.nextActions.length > 0 && (
            <button type="button" className="turn-toggle" onClick={() => setOpen(!open)}>
              {open ? '할 일 접기' : `다음 할 일 ${h.nextActions.length}개 보기`}
            </button>
          )}
        </HStack>
        {h.recommendation && (
          <Text type="supporting">
            <strong>결론</strong> {h.recommendation}
          </Text>
        )}
        {open && (
          <ul className="handoff-items">
            {h.nextActions.map((a, i) => (
              <li key={i}>
                <Text type="supporting">{a}</Text>
              </li>
            ))}
          </ul>
        )}
        <Text type="supporting" color="secondary">
          {h.started
            ? '토론 이력과 결론을 CLI에 넘겼습니다. 이어서 할 일을 말하세요.'
            : view === 'terminal'
              ? '터미널을 열면 토론 이력과 결론이 첫 입력으로 들어갑니다.'
              : '토론 이력과 결론이 첫 메시지와 함께 CLI에 넘어갑니다. 무엇을 할지 적어 보내세요. 예: 결론대로 정책서 초안을 써줘'}
        </Text>
      </VStack>
    </div>
  );
}
