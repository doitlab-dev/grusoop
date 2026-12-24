// 설치 파일을 다운로드 서버(Cloudflare R2 버킷 grusoop-downloads, https://download.doitlab.dev)에 올리고
// 홈페이지가 읽는 grusoop/latest.json을 새 버전으로 바꾼다.
//   npm run publish -- --notes "이번 버전에서 바뀐 점"
//   npm run publish -- --windows --notes "..."        (Windows 설치 파일만 올린다. 붙이지 않으면 Mac만 올린다)
//   npm run publish -- --windows-store https://apps.microsoft.com/detail/<Store ID>   (Windows는 Store 링크만 적는다)
// release/mac/에 있는 이번 버전 Mac dmg(홈페이지 다운로드용)와 zip·latest-mac.yml(앱 자동 업데이트용, grusoop/mac/)을 올린다.
// --windows면 release/windows/의 exe(다운로드와 앱 자동 업데이트에 같이 씀)·blockmap·latest.yml을 grusoop/windows/에 올린다.
// OS별로 따로 내므로 latest.json의 files 항목마다 version을 적는다. 맨 위 version·date·notes는 가장 최근에 낸 것이다.
// 이번에 바꾸지 않은 항목은 latest.json의 이전 값을 그대로 둔다.
// 먼저 app/share에서 npx wrangler login이 되어 있어야 한다.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const BUCKET = 'grusoop-downloads';
const BASE = 'https://download.doitlab.dev';
const version = JSON.parse(readFileSync(path.join(here, 'package.json'), 'utf8')).version;
const notesAt = process.argv.indexOf('--notes');
const notes = notesAt > 0 ? process.argv[notesAt + 1] ?? '' : '';
const storeAt = process.argv.indexOf('--windows-store');
const windows = process.argv.includes('--windows');
const windowsStore = storeAt > 0 ? process.argv[storeAt + 1] ?? '' : '';

const FILES = {
  'mac-arm64': { name: `Grusoop-${version}-mac-arm64.dmg`, type: 'application/x-apple-diskimage' },
  'mac-x64': { name: `Grusoop-${version}-mac-x64.dmg`, type: 'application/x-apple-diskimage' },
};

// 올리기 전에 배포 점검을 다시 돈다 (빌드한 앱이 켜지는지, 모듈이 다 있는지, 안내·문구 버전)
// Mac 점검이라 이번 버전 dmg를 올릴 때만 돈다. Store 링크만 바꿀 때(--windows-store만)는 건너뛴다.
const hasMac = !windows && Object.values(FILES).some(({ name }) => existsSync(path.join(here, 'release', 'mac', name)));
for (const mode of windows ? ['pre', 'win'] : hasMac ? ['pre', 'post'] : []) {
  const r = spawnSync('node', [path.join(here, 'scripts', 'check-release.mjs'), mode], { stdio: 'inherit' });
  if (r.status !== 0) {
    console.error('배포 점검을 통과하지 못해 올리지 않았습니다.');
    process.exit(r.status ?? 1);
  }
}

