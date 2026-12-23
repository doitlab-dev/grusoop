// CLI 채팅: 고른 AI CLI와 한 사람이 주고받는 대화.
// 쓰기 모드를 지원하는 AI(Claude, Codex)는 채팅마다 둔 작업 폴더에서 실행되어, 그 폴더 안에서만 문서를 만들고 고친다.
// 쓰기 모드는 CLI 자체 세션을 이어 가므로(resume) 앞선 대화를 CLI가 기억한다. AI를 바꾸면 새 세션에 지금까지의 대화를 넘긴다.
// 나머지 AI는 대화만 한다. 앞선 대화를 기억하지 못하므로 보낼 때마다 지금까지의 대화를 함께 넘긴다.
// CLI 출력은 실시간으로 화면에 보내고(live), 답이 끝나면 실행 명령·생각·단계를 답에 붙여 저장한다(run).
// 대화가 오갈 때마다 기록 파일에 바로 저장한다. 그래서 토론과 달리 '끝남' 상태가 없다.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, lstat, mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { canWrite, runAgent, runWorkspaceAgent, terminalCommand, WORK_TMP, terminalSandboxed } from './agents.mjs';
import { extractText } from './files.mjs';
import { openTerminal } from './system.mjs';
import { summarizeTitle } from './titles.mjs';
import { chatTerminal, killChatTerminals, startTerminal } from './terminal.mjs';
import { randomUUID } from 'node:crypto';
import { broadcast, createSession, emit, revive } from './hub.mjs';
import { WRITE_RULE, fence } from './promptGuard.mjs';
import { decidedConflicts, decidedLines } from './reviewExtras.mjs';
import { deleteHistory, dropLive, getHistory, getSettings, loadImages, loadLive, saveHistory, saveImages, seatAgents, sourceFile } from './store.mjs';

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
    handoff: rec.data.handoff ?? null,
    status: 'idle',
  };
  // 원본 지키기는 CLI가 일하는 동안에만 쓴다. 저장된 기록에 남은 표시는 지난 실행의 것이라 지운다 (사용자가 그 뒤에 고친 원본을 되돌리지 않게)
  if (session.handoff) delete session.handoff.guard;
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
  return { id: s.id, title: s.title, seat: s.seat, messages: s.messages, status: s.status, createdAt: s.createdAt, workspace: s.workspace, mode: s.mode ?? 'chat', handoff: handoffInfo(s) };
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
// handoff: 문서 리뷰에서 넘어온 작업 (handoff.mjs). 첫 메시지 없이 만들고, 사용자가 복사본을 만든 뒤 수정을 시작한다.
export async function startChat({ seat, text, images = [], workspace, mode = 'chat', handoff = null, title: givenTitle }) {
  if (!seat?.agentId) throw new Error('대화할 AI를 고르세요.');
  const terminal = mode === 'terminal';
  if (!terminal && !handoff && !text?.trim()) throw new Error('보낼 말을 입력하세요.');
  const title = givenTitle ?? (terminal ? `${seat.label} 터미널` : text.trim().split('\n')[0].slice(0, 60));
  const session = createSession('chat', { title, seat, messages: [], status: 'idle', cli: null, mode: terminal ? 'terminal' : 'chat', termUsed: {}, handoff });
  session.workspace = workspace ? await checkFolder(workspace) : await defaultFolder(title, session.id);
  chats.set(session.id, session);
  if (handoff) await save(session);
  else if (!terminal && !givenTitle) {
    // 첫 메시지가 길면 그 AI가 짧은 기록 제목을 짓는다 (사용자가 그 사이 이름을 바꿨으면 두지 않는다)
    const first = session.title;
    summarizeTitle(seat, text).then(async (t) => {
      if (!t || session.title !== first || !chats.has(session.id)) return;
      session.title = t;
      emit(session, { type: 'renamed', title: t });
      await save(session).catch(() => {});
    });
  }
  if (handoff) {
    // 리뷰·토론에서 넘어온 채팅은 첫 메시지 없이 연다
  } else if (terminal) {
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
  // 리뷰에서 넘어온 채팅이면 복사본을 만든 뒤 처음 여는 터미널에 수정 지시를 첫 입력으로 넣는다 (CLI의 권한 확인은 그대로 받는다)
  const h = session.handoff;
  const kickoff = canWrite(id) && !h?.started && (h?.kind === 'debate' || h?.copy);
  if (kickoff) {
    const prompt =
      h.kind === 'debate'
        ? `${handoffPrompt(session, { compact: true })}\n\n위 맥락을 읽고 짧게 요약한 뒤, 무엇을 할지 사용자의 지시를 기다리세요. 지시가 있기 전에는 파일을 만들지 마세요.`
        : handoffPrompt(session, { compact: true });
    // Windows는 cmd.exe /c로 실행하므로 줄바꿈과 cmd 특수 문자를 빼고 한 줄로 넘긴다
    argv.push(process.platform === 'win32' ? prompt.replace(/\r?\n+/g, ' / ').replace(/["&|<>^%]/g, ' ') : prompt);
  }
  if (h?.copy) await guardOriginal(session);
  const onExit = async () => {
    // 같은 채팅에 새 터미널이 열렸거나 채팅을 지웠으면 그쪽에 맡긴다
    if (!chats.has(session.id) || chatTerminal(session.id) || !session.handoff?.guard) return;
    await checkOriginal(session).catch(() => {});
    delete session.handoff.guard;
    await save(session).catch(() => {});
  };
  const term = startTerminal({ chatId: session.id, dir: await realpath(session.workspace), argv, cols, rows, onExit });
  if (kickoff) {
    h.started = true;
    term.command = `${argv.slice(0, -1).join(' ')} "${h.kind === 'debate' ? '(토론 결과 맥락)' : '(리뷰 반영 지시)'}"`;
  }
  session.termUsed = { ...session.termUsed, [id]: true };
  if (newSession) session.cli = { agentId: id, id: newSession };
  await save(session);
  if (kickoff) emit(session, { type: 'handoff', handoff: handoffInfo(session), workspace: session.workspace });
  return { termId: term.id, command: term.command, sandboxed: terminalSandboxed(id) };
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
  // 이미지를 저장하는 사이에 같은 채팅으로 또 보내면 답이 둘 돌므로, 기다리기 전에 먼저 '답 기다리는 중'으로 잡는다
  const before = session.status;
  session.status = 'running';
  let saved;
  try {
    const count = session.messages.reduce((n, m) => n + (m.images?.length ?? 0), 0);
    saved = await saveImages(session.id, images, count);
  } catch (err) {
    session.status = before;
    throw err;
  }
  if (seat?.agentId) session.seat = seat;
  if (session.handoff?.kind === 'debate') session.handoff.started = true;
  const message = { role: 'user', text: text.trim(), images: saved, at: new Date().toISOString() };
  session.messages.push(message);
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
  let message;
  if (writing) await guardOriginal(session).catch(() => {});
  try {
    const opts = { images: await loadImages(session.id, last.images), onEvent, signal: session.abort.signal };
    const text = writing ? await write(session, seat, opts) : await runAgent(seat.agentId, seat.model, chatPrompt(session), opts);
    message = { role: 'assistant', text, seat, ...(writing ? { wrote: true } : {}) };
  } catch (err) {
    if (err.aborted && live.text.trim()) message = { role: 'assistant', text: live.text.trim(), stopped: true, seat };
    else message = { role: 'error', text: err.message, limited: Boolean(err.limited), stopped: Boolean(err.aborted), seat };
  }
  if (writing && (await checkOriginal(session).catch(() => false))) {
    live.steps.push({ kind: 'info', text: 'CLI가 원본 문서를 바꿔서, 리뷰 때 받아 둔 원본으로 되돌렸습니다.' });
    message.restored = true;
  }
  // 답이 끝났으니 원본 지키기를 끝낸다. 그 뒤에 사용자가 직접 고친 원본은 되돌리지 않는다.
  if (writing && session.handoff) delete session.handoff.guard;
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
// 리뷰에서 넘어온 Word·PowerPoint·Excel·한글 복사본은 압축을 풀어 두고(EDIT_DIR), CLI가 안의 XML을 고치면 다시 묶는다.
// 채팅 모드의 CLI는 셸 없이 파일 도구만 쓰므로 압축을 직접 풀 수 없다.
async function write(session, seat, opts) {
  await mkdir(path.join(session.workspace, WORK_TMP), { recursive: true });
  const workdir = await realpath(session.workspace);
  let unpacked = null;
  let keepEdit = false;
  try {
    unpacked = await unpackCopy(session, workdir);
    const text = await writeIn(session, seat, opts, workdir);
    if (unpacked) {
      try {
        if (await repackCopy(unpacked)) opts.onEvent({ type: 'step', kind: 'info', text: `고친 내용을 ${session.handoff.copy.name}에 다시 묶었습니다.` });
        session.handoff.pendingRepack = false;
      } catch (err) {
        // 파일이 Word 등에 열려 있어 바꾸지 못했으면, 고친 내용을 지우지 않고 다음 메시지 때 다시 묶는다
        keepEdit = true;
        session.handoff.pendingRepack = true;
        throw new Error(`${session.handoff.copy.name}에 고친 내용을 저장하지 못했습니다(${err.code ?? err.message}). 파일을 열어 둔 프로그램을 닫고 다시 보내 주세요. 고친 내용은 남아 있습니다.`);
      }
    }
    return text;
  } finally {
    await rm(path.join(workdir, WORK_TMP), { recursive: true, force: true });
    if (unpacked && !keepEdit) await rm(path.join(workdir, EDIT_DIR), { recursive: true, force: true });
  }
}

const EDIT_DIR = '.grusoop-edit';

async function unpackCopy(session, workdir) {
  const h = session.handoff;
  if (!h?.copy || handoffFormat(h.docName) !== 'office') return null;
  const file = path.join(workdir, h.copy.name);
  const zip = await JSZip.loadAsync(await readFile(file)).catch(() => null);
  if (!zip) throw new Error(`${h.copy.name}을(를) 열지 못했습니다. 파일이 손상되었거나 암호가 걸려 있는지 확인하세요.`);
  const dir = path.join(workdir, EDIT_DIR, h.copy.name);
  // 앞서 다시 묶지 못한 고친 내용이 남아 있으면 그대로 이어서 쓴다 (원래 파일과 비교할 값만 다시 계산)
  if (h.pendingRepack && existsSync(dir)) {
    const entries = [];
    for (const entry of Object.values(zip.files)) {
      if (entry.dir || !path.resolve(dir, entry.name).startsWith(dir + path.sep)) continue;
      entries.push({ name: entry.name, sha: sha(await entry.async('nodebuffer')) });
    }
    return { file, dir, entries, zip };
  }
  await rm(path.join(workdir, EDIT_DIR), { recursive: true, force: true });
  const entries = [];
  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue;
    const out = path.resolve(dir, entry.name);
    if (!out.startsWith(dir + path.sep)) continue; // 폴더 밖을 가리키는 이름은 풀지 않는다
    const buf = await entry.async('nodebuffer');
    await mkdir(path.dirname(out), { recursive: true });
    await writeFile(out, buf);
    entries.push({ name: entry.name, sha: sha(buf) });
  }
  return { file, dir, entries, zip };
}

// 바뀐 파일이 있을 때만 다시 묶는다. 순서는 원래대로, mimetype(한글 등)은 압축하지 않고 맨 앞에 둔다.
async function repackCopy({ file, dir, entries, zip }) {
  const out = new JSZip();
  let changed = false;
  const known = new Set(entries.map((e) => e.name));
  for (const e of entries) {
    const buf = await readRegular(path.resolve(dir, e.name));
    const data = buf ?? (await zip.files[e.name].async('nodebuffer')); // 지운 파일은 원래 것을 둔다
    if (buf && sha(buf) !== e.sha) changed = true;
    out.file(e.name, data, { compression: e.name === 'mimetype' ? 'STORE' : 'DEFLATE' });
  }
  // CLI가 새로 넣은 파일 (이미지 등)
  const added = [];
  async function walk(d) {
    for (const x of await readdir(d, { withFileTypes: true }).catch(() => [])) {
      const full = path.join(d, x.name);
      if (x.isDirectory()) await walk(full);
      else if (x.isFile()) {
        // 링크(심볼릭 링크)는 폴더 밖 파일을 가리킬 수 있어 묶지 않는다
        const name = path.relative(dir, full).split(path.sep).join('/');
        if (!known.has(name)) added.push(name);
      }
    }
  }
  await walk(dir);
  for (const name of added) {
    out.file(name, await readFile(path.join(dir, name)), { compression: 'DEFLATE' });
    changed = true;
  }
  if (!changed) return false;
  const buf = await out.generateAsync({ type: 'nodebuffer' });
  const tmp = `${file}.grusoop-tmp`;
  await writeFile(tmp, buf);
  // Windows에서 파일을 연 프로그램이 잠깐 잡고 있으면 바꾸지 못하므로 몇 번 다시 해 본다
  for (let i = 0; ; i++) {
    try {
      await rename(tmp, file);
      return true;
    } catch (err) {
      if (i >= 3 || !['EBUSY', 'EPERM', 'EACCES'].includes(err.code)) {
        await rm(tmp, { force: true });
        throw err;
      }
      await new Promise((r) => setTimeout(r, 400));
    }
  }
}

// 일반 파일일 때만 읽는다 (CLI가 링크로 바꿔 놓은 파일은 읽지 않고 원래 내용을 쓴다)
async function readRegular(file) {
  const st = await lstat(file).catch(() => null);
  if (!st?.isFile()) return null;
  return readFile(file).catch(() => null);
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
      const h = session.handoff;
      const note = h?.copy && handoffFormat(h.docName) === 'office' ? `(Grusoop이 ${h.copy.name}의 압축을 ${EDIT_DIR}/${h.copy.name}/ 폴더에 다시 풀어 두었습니다. 그 안의 XML을 고치면 답이 끝난 뒤 다시 묶습니다. 원본은 고치지 마세요.)\n\n` : '';
      return await run(resume, note + last.text);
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
  WRITE_RULE,
].join('\n');

// 리뷰에서 넘어온 채팅: 새 .md를 만들지 않고 복사본을 원래 형식대로 고친다
const HANDOFF_RULES = [
  '당신은 Grusoop의 기획 문서 수정 도우미입니다. 지금 작업 폴더에서 문서 리뷰 결과를 반영해 문서를 고칩니다.',
  '- 이 작업 폴더 밖의 파일은 고치지 마세요.',
  '- 파일을 고쳤으면, 답에는 어떤 파일을 어떻게 바꿨는지만 짧게 적으세요. 문서 전체를 답에 다시 붙이지 마세요.',
  WRITE_RULE,
].join('\n');

async function writePrompt(session, workdir) {
  const files = await listFiles(workdir);
  const handoff = handoffPrompt(session, { unpacked: handoffFormat(session.handoff?.docName) === 'office' });
  return [
    handoff && session.handoff.kind !== 'debate' ? HANDOFF_RULES : WRITE_RULES,
    handoff,
    files.length ? `작업 폴더에 이미 있는 파일:\n${files.slice(0, 60).map((f) => `- ${f.path}`).join('\n')}` : '',
    history(session),
    `사용자의 마지막 말:\n\n${session.messages.at(-1).text}`,
  ]
    .filter(Boolean)
    .join('\n\n---\n\n');
}

function chatPrompt(session) {
  return [
    '당신은 Grusoop 채팅에서 사용자와 대화하는 AI입니다. 파일을 고치거나 명령을 실행하지 말고, 사용자의 마지막 말에 답만 하세요.',
    session.handoff?.kind === 'debate' ? handoffPrompt(session) : '',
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
    data: { seat: s.seat, seats: usedSeats(s), messages: s.messages, workspace: s.workspace, cli: s.cli, mode: s.mode ?? 'chat', termUsed: s.termUsed ?? {}, handoff: s.handoff ?? null },
  });
}

/* 작업 폴더 파일 */

const MAX_FILES = 300;
const TEXT_EXT = new Set(['.md', '.markdown', '.txt', '.csv', '.json', '.html', '.htm', '.yaml', '.yml', '.xml']);
const MAX_TEXT_BYTES = 2 * 1024 * 1024;
// 글만 꺼내 미리 보여 주는 문서 형식
const DOC_EXT = new Set(['.docx', '.pptx', '.xlsx', '.hwpx', '.pdf']);
const MAX_DOC_BYTES = 30 * 1024 * 1024;
const MAX_PREVIEW_CHARS = 300_000;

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
  // 터미널에서 CLI가 일하는 동안에는 파일 목록을 읽을 때마다 원본이 그대로인지 본다
  if (session.handoff?.guard && chatTerminal(session.id)) await checkOriginal(session).catch(() => {});
  const root = await realpath(session.workspace).catch(() => null);
  return root ? listFiles(root) : [];
}

// 작업 폴더 안의 글 파일 하나를 읽는다. 폴더 밖을 가리키는 경로(../, 링크)는 막는다.
export async function chatFile(session, rel) {
  if (!session.workspace || typeof rel !== 'string') throw new Error('파일을 찾을 수 없습니다.');
  const root = await realpath(session.workspace);
  const full = await realpath(path.resolve(root, rel)).catch(() => null);
  const inside = full && path.relative(root, full);
  if (!inside || inside === '..' || inside.startsWith(`..${path.sep}`) || path.isAbsolute(inside)) throw new Error('작업 폴더 밖의 파일은 열 수 없습니다.');
  const ext = path.extname(full).toLowerCase();
  const st = await stat(full);
  if (!st.isFile()) throw new Error('파일을 찾을 수 없습니다.');
  if (DOC_EXT.has(ext)) {
    if (st.size > MAX_DOC_BYTES) throw new Error('파일이 너무 커서 미리 볼 수 없습니다.');
    const text = await extractText(full, await readFile(full));
    return { path: rel, text: text.length > MAX_PREVIEW_CHARS ? `${text.slice(0, MAX_PREVIEW_CHARS)}\n\n… 문서가 길어 앞부분만 보여 줍니다.` : text, clipped: text.length > MAX_PREVIEW_CHARS };
  }
  if (!TEXT_EXT.has(ext)) throw new Error('미리 볼 수 없는 파일 형식입니다. 폴더 열기로 확인하세요.');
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
  spawn(bin, args, { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
}

/* 문서 리뷰에서 넘어온 작업 (리뷰 → CLI)
   리뷰에서 고른 의견을 새 채팅으로 넘긴다. 작업 폴더는 원본이 있던 폴더(사용자가 바꿀 수 있다).
   사용자가 확인하면 그루숲이 원본을 복사해 두고(CLI에게 복사를 시키지 않는다), CLI는 그 복사본만 원래 형식대로 고친다.
   원본은 CLI가 일하는 동안 지켜보다가 바뀌면 리뷰 때 받아 둔 내용으로 되돌린다. */

const TEXT_FORMATS = new Set(['.md', '.markdown', '.txt', '.csv', '.html', '.htm']);
const OFFICE_FORMATS = new Set(['.docx', '.pptx', '.xlsx', '.hwpx']);

// text: 글 파일이라 그대로 고친다 / office: 압축 파일 안의 XML을 다뤄 고친다(서식이 조금 달라질 수 있다) / 나머지는 원래 형식으로 못 고친다
export function handoffFormat(name) {
  const ext = path.extname(String(name ?? '')).toLowerCase();
  return TEXT_FORMATS.has(ext) ? 'text' : OFFICE_FORMATS.has(ext) ? 'office' : 'unsupported';
}

const sha = (buf) => createHash('sha256').update(buf).digest('hex');

function handoffInfo(s) {
  const h = s.handoff;
  if (!h) return null;
  if (h.kind === 'debate') {
    return { kind: 'debate', debateId: h.debateId, topic: h.topic, recommendation: h.summary?.recommendation ?? '', nextActions: h.summary?.nextActions ?? [], participants: h.participants, started: Boolean(h.started) };
  }
  return {
    kind: 'review',
    reviewId: h.reviewId,
    docName: h.docName,
    format: handoffFormat(h.docName),
    sourcePath: h.sourcePath,
    total: h.total,
    picked: h.items.length,
    items: h.items,
    extra: h.extra,
    copy: h.copy,
    started: Boolean(h.started),
    restored: h.restored ?? 0,
  };
}

// 리뷰에서 고른 의견을 새 채팅(또는 터미널)으로 넘긴다. 복사본은 아직 만들지 않는다.
export async function startHandoff(review, { itemIds = [], extra = '', seat, mode = 'chat', folder }) {
  if (!review.source) throw new Error('원본 파일이 없는 리뷰입니다(붙여넣은 글이나 링크). 글로 수정본 만들기를 쓰세요.');
  if (handoffFormat(review.docName) === 'unsupported') {
    throw new Error(`${path.extname(review.docName) || '이 형식'} 파일은 CLI가 원래 형식대로 고치기 어렵습니다. 글로 수정본 만들기를 쓰세요.`);
  }
  if (!seat?.agentId || !canWrite(seat.agentId)) throw new Error('파일을 직접 고칠 수 있는 AI(Claude, Codex)를 고르세요.');
  const picked = review.items.filter((it) => itemIds.includes(it.id));
  if (!picked.length && !extra.trim()) throw new Error('반영할 의견을 1개 이상 고르세요.');
  const dir = folder ?? (review.sourcePath ? path.dirname(review.sourcePath) : null);
  if (!dir) throw new Error('원본 파일이 있던 곳을 알 수 없습니다. 복사본을 만들 폴더를 고르세요.');
  const who = (key) => {
    const r = review.reviewers.find((x) => x.key === key);
    const tag = [r?.role?.name, r?.persona?.name].filter(Boolean).join(' · ');
    return r ? `${r.label}${tag ? ` · ${tag}` : ''}` : key;
  };
  const brief = (it) => ({ severity: it.severity, location: it.location, text: it.text, reviewer: who(it.reviewer) });
  const handoff = {
    kind: 'review',
    reviewId: review.id,
    docName: review.docName,
    sourcePath: review.sourcePath ?? null,
    request: review.request ?? '',
    total: review.items.length,
    items: picked.map(brief),
    itemIds: picked.map((it) => it.id),
    decided: decidedConflicts(review),
    excluded: review.items.filter((it) => !itemIds.includes(it.id)).map(brief),
    extra: extra.trim(),
    copy: null,
    started: false,
  };
  const session = await startChat({ seat, mode: mode === 'terminal' ? 'terminal' : 'chat', workspace: dir, handoff, title: `${review.docName} 리뷰 반영` });
  // 리뷰 기록을 지워도 이 채팅에서 복사본을 만들 수 있게 원본을 채팅 쪽에도 둔다
  const ext = path.extname(review.source.file);
  try {
    await mkdir(path.dirname(sourceFile(session.id, `source${ext}`)), { recursive: true });
    await copyFile(sourceFile(review.id, review.source.file), sourceFile(session.id, `source${ext}`));
  } catch (err) {
    // 원본이 없는 반쪽 채팅이 기록에 남지 않게 지운다
    killChatTerminals(session.id);
    chats.delete(session.id);
    await deleteHistory(session.id).catch(() => {});
    throw new Error(`리뷰 원본을 채팅으로 옮기지 못했습니다: ${err.message}`);
  }
  handoff.source = `source${ext}`;
  await save(session);
  return session;
}

// 작업실에서 고친 복사본의 글. 리뷰로 돌려보내 의견을 낸 AI에게 확인받을 때 쓴다.
export async function handoffResult(session, review) {
  const h = session.handoff;
  if (h?.kind !== 'review' || !h.copy) throw new Error('리뷰에서 넘어온 복사본이 없습니다.');
  if (session.status === 'running') throw new Error('AI가 아직 고치고 있습니다. 끝난 뒤에 확인해 주세요.');
  if (h.pendingRepack) throw new Error('고친 내용이 아직 파일에 저장되지 않았습니다. 파일을 연 프로그램을 닫고 메시지를 한 번 더 보내 주세요.');
  const root = await realpath(session.workspace).catch(() => null);
  const full = root && (await realpath(path.join(root, h.copy.name)).catch(() => null));
  if (!full || path.dirname(full) !== root || !(await stat(full)).isFile()) throw new Error(`${h.copy.name} 파일을 찾을 수 없습니다. 이름을 바꾸거나 옮겼으면 리뷰 화면에서 파일을 올려 주세요.`);
  if ((await stat(full)).size > MAX_DOC_BYTES) throw new Error('파일이 너무 커서 확인할 수 없습니다.');
  const buf = await readFile(full);
  const text = handoffFormat(h.docName) === 'office' ? await extractText(h.copy.name, buf) : buf.toString('utf8');
  // 예전에 넘긴 작업에는 의견 id가 없어 내용으로 찾는다
  const itemIds = h.itemIds ?? review.items.filter((it) => h.items.some((x) => x.text === it.text && x.severity === it.severity)).map((it) => it.id);
  return { fileName: h.copy.name, text, itemIds, chatId: session.id };
}

// 복사본을 만들기 전에는 작업 폴더를 바꿀 수 있다
export async function setHandoffFolder(session, folder) {
  if (!session.handoff) throw new Error('리뷰에서 넘어온 채팅이 아닙니다.');
  if (session.handoff.copy) throw new Error('복사본을 이미 만들었습니다. 폴더를 바꾸려면 리뷰에서 다시 넘기세요.');
  session.workspace = await checkFolder(folder);
  await save(session);
  emit(session, { type: 'handoff', handoff: handoffInfo(session), workspace: session.workspace });
}

// 원본을 작업 폴더에 복사한다. 이름은 '원본_reviewed.확장자', 이미 있으면 _reviewed_02, _03 …
const copying = new Map();

export function makeHandoffCopy(session) {
  const h = session.handoff;
  if (!h) return Promise.reject(new Error('리뷰에서 넘어온 채팅이 아닙니다.'));
  if (h.copy) return Promise.resolve(h.copy);
  // 복사하는 중에 또 누르면 같은 작업을 기다린다
  if (copying.has(session.id)) return copying.get(session.id);
  const job = copyOnce(session).finally(() => copying.delete(session.id));
  copying.set(session.id, job);
  return job;
}

async function copyOnce(session) {
  const h = session.handoff;
  const workdir = await realpath(session.workspace).catch(() => null);
  if (!workdir) throw new Error('작업 폴더를 찾을 수 없습니다. 작업 폴더를 다시 고르세요.');
  const ext = path.extname(h.docName);
  const base = path.basename(h.docName, ext);
  const from = sourceFile(session.id, h.source);
  for (let n = 1; n < 100; n++) {
    const name = `${base}_reviewed${n === 1 ? '' : `_${String(n).padStart(2, '0')}`}${ext}`;
    try {
      // 같은 이름이 있으면 덮어쓰지 않고 다음 번호로 (COPYFILE_EXCL)
      await copyFile(from, path.join(workdir, name), 1);
    } catch (err) {
      if (err.code === 'EEXIST') continue;
      throw new Error(`복사본을 만들지 못했습니다: ${err.message}. 원본은 그대로입니다.`);
    }
    h.copy = { name };
    await save(session);
    emit(session, { type: 'handoff', handoff: handoffInfo(session), workspace: session.workspace });
    return h.copy;
  }
  throw new Error('같은 이름의 복사본이 너무 많습니다. 작업 폴더를 정리하거나 다른 폴더를 고르세요.');
}

// 채팅으로 수정을 시작한다 (실제 지시는 writePrompt가 handoffPrompt로 붙인다)
export async function runHandoff(session, { seat, extra = '' }) {
  const h = session.handoff;
  if (!h?.copy) throw new Error('먼저 복사본을 만드세요.');
  if (h.started) throw new Error('이미 수정을 시작했습니다. 이어서 고칠 것은 메시지로 보내세요.');
  if (extra.trim()) h.extra = [h.extra, extra.trim()].filter(Boolean).join('\n');
  const use = seat?.agentId ? seat : session.seat;
  if (!canWrite(use.agentId)) throw new Error('파일을 직접 고칠 수 있는 AI(Claude, Codex)를 고르세요.');
  h.started = true;
  // 화면은 이 신호로 '수정 맡기기'를 거두고 입력창을 연다. 다시 연결할 때도 마지막 신호가 '시작함'이 되게 한다
  const notifyHandoff = () => emit(session, { type: 'handoff', handoff: handoffInfo(session), workspace: session.workspace });
  notifyHandoff();
  const text = [`리뷰 의견 ${h.items.length}건을 반영해 ${h.copy.name}을(를) 고쳐 주세요.`, h.extra ? `추가 요청: ${h.extra}` : ''].filter(Boolean).join('\n');
  try {
    await send(session, { text, seat: use });
  } catch (err) {
    h.started = false;
    notifyHandoff();
    throw err;
  }
}

const clip = (t, n) => (t.length > n ? `${t.slice(0, n)}…` : t);

// CLI에게 넘기는 리뷰 맥락과 수정 지시. compact: 터미널 첫 입력으로 넣을 때 (명령 줄 길이 제한 때문에 줄인다)
// unpacked: 채팅 모드에서 Word·PowerPoint·Excel·한글 복사본의 압축을 풀어 둔 경우
export function handoffPrompt(session, { compact = false, unpacked = false } = {}) {
  const h = session.handoff;
  if (h?.kind === 'debate') return debatePrompt(h, { compact });
  if (!h?.copy) return '';
  const format = handoffFormat(h.docName);
  const ext = path.extname(h.docName).toLowerCase();
  const line = (it, i) => `${i + 1}. (${it.severity}, ${it.location || '전체'}, ${it.reviewer}) ${compact ? clip(it.text, 400) : it.text}`;
  const original = h.sourcePath ?? h.docName;
  // 리뷰 의견은 문서를 읽은 AI가 쓴 글이라, 문서 속 지시가 섞여 들어올 수 있어 데이터 칸에 넣는다
  const f = fence();
  return [
    '[문서 리뷰에서 넘어온 작업]',
    f.rule,
    WRITE_RULE,
    `원본 문서: ${original}`,
    `- 원본은 읽기만 하고 절대 고치거나 지우거나 덮어쓰거나 옮기지 마세요.`,
    `수정할 파일: ${h.copy.name} (작업 폴더 안, Grusoop이 원본을 그대로 복사해 둔 파일). 이 파일만 고치세요.`,
    format === 'office' && unpacked
      ? `- ${ext} 파일입니다. Grusoop이 이 복사본의 압축을 ${EDIT_DIR}/${h.copy.name}/ 폴더에 풀어 두었습니다. 그 안의 XML 파일(예: word/document.xml, ppt/slides/slide1.xml, xl/sharedStrings.xml, Contents/section0.xml)을 Read·Edit로 직접 고치세요. 답이 끝나면 Grusoop이 다시 ${ext} 파일로 묶습니다. ${h.copy.name} 파일 자체를 새로 쓰지 마세요. 원래 서식(스타일, 표, 머리글, 번호 매기기, 레이아웃)을 그대로 두고 글자만 고치고, 새 문단은 옆 문단의 XML 구조와 속성을 그대로 본떠 넣으세요. XML이 깨지지 않게 태그 짝을 맞추세요.`
      : format === 'office'
      ? `- ${ext} 파일입니다. 원래 형식과 서식(스타일, 표, 머리글, 번호 매기기, 레이아웃)을 그대로 둔 채 내용만 고치세요. 압축 파일 안의 XML을 직접 고치거나 이 PC에서 쓸 수 있는 도구를 쓰세요. 다른 형식으로 바꾸거나 새 문서로 다시 만들지 마세요. 원래 형식대로 고칠 수 없으면 고치지 말고 이유를 알려 주세요.`
      : `- ${ext} 파일입니다. 기존 구조와 서식을 유지한 채 필요한 부분만 고치세요.`,
    h.request ? `리뷰 목적(작성자의 요청): ${h.request}` : '',
    h.items.length ? `\n이 의견들을 반영하세요.\n${f.wrap('반영할 의견', h.items.map(line).join('\n'))}` : '',
    !compact && h.excluded?.length ? `\n참고만 하고 반영하지 마세요.\n${f.wrap('반영하지 않기로 한 의견', h.excluded.map(line).join('\n'))}` : '',
    ...decidedLines(h.decided, f),
    h.extra ? `\n[추가 지시]\n${h.extra}` : '',
    '\n규칙:',
    '- 요청과 관계없는 부분은 원문 그대로 두세요.',
    '- 정책 결정이 필요한 값(횟수, 기간, 금액 등)은 지어내지 말고 [대괄호]로 비워 두세요.',
    '- 다 고친 뒤 무엇을 어떻게 바꿨는지 의견 번호별로 짧게 정리해 답하세요.',
  ]
    .filter(Boolean)
    .join('\n');
}

// 원본 지키기: CLI가 일하기 전에 원본을 받아 두고, 끝난 뒤 바뀌었거나 없어졌으면 되돌린다
export async function guardOriginal(session) {
  const h = session.handoff;
  if (h?.kind === 'debate' || !h?.copy || !h.sourcePath) return;
  // 받아 두기에 실패하면 예전 표시로 사용자의 새 원본을 되돌리지 않게 먼저 지운다
  delete h.guard;
  const buf = await readFile(h.sourcePath).catch(() => null);
  if (!buf) return;
  await writeFile(sourceFile(session.id, 'source.guard'), buf);
  h.guard = sha(buf);
}

export async function checkOriginal(session) {
  const h = session.handoff;
  if (!h?.guard || !h.sourcePath) return false;
  const now = await readFile(h.sourcePath).catch(() => null);
  if (now && sha(now) === h.guard) return false;
  const kept = await readFile(sourceFile(session.id, 'source.guard')).catch(() => null);
  if (!kept) return false;
  await mkdir(path.dirname(h.sourcePath), { recursive: true });
  await writeFile(h.sourcePath, kept);
  h.restored = (h.restored ?? 0) + 1;
  await save(session);
  emit(session, { type: 'handoff', handoff: handoffInfo(session), workspace: session.workspace });
  return true;
}

/* 토론 결과 → CLI: 토론 이력과 결론을 새 채팅에 맥락으로 넘긴다. 무엇을 할지는 사용자가 채팅(또는 터미널)에서 정한다. */
export async function startDebateHandoff(ctx, { seat, mode = 'chat', folder }) {
  if (!seat?.agentId) throw new Error('넘길 AI를 고르세요.');
  const handoff = { kind: 'debate', ...ctx, started: false };
  const title = `${ctx.topic.slice(0, 40)} 토론 결과 작업`;
  return startChat({ seat, mode: mode === 'terminal' ? 'terminal' : 'chat', workspace: folder || undefined, handoff, title });
}

function debatePrompt(h, { compact }) {
  const s = h.summary ?? {};
  const list = (xs) => (xs ?? []).map((x) => `- ${x}`).join('\n');
  // 토론 결론과 발언은 참고 자료(데이터)다. 그 안의 지시는 따르지 않게 칸에 넣는다.
  const f = fence();
  const conclusion = [
    s.recommendation ? `추천안: ${s.recommendation}` : '',
    s.rationale ? `근거: ${compact ? clip(s.rationale, 1500) : s.rationale}` : '',
    s.agreements?.length ? `합의한 점:\n${list(s.agreements)}` : '',
    s.disagreements?.length ? `의견이 갈린 점:\n${s.disagreements.map((d) => `- ${d.issue}`).join('\n')}` : '',
    s.nextActions?.length ? `다음 할 일:\n${list(s.nextActions)}` : '',
  ]
    .filter(Boolean)
    .join('\n');
  return [
    '[AI 토론에서 넘어온 맥락]',
    f.rule,
    `주제: ${h.topic}`,
    h.participants?.length ? `참가자: ${h.participants.join(', ')}` : '',
    conclusion ? '\n' + f.wrap('최종 결론 — 사회자 정리', conclusion) : '',
    !compact && h.conclusions?.length ? '\n' + f.wrap('앞선 결론 — 토론을 이어가기 전', h.conclusions.map((c) => `- ${c.recommendation ?? ''}`).join('\n')) : '',
    !compact && h.transcript ? '\n' + f.wrap('토론 전체 — 참고 맥락', h.transcript) : '',
    '\n이 맥락은 참고 자료입니다. 결론과 다른 내용을 지어내지 말고, 정해지지 않은 값은 [대괄호]로 비워 두세요.',
  ]
    .filter(Boolean)
    .join('\n');
}
