// 문서 리뷰: 리뷰어들이 동시에 의견을 내고, 사용자가 고른 의견만 반영해 수정 담당 AI가 문서를 고친다.
// 수정본은 버전으로 쌓이고, 수정본에 단 코멘트로 다시 고칠 수 있다. 수정 담당을 여럿 고르면 결과를 비교해 고른다.
import path from 'node:path';
import { runAgent } from './agents.mjs';
import { summarizeTitle } from './titles.mjs';
import { cleanDoc, createSession, emit, extractJson, revive } from './hub.mjs';
import { fence } from './promptGuard.mjs';
import { dropLive, getHistory, loadImages, loadLive, renameHistory, restartMarker, saveHistory, saveImages, saveSource, seatAgents, seatGuide, updateHistoryData } from './store.mjs';

const reviews = new Map();

// 한 번에 리뷰어에게 보내는 문서 길이. 이보다 길면 목차 기준으로 나눠 검토한다.
const PART_LIMIT = 30000;
const MAX_EDITORS = 3;

// 앱이 꺼질 때 진행 중이던 리뷰를 되살린다.
// 리뷰어가 검토하던 중이었으면 '중단됨'으로, 문서를 고치던 중이었으면 그 전 단계로 돌려놓는다.
for (const saved of await loadLive('review')) {
  const session = revive(saved);
  // 끝난 리뷰는 기록 파일에 다 있으므로 실시간 파일만 지운다 (기록에서 다시 읽는다)
  if (session.status === 'done') {
    dropLive(session.id);
    continue;
  }
  reviews.set(session.id, session);
  // 다시 검토하던 리뷰어는 앱이 꺼지며 멈췄다 ('검토 중'으로 남지 않게 오류로 끝내 둔다)
  for (const key of session.retrying ?? []) emit(session, { type: 'reviewer-error', reviewer: key, message: '앱이 다시 시작되어 검토가 멈췄습니다. 다시 검토해 주세요.' });
  session.retrying = [];
  if (session.status === 'reviewing') {
    session.status = 'interrupted';
    emit(session, { type: 'interrupted' });
  } else if (session.status === 'revising') {
    // 업데이트로 다시 켜진 것이면 같은 요청으로 다시 고친다 (resumeAfterRestart)
    const again = session.producing && restartMarker?.ids.includes(session.id);
    session.status = session.producing?.fallback ?? (session.versions?.length ? 'done' : 'selecting');
    if (again) session.resumeProduce = true;
    else {
      session.producing = null;
      emit(session, { type: 'revise-error', message: '앱이 다시 시작되어 문서 수정이 멈췄습니다. 다시 요청해 주세요.' });
    }
    // 끝난 리뷰로 돌아갔으면 남은 실시간 파일을 지운다 (다시 켤 때마다 같은 오류가 되살아나지 않게)
    if (session.status === 'done' && !session.resumeProduce) dropLive(session.id);
  }
}

export function getReview(id) {
  return reviews.get(id);
}

// 진행 중이 아니면 저장된 기록에서 되살린다. 끝난 리뷰도 코멘트로 다시 고칠 수 있게 하기 위해서다.
export async function loadReview(id) {
  const live = reviews.get(id);
  if (live) return live;
  const rec = await getHistory(id);
  if (!rec || rec.kind !== 'review') return null;
  const d = rec.data;
  const session = {
    ...revive({ id: rec.id, kind: 'review', createdAt: rec.createdAt, events: [] }),
    title: rec.title,
    docName: d.docName,
    docText: d.docText,
    request: d.request ?? '',
    context: d.context ?? '',
    reviewers: d.reviewers ?? [],
    items: d.items ?? [],
    images: d.images ?? [],
    parts: d.parts ?? 1,
    source: d.source ?? null,
    sourcePath: d.sourcePath ?? null,
    versions: versionsOf(d),
    skipNotes: d.skipNotes ?? {},
    candidates: null,
    status: 'done',
  };
  reviews.set(id, session);
  return session;
}

// 예전 기록은 수정본이 하나(revised)뿐이다
function versionsOf(d) {
  if (d.versions?.length) return d.versions;
  if (d.revised) return [{ n: 1, source: 'items', text: d.revised.text, itemIds: d.revised.itemIds ?? [], editor: d.revised.editor, at: null }];
  return [];
}

