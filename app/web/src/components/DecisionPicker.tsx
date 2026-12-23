// 시작 화면의 '지난 결정과 대조': 의사결정 로그에서 확정·보류·폐기로 정한 것을 골라 함께 넘긴다.
// 프로젝트를 고르면 그 프로젝트의 결정이 모두 골라지고, 새 기록도 그 프로젝트에 들어간다.
import { useEffect, useState } from 'react';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { api, type Decision, type DecisionStatus } from '../api';
import { useOrganize } from '../organize';

export const DECISION_LABEL: Record<Exclude<DecisionStatus, 'open'>, string> = { confirmed: '확정', onhold: '보류', dropped: '폐기' };
const MAX = 20; // 한 번에 넘기는 수 (서버와 같다)
const SHOWN = 12;

export function useDecisions() {
  const [list, setList] = useState<Decision[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [project, setProject] = useState<string | null>(null);
  useEffect(() => {
    api
      .decisions()
      .then((all) => setList(all.filter((d) => d.status !== 'open')))
      .catch(() => {}); // 결정을 못 읽어도 시작은 할 수 있다
  }, []);
  return { list, picked, setPicked, project, setProject };
}

// 토론에는 참고 자료 글로 넘긴다
export function decisionContext(d: ReturnType<typeof useDecisions>) {
  const chosen = d.list.filter((x) => d.picked.includes(x.id));
  if (!chosen.length) return '';
  return [
    '## 전에 내린 결정',
    '확정은 추천안대로 하기로 한 것, 폐기는 하지 않기로 한 것, 보류는 미룬 것입니다. 메모가 있으면 메모가 우선입니다. 이 결정과 다른 의견을 내려면 무엇이 달라졌는지 밝히세요.',
    ...chosen.map((x) => `- [${DECISION_LABEL[x.status as keyof typeof DECISION_LABEL]}] ${x.title}: ${x.recommendation}${x.memo ? ` (메모: ${x.memo})` : ''}`),
  ].join('\n');
}

export function DecisionPicker({ value: d }: { value: ReturnType<typeof useDecisions> }) {
  const { projects } = useOrganize();
  const [all, setAll] = useState(false);
  const list = d.project ? d.list.filter((x) => x.projectId === d.project) : d.list;
  const shown = all ? list : list.slice(0, SHOWN);
  const usedProjects = projects.filter((p) => d.list.some((x) => x.projectId === p.id));

  function pickProject(id: string) {
    const next = d.project === id ? null : id;
    d.setProject(next);
    d.setPicked(next ? d.list.filter((x) => x.projectId === next).slice(0, MAX).map((x) => x.id) : []);
  }

  return (
    <VStack gap={1.5}>
      <HStack gap={1.5} align="center" wrap="wrap">
        <span className="material-label">지난 결정</span>
        {d.list.length === 0 && (
          <Text type="supporting" color="secondary">
            의사결정 로그에서 확정·보류·폐기로 표시한 결정과 대조합니다.
          </Text>
        )}
        {usedProjects.map((p) => (
          <button key={p.id} type="button" className="side-chip" aria-pressed={d.project === p.id} onClick={() => pickProject(p.id)}>
            {p.name}
          </button>
        ))}
      </HStack>
      {d.picked.length >= MAX && (
        <Text type="supporting" color="secondary">
          결정은 한 번에 {MAX}개까지 고를 수 있습니다.
        </Text>
      )}
      {list.length > 0 && (
        <HStack gap={1.5} align="center" wrap="wrap" className="material-body">
          {shown.map((x) => {
            const on = d.picked.includes(x.id);
            return (
              <button
                key={x.id}
                type="button"
                className="lib-chip decision-chip"
                aria-pressed={on}
                title={x.memo || x.recommendation}
                disabled={!on && d.picked.length >= MAX}
                onClick={() => d.setPicked(on ? d.picked.filter((id) => id !== x.id) : [...d.picked, x.id])}
              >
                {on ? '✓ ' : '+ '}
                {DECISION_LABEL[x.status as keyof typeof DECISION_LABEL]} · {x.title}
              </button>
            );
          })}
          {list.length > SHOWN && (
            <button type="button" className="home-link" onClick={() => setAll(!all)}>
              {all ? '접기' : `${list.length - SHOWN}개 더 보기`}
            </button>
          )}
        </HStack>
      )}
    </VStack>
  );
}
