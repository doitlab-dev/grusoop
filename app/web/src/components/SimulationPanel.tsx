// 모의실험: 실제로 있을 법한 상황을 AI마다 따로 문서만 보고 판정하게 해, 답이 갈리는 모호한 문장을 찾는다.
import { useEffect, useState } from 'react';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { Banner } from '@astryxdesign/core/Banner';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Token } from '@astryxdesign/core/Token';
import { CheckIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { api, type ReviewInfo, type SimCase } from '../api';
import { AgentIcon } from './AgentIcon';

const MAX_CASES = 12;
const AGREE = {
  split: { label: '답이 갈림', color: 'red' },
  missing: { label: '문서에 답이 없음', color: 'orange' },
  unknown: { label: '견주지 못함', color: 'gray' },
  same: { label: '답이 같음', color: 'green' },
} as const;
const ORDER = ['split', 'missing', 'unknown', 'same'] as const;
const STEP = { cases: '문서에서 있을 법한 상황을 만들고 있습니다…', answers: 'AI들이 서로의 답을 보지 않고 문서만 보고 답하고 있습니다…', compare: '답이 같은지 견주고 있습니다…' } as const;

// onMoved: 갈린 상황을 리뷰 의견으로 넘긴 뒤 (넘긴 의견 id)
export function SimulationPanel({ info, onMoved }: { info: ReviewInfo; onMoved: (itemIds: string[]) => void }) {
  const sim = info.sim;
  const [draft, setDraft] = useState<string[]>([]);
  const [editing, setEditing] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const moved = (c: SimCase) => info.items.some((it) => it.id === `sim-${c.id}`);

  // 새 상황이나 새 결과가 오면 그것으로 맞춘다. 갈린 상황은 미리 골라 둔다
  const key = `${sim?.at ?? ''}:${sim?.cases[0]?.id ?? ''}`;
  useEffect(() => {
    setDraft(sim?.cases.map((c) => c.q) ?? []);
    setEditing(!sim?.at);
    setPicked(new Set(sim?.cases.filter((c) => c.agree === 'split' || c.agree === 'missing').map((c) => c.id)));
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  async function act(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  const ready = draft.map((q) => q.trim()).filter(Boolean);
  const chosen = (sim?.cases ?? []).filter((c) => picked.has(c.id) && !moved(c));
  const count = (k: keyof typeof AGREE) => sim?.cases.filter((c) => c.agree === k).length ?? 0;

  if (info.simulating) {
    return (
      <VStack gap={3} hAlign="center">
        <Spinner size="sm" />
        <Text color="secondary">{STEP[info.simulating]}</Text>
        <Button label="멈추기" variant="secondary" size="sm" clickAction={() => act(() => api.stopExtras(info.id, 'sim'))} />
      </VStack>
    );
  }

  return (
    <VStack gap={6}>
      {(error ?? info.simError) && <Banner status="error" title="모의실험을 하지 못했습니다" description={error ?? info.simError ?? undefined} />}
      {info.reviewers.length < 2 && <Banner status="warning" title="AI가 둘 이상이어야 답을 견줄 수 있습니다" />}

      {editing || !sim?.at ? (
        <VStack gap={4}>
          {draft.length > 0 && (
            <ol className="sim-draft">
              {draft.map((q, i) => (
                <li key={i}>
                  <input aria-label={`상황 ${i + 1}`} value={q} maxLength={300} placeholder="예: 결제 8일째에 환불을 요청하면?" onChange={(e) => setDraft(draft.map((x, j) => (j === i ? e.target.value : x)))} />
                  <button type="button" className="ws-icon" aria-label={`상황 ${i + 1} 빼기`} onClick={() => setDraft(draft.filter((_, j) => j !== i))}>
                    <XMarkIcon width={16} height={16} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ol>
          )}
          <HStack gap={2} align="center" wrap="wrap">
            <Button label={draft.length ? '새로 제안받기' : '상황 제안받기'} variant={draft.length ? 'ghost' : 'primary'} clickAction={() => act(() => api.simCases(info.id))} />
            {draft.length < MAX_CASES && <Button label="직접 적기" variant="secondary" onClick={() => setDraft([...draft, ''])} />}
            <span style={{ flexGrow: 1 }} />
            {sim?.at && <Button label="결과로 돌아가기" variant="ghost" onClick={() => setEditing(false)} />}
            {draft.length > 0 && (
              <Button label={`${ready.length}개 상황으로 모의실험`} variant="primary" isDisabled={!ready.length || info.reviewers.length < 2} clickAction={() => act(() => api.simRun(info.id, ready))} />
            )}
          </HStack>
          {draft.length > 0 && (
            <Text type="supporting" color="secondary">
              AI 호출 {info.reviewers.length + 1}회 · AI {info.reviewers.length}명이 따로 답하고, 한 번 더 불러 답을 견줍니다.
            </Text>
          )}
        </VStack>
      ) : (
        <>
          <HStack gap={2} align="center" wrap="wrap">
            {ORDER.map((k) => count(k) > 0 && <Token key={k} label={`${AGREE[k].label} ${count(k)}개`} color={AGREE[k].color} />)}
            <span style={{ flexGrow: 1 }} />
            <Button label="상황 바꿔서 다시" variant="secondary" size="sm" onClick={() => setEditing(true)} />
          </HStack>
          <Text type="supporting" color="secondary">
            {sim.version ? `수정본 ${sim.version}으로 시험했습니다. ` : ''}답이 같아도 AI들이 똑같이 잘못 읽었을 수 있습니다. 중요한 상황은 직접 확인하세요.
          </Text>
          {Boolean(sim.errors?.length) && <Banner status="warning" title="일부 AI의 답을 받지 못했습니다" description={sim.errors!.join(' / ')} />}
          <ul className="sim-results">
            {[...sim.cases]
              .sort((a, b) => ORDER.indexOf(a.agree ?? 'unknown') - ORDER.indexOf(b.agree ?? 'unknown'))
              .map((c) => {
                const meta = AGREE[c.agree ?? 'unknown'];
                const on = picked.has(c.id);
                const canPick = (c.agree === 'split' || c.agree === 'missing') && !moved(c);
                return (
                  <li key={c.id}>
                    <div className="sim-q">
                      {canPick && (
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={on}
                          aria-label={`'${c.q}'를 고칠 의견으로 고르기`}
                          onClick={() =>
                            setPicked((s) => {
                              const n = new Set(s);
                              if (n.has(c.id)) n.delete(c.id);
                              else n.add(c.id);
                              return n;
                            })
                          }
                        >
                          <span className="tick" aria-hidden="true">
                            {on && <CheckIcon width={14} height={14} strokeWidth={3} />}
                          </span>
                        </button>
                      )}
                      <strong>{c.q}</strong>
                      <Token label={moved(c) ? '의견으로 넘김' : meta.label} size="sm" color={moved(c) ? 'gray' : meta.color} />
                    </div>
                    {c.why && <p className="sim-why">{c.why}</p>}
                    <div className="sim-answers">
                      {c.answers?.map((a) => {
                        const r = info.reviewers.find((x) => x.key === a.reviewer);
                        return (
                          <div key={a.reviewer}>
                            <span className="conflict-who">
                              <AgentIcon id={r?.agentId ?? ''} name={r?.label ?? '?'} size={22} />
                              {r?.label ?? 'AI'}
                            </span>
                            <p>{a.answer}</p>
                            {a.quote ? <q>{a.quote}</q> : a.missing && <small>근거 문장 없음</small>}
                          </div>
                        );
                      })}
                    </div>
                  </li>
                );
              })}
          </ul>
          <HStack gap={3} align="center" justify="end" wrap="wrap">
            <Text type="supporting" color="secondary">
              넘긴 상황은 다른 리뷰 의견처럼 골라서 문서에 반영합니다.
            </Text>
            <Button
              label={`${chosen.length}개를 고칠 의견으로 넘기기`}
              variant="primary"
              isDisabled={!chosen.length}
              clickAction={() =>
                act(async () => {
                  const ids = chosen.map((c) => c.id);
                  await api.simToItems(info.id, ids);
                  onMoved(ids.map((id) => `sim-${id}`));
                })
              }
            />
          </HStack>
        </>
      )}
    </VStack>
  );
}
