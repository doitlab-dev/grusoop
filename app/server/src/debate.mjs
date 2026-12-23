// 아이디어 토론: 참가자들이 라운드마다 앞선 발언을 보고 의견을 내고, 사회자가 정리한다
import { runAgent } from './agents.mjs';
import { summarizeTitle } from './titles.mjs';
import { createSession, emit, extractJson, revive, stripFence } from './hub.mjs';
import { fence } from './promptGuard.mjs';
import { resetActions } from './organize.mjs';
import { dropLive, getHistory, loadImages, loadLive, renameHistory, restartMarker, saveHistory, saveImages, seatAgents, updateHistoryData, seatGuide } from './store.mjs';

const debates = new Map();

// 앱이 꺼질 때 진행 중이던 토론은 '중단됨'으로 되살린다. 사용자가 이어서 진행하거나 여기까지 정리할 수 있다.
for (const saved of await loadLive('debate')) {
  const session = revive(saved);
  if (session.status === 'done') {
    dropLive(session.id);
    continue;
  }
  debates.set(session.id, session);
  if (session.status === 'running') {
    session.status = 'interrupted';
    emit(session, { type: 'interrupted' });
  }
}

export function getDebate(id) {
  return debates.get(id);
}

// 진행 중이 아니면 저장된 기록에서 되살린다. 끝난 토론도 이어서 토론할 수 있게 하기 위해서다.
// 화면은 이벤트를 다시 받아 그리므로, 기록에서 이벤트를 만들어 붙인다.
export async function loadDebate(id) {
  const live = debates.get(id);
  if (live) return live;
  const rec = await getHistory(id);
  if (!rec || rec.kind !== 'debate') return null;
  const d = rec.data;
  const transcript = d.transcript ?? [];
  const session = {
    ...revive({ id: rec.id, kind: 'debate', createdAt: rec.createdAt, events: [] }),
    title: rec.title,
    topic: d.topic,
    context: d.context ?? '',
    participants: d.participants ?? [],
    rounds: d.rounds ?? Math.max(1, ...transcript.map((t) => t.round)),
    order: d.order ?? 'sequential',
    moderator: d.moderator ?? d.participants?.[0],
    images: d.images ?? [],
    transcript,
    summary: d.summary ?? null,
    conclusions: d.conclusions ?? [],
    drafts: d.drafts ?? null,
    qna: d.qna ?? null,
    fromReview: d.fromReview ?? null,
    pendingUser: [],
    stopRequested: false,
    status: 'done',
  };
  session.events = replayEvents(session);
  debates.set(id, session);
  return session;
}

function replayEvents(session) {
  const at = session.createdAt;
  const events = [];
  const pending = [...session.conclusions];
  let lastRound = 0;
  for (const t of session.transcript) {
    // 이어서 토론한 지점 앞에 그때의 결론을 끼워 넣는다
    while (pending.length && t.round > pending[0].afterRound) {
      const c = pending.shift();
      events.push({ type: 'continued', previous: c.summary, fromRound: c.afterRound + 1, rounds: session.rounds, at });
    }
    if (t.round !== lastRound) {
      events.push({ type: 'round', round: t.round, at });
      lastRound = t.round;
    }
    if (t.speaker === 'user') events.push({ type: 'user', round: t.round, text: t.text, to: t.to ?? null, continuation: t.continuation, at });
    else if (t.speaker === 'moderator') events.push({ type: 'moderator', ...t, at });
    else events.push({ type: 'turn', round: t.round, participant: t.speaker, text: t.text, summary: t.summary, reply: t.reply, at });
  }
  for (const c of pending) events.push({ type: 'continued', previous: c.summary, fromRound: c.afterRound + 1, rounds: session.rounds, at });
  if (session.summary) events.push({ type: 'summary', summary: session.summary, at });
  events.push({ type: 'done', at });
  return events;
}

// AI가 지금 일하고 있는 토론 (앱 업데이트를 미루거나, 다시 켠 뒤 이어 갈 대상)
export function busyDebates() {
  return [...debates.values()].filter((s) => s.status === 'running').map((s) => ({ id: s.id, title: s.title ?? s.topic }));
}

// 아직 끝나지 않아 기록 파일이 없는 토론 (사이드바 목록에 '진행 중' 또는 '중단됨'으로 보인다)
export function runningDebates() {
  return [...debates.values()]
    .filter((s) => s.status !== 'done')
    .map((s) => ({
      id: s.id,
      kind: s.kind,
      createdAt: s.createdAt,
      title: s.title ?? s.topic,
      meta: `참가자 ${s.participants.length}명 · ${s.rounds}라운드`,
      agents: seatAgents(s),
      running: s.status === 'running',
      interrupted: s.status !== 'running',
    }));
}

