// 함께 발굴하기: 여러 AI가 단톡방처럼 가볍게 아이디어를 주고받는다.
// 주제를 던지면 AI들이 몇 마디 주고받고, 방향이 갈리면 사용자에게 묻는다(선택지). 사용자는 아무 때나 끼어든다.
// '정리해 줘'로 나온 아이디어를 모으고, 고른 아이디어는 함께 생각하기(토론)로 넘길 수 있다.
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { Banner } from '@astryxdesign/core/Banner';
import { Grid } from '@astryxdesign/core/Grid';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Spinner } from '@astryxdesign/core/Spinner';
import { SafeMarkdown as Markdown } from '../components/SafeMarkdown';
import { ArrowUpIcon, CheckIcon, StopIcon } from '@heroicons/react/24/outline';
import { CheckCircleIcon } from '@heroicons/react/24/solid';
import { api, DEBATE_DRAFT_KEY, downloadDocx, saveBlob, seatTag, subscribe, type Idea, type IdeationInfo, type IdeationMessage, type Preset, type Seat } from '../api';
import { Shell } from '../components/Shell';
import { AgentIcon } from '../components/AgentIcon';
import { ExportMenu } from '../components/ExportMenu';
import { LibraryPicker, useLibrary } from '../components/Library';
import { PresetBar } from '../components/PresetBar';
import { defaultPicks, MAX_SEATS, savePicks, toSeats } from '../ideaSeats';
import { useApp, usableAgents } from '../state';
import { SidePane } from '../components/Panes';

const SUGGESTIONS = ['이번 팀 회식 뭐 하지?', '동아리 이름 같이 지어 줘', '주말에 아이랑 갈 만한 곳', '동네 카페 단골 늘릴 방법'];

// Enter로 보내고 Shift+Enter로 줄을 바꾼다. 한글 조합 중의 Enter는 글자를 확정하는 것이라 보내지 않는다.
function enterToSend(send: () => void) {
  return (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    send();
  };
}

