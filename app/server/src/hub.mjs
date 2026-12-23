// 토론·리뷰 진행 상황을 화면에 실시간(SSE)으로 보내는 공용 이벤트 저장소
import { randomUUID } from 'node:crypto';
import { saveLive } from './store.mjs';

export function createSession(kind, data) {
  return { id: randomUUID(), kind, createdAt: new Date().toISOString(), events: [], listeners: new Set(), ...data };
}

export function emit(session, event) {
  const e = { ...event, at: new Date().toISOString() };
  session.events.push(e);
  for (const send of session.listeners) send(e);
  // 끝난(기록에 저장된) 세션은 실시간 저장 파일을 다시 만들지 않는다. 이름 바꾸기 같은 이벤트로 지운 파일이 되살아나지 않게.
  if (!QUIET.has(session.status)) saveLive(session);
  const note = NOTICES[e.type]?.(session, e);
  if (note) notify({ id: session.id, kind: session.kind, title: session.title ?? session.topic ?? session.docName, ...note });
}

// 기록 파일에 이미 다 남아 있어 실시간 저장이 필요 없는 상태 (토론·리뷰 끝남, 아이데이션 사용자 차례, 채팅 답 기다리지 않음)
const QUIET = new Set(['done', 'waiting', 'idle']);

// SSE로 하나 보낸다. 이미 끊긴 연결이면 보내지 않고 gone()을 불러 목록에서 빼게 한다.
export function sseSender(res, gone) {
  const send = (e) => {
    if (res.writableEnded || res.destroyed) return gone(send);
    try {
      res.write(`data: ${JSON.stringify(e)}\n\n`);
    } catch {
      gone(send);
    }
  };
  return send;
}

// SSE 응답을 연다. 첫 줄로 주석을 보내 화면이 연결됐음(세션이 있음)을 바로 알게 한다.
export function openSse(res) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  res.write(': ok\n\n');
}

// 저장하지 않고 지금 보고 있는 화면에만 보낸다 (실시간 출력 글자처럼 잦고 사라져도 되는 것)
export function broadcast(session, event) {
  for (const send of session.listeners) send(event);
}

// 사용자가 봐야 할 순간(끝남, 고를 차례, 실패)에 앱 전체로 알린다. 화면이 데스크톱 알림을 띄운다.
const NOTICES = {
  done: () => ({ body: '토론이 끝나 결론이 정리되었습니다.' }),
  'ideas-done': (_s, e) => ({ body: `아이디어 ${e.count}개가 나왔습니다. 토론할 아이디어를 고르세요.` }),
  'ideation-ask': (_s, e) => ({ body: `AI가 묻습니다: ${e.question}` }),
  'ideation-pause': () => ({ body: 'AI들이 잠깐 멈췄습니다. 더 이어 갈지 골라 주세요.' }),
  wrapped: (_s, e) => ({ body: `나온 아이디어 ${e.count}개를 정리했습니다.` }),
  'reviews-done': (s) => ({ body: `리뷰 의견 ${s.items.length}개가 모였습니다. 반영할 의견을 고르세요.` }),
  simulated: (s) => ({ body: `모의실험이 끝났습니다. 살펴볼 상황 ${s.sim.cases.filter((c) => c.agree !== 'same').length}개가 있습니다.` }),
  revised: () => ({ body: '문서 수정본이 나왔습니다.' }),
  candidates: (_s, e) => ({ body: `수정본 ${e.candidates.length}개가 나왔습니다. 비교해서 고르세요.` }),
  'revise-error': (_s, e) => ({ body: `문서를 고치지 못했습니다: ${e.message}`, error: true }),
  error: (_s, e) => ({ body: `진행이 멈췄습니다: ${e.message}`, error: true }),
  'turn-error': (_s, e) => (e.limited ? { body: '사용량 한도에 걸린 AI가 있습니다. 다른 AI로 바꿔 계속할 수 있습니다.', error: true } : null),
  message: (_s, e) =>
    e.message.role === 'assistant'
      ? { body: `${e.message.seat?.label ?? 'AI'}가 답했습니다.` }
      : e.message.role === 'error'
        ? { body: `답을 받지 못했습니다: ${e.message.text}`, error: true }
        : null,
  'reviewer-error': (_s, e) => (e.limited ? { body: '사용량 한도에 걸린 리뷰어가 있습니다. 다른 AI로 다시 검토할 수 있습니다.', error: true } : null),
};

