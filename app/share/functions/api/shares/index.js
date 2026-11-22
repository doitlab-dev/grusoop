// POST /api/shares: 새 공유 링크를 만든다 → { token, key }
import { fail, json, randomId, readSnapshot, sha256 } from '../../_shares.js';

export async function onRequestPost({ request, env }) {
  const snapshot = await readSnapshot(request);
  if (!snapshot) return fail(400, '공유할 내용이 없거나 5MB를 넘습니다.');
  const token = randomId(18);
  const key = randomId(32);
  const now = new Date().toISOString();
  await env.SHARES.put(`key:${token}`, await sha256(key));
  await env.SHARES.put(`share:${token}`, JSON.stringify({ ...snapshot, createdAt: now, updatedAt: now }));
  return json({ token, key, updatedAt: now }, 201);
}
