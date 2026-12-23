// 함께 발굴하기에 앉힐 AI 고르기: 발굴 화면과 홈이 함께 쓴다
import type { Agent, Seat } from './api';

export const MAX_SEATS = 3;
const PICK_KEY = 'grusoop.ideation.agents';

function readPicks(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(PICK_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function savePicks(ids: string[]) {
  try {
    localStorage.setItem(PICK_KEY, JSON.stringify(ids));
  } catch {
    // 저장이 막혀 있으면 이번 화면에서만 유지한다
  }
}

// 처음 고를 AI: 지난번에 고른 것, 없으면 연결된 AI 앞에서부터
export function defaultPicks(usable: Agent[]): string[] {
  const remembered = readPicks().filter((id) => usable.some((a) => a.id === id));
  return (remembered.length ? remembered : usable.map((a) => a.id)).slice(0, MAX_SEATS);
}

// 고른 AI로 자리를 만든다. 한 AI만 골랐으면 그 AI가 두 사람 몫으로 이야기한다.
export function toSeats(ids: string[], usable: Agent[]): Seat[] {
  const agents = ids.map((id) => usable.find((a) => a.id === id)).filter((a): a is Agent => Boolean(a));
  const list = agents.length === 1 ? [agents[0], agents[0]] : agents;
  return list.map((a) => ({ agentId: a.id, model: '', label: a.name, persona: null, role: null }));
}
