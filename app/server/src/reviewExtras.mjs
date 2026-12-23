// 리뷰에 덧붙는 일 세 가지: 지난 결정과 대조, 엇갈린 의견 찾기, 모의실험.
// 결과는 리뷰 세션에 두고, 끝난 리뷰면 기록 파일도 함께 고친다.
import { randomUUID } from 'node:crypto';
import { runAgent } from './agents.mjs';
import { emit, extractJson } from './hub.mjs';
import { listDecisions } from './organize.mjs';
import { fence } from './promptGuard.mjs';
import { loadImages, updateHistoryData } from './store.mjs';

const DOC_LIMIT = 60000;
const MAX_CASES = 12;
const MAX_DECISIONS = 20;

// 지금 AI가 하고 있는 일 (리뷰 id → { conflicts?, sim? }). 앱이 꺼지면 함께 사라지므로 세션에 저장하지 않는다.
const jobs = new Map();
const jobOf = (id) => jobs.get(id) ?? {};

export const extrasBusy = (id) => Object.keys(jobOf(id)).length > 0;

export function extrasInfo(s) {
  const j = jobOf(s.id);
  return {
    mode: s.mode ?? 'review',
    decisions: s.decisions ?? [],
    conflicts: s.conflicts ?? null,
    findingConflicts: Boolean(j.conflicts),
    conflictError: s.conflictError ?? null,
    sim: s.sim ?? null,
    simulating: j.sim?.step ?? null, // 'cases'(사례 만드는 중) · 'answers'(답하는 중) · 'compare'(견주는 중)
    simError: s.simError ?? null,
  };
}

// 세션과 기록 파일을 함께 고치고 화면에 알린다
export async function keep(session, patch, type = 'updated') {
  Object.assign(session, patch);
  // 기록이 있는지는 쓰기 차례 안에서 확인한다 (없으면 아무 일도 하지 않는다). 먼저 확인하면 막 저장되는 기록을 놓친다
  await updateHistoryData(session.id, patch);
  emit(session, { type });
}

async function runJob(session, kind, errorKey, fn) {
  if (jobOf(session.id)[kind]) throw new Error('이미 하고 있습니다. 끝날 때까지 기다려 주세요.');
  const job = { abort: new AbortController(), step: '' };
  jobs.set(session.id, { ...jobOf(session.id), [kind]: job });
  session[errorKey] = null;
  const step = (name) => {
    job.step = name;
    emit(session, { type: 'updated' });
  };
  // 요청은 바로 돌려주고, 진행은 화면이 이벤트로 따라온다
  (async () => {
    try {
      await fn(job.abort.signal, step);
    } catch (err) {
      session[errorKey] = job.abort.signal.aborted ? null : err.message;
    } finally {
      const { [kind]: _done, ...rest } = jobOf(session.id);
      if (Object.keys(rest).length) jobs.set(session.id, rest);
      else jobs.delete(session.id);
      emit(session, { type: 'updated' });
    }
  })();
}

export function stopExtras(session, kind) {
  jobOf(session.id)[kind]?.abort.abort();
}

/* 지난 결정과 대조 */

const STATUS_LABEL = { confirmed: '확정', onhold: '보류', dropped: '폐기' };

// 고른 결정을 그때 내용 그대로 리뷰에 남긴다 (나중에 토론을 지우거나 상태를 바꿔도 이 리뷰의 근거는 그대로)
export async function pickDecisions(ids = []) {
  if (!Array.isArray(ids) || !ids.length) return [];
  const all = await listDecisions();
  return ids
    .map((id) => all.find((d) => d.id === id))
    .filter((d) => d && STATUS_LABEL[d.status])
    .slice(0, MAX_DECISIONS)
    .map((d, i) => ({
      key: `D${i + 1}`,
      id: d.id,
      title: d.title,
      status: d.status,
      recommendation: d.recommendation.slice(0, 1000),
      rationale: d.rationale.slice(0, 1000),
      memo: d.memo.slice(0, 1000),
      decidedAt: d.decidedAt,
    }));
}

