// 주제 다듬기: 시작 전에 AI가 짧은 질문 1~2개와 더 또렷한 글을 제안한다.
// 답을 고르면 그 답을 반영해 한 번 더 다듬고, '이대로 적용'을 누르면 입력칸을 바꾼다.
import { useState } from 'react';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { Banner } from '@astryxdesign/core/Banner';
import { Token } from '@astryxdesign/core/Token';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Spinner } from '@astryxdesign/core/Spinner';
import { TextInput } from '@astryxdesign/core/TextInput';
import { api, type Seat, type TopicRefinement } from '../api';

export function TopicRefiner({ kind, value, seat, onApply }: { kind: 'debate' | 'review'; value: string; seat?: Seat | null; onApply: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<TopicRefinement | null>(null);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);
  const noun = kind === 'debate' ? '주제' : '요청';

  async function ask(withAnswers: boolean) {
    if (!seat?.agentId || !value.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const list = withAnswers && result ? result.questions.map((q, i) => ({ q: q.q, a: answers[i] ?? '' })).filter((a) => a.a.trim()) : undefined;
      const r = await api.refineTopic({ kind, topic: value, agentId: seat.agentId, model: seat.model, answers: list });
      // 답을 반영해 다시 다듬었으면 앞선 질문은 그대로 두고 글만 바꾼다
      setResult(withAnswers && result ? { questions: result.questions, topic: r.topic } : r);
      if (!withAnswers) setAnswers({});
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <HStack gap={1}>
        <Button
          label={`${noun} 다듬기`}
          variant="ghost"
          size="sm"
          isDisabled={!value.trim() || !seat?.agentId}
          onClick={() => {
            setOpen(true);
            void ask(false);
          }}
        />
      </HStack>
    );
  }

  const answered = Object.values(answers).some((a) => a.trim());
  return (
    <Card variant="muted" padding={3}>
      <VStack gap={3}>
        <HStack gap={2} vAlign="center">
          <Text weight="bold">{noun} 다듬기</Text>
          {seat?.label && (
            <Text type="supporting" color="secondary">
              제안: {seat.label}
            </Text>
          )}
        </HStack>
        {busy && !result && (
          <HStack gap={2} vAlign="center">
            <Spinner size="sm" />
            <Text type="supporting" color="secondary">
              {noun}을 읽고 있습니다…
            </Text>
          </HStack>
        )}
        {error && (
          <Banner status="error" title="다듬지 못했습니다" description={error} />
        )}
        {result && (
          <>
            {result.questions.map((q, i) => (
              <VStack key={i} gap={2}>
                <Text>{q.q}</Text>
                <HStack gap={2} wrap="wrap">
                  {q.options.map((o) => (
                    <Token key={o} label={o} size="md" color={answers[i] === o ? 'blue' : undefined} onClick={() => setAnswers({ ...answers, [i]: answers[i] === o ? '' : o })} />
                  ))}
                </HStack>
                <TextInput label="직접 답하기" isLabelHidden value={q.options.includes(answers[i] ?? '') ? '' : answers[i] ?? ''} onChange={(v) => setAnswers({ ...answers, [i]: v })} placeholder="직접 답하기" width="100%" size="sm" />
              </VStack>
            ))}
            <VStack gap={1}>
              <Text type="supporting" color="secondary">
                다듬은 {noun}
              </Text>
              <Text>{result.topic}</Text>
            </VStack>
            <HStack gap={2} wrap="wrap">
              <Button
                label="이대로 적용"
                variant="primary"
                size="sm"
                isDisabled={busy}
                onClick={() => {
                  onApply(result.topic);
                  setOpen(false);
                  setResult(null);
                }}
              />
              {result.questions.length > 0 && <Button label={busy ? '반영하는 중…' : '답 반영해서 다시 다듬기'} variant="secondary" size="sm" isDisabled={!answered || busy} onClick={() => ask(true)} />}
              <Button
                label="닫기"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setOpen(false);
                  setResult(null);
                  setError(null);
                }}
              />
            </HStack>
          </>
        )}
        {error && !result && (
          <HStack gap={2}>
            <Button label="다시 해 보기" variant="secondary" size="sm" isDisabled={busy} onClick={() => ask(false)} />
            <Button label="닫기" variant="ghost" size="sm" onClick={() => setOpen(false)} />
          </HStack>
        )}
      </VStack>
    </Card>
  );
}
