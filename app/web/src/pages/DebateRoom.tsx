import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { Token } from '@astryxdesign/core/Token';
import { TextArea } from '@astryxdesign/core/TextArea';
import { Selector } from '@astryxdesign/core/Selector';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { Banner } from '@astryxdesign/core/Banner';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { ArrowUpIcon, ArrowUpOnSquareIcon } from '@heroicons/react/24/outline';
import { IconButton } from '@astryxdesign/core/IconButton';
import { XMarkIcon } from '@heroicons/react/24/outline';
import { api, chooseFolder, isImageFile, readFileBase64, seatTag, toUploads, downloadDocx, REVIEW_DRAFT_KEY, subscribe, viewFor, type AgentView, type Conclusion, type DebateSummary, type DecisionMark, type DraftSet, type FromReview, type ImageRef, type JiraTicket, type QnaSet, type Seat, type TranscriptEntry } from '../api';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { ChatBubbleOvalLeftEllipsisIcon, CommandLineIcon } from '@heroicons/react/24/outline';
import { useApp, usableAgents } from '../state';
import { Shell } from '../components/Shell';
import { AgentIcon } from '../components/AgentIcon';
import { AgentModelPicker, emptySeat, seatsReady } from '../components/SeatPicker';
import { SummaryView, Transcript, type TurnError } from '../components/Views';
import { ShareDialog, type ShareSource } from '../components/ShareDialog';
import { CompareView } from '../components/CompareView';
import { ExportMenu } from '../components/ExportMenu';
import { AttachBar, ImageStrip } from '../components/Attachments';
import { useDroppedFiles } from '../drop';
import { downloadPdf } from '../pdf';
import { copyText, onePagerMarkdown, QnaPanel, summaryText } from '../components/DebateExtras';
import { SidePane } from '../components/Panes';

type DebateEvent =
  | { type: 'round'; round: number }
  | { type: 'turn-start'; round: number; participant: string }
  | { type: 'turn'; round: number; participant: string; text: string; summary?: string | null; reply?: boolean }
  | { type: 'turn-error'; round: number; participant: string; message: string; limited?: boolean }
  | { type: 'moderating'; round: number }
  | ({ type: 'moderator' } & TranscriptEntry)
  | { type: 'seat-replaced'; key: string; seat: Seat }
  | { type: 'participants'; participants: Seat[] }
  | { type: 'renamed'; title: string }
  | { type: 'user'; round: number; text: string; to?: string | null; continuation?: boolean }
  | { type: 'continued'; previous: DebateSummary | null; fromRound: number; rounds: number; images?: ImageRef[] }
  | { type: 'summary-start' }
  | { type: 'summary'; summary: DebateSummary }
  | { type: 'done' }
  | { type: 'interrupted' }
  | { type: 'resumed' }
  | { type: 'error'; message: string };

interface Base {
  topic: string;
  participants: Seat[];
  rounds: number;
  moderator?: Seat;
  order?: 'sequential' | 'parallel' | 'moderated';
  images?: ImageRef[];
  drafts?: DraftSet | null;
  qna?: QnaSet | null;
  conclusions?: Conclusion[];
  fromReview?: FromReview | null;
}

const EXTRA_ROUNDS = [1, 2, 3];

// 결론이 마음에 들지 않을 때: 아쉬운 점을 적고 라운드를 더 돌린 뒤 다시 정리한다
function ContinueCard({ id, participants }: { id: string; participants: Seat[] }) {
  const { agents } = useApp();
  const usable = usableAgents(agents);
  const [direction, setDirection] = useState('');
  const [rounds, setRounds] = useState(1);
  const [error, setError] = useState<string | null>(null);
  // 참가자 바꾸기: 열면 지금 참가자로 시작해 AI·모델·관점을 바꾸거나 빼고 더한다
  const [seats, setSeats] = useState<Seat[] | null>(null);
  const current = participants.filter((p) => !p.left);
  const [docs, setDocs] = useState<File[]>([]);
  const [images, setImages] = useState<File[]>([]);
  // 이어서 토론할 때도 끌어다 놓은 파일을 받는다 (이미지는 이미지로, 나머지는 자료로)
  useDroppedFiles((dropped) => {
    const imgs = dropped.filter(isImageFile);
    if (imgs.length) setImages((list) => [...list, ...imgs].slice(0, 6));
    const more = dropped.filter((f) => !isImageFile(f));
    if (more.length) setDocs((list) => [...list, ...more]);
  });
  return (
    <Card padding={4} variant="muted">
      <VStack gap={3}>
        <Text as="h2" weight="bold">
          토론 이어가기
        </Text>
        <Text type="supporting" color="secondary">
          결론이 마음에 들지 않으면 무엇이 아쉬운지 적고 라운드를 더 진행하세요. 참가자들이 그 점을 중심으로 다시 토론하고 사회자가 새로 정리합니다. 지금 결론은 '이전 결론'으로 남습니다.
        </Text>
        <TextArea
          label="무엇이 아쉬웠나요"
          value={direction}
          onChange={setDirection}
          rows={3}
          placeholder="예: 비용 근거가 약해요. 경쟁사 사례와 단계별 도입안을 더 구체적으로 다뤄 주세요."
        />
        <HStack gap={2} align="center" wrap="wrap">
          <Text type="supporting" color="secondary">
            더 진행할 라운드
          </Text>
          {EXTRA_ROUNDS.map((r) => (
            <Token key={r} label={`${r}라운드`} color={rounds === r ? 'blue' : 'default'} onClick={() => setRounds(r)} />
          ))}
          <span style={{ flexGrow: 1 }} />
          <Button
            label="이어서 토론"
            variant="primary"
            isDisabled={Boolean(seats && (seats.length < 2 || !seatsReady(seats)))}
            clickAction={async () => {
              setError(null);
              try {
                let context = '';
                for (const f of docs) context += `\n## ${f.name}\n${(await api.parseFile(f.name, await readFileBase64(f))).text}\n`;
                await api.continueDebate(id, rounds, direction, seats ?? undefined, { context, images: await toUploads(images) });
                setDocs([]);
                setImages([]);
              } catch (e) {
                setError(e instanceof Error ? e.message : String(e));
              }
            }}
          />
        </HStack>
        <AttachBar label="더할 자료" docs={docs} onDocs={setDocs} images={images} onImages={setImages} seats={current} />
        {seats === null ? (
          <div>
            <Button label="참가자 바꾸기" variant="ghost" size="sm" onClick={() => setSeats(current.map((p) => ({ ...p })))} />
          </div>
        ) : (
          <VStack gap={2}>
            <Text type="supporting" color="secondary">
              AI·모델·관점을 바꾸거나 참가자를 빼고 더할 수 있습니다. 새 참가자는 앞선 토론과 결론을 읽고 들어오고, 뺀 참가자의 발언은 그대로 남습니다.
            </Text>
            {seats.map((s2, i) => (
              <HStack key={s2.key ?? `new-${i}`} gap={2} align="center">
                <AgentModelPicker seat={s2} onChange={(n) => setSeats(seats.map((x, j) => (j === i ? { ...n, key: x.key } : x)))} labelPrefix={`참가자 ${i + 1}`} />
                <IconButton
                  label={`참가자 ${i + 1} 빼기`}
                  variant="secondary"
                  icon={<XMarkIcon width={14} height={14} />}
                  isDisabled={seats.length <= 2}
                  onClick={() => setSeats(seats.filter((_, j) => j !== i))}
                />
              </HStack>
            ))}
            <HStack gap={2}>
              {seats.length < 6 && usable.length > 0 && (
                <Button
                  label="+ 참가자 추가"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setSeats([...seats, emptySeat()]);
                  }}
                />
              )}
              <Button label="바꾸지 않기" variant="ghost" size="sm" onClick={() => setSeats(null)} />
            </HStack>
          </VStack>
        )}
        {error && <Banner status="error" title="이어서 토론하지 못했습니다" description={error} />}
      </VStack>
    </Card>
  );
}

