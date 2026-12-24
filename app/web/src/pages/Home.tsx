// 홈: 하고 싶은 말을 적고 어떻게 할지 고르면 바로 시작한다. 아래에는 하던 일을 이어 가는 목록.
import { useEffect, useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Banner } from '@astryxdesign/core/Banner';
import { ArrowUpIcon, ChatBubbleLeftRightIcon, ChatBubbleOvalLeftEllipsisIcon, ChevronRightIcon, DocumentTextIcon, LightBulbIcon, PlusIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { api, IMAGE_ACCEPT, isImageFile, readFileBase64, toUploads, type HistoryEntry } from '../api';
import { Shell } from '../components/Shell';
import { AgentIcon } from '../components/AgentIcon';
import { DOC_ACCEPT } from '../components/Attachments';
import { useLibrary } from '../components/Library';
import { holdStart, useDroppedFiles, usePastedImages } from '../drop';
import { defaultPicks, MAX_SEATS, savePicks, toSeats } from '../ideaSeats';
import { useApp, usableAgents } from '../state';

const KIND_LABEL = { debate: '토론', review: '리뷰', chat: '작업실', ideation: '함께 발굴하기' } as const;
const RESUME_DAYS = 7; // 정리 전 아이데이션은 최근 일주일 것만
const MAX_FILES = 6;

type Mode = 'ideation' | 'debate' | 'review' | 'chat';

// takes: 이 방식이 받을 수 있는 첨부
const MODES: { id: Mode; label: string; icon: typeof LightBulbIcon; placeholder: string; hint: string; takes: { docs: boolean; images: boolean } }[] = [
  {
    id: 'ideation',
    label: '함께 발굴하기',
    icon: LightBulbIcon,
    placeholder: '예: 이번 주말 팀 워크숍에서 할 만한 거 없을까?',
    hint: 'AI들이 단톡방처럼 아이디어를 주고받다가, 방향이 갈리면 물어봅니다.',
    takes: { docs: true, images: false },
  },
  {
    id: 'debate',
    label: '함께 생각하기',
    icon: ChatBubbleLeftRightIcon,
    placeholder: '예: B2B 고객 요금제를 사용량 기반으로 바꿔야 할까?',
    hint: 'AI들이 라운드를 돌며 서로 반박하고, 사회자가 결론을 정리합니다. 참가자는 다음 화면에서 정합니다.',
    takes: { docs: true, images: true },
  },
  {
    id: 'review',
    label: '함께 검토하기',
    icon: DocumentTextIcon,
    placeholder: '중점적으로 볼 점을 적어 보세요. 문서는 +로 붙이거나 끌어다 놓으세요.',
    hint: '문서를 올리면 AI들이 검토하고, 고른 의견만 복사본에 반영합니다. 리뷰어는 다음 화면에서 정합니다.',
    takes: { docs: true, images: true },
  },
  {
    id: 'chat',
    label: '작업실',
    icon: ChatBubbleOvalLeftEllipsisIcon,
    placeholder: '예: 동네 카페 단골 서비스 아이디어를 기획서 초안으로 정리해줘',
    hint: '고른 AI가 작업 폴더에서 문서를 직접 만들고 고칩니다. 믿을 수 없는 문서는 맡기지 마세요.',
    takes: { docs: false, images: true },
  },
];

// 하던 일 상태: 멈춘 것, 사용자 차례인 것, AI가 하고 있는 것
function resumeState(h: HistoryEntry) {
  if (h.interrupted) return { label: '중단됨', live: false };
  if (h.waiting) return { label: h.kind === 'review' ? '의견을 고를 차례' : '이야기 중', live: false };
  return { label: '진행 중', live: true };
}

// '이어 하기': 진행 중·중단됨·사용자 차례인 작업을 최근 것부터 3개까지
function ResumeList() {
  const { history } = useApp();
  const since = Date.now() - RESUME_DAYS * 86400000;
  const list = (history ?? [])
    .filter((h) => h.running || h.interrupted || (h.waiting && (h.kind !== 'ideation' || Date.parse(h.createdAt) > since)))
    .slice(0, 3);
  if (!list.length) return null;
  return (
    <section className="home-resume" aria-labelledby="home-resume-title">
      <h2 id="home-resume-title">이어 하기</h2>
      {list.map((h) => {
        const st = resumeState(h);
        return (
          <a key={h.id} className="home-resume-row" href={`#/${h.kind}/${h.id}`}>
            <span className="home-resume-ais">
              {h.agents.slice(0, 3).map((a) => (
                <AgentIcon key={a.id} id={a.id} name={a.label} size={24} />
              ))}
            </span>
            <strong title={h.title}>{h.title}</strong>
            <span className="home-resume-kind">{KIND_LABEL[h.kind]}</span>
            <span className={`home-resume-state${st.live ? ' live' : ''}`}>{st.label}</span>
            <ChevronRightIcon width={16} height={16} aria-hidden="true" />
          </a>
        );
      })}
    </section>
  );
}

export function Home() {
  const { agents, go } = useApp();
  const usable = usableAgents(agents);
  const lib = useLibrary();
  const [mode, setMode] = useState<Mode>('ideation');
  const [text, setText] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [chosen, setPicks] = useState<string[]>([]); // 함께 발굴하기에 앉힐 AI
  const [solo, setSolo] = useState<string | null>(null); // 작업실에서 대화할 AI
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const m = MODES.find((x) => x.id === mode)!;
  const chatAgent = usable.find((a) => a.id === solo) ?? usable[0];

  // 홈 위에 뜬 설정에서 연결을 끊은 AI는 뺀다
  const picks = chosen.filter((id) => usable.some((a) => a.id === id));
  const usableKey = usable.map((a) => a.id).join();
  useEffect(() => {
    if (!picks.length && usable.length) setPicks(defaultPicks(usable));
  }, [usableKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const accepts = (f: File) => (isImageFile(f) ? m.takes.images : m.takes.docs);
  // 검토는 한 번에 문서 하나만 본다 (이미지는 함께)
  const reviewDoc = files.find((f) => !isImageFile(f));
  const fits = (f: File) => accepts(f) && (mode !== 'review' || isImageFile(f) || f === reviewDoc);
  // 끌어다 놓은 파일: 지금 고른 방식이 받지 못하는 것이 있으면 문서와 이미지를 다 받는 검토로 바꾼다
  useDroppedFiles((dropped) => {
    setFiles((list) => [...list, ...dropped].slice(0, MAX_FILES));
    if (!dropped.every(accepts)) setMode('review');
  });
  usePastedImages(m.takes.images ? (imgs) => setFiles((list) => [...list, ...imgs].slice(0, MAX_FILES)) : null);

  const sendable = files.filter(fits);
  const needsText = mode !== 'review';
  const blocked = sending || !usable.length || (needsText ? !text.trim() : !text.trim() && !sendable.length) || (mode === 'ideation' && !picks.length);

  function toggle(id: string) {
    if (mode === 'chat') return setSolo(id);
    const next = picks.includes(id) ? picks.filter((x) => x !== id) : [...picks, id].slice(-MAX_SEATS);
    setPicks(next);
    savePicks(next);
  }

  async function start() {
    if (blocked) return;
    setError(null);
    if (mode === 'debate' || mode === 'review') {
      holdStart(text.trim(), sendable);
      go(mode);
      return;
    }
    setSending(true);
    try {
      if (mode === 'chat') {
        const { id } = await api.startChat({ seat: { agentId: chatAgent.id, model: '', label: chatAgent.name, persona: null }, text, images: await toUploads(sendable) });
        go(`chat/${id}`);
        return;
      }
      let context = '';
      for (const f of sendable) context += `## ${f.name}\n${(await api.parseFile(f.name, await readFileBase64(f))).text}\n\n`;
      const { id } = await api.startIdeation({ topic: text, seats: toSeats(picks, usable), context: context + lib.context });
      go(`ideation/${id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSending(false);
    }
  }

  return (
    <Shell title="홈" bare>
      <div className="home">
        <div className="home-main">
          <img className="brand-mark home-mark" src="/grusoop-char.png" width={96} height={96} alt="" />
          <h1>무엇을 함께 논의할까요?</h1>
          {agents && !usable.length ? (
            <Banner
              status="warning"
              title="연결된 AI가 없습니다"
              description="Claude·Codex 같은 AI를 설치하거나 로그인하면 바로 시작할 수 있습니다."
              endContent={<Button label="AI 연결하기" variant="primary" size="sm" onClick={() => go('settings/agents')} />}
            />
          ) : (
            <>
              <div className="home-box">
                <label htmlFor="home-input" className="sr-only">
                  {m.label}에 보낼 내용
                </label>
                <textarea
                  id="home-input"
                  ref={inputRef}
                  rows={2}
                  value={text}
                  autoFocus
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    // 한글 조합 중의 Enter는 글자를 확정하는 것이라 보내지 않는다
                    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
                    e.preventDefault();
                    start();
                  }}
                  placeholder={m.placeholder}
                />
                {files.length > 0 && (
                  <ul className="home-files" aria-label="붙인 파일">
                    {files.map((f, i) => (
                      <li key={`${f.name}-${i}`} className={fits(f) ? undefined : 'off'}>
                        <span>{f.name}</span>
                        <button type="button" aria-label={`${f.name} 빼기`} onClick={() => setFiles(files.filter((_, j) => j !== i))}>
                          <XMarkIcon width={14} height={14} aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="home-box-row">
                  <input
                    ref={fileRef}
                    type="file"
                    hidden
                    multiple
                    accept={[m.takes.docs && DOC_ACCEPT, m.takes.images && IMAGE_ACCEPT].filter(Boolean).join(',')}
                    onChange={(e) => {
                      const chosen = [...(e.target.files ?? [])];
                      setFiles((list) => [...list, ...chosen].slice(0, MAX_FILES));
                      e.target.value = '';
                    }}
                  />
                  <button type="button" className="ws-icon" aria-label="파일 붙이기" title="파일 붙이기" onClick={() => fileRef.current?.click()} disabled={files.length >= MAX_FILES}>
                    <PlusIcon width={20} height={20} aria-hidden="true" />
                  </button>
                  {(mode === 'ideation' || mode === 'chat') && (
                    <div className="home-ais" role="group" aria-label={mode === 'chat' ? '대화할 AI' : `이야기할 AI (최대 ${MAX_SEATS}명)`}>
                      {usable.map((a) => {
                        const on = mode === 'chat' ? a.id === chatAgent?.id : picks.includes(a.id);
                        return (
                          <button key={a.id} type="button" aria-pressed={on} aria-label={a.name} title={a.name} onClick={() => toggle(a.id)}>
                            <AgentIcon id={a.id} name={a.name} size={30} />
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <button type="button" className="home-link" onClick={() => go('settings/agents')}>
                    AI 연결 관리
                  </button>
                  <span className="ws-grow" />
                  <button type="button" className="ws-send" aria-label="시작" onClick={start} disabled={blocked}>
                    <ArrowUpIcon width={18} height={18} aria-hidden="true" />
                  </button>
                </div>
              </div>
              <div className="home-modes" role="group" aria-label="어떻게 할까요">
                {MODES.map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={mode === id}
                    onClick={() => {
                      setMode(id);
                      inputRef.current?.focus();
                    }}
                  >
                    <Icon width={18} height={18} aria-hidden="true" />
                    {label}
                  </button>
                ))}
              </div>
              <p className="home-hint">
                {sendable.length < files.length ? mode === 'review' ? '검토는 한 번에 문서 하나만 봅니다. 흐리게 보이는 문서는 빼고 시작합니다.' : `${m.label}에서는 흐리게 보이는 파일을 쓸 수 없어 빼고 시작합니다.` : m.hint}
                {mode === 'ideation' && lib.picked.length > 0 && ` 자료함의 기본 자료 ${lib.picked.length}개를 함께 보냅니다.`}
              </p>
            </>
          )}
          {error && <Banner status="error" title="시작하지 못했습니다" description={error} />}
        </div>
        <ResumeList />
      </div>
    </Shell>
  );
}