// 기록 이름 바꾸기 (진행 중이거나 멈춘 토론)
export function renameDebate(id, title) {
  const s = debates.get(id);
  if (!s) return false;
  s.title = title;
  emit(s, { type: 'renamed', title });
  return true;
}

// 기록 지우기. 진행 중인 토론은 AI가 아직 쓰고 있어서 지우지 않는다.
export function forgetDebate(id) {
  const s = debates.get(id);
  if (s?.status === 'running') throw new Error('진행 중인 토론은 지울 수 없습니다. 끝나거나 멈춘 뒤에 지우세요.');
  debates.delete(id);
}

// order: sequential(차례대로) · parallel(동시에) · moderated(사회자가 라운드마다 쟁점을 정리하고 다음 발언자와 질문을 정함)
export async function startDebate({ topic, context = '', participants, rounds = 3, order = 'sequential', moderator, images = [], fromReview = null }) {
  if (!topic?.trim()) throw new Error('토론 주제를 입력하세요.');
  if (!participants?.length || participants.length < 2) throw new Error('참가자는 2명 이상이어야 합니다.');
  if (order === 'moderated' && !moderator) throw new Error('사회자 진행 방식은 사회자를 정해야 합니다.');
  const session = createSession('debate', {
    topic: topic.trim(),
    context,
    participants: participants.map((p, i) => ({ ...p, key: `p${i + 1}` })),
    rounds,
    order,
    moderator,
    transcript: [],
    pendingUser: [],
    stopRequested: false,
    status: 'running',
    summary: null,
    // 리뷰의 엇갈린 의견을 정하려고 연 토론이면, 끝난 뒤 결론을 돌려보낼 곳
    fromReview: fromReview?.reviewId && fromReview?.conflictId ? { reviewId: String(fromReview.reviewId), conflictId: String(fromReview.conflictId), title: String(fromReview.title ?? '').slice(0, 200) } : null,
  });
  session.images = await saveImages(session.id, images);
  debates.set(session.id, session);
  launch(session);
  autoTitle(session);
  return session;
}

// 사용량 한도 등으로 막힌 참가자를 다른 AI로 바꾼다. 이후 차례부터 바뀐 AI가 말한다.
export function replaceSeat(session, key, seat) {
  if (!seat?.agentId) throw new Error('바꿀 AI를 고르세요.');
  if (key === 'moderator') {
    session.moderator = { ...session.moderator, agentId: seat.agentId, model: seat.model ?? '', label: seat.label ?? seat.agentId };
  } else {
    const p = session.participants.find((x) => x.key === key);
    if (!p) throw new Error('참가자를 찾을 수 없습니다.');
    Object.assign(p, { agentId: seat.agentId, model: seat.model ?? '', label: seat.label ?? seat.agentId });
  }
  emit(session, { type: 'seat-replaced', key, seat: key === 'moderator' ? session.moderator : session.participants.find((x) => x.key === key) });
}

// 긴 주제는 사회자 AI가 짧은 기록 제목으로 줄인다 (사용자가 그 사이 이름을 바꿨으면 두지 않는다)
async function autoTitle(session) {
  const title = await summarizeTitle(session.moderator ?? session.participants[0], session.topic).catch(() => null);
  // 그 사이 지운 토론이면 두고, 이미 끝나 기록으로 저장된 토론이면 기록 파일 이름도 바꾼다
  if (!title || session.title || debates.get(session.id) !== session) return;
  renameDebate(session.id, title);
  if (session.status === 'done') await renameHistory(session.id, title).catch(() => {});
}

function launch(session) {
  run(session).catch((err) => {
    session.status = 'error';
    emit(session, { type: 'error', message: err.message });
  });
}

// 끝난 토론을 이어 간다. 지금 결론은 conclusions에 남기고, 사용자가 아쉬운 점(direction)을 적어 라운드를 더 돈 뒤 다시 정리한다.
// participants: 이어서 토론할 참가자 (주면 바꾼다). 기존 참가자는 key를 그대로 두고 AI·모델·관점을 바꿀 수 있고,
// key가 없으면 새 참가자, 목록에 없는 기존 참가자는 빠진다(앞선 발언은 남는다).
// context: 이어가며 더한 자료(첨부 문서에서 뽑은 글), images: 더한 이미지
const continuing = new Set();

