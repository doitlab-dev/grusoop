// 어느 화면에서나 쓰는 것: 빠른 이동(⌘K), 화면 오른쪽 아래 알림, 파일 끌어다 놓기
import { useEffect, useMemo, useState } from 'react';
import { CommandPalette } from '@astryxdesign/core/CommandPalette';
import { createStaticSource, type SearchableItem, type SearchSource } from '@astryxdesign/core/Typeahead';
import { api } from '../api';
import { XMarkIcon } from '@heroicons/react/24/outline';
import { isMac, offerFiles, QUICK_JUMP_EVENT } from '../drop';
import { useApp } from '../state';
import { CliUpdateToast } from './CliUpdates';
import { UpdateToast } from './Update';

const ACTIONS = [
  { id: 'go:ideation', label: '함께 발굴하기 (새 아이데이션)', path: 'ideation' },
  { id: 'go:debate', label: '함께 생각하기 (새 토론)', path: 'debate' },
  { id: 'go:review', label: '함께 검토하기 (새 문서 리뷰)', path: 'review' },
  { id: 'go:chat', label: '작업실 (새 CLI 채팅)', path: 'chat' },
  { id: 'go:decisions', label: '의사결정 로그', path: 'decisions' },
  { id: 'go:', label: '홈', path: '' },
  { id: 'go:settings/agents', label: '설정 · AI 에이전트', path: 'settings/agents' },
  { id: 'go:settings/usage', label: '설정 · 사용량', path: 'settings/usage' },
  { id: 'go:settings/personas', label: '설정 · 관점', path: 'settings/personas' },
  { id: 'go:settings/theme', label: '설정 · 테마 (밝게·어둡게)', path: 'settings/theme' },
  { id: 'go:settings/integrations', label: '설정 · 업무 도구 연동', path: 'settings/integrations' },
];

const HISTORY_GROUP = { debate: '토론', review: '리뷰', chat: '채팅', ideation: '아이데이션' } as const;

export function QuickJump() {
  const { history, go } = useApp();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(isMac ? e.metaKey : e.ctrlKey)) return;
      if (e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((v) => !v);
      } else if (e.key === ',') {
        // 설정 열기 (Mac 앱의 관례)
        e.preventDefault();
        if (!window.location.hash.startsWith('#/settings')) window.location.hash = 'settings';
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener(QUICK_JUMP_EVENT, onOpen);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener(QUICK_JUMP_EVENT, onOpen);
    };
  }, []);

  // 제목·메뉴는 바로 찾고, 두 글자부터는 기록 본문(발언·결론·의견·메시지)에서 찾은 것을 뒤에 붙인다
  const source = useMemo<SearchSource<SearchableItem>>(() => {
    const local = createStaticSource<SearchableItem>(
      [
        ...ACTIONS.map((a) => ({ id: a.id, label: a.label, auxiliaryData: { group: '바로 가기', path: a.path } })),
        ...history.map((h) => ({
          id: `h:${h.id}`,
          label: `${h.title}${h.running ? ' · 진행 중' : h.interrupted ? ' · 중단됨' : ''}`,
          auxiliaryData: { group: `${HISTORY_GROUP[h.kind]} 기록`, path: `${h.kind}/${h.id}`, meta: h.meta },
        })),
      ],
      { keywords: (item) => [String((item.auxiliaryData as { meta?: string }).meta ?? '')] },
    );
    let ctl: AbortController | null = null;
    return {
      bootstrap: () => local.bootstrap(),
      cancel() {
        ctl?.abort();
      },
      async search(query, context) {
        const first = local.search(query) as SearchableItem[];
        const q = query.trim();
        if (q.length < 2) return first;
        context?.update(first);
        ctl?.abort();
        ctl = new AbortController();
        try {
          const hits = await api.searchHistory(q, undefined, ctl.signal);
          const seen = new Set(first.map((i) => i.id));
          const more = hits
            .filter((h) => !seen.has(`h:${h.id}`))
            .map((h) => ({
              id: `h:${h.id}`,
              label: `${h.title}${h.snippet ? ` — ${h.where}: ${h.snippet.slice(0, 70)}` : ''}`,
              auxiliaryData: { group: '본문에서 찾음', path: `${h.kind}/${h.id}` },
            }));
          return [...first, ...more];
        } catch {
          return first;
        }
      },
    };
  }, [history]);

  return (
    <CommandPalette
      isOpen={open}
      onOpenChange={setOpen}
      searchSource={source}
      label="빠른 이동"
      value=""
      onValueChange={(id) => {
        const path = id.startsWith('go:') ? id.slice(3) : (() => {
          const h = history.find((x) => `h:${x.id}` === id);
          return h ? `${h.kind}/${h.id}` : null;
        })();
        if (path !== null) go(path);
      }}
      emptySearchText="맞는 기록이 없습니다."
    />
  );
}

export function NoticeStack() {
  const { notices, dismissNotice, go } = useApp();
  return (
    <div className="notice-stack" role="status">
      {notices.map((n) => (
        <div key={`${n.id}-${n.at}`} className={n.error ? 'notice error' : 'notice'}>
          <button
            type="button"
            className="notice-body"
            onClick={() => {
              dismissNotice(n);
              go(`${n.kind}/${n.id}`);
            }}
          >
            <strong>{n.title}</strong>
            <span>{n.body}</span>
          </button>
          <button type="button" className="notice-close" aria-label="알림 닫기" onClick={() => dismissNotice(n)}>
            <XMarkIcon width={14} height={14} aria-hidden="true" />
          </button>
        </div>
      ))}
      <CliUpdateToast />
      <UpdateToast />
    </div>
  );
}

// 창 아무 곳에나 파일을 놓으면 새 리뷰(또는 열려 있는 새 토론·리뷰 화면)로 넘긴다.
// 파일 입력칸이 먼저 받은 경우(defaultPrevented)는 건드리지 않는다. 앱 창이 파일을 열어 버리는 것도 막는다.
export function DropZone() {
  const { go } = useApp();
  const [over, setOver] = useState(false);

  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
    const onEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setOver(true);
    };
    const onLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setOver(false);
    };
    const onOver = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const onDrop = (e: DragEvent) => {
      depth = 0;
      setOver(false);
      if (!hasFiles(e)) return;
      if (e.defaultPrevented) return;
      e.preventDefault();
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (!offerFiles(files)) go('review');
    };
    window.addEventListener('dragenter', onEnter);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('dragover', onOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onEnter);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('drop', onDrop);
    };
  }, [go]);

  if (!over) return null;
  return (
    <div className="drop-overlay" aria-hidden="true">
      <div>
        <strong>여기에 놓으세요</strong>
        <span>문서는 리뷰할 문서로, 이미지는 화면 시안으로 붙습니다</span>
      </div>
    </div>
  );
}
