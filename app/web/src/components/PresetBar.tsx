// AI 조합 프리셋: 자주 쓰는 참가자 구성을 이름 붙여 저장하고, 고르면 한 번에 채운다.
// 토론·리뷰·아이데이션이 같은 목록을 쓴다. 같은 이름으로 저장하면 그 프리셋을 덮어쓴다.
import { useEffect, useState } from 'react';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { Banner } from '@astryxdesign/core/Banner';
import { Token } from '@astryxdesign/core/Token';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { api, type Agent, type Persona, type Preset, type Role, type Seat } from '../api';

// 프리셋 자리를 화면의 자리로 바꾼다. 지금 쓸 수 없는 AI는 빼고, 뺀 개수를 같이 돌려준다.
export function presetSeats(p: Preset, usable: Agent[], personas: Persona[], roles: Role[]): { seats: Seat[]; skipped: number } {
  const seats: Seat[] = [];
  for (const s of p.seats) {
    const agent = usable.find((a) => a.id === s.agentId);
    if (!agent) continue;
    seats.push({
      agentId: agent.id,
      model: s.model ?? '',
      label: agent.name,
      persona: personas.find((x) => x.id === s.personaId) ?? null,
      role: roles.find((x) => x.id === s.roleId) ?? null,
    });
  }
  return { seats, skipped: p.seats.length - seats.length };
}

export function PresetBar({
  current,
  onApply,
  canSave = true,
  hint = '고르면 참가자 구성이 한 번에 바뀝니다',
}: {
  current?: () => Omit<Preset, 'id' | 'name'>; // 지금 구성 (없으면 저장 버튼을 숨긴다)
  onApply: (p: Preset) => void;
  canSave?: boolean;
  hint?: string;
}) {
  const [presets, setPresets] = useState<Preset[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.presets().then(setPresets).catch(() => {});
  }, []);

  async function save(list: Preset[]) {
    setError(null);
    try {
      setPresets(await api.savePresets(list));
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    }
  }

  async function add() {
    const n = name?.trim();
    if (!n || !current) return;
    const same = presets.find((p) => p.name === n);
    const next: Preset = { id: same?.id ?? `p${Date.now()}`, name: n, ...current() };
    if (await save(same ? presets.map((p) => (p.id === same.id ? next : p)) : [...presets, next])) {
      setActive(next.id);
      setName(null);
    }
  }

  if (!presets.length && !current) return null;
  return (
    <VStack gap={2}>
      {presets.length > 0 && (
        <>
          <Text type="supporting" color="secondary">
            AI 조합 프리셋 · {hint}
          </Text>
          <HStack gap={2} wrap="wrap">
            {presets.map((p) => (
              <Token
                key={p.id}
                label={p.name}
                size="md"
                color={active === p.id ? 'blue' : undefined}
                onClick={() => {
                  setActive(p.id);
                  onApply(p);
                }}
                onRemove={() => save(presets.filter((x) => x.id !== p.id))}
              />
            ))}
          </HStack>
        </>
      )}
      {current &&
        (name === null ? (
          <HStack gap={1}>
            <Button label="지금 구성을 프리셋으로 저장" variant="ghost" size="sm" isDisabled={!canSave} onClick={() => setName('')} />
          </HStack>
        ) : (
          <HStack gap={2} align="end">
            <TextInput
              label="프리셋 이름"
              description="같은 이름이 있으면 지금 구성으로 바꿉니다"
              value={name}
              onChange={setName}
              onEnter={add}
              placeholder="예: 출시 전 검증팀"
              width="100%"
              hasAutoFocus
            />
            <Button label="저장" variant="primary" clickAction={add} isDisabled={!name.trim()} />
            <Button label="취소" variant="secondary" onClick={() => setName(null)} />
          </HStack>
        ))}
      {error && (
        <Banner status="error" title="프리셋을 저장하지 못했습니다" description={error} />
      )}
    </VStack>
  );
}