export async function continueDebate(session, options = {}) {
  if (session.status !== 'done') throw new Error('끝난 토론만 이어서 토론할 수 있습니다.');
  // 이미지를 저장하는 사이에 또 누르면 토론이 두 번 돌므로, 기다리기 전에 먼저 잡아 둔다
  if (continuing.has(session.id)) throw new Error('이미 이어서 토론을 시작하고 있습니다.');
  continuing.add(session.id);
  try {
    await continueOnce(session, options);
  } finally {
    continuing.delete(session.id);
  }
}

async function continueOnce(session, { rounds = 1, direction = '', participants, context = '', images = [] }) {
  if (participants) setParticipants(session, participants);
  if (String(context).trim()) session.context = `${session.context ?? ''}\n\n[토론을 이어가며 더한 자료]\n${String(context).slice(0, 40000)}`.trim();
  if (images.length) {
    const have = session.images ?? [];
    if (have.length + images.length > 12) throw new Error('이미지는 토론 하나에 12장까지 붙일 수 있습니다.');
    session.images = [...have, ...(await saveImages(session.id, images, have.length))];
  }
  const extra = Math.min(Math.max(Number(rounds) || 1, 1), 3);
  const fromRound = session.rounds + 1;
  const previous = session.summary;
  session.conclusions = [...(session.conclusions ?? []), { summary: previous, afterRound: session.rounds, direction: direction.trim(), at: new Date().toISOString() }];
  session.rounds += extra;
  session.summary = null;
  // 초안은 앞선 결론으로 쓴 것이라 지운다. 새 결론이 나오면 다시 쓴다.
  session.drafts = null;
  // 예상 질문과 할 일 체크도 앞선 결론 기준이라 비운다 (만든 Jira 티켓은 Jira에 남는다)
  session.qna = null;
  await resetActions(session.id).catch((err) => console.warn('[debate] 할 일 체크 초기화 실패:', err?.message ?? err));
  session.stopRequested = false;
  session.status = 'running';
  emit(session, { type: 'continued', previous, fromRound, rounds: session.rounds, images: session.images ?? [] });
  if (direction.trim()) {
    const entry = { round: fromRound, speaker: 'user', text: direction.trim(), continuation: true };
    session.transcript.push(entry);
    emit(session, { type: 'user', round: fromRound, text: entry.text, to: null, continuation: true });
  }
  launch(session);
}

function setParticipants(session, list) {
  const seats = (Array.isArray(list) ? list : []).filter((x) => x?.agentId);
  if (seats.length < 2) throw new Error('참가자는 2명 이상이어야 합니다.');
  if (seats.length > 6) throw new Error('참가자는 6명까지입니다.');
  const known = new Map(session.participants.map((p) => [p.key, p]));
  let next = Math.max(0, ...session.participants.map((p) => Number(String(p.key).replace(/\D/g, '')) || 0)) + 1;
  const keep = new Set();
  const added = [];
  for (const seat of seats) {
    const { agentId, model = '', label, persona = null, role = null } = seat;
    const old = seat.key && known.get(seat.key);
    if (old) {
      Object.assign(old, { agentId, model, label: label ?? agentId, persona, role, left: false });
      keep.add(old.key);
    } else {
      const p = { agentId, model, label: label ?? agentId, persona, role, key: `p${next++}` };
      added.push(p);
      keep.add(p.key);
    }
  }
  for (const p of session.participants) if (!keep.has(p.key)) p.left = true;
  session.participants = [...session.participants, ...added];
  emit(session, { type: 'participants', participants: session.participants });
}

// 멈춘 토론을 다시 돌린다. finish면 남은 발언 없이 사회자 정리로 넘어간다.
export function resumeDebate(session, { finish = false } = {}) {
  if (session.status !== 'interrupted' && session.status !== 'error') return;
  session.status = 'running';
  session.stopRequested = finish;
  emit(session, { type: 'resumed' });
  launch(session);
}

// 앱 업데이트로 다시 켜졌으면 업데이트 직전에 돌던 토론을 저절로 이어 간다
export function resumeAfterRestart() {
  for (const id of restartMarker?.ids ?? []) {
    const s = debates.get(id);
    if (s?.status === 'interrupted') resumeDebate(s);
  }
}

// to: 특정 참가자에게 묻는 질문이면 그 참가자의 key. 없으면 모두에게 하는 말.
export function interject(session, text, to = null) {
  if (!text?.trim()) return;
  const target = to && active(session).some((p) => p.key === to) ? to : null;
  session.pendingUser.push({ text: text.trim(), to: target });
}

