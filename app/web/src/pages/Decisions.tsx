// 의사결정 로그: 끝난 토론의 추천안·근거·다음 할 일을 시간순으로 모아 보고, 확정·보류·폐기와 결정 메모를 남긴다.
import { useEffect, useState } from 'react';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Card } from '@astryxdesign/core/Card';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { Token } from '@astryxdesign/core/Token';
import { Banner } from '@astryxdesign/core/Banner';
import { TextArea } from '@astryxdesign/core/TextArea';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Shell } from '../components/Shell';
import { api, type Decision, type DecisionStatus } from '../api';
import { useApp } from '../state';
import { useOrganize } from '../organize';

const STATUS: { id: DecisionStatus; label: string; color: 'gray' | 'green' | 'orange' | 'red' }[] = [
  { id: 'open', label: '검토 전', color: 'gray' },
  { id: 'confirmed', label: '확정', color: 'green' },
  { id: 'onhold', label: '보류', color: 'orange' },
  { id: 'dropped', label: '폐기', color: 'red' },
];

function monthLabel(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '날짜 없음' : `${d.getFullYear()}년 ${d.getMonth() + 1}월`;
}

function dayLabel(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}월 ${d.getDate()}일`;
}

export function Decisions() {
  const { go } = useApp();
  const organize = useOrganize();
  const [list, setList] = useState<Decision[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<'all' | DecisionStatus>('all');
  const [project, setProject] = useState('');

  useEffect(() => {
    api
      .decisions()
      .then(setList)
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  const patch = (id: string, change: Partial<Decision>) => setList((l) => (l ?? []).map((d) => (d.id === id ? { ...d, ...change } : d)));

  const shown = (list ?? []).filter((d) => (status === 'all' || d.status === status) && (!project || d.projectId === project));
  const months: { label: string; items: Decision[] }[] = [];
  for (const d of shown) {
    const label = monthLabel(d.createdAt);
    const last = months[months.length - 1];
    if (last && last.label === label) last.items.push(d);
    else months.push({ label, items: [d] });
  }

  return (
    <Shell title="의사결정 로그">
      <VStack gap={6}>
        <VStack gap={1}>
          <Text as="h1" type="display-3" weight="bold">
            의사결정 로그
          </Text>
          <Text color="secondary">끝난 토론의 추천안과 다음 할 일을 모아 봅니다. 실제로 어떻게 정했는지 상태와 메모로 남겨 두세요.</Text>
        </VStack>

        {list && list.length > 0 && (
          <VStack gap={2}>
            <SegmentedControl label="상태" value={status} onChange={(v) => setStatus(v as 'all' | DecisionStatus)} size="sm">
              <SegmentedControlItem value="all" label={`전체 ${list.length}`} />
              {STATUS.map((s) => (
                <SegmentedControlItem key={s.id} value={s.id} label={`${s.label} ${list.filter((d) => d.status === s.id).length}`} />
              ))}
            </SegmentedControl>
            {organize.projects.length > 0 && (
              <div className="side-chips" role="group" aria-label="프로젝트">
                <button type="button" className="side-chip" aria-pressed={!project} onClick={() => setProject('')}>
                  모든 프로젝트
                </button>
                {organize.projects.map((p) => (
                  <button key={p.id} type="button" className="side-chip" aria-pressed={project === p.id} onClick={() => setProject(project === p.id ? '' : p.id)}>
                    {p.name}
                  </button>
                ))}
              </div>
            )}
          </VStack>
        )}

        {error && <Banner status="error" title="의사결정 로그를 불러오지 못했습니다" description={error} />}
        {!list && !error && <Text color="secondary">불러오는 중…</Text>}
        {list && list.length === 0 && (
          <Card padding={5}>
            <VStack gap={3} hAlign="start">
              <Text weight="semibold">아직 끝난 토론이 없습니다.</Text>
              <Text type="supporting" color="secondary">
                함께 생각하기에서 토론을 마치면 사회자가 정리한 추천안이 여기에 쌓입니다.
              </Text>
              <Button label="토론 시작하기" variant="primary" size="sm" onClick={() => go('debate')} />
            </VStack>
          </Card>
        )}
        {list && list.length > 0 && shown.length === 0 && <Text color="secondary">조건에 맞는 결정이 없습니다.</Text>}

        {months.map((m) => (
          <section key={m.label} className="decision-month">
            <Text as="h2" weight="semibold" color="secondary">
              {m.label}
            </Text>
            <ol className="decision-list">
              {m.items.map((d) => (
                <li key={d.id} className="decision-item">
                  <DecisionCard
                    decision={d}
                    projectName={organize.projects.find((p) => p.id === d.projectId)?.name}
                    onOpen={() => go(`debate/${d.id}`)}
                    onSaved={(change) => patch(d.id, change)}
                  />
                </li>
              ))}
            </ol>
          </section>
        ))}
      </VStack>
    </Shell>
  );
}

function DecisionCard({
  decision: d,
  projectName,
  onOpen,
  onSaved,
}: {
  decision: Decision;
  projectName?: string;
  onOpen: () => void;
  onSaved: (change: Partial<Decision>) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [memo, setMemo] = useState(d.memo);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const meta = STATUS.find((s) => s.id === d.status) ?? STATUS[0];

  async function save(change: { status?: DecisionStatus; memo?: string }) {
    setBusy(true);
    setError(null);
    try {
      const r = await api.saveDecision(d.id, change);
      onSaved({ ...change, decidedAt: r.updatedAt });
      if (change.memo !== undefined) setEditing(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card padding={4}>
      <VStack gap={3}>
        <HStack gap={2} align="center" wrap="wrap">
          <Text type="supporting" color="secondary">
            {dayLabel(d.createdAt)}
          </Text>
          <Token label={meta.label} size="sm" color={meta.color} />
          {projectName && <Token label={projectName} size="sm" />}
          <span style={{ flexGrow: 1 }} />
          <Button label="토론 보기" variant="secondary" size="sm" onClick={onOpen} />
        </HStack>
        <VStack gap={1}>
          <Text weight="bold">{d.title}</Text>
          {d.recommendation && <Text>{d.recommendation}</Text>}
          {d.rationale && (
            <Text type="supporting" color="secondary" maxLines={4}>
              {d.rationale}
            </Text>
          )}
        </VStack>
        {d.nextActions.length > 0 && (
          <VStack gap={1}>
            <Text type="supporting" weight="semibold">
              다음 할 일
            </Text>
            <ul className="decision-actions">
              {d.nextActions.map((a, i) => (
                <li key={i}>
                  <Text type="supporting">{a}</Text>
                </li>
              ))}
            </ul>
          </VStack>
        )}
        <SegmentedControl label="결정 상태" value={d.status} onChange={(v) => !busy && save({ status: v as DecisionStatus })} size="sm">
          {STATUS.map((s) => (
            <SegmentedControlItem key={s.id} value={s.id} label={s.label} />
          ))}
        </SegmentedControl>
        {editing ? (
          <VStack gap={2}>
            <TextArea label="결정 메모" value={memo} onChange={setMemo} rows={3} placeholder="예: 3월 출시 범위에서는 빼고, 2분기에 다시 보기로 함 (기획 회의 3/12)" />
            <HStack gap={2}>
              <Button label="저장" variant="primary" size="sm" isDisabled={busy} onClick={() => save({ memo: memo.trim() })} />
              <Button
                label="취소"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setMemo(d.memo);
                  setEditing(false);
                }}
              />
            </HStack>
          </VStack>
        ) : d.memo ? (
          <VStack gap={1} hAlign="start">
            <Text type="supporting" weight="semibold">
              결정 메모
            </Text>
            <Text type="supporting" className="decision-memo">
              {d.memo}
            </Text>
            <Button label="메모 고치기" variant="secondary" size="sm" onClick={() => setEditing(true)} />
          </VStack>
        ) : (
          <HStack>
            <Button label="결정 메모 남기기" variant="secondary" size="sm" onClick={() => setEditing(true)} />
          </HStack>
        )}
        {error && <Banner status="error" title="저장하지 못했습니다" description={error} />}
      </VStack>
    </Card>
  );
}
