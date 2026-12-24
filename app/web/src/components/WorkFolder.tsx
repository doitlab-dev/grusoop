// 작업실 오른쪽 문서 칸: CLI가 작업 폴더에서 만들고 고친 문서를 대화 옆에서 바로 본다.
// 리뷰에서 넘어온 복사본이면 원본과 비교할 수 있다. 문서는 DOCX로 받거나 문서 리뷰로 넘길 수 있다.
import { useEffect, useMemo, useState } from 'react';
import { diffWordsWithSpace, type Change } from 'diff';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import { HStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { Banner } from '@astryxdesign/core/Banner';
import { Spinner } from '@astryxdesign/core/Spinner';
import { ChevronDownIcon, DocumentTextIcon, FolderOpenIcon } from '@heroicons/react/24/outline';
import { api, downloadDocx, REVIEW_DRAFT_KEY, type Handoff, type Seat, type WorkFile } from '../api';
import { useApp } from '../state';
import { SafeMarkdown as Markdown } from './SafeMarkdown';
import { SidePane } from './Panes';

const canPreview = (p: string) => /\.(md|markdown|txt|csv|json|html?|ya?ml|xml|docx|pptx|xlsx|hwpx|pdf)$/i.test(p);
const isDoc = (p: string) => /\.(md|markdown|txt)$/i.test(p);
const isMarkdown = (p: string) => /\.(md|markdown)$/i.test(p);
const isOffice = (p: string) => /\.(docx|pptx|xlsx|hwpx|pdf)$/i.test(p);
const baseName = (p: string) => p.split('/').pop() ?? p;

function when(iso: string) {
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('ko-KR');
}

function size(n: number) {
  return n < 1024 ? `${n}B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)}KB` : `${(n / 1024 / 1024).toFixed(1)}MB`;
}

// 바뀐 곳이 아주 많은 긴 문서는 견주는 동안 화면이 멈추므로 1초까지만 해 보고 그만둔다 (null)
function compareText(before: string, after: string, clipped: boolean): Change[] | null {
  if (clipped || before.length + after.length > 600_000) return null;
  const options: object = { timeout: 1000 }; // 형 정의에는 없지만 diff 7이 받는 값
  return (diffWordsWithSpace(before, after, options) as Change[] | undefined) ?? null;
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

// files: 최근에 바뀐 순서. 보던 문서는 저장된 시각이 바뀌었을 때만 다시 읽는다
// seat: 터미널에서 열 AI (채팅 화면에서 지금 고른 AI), review: 문서 리뷰에서 넘어온 작업
export function WorkFolder({ chatId, workspace, files, seat, review }: { chatId: string; workspace: string; files: WorkFile[] | null; seat: Seat; review: Handoff | null }) {
  const { go } = useApp();
  const [chosen, setChosen] = useState<string | null>(null); // 사용자가 고른 문서
  const [listing, setListing] = useState(false);
  const [doc, setDoc] = useState<{ path: string; text?: string; clipped?: boolean; error?: string } | null>(null);
  const [original, setOriginal] = useState<string | null>(null);
  const [compare, setCompare] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const copy = review?.copy?.name;
  const has = (p?: string | null) => Boolean(p && files?.some((f) => f.path === p));
  const path = has(chosen) ? chosen! : has(copy) ? copy! : (files?.find((f) => canPreview(f.path))?.path ?? null);
  const file = files?.find((f) => f.path === path);
  const shown = doc?.path === path ? doc : null;
  const isCopy = Boolean(copy && path === copy);

  useEffect(() => {
    if (!path) return;
    let alive = true;
    api
      .chatFile(chatId, path)
      .then((r) => alive && setDoc({ path, text: r.text, clipped: r.clipped }))
      .catch((e) => alive && setDoc({ path, error: messageOf(e) }));
    return () => {
      alive = false;
    };
  }, [chatId, path, file?.mtime]);

  // 원본 글은 리뷰 기록에 있다 (리뷰를 지웠으면 비교하지 않는다)
  const reviewId = review?.reviewId;
  useEffect(() => {
    if (!reviewId) return;
    let alive = true;
    api
      .review(reviewId)
      .then((r) => alive && setOriginal(r.docText))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [reviewId]);

  const comparing = compare && isCopy && original !== null && shown?.text !== undefined;
  const parts = useMemo(() => (comparing ? compareText(original!, shown!.text!, Boolean(shown!.clipped)) : []), [comparing, original, shown]);
  const changed = !parts || parts.some((p) => p.added || p.removed);

  async function openTerminal() {
    setNote(null);
    try {
      const r = await api.openChatTerminal(chatId, seat);
      setNote({ ok: true, text: `터미널에서 ${seat.label}를 열었습니다${r.resumed ? ' (채팅 대화를 이어 감)' : ''}: ${r.command}` });
    } catch (e) {
      setNote({ ok: false, text: messageOf(e) });
    }
  }

  function toReview() {
    sessionStorage.setItem(REVIEW_DRAFT_KEY, JSON.stringify({ name: baseName(path!), text: shown!.text, from: 'chat' }));
    go('review');
  }

  const docItems =
    path && isDoc(path) && shown?.text !== undefined
      ? [
          { label: 'DOCX로 받기', onClick: () => void downloadDocx(shown.text!, baseName(path).replace(/\.\w+$/, '.docx')).catch((e) => setNote({ ok: false, text: messageOf(e) })) },
          { label: '문서 리뷰로 보내기', onClick: toReview },
        ]
      : [];

  return (
    <SidePane id="work" label="작업 폴더 문서" size={520} foldable={false}>
    <aside className="split-side work-pane" aria-label="작업 폴더 문서">
      <header className="split-head">
        <button type="button" className="work-title" aria-expanded={listing} onClick={() => setListing(!listing)} disabled={!files?.length} title={path ?? workspace}>
          <strong>
            {path ? baseName(path) : '작업 폴더'}
            {Boolean(files?.length) && <ChevronDownIcon width={14} height={14} aria-hidden="true" />}
          </strong>
          <span>{isCopy ? '복사본 · 원본 보호 중' : file ? `${when(file.mtime)} 저장 · 파일 ${files!.length}개` : workspace}</span>
        </button>
        {isCopy && original !== null && <Button label={compare ? '비교 끄기' : '원본과 비교'} variant="secondary" size="sm" onClick={() => setCompare(!compare)} />}
        <Button label="폴더 열기" variant="secondary" size="sm" icon={<FolderOpenIcon width={16} height={16} />} clickAction={async () => void (await api.openChatFolder(chatId))} />
        <MoreMenu label="문서 메뉴" size="sm" items={[...docItems, { label: `터미널 앱으로 열기 · ${seat.label}`, onClick: () => void openTerminal() }]} />
      </header>
      {note && (
        <Text type="supporting" color="secondary">
          <span style={note.ok ? { overflowWrap: 'anywhere' } : { color: 'var(--g-red)' }}>{note.text}</span>
        </Text>
      )}
      {listing && files ? (
        <div className="work-list">
          <Text type="supporting" color="secondary">
            <span className="mono">{workspace}</span>
          </Text>
          <ul className="work-files">
            {files.map((f) => (
              <li key={f.path}>
                <button
                  type="button"
                  className="work-file"
                  aria-current={f.path === path || undefined}
                  disabled={!canPreview(f.path)}
                  title={f.path}
                  onClick={() => {
                    setChosen(f.path);
                    setListing(false);
                  }}
                >
                  <DocumentTextIcon width={16} height={16} aria-hidden="true" />
                  <span className="work-file-name">{f.path}</span>
                  <span className="work-file-meta">
                    {size(f.size)} · {when(f.mtime)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : files === null || (path && !shown) ? (
        <HStack justify="center">
          <Spinner size="sm" />
        </HStack>
      ) : !path ? (
        <p className="split-note">{files.length ? '미리 볼 수 있는 문서가 없습니다. 폴더 열기로 확인하세요.' : '아직 파일이 없습니다. 아이디어를 말하면 CLI가 이 폴더에 기획 문서를 만들고, 여기에 바로 보입니다.'}</p>
      ) : shown?.error ? (
        <Banner status="error" title="문서를 열지 못했습니다" description={shown.error} />
      ) : (
        <div className="paper">
          {comparing ? (
            <div className="doc-view paper-plain">
              {!changed && <p className="split-note">아직 원본과 달라진 글이 없습니다.</p>}
              {!parts && <p className="split-note">문서가 길어 여기서는 비교하지 못합니다. 폴더에서 파일을 열어 확인하세요.</p>}
              {parts?.map((p, i) => (p.added ? <ins key={i}>{p.value}</ins> : p.removed ? <del key={i}>{p.value}</del> : <span key={i}>{p.value}</span>))}
            </div>
          ) : isMarkdown(path) ? (
            <Markdown>{shown!.text!}</Markdown>
          ) : (
            <div className="paper-plain">{shown!.text}</div>
          )}
          {isOffice(path) && <p className="paper-note">글만 보여 줍니다. 서식과 그림은 폴더에서 파일을 열어 확인하세요.</p>}
        </div>
      )}
    </aside>
    </SidePane>
  );
}