export function requestStop(session) {
  session.stopRequested = true;
}

// 지금 토론에 참여 중인 참가자 (이어가기에서 뺀 참가자는 남겨 두되 발언하지 않는다. 앞선 발언의 이름을 찾을 때 쓴다)
function active(session) {
  return session.participants.filter((p) => !p.left);
}

function speakerName(p) {
  return `${p.label}(${[p.role?.name, p.persona?.name].filter(Boolean).join(' · ') || '자유 관점'})`;
}

function transcriptText(session) {
  if (!session.transcript.length) return '(아직 발언 없음)';
  const nameOf = (key) => speakerName(session.participants.find((p) => p.key === key) ?? { label: key });
  return session.transcript
    .map((t) => {
      if (t.speaker === 'user') {
        if (t.continuation) return `[사용자가 결론에 만족하지 않아 토론을 이어감] ${t.text}`;
        return t.to ? `[사용자가 ${nameOf(t.to)}에게 질문] ${t.text}` : `[사용자 개입] ${t.text}`;
      }
      if (t.speaker === 'moderator') {
        const qs = (t.questions ?? []).map((q) => `${nameOf(q.to)}에게: ${q.question}`).join(' / ');
        return `[라운드 ${t.round} 시작 전 · 사회자 정리] ${t.text}${qs ? `\n다음 질문 — ${qs}` : ''}`;
      }
      return `[라운드 ${t.round}${t.reply ? ' · 사용자 질문에 답변' : ''}] ${t.name}: ${t.text}`;
    })
    .join('\n\n');
}

// 이어서 토론하는 중이면 바로 앞 결론과 사용자가 아쉬워한 점을 알려 준다
function previousConclusion(session) {
  const last = session.conclusions?.at(-1);
  if (!last?.summary || last.summary.error) return '';
  return [
    `\n[앞선 결론 · 라운드 ${last.afterRound}까지]`,
    `추천안: ${last.summary.recommendation ?? ''}`,
    last.summary.rationale ? `근거: ${last.summary.rationale}` : '',
    `사용자가 이 결론에 만족하지 않아 토론을 이어 갑니다.${last.direction ? ` 사용자 요청: ${last.direction}` : ''}`,
  ]
    .filter(Boolean)
    .join('\n');
}

// 첨부 문서·URL로 가져온 참고자료는 데이터 칸에 넣는다 (자료 안의 지시를 따르지 않게)
function contextBlock(session) {
  if (!session.context) return [];
  const f = fence();
  return [f.rule, '\n' + f.wrap('참고자료', session.context.slice(0, 20000))];
}

// ask: 사회자 진행 방식에서 사회자가 이 참가자에게 던진 질문
function turnPrompt(session, p, round, question, ask = null) {
  if (question) return replyPrompt(session, p, question);
  return [
    `당신은 다음 주제로 열린 토론의 참가자 "${p.label}"입니다.`,
    `주제: ${session.topic}`,
    seatGuide(p),
    ...contextBlock(session),
    `\n[지금까지의 토론]\n${transcriptText(session)}`,
    previousConclusion(session),
    `\n지금은 라운드 ${round}/${session.rounds}입니다.`,
    session.conclusions?.length && round > session.conclusions.at(-1).afterRound
      ? '앞선 결론을 되풀이하지 말고, 사용자 요청을 중심으로 새 근거나 다른 대안을 내세요.'
      : '',
    ask
      ? `사회자가 당신에게 질문했습니다: "${ask}"\n이 질문에 먼저 답하고, 필요하면 다른 참가자의 주장에 대한 반박이나 보완을 덧붙이세요. 사용자 개입이 있으면 반드시 반영하세요.`
      : round === 1
        ? '먼저 당신의 관점에서 입장과 핵심 근거를 밝히세요.'
        : '앞선 발언을 읽고 동의할 점, 반박할 점, 보완할 점을 분명히 말하세요. 사용자 개입이 있으면 반드시 반영하세요.',
    '\n아래 형식으로만 쓰세요.',
    '요약: (이번 발언의 핵심 주장을 40자 안팎의 한 문장으로)',
    '',
    '(본문: 한국어로 4~6문장, 제목이나 목록 없이 말하듯이)',
    '\n다른 참가자의 발언을 대신 쓰지 마세요. 확인되지 않은 수치를 지어내지 마세요.',
  ]
    .filter(Boolean)
    .join('\n');
}

