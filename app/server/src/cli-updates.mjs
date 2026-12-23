// AI CLI 업데이트: 설치된 CLI의 버전을 npm에 올라온 최신 버전과 비교하고, 각 CLI의 업데이트 명령으로 올린다.
// 설정(cliUpdates): off = 확인하지 않음, notify = 새 버전을 알림(기본), auto = AI가 쉬는 동안 저절로 업데이트
// Antigravity처럼 최신 버전을 알 방법이 없는 AI는 다루지 않는다 (agy는 스스로 업데이트한다).
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { cliUpdating, runCli, whichCli } from './agents.mjs';
import { getSettings, ROOT } from './store.mjs';

const CLIS = {
  claude: { name: 'Claude Code', bin: 'claude', pkg: '@anthropic-ai/claude-code', update: ['update'] },
  codex: { name: 'Codex', bin: 'codex', pkg: '@openai/codex', update: ['update'] },
  opencode: { name: 'OpenCode', bin: 'opencode', pkg: 'opencode-ai', update: ['upgrade'] },
};
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const TICK_MS = 5 * 60 * 1000;
// GRUSOOP_NPM_REGISTRY: 시험용으로 최신 버전을 다른 주소에서 받을 때
const REGISTRY = process.env.GRUSOOP_NPM_REGISTRY ?? 'https://registry.npmjs.org';

// 업데이트를 돌렸는데도 그 버전이 되지 않은 경우(설치 방식에 따라 조금 늦게 나온다): 같은 버전은 다시 알리지 않는다
const FILE = path.join(ROOT, 'cli-updates.json');
const settled = await readFile(FILE, 'utf8').then(JSON.parse).catch(() => ({}));

// id → { installed, latest, error }
const found = new Map();
let checkedAt = 0;
let checking = null;

const versionOf = (text) => String(text ?? '').match(/\d+\.\d+\.\d+/)?.[0] ?? null;
export function newer(a, b) {
  if (!a || !b) return false;
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] > y[i];
}

async function installedVersion(id) {
  const { bin } = CLIS[id];
  if (!(await whichCli(bin))) return null;
  return versionOf((await runCli(bin, ['--version'], { timeoutMs: 15000 })).stdout);
}

async function latestVersion(id) {
  const res = await fetch(`${REGISTRY}/${CLIS[id].pkg}/latest`, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`최신 버전을 확인하지 못했습니다 (${res.status})`);
  return versionOf((await res.json()).version);
}

function check() {
  checking ??= Promise.all(
    Object.keys(CLIS).map(async (id) => {
      const installed = await installedVersion(id);
      if (!installed) return found.delete(id);
      try {
        found.set(id, { installed, latest: await latestVersion(id), error: null });
      } catch {
        found.set(id, { installed, latest: null, error: '최신 버전을 확인하지 못했습니다. 인터넷 연결을 확인하세요.' });
      }
    }),
  ).finally(() => {
    checkedAt = Date.now();
    checking = null;
  });
  return checking;
}

const available = (id) => {
  const f = found.get(id);
  return Boolean(f) && newer(f.latest, f.installed) && settled[id] !== f.latest;
};

// force: 설정 화면에서 직접 확인할 때. 끔이면 직접 확인할 때만 인터넷에 묻는다
export async function cliUpdates({ force = false } = {}) {
  const { cliUpdates: mode } = await getSettings();
  if (force || (mode !== 'off' && Date.now() - checkedAt > CHECK_EVERY_MS)) await check();
  return {
    mode,
    checked: checkedAt > 0,
    items: Object.keys(CLIS).filter((id) => found.has(id)).map((id) => ({ id, name: CLIS[id].name, ...found.get(id), available: available(id), updating: cliUpdating.has(id) })),
  };
}

// busy: 지금 AI가 일하고 있거나 터미널이 열려 있는지. 실행 중인 CLI를 바꾸면 하던 일이 끊길 수 있다
export async function updateCli(id, busy) {
  if (!CLIS[id]) throw new Error('앱에서 업데이트할 수 없는 AI입니다.');
  if (busy()) throw new Error('AI가 일하고 있거나 터미널이 열려 있습니다. 끝난 뒤에 업데이트하세요.');
  if (!cliUpdating.has(id)) cliUpdating.set(id, run(id).finally(() => cliUpdating.delete(id)));
  return cliUpdating.get(id);
}

async function run(id) {
  const { name, bin, update } = CLIS[id];
  const before = found.get(id) ?? { installed: null, latest: null };
  const r = await runCli(bin, update, { timeoutMs: 300000 });
  const installed = await installedVersion(id);
  if (r.code !== 0 || !installed) {
    const why = `${r.stderr}\n${r.stdout}`.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').trim().split('\n').at(-1)?.slice(0, 200);
    const error = `${name} 업데이트에 실패했습니다.${why ? ` ${why}` : ''}`;
    found.set(id, { ...before, installed: installed ?? before.installed, error });
    return { ok: false, error };
  }
  found.set(id, { ...before, installed, error: null });
  if (newer(before.latest, installed)) {
    settled[id] = before.latest;
    await mkdir(ROOT, { recursive: true });
    await writeFile(FILE, JSON.stringify(settled, null, 2), { mode: 0o600 }).catch(() => {});
  }
  return { ok: true, version: installed };
}

// 자동 업데이트: AI가 쉴 때만 하나씩. 실패한 버전은 앱을 다시 켤 때까지 다시 하지 않는다
export function startCliUpdates(busy) {
  const failed = new Set();
  const tick = async () => {
    const { mode, items } = await cliUpdates();
    if (mode !== 'auto') return;
    for (const it of items) {
      const key = `${it.id}@${it.latest}`;
      if (!it.available || failed.has(key) || busy()) continue;
      const r = await updateCli(it.id, busy);
      if (!r.ok) failed.add(key);
    }
  };
  const quiet = () => tick().catch(() => {});
  setTimeout(quiet, 3000).unref();
  setInterval(quiet, TICK_MS).unref();
}
