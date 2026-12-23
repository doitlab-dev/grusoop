// 이 PC에 설치된 AI CLI를 찾고, 대화 전용(도구 없음, 빈 임시 폴더)으로 실행한다.
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ROOT } from './store.mjs';
import { SPECS } from './runner-specs.mjs';
import { childEnv } from './env.mjs';

const isWin = process.platform === 'win32';
const catalog = JSON.parse(
  await readFile(new URL('../../../design/agent-catalog.json', import.meta.url), 'utf8'),
).agents;

// 실제로 대화를 돌릴 수 있는 AI와 실행 방법
const RUNNERS = {
  claude: {
    vendor: 'Anthropic',
    account: '구독 계정 · Claude Code',
    models: claudeModels,
    loginStatus: async () => {
      const r = await exec('claude', ['auth', 'status'], { timeoutMs: 15000 });
      try {
        return JSON.parse(r.stdout).loggedIn ? 'ready' : 'login';
      } catch {
        return 'untested';
      }
    },
    // 프롬프트는 stdin으로 전달. --tools "" 로 파일·명령 도구를 모두 끈다.
    // 이미지가 있으면 stream-json으로 이미지와 글을 한 메시지에 담아 보낸다.
    images: true,
    command: (model, _tmp, images) => {
      const base = ['-p', '--tools', '', '--no-session-persistence', ...(model ? ['--model', model] : [])];
      // JSON으로 받아야 답과 함께 토큰 수·예상 비용이 온다 (사용량 화면)
      if (!images.length) return { bin: 'claude', args: [...base, '--output-format', 'json'], parse: parseClaudeResult };
      return {
        bin: 'claude',
        args: [...base, '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose'],
        input: (prompt) =>
          `${JSON.stringify({
            type: 'user',
            message: {
              role: 'user',
              content: [
                ...images.map((img) => ({ type: 'image', source: { type: 'base64', media_type: img.mediaType, data: img.base64 } })),
                { type: 'text', text: prompt },
              ],
            },
          })}\n`,
        parse: parseClaudeResult,
      };
    },
    // 실시간 출력: stream-json으로 답이 쓰이는 대로 글자 조각(text_delta)을 받는다
    live: (model, tmp, images) => {
      const cmd = RUNNERS.claude.command(model, tmp, images);
      const args = cmd.args.filter((a, i, all) => !(a === '--output-format' || all[i - 1] === '--output-format' || a === '--verbose'));
      return {
        ...cmd,
        args: [...args, '--output-format', 'stream-json', '--verbose', '--include-partial-messages'],
        parse: parseClaudeResult,
        onLine: claudeLine(tmp),
      };
    },
    // 쓰기 모드: 작업 폴더(cwd) 안에서만 파일을 읽고 쓴다. 셸 명령 도구는 주지 않고, 파일 수정은 자동 승인한다.
    // Claude는 작업 폴더 밖의 읽기·쓰기를 승인 요청으로 막고, 대화 전용 실행에서는 그 요청이 거절된다.
    // 세션을 남겨(--no-session-persistence 없음) 다음 메시지에서 --resume으로 이어 간다.
    write: ({ model, tmp, images, resume, workdir }) => {
      const cmd = RUNNERS.claude.command(model, tmp, images);
      const args = cmd.args.filter((a, i, all) => !['--tools', '--no-session-persistence', '--output-format', '--verbose'].includes(a) && !['--tools', '--output-format'].includes(all[i - 1]));
      return {
        ...cmd,
        args: [
          ...args,
          '--tools', 'Read,Write,Edit,Glob,Grep', '--permission-mode', 'acceptEdits',
          '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
          ...(resume ? ['--resume', resume] : []),
        ],
        parse: parseClaudeResult,
        onLine: claudeLine(workdir),
      };
    },
  },
  codex: {
    vendor: 'OpenAI',
    account: '구독 계정 · Codex (ChatGPT)',
    // Codex는 모델 목록 명령이 없어서, Codex가 로그인 계정 기준으로 받아 둔 목록 파일을 읽는다
    models: async () => {
      const home = process.env.CODEX_HOME ?? path.join(os.homedir(), '.codex');
      const listed = [];
      try {
        const cache = JSON.parse(await readFile(path.join(home, 'models_cache.json'), 'utf8'));
        listed.push(
          ...cache.models
            .filter((m) => m.visibility === 'list')
            .sort((a, b) => a.priority - b.priority)
            .map((m) => ({ id: m.slug, label: m.display_name ?? m.slug })),
        );
      } catch {
        // 목록 파일이 아직 없으면 Codex 기본 모델만 쓴다 (Codex를 한 번 실행하면 생긴다)
      }
      return [{ id: '', label: '기본 모델 (Codex 설정)' }, ...listed];
    },
    images: true,
    command: (model, tmp, images) => ({
      bin: 'codex',
      args: [
        'exec', '--skip-git-repo-check', '--sandbox', 'read-only', '--ephemeral',
        '--color', 'never', '--json', '-o', path.join(tmp, 'last.txt'),
        ...(model ? ['-m', model] : []),
        ...images.flatMap((img) => ['-i', img.path]),
        '-',
      ],
      outputFile: 'last.txt',
    }),
    // 실시간 출력: --json으로 진행 단계(중간 메시지, 읽기 전용 명령 실행)를 받는다. 최종 답은 그대로 파일에서 읽는다.
    live: (model, tmp, images) => {
      const cmd = RUNNERS.codex.command(model, tmp, images);
      return { ...cmd, onLine: codexLine(tmp) };
    },
    // 쓰기 모드: workspace-write 샌드박스로 작업 폴더(cwd) 안에만 쓸 수 있다. 네트워크는 기본으로 막혀 있다.
    // 기본값은 임시 폴더(/tmp, $TMPDIR)에도 쓰게 두므로 그 예외를 끈다.
    // 이어 가기(exec resume)는 --sandbox를 받지 않아 같은 설정을 -c로 준다.
    // 셸이 쓰는 임시 파일(zsh의 heredoc 등)은 작업 폴더 안의 숨김 폴더(WORK_TMP)에 두게 한다.
    // Codex는 명령을 실행할 때 환경변수를 골라 넘기므로 shell_environment_policy.set으로 준다.
    write: ({ model, tmp, images, resume, workdir }) => ({
      bin: 'codex',
      args: [
        'exec', ...(resume ? ['resume'] : []), '--skip-git-repo-check',
        ...(resume ? ['-c', 'sandbox_mode=workspace-write'] : ['--sandbox', 'workspace-write', '--color', 'never']),
        '-c', 'sandbox_workspace_write.exclude_tmpdir_env_var=true',
        '-c', 'sandbox_workspace_write.exclude_slash_tmp=true',
        '-c', `shell_environment_policy.set.TMPDIR=${path.join(workdir, WORK_TMP)}`,
        '-c', `shell_environment_policy.set.TMPPREFIX=${path.join(workdir, WORK_TMP, 'zsh')}`,
        '--json', '-o', path.join(tmp, 'last.txt'),
        ...(model ? ['-m', model] : []),
        ...images.flatMap((img) => ['-i', img.path]),
        ...(resume ? [resume] : []),
        '-',
      ],
      outputFile: 'last.txt',
      onLine: codexLine(workdir),
    }),
    loginStatus: async () => {
      const r = await exec('codex', ['login', 'status'], { timeoutMs: 15000 });
      return r.code === 0 && /logged in/i.test(r.stdout + r.stderr) ? 'ready' : 'login';
    },
  },
  antigravity: {
    vendor: 'Google',
    account: '구독 계정 · Antigravity (Gemini, Claude 모델)',
    models: async () => {
      const r = await exec('agy', ['models'], { timeoutMs: 30000 });
      return r.stdout
        .split('\n')
        .map((l) => l.split('\t'))
        .filter((p) => p.length === 2)
        .map(([id, label]) => ({ id: id.trim(), label: label.trim() }));
    },
    // agy는 로그인 상태 명령이 없어서, 로그인한 구글 계정이 적힌 파일로 확인한다
    loginStatus: async () => {
      try {
        const accounts = JSON.parse(await readFile(path.join(os.homedir(), '.gemini', 'google_accounts.json'), 'utf8'));
        return accounts.active ? 'ready' : 'login';
      } catch {
        return 'untested';
      }
    },
    // 프롬프트는 stdin으로 전달(stream-json). 명령줄로 넘기면 Windows에서 줄바꿈과 따옴표가 깨진다.
    command: (model) => ({
      bin: 'agy',
      args: [
        '--sandbox', '--mode', 'plan', '--input-format', 'stream-json', '--output-format', 'stream-json',
        ...(model ? ['--model', model] : []), '-p=',
      ],
      // 그루숲은 Antigravity를 안전 모드로 돌려 명령 실행을 막는다. 명령을 시도하면 답 없이 끝나므로 처음부터 쓰지 말라고 일러 둔다.
      input: (prompt) => `${JSON.stringify({ event: 'user', message: { content: `${AGY_NO_TOOLS}\n\n${prompt}` } })}\n`,
      parse: (stdout) => {
        const result = stdout
          .split('\n')
          .map(parseLine)
          .find((e) => e?.event === 'result')?.result;
        if (result?.status === 'ERROR') throw new Error(agyError(result.error) || 'Antigravity가 답하지 못했습니다.');
        return result?.response ?? '';
      },
    }),
  },
  opencode: {
    vendor: 'OpenCode',
    account: '계정 없이 무료 모델 사용 가능',
    models: async () => {
      const r = await exec('opencode', ['models'], { timeoutMs: 30000 });
      return r.stdout
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => /^[\w.-]+\/[\w.:-]+$/.test(l))
        .map((id) => ({ id, label: id.replace(/^opencode\//, '') }));
    },
    // 프롬프트는 stdin으로 전달. 이미지는 임시 폴더에 둔 파일을 붙인다.
    images: true,
    command: (model, tmp, images) => ({
      bin: 'opencode',
      args: ['run', '--pure', '--dir', tmp, ...(model ? ['-m', model] : []), ...images.flatMap((img) => ['--file', img.path])],
    }),
  },
};

// 문서로 확인한 나머지 AI들: runner-specs.mjs의 항목으로 실행 방법을 만든다
const PROMPT = '\u0000prompt\u0000';

function specRunner(id, spec) {
  return {
    vendor: spec.vendor ?? null,
    account: spec.account ?? null,
    images: Boolean(spec.images),
    experimental: true,
    readonly: spec.readonly,
    install: spec.install ?? null,
    note: spec.note ?? null,
    models: async () => {
      if (!spec.models) return [{ id: '', label: '기본 모델' }];
      const r = await exec(await binFor(id), spec.models, { timeoutMs: 30000 });
      const listed = r.stdout
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !/\s/.test(l))
        .map((m) => ({ id: m, label: m }));
      return [{ id: '', label: '기본 모델' }, ...listed];
    },
    loginStatus: spec.login
      ? async () => {
          const r = await exec(await binFor(id), spec.login.args, { timeoutMs: 15000 });
          return r.code === 0 && spec.login.ok.test(r.stdout + r.stderr) ? 'ready' : 'login';
        }
      : undefined,
    command: (model, tmp, images) => {
      const fill = (a) => a.replace('{tmp}', tmp);
      // 모델·이미지 인자는 '{extra}' 자리, 없으면 질문 자리 바로 앞, 그것도 없으면 맨 끝에 넣는다
      const extra = [
        ...(model && spec.model ? spec.model.map((x) => x.replace('{model}', model)) : []),
        ...(spec.images ? images.flatMap((img) => spec.images.map((x) => x.replace('{path}', img.path))) : []),
      ];
      const slot = spec.args.includes('{extra}') ? '{extra}' : spec.args.includes('{prompt}') ? '{prompt}' : null;
      const args = [];
      for (const a of spec.args) {
        if (a === slot) args.push(...extra);
        if (a === '{prompt}') args.push(PROMPT);
        else if (a !== '{extra}') args.push(fill(a));
      }
      if (!slot) args.push(...extra);
      return {
        // fixedBin: 찾은 이름이 화면용(TUI) 프로그램일 수 있어 대화 전용 실행은 늘 spec.bin으로 한다 (dsh-tui ↔ dst)
        bin: spec.fixedBin ? spec.bin : (binCache.get(id) ?? spec.bin),
        args,
        promptArg: args.includes(PROMPT),
        winStdin: spec.winStdin,
        parse: outputParser(spec.output),
        env: spec.env,
        // 실행 전에 임시 폴더에 둘 설정 파일 (도구를 끄는 설정 등)
        files: spec.files,
        // 마지막 답을 파일로 쓰는 CLI
        outputFile: spec.outputFile,
        // 줄마다 JSON이 오는 CLI는 실시간 출력에서 답 조각을 바로 꺼낸다
        onLine: spec.output?.jsonl
          ? (e, out) => {
              const v = spec.output.jsonl(e);
              if (typeof v === 'string' && v) spec.output.join ? out.delta(v) : out.replace(v);
            }
          : undefined,
      };
    },
  };
}

function outputParser(output = 'text') {
  if (output === 'text') return null;
  // 글로 나오지만 앞뒤에 상태 줄이 섞이는 CLI는 text 함수로 걸러 낸다
  if (output.text) return (stdout) => output.text(stdout);
  if (output.json) {
    return (stdout) => {
      const start = stdout.indexOf('{');
      const obj = start >= 0 ? parseLine(stdout.slice(start).trim()) : null;
      return obj ? String(output.json(obj) ?? '') : '';
    };
  }
  // 답이 여러 줄에 나뉘어 오면(join) 이어 붙이고, 아니면 마지막 값을 쓴다
  return (stdout) => {
    const parts = [];
    for (const line of stdout.split('\n')) {
      const e = parseLine(line.trim());
      const v = e && output.jsonl(e);
      if (typeof v === 'string' && v) parts.push(v);
    }
    return output.join ? parts.join('') : (parts.at(-1) ?? '');
  };
}

for (const [id, spec] of Object.entries(SPECS)) if (!RUNNERS[id]) RUNNERS[id] = specRunner(id, spec);

// 이 PC에서 찾은 실행 파일 이름 (cbc처럼 이름이 둘 이상인 AI가 있다)
const binCache = new Map();

async function binFor(id) {
  if (binCache.has(id)) return binCache.get(id);
  const entry = catalog.find((a) => a.id === id);
  for (const bin of entry?.detect ?? []) {
    const found = await findBin(id, bin);
    if (found.bin) {
      binCache.set(id, found.bin);
      return found.bin;
    }
  }
  return SPECS[id]?.bin ?? entry?.detect?.[0] ?? id;
}

// PATH에서 실행 파일을 찾는다. probe가 있는 AI는 같은 이름의 후보를 차례로 실행해 보고 진짜 CLI의 전체 경로를 쓴다.
// { bin: 실행할 이름이나 경로 | null, fake: 안내만 띄우는 가짜 명령만 있었는지 }
const probeCache = new Map();
async function findBin(id, bin) {
  const probe = SPECS[id]?.probe;
  const paths = await whichAll(bin);
  if (!probe) return { bin: paths.length ? bin : null, fake: false };
  for (const p of paths) {
    if (!probeCache.has(p)) {
      const r = await exec(p, probe.args, { timeoutMs: 15000 });
      probeCache.set(p, r.code === 0 && !probe.fake.test(r.stdout + r.stderr));
    }
    if (probeCache.get(p)) return { bin: p, fake: false };
  }
  return { bin: null, fake: paths.length > 0 };
}

// 쓰기 모드 CLI가 작업 폴더 안에 두는 임시 폴더 (점으로 시작해 파일 목록에는 보이지 않는다)
export const WORK_TMP = '.grusoop-tmp';

// 실행 기록에 보일 경로: 작업 폴더 안이면 폴더 기준 상대 경로로
const shortPath = (p, dir) => (p && dir && path.resolve(p).startsWith(path.resolve(dir) + path.sep) ? path.relative(dir, p) : p ?? '');

// Claude stream-json 한 줄: 답 글자, 생각, 파일 도구 사용, 세션 id
function claudeLine(dir) {
  return (e, out) => {
    if (e.type === 'system' && e.subtype === 'init') {
      out.session(e.session_id);
      out.step('info', `세션 시작 · 모델 ${e.model}`);
    } else if (e.type === 'stream_event') {
      const ev = e.event;
      if (ev.type === 'content_block_start' && ev.content_block?.type === 'thinking') out.step('info', '생각하는 중');
      // 긴 문서를 쓰는 동안은 글자가 흐르지 않으므로, 도구를 쓰기 시작했다고 먼저 알린다
      else if (ev.type === 'content_block_start' && ev.content_block?.type === 'tool_use') out.step('info', `${ev.content_block.name} 준비 중…`);
      else if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') out.delta(ev.delta.text);
      else if (ev.type === 'content_block_delta' && ev.delta?.type === 'thinking_delta') out.thought(ev.delta.thinking);
    } else if (e.type === 'assistant') {
      for (const c of e.message?.content ?? []) {
        if (c.type !== 'tool_use') continue;
        const target = c.input?.file_path ?? c.input?.pattern ?? c.input?.path ?? '';
        out.step('tool', `${c.name} ${shortPath(target, dir)}`.trim());
        // 다음 글자부터는 도구를 쓴 뒤의 답이다. 앞의 "~하겠습니다" 같은 말은 지운다.
        out.replace('');
      }
    } else if (e.type === 'user') {
      for (const c of e.message?.content ?? []) {
        if (c.type === 'tool_result' && c.is_error) out.step('error', String(Array.isArray(c.content) ? c.content.map((x) => x.text ?? '').join(' ') : c.content).slice(0, 300));
      }
    } else if (e.type === 'result') out.step('info', `${e.is_error ? '실패' : '완료'} · ${(e.duration_ms / 1000).toFixed(1)}초`);
  };
}

// Codex --json 한 줄: 중간 메시지, 명령 실행과 출력, 파일 변경, 생각, 스레드(세션) id
function codexLine(dir) {
  return (e, out) => {
    const item = e.item;
    if (e.type === 'thread.started') out.session(e.thread_id);
    else if (e.type === 'item.started' && item?.type === 'command_execution') out.step('tool', `$ ${item.command}`);
    else if (e.type === 'item.completed' && item?.type === 'command_execution') {
      const output = String(item.aggregated_output ?? '').trim();
      if (output) out.step('output', output.split('\n').slice(0, 20).join('\n'));
      if (item.exit_code) out.step('info', `종료 코드 ${item.exit_code}`);
    } else if (e.type === 'item.completed' && item?.type === 'file_change') {
      for (const ch of item.changes ?? []) out.step('tool', `${ch.kind ?? 'edit'} ${shortPath(ch.path, dir)}`);
    } else if (e.type === 'item.completed' && item?.type === 'reasoning') out.thought(`${item.text}\n`);
    else if (e.type === 'item.completed' && item?.type === 'agent_message') out.replace(item.text);
    else if (e.type === 'turn.completed') out.step('info', `완료 · 토큰 ${e.usage?.input_tokens ?? 0} 입력 / ${e.usage?.output_tokens ?? 0} 출력`);
    else if (e.type === 'error' || e.type === 'turn.failed') out.step('error', e.message ?? e.error?.message ?? '실패');
  };
}

function parseClaudeResult(stdout) {
  const result = stdout
    .split('\n')
    .map(parseLine)
    .find((e) => e?.type === 'result');
  if (result?.is_error) throw new Error(result.result || 'Claude가 답하지 못했습니다.');
  return result?.result ?? '';
}

function parseLine(line) {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

// Windows는 npm으로 설치한 AI가 .cmd 파일이라 셸을 거쳐 실행한다. 셸은 인자를 그대로 이어 붙이므로
// 빈 값이나 공백이 든 값(임시 폴더 경로 등)은 따옴표로 감싼다. 프롬프트는 인자가 아니라 stdin으로 보낸다.
function winArg(a) {
  return a === '' || /[\s"&|<>^()%!]/.test(a) ? `"${a.replace(/"/g, '""')}"` : a;
}

// 모델 이름·세션 id처럼 CLI 인자로 넘기는 값. 줄바꿈·제어 문자와 셸이 해석하는 문자(Windows는 셸을 거친다)를 막는다.
// 모델 이름에 흔한 / . : @ - _ [ ] ( ) 공백은 허용한다.
export function checkArg(value, label = '값') {
  if (value == null || value === '') return value;
  const s = String(value);
  if (s.length > 200 || /[\x00-\x1f\x7f"%!`$&|<>^;]/.test(s)) throw new Error(`${label}에 쓸 수 없는 문자가 있습니다.`);
  return s;
}

// 세션 id는 글자·숫자·- _ . : 만
function checkSession(value) {
  if (value == null || value === '') return value;
  if (!/^[\w.:-]{1,200}$/.test(String(value))) throw new Error('세션 id 형식이 올바르지 않습니다.');
  return String(value);
}

// 프로그램을 끝낸다. Windows는 셸(cmd.exe)을 거쳐 실행하므로 셸만 끝내면 그 아래의 AI CLI가 남는다. 프로세스 트리째 끝낸다.
function killTree(child) {
  if (isWin && child.pid) {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => child.kill());
    return;
  }
  child.kill('SIGTERM');
}

// 지금 돌고 있는 AI CLI. 앱이 꺼질 때 남기지 않고 끝낸다 (남으면 다시 켠 앱과 같은 작업을 겹쳐서 한다).
const running = new Set();

export function stopAllAgents() {
  for (const child of running) killTree(child);
  running.clear();
}

// onStdout·onStderr: 출력이 오는 대로 받는다 (실시간 출력). signal: 중지하면 프로그램을 끝낸다.
function exec(bin, args, { input, timeoutMs = 600000, cwd, env, onStdout, onStderr, signal } = {}) {
  return new Promise((resolve) => {
    // 이미 중지된 요청이면 CLI를 띄우지 않는다 (abort 이벤트는 다시 오지 않는다)
    if (signal?.aborted) {
      resolve({ code: -1, stdout: '', stderr: '중지했습니다.' });
      return;
    }
    let child;
    try {
      child = spawn(isWin && /\s/.test(bin) && !bin.startsWith('"') ? `"${bin}"` : bin, isWin ? args.map(winArg) : args, { cwd, shell: isWin, windowsHide: true, env: childEnv(env) });
    } catch (err) {
      resolve({ code: -1, stdout: '', stderr: String(err) });
      return;
    }
    running.add(child);
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => killTree(child), timeoutMs);
    const stop = () => killTree(child);
    signal?.addEventListener('abort', stop, { once: true });
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => {
      stdout += d;
      onStdout?.(d);
    });
    child.stderr.on('data', (d) => {
      stderr += d;
      onStderr?.(d);
    });
    const done = (r) => {
      running.delete(child);
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      resolve(r);
    };
    child.on('error', (err) => done({ code: -1, stdout, stderr: stderr + String(err) }));
    child.on('close', (code) => {
      // 줄바꿈 없이 끝난 마지막 줄도 읽는다
      onStdout?.flush?.();
      onStderr?.flush?.();
      done({ code, stdout, stderr });
    });
    // CLI가 질문을 다 받기 전에 끝나면(인증 오류 등) stdin 쓰기가 EPIPE로 실패한다. 앱이 죽지 않게 삼킨다.
    child.stdin.on('error', () => {});
    if (input !== undefined) child.stdin.end(input);
    else child.stdin.end();
  });
}

// Claude 모델 목록: CLI의 초기화 요청에 이 계정이 쓸 수 있는 모델이 담겨 온다 (AI를 부르지 않아 토큰을 쓰지 않는다).
// 별칭(opus·sonnet…)은 새 버전이 나오면 저절로 따라가므로 맨 앞에 두고, 그 뒤에 버전을 고정해 고르는 이름을 둔다.
// 못 받으면(옛 CLI 등) 별칭만 보여 준다.
async function claudeModels() {
  const latest = (label) => `${label} (항상 최신)`;
  const r = await exec('claude', ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--strict-mcp-config', '--no-session-persistence'], {
    input: `${JSON.stringify({ type: 'control_request', request_id: 'models', request: { subtype: 'initialize' } })}\n`,
    timeoutMs: 20000,
    cwd: os.tmpdir(),
  });
  const reply = r.stdout.split('\n').map((l) => parseLine(l)).find((e) => e?.type === 'control_response');
  const list = (reply?.response?.response?.models ?? []).filter((m) => m?.value && m.value !== 'default' && m.displayName);
  const alias = list.filter((m) => m.resolvedModel && m.resolvedModel !== m.value);
  if (!alias.length) return ['Opus', 'Sonnet', 'Haiku'].map((n) => ({ id: n.toLowerCase(), label: latest(n) }));
  const pinned = [...alias.map((m) => ({ id: m.resolvedModel, label: m.displayName })), ...list.filter((m) => !alias.includes(m)).map((m) => ({ id: m.value, label: m.displayName }))];
  return [...alias.map((m) => ({ id: m.value, label: latest(m.displayName) })), ...pinned.filter((m, i) => pinned.findIndex((x) => x.id === m.id) === i)];
}

