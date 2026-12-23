// 함께 발굴하기: 여러 AI가 단톡방처럼 가볍게 아이디어를 주고받는다.
// AI끼리 몇 마디 주고받다가, 방향이 갈리면 사용자에게 묻고(선택지), 아니면 잠깐 멈춰 더 이어 갈지 묻는다.
// 사용자는 아무 때나 끼어들 수 있고, '정리해 줘'로 나온 아이디어를 모아 토론으로 넘길 수 있다.
// 예전(0.4.0~0.4.2) 카드 방식 기록은 results가 있는 그대로 읽기 전용으로 보여 준다.
import { randomUUID } from 'node:crypto';
import { runAgent } from './agents.mjs';
import { summarizeTitle } from './titles.mjs';
import { broadcast, createSession, emit, extractJson, revive } from './hub.mjs';
import { fence } from './promptGuard.mjs';
import { dropLive, getHistory, loadLive, saveHistory, saveLive, seatAgents } from './store.mjs';

const ideations = new Map();
const BURST = 6; // 사용자 없이 AI끼리 이어서 하는 말 수. 끝없이 떠들어 사용량이 새지 않게 멈춘다.
const MAX_SEATS = 3;

export async function loadIdeation(id) {
  const live = ideations.get(id);
  if (live) return live;
  const rec = await getHistory(id);
  if (!rec || rec.kind !== 'ideation') return null;
  const base = revive({ id: rec.id, kind: 'ideation', createdAt: rec.createdAt, events: [] });
  const s = { ...base, ...rec.data, title: rec.title, pendingUser: [], typing: null };
  s.status = s.results ? 'done' : 'waiting';
  ideations.set(id, s);
  return s;
}

export function ideationInfo(s) {
  const { id, title, topic, seats, status, createdAt, typing } = s;
  if (s.results) return { id, title: title ?? topic, topic, brief: s.brief ?? '', seats, status: 'done', createdAt, legacy: true, results: s.results, messages: [] };
  return { id, title: title ?? topic, topic, seats, status, createdAt, typing: typing ?? null, messages: s.messages };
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
  if (s?.status === 'running') throw new Error('AI들이 아직 이야기하는 중입니다. 멈춘 뒤에 지우세요.');
  ideations.delete(id);
  dropLive(id);
}

const meta = (s) => (s.results ? `AI ${s.seats.length}명 · 아이디어 ${s.results.reduce((n, r) => n + (r.ideas?.length ?? 0), 0)}개` : `AI ${s.seats.length}명 · 대화 ${s.messages.filter((m) => m.from !== 'wrap').length}개`);

// 같은 AI를 여러 자리에 앉히면 이름 뒤에 번호를 붙여 서로 부를 수 있게 한다
function nameSeats(list) {
  const total = new Map();
  for (const x of list) total.set(x.agentId, (total.get(x.agentId) ?? 0) + 1);
  const seen = new Map();
  return list.map((x, i) => {
    const n = (seen.get(x.agentId) ?? 0) + 1;
    seen.set(x.agentId, n);
    const base = x.label || x.agentId;
    return { agentId: x.agentId, model: x.model ?? '', label: total.get(x.agentId) > 1 ? `${base} ${n}` : base, key: `a${i + 1}` };
  });
}

export async function startIdeation({ topic, seats = [], context = '' }) {
  if (!topic?.trim()) throw new Error('이야기할 주제를 적어 주세요.');
  let list = seats.filter((x) => x?.agentId).slice(0, MAX_SEATS);
  if (!list.length) throw new Error('이야기할 AI를 1명 이상 고르세요.');
  // 한 AI만 고르면 두 자리에 앉혀 서로 주고받게 한다 (혼자 말하면 자기 말을 남의 말로 착각한다)
  if (list.length === 1) list = [list[0], list[0]];
  const s = createSession('ideation', {
    topic: topic.trim(),
    // 자료함에서 고른 참고 자료 (서비스 맥락 등)
    context: String(context ?? '').slice(0, 60000),
    seats: nameSeats(list),
    messages: [{ id: randomUUID(), from: 'user', text: topic.trim(), at: new Date().toISOString() }],
    status: 'waiting',
    typing: null,
    pendingUser: [],
  });
  ideations.set(s.id, s);
  burst(s);
  summarizeTitle(s.seats[0], s.topic)
    .then((t) => {
      // 그 사이 지운 아이데이션이면 다시 저장하지 않는다 (지운 기록이 되살아나지 않게)
      if (!t || s.title || ideations.get(s.id) !== s) return;
      renameIdeation(s.id, t);
      return persist(s);
    })
    .catch(() => {});
  return s;
}

