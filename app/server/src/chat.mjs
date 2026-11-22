// CLI 채팅: 고른 AI CLI와 한 사람이 주고받는 대화.
// 쓰기 모드를 지원하는 AI(Claude, Codex)는 채팅마다 둔 작업 폴더에서 실행되어, 그 폴더 안에서만 문서를 만들고 고친다.
// 쓰기 모드는 CLI 자체 세션을 이어 가므로(resume) 앞선 대화를 CLI가 기억한다. AI를 바꾸면 새 세션에 지금까지의 대화를 넘긴다.
// 나머지 AI는 대화만 한다. 앞선 대화를 기억하지 못하므로 보낼 때마다 지금까지의 대화를 함께 넘긴다.
// CLI 출력은 실시간으로 화면에 보내고(live), 답이 끝나면 실행 명령·생각·단계를 답에 붙여 저장한다(run).
// 대화가 오갈 때마다 기록 파일에 바로 저장한다. 그래서 토론과 달리 '끝남' 상태가 없다.
import { spawn } from 'node:child_process';
import { mkdir, readdir, readFile, realpath, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { canWrite, runAgent, runWorkspaceAgent, terminalCommand, WORK_TMP } from './agents.mjs';
import { openTerminal } from './system.mjs';
import { chatTerminal, killChatTerminals, startTerminal } from './terminal.mjs';
import { randomUUID } from 'node:crypto';
import { broadcast, createSession, emit, revive } from './hub.mjs';
import { dropLive, getHistory, getSettings, loadImages, loadLive, saveHistory, saveImages, seatAgents } from './store.mjs';

const chats = new Map();

// 채팅 작업 폴더를 만드는 기본 위치 (GRUSOOP_WORKSPACE_DIR: 시험용으로 다른 곳에 만들 때)
// 사용자가 설정에서 바꾸면(settings.workspaceRoot) 그 아래에 만든다.
export const WORKSPACE_DEFAULT = process.env.GRUSOOP_WORKSPACE_DIR ?? path.join(os.homedir(), 'Grusoop', '작업');

// 답을 기다리던 중에 앱이 꺼진 채팅: 보낸 말까지는 기록에 있으니 진행 중 파일만 지운다
for (const saved of await loadLive('chat')) dropLive(saved.id);

// 앞선 대화는 이 길이까지만 넘긴다 (넘치면 오래된 말부터 뺀다)
const MAX_HISTORY_CHARS = 60000;

export async function loadChat(id) {
  const live = chats.get(id);
  if (live) return live;
  const rec = await getHistory(id);
  if (!rec || rec.kind !== 'chat') return null;
  const session = {
    ...revive({ id: rec.id, kind: 'chat', createdAt: rec.createdAt, events: [] }),
    title: rec.title,
    seat: rec.data.seat,
    messages: rec.data.messages ?? [],
    workspace: rec.data.workspace ?? null,
    cli: rec.data.cli ?? null,
    mode: rec.data.mode ?? 'chat',
    termUsed: rec.data.termUsed ?? {},
    status: 'idle',
  };
  session.events = session.messages.map((message) => ({ type: 'message', message, at: message.at }));
  chats.set(id, session);
  return session;
}

// 앱 업데이트로 다시 켜졌으면 업데이트 직전에 답을 기다리던 채팅에 다시 답하게 한다
export async function resumeAfterRestart(ids = []) {
  for (const id of ids) {
    const s = await loadChat(id).catch(() => null);
    if (!s || s.status === 'running' || s.messages.at(-1)?.role !== 'user') continue;
    s.status = 'running';
    reply(s);
  }
}

// 답을 쓰는 중인 CLI를 끝낸다. 그때까지 나온 답은 남긴다.
export function stopChat(session) {
  session.abort?.abort();
}

export function chatInfo(s) {
  return { id: s.id, title: s.title, seat: s.seat, messages: s.messages, status: s.status, createdAt: s.createdAt, workspace: s.workspace, mode: s.mode ?? 'chat' };
}

// AI가 지금 답을 쓰고 있는 채팅
export function busyChats() {
  return [...chats.values()].filter((s) => s.status === 'running').map((s) => ({ id: s.id, title: s.title }));
}

// 답을 기다리는 채팅 (사이드바에 '진행 중'으로 보인다)
export function runningChats() {
  return [...chats.values()]
    .filter((s) => s.status === 'running')
    .map((s) => ({ ...historyEntry(s), running: true }));
}

function historyEntry(s) {
  return { id: s.id, kind: 'chat', createdAt: s.createdAt, title: s.title, meta: meta(s), agents: seatAgents({ seats: usedSeats(s) }) };
}

const meta = (s) => {
  const count = s.messages.filter((m) => m.role !== 'error').length;
  return count || s.mode !== 'terminal' ? `${s.seat.label} · 메시지 ${count}개` : `${s.seat.label} · 터미널`;
};

// 대화 중에 AI를 바꿨으면 답한 AI가 여럿이다
function usedSeats(s) {
  return [s.seat, ...s.messages.filter((m) => m.role === 'assistant').map((m) => m.seat)];
}

export function renameChat(id, title) {
  const s = chats.get(id);
  if (!s) return false;
  s.title = title;
  emit(s, { type: 'renamed', title });
  return true;
}

export function forgetChat(id) {
  const s = chats.get(id);
  if (s?.status === 'running') throw new Error('답을 기다리는 채팅은 지울 수 없습니다. 답이 온 뒤에 지우세요.');
  killChatTerminals(id);
  chats.delete(id);
}

// workspace: 사용자가 고른 작업 폴더. 없으면 기본 위치 아래에 채팅 이름으로 만든다(처음 쓸 때).
// mode: 'terminal'이면 첫 메시지 없이 만들고, 화면이 앱 안 터미널을 연다.
export async function startChat({ seat, text, images = [], workspace, mode = 'chat' }) {
  if (!seat?.agentId) throw new Error('대화할 AI를 고르세요.');
  const terminal = mode === 'terminal';
  if (!terminal && !text?.trim()) throw new Error('보낼 말을 입력하세요.');
  const title = terminal ? `${seat.label} 터미널` : text.trim().split('\n')[0].slice(0, 60);
  const session = createSession('chat', { title, seat, messages: [], status: 'idle', cli: null, mode: terminal ? 'terminal' : 'chat', termUsed: {} });
  session.workspace = workspace ? await checkFolder(workspace) : await defaultFolder(title, session.id);
  chats.set(session.id, session);
  if (terminal) {
    await mkdir(session.workspace, { recursive: true });
    await save(session);
  } else await send(session, { text, images });
  return session;
}

// 앱 안 터미널을 연다. Claude는 채팅과 같은 세션을 쓰도록 새 세션 id를 정해 두고(--session-id), 다음 채팅 메시지가 그 세션을 이어 간다.
// 채팅으로 쓴 적 없는 AI를 다시 열면 이 폴더의 마지막 세션을 이어 간다.
export async function openAppTerminal(session, seat = session.seat, { cols, rows } = {}) {
  if (!session.workspace) throw new Error('이 채팅에는 작업 폴더가 없습니다.');
  if (session.status === 'running') throw new Error('채팅 답을 기다리는 중입니다. 답이 온 뒤에 터미널을 여세요.');
  await mkdir(session.workspace, { recursive: true });
  const id = seat.agentId;
  const resume = session.cli?.agentId === id ? session.cli.id : null;
  const newSession = !resume && !session.termUsed?.[id] && id === 'claude' ? randomUUID() : null;
  const argv = await terminalCommand(id, { model: seat.model, resume, newSession, continueLast: !resume && !newSession && session.termUsed?.[id] });
  const term = startTerminal({ chatId: session.id, dir: await realpath(session.workspace), argv, cols, rows });
  session.termUsed = { ...session.termUsed, [id]: true };
  if (newSession) session.cli = { agentId: id, id: newSession };
  await save(session);
  return { termId: term.id, command: term.command };
}

// 폴더 이름은 글자·숫자만 하이픈으로 잇는다. 공백이나 마침표가 든 경로는 AI가 잘못 읽어 폴더 밖에 쓰려다 막히곤 한다.
async function defaultFolder(title, id) {
  const day = new Date().toISOString().slice(0, 10);
  const name = title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 30).replace(/-+$/, '') || '채팅';
  const root = (await getSettings()).workspaceRoot ?? WORKSPACE_DEFAULT;
  return path.join(root, `${day}_${name}_${id.slice(0, 6)}`);
}

