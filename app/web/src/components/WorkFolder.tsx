// CLI 채팅의 작업 폴더: CLI가 만들고 고친 파일 목록과 미리보기.
// 미리보기에서 DOCX로 받거나, 문서 리뷰로 바로 넘길 수 있다. 같은 폴더를 이 PC의 터미널 앱으로 열 수도 있다.
import { useEffect, useState } from 'react';
import { Dialog } from '@astryxdesign/core/Dialog';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Heading, Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { Banner } from '@astryxdesign/core/Banner';
import { Spinner } from '@astryxdesign/core/Spinner';
import { CommandLineIcon, DocumentTextIcon, FolderOpenIcon } from '@heroicons/react/24/outline';
import { api, downloadDocx, REVIEW_DRAFT_KEY, type Seat, type WorkFile } from '../api';
import { useApp } from '../state';

const isText = (p: string) => /\.(md|markdown|txt|csv|json|html?|ya?ml|xml)$/i.test(p);
const isDoc = (p: string) => /\.(md|markdown|txt)$/i.test(p);
const baseName = (p: string) => p.split('/').pop() ?? p;

function when(iso: string) {
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('ko-KR');
}

function size(n: number) {
  return n < 1024 ? `${n}B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)}KB` : `${(n / 1024 / 1024).toFixed(1)}MB`;
}

// refreshKey가 바뀔 때마다 목록을 다시 읽는다 (CLI가 파일을 쓰거나 답이 끝났을 때)
// seat: 터미널에서 열 AI (채팅 화면에서 지금 고른 AI)
export function WorkFolder({ chatId, workspace, refreshKey, seat }: { chatId: string; workspace: string; refreshKey: number; seat: Seat }) {
  const [files, setFiles] = useState<WorkFile[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [terminal, setTerminal] = useState<{ ok: boolean; text: string } | null>(null);

  async function openTerminal() {
    setTerminal(null);
    try {
      const r = await api.openChatTerminal(chatId, seat);
      setTerminal({ ok: true, text: `터미널에서 ${seat.label}를 열었습니다${r.resumed ? ' (채팅 대화를 이어 감)' : ''}: ${r.command}` });
    } catch (e) {
      setTerminal({ ok: false, text: e instanceof Error ? e.message : String(e) });
    }
  }

  useEffect(() => {
    let alive = true;
    api
      .chatFiles(chatId)
      .then((list) => alive && setFiles(list))
      .catch(() => alive && setFiles([]));
    return () => {
      alive = false;
    };
  }, [chatId, refreshKey]);

  return (
    <div className="work-folder">
      <VStack gap={3}>
        <VStack gap={1}>
          <HStack gap={2} align="center" justify="between">
            <Text weight="semibold">작업 폴더</Text>
            <Button
              label="폴더 열기"
              variant="ghost"
              size="sm"
              icon={<FolderOpenIcon width={16} height={16} />}
              clickAction={async () => void (await api.openChatFolder(chatId))}
            />
          </HStack>
          <Text type="supporting" color="secondary" maxLines={2} hasTruncateTooltip>
            <span className="mono">{workspace}</span>
          </Text>
          <div>
            <Button label={`터미널 앱으로 열기 · ${seat.label}`} variant="ghost" size="sm" icon={<CommandLineIcon width={16} height={16} />} clickAction={openTerminal} />
          </div>
          {terminal && (
            <Text type="supporting" color="secondary">
              <span style={terminal.ok ? { overflowWrap: 'anywhere' } : { color: 'var(--color-text-danger, #B42318)' }}>{terminal.text}</span>
            </Text>
          )}
        </VStack>
        {files === null ? (
          <Spinner size="sm" />
        ) : files.length ? (
          <ul className="work-files">
            {files.map((f) => (
              <li key={f.path}>
                <button type="button" className="work-file" onClick={() => setOpen(f.path)} disabled={!isText(f.path)} title={f.path}>
                  <DocumentTextIcon width={16} height={16} aria-hidden="true" />
                  <span className="work-file-name">{f.path}</span>
                  <span className="work-file-meta">
                    {size(f.size)} · {when(f.mtime)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Text type="supporting" color="secondary">
            아직 파일이 없습니다. 아이디어를 말하면 CLI가 이 폴더에 기획 문서를 만듭니다.
          </Text>
        )}
      </VStack>
      {open && <FilePreview chatId={chatId} path={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function FilePreview({ chatId, path, onClose }: { chatId: string; path: string; onClose: () => void }) {
  const { go } = useApp();
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .chatFile(chatId, path)
      .then((r) => setText(r.text))
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [chatId, path]);

  function toReview() {
    sessionStorage.setItem(REVIEW_DRAFT_KEY, JSON.stringify({ name: baseName(path), text, from: 'chat' }));
    onClose();
    go('review');
  }

  return (
    <Dialog isOpen onOpenChange={(o) => !o && onClose()} width={820} maxHeight="min(820px, calc(100dvh - 2rem))" padding={0}>
      <div className="onboarding">
        <div className="onboarding-body">
          <VStack gap={3}>
            <Heading level={4}>{baseName(path)}</Heading>
            {error && <Banner status="error" title={error} />}
            {text === null && !error && <Spinner size="sm" />}
            {text !== null && <div className="bubble file-preview">{text}</div>}
          </VStack>
        </div>
        <div className="onboarding-footer">
          <HStack gap={2} align="center" wrap="wrap">
            {text !== null && isDoc(path) && (
              <>
                <Button label="DOCX로 받기" variant="secondary" clickAction={() => downloadDocx(text, baseName(path).replace(/\.\w+$/, '.docx'))} />
                <Button label="문서 리뷰로 보내기" variant="secondary" onClick={toReview} />
              </>
            )}
            <span style={{ flexGrow: 1 }} />
            <Button label="닫기" variant="primary" onClick={onClose} />
          </HStack>
        </div>
      </div>
    </Dialog>
  );
}