export function IdeationSetup() {
  const { agents, go } = useApp();
  const usable = usableAgents(agents);
  const [text, setText] = useState('');
  const [chosen, setPicks] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const lib = useLibrary();

  // 이 화면 위에 뜬 설정에서 연결을 끊은 AI는 뺀다
  const picks = chosen.filter((id) => usable.some((a) => a.id === id));
  const usableKey = usable.map((a) => a.id).join();
  // 지난번에 고른 AI를 기억한다. 처음이면 연결된 AI 앞에서부터 3명까지.
  useEffect(() => {
    if (!picks.length && usable.length) setPicks(defaultPicks(usable));
  }, [usableKey]); // eslint-disable-line react-hooks/exhaustive-deps

  function toggle(id: string) {
    const next = picks.includes(id) ? picks.filter((x) => x !== id) : [...picks, id].slice(-MAX_SEATS);
    setPicks(next);
    savePicks(next);
  }

  // 프리셋을 고르면 그 조합의 AI를 고른다 (같은 AI는 한 번, 최대 3명, 지금 쓸 수 없는 AI는 뺀다)
  function applyPreset(p: Preset) {
    const ids = [...new Set(p.seats.map((x) => x.agentId))].filter((id) => usable.some((a) => a.id === id)).slice(0, MAX_SEATS);
    if (!ids.length) return;
    setPicks(ids);
    savePicks(ids);
  }

  async function start() {
    if (!text.trim() || !picks.length || sending) return;
    setError(null);
    setSending(true);
    try {
      const { id } = await api.startIdeation({ topic: text, seats: toSeats(picks, usable), context: lib.context });
      go(`ideation/${id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSending(false);
    }
  }

  return (
    <Shell title="함께 발굴하기" bare>
      <div className="ws">
        <div className="ws-body">
          <div className="ws-col">
            <div className="ws-empty">
              <h1 className="ws-hello">무엇이든 던져 보세요</h1>
              <p className="ws-sub">AI들이 단톡방처럼 가볍게 주고받다가, 방향이 갈리면 물어볼게요.</p>
              {agents && !usable.length ? (
                <Banner status="warning" title="이야기할 AI가 없습니다" description="AI를 설치하거나 로그인한 뒤 다시 오세요." endContent={<Button label="AI 연결하기" variant="secondary" size="sm" onClick={() => go('settings/agents')} />} />
              ) : (
                <>
                  <div className="ws-fresh-box">
                    <div className="ws-composer">
                      <label htmlFor="idea-input" className="sr-only">
                        주제
                      </label>
                      <textarea
                        id="idea-input"
                        className="ws-input"
                        rows={3}
                        value={text}
                        onChange={(e) => setText(e.target.value)}
                        onKeyDown={enterToSend(start)}
                        placeholder="예: 이번 주말 팀 워크숍에서 할 만한 거 없을까?"
                      />
                      <div className="ws-composer-row">
                        <span className="ws-grow" />
                        <button type="button" className="ws-send" aria-label="시작" onClick={start} disabled={!text.trim() || !picks.length || sending}>
                          <ArrowUpIcon width={16} height={16} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>
                  <div className="idea-picks" role="group" aria-label="이야기할 AI">
                    {usable.map((a) => {
                      const on = picks.includes(a.id);
                      return (
                        <button key={a.id} type="button" className={`idea-pick${on ? ' on' : ''}`} aria-pressed={on} onClick={() => toggle(a.id)}>
                          <AgentIcon id={a.id} name={a.name} size={20} dim={!on} />
                          {a.name}
                        </button>
                      );
                    })}
                  </div>
                  <div className="idea-presets">
                    <PresetBar onApply={applyPreset} hint="고르면 그 조합의 AI들로 바뀝니다 (최대 3명)" />
                  </div>
                  <div className="idea-presets">
                    <LibraryPicker lib={lib} limit={20000} />
                  </div>
                  <p className="ws-hint">{picks.length === 1 ? '한 AI만 고르면 그 AI가 두 사람 몫으로 이야기해요.' : `최대 ${MAX_SEATS}명까지 고를 수 있어요.`}</p>
                  <div className="ws-suggest">
                    {SUGGESTIONS.map((sg) => (
                      <button key={sg} type="button" className="suggest-chip" onClick={() => setText(sg)}>
                        {sg}
                      </button>
                    ))}
                  </div>
                </>
              )}
              {error && <Banner status="error" title="시작하지 못했습니다" description={error} />}
            </div>
          </div>
        </div>
      </div>
    </Shell>
  );
}

export function IdeationRoom({ id }: { id: string }) {
  const { refreshHistory } = useApp();
  const [info, setInfo] = useState<IdeationInfo | null>(null);
  const [missing, setMissing] = useState(false);
  const status = useRef<string | null>(null);

  useEffect(() => {
    let alive = true;
    let queued = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // 바뀌었다는 신호가 오면 다시 읽는다. 신호가 몰려 오면 한 번만 읽는다.
    const load = () => {
      if (queued) return;
      queued = true;
      timer = setTimeout(() => {
        queued = false;
        api
          .ideation(id)
          .then((s) => {
            if (!alive) return;
            setInfo(s);
            if (status.current !== s.status) {
              status.current = s.status;
              refreshHistory();
            }
          })
          .catch(() => alive && setMissing(true));
      }, 80);
    };
    load();
    const off = subscribe<{ type: string }>(
      `/api/ideations/${id}/stream`,
      (e) => {
        if (e.type === 'renamed') refreshHistory();
        load();
      },
      () => {},
    );
    return () => {
      alive = false;
      clearTimeout(timer);
      off();
    };
  }, [id, refreshHistory]);

  if (missing && !info) {
    return (
      <Shell title="함께 발굴하기">
        <Banner status="warning" title="아이데이션을 찾을 수 없습니다" description="삭제되었거나 이 PC에서 진행한 기록이 아닙니다." />
      </Shell>
    );
  }
  if (!info) {
    return (
      <Shell title="함께 발굴하기">
        <HStack gap={2} align="center" justify="center">
          <Spinner size="sm" />
          <Text color="secondary">불러오는 중…</Text>
        </HStack>
      </Shell>
    );
  }
  return info.legacy ? <LegacyRoom info={info} /> : <ChatRoom info={info} />;
}

function ChatRoom({ info }: { info: IdeationInfo }) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [picks, setPicks] = useState<{ ask: string; options: string[] }>({ ask: '', options: [] });
  const sending = useRef(false);
  const endRef = useRef<HTMLDivElement>(null);
  const running = info.status === 'running';
  const seatOf = (key?: string) => info.seats.find((s) => s.key === key);
  const typing = seatOf(info.typing ?? undefined);
  const lastAi = [...info.messages].reverse().find((m) => seatOf(m.from));
  const wraps = info.messages.filter((m) => m.from === 'wrap');
  const [wrapId, setWrapId] = useState<string | null>(null); // 오른쪽에 펼칠 정리. 고르지 않았으면 마지막 것
  const wrap = wraps.find((m) => m.id === wrapId) ?? wraps[wraps.length - 1];
  // 마지막 정리 뒤로 AI가 더 말했으면 다시 모을 수 있다
  const canWrap = !running && Boolean(lastAi) && info.messages.lastIndexOf(lastAi!) > (wraps.length ? info.messages.lastIndexOf(wraps[wraps.length - 1]) : -1);
  const collect = () => act(() => api.wrapIdeation(info.id));
  // 마지막 말이 AI의 질문이고 아직 답하지 않았으면 선택지를 보여 준다
  const openAsk = !running && lastAi?.ask && info.messages[info.messages.length - 1]?.id === lastAi.id ? lastAi : null;
  // 고른 선택지는 그 질문에만 남는다. 여러 개 골라 한 번에 보낸다
  const pickedOptions = openAsk && picks.ask === openAsk.id ? picks.options : [];
  const reply = [pickedOptions.join(', '), text.trim()].filter(Boolean).join('\n');

  function toggleOption(o: string) {
    if (!openAsk) return;
    // 고른 순서가 아니라 보이는 순서로 보낸다
    const next = openAsk.ask!.options.filter((x) => (x === o ? !pickedOptions.includes(x) : pickedOptions.includes(x)));
    setPicks({ ask: openAsk.id, options: next });
  }

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [info.messages.length, info.typing]);

  // 새로 모으면 그 목록을 보여 준다
  useEffect(() => setWrapId(null), [wraps.length]);

  async function act(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function say(t: string) {
    if (!t.trim() || sending.current) return;
    // 보낸 뒤 화면이 새로 읽히기 전에 다시 누르면 같은 말이 두 번 가므로 먼저 비우고, 실패하면 되돌린다
    const before = { text, picks };
    sending.current = true;
    setError(null);
    setText('');
    setPicks({ ask: '', options: [] });
    try {
      await api.sayIdeation(info.id, t);
    } catch (e) {
      setText((v) => v || before.text);
      setPicks(before.picks);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      sending.current = false;
    }
  }

  return (
    <Shell title="함께 발굴하기" bare>
      <div className="split">
        <section className="split-main" aria-label="대화">
          <header className="split-head">
            <h1 title={info.title}>{info.title}</h1>
            <span className="split-ais">
              {info.seats.map((s) => (
                <span key={s.key} title={s.label}>
                  <AgentIcon id={s.agentId} name={s.label} size={30} />
                </span>
              ))}
            </span>
          </header>
            <div className="ws-scroll">
              {info.messages.map((m) => (
                <IdeaMessage key={m.id} m={m} seat={seatOf(m.from) ?? seatOf(m.seat)} open={m.id === openAsk?.id} shown={m.id === wrap?.id} onShow={() => setWrapId(m.id)} />
              ))}
              {typing && (
                <HStack gap={3} align="start">
                  <AgentIcon id={typing.agentId} name={typing.label} size={28} />
                  <VStack gap={1} width="100%" style={{ minWidth: 0 }}>
                    <Text type="supporting">
                      <strong>{typing.label}</strong>
                      <Text color="secondary"> · 생각 중…</Text>
                    </Text>
                    <div className="bubble">
                      <VStack gap={2}>
                        <Skeleton width="80%" height={8} index={0} />
                        <Skeleton width="50%" height={8} index={1} />
                      </VStack>
                    </div>
                  </VStack>
                </HStack>
              )}
              {openAsk && (
                <div className="idea-ask" role="group" aria-label={openAsk.ask!.question}>
                  <p className="idea-question">
                    {openAsk.ask!.question} <span>여러 개 골라도 됩니다</span>
                  </p>
                  {openAsk.ask!.options.map((o) => (
                    <button key={o} type="button" className={`suggest-chip${pickedOptions.includes(o) ? ' on' : ''}`} aria-pressed={pickedOptions.includes(o)} onClick={() => toggleOption(o)}>
                      {pickedOptions.includes(o) && <CheckIcon width={14} height={14} aria-hidden="true" />}
                      {o}
                    </button>
                  ))}
                  <span className="idea-ask-break" />
                  <Button label={pickedOptions.length ? `${pickedOptions.length}개 골라 이어 가기` : '골라서 이어 가기'} variant="primary" size="sm" isDisabled={!pickedOptions.length} clickAction={() => say(reply)} />
                  <Button label="고르지 않고 정리해 줘" variant="ghost" size="sm" clickAction={collect} />
                </div>
              )}
              {!running && !openAsk && (
                <div className="idea-next">
                  <Button label="더 이어 가기" variant="secondary" size="sm" clickAction={() => act(() => api.continueIdeation(info.id))} />
                  <Button label="정리해 줘" variant="secondary" size="sm" clickAction={collect} />
                </div>
              )}
              <div ref={endRef} />
            </div>
            <div className="ws-composer">
              <label htmlFor="idea-say" className="sr-only">
                메시지
              </label>
              <textarea
                id="idea-say"
                className="ws-input"
                rows={2}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={enterToSend(() => say(reply))}
                placeholder={openAsk ? '여러 개 골라도 되고, 직접 적어도 돼요 (Enter 보내기)' : running ? '아무 때나 끼어들어 말해 보세요 (Enter 보내기)' : '하고 싶은 말이나 원하는 방향을 적어 보세요 (Enter 보내기)'}
              />
              <div className="ws-composer-row">
                <span className="ws-hint">{running ? 'AI들이 이야기하는 중' : ''}</span>
                <span className="ws-grow" />
                {running && !text.trim() ? (
                  <button type="button" className="ws-send" aria-label="멈추기" onClick={() => act(() => api.stopIdeation(info.id))}>
                    <StopIcon width={14} height={14} aria-hidden="true" />
                  </button>
                ) : (
                  <button type="button" className="ws-send" aria-label="보내기" onClick={() => say(reply)} disabled={!reply}>
                    <ArrowUpIcon width={16} height={16} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
            {error && <Banner status="error" title={error} />}
        </section>
        <IdeaPanel info={info} wrap={wrap} isLatest={wrap === wraps[wraps.length - 1]} onCollect={canWrap ? collect : undefined} />
      </div>
    </Shell>
  );
}

function IdeaMessage({ m, seat, open, shown, onShow }: { m: IdeationMessage; seat?: Seat; open: boolean; shown: boolean; onShow: () => void }) {
  if (m.from === 'user') {
    return (
      <VStack gap={2} hAlign="end">
        <div className="bubble me chat-mine">{m.text}</div>
      </VStack>
    );
  }
  if (m.from === 'error') {
    return <Banner status={m.limited ? 'warning' : 'info'} title={m.limited ? `${seat?.label ?? 'AI'}가 사용량 한도에 걸렸습니다` : seat ? `${seat.label}의 답을 받지 못했습니다` : m.text} description={seat ? m.text : undefined} />;
  }
  if (m.from === 'wrap') {
    return (
      <div className="idea-wrap">
        <Text weight="semibold">아이디어 {m.ideas?.length ?? 0}개를 모았습니다</Text>
        {m.text && <Text type="supporting" color="secondary">{m.text}</Text>}
        {!shown && (
          <div>
            <Button label="이때 모은 목록 보기" variant="secondary" size="sm" onClick={onShow} />
          </div>
        )}
      </div>
    );
  }
  return (
    <HStack gap={3} align="start">
      <AgentIcon id={seat?.agentId ?? ''} name={seat?.label ?? '?'} size={28} />
      <VStack gap={1} width="100%" style={{ minWidth: 0 }}>
        <Text type="supporting">
          <strong>{seat?.label ?? 'AI'}</strong>
        </Text>
        <div className="bubble chat-md">
          <Markdown>{m.text}</Markdown>
        </div>
        {m.ask && !open && <p className="idea-question">{m.ask.question}</p>}
      </VStack>
    </HStack>
  );
}

// 아이디어를 Markdown 문서로. 고른 것이 있으면 그것만, 없으면 전부 담는다
function ideasMarkdown(info: IdeationInfo, ideas: (Idea & { by?: string })[], recap = '') {
  return [
    `# ${info.title}`,
    `- 주제: ${info.topic}\n- 날짜: ${new Date(info.createdAt).toLocaleDateString('ko-KR')}\n- 참여 AI: ${info.seats.map((s) => s.label).join(', ')}`,
    recap && `## 대화 흐름\n\n${recap}`,
    `## 아이디어 ${ideas.length}개`,
    ...ideas.map((x, i) => [`### ${i + 1}. ${x.title}`, x.summary, x.why && `왜: ${x.why}`, x.by && `제안: ${x.by}`].filter(Boolean).join('\n\n')),
  ]
    .filter(Boolean)
    .join('\n\n') + '\n';
}

function IdeasExport({ info, markdown }: { info: IdeationInfo; markdown: string }) {
  const name = `${info.title.slice(0, 40)} 아이디어`;
  const failed = (e: unknown) => alert(e instanceof Error ? e.message : String(e));
  return (
    <ExportMenu
      title={name}
      markdown={markdown}
      extraItems={[
        { label: 'Markdown 파일 (MD)', onClick: () => saveBlob(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }), `${name}.md`) },
        { label: 'Markdown 복사', onClick: () => navigator.clipboard.writeText(markdown).catch(failed) },
        { label: 'Word 문서 (DOCX)', onClick: () => downloadDocx(markdown, `${name}.docx`).catch(failed) },
      ]}
    />
  );
}

