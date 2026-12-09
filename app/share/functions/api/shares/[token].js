// GET    /api/shares/<토큰>  누구나: 공유한 내용 (링크가 닫혀 있으면 404)
// PUT    /api/shares/<토큰>  수정 키: 지금 내용으로 바꾸거나 닫힌 링크를 다시 연다
// DELETE /api/shares/<토큰>  수정 키: 링크를 닫는다 (?forget=1이면 주소도 버린다). 남긴 의견도 같이 지운다.
import { fail, isToken, json, ownsToken, readSnapshot } from '../../_shares.js';
import { commentsKey } from '../../_comments.js';

export async function onRequestGet({ params, env }) {
  if (!isToken(params.token)) return fail(404, '없는 기록입니다.');
  const raw = await env.SHARES.get(`share:${params.token}`);
  if (!raw) return fail(404, '링크가 닫혔거나 없는 기록입니다.');
  const { kind, title, meta, data, updatedAt } = JSON.parse(raw);
  return json({ kind, title, meta, data, updatedAt });
}

export async function onRequestPut({ params, request, env }) {
  if (!isToken(params.token) || !(await ownsToken(env, params.token, request))) return fail(403, '이 링크를 바꿀 권한이 없습니다.');
  const snapshot = await readSnapshot(request);
  if (!snapshot) return fail(400, '공유할 내용이 없거나 5MB를 넘습니다.');
  const before = await env.SHARES.get(`share:${params.token}`);
  const now = new Date().toISOString();
  const createdAt = before ? JSON.parse(before).createdAt : now;
  await env.SHARES.put(`share:${params.token}`, JSON.stringify({ ...snapshot, createdAt, updatedAt: now }));
  return json({ updatedAt: now });
}

export async function onRequestDelete({ params, request, env }) {
  if (!isToken(params.token) || !(await ownsToken(env, params.token, request))) return fail(403, '이 링크를 바꿀 권한이 없습니다.');
  await env.SHARES.delete(`share:${params.token}`);
  await env.SHARES.delete(commentsKey(params.token));
  if (new URL(request.url).searchParams.get('forget') === '1') await env.SHARES.delete(`key:${params.token}`);
  return json({ ok: true });
}