// 고른 폴더가 있는 폴더인지, 홈 폴더나 디스크 맨 위처럼 너무 넓은 곳은 아닌지 확인한다
export async function checkFolder(folder) {
  if (typeof folder !== 'string' || !path.isAbsolute(folder)) throw new Error('작업 폴더 경로가 올바르지 않습니다.');
  const real = await realpath(folder).catch(() => null);
  if (!real || !(await stat(real)).isDirectory()) throw new Error('작업 폴더를 찾을 수 없습니다.');
  if (real === path.parse(real).root || real === (await realpath(os.homedir()))) throw new Error('홈 폴더나 디스크 전체는 작업 폴더로 쓸 수 없습니다. 그 안의 폴더를 고르세요.');
  return real;
}

// 메시지를 보내고 답은 기다리지 않는다. 답은 이벤트(stream)로 화면에 간다.
// seat를 주면 이번 메시지부터 그 AI가 답한다.
export async function send(session, { text, images = [], seat }) {
  if (session.status === 'running') throw new Error('앞 메시지의 답을 기다리는 중입니다.');
  if (!text?.trim()) throw new Error('보낼 말을 입력하세요.');
  // 같은 CLI 세션을 터미널과 채팅이 동시에 쓰면 대화가 엉킨다
  if (chatTerminal(session.id)) throw new Error('이 채팅의 터미널에서 CLI가 실행 중입니다. 터미널에서 CLI를 끝낸 뒤(또는 "터미널 끝내기") 채팅으로 보내세요.');
  if (seat?.agentId) session.seat = seat;
  const count = session.messages.reduce((n, m) => n + (m.images?.length ?? 0), 0);
  const saved = await saveImages(session.id, images, count);
  const message = { role: 'user', text: text.trim(), images: saved, at: new Date().toISOString() };
  session.messages.push(message);
  session.status = 'running';
  emit(session, { type: 'message', message });
  await save(session);
  reply(session);
}