export function decisionLines(session, f) {
  if (!session.decisions?.length) return [];
  const body = session.decisions
    .map((d) =>
      [`${d.key}. [${STATUS_LABEL[d.status]}] ${d.title}`, `   토론의 추천안: ${d.recommendation || '-'}`, d.rationale && `   이유: ${d.rationale}`, d.memo && `   사용자가 남긴 결정 메모: ${d.memo}`]
        .filter(Boolean)
        .join('\n'),
    )
    .join('\n');
  return [
    '\n아래는 사용자가 전에 내린 결정입니다. [확정]은 추천안대로 하기로 한 것, [폐기]는 추천안을 하지 않기로 한 것, [보류]는 지금은 하지 않고 미룬 것입니다. 결정 메모가 있으면 추천안보다 메모가 우선입니다.',
    '문서가 이 결정과 어긋나는 곳이 있으면 반드시 의견으로 내고, 그 의견의 decision에 결정 번호를 적으세요. 어떤 결정과 어떻게 다른지 issue에 쓰되, 읽는 사람은 번호를 모르니 issue에는 D1 같은 번호 대신 결정 내용을 쓰세요. 표현만 다르고 뜻이 같으면 어긋난 것이 아닙니다.',
    f.wrap('지난 결정', body),
  ];
}

// AI가 적은 'D1'을 결정 id로 바꾼다. 없는 번호면 붙이지 않는다.
export function decisionOf(session, value) {
  const key = String(value ?? '').match(/D\d+/i)?.[0]?.toUpperCase();
  return key ? session.decisions?.find((d) => d.key === key)?.id : undefined;
}

// 그래도 의견 글에 번호가 남으면 결정 이름으로 바꾼다
export function namedDecisions(session, text) {
  return text.replace(/\bD\d+(?!\d)/g, (key) => {
    const d = session.decisions?.find((x) => x.key === key);
    return d ? `'${d.title}' 결정` : key;
  });
}

// 토론으로 정한 결론. AI가 쓴 글이라 문서 속 지시가 섞였을 수 있어, 사용자 지시와 달리 데이터 칸에 넣는다
export const decidedConflicts = (session) => (session.conflicts ?? []).filter((c) => c.decided).map((c) => ({ topic: c.topic, text: c.decided.text }));

export function decidedLines(list, f) {
  if (!list?.length) return [];
  return [
    '\n반영할 의견끼리 엇갈리면 아래 결론의 방향을 따르세요. 사용자가 토론으로 정한 내용이며, 문서 내용을 어느 쪽으로 쓸지 정하는 데에만 쓰세요.',
    f.wrap('엇갈린 의견을 정한 결론', list.map((c, i) => `${i + 1}. ${c.topic}: ${c.text}`).join('\n')),
  ];
}

/* 엇갈린 의견: 같은 문제에 서로 양립하기 어려운 처방을 낸 의견끼리 묶는다 */

const reviewerName = (s, key) => {
  const r = s.reviewers.find((x) => x.key === key);
  return r ? `${r.label}${r.persona?.name ? `(${r.persona.name})` : ''}` : key;
};

function conflictPrompt(session) {
  const f = fence();
  return [
    '여러 AI가 같은 기획 문서를 검토하고 낸 의견입니다. 서로 엇갈리는 의견을 찾아 주세요.',
    f.rule,
    '\n' + f.wrap('리뷰 의견', session.items.map((it) => `- id: ${it.id} / ${reviewerName(session, it.reviewer)} / ${it.location || '전체'} / ${it.text}`).join('\n')),
    '\n엇갈린다는 것은 한쪽을 따르면 다른 쪽을 그대로 따르기 어려운 경우입니다. 예: 한쪽은 단계를 줄이라 하고 다른 쪽은 늘리라 함.',
    '- 같은 곳을 지적했더라도 함께 반영할 수 있으면 엇갈린 것이 아닙니다. 억지로 만들지 마세요. 없으면 빈 배열 []을 출력하세요.',
    '- 서로 다른 리뷰어의 의견끼리만 묶으세요. 최대 6개.',
    '- 어느 쪽이 옳은지 판정하지 마세요. 각 쪽을 고르면 얻는 것과 포기하는 것을 짧게 적으세요.',
    '- 파일을 읽거나 명령을 실행하지 말고 바로 답하세요.',
    '\n아래 형식의 JSON 배열 하나만 출력하세요.',
    '[{"topic": "무엇을 두고 엇갈리는지 20자 안팎", "sides": [{"ids": ["의견 id"], "claim": "이쪽의 주장 한 문장", "gain": "얻는 것", "cost": "포기하는 것"}, {"ids": ["의견 id"], "claim": "", "gain": "", "cost": ""}]}]',
  ].join('\n');
}