// 이어서 토론하기 전의 결론들. 접어 두고 필요할 때 펼쳐 본다.
function PreviousConclusions({ conclusions, participants }: { conclusions: Conclusion[]; participants: Seat[] }) {
  if (!conclusions.length) return null;
  return (
    <VStack gap={2}>
      <Text color="secondary">이전 결론</Text>
      {conclusions.map((c, i) => (
        <details key={i} className="prev-conclusion">
          <summary>
            <strong>결론 {i + 1}</strong> · 라운드 {c.afterRound}까지
            {c.summary?.recommendation ? ` · ${c.summary.recommendation}` : ''}
          </summary>
          <div className="prev-conclusion-body">{c.summary ? <SummaryView summary={c.summary} participants={participants} /> : null}</div>
        </details>
      ))}
    </VStack>
  );
}

// 발언이 막힌 참가자(또는 사회자)를 다른 AI로 바꾼다. 다음 차례부터 바뀐 AI가 말한다.
function SeatSwap({ id, error, seat }: { id: string; error: TurnError; seat?: Seat }) {
  const [open, setOpen] = useState(Boolean(error.limited));
  const [next, setNext] = useState<Seat>({ agentId: seat?.agentId ?? '', model: '', label: seat?.label ?? '', persona: null });
  const [done, setDone] = useState(false);
  if (done) return <Text type="supporting">바꿨습니다. 다음 차례부터 적용됩니다.</Text>;
  if (!open) return <Button label="다른 AI로 바꾸기" variant="secondary" size="sm" onClick={() => setOpen(true)} />;
  return (
    <VStack gap={2}>
      <AgentModelPicker seat={next} onChange={setNext} labelPrefix="바꿀" withPersona={false} />
      <Button
        label="이 AI로 바꾸기"
        variant="secondary"
        size="sm"
        isDisabled={!next.agentId}
        clickAction={async () => {
          await api.replaceDebateSeat(id, error.participant, { ...next, persona: seat?.persona ?? null });
          setDone(true);
        }}
      />
    </VStack>
  );
}

const lastOf = <T,>(list: T[], fn: (x: T) => boolean) => [...list].reverse().find(fn);

// 진행 중 가운데 무대: 가장 최근 발언을 크게 보여 주고, 지금 쓰는 AI를 위에 알린다
function Stage({ base, turn, speakers, moderating, summarizing }: { base: Base; turn?: TranscriptEntry; speakers: string[]; moderating: number | null; summarizing: boolean }) {
  const writers = base.participants.filter((p) => speakers.includes(p.key!));
  const writer = writers[0];
  const seat = turn ? base.participants.find((p) => p.key === turn.speaker) : writer;
  const now = summarizing
    ? '사회자가 토론을 정리하고 있습니다'
    : moderating
      ? `사회자가 라운드 ${moderating - 1}을 정리하고 다음 질문을 정하고 있습니다`
      : writer
        ? `${writers.map((w) => w.label).join(', ')}가 말하는 중`
        : null;
  return (
    <section className="stage" aria-label="방금 나온 발언">
      {now && (
        <div className="stage-now" role="status">
          <span className="side-live" aria-hidden="true" />
          {!summarizing && !moderating && writers.map((w) => <AgentIcon key={w.key} id={w.agentId} name={w.label} size={20} />)}
          {now}
        </div>
      )}
      {seat && (
        <header className="stage-head">
          <AgentIcon id={seat.agentId} name={seat.label} size={52} />
          <span>
            <strong>{seat.label}</strong>
            <span>{seatTag(seat)}</span>
          </span>
          {turn && <span className="split-note">라운드 {turn.round}{turn.reply ? ' · 질문에 답변' : ''}</span>}
        </header>
      )}
      {turn ? (
        <>
          {turn.summary && <h2>{turn.summary}</h2>}
          <p className="stage-text">{turn.text}</p>
        </>
      ) : (
        <VStack gap={3}>
          <Skeleton width="80%" height={24} index={0} />
          <Skeleton width="60%" height={12} index={1} />
          <Skeleton width="70%" height={12} index={2} />
        </VStack>
      )}
    </section>
  );
}

