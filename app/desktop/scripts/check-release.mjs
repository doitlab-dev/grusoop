// 배포 전 점검: 하나라도 걸리면 멈춘다 (0.4.1에서 menu.mjs가 빠져 앱이 켜지지 않은 사고 뒤에 만듦)
//   node scripts/check-release.mjs pre            빌드 전: 새 기능 안내 버전, Store 새 기능 문구 버전
//   node scripts/check-release.mjs post           빌드 뒤: 앱 패키지에 모듈이 다 있는지, 실제로 켜지는지 (release/mac)
//   node scripts/check-release.mjs win            Windows 설치 파일의 서명·타임스탬프, 모듈, latest.yml (release/windows)
//   node scripts/check-release.mjs appx <파일…>   Store 패키지(.appx)에 모듈이 다 있는지
//   node scripts/check-release.mjs launch <Grusoop.app>   그 앱이 켜지는지만
// 새 기능 안내 없이 내는 버전이면 GRUSOOP_NO_WHATS_NEW=1을 붙여 일부러 건너뛴다.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const version = JSON.parse(readFileSync(path.join(here, 'package.json'), 'utf8')).version;
const problems = [];
const ok = (msg) => console.log(`✔ ${msg}`);
const bad = (msg) => problems.push(msg);

// main.mjs에서 시작해 불러오는 로컬 모듈을 모두 찾는다 (+ preload)
function localModules() {
  const found = new Set(['main.mjs', 'preload.cjs', 'package.json']);
  const queue = ['main.mjs'];
  while (queue.length) {
    const file = queue.shift();
    const src = readFileSync(path.join(here, file), 'utf8');
    for (const m of src.matchAll(/(?:from\s+|import\s*\(\s*)['"](\.\/[^'"]+)['"]/g)) {
      const name = path.normalize(m[1]);
      if (!found.has(name)) {
        found.add(name);
        if (name.endsWith('.mjs') || name.endsWith('.js')) queue.push(name);
      }
    }
  }
  return [...found];
}

function asarList(asar) {
  const r = spawnSync('npx', ['--yes', '@electron/asar', 'list', asar], { cwd: here, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr || 'asar list 실패');
  return new Set(r.stdout.split('\n').map((l) => l.trim().replace(/^[\\/]/, '').replace(/\\/g, '/')));
}

function checkAsar(asar, label) {
  const inside = asarList(asar);
  const missing = localModules().filter((f) => !inside.has(f));
  if (missing.length) bad(`${label}: 패키지에 빠진 파일 ${missing.join(', ')} (package.json build.files 확인)`);
  else ok(`${label}: 모듈 ${localModules().length}개 모두 들어 있음`);
}

function pre() {
  const wn = readFileSync(path.join(here, '..', 'web', 'src', 'components', 'WhatsNew.tsx'), 'utf8').match(/WHATS_NEW_VERSION\s*=\s*'([^']+)'/)?.[1];
  if (process.env.GRUSOOP_NO_WHATS_NEW === '1') ok(`새 기능 안내: 일부러 건너뜀 (안내 버전 ${wn})`);
  else if (wn !== version) bad(`새 기능 안내 버전이 ${wn}입니다. 이번 버전(${version}) 기능으로 WhatsNew.tsx를 고치거나, 안내 없이 낼 거면 GRUSOOP_NO_WHATS_NEW=1`);
  else ok(`새 기능 안내: ${wn}`);

  const readme = readFileSync(path.join(here, 'store', 'README.md'), 'utf8');
  const block = readme.split('### 이번 버전의 새로운 기능')[1]?.match(/```\s*\n([^\n]*)/)?.[1] ?? '';
  if (!block.includes(`그루숲 ${version}`)) bad(`store/README.md '이번 버전의 새로운 기능' 첫 줄이 "${block}"입니다. "그루숲 ${version}"로 시작해야 합니다.`);
  else ok(`Store 새 기능 문구: ${block}`);
}

// 앱을 따로 띄워(임시 데이터·설정 폴더) 안의 서버가 포트를 여는지 본다.
// 모듈이 빠지면 오류 창을 띄운 채 살아 있으므로, '살아 있음'이 아니라 '서버가 열림'으로 판정한다.
async function launch(appPath, label = path.basename(path.dirname(appPath))) {
  const bin = path.join(appPath, 'Contents', 'MacOS', 'Grusoop');
  if (!existsSync(bin)) return bad(`${label}: 실행 파일이 없습니다 (${bin})`);
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'grusoop-check-'));
  const child = spawn(bin, [`--user-data-dir=${path.join(tmp, 'electron')}`], {
    env: { ...process.env, GRUSOOP_DATA_DIR: path.join(tmp, 'data') },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  let exited = null;
  child.on('exit', (code) => (exited = code ?? 'signal'));
  let listening = false;
  for (let i = 0; i < 40 && exited === null && !listening; i++) {
    await new Promise((r) => setTimeout(r, 500));
    const r = spawnSync('lsof', ['-a', '-p', String(child.pid), '-iTCP', '-sTCP:LISTEN', '-Pn'], { encoding: 'utf8' });
    listening = /LISTEN/.test(r.stdout);
  }
  const crash = /ERR_MODULE_NOT_FOUND|Uncaught Exception|Cannot find module|시작하지 못했습니다/.test(log);
  child.kill();
  await new Promise((r) => setTimeout(r, 500));
  rmSync(tmp, { recursive: true, force: true });
  if (listening && !crash) ok(`${label}: 실제로 켜서 서버가 열리는 것 확인`);
  else bad(`${label}: 켜지지 않았습니다${exited !== null ? ` (종료 코드 ${exited})` : ''}\n    ${log.split('\n').filter((l) => /error|Error|Exception/.test(l)).slice(0, 5).join('\n    ') || '(서버가 20초 안에 열리지 않음)'}`);
}

async function post() {
  const apps = ['mac-arm64', 'mac'].map((d) => path.join(here, 'release', 'mac', d, 'Grusoop.app')).filter(existsSync);
  if (!apps.length) bad('release/mac에 빌드된 앱이 없습니다. npm run dist:mac 먼저');
  for (const a of apps) checkAsar(path.join(a, 'Contents', 'Resources', 'app.asar'), path.basename(path.dirname(a)));
  // 홈페이지에서 받는 dmg가 서명·공증되어 Gatekeeper를 통과하는지
  for (const arch of ['arm64', 'x64']) {
    const dmg = path.join(here, 'release', 'mac', `Grusoop-${version}-mac-${arch}.dmg`);
    if (!existsSync(dmg)) {
      bad(`dmg가 없습니다: ${path.basename(dmg)}`);
      continue;
    }
    const r = spawnSync('spctl', ['-a', '-t', 'open', '--context', 'context:primary-signature', '-vv', dmg], { encoding: 'utf8' });
    const out = `${r.stdout}${r.stderr}`;
    if (r.status === 0 && /Notarized Developer ID/.test(out)) ok(`${path.basename(dmg)}: 공증됨, Gatekeeper 통과`);
    else bad(`${path.basename(dmg)}: Gatekeeper를 통과하지 못했습니다 (${out.split('\n').filter(Boolean).slice(0, 2).join(' / ')})`);
  }
  // 이 Mac에서 돌아가는 쪽만 띄워 본다 (Apple 칩이면 arm64)
  const native = apps.find((a) => a.includes(process.arch === 'arm64' ? 'mac-arm64' : `${path.sep}mac${path.sep}`));
  if (native) await launch(native);
}

// Windows 서명에서 게시자와 타임스탬프를 읽는다 (jsign은 서명을 <파일>.sig로 꺼낸다)
function winSignature(file) {
  const sig = `${file}.sig`;
  rmSync(sig, { force: true });
  spawnSync('jsign', ['extract', '--format', 'DER', file], { stdio: 'ignore' });
  if (!existsSync(sig)) return null;
  const certs = spawnSync('openssl', ['pkcs7', '-inform', 'DER', '-in', sig, '-print_certs', '-noout'], { encoding: 'utf8' }).stdout;
  const asn = spawnSync('openssl', ['asn1parse', '-inform', 'DER', '-in', sig], { encoding: 'utf8', maxBuffer: 1 << 26 }).stdout;
  rmSync(sig, { force: true });
  return { publisher: /subject=.*O\s?=\s?Doitlab.*CN\s?=\s?Doitlab/.test(certs), timestamp: asn.includes('1.3.6.1.4.1.311.3.3.1') };
}

// Mac에서는 Windows 앱을 띄울 수 없으므로 실제로 켜지는지는 사람이 Windows에서 본다
function win() {
  const out = path.join(here, 'release', 'windows');
  const installers = ['x64', 'arm64'].map((a) => `Grusoop-${version}-windows-${a}.exe`);
  for (const rel of [...installers, path.join('win-unpacked', 'Grusoop.exe'), path.join('win-arm64-unpacked', 'Grusoop.exe')]) {
    const file = path.join(out, rel);
    const s = existsSync(file) ? winSignature(file) : null;
    if (!existsSync(file)) bad(`${rel}: 파일이 없습니다. npm run dist:win 먼저`);
    else if (!s) bad(`${rel}: 서명이 없습니다`);
    else if (!s.publisher) bad(`${rel}: 게시자가 Doitlab이 아닙니다`);
    else if (!s.timestamp) bad(`${rel}: 타임스탬프가 없습니다. 며칠 뒤 서명이 무효가 됩니다`);
    else ok(`${rel}: 게시자 Doitlab, 타임스탬프 있음`);
  }
  for (const dir of ['win-unpacked', 'win-arm64-unpacked']) {
    const asar = path.join(out, dir, 'resources', 'app.asar');
    if (existsSync(asar)) checkAsar(asar, dir);
    else bad(`${dir}: app.asar가 없습니다`);
  }
  // 앱은 latest.yml의 sha512와 받은 파일이 다르면 업데이트를 거부한다
  const feed = path.join(out, 'latest.yml');
  const yml = existsSync(feed) ? readFileSync(feed, 'utf8') : '';
  if (!yml.split('\n').includes(`version: ${version}`)) bad(`latest.yml이 없거나 ${version} 버전이 아닙니다`);
  for (const name of installers.filter((n) => existsSync(path.join(out, n)))) {
    const sha = createHash('sha512').update(readFileSync(path.join(out, name))).digest('base64');
    if (yml.includes(`url: ${name}\n    sha512: ${sha}\n`)) ok(`latest.yml: ${name} 일치`);
    else bad(`latest.yml의 ${name} 값이 실제 파일과 다릅니다`);
  }
}

function appx(files) {
  // Actions에서 받은 파일은 release/store/<버전>/에, 직접 만든 파일은 release/store/에 있다
  if (!files.length) {
    const dir = [path.join(here, 'release', 'store', version), path.join(here, 'release', 'store')].find((d) => existsSync(path.join(d, `Grusoop-${version}-store-x64.appx`))) ?? path.join(here, 'release', 'store', version);
    files = ['x64', 'arm64'].map((a) => path.join(dir, `Grusoop-${version}-store-${a}.appx`));
  }
  for (const f of files) {
    if (!existsSync(f)) {
      bad(`Store 패키지가 없습니다: ${f}`);
      continue;
    }
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'grusoop-appx-'));
    const r = spawnSync('unzip', ['-q', '-o', f, 'app/resources/app.asar', 'AppxManifest.xml', '-d', tmp]);
    const asar = path.join(tmp, 'app', 'resources', 'app.asar');
    if (r.status !== 0 || !existsSync(asar)) bad(`${path.basename(f)}: app.asar를 꺼내지 못했습니다`);
    else {
      checkAsar(asar, path.basename(f));
      const v = readFileSync(path.join(tmp, 'AppxManifest.xml'), 'utf8').match(/<Identity[^>]*Version="([^"]+)"/)?.[1];
      if (v !== `${version}.0`) bad(`${path.basename(f)}: 패키지 버전이 ${v}입니다 (${version}.0이어야 함)`);
      else ok(`${path.basename(f)}: 버전 ${v}`);
    }
    rmSync(tmp, { recursive: true, force: true });
  }
}

const [mode, ...rest] = process.argv.slice(2);
console.log(`\n배포 점검 (${version}, ${mode})`);
if (mode === 'pre') pre();
else if (mode === 'post') await post();
else if (mode === 'win') win();
else if (mode === 'appx') appx(rest);
else if (mode === 'launch') await launch(rest[0], path.basename(rest[0]));
else {
  console.error('사용법: node scripts/check-release.mjs pre | post | win | appx [파일…] | launch <앱>');
  process.exit(2);
}
if (problems.length) {
  console.error(`\n✖ 배포 점검 실패 ${problems.length}건\n  - ${problems.join('\n  - ')}\n`);
  process.exit(1);
}
console.log('\n배포 점검 통과\n');