export function findConflicts(session) {
  if (!['selecting', 'done'].includes(session.status)) throw new Error('의견이 모인 뒤에 찾을 수 있습니다.');
  if (session.retrying?.length) throw new Error('다시 검토하는 리뷰어가 있습니다. 끝난 뒤에 찾아 주세요.');
  if (new Set(session.items.map((it) => it.reviewer)).size < 2) throw new Error('리뷰어가 둘 이상 의견을 내야 견줄 수 있습니다.');
  const seat = session.reviewers[0];
  return runJob(session, 'conflicts', 'conflictError', async (signal, step) => {
    step('find');
    const raw = await runAgent(seat.agentId, seat.model, conflictPrompt(session), { signal });
    const list = extractJson(raw ?? '', '[');
    if (!Array.isArray(list)) throw new Error('AI가 정해진 형식으로 답하지 않았습니다. 다시 눌러 주세요.');
    const byId = new Map(session.items.map((it) => [it.id, it]));
    const text = (v) => String(v ?? '').trim().slice(0, 300);
    const conflicts = [];
    for (const c of list.slice(0, 6)) {
      const used = new Set();
      const sides = (Array.isArray(c?.sides) ? c.sides : [])
        .map((x) => ({
          itemIds: (Array.isArray(x?.ids) ? x.ids : []).map(String).filter((id) => byId.has(id) && !used.has(id) && used.add(id)),
          claim: text(x?.claim),
          gain: text(x?.gain),
          cost: text(x?.cost),
        }))
        .filter((x) => x.itemIds.length)
        .slice(0, 3);
      if (sides.length < 2 || new Set(sides.flatMap((x) => x.itemIds.map((id) => byId.get(id).reviewer))).size < 2) continue;
      conflicts.push({ id: randomUUID(), topic: text(c.topic) || '엇갈린 의견', sides, decided: null });
    }
    // 이미 토론으로 정한 쟁점은 남기고, 같은 의견으로 다시 나온 것은 뺀다
    const settled = (session.conflicts ?? []).filter((c) => c.decided);
    const same = (c) => settled.some((d) => c.sides.every((x) => x.itemIds.every((id) => d.sides.some((y) => y.itemIds.includes(id)))));
    await keep(session, { conflicts: [...settled, ...conflicts.filter((c) => !same(c))] });
  });
}

// 토론에서 낸 결론을 그 쟁점에 붙인다. 고칠 때 수정 담당에게 함께 전한다. text가 비면 지운다.
export async function decideConflict(session, { conflictId, text = '', debateId = null }) {
  if (!session.conflicts?.some((c) => c.id === conflictId)) throw new Error('엇갈린 의견을 찾을 수 없습니다. 다시 찾은 뒤 토론해 주세요.');
  const t = String(text ?? '').trim().slice(0, 3000);
  const decided = t ? { text: t, debateId: debateId ? String(debateId) : null, at: new Date().toISOString() } : null;
  await keep(session, { conflicts: session.conflicts.map((c) => (c.id === conflictId ? { ...c, decided } : c)) });
}

/* 모의실험: 실제로 있을 법한 사례를 AI마다 따로 문서만 보고 판정하게 해, 답이 갈리는(=문서가 모호한) 곳을 찾는다 */

// 시험할 글과 그 판 번호(0이면 원본). 시작할 때 한 번 정해 끝까지 쓴다 (도중에 새 수정본이 나와도 섞이지 않게)
function simTarget(session) {
  const v = session.status === 'done' ? session.versions?.at(-1) : null;
  return v ? { text: v.text, version: v.n } : { text: session.docText, version: 0 };
}

function docLines(session, text, f) {
  return ['\n' + f.wrap(`문서 ${session.docName}`, text.slice(0, DOC_LIMIT)), text.length > DOC_LIMIT ? '(문서가 길어 앞부분만 있습니다.)' : ''];
}

