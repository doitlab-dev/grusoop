// 토론 결과를 밖으로 가져가는 도구: Slack·메일용 요약 복사, 원페이저(결정 한 장), 예상 질문 Q&A.
import { useState } from 'react';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { Banner } from '@astryxdesign/core/Banner';
import { Card } from '@astryxdesign/core/Card';
import { api, type DebateSummary, type QnaSet, type Seat } from '../api';
import { useApp, usableAgents } from '../state';
import { AgentModelPicker } from './SeatPicker';

export interface DecisionInfo {
  status?: string;
  memo?: string;
  done: number[];
}

const STATUS_LABEL: Record<string, string> = { open: '미정', confirmed: '확정', onhold: '보류', dropped: '폐기' };

// Slack·메일에 붙여 넣을 짧은 요약 (5~8줄). 마크다운 기호 없이 글자만.
export function summaryText(title: string, summary: DebateSummary, mark?: DecisionInfo) {
  const lines = [`[${title}]`];
  if (mark?.status && mark.status !== 'open') lines.push(`결정: ${STATUS_LABEL[mark.status] ?? mark.status}${mark.memo ? ` — ${mark.memo}` : ''}`);
  lines.push(`추천안: ${summary.recommendation ?? '—'}`);
  if (summary.rationale) lines.push(`근거: ${summary.rationale}`);
  if (summary.agreements?.length) lines.push(`합의: ${summary.agreements.slice(0, 3).join(' / ')}`);
  if (summary.disagreements?.length) lines.push(`남은 쟁점: ${summary.disagreements.map((d) => d.issue).slice(0, 3).join(' / ')}`);
  const todo = (summary.nextActions ?? []).filter((_, i) => !mark?.done.includes(i));
  if (todo.length) lines.push('할 일:', ...todo.slice(0, 5).map((a) => `- ${a}`));
  return lines.join('\n');
}

// 복사했으면 true
export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // 클립보드 권한이 없으면 예전 방식으로 복사한다
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}

// 원페이저: 결정 사항, 근거, 반대 의견, 남은 질문을 한 장에 담는다 (토론 내용 전체는 넣지 않는다)
// withTitle: PDF는 머리에 제목을 따로 찍으므로 false로 준다 (제목이 두 번 나오지 않게)
export function onePagerMarkdown(title: string, topic: string, summary: DebateSummary, mark: DecisionInfo | undefined, qna: QnaSet | null, withTitle = true) {
  const lines = withTitle ? [`# ${title}`, ''] : [];
  if (topic && topic !== title) lines.push(`> 주제: ${topic}`, '');
  lines.push('## 결정 사항', summary.recommendation ?? '—', '');
  if (mark?.status && mark.status !== 'open') lines.push(`- 상태: **${STATUS_LABEL[mark.status] ?? mark.status}**${mark.memo ? ` — ${mark.memo}` : ''}`, '');
  if (summary.rationale) lines.push('## 근거', summary.rationale, '');
  if (summary.agreements?.length) lines.push('## 합의한 점', ...summary.agreements.map((a) => `- ${a}`), '');
  if (summary.disagreements?.length) {
    lines.push('## 반대 의견과 쟁점');
    for (const d of summary.disagreements) {
      lines.push(`- **${d.issue}**`, ...Object.entries(d.positions ?? {}).map(([k, v]) => `  - ${k}: ${v}`));
    }
    lines.push('');
  }
  const actions = summary.nextActions ?? [];
  if (actions.length) lines.push('## 다음 할 일', ...actions.map((a, i) => `- [${mark?.done.includes(i) ? 'x' : ' '}] ${a}`), '');
  const open = (qna?.items ?? []).filter((q) => q.open);
  if (open.length) lines.push('## 남은 질문', ...open.map((q) => `- (${q.view}) ${q.question}`), '');
  return lines.join('\n');
}

// 예상 질문 Q&A 패널 (토론 결과 활용 > 예상 질문)
export function QnaPanel({ id, qna, onChange }: { id: string; qna: QnaSet | null; onChange: (q: QnaSet) => void }) {
  const { agents } = useApp();
  const usable = usableAgents(agents);
  const [seat, setSeat] = useState<Seat | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<'ok' | 'fail' | null>(null);
  const first = usable[0];
  const s = seat ?? (first ? { agentId: first.id, model: '', label: first.name } : null);

  async function make() {
    setBusy(true);
    setError(null);
    try {
      onChange(await api.debateQna(id, s));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const asText = (q: QnaSet) => q.items.map((x, i) => `Q${i + 1}. (${x.view}) ${x.question}\nA. ${x.answer}`).join('\n\n');

  return (
    <VStack gap={3}>
      <Text type="supporting" color="secondary">
        이 결론을 보고할 때 대표·개발 리드·법무·재무·고객 지원 쪽에서 나올 만한 날카로운 질문과 답변 초안을 만듭니다. 토론에서 답이 안 나온 질문은 따로 표시합니다.
      </Text>
      {s && (
        <HStack gap={2} align="end" wrap="wrap">
          <AgentModelPicker seat={s} onChange={setSeat} labelPrefix="질문 만들기" withPersona={false} />
          <Button label={qna ? '다시 만들기' : '예상 질문 만들기'} variant={qna ? 'secondary' : 'primary'} isLoading={busy} clickAction={make} />
        </HStack>
      )}
      {busy && <Text type="supporting" color="secondary">질문을 만들고 있습니다. 30초~1분 걸립니다.</Text>}
      {error && <Banner status="error" title="예상 질문을 만들지 못했습니다" description={error} />}
      {qna && (
        <VStack gap={2}>
          {qna.items.map((x, i) => {
            const open = Boolean(x.open);
            return (
              <Card key={i} padding={3} variant={open ? 'muted' : undefined}>
                <VStack gap={1}>
                  <Text type="supporting" color="secondary">
                    {x.view}
                    {open ? ' · 더 정해야 함' : ''}
                  </Text>
                  <Text weight="bold">{x.question}</Text>
                  <Text color="secondary">{x.answer}</Text>
                </VStack>
              </Card>
            );
          })}
          <HStack gap={2} align="center">
            <Text type="supporting" color="secondary">
              {qna.by.label} · {new Date(qna.at).toLocaleString('ko-KR')}
            </Text>
            <span style={{ flexGrow: 1 }} />
            <Button
              label={copied === 'ok' ? '복사했습니다' : copied === 'fail' ? '복사하지 못했습니다' : '질문과 답 복사'}
              variant="secondary"
              size="sm"
              clickAction={async () => {
                setCopied((await copyText(asText(qna))) ? 'ok' : 'fail');
                setTimeout(() => setCopied(null), 1500);
              }}
            />
          </HStack>
        </VStack>
      )}
    </VStack>
  );
}