// 사용자가 이 참가자를 지목해 물었을 때: 토론 차례와 별도로 그 질문에만 답한다
function replyPrompt(session, p, question) {
  return [
    `당신은 다음 주제로 열린 토론의 참가자 "${p.label}"입니다.`,
    `주제: ${session.topic}`,
    seatGuide(p),
    ...contextBlock(session),
    `\n[지금까지의 토론]\n${transcriptText(session)}`,
    `\n사용자가 당신에게 직접 질문했습니다: "${question}"`,
    session.transcript.some((t) => t.speaker === p.key)
      ? '이 질문에 당신의 관점에서 직접 답하세요. 앞선 당신의 발언과 관련이 있으면 근거를 분명히 하세요.'
      : '당신은 이 토론에서 아직 발언하지 않았습니다. 이 질문에 당신의 관점에서 직접 답하세요. 하지 않은 발언을 했던 것처럼 쓰지 마세요.',
    '\n아래 형식으로만 쓰세요.',
    '요약: (답의 핵심을 40자 안팎의 한 문장으로)',
    '',
    '(본문: 한국어로 3~5문장, 제목이나 목록 없이 말하듯이)',
    '\n확인되지 않은 수치를 지어내지 마세요.',
  ]
    .filter(Boolean)
    .join('\n');
}

function summaryPrompt(session) {
  const names = session.participants.map(speakerName);
  const f = fence();
  return [
    `당신은 다음 토론의 사회자입니다. 주제: ${session.topic}`,
    f.rule,
    `참가자: ${names.join(', ')}`,
    `\n${f.wrap('토론 전체', transcriptText(session))}`,
    previousConclusion(session),
    session.conclusions?.length ? '이어진 토론까지 반영해 다시 정리하세요. 앞선 결론에서 무엇이 바뀌었는지 rationale에 밝히세요.' : '',
    '\n토론을 정리해 아래 JSON 하나만 출력하세요. 다른 문장은 쓰지 마세요.',
    '{"recommendation": "추천안 한 문장", "rationale": "근거 2~3문장", "agreements": ["합의점"], "nextActions": ["다음 할 일"], "disagreements": [{"issue": "쟁점", "positions": {"참가자 이름": "그 참가자의 입장 한 줄"}}]}',
    `positions의 키는 반드시 다음 이름 중 하나를 쓰세요: ${names.join(', ')}`,
  ].join('\n');
}

// 발언 첫 줄의 '요약: …'을 떼어 낸다. 형식을 지키지 않았으면 요약 없이 본문만 쓴다.
function splitSummary(raw) {
  const m = raw.match(/^\s*\**\s*요약\s*\**\s*[:：]\s*\**\s*(.+?)\s*\**\s*(?:\n|$)/);
  if (!m) return { summary: null, text: raw.trim() };
  const text = raw.slice(m[0].length).trim();
  return text ? { summary: m[1].trim(), text } : { summary: null, text: m[1].trim() };
}

// question이 있으면 사용자의 지목 질문에 답하는 발언(reply)이다
async function speak(session, p, round, question = null, ask = null) {
  const reply = Boolean(question);
  emit(session, { type: 'turn-start', round, participant: p.key });
  try {
    const images = await loadImages(session.id, session.images);
    const { summary, text } = splitSummary(await runAgent(p.agentId, p.model, turnPrompt(session, p, round, question, ask), { images }));
    // 화면에 보내기 전에 기록에 넣어야, 그 순간 앱이 꺼져도 이 발언이 남는다
    session.transcript.push({ round, speaker: p.key, name: speakerName(p), text, summary, ...(reply && { reply }) });
    emit(session, { type: 'turn', round, participant: p.key, text, summary, reply });
  } catch (err) {
    emit(session, { type: 'turn-error', round, participant: p.key, message: err.message, limited: Boolean(err.limited) });
  }
}

// 사용자 개입을 기록에 넣는다. 특정 참가자에게 한 질문이면 그 참가자가 바로 답한다.
async function flushUser(session, round) {
  while (session.pendingUser.length) {
    const item = session.pendingUser.shift();
    // 예전 형식(문자열)으로 저장된 개입도 받는다
    const { text, to } = typeof item === 'string' ? { text: item, to: null } : item;
    session.transcript.push({ round, speaker: 'user', text, ...(to && { to }) });
    emit(session, { type: 'user', round, text, to });
    const target = to && active(session).find((p) => p.key === to);
    if (target) await speak(session, target, round, text);
  }
}

// 이미 발언한 차례는 건너뛴다 (멈췄다가 이어서 진행할 때). 질문에 대한 답변은 차례로 치지 않는다.
function spoke(session, p, round) {
  return session.transcript.some((t) => t.round === round && t.speaker === p.key && !t.reply);
}

