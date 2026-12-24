// 왼쪽 메뉴: 펼치면 메뉴와 지난 기록 목록, 접으면 아이콘 막대
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ResizeHandle, useResizable } from '@astryxdesign/core/Resizable';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import {
  ChatBubbleLeftRightIcon,
  ChatBubbleOvalLeftEllipsisIcon,
  ChevronDoubleLeftIcon,
  ChevronDoubleRightIcon,
  ClipboardDocumentCheckIcon,
  DocumentTextIcon,
  PlusIcon,
  HomeIcon,
  LightBulbIcon,
  Cog6ToothIcon,
  MagnifyingGlassIcon,
} from '@heroicons/react/24/outline';
import { api, type HistoryAgent, type Project, type SearchHit } from '../api';
import { KIND_FILTERS, refreshOrganize, useOrganize } from '../organize';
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
  { path: 'decisions', label: '결정', wide: '의사결정 로그', icon: ClipboardDocumentCheckIcon },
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
  kind: string;
  pinned?: boolean;
  projectId?: string | null;
  snippet?: string; // 본문 검색에서 찾은 부분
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
  projects,
  onRename,
  onDelete,
  onPin,
  onMove,
  onNewProject,
}: {
  row: Row;
  current: boolean;
  projects: Project[];
  onRename?: (row: Row, title: string) => void;
  onDelete?: (row: Row) => void;
  onPin?: (row: Row) => void;
  onMove?: (row: Row, projectId: string | null) => void;
  onNewProject?: (row: Row) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(row.title);
  // Enter·Esc 뒤 입력칸이 사라지며 blur가 한 번 더 온다. 한 번만 처리한다 (Esc가 저장되지 않게)
  const done = useRef(false);

  if (editing) {
    const finish = (save: boolean) => {
      if (done.current) return;
      done.current = true;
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
        {row.snippet ? (
          <span className="side-text">
            <span className="side-title">{row.title}</span>
            <span className="side-snippet">{row.snippet}</span>
          </span>
        ) : (
          <span className="side-title">{row.title}</span>
        )}
        <AgentStack agents={row.agents} />
      </a>
      {row.editable && (
        <div className="side-row-menu">
          <MoreMenu
            label={`${row.title} 메뉴`}
            size="sm"
            items={[
              { label: row.pinned ? '고정 해제' : '위에 고정', onClick: () => onPin?.(row) },
              {
                label: '프로젝트에 넣기',
                items: [
                  ...projects.map((p) => ({
                    id: p.id,
                    label: row.projectId === p.id ? `✓ ${p.name}` : p.name,
                    onClick: () => onMove?.(row, p.id),
                  })),
                  ...(projects.length ? [{ type: 'divider' as const }] : []),
                  { id: 'new', label: '새 프로젝트 만들기…', onClick: () => onNewProject?.(row) },
                  ...(row.projectId ? [{ id: 'out', label: '프로젝트에서 빼기', onClick: () => onMove?.(row, null) }] : []),
                ],
              },
              {
                label: '이름 바꾸기',
                onClick: () => {
                  setDraft(row.title);
                  done.current = false;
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
  const width = useResizable({ defaultSize: 264, minSize: 220, maxSize: 420, autoSaveId: 'grusoop.pane.menu' });
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  // 새 프로젝트 이름 입력칸 (기록 메뉴에서 열었으면 만든 뒤 그 기록을 넣는다)
  const [creating, setCreating] = useState<{ forRow: Row | null } | null>(null);
  const [renamingProject, setRenamingProject] = useState<Project | null>(null);
  const [deletingProject, setDeletingProject] = useState<Project | null>(null);
  const organize = useOrganize();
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

  // 버튼으로 접고 펴면 누른 버튼이 사라지므로 대신 나타난 버튼으로 초점을 옮긴다 (단축키로 바꿀 때는 보던 곳에 둔다)
  const toggleButton = useRef<HTMLButtonElement>(null);
  const pressed = useRef(false);
  useEffect(() => {
    if (!pressed.current) return;
    pressed.current = false;
    toggleButton.current?.focus();
  }, [collapsed]);

  function toggle() {
    pressed.current = true;
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem(COLLAPSED_KEY, next ? '1' : '0');
    } catch {
      // 저장이 막혀 있으면 이번 화면에서만 유지한다
    }
  }

  // 본문 검색: 두 글자부터, 입력이 멈추면 서버에 묻는다. 제목 검색은 바로 된다.
  const trimmed = query.trim();
  useEffect(() => {
    if (trimmed.length < 2) {
      setHits(null);
      return;
    }
    const ctl = new AbortController();
    const t = setTimeout(() => {
      api
        .searchHistory(trimmed, kind || undefined, ctl.signal)
        .then(setHits)
        .catch(() => {});
    }, 250);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [trimmed, kind]);

  // 지운 프로젝트를 보고 있었으면 전체로 돌아간다
  useEffect(() => {
    if (projectFilter && !organize.projects.some((p) => p.id === projectFilter)) setProjectFilter('');
  }, [organize.projects, projectFilter]);

  async function organizeAction(task: () => Promise<unknown>) {
    setActionError(null);
    try {
      await task();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
    }
    await refreshOrganize();
  }

  const pin = (row: Row) => organizeAction(() => api.setRecordPinned(row.key, !row.pinned));
  const move = (row: Row, projectId: string | null) => organizeAction(() => api.setRecordProject(row.key, projectId));

  async function createProject(name: string) {
    const forRow = creating?.forRow ?? null;
    setCreating(null);
    if (!name.trim()) return;
    await organizeAction(async () => {
      const p = await api.createProject(name.trim());
      if (forRow) await api.setRecordProject(forRow.key, p.id);
      else setProjectFilter(p.id);
    });
  }

  async function renameProject(name: string) {
    const p = renamingProject;
    setRenamingProject(null);
    if (!p || !name.trim() || name.trim() === p.name) return;
    await organizeAction(() => api.renameProject(p.id, name.trim()));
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
    refreshOrganize();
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
        <button ref={toggleButton} type="button" className="rail-item" onClick={toggle} aria-label="메뉴 펼치기">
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

  const pinnedSet = new Set(organize.pinned);
  const mine: Row[] = history.map((h) => ({
    key: h.id,
    kind: h.kind,
    pinned: pinnedSet.has(h.id),
    projectId: organize.members[h.id] ?? null,
    href: `#/${h.kind}/${h.id}`,
    title: h.title,
    when: h.createdAt,
    agents: h.agents ?? [],
    tooltip: `${h.title}\n${KIND_LABEL[h.kind]} · ${h.meta}${h.running ? ' · 진행 중' : ''}${h.interrupted ? ' · 중단됨' : ''}`,
    running: h.running,
    interrupted: h.interrupted,
    editable: true,
  }));
  const q = trimmed.toLowerCase();
  const inScope = (r: Row) => (!kind || r.kind === kind) && (!projectFilter || r.projectId === projectFilter);
  // 검색 중이면 제목에 든 기록을 먼저, 본문에서 찾은 기록을 그 뒤에 (찾은 부분을 함께 보여 준다)
  let mineShown: Row[];
  if (q) {
    const byTitle = mine.filter((r) => inScope(r) && r.title.toLowerCase().includes(q));
    const shown = new Set(byTitle.map((r) => r.key));
    const byId = new Map(mine.map((r) => [r.key, r]));
    const byBody = (hits ?? [])
      .filter((h) => !shown.has(h.id) && byId.has(h.id))
      .map((h) => ({ ...(byId.get(h.id) as Row), snippet: h.snippet ? `${h.where} · ${h.snippet}` : '' }))
      .filter(inScope);
    mineShown = [...byTitle, ...byBody];
  } else mineShown = mine.filter(inScope);
  const pinnedRows = q ? [] : organize.pinned.map((id) => mineShown.find((r) => r.key === id)).filter((r): r is Row => Boolean(r));
  const restRows = q ? mineShown : mineShown.filter((r) => !r.pinned);
  const currentProject = organize.projects.find((p) => p.id === projectFilter) ?? null;
  const rowProps = {
    projects: organize.projects,
    onRename: rename,
    onDelete: setDeleting,
    onPin: pin,
    onMove: move,
    onNewProject: (row: Row) => setCreating({ forRow: row }),
  };

  return (
    <>
    <nav className="side" aria-label="주 메뉴" style={{ '--side-w': `${width.size}px` } as CSSProperties}>
      <div className="side-head">
        <a className="side-brand" href="#/" aria-label="Grusoop 홈">
          <Logo />
          <span className="side-wordmark" aria-hidden="true" />
        </a>
        <button ref={toggleButton} type="button" className="side-icon-btn" onClick={toggle} aria-label="메뉴 접기" title="메뉴 접기">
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
          <>
            <input className="side-search" type="search" aria-label="기록 검색" placeholder="기록 검색 (본문까지)" value={query} onChange={(e) => setQuery(e.target.value)} />
            <div className="side-chips" role="group" aria-label="기록 종류">
              {KIND_FILTERS.map((k) => (
                <button key={k.id} type="button" className="side-chip" aria-pressed={kind === k.id} onClick={() => setKind(k.id)}>
                  {k.label}
                </button>
              ))}
            </div>
            <div className="side-projects">
              <div className="side-projects-head">
                <h2 className="side-label">프로젝트</h2>
                <button type="button" className="side-icon-btn sm" aria-label="새 프로젝트" title="새 프로젝트" onClick={() => setCreating({ forRow: null })}>
                  <PlusIcon width={14} height={14} aria-hidden="true" />
                </button>
              </div>
              {creating && <NameInput label="새 프로젝트 이름" initial="" onDone={createProject} />}
              {organize.projects.length > 0 && (
                <div className="side-chips" role="group" aria-label="프로젝트">
                  <button type="button" className="side-chip" aria-pressed={!projectFilter} onClick={() => setProjectFilter('')}>
                    모든 기록
                  </button>
                  {organize.projects.map((p) => (
                    <button key={p.id} type="button" className="side-chip" aria-pressed={projectFilter === p.id} onClick={() => setProjectFilter(projectFilter === p.id ? '' : p.id)}>
                      {p.name}
                      <span className="side-chip-n">{Object.values(organize.members).filter((x) => x === p.id).length}</span>
                    </button>
                  ))}
                </div>
              )}
              {currentProject && !renamingProject && (
                <div className="side-project-bar">
                  <span>'{currentProject.name}' 기록만 보는 중</span>
                  <MoreMenu
                    label={`${currentProject.name} 프로젝트 메뉴`}
                    size="sm"
                    items={[
                      { label: '이름 바꾸기', onClick: () => setRenamingProject(currentProject) },
                      { label: '프로젝트 삭제', variant: 'destructive', onClick: () => setDeletingProject(currentProject) },
                    ]}
                  />
                </div>
              )}
              {renamingProject && <NameInput label="프로젝트 이름" initial={renamingProject.name} onDone={renameProject} />}
            </div>
          </>
        )}
        {actionError && <p className="side-error">{actionError}</p>}
        {pinnedRows.length > 0 && (
          <section className="side-group">
            <h2 className="side-label">고정</h2>
            {pinnedRows.map((r) => (
              <HistoryRow key={r.key} row={r} current={r.href === currentHref} {...rowProps} />
            ))}
          </section>
        )}
        {q && restRows.length > 0 ? (
          <section className="side-group">
            <h2 className="side-label">검색 결과{hits === null && trimmed.length >= 2 ? ' · 본문 찾는 중…' : ''}</h2>
            {restRows.map((r) => (
              <HistoryRow key={r.key} row={r} current={r.href === currentHref} {...rowProps} />
            ))}
          </section>
        ) : restRows.length ? (
          groupByDay(restRows).map((g) => (
            <section key={g.label} className="side-group">
              <h2 className="side-label">{g.label}</h2>
              {g.rows.map((r) => (
                <HistoryRow key={r.key} row={r} current={r.href === currentHref} {...rowProps} />
              ))}
            </section>
          ))
        ) : pinnedRows.length ? null : (
          <p className="side-empty">
            {q
              ? `'${trimmed}'이(가) 들어간 기록이 없습니다.`
              : currentProject
                ? '이 프로젝트에 넣은 기록이 없습니다. 기록의 ··· 메뉴에서 프로젝트에 넣으세요.'
                : kind
                  ? '이 종류의 기록이 없습니다.'
                  : '토론이나 리뷰를 시작하면 여기에 기록이 쌓입니다.'}
          </p>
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
      <AlertDialog
        isOpen={deletingProject !== null}
        onOpenChange={(open) => !open && setDeletingProject(null)}
        title="이 프로젝트를 삭제할까요?"
        description={`'${deletingProject?.name ?? ''}' 묶음만 없어지고, 안에 넣은 기록은 그대로 남습니다.`}
        cancelLabel="취소"
        actionLabel="삭제"
        actionVariant="destructive"
        onAction={() => {
          const p = deletingProject;
          setDeletingProject(null);
          if (p) organizeAction(() => api.deleteProject(p.id));
        }}
      />
    </nav>
    <ResizeHandle className="side-handle" direction="horizontal" hasDivider isAlwaysVisible={false} resizable={width.props} label="왼쪽 메뉴 크기 조절" />
    </>
  );
}

// 프로젝트 이름 입력칸: Enter로 저장, Esc로 취소 (blur는 저장)
function NameInput({ label, initial, onDone }: { label: string; initial: string; onDone: (name: string) => void }) {
  const [draft, setDraft] = useState(initial);
  const done = useRef(false);
  const finish = (save: boolean) => {
    if (done.current) return;
    done.current = true;
    onDone(save ? draft : '');
  };
  return (
    <div className="side-row editing">
      <input
        className="side-rename"
        aria-label={label}
        placeholder={label}
        value={draft}
        autoFocus
        maxLength={60}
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

// 나무 캐릭터 (design/brand/grusoop-character.png를 줄인 것)
function Logo() {
  return <img className="brand-mark" src="/grusoop-char.png" width={34} height={34} alt="" />;
}