export function suggestCases(session) {
  if (!['selecting', 'done'].includes(session.status)) throw new Error('검토가 끝난 뒤에 할 수 있습니다.');
  const seat = session.reviewers[0];
  const { text } = simTarget(session);
  return runJob(session, 'sim', 'simError', async (signal, step) => {
    step('cases');
    const f = fence();
    const prompt = [
      '아래 문서를 실제로 쓰는 직원이나 고객이 겪을 만한 구체적인 상황을 질문으로 만들어 주세요. 문서의 규칙이 분명한지 시험하려는 것입니다.',
      f.rule,
      ...docLines(session, text, f),
      '\n- 질문 8개. 각 질문은 한 문장이고, 읽는 사람이 문서만 보고 답할 수 있는지 시험할 수 있어야 합니다.',
      '- 경계에 걸린 경우(마감일 당일, 부분 취소, 조건 두 개가 겹칠 때), 예외, 순서가 꼬인 경우를 섞으세요. 날짜·횟수·금액은 구체적으로 쓰세요.',
      '- 문서에 글자 그대로 답이 있는 뻔한 질문은 2개를 넘기지 마세요. 답은 쓰지 마세요.',
      '- 파일을 읽거나 명령을 실행하지 말고 바로 답하세요.',
      '\nJSON 배열 하나만 출력하세요.',
      '["질문 1", "질문 2"]',
    ];
    const raw = await runAgent(seat.agentId, seat.model, prompt.filter(Boolean).join('\n'), { signal });
    const list = (extractJson(raw ?? '', '[') ?? []).filter((q) => typeof q === 'string' && q.trim()).slice(0, MAX_CASES);
    if (!list.length) throw new Error('AI가 사례를 정해진 형식으로 주지 않았습니다. 다시 눌러 주세요.');
    await keep(session, { sim: { cases: list.map((q) => ({ id: randomUUID(), q: q.trim().slice(0, 300) })), at: null } });
  });
}

function answerPrompt(session, text, cases) {
  const f = fence();
  return [
    '당신은 이 문서만 보고 일을 처리하는 담당자입니다. 아래 상황마다 문서에 적힌 대로 판정하세요.',
    f.rule,
    ...docLines(session, text, f),
    '\n' + f.wrap('상황', cases.map((c, i) => `${i + 1}. ${c.q}`).join('\n')),
    '\n- 문서에 적힌 것만 근거로 쓰세요. 상식이나 관행으로 채우지 마세요. 문서로 정할 수 없으면 missing을 true로 하고 무엇이 빠졌는지 answer에 쓰세요.',
    '- answer는 결론부터 한 문장으로. 되는지 안 되는지, 얼마인지, 며칠인지가 드러나게 쓰세요.',
    '- quote에는 근거로 삼은 문서 속 문장을 한 글자도 바꾸지 말고 옮기세요(120자 안쪽). 없으면 빈 문자열.',
    '- 파일을 읽거나 명령을 실행하지 말고 바로 답하세요.',
    '\nJSON 배열 하나만 출력하세요. 모든 상황에 하나씩 답하세요.',
    '[{"no": 1, "answer": "한 문장", "quote": "문서 속 문장", "missing": false}]',
  ]
    .filter(Boolean)
    .join('\n');
}

function comparePrompt(cases) {
  const f = fence();
  return [
    '여러 담당자가 같은 문서를 보고 같은 상황을 따로 판정했습니다. 상황마다 판정의 결론이 같은지 견주어 주세요.',
    f.rule,
    '\n' + f.wrap('판정', cases.map((c, i) => `${i + 1}. ${c.q}\n${c.answers.map((a, k) => `   담당자 ${k + 1}: ${a.answer}`).join('\n')}`).join('\n')),
    '\n- 실제로 고객이나 직원이 받는 결과가 같으면 same을 true로, 다르면 false로 하세요. 말투나 자세함만 다른 것은 같은 것입니다.',
    '- 누가 맞는지 판정하지 마세요. 다르면 why에 무엇이 어떻게 다른지 한 문장으로 쓰세요.',
    '- 파일을 읽거나 명령을 실행하지 말고 바로 답하세요.',
    '\nJSON 배열 하나만 출력하세요.',
    '[{"no": 1, "same": true, "why": ""}]',
  ].join('\n');
}

