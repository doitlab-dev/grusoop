import { useEffect, useMemo, useRef, useState } from 'react';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { TextInput } from '@astryxdesign/core/TextInput';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { Grid } from '@astryxdesign/core/Grid';
import { Card } from '@astryxdesign/core/Card';
import { Banner } from '@astryxdesign/core/Banner';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { ArrowUpOnSquareIcon, XMarkIcon } from '@heroicons/react/24/outline';
import {
  api,
  downloadDocx,
  downloadReviewCsv,
  downloadReviewDocx,
  subscribe,
  type Comment,
  type ReviewInfo,
  type ReviewItem,
  type Seat,
  type Version,
} from '../api';
import { Shell } from '../components/Shell';
import { AgentIcon } from '../components/AgentIcon';
import { AgentModelPicker, emptySeat, seatsReady } from '../components/SeatPicker';
import { AppliedList, GroupToggle, type ItemNotes, ReviewItemCard, ReviewItemsBySeverity, type ItemSelection, type SkipNotes } from '../components/Views';
import { ShareDialog, type ShareSource } from '../components/ShareDialog';
import { DOC_ACCEPT } from '../components/Attachments';
import { ConflictPanel } from '../components/ConflictPanel';
import { SimulationPanel } from '../components/SimulationPanel';
import { MarginDoc } from '../components/MarginDoc';
import { CommentableDoc } from '../components/CommentableDoc';
import { CompareView } from '../components/CompareView';
import { ExportMenu } from '../components/ExportMenu';
import { ImageStrip } from '../components/Attachments';
import { useApp, usableAgents } from '../state';
import { chooseFolder, readFileBase64, seatTag, viewFor, type AgentView } from '../api';
import { ChatBubbleOvalLeftEllipsisIcon, CommandLineIcon } from '@heroicons/react/24/outline';
import { BottomPane, SidePane } from '../components/Panes';

const SEVERITY_ORDER = { 중요: 0, 보통: 1, 제안: 2 } as const;
const MAX_EDITORS = 3;

// 의견 고르기 화면의 필터
const FILTERS: Record<string, (it: ReviewItem) => boolean> = {
  all: () => true,
  important: (it) => it.severity === '중요',
  common: (it) => Boolean(it.common),
  decision: (it) => Boolean(it.decision),
};

function versionLabel(v: Version) {
  if (v.source === 'file') return `수정본 ${v.n} · 고친 파일`;
  return v.source === 'comments' ? `수정본 ${v.n} · 코멘트 반영` : `수정본 ${v.n}`;
}

// 수정 담당 AI 목록 (여럿이면 결과를 비교해 고른다)
function EditorList({ editors, onChange }: { editors: Seat[]; onChange: (list: Seat[]) => void }) {
  const { agents } = useApp();
  const usable = usableAgents(agents);
  return (
    <VStack gap={2}>
      <Text>
        수정 담당 AI <Text color="secondary">· 2명 이상 고르면 결과를 나란히 비교해 고릅니다</Text>
      </Text>
      {editors.map((ed, i) => (
        <HStack key={i} gap={2} align="center">
          <AgentModelPicker seat={ed} onChange={(s) => onChange(editors.map((x, j) => (j === i ? s : x)))} labelPrefix={`수정 담당 ${i + 1}`} withPersona={false} />
          {editors.length > 1 && (
            <IconButton label={`수정 담당 ${i + 1} 빼기`} variant="secondary" icon={<XMarkIcon width={14} height={14} />} onClick={() => onChange(editors.filter((_, j) => j !== i))} />
          )}
        </HStack>
      ))}
      {editors.length < MAX_EDITORS && usable.length > 0 && (
        <div>
          <Button
            label="+ 비교할 AI 추가"
            variant="ghost"
            size="sm"
            onClick={() => {
              onChange([...editors, emptySeat()]);
            }}
          />
        </div>
      )}
    </VStack>
  );
}

// 실패한 리뷰어를 다시 돌린다. 사용량 한도에 걸렸으면 다른 AI로 바꿔서.
function RetryReviewer({ id, reviewer, limited }: { id: string; reviewer: Seat; limited?: boolean }) {
  const [seat, setSeat] = useState<Seat>({ ...reviewer, persona: null });
  const [swapping, setSwapping] = useState(Boolean(limited));
  return (
    <VStack gap={2}>
      {swapping && <AgentModelPicker seat={seat} onChange={setSeat} labelPrefix="바꿀" withPersona={false} />}
      <HStack gap={2}>
        <Button
          label={swapping ? '이 AI로 다시 검토' : '다시 검토'}
          variant="secondary"
          size="sm"
          clickAction={async () => {
            await api.retryReviewer(id, reviewer.key!, swapping ? { ...seat, persona: reviewer.persona } : undefined);
          }}
        />
        {!swapping && <Button label="다른 AI로" variant="ghost" size="sm" onClick={() => setSwapping(true)} />}
      </HStack>
    </VStack>
  );
}