// 오른쪽 '지금까지 정리': 결론이 나왔으면 합의·쟁점, 사회자 진행이면 사회자의 마지막 정리, 아니면 참가자마다 마지막 주장 한 줄
function SoFar({ base, transcript, summary }: { base: Base; transcript: TranscriptEntry[]; summary: DebateSummary | null }) {
  if (summary && !summary.error) {
    const agreed = summary.agreements ?? [];
    const open = summary.disagreements ?? [];
    if (!agreed.length && !open.length) return null;
    return (
      <div className="so-far">
        <h2>결론 한눈에</h2>
        {agreed.length > 0 && (
          <div>
            <h3 className="ok">합의한 점</h3>
            <p>{agreed[0]}</p>
            {agreed.length > 1 && <small>외 {agreed.length - 1}개</small>}
          </div>
        )}
        {open.length > 0 && (
          <div>
            <h3>의견이 갈린 점</h3>
            <p>{open[0].issue}</p>
            {open.length > 1 && <small>외 {open.length - 1}개</small>}
          </div>
        )}
      </div>
    );
  }
  const note = lastOf(transcript, (t) => t.speaker === 'moderator');
  const claims = base.participants
    .map((p) => ({ p, claim: lastOf(transcript, (t) => t.speaker === p.key && Boolean(t.summary))?.summary }))
    .filter((x) => x.claim);
  if (!note && !claims.length) return null;
  return (
    <div className="so-far">
      <h2>지금까지 정리</h2>
      {note && (
        <div>
          <h3 className="ok">사회자 정리</h3>
          <p>{note.text}</p>
        </div>
      )}
      {claims.map(({ p, claim }) => (
        <div key={p.key}>
          <h3>{p.label}의 주장</h3>
          <p>{claim}</p>
        </div>
      ))}
    </div>
  );
}

// 토론 결과를 문서(마크다운)로 옮긴다
function toMarkdown(base: Base, transcript: TranscriptEntry[], summary: DebateSummary | null) {
  const name = (k: string) => base.participants.find((p) => p.key === k);
  const lines = [`# ${base.topic}`, ''];
  if (summary && !summary.error) {
    lines.push('## 추천안', summary.recommendation ?? '', '', summary.rationale ?? '', '');
    lines.push('## 합의점', ...(summary.agreements ?? []).map((a) => `- ${a}`), '');
    lines.push('## 다음 할 일', ...(summary.nextActions ?? []).map((a) => `- ${a}`), '');
    if (summary.disagreements?.length) {
      lines.push('## 의견이 갈린 부분');
      for (const d of summary.disagreements) {
        lines.push(`- **${d.issue}**`, ...Object.entries(d.positions ?? {}).map(([k, v]) => `  - ${k}: ${v}`));
      }
      lines.push('');
    }
  }
  (base.conclusions ?? []).forEach((c, i) => {
    if (!c.summary || c.summary.error) return;
    lines.push(`## 이전 결론 ${i + 1} (라운드 ${c.afterRound}까지)`, c.summary.recommendation ?? '', '', c.summary.rationale ?? '', '');
    if (c.direction) lines.push(`이어서 토론한 이유: ${c.direction}`, '');
  });
  lines.push('## 토론 내용');
  for (const t of transcript) {
    const p = name(t.speaker);
    if (t.speaker === 'moderator') {
      const asks = (t.questions ?? []).filter((q) => q.question).map((q) => `  - ${name(q.to)?.label}에게: ${q.question}`);
      lines.push(`**사회자 정리 (라운드 ${t.round} 시작 전)**: ${t.text}`, ...asks, '');
    } else if (t.speaker === 'user') {
      const to = t.continuation ? ' · 이어서 토론 요청' : t.to ? ` → ${name(t.to)?.label}에게 질문` : '';
      lines.push(`**나${to} (라운드 ${t.round})**: ${t.text}`, '');
    } else {
      const reply = t.reply ? ', 질문에 답변' : '';
      lines.push(`**${p?.label} · ${seatTag(p)} (라운드 ${t.round}${reply})**${t.summary ? ` — ${t.summary}` : ''}`, '', t.text, '');
    }
  }
  return lines.join('\n');
}

