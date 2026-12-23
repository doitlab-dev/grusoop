// 기록과 관점(페르소나)을 이 PC의 ~/.ai-council 폴더에 저장한다.
// 링크 공유는 share.mjs가 맡는다.
import { readFileSync, rmSync } from 'node:fs';
import { chmod, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// GRUSOOP_DATA_DIR: 시험용으로 다른 폴더에 저장할 때 (기본은 ~/.ai-council)
export const ROOT = process.env.GRUSOOP_DATA_DIR ?? path.join(os.homedir(), '.ai-council');
const HISTORY = path.join(ROOT, 'history');
const PERSONAS = path.join(ROOT, 'personas.json');
const LIVE = path.join(ROOT, 'live');
const TEMPLATES = path.join(ROOT, 'templates.json');
const ROLES = path.join(ROOT, 'roles.json');
const PRESETS = path.join(ROOT, 'presets.json');
const IMAGES = path.join(ROOT, 'images');
const INTEGRATIONS = path.join(ROOT, 'integrations.json');
const SETTINGS = path.join(ROOT, 'settings.json');
const RESTART = path.join(ROOT, 'restart.json');

// 앱 업데이트로 다시 시작할 때: 끄기 직전에 진행 중이던 작업과 보던 화면을 적어 두고, 다시 켜지면 한 번만 읽는다.
// 10분이 지난 표시는 업데이트가 실패했거나 사용자가 나중에 켠 것이므로 쓰지 않는다.
export const restartMarker = (() => {
  try {
    const m = JSON.parse(readFileSync(RESTART, 'utf8'));
    rmSync(RESTART, { force: true });
    return Date.now() - Date.parse(m.at) < 10 * 60_000 ? { ids: [], ...m } : null;
  } catch {
    return null;
  }
})();

export async function saveRestartMarker(marker) {
  await writeJsonAtomic(RESTART, JSON.stringify({ ...marker, at: new Date().toISOString() }));
}

// JSON 파일 쓰기: 임시 파일에 다 쓴 뒤 이름을 바꿔, 쓰는 중에 꺼져도 파일이 반쯤 깨지지 않게 한다.
// 같은 파일의 읽고-고치고-쓰기는 순서대로 처리해 동시에 온 변경이 서로 덮지 않게 한다.
const fileQueues = new Map();

export function queueFile(file, task) {
  const next = (fileQueues.get(file) ?? Promise.resolve()).catch(() => {}).then(task);
  const tail = next.catch(() => {});
  fileQueues.set(file, tail);
  tail.then(() => fileQueues.get(file) === tail && fileQueues.delete(file));
  return next;
}

// 기록·설정은 이 PC 사용자만 읽게 한다 (폴더 0700, 파일 0600). Windows는 권한 방식이 달라 건너뛴다.
export const PRIVATE_FILE = { mode: 0o600 };
const PRIVATE_DIR = { recursive: true, mode: 0o700 };

export async function writeJsonAtomic(file, value, options) {
  await mkdir(path.dirname(file), PRIVATE_DIR);
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmp, typeof value === 'string' ? value : JSON.stringify(value, null, 2), { ...PRIVATE_FILE, ...options });
  try {
    await rename(tmp, file);
  } catch (err) {
    await rm(tmp, { force: true });
    throw err;
  }
}

// 앱이 꺼지는 중이면 더는 기록을 쓰지 않는다. 끄면서 멈춘 AI의 '실패' 결과가 진행 중이던 기록을 덮지 않게 한다.
let closing = false;
export function closeStore() {
  closing = true;
}

// 앱을 켤 때 한 번: 예전 버전이 기본 권한으로 만든 데이터 폴더·파일을 이 PC 사용자만 읽게 바꾼다 (실패는 무시)
async function lockDown(dir) {
  await chmod(dir, 0o700).catch(() => {});
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) await lockDown(p);
    else if (e.isFile()) await chmod(p, 0o600).catch(() => {});
  }
}
if (process.platform !== 'win32') mkdir(ROOT, PRIVATE_DIR).then(() => lockDown(ROOT)).catch(() => {});

