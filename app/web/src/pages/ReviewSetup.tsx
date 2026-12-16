import { useEffect, useState } from 'react';
import { VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { Button } from '@astryxdesign/core/Button';
import { Divider } from '@astryxdesign/core/Divider';
import { FileInput } from '@astryxdesign/core/FileInput';
import { Banner } from '@astryxdesign/core/Banner';
import { Card } from '@astryxdesign/core/Card';
import { HStack } from '@astryxdesign/core/Layout';
import { Token } from '@astryxdesign/core/Token';
import { TextInput } from '@astryxdesign/core/TextInput';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Switch } from '@astryxdesign/core/Switch';
import { api, isImageFile, readFileBase64, REVIEW_DRAFT_KEY, toUploads, type Preset, type Seat, type Template } from '../api';
import { desktop } from '../desktop';
import { Shell } from '../components/Shell';
import { SeatList, labelSeats, seatsReady } from '../components/SeatPicker';
import { AttachBar, LinkImport } from '../components/Attachments';
import { LibraryPicker, useLibrary } from '../components/Library';
import { useDroppedFiles } from '../drop';
import { useApp, usableAgents } from '../state';
import { PresetBar, presetSeats } from '../components/PresetBar';
import { TopicRefiner } from '../components/TopicRefiner';

const ACCEPT = '.docx,.pdf,.pptx,.xlsx,.hwpx,.md,.txt';

