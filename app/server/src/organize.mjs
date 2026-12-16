// 기록 정리: 프로젝트로 묶기·상단 고정(projects.json), 기록 본문 검색, 의사결정 로그(decisions.json).
// 기록 파일(history/*.json)은 건드리지 않고, 묶음·고정·결정 상태는 따로 둔다.
import { randomUUID } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { ROOT, queueFile, writeJsonAtomic } from './store.mjs';

const HISTORY = path.join(ROOT, 'history');
const PROJECTS = path.join(ROOT, 'projects.json');
const DECISIONS = path.join(ROOT, 'decisions.json');
const ID = /^[\w-]+$/;

async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

/* 프로젝트 묶음과 상단 고정 */

const EMPTY = () => ({ projects: [], members: {}, pinned: [] });

export async function getOrganize() {
  const o = await readJson(PROJECTS, EMPTY());
  return { projects: Array.isArray(o.projects) ? o.projects : [], members: o.members && typeof o.members === 'object' ? o.members : {}, pinned: Array.isArray(o.pinned) ? o.pinned : [] };
}

function editOrganize(change) {
  return queueFile(PROJECTS, async () => {
    const o = await getOrganize();
    const result = change(o);
    await writeJsonAtomic(PROJECTS, o);
    return result;
  });
}

function cleanName(name) {
  const n = String(name ?? '').trim().slice(0, 60);
  if (!n) throw new Error('프로젝트 이름을 입력하세요.');
  return n;
}

export function createProject(name) {
  const n = cleanName(name);
  return editOrganize((o) => {
    if (o.projects.some((p) => p.name === n)) throw new Error('같은 이름의 프로젝트가 있습니다.');
    const project = { id: randomUUID(), name: n, createdAt: new Date().toISOString() };
    o.projects.push(project);
    return project;
  });
}

export function renameProject(pid, name) {
  const n = cleanName(name);
  return editOrganize((o) => {
    const p = o.projects.find((x) => x.id === pid);
    if (!p) throw new Error('프로젝트를 찾을 수 없습니다.');
    if (o.projects.some((x) => x.id !== pid && x.name === n)) throw new Error('같은 이름의 프로젝트가 있습니다.');
    p.name = n;
    return p;
  });
}

// 프로젝트를 지워도 기록은 남는다 (묶음만 풀린다)
export function deleteProject(pid) {
  return editOrganize((o) => {
    o.projects = o.projects.filter((p) => p.id !== pid);
    for (const [id, p] of Object.entries(o.members)) if (p === pid) delete o.members[id];
    return true;
  });
}

export function setRecordProject(id, pid) {
  if (!ID.test(id)) throw new Error('기록을 찾을 수 없습니다.');
  return editOrganize((o) => {
    if (pid) {
      if (!o.projects.some((p) => p.id === pid)) throw new Error('프로젝트를 찾을 수 없습니다.');
      o.members[id] = pid;
    } else delete o.members[id];
    return true;
  });
}

export function setRecordPinned(id, pinned) {
  if (!ID.test(id)) throw new Error('기록을 찾을 수 없습니다.');
  return editOrganize((o) => {
    o.pinned = o.pinned.filter((x) => x !== id);
    if (pinned) o.pinned.unshift(id);
    return true;
  });
}

// 기록을 지우면 묶음·고정·결정 메모도 함께 지운다
export async function forgetOrganize(id) {
  await editOrganize((o) => {
    delete o.members[id];
    o.pinned = o.pinned.filter((x) => x !== id);
  });
  await queueFile(DECISIONS, async () => {
    const d = await readJson(DECISIONS, {});
    if (!(id in d)) return;
    delete d[id];
    await writeJsonAtomic(DECISIONS, d);
  });
}

/* 기록 읽기 (바뀌지 않은 파일은 다시 읽지 않는다) */

const MAX_FILE_BYTES = 8 * 1024 * 1024;
const cache = new Map(); // file → { mtime, record }