const DEFAULT_PERSONAS = [
  { id: 'business', name: '사업 관점', description: '수익성, 시장, 경쟁사 대비 차별점을 중심으로 판단합니다.' },
  { id: 'user', name: '사용자 관점', description: '사용 흐름, 불편한 지점, 누락된 시나리오를 중심으로 판단합니다.' },
  { id: 'dev', name: '개발자 관점', description: '구현 가능성, 일정, 기술 리스크, 예외 케이스를 중심으로 판단합니다.' },
  { id: 'devil', name: '반대 의견 담당', description: '일부러 약점을 찾고 전제를 의심하며 반박합니다.' },
];

export async function getPersonas() {
  try {
    return JSON.parse(await readFile(PERSONAS, 'utf8'));
  } catch {
    return DEFAULT_PERSONAS;
  }
}

export async function savePersonas(list) {
  await queueFile(PERSONAS, () => writeJsonAtomic(PERSONAS, list));
}

// 페르소나: 참가자·리뷰어가 어떤 역할과 성향으로 판단하는지 (관점은 '무엇을 중심으로', 페르소나는 '누구로서')
const role = (id, name, title, expertise, tendency, guide = '') => ({ id, name, title, career: '', expertise, tendency, guide });
const DEFAULT_ROLES = [
  role('ceo', 'CEO', '대표', '사업 전략, 투자 우선순위', '큰 그림과 회사 목표에 맞는지를 먼저 보고, 하지 않을 일을 분명히 정한다.'),
  role('cfo', 'CFO', '재무 책임자', '비용, 수익 구조, 손익', '숫자로 말하고, 투자 대비 효과와 비용 리스크를 따진다.'),
  role('cto', 'CTO', '기술 책임자', '아키텍처, 기술 부채, 팀 역량', '장기 유지보수와 확장성, 기술 선택의 리스크를 따진다.'),
  role('pm', '프로덕트 매니저', 'PM', '요구사항, 우선순위, 일정', '사용자 문제와 비즈니스 목표 사이에서 범위와 우선순위를 정한다.'),
  role('ux', 'UX 디자이너', '디자이너', '사용 흐름, 정보 구조, 접근성', '사용자가 실제로 겪을 흐름과 헷갈리는 지점을 먼저 본다.'),
  role('senior-dev', '시니어 개발자', '개발자', '구현, 예외 처리, 성능', '구현 가능성과 예외 케이스, 일정 리스크를 구체적으로 짚는다.'),
  role('security', '보안 전문가', '보안 담당', '개인정보, 권한, 보안 위협', '최악의 경우를 가정하고 개인정보와 권한 문제를 먼저 찾는다.'),
  role('qa', 'QA', '품질 담당', '테스트, 엣지 케이스, 회귀', '빠진 시나리오와 테스트할 수 없는 요구사항을 찾는다.'),
  role('marketing', '마케팅 전문가', '마케터', '포지셔닝, 메시지, 채널', '고객에게 어떻게 설명하고 팔지, 경쟁 대비 무엇이 다른지 본다.'),
  role('end-user', '일반 사용자', '처음 쓰는 사용자', '사용 경험', '전문 용어 없이, 처음 쓰는 사람이 이해하고 쓸 수 있는지만 본다.'),
  role('critic', '비판적 검토자', '검토자', '논리, 전제, 근거', '전제와 근거를 의심하고, 반대 사례를 들어 약점을 드러낸다.'),
];

export async function getRoles() {
  try {
    return JSON.parse(await readFile(ROLES, 'utf8'));
  } catch {
    return DEFAULT_ROLES;
  }
}

export async function saveRoles(list) {
  await queueFile(ROLES, () => writeJsonAtomic(ROLES, list));
}

// 참가자·리뷰어에게 줄 관점과 페르소나 지시 (토론·리뷰 프롬프트에 함께 넣는다)
export function seatGuide(seat) {
  const r = seat?.role;
  const lines = [];
  if (r?.name) {
    const who = [r.title, r.career && `경력 ${r.career}`, r.expertise && `전문 분야: ${r.expertise}`].filter(Boolean).join(', ');
    lines.push(`당신의 페르소나(역할): ${r.name}${who ? ` (${who})` : ''}`);
    if (r.tendency) lines.push(`판단 성향: ${r.tendency}`);
    if (r.guide) lines.push(`행동 지침: ${r.guide}`);
    lines.push('페르소나는 판단 방식을 정하는 설정일 뿐입니다. 실제로 겪은 경험이나 자격, 조사 결과를 지어내 말하지 마세요.');
  }
  if (seat?.persona) lines.push(`당신의 관점: ${seat.persona.name} — ${seat.persona.description}`);
  return lines.join('\n');
}

