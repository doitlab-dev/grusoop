// 토론 내용·결론·수정본 비교를 보여주는 부분. 진행 화면과 링크 공유 보기 화면(share.html)이 함께 쓴다.
import { useMemo, useState, type ReactNode } from 'react';
import { diffWordsWithSpace } from 'diff';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { Card } from '@astryxdesign/core/Card';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { SafeMarkdown as Markdown } from './SafeMarkdown';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Banner } from '@astryxdesign/core/Banner';
import { Switch } from '@astryxdesign/core/Switch';
import { Token } from '@astryxdesign/core/Token';
import { Button } from '@astryxdesign/core/Button';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { DebateSummary, JiraTicket, ReviewDecision, ReviewItem, Seat, TranscriptEntry, VersionCheck } from '../api';
import { seatTag } from '../api';
import { AgentIcon } from './AgentIcon';

function seatOf(participants: Seat[], key: string) {
  return participants.find((p) => p.key === key);
}

export interface TurnError {
  round: number;
  participant: string;
  message: string;
  limited?: boolean;
}

// errorAction: 발언 실패 배너 옆에 붙일 버튼 (사용량 한도에 걸린 AI를 바꾸는 등)
export function Transcript({
  participants,
  transcript,
  speaking,
  errors = [],
  errorAction,
  moderating = null,
  earlier = false,
}: {
  participants: Seat[];
  transcript: TranscriptEntry[];
  speaking?: string | null;
  errors?: TurnError[];
  errorAction?: (e: TurnError) => ReactNode;
  moderating?: number | null; // 사회자가 이 라운드를 준비하는 중
  earlier?: boolean; // 진행 화면의 '지난 발언': 최근 것부터 거꾸로 보여 준다
}) {
  const [brief, setBrief] = useState(false);
  const rounds = [...new Set([...transcript.map((t) => t.round), ...errors.map((e) => e.round)])].sort((a, b) => a - b);
  const lastRound = rounds[rounds.length - 1] ?? 1;
  const hasSummaries = transcript.some((t) => t.summary);
  const ordered = <T,>(list: T[]) => (earlier ? [...list].reverse() : list);
  // 거꾸로 보여 줄 때 새 발언이 끼어도 펼쳐 둔 발언이 바뀌지 않게, 라운드 안에서 그 사람이 몇 번째로 한 말인지로 구분한다
  const keyOf = (t: TranscriptEntry) => `${t.speaker}-${transcript.filter((x) => x.round === t.round && x.speaker === t.speaker).indexOf(t)}`;
  return (
    <VStack gap={4}>
      {hasSummaries && (
        <HStack justify="end">
          <Switch label="요약만 보기" value={brief} onChange={setBrief} size="sm" />
        </HStack>
      )}
      {ordered(rounds).map((r) => (
        <VStack key={r} gap={4}>
          <div className="round-label">라운드 {r}</div>
          {ordered(transcript.filter((t) => t.round === r))
            .map((t) =>
              t.speaker === 'moderator' ? (
                <ModeratorNote key={keyOf(t)} entry={t} participants={participants} />
              ) : t.speaker === 'user' ? (
                <HStack key={keyOf(t)} justify="end">
                  <VStack gap={1} align="end" maxWidth={560}>
                    <Text type="supporting" weight="semibold">
                      {t.continuation ? '나 · 이어서 토론 요청' : t.to ? `나 → ${seatOf(participants, t.to)?.label ?? ''}에게 질문` : '나 · 끼어들기'}
                    </Text>
                    <div className="bubble me">{t.text}</div>
                  </VStack>
                </HStack>
              ) : (
                <Turn key={keyOf(t)} seat={seatOf(participants, t.speaker)} text={t.text} summary={t.summary} brief={brief} reply={t.reply} />
              ),
            )}
          {errors
            .filter((e) => e.round === r)
            .map((e, i) => (
              <Banner
                key={`e${i}`}
                status={e.limited ? 'warning' : 'error'}
                title={`${e.participant === 'moderator' ? '사회자' : (seatOf(participants, e.participant)?.label ?? '')} ${e.limited ? '사용량 한도' : '발언 실패'}`}
                description={e.message}
                endContent={errorAction?.(e)}
              />
            ))}
          {speaking && r === lastRound && <Turn seat={seatOf(participants, speaking)} pending />}
        </VStack>
      ))}
      {moderating && (
        <HStack gap={2} align="center">
          <Skeleton width={28} height={28} index={0} />
          <Text color="secondary">사회자가 라운드 {moderating - 1}을 정리하고 다음 질문을 정하고 있습니다…</Text>
        </HStack>
      )}
      {speaking && !rounds.length && <Turn seat={seatOf(participants, speaking)} pending />}
    </VStack>
  );
}

