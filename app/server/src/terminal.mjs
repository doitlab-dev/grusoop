// 앱 안 터미널: CLI 채팅의 작업 폴더에서 AI CLI를 대화형으로 실행하고, 그 화면을 브라우저의 터미널(xterm.js)로 보낸다.
// 출력은 SSE로 보내고, 키 입력과 창 크기는 POST로 받는다. 화면을 닫아도 CLI는 계속 돌고, 다시 열면 쌓인 출력부터 보여 준다.
import { chmod, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { childEnv } from './env.mjs';
import { openSse, sseSender } from './hub.mjs';
import { getSettings } from './store.mjs';

const require = createRequire(import.meta.url);
const pty = require('node-pty');

// node-pty 1.1.0의 Mac용 spawn-helper는 실행 권한 없이 배포되어 터미널이 열리지 않는다. 개발 중 설치본은 여기서 고친다
// (설치 파일은 desktop/scripts/prepare.mjs가 빌드 전에 고친다).
if (process.platform === 'darwin') {
  const helper = path.join(path.dirname(require.resolve('node-pty/package.json')), 'prebuilds', `darwin-${process.arch}`, 'spawn-helper');
  const st = await stat(helper).catch(() => null);
  if (st && !(st.mode & 0o111)) await chmod(helper, 0o755).catch(() => {});
}

const terms = new Map();

// 다시 연 화면에 보여 줄 출력은 이 길이까지만 남긴다
const MAX_BUFFER = 400_000;

// 오래 안 쓴 터미널 자동 종료: 키 입력도 출력도 없이 설정한 시간(분)이 지나면 CLI를 끝낸다. 0이면 끄지 않는다.
// CLI가 일하며 출력을 내는 동안은 쓰는 중으로 본다. 끝낸 뒤 다시 열면 같은 CLI 세션을 이어 간다.
// GRUSOOP_TERMINAL_IDLE_MS: 시험용으로 기준 시간을 밀리초로 줄일 때
const IDLE_CHECK_MS = Number(process.env.GRUSOOP_TERMINAL_IDLE_MS ?? 0) ? 1000 : 60_000;
const IDLE_NOTE = (label) =>
  `\r\n\x1b[2m[Grusoop] ${label} 동안 쓰지 않아 터미널을 끝냈습니다. 다시 열면 같은 세션을 이어 갑니다.\x1b[0m\r\n`;

async function idleLimit() {
  const test = Number(process.env.GRUSOOP_TERMINAL_IDLE_MS ?? 0);
  if (test) return { ms: test, label: `${Math.round(test / 1000)}초` };
  const minutes = (await getSettings()).terminalIdleMinutes ?? 30;
  return minutes ? { ms: minutes * 60_000, label: minutes % 60 ? `${minutes}분` : `${minutes / 60}시간` } : null;
}

setInterval(async () => {
  if (!terms.size) return;
  const limit = await idleLimit().catch(() => null);
  if (!limit) return;
  const now = Date.now();
  for (const t of [...terms.values()]) {
    if (t.exit || now - t.lastActive < limit.ms) continue;
    t.idleClosed = true;
    const note = IDLE_NOTE(limit.label);
    t.buffer = (t.buffer + note).slice(-MAX_BUFFER);
    for (const send of t.listeners) send({ type: 'data', data: note });
    stopProc(t);
  }
}, IDLE_CHECK_MS).unref();

// argv를 dir에서 실행한다. 같은 채팅의 터미널이 이미 있으면 끝내고 새로 연다.
// 끝난 터미널은 화면이 끝난 것을 볼 수 있게 잠시 두었다가 지운다 (쌓인 출력이 메모리에 계속 남지 않게)
const EXITED_KEEP_MS = 10 * 60_000;

// 이미 끝난 프로세스를 끝내려다 나는 오류는 무시한다
function stopProc(t) {
  try {
    t.proc.kill();
  } catch {}
}

// onExit: CLI가 끝났을 때 부를 함수 (채팅이 원본 지키기를 마무리할 때 쓴다)
export function startTerminal({ chatId, dir, argv, cols = 100, rows = 30, onExit }) {
  for (const t of terms.values()) if (t.chatId === chatId) killTerminal(t.id);
  const id = randomUUID();
  // Windows는 npm으로 설치한 CLI가 .cmd 파일이라 명령 프롬프트를 거쳐 실행한다
  const [file, ...args] = process.platform === 'win32' ? ['cmd.exe', '/c', ...argv] : argv;
  const proc = pty.spawn(file, args, {
    name: 'xterm-256color',
    cols: clamp(cols, 20, 400),
    rows: clamp(rows, 5, 200),
    cwd: dir,
    env: childEnv({ TERM: 'xterm-256color', COLORTERM: 'truecolor' }),
  });
  const term = { id, chatId, command: argv.join(' '), proc, buffer: '', listeners: new Set(), exit: null, lastActive: Date.now(), idleClosed: false };
  proc.onData((data) => {
    term.lastActive = Date.now();
    term.buffer = (term.buffer + data).slice(-MAX_BUFFER);
    for (const send of term.listeners) send({ type: 'data', data });
  });
  proc.onExit(({ exitCode }) => {
    term.exit = { code: exitCode, idle: term.idleClosed };
    for (const send of term.listeners) send({ type: 'exit', code: exitCode, idle: term.idleClosed });
    setTimeout(() => terms.get(id) === term && terms.delete(id), EXITED_KEEP_MS).unref();
    Promise.resolve()
      .then(() => onExit?.(exitCode))
      .catch(() => {});
  });
  terms.set(id, term);
  return term;
}

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(n) || lo)));

// 열려 있는 터미널이 하나라도 있는지
export const anyTerminal = () => [...terms.values()].some((t) => !t.exit);

// 이 채팅에서 돌고 있는 터미널 (끝난 것은 빼고)
export function chatTerminal(chatId) {
  for (const t of terms.values()) if (t.chatId === chatId && !t.exit) return t;
  return null;
}

export function getTerminal(id) {
  const t = terms.get(id);
  if (!t) throw new Error('터미널을 찾을 수 없습니다. 다시 열어 주세요.');
  return t;
}

export function streamTerminal(t, req, res) {
  openSse(res);
  const send = sseSender(res, (fn) => t.listeners.delete(fn));
  if (t.buffer) send({ type: 'data', data: t.buffer });
  if (t.exit) send({ type: 'exit', code: t.exit.code, idle: t.exit.idle });
  t.listeners.add(send);
  req.on('close', () => t.listeners.delete(send));
}

export function writeTerminal(t, data) {
  if (t.exit || typeof data !== 'string') return;
  t.lastActive = Date.now();
  try {
    t.proc.write(data);
  } catch {}
}

export function resizeTerminal(t, cols, rows) {
  if (t.exit) return;
  try {
    t.proc.resize(clamp(cols, 20, 400), clamp(rows, 5, 200));
  } catch {}
}

export function killTerminal(id) {
  const t = terms.get(id);
  if (!t) return;
  if (!t.exit) stopProc(t);
  terms.delete(id);
}

// 앱이 꺼질 때 열려 있는 터미널을 모두 끝낸다
export function killAllTerminals() {
  for (const id of [...terms.keys()]) killTerminal(id);
}

// 채팅을 지울 때 그 채팅의 터미널도 끝낸다
export function killChatTerminals(chatId) {
  for (const t of [...terms.values()]) if (t.chatId === chatId) killTerminal(t.id);
}