// CLI 업데이트(cli-updates.mjs)가 쓴다. cliUpdating: 업데이트 중인 AI → 끝나기를 기다릴 Promise
export const cliUpdating = new Map();
export const runCli = exec;
export const whichCli = which;

async function which(bin) {
  return (await whichAll(bin))[0] ?? null;
}

// 같은 이름의 실행 파일이 PATH에 여럿이면 앞선 것부터 모두
async function whichAll(bin) {
  const r = await exec(isWin ? 'where' : 'which', isWin ? [bin] : ['-a', bin], { timeoutMs: 5000 });
  if (r.code !== 0) return [];
  return [...new Set(r.stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean))];
}

// 도구를 막는 옵션이 없는 AI 중 사용자가 쓰겠다고 허용한 것
const ALLOW_FILE = path.join(ROOT, 'agent-allow.json');
const allowed = new Set(await readFile(ALLOW_FILE, 'utf8').then(JSON.parse).catch(() => []));

export async function setAgentAllowed(agentId, on) {
  if (on) allowed.add(agentId);
  else allowed.delete(agentId);
  await mkdir(path.dirname(ALLOW_FILE), { recursive: true });
  await writeFile(ALLOW_FILE, JSON.stringify([...allowed], null, 2), { mode: 0o600 });
}