function wrangler(args) {
  const r = spawnSync('npx', ['--prefix', path.join(here, '..', 'share'), 'wrangler', ...args], { stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

function put(key, file, type, cache, disposition) {
  const args = ['r2', 'object', 'put', `${BUCKET}/${key}`, '--file', file, '--remote', '--content-type', type, '--cache-control', cache];
  if (disposition) args.push('--content-disposition', disposition);
  wrangler(args);
}

// 지금 올라가 있는 latest.json (처음이면 빈 목록)
let latest = { files: {} };
try {
  const res = await fetch(`${BASE}/grusoop/latest.json`, { cache: 'no-store' });
  if (res.ok) latest = await res.json();
} catch {
  // 처음 올리거나 도메인이 아직 준비 중이면 새로 만든다
}

const files = { ...latest.files };
let uploaded = 0;
for (const [os, { name, type }] of windows ? [] : Object.entries(FILES)) {
  const local = path.join(here, 'release', 'mac', name);
  if (!existsSync(local)) continue;
  console.log(`\n> ${name}`);
  put(`grusoop/${version}/${name}`, local, type, 'public, max-age=31536000, immutable', `attachment; filename="${name}"`);
  files[os] = {
    version,
    url: `${BASE}/grusoop/${version}/${name}`,
    size: statSync(local).size,
    sha256: createHash('sha256').update(readFileSync(local)).digest('hex'),
  };
  uploaded++;
}
if (windows) {
  // 위의 점검(win)이 파일이 모두 있고 서명·latest.yml이 맞는지 이미 확인했다. latest.yml은 마지막에 바꾼다
  const dir = path.join(here, 'release', 'windows');
  for (const arch of ['x64', 'arm64']) {
    const name = `Grusoop-${version}-windows-${arch}.exe`;
    const local = path.join(dir, name);
    console.log(`\n> ${name}`);
    put(`grusoop/windows/${name}`, local, 'application/vnd.microsoft.portable-executable', 'public, max-age=31536000, immutable', `attachment; filename="${name}"`);
    put(`grusoop/windows/${name}.blockmap`, `${local}.blockmap`, 'application/octet-stream', 'public, max-age=31536000, immutable');
    files[`windows-${arch}`] = {
      version,
      url: `${BASE}/grusoop/windows/${name}`,
      size: statSync(local).size,
      sha256: createHash('sha256').update(readFileSync(local)).digest('hex'),
    };
    uploaded++;
  }
  put('grusoop/windows/latest.yml', path.join(dir, 'latest.yml'), 'text/yaml; charset=utf-8', 'public, max-age=60');
  console.log(`\n✔ ${BASE}/grusoop/windows/latest.yml → ${version} (앱 자동 업데이트)`);
}
// 앱 자동 업데이트: zip과 blockmap(바뀐 부분만 받기)을 먼저 올리고, 앱이 확인하는 latest-mac.yml은 마지막에 바꾼다
const feed = path.join(here, 'release', 'mac', 'latest-mac.yml');
if (!windows && uploaded && existsSync(feed)) {
  const yml = readFileSync(feed, 'utf8');
  if (!yml.includes(`version: ${version}`)) {
    console.error(`\n✖ release/mac/latest-mac.yml이 ${version} 버전이 아닙니다. npm run dist:mac으로 다시 만드세요.`);
    process.exit(1);
  }
  for (const arch of ['arm64', 'x64']) {
    for (const name of [`Grusoop-${version}-mac-${arch}.zip`, `Grusoop-${version}-mac-${arch}.zip.blockmap`]) {
      const local = path.join(here, 'release', 'mac', name);
      if (!existsSync(local)) continue;
      console.log(`\n> ${name}`);
      put(`grusoop/mac/${name}`, local, name.endsWith('.zip') ? 'application/zip' : 'application/octet-stream', 'public, max-age=31536000, immutable');
    }
  }
  put('grusoop/mac/latest-mac.yml', feed, 'text/yaml; charset=utf-8', 'public, max-age=60');
  console.log(`\n✔ ${BASE}/grusoop/mac/latest-mac.yml → ${version} (앱 자동 업데이트)`);
} else if (!windows && uploaded) {
  console.warn('\n! release/mac/latest-mac.yml이 없어 앱 자동 업데이트 파일은 올리지 않았습니다.');
}
if (windowsStore) files.windows = { store: windowsStore };
if (!uploaded && !windowsStore) {
  console.error(`\n✖ release/mac/에 ${version} 버전 dmg가 없습니다. 먼저 npm run dist:mac을 실행하세요.`);
  process.exit(1);
}

// Store 링크만 바꿀 때는 홈페이지에 보이는 버전·날짜·소개 글을 지금 올라가 있는 값 그대로 둔다
const next = uploaded
  ? { version, date: new Date().toLocaleDateString('sv-SE'), notes: notes || (latest.version === version ? latest.notes ?? '' : ''), files }
  : { ...latest, ...(notes ? { notes } : {}), files };
const out = path.join(here, 'release', 'latest.json');
mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(next, null, 2) + '\n');
put('grusoop/latest.json', out, 'application/json; charset=utf-8', 'public, max-age=300');
console.log(`\n✔ ${BASE}/grusoop/latest.json → ${next.version}${windowsStore ? ` (Windows: ${windowsStore})` : ''}`);