export function DebateRoom({ id }: { id: string }) {
  const { refreshHistory, go, agents, history } = useApp();
  // 기록 제목(AI가 줄인 제목·사용자가 바꾼 이름). 공유·내보내기 제목과 파일 이름에 쓴다 (없으면 주제 그대로)
  const recordTitle = history.find((h) => h.id === id)?.title?.trim() || null;
  const usable = usableAgents(agents);
  const [base, setBase] = useState<Base | null>(null);
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [errors, setErrors] = useState<TurnError[]>([]);
  const [moderating, setModerating] = useState<number | null>(null);
  const [writers, setWriters] = useState<Seat[]>([]);
  const [drafts, setDrafts] = useState<DraftSet | null>(null);
  const [conclusions, setConclusions] = useState<Conclusion[]>([]);
  const [speakers, setSpeakers] = useState<string[]>([]); // 지금 말하는 참가자 (동시에 말하는 토론은 여럿)
  const doneSpeaking = (key: string) => setSpeakers((list) => list.filter((k) => k !== key));
  const [round, setRound] = useState(0);
  const [phase, setPhase] = useState<'running' | 'summarizing' | 'interrupted' | 'done' | 'missing'>('running');
  const [summary, setSummary] = useState<DebateSummary | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [say, setSay] = useState('');
  const [sayTo, setSayTo] = useState('all');
  const [drafting, setDrafting] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [resuming, setResuming] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null); // 이어서 진행·지금 끝내기 요청이 실패했을 때
  const [use, setUse] = useState<'draft' | 'cli' | 'qna' | 'export'>('draft'); // 토론 결과 활용 방법
  const [qna, setQna] = useState<QnaSet | null>(null);
  // 결정 상태·다음 할 일 체크·만든 Jira 티켓 (의사결정 로그와 같은 저장소)
  const [mark, setMark] = useState<DecisionMark | null>(null);
  const [copied, setCopied] = useState<'ok' | 'fail' | null>(null);
  // 저장된 체크 상태를 다 읽기 전에는 체크를 막는다 (늦게 온 응답이 방금 한 체크를 덮지 않게)
  const [markReady, setMarkReady] = useState(false);
  // 토론을 이어가면 1 늘린다. 이전 결론으로 만들던 예상 질문이 늦게 와도 버린다.
  const conclusionGen = useRef(0);

  useEffect(() => {
    let gone = false;
    setMark(null);
    setMarkReady(false);
    api
      .decision(id)
      .then((m) => !gone && setMark(m))
      .catch(() => {})
      .finally(() => !gone && setMarkReady(true));
    return () => {
      gone = true;
    };
  }, [id]);

  const emptyMark: DecisionMark = { status: 'open', memo: '', done: [], tickets: {} };

  // 저장에 실패하면 화면을 저장된 상태로 다시 맞춘다 (연달아 누른 다른 체크까지 되돌리지 않게 서버에서 다시 읽는다)
  const resyncMark = () =>
    api
      .decision(id)
      .then(setMark)
      .catch(() => {});

  function toggleAction(i: number, on: boolean) {
    const cur = mark ?? emptyMark;
    const done = on ? [...new Set([...cur.done, i])] : cur.done.filter((n) => n !== i);
    setMark({ ...cur, done });
    api.saveDecision(id, { done }).catch((e) => {
      setActionError(`할 일 체크를 저장하지 못했습니다. ${e instanceof Error ? e.message : String(e)}`);
      resyncMark();
    });
  }

  // 만들기 시작한 때의 결론과 지금 결론이 같을 때만 받는다
  const qnaSetter = (gen: number) => (q: QnaSet) => {
    if (gen === conclusionGen.current) setQna(q);
  };

  function addTickets(byIndex: Record<string, JiraTicket>) {
    setMark((m) => ({ ...(m ?? emptyMark), tickets: { ...(m?.tickets ?? {}), ...byIndex } }));
    api.saveDecision(id, { tickets: byIndex }).catch((e) => {
      setActionError(`Jira 티켓은 만들었지만 할 일에 연결하지 못했습니다. ${e instanceof Error ? e.message : String(e)}`);
      resyncMark();
    });
  }

  useEffect(() => {
    let closed = false;
    // 서버가 진행 중인 토론을 갖고 있으면 실시간으로, 아니면 저장된 기록에서 불러온다
    api
      .debate(id)
      .then((info) => {
        if (closed) return;
        setBase(info);
        setDrafts(info.drafts);
        setQna(info.qna ?? null);
        // 스트림은 지난 이벤트부터 다시 보낸다. 이미 끝난 '이어가기'를 다시 받으면 지금 불러온 초안·질문·체크를 지우면 안 된다.
        seen.pastContinues = info.conclusions?.length ?? 0;
        const unsub = subscribe<DebateEvent>(`/api/debates/${id}/stream`, onEvent, () => setPhase('missing'));
        cleanup = unsub;
      })
      .catch(async () => {
        try {
          const rec = await api.historyRecord(id);
          const d = rec.data as unknown as Base & { transcript: TranscriptEntry[]; summary: DebateSummary };
          setBase(d);
          setDrafts(d.drafts ?? null);
          setQna(d.qna ?? null);
          setConclusions(d.conclusions ?? []);
          setTranscript(d.transcript);
          setSummary(d.summary);
          setPhase('done');
        } catch {
          setPhase('missing');
        }
      });
    let cleanup = () => {};
    const seen = { turns: [] as TranscriptEntry[], conclusions: [] as Conclusion[], continues: 0, pastContinues: 0 };
    function onEvent(e: DebateEvent) {
      switch (e.type) {
        case 'round':
          setRound(e.round);
          break;
        case 'turn-start':
          setSpeakers((list) => [...list.filter((k) => k !== e.participant), e.participant]);
          setModerating(null);
          break;
        case 'moderating':
          setModerating(e.round);
          break;
        case 'moderator': {
          const { type: _t, ...entry } = e;
          void _t;
          seen.turns = [...seen.turns, entry];
          setTranscript(seen.turns);
          setModerating(null);
          break;
        }
        case 'renamed':
          refreshHistory();
          break;
        case 'seat-replaced':
          setBase((b) =>
            b &&
            (e.key === 'moderator'
              ? { ...b, moderator: e.seat }
              : { ...b, participants: b.participants.map((p) => (p.key === e.key ? e.seat : p)) }),
          );
          break;
        case 'participants':
          setBase((b) => b && { ...b, participants: e.participants });
          break;
        case 'turn':
          seen.turns = [...seen.turns, { round: e.round, speaker: e.participant, text: e.text, summary: e.summary, reply: e.reply }];
          setTranscript(seen.turns);
          doneSpeaking(e.participant);
          break;
        case 'user':
          seen.turns = [...seen.turns, { round: e.round, speaker: 'user', text: e.text, to: e.to ?? undefined, continuation: e.continuation }];
          setTranscript(seen.turns);
          break;
        case 'continued':
          // 지금 결론을 '이전 결론'으로 옮기고 다시 진행 중으로 돌아간다
          if (e.previous) seen.conclusions = [...seen.conclusions, { summary: e.previous, afterRound: e.fromRound - 1 }];
          setConclusions(seen.conclusions);
          setSummary(null);
          seen.continues += 1;
          if (seen.continues > seen.pastContinues) {
            // 지금 막 이어간 것: 앞선 결론으로 만든 초안·질문·체크를 비운다 (서버도 같이 비운다)
            setDrafts(null);
            setQna(null);
            conclusionGen.current += 1;
            setMark((m) => m && { ...m, done: [], tickets: {} });
          }
          setErrors([]);
          setFatal(null);
          setStopping(false);
          if (e.images) setBase((b) => b && { ...b, images: e.images });
          setPhase('running');
          setBase((b) => b && { ...b, rounds: e.rounds });
          refreshHistory();
          break;
        case 'turn-error':
          setErrors((x) => [...x, e]);
          doneSpeaking(e.participant);
          setModerating(null);
          break;
        case 'summary-start':
          setPhase('summarizing');
          setSpeakers([]);
          break;
        case 'summary':
          setSummary(e.summary);
          break;
        case 'done':
          setPhase('done');
          refreshHistory();
          break;
        case 'interrupted':
          setPhase('interrupted');
          setSpeakers([]);
          break;
        case 'resumed':
          // 멈추기 전에 실패한 발언은 이어서 진행할 때 다시 시도한다
          setPhase('running');
          setErrors([]);
          setFatal(null);
          setStopping(false);
          setResuming(false);
          break;
        case 'error':
          setFatal(e.message);
          setPhase('interrupted');
          setSpeakers([]);
          break;
      }
    }
    return () => {
      closed = true;
      cleanup();
    };
  }, [id]);

  const shareSource: ShareSource | null = useMemo(
    () =>
      base && {
        localId: id,
        kind: 'debate',
        title: recordTitle ?? base.topic,
        meta: `참가자 ${base.participants.length}명 · ${base.rounds}라운드`,
        data: { topic: base.topic, participants: base.participants, transcript, summary, conclusions },
      },
    [base, id, transcript, summary, conclusions, recordTitle],
  );

  async function send() {
    if (!say.trim()) return;
    const text = say;
    setSay('');
    setActionError(null);
    try {
      await api.interject(id, text, sayTo === 'all' ? null : sayTo);
    } catch (e) {
      // 보내지 못했으면 쓴 글을 돌려 놓는다
      setSay((v) => v || text);
      setActionError(e instanceof Error ? e.message : String(e));
    }
  }

  useEffect(() => {
    if (writers.length || !usable.length || !base) return;
    const first = base.moderator ?? { agentId: usable[0].id, model: '', label: usable[0].name };
    setWriters([{ agentId: first.agentId, model: first.model ?? '', label: first.label }]);
  }, [usable.length, base]); // eslint-disable-line react-hooks/exhaustive-deps

  // 결론으로 기획 문서 초안을 쓴다. 쓴 AI가 하나면 바로 리뷰 화면으로, 여럿이면 비교해 고른다.
  async function draft() {
    setDrafting(true);
    setDraftError(null);
    try {
      const set = await api.drafts(id, writers);
      const ok = set.drafts.filter((d) => d.text);
      if (set.drafts.length === 1 && ok.length === 1) {
        startReviewWith(ok[0].name ?? `${base?.topic ?? ''} 기획 초안.md`, ok[0].text!);
        return;
      }
      if (!ok.length) throw new Error(set.drafts.map((d) => `${d.writer.label}: ${d.error}`).join(' / '));
      setDrafts(set);
      setDrafting(false);
    } catch (e) {
      setDraftError(e instanceof Error ? e.message : String(e));
      setDrafting(false);
    }
  }

  function startReviewWith(name: string, text: string) {
    sessionStorage.setItem(REVIEW_DRAFT_KEY, JSON.stringify({ name, text }));
    go('review');
  }

  if (phase === 'missing' && !base) {
    return (
      <Shell title="함께 생각하기">
        <Banner status="warning" title="토론을 찾을 수 없습니다" description="삭제되었거나 이 PC에서 진행한 토론이 아닙니다. 지난 토론은 왼쪽 목록에서 열 수 있습니다." />
      </Shell>
    );
  }
  if (!base) {
    return (
      <Shell title="함께 생각하기">
        <HStack gap={2} align="center" justify="center">
          <Spinner size="sm" />
          <Text color="secondary">불러오는 중…</Text>
        </HStack>
      </Shell>
    );
  }

  const done = phase === 'done';
  const interrupted = phase === 'interrupted';

  async function resume(finish: boolean) {
    setResuming(true);
    setActionError(null);
    try {
      await api.resumeDebate(id, finish);
    } catch (e) {
      setResuming(false);
      setActionError(e instanceof Error ? e.message : String(e));
    }
  }
  const live = !done && !summary;
  // 가장 최근의 참가자 발언은 무대에 크게, 나머지는 아래 '지난 발언'에
  const featured = live ? lastOf(transcript, (t) => t.speaker !== 'user' && t.speaker !== 'moderator') : undefined;
  const active = base.participants.filter((p) => !p.left);
  const now = Math.max(1, round);
  const spoke = (key?: string) => transcript.some((t) => t.speaker === key && t.round === now && !t.reply);
  const failed = (key?: string) => errors.some((e) => e.participant === key && e.round === now);
  const nextKey = base.order === 'sequential' || !base.order ? active.find((p) => !speakers.includes(p.key!) && !spoke(p.key) && !failed(p.key))?.key : undefined;
  function seatState(p: Seat): { label: string; live?: boolean } {
    if (p.left) return { label: '빠짐' };
    if (phase !== 'running') return { label: '' };
    if (speakers.includes(p.key!)) return { label: '말하는 중', live: true };
    if (failed(p.key)) return { label: '발언 실패' };
    if (spoke(p.key)) return { label: '발언 끝' };
    return { label: nextKey === p.key ? '다음 차례' : '' };
  }

  return (
    <Shell
      title="함께 생각하기"
      crumb={recordTitle ?? base.topic}
      flush
      actions={
        <>
          {!done && !interrupted && (
            <span className="rounds">
              <span className="rounds-bar" aria-hidden="true">
                {Array.from({ length: base.rounds }, (_, i) => (
                  <i key={i} style={{ '--fill': phase === 'summarizing' || i + 1 < now ? '100%' : i + 1 === now ? `${(active.filter((p) => spoke(p.key)).length / Math.max(1, active.length)) * 100}%` : '0%' } as CSSProperties} />
                ))}
              </span>
              {phase === 'summarizing' ? '결론 정리 중' : `${now} / ${base.rounds}라운드`}
            </span>
          )}
          {interrupted && <Token label="중단됨" color="gray" size="sm" />}
          {!done && phase === 'running' && (
            <Button
              label="지금 끝내고 정리"
              variant="primary"
              size="sm"
              isLoading={stopping}
              clickAction={async () => {
                setStopping(true);
                setActionError(null);
                try {
                  await api.stopDebate(id);
                } catch (e) {
                  setStopping(false);
                  setActionError(e instanceof Error ? e.message : String(e));
                }
              }}
            />
          )}
          {done && (
            <ExportMenu
              title={(recordTitle ?? base.topic).slice(0, 120)}
              markdown={toMarkdown({ ...base, conclusions }, transcript, summary)}
              jiraItems={summary && !summary.error ? summary.nextActions : undefined}
              jiraSkip={[...(mark?.done ?? []), ...Object.keys(mark?.tickets ?? {}).map(Number)]}
              onJiraCreated={addTickets}
              jiraDescription={summary && !summary.error ? `토론 '${base.topic}'에서 나온 할 일입니다.\n\n추천안: ${summary.recommendation ?? ''}\n\n${summary.rationale ?? ''}` : ''}
              extraItems={[
                { label: 'Word 문서 (DOCX)', onClick: () => downloadDocx(toMarkdown({ ...base, conclusions }, transcript, summary), `${(recordTitle ?? base.topic).slice(0, 40)}.docx`) },
                ...(summary && !summary.error
                  ? [
                      {
                        label: '원페이저 (PDF)',
                        onClick: () => {
                          const t = recordTitle ?? base.topic;
                          downloadPdf(t, onePagerMarkdown(t, base.topic, summary, mark ?? undefined, qna, false), `${t.slice(0, 40)} 원페이저.pdf`).catch((e) => alert(e instanceof Error ? e.message : String(e)));
                        },
                      },
                      {
                        label: '원페이저 (DOCX)',
                        onClick: () => {
                          const t = recordTitle ?? base.topic;
                          downloadDocx(onePagerMarkdown(t, base.topic, summary, mark ?? undefined, qna), `${t.slice(0, 40)} 원페이저.docx`).catch((e) => alert(e instanceof Error ? e.message : String(e)));
                        },
                      },
                    ]
                  : []),
              ]}
            />
          )}
          {done && summary && !summary.error && (
            <Button
              label={copied === 'ok' ? '복사했습니다' : copied === 'fail' ? '복사하지 못했습니다' : '요약 복사'}
              variant="secondary"
              size="sm"
              tooltip="Slack·메일에 붙여 넣을 짧은 요약 (추천안·근거·남은 할 일)"
              clickAction={async () => {
                const ok = await copyText(summaryText(recordTitle ?? base.topic, summary, mark ?? undefined));
                setCopied(ok ? 'ok' : 'fail');
                setTimeout(() => setCopied(null), 1500);
              }}
            />
          )}
          <Button label="공유" variant="secondary" size="sm" icon={<ArrowUpOnSquareIcon width={14} height={14} />} onClick={() => setSharing(true)} />
        </>
      }
    >
      <div className="split">
        <section className="split-main debate-main" aria-label="토론">
         <div className="split-scroll">
          {live ? (
            <h1 className="debate-topic">{base.topic}</h1>
          ) : (
            <Text as="h1" type="display-3" weight="bold">
              {base.topic}
            </Text>
          )}
          {actionError && <Banner status="error" title="요청을 처리하지 못했습니다" description={actionError} />}
          {interrupted && (
            <Banner
              status="warning"
              title="토론이 중간에 멈췄습니다"
              description={fatal ?? '앱이 꺼져서 진행이 멈췄습니다. 지금까지의 발언은 그대로 남아 있습니다.'}
              endContent={
                <HStack gap={2} wrap="wrap">
                  <Button label="이어서 진행" variant="primary" size="sm" isLoading={resuming} clickAction={() => resume(false)} />
                  <Button label="여기까지 정리" variant="secondary" size="sm" isDisabled={resuming} clickAction={() => resume(true)} />
                </HStack>
              }
            />
          )}

          {done && base.fromReview && summary && !summary.error && (
            <Banner
              status="info"
              title={`'${base.fromReview.title}' 리뷰에서 온 토론입니다`}
              description="결론을 가져가면 문서를 고칠 때 이 결론을 함께 전합니다."
              endContent={
                <Button
                  label="리뷰로 결론 가져가기"
                  variant="primary"
                  size="sm"
                  clickAction={async () => {
                    setActionError(null);
                    try {
                      const from = base.fromReview!;
                      await api.decideConflict(from.reviewId, from.conflictId, [summary.recommendation, summary.rationale].filter(Boolean).join('\n'), id);
                      go(`review/${from.reviewId}`);
                    } catch (e) {
                      setActionError(e instanceof Error ? e.message : String(e));
                    }
                  }}
                />
              }
            />
          )}
          <ImageStrip sessionId={id} images={base.images ?? []} />
          {summary && (
            <>
              <SummaryView
                summary={summary}
                participants={base.participants}
                checklist={done && !summary.error && markReady ? { done: mark?.done ?? [], tickets: mark?.tickets ?? {}, onToggle: toggleAction } : undefined}
              />
              {done && !summary.error && (
                <Card padding={4} variant="muted">
                  <VStack gap={3}>
                    <Text as="h2" weight="bold">
                      토론 결과 활용
                    </Text>
                    <Text type="supporting" color="secondary">
                      토론 결론을 바탕으로 다음 작업을 이어 갑니다.
                    </Text>
                    <SegmentedControl label="활용 방법" value={use} onChange={(v) => setUse(v as typeof use)} size="sm">
                      <SegmentedControlItem value="draft" label="문서 초안 생성" />
                      <SegmentedControlItem value="cli" label="CLI로 전달" />
                      <SegmentedControlItem value="qna" label="예상 질문" />
                      <SegmentedControlItem value="export" label="결과 내보내기" />
                    </SegmentedControl>
                    {use === 'draft' && (
                      <>
                        <Text type="supporting" color="secondary">
                          SPEC·정책서 같은 문서 초안을 씁니다. 쓸 AI를 2~3개 고르면 나란히 비교해 고르거나 섹션별로 합칠 수 있습니다. 고른 초안은 문서 리뷰로 넘어갑니다.
                        </Text>
                        {writers.map((w, i) => (
                          <HStack key={i} gap={2} align="center">
                            <AgentModelPicker seat={w} onChange={(s2) => setWriters(writers.map((x, j) => (j === i ? s2 : x)))} labelPrefix={`초안 ${i + 1}`} withPersona={false} />
                            {writers.length > 1 && (
                              <IconButton label={`초안 ${i + 1} 빼기`} variant="secondary" icon={<XMarkIcon width={14} height={14} />} onClick={() => setWriters(writers.filter((_, j) => j !== i))} />
                            )}
                          </HStack>
                        ))}
                        <HStack gap={2} wrap="wrap">
                          {writers.length < 3 && usable.length > 0 && (
                            <Button
                              label="+ 비교할 AI 추가"
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setWriters([...writers, emptySeat()]);
                              }}
                            />
                          )}
                          <span style={{ flexGrow: 1 }} />
                          <Button
                            label={writers.length > 1 ? `${writers.length}개 AI로 초안 쓰기` : '초안 쓰기'}
                            variant="primary"
                            isLoading={drafting}
                            isDisabled={!seatsReady(writers)}
                            clickAction={draft}
                          />
                        </HStack>
                        {drafting && <Text type="supporting" color="secondary">초안을 쓰고 있습니다. 1~2분 걸립니다.</Text>}
                        {draftError && <Banner status="error" title="초안을 만들지 못했습니다" description={draftError} />}
                      </>
                    )}
                    {use === 'cli' && <DebateToCli id={id} />}
                    {use === 'qna' && <QnaPanel id={id} qna={qna} onChange={qnaSetter(conclusionGen.current)} />}
                    {use === 'export' && (
                      <VStack gap={2}>
                        <Text type="supporting" color="secondary">
                          토론 전체 이력과 결론을 파일로 저장합니다. Jira·Notion·Confluence로 보내려면 위쪽 '내보내기'를 쓰세요.
                        </Text>
                        <HStack gap={2} wrap="wrap">
                          <Button
                            label="Markdown으로 저장"
                            variant="secondary"
                            onClick={() => {
                              const blob = new Blob([toMarkdown({ ...base, conclusions }, transcript, summary)], { type: 'text/markdown' });
                              const a = document.createElement('a');
                              a.href = URL.createObjectURL(blob);
                              a.download = `${(recordTitle ?? base.topic).slice(0, 40)}.md`;
                              a.click();
                              URL.revokeObjectURL(a.href);
                            }}
                          />
                          <Button
                            label="Word(DOCX)로 저장"
                            variant="secondary"
                            clickAction={() => downloadDocx(toMarkdown({ ...base, conclusions }, transcript, summary), `${(recordTitle ?? base.topic).slice(0, 40)}.docx`)}
                          />
                        </HStack>
                      </VStack>
                    )}
                  </VStack>
                </Card>
              )}
              {drafts && drafts.drafts.length > 1 && (
                <VStack gap={3}>
                  <Divider label={`초안 비교 · ${new Date(drafts.at).toLocaleString('ko-KR')}`} />
                  <CompareView
                    options={drafts.drafts.map((d) => ({ seat: d.writer, text: d.text, error: d.error }))}
                    pickLabel="리뷰 시작"
                    onPick={(text) => startReviewWith(`${base.topic.slice(0, 40)} 기획 초안.md`, text)}
                  />
                </VStack>
              )}
              {done && !summary.error && <ContinueCard id={id} participants={base.participants} />}
              <PreviousConclusions conclusions={conclusions} participants={base.participants} />
              <Divider label="토론 내용" />
            </>
          )}
          {!summary && conclusions.length > 0 && (
            <>
              <PreviousConclusions conclusions={conclusions} participants={base.participants} />
              <Divider label="토론 내용" />
            </>
          )}

          {live && (phase !== 'interrupted' || featured) && <Stage base={base} turn={featured} speakers={speakers} moderating={moderating} summarizing={phase === 'summarizing'} />}
          {(!live || transcript.length > (featured ? 1 : 0) || errors.length > 0) && (
            <>
              {live && <h2 className="debate-earlier">지난 발언</h2>}
              <Transcript
                participants={base.participants}
                transcript={featured ? transcript.filter((t) => t !== featured) : transcript}
                speaking={live ? null : (speakers[0] ?? null)}
                errors={errors}
                moderating={live ? null : moderating}
                earlier={live}
                errorAction={(e) =>
                  done ? undefined : (
                    <SeatSwap id={id} error={e} seat={e.participant === 'moderator' ? base.moderator : base.participants.find((p) => p.key === e.participant)} />
                  )
                }
              />
            </>
          )}
         </div>

          {!done && (
            <div className="ws-composer">
              <label htmlFor="debate-say" className="sr-only">
                토론에 끼어들기
              </label>
              <textarea
                id="debate-say"
                className="ws-input"
                rows={2}
                value={say}
                onChange={(e) => setSay(e.target.value)}
                onKeyDown={(e) => {
                  // 한글 조합 중의 Enter는 글자를 확정하는 것이라 보내지 않는다
                  if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
                  e.preventDefault();
                  send();
                }}
                disabled={phase !== 'running' && !interrupted}
                placeholder={sayTo === 'all' ? '토론에 끼어들기 · 방향을 잡아주거나 정보를 보태면 다음 발언자부터 반영합니다' : '이 AI에게 물어볼 것을 쓰세요 · 지금 발언이 끝나면 바로 답합니다'}
              />
              <div className="ws-composer-row">
                <div className="debate-to">
                  <Selector
                    label="받는 사람"
                    isLabelHidden
                    size="sm"
                    value={sayTo}
                    onChange={setSayTo}
                    width="100%"
                    options={[
                      { value: 'all', label: '모두에게' },
                      ...active.map((p) => ({ value: p.key!, label: `${p.label} · ${seatTag(p)}`, description: '이 AI가 바로 답합니다' })),
                    ]}
                  />
                </div>
                <span className="ws-grow" />
                <button type="button" className="ws-send" aria-label="보내기" onClick={send} disabled={!say.trim() || (phase !== 'running' && !interrupted)}>
                  <ArrowUpIcon width={16} height={16} aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </section>

        <SidePane id="debate" label="참가자와 정리">
        <aside className="split-side" aria-label="참가자와 정리">
          <header className="split-head">
            <h2>참가자</h2>
          </header>
          <ul className="seat-list">
            {base.participants.map((p) => {
              const st = seatState(p);
              return (
                <li key={p.key}>
                  <AgentIcon id={p.agentId} name={p.label} size={36} />
                  <span>
                    <strong>{p.label}</strong>
                    <span>{seatTag(p)}</span>
                  </span>
                  {st.label && <span className={st.live ? 'seat-state live' : 'seat-state'}>{st.label}</span>}
                </li>
              );
            })}
          </ul>
          <p className="split-note">
            {base.order === 'moderated' ? `최대 ${base.rounds}` : base.rounds}라운드 · {base.order === 'moderated' ? '사회자 진행' : base.order === 'parallel' ? '동시에' : '차례대로'} · 사회자{' '}
            {base.moderator?.label ?? base.participants[0]?.label ?? '-'}
          </p>
          <SoFar base={base} transcript={transcript} summary={summary} />
        </aside>
        </SidePane>
      </div>
      {shareSource && <ShareDialog isOpen={sharing} onOpenChange={setSharing} source={shareSource} />}
    </Shell>
  );
}