// 사회자 진행 방식: 라운드 사이에 사회자가 쟁점을 정리하고 다음 질문을 던진다
function ModeratorNote({ entry, participants }: { entry: TranscriptEntry; participants: Seat[] }) {
  const asks = (entry.questions ?? []).filter((q) => q.question);
  return (
    <div className="moderator-note">
      <HStack gap={2} align="center">
        <Text type="supporting" weight="semibold">
          사회자 정리
        </Text>
        {entry.consensus && <Token label="합의되어 토론을 마칩니다" size="sm" color="green" />}
      </HStack>
      <Text>{entry.text}</Text>
      {asks.length > 0 && (
        <VStack gap={1}>
          {asks.map((q) => {
            const p = seatOf(participants, q.to);
            return (
              <HStack key={q.to} gap={1.5} align="start">
                <AgentIcon id={p?.agentId ?? ''} name={p?.label ?? '?'} size={20} />
                <Text type="supporting">
                  <strong>{p?.label}</strong>에게 · {q.question}
                </Text>
              </HStack>
            );
          })}
        </VStack>
      )}
    </div>
  );
}

function Turn({
  seat,
  text,
  summary,
  brief = false,
  pending = false,
  reply = false,
}: {
  seat?: Seat;
  text?: string;
  summary?: string | null;
  brief?: boolean;
  pending?: boolean;
  reply?: boolean;
}) {
  // 요약만 보기에서도 발언 하나는 눌러서 펼쳐 볼 수 있다
  const [open, setOpen] = useState(false);
  const showBody = !summary || !brief || open;
  return (
    <HStack gap={3} align="start">
      <AgentIcon id={seat?.agentId ?? ''} name={seat?.label ?? '?'} size={28} />
      <VStack gap={1} width="100%">
        <Text type="supporting">
          <strong>{seat?.label}</strong>{' '}
          <Text color="secondary">
            · {seatTag(seat)}
            {reply ? ' · 질문에 답변' : ''}
            {pending ? ' · 작성 중' : ''}
          </Text>
        </Text>
        {pending ? (
          <div className="bubble">
            <VStack gap={2}>
              <Skeleton width="90%" height={8} index={0} />
              <Skeleton width="72%" height={8} index={1} />
              <Skeleton width="40%" height={8} index={2} />
            </VStack>
          </div>
        ) : (
          <div className="bubble">
            {summary && <div className={showBody ? 'turn-summary' : 'turn-summary only'}>{summary}</div>}
            {showBody && <div>{text}</div>}
            {summary && brief && (
              <button type="button" className="turn-toggle" onClick={() => setOpen(!open)}>
                {open ? '접기' : '전체 보기'}
              </button>
            )}
          </div>
        )}
      </VStack>
    </HStack>
  );
}

// checklist: 이 PC의 토론 화면에서만 넘긴다. 다음 할 일을 체크하고 만든 Jira 티켓을 옆에 보여 준다 (공유 화면은 목록만)
export interface ActionChecklist {
  done: number[];
  tickets: Record<string, JiraTicket>;
  onToggle: (index: number, on: boolean) => void;
}

