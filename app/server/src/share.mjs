// 링크 공유: 기록을 공유 서버(Cloudflare Pages, app/share)에 올리고, 링크를 열고 닫는다.
// 링크마다 수정 키가 있고, 그 키는 이 PC의 ~/.ai-council/shares.json에만 저장된다.
// 받는 사람은 로그인 없이 링크로 결과만 본다.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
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

// 중간에 꺼져도 파일이 깨지지 않게 임시 파일에 쓰고 바꿔 넣는다
async function writeAll(all) {
  await mkdir(ROOT, { recursive: true });
  const tmp = `${FILE}.tmp`;
  await writeFile(tmp, JSON.stringify(all, null, 2), { mode: 0o600 });
  await rename(tmp, FILE);
}

// shares.json 읽고-고치고-쓰기는 한 번에 하나씩 (동시에 하면 서로 덮어써 수정 키를 잃는다)
let fileQueue = Promise.resolve();
function updateFile(fn) {
  const run = fileQueue.then(async () => {
    const all = await readAll();
    fn(all);
    await writeAll(all);
  });
  fileQueue = run.catch(() => {});
  return run;
}

// 같은 기록의 공유 변경도 한 번에 하나씩 (두 번 눌러 링크가 두 개 생기면 먼저 만든 링크는 닫을 수 없게 된다)
const idQueues = new Map();
function oneAtATime(id, fn) {
  const run = (idQueues.get(id) ?? Promise.resolve()).then(fn);
  const tail = run.catch(() => {});
  idQueues.set(id, tail);
  tail.then(() => idQueues.get(id) === tail && idQueues.delete(id));
  return run;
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
  if (!res.ok) throw Object.assign(new Error(data.error ?? `공유 서버 오류 (${res.status})`), { status: res.status });
  return data;
}

function snapshotOf(s) {
  if (!s || !['debate', 'review'].includes(s.kind) || typeof s.title !== 'string' || typeof s.data !== 'object') {
    throw new Error('공유할 기록 내용이 없습니다.');
  }
  return { kind: s.kind, title: s.title, meta: String(s.meta ?? ''), data: s.data };
}

// 링크 유지 기간(일). null이면 닫을 때까지 계속.
const EXPIRY_DAYS = [7, 30, 90];
const expired = (entry) => Boolean(entry?.expiresAt) && Date.parse(entry.expiresAt) <= Date.now();

// 유지 기간이 지난 링크는 공유 서버가 지웠으므로 닫힌 것으로 본다
const statusOf = (entry) => {
  const open = entry?.access === 'link' && !expired(entry);
  return {
    access: open ? 'link' : 'private',
    link: open ? `${SHARE_URL}/s/${entry.token}` : null,
    updatedAt: open ? (entry.updatedAt ?? null) : null,
    expiresAt: open ? (entry.expiresAt ?? null) : null,
    // 열람 암호가 걸려 있는지 (암호 자체는 이 PC에도 남기지 않는다)
    locked: open ? Boolean(entry.locked) : false,
  };
};

export async function shareStatus(id) {
  return statusOf((await readAll())[id]);
}

// access: 'link'면 snapshot을 올리고 링크를 연다(처음이면 만든다). 'private'면 공유 서버의 내용을 지워 링크를 닫는다.
// expiresInDays: 링크 유지 기간(null이면 계속, 7·30·90일). 주지 않으면 지금 기간을 그대로 둔다.
// password: 열람 암호(4~64자). null이면 해제, 주지 않으면 그대로.
export function setShare(id, access, snapshot, expiresInDays, password) {
  if (expiresInDays !== undefined && expiresInDays !== null && !EXPIRY_DAYS.includes(expiresInDays)) {
    return Promise.reject(new Error('링크 유지 기간은 계속, 7일, 30일, 90일 중에 고르세요.'));
  }
  if (password !== undefined && password !== null && (typeof password !== 'string' || password.normalize('NFC').length < 4 || password.normalize('NFC').length > 64)) {
    return Promise.reject(new Error('암호는 4~64자로 정하세요.'));
  }
  return oneAtATime(id, () => applyShare(id, access, snapshot, expiresInDays, password));
}