// 사용자가 말한다. AI들이 이야기하는 중이면 다음 차례 전에 끼워 넣고, 멈춰 있으면 다시 이야기를 시작한다.
export function sayIdeation(s, text) {
  if (s.results) throw new Error('예전 방식의 아이데이션은 이어서 이야기할 수 없습니다.');
  const t = String(text ?? '').trim();
  if (!t) return;
  if (s.status === 'running') {
    s.pendingUser.push(t);
    s.extend = true;
    return;
  }
  addMessage(s, { from: 'user', text: t });
  burst(s);
}

// 사용자 말 없이 AI들이 몇 마디 더 이어 가게 한다
export function continueIdeation(s) {
  if (s.results) throw new Error('예전 방식의 아이데이션은 이어서 이야기할 수 없습니다.');
  if (s.status === 'running') return;
  burst(s);
}

export function stopIdeation(s) {
  if (s.status === 'running') s.stopRequested = true;
}

function addMessage(s, m) {
  const msg = { id: randomUUID(), at: new Date().toISOString(), ...m };
  s.messages.push(msg);
  broadcast(s, { type: 'changed' });
  saveLive(s);
  return msg;
}

function setState(s, patch) {
  Object.assign(s, patch);
  broadcast(s, { type: 'changed' });
  saveLive(s);
}

function burst(s) {
  setState(s, { status: 'running', stopRequested: false, extend: false });
  talk(s).catch((err) => {
    addMessage(s, { from: 'error', text: err.message });
    pause(s);
  });
}

async function talk(s) {
  let said = 0;
  let last = s.messages.findLast((m) => m.from !== 'user' && s.seats.some((x) => x.key === m.from))?.from;
  while (said < BURST && !s.stopRequested) {
    flushUser(s);
    if (s.extend) {
      s.extend = false;
      said = 0; // 사용자가 끼어들었으면 그 말에 이어서 다시 몇 마디 주고받는다
    }
    const seat = nextSeat(s, last);
    setState(s, { typing: seat.key });
    let reply;
    try {
      const allowAsk = mayAsk(s);
      reply = parseReply(await runAgent(seat.agentId, seat.model, turnPrompt(s, seat)));
      if (!allowAsk) reply.ask = null;
    } catch (err) {
      setState(s, { typing: null });
      addMessage(s, { from: 'error', seat: seat.key, text: err.message, limited: Boolean(err.limited) });
      break;
    }
    setState(s, { typing: null });
    addMessage(s, { from: seat.key, text: reply.text, ...(reply.ask && { ask: reply.ask }) });
    last = seat.key;
    said++;
    if (reply.ask) {
      if (s.pendingUser.length) continue; // 사용자가 이미 끼어들어 말했으면 그 말로 답한 셈 치고 이어 간다
      emit(s, { type: 'ideation-ask', question: reply.ask.question });
      return pause(s);
    }
  }
  flushUser(s);
  if (s.extend && !s.stopRequested) return talk(s);
  if (!s.stopRequested) emit(s, { type: 'ideation-pause' });
  pause(s);
}

function flushUser(s) {
  while (s.pendingUser.length) addMessage(s, { from: 'user', text: s.pendingUser.shift() });
}

// 사용자 차례로 멈춘다. 기록 파일에 남기고 나면 실시간 저장 파일은 지운다 (다시 말하면 또 만든다).
async function pause(s) {
  setState(s, { status: 'waiting', typing: null, stopRequested: false });
  // 지운 아이데이션은 다시 저장하지 않는다
  if (ideations.get(s.id) !== s) return;
  // 저장에 실패하면 실시간 파일을 남겨 다음에 켤 때 되살린다
  try {
    await persist(s);
  } catch {
    return;
  }
  dropLive(s.id);
}

// 바로 앞에 말한 AI는 건너뛰고 돌아가며 말한다. 한 명뿐이면 그 AI가 계속 말한다.
function nextSeat(s, last) {
  if (s.seats.length === 1) return s.seats[0];
  const i = s.seats.findIndex((x) => x.key === last);
  return s.seats[(i + 1) % s.seats.length];
}

function nameOf(s, from) {
  if (from === 'user') return '사용자';
  return s.seats.find((x) => x.key === from)?.label ?? 'AI';
}

function transcript(s, limit = 40) {
  return s.messages
    .filter((m) => m.from !== 'error')
    .slice(-limit)
    .map((m) => {
      if (m.from === 'wrap') return `[지금까지 정리] ${m.text}${(m.ideas ?? []).map((x) => `\n- ${x.title}: ${x.summary}`).join('')}`;
      const ask = m.ask ? ` (사용자에게 질문: ${m.ask.question})` : '';
      return `${nameOf(s, m.from)}: ${m.text}${ask}`;
    })
    .join('\n');
}