// 화면에 보낼 리뷰 상태. 리뷰어별 진행 상황과 마지막 수정 오류는 이벤트에서 계산한다.
export function reviewInfo(s) {
  const reviewerStatus = Object.fromEntries(s.reviewers.map((r) => [r.key, { state: s.events.length ? 'pending' : 'done' }]));
  let reviseError = null;
  let checkError = null;
  for (const e of s.events) {
    if (e.type === 'reviewer-start') reviewerStatus[e.reviewer] = { state: 'running' };
    if (e.type === 'reviewer-done') reviewerStatus[e.reviewer] = { state: 'done', empty: !e.items?.length };
    if (e.type === 'reviewer-error') reviewerStatus[e.reviewer] = { state: 'error', message: e.message, limited: Boolean(e.limited) };
    if (e.type === 'revise-error') reviseError = e.message;
    if (e.type === 'revise-start' || e.type === 'revised' || e.type === 'candidates') reviseError = null;
    if (e.type === 'check-error') checkError = { n: e.n, message: e.message };
    if (e.type === 'check-start' || e.type === 'checked') checkError = null;
  }
  const { docName, docText, request, reviewers, items, versions = [], skipNotes = {}, candidates = null, status, createdAt, images = [], parts = 1, source = null, sourcePath = null } = s;
  return {
    id: s.id,
    title: s.title ?? docName,
    docName,
    docText,
    request,
    reviewers,
    items,
    versions,
    skipNotes,
    candidates,
    status,
    createdAt,
    images,
    parts,
    // 원본 파일이 남아 있으면 CLI로 넘겨 원래 형식 그대로 고칠 수 있다
    source: source ? { name: source.name, size: source.size } : null,
    sourcePath,
    reviewerStatus,
    reviseError,
    // 반영 확인 중인 수정본 번호와 마지막 확인 오류
    checking: s.checking ? s.checking.n : null,
    checkError,
  };
}

// 리뷰 중이거나 의견 선택을 기다리는 리뷰 (사이드바 목록에 '진행 중'으로 보인다)
// AI가 지금 일하고 있는 리뷰 (검토, 다시 검토, 문서 수정)
export function busyReviews() {
  return [...reviews.values()]
    .filter((s) => s.status === 'reviewing' || s.status === 'revising' || s.retrying?.length || s.checking)
    .map((s) => ({ id: s.id, title: s.title ?? s.docName }));
}

export function runningReviews() {
  return [...reviews.values()]
    .filter((s) => s.status !== 'done')
    .map((s) => ({
      id: s.id,
      kind: s.kind,
      createdAt: s.createdAt,
      title: s.title ?? s.docName,
      meta: `리뷰어 ${s.reviewers.length}명`,
      agents: seatAgents(s),
      running: s.status !== 'interrupted',
      interrupted: s.status === 'interrupted',
      // 의견이나 수정본 후보를 사용자가 고를 차례 (홈의 '이어 하기')
      ...((s.status === 'selecting' || s.status === 'choosing') && { waiting: true }),
    }));
}

export function renameReview(id, title) {
  const s = reviews.get(id);
  if (!s) return false;
  s.title = title;
  emit(s, { type: 'renamed', title });
  return true;
}

// 리뷰어나 수정 담당 AI가 아직 쓰고 있는 리뷰는 지우지 않는다
export function forgetReview(id) {
  const s = reviews.get(id);
  if (s && (s.status === 'reviewing' || s.status === 'revising' || s.retrying?.length || s.checking)) {
    throw new Error('AI가 아직 작업 중인 리뷰는 지울 수 없습니다. 끝나거나 멈춘 뒤에 지우세요.');
  }
  reviews.delete(id);
}

