// AI 아이데이션: 아이디어가 없는 단계에서 여러 AI가 서로의 답을 보지 않고 각자 아이디어를 낸다.
// 마음에 드는 아이디어 카드를 골라 AI 토론으로 넘겨 검증·수렴한다.
import { useEffect, useState } from 'react';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { Button } from '@astryxdesign/core/Button';
import { Token } from '@astryxdesign/core/Token';
import { Banner } from '@astryxdesign/core/Banner';
import { Card } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Spinner } from '@astryxdesign/core/Spinner';
import { CheckCircleIcon } from '@heroicons/react/24/solid';
import { api, DEBATE_DRAFT_KEY, seatTag, subscribe, type Idea, type IdeationInfo, type Seat } from '../api';
import { Shell } from '../components/Shell';
import { AgentIcon } from '../components/AgentIcon';
import { SeatList, labelSeats, seatsReady } from '../components/SeatPicker';
import { useApp, usableAgents } from '../state';

const COUNTS = [3, 5, 10];

export function IdeationSetup() {
  const { agents, roles, go } = useApp();
  const usable = usableAgents(agents);
  const [topic, setTopic] = useState('');
  const [brief, setBrief] = useState('');
  const [showBrief, setShowBrief] = useState(false);
  const [seats, setSeats] = useState<Seat[]>([]);
  const [count, setCount] = useState(5);
  const [error, setError] = useState<string | null>(null);

  // 연결된 AI로 기본 참여자 3명을 채운다 (페르소나를 다르게 해 아이디어가 겹치지 않게)
  useEffect(() => {
    if (seats.length || !usable.length) return;
    const picks = ['pm', 'end-user', 'critic'].map((rid, i) => ({
      agentId: usable[i % usable.length].id,
      model: '',
      label: usable[i % usable.length].name,
      persona: null,
      role: roles.find((r) => r.id === rid) ?? null,
    }));
    setSeats(picks);
  }, [usable.length, roles.length]); // eslint-disable-line react-hooks/exhaustive-deps

  async function start() {
    setError(null);
    try {
      const name = (id: string) => usable.find((a) => a.id === id)?.name ?? id;
      const { id } = await api.startIdeation({ topic, brief, seats: labelSeats(seats, name), count });
      go(`ideation/${id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <Shell title="함께 발굴하기" crumb="새 아이데이션">
      <VStack gap={6}>
        <VStack gap={1}>
          <Text as="h1" type="large" weight="bold">
            AI와 아이디어 발굴하기
          </Text>
          <Text color="secondary">아직 정해진 아이디어가 없어도 됩니다. 주제만 적으면 여러 AI가 서로의 답을 보지 않고 각자 아이디어를 냅니다.</Text>
        </VStack>
        <TextArea label="무엇에 대한 아이디어가 필요한가요" value={topic} onChange={setTopic} rows={3} placeholder="예: 동네 카페 단골 손님을 늘릴 서비스" />
        {showBrief ? (
          <TextArea
            label="배경·조건"
            isOptional
            value={brief}
            onChange={setBrief}
            rows={3}
            placeholder="예: 목표는 재방문율, 타깃은 20~30대 직장인, 예산 월 100만 원, 개발자 1명"
          />
        ) : (
          <div>
            <Button label="+ 목표·타깃·예산 같은 조건 적기" variant="ghost" size="sm" onClick={() => setShowBrief(true)} />
          </div>
        )}
        <SeatList seats={seats} onChange={setSeats} noun="참여 AI" min={1} />
        <VStack gap={2}>
          <Text color="secondary">AI마다 몇 개씩 낼까요?</Text>
          <HStack gap={2}>
            {COUNTS.map((n) => (
              <Token key={n} label={`${n}개`} color={count === n ? 'blue' : 'default'} onClick={() => setCount(n)} />
            ))}
          </HStack>
        </VStack>
        {agents && !usable.length && <Banner status="warning" title="아이디어를 낼 AI가 없습니다" description="AI 에이전트 화면에서 하나 이상 연결하세요." />}
        {error && <Banner status="error" title="시작하지 못했습니다" description={error} />}
        <Button label="아이디어 발굴 시작" variant="primary" size="lg" width="100%" clickAction={start} isDisabled={!topic.trim() || !seatsReady(seats)} />
      </VStack>
    </Shell>
  );
}

type IdeationEvent = { type: 'result'; index: number; result: IdeationInfo['results'][number] } | { type: 'ideas-done' } | { type: 'renamed'; title: string };

export function IdeationRoom({ id }: { id: string }) {
  const { go, refreshHistory } = useApp();
  const [info, setInfo] = useState<IdeationInfo | null>(null);
  const [missing, setMissing] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());

  useEffect(() => {
    api
      .ideation(id)
      .then(setInfo)
      .catch(() => setMissing(true));
    return subscribe<IdeationEvent>(
      `/api/ideations/${id}/stream`,
      (e) => {
        if (e.type === 'result') setInfo((s) => s && { ...s, results: s.results.map((r, i) => (i === e.index ? e.result : r)) });
        else if (e.type === 'ideas-done') {
          setInfo((s) => s && { ...s, status: 'done' });
          refreshHistory();
        } else if (e.type === 'renamed') {
          setInfo((s) => s && { ...s, title: e.title });
          refreshHistory();
        }
      },
      () => {},
    );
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

  const all = info.results.flatMap((r) => r.ideas.map((idea) => ({ idea, seat: info.seats.find((x) => x.key === r.seat) })));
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
    const topic =
      chosen.length === 1
        ? `'${chosen[0].idea.title}' 아이디어를 실행할 만한가? 어떻게 다듬을까?`
        : `${info!.topic} — 고른 아이디어 ${chosen.length}개 중 무엇을, 어떻게 조합해 추진할까?`;
    const context = [`아이데이션 주제: ${info!.topic}`, info!.brief ? `조건: ${info!.brief}` : '', '', '[고른 아이디어]', ...lines].filter((l) => l !== null).join('\n');
    sessionStorage.setItem(DEBATE_DRAFT_KEY, JSON.stringify({ topic, context, name: '고른 아이디어' }));
    go('debate');
  }

  const running = info.status === 'running';
  return (
    <Shell title="함께 발굴하기" crumb={info.title} wide>
      <VStack gap={5}>
        <VStack gap={1}>
          <Text as="h1" type="large" weight="bold">
            {info.topic}
          </Text>
          {info.brief && <Text color="secondary">조건: {info.brief}</Text>}
          <Text type="supporting" color="secondary">
            {running ? 'AI들이 서로의 답을 보지 않고 각자 아이디어를 내고 있습니다.' : `아이디어 ${all.length}개 · 토론할 아이디어를 하나 이상 고르세요. 여러 개를 고르면 조합을 토론합니다.`}
          </Text>
        </VStack>

        <Grid columns={{ minWidth: 320 }} gap={6} align="start">
          {info.seats.map((seat, i) => {
            const r = info.results[i];
            return (
              <VStack key={seat.key} gap={2}>
                <HStack gap={2} align="center">
                  <AgentIcon id={seat.agentId} name={seat.label} size={28} />
                  <Text weight="bold">
                    {seat.label} <Text color="secondary">· {seatTag(seat)}</Text>
                  </Text>
                  <span style={{ flexGrow: 1 }} />
                  {r?.state === 'running' ? <Spinner size="sm" label="아이디어 내는 중" /> : <Text type="supporting" color="secondary">{r?.ideas.length ?? 0}개</Text>}
                </HStack>
                {r?.state === 'error' && <Banner status={r.limited ? 'warning' : 'error'} title={r.limited ? '사용량 한도에 걸렸습니다' : '아이디어를 받지 못했습니다'} description={r.error} />}
                {r?.state === 'running' &&
                  [0, 1, 2].map((k) => (
                    <Card key={k} padding={3}>
                      <VStack gap={2}>
                        <Skeleton width={120} height={14} index={k} />
                        <Skeleton width="90%" height={8} index={k} />
                      </VStack>
                    </Card>
                  ))}
                {r?.ideas.map((idea) => (
                  <IdeaCard key={idea.id} idea={idea} on={picked.has(idea.id)} onToggle={() => toggle(idea.id)} />
                ))}
              </VStack>
            );
          })}
        </Grid>

        {!running && all.length > 0 && (
          <div className="idea-bar">
            <HStack gap={2} align="center" wrap="wrap">
              <Text>
                {chosen.length ? `${chosen.length}개 고름` : '카드를 눌러 토론할 아이디어를 고르세요'}
              </Text>
              <span style={{ flexGrow: 1 }} />
              {chosen.length > 0 && <Button label="선택 해제" variant="ghost" size="sm" onClick={() => setPicked(new Set())} />}
              <Button label="고른 아이디어로 토론하기" variant="primary" onClick={toDebate} isDisabled={!chosen.length} />
            </HStack>
          </div>
        )}
      </VStack>
    </Shell>
  );
}

function IdeaCard({ idea, on, onToggle }: { idea: Idea; on: boolean; onToggle: () => void }) {
  return (
    <button type="button" className={`idea-card${on ? ' on' : ''}`} onClick={onToggle} aria-pressed={on}>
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
    </button>
  );
}