// 리뷰 요청 템플릿: 자주 쓰는 요청 사항과, 함께 쓸 리뷰어 관점(personaIds, 리뷰어 순서대로)
const DEFAULT_TEMPLATES = [
  {
    id: 'release',
    name: '출시 전 최종 검토',
    request: '출시 전 마지막 검토입니다. 예외 케이스, 누락된 시나리오, 일정 리스크를 중점적으로 봐주세요.',
    personaIds: ['dev', 'user'],
  },
  {
    id: 'policy',
    name: '정책 충돌 확인',
    request: '문서 안에서 정책·수치·용어가 서로 어긋나는 곳을 찾아 주세요. 어느 쪽으로 맞출지 결정이 필요한 부분은 따로 표시해 주세요.',
    personaIds: ['business', 'devil'],
  },
  {
    id: 'screen-vs-policy',
    name: '화면정의서·정책서 대조',
    request: '화면정의서와 정책서 내용이 일치하는지 대조해 주세요. 화면에만 있거나 정책에만 있는 항목을 찾아 주세요.',
    personaIds: ['dev', 'user'],
  },
  {
    id: 'draft',
    name: '초안 방향 검토',
    request: '아직 초안입니다. 세부 문구보다 목표, 대상 사용자, 핵심 기능의 방향이 맞는지 봐주세요.',
    personaIds: ['business', 'user'],
  },
];

export async function getTemplates() {
  try {
    return JSON.parse(await readFile(TEMPLATES, 'utf8'));
  } catch {
    return DEFAULT_TEMPLATES;
  }
}

export async function saveTemplates(list) {
  await queueFile(TEMPLATES, () => writeJsonAtomic(TEMPLATES, list));
}

