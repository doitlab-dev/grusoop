// POST /api/shares: 새 공유 링크를 만든다 → { token, key, updatedAt, expiresAt }
// 로그인 없이 누구나 부를 수 있어, 같은 IP에서 1시간에 CREATE_LIMIT개까지만 만든다.
import { clientIp, expiresAtFrom, fail, json, nextPassword, putShare, randomId, rateLimited, readSnapshot, sha256 } from '../../_shares.js';

const CREATE_LIMIT = 10;

export async function onRequestPost({ request, env }) {
  const body = await readSnapshot(request);
  if (!body) return fail(400, '공유할 내용이 없거나 올바르지 않거나 5MB를 넘습니다.');
  if (await rateLimited(env, clientIp(request), 'create', CREATE_LIMIT, 3600)) return fail(429, '링크를 너무 많이 만들었습니다. 잠시 뒤에 다시 시도하세요.');
  const token = randomId(18);
  const key = randomId(32);
  const now = new Date().toISOString();
  const expiresAt = expiresAtFrom(body.expiresInDays);
  const pw = await nextPassword(body.password, null);
  await putShare(env, token, { ...body.snapshot, createdAt: now, updatedAt: now, expiresAt, pw }, await sha256(key));
  return json({ token, key, updatedAt: now, expiresAt, locked: Boolean(pw) }, 201);
}