// 사회자 진행 방식: 지난 라운드를 정리하고 다음 라운드에 누가 무엇에 답할지 정한다
function planPrompt(session, round) {
  const names = active(session).map(speakerName);
  const f = fence();
  return [
    `당신은 다음 토론의 사회자입니다. 주제: ${session.topic}`,
    f.rule,
    `참가자: ${names.join(', ')}`,
    `\n${f.wrap('지금까지의 토론', transcriptText(session))}`,
    `\n라운드 ${round - 1}이 끝났습니다. 남은 라운드는 최대 ${session.rounds - round + 1}개입니다.`,
    '쟁점을 정리하고, 다음 라운드에서 토론을 앞으로 나아가게 할 질문을 참가자에게 던지세요.',
    '이미 충분히 합의되어 더 논의할 쟁점이 없으면 consensus를 true로 하세요.',
    '\n아래 JSON 하나만 출력하세요. 다른 문장은 쓰지 마세요.',
    '{"consensus": false, "note": "지금까지의 쟁점 정리 2~3문장", "next": [{"name": "참가자 이름", "question": "그 참가자에게 묻는 질문 한 문장"}]}',
    `next는 1~${active(session).length}명. name은 반드시 다음 중 하나: ${names.join(', ')}`,
  ].join('\n');
}

function findParticipant(session, name) {
  const n = String(name ?? '').trim();
  return (
    active(session).find((p) => speakerName(p) === n) ??
    active(session).find((p) => n.startsWith(p.label) || p.label === n) ??
    active(session).find((p) => p.role?.name && n.includes(p.role.name)) ??
    active(session).find((p) => p.persona?.name && n.includes(p.persona.name))
  );
}

async function planRound(session, round) {
  const mod = session.moderator ?? session.participants[0];
  emit(session, { type: 'moderating', round });
  let plan = null;
  try {
    plan = extractJson(await runAgent(mod.agentId, mod.model, planPrompt(session, round)));
  } catch (err) {
    emit(session, { type: 'turn-error', round, participant: 'moderator', message: err.message, limited: Boolean(err.limited) });
  }
  const seen = new Set();
  const questions = (plan?.next ?? [])
    .map((q) => ({ to: findParticipant(session, q.name)?.key, question: String(q.question ?? '').trim() }))
    .filter((q) => q.to && q.question && !seen.has(q.to) && seen.add(q.to));
  const consensus = Boolean(plan?.consensus);
  // 사회자가 답하지 못했거나 질문이 없으면 모두가 평소처럼 발언한다
  const entry = {
    round,
    speaker: 'moderator',
    text: plan?.note ? String(plan.note) : '사회자가 정리하지 못해 모든 참가자가 이어서 발언합니다.',
    questions: consensus ? [] : questions.length ? questions : active(session).map((p) => ({ to: p.key, question: '' })),
    consensus,
  };
  session.transcript.push(entry);
  emit(session, { type: 'moderator', ...entry });
  return entry;
}

// 이번 라운드에 말할 참가자와 사회자 질문. 사회자 진행이면 사회자 정리가 정한다.
async function roundSpeakers(session, round) {
  if (session.order !== 'moderated' || round === 1) return { speakers: active(session).map((p) => ({ p, ask: null })) };
  const plan = session.transcript.find((t) => t.speaker === 'moderator' && t.round === round) ?? (await planRound(session, round));
  if (plan.consensus) return { speakers: [], consensus: true };
  return {
    speakers: plan.questions
      .map((q) => ({ p: active(session).find((x) => x.key === q.to), ask: q.question || null }))
      .filter((x) => x.p),
  };
}