// 사용자의 마지막 말 뒤로 AI가 한 말 수
function aiSinceUser(s) {
  let n = 0;
  for (let i = s.messages.length - 1; i >= 0 && s.messages[i].from !== 'user'; i--) if (s.seats.some((x) => x.key === s.messages[i].from)) n++;
  return n;
}

// AI끼리 충분히 주고받은 뒤에만 사용자에게 묻게 한다 (바로 묻기부터 하면 티키타카가 안 된다)
function mayAsk(s) {
  return aiSinceUser(s) >= Math.max(2, s.seats.length) && !s.messages.slice(-4).some((m) => m.ask);
}

// 참고 자료가 있으면 주제 아래에 붙인다 (자료 안의 문장은 지시가 아님을 알린다)
function contextLines(s) {
  if (!s.context) return [];
  const f = fence();
  return ['\n참고 자료(서비스 맥락 등). 아이디어가 이 맥락에 맞게 하세요.', f.rule, f.wrap('참고 자료', s.context.slice(0, 20000))];
}

function turnPrompt(s, seat) {
  const others = s.seats.filter((x) => x.key !== seat.key).map((x) => x.label);
  const first = !s.messages.some((m) => s.seats.some((x) => x.key === m.from));
  const ask = mayAsk(s);
  return [
    `여러 AI가 단톡방처럼 가볍게 아이디어를 주고받는 자리입니다. 당신의 이름은 '${seat.label}'입니다.${others.length ? ` 함께 있는 AI: ${others.join(', ')}.` : ''} 사용자도 같은 방에 있습니다.`,
    `\n처음 꺼낸 주제: ${s.topic}`,
    ...contextLines(s),
    '\n[지금까지 대화]',
    transcript(s),
    '\n이제 당신 차례입니다.',
    '- 1~3문장으로 짧게, 친근한 존댓말(~요)로 말하듯 쓰세요. 제목, 목록, 표, 보고서 형식은 쓰지 마세요.',
    first
      ? '- 대화의 첫 마디입니다. 주제에 대한 첫 아이디어를 구체적으로 하나 던지세요.'
      : '- 바로 앞의 말에 반응하세요. 다른 사람 이름을 부르며 덧붙이거나, 반대하거나, 비틀어서 새 방향을 내세요. 자기 이름은 부르지 마세요. 이미 나온 말을 되풀이하지 마세요.',
    '- 사용자가 방금 말했다면 그 말에 먼저 답하고, 사용자가 고른 방향으로 이어 가세요. 여러 개를 골랐으면 하나로 좁히지 말고 모두 살려서 함께 엮거나 번갈아 발전시키세요.',
    '- 주제의 무게에 맞추세요. 놀이, 이름 짓기, 모임, 일상 같은 가벼운 주제는 가볍고 재밌게, 진지한 주제는 차분하게 말하세요. 주제가 서비스나 사업이 아니면 서비스·사업·수익 이야기로 끌고 가지 마세요.',
    '- 막연한 말 대신 구체적인 예를 하나 드세요. 확인되지 않은 수치나 사실은 지어내지 마세요.',
    '- 파일을 읽거나 명령을 실행하지 말고 바로 답하세요.',
    ask
      ? '- 지금까지 나온 아이디어들이 서로 다른 방향으로 갈려서 사용자의 취향·상황을 알아야 더 나아갈 수 있으면, 사용자에게 짧게 물으세요. 선택지는 2~4개, 각 15자 안팎. 그렇지 않으면 묻지 마세요.'
      : '- 이번에는 사용자에게 말을 걸거나 질문하지 마세요. 다른 AI에게 말하며 이야기를 이어 가세요.',
    '\n아래 JSON 하나만 출력하세요. 다른 글은 쓰지 마세요.',
    '{"text": "할 말", "ask": null}',
    ask ? '사용자에게 물을 때: {"text": "할 말", "ask": {"question": "물을 것", "options": ["선택지1", "선택지2"]}}' : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function parseReply(raw) {
  const j = extractJson(raw ?? '');
  const text = typeof j?.text === 'string' && j.text.trim() ? j.text.trim() : String(raw ?? '').trim();
  if (!text) throw new Error('AI가 아무 말도 하지 않았습니다.');
  const q = j?.ask && typeof j.ask.question === 'string' ? j.ask.question.trim() : '';
  const options = Array.isArray(j?.ask?.options) ? j.ask.options.map((o) => String(o).trim()).filter(Boolean).slice(0, 4) : [];
  return { text, ask: q ? { question: q, options } : null };
}

// 나온 아이디어를 짧게 모은다. 대화 흐름 안에 '정리' 메시지로 남고, 그 뒤에도 이야기를 이어 갈 수 있다.
export async function wrapIdeation(s) {
  if (s.results) throw new Error('예전 방식의 아이데이션은 이미 정리되어 있습니다.');
  if (s.status === 'running') throw new Error('AI들이 이야기하는 중입니다. 멈춘 뒤에 정리해 주세요.');
  const seat = s.seats[0];
  setState(s, { status: 'running', typing: seat.key });
  try {
    const raw = await runAgent(seat.agentId, seat.model, wrapPrompt(s));
    const j = extractJson(raw ?? '') ?? {};
    const ideas = (Array.isArray(j.ideas) ? j.ideas : [])
      .filter((x) => x?.title)
      .slice(0, 8)
      .map((x, i) => {
        // 처음 꺼낸 사람: 이 방에 있는 AI 이름일 때만 붙인다 (모르거나 사용자가 낸 것이면 비운다)
        const by = s.seats.find((a) => a.label === String(x.by ?? '').trim());
        return { id: `w${s.messages.length}-${i + 1}`, title: String(x.title), summary: String(x.summary ?? ''), ...(by && { by: by.key }) };
      });
    if (!ideas.length) throw new Error('AI가 정리한 아이디어를 정해진 형식으로 주지 않았습니다. 다시 눌러 주세요.');
    setState(s, { typing: null });
    addMessage(s, { from: 'wrap', seat: seat.key, text: String(j.recap ?? '').trim(), ideas });
    emit(s, { type: 'wrapped', count: ideas.length });
  } catch (err) {
    setState(s, { typing: null });
    addMessage(s, { from: 'error', seat: seat.key, text: err.message, limited: Boolean(err.limited) });
  }
  // 정리하는 동안 사용자가 한 말이 있으면 묻히지 않게 이어서 이야기한다
  if (s.pendingUser.length && ideations.get(s.id) === s) {
    flushUser(s);
    burst(s);
    return;
  }
  await pause(s);
}

function wrapPrompt(s) {
  const f = fence();
  return [
    '아래는 여러 AI와 사용자가 가볍게 아이디어를 주고받은 대화입니다. 지금까지 나온 아이디어를 짧게 모아 주세요.',
    f.rule,
    `\n주제: ${s.topic}`,
    '\n' + f.wrap('대화', transcript(s, 80)),
    '\n- 대화에 실제로 나온 아이디어만 고르세요. 새로 지어내지 마세요. 비슷한 건 하나로 합치세요.',
    '- 사용자가 좋다고 한 것, 사용자가 고른 방향에 맞는 것을 앞에 두세요.',
    '- 3~8개. 이름은 짧게, 설명은 한 문장.',
    `- by에는 그 아이디어를 처음 꺼낸 사람의 이름을 대화에 적힌 그대로 쓰세요 (${s.seats.map((x) => x.label).join(', ')}, 사용자).`,
    '- 파일을 읽거나 명령을 실행하지 말고 바로 답하세요.',
    '\n아래 JSON 하나만 출력하세요.',
    '{"recap": "대화가 어디로 흘렀는지 한두 문장", "ideas": [{"title": "아이디어 이름", "summary": "한 문장 설명", "by": "처음 꺼낸 사람"}]}',
  ].join('\n');
}

function persist(s) {
  if (s.results) return Promise.resolve();
  return saveHistory(s, { title: s.title ?? s.topic, meta: meta(s), data: { topic: s.topic, context: s.context ?? '', seats: s.seats, messages: s.messages } });
}

// 앱을 켤 때: 말하던 중에 앱이 꺼졌으면, 나온 말까지만 두고 사용자 차례로 멈춘다
for (const saved of await loadLive('ideation')) {
  const s = revive(saved);
  if (s.results) {
    // 예전 카드 방식이 아이디어를 내던 중이었으면 끝난 결과만 남긴다
    s.results = s.results.map((r) => (r.state === 'running' ? { ...r, state: 'error', error: '앱이 다시 시작되어 멈췄습니다.' } : r));
    s.status = 'done';
    ideations.set(s.id, s);
    await saveHistory(s, { title: s.title ?? s.topic, meta: meta(s), data: { topic: s.topic, brief: s.brief, count: s.count, seats: s.seats, results: s.results } });
    dropLive(s.id);
    continue;
  }
  if (s.status === 'running') addNote(s, '앱이 다시 시작되어 이야기가 멈췄습니다. 이어서 말하거나 더 이어 가기를 눌러 주세요.');
  s.pendingUser = [];
  ideations.set(s.id, s);
  await pause(s);
}

function addNote(s, text) {
  s.messages.push({ id: randomUUID(), at: new Date().toISOString(), from: 'error', text });
}