export function SummaryView({ summary, participants, checklist }: { summary: DebateSummary; participants: Seat[]; checklist?: ActionChecklist }) {
  if (summary.error) return <Banner status="error" title="사회자가 정리하지 못했습니다" description={summary.error} />;
  const names = participants.map((p) => `${p.label}(${seatTag(p)})`);
  return (
    <VStack gap={6}>
      <Card variant="muted" padding={5}>
        <VStack gap={2}>
          <Text color="secondary">추천안</Text>
          <Text type="large" weight="bold">
            {summary.recommendation || '—'}
          </Text>
          {summary.rationale && <Text color="secondary">{summary.rationale}</Text>}
        </VStack>
      </Card>
      <HStack gap={4} align="start" wrap="wrap">
        <Card padding={4} style={{ minWidth: 280, flexGrow: 1, flexBasis: 0 }}>
          <VStack gap={2}>
            <Text as="h3" weight="bold">
              합의점
            </Text>
            <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7, fontSize: 14, listStyle: 'disc' }}>
              {(summary.agreements ?? []).map((a, i) => (
                <li key={i}>{a}</li>
              ))}
            </ul>
          </VStack>
        </Card>
        <Card padding={4} style={{ minWidth: 280, flexGrow: 1, flexBasis: 0 }}>
          <VStack gap={2}>
            <Text as="h3" weight="bold">
              다음 할 일
            </Text>
            {checklist ? (
              <VStack gap={1.5}>
                {(summary.nextActions ?? []).map((a, i) => {
                  const ticket = checklist.tickets[String(i)];
                  const isDone = checklist.done.includes(i);
                  return (
                    <HStack key={i} gap={2} align="start">
                      <StackItem size="fill">
                        <div className={isDone ? 'action-done' : undefined}>
                          <CheckboxInput label={a} value={isDone} onChange={(on) => checklist.onToggle(i, on)} />
                        </div>
                      </StackItem>
                      {ticket && (
                        <a className="action-ticket mono" href={ticket.url} target="_blank" rel="noopener noreferrer" title="Jira에서 열기">
                          {ticket.key}
                        </a>
                      )}
                    </HStack>
                  );
                })}
                {!!summary.nextActions?.length && (
                  <Text type="supporting" color="secondary">
                    {checklist.done.filter((n) => n < (summary.nextActions?.length ?? 0)).length}/{summary.nextActions.length}개 완료
                  </Text>
                )}
              </VStack>
            ) : (
              <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7, fontSize: 14, listStyle: 'disc' }}>
                {(summary.nextActions ?? []).map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
            )}
          </VStack>
        </Card>
      </HStack>
      {!!summary.disagreements?.length && (
        <VStack gap={2}>
          <Text color="secondary">의견이 갈린 부분</Text>
          <div className="table-box">
            <table className="issue-table">
              <thead>
                <tr>
                  <th scope="col">쟁점</th>
                  {names.map((n) => (
                    <th key={n} scope="col">
                      {n}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {summary.disagreements.map((d, i) => (
                  <tr key={i}>
                    <th scope="row">{d.issue}</th>
                    {names.map((n) => (
                      <td key={n}>{d.positions?.[n] ?? '—'}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </VStack>
      )}
    </VStack>
  );
}

export function DiffView({ original, revised, extra }: { original: string; revised: string; extra?: ReactNode }) {
  const [mode, setMode] = useState('diff');
  const parts = useMemo(() => diffWordsWithSpace(original, revised), [original, revised]);
  return (
    <VStack gap={3}>
      <HStack gap={3} align="center" wrap="wrap">
        <SegmentedControl label="보기 방식" value={mode} onChange={setMode} size="sm">
          <SegmentedControlItem value="diff" label="변경 표시" />
          <SegmentedControlItem value="clean" label="수정본만" />
        </SegmentedControl>
        {extra}
      </HStack>
      {mode === 'diff' ? (
        <div className="doc-view">
          {parts.map((p, i) => (p.added ? <ins key={i}>{p.value}</ins> : p.removed ? <del key={i}>{p.value}</del> : <span key={i}>{p.value}</span>))}
        </div>
      ) : (
        <div className="doc-view" style={{ whiteSpace: 'normal' }}>
          <Markdown>{revised}</Markdown>
        </div>
      )}
      <HStack gap={4}>
        <Text type="supporting" color="secondary">
          <ins style={{ textDecorationColor: 'var(--g-green)', background: 'var(--g-green-bg)', color: 'var(--g-green)' }}>추가</ins> 밑줄
        </Text>
        <Text type="supporting" color="secondary">
          <del style={{ background: 'var(--g-red-bg)', color: 'var(--g-red)' }}>삭제</del> 취소선
        </Text>
      </HStack>
    </VStack>
  );
}

export const SEVERITIES = ['중요', '보통', '제안'] as const;

export function SeverityToken({ severity }: { severity: ReviewItem['severity'] }) {
  return <Token label={severity} size="sm" color={severity === '중요' ? 'red' : severity === '보통' ? 'orange' : 'gray'} />;
}

// 고르기(체크박스)를 넘기면 반영할 의견을 고를 수 있고, 없으면 읽기 전용이다
export interface ItemSelection {
  picked: Set<string>;
  onToggle: (ids: string[], on: boolean) => void;
  isDisabled?: boolean;
}

// 미반영 사유: notes는 의견 id → 사유. onSave가 있으면 고르지 않은 의견에 사유를 적을 수 있다 (공유 화면은 보기만)
export interface SkipNotes {
  notes: Record<string, string>;
  onSave?: (itemId: string, note: string) => Promise<unknown>;
}

function SkipNote({ itemId, skip }: { itemId: string; skip: SkipNotes }) {
  const saved = skip.notes[itemId] ?? '';
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(saved);
  const [busy, setBusy] = useState(false);
  if (!skip.onSave) {
    return saved ? (
      <Text type="supporting" color="secondary">
        미반영 사유 · {saved}
      </Text>
    ) : null;
  }
  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await skip.onSave?.(itemId, draft);
      setEditing(false);
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  if (editing) {
    return (
      <HStack gap={1.5} align="center">
        <TextInput label="미반영 사유" isLabelHidden size="sm" value={draft} onChange={setDraft} onEnter={save} placeholder="왜 반영하지 않는지 (예: 다음 버전에서 처리, 정책상 유지)" width="100%" hasAutoFocus />
        <Button label="저장" size="sm" variant="secondary" isLoading={busy} clickAction={save} />
        <Button label="취소" size="sm" variant="ghost" onClick={() => setEditing(false)} />
      </HStack>
    );
  }
  return (
    <HStack gap={1.5} align="center" wrap="wrap">
      {saved && (
        <Text type="supporting" color="secondary">
          미반영 사유 · {saved}
        </Text>
      )}
      <button
        type="button"
        className="skip-note-btn"
        onClick={() => {
          setDraft(saved);
          setEditing(true);
        }}
      >
        {saved ? '사유 고치기' : '+ 미반영 사유'}
      </button>
    </HStack>
  );
}

// 리뷰 의견 하나. showReviewer면 낸 AI를, showSeverity면 판정을 붙인다.
export function ReviewItemCard({
  item,
  reviewer,
  showReviewer = true,
  showSeverity = false,
  selection,
  skip,
  applied,
  notes,
}: {
  item: ReviewItem;
  reviewer?: Seat;
  showReviewer?: boolean;
  showSeverity?: boolean;
  selection?: ItemSelection;
  skip?: SkipNotes;
  // 공유 화면 등 선택 없이 볼 때: 이 의견이 수정본에 반영됐는지
  applied?: boolean;
  notes?: ItemNotes;
}) {
  const decision = notes?.decisions.find((d) => d.id === item.decision);
  const on = selection?.picked.has(item.id) ?? false;
  const skipped = selection ? !on : applied === false;
  return (
    <div className={on ? 'pick-card on' : 'pick-card'}>
      {selection && (
        <CheckboxInput
          label={`${item.location || '전체'} 의견 반영`}
          isLabelHidden
          value={on}
          onChange={(v) => selection.onToggle([item.id], v)}
          isDisabled={selection.isDisabled}
        />
      )}
      <VStack gap={1.5}>
        <HStack gap={1.5} align="center" wrap="wrap">
          {showSeverity && <SeverityToken severity={item.severity} />}
          {showReviewer && reviewer && <AgentIcon id={reviewer.agentId} name={reviewer.label} size={20} />}
          {showReviewer && (
            <Text type="supporting" weight="semibold">
              {reviewer?.label ?? '알 수 없는 리뷰어'}
              {reviewer?.persona?.name || reviewer?.role?.name ? <Text type="supporting" color="secondary"> · {seatTag(reviewer)}</Text> : null}
            </Text>
          )}
          {notes?.conflicted.has(item.id) ? <Token label="엇갈림" size="sm" color="orange" /> : item.common && <Token label="공통 지적" size="sm" color="blue" />}
          {decision && <Token label="지난 결정과 다름" size="sm" color="red" />}
          {item.location && (
            <Text type="supporting" color="secondary">
              {showReviewer ? '· ' : ''}
              {item.location}
            </Text>
          )}
        </HStack>
        <Text>{item.text}</Text>
        {decision && (
          <a className="item-decision" href={`#/debate/${decision.id}`} title="그때의 토론 보기">
            <strong>
              {{ confirmed: '확정', onhold: '보류', dropped: '폐기' }[decision.status]} · {decision.title}
            </strong>
            {decision.memo || decision.recommendation}
          </a>
        )}
        {skip && skipped && <SkipNote itemId={item.id} skip={skip} />}
      </VStack>
    </div>
  );
}

// 의견에 덧붙여 보여 줄 것: 대조한 지난 결정, 다른 의견과 엇갈린 의견 id
export interface ItemNotes {
  decisions: ReviewDecision[];
  conflicted: Set<string>;
}

// 묶음 전체를 고르거나 해제하는 버튼
export function GroupToggle({ ids, selection }: { ids: string[]; selection?: ItemSelection }) {
  if (!selection || !ids.length) return null;
  const all = ids.every((id) => selection.picked.has(id));
  return (
    <Button
      label={all ? '모두 해제' : '모두 선택'}
      variant="ghost"
      size="sm"
      isDisabled={selection.isDisabled}
      onClick={() => selection.onToggle(ids, !all)}
    />
  );
}

// 리뷰 의견을 판정(중요·보통·제안)별로 묶고, 의견마다 어떤 AI가 냈는지 붙여 보여 준다
export function ReviewItemsBySeverity({
  items,
  reviewers,
  selection,
  skip,
  appliedIds,
  notes,
}: {
  items: ReviewItem[];
  reviewers: Seat[];
  selection?: ItemSelection;
  skip?: SkipNotes;
  appliedIds?: string[];
  notes?: ItemNotes;
}) {
  return (
    <VStack gap={8}>
      {SEVERITIES.map((sev) => {
        const group = items.filter((it) => it.severity === sev);
        if (!group.length) return null;
        return (
          <VStack key={sev} gap={3}>
            <HStack gap={2} align="center">
              <SeverityToken severity={sev} />
              <Text weight="bold">의견 {group.length}개</Text>
              <span style={{ flexGrow: 1 }} />
              <GroupToggle ids={group.map((it) => it.id)} selection={selection} />
            </HStack>
            {group.map((it) => (
              <ReviewItemCard
                key={it.id}
                item={it}
                reviewer={seatOf(reviewers, it.reviewer)}
                selection={selection}
                skip={skip}
                notes={notes}
                applied={appliedIds ? appliedIds.includes(it.id) : undefined}
              />
            ))}
          </VStack>
        );
      })}
    </VStack>
  );
}

const CHECK_LABEL = { resolved: ['해결', 'green'], partial: ['일부 반영', 'orange'], unresolved: ['미해결', 'red'] } as const;

// check: 반영 확인 결과(있으면 의견마다 판정 배지), footer: 반영 확인 버튼 등
export function AppliedList({
  items,
  reviewers,
  ids,
  comments = [],
  check,
  footer,
}: {
  items: ReviewItem[];
  reviewers: Seat[];
  ids: string[];
  comments?: { quote: string; note: string }[];
  check?: VersionCheck;
  footer?: ReactNode;
}) {
  // 확인했으면 덜 된 것부터 보여 준다
  const rank = (id: string) => {
    const state = check?.results[id]?.state;
    return state === 'unresolved' ? 0 : state === 'partial' ? 1 : state === 'resolved' ? 3 : 2;
  };
  const applied = items.filter((it) => ids.includes(it.id)).sort((a, b) => (check ? rank(a.id) - rank(b.id) : 0));
  const judged = check ? applied.filter((it) => check.results[it.id]) : [];
  const resolved = judged.filter((it) => check?.results[it.id]?.state === 'resolved').length;
  return (
    <Card padding={4}>
      <VStack gap={3}>
        <HStack gap={2} align="center" wrap="wrap">
          <Text as="h3" weight="bold">
            반영 내역
          </Text>
          {check && <Token label={`${check.total}개 중 ${resolved}개 해결`} size="sm" color={resolved === check.total ? 'green' : 'orange'} />}
        </HStack>
        {comments.map((c, i) => (
          <VStack key={`c${i}`} gap={0.5}>
            <Text type="supporting" weight="semibold" maxLines={1}>
              코멘트 · “{c.quote}”
            </Text>
            <Text type="supporting" color="secondary" maxLines={2}>
              {c.note}
            </Text>
          </VStack>
        ))}
        {applied.map((it) => {
          const judge = check?.results[it.id];
          return (
            <VStack key={it.id} gap={0.5}>
              <HStack gap={2} align="center" wrap="wrap">
                <Text type="supporting" weight="semibold">
                  {it.location || '전체'} · {it.severity}
                </Text>
                {judge && <Token label={CHECK_LABEL[judge.state][0]} size="sm" color={CHECK_LABEL[judge.state][1]} />}
              </HStack>
              <Text type="supporting" color="secondary" maxLines={2}>
                {reviewers.find((r) => r.key === it.reviewer)?.label} — {it.text}
              </Text>
              {judge?.reason && (
                <Text type="supporting" maxLines={3}>
                  {judge.reason}
                </Text>
              )}
            </VStack>
          );
        })}
        {check?.errors.map((e, i) => (
          <Text key={`e${i}`} type="supporting" color="secondary">
            {e.message}
          </Text>
        ))}
        {footer}
      </VStack>
    </Card>
  );
}
