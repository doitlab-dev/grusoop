// Microsoft Store 제출용 MSIX 만들기 (Windows에서 실행). Store가 서명하므로 코드 서명 인증서는 필요 없다.
// build/store.json에 Partner Center의 Product identity 값을 넣어 두어야 한다.
// 결과물: release/store/Grusoop-<버전>-store-x64.appx, -arm64.appx → Partner Center의 Packages에 올린다.
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (msg) => {
  console.error(`\n✖ ${msg}\n`);
  process.exit(1);
};

if (process.platform !== 'win32') fail('Store 패키지(MSIX)는 Windows에서만 만들 수 있습니다. 홈페이지용 설치 파일은 npm run dist:win (Mac에서)');

const store = JSON.parse(readFileSync(path.join(here, 'build', 'store.json'), 'utf8'));
const missing = ['identityName', 'publisher', 'publisherDisplayName'].filter((k) => !store[k]);
if (missing.length) fail(`build/store.json에 ${missing.join(', ')} 값이 없습니다. Partner Center > Product identity에서 복사해 넣으세요.`);

const run = (cmd) => {
  const r = spawnSync(cmd, { cwd: here, stdio: 'inherit', shell: true });
  if (r.status !== 0) process.exit(r.status ?? 1);
};
const q = (s) => `"${String(s).replace(/"/g, '\\"')}"`;
run('npm run prepare-app');
run(
  [
    'npx electron-builder --win appx --x64 --arm64 --publish never',
    '-c.directories.output=release/store',
    `-c.appx.identityName=${q(store.identityName)}`,
    `-c.appx.publisher=${q(store.publisher)}`,
    `-c.appx.publisherDisplayName=${q(store.publisherDisplayName)}`,
    `-c.win.artifactName=${q('Grusoop-${version}-store-${arch}.${ext}')}`,
  ].join(' '),
);