// 연결 테스트 결과는 파일에 남겨 앱을 다시 켜도 유지한다
const TESTS_FILE = path.join(ROOT, 'agent-tests.json');
const testResults = new Map(Object.entries(await readFile(TESTS_FILE, 'utf8').then(JSON.parse).catch(() => ({}))));

// result가 없으면 기록을 지운다 (다시 로그인할 때)
function recordTest(agentId, result) {
  if (result) testResults.set(agentId, result);
  else testResults.delete(agentId);
  mkdir(path.dirname(TESTS_FILE), { recursive: true })
    .then(() => writeFile(TESTS_FILE, JSON.stringify(Object.fromEntries(testResults), null, 2), { mode: 0o600 }))
    .catch(() => {});
}

export async function detectAgents() {
  return Promise.all(
    catalog.map(async (a) => {
      let found = null;
      let fake = false;
      for (const bin of a.detect) {
        const r = await findBin(a.id, bin);
        fake ||= r.fake;
        if (r.bin) {
          found = r.bin;
          binCache.set(a.id, r.bin);
          break;
        }
      }
      if (!found) binCache.delete(a.id);
      const runner = RUNNERS[a.id];
      // 도구를 막는 옵션이 문서에 없는 AI는 사용자가 허용해야 쓸 수 있다
      const needsAllow = runner?.readonly === 'none' && !allowed.has(a.id);
      let status = 'not-installed';
      if (found) {
        if (needsAllow) status = 'blocked';
        else if (testResults.has(a.id)) status = testResults.get(a.id).ok ? 'ready' : 'error';
        else if (runner.loginStatus) status = await runner.loginStatus();
        else status = 'untested';
      }
      return {
        id: a.id,
        name: a.name,
        cmd: a.detect[0],
        homepage: a.homepage ?? null,
        installed: Boolean(found),
        runnable: !needsAllow,
        experimental: Boolean(runner?.experimental),
        readonly: runner?.readonly ?? 'flags',
        allowed: allowed.has(a.id),
        installable: !STORE_BUILD && Boolean(NPM_PACKAGES[a.id] || runner?.install),
        loginable: Boolean(LOGIN[a.id]),
        images: Boolean(runner?.images),
        writable: Boolean(runner?.write),
        vendor: runner?.vendor ?? null,
        account: runner?.account ?? null,
        note: fake
          ? `PATH에 있는 ${a.detect[0]} 명령은 설치 안내만 띄우는 다른 프로그램의 명령이라 쓸 수 없습니다. ${STORE_BUILD ? '공식 안내대로' : '"설치"를 눌러'} 진짜 ${a.name} CLI를 설치하세요.`
          : runner?.note ?? null,
        status,
        lastError: testResults.get(a.id)?.error ?? null,
      };
    }),
  );
}

