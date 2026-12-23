// 엇갈린 의견: 한쪽을 따르면 다른 쪽을 따르기 어려운 의견을 나란히 놓고 한쪽·둘 다·짧은 토론 중에서 정한다.
import { Button } from '@astryxdesign/core/Button';
import { HStack } from '@astryxdesign/core/Layout';
import { DEBATE_DRAFT_KEY, seatTag, type Conflict, type ReviewInfo, type ReviewItem } from '../api';
import { useApp } from '../state';
import { AgentIcon } from './AgentIcon';
import type { ItemSelection } from './Views';

export function ConflictPanel({ info, selection, onClear }: { info: ReviewInfo; selection: ItemSelection; onClear: (c: Conflict) => Promise<unknown> }) {
  const { go } = useApp();
  const conflicts = info.conflicts ?? [];
  const itemOf = (id: string) => info.items.find((it) => it.id === id);
  const reviewerOf = (it?: ReviewItem) => info.reviewers.find((r) => r.key === it?.reviewer);

  // 그 쟁점의 의견 중 고른 쪽만 남긴다. side가 없으면 모두 고른다
  function choose(c: Conflict, side?: number) {
    const ids = c.sides.flatMap((s) => s.itemIds);
    const keep = side === undefined ? ids : c.sides[side].itemIds;
    selection.onToggle(ids.filter((id) => !keep.includes(id)), false);
    selection.onToggle(keep, true);
  }

  function debate(c: Conflict) {
    const context = [
      `검토한 문서: ${info.docName}`,
      '[엇갈린 의견]',
      ...c.sides.flatMap((s, i) => [
        `${i + 1}. ${s.claim}`,
        s.gain && `   얻는 것: ${s.gain}`,
        s.cost && `   포기하는 것: ${s.cost}`,
        ...s.itemIds.map((id) => {
          const it = itemOf(id);
          return `   - ${reviewerOf(it)?.label ?? 'AI'} (${it?.location || '전체'}): ${it?.text ?? ''}${it?.quote ? ` / 문서 문장: "${it.quote}"` : ''}`;
        }),
      ]),
    ]
      .filter(Boolean)
      .join('\n');
    sessionStorage.setItem(
      DEBATE_DRAFT_KEY,
      JSON.stringify({ topic: `${c.topic}: 어느 쪽으로 정할까?`, context, name: '엇갈린 의견', rounds: 2, fromReview: { reviewId: info.id, conflictId: c.id, title: info.title } }),
    );
    go('debate');
  }

  return (
    <section className="conflicts" aria-label="엇갈린 의견">
      <h2>엇갈린 의견 {conflicts.length}개</h2>
      {conflicts.map((c) => {
        const on = c.sides.map((s) => s.itemIds.every((id) => selection.picked.has(id)));
        return (
          <article key={c.id} className="conflict">
            <h3>{c.topic}</h3>
            <div className="conflict-sides">
              {c.sides.map((s, i) => (
                <div key={i} className={on[i] ? 'conflict-side on' : 'conflict-side'}>
                  <HStack gap={1.5} align="center" wrap="wrap">
                    {[...new Map(s.itemIds.map((id) => [itemOf(id)?.reviewer, reviewerOf(itemOf(id))])).values()].map(
                      (r) =>
                        r && (
                          <span key={r.key} className="conflict-who">
                            <AgentIcon id={r.agentId} name={r.label} size={22} />
                            {r.label}
                            <small>{seatTag(r)}</small>
                          </span>
                        ),
                    )}
                  </HStack>
                  <strong>{s.claim}</strong>
                  <dl>
                    {s.gain && (
                      <>
                        <dt>얻는 것</dt>
                        <dd>{s.gain}</dd>
                      </>
                    )}
                    {s.cost && (
                      <>
                        <dt>포기하는 것</dt>
                        <dd>{s.cost}</dd>
                      </>
                    )}
                  </dl>
                  <button type="button" className="side-chip" aria-pressed={on[i] && !on.some((x, j) => x && j !== i)} aria-label={`${c.topic}: '${s.claim}' 쪽만 반영`} disabled={selection.isDisabled} onClick={() => choose(c, i)}>
                    {on[i] && !on.some((x, j) => x && j !== i) ? '이쪽만 반영함' : '이쪽만 반영'}
                  </button>
                </div>
              ))}
            </div>
            {c.decided ? (
              <div className="conflict-decided">
                <strong>토론에서 정한 결론</strong>
                <p>{c.decided.text}</p>
                <span className="split-note">문서를 고칠 때 이 결론을 함께 전합니다.</span>
                <HStack gap={2}>
                  {c.decided.debateId && <Button label="토론 보기" variant="secondary" size="sm" onClick={() => go(`debate/${c.decided!.debateId}`)} />}
                  <Button label="결론 빼기" variant="ghost" size="sm" clickAction={async () => void (await onClear(c))} />
                </HStack>
              </div>
            ) : (
              <HStack gap={2} align="center" wrap="wrap">
                <Button label="둘 다 반영" variant="ghost" size="sm" isDisabled={selection.isDisabled} onClick={() => choose(c)} />
                <Button label="짧은 토론으로 정하기" variant="secondary" size="sm" onClick={() => debate(c)} />
              </HStack>
            )}
          </article>
        );
      })}
    </section>
  );
}
