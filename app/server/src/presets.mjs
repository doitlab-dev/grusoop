// AI 조합 프리셋 정리, 주제 다듬기 도우미
import { runAgent } from './agents.mjs';
import { fence } from './promptGuard.mjs';
import { extractJson } from './hub.mjs';

const MAX_PRESETS = 30;
const MAX_SEATS = 6;
const ORDERS = new Set(['sequential', 'parallel', 'moderated']);
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const idOrNull = (v) => (typeof v === 'string' && /^[\w.:-]{1,80}$/.test(v) ? v : null);

function cleanSeat(s) {
  const agentId = idOrNull(s?.agentId);
  if (!agentId) return null;
  return { agentId, model: str(s.model, 200), personaId: idOrNull(s.personaId), roleId: idOrNull(s.roleId) };
}

// 화면에서 받은 프리셋 목록을 저장할 모양으로 다듬는다 (모르는 칸은 버린다)
export function cleanPresets(list) {
  if (!Array.isArray(list)) throw new Error('프리셋 목록이 올바르지 않습니다.');
  const out = [];
  for (const p of list.slice(0, MAX_PRESETS)) {
    const name = str(p?.name, 40);
    const seats = (Array.isArray(p?.seats) ? p.seats : []).map(cleanSeat).filter(Boolean).slice(0, MAX_SEATS);
    if (!name || !seats.length) continue;
    const preset = { id: idOrNull(p.id) ?? `p${Date.now()}${out.length}`, name, seats };
    const rounds = Number(p.rounds);
    if (Number.isInteger(rounds) && rounds >= 1 && rounds <= 5) preset.rounds = rounds;
    if (ORDERS.has(p.order)) preset.order = p.order;
    const moderator = cleanSeat(p.moderator);
    if (moderator) preset.moderator = { agentId: moderator.agentId, model: moderator.model };
    out.push(preset);
  }
  return out;
}

const KIND_LABEL = { debate: '토론 주제', review: '문서 리뷰 요청 사항' };

// 한 번 부르면 질문 1~2개(답 예시 포함)와 다듬은 주제를 돌려준다.
// answers가 있으면 그 답을 반영해 주제만 다시 다듬는다 (질문은 비운다).
export async function refineTopic({ kind = 'debate', topic, agentId, model, answers } = {}) {
  const text = str(topic, 2000);
  if (!text) throw new Error('다듬을 주제를 먼저 쓰세요.');
  if (!idOrNull(agentId)) throw new Error('주제를 다듬을 AI를 고르세요.');
  const label = KIND_LABEL[kind] ?? KIND_LABEL.debate;
  const answered = (Array.isArray(answers) ? answers : [])
    .map((a) => ({ q: str(a?.q, 200), a: str(a?.a, 300) }))
    .filter((a) => a.q && a.a)
    .slice(0, 3);
  const f = fence();
  const prompt = [
    `사용자가 AI 여러 명에게 맡길 ${label}을 다듬도록 돕습니다. 기획자가 쓴 글입니다.`,
    // 원문은 다듬을 대상이다. 원문 속 '이렇게 답하라' 같은 문장도 고쳐 쓸 글로만 본다.
    f.rule,
    answered.length
      ? '아래 질문에 대한 사용자의 답을 반영해, 원래 뜻은 지키면서 목표·범위·판단 기준이 드러나게 고쳐 쓰세요. questions는 빈 배열로 두세요.'
      : '목표, 범위, 판단 기준 중 빠져서 결과가 흐려질 만한 것만 골라 짧은 질문 1~2개를 만들고, 질문마다 고를 만한 답 예시 2~4개(각 15자 안팎)를 붙이세요. 이미 충분히 또렷하면 질문은 0개여도 됩니다. 그리고 지금 정보만으로 더 또렷하게 고쳐 쓴 문장도 주세요.',
    '- 고쳐 쓴 글은 원문과 같은 말투로 1~3문장, 원문보다 지나치게 길게 쓰지 마세요. 없는 사실을 지어내지 마세요.',
    '- 도구나 명령어를 쓰지 말고, 아래 JSON 한 개만 답하세요.',
    '{"questions": [{"q": "질문", "options": ["답 예시"]}], "topic": "고쳐 쓴 글"}',
    '\n' + f.wrap('원문', text),
    answered.length ? '\n' + f.wrap('사용자의 답', answered.map((a) => `- ${a.q} → ${a.a}`).join('\n')) : '',
  ].join('\n');
  // Claude는 빠른 Haiku로 다듬는다 (제목 요약과 같은 방식)
  const use = agentId === 'claude' ? 'haiku' : str(model, 200);
  let raw;
  try {
    raw = await runAgent(agentId, use, prompt, { signal: AbortSignal.timeout(90_000) });
  } catch (err) {
    throw new Error(err?.aborted ? 'AI 답이 늦어 주제 다듬기를 멈췄습니다. 다시 해 보세요.' : err?.message ?? String(err));
  }
  const data = extractJson(String(raw ?? ''));
  const refined = str(data?.topic, 2000);
  if (!refined) throw new Error('AI가 다듬은 주제를 돌려주지 않았습니다. 다시 해 보세요.');
  const questions = answered.length
    ? []
    : (Array.isArray(data?.questions) ? data.questions : [])
        .map((q) => ({ q: str(q?.q, 200), options: (Array.isArray(q?.options) ? q.options : []).map((o) => str(o, 60)).filter(Boolean).slice(0, 4) }))
        .filter((q) => q.q)
        .slice(0, 2);
  return { questions, topic: refined };
}