export async function listModels(agentId) {
  const runner = RUNNERS[agentId];
  if (!runner) return [];
  try {
    return await runner.models();
  } catch {
    return [];
  }
}

// images: [{ name, mediaType, base64 }] — 화면 시안 등. 이미지를 못 보는 AI에게는 첨부 사실만 알린다.
// onEvent: 실시간 출력을 받는다 (start, delta, replace, thought, step). signal: 중지하면 CLI를 끝내고 aborted 오류를 던진다.
export async function runAgent(agentId, model, prompt, { images = [], onEvent, signal } = {}) {
  return (await invoke(agentId, model, prompt, { images, onEvent, signal })).text;
}

// 쓰기 모드를 지원하는 AI (작업 폴더 안에서만 파일을 만들고 고친다)
export function canWrite(agentId) {
  return Boolean(RUNNERS[agentId]?.write);
}

// 터미널에서 대화형으로 실행할 명령. Claude·Codex는 채팅의 CLI 세션을 이어 가고,
// 파일 수정은 작업 폴더 안으로 제한하는 옵션을 붙인다. 그 밖의 명령 실행은 CLI가 사용자에게 묻는다.
// 나머지 AI는 실행 파일만 연다(그 CLI의 기본 권한 설정을 따른다).
// resume: 이어 갈 세션 id · newSession: 새 세션에 쓸 id(Claude만) · continueLast: 이 폴더의 마지막 세션 이어 가기
// 터미널에서 그루숲이 권한을 제한해 여는 AI (Claude: 편집만 자동 승인, Codex: 작업 폴더 쓰기 샌드박스). 나머지는 CLI 기본 설정 그대로다.
export function terminalSandboxed(agentId) {
  return agentId === 'claude' || agentId === 'codex';
}

