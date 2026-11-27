// 왼쪽 메뉴: 펼치면 메뉴와 지난 기록 목록, 접으면 아이콘 막대
import { useEffect, useState } from 'react';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import {
  ChatBubbleLeftRightIcon,
  ChatBubbleOvalLeftEllipsisIcon,
  ChevronDoubleLeftIcon,
  ChevronDoubleRightIcon,
  DocumentTextIcon,
  HomeIcon,
  LightBulbIcon,
  Cog6ToothIcon,
  MagnifyingGlassIcon,
} from '@heroicons/react/24/outline';
import { api, type HistoryAgent } from '../api';
import { useApp } from '../state';
import { AgentIcon } from './AgentIcon';
import { isMac, QUICK_JUMP_EVENT } from '../drop';

const openQuickJump = () => window.dispatchEvent(new Event(QUICK_JUMP_EVENT));

const NAV = [
  { path: '', label: '홈', wide: '홈', icon: HomeIcon },
  { path: 'ideation', label: '발굴', wide: '함께 발굴하기', icon: LightBulbIcon },
  { path: 'debate', label: '생각', wide: '함께 생각하기', icon: ChatBubbleLeftRightIcon },
  { path: 'review', label: '검토', wide: '함께 검토하기', icon: DocumentTextIcon },
  { path: 'chat', label: '작업실', wide: '작업실', icon: ChatBubbleOvalLeftEllipsisIcon },
];

const KIND_LABEL = { debate: '토론', review: '리뷰', chat: '채팅', ideation: '아이데이션' } as const;

const COLLAPSED_KEY = 'grusoop.sidebarCollapsed';

function readCollapsed() {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

interface Row {
  key: string;
  href: string;
  title: string;
  when: string;
  agents: HistoryAgent[];
  tooltip: string;
  running?: boolean;
  interrupted?: boolean;
  editable?: boolean; // 이름 바꾸기·삭제를 할 수 있는 기록
}

// 오늘 / 어제 / 지난 7일 / 이전으로 묶는다
function groupByDay(rows: Row[]) {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const day = 86400000;
  const groups: { label: string; rows: Row[] }[] = [
    { label: '오늘', rows: [] },
    { label: '어제', rows: [] },
    { label: '지난 7일', rows: [] },
    { label: '이전', rows: [] },
  ];
  for (const r of rows) {
    const t = new Date(r.when).getTime();
    const g = t >= start.getTime() ? 0 : t >= start.getTime() - day ? 1 : t >= start.getTime() - 6 * day ? 2 : 3;
    groups[g].rows.push(r);
  }
  return groups.filter((g) => g.rows.length);
}

function AgentStack({ agents }: { agents: HistoryAgent[] }) {
  const shown = agents.slice(0, 3);
  const more = agents.length - shown.length;
  return (
    <span className="side-agents" aria-label={`참여 AI: ${agents.map((a) => a.label).join(', ')}`}>
      {shown.map((a) => (
        <AgentIcon key={a.id} id={a.id} name={a.label} size={20} />
      ))}
      {more > 0 && <span className="side-more">+{more}</span>}
    </span>
  );
}

function HistoryRow({
  row,
  current,
  onRename,
  onDelete,
}: {
  row: Row;
  current: boolean;
  onRename?: (row: Row, title: string) => void;
  onDelete?: (row: Row) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(row.title);

  if (editing) {
    const finish = (save: boolean) => {
      setEditing(false);
      if (save && draft.trim() && draft.trim() !== row.title) onRename?.(row, draft.trim());
    };
    return (
      <div className="side-row editing">
        <input
          className="side-rename"
          aria-label="기록 이름"
          value={draft}
          autoFocus
          onFocus={(e) => e.target.select()}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') finish(true);
            if (e.key === 'Escape') finish(false);
          }}
          onBlur={() => finish(true)}
        />
      </div>
    );
  }

  return (
    <div className="side-item">
      <a className="side-row" href={row.href} title={row.tooltip} aria-current={current ? 'page' : undefined}>
        {row.running && <span className="side-live" aria-label="진행 중" />}
        {row.interrupted && <span className="side-live paused" aria-label="중단됨" />}
        <span className="side-title">{row.title}</span>
        <AgentStack agents={row.agents} />
      </a>
      {row.editable && (
        <div className="side-row-menu">
          <MoreMenu
            label={`${row.title} 메뉴`}
            size="sm"
            items={[
              {
                label: '이름 바꾸기',
                onClick: () => {
                  setDraft(row.title);
                  setEditing(true);
                },
              },
              { label: '삭제', variant: 'destructive', onClick: () => onDelete?.(row) },
            ]}
          />
        </div>
      )}
    </div>
  );
}