// 실행 기록은 이 길이까지만 남긴다
const MAX_THOUGHT_CHARS = 20000;
const MAX_STEPS = 200;

async function reply(session) {
  const seat = session.seat;
  const last = session.messages.at(-1);
  const started = Date.now();
  const writing = Boolean(session.workspace) && canWrite(seat.agentId);
  const live = { seat, command: '', text: '', thought: '', steps: [], writing };
  session.live = live;
  session.abort = new AbortController();
  emit(session, { type: 'thinking', seat, writing });
  const onEvent = (e) => {
    if (e.type === 'start') live.command = e.command;
    else if (e.type === 'delta') live.text += e.text;
    else if (e.type === 'replace') live.text = e.text;
    else if (e.type === 'thought') live.thought = (live.thought + e.text).slice(-MAX_THOUGHT_CHARS);
    else if (e.type === 'step' && live.steps.length < MAX_STEPS) live.steps.push({ kind: e.kind, text: e.text.slice(0, 2000) });
    broadcast(session, { type: 'live-event', event: e });
  };
  const opts = { images: await loadImages(session.id, last.images), onEvent, signal: session.abort.signal };
  let message;
  try {
    const text = writing ? await write(session, seat, opts) : await runAgent(seat.agentId, seat.model, chatPrompt(session), opts);
    message = { role: 'assistant', text, seat, ...(writing ? { wrote: true } : {}) };
  } catch (err) {
    if (err.aborted && live.text.trim()) message = { role: 'assistant', text: live.text.trim(), stopped: true, seat };
    else message = { role: 'error', text: err.message, limited: Boolean(err.limited), stopped: Boolean(err.aborted), seat };
  }
  const { command, thought, steps } = live;
  Object.assign(message, { run: { command, thought, steps, ms: Date.now() - started }, at: new Date().toISOString() });
  session.live = null;
  session.abort = null;
  // 답을 기다리는 사이에 지운 채팅이면 다시 저장하지 않는다
  if (!chats.has(session.id)) return;
  session.messages.push(message);
  session.status = 'idle';
  await save(session);
  emit(session, { type: 'message', message });
  dropLive(session.id);
}