// AI 조합 프리셋: 자주 쓰는 참가자 구성(AI·모델·관점·페르소나)과 토론 설정을 이름 붙여 저장한다
export async function getPresets() {
  try {
    const list = JSON.parse(await readFile(PRESETS, 'utf8'));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export async function savePresets(list) {
  await queueFile(PRESETS, () => writeJsonAtomic(PRESETS, list));
}

// 앱 설정: 처음 실행 안내를 마쳤는지, 기본으로 쓸 메인 AI, CLI 채팅 작업 폴더를 만들 위치(null이면 기본 위치),
// 에이전트 열기 방식(agentView: 'chat' | 'terminal', agentViews: AI별로 다르게 정한 것),
// 앱 안 터미널을 오래 안 쓰면 끝낼 시간(terminalIdleMinutes, 0이면 끄지 않음),
// AI CLI 업데이트(cliUpdates: 'off' | 'notify' | 'auto')
const DEFAULT_SETTINGS = { onboarded: false, mainAgent: null, workspaceRoot: null, agentView: 'chat', agentViews: {}, terminalIdleMinutes: 30, cliUpdates: 'notify' };

export async function getSettings() {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(await readFile(SETTINGS, 'utf8')) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(patch) {
  return queueFile(SETTINGS, async () => {
    const next = { ...(await getSettings()), ...patch };
    await writeJsonAtomic(SETTINGS, next);
    return next;
  });
}

export async function saveHistory(session, { title, meta, data }) {
  if (closing) return;
  // 진행 중에 이름을 바꿨으면 그 이름을 쓴다
  const record = { id: session.id, kind: session.kind, createdAt: session.createdAt, title: session.title ?? title, meta, data };
  const file = path.join(HISTORY, `${session.id}.json`);
  await queueFile(file, () => writeJsonAtomic(file, record));
}

export async function listHistory() {
  let files = [];
  try {
    files = await readdir(HISTORY);
  } catch {
    return [];
  }
  const records = await Promise.all(
    files
      .filter((f) => f.endsWith('.json'))
      .map(async (f) => {
        // 깨진 파일 하나 때문에 기록 목록 전체가 안 보이지 않게, 읽지 못한 파일은 건너뛴다
        try {
          const r = JSON.parse(await readFile(path.join(HISTORY, f), 'utf8'));
          if (!r?.id) return null;
          return { id: r.id, kind: r.kind, createdAt: String(r.createdAt ?? ''), title: r.title, meta: r.meta, agents: seatAgents(r.data), ...(ideationWaiting(r) && { waiting: true }) };
        } catch {
          return null;
        }
      }),
  );
  return records.filter(Boolean).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

// 아직 정리하지 않은 아이데이션 (마지막 말이 정리가 아니면 이어서 이야기할 수 있다 — 홈의 '이어 하기')
function ideationWaiting(r) {
  const list = r.kind === 'ideation' && Array.isArray(r.data?.messages) ? r.data.messages : null;
  return Boolean(list?.length) && list[list.length - 1]?.from !== 'wrap';
}

// 기록에 참여한 AI (토론 참가자, 리뷰어, 문서를 고친 AI, 채팅에서 답한 AI). 같은 AI는 한 번만.
export function seatAgents(data) {
  const seats = [...(data?.participants ?? []), ...(data?.reviewers ?? []), data?.revised?.editor, ...(data?.seats ?? [])];
  const seen = new Map();
  for (const s of seats) {
    if (s?.agentId && !seen.has(s.agentId)) seen.set(s.agentId, { id: s.agentId, label: s.label ?? s.agentId });
  }
  return [...seen.values()];
}

// 저장된 기록의 본문 일부를 바꾼다 (토론 초안 비교 결과를 붙일 때 등)
export function updateHistoryData(id, patch) {
  return editHistory(id, (record) => {
    record.data = { ...record.data, ...patch };
  });
}

export function renameHistory(id, title) {
  return editHistory(id, (record) => {
    record.title = title;
  });
}

function editHistory(id, change) {
  if (!/^[\w-]+$/.test(id)) return Promise.resolve(false);
  const file = path.join(HISTORY, `${id}.json`);
  return queueFile(file, async () => {
    const record = await getHistory(id);
    if (!record || closing) return false;
    change(record);
    await writeJsonAtomic(file, record);
    return true;
  });
}

export async function deleteHistory(id) {
  if (!/^[\w-]+$/.test(id)) return;
  const file = path.join(HISTORY, `${id}.json`);
  await queueFile(file, () => rm(file, { force: true }));
  await rm(path.join(IMAGES, id), { recursive: true, force: true });
  await dropLive(id);
}

export async function getHistory(id) {
  if (!/^[\w-]+$/.test(id)) return null;
  try {
    return JSON.parse(await readFile(path.join(HISTORY, `${id}.json`), 'utf8'));
  } catch {
    return null;
  }
}

// 진행 중인 토론·리뷰를 바뀔 때마다 live 폴더에 적어 둔다. 앱이 꺼져도 다시 켜면 이어서 볼 수 있다.
// 같은 세션의 쓰기는 순서대로 처리해 오래된 내용이 새 내용을 덮지 않게 한다.
const liveWrites = new Map();

function queueLive(id, task) {
  const next = (liveWrites.get(id) ?? Promise.resolve()).then(task).catch(() => {});
  liveWrites.set(id, next);
  return next;
}

export function saveLive(session) {
  if (closing) return Promise.resolve();
  const { listeners, abort, ...rest } = session;
  const body = JSON.stringify(rest);
  const file = path.join(LIVE, `${session.id}.json`);
  return queueLive(session.id, async () => {
    await mkdir(LIVE, PRIVATE_DIR);
    await writeFile(`${file}.tmp`, body, PRIVATE_FILE);
    await rename(`${file}.tmp`, file);
  });
}

export function dropLive(id) {
  if (closing) return Promise.resolve();
  return queueLive(id, () => rm(path.join(LIVE, `${id}.json`), { force: true }));
}

export async function loadLive(kind) {
  let files = [];
  try {
    files = await readdir(LIVE);
  } catch {
    return [];
  }
  const sessions = await Promise.all(
    files
      .filter((f) => f.endsWith('.json'))
      .map((f) => readFile(path.join(LIVE, f), 'utf8').then(JSON.parse).catch(() => null)),
  );
  return sessions.filter((s) => s?.kind === kind);
}

// 첨부 이미지: 세션 파일이 커지지 않게 이미지는 따로 두고, 세션에는 이름과 형식만 남긴다
// start: 같은 세션에 여러 번 첨부할 때(채팅) 앞서 저장한 이미지 수. 파일 이름이 겹치지 않게 그 다음 번호부터 쓴다.
const IMAGE_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
const MAX_IMAGES = 6;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
// 한 세션(채팅·토론·리뷰)에 쌓이는 이미지 상한. 채팅에서 계속 붙여 넣어도 디스크를 채우지 않게 한다.
const MAX_SESSION_IMAGES = 30;
const MAX_SESSION_IMAGE_BYTES = 100 * 1024 * 1024;

async function sessionImageUsage(dir) {
  let count = 0;
  let bytes = 0;
  const names = await readdir(dir).catch(() => []);
  for (const name of names) {
    if (!/^\d+\.\w+$/.test(name)) continue; // 원본 파일(source.*)은 따로 센다
    count += 1;
    bytes += (await stat(path.join(dir, name)).catch(() => ({ size: 0 }))).size;
  }
  return { count, bytes };
}

export async function saveImages(sessionId, images = [], start = 0) {
  if (!images.length) return [];
  if (images.length > MAX_IMAGES) throw new Error(`이미지는 ${MAX_IMAGES}장까지 첨부할 수 있습니다.`);
  const dir = path.join(IMAGES, sessionId);
  await mkdir(dir, PRIVATE_DIR);
  const bufs = images.map((img) => {
    const ext = String(img.name ?? '').toLowerCase().split('.').pop();
    if (!IMAGE_TYPES[ext]) throw new Error(`이미지 형식이 아닙니다: ${img.name}`);
    const buf = Buffer.from(String(img.base64 ?? ''), 'base64');
    if (buf.length > MAX_IMAGE_BYTES) throw new Error(`이미지가 너무 큽니다(5MB까지): ${img.name}`);
    return { img, ext, buf };
  });
  const used = await sessionImageUsage(dir);
  const adding = bufs.reduce((n, b) => n + b.buf.length, 0);
  if (used.count + bufs.length > MAX_SESSION_IMAGES) throw new Error(`이미지는 한 대화에 ${MAX_SESSION_IMAGES}장까지 붙일 수 있습니다. 새 대화에서 이어 가세요.`);
  if (used.bytes + adding > MAX_SESSION_IMAGE_BYTES) throw new Error('이 대화에 붙인 이미지가 너무 많습니다(모두 합쳐 100MB까지). 새 대화에서 이어 가세요.');
  const saved = [];
  for (const [i, { img, ext, buf }] of bufs.entries()) {
    const mediaType = IMAGE_TYPES[ext];
    const file = `${start + i + 1}.${ext}`;
    await writeFile(path.join(dir, file), buf, PRIVATE_FILE);
    saved.push({ name: img.name, file, mediaType });
  }
  return saved;
}

// AI에게 보낼 때 이미지 내용을 읽는다
export async function loadImages(sessionId, images = []) {
  return Promise.all(
    images.map(async (img) => ({
      name: img.name,
      mediaType: img.mediaType,
      base64: (await readFile(path.join(IMAGES, sessionId, img.file))).toString('base64'),
    })),
  );
}

// 리뷰한 원본 파일 그대로 (CLI가 원래 형식대로 고칠 복사본을 여기서 만든다). 이미지와 같은 폴더에 두어 기록을 지울 때 함께 지워진다.
const MAX_SOURCE_BYTES = 50 * 1024 * 1024;

export async function saveSource(sessionId, { name, base64 }) {
  const ext = path.extname(String(name ?? '')).toLowerCase().replace(/[^.\w]/g, '');
  const buf = Buffer.from(base64, 'base64');
  if (!buf.length || buf.length > MAX_SOURCE_BYTES) return null;
  const dir = path.join(IMAGES, sessionId);
  await mkdir(dir, PRIVATE_DIR);
  const file = `source${ext}`;
  await writeFile(path.join(dir, file), buf, PRIVATE_FILE);
  return { name, file, size: buf.length };
}

export function sourceFile(sessionId, file) {
  if (!/^[\w-]+$/.test(sessionId) || !/^source(\.\w+)?$/.test(file)) throw new Error('원본 파일 정보가 올바르지 않습니다.');
  return path.join(IMAGES, sessionId, file);
}

export function imagePath(sessionId, file) {
  if (!/^[\w-]+$/.test(sessionId) || !/^\d+\.\w+$/.test(file)) return null;
  return path.join(IMAGES, sessionId, file);
}

// 업무 도구 연동 설정 (Atlassian, Notion). 토큰은 이 PC에만 둔다.
export async function getIntegrations() {
  try {
    return JSON.parse(await readFile(INTEGRATIONS, 'utf8'));
  } catch {
    return {};
  }
}

export async function saveIntegrations(value) {
  await queueFile(INTEGRATIONS, () => writeJsonAtomic(INTEGRATIONS, value, { mode: 0o600 }));
}