async function applyShare(id, access, snapshot, expiresInDays, password) {
  const all = await readAll();
  let entry = all[id];
  if (access === 'link') {
    const body = { ...snapshotOf(snapshot), ...(expiresInDays !== undefined ? { expiresInDays } : {}), ...(password !== undefined ? { password } : {}) };
    let done = null;
    // 암호가 걸려 있던 링크를 암호 없이 다시 올리다가 공유 서버에서 암호가 사라졌으면(만료·403 등) 풀린 채로 두지 않는다
    const keepLock = password === undefined && entry?.access === 'link' && Boolean(entry.locked);
    const lockLost = async () => {
      const closed = { ...entry, access: 'private', updatedAt: null, expiresAt: null, locked: false };
      await updateFile((latest) => {
        latest[id] = closed;
      });
      throw new Error('열람 암호가 걸린 링크였는데 공유 서버에서 암호가 사라져 링크를 닫았습니다. 암호를 다시 정해 링크를 여세요.');
    };
    if (entry?.token) {
      // 유지 기간이 지나고 오래되면 공유 서버가 수정 키까지 지운다(403). 그때는 새 링크를 만든다.
      // keepLock: 공유 서버에 암호가 없으면 올리지 말고 409로 거절하라는 뜻 (암호 없이 잠깐이라도 공개되지 않게)
      done = await call('PUT', `/api/shares/${entry.token}`, { key: entry.key, body: keepLock ? { ...body, keepLock: true } : body }).catch((err) => {
        if (err.status === 403) return null;
        if (err.status === 409 && keepLock) return 'lock-lost';
        throw err;
      });
      if (done === 'lock-lost') await lockLost();
      if (done) entry = { ...entry, access: 'link', updatedAt: done.updatedAt, expiresAt: done.expiresAt ?? null, locked: Boolean(done.locked) };
    }
    if (!done && keepLock) await lockLost();
    if (!done) {
      const { token, key, updatedAt, expiresAt = null, locked = false } = await call('POST', '/api/shares', { body });
      entry = { token, key, access: 'link', updatedAt, expiresAt, locked };
    }
  } else if (access === 'private') {
    if (!entry) return statusOf(null);
    // 만료돼 공유 서버가 이미 지웠으면(403·404) 닫힌 것으로 보고 이 PC의 상태만 정리한다
    if (entry.access === 'link') {
      await call('DELETE', `/api/shares/${entry.token}`, { key: entry.key }).catch((err) => {
        if (err.status !== 403 && err.status !== 404) throw err;
      });
    }
    entry = { ...entry, access: 'private', updatedAt: null, expiresAt: null, locked: false };
  } else {
    throw new Error('공유 범위는 나만 또는 링크가 있는 모든 사용자 중에 고르세요.');
  }
  // 요청하는 동안 다른 기록의 공유가 바뀌었을 수 있으니 다시 읽어 합친다
  await updateFile((latest) => {
    latest[id] = entry;
  });
  return statusOf(entry);
}

// 링크를 받은 사람이 남긴 의견. 링크가 닫혀 있으면 의견도 없다(닫을 때 공유 서버에서 같이 지운다).
export async function shareComments(id) {
  const entry = (await readAll())[id];
  if (entry?.access !== 'link' || !entry.token || expired(entry)) return [];
  // 암호가 걸린 링크도 공유한 사람은 수정 키로 의견을 본다
  const { comments } = await call('GET', `/api/shares/${entry.token}/comments`, { key: entry.key });
  return Array.isArray(comments) ? comments : [];
}

// 공유한 사람(이 PC)만 의견을 지울 수 있다
export async function deleteShareComment(id, commentId) {
  const entry = (await readAll())[id];
  if (!entry?.token) throw new Error('공유한 기록이 아닙니다.');
  if (!/^[\w-]{1,40}$/.test(String(commentId))) throw new Error('의견 id가 올바르지 않습니다.');
  await call('DELETE', `/api/shares/${entry.token}/comments/${commentId}`, { key: entry.key });
  return shareComments(id);
}

// 기록을 지우면 링크도 닫고 주소를 버린다. 공유 서버에 닿지 못해도 기록 삭제는 막지 않는다.
export function forgetShare(id) {
  return oneAtATime(id, async () => {
    const entry = (await readAll())[id];
    if (!entry) return;
    await call('DELETE', `/api/shares/${entry.token}?forget=1`, { key: entry.key }).catch(() => {});
    // 요청하는 동안 바뀐 다른 기록의 공유 키를 잃지 않게 다시 읽어 이 기록만 뺀다
    await updateFile((latest) => {
      delete latest[id];
    });
  });
}