export async function terminalCommand(agentId, { model, resume, newSession, continueLast } = {}) {
  model = checkArg(model, '모델 이름');
  resume = checkSession(resume);
  newSession = checkSession(newSession);
  await cliUpdating.get(agentId)?.catch(() => {});
  if (agentId === 'claude') {
    const session = resume ? ['--resume', resume] : continueLast ? ['--continue'] : newSession ? ['--session-id', newSession] : [];
    return ['claude', ...session, '--permission-mode', 'acceptEdits', ...(model ? ['--model', model] : [])];
  }
  if (agentId === 'codex') {
    const session = resume ? ['resume', resume] : continueLast ? ['resume', '--last'] : [];
    return ['codex', ...session, '--sandbox', 'workspace-write', ...(model ? ['-m', model] : [])];
  }
  if (!RUNNERS[agentId]) throw new Error('알 수 없는 AI입니다.');
  return [await binFor(agentId)];
}

// 쓰기 모드 실행: 작업 폴더(workdir)에서 CLI를 돌린다. resume: 이어 갈 CLI 세션 id.
// 돌려주는 session은 다음 메시지에서 이어 갈 세션 id다.
export function runWorkspaceAgent(agentId, model, prompt, { workdir, resume, images = [], onEvent, signal }) {
  if (!canWrite(agentId)) throw new Error('이 AI는 파일 쓰기 모드를 지원하지 않습니다.');
  return invoke(agentId, model, prompt, { images, onEvent, signal, workdir, resume });
}

