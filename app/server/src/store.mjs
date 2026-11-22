// 기록과 관점(페르소나)을 이 PC의 ~/.ai-council 폴더에 저장한다.
// 링크 공유는 share.mjs가 맡는다.
import { readFileSync, rmSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// GRUSOOP_DATA_DIR: 시험용으로 다른 폴더에 저장할 때 (기본은 ~/.ai-council)
export const ROOT = process.env.GRUSOOP_DATA_DIR ?? path.join(os.homedir(), '.ai-council');
const HISTORY = path.join(ROOT, 'history');
const PERSONAS = path.join(ROOT, 'personas.json');
const LIVE = path.join(ROOT, 'live');
const TEMPLATES = path.join(ROOT, 'templates.json');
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
  await mkdir(ROOT, { recursive: true });
  await writeFile(RESTART, JSON.stringify({ ...marker, at: new Date().toISOString() }));
}

// 앱이 꺼지는 중이면 더는 기록을 쓰지 않는다. 끄면서 멈춘 AI의 '실패' 결과가 진행 중이던 기록을 덮지 않게 한다.
let closing = false;
export function closeStore() {
  closing = true;
}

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
  await mkdir(ROOT, { recursive: true });
  await writeFile(PERSONAS, JSON.stringify(list, null, 2));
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
  await mkdir(ROOT, { recursive: true });
  await writeFile(TEMPLATES, JSON.stringify(list, null, 2));
}

// 앱 설정: 처음 실행 안내를 마쳤는지, 기본으로 쓸 메인 AI, CLI 채팅 작업 폴더를 만들 위치(null이면 기본 위치),
// 에이전트 열기 방식(agentView: 'chat' | 'terminal', agentViews: AI별로 다르게 정한 것),
// 앱 안 터미널을 오래 안 쓰면 끝낼 시간(terminalIdleMinutes, 0이면 끄지 않음)
const DEFAULT_SETTINGS = { onboarded: false, mainAgent: null, workspaceRoot: null, agentView: 'chat', agentViews: {}, terminalIdleMinutes: 30 };

export async function getSettings() {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(await readFile(SETTINGS, 'utf8')) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function saveSettings(patch) {
  const next = { ...(await getSettings()), ...patch };
  await mkdir(ROOT, { recursive: true });
  await writeFile(SETTINGS, JSON.stringify(next, null, 2));
  return next;
}

export async function saveHistory(session, { title, meta, data }) {
  if (closing) return;
  await mkdir(HISTORY, { recursive: true });
  // 진행 중에 이름을 바꿨으면 그 이름을 쓴다
  const record = { id: session.id, kind: session.kind, createdAt: session.createdAt, title: session.title ?? title, meta, data };
  await writeFile(path.join(HISTORY, `${session.id}.json`), JSON.stringify(record, null, 2));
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
        const r = JSON.parse(await readFile(path.join(HISTORY, f), 'utf8'));
        return { id: r.id, kind: r.kind, createdAt: r.createdAt, title: r.title, meta: r.meta, agents: seatAgents(r.data) };
      }),
  );
  return records.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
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
export async function updateHistoryData(id, patch) {
  const record = await getHistory(id);
  if (!record || closing) return false;
  record.data = { ...record.data, ...patch };
  await writeFile(path.join(HISTORY, `${id}.json`), JSON.stringify(record, null, 2));
  return true;
}

export async function renameHistory(id, title) {
  const record = await getHistory(id);
  if (!record || closing) return false;
  record.title = title;
  await writeFile(path.join(HISTORY, `${id}.json`), JSON.stringify(record, null, 2));
  return true;
}

export async function deleteHistory(id) {
  if (!/^[\w-]+$/.test(id)) return;
  await rm(path.join(HISTORY, `${id}.json`), { force: true });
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
    await mkdir(LIVE, { recursive: true });
    await writeFile(`${file}.tmp`, body);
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

export async function saveImages(sessionId, images = [], start = 0) {
  if (!images.length) return [];
  if (images.length > MAX_IMAGES) throw new Error(`이미지는 ${MAX_IMAGES}장까지 첨부할 수 있습니다.`);
  const dir = path.join(IMAGES, sessionId);
  await mkdir(dir, { recursive: true });
  const saved = [];
  for (const [i, img] of images.entries()) {
    const ext = String(img.name ?? '').toLowerCase().split('.').pop();
    const mediaType = IMAGE_TYPES[ext];
    if (!mediaType) throw new Error(`이미지 형식이 아닙니다: ${img.name}`);
    const buf = Buffer.from(img.base64, 'base64');
    if (buf.length > MAX_IMAGE_BYTES) throw new Error(`이미지가 너무 큽니다(5MB까지): ${img.name}`);
    const file = `${start + i + 1}.${ext}`;
    await writeFile(path.join(dir, file), buf);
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
  await mkdir(ROOT, { recursive: true });
  await writeFile(INTEGRATIONS, JSON.stringify(value, null, 2), { mode: 0o600 });
}