// 토론 화면의 '기획서 초안 만들기'나 CLI 채팅의 '문서 리뷰로 보내기'로 넘어왔으면 그 문서를 꺼낸다 (한 번만)
// from: 'chat'이면 CLI 채팅 작업 폴더의 문서, 없으면 토론 결론으로 만든 초안
function takeDraft(): { name: string; text: string; from?: 'chat' } | null {
  try {
    const raw = sessionStorage.getItem(REVIEW_DRAFT_KEY);
    sessionStorage.removeItem(REVIEW_DRAFT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function ReviewSetup() {
  const { agents, personas, roles, go } = useApp();
  const usable = usableAgents(agents);
  const [draft] = useState(takeDraft);
  const [source, setSource] = useState(draft ? 'paste' : 'file');
  const [file, setFile] = useState<File | null>(null);
  const [pasted, setPasted] = useState(draft?.text ?? '');
  const [pastedName, setPastedName] = useState(draft?.name ?? '');
  const [images, setImages] = useState<File[]>([]);
  const [divide, setDivide] = useState(false);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [activeTemplate, setActiveTemplate] = useState<string | null>(null);
  const [templateName, setTemplateName] = useState<string | null>(null);
  const [request, setRequest] = useState('');
  const lib = useLibrary();
  const [seats, setSeats] = useState<Seat[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [presetNote, setPresetNote] = useState<string | null>(null);

  // 프리셋을 고르면 리뷰어 구성을 한 번에 바꾼다 (지금 쓸 수 없는 AI는 뺀다)
  function applyPreset(p: Preset) {
    const { seats: next, skipped } = presetSeats(p, usable, personas, roles);
    if (next.length) setSeats(next);
    setPresetNote(!next.length ? `'${p.name}'의 AI가 지금 연결되어 있지 않습니다.` : skipped ? `연결되지 않은 AI ${skipped}명은 빼고 채웠습니다.` : null);
  }

  const currentPreset = () => ({
    seats: seats.filter((s) => s.agentId).map((s) => ({ agentId: s.agentId, model: s.model, personaId: s.persona?.id ?? null, roleId: s.role?.id ?? null })),
  });

  useEffect(() => {
    if (seats.length || !usable.length || !personas.length) return;
    const dev = personas.find((p) => p.id === 'dev') ?? personas[0];
    const user = personas.find((p) => p.id === 'user') ?? personas[1] ?? personas[0];
    setSeats([
      { agentId: usable[0].id, model: '', label: usable[0].name, persona: dev },
      { agentId: usable[1 % usable.length].id, model: '', label: usable[1 % usable.length].name, persona: user },
    ]);
  }, [usable.length, personas.length]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    api.templates().then(setTemplates).catch(() => {});
  }, []);

  // 창에 끌어다 놓은 파일: 이미지는 화면 시안으로, 나머지 첫 파일은 리뷰할 문서로
  useDroppedFiles((files) => {
    const imgs = files.filter(isImageFile);
    const doc = files.find((f) => !isImageFile(f));
    if (imgs.length) setImages((list) => [...list, ...imgs].slice(0, 6));
    if (doc) {
      setFile(doc);
      setSource('file');
    }
  });

  // 템플릿을 고르면 요청 사항을 채우고, 템플릿에 관점이 정해져 있으면 리뷰어 순서대로 바꾼다
  function applyTemplate(t: Template) {
    setActiveTemplate(t.id);
    setRequest(t.request);
    if (t.personaIds?.length) {
      setSeats((list) => list.map((s, i) => ({ ...s, persona: personas.find((p) => p.id === t.personaIds?.[i]) ?? s.persona })));
    }
  }

  async function saveTemplates(list: Template[]) {
    setTemplates(list);
    await api.saveTemplates(list).catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }

  async function addTemplate() {
    const name = templateName?.trim();
    if (!name || !request.trim()) return;
    const t: Template = {
      id: `t${Date.now()}`,
      name,
      request: request.trim(),
      personaIds: seats.map((s) => s.persona?.id ?? '').filter(Boolean),
    };
    await saveTemplates([...templates, t]);
    setActiveTemplate(t.id);
    setTemplateName(null);
  }

  async function start() {
    setError(null);
    try {
      let docName = source === 'paste' && pastedName ? pastedName : '붙여넣은 문서';
      let docText = pasted;
      // 원본 파일도 함께 남겨 둔다: 리뷰 뒤에 CLI가 이 파일의 복사본을 원래 형식 그대로 고친다
      let original: { name: string; base64: string } | undefined;
      let sourcePath: string | undefined;
      if (source === 'file' && file) {
        docName = file.name;
        const base64 = await readFileBase64(file);
        docText = (await api.parseFile(file.name, base64)).text;
        original = { name: file.name, base64 };
        sourcePath = desktop?.pathForFile?.(file) || undefined;
      }
      if (!docText.trim()) throw new Error('문서에서 읽을 수 있는 내용이 없습니다.');
      const name = (id: string) => usable.find((a) => a.id === id)?.name ?? id;
      const { id } = await api.startReview({
        docName,
        docText,
        request,
        // 자료함에서 고른 자료: 리뷰어가 문서를 이 자료와 대조한다
        context: lib.context,
        reviewers: labelSeats(seats, name),
        images: await toUploads(images),
        divide,
        source: original,
        sourcePath,
      });
      go(`review/${id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  const ready = (source === 'file' ? !!file : !!pasted.trim()) && seatsReady(seats);
  return (
    <Shell title="함께 검토하기" crumb="새 리뷰">
      <VStack gap={8}>
        <VStack gap={2} hAlign="center">
          <Text as="h1" type="display-1" weight="bold" justify="center">
            어떤 문서를 리뷰할까요?
          </Text>
          <Text color="secondary" justify="center">
            리뷰어 AI들이 동시에 검토하고, 고른 의견만 반영해 문서를 고칩니다.
          </Text>
        </VStack>

        {draft && (
          <Banner
            status="info"
            title={draft.from === 'chat' ? '작업실 작업 폴더의 문서입니다' : '토론 결론으로 만든 기획서 초안입니다'}
            description="아래 '붙여넣기'에 문서를 넣어 두었습니다. 필요하면 고친 뒤 리뷰를 시작하세요."
          />
        )}

        {agents && !usable.length && (
          <Banner status="warning" title="리뷰에 쓸 AI가 없습니다" description="AI 에이전트 화면에서 하나 이상 연결하세요." />
        )}

        <VStack gap={3}>
          <SegmentedControl label="문서 넣는 방법" value={source} onChange={setSource} size="sm">
            <SegmentedControlItem value="file" label="파일 올리기" />
            <SegmentedControlItem value="link" label="문서 링크" />
            <SegmentedControlItem value="paste" label="붙여넣기" />
          </SegmentedControl>
          {source === 'link' ? (
            <LinkImport
              label="리뷰할 문서 링크"
              onImported={(doc) => {
                setPasted(doc.text);
                setPastedName(doc.name);
                setSource('paste');
              }}
            />
          ) : source === 'file' ? (
            <FileInput
              label="리뷰할 문서"
              description="DOCX, PDF, PPTX, XLSX, HWPX, MD. 리뷰 뒤 Claude·Codex가 원본의 복사본을 원래 형식 그대로 고칩니다(PDF 제외). HWP(구버전)는 HWPX나 PDF로 저장해 올려 주세요."
              value={file}
              onChange={(v) => setFile(Array.isArray(v) ? v[0] ?? null : v)}
              accept={ACCEPT}
              mode="dropzone"
            />
          ) : (
            <TextArea
              label={pastedName ? `리뷰할 문서 · ${pastedName}` : '리뷰할 문서'}
              value={pasted}
              onChange={setPasted}
              rows={10}
              placeholder="Google Docs, Notion 등에서 내용을 복사해 붙여넣으세요."
            />
          )}
          <Switch
            label="긴 문서는 부분을 리뷰어에게 나눠 맡기기"
            description="3만 자가 넘는 문서는 목차 기준으로 나눠 검토합니다. 켜면 부분마다 한 리뷰어가 맡아 AI 호출이 줄고, 끄면 모든 리뷰어가 모든 부분을 봅니다."
            value={divide}
            onChange={setDivide}
            size="sm"
          />
        </VStack>

        <AttachBar label="화면 시안·이미지" images={images} onImages={setImages} seats={seats} />
        <LibraryPicker lib={lib} limit={40000} />

        <VStack gap={3}>
          {templates.length > 0 && (
            <VStack gap={2}>
              <Text type="supporting" color="secondary">
                요청 템플릿 · 고르면 요청 사항과 리뷰어 관점이 채워집니다
              </Text>
              <HStack gap={2} wrap="wrap">
                {templates.map((t) => (
                  <Token
                    key={t.id}
                    label={t.name}
                    size="md"
                    color={activeTemplate === t.id ? 'blue' : undefined}
                    onClick={() => applyTemplate(t)}
                    onRemove={() => saveTemplates(templates.filter((x) => x.id !== t.id))}
                  />
                ))}
              </HStack>
            </VStack>
          )}
          <TextArea
            label="리뷰 요청 사항"
            isOptional
            description="모든 리뷰어에게 함께 전달됩니다"
            value={request}
            onChange={(v) => {
              setRequest(v);
              setActiveTemplate(null);
            }}
            rows={3}
            placeholder="예: 출시 전 마지막 검토입니다. 예외 케이스와 일정 리스크를 중점적으로 봐주세요."
          />
          <TopicRefiner
            kind="review"
            value={request}
            seat={seats.find((s) => s.agentId)}
            onApply={(v) => {
              setRequest(v);
              setActiveTemplate(null);
            }}
          />
          {templateName === null ? (
            <HStack gap={1}>
              <Button label="이 요청을 템플릿으로 저장" variant="ghost" size="sm" isDisabled={!request.trim()} onClick={() => setTemplateName('')} />
            </HStack>
          ) : (
            <HStack gap={2} align="end">
              <TextInput label="템플릿 이름" value={templateName} onChange={setTemplateName} onEnter={addTemplate} placeholder="예: 결제 정책 검토" width="100%" hasAutoFocus />
              <Button label="저장" variant="primary" clickAction={addTemplate} isDisabled={!templateName.trim()} />
              <Button label="취소" variant="secondary" onClick={() => setTemplateName(null)} />
            </HStack>
          )}
        </VStack>

        <Divider />

        <PresetBar onApply={applyPreset} current={currentPreset} canSave={seatsReady(seats)} hint="고르면 리뷰어 구성이 한 번에 바뀝니다" />
        {presetNote && <Banner status="warning" title={presetNote} />}

        <SeatList seats={seats} onChange={setSeats} noun="리뷰어" />

        <Card variant="muted" padding={3}>
          <Text type="supporting" color="secondary">
            <strong>AI 호출 {seats.length + 1}회</strong> · 리뷰 {seats.length}회(동시에 진행) + 수정 1회. 수정 담당 AI는 의견을 고른 뒤 정하며, 여럿 고르면 결과를 비교합니다. 긴 문서는 나눈 부분만큼 리뷰 호출이 늘어납니다.
          </Text>
        </Card>

        {error && <Banner status="error" title="리뷰를 시작하지 못했습니다" description={error} />}

        <Button label="리뷰 시작" variant="primary" size="lg" width="100%" clickAction={start} isDisabled={!ready} />
      </VStack>
    </Shell>
  );
}