// 쓰기 모드: 같은 AI의 세션이 있으면 이어 가고, 없거나 이어 가지 못하면 새 세션에 지금까지의 대화를 넘긴다
async function write(session, seat, opts) {
  await mkdir(path.join(session.workspace, WORK_TMP), { recursive: true });
  const workdir = await realpath(session.workspace);
  try {
    return await writeIn(session, seat, opts, workdir);
  } finally {
    await rm(path.join(workdir, WORK_TMP), { recursive: true, force: true });
  }
}

async function writeIn(session, seat, opts, workdir) {
  const last = session.messages.at(-1);
  const resume = session.cli?.agentId === seat.agentId ? session.cli.id : null;
  const run = async (resumeId, prompt) => {
    const r = await runWorkspaceAgent(seat.agentId, seat.model, prompt, { ...opts, workdir, resume: resumeId });
    if (r.session) session.cli = { agentId: seat.agentId, id: r.session };
    return r.text;
  };
  if (resume) {
    try {
      return await run(resume, last.text);
    } catch (err) {
      if (err.aborted || err.limited) throw err;
      opts.onEvent({ type: 'step', kind: 'info', text: '앞 세션을 이어 가지 못해 새 세션으로 대화를 넘깁니다.' });
    }
  }
  return run(null, await writePrompt(session, workdir));
}

const WRITE_RULES = [
  '당신은 Grusoop의 기획 문서 작성 도우미입니다. 지금 작업 폴더에서 사용자와 대화하며 아이디어를 기획 문서로 만들고 다듬습니다.',
  '- 문서는 Markdown(.md) 파일로 이 작업 폴더 안에 만드세요. 파일 이름은 내용을 알 수 있게 지으세요(한국어도 됩니다).',
  '- 이 작업 폴더 밖의 파일은 읽거나 고치지 마세요.',
  '- 파일을 만들거나 고쳤으면, 답에는 어떤 파일을 어떻게 바꿨는지만 짧게 적으세요. 문서 전체를 답에 다시 붙이지 마세요.',
  '- 질문이나 의견만 필요한 말에는 파일을 만들지 말고 답만 하세요.',
].join('\n');

async function writePrompt(session, workdir) {
  const files = await listFiles(workdir);
  return [
    WRITE_RULES,
    files.length ? `작업 폴더에 이미 있는 파일:\n${files.map((f) => `- ${f.path}`).join('\n')}` : '',
    history(session),
    `사용자의 마지막 말:\n\n${session.messages.at(-1).text}`,
  ]
    .filter(Boolean)
    .join('\n\n---\n\n');
}

function chatPrompt(session) {
  return [
    '당신은 Grusoop 채팅에서 사용자와 대화하는 AI입니다. 파일을 고치거나 명령을 실행하지 말고, 사용자의 마지막 말에 답만 하세요.',
    history(session),
    `사용자의 마지막 말:\n\n${session.messages.at(-1).text}`,
  ]
    .filter(Boolean)
    .join('\n\n---\n\n');
}

// 마지막 말 앞까지의 대화 (오래된 말부터 길이 제한으로 뺀다)
function history(session) {
  const talk = session.messages.filter((m) => m.role !== 'error').slice(0, -1);
  const earlier = [];
  let size = 0;
  for (const m of talk.reverse()) {
    const line = `${m.role === 'user' ? '사용자' : `AI(${m.seat?.label ?? '?'})`}: ${m.text}`;
    size += line.length;
    if (size > MAX_HISTORY_CHARS) break;
    earlier.unshift(line);
  }
  return earlier.length ? `지금까지의 대화:\n\n${earlier.join('\n\n')}` : '';
}