const noticeListeners = new Set();

function notify(note) {
  const e = { ...note, at: new Date().toISOString() };
  for (const send of noticeListeners) send(e);
}

// 열려 있는 화면마다 알림 통로를 하나씩 연다
export function streamNotices(req, res) {
  openSse(res);
  const send = sseSender(res, (fn) => noticeListeners.delete(fn));
  noticeListeners.add(send);
  req.on('close', () => noticeListeners.delete(send));
}

// 파일에서 다시 읽은 세션에 화면 연결 목록을 붙인다
export function revive(session) {
  return { ...session, listeners: new Set() };
}

export function stream(session, req, res) {
  openSse(res);
  const send = sseSender(res, (fn) => session.listeners.delete(fn));
  session.events.forEach(send);
  // 실시간 출력 중에 화면을 열었으면 지금까지 나온 출력을 한 번에 보낸다
  if (session.live) send({ type: 'live', live: session.live });
  session.listeners.add(send);
  req.on('close', () => session.listeners.delete(send));
}

// AI 응답에서 JSON 부분만 꺼낸다 (설명 문장이나 ```json 블록이 섞여 와도 처리)
export function extractJson(text, open = '{') {
  const close = open === '{' ? '}' : ']';
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const end = body.lastIndexOf(close);
  // 앞에 "[보안 경고] …" 같은 괄호 섞인 문장이 붙어 와도, 여는 괄호 후보를 앞에서부터 차례로 시도한다
  for (let start = body.indexOf(open), tries = 0; start >= 0 && start < end && tries < 20; start = body.indexOf(open, start + 1), tries++) {
    try {
      return JSON.parse(body.slice(start, end + 1));
    } catch {
      // 다음 후보
    }
  }
  return null;
}

// AI가 문서 전체를 ```markdown 블록으로 감싸 보내면 벗겨 낸다
export function stripFence(text) {
  return text.replace(/^```(?:markdown|md)?\s*\n([\s\S]*?)\n```\s*$/m, '$1').trim();
}

// AI가 고친 문서(마크다운)를 다듬는다: 문서 조각을 감싼 코드 블록(```text 등)은 벗기고,
// 표 안의 <br>은 ' / '로, 그 밖의 <br>은 줄바꿈으로 바꾸고, 내용 없는 글머리표 줄은 지운다.
export function cleanDoc(text) {
  const out = [];
  let fence = null; // 지금 열려 있는 코드 블록의 언어
  for (const line of String(text ?? '').split('\n')) {
    const open = line.match(/^\s*```\s*([\w-]*)\s*$/);
    if (open) {
      if (fence === null) {
        fence = open[1].toLowerCase();
        // 문서 글을 감싼 블록(언어 없음, text, markdown)은 표시만 지운다. 진짜 코드 블록은 남긴다.
        if (['', 'text', 'txt', 'markdown', 'md', 'plaintext'].includes(fence)) continue;
      } else {
        const wasDoc = ['', 'text', 'txt', 'markdown', 'md', 'plaintext'].includes(fence);
        fence = null;
        if (wasDoc) continue;
      }
      out.push(line);
      continue;
    }
    if (fence !== null && !['', 'text', 'txt', 'markdown', 'md', 'plaintext'].includes(fence)) {
      out.push(line);
      continue;
    }
    if (/^\s*[-*+]\s*$/.test(line)) continue;
    if (/^\s*\|/.test(line)) out.push(line.replace(/<br\s*\/?>/gi, ' / '));
    else out.push(...line.replace(/<br\s*\/?>/gi, '\n').split('\n'));
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
