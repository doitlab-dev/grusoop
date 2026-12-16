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
  const { kind, title, meta, data, expiresInDays, password, keepLock } = body ?? {};
  if (!KINDS.has(kind) || typeof title !== 'string' || !title.trim() || typeof data !== 'object' || data === null || Array.isArray(data)) return null;
  // 보는 화면이 기대하는 목록이 있는지 (모양이 틀린 기록은 열 때 화면이 깨진다)
  const lists = kind === 'debate' ? ['participants', 'transcript'] : ['reviewers', 'items'];
  if (!lists.every((k) => Array.isArray(data[k]))) return null;
  if (data.revised != null && (typeof data.revised !== 'object' || typeof data.revised.text !== 'string')) return null;
  if (expiresInDays !== undefined && expiresInDays !== null && !EXPIRY_DAYS.includes(expiresInDays)) return null;
  // password: 없으면(undefined) 그대로, null이면 암호 해제, 글자면 그 암호로 잠근다
  if (password !== undefined && password !== null && !validPassword(password)) return null;
  return { snapshot: { kind, title: title.slice(0, 300), meta: typeof meta === 'string' ? meta.slice(0, 300) : '', data }, expiresInDays, password, keepLock: keepLock === true };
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
async function rateState(env, who, scope, ttl) {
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
  return { key, now, state };
}

async function bumpRate(env, { key, now, state }) {
  state.count += 1;
  // KV 만료는 지금부터 60초 이상이어야 한다
  await env.SHARES.put(key, JSON.stringify(state), { expiration: Math.max(state.until, now + 60) });
}

export async function rateLimited(env, who, scope, limit, ttl) {
  const r = await rateState(env, who, scope, ttl);
  if (r.state.count >= limit) return true;
  await bumpRate(env, r);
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

/* 열람 암호: 링크를 받은 사람이 암호를 알아야 볼 수 있다. 서버에는 PBKDF2 해시만 둔다.
   보는 사람은 요청마다 X-Share-Password 헤더로 암호를 보낸다(주소에 남지 않게). 공유한 사람(수정 키)은 암호 없이 본다.
   Pages Functions CPU 한도 때문에 반복 횟수를 크게 잡지 못해, 틀린 시도를 횟수로 막는다. */
const PW_ITER = 10000;
const PW_TRIES = 20; // 같은 IP·링크에서 10분에 틀릴 수 있는 횟수

const PW_TOKEN_TRIES = 100; // 같은 링크에 여러 IP에서 틀릴 수 있는 횟수 (10분)

// 길이는 NFC로 맞춘 뒤 잰다 (macOS에서 복사한 분해형 한글도 같은 길이가 되게)
export const validPassword = (pw) => typeof pw === 'string' && pw.normalize('NFC').length >= 4 && pw.normalize('NFC').length <= 64;

// 같은 길이의 16진 문자열을 시간 차 없이 비교
function sameHex(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// 한글·이모지도 같은 값이 되도록 NFC로 맞춘다 (헤더로는 encodeURIComponent 해서 받는다)
const normPw = (pw) => pw.normalize('NFC');

async function pbkdf2(password, saltHex) {
  const salt = new Uint8Array(saltHex.match(/../g).map((h) => parseInt(h, 16)));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(normPw(password)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PW_ITER }, key, 256);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function givenPassword(request) {
  const raw = request.headers.get('X-Share-Password');
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export async function passwordRecord(password) {
  const salt = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  return { salt, hash: await pbkdf2(password, salt) };
}

// 새 암호 설정값: undefined면 앞의 것을 그대로, null이면 해제
export async function nextPassword(password, before) {
  if (password === undefined) return before?.pw ?? null;
  return password === null ? null : passwordRecord(password);
}

// 잠긴 기록을 볼 수 있는지. 볼 수 있으면 null, 아니면 401·429 응답.
export async function passwordGate(env, token, request, record) {
  if (!record?.pw) return null;
  if (await ownsToken(env, token, request)) return null;
  const given = givenPassword(request);
  if (!given) return json({ error: '암호가 걸린 기록입니다. 공유한 사람에게 받은 암호를 입력하세요.', locked: true }, 401);
  // 막힌 동안에는 맞는 암호여도 검사하지 않는다 (해시 계산 전에 확인)
  // IP·링크별 한도와, 여러 IP로 나눠 시도하는 것을 막는 링크 전체 한도
  const rate = await rateState(env, `${clientIp(request)}:${token}`, 'pw', 600);
  const all = await rateState(env, token, 'pw-token', 600);
  if (rate.state.count >= PW_TRIES || all.state.count >= PW_TOKEN_TRIES) return json({ error: '암호를 너무 많이 틀렸습니다. 10분 뒤에 다시 시도하세요.', locked: true }, 429);
  if (validPassword(given) && sameHex(await pbkdf2(given, record.pw.salt), record.pw.hash)) return null;
  await Promise.all([bumpRate(env, rate), bumpRate(env, all)]);
  return json({ error: '암호가 맞지 않습니다.', locked: true, wrong: true }, 401);
}
