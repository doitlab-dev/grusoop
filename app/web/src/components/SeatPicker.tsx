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

export function useModels(agentId: string) {
  const { models } = useApp();
  const [list, setList] = useState<Model[]>([]);
  useEffect(() => {
    let alive = true;
    if (agentId) models(agentId).then((m) => alive && setList(m));
    return () => {
      alive = false;
    };
  }, [agentId, models]);
  return list;
}

export function AgentModelPicker({
  seat,
  onChange,
  labelPrefix,
  withPersona = true,
}: {
  seat: Seat;
  onChange: (seat: Seat) => void;
  labelPrefix: string;
  withPersona?: boolean;
}) {
  const { agents, personas, settings } = useApp();
  const usable = usableAgents(agents);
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
        value={seat.agentId}
        onChange={(agentId) => {
          const a = usable.find((x) => x.id === agentId);
          onChange({ ...seat, agentId, model: '', label: a?.name ?? agentId });
        }}
        options={usable.map((a) => ({ value: a.id, label: a.name }))}
      />
      <Selector
        label={`${labelPrefix} 모델`}
        isLabelHidden
        width="100%"
        value={seat.model}
        onChange={(model) => onChange({ ...seat, model })}
        options={models.map((m) => ({ value: m.id, label: m.label }))}
        placeholder="모델"
        isLoading={!models.length}
        hasSearch={models.length > 8}
      />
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
    const a = usable[seats.length % Math.max(usable.length, 1)];
    if (!a) return;
    onChange([...seats, { agentId: a.id, model: '', label: a.name, persona: personas[seats.length % Math.max(personas.length, 1)] ?? null }]);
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