export function ReviewRoom({ id }: { id: string }) {
  const { agents, refreshHistory, go, settings } = useApp();
  const usable = usableAgents(agents);
  const [info, setInfo] = useState<ReviewInfo | null>(null);
  const [missing, setMissing] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [view, setView] = useState('doc');
  const [notesEl, setNotesEl] = useState<HTMLElement | null>(null); // 의견 카드를 놓을 오른쪽 칸
  const expandNotes = useRef<(() => void) | null>(null); // 그 칸이 접혀 있으면 펼친다
  const [filter, setFilter] = useState('all');
  const [extra, setExtra] = useState('');
  const [editors, setEditors] = useState<Seat[]>([]);
  const [shownN, setShownN] = useState<number | null>(null);
  const [compareTo, setCompareTo] = useState('prev');
  const [comments, setComments] = useState<Comment[]>([]);
  const [note, setNote] = useState('');
  const [reselect, setReselect] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [how, setHow] = useState<'cli' | 'text' | null>(null); // 수정 방식 (없으면 원본이 있을 때 CLI)
  const [cliSeat, setCliSeat] = useState<Seat | null>(null);
  const [cliMode, setCliMode] = useState<AgentView | null>(null);
  const [cliFolder, setCliFolder] = useState<string | null>(null);
  const [options, setOptions] = useState(false); // 수정 방식·담당 AI·전할 말을 펼쳤는지
  const [baseN, setBaseN] = useState(0); // 의견을 다시 고를 때 이어서 고칠 수정본 (0이면 원본에서 새로)
  const [importing, setImporting] = useState(false); // 고친 파일을 올리는 중
  const [simOpen, setSimOpen] = useState(false); // 모의실험 화면을 보는 중
  const fileRef = useRef<HTMLInputElement>(null);
  const pickReady = useRef(false);

  // 이벤트가 올 때마다 서버의 리뷰 상태를 다시 읽는다 (여러 이벤트가 몰리면 한 번만)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let alive = true;
    const load = () =>
      api
        .review(id)
        .then((r) => alive && setInfo(r))
        .catch(() => alive && setMissing(true));
    load();
    const unsub = subscribe(
      `/api/reviews/${id}/stream`,
      () => {
        clearTimeout(timer);
        timer = setTimeout(load, 150);
      },
      () => alive && setMissing(true),
    );
    return () => {
      alive = false;
      clearTimeout(timer);
      unsub();
    };
  }, [id]);

  const status = info?.status;
  const versions = useMemo(() => info?.versions ?? [], [info]);
  const latest = versions[versions.length - 1] ?? null;
  // 내보내기·공유에는 지금 반영하지 않은 의견의 사유만 싣는다 (나중에 반영한 의견의 예전 사유는 뺀다)
  const outNotes = useMemo(() => {
    const all = info?.skipNotes ?? {};
    const applied = new Set(latest?.itemIds ?? []);
    return Object.fromEntries(Object.entries(all).filter(([k]) => !applied.has(k)));
  }, [info, latest]);
  // 고르지 않은 의견의 미반영 사유 (저장하면 서버 이벤트로 다시 읽는다)
  const skip: SkipNotes = useMemo(() => ({ notes: info?.skipNotes ?? {}, onSave: (itemId: string, note: string) => api.setSkipNote(id, itemId, note) }), [info, id]);

  // 처음 의견이 모이면 중요·보통 의견을 골라 둔다
  useEffect(() => {
    if (!info || pickReady.current) return;
    if (status === 'selecting' || latest) {
      pickReady.current = true;
      setPicked(new Set(latest ? latest.itemIds : info.items.filter((it) => it.severity !== '제안').map((it) => it.id)));
    }
  }, [info, status, latest]);

  // 새 수정본이 나오면 그 판을 보여 주고 기록 목록을 새로 읽는다
  useEffect(() => {
    if (!latest) return;
    setShownN(latest.n);
    setReselect(false);
    refreshHistory();
  }, [latest?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!editors.length && usable.length) setEditors([{ agentId: usable[0].id, model: '', label: usable[0].name }]);
  }, [usable.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const shownItems = useMemo(() => (info?.items ?? []).filter(FILTERS[filter]), [info?.items, filter]);

  const notes: ItemNotes = useMemo(
    () => ({ decisions: info?.decisions ?? [], conflicted: new Set((info?.conflicts ?? []).flatMap((c) => c.sides.flatMap((s) => s.itemIds))) }),
    [info?.decisions, info?.conflicts],
  );

  const shown = versions.find((v) => v.n === shownN) ?? latest;

  const shareSource: ShareSource | null = useMemo(
    () =>
      info && {
        localId: id,
        kind: 'review',
        title: info.title,
        meta: `리뷰어 ${info.reviewers.length}명${latest ? ` · 의견 ${latest.itemIds.length}개 반영` : ''}`,
        data: {
          docName: info.docName,
          docText: info.docText,
          reviewers: info.reviewers,
          items: info.items,
          versions,
          revised: latest && { text: latest.text, itemIds: latest.itemIds, editor: latest.editor },
          skipNotes: outNotes,
        },
      },
    [info, id, latest, versions, outNotes],
  );

  if (missing && !info) {
    return (
      <Shell title="함께 검토하기">
        <Banner status="warning" title="리뷰를 찾을 수 없습니다" description="삭제되었거나 이 PC에서 진행한 리뷰가 아닙니다. 지난 리뷰는 왼쪽 목록에서 열 수 있습니다." />
      </Shell>
    );
  }
  if (!info) {
    return (
      <Shell title="함께 검토하기">
        <HStack gap={2} align="center" justify="center">
          <Spinner size="sm" />
          <Text color="secondary">불러오는 중…</Text>
        </HStack>
      </Shell>
    );
  }

  const items = info.items;
  const simOnly = info.mode === 'simulate';
  const sim = simOnly || simOpen;
  const reviewing = status === 'reviewing' || status === 'interrupted';
  const selectingNow = status === 'selecting' || (status === 'done' && reselect) || (status === 'revising' && !latest);
  const picking = !sim && !reviewing && status !== 'choosing' && (!shown || selectingNow); // 의견을 고르는 화면인지
  const selection: ItemSelection = {
    picked,
    isDisabled: !(status === 'selecting' || (status === 'done' && reselect)),
    onToggle: (ids, on) =>
      setPicked((s) => {
        const n = new Set(s);
        for (const x of ids) {
          if (on) n.add(x);
          else n.delete(x);
        }
        return n;
      }),
  };
  // 문장 색칠을 다시 계산하지 않게 목록이 바뀔 때만 새로 만든다
  const filtered = shownItems;
  const docBase = info.docName.replace(/\.[^.]+$/, '');

  async function act(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  const doRevise = () => act(() => api.revise(id, { itemIds: [...picked], extra, editors, base: baseN }));
  // 밖에서 고친 파일: 고른(또는 마지막에 반영하기로 한) 의견이 해결됐는지 확인받는다
  async function checkFile(f: File) {
    setImporting(true);
    await act(async () => api.checkFile(id, { name: f.name, base64: await readFileBase64(f), itemIds: selectingNow ? [...picked] : (latest?.itemIds ?? [...picked]) }));
    setImporting(false);
  }
  const canImport = (status === 'selecting' || status === 'done') && !simOnly && items.length > 0;

  // CLI로 넘기기: 원본 파일이 있고 원래 형식대로 고칠 수 있는 형식일 때, 파일을 직접 고칠 수 있는 AI가 있으면
  const writers = usable.filter((a) => a.writable);
  const cliFormat = /\.(md|markdown|txt|csv|html?|docx|pptx|xlsx|hwpx)$/i.test(info.docName);
  const cliBlocked = baseN
    ? `수정본 ${baseN}을 이어서 고칩니다. 원본 파일을 고치는 방식은 앞서 고친 내용이 빠지므로 쓸 수 없습니다. 파일을 고치던 작업실 채팅에서 이어서 부탁해도 됩니다.`
    : !info.source
    ? '원본 파일이 없습니다(붙여넣은 글이나 링크). 글로 수정본을 만듭니다.'
    : !cliFormat
      ? `${info.docName.split('.').pop()?.toUpperCase()} 파일은 원래 형식대로 고치기 어렵습니다. 글로 수정본을 만듭니다.`
      : !writers.length
        ? '파일을 직접 고칠 수 있는 AI(Claude, Codex)가 연결되어 있지 않습니다.'
        : null;
  const method = cliBlocked ? 'text' : (how ?? 'cli');
  const handSeat = cliSeat ?? (writers[0] ? { agentId: writers[0].id, model: '', label: writers[0].name } : null);
  const handMode: AgentView = cliMode ?? (handSeat ? viewFor(settings, handSeat.agentId) : 'chat');
  // 원본이 있던 폴더. 드라이브·디스크 맨 위에 있던 파일이면 'C:' → 'C:\\', '' → '/'
  const originDir = info.sourcePath ? info.sourcePath.replace(/[\\/][^\\/]*$/, '').replace(/^([A-Za-z]:)?$/, (_, d?: string) => (d ? `${d}\\` : '/')) : null;
  const handFolder = cliFolder ?? originDir;
  const doHandoff = () =>
    act(async () => {
      if (!handSeat) return;
      const r = await api.handoff(id, { itemIds: [...picked], extra, seat: handSeat, mode: handMode, folder: handFolder ?? undefined });
      go(`chat/${r.id}`);
    });
  // 마지막 확인에서 해결되지 않은 의견
  const unresolved = shown?.check ? shown.itemIds.filter((x) => (shown.check!.results[x]?.state ?? 'unresolved') !== 'resolved') : [];
  const barSeat = method === 'cli' ? handSeat : editors[0];
  async function pickHandFolder() {
    setError(null);
    try {
      const f = await chooseFolder('복사본을 만들 폴더를 고르세요');
      if (f) setCliFolder(f);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  const doRefine = () =>
    act(async () => {
      await api.refine(id, { base: shown?.n, comments, extra: note, editors });
      setComments([]);
      setNote('');
    });

  const step = sim
    ? '모의실험'
    : status === 'done' && !reselect
      ? '수정본'
      : status === 'choosing'
        ? '후보 비교'
        : status === 'interrupted'
          ? '중단됨'
          : reviewing
            ? '리뷰 중'
            : '의견 선택';
  const reviseError = error ?? info.reviseError;
  const baseText = shown && compareTo === 'prev' && shown.base > 0 ? (versions.find((v) => v.n === shown.base)?.text ?? info.docText) : info.docText;

  return (
    <Shell
      title="함께 검토하기"
      crumb={`${info.title} · ${step}`}
      flush
      actions={
        <>
          <input
            ref={fileRef}
            type="file"
            hidden
            accept={DOC_ACCEPT}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) checkFile(f);
            }}
          />
          {!simOnly && (status === 'selecting' || status === 'done') && (
            <Button label={sim ? '의견으로 돌아가기' : '모의실험'} variant="secondary" size="sm" tooltip={sim ? undefined : '있을 법한 상황에 AI들의 답이 갈리는 모호한 곳을 찾습니다'} onClick={() => setSimOpen(!simOpen)} />
          )}
          {!sim && canImport && (
            <Button
              label="고친 파일 확인"
              variant="secondary"
              size="sm"
              tooltip="Word 등에서 직접 고친 파일을 올리면, 의견을 낸 AI가 해결됐는지 확인합니다"
              isLoading={importing}
              isDisabled={info.checking !== null || importing}
              onClick={() => fileRef.current?.click()}
            />
          )}
          {!sim && items.length > 0 && (
            <DropdownMenu
              button={{ label: '의견 내보내기', variant: 'secondary', size: 'sm' }}
              hasChevron
              items={[
                { label: 'Word 문서 (판정별 표)', onClick: () => downloadReviewDocx(info.docName, info.reviewers, items, `${docBase} 리뷰 의견.docx`, latest ? latest.itemIds : null, outNotes) },
                { label: '엑셀 (CSV)', onClick: () => downloadReviewCsv(info.reviewers, items, `${docBase} 리뷰 의견.csv`, latest ? latest.itemIds : null, outNotes) },
              ]}
            />
          )}
          {!sim && status === 'done' && shown && !reselect && (
            <>
              <Button
                label="의견 다시 고르기"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setBaseN(0);
                  setReselect(true);
                }}
              />
              <ExportMenu
                title={`${docBase} (수정본 ${shown.n})`}
                markdown={shown.text}
                extraItems={[
                  { label: 'Word 문서 (DOCX)', onClick: () => downloadDocx(shown.text, `${docBase} (수정본 ${shown.n}).docx`) },
                  { label: 'Markdown 복사', onClick: () => navigator.clipboard.writeText(shown.text) },
                ]}
              />
            </>
          )}
          {!simOnly && <Button label="공유" variant="secondary" size="sm" icon={<ArrowUpOnSquareIcon width={14} height={14} />} onClick={() => setSharing(true)} />}
        </>
      }
    >
      <div className="review">
       <div className="split">
       <div className="split-main review-main">
       <div className="review-scroll">
        <div className="review-body">
        <VStack gap={2}>
          <Text as="h1" type="display-2" weight="bold">
            {sim
              ? '이 문서, 모두 똑같이 읽을까요?'
              : status === 'done' && !reselect
              ? shown?.source === 'file'
                ? `${shown.fileName ?? '고친 파일'} 확인`
                : `${docBase} 수정본`
              : status === 'choosing'
                ? '수정본 후보를 비교해 고르세요'
                : status === 'interrupted'
                  ? '리뷰가 중간에 멈췄습니다'
                  : reviewing
                    ? '리뷰어들이 검토하고 있습니다'
                    : '반영할 의견을 고르세요'}
          </Text>
          <Text color="secondary">
            {sim
              ? '있을 법한 상황을 AI마다 따로 문서만 보고 판정합니다. 답이 갈리면 그 문장이 모호하다는 뜻입니다.'
              : status === 'done' && !reselect && shown?.source === 'file'
              ? '밖에서 고친 파일의 글입니다. 의견을 낸 AI가 하나씩 해결됐는지 다시 봅니다. 원본과 달라진 곳은 아래에 표시됩니다.'
              : status === 'done' && !reselect && shown
              ? '수정본에서 고칠 부분을 드래그해 코멘트를 달면, 그 부분만 다시 고칩니다. 정책 결정이 필요한 값은 [대괄호]로 비워 두었습니다.'
              : status === 'choosing'
                ? `${info.candidates?.results.length ?? 0}개 AI가 쓴 수정본입니다. 하나를 고르거나, 목차가 같으면 섹션별로 골라 합칠 수 있습니다.`
                : status === 'interrupted'
                  ? '앱이 꺼져서 검토가 멈췄습니다. 이미 받은 의견은 그대로 남아 있습니다.'
                  : reviewing
                    ? info.parts > 1
                      ? `문서가 길어 ${info.parts}부분으로 나눠 검토합니다. 리뷰어들이 동시에 읽고 있습니다.`
                      : '리뷰어들이 동시에 문서를 읽고 있습니다. 보통 1~2분 걸립니다.'
                    : `리뷰어 ${info.reviewers.length}명이 의견 ${items.length}개를 냈습니다. 두 리뷰어 이상이 같은 곳을 지적한 의견은 '공통 지적'으로 표시됩니다.${view === 'doc' ? ' 색칠한 곳이 의견이 가리키는 문장입니다.' : ''}`}
          </Text>
          {status === 'interrupted' && (
            <div>
              <Button label="이어서 리뷰" variant="primary" clickAction={() => act(() => api.resumeReview(id))} />
            </div>
          )}
        </VStack>

        <ImageStrip sessionId={id} images={info.images} />

        {sim ? (
          <SimulationPanel
            info={info}
            onMoved={(ids) => {
              // 넘긴 상황은 골라 둔 채로 의견 고르기로 간다
              setSimOpen(false);
              if (latest) {
                // 수정본을 시험해 나온 의견이니 원본이 아니라 그 수정본을 이어서 고친다
                setPicked(new Set(ids));
                setBaseN(info.sim?.version ?? 0);
                setReselect(true);
              } else setPicked((s) => new Set([...s, ...ids]));
            }}
          />
        ) : status === 'choosing' && info.candidates ? (
          <VStack gap={4}>
            <CompareView
              options={info.candidates.results.map((c) => ({ seat: c.editor, text: c.text, error: c.error }))}
              pickLabel="확정"
              onPick={(text, seats) => act(() => api.choose(id, text, seats))}
            />
            <HStack justify="center">
              <Button label="후보 버리고 돌아가기" variant="ghost" clickAction={() => act(() => api.discardCandidates(id))} />
            </HStack>
            {reviseError && <Banner status="error" title="확정하지 못했습니다" description={reviseError} />}
          </VStack>
        ) : shown && !selectingNow ? (
          <HStack gap={6} align="start" wrap="wrap">
            <VStack gap={3} style={{ flex: '999 1 520px', minWidth: 0 }}>
              {versions.length > 1 && (
                <SegmentedControl label="수정본" value={String(shown.n)} onChange={(v) => setShownN(Number(v))} size="sm">
                  {versions.map((v) => (
                    <SegmentedControlItem key={v.n} value={String(v.n)} label={versionLabel(v)} />
                  ))}
                </SegmentedControl>
              )}
              {status === 'revising' && (
                <Banner status="info" title="새 수정본을 만들고 있습니다" description="끝나면 새 수정본으로 추가됩니다. 지금 보이는 수정본은 그대로 남습니다." />
              )}
              <CommentableDoc
                original={baseText}
                revised={shown.text}
                isDisabled={status !== 'done'}
                onAdd={(c) => setComments((list) => [...list, c])}
                extra={
                  shown.base > 0 && (
                    <SegmentedControl label="비교 기준" value={compareTo} onChange={setCompareTo} size="sm">
                      <SegmentedControlItem value="prev" label={`수정본 ${shown.base}과 비교`} />
                      <SegmentedControlItem value="original" label="원본과 비교" />
                    </SegmentedControl>
                  )
                }
              />
            </VStack>
            <VStack gap={4} style={{ flex: '1 1 300px', minWidth: 0 }}>
              <Card padding={4}>
                <VStack gap={3}>
                  <Text as="h3" weight="bold">
                    코멘트로 다시 고치기
                  </Text>
                  {comments.length ? (
                    comments.map((c, i) => (
                      <HStack key={i} gap={2} align="start">
                        <VStack gap={0.5} style={{ flex: '1 1 auto', minWidth: 0 }}>
                          <Text type="supporting" color="secondary" maxLines={2}>
                            “{c.quote}”
                          </Text>
                          <Text type="supporting">{c.note}</Text>
                        </VStack>
                        <IconButton label="코멘트 지우기" variant="ghost" size="sm" icon={<XMarkIcon width={12} height={12} />} onClick={() => setComments(comments.filter((_, j) => j !== i))} />
                      </HStack>
                    ))
                  ) : (
                    <Text type="supporting" color="secondary">
                      왼쪽 수정본에서 글을 드래그해 고르면 코멘트를 달 수 있습니다. '수정본만' 보기에서 고르면 더 정확합니다.
                    </Text>
                  )}
                  <TextInput label="전체에 전할 말" isOptional value={note} onChange={setNote} placeholder="예: 문체를 더 간결하게" width="100%" />
                  <EditorList editors={editors} onChange={setEditors} />
                  <Button
                    label={status === 'revising' ? '고치는 중…' : `수정본 ${shown.n}을 다시 고치기${comments.length ? ` · 코멘트 ${comments.length}개` : ''}`}
                    variant="primary"
                    width="100%"
                    isLoading={status === 'revising'}
                    isDisabled={status !== 'done' || info.checking !== null || (!comments.length && !note.trim()) || !seatsReady(editors)}
                    clickAction={doRefine}
                  />
                  {reviseError && <Banner status="error" title="고치지 못했습니다" description={reviseError} />}
                </VStack>
              </Card>
              <AppliedList
                items={items}
                reviewers={info.reviewers}
                ids={shown.source !== 'comments' ? shown.itemIds : []}
                comments={shown.comments}
                check={shown.source !== 'comments' ? shown.check : undefined}
                footer={
                  shown.source !== 'comments' && shown.itemIds.length > 0 && (
                    <VStack gap={2}>
                      {unresolved.length > 0 && info.checking === null && (
                        <Button
                          label={`덜 된 의견 ${unresolved.length}개만 다시 고르기`}
                          variant="primary"
                          width="100%"
                          isDisabled={status !== 'done'}
                          onClick={() => {
                            setPicked(new Set(unresolved));
                            setBaseN(shown.n);
                            setReselect(true);
                          }}
                        />
                      )}
                      <Text type="supporting" color="secondary">
                        {shown.check ? '고른 의견이 이 수정본에 반영됐는지 리뷰어가 다시 봤습니다.' : '의견을 낸 리뷰어가 이 수정본에 실제로 반영됐는지 다시 봅니다.'}
                      </Text>
                      {info.checking === shown.n ? (
                        <Button label="반영 확인 멈추기" variant="secondary" width="100%" clickAction={() => act(() => api.stopCheck(id))} />
                      ) : (
                        <Button
                          label={shown.check ? '다시 반영 확인' : '반영 확인'}
                          variant="secondary"
                          width="100%"
                          isDisabled={status !== 'done' || info.checking !== null}
                          clickAction={() => act(() => api.checkVersion(id, shown.n))}
                        />
                      )}
                      {info.checking === shown.n && <Text type="supporting" color="secondary">리뷰어가 확인하고 있습니다…</Text>}
                      {info.checkError?.n === shown.n && <Banner status="error" title="반영을 확인하지 못했습니다" description={info.checkError.message} />}
                    </VStack>
                  )
                }
              />
            </VStack>
          </HStack>
        ) : (
          <>
            {!reviewing && items.length > 0 && (
              <HStack gap={3} align="center" wrap="wrap">
                <SegmentedControl label="묶어 보기" value={view} onChange={setView} size="sm">
                  <SegmentedControlItem value="doc" label="문서 옆에" />
                  <SegmentedControlItem value="reviewer" label="AI별" />
                  <SegmentedControlItem value="severity" label="판정별" />
                </SegmentedControl>
                <SegmentedControl label="보여 줄 의견" value={filter} onChange={setFilter} size="sm">
                  <SegmentedControlItem value="all" label="전체" />
                  <SegmentedControlItem value="important" label="중요만" />
                  <SegmentedControlItem value="common" label="공통 지적만" />
                  {items.some((it) => it.decision) && <SegmentedControlItem value="decision" label="지난 결정과 다름" />}
                </SegmentedControl>
                {new Set(items.map((it) => it.reviewer)).size > 1 && (
                  <Button
                    label={info.findingConflicts ? '엇갈린 의견 찾는 중…' : info.conflicts ? (info.conflicts.length ? '엇갈린 의견 다시 찾기' : '엇갈린 의견 없음 · 다시 찾기') : '엇갈린 의견 찾기'}
                    variant="secondary"
                    size="sm"
                    isDisabled={info.findingConflicts}
                    tooltip="한쪽을 따르면 다른 쪽을 따르기 어려운 의견을 모아 줍니다 (AI 호출 1회)"
                    clickAction={() => act(() => api.findConflicts(id))}
                  />
                )}
                <span style={{ flexGrow: 1 }} />
                {view === 'doc' && <GroupToggle ids={filtered.map((it) => it.id)} selection={selection} />}
                <Text type="supporting" color="secondary">
                  의견 {filtered.length === items.length ? `${items.length}개` : `${items.length}개 중 ${filtered.length}개`}
                </Text>
              </HStack>
            )}

            {info.conflictError && !reviewing && <Banner status="error" title="엇갈린 의견을 찾지 못했습니다" description={info.conflictError} />}
            {!reviewing && view !== 'doc' && items.length > 0 && !filtered.length && (
              <Text color="secondary" justify="center">
                조건에 맞는 의견이 없습니다.
              </Text>
            )}

            {!reviewing && view === 'doc' ? (
              <>
                {info.reviewers.map((rv) => {
                  const st = info.reviewerStatus[rv.key!];
                  if (st?.state === 'running') {
                    return (
                      <HStack key={rv.key} gap={2} align="center">
                        <Spinner size="sm" />
                        <Text color="secondary">{rv.label}가 다시 검토하고 있습니다…</Text>
                      </HStack>
                    );
                  }
                  if (st?.state !== 'error' && !(st?.state === 'done' && st.empty)) return null;
                  return (
                    <Banner
                      key={rv.key}
                      status={st.state === 'error' && !st.limited ? 'error' : 'warning'}
                      title={`${rv.label} · ${st.state === 'done' ? '의견을 읽지 못했습니다' : st.limited ? '사용량 한도에 걸렸습니다' : '리뷰하지 못했습니다'}`}
                      description={st.message ?? 'AI가 정해진 형식으로 답하지 않았습니다.'}
                      endContent={status === 'selecting' ? <RetryReviewer id={id} reviewer={rv} limited={st.limited} /> : undefined}
                    />
                  );
                })}
                <MarginDoc
                  name={info.docName}
                  text={info.docText}
                  items={shownItems}
                  notesEl={notesEl}
                  onShowNotes={() => expandNotes.current?.()}
                  renderItem={(it) => <ReviewItemCard item={it} reviewer={info.reviewers.find((x) => x.key === it.reviewer)} showSeverity selection={selection} skip={skip} notes={notes} />}
                />
              </>
            ) : !reviewing && view === 'severity' ? (
              <ReviewItemsBySeverity items={filtered} reviewers={info.reviewers} selection={selection} skip={skip} notes={notes} />
            ) : (
              <Grid columns={{ minWidth: 360 }} gap={6} align="start">
                {info.reviewers.map((r) => {
                  const st = info.reviewerStatus[r.key!] ?? { state: 'pending' };
                  const busy = st.state === 'running' || (st.state === 'pending' && status === 'reviewing');
                  const mine = filtered
                    .filter((it) => it.reviewer === r.key)
                    .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
                  return (
                    <VStack key={r.key} gap={2}>
                      <HStack gap={2} align="center">
                        <AgentIcon id={r.agentId} name={r.label} size={28} />
                        <Text weight="bold">
                          {r.label} <Text color="secondary">· {seatTag(r)}</Text>
                        </Text>
                        <span style={{ flexGrow: 1 }} />
                        {st.state === 'pending' && status === 'interrupted' ? (
                          <Text type="supporting" color="secondary">멈춤</Text>
                        ) : busy ? (
                          <Spinner size="sm" label="검토 중" />
                        ) : (
                          <>
                            <Text type="supporting" color="secondary">의견 {mine.length}개</Text>
                            {!reviewing && <GroupToggle ids={mine.map((it) => it.id)} selection={selection} />}
                          </>
                        )}
                      </HStack>
                      {st.state === 'error' && (
                        <Banner
                          status={st.limited ? 'warning' : 'error'}
                          title={st.limited ? '사용량 한도에 걸렸습니다' : '리뷰하지 못했습니다'}
                          description={st.message}
                          endContent={status === 'selecting' ? <RetryReviewer id={id} reviewer={r} limited={st.limited} /> : undefined}
                        />
                      )}
                      {st.state === 'done' && st.empty && status === 'selecting' && (
                        <Banner status="warning" title="의견을 읽지 못했습니다" description="AI가 정해진 형식으로 답하지 않았습니다." endContent={<RetryReviewer id={id} reviewer={r} />} />
                      )}
                      {busy &&
                        [0, 1, 2].map((i) => (
                          <Card key={i} padding={3}>
                            <VStack gap={2}>
                              <Skeleton width={80} height={20} index={i} />
                              <Skeleton width="90%" height={8} index={i} />
                              <Skeleton width="60%" height={8} index={i} />
                            </VStack>
                          </Card>
                        ))}
                      {mine.map((it) => (
                        <ReviewItemCard key={it.id} item={it} reviewer={r} showReviewer={false} showSeverity selection={selection} skip={skip} notes={notes} />
                      ))}
                    </VStack>
                  );
                })}
              </Grid>
            )}

          </>
        )}
       </div>
       </div>
       {picking && Boolean(info.conflicts?.length) && (
         <BottomPane id="conflicts" title={`엇갈린 의견 ${info.conflicts!.length}개`}>
           <ConflictPanel info={info} selection={selection} onClear={(c) => act(() => api.decideConflict(id, c.id, ''))} />
         </BottomPane>
       )}
       </div>
       {picking && view === 'doc' && items.length > 0 && (
         <SidePane id="review" label="리뷰 의견" size={400} expandRef={expandNotes}>
           <aside className="split-side" aria-label="리뷰 의견">
             <header className="split-head">
               <h2>리뷰 의견</h2>
               <span className="split-note">{picked.size}개 선택</span>
             </header>
             {!filtered.length && <p className="split-note">조건에 맞는 의견이 없습니다.</p>}
             <div ref={setNotesEl} />
           </aside>
         </SidePane>
       )}
       </div>
       {picking && (
         <div className="review-bar">
           {options && (
             <div className="review-options">
                <VStack gap={2}>
                  <SegmentedControl label="수정 방식" value={method} onChange={(v) => setHow(v as 'cli' | 'text')} size="sm">
                    <SegmentedControlItem value="cli" label="CLI에서 원본 그대로 고치기" isDisabled={Boolean(cliBlocked)} />
                    <SegmentedControlItem value="text" label="글로 수정본 만들기" />
                  </SegmentedControl>
                  <Text type="supporting" color="secondary">
                    {method === 'cli'
                      ? '원본은 그대로 두고, 원본 폴더에 복사본(_reviewed)을 만들어 CLI가 원래 형식 그대로 고칩니다. 리뷰 이력과 고른 의견은 작업실의 새 채팅으로 넘어갑니다.'
                      : (cliBlocked ?? 'AI가 문서를 글(Markdown)로 다시 써서 수정본을 만듭니다. 여러 AI의 수정본을 비교하고, 코멘트로 다시 고치고, Word로 받을 수 있습니다.')}
                  </Text>
                </VStack>
                <Grid columns={{ minWidth: 300 }} gap={4} align="start">
                  <TextInput label="수정할 때 추가로 전할 말" isOptional value={extra} onChange={setExtra} placeholder="예: 문체는 그대로 두고 표 형식은 유지해줘" />
                  {method === 'cli' && handSeat ? (
                    <VStack gap={2}>
                      <Text>수정 담당 AI</Text>
                      <AgentModelPicker seat={handSeat} onChange={setCliSeat} labelPrefix="수정 담당" withPersona={false} onlyWritable />
                      <SegmentedControl label="열기 방식" value={handMode} onChange={(v) => setCliMode(v as AgentView)} size="sm">
                        <SegmentedControlItem value="chat" label="채팅" icon={<ChatBubbleOvalLeftEllipsisIcon width={16} height={16} />} />
                        <SegmentedControlItem value="terminal" label="터미널" icon={<CommandLineIcon width={16} height={16} />} />
                      </SegmentedControl>
                      <HStack gap={1.5} align="center" wrap="wrap">
                        <Text type="supporting" color="secondary" maxLines={1} hasTruncateTooltip style={{ minWidth: 0, flex: '1 1 auto' }}>
                          작업 폴더: {handFolder ? <span className="mono">{handFolder}</span> : '원본이 있던 곳을 몰라 폴더를 골라야 합니다'}
                        </Text>
                        <Button label={handFolder ? '다른 폴더' : '폴더 고르기'} variant="ghost" size="sm" clickAction={pickHandFolder} />
                        {cliFolder && originDir && <Button label="원본 폴더로" variant="ghost" size="sm" onClick={() => setCliFolder(null)} />}
                      </HStack>
                    </VStack>
                  ) : (
                    <EditorList editors={editors} onChange={setEditors} />
                  )}
                </Grid>
             </div>
           )}
                {reviseError && <Banner status="error" title={method === 'cli' ? 'CLI로 넘기지 못했습니다' : '수정하지 못했습니다'} description={reviseError} />}
           <div className="review-bar-row">
             {barSeat && <AgentIcon id={barSeat.agentId} name={barSeat.label} size={36} />}
             <span className="review-bar-text">
               <strong>{method === 'cli' ? `${barSeat?.label ?? 'AI'}가 복사본을 고칩니다` : `${editors.map((e) => e.label).filter(Boolean).join(', ') || 'AI'}가 ${baseN ? `수정본 ${baseN}을 이어서 고칩니다` : '글로 수정본을 만듭니다'}`}</strong>
               <span>
                 {method === 'cli'
                   ? handFolder
                     ? '원본은 그대로 둡니다 · 작업실의 새 채팅으로 이어집니다'
                     : '원본이 있던 곳을 몰라 복사본을 만들 폴더를 골라야 합니다'
                   : '원본은 그대로 둡니다 · 수정본에 코멘트를 달아 다시 고칠 수 있습니다'}
               </span>
             </span>
             {method === 'cli' && !handFolder && <Button label="폴더 고르기" variant="secondary" clickAction={pickHandFolder} />}
             <button type="button" className="home-link" aria-expanded={options} onClick={() => setOptions(!options)}>
               {options ? '접기' : extra.trim() ? '바꾸기 · 전할 말 있음' : '바꾸기·전할 말'}
             </button>
             <span className="review-count">{picked.size}개 선택</span>
                <HStack gap={2}>
                  {reselect && <Button label="취소" variant="secondary" onClick={() => setReselect(false)} />}
                  {method === 'cli' ? (
                    <Button
                      label={`${handSeat?.label ?? 'CLI'}에게 넘기기`}
                      variant="primary"
                      clickAction={doHandoff}
                      isDisabled={(!picked.size && !extra.trim()) || !handSeat || !handFolder || status === 'revising'}
                    />
                  ) : (
                    <Button
                      label={
                        status === 'revising'
                          ? editors.length > 1
                            ? `${editors.length}개 AI가 문서를 고치는 중…`
                            : '문서를 고치는 중…'
                          : '수정본 만들기'
                      }
                      variant="primary"
                      clickAction={doRevise}
                      isLoading={status === 'revising'}
                      isDisabled={!picked.size || !seatsReady(editors) || status === 'revising'}
                    />
                  )}
                </HStack>
           </div>
         </div>
       )}
      </div>
      {shareSource && <ShareDialog isOpen={sharing} onOpenChange={setSharing} source={shareSource} />}
    </Shell>
  );
}
