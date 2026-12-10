// 여러 AI가 쓴 글(기획서 초안, 수정본 후보)을 나란히 비교하고 하나를 고른다.
// 목차가 같으면 섹션마다 다른 AI의 글을 골라 합칠 수도 있다.
import { useMemo, useState } from 'react';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { Banner } from '@astryxdesign/core/Banner';
import { Card } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { SafeMarkdown as Markdown } from './SafeMarkdown';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import type { Seat } from '../api';
import { modelLabel } from '../api';
import { AgentIcon } from './AgentIcon';

export interface CompareOption {
  seat: Seat;
  text?: string;
  error?: string;
}

interface Section {
  heading: string;
  text: string;
}

// 제목 줄(#, ##)마다 끊는다. 첫 제목 앞 내용은 heading이 빈 섹션.
function splitSections(text: string): Section[] {
  const out: Section[] = [{ heading: '', text: '' }];
  for (const line of text.split('\n')) {
    if (/^#{1,2}\s+\S/.test(line)) out.push({ heading: line.replace(/^#+\s+/, '').trim(), text: `${line}\n` });
    else out[out.length - 1].text += `${line}\n`;
  }
  return out.filter((s, i) => i > 0 || s.text.trim());
}

// 같은 AI를 여러 번 고른 경우 모델 이름으로 구분한다
function seatName(seat: Seat, all: Seat[]) {
  const dup = all.filter((s) => s.label === seat.label).length > 1;
  return dup && seat.model ? `${seat.label} · ${modelLabel(seat.model)}` : seat.label;
}

export function CompareView({
  options,
  pickLabel,
  onPick,
}: {
  options: CompareOption[];
  pickLabel: string;
  onPick: (text: string, seats: Seat[]) => Promise<unknown> | void;
}) {
  const ready = options.filter((o): o is CompareOption & { text: string } => Boolean(o.text));
  const seats = options.map((o) => o.seat);
  const sections = useMemo(() => ready.map((o) => splitSections(o.text)), [ready]);
  // 모든 후보의 목차가 같을 때만 섹션별로 섞을 수 있다
  const aligned =
    ready.length > 1 &&
    sections[0].length > 1 &&
    sections.every((list) => list.length === sections[0].length && list.every((s, i) => s.heading === sections[0][i].heading));
  const [mode, setMode] = useState('whole');
  const [mix, setMix] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);

  async function pick(text: string, picked: Seat[]) {
    setBusy(true);
    try {
      await onPick(text, picked);
    } finally {
      setBusy(false);
    }
  }

  return (
    <VStack gap={4}>
      {aligned && (
        <SegmentedControl label="고르는 방법" value={mode} onChange={setMode} size="sm">
          <SegmentedControlItem value="whole" label="하나 고르기" />
          <SegmentedControlItem value="mix" label="섹션별로 골라 합치기" />
        </SegmentedControl>
      )}

      {mode === 'mix' && aligned ? (
        <VStack gap={3}>
          {sections[0].map((sec, i) => (
            <Card key={i} padding={3}>
              <VStack gap={2}>
                <HStack gap={2} align="center" wrap="wrap">
                  <Text weight="bold" maxLines={1} style={{ flex: '1 1 200px', minWidth: 0 }}>
                    {sec.heading || '머리말'}
                  </Text>
                  <SegmentedControl label={`${sec.heading || '머리말'}에 쓸 글`} value={String(mix[i] ?? 0)} onChange={(v) => setMix(sections[0].map((_, j) => (j === i ? Number(v) : (mix[j] ?? 0))))} size="sm">
                    {ready.map((o, k) => (
                      <SegmentedControlItem key={k} value={String(k)} label={seatName(o.seat, seats)} />
                    ))}
                  </SegmentedControl>
                </HStack>
                <div className="doc-view compact" style={{ whiteSpace: 'normal' }}>
                  <Markdown>{sections[mix[i] ?? 0][i].text}</Markdown>
                </div>
              </VStack>
            </Card>
          ))}
          <Button
            label={`섹션별로 고른 글로 ${pickLabel}`}
            variant="primary"
            size="lg"
            width="100%"
            isLoading={busy}
            clickAction={() =>
              pick(
                sections[0].map((_, i) => sections[mix[i] ?? 0][i].text.trimEnd()).join('\n\n'),
                [...new Set(sections[0].map((_, i) => mix[i] ?? 0))].map((k) => ready[k].seat),
              )
            }
          />
        </VStack>
      ) : (
        <Grid columns={{ minWidth: 320 }} gap={4} align="start">
          {options.map((o, k) => (
            <Card key={k} padding={3}>
              <VStack gap={3}>
                <HStack gap={2} align="center">
                  <AgentIcon id={o.seat.agentId} name={o.seat.label} size={24} />
                  <Text weight="bold">{seatName(o.seat, seats)}</Text>
                  <span style={{ flexGrow: 1 }} />
                  {o.text && (
                    <Text type="supporting" color="secondary">
                      {o.text.length.toLocaleString()}자
                    </Text>
                  )}
                </HStack>
                {o.error ? (
                  <Banner status="error" title="쓰지 못했습니다" description={o.error} />
                ) : (
                  <>
                    <div className="doc-view compare" style={{ whiteSpace: 'normal' }}>
                      <Markdown>{o.text ?? ''}</Markdown>
                    </div>
                    <Button label={`이 글로 ${pickLabel}`} variant="primary" width="100%" isLoading={busy} clickAction={() => pick(o.text!, [o.seat])} />
                  </>
                )}
              </VStack>
            </Card>
          ))}
        </Grid>
      )}
    </VStack>
  );
}