async function records() {
  let files = [];
  try {
    files = (await readdir(HISTORY)).filter((f) => f.endsWith('.json'));
  } catch {
    return [];
  }
  const seen = new Set(files);
  for (const f of cache.keys()) if (!seen.has(f)) cache.delete(f);
  const out = await Promise.all(
    files.map(async (f) => {
      const full = path.join(HISTORY, f);
      try {
        const s = await stat(full);
        const hit = cache.get(f);
        if (hit && hit.mtime === s.mtimeMs) return hit.record;
        if (s.size > MAX_FILE_BYTES) return null;
        const record = JSON.parse(await readFile(full, 'utf8'));
        if (!record?.id) return null;
        cache.set(f, { mtime: s.mtimeMs, record });
        return record;
      } catch {
        return null;
      }
    }),
  );
  return out.filter(Boolean);
}

/* 본문 검색 */

// 기록 종류마다 찾아볼 글: [어디, 글]
function texts(r) {
  const d = r.data ?? {};
  const list = [];
  const add = (where, t) => typeof t === 'string' && t.trim() && list.push([where, t]);
  const addSummary = (s) => {
    if (!s || typeof s !== 'object') return;
    add('결론', s.recommendation);
    add('결론', s.rationale);
    for (const x of [...(s.agreements ?? []), ...(s.nextActions ?? [])]) add('결론', x);
  };
  if (r.kind === 'debate') {
    add('주제', d.topic);
    addSummary(d.summary);
    for (const c of d.conclusions ?? []) addSummary(c?.summary);
    for (const t of d.transcript ?? []) add(t?.speaker === 'user' ? '내 의견' : '발언', t?.text);
  } else if (r.kind === 'review') {
    add('요청', d.request);
    for (const it of d.items ?? []) add('의견', it?.text);
    add('수정본', d.revised?.text);
    add('문서', d.docText);
  } else if (r.kind === 'chat' || r.kind === 'ideation') {
    add('주제', d.topic);
    for (const m of d.messages ?? []) {
      add(m?.role === 'user' || m?.from === 'user' ? '내 메시지' : '메시지', m?.text);
      for (const idea of m?.ideas ?? []) add('아이디어', `${idea?.title ?? ''} ${idea?.summary ?? ''}`);
    }
  }
  return list;
}

function snippet(text, at, len) {
  const start = Math.max(0, at - 40);
  const end = Math.min(text.length, at + len + 80);
  return `${start > 0 ? '…' : ''}${text.slice(start, end).replace(/\s+/g, ' ').trim()}${end < text.length ? '…' : ''}`;
}

const KINDS = new Set(['debate', 'review', 'chat', 'ideation']);
const MAX_RESULTS = 60;

export async function searchHistory(query, kind) {
  const q = String(query ?? '').trim().toLowerCase().slice(0, 100);
  if (q.length < 2) return [];
  const results = [];
  for (const r of await records()) {
    if (kind && KINDS.has(kind) && r.kind !== kind) continue;
    if (String(r.title ?? '').toLowerCase().includes(q)) {
      results.push({ id: r.id, kind: r.kind, title: r.title, createdAt: String(r.createdAt ?? ''), where: '제목', snippet: '' });
      continue;
    }
    for (const [where, t] of texts(r)) {
      const at = t.toLowerCase().indexOf(q);
      if (at < 0) continue;
      results.push({ id: r.id, kind: r.kind, title: r.title, createdAt: String(r.createdAt ?? ''), where, snippet: snippet(t, at, q.length) });
      break;
    }
  }
  return results.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, MAX_RESULTS);
}

/* 의사결정 로그: 끝난 토론의 결론과, 사용자가 정한 상태(확정·보류·폐기)·결정 메모 */

const STATUSES = new Set(['open', 'confirmed', 'onhold', 'dropped']);

