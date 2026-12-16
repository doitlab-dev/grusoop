// 기록 제목 요약: 긴 첫 메시지·토론 주제를 기록 목록에 보일 짧은 제목으로 줄인다.
// 시작한 AI가 짓되, Claude는 가장 가벼운 Haiku로 짓는다. 그 AI가 못 지으면(오류·빈 답) 설치된 Claude·Codex로 한 번 더 짓고,
// 그래도 안 되면 원래 제목(앞부분)을 그대로 둔다.
import { detectAgents, runAgent } from './agents.mjs';
import { fence } from './promptGuard.mjs';

const MAX = 30;

// 짧은 문장도 프롬프트 그대로 제목이 되지 않게 줄인다 (예: "성수역 점심 추천해줘" → "성수역 점심 추천")
export function needsTitle(text) {
  return String(text ?? '').trim().length > 8;
}

// 제목을 지어 줄 다른 AI (가볍고 빠른 순)
const FALLBACK = ['claude', 'codex'];

export async function summarizeTitle(seat, text) {
  if (!seat?.agentId || !needsTitle(text)) return null;
  const first = await titleWith(seat.agentId, seat.model, text);
  if (first) return first;
  const ready = await detectAgents()
    .then((list) => new Set(list.filter((a) => a.installed && a.runnable && a.status !== 'error').map((a) => a.id)))
    .catch(() => new Set());
  for (const id of FALLBACK) {
    if (id === seat.agentId || !ready.has(id)) continue;
    const t = await titleWith(id, null, text);
    if (t) return t;
  }
  return null;
}

async function titleWith(agentId, seatModel, text) {
  const model = agentId === 'claude' ? 'haiku' : seatModel ?? undefined;
  const f = fence();
  const prompt = [
    '아래 내용을 기록 목록에 보여 줄 짧은 제목으로 줄이세요.',
    f.rule,
    '- 한국어로, 공백 포함 20자 안팎, 명사형으로 끝내세요. 예: "구독 요금제 도입 검토", "환불 정책 초안 작성"',
    '- 제목 한 줄만 쓰세요. 따옴표, 마침표, 머리말, 설명은 쓰지 마세요.',
    '- 도구나 명령어를 쓰지 말고 아래 글만 보고 답하세요.',
    '\n' + f.wrap('내용', String(text).slice(0, 4000)),
  ].join('\n');
  try {
    const raw = await runAgent(agentId, model, prompt);
    const line = String(raw ?? '')
      .split('\n')
      .map((l) => l.trim())
      .find(Boolean);
    const title = line?.replace(/^(제목\s*[:：]\s*)/, '').replace(/^["'“”‘’「」『』]+|["'“”‘’「」『』.。]+$/g, '').trim();
    return title && title.length <= MAX * 2 ? title.slice(0, MAX) : null;
  } catch {
    return null;
  }
}
