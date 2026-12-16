// 설치 파일을 만들기 전에 화면을 빌드하고, 서버가 쓰는 패키지를 설치한다
import { execSync } from 'node:child_process';
import { chmodSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const app = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const run = (cmd, dir) => {
  console.log(`\n> ${cmd}  (${path.relative(app, dir) || '.'})`);
  execSync(cmd, { cwd: dir, stdio: 'inherit' });
};

run('npm ci', path.join(app, 'web'));
run('npm run build', path.join(app, 'web'));
run('npm ci --omit=dev', path.join(app, 'server'));

// node-pty(앱 안 터미널)의 Mac용 spawn-helper는 실행 권한 없이 배포된다. 권한이 없으면 터미널이 열리지 않으므로
// 서명하기 전에 고쳐 둔다 (앱 안의 파일을 실행 중에 고치면 서명이 깨진다).
for (const arch of ['darwin-arm64', 'darwin-x64']) {
  const helper = path.join(app, 'server', 'node_modules', 'node-pty', 'prebuilds', arch, 'spawn-helper');
  if (existsSync(helper)) chmodSync(helper, 0o755);
}