// divide: 긴 문서를 나눈 부분들을 리뷰어에게 나눠 맡긴다 (꺼져 있으면 모든 리뷰어가 모든 부분을 본다)
// source: 올린 원본 파일({ name, base64 }), sourcePath: 데스크톱 앱에서 그 파일이 있던 경로. 둘 다 없으면(붙여넣은 글, 링크) 글로만 고친다.
export async function startReview({ docName, docText, request = '', context = '', reviewers, images = [], divide = false, source, sourcePath }) {
  if (!docText?.trim()) throw new Error('리뷰할 문서 내용이 없습니다.');
  if (!reviewers?.length) throw new Error('리뷰어를 1명 이상 선택하세요.');
  const session = createSession('review', {
    docName: docName || '붙여넣은 문서',
    docText,
    request,
    // 자료함에서 고른 참고 자료 (서비스 맥락·정책서). 문서를 이 자료와 대조해 본다.
    context: String(context ?? '').slice(0, 120000),
    reviewers: reviewers.map((r, i) => ({ ...r, key: `r${i + 1}` })),
    items: [],
    versions: [],
    candidates: null,
    divide: Boolean(divide),
    parts: splitDoc(docText).length,
    status: 'reviewing',
  });
  session.images = await saveImages(session.id, images);
  session.source = source?.base64 ? await saveSource(session.id, source) : null;
  session.sourcePath = session.source && typeof sourcePath === 'string' && path.isAbsolute(sourcePath) ? sourcePath : null;
  reviews.set(session.id, session);
  launch(session);
  // 붙여넣은 글은 파일 이름이 없어 첫 리뷰어가 내용으로 제목을 짓는다
  if (!source?.base64 && session.docName === '붙여넣은 문서') {
    summarizeTitle(session.reviewers[0], docText.slice(0, 4000))
      .then(async (t) => {
        if (!t || session.title || reviews.get(session.id) !== session) return;
        renameReview(session.id, t);
        // 제목이 오기 전에 이미 기록으로 저장된 리뷰면 기록 파일 이름도 바꾼다
        if (session.versions?.length) await renameHistory(session.id, t);
      })
      .catch(() => {});
  }
  return session;
}

function launch(session) {
  runReviews(session).catch((err) => emit(session, { type: 'error', message: err.message }));
}

// 앱 업데이트로 다시 켜졌으면 업데이트 직전에 하던 검토나 문서 수정을 저절로 이어 간다
export function resumeAfterRestart() {
  for (const id of restartMarker?.ids ?? []) {
    const s = reviews.get(id);
    if (!s) continue;
    if (s.status === 'interrupted') resumeReview(s);
    else if (s.resumeProduce) {
      s.resumeProduce = false;
      produce(s, s.producing);
    }
  }
}

// 멈춘 리뷰에서 아직 의견을 내지 않은 리뷰어만 다시 돌린다
export function resumeReview(session) {
  if (session.status !== 'interrupted') return;
  session.status = 'reviewing';
  emit(session, { type: 'resumed' });
  launch(session);
}

function finishedReviewers(session) {
  return new Set(session.events.filter((e) => e.type === 'reviewer-done' || e.type === 'reviewer-error').map((e) => e.reviewer));
}

// 문서를 제목 줄 기준으로 PART_LIMIT 이하 조각으로 나눈다. 짧은 문서는 한 조각.
export function splitDoc(text) {
  if (text.length <= PART_LIMIT) return [{ title: '', text }];
  const isHeading = (line) => /^#{1,3}\s+\S/.test(line) || /^\d+(\.\d+)*[.)]?\s+\S/.test(line) || /^## 슬라이드|^## 시트/.test(line);
  const sections = [];
  let cur = { title: '', lines: [] };
  for (const line of text.split('\n')) {
    if (isHeading(line) && cur.lines.length) {
      sections.push(cur);
      cur = { title: line.trim(), lines: [] };
    } else if (isHeading(line)) cur.title = line.trim();
    cur.lines.push(line);
  }
  sections.push(cur);
  // 한 섹션이 너무 길면 문단 단위로 자른다
  const pieces = sections.flatMap((sec) => {
    const body = sec.lines.join('\n');
    if (body.length <= PART_LIMIT) return [{ title: sec.title, text: body }];
    const out = [];
    let buf = '';
    for (const para of body.split(/\n{2,}/)) {
      if (buf && buf.length + para.length > PART_LIMIT) {
        out.push({ title: sec.title, text: buf });
        buf = '';
      }
      buf += (buf ? '\n\n' : '') + para.slice(0, PART_LIMIT);
    }
    if (buf) out.push({ title: sec.title, text: buf });
    return out;
  });
  // 작은 조각들은 한도 안에서 이어 붙인다
  const parts = [];
  for (const p of pieces) {
    const last = parts[parts.length - 1];
    if (last && last.text.length + p.text.length + 2 <= PART_LIMIT) last.text += `\n\n${p.text}`;
    else parts.push({ title: p.title, text: p.text });
  }
  return parts;
}