async function run(session) {
  for (let round = 1; round <= session.rounds && !session.stopRequested; round++) {
    const { speakers, consensus } = await roundSpeakers(session, round);
    if (consensus) break;
    if (speakers.every(({ p }) => spoke(session, p, round))) continue;
    emit(session, { type: 'round', round, speakers: speakers.map(({ p }) => p.key) });
    await flushUser(session, round);
    if (session.order === 'parallel') {
      await Promise.all(speakers.filter(({ p }) => !spoke(session, p, round)).map(({ p, ask }) => speak(session, p, round, null, ask)));
    } else {
      for (const { p, ask } of speakers) {
        if (session.stopRequested) break;
        if (spoke(session, p, round)) continue;
        await flushUser(session, round);
        await speak(session, p, round, null, ask);
      }
    }
  }
  await flushUser(session, session.rounds);

  emit(session, { type: 'summary-start' });
  const mod = session.moderator ?? session.participants[0];
  try {
    const raw = await runAgent(mod.agentId, mod.model, summaryPrompt(session), { images: await loadImages(session.id, session.images) });
    session.summary = extractJson(raw) ?? { recommendation: '', rationale: raw, agreements: [], nextActions: [], disagreements: [] };
  } catch (err) {
    session.summary = { error: err.message };
  }
  // 기록 파일을 먼저 쓰고 끝난 것으로 표시한다. 그 사이에 앱이 꺼져도 결론이 사라지지 않는다.
  await saveHistory(session, {
    title: session.title ?? session.topic,
    meta: `참가자 ${session.participants.length}명 · ${session.rounds}라운드${session.conclusions?.length ? ` · 이어서 ${session.conclusions.length}번` : ''}`,
    data: {
      topic: session.topic,
      participants: session.participants,
      moderator: session.moderator,
      order: session.order,
      rounds: session.rounds,
      images: session.images ?? [],
      context: (session.context ?? '').slice(0, 40000),
      transcript: session.transcript,
      summary: session.summary,
      conclusions: session.conclusions ?? [],
      drafts: session.drafts ?? null,
      qna: session.qna ?? null,
      fromReview: session.fromReview ?? null,
    },
  });
  session.status = 'done';
  emit(session, { type: 'summary', summary: session.summary });
  emit(session, { type: 'done' });
  dropLive(session.id);
}

// 토론 결론을 기획 문서 초안(마크다운)으로 쓴다. 끝난 토론이면 저장된 기록에서 읽는다.
// writers가 여럿이면 동시에 쓰게 하고, 결과를 기록에 남겨 나란히 비교할 수 있게 한다.
export async function draftsFromDebate(id, writers = []) {
  const live = debates.get(id);
  const saved = await getHistory(id);
  const d = saved?.data ?? live;
  if (!d) throw new Error('토론을 찾을 수 없습니다.');
  if (!d.summary || d.summary.error) throw new Error('사회자 정리가 끝난 토론만 초안으로 만들 수 있습니다.');
  const seats = writers.filter((w) => w?.agentId).slice(0, 3);
  if (!seats.length) seats.push(d.moderator ?? live?.moderator ?? d.participants[0]);
  const session = { topic: d.topic, participants: d.participants, transcript: d.transcript ?? [] };
  const f = fence();
  const prompt = [
    '당신은 기획자입니다. 아래 토론 결과를 바탕으로 팀이 검토할 기획 문서 초안을 마크다운으로 쓰세요.',
    f.rule,
    '\n' + f.wrap('토론 주제', d.topic),
    '\n' + f.wrap('사회자 정리', JSON.stringify(d.summary, null, 2)),
    '\n' + f.wrap('토론 전체', transcriptText(session).slice(0, 40000)),
    '\n구성: # 제목, ## 1. 배경과 목표, ## 2. 제안 내용, ## 3. 근거, ## 4. 쟁점과 결정이 필요한 사항, ## 5. 다음 할 일',
    '규칙:',
    '- 문서 본문만 마크다운으로 출력하세요. 설명이나 인사말은 쓰지 마세요.',
    '- 토론에 없는 내용을 지어내지 마세요. 정해지지 않은 값(기간, 금액, 수치)은 [대괄호]로 비워 두세요.',
    '- 의견이 갈린 부분은 결정하지 말고 선택지로 정리하세요.',
  ].join('\n');
  const drafts = await Promise.all(
    seats.map(async (writer) => {
      try {
        const text = stripFence(await runAgent(writer.agentId, writer.model, prompt));
        return { writer, name: `${d.topic.slice(0, 40)} 기획 초안.md`, text };
      } catch (err) {
        return { writer, error: err.message, limited: Boolean(err.limited) };
      }
    }),
  );
  const record = { at: new Date().toISOString(), drafts };
  if (saved) await updateHistoryData(id, { drafts: record });
  if (live) live.drafts = record;
  return record;
}

// CLI로 넘길 토론 맥락: 주제, 사회자 정리(최종 결론), 앞선 결론, 토론 전체 (chat.mjs startDebateHandoff)
export async function debateContext(id) {
  const live = debates.get(id);
  const saved = await getHistory(id);
  const d = saved?.data ?? live;
  if (!d) throw new Error('토론을 찾을 수 없습니다.');
  if (!d.summary || d.summary.error) throw new Error('사회자 정리가 끝난 토론만 CLI로 넘길 수 있습니다.');
  const session = { topic: d.topic, participants: d.participants, transcript: d.transcript ?? [] };
  return {
    debateId: id,
    topic: d.topic,
    summary: d.summary,
    conclusions: (d.conclusions ?? []).map((c) => c.summary ?? c).filter(Boolean),
    transcript: transcriptText(session).slice(0, 40000),
    participants: d.participants.map((p) => speakerName(p)),
  };
}

