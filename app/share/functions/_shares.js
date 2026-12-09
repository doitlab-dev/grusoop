// 공유 기록 저장소 (Cloudflare KV, 바인딩 이름 SHARES)
//   share:<토큰>  공유한 내용. 링크를 닫으면(나만) 지운다.
//   key:<토큰>    수정 키의 SHA-256. 링크를 다시 열어도 같은 주소를 쓰도록 남겨 둔다.
// 수정 키는 공유한 사람의 Grusoop(로컬 서버)에만 있다. 서버에는 해시만 저장한다.

export const MAX_BYTES = 5 * 1024 * 1024;
const KINDS = new Set(['debate', 'review']);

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
  const { kind, title, meta, data } = body ?? {};
  if (!KINDS.has(kind) || typeof title !== 'string' || !title.trim() || typeof data !== 'object' || data === null || Array.isArray(data)) return null;
  // 보는 화면이 기대하는 목록이 있는지 (모양이 틀린 기록은 열 때 화면이 깨진다)
  const lists = kind === 'debate' ? ['participants', 'transcript'] : ['reviewers', 'items'];
  if (!lists.every((k) => Array.isArray(data[k]))) return null;
  if (data.revised != null && (typeof data.revised !== 'object' || typeof data.revised.text !== 'string')) return null;
  return { kind, title: title.slice(0, 300), meta: typeof meta === 'string' ? meta.slice(0, 300) : '', data };
}

// Authorization: Bearer <수정 키>가 이 토큰의 키와 맞는지
export async function ownsToken(env, token, request) {
  const key = request.headers.get('Authorization')?.match(/^Bearer (.+)$/)?.[1];
  if (!key) return false;
  const stored = await env.SHARES.get(`key:${token}`);
  return Boolean(stored) && stored === (await sha256(key));
}
