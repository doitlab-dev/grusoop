import { useEffect, useState } from 'react';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { Button } from '@astryxdesign/core/Button';
import { Token } from '@astryxdesign/core/Token';
import { Divider } from '@astryxdesign/core/Divider';
import { RadioList, RadioListItem } from '@astryxdesign/core/RadioList';
import { Banner } from '@astryxdesign/core/Banner';
import { Card } from '@astryxdesign/core/Card';
import { api, DEBATE_DRAFT_KEY, isImageFile, readFileBase64, toUploads, type FromReview, type Preset, type Seat } from '../api';
import { Shell } from '../components/Shell';
import { AgentModelPicker, SeatList, labelSeats, seatsReady } from '../components/SeatPicker';
import { AttachBar, LinkImport, MaterialBox } from '../components/Attachments';
import { DecisionPicker, decisionContext, useDecisions } from '../components/DecisionPicker';
import { LibraryPicker, useLibrary } from '../components/Library';
import { takeStartText, useDroppedFiles } from '../drop';
import { useApp, usableAgents } from '../state';
import { PresetBar, presetSeats } from '../components/PresetBar';
import { TopicRefiner } from '../components/TopicRefiner';

const ROUNDS = [2, 3, 4, 5];

export function DebateSetup() {
  const { agents, personas, roles, go } = useApp();
  const usable = usableAgents(agents);
  const [topic, setTopic] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [seats, setSeats] = useState<Seat[]>([]);
  const [rounds, setRounds] = useState(3);
  const [order, setOrder] = useState('sequential');
  const [moderator, setModerator] = useState<Seat | null>(null);
  const [images, setImages] = useState<File[]>([]);
  const [linked, setLinked] = useState<{ name: string; text: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [fromIdeas, setFromIdeas] = useState(false);
  const [fromReview, setFromReview] = useState<FromReview | null>(null); // 리뷰의 엇갈린 의견을 정하러 온 토론
  const past = useDecisions();
  const [presetNote, setPresetNote] = useState<string | null>(null);

  // 프리셋을 고르면 참가자·라운드·발언 순서·사회자를 한 번에 바꾼다 (지금 쓸 수 없는 AI는 뺀다)
  function applyPreset(p: Preset) {
    const { seats: next, skipped } = presetSeats(p, usable, personas, roles);
    if (next.length) setSeats(next);
    if (p.rounds && ROUNDS.includes(p.rounds)) setRounds(p.rounds);
    if (p.order) setOrder(p.order);
    const mod = p.moderator && usable.find((a) => a.id === p.moderator?.agentId);
    if (mod && p.moderator) setModerator({ agentId: mod.id, model: p.moderator.model ?? '', label: mod.name, persona: null });
    setPresetNote(
      !next.length ? `'${p.name}'의 AI가 지금 연결되어 있지 않습니다.` : skipped ? `연결되지 않은 AI ${skipped}명은 빼고 채웠습니다.` : null,
    );
  }

  const currentPreset = () => ({
    seats: seats.filter((s) => s.agentId).map((s) => ({ agentId: s.agentId, model: s.model, personaId: s.persona?.id ?? null, roleId: s.role?.id ?? null })),
    rounds,
    order,
    moderator: moderator?.agentId ? { agentId: moderator.agentId, model: moderator.model } : null,
  });

  // 아이데이션에서 고른 아이디어로 시작: 주제와 참고자료를 채워 둔다
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(DEBATE_DRAFT_KEY);
      if (!raw) return;
      sessionStorage.removeItem(DEBATE_DRAFT_KEY);
      const d = JSON.parse(raw) as { topic: string; context: string; name: string; rounds?: number; fromReview?: FromReview };
      setTopic(d.topic);
      setLinked([{ name: d.name, text: d.context }]);
      if (d.rounds) setRounds(d.rounds);
      if (d.fromReview) setFromReview(d.fromReview);
      else setFromIdeas(true);
    } catch {
      // 넘겨받은 내용이 없거나 깨졌으면 빈 화면으로 시작한다
    }
  }, []);

  // 홈에서 적은 주제
  useEffect(() => {
    const t = takeStartText();
    if (t) setTopic(t);
  }, []);

  // 창에 끌어다 놓은 파일: 이미지는 화면 시안으로, 나머지는 참고자료로
  useDroppedFiles((dropped) => {
    const imgs = dropped.filter(isImageFile);
    if (imgs.length) setImages((list) => [...list, ...imgs].slice(0, 6));
    const docs = dropped.filter((f) => !isImageFile(f));
    if (docs.length) setFiles((list) => [...list, ...docs]);
  });

  // 연결된 AI로 기본 참가자 3명을 채운다 (AI가 하나뿐이면 관점만 다르게)
  useEffect(() => {
    if (seats.length || !usable.length || !personas.length) return;
    const picks = [0, 1, 2].map((i) => ({
      agentId: usable[i % usable.length].id,
      model: '',
      label: usable[i % usable.length].name,
      persona: personas[i % personas.length],
    }));
    setSeats(picks);
    setModerator({ agentId: usable[0].id, model: '', label: usable[0].name, persona: null });
  }, [usable.length, personas.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const lib = useLibrary();

  async function start() {
    setError(null);
    try {
      // 직접 첨부한 문서를 먼저 두고 자료함 자료는 뒤에 붙인다 (길이 한도에서 잘려도 첨부 문서가 먼저 전달되게)
      // 지난 결정은 길이 한도에서 잘리지 않게 맨 앞에 둔다
      const decided = decisionContext(past);
      let context = decided ? `${decided}\n` : '';
      for (const f of files) {
        const { text } = await api.parseFile(f.name, await readFileBase64(f));
        context += `\n## ${f.name}\n${text}\n`;
      }
      for (const d of linked) context += `\n## ${d.name}\n${d.text}\n`;
      if (lib.context) context += `\n${lib.context}\n`;
      const name = (id: string) => usable.find((a) => a.id === id)?.name ?? id;
      const { id } = await api.startDebate({
        topic,
        context,
        participants: labelSeats(seats, name),
        rounds,
        order,
        moderator,
        images: await toUploads(images),
        fromReview,
      });
      // 프로젝트를 골랐으면 새 토론도 그 프로젝트에 넣는다
      if (past.project) await api.setRecordProject(id, past.project).catch(() => {});
      go(`debate/${id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  // 사회자 진행은 라운드 사이마다 사회자가 한 번씩 더 말하고, 지목한 참가자만 발언한다 (최대치로 셈)
  const calls = seats.length * rounds + 1 + (order === 'moderated' ? rounds - 1 : 0);

  return (
    <Shell title="함께 생각하기" crumb="새 토론">
      <VStack gap={8}>
        <VStack gap={2} hAlign="center">
          <Text as="h1" type="display-1" weight="bold" justify="center">
            어떤 주제로 토론할까요?
          </Text>
          <Text color="secondary" justify="center">
            주제와 참가자를 정하면 AI들이 라운드마다 앞사람 의견을 보고 발언합니다.
          </Text>
        </VStack>

        {agents && !usable.length && (
          <Banner status="warning" title="토론에 쓸 AI가 없습니다" description="AI 에이전트 화면에서 Claude, Codex, Antigravity, OpenCode 중 하나 이상을 연결하세요." />
        )}

        {fromReview && <Banner status="info" title={`'${fromReview.title}'에서 엇갈린 의견입니다`} description="양쪽 의견을 참고자료로 채워 두었습니다. 토론이 끝나면 결론을 그 리뷰로 가져갈 수 있습니다." />}
        {fromIdeas && <Banner status="info" title="아이데이션에서 고른 아이디어입니다" description="주제와 참고자료(고른 아이디어)를 채워 두었습니다. 필요하면 고친 뒤 토론을 시작하세요." />}
        <VStack gap={2}>
          <TextArea label="토론 주제" value={topic} onChange={setTopic} rows={3} placeholder="예: B2B 고객 요금제를 사용량 기반으로 바꿔야 할까?" />
          <TopicRefiner kind="debate" value={topic} seat={moderator?.agentId ? moderator : seats.find((s) => s.agentId)} onApply={setTopic} />
        </VStack>

        <MaterialBox>
        <AttachBar row label="파일·이미지" docs={files} onDocs={setFiles} images={images} onImages={setImages} seats={[...seats, ...(moderator ? [moderator] : [])]} />
        <DecisionPicker value={past} />
        <LibraryPicker lib={lib} limit={20000} used={linked.reduce((n, d) => n + d.text.length, 0) + decisionContext(past).length} />
        <VStack gap={2}>
          <LinkImport row label="링크" onImported={(doc) => setLinked((list) => [...list, doc])} />
          {linked.length > 0 && (
            <HStack gap={2} wrap="wrap" className="material-body">
              {linked.map((d, i) => (
                <Token key={i} label={d.name} size="md" onRemove={() => setLinked(linked.filter((_, j) => j !== i))} />
              ))}
            </HStack>
          )}
        </VStack>
        </MaterialBox>

        <Divider />

        <PresetBar onApply={applyPreset} current={currentPreset} canSave={seatsReady(seats)} hint="고르면 참가자, 라운드, 발언 순서, 사회자가 한 번에 바뀝니다" />
        {presetNote && <Banner status="warning" title={presetNote} />}

        <SeatList seats={seats} onChange={setSeats} noun="참가자" min={2} />

        <Divider />

        <VStack gap={2}>
          <Text color="secondary">{order === 'moderated' ? '최대 몇 라운드까지 진행할까요?' : '몇 라운드 진행할까요?'}</Text>
          <HStack gap={2}>
            {ROUNDS.map((r) => (
              <Token key={r} label={`${r}라운드`} color={rounds === r ? 'blue' : 'default'} onClick={() => setRounds(r)} />
            ))}
          </HStack>
        </VStack>

        <RadioList label="발언 순서" value={order} onChange={setOrder}>
          <RadioListItem value="sequential" label="차례대로" description="앞사람 발언을 읽고 이어서 말합니다" />
          <RadioListItem value="parallel" label="동시에" description="라운드마다 함께 말하고, 다음 라운드에 서로 반박합니다. 더 빠릅니다" />
          <RadioListItem
            value="moderated"
            label="사회자 진행"
            description="라운드가 끝날 때마다 사회자가 쟁점을 정리하고, 다음에 누가 무엇에 답할지 정합니다. 합의되면 일찍 끝납니다"
          />
        </RadioList>

        {moderator && (
          <VStack gap={2}>
            <Text>사회자</Text>
            <AgentModelPicker seat={moderator} onChange={setModerator} labelPrefix="사회자" withPersona={false} />
            <Text type="supporting" color="secondary">
              {order === 'moderated'
                ? '라운드마다 쟁점을 정리해 질문을 던지고, 끝나면 합의점, 쟁점, 추천안, 다음 할 일을 정리합니다.'
                : '토론이 끝나면 합의점, 쟁점, 추천안, 다음 할 일을 정리합니다.'}
            </Text>
          </VStack>
        )}

        <Card variant="muted" padding={3}>
          <Text type="supporting" color="secondary">
            <strong>AI 호출 {order === 'moderated' ? `최대 ${calls}` : calls}회</strong> · 참가자 {seats.length}명 × {rounds}라운드 + 사회자 {order === 'moderated' ? `${rounds}회` : '1회'}. 구독 계정은 사용량 한도에서 차감됩니다.
          </Text>
        </Card>

        {error && <Banner status="error" title="토론을 시작하지 못했습니다" description={error} />}

        <VStack gap={2}>
          <Button label="토론 시작" variant="primary" size="lg" width="100%" clickAction={start} isDisabled={!topic.trim() || seats.length < 2 || !seatsReady(seats) || !moderator?.agentId} />
          <Text type="supporting" color="secondary" justify="center">
            진행 중에도 끼어들어 방향을 바꿀 수 있습니다.
          </Text>
        </VStack>
      </VStack>
    </Shell>
  );
}
