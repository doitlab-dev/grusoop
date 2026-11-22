// 링크 공유: 기록을 공유 서버(Cloudflare Pages, app/share)에 올리고, 링크를 열고 닫는다.
// 링크마다 수정 키가 있고, 그 키는 이 PC의 ~/.ai-council/shares.json에만 저장된다.
// 받는 사람은 로그인 없이 링크로 결과만 본다.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ROOT } from './store.mjs';

// GRUSOOP_SHARE_URL: 다른 공유 서버를 쓸 때 (예: wrangler pages dev로 띄운 http://localhost:8788)
export const SHARE_URL = (process.env.GRUSOOP_SHARE_URL ?? 'https://grusoop-share.pages.dev').replace(/\/+$/, '');
const FILE = path.join(ROOT, 'shares.json');

async function readAll() {
  try {
    return JSON.parse(await readFile(FILE, 'utf8'));
  } catch {
    return {};
  }
}

async function writeAll(all) {
  await mkdir(ROOT, { recursive: true });
  await writeFile(FILE, JSON.stringify(all, null, 2), { mode: 0o600 });
}

async function call(method, pathname, { key, body } = {}) {
  let res;
  try {
    res = await fetch(`${SHARE_URL}${pathname}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new Error('공유 서버에 연결하지 못했습니다. 인터넷 연결을 확인하세요.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `공유 서버 오류 (${res.status})`);
  return data;
}

function snapshotOf(s) {
  if (!s || !['debate', 'review'].includes(s.kind) || typeof s.title !== 'string' || typeof s.data !== 'object') {
    throw new Error('공유할 기록 내용이 없습니다.');
  }
  return { kind: s.kind, title: s.title, meta: String(s.meta ?? ''), data: s.data };
}

const statusOf = (entry) => ({
  access: entry?.access === 'link' ? 'link' : 'private',
  link: entry?.access === 'link' ? `${SHARE_URL}/s/${entry.token}` : null,
  updatedAt: entry?.updatedAt ?? null,
});

export async function shareStatus(id) {
  return statusOf((await readAll())[id]);
}

// access: 'link'면 snapshot을 올리고 링크를 연다(처음이면 만든다). 'private'면 공유 서버의 내용을 지워 링크를 닫는다.
export async function setShare(id, access, snapshot) {
  const all = await readAll();
  let entry = all[id];
  if (access === 'link') {
    const body = snapshotOf(snapshot);
    if (entry?.token) {
      const { updatedAt } = await call('PUT', `/api/shares/${entry.token}`, { key: entry.key, body });
      entry = { ...entry, access: 'link', updatedAt };
    } else {
      const { token, key, updatedAt } = await call('POST', '/api/shares', { body });
      entry = { token, key, access: 'link', updatedAt };
    }
  } else if (access === 'private') {
    if (!entry) return statusOf(null);
    if (entry.access === 'link') await call('DELETE', `/api/shares/${entry.token}`, { key: entry.key });
    entry = { ...entry, access: 'private', updatedAt: null };
  } else {
    throw new Error('공유 범위는 나만 또는 링크가 있는 모든 사용자 중에 고르세요.');
  }
  // 요청하는 동안 다른 기록의 공유가 바뀌었을 수 있으니 다시 읽어 합친다
  const latest = await readAll();
  latest[id] = entry;
  await writeAll(latest);
  return statusOf(entry);
}

// 기록을 지우면 링크도 닫고 주소를 버린다. 공유 서버에 닿지 못해도 기록 삭제는 막지 않는다.
export async function forgetShare(id) {
  const all = await readAll();
  const entry = all[id];
  if (!entry) return;
  await call('DELETE', `/api/shares/${entry.token}?forget=1`, { key: entry.key }).catch(() => {});
  delete all[id];
  await writeAll(all);
}