export async function listDecisions() {
  const [all, marks, org] = await Promise.all([records(), readJson(DECISIONS, {}), getOrganize()]);
  return all
    .filter((r) => r.kind === 'debate' && r.data?.summary && typeof r.data.summary === 'object' && !r.data.summary.error)
    .map((r) => {
      const s = r.data.summary;
      const mark = marks[r.id] ?? {};
      return {
        id: r.id,
        title: r.title,
        topic: r.data.topic ?? '',
        createdAt: String(r.createdAt ?? ''),
        recommendation: s.recommendation ?? '',
        rationale: s.rationale ?? '',
        agreements: Array.isArray(s.agreements) ? s.agreements : [],
        nextActions: Array.isArray(s.nextActions) ? s.nextActions : [],
        status: STATUSES.has(mark.status) ? mark.status : 'open',
        memo: typeof mark.memo === 'string' ? mark.memo : '',
        ...actionMarks(mark),
        decidedAt: mark.updatedAt ?? null,
        projectId: org.members[r.id] ?? null,
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

// 다음 할 일 체크리스트: done = 끝낸 항목 번호, tickets = 항목 번호 → 만든 Jira 티켓
const httpsUrl = (u) => {
  try {
    const url = new URL(u);
    return url.protocol === 'https:' && Boolean(url.hostname);
  } catch {
    return false;
  }
};

function actionMarks(mark) {
  const done = Array.isArray(mark.done) ? [...new Set(mark.done.filter((n) => Number.isInteger(n) && n >= 0 && n < 100))] : [];
  const tickets = {};
  for (const [k, t] of Object.entries(mark.tickets && typeof mark.tickets === 'object' ? mark.tickets : {})) {
    if (/^(?:0|[1-9]\d?)$/.test(k) && typeof t?.key === 'string' && typeof t?.url === 'string' && httpsUrl(t.url)) tickets[k] = { key: t.key.slice(0, 40), url: t.url.slice(0, 500) };
  }
  return { done, tickets };
}

export async function getDecision(id) {
  if (!ID.test(id)) throw new Error('기록을 찾을 수 없습니다.');
  const mark = (await readJson(DECISIONS, {}))[id] ?? {};
  return { status: STATUSES.has(mark.status) ? mark.status : 'open', memo: typeof mark.memo === 'string' ? mark.memo : '', ...actionMarks(mark) };
}

export function saveDecision(id, { status, memo, done, tickets } = {}) {
  if (!ID.test(id)) throw new Error('기록을 찾을 수 없습니다.');
  if (status !== undefined && !STATUSES.has(status)) throw new Error('상태가 올바르지 않습니다.');
  if (done !== undefined && !Array.isArray(done)) throw new Error('체크 항목이 올바르지 않습니다.');
  return queueFile(DECISIONS, async () => {
    const d = await readJson(DECISIONS, {});
    const next = { ...(d[id] ?? {}) };
    if (status !== undefined) next.status = status;
    if (memo !== undefined) next.memo = String(memo).slice(0, 4000);
    if (done !== undefined) next.done = actionMarks({ done }).done;
    // 새로 만든 티켓은 기존 것에 더한다
    if (tickets !== undefined) next.tickets = { ...actionMarks(next).tickets, ...actionMarks({ tickets }).tickets };
    // 결정 일시는 상태·메모를 바꿀 때만 고친다 (할 일 체크·티켓 연결은 결정이 아니다)
    if (status !== undefined || memo !== undefined || !next.updatedAt) next.updatedAt = new Date().toISOString();
    d[id] = next;
    await writeJsonAtomic(DECISIONS, d);
    return next;
  });
}

// 토론을 이어서 하면 다음 할 일 목록이 새로 나오므로 체크와 티켓 표시를 비운다 (결정 상태·메모는 둔다)
export function resetActions(id) {
  if (!ID.test(id)) return Promise.resolve();
  return queueFile(DECISIONS, async () => {
    const d = await readJson(DECISIONS, {});
    if (!d[id] || (!d[id].done && !d[id].tickets)) return;
    const { done: _done, tickets: _tickets, ...rest } = d[id];
    d[id] = rest;
    await writeJsonAtomic(DECISIONS, d);
  });
}
