// 공유 링크 의견 (Cloudflare KV, 바인딩 이름 SHARES)
//   comments:<토큰>  그 링크에 남긴 의견 목록 (최근 MAX_COMMENTS개). 링크를 닫으면 같이 지운다.
//   rate:comment:<IP 해시>, rate:thread:<토큰 해시>  의견 남기기 횟수 제한용 (짧은 만료)
// 받는 사람은 로그인 없이 의견을 남기고, 공유한 사람(수정 키)만 지울 수 있다.
import { clientIp, randomId, rateLimited as limitBy, ttlOptions } from './_shares.js';

export const MAX_COMMENTS = 200;
export const MAX_TEXT = 1000;
export const MAX_NAME = 30;
export const MAX_ABOUT = 120;
const RATE_LIMIT = 5; // 같은 IP에서 1분에 이만큼
const THREAD_LIMIT = 20; // 한 링크에 1분에 이만큼 (여러 IP에서 한꺼번에 달리는 스팸을 줄인다)

export const commentsKey = (token) => `comments:${token}`;

export async function readComments(env, token) {
  const raw = await env.SHARES.get(commentsKey(token));
  if (!raw) return [];
  try {
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

// expiresAt: 링크 유지 기간이 있으면 의견도 같은 때에 사라진다
export const writeComments = (env, token, list, expiresAt = null) =>
  env.SHARES.put(commentsKey(token), JSON.stringify(list.slice(-MAX_COMMENTS)), ttlOptions(expiresAt));

// eslint-disable-next-line no-control-regex
const clean = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max) : '');

// 요청 본문에서 의견만 남긴다. 틀리면 { error }
export function readComment(body) {
  const text = clean(body?.text, MAX_TEXT + 1);
  if (!text) return { error: '의견을 적어 주세요.' };
  if (text.length > MAX_TEXT) return { error: `의견은 ${MAX_TEXT}자까지 남길 수 있습니다.` };
  if ((text.match(/https?:\/\/|www\./gi) ?? []).length > 2) return { error: '링크가 너무 많은 의견은 남길 수 없습니다.' };
  return {
    comment: {
      id: randomId(9),
      name: clean(body?.name, MAX_NAME) || '익명',
      text,
      about: clean(body?.about, MAX_ABOUT) || null,
      at: new Date().toISOString(),
    },
  };
}

// 같은 IP에서 1분에 RATE_LIMIT번, 한 링크에 1분에 THREAD_LIMIT번까지.
// KV는 원자적으로 세지 못해 동시에 몰린 요청은 몇 개 더 통과할 수 있다 (남용을 줄이는 용도).
export async function rateLimited(env, request, token) {
  if (await limitBy(env, clientIp(request), 'comment', RATE_LIMIT, 60)) return true;
  return limitBy(env, token, 'thread', THREAD_LIMIT, 60);
}
