// 토론 내용·결론·수정본 비교를 보여주는 부분. 진행 화면과 링크 공유 보기 화면(share.html)이 함께 쓴다.
import { useMemo, useState, type ReactNode } from 'react';
import { diffWordsWithSpace } from 'diff';
import { HStack, VStack } from '@astryxdesign/core/Layout';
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
import type { DebateSummary, ReviewItem, Seat, TranscriptEntry, VersionCheck } from '../api';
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
}: {
  participants: Seat[];
  transcript: TranscriptEntry[];
  speaking?: string | null;
  errors?: TurnError[];
  errorAction?: (e: TurnError) => ReactNode;
  moderating?: number | null; // 사회자가 이 라운드를 준비하는 중
}) {
  const [brief, setBrief] = useState(false);
  const rounds = [...new Set([...transcript.map((t) => t.round), ...errors.map((e) => e.round)])].sort((a, b) => a - b);
  const lastRound = rounds[rounds.length - 1] ?? 1;
  const hasSummaries = transcript.some((t) => t.summary);
  return (
    <VStack gap={4}>
      {hasSummaries && (
        <HStack justify="end">
          <Switch label="요약만 보기" value={brief} onChange={setBrief} size="sm" />
        </HStack>
      )}
      {rounds.map((r) => (
        <VStack key={r} gap={4}>
          <div className="round-label">라운드 {r}</div>
          {transcript
            .filter((t) => t.round === r)
            .map((t, i) =>
              t.speaker === 'moderator' ? (
                <ModeratorNote key={i} entry={t} participants={participants} />
              ) : t.speaker === 'user' ? (
                <HStack key={i} justify="end">
                  <VStack gap={1} align="end" maxWidth={560}>
                    <Text type="supporting" weight="semibold">
                      {t.continuation ? '나 · 이어서 토론 요청' : t.to ? `나 → ${seatOf(participants, t.to)?.label ?? ''}에게 질문` : '나 · 끼어들기'}
                    </Text>
                    <div className="bubble me">{t.text}</div>
                  </VStack>
                </HStack>
              ) : (
                <Turn key={i} seat={seatOf(participants, t.speaker)} text={t.text} summary={t.summary} brief={brief} reply={t.reply} />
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

export function SummaryView({ summary, participants }: { summary: DebateSummary; participants: Seat[] }) {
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
            <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7, fontSize: 14, listStyle: 'disc' }}>
              {(summary.nextActions ?? []).map((a, i) => (
                <li key={i}>{a}</li>
              ))}
            </ul>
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
          <ins style={{ textDecorationColor: '#2f8f5b', background: '#e3f4e8', color: '#14532d' }}>추가</ins> 밑줄
        </Text>
        <Text type="supporting" color="secondary">
          <del style={{ background: '#fcebea', color: '#8f1d1d' }}>삭제</del> 취소선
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

// 리뷰 의견 하나. showReviewer면 낸 AI를, showSeverity면 판정을 붙인다.
export function ReviewItemCard({
  item,
  reviewer,
  showReviewer = true,
  showSeverity = false,
  selection,
}: {
  item: ReviewItem;
  reviewer?: Seat;
  showReviewer?: boolean;
  showSeverity?: boolean;
  selection?: ItemSelection;
}) {
  const on = selection?.picked.has(item.id) ?? false;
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
          {item.common && <Token label="공통 지적" size="sm" color="blue" />}
          {item.location && (
            <Text type="supporting" color="secondary">
              {showReviewer ? '· ' : ''}
              {item.location}
            </Text>
          )}
        </HStack>
        <Text>{item.text}</Text>
      </VStack>
    </div>
  );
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
export function ReviewItemsBySeverity({ items, reviewers, selection }: { items: ReviewItem[]; reviewers: Seat[]; selection?: ItemSelection }) {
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
              <ReviewItemCard key={it.id} item={it} reviewer={seatOf(reviewers, it.reviewer)} selection={selection} />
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
  const applied = items.filter((it) => ids.includes(it.id));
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