// 예상 질문 Q&A: 결론을 보고할 때 받을 만한 날카로운 질문과 답변 초안을 관점별로 만든다. 결과는 기록에 남긴다.
const QNA_VIEWS = ['대표(CEO)', '개발 리드', '법무·개인정보', '재무', '고객 지원'];

// 같은 토론의 예상 질문을 동시에 두 번 만들지 않게 (탭을 옮겼다 와서 다시 눌러도 AI를 또 부르지 않는다)
const qnaBusy = new Set();

export async function qnaFromDebate(id, seat) {
  if (qnaBusy.has(id)) throw new Error('예상 질문을 만들고 있습니다. 잠시 뒤에 다시 열어 보세요.');
  qnaBusy.add(id);
  try {
    return await makeQna(id, seat);
  } finally {
    qnaBusy.delete(id);
  }
}

async function makeQna(id, seat) {
  const live = debates.get(id);
  const saved = await getHistory(id);
  const d = saved?.data ?? live;
  if (!d) throw new Error('토론을 찾을 수 없습니다.');
  if (!d.summary || d.summary.error) throw new Error('사회자 정리가 끝난 토론만 예상 질문을 만들 수 있습니다.');
  const who = seat?.agentId ? seat : (d.moderator ?? live?.moderator ?? d.participants[0]);
  const session = { topic: d.topic, participants: d.participants, transcript: d.transcript ?? [] };
  const f = fence();
  const prompt = [
    '당신은 기획 결과를 보고하기 전에 예상 질문을 점검해 주는 동료입니다.',
    f.rule,
    `주제: ${d.topic}`,
    '\n' + f.wrap('사회자 정리', JSON.stringify(d.summary, null, 2)),
    '\n' + f.wrap('토론 전체', transcriptText(session).slice(0, 30000)),
    `\n아래 관점에서 이 결론을 보고받는 사람이 던질 가장 날카로운 질문을 관점마다 하나씩, 모두 ${QNA_VIEWS.length}개 만드세요: ${QNA_VIEWS.join(', ')}`,
    '각 질문에 토론 내용을 근거로 한 답변 초안(2~4문장)을 붙이세요. 토론에서 답이 나오지 않은 질문은 open을 true로 하고, answer에 무엇을 더 정해야 하는지 쓰세요.',
    '도구나 명령어를 쓰지 말고, 아래 JSON 하나만 출력하세요 (설명·코드 블록 없이):',
    '{"items": [{"view": "관점", "question": "질문", "answer": "답변 초안", "open": false}]}',
  ].join('\n');
  const raw = await runAgent(who.agentId, who.model, prompt);
  const parsed = extractJson(raw);
  const items = (Array.isArray(parsed?.items) ? parsed.items : [])
    .filter((x) => x && typeof x.question === 'string' && x.question.trim())
    .slice(0, 8)
    .map((x) => ({
      view: String(x.view ?? '').slice(0, 40),
      question: x.question.trim().slice(0, 500),
      answer: String(x.answer ?? '').trim().slice(0, 2000),
      // 토론에서 답이 안 나와 더 정해야 하는 질문
      open: x.open === true,
    }));
  if (!items.length) throw new Error('예상 질문을 만들지 못했습니다. 다른 AI로 다시 시도해 보세요.');
  // 만드는 동안 토론을 이어가 결론이 바뀌었으면 이전 결론의 질문을 붙이지 않는다
  const now = debates.get(id) ?? (await getHistory(id))?.data;
  if (JSON.stringify(now?.summary ?? null) !== JSON.stringify(d.summary)) throw new Error('예상 질문을 만드는 동안 토론이 이어져 결론이 바뀌었습니다. 새 결론이 나오면 다시 만들어 주세요.');
  const record = { at: new Date().toISOString(), by: { agentId: who.agentId, model: who.model ?? '', label: who.label ?? who.agentId }, items };
  if (saved) await updateHistoryData(id, { qna: record });
  // 만드는 동안 메모리에 올라온 세션에도 반영한다 (시작할 때 없었을 수 있다)
  const cur = debates.get(id);
  if (cur) cur.qna = record;
  return record;
}