// 토론 이력과 결론을 새 CLI 채팅(또는 터미널)으로 넘긴다. 무엇을 할지는 넘어간 화면에서 정한다.
function DebateToCli({ id }: { id: string }) {
  const { agents, settings, go } = useApp();
  const usable = usableAgents(agents);
  const [seat, setSeat] = useState<Seat | null>(null);
  const [mode, setMode] = useState<AgentView | null>(null);
  const [folder, setFolder] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const first = usable.find((a) => a.writable) ?? usable[0];
  const s = seat ?? (first ? { agentId: first.id, model: '', label: first.name } : null);
  if (!s) return <Text color="secondary">넘길 수 있는 AI가 없습니다.</Text>;
  const m: AgentView = mode ?? viewFor(settings, s.agentId);
  const writable = Boolean(usable.find((a) => a.id === s.agentId)?.writable);
  const root = settings?.workspaceRoot ?? settings?.workspaceDefault ?? '';
  return (
    <VStack gap={2}>
      <Text type="supporting" color="secondary">
        토론 이력과 최종 결론을 작업실의 새 채팅으로 넘깁니다. 넘어간 화면에서 '결론대로 정책서 초안을 써줘'처럼 할 일을 말하면 됩니다.
      </Text>
      <AgentModelPicker seat={s} onChange={setSeat} labelPrefix="전달" withPersona={false} />
      <HStack gap={2} align="center" wrap="wrap">
        <SegmentedControl label="열기 방식" value={m} onChange={(v) => setMode(v as AgentView)} size="sm">
          <SegmentedControlItem value="chat" label="채팅" icon={<ChatBubbleOvalLeftEllipsisIcon width={16} height={16} />} />
          <SegmentedControlItem value="terminal" label="터미널" icon={<CommandLineIcon width={16} height={16} />} />
        </SegmentedControl>
        {!writable && (
          <Text type="supporting" color="secondary">
            이 AI는 파일을 만들지 않고 대화만 합니다.
          </Text>
        )}
      </HStack>
      <HStack gap={1.5} align="center" wrap="wrap">
        <Text type="supporting" color="secondary" maxLines={1} hasTruncateTooltip style={{ minWidth: 0, flex: '1 1 auto' }}>
          작업 폴더: {folder ? <span className="mono">{folder}</span> : <><span className="mono">{root}</span> 아래에 새로 만듭니다</>}
        </Text>
        <Button
          label={folder ? '다른 폴더' : '폴더 고르기'}
          variant="ghost"
          size="sm"
          clickAction={async () => {
            const f = await chooseFolder('작업 폴더를 고르세요').catch(() => null);
            if (f) setFolder(f);
          }}
        />
        {folder && <Button label="자동으로" variant="ghost" size="sm" onClick={() => setFolder(null)} />}
      </HStack>
      {error && <Banner status="error" title="CLI로 넘기지 못했습니다" description={error} />}
      <div>
        <Button
          label={`${s.label}에게 넘기기`}
          variant="primary"
          clickAction={async () => {
            setError(null);
            try {
              const r = await api.debateHandoff(id, { seat: s, mode: m, folder: folder ?? undefined });
              go(`chat/${r.id}`);
            } catch (e) {
              setError(e instanceof Error ? e.message : String(e));
            }
          }}
        />
      </div>
    </VStack>
  );
}
