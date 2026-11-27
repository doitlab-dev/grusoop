// AI 아이데이션: 주제·목표·제약을 주면 여러 AI가 서로의 답을 보지 않고 각자 아이디어를 낸다.
// 사용자는 아이디어 카드를 골라 기존 AI 토론으로 넘긴다. 발굴은 다양성, 토론은 검증·수렴에 집중한다.
import { runAgent } from './agents.mjs';
import { summarizeTitle } from './titles.mjs';
import { createSession, emit, extractJson, revive } from './hub.mjs';
import { dropLive, getHistory, loadLive, saveHistory, seatAgents, seatGuide } from './store.mjs';

const ideations = new Map();
const COUNTS = [3, 5, 10];

// 아이디어를 내던 중에 앱이 꺼졌으면, 끝난 AI 결과만 남기고 나머지는 실패로 둔다
for (const saved of await loadLive('ideation')) {
  const s = revive(saved);
  s.results = s.results.map((r) => (r.state === 'running' ? { ...r, state: 'error', error: '앱이 다시 시작되어 멈췄습니다. 다시 발굴해 주세요.' } : r));
  s.status = 'done';
  ideations.set(s.id, s);
  await persist(s);
}

export async function loadIdeation(id) {
  const live = ideations.get(id);
  if (live) return live;
  const rec = await getHistory(id);
  if (!rec || rec.kind !== 'ideation') return null;
  const s = { ...revive({ id: rec.id, kind: 'ideation', createdAt: rec.createdAt, events: [] }), ...rec.data, title: rec.title, status: 'done' };
  ideations.set(id, s);
  return s;
}

export function ideationInfo(s) {
  const { id, title, topic, brief, count, seats, results, status, createdAt } = s;
  return { id, title: title ?? topic, topic, brief, count, seats, results, status, createdAt };
}

export function runningIdeations() {
  return [...ideations.values()]
    .filter((s) => s.status === 'running')
    .map((s) => ({ id: s.id, kind: 'ideation', createdAt: s.createdAt, title: s.title ?? s.topic, meta: meta(s), agents: seatAgents({ seats: s.seats }), running: true }));
}

export function busyIdeations() {
  return [...ideations.values()].filter((s) => s.status === 'running').map((s) => ({ id: s.id, title: s.title ?? s.topic }));
}

export function renameIdeation(id, title) {
  const s = ideations.get(id);
  if (!s) return false;
  s.title = title;
  emit(s, { type: 'renamed', title });
  return true;
}

export function forgetIdeation(id) {
  const s = ideations.get(id);
  if (s?.status === 'running') throw new Error('AI가 아직 아이디어를 내는 중입니다. 끝난 뒤에 지우세요.');
  ideations.delete(id);
}

const meta = (s) => `AI ${s.seats.length}명 · 아이디어 ${s.results.reduce((n, r) => n + (r.ideas?.length ?? 0), 0)}개`;

// brief: 목표, 타깃, 예산, 개발 환경 같은 조건 (자유 글)
export async function startIdeation({ topic, brief = '', seats = [], count = 5 }) {
  if (!topic?.trim()) throw new Error('아이디어를 낼 주제를 입력하세요.');
  const list = seats.filter((x) => x?.agentId).slice(0, 6);
  if (!list.length) throw new Error('아이디어를 낼 AI를 1명 이상 고르세요.');
  const n = COUNTS.includes(Number(count)) ? Number(count) : 5;
  const session = createSession('ideation', {
    topic: topic.trim(),
    brief: String(brief ?? '').trim(),
    count: n,
    seats: list.map((x, i) => ({ ...x, key: `a${i + 1}` })),
    status: 'running',
  });
  session.results = session.seats.map((x) => ({ seat: x.key, state: 'running', ideas: [] }));
  ideations.set(session.id, session);
  emit(session, { type: 'started' });
  run(session);
  summarizeTitle(session.seats[0], session.topic).then((t) => {
    if (!t || session.title) return;
    renameIdeation(session.id, t);
    // 아이디어가 먼저 끝나 이미 저장했으면 기록 제목도 바꾼다
    if (session.status === 'done') persist(session);
  });
  return session;
}

function ideaPrompt(s, seat) {
  return [
    '당신은 기획 아이디어를 내는 참여자입니다. 아직 아이디어가 정해지지 않은 단계에서, 아래 주제로 서로 다른 방향의 아이디어를 제안하세요.',
    seatGuide(seat),
    `\n주제: ${s.topic}`,
    s.brief ? `조건(목표·타깃·예산·제약 등): ${s.brief}` : '',
    `\n아이디어를 정확히 ${s.count}개 내세요. 서로 겹치지 않게, 뻔한 것과 과감한 것을 섞으세요.`,
    '시장 규모나 사용자 수치처럼 확인되지 않은 사실은 지어내지 말고, 가설이면 가설이라고 쓰세요.',
    '\n아래 형식의 JSON 배열 하나만 출력하세요. 다른 문장은 쓰지 마세요.',
    '[{"title": "아이디어 이름 (20자 안팎)", "summary": "무엇을 누구에게 어떻게 하는지 1~2문장", "why": "왜 해 볼 만한지, 핵심 가설 1문장"}]',
  ]
    .filter(Boolean)
    .join('\n');
}

function run(s) {
  Promise.all(
    s.seats.map(async (seat, i) => {
      try {
        const raw = await runAgent(seat.agentId, seat.model, ideaPrompt(s, seat));
        const ideas = (extractJson(raw, '[') ?? [])
          .filter((x) => x?.title)
          .slice(0, s.count)
          .map((x, j) => ({ id: `${seat.key}-${j + 1}`, title: String(x.title), summary: String(x.summary ?? ''), why: String(x.why ?? '') }));
        s.results[i] = ideas.length ? { seat: seat.key, state: 'done', ideas } : { seat: seat.key, state: 'error', ideas: [], error: 'AI가 정해진 형식으로 답하지 않았습니다.' };
      } catch (err) {
        s.results[i] = { seat: seat.key, state: 'error', ideas: [], error: err.message, limited: Boolean(err.limited) };
      }
      emit(s, { type: 'result', index: i, result: s.results[i] });
    }),
  ).then(async () => {
    s.status = 'done';
    await persist(s);
    emit(s, { type: 'ideas-done', count: s.results.reduce((n, r) => n + r.ideas.length, 0) });
    dropLive(s.id);
  });
}

function persist(s) {
  return saveHistory(s, { title: s.title ?? s.topic, meta: meta(s), data: { topic: s.topic, brief: s.brief, count: s.count, seats: s.seats, results: s.results } });
}