export function Sidebar() {
  const { route, history, refreshHistory, go } = useApp();
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [query, setQuery] = useState('');
  const [deleting, setDeleting] = useState<Row | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const section = route[0] ?? '';
  const currentHref = `#/${route.join('/')}`;

  // 메뉴 막대의 '사이드바 접기/펼치기'
  useEffect(() => {
    const flip = () =>
      setCollapsed((c) => {
        try {
          localStorage.setItem(COLLAPSED_KEY, c ? '0' : '1');
        } catch {
          // 저장이 막혀 있으면 이번 화면에서만 유지한다
        }
        return !c;
      });
    window.addEventListener('grusoop:toggle-sidebar', flip);
    return () => window.removeEventListener('grusoop:toggle-sidebar', flip);
  }, []);

  function toggle() {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem(COLLAPSED_KEY, next ? '1' : '0');
    } catch {
      // 저장이 막혀 있으면 이번 화면에서만 유지한다
    }
  }

  async function rename(row: Row, title: string) {
    setActionError(null);
    try {
      await api.renameHistory(row.key, title);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
    }
    refreshHistory();
  }

  async function remove(row: Row) {
    setActionError(null);
    try {
      await api.deleteHistory(row.key);
      if (row.href === currentHref) go('');
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
    }
    setDeleting(null);
    refreshHistory();
  }

  const navCurrent = (path: string) => (section === path && route.length <= 1 ? 'page' : undefined);

  if (collapsed) {
    return (
      <nav className="rail" aria-label="주 메뉴">
        <a className="rail-logo" href="#/" aria-label="Grusoop 홈">
          <Logo />
        </a>
        {NAV.map((n) => (
          <a key={n.path} className="rail-item" href={`#/${n.path}`} aria-current={section === n.path ? 'page' : undefined}>
            <n.icon width={20} height={20} aria-hidden="true" />
            <span>{n.label}</span>
          </a>
        ))}
        <button type="button" className="rail-item" onClick={openQuickJump} aria-label={`빠른 이동 (${isMac ? '⌘' : 'Ctrl+'}K)`}>
          <MagnifyingGlassIcon width={20} height={20} aria-hidden="true" />
          <span>이동</span>
        </button>
        <button type="button" className="rail-item" onClick={toggle} aria-label="메뉴 펼치기">
          <ChevronDoubleRightIcon width={20} height={20} aria-hidden="true" />
          <span>기록</span>
        </button>
        <a className="rail-item rail-bottom" href="#/settings" aria-current={section === 'settings' ? 'page' : undefined}>
          <Cog6ToothIcon width={20} height={20} aria-hidden="true" />
          <span>설정</span>
        </a>
      </nav>
    );
  }

  const mine: Row[] = history.map((h) => ({
    key: h.id,
    href: `#/${h.kind}/${h.id}`,
    title: h.title,
    when: h.createdAt,
    agents: h.agents ?? [],
    tooltip: `${h.title}\n${KIND_LABEL[h.kind]} · ${h.meta}${h.running ? ' · 진행 중' : ''}${h.interrupted ? ' · 중단됨' : ''}`,
    running: h.running,
    interrupted: h.interrupted,
    editable: true,
  }));
  const q = query.trim().toLowerCase();
  const match = (r: Row) => !q || r.title.toLowerCase().includes(q);
  const mineShown = mine.filter(match);

  return (
    <nav className="side" aria-label="주 메뉴">
      <div className="side-head">
        <a className="side-brand" href="#/" aria-label="Grusoop 홈">
          <Logo />
          <img className="side-wordmark" src="/grusoop-wordmark.svg" alt="" />
        </a>
        <button type="button" className="side-icon-btn" onClick={toggle} aria-label="메뉴 접기" title="메뉴 접기">
          <ChevronDoubleLeftIcon width={18} height={18} aria-hidden="true" />
        </button>
      </div>

      <div className="side-nav">
        {NAV.map((n) => (
          <a key={n.path} className="side-link" href={`#/${n.path}`} aria-current={navCurrent(n.path)}>
            <n.icon width={18} height={18} aria-hidden="true" />
            <span>{n.wide}</span>
          </a>
        ))}
        <button type="button" className="side-link side-jump" onClick={openQuickJump}>
          <MagnifyingGlassIcon width={18} height={18} aria-hidden="true" />
          <span>빠른 이동</span>
          <kbd className="side-kbd">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
        </button>
      </div>

      <div className="side-scroll">
        {mine.length > 0 && (
          <input className="side-search" type="search" aria-label="기록 검색" placeholder="기록 검색" value={query} onChange={(e) => setQuery(e.target.value)} />
        )}
        {actionError && <p className="side-error">{actionError}</p>}
        {mineShown.length ? (
          groupByDay(mineShown).map((g) => (
            <section key={g.label} className="side-group">
              <h2 className="side-label">{g.label}</h2>
              {g.rows.map((r) => (
                <HistoryRow key={r.key} row={r} current={r.href === currentHref} onRename={rename} onDelete={setDeleting} />
              ))}
            </section>
          ))
        ) : (
          <p className="side-empty">{q ? `'${query.trim()}'이(가) 들어간 기록이 없습니다.` : '토론이나 리뷰를 시작하면 여기에 기록이 쌓입니다.'}</p>
        )}
      </div>

      <div className="side-foot">
        <a className="side-link" href="#/settings" aria-current={section === 'settings' ? 'page' : undefined}>
          <Cog6ToothIcon width={18} height={18} aria-hidden="true" />
          <span>설정</span>
          <kbd className="side-kbd">{isMac ? '⌘,' : 'Ctrl ,'}</kbd>
        </a>
      </div>
      <AlertDialog
        isOpen={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="이 기록을 삭제할까요?"
        description={`'${deleting?.title ?? ''}' 기록이 이 PC에서 지워지고 되돌릴 수 없습니다. 링크로 공유했다면 그 링크도 닫힙니다.`}
        cancelLabel="취소"
        actionLabel="삭제"
        actionVariant="destructive"
        onAction={() => deleting && remove(deleting)}
      />
    </nav>
  );
}

// Grusoop 심볼 (design/brand/grusoop-mark.svg와 같은 파일)
function Logo() {
  return <img src="/grusoop-mark.svg" width={30} height={30} alt="" />;
}
