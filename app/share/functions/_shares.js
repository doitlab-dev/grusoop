// 공유 기록 저장소 (Cloudflare KV, 바인딩 이름 SHARES)
//   share:<토큰>  공유한 내용. 링크를 닫으면(나만) 지운다.
//   key:<토큰>    수정 키의 SHA-256. 링크를 다시 열어도 같은 주소를 쓰도록 남겨 둔다.
//                 유지 기간을 정한 링크는 만료 뒤 KEY_GRACE_DAYS일이 지나면 같이 사라진다(주인 없는 키가 남지 않게).
//   rate:<범위>:<해시>  횟수 제한용 (짧은 만료). IP는 해시로만 남긴다.
// 수정 키는 공유한 사람의 Grusoop(로컬 서버)에만 있다. 서버에는 해시만 저장한다.

export const MAX_BYTES = 5 * 1024 * 1024;
const KINDS = new Set(['debate', 'review']);
// 링크 유지 기간(일). null이면 닫을 때까지 계속 열려 있다.
export const EXPIRY_DAYS = [7, 30, 90];
const KEY_GRACE_DAYS = 30;
const DAY = 86400;

export function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      ...headers,
    },
  });
}

export const fail = (status, error) => json({ error }, status);

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function randomId(size) {
  return base64url(crypto.getRandomValues(new Uint8Array(size)));
}

export async function sha256(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const isToken = (token) => typeof token === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(token);

// 요청 본문을 읽어 공유할 내용만 남긴다. 너무 크거나 모양이 틀리면 null.
// expiresInDays: 없으면(undefined) 유지 기간을 바꾸지 않고, null이면 계속, 숫자면 그 날수만큼.
export async function readSnapshot(request) {
  const length = Number(request.headers.get('Content-Length') ?? 0);
  if (length > MAX_BYTES) return null;
  const text = await request.text();
  // 글자 수가 아니라 실제 바이트로 잰다 (한글은 한 글자가 3바이트)
  if (new TextEncoder().encode(text).byteLength > MAX_BYTES) return null;
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  const { kind, title, meta, data, expiresInDays } = body ?? {};
  if (!KINDS.has(kind) || typeof title !== 'string' || !title.trim() || typeof data !== 'object' || data === null || Array.isArray(data)) return null;
  // 보는 화면이 기대하는 목록이 있는지 (모양이 틀린 기록은 열 때 화면이 깨진다)
  const lists = kind === 'debate' ? ['participants', 'transcript'] : ['reviewers', 'items'];
  if (!lists.every((k) => Array.isArray(data[k]))) return null;
  if (data.revised != null && (typeof data.revised !== 'object' || typeof data.revised.text !== 'string')) return null;
  if (expiresInDays !== undefined && expiresInDays !== null && !EXPIRY_DAYS.includes(expiresInDays)) return null;
  return { snapshot: { kind, title: title.slice(0, 300), meta: typeof meta === 'string' ? meta.slice(0, 300) : '', data }, expiresInDays };
}

export const expiresAtFrom = (days) => (days ? new Date(Date.now() + days * DAY * 1000).toISOString() : null);

// 남은 초 (KV 만료는 60초가 최소)
const secondsLeft = (iso) => Math.max(60, Math.ceil((Date.parse(iso) - Date.now()) / 1000));
export const ttlOptions = (expiresAt) => (expiresAt ? { expirationTtl: secondsLeft(expiresAt) } : {});

export const isExpired = (record) => Boolean(record?.expiresAt) && Date.parse(record.expiresAt) <= Date.now();

// 공유한 내용. 링크가 닫혔거나 유지 기간이 지났으면 null (KV가 지우기 전이라도 만료로 본다)
export async function readShare(env, token) {
  const raw = await env.SHARES.get(`share:${token}`);
  if (!raw) return null;
  try {
    const record = JSON.parse(raw);
    return isExpired(record) ? null : record;
  } catch {
    return null;
  }
}

// 내용과 수정 키를 유지 기간에 맞춰 저장한다
export async function putShare(env, token, record, keyHash) {
  await env.SHARES.put(`share:${token}`, JSON.stringify(record), ttlOptions(record.expiresAt));
  const keyTtl = record.expiresAt ? { expirationTtl: secondsLeft(record.expiresAt) + KEY_GRACE_DAYS * DAY } : {};
  await env.SHARES.put(`key:${token}`, keyHash, keyTtl);
}

export const clientIp = (request) => request.headers.get('CF-Connecting-IP') ?? 'unknown';

// 횟수 제한: 같은 대상(who: IP나 링크 토큰)이 ttl초 동안 limit번까지. 대상은 해시로만 남긴다.
// KV에는 원자적 증가가 없어 동시에 몰린 요청은 몇 번 더 통과할 수 있다(완전한 차단이 아니라 남용을 줄이는 용도).
// 고정 창: 첫 요청 때 정한 끝 시각(until)을 그대로 두고 횟수만 늘린다 (요청마다 TTL을 늘리면 띄엄띄엄 써도 막힌다).
export async function rateLimited(env, who, scope, limit, ttl) {
  const key = `rate:${scope}:${(await sha256(`grusoop-${scope}:${who}`)).slice(0, 32)}`;
  const now = Math.floor(Date.now() / 1000);
  let state = null;
  try {
    state = JSON.parse((await env.SHARES.get(key)) ?? 'null');
  } catch {
    state = null;
  }
  // 예전 형식(숫자만 저장)이거나 창이 끝났으면 새로 센다
  if (!state || typeof state !== 'object' || !(state.until > now)) state = { count: 0, until: now + Math.max(60, ttl) };
  if (state.count >= limit) return true;
  state.count += 1;
  // KV 만료는 지금부터 60초 이상이어야 한다
  await env.SHARES.put(key, JSON.stringify(state), { expiration: Math.max(state.until, now + 60) });
  return false;
}

// Authorization: Bearer <수정 키>가 이 토큰의 키와 맞는지
export async function ownsToken(env, token, request) {
  const key = request.headers.get('Authorization')?.match(/^Bearer (.+)$/)?.[1];
  if (!key) return false;
  const stored = await env.SHARES.get(`key:${token}`);
  return Boolean(stored) && stored === (await sha256(key));
}

export const keyHashOf = (env, token) => env.SHARES.get(`key:${token}`);
