// GET    /api/shares/<토큰>  누구나: 공유한 내용 (링크가 닫혔거나 유지 기간이 지났으면 404)
// PUT    /api/shares/<토큰>  수정 키: 지금 내용으로 바꾸거나 닫힌 링크를 다시 연다. expiresInDays를 주면 유지 기간도 바꾼다.
// DELETE /api/shares/<토큰>  수정 키: 링크를 닫는다 (?forget=1이면 주소도 버린다). 남긴 의견도 같이 지운다.
import { expiresAtFrom, fail, isToken, json, keyHashOf, nextPassword, ownsToken, passwordGate, putShare, readShare, readSnapshot } from '../../_shares.js';
import { commentsKey, readComments, writeComments } from '../../_comments.js';

export async function onRequestGet({ params, request, env }) {
  if (!isToken(params.token)) return fail(404, '없는 기록입니다.');
  const record = await readShare(env, params.token);
  if (!record) return fail(404, '링크가 닫혔거나 없는 기록입니다.');
  const blocked = await passwordGate(env, params.token, request, record);
  if (blocked) return blocked;
  const { kind, title, meta, data, updatedAt, expiresAt = null } = record;
  return json({ kind, title, meta, data, updatedAt, expiresAt, locked: Boolean(record.pw) });
}

export async function onRequestPut({ params, request, env }) {
  if (!isToken(params.token) || !(await ownsToken(env, params.token, request))) return fail(403, '이 링크를 바꿀 권한이 없습니다.');
  const body = await readSnapshot(request);
  if (!body) return fail(400, '공유할 내용이 없거나 올바르지 않거나 5MB를 넘습니다.');
  const before = await readShare(env, params.token);
  // 암호가 걸려 있던 링크라며 올렸는데 여기에 암호가 없으면(만료로 지워짐 등) 암호 없이 공개하지 않고 거절한다
  if (body.keepLock && body.password === undefined && !before?.pw) return fail(409, '열람 암호가 사라져 암호 없이 올리지 않았습니다. 암호를 다시 정하세요.');
  const now = new Date().toISOString();
  const createdAt = before?.createdAt ?? now;
  // 유지 기간을 따로 고르지 않았으면 그대로 둔다 (만료된 링크를 다시 열면 계속 열린 링크가 된다)
  const expiresAt = body.expiresInDays === undefined ? (before?.expiresAt ?? null) : expiresAtFrom(body.expiresInDays);
  // 암호를 따로 주지 않았으면 그대로 둔다. 닫혔던 링크를 다시 열면(before 없음) 앞의 암호는 없다.
  const pw = await nextPassword(body.password, before);
  await putShare(env, params.token, { ...body.snapshot, createdAt, updatedAt: now, expiresAt, pw }, await keyHashOf(env, params.token));
  // 남은 의견도 링크와 같은 때에 사라지게 맞춘다.
  // 닫혔거나 만료된 링크를 다시 여는 것이면(before 없음) 지난 의견이 KV에 아직 남아 있어도 되살리지 않고 지운다.
  if (!before) await env.SHARES.delete(commentsKey(params.token));
  else {
    const comments = await readComments(env, params.token);
    if (comments.length) await writeComments(env, params.token, comments, expiresAt);
  }
  return json({ updatedAt: now, expiresAt, locked: Boolean(pw) });
}

export async function onRequestDelete({ params, request, env }) {
  if (!isToken(params.token) || !(await ownsToken(env, params.token, request))) return fail(403, '이 링크를 바꿀 권한이 없습니다.');
  await env.SHARES.delete(`share:${params.token}`);
  await env.SHARES.delete(commentsKey(params.token));
  if (new URL(request.url).searchParams.get('forget') === '1') await env.SHARES.delete(`key:${params.token}`);
  return json({ ok: true });
}
