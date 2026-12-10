// DELETE /api/shares/<토큰>/comments/<의견 id>  수정 키: 공유한 사람이 의견을 지운다
import { fail, isToken, json, ownsToken, readShare } from '../../../../_shares.js';
import { commentsKey, readComments, writeComments } from '../../../../_comments.js';

export async function onRequestDelete({ params, request, env }) {
  if (!isToken(params.token) || !(await ownsToken(env, params.token, request))) return fail(403, '이 의견을 지울 권한이 없습니다.');
  const list = await readComments(env, params.token);
  const next = list.filter((c) => c.id !== params.cid);
  if (next.length !== list.length) {
    const share = await readShare(env, params.token);
    // 링크가 이미 닫혔거나 만료됐으면, 또는 남은 의견이 없으면 기한 없이 다시 쓰지 않고 지운다
    if (!share || !next.length) await env.SHARES.delete(commentsKey(params.token));
    else await writeComments(env, params.token, next, share.expiresAt ?? null);
  }
  return json({ ok: true });
}
