// GET  /api/shares/<토큰>/comments  누구나: 남긴 의견 목록 (링크가 닫혀 있으면 404)
// POST /api/shares/<토큰>/comments  누구나: 의견 남기기 { name?, text, about? }
import { fail, isToken, json, passwordGate, readShare } from '../../../../_shares.js';
import { MAX_COMMENTS, rateLimited, readComment, readComments, writeComments } from '../../../../_comments.js';

// 열려 있는 링크면 그 기록 (유지 기간이 지났으면 null)
const shareOpen = (env, token) => (isToken(token) ? readShare(env, token) : null);

export async function onRequestGet({ params, request, env }) {
  const share = await shareOpen(env, params.token);
  if (!share) return fail(404, '링크가 닫혔거나 없는 기록입니다.');
  // 암호가 걸린 기록은 의견도 암호를 알아야 본다 (공유한 사람은 수정 키로 본다)
  const blocked = await passwordGate(env, params.token, request, share);
  if (blocked) return blocked;
  return json({ comments: await readComments(env, params.token) });
}

export async function onRequestPost({ params, request, env }) {
  const share = await shareOpen(env, params.token);
  if (!share) return fail(404, '링크가 닫혔거나 없는 기록입니다.');
  const blocked = await passwordGate(env, params.token, request, share);
  if (blocked) return blocked;
  if (Number(request.headers.get('Content-Length') ?? 0) > 8192) return fail(400, '의견이 너무 깁니다.');
  let body;
  try {
    body = JSON.parse((await request.text()).slice(0, 8192));
  } catch {
    return fail(400, '의견을 읽지 못했습니다.');
  }
  const { comment, error } = readComment(body);
  if (error) return fail(400, error);
  if (await rateLimited(env, request, params.token)) return fail(429, '잠시 뒤에 다시 남겨 주세요.');
  const list = [...(await readComments(env, params.token)), comment].slice(-MAX_COMMENTS);
  await writeComments(env, params.token, list, share.expiresAt ?? null);
  return json({ comment }, 201);
}