function save(s) {
  return saveHistory(s, {
    title: s.title,
    meta: meta(s),
    data: { seat: s.seat, seats: usedSeats(s), messages: s.messages, workspace: s.workspace, cli: s.cli, mode: s.mode ?? 'chat', termUsed: s.termUsed ?? {} },
  });
}

/* 작업 폴더 파일 */

const MAX_FILES = 300;
const TEXT_EXT = new Set(['.md', '.markdown', '.txt', '.csv', '.json', '.html', '.htm', '.yaml', '.yml', '.xml']);
const MAX_TEXT_BYTES = 2 * 1024 * 1024;

// 숨김 파일과 node_modules는 빼고, 4단계 깊이까지 최근에 바뀐 순서로
async function listFiles(root) {
  const files = [];
  async function walk(dir, depth) {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      if (files.length >= MAX_FILES || e.name.startsWith('.') || e.name === 'node_modules') continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (depth < 4) await walk(full, depth + 1);
      } else if (e.isFile()) {
        const st = await stat(full).catch(() => null);
        if (st) files.push({ path: path.relative(root, full).split(path.sep).join('/'), size: st.size, mtime: st.mtime.toISOString() });
      }
    }
  }
  await walk(root, 0);
  return files.sort((a, b) => b.mtime.localeCompare(a.mtime));
}

export async function chatFiles(session) {
  if (!session.workspace) return [];
  const root = await realpath(session.workspace).catch(() => null);
  return root ? listFiles(root) : [];
}

// 작업 폴더 안의 글 파일 하나를 읽는다. 폴더 밖을 가리키는 경로(../, 링크)는 막는다.
export async function chatFile(session, rel) {
  if (!session.workspace || typeof rel !== 'string') throw new Error('파일을 찾을 수 없습니다.');
  const root = await realpath(session.workspace);
  const full = await realpath(path.resolve(root, rel)).catch(() => null);
  if (!full || !full.startsWith(root + path.sep)) throw new Error('작업 폴더 밖의 파일은 열 수 없습니다.');
  if (!TEXT_EXT.has(path.extname(full).toLowerCase())) throw new Error('미리 볼 수 없는 파일 형식입니다. 폴더 열기로 확인하세요.');
  const st = await stat(full);
  if (st.size > MAX_TEXT_BYTES) throw new Error('파일이 너무 커서 미리 볼 수 없습니다.');
  return { path: rel, text: await readFile(full, 'utf8') };
}

// 작업 폴더에서 터미널을 열고 고른 AI의 CLI를 대화형으로 실행한다.
// 같은 AI로 채팅한 적이 있으면 그 CLI 세션을 이어 가므로, 터미널에서 나눈 대화도 다음 채팅 메시지에 이어진다.
export async function openChatTerminal(session, seat = session.seat) {
  if (!session.workspace) throw new Error('이 채팅에는 작업 폴더가 없습니다.');
  await mkdir(session.workspace, { recursive: true });
  const resume = session.cli?.agentId === seat.agentId ? session.cli.id : null;
  const argv = await terminalCommand(seat.agentId, { model: seat.model, resume });
  await openTerminal(session.workspace, argv);
  return { command: argv.join(' '), resumed: Boolean(resume) };
}

// 작업 폴더를 Finder(Windows는 탐색기)로 연다
export async function openChatFolder(session) {
  if (!session.workspace) throw new Error('이 채팅에는 작업 폴더가 없습니다.');
  await mkdir(session.workspace, { recursive: true });
  const [bin, args] =
    process.platform === 'darwin' ? ['open', [session.workspace]] : process.platform === 'win32' ? ['explorer', [session.workspace]] : ['xdg-open', [session.workspace]];
  spawn(bin, args, { detached: true, stdio: 'ignore' }).unref();
}
