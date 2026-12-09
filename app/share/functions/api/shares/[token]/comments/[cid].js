// DELETE /api/shares/<토큰>/comments/<의견 id>  수정 키: 공유한 사람이 의견을 지운다
import { fail, isToken, json, ownsToken } from '../../../../_shares.js';
import { readComments, writeComments } from '../../../../_comments.js';

export async function onRequestDelete({ params, request, env }) {
  if (!isToken(params.token) || !(await ownsToken(env, params.token, request))) return fail(403, '이 의견을 지울 권한이 없습니다.');
  const list = await readComments(env, params.token);
  const next = list.filter((c) => c.id !== params.cid);
  if (next.length !== list.length) await writeComments(env, params.token, next);
  return json({ ok: true });
}