async function invoke(agentId, model, prompt, { images = [], onEvent, signal, workdir, resume }) {
  const runner = RUNNERS[agentId];
  await cliUpdating.get(agentId)?.catch(() => {});
  if (!runner) throw new Error(`${agentId}는 아직 연결을 지원하지 않습니다.`);
  model = checkArg(model, '모델 이름');
  resume = checkSession(resume);
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'ai-council-'));
  const started = Date.now();
  try {
    const attached = runner.images ? await writeImages(tmp, images) : [];
    if (images.length && !runner.images) {
      prompt += `\n\n(참고: 이미지 ${images.length}장(${images.map((i) => i.name).join(', ')})이 첨부되었지만 당신은 이미지를 볼 수 없습니다. 글로 된 내용만으로 판단하세요.)`;
    }
    if (runner.readonly === 'none' && !allowed.has(agentId)) throw new Error('이 AI는 설정에서 사용을 허용해야 쓸 수 있습니다.');
    if (runner.experimental) await binFor(agentId);
    const cmd = workdir
      ? runner.write({ model, tmp, images: attached, resume, workdir })
      : onEvent && runner.live
        ? runner.live(model, tmp, attached)
        : runner.command(model, tmp, attached);
    let session = null;
    let args = cmd.args;
    let input = cmd.input ? cmd.input(prompt) : prompt;
    if (cmd.promptArg && isWin && cmd.winStdin) {
      // Windows에서 파일 읽기 도구가 꺼진 CLI는 request.md를 읽지 못하므로, 질문 인자를 빼고 stdin으로 보낸다
      args = args.filter((a) => a !== PROMPT);
    } else if (cmd.promptArg) {
      // 질문을 인자로 받는 CLI. Windows 명령줄은 줄바꿈을 담지 못해서, 질문을 파일로 두고 읽게 한다.
      // '-'로 시작하는 질문은 옵션으로 읽히지 않게 앞에 공백을 둔다.
      let arg = prompt.startsWith('-') ? ` ${prompt}` : prompt;
      if (isWin) {
        await writeFile(path.join(tmp, 'request.md'), prompt);
        arg = '지금 폴더의 request.md 파일에 요청 전체가 있습니다. 그 파일을 읽고 요청대로만 답하세요. 파일을 고치거나 명령을 실행하지 마세요.';
      }
      args = args.map((a) => (a === PROMPT ? arg : a));
      input = undefined;
    }
    for (const [name, body] of Object.entries(cmd.files ?? {})) await writeFile(path.join(tmp, name), body);
    onEvent?.({ type: 'start', command: showCommand(cmd, tmp, workdir) });
    // 쓰기 모드는 화면이 없어도 출력에서 세션 id를 읽어야 하므로 늘 줄 단위로 읽는다
    const live = onEvent || workdir ? liveOutput(cmd, onEvent ?? (() => {}), (id) => (session = id)) : {};
    const r = await exec(cmd.bin, args, { input, cwd: workdir ?? tmp, env: cmd.env, signal, ...live });
    if (signal?.aborted) {
      const e = new Error('중지했습니다.');
      e.aborted = true;
      throw e;
    }
    let text = cmd.parse ? cmd.parse(r.stdout) : r.stdout;
    if (cmd.outputFile) {
      text = await readFile(path.join(tmp, cmd.outputFile), 'utf8').catch(() => '');
    }
    text = cleanOutput(text);
    if (r.code !== 0 || !text) {
      // 스택 줄('at …')은 빼고 사람이 읽을 오류 문장만 남긴다
      const lines = (r.stderr || r.stdout).split('\n').map((l) => l.trim()).filter((l) => l && !/^at /.test(l));
      const detail = lines.slice(-3).join(' ').slice(0, 500);
      throw new Error((agentId === 'antigravity' ? agyError(detail) : detail) || `종료 코드 ${r.code}`);
    }
    // 토론·리뷰에서 한 번이라도 답했으면 연결된 것으로 본다
    if (!testResults.get(agentId)?.ok) recordTest(agentId, { ok: true });
    recordUsage(agentId, { ok: true, ms: Date.now() - started, tokens: tokensOf(r.stdout) });
    return { text, session };
  } catch (err) {
    if (err.aborted) throw err;
    const limited = isLimitError(err.message);
    recordUsage(agentId, { ok: false, ms: Date.now() - started, limited, error: err.message });
    if (limited) {
      const e = new Error(`사용량 한도에 걸렸습니다: ${err.message}`);
      e.limited = true;
      throw e;
    }
    throw err;
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

const AGY_NO_TOOLS = '중요: 명령어 실행, 파일 읽기·쓰기, 웹 검색 같은 도구를 쓰지 마세요. 필요한 내용은 아래에 모두 있습니다. 아래 내용만 보고 바로 답하세요.';

// Antigravity가 막힌 명령을 시도해 끝난 경우의 영어 오류를 알기 쉬운 문구로 바꾼다
function agyError(message = '') {
  if (/jetski|permission|dangerously|not allowed|denied|sandbox/i.test(message)) {
    return 'Antigravity가 명령 실행을 시도해 답을 끝내지 못했습니다. 그루숲은 안전을 위해 AI의 명령 실행을 막아 둡니다. 다시 시도하거나 다른 AI로 바꿔 보세요.';
  }
  return message;
}

// 화면에 보여 줄 실행 명령. 질문 본문과 임시·작업 폴더 경로는 짧게 줄인다.
function showCommand(cmd, tmp, workdir) {
  const quote = (a) => (a === '' || /[\s"']/.test(a) ? `'${a.replace(/'/g, "'\\''")}'` : a);
  const short = (a) => (workdir ? a.split(workdir).join('<작업 폴더>') : a).split(tmp).join('<임시 폴더>');
  const args = cmd.args.map((a) => (a === PROMPT ? '<질문>' : quote(short(a))));
  return [cmd.bin, ...args].join(' ') + (cmd.promptArg ? '' : ' < 질문');
}

// 터미널 색 코드와 줄 덮어쓰기(\r)를 지운다
const plain = (s) => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/^.*\r(?!$)/, '');

// 실시간 출력: CLI 출력을 줄 단위로 읽어 답 글자(delta·replace), 생각(thought), 실행 단계(step)로 나눠 보낸다.
// 줄 해석 방법이 없는 CLI는 표준 출력을 그대로 답으로 흘려보낸다. 표준 오류 줄은 실행 기록에 남긴다.
function liveOutput(cmd, onEvent, onSession) {
  const out = {
    session: (id) => id && onSession(id),
    delta: (text) => onEvent({ type: 'delta', text }),
    replace: (text) => onEvent({ type: 'replace', text }),
    thought: (text) => onEvent({ type: 'thought', text }),
    step: (kind, text) => onEvent({ type: 'step', kind, text }),
  };
  const byLine = (fn) => {
    let rest = '';
    const feed = (chunk) => {
      const lines = (rest + chunk).split('\n');
      rest = lines.pop();
      for (const l of lines) fn(l);
    };
    feed.flush = () => {
      if (rest) fn(rest);
      rest = '';
    };
    return feed;
  };
  const onStderr = byLine((l) => {
    const text = plain(l).trim();
    if (text) out.step('stderr', text);
  });
  if (cmd.onLine) {
    return {
      onStdout: byLine((l) => {
        const e = parseLine(l.trim());
        if (e) cmd.onLine(e, out);
      }),
      onStderr,
    };
  }
  if (!cmd.parse && !cmd.outputFile) return { onStdout: (chunk) => out.delta(plain(chunk)), onStderr };
  return { onStderr };
}

async function writeImages(tmp, images) {
  return Promise.all(
    images.map(async (img, i) => {
      const file = path.join(tmp, `image-${i + 1}${path.extname(img.name) || '.png'}`);
      await writeFile(file, Buffer.from(img.base64, 'base64'));
      return { ...img, path: file };
    }),
  );
}

// 구독 한도·요청 제한으로 실패했는지 (CLI마다 문구가 달라 흔한 표현으로 찾는다)
export function isLimitError(message = '') {
  return /rate.?limit|usage limit|limit reached|quota|too many requests|\b429\b|resource.?exhausted|credit balance|사용량|한도/i.test(message);
}

// AI별 사용 기록: 날짜별 호출 수, 실패 수, 걸린 시간, 마지막 한도 오류
const USAGE_FILE = path.join(ROOT, 'usage.json');
const usage = await readFile(USAGE_FILE, 'utf8').then(JSON.parse).catch(() => ({}));
let usageTimer = null;

// CLI가 답과 함께 알려 주는 토큰 수와 예상 비용 (Claude: result 줄, Codex: turn.completed 줄). 알려 주지 않는 AI는 null.
function tokensOf(stdout = '') {
  let t = null;
  const add = (k, v) => {
    if (!Number.isFinite(v)) return;
    t ??= { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };
    t[k] += v;
  };
  for (const line of String(stdout).split('\n')) {
    if (!line.startsWith('{')) continue;
    const e = parseLine(line);
    if (e?.type === 'result' && e.usage) {
      add('input', e.usage.input_tokens);
      add('output', e.usage.output_tokens);
      add('cacheRead', e.usage.cache_read_input_tokens);
      add('cacheWrite', e.usage.cache_creation_input_tokens);
      add('cost', e.total_cost_usd);
    } else if (e?.type === 'turn.completed' && e.usage) {
      // Codex의 input_tokens에는 캐시에서 읽은 토큰이 들어 있다
      const cached = e.usage.cached_input_tokens ?? 0;
      add('input', (e.usage.input_tokens ?? 0) - cached);
      add('cacheRead', cached);
      add('output', e.usage.output_tokens);
    }
  }
  return t;
}

const TOKEN_KEYS = ['input', 'output', 'cacheRead', 'cacheWrite', 'cost'];

function recordUsage(agentId, { ok, ms, limited = false, error, tokens = null }) {
  const day = new Date().toISOString().slice(0, 10);
  const a = (usage[agentId] ??= { days: {}, lastLimit: null });
  const d = (a.days[day] ??= { calls: 0, failures: 0, ms: 0 });
  d.calls += 1;
  d.ms += ms;
  if (tokens) {
    for (const k of TOKEN_KEYS) d[k] = (d[k] ?? 0) + (tokens[k] ?? 0);
    d.counted = (d.counted ?? 0) + 1; // 토큰을 알려 준 호출 수
  }
  if (!ok) d.failures += 1;
  if (limited) a.lastLimit = { at: new Date().toISOString(), message: String(error ?? '').slice(0, 300) };
  // 30일보다 오래된 날짜는 지운다
  const cutoff = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  for (const k of Object.keys(a.days)) if (k < cutoff) delete a.days[k];
  clearTimeout(usageTimer);
  usageTimer = setTimeout(() => {
    mkdir(path.dirname(USAGE_FILE), { recursive: true })
      .then(() => writeFile(USAGE_FILE, JSON.stringify(usage, null, 2), { mode: 0o600 }))
      .catch(() => {});
  }, 500);
}

export function usageSummary() {
  const today = new Date().toISOString().slice(0, 10);
  const weekAgo = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);
  return Object.entries(usage).map(([agentId, a]) => {
    const week = Object.entries(a.days).filter(([k]) => k >= weekAgo).map(([, d]) => d);
    const sum = (list, key) => list.reduce((n, d) => n + d[key], 0);
    const weekCalls = sum(week, 'calls');
    const all = Object.values(a.days);
    const total = (list) => Object.fromEntries([...TOKEN_KEYS, 'counted', 'calls'].map((k) => [k, list.reduce((n, d) => n + (d[k] ?? 0), 0)]));
    return {
      tokensWeek: total(week),
      tokensMonth: total(all),
      agentId,
      today: a.days[today]?.calls ?? 0,
      week: weekCalls,
      failures: sum(week, 'failures'),
      avgSeconds: weekCalls ? Math.round(sum(week, 'ms') / weekCalls / 1000) : null,
      lastLimit: a.lastLimit,
    };
  });
}

// 터미널 색상 코드 등 화면용 문자를 걷어낸다
function cleanOutput(s) {
  return s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r/g, '').trim();
}

export async function testAgent(agentId, model) {
  try {
    const text = await runAgent(agentId, model, '연결 테스트입니다. "OK"라고만 답하세요.');
    recordTest(agentId, { ok: true });
    return { ok: true, reply: text.slice(0, 200) };
  } catch (err) {
    recordTest(agentId, { ok: false, error: err.message });
    return { ok: false, error: err.message };
  }
}

// 로그인: 각 CLI의 로그인 명령을 앱 안 터미널에서 돌린다 (index.mjs). CLI가 브라우저를 열고, 필요하면 코드를 묻는다
const LOGIN = {
  claude: ['auth', 'login'],
  codex: ['login'],
  antigravity: ['login'],
  opencode: ['auth', 'login'],
};

export async function loginCommand(agentId) {
  if (!LOGIN[agentId]) throw new Error('이 AI는 아직 앱에서 로그인을 지원하지 않습니다. 해당 앱에서 직접 로그인해 주세요.');
  await cliUpdating.get(agentId)?.catch(() => {});
  return [await binFor(agentId), ...LOGIN[agentId]];
}

// 로그인했으면 예전 연결 테스트 결과를 지워 로그인 상태를 새로 읽게 한다
export function loggedIn(agentId) {
  recordTest(agentId, null);
}

// Microsoft Store 버전(MSIX)은 AI를 직접 설치하지 않고 공식 설치 안내를 연다. 패키지 앱이 실행한 npm은 설치 위치가
// 앱 전용 공간으로 바뀌어 앱 밖에서 보이지 않을 수 있고, Store 정책도 앱이 다른 프로그램을 설치하는 것을 막는다.
// 데스크톱 앱이 Store 패키지로 실행되면 GRUSOOP_STORE=1을 넣어 준다.
const STORE_BUILD = process.env.GRUSOOP_STORE === '1';

// npm으로 설치할 수 있는 AI (패키지 이름을 확인한 것만)
const NPM_PACKAGES = {
  claude: '@anthropic-ai/claude-code',
  codex: '@openai/codex',
  opencode: 'opencode-ai',
};

export async function installAgent(agentId) {
  const entry = catalog.find((a) => a.id === agentId);
  if (STORE_BUILD) return { ok: false, manual: true, homepage: entry?.homepage ?? null };
  const how = NPM_PACKAGES[agentId] ? { npm: NPM_PACKAGES[agentId] } : RUNNERS[agentId]?.install;
  if (!how) return { ok: false, manual: true, homepage: entry?.homepage ?? null };
  // npm, Homebrew, pip(x) 중 문서에 나온 방법으로 설치한다. 그 도구가 이 PC에 없으면 설치 안내 페이지를 연다.
  const [bin, args] = how.npm
    ? ['npm', ['install', '-g', how.npm]]
    : how.brew
      ? ['brew', ['install', how.brew]]
      : (await which('pipx'))
        ? ['pipx', ['install', how.pip]]
        : ['pip3', ['install', '--user', how.pip]];
  if (!(await which(bin))) return { ok: false, manual: true, homepage: entry?.homepage ?? null };
  const r = await exec(bin, args, { timeoutMs: 600000 });
  binCache.delete(agentId);
  probeCache.clear();
  // 설치하기 전의 연결 테스트 결과(가짜 명령으로 실패한 것 등)는 지운다
  if (r.code === 0) recordTest(agentId, null);
  return r.code === 0 ? { ok: true } : { ok: false, error: (r.stderr || r.stdout).trim().split('\n').slice(-2).join(' ') };
}
