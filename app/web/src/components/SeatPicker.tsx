// 토론 참가자·리뷰어 목록: 줄마다 AI, 모델, 관점을 고른다
import { useEffect, useState } from 'react';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Selector } from '@astryxdesign/core/Selector';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Text } from '@astryxdesign/core/Text';
import { XMarkIcon } from '@heroicons/react/24/outline';
import type { Model, Seat } from '../api';
import { useApp, usableAgents } from '../state';
import { AgentIcon } from './AgentIcon';

const NO_PERSONA = '__none';

// 고른 AI의 모델 목록. AI를 바꾸면 새 목록이 올 때까지 빈 목록이다 (앞 AI의 모델이 남아 보이지 않게)
export function useModels(agentId: string) {
  const { models } = useApp();
  const [got, setGot] = useState<{ agentId: string; list: Model[] }>({ agentId: '', list: [] });
  useEffect(() => {
    let alive = true;
    if (agentId)
      models(agentId)
        .then((m) => alive && setGot({ agentId, list: m }))
        .catch(() => alive && setGot({ agentId, list: [] }));
    return () => {
      alive = false;
    };
  }, [agentId, models]);
  return got.agentId === agentId ? got.list : EMPTY_MODELS;
}

const EMPTY_MODELS: Model[] = [];

// 모든 자리에 AI를 골랐는지 (추가한 자리는 'AI 에이전트 선택'으로 비어 있다)
export const seatsReady = (seats: Seat[]) => seats.length > 0 && seats.every((s) => Boolean(s.agentId));

// 새로 추가하는 자리: 앱이 아무 AI나 고르지 않고 사용자가 고르게 둔다
export const emptySeat = (persona: Seat['persona'] = null): Seat => ({ agentId: '', model: '', label: '', persona });

export function AgentModelPicker({
  seat,
  onChange,
  labelPrefix,
  withPersona = true,
  onlyWritable = false,
}: {
  seat: Seat;
  onChange: (seat: Seat) => void;
  labelPrefix: string;
  withPersona?: boolean;
  onlyWritable?: boolean; // 파일을 직접 고칠 수 있는 AI만 (Claude, Codex)
}) {
  const { agents, personas, roles, settings } = useApp();
  const usable = usableAgents(agents).filter((a) => !onlyWritable || a.writable);
  const models = useModels(seat.agentId);
  const agent = usable.find((a) => a.id === seat.agentId);

  // 모델 목록이 오면 기본 모델을 고른다: 메인 AI면 설정한 모델, 아니면 첫 모델
  useEffect(() => {
    if (!models.length || models.some((m) => m.id === seat.model)) return;
    const main = settings?.mainAgent;
    const preferred = main?.agentId === seat.agentId ? models.find((m) => m.id === main.model) : undefined;
    onChange({ ...seat, model: (preferred ?? models[0]).id });
  }, [models]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <HStack gap={2} align="center" width="100%">
      <AgentIcon id={seat.agentId} name={agent?.name ?? '?'} size={28} />
      <Selector
        label={`${labelPrefix} AI`}
        isLabelHidden
        width="100%"
        value={seat.agentId || undefined}
        placeholder="AI 에이전트 선택"
        onChange={(agentId) => {
          if (agentId === seat.agentId) return;
          const a = usable.find((x) => x.id === agentId);
          onChange({ ...seat, agentId, model: '', label: a?.name ?? agentId });
        }}
        options={usable.map((a) => ({ value: a.id, label: a.name }))}
      />
      <Selector
        label={`${labelPrefix} 모델`}
        isLabelHidden
        width="100%"
        value={models.some((m) => m.id === seat.model) ? seat.model : undefined}
        onChange={(model) => onChange({ ...seat, model })}
        options={models.map((m) => ({ value: m.id, label: m.label }))}
        placeholder={seat.agentId ? '모델 불러오는 중' : '모델'}
        isDisabled={!seat.agentId}
        isLoading={Boolean(seat.agentId) && !models.length}
        hasSearch={models.length > 8}
      />
      {withPersona && (
        <Selector
          label={`${labelPrefix} 페르소나`}
          isLabelHidden
          width="100%"
          value={seat.role?.id ?? NO_PERSONA}
          onChange={(id) => onChange({ ...seat, role: roles.find((r) => r.id === id) ?? null })}
          options={[{ value: NO_PERSONA, label: '페르소나 없음' }, ...roles.map((r) => ({ value: r.id, label: r.name, description: [r.title, r.tendency].filter(Boolean).join(' · ') }))]}
        />
      )}
      {withPersona && (
        <Selector
          label={`${labelPrefix} 관점`}
          isLabelHidden
          width="100%"
          value={seat.persona?.id ?? NO_PERSONA}
          onChange={(id) => onChange({ ...seat, persona: personas.find((p) => p.id === id) ?? null })}
          options={[{ value: NO_PERSONA, label: '관점 없음' }, ...personas.map((p) => ({ value: p.id, label: p.name, description: p.description }))]}
        />
      )}
    </HStack>
  );
}

export function SeatList({
  seats,
  onChange,
  noun,
  min = 1,
  max = 6,
}: {
  seats: Seat[];
  onChange: (seats: Seat[]) => void;
  noun: string;
  min?: number;
  max?: number;
}) {
  const { agents, personas } = useApp();
  const usable = usableAgents(agents);

  function add() {
    if (!usable.length) return;
    onChange([...seats, emptySeat(personas[seats.length % Math.max(personas.length, 1)] ?? null)]);
  }

  return (
    <VStack gap={2}>
      <Text color="secondary">
        {noun} {seats.length}명 · 최대 {max}명
      </Text>
      {seats.map((seat, i) => (
        <HStack key={i} gap={2} align="center">
          <AgentModelPicker
            seat={seat}
            labelPrefix={`${noun} ${i + 1}`}
            onChange={(s) => onChange(seats.map((x, j) => (j === i ? s : x)))}
          />
          <IconButton
            label={`${noun} ${i + 1} 삭제`}
            variant="secondary"
            icon={<XMarkIcon width={14} height={14} />}
            isDisabled={seats.length <= min}
            onClick={() => onChange(seats.filter((_, j) => j !== i))}
          />
        </HStack>
      ))}
      {seats.length < max && (
        <div>
          <Button label={`+ ${noun} 추가`} variant="secondary" onClick={add} isDisabled={!usable.length} />
        </div>
      )}
    </VStack>
  );
}

// 같은 AI가 여러 번 나오면 "Claude 2"처럼 이름을 구분한다
export function labelSeats(seats: Seat[], agentName: (id: string) => string): Seat[] {
  const count = new Map<string, number>();
  return seats.map((s) => {
    const base = agentName(s.agentId);
    const n = (count.get(base) ?? 0) + 1;
    count.set(base, n);
    const dup = seats.filter((x) => agentName(x.agentId) === base).length > 1;
    return { ...s, label: dup ? `${base} ${n}` : base };
  });
}