function outline(text) {
  return text
    .split('\n')
    .filter((l) => /^#{1,3}\s+\S/.test(l) || /^\d+(\.\d+)*[.)]?\s+\S/.test(l))
    .slice(0, 200)
    .map((l) => l.trim().slice(0, 120))
    .join('\n');
}

// 리뷰어마다 볼 부분. 나눠 맡기기면 부분을 돌아가며 배정하고, 부분이 리뷰어보다 적으면 겹쳐 맡긴다.
function assignedParts(session, reviewerIndex, parts) {
  if (parts.length === 1 || !session.divide) return parts.map((p, i) => ({ ...p, index: i }));
  const n = session.reviewers.length;
  const mine = parts.map((p, i) => ({ ...p, index: i })).filter((p) => p.index % n === reviewerIndex);
  return mine.length ? mine : [{ ...parts[reviewerIndex % parts.length], index: reviewerIndex % parts.length }];
}

function reviewPrompt(session, r, part, total) {
  const split = total > 1;
  const f = fence();
  return [
    '당신은 기획 문서를 검토하는 리뷰어입니다.',
    f.rule,
    seatGuide(r),
    session.request ? `작성자의 요청: ${session.request}` : '',
    session.context ? `\n아래 참고 자료(서비스 맥락·정책 등)와 문서가 어긋나는 곳도 찾아 주세요. 참고 자료 자체는 검토 대상이 아닙니다.\n${f.wrap('참고 자료', session.context.slice(0, 40000))}` : '',
    session.images?.length ? `화면 시안 등 이미지 ${session.images.length}장이 함께 첨부되어 있습니다. 문서 내용과 이미지가 어긋나는 곳도 찾아 주세요.` : '',
    split ? `\n문서가 길어 ${total}부분으로 나눠 검토합니다. 아래 목차로 전체 구조를 참고하고, 지금 받은 부분만 검토하세요.\n${f.wrap('문서 목차', outline(session.docText))}` : '',
    '\n' +
      (split
        ? f.wrap(`문서 ${session.docName} — ${part.index + 1}/${total}부분${part.title ? ` (${part.title})` : ''}`, part.text)
        : f.wrap(`문서 ${session.docName}`, part.text)),
    '\n문서의 문제점과 개선점을 찾아 아래 형식의 JSON 배열 하나만 출력하세요. 다른 문장은 쓰지 마세요.',
    '[{"severity": "중요|보통|제안", "location": "해당 섹션 번호나 제목", "issue": "무엇이 문제이고 어떻게 고치면 좋은지 1~2문장"}]',
    `의견은 ${split ? '2~6' : '3~8'}개, 중요한 것부터. 문서에 없는 내용을 지어내지 마세요.`,
  ]
    .filter(Boolean)
    .join('\n');
}

// 섹션 번호가 같은 의견끼리 묶어 '공통 지적'으로 표시한다
function sectionKey(location) {
  const m = String(location ?? '').match(/\d+(?:\.\d+)*/);
  return m ? m[0] : String(location ?? '').trim().toLowerCase();
}

function markCommon(items) {
  const byKey = new Map();
  for (const it of items) {
    const k = sectionKey(it.location);
    if (!k) continue;
    if (!byKey.has(k)) byKey.set(k, new Set());
    byKey.get(k).add(it.reviewer);
  }
  for (const it of items) it.common = (byKey.get(sectionKey(it.location))?.size ?? 0) > 1;
}

// 리뷰어 한 명의 검토. 맡은 부분을 차례로 보고, 다 끝나면 의견을 한꺼번에 넣는다 (중간에 멈추면 처음부터 다시).
async function reviewOne(session, r, attempt = 0) {
  emit(session, { type: 'reviewer-start', reviewer: r.key });
  const parts = splitDoc(session.docText);
  const index = session.reviewers.findIndex((x) => x.key === r.key);
  try {
    const images = await loadImages(session.id, session.images);
    const raws = [];
    for (const part of assignedParts(session, index, parts)) {
      raws.push(await runAgent(r.agentId, r.model, reviewPrompt(session, r, part, parts.length), { images }));
    }
    const prefix = attempt ? `${r.key}-t${attempt}` : r.key;
    const items = raws
      .flatMap((raw) => extractJson(raw, '[') ?? [])
      .filter((x) => x && x.issue)
      .map((x, i) => ({
        id: `${prefix}-${i + 1}`,
        reviewer: r.key,
        severity: ['중요', '보통', '제안'].includes(x.severity) ? x.severity : '보통',
        location: x.location ?? '',
        text: x.issue,
      }));
    session.items = session.items.filter((it) => it.reviewer !== r.key).concat(items);
    emit(session, { type: 'reviewer-done', reviewer: r.key, items, raw: items.length ? undefined : raws.join('\n\n') });
  } catch (err) {
    emit(session, { type: 'reviewer-error', reviewer: r.key, message: err.message, limited: Boolean(err.limited) });
  }
}

async function runReviews(session) {
  const finished = finishedReviewers(session);
  await Promise.all(session.reviewers.filter((r) => !finished.has(r.key)).map((r) => reviewOne(session, r)));
  markCommon(session.items);
  session.status = 'selecting';
  emit(session, { type: 'reviews-done', items: session.items });
}

// 실패했거나 의견이 비어 온 리뷰어를 다시 돌린다. seat를 주면 그 AI로 바꿔서 (사용량 한도에 걸렸을 때).
export function retryReviewer(session, key, seat) {
  if (session.status !== 'selecting') throw new Error('의견을 고르는 단계에서만 다시 검토할 수 있습니다.');
  const r = session.reviewers.find((x) => x.key === key);
  if (!r) throw new Error('리뷰어를 찾을 수 없습니다.');
  if (session.retrying?.includes(key)) throw new Error('이 리뷰어는 이미 다시 검토하고 있습니다.');
  if (seat?.agentId) Object.assign(r, { agentId: seat.agentId, model: seat.model ?? '', label: seat.label ?? seat.agentId });
  session.retrying = [...(session.retrying ?? []), key];
  session.attempts = (session.attempts ?? 0) + 1;
  reviewOne(session, r, session.attempts)
    .then(() => {
      markCommon(session.items);
      emit(session, { type: 'reviews-done', items: session.items });
    })
    .catch((err) => emit(session, { type: 'reviewer-error', reviewer: key, message: err.message }))
    .finally(() => {
      session.retrying = (session.retrying ?? []).filter((k) => k !== key);
    });
}

const EDIT_RULES = [
  '\n규칙:',
  '- 수정된 문서 전체를 마크다운으로만 출력하세요. 설명이나 인사말은 쓰지 마세요.',
  '- 문서를 코드 블록(```)으로 감싸지 마세요. 표 칸 안에 <br> 같은 HTML 태그를 쓰지 말고, 줄을 나눠야 하면 표 밖에 목록으로 쓰세요.',
  '- 변경 이력이나 수정 요약을 문서에 덧붙이지 마세요. 내용 없는 글머리표(-)를 남기지 마세요.',
  '- 요청과 관계없는 부분은 원문 그대로 두세요.',
  '- 정책 결정이 필요한 값(횟수, 기간, 금액 등)은 지어내지 말고 [대괄호]로 비워 두세요.',
];

function revisePrompt(session, selected, extra) {
  const f = fence();
  return [
    '당신은 기획 문서를 고치는 편집자입니다. 아래 문서에 선택된 리뷰 의견만 반영해 수정하세요.',
    f.rule,
    '\n' + f.wrap(`원본 문서 ${session.docName}`, session.docText.slice(0, 60000)),
    '\n' + f.wrap('반영할 의견', selected.map((s, i) => `${i + 1}. (${s.severity}, ${s.location}) ${s.text}`).join('\n')),
    extra ? `\n[추가 지시]\n${extra}` : '',
    ...EDIT_RULES,
  ]
    .filter(Boolean)
    .join('\n');
}

function refinePrompt(session, baseText, comments, extra) {
  const f = fence();
  return [
    '당신은 기획 문서를 고치는 편집자입니다. 사용자가 아래 문서의 특정 부분에 코멘트를 달았습니다. 코멘트가 가리키는 부분만 요청대로 고치세요.',
    f.rule,
    '\n' + f.wrap(`현재 문서 ${session.docName}`, baseText.slice(0, 60000)),
    // 코멘트의 '요청'은 사용자가 직접 쓴 지시라 칸 밖에 둔다. '대상'은 문서에서 고른 글이라 칸 안에 둔다.
    `\n[코멘트]\n${comments.map((c, i) => `${i + 1}. 대상:\n${f.wrap('코멘트 대상 글', c.quote.slice(0, 500))}\n   요청: ${c.note}`).join('\n')}`,
    extra ? `\n[추가 지시]\n${extra}` : '',
    ...EDIT_RULES,
  ]
    .filter(Boolean)
    .join('\n');
}

// 의견을 골라 원본을 고친다 (처음 수정이거나 '의견 다시 고르기')
export function revise(session, { itemIds = [], extra = '', editor, editors }) {
  if (!['selecting', 'done'].includes(session.status)) throw new Error('지금은 수정할 수 없습니다.');
  const selected = session.items.filter((it) => itemIds.includes(it.id));
  if (!selected.length) throw new Error('반영할 의견을 1개 이상 고르세요.');
  produce(session, {
    seats: editors ?? [editor],
    prompt: revisePrompt(session, selected, extra),
    version: { source: 'items', itemIds, extra, base: 0 },
    fallback: 'selecting',
  });
}

// 수정본(버전 base)에 단 코멘트로 다시 고친다
export function refine(session, { base, comments = [], extra = '', editor, editors }) {
  if (session.status !== 'done') throw new Error('수정본이 나온 뒤에 코멘트로 고칠 수 있습니다.');
  const from = session.versions.find((v) => v.n === base) ?? session.versions[session.versions.length - 1];
  if (!from) throw new Error('고칠 수정본이 없습니다.');
  const list = comments.filter((c) => c?.quote?.trim() && c?.note?.trim());
  if (!list.length && !extra.trim()) throw new Error('코멘트를 1개 이상 다세요.');
  produce(session, {
    seats: editors ?? [editor],
    prompt: refinePrompt(session, from.text, list, extra),
    version: { source: 'comments', comments: list, extra, base: from.n, itemIds: from.itemIds ?? [] },
    fallback: 'done',
  });
}

// 수정 담당이 한 명이면 바로 새 버전, 여럿이면 후보를 모아 사용자가 고르게 한다
function produce(session, { seats, prompt, version, fallback }) {
  const editors = (seats ?? []).filter((s) => s?.agentId).slice(0, MAX_EDITORS);
  if (!editors.length) throw new Error('수정 담당 AI를 고르세요.');
  // 다시 검토가 끝나기 전에 고치면 새로 올 의견이 빠진 채로 고쳐진다
  if (session.retrying?.length) throw new Error('다시 검토하는 리뷰어가 있습니다. 검토가 끝난 뒤에 고쳐 주세요.');
  if (session.checking) throw new Error('반영을 확인하고 있습니다. 확인이 끝난 뒤에 고쳐 주세요.');
  session.status = 'revising';
  // 다시 시작해도 같은 요청으로 이어서 고칠 수 있게 요청 내용을 세션에 남긴다
  session.producing = { seats: editors, prompt, version, fallback };
  emit(session, { type: 'revise-start', count: version.itemIds?.length ?? 0, editors: editors.length, source: version.source });
  (async () => {
    const images = await loadImages(session.id, session.images);
    const results = await Promise.all(
      editors.map(async (editor) => {
        try {
          return { editor, text: cleanDoc(await runAgent(editor.agentId, editor.model, prompt, { images })) };
        } catch (err) {
          return { editor, error: err.message, limited: Boolean(err.limited) };
        }
      }),
    );
    const ok = results.filter((r) => r.text);
    session.producing = null;
    if (!ok.length) {
      session.status = fallback;
      emit(session, { type: 'revise-error', message: results.map((r) => `${r.editor.label}: ${r.error}`).join(' / ') });
      return;
    }
    if (editors.length === 1) {
      await addVersion(session, { ...version, text: ok[0].text, editor: ok[0].editor });
      return;
    }
    session.candidates = { version, results, fallback };
    session.status = 'choosing';
    emit(session, { type: 'candidates', candidates: results });
  })().catch((err) => {
    session.producing = null;
    session.status = fallback;
    emit(session, { type: 'revise-error', message: err.message });
  });
}

// 비교한 후보 중 하나(또는 섹션별로 골라 합친 글)를 새 버전으로 남긴다
export async function choose(session, { text, editors = [] }) {
  if (session.status !== 'choosing' || !session.candidates) throw new Error('고를 수정본 후보가 없습니다.');
  if (!text?.trim()) throw new Error('고른 내용이 비어 있습니다.');
  const { version } = session.candidates;
  await addVersion(session, { ...version, text, editor: editors[0], editors });
}

// 후보를 고르지 않고 접는다
export function discardCandidates(session) {
  if (session.status !== 'choosing') return;
  session.status = session.candidates?.fallback ?? 'selecting';
  session.candidates = null;
  emit(session, { type: 'candidates-discarded' });
}

/* 반영 확인: 수정본에 반영하기로 한 의견을, 그 의견을 낸 리뷰어가 다시 보고 해결됐는지 판정한다 */
const CHECK_STATES = { 해결: 'resolved', '일부 반영': 'partial', 미해결: 'unresolved' };

function checkPrompt(session, r, items, text) {
  const f = fence();
  return [
    '당신은 앞서 이 기획 문서를 검토한 리뷰어입니다. 문서가 수정되었습니다.',
    f.rule,
    seatGuide(r),
    '아래 [확인할 의견]이 [수정된 문서]에 실제로 반영되었는지만 판정하세요. 새 의견을 내지 마세요.',
    '정책 결정이 필요한 값(횟수, 기간, 금액 등)은 일부러 [대괄호]로 비워 두었습니다. 의견이 요구한 항목이 문서에 생겼다면 값이 비어 있다는 이유만으로 덜 반영됐다고 보지 마세요.',
    '\n' + f.wrap('확인할 의견', items.map((it) => `- id: ${it.id} / (${it.severity}, ${it.location}) ${it.text}`).join('\n')),
    '\n' + f.wrap(`수정된 문서 ${session.docName}`, text.slice(0, 60000)),
    '\n아래 형식의 JSON 배열 하나만 출력하세요. 다른 문장은 쓰지 마세요.',
    '[{"id": "의견 id 그대로", "state": "해결|일부 반영|미해결", "reason": "판단 근거 한 문장"}]',
  ]
    .filter(Boolean)
    .join('\n');
}

// 수정본(n)에 반영하기로 한 의견을 리뷰어별로 나눠 동시에 확인한다. 결과는 그 수정본의 check로 기록에 남는다.
export function checkVersion(session, n) {
  if (session.status !== 'done') throw new Error('수정본이 나온 뒤에 반영 확인을 할 수 있습니다.');
  if (session.checking) throw new Error('이미 반영을 확인하고 있습니다.');
  const version = session.versions.find((v) => v.n === Number(n)) ?? session.versions[session.versions.length - 1];
  if (!version?.text?.trim()) throw new Error('확인할 수정본 글이 없습니다.');
  if (version.source !== 'items') throw new Error('의견을 골라 만든 수정본만 반영 확인을 할 수 있습니다.');
  const items = session.items.filter((it) => (version.itemIds ?? []).includes(it.id));
  if (!items.length) throw new Error('이 수정본에는 반영하기로 한 의견이 없습니다.');
  // 의견을 낸 리뷰어별로 묶는다 (그 리뷰어가 빠졌으면 첫 리뷰어가 대신 본다)
  const groups = new Map();
  for (const it of items) {
    const r = session.reviewers.find((x) => x.key === it.reviewer) ?? session.reviewers[0];
    if (!groups.has(r.key)) groups.set(r.key, { r, items: [] });
    groups.get(r.key).items.push(it);
  }
  const abort = new AbortController();
  session.checking = { n: version.n, abort };
  emit(session, { type: 'check-start', n: version.n, count: items.length });
  (async () => {
    const images = await loadImages(session.id, session.images).catch(() => []);
    const results = {};
    const errors = [];
    await Promise.all(
      [...groups.values()].map(async ({ r, items: mine }) => {
        try {
          const raw = await runAgent(r.agentId, r.model, checkPrompt(session, r, mine, version.text), { images, signal: abort.signal });
          const ids = new Set(mine.map((it) => it.id));
          for (const x of extractJson(raw, '[') ?? []) {
            if (!x || !ids.has(x.id)) continue;
            results[x.id] = { state: CHECK_STATES[x.state] ?? 'unresolved', reason: String(x.reason ?? '').slice(0, 300), reviewer: r.key };
          }
          if (mine.some((it) => !results[it.id])) errors.push({ reviewer: r.key, message: `${r.label}: 판정을 읽지 못한 의견이 있습니다.` });
        } catch (err) {
          errors.push({ reviewer: r.key, message: `${r.label}: ${err.message}`, limited: Boolean(err.limited) });
        }
      }),
    );
    if (abort.signal.aborted) {
      emit(session, { type: 'check-error', n: version.n, message: '반영 확인을 멈췄습니다.' });
      return;
    }
    const check = { at: new Date().toISOString(), total: items.length, results, errors };
    session.versions = session.versions.map((v) => (v.n === version.n ? { ...v, check } : v));
    await updateHistoryData(session.id, { versions: session.versions });
    emit(session, { type: 'checked', n: version.n, check });
  })()
    .catch((err) => emit(session, { type: 'check-error', n: version.n, message: err.message }))
    .finally(() => {
      session.checking = null;
    });
}

export function stopCheck(session) {
  session.checking?.abort.abort();
}

async function addVersion(session, v) {
  const n = (session.versions.at(-1)?.n ?? 0) + 1;
  const version = { ...v, n, at: new Date().toISOString() };
  session.versions = [...session.versions, version];
  session.candidates = null;
  const latest = session.versions.at(-1);
  await saveHistory(session, {
    title: session.title ?? session.docName,
    meta: `리뷰어 ${session.reviewers.length}명 · 의견 ${latest.itemIds?.length ?? 0}개 반영${n > 1 ? ` · 수정본 ${n}개` : ''}`,
    data: {
      docName: session.docName,
      docText: session.docText,
      request: session.request,
      context: session.context ?? '',
      images: session.images ?? [],
      parts: session.parts ?? 1,
      source: session.source ?? null,
      sourcePath: session.sourcePath ?? null,
      reviewers: session.reviewers,
      items: session.items,
      versions: session.versions,
      skipNotes: session.skipNotes ?? {},
      // 예전 화면·공유 기록과 맞추기 위해 마지막 수정본을 revised로도 남긴다
      revised: { text: latest.text, itemIds: latest.itemIds ?? [], editor: latest.editor },
    },
  });
  session.status = 'done';
  emit(session, { type: 'revised', n, text: version.text, itemIds: version.itemIds ?? [] });
  dropLive(session.id);
}

// 미반영 사유: 고르지 않은 의견에 왜 반영하지 않았는지 적어 둔다. 의견 내보내기·공유에도 같이 나간다.
// 리뷰마다 미반영 사유 저장을 한 줄로 세운다 (늦게 끝난 이전 저장이 나중 것을 덮지 않게)
const skipQueues = new Map();

export function setSkipNote(session, { itemId, note }) {
  if (!session.items.some((it) => it.id === itemId)) return Promise.reject(new Error('의견을 찾을 수 없습니다.'));
  const text = String(note ?? '').trim().slice(0, 1000);
  const run = async () => {
    const notes = { ...(session.skipNotes ?? {}) };
    if (text) notes[itemId] = text;
    else delete notes[itemId];
    session.skipNotes = notes;
    // 이미 기록으로 저장된 리뷰면 기록 파일도 고친다 (진행 중이면 실시간 파일에 같이 저장된다)
    if (await getHistory(session.id)) await updateHistoryData(session.id, { skipNotes: notes });
    emit(session, { type: 'skip-notes', skipNotes: notes });
    return notes;
  };
  const next = (skipQueues.get(session.id) ?? Promise.resolve()).catch(() => {}).then(run);
  skipQueues.set(session.id, next);
  next.finally(() => skipQueues.get(session.id) === next && skipQueues.delete(session.id)).catch(() => {});
  return next;
}