// 오른쪽 '모인 아이디어': 여러 개를 골라 토론으로 넘기거나 문서로 내보낸다. 고른 것이 없으면 전부 내보낸다.
function IdeaPanel({ info, wrap, isLatest, onCollect }: { info: IdeationInfo; wrap?: IdeationMessage; isLatest: boolean; onCollect?: () => Promise<void> }) {
  const { go } = useApp();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const ideas = wrap?.ideas ?? [];
  const seatOf = (key?: string) => info.seats.find((s) => s.key === key);
  const chosen = ideas.filter((x) => picked.has(x.id));
  const all = chosen.length === ideas.length;
  const toggle = (id: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const markdown = ideasMarkdown(
    info,
    (chosen.length ? chosen : ideas).map((x) => ({ ...x, by: seatOf(x.by)?.label })),
    wrap?.text,
  );

  function toDebate() {
    const topic = chosen.length === 1 ? `'${chosen[0].title}' 해 볼 만한가? 어떻게 다듬을까?` : `${info.topic} — 고른 아이디어 ${chosen.length}개 중 무엇을, 어떻게 해 볼까?`;
    const context = [`함께 발굴하기 주제: ${info.topic}`, wrap?.text ? `대화 흐름: ${wrap.text}` : '', '', '[고른 아이디어]', ...chosen.map((x, i) => `${i + 1}. ${x.title}\n   ${x.summary}`)].join('\n');
    sessionStorage.setItem(DEBATE_DRAFT_KEY, JSON.stringify({ topic, context, name: '고른 아이디어' }));
    go('debate');
  }

  return (
    <SidePane id="ideation" label="모인 아이디어">
    <aside className="split-side" aria-label="모인 아이디어">
      <header className="split-head">
        <h2>{isLatest || !wrap ? '모인 아이디어' : '앞서 모은 아이디어'}</h2>
        {ideas.length > 0 && onCollect && isLatest && <Button label="다시 모으기" variant="ghost" size="sm" clickAction={onCollect} />}
        {ideas.length > 0 && <span className="split-note">{ideas.length}개</span>}
      </header>
      {ideas.length ? (
        <>
          <ul className="idea-list">
            {ideas.map((x) => {
              const on = picked.has(x.id);
              const by = seatOf(x.by);
              return (
                <li key={x.id}>
                  <button type="button" role="checkbox" aria-checked={on} onClick={() => toggle(x.id)}>
                    <span className="tick" aria-hidden="true">
                      {on && <CheckIcon width={14} height={14} strokeWidth={3} />}
                    </span>
                    <span className="idea-list-text">
                      <strong>{x.title}</strong>
                      <span>{x.summary}</span>
                    </span>
                    {by && (
                      <span title={`${by.label}가 꺼낸 아이디어`}>
                        <AgentIcon id={by.agentId} name={by.label} size={26} />
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
          <footer className="idea-foot">
            <span className="split-note">{chosen.length ? `${chosen.length}개 선택` : '여러 개 골라도 됩니다. 고르지 않고 내보내면 전부 담깁니다'}</span>
            <button type="button" className="home-link" onClick={() => setPicked(all ? new Set() : new Set(ideas.map((x) => x.id)))}>
              {all ? '선택 해제' : '전체 선택'}
            </button>
            <span className="ws-grow" />
            <IdeasExport info={info} markdown={markdown} />
            <Button label="토론하기" variant="primary" size="sm" onClick={toDebate} isDisabled={!chosen.length} />
          </footer>
        </>
      ) : (
        <div className="idea-none">
          <p>대화에서 나온 아이디어를 여기에 모아 둡니다. 여러 개 골라 토론으로 넘기거나 문서로 내보낼 수 있습니다.</p>
          <Button label="지금까지 나온 아이디어 모으기" variant="secondary" clickAction={onCollect} isDisabled={!onCollect} />
        </div>
      )}
    </aside>
    </SidePane>
  );
}

// 0.4.0~0.4.2 카드 방식 기록: AI마다 따로 낸 아이디어를 읽기 전용으로 보여 주고, 골라서 토론으로 넘길 수 있다
function LegacyRoom({ info }: { info: IdeationInfo }) {
  const { go } = useApp();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const results = info.results ?? [];
  const all = results.flatMap((r) => r.ideas.map((idea) => ({ idea, seat: info.seats.find((x) => x.key === r.seat) })));
  const chosen = all.filter((x) => picked.has(x.idea.id));
  const toggle = (ideaId: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(ideaId)) n.delete(ideaId);
      else n.add(ideaId);
      return n;
    });

  function toDebate() {
    const lines = chosen.map(({ idea, seat }, i) => `${i + 1}. ${idea.title} (${seat?.label ?? 'AI'} 제안)\n   ${idea.summary}${idea.why ? `\n   왜: ${idea.why}` : ''}`);
    const topic = chosen.length === 1 ? `'${chosen[0].idea.title}' 아이디어를 실행할 만한가? 어떻게 다듬을까?` : `${info.topic} — 고른 아이디어 ${chosen.length}개 중 무엇을, 어떻게 조합해 추진할까?`;
    const context = [`아이데이션 주제: ${info.topic}`, info.brief ? `조건: ${info.brief}` : '', '', '[고른 아이디어]', ...lines].join('\n');
    sessionStorage.setItem(DEBATE_DRAFT_KEY, JSON.stringify({ topic, context, name: '고른 아이디어' }));
    go('debate');
  }

  return (
    <Shell title="함께 발굴하기" crumb={info.title} wide>
      <VStack gap={5}>
        <VStack gap={1}>
          <Text as="h1" type="large" weight="bold">
            {info.topic}
          </Text>
          {info.brief && <Text color="secondary">조건: {info.brief}</Text>}
          <Text type="supporting" color="secondary">
            예전 방식(AI마다 따로 낸 아이디어 카드)으로 만든 기록입니다. 아이디어 {all.length}개
          </Text>
        </VStack>
        <Grid columns={{ minWidth: 320 }} gap={6} align="start">
          {info.seats.map((seat, i) => {
            const r = results[i];
            return (
              <VStack key={seat.key} gap={2}>
                <HStack gap={2} align="center">
                  <AgentIcon id={seat.agentId} name={seat.label} size={28} />
                  <Text weight="bold">
                    {seat.label} <Text color="secondary">· {seatTag(seat)}</Text>
                  </Text>
                </HStack>
                {r?.state === 'error' && <Banner status={r.limited ? 'warning' : 'error'} title={r.limited ? '사용량 한도에 걸렸습니다' : '아이디어를 받지 못했습니다'} description={r.error} />}
                {r?.ideas.map((idea) => (
                  <IdeaCard key={idea.id} idea={idea} on={picked.has(idea.id)} onToggle={() => toggle(idea.id)} />
                ))}
              </VStack>
            );
          })}
        </Grid>
        {all.length > 0 && (
          <div className="idea-bar">
            <HStack gap={2} align="center" wrap="wrap">
              <Text>{chosen.length ? `${chosen.length}개 고름` : '카드를 눌러 토론할 아이디어를 고르세요'}</Text>
              <span style={{ flexGrow: 1 }} />
              {chosen.length > 0 && <Button label="선택 해제" variant="ghost" size="sm" onClick={() => setPicked(new Set())} />}
              <IdeasExport info={info} markdown={ideasMarkdown(info, (chosen.length ? chosen : all).map(({ idea, seat }) => ({ ...idea, by: seat?.label })))} />
              <Button label="고른 아이디어로 토론하기" variant="primary" onClick={toDebate} isDisabled={!chosen.length} />
            </HStack>
          </div>
        )}
      </VStack>
    </Shell>
  );
}

function IdeaCard({ idea, on, onToggle }: { idea: Idea; on: boolean; onToggle?: () => void }) {
  const body = (
    <HStack gap={2} align="start">
      <VStack gap={1} style={{ flex: 1, minWidth: 0 }}>
        <Text weight="semibold">{idea.title}</Text>
        <Text type="supporting">{idea.summary}</Text>
        {idea.why && (
          <Text type="supporting" color="secondary">
            왜: {idea.why}
          </Text>
        )}
      </VStack>
      {on && <CheckCircleIcon width={20} height={20} aria-hidden="true" />}
    </HStack>
  );
  if (!onToggle) return <div className="idea-card static">{body}</div>;
  return (
    <button type="button" className={`idea-card${on ? ' on' : ''}`} onClick={onToggle} aria-pressed={on}>
      {body}
    </button>
  );
}
