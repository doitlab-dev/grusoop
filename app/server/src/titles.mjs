// 기록 제목 요약: 긴 첫 메시지·토론 주제를 기록 목록에 보일 짧은 제목으로 줄인다.
// 시작한 AI가 짓되, Claude는 가장 가벼운 Haiku로 짓는다. 실패하면 원래 제목(앞부분)을 그대로 둔다.
import { runAgent } from './agents.mjs';
import { fence } from './promptGuard.mjs';

const MAX = 30;

export function needsTitle(text) {
  return String(text ?? '').trim().length > 22;
}

export async function summarizeTitle(seat, text) {
  if (!seat?.agentId || !needsTitle(text)) return null;
  const model = seat.agentId === 'claude' ? 'haiku' : seat.model;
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
    const raw = await runAgent(seat.agentId, model, prompt);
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