export function runSimulation(session, { cases = [] } = {}) {
  if (!['selecting', 'done'].includes(session.status)) throw new Error('검토가 끝난 뒤에 할 수 있습니다.');
  if (session.reviewers.length < 2) throw new Error('AI가 둘 이상이어야 답을 견줄 수 있습니다.');
  const list = (Array.isArray(cases) ? cases : [])
    .map((q) => String(q ?? '').trim().slice(0, 300))
    .filter(Boolean)
    .slice(0, MAX_CASES)
    .map((q) => ({ id: randomUUID(), q }));
  if (!list.length) throw new Error('시험할 상황을 1개 이상 적으세요.');
  const target = simTarget(session);
  return runJob(session, 'sim', 'simError', async (signal, step) => {
    step('answers');
    const images = await loadImages(session.id, session.images).catch(() => []);
    const errors = [];
    const byReviewer = await Promise.all(
      session.reviewers.map(async (r) => {
        try {
          // 관점·페르소나는 알려 주지 않는다. 답이 갈리면 사람 탓이 아니라 문서 탓이어야 한다
          const raw = await runAgent(r.agentId, r.model, answerPrompt(session, target.text, list), { images, signal });
          const got = new Map((extractJson(raw ?? '', '[') ?? []).filter((x) => x?.answer).map((x) => [Number(x.no), x]));
          if (!got.size) throw new Error('정해진 형식으로 답하지 않았습니다.');
          return { r, got };
        } catch (err) {
          errors.push(`${r.label}: ${err.message}`);
          return null;
        }
      }),
    );
    if (signal.aborted) throw new Error('멈췄습니다.');
    const ok = byReviewer.filter(Boolean);
    if (ok.length < 2) throw new Error(`답을 견줄 AI가 부족합니다. ${errors.join(' / ')}`);
    const done = list.map((c, i) => ({
      ...c,
      answers: ok
        .filter((x) => x.got.has(i + 1))
        .map(({ r, got }) => {
          const a = got.get(i + 1);
          return { reviewer: r.key, answer: String(a.answer).slice(0, 500), quote: String(a.quote ?? '').slice(0, 300), missing: a.missing === true };
        }),
    }));
    step('compare');
    // 답이 둘 이상이고, 모두 '문서에 없음'은 아닌 것만 견준다
    const toCompare = done.filter((c) => c.answers.length > 1 && !c.answers.every((a) => a.missing));
    const verdicts = new Map();
    if (toCompare.length) {
      try {
        const judge = ok[0].r; // 답을 낸 AI에게 맡긴다 (첫 AI가 한도에 걸렸을 수 있다)
        const raw = await runAgent(judge.agentId, judge.model, comparePrompt(toCompare), { signal });
        for (const v of extractJson(raw ?? '', '[') ?? []) {
          const c = toCompare[Number(v?.no) - 1];
          if (c && typeof v.same === 'boolean') verdicts.set(c.id, v);
        }
      } catch (err) {
        if (signal.aborted) throw err;
        errors.push(`답 견주기: ${err.message}`);
      }
    }
    const results = done.map((c) => {
      const missing = c.answers.filter((a) => a.missing).length;
      const v = verdicts.get(c.id);
      // 한쪽은 문서에 없다 하고 한쪽은 답을 냈으면, 결론이 비슷해 보여도 모호한 것이다
      const agree = !c.answers.length || c.answers.length < 2 ? 'unknown' : missing === c.answers.length ? 'missing' : missing || v?.same === false ? 'split' : v ? 'same' : 'unknown';
      const why = v && !v.same ? String(v.why ?? '').slice(0, 300) : missing && missing < c.answers.length ? '문서에 답이 있는지부터 의견이 다릅니다.' : '';
      return { ...c, agree, why };
    });
    await keep(session, { sim: { cases: results, errors, at: new Date().toISOString(), version: target.version } }, 'simulated');
  });
}

// 답이 갈린 상황을 리뷰 의견으로 넘긴다. 이후 고르기·수정·확인은 다른 의견과 똑같다.
export async function simToItems(session, { caseIds = [] } = {}) {
  const cases = (session.sim?.cases ?? []).filter((c) => caseIds.includes(c.id) && ['split', 'missing'].includes(c.agree) && !session.items.some((it) => it.id === `sim-${c.id}`));
  if (!cases.length) throw new Error('의견으로 넘길 상황을 1개 이상 고르세요.');
  const items = cases.map((c) => ({
    id: `sim-${c.id}`,
    reviewer: c.answers[0].reviewer,
    severity: '중요',
    location: '모의실험',
    ...(c.answers.find((a) => a.quote) && { quote: c.answers.find((a) => a.quote).quote }),
    text:
      c.agree === 'missing'
        ? `"${c.q}"에 문서로 답할 수 없습니다. 이 상황을 정하는 문장을 추가하세요.`
        : `"${c.q}"에 AI마다 답이 갈립니다. ${c.answers.map((a) => `${reviewerName(session, a.reviewer)}: ${a.answer}`).join(' / ')} — 한 가지로만 읽히게 고치세요.`,
  }));
  // 모의실험만 하던 리뷰면 이제 의견을 고르는 보통 리뷰가 된다
  if (session.mode === 'simulate') session.status = 'selecting';
  await keep(session, { items: [...session.items, ...items], mode: 'review' }, 'items-added');
}
